// The MCP tools and command-line commands for building test files and checking round trips:
// add a figure object to a drawing, set a structure's chiral flag and stereo groups, save a
// drawing in any format the app writes (V3000 molfiles, PowerPoint and Word too), list a
// drawing's objects, compare a drawing with a copy another program saved, and write the samplers.
// Each reads a drawing from a file (or starts an empty one) and writes a new file, so a tester can
// chain them: add a figure, save it as CDX, have ChemDraw save it again, compare.

import { plainText } from './plain-text';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Doc } from '../model';
import { cdxmlToCdx } from '../io/cdx';
import { insertDrawing } from '../io/clipboard';
import { OUT_FORMATS, IN_EXTENSIONS, asWordShows, writeDrawing, type OutFormat, type Drawing, type Written, type WriteOptions } from './ops';
import { writeNew, FileExists, extensionNote } from './files';
import { type PngOptions } from './png';
import { addFigure, setStereo, isFigureType, figureKind, FIGURE_TYPES, type Added, type FigureType } from './figures';
import { figureAtoms } from './figure-kind';
import { marksOf } from '../chem/pins';
import { structureDoc } from '../sheet/structure-doc';
import { installDom } from './engine';
import { drawingObjects, compareDrawings, type CompareResult } from './compare';
import { STEREO_PROPS, view, pngArgs, readInput, recordAt, recordNote, indexGiven, str, outFormat, formatNamed, wholeArg, type Content } from './tool-args';
import { samplerCdxml, sections as samplerSections } from '../../scripts/samplers/cdxml-sampler';
import { said } from '../error-text';

type Args = Record<string, unknown>;

/** An MCP tool, as mcp.ts lists and calls them. */
export interface FigureTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Args): Promise<string | Content[]>;
}

// ------------------------------------------------------------------ files in and out

/**
 * One drawing of a file by its index (`key`), as read_drawing numbers them (a record of an SD or
 * SMILES file, a slide, a Word figure), with a note when the file holds several and none was asked for.
 */
export async function readOne(path: string, args: Args = {}, key = 'index'): Promise<{ d: Drawing; notes: string[] }> {
  const { d, total, notes } = await recordAt(path, args, key);
  return { d, notes: [...notes, ...recordNote(path, total, indexGiven(args, key), key)] };
}

/** The drawing to work on: read from `input`, or a new empty one (named after the output). */
async function startFrom(input: string, output: string, args: Args): Promise<{ d: Drawing; notes: string[] }> {
  if (input) return readOne(input, args);
  if (indexGiven(args)) throw new Error('"index" chooses a drawing of "input", and no "input" was given.');
  const doc = new Doc();
  const stem = output === '-' ? '' : (output.split(/[\\/]/).pop() ?? '').replace(/\.[^.]+$/, '');
  return { d: { name: stem || 'drawing', doc }, notes: [] };
}

/**
 * Add a figure to a drawing read from a file. A Newman projection or torsion chart brings a structure
 * of its own: a drawing that was one record of a structure file (one compound, with its data fields
 * and atom numbers) then holds two: SD and SMILES files get a record for each, the first as it was.
 */
async function addTo(d: Drawing, type: FigureType, settings: Args): Promise<Added> {
  // (a figure flipped in Word: only what is in it is turned over, not what is added)
  Object.assign(d, asWordShows(d, true));
  const had = new Set(d.doc.atoms.keys());
  if (!had.size || !d.record || (type !== 'newman' && type !== 'torsion')) return addFigure(d.doc, type, settings);
  // (the record as it is, for SD and SMILES files, which hold one record for each compound)
  const before = structureDoc(d.doc.contents(), d.doc.style), shapes = new Set(d.doc.shapes.keys());
  // (numbered by its own copy too: the drawing gets the figure's atoms)
  const record: Drawing = { ...d, doc: before, ...(d.numbered?.doc === d.doc ? { numbered: { ...d.numbered, doc: before } } : {}) };
  const added = await addFigure(d.doc, type, settings);
  const doc = structureDoc(d.doc.contents(), d.doc.style);
  // (nor the first compound's chiral flag, which would be taken for this one's)
  const gone = new Set([...figureAtoms(doc), ...had]);
  doc.bulk(() => { for (const id of [...shapes, ...marksOf(doc, gone)]) if (doc.shapes.has(id)) doc.removeShape(id); for (const id of [...figureAtoms(doc), ...had]) if (doc.atoms.has(id)) doc.removeAtom(id); });
  for (const k of ['record', 'fields', 'numbered', 'numbering'] as const) delete d[k];
  d.each = doc.atoms.size ? [record, { name: `${type === 'newman' ? 'Newman projection' : 'Torsion chart'} structure`, doc, record: true }] : [record];
  return added;
}

export type SaveOptions = WriteOptions & { png?: PngOptions };

