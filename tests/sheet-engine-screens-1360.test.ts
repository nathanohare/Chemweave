// @vitest-environment jsdom
//
// Spreadsheet engine and screens: tests for 18 fixes (Advanced Filter, query refresh, substructure
// filters, units from headings, OFFSET of a spill, Paste Special Validation, filters, Cut and
// Escape, tables' Total Rows, Compound conversion, icon sets, Fitted Line in Cells, Find All).
// No lab data or personal information; placeholder names and textbook chemistry only.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Contents } from '../src/model';
import { Workbook, Sheet, type CellBlock } from '../src/sheet/workbook';
import { applyAdvancedFilter, pasteSpecial } from '../src/sheet/data-tools';
import { writeResult, wouldTrimAdded } from '../src/sheet/query-sheet';
import type { Query, QTable } from '../src/sheet/query';
import { SheetChem } from '../src/sheet/sheet-chem';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { unitEntry } from '../src/sheet/units';
import { newValidation, passes } from '../src/sheet/validation';
import { newTable } from '../src/sheet/table-styles';
import { newCondFormat } from '../src/sheet/conditional';
import { chartFromRange } from '../src/sheet/chart';
import { cellMarks } from '../src/sheet/print-marks';
import { rememberFile } from '../src/ui/sheet-query-ui';
import { copyMarkIn } from '../src/io/table-clip';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

const asked = vi.hoisted(() => ({ next: [] as (Record<string, string> | null)[] }));
vi.mock('../src/ui/ask', async (orig) => {
  const m = await orig<typeof import('../src/ui/ask')>();
  return {
    ...m,
    ask: async (...a: Parameters<typeof m.ask>) => (asked.next.length ? asked.next.shift()! : m.ask(...a)),
  };
});

const pubchem = vi.hoisted(() => ({ calls: 0 }));
// PubChem CID 2244 (aspirin): mock card for spill-protection test
vi.mock('../src/chem/pubchem', async (orig) => ({
  ...(await orig<typeof import('../src/chem/pubchem')>()),
  pubchemCard: async () => { pubchem.calls++; return { cid: 2244, name: 'Aspirin', fields: { Name: 'Aspirin' } }; },
}));

vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (x: unknown): any => x;
const drawing = (tag: string): Contents => ({
  atoms: [], bonds: [], arrows: [], shapes: [],
  captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: tag }] }],
}) as unknown as Contents;

beforeEach(() => { stubBrowser(); asked.next = []; pubchem.calls = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('1. Advanced Filter preserves unrelated cells below its destination', () => {
  it('does not erase cells below the copied output range', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'Solvent'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, 'THF'); s.setInput(1, 1, '80');
      s.setInput(2, 0, 'DCM'); s.setInput(2, 1, '60');
      s.setInput(3, 0, 'THF'); s.setInput(3, 1, '72');
      s.setInput(0, 3, 'Solvent'); s.setInput(1, 3, 'THF');
      s.setInput(99, 5, 'Unrelated note');
    });
    wb.edit('Advanced Filter', () => {
      applyAdvancedFilter(s, { list: R(0, 0, 3, 1), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 5 } });
    });
    expect([0, 1, 2].map((r) => s.effectiveInput(r, 5))).toEqual(['Solvent', 'THF', 'THF']);
    expect(s.effectiveInput(99, 5)).toBe('Unrelated note');
  });
});

describe('1b. Advanced Filter copied again leaves nothing of a longer earlier copy', () => {
  it('clears the rows of the earlier result, but not cells past an empty row', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'N');
      for (let r = 1; r <= 5; r++) s.setInput(r, 0, String(r));
      s.setInput(0, 2, 'N'); s.setInput(1, 2, '>0');
      s.setInput(9, 4, 'Unrelated');
    });
    const run = () => wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: R(0, 2, 1, 2), copyTo: { row: 0, col: 4 } }); });
    run();
    expect([0, 1, 2, 3, 4, 5].map((r) => s.value(r, 4))).toEqual(['N', 1, 2, 3, 4, 5]);
    wb.edit('Criteria', () => s.setInput(1, 2, '>4'));
    run();
    expect([0, 1, 2, 3, 4, 5].map((r) => s.value(r, 4))).toEqual(['N', 5, null, null, null, null]);
    expect(s.value(9, 4)).toBe('Unrelated');
  });
});

describe('2. Query refresh warns before trimming hand-added column data', () => {
  const baseQuery: Query = {
    id: 1, name: 'Screen',
    source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' },
    steps: [{ op: 'promoteHeaders' }],
    table: null,
  };

  it('detects when shorter results would drop hand-added rows and asks before refreshing', async () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const first: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10], ['b', 20], ['c', 30]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, baseQuery));
    wb.edit('Hand column', () => {
      s.setInput(0, 2, 'Notes');
      s.setInput(1, 2, 'keep 1');
      s.setInput(2, 2, 'keep 2');
      s.setInput(3, 2, 'keep 3');
      s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 3, 2) })));
    });
    const q: Query = { ...baseQuery, table: got.table.name, loaded: got.cols };
    wb.edit('Query', () => wb.setQueries([q]));

    rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Yield\na,10\n'));
    // Cancel: hand-added rows stay untouched
    asked.next.push(null);
    const cancelled = await p.queries.refresh(q);
    expect(cancelled).toContain('was not refreshed');
    expect(s.value(3, 2)).toBe('keep 3');
    // Quiet refresh (Refresh All): refuses without silently discarding
    const quiet = await p.queries.refresh(q, true);
    expect(quiet).toContain('Refresh it individually');
    expect(s.value(3, 2)).toBe('keep 3');
    // Confirmed refresh: proceeds
    asked.next.push({});
    const ok = await p.queries.refresh(q);
    expect(ok).toBeNull();
    expect(s.tables[0].range).toEqual(R(0, 0, 1, 2));
  });
});

