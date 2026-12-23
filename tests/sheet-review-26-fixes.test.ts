// Regression tests for the 26 spreadsheet review fixes.

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS, parseCellRef, parseRange } from '../src/sheet/refs';
import { CellError, toNumber, Value } from '../src/sheet/values';
import { propertyValue, type MolProps } from '../src/sheet/properties';
import { formatValue } from '../src/sheet/numfmt';
import { fileFormula } from '../src/sheet/array-formulas';
import { renameInFormula } from '../src/sheet/names';
import { unitEntry } from '../src/sheet/units';
import { newValidation, listItems, passes, invalidCells } from '../src/sheet/validation';
import { layoutPivot, sourceOf, type PivotTable } from '../src/sheet/pivot';
import { placeProblem, writePivot } from '../src/sheet/pivot-sheet';
import { writeResult } from '../src/sheet/query-sheet';
import type { QTable, Query } from '../src/sheet/query';
import { textToColumns, textToColumnsOverwrites, removeDuplicates } from '../src/sheet/data-tools';
import { solve, type Problem } from '../src/sheet/solver';
import { zTest } from '../src/sheet/analysis-tools';
import { tInv, normTail } from '../src/sheet/stats';
import { fitPoints, fitAt } from '../src/sheet/fit';
import { formulaDateFormat, dateSerial } from '../src/sheet/dates';
import { cellMarks } from '../src/sheet/print-marks';
import { SPARK_DEFAULTS, SPARK_MAX_CELLS, sparkValues } from '../src/sheet/sparklines';
import { readsAsFormula, formulaWithCharge } from '../src/sheet/isotopes';
import { hammettValue } from '../src/sheet/hammett-fn';
import { H_ROW } from '../src/chem/hammett-match';
import { HAMMETT } from '../src/kb/hammett';

function calc(cells: Record<string, string>, check: string): Value {
  const wb = new Workbook();
  wb.edit('type', () => {
    for (const [ref, text] of Object.entries(cells)) {
      const r = parseCellRef(ref)!;
      wb.sheet.setInput(r.row, r.col, text);
    }
  });
  const target = parseCellRef(check)!;
  return wb.sheet.value(target.row, target.col);
}

function errCode(v: Value): string | Value {
  return v instanceof CellError ? v.code : v;
}

// Methane (CH4) and ethanol (C2H6O) monoisotopic masses from AME2020 / IUPAC atomic masses:
// C = 12.000000 u, H = 1.007825032 u, O = 15.99491462 u -> CH4 = 16.031300128 u, C2H6O = 46.041864812 u.
const METHANE: MolProps = {
  formula: 'CH4', mw: 16.043, exact: 16.031300128, charge: 0, smiles: 'C',
  inchikey: 'VNWKTOKETHGBQD-UHFFFAOYSA-N', clogp: 0.64, tpsa: 0, hbd: 0, hba: 0, rotb: 0,
};
const ETHANOL: MolProps = {
  formula: 'C2H6O', mw: 46.069, exact: 46.041864812, charge: 0, smiles: 'CCO',
  inchikey: 'LFQSCWFLJHTTHZ-UHFFFAOYSA-N', clogp: -0.001, tpsa: 20.23, hbd: 1, hba: 1, rotb: 0,
};
const WILDCARD_MOL: MolProps = {
  ...METHANE, formula: 'CH3', smiles: 'C*', unknownAtoms: true,
};

describe('1. Column/row bounds prevent wrapping past XFD into column A of the next row', () => {
  it('ignores out-of-bounds setCell/cell/value and stops textToColumns at XFD', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('bounds', () => {
      s.setCell(0, MAX_COLS, { input: 'wrapped' });
      s.setCell(MAX_ROWS, 0, { input: 'past-bottom' });
      s.setInput(0, MAX_COLS - 1, 'a,b,c');
    });
    // writing at col MAX_COLS must not land on A2 (row 1, col 0)
    expect(s.cell(1, 0)).toBeUndefined();
    expect(s.value(1, 0)).toBeNull();
    expect(s.cell(0, MAX_COLS)).toBeUndefined();
    // textToColumns starting at XFD1 must not wrap into A2 or B2
    const R = { r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 };
    expect(textToColumnsOverwrites(s, R, { mode: 'delimited', delimiters: ',' })).toBe(0);
    let width = 0;
    wb.edit('split', () => { width = textToColumns(s, R, { mode: 'delimited', delimiters: ',' }); });
    expect(width).toBe(1);
    expect(s.value(0, MAX_COLS - 1)).toBe('a');
    expect(s.cell(1, 0)).toBeUndefined();
    expect(s.cell(1, 1)).toBeUndefined();
  });

  it('rejects a PivotTable that extends past MAX_COLS', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('data', () => {
      s.setInput(0, 0, 'Cat'); s.setInput(0, 1, 'Val');
      s.setInput(1, 0, 'A'); s.setInput(1, 1, '10');
    });
    const pt: PivotTable = {
      id: 1, name: 'PivotTable1', source: '=Sheet1!$A$1:$B$2',
      at: { row: 0, col: MAX_COLS - 1 }, rows: ['Cat'], cols: [],
      values: [{ field: 'Val', fn: 'sum' }], filters: [], hidden: {},
      layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    const prob = placeProblem(s, pt, { r1: 0, c1: MAX_COLS - 1, r2: 2, c2: MAX_COLS });
    expect(prob).not.toBeNull();
    let res: PivotTable | string = '';
    wb.edit('pivot', () => { res = writePivot(s, pt); });
    expect(typeof res).toBe('string');
    expect(s.cell(1, 0)?.input).toBe('A');
  });
});

