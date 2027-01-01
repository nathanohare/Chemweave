// Where an SI project's files are: a folder on this computer (the desktop app), or, for the
// tests, a folder kept in memory. Paths inside it are relative and use "/".

import { rawBytes } from '../io/raw-bytes';
import { trimEndChars } from '../text/space-runs';
import { decodeUnmarked } from '../text/code-page';
import { said } from '../error-text';

export interface SiFolder {
  /** The folder's own path or name, as shown to the person. */
  readonly where: string;
  /** A file's text (null when there is no such file). */
  readText(rel: string): Promise<string | null>;
  readBytes(rel: string): Promise<Uint8Array | null>;
  /**
   * As readBytes, but 'link' for a file read as absent because it, or a folder on the way to it,
   * is a link below the project folder (never read through). Left out by a folder that has no
   * such links (one in memory).
   */
  readOrLink?(rel: string): Promise<Uint8Array | null | 'link'>;
  /** What the step of Undo that is open wrote to this file is taken off again, and another program's save stays in it (journal.ts). */
  leaveOut?(rel: string): void;
  /** Write a file whole (through a temporary file, so a failure never leaves half of one); folders it needs are made. */
  writeText(rel: string, text: string): Promise<void>;
  writeBytes(rel: string, bytes: Uint8Array): Promise<void>;
  exists(rel: string): Promise<boolean>;
  /** Every file under `rel` (and the folders inside it) with one of these extensions, as paths from the project folder. */
  /** (`leftOut` is called with why, when a folder inside couldn't be listed or there are too many files, so the list isn't whole.) */
  list(rel: string, extensions: readonly string[], leftOut?: (why: readonly string[]) => void): Promise<string[]>;
  /** Move a file or folder (to the Trash); `to` must not be there yet. */
  move(from: string, to: string): Promise<void>;
  /** Delete one file (the lock), if it is there. */
  remove(rel: string): Promise<void>;
  /** The files and folders directly inside `rel` (hidden ones left out unless `opts.hidden` is set), sorted by name; [] when there is no such folder. A file's size in bytes and when it last changed (ms since 1970) are given when known. */
  entries(rel: string, opts?: { hidden?: boolean }): Promise<FolderEntry[]>;
  /** Delete a folder of the project's Trash (trash/ itself or one entry in it), or of Chemweave's undo holding folder (build/chemweave-undo), with everything in it. Nothing else can be deleted this way. */
  removeTrash(rel: string): Promise<void>;
  /** If `from` is a kept hidden file of the opened project file, keep `to` with it too so saving does not drop the copy. */
  keepHiddenCopy?(from: string, to: string): Promise<void>;
  /**
   * Asked before each change to the folder (not the lock, nor build/): the open project checks
   * here that it may still write (it still has the lock, the folder is still there), and throws
   * when it may not. Set by the project; folders that wrap another pass changes to it.
   */
  beforeChange?: ((rel: string) => Promise<void>) | null;
}

/** One file or folder directly inside a folder: its size in bytes and when it last changed (ms since 1970) when known. */
/**
 * `link`: a link (or junction) to another place; `appData`: a portable copy's data folder (its
 * settings and keys). The project's own copies (snapshots, packing) never take either.
 */
export interface FolderEntry { name: string; folder: boolean; size?: number; modified?: number; /** For a folder kept in memory, whose files have no time: another number each time a file changes, this session only. */ change?: number; link?: boolean; appData?: boolean }

/**
 * Where, at the project folder's top, Chemweave's own files for its special folder `name` (`build`,
 * `snapshots`) land when there is no folder by that very name: a folder by it in other (ASCII)
 * letter case (Build/) that the folder finds by the lower-case name too. That is a disk that
 * doesn't tell case apart (Windows, macOS as set up out of the box), where Chemweave writes build/
 * into the person's Build/. Chemweave never makes a Build/ itself, so that folder is the person's
 * own and stays in the project's copies; only what Chemweave put in it is left out (ownInSpecial).
 * On a disk that tells case apart, and in the web's folder in memory, null. Null when there is a
 * folder by that very name, which is the one left out whole (build/ from every copy, snapshots/
 * from snapshots; a project file keeps snapshots/).
 */
