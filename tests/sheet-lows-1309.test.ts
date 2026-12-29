// @vitest-environment jsdom
//
// Spreadsheet engine and screens, small fixes: previews and Redo, chains of INDIRECT, Solver's time
// limit, query refresh, Advanced Filter's copies, Find All over merged cells, Cut in a browser that
// takes only text, very short rows, Total Rows. Placeholder names and textbook chemistry only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { applyAdvancedFilter, extractCovers, extractsReplaced, goToSpecial, pasteSpecial, removeDuplicates } from '../src/sheet/data-tools';
import { solve } from '../src/sheet/solver';
import { writeResult } from '../src/sheet/query-sheet';
import type { Query, QTable } from '../src/sheet/query';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { newValidation } from '../src/sheet/validation';
import { newTable } from '../src/sheet/table-styles';
import { newCondFormat } from '../src/sheet/conditional';
import { makeSparklines, type SparklineGroup } from '../src/sheet/sparklines';
import { chartFromRange } from '../src/sheet/chart';
import { cellMarks } from '../src/sheet/print-marks';
import { keyOf, rangeName } from '../src/sheet/refs';
import { rememberFile } from '../src/ui/sheet-query-ui';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

/** What each question is answered with, in turn (null: Cancel), and the questions asked. */
const asked = vi.hoisted(() => ({ next: [] as ((() => Record<string, string> | null) | Record<string, string> | null)[], titles: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (title: string) => {
    asked.titles.push(title);
    if (!asked.next.length) throw new Error(`Nobody answers "${title}"`);
    const a = asked.next.shift()!;
    return typeof a === 'function' ? a() : a;
  },
}));

vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (x: unknown): any => x;
const column = (s: Sheet, c: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => s.value(from + i, c));

beforeEach(() => {
  stubBrowser();
  asked.next = [];
  asked.titles = [];
  HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.querySelectorAll('dialog').forEach((d) => d.remove()); });

describe('a preview taken back (Goal Seek, Solver)', () => {
  const book = () => {
    const wb = new Workbook();
    wb.edit('First', () => wb.sheet.setInput(0, 0, '1'));
    wb.edit('Second', () => wb.sheet.setInput(0, 0, '2'));
    wb.edit('Third', () => wb.sheet.setInput(0, 0, '3'));
    return wb;
  };

  it('gives back what could be redone', () => {
    const wb = book();
    wb.undo(); wb.undo();
    const p = wb.preview('Goal Seek', () => wb.sheet.setInput(1, 0, '9'));
    expect(p.retract()).toBe(true);
    expect(wb.redoLabel).toBe('Second');
    wb.redo(); wb.redo();
    expect(wb.sheet.value(0, 0)).toBe(3);
    expect(wb.canRedo()).toBe(false);
  });

  it('does so when it, and steps before it, were undone meanwhile', () => {
    const wb = book();
    wb.undo();
    const p = wb.preview('Goal Seek', () => wb.sheet.setInput(1, 0, '9'));
    wb.undo(); wb.undo();
    expect(wb.sheet.value(0, 0)).toBe(1);
    expect(p.retract()).toBe(true);
    wb.redo();
    expect(wb.sheet.value(0, 0)).toBe(2);
    wb.redo();
    expect(wb.sheet.value(0, 0)).toBe(3);
    expect(wb.sheet.value(1, 0)).toBeNull();
    expect(wb.canRedo()).toBe(false);
  });

  it('drops a step made on top of it and undone, and keeps the oldest step at the limit', () => {
    const wb = new Workbook();
    for (let i = 0; i < 500; i++) wb.edit(`Step ${i}`, () => wb.sheet.setInput(0, 0, String(i + 1)));
    const p = wb.preview('Goal Seek', () => wb.sheet.setInput(1, 0, '9'));
    wb.edit('On top', () => wb.sheet.setInput(2, 0, '9'));
    wb.undo();
    expect(p.retract()).toBe(true);
    expect(wb.canRedo()).toBe(false);
    let n = 0;
    while (wb.canUndo()) { wb.undo(); n++; }
    expect(n).toBe(500);
    expect(wb.sheet.value(0, 0)).toBeNull();
  });
});

