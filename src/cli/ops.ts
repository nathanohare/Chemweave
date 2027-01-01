// What the command line and the MCP server do, without either's way of being asked: read a
// drawing or structure file (or SMILES, or a name) as drawings, write a drawing in another format,
// and describe what is in one. The app's own readers, writers and renderer do the work, so a file
// made here is the same as one saved from the app.

import { setStereoShown } from '../chem/stereo';
import { fullTitle, fullTitleItem, fullTitleTags, sdItems, sdTitle, unguarded } from '../io/sd-text';
import { Doc, shiftDrawing, type Atom, type Contents, type Shape } from '../model';
import { addChiralFlag, flagOwners, isChiralFlag, removeStructureFlags, type ChiralFlag } from '../chem/chiral-flag';
import { minOf, pushAll } from '../io/min-max';
import { ACS_1996, type DocStyle } from '../style';
import { chemDrawNotes, readCdxml } from '../io/cdxml';
import { nestedDeeperThan, partNestingLimit, partTooDeep } from '../io/xml';
import { writeCdxml } from '../io/cdxml-write';
import { cdxmlToCdx, chemDrawText } from '../io/cdx';
import { addMolfile, chemFormatOf, drawnLeftOut, queryNotes, quadrupleNote, readScene, sceneToDoc, writeMolFile, writeSdfFile, writeRxnFile, writeMrvFile, writeCmlFile, writeKetFile, type ChemFormat, flattenScene, SOLID_FORMATS, type FScene } from '../io/chem-formats';
import { fileLines, splitSmilesList, molblockEnd, smilesNamed, barName, BAR_NAME_NOTE } from '../io/batch-convert';
import { haptoJoins, smilesMolfile } from '../chem/molfile';
import { genericNamesOf } from '../chem/markush';
import { chargedWithRepeats, chargeWithRepeats, groupedIonFragments, groupedIons, placeSpecies } from '../chem/species';
import { isElementList } from '../chem/labels';
import { type RepeatGroup, visibleRepeatGroups, withoutIons, withoutStrays, expandNumbered, movedCuts, speciesDrawnOut, weighLeftUnits, leftUnitsProblem, unitMissText, unitOf, type UnitMiss } from '../chem/polymer';
import { withRepeats } from '../ui/analysis-panel';
import { hasWildcard, smilesHasWildcard } from '../chem/formula';
import { recordPicture, pictureEmf, type Picture } from '../render/picture';
import { cropPicturesForSvg, itemsToSvg } from '../render/svg';
import { fxSrc, fxSrcToShare, showsFx } from '../render/picture-fx';
import { writePdf } from '../io/pdf';
import { parseReply, cleanName, attachmentAtoms, cxNotes } from '../chem/names';
import { cxSmiles } from '../chem/reaction-io';
import { picturePng, svgPng, type PngOptions } from './png';
import { dataUrl, fromDataUrl } from '../render/images';
import { cliMeasure } from './png-fonts';
import { basename } from 'node:path';
import { flatten3D as flatten3DWith, hasDataFields, is3D, molfileAtomCount } from '../io/molfile-3d';
import { installDom, smilesToMol, molToSmiles, flattenMol, inchiOf, parseName, ask, labelsReady, EngineBrokeError } from './engine';
import { OFFICE_FORMATS, OFFICE_READ_ONLY, OFFICE_OUT_FORMATS, officeKindOf, readOffice, writeOffice, type OfficeFormat } from './office';
import { markupRuns } from '../render/chart-draw';
import { boxSeriesNames } from '../sheet/chart-box';
import { figuresIn, figureKind, figureAtoms, structureSets } from './figure-kind';
import { structureDoc } from '../sheet/structure-doc';
import { flippedContents, shownFigure } from '../document/shown-figure';
import { shownFragments, withoutHidden } from '../live/visible';
import { ours, said } from '../error-text';

/** One drawing read from an input, with the name it goes by (a file's stem, an SD record's name). */
export interface Drawing {
  name: string;
  doc: Doc;
  /** Scale and orientation applied to the whole figure by Word. */
  figureTransform?: { scale?: number; rot?: number; flipH?: boolean; flipV?: boolean };
  /**
   * One record of a structure file (an SD record, a SMILES line, one SMILES or name typed in): its
   * parts (a salt's ions, a solvate's water) are one compound, described and written as one.
   */
  record?: boolean;
  /** A Word figure hidden in the Selection Pane: nothing of it is told. */
  unseen?: boolean;
  /** An SD record's data fields ("> <CAS>" and their values), written back into SD files as read. */
  fields?: string;
  /**
   * With `fields`: the record's atoms exactly as the record numbers them (its hydrogen atoms kept),
   * for writing an SD file, so any data field that is numbered by atom still points at the right
   * atoms. `readIds` and `bonds` are what the drawing `doc` held when read: the record is written
   * this way only while `doc` still holds just that. Other outputs draw `doc`, as before. `stamp` stands for the
   * chemistry the drawing held when read (what a molfile of it says: stereo groups, charges, the chiral flag; not a
   * caption or a highlight), so a change such as set_stereo's, which keeps every atom and bond, is still written;
   * `bondStamp` for its bonds then. Both are worked out only when an SD file is written and the drawing changed
   * since it was read (`version`, its change counter then), from a copy kept of the drawing as read: writing a
   * molfile for every record read would be wasted on other outputs. `flat` says `doc` itself is the drawing (a 2-D record, read once), its atoms in the
   * record's order. For a 3-D record, `at` is where each of `readIds` is among `doc`'s atoms (the same atoms in the same
   * order, with hydrogens between), so a change to the drawing's atoms can be put on `doc`'s copy.
   */
  numbered?: { doc: Doc; readIds: number[]; bonds: number; version: number; stamp: () => string; bondStamp: () => string; flat: boolean; at?: number[] };
  /** For a 3-D record with data fields: works `numbered` out, when an SD file is written (withNumbering). */
  numbering?: () => Promise<Drawing['numbered']>;
  /** Its place among the records of its file, counting from 0, whether or not the records before it could be read. */
  index?: number;
  /** Several structures drawn together (drawingOfMany): each one's own record, for the formats that keep one record each (SD, SMILES). */
  each?: Drawing[];
}

export type OutFormat = 'cdxml' | 'cdx' | 'mol' | 'sdf' | 'rxn' | 'mrv' | 'cml' | 'ket' | 'smi' | 'svg' | 'png' | 'emf' | 'pdf' | OfficeFormat;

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
  ...OFFICE_OUT_FORMATS,
];

/** The file types read, by extension. */
export const IN_EXTENSIONS = ['cdxml', 'cdx', 'mol', 'mdl', 'sdf', 'sd', 'smi', 'smiles', 'rxn', 'mrv', 'ket', 'cml', 'json', ...OFFICE_FORMATS, ...OFFICE_READ_ONLY];

const extensionOf = (file: string) => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
// (node's basename: a backslash is part of a file's name on Linux and Mac, as src/io/files.ts baseName has it)
const stemOf = (file: string) => basename(file).replace(/\.[^.]+$/, '');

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
function sceneDoc(format: ChemFormat, text: string, lost?: { atoms: number }): Doc | null {
  return drawnScene(readScene(format, text), lost);
}

/** sceneDoc for a scene already read. */
function drawnScene(scene: FScene | null, lost?: { atoms: number }): Doc | null {
  if (!scene) return null;
  // (said also when every atom had no place, so the file reads as holding no structure)
  if (lost) lost.atoms = scene.leftOut ?? 0;
  // (a file's text: opened, or an SD file's record)
  const d = sceneToDoc(scene, style(), null, { fromFile: true }).doc;
  if (scene.leftOut) leftOutOf.set(d, scene.leftOut);
  const narrowed = queryNotes(scene);
  if (narrowed.length) narrowedOf.set(d, narrowed);
  return d.atoms.size || d.arrows.size ? d : null;
}

/** How many atoms of a file had no place in it (no coordinates) and were left out of the drawing read from it. */
const leftOutOf = new WeakMap<Doc, number>();

/** What a file's atom lists and query bonds became in the drawing read from it (a drawing has neither), as notes. */
const narrowedOf = new WeakMap<Doc, string[]>();

/**
 * A 3-D molfile laid out flat with its stereochemistry kept (src/io/molfile-3d.ts), through this
 * engine; `failed`: the engine couldn't, so it is read as its x-y projection (said in a note, as
 * the app says it). keepHs: an SD record with data fields is read once more with its hydrogen
 * atoms, so its atom numbers hold.
 */
const flatten3D = async (molblock: string, keepHs = false): Promise<{ molblock: string; failed: boolean }> => {
  const f = await flatten3DWith(molblock, { flatten3D: flattenMol }, keepHs);
  return { molblock: f.molblock, failed: f.failed && is3D(molblock) };
};
/** The note for 3-D structures the engine couldn't lay out flat (the app's Batch Convert says the same). */
const flatFailedNote = (n: number, where: string): string => `${where}: ${n} 3-D structure${n === 1 ? '' : 's'} couldn't be laid out flat, so ${n === 1 ? 'its' : 'their'} stereochemistry may be lost`;

/** The smallest and largest of numbers (a loop, so a very large drawing can't overflow the stack). */
function range(values: Iterable<number>): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

/**
 * Several structures in one drawing, side by side in a row, each laid out from SMILES or a name
 * as pasting it in the app would. Throws with why for the first that can't be read. One structure
 * alone is a record (its parts, such as a salt's ions, are one compound). `notes`: the warnings, each with who says it.
 */
