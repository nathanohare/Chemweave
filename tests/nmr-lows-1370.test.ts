// NMR, properties and analysis lows (batch issue 1370). Each describe is one fix; each has a test
// that fails on the code before it. Structures and rows are made up here in code. No chemistry
// value is taken from the program's own output: an expected value is either what was typed in, or
// a comparison of two results of the same program that must agree (an isotope label that does
// not couple is the same as no atom there; two spellings of one adduct are one ion).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { ionCounts, isotopePattern, joback } from '../src/chem/analysis';
import { labeledIon } from '../src/chem/analysis';
import { parseAdduct } from '../src/chem/hrms';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';
import { predictCouplings, type JGraph } from '../src/chem/nmr/coupling';
import { isotopeValue } from '../src/sheet/isotopes';
import { Doc } from '../src/model';
import * as nmrPanel from '../src/ui/nmr-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

describe('Knowledge Base ▸ Density of a molar mass', () => {
  it('does not read "1.2 g mol-1" as a density of 1.2', () => {
    // a mass per mole is a molar mass; no density is in the text
    expect(densityCell('1.2 g mol-1')?.value ?? null).toBeNull();
    expect(densityCell('180.2 g·mol−1')?.value ?? null).toBeNull();
  });
  it('still reads real densities', () => {
    expect(densityCell('1.2 g/mL')?.value).toBe(1.2);
  });
});

describe('Predicted 1H NMR ▸ H-F couplings with an 18F next to a 19F', () => {
  // C0 is a CH3 on C1, which carries a 19F (F2) and a second F (F3)
  const graph = (second: 'none' | 'F19' | 'F18'): JGraph => {
    const atoms: JGraph['atoms'] = [{ el: 'C', arom: false, h: 3 }, { el: 'C', arom: false, h: 0 }, { el: 'F', arom: false, h: 0 }];
    if (second === 'F19') atoms.push({ el: 'F', arom: false, h: 0 });
    if (second === 'F18') atoms.push({ el: 'F', arom: false, h: 0, iso: 18 });
    return { atoms, bonds: [{ u: 0, v: 1, o: 1 }, ...atoms.slice(2).map((_, k) => ({ u: 1, v: 2 + k, o: 1 }))] };
  };
  const j = (g: JGraph) => predictCouplings(g).find((c) => c.kind === 'HF-vic' && c.a === 0 && c.b === 2)?.j;
  it('counts only the 19F on the carbon: the 18F does not make it a CF2', () => {
    expect(j(graph('F18'))).toBe(j(graph('none')));
    expect(j(graph('F19'))).not.toBe(j(graph('none')));
  });
});

describe('Pasted NMR report ▸ the key does not follow the picked atom', () => {
  it('lists a structure\'s atoms in the same order whichever atom starts the walk', () => {
    const doc = new Doc();
    const ids = doc.edit('p', () => [0, 1, 2, 3].map((k) => doc.addAtom(k * 20, 0, 6).id));
    doc.edit('b', () => { for (let k = 0; k < 3; k++) doc.addBond(ids[k], ids[k + 1], 1); });
    const from = (id: number) => [...doc.fragmentInOrder(id)];
    expect(from(ids[3])).toEqual(from(ids[0]));
    expect(from(ids[2])).toEqual([...ids].sort((a, b) => a - b));
  });
});

describe('Check Data ▸ hydrogens on silicon, phosphorus and boron', () => {
  const g: JGraph = { atoms: [{ el: 'Si', arom: false, h: 3 }, { el: 'O', arom: false, h: 1 }, { el: 'N', arom: false, h: 2 }, { el: 'S', arom: false, h: 1 }, { el: 'P', arom: false, h: 2 }, { el: 'B', arom: false, h: 2 }, { el: 'C', arom: false, h: 3 }], bonds: [] };
  it('treats O-H, N-H and S-H as exchanging and Si-H, P-H, B-H as not', () => {
    expect(nmrPanel.isExchangeableH(g, 1)).toBe(true);
    expect(nmrPanel.isExchangeableH(g, 2)).toBe(true);
    expect(nmrPanel.isExchangeableH(g, 3)).toBe(true);
    expect([0, 4, 5, 6].map((i) => nmrPanel.isExchangeableH(g, i))).toEqual([false, false, false, false]);
  });
});

describe('Lab Calculator ▸ density written with a leading point or a decimal comma', () => {
  it('reads ".9 g/mL" as 0.9, not 9', () => {
    expect(readDensity(['Density: .9 g/mL'])).toBe(0.9);
  });
  it('does not read "1,25 g/mL" as 1', () => {
    expect(readDensity(['1,25 g/mL'])).toBeNull();
    expect(readDensity(['1.25 g/mL'])).toBe(1.25);
  });
});

describe('Analysis ▸ the adduct that takes a labeled atom and a plain one', () => {
  it('gives the same ion for [M-H-D]2- and [M-D-H]2- of a molecule with D and T', () => {
    // CD(T)O's carbon and oxygen, one D, one T, no plain H: written in both orders
    const mol = new Map<string, number>([['C', 1], ['O', 1], ['D', 1], ['[3H]', 1]]);
    const a = ionCounts(mol, parseAdduct('[M-H-D]2-'));
    const b = ionCounts(mol, parseAdduct('[M-D-H]2-'));
    expect(a).not.toBeNull();
    expect(Object.fromEntries(a!)).toEqual(Object.fromEntries(b!));
  });
});

describe('Isotope pattern ▸ an adduct that removes every atom', () => {
  it('gives no peak for [M-H2O]+ of water, and says so in the sheet function', () => {
    expect(isotopePattern(new Map(), 1, 0)).toBeNull();
    const v = isotopeValue('ISOMZ', { formula: 'H2O' }, '[M-H2O]+', 0);
    expect(typeof v === 'object' && v !== null && 'code' in v).toBe(true);
  });
});

describe('Joback estimates ▸ a protonated nitrile', () => {
  it('is turned down as a charged atom, while a neutral nitrile is still estimated', () => {
    const neutral = joback(jsonOf('CC#N'));
    expect(neutral.tb).not.toBeNull();
    const cation = joback(jsonOf('CC#[NH+]'));
    expect(cation.tb).toBeNull();
    expect(cation.missing).toMatch(/charged/);
  });
});

describe('Analysis ▸ the mass of an ion that loses D with a radionuclide label that cannot be placed', () => {
  it('weighs the lost D as D, not as H', () => {
    // a fully deuterated carbon with a 14C label the isotope table cannot place: no H is left, so
    // the H the adduct takes is a D, 2.01410177812 - 1.00782503223 u heavier (the table's masses)
    const base = new Map<string, number>([['C', 1], ['D', 4]]);
    const lab = labeledIon(base, parseAdduct('[M-H]-'), '[14C]([2H])([2H])([2H])[2H]');
    expect(lab).not.toBeNull();
    expect(lab!.loss).toBeCloseTo(2.01410177812 - 1.00782503223, 8);
  });
});