describe('chains of INDIRECT and OFFSET', () => {
  /** A1 = A2 + 1 … through INDIRECT, down to a number in row n + 1: worked out top first, the wrong way round. */
  const chain = (n: number, extra: (s: Sheet) => void = () => {}) => {
    const wb = new Workbook();
    wb.build(() => {
      for (let r = 0; r < n; r++) wb.sheet.setInput(r, 0, r % 2 ? `=OFFSET(C$1,${r + 1},-2)+1` : `=INDIRECT("A${r + 2}")+1`);
      wb.sheet.setInput(n, 0, '1');
      wb.sheet.setInput(n + 5, 5, '0');
      extra(wb.sheet);
    });
    return wb;
  };

  it('are worked out to the end, however long, on opening, after an edit and in a What-If trial', () => {
    for (const n of [3, 4, 5, 6, 12, 60, 500]) {
      const wb = chain(n), s = wb.sheet;
      expect(s.value(0, 0), `${n} formulas`).toBe(n + 1);
      wb.edit('Type', () => s.setInput(n, 0, '10'));
      expect(s.value(0, 0), `${n} formulas, edited`).toBe(n + 10);
      expect(wb.whatIf([{ s, key: keyOf(n, 0), value: 100 }], () => s.value(0, 0)), `${n} formulas, tried`).toBe(n + 100);
      expect(s.value(0, 0)).toBe(n + 10);
    }
  });

  it('are worked out beside the time, which changes at every pass', () => {
    let ms = Date.UTC(2026, 0, 1);
    const RealDate = Date;
    vi.stubGlobal('Date', class extends RealDate { constructor(...a: []) { super(...(a.length ? a : [ms += 1000] as unknown as [])); } });
    const wb = chain(12, (s) => { s.setInput(0, 3, '=NOW()'); s.setInput(1, 3, '=D1*2'); });
    expect(wb.sheet.value(0, 0)).toBe(13);
    for (const v of ['10', '20']) {
      wb.edit('Type', () => wb.sheet.setInput(12, 0, v));
      expect(wb.sheet.value(0, 0)).toBe(12 + Number(v));
    }
    expect(wb.sheet.value(1, 3)).toBe(2 * (wb.sheet.value(0, 3) as number));
  });

  it('are worked out to the end beside thousands of other OFFSET formulas, a ring of them and one that reads the time', () => {
    const wb = chain(20, (s) => {
      for (let r = 0; r < 2000; r++) s.setInput(r, 8, `=OFFSET(F$1,${r % 5},0)`);
      for (let r = 0; r < 6; r++) s.setInput(r, 10, `=INDIRECT("K${((r + 1) % 6) + 1}")+1`);
      s.setInput(0, 12, '=INDIRECT("F1")+NOW()');
      s.setInput(1, 12, '=SUM(OFFSET(A1,0,0,20,1))');
    }), s = wb.sheet;
    expect(s.value(0, 0)).toBe(21);
    for (const v of [10, 1000]) {
      wb.edit('Type', () => s.setInput(20, 0, String(v)));
      expect(s.value(0, 0)).toBe(20 + v);
      // (the sum of v + 1 to v + 20)
      expect(s.value(1, 12)).toBe(20 * v + 210);
      expect(wb.whatIf([{ s, key: keyOf(20, 0), value: 5 }], () => s.value(0, 0))).toBe(25);
    }
  });

  it('are worked out once or twice more in a trial, not once for each formula in the chain', () => {
    const wb = chain(200), s = wb.sheet, work = vi.spyOn(priv(wb), 'evaluateNode');
    expect(wb.whatIf([{ s, key: keyOf(200, 0), value: 100 }], () => s.value(0, 0))).toBe(300);
    expect(work.mock.calls.length).toBeLessThan(200 * 6);
  });

  it('stop at a bounded amount of work when they read each other in a ring', () => {
    const wb = new Workbook(), s = wb.sheet;
    const n = 400;
    wb.build(() => { for (let r = 0; r < n; r++) s.setInput(r, 0, `=INDIRECT("A${((r + 1) % n) + 1}")+1`); s.setInput(500, 2, '1'); s.setInput(501, 3, '1'); });
    const work = vi.spyOn(priv(wb), 'evaluateNode');
    wb.edit('Type', () => s.setInput(0, 2, '5'));
    // (400 formulas: the usual passes and a bounded number more, not one pass per formula, which is 160,000)
    expect(work.mock.calls.length).toBeLessThan(15_000);
    // and trials don't pay for it again
    work.mockClear();
    for (let i = 0; i < 10; i++) wb.whatIf([{ s, key: keyOf(0, 2), value: i }], () => s.value(0, 0));
    expect(work.mock.calls.length).toBeLessThan(10 * n * 8);
  });
});