/** A drawing in a format, with the app's writers (V3000 and Office options as Save As has them). */
export async function writeAs(d: Drawing, format: OutFormat, o: SaveOptions = {}): Promise<Written> {
  const notes: string[] = [];
  if (o.v3000 && format !== 'mol' && format !== 'sdf' && format !== 'rxn') notes.push('V3000 changes only molfiles, SD and RXN files');
  if (o.chemdrawObjects && format !== 'pptx' && format !== 'docx') notes.push('ChemDraw objects are only for PowerPoint and Word files');
  if (format !== 'png' && (o.png?.dpi !== undefined || o.png?.background)) notes.push(`dpi and background change only PNG pictures, not ${format} files`);
  const w = await writeDrawing(d, format, o.png ?? {}, { v3000: o.v3000, chemdrawObjects: o.chemdrawObjects });
  return { data: w.data, notes: [...w.notes, ...notes] };
}

/** Write a drawing to `output` (never over `inputs`, nor over a file there unless `overwrite`); the notes. */
export async function saveTo(d: Drawing, output: string, format: OutFormat, o: SaveOptions & { overwrite: boolean; inputs: string[] }): Promise<string[]> {
  const w = await writeAs(d, format, o);
  try {
    await writeNew(output, w.data, { overwrite: o.overwrite, inputs: o.inputs });
  } catch (e) {
    throw e instanceof FileExists ? said`${output} already exists. Pass "overwrite": true to replace it.` : e;
  }
  return [...w.notes, ...extensionNote(output, format)];
}

const settingsOf = (v: unknown): Args => {
  if (v === undefined || v === null) return {};
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('"settings" must be an object (or its JSON text).'); }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('"settings" must be an object.');
  return v as Args;
};

/** A tolerance in points: a number of 0 or more (given as text too), 3 when left out. */
function toleranceArg(v: unknown): number {
  if (v === undefined || v === null || v === '') return 3;
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`"tolerance" must be a number of points, 0 or more, not ${JSON.stringify(v)}.`);
  return n;
}

/** "a" or "an" before a figure's kind, as it is said ("an energy diagram", "an MO diagram", "a TLC plate"). */
export const article = (kind: string) => (/^([aeio]|MO\b)/i.test(kind) ? 'an' : 'a');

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
  mo: { atoms: ['N', 'N'], pictures: true },
  energy: { levels: [{ label: 'SM', energy: 0 }, { label: 'TS‡', energy: 22 }, { label: 'P', energy: -8 }] },
  torsion: { smiles: 'CCCC', step: 15 },
  newman: { smiles: 'CCCC', dihedral: 180 },
  crystal: { cif: SAMPLE_CIF },
  equation: { tex: 'K_{eq} = \\frac{[B]}{[A]}' },
  chart: { kind: 'column', data: [['Catalyst', 'Yield (%)'], ['A', 78], ['B', 85], ['C', 62]] },
};

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

export const SAMPLERS = ['all', 'cdxml', 'figures'] as const;
export type Sampler = (typeof SAMPLERS)[number];

/** Which sampler, as asked ("all" when left out), or a plain error. */
export function samplerArg(v: unknown): Sampler {
  if (v === undefined || v === null || v === '') return 'all';
  const hit = SAMPLERS.find((x) => x === String(v).toLowerCase());
  if (!hit) throw new Error(`"which" is ${SAMPLERS.join(', ')}, not ${JSON.stringify(v)}.`);
  return hit;
}

/**
 * Write the samplers into a folder: the CDXML sampler (every object and listed value of the CDX
 * and CDXML format, built from the specification), and the figure sampler (one drawing of each
 * figure type, made here, and all of them in one drawing). With `split`, each of the CDXML
 * sampler's sections in a file of its own as well; with `cdx`, each file as CDX beside it. Every
 * file is checked first, so a file there (without `overwrite`) stops the run before any is written.
 */