describe('2. Query refresh reads moved hand-added column header from pre-refresh value', () => {
  it('does not rename a moved hand-added column using stale cell values, and catches real clashes', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const q: Query = { id: 1, name: 'Q', source: { kind: 'text', file: 'a.csv', delimiter: ',' }, steps: [], table: null };
    const initial: QTable = { cols: ['ID', 'Extra', 'SMILES'], types: ['text', 'text', 'text'], rows: [['1', 'x', 'CCO']] };
    const first = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, initial, null, q));
    q.table = first.table.name;
    q.loaded = first.cols;
    // add a hand-added column "Notes" at col D (3), extending the table
    wb.edit('Add col', () => {
      s.setInput(0, 3, 'Notes');
      s.setInput(1, 3, 'mine');
      s.setTables([{ ...s.tables[0], range: { r1: 0, c1: 0, r2: 1, c2: 3 } }]);
    });
    // refresh drops 'Extra', shifting 'SMILES' to B and 'Notes' to C (where stale s.value was 'SMILES')
    const next: QTable = { cols: ['ID', 'SMILES'], types: ['text', 'text'], rows: [['1', 'CCO']] };
    const second = wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, next, s.tables[0], q));
    q.loaded = second.cols;
    expect([s.value(0, 0), s.value(0, 1), s.value(0, 2)]).toEqual(['ID', 'SMILES', 'Notes']);
    // refresh re-adds 'Extra' and adds a query column named 'Notes', shifting hand-added 'Notes' to D (stale null)
    const clash: QTable = { cols: ['ID', 'Extra', 'SMILES', 'Notes'], types: ['text', 'text', 'text', 'text'], rows: [['1', 'x', 'CCO', 'q']] };
    wb.edit('Refresh2', () => writeResult(s, { row: 0, col: 0 }, clash, s.tables[0], q));
    expect([s.value(0, 0), s.value(0, 1), s.value(0, 2), s.value(0, 3), s.value(0, 4)]).toEqual(['ID', 'Extra', 'SMILES', 'Notes2', 'Notes']);
  });
});

describe('3. Remove Duplicates distinguishes case-different ion, complex, and hydrate formulas', () => {
  it('keeps CO+/Co+, CO2+/Co2+, [CO(NH3)6]3+/[Co(NH3)6]3+, and COCl2·6H2O/CoCl2·6H2O apart', () => {
    // IUPAC Nomenclature of Inorganic Chemistry 2005 (Red Book), IR-3.1: Co is cobalt, CO is carbon monoxide.
    const wb = new Workbook();
    const s = wb.sheet;
    const rows = ['Formula', 'CO+', 'Co+', 'CO2+', 'Co2+', 'CO 2+', 'Co 2+', '[CO(NH3)6]3+', '[Co(NH3)6]3+', 'COCl2·6H2O', 'CoCl2·6H2O', 'Co+'];
    wb.edit('Type', () => rows.forEach((v, i) => s.setInput(i, 0, v)));
    let got = { removed: 0, kept: 0 };
    wb.edit('Dedup', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: rows.length - 1, c2: 0 }, [0], true); });
    expect(got).toEqual({ removed: 1, kept: 10 });
  });
});

describe('4, 5, 6. HRMS missing-atom loss, unknownAtoms refusal, and extra-arg error propagation', () => {
  it('returns #VALUE! when an adduct removes atoms the molecule lacks', () => {
    // CH4 has no O atoms, so [M+H-H2O]+ is impossible.
    const v = propertyValue('HRMS', METHANE, ['[M+H-H2O]+']);
    expect(errCode(v)).toBe('#VALUE!');
    // ethanol (C2H6O) losing H2O gives [C2H5]+ (exact mass 2*12 + 5*1.007825032 - 0.00054858 = 29.038577 u, AME2020)
    const ok = propertyValue('HRMS', ETHANOL, ['[M+H-H2O]+']);
    expect(typeof ok).toBe('number');
    expect(ok as number).toBeCloseTo(29.0386, 4);
  });

  it('refuses FORMULA, MW, EXACTMASS, and HRMS for structures with unknown/wildcard atoms', () => {
    for (const fn of ['FORMULA', 'MW', 'EXACTMASS', 'HRMS']) {
      expect(errCode(propertyValue(fn, WILDCARD_MOL))).toBe('#VALUE!');
    }
  });

  it('propagates errors (including #BUSY! and #DIV/0!) in the second argument of HRMS', () => {
    const charged: MolProps = { ...METHANE, formula: 'CH5+', charge: 1 };
    expect(errCode(propertyValue('HRMS', charged, [new CellError('#BUSY!')]))).toBe('#BUSY!');
    expect(errCode(propertyValue('HRMS', METHANE, [new CellError('#DIV/0!')]))).toBe('#DIV/0!');
    const wb = new Workbook();
    wb.chem = { structure: () => METHANE, smiles: () => METHANE };
    wb.edit('hrms', () => {
      wb.sheet.setInput(0, 0, '=1/0');
      wb.sheet.setInput(0, 1, '=HRMS("C", A1)');
    });
    expect(errCode(wb.sheet.value(0, 1))).toBe('#DIV/0!');
  });
});

