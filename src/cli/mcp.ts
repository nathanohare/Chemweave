// `chemweave mcp`: a Model Context Protocol server over standard input and output, so an AI
// assistant (Claude Desktop, Claude Code, or any MCP client) can read, convert and draw chemistry
// files with Chemweave's own readers and writers. Messages are JSON-RPC 2.0, one per line, as the
// MCP specification's stdio transport says (modelcontextprotocol.io, "Transports", 2025-06-18).
// Nothing is written to standard output except protocol messages; notes go to standard error.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { OUT_FORMATS, IN_EXTENSIONS, formatOfName, isOutFormat, readDrawings, writeDrawing, describe, captionTexts, drawingOfMany, structures, unreadNote, type OutFormat, type Drawing } from './ops';
import { writeNew, FileExists, extensionNote, convertFile } from './files';
import { picturePng, type PngOptions } from './png';
import { recordPicture } from '../render/picture';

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

/** A drawing as a PNG picture for the assistant to look at: white behind it, at most VIEW_SIDE pixels a side. */
async function view(d: Drawing): Promise<Content | null> {
  const p = recordPicture(d.doc, 4);
  if (!p) return null;
  const side = Math.max(p.box.x2 - p.box.x1, p.box.y2 - p.box.y1);
  // (150 dpi, or less so the longest side fits)
  const dpi = Math.max(10, Math.min(150, (VIEW_SIDE / side) * 72));
  const { png } = await picturePng(p, { dpi, background: 'white' });
  return { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' };
}

/** dpi and background for PNG files, from a tool's arguments. */
function pngArgs(args: Record<string, unknown>): PngOptions {
  const o: PngOptions = {};
  if (typeof args.dpi === 'number') {
    if (!(args.dpi >= 10 && args.dpi <= 2400)) throw new Error('"dpi" must be from 10 to 2400.');
    o.dpi = args.dpi;
  }
  if (typeof args.background === 'string' && args.background.trim()) o.background = args.background.trim();
  return o;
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

/** How many drawings read_drawing describes when not told (a big SD file would fill the assistant's context). */
const READ_LIMIT = 50;

const TOOLS: Tool[] = [
  {
    name: 'read_drawing',
    title: 'Read a chemistry file',
    description: `Read a drawing or structure file (${IN_EXTENSIONS.join(', ')}) and report what is in it: for each drawing (each record of an SD or SMILES file), the objects it holds, its text, and each structure's SMILES, formula, molecular weight, exact mass, charge, InChI and InChIKey. Records that can't be read are listed.`,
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
      const { drawings, unread } = await readDrawings(path, new Uint8Array(await readFile(path)));
      const limit = typeof args.limit === 'number' && args.limit >= 1 ? Math.floor(args.limit) : READ_LIMIT;
      const offset = typeof args.offset === 'number' && args.offset >= 0 ? Math.floor(args.offset) : 0;
      const shown = [];
      for (const d of drawings.slice(offset, offset + limit)) shown.push({ ...(await describe(d)), text: captionTexts(d.doc) });
      return JSON.stringify({
        drawings: shown,
        total: drawings.length,
        ...(offset + limit < drawings.length ? { more: `${drawings.length - offset - limit} more; ask again with "offset": ${offset + limit}` } : {}),
        ...(unread.count ? { unread: unreadNote(path, unread) } : {}),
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
      const r = await convertFile(input, { format, ...(outArg ? { output: resolve(outArg) } : { outDir: resolve(dirArg) }), overwrite: args.overwrite === true, used: new Map(), png: pngArgs(args) });
      const lines = [...r.wrote.map((w) => `Wrote ${w} (${format}).`), ...r.notes.map((n) => `Note: ${n}`), ...r.problems.map((p) => p.replace(/\(ask to overwrite to replace it\)/, '(pass "overwrite": true to replace it)'))];
      if (!r.wrote.length) throw new Error(lines.join('\n') || 'Nothing was written.');
      return lines.join('\n');
    },
  },
  {
    name: 'draw_structures',
    title: 'Draw structures from SMILES or names',
    description: `Draw one or more structures, given as SMILES or chemical names (names are read by OPSIN), laid out as Chemweave lays out pasted SMILES, side by side in one drawing, and save it. Formats: ${FORMAT_LIST}.`,
    inputSchema: {
      type: 'object',
      properties: {
        structures: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'SMILES strings or chemical names.' },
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
      const written = await writeDrawing(d, format, pngArgs(args));
      try {
        await writeNew(output, written.data, { overwrite: args.overwrite === true, inputs: [] });
      } catch (e) {
        throw e instanceof FileExists ? new Error(`${output} already exists. Pass "overwrite": true to replace it.`) : e;
      }
      const text = [`Wrote ${output} (${format}) with ${list.length} structure${list.length === 1 ? '' : 's'}.`, ...d.warnings.map((w) => `Name reader: ${w}`), ...[...written.notes, ...extensionNote(output, format)].map((n) => `Note: ${n}`)].join('\n');
      const picture = args.preview === false ? null : await view(d);
      return picture ? [{ type: 'text', text }, picture] : text;
    },
  },
  {
    name: 'structure_info',
    title: 'Describe a structure',
    description: 'For a SMILES string or a chemical name: the SMILES as Chemweave writes it, formula, molecular weight, exact mass, charge, InChI and InChIKey. Nothing is saved.',
    inputSchema: {
      type: 'object',
      properties: {
        structure: { type: 'string', description: 'A SMILES string or a chemical name.' },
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
      const path = resolve(str(args, 'path'));
      const { drawings } = await readDrawings(path, new Uint8Array(await readFile(path)));
      const i = typeof args.index === 'number' ? Math.floor(args.index) : 0;
      const d = drawings[i];
      if (!d) throw new Error(drawings.length ? `${path} has ${drawings.length} drawings; "index" goes from 0 to ${drawings.length - 1}.` : `${path} has nothing to show.`);
      const picture = await view(d);
      if (!picture) throw new Error(`${d.name}: the drawing is empty.`);
      return [{ type: 'text', text: `${d.name}${drawings.length > 1 ? ` (${i + 1} of ${drawings.length})` : ''}` }, picture];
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
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'chemweave', title: 'Chemweave', version },
        instructions: 'Chemweave reads, converts and draws chemistry files (ChemDraw CDXML and CDX, molfiles, SD, SMILES, RXN, Marvin, CML, Ketcher) and saves pictures (SVG, PNG, EMF, PDF); view_drawing and draw_structures show a picture so you can check the result. Paths are files on this computer; existing files are only replaced when "overwrite" is true, and a file being read is never replaced.',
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
