// @vitest-environment jsdom
//
// Coordinators batch: structure chemistry lows (labels, donors, polymers on the command line). Drawings
// are built here in code with textbook structures; every expected chemistry value has its source beside it.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { textRuns } from '../src/chem/arrow-text';
import { saltSmilesMolfiles } from '../src/library/structures';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { tokenize, sameDonorAtoms } from '../src/chem/labels';
import { rNumberDigits } from '../src/chem/r-numbers';
import { countElectrons } from '../src/chem/electrons';
import { scalesLinearly } from './matrix';

/** The fastest of three runs of `fn`, in ms (so one pause for garbage collection doesn't count). */
const fastest = (fn: () => void) => Math.min(...[0, 1, 2].map(() => { const t = performance.now(); fn(); return performance.now() - t; }));

describe('Label reading stays linear in the label length', () => {
  // (the cost of 8 times the text is held to 3 × 8 times the cost of the shorter one: a quadratic
  // reading is about 64 times; timed against itself, so a slow machine slows both alike)
  it('reads a long run of charge signs inside a label in linear time', () => {
    tokenize('CH3');
    const r = scalesLinearly((n) => fastest(() => tokenize('C' + '-'.repeat(n) + 'x')), 4000, 32000);
    expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
  });
  it('reads a long run of charge signs at the end of a label in linear time, and still as the charge', () => {
    const r = scalesLinearly((n) => fastest(() => tokenize('NH3' + '+'.repeat(n))), 4000, 32000);
    expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
    // ammonium, NH4+: the sign after NH3 is its charge (no source needed: how the label is written)
    expect(tokenize('NH3+').map((t) => [t.text, t.count, t.charge])).toEqual([['N', 1, ''], ['H', 3, '+']]);
    expect(tokenize('(3,4)-MDP').some((t) => t.charge)).toBe(false);
  });
  it('reads a long run of numbered R groups in linear time', () => {
    const r = scalesLinearly((n) => fastest(() => tokenize('R1'.repeat(n))), 2500, 20000);
    expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
    const d = scalesLinearly((n) => fastest(() => rNumberDigits('NR2'.repeat(n))), 2500, 20000);
    expect(d.ok, `ratio ${d.ratio.toFixed(1)}, allowed ${d.allowed}`).toBe(true);
    // R1 is R¹ and NR2 counts two R groups on N; CONHR2 is an amide N, room for one R: R²
    // (no source needed: the numbering rule of rNumberDigits, unchanged)
    expect(rNumberDigits('CO2R1')).toEqual([4]);
    expect(rNumberDigits('NR2')).toEqual([]);
    expect(rNumberDigits('CONHR2')).toEqual([5]);
  });
  it('reads a long label with no metal and many names tried in linear time', () => {
    // (each name such as COD tried after a nonmetal asked whether the whole label has a metal in it)
    const r = scalesLinearly((n) => fastest(() => tokenize('PCOD'.repeat(n))), 1000, 8000);
    expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
    // (no source needed: how the label is read, unchanged) COD after a P in a label with no metal is
    // read as the formula C, O, D; in a metal's label (Pt) it stays the cyclooctadiene name
    expect(tokenize('PCOD').map((t) => t.text)).toEqual(['P', 'C', 'O', 'D']);
    expect(tokenize('PtPCOD').some((t) => t.text === 'COD')).toBe(true);
  });
});