describe('2b. Query refresh judges what it would remove with typing still open', () => {
  it('asks before removing an entry typed while the source was read', async () => {
    const q0: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [{ op: 'promoteHeaders' }], table: null };
    const { wb, mode, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const first: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10], ['b', 20], ['c', 30]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q0));
    wb.edit('Hand column', () => {
      s.setInput(0, 2, 'Notes'); s.setInput(1, 2, 'keep 1');
      s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 3, 2) })));
    });
    const q: Query = { ...q0, table: got.table.name, loaded: got.cols };
    wb.edit('Query', () => wb.setQueries([q]));
    rememberFile(wb, q.id, 'screen.csv', new TextEncoder().encode('Run,Yield\na,10\n'));
    // typing in the added column on the last record, not yet entered
    mode.view.selectCell(3, 2);
    mode.view.editCell('typed');
    asked.next.push(null);
    expect(await p.queries.refresh(q)).toContain('was not refreshed');
    expect(s.value(3, 2)).toBe('typed');
  });
});

describe('3. Substructure search treats unreadable drawings as unknown, not definite misses', () => {
  it('returns null with an error reason and keeps the unreadable row visible', async () => {
    const q = drawing('query');
    const goodMatch = drawing('match');
    const goodMiss = drawing('miss');
    const bad = drawing('bad');
    const chem = new SheetChem(
      {
        ready: true,
        props: async () => [],
        substructure: async (_qm, mols) => ({ results: mols.map((m) => m === 'MATCH') }),
      },
      (c) => {
        if (c === q) return { molblock: 'Q' };
        if (c === goodMatch) return { molblock: 'MATCH' };
        if (c === goodMiss) return { molblock: 'MISS' };
        return { molblock: null, problem: 'Atom has too many bonds' };
      },
    );
    const wb = new Workbook(['Sheet1']);
    wb.chem = chem;
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Structure');
      s.setStructure(1, 0, goodMatch);
      s.setStructure(2, 0, goodMiss);
      s.setStructure(3, 0, bad);
    });
    const cond = { kind: 'substructure' as const, query: q };
    for (let r = 1; r <= 3; r++) s.passes(r, 0, cond);
    await chem.settled();
    wb.edit('Filter', () => s.setFilter({ range: R(0, 0, 3, 0), conditions: { 0: cond } }));
    expect(s.passes(1, 0, cond)).toBe(true);
    expect(s.passes(2, 0, cond)).toBe(false);
    expect(s.passes(3, 0, cond)).toBeNull();
    expect(chem.substructureError(q)).toBe('Atom has too many bonds');
    expect(s.hiddenRows.has(1)).toBe(false);
    expect(s.hiddenRows.has(2)).toBe(true);
    expect(s.hiddenRows.has(3)).toBe(false);
  });
});

describe('4. Header-only unit columns store 85% as 85 beside plain 80', () => {
  it('converts percentages in header-only percent columns without affecting plain number columns', () => {
    expect(unitEntry('85%', '0;"−"0', '%')).toEqual({ input: '85' });
    const wb = SHEET_TEMPLATES.find((t) => t.id === 'reaction-table')!.make('header');
    const s = wb.sheets[0];
    const yieldCol = [...Array(15).keys()].find((c) => s.cell(0, c)?.input === 'Yield (%)')!;
    expect(yieldCol).toBeGreaterThanOrEqual(0);
    wb.edit('Type', () => {
      s.typeInput(1, yieldCol, '80');
      s.typeInput(2, yieldCol, '85%');
    });
    expect(s.value(1, yieldCol)).toBe(80);
    expect(s.value(2, yieldCol)).toBe(85);
    expect(s.shownText(2, yieldCol)).toBe('85');

    // Plain number column with no percent header still parses 85% as 0.85
    const plain = new Workbook(['Sheet1']);
    plain.edit('Type', () => {
      plain.sheet.patchStyle(R(0, 0, 1, 0), { numFmt: '0.00' });
      plain.sheet.setInput(1, 0, '85%');
    });
    expect(plain.sheet.value(1, 0)).toBe(0.85);
  });
});

describe('4b. Units from headings: which heading, and only for typing', () => {
  it('takes the column heading, not a sample called M to the left', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Sample'); s.setInput(0, 1, 'Concentration (mM)');
      s.setInput(1, 0, 'M');
      s.patchStyle(R(1, 1, 1, 1), { numFmt: '0.00' });
      // 1 M is 1000 mM (SI prefix milli = 10^-3, BIPM SI Brochure, 9th ed., Table 7)
      s.typeInput(1, 1, '1 M');
    });
    expect(s.value(1, 1)).toBe(1000);
  });

  it('takes a row label with its unit in brackets when the column has no heading', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Target volume (mL)');
      s.patchStyle(R(0, 1, 0, 1), { numFmt: '0.0' });
      // 500 µL is 0.5 mL (SI prefixes, BIPM SI Brochure, 9th ed., Table 7)
      s.typeInput(0, 1, '500 µL');
    });
    expect(s.value(0, 1)).toBe(0.5);
  });

  it('uses the nearest section heading and guesses none past 200 rows', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Mass (mg)');
      s.setInput(9, 0, 'Mass (g)');
      s.patchStyle(R(10, 0, 230, 0), { numFmt: '0.00' });
      for (let r = 10; r <= 219; r++) s.setInput(r, 0, '1');
    });
    // (each typing its own edit, as typing in cells is)
    // 500 mg is 0.5 g (SI prefixes, BIPM SI Brochure, 9th ed., Table 7)
    wb.edit('Type', () => s.typeInput(30, 0, '500 mg'));
    wb.edit('Type', () => s.typeInput(220, 0, '500 mg'));
    expect(s.value(30, 0)).toBe(0.5);
    // the Mass (g) heading is out of reach and Mass (mg) above it belongs to another section: kept as typed
    expect(s.value(220, 0)).toBe('500 mg');
  });

  it('moves a cell with Cut and Paste without reading it again under its new heading', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.patchStyle(R(1, 0, 1, 0), { numFmt: '0.00' });
      s.setInput(1, 0, '85%');
      s.setInput(0, 2, 'Yield (%)');
    });
    expect(s.value(1, 0)).toBe(0.85);
    wb.edit('Move', () => s.move(R(1, 0, 1, 0), { row: 1, col: 2 }));
    expect(s.value(1, 2)).toBe(0.85);
  });

  it('looks for no heading when a plain number is typed', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const spy = vi.spyOn(Sheet.prototype, 'headerUnit');
    wb.edit('Type', () => {
      s.patchStyle(R(0, 0, 499, 0), { numFmt: '0.00' });
      for (let r = 0; r < 500; r++) s.setInput(r, 0, String(r));
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not read a bare unit to the left, such as a sample called M, as a row label', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'M'); s.typeInput(0, 1, '100 mM'); });
    // 100 mM is 0.1 M (SI prefix milli = 10^-3, BIPM SI Brochure, 9th ed., Table 7): not converted here
    expect(s.value(0, 1)).not.toBe(0.1);
    wb.edit('Type', () => { s.setInput(2, 0, 'M'); s.patchStyle(R(2, 1, 2, 1), { numFmt: '0.00' }); s.typeInput(2, 1, '100 mM'); });
    expect(s.value(2, 1)).not.toBe(0.1);
  });

  it('reads a heading of very many spaces before a bracket quickly', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // (a pattern that backtracks takes seconds over 100,000 spaces, growing with the square of the length)
    wb.edit('Type', () => s.setInput(0, 0, `a${' '.repeat(100000)}b)`));
    const t0 = performance.now();
    wb.edit('Type', () => s.typeInput(1, 0, '5 mg'));
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('5. OFFSET(A1#, ...) preserves the full spilled range size', () => {
  it('sizes OFFSET from the expanded spill range', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Formulas', () => {
      s.setInput(0, 0, '=SEQUENCE(3)');
      s.setInput(0, 1, '=SEQUENCE(3,1,10,10)');
      s.setInput(0, 2, '=SUM(OFFSET(A1#,0,0))');
      s.setInput(0, 3, '=SUM(OFFSET(A1#,0,1))');
      s.setInput(0, 4, '=OFFSET(A1#,0,0)');
    });
    expect(s.value(0, 2)).toBe(6);
    expect(s.value(0, 3)).toBe(60);
    expect([0, 1, 2].map((r) => s.value(r, 4))).toEqual([1, 2, 3]);
  });
});

