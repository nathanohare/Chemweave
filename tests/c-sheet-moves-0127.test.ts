// @vitest-environment jsdom
//
// Spreadsheet: the formula new rows of an Excel table's calculated column take after the table or what it reads was moved, rows and
// columns selected together, and a structure open in the drawing window whose cell moved (coordinators #2618, #2656, #2721).
// Every workbook is built here; the numbers are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Doc } from '../src/model';
import { MAX_COLS, MAX_ROWS, type Range } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(stubBrowser);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const pictures: XlsxPictures = { picture: async () => null };
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const at = (name: string) => ({ r: Number(name.slice(1)) - 1, c: name.charCodeAt(0) - 65 });
const put = (s: Sheet, inputs: Record<string, string>) => { for (const [k, t] of Object.entries(inputs)) s.setInput(at(k).r, at(k).c, t); };
const filled = (inputs: Record<string, string>, names = ['Data']): Workbook => { const wb = new Workbook(names); wb.build(() => put(wb.sheet, inputs)); return wb; };
const input = (s: Sheet, k: string) => s.cell(at(k).r, at(k).c)?.input;
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
/** The spreadsheet window with a clipboard. */
function window2() {
  let held: Record<string, string> = {};
  const got = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => held });
  const to = (x: Range) => got.mode.view.select(x, { r: x.r1, c: x.c1 });
  return { ...got, s: got.wb.sheet, to, paste: async (x: Range) => { to(x); await got.mode.paste(null); }, cut: async (x: Range) => { to(x); await got.mode.copy(true); } };
}

describe('whole rows and whole columns selected together', () => {
  const both = () => {
    const t = window2();
    t.wb.edit('data', () => put(t.s, { A1: 'a', A2: 'b', A3: 'c', A4: 'd', C1: 'x', D3: 'y' }));
    // (column C, then row 3 with Ctrl)
    t.mode.view.selectAreas([R(2, 0, 2, MAX_COLS - 1), R(0, 2, MAX_ROWS - 1, 2)]);
    return t;
  };
  it('hide only those rows', () => {
    const t = both();
    t.priv.hide('row', true);
    expect([...t.s.hiddenRows.keys()]).toEqual([2]);
    const u = both();
    u.priv.hide('col', true);
    expect([...u.s.hiddenCols.keys()]).toEqual([2]);
  });
  it('group only those rows', () => {
    const t = both();
    (t.mode as unknown as { outline: { group(): void; ungroup(): void } }).outline.group();
    expect([...t.s.rowLevels.keys(), ...t.s.colLevels.keys()]).toEqual([2]);
  });
});

