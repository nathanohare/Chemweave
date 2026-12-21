// Where the library is kept, and keeping it there. By default it sits in the app's own data
// folder (in a browser, the page's storage); in the desktop app it can instead be kept in a
// folder you pick, such as one in OneDrive or on a lab drive, so it follows you between
// computers or is shared by the group. Each save reads what is there first and merges it in
// (mergeLibraries), so changes made on another computer meanwhile are kept.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { getChecked, keepStore, putText, type KeepStore } from '../keep/store';
import { joinPath } from '../io/workspace-file';
import { isDeviceName } from '../si/ids';
import { emptyLibrary, libraryText, libraryTextProblem, mergeLibraries, parseLibrary, pruneDeleted, type LibraryData } from './library';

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
      if (!got && isTauri()) throw new Error(`${name} is in your library's folder but could not be read`);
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
      await invoke('write_binary_file', data, { headers: { path: encodeURIComponent(path) } });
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

/** Where this computer keeps its library: the app's store, or a folder (kept in the app's store, as it belongs to this computer). */
export interface PlaceChoice { folder: string | null }

const PLACE_KEY = 'library/place.json';

/**
 * Where this computer keeps its library. No choice kept (or one that isn't a choice) is the app's
 * own folder; a choice that is there but can't be read (locked, a disk error) or read as JSON (cut
 * short) throws, so the library is never taken to be kept in the app's own folder when it is in a
 * folder chosen.
 */
export async function readPlaceChoice(store: KeepStore): Promise<PlaceChoice> {
  const b = await getChecked(store, PLACE_KEY);
  const text = b ? new TextDecoder().decode(b) : '';
  if (!text.trim()) return { folder: null };
  // (a choice cut short, as by a power cut while it was written, is not read: it may have named a
  // folder, so it is taken as one that can't be read, never as the app's own folder)
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('damaged, cut short'); }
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

export function writePlaceChoice(store: KeepStore, c: PlaceChoice): Promise<void> {
  return putText(store, PLACE_KEY, JSON.stringify(c));
}

/**
 * The library while the app is open: loaded the first time it is needed, changed in memory
 * (each change tells the listeners), and saved a moment after the last change, merged with
 * whatever another computer wrote to the same place meanwhile.
 */
export class Library {
  private data: LibraryData = emptyLibrary();
  private loading: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  /** While a move writes the library to its new place: the changes made meanwhile, to make again if the move fails. */
  private replay: ((lib: LibraryData) => LibraryData)[] | null = null;
  private listeners = new Set<() => void>();
  /** Why the last read or save failed (said in the windows), or ''. */
  problem = '';
  /** Whether the library in its place was read (or saved over, merged) since the app started: everything in it is known here. */
  private wasRead = false;
  /** Why it could not be read, the last time it couldn't. */
  private readWhy = '';
  /** A save failed: changes here are still to be written (tried again a while later, and on closing). */
  private unsaved = false;

  /** `retryMs`: how long after a failed save it is tried again. */
  constructor(public place: LibraryPlace, private delayMs = 800, private retryMs = 30_000) {}

  get loaded(): boolean { return this.loading !== null; }

  /** The library as it is now (load() first). */
  get now(): LibraryData { return this.data; }

  /** Why changes made here aren't saved, while they aren't and the last read or save failed, or ''. */
  get unsavedWhy(): string { return this.unsaved || this.timer ? this.problem : ''; }

  /** Whether the library's file is there with nothing in it. */
  async isBlank(): Promise<boolean> {
    try { await this.place.read(); return false; } catch (e) { return e instanceof BlankLibraryError; }
  }

