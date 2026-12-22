// @vitest-environment jsdom
//
// The spreadsheet's own workings: Cut and Paste taking with it everything Excel moves (merged
// cells, conditional formatting, data validation) and nothing it shouldn't change, formulas written
// once for many cells kept right when some of those cells move or go, formatting where formatted
// rows and columns cross, and what a formatted but empty sheet prints. Expected values are Excel's
// documented behavior, or arithmetic shown beside them.

import { describe, it, expect } from 'vitest';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, type Sheet, type CellStyle } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, parseRange, rangeName, type Range } from '../src/sheet/refs';
import { newCondFormat, type CondFormat } from '../src/sheet/conditional';
import { newValidation } from '../src/sheet/validation';
import { newTable } from '../src/sheet/table-styles';
import { pasteSpecial } from '../src/sheet/data-tools';
import { printedCells, sheetPages, sheetSizes } from '../src/sheet/print-range';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetValidation } from '../src/ui/sheet-validation-ui';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const reopen = async (wb: Workbook) => (await readXlsx(await writeXlsx(wb, pictures))).book;

const R = (t: string): Range => parseRange(t)!;
const at = (t: string) => ({ row: R(t).r1, col: R(t).c1 });
const col = (c: number, c2 = c): Range => ({ r1: 0, c1: c, r2: MAX_ROWS - 1, c2 });
const row = (r: number, r2 = r): Range => ({ r1: r, c1: 0, r2, c2: MAX_COLS - 1 });
const ALL: Range = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 };
const YELLOW = '#ffff00';

function sheetOf(cells: Record<string, string> = {}): { wb: Workbook; s: Sheet } {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Type', () => { for (const [k, v] of Object.entries(cells)) s.setInput(at(k).row, at(k).col, v); });
  return { wb, s };
}
const input = (s: Sheet, t: string) => s.cell(at(t).row, at(t).col)?.input;
const value = (s: Sheet, t: string) => s.value(at(t).row, at(t).col);
const style = (s: Sheet, t: string): CellStyle | undefined => s.styleAt(at(t).row, at(t).col);
const where = (list: { ranges: Range[] }[]) => list.map((x) => x.ranges.map(rangeName).sort().join(','));
const RED = { fill: '#ff0000' };
const formulaRule = (ranges: string, formula: string): CondFormat => newCondFormat(ranges.split(',').map(R), { kind: 'formula', formula, look: RED });
const marked = (s: Sheet, ...cells: string[]) => cells.filter((t) => s.condLook(at(t).row, at(t).col)?.fill === RED.fill);
/** Everything undo must put back, as text. */
const state = (s: Sheet) => JSON.stringify([[...s.cells].sort((a, b) => a[0] - b[0]), s.merges, s.condFormats, s.validations, s.tables, s.frozen, [...s.colDefs], [...s.colStyles], [...s.rowStyles], s.rangeStyles]);
/** An edit, checked to undo exactly in one step (and redone). */
function undoable(wb: Workbook, sheets: Sheet[], fn: () => void): void {
  const before = sheets.map(state);
  wb.edit('Edit', fn);
  const after = sheets.map(state);
  wb.undo();
  expect(sheets.map(state)).toEqual(before);
  wb.redo();
  expect(sheets.map(state)).toEqual(after);
}

describe('cells moved with a unit in their format', () => {
  it('keep the number they hold, whatever the format says', () => {
    for (const numFmt of ['0.00', '0.00" g"']) {
      const { wb, s } = sheetOf({ A1: '5 mg', B1: '=A1*2' });
      wb.edit('Format', () => s.patchStyle(R('A1'), { numFmt }));
      const was = input(s, 'A1');
      undoable(wb, [s], () => s.move(R('A1'), at('A3')));
      expect(input(s, 'A3')).toBe(was);
      expect(value(s, 'A3')).toBe(5);
      expect(value(s, 'B1')).toBe(10);
    }
  });

  it('keep it on another sheet, and when merging moves the value', () => {
    const { wb, s } = sheetOf({ A1: '5 mg', C2: '5 mg' });
    const t = wb.addSheet('Other');
    wb.edit('Format', () => { s.patchStyle(R('A1'), { numFmt: '0.00' }); s.patchStyle(R('C2'), { numFmt: '0.00" g"' }); });
    wb.edit('Move', () => s.moveTo(R('A1'), t, at('B2')));
    expect(value(t, 'B2')).toBe(5);
    wb.edit('Merge', () => s.merge(R('B2:C2')));
    expect(value(s, 'B2')).toBe(5);
  });
});

