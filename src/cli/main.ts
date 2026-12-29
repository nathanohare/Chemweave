// Chemweave's command line: convert, draw and describe chemistry files without opening the
// window, for scripts and AI assistants. `chemweave mcp` starts the MCP server (mcp.ts).
// Built with `npm run build:cli` into dist-cli/chemweave.mjs (vite.cli.config.ts).

import { readFile, access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { OUT_FORMATS, IN_EXTENSIONS, formatOfName, readDrawings, writeDrawing, describe, captionTexts, drawingOfMany, showStereo, emptyNote, unreadNote, type OutFormat, type Written } from './ops';
import { writeNew, FileExists, extensionNote, convertFile, inputsOf, writtenFiles } from './files';
import { serve } from './mcp';
import { checkColor, type PngOptions } from './png';
import { formatNamed } from './tool-args';
import { FIGURE_COMMANDS, FIGURE_HELP, FIGURE_OPTIONS, notForTerminal, runFigureCommand } from './figure-tools';
import { plainLine, plainText } from './plain-text';
import { setStereoLook, STEREO_SIZE_MAX, STEREO_SIZE_MIN } from '../chem/stereo-look';
import { CLI_PART_NESTING, MAX_PART_NESTING, setPartNesting } from '../io/xml';

/** --dpi and --background for PNG pictures. */
function pngOptions(dpi: string | undefined, background: string | undefined): PngOptions {
  const o: PngOptions = {};
  if (dpi !== undefined) {
    const n = Number(dpi);
    if (!Number.isFinite(n) || n < 10 || n > 2400) throw new Error(`--dpi must be a number from 10 to 2400, not "${dpi}".`);
    o.dpi = n;
  }
  if (background) o.background = background;
  return o;
}

/** A note when --dpi or --background is given for a format they don't change. */
function pngOnly(format: OutFormat, o: Opts): void {
  if (format !== 'png' && (o.png.dpi !== undefined || o.png.background)) log(`Note: --dpi and --background change only PNG pictures, not ${format} files.`);
}

declare const __CHEMWEAVE_VERSION__: string;
const VERSION = typeof __CHEMWEAVE_VERSION__ === 'string' ? __CHEMWEAVE_VERSION__ : 'development';

const HELP = `Chemweave ${VERSION}: chemistry drawings from the command line

Usage:
  chemweave convert <file>... (--to <format> | -o <file>) [--out-dir <folder>] [--force]
      [--dpi <number>] [--background <color>] [--stereo-labels <style>] [--stereo-size <percent>]
      Convert drawing or structure files. With one input and -o, the format comes from the
      output's extension unless --to gives it. Without -o, each file is written beside its input
      (or in --out-dir) with the new extension; an SD or SMILES file's records each become a file
      of their own unless the format is sdf or smi.
  chemweave draw <SMILES or name>... -o <file> [--to <format>] [--smiles | --name] [--force]
      [--dpi <number>] [--background <color>] [--stereo-labels <style>] [--stereo-size <percent>]
      Draw structures side by side in one drawing and save it. Each is read as SMILES, then as a
      name (OPSIN) if it isn't SMILES; --smiles or --name reads them only that way. Names must be
      systematic (IUPAC) names: common, drug and natural-product names are often not known, so give
      SMILES for those.
  chemweave info <file | SMILES | name>... [--json]
      Formula, molecular weight, exact mass, SMILES, InChI and InChIKey of each structure. A name
      must be a systematic (IUPAC) name; give SMILES for a common, drug or natural-product name.
      A SMILES or name is read as such, never as a file, with --smiles or --name.
  chemweave formats
      The formats read and written.
${FIGURE_HELP}  chemweave mcp
      Start the MCP server on standard input and output (for Claude and other AI assistants).

Options:
  -o, --output <file>    The file to write ("-" for standard output).
  -t, --to <format>      ${OUT_FORMATS.map((f) => f.format).join(', ')}
  -d, --out-dir <folder> Where to write converted files.
  -f, --force            Replace files that already exist (they are kept otherwise).
      --dpi <number>     Resolution of PNG pictures (300 when left out).
      --background <color>  Color behind PNG pictures (white, #ffffff); transparent when left out.
      --stereo-labels <style>  Automatic R, S, E and Z labels: parentheses (when left out) or plain.
      --stereo-size <percent>  Their size, ${STEREO_SIZE_MIN} to ${STEREO_SIZE_MAX} percent of the atom labels' (75 when left out). Labels
                         a file has a size for keep it. draw shows these labels only when one of
                         these two options is given.
      --json             Print info as JSON.
      --max-nesting <levels>  Refuse a file with parts nested deeper than this (${CLI_PART_NESTING} when left out,
                         at most ${MAX_PART_NESTING}, as in the app): deeper ones are slow to read here.
  -h, --help             This help.
  -v, --version          The version.
`;

class UsageError extends Error {}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

const log = (s: string) => process.stderr.write(plainText(s) + '\n');

/** Write the output of a command that makes one file (draw): to standard output for "-". */
async function put(path: string, w: Written, force: boolean): Promise<void> {
  if (path === '-') {
    process.stdout.write(typeof w.data === 'string' ? w.data : Buffer.from(w.data));
    for (const n of w.notes) log(`Note: ${n}`);
    return;
  }
  try {
    await writeNew(path, w.data, { overwrite: force, inputs: [] });
  } catch (e) {
    if (e instanceof FileExists) throw new UsageError(`${path} already exists (use --force to replace it).`);
    throw e;
  }
  log(`Wrote ${path}`);
  for (const n of w.notes) log(`  Note: ${n}`);
}

function formatFrom(to: string | undefined, output: string | undefined): OutFormat {
  if (to) {
    const g = formatNamed(to);
    if (!g) throw new UsageError(`"${to}" is not a format written here (${OUT_FORMATS.map((o) => o.format).join(', ')}).`);
    return g;
  }
  const f = output && output !== '-' ? formatOfName(output) : null;
  if (!f) throw new UsageError('Say which format with --to (or give -o a file name with its extension).');
  return f;
}

async function convert(files: string[], o: Opts): Promise<number> {
  if (!files.length) throw new UsageError('Give the files to convert.');
  const format = formatFrom(o.to, o.output);
  if (o.output && files.length > 1) throw new UsageError('-o takes one input file; use --out-dir for several.');
  if (o.output === '-') throw new UsageError('convert writes files; to see a structure, use chemweave info.');
  pngOnly(format, o);
  let problems = 0;
  const used = new Map<string, Set<string>>();
  // (the files written so far, by which file on disk each is: two names for one file, a hard link,
  // are not written one over the other with both reported as written)
  const wrote = writtenFiles();
  // (every file this run reads, looked up once: none is written over before it is read)
  const inputs = await inputsOf(files);
  for (const file of files) {
    if (!(await exists(file))) { log(`${file}: not found.`); problems++; continue; }
    try {
      const r = await convertFile(file, { format, output: o.output, outDir: o.outDir, overwrite: o.force, used, wrote, png: o.png, inputs });
      for (const w of r.wrote) log(`Wrote ${w}`);
      for (const n of r.notes) log(`  Note: ${n}`);
      for (const p of r.problems) log(p.replace(/ \(ask to overwrite to replace it\)\.$/, ' (use --force to replace it).'));
      problems += r.problems.length;
    } catch (e) {
      log(`${file}: ${(e as Error).message}`);
      problems++;
    }
  }
  return problems ? 1 : 0;
}

/** --smiles or --name, or neither (try SMILES, then a name). */
const kindOf = (o: Opts) => (o.smiles ? 'smiles' as const : o.name ? 'name' as const : undefined);

async function draw(inputs: string[], o: Opts): Promise<number> {
  if (!inputs.length) throw new UsageError('Give the SMILES or names to draw.');
  if (!o.output) throw new UsageError('Give the file to write with -o.');
  const format = formatFrom(o.to, o.output);
  pngOnly(format, o);
  const why = o.output === '-' ? notForTerminal(format) : null;
  if (why) throw new UsageError(why);
  const d = await drawingOfMany(inputs.map((text) => ({ text, kind: kindOf(o) })), 'structures');
  for (const n of d.notes) log(n);
  if (o.stereo) showStereo(d);
  const w = await writeDrawing(d, format, o.png);
  await put(o.output, o.output === '-' ? w : { ...w, notes: [...w.notes, ...extensionNote(o.output, format)] }, o.force);
  return 0;
}

async function info(inputs: string[], o: Opts): Promise<number> {
  if (!inputs.length) throw new UsageError('Give a file, SMILES or name.');
  const results = [];
  let problems = 0;
  for (const x of inputs) {
    const ext = /\.([^.\\/]+)$/.exec(x)?.[1].toLowerCase() ?? '';
    try {
      // (--smiles and --name say it is not a file, even when a file has that name)
      const typed = o.smiles || o.name;
      if (!typed && await exists(x)) {
        const { drawings, unread, notes, empty } = await readDrawings(x, new Uint8Array(await readFile(x)));
        const left = unreadNote(x, unread);
        if (left) { log(left); problems++; }
        // (what a Word or PowerPoint reader noted about the file's own text is shown, not a failure)
        for (const n of notes ?? []) log(`Note: ${n}`);
        if (empty?.length) log(`Note: ${emptyNote(x, empty)}`);
        for (const d of drawings) results.push({ input: x, ...(await describe(d)), text: d.unseen ? [] : captionTexts(d.doc) });
      } else if (!typed && IN_EXTENSIONS.includes(ext)) {
        // (text ending in a file extension Chemweave reads was meant as a file)
        throw new Error('file not found.');
      } else {
        const d = await drawingOfMany([{ text: x, kind: kindOf(o) }], x);
        for (const n of d.notes) log(n);
        results.push({ input: x, ...(await describe(d)) });
      }
    } catch (e) {
      log(`${x}: ${(e as Error).message}`);
      problems++;
    }
  }
  if (o.json) { process.stdout.write(JSON.stringify(results, null, 2) + '\n'); return problems ? 1 : 0; }
  for (const r of results) {
    process.stdout.write(`${plainLine(`${r.input}${r.name !== r.input ? ` (${r.name})` : ''}`)}\n`);
    const hidden = 'hiddenStructures' in r ? r.hiddenStructures : 0;
    if (!r.structures.length) process.stdout.write('  No structures.\n');
    if (hidden) process.stdout.write(`  Left out, being hidden: ${hidden} ${hidden === 1 ? 'structure' : 'structures'}.\n`);
    r.structures.forEach((s, i) => {
      // (numbered as set_stereo counts structures: a salt grouped with its counterions names theirs too)
      // (also for one entry that is a grouped salt, or not structure 1: the JSON says it, so the text does; outside review of #1285)
      const head = r.structures.length > 1 || s.includes?.length || (s.structure && s.structure !== 1) ? `  Structure ${s.structure || i + 1}${s.includes ? ` (with ${s.includes.length === 1 ? 'structure' : 'structures'} ${s.includes.join(', ')})` : ''}\n` : '';
      if (s.error) { process.stdout.write(`${head}    ${plainLine(s.error)}\n`); return; }
      process.stdout.write(head + [
        `Formula: ${s.formula}${s.charge ? ` (charge ${s.charge > 0 ? '+' : ''}${s.charge})` : ''}`,
        // (none for a structure with a wildcard atom: its note says why)
        ...(s.mw !== null ? [`Molecular weight: ${s.mw.toFixed(2)} g/mol`] : []),
        ...(s.exactMass !== null ? [`Exact mass: ${s.exactMass.toFixed(4)}`] : []),
        // (a polymer's masses, per repeat unit and for the end groups, as the Analysis panel gives them)
        ...(s.polymer ? [
          ...s.polymer.units.map((u) => `Repeat unit (${u.formula})${u.text}: ${u.mw.toFixed(2)} g/mol, exact mass ${u.exactMass.toFixed(4)}`),
          ...(s.polymer.endsMw === null || s.polymer.endsExactMass === null ? [`End groups ${s.polymer.ends ? `${s.polymer.ends} and` : 'with'} a wildcard atom (*): no masses`]
            : s.polymer.ends ? [`End groups ${s.polymer.ends}: ${s.polymer.endsMw.toFixed(2)} g/mol, exact mass ${s.polymer.endsExactMass.toFixed(4)}`] : []),
        ] : []),
        `SMILES: ${s.smiles ?? '(not available)'}`,
        ...(s.inchi ? [`InChI: ${s.inchi}`] : []),
        ...(s.inchiKey ? [`InChIKey: ${s.inchiKey}`] : []),
        ...(s.unreadLabels.length ? [`Labels not read as chemistry: ${s.unreadLabels.join(', ')}`] : []),
        ...(s.note ? [s.note] : []),
      ].map((l) => `  ${plainLine(l)}\n`).join(''));
    });
  }
  return problems ? 1 : 0;
}

interface Opts { output?: string; to?: string; outDir?: string; force: boolean; json: boolean; smiles: boolean; name: boolean; stereo: boolean; png: PngOptions }

/** The options each command of this file takes, beside --max-nesting (the figure commands check their own). */
const OWN_OPTIONS: Record<string, string[] | undefined> = {
  convert: ['output', 'to', 'out-dir', 'force', 'dpi', 'background', 'stereo-labels', 'stereo-size'],
  draw: ['output', 'to', 'force', 'dpi', 'background', 'stereo-labels', 'stereo-size', 'smiles', 'name'],
  info: ['json', 'smiles', 'name'],
  formats: [],
  mcp: [],
};

/** Run the command line with these arguments; the exit code. */
export async function run(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' }, to: { type: 'string', short: 't' }, 'out-dir': { type: 'string', short: 'd' },
        force: { type: 'boolean', short: 'f' }, dpi: { type: 'string' }, background: { type: 'string' }, 'stereo-labels': { type: 'string' }, 'stereo-size': { type: 'string' }, json: { type: 'boolean' }, smiles: { type: 'boolean' }, name: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }, 'max-nesting': { type: 'string' },
        ...FIGURE_OPTIONS,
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
  // (a file nested very deep is refused sooner here than in the app: the command line's XML parser
  // takes time growing with the square of the depth, CLI_PART_NESTING in io/xml.ts)
  const nesting = v['max-nesting'] === undefined ? CLI_PART_NESTING : Number(v['max-nesting']);
  if (!Number.isInteger(nesting) || nesting < 1 || nesting > MAX_PART_NESTING) { log(`--max-nesting takes a whole number from 1 to ${MAX_PART_NESTING}.`); return 2; }
  setPartNesting(nesting);
  let png: PngOptions;
  try {
    png = pngOptions(v.dpi, v.background);
    if (png.background) await checkColor(png.background);
    setStereoLook(v['stereo-labels'], v['stereo-size'], { labels: '--stereo-labels', size: '--stereo-size' });
  } catch (e) { log((e as Error).message); return 2; }
  // (another command's options are a mistake for these, not ignored)
  const own = Object.hasOwn(OWN_OPTIONS, command) ? OWN_OPTIONS[command] : undefined;
  if (own) {
    const stray = Object.keys(v).find((k) => k !== 'max-nesting' && !own.includes(k) && v[k as keyof typeof v] !== undefined);
    if (stray) { log(`--${stray} is not an option of chemweave ${command}.`); return 2; }
  }
  if ((command === 'formats' || command === 'mcp') && rest.length) { log(`chemweave ${command} takes no file.`); return 2; }
  const o: Opts = { output: v.output, to: v.to, outDir: v['out-dir'], force: !!v.force, json: !!v.json, smiles: !!v.smiles, name: !!v.name, stereo: v['stereo-labels'] !== undefined || v['stereo-size'] !== undefined, png };
  try {
    switch (command) {
      case 'convert': return await convert(rest, o);
      case 'draw': return await draw(rest, o);
      case 'info': return await info(rest, o);
      case 'formats':
        process.stdout.write(`Reads: ${IN_EXTENSIONS.join(', ')}\nWrites:\n${OUT_FORMATS.map((f) => `  ${f.format.padEnd(6)} ${f.about}`).join('\n')}\n`);
        return 0;
      case 'mcp': await serve(VERSION); return 0;
      default:
        if (FIGURE_COMMANDS.includes(command)) return await runFigureCommand(command, rest, v, png);
        throw new UsageError(`"${command}" is not a command. Run chemweave --help for the list.`);
    }
  } catch (e) {
    log(e instanceof Error ? e.message : String(e));
    return e instanceof UsageError ? 2 : 1;
  }
}