describe('Solver\'s AllDifferent groups', () => {
  it('stop being repaired when Max Time runs out', () => {
    // groups of two in a chain, each sharing a cell with the next: many rounds to agree
    const n = 60;
    const groups = Array.from({ length: n - 1 }, (_, i) => [n - 2 - i, n - 1 - i]);
    const sorted: number[] = [];
    const real = Array.prototype.sort;
    vi.spyOn(Array.prototype, 'sort').mockImplementation(function (this: unknown[], f?: (a: unknown, b: unknown) => number) {
      if (this.length === 2 && typeof this[0] === 'object') sorted.push(1);
      return real.call(this, f);
    });
    const res = solve({
      n, x0: Array.from({ length: n }, (_, i) => (i < 2 ? i + 1 : 1)), lower: Array(n).fill(1), upper: Array(n).fill(2), integer: Array(n).fill(true),
      allDifferent: groups, limits: [], evaluate: () => ({ f: 0, g: [] }), precision: 1e-6, intTolerance: 0.01, convergence: 1e-4,
      deadline: Date.now() - 1, maxEvaluations: 1e6, population: 10, seed: 1,
    } as Parameters<typeof solve>[0], 'evolutionary');
    expect(res.status).toBe('limit');
    expect(sorted.length).toBe(groups.length);
  });
});

const query = (over: Partial<Query> = {}): Query => ({ id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [{ op: 'promoteHeaders' }], table: null, ...over });

describe('query refresh and property columns', () => {
  /** A query table A1:C3 with a property column added at C, and another table's property column in column D or below. */
  const book = (p: { queries: unknown }, wb: Workbook, other: { col: number; row: number }) => {
    const s = wb.sheets[0];
    const t: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10], ['b', 20]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, query()));
    wb.edit('Columns', () => {
      s.setInput(0, 2, 'Half');
      s.setColDef(2, { formula: '=B2/2', firstRow: 1 });
      s.setTables(s.tables.map((x) => ({ ...x, range: R(0, 0, 2, 2) })));
      s.setInput(10, 0, 'x'); s.setInput(11, 0, '7');
      s.setColDef(other.col, { formula: '=A12*3', firstRow: other.row });
    });
    const q = query({ table: got.table.name, loaded: got.cols });
    wb.edit('Query', () => wb.setQueries([q]));
    return { s, q, queries: priv(p).queries };
  };

  it('asks before a kept property column would replace one that starts below the table', async () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const { s, q, queries } = book(p, wb, { col: 3, row: 11 });
    // a new column before Yield pushes Half from C to D, where another property column starts in row 12
    rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Solvent,Yield\na,THF,10\nb,DMF,20\n'));
    asked.next.push(null);
    expect(await queries.refresh(q)).toContain('was not refreshed');
    expect(asked.titles).toEqual(['Replace the cells?']);
    expect(s.colDefs.get(3)).toMatchObject({ formula: '=A12*3', firstRow: 11 });
    expect(await queries.refresh(q, true)).toContain('Refresh it individually');
  });

  it('asks nothing when only its own property columns move', async () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const { s, q, queries } = book(p, wb, { col: 6, row: 11 });
    rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Solvent,Yield\na,THF,10\nb,DMF,20\n'));
    expect(await queries.refresh(q)).toBeNull();
    expect(s.value(1, 3)).toBe(5);
    expect(s.colDefs.get(6)).toMatchObject({ firstRow: 11 });
  });

  it('leaves a property column below the table in its column when the kept column above it moves', () => {
    const wb = new Workbook(), s = wb.sheet;
    const t: QTable = { cols: ['Run'], types: ['text'], rows: [['a']] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, query()));
    wb.edit('Columns', () => {
      s.setInput(0, 1, 'Notes'); s.setInput(1, 1, 'keep');
      s.setTables(s.tables.map((x) => ({ ...x, range: R(0, 0, 1, 1) })));
      s.setInput(11, 0, '7');
      s.setColDef(1, { formula: '=A12*3', firstRow: 11 });
    });
    const next: QTable = { cols: ['Yield', 'Run'], types: ['whole', 'text'], rows: [[10, 'a']] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, next, s.tables[0], query({ loaded: got.cols })));
    expect(s.value(1, 2)).toBe('keep');
    expect(s.colDefs.get(1)).toMatchObject({ formula: '=A12*3', firstRow: 11 });
    expect(s.colDefs.has(2)).toBe(false);
    expect(s.value(11, 1)).toBe(21);
  });
});

