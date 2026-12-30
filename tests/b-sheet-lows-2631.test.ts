// @vitest-environment jsdom
//
// Small spreadsheet fixes (coordinators #2631 and #2632): Enter and Ctrl+click with several blocks selected, inserting
// rows near the sheet's end, defined names beside LET's own, answers of one value, Solver models, histograms and sorting.
// The numbers are made up, or worked out in the comments.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, keyOf } from '../src/sheet/refs';
import { modelFromNames } from '../src/sheet/solver';
import { histogram } from '../src/sheet/chart-stats';
import { contentsIn } from '../src/sheet/cell-holds';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import { CellError } from '../src/sheet/values';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const code = (v: unknown) => (v instanceof CellError ? v.code : v);
function book(cells: Record<string, string>, names: { name: string; formula: string }[] = []): Workbook {
  const wb = new Workbook(['Sheet1']);
  wb.edit('fill', () => {
    if (names.length) wb.setNames(names);
    for (const [at, v] of Object.entries(cells)) wb.sheet.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, v);
  });
  wb.recalc();
  return wb;
}

describe('Enter and Tab with several blocks selected', () => {
  const path = (dr: number, dc: number, n: number) => {
    const { mode } = rig();
    mode.view.selectAreas([R(0, 0, 1, 1), R(4, 2, 5, 2)]);
    return Array.from({ length: n }, () => { priv(mode.view).moveWithin(dr, dc); const { r, c } = mode.view.sel.active; return String.fromCharCode(65 + c) + (r + 1); });
  };
  it('Enter goes down each column of a block, then into the next block', () => {
    expect(path(1, 0, 6)).toEqual(['A2', 'B1', 'B2', 'C5', 'C6', 'A1']);
  });
  it('Enter set to go up goes back the same way, and Tab still goes across', () => {
    expect(path(-1, 0, 6)).toEqual(['C6', 'C5', 'B2', 'B1', 'A2', 'A1']);
    expect(path(0, 1, 6)).toEqual(['B1', 'A2', 'B2', 'C5', 'C6', 'A1']);
  });
});

describe('Ctrl+click on a selected cell beside merged cells', () => {
  it('leaves the cell out of what a command then changes', () => {
    const { mode, wb } = rig(), s = wb.sheets[0];
    wb.edit('merge', () => { s.merge(R(0, 0, 1, 0)); });
    mode.view.select(R(0, 0, 2, 2), { r: 0, c: 0 });
    expect(priv(mode.view).takeOut({ where: 'cell', r: 1, c: 1 })).toBe(true);
    const areas = mode.view.areas();
    // every other cell is selected once, and no block cuts through A1:A2
    const cells = areas.flatMap((a) => { const out: string[] = []; for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) out.push(`${r},${c}`); return out; });
    expect(cells.sort()).toEqual(['0,0', '0,1', '0,2', '1,0', '1,2', '2,0', '2,1', '2,2']);
    expect(areas).toContainEqual(R(0, 0, 1, 0));
  });
});

describe('Ctrl+click among several merged cells', () => {
  const left = (merges: ReturnType<typeof R>[], sel: ReturnType<typeof R>, h: { where: string; r: number; c: number }) => {
    const { mode, wb } = rig(), s = wb.sheets[0];
    wb.edit('merge', () => { for (const m of merges) s.merge(m); });
    mode.view.select(sel, { r: sel.r1, c: sel.c1 });
    priv(mode.view).takeOut(h);
    priv(mode).style('Fill', { fill: '#ffff00' });
    return (r: number, c: number) => s.styleAt(r, c)?.fill;
  };
  it('leaves the cell out where one merged block leads to another', () => {
    const fill = left([R(0, 2, 2, 2), R(2, 4, 4, 5)], R(0, 0, 5, 5), { where: 'cell', r: 0, c: 4 });
    expect([fill(0, 4), fill(0, 3), fill(2, 4), fill(0, 2), fill(5, 5)]).toEqual([undefined, ...Array(4).fill('#ffff00')]);
  });
  it('leaves a whole row out with the merged cells it runs through', () => {
    const fill = left([R(0, 0, 2, 0)], R(0, 0, 2, MAX_COLS - 1), { where: 'row', r: 1, c: 0 });
    expect([fill(1, 3), fill(1, 500), fill(0, 3), fill(2, 3)]).toEqual([undefined, undefined, '#ffff00', '#ffff00']);
  });
  it('leaves the next row out too, which the merged cells taken out with the first ran through', () => {
    const { mode, wb } = rig(), s = wb.sheets[0], take = (r: number) => priv(mode.view).takeOut({ where: 'row', r, c: 0 });
    wb.edit('merge', () => { s.merge(R(1, 3, 2, 3)); });
    mode.view.select(R(0, 0, 4, MAX_COLS - 1), { r: 0, c: 0 });
    expect([take(1), take(2)]).toEqual([true, true]);
    expect(mode.view.areas().some((a) => a.r1 <= 2 && a.r2 >= 1)).toBe(false);
    // (and a row that is not selected is still not one to take out)
    expect(take(2)).toBe(false);
  });
  it('is quick beside a long stair of merged cells, and cuts through none', () => {
    const { mode, wb } = rig(), s = wb.sheets[0], n = 1500;
    wb.edit('merge', () => { s.setMerges(Array.from({ length: n }, (_, k) => R(2 * k, k % 2 ? 1 : 3, 2 * k + 2, k % 2 ? 2 : 4)).reverse()); });
    mode.view.select(R(0, 0, 2 * n + 2, 6), { r: 0, c: 0 });
    const from = performance.now();
    expect(priv(mode.view).takeOut({ where: 'cell', r: 1, c: 0 })).toBe(true);
    expect(performance.now() - from).toBeLessThan(3000);
    const areas = mode.view.areas();
    expect(s.merges.every((m) => areas.every((a) => a.r1 > m.r2 || a.r2 < m.r1 || a.c1 > m.c2 || a.c2 < m.c1 || (a.r1 <= m.r1 && a.r2 >= m.r2 && a.c1 <= m.c1 && a.c2 >= m.c2)))).toBe(true);
    // (every cell but the one clicked is in one of them, once)
    expect(areas.reduce((sum, a) => sum + (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1), 0)).toBe((2 * n + 3) * 7 - 1);
  });
});

