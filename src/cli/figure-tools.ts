// The MCP tools and command-line commands for building test files and checking round trips:
// add a figure object to a drawing, set a structure's chiral flag and stereo groups, save a
// drawing in any format the app writes (V3000 molfiles, PowerPoint and Word too), list a
// drawing's objects, compare a drawing with a copy another program saved, and write the samplers.
// Each reads a drawing from a file (or starts an empty one) and writes a new file, so a tester can
// chain them: add a figure, save it as CDX, have ChemDraw save it again, compare.

import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { Doc } from '../model';
import { writeMolFile, writeSdfFile } from '../io/chem-formats';
import { cdxmlToCdx } from '../io/cdx';
import { recordPicture } from '../render/picture';
import { shapeBox } from '../objects';
import { OUT_FORMATS, IN_EXTENSIONS, formatOfName, isOutFormat, readDrawings, writeDrawing, unreadNote, type OutFormat, type Drawing, type Written } from './ops';
import { writeNew, FileExists, extensionNote } from './files';
import { picturePng, checkColor, type PngOptions } from './png';
import { cliMeasure } from './png-fonts';
import { addFigure, setStereo, isFigureType, FIGURE_TYPES, type FigureType } from './figures';
import { writeOffice } from './office';
import { installDom } from './engine';
import { drawnObjects, compareDrawings, type CompareResult } from './compare';
import { samplerCdxml, sections as samplerSections } from '../../scripts/samplers/cdxml-sampler';

type Args = Record<string, unknown>;
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** An MCP tool, as mcp.ts lists and calls them. */
export interface FigureTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Args): Promise<string | Content[]>;
}

// ------------------------------------------------------------------ files in and out

const str = (args: Args, key: string, required = true): string => {
  const v = args[key];
  if (typeof v === 'string' && v.trim()) return v;
  if (required) throw new Error(`"${key}" is needed.`);
  return '';
};

/** A file given to a tool, read, with a plain message when it isn't there. */
async function readBytes(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new Error(`${path} is not there.`);
    if (code === 'EISDIR') throw new Error(`${path} is a folder; give a file.`);
    throw e;
  }
}

/** A tool's index argument (`key`, "index" unless named otherwise): a whole number from 0 (given as text too), or 0 when left out, as view_drawing takes it. */
function indexArg(args: Record<string, unknown>, key = 'index'): number {
  const v = args[key];
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) throw new Error(`"${key}" must be a whole number from 0, not ${JSON.stringify(v)}.`);
  return n;
}

/**
 * One drawing of a file by its place in the file, counting from 0 (a record of an SD or SMILES
 * file, a slide, a Word figure), as read_drawing numbers them: a record keeps its place when one
 * before it can't be read. Says why when there is none (past the end, or that record unreadable).
 */
export async function readOne(path: string, index = 0, key = 'index'): Promise<Drawing> {
  const { drawings, unread, total } = await readDrawings(path, await readBytes(path), { offset: index, limit: 1 });
  const d = drawings[0];
  if (d) return d;
  if (index < total) throw new Error(unreadNote(path, unread) || `${path}: record ${index} could not be read.`);
  throw new Error(total === 1 ? `${path} holds one drawing: leave "${key}" out, or give 0.` : total ? `${path} holds ${total} drawings: "${key}" goes from 0 to ${total - 1}.` : `${path} has no drawing in it.`);
}

/** The drawing to work on: read from `input`, or a new empty one (named after the output). */
async function startFrom(input: string, output: string, index: number): Promise<Drawing> {
  if (input) return readOne(input, index);
  const doc = new Doc();
  return { name: (output.split(/[\\/]/).pop() ?? 'drawing').replace(/\.[^.]+$/, '') || 'drawing', doc };
}

/** The output format: the one asked for, or the one the output file's extension names. */
function formatFor(format: string, output: string): OutFormat {
  const f = format.toLowerCase().replace(/^\./, '');
  if (f) {
    const g = f === 'sd' ? 'sdf' : f === 'smiles' ? 'smi' : f === 'mdl' ? 'mol' : f;
    if (!isOutFormat(g)) throw new Error(`"${format}" is not a format written here. Formats: ${OUT_FORMATS.map((o) => o.format).join(', ')}.`);
    return g;
  }
  const byName = formatOfName(output);
  if (!byName) throw new Error(`The format can't be told from ${output}; give "format".`);
  return byName;
}