describe('6. Advanced Filter copies non-anchor spill values', () => {
  it('copies spilled child cells as values instead of blanks', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Tag'); s.setInput(0, 1, 'Score');
      s.setInput(1, 0, '=SEQUENCE(3)');
      s.setInput(1, 1, '=SEQUENCE(3,1,10,10)');
      s.setInput(0, 3, 'Score'); s.setInput(1, 3, '>=20');
    });
    wb.edit('Advanced Filter', () => {
      applyAdvancedFilter(s, { list: R(0, 0, 3, 1), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 5 } });
    });
    expect([0, 1, 2].map((r) => s.value(r, 5))).toEqual(['Tag', 2, 3]);
    expect([0, 1, 2].map((r) => s.value(r, 6))).toEqual(['Score', 20, 30]);
  });
});

describe('7. Paste Special Validation rebases relative formulas', () => {
  it('shifts custom and limit formulas relative to the pasted destination', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Setup', () => {
      s.setInput(1, 0, '5');
      s.setInput(1, 1, '-1');
      s.setValidations([
        newValidation([R(1, 0, 3, 0)], { kind: 'custom', value1: '=A2>0' }),
        newValidation([R(1, 2, 3, 2)], { kind: 'whole', op: 'between', value1: '=A2', value2: '=B2' }),
      ]);
    });
    wb.edit('Paste Validation', () => {
      pasteSpecial(s, { row: 1, col: 1 }, s.copy(R(1, 0, 3, 0)), { what: 'validation' }, { sheet: s, range: R(1, 0, 3, 0) });
      pasteSpecial(s, { row: 1, col: 3 }, s.copy(R(1, 2, 3, 2)), { what: 'validation' }, { sheet: s, range: R(1, 2, 3, 2) });
    });
    const custom = s.validationAt(1, 1)!;
    expect(custom.value1).toBe('=B2>0');
    expect(passes(custom, -1, '-1', s, wb.validationHost(s), 1, 1)).toBe(false);
    const limits = s.validationAt(1, 3)!;
    expect(limits.value1).toBe('=B2');
    expect(limits.value2).toBe('=C2');
  });
});

describe('8. Deleting the only filtered column unhides rows hidden by that filter', () => {
  it('shows hidden rows when the filtered column is deleted, and restores them on Undo', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Group');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, 'x');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, 'y');
      s.setInput(3, 0, 'c'); s.setInput(3, 1, 'x');
      s.setFilter({ range: R(0, 0, 3, 1), conditions: { 1: { kind: 'values', allowed: ['x'] } } });
    });
    expect(s.hiddenRows.has(2)).toBe(true);
    wb.edit('Delete Column', () => s.deleteCols(1, 1));
    expect(s.hiddenRows.has(2)).toBe(false);
    wb.undo();
    expect(s.hiddenRows.has(2)).toBe(true);
  });
});