describe('Shift+click before the # of a spilled range', () => {
  it('makes a range that can be entered', () => {
    const { mode } = rig(), view = priv(mode.view);
    view.selectCell(0, 0);
    view.editCell('=SUM(B2#)');
    view.input.setSelectionRange(7, 7);
    view.pointFromTyped();
    expect(view.input.value.slice(view.pointRef.start, view.pointRef.end)).toBe('B2#');
  });
});

describe('Inserting rows at several places near the end of the sheet', () => {
  it('goes ahead when nothing would be pushed off, and is still refused when something would', () => {
    const at = (row: number) => {
      const { mode, wb } = rig(), s = wb.sheets[0];
      wb.edit('fill', () => { s.setInput(row, 0, 'last'); });
      mode.view.selectAreas([R(0, 0, 0, MAX_COLS - 1), R(MAX_ROWS - 1, 0, MAX_ROWS - 1, MAX_COLS - 1)]);
      priv(mode).insertCells('row');
      return [...s.cells].filter(([, c]) => c.input === 'last').map(([k]) => k);
    };
    // (a row goes in above row 1 and above the last row, so the last row but one becomes the last)
    expect(at(MAX_ROWS - 2)).toEqual([keyOf(MAX_ROWS - 1, 0)]);
    expect(at(MAX_ROWS - 1)).toEqual([keyOf(MAX_ROWS - 1, 0)]);
    expect(at(5)).toEqual([keyOf(6, 0)]);
  });
});

describe('LET and LAMBDA names spelled as a defined name', () => {
  it('give no #CIRC! where the defined name is of the cell itself', () => {
    const names = [{ name: 'Rate', formula: '=Sheet1!$B$2' }];
    expect(book({ B2: '=LET(Rate,7,Rate+1)' }, names).sheet.value(1, 1)).toBe(8);
    expect(book({ B2: '=LAMBDA(Rate,Rate*2)(5)' }, names).sheet.value(1, 1)).toBe(10);
    // (outside its LET, the name is the defined one: still the cell itself)
    expect(code(book({ B2: '=LET(Rate,7,Rate+1)+Rate' }, names).sheet.value(1, 1))).toBe('#CIRC!');
  });
  it('called where they hold a number, they are the workbook\'s function, worked out again with its cells', () => {
    const names = [{ name: 'Scale', formula: '=LAMBDA(x,x*Sheet1!$A$1)' }];
    const wb = book({ A1: '2', B1: '=LET(Scale,3,Scale(Scale))', B2: '=LET(Scale,LAMBDA(x,x+1),Scale(3))' }, names), s = wb.sheet;
    expect([s.value(0, 1), s.value(1, 1)]).toEqual([6, 4]);
    wb.edit('t', () => { s.setInput(0, 0, '5'); });
    expect([s.value(0, 1), s.value(1, 1)]).toEqual([15, 4]);
  });
});

