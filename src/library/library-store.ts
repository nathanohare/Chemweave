// Where the library is kept, and keeping it there. By default it sits in the app's own data
// folder (in a browser, the page's storage); in the desktop app it can instead be kept in a
// folder you pick, such as one in OneDrive or on a lab drive, so it follows you between
// computers or is shared by the group. Each save reads what is there first and merges it in
// (mergeLibraries), so changes made on another computer meanwhile are kept.

import { rawBytes } from '../io/raw-bytes';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getChecked, keepStore, putText, type KeepStore } from '../keep/store';
import { joinPath } from '../io/workspace-file';
import { isDeviceName } from '../si/ids';
import { emptyLibrary, libraryText, libraryTextProblem, mergeLibraries, parseLibrary, changedIds, datedAhead, pruneDeleted, stampedAfter, stampedPast, type LibReference, type LibraryData } from './library';
import { said } from '../error-text';

/** Where the library's file and its PDFs are read and written. */
export interface LibraryPlace {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  readFile(name: string): Promise<Uint8Array | null>;
  /**
   * As readFile, but null only when there is no such file: one that is there but can't be read
   * (locked, a cloud file not downloaded) throws. Without it, readFile is taken to throw so.
   */
  findFile?(name: string): Promise<Uint8Array | null>;
  writeFile(name: string, data: Uint8Array): Promise<void>;
  /** Delete an attachment (a PDF taken off its reference). */
  removeFile(name: string): Promise<void>;
  /** The folder it is, when it is one the person chose. */
  folder?: string;
  /** The choice of place couldn't be read when the app started, so which place it is, is asked each time (placeOnceChosen). */
  unsure?: boolean;
  /** In words, for the Library Location window. */
  where(): Promise<string>;
  /** Where an attachment is on disk, to open it in its own program (desktop app); null in a browser. */
  filePath(name: string): Promise<string | null>;
}

/** Windows' device names, which can't be file names whatever follows the dot (NUL.pdf is the NUL device); CLOCK$, CONIN$ and CONOUT$ too, through si/ids.ts isDeviceName. */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * Whether an attachment's name is a plain file name in the attachments folder: no folder in it
 * (/ or \), no drive (C:), not . or .., nothing unprintable, and not a Windows device name. A
 * library file is shared and can be changed by hand, so a name from it is checked before it is
 * read or written.
 */
export function isAttachmentName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= 200 && !/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(name)
    && !name.startsWith('.') && !/[. ]$/.test(name) && !DEVICE.test(name) && !isDeviceName(name);
}

/**
 * Whether an attachment's name is a plain file name ending in .pdf: only such a file is opened in
 * its own program. A shared library file changed by hand could name another file in the PDFs'
 * folder (a program, a script), which opening would start.
 */
export function isPdfName(name: unknown): name is string {
  return isAttachmentName(name) && name.toLowerCase().endsWith('.pdf');
}

/**
 * The name a reference's PDF is kept under: its id, made a plain file name (with a short code of
 * the id when it had to be changed, so two ids never share a file). `taken`: the files other
 * references' PDFs are kept under; a name among them (in any case, as on Windows) gets a number,
 * since an id can be spelled like another's changed name (the id CON-<its code>; outside review of #1302).
 */
export function pdfFileName(id: string, taken: Iterable<string> = []): string {
  const plain = id.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80);
  let name = plain && plain === id ? plain : `${plain || 'reference'}-${idCode(id)}`;
  // (a Windows device name, CON or NUL, gets the id's code too, as a changed name does: "ref-CON" would be the name of the id ref-CON's own PDF)
  if (DEVICE.test(name)) name = `${name}-${idCode(id)}`;
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  let file = `${name}.pdf`;
  for (let n = 2; used.has(file.toLowerCase()); n++) file = `${name}-${n}.pdf`;
  return file;
}