export async function drawingOfMany(inputs: { text: string; kind?: 'smiles' | 'name' }[], name = 'structures'): Promise<Drawing & { warnings: string[]; notes: string[] }> {
  const doc = new Doc();
  const warnings: string[] = [], notes: string[] = [];
  const each: Drawing[] = [];
  const L = doc.style.bondLength;
  let right: number | null = null;
  for (const [n, it] of inputs.entries()) {
    const read = await readStructureText(it.text, it.kind);
    for (const w of read.warnings) { warnings.push(w); notes.push(`${read.named ? 'Name reader' : 'Note'}: ${w}`); }
    const own = new Doc();
    own.bulk(() => { addRead(own, read); });
    each.push({ name: `${name} ${n + 1}`, doc: own, record: true });
    doc.bulk(() => {
      const ids = addRead(doc, read);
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
  // (one structure alone is a record; several are kept as one record each for the formats that hold many)
  return { name, doc, warnings, notes, record: inputs.length === 1, ...(inputs.length > 1 ? { each } : {}) };
}

/** Show the R, S, E and Z labels of a drawing made here. */
export function showStereo(d: Drawing): void {
  for (const doc of [d.doc, ...(d.each ?? []).map((e) => e.doc)]) doc.bulk(() => setStereoShown(doc, doc.atoms.keys(), doc.bonds.keys(), true));
}

/** A structure read from SMILES or a name, put in a drawing: its points of attachment (from a substituent's name) drawn as wavy lines. Use inside bulk. */
function addRead(to: Doc, read: { molblock: string; attach: number[] }): number[] {
  const ids = addMolfile(to, read.molblock, 0, 0, { either: true });
  for (const i of read.attach) {
    if (ids[i] !== undefined) to.updateAtom(ids[i], { attach: 'Wavy', attachNum: undefined, z: 0, label: null, charge: 0 });
  }
  return ids;
}

/** Text that could be SMILES: one word of the characters SMILES uses. */
const SMILES_LIKE = /^[A-Za-z0-9@+\-[\]()=#$:/\\.%*~]+$/;

/** What to say about names OPSIN does not know, which is most common, drug and natural-product names. */
export const NAME_NOTE = 'Names must be systematic (IUPAC) names. Common, drug and natural-product names (strychnine, for example) are often not known: give a SMILES for those.';

/** Why OPSIN refused a name, tidied: its "was uninterpretable" text (which cuts a word off) is left out; any other reason is kept. */
function nameReason(message: string): string {
  const m = message.replace(/\s+/g, ' ').trim();
  if (!m || /uninterpretable|not understandable/i.test(m)) return '';
  return ` (${m.replace(/\.$/, '')})`;
}

/**
 * Text that is SMILES or a chemical name, as a laid-out molfile. With no `kind`, SMILES is tried
 * first and then the name (a word like "CO" reads as SMILES, so ask for a name to be sure).
 * `named`: it was read as a name. `attach`: the atoms (counted from 0) that are points of attachment, from a substituent's name.
 */
export async function readStructureText(text: string, kind?: 'smiles' | 'name'): Promise<{ molblock: string; smiles: string; warnings: string[]; attach: number[]; named: boolean }> {
  const t = text.trim();
  if (!t) throw new Error('An empty SMILES or name was given.');
  // (a CXSMILES is SMILES, a space and its |…| extras)
  if (kind === 'smiles' || (kind !== 'name' && (!/\s/.test(t) || cxSmiles(t)))) {
    // (only a SMILES the engine can't read falls through; an engine that broke is told, so a valid SMILES isn't taken for a name)
    const mb = await smilesToMol(t).catch((e) => { if (e instanceof EngineBrokeError || e instanceof WebAssembly.RuntimeError) throw e; return null; });
    if (mb) return { molblock: mb, smiles: t, warnings: drawnLeftOut(t, mb), attach: [], named: false };
    if (kind === 'smiles') throw new Error(`The SMILES "${t}" could not be read (check valences, ring closures and brackets).`);
  }
  const r = parseReply(await parseName(cleanName(t)));
  if (!r.ok) {
    const why = nameReason(r.message);
    if (kind === 'name') throw new Error(`The name reader could not read "${t}" as a systematic name${why}. ${NAME_NOTE}`);
    // (one word that looks like SMILES was most likely meant as SMILES: say what to check there first)
    throw new Error(SMILES_LIKE.test(t)
      ? `"${t}" is not SMILES (check valences, ring closures and brackets), and the name reader could not read it as a systematic name${why}. ${NAME_NOTE}`
      : `"${t}" is not SMILES, and the name reader could not read it as a systematic name${why}. ${NAME_NOTE}`);
  }
  const mb = await smilesToMol(r.smiles);
  if (!mb) throw new Error(`The name "${t}" was read as ${r.smiles}, which could not be laid out.`);
  return { molblock: mb, smiles: r.smiles, warnings: [...r.warnings, ...cxNotes(r.smiles)], attach: attachmentAtoms(r.smiles), named: true };
}

/** SD records whose names were cut to fit the title line, with the whole names from the data item that holds them (sdfText), which is no field of theirs. */
function withFullNames<T extends { name: string; fields: string }>(records: T[]): T[] {
  const read = records.map((r) => { const lines = r.fields.split('\n'), items = sdItems(lines); return { r, lines, items, title: r.name, data: items.map((x): [string, string] => [x.name, x.value]) }; });
  const tags = fullTitleTags(read);
  return read.map(({ r, lines, items }, k) => {
    const it = items.find((x) => x.name === tags[k]);
    return it ? { ...r, name: unguarded(it.value), fields: [...lines.slice(0, it.at), ...lines.slice(it.to + 1)].join('\n').trimEnd() } : r;
  });
}

/** The records of an SD file: each one's name (first line), molblock, and data fields after "M  END". */
export function sdRecords(text: string): { name: string; molblock: string; fields: string }[] {
  const out: { name: string; molblock: string; fields: string }[] = [];
  for (const body of text.replace(/\r\n?/g, '\n').split(/^\$\$\$\$[ \t]*\n?/m)) {
    if (!body.trim()) continue;
    // (the line that ends the molfile, not "M  END" in the title)
    const end = molblockEnd(body);
    if (end < 0) { out.push({ name: body.split('\n')[0].trim(), molblock: '', fields: '' }); continue; }
    const molblock = body.slice(0, end) + '\n';
    out.push({ name: molblock.split('\n')[0].trim(), molblock, fields: body.slice(end).replace(/^[^\n]*\n?/, '').trimEnd() });
  }
  return text.includes('<Full Name') ? withFullNames(out) : out;
}

/** The most text a file's records are kept for between pages (a bigger file is split again for each page). */
export const PAGED_MOST_BYTES = 64 * 1024 * 1024;
/** The last two files paged through: each one's name, its size and times when read, and its records. */
const paged: { file: string; stamp: string; records: unknown }[] = [];

/**
 * A file's records (an SD file's, a SMILES file's lines), for reading it a page at a time: split
 * once, and kept while the next page asked for is of the same file, unchanged (the same size and
 * times, from `stat`, so a page of a kept file needs neither a read nor a pass over its bytes).
 * `split` is only called when the records are not kept; a file over `most` bytes is never kept.
 */
export function pagedRecords<T>(file: string, stamp: string, size: number, split: () => T, most = PAGED_MOST_BYTES): T {
  const at = paged.findIndex((p) => p.file === file && p.stamp === stamp);
  if (at >= 0) {
    const [hit] = paged.splice(at, 1);
    paged.unshift(hit);
    return hit.records as T;
  }
  const records = split();
  if (size <= most) {
    const old = paged.findIndex((p) => p.file === file);
    if (old >= 0) paged.splice(old, 1);
    paged.unshift({ file, stamp, records });
    paged.length = Math.min(paged.length, 2);
  }
  return records;
}

/** A file to read a page at a time: its size and times (its stamp) and a way to read it, only if needed. */
export interface PagedInput { stamp: string; read: () => Promise<Uint8Array> }

/**
 * What could not be read from a file: how many structures, and which ("line 3", "record 2"), each with
 * why when known; and `partial`, what was left out of structures that were read (atoms with no
 * coordinates). What a PowerPoint or Word reader noted about the rest of the file (macros, a
 * hidden-text run) is not here: readDrawings gives it as `notes`, which are not a failure.
 */
export interface Unread { count: number; which: string[]; partial?: string[] }

/**
 * The drawings in a file: one for a drawing or molfile, one per record of an SD file or line of a
 * SMILES file. Records that can't be read are listed in `unread`. Throws for a file of a kind not
 * read here. With `page`, only the records from `offset` on, at most `limit`, are read (the others
 * are only counted, in `total`), so a big file is read a page at a time; each drawing's `index` is
 * its record's place in the whole file.
 */
export async function readDrawings(file: string, input: Uint8Array | PagedInput, page?: { offset: number; limit: number }): Promise<{ drawings: Drawing[]; failed: number; unread: Unread; total: number; empty?: number[]; notes?: string[] }> {
  installDom();
  const ext = extensionOf(file), stem = stemOf(file);
  // (a page of an SD or SMILES file whose records are kept, unchanged since, is read from them alone)
  // (bytes are any Uint8Array, a Buffer from another realm too: told apart from a PagedInput by shape)
  const lazy = ArrayBuffer.isView(input) ? null : input;
  const stamp = page && lazy ? lazy.stamp : null;
  const kept = stamp !== null && (ext === 'sdf' || ext === 'sd' || ext === 'smi' || ext === 'smiles') ? paged.find((p) => p.file === file && p.stamp === stamp) : undefined;
  const bytes = kept ? new Uint8Array(0) : lazy ? await lazy.read() : input as Uint8Array;
  const records = <T,>(split: () => T): T => (stamp !== null ? pagedRecords(file, stamp, bytes.byteLength, split) : split());
  const text = () => new TextDecoder().decode(bytes);
  const drawings: Drawing[] = [];
  const which: string[] = [];
  const partial: string[] = [];
  const notes: string[] = [];
  const inPage = (k: number) => !page || (k >= page.offset && k < page.offset + page.limit);
  let total = 1;
  const empty: number[] = [];
  if (officeKindOf(ext)) {
    // (each drawing of a PowerPoint or Word file is a record: one per slide, one per figure; an empty slide keeps its place)
    const warnings: string[] = [];
    const all = await readOffice(file, bytes, stem, warnings, inPage);
    // (what the Office reader noted, such as macros or hidden text, as opening the file in the app says: notes,
    // not unread drawings, since most are about the file's own text; at most 10, with how many more)
    const seen = [...new Set(warnings)].map((w) => `${file}: ${w.replace(/\.$/, '')}`);
    notes.push(...seen.slice(0, 10), ...(seen.length > 10 ? [`${file}: and ${seen.length - 10} more notes from reading it`] : []));
    total = all.length;
    for (const [i, d] of all.entries()) if (inPage(i)) { if (d) drawings.push({ ...d, index: i }); else empty.push(i); }
  }
  // (a file that is one drawing has only record 0)
  else if (ext === 'cdx' || ext === 'cdxml') { if (inPage(0)) {
    const { doc, stats } = readCdxml(chemDrawText(bytes, ext));
    drawings.push({ name: stem, doc, index: 0 });
    notes.push(...chemDrawNotes(stats).map((n) => `${file}: ${n}`));
  } }
  else if (ext === 'sdf' || ext === 'sd') {
    const sd = records(() => sdRecords(text()));
    let flatFailed = 0;
    total = sd.length;
    for (const [i, r] of sd.entries()) {
      if (!inPage(i)) continue;
      let d: Doc | null = null;
      // (a record that can't be read is said once, as unreadable, not also as not laid out flat)
      try { const f = r.molblock ? await flatten3D(r.molblock) : null; d = f ? sceneDoc('mol', f.molblock) : null; if (d && f?.failed) flatFailed++; } catch { d = null; }
      // (data fields can be numbered by atom: for an SD file the record's own atoms are read once more,
      // with the hydrogens a 3-D record would lose, so that numbering holds; the drawing itself is as before)
      let numbered: Drawing['numbered'];
      let numbering: Drawing['numbering'];
      if (d && r.fields && hasDataFields(r.fields) && d.atoms.size > 0) {
        const count = molfileAtomCount(r.molblock);
        // (the drawing as read, for matching its atoms to the record's later: an edit made before
        // the SD file is written doesn't change which atom is which; one copy, taken once, for the stamps and for the 3-D numbering both, and none for a 2-D
        // record whose atoms don't match, which is not numbered; outside review of #1078)
        const flat = !is3D(r.molblock);
        const snap = !flat || d.atoms.size === count ? { contents: d.contents(), style: { ...d.style } } : null;
        const asRead = snap ? { readIds: [...d.atoms.keys()], bonds: d.bonds.size, version: d.version, ...readStamps(snap) } : null;
        if (snap && asRead && flat) numbered = { doc: d, ...asRead, flat: true };
        else if (snap && asRead) {
          // (a 3-D record's atoms with its hydrogens are flattened again only when an SD file is
          // written (withNumbering), not for every output; only a flatten that worked keeps the
          // hydrogens: one that failed leaves the 3-D record as it is, with no numbering to keep)
          const molblock = r.molblock;
          numbering = async () => {
            let again: Doc | null;
            try { const f = await flatten3DWith(molblock, { flatten3D: flattenMol }, true); again = f.flattened ? sceneDoc('mol', f.molblock) : null; } catch { again = null; }
            if (!again || again.atoms.size !== count) return undefined;
            const at = atomsIn(fromSnapshot(snap), again);
            return { doc: again, ...asRead, flat: false, ...(at ? { at } : {}) };
          };
        }
      }
      if (d) pushAll(partial, (narrowedOf.get(d) ?? []).map((n) => `record ${i + 1}: ${n}`));
      if (d) drawings.push({ name: r.name || `${stem}_${i + 1}`, doc: d, record: true, index: i, ...(r.fields ? { fields: r.fields } : {}), ...(numbered ? { numbered } : {}), ...(numbering ? { numbering } : {}) });
      else which.push(`record ${i + 1}${r.name ? ` (${r.name})` : ''}`);
    }
    if (flatFailed) notes.push(flatFailedNote(flatFailed, file));
  } else if (ext === 'smi' || ext === 'smiles') {
    // (line numbers counted in the file, blank and # lines too, so a message points at the right line)
    const smilesRecords = () => fileLines(text()).flatMap((line, n) => { const [r] = splitSmilesList(line); return r ? [{ n, r }] : []; });
    const lines = records(smilesRecords);
    const warnings: string[] = [];
    let extraWarnings = 0;
    let k = -1;
    for (const { n, r } of lines) {
      k++;
      if (!inPage(k)) continue;
      try {
        const d = await drawingOfMany([{ text: r.smiles, kind: 'smiles' }]);
        // (only the first 10 are kept: the rest are counted)
        for (const w of d.warnings) { if (warnings.length < 10) warnings.push(`line ${n + 1}: ${w.replace(/\.$/, '')}`); else extraWarnings++; }
        drawings.push({ name: r.name || `${stem}_${n + 1}`, doc: d.doc, record: true, index: k });
      } catch (e) {
        which.push(`line ${n + 1}: ${(e as Error).message}`);
      }
    }
    if (warnings.length) notes.push(...warnings.map((w) => `${file}: ${w}`), ...(extraWarnings ? [`${file}: and ${extraWarnings} more notes from reading it`] : []));
    total = k + 1;
  } else if (inPage(0)) {
    const t = text();
    const fmt = chemFormatOf(file, t);
    if (!fmt) throw said`${file}: this kind of file is not read here (read: ${ours(IN_EXTENSIONS.join(', '))}).`;
    // (a CML or Marvin file nested deeper than the limit is refused saying why, as an Office file is;
    // the readers refuse it too, but only as a structure they could not read. The command puts the
    // file's name before the message: it is not named again in it)
    if ((fmt === 'cml' || fmt === 'mrv') && nestedDeeperThan(t, partNestingLimit())) throw partTooDeep('This file', 'objects');
    const f = fmt === 'mol' ? await flatten3D(t) : null;
    // (each 3-D molecule of an RXN, CML or Marvin file is laid out flat too)
    const read = SOLID_FORMATS.includes(fmt) ? readScene(fmt, t) : null;
    const solid = read ? await flattenScene(read, (mb) => flatten3DWith(mb, { flatten3D: flattenMol })) : null;
    const placeless = { atoms: 0 };
    const d = solid ? drawnScene(solid.scene, placeless) : sceneDoc(fmt, f ? f.molblock : t, placeless);
    const unlaid = solid?.failed || (f?.failed ? 1 : 0);
    if (d && unlaid) notes.push(flatFailedNote(unlaid, file));
    const lost = d ? leftOutOf.get(d) : placeless.atoms;
    if (lost) partial.push(`${lost} atom${lost === 1 ? '' : 's'} with no place in the file (no coordinates) ${lost === 1 ? 'was' : 'were'} left out`);
    if (d) {
      drawings.push({ name: stem, doc: d, record: fmt === 'mol', index: 0 });
      pushAll(partial, narrowedOf.get(d) ?? []);
    } else which.push('its structure');
  }
  return { drawings, failed: which.length, unread: { count: which.length, which, ...(partial.length ? { partial } : {}) }, total, ...(empty.length ? { empty } : {}), ...(notes.length ? { notes } : {}) };
}

/** "N structures could not be read: ...", for a message, and what was left out of the ones that were read; "" when all was read. */
export function unreadNote(file: string, u: Unread): string {
  const out: string[] = [];
  if (u.count) {
    const shown = u.which.slice(0, 10).map((w) => w.replace(/\.$/, '')).join('; ') + (u.count > 10 ? `; and ${u.count - 10} more` : '');
    out.push(`${file}: ${u.count} structure${u.count === 1 ? '' : 's'} could not be read and ${u.count === 1 ? 'was' : 'were'} left out (${shown}).`);
  }
  const partial = u.partial ?? [];
  for (const p of partial.slice(0, 10)) out.push(`${file}: ${p}.`);
  if (partial.length > 10) out.push(`${file}: and ${partial.length - 10} more left out.`);
  return out.join(' ');
}

/** A short stamp for some text (its length and FNV-1a hash): to tell whether it changed, without keeping it. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/**
 * The chemistry a drawing holds, as a stamp: of the molfile written from it (V3000, so stereo groups count), so a
 * caption, a picture or a highlight added leaves it as it was, and a stereo group or a chiral flag set does not.
 */
function chemStamp(doc: Doc): string { return hashOf(writeMolFile(doc, '', { keepOrder: true, v3000: true }).text); }

/** A drawing's bonds, all they hold, as a stamp. */
function bondStamp(doc: Doc): string { return hashOf(JSON.stringify([...doc.bonds.values()])); }

/** A drawing as it was when copied: its contents and its style. */
interface Snapshot { contents: Contents; style: Doc['style'] }

/** A new drawing from a snapshot. */
function fromSnapshot(snap: Snapshot): Doc {
  const made = new Doc();
  made.style = snap.style;
  made.restoreContents(snap.contents);
  return made;
}

/** A drawing's chemStamp and bondStamp as it was when copied (`snap`), worked out only when first asked for (each once). */
function readStamps(snap: Snapshot): { stamp: () => string; bondStamp: () => string } {
  let made: Doc | null = null, stamp: string | null = null, bonds: string | null = null;
  const asRead = () => (made ??= fromSnapshot(snap));
  return { stamp: () => (stamp ??= chemStamp(asRead())), bondStamp: () => (bonds ??= bondStamp(asRead())) };
}

/**
 * Where each atom of drawing `d` is in `full`, the same record read keeping its hydrogen atoms: `full`'s atoms are
 * `d`'s in the same order with hydrogens between. A hydrogen the drawing kept (one with a map number or a charge) is
 * matched by the atom it is bonded to and by what it holds (its map number, charge), not by being the next hydrogen, since
 * a dropped one can come before it on the same or another atom. Null where they don't line up, element by element and bond by bond.
 */
export function atomsIn(d: Doc, full: Doc): number[] | null {
  const have = [...full.atoms.values()];
  const plainH = (a: Atom) => a.z === 1 && !a.isotope;
  const sameH = (a: Atom, b: Atom) => (a.mapNo ?? 0) === (b.mapNo ?? 0) && a.charge === b.charge && (a.radical ?? null) === (b.radical ?? null);
  const mine = [...d.atoms.values()];
  const at: (number | undefined)[] = new Array(mine.length);
  const place: (number | undefined)[] = new Array(mine.length);
  // (every atom but a plain hydrogen is kept, so those line up one for one, in order)
  let k = 0;
  for (const [i, a] of mine.entries()) {
    if (plainH(a)) continue;
    while (k < have.length && plainH(have[k])) k++;
    if (k >= have.length || have[k].z !== a.z || have[k].isotope !== a.isotope) return null;
    place[i] = k; at[i] = have[k++].id;
  }
  while (k < have.length && plainH(have[k])) k++;
  if (k < have.length) return null;
  const to = new Map<number, number>();
  for (const [i, a] of mine.entries()) if (at[i] !== undefined) to.set(a.id, at[i]!);
  // (then each kept plain hydrogen: the first one not yet taken, between its neighbors in order, bonded as it is. Those
  // bonded to atoms already placed go first; one whose neighbor is itself a kept plain hydrogen (H–H) waits for a second
  // pass, and is then matched only to a hydrogen of the record bonded to an unplaced hydrogen, never to the dropped
  // hydrogen of a CH3 that happens to come first, which an empty list of placed neighbors would also fit)
  const used = new Set<number>();
  const taken = new Set<number>(at.filter((x): x is number => x !== undefined));
  const later = (a: Atom) => d.neighbors(a.id).some((b) => !to.has(b.id));
  const order = [...mine.keys()].filter((i) => at[i] === undefined);
  for (const i of [...order.filter((i) => !later(mine[i])), ...order.filter((i) => later(mine[i]))]) {
    const a = mine[i];
    let lo = -1;
    for (let j = i - 1; j >= 0; j--) if (place[j] !== undefined) { lo = place[j]!; break; }
    let hi = have.length;
    for (let j = i + 1; j < mine.length; j++) if (place[j] !== undefined) { hi = place[j]!; break; }
    const nb = d.neighbors(a.id);
    const near = nb.map((b) => to.get(b.id)).filter((x): x is number => x !== undefined);
    // (its neighbors not placed yet are kept plain hydrogens: the record's hydrogen must be bonded to as many hydrogens not yet taken)
    const open = nb.length - near.length;
    const fits = [];
    // (a kept hydrogen bonded to nothing is a free one: it matches only a hydrogen of the record bonded to nothing)
    const free = nb.length === 0;
    for (let j = lo + 1; j < hi; j++) {
      const h = have[j];
      if (!plainH(h) || used.has(j) || !near.every((n) => full.bondBetween(h.id, n))) continue;
      if (free && full.degree(h.id) !== 0) continue;
      if (open && full.neighbors(h.id).filter((x) => plainH(x) && !taken.has(x.id)).length < open) continue;
      fits.push(j);
    }
    // (of those, the one that is the same hydrogen, its map number, charge and radical as read, which is why it was kept)
    const found = fits.find((j) => sameH(a, have[j])) ?? fits[0];
    if (found === undefined) return null;
    used.add(found); taken.add(have[found].id); place[i] = found; at[i] = have[found].id; to.set(a.id, have[found].id);
  }
  for (const b of d.bonds.values()) { const o = full.bondBetween(to.get(b.a1)!, to.get(b.a2)!); if (!o || o.order !== b.order) return null; }
  return at as number[];
}

/**
 * Where an atom is drawn: not carried from a drawing onto its record's own copy, which is laid out with its hydrogens (so
 * moving the atoms of a 3-D record, as against changing them, is not written: its own copy's layout is).
 */
const PLACE = new Set(['id', 'x', 'y']);
/**
 * What names other atoms by id, which the drawing and its record's own copy number differently: not carried, the drawing
 * is written instead (a 3-D record has none as read: the flattening reads no multicentre bond).
 */
const BY_ID = new Set(['multi', 'ringOf', 'turnMorph']);

/**
 * A 3-D record's own atoms (its hydrogens kept, in its order) with what was changed on the drawing of it put on them:
 * each atom's chemistry (stereo groups, charges…) and each structure's chiral flag. Null when a bond was changed, which
 * the record's own layout, wedges and all, can't take on, or an atom names others by id (BY_ID).
 */
function carried(drawn: Doc, n: NonNullable<Drawing['numbered']>): Doc | null {
  if (!n.at || bondStamp(drawn) !== n.bondStamp()) return null;
  const out = new Doc();
  out.restoreContents(n.doc.contents());
  const to = new Map(n.readIds.map((id, k) => [id, n.at![k]]));
  const named = (a: object | undefined) => !!a && Object.entries(a).some(([key, v]) => BY_ID.has(key) && v !== undefined);
  for (const [id, mine] of to) if (named(drawn.atoms.get(id)) || named(out.atoms.get(mine))) return null;
  out.bulk(() => {
    for (const [id, mine] of to) {
      const a = drawn.atoms.get(id) as unknown as Record<string, unknown>, b = out.atoms.get(mine) as unknown as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!PLACE.has(key) && JSON.stringify(a[key]) !== JSON.stringify(b[key])) patch[key] = a[key];
      }
      if (Object.keys(patch).length) out.updateAtom(mine, patch as Partial<Atom>);
    }
    // (which structure owns each flag, worked out once for each drawing, not once for each structure: the record's own
    // copy's is kept up to date as its flags change, and worked out again only where a flag is loose (pinned to no atom),
    // since taking one away can give a loose one to another structure)
    const drawnOwners = flagOwners(drawn);
    let outOwners = flagOwners(out);
    const pinned = (s: { pin?: { on: string; ref: number[] } }) => s.pin?.on === 'atom' && out.atoms.has(s.pin.ref[0]);
    let loose = [...out.shapes.values()].some((s) => isChiralFlag(s) && !pinned(s));
    const done = new Set<number>();
    for (const id of n.readIds) {
      if (done.has(id)) continue;
      const frag = drawn.fragmentOf(id);
      for (const x of frag) done.add(x);
      const want = drawnOwners.get(minOf(frag))?.symbol as ChiralFlag | undefined;
      const first = to.get(id)!, mine = out.fragmentOf(first), key = minOf(mine), old = outOwners.get(key);
      if (old?.symbol === want) continue;
      if (removeStructureFlags(out, mine) > 0) outOwners.delete(key);
      const added = want ? addChiralFlag(out, mine, want) : null;
      if (added !== null) { const flag = out.shapes.get(added)!; outOwners.set(key, flag); if (!pinned(flag)) loose = true; }
      if (loose) outOwners = flagOwners(out);
    }
  });
  return out;
}

/** A written file: its contents and anything the format holds differently from the drawing. */
export interface Written { data: Uint8Array | string; notes: string[] }

/** Labels a chemistry format keeps as plain text, said as a note. */
const unknownNote = (unknown: string[]) => (unknown.length ? [`kept as text, not read as chemistry: ${[...new Set(unknown)].join(', ')}`] : []);

/** A recorded drawing as a PDF of one page cut to it (standard PDF fonts; photos in it drawn as gray boxes). */
async function pdfOf(p: Picture, title: string): Promise<Uint8Array> {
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
      if (s.smiles) {
        const title = partName(d, i, all.length);
        lines.push(smilesNamed(s.smiles, title));
        // (Chemweave reads it as the name, smilesNamed; a program that reads a bar block
        // after the SMILES whatever holds it apart would take this one for stereochemistry)
        if (barName(title)) notes.push(`${title}: ${BAR_NAME_NOTE}.`);
        // (what the SMILES holds differently from the drawing: its quadruple bonds written single)
        // (not that a wildcard has no masses: a SMILES has none to give)
        const said = s.note?.replace(WILDCARD_NOTE, '').trim();
        if (said) notes.push(`${title}: ${said}`);
      }
      // (with the reason, where there is one: a numbered repeat group, a structure the engine can't read)
      else notes.push(`${partName(d, i, all.length)}: ${s.error || s.note ? `left out: ${s.error ?? s.note}` : 'a structure SMILES can\'t show was left out'}`);
    }
  }
  return { data: lines.join('\n') + (lines.length ? '\n' : ''), notes };
}