describe('A formula that names something the workbook has not got', () => {
  it('is told of beside a function that catches errors, but not inside one', () => {
    const wb = new Workbook(['Sheet1']), of = (f: string) => wb.formulaUnknown(f, wb.sheet);
    for (const f of ['=AND(ISERROR(A1),NOSUCH(A1))', '=NOSUCH(IFERROR(A1,0))', '=IFNA(NOSUCH(A1),FALSE)', '=AND(ISNA(1),NOSUCH(A1))']) expect(of(f), f).toContain('NOSUCH');
    for (const f of ['=IFERROR(NOSUCH(A1),0)', '=NOT(ISERROR((NOSUCH(A1))))+1', '=IFERROR(SUM(1),nosuch)']) expect(of(f), f).toBeNull();
  });
});

describe('Chemistry functions of one value', () => {
  const props = { smiles: 'C', mw: 16.043 }; // methane: PubChem CID 297, https://pubchem.ncbi.nlm.nih.gov/compound/297
  const chem = (asked: string[]): ChemHost => ({
    structure: () => { asked.push('drawing'); return props as never; },
    smiles: () => { asked.push('SMILES'); return props as never; },
    hammett: (mol) => { asked.push(typeof mol === 'string' ? 'SMILES' : 'drawing'); return { error: 'none' } as never; },
  });
  it('=B1# reads the answer for an array of one, and for a single cell is still #REF!', () => {
    const wb = book({});
    wb.chem = chem([]);
    wb.edit('t', () => {
      wb.sheet.setInput(0, 0, 'C');
      wb.sheet.setInput(0, 1, '=MW(FILTER(A1:A1,TRUE))'); wb.sheet.setInput(0, 2, '=B1#');
      wb.sheet.setInput(1, 1, '=MW(A1)'); wb.sheet.setInput(1, 2, '=B2#');
    });
    wb.recalc();
    expect([wb.sheet.value(0, 1), wb.sheet.value(0, 2), code(wb.sheet.value(1, 2))]).toEqual([16.043, 16.043, '#REF!']);
  });
  it('a range of one cell is read as the drawing in it', () => {
    const wb = book({}), asked: string[] = [];
    wb.chem = chem(asked);
    wb.edit('t', () => { wb.sheet.setCell(0, 0, { structure: { id: 1, contents: { atoms: [], bonds: [] } as never } as never }); });
    wb.recalc();
    asked.length = 0;
    wb.edit('t', () => { wb.sheet.setInput(0, 1, '=HAMMETT(A1:A1,"sigma","wavy")'); });
    wb.recalc();
    expect(asked).toContain('drawing');
    expect(asked).not.toContain('SMILES');
  });
});

describe('@ before a value worked out from an array of one', () => {
  it('leaves a single value, as @ before the array does', () => {
    const wb = book({ A1: '=@(SEQUENCE(1)+0)', B1: '=ROWS(A1#)', A2: '=@SEQUENCE(1)', B2: '=ROWS(A2#)', A3: '=SEQUENCE(1)+0', B3: '=ROWS(A3#)' });
    expect([0, 1, 2].map((r) => code(wb.sheet.value(r, 1)))).toEqual(['#REF!', '#REF!', 1]);
  });
});

describe('A wildcard with too many * in XLOOKUP', () => {
  it('is an error IFERROR and ISERROR can test where the place of the answer is asked for', () => {
    const f = `XLOOKUP("${'*a'.repeat(300)}",A1:A2,B1:B2,,2)`;
    const wb = book({ A1: 'x', B1: '1', C1: `=IFERROR(ROWS(${f}),"none")`, C2: `=ISERROR(ROW(${f}))`, C3: `=IFERROR(COLUMNS(${f}),"none")`, C4: `=IFERROR(${f},"none")` });
    expect([1, 3].map((r) => code(wb.sheet.value(r, 2)))).toEqual([true, 'none']);
    // (an error has one row and one column, as in ROWS(NA()))
    const rows = code(book({ C1: '=IFERROR(ROWS(NA()),"none")' }).sheet.value(0, 2));
    expect([0, 2].map((r) => code(wb.sheet.value(r, 2)))).toEqual([rows, rows]);
  });
});

describe('A Solver model with some of its limits missing', () => {
  it('keeps the limits there are, up to the number it says', () => {
    const wb = new Workbook(['Sheet1']), sheet = wb.sheet;
    const n = (name: string, formula: string) => ({ name, formula, sheet, hidden: true });
    const names = [n('solver_opt', 'Sheet1!$B$1'), n('solver_adj', 'Sheet1!$A$1'), n('solver_num', '10'), n('solver_lhs10', 'Sheet1!$A$1'), n('solver_rel10', '1'), n('solver_rhs10', '5'), n('solver_lhs11', 'Sheet1!$A$2'), n('solver_lhs3', 'Sheet1!$A$3')];
    expect(modelFromNames(names, sheet)!.constraints.map((c) => [c.lhs.replace(/^=?(Sheet1!)?/, ''), c.rel, c.rhs?.replace('=', '')])).toEqual([['$A$3', '<=', '0'], ['$A$1', '<=', '5']]);
  });
});

