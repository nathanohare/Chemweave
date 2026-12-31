// The Problems box in Presentation, Spreadsheet, Document and Design (the Canvas has its own, which
// lists the problems on the drawing and goes to each): the same structure checks, run on every
// structure in the file (each slide, each drawing in the document, each structure in a cell), and
// what they find listed with where it is. Grayed out when the file has no structures.

import { StructureChecks } from '../chem/warnings';
import type { Doc } from '../model';
import { shownProblems } from '../live/visible';
import type { Finding } from '../warnings/control';
import type { Found, OnKind } from '../warnings/drawing';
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

/** A drawing with structures, checked. */
export interface CheckedDrawing extends PlacedDrawing, WarnedDrawing {
  where: string;
}

export interface FileProblems {
  /** How many of the drawings have structures (atoms) in them. */
  structures: number;
  problems: PlacedProblem[];
  /** The drawings with structures. */
  drawings: CheckedDrawing[];
}

/** Each drawing's checks, kept while the drawing is (a slide's, so a second look only redoes what changed). */
const kept = new WeakMap<Doc, StructureChecks>();

/** The warnings of a drawing's atoms, bonds and brackets one by one, without those on what is hidden in the Selection Pane or drawn by a hidden figure: it can't be seen. */
export const structureFound = (doc: Doc, list: readonly { kind: OnKind; id: number; found: Finding[] }[]): Found[] =>
  shownProblems(doc, [...list]).flatMap(({ kind, id, found }) => found.map((f) => ({ kind, id, f })));

/** Run the structure checks on each drawing; the same problem in one place is one row, with a count. `off`: the types of warnings turned off in the file. */
export function checkDrawings(list: readonly PlacedDrawing[], off?: readonly string[]): FileProblems {
  const problems: PlacedProblem[] = [];
  const drawings: CheckedDrawing[] = [];
  for (const at of list) {
    const { where, doc } = at;
    if (!doc.atoms.size) continue;
    let checks = kept.get(doc);
    if (!checks) kept.set(doc, (checks = new StructureChecks(doc)));
    const its = checks;
    its.fileOff = () => off;
    its.update();
    const d: CheckedDrawing = {
      ...at,
      list: (place) => structureFound(doc, its.list(place)),
      ignored: () => structureFound(doc, its.ignored()),
      on: (kind, id) => (kind === 'caption' ? [] : its.foundOn(kind, id)),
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
  return { structures: drawings.length, problems, drawings };
}

/** How many problems there are in all (each time one comes up counts). */
export const problemCount = (p: FileProblems): number => p.problems.reduce((n, x) => n + x.count, 0);