describe('a query refresh question answered after the table changed', () => {
  const start = () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const t: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10], ['b', 20], ['c', 30]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, query()));
    wb.edit('Notes', () => {
      s.setInput(0, 2, 'Notes');
      for (const r of [1, 2, 3]) s.setInput(r, 2, `keep ${r}`);
      s.setTables(s.tables.map((x) => ({ ...x, range: R(0, 0, 3, 2) })));
    });
    const q = query({ table: got.table.name, loaded: got.cols });
    wb.edit('Query', () => wb.setQueries([q]));
    return { wb, s, q, queries: priv(p).queries };
  };

  it('is asked again about the table as it is, and leaves no rows behind', async () => {
    const { wb, s, q, queries } = start();
    rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Yield\na,10\n'));
    asked.next.push(() => {
      // the table grew to six records while the question was open
      wb.edit('Grow', () => {
        for (const r of [4, 5, 6]) { s.setInput(r, 0, `new ${r}`); s.setInput(r, 1, '1'); s.setInput(r, 2, `keep ${r}`); }
        s.setTables(s.tables.map((x) => ({ ...x, range: R(0, 0, 6, 2) })));
      });
      return {};
    }, {});
    expect(await queries.refresh(q)).toBeNull();
    expect(asked.titles).toEqual(['Remove extra rows?', 'Remove extra rows?']);
    expect(s.tables[0].range).toEqual(R(0, 0, 1, 2));
    expect(column(s, 0, 0, 6)).toEqual(['Run', 'a', null, null, null, null, null]);
  });

  it('goes where the table moved to, in the refresh and in the Query Editor\'s load', async () => {
    for (const how of ['refresh', 'load']) {
      const { wb, s, q, queries } = start();
      rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Yield\na,10\n'));
      asked.next = [() => { wb.edit('Insert', () => { s.insertRows(0, 2); s.setInput(0, 0, 'Title'); }); return {}; }, {}];
      if (how === 'refresh') expect(await queries.refresh(q)).toBeNull();
      else expect(await queries.load(q, { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10]] }, false, 'default')).toBeNull();
      expect(s.tables[0].range, how).toEqual(R(2, 0, 3, 2));
      expect(column(s, 0, 0, 5), how).toEqual(['Title', null, 'Run', 'a', null, null]);
    }
  });
});

describe('a query refresh with no records', () => {
  it('leaves no Date or Percentage format for a column that comes to stand there', () => {
    const wb = new Workbook(), s = wb.sheet;
    let q = query();
    const run = (t: QTable) => wb.edit('Refresh', () => {
      const got = writeResult(s, { row: 0, col: 0 }, t, s.tables[0] ?? null, q);
      q = { ...q, loaded: got.cols, formats: got.formats, table: got.table.name };
    });
    run({ cols: ['Date', 'Count'], types: ['date', 'whole'], rows: [[45000, 1], [45001, 2]] });
    expect(s.cell(1, 0)?.style?.numFmt).toBe('yyyy-mm-dd');
    run({ cols: ['Count', 'Date'], types: ['any', 'any'], rows: [] });
    run({ cols: ['Count', 'Date'], types: ['whole', 'date'], rows: [[10, 45000], [11, 45001]] });
    expect(s.shownText(1, 0)).toBe('10');
    expect(s.shownText(1, 1)).toBe('2023-03-15');
    // and with no change of places the date shows as one again
    run({ cols: ['Count', 'Date'], types: ['any', 'any'], rows: [] });
    run({ cols: ['Count', 'Date'], types: ['whole', 'date'], rows: [[10, 45000]] });
    expect(s.shownText(1, 1)).toBe('2023-03-15');
  });

  it('keeps a format chosen by hand', () => {
    const wb = new Workbook(), s = wb.sheet;
    const first = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, { cols: ['Date'], types: ['date'], rows: [[45000]] }, null, query()));
    wb.edit('Format', () => s.patchStyle(R(1, 0, 1, 0), { numFmt: 'd mmm' }));
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, { cols: ['Date'], types: ['any'], rows: [] }, s.tables[0], query({ loaded: first.cols, formats: first.formats })));
    expect(s.cell(1, 0)?.style?.numFmt).toBe('d mmm');
  });
});