describe('A histogram of one bin', () => {
  it('has one, up to the largest number, however far apart the numbers are', () => {
    const h = histogram([-1e308, 1e308], { count: 1 });
    expect(h.counts).toEqual([2]);
    expect(h.labels[0]).toMatch(/^\[-1E\+?308, 1E\+?308\]$/i);
    expect(histogram([5, 5], { count: 1 }).labels).toEqual(['[5, 6]']);
    expect(histogram([1, 2, 3, 4], { count: 1 }).counts).toEqual([4]);
    expect(histogram([1, 2, 3, 4], { count: 3 }).counts).toEqual([2, 1, 1]);
  });
});

describe('Whether cells were changed while a question was open', () => {
  it('is told for a block with more text than one string can hold', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet, text = 'x'.repeat(30_000);
    wb.edit('fill', () => { for (let r = 0; r < 18_000; r++) s.setCell(r, 0, { input: text }); });
    const was = contentsIn(s, R(0, 0, 17_999, 0));
    expect(contentsIn(s, R(0, 0, 17_999, 0))).toBe(was);
    wb.edit('change', () => { s.setCell(12_345, 0, { input: `${text.slice(1)}y` }); });
    expect(contentsIn(s, R(0, 0, 17_999, 0))).not.toBe(was);
  });
});

describe('Sorting a long block with little in it', () => {
  it('takes the look of an empty row filled whole along, as in a short block', () => {
    const run = (last: number, block = false) => {
      const wb = new Workbook(['Sheet1']), s = wb.sheet;
      wb.edit('fill', () => {
        ['3', '', '1', '2'].forEach((v, r) => { if (v) s.setInput(r, 0, v); });
        if (block) s.setRangeStyle(R(1, 0, 1, 1), { fill: '#ffff00' }); else s.setRowStyle(1, { fill: '#ffff00' });
      });
      wb.edit('sort', () => { s.sort(R(0, 0, last, 1), [{ col: 0 }]); });
      return [0, 1, 2, 3, 4].map((r) => [s.value(r, 0) ?? null, s.styleAt(r, 1)?.fill ?? null]);
    };
    expect(run(99_999)).toEqual(run(5));
    expect(run(99_999, true)).toEqual(run(5));
    expect(run(5)[3]).toEqual([null, '#ffff00']);
  });
  it('is quick in a wide block with many rows filled whole', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('fill', () => { ['3', '1', '2'].forEach((v, r) => { s.setInput(r, 0, v); }); for (let r = 20_000; r < 30_000; r++) s.setRowStyle(r, { fill: '#ffff00' }); });
    const from = performance.now();
    wb.edit('sort', () => { s.sort(R(0, 0, 39_999, 999), [{ col: 0 }]); });
    expect(performance.now() - from).toBeLessThan(1000);
    expect([[0, 1, 2].map((r) => s.value(r, 0)), s.cells.size, s.styleAt(20_000, 5)?.fill]).toEqual([[1, 2, 3], 3, '#ffff00']);
  });
});

describe('Time', () => {
  it('deleting many rows a name starts in is quick', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet, n = 1_000_000;
    wb.edit('names', () => { wb.setNames(Array.from({ length: 150 }, (_, i) => ({ name: `Run_${i}`, formula: '=Sheet1!$A$1:$A1' }))); s.setInput(n + 5, 0, '1'); });
    const from = performance.now();
    wb.edit('delete', () => { s.deleteRows(0, n); });
    expect(performance.now() - from).toBeLessThan(2000);
    expect(wb.names[0].formula).toBe('=Sheet1!$A$1:$A1');
  });
  it('the engine\'s failures are forgotten with the answers they are of', async () => {
    const engine: ChemEngine = { ready: true, generation: 1, props: async (mols) => mols.map(() => { throw new Error('failed'); }), substructure: async (_q, mols) => ({ results: mols.map(() => null) }) };
    const chem = new SheetChem(engine, () => ({ molblock: 'M' })), query = { atoms: [], bonds: [] } as never;
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 10_000; i++) chem.substructure({ id: round * 10_000 + i, contents: {} as never } as never, query);
      await chem.settled();
    }
    expect(priv(chem).failures.size).toBe(priv(chem).matches.size);
    expect(priv(chem).failures.size).toBeLessThanOrEqual(20_000);
  });
});
