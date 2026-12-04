// The Analysis panel's extra numbers: isotope patterns, elemental analysis, Joback estimates,
// and mass fragmentation pieces.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { isotopePattern, elementalAnalysis, ionCounts, formulaCounts, joback, ISOTOPES } from '../src/chem/analysis';
import { parseAdduct } from '../src/chem/hrms';
import { panelProps, massFragments, atomicWeight } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const jsonOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const counts = (f: string) => formulaCounts(f)!;

describe('isotope pattern', () => {
  it('gives the M, M+1 and M+2 of a small organic ion', () => {
    // caffeine [M+H]+ C8H11N4O2+
    const ion = ionCounts(counts('C8H10N4O2'), parseAdduct('[M+H]+'))!;
    expect(Object.fromEntries(ion)).toEqual({ C: 8, H: 11, N: 4, O: 2 });
    const p = isotopePattern(ion, 1)!;
    expect(p[0].mz).toBeCloseTo(195.0877, 4);
    expect(p[0].rel).toBeCloseTo(100, 5);
    // M+1 ≈ 8 × 1.08 % (C) + 4 × 0.37 % (N) + … ≈ 10.4 %
    expect(p[1].rel).toBeGreaterThan(9.8);
    expect(p[1].rel).toBeLessThan(10.8);
  });

  it('shows chlorine and bromine patterns', () => {
    const cl = isotopePattern(counts('CH3Cl'), 1)!;
    expect(cl[2].rel).toBeCloseTo(32.4, 0); // 24.24 / 75.76
    const br2 = isotopePattern(counts('CH2Br2'), 1)!;
    // 1 : 2 : 1, the middle peak tallest
    expect(br2[0].rel).toBeCloseTo(51.4, 0);
    expect(br2[2].rel).toBeCloseTo(100, 0);
    expect(br2[4].rel).toBeCloseTo(48.9, 0);
  });

  it('divides by the charge and knows when it can not help', () => {
    const p = isotopePattern(counts('C2H6'), 2)!;
    expect(p[0].mz).toBeCloseTo((30.04695 - 2 * 0.000548579909065) / 2, 4);
    // technetium has no stable isotope, so no natural pattern
    expect(isotopePattern(counts('C2H6Tc'), 1)).toBeNull();
  });

  it('knows the transition metals', () => {
    for (const el of ['Sc', 'Ti', 'V', 'Cr', 'Mn', 'Co', 'Ni', 'Zn', 'Y', 'Zr', 'Nb', 'Mo', 'Ru', 'Rh', 'Cd', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg']) {
      expect(ISOTOPES[el], el).toBeTruthy();
    }
    // each element's abundances add up to 100 %
    for (const [el, iso] of Object.entries(ISOTOPES)) {
      expect(iso.reduce((t, [, a]) => t + a, 0), el).toBeCloseTo(100, 1);
    }
    // Wilkinson's catalyst, RhCl(PPh3)3: rhodium has one isotope, so the pattern is chlorine's
    // (and carbon's) and starts at 103Rh + 35Cl
    const rh = isotopePattern(counts('C54H45ClP3Rh'), 1)!;
    expect(rh[0].mz).toBeCloseTo(12 * 54 + 1.00782503223 * 45 + 34.968852682 + 30.97376199842 * 3 + 102.905498 - 0.000548579909065, 3);
    // iridium: 191Ir and 193Ir, 37.3 : 62.7
    const ir = isotopePattern(counts('Ir'), 1)!;
    expect(ir[0].rel).toBeCloseTo((100 * 37.3) / 62.7, 1);
    expect(ir).toHaveLength(2);
    expect(ir[1].rel).toBeCloseTo(100, 5);
    // ruthenium's seven isotopes, tallest at 102
    const ru = isotopePattern(counts('Ru'), 1)!;
    expect(ru.map((p) => Math.round(p.mz))).toEqual([96, 98, 99, 100, 101, 102, 104]);
    expect(Math.round(ru.find((p) => p.rel === 100)!.mz)).toBe(102);
  });

  it('builds adduct ions and refuses losses that are not there', () => {
    expect(Object.fromEntries(ionCounts(counts('C2H6O'), parseAdduct('[M+HCOO]-'))!)).toEqual({ C: 3, H: 7, O: 3 });
    expect(ionCounts(counts('CH4'), parseAdduct('[M+H-H2O]+'))).toBeNull();
  });
});

describe('elemental analysis', () => {
  it('matches the textbook values for caffeine', () => {
    const c = counts('C8H10N4O2');
    const w: Record<string, number> = {};
    for (const el of c.keys()) w[el] = atomicWeight(RDKit, el)!;
    const ea = elementalAnalysis(c, w)!;
    expect(ea.map((x) => x.el)).toEqual(['C', 'H', 'N', 'O']);
    expect(ea[0].pct).toBeCloseTo(49.48, 2);
    expect(ea[1].pct).toBeCloseTo(5.19, 2);
    expect(ea[2].pct).toBeCloseTo(28.85, 2);
  });
});

describe('Joback estimates', () => {
  it('counts the groups of ethanol and benzoic acid', () => {
    const e = joback(jsonOf('CCO'));
    expect(e.groups).toEqual({ '-CH3': 1, '-CH2-': 1, '-OH (alcohol)': 1 });
    expect(e.tb).toBeCloseTo(198 + 23.58 + 22.88 + 92.88, 6);
    const b = joback(jsonOf('OC(=O)c1ccccc1'));
    expect(b.groups).toEqual({ '-COOH': 1, '=CH- (ring)': 5, '=C< (ring)': 1 });
    expect(b.tb! - 273.15).toBeCloseTo(258.6, 1);
  });

  it("works out acetone's critical point, formation energies and heat capacity", () => {
    // Joback and Reid's own worked sums for 2 × -CH3 + >C=O, 10 atoms
    const a = joback(jsonOf('CC(C)=O'));
    expect(a.tc).toBeCloseTo(321.91 / (0.584 + 0.965 * 0.0662 - 0.0662 ** 2), 3);
    expect(a.pc).toBeCloseTo(48.025, 2);
    expect(a.vc).toBeCloseTo(209.5, 6);
    expect(a.hf).toBeCloseTo(-217.83, 2);
    expect(a.gf).toBeCloseTo(-154.54, 2);
    expect(a.hvap).toBeCloseTo(29.018, 3);
    expect(a.hfus).toBeCloseTo(5.125, 3);
    const T = 298.15;
    expect(a.cp).toBeCloseTo(7.52 + 0.26084 * T - 1.207e-4 * T * T + 1.546e-8 * T ** 3, 3);
  });

  it('lists the groups in the Properties tooltip with real subscripts (style guide S27)', async () => {
    const { jobackGroupList } = await import('../src/ui/analysis-panel');
    // cyclohexanone: one ring C=O and five ring CH2 groups (Joback & Reid, Chem. Eng. Commun. 1987, 57, 233, Table 1 group names)
    expect(jobackGroupList({ '>C=O (ring)': 1, '-CH2- (ring)': 5 })).toBe('1 × >C=O (ring), 5 × -CH₂- (ring)');
    expect(jobackGroupList({ '-CH3': 1, '-NO2': 1 })).toBe('1 × -CH₃, 1 × -NO₂');
  });

  it('knows esters, aldehydes, ketones, nitriles, nitro groups, amines and halides', () => {
    expect(joback(jsonOf('CC(=O)OC')).groups).toEqual({ '-CH3': 2, '-COO- (ester)': 1 });
    expect(joback(jsonOf('CC=O')).groups).toEqual({ '-CH3': 1, 'O=CH- (aldehyde)': 1 });
    expect(joback(jsonOf('O=C1CCCCC1')).groups).toEqual({ '>C=O (ring)': 1, '-CH2- (ring)': 5 });
    expect(joback(jsonOf('CC#N')).groups).toEqual({ '-CH3': 1, '-CN': 1 });
    expect(joback(jsonOf('C[N+](=O)[O-]')).groups).toEqual({ '-CH3': 1, '-NO2': 1 });
    expect(joback(jsonOf('CCN(C)C')).groups).toEqual({ '-CH3': 3, '-CH2-': 1, '>N-': 1 });
    expect(joback(jsonOf('c1ccncc1')).groups).toEqual({ '=CH- (ring)': 5, '-N= (ring)': 1 });
    expect(joback(jsonOf('Oc1ccccc1Br')).groups).toEqual({ '-OH (phenol)': 1, '=CH- (ring)': 4, '=C< (ring)': 2, '-Br': 1 });
  });

  it('gives no estimate where no group fits, and says why', () => {
    const s = joback(jsonOf('CS(C)(=O)=O'));
    expect(s.tb).toBeNull();
    expect(s.missing).toMatch(/S with more than two bonds/);
    expect(joback(jsonOf('C[Si](C)(C)C')).missing).toMatch(/silicon/);
    expect(joback(jsonOf('CC=NC')).tm).toBeNull();
  });
});

describe('panel properties', () => {
  it('gathers counts, weights and the drug-likeness numbers', () => {
    const m = RDKit.get_mol('CC(=O)Oc1ccccc1C(=O)O');
    const p = panelProps(RDKit, m);
    m.delete();
    expect(p.counts).toEqual({ C: 9, H: 8, O: 4 });
    expect(p.weights.C).toBeCloseTo(12.011, 3);
    expect(p.tpsa).toBeCloseTo(63.6, 1);
    expect(p.mr).toBeGreaterThan(40);
    expect(p.joback.tb).not.toBeNull();
  });
});

describe('mass fragments', () => {
  it('splits acetophenone at the C–C bond into benzoyl and methyl radicals', () => {
    // atoms: 0 C(methyl) 1 C(=O) 2 O 3..8 ring
    const m = RDKit.get_mol('CC(=O)c1ccccc1');
    const mb = m.get_molblock();
    m.delete();
    const f = massFragments(RDKit, mb, [[0, 1]]);
    if ('error' in f) throw new Error(f.error);
    expect(f.map((x) => x.formula)).toEqual(['CH3', 'C7H5O']);
    expect(f[0].exact).toBeCloseTo(15.0235, 4);
    expect(f[1].exact).toBeCloseTo(105.0340, 4);
    expect(f[1].mw).toBeCloseTo(105.12, 2);
  });

  it('gives one piece when the broken bond is in a ring', () => {
    const m = RDKit.get_mol('C1CCCCC1');
    const mb = m.get_molblock();
    m.delete();
    const f = massFragments(RDKit, mb, [[0, 1]]);
    if ('error' in f) throw new Error(f.error);
    expect(f).toHaveLength(1);
    expect(f[0].formula).toBe('C6H12');
  });
});

describe('journal text from the Analysis panel', () => {
  it('writes HRMS and elemental analysis lines in ACS style', async () => {
    const { analysisRuns } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol('Cn1c(=O)c2c(ncn2C)n(C)c1=O');
    const props = panelProps(RDKit, m);
    const d = JSON.parse(m.get_descriptors());
    m.delete();
    const r = { formula: 'C8H10N4O2', exact: d.exactmw, mw: d.amw, charge: 0, smiles: '', props };
    const text = (runs: { text: string }[] | null) => runs!.map((x) => x.text).join('');
    expect(text(analysisRuns('hrms', r, '[M+H]+'))).toBe('HRMS (ESI) m/z: [M + H]+ Calcd for C8H11N4O2 195.0877; Found 000.0000.');
    expect(text(analysisRuns('hrms', r, '[M-H]-'))).toBe('HRMS (ESI) m/z: [M − H]− Calcd for C8H9N4O2 193.0731; Found 000.0000.');
    expect(text(analysisRuns('ea', r, '[M+H]+'))).toBe('Anal. Calcd for C8H10N4O2: C, 49.48; H, 5.19; N, 28.85. Found: C, 00.00; H, 00.00; N, 00.00.');
  });
});

describe('descriptor captions (Attach Descriptors)', () => {
  it('writes one line for each descriptor chosen, in order', async () => {
    const { descriptorRuns } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol('Cn1c(=O)c2c(ncn2C)n(C)c1=O');
    const props = panelProps(RDKit, m);
    const d = JSON.parse(m.get_descriptors());
    m.delete();
    const r = { formula: 'C8H10N4O2', exact: d.exactmw, mw: d.amw, charge: 0, smiles: '', props };
    const text = (runs: { text: string }[]) => runs.map((x) => x.text).join('');
    expect(text(descriptorRuns(r, ['formula', 'exact', 'mw'], '[M+H]+'))).toBe('C8H10N4O2\nExact Mass: 194.0804\nMol. Wt.: 194.19');
    expect(text(descriptorRuns(r, ['mw'], '[M+H]+'))).toBe('Mol. Wt.: 194.19');
    expect(text(descriptorRuns(r, ['mz'], '[M+Na]+'))).toBe('m/z: 217.0696 ([M+Na]+)');
    expect(text(descriptorRuns(r, [], '[M+H]+'))).toBe('');
  });
});

describe('solubility and volatility', () => {
  it("follows Delaney's ESOL equation", async () => {
    const { esolLogS } = await import('../src/chem/analysis');
    // benzene: Crippen logP 1.69, MW 78.11, no rotatable bonds, all aromatic (measured −1.64)
    expect(esolLogS(1.6866, 78.114, 0, 1)).toBeCloseTo(0.16 - 0.63 * 1.6866 - 0.0062 * 78.114 - 0.74, 6);
    expect(Math.abs(esolLogS(1.6866, 78.114, 0, 1)! - -1.64)).toBeLessThan(0.5);
  });

  it("gives ethanol's vapour pressure from its boiling point", async () => {
    const { vapourPressure } = await import('../src/chem/analysis');
    // measured 7.9 kPa at 25 °C (bp 78.4 °C)
    expect(vapourPressure(351.5, 1.3)! / 1000).toBeCloseTo(7.9, 0);
    // benzene: measured 12.7 kPa (bp 80.1 °C)
    expect(Math.abs(vapourPressure(353.2, 1)! / 1000 - 12.7)).toBeLessThan(1);
    // acetone: measured 30.8 kPa (bp 56.1 °C)
    expect(Math.abs(vapourPressure(329.2, 1.06)! / 1000 - 30.8)).toBeLessThan(1);
  });
});

describe('Analysis panel estimates', () => {
  it('gives pKa sites, solubility, vapour pressure and thermochemistry for one structure', async () => {
    const { analysisHtml } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol('OC(=O)c1ccccc1');
    const p = panelProps(RDKit, m);
    m.delete();
    expect(p.pka[0]).toMatchObject({ kind: 'acid', group: 'carboxylic acid' });
    expect(p.logS).toBeLessThan(0);
    expect(p.vp).toBeGreaterThan(0);
    expect(p.joback.tc).toBeGreaterThan(p.joback.tb!);
    const html = analysisHtml({ formula: 'C7H6O2', exact: 122.0368, mw: 122.12, charge: 0, smiles: 'O=C(O)c1ccccc1', props: p }, 0, '[M+H]+', {});
    expect(html).toContain('p<i>K</i><sub>a</sub> (est.)');
    expect(html).toContain('4.2');
    expect(html).toContain('Critical temperature');
    expect(html).toContain('logS (est.)');
  });
});

describe('Analysis panel ion list and name', () => {
  it('raises the charge of each ion in the list, and keeps the value as typed', async () => {
    const { adductText, ionSelectHtml } = await import('../src/ui/analysis-panel');
    expect(adductText('[M+H]+')).toBe('[M+H]⁺');
    expect(adductText('[M+2H]2+')).toBe('[M+2H]²⁺');
    expect(adductText('[M-H]-')).toBe('[M−H]⁻');
    expect(adductText('[M+H-H2O]+')).toBe('[M+H−H2O]⁺');
    const html = ionSelectHtml('[M+Na]+', ['[M+H]+', '[M+Na]+']);
    expect(html).toContain('<option value="[M+Na]+" selected>[M+Na]⁺</option>');
    // an ion typed elsewhere that isn't in the list is still offered
    expect(ionSelectHtml('[M+Li]+', ['[M+H]+'])).toContain('value="[M+Li]+" selected');
  });

  it('writes the name after the formula, not bold, with no SMILES or Calculator button', async () => {
    const { analysisHtml, nameHtml } = await import('../src/ui/analysis-panel');
    const name = nameHtml({ kind: 'found', name: 'pyridine' });
    const html = analysisHtml({ formula: 'C5H5N', exact: 79.0422, mw: 79.1, charge: 0, smiles: 'c1ccncc1' }, 0, '[M+H]+', { name, ions: ['[M+H]+'] });
    expect(html).toMatch(/<div class="formula"><b>C<sub>5<\/sub>H<sub>5<\/sub>N<\/b><span class="an-iupac"> – <span class="iupac"[^>]*>pyridine<\/span>/);
    expect(html).not.toContain('c1ccncc1');
    expect(html).not.toContain('Calculator');
    expect(html).toContain('select data-adduct');
    expect(nameHtml({ kind: 'idle' })).toBe('');
  });
});