describe('8b. Deleting one of two filtered columns', () => {
  it('shows the rows only it hid, and a row whose substructure match is not known, as applying the filter does', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // a chemistry engine that has not answered yet: every match is unknown
    priv(wb).chem = { substructure: () => null, structure: () => null, props: () => null };
    const q = drawing('query');
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Structure');
      for (let r = 1; r <= 3; r++) { s.setInput(r, 0, r === 2 ? 'y' : 'x'); s.setStructure(r, 1, drawing(`m${r}`)); }
    });
    // as saved: row 2 hidden by the Group condition, row 3 by the substructure condition
    wb.edit('Open', () => {
      s.restoreFilter({ range: R(0, 0, 3, 1), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'substructure', query: q } } });
      s.setRowHidden(2, true); s.setRowHidden(3, true);
    });
    wb.edit('Delete Column', () => s.deleteCols(0, 1));
    expect(s.hiddenRows.has(1)).toBe(false);
    expect(s.hiddenRows.has(2)).toBe(false);
    // (Reapply shows a row whose match can't be told: deleting the other column's condition does the same)
    expect(s.hiddenRows.has(3)).toBe(false);
  });

  it('shows a row the remaining condition passes', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Kind');
      s.setInput(1, 0, 'x'); s.setInput(1, 1, 'p');
      s.setInput(2, 0, 'y'); s.setInput(2, 1, 'p');
      s.setInput(3, 0, 'x'); s.setInput(3, 1, 'q');
    });
    wb.edit('Filter', () => {
      s.setFilter({ range: R(0, 0, 3, 1), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'values', allowed: ['p'] } } });
    });
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, true, true]);
    wb.edit('Delete Column', () => s.deleteCols(0, 1));
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, false, true]);
  });

  it('finds the substructure matches before showing rows when a column is deleted on screen', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const q = drawing('query'), hit = drawing('hit'), miss = drawing('miss');
    const chem = new SheetChem(
      { ready: true, props: async () => [], substructure: async (_q: string, mols: string[]) => ({ results: mols.map((m) => m === 'HIT') }) } as never,
      ((c: Contents) => ({ molblock: c === hit ? 'HIT' : c === q ? 'Q' : 'MISS' })) as never,
    );
    p.chem = chem; wb.chem = chem;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Structure');
      s.setInput(1, 0, 'x'); s.setStructure(1, 1, hit);
      s.setInput(2, 0, 'y'); s.setStructure(2, 1, hit);
      s.setInput(3, 0, 'x'); s.setStructure(3, 1, miss);
    });
    // as saved, with no match worked out yet: row 2 hidden by Group, row 3 by the substructure
    wb.edit('Open', () => {
      s.restoreFilter({ range: R(0, 0, 3, 1), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'substructure', query: q } } });
      s.setRowHidden(2, true); s.setRowHidden(3, true);
    });
    mode.view.selectCell(0, 0);
    p.deleteCells('col');
    await chem.settled();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(s.cell(0, 0)?.input).toBe('Structure');
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, false, true]);
  });

  it('deletes a column with no condition at once, and makes a second delete or a stale one not at all', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const q = drawing('query'), hit = drawing('hit');
    const chem = new SheetChem(
      { ready: true, props: async () => [], substructure: async (_q: string, mols: string[]) => ({ results: mols.map((m) => m === 'HIT') }) } as never,
      ((c: Contents) => ({ molblock: c === hit ? 'HIT' : 'Q' })) as never,
    );
    p.chem = chem; wb.chem = chem;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Structure'); s.setInput(0, 2, 'Note');
      s.setInput(1, 0, 'x'); s.setStructure(1, 1, hit); s.setInput(1, 2, 'a');
      s.setInput(2, 0, 'x'); s.setStructure(2, 1, hit); s.setInput(2, 2, 'b');
    });
    wb.edit('Open', () => s.restoreFilter({ range: R(0, 0, 2, 2), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'substructure', query: q } } }));
    // the Note column holds no condition: it goes at once, with no wait
    mode.view.selectCell(0, 2);
    p.deleteCells('col');
    expect(s.cell(0, 2)).toBeFalsy();
    // the Group column holds one: two clicks while the matches are found delete one column
    mode.view.selectCell(0, 0);
    p.deleteCells('col');
    p.deleteCells('col');
    await chem.settled();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(s.cell(0, 0)?.input).toBe('Structure');
    expect(s.cell(0, 1)).toBeFalsy();
  });

  it('does not make a column delete that waited when the sheet was edited meanwhile', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    const q = drawing('query'), hit = drawing('hit');
    const chem = new SheetChem(
      { ready: true, props: async () => [], substructure: async (_q: string, mols: string[]) => ({ results: mols.map((m) => m === 'HIT') }) } as never,
      ((c: Contents) => ({ molblock: c === hit ? 'HIT' : 'Q' })) as never,
    );
    p.chem = chem; wb.chem = chem;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Structure');
      s.setInput(1, 0, 'x'); s.setStructure(1, 1, hit);
    });
    wb.edit('Open', () => s.restoreFilter({ range: R(0, 0, 1, 1), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'substructure', query: q } } }));
    mode.view.selectCell(0, 0);
    p.deleteCells('col');
    wb.edit('Type', () => s.setInput(5, 5, 'typed'));
    await chem.settled();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(s.cell(0, 0)?.input).toBe('Group');
  });

  it('shows a hidden row whose only entry was in the deleted column, and none past the filter', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Group'); s.setInput(0, 1, 'Kind');
      s.setInput(1, 0, 'x'); s.setInput(1, 1, 'p');
      s.setInput(2, 0, 'y'); s.setInput(2, 1, 'p');
      // the last record has an entry only in the Group column
      s.setInput(3, 0, 'y');
    });
    // (a filter range of the header row alone reaches down to the last row of data)
    wb.edit('Filter', () => s.setFilter({ range: R(0, 0, 0, 1), conditions: { 0: { kind: 'values', allowed: ['x'] }, 1: { kind: 'values', allowed: ['p', ''] } } }));
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, true, true]);
    wb.edit('Delete Column', () => s.deleteCols(0, 1));
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, false, false]);
  });
});

describe('9. Query refresh clears prior Date format when columns reorder', () => {
  it('removes Date numFmt from a column now occupied by numbers', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const q: Query = { id: 1, name: 'Q', source: { kind: 'text', file: 'q.csv', delimiter: 'auto' }, steps: [], table: null };
    const first: QTable = { cols: ['Date', 'Amount'], types: ['date', 'whole'], rows: [[46000, 10], [46001, 20]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q));
    expect(s.cell(1, 0)?.style?.numFmt).toBe('yyyy-mm-dd');
    const reordered: QTable = { cols: ['Amount', 'Date'], types: ['whole', 'date'], rows: [[10, 46000], [20, 46001]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, reordered, s.tables[0], { ...q, loaded: got.cols, formats: got.formats }));
    expect(s.cell(1, 0)?.style?.numFmt).toBeUndefined();
    expect(s.shownText(1, 0)).toBe('10');
    expect(s.cell(1, 1)?.style?.numFmt).toBe('yyyy-mm-dd');
  });
});