/** A short code for some text (FNV-1a, in base 36). */
function idCode(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

function attachment(name: string): string {
  if (!isAttachmentName(name)) throw new Error(`“${String(name).slice(0, 60)}” is not a plain file name, so it can’t be kept in your library’s folder.`);
  return name;
}

/**
 * The library's file is there with nothing in it, as a power cut or a half-synced folder can leave
 * it: not a new library, which has no file. Nothing is written over it until the person says so
 * (Library.startNew).
 */
export class BlankLibraryError extends Error {
  constructor() { super('the file there is empty, so it was left as it is (put back an earlier copy of it, or start a new library with Library Location)'); }
}

/** The text read from the library's file, or a throw when it is blank. */
function notBlank(text: string): string {
  if (!text.trim()) throw new BlankLibraryError();
  return text;
}

/** The library's file and PDFs in the app's own store (keys under "library/"). */
export function storePlace(store: KeepStore): LibraryPlace {
  return {
    // (null only when there is no library yet: one that is there but can't be read throws, so a save
    // never takes it for none and writes this computer's library, empty or partial, over it)
    read: async () => {
      const b = await getChecked(store, 'library/library.json');
      return b ? notBlank(new TextDecoder().decode(b)) : null;
    },
    write: (text) => putText(store, 'library/library.json', text),
    readFile: async (name) => (isAttachmentName(name) ? store.get(`library/attachments/${name}`) : null),
    // (the desktop app's store reads a file it can't read as missing: whether it is there is asked on its own, so it throws then)
    async findFile(name) {
      if (!isAttachmentName(name)) return null;
      if (isTauri() && !(await invoke<boolean>('path_found', { path: joinPath(joinPath(joinPath(await store.where(), 'library'), 'attachments'), name) }))) return null;
      const got = await store.get(`library/attachments/${name}`);
      if (!got && isTauri()) throw said`${name} is in your library's folder but could not be read`;
      return got;
    },
    writeFile: async (name, data) => store.put(`library/attachments/${attachment(name)}`, data),
    removeFile: async (name) => { if (isAttachmentName(name)) await store.remove(`library/attachments/${name}`); },
    where: async () => `${await store.where()} (library)`,
    filePath: async (name) => (isTauri() && isPdfName(name) ? joinPath(joinPath(joinPath(await store.where(), 'library'), 'attachments'), name) : null),
  };
}

/** The file the library is kept in, in a folder you picked. */
export const LIBRARY_FILE = 'Chem Illustrator Library.json';
export const ATTACHMENTS_FOLDER = 'Chem Illustrator Library PDFs';

/** The library in a folder (desktop app): its file, and its PDFs in a folder beside it. */
export function folderPlace(folder: string): LibraryPlace {
  const file = joinPath(folder, LIBRARY_FILE);
  const pdfs = joinPath(folder, ATTACHMENTS_FOLDER);
  return {
    folder,
    async read() {
      // (null only when there is no library file yet: a folder that can't be looked at, a share gone
      // for a moment or one it may not read, throws, so a save never takes it for none and writes
      // this computer's library over the real one when the folder is back)
      if (!(await invoke<boolean>('path_found', { path: file }))) return null;
      return notBlank(await invoke<string>('read_text_file', { path: file }));
    },
    write: (text) => invoke('write_text_file', { path: file, contents: text }),
    // (a name that isn't a plain file name, from a library file changed by hand, never reaches outside the PDFs' folder)
    async readFile(name) {
      if (!isAttachmentName(name)) return null;
      try { return new Uint8Array(await invoke<ArrayBuffer>('read_binary_file', { path: joinPath(pdfs, name) })); } catch { return null; }
    },
    async findFile(name) {
      if (!isAttachmentName(name)) return null;
      const path = joinPath(pdfs, name);
      // (a folder that can't be looked at, a share gone or one it may not read, throws: it is not "no file")
      if (!(await invoke<boolean>('path_found', { path }))) return null;
      return new Uint8Array(await invoke<ArrayBuffer>('read_binary_file', { path }));
    },
    async writeFile(name, data) {
      const path = joinPath(pdfs, attachment(name));
      await invoke('make_folder', { path: pdfs });
      await invoke('write_binary_file', rawBytes(data), { headers: { path: encodeURIComponent(path) } });
    },
    // a PDF in a shared folder is left there (someone else's copy of the library may still use it)
    async removeFile() {},
    where: async () => file,
    filePath: async (name) => (isPdfName(name) ? joinPath(pdfs, name) : null),
  };
}

/** Whether `part` is the first part of `whole` (or all of it). */
function isStartOf(part: Uint8Array, whole: Uint8Array): boolean {
  if (part.length > whole.length) return false;
  for (let i = 0; i < part.length; i++) if (part[i] !== whole[i]) return false;
  return true;
}

/** Whether `there` is a copy of the PDF `whole` that was cut short, not an earlier version of it that is complete: a PDF saved with changes added at its end starts with all of the one before (its end mark, ISO 32000-1, 7.5.5 and 7.5.6). */
function isCutShort(there: Uint8Array, whole: Uint8Array): boolean {
  if (!isStartOf(there, whole)) return false;
  if (there.length === whole.length) return true;
  return !/%%EOF\s*$/.test(String.fromCharCode(...there.subarray(-64)));
}

/** Where this computer keeps its library: the app's store, or a folder (kept in the app's store, as it belongs to this computer). */
export interface PlaceChoice { folder: string | null }

const PLACE_KEY = 'library/place.json';

/** The choice of place is there and can be opened, but what it holds is cut short: trying again won't help, forgetting it does. */
export class DamagedPlaceError extends Error {}

/**
 * Where this computer keeps its library. No choice kept (or one that isn't a choice) is the app's
 * own folder; a choice that is there but can't be read (locked, a disk error) or read as JSON (cut
 * short, or left blank) throws, so the library is never taken to be kept in the app's own folder when it is in a
 * folder chosen.
 */
export async function readPlaceChoice(store: KeepStore): Promise<PlaceChoice> {
  const b = await getChecked(store, PLACE_KEY);
  if (!b) return { folder: null };
  // (a choice cut short or blank, as by a power cut while it was written, is not read: it may have named
  // a folder, so it is taken as one that can't be read, never as the app's own folder)
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(b)); } catch { throw new DamagedPlaceError('damaged, cut short'); }
  const folder = raw && typeof raw === 'object' ? (raw as { folder?: unknown }).folder : undefined;
  return { folder: typeof folder === 'string' && folder.trim() ? folder : null };
}

/**
 * The library's place when this computer's choice of place couldn't be read: the choice is read
 * again each time the library is read or written, and the library is read from and written to the
 * place it names; while it can't be read, each read or write throws (the library says it could not
 * be read or saved, and a save is tried again later), so nothing is written to the wrong place.
 */
