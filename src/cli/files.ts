// Writing files for the command line and the MCP server: never over a file that is there unless
// asked, never over the file being read (even when asked), each output name used once per run,
// and the same rules for converting a file wherever the request came from.

import { fitStem } from '../si/ids';
import { readFile, writeFile, mkdir, realpath, stat, rename, unlink, open } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { constants, type Stats } from 'node:fs';
import { uniqueName } from '../io/batch-convert';
import { emptyNote, readDrawings, unreadNote, writeAll, writeDrawing, formatOfName, safeStem, type OutFormat, type Drawing } from './ops';
import type { PngOptions } from './png';
import { said } from '../error-text';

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

/** Whether a path names one of the inputs: the same file on disk (`id`, looked up by the caller), or the same real path. */
async function isInput(path: string, inputs: Inputs, id: string | null): Promise<boolean> {
  return (!!id && inputs.ids.has(id)) || inputs.paths.has(await real(path));
}

/**
 * The files a run has written: each as the file on disk, so a second name for one of them (a hard
 * link, or a link) is known to be that file and is not written over. `unlooked` holds those whose
 * place on disk is not known yet, looked up only where a later write could share it.
 */
export interface WrittenFiles { byId: Map<string, string>; unlooked: string[] }

/** A new, empty record of the files a run has written (see WrittenFiles). */
export function writtenFiles(): WrittenFiles { return { byId: new Map(), unlooked: [] }; }

/** The name a file was written under already, where `path` (`id`: its place on disk) is that same file under another name. */
async function writtenAs(w: WrittenFiles, path: string, id: string | null): Promise<string | null> {
  // (nothing is there under this name yet, so it is no file written already)
  if (!id) return null;
  if (w.unlooked.length) {
    const look = w.unlooked.splice(0);
    await Promise.all(look.map(async (p) => { const i = await fileId(p); if (i) w.byId.set(i, p); }));
  }
  const was = w.byId.get(id);
  return was && was !== path ? was : null;
}

