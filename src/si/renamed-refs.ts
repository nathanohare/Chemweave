// When an SI project file is unpacked, a file or folder whose name Windows can't use (a device's,
// such as aux.cdxml, or one with a colon) is given another name (src-tauri/src/si_file.rs `unpack`,
// src/si/unpack-memory.ts). The project's own files (project.json, section.json, compound.json and
// the rest) may name that file or folder by its old name: an attachment, a picture, a figure's
// file. Those names are changed here to the new ones, so the project still finds its files.

import { sharedSpecialFolder, type SiFolder } from './folder';
import { fieldDef } from './fields';
import { splitRename } from './ids';
import { PRIVATE_DIR } from './project';

/** One move: a path inside the project as the project file had it, and where it is now. */
export type RenamedMove = readonly [from: string, to: string];

/**
 * The moves inside the project from the notes of what was renamed ("sections/aux.cdxml →
 * sections/_aux.cdxml"), whose paths start where the project file was unpacked: `root` is the
 * project's own folder there, by its new name ("" when the project.json was at the top; "Example"
 * when it was in the one folder there). Notes for files outside it are left out. A folder given
 * another name is a move of its own ("NUL → _NUL"), as each of the files in it is. A folder whose
 * old name went to two new ones (Windows: "NUL/" and "nul/") is left out: what was meant by it
 * can't be told.
 */
export function renamedMoves(notes: readonly string[], root: string): RenamedMove[] {
  const depth = root ? root.split('/').length : 0;
  const to = new Map<string, string | null>();
  const add = (from: string, now: string): void => {
    if (from === now || !from) return;
    const had = to.get(from);
    to.set(from, had === undefined || had === now ? now : null);
  };
  for (const note of notes) {
    const paths = splitRename(note);
    if (!paths) continue;
    const from = paths[0].split('/');
    const now = paths[1].split('/');
    // (renaming changes names only, never how deep a file is)
    if (from.length !== now.length || from.length <= depth) continue;
    if (depth && now.slice(0, depth).join('/') !== root) continue;
    for (let i = depth + 1; i <= from.length; i++) add(from.slice(depth, i).join('/'), now.slice(depth, i).join('/'));
  }
  return [...to].filter((e): e is [string, string] => e[1] !== null);
}

/**
 * The desktop app's project folder as the renamed notes name it (`working`, `root`: the working
 * folder and the project's folder, as si_file.rs si_unpack gives them). The notes' paths start in
 * the folder the file was unpacked into, the one folder in the working folder, so this is "" when
 * the project is that folder, or the folder in it that holds the project.json.
 */
export function workingRenamedRoot(working: string, root: string): string {
  const top = working.replace(/\\/g, '/').replace(/\/+$/, '');
  const at = root.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!at.startsWith(top + '/')) return '';
  return at.slice(top.length + 1).split('/').slice(1).join('/');
}

/**
 * The folders, other than its own, that a project JSON file's names of files are read from
 * (rewriteJsonRefs `extra`): a compound's attachments are named alone and read from the folder of
 * their field (spectra/, files/ or a custom field's, compile-doc.ts spectraSection), its HRMS
 * reports from hrms/ and its private files from private/; a table's cell pictures from the folder of the section the table is in, the
 * one above tables/ (compile-doc.ts table cells).
 */
/**
 * For a compound.json, the folder its fields read each string from, in the order the strings are
 * written (a spectrum's file from its field's folder, spectra/ unless the field says another, an
 * HRMS report's from hrms/, a private file's from the private folder, any other field's from its
 * own folder or files/), as attachmentDir reads them: one list per string, as the same name may be
 * written for two fields; null for any other JSON file.
 */
