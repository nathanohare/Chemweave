// SI projects kept as one file (.chemsi): a zip of the project folder, as a .docx is a zip of
// Word's parts. Inside is exactly the folder Chem SI Assistant uses, so renaming the file to
// .zip and unzipping it gives that folder back, and a zip of a project folder (an SI Assistant
// snapshot) opens too.
//
// While one is open, Chemweave works in a copy unpacked into its own data folder (the desktop
// app: src-tauri/src/si_file.rs), so editing is as quick as in a folder project; Save packs that
// copy back into the file. `ChangeCounter` wraps the copy's folder to tell when there are changes
// not saved to the file yet. The copy is kept until the project closes, so after a crash its
// changes can be recovered (`source.json` beside it says which file it came from).

import { isSnapshotDocx } from './snapshot-docx';
import { fitName, shownRename, splitRename, windowsSafeName } from './ids';
import type { FolderEntry, SiFolder } from './folder';
import { trimEndChars } from '../text/space-runs';

/** The extension of an SI project file. */
export const SI_FILE_EXT = 'chemsi';
/** Files that open as SI projects: the project file, and a zip of a project's folder. */
export const SI_OPEN_EXTS = [SI_FILE_EXT, 'zip'] as const;

/** Whether a path names an SI project file (rather than a project folder). */
export function isSiFile(path: string): boolean {
  const ext = /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  return (SI_OPEN_EXTS as readonly string[]).includes(ext);
}

/** The file's name without its folder or extension. */
export function siFileStem(path: string): string {
  const name = path.replace(/\\/g, '/').split('/').pop() ?? '';
  return name.replace(/\.[^.]+$/, '') || 'SI Project';
}

/** `path` with the project file's extension (a .zip opened is saved as a .chemsi beside it). */
export function asSiFile(path: string): string {
  return /\.chemsi$/i.test(path) ? path : path.replace(/\.zip$/i, '') + '.' + SI_FILE_EXT;
}

/**
 * Changes that leave the project as it was saved: the lock, Chemweave's own working files in
 * build/, the manuscript check's cache, and the Word snapshot (made again from the project).
 */
export function unsavedChange(rel: string): boolean {
  const r = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  return !/^(\.lock$|build(\/|$)|manuscript\/check\.json$)/.test(r) && !isSnapshotDocx(r);
}

/** What the project file leaves out of the names at the project folder's top: the Word snapshot (made again from the project). */
export function packSkips(names: readonly string[]): string[] {
  return names.filter((n) => isSnapshotDocx(n));
}

/**
 * A project folder that counts its changes, so the tab knows when there are some not saved to
 * the project file yet. `changes` goes up with each; `saved` is what it was at the last save.
 */
export class ChangeCounter implements SiFolder {
  changes = 0;
  saved = 0;
  /** How many of its files could not be written (each said by the page it was typed in). */
  failed = 0;
  onChange: (() => void) | null = null;

  constructor(readonly inner: SiFolder) {}

  get where(): string { return this.inner.where; }
  get beforeChange(): ((rel: string) => Promise<void>) | null | undefined { return this.inner.beforeChange; }
  set beforeChange(f: ((rel: string) => Promise<void>) | null | undefined) { this.inner.beforeChange = f; }

  /** Something to save was done that is in no file here (a decision about others' changes). */
  touch(): void { this.changes++; this.onChange?.(); }

  /** Whether there are changes not in the project file yet. */
  get dirty(): boolean { return this.changes !== this.saved; }

  private changed(rel: string): void {
    if (!unsavedChange(rel)) return;
    this.changes++;
    this.onChange?.();
  }

  private lost(rel: string): void { if (unsavedChange(rel)) this.failed++; }

  readText(rel: string): Promise<string | null> { return this.inner.readText(rel); }
  readBytes(rel: string): Promise<Uint8Array | null> { return this.inner.readBytes(rel); }
  readOrLink(rel: string): Promise<Uint8Array | null | 'link'> { return this.inner.readOrLink?.(rel) ?? this.inner.readBytes(rel); }
  exists(rel: string): Promise<boolean> { return this.inner.exists(rel); }
  list(rel: string, extensions: readonly string[], leftOut?: (why: readonly string[]) => void): Promise<string[]> { return this.inner.list(rel, extensions, leftOut); }
  entries(rel: string, opts?: { hidden?: boolean }): Promise<FolderEntry[]> { return this.inner.entries(rel, opts); }
  remove(rel: string): Promise<void> { return this.inner.remove(rel); }
  keepHiddenCopy(from: string, to: string): Promise<void> { return this.inner.keepHiddenCopy?.(from, to) ?? Promise.resolve(); }