describe('7. SUBTOTAL on single-cell references and wrapped nested subtotals', () => {
  it('ignores text, skips hidden rows, and skips nested SUBTOTALs inside outer functions', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('setup', () => {
      s.setInput(0, 0, 'text');
      s.setInput(1, 0, '10');
      s.setInput(2, 0, '=ROUND(SUBTOTAL(9, A2:A2), 0)');
      s.setRowHidden(1, true);
      s.setInput(0, 1, '=SUBTOTAL(9, A1)');
      s.setInput(1, 1, '=SUBTOTAL(109, A2)');
      s.setInput(2, 1, '=SUBTOTAL(9, A3)');
      s.setInput(3, 1, '=SUBTOTAL(9, A2:A3)');
    });
    expect(s.value(0, 1)).toBe(0);
    expect(s.value(1, 1)).toBe(0);
    expect(s.value(2, 1)).toBe(0);
    expect(s.value(3, 1)).toBe(10);
  });
});

describe('8 & 26. formatNumber large values / >100 decimals and ROUND / PERCENTRANK large digits', () => {
  it('formats |x| >= 1e21 without exponential garbage and clamps >100 decimal placeholders', () => {
    expect(formatValue(1e21, '0').text).toBe('1' + '0'.repeat(21));
    expect(formatValue(1e21, '#,##0.00').text).toBe('1,000,000,000,000,000,000,000.00');
    expect(() => formatValue(1.5, '0.' + '0'.repeat(120))).not.toThrow();
    expect(formatValue(1.5, '0.' + '0'.repeat(120)).text.startsWith('1.5')).toBe(true);
  });

  it('returns x for ROUND/ROUNDUP/ROUNDDOWN and PERCENTRANK with digits > 308', () => {
    expect(calc({ A1: '=ROUND(12.345, 309)' }, 'A1')).toBe(12.345);
    expect(calc({ A1: '=ROUND(1e307, 2)' }, 'A1')).toBe(1e307);
    expect(calc({ A1: '=ROUND(123, -400)' }, 'A1')).toBe(0);
    expect(calc({ A1: '1', A2: '2', A3: '3', B1: '=PERCENTRANK.INC(A1:A3, 2, 309)' }, 'B1')).toBe(0.5);
  });
});

describe('9. Non-finite intermediates caught by IFERROR and empty text in arithmetic gives #VALUE!', () => {
  it('catches EXP(1000) and overflow arithmetic in IFERROR, and rejects empty text in arithmetic', () => {
    expect(calc({ A1: '=IFERROR(EXP(1000), "overflow")' }, 'A1')).toBe('overflow');
    expect(calc({ A1: '=IFERROR(1e308 * 10, "overflow")' }, 'A1')).toBe('overflow');
    expect(calc({ A1: '=ISERROR(EXP(1000))' }, 'A1')).toBe(true);
    expect(errCode(toNumber(''))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=-""' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=""+1' }, 'A1'))).toBe('#VALUE!');
    expect(calc({ A1: '=ROUND(2.5,)' }, 'A1')).toBe(3);
  });
});

describe('10. Formula round-trip: lifted lookups, @ on full operands, LET-scoped renameInFormula', () => {
  it('lifts VLOOKUP, XLOOKUP, and MATCH over array lookup values', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('lookup', () => {
      s.setInput(0, 0, 'a'); s.setInput(0, 1, '10');
      s.setInput(1, 0, 'b'); s.setInput(1, 1, '20');
      s.setInput(0, 2, 'b'); s.setInput(1, 2, 'a');
      s.setInput(0, 3, '=VLOOKUP(C1:C2, A1:B2, 2, FALSE)');
      s.setInput(0, 4, '=XLOOKUP(C1:C2, A1:A2, B1:B2)');
      s.setInput(0, 5, '=MATCH(C1:C2, A1:A2, 0)');
    });
    expect([s.value(0, 3), s.value(1, 3)]).toEqual([20, 10]);
    expect([s.value(0, 4), s.value(1, 4)]).toEqual([20, 10]);
    expect([s.value(0, 5), s.value(1, 5)]).toEqual([2, 1]);
  });

  it('wraps complete operands after @ in fileFormula', () => {
    expect(fileFormula('=@{1,2}', true)).toBe('_xlfn.SINGLE({1,2})');
    expect(fileFormula('=@-A1:A3', true)).toBe('_xlfn.SINGLE(-A1:A3)');
    // (@ takes the range alone and % is worked out after it: @A1:A3% is one cell of the range, over 100)
    expect(fileFormula('=@A1:A3%', true)).toBe('_xlfn.SINGLE(A1:A3)%');
  });

  it('does not rename LET- or LAMBDA-bound names in renameInFormula', () => {
    expect(renameInFormula('=LET(x, x + 1, x * 2)', 'x', 'y')).toBe('=LET(x, y + 1, x * 2)');
    expect(renameInFormula('=LET(x, 1, x) + x', 'x', 'y')).toBe('=LET(x, 1, x) + y');
    expect(renameInFormula('=LAMBDA(x, x + 1)(x)', 'x', 'y')).toBe('=LAMBDA(x, x + 1)(y)');
  });
});