function namesReadFrom(path: string, text: string): Map<string, string[]> | null {
  if (path.slice(path.lastIndexOf('/') + 1) !== 'compound.json') return null;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const rec = data as Record<string, unknown>;
  // (keys that look like numbers come first in a parsed object, not where they were written: the
  // order can't be told then, and every folder is tried as before)
  const numeric = (o: object): boolean => Object.keys(o).some((k) => /^\d+$/.test(k));
  if (numeric(rec)) return null;
  const subdirs = new Map<string, string>();
  for (const e of Array.isArray(rec.fields) ? rec.fields : []) {
    const d = e && typeof e === 'object' ? fieldDef(e as { key?: unknown; custom?: unknown }) : null;
    if (d?.key && d.subdir && plainPath(d.subdir)) subdirs.set(d.key, d.subdir);
  }
  const out = new Map<string, string[]>();
  let ok = true;
  const walk = (v: unknown, dir: string, depth: number): void => {
    if (depth > 40) { ok = false; return; }
    if (typeof v === 'string') { const list = out.get(v) ?? []; list.push(dir); out.set(v, list); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, dir, depth + 1); return; }
    if (v && typeof v === 'object') { if (numeric(v)) ok = false; for (const x of Object.values(v)) walk(x, dir, depth + 1); }
  };
  for (const [key, v] of Object.entries(rec)) {
    const dir = key === 'fields' ? '' : subdirs.get(key) ?? (key === 'spectra' ? 'spectra' : key === 'hrms' ? 'hrms' : key === 'private_files' ? PRIVATE_DIR : 'files');
    walk(v, dir, 0);
  }
  return ok ? out : null;
}

function alsoReadFrom(path: string, text: string): string[] {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dir = dirOf(path);
  if (dir.slice(dir.lastIndexOf('/') + 1) === 'tables') return ['..'];
  if (name !== 'compound.json') return [];
  const out = new Set(['spectra', 'files', 'hrms', PRIVATE_DIR]);
  try {
    const data = JSON.parse(text) as { fields?: unknown };
    for (const e of Array.isArray(data?.fields) ? data.fields : []) {
      const d = e && typeof e === 'object' ? fieldDef(e as { key?: unknown; custom?: unknown }) : null;
      if (d?.subdir && plainPath(d.subdir)) out.add(d.subdir);
    }
  } catch { /* (not JSON: rewriteJsonRefs leaves it) */ }
  return [...out];
}

/** The folder a path is in ("" at the top). */
const dirOf = (p: string): string => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };

/** Whether a string is written as a plain path inside the project ("images/a.png": no "./", "//", "..", "\\", drive or leading "/"), the only form that is changed. */
function plainPath(s: string): boolean {
  if (!s || s.startsWith('/') || /^[a-z]:/i.test(s) || /[\\\n]/.test(s)) return false;
  return s.split('/').every((x) => x !== '' && x !== '.' && x !== '..');
}

/** The move that holds a path (its own, or a folder's it is in) and where the path is now; null when none does. */
function movedPath(path: string, moves: ReadonlyMap<string, string>): { from: string; now: string } | null {
  for (let p = path; p; p = dirOf(p)) {
    const now = moves.get(p);
    if (now !== undefined) return { from: p, now: now + path.slice(p.length) };
  }
  return null;
}

/**
 * The text of one of the project's JSON files, at `path` (where it is now), with every string
 * value that names a moved file or folder by its old name changed to the new one; null when
 * nothing changed (or it isn't JSON). A string is read as a path from the JSON file's own folder
 * (as it was in the project file) first, then, when it names a folder too ("images/a.png"), from
 * the top of the project. Only strings written as plain paths are looked at, and only the moved
 * part of one is changed: a key, a web address or a caption with a "//" or a "./" in it is never
 * changed, nor a string whose only move is the JSON file's own folder.
 */
