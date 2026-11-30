// What the command line and the MCP server do, without either's way of being asked: read a
// drawing or structure file (or SMILES, or a name) as drawings, write a drawing in another format,
// and describe what is in one. The app's own readers, writers and renderer do the work, so a file
// made here is the same as one saved from the app.

import { Doc } from '../model';
import { ACS_1996, type DocStyle } from '../style';
import { readCdxml } from '../io/cdxml';
import { writeCdxml } from '../io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../io/cdx';
import { addMolfile, chemFormatOf, readScene, sceneToDoc, writeMolFile, writeSdfFile, writeRxnFile, writeMrvFile, writeCmlFile, writeKetFile, type ChemFormat } from '../io/chem-formats';
import { splitSmilesList } from '../io/batch-convert';
import { smilesMolfile } from '../chem/molfile';
import { recordPicture, pictureSvg, pictureEmf } from '../render/picture';
import { writePdf } from '../io/pdf';
import { parseReply, cleanName } from '../chem/names';
import { picturePng, type PngOptions } from './png';
import { installDom, smilesToMol, molToSmiles, inchiOf, parseName, ask } from './engine';

/** One drawing read from an input, with the name it goes by (a file's stem, an SD record's name). */
export interface Drawing {
  name: string;
  doc: Doc;
  /**
   * One record of a structure file (an SD record, a SMILES line, one SMILES or name typed in): its
   * parts (a salt's ions, a solvate's water) are one compound, described and written as one.
   */
  record?: boolean;
  /** An SD record's data fields ("> <CAS>" and their values), written back into SD files as read. */
  fields?: string;
}

export type OutFormat = 'cdxml' | 'cdx' | 'mol' | 'sdf' | 'rxn' | 'mrv' | 'cml' | 'ket' | 'smi' | 'svg' | 'png' | 'emf' | 'pdf';

/** The formats written, with what each is (for `chemweave formats` and the MCP tools' descriptions). */
export const OUT_FORMATS: { format: OutFormat; about: string }[] = [
  { format: 'cdxml', about: 'ChemDraw XML drawing (opens in Chemweave and ChemDraw)' },
  { format: 'cdx', about: 'Binary ChemDraw drawing' },
  { format: 'mol', about: 'MDL molfile, all structures in one (V2000, or V3000 when needed)' },
  { format: 'sdf', about: 'SD file, one record per structure' },
  { format: 'rxn', about: 'MDL RXN file of the first reaction step' },
  { format: 'mrv', about: 'Marvin document' },
  { format: 'cml', about: 'Chemical Markup Language' },
  { format: 'ket', about: 'Ketcher file' },
  { format: 'smi', about: 'SMILES, one structure per line with its name' },
  { format: 'svg', about: 'SVG picture' },
  { format: 'png', about: 'PNG picture (300 dpi unless told otherwise, transparent background)' },
  { format: 'emf', about: 'Windows enhanced metafile picture (for Word and PowerPoint)' },
  { format: 'pdf', about: 'PDF picture, the page cut to the drawing' },
];

/** The file types read, by extension. */
export const IN_EXTENSIONS = ['cdxml', 'cdx', 'mol', 'mdl', 'sdf', 'sd', 'smi', 'smiles', 'rxn', 'mrv', 'ket', 'cml', 'json'];

const extensionOf = (file: string) => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
const stemOf = (file: string) => (file.split(/[\\/]/).pop() ?? file).replace(/\.[^.]+$/, '');

export function isOutFormat(f: string): f is OutFormat {
  return OUT_FORMATS.some((o) => o.format === f);
}

/** The output format a file name asks for by its extension, or null. */
export function formatOfName(file: string): OutFormat | null {
  const ext = extensionOf(file);
  const f = ext === 'sd' ? 'sdf' : ext === 'mdl' ? 'mol' : ext === 'smiles' ? 'smi' : ext;
  return isOutFormat(f) ? f : null;
}

function style(): DocStyle {
  return { ...ACS_1996 };
}

