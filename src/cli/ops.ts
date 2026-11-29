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
import { splitSdf, splitSmilesList } from '../io/batch-convert';
import { toMolfile } from '../chem/molfile';
import { recordPicture, pictureSvg, pictureEmf } from '../render/picture';
import { writePdf } from '../io/pdf';
import { parseReply, cleanName } from '../chem/names';
import { installDom, smilesToMol, molToSmiles, inchiOf, parseName, ask } from './engine';

/** One drawing read from an input, with the name it goes by (a file's stem, an SD record's name). */
export interface Drawing { name: string; doc: Doc }

export type OutFormat = 'cdxml' | 'cdx' | 'mol' | 'sdf' | 'rxn' | 'mrv' | 'cml' | 'ket' | 'smi' | 'svg' | 'emf' | 'pdf';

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
  const d = sceneToDoc(scene, style()).doc;
  return d.atoms.size || d.arrows.size ? d : null;
}

/** A drawing from SMILES, laid out as pasting it in the app would. Throws with why when it can't be read. */
export async function drawingFromSmiles(smiles: string, name = ''): Promise<Drawing> {
  const mb = await smilesToMol(smiles.trim());
  const doc = mb ? sceneDoc('mol', mb) : null;
  if (!doc) throw new Error(`The SMILES "${smiles}" could not be read.`);
  return { name: name || 'structure', doc };
}

/**
 * Several structures in one drawing, side by side in a row, each laid out from SMILES or a name
 * as pasting it in the app would. Throws with why for the first that can't be read.
 */
export async function drawingOfMany(inputs: { text: string; kind?: 'smiles' | 'name' }[], name = 'structures'): Promise<Drawing & { warnings: string[] }> {
  const doc = new Doc();
  const warnings: string[] = [];
  const L = doc.style.bondLength;
  let right = 0;
  for (const it of inputs) {
    const read = await readStructureText(it.text, it.kind);
    warnings.push(...read.warnings);
    doc.bulk(() => {
      const ids = addMolfile(doc, read.molblock, 0, 0);
      const xs = ids.map((id) => doc.atoms.get(id)!.x);
      const left = Math.min(...xs), width = Math.max(...xs) - left;
      // (each structure two bond lengths to the right of the one before)
      const start = doc.atoms.size > ids.length ? right + 2 * L : 0;
      doc.moveAtoms(ids, start - left, 0);
      right = start + width;
    });
  }
  // (on the page, its top left corner half an inch in, as a drawing pasted in the app sits)
  doc.bulk(() => {
    const ids = [...doc.atoms.keys()];
    const xs = ids.map((id) => doc.atoms.get(id)!.x), ys = ids.map((id) => doc.atoms.get(id)!.y);
    if (ids.length) doc.moveAtoms(ids, 36 - Math.min(...xs), 36 - Math.min(...ys));
  });
  return { name, doc, warnings };
}

/**
 * Text that is SMILES or a chemical name, as a laid-out molfile. With no `kind`, SMILES is tried
 * first and then the name (a word like "CO" reads as SMILES, so ask for a name to be sure).
 */
export async function readStructureText(text: string, kind?: 'smiles' | 'name'): Promise<{ molblock: string; smiles: string; warnings: string[] }> {
  const t = text.trim();
  if (kind !== 'name' && !/\s/.test(t)) {
    const mb = await smilesToMol(t).catch(() => null);
    if (mb) return { molblock: mb, smiles: t, warnings: [] };
    if (kind === 'smiles') throw new Error(`The SMILES "${text}" could not be read.`);
  }
  const r = parseReply(await parseName(cleanName(t)));
  if (!r.ok) throw new Error(kind === 'name' ? `The name "${text}" could not be read: ${r.message}` : `"${text}" could not be read as SMILES or as a name (${r.message}).`);
  const mb = await smilesToMol(r.smiles);
  if (!mb) throw new Error(`The name "${text}" was read as ${r.smiles}, which could not be laid out.`);
  return { molblock: mb, smiles: r.smiles, warnings: r.warnings };
}

/** A drawing from a chemical name (OPSIN), with OPSIN's warnings. Throws with why when the name can't be read. */
export async function drawingFromName(name: string): Promise<Drawing & { warnings: string[] }> {
  const r = parseReply(await parseName(cleanName(name)));
  if (!r.ok) throw new Error(`The name "${name}" could not be read: ${r.message}`);
  return { ...(await drawingFromSmiles(r.smiles, name)), warnings: r.warnings };
}

/**
 * The drawings in a file: one for a drawing or molfile, one per record of an SD file or line of a
 * SMILES file. Records that can't be read are counted in `failed`.
 */
