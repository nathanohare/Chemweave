// Batch 829: NMR, properties and analysis low-severity fixes. Each test fails on the code before
// the fix. Symbols new in this batch are imported at run time (`later`), so the file still loads there.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACIDS_TABLE } from '../src/kb/lab-tables';
import { isotopePattern, joback } from '../src/chem/analysis';
import { isotopeValue } from '../src/sheet/isotopes';
import { predictCouplings, type JGraph } from '../src/chem/nmr/coupling';
import { hasStereoisomers } from '../src/chem/nmr/measured';
import { namerGraph } from '../src/chem/namer-graph';
import { estimatePka } from '../src/chem/pka';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { readQmOutput } from '../src/chem/qm-output';
import { panelProps } from '../src/chem/props';
import { nmrRange } from '../src/ui/nmr-settings';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  // (loading the panel for the first time can take longer than one test may)
  await import('../src/ui/analysis-panel');
}, 60000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

describe('Knowledge Base ▸ Acids and Bases', () => {
  it('gives 0.1 M potassium acetate the pH of 0.1 M sodium acetate', () => {
    // CRC Handbook of Chemistry and Physics, Dissociation Constants of Organic Acids and Bases:
    // acetic acid pKa 4.756, so 0.1 M acetate is pH 7 + (4.756 + log 0.1) / 2 = 8.88 with
    // concentrations for activities; the cation (Na+ or K+) takes no part. (The table now gives
    // the activity-corrected value, 8.77: tests/nmr-lows-1032.test.ts checks it)
    const ph = (name: string) => ACIDS_TABLE.rows.find((r) => r.part === 'ph' && r.name === name)?.ph;
    expect(ph('Potassium acetate')).toBe('8.8');
    expect(ph('Potassium acetate')).toBe(ph('Sodium acetate'));
  });

  it('works out the pH of 0.1 M sodium benzoate and the ammonium salts from their pKa', () => {
    // CRC Handbook of Chemistry and Physics, Dissociation Constants of Organic Acids and Bases and
    // of Inorganic Acids and Bases (25 °C): benzoic acid 4.204, ammonium ion 9.25.
    // benzoate: 7 + (4.204 + log 0.1) / 2 = 8.60; ammonium chloride: (9.25 - log 0.1) / 2 = 5.13;
    // ammonium sulfate, 0.2 M ammonium: (9.25 - log 0.2) / 2 = 4.97 if the sulfate took up no
    // protons. (The table now gives the activity-corrected values from the full charge balance,
    // HSO4- included: 8.50, 5.23 and 5.40; tests/nmr-lows-1032.test.ts checks them)
    const ph = (name: string) => ACIDS_TABLE.rows.find((r) => r.part === 'ph' && r.name === name)?.ph;
    expect(ph('Sodium benzoate')).toBe('8.5');
    expect(ph('Ammonium chloride')).toBe('5.2');
    expect(ph('Ammonium sulfate')).toBe('5.4');
  });
});

