// Writing files for the command line and the MCP server: never over a file that is there unless
// asked, never over the file being read (even when asked), each output name used once per run,
// and the same rules for converting a file wherever the request came from.

import { readFile, writeFile, mkdir, realpath, stat, rename, unlink, chmod } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { uniqueName } from '../io/batch-convert';
import { readDrawings, unreadNote, writeAll, writeDrawing, formatOfName, safeStem, type OutFormat, type Drawing } from './ops';
import type { PngOptions } from './png';

/** A file that is there already, not replaced because replacing wasn't asked for. */
export class FileExists extends Error {}

/** A path as compared here: Windows and Mac file names don't tell upper and lower case apart. */
const caseFolded = (p: string) => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);

/** The path as the system finds it (links followed), or as given when it isn't there yet. */
async function real(path: string): Promise<string> {
  const p = resolve(path);
  return caseFolded(await realpath(p).catch(() => p));
}

/** The file on disk a path names (device and file number, as big integers so that none is rounded), or null when it isn't there or has no number. */
async function fileId(path: string): Promise<string | null> {
  const s = await stat(path, { bigint: true }).catch(() => null);
  return s && s.ino !== 0n ? `${s.dev}:${s.ino}` : null;
}

/** The files a run reads, looked up once: each as the file on disk (so a hard link counts) and by its real path. */
export interface Inputs { ids: Set<string>; paths: Set<string> }

/** The files a run reads (see Inputs): `more`'s sets with these added (the same sets, returned), or new ones. */
export async function inputsOf(files: readonly string[], more?: Inputs): Promise<Inputs> {
  // (added to `more`, the run's, rather than copied for every file: copying made a run of many files take time in their number squared)
  const ids = more?.ids ?? new Set<string>(), paths = more?.paths ?? new Set<string>();
  await Promise.all(files.map(async (f) => {
    const id = await fileId(f);
    if (id) ids.add(id);
    paths.add(await real(f));
  }));
  return { ids, paths };
}

/** Whether a path names one of the inputs: the same file on disk, or the same real path. */
async function isInput(path: string, inputs: Inputs): Promise<boolean> {
  const id = await fileId(path);
  return (!!id && inputs.ids.has(id)) || inputs.paths.has(await real(path));
}

/**
 * Write over a file (or make it) so that a write that fails part way leaves the old file as it was:
 * the new contents go to a temporary file beside it, which then takes its place (the file a link
 * points to, when it is one, with its permissions).
 */
export async function replaceFile(path: string, data: Uint8Array | string): Promise<void> {
  const target = await realpath(path).catch(() => path);
  const old = await stat(target).catch(() => null);
  if (!old || !old.isFile()) { await writeFile(target, data, { flag: 'w' }); return; }
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.${Date.now().toString(36)}.tmp`);
  try {
    await writeFile(temp, data, { flag: 'wx' });
    await chmod(temp, old.mode & 0o7777).catch(() => {});
    await rename(temp, target);
  } catch (e) {
    await unlink(temp).catch(() => {});
    throw e;
  }
}

/**
 * Write a file, making its folder. Refuses to write over any of `inputs` (the files being read in this run, by any name),
 * and over any other file already there unless `overwrite`: the check and the write are one step
 * (the "wx" flag), so a file made in between is not replaced either.
 */
export async function writeNew(path: string, data: Uint8Array | string, o: { overwrite: boolean; inputs: Inputs | readonly string[] }): Promise<void> {
  const inputs = 'ids' in o.inputs ? o.inputs : await inputsOf(o.inputs);
  if ((inputs.ids.size || inputs.paths.size) && (await isInput(path, inputs))) throw new Error(`${path} is the file being read; write to another file.`);
  await mkdir(dirname(resolve(path)), { recursive: true });
  try {
    if (o.overwrite) await replaceFile(path, data);
    else await writeFile(path, data, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new FileExists(`${path} already exists.`);
    throw e;
  }
}

/** A note when a file's extension says another format than the one written into it. */
export function extensionNote(path: string, format: OutFormat): string[] {
  const byName = formatOfName(path);
  return byName && byName !== format ? [`${path} holds ${format}, though its name ends in .${byName}`] : [];
}

/** What converting one file did: the files written, notes, and problems (structures left out, files kept). */
export interface Converted { wrote: string[]; notes: string[]; problems: string[] }

/**
 * A folder's real path, links followed; for one not made yet, its nearest folder that is there,
 * followed, with the rest added on (compared as real() compares paths, case aside on Windows and Mac).
 */
async function realFolder(folder: string): Promise<string> {
  let at = resolve(folder);
  const rest: string[] = [];
  for (;;) {
    try { return caseFolded(join(await realpath(at), ...rest)); } catch { /* not there (yet): its parent */ }
    const up = dirname(at);
    if (up === at) return caseFolded(resolve(folder));
    rest.unshift(basename(at));
    at = up;
  }
}

/**
 * Convert one file. With `output`, everything goes into that file (several structures only into
 * an sdf or smi file). Otherwise one file is written in `outDir` (or beside the input) named
 * after it, or, for several structures in a format that holds one drawing, one file per structure.
 * `used` holds the names written so far in this run in each folder, so two inputs named alike don't share one.
 * `inputs`: every file this run reads (inputsOf, once per run), so none is written over before it is read (`input` is always kept).
 */
export async function convertFile(input: string, o: { format: OutFormat; output?: string; outDir?: string; overwrite: boolean; used: Map<string, Set<string>>; png?: PngOptions; inputs?: Inputs }): Promise<Converted> {
  const inputs = await inputsOf([input], o.inputs);
  const { drawings, unread, notes } = await readDrawings(input, new Uint8Array(await readFile(input)));
  const out: Converted = { wrote: [], notes: [...(notes ?? [])], problems: [] };
  const left = unreadNote(input, unread);
  if (left) out.problems.push(left);
  if (!drawings.length) { if (!left) out.problems.push(`${input}: nothing to convert in it.`); return out; }
  const save = async (path: string, ds: Drawing[], one?: Drawing) => {
    try {
      const w = one ? await writeDrawing(one, o.format, o.png) : await writeAll(ds, o.format, o.png);
      await writeNew(path, w.data, { overwrite: o.overwrite, inputs });
      out.wrote.push(path);
      out.notes.push(...w.notes.map((n) => `${path}: ${n}`), ...extensionNote(path, o.format));
    } catch (e) {
      out.problems.push(e instanceof FileExists ? `${(e as Error).message} Not replaced (ask to overwrite to replace it).` : `${one?.name ?? input}: ${(e as Error).message}`);
    }
  };
  const many = o.format === 'sdf' || o.format === 'smi' || drawings.length === 1;
  if (o.output) {
    if (!many) { out.problems.push(`${input} holds ${drawings.length} structures, and a ${o.format} file holds one drawing: write them to a folder instead, one file each.`); return out; }
    await save(o.output, drawings);
  } else {
    const folder = o.outDir ?? dirname(input);
    // (by the folder's real path: two names for one folder, through a link, share one set of names)
    const key = await realFolder(folder);
    if (!o.used.has(key)) o.used.set(key, new Set());
    const used = o.used.get(key)!;
    const stem = safeStem(basename(input).replace(/\.[^.]+$/, ''));
    if (many) await save(join(folder, uniqueName(stem, o.format, used)), drawings);
    else for (const d of drawings) await save(join(folder, uniqueName(safeStem(d.name), o.format, used)), [d], d);
  }
  return out;
}