describe('10. Escape cancels a pending Cut', () => {
  it('does not move or clear cut source cells after pressing Escape', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => s.setInput(0, 0, 'keep'));
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    priv(mode.view).scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    mode.view.selectCell(0, 2);
    await mode.paste(null);
    expect(s.cell(0, 0)?.input).toBe('keep');
  });

  it('Clear All cancels a pending Cut, as Delete does', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb, priv: p } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, 'keep'); s.setInput(0, 2, 'target'); });
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    mode.run('clear-all');
    wb.edit('Type', () => s.setInput(0, 0, 'new'));
    mode.view.selectCell(0, 2);
    await mode.paste(null);
    expect(s.cell(0, 0)?.input).toBe('new');
  });

  it('Clear Formats cancels a pending Cut too', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, 'keep'); s.setInput(0, 2, 'target'); });
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    mode.view.selectCell(1, 1);
    mode.run('clear-formats');
    mode.view.selectCell(0, 2);
    await mode.paste(null);
    // pasted as a copy: the cut cell keeps its entry
    expect(s.cell(0, 0)?.input).toBe('keep');
  });
});

describe('11. main.ts forwards markNeeded to readCells', () => {
  it('passes markNeeded from SheetModeHost.readCells into readCells', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const start = main.indexOf('function loadSheetMode()');
    expect(start).toBeGreaterThan(-1);
    const body = main.slice(start, main.indexOf('\n}\n', start) + 2);
    expect(body).toMatch(/readCells:\s*\(\s*e\s*,\s*markNeeded\s*\)\s*=>\s*readCells\(\s*e\s*,\s*markNeeded\s*\)/);
    // and readCells judges the clipboard's HTML with copyMarkIn (tested in 11c)
    const read = main.slice(main.indexOf('async function readCells('));
    expect(read.slice(0, read.indexOf('\n}\n'))).toMatch(/mark = \{ \.\.\.copyMarkIn\(html\)/);
  });
});

describe('11b. A copy mark on changed cells does not move the cut cells', () => {
  it('pastes the changed text and leaves the cut cells where they were', async () => {
    let mark = '';
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async () => {},
      // the copy's HTML mark survived in another program, but the table there was changed
      readCells: async () => ({ copyId: mark, text: 'edited' }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => s.setInput(0, 0, 'keep'));
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    mark = priv(mode).clip.id;
    mode.view.selectCell(0, 2);
    await mode.paste(null);
    expect(s.cell(0, 0)?.input).toBe('keep');
    expect(s.cell(0, 2)?.input).toBe('edited');
  });
});

describe('12. Sorting a formatted table with Filter off keeps its Total Row at the bottom', () => {
  it('excludes the Total Row from sorting after Filter Off', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(0, 1, 'Score');
      s.setInput(1, 0, 'b'); s.setInput(1, 1, '20');
      s.setInput(2, 0, 'a'); s.setInput(2, 1, '10');
      s.setInput(3, 0, 'c'); s.setInput(3, 1, '30');
      s.setInput(4, 0, 'Total'); s.setInput(4, 1, '=SUBTOTAL(109,B2:B4)');
      const range = R(0, 0, 4, 1);
      s.setTables([{ ...newTable(range, [], 'TableStyleMedium2', true), range, totals: true }]);
    });
    expect(s.filter).toBeNull();
    mode.view.selectCell(1, 1);
    await p.sort(true);
    expect([1, 2, 3].map((r) => s.value(r, 1))).toEqual([30, 20, 10]);
    expect(s.value(4, 0)).toBe('Total');
    expect(s.cell(4, 1)?.input).toBe('=SUBTOTAL(109,B2:B4)');
  });
});

describe('12b. Sorting a table formatted far past its records', () => {
  it('sorts only as far as its last record', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(1, 0, 'c'); s.setInput(2, 0, 'b'); s.setInput(3, 0, 'a');
      const range = R(0, 0, 1048575, 99);
      s.setTables([{ ...newTable(range, [], 'TableStyleMedium2', true), range }]);
    });
    const sorted: unknown[] = [];
    const real = Sheet.prototype.sort;
    vi.spyOn(Sheet.prototype, 'sort').mockImplementation(function (this: Sheet, ...a: Parameters<Sheet['sort']>) { sorted.push(a[0]); return real.apply(this, a); });
    mode.view.selectCell(1, 0);
    await p.sort(false);
    expect(sorted).toEqual([R(1, 0, 3, 99)]);
    expect([1, 2, 3].map((r) => s.value(r, 0))).toEqual(['a', 'b', 'c']);
  });
});

describe('13. Removing a Total Row preserves unrelated notes beside the table', () => {
  it('does not delete a row carrying a note on an empty cell outside the table', () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(0, 1, 'Score');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '10');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, '20');
      s.setInput(3, 0, 'Total'); s.setInput(3, 1, '=SUBTOTAL(109,B2:B3)');
      s.setInput(4, 0, 'Below');
      const range = R(0, 0, 3, 1);
      s.setTables([{ ...newTable(range, [], 'TableStyleMedium2', true), range, totals: true }]);
      s.setNote(3, 3, { kind: 'note', author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Keep note' });
    });
    p.formatting.toggleTotals(s.tables[0]);
    expect(s.noteAt(3, 3)?.text).toBe('Keep note');
  });
});

describe('14. Compound conversion skips spilled formula results', () => {
  it('does not overwrite a spill child and keeps the array formula intact', async () => {
    const { mode, wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Spill', () => {
      s.setInput(0, 0, 'Aspirin');
      s.setInput(1, 0, 'Caffeine');
      s.setInput(0, 1, '=SORT(A1:A2)');
    });
    expect(s.value(1, 1)).toBe('Caffeine');
    mode.view.selectCell(1, 1);
    await p.compounds.convert(false);
    expect(pubchem.calls).toBe(0);
    expect(s.cell(1, 1)).toBeUndefined();
    expect(s.value(0, 1)).toBe('Aspirin');
    expect(s.value(1, 1)).toBe('Caffeine');
  });
});

