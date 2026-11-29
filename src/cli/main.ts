// Chemweave's command line: convert, draw and describe chemistry files without opening the
// window, for scripts and AI assistants. `chemweave mcp` starts the MCP server (mcp.ts).
// Built with `npm run build:cli` into dist-cli/chemweave.mjs (vite.cli.config.ts).

import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { OUT_FORMATS, IN_EXTENSIONS, formatOfName, isOutFormat, readDrawings, writeDrawing, describe, captionTexts, drawingOfMany, smilesLines, type OutFormat, type Drawing, type Written } from './ops';
import { uniqueName } from '../io/batch-convert';
import { serve } from './mcp';

declare const __CHEMWEAVE_VERSION__: string;
const VERSION = typeof __CHEMWEAVE_VERSION__ === 'string' ? __CHEMWEAVE_VERSION__ : 'development';

const HELP = `Chemweave ${VERSION}: chemistry drawings from the command line

Usage:
  chemweave convert <file>... (--to <format> | -o <file>) [--out-dir <folder>] [--force]
      Convert drawing or structure files. With one input and -o, the format comes from the
      output's extension unless --to gives it. Without -o, each file is written beside its input
      (or in --out-dir) with the new extension; an SD or SMILES file's records each become a file
      of their own unless the format is sdf or smi.
  chemweave draw <SMILES or name>... -o <file> [--to <format>] [--smiles | --name] [--force]
      Draw structures side by side in one drawing and save it. Each is read as SMILES, then as a
      name (OPSIN) if it isn't SMILES; --smiles or --name reads them only that way.
  chemweave info <file | SMILES | name>... [--json]
      Formula, molecular weight, exact mass, SMILES, InChI and InChIKey of each structure.
  chemweave formats
      The formats read and written.
  chemweave mcp
      Start the MCP server on standard input and output (for Claude and other AI assistants).

Options:
  -o, --output <file>    The file to write ("-" for standard output).
  -t, --to <format>      ${OUT_FORMATS.map((f) => f.format).join(', ')}
  -d, --out-dir <folder> Where to write converted files.
  -f, --force            Replace files that already exist (they are kept otherwise).
      --json             Print info as JSON.
  -h, --help             This help.
  -v, --version          The version.
`;

class UsageError extends Error {}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

const log = (s: string) => process.stderr.write(s + '\n');

async function put(path: string, w: Written, force: boolean): Promise<void> {
  if (path === '-') { process.stdout.write(typeof w.data === 'string' ? w.data : Buffer.from(w.data)); return; }
  if (!force && await exists(path)) throw new UsageError(`${path} already exists (use --force to replace it).`);
  await mkdir(dirname(resolve(path)), { recursive: true });
  await writeFile(path, w.data);
  log(`Wrote ${path}`);
  for (const n of w.notes) log(`  Note: ${n}`);
}

function formatFrom(to: string | undefined, output: string | undefined): OutFormat {
  if (to) {
    const f = to.toLowerCase().replace(/^\./, '');
    if (f === 'png') throw new UsageError('PNG pictures are not made from the command line yet (they need the app\'s window to draw them); use svg or pdf.');
    if (!isOutFormat(f)) throw new UsageError(`"${to}" is not a format written here (${OUT_FORMATS.map((o) => o.format).join(', ')}).`);
    return f;
  }
  const f = output && output !== '-' ? formatOfName(output) : null;
  if (!f) throw new UsageError('Say which format with --to (or give -o a file name with its extension).');
  return f;
}

/** The drawings joined into one file of the format, for the formats that hold many (sdf, smi). */
async function many(drawings: Drawing[], format: OutFormat): Promise<Written> {
  if (format === 'smi') return smilesLines(drawings);
  const parts = await Promise.all(drawings.map((d) => writeDrawing(d, format)));
  return { data: parts.map((p) => p.data as string).join(''), notes: parts.flatMap((p) => p.notes) };
}

async function convert(files: string[], o: Opts): Promise<number> {
  if (!files.length) throw new UsageError('Give the files to convert.');
  const format = formatFrom(o.to, o.output);
  if (o.output && files.length > 1) throw new UsageError('-o takes one input file; use --out-dir for several.');
  let problems = 0;
  const used = new Set<string>();
  for (const file of files) {
    const { drawings, failed } = await readDrawings(file, new Uint8Array(await readFile(file)));
    if (failed) { log(`${file}: ${failed} structure${failed === 1 ? '' : 's'} could not be read.`); problems++; }
    if (!drawings.length) continue;
    const stem = (file.split(/[\\/]/).pop() ?? file).replace(/\.[^.]+$/, '');
    const folder = o.outDir ?? dirname(file);
    const combine = drawings.length === 1 || format === 'sdf' || format === 'smi';
    if (o.output) {
      if (!combine) throw new UsageError(`${file} holds ${drawings.length} structures, and a ${format} file holds one drawing: use --out-dir to write one file each.`);
      await put(o.output, drawings.length === 1 ? await writeDrawing(drawings[0], format) : await many(drawings, format), o.force);
    } else if (combine) {
      await put(join(folder, `${stem}.${format}`), drawings.length === 1 ? await writeDrawing(drawings[0], format) : await many(drawings, format), o.force);
    } else {
      for (const d of drawings) {
        try { await put(join(folder, uniqueName(d.name, format, used)), await writeDrawing(d, format), o.force); } catch (e) {
          if (e instanceof UsageError) throw e;
          log(`${d.name}: ${(e as Error).message}`);
          problems++;
        }
      }
    }
  }
  return problems ? 1 : 0;
}

