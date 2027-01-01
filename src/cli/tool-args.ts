// What the MCP tools (mcp.ts, figure-tools.ts) and the command-line commands share: reading a
// tool's arguments (files, an index, the output format, PNG settings) with the same messages, and
// the picture of a drawing shown to the assistant.

import { STEREO_SIZE_MAX, STEREO_SIZE_MIN } from '../chem/stereo-look';
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { OUT_FORMATS, asWordShows, figureTransformNote, formatOfName, isOutFormat, readDrawings, unreadNote, type OutFormat, type Drawing, type PagedInput } from './ops';
import { picturePng, checkColor, type PngOptions } from './png';
import { cliMeasure } from './png-fonts';
import { recordPicture, type Picture } from '../render/picture';
import { colorChannels } from '../render/css-color';
import { labelsReady } from './engine';
import { ours, said } from '../error-text';

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

type Args = Record<string, unknown>;

/** The longest side, in pixels, of a picture shown to the assistant (bigger ones cost it more and help it little). */
export const VIEW_SIDE = 1200;

/** Below this many dpi, a picture's small text may not be readable. */
const READABLE_DPI = 40;

/** How light a CSS color is, from 0 (black) to 1 (white); null for one this doesn't read (taken as dark). */
function lightness(color: string): number | null {
  // (read as CSS reads a color, css-color.ts colorChannels)
  const k = colorChannels(color);
  return k ? (k[0] + k[1] + k[2]) / (3 * 255) : null;
}

/**
 * What a picture for the assistant is put on: white, unless everything drawn is nearly white (a
 * drawing made for a dark slide), which white would hide.
 */
export function previewBackground(p: Picture): string {
  let any = false;
  for (const it of p.items) {
    if (it.kind === 'image') return 'white';
    for (const c of it.kind === 'text' ? [it.color] : [it.fill, it.stroke?.color]) {
      if (!c || c === 'none' || c === 'transparent') continue;
      const l = lightness(c);
      if (l === null || l < 0.9) return 'white';
      any = true;
    }
  }
  return any ? '#202020' : 'white';
}

/**
 * A drawing as a PNG picture for the assistant to look at: white behind it (dark behind a drawing
 * that is all white), at most VIEW_SIDE pixels a side, with a note when it had to be made small or
 * had characters no font has. A picture that fails gives a note instead (the file it goes with is
 * written already), or with `strict` fails the call.
 */