/** The records' own atom numbering (Drawing.numbering), worked out for the 3-D records about to be written to an SD file. */
export async function withNumbering(ds: Drawing[]): Promise<Drawing[]> {
  const out: Drawing[] = [];
  for (const d of ds) {
    // (worked out once: the drawing keeps it for the next SD file written)
    if (d.numbering && !d.numbered) { const numbered = await d.numbering(); d.numbering = undefined; if (numbered) d.numbered = numbered; }
    out.push(d);
  }
  return out;
}

/**
 * Drawings as one SD file: a record each (a record read from a structure file keeps its name and
 * data fields), and one record per structure of other drawings, each named for its drawing.
 */
export async function sdFile(all: Drawing[], v3000 = false): Promise<Written> {
  const drawings = await withNumbering(all);
  const tag = fullTitle(new Set(drawings.flatMap((d) => (d.fields ?? '').split('\n').map((l) => /^>.*?<([^>]+)>/.exec(l)?.[1].trim() ?? ''))));
  let text = '';
  const notes: string[] = [];
  for (const d of drawings) {
    if (!d.doc.atoms.size) { notes.push(`${d.name}: no structure to write`); continue; }
    // a record with data fields keeps its atom numbering (its atoms as read, in the record's order), where it still can
    let kept: ReturnType<typeof writeMolFile> | null = null;
    if (d.record && d.fields && hasDataFields(d.fields)) {
      const n = d.numbered;
      const same = !!n && d.doc.bonds.size === n.bonds && d.doc.atoms.size === n.readIds.length && n.readIds.every((id) => d.doc.atoms.has(id));
      // (the record as read only while the drawing's chemistry is as it was read (a caption or a picture added changes
      // nothing written); an edit that keeps every atom and bond, such as set_stereo's flag and groups, is in the drawing:
      // a flat record's drawing is its atoms in the record's order, so it is written itself; a 3-D record's edit is put
      // on the record's own atoms, hydrogens kept; coordinators #879)
      const src = !same ? null : (d.doc.version === n!.version || n!.stamp() === chemStamp(d.doc)) ? n!.doc : n!.flat ? d.doc : carried(d.doc, n!);
      const w0 = src ? writeMolFile(src, d.name, { keepOrder: true, v3000 }) : null;
      // (the order to keep: a flat record's as it was read, whatever the drawing holds now; a 3-D record's, its own copy's)
      const ids = !n ? [] : n.flat ? n.readIds : [...n.doc.atoms.keys()];
      if (w0?.map && w0.map.length === ids.length && w0.map.every((id, k) => id === ids[k])) kept = w0;
      else notes.push(`${d.name}: the atoms of this record could not be kept in the record's own order, so data fields numbered by atom may no longer match its atoms`);
    }
    const w = kept ?? (d.record || d.doc.fragments().length === 1 ? writeMolFile(d.doc, d.name, { v3000 }) : writeSdfFile(d.doc, { v3000 }));
    notes.push(...unknownNote(w.unknown), ...(w.notes ?? []));
    const recs = d.record || d.doc.fragments().length === 1 ? [w.text] : w.text.split(/^\$\$\$\$\n/m).filter((r) => r.trim());
    recs.forEach((r, i) => {
      // (the record's first line is its name: BIOVIA CTfile Formats, molfile header block)
      const whole = partName(d, i, recs.length), name = sdTitle(whole);
      // (a function, so a $ in the name is not a pattern for replace)
      const named = r.replace(/^[^\n]*/, () => name);
      // (it holds 80 characters: a longer name is whole in an item of its own, as the spreadsheet writes it)
      text += named + fullTitleItem(whole, tag) + (d.fields ? d.fields + '\n\n' : '') + '$$$$\n';
    });
  }
  return { data: text, notes };
}