  /** Start a new library in a file that is blank, holding what is here now (a file that isn't blank any more is merged, not written over). */
  async startNew(): Promise<void> {
    if (await this.isBlank()) await this.place.write(libraryText(emptyLibrary()));
    await this.saveNow();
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
      return parseLibrary(text);
    } catch (e) {
      this.readWhy = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  /** Read it from its place, once (later calls wait for the same read). */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      try {
        this.data = await this.readThere();
      } catch (e) {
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
      this.data = mergeLibraries(there, this.data);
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
   * it was and this rejects, saying which.
   */
  async moveTo(place: LibraryPlace): Promise<void> {
    await this.flush();
    await this.load();
    // (a library that couldn't be read is read again first: moved as it is, it would be an empty one,
    // merged into the new place, and the one that couldn't be read left behind. One read before, whose
    // file was damaged since, can be moved: everything in it is here)
    if (this.problem) {
      await this.reload();
      if (!this.wasRead) throw new Error(`Your library was not moved, because it could not be read where it is kept now (${this.readWhy.replace(/\.$/, '')}). It is still kept there.`);
    }
    // (the library as the move starts, and every change made from here on, to make again on it if the move fails)
    const was = { place: this.place, data: this.data, problem: this.problem, unsaved: this.unsaved };
    const since: ((lib: LibraryData) => LibraryData)[] = [];
    this.replay = since;
    try {
      await this.moveFrom(place, was, since);
    } finally {
      if (this.replay === since) this.replay = null;
    }
  }

  private async moveFrom(place: LibraryPlace, was: { place: LibraryPlace; data: LibraryData; problem: string; unsaved: boolean }, since: ((lib: LibraryData) => LibraryData)[]): Promise<void> {
    const from = this.place;
    const find = (p: LibraryPlace, name: string) => (p.findFile ? p.findFile(name) : p.readFile(name));
    const failed: string[] = [];
    const names = new Set(this.data.references.map((r) => r.pdf).filter(isAttachmentName));
    // (what the new place's own library says of each reference: a reference changed here since is newer than the one kept there)
    const newerHere = new Set<string>();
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
    const theirs = new Map((their?.references ?? []).map((r) => [r.id, r.modified] as const));
    for (const r of their?.references ?? []) if (isAttachmentName(r.pdf)) taken.add(r.pdf.toLowerCase());
    for (const r of this.data.references) {
      // (one deleted there counts as older than a change made here since: the merge brings it back, so it shows this PDF;
      // one the place has no record of, whether its mark expired, the place holds PDFs of its own or its list can't be read, is kept the same way: the maintainer)
      const t = theirs.get(r.id) ?? their?.deleted[r.id];
      if (isAttachmentName(r.pdf) && (t === undefined || r.modified > t)) newerHere.add(r.pdf);
    }
    // (a PDF written beside one that differs, by the name it was first kept under: the moved reference shows it)
    const renamed = new Map<string, string>();
    const reserved = new Set([...names].map((n) => n.toLowerCase()));
    for (const n of taken) reserved.add(n);
    for (const name of names) {
      try {
        const bytes = await find(from, name);
        // (one not here already is not lost by the move)
        if (!bytes) continue;
        const there = await find(place, name);
        if (!there || !there.length || isStartOf(there, bytes)) {
          // (nothing there, an empty file or a copy cut short: the same file again is not written)
          if (!there || there.length !== bytes.length) await place.writeFile(name, bytes);
          continue;
        }
        // a different PDF is there: never written over (another computer's copy for the same reference, or one replaced there)
        if (!newerHere.has(name)) continue;
        // (the reference here is the newer one, so the moved reference shows this PDF, kept beside the one there under a name of its own)
        let next = '', held: Uint8Array | null = null;
        for (let n = 2; !next; n++) {
          const tryName = name.replace(/(\.[^.]*)?$/, (ext) => `-${n}${ext ?? ''}`);
          if (!isAttachmentName(tryName)) throw new Error('no name for the copy');
          // (never the name of another reference's PDF still to be copied: it would be taken for that one's file there)
          if (reserved.has(tryName.toLowerCase())) continue;
          held = await find(place, tryName);
          // (a copy kept under it by an earlier move is the same file, or the start of it: used again)
          if (!held || isStartOf(held, bytes)) next = tryName;
        }
        if (!held || held.length !== bytes.length) await place.writeFile(next, bytes);
        renamed.set(name, next);
      } catch {
        failed.push(name);
      }
    }
    if (failed.length) {
      const list = failed.slice(0, 5).join(', ') + (failed.length > 5 ? ` and ${failed.length - 5} more` : '');
      throw new Error(`Your library was not moved, because ${failed.length === 1 ? 'a PDF' : `${failed.length} PDFs`} could not be copied to the new place (${list}): a PDF that can't be read here, a file of the same name there that can't be read, or a folder that can't be written stops the move. It is still kept where it was, with all its PDFs.`);
    }
    // (the new place is read before the library goes there: a change made meanwhile is in this.data, merged below)
    let there = emptyLibrary();
    try { there = parseLibrary(await place.read()); } catch { /* a new place */ }
    this.place = place;
    const mine = renamed.size ? { ...this.data, references: this.data.references.map((r) => (r.pdf !== undefined && renamed.has(r.pdf) && newerHere.has(r.pdf) ? { ...r, pdf: renamed.get(r.pdf)! } : r)) } : this.data;
    this.data = mergeLibraries(there, mine);
    this.tell();
    await this.saveNow();
    // the library couldn't be written there (a folder that can't be written, a full drive): it stays where it was
    if (this.problem) {
      const why = this.problem.replace(/^Your library could not be saved: /, '');
      if (this.timer) { clearTimeout(this.timer); this.timer = null; }
      // (a change made meanwhile is kept, made again on the library as it was, never the one merged with the new place's)
      let data = was.data;
      for (const f of since) data = f(data);
      Object.assign(this, { place: was.place, problem: was.problem, unsaved: was.unsaved || data !== was.data, data });
      this.tell();
      if (this.unsaved) this.later();
      throw new Error(`Your library was not moved, because it could not be saved in the new place (${why}). It is still kept where it was.`);
    }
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
    this.replay?.push(f);
    this.data = next;
    this.tell();
    this.later();
  }

  private later(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.saveNow(); }, this.delayMs);
  }

