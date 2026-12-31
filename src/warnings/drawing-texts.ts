// The texts of a drawing that are checked for spelling, grammar and chemical formatting, and which of the ignored
// slips are about them. (Apart from warnings/text.ts, so that writing a file doesn't need the checkers.)

import type { Doc, TextRun } from '../model';

/** Where a text of a drawing is: a text box, a shape's text, a cell of a table, or the table's title or footnotes. */
export interface TextOn { kind: 'caption' | 'shape'; id: number; cell?: { r: number; c: number }; table?: 'title' | 'notes' }

/** The texts a person wrote in a drawing: not a structure's own ID label or the masses worked out for it. */
export function* drawingTexts(doc: Doc): Generator<{ on: TextOn; runs: TextRun[] }> {
  for (const c of doc.captions.values()) if (c.attach?.role !== 'label' && c.attach?.role !== 'descriptors') yield { on: { kind: 'caption', id: c.id }, runs: c.runs };
  for (const s of doc.shapes.values()) {
    if (s.text?.runs.length) yield { on: { kind: 'shape', id: s.id }, runs: s.text.runs };
    if (s.table) for (const [r, row] of s.table.rows.entries()) for (const [c, cell] of row.entries()) if (cell.runs.length) yield { on: { kind: 'shape', id: s.id, cell: { r, c } }, runs: cell.runs };
    for (const table of ['title', 'notes'] as const) if (s.table?.[table]?.length) yield { on: { kind: 'shape', id: s.id, table }, runs: s.table[table]! };
  }
}

/**
 * Of a file's ignored slips (control.ts, slipKey: a type and the words), those whose words are in this drawing. What is
 * written of a drawing has only these: a copy of one structure must not carry words from the rest of it, from
 * something hidden, or from text deleted since.
 */
export function slipsIn(doc: Doc, slips: readonly string[] | undefined): string[] | undefined {
  if (!slips?.length) return undefined;
  const said = [...drawingTexts(doc)].map(({ runs }) => runs.map((r) => r.text).join('').replace(/\s+/g, ' '));
  const here = slips.filter((x) => { const words = x.slice(x.indexOf('|') + 1); return said.some((t) => t.includes(words)); });
  return here.length ? here : undefined;
}