/** How a drawing is written, beyond its format (as Save As has them). */
export interface WriteOptions {
  /** Molfiles, SD and RXN files as V3000 even when V2000 could hold them. */
  v3000?: boolean;
  /** Structures in PowerPoint and Word files as ChemDraw objects, not pictures. */
  chemdrawObjects?: boolean;
}

/** The formats that hold structures (and some arrows and text) only. */
const CHEMISTRY_ONLY = new Set<OutFormat>(['mol', 'sdf', 'rxn', 'mrv', 'cml', 'ket', 'smi']);

/**
 * A drawing read from a Word file turned over as Word shows it, where its figure is flipped one way: that shows the mirror
 * image, so its wedges stand for the other enantiomer (shownFigure). Flipped up and down, it is turned over left for right
 * and is half a turn from what Word shows, or with `down` it is turned over up and down, just as Word shows it (for something added to it, which a half turn
 * would put upside down). Any other drawing as it is.
 */
export function asWordShows(d: Drawing, down = false): Drawing {
  const { flipH, flipV, rot = 0, ...rest } = d.figureTransform ?? {};
  if (!!flipH === !!flipV) return d;
  const figure = { kind: 'drawing' as const, contents: d.doc.contents(), flipH, flipV }, over = down && flipV ? flippedContents(figure, d.doc.style) : null;
  const doc = over ? structureDoc(over, d.doc.style) : shownFigure(figure, d.doc.style);
  // (where it was, not on the other side of the page's corner: off a slide)
  const was = d.doc.bounds(), now = doc.bounds();
  if (was && now) doc.bulk(() => shiftDrawing(doc, was.x1 - now.x1, was.y1 - now.y1));
  return { ...d, doc, figureTransform: { ...rest, rot: flipV && !over && d.doc.atoms.size ? (((rot + 180) % 360) + 360) % 360 : rot } };
}

