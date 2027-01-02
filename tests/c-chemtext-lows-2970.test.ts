// @vitest-environment jsdom
// The text lows of coordinators #2970: a time in brackets read as a stereo descriptor, the count
// after a nested bracket, a cell line or a virus strain in square brackets, a salt whose own counts
// are already written as subscript characters, and the charge of a Newman projection's label.
// Conventions, not measured values: IUPAC, Nomenclature of Organic Chemistry (Recommendations and
// Preferred Names 2013), P-91.2.1.1 (the stereodescriptors r and s of a pseudo-asymmetric center,
// lowercase and italic); IUPAC, Nomenclature of Fused and Bridged Fused Ring Systems
// (Recommendations 1998), FR-5.4 (a fusion atom is numbered with the locant before it and a letter,
// 3a, 6a, 12b); and the IUPAC Red Book (Nomenclature of Inorganic Chemistry, 2005), IR-2.8.1 (the
// count of a formula as a right subscript), IR-4.3 (the ionic charge as a right superscript) and
// IR-2.2.1 (the order of the enclosing marks).
import { describe, it, expect } from 'vitest';
import { chemRuns, findIssues, formulaDigits, isFormula, nameFormats, stereoLetters, typingFormats } from '../src/text/chemtext';
import { parseSmiles } from '../src/chem/labels';
import { implicitHydrogens } from '../src/chem/elements';
import { groupLabel, type NewmanMol } from '../src/chem/newman';
import { chemPieces } from '../src/sheet/cell-text';

const plain = () => ({ pos: 'base' as const, italic: false });
const shown = (t: string) => chemRuns(t).map((r) => (r.sup ? `^${r.text}` : r.sub ? `_${r.text}` : r.text)).join('');

describe('a time in brackets is no stereo descriptor (#2970)', () => {
  it('leaves the s of a pulse length upright, typed and with the italics of a name', () => {
    expect(stereoLetters('(10ms,20ms)-pulse')).toEqual([]);
    expect(nameFormats('(10ns)-', 6, { stereo: true, numbers: false })).toEqual([]);
  });
  it('still italicizes the descriptors of a name', () => {
    expect(stereoLetters('(1r,4r)-4-methylcyclohexan-1-ol')).toEqual([2, 5]);
    expect(stereoLetters('(2R,3S)-butane-2,3-diol')).toEqual([2, 5]);
    expect(nameFormats('(S)-', 3, { stereo: true, numbers: false })).toEqual([{ start: 1, end: 2, italic: true }]);
  });
  it('keeps the descriptors of a fused ring, whose locant carries a letter', () => {
    // (a fusion atom's locant carries a letter, 3a or 6a: FR-5.4. A unit is written with other letters)
    expect(stereoLetters('(3aR,5r,6aS)-2-methylhexahydropentalen-5-ol')).toEqual([3, 6, 10]);
    expect(stereoLetters('(3as,7as)-x')).toEqual([3, 7]);
    expect(stereoLetters('(12bS,13r)-x')).toEqual([4, 8]);
    // (a unit written with another letter is still a time, femtoseconds and hours among them)
    expect([stereoLetters('(100fs)-pulse'), stereoLetters('(2hr,4hr)-samples')]).toEqual([[], []]);
  });
});

describe('counts of a formula in brackets (#2970)', () => {
  it('lowers the count of a bracket that holds another bracket', () => {
    // (the catalyst dichlorobis(tri-o-tolylphosphine)palladium(II), written as a formula)
    expect(formulaDigits('PdCl2(P(o-tol)3)2')).toEqual([4, 14, 16]);
    expect(findIssues('PdCl2(P(o-tol)3)2', plain).map((i) => i.fixed)).toEqual(['PdCl\u2082(P(o-tol)\u2083)\u2082']);
  });
  it('leaves a cell line or a virus strain in square brackets alone', () => {
    expect([isFormula('[H1N1]'), isFormula('[B16F10]'), isFormula('[IC50]')]).toEqual([false, false, false]);
    // (a real formula in brackets is still one: the iridium dimer and tetrafluoroborate)
    expect([isFormula('[Ir(cod)Cl]2'), isFormula('[BF4]')]).toEqual([true, true]);
  });
});

