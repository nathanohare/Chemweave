// An SI project file (.chemsi, or a zip of a project's folder) unpacked into a folder kept in
// memory, and packed back from it: how the web version opens and saves one, as it has no folder
// of its own to unpack into. It follows the desktop app (src-tauri/src/si_file.rs `unpack` and
// `pack`): names that would leave the folder are left out, too many files or too much unpacked is
// refused, the project's own folder is the top of the zip or the one folder in it that holds a
// project.json, and packing leaves out hidden files (but those the file was opened with), Office's owner files and build/.

import { unzipSync, zipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { MemoryFolder, isAppFile } from './folder';
import { isSnapshotDocx } from './snapshot-docx';
import { bumpedName, fitName, isDeviceName, renameNote, windowsSafeName } from './ids';
import { zipEntryBytes } from '../io/ooxml';
import { trimEndChars } from '../text/space-runs';
export { windowsSafeName };

/** The project's own file, by which its folder is known (PROJECT_FILE in project.ts). */
const PROJECT_FILE = 'project.json';
/** The most folders and file a zipped name may have (as src-tauri/src/si_file.rs MAX_NAME_PARTS). */
const MAX_NAME_PARTS = 64;
/** The folder paths planning an unpack may hold, all files together, in characters (as si_file.rs). */
const MAX_PLAN_CHARS = 64_000_000;

/** The most files a project file may hold (one with more is not an SI project), as the desktop app. */
export const MAX_ENTRIES = 200_000;
/** The most a project file may unpack to in a browser, which holds all of it in memory (and briefly the file too): 1 GB. */
export const MAX_UNPACKED = 1024 ** 3;

/** Why a file could not be opened as an SI project (the message is for the person). */
export class SiUnpackError extends Error {}

/** One folder or file name as the web version keeps it: made safe for Windows, and cut to its 255 UTF-16 units (a long name Windows could not make either, as the desktop app). */
function safeSegment(s: string): string {
  const safe = windowsSafeName(s);
  const cut = fitName(safe);
  if (cut === safe) return safe;
  // (a cut can end in a space or dot, which Windows drops, or leave a device name, "aux    .x": made safe
  // again, ending in "_" in place of the spaces and dots, as windowsSafeName's own)
  const tidy = (t: string): string => (/[ .]$/.test(t) ? trimEndChars(t, ' .') + '_' : t);
  const t = tidy(cut);
  return isDeviceName(t) ? tidy(fitName('_' + t)) : t;
}

/** A string's length in UTF-8 bytes. */
const encoder = new TextEncoder();
function utf8Length(t: string): number {
  // (names are almost always plain ASCII, where the length is the length: no copy made)
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7f]*$/.test(t) ? t.length : encoder.encode(t).length;
}

/** The raw path parts of a zip file entry (empty segments from "//" dropped), or null when it is a folder or would leave the project (".."). One named from the top of a disk ("/x", "C:x") is kept inside the project, as the Windows app keeps it (maintainer, 2026-12-21): "/x" as x, "C:x" as C_x once its name is made safe. */
function rawEntryParts(name: string): string[] | null {
  const n = name.replace(/\\/g, '/');
  if (!n || n.endsWith('/')) return null;
  const raw = n.split('/');
  if (raw.some((p) => p === '..')) return null;
  // (empty and "." parts dropped, as the desktop app does: "a//b" and "./project.json" are kept)
  const parts = raw.filter((p) => p !== '' && p !== '.');
  return parts.length ? parts : null;
}

/** A zip entry's name as a path inside the project, made safe for Windows, or null when it is a folder or would leave it (".."). */
export function entryPath(name: string): string | null {
  const parts = rawEntryParts(name);
  if (!parts) return null;
  return parts.map(safeSegment).join('/');
}

/** The folders at the project's top that Chemweave puts its own files in, and leaves out of its copies by those very names (as si_file.rs OWN_FOLDERS). */
const OWN_FOLDERS: readonly string[] = ['build', 'snapshots'];

/**
 * The names a project keeps its own things under at its top, whether or not the file holds them
 * yet: a file moved in from beside the project's folder is never given one of these, or it would
 * stand where the project's own front matter, sections or settings go (si_file.rs PROJECT_TOPS).
 */
