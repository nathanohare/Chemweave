// SI table widths (bug sweep, batch 4): AutoFit to Contents with typed widths filling the text,
// a merged cell's widest piece, the cell-width cache and a citation's place in a line.
import { describe, expect, it } from 'vitest';
import { OBJECT_CHAR, fieldTexts, newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { cellWidthRanges } from '../src/document/fit-columns';
import { documentMeasure } from '../src/text/font-measure';
import { fitColumnWidths, type CellWidthRange } from '../src/si/table-format';
import type { TableCell, TableData } from '../src/model';

const R = (min: number, max: number, span?: number): CellWidthRange => ({ min, max, ...(span ? { span } : {}) });

describe('AutoFit to Contents (fitColumnWidths)', () => {
  it('a column fitting its text keeps the narrowest width when the typed ones fill the text', () => {
    const cols = fitColumnWidths([[R(20, 30), R(20, 30)]], 2, 200, [200, null]);
    expect(cols[0]).toBe(200);
    expect(cols[1]).toBeGreaterThanOrEqual(18);
  });

  it('a merged cell wider than its columns takes room from the other columns that can wrap', () => {
    // a picture 150 pt wide across columns 0 and 1; column 2 is long text (30 to 400 pt) and all is 300 pt wide
    const ranges = [[R(20, 20), R(20, 20), R(30, 400)], [R(150, 150, 2), null, R(30, 400)]];
    const cols = fitColumnWidths(ranges, 3, 300);
    expect(cols[0] + cols[1]).toBeGreaterThanOrEqual(150 - 0.02);
    expect(cols[0] + cols[1] + cols[2]).toBeLessThanOrEqual(300 + 0.05);
    expect(cols[2]).toBeGreaterThanOrEqual(30);
  });
});

const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
const sizes = { w: 200, h: 100 };
const layouter = () => new DocLayouter({ measure, drawingSize: () => sizes });
const font = { font: 'Times New Roman', size: 10 };
const one = (cell: TableCell): TableData => ({ cols: [100], rows: [[cell]], head: 0, lines: 'acs' });

describe('a cell’s widths, measured', () => {
  it('a cached picture is measured again when it is another picture at the same object number', () => {
    const cache = new Map();
    const lay = layouter();
    const doc = newDocument();
    const cell: TableCell = { runs: [{ text: OBJECT_CHAR, obj: 3, ...font }] };
    doc.objects[3] = { kind: 'picture', src: 'data:image/png;base64,AA==', w: 40, h: 40 };
    const first = cellWidthRanges(lay, doc, one(cell), cache)[0][0]!;
    // the next compile: object 3 is another, wider picture
    const doc2 = newDocument();
    doc2.objects[3] = { kind: 'picture', src: 'data:image/png;base64,AB==', w: 120, h: 40 };
    const second = cellWidthRanges(layouter(), doc2, one(cell), cache)[0][0]!;
    expect(second.max).toBeGreaterThan(first.max + 50);
    expect(second.min).toBeGreaterThan(first.min + 50);
  });

  it('a cached drawing is measured again when it is laid out wider, without its contents making the key', () => {
    const cache = new Map<string, CellWidthRange>();
    const doc = newDocument();
    const cell: TableCell = { runs: [{ text: OBJECT_CHAR, obj: 3, ...font }] };
    // (contents that cannot be written out: a key made from them by JSON would throw)
    const contents = { get nodes(): never { throw new Error('contents were read for the key'); } } as never;
    doc.objects[3] = { kind: 'drawing', contents };
    const at = (w: number) => new DocLayouter({ measure, drawingSize: () => ({ w, h: 50 }) });
    const first = cellWidthRanges(at(60), doc, one(cell), cache)[0][0]!;
    const again = cellWidthRanges(at(60), doc, one(cell), cache)[0][0]!;
    expect(again).toBe(first);
    const wider = cellWidthRanges(at(160), doc, one(cell), cache)[0][0]!;
    expect(wider.max).toBeGreaterThan(first.max + 50);
  });

  it('a citation is text in the line: "word[cite]" is not broken in front of the citation', () => {
    const d: DocText = { ...newDocument(), references: [{ id: 'r1', type: 'article', authors: ['Doe, J.'], title: 'Placeholder', journal: 'J. Example', year: '2000', volume: '1', issue: '', pages: '1', doi: '', url: '', publisher: '', note: '' }] } as DocText;
    d.objects[7] = { kind: 'cite', refs: ['r1'] };
    d.runs = [{ text: OBJECT_CHAR, obj: 7 }];
    const shown = fieldTexts(d).get(7) ?? '';
    expect(shown).not.toBe('');
    const cell: TableCell = { runs: [{ text: 'word', ...font }, { text: OBJECT_CHAR, obj: 7, ...font }] };
    const got = cellWidthRanges(layouter(), d, one(cell))[0][0]!;
    const whole = got.max;
    // the narrowest it goes is the word and its citation together (one piece), not the longer of the two alone
    expect(got.min).toBeCloseTo(whole, 3);
  });
});

// ---------------------------------------------------------------- the Live Preview's column borders
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { compileSi } from '../src/si/compile-doc';
import { newTable, merge, pasteCells, rowsOf } from '../src/si/tables';
import { FORMAT_KEY, PT_PER_CM, borderDragRange, borderInsideSpan, columnWidthsCm, moveColumnBorder, setColumnWidthsCm, siTableData } from '../src/si/table-format';

describe('column borders in the Live Preview', () => {
  it('a border inside a cell merged two rows by two columns has no line in either row', () => {
    const t = newTable('t-1', 3, 3);
    merge(t, { r: 0, c: 0, rows: 2, cols: 2 });
    const td = siTableData(t, 468);
    expect(borderInsideSpan(td, 0, 1)).toBe(true);
    // (the second row has no cell of its own there: the cell above covers it)
    expect(borderInsideSpan(td, 1, 1)).toBe(true);
    expect(borderInsideSpan(td, 2, 1)).toBe(false);
    expect(borderInsideSpan(td, 1, 2)).toBe(false);
  });

  it('a border between two narrow columns has bounds that do not cross', () => {
    // columns of 20 and 25 pt: each cannot keep 18 pt, so the border stays where it is
    const xs = [0, 20, 45, 200];
    const { lo, hi } = borderDragRange(xs, 1, 100, 468);
    expect(lo).toBeLessThanOrEqual(120);
    expect(hi).toBeGreaterThanOrEqual(120);
    expect(lo).toBeLessThanOrEqual(hi);
    // (wide enough columns: free between their minimums)
    const wide = borderDragRange([0, 100, 200, 300], 1, 0, 468);
    expect(wide).toEqual({ lo: 18, hi: 182 });
  });

  it('a second border drag made before the Preview was drawn again keeps the first one’s widths', () => {
    const t: Json = newTable('t-1', 2, 3);
    setColumnWidthsCm(t, [4, 4, 4]);
    const shown = [4, 4, 4].map((w) => w * PT_PER_CM);
    // first drag: border 1 moves right by 1 cm
    moveColumnBorder(t, shown, 0, PT_PER_CM, 468);
    expect(columnWidthsCm(t, 3)).toEqual([5, 3, 4]);
    // second drag, from the same (old) Preview: border 2 moves right by 0.5 cm
    moveColumnBorder(t, shown, 1, 0.5 * PT_PER_CM, 468);
    expect(columnWidthsCm(t, 3)).toEqual([5, 3.5, 3.5]);
  });

  it('a border dragged on a table AutoFit to Window with typed widths moves from the widths shown, not the typed ones', () => {
    const t: Json = newTable('t-1', 2, 3);
    setColumnWidthsCm(t, [2, 2, 2]);
    t[FORMAT_KEY] = { fit: 'window' };
    // drawn the text's width (468 pt), each column a third
    const shown = [156, 156, 156];
    moveColumnBorder(t, shown, 0, 20, 468);
    expect(columnWidthsCm(t, 3).map((w) => Math.round((w ?? 0) * PT_PER_CM))).toEqual([176, 136, 156]);
  });

  it('a border dragged on a table shrunk to the text with fit_width moves from the shrunk widths', () => {
    const t: Json = newTable('t-1', 2, 2);
    setColumnWidthsCm(t, [10, 10]);
    t.fit_width = true;
    const shown = [234, 234];
    moveColumnBorder(t, shown, 0, -34, 468);
    expect(columnWidthsCm(t, 2).map((w) => Math.round((w ?? 0) * PT_PER_CM))).toEqual([200, 268]);
  });

  it('a border dragged past a neighbor is held to the narrowest column, not dropped', () => {
    const t: Json = newTable('t-1', 2, 2);
    setColumnWidthsCm(t, [4, 4]);
    const shown = [4, 4].map((w) => w * PT_PER_CM);
    moveColumnBorder(t, shown, 0, 1000, 468);
    const w = columnWidthsCm(t, 2).map((x) => (x ?? 0) * PT_PER_CM);
    expect(w[1]).toBeCloseTo(18, 0);
    expect(w[0] + w[1]).toBeCloseTo(8 * PT_PER_CM, 0);
    moveColumnBorder(t, w, 0, -1000, 468);
    expect(columnWidthsCm(t, 2).map((x) => (x ?? 0) * PT_PER_CM)[0]).toBeCloseTo(18, 0);
  });

  it('typed columns that leave less than the narrowest columns need still leave them that', () => {
    const r = { min: 10, max: 200 };
    const cols = fitColumnWidths([[r, r, r]], 3, 468, [450, null, null]);
    expect(cols[1]).toBeGreaterThanOrEqual(18);
    expect(cols[2]).toBeGreaterThanOrEqual(18);
  });

  it('a paste over cells keeps what they held besides text and reads string cells, over a large table without going over every row for each cell', () => {
    const t: Json = newTable('t-1', 2, 2);
    const rows = rowsOf(t);
    rows[0][0] = 'old';
    rows[0][1] = { text: 'x', picture: 'p.png' };
    const n = 300;
    pasteCells(t, 0, 0, Array.from({ length: n }, () => [{ text: 'a' }, { text: 'b' }]));
    const now = rowsOf(t);
    expect(now.length).toBe(n);
    expect(now[0][0]).toEqual({ text: 'a' });
    expect(now[0][1]).toEqual({ text: 'b', picture: 'p.png' });
  });
});

function example(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('Example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}

describe('General Information tables', () => {
  it('are not offered as tables whose column borders can be dragged in the Preview', async () => {
    const f = example();
    const table = JSON.parse(new TextDecoder().decode(f.files.get('sections/s-c1aa3466_reaction-optimizatio/tables/t-1ece4eb2.json')!)) as Json;
    f.files.set('front/tables/t-front.json', new TextEncoder().encode(JSON.stringify(table)));
    const general = new TextDecoder().decode(f.files.get('front/general_information.txt')!);
    f.files.set('front/general_information.txt', new TextEncoder().encode(`${general}\n!table{t-front} Table for the General Information.\n`));
    const got = await compileSi(await SiProject.open(f), { contentsOf: () => null, sizeOf: () => null, facts: async (mols) => mols.map(() => null) });
    expect(Object.values(got.doc.objects).filter((o) => o.kind === 'table').length).toBe(2);
    expect(got.tables.map((x) => x.folder)).not.toContain('front');
    expect(got.tables.map((x) => x.id)).toContain('t-1ece4eb2');
  });
});
