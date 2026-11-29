// AutoFit to Contents in the compiled SI (document/fit-columns.ts): each cell measured as the
// document lays it out, its text on one line and its widest unbreakable piece (a word, or a
// hyphenated name up to a hyphen, as lines break in a document).
import { describe, it, expect } from 'vitest';
import { OBJECT_CHAR, fieldTexts, newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { cellWidthRanges } from '../src/document/fit-columns';
import { documentMeasure } from '../src/text/font-measure';
import { fitColumnWidths } from '../src/si/table-format';
import type { TableCell, TableData } from '../src/model';

const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const cell = (text: string): TableCell => ({ runs: [{ text, font: 'Times New Roman', size: 10 }] });
const table = (rows: string[][]): TableData => ({ cols: rows[0].map(() => 100), rows: rows.map((r) => r.map(cell)), head: 1, lines: 'acs' });

describe('a cell’s widths', () => {
  const lay = layouter();
  const doc = newDocument();
  const tb = table([['Entry', 'Catalyst'], ['1', 'p-toluenesulfonic acid monohydrate']]);
  const ranges = cellWidthRanges(lay, doc, tb);
  it('is its text on one line at the most, and its widest piece at the least', () => {
    const name = ranges[1][1]!;
    expect(name.max).toBeCloseTo(lay.naturalCellWidth(doc, tb, 1, 1), 6);
    expect(name.min).toBeLessThan(name.max);
    expect(name.min).toBeGreaterThan(0);
  });
  it('breaks after a hyphen as a document’s lines do: the widest piece is "monohydrate", not "p-toluenesulfonic"', () => {
    const one = cellWidthRanges(lay, doc, table([['p-toluenesulfonic monohydrate']]))[0][0]!;
    const word = cellWidthRanges(lay, doc, table([['monohydrate']]))[0][0]!;
    const tolu = cellWidthRanges(lay, doc, table([['toluenesulfonic']]))[0][0]!;
    expect(one.min).toBeCloseTo(Math.max(word.max, tolu.max), 6);
  });
  it('fits the short columns to their text and gives the long name the rest', () => {
    const cols = fitColumnWidths(ranges, 2, 468);
    expect(cols[0]).toBeCloseTo(Math.max(ranges[0][0]!.max, ranges[1][0]!.max), 1);
    expect(cols[1]).toBeCloseTo(Math.max(ranges[0][1]!.max, ranges[1][1]!.max), 1);
  });
  it('says a cell spans two columns, and leaves out the cell it covers', () => {
    const t = table([['A', 'B'], ['joined', '']]);
    t.rows[1][0] = { ...t.rows[1][0], span: 2 };
    expect(cellWidthRanges(lay, doc, t)[1][0]?.span).toBe(2);
  });
  it('counts a citation in a cell as the text it shows, not as nothing', () => {
    const d: DocText = { ...newDocument(), references: [{ id: 'r1', type: 'article', authors: ['Doe, J.'], title: 'Placeholder', journal: 'J. Example', year: '2000', volume: '1', issue: '', pages: '1', doi: '', url: '', publisher: '', note: '' }] } as DocText;
    d.objects[7] = { kind: 'cite', refs: ['r1'] };
    d.runs = [{ text: OBJECT_CHAR, obj: 7 }];
    const shown = fieldTexts(d).get(7) ?? '';
    expect(shown).not.toBe('');
    const withCite = table([['x']]);
    withCite.rows[0][0] = { runs: [{ text: 'see', font: 'Times New Roman', size: 10 }, { text: OBJECT_CHAR, obj: 7, font: 'Times New Roman', size: 10 }] };
    const plain = cellWidthRanges(layouter(), d, table([['see']]))[0][0]!;
    expect(cellWidthRanges(layouter(), d, withCite)[0][0]!.max).toBeGreaterThan(plain.max + 1);
  });
  it('takes a cell measured before from the cache', () => {
    const cache = new Map();
    const t = table([['Entry', 'Catalyst']]);
    const first = cellWidthRanges(layouter(), doc, t, cache);
    expect(cache.size).toBe(2);
    expect(cellWidthRanges(layouter(), doc, t, cache)).toEqual(first);
  });
});