export const PROJECT_TOPS: readonly string[] = [
  'project.json', 'references.json', 'dictionary.txt', 'chemweave-custom-text.json',
  'chemweave-flags.json', 'chemweave-preview-format.json', 'chemweave-styles.json', 'chemweave-history.json',
  'chemweave-history', 'agents.md', 'sections', 'front', 'manuscript', 'trash',
];

/**
 * Which of OWN_FOLDERS a project file holds at its project's top, and the folder that top is in
 * (null: the top of the zip), in lower case. Where names in any letter case are one file (Windows,
 * macOS), a Build/ of the person's own beside build/ would be unpacked into it and lost with it at
 * the next save, so the desktop app gives it a name of its own; the web version gives it the same one.
 * `folders`: the zip's entries for folders, as an empty build/ is one too.
 */
function ownFoldersIn(paths: readonly (readonly string[])[], folders: readonly (readonly string[])[]): { root: string | null; own: ReadonlySet<string> } {
  let atTop = false;
  const tops = new Set<string>();
  for (const parts of paths) {
    if (parts.length > 2 || parts[parts.length - 1].toLowerCase() !== PROJECT_FILE) continue;
    if (parts.length === 1) atTop = true; else tops.add(parts[0].toLowerCase());
  }
  const root = !atTop && tops.size === 1 ? [...tops][0] : null;
  const own = new Set<string>();
  const depth = root === null ? 0 : 1;
  for (const parts of paths) {
    if (parts.length > depth + 1 && OWN_FOLDERS.includes(parts[depth]) && (root === null || parts[0].toLowerCase() === root)) own.add(parts[depth]);
  }
  for (const parts of folders) {
    if (parts.length > depth && OWN_FOLDERS.includes(parts[depth]) && (root === null || parts[0].toLowerCase() === root)) own.add(parts[depth]);
  }
  return { root, own };
}

/** The name a folder at the project's top gets when it is one of `own` in other letter case (Build/ beside build/): with "_" in front; null for any other folder. */
function ownFolderName(parts: readonly string[], depth: number, { root, own }: { root: string | null; own: ReadonlySet<string> }): string | null {
  if (depth !== (root === null ? 0 : 1) || (root !== null && parts[0].toLowerCase() !== root)) return null;
  const name = parts[depth];
  // (ASCII letters only, as folder.ts sharedSpecialFolder)
  return !own.has(name) && /^[a-z]+$/i.test(name) && own.has(name.toLowerCase()) ? `_${name}` : null;
}

/**
 * Unpack `bytes` (the file `name`) into a new folder in memory, which shows `where` as its name.
 * Throws SiUnpackError when it is not a zip, holds no project, or is too big.
 */
