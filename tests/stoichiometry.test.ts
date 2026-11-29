import { describe, expect, it } from 'vitest';
import { isCondition, reagentPieces, stoichiometryBook, yieldRows } from '../src/chem/stoichiometry';

describe('stoichiometry table', () => {
  it('works out millimoles, masses and volumes from the first starting material', () => {
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'C7H6O', formula: 'C7H6O', mw: 106.12 },
      { role: 'Reagent', name: 'NaBH4', formula: 'BH4Na', mw: 37.83 },
      { role: 'Conditions', name: 'MeOH, 0 °C' },
      { role: 'Product', name: 'C7H8O', formula: 'C7H8O', mw: 108.14 },
    ], 2);
    const sh = wb.sheets[0];
    wb.edit('Equiv', () => { sh.setInput(2, 4, '1.5'); sh.setInput(2, 8, '1.0'); });
    const v = (r: number, c: number) => Number(sh.value(r, c));
    expect(sh.value(0, 5)).toBe('mmol');
    expect(v(1, 5)).toBe(2);
    expect(v(1, 6)).toBeCloseTo(212.24, 2);
    expect(v(2, 5)).toBeCloseTo(3, 6);
    expect(v(2, 6)).toBeCloseTo(113.49, 2);
    expect(v(2, 10)).toBeCloseTo(113.49, 2);
    expect(sh.value(3, 5) ?? null).toBeNull();
    expect(v(4, 6)).toBeCloseTo(216.28, 2);
  });
});

describe('purity and solutions (G4-15)', () => {
  it('weighs out more of an impure reagent, and measures a solution by its concentration', () => {
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'C7H6O', formula: 'C7H6O', mw: 106.12 },
      { role: 'Reagent', name: 'n-BuLi', formula: 'C4H9Li', mw: 64.06 },
      { role: 'Reagent', name: 'NaBH4', formula: 'BH4Na', mw: 37.83 },
    ], 2);
    const sh = wb.sheets[0];
    const v = (r: number, c: number) => Number(sh.value(r, c));
    expect(sh.value(0, 7)).toBe('Purity (%)');
    expect(sh.value(0, 9)).toBe('Conc. (M)');
    // 1.1 equiv of n-BuLi as a 2.5 M solution: 2.2 mmol ÷ 2.5 mol/L = 0.88 mL = 880 µL
    // (n = c·V; Harris, Quantitative Chemical Analysis, ch. 1); a density typed too doesn't change it
    wb.edit('BuLi', () => { sh.setInput(2, 4, '1.1'); sh.setInput(2, 9, '2.5'); sh.setInput(2, 8, '0.68'); });
    expect(v(2, 10)).toBeCloseTo(880, 6);
    // NaBH4 98 %: 2 mmol × 37.83 mg/mmol ÷ 0.98 = 77.20 mg weighed out
    wb.edit('NaBH4', () => { sh.setInput(3, 7, '98'); });
    expect(v(3, 6)).toBeCloseTo((2 * 37.83) / 0.98, 6);
    // a neat liquid of 95 % purity: the mass weighed out over its density
    wb.edit('Liquid', () => { sh.setInput(1, 7, '95'); sh.setInput(1, 8, '1.044'); });
    expect(v(1, 6)).toBeCloseTo((2 * 106.12) / 0.95, 6);
    expect(v(1, 10)).toBeCloseTo((2 * 106.12) / 0.95 / 1.044, 6);
    // the values filled in are formulas in cells: any of them can be typed over
    wb.edit('Override', () => { sh.setInput(1, 10, '200'); });
    expect(v(1, 10)).toBe(200);
  });
});

describe('no green metrics (maintainer, 2026-11-28)', () => {
  it('has the yield under the table, and no E-factor, PMI or atom economy', () => {
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'benzaldehyde', formula: 'C7H6O', mw: 106.12 },
      { role: 'Reagent', name: 'NaBH4', formula: 'BH4Na', mw: 37.83 },
      { role: 'Product', name: 'benzyl alcohol', formula: 'C7H8O', mw: 108.14 },
    ], 2);
    const sh = wb.sheets[0];
    const g = yieldRows(3);
    for (let r = 0; r <= g.yield + 6; r++) for (let c = 0; c < 12; c++) expect(String(sh.value(r, c) ?? ''), `${r},${c}`).not.toMatch(/atom economy|E-factor|PMI|green metrics/i);
    expect(sh.value(0, 11) ?? '').toBe('');
    expect(sh.value(g.isolated, 0)).toBe('Product isolated (mg)');
    expect(sh.value(g.yield, 3)).toBe('');
    // 190 mg isolated of 2 mmol × 108.14 mg/mmol = 216.28 mg: 87.85 %
    wb.edit('Mass', () => { sh.setInput(g.isolated, 3, '190'); });
    expect(Number(sh.value(g.yield, 3))).toBeCloseTo((100 * 190) / (2 * 108.14), 3);
  });
});