/** A molfile, RXN, Marvin, Ketcher, CML or ChemDoodle file's text as a drawing, or null when it holds no structure. */
function sceneDoc(format: ChemFormat, text: string): Doc | null {
  const scene = readScene(format, text);
  if (!scene) return null;
  // (a file's text: opened, or an SD file's record)
  const d = sceneToDoc(scene, style(), null, { fromFile: true }).doc;
  return d.atoms.size || d.arrows.size ? d : null;
}

/** The smallest and largest of numbers (a loop, so a very large drawing can't overflow the stack). */
function range(values: Iterable<number>): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

/**
 * Several structures in one drawing, side by side in a row, each laid out from SMILES or a name
 * as pasting it in the app would. Throws with why for the first that can't be read. One structure
 * alone is a record (its parts, such as a salt's ions, are one compound).
 */
export async function drawingOfMany(inputs: { text: string; kind?: 'smiles' | 'name' }[], name = 'structures'): Promise<Drawing & { warnings: string[] }> {
  const doc = new Doc();
  const warnings: string[] = [];
  const L = doc.style.bondLength;
  let right: number | null = null;
  for (const it of inputs) {
    const read = await readStructureText(it.text, it.kind);
    warnings.push(...read.warnings);
    doc.bulk(() => {
      const ids = addMolfile(doc, read.molblock, 0, 0);
      if (!ids.length) return;
      const [left, end] = range(ids.map((id) => doc.atoms.get(id)!.x));
      // (each structure two bond lengths to the right of the one before)
      const start = right === null ? 0 : right + 2 * L;
      doc.moveAtoms(ids, start - left, 0);
      right = start + (end - left);
    });
  }
  // (on the page, its top left corner half an inch in, as a drawing pasted in the app sits)
  doc.bulk(() => {
    const ids = [...doc.atoms.keys()];
    if (!ids.length) return;
    const [x] = range(ids.map((id) => doc.atoms.get(id)!.x)), [y] = range(ids.map((id) => doc.atoms.get(id)!.y));
    doc.moveAtoms(ids, 36 - x, 36 - y);
  });
  return { name, doc, warnings, record: inputs.length === 1 };
}