describe('typing under an array spilled past the stored columns', () => {
  it('works out the formulas that read there', () => {
    const { wb, s } = sheetOf({ A1: '=SEQUENCE(1,5)', A2: '=SUM(C3:E3)', A5: 'x' });
    wb.edit('Type', () => s.setInput(2, 2, '10'));
    expect(value(s, 'A2')).toBe(10);
    wb.edit('Type', () => s.setInput(2, 4, '4'));
    expect(value(s, 'A2')).toBe(14);
    wb.undo();
    expect(value(s, 'A2')).toBe(10);
  });

  it('tries values there too (Goal Seek, data tables)', () => {
    const { wb, s } = sheetOf({ A1: '=SEQUENCE(1,5)', A2: '=SUM(C3:E3)', A5: 'x' });
    const got = wb.whatIf([{ s, key: 2 * MAX_COLS + 3, value: 7 }], () => value(s, 'A2'));
    expect(got).toBe(7);
    expect(value(s, 'A2')).toBe(0);
  });
});

describe('taking a column\'s look off one cell', () => {
  it('leaves the cell without it, and is saved so', async () => {
    const { wb, s } = sheetOf();
    wb.edit('Bold', () => s.patchStyle(col(0), { bold: true }));
    wb.edit('Paste', () => { s.paste(at('A3'), { rows: 1, cols: 1, cells: [[{ input: 'word' }]], origin: null, foreign: true }); });
    expect(style(s, 'A3')?.bold).toBe(true);
    undoable(wb, [s], () => s.patchStyle(R('A3'), { bold: undefined }));
    expect(style(s, 'A3')?.bold).toBeFalsy();
    expect(style(s, 'A4')?.bold).toBe(true);
    const back = (await reopen(wb)).sheet;
    expect(style(back, 'A3')?.bold).toBeFalsy();
    expect(style(back, 'A4')?.bold).toBe(true);
  });

  it('works over a formatted row and a formatted block', () => {
    const { wb, s } = sheetOf();
    wb.edit('Look', () => { s.patchStyle(row(1), { fill: YELLOW }); s.patchStyle(R('A10:Z5000'), { italic: true }); });
    wb.edit('Paste', () => { for (const t of ['B2', 'B20']) s.paste(at(t), { rows: 1, cols: 1, cells: [[{ input: 'w' }]], origin: null, foreign: true }); });
    wb.edit('Off', () => { s.patchStyle(R('B2'), { fill: undefined }); s.patchStyle(R('B20'), { italic: undefined }); });
    expect(style(s, 'B2')?.fill).toBeUndefined();
    expect(style(s, 'B20')?.italic).toBeFalsy();
  });
});

describe('a change to whole rows where formatted columns cross them', () => {
  const setup = () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Look', () => s.patchStyle(col(2), { fill: YELLOW, numFmt: '0.00' }));
    return { wb, s };
  };

  it('borders keep the column\'s fill and number format', () => {
    const { wb, s } = setup();
    undoable(wb, [s], () => s.setBorders(row(4), 'all'));
    expect(style(s, 'C5')).toMatchObject({ fill: YELLOW, numFmt: '0.00', borders: { top: { style: 'thin' }, left: { style: 'thin' } } });
    expect(style(s, 'D5')?.borders?.top).toBeTruthy();
    expect(style(s, 'D5')?.fill).toBeUndefined();
    expect(style(s, 'C6')?.borders).toBeUndefined();
  });

  it('outside borders over several rows go only on the block\'s edges', () => {
    const { wb, s } = setup();
    wb.edit('Borders', () => s.setBorders(row(4, 6), 'outside'));
    expect(style(s, 'C5')).toMatchObject({ fill: YELLOW, borders: { top: { style: 'thin' } } });
    expect(style(s, 'C5')?.borders?.bottom).toBeUndefined();
    expect(style(s, 'C6')).toMatchObject({ fill: YELLOW });
    expect(style(s, 'C6')?.borders).toBeUndefined();
    expect(style(s, 'C7')).toMatchObject({ fill: YELLOW, borders: { bottom: { style: 'thin' } } });
  });

  it('borders on a whole column keep a formatted row\'s look, below the cells in use too', () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Look', () => s.patchStyle(row(9), { fill: YELLOW }));
    wb.edit('Borders', () => s.setBorders(col(3), 'all'));
    expect(style(s, 'D10')).toMatchObject({ fill: YELLOW, borders: { left: { style: 'thin' } } });
  });

  it('Increase Indent keeps the column\'s look, one level only, over few columns and over all', () => {
    for (const whole of [false, true]) {
      const { wb, s } = setup();
      if (whole) wb.edit('Look', () => s.patchStyle(ALL, { size: 14 }));
      const view = { areas: () => [row(4)], sheet: s, wb };
      const look = new SheetLook({ view, edit: (label: string, fn: (x: Sheet) => void) => { wb.edit(label, () => fn(s)); } } as unknown as ConstructorParameters<typeof SheetLook>[0]);
      (look as unknown as { style(l: string, p: (st: CellStyle) => Partial<CellStyle>): void }).style('Increase Indent', (st) => ({ indent: (st.indent ?? 0) + 1 }));
      expect(style(s, 'C5')).toMatchObject({ fill: YELLOW, numFmt: '0.00', indent: 1 });
      expect(style(s, 'D5')?.indent).toBe(1);
      expect(style(s, 'C6')?.indent).toBeUndefined();
    }
  });
});