describe('11. Typing a MORE unit (mM, L, g) into a cell formatted in that unit stores a number', () => {
  it('stores numeric values for 5 mM, 2.5 L, and 5 g so SUM includes them', () => {
    expect(unitEntry('5 mM', '0.00" mM";"−"0.00" mM"')).toEqual({ input: '5' });
    expect(unitEntry('2.5 L', '0.0" L"')).toEqual({ input: '2.5' });
    expect(unitEntry('5 g', '0.00" g"')).toEqual({ input: '5' });
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('units', () => {
      s.patchStyle({ r1: 0, c1: 0, r2: 1, c2: 0 }, { numFmt: '0.00" mM";"−"0.00" mM"' });
      s.setInput(0, 0, '5 mM');
      s.setInput(1, 0, '10 mM');
      s.setInput(2, 0, '=SUM(A1:A2)');
    });
    expect(s.value(0, 0)).toBe(5);
    expect(s.value(2, 0)).toBe(15);
  });
});

describe('12. COUNTIF/SUMIF criteria do not strip units from text', () => {
  it('does not match "5 µL" against criteria "5 mL"', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('crit', () => {
      s.setInput(0, 0, "'5 mL"); s.setInput(0, 1, '10');
      s.setInput(1, 0, "'5 µL"); s.setInput(1, 1, '20');
      s.setInput(0, 2, '=COUNTIF(A1:A2, "5 mL")');
      s.setInput(1, 2, '=SUMIF(A1:A2, "5 mL", B1:B2)');
    });
    expect(s.value(0, 2)).toBe(1);
    expect(s.value(1, 2)).toBe(10);
  });
});

describe('13. List data validation shifts relative refs and formulas per cell', () => {
  it('evaluates =INDIRECT(A2) and relative range sources per target cell', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('setup', () => {
      s.setInput(0, 3, 'THF'); s.setInput(1, 3, 'DMF');
      s.setInput(0, 4, 'MeOH'); s.setInput(1, 4, 'EtOH');
      s.setInput(1, 0, 'D1:D2');
      s.setInput(2, 0, 'E1:E2');
      s.setInput(1, 1, 'THF');
      s.setInput(2, 1, 'THF'); // invalid for B3, which expects E1:E2
    });
    const host = wb.validationHost(s);
    const ind = newValidation([parseRange('B2:B3')!], { kind: 'list', value1: '=INDIRECT(A2)' });
    expect(listItems(ind, s, host, 1, 1)).toEqual(['THF', 'DMF']);
    expect(listItems(ind, s, host, 2, 1)).toEqual(['MeOH', 'EtOH']);
    expect(passes(ind, 'THF', 'THF', s, host, 1, 1)).toBe(true);
    expect(passes(ind, 'THF', 'THF', s, host, 2, 1)).toBe(false);
    expect(passes(ind, 'MeOH', 'MeOH', s, host, 2, 1)).toBe(true);
    wb.edit('val', () => s.setValidations([ind]));
    expect(invalidCells(s, host)).toEqual([{ row: 2, col: 1 }]);

    const rel = newValidation([parseRange('B2:B3')!], { kind: 'list', value1: '=D1:E1' });
    expect(listItems(rel, s, host, 1, 1)).toEqual(['THF', 'MeOH']);
    expect(listItems(rel, s, host, 2, 1)).toEqual(['DMF', 'EtOH']);
  });
});

describe('14. Pivot % of Grand Total/Row/Col caches base totals', () => {
  it('computes exact percentages across row, column, and grand total modes', () => {
    const rows: Value[][] = [['Row', 'Col', 'Val']];
    for (let i = 0; i < 40; i++) rows.push([`R${i % 10}`, `C${i % 4}`, i + 1]);
    const src = sourceOf(rows);
    if (typeof src === 'string') throw new Error(src);
    for (const showAs of ['percentOfTotal', 'percentOfRow', 'percentOfCol'] as const) {
      const pt: PivotTable = {
        id: 1, name: 'P', source: '=Sheet1!$A$1:$C$41', at: { row: 0, col: 0 },
        rows: ['Row'], cols: ['Col'], values: [{ field: 'Val', fn: 'sum', showAs }],
        filters: [], hidden: {}, layout: 'compact', subtotals: false, grandRows: true, grandCols: true,
      };
      const rep = layoutPivot(pt, src);
      if (typeof rep === 'string') throw new Error(rep);
      const grandCell = rep.cells[rep.cells.length - 1][rep.cells[rep.cells.length - 1].length - 1];
      expect(grandCell).toBeCloseTo(1, 12);
    }
  });
});

