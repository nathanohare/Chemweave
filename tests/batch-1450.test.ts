// @vitest-environment jsdom
//
// Small faults of the spreadsheet screens, the Knowledge Base's table reader, charts, EMF pictures
// and drawings, each with a test of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, keyOf } from '../src/sheet/refs';
import { makeSparklines, MAX_SPARKLINES } from '../src/sheet/sparklines';
import { newTable } from '../src/sheet/table-styles';
import { textToColumnsOverwrites } from '../src/sheet/data-tools';
import { hammettSigma } from '../src/sheet/fn-chem';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { HAMMETT } from '../src/kb/hammett';
import { cellNumbers, parseUserTable } from '../src/kb/tables';
import { cxLeftOutNote } from '../src/chem/reaction-io';
import { pastedMolfileQueries } from '../src/si/live-si';
import { layoutText, pieceX, NO_KERN } from '../src/text/layout';
import { itemsToEmf, withDrawing, drawingInEmf } from '../src/render/emf';
import { VecPath, VectorContext, itemBounds } from '../src/render/vector';
import { recordPicture } from '../src/render/picture';
import { drawChart } from '../src/render/chart-draw';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import type { SheetView } from '../src/ui/sheet-view';
import { Doc } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });

beforeEach(() => stubBrowser());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('text of an SD file where one structure goes', () => {
  // methanol's connectivity (PubChem CID 887) with synthetic coordinates
  const methanol = ['', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.2990    0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0', 'M  END'].join('\n');

  it('says that only the first structure was used', () => {
    const note = 'Only the first of 3 structures was used.';
    const text = `${methanol}\n$$$$\n`.repeat(3);
    expect(cxLeftOutNote(text)).toBe(note);
    expect(cxLeftOutNote(text.replaceAll('\n', '\r\n'))).toBe(note);
    expect(pastedMolfileQueries(text)).toEqual({ refused: null, notes: [note] });
  });

  it('says nothing for one structure', () => {
    for (const text of [methanol, `${methanol}\n$$$$\n`, `${methanol}\n$$$$\n\n`, `${methanol}\n$$$$\n\x1a`]) {
      expect(cxLeftOutNote(text)).toBe('');
      expect(pastedMolfileQueries(text)).toEqual({ refused: null, notes: [] });
    }
  });
});

describe('tables added to the Knowledge Base', () => {
  it('reads a number with a space before its signed power', () => {
    expect(cellNumbers('9.8 E-11, -2e+3')).toEqual([9.8e-11, -2000]);
    expect(cellNumbers('9.8 E−11')).toEqual([9.8e-11]);
    // (with no sign, an E after a space is a word of its own)
    expect(cellNumbers('5 E2')).toEqual([5, 2]);
  });

  it('keeps a tab-separated cell with line breaks in it whole', () => {
    const rows = (text: string) => parseUserTable(text, 'Example', 'example')!.rows;
    for (const sep of ['\t', ',']) {
      expect(rows(`Name${sep}Note\r\nExample${sep}"One\r\n""Two"""\r\nOther${sep}Three`))
        .toEqual([{ name: 'Example', note: 'One\n"Two"' }, { name: 'Other', note: 'Three' }]);
      // (the first heading too: the text is tab-separated or comma-separated by what comes after it)
      expect(rows(`"Name\n(short)"${sep}Note\nOne${sep}Two`).map((r) => Object.values(r))).toEqual([['One', 'Two']]);
    }
  });

  it('keeps quotes that are characters of a tab-separated cell', () => {
    const rows = (text: string) => parseUserTable(text, 'Example', 'example')!.rows;
    expect(rows('Name\tNote\n"One"\ttwo\n"Three\tfour\nfive"\tsix'))
      .toEqual([{ name: '"One"', note: 'two' }, { name: '"Three', note: 'four' }, { name: 'five"', note: 'six' }]);
  });
});

describe('sparklines and outlines over whole columns', () => {
  it('gives whole columns or rows of data one sparkline for each in use', () => {
    // (counted first: a million of them printed in a failure would take all the memory)
    const count = (g: ReturnType<typeof makeSparklines>) => (typeof g === 'string' ? g : g.items.length);
    const down = makeSparklines('line', R(0, 2, MAX_ROWS - 1, 5), R(0, 6, MAX_ROWS - 1, 6), undefined, { row: 2, col: 5 });
    expect(count(down)).toBe(3);
    expect(down).toMatchObject({ items: [{ row: 0, col: 6, data: 'C1:F1' }, { row: 1, col: 6, data: 'C2:F2' }, { row: 2, col: 6, data: 'C3:F3' }] });
    const across = makeSparklines('line', R(0, 0, 3, MAX_COLS - 1), R(4, 0, 4, MAX_COLS - 1), undefined, { row: 3, col: 1 });
    expect(count(across)).toBe(2);
    expect(across).toMatchObject({ items: [{ row: 4, col: 0, data: 'A1:A4' }, { row: 4, col: 1, data: 'B1:B4' }] });
    // (more than a sheet can draw, with every row in use: refused)
    expect(count(makeSparklines('line', R(0, 0, MAX_ROWS - 1, 0), R(0, 1, MAX_ROWS - 1, 1), undefined, { row: MAX_ROWS - 1, col: 0 }))).toContain(MAX_SPARKLINES.toLocaleString('en-US'));
  });

  it('Group over the whole sheet stops at the last row in use', () => {
    const { mode, wb, flashes, priv } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 4; r++) s.setInput(r, 0, String(r)); });
    mode.view.selectAreas([R(0, 0, MAX_ROWS - 1, MAX_COLS - 1)]);
    priv.outline.group();
    expect(s.rowLevels.size).toBe(4);
    expect([...s.rowLevels.keys()]).toEqual([0, 1, 2, 3]);
    expect(flashes).toEqual([]);
    wb.undo();
    expect(s.rowLevels.size).toBe(0);
    // a big block that isn't the whole sheet: the first ten thousand past the cells in use, and it says so
    mode.view.selectAreas([R(0, 0, 499_999, MAX_COLS - 1)]);
    priv.outline.group();
    expect(s.rowLevels.size).toBe(10_000);
    expect(flashes.at(-1)).toContain('Only the first 10,000 rows');
  });
});