describe('15. Very short rows with icon sets render safely', () => {
  it('does not pass a negative radius to canvas arc or SVG circle when row height < 4px', () => {
    const { mode, wb } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Icons', () => {
      s.setInput(0, 0, '10'); s.setInput(1, 0, '50'); s.setInput(2, 0, '90');
      s.setRowHeight(0, 2);
      s.setCondFormats([newCondFormat([R(0, 0, 2, 0)], { kind: 'icons', set: 'lights' })]);
    });
    priv(mode.view).ctx = new Proxy({}, {
      get: (_t, k) => (k === 'arc'
        ? (_x: number, _y: number, radius: number) => { if (radius < 0) throw new DOMException('Negative radius', 'IndexSizeError'); }
        : k === 'measureText' ? (t: string) => ({ width: 6 * String(t).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
          : k === 'canvas' ? document.createElement('canvas') : () => undefined),
      set: () => true,
    });
    expect(() => { mode.view.refresh(); settleFrames(); }).not.toThrow();
    expect(cellMarks(s, 0, 0, 80, 2)).not.toContain('r="-');
  });
});

describe('16. Batch Structure from Name reports chemistry notes', () => {
  it('includes conversion notes in the final flash message', async () => {
    const { mode, wb, flashes, priv: p } = rig(['Sheet1'], {
      toStructure: async (text) => ({ contents: drawing(text), notes: ['Stereo flag was simplified.'] }),
    });
    const s = wb.sheets[0];
    wb.edit('Names', () => { s.setInput(0, 0, 'ethane'); s.setInput(1, 0, 'propane'); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await p.structureFromName();
    expect(flashes.at(-1)).toContain('Stereo flag was simplified.');
  });
});

describe('17. Fitted Line in Cells guards occupied cells and structures', () => {
  it('asks before overwriting existing data and refuses to overlap a table', async () => {
    const { mode, wb, flashes, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Data', () => {
      s.setInput(0, 0, '1'); s.setInput(1, 0, '2');
      s.setInput(0, 1, '2'); s.setInput(1, 1, '4');
      s.setInput(1, 3, 'Important');
      s.setTables([newTable(R(0, 6, 3, 7), [], 'TableStyleMedium2', true)]);
    });
    wb.edit('Chart', () => {
      s.setCharts([chartFromRange(s, R(0, 0, 1, 1), 'scatter')]);
    });
    mode.view.pickChart(s.charts[0].id);
    // Overwriting occupied cell D2: cancel keeps existing data
    asked.next.push({ at: 'D1' }, null);
    await p.charts.fitToCells(0);
    expect(s.effectiveInput(1, 3)).toBe('Important');
    expect(s.cell(0, 3)).toBeUndefined();
    // Overlapping a table at G1:H4: refused without overwriting
    asked.next.push({ at: 'G1' });
    await p.charts.fitToCells(0);
    expect(flashes.at(-1)).toMatch(/overlap a table/i);
    expect(s.cell(0, 6)).toBeUndefined();
    // Confirming Replace writes the fitted line formulas
    asked.next.push({ at: 'D1' }, {});
    await p.charts.fitToCells(0);
    expect(s.effectiveInput(0, 3)).toBe('Slope');
  });

  it('refuses to cover a What-If data table\'s results', async () => {
    const { mode, wb, flashes, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Data', () => {
      s.setInput(0, 0, '1'); s.setInput(1, 0, '2');
      s.setInput(0, 1, '2'); s.setInput(1, 1, '4');
      s.setDataTables([{ id: 1, ref: R(1, 4, 3, 4), colInput: '=$A$1' }]);
    });
    wb.edit('Chart', () => s.setCharts([chartFromRange(s, R(0, 0, 1, 1), 'scatter')]));
    mode.view.pickChart(s.charts[0].id);
    asked.next.push({ at: 'D1' });
    await p.charts.fitToCells(0);
    expect(flashes.at(-1)).toMatch(/overlap a data table/i);
    expect(s.cell(0, 3)).toBeUndefined();
  });
});

describe('18. Copying many Find All selected areas avoids quadratic scans', () => {
  it('copies thousands of non-adjacent aligned areas without per-row areas.some scans', async () => {
    let copiedText = '';
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async (_own: string, text: string) => { copiedText = text; },
    });
    const s = wb.sheets[0];
    const count = 2000;
    wb.build(() => {
      for (let i = 0; i < count; i++) s.setInput(i * 2, 0, String(i + 1));
    });
    const areas = Array.from({ length: count }, (_, i) => R(i * 2, 0, i * 2, 0));
    mode.view.selectAreas(areas);
    let areaSomeCalls = 0;
    const origSome = Array.prototype.some;
    vi.spyOn(Array.prototype, 'some').mockImplementation(function (this: unknown[], fn: (value: unknown, index: number, array: unknown[]) => unknown, thisArg?: unknown) {
      if (this.length === count) areaSomeCalls++;
      return origSome.call(this, fn, thisArg);
    });
    await mode.copy();
    // Before the fix, areas.some was called once per row in the 3999-row bounding box
    expect(areaSomeCalls).toBe(0);
    const lines = copiedText.trimEnd().split('\r\n');
    expect(lines).toHaveLength(count);
    expect(lines[0]).toBe('1');
    expect(lines[count - 1]).toBe(String(count));
  });

  it('Select All Found makes the first match in the search order the active cell', () => {
    const { mode, wb } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(9, 0, 'hit'); s.setInput(1, 1, 'hit'); });
    const data = priv(mode.data);
    data.lastFind = { text: 'hit', lookIn: 'formulas', within: 'sheet', replace: '', byColumns: true };
    const list = document.createElement('div'), status = document.createElement('div');
    data.findAll(list, status);
    const pick = [...list.querySelectorAll('button')].find((b) => b.textContent?.includes('Select All Found'))!;
    pick.click();
    // by columns, A10 comes before B2
    expect(mode.view.sel.active).toEqual({ r: 9, c: 0 });
  });
});