describe('formulas with a raised charge digit and a typed sign', () => {
  it('are told from other capitals by Remove Duplicates, whichever minus was typed', () => {
    // (no source needed: capitals told apart, not a chemistry value) Co is cobalt, CO carbon monoxide
    for (const sign of ['⁻', '−', '-', '⁺', '+']) {
      const wb = new Workbook(), s = wb.sheet;
      wb.build(() => { s.setInput(0, 0, 'Formula'); s.setInput(1, 0, `Co²${sign}`); s.setInput(2, 0, `CO²${sign}`); s.setInput(3, 0, `Co²${sign}`); });
      let got = { removed: 0, kept: 0 };
      wb.edit('Remove', () => { got = removeDuplicates(s, R(0, 0, 3, 0), [0], true); });
      expect(got, sign).toMatchObject({ removed: 1, kept: 2 });
    }
  });
});

describe('turning off a Total Row with cells right under it', () => {
  const table = () => {
    const { wb, flashes, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(1, 0, 'a'); s.setInput(2, 0, 'Total'); s.setInput(3, 0, 'Below');
      s.setTables([{ ...newTable(R(0, 0, 2, 1), [], 'TableStyleMedium2', true), range: R(0, 0, 2, 1), totals: true }]);
    });
    return { wb, s, flashes, off: () => p.formatting.toggleTotals(s.tables[0]) };
  };

  it('moves no formatting, rule or sparkline beside the table', () => {
    const beside: [string, (s: Sheet) => void, (s: Sheet) => unknown][] = [
      ['a fill in the row', (s) => s.patchStyle(R(2, 4, 2, 4), { fill: '#ffff00' }), (s) => s.styleAt(2, 4)?.fill],
      ['a fill further down', (s) => s.patchStyle(R(6, 4, 6, 4), { fill: '#ffff00' }), (s) => s.styleAt(6, 4)?.fill],
      ['a whole row\'s fill', (s) => s.patchStyle(R(6, 0, 6, 16383), { fill: '#ffff00' }), (s) => [...s.rowStyles.keys()]],
      ['a data validation rule', (s) => s.setValidations([newValidation([R(2, 4, 5, 4)], { kind: 'whole', op: 'between', value1: '1', value2: '5' })]), (s) => s.validations[0]?.ranges],
      ['conditional formatting', (s) => s.setCondFormats([newCondFormat([R(1, 4, 3, 4)], { kind: 'icons', set: 'lights' })]), (s) => s.condFormats[0]?.ranges],
      ['a sparkline', (s) => s.setSparklines([makeSparklines('line', R(0, 6, 0, 8), R(4, 4, 4, 4)) as SparklineGroup]), (s) => s.sparklines[0]?.items[0].row],
    ];
    for (const [what, put, read] of beside) {
      const { wb, s, flashes, off } = table();
      wb.edit('Beside', () => put(s));
      const was = JSON.stringify(read(s));
      expect(was, what).toBeTruthy();
      off();
      expect(JSON.stringify(read(s)), what).toBe(was);
      expect(s.value(2, 0), what).toBeNull();
      expect(s.value(3, 0), what).toBe('Below');
      expect(flashes.at(-1), what).toContain('were not shifted up');
    }
  });

  it('puts back what turning it on moved down beside the table', () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(1, 0, 'a'); s.setInput(2, 0, 'Below');
      s.setTables([{ ...newTable(R(0, 0, 1, 1), [], 'TableStyleMedium2', true), range: R(0, 0, 1, 1) }]);
      s.patchStyle(R(6, 4, 6, 4), { fill: '#ffff00' });
    });
    p.formatting.toggleTotals(s.tables[0]);
    expect([s.value(2, 0), s.value(3, 0), s.styleAt(7, 4)?.fill]).toEqual(['Total', 'Below', '#ffff00']);
    p.formatting.toggleTotals(s.tables[0]);
    expect([s.value(2, 0), s.value(3, 0), s.styleAt(6, 4)?.fill, s.styleAt(7, 4)?.fill]).toEqual(['Below', null, '#ffff00', undefined]);
  });

  it('still takes the row out when only whole columns beside it have a rule', () => {
    const { wb, s, off } = table();
    wb.edit('Beside', () => s.setValidations([newValidation([R(0, 4, 1048575, 4)], { kind: 'whole', op: 'between', value1: '1', value2: '5' })]));
    off();
    expect(s.value(2, 0)).toBe('Below');
  });
});