export async function writeSamplers(dir: string, o: { which: Sampler; split?: boolean; cdx?: boolean; overwrite: boolean; notes?: string[] }): Promise<string[]> {
  installDom();
  // what is written: each file's name and how its CDXML is made
  const files: { stem: string; xml: () => Promise<string> }[] = [];
  if (o.which !== 'figures') {
    files.push({ stem: 'cdxml-sampler', xml: async () => samplerCdxml() });
    if (o.split) for (const [i, [title]] of samplerSections.entries()) files.push({ stem: `cdxml-sampler-${String(i + 1).padStart(2, '0')}-${slug(title)}`, xml: async () => samplerCdxml((_t, j) => j === i) });
  }
  if (o.which !== 'cdxml') {
    // (each figure made once: its own file, and a copy of it in the drawing that holds them all)
    const all = new Doc();
    let y = 36;
    const made = new Map<FigureType, Doc>();
    const one = async (t: FigureType) => {
      let d = made.get(t);
      if (!d) {
        d = new Doc();
        await addFigure(d, t, SAMPLE_FIGURES[t]);
        made.set(t, d);
        const b = d.bounds();
        if (b) {
          insertDrawing(all, d, { x: 36 + (b.x2 - b.x1) / 2, y: y + (b.y2 - b.y1) / 2 }, 'Sampler');
          y += b.y2 - b.y1 + 2 * all.style.bondLength;
        }
      }
      return d;
    };
    for (const f of FIGURE_TYPES) files.push({ stem: `figure-${f.type}`, xml: async () => String((await writeDrawing({ name: `figure-${f.type}`, doc: await one(f.type) }, 'cdxml')).data) });
    files.push({ stem: 'figure-sampler', xml: async () => { for (const f of FIGURE_TYPES) await one(f.type); return String((await writeDrawing({ name: 'figure-sampler', doc: all }, 'cdxml')).data); } });
  }
  const names = files.flatMap((f) => [`${f.stem}.cdxml`, ...(o.cdx ? [`${f.stem}.cdx`] : [])]);
  if (!o.overwrite) {
    const there = names.filter((n) => existsSync(join(dir, n)));
    if (there.length) throw Object.assign(new Error(`${there.length === 1 ? `${join(dir, there[0])} already exists` : `${there.length} of the files are in ${dir} already (${there.slice(0, 5).join(', ')}${there.length > 5 ? '…' : ''})`}. Pass "overwrite": true to replace ${there.length === 1 ? 'it' : 'them'}. Nothing was written.`), { code: 'EEXIST' });
  }
  const wrote: string[] = [];
  const put = async (name: string, data: string | Uint8Array) => {
    const path = join(dir, name);
    try {
      await writeNew(path, data, { overwrite: o.overwrite, inputs: [] });
    } catch (e) {
      throw e instanceof FileExists ? said`${path} already exists. Pass "overwrite": true to replace it.` : e;
    }
    wrote.push(path);
  };
  for (const f of files) {
    const xml = await f.xml();
    await put(`${f.stem}.cdxml`, xml);
    if (o.cdx) {
      const told: string[] = [];
      await put(`${f.stem}.cdx`, cdxmlToCdx(xml, told));
      if (o.notes) for (const n of told) { const line = `${f.stem}.cdx: ${n}`; if (!o.notes.includes(line)) o.notes.push(line); }
    }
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
  ...STEREO_PROPS,
  output: { type: 'string', description: 'The file to write; its extension gives the format unless "format" is given.' },
  format: { type: 'string', enum: FORMATS() },
  overwrite: { type: 'boolean', description: 'Replace the output file if it exists (default false). The input file is never replaced.' },
};
const INPUT_PROPS = {
  input: { type: 'string', description: `A drawing to start from (${IN_EXTENSIONS.join(', ')}); left out, a new empty drawing.` },
  index: { type: ['integer', 'string'], minimum: 0, description: 'For an input of several drawings (an SD or SMILES file\'s records, a PowerPoint file\'s slides, a Word file\'s figures): which one, by its place in the file counting from 0, as read_drawing lists it (default 0).' },
};

const SETTINGS_HELP = 'Settings by type (all optional unless said): '
  + 'tlc {"lanes": [{"label", "spots": [Rf, or {"rf", "strength": "faint"|"strong", "spot_size": "small"|"large", "streak": true, "color"}]}], "solvent", "stain": "pencil"|"uv"|"kmno4"|"anisaldehyde"|"cam"|"pma"|"vanillin"|"ninhydrin"|"iodine", "show_rf", "lines", "width", "height"}; '
  + 'gel {"lanes": [{"label", "bands": [size, or {"size", "strength"}], "ladder": true|"1kb"|"100bp"|"protein"}], "unit": "bp"|"kb"|"kDa", "dye": "etbr"|"sybr"|"inverted"|"coomassie"|"silver", "note"}. DNA markers are converted to the gel unit. Use a separate gel for protein markers. '
  + 'mo {"atoms": ["N", "N"]} or {"molecule": "H2O"|"NH3"|"CO2"|"BF3"…} or {"levels": [{"column": "left"|"middle"|"right", "label", "energy" (0 bottom to 1 top, or any units), "orbitals", "electrons", "from"}], "titles": [left, middle, right]}, "electrons", "pictures" (true: orbital lobe pictures beside the levels; not with "molecule"), "picture_phases": "shaded"|"solid"|"color"|"outline", "picture_shading": "line"|"matte"|"glossy"; '
  + 'energy {"levels": [{"label", "energy"}]} or {"paths": [{"name", "color" (a name or "#rrggbb"), "levels": [...]}]}, "quantity" ("ΔG"), "unit" ("kcal/mol"), "style": "levels"|"curve", "barrier", "overall", "theory"; '
  + 'torsion {"smiles" (required; at most 40 atoms other than hydrogen), "bond": [front, back] different whole atom numbers from 1 in the SMILES (default: the first inner single bond), "step" (degrees that divide 360, 10 by default), "points": [{"phi", "energy"}] to fit energies from another program (each angle once; in "unit", kcal/mol by default), "unit", "insets", "names"}; '
  + 'newman {"smiles" (required; at most 40 atoms other than hydrogen), "bond": [front, back] as for torsion, "dihedral" (degrees between the largest groups; default: the most stable conformer), "kind": "newman"|"sawhorse", "conformer"}; '
  + 'crystal {"cif" (its text) or "cif_path", "block", "style": "ortep"|"ball"|"stick"|"fill"|"wire", "hydrogens", "labels", "width", "height"}; '
  + 'equation {"tex" (required), "size", "font", "color"} (in the app, equations go on slides, designs and documents; in a drawing it is a picture that keeps its LaTeX); '
  + 'chart {"kind": "column"|"bar"|"line"|"area"|"scatter"|"pie"|"combo"|"histogram"|"box"|"bubble"|"radar", "data": [[header…], [row…]…], "title", "x_title", "y_title", "y2_title" (combo), "width", "height"; each kind starts with the axis titles Insert ▸ Chart gives it}. '
  + 'Any type: "at": {"x", "y"}, the figure\'s top left corner in points (default: below what is drawn).';

const NOTE = (notes: string[]) => notes.map((x) => `Note: ${x}`);

export const FIGURE_TOOLS: FigureTool[] = [
  {
    name: 'add_figure',
    title: 'Add a figure object to a drawing',
    description: `Add a figure object to a drawing (or a new one) and save it, made by the same code as the app's Insert commands, so it is the object the app makes (a TLC plate is a TLC plate, not loose shapes). Types: ${TYPES}. ${SETTINGS_HELP} Torsion charts and Newman projections use the MMFF94s+ force field (the 3-D engine is in the app only), and stop after a minute. The answer says the new object's kind and number (as describe_objects lists it), and shows a picture unless "preview" is false.`,
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: FIGURE_TYPES.map((f) => f.type) },
        settings: { type: ['object', 'string'], description: 'The figure\'s settings (see the description), or their JSON text.' },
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
      const format = outFormat(args, output);
      const { d, notes: readNotes } = await startFrom(input, output, args);
      const added = await addTo(d, type, settingsOf(args.settings));
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: [...(input ? [input] : []), ...added.read] });
      const n = objectNumber(d, added.id);
      const text = [`Added ${article(added.kind)} ${added.kind}${n ? ` (object #${n})` : ''} and wrote ${output} (${format}).`, ...NOTE([...readNotes, ...added.notes, ...notes])].join('\n');
      const pic = args.preview === false ? [] : await view(d);
      return pic.length ? [{ type: 'text', text }, ...pic] : text;
    },
  },
  {
    name: 'set_stereo',
    title: 'Set a structure\'s chiral flag and stereo groups',
    description: 'Set the chiral flag (abs, rel, rac, or none to take it off) and the enhanced stereo groups of one structure in a drawing, as the app\'s Chiral Flag and Stereo Group commands do (Chemistry menu, Stereo), and save it. Each group is {"type": "abs"|"and"|"or"|"none", "group": number (for and/or), "atoms": [atom numbers counted from 1 in the file\'s own atom order: the SMILES order for a structure drawn from SMILES; a 3-D molfile\'s hydrogen atoms are not counted] or "all" (its stereocenters, the default)}; an atom goes in one group only. Atoms that are not stereocenters are set anyway, with a note.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The drawing to change.' },
        index: INPUT_PROPS.index,
        structure: { type: ['integer', 'string'], minimum: 1, description: 'Which structure of the drawing, counting from 1 (default 1): the "structure" number read_drawing gives each one.' },
        flag: { type: 'string', enum: ['abs', 'rel', 'rac', 'none'] },
        groups: { type: ['array', 'string'], description: 'The groups, or their JSON text.', items: { type: 'object', properties: { type: { type: 'string', enum: ['abs', 'and', 'or', 'none'] }, group: { type: ['integer', 'string'], minimum: 1 }, atoms: { type: ['array', 'string'], items: { type: ['integer', 'string'], minimum: 1 } } }, required: ['type'] } },
        ...OUTPUT_PROPS,
      },
      required: ['input', 'output'],
    },
    async run(args) {
      const input = resolve(str(args, 'input'));
      const output = resolve(str(args, 'output'));
      const format = outFormat(args, output);
      const { d, notes: readNotes } = await readOne(input, args);
      const done = await setStereo(Object.assign(d, asWordShows(d, true)).doc, { structure: args.structure, flag: args.flag, groups: args.groups });
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: [input] });
      return [...done, `Wrote ${output} (${format}).`, ...NOTE([...readNotes, ...notes])].join('\n');
    },
  },
  {
    name: 'save_drawing',
    title: 'Save a drawing in another format',
    description: `Save a drawing (one drawing of a file) in any format the app's Save As and Export write: ${OUT_FORMATS.map((f) => `${f.format} (${f.about})`).join('; ')}. "v3000" writes molfiles, SD and RXN files as V3000 even when V2000 could hold them (each SD record keeps its name and data fields); "chemdraw_objects" saves structures in PowerPoint and Word files as ChemDraw objects (double-click to open in ChemDraw) instead of pictures, as Edit ▸ Settings ▸ Documents, Sheets and Export can.`,
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The drawing to save.' },
        index: INPUT_PROPS.index,
        ...OUTPUT_PROPS,
        v3000: { type: 'boolean', description: 'Molfiles, SD and RXN files as V3000 (default false: V2000 unless it can\'t hold the structure).' },
        chemdraw_objects: { type: 'boolean', description: 'PowerPoint and Word: structures as ChemDraw objects (default false: pictures).' },
        dpi: { type: ['number', 'string'], minimum: 10, maximum: 2400, description: 'PNG only: dots per inch (default 300).' },
        background: { type: 'string', description: 'PNG only: a CSS color behind the drawing, such as "white" (default transparent).' },
      },
      required: ['input', 'output'],
    },
    async run(args) {
      const input = resolve(str(args, 'input'));
      const output = resolve(str(args, 'output'));
      const format = outFormat(args, output);
      const png = await pngArgs(args);
      const { d, notes: readNotes } = await readOne(input, args);
      const notes = await saveTo(d, output, format, { overwrite: args.overwrite === true, inputs: [input], png, v3000: args.v3000 === true, chemdrawObjects: args.chemdraw_objects === true });
      return [`Wrote ${output} (${format}${args.v3000 === true && (format === 'mol' || format === 'sdf' || format === 'rxn') ? ', V3000' : ''}).`, ...NOTE([...readNotes, ...notes])].join('\n');
    },
  },
  {
    name: 'describe_objects',
    title: 'List the objects in a drawing',
    description: `List every object in a drawing (${IN_EXTENSIONS.join(', ')}) as the app selects them, each with its number, kind (a figure's kind such as "TLC plate", "energy diagram", "crystal structure"; "structure"; "text"; "arrow"; or a shape's kind such as "oval", "line", "picture", "chiral flag"), its box in points, its text, and what tells it apart (a figure's settings, a structure's atoms, formula, SMILES, stereo groups and chiral flag, an arrow's heads, a shape's fill and line, a picture's content). A figure's parts are counted, not listed.`,
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'The file.' }, index: INPUT_PROPS.index }, required: ['path'] },
    async run(args) {
      const path = resolve(str(args, 'path'));
      const { d, notes } = await readOne(path, args);
      const objects = await drawingObjects(d, notes);
      return JSON.stringify({ name: d.name, ...(notes.length ? { note: notes.join(' ') } : {}), objects }, null, 1);
    },
  },
  {
    name: 'compare_drawings',
    title: 'Compare a drawing with a copy another program saved',
    description: 'Compare an original drawing with a copy another program saved again (ChemDraw, PowerPoint, Word, or Chemweave itself), object by object: each object of the original is the same, changed (moved, resized, rotated, its text, settings or style: the reasons are given), changed kind (in its place the copy has objects of other kinds: a TLC plate that came back as loose ovals and lines, a crystal structure as a plain picture), or lost; objects only the copy has are added. Places are compared after taking off how far the copy as a whole moved. Gives a summary in words and every row as JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        original: { type: 'string', description: 'The file as it was written first.' },
        copy: { type: 'string', description: 'The file another program saved from it.' },
        original_index: { type: ['integer', 'string'], minimum: 0, description: 'Which drawing of the original, by its place in the file counting from 0, as read_drawing lists it (default 0).' },
        copy_index: { type: ['integer', 'string'], minimum: 0, description: 'Which drawing of the copy (a record, a slide, a Word figure), by its place in the file counting from 0 (default 0).' },
        tolerance: { type: ['number', 'string'], minimum: 0, description: 'How far, in points, an object may move or change size and still be the same (default 3).' },
        all: { type: 'boolean', description: 'List the objects that are the same too (default false).' },
      },
      required: ['original', 'copy'],
    },
    async run(args) {
      const a = resolve(str(args, 'original')), b = resolve(str(args, 'copy'));
      const tol = toleranceArg(args.tolerance);
      const da = await readOne(a, args, 'original_index');
      const db = await readOne(b, args, 'copy_index');
      const r = await compareDrawings(da.d, db.d, tol);
      const notes = NOTE([...da.notes, ...db.notes, ...r.notes]);
      return [compareText(r, a, b, args.all === true), ...notes, '', JSON.stringify(args.all === true ? r : { ...r, rows: r.rows.filter((x) => x.status !== 'same') }, null, 1)].join('\n');
    },
  },
  {
    name: 'build_sampler',
    title: 'Write the CDXML and figure samplers',
    description: 'Write test files into a folder: the CDXML sampler (cdxml-sampler.cdxml: every object of the CDX and CDXML specification and every value its property pages list, built from the specification), and the figure sampler (figure-<type>.cdxml for each figure type add_figure makes, and figure-sampler.cdxml with all of them). "split" also writes each section of the CDXML sampler in a file of its own; "cdx" writes each file as CDX beside it. Without "overwrite", nothing is written when any of the files is there already.',
    inputSchema: {
      type: 'object',
      properties: {
        output_dir: { type: 'string', description: 'The folder to write into (made if it isn\'t there).' },
        which: { type: 'string', enum: [...SAMPLERS], description: 'Which sampler (default all).' },
        split: { type: 'boolean', description: 'Each CDXML sampler section in its own file too (default false).' },
        cdx: { type: 'boolean', description: 'Each file as CDX too (default false).' },
        overwrite: { type: 'boolean', description: 'Replace files there (default false).' },
      },
      required: ['output_dir'],
    },
    async run(args) {
      const dir = resolve(str(args, 'output_dir'));
      const notes: string[] = [];
      const wrote = await writeSamplers(dir, { which: samplerArg(args.which), split: args.split === true, cdx: args.cdx === true, overwrite: args.overwrite === true, notes });
      return `Wrote ${wrote.length} file${wrote.length === 1 ? '' : 's'} in ${dir}:\n${wrote.map((w) => `- ${w.split(/[\\/]/).pop()}`).join('\n')}${notes.length ? `\nNotes:\n${notes.map((n) => `- ${n}`).join('\n')}` : ''}`;
    },
  },
];

