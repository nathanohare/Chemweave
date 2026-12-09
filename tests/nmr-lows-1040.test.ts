// Batch 1040: NMR, properties and analysis low-severity fixes. Each fix's test fails on the code
// before it. Energies, shifts and peaks in the made-up outputs and lists are synthetic unless a
// reference is given beside them.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';
import { estimatePka } from '../src/chem/pka';
import { fragmentUnchanged } from '../src/chem/fragments';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings } from '../src/si/nmr';
import { molProps, panelProps } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 60_000);

describe('Energy diagrams ▸ a Gaussian log whose last job stopped early', () => {
  it('is unfinished though an earlier job\'s Normal termination is near the end', () => {
    // Gaussian 16 User's Reference, Link1: each job's output ends with its own "Normal termination"
    // line; a job killed partway (out of time, say) ends with none. Energies synthetic.
    const job = (route: string, body: string[], first: boolean) => [
      ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
      ' ----------------------------------------------------------------------', ` ${route}`,
      ' ----------------------------------------------------------------------', ...body].join('\n');
    const first = job('#p opt freq b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles', ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'], true);
    const killed = [first, job('#p b3lyp/def2tzvp geom=check guess=read', [' SCF Done:  E(RB3LYP) =  -114.600000000     A.U. after    9 cycles'], false)].join('\n');
    expect(killed.length).toBeLessThan(4000);
    expect(readQmOutput(killed, 'two.log')?.unfinished).toBe(true);
    // (and the same log with the second job's own Normal termination is finished)
    expect(readQmOutput(`${killed}\n Normal termination of Gaussian 16 at Mon Nov  2 06:05:00 2026.`, 'two.log')?.unfinished).toBe(false);
  });
  it('is unfinished when the next job stopped before its route section was printed', () => {
    // (each --Link1-- job's output starts with its "Initial command:" and "Entering Link 1" lines,
    // as Gaussian 16 prints them at the start of every job)
    const first = [' Entering Gaussian System, Link 0=g16', ' ----------------------------------------------------------------------', ' #p opt b3lyp/6-31g(d)',
      ' ----------------------------------------------------------------------', ' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles', ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    const started = `${first}\n Initial command:\n /opt/g16/l1.exe "/tmp/Gau-1.inp" -scrdir="/tmp/"\n Entering Link 1 = /opt/g16/l1.exe PID=      1234.\n`;
    expect(readQmOutput(started, 'two.log')?.unfinished).toBe(true);
    expect(readQmOutput(first, 'one.log')?.unfinished).toBe(false);
  });
});

describe('Energy diagrams ▸ an ORCA job naming a method but no basis set', () => {
  // ORCA 6.1 manual, "General Structure of the Input File": the settings of the previous job are
  // carried over to a $new_job job, so a job naming only a method keeps the earlier basis set
  const coords = ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
    '  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', ''];
  const banner = ['', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', '                                         JOB NUMBER  2', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', ''];
  const out = (second: string) => ['                                 * O   R   C   A *',
    '|  1> ! B3LYP D3BJ def2-TZVP Opt Freq', '|  2> * xyz 0 1', '|  3> O 0 0 0', '|  4> *', '|  5> $new_job', `|  6> ${second}`, '|  7> * xyz 0 1', '|  8> O 0 0 0', '|  9> *',
    ...coords, 'FINAL SINGLE POINT ENERGY       -76.400000000', 'Total Enthalpy                    ...    -76.380000 Eh', 'Final Gibbs free energy         ...    -76.390000 Eh',
    ...banner, ...coords, 'FINAL SINGLE POINT ENERGY       -76.330000000', '                             ****ORCA TERMINATED NORMALLY****'].join('\n');
  it('keeps the earlier job\'s basis set', () => {
    expect(readQmOutput(out('! MP2'), 'h2o.out')!.theory).toBe('MP2/def2-TZVP//B3LYP-D3(BJ)/def2-TZVP');
    // (a basis set named is still the job's own)
    expect(readQmOutput(out('! MP2 def2-QZVP'), 'h2o.out')!.theory).toBe('MP2/def2-QZVP//B3LYP-D3(BJ)/def2-TZVP');
    // (and the D3(BJ) correction goes on to another density functional, as every flag does)
    expect(readQmOutput(out('! PBE0'), 'h2o.out')!.theory).toBe('PBE0-D3(BJ)/def2-TZVP//B3LYP-D3(BJ)/def2-TZVP');
  });
  it('keeps no basis set for a composite or semiempirical method, which brings its own', () => {
    // ORCA 6.1 manual, "Simple Input" keyword tables: HF-3c and the other -3c composite methods come
    // with their own basis set and corrections; XTB (GFN-xTB) is a tight-binding method with its own
    // minimal basis
    expect(readQmOutput(out('! HF-3c'), 'h2o.out')!.theory).toBe('HF-3c//B3LYP-D3(BJ)/def2-TZVP');
    expect(readQmOutput(out('! hf-3C'), 'h2o.out')!.theory).toBe('HF-3c//B3LYP-D3(BJ)/def2-TZVP');
    expect(readQmOutput(out('! XTB'), 'h2o.out')!.theory).toBe('XTB//B3LYP-D3(BJ)/def2-TZVP');
    const three = out('! HF-3c').replace('|  9> *', '|  9> *\n| 10> $new_job\n| 11> ! XTB\n| 12> * xyz 0 1\n| 13> O 0 0 0\n| 14> *')
      .replace('****ORCA TERMINATED NORMALLY****', '').concat('\n', banner.join('\n').replace('JOB NUMBER  2', 'JOB NUMBER  3'), '\n', coords.join('\n'), '\nFINAL SINGLE POINT ENERGY        -5.070000000\n                             ****ORCA TERMINATED NORMALLY****');
    expect(readQmOutput(three, 'h2o.out')!.theory).toBe('XTB//B3LYP-D3(BJ)/def2-TZVP');
  });
});

describe('Knowledge Base ▸ Solvents table rows for CPME and 2-MeTHF', () => {
  it('lists cyclopentyl methyl ether and 2-methyltetrahydrofuran with their ICH Q3C class', async () => {
    const { SOLVENTS_TABLE } = await import('../src/kb/solvents');
    const row = (n: string) => SOLVENTS_TABLE.rows.find((r) => r.name === n);
    // ICH Q3C(R8), 2021: cyclopentyl methyl ether Class 2 (PDE 15 mg/day), 2-methyltetrahydrofuran
    // Class 3 (PDE 50 mg/day)
    expect(row('Cyclopentyl methyl ether')?.ich).toBe('Class 2 (limit)');
    expect(row('2-Methyltetrahydrofuran')?.ich).toBe('Class 3 (low toxicity)');
    // (in alphabetical place among Table 1's rows, by its names; its values left empty)
    const names = SOLVENTS_TABLE.rows.map((r) => r.name);
    expect(names.indexOf('Cyclopentyl methyl ether')).toBe(names.indexOf('Cyclohexanone') + 1);
    expect(names.indexOf('2-Methyltetrahydrofuran')).toBe(names.indexOf('Dichloromethane') + 1);
    expect(row('Cyclopentyl methyl ether')?.bp).toBeNull();
  });
});

describe('Analysis panel ▸ boric acid\'s pKa', () => {
  it('gives boric acid its measured pKa, and still none for a borate ester', () => {
    const acid = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()).find((x) => x.kind === 'acid'); } finally { m.delete(); } };
    // CRC Handbook of Chemistry and Physics, 84th ed., Dissociation Constants of Inorganic Acids and
    // Bases: boric acid 9.27 (20 °C), given to 0.1 as every estimate is: 9.3
    expect(acid('OB(O)O')?.pka).toBeCloseTo(9.3, 2);
    expect(acid('OB(O)O')?.group).toBe('boric acid');
    expect(acid('COB(OC)OC')).toBeUndefined();
    // (a boronic acid is still read as one)
    expect(acid('OB(O)c1ccccc1')?.group).toBe('boronic acid');
  });
});

