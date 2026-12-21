// The structures in a file and where each one is: in a drawing, on a slide, in a document (a
// figure in its text), or in a spreadsheet's cell; each with the compound number under it when
// it has one. File > Find Structure in Files searches these, and the compound library notes the
// files its compounds appear in from them.

import { Doc, type Caption, type Contents, type Shape } from '../model';
import { plainMeasure, schemeItems } from '../chem/reaction';
import { labelsOf } from '../chem/scheme-layout';
import { plainText } from '../richtext';
import { toMolfile } from '../chem/molfile';
import { finiteStructure, repeatGroups } from '../chem/polymer';
import { flagOwners as ownersOf } from '../chem/chiral-flag';
import { groupedIonFragments, groupedIons, ionCharge, placeSpecies } from '../chem/species';
import { readCdxml } from '../io/cdxml';
import { cdxToCdxml, isCdx } from '../io/cdx';
import { extensionOf, SLIDES_OPEN_ONLY } from '../io/files';
import { DOC_OPEN_ONLY } from '../io/doc-sniff';
import { addQueryCounts, chemFormatOf, FOREIGN_EXTENSIONS, molfileToKeep, readScene, sceneToDoc, type MolNoteSource, type QueryCounts } from '../io/chem-formats';
import type { DocText } from '../document/document';
import { usedObjects } from '../document/document';
import type { Workbook } from '../sheet/workbook';
import { colOf, rowOf } from '../sheet/refs';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996 } from '../style';
import { isHidden } from '../live/visible';

/** Where in a file a structure is. */
export type Spot =
  | { kind: 'drawing' }
  /** A slide (from 0) of a presentation or design. */
  | { kind: 'slide'; slide: number }
  /** A figure in a document's text (its object id, and which of the document's figures it is, from 1). */
  | { kind: 'figure'; object: number; n: number }
  | { kind: 'cell'; sheet: number; sheetName: string; row: number; col: number };

/** One structure found: where it is, its atoms there, the number under it, and its molfile. */
export interface Found {
  spot: Spot;
  atoms: number[];
  label?: string;
  molblock: string;
}