/**
 * The number describe_objects gives a figure just added: describe_objects lists the figures and
 * frames first, in the order the drawing holds its shapes, so it is the shape's place among them
 * (found by its id, so two figures of one kind at one place are told apart).
 */
function objectNumber(d: Drawing, id: number): number | undefined {
  let n = 0;
  for (const s of d.doc.shapes.values()) {
    if (!figureKind(s) && !s.frame) continue;
    n++;
    if (s.id === id) return n;
  }
  return undefined;
}

/** What the server's instructions say about these tools. */
export const FIGURE_INSTRUCTIONS = 'For building test files and checking round trips: add_figure makes the app\'s own figure objects (TLC plates, gels, MO and energy diagrams, torsion charts, Newman projections, crystal structures, equations, charts); set_stereo sets chiral flags and stereo groups; save_drawing saves in any format the app writes, V3000 molfiles and PowerPoint and Word files too; describe_objects lists a drawing\'s objects; compare_drawings says which objects a copy saved by another program kept, changed, flattened (changed kind), lost or added; build_sampler writes the CDXML and figure samplers. Each writes a new file, so they chain: add_figure, save_drawing as CDX, another program saves it, compare_drawings.';

// ------------------------------------------------------------------ the command line

/** The command-line commands added here, and their help. */
export const FIGURE_COMMANDS = ['figure', 'stereo', 'save', 'objects', 'compare', 'sampler'];

