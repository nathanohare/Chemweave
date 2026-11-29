// `chemweave mcp`: a Model Context Protocol server over standard input and output, so an AI
// assistant (Claude Desktop, Claude Code, or any MCP client) can read, convert and draw chemistry
// files with Chemweave's own readers and writers. Messages are JSON-RPC 2.0, one per line, as the
// MCP specification's stdio transport says (modelcontextprotocol.io, "Transports", 2025-06-18).
// Nothing is written to standard output except protocol messages; notes go to standard error.

import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { OUT_FORMATS, IN_EXTENSIONS, formatOfName, isOutFormat, readDrawings, writeDrawing, describe, captionTexts, drawingOfMany, readStructureText, structures, smilesLines, type OutFormat, type Drawing } from './ops';
import { Doc } from '../model';
import { addMolfile } from '../io/chem-formats';

/** The protocol versions this server speaks, newest first. */
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Record<string, unknown>): Promise<string>;
}

const FORMAT_LIST = OUT_FORMATS.map((f) => `${f.format} (${f.about})`).join('; ');

const str = (args: Record<string, unknown>, key: string, required = true): string => {
  const v = args[key];
  if (typeof v === 'string' && v.trim()) return v;
  if (required) throw new Error(`"${key}" is needed.`);
  return '';
};

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

/** Write a file, refusing to replace one already there unless asked to. */
async function save(path: string, data: Uint8Array | string, overwrite: boolean): Promise<void> {
  if (!overwrite && await exists(path)) throw new Error(`${path} already exists. Pass "overwrite": true to replace it.`);
  await writeFile(path, data);
}

/** The output format: the one asked for, or the one the output file's extension names. */
function outFormat(args: Record<string, unknown>, output: string): OutFormat {
  const f = str(args, 'format', false).toLowerCase();
  if (f) { if (!isOutFormat(f)) throw new Error(`"${f}" is not a format written here. Formats: ${OUT_FORMATS.map((o) => o.format).join(', ')}.`); return f; }
  const byName = formatOfName(output);
  if (!byName) throw new Error(`The format can't be told from ${output}; give "format".`);
  return byName;
}

async function readInput(path: string): Promise<Drawing[]> {
  const { drawings, failed } = await readDrawings(path, new Uint8Array(await readFile(path)));
  if (!drawings.length) throw new Error(failed ? `None of the ${failed} structures in ${path} could be read.` : `${path} has nothing to read.`);
  return drawings;
}

const TOOLS: Tool[] = [
  {
    name: 'read_drawing',
    title: 'Read a chemistry file',
    description: `Read a drawing or structure file (${IN_EXTENSIONS.join(', ')}) and report what is in it: for each drawing, the objects it holds, its text, and each structure's SMILES, formula, molecular weight, exact mass, charge, InChI and InChIKey.`,
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The file to read (absolute, or relative to the folder the server started in).' } }, required: ['path'] },
    async run(args) {
      const path = resolve(str(args, 'path'));
      const out = [];
      for (const d of await readInput(path)) out.push({ ...(await describe(d)), text: captionTexts(d.doc) });
      return JSON.stringify(out, null, 1);
    },
  },
  {
    name: 'convert_file',
    title: 'Convert a chemistry file',
    description: `Convert a drawing or structure file to another format, with Chemweave's own readers and writers. Formats: ${FORMAT_LIST}. An SD or SMILES file with several structures written to a format that holds one drawing needs "output_dir" (one file each) instead of "output".`,
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The file to read.' },
        output: { type: 'string', description: 'The file to write; its extension gives the format unless "format" is given.' },
        format: { type: 'string', enum: OUT_FORMATS.map((f) => f.format) },
        overwrite: { type: 'boolean', description: 'Replace the output file if it exists (default false).' },
      },
      required: ['input', 'output'],
    },
    async run(args) {
      const input = resolve(str(args, 'input')), output = resolve(str(args, 'output'));
      const format = outFormat(args, output);
      const drawings = await readInput(input);
      let written;
      if (format === 'smi') written = await smilesLines(drawings);
      else if (format === 'sdf' && drawings.length > 1) {
        const parts = await Promise.all(drawings.map((d) => writeDrawing(d, 'sdf')));
        written = { data: parts.map((p) => p.data as string).join(''), notes: parts.flatMap((p) => p.notes) };
      } else if (drawings.length > 1) throw new Error(`${input} holds ${drawings.length} structures; a ${format} file holds one drawing. Convert to sdf or smi, or use the command line's --out-dir.`);
      else written = await writeDrawing(drawings[0], format);
      await save(output, written.data, args.overwrite === true);
      return [`Wrote ${output} (${format}).`, ...written.notes.map((n) => `Note: ${n}`)].join('\n');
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
      },
      required: ['structures', 'output'],
    },
    async run(args) {
      const list = Array.isArray(args.structures) ? args.structures.filter((s): s is string => typeof s === 'string' && !!s.trim()) : [];
      if (!list.length) throw new Error('"structures" needs at least one SMILES or name.');
      const kind = args.kind === 'smiles' || args.kind === 'name' ? args.kind : undefined;
      const output = resolve(str(args, 'output'));
      const format = outFormat(args, output);
      const d = await drawingOfMany(list.map((text) => ({ text, kind })), 'structures');
      const written = await writeDrawing(d, format);
      await save(output, written.data, args.overwrite === true);
      return [`Wrote ${output} (${format}) with ${list.length} structure${list.length === 1 ? '' : 's'}.`, ...d.warnings.map((w) => `Name reader: ${w}`), ...written.notes.map((n) => `Note: ${n}`)].join('\n');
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
      const kind = args.kind === 'smiles' || args.kind === 'name' ? args.kind : undefined;
      const read = await readStructureText(str(args, 'structure'), kind);
      const doc = new Doc();
      doc.bulk(() => { addMolfile(doc, read.molblock, 0, 0); });
      return JSON.stringify({ read: read.smiles, warnings: read.warnings, structures: await structures(doc) }, null, 1);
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
interface RpcMessage { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

/** The answer to one JSON-RPC message, or null for a notification (which gets none). */
export async function answer(msg: RpcMessage, version: string): Promise<Json | null> {
  const isRequest = msg.id !== undefined && msg.id !== null;
  const reply = (result: unknown) => (isRequest ? ({ jsonrpc: '2.0', id: msg.id!, result } as Json) : null);
  const fail = (code: number, message: string) => (isRequest ? ({ jsonrpc: '2.0', id: msg.id!, error: { code, message } } as Json) : null);
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request');
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'chemweave', title: 'Chemweave', version },
        instructions: 'Chemweave reads, converts and draws chemistry files (ChemDraw CDXML and CDX, molfiles, SD, SMILES, RXN, Marvin, CML, Ketcher) and saves pictures (SVG, EMF, PDF). Paths are files on this computer; existing files are only replaced when "overwrite" is true.',
      });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case 'tools/call': {
      const name = msg.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(-32602, `Unknown tool: ${String(name)}`);
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Record<string, unknown>;
      try {
        return reply({ content: [{ type: 'text', text: await tool.run(args) }] });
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
      let msg: RpcMessage;
      try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); return; }
      const out = await answer(msg, version).catch((e) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: String(e) } }) as Json);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    });
  });
  await new Promise<void>((done) => rl.on('close', () => { void queue.then(done); }));
}