/**
 * What a drawing read from a Word file loses of how Word shows it, as a note: the drawing is written as it
 * was drawn, but for a flip (asWordShows). (Only a Word file can hold how Word shows a whole figure.)
 */
export function figureTransformNote(d: Drawing, format: OutFormat): string[] {
  if (format === 'docx') return [];
  const { scale = 1, rot: turn = 0, flipH, flipV } = d.figureTransform ?? {};
  const rot = (((Math.round(turn * 10) / 10) % 360) + 360) % 360;
  const how = [
    ...(Math.abs(scale - 1) > 0.005 ? [`scaled to ${Math.round(scale * 100)}%`] : []), ...(rot ? [`rotated by ${Math.round(rot * 10) / 10}°`] : []),
    ...(flipH ? ['flipped horizontally'] : []), ...(flipV ? ['flipped vertically'] : []),
  ];
  return how.length ? [`Word shows this figure ${how.join(', ')}; it is written here without that`] : [];
}

/** One drawing in a format. Throws with why when the drawing has nothing that format can hold. */
export async function writeDrawing(d: Drawing, format: OutFormat, png: PngOptions = {}, o: WriteOptions = {}): Promise<Written> {
  if (format !== 'docx') d = asWordShows(d);
  // (a figure object, such as a TLC plate, has no place in a chemistry file: said, as Save As says it)
  const figs = CHEMISTRY_ONLY.has(format) ? figuresIn(d.doc) : '';
  const out = figs ? withoutFigureAtoms(d) : d;
  const labels = CHEMISTRY_ONLY.has(format) ? [] : await labelsReady(out.doc);
  const w = await writeDrawingAs(out, format, png, o);
  // (a numbered repeat group is drawn out in these files, or kept with its brackets in a molfile;
  // one the writer couldn't draw out is in its own notes)
  const turned = figureTransformNote(d, format);
  const notes = [...w.notes, ...labels, ...turned, ...(figs ? [`figure objects left out (${figs}): a ${format} file holds structures only; save as cdxml, cdx, pptx or docx to keep them`] : [])];
  return notes.length !== w.notes.length ? { ...w, notes } : w;
}

/**
 * The drawing without the atoms drawn as part of a figure (a sawhorse projection's two atoms and
 * its groups, structures inside an energy diagram), which a chemistry file would otherwise write
 * as structures of their own although the figure is left out. The drawing itself is not changed.
 */
function withoutFigureAtoms(d: Drawing): Drawing {
  const drop = figureAtoms(d.doc);
  if (!drop.size) return d;
  const doc = structureDoc(d.doc.contents(), d.doc.style);
  doc.bulk(() => { for (const id of drop) if (doc.atoms.has(id)) doc.removeAtom(id); });
  return { ...d, doc };
}