export async function sharedSpecialFolder(folder: SiFolder, top: Iterable<{ name: string; folder: boolean }>, name: 'build' | 'snapshots'): Promise<string | null> {
  let other: string | null = null;
  for (const e of top) {
    if (e.name === name) return null;
    // (ASCII letters only, tested before lower-casing: "\u212a" (KELVIN SIGN) lower-cases to "k")
    if (other === null && e.folder && /^[a-z]+$/i.test(e.name) && e.name.toLowerCase() === name) other = e.name;
  }
  // (asked only when there is one: a disk that tells case apart has no `name` beside it, nor does
  // memory, which keeps every name as written)
  return other !== null && (await folder.exists(name).catch(() => false)) ? other : null;
}

/**
 * What Chemweave itself puts in its special folder, by the name inside it: in build/, the undo
 * holding folder (UNDO_HOLDING); in snapshots/, the snapshots, by the very names Save Snapshot
 * gives them (snapshot.ts saveSnapshot: date, time to the second, the label as a slug, a number
 * in brackets for a second one), so a zip of the person's own named by a date is kept. Left out
 * of the project's copies from a shared folder (sharedSpecialFolder).
 */
export function ownInSpecial(name: 'build' | 'snapshots', entry: string, folder: boolean): boolean {
  return name === 'build' ? folder && entry === 'chemweave-undo' : !folder && OWN_SNAPSHOT.test(entry);
}
const OWN_SNAPSHOT = /^\d{4}-\d{2}-\d{2}_\d{6}(?:_[a-z0-9_-]{1,48})?(?: \(\d+\))?\.zip$/;

/** Changes that are never held up: the lock itself, and Chemweave's own working files in build/. */
const unguarded = (rel: string): boolean => /^(\.lock$|build(\/|$))/.test(rel);

/** Where Chemweave keeps files that Undo took away, until Redo puts them back (build/ is never part of the project). */
export const UNDO_HOLDING = 'build/chemweave-undo';

/** Whether `rel` is the project's trash folder or one entry directly inside it (or the same of the undo holding folder). */
export function isTrashPath(rel: string): boolean {
  try {
    return /^(trash|build\/chemweave-undo)(\/[^/]+)?$/.test(norm(rel));
  } catch {
    return false;
  }
}

/**
 * Project text is UTF-8, but a file saved by another editor (Notepad's "ANSI", Windows-1252)
 * is still read rather than failing (decodeUnmarked, as an instrument's report is read).
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  return decodeUnmarked(bytes.subarray(start));
}

/** A text file as the program works with it: line ends are "\n" whatever editor saved it (as SI Assistant reads them). */
export function decodeTextFile(bytes: Uint8Array): string {
  return decodeText(bytes).replace(/\r\n/g, '\n');
}

/** Something outside the project folder was asked for (a path with ".." in a project file). */
export class SiPathError extends Error {}

/** A path from the project folder, tidied; one that would leave the folder ("..") is refused. */
/** For reading: a path outside the project is simply not there. */
function inside(rel: string): string | null {
  try { return norm(rel); } catch { return null; }
}

function norm(rel: string): string {
  const r = rel.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
  if (r.split('/').some((x) => x === '..' || x === '.')) throw new SiPathError(`“${rel}” is not a file of this project (a path in a project file points outside the project folder), so it was left alone.`);
  return r;
}
const extOf = (p: string): string => (/\.([^./]+)$/.exec(p)?.[1] ?? '').toLowerCase();

/** SI project files Chemweave writes itself, so leftover `<base>.<pid>-<n>.saving` temp files from earlier versions are still ignored while user files like `x.1-2.saving` are kept. */
const LEGACY_SI_TEMP_BASES = new Set([
  'project.json', 'references.json', 'section.json', 'compound.json', 'scheme.json',
  'front.json', 'entry.json', 'check.json', 'dismissed.json',
  'chemweave-custom-text.json', 'chemweave-flags.json', 'chemweave-preview-format.json',
  'chemweave-styles.json', 'dictionary.txt', 'source.json',
]);

/** The AI keys file by any name the system may open it by, or a kept damaged copy (matches ai.rs is_key_file_name): one of a longer name, "ai-keys.jsonl", is the person's own. */
export const isKeyFileName = (name: string): boolean => /^ai-keys\.json(?![a-z0-9])/i.test(name);

