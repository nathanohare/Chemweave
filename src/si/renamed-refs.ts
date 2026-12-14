// When an SI project file is unpacked, a file or folder whose name Windows can't use (a device's,
// such as aux.cdxml, or one with a colon) is given another name (src-tauri/src/si_file.rs `unpack`,
// src/si/unpack-memory.ts). The project's own files (project.json, section.json, compound.json and
// the rest) may name that file or folder by its old name: an attachment, a picture, a figure's
// file. Those names are changed here to the new ones, so the project still finds its files.

import type { SiFolder } from './folder';

/** One move: a path inside the project as the project file had it, and where it is now. */
export type RenamedMove = readonly [from: string, to: string];

/**
 * The moves inside the project from the notes of what was renamed ("sections/aux.cdxml →
 * sections/_aux.cdxml"), whose paths start at the top of the project file: `depth` is how many
 * folders the project's own folder is below it (0: the project.json is at the top; 1: in the one
 * folder there). A folder given another name is a move of its own ("NUL → _NUL"), as each of the
 * files in it is. A folder whose old name went to two new ones (Windows: "NUL/" and "nul/") is
 * left out: what was meant by it can't be told.
 */
export function renamedMoves(notes: readonly string[], depth: number): RenamedMove[] {
  const to = new Map<string, string | null>();
  const add = (from: string, now: string): void => {
    if (from === now || !from) return;
    const had = to.get(from);
    to.set(from, had === undefined || had === now ? now : null);
  };
  for (const note of notes) {
    const cut = note.indexOf(' → ');
    if (cut < 0) continue;
    const from = note.slice(0, cut).split('/');
    const now = note.slice(cut + 3).split('/');
    // (renaming changes names only, never how deep a file is)
    if (from.length !== now.length || from.length <= depth) continue;
    for (let i = depth + 1; i <= from.length; i++) add(from.slice(depth, i).join('/'), now.slice(depth, i).join('/'));
  }
  return [...to].filter((e): e is [string, string] => e[1] !== null);
}

/** The folder a path is in ("" at the top). */
const dirOf = (p: string): string => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };

/** A path with "a/./b" and "a//b" made "a/b", or null when it leaves its folder ("..") or is not a path inside the project. */
function cleanPath(s: string): string | null {
  if (!s || s.startsWith('/') || /^[a-z]:/i.test(s) || s.includes('\\') || s.includes('\n')) return null;
  const parts = s.split('/').filter((x) => x !== '' && x !== '.');
  if (!parts.length || parts.includes('..')) return null;
  return parts.join('/');
}

/** Where a path inside the project is now, by the longest move that holds it; null when none does. */
function movedPath(path: string, moves: ReadonlyMap<string, string>): string | null {
  for (let p = path; p; p = dirOf(p)) {
    const now = moves.get(p);
    if (now !== undefined) return now + path.slice(p.length);
  }
  return null;
}

/**
 * The text of one of the project's JSON files, at `path` (where it is now), with every string
 * that names a moved file or folder by its old name changed to the new one; null when nothing
 * changed (or it isn't JSON). A string is read as a path from the JSON file's own folder (as it
 * was in the project file) first, then from the top of the project.
 */
export function rewriteJsonRefs(path: string, text: string, moves: ReadonlyMap<string, string>, back: ReadonlyMap<string, string>): string | null {
  try { JSON.parse(text); } catch { return null; }
  const dirNow = dirOf(path);
  // (the folder it is in, by the name it had in the project file)
  let dirWas = dirNow;
  for (let p = dirNow; p; p = dirOf(p)) {
    const was = back.get(p);
    if (was !== undefined) { dirWas = was + dirNow.slice(p.length); break; }
  }
  let changed = false;
  const out = text.replace(/"(?:[^"\\\n]|\\.)*"/g, (token) => {
    let s: unknown;
    try { s = JSON.parse(token); } catch { return token; }
    if (typeof s !== 'string') return token;
    const clean = cleanPath(s);
    if (clean === null) return token;
    // (from its own folder: written back from its folder as it is now, when it is still inside it)
    const near = movedPath(dirWas ? `${dirWas}/${clean}` : clean, moves);
    if (near !== null && (!dirNow || near.startsWith(dirNow + '/'))) {
      changed = true;
      return JSON.stringify(dirNow ? near.slice(dirNow.length + 1) : near);
    }
    const top = movedPath(clean, moves);
    if (top !== null) { changed = true; return JSON.stringify(top); }
    return token;
  });
  return changed ? out : null;
}

/**
 * Change the names of renamed files and folders in the project's JSON files (`moves`: from
 * renamedMoves) to their new ones. A move whose old path is still in the project (a second copy of
 * a file kept under its name, or a name Windows folds to one already there) is left out: the old
 * name still finds a file. Gives the JSON files changed. Hidden files and build/ are left as they are.
 */
export async function rewriteRenamedRefs(folder: SiFolder, moves: readonly RenamedMove[]): Promise<string[]> {
  if (!moves.length) return [];
  const live = new Map<string, string>();
  const back = new Map<string, string>();
  for (const [from, to] of moves) {
    back.set(to, from);
    if (!(await folder.exists(from).catch(() => false))) live.set(from, to);
  }
  if (!live.size) return [];
  const changed: string[] = [];
  for (const path of await folder.list('', ['json'])) {
    if (path.split('/')[0] === 'build') continue;
    const text = await folder.readText(path);
    if (text === null) continue;
    const next = rewriteJsonRefs(path, text, live, back);
    if (next !== null) { await folder.writeText(path, next); changed.push(path); }
  }
  return changed;
}
