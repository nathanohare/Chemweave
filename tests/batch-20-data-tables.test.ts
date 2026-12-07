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