/** A file the app or the system makes in a project folder for itself, never part of the project (matches src-tauri/src/si_file.rs app_file and ai.rs is_key_file_name). */
export function isAppFile(name: string): boolean {
  if (isKeyFileName(name)) return true;
  if (name === '.lock' || name === '.DS_Store' || name === '.~hidden-kept' || name === '.~hidden-kept.moved' || (name.startsWith('.~hidden-kept.') && name.endsWith('.writing')) || name.startsWith('.~lock.') || name.startsWith('.~sweep.')) return true;
  if (name.startsWith('.') && name.includes('.saving-')) return true;
  const m = /^(.+)\.\d+-\d+\.saving$/.exec(name);
  if (!m) return false;
  const base = m[1];
  return (base.startsWith('.~saving.') && base.length > '.~saving.'.length) || LEGACY_SI_TEMP_BASES.has(base.toLowerCase());
}

/** A folder kept in memory (for the tests, and for trying the SI Project tab without files). */
export class MemoryFolder implements SiFolder {
  files = new Map<string, Uint8Array>();
  beforeChange: ((rel: string) => Promise<void>) | null = null;
  /** The hidden files the project file it was opened from held (not the app's own): saving keeps these, and no other hidden file (as the desktop app's KEPT_HIDDEN, si_file.rs). */
  keptHidden = new Set<string>();
  /** Files given another name when a project file was unpacked ("sections/aux.cdxml → sections/_aux.cdxml"). */
  renamed: string[] = [];
  /** The project's own folder in that file ("" at its top, or the one folder there): the paths in `renamed` start above it. */
  renamedRoot = '';
  /** Names that sat beside the project's folder in that file and were left there: a project file (.chemsi) or a Word snapshot, which a project keeps neither of. */
  leftBeside: string[] = [];
  constructor(readonly where = 'memory') {}
  /** Each file's `change` number, by its bytes: new bytes for a path, or bytes written again, are a change. */
  private changes = new WeakMap<Uint8Array, number>();
  private changed = 0;
  private changedAt(k: string): number {
    const bytes = this.files.get(k)!;
    let at = this.changes.get(bytes);
    if (at === undefined) this.changes.set(bytes, (at = ++this.changed));
    return at;
  }
  private async ask(rel: string): Promise<void> { if (this.beforeChange && !unguarded(rel)) await this.beforeChange(rel); }