  async writeText(rel: string, text: string): Promise<void> {
    try { await this.inner.writeText(rel, text); } catch (e) { this.lost(rel); throw e; } finally { this.changed(rel); }
  }
  async writeBytes(rel: string, bytes: Uint8Array): Promise<void> {
    try { await this.inner.writeBytes(rel, bytes); } catch (e) { this.lost(rel); throw e; } finally { this.changed(rel); }
  }
  async move(from: string, to: string): Promise<void> {
    try { await this.inner.move(from, to); } finally { this.changed(unsavedChange(from) ? from : to); }
  }
  async removeTrash(rel: string): Promise<void> {
    try { await this.inner.removeTrash(rel); } finally { this.changed(rel); }
  }
}

/** The change counter under a project's folder (under its Undo history), if it is a project file's. */
export function counterOf(folder: SiFolder): ChangeCounter | null {
  let f: SiFolder | undefined = folder;
  for (let i = 0; f && i < 4; i++) {
    if (f instanceof ChangeCounter) return f;
    f = (f as { inner?: SiFolder }).inner;
  }
  return null;
}

/** A folder or file renamed as a project opened: what the note shows, its own name before and after, and how many files are in it. */
interface RenamedItem { folder: boolean; shown: string; was: string; now: string; files: number }

/** What was renamed, a renamed folder once, with its files counted, and not again for each file in it whose own name was kept. */
function renamedItems(renamed: readonly string[]): RenamedItem[] {
  const folders = new Map<string, RenamedItem>();
  const out = new Set<RenamedItem>();
  for (const r of renamed) {
    const paths = splitRename(r);
    // (an empty folder's own note: "AUX/ → _AUX/")
    const empty = !!paths && paths[0].endsWith('/') && paths[1].endsWith('/');
    const from = (paths?.[0] ?? r).replace(/\/$/, '').split('/'), to = (paths?.[1] ?? r).replace(/\/$/, '').split('/');
    const last = from.length - 1;
    if (!paths || from.length !== to.length) { out.add({ folder: false, shown: shownRename(r), was: from[last], now: to[to.length - 1], files: 0 }); continue; }
    let deepest: RenamedItem | null = null;
    for (let d = 0; d < (empty ? from.length : last); d++) {
      if (from[d] === to[d]) continue;
      const shown = `${from.slice(0, d + 1).join('/')}/ → ${to.slice(0, d + 1).join('/')}/`;
      const f = folders.get(shown) ?? { folder: true, shown, was: from[d], now: to[d], files: 0 };
      folders.set(shown, f);
      if (!empty) f.files++;
      deepest = f;
    }
    if (!empty && from[last] !== to[last]) out.add({ folder: false, shown: shownRename(r), was: from[last], now: to[last], files: 0 });
    else if (deepest) out.add(deepest);
  }
  return [...out];
}

/**
 * The note for what a project file held beside the project's own folder, which is moved into the
 * project as it is opened (si_file.rs beside_project, unpack-memory.ts): its old and new paths are
 * of different depths, which nothing renamed inside the project is.
 */
function movedNote(moved: readonly string[]): string {
  const shown = moved.slice(0, 3).map(shownRename).join(', ') + (moved.length > 3 ? ` and ${moved.length - 3} more` : '');
  const one = moved.length === 1;
  return `${one ? 'A file or folder' : 'Files or folders'} in the project file sat beside the project's folder rather than in it, so ${one ? 'it was' : 'they were'} moved into the project: ${shown}. Saving the project keeps ${one ? 'it' : 'them'} there.`;
}

/** The note for what sat beside the project's folder in a project file and was left there, or '' with none. */
export function leftBesideNote(left: readonly string[]): string {
  if (!left.length) return '';
  const shown = left.slice(0, 3).join(', ') + (left.length > 3 ? ` and ${left.length - 3} more` : '');
  const one = left.length === 1;
  return `${one ? 'A file' : 'Files'} in the project file sat beside the project's folder and ${one ? 'was' : 'were'} left there: ${shown}. A project keeps neither another project file (.chemsi) nor a Word snapshot inside it, so saving this project will not hold ${one ? 'it' : 'them'}.`;
}