describe('cutting a cell a property column reads', () => {
  const setup = () => {
    const { wb, s } = sheetOf({ A1: 'n', B1: 'twice', A2: '1', A3: '2', A4: '3', A5: '4' });
    wb.edit('Column', () => s.setColDef(1, { formula: '=A2*2', firstRow: 1 }));
    return { wb, s };
  };

  it('changes only that row, first or not', () => {
    for (const [cut, r] of [['A2', 'B2'], ['A4', 'B4']] as const) {
      const { wb, s } = setup();
      undoable(wb, [s], () => s.move(R(cut), at('E10')));
      expect(s.colDefs.get(1)?.formula).toBe('=A2*2');
      expect(input(s, r)).toBe('=E10*2');
      // 1, 2, 3, 4 doubled, wherever the first or third now is
      expect(['B2', 'B3', 'B4', 'B5'].map((t) => value(s, t))).toEqual([2, 4, 6, 8]);
    }
  });

  it('moves the column\'s formula when every row\'s cell moved, or when it reads one fixed cell', () => {
    const { wb, s } = setup();
    wb.edit('Cut', () => s.move(R('A2:A5'), at('E2')));
    expect(s.colDefs.get(1)?.formula).toBe('=E2*2');
    expect(['B2', 'B5'].map((t) => value(s, t))).toEqual([2, 8]);
    wb.edit('Fixed', () => { s.setInput(0, 7, '10'); s.setColDef(1, { formula: '=E2*$H$1', firstRow: 1 }); });
    wb.edit('Cut', () => s.move(R('H1'), at('J9')));
    expect(s.colDefs.get(1)?.formula).toBe('=E2*$J$9');
    expect(value(s, 'B5')).toBe(40);
  });

  it('follows it onto another sheet', () => {
    const { wb, s } = setup();
    const t = wb.addSheet('Other');
    wb.edit('Cut', () => s.moveTo(R('A2'), t, at('C3')));
    expect(input(s, 'B2')).toBe('=Other!C3*2');
    expect(['B2', 'B3'].map((x) => value(s, x))).toEqual([2, 4]);
  });
});

describe('cutting a cell a rule\'s formula reads', () => {
  it('changes the conditional formatting of that row only', () => {
    const { wb, s } = sheetOf({ B2: '9', B3: '1', B4: '9', B5: '1' });
    wb.edit('Rule', () => s.setCondFormats([formulaRule('A2:A5', '=$B2>5')]));
    expect(marked(s, 'A2', 'A3', 'A4', 'A5')).toEqual(['A2', 'A4']);
    undoable(wb, [s], () => s.move(R('B2'), at('E10')));
    expect(marked(s, 'A2', 'A3', 'A4', 'A5')).toEqual(['A2', 'A4']);
    wb.edit('Type', () => { s.setInput(9, 4, '0'); s.setInput(2, 1, '9'); });
    expect(marked(s, 'A2', 'A3', 'A4', 'A5')).toEqual(['A3', 'A4']);
    // (each rule its own number)
    expect(new Set(s.condFormats.map((c) => c.id)).size).toBe(s.condFormats.length);
  });

  it('changes the validation of that row only, and a fixed list\'s for all', () => {
    const { wb, s } = sheetOf({ B2: '5', B3: '6', H1: 'a', H2: 'b' });
    wb.edit('Rule', () => s.setValidations([
      newValidation([R('A2:A5')], { kind: 'custom', value1: '=B2=5' }),
      newValidation([R('C2:C5')], { kind: 'list', value1: '=$H$1:$H$2' }),
    ]));
    wb.edit('Cut', () => { s.move(R('B2'), at('E10')); s.move(R('H1:H2'), at('J1')); });
    expect(s.validationAt(1, 0)?.value1).toBe('=E10=5');
    expect(s.validationAt(2, 0)).toMatchObject({ value1: '=B3=5' });
    expect(s.validationAt(2, 0)?.ranges).toEqual([R('A3:A5')]);
    expect(s.validations.filter((v) => v.kind === 'list').map((v) => [v.value1, where([v])[0]])).toEqual([['=$J$1:$J$2', 'C2:C5']]);
  });
});