async function writeDrawingAs(d: Drawing, format: OutFormat, png: PngOptions, o: WriteOptions): Promise<Written> {
  installDom();
  const doc = d.doc;
  const v3000 = !!o.v3000;
  const chem = (w: { text: string; unknown: string[]; notes?: string[] }): Written => ({ data: w.text, notes: [...unknownNote(w.unknown), ...(w.notes ?? [])] });
  // (pictures measure text in the fonts the PNG is drawn in, whatever the format: Node has no browser to measure with; png-fonts.ts)
  // (pictures with picture corrections, which the command line can't work in, having no browser to
  // draw them with: one whose settings hide part of it is left out, as picture-fx.ts fxSrcToShare
  // keeps the part hidden out of any file; the others are drawn as they are, without the corrections.
  // A hidden picture isn't drawn at all, so nothing of it is missing: as the renderer's sortedShapes)
  const fxPics = [...doc.shapes.values()].filter((s) => s.kind === 'picture' && showsFx(s) && !s.hidden && !s.ole?.hidden);
  const fxHidden = fxPics.filter((s) => fxSrcToShare(s) === undefined).length;
  const fxPlain = fxPics.filter((s) => fxSrcToShare(s) !== undefined && fxSrc(s) === s.src).length;
  // (shapes filled with a picture, which is cut to the shape: left out the same way, counted as the picture is made)
  let fillsLeft = 0;
  const plural = (n: number, one: string, many: string) => `${n} picture${n === 1 ? ` ${one}` : `s ${many}`}`;
  // (for every format drawn from recordPicture; the note on the corrections only where a picture is really drawn)
  const fxLeftOut = (): string[] => [
    ...(fillsLeft ? [`the picture filling ${fillsLeft === 1 ? 'a shape' : `${fillsLeft} shapes`} was left out, as the command line can't cut it to the shape: export it from the app`] : []),
    ...(fxHidden ? [`${plural(fxHidden, 'with Crop to Shape, a Transparent Color or a removed background was', 'with Crop to Shape, a Transparent Color or a removed background were')} left out, as the command line can't work that in: export it from the app`] : []),
  ];
  const fxNotes = (): string[] => [
    ...fxLeftOut(),
    ...(fxPlain ? [`${plural(fxPlain, 'was', 'were')} drawn without ${fxPlain === 1 ? 'its' : 'their'} picture corrections (brightness, contrast, recoloring), which the command line can't work in: export it from the app`] : []),
  ];
  const picture = () => {
    const p = recordPicture(doc, 4, undefined, cliMeasure);
    if (!p) throw new Error(fxHidden ? `${d.name}: ${fxNotes()[0]}.` : `${d.name}: the drawing is empty.`);
    fillsLeft = Math.max(0, (p.missed ?? 0) - fxHidden);
    return p;
  };
  /** A note for pictures in the drawing that a format here can't hold. */
  const pictureNote = (p: Picture, what: string): string[] => {
    const n = p.items.filter((it) => it.kind === 'image').length;
    return n ? [`${n} picture${n === 1 ? '' : 's'} in the drawing ${n === 1 ? 'was' : 'were'} ${what}`] : [];
  };
  /** An SD or SMILES file that holds nothing is not written: it says why instead. */
  const holds = (w: Written): Written => {
    if (w.data === '') throw new Error(w.notes.join('; ') || `${d.name}: no structure to write.`);
    return w;
  };
  const needAtoms = () => { if (!doc.atoms.size) throw said`${d.name}: the drawing has no structure for a ${ours(format)} file.`; };
  switch (format) {
    case 'cdxml': case 'cdx': {
      const { raster } = await pngsForChemDraw(doc);
      const notes: string[] = [];
      if (format === 'cdxml') return { data: writeCdxml(doc, { raster, notes }), notes };
      return { data: cdxmlToCdx(writeCdxml(doc, { cdx: true, raster, notes }), notes), notes };
    }
    case 'mol': needAtoms(); return chem(writeMolFile(doc, d.name, { v3000 }));
    case 'sdf': needAtoms(); return holds(await sdFile(d.each ?? [d], v3000));
    case 'rxn': return chem(writeRxnFile(doc, d.name, { v3000 }));
    case 'mrv': return chem(writeMrvFile(doc));
    case 'cml': return chem(writeCmlFile(doc));
    case 'ket': return chem(writeKetFile(doc));
    case 'smi': return holds(await smilesLines(d.each ?? [d]));
    case 'svg': {
      // (a cropped picture would keep its cropped-away part in the file, under a clip anyone can take off, as
      // svg.ts cropPicturesForSvg says; the command line can't read a picture's pixels to cut it down, so it is left out)
      const p = picture();
      const cut = await cropPicturesForSvg(p.items, async () => null);
      const left = { count: 0 };
      const data = itemsToSvg(cut.items, p.box, false, left);
      return { data, notes: [...fxNotes(), ...(left.count ? [`${left.count} Windows metafile picture${left.count === 1 ? ' was' : 's were'} left out of the SVG file, which no viewer can show: export it as png, or open the file in the app`] : []), ...(cut.missed ? [`${cut.missed} cropped picture${cut.missed === 1 ? ' was' : 's were'} left out of the SVG file, which would keep the cropped-away part: export it from the app, or as png (the command line's pdf shows pictures as gray boxes)`] : [])] };
    }
    case 'png': {
      const want = png.dpi ?? 300;
      const r = await picturePng(picture(), png);
      // (a dpi with decimals is made to the nearest whole one: that is not "too big")
      return { data: r.png, notes: [...fxNotes(), ...(r.dpi < Math.round(want) ? [`made at ${r.dpi} dpi, since the drawing is too big for ${want} dpi`] : []), ...r.notes] };
    }
    case 'emf': { const p = picture(); return { data: pictureEmf(p), notes: [...fxLeftOut(), ...pictureNote(p, 'left out of the EMF file, which holds the lines and text only')] }; }
    case 'pdf': { const p = picture(); return { data: await pdfOf(p, d.name), notes: [...fxLeftOut(), ...pictureNote(p, 'drawn as gray boxes in the PDF file')] }; }
    case 'pptx': case 'docx': return writeOffice(d, format, { chemdrawObjects: o.chemdrawObjects });
  }
}

/** Drawings in a format that holds many in one file (sdf, smi), or one drawing in any format. */
export async function writeAll(drawings: Drawing[], format: OutFormat, png: PngOptions = {}, o: WriteOptions = {}): Promise<Written> {
  if (format === 'smi' || format === 'sdf') {
    drawings = drawings.map((x) => asWordShows(x));
    // (a figure's own atoms are left out, as writeDrawing leaves them out of one drawing's file)
    const figs = new Map<string, number>();
    const records = drawings.flatMap((d) => d.each ?? [d]).map((r) => {
      const f = figuresIn(r.doc);
      if (!f) return r;
      for (const s of r.doc.shapes.values()) { const k = figureKind(s); if (k) figs.set(k, (figs.get(k) ?? 0) + 1); }
      return withoutFigureAtoms(r);
    });
    const w = format === 'smi' ? await smilesLines(records) : await sdFile(records, !!o.v3000);
    const note = figs.size ? [`figure objects left out (${[...figs].map(([k, c]) => `${c} ${k}`).join(', ')}): a ${format} file holds structures only; save as cdxml, cdx, pptx or docx to keep them`] : [];
    // (nothing to write is said, not written as an empty file)
    if (w.data === '') throw new Error([...w.notes, ...note].join('; ') || 'no structure to write.');
    return { ...w, notes: [...w.notes, ...drawings.flatMap((d) => figureTransformNote(d, format).map((x) => (drawings.length > 1 ? `${d.name}: ${x}` : x))), ...note] };
  }
  if (drawings.length !== 1) throw new Error(`a ${format} file holds one drawing, not ${drawings.length}`);
  return writeDrawing(drawings[0], format, png, o);
}

/** What is known about one structure of a drawing. */
export interface StructureInfo {
  smiles: string | null;
  formula: string;
  /**
   * Average molecular weight, g/mol; null for a structure with a wildcard atom (*) or an R group,
   * which stand for any atom or group (as the app's Analysis panel gives none), and for one with an `error`.
   */
  mw: number | null;
  /** Monoisotopic mass; null as for `mw`. */
  exactMass: number | null;
  /** Net charge; null for a polymer with a charged repeat unit, there n times (`polymer` gives each part's). */
  charge: number | null;
  inchi: string | null;
  inchiKey: string | null;
  atoms: number;
  /**
   * Its number as set_stereo's "structure" and describe_objects count the drawing's structures
   * (each connected set of atoms, from 1). A salt listed as one entry, its counterions grouped with
   * it (Format ▸ Group), has the number of the structure that starts it; `includes` gives the others'.
   */
  structure: number;
  /** The numbers of the other structures counted in this entry (grouped counterions, a record's other parts). */
  includes?: number[];
  /** Labels the chemistry engine can't read (abbreviations it doesn't know), so the numbers leave them out. */
  unreadLabels: string[];
  error?: string;
  /**
   * For a polymer (a repeat group whose label is not a whole number of 1 or more, such as n): the end
   * groups and each repeat unit, with the masses of each, as the app's Analysis panel shows them; `mw`
   * and `exactMass` are then null. The end groups' masses are null when they hold a wildcard atom (*).
   * With a charged unit, each charged unit's `charge` and the end groups' (`endsCharge`).
   */
  polymer?: { units: { text: string; formula: string; mw: number; exactMass: number; charge?: number }[]; ends: string; endsMw: number | null; endsExactMass: number | null; endsCharge?: number };
  /** Why some facts are missing though the formula and masses are given (a numbered repeat group counted unit by unit),
   *  or what its SMILES holds differently from the drawing (quadruple bonds read as single). */
  note?: string;
}

/** Said for a structure with a wildcard atom, which has no masses. */
export const WILDCARD_NOTE = 'It has atoms that can\'t be weighed (a wildcard atom, *, or an R group, which stand for any atom or group), so no molecular weight or exact mass is given, as in the Analysis panel.';

/** What the generic atoms of a structure stand for: R groups, or an element list such as [Cl, Br, I]. */
const couldBe = (names: readonly string[]) => `${names.join(', ')} could be ${names.every((g) => isElementList(g)) ? 'more than one element' : 'anything'}.`;

/** A number to `places` decimals (so JSON shows 180.159, not 180.15900000000002). */
const round = (x: number, places: number) => Number(x.toFixed(places));

/**
 * Drawn counterions grouped (Format ▸ Group) with a charged structure counted with it as one salt, as
 * the Analysis panel counts them (groupedIonFragments): two Na⁺ grouped with one SO₄²⁻ are one sodium sulfate.
 */
function mergeGroupedIons(doc: Doc, sets: Set<number>[]): Set<number>[] {
  const seen = new Set<number>();
  const out: Set<number>[] = [];
  for (const ids of sets) {
    if ([...ids].some((id) => seen.has(id))) continue;
    const f = new Set(ids);
    for (const g of groupedIonFragments(doc, f)) for (const x of g) f.add(x);
    for (const x of f) seen.add(x);
    out.push(f);
  }
  return out;
}