export function placeOnceChosen(store: KeepStore): LibraryPlace {
  const place = async () => { const c = await readPlaceChoice(store).catch((e: unknown) => { throw new Error(`its Library Location setting could not be read (${e instanceof Error ? e.message : String(e)})`); }); return c.folder ? folderPlace(c.folder) : storePlace(store); };
  return {
    unsure: true,
    read: async () => (await place()).read(),
    write: async (text) => (await place()).write(text),
    readFile: async (name) => (await place()).readFile(name),
    findFile: async (name) => { const p = await place(); return p.findFile ? p.findFile(name) : p.readFile(name); },
    writeFile: async (name, data) => (await place()).writeFile(name, data),
    removeFile: async (name) => (await place()).removeFile(name),
    where: async () => (await place()).where(),
    filePath: async (name) => (await place()).filePath(name),
  };
}

/**
 * Forget a choice of place that is damaged, so the library is this computer's own until a folder is
 * chosen again; or, given the `folder` the library is open from, name that again. One that can be
 * read again by now, or only can't be opened, is left as it is.
 */
export async function forgetDamagedPlace(store: KeepStore, folder: string | null = null): Promise<PlaceChoice> {
  try { return await readPlaceChoice(store); } catch (e) {
    if (!(e instanceof DamagedPlaceError)) throw e;
    await writePlaceChoice(store, { folder });
    return { folder };
  }
}

export function writePlaceChoice(store: KeepStore, c: PlaceChoice): Promise<void> {
  return putText(store, PLACE_KEY, JSON.stringify(c));
}

/**
 * Write `mine` to a place, merged with what is there: read, merge, write, and read back. Gives the
 * library as written, and its text. `overBlank`: a file with nothing in it is taken for none and
 * written over (the person said so); otherwise it stops the save.
 */
async function writeMerged(place: LibraryPlace, mine: LibraryData, overBlank = false, changed: ReadonlySet<string> = new Set(), clockAt?: number, seenAt?: ReadonlyMap<string, number>): Promise<{ merged: LibraryData; text: string }> {
  // what is there now; if it can't be read (a cloud folder not synced, a file half written),
  // nothing is written over it: the changes wait here, and are saved with the next change
  const read = () => place.read().catch((e: unknown) => { if (overBlank && e instanceof BlankLibraryError) return null; throw e; });
  let text = await read();
  // (the clock is read once this save has the file, never before: reading it can take long on a
  // folder that is synced or far away, and a change saved there meanwhile is not a date still to come)
  const clock = clockAt ?? Date.now();
  // (the stamps the file had when this save first read it: one that changes while this save runs was
  // written by someone at that folder just now, and the merge keeps it, clock ahead or not)
  const seen = seenAt ?? stampsSeen(text ? parseLibrary(text) : null);
  let merged: LibraryData, text2: string;
  for (let i = 0, last = false; ; i++) {
    const problem = text?.trim() ? libraryTextProblem(text) : null;
    if (problem) throw new Error(problem);
    const there: LibraryData | null = text ? parseLibrary(text) : null;
    merged = pruneDeleted(there ? mergeLibraries(there, stampedPast(mine, there, changed, clock, seen)) : mine);
    text2 = libraryText(merged);
    if (last) break;
    // another computer sharing the folder may have written since the read: read it again just
    // before writing, and if it changed, merge what is there now (a few times at most). That
    // read failing stops the save too (a file that appeared and is locked, a folder gone): it
    // is never taken for the file as first read, which may have been none
    const now = await read();
    if (now === text) break;
    text = now;
    // (still changing after a few reads: what was read last is checked and merged too, then written)
    last = i >= 3;
  }
  await place.write(text2);
  // and one may write between that last read and the write here: read it back, and what it
  // wrote is merged in and written again (a few times at most). Without a lock on the file
  // (which a cloud folder can't give) this makes a lost change much less likely, not impossible
  for (let i = 0; i < 3; i++) {
    // (one emptied since, as by a sync program or a power cut, doesn't hold what was saved: this save failed)
    const back = await place.read().catch((e: unknown) => { if (e instanceof BlankLibraryError) throw e; return null; });
    if (!back?.trim() || back === text2) break;
    // (a file this version must not write over took this one's place: what was saved here isn't in it, so this save failed)
    const problem = libraryTextProblem(back);
    if (problem) throw new Error(problem);
    const there = parseLibrary(back);
    merged = pruneDeleted(mergeLibraries(there, stampedPast(merged, there, changed, clock, seen)));
    const again = libraryText(merged);
    if (again === back) { text2 = again; break; }
    text2 = again;
    await place.write(text2);
  }
  return { merged, text: text2 };
}

/**
 * Library Location: move the library to `place` and keep that choice for the next start, as part of
 * the move (closing the app waits for both). The choice is only kept once the library is there; one
 * that then can't be kept is said (this rejects). Gives what else to say of the move, or '' (moveTo).
 */
export function moveLibrary(lib: Pick<Library, 'moveTo'>, store: KeepStore, place: LibraryPlace, choice: PlaceChoice): Promise<string> {
  return lib.moveTo(place, () => writePlaceChoice(store, choice));
}

/**
 * Library Location ▸ On this computer: move the library to the app's own folder. Null when it is
 * kept there already and that is the choice too: after a move whose choice couldn't be kept, the
 * two differ, and it is where the library is now that counts.
 */
export async function moveLibraryHome(lib: Pick<Library, 'moveTo' | 'place'>, store: KeepStore, choice: PlaceChoice): Promise<string | null> {
  if (!choice.folder && !lib.place.folder) return null;
  return moveLibrary(lib, store, storePlace(store), { folder: null });
}

/** Wait for `p` to settle, either way, but no longer than `ms`: false when it hasn't by then. */
async function settles(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms); });
  try { return await Promise.race([p.then(() => true, () => true), late]); } finally { clearTimeout(timer); }
}