export const FIGURE_HELP = `  chemweave figure <type> [<settings JSON or .json file>] -o <file> [--input <file>] [--index <n>]
      [--to <format>] [--force] (and save's options)
      Add a figure object (${FIGURE_TYPES.map((f) => f.type).join(', ')}) to a new drawing or to
      --input's, and save it. The settings are as the MCP tool add_figure takes them.
  chemweave stereo <file> -o <file> [--flag abs|rel|rac|none] [--groups <JSON>] [--structure <n>]
      [--index <n>] [--to <format>] [--force] (and save's options)
      Set a structure's chiral flag and enhanced stereo groups ([{"type": "and", "group": 1,
      "atoms": [2, 5]}]; atom numbers from 1 in the file's atom order;
      a 3-D molfile's hydrogen atoms are not counted).
  chemweave save <file> -o <file> [--to <format>] [--index <n>] [--v3000] [--chemdraw-objects]
      [--dpi <number>] [--background <color>] [--stereo-labels <style>] [--stereo-size <percent>]
      [--force]
      Save one drawing in any format written here (pptx and docx too), V3000 on request.
  chemweave objects <file> [--index <n>] [--json]
      List the drawing's objects: figures, structures, text, arrows and shapes, with their boxes.
  chemweave compare <original> <copy> [--original-index <n>] [--copy-index <n>]
      [--tolerance <points>] [--all] [--json]
      Compare a drawing with a copy another program saved: each object the same, changed,
      changed kind, lost or added. Exit code 0 when all are the same, 1 when anything differs,
      2 for a command given wrongly, 3 when a file can't be read or compared.
  chemweave sampler --out-dir <folder> [--which all|cdxml|figures] [--split] [--cdx] [--force]
      Write the CDXML sampler and the figure sampler.
`;