describe('a row for each species, named in the first column', () => {
  it('heads the first column Reagent, then the role', () => {
    // (made-up round weights, not looked up: only the sheet's arithmetic is checked here)
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'benzaldehyde', mw: 100 },
      { role: 'Reagent', name: 'NaBH4', mw: 40, equiv: 1.5 },
      { role: 'Reagent', name: 'n-BuLi', mw: 60, equiv: 1.1, conc: 2.5 },
      { role: 'Reagent', name: 'Pd/C' },
      { role: 'Conditions', name: '0 °C, 2 h' },
    ], 2);
    const sh = wb.sheets[0];
    expect([0, 1, 2, 3].map((c) => sh.value(0, c))).toEqual(['Reagent', 'Role', 'Formula', 'MW (g/mol)']);
    expect([1, 2, 3, 4, 5].map((r) => sh.value(r, 0))).toEqual(['benzaldehyde', 'NaBH4', 'n-BuLi', 'Pd/C', '0 °C, 2 h']);
    expect(sh.value(2, 1)).toBe('Reagent');
    // the equivalents written on the drawing, typed in for you (and any can be typed over)
    expect(Number(sh.value(2, 4))).toBe(1.5);
    expect(Number(sh.value(2, 5))).toBeCloseTo(3, 6);
    // 1.1 equiv of a 2.5 M solution: 2.2 mmol ÷ 2.5 mol/L = 0.88 mL = 880 µL (n = c·V)
    expect(Number(sh.value(3, 9))).toBe(2.5);
    expect(Number(sh.value(3, 10))).toBeCloseTo(880, 6);
    // a reagent with no weight: a row of its own, its weight left to type in
    expect(sh.value(4, 3) ?? '').toBe('');
    expect(sh.value(4, 5) ?? '').toBe('');
    expect(sh.value(4, 6) ?? '').toBe('');
    // its weight and equivalents typed in: 0.1 equiv × 2 mmol = 0.2 mmol, × 100 mg/mmol = 20 mg
    wb.edit('MW', () => { sh.setInput(4, 3, '100'); sh.setInput(4, 4, '0.1'); });
    expect(Number(sh.value(4, 5))).toBeCloseTo(0.2, 6);
    expect(Number(sh.value(4, 6))).toBeCloseTo(20, 6);
    // the Conditions row has no amounts
    expect([4, 5, 6, 10].map((c) => sh.value(5, c) ?? '')).toEqual(['', '', '', '']);
    wb.edit('Equiv', () => { sh.setInput(2, 4, '2'); });
    expect(Number(sh.value(2, 5))).toBeCloseTo(4, 6);
  });

  it('parts reagents written together over an arrow', () => {
    expect(reagentPieces('NaBH4, MeOH, 0 °C')).toEqual([{ name: 'NaBH4' }, { name: 'MeOH' }, { name: '0 °C' }]);
    // a comma inside a name stays
    expect(reagentPieces('2,6-lutidine, Tf2O; CH2Cl2')).toEqual([{ name: '2,6-lutidine' }, { name: 'Tf2O' }, { name: 'CH2Cl2' }]);
    expect(reagentPieces('NaH (1.2 equiv), THF\nthen MeI (1.5 eq.)')).toEqual([{ name: 'NaH', equiv: 1.2 }, { name: 'THF' }, { name: 'MeI', equiv: 1.5 }]);
    expect(reagentPieces('Pd(PPh3)4 (5 mol%), n-BuLi (2.5 M in hexanes, 1.1 equiv)')).toEqual([{ name: 'Pd(PPh3)4', equiv: 0.05 }, { name: 'n-BuLi', conc: 2.5, equiv: 1.1 }]);
    expect(reagentPieces('1) LDA, THF, −78 °C; 2) MeI')).toEqual([{ name: 'LDA' }, { name: 'THF' }, { name: '−78 °C' }, { name: 'MeI' }]);
    // brackets that hold no amount stay with the name
    expect(reagentPieces('NaH (60% in oil)')).toEqual([{ name: 'NaH (60% in oil)' }]);
    expect(reagentPieces('  ')).toEqual([]);
  });

  it('keeps commas between locants in a name, and splits at any other', () => {
    expect(reagentPieces('N,N-dimethylformamide')).toEqual([{ name: 'N,N-dimethylformamide' }]);
    expect(reagentPieces("N,N'-dicyclohexylcarbodiimide, N,O-bis(trimethylsilyl)acetamide")).toEqual([{ name: "N,N'-dicyclohexylcarbodiimide" }, { name: 'N,O-bis(trimethylsilyl)acetamide' }]);
    expect(reagentPieces('1,2-dichloroethane,NaH')).toEqual([{ name: '1,2-dichloroethane' }, { name: 'NaH' }]);
    expect(reagentPieces('K2CO3 (2 equiv),80 °C')).toEqual([{ name: 'K2CO3', equiv: 2 }, { name: '80 °C' }]);
    expect(reagentPieces('NaH,2,6-lutidine')).toEqual([{ name: 'NaH' }, { name: '2,6-lutidine' }]);
  });

  it('takes off step labels and splits numbered steps', () => {
    expect(reagentPieces('a) NaH, THF; b) MeI')).toEqual([{ name: 'NaH' }, { name: 'THF' }, { name: 'MeI' }]);
    expect(reagentPieces('1. NaH 2. MeI')).toEqual([{ name: 'NaH' }, { name: 'MeI' }]);
    expect(reagentPieces('(i) LDA (1.1 equiv) (ii) MeI')).toEqual([{ name: 'LDA', equiv: 1.1 }, { name: 'MeI' }]);
    // a stereodescriptor is not a step label
    expect(reagentPieces('Ru(OAc)2 (S) BINAP')).toEqual([{ name: 'Ru(OAc)2 (S) BINAP' }]);
    // an amount is not a step number
    expect(reagentPieces('NaH 1.5 equiv')).toEqual([{ name: 'NaH 1.5 equiv' }]);
  });

  it('tells conditions from species', () => {
    for (const t of ['0 °C', '−78 °C', '-78°C', '2 h', '30 min', 'rt', 'r.t.', 'reflux', 'overnight', 'under N2', 'Ar atmosphere', '1 atm', 'hν', 'Δ', '450 nm']) expect(isCondition(t), t).toBe(true);
    for (const t of ['NaBH4', 'MeOH', 'THF', 'N2', 'O2', 'H2', 'Pd/C', 'LDA', 'n-BuLi', 'Et3N', '4 Å MS', 'HCl']) expect(isCondition(t), t).toBe(false);
    // counts inside a formula are not amounts: these are reagents
    for (const t of ['N2H4', 'N2H4·H2O', 'B2H6', 'Me2S', 'H2S', 'Na2S', 'Na2S2O3', 'K2S2O8', 'P2S5', 'Cp2W', 'CeCl3·7H2O', 'CuSO4·5H2O', 'H2 (1 atm)', 'O2 (balloon)']) expect(isCondition(t), t).toBe(false);
    // units are written in their own case, and brackets after a condition leave it a condition
    for (const t of ['80 °C (oil bath)', '12 h (overnight)', '3 d', '25 W', '1.5 h']) expect(isCondition(t), t).toBe(true);
    for (const t of ['2 H', '5 S']) expect(isCondition(t), t).toBe(false);
  });
});

