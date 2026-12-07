// Data tables (What-If Analysis) whose results are read by INDIRECT or OFFSET, or by another data
// table (coordinators #658). The values are worked by hand from the formulas in each test.

import { describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newDataTableId, type DataTable } from '../src/sheet/what-if';

function book(cells: Record<string, string>) {
  const wb = new Workbook();
  const s = wb.sheets[0];
  wb.edit('set', () => {
    for (const [ref, v] of Object.entries(cells)) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
      s.setInput(Number(m[2]) - 1, m[1].charCodeAt(0) - 65, v);
    }
  });
  return { wb, s };
}

// B1 is the input; C3 = B1*2+1; 1 and 2 tried in B4:B5, so C4:C5 hold 3 and 5
const FIRST = { B1: '1', C3: '=B1*2+1', B4: '1', B5: '2' };
const first = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 2, r2: 4, c2: 2 }, colInput: '=$B$1' });

describe('a data table\'s results read by INDIRECT or OFFSET', () => {
  it('works out INDIRECT over the results', () => {
    const { wb, s } = book({ ...FIRST, E1: '=SUM(INDIRECT("C4:C5"))' });
    wb.edit('table', () => s.setDataTables([first()]));
    expect([s.value(3, 2), s.value(4, 2)]).toEqual([3, 5]);
    expect(s.value(0, 4)).toBe(8);
  });
  it('works out OFFSET over the results, and again when the formula changes', () => {
    const { wb, s } = book({ ...FIRST, E1: '=SUM(OFFSET(A1,3,2,2,1))' });
    wb.edit('table', () => s.setDataTables([first()]));
    expect(s.value(0, 4)).toBe(8);
    // C3 = B1*10: the results are 10 and 20
    wb.edit('change', () => s.setInput(2, 2, '=B1*10'));
    expect(s.value(0, 4)).toBe(30);
  });
});

describe('a data table whose formula reads another data table\'s results', () => {
  // F1 is the second table's input; H3 = SUM(C4:C5)*F1 = 8*F1; 1 and 2 tried in G4:G5
  const SECOND = { F1: '1', H3: '=SUM(C4:C5)*F1', G4: '1', G5: '2' };
  const second = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 7, r2: 4, c2: 7 }, colInput: '=$F$1' });
  it('sees the first table\'s results when listed after it', () => {
    const { wb, s } = book({ ...FIRST, ...SECOND });
    wb.edit('table', () => s.setDataTables([first(), second()]));
    expect([s.value(3, 7), s.value(4, 7)]).toEqual([8, 16]);
  });
  it('sees the first table\'s results when listed before it', () => {
    const { wb, s } = book({ ...FIRST, ...SECOND });
    wb.edit('table', () => s.setDataTables([second(), first()]));
    expect([s.value(3, 7), s.value(4, 7)]).toEqual([8, 16]);
    // C3 = B1*10: the first table's results are 10 and 20, so H3 is 30*F1
    wb.edit('change', () => s.setInput(2, 2, '=B1*10'));
    expect([s.value(3, 7), s.value(4, 7)]).toEqual([30, 60]);
  });

  it('sees the first table\'s results through INDIRECT when listed before it', () => {
    // G3 = SUM(INDIRECT("C4:C5")) reads the first table's results (3 + 5 = 8) through a
    // reference its text doesn't name; it doesn't read B1, so both of G4:G5 are 8
    const { wb, s } = book({ ...FIRST, G3: '=SUM(INDIRECT("C4:C5"))', F4: '1', F5: '2' });
    const reader = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 4, c2: 6 }, colInput: '=$B$1' });
    wb.edit('table', () => s.setDataTables([reader(), first()]));
    expect([s.value(3, 6), s.value(4, 6)]).toEqual([8, 8]);
    // C3 = B1*10: the first table's results are 10 and 20
    wb.edit('change', () => s.setInput(2, 2, '=B1*10'));
    expect([s.value(3, 6), s.value(4, 6)]).toEqual([30, 30]);
  });
  it('sees the first table\'s results in its values to try when listed before it', () => {
    // the second table's values to try, G4:G5, are =C4 and =C5 (3 and 5, from the first table);
    // H3 = F1*2, so H4:H5 are 6 and 10
    const { wb, s } = book({ ...FIRST, F1: '1', H3: '=F1*2', G4: '=C4', G5: '=C5' });
    wb.edit('table', () => s.setDataTables([second(), first()]));
    expect([s.value(3, 7), s.value(4, 7)]).toEqual([6, 10]);
  });

  it('sees the first table\'s results as its values to try when listed before it', () => {
    // the second table, D4:D5, tries the first table's results C4:C5 (3 and 5) in F1;
    // D3 = F1*2, so D4:D5 are 6 and 10
    const { wb, s } = book({ ...FIRST, F1: '1', D3: '=F1*2' });
    const beside = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 3, r2: 4, c2: 3 }, colInput: '=$F$1' });
    wb.edit('table', () => s.setDataTables([beside(), first()]));
    expect([s.value(3, 3), s.value(4, 3)]).toEqual([6, 10]);
  });

  it('follows a chain of three listed last to first, trying each result once', () => {
    // K1 is the third table's input; M3 = SUM(H4:H5)*K1 = 24*K1; 1 and 2 tried in L4:L5
    const { wb, s } = book({ ...FIRST, ...SECOND, K1: '1', M3: '=SUM(H4:H5)*K1', L4: '1', L5: '2' });
    const third = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 12, r2: 4, c2: 12 }, colInput: '=$K$1' });
    const tries = vi.spyOn(wb, 'whatIf');
    wb.edit('table', () => s.setDataTables([third(), second(), first()]));
    expect([s.value(3, 12), s.value(4, 12)]).toEqual([24, 48]);
    // (six result cells, each tried once)
    expect(tries).toHaveBeenCalledTimes(6);
  });
});