describe('Isotope pattern ▸ huge formulas', () => {
  it('works out a pattern of tens of thousands of heavy atoms with work bounded by its spread', async () => {
    // (the code before walked about 1.6e11 convolution cells for this, about 4 s, keeping every
    // empty entry below the lightest likely mass; the pattern itself is the same)
    const analysis = await later('chem/analysis');
    expect(typeof analysis.patternCells).toBe('number');
    const counts = new Map(['Sn', 'Xe', 'Hg', 'W', 'Os'].map((e) => [e, 19999] as [string, number]));
    const p = analysis.isotopePattern(counts, 1, 0);
    expect(analysis.patternCells).toBeLessThan(1e9);
    expect(p?.length).toBeGreaterThan(100);
  }, 30000);

  it('gives up an SI isotope pattern past a bounded amount of work, and keeps an ordinary one', async () => {
    const chem = await later('si/chem');
    // (checked first: the code before has no bound, and these formulas took it minutes or all its memory)
    expect(chem.PATTERN_MOST_WORK).toBeGreaterThan(0);
    const info = (c: Record<string, number>) => ({ formula: '', mw: 0, exact: 0, charge: 0, counts: new Map(Object.entries(c)) });
    for (const c of [{ Sn: 20 }, { C: 19999, H: 19999, N: 19999, O: 19999, S: 19999 }, { W: 12, Sn: 6, Br: 6, Cl: 6 }]) {
      expect(chem.isotopePattern(info(c), '[M+H]+', 1, 12)).toEqual([]);
      // (each step is counted before it is begun, so the bound is never passed)
      expect(chem.patternWork).toBeLessThanOrEqual(chem.PATTERN_MOST_WORK);
    }
    // a formula of six or more elements with too many atoms in all, as in the Analysis panel
    expect(chem.isotopePattern(info({ C: 19999, H: 19999, N: 19999, O: 19999, S: 19999, F: 19999 }), '[M+H]+')).toEqual([]);
    // insulin, C254H377N65O75S6, keeps its pattern
    expect(chem.isotopePattern(info({ C: 254, H: 377, N: 65, O: 75, S: 6 }), '[M+H]+', 1, 12).length).toBe(12);
  }, 30000);

  it('gives no pattern for a formula with more atoms in all than any molecule, and says why', () => {
    const f = 'C19999H19999N19999O19999S19999F19999';
    expect(isotopePattern(new Map([['C', 19999], ['H', 19999], ['N', 19999], ['O', 19999], ['S', 19999], ['F', 19999]]), 1, 0)).toBeNull();
    const v = isotopeValue('ISOMZ', { formula: f }, '[M+H]+', 0);
    expect(typeof v === 'object' && v !== null && 'code' in v ? String((v as { message?: string }).message ?? JSON.stringify(v)) : String(v)).toMatch(/too many atoms/);
  }, 30000);
});

describe('Predicted 1H NMR ▸ H-F couplings', () => {
  it('keeps the meta H-F coupling through an ortho carbon that carries no H (2-fluorotoluene H3)', () => {
    // fluorobenzene: 4J(H,F) meta about 5.5-5.7 Hz ("Fluorine coupling constants", Progress in Nuclear
    // Magnetic Resonance Spectroscopy 1976, 10, 83, doi:10.1016/0079-6565(76)80001-5)
    // F0, ring C1 (C-F) to C6, CH3 7 on C2
    const C = (h: number, arom = true) => ({ el: 'C', arom, h });
    const g: JGraph = {
      atoms: [{ el: 'F', arom: false, h: 0 }, C(0), C(0), C(1), C(1), C(1), C(1), C(3, false)],
      bonds: [{ u: 0, v: 1, o: 1 }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ u: i, v: i === 6 ? 1 : i + 1, o: i % 2 ? 2 : 1 })), { u: 2, v: 7, o: 1 }],
    };
    const hf = (a: number) => predictCouplings(g).find((c) => (c.a === a && c.b === 0) || (c.a === 0 && c.b === a));
    // H3 is meta to F through C2 (which carries the methyl)
    expect(hf(3)?.j).toBeGreaterThan(4);
    expect(hf(3)?.j).toBeLessThan(7);
    // and H5 stays meta through C6
    expect(hf(5)?.j).toBeGreaterThan(4);
  });
});

describe('Predicted 1H NMR ▸ H-F couplings across a ring fusion', () => {
  const hfOf = (smiles: string) => {
    const m = RDKit.get_mol(smiles);
    try {
      const g = namerGraph(m) as unknown as JGraph;
      return (a: number) => predictCouplings(g).find((c) => c.kind.startsWith('HF') && ((c.a === a && c.b === 0) || (c.a === 0 && c.b === a)));
    } finally { m.delete(); }
  };

  it('gives no meta H-F coupling to the peri H8 of 1-fluoronaphthalene', () => {
    // F0, C1, C2, C3, C4, C4a, C5, C6, C7, C8 (9), C8a: H8 is three bonds from C1 by way of the
    // fusion carbon C8a, in the other ring; H3 is meta in the F's own ring ("Fluorine coupling
    // constants", Prog. Nucl. Magn. Reson. Spectrosc. 1976, 10, 83: about 5.5-5.7 Hz in fluorobenzene)
    const hf = hfOf('Fc1cccc2ccccc12');
    expect(hf(9)?.kind).not.toBe('HF-meta');
    expect(hf(3)?.kind).toBe('HF-meta');
  });

  it('gives no meta H-F coupling to the N-H of 7-fluoroindole', () => {
    // F0, C7, C6, C5, C4, C3a, C3, C2, N1 (8), C7a: the N-H is reached only across the fusion carbon C7a
    const hf = hfOf('Fc1cccc2cc[nH]c12');
    expect(hf(8)).toBeUndefined();
    expect(hf(3)?.kind).toBe('HF-meta');
  });
});