describe('Mass Fragmentation ▸ an atom moved while the engine worked', () => {
  const build = () => {
    const doc = new Doc();
    const ids = doc.edit('m', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6), c = doc.addAtom(28.8, 0, 8);
      doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
      return [a.id, b.id, c.id];
    });
    return { doc, ids, frag: doc.fragmentOf(ids[0]) };
  };
  it('still labels the pieces when an atom only moved', () => {
    const { doc, ids, frag } = build();
    const mb = toMolfile(doc, frag).molblock;
    doc.edit('move', () => doc.updateAtom(ids[2], { x: 40, y: 12 }));
    expect(fragmentUnchanged(doc, ids[0], frag, mb)).toBe(true);
  });
  it('still cancels when an element changed', () => {
    const { doc, ids, frag } = build();
    const mb = toMolfile(doc, frag).molblock;
    doc.edit('move', () => doc.updateAtom(ids[2], { x: 40, y: 12, z: 7 }));
    expect(fragmentUnchanged(doc, ids[0], frag, mb)).toBe(false);
  });
});

describe('3-D Model ▸ the multiplicity xTB Refine was run at', () => {
  it('is kept on the model for the QM input and the next refine', async () => {
    const { refineWithXtb, xtbScanEnergies } = await import('../src/chem/xtb');
    const { chargeAndMultiplicity } = await import('../src/chem/qm-input');
    // methylene, CH2: 8 electrons (atomic numbers C 6, H 1, IUPAC periodic table), so an odd
    // multiplicity, 1 (singlet) or 3 (triplet)
    const ch2 = { atoms: [{ z: 6, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], bonds: [], conformers: [{ xyz: [0, 0, 0, 1.08, 0, 0, -0.3, 1.04, 0], energy: 0 }] };
    const runs: number[] = [];
    const run = async (job: { uhf: number }) => { runs.push(job.uhf); return { xyz: '', energy: -2.5 }; };
    const triplet = await refineWithXtb(ch2, { exe: 'xtb', solvent: '', opt: false, count: 1, multiplicity: 3 }, run);
    expect(runs).toEqual([2]);
    // the QM Input window starts at the triplet
    expect(chargeAndMultiplicity(triplet).multiplicity).toBe(3);
    // xTB energies on the model's shapes, and a refine with no multiplicity asked, run as the triplet
    await xtbScanEnergies({ ...triplet, conformers: [triplet.conformers[0], triplet.conformers[0]] }, ['phi 0', 'phi 10'], { exe: 'xtb', solvent: '' }, run, () => false);
    await refineWithXtb(triplet, { exe: 'xtb', solvent: '', opt: false, count: 1 }, run);
    expect(runs).toEqual([2, 2, 2, 2]);
    // (a model never refined, the second caller, is still at the lowest)
    await xtbScanEnergies(ch2, ['phi 0'], { exe: 'xtb', solvent: '' }, run, () => false);
    expect(runs).toEqual([2, 2, 2, 2, 0]);
    expect(chargeAndMultiplicity(ch2).multiplicity).toBe(1);
  });
});

describe('Check NMR Data ▸ names from an imported shift table', () => {
  it('writes their formulas with subscripts', () => {
    // dichloromethane in CDCl3, 5.30 ppm ("NMR Chemical Shifts of Common Laboratory Solvents as Trace
    // Impurities", J. Org. Chem. 1997, 62, 7512, Table 1)
    const json = JSON.stringify([{ id: 'user-1', title: 'My impurities', columns: [{ key: 'name', label: 'Impurity' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'CH2Cl2', h: '5.30' }, { name: 'Ethyl acetate', h: '2.05' }] }]);
    const got = importedPeaks(json, 'CDCl3', '1H');
    expect(got.map((x) => x.name)).toEqual(['CH₂Cl₂', 'Ethyl acetate']);
    expect(got[0].shift).toBe(5.3);
  });
});

describe('Check NMR Data ▸ multiplicities spelled out', () => {
  const mult = (w: string) => parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 2.61 (${w}, J = 6.9 Hz, 1H), 1.21 (d, J = 6.9 Hz, 6H)`)[0]?.peaks[0]?.mult;
  it('reads septet, octet and nonet, and the other multiplicities written as words', () => {
    expect(mult('septet')).toBe('sept');
    expect(mult('octet')).toBe('oct');
    expect(mult('nonet')).toBe('non');
    expect(mult('sextet')).toBe('sext');
    expect(mult('doublet of doublets')).toBe('dd');
    expect(mult('broad singlet')).toBe('br s');
    // (the short forms as before)
    expect(mult('sept')).toBe('sept');
    expect(mult('dd')).toBe('dd');
  });
  it('reads hyphenated and other spellings, and leaves an "of" it can\'t finish unread', () => {
    expect(mult('doublet-of-doublets')).toBe('dd');
    expect(mult('doublet of multiplets')).toBe('dm');
    expect(mult('double doublet')).toBe('dd');
    expect(mult('quintuplet')).toBe('p');
    expect(mult('sextuplet')).toBe('sext');
    expect(mult('septuplet')).toBe('sept');
    // (not a plain doublet)
    expect(mult('doublet of signals')).toBeUndefined();
    expect(mult('multiplet of doublets')).toBeUndefined();
  });
});

describe('Check NMR Data ▸ couplings labeled with mass numbers or joined by and', () => {
  const js = (d: string) => parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 163.0 (${d}), 77.0`)[0]?.peaks[0]?.j;
  it('reads J13C–19F and J¹³C–¹⁹F', () => {
    // fluorobenzene's ipso carbon, 1J(C,F) about 245 Hz (Structure Determination of Organic
    // Compounds, 4th ed., 2009, 13C NMR, C–F couplings); values here synthetic
    expect(js('d, J13C–19F = 245.3 Hz')).toEqual([245.3]);
    expect(js('d, J¹³C–¹⁹F = 245.3 Hz')).toEqual([245.3]);
    expect(js('d, JC–F = 245.3 Hz')).toEqual([245.3]);
  });
  it('reads a second value after "Hz and" or "Hz &"', () => {
    expect(js('dd, J = 21.1 Hz and 7.9 Hz')).toEqual([21.1, 7.9]);
    expect(js('dd, J = 21.1 Hz & 7.9 Hz')).toEqual([21.1, 7.9]);
    // (with decimal commas too, and an "and" after no Hz joins no value)
    expect(js('dd, J = 21,1 Hz and 7,9 Hz')).toEqual([21.1, 7.9]);
    expect(js('d, J = 245.3 Hz, satellites and 3.5 Hz apart')).toEqual([245.3]);
  });
  it('takes no mass number in a J\'s label for the integration', () => {
    const h = (d: string) => parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 1.21 (${d})`)[0]?.peaks[0];
    expect(h('d, J1H-1H = 7.1 Hz, 2H')?.n).toBe(2);
    expect(h('dt, JF-1H = 47.4 Hz, 2H')?.n).toBe(2);
    expect(h('d, J1H-1H = 7.1 Hz, 2H')?.j).toEqual([7.1]);
  });
  it('SI Project checks read J1H–19F, a mass number being no integration', () => {
    expect(couplings('δ 4.47 (dt, J1H-19F = 47.4 Hz, 2H)').map((c) => c.value)).toEqual([47.4]);
    expect(couplings('δ 4.47 (dt, JF-1H = 47.4 Hz, 2H)').map((c) => c.value)).toEqual([47.4]);
    expect(couplings('δ 4.47 (dt, J1H-F = 47.4 Hz, 2H)').map((c) => c.value)).toEqual([47.4]);
    // (a label that runs into an integration is still none)
    expect(couplings('δ 1.20 (d, J 8, 2H) = 5').map((c) => c.value)).toEqual([]);
  });
});

describe('Analysis panel ▸ estimates of a lone ion and of a salt drawn with a bond to its metal', () => {
  it('gives no logP or density for Na+, H+ with Cl−, or sodium acetate drawn with an Na–O bond', () => {
    const est = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m); } finally { m.delete(); } };
    for (const smi of ['[Na+]', '[H+].[Cl-]', 'CC(=O)O[Na]']) {
      const p = est(smi);
      expect(p.clogp, smi).toBeNull();
      expect(p.density, smi).toBeNull();
    }
    expect(molProps(RDKit, '[Na+]').clogp).toBeNull();
    // (one molecule still gets them: acetic acid, and a Grignard reagent's covalent Mg–C)
    expect(est('CC(=O)O').clogp).not.toBeNull();
    expect(est('C[Mg]Br').clogp).not.toBeNull();
  });
  it('gives none for a lone polyatomic ion or magnesium acetate drawn with Mg–O bonds, but does for a zwitterion', () => {
    const est = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m); } finally { m.delete(); } };
    // (ammonium, acetate, tetramethylammonium: each one ion; magnesium acetate, Mg(OAc)2, a salt:
    // Chemistry of the Elements, 2nd ed., 1997, chapter 5, magnesium's compounds with oxygen ionic)
    for (const smi of ['[NH4+]', 'CC(=O)[O-]', 'C[N+](C)(C)C', 'CC(=O)O[Mg]OC(C)=O']) {
      const p = est(smi);
      expect(p.clogp, smi).toBeNull();
      expect(p.density, smi).toBeNull();
    }
    expect(molProps(RDKit, 'CC(=O)[O-]').clogp).toBeNull();
    // (glycine drawn as its zwitterion, +H3N-CH2-COO-, has no net charge: one compound; and
    // magnesium's bond to chlorine stays covalent, as for a Grignard reagent)
    expect(est('[NH3+]CC(=O)[O-]').clogp).not.toBeNull();
    expect(est('C[Mg]Cl').clogp).not.toBeNull();
  });
});