describe('15. GRG handles domain boundary NaN gradients', () => {
  const baseProblem = (x0: number[], fn: (x: number) => number): Problem => ({
    n: 1, x0, lower: [-Infinity], upper: [Infinity], integer: [false], allDifferent: [], limits: [],
    evaluate: (x) => ({ f: fn(x[0]), g: [] }),
    precision: 1e-6, intTolerance: 0.01, convergence: 1e-4,
    deadline: Date.now() + 5000, maxEvaluations: 5000, population: 20, seed: 1,
  });

  it('uses one-sided differences to move away from a domain boundary toward the optimum', () => {
    // minimize (sqrt(x - 1) - 2)^2 starting at x = 1; optimum is x = 5, f = 0
    const res = solve(baseProblem([1], (x) => (x < 1 ? NaN : (Math.sqrt(x - 1) - 2) ** 2)), 'grg');
    expect(res.status).toBe('optimal');
    expect(res.x[0]).toBeCloseTo(5, 3);
  });

  it('reports error rather than optimal when neither side has a finite gradient', () => {
    const res = solve(baseProblem([1], (x) => (x === 1 ? 0 : NaN)), 'grg');
    expect(res.status).toBe('error');
  });
});

describe('16 & 17. Normal tail in z-Test and T.INV far into the tail', () => {
  it('computes non-zero z-Test p-values at z = 10', () => {
    // Standard normal upper tail at z = 10 is erfc(10/sqrt(2))/2 ≈ 7.619853024160527e-24 (NIST DLMF 7.12).
    expect(Math.abs(normTail(10) / 7.619853024160527e-24 - 1)).toBeLessThan(1e-6);
    const out = zTest({ label: 'A', values: [10] }, { label: 'B', values: [0] }, 0.5, 0.5, 0, 0.05);
    if (typeof out === 'string') throw new Error(out);
    const oneTail = out.cells[8][1] as number;
    const twoTail = out.cells[10][1] as number;
    expect(oneTail).toBeGreaterThan(7e-24);
    expect(oneTail).toBeLessThan(8e-24);
    expect(twoTail).toBe(2 * oneTail);
  });

  it('does not truncate T.INV(1e-15, 1) at -1e12', () => {
    // Cauchy quantile: -cot(pi * p) = -1 / tan(pi * 1e-15) ≈ -3.18309886e14.
    const q = tInv(1e-15, 1);
    expect(q).toBeLessThan(-3e14);
    expect(q).toBeGreaterThan(-3.3e14);
  });
});

describe('18. Direct binary search in XMATCH / VLOOKUP with mixed kinds', () => {
  it('matches ascending and descending sorted data with interleaved text/blanks', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('lookup', () => {
      ['10', 'skip', '20', '', '30', '40'].forEach((v, i) => s.setInput(i, 0, v));
      s.setInput(0, 1, '=XMATCH(25, A1:A6, -1, 2)');
      s.setInput(1, 1, '=XMATCH(25, A1:A6, 1, 2)');
      s.setInput(2, 1, '=XMATCH(30, A1:A6, 0, 2)');
      s.setInput(3, 1, '=VLOOKUP(25, A1:A6, 1, TRUE)');
    });
    expect([s.value(0, 1), s.value(1, 1), s.value(2, 1), s.value(3, 1)]).toEqual([3, 5, 5, 20]);
  });
});

describe('19. Exponential and power fits do not underflow for large x', () => {
  it('evaluates exponential and power fits accurately at Excel serial date x values', () => {
    const expFit = fitPoints('exp', [45000, 45001, 45002, 45003], [10, 20, 40, 80]);
    expect(expFit).not.toBeNull();
    expect(fitAt(expFit!, 45000)).toBeCloseTo(10, 8);
    expect(fitAt(expFit!, 45003)).toBeCloseTo(80, 8);

    // exact power-law data, y = 3·x², so the least-squares line through (ln x, ln y) passes through
    // every point and the fit gives back the formula's own values: 3·1000² = 3 000 000 and
    // 3·1002² = 3 012 012 (hand-worked); compared relative to their size
    const powFit = fitPoints('power', [1000, 1001, 1002], [3e6, 3 * 1001 ** 2, 3 * 1002 ** 2]);
    expect(powFit).not.toBeNull();
    expect(fitAt(powFit!, 1000) / 3e6).toBeCloseTo(1, 9);
    expect(fitAt(powFit!, 1002) / 3012012).toBeCloseTo(1, 9);
    expect(powFit!.coef[1]).toBeCloseTo(2, 6);
  });
});