describe('Measured NMR shifts ▸ stereoisomers', () => {
  const stereo = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return hasStereoisomers(namerGraph(m)); } finally { m.delete(); } };
  it('sees cis and trans 9-methyldecalin (a substituent at a ring fusion)', () => {
    // cis- and trans-9-methyldecalin are distinct compounds (Nomenclature of Organic Chemistry,
    // IUPAC Recommendations and Preferred Names 2013, P-93, configuration and its stereodescriptors)
    expect(stereo('CC12CCCCC1CCCC2')).toBe(true);
  });

  it('sees no cis/trans isomers at the bridgeheads of a bridged ring', () => {
    // a bridge holds both bridgeheads in one configuration: norbornane, 1-methylnorbornane,
    // 1,4-dimethylbicyclo[2.2.2]octane and 1,3-dimethyladamantane each have one structure (no
    // stereoisomers; Nomenclature of Organic Chemistry, IUPAC Recommendations 2013, P-93)
    for (const smiles of ['C1CC2CCC1C2', 'CC12CCC(CC1)C2', 'CC12CCC(C)(CC1)CC2', 'CC12CC3CC(CC(C)(C3)C1)C2']) expect(stereo(smiles), smiles).toBe(false);
  });
});

describe('pKa estimate ▸ fused aromatic rings', () => {
  const base = (smiles: string) => estimatePka(jsonOf(smiles)).find((s) => s.kind === 'base')!.pka;
  const acid = (smiles: string) => estimatePka(jsonOf(smiles)).find((s) => s.kind === 'acid')!.pka;

  it('counts the benzo ring of quinoline, isoquinoline and acridine once', () => {
    // conjugate acids in water: quinoline 4.90 (CRC Handbook of Chemistry and Physics, 66th ed.,
    // 1985, as quoted by PubChem); isoquinoline 5.42 at 20 °C and acridine 5.45 at 15 °C (IUPAC
    // Chemical Data Series, Dissociation Constants of Organic Bases in Aqueous Solution, 1965, as
    // quoted by PubChem). The estimate is good to about a tenth for the first two; acridine, with
    // two benzo rings, only comes nearer (counted twice it was 3.1)
    expect(Math.abs(base('c1ccc2ncccc2c1') - 4.90)).toBeLessThan(0.15);
    expect(Math.abs(base('c1ccc2cnccc2c1') - 5.42)).toBeLessThan(0.15);
    expect(Math.abs(base('c1ccc2nc3ccccc3cc2c1') - 5.45)).toBeLessThan(1.0);
  });

  it('keeps the naphthols and naphthylamines near their measured values', () => {
    // 1-naphthol 9.34 at 25 °C (IUPAC Chemical Data Series No. 23, Ionisation Constants of Organic
    // Acids in Aqueous Solution, 1979); 2-naphthol 9.51 at 25 °C (Hazardous Waste and Hazardous
    // Materials 1986, 3, 405); 1-naphthylamine 3.92 at 25 °C (CRC Handbook, 69th ed., p. D-160);
    // 2-naphthylamine 4.16 (CRC Handbook, 81st ed., p. 8-53), each as quoted by PubChem
    expect(Math.abs(acid('Oc1cccc2ccccc12') - 9.34)).toBeLessThan(0.4);
    expect(Math.abs(acid('Oc1ccc2ccccc2c1') - 9.51)).toBeLessThan(0.25);
    expect(Math.abs(base('Nc1cccc2ccccc12') - 3.92)).toBeLessThan(0.3);
    expect(Math.abs(base('Nc1ccc2ccccc2c1') - 4.16)).toBeLessThan(0.3);
  });
});