describe('a salt whose counts are already subscripts (#2970)', () => {
  it('offers the water of copper(II) sulfate pentahydrate its own count', () => {
    const t = 'CuSO\u2084\u00b75H2O';
    expect(typingFormats(t, t.length, plain)).toEqual([{ start: 8, end: 9, pos: 'sub' }]);
    expect(findIssues(t, plain).map((i) => [i.start, i.end, i.fixed])).toEqual([[7, 10, 'H\u2082O']]);
  });
  it('leaves a pasted ion whose charge is typed on the line as it was written', () => {
    // (a digit on the line where the count is already a subscript is no part of the count: it is left
    // as typed, as Raise Charge Digits leaves it, rather than read as a charge by Chemweave's own guess)
    expect(findIssues('SO₄2-', plain)).toEqual([]);
    expect(typingFormats('SO₄2-', 5, plain)).toEqual([]);
    expect(shown('Cr₂O₇2−')).toBe('Cr₂O₇2−');
    // (nor anywhere else in such a word: a number that lost its place is not a count either)
    expect([findIssues('CO₂1', plain), findIssues('H₂O2-', plain), findIssues('B₁₂H122-', plain)]).toEqual([[], [], []]);
  });
  it('reads the whole hydrate, as it does with the counts typed on the line', () => {
    expect(findIssues('CuSO4\u00b75H2O', plain).map((i) => i.fixed)).toEqual(['CuSO\u2084', 'H\u2082O']);
    expect(findIssues('Na\u2082CO\u2083\u00b710H2O', plain).map((i) => i.fixed)).toEqual(['H\u2082O']);
  });
});

/** The group on a carbon (atom 0) of a C–C bond, with every hydrogen an atom: its joining atom is atom 2.
 * (the same builder as tests/newman-isotopes.test.ts, so that each file stands on its own) */
function molecule(smi: string): NewmanMol {
  const g = parseSmiles(smi);
  const atoms: NewmanMol['atoms'] = [{ z: 6, charge: 0 }, { z: 6, charge: 0 }], bonds: NewmanMol['bonds'] = [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }];
  const add = (z: number, to: number) => { atoms.push({ z, charge: 0 }); bonds.push({ a: to, b: atoms.length - 1, order: 1 }); };
  for (const x of g.atoms) atoms.push({ z: x.z, charge: x.charge });
  // (the benzene rings here are bonded in order round the ring: alternating double bonds)
  const arom = g.bonds.filter((b) => b.order === 1.5);
  const doubled = new Set<number>();
  for (const b of g.bonds) {
    let order = b.order;
    if (arom.includes(b)) { order = !doubled.has(b.a) && !doubled.has(b.b) ? 2 : 1; if (order === 2) { doubled.add(b.a); doubled.add(b.b); } }
    bonds.push({ a: b.a + 2, b: b.b + 2, order, ...(b.order === 1.5 ? { aromatic: true } : {}) });
  }
  g.atoms.forEach((x, i) => {
    const used = bonds.filter((b) => b.a === i + 2 || b.b === i + 2).reduce((t, b) => t + b.order, 0);
    const h = x.hCount ?? implicitHydrogens(x.z, used, x.charge);
    for (let k = 0; k < h; k++) add(1, i + 2);
  });
  for (const c of [0, 1]) while (bonds.filter((b) => b.a === c || b.b === c).length < 4) add(1, c);
  return { atoms, bonds };
}