/** The options these commands take beyond the others (for node:util's parseArgs). */
export const FIGURE_OPTIONS = {
  input: { type: 'string', short: 'i' }, index: { type: 'string' }, flag: { type: 'string' }, groups: { type: 'string' }, structure: { type: 'string' },
  'original-index': { type: 'string' }, 'copy-index': { type: 'string' }, all: { type: 'boolean' },
  tolerance: { type: 'string' }, which: { type: 'string' }, split: { type: 'boolean' }, cdx: { type: 'boolean' },
  v3000: { type: 'boolean' }, 'chemdraw-objects': { type: 'boolean' },
} as const;

const SAVES = ['output', 'to', 'index', 'force', 'v3000', 'chemdraw-objects', 'dpi', 'background', 'stereo-labels', 'stereo-size'];
/** The options each of these commands takes (--max-nesting goes with every command) and how many files or other words. */
const TAKES: Record<string, { options: string[]; files: number }> = {
  figure: { options: [...SAVES, 'input'], files: 2 },
  stereo: { options: [...SAVES, 'flag', 'groups', 'structure'], files: 1 },
  save: { options: SAVES, files: 1 },
  objects: { options: ['index', 'json'], files: 1 },
  compare: { options: ['original-index', 'copy-index', 'tolerance', 'all', 'json'], files: 2 },
  sampler: { options: ['out-dir', 'which', 'split', 'cdx', 'force'], files: 0 },
};