describe('20. PERCENTRANK interpolates from the first duplicate', () => {
  it('matches Excel for {1,1,1,10} at x=2', () => {
    const cells = { A1: '1', A2: '1', A3: '1', A4: '10', B1: '=PERCENTRANK.INC(A1:A4, 2)', B2: '=PERCENTRANK.EXC(A1:A4, 2)' };
    expect(calc(cells, 'B1')).toBe(0.111);
    expect(calc(cells, 'B2')).toBe(0.266);
  });
});

describe('21 & 22. formulaDateFormat and DATE out-of-range years', () => {
  it('gives a date format only when the entire formula is the date/time call', () => {
    expect(formulaDateFormat('=TODAY()')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=DATE(2026,10,22)')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=TODAY()-A1')).toBeUndefined();
    expect(formulaDateFormat('=DATE(2026,10,22)-DATE(2026,1,1)')).toBeUndefined();
    expect(formulaDateFormat('=NOW()-A1')).toBeUndefined();
  });

  it('returns null/#NUM! when negative months push year into 0..99', () => {
    expect(dateSerial(1900, -22000, 1)).toBeNull();
    expect(errCode(calc({ A1: '=DATE(1900, -22000, 1)' }, 'A1'))).toBe('#NUM!');
    // DATE(1900, 0, 32) rolls forward from Dec 1899 into 1 Jan 1900 (serial 1)
    expect(calc({ A1: '=DATE(1900, 0, 32)' }, 'A1')).toBe(1);
  });
});

describe('23. Sparkline data iteration clamps to used sheet bounds', () => {
  it('renders a sparkline with a full-sheet data range without hanging', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('spark', () => {
      s.setInput(0, 0, '1'); s.setInput(0, 1, '3'); s.setInput(0, 2, '2');
      s.setSparklines([{
        id: 1, kind: 'line', ...SPARK_DEFAULTS,
        items: [{ row: 0, col: 4, data: 'A1:XFD1048576' }],
      }]);
    });
    const svg = cellMarks(s, 0, 4, 80, 20);
    expect(svg).toContain('<polyline');
  });
});

describe('24. readsAsFormula and formulaWithCharge reject unsigned trailing digits', () => {
  it('rejects "H2O 2" while still accepting "C4H12N2 2+"', () => {
    expect(readsAsFormula('H2O 2')).toBe(false);
    expect(formulaWithCharge('H2O 2')).toBeNull();
    expect(readsAsFormula('C4H12N2 2+')).toBe(true);
    expect(formulaWithCharge('C4H12N2 2+')?.charge).toBe(2);
  });
});

describe('25. Hammett ΣF/ΣR skips unsubstituted * (H) sites alongside real groups', () => {
  it('returns F(NO2) = 0.65 (not 0.68) when another * site is unsubstituted H', () => {
    // Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I: NO2 has F = 0.65, R = 0.13; H has F = 0.03, R = 0.00.
    const no2 = HAMMETT.findIndex((h) => h.group === 'NO2');
    const sites = [
      { place: 'meta' as const, row: H_ROW, smiles: '' },
      { place: 'para' as const, row: no2, smiles: '[*][N+](=O)[O-]' },
    ];
    expect(hammettValue({ sites }, 'F')).toBe(0.65);
    expect(hammettValue({ sites }, 'R')).toBe(0.13);
    // a ring with only unsubstituted H still returns H's Table I value once (0.03, not 0.06)
    expect(hammettValue({ sites: [{ place: 'meta', row: H_ROW, smiles: '' }, { place: 'para', row: H_ROW, smiles: '' }] }, 'F')).toBe(0.03);
  });
});