describe('a calculated cell in the way', () => {
  it('Text to Columns counts property column and spilled values it would replace', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'one,two');
      s.setInput(1, 0, 'three,four');
      s.setColDef(1, { firstRow: 0, formula: '=1' });
      s.setInput(0, 3, '=SEQUENCE(2)');
    });
    const o = { mode: 'delimited' as const, delimiters: ',' };
    expect(textToColumnsOverwrites(s, R(0, 0, 1, 0), o)).toBe(2);
    expect(s.spillOwner.has(keyOf(1, 3))).toBe(true);
    expect(textToColumnsOverwrites(s, R(1, 0), o, { row: 1, col: 3 })).toBe(1);
    expect(textToColumnsOverwrites(s, R(1, 0), o, { row: 1, col: 6 })).toBe(0);
  });

  /** A table B1:C3 on a sheet with whatever `more` puts in, and Total Row turned on. */
  const totals = (more: (wb: Workbook) => void) => {
    const wb = new Workbook(), s = wb.sheet, flashes: string[] = [];
    const view = { wb, sheet: s, draw() {}, focus() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as unknown as SheetView, edit: (l, fn) => wb.edit(l, () => fn(s)), flash: (m) => { flashes.push(m); } });
    wb.edit('t', () => { [['Name', 'Amount'], ['a', '1'], ['b', '2']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c + 1, v))); });
    wb.edit('table', () => s.setTables([newTable(R(0, 1, 2, 2), [])]));
    wb.edit('more', () => more(wb));
    fmt.toggleTotals(s.tables[0]);
    return { wb, s, flashes };
  };

  it('Total Row does not write over an array spilled under the table', () => {
    // (begun in the column before the table's: only its results are under the table)
    const { s, flashes } = totals((wb) => wb.sheet.setInput(3, 0, '=SEQUENCE(1,3)'));
    expect(flashes.at(-1)).toContain('totals row has no room');
    expect([s.value(3, 0), s.value(3, 1), s.value(3, 2)]).toEqual([1, 2, 3]);
    expect(s.tables[0].totals).toBeFalsy();
  });

  it('Total Row moves an array that begins under the table down whole', () => {
    const { wb, s, flashes } = totals((w) => w.sheet.setInput(3, 1, '=SEQUENCE(1,2)'));
    expect(s.cell(3, 1)?.input).toBe('Total');
    expect([s.value(4, 1), s.value(4, 2)]).toEqual([1, 2]);
    expect(flashes).toEqual([]);
    wb.undo();
    expect([s.value(3, 1), s.value(3, 2)]).toEqual([1, 2]);
  });

  it('Total Row still goes under a table whose own column is a property column', () => {
    const { wb, s, flashes } = totals((w) => w.sheet.setColDef(2, { firstRow: 1, formula: '=1' }));
    expect(s.tables[0].range.r2).toBe(3);
    expect(flashes).toEqual([]);
    wb.undo();
    expect(s.tables[0].range.r2).toBe(2);
  });
});

