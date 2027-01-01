// @vitest-environment jsdom
// The text lows of coordinators #2970: a time in brackets read as a stereo descriptor, the count
// after a nested bracket, a cell line or a virus strain in square brackets, a salt whose own counts
// are already written as subscript characters, and the charge of a Newman projection's label.
// Conventions, not measured values: IUPAC, Nomenclature of Organic Chemistry (Recommendations and
// Preferred Names 2013), P-91 (stereodescriptors, lowercase r and s for pseudo-asymmetric centers,
// italic) and the IUPAC Red Book (Nomenclature of Inorganic Chemistry, 2005), IR-4.4 (counts as
// subscripts, the charge raised after the formula).
import { describe, it, expect } from 'vitest';
import { chemRuns, findIssues, formulaDigits, isFormula, nameFormats, stereoLetters, typingFormats } from '../src/text/chemtext';
import { parseSmiles } from '../src/chem/labels';
import { implicitHydrogens } from '../src/chem/elements';
import { groupLabel, type NewmanMol } from '../src/chem/newman';

const plain = () => ({ pos: 'base' as const, italic: false });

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
});

describe('counts of a formula in brackets (#2970)', () => {
  it('lowers the count of a bracket that holds another bracket', () => {
    // (the catalyst bis[tri(o-tolyl)phosphine]palladium(II) chloride, written as a formula)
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
  it('reads the whole hydrate, as it does with the counts typed on the line', () => {
    expect(findIssues('CuSO4\u00b75H2O', plain).map((i) => i.fixed)).toEqual(['CuSO\u2084', 'H\u2082O']);
    expect(findIssues('Na\u2082CO\u2083\u00b710H2O', plain).map((i) => i.fixed)).toEqual(['H\u2082O']);
  });
});

/** The group on a carbon (atom 0) of a C–C bond, with every hydrogen an atom: its joining atom is atom 2. */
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
const shown = (t: string) => chemRuns(t).map((r) => (r.sup ? `^${r.text}` : r.sub ? `_${r.text}` : r.text)).join('');

describe('the charge of a projection’s label (#2970)', () => {
  it('raises the plus of ethyltriphenylphosphonium', () => {
    // (no source needed: drawn input. The phosphonium of the Wittig reagent, written from its phosphorus)
    const label = groupLabel(molecule('[P+](c1ccccc1)(c1ccccc1)c1ccccc1'), 2, 0);
    expect([label, shown(label)]).toEqual(['PPh3+', 'PPh_3^+']);
  });
  it('raises a minus sign and a plus on other labels, and leaves a hyphen as it was written', () => {
    expect([shown('NH3+'), shown('CO2\u2212'), shown('NMe3+')]).toEqual(['NH_3^+', 'CO_2^\u2212', 'NMe_3^+']);
    // (a hyphen after a count may be a bond or a dash, as the maintainer's table of ions has it)
    expect([shown('C12F25-'), shown('INT23-')]).toEqual(['C_12F_25-', 'INT23-']);
  });
});