/**
 * For each structure set (structureSets, as describe_objects and Compare Drawings list them), the
 * index of its entry in `structures(doc)`, or -1 for a counterion grouped into a salt listed with
 * another structure (the salt's facts are given once, on its largest structure, the cation of two
 * the same size and the heavier of two cations, whichever of them comes first in the file). Pairing
 * the two lists by position instead would give a structure after a grouped salt the facts of the
 * next one.
 */
export function factIndexOfSets(doc: Doc, sets: Set<number>[] = structureSets(doc)): number[] {
  const merged = mergeGroupedIons(doc, sets);
  const of = new Map<number, number>();
  merged.forEach((m, k) => { for (const id of m) of.set(id, k); });
  let repeats: RepeatGroup[] | undefined;
  const charge = (ids: Set<number>) => chargeWithRepeats(doc, ids, () => (repeats ??= withoutIons(visibleRepeatGroups(doc))));
  // (two still alike, the Na⁺ and K⁺ of one oxide: the heavier, then by their atoms, never by which was drawn first)
  const mass = (ids: Set<number>) => { let z = 0; for (const id of ids) z += doc.atoms.get(id)?.z ?? 0; return z; };
  const atomsOf = (ids: Set<number>) => [...ids].map((id) => { const a = doc.atoms.get(id); return a ? `${a.z}${a.label ?? ''}${a.charge}` : ''; }).sort().join(' ');
  const before = (a: Set<number>, b: Set<number>): boolean => {
    const d = a.size - b.size || Number(charge(a) > 0) - Number(charge(b) > 0) || mass(a) - mass(b);
    return d ? d > 0 : atomsOf(a) > atomsOf(b);
  };
  const entry = sets.map((ids) => { const first = ids.values().next().value; return first === undefined ? undefined : of.get(first); });
  const holder = new Map<number, number>();
  sets.forEach((ids, i) => {
    const k = entry[i];
    if (k === undefined) return;
    const had = holder.get(k);
    if (had === undefined || before(ids, sets[had])) holder.set(k, i);
  });
  return entry.map((k, i) => (k !== undefined && holder.get(k) === i ? k : -1));
}

/**
 * The structures of a drawing, as the app's Analysis panel would describe them: each connected
 * set of atoms, or all of them as one compound for a record (a salt from an SD file or a SMILES).
 */
export async function structures(d: Drawing | Doc): Promise<StructureInfo[]> {
  const drawing: Drawing = d instanceof Doc ? { name: '', doc: d } : asWordShows(d);
  const doc = drawing.doc;
  // (numbered as set_stereo and describe_objects count them: a figure's own atoms are not a structure)
  // (a grouped salt is one entry here but several structures there: each entry says their numbers)
  const numbered = structureSets(doc);
  const sets = drawing.record && doc.atoms.size ? [new Set(doc.atoms.keys())] : mergeGroupedIons(doc, numbered);
  const numberOf = new Map<number, number>();
  numbered.forEach((f, k) => { for (const id of f) numberOf.set(id, k + 1); });
  const numbersIn = (ids: Set<number>): Pick<StructureInfo, 'structure' | 'includes'> => {
    const nums = [...new Set([...ids].map((id) => numberOf.get(id)).filter((n): n is number => n !== undefined))].sort((a, b) => a - b);
    return { structure: nums[0] ?? 0, ...(nums.length > 1 ? { includes: nums.slice(1) } : {}) };
  };
  const out: StructureInfo[] = [];
  // (as the Analysis panel counts them: brackets marked ‡ or •, or with a charge, repeat nothing)
  const groups = withoutStrays(doc, withoutIons(visibleRepeatGroups(doc)));
  // (each grouped ion counts once, with a charged structure: never again with every other structure in its group)
  const usedIons = new Set<number>();
  for (const ids of sets) {
    // (with any ion written as text and grouped with it, BF4- beside a cation, as the Analysis panel's analysisExport has it)
    // (asked for any structure made of a charged fragment, even when the drawn ions merged here sum
    // to none: a drawn cation and anion grouped with typed K+ and Cl- still take them. A neutral
    // structure in the group takes none, a methane or nitromethane drawn CH3-N+(=O)-O-, whose
    // charges are in one fragment)
    const charged = (() => {
      const seen = new Set<number>();
      for (const id of ids) {
        if (seen.has(id)) continue;
        const one: number[] = [];
        for (const x of doc.fragmentOf(id)) { seen.add(x); if (ids.has(x)) one.push(x); }
        if (chargedWithRepeats(doc, one, groups)) return true;
      }
      return false;
    })();
    const ions = charged ? groupedIons(doc, ids).filter((c) => !usedIons.has(c.id)) : [];
    for (const c of ions) usedIons.add(c.id);
    const species = ions.length ? placeSpecies(doc, ions) : undefined;
    // (the molfile every SMILES export makes: atom maps and and/or stereo groups kept), with each
    // numbered repeat group drawn out as the Analysis panel does, so CH3-[CH2CH2]3-CH3 is octane
    const x = groups.length ? expandNumbered(doc, ids, groups, undefined, species) : null;
    const raw = x ? smilesMolfile(x.doc, x.ids, species && speciesDrawnOut(species, x), doc) : smilesMolfile(doc, ids, species);
    // (an atom made for a drawn-out unit is not in the drawing; a crossing bond the drawing-out
    // moved is cut where it now is, by the molfile's atoms, as the Analysis panel's analysisExport does)
    const moved = movedCuts(x, raw);
    const ex = x ? { ...raw, map: raw.map.map((id) => (x.copies.has(id) ? -1 : id)) } : raw;
    const base = { atoms: ids.size, ...numbersIn(ids), unreadLabels: [...new Set(ex.unknownLabels)] };
    // a numbered group that can't be drawn out (too big, or not one way to repeat) is counted by
    // arithmetic, as the Analysis panel's withUnits counts it: its unit cut out and weighed, and
    // added that many times; its SMILES and InChI would be of one unit, so none are given
    // (and a polymer's n is a repeat unit, counted as the Analysis panel's withLeftUnits counts
    // it: the end groups and each unit with its letter, never the one unit drawn as the molecule)
    const left = (x ? x.left : groups).filter((g) => g.count !== 1 && unitOf(g, ids));
    // (a generic structure, with R groups or an element list such as [Cl, Br, I], stands for several
    // compounds: its core formula only and no masses, as the Analysis panel gives, coordinators #656)
    const names = genericNamesOf(doc, ids);
    const [r0] = (await ask<'analyze'>({ type: 'analyze', mols: [{ molblock: ex.molblock, map: ex.map }] })).results;
    if (!r0 || r0.error) { out.push({ smiles: null, formula: '', mw: null, exactMass: null, charge: 0, inchi: null, inchiKey: null, ...base, error: r0?.error ?? 'Could not read this structure.' }); continue; }
    // (also an atom the engine can't weigh, a * or a label such as Alk or Hal, as the Analysis panel's "undefined")
    // (a numbered group left undrawn is counted unit by unit below, which says the same of such atoms)
    if (!left.length && (names.length || r0.partial || ex.generic.length || (r0.smiles ?? '').includes('*'))) {
      // (its SMILES, with * for each such atom, is still given: only the numbers would be wrong)
      // (and its charge, as the SMILES shows it, R-N+(CH3)3, with a generic atom's own, X- or M+)
      const expand = names.length ? 'Expand it in the app (Chemistry ▸ Polymers and R-Groups) to weigh each compound.' : '';
      out.push({ smiles: ex.unknownLabels.length ? null : r0.smiles || null, formula: r0.formula ?? '', mw: null, exactMass: null, charge: r0.charge ?? 0, inchi: null, inchiKey: null, ...base, note: [names.length ? couldBe(names) : '', WILDCARD_NOTE, expand].filter(Boolean).join(' ') });
      continue;
    }
    if (left.length) {
      // (a count too big, a group inside or across another that is repeated, or no element counts
      // from the engine would give a wrong formula: checked as the Analysis panel checks, src/chem/polymer.ts)
      const problem = leftUnitsProblem(groups, x ? x.left : groups, ids, !!r0.props, doc);
      if (problem) { out.push({ smiles: null, formula: '', mw: null, exactMass: null, charge: 0, inchi: null, inchiKey: null, ...base, error: problem }); continue; }
      // (with what holds each hapto complex together, from the drawing the molfile was written from:
      // the drawn-out one, so a metal copied by a unit is joined to its own rings)
      const joins = haptoJoins(x ? x.doc : doc, raw);
      const misses: (UnitMiss | null)[] = [];
      const units = await weighLeftUnits(doc, { ...ex, moved, joins }, left, async (molblock, cuts, j) => (await ask<'fragments'>({ type: 'fragments', molblock, cuts, joins: j })).results, undefined, misses);
      // (saying why a unit wasn't weighed, in the Analysis panel's words)
      const lostAt = units ? units.findIndex((u) => !u) : 0;
      if (!units || lostAt >= 0) {
        out.push({ smiles: null, formula: '', mw: null, exactMass: null, charge: 0, inchi: null, inchiKey: null, ...base, error: unitMissText(misses[lostAt] ?? 'engine', left[lostAt].count !== null) });
        continue;
      }
      const w = withRepeats(r0, units.filter((u): u is NonNullable<typeof u> => !!u));
      const r = w.r;
      if (w.polymer) {
        // a polymer: its formula is the end groups and each unit with its label, (C2H4)n, and its
        // masses are per unit, as the Analysis panel shows them; one unit's SMILES is another compound
        const p = w.polymer;
        // (an R group, or a wildcard in a unit: the core formula only. A wildcard outside every unit, in
        // the end groups, leaves the units' masses known: only the end groups have none)
        const core = !!p.partial || names.length > 0;
        const wildEnds = hasWildcard(r0);
        const chargedUnit = p.units.some((u) => u.charge);
        const why = 'and no SMILES or InChI is given (one unit\'s would be another compound).';
        out.push({
          // (a charged unit is there n times, so the polymer has no one net charge)
          smiles: null, formula: r.formula, mw: null, exactMass: null, charge: chargedUnit ? null : r.charge, inchi: null, inchiKey: null, ...base,
          ...(core ? {} : { polymer: {
            units: p.units.map((u) => ({ text: u.text, formula: u.formula, mw: round(u.mw, 3), exactMass: round(u.exact, 5), ...(u.charge ? { charge: u.charge } : {}) })),
            ends: p.ends, endsMw: wildEnds ? null : round(p.endMw, 3), endsExactMass: wildEnds ? null : round(p.endExact, 5), ...(chargedUnit ? { endsCharge: r.charge } : {}),
          } }),
          note: core
            ? `A polymer: its formula is the end groups and each repeat unit with its label (core only), and no masses, SMILES or InChI are given. ${names.length ? couldBe(names) : WILDCARD_NOTE}`
            : wildEnds
              ? `A polymer: its formula is the end groups and each repeat unit with its label, its masses are given for each repeat unit but not for the end groups, which have a wildcard atom (*) that stands for any atom, ${why}`
              : `A polymer: its formula is the end groups and each repeat unit with its label, its masses are given for each repeat unit and for the end groups, ${why}`,
        });
        continue;
      }
      // (a wildcard atom stands for any atom, and a unit with an R group in it for any group: no masses,
      // as the Analysis panel gives none for such a structure, showing its formula as "core only")
      if (hasWildcard(r0) || hasWildcard(r) || r.partial) {
        out.push({ smiles: null, formula: r.formula, mw: null, exactMass: null, charge: r.charge, inchi: null, inchiKey: null, ...base, note: `Its numbered repeat group is too big to draw out (or has no one way to repeat), so the formula is counted unit by unit and no SMILES or InChI is given. ${WILDCARD_NOTE}` });
        continue;
      }
      out.push({ smiles: null, formula: r.formula, mw: round(r.mw, 3), exactMass: round(r.exact, 5), charge: r.charge, inchi: null, inchiKey: null, ...base, note: `Its numbered repeat group is too big to draw out (or has no one way to repeat), so the formula and masses are counted unit by unit and no SMILES or InChI is given.` });
      continue;
    }
    const r = r0;
    // (a structure with a run of atoms too long for SMILES (the engine says so with no SMILES) has none, but still has its formula and mass)
    const smiles = ex.unknownLabels.length ? null : (r.smiles || (await molToSmiles(ex.molblock).catch(() => null)));
    // (no InChI where a label isn't read: it would be the InChI of the structure with a dummy atom there)
    const inchi = ex.unknownLabels.length ? { inchi: null, inchiKey: null } : await inchiOf(ex.molblock);
    // (the SMILES and InChI are made from the molfile, which has no quadruple bond: said where a
    // SMILES was written, in the words every molfile export uses)
    const [note] = smiles ? quadrupleNote(ex.quadrupleAsSingle) : [];
    if (hasWildcard(r) || smilesHasWildcard(smiles)) { out.push({ smiles, formula: r.formula, mw: null, exactMass: null, charge: r.charge, ...inchi, ...base, note: [note, WILDCARD_NOTE].filter(Boolean).join(' ') }); continue; }
    out.push({ smiles, formula: r.formula, mw: round(r.mw, 3), exactMass: round(r.exact, 5), charge: r.charge, ...inchi, ...base, ...(note ? { note } : {}) });
  }
  return out;
}