it('SIGMA takes every group by its name in the Hammett table', () => {
  // Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, DOI 10.1021/cr00002a004, Table I, entries 288, 468, 466 and 103.
  expect(hammettSigma('i-C3H7', 'meta')).toBe(-0.04);
  expect(hammettSigma('CH=CHC6H5')).toBe(-0.07);
  expect(hammettSigma('C≡CC6H5')).toBe(0.16);
  expect(hammettSigma('CHF2')).toBe(0.32);
  expect(HAMMETT.filter((h) => hammettSigma(h.group) === null && h.sp !== null).map((h) => h.group)).toEqual([]);
  // (and with that group's own values: S-OMe, entry 145, is not the sulfoxide SOMe, entry 144)
  expect(HAMMETT.filter((h) => h.sp !== null && (hammettSigma(h.group) !== h.sp || hammettSigma(h.group, 'meta') !== h.sm)).map((h) => h.group)).toEqual([]);
  expect([hammettSigma('S-OMe', 'meta'), hammettSigma('S–OMe')]).toEqual([0.21, 0.17]);
  expect([hammettSigma('SOMe', 'meta'), hammettSigma('SOMe')]).toEqual([0.52, 0.49]);
  expect(hammettSigma('no such group')).toBeNull();
  expect(hammettSigma('constructor')).toBeNull();
});

it('Raise Charge Digits names unsure charges in reading order over several areas', () => {
  const { wb, mode, flashes } = rig();
  // charges written as IUPAC's Red Book 2005 has them (IR-4.4.2.2), before the digits are raised
  wb.build(() => { [[0, 0, 'I3-'], [0, 1, 'Fe3+'], [2, 0, 'N3-'], [2, 1, 'Ca2+']].forEach(([r, c, v]) => wb.sheet.setInput(r as number, c as number, v as string)); });
  mode.view.selectAreas([R(2, 0, 2, 1), R(0, 0, 0, 1)]);
  mode.run('cell-raise-charges');
  expect(flashes.at(-1)).toContain('I3-');
  const raised = () => [wb.sheet.cell(0, 1), wb.sheet.cell(2, 1)].map((c) => !!c?.runs?.some((r) => r.pos === 'sup'));
  expect(raised()).toEqual([true, true]);
  wb.undo();
  expect(raised()).toEqual([false, false]);
});