describe('rows too short for a data bar, sparkline or filter button', () => {
  /** What a canvas was asked to fill, for a sheet with one row `h` high. */
  const drawn = (h: number, put: (s: Sheet) => void) => {
    const { mode, wb } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Fill', () => { for (const r of [0, 1, 2]) s.setInput(r, 0, String(10 + 40 * r)); put(s); });
    const rects: number[][] = [], bars: number[] = [];
    priv(mode.view).ctx = new Proxy({}, {
      get: (_t, k) => (k === 'fillRect' || k === 'strokeRect' ? (...a: number[]) => { rects.push(a); }
        : k === 'measureText' ? (t: string) => ({ width: 6 * String(t).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
          : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'canvas' ? document.createElement('canvas') : () => undefined),
      set: () => true,
    });
    const view = priv(mode.view);
    for (const f of ['drawDataBar', 'drawSparkline']) { const real = view[f]; view[f] = (...a: number[]) => { bars.push(a.at(-1)!); real.apply(view, a); }; }
    wb.edit('Short', () => { s.setRowHeight(1, h); s.setRowHeight(0, h); });
    rects.length = 0; bars.length = 0;
    mode.view.refresh(); settleFrames();
    return { s, rects, bars };
  };

  it('show no data bar or sparkline under 4 px, on screen and printed', () => {
    const bar = (s: Sheet) => s.setCondFormats([newCondFormat([R(0, 0, 2, 0)], { kind: 'bar', color: '#638ec6' })]);
    const spark = (s: Sheet) => s.setSparklines([makeSparklines('column', R(0, 0, 2, 0), R(1, 2, 1, 2)) as SparklineGroup]);
    for (const h of [1, 2, 3]) {
      for (const [put, c] of [[bar, 0], [spark, 2]] as const) {
        const d = drawn(h, put);
        expect(d.bars.filter((x) => x < 4), `${h} px`).toEqual([]);
        expect(cellMarks(d.s, 1, c, 80, h), `${h} px printed`).toBe('');
      }
    }
    expect(cellMarks(drawn(20, bar).s, 1, 0, 80, 20)).toContain('<rect');
    expect(cellMarks(drawn(20, spark).s, 1, 2, 80, 20)).toContain('<rect');
  });

  it('draw no filter button turned inside out', () => {
    const filter = (s: Sheet) => s.setFilter({ range: R(0, 0, 2, 0), conditions: {} });
    for (const h of [1, 2, 3, 4]) expect(drawn(h, filter).rects.filter((r) => r[2] < 0 || r[3] < 0), `${h} px`).toEqual([]);
  });
});

describe('Advanced Filter, copied elsewhere', () => {
  const list = (s: Sheet) => {
    s.setInput(0, 0, 'N'); s.setInput(0, 1, 'M');
    for (let r = 1; r <= 5; r++) { s.setInput(r, 0, String(r)); s.setInput(r, 1, String(10 * r)); }
    s.setInput(0, 3, 'N'); s.setInput(1, 3, '>0');
  };
  const copy = (wb: Workbook, row: number, col: number) => wb.edit('Advanced Filter', () => { applyAdvancedFilter(wb.sheet, { list: R(0, 0, 5, 1), criteria: R(0, 3, 1, 3), copyTo: { row, col } }); });

  it('leaves no rows of an earlier copy it covers part of', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => { list(s); s.setInput(12, 5, 'Mine'); });
    copy(wb, 3, 5); // F4:G9
    copy(wb, 0, 5); // F1:G6, over its first rows
    expect(column(s, 5, 0, 12)).toEqual(['N', 1, 2, 3, 4, 5, null, null, null, null, null, null, 'Mine']);
    expect(column(s, 6, 6, 8)).toEqual([null, null, null]);
    wb.edit('Criteria', () => s.setInput(1, 3, '>4'));
    copy(wb, 0, 5);
    expect(column(s, 5, 0, 8)).toEqual(['N', 5, null, null, null, null, null, null, null]);
  });

  it('keeps an earlier copy beside it or above it', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => list(s));
    copy(wb, 0, 5);
    copy(wb, 0, 8);
    copy(wb, 10, 5);
    expect(column(s, 5, 0, 5)).toEqual(['N', 1, 2, 3, 4, 5]);
    expect(column(s, 8, 0, 5)).toEqual(['N', 1, 2, 3, 4, 5]);
  });

  it('clears an earlier copy it covers part of whole, and asks first', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => list(s));
    copy(wb, 4, 5); // F5:G10
    wb.edit('Type', () => { s.setInput(8, 6, 'a note'); s.setInput(1, 3, '>4'); });
    const f = { list: R(0, 0, 5, 1), criteria: R(0, 3, 1, 3), copyTo: { row: 3, col: 4 } }; // E4:F5
    wb.edit('Clear', () => { s.setCell(4, 5, undefined); });
    expect(extractCovers(s, f, 1)).toBe(true);
    expect(extractsReplaced(s, f, 1)).toEqual([{ ...R(4, 5, 9, 6), rows: expect.any(Array) }]);
    copy(wb, 3, 4);
    expect(column(s, 6, 3, 9)).toEqual([null, null, null, null, null, null, null]);
    expect(column(s, 5, 3, 9)).toEqual(['M', 50, null, null, null, null, null]);
    expect(s.extracts).toEqual([{ ...R(3, 4, 4, 5), rows: expect.any(Array) }]);
  });

  /** The dialog, filled in and applied. */
  const apply = async (p: unknown, to: string) => {
    priv(p).data.advancedFilter();
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-adv')!;
    const box = (label: string) => [...d.querySelectorAll('label.ask-row')].find((x) => x.querySelector('span')?.textContent === label)!.querySelector('input')!;
    d.querySelector<HTMLInputElement>('input[value="copy"]')!.click();
    box('List range').value = '$A$1:$B$6'; box('Criteria range').value = '$D$1:$D$2'; box('Copy to').value = to;
    d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r));
    return d;
  };

  it('asks before it overwrites cells in use, and not about its own earlier copy', async () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Fill', () => { list(s); s.setInput(4, 6, 'Mine'); });
    asked.next.push(null);
    const d = await apply(p, '$F$1');
    expect(asked.titles).toEqual(['Replace the cells?']);
    expect(d.isConnected).toBe(true);
    expect([s.value(0, 5), s.value(4, 6)]).toEqual([null, 'Mine']);
    d.remove();
    asked.next.push({});
    expect((await apply(p, '$F$1')).isConnected).toBe(false);
    expect([s.value(0, 5), s.value(4, 6)]).toEqual(['N', 40]);
    // copied again to the same place: nothing but its own rows there
    await apply(p, '$F$1');
    expect(asked.titles).toHaveLength(2);
    // an empty place: nothing to ask
    await apply(p, '$K$1');
    expect(asked.titles).toHaveLength(2);
    expect(s.value(5, 10)).toBe(5);
  });

  it('asks before it covers a property column\'s values', async () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Fill', () => { list(s); s.setColDef(5, { formula: '=A2*2', firstRow: 1 }); });
    asked.next.push(null);
    await apply(p, '$F$1');
    expect(asked.titles).toEqual(['Replace the cells?']);
  });
});