async function draw(inputs: string[], o: Opts): Promise<number> {
  if (!inputs.length) throw new UsageError('Give the SMILES or names to draw.');
  if (!o.output) throw new UsageError('Give the file to write with -o.');
  const format = formatFrom(o.to, o.output);
  const kind = o.smiles ? 'smiles' as const : o.name ? 'name' as const : undefined;
  const d = await drawingOfMany(inputs.map((text) => ({ text, kind })), 'structures');
  for (const w of d.warnings) log(`Name reader: ${w}`);
  await put(o.output, await writeDrawing(d, format), o.force);
  return 0;
}

async function info(inputs: string[], o: Opts): Promise<number> {
  if (!inputs.length) throw new UsageError('Give a file, SMILES or name.');
  const results = [];
  for (const x of inputs) {
    const ext = /\.([^.\\/]+)$/.exec(x)?.[1].toLowerCase() ?? '';
    if (IN_EXTENSIONS.includes(ext) && await exists(x)) {
      const { drawings } = await readDrawings(x, new Uint8Array(await readFile(x)));
      for (const d of drawings) results.push({ input: x, ...(await describe(d)), text: captionTexts(d.doc) });
    } else {
      const kind = o.smiles ? 'smiles' as const : o.name ? 'name' as const : undefined;
      const d = await drawingOfMany([{ text: x, kind }], x);
      results.push({ input: x, ...(await describe(d)) });
    }
  }
  if (o.json) { process.stdout.write(JSON.stringify(results, null, 2) + '\n'); return 0; }
  for (const r of results) {
    process.stdout.write(`${r.input}${r.name !== r.input ? ` (${r.name})` : ''}\n`);
    if (!r.structures.length) process.stdout.write('  No structures.\n');
    r.structures.forEach((s, i) => {
      const head = r.structures.length > 1 ? `  Structure ${i + 1}\n` : '';
      if (s.error) { process.stdout.write(`${head}    ${s.error}\n`); return; }
      process.stdout.write(head + [
        `Formula: ${s.formula}${s.charge ? ` (charge ${s.charge > 0 ? '+' : ''}${s.charge})` : ''}`,
        `Molecular weight: ${s.mw.toFixed(2)} g/mol`,
        `Exact mass: ${s.exactMass.toFixed(4)}`,
        `SMILES: ${s.smiles ?? '(not available)'}`,
        ...(s.inchi ? [`InChI: ${s.inchi}`] : []),
        ...(s.inchiKey ? [`InChIKey: ${s.inchiKey}`] : []),
        ...(s.unreadLabels.length ? [`Labels not read as chemistry: ${s.unreadLabels.join(', ')}`] : []),
      ].map((l) => `  ${l}\n`).join(''));
    });
  }
  return 0;
}

interface Opts { output?: string; to?: string; outDir?: string; force: boolean; json: boolean; smiles: boolean; name: boolean }

/** Run the command line with these arguments; the exit code. */
export async function run(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' }, to: { type: 'string', short: 't' }, 'out-dir': { type: 'string', short: 'd' },
        force: { type: 'boolean', short: 'f' }, json: { type: 'boolean' }, smiles: { type: 'boolean' }, name: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (e) {
    log((e as Error).message + '\n\n' + HELP);
    return 2;
  }
  const v = parsed.values;
  const [command, ...rest] = parsed.positionals;
  if (v.version) { process.stdout.write(VERSION + '\n'); return 0; }
  if (v.help || !command || command === 'help') { process.stdout.write(HELP); return command || v.help ? 0 : 2; }
  const o: Opts = { output: v.output, to: v.to, outDir: v['out-dir'], force: !!v.force, json: !!v.json, smiles: !!v.smiles, name: !!v.name };
  try {
    switch (command) {
      case 'convert': return await convert(rest, o);
      case 'draw': return await draw(rest, o);
      case 'info': return await info(rest, o);
      case 'formats':
        process.stdout.write(`Reads: ${IN_EXTENSIONS.join(', ')}\nWrites:\n${OUT_FORMATS.map((f) => `  ${f.format.padEnd(6)} ${f.about}`).join('\n')}\n`);
        return 0;
      case 'mcp': await serve(VERSION); return 0;
      default: throw new UsageError(`"${command}" is not a command. Run chemweave --help for the list.`);
    }
  } catch (e) {
    log(e instanceof Error ? e.message : String(e));
    return e instanceof UsageError ? 2 : 1;
  }
}
