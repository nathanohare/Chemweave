// An SI project file (.chemsi, or a zip of a project's folder) unpacked into a folder kept in
// memory: how the web version opens one, as it has no folder of its own to unpack into. It
// follows the desktop app's unpacking (src-tauri/src/si_file.rs `unpack`): names that would leave
// the folder are left out, too many files or too much unpacked is refused, and the project's own
// folder is the top of the zip or the one folder in it that holds a project.json.

import { unzipSync } from 'fflate';
import { MemoryFolder } from './folder';

/** The project's own file, by which its folder is known (PROJECT_FILE in project.ts). */
const PROJECT_FILE = 'project.json';

/** The most files a project file may hold (one with more is not an SI project), as the desktop app. */
export const MAX_ENTRIES = 200_000;
/** The most a project file may unpack to in a browser, which holds all of it in memory: 2 GB. */
export const MAX_UNPACKED = 2 * 1024 ** 3;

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
export function unpackToMemory(bytes: Uint8Array, name: string, where = name): MemoryFolder {
  let count = 0;
  let total = 0;
  let tooBig = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        count += 1;
        if (entryPath(f.name) === null) return false;
        total += f.originalSize;
        if (count > MAX_ENTRIES || total > MAX_UNPACKED) { tooBig = true; return false; }
        return true;
      },
    });
  } catch (e) {
    throw new SiUnpackError(`${name} is not an SI project file (it could not be read as a zip: ${e instanceof Error ? e.message : String(e)}).`);
  }
  if (count > MAX_ENTRIES) throw new SiUnpackError(`${name} holds too many files (${count}) to be an SI project.`);
  if (tooBig) throw new SiUnpackError(`${name} unpacks to more than 2 GB, too much for the web version to hold. Open it in the desktop app.`);
  const paths = Object.keys(files).filter((k) => entryPath(k) !== null);
  let root = '';
  if (!paths.includes(PROJECT_FILE)) {
    // a zip of the project's folder: the one folder at the top with a project.json
    const tops = [...new Set(paths.filter((p) => p.split('/').length === 2 && p.endsWith('/' + PROJECT_FILE)).map((p) => p.split('/')[0]))];
    if (tops.length !== 1) throw new SiUnpackError(`${name} is not an SI project file: it has no ${PROJECT_FILE}.`);
    root = tops[0] + '/';
  }
  const folder = new MemoryFolder(where);
  for (const p of paths) {
    if (!p.startsWith(root)) continue;
    folder.files.set(entryPath(p.slice(root.length))!, files[p]);
  }
  return folder;
}