/**
 * What an item holds, apart from when it was changed, the name its PDF was copied under, and the
 * files listed with a compound (a merge puts both copies' files together): whether two copies are
 * the same change.
 */
const contentOf = (x: { id: string; modified: number; pdf?: string }): string => JSON.stringify({ ...x, modified: 0, pdf: '', files: [] });

/** When each reference, compound and collection of a library was last changed, by id. */
const stampsOf = (lib: LibraryData): Map<string, number> =>
  new Map([...lib.references, ...lib.compounds, ...lib.collections].map((x) => [x.id, x.modified]));

/** The same, deleted marks counted too: what a save or a move read before it ran (stampedPast's `seenAt`). */
const stampsSeen = (lib: LibraryData | null): ReadonlyMap<string, number> => {
  const out = lib ? stampsOf(lib) : new Map<string, number>();
  for (const [id, at] of Object.entries(lib?.deleted ?? {})) if (!out.has(id)) out.set(id, at);
  return out;
};

/**
 * The library while the app is open: loaded the first time it is needed, changed in memory
 * (each change tells the listeners), and saved a moment after the last change, merged with
 * whatever another computer wrote to the same place meanwhile.
 */
export class Library {
  private data: LibraryData = emptyLibrary();
  private loading: Promise<void> | null = null;
  /** The items changed or deleted here since the last save. */
  private changed = new Set<string>();
  /**
   * What was changed here since the library was opened, saved or not: each id with the stamp the
   * change wrote. A move merges with a library this copy has not merged with, whose stamps come
   * from another computer's clock, so a change made here wins there over a stamp still to come,
   * and not only a change made while the move ran. A copy there stamped in the past was really
   * changed later, and keeps its details and its PDF. An id whose copy here has since been
   * replaced by one from elsewhere is no longer a change of ours: the stamp says so, and the move
   * drops it. (A save, which merges with the same file this copy was read from, keeps to
   * `changed`: there the stamps share a history.)
   */
  private changedHere = new Map<string, { at: number; was: string }>();
  /** While the library is being moved, the ids of `changedHere` as it began, and those changed while it ran. */
  private changedInMove: Set<string> | null = null;
  private failedAt = -Infinity;
  /** Something was changed here. */
  private wasTouched = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  /** The move under way, settled either way (null when none is): a PDF attached meanwhile waits for it. */
  private move: Promise<void> | null = null;
  /** The PDFs being written now: a move starts once they are kept. */
  private attaching = new Set<Promise<unknown>>();
  /** Every Attach PDF not over yet, those waiting for a move too. */
  private attaches = new Set<Promise<unknown>>();
  private listeners = new Set<() => void>();
  /** Why the last read or save failed (said in the windows), or ''. */
  problem = '';
  /** Whether the library in its place was read (or saved over, merged) since the app started: everything in it is known here. */
  private wasRead = false;
  /** Why it could not be read, when the last read failed and no save has read it since, or ''. */
  private readWhy = '';
  /** A save failed: changes here are still to be written (tried again a while later, and on closing). */
  private unsaved = false;
  /** Saves asked for and not over yet. */
  private writes = 0;

  /** `retryMs`: how long after a failed save it is tried again. `waitMs`: how long a move and a PDF being attached wait for each other. */
  constructor(public place: LibraryPlace, private delayMs = 800, private retryMs = 30_000, private waitMs = 60_000) {}

  get loaded(): boolean { return this.loading !== null; }

  /** The library as it is now (load() first). */
  get now(): LibraryData { return this.data; }

  /** Why changes made here aren't saved, while they aren't and the last read or save failed, or ''. */
  get unsavedWhy(): string { return this.unsaved || this.timer ? this.problem : ''; }

  /** Whether changes made here aren't written yet: waiting for their save, being saved, or couldn't be saved. Closing the page now would lose them. */
  get unwritten(): boolean { return this.timer !== null || this.unsaved || this.writes > 0; }

  /** Why the library couldn't be read, when the last read of it failed (whatever became of a save since, unless it worked), or ''. */
  get unreadWhy(): string { return this.readWhy && `Your library could not be read: ${this.readWhy}`; }

  /** Whether the library's file is there with nothing in it. */
  async isBlank(): Promise<boolean> {
    try { await this.place.read(); return false; } catch (e) { return e instanceof BlankLibraryError; }
  }

  /** Start a new library in a file that is blank, holding what is here now (a file that isn't blank any more is merged, not written over). */
  async startNew(): Promise<void> {
    await this.saveNow(true);
    if (this.problem) throw new Error(this.problem);
  }

