// An SI project file (.chemsi, or a zip of a project's folder) unpacked into a folder kept in
// memory, and packed back from it: how the web version opens and saves one, as it has no folder
// of its own to unpack into. It follows the desktop app (src-tauri/src/si_file.rs `unpack` and
// `pack`): names that would leave the folder are left out, too many files or too much unpacked is
// refused, the project's own folder is the top of the zip or the one folder in it that holds a
// project.json, and packing leaves out hidden files (but those the file was opened with), Office's owner files and build/.

import { unzipSync, zipSync, type Zippable } from 'fflate';
import { MemoryFolder } from './folder';
import { zipEntryBytes } from '../io/ooxml';

/** The project's own file, by which its folder is known (PROJECT_FILE in project.ts). */
const PROJECT_FILE = 'project.json';

/** The most files a project file may hold (one with more is not an SI project), as the desktop app. */
export const MAX_ENTRIES = 200_000;
/** The most a project file may unpack to in a browser, which holds all of it in memory (and briefly the file too): 1 GB. */
export const MAX_UNPACKED = 1024 ** 3;

/** Why a file could not be opened as an SI project (the message is for the person). */
export class SiUnpackError extends Error {}

/** A zip entry's name as a path inside the project, or null when it is a folder or would leave it ("..", "/x", "C:x"). */
export function entryPath(name: string): string | null {
  const n = name.replace(/\\/g, '/');
  if (!n || n.endsWith('/') || n.startsWith('/') || /^[a-z]:/i.test(n)) return null;
  const parts = n.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return parts.join('/');
}

/**
 * Unpack `bytes` (the file `name`) into a new folder in memory, which shows `where` as its name.
 * Throws SiUnpackError when it is not a zip, holds no project, or is too big.
 */
export function unpackToMemory(bytes: Uint8Array, name: string, where = name, limits: { entries?: number; bytes?: number } = {}): MemoryFolder {
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxBytes = limits.bytes ?? MAX_UNPACKED;
  // (the names and sizes the file says are read first, with nothing unpacked: one too big or with too many files is refused before any of it is inflated)
  let count = 0;
  let total = 0;
  let tooBig = false;
  try {
    unzipSync(bytes, {
      filter: (f) => {
        count += 1;
        if (entryPath(f.name) === null) return false;
        total += zipEntryBytes(f);
        if (total > maxBytes) tooBig = true;
        return false;
      },
    });
  } catch (e) {
    throw new SiUnpackError(`${name} is not an SI project file (it could not be read as a zip: ${e instanceof Error ? e.message : String(e)}).`);
  }
  if (count > maxEntries) throw new SiUnpackError(`${name} holds too many files (${count}) to be an SI project.`);
  if (tooBig) throw new SiUnpackError(`${name} unpacks to more than ${Math.round(maxBytes / 1024 ** 3 * 10) / 10} GB, too much for the web version to hold. Open it in the desktop app.`);
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => entryPath(f.name) !== null });
  } catch (e) {
    // (the browser couldn't find the memory for it)
    if (e instanceof RangeError) throw new SiUnpackError(`${name} is too big for the web version to hold. Open it in the desktop app.`);
    throw new SiUnpackError(`${name} is not an SI project file (it could not be read as a zip: ${e instanceof Error ? e.message : String(e)}).`);
  }
  // (names as paths, a backslash some zip programs write between folders read as "/"; a name twice keeps the later file)
  const byPath = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(files)) { const p = entryPath(k); if (p !== null) byPath.set(p, v); }
  const root = projectRoot([...byPath.keys()]);
  if (root === null) throw new SiUnpackError(`${name} is not an SI project file: it has no ${PROJECT_FILE}.`);
  const folder = new MemoryFolder(where);
  for (const [p, v] of byPath) {
    if (!p.startsWith(root)) continue;
    const rel = p.slice(root.length);
    folder.files.set(rel, v);
    if (isHidden(rel) && !rel.split('/').some(appFile)) folder.keptHidden.add(rel);
  }
  return folder;
}

/** Where the project's folder is among a zip's paths: "" (the top), "<folder>/" (the one folder at the top with a project.json), or null (none). */
export function projectRoot(paths: readonly string[]): string | null {
  if (paths.includes(PROJECT_FILE)) return '';
  const tops = [...new Set(paths.filter((p) => p.split('/').length === 2 && p.endsWith('/' + PROJECT_FILE)).map((p) => p.split('/')[0]))];
  return tops.length === 1 ? tops[0] + '/' : null;
}