describe('1c. Advanced Filter clears exactly what its earlier copy wrote', () => {
  const list = (s: Sheet, values: (string | null)[]) => {
    s.setInput(0, 0, 'N');
    values.forEach((v, i) => { if (v !== null) s.setInput(i + 1, 0, v); });
  };
  it('keeps an entry typed right under the earlier copy', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { list(s, ['1', '2', '3', '4', '5']); s.setInput(0, 2, 'N'); s.setInput(1, 2, '>0'); });
    const run = () => wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: R(0, 2, 1, 2), copyTo: { row: 0, col: 4 } }); });
    run();
    wb.edit('Type', () => s.setInput(6, 4, 'mine'));
    wb.edit('Criteria', () => s.setInput(1, 2, '>4'));
    run();
    expect([0, 1, 2, 3, 4, 5, 6].map((r) => s.value(r, 4))).toEqual(['N', 5, null, null, null, null, 'mine']);
  });

  it('clears an earlier copy past an empty row in it', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // the third record is empty: the first copy (no criteria) has an empty row in it
    wb.build(() => { list(s, ['1', '2', null, '4', '5']); s.setInput(0, 2, 'N'); s.setInput(1, 2, '>4'); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: null, copyTo: { row: 0, col: 4 } }); });
    expect([0, 1, 2, 3, 4, 5].map((r) => s.value(r, 4))).toEqual(['N', 1, 2, null, 4, 5]);
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 0), criteria: R(0, 2, 1, 2), copyTo: { row: 0, col: 4 } }); });
    expect([0, 1, 2, 3, 4, 5].map((r) => s.value(r, 4))).toEqual(['N', 5, null, null, null, null]);
    // Undo brings back the first copy, and what it covered is remembered with it
    wb.undo();
    expect(s.value(5, 4)).toBe(5);
  });

  it('clears nothing under a first copy', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { list(s, ['1', '2']); s.setInput(3, 4, 'mine'); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 2, 0), criteria: null, copyTo: { row: 0, col: 4 } }); });
    expect(s.value(3, 4)).toBe('mine');
  });

  it('keeps a list typed where its earlier copy was', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, 'N'); s.setInput(0, 1, 'M'); for (let r = 1; r <= 5; r++) { s.setInput(r, 0, String(r)); s.setInput(r, 1, String(r * 10)); } });
    // a first copy of A1:B6 to E1 writes E1:F6
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 5, 1), criteria: null, copyTo: { row: 0, col: 4 } }); });
    // then a new list is typed in F3:F6, inside what that copy wrote, and copied to E1
    wb.edit('Type', () => { s.setInput(2, 5, 'Q'); for (let r = 3; r <= 5; r++) s.setInput(r, 5, `q${r}`); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(2, 5, 5, 5), criteria: null, copyTo: { row: 0, col: 4 } }); });
    expect([2, 3, 4, 5].map((r) => s.value(r, 5))).toEqual(['Q', 'q3', 'q4', 'q5']);
    expect([0, 1, 2, 3].map((r) => s.value(r, 4))).toEqual(['Q', 'q3', 'q4', 'q5']);
  });
});

describe('2c. Query refresh does not ask about a formula filled down a column added by hand', () => {
  it('counts typed entries, not the filled-down formula, in the rows a shorter result removes', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const q0: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
    const first: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10], ['b', 20], ['c', 30]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q0));
    wb.edit('Hand column', () => {
      s.setInput(0, 2, 'Double');
      for (let r = 1; r <= 3; r++) s.setInput(r, 2, `=B${r + 1}*2`);
      s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 3, 2) })));
    });
    const q: Query = { ...q0, table: got.table.name, loaded: got.cols };
    const shorter: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 10]] };
    expect(wouldTrimAdded(s, s.tables[0], shorter, q)).toBe(false);
    // a formula of its own in a removed row, or a typed value, is someone's work
    wb.edit('Type', () => s.setInput(3, 2, '=B4*3'));
    expect(wouldTrimAdded(s, s.tables[0], shorter, q)).toBe(true);
    wb.edit('Type', () => s.setInput(3, 2, '99'));
    expect(wouldTrimAdded(s, s.tables[0], shorter, q)).toBe(true);
  });
});

describe('4c. Units from headings in General cells', () => {
  it('stores 80 and 85 typed under "Yield (%)" in a fresh column, and in a table', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Yield (%)');
      s.typeInput(1, 0, '80');
      s.typeInput(2, 0, '85%');
    });
    expect([s.value(1, 0), s.value(2, 0)]).toEqual([80, 85]);
    wb.edit('Table', () => {
      s.setInput(0, 2, 'Entry'); s.setInput(0, 3, 'Yield (%)');
      s.setInput(1, 2, '1'); s.setInput(2, 2, '2');
      s.setTables([newTable(R(0, 2, 2, 3), [], 'TableStyleMedium2', true)]);
    });
    wb.edit('Type', () => { s.typeInput(1, 3, '80'); s.typeInput(2, 3, '85%'); });
    expect([s.value(1, 3), s.value(2, 3)]).toEqual([80, 85]);
  });

  it('converts to the heading\'s unit and leaves typing it can\'t convert as typed', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Volume (mL)');
      // 500 µL is 0.5 mL (SI prefixes, BIPM SI Brochure, 9th ed., Table 7)
      s.typeInput(1, 0, '500 µL');
      s.typeInput(2, 0, '2 g');
    });
    expect(s.value(1, 0)).toBe(0.5);
    // (kept as text: not a number of mL)
    expect(s.value(2, 0)).toBe('2 g');
  });

  it('reads no heading for what the program puts in (a file opened, a fill)', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Load', () => {
      s.setInput(0, 0, 'Yield (%)');
      s.patchStyle(R(1, 0, 1, 0), { numFmt: '0' });
      s.setInput(1, 0, '85%');
      s.setInput(2, 0, '85%');
    });
    expect([s.value(1, 0), s.value(2, 0)]).toEqual([0.85, 0.85]);
  });

  it('keeps a unit of another kind as text, typed or pasted, so it is not added up', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'Volume (mL)'); s.typeInput(1, 0, '2 mg'); });
    expect(s.value(1, 0)).toBe('2 mg');
    const block: CellBlock = { rows: 1, cols: 1, cells: [[{ input: '2 mg' }]], origin: null, foreign: true };
    wb.edit('Paste', () => s.paste({ row: 2, col: 0 }, block));
    expect(s.value(2, 0)).toBe('2 mg');
    // and the entries kept as text don't end the search for the heading: 500 µL is 0.5 mL (BIPM SI Brochure, 9th ed., Table 7)
    wb.edit('Type', () => s.typeInput(3, 0, '500 µL'));
    expect(s.value(3, 0)).toBe(0.5);
  });
});