describe('Fitted Line in Cells', () => {
  it('asks again when a cell it would replace was changed while its question was open', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Data', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); s.setInput(0, 1, '2'); s.setInput(1, 1, '4'); s.setInput(1, 3, 'old'); });
    wb.edit('Chart', () => s.setCharts([chartFromRange(s, R(0, 0, 1, 1), 'scatter')]));
    mode.view.pickChart(s.charts[0].id);
    asked.next.push({ at: 'D1' }, () => { wb.edit('Type', () => s.setInput(1, 3, 'new')); return {}; }, null);
    await p.charts.fitToCells(0);
    expect(asked.titles.filter((t) => t === 'Replace the cells?')).toHaveLength(2);
    expect(s.value(1, 3)).toBe('new');
  });
});

describe('Cut when the browser takes only text', () => {
  it('says the cells were copied, and pastes them as a copy', async () => {
    let text = '';
    const { mode, wb, flashes, priv: p } = rig(['Sheet1'], {
      writeCells: async (_own, t) => { text = t; return 'text'; },
      readCells: async () => ({ text }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, '2'); s.setInput(1, 0, '=A1*2'); });
    mode.view.selectCell(1, 0);
    await mode.copy(true);
    expect(flashes.at(-1)).toContain('copied, not cut');
    expect(p.clip.cut).toBe(false);
    mode.view.selectCell(1, 2);
    await mode.paste(null);
    expect(s.cell(1, 0)?.input).toBe('=A1*2');
    expect(s.cell(1, 2)?.input).toBe('=C1*2');
  });

  it('leaves out hidden rows, as a copy does', async () => {
    let text = '';
    const { mode, wb } = rig(['Sheet1'], { writeCells: async (_own, t) => { text = t; return 'text'; }, readCells: async () => ({ text }) });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { ['a', 'hidden', 'c'].forEach((t, r) => s.setInput(r, 0, t)); s.setRowHidden(1, true); });
    mode.view.select(R(0, 0, 2, 0), { r: 0, c: 0 });
    await mode.copy(true);
    mode.view.selectCell(4, 2);
    await mode.paste(null);
    expect(column(s, 2, 4, 6)).toEqual(['a', 'c', null]);
  });

  it('still moves the cells when the copy\'s mark went with them', async () => {
    const { mode, wb, flashes } = rig(['Sheet1'], { writeCells: async () => {} });
    wb.edit('Fill', () => wb.sheets[0].setInput(0, 0, '2'));
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    expect(flashes.at(-1)).toContain('paste to move them');
    expect(priv(mode).clip.cut).toBe(true);
  });
});