/** Whether a zip holds an SI project (its names only are read, nothing is unpacked): for a .zip opened with File ▸ Open…. */
export function isProjectZip(bytes: Uint8Array): boolean {
  const names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => { const p = entryPath(f.name); if (p !== null) names.push(p); return false; } });
  } catch {
    return false;
  }
  return projectRoot(names) !== null;
}

/** Whether a path is hidden: some part of it starts with ".". */
function isHidden(path: string): boolean { return path.split('/').some((x) => x.startsWith('.')); }

/** A name the app itself makes in a project's folder, never saved (as the desktop app: si_file.rs app_file). */
function appFile(name: string): boolean {
  // (the AI keys too, which the desktop app never packs: si_file.rs files_of, ai.rs is_key_file_name)
  if (name.toLowerCase().startsWith('ai-keys.json')) return true;
  return name === '.lock' || name === '.DS_Store' || name === '.~hidden-kept' || name.startsWith('.~lock.') || name.startsWith('.~sweep.')
    || /\.\d+-\d+\.saving$/.test(name) || (name.startsWith('.') && name.includes('.saving-'));
}

/** Files that are compressed already are stored as they are (as the desktop app: si_file.rs STORED). */
const STORED = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'zip', 'docx', 'xlsx', 'pptx', '7z', 'gz', 'mp4', 'tif', 'tiff', 'webp', 'chemsi', 'cdx']);

/** The most a project may hold for the desktop app to open its file (src-tauri/src/si_file.rs MAX_UNPACKED): 64 GB. */
export const MAX_PACK_BYTES = 64 * 1024 ** 3;

/** The files of a folder in memory that go into its project file, in the order they are packed. */
function packable(folder: MemoryFolder, skip: readonly string[]): [string, Uint8Array][] {
  const out: [string, Uint8Array][] = [];
  for (const path of [...folder.files.keys()].sort()) {
    const parts = path.split('/');
    // (a hidden file is kept only when the project file it was opened from held it: one made since, such as the lock, is not the person's)
    if (parts.some((x) => x.startsWith('~$')) || (isHidden(path) && !folder.keptHidden.has(path))) continue;
    if (parts[0] === 'build' || skip.includes(parts[0])) continue;
    out.push([path, folder.files.get(path)!]);
  }
  return out;
}

/**
 * What to tell the person after saving `folder` as a project file when the web version could not
 * open that file again (it holds more than a browser can: MAX_UNPACKED), though the desktop app can;
 * null when it can. The save is not refused for it.
 */
export function reopenWarning(folder: MemoryFolder, skip: readonly string[] = []): string | null {
  const total = packable(folder, skip).reduce((a, [, b]) => a + b.length, 0);
  return total > MAX_UNPACKED
    ? `${folder.where} holds more than ${Math.round(MAX_UNPACKED / 1024 ** 3 * 10) / 10} GB: the file was saved, but this web version can't open it again (the desktop app can).`
    : null;
}

/**
 * The project file for a folder in memory: a zip of its files, leaving out hidden files (the lock) other than those it was opened with,
 * Office's owner files (~$…), build/ (Chemweave's own working files) and the top names in `skip`
 * (the Word snapshot: packed.ts packSkips). Refused only above what the desktop app opens (a file
 * it can open is never refused here); `reopenWarning` says when this web version could not open it.
 */
export function packMemory(folder: MemoryFolder, skip: readonly string[] = [], limits: { entries?: number; bytes?: number } = {}): Uint8Array {
  if (!folder.files.has(PROJECT_FILE)) throw new SiUnpackError(`${folder.where} is not an SI project (it has no ${PROJECT_FILE}).`);
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxBytes = limits.bytes ?? MAX_PACK_BYTES;
  const z: Zippable = {};
  let count = 0, total = 0;
  for (const [path, bytes] of packable(folder, skip)) {
    // (the limits the desktop app opens with: a file saved over them could not be opened again there, and would have replaced one that could)
    count += 1;
    total += bytes.length;
    if (count > maxEntries) throw new SiUnpackError(`${folder.where} holds too many files (more than ${maxEntries}) to be saved as a project file.`);
    if (total > maxBytes) throw new SiUnpackError(`${folder.where} holds more than ${Math.round(maxBytes / 1024 ** 3 * 10) / 10} GB, too much to be saved as a project file that can be opened again.`);
    const ext = (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase();
    z[path] = [bytes, { level: STORED.has(ext) ? 0 : 6 }];
  }
  return zipSync(z);
}
