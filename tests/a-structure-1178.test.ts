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
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { tokenize } from '../src/chem/labels';
import { sameDonorAtoms } from '../src/chem/ligand-bonding';
import { expandWithMolblock } from '../src/chem/expand';
import { NICKNAMES } from '../src/chem/labels';
import { rNumberDigits } from '../src/chem/r-numbers';
import { countElectrons } from '../src/chem/electrons';
import { scalesLinearly } from './matrix';

/** The fastest of three runs of `fn`, in ms (so one pause for garbage collection doesn't count). */
const fastest = (fn: () => void) => Math.min(...[0, 1, 2].map(() => { const t = performance.now(); fn(); return performance.now() - t; }));

describe('Label reading stays linear in the label length', () => {
  // (the cost of 8 times the text is held to 3 × 8 times the cost of the shorter one: a quadratic
  // reading is about 64 times; timed against itself, so a slow machine slows both alike)
  it('reads a long run of charge signs inside a label in linear time', () => {
    // (warmed up at the short length, and 12 times the text: the old reading's cost has a large part in
    // step with the length, so at 8 times it was not always past the limit)
    const cost = (n: number) => fastest(() => tokenize('C' + '-'.repeat(n) + 'x'));
    cost(4000);
    const r = scalesLinearly(cost, 4000, 48000);
    expect(r.ok, `ratio ${r.ratio.toFixed(1)}, allowed ${r.allowed}`).toBe(true);
  }, 60000);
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
  it('takes a pincer joined by its pyridine N, and not a ligand joined by an atom that is no donor of its name', () => {
    // 2,6-bis(dimethylphosphinomethyl)pyridine is a PNP pincer, L3, bonding by both P and the N
    // (Gunanathan and Milstein, Chem. Rev. 2014, 114, 12024), whichever of the three it is written from
    const fromN = 'N1=C(CP(C)C)C=CC=C1CP(C)C';
    expect(sameDonorAtoms({ label: 'PNP', group: fromN })).toBe(true);
    expect(on('PNP', fromN)).toEqual(['L3']);
    expect(sameDonorAtoms({ label: 'PNP', group: 'C1C(CP(C)C)=NC(CP(C)C)=CC=1' })).toBe(false);
    // Xantphos bonds by its two P; its ring O is an ether bridge (Kranenburg et al., Organometallics
    // 1995, 14, 3081), here the 4,5-bis(dimethylphosphino) one joined by a P, then by that O
    expect(sameDonorAtoms({ label: 'Xantphos', group: 'P(C)(C)C1=CC=CC2=C1OC1=C(P(C)C)C=CC=C1C2(C)C' })).toBe(true);
    expect(sameDonorAtoms({ label: 'Xantphos', group: 'O1C2=C(P(C)C)C=CC=C2C(C)(C)C2=CC=CC(P(C)C)=C12' })).toBe(false);
  });
  it('bonds both P when Expand Label draws a pincer joined by its N', async () => {
    const { labelSmiles, expandSmiles } = await import('../src/chem/expand');
    const { smilesToMol } = await import('../src/cli/engine');
    const doc = new Doc();
    const [pd, l] = doc.edit('c', () => {
      const m = doc.addAtom(0, 0, 46), a = doc.addAtom(40, 0, 7, { label: 'PNP', group: 'N1=C(CP(C)C)C=CC=C1CP(C)C' });
      doc.addBond(a.id, m.id, 1, 'dative');
      return [m.id, a.id];
    });
    const mb = await smilesToMol(expandSmiles(doc, l, labelSmiles(doc.atoms.get(l)!, 1)!));
    doc.edit('Expand Label', () => expandWithMolblock(doc, l, mb!));
    expect(doc.neighbors(pd).map((x) => x.z).sort((a, b) => a - b)).toEqual([7, 15, 15]);
  });
  it('reads a pyrrole NH or a furan O the same drawn Kekulé as written aromatic: no lone pair for a metal', () => {
    // 2,2'-bipyrrole (PubChem CID 260036) and 2,2'-bifuran: the N and O each give their pair to the
    // aromatic ring (Clayden, Organic Chemistry, 2nd ed., ch. 29), so neither is en or DME; 2,2'-biindole too
    for (const group of ['[nH]1cccc1-c1ccc[nH]1', 'N1C=CC=C1C1=CC=CN1', 'N1C2=CC=CC=C2C=C1C1=CC2=CC=CC=C2N1', 'N1C2C(=CC=CC=2)C=C1C1=CC2=CC=CC=C2N1']) expect(sameDonorAtoms({ label: 'en', group }), group).toBe(false);
    for (const group of ['o1cccc1-c1ccco1', 'O1C=CC=C1C1=CC=CO1']) expect(sameDonorAtoms({ label: 'DME', group }), group).toBe(false);
    // (a ring with one double bond only, 2-pyrroline's enamine-like N, or none, is no aromatic ring: read as before)
    expect(sameDonorAtoms({ label: 'en', group: 'N1CCCC1C1CCCN1' })).toBe(true);
    expect(sameDonorAtoms({ label: 'DME', group: 'O1CCCC1C1CCCO1' })).toBe(true);
  });
  it('does not compare a name of one\'s own with more donor atoms than any ligand counted here, whose pairs grow as their square', () => {
    // (no timing: a name of 32 donors is compared with its group, one of 33 is not, so no walk is made from each)
    const chainOf = (donors: number) => 'N' + 'CCN'.repeat(donors - 1);
    try {
      for (const n of [32, 33]) NICKNAMES[`Zq${n}`] = chainOf(n);
      expect(sameDonorAtoms({ label: 'Zq32', group: chainOf(32) + 'C' })).toBe(true);
      expect(sameDonorAtoms({ label: 'Zq33', group: chainOf(33) + 'C' })).toBe(false);
    } finally { delete NICKNAMES.Zq32; delete NICKNAMES.Zq33; }
  });
  it('answers for a large group in time growing in step with its size', () => {
    let run = 0;
    // (a fresh group each run, as each answer is kept: a chain of N, and a long polyether. 32 times the size may take
    // 192 times as long: a quadratic one takes 1024, and memory for the larger groups costs a few times the size alone)
    const time = (make: (n: number) => string) => (n: number) => fastest(() => sameDonorAtoms({ label: 'en', group: make(n) + 'C'.repeat(++run % 7) }));
    for (const make of [(n: number) => 'N'.repeat(n), (n: number) => 'C' + 'OCC'.repeat(n) + 'O', (n: number) => 'N' + 'C'.repeat(n) + 'N']) {
      const cost = time(make);
      cost(1000); // (warmed up)
      const r = scalesLinearly(cost, 1000, 32000, 6);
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
  }, 60000);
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

/**
 * A chain of `atoms` ([element, more]) along the page with square brackets round atoms `from` to `to`
 * for each of `groups`, labeled; `ends[i]` is what bond i keeps (the label's character it meets).
 */
function chain(atoms: [number, object?][], groups: { from: number; to: number; label: string }[], ends: object[] = []): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = atoms.map(([z, more], i) => doc.addAtom(300 + i * 20, 100, z, more ?? {}));
    for (let i = 0; i + 1 < a.length; i++) doc.addBond(a[i].id, a[i + 1].id, 1, 'solid', ends[i] ?? {});
    for (const g of groups) {
      // (an outer group's brackets are taller and further out)
      const out = groups.filter((h) => h !== g && h.from >= g.from && h.to <= g.to).length;
      const [l, r] = bracketsAround({ x1: 293 + g.from * 20 - out * 3, y1: 88 - out * 6, x2: 307 + g.to * 20 + out * 3, y2: 112 + out * 6 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: g.label });
    }
  });
  return doc;
}