export interface SaveOptions {
  png?: PngOptions;
  /** Molfiles and SD files in V3000 even when V2000 could hold them. */
  v3000?: boolean;
  /** Structures in PowerPoint and Word files as ChemDraw objects, not pictures. */
  chemdrawObjects?: boolean;
}

/** A drawing in a format, with the app's writers (V3000 and Office options as Save As has them). */
export async function writeAs(d: Drawing, format: OutFormat, o: SaveOptions = {}): Promise<Written> {
  const notes: string[] = [];
  if (o.v3000 && format !== 'mol' && format !== 'sdf') notes.push('V3000 changes only molfiles and SD files');
  if (o.chemdrawObjects && format !== 'pptx' && format !== 'docx') notes.push('ChemDraw objects are only for PowerPoint and Word files');
  let w: Written;
  if (format === 'pptx' || format === 'docx') w = await writeOffice(d, format, { chemdrawObjects: o.chemdrawObjects });
  else if (o.v3000 && (format === 'mol' || format === 'sdf')) {
    if (!d.doc.atoms.size) throw new Error(`${d.name}: the drawing has no structure for a ${format} file.`);
    const c = format === 'mol' ? writeMolFile(d.doc, d.name, { v3000: true }) : writeSdfFile(d.doc, { v3000: true });
    w = { data: c.text, notes: [...(c.unknown.length ? [`kept as text, not read as chemistry: ${[...new Set(c.unknown)].join(', ')}`] : []), ...(c.notes ?? [])] };
  } else w = await writeDrawing(d, format, o.png ?? {});
  return { data: w.data, notes: [...w.notes, ...notes] };
}

/** Write a drawing to `output` (never over `inputs`, nor over a file there unless `overwrite`); the notes. */
export async function saveTo(d: Drawing, output: string, format: OutFormat, o: SaveOptions & { overwrite: boolean; inputs: string[] }): Promise<string[]> {
  const w = await writeAs(d, format, o);
  try {
    await writeNew(output, w.data, { overwrite: o.overwrite, inputs: o.inputs });
  } catch (e) {
    throw e instanceof FileExists ? new Error(`${output} already exists. Pass "overwrite": true to replace it.`) : e;
  }
  return [...w.notes, ...extensionNote(output, format)];
}