export function rewriteJsonRefs(path: string, text: string, moves: ReadonlyMap<string, string>, back: ReadonlyMap<string, string>, extra: readonly string[] = [], stays: (path: string) => boolean = () => false, readFrom?: ReadonlyMap<string, readonly string[]>): string | null {
  try { JSON.parse(text); } catch { return null; }
  const dirNow = dirOf(path);
  // (the folder it is in, by the name it had in the project file)
  let dirWas = dirNow;
  for (let p = dirNow; p; p = dirOf(p)) {
    const was = back.get(p);
    if (was !== undefined) { dirWas = was + dirNow.slice(p.length); break; }
  }
  // (the folders a name is also read from, as the project reads it: `extra`, each a folder in the
  // JSON file's own (a compound's spectra/ for a spectrum named alone) or ".." for the folder above
  // (a table's cell pictures, read from its section's folder); with its name now)
  const bases = [{ was: dirWas, now: dirNow, dir: '' }, ...extra.map((x) => {
    const was = x === '..' ? dirOf(dirWas) : dirWas ? `${dirWas}/${x}` : x;
    return { was, now: movedPath(was, moves)?.now ?? was, dir: x };
  })];
  let changed = false;
  // (how many times each string has been met, to find its field's folder in `readFrom`)
  const met = new Map<string, number>();
  const out = text.replace(/"(?:[^"\\\n]|\\.)*"(\s*:)?/g, (token, key: string | undefined) => {
    if (key) return token;
    let s: unknown;
    try { s = JSON.parse(token); } catch { return token; }
    const nth = typeof s === 'string' ? met.get(s) ?? 0 : 0;
    if (typeof s === 'string') met.set(s, nth + 1);
    if (typeof s !== 'string' || !plainPath(s)) return token;
    // (a name alone, with no folder, only when it has an extension: an id or a word such as "aux" is no file's name)
    if (!s.includes('/') && !/\.[^.]+$/.test(s)) return token;
    // (from its own folder, when a move holds more of it than that folder: written from its folder as it is now, when still inside it)
    // (then from each folder it is also read from, the same way; a name that two of those folders
    // would give different new names is left: which file it means can't be told from the name)
    // (nor one that still names a file, not moved, in another of those folders: files/trace.pdf
    // renamed while spectra/trace.pdf stayed is no reason to change the spectrum's name; `stays`
    // says whether a path is still there; outside review of PR #1208)
    // (a name the file's fields say where they read it from, a spectrum's from spectra/, an
    // additional file's from files/ (`readFrom`), only from those folders)
    const dir = readFrom?.get(s)?.[nth];
    let found: string | null = null;
    const unmoved: string[] = [];
    for (const [i, b] of bases.entries()) {
      if (i > 0 && dir !== undefined && b.dir !== dir) continue;
      const near = movedPath(b.was ? `${b.was}/${s}` : s, moves);
      if (near === null || near.from.length <= b.was.length) { if (i > 0) unmoved.push(b.now ? `${b.now}/${s}` : s); continue; }
      if (b.now && !near.now.startsWith(b.now + '/')) { if (i === 0) return token; continue; }
      const next = b.now ? near.now.slice(b.now.length + 1) : near.now;
      if (i === 0) { if (next === s) return token; changed = true; return JSON.stringify(next); }
      if (found !== null && found !== next) return token;
      found = next;
    }
    if (found !== null && unmoved.some((p) => stays(p))) return token;
    if (found !== null && found !== s) { changed = true; return JSON.stringify(found); }
    const top = s.includes('/') ? movedPath(s, moves) : null;
    if (top !== null && top.now !== s) { changed = true; return JSON.stringify(top.now); }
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
  // (a folder first: a file in a folder that is gone is gone too, without asking the disk for each)
  const gone = new Set<string>();
  for (const [from, to] of [...moves].sort((a, b) => a[0].length - b[0].length)) {
    back.set(to, from);
    let parentGone = false;
    for (let p = dirOf(from); p && !parentGone; p = dirOf(p)) parentGone = gone.has(p);
    if (parentGone || !(await folder.exists(from).catch(() => false))) { gone.add(from); live.set(from, to); }
  }
  if (!live.size) return [];
  const changed: string[] = [];
  // (build/ by that very name, and Chemweave's undo holding in a Build/ of the person's own that
  // build/'s files land in on a disk that doesn't tell case apart: folder.ts sharedSpecialFolder)
  const shared = await sharedSpecialFolder(folder, await folder.entries(''), 'build');
  for (const path of await folder.list('', ['json'])) {
    const parts = path.split('/');
    if (parts[0] === 'build' || (shared !== null && parts[0] === shared && parts[1] === 'chemweave-undo' && parts.length > 2)) continue;
    const text = await folder.readText(path);
    if (text === null) continue;
    const extra = alsoReadFrom(path, text);
    const from = namesReadFrom(path, text) ?? undefined;
    // (first the paths it would ask about, then whether each is still there, then the change)
    const asked = new Set<string>();
    if (rewriteJsonRefs(path, text, live, back, extra, (p) => { asked.add(p); return false; }, from) === null) continue;
    const there = new Set<string>();
    for (const p of asked) if (!live.has(p) && await folder.exists(p).catch(() => false)) there.add(p);
    const next = rewriteJsonRefs(path, text, live, back, extra, (p) => there.has(p), from);
    if (next !== null) { await folder.writeText(path, next); changed.push(path); }
  }
  return changed;
}