  /** Save now: read what is there, merge, write. */
  saveNow(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.saving = this.saving.then(async () => {
      try {
        // what is there now; if it can't be read (a cloud folder not synced, a file half written),
        // nothing is written over it: the changes wait here, and are saved with the next change
        let text = await this.place.read();
        const mine = this.data;
        let merged: LibraryData, text2: string;
        for (let i = 0; ; i++) {
          const problem = text?.trim() ? libraryTextProblem(text) : null;
          if (problem) throw new Error(problem);
          const there: LibraryData | null = text ? parseLibrary(text) : null;
          merged = pruneDeleted(there ? mergeLibraries(there, mine) : mine);
          text2 = libraryText(merged);
          // another computer sharing the folder may have written since the read: read it again just
          // before writing, and if it changed, merge what is there now (a few times at most). That
          // read failing stops the save too (a file that appeared and is locked, a folder gone): it
          // is never taken for the file as first read, which may have been none
          const now = await this.place.read();
          if (now === text || i >= 3) break;
          text = now;
        }
        await this.place.write(text2);
        // and one may write between that last read and the write here: read it back, and what it
        // wrote is merged in and written again (a few times at most). Without a lock on the file
        // (which a cloud folder can't give) this makes a lost change much less likely, not impossible
        for (let i = 0; i < 3; i++) {
          const back = await this.place.read().catch(() => null);
          if (!back?.trim() || back === text2 || libraryTextProblem(back)) break;
          merged = pruneDeleted(mergeLibraries(parseLibrary(back), merged));
          const again = libraryText(merged);
          if (again === back) { text2 = again; break; }
          text2 = again;
          await this.place.write(text2);
        }
        // what came from elsewhere shows here too: new items, and items changed on another computer
        const came = text2 !== libraryText(pruneDeleted(mine));
        // a change made while the file was written stays (its own save, queued by change(), writes it)
        this.data = this.data === mine ? merged : mergeLibraries(this.data, merged);
        const hadProblem = this.problem !== '';
        this.problem = '';
        this.unsaved = false;
        this.wasRead = true;
        if (came || hadProblem) this.tell();
      } catch (e) {
        const was = this.problem;
        this.problem = `Your library could not be saved: ${e instanceof Error ? e.message : String(e)}`;
        // tried again later (a cloud folder still syncing), and on closing, unless a change saves it first
        this.unsaved = true;
        if (!this.timer) this.timer = setTimeout(() => { this.timer = null; void this.saveNow(); }, this.retryMs);
        // (the windows are redrawn when there is something new to say, not at each try)
        if (this.problem !== was) this.tell();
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