/** A picture of a drawing for the assistant to check (white behind it, at most 1200 pixels a side). */
async function preview(d: Drawing): Promise<Content[]> {
  try {
    const p = recordPicture(d.doc, 4, undefined, cliMeasure);
    if (!p) return [];
    const side = Math.max(p.box.x2 - p.box.x1, p.box.y2 - p.box.y1, 1);
    const { png } = await picturePng(p, { dpi: Math.min(150, (1200 / side) * 72), background: 'white' });
    return [{ type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' }];
  } catch (e) {
    return [{ type: 'text', text: `No picture: ${(e as Error).message}` }];
  }
}

const settingsOf = (v: unknown): Args => {
  if (v === undefined || v === null) return {};
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('"settings" must be an object (or its JSON text).'); }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('"settings" must be an object.');
  return v as Args;
};

// ------------------------------------------------------------------ the samplers

/** A small made-up crystal (a linear O=C=O molecule in a 10 Å cubic cell, P1) for the figure sampler. */
const SAMPLE_CIF = `data_sample
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.5 0.5 0.5
O1 O 0.616 0.5 0.5
O2 O 0.384 0.5 0.5
`;

/** One example of each figure type, as the figure sampler makes them (textbook and made-up chemistry). */
export const SAMPLE_FIGURES: Record<FigureType, Args> = {
  tlc: { lanes: [{ label: 'SM', spots: [0.55] }, { label: 'co', spots: [0.55, 0.3] }, { label: 'rxn', spots: [{ rf: 0.55, strength: 'faint' }, 0.3] }], solvent: '20% EtOAc/hexanes', stain: 'uv' },
  gel: { lanes: [{ label: 'M', ladder: '1kb' }, { label: '1', bands: [3] }, { label: '2', bands: [3, { size: 1.2, strength: 'faint' }] }], dye: 'etbr' },
  mo: { atoms: ['N', 'N'] },
  energy: { levels: [{ label: 'SM', energy: 0 }, { label: 'TS‡', energy: 22 }, { label: 'P', energy: -8 }] },
  torsion: { smiles: 'CCCC', step: 15 },
  newman: { smiles: 'CCCC', dihedral: 180 },
  crystal: { cif: SAMPLE_CIF },
  equation: { tex: 'K_{eq} = \\frac{[B]}{[A]}' },
  chart: { kind: 'column', data: [['Catalyst', 'Yield (%)'], ['A', 78], ['B', 85], ['C', 62]] },
};

/** Writes a file into a folder (never over one there unless `overwrite`); its path. */
async function put(dir: string, name: string, data: string | Uint8Array, overwrite: boolean): Promise<string> {
  const path = join(dir, name);
  try {
    await writeNew(path, data, { overwrite, inputs: [] });
  } catch (e) {
    throw e instanceof FileExists ? new Error(`${path} already exists. Pass "overwrite": true to replace it.`) : e;
  }
  return path;
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/**
 * Write the samplers into a folder: the CDXML sampler (every object and listed value of the CDX
 * and CDXML format, built from the specification), and the figure sampler (one drawing of each
 * figure type, made here). With `split`, each of the CDXML sampler's sections in a file of its
 * own as well; with `cdx`, each file as CDX beside it.
 */
export async function writeSamplers(dir: string, o: { which: 'cdxml' | 'figures' | 'all'; split?: boolean; cdx?: boolean; overwrite: boolean }): Promise<string[]> {
  installDom();
  const wrote: string[] = [];
  const both = async (stem: string, xml: string) => {
    wrote.push(await put(dir, `${stem}.cdxml`, xml, o.overwrite));
    if (o.cdx) wrote.push(await put(dir, `${stem}.cdx`, cdxmlToCdx(xml), o.overwrite));
  };
  if (o.which !== 'figures') {
    await both('cdxml-sampler', samplerCdxml());
    if (o.split) {
      for (const [i, [title]] of samplerSections.entries()) await both(`cdxml-sampler-${String(i + 1).padStart(2, '0')}-${slug(title)}`, samplerCdxml((_t, j) => j === i));
    }
  }
  if (o.which !== 'cdxml') {
    const all = new Doc();
    for (const f of FIGURE_TYPES) {
      const one = new Doc();
      await addFigure(one, f.type, SAMPLE_FIGURES[f.type]);
      await addFigure(all, f.type, SAMPLE_FIGURES[f.type]);
      const w = await writeDrawing({ name: `figure-${f.type}`, doc: one }, 'cdxml');
      await both(`figure-${f.type}`, String(w.data));
    }
    await both('figure-sampler', String((await writeDrawing({ name: 'figure-sampler', doc: all }, 'cdxml')).data));
  }
  return wrote;
}

// ------------------------------------------------------------------ comparing, in words

/** A comparison as lines a person reads (the JSON has every box). */
export function compareText(r: CompareResult, original: string, copy: string, all = false): string {
  const s = r.summary;
  const head = `${original} against ${copy}: ${s.same} the same, ${s.changed} changed, ${s['changed kind']} changed kind, ${s.lost} lost, ${s.added} added.`;
  const shift = r.shift.dx || r.shift.dy ? [`The copy as a whole sits ${r.shift.dx}, ${r.shift.dy} pt from the original (taken off before comparing places).`] : [];
  const lines = r.rows.filter((x) => all || x.status !== 'same').map((x) => {
    const where = x.original ? `#${x.original.n}` : `copy #${x.copy!.n}`;
    if (x.status === 'changed kind') return `- ${x.kind} (${where}): changed kind, came back as ${x.became}.`;
    if (x.status === 'changed') return `- ${x.kind} (${where}): changed: ${x.reasons!.join('; ')}.`;
    if (x.status === 'lost') return `- ${x.kind} (${where}): lost.`;
    if (x.status === 'added') return `- ${x.kind} (${where}): added.`;
    return `- ${x.kind} (${where}): the same.`;
  });
  return [head, ...shift, ...lines].join('\n');
}

// ------------------------------------------------------------------ the MCP tools

const FORMATS = () => OUT_FORMATS.map((f) => f.format);
const TYPES = FIGURE_TYPES.map((f) => `${f.type} (${f.about})`).join('; ');
const OUTPUT_PROPS = {
  output: { type: 'string', description: 'The file to write; its extension gives the format unless "format" is given.' },
  format: { type: 'string', enum: FORMATS() },
  overwrite: { type: 'boolean', description: 'Replace the output file if it exists (default false). The input file is never replaced.' },
};
const INPUT_PROPS = {
  input: { type: 'string', description: `A drawing to start from (${IN_EXTENSIONS.join(', ')}); left out, a new empty drawing.` },
  index: { type: 'integer', minimum: 0, description: 'For an input of several drawings (an SD or SMILES file\'s records, a PowerPoint file\'s slides, a Word file\'s figures): which one, by its place in the file counting from 0, as read_drawing lists it (default 0).' },
};

const SETTINGS_HELP = 'Settings by type (all optional unless said): '
  + 'tlc {"lanes": [{"label", "spots": [Rf, or {"rf", "strength": "faint"|"strong", "spot_size": "small"|"large", "streak": true, "color"}]}], "solvent", "stain": "pencil"|"uv"|"kmno4"|"anisaldehyde"|"cam"|"pma"|"vanillin"|"ninhydrin"|"iodine", "show_rf", "lines", "width", "height"}; '
  + 'gel {"lanes": [{"label", "bands": [size, or {"size", "strength"}], "ladder": true|"1kb"|"100bp"|"protein"}], "unit": "bp"|"kb"|"kDa", "dye": "etbr"|"sybr"|"inverted"|"coomassie"|"silver", "note"}; '
  + 'mo {"atoms": ["N", "N"]} or {"molecule": "H2O"|"NH3"|"CO2"|"BF3"…} or {"levels": [{"column": "left"|"middle"|"right", "label", "energy" (0 bottom to 1 top, or any units), "orbitals", "electrons", "from"}], "titles": [left, middle, right]}, "electrons"; '
  + 'energy {"levels": [{"label", "energy"}]} or {"paths": [{"name", "color", "levels": [...]}]}, "quantity" ("ΔG"), "unit" ("kcal/mol"), "style": "levels"|"curve", "barrier", "overall", "theory"; '
  + 'torsion {"smiles" (required), "bond": [front, back] atom numbers from 1 in the SMILES (default: the first inner single bond), "step" (degrees, 10), "points": [{"phi", "energy"}] to fit energies from another program, "unit", "insets", "names"}; '
  + 'newman {"smiles" (required), "bond", "dihedral" (degrees between the largest groups; default: the most stable conformer), "kind": "newman"|"sawhorse", "conformer"}; '
  + 'crystal {"cif" (its text) or "cif_path", "block", "style": "ortep"|"ball"|"stick"|"fill"|"wire", "hydrogens", "labels", "width", "height"}; '
  + 'equation {"tex" (required), "size", "font", "color"}; '
  + 'chart {"kind": "column"|"bar"|"line"|"area"|"scatter"|"pie"|"combo"|"histogram"|"box"|"bubble"|"radar", "data": [[header…], [row…]…], "title", "x_title", "y_title", "width", "height"}. '
  + 'Any type: "at": {"x", "y"}, the figure\'s top left corner in points (default: below what is drawn).';

export const FIGURE_TOOLS: FigureTool[] = [
  {
    name: 'add_figure',
    title: 'Add a figure object to a drawing',
    description: `Add a figure object to a drawing (or a new one) and save it, made by the same code as the app's Insert commands, so it is the object the app makes (a TLC plate is a TLC plate, not loose shapes). Types: ${TYPES}. ${SETTINGS_HELP} Torsion charts and Newman projections use the MMFF94s+ force field (xTB needs the desktop app). The answer says the new object's kind and number (as describe_objects lists it), and shows a picture unless "preview" is false.`,
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: FIGURE_TYPES.map((f) => f.type) },
        settings: { type: 'object', description: 'The figure\'s settings (see the description).' },
        ...INPUT_PROPS,
        ...OUTPUT_PROPS,
        preview: { type: 'boolean', description: 'Show a picture of the drawing in the answer (default true).' },
      },
      required: ['type', 'output'],
    },
    async run(args) {
      const type = str(args, 'type').toLowerCase();
      if (!isFigureType(type)) throw new Error(`"${type}" is not a figure type here: ${FIGURE_TYPES.map((f) => f.type).join(', ')}.`);
      const input = str(args, 'input', false) ? resolve(str(args, 'input')) : '';
      const output = resolve(str(args, 'output'));
      const format = formatFor(str(args, 'format', false), output);
      const d = await startFrom(input, output, indexArg(args));
      const added = await addFigure(d.doc, type, settingsOf(args.settings));
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: input ? [input] : [] });
      const sb = shapeBox(d.doc.shapes.get(added.id)!);
      const n = (await drawnObjects(d.doc, false)).find((o) => o.kind === added.kind && Math.abs(o.box.x1 - sb.x1) < 0.5 && Math.abs(o.box.y1 - sb.y1) < 0.5)?.n;
      const text = [`Added a ${added.kind}${n ? ` (object #${n})` : ''} and wrote ${output} (${format}).`, ...[...added.notes, ...notes].map((x) => `Note: ${x}`)].join('\n');
      const pic = args.preview === false ? [] : await preview(d);
      return pic.length ? [{ type: 'text', text }, ...pic] : text;
    },
  },
  {
    name: 'set_stereo',
    title: 'Set a structure\'s chiral flag and stereo groups',
    description: 'Set the chiral flag (abs, rel, rac, or none to take it off) and the enhanced stereo groups of one structure in a drawing, as Chemistry ▸ Chiral Flag and Chemistry ▸ Stereo Group do, and save it. Each group is {"type": "abs"|"and"|"or"|"none", "group": number (for and/or), "atoms": [atom numbers counted from 1 in the structure\'s own order: the SMILES order for a structure drawn from SMILES] or "all" (its stereocenters, the default)}. Atoms that are not stereocenters are set anyway, with a note.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The drawing to change.' },
        index: INPUT_PROPS.index,
        structure: { type: 'integer', minimum: 1, description: 'Which structure of the drawing, counting from 1 (default 1).' },
        flag: { type: 'string', enum: ['abs', 'rel', 'rac', 'none'] },
        groups: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['abs', 'and', 'or', 'none'] }, group: { type: 'integer', minimum: 1 }, atoms: { type: ['array', 'string'], items: { type: 'integer', minimum: 1 } } }, required: ['type'] } },
        ...OUTPUT_PROPS,
      },
      required: ['input', 'output'],
    },
    async run(args) {
      const input = resolve(str(args, 'input'));
      const output = resolve(str(args, 'output'));
      const format = formatFor(str(args, 'format', false), output);
      const d = await readOne(input, indexArg(args));
      const done = await setStereo(d.doc, { structure: typeof args.structure === 'number' ? Math.floor(args.structure) : undefined, flag: typeof args.flag === 'string' ? args.flag : undefined, groups: args.groups });
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: [input] });
      return [...done, `Wrote ${output} (${format}).`, ...notes.map((x) => `Note: ${x}`)].join('\n');
    },
  },
  {
    name: 'save_drawing',
    title: 'Save a drawing in another format',
    description: `Save a drawing (one drawing of a file) in any format the app's Save As and Export write: ${OUT_FORMATS.map((f) => `${f.format} (${f.about})`).join('; ')}. "v3000" writes molfiles and SD files as V3000 even when V2000 could hold them; "chemdraw_objects" saves structures in PowerPoint and Word files as ChemDraw objects (double-click to open in ChemDraw) instead of pictures, as Settings ▸ General can.`,
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The drawing to save.' },
        index: INPUT_PROPS.index,
        ...OUTPUT_PROPS,
        v3000: { type: 'boolean', description: 'Molfiles and SD files as V3000 (default false: V2000 unless it can\'t hold the structure).' },
        chemdraw_objects: { type: 'boolean', description: 'PowerPoint and Word: structures as ChemDraw objects (default false: pictures).' },
        dpi: { type: 'number', minimum: 10, maximum: 2400, description: 'PNG only: dots per inch (default 300).' },
        background: { type: 'string', description: 'PNG only: a CSS color behind the drawing (default transparent).' },
      },
      required: ['input', 'output'],
    },
    async run(args) {
      const input = resolve(str(args, 'input'));
      const output = resolve(str(args, 'output'));
      const format = formatFor(str(args, 'format', false), output);
      const png: PngOptions = {};
      if (args.dpi !== undefined) { const n = Number(args.dpi); if (!(n >= 10 && n <= 2400)) throw new Error(`"dpi" must be a number from 10 to 2400, not ${JSON.stringify(args.dpi)}.`); png.dpi = n; }
      if (typeof args.background === 'string' && args.background.trim()) { png.background = args.background.trim(); await checkColor(png.background); }
      const d = await readOne(input, indexArg(args));
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: [input], png, v3000: args.v3000 === true, chemdrawObjects: args.chemdraw_objects === true });
      return [`Wrote ${output} (${format}${args.v3000 === true && (format === 'mol' || format === 'sdf') ? ', V3000' : ''}).`, ...notes.map((x) => `Note: ${x}`)].join('\n');
    },
  },
  {
    name: 'describe_objects',
    title: 'List the objects in a drawing',
    description: `List every object in a drawing (${IN_EXTENSIONS.join(', ')}) as the app selects them, each with its number, kind (a figure's kind such as "TLC plate", "energy diagram", "crystal structure"; "structure"; "text"; "arrow"; or a shape's kind such as "oval", "line", "picture", "chiral flag"), its box in points, its text, and what tells it apart (a figure's settings, a structure's atoms, formula, SMILES and stereo groups). A figure's parts are counted, not listed.`,
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The file.' }, index: INPUT_PROPS.index }, required: ['path'] },
    async run(args) {
      const path = resolve(str(args, 'path'));
      const d = await readOne(path, indexArg(args));
      return JSON.stringify({ name: d.name, objects: await drawnObjects(d.doc) }, null, 1);
    },
  },
  {
    name: 'compare_drawings',
    title: 'Compare a drawing with a copy another program saved',
    description: 'Compare an original drawing with a copy another program saved again (ChemDraw, PowerPoint, Word, or Chemweave itself), object by object: each object of the original is the same, changed (moved, resized, its text or settings: the reasons are given), changed kind (in its place the copy has objects of other kinds: a TLC plate that came back as loose ovals and lines, a crystal structure as a plain picture), or lost; objects only the copy has are added. Places are compared after taking off how far the copy as a whole moved. Gives a summary in words and every row as JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        original: { type: 'string', description: 'The file as it was written first.' },
        copy: { type: 'string', description: 'The file another program saved from it.' },
        original_index: { type: 'integer', minimum: 0, description: 'Which drawing of the original, by its place in the file counting from 0, as read_drawing lists it (default 0).' },
        copy_index: { type: 'integer', minimum: 0, description: 'Which drawing of the copy (a record, a slide, a Word figure), by its place in the file counting from 0 (default 0).' },
        tolerance: { type: 'number', minimum: 0, description: 'How far, in points, an object may move or change size and still be the same (default 3).' },
        all: { type: 'boolean', description: 'List the objects that are the same too (default false).' },
      },
      required: ['original', 'copy'],
    },
    async run(args) {
      const a = resolve(str(args, 'original')), b = resolve(str(args, 'copy'));
      const da = await readOne(a, indexArg(args, 'original_index'), 'original_index');
      const db = await readOne(b, indexArg(args, 'copy_index'), 'copy_index');
      const tol = typeof args.tolerance === 'number' && args.tolerance >= 0 ? args.tolerance : 3;
      const r = await compareDrawings(da, db, tol);
      return [compareText(r, a, b, args.all === true), '', JSON.stringify(args.all === true ? r : { ...r, rows: r.rows.filter((x) => x.status !== 'same') }, null, 1)].join('\n');
    },
  },
  {
    name: 'build_sampler',
    title: 'Write the CDXML and figure samplers',
    description: 'Write test files into a folder: the CDXML sampler (cdxml-sampler.cdxml: every object of the CDX and CDXML specification and every value its property pages list, built from the specification), and the figure sampler (figure-<type>.cdxml for each figure type add_figure makes, and figure-sampler.cdxml with all of them). "split" also writes each section of the CDXML sampler in a file of its own; "cdx" writes each file as CDX beside it.',
    inputSchema: {
      type: 'object',
      properties: {
        output_dir: { type: 'string', description: 'The folder to write into (made if it isn\'t there).' },
        which: { type: 'string', enum: ['all', 'cdxml', 'figures'], description: 'Which sampler (default all).' },
        split: { type: 'boolean', description: 'Each CDXML sampler section in its own file too (default false).' },
        cdx: { type: 'boolean', description: 'Each file as CDX too (default false).' },
        overwrite: { type: 'boolean', description: 'Replace files there (default false).' },
      },
      required: ['output_dir'],
    },
    async run(args) {
      const dir = resolve(str(args, 'output_dir'));
      const which = args.which === 'cdxml' || args.which === 'figures' ? args.which : 'all';
      const wrote = await writeSamplers(dir, { which, split: args.split === true, cdx: args.cdx === true, overwrite: args.overwrite === true });
      return `Wrote ${wrote.length} file${wrote.length === 1 ? '' : 's'} in ${dir}:\n${wrote.map((w) => `- ${w.split(/[\\/]/).pop()}`).join('\n')}`;
    },
  },
];