describe('deleting the first row or column of a rule\'s cells', () => {
  it('conditional formatting still marks the rest, and is saved so', async () => {
    const { wb, s } = sheetOf({ B2: '9', B3: '1', B4: '9', B5: '1' });
    wb.edit('Rule', () => s.setCondFormats([formulaRule('A2:A5', '=$B2>5')]));
    undoable(wb, [s], () => s.deleteRows(1, 1));
    expect(s.condFormats).toMatchObject([{ ranges: [R('A2:A4')], rule: { formula: '=$B2>5' } }]);
    // (the rows held 9, 1, 9, 1: 1, 9, 1 are left)
    expect(marked(s, 'A2', 'A3', 'A4')).toEqual(['A3']);
    const back = (await reopen(wb)).sheet;
    expect(marked(back, 'A2', 'A3', 'A4')).toEqual(['A3']);
  });

  it('columns, several rows and a rule on two blocks too', () => {
    const { wb, s } = sheetOf();
    wb.edit('Rules', () => s.setCondFormats([formulaRule('B2:E2', '=B$1>5'), formulaRule('A10:A11,A20:A25', '=$C10>5')]));
    wb.edit('Column', () => s.deleteCols(1, 2));
    expect(s.condFormats[0]).toMatchObject({ ranges: [R('B2:C2')], rule: { formula: '=B$1>5' } });
    // (column C went, and with it what the second rule read: Excel's #REF!)
    expect(s.condFormats[1].rule).toMatchObject({ formula: expect.stringContaining('#REF!') });
    wb.undo();
    wb.edit('Rows', () => s.deleteRows(9, 4));
    expect(s.condFormats[1]).toMatchObject({ ranges: [R('A16:A21')], rule: { formula: '=$C16>5' } });
  });

  it('custom validation and limits', () => {
    const { wb, s } = sheetOf();
    wb.edit('Rules', () => s.setValidations([
      newValidation([R('A2:A100')], { kind: 'custom', value1: '=$B2>5' }),
      newValidation([R('C2:C100')], { kind: 'whole', op: 'between', value1: '=D2', value2: '=E2' }),
    ]));
    undoable(wb, [s], () => s.deleteRows(1, 1));
    expect(s.validations).toMatchObject([{ ranges: [R('A2:A99')], value1: '=$B2>5' }, { ranges: [R('C2:C99')], value1: '=D2', value2: '=E2' }]);
  });

  it('a rule reading the row above keeps reading it after that row is deleted, and one on another sheet follows its rows', () => {
    const { wb, s } = sheetOf();
    const t = wb.addSheet('Other');
    wb.edit('Rules', () => { s.setCondFormats([formulaRule('A3:A100', '=B3<>B2')]); t.setCondFormats([formulaRule('A5:A100', '=Sheet1!B5>5')]); });
    wb.edit('Delete', () => s.deleteRows(1, 1));
    // A3 is now A2 and reads B2 and B1; for A3 on (A4 on before) that is what each read
    expect(s.condFormats[0]).toMatchObject({ ranges: [R('A2:A99')], rule: { formula: '=B2<>B1' } });
    // every row read moved up one
    expect(t.condFormats[0]).toMatchObject({ ranges: [R('A5:A100')], rule: { formula: '=Sheet1!B4>5' } });
    wb.edit('Delete', () => s.deleteRows(3, 1));
    // the row the first cell read is gone; the others read what they did, a row further up
    expect(t.condFormats).toMatchObject([{ ranges: [R('A5')], rule: { formula: '=Sheet1!#REF!>5' } }, { ranges: [R('A6:A100')], rule: { formula: '=Sheet1!B4>5' } }]);
  });
});

describe('taking a rule off its first cells', () => {
  it('leaves the other cells\' formulas reading their own rows', () => {
    const { wb, s } = sheetOf({ B2: '9', B3: '1', B4: '9', B5: '1' });
    wb.edit('Rules', () => {
      s.setCondFormats([formulaRule('A2:A5', '=$B2>5')]);
      s.setValidations([newValidation([R('A2:A5')], { kind: 'custom', value1: '=$B2>5' })]);
    });
    const host = { view: { sel: { range: R('A2:A3') }, areas: () => [R('A2:A3')], sheet: s }, edit: (label: string, fn: (x: Sheet) => void) => { wb.edit(label, () => fn(s)); }, flash: () => {} };
    (new SheetFormatting(host as unknown as ConstructorParameters<typeof SheetFormatting>[0]) as unknown as { clear(w: string): void }).clear('selection');
    expect(s.condFormats).toMatchObject([{ ranges: [R('A4:A5')], rule: { formula: '=$B4>5' } }]);
    expect(marked(s, 'A2', 'A3', 'A4', 'A5')).toEqual(['A4']);
    (new SheetValidation(host as unknown as ConstructorParameters<typeof SheetValidation>[0]) as unknown as { apply(r: Range[], rule: null, l: string): void }).apply([R('A2:A3')], null, 'Clear');
    expect(s.validations).toMatchObject([{ ranges: [R('A4:A5')], value1: '=$B4>5' }]);
  });
});