export async function view(d: Drawing, strict = false): Promise<Content[]> {
  // (a Word figure hidden in the Selection Pane: nothing of it is shown)
  if (d.unseen) {
    const why = "the figure is hidden in Word's Selection Pane (itself or the text box it is in)";
    if (strict) throw said`${d.name}: ${ours(why)}.`;
    return [{ type: 'text', text: `No picture: ${why}.` }];
  }
  try {
    d = asWordShows(d);
    const labels = await labelsReady(d.doc);
    const p = recordPicture(d.doc, 4, undefined, cliMeasure);
    if (!p) return [];
    const side = Math.max(p.box.x2 - p.box.x1, p.box.y2 - p.box.y1, 1);
    // (150 dpi, or less so the longest side fits)
    const { png, dpi, notes } = await picturePng(p, { dpi: Math.min(150, (VIEW_SIDE / side) * 72), background: previewBackground(p) });
    const turned = figureTransformNote(d, 'png').map((n) => `Picture: ${n.replace('written here', 'shown here')}.`);
    const small = dpi < READABLE_DPI ? [`The drawing is large, so this picture is only ${dpi} dpi and small text may not be readable; convert_file to PNG at a higher dpi shows it in detail.`] : [];
    return [
      { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' },
      ...[...turned, ...small, ...labels, ...notes.map((n) => `Picture: ${n}.`)].map((text) => ({ type: 'text' as const, text })),
    ];
  } catch (e) {
    if (strict) throw new Error(`No picture could be made: ${(e as Error).message}`);
    return [{ type: 'text', text: `No picture: ${(e as Error).message}` }];
  }
}

/** What the automatic R, S, E and Z labels are drawn like, for the tools that write or show a drawing (setStereoLook, before each call). */
export const STEREO_PROPS = {
  stereo_labels: { type: 'string', enum: ['parentheses', 'plain'], description: 'Automatic R, S, E and Z labels in parentheses (default) or plain.' },
  stereo_size: { type: ['number', 'string'], minimum: STEREO_SIZE_MIN, maximum: STEREO_SIZE_MAX, description: 'Their size in percent of the atom labels\' (default 75). Labels a file has a size for keep it. draw_structures shows these labels only when one of these two is given.' },
};

/** dpi and background for PNG files, from a tool's arguments (a number given as text is taken too). */
export async function pngArgs(args: Args): Promise<PngOptions> {
  const o: PngOptions = {};
  if (args.dpi !== undefined && args.dpi !== null && args.dpi !== '') {
    const n = typeof args.dpi === 'string' ? Number(args.dpi) : args.dpi;
    if (typeof n !== 'number' || !(n >= 10 && n <= 2400)) throw new Error(`"dpi" must be a number from 10 to 2400, not ${JSON.stringify(args.dpi)}.`);
    o.dpi = n;
  }
  if (typeof args.background === 'string' && args.background.trim()) {
    o.background = args.background.trim();
    await checkColor(o.background);
  }
  return o;
}

/** A plain message for a file that can't be read (not there, a folder), or the error as it is. */
export function fileError(path: string, e: unknown): Error {
  const code = (e as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return said`${path} is not there.`;
  if (code === 'EISDIR') return said`${path} is a folder; give a file.`;
  return e as Error;
}

/** A file given to a tool, read, with a plain message when it isn't there. */
export async function readInput(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (e) {
    throw fileError(path, e);
  }
}

/**
 * A file to read a page at a time: its size and times now (so a page of a file whose records are
 * kept, unchanged since, needs no read) and a way to read it, as readInput does.
 */
export async function pagedInput(path: string): Promise<PagedInput> {
  let st;
  try {
    st = await stat(path);
  } catch (e) {
    throw fileError(path, e);
  }
  return { stamp: `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`, read: () => readInput(path) };
}

/** Says (as readInput does) when a file a tool will read isn't there, without reading it. */
export async function needFile(path: string): Promise<void> {
  try {
    if ((await stat(path)).isDirectory()) throw Object.assign(new Error('folder'), { code: 'EISDIR' });
  } catch (e) {
    throw fileError(path, e);
  }
}

/** A whole number from 0 given to a tool or a command (as a number, or as text), or `d` when left out. */
export function wholeArg(v: unknown, key: string, d = 0, min = 0): number {
  if (v === undefined || v === null || v === '') return d;
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min) throw new Error(`"${key}" must be a whole number from ${min}, not ${JSON.stringify(v)}.`);
  return n;
}

/** A tool's "index" (or the argument `key`): a whole number from 0 (given as text too), or 0 when left out. */
export function indexArg(args: Args, key = 'index'): number {
  return wholeArg(args[key], key);
}

/** Whether a tool's index argument was given at all. */
export const indexGiven = (args: Args, key = 'index') => args[key] !== undefined && args[key] !== null && args[key] !== '';

/**
 * One record of a file by its index (`key`, "index" unless named otherwise), or why there is none
 * (the index is past the end, its record could not be read, or it is an empty slide).
 */
export async function recordAt(path: string, args: Args, key = 'index'): Promise<{ d: Drawing; i: number; total: number; notes: string[]; windowNotes: string[] }> {
  const i = indexArg(args, key);
  const { drawings, unread, total, empty, notes } = await readDrawings(path, await pagedInput(path), { offset: i, limit: 1 });
  const d = drawings[0];
  // (with what the reader noted: what was left out of the drawing, and a Word or PowerPoint reader's notes)
  const left = unreadNote(path, { count: 0, which: [], ...(unread.partial ? { partial: unread.partial } : {}) });
  // (for the open window: each thing left out a short sentence of its own, without the file's path,
  // which a window note's 300 characters would otherwise be spent on; outside review of #1285)
  const windowNotes = [...(unread.partial ?? []).map((p) => `${p[0].toUpperCase()}${p.slice(1).replace(/\.$/, '')}.`), ...(notes ?? []).map((n) => (n.startsWith(`${path}: `) ? n.slice(path.length + 2) : n.replaceAll(path, basename(path))))];
  if (d) return { d, i, total, notes: [...(left ? [left] : []), ...(notes ?? [])], windowNotes };
  if (empty?.includes(i)) throw said`${path}: slide ${i + 1} (record ${i}) is empty.`;
  if (i < total) throw new Error(unreadNote(path, unread) || `${path}: record ${i} could not be read.`);
  throw new Error(total === 1 ? `${path} holds one drawing: leave "${key}" out, or give 0.` : total ? `${path} holds ${total} drawings: "${key}" goes from 0 to ${total - 1}.` : `${path} has nothing to show.`);
}

/** A note for an input of several drawings when no index was given: which one was used. */
export function recordNote(path: string, total: number, given: boolean, key = 'index'): string[] {
  return total > 1 && !given ? [`${path} holds ${total} drawings; record 0 of ${total} was used (give "${key}" for another)`] : [];
}

/**
 * A tool's arguments with each true-or-false one given as text ("true", "False") made one, as numbers
 * given as text are taken; anything else for one is refused, so that "overwrite": "yes" is not
 * taken as false without a word. One left empty is as if left out.
 */
export function withBooleans(args: Args, properties: Record<string, unknown>): Args {
  const out = { ...args };
  for (const [key, p] of Object.entries(properties)) {
    if ((p as { type?: unknown } | null)?.type !== 'boolean' || !Object.hasOwn(args, key) || typeof args[key] === 'boolean') continue;
    const v = args[key], t = typeof v === 'string' ? v.trim().toLowerCase() : v;
    if (t === undefined || t === null || t === '') delete out[key];
    else if (t === 'true' || t === 'false') out[key] = t === 'true';
    else throw new Error(`"${key}" must be true or false, not ${JSON.stringify(v)}.`);
  }
  return out;
}

export const str = (args: Args, key: string, required = true): string => {
  const v = args[key];
  if (typeof v === 'string' && v.trim()) return v;
  if (required) throw new Error(`"${key}" is needed.`);
  return '';
};

/** A format name as given (any case, a leading dot, and the other names of sdf, smi and mol), or null for one not written here. */
export function formatNamed(name: string): OutFormat | null {
  const f = name.trim().toLowerCase().replace(/^\./, '');
  const g = f === 'sd' ? 'sdf' : f === 'smiles' ? 'smi' : f === 'mdl' ? 'mol' : f;
  return isOutFormat(g) ? g : null;
}

/** The output format: the one asked for ("format"), or the one the output file's extension names. */
export function outFormat(args: Args, output: string): OutFormat {
  const f = str(args, 'format', false);
  if (f) {
    const g = formatNamed(f);
    if (!g) throw new Error(`"${f}" is not a format written here. Formats: ${OUT_FORMATS.map((o) => o.format).join(', ')}.`);
    return g;
  }
  if (!output) throw new Error('Give "format" when writing to "output_dir".');
  const byName = formatOfName(output);
  if (!byName) throw said`The format can't be told from ${output}; give "format".`;
  return byName;
}