export function unpackToMemory(bytes: Uint8Array, name: string, where = name, limits: { entries?: number; bytes?: number; planChars?: number } = {}): MemoryFolder {
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxBytes = limits.bytes ?? MAX_UNPACKED;
  // (the names and sizes the file says are read first, with nothing unpacked: one too big or with too many files is refused before any of it is inflated)
  let count = 0;
  let total = 0;
  let tooBig = false;
  let badName = '';
  // (the entries for folders in one of Chemweave's own at the top: only those are kept, however many the zip has)
  const folders: string[][] = [];
  try {
    unzipSync(bytes, {
      filter: (f) => {
        count += 1;
        // (a name the browser keeps as an object's own key only by accident, "__proto__", is refused:
        // the web version would lose that file, and a later save with it)
        // (only a whole name: "private/__proto__" is an ordinary key)
        if (rawEntryParts(f.name)?.join('/') === '__proto__') badName = f.name;
        if (entryPath(f.name) === null) {
          const dir = /[\\/]$/.test(f.name) ? rawEntryParts(`${f.name}x`)?.slice(0, -1).slice(0, 2) : null;
          if (dir?.some((d) => OWN_FOLDERS.includes(d))) folders.push(dir);
          return false;
        }
        total += zipEntryBytes(f);
        if (total > maxBytes) tooBig = true;
        return false;
      },
    });
  } catch (e) {
    throw new SiUnpackError(`${name} is not an SI project file (it could not be read as a zip: ${e instanceof Error ? e.message : String(e)}).`);
  }
  if (badName) throw new SiUnpackError(`${name} could not be opened in the web version: it holds a file named "${badName}". Open it in the desktop app.`);
  if (count > maxEntries) throw new SiUnpackError(`${name} holds too many files (${count}) to be an SI project.`);
  if (tooBig) throw new SiUnpackError(`${name} unpacks to more than ${Math.round(maxBytes / 1024 ** 3 * 10) / 10} GB, too much for the web version to hold. Open it in the desktop app, which holds much more.`);
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => entryPath(f.name) !== null });
  } catch (e) {
    // (the browser couldn't find the memory for it)
    if (e instanceof RangeError) throw new SiUnpackError(`${name} is too big for the web version to hold. Open it in the desktop app.`);
    throw new SiUnpackError(`${name} is not an SI project file (it could not be read as a zip: ${e instanceof Error ? e.message : String(e)}).`);
  }
  // (resolve folders one level at a time against mapped paths using Windows-safe, case-insensitive
  // keys so web-saved project files open cleanly on Windows too, and nested renamed folders such as
  // "NUL/AUX/1.txt" and "NUL/_AUX/2.txt" never merge)
  interface PlannedEntry { parts: string[]; bytes: Uint8Array; mappedDirs: string[]; mappedKey: string; skipped: boolean; /** Written as it is kept (no "./" or "//" in it). */ plain: boolean; /** Named from the top of a disk ("/x") in the zip. */ fromTop: boolean }
  const joinKey = (parent: string, seg: string): string => {
    const k = seg.toLowerCase();
    return parent ? `${parent}/${k}` : k;
  };
  const planned: PlannedEntry[] = [];
  // (and the folder paths planning holds, all files together: many deep trees side by side, each
  // under the depth limit, would still hold millions of them)
  let keyChars = 0;
  const planDirs = new Set<string>();
  for (const [k, v] of Object.entries(files)) {
    const parts = rawEntryParts(k);
    if (!parts) continue;
    // (each folder counted once, as planning keeps it, so a big shallow project is never refused)
    // (counted in UTF-8 bytes, as the desktop app and the writer below count it, not in UTF-16 units)
    let key = '', keyLen = 0;
    for (let d = 0; d < parts.length; d++) {
      const part = parts[d].toLowerCase();
      key = d ? `${key}/${part}` : part;
      keyLen += (d ? 1 : 0) + utf8Length(part);
      if (d + 1 === parts.length) keyChars += keyLen;
      else if (!planDirs.has(key)) { planDirs.add(key); keyChars += keyLen; }
    }
    if (keyChars > (limits.planChars ?? MAX_PLAN_CHARS)) throw new SiUnpackError(`${name} could not be opened: it holds too many deeply nested folders; SI projects are never nested that deep.`);
    // (no SI project nests folders this deep; a zip that does is refused rather than planned, which
    // would hold every one of its folder paths, as the desktop app does)
    if (parts.length > MAX_NAME_PARTS) throw new SiUnpackError(`${name} could not be opened: a file in it is nested ${MAX_NAME_PARTS} or more folders deep; SI projects are never nested that deep.`);
    planned.push({ parts, bytes: v, mappedDirs: [], mappedKey: '', skipped: false, plain: parts.join('/') === k.replace(/\\/g, '/'), fromTop: /^[\\/]/.test(k) });
  }
  // (the project's own file by its exact name first, so a PROJECT.JSON beside it is the one renamed;
  // and of two such, the one written plainly, so "project.json" is kept and "./project.json" is the
  // one renamed)
  // (other files keep the zip's order, but one named from the top of a disk, "/sections/a/text.md", comes last,
  // so it never takes the name of the project's own sections/a/text.md)
  const rank = (e: PlannedEntry): number => (e.parts[e.parts.length - 1] === PROJECT_FILE ? (e.plain ? 3 : 2) : e.fromTop ? 0 : 1);
  planned.sort((a, b) => rank(b) - rank(a) || Number(a.fromTop) - Number(b.fromTop));
  const own = ownFoldersIn(planned.map((p) => p.parts), folders);
  // (a name as it is kept, before it is told apart from the others there)
  const want = (parts: readonly string[], depth: number): string => (depth + 1 < parts.length ? ownFolderName(parts, depth, own) : null) ?? safeSegment(parts[depth]);
  const reserved = new Set<string>();
  const mappedDirs = new Set<string>();
  const dirMap = new Map<string, string>();
  // (a folder renamed as it was unpacked, from path and to path: said in a note of its own where no
  // file in it was renamed too, as the desktop app says it (si_file.rs folder_notes))
  const folderRenames = new Map<string, [from: string, to: string]>();
  const bumps = new Map<string, number>();
  let active: number[] = [];
  for (let i = 0; i < planned.length; i++) active.push(i);
  for (let depth = 0; active.length > 0; depth++) {
    for (const idx of active) {
      const p = planned[idx];
      const raw = p.parts[depth];
      if (want(p.parts, depth) === raw) {
        const childKey = joinKey(p.mappedKey, raw);
        reserved.add(childKey);
        if (depth + 1 < p.parts.length) mappedDirs.add(childKey);
      }
    }
    for (const idx of active) {
      const p = planned[idx];
      if (depth + 1 >= p.parts.length) continue;
      const raw = p.parts[depth];
      const n = want(p.parts, depth);
      let chosen: string;
      if (n === raw) {
        chosen = n;
      } else {
        // (by the name's case-folded key, as unchanged folders merge: "NUL/" and "nul/" are one folder)
        const mapKey = `${p.mappedKey}\0${raw.toLowerCase()}`;
        const existing = dirMap.get(mapKey);
        if (existing !== undefined) {
          chosen = existing;
        } else {
          const base = n;
          const startKey = joinKey(p.mappedKey, base);
          let bump = bumps.get(startKey) ?? 0;
          let found: [string, string] | null = null;
          while (bump <= 1000) {
            const cand = bumpedName(base, bump);
            const candKey = joinKey(p.mappedKey, cand);
            if (!reserved.has(candKey)) { found = [cand, candKey]; break; }
            bump += 1;
          }
          // (refused rather than left out, so a later save never loses the folder)
          if (!found) throw new SiUnpackError(`${name} could not be opened: no name was left for its folder "${raw}".`);
          bumps.set(startKey, bump);
          reserved.add(found[1]);
          mappedDirs.add(found[1]);
          dirMap.set(mapKey, found[0]);
          chosen = found[0];
        }
        const from = p.parts.slice(0, depth + 1).join('/');
        const to = (p.mappedDirs.length ? p.mappedDirs.join('/') + '/' : '') + chosen;
        if (from !== to) folderRenames.set(from, [from, to]);
      }
      p.mappedDirs.push(chosen);
      p.mappedKey = joinKey(p.mappedKey, chosen);
    }
    active = active.filter((idx) => !planned[idx].skipped && depth + 1 < planned[idx].parts.length);
  }
  const byPath = new Map<string, Uint8Array>();
  const written = new Set<string>();
  const noted = new Set<string>();
  const renamed: [string, string][] = [];
  for (const p of planned) {
    if (p.skipped) continue;
    const origLast = p.parts[p.parts.length - 1];
    const safeLast = safeSegment(origLast);
    const fileChanged = safeLast !== origLast;
    const dirPrefix = p.mappedDirs.length ? p.mappedDirs.join('/') + '/' : '';
    const relKey = joinKey(p.mappedKey, safeLast);
    let chosenLast = safeLast;
    let chosenKey = relKey;
    if (fileChanged || written.has(relKey) || mappedDirs.has(relKey)) {
      let n = bumps.get(relKey) ?? 0;
      if (!fileChanged && n === 0) n = 1;
      for (;;) {
        chosenLast = bumpedName(safeLast, n);
        chosenKey = joinKey(p.mappedKey, chosenLast);
        if (!reserved.has(chosenKey) && !written.has(chosenKey) && !mappedDirs.has(chosenKey)) break;
        n += 1;
        // (the count is kept, so the next copy of the same name gives up at once)
        // (refused rather than left out, so a later save never loses the file)
        if (n > 1000) throw new SiUnpackError(`${name} could not be opened: no name was left for its file "${p.parts.join('/')}".`);
      }
      bumps.set(relKey, n);
    }
    written.add(chosenKey);
    const finalPath = dirPrefix + chosenLast;
    const origPath = p.parts.join('/');
    if (finalPath !== origPath) {
      const note = renameNote(origPath, finalPath);
      if (!noted.has(note)) { noted.add(note); renamed.push([finalPath, note]); }
    }
    byPath.set(finalPath, p.bytes);
  }
  const root = projectRoot([...byPath.keys()]);
  if (root === null) throw new SiUnpackError(`${name} is not an SI project file: it has no ${PROJECT_FILE}.`);
  const folder = new MemoryFolder(where);
  // ("Example" and "example" are one folder where the project is unpacked, as ownFoldersIn has it)
  const under = (p: string): boolean => p.slice(0, root.length).toLowerCase() === root.toLowerCase();
  // (what the file held beside the project's own folder goes into that folder, as the desktop app
  // does it (si_file.rs beside_project): a save packs the project's folder alone, so anything left
  // out here would be dropped from the file the next time it is saved)
  // (a whole top name is moved at once, as the desktop app moves whole entries, so a folder beside
  // the project never merges into one of the project's own)
  const beside = new Map<string, string>();
  // (what sat beside the project's folder and is left where it is: the project file keeps nothing
  // outside the project, and these are the names it would drop from inside it too)
  const left = new Set<string>();
  if (root !== '') {
    // (names of the project's own, and the app's own folders, which a save leaves out: a file
    // moved under one of those would be dropped at the next save)
    // ('__proto__' is refused as a name inside the project, so no moved file is bumped into it)
    const taken = new Set([...[...byPath.keys()].filter(under).map((p) => p.slice(root.length).split('/')[0].toLowerCase()), ...OWN_FOLDERS, ...PROJECT_TOPS, '__proto__']);
    const tops = new Map<string, string>();
    for (const p of [...byPath.keys()].filter((x) => !under(x)).sort()) {
      const top = p.split('/')[0];
      // (not the app's own files, nor what a zip made in the Finder or by Windows puts beside a
      // folder: the save leaves them out wherever they sit, and the person never put them in the project)
      if (isAppFile(top) || top.startsWith('~$') || top.startsWith('._') || ['__macosx', 'thumbs.db', 'desktop.ini'].includes(top.toLowerCase())) continue;
      // (nor what the project file itself leaves out at the project's top: another project file
      // (.chemsi) and a Word snapshot are made again or are a file of their own, and moving them in
      // would promise to keep them where the next save would drop them. Said in a note of its own)
      if (p === top && (/\.chemsi$/i.test(top) || isSnapshotDocx(top))) { left.add(top); continue; }
      let as_ = tops.get(top.toLowerCase());
      if (as_ === undefined) {
        as_ = top;
        for (let n = 1; taken.has(as_.toLowerCase()); n += 1) {
          // (refused rather than left out, so a later save never loses the file)
          if (n > 1000) throw new SiUnpackError(`${name} could not be opened: no name was left for its file "${top}".`);
          as_ = bumpedName(top, n);
        }
        taken.add(as_.toLowerCase());
        tops.set(top.toLowerCase(), as_);
        const note = renameNote(top, `${root}${as_}`);
        if (!noted.has(note)) { noted.add(note); folder.renamed.push(note); }
      }
      beside.set(p, as_ + p.slice(top.length));
    }
  }
  for (const [p, v] of byPath) {
    if (!under(p)) {
      const rel = beside.get(p);
      if (rel === undefined) continue;
      folder.files.set(rel, v);
      if (isHidden(rel) && !rel.split('/').some(isAppFile)) folder.keptHidden.add(rel);
      continue;
    }
    const rel = p.slice(root.length);
    // (refused as at the top of the zip, above: it could be saved, and not opened again)
    if (rel === '__proto__') throw new SiUnpackError(`${name} could not be opened in the web version: it holds a file named "${rel}". Open it in the desktop app.`);
    folder.files.set(rel, v);
    if (isHidden(rel) && !rel.split('/').some(isAppFile)) folder.keptHidden.add(rel);
  }
  for (const name of [...left].sort()) folder.leftBeside.push(name);
  for (const [p, note] of renamed) if (under(p)) folder.renamed.push(note);
  // (a renamed folder whose files all kept their own names: said as the folder itself, once, and
  // not where a file in it is named in a note already)
  // (looked up in the notes in order, so many renamed folders beside many renamed files take no time to speak of)
  const inOrder = renamed.map(([, note]) => note).sort(byCode);
  for (const [from, to] of folderRenames.values()) {
    if (!under(to)) continue;
    // (a note of a file in it starts with that folder's own old path, as the desktop app has it)
    if (inOrder[firstFrom(inOrder, `${from}/`)]?.startsWith(`${from}/`)) continue;
    const note = renameNote(`${from}/`, `${to}/`);
    if (!noted.has(note)) { noted.add(note); folder.renamed.push(note); }
  }
  folder.renamedRoot = root.replace(/\/$/, '');
  return folder;
}

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** The place of the first of `list`, in order, that is not before `s`. */
function firstFrom(list: readonly string[], s: string): number {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < s) lo = mid + 1; else hi = mid; } // bounded: halved each time
  return lo;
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
    if (parts.some((x) => x.startsWith('~$') || isAppFile(x)) || (isHidden(path) && !folder.keptHidden.has(path))) continue;
    // (build/ by that very name only: memory keeps every name as written, so a Build/ here is the
    // person's own, folder.ts sharedSpecialFolder)
    if (parts[0] === 'build' || skip.includes(parts[0])) continue;
    out.push([path, folder.files.get(path)!]);
  }
  return out;
}