/** The kinds of picture a ChemDraw file holds as they are (cdxml-write.ts fillPicture). */
const CHEMDRAW_PICTURES = /^data:image\/(?:png|jpeg|gif|bmp|x-emf)[;,]/i;

/**
 * PNGs of a drawing's SVG pictures (an equation's too), which a ChemDraw file can't hold, made here as the
 * app's canvas makes them: on white, for writeCdxml's `raster`. `left`: how many pictures there was no PNG for
 * (WebP ones, which the rasterizer here doesn't read, damaged ones, and those of a kind not known or not in the drawing).
 */
export async function pngsForChemDraw(doc: Doc): Promise<{ raster: (src: string) => string | null; left: number }> {
  const made = new Map<string, string | null>();
  let left = 0;
  // (one PNG for each picture, as big as the biggest place it is shown at needs)
  const biggest = new Map<string, Shape>();
  const across = (s: Shape) => Math.max(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1));
  for (const s of doc.shapes.values()) if (s.src && across(s) > across(biggest.get(s.src) ?? { ...s, x2: s.x1, y2: s.y1 })) biggest.set(s.src, s);
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'picture' || !s.src || s.plate?.crystal || CHEMDRAW_PICTURES.test(s.src)) continue;
    if (!made.has(s.src)) {
      const at = biggest.get(s.src) ?? s;
      const w = Math.abs(at.x2 - at.x1), h = Math.abs(at.y2 - at.y1), k = Math.min(300 / 72, 4000 / Math.max(w, h, 1));
      let png: string | null = null;
      if (/^data:image\/svg\+xml[;,]/i.test(s.src)) try {
        png = dataUrl(await svgPng(new TextDecoder().decode(fromDataUrl(s.src).bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), '#ffffff'), 'image/png');
      } catch { /* left out, and said */ }
      made.set(s.src, png);
    }
    if (!made.get(s.src)) left++;
  }
  return { raster: (src) => made.get(src) ?? null, left };
}

/**
 * A short account of a drawing: what objects it has and each structure's facts. What is hidden in
 * the drawing is not told (as the app's Assistant is told only what is shown); `hiddenStructures`
 * says how many structures that left out. The others keep the numbers every command counts them by.
 */
export async function describe(d: Drawing): Promise<{ name: string; counts: Record<string, number>; structures: StructureInfo[]; hiddenStructures?: number }> {
  const doc = d.unseen ? new Doc() : withoutHidden(d.doc);
  const counts: Record<string, number> = { atoms: doc.atoms.size, bonds: doc.bonds.size, arrows: doc.arrows.size, captions: doc.captions.size, shapes: doc.shapes.size };
  for (const k of Object.keys(counts)) if (!counts[k]) delete counts[k];
  if (d.unseen) return { name: d.name, counts, structures: [], ...(structureSets(d.doc).length ? { hiddenStructures: structureSets(d.doc).length } : {}) };
  const all = await structures(d);
  const shown = new Set(shownFragments(d.doc).flatMap((f) => [...f]));
  const hidden = new Set(structureSets(d.doc).flatMap((f, k) => ([...f].some((id) => !shown.has(id)) ? [k + 1] : [])));
  if (!hidden.size) return { name: d.name, counts, structures: all };
  return { name: d.name, counts, structures: all.filter((s) => ![s.structure, ...(s.includes ?? [])].some((n) => hidden.has(n))), hiddenStructures: hidden.size };
}

/** "slide 2 is empty", for the slides of a PowerPoint file (their records, counting from 0) with no drawing. */
export function emptyNote(file: string, empty: readonly number[] | undefined): string {
  return empty?.length ? `${file}: ${empty.length === 1 ? `slide ${empty[0] + 1} is` : `slides ${empty.map((i) => i + 1).join(', ')} are`} empty.` : '';
}

/** All the text of a drawing, in order (for reading conditions, labels and notes): its captions, then what is typed in its shapes, tables (a table's title, each cell and its notes), TLC plates and gels (lane names and the line under them) and charts (titles and series names). */
export function captionTexts(all: Doc): string[] {
  const doc = withoutHidden(all);
  const texts = [...doc.captions.values()].map((c) => c.runs);
  const seen = { cells: 0, chars: 0 };
  for (const { text, table, plate, chart } of doc.shapes.values()) {
    if (text) texts.push(text.runs);
    // (lane names only where the plate shows them)
    if (plate) for (const t of [...(plate.labels ? plate.lanes.map((l) => l.label) : []), plate.note]) texts.push([{ text: t ?? '' }]);
    // (a damaged chart, with no axes or cells that aren't text, only loses its own text)
    if (chart) try {
      const c = chart.chart, plain = (t: string | undefined) => markupRuns(t ?? '').map((r) => r.text).join('');
      for (const t of [plain(c.title), plain(c.x?.title), plain(c.y?.title), plain(c.y2?.title)]) texts.push([{ text: t }]);
      // (the names alone: the data they are of is not text, and can be far more of it than the file has)
      for (const name of boxSeriesNames(chart, seen)) texts.push([{ text: name }]);
    } catch { /* what was read of it */ }
    if (!table) continue;
    // (one by one: a big table's cells are more than one call takes)
    texts.push(table.title ?? []);
    for (const r of table.rows) for (const c of r) texts.push(c.runs);
    texts.push(table.notes ?? []);
  }
  return texts.map((runs) => runs.map((r) => r.text).join('')).filter((t) => t.trim());
}

/** A file name stem safe to write: one starting with a dot (a hidden file on Mac and Linux) gets a _ before it. */
export function safeStem(stem: string): string {
  return /^\./.test(stem) ? `_${stem}` : stem;
}