  async readText(rel: string): Promise<string | null> {
    const b = this.files.get(inside(rel) ?? '\0');
    return b ? decodeTextFile(b) : null;
  }
  async readBytes(rel: string): Promise<Uint8Array | null> { return this.files.get(inside(rel) ?? '\0') ?? null; }
  async writeText(rel: string, text: string): Promise<void> { const r = norm(rel); await this.ask(r); this.files.set(r, new TextEncoder().encode(text)); }
  async writeBytes(rel: string, bytes: Uint8Array): Promise<void> { const r = norm(rel); await this.ask(r); this.changes.delete(bytes); this.files.set(r, bytes); }
  async exists(rel: string): Promise<boolean> {
    const r = inside(rel);
    if (r === null) return false;
    return this.files.has(r) || [...this.files.keys()].some((k) => k.startsWith(r + '/'));
  }
  async list(rel: string, extensions: readonly string[]): Promise<string[]> {
    const r = inside(rel);
    if (r === null) return [];
    const want = new Set(extensions.map((e) => e.toLowerCase()));
    // hidden and Office owner files are left out, as the desktop listing leaves them out
    return [...this.files.keys()].filter((k) => {
      if (r && !k.startsWith(r + '/')) return false;
      if (!want.has(extOf(k))) return false;
      const rest = r ? k.slice(r.length + 1) : k;
      return !rest.split('/').some((s) => s.startsWith('.') || s.startsWith('~$'));
    }).sort();
  }
  async move(from: string, to: string): Promise<void> {
    const f = norm(from), t = norm(to);
    if (!(unguarded(f) && unguarded(t))) await this.ask(unguarded(f) ? t : f);
    if (!(await this.exists(f))) throw said`${f} is not there (it may have been moved or deleted).`;
    if (await this.exists(t)) throw said`${t} is already there.`;
    for (const k of [...this.files.keys()]) {
      if (k === f || k.startsWith(f + '/')) {
        this.files.set(t + k.slice(f.length), this.files.get(k)!);
        this.files.delete(k);
      }
    }
    for (const k of [...this.keptHidden]) {
      if (k === f || k.startsWith(f + '/')) {
        this.keptHidden.delete(k);
        this.keptHidden.add(t + k.slice(f.length));
      }
    }
  }
  /** Only the lock is ever deleted, as on disk (anything else goes to the Trash, or is set aside). */
  async remove(rel: string): Promise<void> {
    const r = norm(rel);
    if (r !== '.lock') throw said`not an SI project's lock: ${rel}`;
    this.files.delete(r);
  }
  async entries(rel: string, opts?: { hidden?: boolean }): Promise<FolderEntry[]> {
    const r = inside(rel);
    if (r === null) return [];
    const out = new Map<string, boolean>();
    // (every file of the project is looked at for each folder listed, so as little as possible is done for each)
    const under = r && r + '/';
    for (const k of this.files.keys()) {
      if (!k.startsWith(under)) continue;
      const cut = k.indexOf('/', under.length), first = k.slice(under.length, cut < 0 ? undefined : cut);
      if (!opts?.hidden && first.startsWith('.')) continue;
      out.set(first, cut >= 0 || (out.get(first) ?? false));
    }
    return [...out].map(([name, folder]): FolderEntry => (folder ? { name, folder } : { name, folder, size: this.files.get(r ? `${r}/${name}` : name)!.length, change: this.changedAt(r ? `${r}/${name}` : name) }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  async removeTrash(rel: string): Promise<void> {
    if (!isTrashPath(rel)) throw said`Only the project's Trash can be emptied this way (not ${rel}).`;
    const r = norm(rel);
    await this.ask(r);
    for (const k of [...this.files.keys()]) if (k === r || k.startsWith(r + '/')) this.files.delete(k);
    for (const k of [...this.keptHidden]) if (k === r || k.startsWith(r + '/')) this.keptHidden.delete(k);
  }
  async keepHiddenCopy(from: string, to: string): Promise<void> {
    const f = norm(from), t = norm(to);
    for (const k of [...this.keptHidden]) {
      if (k === f || k.startsWith(f + '/')) this.keptHidden.add(t + k.slice(f.length));
    }
  }
  /** Text of a file (tests). */
  text(rel: string): string | undefined {
    const b = this.files.get(norm(rel));
    return b && decodeTextFile(b);
  }
}

type Invoke = <T>(cmd: string, args?: Record<string, unknown>, opts?: { headers: Record<string, string> }) => Promise<T>;

/** A folder on this computer (the desktop app). */
/** What a file command of the desktop app refused, reading as the plain text it was. */
class DiskError extends Error { override toString(): string { return this.message; } }

export class DiskFolder implements SiFolder {
  private sep: string;
  beforeChange: ((rel: string) => Promise<void>) | null = null;
  private async ask(rel: string): Promise<void> { const r = norm(rel); if (this.beforeChange && !unguarded(r)) await this.beforeChange(r); }
  private invoke: Invoke;
  constructor(readonly where: string, invoke: Invoke) {
    // (Tauri gives a command's error as plain text; as an Error, what a refused change leaves can be added to it)
    this.invoke = (...a) => invoke(...a).catch((e: unknown) => { throw typeof e === 'string' ? new DiskError(e) : e; }) as never;
    this.sep = where.includes('\\') && !where.includes('/') ? '\\' : '/';
  }
  private abs(rel: string): string {
    const r = norm(rel);
    return r ? trimEndChars(this.where, '\\/') + this.sep + r.split('/').join(this.sep) : this.where;
  }
  private relOf(abs: string): string {
    const base = trimEndChars(this.where, '\\/').replace(/\\/g, '/');
    const a = abs.replace(/\\/g, '/');
    return a.startsWith(base + '/') ? a.slice(base.length + 1) : a;
  }
  async readBytes(rel: string): Promise<Uint8Array | null> {
    const got = await this.readOrLink(rel);
    return got === 'link' ? null : got;
  }
  async readOrLink(rel: string): Promise<Uint8Array | null | 'link'> {
    if (inside(rel) === null) return null;
    // (one call for a file that is there; whether it is there is only asked when reading fails)
    const path = this.abs(rel);
    try {
      // (never through a link below the project folder, to a file or folder elsewhere: not the
      // project's own, and read as if it weren't there; coordinators #808)
      return new Uint8Array(await this.invoke<ArrayBuffer>('si_read_file', { root: this.where, path }));
    } catch (e) {
      if (/\(through a link\)/.test(String(e instanceof Error ? e.message : e))) return 'link';
      // "no such file" (os error 2; Windows' "no such folder" is 3) is not a failure
      if (/\(os error [23]\)/.test(String(e instanceof Error ? e.message : e))) return null;
      if (!(await this.exists(rel).catch(() => true))) return null;
      throw e;
    }
  }
  async readText(rel: string): Promise<string | null> {
    const b = await this.readBytes(rel);
    return b && decodeTextFile(b);
  }
  private async parentOf(rel: string): Promise<void> {
    const r = norm(rel);
    const cut = r.lastIndexOf('/');
    if (cut > 0) await this.invoke('make_folder', { path: this.abs(r.slice(0, cut)) });
  }
  async writeText(rel: string, text: string): Promise<void> {
    await this.ask(rel);
    await this.parentOf(rel);
    // (`root`: the file is one of the project's own, so one that is a link is not written over;
    // folders.rs not_over_project_link)
    await this.invoke('write_text_file', { path: this.abs(rel), contents: text, root: this.where });
  }
  async writeBytes(rel: string, bytes: Uint8Array): Promise<void> {
    await this.ask(rel);
    await this.parentOf(rel);
    await this.invoke('write_binary_file', rawBytes(bytes) as unknown as Record<string, unknown>, { headers: { path: encodeURIComponent(this.abs(rel)), root: encodeURIComponent(this.where) } });
  }
  async exists(rel: string): Promise<boolean> { return inside(rel) !== null && this.invoke<boolean>('path_exists', { path: this.abs(rel) }); }
  async list(rel: string, extensions: readonly string[], leftOut?: (why: readonly string[]) => void): Promise<string[]> {
    if (!(await this.exists(rel))) return [];
    const got = await this.invoke<{ files: { path: string }[]; leftOut?: string[] }>('list_folder', { path: this.abs(rel), extensions: [...extensions], sub: true });
    if (got.leftOut?.length) leftOut?.(got.leftOut);
    return got.files.map((f) => this.relOf(f.path)).sort();
  }
  async move(from: string, to: string): Promise<void> {
    const f = norm(from), t = norm(to);
    if (!(unguarded(f) && unguarded(t))) await this.ask(unguarded(f) ? t : f);
    // (si_move makes the folder it goes to, once it has seen that it is in the project)
    await this.invoke('si_move', { from: this.abs(from), to: this.abs(to), root: this.where });
  }
  async remove(rel: string): Promise<void> {
    await this.invoke('si_remove_lock', { path: this.abs(rel) });
  }
  async entries(rel: string, opts?: { hidden?: boolean }): Promise<FolderEntry[]> {
    if (!(await this.exists(rel))) return [];
    const got = await this.invoke<FolderEntry[]>('si_list_dir', { path: this.abs(rel) });
    // (every entry, links too: whether a folder is empty and which names are taken go by all of
    // them; reading goes through readBytes, which never reads through a link; coordinators #808)
    return (opts?.hidden ? got : got.filter((e) => !e.name.startsWith('.'))).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  async removeTrash(rel: string): Promise<void> {
    if (!isTrashPath(rel)) throw said`Only the project's Trash can be emptied this way (not ${rel}).`;
    await this.ask(rel);
    await this.invoke('si_remove_trash', { path: this.abs(rel) });
  }
  async keepHiddenCopy(from: string, to: string): Promise<void> {
    const f = norm(from), t = norm(to);
    if (!f.split('/').some((s) => s.startsWith('.')) && !t.split('/').some((s) => s.startsWith('.'))) return;
    await this.invoke('si_copy_kept_hidden', { from: this.abs(f), to: this.abs(t), root: this.where });
  }
}
