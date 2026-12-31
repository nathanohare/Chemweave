// The structures in a file and where each one is: in a drawing, on a slide, in a document (a
// figure in its text), or in a spreadsheet's cell; each with the compound number under it when
// it has one. File > Find Structure in Files searches these, and the compound library notes the
// files its compounds appear in from them.

import { PASSWORD_NOTE, odfWithPassword, passwordKind } from '../io/ooxml';
import { ODF_PASSWORD_NOTE } from '../io/sheet-sniff';
import { Doc, isMetalAtom, type Caption, type Contents, type Shape } from '../model';
import { plainMeasure, schemeItems } from '../chem/reaction';
import { compoundLabels } from '../chem/scheme-layout';
import { plainText } from '../richtext';
import { toMolfile } from '../chem/molfile';
import { expandNumbered, numberedLeft as leftInDrawing, keptRepeatGroups, visibleRepeatGroups, speciesDrawnOut, withoutIons, withoutStrays, leftNumbered, type RepeatExpansion, type RepeatGroup } from '../chem/polymer';
import { flagOwners as flagOwnersOf } from '../chem/chiral-flag';
import { chargedWithRepeats, groupedIonFragments, groupedIons, placeSpecies } from '../chem/species';
import { readCdxml } from '../io/cdxml';
import { chemDrawText, isCdx } from '../io/cdx';
import type { Selection } from '../editor/editor';
import { polymerForm, type PolymerForm } from '../chem/polymer-smiles';
import { extensionOf, SHEET_OPEN_ONLY, SLIDES_OPEN_ONLY } from '../io/files';
import { DOC_OPEN_ONLY } from '../io/doc-sniff';
import { addQueryCounts, chemFormatOf, FOREIGN_EXTENSIONS, molfileToKeep, molNoteSentences, readScene, repeatsToWrite, sceneToDoc, type MolNoteSource, type QueryCounts } from '../io/chem-formats';
import { firstSlideNumber, type DeckSettings } from '../deck/deck';
import type { DocText } from '../document/document';
import { shownFigure } from '../document/shown-figure';
import { usedObjects } from '../document/document';
import type { Workbook } from '../sheet/workbook';
import { colOf, rowOf } from '../sheet/refs';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996, type DocStyle } from '../style';
import { isHidden } from '../live/visible';

/** Whether a structure, with the ions typed as text beside it, has a numbered repeat group that can't be drawn out (polymer.ts). */
export function numberedLeft(doc: Doc, atoms: number[], groups?: readonly RepeatGroup[], ions: Iterable<Caption> = []): boolean {
  return leftInDrawing(doc, atoms, groups, placeSpecies(doc, ions));
}

/** Where in a file a structure is. */
export type Spot =
  | { kind: 'drawing' }
  /** A slide (from 0) of a presentation or design, and its first slide's number when that isn't 1. */
  | { kind: 'slide'; slide: number; first?: number }
  /** A figure in a document's text (its object id, and which of the document's figures it is, from 1). */
  | { kind: 'figure'; object: number; n: number }
  | { kind: 'cell'; sheet: number; sheetName: string; row: number; col: number };