describe('rules on cells cut, and on the cells they land on', () => {
  it('merged cells, conditional formatting and validation go with the block', () => {
    const { wb, s } = sheetOf({ A1: 'Title' });
    wb.edit('Set up', () => {
      s.setMerges([R('A1:D1'), R('F1:G1')]);
      s.setCondFormats([newCondFormat([R('A1:A10')], { kind: 'bar', color: '#638ec6' })]);
      s.setValidations([newValidation([R('A1:B1')], { kind: 'list', value1: 'x,y' })]);
    });
    undoable(wb, [s], () => s.move(R('A1:D1'), at('A15')));
    expect(s.merges.map(rangeName).sort()).toEqual(['A15:D15', 'F1:G1']);
    expect(where(s.condFormats)).toEqual(['A15,A2:A10']);
    expect(where(s.validations)).toEqual(['A15:B15']);
  });

  it('go to another sheet, taking the place of what was there', () => {
    const { wb, s } = sheetOf({ A1: '9', B1: '1' });
    const t = wb.addSheet('Other');
    wb.edit('Set up', () => {
      s.setMerges([R('A2:B2')]);
      s.setCondFormats([formulaRule('A1:B1', '=A1>$H$1')]);
      t.setMerges([R('C4:D4')]);
      t.setValidations([newValidation([R('C1:C9')], { kind: 'custom', value1: '=B1=1' })]);
    });
    undoable(wb, [s, t], () => s.moveTo(R('A1:B2'), t, at('C3')));
    expect([s.merges, s.condFormats]).toEqual([[], []]);
    expect(t.merges).toEqual([R('C4:D4')]);
    // (what it read outside the block it still reads there)
    expect(t.condFormats).toMatchObject([{ ranges: [R('C3:D3')], rule: { formula: '=Other!C3>Sheet1!$H$1' } }]);
    expect(marked(t, 'C3', 'D3')).toEqual(['C3', 'D3']);
    expect(where(t.validations)).toEqual(['C1:C2,C5:C9']);
    expect(t.validationAt(0, 2)?.value1).toBe('=B1=1');
  });

  it('a rule stays one rule when its moved cells read it alike, in place or further up', () => {
    const { wb, s } = sheetOf();
    wb.edit('Rule', () => s.setCondFormats([formulaRule('A5:A9', '=A5>5')]));
    wb.edit('Cut', () => s.move(R('A6'), at('E10')));
    expect(where(s.condFormats)).toEqual(['A5,A7:A9,E10']);
    wb.edit('Cut', () => s.move(R('A9'), at('A2')));
    expect(where(s.condFormats)).toEqual(['A2,A5,A7:A8,E10']);
    wb.edit('Type', () => { s.setInput(1, 0, '9'); s.setInput(9, 4, '9'); s.setInput(4, 0, '1'); });
    expect(marked(s, 'A2', 'A5', 'E10')).toEqual(['A2', 'E10']);
  });

  it('merging cells, which moves a value, leaves the rules where they are', () => {
    const { wb, s } = sheetOf({ B1: 'x' });
    wb.edit('Rule', () => s.setCondFormats([newCondFormat([R('B1:B5')], { kind: 'blank', look: RED })]));
    wb.edit('Merge', () => s.merge(R('A1:B1')));
    expect(where(s.condFormats)).toEqual(['B1:B5']);
    expect(input(s, 'A1')).toBe('x');
  });
});

describe('deleting a table\'s Total Row', () => {
  const setup = () => {
    const { wb, s } = sheetOf({ A1: 'Name', B1: 'Mass', A2: 'a', B2: '1', A3: 'b', B3: '2', A4: 'Total', B4: '=SUBTOTAL(109,B2:B3)' });
    wb.edit('Table', () => s.setTables([{ ...newTable(R('A1:B4'), []), totals: true }]));
    return { wb, s };
  };
  it('turns totals off, so the last record is a record', () => {
    const { wb, s } = setup();
    undoable(wb, [s], () => s.deleteRows(3, 1));
    expect(s.tables).toMatchObject([{ range: R('A1:B3'), totals: false }]);
    wb.undo();
    wb.edit('Delete', () => s.deleteRows(2, 1));
    expect(s.tables).toMatchObject([{ range: R('A1:B3'), totals: true }]);
  });
});

describe('formatting a row on a sheet formatted whole', () => {
  it('prints only what is on it', () => {
    const { wb, s } = sheetOf({ A1: 'x', B3: '1' });
    wb.edit('Size', () => s.patchStyle(ALL, { size: 14 }));
    undoable(wb, [s], () => s.patchStyle(row(0), { bold: true }));
    expect(style(s, 'C1')).toMatchObject({ size: 14, bold: true });
    expect(style(s, 'XFD1')).toMatchObject({ size: 14, bold: true });
    expect(style(s, 'C2')?.bold).toBeFalsy();
    expect(s.usedRange()).toEqual(R('A1:B3'));
    expect(printedCells(s)).toEqual(R('A1:B3'));
    expect(sheetPages(s, sheetSizes(s)).pages).toHaveLength(1);
  });

  it('empty cells print only with something to see in them', () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Look', () => { s.patchStyle(R('Z90'), { bold: true, numFmt: '0.00' }); s.patchStyle(R('C4'), { fill: YELLOW }); s.setBorders(R('B7'), 'all'); });
    expect(printedCells(s)).toEqual(R('A1:C7'));
    wb.edit('Array', () => s.setInput(8, 0, '=SEQUENCE(1,5)'));
    expect(printedCells(s)).toEqual(R('A1:E9'));
    expect(printedCells(new Workbook().sheet)).toBeNull();
  });
});