describe('data tables that don\'t read each other', () => {
  it('try each result cell once', () => {
    // F1 is the second table's input; H3 = F1*3; 1 and 2 tried in G4:G5
    const { wb, s } = book({ ...FIRST, F1: '1', H3: '=F1*3', G4: '1', G5: '2' });
    const tries = vi.spyOn(wb, 'whatIf');
    wb.edit('table', () => s.setDataTables([first(), { id: newDataTableId(), ref: { r1: 3, c1: 7, r2: 4, c2: 7 }, colInput: '=$F$1' }]));
    expect([s.value(3, 2), s.value(4, 2), s.value(3, 7), s.value(4, 7)]).toEqual([3, 5, 3, 6]);
    expect(tries).toHaveBeenCalledTimes(4);
  });
  it('give a table that reads its own results the same answer however many other tables there are', () => {
    // C3 = B1+SUM(C4:C5) reads its own results: tried once, against the blank results, C4 is 1
    const own = (extra: number) => {
      const { wb, s } = book({ B1: '1', C3: '=B1+SUM(C4:C5)', B4: '1', B5: '2', F1: '1', H3: '=F1*3', G4: '1', G5: '2' });
      const others = Array.from({ length: extra }, (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 7, r2: 4, c2: 7 }, colInput: '=$F$1' }));
      wb.edit('table', () => s.setDataTables([...others, first()]));
      return s.value(3, 2);
    };
    expect([own(0), own(1), own(3)]).toEqual([1, 1, 1]);
  });
});