describe('text, charts, pictures and drawings', () => {
  it('puts the cursor where unkerned text is drawn', () => {
    const lay = layoutText({ runs: [{ text: 'AVA', noKern: true }], justify: 'left', boxes: true, wrap: 200 }, 10,
      (text, _size, _font, style) => text.length * (style.includes(NO_KERN) ? 10 : 8));
    const g = lay.lines[0].pieces[0];
    expect(g.w).toBe(30);
    expect(pieceX(lay, g, 2)).toBe(20);
  });

  it('leaves out the label of a horizontal bar with no place on a logarithmic axis', () => {
    const wb = new Workbook();
    wb.build(() => { [['Name', 'Value'], ['a', '-2'], ['b', '5']].forEach((r, i) => r.forEach((v, j) => wb.sheet.setInput(i, j, v))); });
    const c = chartFromRange(wb.sheet, R(0, 0, 2, 1), 'bar');
    c.x.log = true;
    c.series[0].labels = true;
    const v = new VectorContext();
    drawChart(v, c, chartData(wb, wb.sheet, c), 400, 300);
    const labels = v.items.flatMap((i) => (i.kind === 'text' ? [i] : []));
    expect(labels.every((i) => Number.isFinite(i.x) && Number.isFinite(i.y))).toBe(true);
    expect(labels.some((i) => i.text === '-2')).toBe(false);
    expect(labels.some((i) => i.text === '5')).toBe(true);
  });

  it('replaces the drawing kept in an EMF picture after a record of eight bytes', () => {
    const p = new VecPath(); p.moveTo(0, 0); p.lineTo(20, 20);
    const plain = itemsToEmf([{ kind: 'path', segs: p.segs, stroke: { color: '#000000', width: 1, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 20, y2: 20 });
    const old = withDrawing(plain, '<CDXML/>');
    const v = new DataView(old.buffer, old.byteOffset, old.byteLength), header = v.getUint32(4, true);
    // EMR_SAVEDC (33), which is only its type and size ([MS-EMF] 2.3.11), put in after the header
    const bytes = new Uint8Array(old.length + 8);
    bytes.set(old.subarray(0, header)); bytes.set(old.subarray(header), header + 8);
    const b = new DataView(bytes.buffer);
    b.setUint32(header, 33, true); b.setUint32(header + 4, 8, true);
    b.setUint32(48, bytes.length, true); b.setUint32(52, v.getUint32(52, true) + 1, true);
    const replaced = withDrawing(bytes, '<CDXML><page/></CDXML>');
    expect(drawingInEmf(replaced)).toBe('<CDXML><page/></CDXML>');
    expect(new DataView(replaced.buffer, replaced.byteOffset).getUint32(52, true)).toBe(b.getUint32(52, true));
  });

  it('draws a box shadow farther off than the box is wide only where the shadow is', () => {
    const shadow = (size: number, more = {}) => {
      const doc = new Doc();
      doc.edit('Box', () => doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, shadow: true, shadowSize: size, ...more }));
      return itemBounds(recordPicture(doc)!.items.filter((i) => i.kind === 'path' && i.fill === '#c0c0c0'));
    };
    expect(shadow(30)).toEqual({ x1: 30, y1: 30, x2: 40, y2: 40 });
    // (nearly as far, with round corners: nothing outside the moved box)
    const b = shadow(8, { rounded: true, radius: 4 })!;
    expect(Math.min(b.x1, b.y1)).toBeGreaterThanOrEqual(8 - 1e-6);
    expect(Math.max(b.x2, b.y2)).toBeLessThanOrEqual(18 + 1e-6);
  });

  it('draws the wedge of a bond in an aromatic ring shown with a circle', () => {
    // (made-up geometry: no chemistry is read from it)
    const doc = new Doc();
    doc.edit('Bond', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(40, 0);
      doc.addBond(a.id, b.id, 1.5, 'wedge', { circle: true });
    });
    expect(recordPicture(doc)!.items.some((i) => i.kind === 'path' && i.fill && i.segs.some((p) => p.k === 'L' && Math.abs(p.y) > 1))).toBe(true);
  });
});
