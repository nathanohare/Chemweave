// `chemweave mcp`: a Model Context Protocol server over standard input and output, so an AI
// assistant (Claude Desktop, Claude Code, or any MCP client) can read, convert and draw chemistry
// files with Chemweave's own readers and writers. Messages are JSON-RPC 2.0, one per line, as the
// MCP specification's stdio transport says (modelcontextprotocol.io, "Transports", 2025-06-18).
// Nothing is written to standard output except protocol messages; notes go to standard error.

import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { OUT_FORMATS, IN_EXTENSIONS, NAME_NOTE, formatOfName, isOutFormat, readDrawings, writeDrawing, describe, captionTexts, drawingOfMany, structures, unreadNote, type OutFormat, type Drawing } from './ops';
import { writeNew, FileExists, extensionNote, convertFile } from './files';
import { picturePng, checkColor, type PngOptions } from './png';
import { cliMeasure } from './png-fonts';
import { recordPicture, type Picture } from '../render/picture';
import { callApp } from './live';
import { FIGURE_TOOLS, FIGURE_INSTRUCTIONS } from './figure-tools';

/** The protocol versions this server speaks, newest first. */
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The tool's answer: text, or MCP content (text and pictures). */
  run(args: Record<string, unknown>): Promise<string | Content[]>;
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** The longest side, in pixels, of a picture shown to the assistant (bigger ones cost it more and help it little). */
const VIEW_SIDE = 1200;

/** Below this many dpi, a picture's small text may not be readable. */
const READABLE_DPI = 40;

/** How light a CSS color is, from 0 (black) to 1 (white); null for one this doesn't read (taken as dark). */
function lightness(color: string): number | null {
  const c = color.trim().toLowerCase();
  if (c === 'white') return 1;
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
    return [0, 2, 4].reduce((t, i) => t + parseInt(h.slice(i, i + 2), 16), 0) / (3 * 255);
  }
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
  return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / (3 * 255) : null;
}

/**
 * What a picture for the assistant is put on: white, unless everything drawn is nearly white (a
 * drawing made for a dark slide), which white would hide.
 */