/** Why a temporary file can't be made beside a file that can be written: its folder can't be written, or a name that long can't be made. */
const NO_TEMP = new Set(['EACCES', 'EPERM', 'EROFS', 'ENAMETOOLONG']);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Write into the file that was there, `old`: opened without making it (a sticky folder refuses that for another user's file) and
 * for writing only (one that can be written but not read is still written), then written from the start and cut to the new length.
 * A link, or another file, put in its place meanwhile is not written into.
 */
async function writeInPlace(target: string, data: Uint8Array | string, old: Stats): Promise<void> {
  // (a named pipe put in its place is refused, not waited for; Windows has neither flag)
  const fh = await open(target, constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const now = await fh.stat();
    // (Windows can give a file's drive differently by its name and by its handle)
    if (!now.isFile() || now.ino !== old.ino || (process.platform !== 'win32' && now.dev !== old.dev)) throw said`${target} was replaced by another file while it was being written, so it was left as it is.`;
    await fh.writeFile(data);
    await fh.truncate(typeof data === 'string' ? Buffer.byteLength(data) : data.length);
  } finally {
    await fh.close();
  }
}

/**
 * Write over a file (or make it) so that a write that fails part way leaves the old file as it was:
 * the new contents go to a temporary file beside it (made with the file's permissions), which is
 * flushed and then takes its place. The file a link points to, when it is one, is the one replaced.
 * A file with other names (a hard link), or one whose folder can't be written, is written in place:
 * a new file would leave the other names on the old one, or fail where the old way worked.
 * Writing in place is the last resort, for those and for a file another user owns in a sticky folder
 * (where only its owner may replace it): it is opened as it is, never made, and cut to the new length
 * once written, so a write that fails part way can leave the file half written.
 */
export async function replaceFile(path: string, data: Uint8Array | string, move: typeof rename = rename, me: number | undefined = process.getuid?.()): Promise<void> {
  const target = await realpath(path).catch(() => path);
  const old = await stat(target).catch(() => null);
  if (!old || !old.isFile()) { await writeFile(target, data, { flag: 'w' }); return; }
  if (old.nlink > 1) { await writeInPlace(target, data, old); return; }
  const temp = join(dirname(target), `.${fitStem(basename(target).slice(0, 100), `..${'0'.repeat(16)}.tmp`)}.${randomBytes(8).toString('hex')}.tmp`);
  const mode = old.mode & 0o7777;
  let made = false;
  try {
    let fh;
    try {
      fh = await open(temp, 'wx', mode);
      made = true;
    } catch (e) {
      // (nothing of the data was read yet: it goes into the file itself)
      if (NO_TEMP.has((e as NodeJS.ErrnoException).code ?? '')) { await writeInPlace(target, data, old); return; }
      throw e;
    }
    try {
      await fh.writeFile(data);
      // (the permissions of the file it replaces, which the process's umask may have narrowed; the temporary file was made with them, so one that can't be changed is no wider)
      await fh.chmod(mode).catch(() => {});
      await fh.sync();
    } finally {
      await fh.close();
    }
    // bounded: five tries at most, then the error is thrown
    for (let tries = 0; ; tries++) {
      try {
        await move(temp, target);
        break;
      } catch (e) {
        // (Windows: the file is held for a moment by a virus scanner or an indexer)
        const code = (e as NodeJS.ErrnoException).code;
        // (a sticky folder such as /tmp refuses to replace another user's file the person may write: the file itself is written, as before the temporary file was used;
        // a file the person owns is never written in place, so a refusal for it is the error)
        if (process.platform !== 'win32' && (code === 'EPERM' || code === 'EACCES') && me !== undefined && old.uid !== me) { await writeInPlace(target, data, old); await unlink(temp).catch(() => {}); break; }
        if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY') || tries >= 4) throw e;
        await wait(50 * (tries + 1));
      }
    }
    made = false;
  } finally {
    // (only the file made here: a name taken by another write is never removed)
    if (made) await unlink(temp).catch(() => {});
  }
}

/**
 * Write a file, making its folder. Refuses to write over any of `inputs` (the files being read in this run, by any name),
 * over a file this run has written already under another name (`wrote`), and over any other file
 * already there unless `overwrite`: the check and the write are one step
 * (the "wx" flag), so a file made in between is not replaced either.
 */
export async function writeNew(path: string, data: Uint8Array | string, o: { overwrite: boolean; inputs: Inputs | readonly string[]; wrote?: WrittenFiles }): Promise<void> {
  const inputs = 'ids' in o.inputs ? o.inputs : await inputsOf(o.inputs);
  const asked = inputs.ids.size > 0 || inputs.paths.size > 0 || !!o.wrote;
  // (looked up once for both questions: a run of many files looked every file up twice over)
  const id = asked ? await fileId(path) : null;
  if ((inputs.ids.size || inputs.paths.size) && (await isInput(path, inputs, id))) throw said`${path} is the file being read; write to another file.`;
  if (o.wrote) {
    const was = await writtenAs(o.wrote, path, id);
    if (was) throw said`${path} is the same file as ${was}, which this run wrote already (two names for one file, a hard link or a link): it was left as it is.`;
  }
  await mkdir(dirname(resolve(path)), { recursive: true });
  try {
    if (o.overwrite) await replaceFile(path, data);
    else await writeFile(path, data, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new FileExists(`${path} already exists.`);
    throw e;
  }
  // (written now: its place on disk is looked up only where a later write could be that same file. Not `id`,
  // looked up before: a file that was replaced is a new one, with a number of its own)
  if (o.wrote) o.wrote.unlooked.push(path);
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
 * `wrote`: the files this run has written (see WrittenFiles), so none is written over under a second name.
 * `inputs`: every file this run reads (inputsOf, once per run), so none is written over before it is read (`input` is always kept).
 */
export async function convertFile(input: string, o: { format: OutFormat; output?: string; outDir?: string; overwrite: boolean; used: Map<string, Set<string>>; wrote?: WrittenFiles; png?: PngOptions; inputs?: Inputs }): Promise<Converted> {
  const inputs = await inputsOf([input], o.inputs);
  const { drawings, unread, notes, empty } = await readDrawings(input, new Uint8Array(await readFile(input)));
  const out: Converted = { wrote: [], notes: [...(notes ?? [])], problems: [] };
  const left = unreadNote(input, unread);
  if (left) out.problems.push(left);
  // (a slide with no drawing gives no file: said, so the files can be told from the slides)
  if (empty?.length && drawings.length) out.notes.push(emptyNote(input, empty));
  if (!drawings.length) { if (!left) out.problems.push(`${input}: nothing to convert in it.`); return out; }
  const save = async (path: string, ds: Drawing[], one?: Drawing) => {
    try {
      const w = one ? await writeDrawing(one, o.format, o.png) : await writeAll(ds, o.format, o.png);
      // (`wrote`: a file this run has written already, under another name, is never written over)
      await writeNew(path, w.data, { overwrite: o.overwrite, inputs, ...(o.wrote ? { wrote: o.wrote } : {}) });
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
