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
import { groupLabel, torsion, type NewmanMol } from '../src/chem/newman';
import { atomLabelGraph } from '../src/chem/labels';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakLists } from '../src/chem/nmr/check';
import { analysisHtml, benchValues, ribbonRow } from '../src/ui/analysis-panel';
import { AnalysisBox } from '../src/ui/canvas-ribbon-boxes';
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

  it('pairs each temperature with its own pressure when the pressure comes first', () => {
    for (const t of ['760 mm Hg: 245 °C, 10 mm Hg: 118 °C', '10 mm Hg: 118 °C, 760 mm Hg: 245 °C', 'at 10 mm Hg 118 °C and at 760 mm Hg 245 °C', '118 °C at 10 mm Hg, 760 mm Hg: 245 °C', '118 °C at 10 mm Hg, 245 °C at 760 mm Hg', '10 mm Hg: 118, 760 mm Hg: 245 °C']) expect(read([t]), t).toEqual({ v: 245, measured: true });
    expect(read(['1 mm Hg: 80 °C, 10 mm Hg: 118 °C'])!.from).toEqual({ c: 118, pressure: '10 mm Hg' });
  });
  it('reads a pressure as a power of ten, against "bp", and in other units of mercury', () => {
    // 20 mmHg written as a power of ten; by hand, as above: L = ln(760/20) = 3.6376, ΔS/R = 12.876, Tb = 391.15 × 1.28251 = 501.7 K = 228.5 °C
    for (const p of ['2.00E+01 mm Hg', '2X10+1 mm Hg', '20 mm of Hg', '2 cm Hg']) expect(read([`118 °C at ${p}`])!.v, p).toBeCloseTo(228.5, 0);
    for (const t of ['bp10 118 °C', 'b.p.10: 118 °C', 'bp₁₀ 118 °C']) expect(read([t]), t).toMatchObject({ measured: false, from: { c: 118, pressure: '10 mmHg' } });
    for (const p of ['760 mm of Hg', '1 atmosphere', '29.92 inHg', '76 cm Hg']) expect(read([`245 °C at ${p}`]), p).toEqual({ v: 245, measured: true });
    // (10 inHg is 254 mmHg, half an atmosphere 380 mmHg: an estimate above the reading)
    for (const p of ['10 inHg', '0.5 atmosphere']) { const got = read([`118 °C at ${p}`])!; expect(got.measured, p).toBe(false); expect(got.v, p).toBeGreaterThan(130); }
    // (a micron of mercury is 0.001 mmHg: too far to carry to 1 atm)
    for (const p of ['10 umHg', '10 µm Hg', '10 microns', '10 mTorr']) expect(read([`118 °C at ${p}`]), p).toBeUndefined();
  });
  it('doesn\'t take the temperature a compound decomposes at over one it boils at', () => {
    expect(read(['118 °C at 10 mm Hg', 'Decomposes at 250 °C'])).toMatchObject({ measured: false, from: { c: 118, pressure: '10 mm Hg' } });
    // (it would decompose before the 245 °C it is estimated to boil at)
    expect(read(['118 °C at 10 mm Hg', 'Decomposes at 200 °C'])).toBeUndefined();
    expect(read(['Decomposes at 250 °C'])).toEqual({ v: 250, measured: true });
    expect(read(['Boils with decomposition at 200 °C'])).toEqual({ v: 200, measured: true });
    // (said after the temperature, as most sources write it)
    for (const t of ['(decomposes)', 'with decomposition', '(dec.)', ', decomposes', '(F) (decomposes)']) {
      expect(read(['118 °C at 10 mm Hg', `250 °C ${t.replace('(F)', '(482 °F)')}`]), t).toMatchObject({ measured: false, from: { c: 118, pressure: '10 mm Hg' } });
      expect(read(['118 °C at 10 mm Hg', `200 °C ${t.replace('(F)', '(392 °F)')}`]), t).toBeUndefined();
    }
    expect(read(['118 °C at 10 mm Hg', 'Boiling point: 250 °C (decomposes)'])).toEqual({ v: 250, measured: true });
    expect(read(['118 °C at 10 mm Hg', '250 °C at 760 mm Hg (decomposes)'])).toEqual({ v: 250, measured: true });
    expect(read(['250 °C (decomposes)'])).toEqual({ v: 250, measured: true });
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
    const row = ribbonRow('bp', r, '[M+H]+', DEFAULT_ANALYSIS, bench)!;
    expect(row.label).toContain('est.');
    expect(row).toMatchObject({ italic: true, title: expect.stringMatching(/^Measured: 118(?:\.0)? °C at 10 mm Hg \(PubChem\)\. Shown: estimated at 1 atm/) });
    // and in the ribbon's box itself
    const box = new AnalysisBox(document.createElement('div'));
    box.set({ formula: 'C<sub>6</sub>H<sub>14</sub>', rows: [row, null, null], simple: row });
    for (const el of box.button.querySelectorAll<HTMLElement>('.cr-an-v')) { expect(el.title).toContain('at 10 mm Hg'); expect(el.style.fontStyle).toBe('italic'); }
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
  it('tells E from Z', () => {
    // Hansch, Leo and Taft, Table I: CH=CHCF3 (Z) σp 0.17, (E) 0.27
    const sp = (smiles: string) => HAMMETT.find((h) => h.group === at(smiles, aniline)[0][1])?.sp;
    for (const drawn of [(s: string) => s, molOf]) {
      expect(sp(drawn('Nc1ccc(/C=C/C(F)(F)F)cc1'))).toBe(0.27);
      expect(sp(drawn('Nc1ccc(/C=C\\C(F)(F)F)cc1'))).toBe(0.17);
      // the table has only the E form of these (and only the E oxime)
      for (const z of ['Nc1ccc(/C=C\\c2ccccc2)cc1', 'Nc1ccc(/C=C\\C)cc1', 'Nc1ccc(/N=N\\c2ccccc2)cc1']) expect(at(drawn(z), aniline), z).toEqual([['para', 'none']]);
      // one it doesn't say the geometry of
      for (const s of ['Nc1ccc(/C=C/C#N)cc1', 'Nc1ccc(/C=C\\C#N)cc1']) expect(at(drawn(s), aniline), s).toEqual([['para', 'CH=CHCN']]);
    }
    // no geometry drawn: the only row, but neither of two
    expect(at('Nc1ccc(C=Cc2ccccc2)cc1', aniline)).toEqual([['para', row('[*]/C=C/c1ccccc1')]]);
    expect(at('Nc1ccc(C=CC(F)(F)F)cc1', aniline)).toEqual([['para', 'none']]);
  }, 20000);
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
  /** An alkane's carbons and hydrogens at ideal angles (109.47°, C–C 1.53 Å, C–H 1.09 Å), its inner C–C bonds at the torsions given. */
  const alkane = (torsions: number[]) => {
    type P = number[];
    const sub = (p: P, q: P) => p.map((v, i) => v - q[i]);
    const cross = (p: P, q: P) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const unit = (p: P) => p.map((v) => v / Math.hypot(...p));
    const cosT = -1 / 3, sinT = Math.sqrt(8) / 3;
    // the atom at distance d from c, at the tetrahedral angle to b and torsion phi from a
    const place = (a: P, b: P, c: P, d: number, phi: number): P => {
      const u = unit(sub(c, b)), n = unit(cross(sub(b, a), u)), m = cross(n, u), t = (phi * Math.PI) / 180;
      return c.map((v, i) => v + d * (-cosT * u[i] + sinT * (Math.cos(t) * m[i] + Math.sin(t) * n[i])));
    };
    const c: P[] = [[0, 0, 0], [1.53, 0, 0]];
    c.push(place([0, 1, 0], c[0], c[1], 1.53, 180));
    for (const t of torsions) c.push(place(c[c.length - 3], c[c.length - 2], c[c.length - 1], 1.53, t));
    const n = c.length, atoms = c.map(() => ({ z: 6 })), xyz = [...c], bonds = c.slice(1).map((_, i) => ({ a: i, b: i + 1 }));
    const h = (on: number, p: P) => { bonds.push({ a: on, b: atoms.length }); atoms.push({ z: 1 }); xyz.push(p); };
    for (let i = 1; i < n - 1; i++) for (const s of [1, -1]) {
      const e = unit(sub(c[i], c[i - 1].map((v, k) => (v + c[i + 1][k]) / 2))), w = unit(cross(sub(c[i + 1], c[i]), sub(c[i - 1], c[i])));
      h(i, c[i].map((v, k) => v + 1.09 * (e[k] * Math.sqrt(1 / 3) + s * w[k] * Math.sqrt(2 / 3))));
    }
    for (const t of [60, 180, 300]) { h(0, place(c[2], c[1], c[0], 1.09, t)); h(n - 1, place(c[n - 3], c[n - 2], c[n - 1], 1.09, t)); }
    return { atoms, bonds, xyz: xyz.flat() };
  };
  it('counts a longer chain\'s forms: 4 for a gauche bond, 2 for one in the middle', () => {
    // (by hand: all anti is C2h, order 4. One gauche bond in the middle keeps the twofold axis through
    // it, C2, order 2; anywhere else nothing is left, order 1. A gauche bond can be of either hand and,
    // unless in the middle, at either end: 4 forms or 2, which is 4 over the order.)
    for (const n of [6, 8, 10]) {
      const inner = n - 3, form = (at: number) => alkane(Array.from({ length: inner }, (_, i) => (i === at ? 60 : 180)));
      const order = (at: number) => { const m = form(at); return symmetryOrder(m.atoms, m.bonds, m.xyz); };
      expect(order(-1), `C${n} anti`).toBe(4);
      for (let i = 0; i < inner; i++) expect(order(i), `C${n} gauche at bond ${i + 1}`).toBe(i === (inner - 1) / 2 ? 2 : 1);
    }
    const m = searchModel(molOf('CCCCCC'), { ...opts, window: 1 })!;
    // hexane's two lowest gauche forms, end (4) and middle (2), over the one anti form
    expect(m.conformers.slice(0, 3).map((c) => (c.degeneracy ?? 1) / (m.conformers[0].degeneracy ?? 1)).sort()).toEqual([1, 2, 4]);
  }, 60000);
  it('counts both gauche forms with a second molecule drawn beside', () => {
    const m = searchModel(molOf('CCCC.OC(=O)C(F)(F)F'), { ...opts, starts: 60 })!;
    // each conformer by butane's C–C–C–C torsion (its four carbons are drawn first)
    const forms = m.conformers.map((c) => ({ gauche: Math.abs(torsion(c.xyz, 0, 1, 2, 3)) < 120, n: symmetryOrder(m.atoms, m.bonds, c.xyz) }));
    const anti = forms.filter((f) => !f.gauche).map((f) => f.n), gauche = forms.filter((f) => f.gauche).map((f) => f.n);
    expect(anti.length && gauche.length).toBeTruthy();
    expect(Math.max(...anti) / Math.max(...gauche)).toBe(2);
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
  });
  it('writes R for a ring without a short name and Ar for an aromatic one', () => {
    // no source needed: each SMILES is a ring written out atom by atom, and its label says only which kind it is
    const want: Record<string, string> = {
      'C1CC1': 'R', 'OC1CCCC1': 'OR', 'N1CCCCC1': 'R', 'CC1CC1': 'CH2R', 'C(=O)c1ccc(C)cc1': 'COAr', 'C(=O)Oc1ccc(C)cc1': 'CO2Ar', 'C(=O)C1CC1': 'COR',
      'c1ccccn1': 'Ar', 'Oc1cccnc1': 'OAr', 'c1ccco1': 'Ar', 'c1ccc2ccccc2c1': 'Ar', 'c1cccc2ccccc12': 'Ar', 'C1=CC(=O)C=CC1=O': 'R',
    };
    for (const [smiles, text] of Object.entries(want)) expect(label(smiles), smiles).toBe(text);
    // 2-naphthyl on a methyl, its double bonds drawn both ways round the joined ring (each hydrogen drawn)
    const naphthyl = (double: string) => {
      const ring: [number, number][] = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 1], [4, 9]];
      const hs = [2, 3, 5, 6, 7, 8, 10];
      const two = double.split(' ');
      return groupLabel({
        atoms: [...Array.from({ length: 11 }, () => ({ z: 6, charge: 0 })), ...hs.map(() => ({ z: 1, charge: 0 }))],
        bonds: [{ a: 0, b: 1, order: 1 }, ...ring.map(([a, b]) => ({ a, b, order: two.includes(`${a}-${b}`) ? 2 : 1 })), ...hs.map((a, i) => ({ a, b: 11 + i, order: 1 }))],
      }, 1, 0);
    };
    for (const d of ['1-2 3-4 5-6 7-8 9-10', '10-1 2-3 4-9 5-6 7-8', '10-1 2-3 4-5 6-7 8-9']) expect(naphthyl(d), d).toBe('Ar');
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

  it('takes a later ground-state job\'s energy, not a TD-DFT job\'s before it', () => {
    const thermal = 'Electronic energy                ...   -114.400000 Eh\nTotal Enthalpy                    ...   -114.370000 Eh\nFinal Gibbs free energy         ...   -114.395000 Eh\n';
    const input = ['! B3LYP def2-SVP Opt Freq', '* xyz 0 1', '*', '$new_job', ...td, '$new_job', '! DLPNO-CCSD(T) def2-TZVP', '* xyz 0 1', '*'];
    const banner = (n: number) => `$$$$$$$$$$$$$$$$  JOB NUMBER  ${n} $$$$$$$$$$$$$$\n`;
    const r = readQmOutput(file(input, xyz + energy(-114.4) + thermal + banner(2) + xyz + states + energy(-114.25) + banner(3) + xyz + energy(-114.3)), 'f.out')!;
    expect(r).toMatchObject({ scf: -114.3, theory: 'DLPNO-CCSD(T)/def2-TZVP//B3LYP/def2-SVP' });
    expect(r.energyFrom).toBeUndefined();
    // by hand: G = −114.300 + (−114.395 + 114.400), H = −114.300 + (−114.370 + 114.400)
    expect(r.free).toBeCloseTo(-114.295, 9);
    expect(r.enthalpy).toBeCloseTo(-114.27, 9);
    expect(r.note).toMatch(/TD-DFT excited-state energy .*in job 2: not used/);
  });

  it('gives thermal values only with the energy of the state they are for', () => {
    // (the thermochemistry names its electronic energy, as in https://github.com/cclib/cclib/blob/master/data/ORCA/basicORCA6.0/dvb_ir.out)
    const thermal = (el: number) => `VIBRATIONAL FREQUENCIES\n\n   6:    1200.00 cm**-1\n\nNORMAL MODES\n\nElectronic energy                ...   ${el.toFixed(8)} Eh\nTotal Enthalpy                    ...   ${(el + 0.03).toFixed(8)} Eh\nFinal Gibbs free energy         ...   ${(el + 0.005).toFixed(8)} Eh\n`;
    const job = (el: number) => readQmOutput(file(['! B3LYP def2-SVP Freq', ...td.slice(1)], xyz + states + energy(-114.25) + thermal(el)), 'tf.out')!;
    expect(job(-114.4)).toMatchObject({ scf: -114.25, free: null, enthalpy: null, imaginary: null, note: expect.stringMatching(/not shown to be the excited state's/) });
    const own = job(-114.25);
    expect(own.free).toBeCloseTo(-114.245, 9);
    expect(own.enthalpy).toBeCloseTo(-114.22, 9);
    expect(own.note).toBeUndefined();
  });

  it('lets the energies the output prints say which state the final energy is', () => {
    // laid out as in a published ORCA 6.0 TD-DFT single point (cclib's test data), with made-up energies; there E(tot) is the final energy:
    // https://github.com/cclib/cclib/blob/master/data/ORCA/basicORCA6.0/dvb_td.out
    const sum = '-----------------------\nCIS/TD-DFT TOTAL ENERGY\n-----------------------\n\n    E(SCF)  =   -114.400000000 Eh\n    DE(CIS) =      0.150000000 Eh (Root  1)\n    ----------------------------- ---------\n    E(tot)  =   -114.250000000 Eh\n\n';
    const input = ['! rks b3lyp sto-3g', '%tddft nroots 5 end', '* xyz 0 1', '*'];
    expect(readQmOutput(file(input, xyz + states + sum + energy(-114.250000000000)), 'td.out')).toMatchObject({ scf: -114.250000000000, energyFrom: 'TD-DFT excited-state', excitedRoot: 1 });
    // (one whose final energy is the SCF energy alone is the ground state's)
    const g = readQmOutput(file(input, xyz + states + sum + energy(-114.400000000)), 'td.out')!;
    expect(g.energyFrom).toBeUndefined();
    expect(g.theory).toBe('B3LYP/sto-3g');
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
  it('reads one broken at the hyphen, with a horizontal bar, or with APT', () => {
    for (const [h, c] of [['1H-\nNMR', '13C-\nNMR'], ['1H\u2015NMR', '13C\u2015NMR'], ['1H-NMR', '13C APT-NMR'], ['1H NMR', '13C{1H}-APT NMR']]) {
      expect(shifts(`${h} (400 MHz, CDCl3) δ 7.20 (m, 5H), 2.35 (s, 3H). ${c} (101 MHz, CDCl3) δ 137.8, 129.0, 21.4.`), h + c).toEqual(want);
    }
  });
  it('ends a list at 19F-NMR and 31P-NMR', () => {
    for (const x of ['19F-NMR (376 MHz, CDCl3) δ -63.1', '31P–NMR (162 MHz, CDCl3) δ 25.3']) {
      expect(shifts(`13C-NMR (101 MHz, CDCl3) δ 137.8, 129.0, 21.4. ${x}.`), x).toEqual([want[1]]);
    }
  });
});