export async function readDrawings(file: string, bytes: Uint8Array): Promise<{ drawings: Drawing[]; failed: number }> {
  installDom();
  const ext = extensionOf(file), stem = stemOf(file);
  const text = () => new TextDecoder().decode(bytes);
  const drawings: Drawing[] = [];
  let failed = 0;
  if (ext === 'cdx') drawings.push({ name: stem, doc: readCdxml(cdxToCdxml(bytes)).doc });
  else if (ext === 'cdxml') drawings.push({ name: stem, doc: readCdxml(text()).doc });
  else if (ext === 'sdf' || ext === 'sd') {
    splitSdf(text()).forEach((r, i) => {
      const d = r.molblock ? sceneDoc('mol', r.molblock) : null;
      if (d) drawings.push({ name: r.name || `${stem}_${i + 1}`, doc: d }); else failed++;
    });
  } else if (ext === 'smi' || ext === 'smiles') {
    let i = 0;
    for (const r of splitSmilesList(text())) {
      i++;
      try { drawings.push({ ...(await drawingFromSmiles(r.smiles)), name: r.name || `${stem}_${i}` }); } catch { failed++; }
    }
  } else {
    const t = text();
    const fmt = chemFormatOf(file, t);
    if (!fmt) throw new Error(`${file}: this kind of file is not read here (read: ${IN_EXTENSIONS.join(', ')}).`);
    const d = sceneDoc(fmt, t);
    if (d) drawings.push({ name: stem, doc: d }); else failed++;
  }
  return { drawings, failed };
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

/** The SMILES lines of drawings (SMILES, a tab, the name); structures SMILES can't show are noted. */
export async function smilesLines(drawings: Drawing[]): Promise<Written> {
  const lines: string[] = [], notes: string[] = [];
  for (const d of drawings) {
    const all = await structures(d.doc);
    for (const [i, s] of all.entries()) {
      // (each structure of a drawing with several gets its own name: "scheme 1", "scheme 2")
      if (s.smiles) lines.push(`${s.smiles}\t${all.length > 1 ? `${d.name} ${i + 1}` : d.name}`);
      else notes.push(`${d.name}: a structure SMILES can't show was left out`);
    }
  }
  return { data: lines.join('\n') + (lines.length ? '\n' : ''), notes };
}

/** One drawing in a format. Throws with why when the drawing has nothing that format can hold. */
export async function writeDrawing(d: Drawing, format: OutFormat): Promise<Written> {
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
    case 'sdf': needAtoms(); return chem(writeSdfFile(doc));
    case 'rxn': return chem(writeRxnFile(doc, d.name));
    case 'mrv': return chem(writeMrvFile(doc));
    case 'cml': return chem(writeCmlFile(doc));
    case 'ket': return chem(writeKetFile(doc));
    case 'smi': return smilesLines([d]);
    case 'svg': return { data: pictureSvg(picture()), notes: [] };
    case 'emf': return { data: pictureEmf(picture()), notes: [] };
    case 'pdf': { picture(); return { data: (await pdfOf(doc, d.name))!, notes: [] }; }
  }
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

/** Each structure (connected set of atoms) of a drawing, as the app's Analysis panel would describe it. */
export async function structures(doc: Doc): Promise<StructureInfo[]> {
  const out: StructureInfo[] = [];
  for (const ids of doc.fragments()) {
    const ex = toMolfile(doc, ids, '');
    const base = { atoms: ids.size, unreadLabels: ex.unknownLabels };
    const [r] = (await ask<'analyze'>({ type: 'analyze', mols: [{ molblock: ex.molblock, map: ex.map }] })).results;
    if (!r || r.error) { out.push({ smiles: null, formula: '', mw: 0, exactMass: 0, charge: 0, inchi: null, inchiKey: null, ...base, error: r?.error ?? 'Could not read this structure.' }); continue; }
    const smiles = ex.unknownLabels.length ? null : (r.smiles || (await molToSmiles(ex.molblock)));
    out.push({ smiles, formula: r.formula, mw: r.mw, exactMass: r.exact, charge: r.charge, ...(await inchiOf(ex.molblock)), ...base });
  }
  return out;
}

/** A short account of a drawing: what objects it has and each structure's facts. */
export async function describe(d: Drawing): Promise<{ name: string; counts: Record<string, number>; structures: StructureInfo[] }> {
  const doc = d.doc;
  const counts: Record<string, number> = { atoms: doc.atoms.size, bonds: doc.bonds.size, arrows: doc.arrows.size, captions: doc.captions.size, shapes: doc.shapes.size };
  for (const k of Object.keys(counts)) if (!counts[k]) delete counts[k];
  return { name: d.name, counts, structures: await structures(doc) };
}

/** All the text of a drawing's captions, in order (for reading conditions, labels and notes). */
export function captionTexts(doc: Doc): string[] {
  return [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).filter((t) => t.trim());
}