describe('Clear Formats in a formatted column or row', () => {
  it('gives the cells the plain look, empty ones too, and is saved so', async () => {
    const { wb, s } = sheetOf({ B2: '1', C7: '2' });
    wb.edit('Look', () => { s.patchStyle(col(1), { fill: YELLOW }); s.patchStyle(row(6), { fill: YELLOW }); });
    undoable(wb, [s], () => { s.clear(R('B2:B5'), 'formats'); s.clear(R('C7:D7'), 'formats'); });
    for (const t of ['B2', 'B3', 'B5', 'C7', 'D7']) expect(style(s, t)?.fill, t).toBeUndefined();
    for (const t of ['B1', 'B6', 'E7']) expect(style(s, t)?.fill, t).toBe(YELLOW);
    expect(input(s, 'B2')).toBe('1');
    const back = (await reopen(wb)).sheet;
    for (const t of ['B2', 'B3', 'C7', 'D7']) expect(style(back, t)?.fill, t).toBeUndefined();
    expect(style(back, 'B6')?.fill).toBe(YELLOW);
  });

  it('a long block is kept as one, Clear All too, and a whole column where a formatted row crosses', () => {
    const { wb, s } = sheetOf({ B2: '1' });
    wb.edit('Look', () => { s.patchStyle(col(1), { fill: YELLOW }); s.patchStyle(row(6), { fill: YELLOW }); });
    wb.edit('Clear', () => s.clear(R('B2:B90000'), 'all'));
    expect(style(s, 'B2')?.fill).toBeUndefined();
    expect(style(s, 'B70000')?.fill).toBeUndefined();
    expect(style(s, 'B90001')?.fill).toBe(YELLOW);
    expect(s.cells.size).toBeLessThan(50);
    wb.edit('Clear', () => s.clear(col(3), 'formats'));
    expect(style(s, 'D7')?.fill).toBeUndefined();
    expect(style(s, 'E7')?.fill).toBe(YELLOW);
  });

  it('a plain cell pasted there stays plain (Paste, Paste Formatting, Paste Special)', () => {
    const { wb, s } = sheetOf({ A1: 'x', F1: 'y' });
    wb.edit('Fill', () => s.patchStyle(col(2), { fill: YELLOW }));
    const block = s.copy(R('A1:A2'));
    wb.edit('Paste', () => {
      s.paste(at('C1'), block);
      s.paste(at('C4'), block, 'formats');
      pasteSpecial(s, at('C7'), block, { what: 'all' });
      s.paste(at('C10'), block, 'values');
    });
    for (const t of ['C1', 'C2', 'C4', 'C5', 'C7', 'C8']) expect(style(s, t)?.fill, t).toBeUndefined();
    for (const t of ['C3', 'C10', 'C11']) expect(style(s, t)?.fill, t).toBe(YELLOW);
  });
});

describe('Paste Special of a whole row or column copied', () => {
  const setup = () => {
    const { wb, s } = sheetOf({ A1: 'a', C1: 'c' });
    wb.edit('Fill', () => { s.patchStyle(row(0), { fill: YELLOW }); s.setBorders(row(0), 'all'); });
    return { wb, s, block: s.copy(row(0)) };
  };
  it('brings the row\'s own formatting', () => {
    for (const what of ['all', 'formats', 'no-borders'] as const) {
      const { wb, s, block } = setup();
      undoable(wb, [s], () => pasteSpecial(s, at('A5'), block, { what }));
      for (const t of ['A5', 'B5', 'C5', 'Z5', 'XFD5']) {
        expect(style(s, t)?.fill, `${what} ${t}`).toBe(YELLOW);
        expect(!!style(s, t)?.borders?.top, `${what} ${t}`).toBe(what !== 'no-borders');
      }
      expect(input(s, 'A5')).toBe(what === 'formats' ? undefined : 'a');
    }
    const { wb, s, block } = setup();
    wb.edit('Values', () => pasteSpecial(s, at('A5'), block, { what: 'values' }));
    expect(style(s, 'Z5')?.fill).toBeUndefined();
  });

  it('turns it with Transpose, and brings a column\'s and its blocks\'', () => {
    const { wb, s, block } = setup();
    wb.edit('Turn', () => pasteSpecial(s, at('E3'), block, { what: 'all', transpose: true }));
    for (const t of ['E3', 'E4', 'E5', 'E500']) expect(style(s, t)?.fill, t).toBe(YELLOW);
    expect(input(s, 'E5')).toBe('c');
    expect(style(s, 'F4')?.fill).toBeUndefined();

    const b = sheetOf({ A1: 'a' });
    b.wb.edit('Look', () => { b.s.patchStyle(col(0), { bold: true }); b.s.patchStyle(R('A10:A90000'), { fill: YELLOW }); });
    const whole = b.s.copy(col(0));
    b.wb.edit('Paste', () => pasteSpecial(b.s, at('D1'), whole, { what: 'formats' }));
    expect(style(b.s, 'D5')).toEqual({ bold: true });
    expect(style(b.s, 'D80000')).toEqual({ bold: true, fill: YELLOW });
    expect(style(b.s, 'D90001')).toEqual({ bold: true });
  });
});