/** What the server's instructions say about these tools. */
export const FIGURE_INSTRUCTIONS = 'For building test files and checking round trips: add_figure makes the app\'s own figure objects (TLC plates, gels, MO and energy diagrams, torsion charts, Newman projections, crystal structures, equations, charts); set_stereo sets chiral flags and stereo groups; save_drawing saves in any format the app writes, V3000 molfiles and PowerPoint and Word files too; describe_objects lists a drawing\'s objects; compare_drawings says which objects a copy saved by another program kept, changed, flattened (changed kind), lost or added; build_sampler writes the CDXML and figure samplers. Each writes a new file, so they chain: add_figure, save_drawing as CDX, another program saves it, compare_drawings.';

// ------------------------------------------------------------------ the command line

/** The command-line commands added here, and their help. */
export const FIGURE_COMMANDS = ['figure', 'stereo', 'save', 'objects', 'compare', 'sampler'];

export const FIGURE_HELP = `  chemweave figure <type> [<settings JSON or .json file>] -o <file> [--input <file>] [--force]
      Add a figure object (${FIGURE_TYPES.map((f) => f.type).join(', ')}) to a new drawing or to
      --input's, and save it. The settings are as the MCP tool add_figure takes them.
  chemweave stereo <file> -o <file> [--flag abs|rel|rac|none] [--groups <JSON>] [--structure <n>]
      Set a structure's chiral flag and enhanced stereo groups ([{"type": "and", "group": 1,
      "atoms": [2, 5]}]; atom numbers from 1 in the structure's order).
  chemweave save <file> -o <file> [--to <format>] [--v3000] [--chemdraw-objects] [--force]
      Save one drawing in any format written here (pptx and docx too), V3000 molfiles on request.
  chemweave objects <file> [--json]
      List the drawing's objects: figures, structures, text, arrows and shapes, with their boxes.
  chemweave compare <original> <copy> [--tolerance <points>] [--json]
      Compare a drawing with a copy another program saved: each object the same, changed,
      changed kind, lost or added. Exit code 1 when anything differs.
  chemweave sampler --out-dir <folder> [--which all|cdxml|figures] [--split] [--cdx] [--force]
      Write the CDXML sampler and the figure sampler.
`;