/** The note for files and folders renamed as an SI project was opened (Windows-unsafe names, or names shared with another file or folder), and for what was moved into the project from beside its folder. */
export function renamedNote(renamed: readonly string[]): string {
  // (moved, not renamed: its new path is one folder deeper than its old one. Told apart in one
  // pass: a list of many entries would otherwise be looked through once for each of them)
  const moved: string[] = [], rest: string[] = [];
  for (const r of renamed) {
    const paths = splitRename(r);
    (paths && paths[0].replace(/\/$/, '').split('/').length !== paths[1].replace(/\/$/, '').split('/').length ? moved : rest).push(r);
  }
  if (!rest.length) return movedNote(moved);
  const items = renamedItems(rest);
  const one = items.length === 1;
  const list = items.map((x) => (x.files > 1 ? `${x.shown} (${x.files} files)` : x.shown));
  const shown = list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');
  const bytes = (s: string): number => new TextEncoder().encode(s).length;
  let unsafe = 0, long = 0;
  for (const { was, now } of items) {
    // (a name too long for Windows, cut to fit, is one Windows can't use too)
    if (fitName(windowsSafeName(was)) !== was) unsafe++;
    // (one Windows can use, in letters of several bytes each, cut for this computer's disk: si_file.rs
    // fit_disk; one still that long after it was renamed was not cut, so it was renamed for another reason)
    else if (bytes(was) > 255 && bytes(now) <= 255) long++;
  }
  const count = (n: number, what: string): string[] => (n ? [n === 1 ? `a ${what}` : `${n} ${what}s`] : []);
  const folders = items.filter((x) => x.folder).length;
  const what = [...count(folders, 'folder'), ...count(items.length - folders, 'file')].join(' and ');
  const subject = `${what.charAt(0).toUpperCase()}${what.slice(1)} in this project`;
  const names = one ? 'has a name' : 'have names';
  const reason = unsafe === items.length ? `${subject} ${names} Windows can't use`
    : long === items.length ? `${subject} ${names} too long for this computer`
    : unsafe + long === 0
      ? `${subject} ${one ? 'shares a name' : 'share names'} with ${one ? 'another file or folder' : 'other files or folders'} in the project file`
      : `${subject} have names that could not be kept as they were (names Windows can't use${long ? ', names too long for this computer,' : ','} or names shared with another file or folder)`;
  const said = `${reason}, so ${one ? 'it was' : 'they were'} renamed: ${shown}. Anything in the project that names ${one ? 'it' : 'them'} by the old name won't find ${one ? 'it' : 'them'}, and saving keeps the new ${one ? 'name' : 'names'}.`;
  return moved.length ? `${said} ${movedNote(moved)}` : said;
}

/** Where an open project file's copy is: `working` is deleted when it closes; `root` is the project's folder in it. */
export interface SiWorking {
  working: string;
  root: string;
  /** Files given another name as the project was unpacked ("sections/aux.cdxml → sections/_aux.cdxml"):
   *  on Windows a name it can't use (a device's, or one with a colon) is made one it can, and kept. */
  renamed?: string[];
  /** Names that sat beside the project's folder in the file and were left there: a project file (.chemsi) or a Word snapshot, which a project keeps neither of. */
  leftBeside?: string[];
}

/**
 * What `source.json` in a working folder says: the file it was unpacked from (null: never saved
 * yet), its title, whether it has changes not saved to the file, the file as it was when last
 * opened or saved (to tell whether it changed elsewhere since), and where the project's folder is.
 */
export interface SiSource { file: string | null; title: string; opened: string; unsaved: boolean; stamp: { modified: number; size: number } | null; root: string; renamed?: string[]; /** When it was written (ms since 1970, later for each one of a run): which of a folder's two notes is the newer (SiFiles.note). */ at?: number }

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** Whether a pack failed because its place has another file now than the one it was to replace (src-tauri/src/si_file.rs PACK_TAKEN). */
export const isPackTaken = (e: unknown): boolean => String(e instanceof Error ? e.message : e).startsWith('Another program saved a file there');

/** The desktop app's side of project files (src-tauri/src/si_file.rs). */
export class SiFiles {
  constructor(private invoke: Invoke) {}

  /** Unpack a project file into a new working copy. */
  unpack(file: string): Promise<SiWorking> { return this.invoke<SiWorking>('si_unpack', { file }); }
  /** A new, empty working folder for a project not saved as a file yet, its folder named `name`. */
  fresh(name: string): Promise<SiWorking> { return this.invoke<SiWorking>('si_new_working', { name }); }
  /** Pack a project folder into `file` (written beside it, then put in its place). Its size in bytes. `over`: the stamp of the file it may replace (null: none was there); when another is there by then, it is left and the error is one isPackTaken knows. */
  pack(root: string, file: string, skip: string[] = [], token?: string, over?: string | null): Promise<number> { return this.invoke<number>('si_pack', { root, file, skip, token, over: over === null ? '' : over }); }
  /** Stop the pack made under `token` before it replaces its file (Don't Save chosen while an AutoSave packed). */
  cancelPack(token: string): Promise<void> { return this.invoke<void>('si_pack_cancel', { token }); }
  /** Delete a working copy (only ever one inside Chemweave's own working folder). */
  discard(w: SiWorking): Promise<void> { return this.invoke<void>('si_discard_working', { working: w.working }); }
  /** Working copies left from before (a crash): for recovery. */
  leftOver(): Promise<LeftOver[]> { return this.invoke('si_list_working'); }