/** Text that could be SMILES: one word of the characters SMILES uses. */
const SMILES_LIKE = /^[A-Za-z0-9@+\-[\]()=#$:/\\.%*~]+$/;

/**
 * Text that is SMILES or a chemical name, as a laid-out molfile. With no `kind`, SMILES is tried
 * first and then the name (a word like "CO" reads as SMILES, so ask for a name to be sure).
 */
export async function readStructureText(text: string, kind?: 'smiles' | 'name'): Promise<{ molblock: string; smiles: string; warnings: string[] }> {
  const t = text.trim();
  if (!t) throw new Error('An empty SMILES or name was given.');
  if (kind === 'smiles' || (kind !== 'name' && !/\s/.test(t))) {
    const mb = await smilesToMol(t).catch(() => null);
    if (mb) return { molblock: mb, smiles: t, warnings: [] };
    if (kind === 'smiles') throw new Error(`The SMILES "${t}" could not be read (check valences, ring closures and brackets).`);
  }
  const r = parseReply(await parseName(cleanName(t)));
  if (!r.ok) {
    if (kind === 'name') throw new Error(`The name "${t}" could not be read: ${r.message}`);
    // (one word that looks like SMILES was most likely meant as SMILES: say what to check there first)
    throw new Error(SMILES_LIKE.test(t)
      ? `"${t}" could not be read as SMILES (check valences, ring closures and brackets) or as a name (${r.message}).`
      : `"${t}" could not be read as a name (${r.message}) or as SMILES.`);
  }
  const mb = await smilesToMol(r.smiles);
  if (!mb) throw new Error(`The name "${t}" was read as ${r.smiles}, which could not be laid out.`);
  return { molblock: mb, smiles: r.smiles, warnings: r.warnings };
}

/** The records of an SD file: each one's name (first line), molblock, and data fields after "M  END". */
export function sdRecords(text: string): { name: string; molblock: string; fields: string }[] {
  const out: { name: string; molblock: string; fields: string }[] = [];
  for (const body of text.replace(/\r\n?/g, '\n').split(/^\$\$\$\$[ \t]*\n?/m)) {
    if (!body.trim()) continue;
    const end = body.indexOf('M  END');
    if (end < 0) { out.push({ name: body.split('\n')[0].trim(), molblock: '', fields: '' }); continue; }
    const molblock = body.slice(0, end + 6) + '\n';
    out.push({ name: molblock.split('\n')[0].trim(), molblock, fields: body.slice(end + 6).replace(/^[^\n]*\n?/, '').replace(/\s+$/, '') });
  }
  return out;
}

/** What could not be read from a file: how many, and which ("line 3", "record 2"), each with why when known. */
export interface Unread { count: number; which: string[] }

/**
 * The drawings in a file: one for a drawing or molfile, one per record of an SD file or line of a
 * SMILES file. Records that can't be read are listed in `unread`. Throws for a file of a kind not
 * read here.
 */
export async function readDrawings(file: string, bytes: Uint8Array): Promise<{ drawings: Drawing[]; failed: number; unread: Unread }> {
  installDom();
  const ext = extensionOf(file), stem = stemOf(file);
  const text = () => new TextDecoder().decode(bytes);
  const drawings: Drawing[] = [];
  const which: string[] = [];
  if (ext === 'cdx') drawings.push({ name: stem, doc: readCdxml(cdxToCdxml(bytes)).doc });
  else if (ext === 'cdxml') drawings.push({ name: stem, doc: readCdxml(text()).doc });
  else if (ext === 'sdf' || ext === 'sd') {
    sdRecords(text()).forEach((r, i) => {
      let d: Doc | null = null;
      try { d = r.molblock ? sceneDoc('mol', r.molblock) : null; } catch { d = null; }
      if (d) drawings.push({ name: r.name || `${stem}_${i + 1}`, doc: d, record: true, ...(r.fields ? { fields: r.fields } : {}) });
      else which.push(`record ${i + 1}${r.name ? ` (${r.name})` : ''}`);
    });
  } else if (ext === 'smi' || ext === 'smiles') {
    // (line numbers counted in the file, blank and # lines too, so a message points at the right line)
    const lines = text().split(/\r?\n/);
    for (const [n, line] of lines.entries()) {
      const [r] = splitSmilesList(line);
      if (!r) continue;
      try {
        const d = await drawingOfMany([{ text: r.smiles, kind: 'smiles' }]);
        drawings.push({ name: r.name || `${stem}_${n + 1}`, doc: d.doc, record: true });
      } catch (e) {
        which.push(`line ${n + 1}: ${(e as Error).message}`);
      }
    }
  } else {
    const t = text();
    const fmt = chemFormatOf(file, t);
    if (!fmt) throw new Error(`${file}: this kind of file is not read here (read: ${IN_EXTENSIONS.join(', ')}).`);
    const d = sceneDoc(fmt, t);
    if (d) drawings.push({ name: stem, doc: d, record: fmt === 'mol' }); else which.push('its structure');
  }
  return { drawings, failed: which.length, unread: { count: which.length, which } };
}

/** "N structures could not be read: ...", for a message; "" when all were read. */
export function unreadNote(file: string, u: Unread): string {
  if (!u.count) return '';
  const shown = u.which.slice(0, 10).map((w) => w.replace(/\.$/, '')).join('; ') + (u.count > 10 ? `; and ${u.count - 10} more` : '');
  return `${file}: ${u.count} structure${u.count === 1 ? '' : 's'} could not be read and ${u.count === 1 ? 'was' : 'were'} left out (${shown}).`;
}

/** A written file: its contents and anything the format holds differently from the drawing. */
export interface Written { data: Uint8Array | string; notes: string[] }

/** Labels a chemistry format keeps as plain text, said as a note. */
const unknownNote = (unknown: string[]) => (unknown.length ? [`kept as text, not read as chemistry: ${[...new Set(unknown)].join(', ')}`] : []);

/** A drawing as a PDF of one page cut to it (standard PDF fonts; photos in it drawn as gray boxes). */
async function pdfOf(doc: Doc, title: string): Promise<Uint8Array | null> {
  const p = recordPicture(doc, 4);
  if (!p) return null;
  const { x1, y1, x2, y2 } = p.box;
  return writePdf([{ w: x2 - x1, h: y2 - y1, items: p.items, origin: { x: x1, y: y1 } }], { title, image: async () => null });
}

/** The name of one structure of a drawing: the drawing's own, or "name 2" when it has several. */
const partName = (d: Drawing, i: number, n: number) => (n > 1 ? `${d.name} ${i + 1}` : d.name);

/**
 * The SMILES lines of drawings (SMILES, a tab, the name): one line per record (a salt's ions
 * joined with dots), one per structure of a drawing; structures SMILES can't show are noted.
 */
export async function smilesLines(drawings: Drawing[]): Promise<Written> {
  const lines: string[] = [], notes: string[] = [];
  for (const d of drawings) {
    const all = await structures(d);
    for (const [i, s] of all.entries()) {
      if (s.smiles) lines.push(`${s.smiles}\t${partName(d, i, all.length)}`);
      else notes.push(`${partName(d, i, all.length)}: a structure SMILES can't show was left out`);
    }
  }
  return { data: lines.join('\n') + (lines.length ? '\n' : ''), notes };
}

/**
 * Drawings as one SD file: a record each (a record read from a structure file keeps its name and
 * data fields), and one record per structure of other drawings, each named for its drawing.
 */
export function sdFile(drawings: Drawing[]): Written {
  let text = '';
  const notes: string[] = [];
  for (const d of drawings) {
    if (!d.doc.atoms.size) { notes.push(`${d.name}: no structure to write`); continue; }
    const w = d.record || d.doc.fragments().length === 1 ? writeMolFile(d.doc, d.name) : writeSdfFile(d.doc);
    notes.push(...unknownNote(w.unknown), ...(w.notes ?? []));
    const recs = d.record || d.doc.fragments().length === 1 ? [w.text] : w.text.split(/^\$\$\$\$\n/m).filter((r) => r.trim());
    recs.forEach((r, i) => {
      // (the record's first line is its name: BIOVIA CTfile Formats, molfile header block)
      const named = r.replace(/^[^\n]*/, partName(d, i, recs.length).replace(/[\r\n]/g, ' ').slice(0, 80));
      text += named + (d.fields ? d.fields + '\n\n' : '') + '$$$$\n';
    });
  }
  return { data: text, notes };
}

/** One drawing in a format. Throws with why when the drawing has nothing that format can hold. */
export async function writeDrawing(d: Drawing, format: OutFormat, png: PngOptions = {}): Promise<Written> {
  installDom();
  const doc = d.doc;
  const chem = (w: { text: string; unknown: string[]; notes?: string[] }): Written => ({ data: w.text, notes: [...unknownNote(w.unknown), ...(w.notes ?? [])] });
  const picture = () => {
    const p = recordPicture(doc, 4);
    if (!p) throw new Error(`${d.name}: the drawing is empty.`);
    return p;
  };
  const needAtoms = () => { if (!doc.atoms.size) throw new Error(`${d.name}: the drawing has no structure for a ${format} file.`); };
  switch (format) {
    case 'cdxml': return { data: writeCdxml(doc), notes: [] };
    case 'cdx': return { data: cdxmlToCdx(writeCdxml(doc, { cdx: true })), notes: [] };
    case 'mol': needAtoms(); return chem(writeMolFile(doc, d.name));
    case 'sdf': needAtoms(); return sdFile([d]);
    case 'rxn': return chem(writeRxnFile(doc, d.name));
    case 'mrv': return chem(writeMrvFile(doc));
    case 'cml': return chem(writeCmlFile(doc));
    case 'ket': return chem(writeKetFile(doc));
    case 'smi': return smilesLines([d]);
    case 'svg': return { data: pictureSvg(picture()), notes: [] };
    case 'png': {
      const want = png.dpi ?? 300;
      const r = await picturePng(picture(), png);
      return { data: r.png, notes: [...(r.dpi < want ? [`made at ${r.dpi} dpi, since the drawing is too big for ${want} dpi`] : []), ...r.notes] };
    }
    case 'emf': return { data: pictureEmf(picture()), notes: [] };
    case 'pdf': { picture(); return { data: (await pdfOf(doc, d.name))!, notes: [] }; }
  }
}

/** Drawings in a format that holds many in one file (sdf, smi), or one drawing in any format. */
export async function writeAll(drawings: Drawing[], format: OutFormat, png: PngOptions = {}): Promise<Written> {
  if (format === 'smi') return smilesLines(drawings);
  if (format === 'sdf') return sdFile(drawings);
  if (drawings.length !== 1) throw new Error(`a ${format} file holds one drawing, not ${drawings.length}`);
  return writeDrawing(drawings[0], format, png);
}

/** What is known about one structure of a drawing. */
export interface StructureInfo {
  smiles: string | null;
  formula: string;
  /** Average molecular weight, g/mol. */
  mw: number;
  /** Monoisotopic mass. */
  exactMass: number;
  charge: number;
  inchi: string | null;
  inchiKey: string | null;
  atoms: number;
  /** Labels the chemistry engine can't read (abbreviations it doesn't know), so the numbers leave them out. */
  unreadLabels: string[];
  error?: string;
}

/** A number to `places` decimals (so JSON shows 180.159, not 180.15900000000002). */
const round = (x: number, places: number) => Number(x.toFixed(places));

/**
 * The structures of a drawing, as the app's Analysis panel would describe them: each connected
 * set of atoms, or all of them as one compound for a record (a salt from an SD file or a SMILES).
 */
export async function structures(d: Drawing | Doc): Promise<StructureInfo[]> {
  const drawing: Drawing = d instanceof Doc ? { name: '', doc: d } : d;
  const doc = drawing.doc;
  const sets = drawing.record && doc.atoms.size ? [new Set(doc.atoms.keys())] : doc.fragments();
  const out: StructureInfo[] = [];
  for (const ids of sets) {
    // (the molfile every SMILES export makes: atom maps and and/or stereo groups kept)
    const ex = smilesMolfile(doc, ids);
    const base = { atoms: ids.size, unreadLabels: ex.unknownLabels };
    const [r] = (await ask<'analyze'>({ type: 'analyze', mols: [{ molblock: ex.molblock, map: ex.map }] })).results;
    if (!r || r.error) { out.push({ smiles: null, formula: '', mw: 0, exactMass: 0, charge: 0, inchi: null, inchiKey: null, ...base, error: r?.error ?? 'Could not read this structure.' }); continue; }
    const smiles = ex.unknownLabels.length ? null : (r.smiles || (await molToSmiles(ex.molblock)));
    out.push({ smiles, formula: r.formula, mw: round(r.mw, 3), exactMass: round(r.exact, 5), charge: r.charge, ...(await inchiOf(ex.molblock)), ...base });
  }
  return out;
}

/** A short account of a drawing: what objects it has and each structure's facts. */
export async function describe(d: Drawing): Promise<{ name: string; counts: Record<string, number>; structures: StructureInfo[] }> {
  const doc = d.doc;
  const counts: Record<string, number> = { atoms: doc.atoms.size, bonds: doc.bonds.size, arrows: doc.arrows.size, captions: doc.captions.size, shapes: doc.shapes.size };
  for (const k of Object.keys(counts)) if (!counts[k]) delete counts[k];
  return { name: d.name, counts, structures: await structures(d) };
}

/** All the text of a drawing's captions, in order (for reading conditions, labels and notes). */
export function captionTexts(doc: Doc): string[] {
  return [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).filter((t) => t.trim());
}

/** A file name stem safe to write: one starting with a dot (a hidden file on Mac and Linux) gets a _ before it. */
export function safeStem(stem: string): string {
  return /^\./.test(stem) ? `_${stem}` : stem;
}
