// Batch 1032: NMR, properties and analysis low-severity fixes. Each fix's test fails on the code
// before it. Symbols new in this batch are imported at run time (`later`), so the file still loads there.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACIDS_TABLE } from '../src/kb/lab-tables';
import { hasStereoisomers } from '../src/chem/nmr/measured';
import { namerGraph } from '../src/chem/namer-graph';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings } from '../src/si/nmr';
import { formatNmr } from '../src/si/format';
import { predictSpectrum } from '../src/chem/nmr/spectrum';
import { protonGroups, type JGraph } from '../src/chem/nmr/coupling';
import { envCodes } from '../src/chem/nmr/env';
import type { NamerGraph } from '../src/chem/namer-graph';
import { molProps, panelProps } from '../src/chem/props';
import { propertyValue, type MolProps } from '../src/sheet/properties';
import { estimatePka } from '../src/chem/pka';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('Measured NMR shifts ▸ stereoisomers of cages', () => {
  const stereo = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return hasStereoisomers(namerGraph(m)); } finally { m.delete(); } };

  it('sees no cis/trans isomers in cubane or methylcubane', () => {
    // each corner of a cage is held in one configuration by the cage itself: cubane and
    // methylcubane each have one structure, with no stereoisomers (Nomenclature of Organic Chemistry, IUPAC Recommendations and Preferred Names
    // 2013, P-93, configuration and its stereodescriptors)
    for (const smiles of ['C12C3C4C1C5C2C3C45', 'CC12C3C4C1C5C2C3C45']) expect(stereo(smiles), smiles).toBe(false);
  });

  it('sees no cis/trans isomers in prismane', () => {
    // (prismane, tetracyclo[2.2.0.0²,⁶.0³,⁵]hexane, is one compound, its corners held by the cage
    // as cubane's are: IUPAC Recommendations 2013, P-93)
    expect(stereo('C12C3C1C4C2C34')).toBe(false);
  });

  it('(guard) still sees cis and trans at a real ring fusion', () => {
    // cis- and trans-decalin, -hydrindane and -9-methyldecalin are distinct compounds, as are the
    // isomers of perhydrophenalene (IUPAC Recommendations 2013, P-93)
    for (const smiles of ['C1CCC2CCCCC2C1', 'C1CCC2CCCC2C1', 'CC12CCCCC1CCCC2']) expect(stereo(smiles), smiles).toBe(true);
  });

  it('(guard) still sees cis and trans in perhydrophenalene, whose central atom has a short path round it', () => {
    // perhydrophenalene (dodecahydro-1H-phenalene) has cis and trans isomers at its ring fusions
    // (IUPAC Recommendations 2013, P-93); its central atom's other two ring neighbours are joined
    // by four bonds round a six-membered ring, as a cage's are, and the outer fusion atoms still
    // give it its stereoisomers
    expect(stereo('C1CC2CCCC3CCCC(C1)C23')).toBe(true);
  });
});

