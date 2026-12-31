// The Problems box in Presentation, Spreadsheet, Document and Design (the Canvas has its own, which
// lists the problems on the drawing and goes to each): the same structure checks, run on every
// structure in the file (each slide, each drawing in the document, each structure in a cell), and
// what they find listed with where it is. Grayed out when the file has no structures.

import { StructureChecks } from '../chem/warnings';
import type { Doc } from '../model';
import { shownProblems } from '../live/visible';
import type { Measure } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import { textFindings } from '../chem/text-warnings';
import { typeShown, type Finding, type WarningPlace } from '../warnings/control';
import { hasText } from '../warnings/text';
import { captionIgnores, type Found, type OnKind } from '../warnings/drawing';
import type { WarnedDrawing } from './structure-warnings';

/** One of the file's drawings, and where it is ("Slide 3", "Sheet1!B4", "Drawing 2"). */
export interface PlacedDrawing {
  where: string;
  doc: Doc;
  /** A document's drawing: its id among the document's objects. */
  id?: number;
  /** A deck's slide, from 0. */
  slide?: number;
  /** A workbook's cell. */
  cell?: { sheet: number; row: number; col: number };
}

/** A problem found, with where it is and how many times it comes up there. */
export interface PlacedProblem {
  where: string;
  text: string;
  count: number;
}

/** A drawing, checked. */
export interface CheckedDrawing extends PlacedDrawing, WarnedDrawing {
  where: string;
}

export interface FileProblems {
  /** How many of the drawings have structures (atoms) in them. */
  structures: number;
  problems: PlacedProblem[];
  /** The drawings with structures, or with text. */
  drawings: CheckedDrawing[];
  /** There is text to check for spelling, grammar and chemical formatting (which the problems leave out: warnings/text.ts). */
  text: boolean;
  /** There is something to check, whatever is on or off. */
  any?: boolean;
}

/** Each drawing's checks, kept while the drawing is (a slide's, so a second look only redoes what changed). */
const kept = new WeakMap<Doc, StructureChecks>();

/** The warnings of a drawing's atoms, bonds and brackets one by one, without those on what is hidden in the Selection Pane or drawn by a hidden figure: it can't be seen. */
export const structureFound = (doc: Doc, list: readonly { kind: OnKind; id: number; found: Finding[] }[]): Found[] =>
  shownProblems(doc, [...list]).flatMap(({ kind, id, found }) => found.map((f) => ({ kind, id, f })));

/** Where a text box's warning shows: in a list or a review, or among the ignored ones; `any`: everything found. */
export type TextPlace = WarningPlace | 'ignored' | 'any';
/** Of the warnings found in a drawing's text boxes, those for one place. None on what is hidden: the person can't see it, so it isn't counted or gone to. */
export const captionsShown = (doc: Doc, found: readonly Found[], place: TextPlace, off: readonly string[] | undefined): Found[] =>
  shownProblems(doc, found.filter(({ id, f }) => place === 'any' || (place === 'ignored' ? captionIgnores(doc, doc.captions.get(id)!, f) : typeShown(f.type, place, off) && !captionIgnores(doc, doc.captions.get(id)!, f))));

/**
 * Run the checks on each drawing; the same problem in one place is one row, with a count. `off`: the types of warnings
 * turned off in the file. `measure`: how a drawing's text is measured. `labels`: the labels that clash, where they are known.
 */
export function checkDrawings(list: readonly PlacedDrawing[], off?: readonly string[], o: { measure?(doc: Doc): Measure; labels?(doc: Doc, place: TextPlace): Found[] } = {}): FileProblems {
  const problems: PlacedProblem[] = [];
  const drawings: CheckedDrawing[] = [];
  let structures = 0, text = false;
  for (const at of list) {
    const { where, doc } = at;
    let m: Measure | undefined;
    const texts = (place: TextPlace) => [...(o.labels?.(doc, place) ?? []), ...captionsShown(doc, textFindings(doc, () => (m ??= (o.measure ?? plainMeasure)(doc))), place, off)];
    if (doc.atoms.size) structures++;
    const words = hasText(doc);
    text ||= words;
    if (!doc.atoms.size && !words && !texts('any').length) continue;
    let checks = kept.get(doc);
    if (!checks) kept.set(doc, (checks = new StructureChecks(doc)));
    const its = checks;
    its.fileOff = () => off;
    its.update();
    const d: CheckedDrawing = {
      ...at,
      list: (place) => [...structureFound(doc, its.list(place)), ...texts(place)],
      ignored: () => [...structureFound(doc, its.ignored()), ...texts('ignored')],
      on: (kind, id) => (kind === 'caption' ? texts('any').filter((x) => x.id === id).map((x) => x.f) : its.foundOn(kind, id)),
    };
    drawings.push(d);
    const rows = new Map<string, PlacedProblem>();
    for (const { f } of d.list('list')) {
      const row = rows.get(f.text);
      if (row) row.count++;
      else rows.set(f.text, { where, text: f.text, count: 1 });
    }
    problems.push(...rows.values());
  }
  return { structures, problems, drawings, text };
}

/** How many problems there are in all (each time one comes up counts). */
export const problemCount = (p: FileProblems): number => p.problems.reduce((n, x) => n + x.count, 0);