describe('a substructure filter over drawings', () => {
  it('counts one with no atoms as no match, and one it can\'t read as unknown', async () => {
    const make = (over: Partial<Contents>): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [], ...over }) as unknown as Contents;
    const words = make({ captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: 'see text' }] }] as unknown as Contents['captions'] });
    const atom = (label: string) => make({ atoms: [{ id: 1, x: 0, y: 0, el: 'C', ...(label ? { label } : {}) }] as unknown as Contents['atoms'] });
    const q = atom(''), bad = atom('Qzx');
    const chem = new SheetChem({ ready: true, props: async () => [], substructure: async (_q: string, m: string[]) => ({ results: m.map(() => true) }) } as never, (c) => structureMolfile(c, ACS_1996));
    const wb = new Workbook();
    wb.chem = chem;
    const s = wb.sheet;
    wb.edit('Fill', () => { s.setInput(0, 0, 'Drawing'); s.setStructure(1, 0, words); s.setStructure(2, 0, q); s.setStructure(3, 0, bad); });
    const cond = { kind: 'substructure' as const, query: q };
    for (const r of [1, 2, 3]) s.passes(r, 0, cond);
    await chem.settled();
    expect([1, 2, 3].map((r) => s.passes(r, 0, cond))).toEqual([false, true, null]);
    expect(chem.substructureError(q)).toContain('Qzx');
  });
});

describe('cells found beside merged ones', () => {
  it('are selected without growing over cells nobody found (Find All, Go To Special), so Copy takes only them', async () => {
    let copied = '';
    const { mode, wb, flashes } = rig(['Sheet1'], { writeCells: async (_o, t) => { copied = t; } });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, 'hit'); s.setInput(1, 0, 'hit'); s.setInput(2, 0, 'hit'); s.setInput(1, 1, 'other'); s.setMerges([R(0, 0, 0, 1)]); });
    const data = priv(mode.data);
    data.lastFind = { text: 'hit', lookIn: 'formulas', within: 'sheet', replace: '' };
    const box = document.createElement('div');
    data.findAll(box, document.createElement('div'));
    [...box.querySelectorAll('button')].find((b) => b.textContent === 'Select All Found')!.click();
    expect(mode.view.areas().map(rangeName)).toEqual(['A1', 'A2:A3']);
    await mode.copy();
    expect(copied).toBe('');
    expect(flashes.at(-1)).toContain('multiple ranges');
    wb.edit('Clear', () => s.setInput(1, 1, ''));
    expect(goToSpecial(s, R(0, 0, 0, 0), { r: 0, c: 0 }, { kind: 'constants' } as never)?.map(rangeName)).toEqual(['A1', 'A2:A3']);
  });
});

describe('Paste Special ▸ Validation with Transpose', () => {
  it('turns each rule\'s cells and its relative references', () => {
    const wb = new Workbook(), s = wb.sheet;
    // a rule down B2:B4 that reads the cell to its left, and $A$1
    wb.edit('Setup', () => s.setValidations([newValidation([R(1, 1, 3, 1)], { kind: 'custom', value1: '=AND(A2>0,B2>$A$1)' })]));
    wb.edit('Paste', () => pasteSpecial(s, { row: 9, col: 4 }, s.copy(R(1, 1, 3, 1)), { what: 'validation', transpose: true }, { sheet: s, range: R(1, 1, 3, 1) }));
    // across E10:G10, reading the cell above
    expect(s.validations.map((v) => [v.ranges.map(rangeName), v.value1])).toEqual([[['B2:B4'], '=AND(A2>0,B2>$A$1)'], [['E10:G10'], '=AND(E9>0,E10>$A$1)']]);
  });
});