describe('data tables that read each other through INDIRECT or OFFSET', () => {
  // L: C3 = OFFSET(B1,0,0)*2+1 = B1*2+1; 1 and 2 tried in B4:B5, so C4:C5 hold 3 and 5
  const offsetFirst = { B1: '1', C3: '=OFFSET(B1,0,0)*2+1', B4: '1', B5: '2' };
  // A: G3 = SUM(INDIRECT("C4:C5")) = 3 + 5 = 8; it doesn't read B1, so both of G4:G5 are 8
  const reader = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 4, c2: 6 }, colInput: '=$B$1' });
  for (const readerFirst of [true, false]) {
    it(`gives a table that reads another's results through INDIRECT those results, made ${readerFirst ? 'first' : 'second'}`, () => {
      const { wb, s } = book({ ...offsetFirst, G3: '=SUM(INDIRECT("C4:C5"))', F4: '1', F5: '2' });
      wb.edit('table', () => s.setDataTables(readerFirst ? [reader(), first()] : [first(), reader()]));
      expect([s.value(3, 2), s.value(4, 2)]).toEqual([3, 5]);
      expect([s.value(3, 6), s.value(4, 6)]).toEqual([8, 8]);
    });
  }

  it('give a table that reads its own results through INDIRECT the same answer however the other tables are made', () => {
    // C3 = B1+SUM(INDIRECT("C4:C5")) reads its own results: tried against the blank results,
    // C4:C5 are 1 and 2. G3 = OFFSET(F1,0,0)*3, with 1 and 2 tried in F4:F5, so G4:G5 are 3 and 6.
    const own = (otherFirst: boolean | null) => {
      const { wb, s } = book({ B1: '1', C3: '=B1+SUM(INDIRECT("C4:C5"))', B4: '1', B5: '2', F1: '1', G3: '=OFFSET(F1,0,0)*3', F4: '1', F5: '2' });
      const other = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 4, c2: 6 }, colInput: '=$F$1' });
      wb.edit('table', () => s.setDataTables(otherFirst === null ? [first()] : otherFirst ? [other(), first()] : [first(), other()]));
      if (otherFirst !== null) expect([s.value(3, 6), s.value(4, 6)]).toEqual([3, 6]);
      return [s.value(3, 2), s.value(4, 2)];
    };
    expect([own(null), own(true), own(false)]).toEqual([[1, 2], [1, 2], [1, 2]]);
  });

  // L2: C4:C5 = 3, 5 as above (OFFSET). N: H3 = SUM(C4:C5)*F1 = 8*F1; 1 and 2 tried in G4:G5,
  // so H4:H5 hold 8 and 16. L: K3 = SUM(INDIRECT("H4:H5")) = 24, not reading B1, so K4:K5 are 24.
  const l2 = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 2, r2: 4, c2: 2 }, colInput: '=$B$1' });
  const n = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 7, r2: 4, c2: 7 }, colInput: '=$F$1' });
  const l = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 10, r2: 4, c2: 10 }, colInput: '=$B$1' });
  const orders: [string, () => DataTable][][] = [];
  const all: [string, () => DataTable][] = [['L', l], ['L2', l2], ['N', n]];
  for (const a of all) for (const b of all) for (const c of all) if (new Set([a, b, c]).size === 3) orders.push([a, b, c]);
  for (const order of orders) {
    it(`follows a late table through a plain one, made ${order.map(([name]) => name).join(', ')}`, () => {
      const { wb, s } = book({ ...offsetFirst, F1: '1', H3: '=SUM(C4:C5)*F1', G4: '1', G5: '2', K3: '=SUM(INDIRECT("H4:H5"))', J4: '1', J5: '2' });
      wb.edit('table', () => s.setDataTables(order.map(([, make]) => make())));
      expect([s.value(3, 7), s.value(4, 7)]).toEqual([8, 16]);
      expect([s.value(3, 10), s.value(4, 10)]).toEqual([24, 24]);
    });
  }
});