// Repairs after the Claude review round of the patch above (each failed on the patch before the repair).
describe('Review repairs: omitted arguments, date sums, sparkline gaps, list caching, long text', () => {
  it('still reads an argument left empty as 0 while empty text in arithmetic is #VALUE!', () => {
    // Excel reads an argument left empty after a comma as 0: MOD(5,) divides by 0 (#DIV/0!, Microsoft's
    // MOD page: "If divisor is 0, MOD returns the #DIV/0! error value"), POWER(2,) is 2^0 = 1, and
    // NPV(0.1,100,,200) = 100/1.1 + 0/1.1^2 + 200/1.1^3 = 90.909091 + 0 + 150.262960 = 241.172051 (hand-worked)
    expect(errCode(calc({ A1: '=MOD(5,)' }, 'A1'))).toBe('#DIV/0!');
    expect(calc({ A1: '=POWER(2,)' }, 'A1')).toBe(1);
    expect(calc({ A1: '=NPV(0.1,100,,200)' }, 'A1') as number).toBeCloseTo(241.172051, 6);
    expect(calc({ A1: '10', A2: '20', B1: '=SUM(A1,,A2)' }, 'B1')).toBe(30);
    // Microsoft's IF page: with value_if_true left empty (only a comma after the test), IF returns 0
    expect(calc({ A1: '=IF(TRUE,,1)' }, 'A1')).toBe(0);
    expect(calc({ A1: '=IF(TRUE,,1)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=IF(FALSE,1,)' }, 'A1')).toBe(0);
    // text that is empty, or only spaces, is not a number to an operator (Excel: =""+1 and =" "*2 are #VALUE!)
    expect(errCode(calc({ A1: '=""+1' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=" "*2' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=-""' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=""', B1: '=A1+1' }, 'B1'))).toBe('#VALUE!');
  });

  it('turns a written "" away in a function that wants a number, while a slot left empty is 0', () => {
    // Excel: a text argument that is not a number gives #VALUE! (Microsoft's "How to correct a #VALUE!
    // error" page); "" typed into the formula, or given by a cell holding ="", is such text
    expect(errCode(calc({ A1: '=SUM("")' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=ABS("")' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=SQRT("")' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=MIN("",5)' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=ROUND("",1)' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=MOD(5,"")' }, 'A1'))).toBe('#VALUE!');
    expect(errCode(calc({ A1: '=""', B1: '=ABS(A1)' }, 'B1'))).toBe('#VALUE!');
    // ...and an argument left empty is 0: ROUND(,1) rounds 0; LOG(,10) is a
    // logarithm of 0 (#NUM!, Microsoft's LOG page: the number must be positive); COMBIN(4,) = 4C0 = 1
    expect(calc({ A1: '=ROUND(,1)' }, 'A1')).toBe(0);
    expect(errCode(calc({ A1: '=LOG(,10)' }, 'A1'))).toBe('#NUM!');
    expect(calc({ A1: '=COMBIN(4,)' }, 'A1')).toBe(1);
    // SUBTOTAL passes its own slots on: 9 adds A1 and A2, the empty slot between them 0 (10 + 0 + 20 = 30)
    expect(calc({ A1: '10', A2: '20', B1: '=SUBTOTAL(9,A1,,A2)' }, 'B1')).toBe(30);
  });

  it('gives 0 for a value left empty in CHOOSE, IFERROR, IFNA, IFS, SWITCH and LET', () => {
    // as IF does (Microsoft's IF page: a value left empty after its comma is 0), the value given back
    // from an empty slot is 0, so adding 1 gives 1
    expect(calc({ A1: '=CHOOSE(1,,5)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=CHOOSE(1,,5)' }, 'A1')).toBe(0);
    expect(calc({ A1: '=IFERROR(1/0,)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=IFNA(NA(),)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=IFS(TRUE,)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=SWITCH(1,1,)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=SWITCH(2,1,5,)+1' }, 'A1')).toBe(1);
    expect(calc({ A1: '=LET(x,,x+1)' }, 'A1')).toBe(1);
    // a written "" is still text: =CHOOSE(1,"",5)+1 is ""+1, #VALUE!
    expect(errCode(calc({ A1: '=CHOOSE(1,"",5)+1' }, 'A1'))).toBe('#VALUE!');
  });

  it('keeps a date format for a date plus or minus a number of days', () => {
    // Microsoft's TODAY page: "=TODAY()+5 Returns the current date plus 5 days" (shown as a date)
    expect(formulaDateFormat('=TODAY()+30')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=TODAY() - 7')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=DATE(2026,1,1)+30')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=NOW()+0.5')).toBe('m/d/yyyy h:mm');
    expect(formulaDateFormat('=TODAY()-A1')).toBeUndefined();
    expect(formulaDateFormat('=TODAY()-DATE(2026,1,1)')).toBeUndefined();
  });

  it('keeps a date format for a date plus any number of days, in either order', () => {
    // Microsoft's TODAY page: "=TODAY()+5 Returns the current date plus 5 days"; adding days to a date in
    // either order, or as a sum worked out (7*2) or a cell holding a count of days, still gives a date
    expect(formulaDateFormat('=30+TODAY()')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=TODAY()+7*2')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=TODAY()+A1')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=(TODAY()+7)')).toBe('m/d/yyyy');
    expect(formulaDateFormat('=TODAY()-ROUND(3.2,0)')).toBe('m/d/yyyy');
    // a date taken from a date, a date used another way, or a cell taken away is not given a date format
    expect(formulaDateFormat('=TODAY()-SUM(A1:A2)')).toBeUndefined();
    expect(formulaDateFormat('=TODAY()*2')).toBeUndefined();
    expect(formulaDateFormat('=YEAR(TODAY())')).toBeUndefined();
    expect(formulaDateFormat('=-TODAY()')).toBeUndefined();
    expect(formulaDateFormat('=TODAY()&"x"')).toBeUndefined();
    expect(formulaDateFormat('=EDATE(A1,1)')).toBeUndefined();
  });

  it('keeps the empty cells at the end of a sparkline\'s range as gaps', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('spark', () => {
      s.setInput(0, 0, '1'); s.setInput(0, 1, '3'); s.setInput(0, 2, '2'); s.setInput(0, 3, '5'); s.setInput(0, 4, '4');
    });
    // A1:J1 is ten cells, five of them empty: ten points, the last five gaps
    expect(sparkValues(s, parseRange('A1:J1')!, false)).toEqual([1, 3, 2, 5, 4, null, null, null, null, null]);
    wb.edit('spark', () => s.setSparklines([{ id: 1, kind: 'line', ...SPARK_DEFAULTS, items: [{ row: 2, col: 0, data: 'A1:J1' }] }]));
    // drawn 80 px wide (78 inside), the 5th of 10 evenly spaced points is at 4/9 of 78 = 34.7 px, not at the right edge
    const svg = cellMarks(s, 2, 0, 80, 20);
    const xs = [...svg.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(xs.length).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(40);
    // a whole-sheet range is cut to the cells in use
    expect(sparkValues(s, parseRange('A1:XFD1048576')!, false)).toEqual([1, 3, 2, 5, 4]);
  });

  it('looks at no more than 10,000 cells for a sparkline, hidden ones counted', () => {
    expect(SPARK_MAX_CELLS).toBe(10_000);
    const empty = { lastRow: 0, lastCol: 0, hiddenRows: new Set<number>(), hiddenCols: new Set<number>(), values: new Map<number, unknown>() };
    // a range of exactly 10,000 cells keeps its empty cells as gaps; one cell more is cut to the cells in use
    expect(sparkValues(empty, parseRange('A1:A10000')!, false).length).toBe(10_000);
    expect(sparkValues(empty, parseRange('A1:A10001')!, false).length).toBe(1);
    // a sheet in use to its last cell charts no more than 10,000 values
    const full = { ...empty, lastRow: 1048575, lastCol: 16383 };
    expect(sparkValues(full, parseRange('A1:XFD1048576')!, false).length).toBe(10_000);
    // hidden rows count toward the 10,000 cells looked at, so a sheet hidden almost to its end can't run on
    let asked = 0;
    const hidden = { ...full, hiddenRows: { has: (r: number) => { asked++; return r < 1048575; } } };
    expect(sparkValues(hidden, parseRange('A1:A1048576')!, false)).toEqual([]);
    expect(asked).toBeLessThanOrEqual(10_000);
  });

  it('reads a defined-name list once for every cell it covers', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('setup', () => {
      s.setInput(0, 7, 'THF'); s.setInput(1, 7, 'DMF');
      for (let r = 0; r < 40; r++) s.setInput(r, 1, r % 2 ? 'DMF' : 'THF');
      s.setInput(5, 1, 'MeOH');
    });
    wb.edit('name', () => wb.setNames([...wb.names, { name: 'Solvents', formula: '=Sheet1!$H$1:$H$2' }] as never));
    const real = wb.validationHost(s);
    let calls = 0;
    const host = { ...real, formulaArg: (f: string, home: { row: number; col: number }, row?: number, col?: number) => { calls++; return real.formulaArg!(f, home, row, col); } };
    const rule = newValidation([parseRange('B1:B40')!], { kind: 'list', value1: '=Solvents' });
    wb.edit('val', () => s.setValidations([rule]));
    expect(invalidCells(s, host)).toEqual([{ row: 5, col: 1 }]);
    expect(calls).toBe(1);
  });

  it('reads a defined-name list for each cell when the name depends on the cell', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    // each row's own allowed items in H:J; B1 to B3 pick one of their own row's
    wb.edit('setup', () => {
      s.setInput(0, 7, 'THF'); s.setInput(0, 8, 'DMF'); s.setInput(0, 9, 'DMSO');
      s.setInput(1, 7, 'MeOH'); s.setInput(1, 8, 'EtOH'); s.setInput(1, 9, 'PrOH');
      s.setInput(2, 7, 'Hexane'); s.setInput(2, 8, 'Pentane'); s.setInput(2, 9, 'Heptane');
      s.setInput(0, 1, 'THF'); s.setInput(1, 1, 'EtOH'); s.setInput(2, 1, 'THF');
    });
    // (ROW() in the name is the row of the cell checked, as Excel works a name out for the cell)
    wb.edit('name', () => wb.setNames([...wb.names, { name: 'RowSolvents', formula: '=OFFSET(Sheet1!$H$1,ROW()-1,0,1,3)' }] as never));
    const host = wb.validationHost(s);
    wb.edit('val', () => s.setValidations([newValidation([parseRange('B1:B3')!], { kind: 'list', value1: '=RowSolvents' })]));
    // B2 (EtOH) is in row 2's list; B3 (THF) is not in row 3's, though it is in row 1's
    expect(invalidCells(s, host)).toEqual([{ row: 2, col: 1 }]);
  });

  it('compares very long text in Remove Duplicates without slowing down', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    // text starting like a formula (Co) with a long run of spaces: the charge pattern once took seconds on it
    const long = 'Co' + ' '.repeat(60000) + 'x';
    wb.edit('setup', () => { s.setInput(0, 0, 'Name'); for (let r = 1; r <= 4; r++) s.setInput(r, 0, long); });
    const t0 = performance.now();
    let got: { removed: number } | undefined;
    wb.edit('Dedup', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 4, c2: 0 }, [0], true); });
    // (before the fix this took about 13 s, the time growing with the square of the length; after it a
    // few milliseconds, so a limit of 5 s holds on a slow, busy test machine and still catches it)
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(got?.removed).toBe(3);
  });
});