/** The options as parseArgs gives them. */
export interface FigureOpts {
  output?: string; to?: string; 'out-dir'?: string; force?: boolean; json?: boolean; input?: string; index?: string; flag?: string; groups?: string; structure?: string;
  'original-index'?: string; 'copy-index'?: string; all?: boolean;
  'stereo-labels'?: string; 'stereo-size'?: string; tolerance?: string; which?: string; split?: boolean; cdx?: boolean; v3000?: boolean; 'chemdraw-objects'?: boolean;
}

const log = (s: string) => process.stderr.write(plainText(s) + '\n');

/** A command given wrongly (exit code 2). */
class Usage extends Error {}

/** The output format for -o (the one --to names, or the output's extension); standard output needs --to. */
function cliFormat(to: string | undefined, output: string): OutFormat {
  if (to) {
    const f = formatNamed(to);
    if (!f) throw new Usage(`"${to}" is not a format written here (${OUT_FORMATS.map((o) => o.format).join(', ')}).`);
    return f;
  }
  if (output === '-') throw new Usage('Say which format to write to standard output with --to.');
  try { return outFormat({}, output); } catch (e) { throw new Usage((e as Error).message.replace('give "format"', 'give --to')); }
}

/** Formats that are not text, which a terminal can't show. */
const BINARY = new Set<OutFormat>(['cdx', 'png', 'pdf', 'emf', 'pptx', 'docx']);
/** Why a format is not written to standard output as it is (a terminal would be filled with a binary file's bytes), or null. */
export const notForTerminal = (format: OutFormat): string | null => (BINARY.has(format) && process.stdout.isTTY ? `A ${format} file is not text: send it to a file with -o <file>, or pipe standard output into another program.` : null);

/**
 * Write a command's drawing: to standard output for "-o -" (as draw does), else to the file
 * (never over `inputs`, nor over a file there without --force). Logs what was written and the notes.
 */
async function cliSave(d: Drawing, output: string, format: OutFormat, o: SaveOptions & { force: boolean; inputs: string[] }, head: string, notes: string[]): Promise<void> {
  if (output === '-') {
    const why = notForTerminal(format);
    if (why) throw new Usage(why);
    const w = await writeAs(d, format, o);
    process.stdout.write(typeof w.data === 'string' ? w.data : Buffer.from(w.data));
    if (head) log(head);
    for (const n of [...notes, ...w.notes]) log(`Note: ${n}`);
    return;
  }
  const more = await saveTo(d, output, format, { ...o, overwrite: o.force });
  log(`${head ? `${head}; wrote` : 'Wrote'} ${output}`);
  for (const n of [...notes, ...more]) log(`  Note: ${n}`);
}

/** A command's index option as a tool's argument (a whole number from 0, checked when it is read). */
const ix = (v: string | undefined, key: string): Args => (v === undefined ? {} : { [key]: v });

/**
 * Run one of these commands; the exit code: 0 done, 1 failed (or, for compare, the copy differs),
 * 2 for a command given wrongly, and for compare 3 when a file can't be read or compared.
 */
