// Follow-up to coordinators #1228 ([C] batch 55, outside review on #321): in a What-If trial, an
// INDIRECT worked out again forgets the molecules DUPLICATE kept for the block holding it.
// Any SMILES reads as itself here (the same text is the same compound), so no chemistry engine is
// needed; the values are worked by hand from the formulas.
import { describe, expect, it } from 'vitest';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';
import { keyOf } from '../src/sheet/refs';
import type { MolProps } from '../src/sheet/properties';

const chem: ChemHost = {
  smiles: (text) => ({ smiles: text, inchikey: text }) as unknown as MolProps,
  structure: () => new CellError('#VALUE!'),
};

describe('What-If trial: DUPLICATE over a cell that reads through INDIRECT', () => {
  it('sees the INDIRECT cell\'s value for the value tried', () => {
    const wb = new Workbook();
    wb.chem = chem;
    const s = wb.sheet;
    wb.edit('Enter Formulas', () => {
      s.setInput(0, 4, '=INDIRECT("H9")'); // E1, typed before H9, so worked out before it
      s.setInput(1, 4, 'CC'); // E2
      s.setInput(0, 5, '=DUPLICATE(E2,E1:E2)'); // F1: E1 when E1 holds CC too
      s.setInput(0, 1, 'X'); // B1: the input cell
      s.setInput(8, 7, '=B1&"C"'); // H9: XC now, CC with B1 = C
    });
    expect(s.value(0, 4)).toBe('XC');
    const before = s.value(0, 5);
    expect(before).not.toBe('E1');
    // with B1 = C, E1 reads CC, the same as E2
    expect(wb.whatIf([{ s, key: keyOf(0, 1), value: 'C' }], () => [s.value(0, 4), s.value(0, 5)])).toEqual(['CC', 'E1']);
    expect(s.value(0, 5)).toEqual(before);
  });
});