/** One structure found: where it is, its atoms there, the number under it, and its molfile. */
export interface Found {
  spot: Spot;
  atoms: number[];
  label?: string;
  molblock: string;
  /** For one with a metal: its molfile as the Compound Library keeps it, with the dative bonds that the engine's (`molblock`) leaves out. */
  kept?: string;
  /** A polymer (brackets labeled n): what its own SMILES is made from, as `molblock` holds one unit only. */
  polymer?: PolymerForm;
  /** The drawing it is in, for one that older versions read otherwise (firstVersions): with a numbered repeat group, or racemic or relative stereo. */
  older?: Doc;
  /** It has a numbered repeat group (drawn out in `molblock`). */
  counted?: true;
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
    case 'slide': return `slide ${s.slide + (s.first ?? 1)}`;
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
  const labels = compoundLabels(items, doc, doc.style.bondLength || 14.4);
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
export function withSalts<P extends { atoms: number[] }>(doc: Doc, parts: P[]): (P & { ions: Caption[] })[] {
  const taken = new Set<number>();
  let groups: RepeatGroup[] | undefined;
  const out: (P & { ions: Caption[] })[] = [];
  for (const p of parts) {
    if (p.atoms.some((a) => taken.has(a))) continue;
    const atoms = new Set(p.atoms);
    let ions: Caption[] = [];
    if (chargedWithRepeats(doc, p.atoms, (groups ??= visibleRepeatGroups(doc)))) {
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
    out.push({ ...whole, atoms: [...atoms], ions });
  }
  return out;
}

/**
 * A structure's molfile, with the ions typed as text in its salt: the chemistry engine's (for its
 * formula and weight), or with `forFile` the one written for files and kept (molfileToKeep: labels
 * as superatom groups, enhanced stereo and the chiral flag, as Save As MOL writes them, without atom maps).
 * `groups`: every repeat group in the drawing, to look them up once for many structures.
 */
export function saltMolfile(doc: Doc, s: { atoms: number[]; ions: Caption[] }, forFile = false, flagOwners?: Map<number, Shape>, mols?: MolNoteSource[], groupsIn: readonly RepeatGroup[] = visibleRepeatGroups(doc), madeOut?: RepeatExpansion | null): string {
  // (brackets marked ‡, • or with a charge repeat nothing: a molfile has no place for them)
  const groups = withoutIons(groupsIn);
  // (each numbered repeat group drawn out, as the Analysis panel weighs it: CH3-[CH2]4-CH3 is
  // hexane, never the propane its drawn atoms alone are. The kept molfile holds the whole molecule
  // with the group as a multiple group (read back here as its brackets and the unit drawn); the
  // drawing kept beside it (libraryPart) keeps the brackets as drawn)
  const ions = placeSpecies(doc, s.ions);
  // (`madeOut`: drawn out by the caller already, with a budget for the whole file, so no file draws
  // one structure out twice)
  const x = madeOut !== undefined ? madeOut : groups.length ? expandNumbered(doc, s.atoms, groups, undefined, ions) : null;
  const species = speciesDrawnOut(ions, x);
  const d = x?.doc ?? doc, ids = x?.ids ?? s.atoms;
  // (the engine's with the drawn and/or stereo groups and the Rac or Rel flag, as an SI compound's
  // (engineMolfileOf): a racemate is the same library entry whichever way it was added)
  // (the chiral flags from the drawing, which the drawn-out copy has no shapes for: a Rac or Rel
  // flag kept in the library's SMILES, so a racemate is not taken for one enantiomer)
  const owners = flagOwners ?? (x ? flagOwnersOf(doc) : undefined);
  return forFile ? molfileToKeep(d, ids, species, owners, mols, repeatsToWrite(doc, s.atoms, x, undefined, groups)) : toMolfile(d, ids, '', { species, enhanced: true, ...(owners ? { flagOwners: owners } : {}) }).molblock;
}

/**
 * A structure's molfiles as versions before numbered repeat groups were drawn out wrote them for the chemistry
 * engine, each group once: with its stereo groups and Rac or Rel flag, and, as the oldest did, without.
 */
export function firstVersions(doc: Doc, atoms: readonly number[]): string[] {
  const [s] = withSalts(doc, [{ atoms: [...atoms] }]);
  return [saltMolfile(doc, s, false, undefined, undefined, []), toMolfile(doc, s.atoms, '', { species: placeSpecies(doc, s.ions) }).molblock];
}

/** How many more atoms numbered repeat groups may be drawn out to, over a whole file's structures. */
export interface AtomBudget { left: number }
/** Far more than a real file has, 25 polymers of the largest size drawn out: a small damaged or made-up file of hundreds held the window for half a minute at every save. */
export const atomBudget = (): AtomBudget => ({ left: 50_000 });

/**
 * Each structure with its numbered repeat groups drawn out (null where it has none), once for all its molfiles,
 * and whether one is still only one unit (numberedLeft): its molfile would be another compound's.
 */
export function repeatsDrawnOut(doc: Doc, parts: readonly { atoms: number[]; ions: Caption[] }[], groups: readonly RepeatGroup[], budget: AtomBudget = atomBudget()): { x: RepeatExpansion | null; left: boolean }[] {
  const repeats = withoutIons(groups), whole = withoutStrays(doc, groups);
  return parts.map((s) => {
    const x = repeats.length ? expandNumbered(doc, s.atoms, repeats, budget, placeSpecies(doc, s.ions)) : null;
    return { x, left: leftNumbered(x, whole, s.atoms) };
  });
}

/** A structure as the Compound Library takes it: the molfile it keeps, the engine's (weighed, and the entry it is found by), and what the kept one can't hold. */
export interface LibraryForms { molfile: string; engine: string; notes: string[] }

/** One structure of a drawing (its atoms and the ions typed in its salt) as Add to Compound Library keeps and weighs it. */
export function libraryForms(doc: Doc, s: { atoms: number[]; ions: Caption[] }, owners: Map<number, Shape> = flagOwnersOf(doc)): LibraryForms {
  const mols: MolNoteSource[] = [], groups = visibleRepeatGroups(doc), [{ x }] = repeatsDrawnOut(doc, [s], groups);
  const molfile = saltMolfile(doc, s, true, owners, mols, groups, x);
  return { molfile, engine: saltMolfile(doc, s, false, owners, undefined, groups, x), notes: molNoteSentences(mols, { v3000: false }) };
}

/**
 * What a Compound Library entry keeps of a structure's drawing (taken with extractDrawing): its atoms
 * and bonds, the ions typed in its salt, its chiral flag (which its molfile has, so the structure put
 * back from the library has it too) and the brackets of its repeat groups with their labels, so it is
 * put back as drawn (CH3–[CH2]4–CH3 with its brackets, not the propane its atoms alone are).
 * `owners`: each structure's chiral flag (flagOwners).
 */
export function libraryPart(doc: Doc, part: { atoms: number[]; ions: Caption[] }, owners: Map<number, Shape>, groups: readonly RepeatGroup[] = keptRepeatGroups(doc)): Selection {
  const atoms = new Set(part.atoms);
  const bonds = new Set([...doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id));
  const shapes = new Set([...owners].filter(([first]) => atoms.has(first)).map(([, s]) => s.id));
  // (not a neighbor's brackets round a loose hydrogen or deuterium of it, which they don't repeat)
  for (const g of withoutStrays(doc, groups)) if (g.inner.some((id) => atoms.has(id))) { shapes.add(g.label.id); shapes.add(g.other.id); }
  return { atoms, bonds, captions: new Set(part.ions.map((c) => c.id)), arrows: new Set(), shapes };
}


/** The structures in a drawing, each with the counterions drawn or typed beside it, as the library keeps them. */
export function foundIn(doc: Doc, spot: Spot, budget: AtomBudget = atomBudget()): Found[] {
  // (not one with a numbered repeat group that can't be drawn out: its molfile is one unit of it,
  // another compound, which would be found for that one)
  const groups = visibleRepeatGroups(doc), repeated = withoutStrays(doc, groups), owners = flagOwnersOf(doc);
  const parts = withSalts(doc, structuresIn(doc)), made = repeatsDrawnOut(doc, parts, groups, budget);
  return parts.flatMap((s, i): Found[] => {
    const { x, left } = made[i];
    if (left) return [];
    const counted = repeated.some((g) => g.count !== null && g.count !== 1 && g.inner.some((id) => s.atoms.includes(id)));
    const marked = s.atoms.some((id) => owners.has(id) || doc.atoms.get(id)?.enhStereo);
    const metal = s.atoms.some((id) => { const a = doc.atoms.get(id); return !!a && isMetalAtom(a); });
    const polymer = polymerForm(doc, s.atoms, placeSpecies(doc, s.ions), groups, owners);
    return [{ spot, atoms: s.atoms, ...(s.label ? { label: s.label } : {}), molblock: saltMolfile(doc, s, false, undefined, undefined, groups, x), ...(metal ? { kept: saltMolfile(doc, s, true, owners, undefined, groups, x) } : {}), ...(counted || marked ? { older: doc } : {}), ...(counted ? { counted } : {}), ...(polymer ? { polymer } : {}) }];
  });
}

/** What a structure found and a Compound Library entry of its SMILES are compared by: the molfile that says which isomer it is drawn as (sameIsomer, noteMentions). */
export const isomerMolfile = (f: Pick<Found, 'molblock' | 'kept'>): string => f.kept ?? f.molblock;

/** The structures in a drawing's contents (a slide, a figure, a cell). */
export function foundInContents(c: Contents, spot: Spot, style = ACS_1996, budget?: AtomBudget): Found[] {
  if (!c.atoms.length) return [];
  return foundIn(structureDoc(c, style), spot, budget);
}

/**
 * The structures on a presentation's slides (`docOf` gives each slide's drawing). A slide with no
 * atoms is passed over before its drawing is copied: a long deck of text slides costs nothing.
 * A slide with atoms is copied once (into the drawing the structures are read from), not first
 * into its contents and then again.
 */
export function foundInSlides(count: number, docOf: (i: number) => Pick<Doc, 'atoms' | 'bonds' | 'captions' | 'arrows' | 'shapes' | 'style'>, first = 1): Found[] {
  const out: Found[] = [], budget = atomBudget();
  for (let i = 0; i < count; i++) {
    const d = docOf(i);
    if (!d.atoms.size) continue;
    const c: Contents = { atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [...d.captions.values()], arrows: [...d.arrows.values()], shapes: [...d.shapes.values()] };
    out.push(...foundInContents(c, { kind: 'slide', slide: i, ...(first !== 1 ? { first } : {}) }, d.style, budget));
  }
  return out;
}

/** How the other kinds of file are read (the app's own readers, loaded when needed). */
export interface FileReaders {
  document(bytes: Uint8Array, name: string): Promise<DocText>;
  sheet(bytes: Uint8Array, name: string, query?: QueryCounts): Promise<Workbook>;
  /** Each slide's drawing, in order, with the style it is drawn in (slideDrawings). */
  slides(bytes: Uint8Array): Promise<SlideDrawing[]>;
}

/** What is on a slide, the style it is drawn in (the deck's; ACS 1996 when not given), and the first slide's number when it isn't 1. */
export type SlideDrawing = Contents & { style?: DocStyle; first?: number };

/**
 * The slides of a presentation read from a file, as Find Structure in Files reads them: each with the
 * deck's drawing style, as the slide has when the deck is open. Structures on slides are drawn larger
 * than on a page, and how far a compound number may be from its structure goes by the bond length.
 */
export function slideDrawings(deck: { slides: { contents: Contents }[]; master: { drawing: DocStyle }; settings?: DeckSettings }): SlideDrawing[] {
  const first = firstSlideNumber(deck.settings);
  return deck.slides.map((s) => ({ ...s.contents, style: deck.master.drawing, ...(first !== 1 ? { first } : {}) }));
}

// (Word's and PowerPoint's macro files and templates: Word's old binary .doc is no ZIP, and isn't searched)
const WORD_ZIPS = ['docx', ...DOC_OPEN_ONLY.filter((x) => x !== 'doc')];
const SLIDE_ZIPS = ['pptx', ...SLIDES_OPEN_ONLY];
// (Excel's templates too; its old binary .xls is no ZIP, and OpenDocument files aren't searched)
const SHEET_ZIPS = ['xlsx', 'xlsm', ...SHEET_OPEN_ONLY.filter((x) => x !== 'xls' && x !== 'ods')];

/** The kinds of file searched. */
export const SEARCHED_EXTENSIONS = ['cdxml', 'cdx', ...WORD_ZIPS, ...SLIDE_ZIPS, ...SHEET_ZIPS, 'sdf', 'sd', ...FOREIGN_EXTENSIONS];

// (a ZIP's whole signature, as opening a file checks: PK\x03\x04, or an empty one's PK\x05\x06)
const zip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));