export async function runFigureCommand(command: string, rest: string[], v: FigureOpts, png: PngOptions = {}): Promise<number> {
  const usage = (m: string) => { log(m); return 2; };
  const output = v.output === '-' ? '-' : v.output ? resolve(v.output) : '';
  const needOut = () => { if (!output) throw new Usage('Give the file to write with -o (or -o - and --to for standard output).'); };
  const notFor = (what: string[]) => { for (const w of what) throw new Usage(`${w} is not an option of chemweave ${command}.`); };
  const writeOpts: SaveOptions = { png, v3000: !!v.v3000, chemdrawObjects: !!v['chemdraw-objects'] };
  const given = (o: Record<string, unknown>) => Object.entries(o).filter(([k, x]) => k !== 'max-nesting' && x !== undefined && x !== false).map(([k]) => k);
  try {
    // (an option meant for another command, or a file too many, is a mistake, not ignored)
    const takes = Object.hasOwn(TAKES, command) ? TAKES[command] : undefined;
    if (takes) {
      notFor(given(v as Record<string, unknown>).filter((k) => !takes.options.includes(k)).map((k) => `--${k}`));
      if (rest.length > takes.files) throw new Usage(`chemweave ${command} takes ${takes.files === 0 ? 'no file' : takes.files === 1 ? 'one file' : command === 'figure' ? 'a figure type and its settings' : 'two files'}: ${rest[takes.files]} is one too many.`);
    }
    switch (command) {
      case 'figure': {
        const [type, settings] = rest;
        if (!type || !isFigureType(type.toLowerCase())) return usage(`Give the figure type: ${FIGURE_TYPES.map((f) => f.type).join(', ')}.`);
        needOut();
        const format = cliFormat(v.to, output);
        let s: Args = {};
        const inputs: string[] = [];
        if (settings) {
          const file = /\.json$/i.test(settings) ? resolve(settings) : '';
          if (file) inputs.push(file);
          s = settingsOf(file ? new TextDecoder().decode(await readInput(file)) : settings);
        }
        const input = v.input ? resolve(v.input) : '';
        const { d, notes: readNotes } = await startFrom(input, output, ix(v.index, 'index'));
        const added = await addTo(d, type.toLowerCase() as FigureType, s);
        await cliSave(d, output, format, { force: !!v.force, inputs: [...inputs, ...(input ? [input] : []), ...added.read], ...writeOpts }, `Added ${article(added.kind)} ${added.kind}`, [...readNotes, ...added.notes]);
        return 0;
      }
      case 'stereo': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to change.');
        needOut();
        const format = cliFormat(v.to, output);
        const input = resolve(file);
        const { d, notes: readNotes } = await readOne(input, ix(v.index, 'index'));
        if (v.flag === undefined && v.groups === undefined) return usage('Give --flag, --groups, or both.');
        let groups: unknown;
        if (v.groups !== undefined) { try { groups = JSON.parse(v.groups); } catch { return usage('--groups must be JSON: [{"type": "and", "group": 1, "atoms": [2, 5]}].'); } }
        const done = await setStereo(Object.assign(d, asWordShows(d, true)).doc, { structure: v.structure, flag: v.flag, groups });
        for (const x of done) log(x);
        await cliSave(d, output, format, { force: !!v.force, inputs: [input], ...writeOpts }, '', readNotes);
        return 0;
      }
      case 'save': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to save.');
        needOut();
        const format = cliFormat(v.to, output);
        const input = resolve(file);
        const { d, notes: readNotes } = await readOne(input, ix(v.index, 'index'));
        await cliSave(d, output, format, { force: !!v.force, inputs: [input], ...writeOpts }, '', readNotes);
        return 0;
      }
      case 'objects': {
        const [file] = rest;
        if (!file) return usage('Give the drawing to list.');
        const path = resolve(file);
        const { d, notes } = await readOne(path, ix(v.index, 'index'));
        const objects = await drawingObjects(d, notes);
        for (const n of notes) log(`Note: ${n}`);
        if (v.json) { process.stdout.write(JSON.stringify({ name: d.name, objects }, null, 2) + '\n'); return 0; }
        for (const o of objects) {
          const b = o.box;
          process.stdout.write(`${plainText(`#${o.n} ${o.kind} at ${b.x1}, ${b.y1} to ${b.x2}, ${b.y2}${o.text ? `: ${o.text}` : ''}${o.details && Object.keys(o.details).length ? ` ${JSON.stringify(o.details)}` : ''}`)}\n`);
        }
        return 0;
      }
      case 'compare': {
        const [a, b] = rest;
        if (!a || !b || rest.length > 2) return usage('Give the original and the copy to compare.');
        let tol: number;
        try { tol = toleranceArg(v.tolerance); } catch { return usage(`--tolerance must be a number of points, 0 or more, not "${v.tolerance}".`); }
        for (const [k, x] of [['--original-index', v['original-index']], ['--copy-index', v['copy-index']]] as const) {
          try { wholeArg(x, k); } catch { return usage(`${k} must be a whole number from 0, not "${x}".`); }
        }
        try {
          const da = await readOne(resolve(a), ix(v['original-index'], 'original_index'), 'original_index');
          const db = await readOne(resolve(b), ix(v['copy-index'], 'copy_index'), 'copy_index');
          const r = await compareDrawings(da.d, db.d, tol);
          for (const n of [...da.notes, ...db.notes, ...r.notes]) log(`Note: ${n}`);
          process.stdout.write((v.json ? JSON.stringify(r, null, 2) : plainText(compareText(r, a, b, !!v.all))) + '\n');
          return r.summary.changed + r.summary['changed kind'] + r.summary.lost + r.summary.added ? 1 : 0;
        } catch (e) {
          // (an error is not a difference: exit code 3, so a script can tell them apart)
          log((e as Error).message);
          return 3;
        }
      }
      case 'sampler': {
        const dir = v['out-dir'];
        if (!dir) return usage('Give the folder to write into with --out-dir.');
        let which: Sampler;
        try { which = samplerArg(v.which); } catch { return usage('--which is all, cdxml or figures.'); }
        const notes: string[] = [];
        const wrote = await writeSamplers(resolve(dir), { which, split: !!v.split, cdx: !!v.cdx, overwrite: !!v.force, notes });
        for (const w of wrote) log(`Wrote ${w}`);
        for (const n of notes) log(`Note: ${n}`);
        return 0;
      }
    }
    return usage(`"${command}" is not a command. Run chemweave --help for the list.`);
  } catch (e) {
    const m = (e as Error).message;
    if (e instanceof Usage) return usage(m);
    // (a file there already is a command given wrongly, as for convert and draw)
    if ((e as NodeJS.ErrnoException).code === 'EEXIST' || / already exists\. Pass "overwrite": true to replace (it|them)\.( Nothing was written\.)?$/.test(m)) return usage(m.replace(/\. Pass "overwrite": true to replace (it|them)\./, ' (use --force to replace $1).'));
    log(m);
    return 1;
  }
}
