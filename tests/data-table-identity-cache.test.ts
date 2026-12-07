// DUPLICATE reads the molecules of a block once and keeps them while the sheet is worked out.
// When INDIRECT or OFFSET is worked out again (after a data table fills its results, or because it
// was first worked out before the cell it reads), the molecules kept from before must not be read.

import { expect, it, vi } from 'vitest';
import { newDataTableId } from '../src/sheet/what-if';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';
import type { MolProps } from '../src/sheet/properties';

// Any SMILES reads as itself (the same text is the same compound): no chemistry engine is needed
// to tell whether DUPLICATE sees the current value of a cell.
const chem: ChemHost = {
  smiles: (text) => ({ smiles: text, inchikey: text }) as unknown as MolProps,
  structure: () => new CellError('#VALUE!'),
};

it('DUPLICATE reads a data table result through INDIRECT after the table recalculates', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Data Table', () => {
    s.setInput(0, 0, '1'); // A1: the input cell
    s.setInput(2, 2, '=IF(A1=2,"CC","C")'); // C3: the table's formula
    s.setInput(3, 1, '2'); // B4: the value tried, so C4 shows "CC"
    s.setInput(0, 4, '=INDIRECT("C4")'); // E1
    s.setInput(1, 4, 'CC'); // E2
    s.setInput(0, 5, '=DUPLICATE(E2,E1:E2)'); // F1
    s.setInput(0, 6, '=DUPLICATE(C4,E1:E2)'); // G1 reads the result itself, so it is worked out first
    s.setDataTables([{ id: newDataTableId(), ref: { r1: 3, c1: 2, r2: 3, c2: 2 }, colInput: '=$A$1' }]);
  });
  expect(s.value(3, 2)).toBe('CC');
  expect(s.value(0, 4)).toBe('CC');
  // E1 now holds the same SMILES as E2
  expect(s.value(0, 5)).toBe('E1');
  expect(s.value(0, 6)).toBe('E1');
});

it('DUPLICATE reads a cell through INDIRECT that was worked out after it', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 4, '=INDIRECT("A5")'); // E1, worked out before A5 the first time
    s.setInput(4, 0, '="C"&"C"'); // A5: "CC"
    s.setInput(1, 4, 'CC'); // E2
    s.setInput(0, 5, '=DUPLICATE(E2,E1:E2)'); // F1
  });
  expect(s.value(0, 4)).toBe('CC');
  expect(s.value(0, 5)).toBe('E1');
});

it('DUPLICATE reads the cells an INDIRECT array spills into when only those changed', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 4, '=INDIRECT("A5:A6")'); // E1:E2, worked out before A6 the first time
    s.setInput(4, 0, 'C'); // A5: the array's first cell stays "C"
    s.setInput(5, 0, '="C"&"C"'); // A6: "CC"
    s.setInput(0, 6, 'CC'); // G1
    s.setInput(0, 5, '=DUPLICATE(G1,E1:E3)'); // F1
  });
  expect([s.value(0, 4), s.value(1, 4)]).toEqual(['C', 'CC']);
  expect(s.value(0, 5)).toBe('E2');
});

it('INDIRECT reads the cells an INDIRECT array spills into when only those changed', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 6, '=INDIRECT("E2")'); // G1, worked out before E1
    s.setInput(0, 4, '=INDIRECT("A5:A6")'); // E1:E2, worked out before A6 the first time
    s.setInput(4, 0, 'C'); // A5: the array's first cell stays "C"
    s.setInput(5, 0, '="C"&"C"'); // A6: "CC"
  });
  expect([s.value(0, 4), s.value(1, 4)]).toEqual(['C', 'CC']);
  expect(s.value(0, 6)).toBe('CC');
});

it('DUPLICATE of a cell INDIRECT reads from an INDIRECT array, when only its spilled cells changed', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 6, '=INDIRECT("E2")'); // G1, worked out before E1
    s.setInput(0, 4, '=INDIRECT("A5:A6")'); // E1:E2, worked out before A6 the first time
    s.setInput(4, 0, 'C'); // A5: the array's first cell stays "C"
    s.setInput(5, 0, '="C"&"C"'); // A6: "CC"
    s.setInput(1, 9, 'CC'); // J2
    s.setInput(0, 7, '=DUPLICATE(G1,J1:J2)'); // H1
  });
  expect(s.value(0, 6)).toBe('CC');
  expect(s.value(0, 7)).toBe('J2');
});

it('DUPLICATE reads the cells an OFFSET array spills into when only those changed', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 4, '=OFFSET(A5,0,0,2,1)'); // E1:E2, worked out before A6 the first time
    s.setInput(4, 0, 'C'); // A5: the array's first cell stays "C"
    s.setInput(5, 0, '="C"&"C"'); // A6: "CC"
    s.setInput(0, 6, 'CC'); // G1
    s.setInput(0, 5, '=DUPLICATE(G1,E1:E3)'); // F1
  });
  expect([s.value(0, 4), s.value(1, 4)]).toEqual(['C', 'CC']);
  expect(s.value(0, 5)).toBe('E2');
});

