// DUPLICATE reads the molecules of a block once and keeps them while the sheet is worked out.
// When INDIRECT or OFFSET is worked out again (after a data table fills its results, or because it
// was first worked out before the cell it reads), the molecules kept from before must not be read.

import { expect, it } from 'vitest';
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
