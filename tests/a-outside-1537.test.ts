// @vitest-environment jsdom
//
// Outside review of the joined spreadsheet fixes: a chain of OFFSET(INDIRECT(…)) that starts from one of its own
// cells, text round an SD file's table, and S–O–CH3 written in other ways in SIGMA.
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { hammettSigma } from '../src/sheet/fn-chem';
import { readSdf, sdfText } from '../src/io/sheet-files';
import { valuesFileLeavesOut, valuesFileLoses } from '../src/workspace';
import { ACS_1996 } from '../src/style';

describe('INDIRECT and OFFSET that use only the place of a cell', () => {
  for (const n of [5, 40]) it(`a chain of ${n} counted from its own first cell is right, typed and after an edit`, () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Type', () => { s.setInput(n, 0, '10'); });
    for (let r = 0; r < n; r++) wb.edit('Type', () => s.setInput(r, 0, '=OFFSET(INDIRECT("A1"),ROW(),0)+1'));
    // each reads the cell under it, plus 1
    const want = (top: number) => Array.from({ length: n }, (_, r) => top + n - r);
    const got = () => Array.from({ length: n }, (_, r) => s.value(r, 0));
    expect(got()).toEqual(want(10));
    wb.edit('Type', () => { s.setInput(n, 0, '50'); });
    expect(got()).toEqual(want(50));
    wb.recalc();
    expect(got()).toEqual(want(50));
  });

  for (const f of ['=INDEX(INDIRECT("A:A"),ROW()+1)+1', '=INDEX(INDIRECT("A1:B99"),ROW()+1,1)+1', '=INDEX(OFFSET(INDIRECT("A1"),0,0,99),ROW()+1)+1']) {
    for (const order of ['down', 'up']) for (const n of [5, 40]) it(`${f} in ${n} cells, filled ${order}, reads only the cell it picks`, () => {
      const wb = new Workbook(), s = wb.sheet;
      wb.edit('Type', () => { s.setInput(n, 0, '10'); });
      const rows = Array.from({ length: n }, (_, r) => (order === 'down' ? r : n - 1 - r));
      for (const r of rows) wb.edit('Type', () => s.setInput(r, 0, f));
      const want = (top: number) => Array.from({ length: n }, (_, r) => top + n - r);
      const got = () => Array.from({ length: n }, (_, r) => s.value(r, 0));
      expect(got()).toEqual(want(10));
      wb.edit('Type', () => { s.setInput(n, 0, '50'); });
      expect(got()).toEqual(want(50));
      wb.recalc();
      expect(got()).toEqual(want(50));
    });
  }

  it('a real loop through INDIRECT is a circular reference, not a number', () => {
    const wb = new Workbook(), s = wb.sheet;
    const code = (r: number, c: number) => (s.value(r, c) as { code?: string } | null)?.code;
    wb.edit('Type', () => { s.setInput(0, 0, '=INDIRECT("A1")+1'); s.setInput(0, 1, '=A1*2'); });
    expect([code(0, 0), code(0, 1)]).toEqual(['#CIRC!', '#CIRC!']);
    wb.edit('Type', () => { s.setInput(0, 3, '=INDIRECT("E1")+1'); s.setInput(0, 4, '=INDIRECT("D1")+1'); s.setInput(5, 0, '3'); s.setInput(5, 1, '=INDIRECT("A6")+1'); });
    expect([code(0, 3), code(0, 4), s.value(5, 1)]).toEqual(['#CIRC!', '#CIRC!', 4]);
    // and once it is no loop, its answer
    wb.edit('Type', () => { s.setInput(0, 3, '7'); });
    expect(s.value(0, 4)).toBe(8);
    wb.edit('Type', () => { s.setInput(0, 0, '1'); });
    expect(s.value(0, 1)).toBe(2);
  });

  it('ROW(INDIRECT(…)) over the rows it stands in is no loop', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(4, 0, '7');
      for (let r = 0; r < 4; r++) s.setInput(r, 0, `=INDIRECT("A${r + 2}")+0*SUM(ROW(INDIRECT("A1:A9")))`);
    });
    expect([0, 1, 2, 3].map((r) => s.value(r, 0))).toEqual([7, 7, 7, 7]);
  });
});

describe('text an SD file has no place for', () => {
  const file = ['', '  Example', '', '  1  0  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0', 'M  END', '>  <Yield>', '85', '', '$$$$', ''].join('\n');

  it('typed above the header row is asked about before saving', () => {
    const { book } = readSdf(file, 'S'), s = book.sheet;
    expect(valuesFileLeavesOut(book, 'sdf')).toBe('');
    book.edit('Insert', () => s.insertRows(0, 1));
    expect(valuesFileLeavesOut(book, 'sdf')).toBe('');
    book.edit('Type', () => s.setInput(0, 1, 'Batch 34'));
    expect(sdfText(s, ACS_1996)).not.toContain('Batch 34');
    expect(valuesFileLeavesOut(book, 'sdf')).toBe('the text above or below the table');
    expect(valuesFileLoses(s, 'sdf')).toBe(true);
    expect(valuesFileLoses(s, 'sd')).toBe(true);
  });

  it('in a note under the table is asked about, and a record\'s own text is not', () => {
    const { book } = readSdf(file, 'S'), s = book.sheet;
    const col = [0, 1, 2].find((c) => /^structure$/i.test(s.shownText(0, c)))!;
    book.edit('Type', () => s.setInput(2, 1 - Math.min(col, 1) || 1, '90'));
    expect(valuesFileLoses(s, 'sdf')).toBe(false);
    book.edit('Type', () => s.setInput(s.lastRow + 3, col, 'Measured twice'));
    expect(sdfText(s, ACS_1996)).not.toContain('Measured twice');
    expect(valuesFileLoses(s, 'sdf')).toBe(true);
  });
});

describe('S–O–CH3 in SIGMA', () => {
  // σp of SOMe (methylsulfinyl) 0.49 and of S-OMe 0.17: Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I
  it('is S-OMe however its hyphens and spaces are written, and SOMe stays the sulfoxide', () => {
    for (const g of ['S-OMe', 'S-O-Me', 'S - OMe', 'S OMe', 'S-OCH3', 'S-O-CH3', 'S–O–CH₃', 's-ome']) expect(hammettSigma(g), g).toBe(0.17);
    for (const g of ['SOMe', 'SO-Me', 'SOCH3', 'SO-CH3']) expect(hammettSigma(g), g).toBe(hammettSigma('SOMe'));
    expect(hammettSigma('SOMe')).toBeCloseTo(0.49, 5);
  });

  it('has no value for another S–O–R group, not its sulfoxide\'s, and a sulfone with a hyphen is one', () => {
    for (const g of ['S-OPh', 'S-OC6H5', 'S-OCF3', 'S-OR']) expect(hammettSigma(g), g).toBeNull();
    expect(hammettSigma('S-O2Me')).toBe(hammettSigma('SO2Me'));
  });
});