  /**
   * The library in its place now: an empty one when there is no file yet. A file that is there but
   * is blank, damaged, isn't a library or is from a newer version throws, saying which: it is never
   * taken for an empty library.
   */
  private async readThere(): Promise<LibraryData> {
    try {
      const text = await this.place.read();
      const problem = text?.trim() ? libraryTextProblem(text) : null;
      if (problem) throw new Error(problem);
      this.wasRead = true;
      this.readWhy = '';
      return parseLibrary(text);
    } catch (e) {
      this.readWhy = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  /** Read it from its place, once (later calls wait for the same read; after one that failed, as a drive that was away, the next reads again). */
  load(): Promise<void> {
    // (not at each of many asks in a row: a drive that is away can take long to say so)
    if (!this.loading && Date.now() - this.failedAt < 5000) return Promise.resolve();
    return (this.loading ??= (async () => {
      try {
        const there = await this.readThere();
        // (with what was changed here while it was read)
        const was = this.data;
        this.data = !this.wasTouched ? there : mergeLibraries(there, stampedPast(this.data, there, this.changed));
        this.restamped(was);
        if (!this.unsaved) this.problem = '';
      } catch (e) {
        this.loading = null;
        this.failedAt = Date.now();
        this.problem = `Your library could not be read: ${e instanceof Error ? e.message : String(e)}`;
      }
      this.tell();
    })());
  }

  /**
   * Read it again from its place (another computer may have changed it), keeping changes made here.
   * While changes here couldn't be saved, that stays the problem said, whatever comes of the read.
   */
  async reload(): Promise<void> {
    await this.load();
    try {
      const there = await this.readThere();
      const was = this.data;
      this.data = mergeLibraries(there, stampedPast(this.data, there, this.changed));
      this.restamped(was);
      if (!this.unsaved) this.problem = '';
    } catch (e) {
      if (!this.unsaved) this.problem = `Your library could not be read: ${e instanceof Error ? e.message : String(e)}`;
    }
    this.tell();
  }

  /**
   * Keep it somewhere else from now on: what is there is merged with what is here, and the PDFs
   * attached here are copied there. The PDFs here are never deleted. A PDF already there is kept
   * when it is the same file, or a whole PDF of its own (another computer's copy for the same
   * reference, or one replaced there): it is never written over. An empty one, or the start of this
   * one (a copy cut short), is written over. When the reference here is newer than the one kept there
   * and its PDF differs, this one is written beside it under a new name (r-1-2.pdf) and the moved
   * reference shows that; the one there stays for whoever refers to it. If a PDF
   * here can't be read, one there can't be read, or one can't be written, the library stays where
   * it was and this rejects, saying which. `remember` keeps the choice of place: it is part of the
   * move, so closing the app waits for it too. Gives a sentence to add to the message that it was
   * moved, when its file could not be read at the old place any more or PDFs were already missing there, or ''.
   */
  moveTo(place: LibraryPlace, remember: () => Promise<void> = async () => {}): Promise<string> {
    // (one move at a time: a second waits for the first. Neither that wait nor the one for PDFs being
    // written is for ever: a drive that stopped answering never ends one, and it is said then)
    const before = this.move;
    const run = (async () => {
      const wait = async (p: Promise<unknown>, what: string) => {
        if (!(await settles(p, this.waitMs))) throw new Error(`Your library was not moved, because ${what}. It is still kept where it was. Try again when that is done; if it never ends, start Chemweave again.`);
      };
      if (before) await wait(before, 'it is still being moved from before');
      if (this.attaching.size) await wait(Promise.all(this.attaching), 'a PDF is still being written to it');
      const { unread, missing, kept } = await this.moveNow(place);
      const names = (list: string[]): string => `${list.slice(0, 3).map((t) => `“${t.length > 60 ? `${t.slice(0, 59)}…` : t}”`).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`;
      const note = [
        unread && `Its file in the old place could not be read any more (${unread.replace(/\.$/, '')}), so what was last read from it, with the changes made here since, was moved.`,
        kept.length > 0 && `${kept.length === 1 ? 'One reference or compound you changed here was' : `${kept.length} references and compounds you changed here were`} kept over ${kept.length === 1 ? 'a copy' : 'copies'} in the new folder dated later than now, which only a computer whose clock is ahead can write: ${names(kept)}. Any PDF that was there is still in the folder, beside the one moved with your copy.`,
        missing.length > 0 && `${missing.length === 1 ? 'The PDF of one reference was' : `The PDFs of ${missing.length} references were`} already missing from the old place, so ${missing.length === 1 ? 'it was' : 'they were'} not moved: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}.`,
      ].filter(Boolean).join(' ');
      try { await remember(); } catch (e) {
        // (the next start would open the library where it was before, without what is changed from here on)
        throw new Error(`Your library was moved, but the Library Location setting could not be saved (${e instanceof Error ? e.message : String(e)}), so the next start would open the library where it was before. Choose Library Location again before you close Chemweave.${note && ` ${note}`}`);
      }
      return note;
    })();
    // (one that gave up waiting is over only when the move it waited for is)
    const settled: Promise<void> = Promise.allSettled([before, run]).then(() => { if (this.move === settled) this.move = null; });
    this.move = settled;
    return run;
  }

  /** Whether the library is being moved now (a PDF attached waits until it has been). */
  get moving(): boolean { return this.move !== null; }

  /**
   * Keep a PDF with a reference, in the place the library is kept. One attached while the library
   * is being moved waits for the move, so it goes where the library is afterwards, whether the move
   * worked or not; a move that takes longer than `waitMs` makes it reject, with nothing written. False
   * when the reference isn't in the library any more (nothing is written, and a file written as the
   * reference was deleted is taken away again, where the place takes files away).
   */
  attachPdf(id: string, bytes: Uint8Array): Promise<boolean> {
    const run = this.attachNow(id, bytes);
    const settled = run.then(() => {}, () => {});
    this.attaches.add(settled);
    void settled.then(() => this.attaches.delete(settled));
    return run;
  }

  /** Whether a move or a PDF being attached isn't over yet: closing the app now would lose it. */
  get busy(): boolean { return this.move !== null || this.attaches.size > 0; }

  /**
   * Before the app closes: wait for a move and for PDFs being attached, then save anything waiting,
   * for no longer than `ms` in all. False when something wasn't over by then. (Not part of flush,
   * which a move calls itself.)
   */
  async finish(ms: number): Promise<boolean> {
    const until = Date.now() + ms;
    while (this.busy) {
      if (!(await settles(Promise.all([this.move, ...this.attaches]), Math.max(0, until - Date.now())))) return false;
    }
    return settles(this.flush(), Math.max(0, until - Date.now()));
  }

  private async attachNow(id: string, bytes: Uint8Array): Promise<boolean> {
    const until = Date.now() + this.waitMs;
    while (this.move) {
      if (!(await settles(this.move, Math.max(0, until - Date.now())))) throw new Error('your library is still being moved, so the PDF was not attached. Attach it again when the move is done; if it never ends, start Chemweave again.');
    }
    const refs = this.data.references;
    if (!refs.some((r) => r.id === id)) return false;
    const work = (async () => {
      // (a plain file name made from the id: an id from a shared library file can hold ../ or a drive;
      // and not a file another reference's PDF is kept under)
      const name = pdfFileName(id, refs.filter((x) => x.id !== id && x.pdf).map((x) => x.pdf!));
      const hadIt = refs.some((x) => x.pdf === name);
      await this.place.writeFile(name, bytes);
      this.change((l) => (l.references.some((x) => x.id === id) ? { ...l, references: l.references.map((x) => (x.id === id ? { ...x, pdf: name, modified: Date.now() } : x)) } : l));
      if (this.data.references.some((x) => x.id === id)) return true;
      // (deleted meanwhile: the file goes too, unless it was the reference's before, which Undo brings back with it)
      if (!hadIt) await this.place.removeFile(name).catch(() => {});
      return false;
    })();
    const settled = work.then(() => {}, () => {});
    this.attaching.add(settled);
    void settled.then(() => this.attaching.delete(settled));
    return work;
  }

  /** The move itself. Gives why the library's file at the old place couldn't be read any more, or '', and the PDFs that were gone from there. */
  private async moveNow(place: LibraryPlace): Promise<{ unread: string; missing: string[]; kept: string[] }> {
    // (a live set: what is changed here while the move runs goes with it. The move fills it in once it
    // has read the old place again, since what a colleague wrote there is theirs, not a change of ours)
    const changed = this.changedInMove = new Set<string>();
    try { return await this.moveIn(place, changed); } finally { this.changedInMove = null; }
  }

  /** Only what this copy still holds as it wrote it: an item replaced since by another computer's is that computer's now. */
  private ourChanges(): Set<string> {
    const mine = new Map([...this.data.references, ...this.data.compounds, ...this.data.collections].map((x) => [x.id, contentOf(x)] as const));
    for (const [id, x] of this.changedHere) if (mine.has(id) && mine.get(id) !== x.was) this.changedHere.delete(id);
    return new Set(this.changedHere.keys());
  }

  private async moveIn(place: LibraryPlace, inMove: Set<string>): Promise<{ unread: string; missing: string[]; kept: string[] }> {
    await this.flush();
    // (it is read again first, in its turn after any save: what another computer wrote since goes with it. One
    // that couldn't be read, moved as it is, would be an empty one, merged into the new place, and the one that
    // couldn't be read left behind. One read before, whose file was damaged since, can be moved: what was read
    // of it is here, and the person is told that this is what was moved)
    await (this.saving = this.saving.then(() => this.reload()));
    // (told only now, with the old place read again: a copy a colleague wrote there has taken the
    // place of ours, and it is theirs, so the move must not carry it as a change made here)
    for (const id of this.ourChanges()) inMove.add(id);
    if (this.readWhy) {
      if (!this.wasRead) throw new Error(`Your library was not moved, because it could not be read where it is kept now (${this.readWhy.replace(/\.$/, '')}). It is still kept there.`);
    }
    const from = this.place;
    const find = (p: LibraryPlace, name: string) => (p.findFile ? p.findFile(name) : p.readFile(name));
    const failed: string[] = [];
    const names = new Set(this.data.references.map((r) => r.pdf).filter(isAttachmentName));
    // (what the new place's own library says of each reference: a reference changed here since is newer than the one kept there)
    const newerHere = new Set<string>();
    // (and one dated alike in both, or newer there but with the PDF of the same name)
    const sameAge = new Set<string>();
    // (names the PDFs there already go by, lower-cased: a name a copy would take must not be one of these, whatever its case)
    const taken = new Set<string>();
    let their: LibraryData | null = null;
    // (a library there that can't be read stops the move before any PDF is copied beside it)
    try {
      const text = await place.read();
      const problem = text?.trim() ? libraryTextProblem(text) : null;
      if (problem) throw new Error(problem);
      their = parseLibrary(text);
    } catch (e) {
      const why = e instanceof BlankLibraryError ? 'its file is empty: delete it, or choose another folder' : (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');
      throw new Error(`Your library was not moved, because the library already in the new place could not be read (${why}). It is still kept where it was, and nothing was copied.`);
    }
    const theirRefs = new Map((their?.references ?? []).map((r) => [r.id, r] as const)), theirs = new Map((their?.references ?? []).map((r) => [r.id, r.modified] as const));
    for (const r of their?.references ?? []) if (isAttachmentName(r.pdf)) taken.add(r.pdf.toLowerCase());
    // (a change made here beats the copy there only where that copy is dated later than now: another
    // computer's clock that is ahead, which is what stampedPast writes past. One dated in the past was
    // really changed later there, and keeps its details and its PDF, whatever was changed here since.
    // The clock is read once, so that the PDFs and the library are written by the one reading of it,
    // however long copying the PDFs takes)
    const now = Date.now();
    // (candidates: those the merge really kept are named to the person once it has run, since the
    // copy there can change again while the PDFs are copied, or be deleted, and then win after all)
    const keptIf: { id: string; name: string; mine: string }[] = [];
    const kept: string[] = [];
    const clockAhead = (id: string, t: number | undefined): boolean => inMove.has(id) && t !== undefined && datedAhead(t, now);
    for (const r of this.data.references) {
      // (one deleted there counts as older than a change made here since: the merge brings it back, so it shows this PDF;
      // one the place has no record of, whether its mark expired, the place holds PDFs of its own or its list can't be read, is kept the same way: the maintainer)
      const t = theirs.get(r.id) ?? their?.deleted[r.id];
      // (the person is told which of the changes made here were kept where the date in the new place decided it)
      if (t !== undefined && clockAhead(r.id, t) && r.modified <= t) keptIf.push({ id: r.id, name: r.title.trim() || r.doi || r.id, mine: contentOf(r) });
      if (isAttachmentName(r.pdf) && (t === undefined || r.modified > t || clockAhead(r.id, t))) newerHere.add(r.pdf);
      else if (isAttachmentName(r.pdf) && theirs.has(r.id) && (r.modified === t || theirRefs.get(r.id)!.pdf?.toLowerCase() === r.pdf.toLowerCase())) sameAge.add(r.pdf);
    }
    // (and the compounds kept the same way, by their number or name)
    for (const c of this.data.compounds) {
      const t = (their?.compounds ?? []).find((x) => x.id === c.id)?.modified ?? their?.deleted[c.id];
      if (t !== undefined && clockAhead(c.id, t) && c.modified <= t) keptIf.push({ id: c.id, name: c.label.trim() || c.name?.trim() || c.id, mine: contentOf(c) });
    }
    // (a PDF written beside one that differs, by the name it was first kept under: the moved reference shows it)
    const renamed = new Map<string, string>();
    // (and those whose reference is dated alike there, or newer: it counts as the later one, or the merge would keep the earlier PDF)
    const later = new Set<string>();
    const reserved = new Set([...names].map((n) => n.toLowerCase()));
    for (const n of taken) reserved.add(n);
    // (the names whose PDFs this move has put there or found there: where capitals don't count, one is never the cut-short copy of another)
    const placed = new Set<string>();
    /** The references whose PDFs were gone from the old place before the move, by title. */
    const missing: string[] = [];
    for (const name of names) {
      try {
        const bytes = await find(from, name);
        // (one not here already is not lost by the move)
        if (!bytes) {
          // (one there that can't be read just now is there all the same)
          if (await find(place, name).then((b) => !b, () => false)) {
            const of = this.data.references.find((r) => r.pdf === name)?.title?.trim();
            missing.push(of ? `“${of.length > 80 ? `${of.slice(0, 79)}…` : of}”` : name);
          }
          continue;
        }
        const there = await find(place, name);
        const others = placed.has(name.toLowerCase()) && !!there && there.length !== bytes.length;
        if (!others && (!there || !there.length || isCutShort(there, bytes))) {
          placed.add(name.toLowerCase());
          // (nothing there, an empty file or a copy cut short: the same file again is not written)
          if (!there || there.length !== bytes.length) await place.writeFile(name, bytes);
          continue;
        }
        // a different PDF is there: never written over (another computer's copy for the same reference, or one replaced there)
        // (unless it is an earlier version of this one, which has changes saved at its end: a program that edits the PDF doesn't date the reference)
        const grown = !newerHere.has(name) && sameAge.has(name) && isStartOf(there, bytes);
        if (!newerHere.has(name) && !grown) continue;
        // (the reference here is the newer one, so the moved reference shows this PDF, kept beside the one there under a name of its own)
        let next = '', held: Uint8Array | null = null;
        for (let n = 2; !next; n++) {
          const tryName = name.replace(/(\.[^.]*)?$/, (ext) => `-${n}${ext ?? ''}`);
          if (!isAttachmentName(tryName)) throw new Error('no name for the copy');
          // (never the name of another reference's PDF still to be copied: it would be taken for that one's file there)
          if (reserved.has(tryName.toLowerCase())) continue;
          held = await find(place, tryName);
          // (a copy kept under it by an earlier move is the same file, or the start of it: used again)
          if (!held || isCutShort(held, bytes)) next = tryName;
        }
        // (nor for another PDF moved after it, whose name differs in capitals only)
        reserved.add(next.toLowerCase());
        if (!held || held.length !== bytes.length) await place.writeFile(next, bytes);
        renamed.set(name, next);
        if (grown) later.add(name);
      } catch {
        failed.push(name);
      }
    }
    if (failed.length) {
      const list = failed.slice(0, 5).join(', ') + (failed.length > 5 ? ` and ${failed.length - 5} more` : '');
      throw new Error(`Your library was not moved, because ${failed.length === 1 ? 'a PDF' : `${failed.length} PDFs`} could not be copied to the new place (${list}): a PDF that can't be read here, a file of the same name there that can't be read, or a folder that can't be written stops the move. It is still kept where it was, with all its PDFs.`);
    }
    // (a PDF kept under a new name there: only the library as moved says so)
    // (where the reference there has the newer details, it keeps them)
    const shows = (r: LibReference, pdf: string, last: boolean): LibReference => {
      const other = theirRefs.get(r.id), base = last && other && other.modified > r.modified && !clockAhead(r.id, other.modified) ? other : r;
      return { ...base, pdf, ...(last ? { modified: base.modified + 1 } : {}) };
    };
    const asMoved = (l: LibraryData): LibraryData => (renamed.size ? { ...l, references: l.references.map((r) => (r.pdf !== undefined && renamed.has(r.pdf) && (newerHere.has(r.pdf) || later.has(r.pdf)) ? shows(r, renamed.get(r.pdf)!, later.has(r.pdf)) : r)) } : l);
    // The library is written there in its turn after any save under way, and is kept there only once
    // that has worked: until then it stays as it is, in its old place, so a write that fails leaves
    // nothing of the new place's in it, whatever was changed meanwhile.
    let why: string | null = null, unread = '';
    await (this.saving = this.saving.then(async () => {
      try {
        const mine = this.data;
        unread = this.readWhy;
        const { merged } = await writeMerged(place, asMoved(mine), false, new Set(inMove), now, stampsSeen(their));
        // (named only where this computer's copy did win: one deleted or changed again at the folder
        // while the PDFs were copied is that computer's, and nothing is said of it here)
        const won = new Map([...merged.references, ...merged.compounds].map((x) => [x.id, contentOf(x)] as const));
        for (const k of keptIf) if (won.get(k.id) === k.mine) kept.push(k.name);
        this.place = place;
        this.problem = '';
        this.unsaved = false;
        this.wasRead = true;
        this.readWhy = '';
        // (changes made while it was written, whose own save waits its turn, go there with it)
        const was = this.data;
        this.data = this.data === mine ? merged : mergeLibraries(stampedPast(asMoved(this.data), merged, inMove, now, stampsSeen(their)), merged);
        this.restamped(was);
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
      }
    }));
    // the library couldn't be written there (a folder that can't be written, a full drive): it stays where it was
    if (why !== null) throw new Error(`Your library was not moved, because it could not be saved in the new place (${why}). It is still kept where it was.`);
    this.tell();
    return { unread, missing, kept };
  }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private tell(): void {
    for (const f of this.listeners) {
      try { f(); } catch { /* a window that closed */ }
    }
  }

  /** Change it (saved a moment later). `f` gives the library as it should be; the same object for no change. */
  change(f: (lib: LibraryData) => LibraryData): void {
    const next = f(this.data);
    if (next === this.data) return;
    this.wasTouched = true;
    const was = this.data;
    this.data = stampedAfter(was, next);
    const stampOf = stampsOf(this.data);
    const hold = new Map([...this.data.references, ...this.data.compounds, ...this.data.collections].map((x) => [x.id, contentOf(x)] as const));
    for (const id of changedIds(was, this.data)) { this.changed.add(id); this.changedHere.set(id, { at: stampOf.get(id) ?? Infinity, was: hold.get(id) ?? '' }); this.changedInMove?.add(id); }
    this.tell();
    this.later();
  }

  /**
   * After a merge wrote one of our changes past a stamp still to come, our copy carries the new
   * stamp: `changedHere` is told, or the next move would take the item for one replaced from
   * elsewhere and let a date still to come win over the change made here.
   */
  private restamped(was: LibraryData): void {
    if (!this.changedHere.size || was === this.data) return;
    for (const x of [...this.data.references, ...this.data.compounds, ...this.data.collections]) {
      const ours = this.changedHere.get(x.id);
      // (still the change made here, only stamped later by the merge: remember the stamp it now carries)
      if (ours && ours.at !== x.modified && ours.was === contentOf(x)) this.changedHere.set(x.id, { ...ours, at: x.modified });
    }
  }

  private later(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.saveNow(); }, this.delayMs);
  }

  /** Save now: read what is there, merge, write. `overBlank`: also over a file with nothing in it (startNew). */
  saveNow(overBlank = false): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.writes++;
    this.saving = this.saving.then(async () => {
      const changed = this.changed;
      this.changed = new Set();
      try {
        const mine = this.data;
        const { merged, text } = await writeMerged(this.place, mine, overBlank, changed);
        // what came from elsewhere shows here too: new items, and items changed on another computer
        const came = text !== libraryText(pruneDeleted(mine));
        // a change made while the file was written stays (its own save, queued by change(), writes it), also over one stamped
        // by a computer whose clock is ahead
        const was = this.data;
        this.data = this.data === mine ? merged : mergeLibraries(stampedPast(this.data, merged, this.changed), merged);
        this.restamped(was);
        const hadProblem = this.problem !== '';
        this.problem = '';
        this.unsaved = false;
        this.wasRead = true;
        this.readWhy = '';
        if (came || hadProblem) this.tell();
      } catch (e) {
        for (const id of changed) this.changed.add(id);
        const was = this.problem;
        this.problem = `Your library could not be saved: ${e instanceof Error ? e.message : String(e)}`;
        // tried again later (a cloud folder still syncing), and on closing, unless a change saves it first
        this.unsaved = true;
        if (!this.timer) this.timer = setTimeout(() => { this.timer = null; void this.saveNow(); }, this.retryMs);
        // (the windows are redrawn when there is something new to say, not at each try)
        if (this.problem !== was) this.tell();
      } finally {
        this.writes--;
      }
    });
    return this.saving;
  }

  /** Save anything waiting (before the app closes). */
  async flush(): Promise<void> {
    await this.saving;
    if (this.timer || this.unsaved) await this.saveNow();
    await this.saving;
  }
}

/** The library for where the app is running, in the place this computer chose. */
export async function openLibrary(): Promise<Library> {
  const store = keepStore();
  if (!isTauri()) return new Library(storePlace(store));
  const choice = await readPlaceChoice(store).catch(() => null);
  return new Library(!choice ? placeOnceChosen(store) : choice.folder ? folderPlace(choice.folder) : storePlace(store));
}