/** A column's letters (0 → A, 27 → AB). */
export function colName(c: number): string {
  let s = '';
  for (let k = c + 1; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}

/** Where a structure is, in words: "slide 3", "figure 2", "Sheet1!B4", "the drawing". */
export function spotText(s: Spot): string {
  switch (s.kind) {
    case 'drawing': return 'the drawing';
    case 'slide': return `slide ${s.slide + 1}`;
    case 'figure': return `figure ${s.n}`;
    case 'cell': return `${s.sheetName}!${colName(s.col)}${s.row + 1}`;
  }
}

/** The text of the compound number under a structure, if it has one. */
const labelText = (doc: Doc, caption: number | undefined): string | undefined => {
  const c = caption !== undefined ? doc.captions.get(caption) : undefined;
  const t = c ? plainText(c.runs).trim() : '';
  return t || undefined;
};

/**
 * Each shown structure in a drawing (its atoms, and the compound number under it), largest first.
 * A hidden one is left out: Find Structure in Files would go to atoms no one can see (and Delete
 * would then remove them), and Add Numbered would add a structure the Library can't show.
 */
export function structuresIn(doc: Doc): { atoms: number[]; label?: string }[] {
  if (!doc.atoms.size) return [];
  const items = schemeItems(doc, plainMeasure(doc));
  const labels = labelsOf(items, new Set(), doc, doc.style.bondLength || 14.4);
  const out: { atoms: number[]; label?: string }[] = [];
  for (const it of items) {
    if (!it.atoms.length) continue;
    // a lone atom with a label is usually text drawn as an atom (a reagent's name): kept, it may be a reagent searched for
    const caps = labels.get(it) ?? [];
    const label = caps.map((c) => labelText(doc, c.caption)).find((t) => t !== undefined && t.length <= 12);
    out.push({ atoms: it.atoms, ...(label ? { label } : {}) });
  }
  return out.sort((a, b) => b.atoms.length - a.atoms.length);
}

/**
 * Structures as salts: a charged structure takes in the charged structures (Br⁻) and the ions typed
 * as text (BF4−) grouped with it (Format > Group), as the Analysis panel counts them; a neutral one
 * is never merged. A structure taken into another's salt is not listed again on its own.
 */
export function withSalts<P extends { atoms: number[] }>(doc: Doc, parts: P[]): (P & SaltReading)[] {
  const groups = repeatGroups(doc), owners = ownersOf(doc);
  const taken = new Set<number>();
  const out: (P & SaltReading)[] = [];
  for (const p of parts) {
    if (p.atoms.some((a) => taken.has(a))) continue;
    const atoms = new Set(p.atoms);
    let ions: Caption[] = [];
    if (p.atoms.reduce((q, id) => { const a = doc.atoms.get(id); return q + (a ? ionCharge(a) : 0); }, 0)) {
      // (a shown structure takes no hidden ion grouped with it: Find Structure would go to atoms no
      // one can see; rule 6 review of the follow-up to PR #1202)
      const shown = !p.atoms.some((id) => { const a = doc.atoms.get(id); return !!a && isHidden(a); });
      for (const g of groupedIonFragments(doc, atoms)) {
        if (shown && [...g].some((id) => { const a = doc.atoms.get(id); return !!a && isHidden(a); })) continue;
        for (const x of g) atoms.add(x);
      }
      ions = groupedIons(doc, atoms).filter((c) => !shown || !isHidden(c));
    }
    // (a structure taken into this salt gives it its label when this one has none, compound 2: the
    // anion's number is not lost because the cation is listed first. Only the label: the first
    // structure taken in that has one)
    let whole: P = p;
    if (atoms.size > p.atoms.length && (p as { label?: string }).label === undefined) {
      const q = parts.find((o) => o !== p && o.atoms.length && (o as { label?: string }).label !== undefined && o.atoms.every((a) => !taken.has(a) && atoms.has(a)));
      if (q) whole = { ...p, label: (q as { label?: string }).label };
    }
    for (const a of atoms) taken.add(a);
    const mine = groups.filter((g) => g.inner.some((id) => atoms.has(id)));
    const molecule = finiteStructure(doc, atoms, mine);
    // A polymer with an unspecified length has no whole-molecule key or molecular weight.
    if (!molecule) continue;
    const brackets = [...new Set(mine.flatMap((g) => [g.label.id, g.other.id]))];
    out.push({ ...whole, atoms: [...atoms], ions, owners,
      ...(brackets.length ? { brackets } : {}),
      ...(molecule.doc !== doc ? { expanded: { doc: molecule.doc, ids: molecule.ids } } : {}) });
  }
  return out;
}

interface SaltReading {
  ions: Caption[];
  owners?: Map<number, Shape>;
  brackets?: number[];
  expanded?: { doc: Doc; ids: number[] };
}

/**
 * A structure's molfile, with the ions typed as text in its salt: the chemistry engine's (for its
 * formula and weight), or with `forFile` the one written for files and kept (molfileToKeep: labels
 * as superatom groups, enhanced stereo and the chiral flag, as Save As MOL writes them, without atom maps).
 */
export function saltMolfile(doc: Doc, s: { atoms: number[] } & SaltReading, forFile = false, flagOwners?: Map<number, Shape>, mols?: MolNoteSource[]): string {
  const species = placeSpecies(doc, s.ions);
  const d = s.expanded?.doc ?? doc, ids = s.expanded?.ids ?? s.atoms;
  const owners = flagOwners ?? s.owners;
  // (the engine's with the drawn and/or stereo groups and the Rac or Rel flag, as an SI compound's
  // (engineMolfileOf): a racemate is the same library entry whichever way it was added)
  return forFile ? molfileToKeep(d, ids, species, owners, mols) : toMolfile(d, ids, '', { species, enhanced: true, coordination: true, flagOwners: owners }).molblock;
}

/** The structures in a drawing, each with the counterions drawn or typed beside it, as the library keeps them. */
export function foundIn(doc: Doc, spot: Spot): Found[] {
  return withSalts(doc, structuresIn(doc)).map((s) => ({ spot, atoms: s.atoms, ...(s.label ? { label: s.label } : {}), molblock: saltMolfile(doc, s) }));
}

/** The structures in a drawing's contents (a slide, a figure, a cell). */
export function foundInContents(c: Contents, spot: Spot, style = ACS_1996): Found[] {
  if (!c.atoms.length) return [];
  return foundIn(structureDoc(c, style), spot);
}

/**
 * The structures on a presentation's slides (`docOf` gives each slide's drawing). A slide with no
 * atoms is passed over before its drawing is copied: a long deck of text slides costs nothing.
 * A slide with atoms is copied once (into the drawing the structures are read from), not first
 * into its contents and then again.
 */
export function foundInSlides(count: number, docOf: (i: number) => Pick<Doc, 'atoms' | 'bonds' | 'captions' | 'arrows' | 'shapes' | 'style'>): Found[] {
  const out: Found[] = [];
  for (let i = 0; i < count; i++) {
    const d = docOf(i);
    if (!d.atoms.size) continue;
    const c: Contents = { atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [...d.captions.values()], arrows: [...d.arrows.values()], shapes: [...d.shapes.values()] };
    out.push(...foundInContents(c, { kind: 'slide', slide: i }, d.style));
  }
  return out;
}

/** How the other kinds of file are read (the app's own readers, loaded when needed). */
export interface FileReaders {
  document(bytes: Uint8Array, name: string): Promise<DocText>;
  sheet(bytes: Uint8Array, name: string, query?: QueryCounts): Promise<Workbook>;
  /** Each slide's drawing, in order. */
  slides(bytes: Uint8Array): Promise<Contents[]>;
}

// (Word's and PowerPoint's macro files and templates: Word's old binary .doc is no ZIP, and isn't searched)
const WORD_ZIPS = ['docx', ...DOC_OPEN_ONLY.filter((x) => x !== 'doc')];
const SLIDE_ZIPS = ['pptx', ...SLIDES_OPEN_ONLY];

/** The kinds of file searched. */
export const SEARCHED_EXTENSIONS = ['cdxml', 'cdx', ...WORD_ZIPS, ...SLIDE_ZIPS, 'xlsx', 'xlsm', 'sdf', 'sd', ...FOREIGN_EXTENSIONS];

// (a ZIP's whole signature, as opening a file checks: PK\x03\x04, or an empty one's PK\x05\x06)
const zip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));