/** Whether a project file made of `folder` would hold more than this web version can open again (MAX_UNPACKED); `limit`: another most, for tests. */
export function tooBigToReopen(folder: MemoryFolder, skip: readonly string[] = [], limit = MAX_UNPACKED): boolean {
  return packable(folder, skip).reduce((a, [, b]) => a + b.length, 0) > limit;
}
/**
 * Whether the project file `packed` holds more than this web version can open again, its files counted as opening it
 * counts them (unpackToMemory): one that packing made larger, by its size in the file.
 */
export function packedTooBigToReopen(packed: Uint8Array, limit = MAX_UNPACKED): boolean {
  let total = 0;
  unzipSync(packed, { filter: (f) => { if (entryPath(f.name) !== null) total += zipEntryBytes(f); return false; } });
  return total > limit;
}

/** How much a project may hold, as words, for a message: "1 GB". */
export const REOPEN_LIMIT_TEXT = `${Math.round(MAX_UNPACKED / 1024 ** 3 * 10) / 10} GB`;

/**
 * What to tell the person after saving `folder` as a project file when the web version could not
 * open that file again (it holds more than a browser can: MAX_UNPACKED), though the desktop app can;
 * null when it can. The save is not refused for it. `packed`: the file as it was written, which is asked instead of the
 * folder, since that may have changed while it was packed.
 */