describe('an Excel table with a calculated column', () => {
  const CALC = '<calculatedColumnFormula>A2*2</calculatedColumnFormula>';
  const table = async (names = ['Data']) => {
    const wb = filled({ A1: 'Yield', B1: 'Twice', A2: '1', B2: '=A2*2', A3: '2', B3: '=A3*2' }, names);
    wb.build(() => wb.sheet.setTables([{ ...newTable(R(0, 0, 2, 1), []), columns: [{ name: 'Yield' }, { name: 'Twice', calc: CALC }] }]));
    return (await readXlsx(await writeXlsx(wb, pictures))).book;
  };
  const calc = async (wb: Workbook) => { const bytes = await writeXlsx(wb, pictures); return /<calculatedColumnFormula>[^<]*/.exec(part(bytes, 'xl/tables/table1.xml'))?.[0].slice(25); };
  it('fills new rows in Excel from the table\'s new place once it is cut and pasted', async () => {
    const wb = await table();
    expect(await calc(wb)).toBe('A2*2');
    wb.edit('move', () => wb.sheet.move(R(0, 0, 2, 1), { row: 9, col: 3 }));
    expect(input(wb.sheet, 'E11')).toBe('=D11*2');
    expect(await calc(wb)).toBe('D11*2');
    wb.undo();
    expect(await calc(wb)).toBe('A2*2');
  });
  it('does so too with rows put in above it, or its first records deleted', async () => {
    const wb = await table(), s = wb.sheet;
    wb.edit('insert', () => s.insertRows(0, 3));
    expect(await calc(wb)).toBe('A5*2');
    wb.edit('delete', () => s.deleteRows(4, 1));
    expect([input(s, 'B5'), await calc(wb)]).toEqual(['=A5*2', 'A5*2']);
    wb.edit('insert', () => s.insertRows(4, 2));
    expect(await calc(wb)).toBe('A5*2');
    wb.edit('insert', () => s.insertCols(0, 1));
    expect(await calc(wb)).toBe('B5*2');
  });
  it('reads no other column once the one it read is deleted, or its sheet', async () => {
    const wb = filled({ A1: 'Mass', B1: 'Total', C1: 'Yield', D1: 'Cost', A2: '1', B2: '=IFERROR(A2*C2,0)', C2: '5', D2: '7', A3: '2', B3: '=IFERROR(A3*C3,0)', C3: '6', D3: '8' }, ['Data', 'Limits']);
    wb.build(() => wb.sheet.setTables([{ ...newTable(R(0, 0, 2, 3), []), columns: [{ name: 'Mass' }, { name: 'Total', calc: '<calculatedColumnFormula>IFERROR(A2*C2,0)</calculatedColumnFormula>' }, { name: 'Yield' }, { name: 'Cost' }] }]));
    wb.edit('delete', () => wb.sheet.deleteCols(2, 1));
    expect([input(wb.sheet, 'B2'), await calc(wb)]).toEqual(['=IFERROR(A2*#REF!,0)', 'IFERROR(A2*#REF!,0)']);
    wb.undo();
    expect(await calc(wb)).toBe('IFERROR(A2*C2,0)');
    wb.build(() => wb.sheet.setTables([{ ...newTable(R(0, 0, 2, 1), []), columns: [{ name: 'Mass' }, { name: 'Total', calc: '<calculatedColumnFormula>A2*Limits!B2</calculatedColumnFormula>' }] }]));
    wb.edit('delete', () => wb.removeSheet(wb.sheets[1]));
    expect(await calc(wb)).toMatch(/^A2\*.*#REF!/);
  });
  it('goes with many rows deleted at once as with each deleted by itself', async () => {
    const many = async () => {
      const wb = new Workbook(['Data']), s = wb.sheet;
      wb.build(() => {
        for (let r = 0; r < 120; r++) { s.setInput(r, 0, r ? String(r) : 'Yield'); s.setInput(r, 1, r ? `=A${r + 1}*2` : 'Twice'); s.setInput(r, 3, 'x'); }
        // (the table under rows of its own, its first record among those that go)
        s.insertRows(0, 50);
        s.setTables([{ ...newTable(R(50, 0, 169, 1), []), columns: [{ name: 'Yield' }, { name: 'Twice', calc: '<calculatedColumnFormula>A52*2</calculatedColumnFormula>' }] }]);
      });
      return wb;
    };
    const runs = [...Array.from({ length: 20 }, (_, i) => ({ at: 120 - 3 * i, n: 2 })), { at: 51, n: 2 }, ...Array.from({ length: 20 }, (_, i) => ({ at: 48 - 2 * i, n: 1 }))];
    const once = await many(), each = await many();
    once.edit('delete', () => once.sheet.deleteRowRuns(runs));
    each.edit('delete', () => { for (const { at: r, n } of runs) each.sheet.deleteRows(r, n); });
    expect(await calc(once)).toBe('A32*2');
    expect(await calc(each)).toBe('A32*2');
    expect(input(once.sheet, 'B32')).toBe('=A32*2');
  });
  it('follows another sheet renamed, and a cell of it that moves', async () => {
    const wb = new Workbook(['Data', 'Limits']), s = wb.sheet;
    wb.build(() => {
      put(s, { A1: 'Yield', B1: 'Share', A2: '1', B2: '=A2/Limits!$A$1', A3: '2', B3: '=A3/Limits!$A$1' }); put(wb.sheets[1], { A1: '4' });
      s.setTables([{ ...newTable(R(0, 0, 2, 1), []), columns: [{ name: 'Yield' }, { name: 'Share', calc: '<calculatedColumnFormula>A2/Limits!$A$1</calculatedColumnFormula>' }] }]);
    });
    wb.edit('insert', () => wb.sheets[1].insertRows(0, 2));
    expect(await calc(wb)).toBe('A2/Limits!$A$3');
    wb.edit('move', () => wb.sheets[1].move(R(2, 0), { row: 0, col: 2 }));
    expect([input(s, 'B3'), await calc(wb)]).toEqual(['=A3/Limits!$C$1', 'A2/Limits!$C$1']);
    wb.edit('rename', () => wb.sheets[1].rename('Bounds'));
    expect(await calc(wb)).toBe('A2/Bounds!$C$1');
  });
  it('keeps what a new first record reads, and moves fixed rows, also beside a table\'s own names', async () => {
    const after = async (formula: string, change: (wb: Workbook) => void) => {
      const wb = new Workbook(['Data', 'Limits']), s = wb.sheet;
      wb.build(() => {
        put(s, { A3: 'Yield', B3: 'Made', A4: '1', B4: '2', A5: '3', B5: '4', D1: '5' }); put(wb.sheets[1], { A4: '4', A5: '5' });
        s.setTables([{ ...newTable(R(2, 0, 4, 1), []), columns: [{ name: 'Yield' }, { name: 'Made', calc: `<calculatedColumnFormula>${formula}</calculatedColumnFormula>` }] }]);
      });
      wb.edit('change', () => change(wb));
      return calc(wb);
    };
    const under = (wb: Workbook) => wb.sheet.insertRows(3, 1), above = (wb: Workbook) => wb.sheet.insertRows(0, 2);
    for (const f of ['N(B3)+A4', 'Limits!A4*2', 'SUM($A$4:A4)', 'A4*$D$1']) expect(await after(f, under), f).toBe(f);
    expect(await after('SUM($A$4:$A$5)', under)).toBe('SUM($A$5:$A$6)');
    expect(await after('Table1[[#This Row],[Yield]]*$D$1', above)).toBe('Table1[[#This Row],[Yield]]*$D$3');
    // (only the first record read the row of the other sheet that is deleted)
    expect(await after('Limits!A4*2', (wb) => wb.sheets[1].deleteRows(3, 1))).toBe('Limits!A4*2');
    expect(await after('A4*Limits!$A$4', (wb) => wb.sheets[1].deleteRows(3, 1))).toBe('A4*Limits!#REF!');
  });
  it('stays as it is when a cell only one of its records reads is cut and pasted', async () => {
    const wb = await table();
    wb.edit('move', () => wb.sheet.move(R(1, 0), { row: 1, col: 5 }));
    expect([input(wb.sheet, 'B2'), await calc(wb)]).toEqual(['=F2*2', 'A2*2']);
  });
  it('is read on the sheet it was cut to', async () => {
    const wb = await table(['Data', 'Runs']);
    wb.edit('move', () => wb.sheets[0].moveTo(R(0, 0, 2, 1), wb.sheets[1], { row: 4, col: 0 }));
    expect(input(wb.sheets[1], 'B6')).toMatch(/A6\*2$/);
    expect(await calc(wb)).toBe(input(wb.sheets[1], 'B6')!.slice(1));
  });
});

describe('a structure open in the drawing window', () => {
  it('whose row is deleted meanwhile leaves its copy in another cell alone', () => {
    let done!: (c: unknown) => void;
    const { wb, priv, flashes } = rig(['Sheet1'], { editStructure: (_c: unknown, _t: string, then: (c: unknown) => void) => { done = then; } } as never), s = wb.sheet;
    const drawing = (n: number) => { const d = new Doc(); d.bulk(() => { let was = d.addAtom(0, 0).id; for (let i = 1; i < n; i++) { const a = d.addAtom(20 * i, 0).id; d.addBond(was, a); was = a; } }); return d.contents(); };
    wb.edit('Draw', () => { s.setStructure(1, 0, drawing(2)); s.setInput(4, 4, 'end'); });
    wb.edit('Paste', () => s.paste({ row: 0, col: 2 }, s.copy(R(1, 0, 1, 0))));
    const copy = s.cell(0, 2)!.structure;
    expect(copy).toBeTruthy();
    priv.drawStructure(1, 0);
    wb.edit('Delete Rows', () => s.deleteRows(1, 1));
    done(drawing(3));
    expect(s.cell(0, 2)!.structure).toBe(copy);
    expect(s.cell(1, 0)?.structure?.contents.atoms).toHaveLength(3);
    expect(flashes.at(-1)).toContain('was deleted while the drawing window was open');
    // (cut to another place meanwhile, it is changed there)
    priv.drawStructure(1, 0);
    wb.edit('Cut', () => s.move(R(1, 0, 1, 0), { row: 3, col: 3 }));
    done(drawing(4));
    expect(s.cell(3, 3)?.structure?.contents.atoms).toHaveLength(4);
    // (onto its own copy, and with another copy cut to where it was: still the one that was open)
    wb.edit('Paste', () => { s.paste({ row: 6, col: 0 }, s.copy(R(3, 3, 3, 3))); s.paste({ row: 7, col: 0 }, s.copy(R(3, 3, 3, 3))); });
    priv.drawStructure(3, 3);
    wb.edit('Cut', () => s.move(R(3, 3, 3, 3), { row: 6, col: 0 }));
    wb.edit('Cut', () => s.move(R(7, 0, 7, 0), { row: 3, col: 3 }));
    wb.undo(); wb.undo(); wb.redo(); wb.redo();
    done(drawing(5));
    expect([[6, 0], [3, 3]].map(([r, c]) => s.cell(r, c)?.structure?.contents.atoms.length)).toEqual([5, 4]);
  });
});