function previewBackground(p: Picture): string {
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
async function view(d: Drawing, strict = false): Promise<Content[]> {
  try {
    const p = recordPicture(d.doc, 4, undefined, cliMeasure);
    if (!p) return [];
    const side = Math.max(p.box.x2 - p.box.x1, p.box.y2 - p.box.y1, 1);
    // (150 dpi, or less so the longest side fits)
    const { png, dpi, notes } = await picturePng(p, { dpi: Math.min(150, (VIEW_SIDE / side) * 72), background: previewBackground(p) });
    const small = dpi < READABLE_DPI ? [`The drawing is large, so this picture is only ${dpi} dpi and small text may not be readable; convert_file to PNG at a higher dpi shows it in detail.`] : [];
    return [
      { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' },
      ...[...small, ...notes.map((n) => `Picture: ${n}.`)].map((text) => ({ type: 'text' as const, text })),
    ];
  } catch (e) {
    if (strict) throw new Error(`No picture could be made: ${(e as Error).message}`);
    return [{ type: 'text', text: `No picture: ${(e as Error).message}` }];
  }
}

/** dpi and background for PNG files, from a tool's arguments (a number given as text is taken too). */
async function pngArgs(args: Record<string, unknown>): Promise<PngOptions> {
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
function fileError(path: string, e: unknown): Error {
  const code = (e as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return new Error(`${path} is not there.`);
  if (code === 'EISDIR') return new Error(`${path} is a folder; give a file.`);
  return e as Error;
}

/** A file given to a tool, read, with a plain message when it isn't there. */
async function readInput(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (e) {
    throw fileError(path, e);
  }
}

/** Says (as readInput does) when a file a tool will read isn't there, without reading it. */
async function needFile(path: string): Promise<void> {
  try {
    if ((await stat(path)).isDirectory()) throw Object.assign(new Error('folder'), { code: 'EISDIR' });
  } catch (e) {
    throw fileError(path, e);
  }
}

/** The "index" of a tool: a whole number from 0 (given as text too), or 0 when left out. */
function indexArg(args: Record<string, unknown>): number {
  const v = args.index;
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) throw new Error(`"index" must be a whole number from 0, not ${JSON.stringify(v)}.`);
  return n;
}

/** One record of a file by its "index", or why there is none (the index is past the end, or its record could not be read). */
async function recordAt(path: string, args: Record<string, unknown>): Promise<{ d: Drawing; i: number; total: number }> {
  const i = indexArg(args);
  const { drawings, unread, total } = await readDrawings(path, await readInput(path), { offset: i, limit: 1 });
  const d = drawings[0];
  if (d) return { d, i, total };
  if (i < total) throw new Error(unreadNote(path, unread) || `${path}: record ${i} could not be read.`);
  throw new Error(total === 1 ? `${path} holds one drawing: leave "index" out, or give 0.` : total ? `${path} holds ${total} drawings: "index" goes from 0 to ${total - 1}.` : `${path} has nothing to show.`);
}

const PNG_PROPS = {
  dpi: { type: 'number', minimum: 10, maximum: 2400, description: 'PNG only: dots per inch (default 300).' },
  background: { type: 'string', description: 'PNG only: a CSS color behind the drawing, such as "white" (default transparent).' },
};

const FORMAT_LIST = OUT_FORMATS.map((f) => `${f.format} (${f.about})`).join('; ');

const str = (args: Record<string, unknown>, key: string, required = true): string => {
  const v = args[key];
  if (typeof v === 'string' && v.trim()) return v;
  if (required) throw new Error(`"${key}" is needed.`);
  return '';
};

const kindOf = (args: Record<string, unknown>) => (args.kind === 'smiles' || args.kind === 'name' ? args.kind : undefined);

/** The output format: the one asked for, or the one the output file's extension names. */
function outFormat(args: Record<string, unknown>, output: string): OutFormat {
  const f = str(args, 'format', false).toLowerCase();
  if (f) { if (!isOutFormat(f)) throw new Error(`"${f}" is not a format written here. Formats: ${OUT_FORMATS.map((o) => o.format).join(', ')}.`); return f; }
  if (!output) throw new Error('Give "format" when writing to "output_dir".');
  const byName = formatOfName(output);
  if (!byName) throw new Error(`The format can't be told from ${output}; give "format".`);
  return byName;
}

/** The assistant using this server, as its client names itself, shown in Chemweave's window when it asks to connect. */
let client = '';

/** Names for clients that give only a short id. */
const CLIENT_NAMES: Record<string, string> = { 'claude-ai': 'Claude Desktop', 'claude-code': 'Claude Code' };

/** The client's name from an initialize request's clientInfo. */
export function clientName(info: unknown): string {
  if (!isObject(info)) return '';
  const name = typeof info.name === 'string' ? info.name.trim() : '';
  const title = typeof info.title === 'string' ? info.title.trim() : '';
  return title || CLIENT_NAMES[name] || name;
}

/** One request to the open Chemweave window (src/cli/live.ts), saying which assistant sends it. */
const app = (call: Record<string, unknown>) => callApp({ client: client || 'An AI assistant', ...call });

/** A write tool's "tab", passed on when given (the app refuses it unless it is the SI Project in front). */
const tabArg = (args: Record<string, unknown>): Record<string, unknown> => (typeof args.tab === 'string' || typeof args.tab === 'number' ? { tab: args.tab } : {});

const TAB_PROP = { tab: { type: ['string', 'integer'], description: 'A tab\'s name, or its number from app_list_tabs; leave out for the tab in front.' } };

/** A drawing as CDXML text, to send to the open window. */
async function cdxmlOf(d: Drawing): Promise<string> {
  const w = await writeDrawing(d, 'cdxml');
  return typeof w.data === 'string' ? w.data : new TextDecoder().decode(w.data);
}

const LIVE_NOTE = 'Needs the Chemweave desktop app open with Edit ▸ Settings ▸ Live Link on; the person is asked the first time. If the result says it is waiting for approval, nothing was done: pass that on to the person (they allow you in the Chemweave window), and try again once they say so.';

/** How many drawings read_drawing describes when not told (a big SD file would fill the assistant's context). */
const READ_LIMIT = 50;

const TOOLS: Tool[] = [
  {
    name: 'read_drawing',
    title: 'Read a chemistry file',
    description: `Read a drawing or structure file (${IN_EXTENSIONS.join(', ')}) and report what is in it: for each drawing (each record of an SD or SMILES file), the objects it holds, its text, and each structure's SMILES, formula, molecular weight, exact mass, charge, InChI and InChIKey. Records that can't be read are listed (those on the page asked for). Each drawing's index is its place in the file, counting from 0; view_drawing and app_add_file take it.`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The file to read (absolute, or relative to the folder the server started in).' },
        limit: { type: 'integer', minimum: 1, description: `The most drawings to describe (default ${READ_LIMIT}); the rest are counted.` },
        offset: { type: 'integer', minimum: 0, description: 'Drawings to skip first (default 0), to page through a big file.' },
      },
      required: ['path'],
    },
    async run(args) {
      const path = resolve(str(args, 'path'));
      const limit = typeof args.limit === 'number' && args.limit >= 1 ? Math.floor(args.limit) : READ_LIMIT;
      const offset = typeof args.offset === 'number' && args.offset >= 0 ? Math.floor(args.offset) : 0;
      // (only this page is read and described; "index" is each record's place in the whole file, so it doesn't change when one before it can't be read)
      const { drawings, unread, total } = await readDrawings(path, await readInput(path), { offset, limit });
      const shown = [];
      for (const d of drawings) shown.push({ index: d.index, ...(await describe(d)), text: captionTexts(d.doc) });
      const note = unreadNote(path, unread);
      return JSON.stringify({
        drawings: shown,
        total,
        ...(offset + limit < total ? { more: `${total - offset - limit} more; ask again with "offset": ${offset + limit}` } : {}),
        ...(note ? { unread: note } : {}),
      }, null, 1);
    },
  },
  {
    name: 'convert_file',
    title: 'Convert a chemistry file',
    description: `Convert a drawing or structure file to another format, with Chemweave's own readers and writers. Formats: ${FORMAT_LIST}. Give "output" for one file (an SD or SMILES file with several structures only into sdf or smi), or "output_dir" and "format" to write one file per structure (named after each record).`,
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The file to read.' },
        output: { type: 'string', description: 'The file to write; its extension gives the format unless "format" is given.' },
        output_dir: { type: 'string', description: 'Instead of "output": the folder to write into, one file per structure for formats that hold one drawing (needs "format").' },
        format: { type: 'string', enum: OUT_FORMATS.map((f) => f.format) },
        overwrite: { type: 'boolean', description: 'Replace output files that exist (default false). The input file is never replaced.' },
        ...PNG_PROPS,
      },
      required: ['input'],
    },
    async run(args) {
      const input = resolve(str(args, 'input'));
      const outArg = str(args, 'output', false), dirArg = str(args, 'output_dir', false);
      if (!outArg === !dirArg) throw new Error('Give either "output" or "output_dir".');
      const format = outFormat(args, outArg);
      await needFile(input);
      const r = await convertFile(input, { format, ...(outArg ? { output: resolve(outArg) } : { outDir: resolve(dirArg) }), overwrite: args.overwrite === true, used: new Map(), png: await pngArgs(args) });
      const lines = [...r.wrote.map((w) => `Wrote ${w} (${format}).`), ...r.notes.map((n) => `Note: ${n}`), ...r.problems.map((p) => p.replace(/\(ask to overwrite to replace it\)/, '(pass "overwrite": true to replace it)'))];
      if (!r.wrote.length) throw new Error(lines.join('\n') || 'Nothing was written.');
      return lines.join('\n');
    },
  },
  {
    name: 'draw_structures',
    title: 'Draw structures from SMILES or names',
    description: `Draw one or more structures, given as SMILES or systematic (IUPAC) chemical names (names are read by OPSIN, which often does not know common, drug and natural-product names such as strychnine: give a SMILES for those), laid out as Chemweave lays out pasted SMILES, side by side in one drawing, and save it. Formats: ${FORMAT_LIST}.`,
    inputSchema: {
      type: 'object',
      properties: {
        structures: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'SMILES strings or systematic (IUPAC) names; give a SMILES for a common, drug or natural-product name.' },
        kind: { type: 'string', enum: ['auto', 'smiles', 'name'], description: 'How to read them: "auto" (default) tries SMILES, then a name.' },
        output: { type: 'string', description: 'The file to write; its extension gives the format unless "format" is given.' },
        format: { type: 'string', enum: OUT_FORMATS.map((f) => f.format) },
        overwrite: { type: 'boolean', description: 'Replace the output file if it exists (default false).' },
        preview: { type: 'boolean', description: 'Also show a picture of the drawing in the answer, to check it (default true).' },
        ...PNG_PROPS,
      },
      required: ['structures', 'output'],
    },
    async run(args) {
      const list = Array.isArray(args.structures) ? args.structures.filter((s): s is string => typeof s === 'string' && !!s.trim()) : [];
      if (!list.length) throw new Error('"structures" needs at least one SMILES or name.');
      const output = resolve(str(args, 'output'));
      const format = outFormat(args, output);
      const d = await drawingOfMany(list.map((text) => ({ text, kind: kindOf(args) })), 'structures');
      const written = await writeDrawing(d, format, await pngArgs(args));
      try {
        await writeNew(output, written.data, { overwrite: args.overwrite === true, inputs: [] });
      } catch (e) {
        throw e instanceof FileExists ? new Error(`${output} already exists. Pass "overwrite": true to replace it.`) : e;
      }
      const text = [`Wrote ${output} (${format}) with ${list.length} structure${list.length === 1 ? '' : 's'}.`, ...d.warnings.map((w) => `Name reader: ${w}`), ...[...written.notes, ...extensionNote(output, format)].map((n) => `Note: ${n}`)].join('\n');
      const picture = args.preview === false ? [] : await view(d);
      return picture.length ? [{ type: 'text', text }, ...picture] : text;
    },
  },
  {
    name: 'structure_info',
    title: 'Describe a structure',
    description: 'For a SMILES string or a systematic (IUPAC) chemical name (OPSIN reads names; it often does not know common, drug and natural-product names such as strychnine: give a SMILES for those): the SMILES as Chemweave writes it, formula, molecular weight, exact mass, charge, InChI and InChIKey. Nothing is saved.',
    inputSchema: {
      type: 'object',
      properties: {
        structure: { type: 'string', description: 'A SMILES string or a systematic (IUPAC) name; give a SMILES for a common, drug or natural-product name.' },
        kind: { type: 'string', enum: ['auto', 'smiles', 'name'] },
      },
      required: ['structure'],
    },
    async run(args) {
      const d = await drawingOfMany([{ text: str(args, 'structure'), kind: kindOf(args) }]);
      return JSON.stringify({ warnings: d.warnings, structures: await structures(d) }, null, 1);
    },
  },
  {
    name: 'view_drawing',
    title: 'Look at a drawing',
    description: `Show a picture of a drawing or structure file (${IN_EXTENSIONS.join(', ')}), to check how it looks: the layout, labels, arrows and text. For an SD or SMILES file, the record given by "index".`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The file to look at.' },
        index: { type: 'integer', minimum: 0, description: 'For a file of several structures: which one, counting from 0 (default 0).' },
      },
      required: ['path'],
    },
    async run(args) {
      const { d, i, total } = await recordAt(resolve(str(args, 'path')), args);
      const picture = await view(d, true);
      if (!picture.length) throw new Error(`${d.name}: the drawing is empty.`);
      return [{ type: 'text', text: `${d.name}${total > 1 ? ` (${i + 1} of ${total})` : ''}` }, ...picture];
    },
  },
  {
    name: 'app_list_tabs',
    title: 'List the tabs open in Chemweave',
    description: `The tabs open in the Chemweave window: each one's number, name, kind (Canvas, Presentation, Spreadsheet, Document, Design, SI Project), whether it is in front, has unsaved changes, and can be read ("readWith": app_read_drawing, or app_read_si for an SI Project). ${LIVE_NOTE}`,
    inputSchema: { type: 'object', properties: {} },
    async run() {
      return JSON.stringify((await app({ op: 'tabs' })).tabs ?? [], null, 1);
    },
  },
  {
    name: 'app_read_drawing',
    title: 'Read the drawing open in Chemweave',
    description: `Read the drawing in an open Chemweave tab (the one in front unless "tab" is given): its objects, text and each structure's SMILES, formula, masses, InChI and InChIKey, the structures selected there (front tab only), and a picture of it. Any Canvas tab can be read; a Presentation or Design tab only while in front (its slide or page showing). ${LIVE_NOTE}`,
    inputSchema: { type: 'object', properties: { ...TAB_PROP, picture: { type: 'boolean', description: 'Show a picture of the drawing too (default true).' } } },
    async run(args) {
      const tab = typeof args.tab === 'string' || typeof args.tab === 'number' ? args.tab : undefined;
      const got = await app({ op: 'read', ...(tab !== undefined ? { tab } : {}) });
      if (typeof got.cdxml !== 'string') throw new Error('Chemweave sent no drawing.');
      const name = typeof got.name === 'string' ? got.name : 'drawing';
      const { drawings } = await readDrawings(`${name.replace(/\.[^.]*$/, '') || 'drawing'}.cdxml`, new TextEncoder().encode(got.cdxml));
      const d = drawings[0];
      if (!d) throw new Error(`"${name}" couldn't be read.`);
      const text = JSON.stringify({ tab: name, kind: got.kind, front: got.front, selected: got.selected ?? [], ...(await describe(d)), text: captionTexts(d.doc) }, null, 1);
      const picture = args.picture === false ? [] : await view(d);
      return picture.length ? [{ type: 'text', text }, ...picture] : text;
    },
  },
  {
    name: 'app_add_structures',
    title: 'Draw structures in the open Chemweave tab',
    description: `Draw structures, given as SMILES or systematic (IUPAC) chemical names (give a SMILES for a common, drug or natural-product name, which names often do not cover), in the tab in front in Chemweave (a Canvas, slide or Design page), side by side as a paste would be, or in place of the structures selected there ("replace"). It is one Undo step for the person, and the new structures are selected. ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        structures: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'SMILES strings or systematic (IUPAC) names; give a SMILES for a common, drug or natural-product name.' },
        kind: { type: 'string', enum: ['auto', 'smiles', 'name'], description: 'How to read them: "auto" (default) tries SMILES, then a name.' },
        replace: { type: 'boolean', description: 'In place of the selected structures: each structure with a selected atom is removed whole (default false: added beside what is there).' },
      },
      required: ['structures'],
    },
    async run(args) {
      const list = Array.isArray(args.structures) ? args.structures.filter((s): s is string => typeof s === 'string' && !!s.trim()) : [];
      if (!list.length) throw new Error('"structures" needs at least one SMILES or name.');
      const d = await drawingOfMany(list.map((text) => ({ text, kind: kindOf(args) })), 'structures');
      const got = await app({ op: 'insert', cdxml: await cdxmlOf(d), replace: args.replace === true });
      return [String(got.done ?? 'Done.'), ...d.warnings.map((w) => `Name reader: ${w}`)].join('\n');
    },
  },
  {
    name: 'app_add_file',
    title: 'Add a file\'s drawing to the open Chemweave tab',
    description: `Add the drawing from a file (${IN_EXTENSIONS.join(', ')}), such as a scheme made with draw_structures or convert_file, to the tab in front in Chemweave, or in place of the structures selected there ("replace"). One Undo step for the person. ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The file (a full path).' },
        index: { type: 'integer', minimum: 0, description: 'For a file of several structures: which one, counting from 0 (default 0).' },
        replace: { type: 'boolean', description: 'In place of the selected structures: each structure with a selected atom is removed whole (default false).' },
      },
      required: ['path'],
    },
    async run(args) {
      const { d } = await recordAt(resolve(str(args, 'path')), args);
      const got = await app({ op: 'insert', cdxml: await cdxmlOf(d), replace: args.replace === true });
      return String(got.done ?? 'Done.');
    },
  },
  {
    name: 'app_add_text',
    title: 'Add text to the open Chemweave tab',
    description: `Add text to the tab in front in Chemweave: a text box on a Canvas, slide or Design page, or after the selection in a Document. One Undo step for the person. ${LIVE_NOTE}`,
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'The text.' } }, required: ['text'] },
    async run(args) {
      return String((await app({ op: 'text', text: str(args, 'text') })).done ?? 'Done.');
    },
  },
  {
    name: 'app_read_si',
    title: 'Read the SI Project open in Chemweave',
    description: `Read an SI Project open in Chemweave (the one in front, or the only one open, unless "tab" is given), as its files keep it (the format in https://raw.githubusercontent.com/nathanohare/Chemweave/main/docs/guide/si-import-for-ai.md): its sections; its general procedures with their text; each compound's internal id, printed ID, name and fields (key, label, kind, value, whether required and filled, and its open flag); and the warnings the Warnings page lists. Give "compound" or "section" to read only one, or "brief" for the lists without the fields. While the project is open in Chemweave with Live Link on, read and change it with the app_ SI tools, never by editing its files. ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        ...TAB_PROP,
        compound: { type: ['string', 'integer'], description: 'Only this compound: its printed ID ("3a") or internal id ("c-5e6f7a8b").' },
        section: { type: ['string', 'integer'], description: 'Only this section (its id or name) and its compounds.' },
        brief: { type: 'boolean', description: 'Only the sections, general procedures, compounds (by ID, name and how complete) and warnings, without each field (default false).' },
      },
    },
    async run(args) {
      const tab = typeof args.tab === 'string' || typeof args.tab === 'number' ? args.tab : undefined;
      const named = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
      const compound = named(args.compound), section = named(args.section);
      const got = await app({ op: 'si-read', ...(tab !== undefined ? { tab } : {}), ...(compound !== undefined ? { compound } : {}), ...(section !== undefined ? { section } : {}), brief: args.brief === true });
      return JSON.stringify(got, null, 1);
    },
  },
  {
    name: 'app_set_si_field',
    title: 'Set a field of a compound in the open SI Project',
    description: `Set one field of one compound in the SI Project in front in Chemweave, as one Undo step for the person. "value" is in the form compound.json keeps it (see app_read_si and the guide's Fields table): a parts field ("yield", "hrms", "mp"…) an object of its parts, each as text with the digits as printed ({"percent": "92", "mass": "28.4", "mass_unit": "mg"}; only the parts given change), or the text alone for a one-part field ("name", "physical_state"); a text field ("procedure", "notes", "si_text", a long-text custom field) its text in the project's markup ("procedure" may also be {"text", "gp", "values"}, "gp" a general procedure's name or id, or {"id", "name"} as app_read_si gives it); "hrms" may also set "species" and "formula" (its "reports" are files); "references" {"text", "refs"}; "nmr" a list of {"nucleus", "text"} (app_add_si_nmr adds reports instead); "structure" a V2000 molfile, a SMILES or a systematic name (a SMILES for a common, drug or natural-product name). Files (spectra, additional files, stored files) can't be set. Text already in the field is never replaced unless "replace" is true: pass it only when the chemist agreed. An empty field, or a part still at its default, is filled without it. The value is checked as the page checks it (choices such as units, numbers, adducts, nuclei, mentions and citations that name something in the project; no [MISSING] markers in boxes: leave the box empty and use app_flag_si_field), spaces around a box's value are dropped, and a value with problems saves nothing and says why. Only the SI Project in front is changed, and not while the person is typing in it (try again in a moment). ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        tab: { type: ['string', 'integer'], description: 'The SI Project\'s tab (name, or number from app_list_tabs), to make sure it is the one in front; leave out for the tab in front.' },
        compound: { type: 'string', description: 'The compound: its printed ID ("3a") or internal id ("c-5e6f7a8b").' },
        field: { type: 'string', description: 'The field\'s key, such as "yield", "hrms", "physical_state" or "procedure". A field Chemweave has that the page lacks is added to it.' },
        value: { type: ['string', 'object', 'array'], description: 'The value, in the form compound.json keeps it (strings, never numbers): an object for a field of several parts, not its JSON text.' },
        replace: { type: 'boolean', description: 'Replace text already in the field (default false). Only when the chemist agreed.' },
      },
      required: ['compound', 'field', 'value'],
    },
    async run(args) {
      let value = args.value;
      let drawn = '';
      // (a structure given as SMILES or a name: drawn here, as draw_structures draws it, and sent as a molfile)
      if (args.field === 'structure' && typeof value === 'string' && value.trim() && !/V[23]000/.test(value)) {
        const d = await drawingOfMany([{ text: value.trim() }], 'structure');
        if (d.warnings.length) throw new Error(`The structure couldn't be read: ${d.warnings.join(' ')}`);
        const w = await writeDrawing(d, 'mol');
        value = typeof w.data === 'string' ? w.data : new TextDecoder().decode(w.data);
        drawn = 'Its layout was made here from the SMILES or name, not drawn by the chemist: flag the structure [CHECK] unless they gave it so.';
      }
      const got = await app({ op: 'si-set-field', ...tabArg(args), compound: args.compound, field: args.field, value, replace: args.replace === true });
      return [String(got.done ?? 'Done.'), drawn].filter(Boolean).join('\n');
    },
  },
  {
    name: 'app_add_si_nmr',
    title: 'Add NMR peak reports to the open SI Project',
    description: `Add NMR peak reports to compounds in the SI Project in front in Chemweave, as one Undo step for the person: to one compound ("compound" with "nucleus" and "text", or "reports"), or to many at once ("reports", each with its own "compound"). Each report's text is copied as it is, starting "1H NMR (400 MHz, CDCl3) δ …" (Chemweave formats it); "nucleus" is 1H, 13C, 19F, 31P, 11B, 15N, 29Si, 2H, 77Se, 119Sn or 195Pt (read from the text when left out). An empty report of that nucleus is filled first; otherwise a new report is added, and a report with text is only replaced with "replace": true, when the chemist agreed. Every report is checked first: one with a problem saves none. ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        tab: { type: ['string', 'integer'], description: 'The SI Project\'s tab (name, or number from app_list_tabs), to make sure it is the one in front; leave out for the tab in front.' },
        compound: { type: 'string', description: 'The compound (printed ID or internal id), for one report or for every report in "reports" that names none.' },
        nucleus: { type: 'string', description: 'For one report: its nucleus, such as "1H" or "13C".' },
        text: { type: 'string', description: 'For one report: its text.' },
        reports: {
          type: 'array', minItems: 1, description: 'Several reports: each {"compound", "nucleus", "text"} ("compound" may be left out when given above).',
          items: { type: 'object', properties: { compound: { type: 'string' }, nucleus: { type: 'string' }, text: { type: 'string' } }, required: ['text'] },
        },
        replace: { type: 'boolean', description: 'Replace a report of that nucleus that has text, instead of adding another (default false). Only when the chemist agreed.' },
      },
    },
    async run(args) {
      const { compound, nucleus, text, reports } = args;
      const got = await app({ op: 'si-add-nmr', ...tabArg(args), compound, nucleus, text, reports, replace: args.replace === true });
      return String(got.done ?? 'Done.');
    },
  },
  {
    name: 'app_flag_si_field',
    title: 'Flag a field in the open SI Project, or resolve its flag',
    description: `Flag one field of a compound in the SI Project in front in Chemweave for the chemist to check, as compound.json keeps flags ({"comment", "by", "at"}: "by" is this assistant's name, "at" now), so it is counted on the Dashboard and becomes a Word comment; or resolve its flag ("resolve": true). One flag per field holds every item: a field flagged already keeps its comment unless "replace" is true, so give a comment that keeps what still applies. A flag someone else raised is resolved only with "replace": true, when the chemist agreed; resolving keeps who resolved it. Use a marker in the comment ("[MISSING: yield] not in the draft", "[CONFLICT: 57% (table) vs 68% (notebook)]", "[CHECK: …]"). One Undo step for the person. ${LIVE_NOTE}`,
    inputSchema: {
      type: 'object',
      properties: {
        tab: { type: ['string', 'integer'], description: 'The SI Project\'s tab (name, or number from app_list_tabs), to make sure it is the one in front; leave out for the tab in front.' },
        compound: { type: 'string', description: 'The compound: its printed ID ("3a") or internal id ("c-5e6f7a8b").' },
        field: { type: 'string', description: 'The key of a field on its page, such as "yield".' },
        comment: { type: 'string', description: 'The flag\'s comment.' },
        resolve: { type: 'boolean', description: 'Resolve the field\'s open flag instead (default false).' },
        replace: { type: 'boolean', description: 'Replace the comment of a flag already there (default false).' },
      },
      required: ['compound', 'field'],
    },
    async run(args) {
      const got = await app({ op: 'si-flag', ...tabArg(args), compound: args.compound, field: args.field, comment: args.comment, resolve: args.resolve === true, replace: args.replace === true });
      return String(got.done ?? 'Done.');
    },
  },
  {
    name: 'list_formats',
    title: 'List the file formats',
    description: 'The file types Chemweave reads and writes here.',
    inputSchema: { type: 'object', properties: {} },
    async run() {
      return JSON.stringify({ reads: IN_EXTENSIONS, writes: OUT_FORMATS }, null, 1);
    },
  },
  // (figures, stereo, Office files, round-trip comparison and the samplers: figure-tools.ts)
  ...FIGURE_TOOLS,
];

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
interface RpcMessage { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The answer to one JSON-RPC message, or null for a notification or a response (which get none). */
export async function answer(raw: unknown, version: string): Promise<Json | null> {
  if (!isObject(raw)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  const msg = raw as RpcMessage;
  // (a client's answer to a request of ours: this server sends none, so there is nothing to do)
  if (msg.method === undefined && ('result' in msg || 'error' in msg)) return null;
  const validId = typeof msg.id === 'string' || typeof msg.id === 'number';
  const isRequest = validId;
  const reply = (result: unknown) => (isRequest ? ({ jsonrpc: '2.0', id: msg.id!, result } as Json) : null);
  const fail = (code: number, message: string) => (isRequest ? ({ jsonrpc: '2.0', id: msg.id!, error: { code, message } } as Json) : null);
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return isRequest ? fail(-32600, 'Invalid request') : { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
      client = clientName(msg.params?.clientInfo);
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'chemweave', title: 'Chemweave', version },
        instructions: `Chemweave reads, converts and draws chemistry files (ChemDraw CDXML and CDX, molfiles, SD, SMILES, RXN, Marvin, CML, Ketcher) and saves pictures (SVG, PNG, EMF, PDF); view_drawing and draw_structures show a picture so you can check the result. Paths are files on this computer: give full paths, since a relative one is taken from the folder the server was started in (in Claude Desktop, not one the user chose). Existing files are only replaced when "overwrite" is true, and a file being read is never replaced. The app_ tools work with the Chemweave window the person has open (when its live link is on): read the drawings in its tabs, and add structures, drawings and text to the tab in front; read an open SI Project, and fill in fields, NMR reports and flags of the one in front (while it is open, use these rather than editing its files); each change is one Undo step. ${NAME_NOTE} ${FIGURE_INSTRUCTIONS}`,
      });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case 'tools/call': {
      const name = msg.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(-32602, `Unknown tool: ${String(name)}`);
      const args = (isObject(msg.params?.arguments) ? msg.params!.arguments : {}) as Record<string, unknown>;
      try {
        const out = await tool.run(args);
        return reply({ content: typeof out === 'string' ? [{ type: 'text', text: out }] : out });
      } catch (e) {
        // (a tool's own failure is its result, so the assistant can read why and try again)
        return reply({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

/**
 * The answer to one line: a message, or a batch (an array of them, which the 2025-03-26 version
 * allows; answered with an array of the answers, or nothing when all were notifications). Never
 * throws: anything unexpected becomes an error answer.
 */
export async function answerLine(line: string, version: string): Promise<Json | null> {
  let parsed: unknown;
  try { parsed = JSON.parse(line); } catch { return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
  const one = async (m: unknown): Promise<Json | null> => {
    try {
      return await answer(m, version);
    } catch (e) {
      const id = isObject(m) && (typeof m.id === 'string' || typeof m.id === 'number') ? m.id : null;
      return { jsonrpc: '2.0', id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } };
    }
  };
  if (!Array.isArray(parsed)) return one(parsed);
  if (!parsed.length) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  const all: Json[] = [];
  for (const m of parsed) { const a = await one(m); if (a) all.push(a); }
  return all.length ? all : null;
}

/** Serve MCP on standard input and output until input ends. */
export async function serve(version: string): Promise<void> {
  // (standard output carries only protocol messages: anything a library logs goes to standard error)
  console.log = console.info = console.debug = (...a: unknown[]) => console.error(...a);
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  // (answered one at a time, in order: the engines are not made for two requests at once)
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      const out = await answerLine(line, version);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    }).catch((e) => { console.error(e); });
  });
  await new Promise<void>((done) => rl.on('close', () => { void queue.then(done); }));
}