describe('data tables using INDIRECT or OFFSET, tried again only when what they read changed', () => {
  it('try each result cell of two tables that don\'t read each other once', () => {
    // C3 = OFFSET(B1,0,0)*2+1 = B1*2+1, 1 and 2 tried in B4:B5: 3 and 5. G3 = OFFSET(F1,0,0)*3,
    // 1 and 2 tried in F4:F5: 3 and 6. Neither reads the other's results, so neither is tried again.
    const { wb, s } = book({ B1: '1', C3: '=OFFSET(B1,0,0)*2+1', B4: '1', B5: '2', F1: '1', G3: '=OFFSET(F1,0,0)*3', F4: '1', F5: '2' });
    const tries = vi.spyOn(wb, 'whatIf');
    wb.edit('table', () => s.setDataTables([first(), { id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 4, c2: 6 }, colInput: '=$F$1' }]));
    expect([s.value(3, 2), s.value(4, 2), s.value(3, 6), s.value(4, 6)]).toEqual([3, 5, 3, 6]);
    // (four result cells, each tried once)
    expect(tries).toHaveBeenCalledTimes(4);
  });

  // Table k (0-based) has its input in A(3k+1), its formula in C(3k+1), 1 tried in B(3k+2) and
  // its one result in C(3k+2). `reads(k)` is the table whose result its formula adds through INDIRECT.
  function ladder(count: number, reads: (k: number) => number | null) {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const tables: DataTable[] = [];
    wb.edit('set', () => {
      for (let k = 0; k < count; k++) {
        const r = 3 * k, next = reads(k);
        s.setInput(r, 0, '1');
        s.setInput(r, 2, next === null ? `=OFFSET(A${r + 1},0,0)` : `=A${r + 1}+INDIRECT("C${3 * next + 2}")`);
        s.setInput(r + 1, 1, '1');
        tables.push({ id: newDataTableId(), ref: { r1: r + 1, c1: 2, r2: r + 1, c2: 2 }, colInput: `=$A$${r + 1}` });
      }
    });
    return { wb, s, tables };
  }

  it('puts right a chain of five made first to last, each reading the next', () => {
    // The last table's result is its value tried, 1; each one before adds 1 to the next's:
    // 5, 4, 3, 2, 1 from the first to the last.
    const { wb, s, tables } = ladder(5, (k) => (k < 4 ? k + 1 : null));
    const tries = vi.spyOn(wb, 'whatIf');
    wb.edit('table', () => s.setDataTables(tables));
    expect([0, 1, 2, 3, 4].map((k) => s.value(3 * k + 1, 2))).toEqual([5, 4, 3, 2, 1]);
    // each tried once, then the first four again after the tables they read, in one pass
    expect(tries).toHaveBeenCalledTimes(9);
  });

  it('stops trying again a ring of fifty tables that each read the next', () => {
    // each result is 1 plus the next table's, so around the ring they never stop changing:
    // tried once each and then TABLE_RETRY_PASSES (3) more times at most
    const { wb, s, tables } = ladder(50, (k) => (k + 1) % 50);
    const tries = vi.spyOn(wb, 'whatIf');
    wb.edit('table', () => s.setDataTables(tables));
    expect(tries.mock.calls.length).toBeLessThanOrEqual(4 * 50);
    expect(typeof s.value(1, 2)).toBe('number');
  });
});

describe('a data table reading another\'s results through INDIRECT and a plain formula', () => {
  // B: C3 = OFFSET(B1,0,0)*2+1 = B1*2+1; 1 and 2 tried in B4:B5, so C4:C5 hold 3 and 5.
  // D1 = SUM(C4:C5)+1 = 9. A: G3 = INDIRECT("D1") = 9, not reading F1, so G4:G5 are 9 and 9.
  const a = (): DataTable => ({ id: newDataTableId(), ref: { r1: 3, c1: 6, r2: 4, c2: 6 }, colInput: '=$F$1' });
  for (const readerFirst of [true, false]) {
    it(`gives the reader the other table's results, made ${readerFirst ? 'first' : 'second'}`, () => {
      const { wb, s } = book({ B1: '1', C3: '=OFFSET(B1,0,0)*2+1', B4: '1', B5: '2', D1: '=SUM(C4:C5)+1', F1: '1', G3: '=INDIRECT("D1")', F4: '1', F5: '2' });
      wb.edit('table', () => s.setDataTables(readerFirst ? [a(), first()] : [first(), a()]));
      expect([s.value(3, 2), s.value(4, 2), s.value(0, 3)]).toEqual([3, 5, 9]);
      expect([s.value(3, 6), s.value(4, 6)]).toEqual([9, 9]);
    });
    it(`gives the reader the other table's results through a formula using INDIRECT, made ${readerFirst ? 'first' : 'second'}`, () => {
      // as above, with D1 = SUM(INDIRECT("C4:C5"))+1 = 9
      const { wb, s } = book({ B1: '1', C3: '=OFFSET(B1,0,0)*2+1', B4: '1', B5: '2', D1: '=SUM(INDIRECT("C4:C5"))+1', F1: '1', G3: '=INDIRECT("D1")', F4: '1', F5: '2' });
      wb.edit('table', () => s.setDataTables(readerFirst ? [a(), first()] : [first(), a()]));
      expect([s.value(3, 2), s.value(4, 2), s.value(0, 3)]).toEqual([3, 5, 9]);
      expect([s.value(3, 6), s.value(4, 6)]).toEqual([9, 9]);
    });
  }
});