describe('Check NMR Data ▸ reading peak lists', () => {
  it('reads the multiplicity of a peak whose integral comes first, "(2H, d, J = 8.0 Hz)"', () => {
    const [l] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.80 (2H, d, J = 8.0 Hz), 7.40 (2H, d, J = 8.0 Hz), 2.40 (3H, s)');
    expect(l.peaks.map((p) => [p.mult, p.n])).toEqual([['d', 2], ['d', 2], ['s', 3]]);
  });

  it('reads the multiplicity wherever it comes in the brackets', () => {
    const [l] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.80 (2H, ArH, d, J = 8.0 Hz), 7.10 (H-3, d, J = 7 Hz, 1H), 2.60 (2H, J = 7.0 Hz, t), 1.30 (t-Bu, 9H, s)');
    expect(l.peaks.map((p) => p.mult)).toEqual(['d', 'd', 't', 's']);
  });

  it('stops a 13C list at the other ways an elemental analysis starts', () => {
    for (const tail of ['anal. calcd for C4H8O2: C, 54.53; H, 9.15.', 'Elemental analysis: C, 54.53; H, 9.15.', 'EA calcd for C4H8O2: C, 54.53; H, 9.15.', 'Calcd for C4H8O2: C, 54.53; H, 9.15.']) {
      const [l] = parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 170.1, 21.0. ${tail}`);
      expect(l.peaks.map((p) => p.value), tail).toEqual([170.1, 21.0]);
    }
  });

  it('reads a spectrometer frequency with a decimal comma, 125,75 MHz', () => {
    const [l] = parsePeakLists('13C NMR (125,75 MHz, CDCl3) δ 170.1, 21.0');
    expect(l.sf).toBe(125.75);
  });

  it('reads C-F couplings labeled by their nuclei and a count written "2 × C"', () => {
    const [l] = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 162.4 (d, JCF = 245.3 Hz), 130.2 (d, 3JC–F = 8.1 Hz), 128.5 (2 × C)');
    expect(l.peaks.map((p) => p.j)).toEqual([[245.3], [8.1], undefined]);
    expect(l.peaks[2].n).toBe(2);
  });

  it('counts the carbons of a "(2C)" peak left after one is matched', () => {
    const [l] = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 128.5 (2C), 21.0');
    const r = checkData(l, [{ shift: 128.4, spread: 1, n: 1, label: 'C2' }, { shift: 21.1, spread: 1, n: 1, label: 'C7' }]);
    expect(r.extras).toEqual([expect.objectContaining({ peak: 0, n: 1 })]);
  });

  it('stops a 13C list at "Anal. Calcd"', () => {
    const [l] = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 170.1, 21.0. Anal. Calcd for C4H8O2: C, 54.53; H, 9.15. Found: C, 54.50; H, 9.11.');
    expect(l.peaks.map((p) => p.value)).toEqual([170.1, 21.0]);
  });

  it('reads a spectrometer frequency with decimals, 125.75 MHz', () => {
    const [l] = parsePeakLists('13C NMR (125.75 MHz, CDCl3) δ 170.1, 21.0');
    expect(l.sf).toBe(125.75);
  });
});

describe('Energy diagrams ▸ Gaussian logs with several jobs', () => {
  it('shows a log whose last job stopped early as unfinished', () => {
    // Gaussian 16 User's Reference, Link1: each job's output ends with its own "Normal termination"
    // line; a job that fails ends with "Error termination". Energies synthetic.
    const job = (route: string, body: string[], first: boolean) => [
      ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
      ' ----------------------------------------------------------------------', ` ${route}`,
      ' ----------------------------------------------------------------------', ...body].join('\n');
    const text = [
      job('#p opt freq b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles', ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'], true),
      job('#p b3lyp/def2tzvp geom=check guess=read', [' Error termination via Lnk1e in /path/to/l502.exe at Mon Nov  2 06:01:00 2026.'], false),
    ].join('\n');
    expect(text.length).toBeLessThan(4000);
    expect(readQmOutput(text, 'two.log')?.unfinished).toBe(true);
  });

  it('shows an opt freq log whose frequency step stopped early as unfinished', () => {
    // Gaussian 16 User's Reference, Opt and Freq: "opt freq" runs the frequencies as a second,
    // internal step of the same job, started by a "Link1:  Proceeding to internal job step number
    // 2" line after the optimization's own Normal termination. Energies synthetic.
    const head = [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
      ' ----------------------------------------------------------------------', ' #p opt freq b3lyp/6-31g(d)',
      ' ----------------------------------------------------------------------',
      ' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles', ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
      ' Link1:  Proceeding to internal job step number  2.'];
    // killed (no termination line at all), and stopped with an error
    expect(readQmOutput([...head, ' Leave Link    1 at Mon Nov  2 06:00:01 2026'].join('\n'), 'killed.log')?.unfinished).toBe(true);
    expect(readQmOutput([...head, ' Error termination via Lnk1e in /path/to/l502.exe at Mon Nov  2 06:01:00 2026.'].join('\n'), 'error.log')?.unfinished).toBe(true);
    // and one whose frequency step ran to its end is finished
    expect(readQmOutput([...head, ' Normal termination of Gaussian 16 at Mon Nov  2 06:02:00 2026.'].join('\n'), 'done.log')?.unfinished).toBe(false);
  });
});

describe('Analysis panel ▸ estimates and analysis', () => {
  it('gives no Joback boiling point for two molecules drawn as one structure', () => {
    // Joback's method (Chem. Eng. Commun. 1987, 57, 233) sums the groups of one molecule
    expect(joback(jsonOf('CCO')).tb).not.toBeNull();
    expect(joback(jsonOf('CCO.CCO')).tb).toBeNull();
  });

  it('lists every pKa site when there are two acid sites', async () => {
    const { analysisHtml } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol('OC(=O)c1ccccc1');
    const p = panelProps(RDKit, m);
    m.delete();
    // (two acid sites; the values are placeholders, only the listing is checked)
    p.pka = ([[0, 4.2, 'carboxylic acid'], [1, 9.9, 'phenol OH']] as const).map(([atom, value, group]) => ({ atom, alike: [atom], kind: 'acid', value, group, solvent: 'water', from: { how: 'estimated' } }));
    const html = analysisHtml({ formula: 'C7H6O2', exact: 122.0368, mw: 122.12, charge: 0, smiles: 'O=C(O)c1ccccc1', props: p }, 0, '[M+H]+', {});
    expect(html).toContain('Acidic Sites, p<i>K</i><sub>a</sub>');
    expect(html).toContain('phenol OH');
  });

  it('reports the halogen in an elemental analysis', async () => {
    const { analysisRuns } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol('Clc1ccccc1');
    const props = panelProps(RDKit, m);
    const d = JSON.parse(m.get_descriptors());
    m.delete();
    const text = analysisRuns('ea', { formula: 'C6H5Cl', exact: d.exactmw, mw: d.amw, charge: 0, smiles: 'Clc1ccccc1', props }, '[M+H]+')!.map((x) => x.text).join('');
    // chlorobenzene C6H5Cl: Cl 35.45 / 112.56 = 31.50 % (IUPAC standard atomic weights, abridged)
    expect(text).toMatch(/Cl, 31\.5\d/);
  });

  const eaText = async (smiles: string, formula: string) => {
    const { analysisRuns } = await import('../src/ui/analysis-panel');
    const m = RDKit.get_mol(smiles);
    const props = panelProps(RDKit, m);
    const d = JSON.parse(m.get_descriptors());
    m.delete();
    return analysisRuns('ea', { formula, exact: d.exactmw, mw: d.amw, charge: 0, smiles, props }, '[M+H]+')!.map((x) => x.text).join('');
  };

  it('reports phosphorus in an elemental analysis that has C and H too', async () => {
    // triethylphosphine oxide C6H15OP, IUPAC standard atomic weights (abridged: C 12.011, H 1.008,
    // O 15.999, P 30.974): M 134.159, P 30.974 / 134.159 = 23.09 %
    expect(await eaText('CCP(=O)(CC)CC', 'C6H15OP')).toContain('Anal. Calcd for C6H15OP: C, 53.72; H, 11.27; P, 23.09.');
  });

  it('reports a 13C-labeled carbon under C at its nuclide mass', async () => {
    // acetic acid-2-13C: 13C 13.00335 u (AME2020 atomic mass evaluation), with C 12.011, H 1.008,
    // O 15.999: M 61.044, C 25.014 / 61.044 = 40.98 %, H 4.032 / 61.044 = 6.61 %
    expect(await eaText('[13CH3]C(=O)O', 'C2H4O2')).toContain(': C, 40.98; H, 6.61.');
  });
});

describe('NMR panel ▸ confidence marks and the Spectrum window', () => {
  it('judges a P-H row on the 1H spread with the 1H threshold', async () => {
    const { confidenceShift, confidenceColour } = await later('ui/nmr-panel');
    const h1 = { value: 6.5, spread: 1.0, radius: 3, n: 10 }, x = { value: 20, spread: 2, radius: 3, n: 10 };
    const mark = confidenceShift(null, h1, x);
    expect(mark).toEqual({ h: h1, wide: 0.3 });
    // a 1.0 ppm spread on a proton is wide (red), not within a 5 ppm heteroatom spread (green)
    expect(confidenceColour(mark.h, mark.wide)).toBe('#c8423b');
  });

  it('describes each simulation quality in the Spectrum window\'s tip', async () => {
    const { SPECTRUM_ABOUT } = await later('ui/nmr-spectrum');
    expect(SPECTRUM_ABOUT).toMatch(/Fast: first-order/);
    expect(SPECTRUM_ABOUT).toMatch(/Accurate: .*3-D conformers where they can be made/);
    // (the CH2 split from the predicted gaps is on every quality, not only Accurate)
    expect(SPECTRUM_ABOUT).toMatch(/At every quality, the two protons of a CH₂/);
    expect(SPECTRUM_ABOUT).not.toMatch(/\b3D\b|\b2D\b/);
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps few ppm ticks and the default range for an absurd typed range', async () => {
    const store = new Map<string, string>([['ci-nmr-1H-lo', '-1e9'], ['ci-nmr-1H-hi', '1e9']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    expect(nmrRange('1H')).toEqual({ lo: -0.5, hi: 10 });
    const { ticks } = await later('ui/nmr-spectrum');
    expect(typeof ticks).toBe('function');
    const t = ticks(1e9, -1e9, 600) as number[];
    expect(t.length).toBeGreaterThan(1);
    expect(t.length).toBeLessThanOrEqual(12);
    // ordinary ranges keep their ticks
    expect(ticks(10, 0, 600)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('refuses a typed range end more than 1000 ppm from zero, and widens no further for a far shift', async () => {
    const { nmrRangeProblems, rangeFor, MAX_PPM } = await later('ui/nmr-settings');
    expect(MAX_PPM).toBe(1000);
    expect(nmrRangeProblems('-0.5', '2000')).toEqual(['far']);
    expect(nmrRangeProblems('5000', '6000')).toEqual(['far']);
    expect(nmrRangeProblems('10', '-0.5')).toEqual(['order']);
    expect(nmrRangeProblems('-0.5', '12')).toEqual([]);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    expect(rangeFor('1H', [7.2, 1e9])).toEqual({ lo: -0.5, hi: 1000 });
    expect(rangeFor('13C', [-1e9])).toEqual({ lo: -1000, hi: 200 });
  });

  it('ends the ppm scale\'s ticks at a huge magnitude, where adding the step changes nothing', async () => {
    const { ticks } = await later('ui/nmr-spectrum');
    expect(typeof ticks).toBe('function');
    // (at 1e19 a double's spacing is 2048, so 1e19 + a step of 1000 rounds back to 1e19)
    expect(1e19 + 1000).toBe(1e19);
    const t = ticks(1e19 + 8192, 1e19, 600) as number[];
    expect(t.length).toBeGreaterThan(1);
    expect(t.length).toBeLessThanOrEqual(12);
  });
});