describe('the charge of a projection’s label (#2970)', () => {
  it('raises the plus of ethyltriphenylphosphonium', () => {
    // (no source needed: drawn input. The phosphonium of the Wittig reagent, written from its phosphorus)
    const label = groupLabel(molecule('[P+](c1ccccc1)(c1ccccc1)c1ccccc1'), 2, 0);
    expect([label, shown(label)]).toEqual(['PPh3+', 'PPh_3^+']);
  });
  it('raises a minus sign and a plus on other labels, and leaves a hyphen as it was written', () => {
    expect([shown('NH3+'), shown('CO2\u2212'), shown('NMe3+')]).toEqual(['NH_3^+', 'CO_2^\u2212', 'NMe_3^+']);
    // (a hyphen after a count may be a bond or a dash, as the maintainer's table of ions has it in
    // tests/b-ink-1676.test.ts, and an ion whose digits may be its charge is left as it was written)
    expect([shown('C12F25-'), shown('INT23-'), shown('NO31−'), shown('VO2+')]).toEqual(['C_12F_25-', 'INT23-', 'NO31−', 'VO2+']);
    // (a plus with another word after it may stand between two reagents; with an anion after it, it is a charge)
    expect([shown('K2CO3+ MeI'), shown('NH3+ HCl')]).toEqual(['K_2CO_3+ MeI', 'NH_3+ HCl']);
    expect([shown('OsO4+ NMO'), shown('CrO3+ H2SO4'), shown('I2+ PPh3')]).toEqual(['OsO_4+ NMO', 'CrO_3+ H_2SO_4', 'I_2+ PPh_3']);
    expect([shown('NH4+ NO3\u2212'), shown('Na+ + Cl\u2212')]).toEqual(['NH_4^+ NO_3^\u2212', 'Na^+ + Cl^\u2212']);
    // (a dash in front makes the sign at the end one too: a linker drawn in a scheme)
    expect(shown('−C6H4−')).toBe('−C_6H_4−');
    // (an atom of its own keeps its charge raised: the O− of an alkoxide on a projection)
    expect([shown('O−'), shown('Na+')]).toEqual(['O^−', 'Na^+']);
  });
});

describe('the charge typed after a count (#2970)', () => {
  /** The digits that typing lowers, key by key, in `t`, where those at `sub` are lowered already. */
  const lowered = (t: string, sub: number[] = []) => {
    const down = new Set(sub);
    for (let end = 1; end <= t.length; end++) if (end === t.length || /[\s,.-]/.test(t[end])) for (const e of typingFormats(t.slice(0, end + 1), end, (i) => ({ pos: down.has(i) ? 'sub' : 'base', italic: false }))) if (e.pos === 'sub') down.add(e.start);
    return [...down].sort((a, b) => a - b);
  };
  it('leaves the digit of a charge on the line as it is typed', () => {
    // dichromate, pasted with its counts lowered and typed whole; thiosulfate; sulfate; dodecaborate
    expect([lowered('Cr2O72-', [2, 4]), lowered('Cr2O72- '), lowered('S2O32-'), lowered('SO42-'), lowered('B12H122-')]).toEqual([[2, 4], [2, 4], [1, 3], [2], [1, 2, 4, 5]]);
    // (the 31 of NO31- may be its count or a count and a charge)
    expect(lowered('NO31-')).toEqual([]);
    // (one digit before a hyphen is a count, as in "Al2O3-supported", and so are an alkyl group's two)
    expect([lowered('Al2O3-'), lowered('BF4-'), lowered('C12H25-')]).toEqual([[2, 4], [2], [1, 2, 4, 5]]);
  });
  it('raises it in a cell, and leaves one that may be a count as it was typed', () => {
    const cell = (t: string) => chemPieces(t).map((p) => (p.pos === 'sub' ? '_' : p.pos === 'sup' ? '^' : '') + p.text).join('');
    expect(['Cr2O72-', 'S2O82-', 'SO42-', 'B12H122-'].map(cell)).toEqual(['Cr_2O_7^2-', 'S_2O_8^2-', 'SO_4^2-', 'B_12H_12^2-']);
    expect(['NO31-', 'BF4-', 'C60-', 'C8H11N4O2+'].map(cell)).toEqual(['NO31-', 'BF_4^-', 'C_60^-', 'C_8H_11N_4O_2^+']);
  });
});