describe('Check NMR Data ▸ C-F coupling labels', () => {
  const jOf = (label: string) => parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 162.4 (d, ${label}), 21.0`)[0].peaks[0].j;

  it('reads a J(C,F) label with a colon, ≈ or nothing before its value', () => {
    for (const label of ['JC-F: 245.3 Hz', 'J(C-F): 245.3 Hz', 'JCF 245.3 Hz', 'J(C–F) 245.3 Hz', 'JC–F ≈ 245.3 Hz']) expect(jOf(label), label).toEqual([245.3]);
  });

  it('reads a J(C,F) label with a minus sign or an underscore', () => {
    for (const label of ['JC−F = 245.3 Hz', '¹JC−F = 245.3 Hz', 'J_CF = 245.3 Hz']) expect(jOf(label), label).toEqual([245.3]);
  });

  it('keeps the forms read before, and reads JHH as its own coupling', () => {
    for (const label of ['J(C,F) = 245.3 Hz', 'JC-F = 245.3 Hz', '²JCF = 245.3 Hz', 'J C–F = 245.3 Hz', '1JCF = 245.3 Hz', 'JC—F = 245.3 Hz', 'J = 245.3 Hz']) expect(jOf(label), label).toEqual([245.3]);
    const [h] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 2.60 (t, 3JHH = 7.0 Hz, 2H), 1.20 (t, JHH: 7.0 Hz, 3H)');
    expect(h.peaks.map((p) => p.j)).toEqual([[7.0], [7.0]]);
    // (a J value needs its Hz, and a plain count is no coupling)
    expect(jOf('2C')).toBeUndefined();
  });

  it('reads a position label after the J as a label, and only the value after it', () => {
    // (carbohydrate reports label a coupling by the positions of its protons: "J1,2 3.6 Hz")
    for (const [label, j] of [['J1,2 3.6 Hz', [3.6]], ['J2,3 = 9.8 Hz', [9.8]], ['J₂ = 3.6 Hz', [3.6]]] as const) expect(jOf(label), label).toEqual(j);
  });

  it('reads J_{CF}, a single nucleus and a decimal comma', () => {
    for (const label of ['J_{CF} = 245.3 Hz', 'JF = 245.3 Hz', 'J = 245,3 Hz']) expect(jOf(label), label).toEqual([245.3]);
  });

  it('(guard) reads nucleus letters as element symbols, with Hz in any case', () => {
    for (const label of ['J ca 7 Hz', 'jcf 245.3 Hz']) expect(jOf(label), label).toBeUndefined();
    expect(jOf('J = 7.0 HZ')).toEqual([7]);
  });

  it('(guard) reads a J followed by a long run of spaces quickly', () => {
    // (each part of the label allows a few spaces only, so the reader does not try every split of the run)
    const t0 = performance.now();
    expect(jOf(`J${' '.repeat(3000)}x`)).toBeUndefined();
    expect(couplings(`J${' '.repeat(3000)}: 7`)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('italicizes the J of a coupling written with a colon, ≈ or no sign in an SI report', () => {
    const italic = (text: string) => formatNmr([{ text }]).filter((r) => r.italic).map((r) => r.text);
    for (const text of ['(d, JC–F: 245.3 Hz)', '(d, J(C,F) ≈ 245.3 Hz)', '(d, JCF 245.3 Hz)']) expect(italic(text), text).toEqual(['J']);
    // (a J with a label and no sign or Hz is no coupling)
    expect(italic('JOC 2010')).toEqual([]);
  });

  it('reads one J label pattern in Check NMR Data, the SI Project checks and the SI formatting', async () => {
    // (the readers' patterns are literals: each holds the shared label, spacing and value as written)
    const j = await later('chem/nmr/j-label');
    for (const name of ['J_LABEL', 'J_SPACE', 'J_VALUE']) expect(j[name], name).toBeInstanceOf(RegExp);
    for (const reader of [j.J_READ, j.J_ITALIC]) expect(reader.source).toContain(j.J_LABEL.source);
    expect(j.J_READ.source).toContain(`(${j.J_VALUE.source}(?:${j.J_SPACE.source}(?:,(?:${j.J_SPACE.source}(?:and|AND))?|and|AND|&)${j.J_SPACE.source}${j.J_VALUE.source})*)`);
    // (so the SI Project checks read the labels Check NMR Data reads)
    for (const label of ['JC-F: 245.3 Hz', 'J_{CF}: 245.3 Hz', 'J1,2: 3.6 Hz', 'JF ≈ 245.3 Hz']) expect(couplings(`δ 162.4 (d, ${label})`).map((c) => c.value), label).toEqual([Number(label.match(/[\d.]+(?= Hz)/)![0])]);
  });

  it('reads no coupling from a ratio or from text past the peak\'s details in an SI report', () => {
    for (const text of ['δ 7.20 (d, J 8, 2H), dr = 95', 'δ 7.20 (d, J 8, 2H), dr: 95:5', 'ratio 1J: 30:1']) expect(couplings(text), text).toEqual([]);
    // (labels read before are still read)
    expect(couplings('J(1H,19F) = 47.6 Hz, Jgem = 14.0 Hz').map((c) => [c.value, c.which])).toEqual([[47.6, '(1H,19F)'], [14, 'gem']]);
  });

  it('reads an H–F coupling written with a colon in an SI report, and keeps JHH apart from it', () => {
    expect(couplings('δ 4.50 (dt, JH–F: 47.6 Hz, J = 6.0 Hz, 2H)').map((c) => [c.value, c.which])).toEqual([[47.6, 'H–F'], [6.0, '']]);
    expect(couplings('δ 1.20 (t, JHH: 7.0 Hz, 3H)').map((c) => [c.value, c.which])).toEqual([[7.0, 'HH']]);
  });
});

describe('NMR panel ▸ a CH2 drawn at two shifts', () => {
  // CH3(0)-CH2(1)-CH2(2)-Cl(3): placeholder shifts, with a 0.30 ppm gap between the protons of atom 1
  const g: JGraph = { atoms: [{ el: 'C', arom: false, h: 3 }, { el: 'C', arom: false, h: 2 }, { el: 'C', arom: false, h: 2 }, { el: 'Cl', arom: false, h: 0 }], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 3, o: 1 }] };
  const h1 = [1.0, 1.8, 3.5, NaN];

  it('makes the two protons of the CH2 two spectrum groups, on every quality', () => {
    for (const q of ['fast', 'balanced'] as const) {
      const spec = predictSpectrum(g, h1, ['a', 'b', 'c', 'd'], 400, q, 0.9, [], { 1: 0.3 });
      const ch2 = spec.groups.filter((x) => x.atoms[0] === 1);
      expect(ch2.map((x) => [Number(x.shift.toFixed(3)), x.n, x.pair]), q).toEqual([[1.95, 1, 'hi'], [1.65, 1, 'lo']]);
      // (the CH2 with no gap stays one group of two protons)
      expect(spec.groups.filter((x) => x.atoms[0] === 2).map((x) => x.n), q).toEqual([2]);
    }
  });

  it('gives the upfield proton\'s group the table\'s upfield row', async () => {
    const { groupRows } = await later('ui/nmr-panel');
    expect(typeof groupRows).toBe('function');
    const spec = predictSpectrum(g, h1, ['a', 'b', 'c', 'd'], 400, 'fast', 0.9, [], { 1: 0.3 });
    const row = (atoms: number[], pair?: 'hi' | 'lo') => ({ atoms, label: '', numbers: [], c13: null, h1: null, hCount: 0, ...(pair ? { pair } : {}) });
    const rows = [row([0]), row([1], 'hi'), row([1], 'lo'), row([2])];
    const at = (x: { atoms: number[]; pair?: string }) => [x.atoms[0], x.pair ?? ''];
    const got = groupRows(spec, rows, [0, 1, 3, -1]) as number[];
    expect(spec.groups.map((x, k) => [...at(x), got[k]])).toEqual(expect.arrayContaining([[1, 'hi', 1], [1, 'lo', 2], [0, '', 0], [2, '', 3]]));
  });
});

describe('NMR panel ▸ a split CH2 in the table and the spectrum', () => {
  const atom = (el: string, h: number, legacy: string | null = null) => ({ el, q: 0, iso: 0, legacy, cip: legacy, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
  const bond = (u: number, v: number, o = 1) => ({ u, v, o, ez: null, ring: false });
  const hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 12 });
  // (the table's rows as the panel makes them, then split as it splits them, beside the spectrum's
  // groups for the same gap: each proton's multiplet and couplings the same in both)
  const both = async (g: NamerGraph, h1: number[], gap: Record<number, number>, at: number) => {
    const { nmrRows, splitRows } = await later('ui/nmr-panel');
    const codes = envCodes(g).map((c) => c[c.length - 1]);
    const rows = nmrRows(g, g.atoms.map((a, i) => ({ atom: i, c13: a.el === 'C' ? hit(30) : null, h1: a.h ? hit(h1[i]) : null, hCount: a.h })));
    const rowOf = g.atoms.map(() => -1);
    rows.forEach((r: { atoms: number[] }, k: number) => { for (const a of r.atoms) rowOf[a] = k; });
    for (const gr of protonGroups(g, h1, codes)) { const r = rows[rowOf[gr.atoms[0]]]; if (r && g.atoms[gr.atoms[0]].el === 'C') { r.mult = gr.mult; r.j = gr.j; } }
    const table = splitRows(rows, gap, g).filter((r: { atoms: number[] }) => r.atoms[0] === at).map((r: { pair?: string; mult?: string; j?: number[] }) => [r.pair, r.mult, (r.j ?? []).map((x) => Number(x.toFixed(1)))]);
    const out: unknown[][] = [];
    for (const q of ['fast', 'balanced'] as const) {
      const spec = predictSpectrum(g, h1, codes, 400, q, 0.9, [], gap);
      out.push(spec.groups.filter((x) => x.atoms[0] === at).map((x) => [x.pair, x.mult, x.j.map((v) => Number(Math.abs(v).toFixed(1)))]));
    }
    return { table, spectrum: out };
  };

  it('gives a terminal =CH2\'s two protons the same multiplets in the table and the spectrum', async () => {
    // but-1-ene, CH2=CH-CH2-CH3, placeholder shifts with a 0.06 ppm gap at the =CH2
    const g: NamerGraph = { atoms: [atom('C', 2), atom('C', 1), atom('C', 2), atom('C', 3)], bonds: [bond(0, 1, 2), bond(1, 2), bond(2, 3)] };
    const { table, spectrum } = await both(g, [4.95, 5.8, 2.05, 1.0], { 0: 0.06 }, 0);
    expect(table.map((r) => r[0])).toEqual(['hi', 'lo']);
    for (const s of spectrum) expect(s).toEqual(table);
  });

  it('gives a diastereotopic CH2\'s two protons the same multiplets in the table and the spectrum', async () => {
    // (R)-butan-2-ol, CH3-CH2-CH(OH)-CH3, placeholder shifts with a 0.1 ppm gap at the CH2
    const g: NamerGraph = { atoms: [atom('C', 3), atom('C', 2), atom('C', 1, 'R'), atom('O', 1), atom('C', 3)], bonds: [bond(0, 1), bond(1, 2), bond(2, 3), bond(2, 4)] };
    const { table, spectrum } = await both(g, [0.93, 1.48, 3.72, 2.0, 1.18], { 1: 0.1 }, 1);
    expect(table.map((r) => r[0])).toEqual(['hi', 'lo']);
    for (const s of spectrum) expect(s).toEqual(table);
  });

  it('(guard) keeps an NH2 with a gap one group, as the table keeps it one row', () => {
    // ethylamine, CH3-CH2-NH2: the table splits only a carbon's CH2
    const g: JGraph = { atoms: [{ el: 'C', arom: false, h: 3 }, { el: 'C', arom: false, h: 2 }, { el: 'N', arom: false, h: 2 }], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }] };
    for (const q of ['fast', 'balanced'] as const) {
      const spec = predictSpectrum(g, [1.1, 2.7, 1.3], ['a', 'b', 'c'], 400, q, 0.9, [], { 2: 0.2 });
      expect(spec.groups.filter((x) => x.atoms[0] === 2).map((x) => x.n), q).toEqual([2]);
    }
  });
});

describe('Analysis panel ▸ estimates of a salt or a mixture', () => {
  const props = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m); } finally { m.delete(); } };

  it('gives no logP, ESOL solubility or density for a structure of more than one molecule or ion', () => {
    // Crippen logP (J. Chem. Inf. Comput. Sci. 1999, 39, 868), ESOL (J. Chem. Inf. Comput. Sci.
    // 2004, 44, 1000) and the density estimate (J. Chem. Educ. 1994, 71, 962) each add up the atoms
    // or groups of one compound, as Joback does (Chem. Eng. Commun. 1987, 57, 233)
    const one = props('CC(=O)O');
    expect(one.clogp).not.toBeNull();
    expect(one.logS).not.toBeNull();
    expect(one.density).not.toBeNull();
    for (const smiles of ['CC(=O)[O-].[Na+]', 'CCO.CCO']) {
      const p = props(smiles);
      expect([p.clogp, p.logS, p.density, p.vp], smiles).toEqual([null, null, null, null]);
    }
  });

  it('gives no molar refractivity for a structure of more than one molecule or ion', () => {
    // (Crippen molar refractivity adds up atom contributions as Crippen logP does, J. Chem. Inf.
    // Comput. Sci. 1999, 39, 868)
    expect(props('CC(=O)O').mr).not.toBeNull();
    for (const smiles of ['CC(=O)[O-].[Na+]', 'CCO.CCO']) expect(props(smiles).mr, smiles).toBeNull();
  });

  it('counts a structure it can\'t read as one piece, so the estimates are still tried', async () => {
    const { pieceCount } = await later('chem/analysis');
    expect(typeof pieceCount).toBe('function');
    for (const bad of [{}, null, { molecules: [{ atoms: [{}], bonds: [{ atoms: [0, 5] }] }] }]) expect(pieceCount(bad)).toBe(1);
    const parsed = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return JSON.parse(m.get_json()); } finally { m.delete(); } };
    expect([pieceCount(parsed('CC(=O)O')), pieceCount(parsed('CC(=O)[O-].[Na+]'))]).toEqual([1, 2]);
  });

  it('gives a sheet no CLOGP or LOGS for a salt', () => {
    const salt = molProps(RDKit, 'CC(=O)[O-].[Na+]') as MolProps;
    expect(salt.clogp).toBeNull();
    expect(salt.logS).toBeUndefined();
    expect(propertyValue('CLOGP', salt)).toMatchObject({ detail: expect.stringContaining('more than one molecule or ion') });
    expect(typeof (molProps(RDKit, 'CC(=O)O') as MolProps).clogp).toBe('number');
  });
});

describe('Knowledge Base ▸ Acids and Bases salt rows', () => {
  // pKa, CRC Handbook of Chemistry and Physics, 84th ed. (2004), Dissociation Constants of
  // Inorganic Acids and Bases and of Organic Acids and Bases (25 °C; boric acid 20 °C): phosphoric
  // acid 2.16, 7.21, 12.32; carbonic acid 6.35, 10.33; HSO4- 1.99; oxalic acid 1.25, 3.81; boric
  // acid 9.27; acetic acid 4.756; benzoic acid 4.204; ammonium ion 9.25 (ammonia's pKb 4.75);
  // 5,5-diethylbarbituric acid 7.98 (J. Res. Natl. Bur. Stand. 1952, 48, 84).
  // The pH from the full charge balance, with concentrations for activities and with activity
  // coefficients log γ = −0.51 z² (√I / (1 + √I) − 0.3 I) (Ion Association, Butterworths, 1962).
  // The table gives the activity-corrected value, rounded to 0.1.
  type Sys = { c: number; pka: number[]; z: number };
  const pH = (systems: Sys[], strong: number, strongSq: number, activity: boolean): number => {
    let I = 0.1, ph = 7;
    for (let round = 0; round < 100; round++) {
      const lg = (z: number) => (activity ? -0.51 * z * z * (Math.sqrt(I) / (1 + Math.sqrt(I)) - 0.3 * I) : 0);
      const gH = 10 ** lg(1);
      const parts = (h: number, s: Sys) => {
        const t = [1];
        s.pka.forEach((p, i) => t.push((t[i] * 10 ** -p * 10 ** lg(s.z - i)) / (gH * 10 ** lg(s.z - i - 1) * h)));
        const sum = t.reduce((a, b) => a + b, 0);
        return t.map((x) => (s.c * x) / sum);
      };
      const charge = (h: number) => strong + h - 1e-14 / (gH * gH * h) + systems.reduce((q, s) => q + parts(h, s).reduce((a, x, i) => a + x * (s.z - i), 0), 0);
      let lo = 1e-15, hi = 10;
      for (let k = 0; k < 200; k++) { const m = Math.sqrt(lo * hi); if (charge(m) > 0) hi = m; else lo = m; }
      const h = Math.sqrt(lo * hi);
      ph = -Math.log10(h * gH);
      const sq = h + 1e-14 / (gH * gH * h) + strongSq + systems.reduce((q, s) => q + parts(h, s).reduce((a, x, i) => a + x * (s.z - i) ** 2, 0), 0);
      if (Math.abs(sq / 2 - I) < 1e-9) break;
      I = sq / 2;
    }
    return ph;
  };
  const P = [2.16, 7.21, 12.32], CO3 = [6.35, 10.33], OX = [1.25, 3.81], NH4 = [9.25], SO4 = [-3, 1.99];
  // name: acid systems (z the charge of the most protonated form; H2SO4's first proton is strong:
  // a pKa of −3 stands for it), net charge and Σcz² of the strong ions; all 0.1 M
  const cases: [string, Sys[], number, number][] = [
    ['Sodium hydrogen sulfate (bisulfate)', [{ c: 0.1, pka: SO4, z: 0 }], 0.1, 0.1],
    ['Potassium hydrogen oxalate (bioxalate)', [{ c: 0.1, pka: OX, z: 0 }], 0.1, 0.1],
    ['Ammonium dihydrogen phosphate (primary)', [{ c: 0.1, pka: P, z: 0 }, { c: 0.1, pka: NH4, z: 1 }], 0, 0],
    ['Potassium dihydrogen phosphate (primary)', [{ c: 0.1, pka: P, z: 0 }], 0.1, 0.1],
    ['Sodium dihydrogen phosphate (primary)', [{ c: 0.1, pka: P, z: 0 }], 0.1, 0.1],
    ['Boric acid', [{ c: 0.1, pka: [9.27], z: 0 }], 0, 0],
    ['Ammonium chloride', [{ c: 0.1, pka: NH4, z: 1 }], -0.1, 0.1],
    ['Ammonium sulfate', [{ c: 0.2, pka: NH4, z: 1 }, { c: 0.1, pka: SO4, z: 0 }], 0, 0],
    ['Ammonium oxalate', [{ c: 0.1, pka: OX, z: 0 }, { c: 0.2, pka: NH4, z: 1 }], 0, 0],
    ['Diammonium hydrogen phosphate (secondary)', [{ c: 0.1, pka: P, z: 0 }, { c: 0.2, pka: NH4, z: 1 }], 0, 0],
    ['Potassium bicarbonate', [{ c: 0.1, pka: CO3, z: 0 }], 0.1, 0.1],
    ['Sodium bicarbonate', [{ c: 0.1, pka: CO3, z: 0 }], 0.1, 0.1],
    ['Sodium benzoate', [{ c: 0.1, pka: [4.204], z: 0 }], 0.1, 0.1],
    ['Sodium acetate', [{ c: 0.1, pka: [4.756], z: 0 }], 0.1, 0.1],
    ['Potassium acetate', [{ c: 0.1, pka: [4.756], z: 0 }], 0.1, 0.1],
    ['Disodium hydrogen phosphate (secondary)', [{ c: 0.1, pka: P, z: 0 }], 0.2, 0.2],
    ['Sodium barbital', [{ c: 0.1, pka: [7.98], z: 0 }], 0.1, 0.1],
    ['Ammonia (aqueous)', [{ c: 0.1, pka: NH4, z: 1 }], 0, 0],
    ['Potassium carbonate', [{ c: 0.1, pka: CO3, z: 0 }], 0.2, 0.2],
    ['Sodium carbonate', [{ c: 0.1, pka: CO3, z: 0 }], 0.2, 0.2],
  ];
  const row = (name: string) => ACIDS_TABLE.rows.find((r) => r.part === 'ph' && r.name === name);

  it('gives each salt, boric acid and ammonia the activity-corrected pH from its pKa, rounded to 0.1', () => {
    for (const [name, systems, strong, sq] of cases) {
      const a = pH(systems, strong, sq, false), b = pH(systems, strong, sq, true);
      expect(row(name)?.ph, name).toBe(b.toFixed(1));
      // (and inside the range between the two ends)
      expect(Number(row(name)?.ph), name).toBeGreaterThanOrEqual(Math.min(a, b) - 0.05);
      expect(Number(row(name)?.ph), name).toBeLessThanOrEqual(Math.max(a, b) + 0.05);
    }
  });

  it('prints the calculated values of the rows that changed', () => {
    const changed: [string, string][] = [
      ['Sodium hydrogen sulfate (bisulfate)', '1.5'], ['Potassium hydrogen oxalate (bioxalate)', '2.5'], ['Ammonium dihydrogen phosphate (primary)', '4.5'],
      ['Boric acid', '5.1'], ['Ammonium chloride', '5.2'], ['Ammonium sulfate', '5.4'], ['Ammonium oxalate', '6.2'], ['Potassium bicarbonate', '8.1'],
      ['Sodium bicarbonate', '8.1'], ['Sodium benzoate', '8.5'], ['Sodium acetate', '8.8'], ['Potassium acetate', '8.8'], ['Sodium barbital', '10.4'],
      ['Ammonia (aqueous)', '11.1'], ['Potassium carbonate', '11.4'], ['Sodium carbonate', '11.4'],
    ];
    expect(changed.map(([name]) => [name, row(name)?.ph])).toEqual(changed);
  });

  it('leaves out the alums, whose pH can\'t be calculated from one pKa', () => {
    // (the aluminum ion's first hydrolysis constant, pKa 4.97 (The Hydrolysis of Cations, Wiley,
    // 1976), leaves out its pairing with sulfate, and 0.1 M alum's ionic strength is past where
    // the activity equation holds)
    for (const name of ['Potassium alum', 'Ammonium alum']) expect(row(name), name).toBeUndefined();
  });
});

describe('pKa estimate ▸ naphthoic acids and phenanthridine', () => {
  const site = (smiles: string, kind: 'acid' | 'base') => {
    const m = RDKit.get_mol(smiles);
    try { return estimatePka(m.get_json()).find((s) => s.kind === kind)!; } finally { m.delete(); }
  };

  it('(test only) keeps 1- and 2-naphthoic acid near their measured pKa', () => {
    // pKa in water at 25 °C, Ionisation Constants of Organic Acids in Aqueous Solution (IUPAC
    // Chemical Data Series 23, Pergamon, 1979), entries 5329 and 5330, as digitized in the IUPAC
    // Digitized pKa Dataset (doi:10.5281/zenodo.7236452): 1-naphthoic acid 3.597, 2-naphthoic
    // acid 4.141. (The estimate already gives these; the test keeps it there)
    expect(Math.abs(site('OC(=O)c1cccc2ccccc12', 'acid').pka - 3.597)).toBeLessThan(0.2);
    expect(Math.abs(site('OC(=O)c1ccc2ccccc2c1', 'acid').pka - 4.141)).toBeLessThan(0.2);
  });

  it('(test only) keeps phenanthridine within its known gap of the measured pKa', () => {
    // pKa of the conjugate acid at 20 °C, Dissociation Constants of Organic Bases in Aqueous
    // Solution (IUPAC, Butterworths, 1965), entry 2723: 4.61 (J. Chem. Soc. 1956, 1294,
    // doi:10.1039/jr9560001294) and 4.48 (J. Chem. Soc. 1956, 4191), as digitized in the IUPAC
    // Digitized pKa Dataset (doi:10.5281/zenodo.7236452). The estimate, 5.0, adds the effect of
    // each fused ring as for quinoline (4.90) and isoquinoline (5.40), which together give about
    // 5.05; phenanthridine is about half a unit weaker than that sum, which the rules don't
    // capture. A known gap, left for a follow-up: this keeps it from growing
    expect(Math.abs(site('c1ccc2c(c1)cnc1ccccc12', 'base').pka - 4.55)).toBeLessThanOrEqual(0.5);
  });
});
