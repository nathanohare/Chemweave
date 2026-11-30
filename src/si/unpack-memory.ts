// An SI project file (.chemsi, or a zip of a project's folder) unpacked into a folder kept in
// memory, and packed back from it: how the web version opens and saves one, as it has no folder
// of its own to unpack into. It follows the desktop app (src-tauri/src/si_file.rs `unpack` and
// `pack`): names that would leave the folder are left out, too many files or too much unpacked is
// refused, the project's own folder is the top of the zip or the one folder in it that holds a
// project.json, and packing leaves out hidden files, Office's owner files and build/.

import { unzipSync, zipSync, type Zippable } from 'fflate';
import { MemoryFolder } from './folder';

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
        total += f.originalSize;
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
  for (const [p, v] of byPath) if (p.startsWith(root)) folder.files.set(p.slice(root.length), v);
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

/** Files that are compressed already are stored as they are (as the desktop app: si_file.rs STORED). */
const STORED = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'zip', 'docx', 'xlsx', 'pptx', '7z', 'gz', 'mp4', 'tif', 'tiff', 'webp', 'chemsi', 'cdx']);

/**
 * The project file for a folder in memory: a zip of its files, leaving out hidden files (the lock),
 * Office's owner files (~$…), build/ (Chemweave's own working files) and the top names in `skip`
 * (the Word snapshot: packed.ts packSkips).
 */
export function packMemory(folder: MemoryFolder, skip: readonly string[] = [], limits: { entries?: number; bytes?: number } = {}): Uint8Array {
  if (!folder.files.has(PROJECT_FILE)) throw new SiUnpackError(`${folder.where} is not an SI project (it has no ${PROJECT_FILE}).`);
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxBytes = limits.bytes ?? MAX_UNPACKED;
  const z: Zippable = {};
  let count = 0, total = 0;
  for (const path of [...folder.files.keys()].sort()) {
    const parts = path.split('/');
    if (parts.some((x) => x.startsWith('.') || x.startsWith('~$'))) continue;
    if (parts[0] === 'build' || skip.includes(parts[0])) continue;
    const bytes = folder.files.get(path)!;
    // (the limits opening has: a file saved over them could not be opened again, and would have replaced one that could)
    count += 1;
    total += bytes.length;
    if (count > maxEntries) throw new SiUnpackError(`${folder.where} holds too many files (more than ${maxEntries}) to be saved as a project file.`);
    if (total > maxBytes) throw new SiUnpackError(`${folder.where} holds more than ${Math.round(maxBytes / 1024 ** 3 * 10) / 10} GB, too much to be saved as a project file that can be opened again here.`);
    const ext = (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase();
    z[path] = [bytes, { level: STORED.has(ext) ? 0 : 6 }];
  }
  return zipSync(z);
}