export function reopenWarning(folder: MemoryFolder, skip: readonly string[] = [], packed?: Uint8Array): string | null {
  return (packed ? packedTooBigToReopen(packed) : tooBigToReopen(folder, skip))
    ? `${folder.where} holds more than ${REOPEN_LIMIT_TEXT}: the file was saved, but this web version can't open it again (the desktop app can). To open it here as well, move the largest raw data files out of the project folder, then save again.`
    : null;
}

/**
 * The project file for a folder in memory: a zip of its files, leaving out hidden files (the lock) other than those it was opened with,
 * Office's owner files (~$…), build/ (Chemweave's own working files) and the top names in `skip`
 * (the Word snapshot: packed.ts packSkips). Refused only above what the desktop app opens (a file
 * it can open is never refused here); `reopenWarning` says when this web version could not open it.
 */
export function packMemory(folder: MemoryFolder, skip: readonly string[] = [], limits: PackLimits = {}): Uint8Array {
  // (no prototype; a file named __proto__ is refused when a project file is opened)
  return zipSync(Object.assign(Object.create(null) as Record<string, [Uint8Array, { level: 0 | 6 }]>, Object.fromEntries(packPlan(folder, skip, limits).map((f) => [f.path, [f.bytes, { level: f.level }]]))));
}