describe('cutting a whole column a formula reads whole', () => {
  it('moves the reference with it, on the sheet or to another', () => {
    const { wb, s } = sheetOf({ A1: '1', A2: '2', F1: '=SUM(A:A)', G1: '=SUM(A:B)' });
    const t = wb.addSheet('Other');
    undoable(wb, [s], () => s.move(col(0), at('D1')));
    expect(input(s, 'F1')).toBe('=SUM(D:D)');
    expect(value(s, 'F1')).toBe(3);
    expect(input(s, 'G1')).toBe('=SUM(A:B)');
    wb.edit('Cut', () => s.moveTo(col(3), t, at('B1')));
    expect(input(s, 'F1')).toBe('=SUM(Other!B:B)');
    expect(value(s, 'F1')).toBe(3);
    wb.edit('Cut', () => t.move(R('B1:B2'), at('C1')));
    expect(input(s, 'F1')).toBe('=SUM(Other!B:B)');
  });
});

describe('frozen panes when rows or columns go in or out above the line', () => {
  it('the same rows and columns stay frozen', () => {
    const { wb, s } = sheetOf({ A1: 'Head' });
    wb.edit('Freeze', () => s.setFrozen(1, 2));
    undoable(wb, [s], () => s.insertRows(0, 1));
    expect(s.frozen).toEqual({ rows: 2, cols: 2 });
    wb.edit('Below', () => s.insertRows(2, 3));
    expect(s.frozen.rows).toBe(2);
    wb.edit('Delete', () => s.deleteRows(1, 5));
    expect(s.frozen.rows).toBe(1);
    wb.edit('Columns', () => { s.insertCols(1, 1); s.deleteCols(0, 1); });
    expect(s.frozen).toEqual({ rows: 1, cols: 2 });
    wb.edit('All', () => s.deleteRows(0, 1));
    expect(s.frozen.rows).toBe(0);
  });

  it('panes frozen from further down keep their first row', () => {
    const { wb, s } = sheetOf();
    wb.edit('Freeze', () => s.setFrozen(12, 0, 10));
    wb.edit('Above', () => s.insertRows(3, 2));
    expect(s.frozen).toEqual({ rows: 14, cols: 0, top: 12 });
    wb.edit('Gone', () => s.deleteRows(0, 4));
    expect(s.frozen).toEqual({ rows: 10, cols: 0, top: 8 });
  });
});