/** The Analysis panel's numbers for a drawing, as its analysisExport and withUnits (src/main.ts) make them, with the command line's engine. */
async function panel(doc: Doc, props = true) {
  const { ask } = await import('../src/cli/engine');
  const { toMolfile } = await import('../src/chem/molfile');
  const { repeatGroups, expandNumbered, movedCuts } = await import('../src/chem/polymer');
  const { withLeftUnits } = await import('../src/ui/analysis-panel');
  const groups = repeatGroups(doc), ids = [...doc.atoms.keys()];
  const x = expandNumbered(doc, ids, groups);
  const raw = x ? toMolfile(x.doc, x.ids) : toMolfile(doc, ids);
  const ex = { ...raw, map: raw.map.map((id) => (x?.copies.has(id) ? -1 : id)), moved: movedCuts(x, raw), left: x ? x.left : groups };
  const [r] = (await ask<'analyze'>({ type: 'analyze', mols: [{ molblock: ex.molblock, map: ex.map }] })).results;
  return (await withLeftUnits(doc, groups, ex, props ? r : { ...r, props: undefined }, async (molblock, cuts) => (await ask<'fragments'>({ type: 'fragments', molblock, cuts })).results))!;
}

describe('Repeat groups: a polymer is weighed only where its units can be cut out', () => {
  it('gives no formula for a letter group inside another repeat group, rather than taking it off the end groups twice', async () => {
    const { structures } = await import('../src/cli/ops');
    // CH3-[O-[CH2]m]n-CH3, whose end groups are two CH3, C2H6 (worked by hand): never CH4; and the CH2
    // of CH3-[O-[CH2]m]3-CH3 is in each of the three drawn-out units, not in one
    for (const outer of ['n', '3', '5000']) {
      const doc = chain([[6], [8], [6], [6]], [{ from: 1, to: 2, label: outer }, { from: 2, to: 2, label: 'm' }]);
      const [s] = await structures(doc);
      expect(s.error, outer).toMatch(/repeat group inside or overlapping another one/);
      expect([s.formula, s.polymer], outer).toEqual(['', undefined]);
      const w = await panel(doc);
      expect([w.r.formula, w.r.error, w.polymer], outer).toEqual(['', s.error, undefined]);
    }
    // two groups side by side are each on their own: CH3-[CH2]m-[O]n-CH3
    const [two] = await structures(chain([[6], [6], [8], [6]], [{ from: 1, to: 1, label: 'm' }, { from: 2, to: 2, label: 'n' }]));
    expect(two.formula).toBe('C2H6(CH2)m(O)n');
    // and a numbered group drawn out inside a letter one is part of its unit: CH3-[O-[CH2]2]n-CH3
    const [inside] = await structures(chain([[6], [8], [6], [6]], [{ from: 1, to: 2, label: 'n' }, { from: 2, to: 2, label: '2' }]));
    expect(inside.formula).toBe('C2H6(C2H4O)n');
  }, 60000);

  it('cuts a unit written as one label where each bond meets it, F-[CH2CH2]n-Cl with the Cl on the second C', async () => {
    const { structures } = await import('../src/cli/ops');
    // the unit is C2H4 (ethylene, PubChem CID 6325, is that formula) and the ends F and Cl, however the
    // label is joined; masses from the IUPAC standard atomic weights (2 × 12.011 + 4 × 1.008 = 28.054)
    const label: [number, object][] = [[9, {}], [6, { label: 'CH2CH2' }], [17, {}]];
    const doc = (n: string) => chain(label, [{ from: 1, to: 1, label: n }], [{}, { beginAttach: 4 }]);
    const [s] = await structures(doc('n'));
    expect(s.formula).toBe('ClF(C2H4)n');
    expect(s.polymer?.units[0].mw).toBeCloseTo(28.054, 2);
    expect((await panel(doc('n'))).r.formula).toBe('ClF(C2H4)n');
    // (a numbered group counted unit by unit: 5000 × C2H4 with F and Cl, worked by hand)
    expect((await structures(doc('5000')))[0].formula).toBe('C10000H20000ClF');
    // drawn out, its units are joined by the same label atoms: F-(CH2)6-Cl, 1-chloro-6-fluorohexane, one chain
    expect((await structures(doc('3')))[0].smiles).toMatch(/^(FC{6}Cl|ClC{6}F)$/);
    // beside a group drawn out, whose far bond is moved to its last unit: CH3-[CH2CH2]2-[O]n-CH3
    const [moved] = await structures(chain([[6], [6, { label: 'CH2CH2' }], [8], [6]], [{ from: 1, to: 1, label: '2' }, { from: 2, to: 2, label: 'n' }], [{}, { beginAttach: 4 }]));
    expect(moved.formula).toBe('C6H14(O)n');
  }, 60000);

  it('breaks the bond drawn, for Mass Fragmentation too, and says so when it is not in the molfile', async () => {
    const { ask } = await import('../src/cli/engine');
    const { toMolfile } = await import('../src/chem/molfile');
    const { fragmentCuts } = await import('../src/chem/polymer');
    const doc = chain([[9], [6, { label: 'CH2CH2' }], [17]], [], [{}, { beginAttach: 4 }]);
    const ex = toMolfile(doc, doc.atoms.keys());
    const index = new Map(ex.map.map((id, k) => [id, k]));
    const cl = [...doc.bonds.values()][1];
    const pieces = async (cuts: [number, number][]) => (await ask<'fragments'>({ type: 'fragments', molblock: ex.molblock, cuts })).results;
    // 1-chloro-2-fluoroethane broken at C-Cl: Cl and C2H4F (worked by hand)
    const got = await pieces(fragmentCuts([cl], index, ex.bondAt));
    expect('error' in got ? got : got.map((p) => p.formula).sort()).toEqual(['C2H4F', 'Cl']);
    // a drawn H broken off fluoromethane: H and CH2F (worked by hand)
    const hf = chain([[1], [6], [9]], []), hx = toMolfile(hf, hf.atoms.keys());
    const h = (await ask<'fragments'>({ type: 'fragments', molblock: hx.molblock, cuts: fragmentCuts([[...hf.bonds.values()][0]], new Map(hx.map.map((id, k) => [id, k])), hx.bondAt) })).results;
    expect('error' in h ? h : h.map((p) => p.formula).sort()).toEqual(['CH2F', 'H']);
    // the label's first atom has no bond to the Cl
    expect(await pieces([[index.get(cl.a1)!, index.get(cl.a2)!]])).toEqual({ error: expect.stringMatching(/bond to break/) });
  }, 60000);

  it('cuts a unit with a drawn H in it that comes before its other atoms', async () => {
    const { structures } = await import('../src/cli/ops');
    const doc = new Doc();
    doc.edit('d', () => {
      const h = doc.addAtom(324, 88, 1);
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      doc.addBond(a[1].id, h.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 80, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: 'n' });
    });
    // polyethylene with methyl ends, one H of a unit drawn: C2H6(C2H4)n still
    expect((await structures(doc))[0].formula).toBe('C2H6(C2H4)n');
  }, 60000);

  it('gives no formula when the engine gives no element counts, rather than the one unit drawn', async () => {
    const w = await panel(butane('n'), false);
    expect(w.r.formula).toBe('');
    expect(w.r.error).toMatch(/^This structure has a repeat group and its element counts/);
  }, 60000);
});