it('DUPLICATE sees the cells an array spills into while a value is tried, when the array grows', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 0, '1'); // A1: the cell tried
    s.setInput(0, 1, 'C'); // B1
    s.setInput(1, 1, 'N'); // B2
    s.setInput(2, 1, 'CC'); // B3
    s.setInput(0, 7, 'CC'); // H1
    s.setInput(1, 0, '=IF(A1>0,DUPLICATE(H1,E3:E4),"")'); // A2: reads E3:E4 before E1 is worked out
    s.setInput(0, 4, '=IF(A1=2,B1:B3,B1:B2)'); // E1: spills to E2, or to E3 when A1 is 2
    s.setInput(0, 6, '=E1&DUPLICATE(H1,E3:E4)'); // G1: reads E3:E4 after E1 is worked out
  });
  expect(s.value(1, 4)).toBe('N');
  const tried = wb.whatIf([{ s, key: 0, value: 2 }], () => s.value(0, 6));
  expect(tried).toBe('CE3');
});

// Work counted, not time: the stand-in counts how many cells DUPLICATE asks the molecule of.
function counting() {
  const seen = { smiles: 0 };
  const host: ChemHost = {
    smiles: (text) => { seen.smiles++; return ({ smiles: text, inchikey: text }) as unknown as MolProps; },
    structure: () => new CellError('#VALUE!'),
  };
  return { seen, host };
}

it('settling INDIRECT reads the molecules of a block once, not again after every DUPLICATE that changed', () => {
  const N = 60;
  const { seen, host } = counting();
  const wb = new Workbook();
  wb.chem = host;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    // E1:EN read A1:AN through INDIRECT before the formulas in A are worked out, so they settle later
    for (let r = 0; r < N; r++) s.setInput(r, 4, `=INDIRECT("A${r + 1}")`);
    for (let r = 0; r < N; r++) s.setInput(r, 0, `="${'C'.repeat(r + 1)}"&""`);
    // F1:FN: each changes once E has settled
    for (let r = 0; r < N; r++) s.setInput(r, 5, `=DUPLICATE(E${r + 1},E$1:E$${N})`);
  });
  expect(s.value(N - 1, 4)).toBe('C'.repeat(N));
  expect(s.value(N - 1, 5)).toBe('');
  seen.smiles = 0;
  wb.recalc();
  // each row asks for its own molecule; the block of N is read a few times at most (once per pass
  // in which E changed), not once for each of the N rows (N × N)
  expect(seen.smiles).toBeLessThan(8 * N);
});

it('settling INDIRECT keeps the running totals of columns that hold no formulas', () => {
  const N = 60;
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    for (let r = 0; r < N; r++) s.setInput(r, 0, String(r + 1)); // A: 1..N
    for (let r = 0; r < N; r++) s.setInput(r, 4, `=INDIRECT("C${r + 1}")`); // E reads C before C is worked out
    for (let r = 0; r < N; r++) s.setInput(r, 2, `=${r + 1}*2`); // C
    for (let r = 0; r < N; r++) s.setInput(r, 5, `=SUM(A$1:A${r + 1})+E${r + 1}`); // F: running sum, changes when E settles
  });
  // 1 + 2 + … + N = N(N+1)/2, plus 2N
  expect(s.value(N - 1, 5)).toBe((N * (N + 1)) / 2 + 2 * N);
  const forget = vi.spyOn(wb as unknown as { forgetRunningSums: () => void }, 'forgetRunningSums');
  wb.recalc();
  // a full recalculation forgets them once as it starts; settling must not forget them for every row that changed
  expect(forget.mock.calls.length).toBeLessThan(5);
});

it('arrays that spill elsewhere during a full recalculation keep the molecules DUPLICATE read', () => {
  const N = 60;
  const { seen, host } = counting();
  const wb = new Workbook();
  wb.chem = host;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    for (let r = 0; r < N; r++) s.setInput(r, 0, 'C'.repeat(r + 1)); // A: C, CC, CCC, …
    for (let r = 0; r < N; r++) {
      // an array spilling into K:L, then a DUPLICATE of the block A1:AN, row after row
      s.setInput(r, 10, `={${r},1}`);
      s.setInput(r, 5, `=DUPLICATE(A${r + 1},A$1:A$${N})`);
    }
  });
  expect(s.value(N - 1, 11)).toBe(1);
  expect(s.value(N - 1, 5)).toBe('');
  seen.smiles = 0;
  wb.recalc();
  expect(seen.smiles).toBeLessThan(4 * N);
});

it('DUPLICATE outside the formulas a trial works out again sees the cells an array now covers', () => {
  const wb = new Workbook();
  wb.chem = chem;
  const s = wb.sheet;
  wb.edit('Enter Formulas', () => {
    s.setInput(0, 0, '1'); // A1: the cell tried
    s.setInput(0, 1, 'C'); // B1
    s.setInput(1, 1, 'N'); // B2
    s.setInput(2, 1, 'CC'); // B3
    s.setInput(0, 7, 'CC'); // H1
    s.setInput(1, 0, '=IF(A1>0,DUPLICATE(H1,E3:E4),"")'); // A2: reads E3:E4 before E1 is worked out
    s.setInput(0, 4, '=IF(A1=2,B1:B3,B1:B2)'); // E1: spills to E2, or to E3 when A1 is 2
    s.setInput(0, 9, '=DUPLICATE(H1,E3:E4)'); // J1: doesn't read A1 or E1:E2
  });
  expect([s.value(1, 0), s.value(0, 9)]).toEqual(['', '']);
  const tried = wb.whatIf([{ s, key: 0, value: 2 }], () => [s.value(1, 0), s.value(0, 9)]);
  expect(tried).toEqual(['E3', 'E3']);
  // and everything is as it was after the trial
  expect([s.value(1, 0), s.value(0, 9), s.value(2, 4)]).toEqual(['', '', null]);
});
