// Writing files for the command line and the MCP server: never over a file that is there unless
// asked, never over the file being read (even when asked), each output name used once per run,
// and the same rules for converting a file wherever the request came from.

import { readFile, writeFile, mkdir, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { uniqueName } from '../io/batch-convert';
import { readDrawings, unreadNote, writeAll, writeDrawing, formatOfName, safeStem, type OutFormat, type Drawing } from './ops';
import type { PngOptions } from './png';

/** A file that is there already, not replaced because replacing wasn't asked for. */
export class FileExists extends Error {}

/** The path as the system finds it (links followed), or as given when it isn't there yet. */
async function real(path: string): Promise<string> {
  const p = resolve(path);
  const r = await realpath(p).catch(() => p);
  // (Windows and Mac file names don't tell upper and lower case apart)
  return process.platform === 'win32' || process.platform === 'darwin' ? r.toLowerCase() : r;
}

/** Whether two paths name one file: the same file on disk (so a hard link counts), or, when either isn't there, the same real path. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [sa, sb] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
  if (sa && sb) return sa.dev === sb.dev && sa.ino === sb.ino && (sa.ino !== 0 || (await real(a)) === (await real(b)));
  return (await real(a)) === (await real(b));
}

/**
 * Write a file, making its folder. Refuses to write over any of `inputs` (the files being read in this run, by any name),
 * and over any other file already there unless `overwrite`: the check and the write are one step
 * (the "wx" flag), so a file made in between is not replaced either.
 */
export async function writeNew(path: string, data: Uint8Array | string, o: { overwrite: boolean; inputs: string[] }): Promise<void> {
  for (const i of o.inputs) if (await sameFile(i, path)) throw new Error(`${path} is the file being read; write to another file.`);
  await mkdir(dirname(resolve(path)), { recursive: true });
  try {
    await writeFile(path, data, { flag: o.overwrite ? 'w' : 'wx' });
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
 * Convert one file. With `output`, everything goes into that file (several structures only into
 * an sdf or smi file). Otherwise one file is written in `outDir` (or beside the input) named
 * after it, or, for several structures in a format that holds one drawing, one file per structure.
 * `used` holds the names written so far in this run in each folder, so two inputs named alike don't share one.
 * `inputs`: every file this run reads, so none is written over before it is read (`input` is always kept).
 */
export async function convertFile(input: string, o: { format: OutFormat; output?: string; outDir?: string; overwrite: boolean; used: Map<string, Set<string>>; png?: PngOptions; inputs?: readonly string[] }): Promise<Converted> {
  const { drawings, unread } = await readDrawings(input, new Uint8Array(await readFile(input)));
  const out: Converted = { wrote: [], notes: [], problems: [] };
  const left = unreadNote(input, unread);
  if (left) out.problems.push(left);
  if (!drawings.length) { if (!left) out.problems.push(`${input}: nothing to convert in it.`); return out; }
  const save = async (path: string, ds: Drawing[], one?: Drawing) => {
    try {
      const w = one ? await writeDrawing(one, o.format, o.png) : await writeAll(ds, o.format, o.png);
      await writeNew(path, w.data, { overwrite: o.overwrite, inputs: [input, ...(o.inputs ?? [])] });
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
    const key = resolve(folder);
    if (!o.used.has(key)) o.used.set(key, new Set());
    const used = o.used.get(key)!;
    const stem = safeStem((input.split(/[\\/]/).pop() ?? input).replace(/\.[^.]+$/, ''));
    if (many) await save(join(folder, uniqueName(stem, o.format, used)), drawings);
    else for (const d of drawings) await save(join(folder, uniqueName(safeStem(d.name), o.format, used)), [d], d);
  }
  return out;
}