/** How long packing goes on, in milliseconds, before the page gets its turn; and how much of a file is packed at a time. */
const PACK_BUDGET = 25;
const PACK_PIECE = 512 * 1024;

/**
 * packMemory a little at a time, so the page answers while a large project is packed (a save, or
 * the recovery copy kept every few seconds). The files are taken as they are when it starts:
 * an edit made meanwhile is not in it. `pause` gives the page its turn (tests count them).
 */
export async function packMemoryInTurns(folder: MemoryFolder, skip: readonly string[] = [], limits: PackLimits = {}, pause?: () => Promise<void>): Promise<Uint8Array> {
  return zipInTurns(packPlan(folder, skip, limits), { pause });
}

/** The page's turn: by a message, not a timer, as a browser gives a tab in the background a timer only once a second or less often, and a save there would take minutes. */
const pageTurn = (): Promise<void> => new Promise((resolve) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); resolve(); };
  c.port2.postMessage(0);
});

/** Files as a zip, packed a little at a time (packMemoryInTurns, and a snapshot of the project). `mtime`: their date in it, now when left out. */
export async function zipInTurns(plan: readonly PackFile[], o: { mtime?: Date; pause?: () => Promise<void> } = {}): Promise<Uint8Array> {
  const pause = o.pause ?? pageTurn;
  const parts: Uint8Array[] = [];
  let failed: Error | null = null, size = 0;
  const zip = new Zip((err, data) => { if (err) failed = err; else { parts.push(data); size += data.length; } });
  let t0 = performance.now();
  for (const f of plan) {
    const one = f.level ? new ZipDeflate(f.path, { level: f.level }) : new ZipPassThrough(f.path);
    if (o.mtime) one.mtime = o.mtime;
    zip.add(one);
    let at = 0;
    do {
      const end = Math.min(f.bytes.length, at + PACK_PIECE);
      one.push(f.bytes.subarray(at, end), end >= f.bytes.length);
      at = end;
      if (failed) throw failed;
      if (performance.now() - t0 > PACK_BUDGET) { await pause(); t0 = performance.now(); }
    } while (at < f.bytes.length);
  }
  zip.end();
  if (failed) throw failed;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** One file of a zip and how it is packed: stored as it is (0) or compressed (6). */
export interface PackFile { path: string; bytes: Uint8Array; level: 0 | 6 }

type PackLimits = { entries?: number; bytes?: number; planChars?: number };

/** The files a project file holds, each with how it is packed, refused when it could not be opened again (packMemory). */
function packPlan(folder: MemoryFolder, skip: readonly string[], limits: PackLimits): PackFile[] {
  if (!folder.files.has(PROJECT_FILE)) throw new SiUnpackError(`${folder.where} is not an SI project (it has no ${PROJECT_FILE}).`);
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxBytes = limits.bytes ?? MAX_PACK_BYTES;
  const out: PackFile[] = [];
  let count = 0, total = 0, keyChars = 0;
  const planDirs = new Set<string>();
  for (const [path, bytes] of packable(folder, skip)) {
    // (the limits the desktop app opens with: a file saved over them could not be opened again there, and would have replaced one that could)
    count += 1;
    total += bytes.length;
    if (count > maxEntries) throw new SiUnpackError(`${folder.where} holds too many files (more than ${maxEntries}) to be saved as a project file.`);
    if (total > maxBytes) throw new SiUnpackError(`${folder.where} holds more than ${Math.round(maxBytes / 1024 ** 3 * 10) / 10} GB, too much to be saved as a project file that can be opened again. Move the largest raw data files out of the project folder, then save again. Nothing in the folder was deleted.`);
    // (and the depth and folder paths the reader above refuses: a file saved over them could not be opened again)
    // (parts as the reader counts them: a backslash is a separator there too, and empty and "." parts are dropped)
    const parts = path.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
    if (parts.length > MAX_NAME_PARTS) throw new SiUnpackError(`${folder.where} has a file nested ${MAX_NAME_PARTS} or more folders deep, too deep to be saved as a project file that can be opened again.`);
    // (the key's length in UTF-8 bytes, as the desktop app counts it against the same limit, not in UTF-16 units)
    let key = '', keyLen = 0;
    for (let d = 0; d < parts.length; d++) {
      const part = parts[d].toLowerCase();
      key = d ? `${key}/${part}` : part;
      keyLen += (d ? 1 : 0) + utf8Length(part);
      if (d + 1 === parts.length) keyChars += keyLen;
      else if (!planDirs.has(key)) { planDirs.add(key); keyChars += keyLen; }
    }
    if (keyChars > (limits.planChars ?? MAX_PLAN_CHARS)) throw new SiUnpackError(`${folder.where} holds too many deeply nested folders to be saved as a project file that can be opened again.`);
    const ext = (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase();
    out.push({ path, bytes, level: STORED.has(ext) ? 0 : 6 });
  }
  return out;
}