describe('4d. Units from headings: the search up the column', () => {
  it('stops at a plain heading instead of taking the heading of a section above it', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Mass (mg)'); s.setInput(1, 0, '10'); s.setInput(2, 0, '20');
      s.setInput(10, 0, 'Amount');
      s.patchStyle(R(11, 0, 11, 0), { numFmt: '0.00' });
      s.typeInput(11, 0, '5 g');
    });
    expect(s.value(11, 0)).not.toBe(5000);
    expect(typeof s.value(11, 0)).toBe('string');
  });

  it('does not read a bare unit such as a sample called M above as a heading', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'M');
      s.patchStyle(R(1, 0, 1, 0), { numFmt: '0.00' });
      s.typeInput(1, 0, '1 mM');
    });
    expect(typeof s.value(1, 0)).toBe('string');
  });

  it('passes empty rows in the data under the heading', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Yield (%)'); s.typeInput(1, 0, '80');
      s.typeInput(3, 0, '85%');
    });
    expect(s.value(3, 0)).toBe(85);
  });

  it('searches once per column in a large paste from another program, and stops at text pasted in it', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // (all within the 200 rows the search reaches)
    const n = 190;
    wb.edit('Type', () => { s.setInput(0, 0, 'Mass (g)'); s.patchStyle(R(1, 0, n + 2, 0), { numFmt: '0.000' }); });
    const rows = [...Array(n).fill('5 mg'), 'n.d.', '5 mg'];
    const block: CellBlock = { rows: rows.length, cols: 1, cells: rows.map((t) => [{ input: t }]), origin: null, foreign: true };
    const spy = vi.spyOn(Sheet.prototype, 'cell');
    wb.edit('Paste', () => s.paste({ row: 1, col: 0 }, block));
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    // 5 mg is 0.005 g (SI prefixes, BIPM SI Brochure, 9th ed., Table 7)
    expect(s.value(1, 0)).toBe(0.005);
    expect(s.value(n, 0)).toBe(0.005);
    expect(s.value(n + 1, 0)).toBe('n.d.');
    // under the text "n.d." the heading is not read: kept as typed
    expect(typeof s.value(n + 2, 0)).toBe('string');
    // (searching up the column again for each cell would look at about 18,000 cells)
    expect(calls).toBeLessThan(n * 10);
  });

  it('takes a heading or note starting with a digit as text, not data', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Mass (mg)'); s.setInput(1, 0, '10');
      s.setInput(3, 0, '2026 results');
      s.patchStyle(R(4, 0, 4, 0), { numFmt: '0.00' });
    });
    wb.edit('Type', () => s.typeInput(4, 0, '5 g'));
    // 5 g would be 5000 mg (BIPM SI Brochure, 9th ed., Table 7) under the heading further up: not taken
    expect(s.value(4, 0)).not.toBe(5000);
    wb.edit('Type', () => { s.setInput(6, 0, '2. Follow-up'); s.patchStyle(R(7, 0, 7, 0), { numFmt: '0.00' }); });
    wb.edit('Type', () => s.typeInput(7, 0, '5 g'));
    expect(s.value(7, 0)).not.toBe(5000);
  });

  it('reads one heading all the way down a paste longer than 200 rows', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const n = 260;
    wb.edit('Type', () => s.setInput(0, 0, 'Yield (%)'));
    const block: CellBlock = { rows: n, cols: 1, cells: Array.from({ length: n }, () => [{ input: '85%' }]), origin: null, foreign: true };
    wb.edit('Paste', () => s.paste({ row: 1, col: 0 }, block));
    expect(s.value(1, 0)).toBe(85);
    expect(s.value(n, 0)).toBe(85);
  });
});

describe('10b. Escape after a plain Copy keeps the copy', () => {
  it('pastes the copied formula, moved to its new row, after Escape', async () => {
    const clip: { text?: string } = {};
    // a browser: the clipboard holds the text, with no format of our own
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async (_own: string, text: string) => { clip.text = text; },
      readCells: async () => ({ text: clip.text }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, '3'); s.setInput(0, 1, '=A1*2'); });
    mode.view.select(R(0, 0, 0, 1));
    await mode.copy(false);
    priv(mode.view).scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    mode.view.selectCell(2, 0);
    await mode.paste(null);
    expect(s.cell(2, 1)?.input).toBe('=A3*2');
  });
});

describe('11c. A browser Cut is not taken back when the clipboard\'s HTML can\'t be read', () => {
  it('reads unreadable HTML as another program\'s copy, and pastes the text without moving the cut cells', async () => {
    expect(copyMarkIn(null)).toEqual({ foreign: true });
    expect(copyMarkIn('<table><tr><td>keep</td></tr></table>')).toEqual({ foreign: true });
    expect(copyMarkIn('<table data-cw-copy="c7"><tr><td>keep</td></tr></table>')).toEqual({ copyId: 'c7' });
    const { mode, wb } = rig(['Sheet1'], {
      writeCells: async () => {},
      // the same text as the cut cells, with HTML the browser would not show
      readCells: async () => ({ text: 'keep', ...copyMarkIn(null) }),
    });
    const s = wb.sheets[0];
    wb.edit('Fill', () => s.setInput(0, 0, 'keep'));
    mode.view.selectCell(0, 0);
    await mode.copy(true);
    mode.view.selectCell(0, 2);
    await mode.paste(null);
    expect(s.cell(0, 0)?.input).toBe('keep');
    expect(s.cell(0, 2)?.input).toBe('keep');
  });
});

describe('13b. Turning on a Total Row over a note under the table', () => {
  it('puts the totals in the row under the table without inserting a row', () => {
    const { wb, priv: p } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('Table', () => {
      s.setInput(0, 0, 'Item'); s.setInput(0, 1, 'Score');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '10');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, '20');
      s.setTables([newTable(R(0, 0, 2, 1), [], 'TableStyleMedium2', true)]);
      s.setNote(3, 1, { kind: 'note', author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Under' });
    });
    p.formatting.toggleTotals(s.tables[0]);
    expect(s.cell(3, 0)?.input).toBe('Total');
    expect(s.noteAt(3, 1)?.text).toBe('Under');
    expect(s.noteAt(4, 1)).toBeUndefined();
  });
});