/** The structures in a document's figures, in the order they come in the text. */
export function foundInDocument(t: DocText): Found[] {
  const out: Found[] = [], budget = atomBudget();
  let n = 0;
  for (const id of usedObjects(t)) {
    const o = t.objects[id];
    if (o?.kind !== 'drawing') continue;
    n++;
    if (o.contents.atoms.length) out.push(...foundIn(shownFigure(o, t.drawingStyle ?? ACS_1996), { kind: 'figure', object: id, n }, budget));
  }
  return out;
}

/** The structures in a workbook's cells, sheet by sheet, row by row. */
export function foundInWorkbook(book: Workbook): Found[] {
  const out: Found[] = [], budget = atomBudget();
  book.sheets.forEach((s, i) => {
    const keys = [...s.cells.keys()].filter((k) => s.cells.get(k)?.structure).sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
    for (const k of keys) out.push(...foundInContents(s.cells.get(k)!.structure!.contents, { kind: 'cell', sheet: i, sheetName: s.name, row: rowOf(k), col: colOf(k) }, book.drawingStyle, budget));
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
  if (ext === 'cdx' || ext === 'cdxml' || isCdx(bytes)) return chemdraw(readCdxml(chemDrawText(bytes, ext)));
  // an SD file opens as a sheet, a structure to a row; the other chemistry files as a drawing
  if (ext === 'sdf' || ext === 'sd') return foundInWorkbook(await read.sheet(bytes, name, query));
  if (FOREIGN_EXTENSIONS.includes(ext)) {
    const text = new TextDecoder().decode(bytes);
    const fmt = chemFormatOf(name, text);
    const scene = fmt && readScene(fmt, text);
    if (!scene) return [];
    const { doc } = sceneToDoc(scene, ACS_1996, null, { fromFile: true });
    if (query) addQueryCounts(query, scene);
    return foundIn(doc, { kind: 'drawing' });
  }
  // (one saved with a password is a compound file, not a zip: said so, not counted as one with no structures)
  if (passwordKind(bytes) !== null) throw new Error(PASSWORD_NOTE);
  if (!zip(bytes)) return [];
  // (and an OpenDocument file saved with a password under an Office name, whatever reader its name picks: workspace.ts openBytes)
  if (odfWithPassword(bytes)) throw new Error(ODF_PASSWORD_NOTE);
  if (WORD_ZIPS.includes(ext)) return foundInDocument(await read.document(bytes, name));
  if (SHEET_ZIPS.includes(ext)) return foundInWorkbook(await read.sheet(bytes, name));
  if (SLIDE_ZIPS.includes(ext)) {
    const slides = await read.slides(bytes), budget = atomBudget();
    return slides.flatMap((c, i) => foundInContents(c, { kind: 'slide', slide: i, ...(c.first !== undefined ? { first: c.first } : {}) }, c.style, budget));
  }
  return [];
}