describe('purity typed in any of the usual ways (review F4-R01, F4-R10)', () => {
  const book = () => stoichiometryBook([
    { role: 'Starting material', name: 'C7H6O', formula: 'C7H6O', mw: 106.12 },
    { role: 'Product', name: 'C7H8O', formula: 'C7H8O', mw: 108.14 },
  ], 2);
  it('reads 98, 98% and 0.98 as 98%, and shows each as 98.0%', () => {
    // 2 mmol × 106.12 g/mol = 212.24 mg of pure compound; at 98% purity 212.24 ÷ 0.98 = 216.57 mg
    for (const typed of ['98', '98%', '0.98']) {
      const wb = book();
      const sh = wb.sheets[0];
      wb.edit('purity', () => sh.setInput(1, 7, typed));
      expect(Number(sh.value(1, 6)), typed).toBeCloseTo(216.57, 2);
      expect(sh.shownText(1, 7), typed).toBe('98.0%');
    }
  });
  it('takes an empty, zero or text purity as pure, not as an error', () => {
    for (const typed of ['', '0', 'n/a']) {
      const wb = book();
      const sh = wb.sheets[0];
      wb.edit('purity', () => sh.setInput(1, 7, typed));
      expect(Number(sh.value(1, 6)), typed).toBeCloseTo(212.24, 2);
    }
  });
  it('works the yield out from the product itself, whatever purity is typed on its row', () => {
    const wb = book();
    const sh = wb.sheets[0];
    const rows = sh.usedRange()!.r2 + 1;
    const yieldRow = [...Array(rows).keys()].find((r) => sh.value(r, 0) === 'Yield (%)')!;
    const isolated = [...Array(rows).keys()].find((r) => sh.value(r, 0) === 'Product isolated (mg)')!;
    // 2 mmol of C7H8O is 216.28 mg; 194.65 mg isolated is 90.0%
    wb.edit('iso', () => { sh.setInput(isolated, 3, '194.65'); sh.setInput(2, 7, '90'); });
    expect(Number(sh.value(yieldRow, 3))).toBeCloseTo(90.0, 1);
  });
});