describe('A ligand label over a group of its own: the donors must be the ones the name has', () => {
  const on = (label: string, group: string) => {
    const doc = new Doc();
    let pd = 0;
    doc.edit('c', () => {
      const m = doc.addAtom(0, 0, 46);
      const l = doc.addAtom(40, 0, 6, { label, group });
      doc.addBond(m.id, l.id, 1);
      pd = m.id;
    });
    return countElectrons(doc, pd)[0].ligands.map((r) => r.type);
  };
  it('keeps 2,2\'-bipyridine under bpy, but not 4,4\'-bipyridine, whose N are not placed to chelate', () => {
    // 2,2'-bipyridine is a neutral chelating N,N donor, L2 (covalent bond classification, Green,
    // J. Organomet. Chem. 1995, 500, 127); 4,4'-bipyridine (PubChem CID 11107) can't chelate one metal
    // (each group written from the N it joins the metal by, its first atom)
    expect(sameDonorAtoms({ label: 'bpy', group: 'N1=CC=CC=C1C2=CC=CC=N2' })).toBe(true);
    expect(sameDonorAtoms({ label: 'bpy', group: 'N1=CC=C(C=C1)C2=CC=NC=C2' })).toBe(false);
    expect(on('bpy', 'N1=CC=CC=C1C2=CC=CC=N2')).toEqual(['L2']);
  });
  it('does not take a quaternized N, which has no lone pair, for the pincer\'s pyridine N', () => {
    // an N-methylpyridinium N has four bonds and a + charge: no lone pair to give a metal
    // (Clayden, Organic Chemistry, 2nd ed., ch. 29), so this is not the PNP pincer's L3 set
    const pnp = 'P(C(C)C)(C(C)C)CC1=NC(CP(C(C)C)C(C)C)=CC=C1';
    expect(sameDonorAtoms({ label: 'PNP', group: pnp })).toBe(true);
    expect(sameDonorAtoms({ label: 'PNP', group: 'P(C(C)C)(C(C)C)CC1=[N+](C)C(CP(C(C)C)C(C)C)=CC=C1' })).toBe(false);
  });
  it('needs the group to join by a donor, and each donor to keep a lone pair of the same kind', () => {
    // ethylenediamine (en), H2NCH2CH2NH2, binds by both N (Green, J. Organomet. Chem. 1995, 500, 127);
    // N,N'-dimethylethylenediamine (PubChem CID 8070) is a chelating diamine too
    expect(sameDonorAtoms({ label: 'en', group: 'NCCN' })).toBe(true);
    expect(sameDonorAtoms({ label: 'en', group: 'N(C)CCNC' })).toBe(true);
    // ethylenediamine, and 1,2-diaminopropane (PubChem CID 6567), written from a C: the drawn group joins
    // by that C, not by an N, so it does not join as the chelate
    expect(sameDonorAtoms({ label: 'en', group: 'C(CN)N' })).toBe(false);
    expect(sameDonorAtoms({ label: 'en', group: 'CC(N)CN' })).toBe(false);
    // cyanogen, N≡C–C≡N (PubChem CID 9999): nitrile N, not amine N
    expect(sameDonorAtoms({ label: 'en', group: 'N#CC#N' })).toBe(false);
    // 2,2'-bipyrrole (PubChem CID 260036): each pyrrole N carries an H, its lone pair in the ring
    // (Clayden, Organic Chemistry, 2nd ed., ch. 29), so it is no bpy
    expect(sameDonorAtoms({ label: 'bpy', group: '[nH]1cccc1-c1ccc[nH]1' })).toBe(false);
    expect(sameDonorAtoms({ label: 'bpy', group: 'n1ccccc1-c1ccccn1' })).toBe(true);
  });
  it('answers for a large group in time growing in step with its size', () => {
    let run = 0;
    // (a fresh group each run, as each answer is kept: a chain of N, and a long polyether)
    const time = (make: (n: number) => string) => (n: number) => fastest(() => sameDonorAtoms({ label: 'en', group: make(n) + 'C'.repeat(++run % 7) }));
    for (const make of [(n: number) => 'N'.repeat(n), (n: number) => 'C' + 'OCC'.repeat(n) + 'O', (n: number) => 'N' + 'C'.repeat(n) + 'N']) {
      const r = scalesLinearly(time(make), 500, 4000);
      expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
    }
  });
});

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labeled `label`. */
function butane(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

describe('Command line: a polymer\'s n is counted as a repeat unit', () => {
  it('gives CH3–[CH2CH2]n–CH3 as the end groups and (C2H4)n, as the Analysis panel does, not butane', async () => {
    const { structures } = await import('../src/cli/ops');
    const [s] = await structures(butane('n'));
    // polyethylene with methyl ends: end groups C2H6 and the unit C2H4. Masses from the IUPAC
    // standard atomic weights (abridged, 2021: C 12.011, H 1.008) and the atomic masses of 12C
    // (12 exactly) and 1H (1.00782503; AME2020, Wang et al., Chin. Phys. C 2021, 45, 030003)
    expect(s.formula).toBe('C2H6(C2H4)n');
    expect(s.smiles).toBeNull();
    expect(s.mw).toBeNull();
    expect(s.polymer?.units).toEqual([{ text: 'n', formula: 'C2H4', mw: expect.closeTo(28.054, 2), exactMass: expect.closeTo(28.0313, 3) }]);
    expect(s.polymer?.ends).toBe('C2H6');
    expect(s.polymer?.endsMw).toBeCloseTo(30.07, 1);
    // (ethane's C2H6, 2 × 12 + 6 × 1.00782503: AME2020, DOI 10.1088/1674-1137/abddaf; PubChem CID 6324)
    expect(s.polymer?.endsExactMass).toBeCloseTo(30.04695, 3);
    // (a numbered group is still the whole molecule: n-octane, C8H18, PubChem CID 356)
    const [oct] = await structures(butane('3'));
    expect(oct.formula).toBe('C8H18');
  });
});

describe('Command line: info\'s text output gives a polymer\'s repeat unit and end groups', () => {
  it('lists the repeat unit and the end groups with their masses, and no single SMILES', async () => {
    const { writeDrawing } = await import('../src/cli/ops');
    const { run } = await import('../src/cli/main');
    const dir = mkdtempSync(join(tmpdir(), 'cw-polymer-'));
    try {
      const file = join(dir, 'polyethylene.cdxml');
      writeFileSync(file, (await writeDrawing({ name: 'polyethylene', doc: butane('n') }, 'cdxml')).data);
      const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      let text = '';
      try {
        expect(await run(['info', file])).toBe(0);
        text = out.mock.calls.map((c) => String(c[0])).join('');
      } finally { out.mockRestore(); err.mockRestore(); }
      // polyethylene with methyl ends: unit C2H4, 2 × 12.011 + 4 × 1.008 = 28.05 g/mol, 2 × 12 + 4 ×
      // 1.00782503 = 28.0313; end groups C2H6, 30.07 g/mol and 30.04695 (IUPAC standard atomic weights,
      // abridged, 2021; AME2020, Wang et al., Chin. Phys. C 2021, 45, 030003)
      expect(text).toContain('Formula: C2H6(C2H4)n');
      expect(text).toContain('Repeat unit (C2H4)n: 28.05 g/mol, exact mass 28.0313');
      // (30.04695 lies on the rounding edge of the fourth place: either way is right)
      expect(text).toMatch(/End groups C2H6: 30\.07 g\/mol, exact mass 30\.04(69|70)\n/);
      expect(text).toContain('SMILES: (not available)');
      expect(text).not.toContain('Molecular weight:');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
});

describe('Assistant: the selected structures\' SMILES keep the counterions typed as text', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const smiles = (mb: string) => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };
  it('sends tetramethylammonium with BF4− typed and grouped beside it as the salt, and a neutral structure alone', () => {
    const doc = new Doc();
    let n = 0, ch4 = 0;
    doc.edit('draw', () => {
      ch4 = doc.addAtom(20, 100, 6).id;
      const a = doc.addAtom(100, 100, 7, { charge: 1, grp: 1 });
      n = a.id;
      for (const [dx, dy] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) doc.addBond(a.id, doc.addAtom(100 + dx, 100 + dy, 6, { grp: 1 }).id);
      doc.addCaption({ x: 140, y: 100, runs: textRuns('BF4−'), justify: 'left', grp: 1 });
    });
    const got = saltSmilesMolfiles(doc, [doc.fragmentOf(n), doc.fragmentOf(ch4)]).map((ex) => smiles(ex.molblock));
    // tetramethylammonium tetrafluoroborate, C[N+](C)(C)C.F[B-](F)(F)F (PubChem CID 12621); methane, C (PubChem CID 297)
    expect(got).toEqual([smiles('C[N+](C)(C)C.F[B-](F)(F)F'), 'C']);
  });
});