  private notedAt = 0;
  /**
   * Note in the working copy which file it is (for recovery after a crash). When a note of unsaved
   * changes can't be written over the one there (another program holds that file), it goes in a file
   * beside it: the older one says nothing is unsaved, and recovery would delete the copy for it.
   */
  async note(w: SiWorking, src: SiSource): Promise<void> {
    let at = this.notedAt = Math.max(Date.now(), this.notedAt + 1);
    const put = (name: string) => this.invoke('write_text_file', { path: joinPath(w.working, name), contents: JSON.stringify({ ...src, at }, null, 1) });
    try { await put('source.json'); } catch (e) {
      if (!src.unsaved) throw e;
      // (the computer's clock may be behind what it was when that one was written; a note begun after this one is the newer one still)
      const had = (await this.noteIn(w.working, 'source.json'))?.at ?? 0;
      if (had >= at && this.notedAt === at) at = this.notedAt = had + 1;
      await put('source-unsaved.json');
    }
  }
  /** What the newer of a working folder's notes says (note); null when neither can be read. */
  async source(working: string): Promise<SiSource | null> {
    const [one, two] = await Promise.all([this.noteIn(working, 'source.json'), this.noteIn(working, 'source-unsaved.json')]);
    return two && (two.at ?? 0) > (one?.at ?? 0) ? two : one;
  }
  private async noteIn(working: string, name: string): Promise<SiSource | null> {
    try {
      const got = JSON.parse(await this.invoke<string>('read_text_file', { path: joinPath(working, name) })) as Partial<SiSource>;
      const st = got.stamp && typeof got.stamp === 'object' && typeof got.stamp.modified === 'number' && typeof got.stamp.size === 'number' ? { modified: got.stamp.modified, size: got.stamp.size } : null;
      const renamed = Array.isArray(got.renamed) ? got.renamed.filter((x): x is string => typeof x === 'string' && !!x) : undefined;
      return {
        file: typeof got.file === 'string' ? got.file : null, title: typeof got.title === 'string' ? got.title : '', opened: typeof got.opened === 'string' ? got.opened : '',
        // (only a note that says so in as many words has nothing unsaved: one without the word may hold the only copy of changes, and is offered)
        unsaved: got.unsaved !== false, stamp: st, root: typeof got.root === 'string' ? got.root : '',
        ...(renamed?.length ? { renamed } : {}), ...(typeof got.at === 'number' ? { at: got.at } : {}),
      };
    } catch {
      return null;
    }
  }
}

/** A working copy found at start: whether this run of the app made it, the project's folder in it ("" when none), and whether its delete was cut short. */
export interface LeftOver { working: string; modified: number; mine: boolean; root: string; deleting?: boolean }

/** How old a working copy with no project folder and no note may get before it is deleted at start. */
export const STRAY_COPY_DAYS = 14;

/**
 * What becomes of a working copy found at start: left alone (this run made it: it may be opening
 * now, or it is open), deleted (its note says nothing is unsaved: a linked document's read-only
 * copy, or a copy with every change saved), or offered back. A copy whose note is missing or
 * can't be read is offered rather than deleted: it may hold the only copy of changes. One whose
 * project folder isn't found can't be opened as a project, so it is left alone, unless its note
 * says everything in it was saved, or it has no note at all (an unpack cut short, most likely; a note that
 * doesn't say whether changes are unsaved is kept, as unsaved)
 * and its folder was last changed more than STRAY_COPY_DAYS ago (`now`, ms), so it isn't kept
 * forever. A note that says changes are unsaved keeps it, however old. One whose delete was cut short
 * (its changes saved or given up by then) is deleted, whatever its note says.
 */
export function recoveryAction(l: LeftOver, src: SiSource | null, open: ReadonlySet<string>, now = Date.now()): 'skip' | 'discard' | 'offer' {
  if (l.mine || open.has(l.working)) return 'skip';
  if (l.deleting) return 'discard';
  if (src && !src.unsaved) return 'discard';
  if (!l.root) return !src && l.modified > 0 && now - l.modified > STRAY_COPY_DAYS * 24 * 3600 * 1000 ? 'discard' : 'skip';
  return 'offer';
}

/** `dir` and a name, with the separator `dir` uses. */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return trimEndChars(dir, '\\/') + sep + name;
}