describe('looks of whole lines, after the reviews', () => {
  it('a formatted column in whole columns copied keeps its look, large block or small, over formatted rows too', () => {
    for (const rows of [3, 8000]) {
      const { wb, s } = sheetOf();
      wb.edit('Look', () => { s.patchStyle(col(0), { fill: YELLOW }); s.patchStyle(row(1), { bold: true }); s.setCell(1, 0, undefined); });
      wb.edit('Type', () => { for (let r = 0; r < rows; r++) s.setCell(r, 7, { input: 'x' }); });
      const block = s.copy(col(0, 7));
      undoable(wb, [s], () => s.paste(at('J1'), block));
      for (const t of ['J1', 'J3', `J${rows}`, 'J9000']) expect([rows, t, style(s, t)?.fill]).toEqual([rows, t, YELLOW]);
      expect(style(s, 'K3')?.fill).toBeUndefined();
      const t = wb.addSheet('Other');
      wb.edit('Look', () => t.patchStyle(row(4), { italic: true }));
      wb.edit('Paste', () => t.paste(at('A1'), block));
      expect([style(t, 'A1')?.fill, style(t, 'A5'), style(t, 'A9000')?.fill]).toEqual([YELLOW, { fill: YELLOW }, YELLOW]);
    }
  });

  it('a look taken off a row goes from where a column has the same', () => {
    for (const first of ['row', 'col'] as const) {
      const { wb, s } = sheetOf({ A1: 'x' });
      const look = () => s.patchStyle(row(4), { bold: true, fill: YELLOW }), line = () => s.patchStyle(col(2), { bold: true, fill: YELLOW });
      wb.edit('Look', () => { if (first === 'row') { look(); line(); } else { line(); look(); } });
      undoable(wb, [s], () => s.patchStyle(row(4), { bold: undefined, fill: undefined }));
      expect([first, style(s, 'C5')?.bold, style(s, 'C5')?.fill, style(s, 'C6')?.bold]).toEqual([first, undefined, undefined, true]);
    }
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Look', () => { s.patchStyle(col(2), { borders: { left: { style: 'thin' }, right: { style: 'thin' }, top: { style: 'thin' }, bottom: { style: 'thin' } } }); s.setBorders(row(4), 'all'); s.setBorders(row(4), 'none'); });
    expect(Object.values(style(s, 'C5')?.borders ?? {}).filter(Boolean)).toEqual([]);
  });

  it('borders on a row of a sheet formatted whole do not make every column count as in use', () => {
    for (const how of ['all', 'outside', 'bottom'] as const) {
      const { wb, s } = sheetOf({ A1: 'x', B3: '1' });
      wb.edit('Look', () => s.patchStyle(ALL, { size: 14 }));
      wb.edit('Borders', () => s.setBorders(row(0), how));
      expect([how, rangeName(s.usedRange()!), s.cells.size < 10]).toEqual([how, 'A1:B3', true]);
      expect(style(s, 'ZZ1')?.borders?.bottom?.style).toBe('thin');
    }
  });

  it('a column of a sheet with thousands of formatted rows is formatted at once', () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Bands', () => { for (let r = 0; r < 4000; r += 1) s.patchStyle(row(r * 2), { fill: YELLOW }); });
    const t0 = performance.now();
    wb.edit('Bold', () => s.patchStyle(col(2), { bold: true }));
    wb.edit('Italic', () => s.patchStyle(col(3), { italic: true }));
    // (13 s before, on a machine that takes about 0.1 s now)
    expect(performance.now() - t0).toBeLessThan(3000);
    expect([style(s, 'C5'), style(s, 'D7'), style(s, 'D8')]).toEqual([{ fill: YELLOW, bold: true }, { fill: YELLOW, italic: true }, { italic: true }]);
  });

  it('Fill gives a cell the look it is filled from, not its row\'s', () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Look', () => s.patchStyle(row(2), { fill: YELLOW }));
    undoable(wb, [s], () => s.fill(R('A1'), R('A1:A4')));
    expect([input(s, 'A3'), style(s, 'A3')?.fill, style(s, 'B3')?.fill]).toEqual(['x', undefined, YELLOW]);
    wb.edit('Fill', () => s.fill(R('B3'), R('B3:B5')));
    expect(style(s, 'B4')?.fill).toBe(YELLOW);
  });

  it('a split window\'s line moves with the cells beside it', () => {
    const { wb, s } = sheetOf({ A1: 'x' });
    wb.edit('Split', () => s.setSplit({ rows: 3, cols: 2 }));
    undoable(wb, [s], () => s.insertRows(0, 2));
    expect(s.split).toEqual({ rows: 5, cols: 2 });
    wb.edit('Delete', () => s.deleteCols(0, 1));
    expect(s.split).toEqual({ rows: 5, cols: 1 });
  });
});

describe('a rule that reads another sheet, when rows go in or out there', () => {
  const setup = () => {
    const wb = new Workbook(['Data', 'Rules']);
    const [d, s] = wb.sheets;
    wb.edit('t', () => {
      s.setCondFormats([newCondFormat([R('A2:A10')], { kind: 'formula', formula: '=Data!$B2>5' }, { fill: YELLOW })]);
      s.setValidations([newValidation([R('A2:A10')], { kind: 'custom', value1: '=Data!$B2>5' })]);
    });
    return { wb, d, s };
  };
  const seen = (s: Sheet) => s.condFormats.map((c) => [c.ranges.map(rangeName).join(), (c.rule as { formula: string }).formula]);
  it('each cell reads what it did, and #REF! where that is gone', () => {
    const { wb, d, s } = setup();
    undoable(wb, [d, s], () => d.deleteRows(4, 1));
    expect(seen(s)).toEqual([['A2:A4', '=Data!$B2>5'], ['A5', '=Data!#REF!>5'], ['A6:A10', '=Data!$B5>5']]);
    expect(s.validations.map((v) => [v.ranges.map(rangeName).join(), v.value1])).toEqual(seen(s));
    wb.undo();
    wb.edit('t', () => d.insertRows(4, 1));
    expect(seen(s)).toEqual([['A2:A4', '=Data!$B2>5'], ['A5:A10', '=Data!$B6>5']]);
    wb.undo();
    wb.edit('t', () => d.deleteRows(1, 1));
    expect(seen(s)).toEqual([['A2', '=Data!#REF!>5'], ['A3:A10', '=Data!$B2>5']]);
    wb.undo();
    wb.edit('t', () => { d.insertRows(20, 1); d.insertRows(0, 3); d.insertCols(5, 1); });
    expect(seen(s)).toEqual([['A2:A10', '=Data!$B5>5']]);
  });
});