/** The options these commands take beyond the others (for node:util's parseArgs). */
export const FIGURE_OPTIONS = {
  input: { type: 'string', short: 'i' }, flag: { type: 'string' }, groups: { type: 'string' }, structure: { type: 'string' },
  tolerance: { type: 'string' }, which: { type: 'string' }, split: { type: 'boolean' }, cdx: { type: 'boolean' },
  v3000: { type: 'boolean' }, 'chemdraw-objects': { type: 'boolean' },
} as const;

/** The options as parseArgs gives them. */
export interface FigureOpts {
  output?: string; to?: string; 'out-dir'?: string; force?: boolean; json?: boolean; input?: string; flag?: string; groups?: string; structure?: string;
  tolerance?: string; which?: string; split?: boolean; cdx?: boolean; v3000?: boolean; 'chemdraw-objects'?: boolean;
}

const log = (s: string) => process.stderr.write(s + '\n');

/** Run one of these commands; the exit code (2 for a command given wrongly). */
export async function runFigureCommand(command: string, rest: string[], v: FigureOpts): Promise<number> {
  const usage = (m: string) => { log(m); return 2; };
  const output = v.output ? resolve(v.output) : '';
  const needOut = () => { if (!output || v.output === '-') throw new Error('Give the file to write with -o.'); };
  try {
    switch (command) {
      case 'figure': {
        const [type, settings] = rest;
        if (!type || !isFigureType(type.toLowerCase())) return usage(`Give the figure type: ${FIGURE_TYPES.map((f) => f.type).join(', ')}.`);
        needOut();
        let s: Args = {};
        if (settings) s = settingsOf(/\.json$/i.test(settings) ? new TextDecoder().decode(await readBytes(settings)) : settings);
        const input = v.input ? resolve(v.input) : '';
        const d = await startFrom(input, output, 0);
        const added = await addFigure(d.doc, type.toLowerCase() as FigureType, s);
        const format = formatFor(v.to ?? '', output);
        const notes = await saveTo(d, output, format, { overwrite: !!v.force, inputs: input ? [input] : [] });
        log(`Added a ${added.kind}; wrote ${output}`);
        for (const n of [...added.notes, ...notes]) log(`  Note: ${n}`);
        return 0;
      }
      case 'stereo': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to change.');
        needOut();
        const input = resolve(file);
        const d = await readOne(input);
        let groups: unknown;
        if (v.groups) { try { groups = JSON.parse(v.groups); } catch { return usage('--groups must be JSON: [{"type": "and", "group": 1, "atoms": [2, 5]}].'); } }
        const done = await setStereo(d.doc, { structure: v.structure ? Number(v.structure) : undefined, flag: v.flag, groups });
        const notes = await saveTo(d, output, formatFor(v.to ?? '', output), { overwrite: !!v.force, inputs: [input] });
        for (const x of done) log(x);
        log(`Wrote ${output}`);
        for (const n of notes) log(`  Note: ${n}`);
        return 0;
      }
      case 'save': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to save.');
        needOut();
        const input = resolve(file);
        const d = await readOne(input);
        const format = formatFor(v.to ?? '', output);
        const notes = await saveTo(d, output, format, { overwrite: !!v.force, inputs: [input], v3000: !!v.v3000, chemdrawObjects: !!v['chemdraw-objects'] });
        log(`Wrote ${output}`);
        for (const n of notes) log(`  Note: ${n}`);
        return 0;
      }
      case 'objects': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to list.');
        const d = await readOne(resolve(file));
        const objects = await drawnObjects(d.doc);
        if (v.json) { process.stdout.write(JSON.stringify({ name: d.name, objects }, null, 2) + '\n'); return 0; }
        for (const o of objects) {
          const b = o.box;
          process.stdout.write(`#${o.n} ${o.kind} at ${b.x1}, ${b.y1} to ${b.x2}, ${b.y2}${o.text ? `: ${o.text}` : ''}${o.details && Object.keys(o.details).length ? ` ${JSON.stringify(o.details)}` : ''}\n`);
        }
        return 0;
      }
      case 'compare': {
        const [a, b] = rest;
        if (!a || !b) return usage('Give the original and the copy to compare.');
        const tol = v.tolerance === undefined ? 3 : Number(v.tolerance);
        if (!Number.isFinite(tol) || tol < 0) return usage(`--tolerance must be a number of points, not "${v.tolerance}".`);
        const r = await compareDrawings(await readOne(resolve(a)), await readOne(resolve(b)), tol);
        process.stdout.write((v.json ? JSON.stringify(r, null, 2) : compareText(r, a, b)) + '\n');
        return r.summary.changed + r.summary['changed kind'] + r.summary.lost + r.summary.added ? 1 : 0;
      }
      case 'sampler': {
        const dir = v['out-dir'];
        if (!dir) return usage('Give the folder to write into with --out-dir.');
        const which = v.which === 'cdxml' || v.which === 'figures' ? v.which : v.which === undefined || v.which === 'all' ? 'all' : null;
        if (!which) return usage('--which is all, cdxml or figures.');
        const wrote = await writeSamplers(resolve(dir), { which, split: !!v.split, cdx: !!v.cdx, overwrite: !!v.force });
        for (const w of wrote) log(`Wrote ${w}`);
        return 0;
      }
    }
    return usage(`"${command}" is not a command. Run chemweave --help for the list.`);
  } catch (e) {
    const m = (e as Error).message;
    // (a file there already is a command given wrongly, as for convert and draw)
    if (/ already exists\. Pass "overwrite": true to replace it\.$/.test(m)) return usage(m.replace(/\. Pass "overwrite": true to replace it\.$/, ' (use --force to replace it).'));
    log(m);
    return 1;
  }
}
