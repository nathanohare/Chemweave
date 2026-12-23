// Which files an SI project's folder holds, by size and when each last changed: how a document linked
// to the project knows that something printed from a file of its own (a section's text, a table, a
// spectrum's PDF, a picture) changed since the project was last read.

import { COMPOUNDS_DIR, PRIVATE_DIR, PROJECT_FILE, TRASH_DIR } from './project';
import { SNAPSHOTS_DIR } from './snapshot';
import type { SiFolder } from './folder';

/** Folders at the project's top that nothing printed comes from, in any letter case (Windows and macOS have Build/ for build/). */
const APART = new Set(['build', TRASH_DIR, SNAPSHOTS_DIR]);
/** A compound's stored files (compounds/<id>/private/, at any depth of sections): raw data, never printed, and often many files. */
const isStored = (path: string): boolean => {
  const parts = path.toLowerCase().split('/');
  return parts.length > 2 && parts[parts.length - 1] === PRIVATE_DIR && parts[parts.length - 3] === COMPOUNDS_DIR;
};
/** What a line ends with when its folder can't be listed, or its file read. */
const UNREAD = '|unread';
/** Folders listed at a time (each is a call to the app). */
const AT_ONCE = 8;
/** Folders inside folders looked into: far deeper than any project's. */
const MOST_DEEP = 64;

/** A mark for bytes, for a folder that doesn't know when a file last changed (one in memory): FNV-1a. */
function markOf(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return `#${(h >>> 0).toString(36)}`;
}

/**
 * One line for each file of the project, sorted (hidden ones, compounds' stored files, and the Trash,
 * snapshots and build folders apart). project.json isn't among them: it is written for things that
 * change no page, and what it holds is compared by itself. Nor is a link, which is never read
 * through. A folder that can't be listed has one line saying so, the same each time, so it alone
 * never makes the project look changed at every check (nor when it is listed again: knownMarks).
 */
export async function folderMarks(folder: SiFolder): Promise<string[]> {
  const out: string[] = [];
  const read = async (rel: string): Promise<string[]> => {
    const inside: string[] = [];
    let entries;
    try { entries = await folder.entries(rel); } catch { out.push(`${rel}/${UNREAD}`); return inside; }
    for (const e of entries) {
      if (e.link || (!rel && (APART.has(e.name.toLowerCase()) || e.name === PROJECT_FILE))) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.folder) { if (!isStored(path)) inside.push(path); continue; }
      const when = e.modified ?? await folder.readBytes(path).then((b) => (b ? markOf(b) : ''), () => UNREAD.slice(1));
      out.push(`${path}|${e.size ?? ''}|${when}`);
    }
    return inside;
  };
  let next = [''];
  for (let depth = 0; next.length && depth < MOST_DEEP; depth++) {
    const found: string[] = [];
    for (let i = 0; i < next.length; i += AT_ONCE) { // bounded: a fixed step of 8 over a list that doesn't grow
      for (const list of await Promise.all(next.slice(i, i + AT_ONCE).map(read))) for (const p of list) found.push(p);
    }
    next = found;
  }
  return out.sort();
}

/**
 * `now`, a project's marks read again, with what couldn't be read this time as it was before (`was`):
 * a folder that can't be listed at one check, and can at the next, is not a change. What it held is
 * kept in its place, so a change made in it meanwhile is still seen once it can be listed.
 */
export function knownMarks(was: string[], now: string[]): string[] {
  const lost = now.filter((l) => l.endsWith(UNREAD));
  if (!lost.length) return now;
  const kept = new Set(now);
  for (const line of lost) {
    // (a folder's line begins with its path and a slash, a file's with its path and its size; the project's own folder's path is empty)
    const start = line.slice(0, -UNREAD.length);
    const folder = start.endsWith('/');
    const before = was.filter((l) => (start === '/' ? true : folder ? l.startsWith(start) : l.startsWith(`${start}|`)));
    // (a folder with nothing in it before, as far as known: that is no change either. What it holds shows once it can
    // be listed. One that couldn't be listed before, or a file not known, stays as one that can't be read)
    if (!before.length) { if (folder) kept.delete(line); continue; }
    kept.delete(line);
    for (const l of before) kept.add(l);
  }
  return [...kept].sort();
}
