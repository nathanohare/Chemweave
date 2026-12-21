// @vitest-environment jsdom
// Reading and working out data (issue #1500): boiling points measured under vacuum, Hammett groups
// with a drawn E/Z double bond, mirror-image conformers, Newman projection labels, ORCA excited-state
// jobs, and NMR headings written with a hyphen. Every output and text here is written by hand.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { hammettSites } from '../src/chem/hammett-match';
import { HAMMETT } from '../src/kb/hammett';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
import { mergeConformers, symmetryOrder } from '../src/chem/conformer-rank';
import { groupLabel, type NewmanMol } from '../src/chem/newman';
import { atomLabelGraph } from '../src/chem/labels';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakLists } from '../src/chem/nmr/check';
import { analysisHtml, benchValues, ribbonRow } from '../src/ui/analysis-panel';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import type { FragmentResult } from '../src/worker/chem-worker';
import type { Compound } from '../src/chem/pubchem';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

const molOf = (smiles: string): string => {
  const m = RDKit.get_mol(smiles);
  try { return m.get_molblock(); } finally { m.delete(); }
};

describe('a boiling point and its pressure', () => {
  // read as the Analysis panel does, from the texts PubChem's sources give, for a structure without estimates of its own
  const r = { formula: { C: 6, H: 14 }, charge: 0, mw: 86.18, exact: 86.1096, props: null } as unknown as FragmentResult;
  const compound = (boilingPoint: string[]) => ({ density: [], meltingPoint: [], boilingPoint }) as unknown as Compound;
  const read = (texts: string[]) => benchValues(r, compound(texts)).bp;
  it('takes the value at 760 mmHg, not one measured under vacuum before it', () => {
    expect(read(['118 °C at 10 mm Hg', '245 °C at 760 mm Hg'])).toEqual({ v: 245, measured: true });
    expect(read(['118 °C at 10 mm Hg; 245 °C at 760 mm Hg'])).toEqual({ v: 245, measured: true });
    expect(read(['118 °C at 10 mm Hg', '245 °C'])).toEqual({ v: 245, measured: true });
    expect(read(['212 °F (100 °C) at 760 mm Hg'])).toEqual({ v: 100, measured: true });
    expect(read(['100 °C at 1,013 hPa'])).toEqual({ v: 100, measured: true });
  });

  it('works out the value at 1 atm from one under vacuum, in any unit', () => {
    // By hand: T = 391.15 K, L = ln(760/10) = 4.3307, ΔS/R = 88/8.314 + 0.63 L = 13.313, so
    // Tb = 391.15 (1 + 4.3307/13.313) = 518.4 K = 245.2 °C (Trouton's rule and Clausius–Clapeyron).
    // 10 mmHg = 1.333 kPa = 13.33 hPa = 0.01316 atm (NIST SP 811, appendix B.8: 1 atm = 760 mmHg = 101.325 kPa).
    for (const p of ['10 mmHg', '10 mm Hg', '10 Torr', '13.33 mbar', '13.33 hPa', '1.333 kPa', '1333 Pa', '0.01316 atm', '0.01333 bar']) {
      const got = read([`118 °C at ${p}`])!;
      expect(got.measured, p).toBe(false);
      expect(got.v, p).toBeCloseTo(245.2, 0);
      expect(got.from, p).toEqual({ c: 118, pressure: p });
    }
    // a range: 118 °C goes with 10 mmHg, its first end
    expect(read(['118-122 °C at 10-12 mm Hg'])!.v).toBeCloseTo(245.2, 0);
    expect(read(['118 °C (10–10 Torr)'])!.v).toBeCloseTo(245.2, 0);
    expect(read(['At 10 mm Hg: 118 °C'])!.v).toBeCloseTo(245.2, 0);
    // of two under vacuum, the one nearer 1 atm
    expect(read(['80 °C at 1 mm Hg', '118 °C at 10 mm Hg'])!.from).toEqual({ c: 118, pressure: '10 mm Hg' });
  });

  it('gives no value it can\'t carry to 1 atm', () => {
    for (const t of ['118 °C at 0.01 mm Hg', '118 °C at 1X10-3 mm Hg', '118 °C in vacuo', '118 °C at 10 mm Hg (decomposes)', '10 mm Hg at 25 °C', '78,5 °C', '']) expect(read([t]), t).toBeUndefined();
  });

  it('is shown in the panel as an estimate in italics, with the measurement in its tooltip', () => {
    const c = compound(['118 °C at 10 mm Hg']);
    const bench = benchValues(r, c);
    expect(bench.bp).toMatchObject({ measured: false, from: { c: 118, pressure: '10 mm Hg' } });
    const html = analysisHtml(r, 0, '[M+H]+', { bench, prefs: DEFAULT_ANALYSIS });
    expect(html).toMatch(/<i>245(?:\.\d)? °C<\/i><span class="an-est" title="Measured: 118(?:\.0)? °C at 10 mm Hg \(PubChem\)\. Shown: estimated at 1 atm/);
    expect(ribbonRow('bp', r, '[M+H]+', DEFAULT_ANALYSIS, bench)!.label).toContain('est.');
    expect(benchValues(r, { ...c, boilingPoint: ['118 °C at 10 mm Hg', '245 °C at 760 mm Hg'] }).bp).toEqual({ v: 245, measured: true });
  });
});

describe('Hammett constants of groups with a drawn E/Z double bond', () => {
  const at = (smiles: string, core: string) => {
    const r = hammettSites(RDKit, smiles, core);
    if ('error' in r) throw new Error(r.error);
    return r.sites.map((s) => [s.place, s.row < 0 ? 'none' : HAMMETT[s.row].group]);
  };
  const aniline = '[NH2:1]c1ccc(*)cc1';
  const row = (smiles: string) => HAMMETT.find((h) => h.smiles === smiles)!.group;
  it('finds styryl, phenylazo, 2-nitrovinyl and propenyl', () => {
    expect(at('Nc1ccc(/C=C/c2ccccc2)cc1', aniline)).toEqual([['para', row('[*]/C=C/c1ccccc1')]]);
    expect(at('Nc1ccc(/N=N/c2ccccc2)cc1', aniline)).toEqual([['para', row('[*]/N=N/c1ccccc1')]]);
    expect(at('Nc1ccc(/C=C/[N+](=O)[O-])cc1', aniline)).toEqual([['para', row('[*]/C=C/[N+](=O)[O-]')]]);
    // (written from the other end, so the bond's two named atoms come in the other order)
    expect(at('C/C=C/c1ccc(N)cc1', aniline)).toEqual([['para', 'CH=CHMe (E)']]);
  });
  it('finds one counted from an attachment point', () => {
    expect(at('*c1ccc(/C=C/c2ccccc2)cc1', 'wavy')).toEqual([['para', row('[*]/C=C/c1ccccc1')]]);
  });
});

describe('mirror-image conformers', () => {
  const RT = 0.0019872043 * 298.15;
  const ratio = (m: Model3d, k: number) => (m.conformers[k].population! / m.conformers[0].population!) * Math.exp((m.conformers[k].energy! - m.conformers[0].energy!) / RT);
  const opts = { starts: 100, window: 10, rmsd: 0.5 };
  it('counts both gauche forms of butane: gauche to anti is 2 exp(−ΔE/RT)', () => {
    // (by hand: the end methyls are 60° apart one way or the other, two mirror images, or 180° apart, one form)
    for (const m of [searchModel(molOf('CCCC'), opts)!, buildModel(molOf('CCCC'), 12, 1)!]) {
      expect(m.conformers).toHaveLength(2);
      expect(ratio(m, 1)).toBeCloseTo(2, 6);
      expect(m.conformers.map((c) => c.degeneracy ?? 1)).toEqual([1, 2]);
    }
  }, 60000);
  it('counts pentane\'s forms: one anti-anti, four anti-gauche, two gauche-gauche of one hand', () => {
    // (by hand: gauche at either end and of either hand is 2 × 2 = 4; g+g+ and g−g−, each the same from either end, 2)
    const m = searchModel(molOf('CCCCC'), opts)!;
    expect(ratio(m, 1)).toBeCloseTo(4, 6);
    expect(ratio(m, 2)).toBeCloseTo(2, 6);
  }, 60000);
  it('lists a symmetric molecule\'s one shape once', () => {
    for (const s of ['CC', 'CC(C)(C)C', 'c1ccccc1', 'CCC']) {
      const m = searchModel(molOf(s), { ...opts, starts: 30 })!;
      expect(m.conformers, s).toHaveLength(1);
      expect(m.conformers[0].degeneracy ?? 1, s).toBe(1);
    }
    // a stereocenter's mirror image is another molecule: (R)-butan-2-ol's forms count once each
    expect(searchModel(molOf('CC[C@@H](C)O'), opts)!.conformers.every((c) => (c.degeneracy ?? 1) === 1)).toBe(true);
  }, 60000);
  it('knows a shape\'s symmetry (orders of the point groups D3d, Td, D6h, C2h and C2)', () => {
    const order = (m: Model3d, k = 0) => symmetryOrder(m.atoms, m.bonds, m.conformers[k].xyz);
    const one = (s: string) => searchModel(molOf(s), { ...opts, starts: 30 })!;
    expect(order(one('CC'))).toBe(12);
    expect(order(one('CC(C)(C)C'))).toBe(24);
    expect(order(one('c1ccccc1'))).toBe(24);
    const butane = one('CCCC');
    expect([order(butane), order(butane, 1)]).toEqual([4, 2]);
  }, 60000);
  it('shares the count between two gauche forms listed for a Newman projection', () => {
    const m = searchModel(molOf('CCCC'), opts)!;
    const g = m.conformers[1];
    const both = mergeConformers(m.atoms, m.conformers, [{ xyz: g.xyz.map((v, i) => (i % 3 === 2 ? -v : v)), energy: g.energy! }], undefined, m.bonds);
    expect(both).toHaveLength(3);
    expect(both[1].population).toBeCloseTo(both[2].population!, 9);
    expect(both[1].population! + both[2].population!).toBeCloseTo(g.population!, 9);
  }, 60000);
});

describe('short labels in Newman projections', () => {
  /** The label of the group `smiles` on a methyl carbon, its hydrogens drawn. */
  const label = (smiles: string): string => {
    const plain = RDKit.get_mol('C' + smiles), m = RDKit.get_mol(plain.add_hs());
    const { molecules: [x], defaults: d } = JSON.parse(m.get_json());
    plain.delete(); m.delete();
    const mol: NewmanMol = {
      atoms: x.atoms.map((a: { z?: number; chg?: number }) => ({ z: a.z ?? d.atom.z, charge: a.chg ?? 0 })),
      bonds: x.bonds.map((b: { atoms: number[]; bo?: number }) => ({ a: b.atoms[0], b: b.atoms[1], order: b.bo ?? 1 })),
    };
    const text = groupLabel(mol, 1, 0);
    // (read back as a typed label it is the same group: no atom left out or added)
    if (!/R|Ar/.test(text)) {
      const heavy = (zs: number[]) => zs.filter((z) => z !== 1).sort((p, q) => p - q);
      expect(heavy(atomLabelGraph({ label: text })!.atoms.map((a) => a.z)), text).toEqual(heavy(mol.atoms.slice(1).map((a) => a.z)));
    }
    return text;
  };
  it('writes each common group its own way', () => {
    // no source needed: each SMILES is the group its label names, written out atom by atom
    const want: Record<string, string> = {
      'Oc1ccccc1': 'OPh', 'Nc1ccccc1': 'NHPh', 'NC(C)=O': 'NHAc', 'C(=O)c1ccccc1': 'Bz', 'CC#N': 'CH2CN', 'CC(=O)O': 'CH2CO2H', 'CCBr': 'CH2CH2Br',
      'OCc1ccccc1': 'OBn', 'OS(=O)(=O)c1ccc(C)cc1': 'OTs', 'OS(C)(=O)=O': 'OMs', 'O[Si](C)(C)C(C)(C)C': 'OTBS', 'NC(=O)OC(C)(C)C': 'NHBoc', 'N=[N+]=[N-]': 'N3',
      'Sc1ccccc1': 'SPh', 'C1CCCCC1': 'Cy', 'C(=O)NC': 'CONHMe', 'CC=C': 'CH2CH=CH2', 'C(O)C': 'CH(OH)CH3', 'C(F)(F)C(F)(F)F': 'CF2CF3',
    };
    for (const [smiles, text] of Object.entries(want)) expect(label(smiles), smiles).toBe(text);
  });
  it('still ends a long or unnamed group in R, or Ar for a substituted benzene ring', () => {
    expect(label('CCCCCCC')).toBe('CH2CH2CH2CH2R');
    expect(label('OC(=O)CCCCCC')).toBe('OCOR');
    expect(label('Oc1ccc(Cl)cc1')).toBe('OAr');
    expect(label('C1CC1')).toBe('CHR');
  });
});

describe('ORCA excited-state jobs', () => {
  // The input echo, the "JOB NUMBER" banner, the excited states' heading, "FINAL SINGLE POINT ENERGY"
  // and the %tddft keywords (IRoot 1 and IRootMult singlet when not given) as the ORCA 6.1 manual has
  // them ("Excited States via RPA, CIS, TD-DFT and SF-TDA",
  // https://www.faccts.de/docs/orca/6.1/manual/contents/spectroscopyproperties/tddft.html); a made-up
  // geometry and energies.
  const xyz = '---------------------------------\nCARTESIAN COORDINATES (ANGSTROEM)\n---------------------------------\n  C      0.000000    0.000000    0.000000\n  O      0.000000    0.000000    1.210000\n  H      0.940000    0.000000   -0.540000\n  H     -0.940000    0.000000   -0.540000\n\n';
  const echo = (lines: string[]) => lines.map((l, i) => `|${String(i + 1).padStart(3)}> ${l}`).join('\n') + '\n';
  const states = '------------------------------------\nTD-DFT/TDA EXCITED STATES (SINGLETS)\n------------------------------------\n\nSTATE  1:  E=   0.150000 au      4.082 eV    32921.2 cm**-1 <S**2> =   0.000000 Mult 1\n\n';
  const energy = (e: number) => `FINAL SINGLE POINT ENERGY      ${e.toFixed(12)}\n`;
  const file = (input: string[], body: string) => `                                 * O   R   C   A *\n${echo(input)}${body}\n                             ****ORCA TERMINATED NORMALLY****\n`;
  const td = ['! B3LYP def2-SVP', '%tddft', '  NRoots 5 # five', '  IRoot 2', 'end', '* xyz 0 1', '*'];

  it('names the energy as the excited state\'s, with its root and level', () => {
    const r = readQmOutput(file(td, xyz + states + energy(-114.25)), 'td.out')!;
    expect(r).toMatchObject({ scf: -114.25, energyFrom: 'TD-DFT excited-state', excitedRoot: 2, excitedSpin: 'singlets', theory: 'TD-B3LYP/def2-SVP' });
    const t = readQmOutput(file(['! B3LYP def2-SVP', '%TDDFT NRoots 5 Triplets true IRootMult Triplet end', '* xyz 0 1', '*'], xyz + states + energy(-114.25)), 't.out')!;
    expect(t).toMatchObject({ excitedRoot: 1, excitedSpin: 'triplets' });
    const cis = readQmOutput(file(['! HF def2-SVP', '%cis NRoots 1 end', '* xyz 0 1', '*'], xyz + states + energy(-113.5)), 'cis.out')!;
    expect(cis).toMatchObject({ energyFrom: 'CIS excited-state', theory: 'CIS/def2-SVP' });
    // (a ground-state job, and one whose block is only a comment, stay as they were)
    const ground = readQmOutput(file(['! B3LYP def2-SVP', '# %tddft NRoots 5 end', '* xyz 0 1', '*'], xyz + energy(-114.4)), 'g.out')!;
    expect(ground.energyFrom).toBeUndefined();
    expect(ground.theory).toBe('B3LYP/def2-SVP');
  });

  it('doesn\'t add the ground state\'s thermal corrections to it, and says so', () => {
    const thermal = 'VIBRATIONAL FREQUENCIES\n\n   6:    1200.00 cm**-1\n\nNORMAL MODES\n\nTotal Enthalpy                    ...   -114.370000 Eh\nFinal Gibbs free energy         ...   -114.395000 Eh\n';
    const input = ['! B3LYP def2-SVP Opt Freq', '* xyz 0 1', '*', '$new_job', ...td];
    const r = readQmOutput(file(input, xyz + energy(-114.4) + thermal + '$$$$$$$$$$$$$$$$  JOB NUMBER  2 $$$$$$$$$$$$$$\n' + xyz + states + energy(-114.25)), 'f.out')!;
    expect(r.scf).toBe(-114.25);
    expect(r.free).toBeNull();
    expect(r.enthalpy).toBeNull();
    expect(r.note).toMatch(/job 1 .*are the ground state's, so they are not used with the TD-DFT excited-state energy of job 2/);
  });
});

describe('NMR headings joined by a hyphen', () => {
  // toluene in CDCl3 with rounded, made-up shifts (this tests the reading of the text)
  const shifts = (text: string) => parsePeakLists(text).map((l) => [l.nuc, l.peaks.map((p) => p.value)]);
  const want = [['1H', [7.2, 2.35]], ['13C', [137.8, 129, 21.4]]];
  it('reads 1H-NMR and 13C-NMR as two lists', () => {
    for (const [h, c] of [['1H-NMR', '13C-NMR'], ['1H–NMR', '13C–NMR'], ['1H‑NMR', '13C{1H}-NMR'], ['1 H-NMR', '13 C-{1H} NMR'], ['¹H-NMR', '¹³C - NMR'], ['1H NMR', '13C NMR']]) {
      expect(shifts(`${h} (400 MHz, CDCl3) δ 7.20 (m, 5H), 2.35 (s, 3H). ${c} (101 MHz, CDCl3) δ 137.8, 129.0, 21.4.`), h + c).toEqual(want);
    }
  });
  it('ends a list at 19F-NMR and 31P-NMR', () => {
    for (const x of ['19F-NMR (376 MHz, CDCl3) δ -63.1', '31P–NMR (162 MHz, CDCl3) δ 25.3']) {
      expect(shifts(`13C-NMR (101 MHz, CDCl3) δ 137.8, 129.0, 21.4. ${x}.`), x).toEqual([want[1]]);
    }
  });
});