describe('Command line: a polymer whose units or ends are not plain', () => {
  /** What info prints for a drawing. */
  const info = async (doc: Doc, name = 'polymer') => {
    const { writeDrawing } = await import('../src/cli/ops');
    const { run } = await import('../src/cli/main');
    const dir = mkdtempSync(join(tmpdir(), 'cw-polymer-'));
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const file = join(dir, `${name}.cdxml`);
      writeFileSync(file, (await writeDrawing({ name, doc }, 'cdxml')).data);
      expect(await run(['info', file])).toBe(0);
      return out.mock.calls.map((c) => String(c[0])).join('');
    } finally { out.mockRestore(); err.mockRestore(); rmSync(dir, { recursive: true, force: true }); }
  };

  it('gives a charged unit\'s charge with the unit, and no net charge for the whole', async () => {
    const { structures } = await import('../src/cli/ops');
    // CH3-[CH2-NH2+]n-CH3: the unit CH4N+ carries the charge, n times, and the two CH3 none (worked by hand)
    const doc = chain([[6], [6], [7, { charge: 1 }], [6]], [{ from: 1, to: 2, label: 'n' }]);
    const [s] = await structures(doc);
    expect(s.formula).toBe('C2H6(CH4N+)n');
    expect(s.charge).toBeNull();
    expect([s.polymer?.units[0].charge, s.polymer?.endsCharge]).toEqual([1, 0]);
    expect(await info(doc)).toMatch(/Formula: C2H6\(CH4N\+\)n\n/);
    // CH3-NH2+-[CH2CH2]n-CH3: only an end is charged, the whole polymer's one charge
    const [end] = await structures(chain([[6], [7, { charge: 1 }], [6], [6], [6]], [{ from: 2, to: 3, label: 'n' }]));
    expect([end.charge, end.polymer?.units[0].charge]).toEqual([1, undefined]);
    // the descriptors under a structure: no charge of one unit after the whole formula
    const { descriptorRuns } = await import('../src/ui/analysis-panel');
    expect(descriptorRuns((await panel(doc)).r, ['formula'], '[M+H]+').map((x) => x.text).join('')).toMatch(/\(CH4N\+\)n$/);
  }, 60000);

  it('keeps the units\' masses when a wildcard atom is in the end groups only, as the Analysis panel does', async () => {
    const { structures } = await import('../src/cli/ops');
    // *-[CH2CH2]n-CH3: the unit C2H4 is 28.054 g/mol (IUPAC standard atomic weights, abridged, 2021)
    const star: [number, object][] = [[0, { label: '*' }], [6, {}], [6, {}], [6, {}]];
    const doc = chain(star, [{ from: 1, to: 2, label: 'n' }]);
    const [s] = await structures(doc);
    expect(s.polymer?.units).toEqual([{ text: 'n', formula: 'C2H4', mw: expect.closeTo(28.054, 2), exactMass: expect.closeTo(28.0313, 3) }]);
    expect([s.polymer?.ends, s.polymer?.endsMw, s.polymer?.endsExactMass]).toEqual(['CH3', null, null]);
    expect(await info(doc)).toMatch(/Repeat unit \(C2H4\)n: 28\.05 g\/mol.*\n.*End groups CH3 and a wildcard atom \(\*\): no masses\n/);
    // in the unit it leaves the core formula only
    const [inUnit] = await structures(chain([[6], [0, { label: '*' }], [6], [6]], [{ from: 1, to: 2, label: 'n' }]));
    expect(inUnit.polymer).toBeUndefined();
  }, 60000);

  it('says a list of elements could be more than one element, and an R group anything', async () => {
    const { structures } = await import('../src/cli/ops');
    const end = async (label: string) => (await structures(chain([[6, { label }], [6], [6], [6]], [{ from: 1, to: 2, label: 'n' }])))[0].note;
    expect(await end('[Cl, Br]')).toMatch(/\[Cl, Br\] could be more than one element\.$/);
    expect(await end('R')).toMatch(/R could be anything\.$/);
  }, 60000);

  it('prints a repeat group\'s label as its visible text, on its own line', async () => {
    const { run } = await import('../src/cli/main');
    const dir = mkdtempSync(join(tmpdir(), 'cw-polymer-'));
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const { writeDrawing } = await import('../src/cli/ops');
      const file = join(dir, 'p.mol');
      const mol = String((await writeDrawing({ name: 'p', doc: butane('n') }, 'mol')).data);
      writeFileSync(file, mol.replace(/^(M {2}SMT.*)$/m, '$1\u001b[2J'));
      await run(['info', file]);
      const text = out.mock.calls.map((c) => String(c[0])).join('');
      expect(text).toContain('Formula: ');
      expect(text).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    } finally { out.mockRestore(); rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
});