/** The structures in a document's figures, in the order they come in the text. */
export function foundInDocument(t: DocText): Found[] {
  const out: Found[] = [];
  let n = 0;
  for (const id of usedObjects(t)) {
    const o = t.objects[id];
    if (o?.kind !== 'drawing') continue;
    n++;
    out.push(...foundInContents(o.contents, { kind: 'figure', object: id, n }, t.drawingStyle ?? ACS_1996));
  }
  return out;
}

/** The structures in a workbook's cells, sheet by sheet, row by row. */
export function foundInWorkbook(book: Workbook): Found[] {
  const out: Found[] = [];
  book.sheets.forEach((s, i) => {
    const keys = [...s.cells.keys()].filter((k) => s.cells.get(k)?.structure).sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
    for (const k of keys) out.push(...foundInContents(s.cells.get(k)!.structure!.contents, { kind: 'cell', sheet: i, sheetName: s.name, row: rowOf(k), col: colOf(k) }, book.drawingStyle));
  });
  return out;
}

/** Every structure in a file (by its name's extension, or what its bytes are). */
export async function foundInFile(bytes: Uint8Array, name: string, read: FileReaders, query?: QueryCounts): Promise<Found[]> {
  const ext = extensionOf(name);
  // (a ChemDraw file's element lists counted with the other formats' atom lists, so the search says so)
  const chemdraw = (r: ReturnType<typeof readCdxml>) => {
    if (query && r.stats.elementLists) addQueryCounts(query, { queryElementLists: r.stats.elementLists });
    return foundIn(r.doc, { kind: 'drawing' });
  };
  if (ext === 'cdx' || isCdx(bytes)) return chemdraw(readCdxml(cdxToCdxml(bytes)));
  if (ext === 'cdxml') return chemdraw(readCdxml(new TextDecoder().decode(bytes)));
  // an SD file opens as a sheet, a structure to a row; the other chemistry files as a drawing
  if (ext === 'sdf' || ext === 'sd') return foundInWorkbook(await read.sheet(bytes, name, query));
  if (FOREIGN_EXTENSIONS.includes(ext)) {
    const text = new TextDecoder().decode(bytes);
    const fmt = chemFormatOf(name, text);
    const scene = fmt && readScene(fmt, text);
    if (scene && query) addQueryCounts(query, scene);
    return scene ? foundIn(sceneToDoc(scene, ACS_1996, null, { fromFile: true }).doc, { kind: 'drawing' }) : [];
  }
  if (!zip(bytes)) return [];
  if (WORD_ZIPS.includes(ext)) return foundInDocument(await read.document(bytes, name));
  if (ext === 'xlsx' || ext === 'xlsm') return foundInWorkbook(await read.sheet(bytes, name));
  if (SLIDE_ZIPS.includes(ext)) {
    const slides = await read.slides(bytes);
    return slides.flatMap((c, i) => foundInContents(c, { kind: 'slide', slide: i }));
  }
  return [];
}
