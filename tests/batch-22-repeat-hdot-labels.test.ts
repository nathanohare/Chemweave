// Three leftovers from the second-pass outside reviews (chemweavecoordinators #685, #682, #681):
// the command line's structure facts and SMILES with a numbered repeat group drawn out, an H-Dot
// or H-Dash at a ring fusion written to the molfile as the hydrogen's wedge or hash, and a label
// read backwards ((MeO)3Si) joined to its bracketed groups through the atom written next to it.
//
// Sources of the molecules:
// - n-octane: PubChem CID 356, molecular formula C8H18, SMILES CCCCCCCC; n-butane: PubChem CID
//   7843, C4H10.
// - trans- and cis-decalin: the hydrogens on C4a and C8a on opposite faces (trans) or the same face
//   (cis), IUPAC 2013 recommendations, P-93.5.1.1. The SMILES are worked by hand from the OpenSMILES
//   specification (opensmiles.org, section 3.9, tetrahedral centers: @ lists the neighbors after
//   the first counterclockwise as seen from the first). In C1CC[C@H]2CCCC[C@@H]2C1, drawn flat with
//   C4a at (0, 0), C8a at (1, 0), ring A above and ring B below: at C4a (neighbors C4, H, C8a, C5)
//   @ puts the H toward the reader; at C8a (C8, H, C4a, C1) @@ puts it away: opposite faces, trans.
//   With @ at C8a both are toward the reader: cis.
// - (S)-bromochlorofluoromethane: F[C@@H](Cl)Br, worked by hand from the OpenSMILES rule above and
//   the CIP rules (IUPAC 2013, P-92.1: Br > Cl > F > H; seen with the H away, Br, Cl, F run
//   counterclockwise); RDKit's CIP labeler, a program apart from this one, gives the same S.
// - the groups of the labels read backwards: Si(OCH3)3 is SiO3C3H9, six heavy-atom bonds (its nine
//   C–H bonds are not in the graph): three Si–O and three O–C; Si(OCH2CH3)3 adds three C–C; N(CH(CH3)2)2 is two N–C and
//   four C–C (IUPAC 2013, P-29.6, isopropyl = propan-2-yl).
// - the trimethoxysilyl, triethoxysilyl and dimethoxymethyl groups: Si(OCH3)3, Si(OCH2CH3)3 and
//   CH(OCH3)2, each joined through its Si or C, with the O between it and each alkyl (IUPAC 2013
//   recommendations, P-68.2 for silyl groups and P-63.2.2 for alkoxy groups).

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

// (the engine as it is, but one answer can be changed: a structure the engine reads without its element counts)
vi.mock('../src/cli/engine', async (orig) => {
  const real = await orig<typeof import('../src/cli/engine')>();
  return { ...real, ask: vi.fn(real.ask) };
});
import { ask } from '../src/cli/engine';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structures, smilesLines, writeDrawing } from '../src/cli/ops';
import { molfileToSave } from '../src/io/chem-formats';
import { chiralPrefs } from '../src/chem/chiral-flag';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { labelGraph } from '../src/chem/labels';
import { repeatGroups, expandNumbered, movedCuts } from '../src/chem/polymer';
import { withLeftUnits, withRepeats } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labeled `label` (as tests/repeat-expand.test.ts draws it). */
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

/**
 * CH3-[O-[CH2]inner]outer-CH3: the outer brackets drawn as one pair round the O and the inner CH2,
 * the inner pair round the CH2 (`outerFirst`: the outer brackets drawn first).
 */
function nestedEther(outer: string, inner: string, outerFirst: boolean): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [6, 8, 6, 6].map((z, i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100, z));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const o = () => doc.addShape({ kind: 'bracket', bracket: 'square', x1: 318, y1: 119, x2: 318, y2: 74, pair: true, repeat: outer });
    const n = () => { const [l, r] = bracketsAround({ x1: 332, y1: 88, x2: 342, y2: 106 }, 'square'); doc.addShape(l); doc.addShape({ ...r, repeat: inner }); };
    if (outerFirst) { o(); n(); } else { n(); o(); }
  });
  return doc;
}

describe('the command line with a numbered repeat group (chemweavecoordinators #685)', () => {
  it('describes CH3-[CH2CH2]3-CH3 as n-octane', async () => {
    const [s] = await structures(butane('3'));
    expect(s.formula).toBe('C8H18');
    expect(s.smiles).toBe('CCCCCCCC');
    // (the drawing's own atoms are counted, as drawn)
    expect(s.atoms).toBe(4);
  }, 30000);
  it('counts a numbered group too big to draw out unit by unit, as the Analysis panel does, with no SMILES', async () => {
    // CH3-[CH2CH2]5000-CH3 is the n-alkane with 2 + 2 × 5000 = 10002 carbons, CnH2n+2: C10002H20006
    const [s] = await structures(butane('5000'));
    expect(s.formula).toBe('C10002H20006');
    expect(s.smiles).toBeNull();
    expect(s.inchi).toBeNull();
    expect(s.error).toBeUndefined();
    expect(s.note).toMatch(/numbered repeat group/);
    // (12.011 × 10002 + 1.008 × 20006, IUPAC 2021 conventional atomic weights, to within their rounding)
    expect(s.mw).toBeCloseTo(12.011 * 10002 + 1.008 * 20006, -1);
  }, 30000);
  it('still gives no formula for a numbered group with no bond crossing its brackets, rather than one unit\'s', async () => {
    const doc = butane('3');
    // (the brackets widened round all four carbons)
    doc.edit('w', () => { for (const sh of [...doc.shapes.values()]) doc.removeShape(sh.id); const [l, r] = bracketsAround({ x1: 300, y1: 84, x2: 360, y2: 108 }, 'square'); doc.addShape(l); doc.addShape({ ...r, repeat: '3' }); });
    const [s] = await structures(doc);
    expect(s.formula).toBe('');
    expect(s.error).toMatch(/numbered repeat group/);
  }, 30000);
  it('says why a structure is left out of a SMILES file, and that a CML file holds one unit of a group too big to draw out', async () => {
    const big = await smilesLines([{ name: 'Long', doc: butane('5000') }]);
    expect(big.data).toBe('');
    expect(big.notes.join('\n')).toMatch(/^Long: left out: .*numbered repeat group/);
    // (a group drawn out is the whole molecule in the file, and a molfile keeps one too big to draw
    // out with its brackets and number (a structural repeat unit): nothing to say for either)
    const mol = await writeDrawing({ name: 'Octane', doc: butane('3') }, 'mol');
    expect(mol.notes.join('\n')).not.toMatch(/numbered repeat group/);
    expect((await writeDrawing({ name: 'Long', doc: butane('5000') }, 'mol')).notes.join('\n')).not.toMatch(/numbered repeat group/);
    expect((await writeDrawing({ name: 'Octane', doc: butane('3') }, 'mrv')).notes.join('\n')).not.toMatch(/numbered repeat group/);
    // (a Marvin document keeps the unit with its count, a multiple group; a CML file has none: the unit alone, which is said)
    const mrv = await writeDrawing({ name: 'Long', doc: butane('5000') }, 'mrv');
    expect(mrv.notes.join('\n')).not.toMatch(/numbered repeat group/);
    expect(String(mrv.data)).toMatch(/role="MultipleSgroup" atomRefs="a2 a3" title="5000"/);
    expect((await writeDrawing({ name: 'Long', doc: butane('5000') }, 'cml')).notes.join('\n')).toMatch(/1 numbered repeat group written as one unit/);
    expect((await writeDrawing({ name: 'Butane', doc: butane('n') }, 'mol')).notes.join('\n')).not.toMatch(/numbered repeat group/);
  }, 30000);
  it('refuses a count too big to give a formula of whole numbers, rather than C2e+25 or Infinity', async () => {
    // CH3-[CH2CH2]1000000-CH3 is the n-alkane with 2 + 2 × 1000000 = 2000002 carbons, CnH2n+2
    expect((await structures(butane('1000000')))[0].formula).toBe('C2000002H4000006');
    for (const label of ['1000001', '1' + '0'.repeat(25), '9'.repeat(320)]) {
      const [s] = await structures(butane(label));
      expect(s.formula, label.slice(0, 8)).toBe('');
      expect(s.error, label.slice(0, 8)).toMatch(/too many to count/);
    }
  }, 30000);
  it('gives no formula when the engine reads the structure without its element counts, rather than one unit\'s', async () => {
    const real = vi.mocked(ask).getMockImplementation()!;
    vi.mocked(ask).mockImplementationOnce(async (m) => {
      const a = await real(m) as Awaited<ReturnType<typeof ask<'analyze'>>>;
      return { ...a, results: a.results.map((r) => ({ ...r, props: undefined })) } as never;
    });
    const [s] = await structures(butane('5000'));
    expect(s.formula).toBe('');
    expect(s.error).toMatch(/element counts/);
  }, 30000);
  it('says when a unit counted unit by unit has atoms that can\'t be weighed', async () => {
    // CH3-[CH2-CH(R)]5000-CH3: R is left out of the numbers, so they are of the core only
    const doc = butane('5000');
    doc.edit('r', () => { const c = [...doc.atoms.values()][2]; const r = doc.addAtom(c.x, c.y - 14, 6, { label: 'R' }); doc.addBond(c.id, r.id, 1); });
    const [s] = await structures(doc);
    expect(s.note).toMatch(/can't be weighed/);
  }, 30000);
  it('gives the right formula for a numbered group inside one that is drawn out, whichever was drawn first', async () => {
    // CH3-[O-[CH2]2]3-CH3 is CH3-O-CH2CH2-O-CH2CH2-O-CH2CH2-CH3: C 1 + 3 × 2 + 1 = 8, H 3 + 3 × 4 + 3 = 18, O 3
    // (worked by hand). The inner group is drawn out first; the outer one, which shares a crossing
    // bond with it, is counted unit by unit with the inner copies in its unit (coordinators #799,
    // item #734: before, the outer drawn first gave no formula)
    for (const outerFirst of [true, false]) expect((await structures(nestedEther('3', '2', outerFirst)))[0].formula, String(outerFirst)).toBe('C8H18O3');
  }, 30000);
  it('gives no formula for two numbered groups one inside the other, both too big to draw out', async () => {
    // CH3-[O-[CH2]3000]5000-CH3 has 5000 × 3000 CH2 (worked by hand); counting each group's unit
    // once more per its own count gives 5000 + 2999 of them, a wrong formula
    for (const outerFirst of [true, false]) {
      const [s] = await structures(nestedEther('5000', '3000', outerFirst));
      expect(s.formula, String(outerFirst)).toBe('');
      expect(s.error, String(outerFirst)).toMatch(/inside or overlapping another one that can't be drawn out/);
    }
  }, 30000);
  it('multiplies a charged unit\'s charge with it', async () => {
    // CH3-[CH2-NH2+]5000-CH3: C 1 + 5000 + 1 = 5002, H 3 + 5000 × 4 + 3 = 20006, N 5000, charge +5000 (worked by hand)
    const doc = butane('5000');
    doc.edit('n', () => { const n = [...doc.atoms.values()][2]; doc.updateAtom(n.id, { z: 7, charge: 1 }); });
    const [s] = await structures(doc);
    expect(s.charge).toBe(5000);
    expect(s.formula).toMatch(/^C5002H20006N5000\b/);
    // (and three drawn out: CH3-(CH2NH2+)3-CH3 is C5H18N3, charge +3)
    const three = butane('3');
    three.edit('n', () => { const n = [...three.atoms.values()][2]; three.updateAtom(n.id, { z: 7, charge: 1 }); });
    expect((await structures(three))[0].charge).toBe(3);
  }, 30000);
  it('counts only the numbered groups a Marvin or CML file holds: none for empty brackets', async () => {
    const empty = butane('5000');
    // (a second pair of brackets labeled 4 round nothing, far from the structure)
    empty.edit('e', () => { const [l, r] = bracketsAround({ x1: 500, y1: 84, x2: 525, y2: 108 }, 'square'); empty.addShape(l); empty.addShape({ ...r, repeat: '4' }); });
    expect((await writeDrawing({ name: 'Long', doc: empty }, 'cml')).notes.join('\n')).toMatch(/^1 numbered repeat group written/m);
    // (a Marvin document keeps the one round atoms, so nothing is said, and has no group for the empty brackets)
    const mrv = await writeDrawing({ name: 'Long', doc: empty }, 'mrv');
    expect(String(mrv.data).match(/role="MultipleSgroup"[^>]*/g)).toEqual(['role="MultipleSgroup" atomRefs="a2 a3" title="5000"/']);
    expect(mrv.notes).toEqual([]);
  }, 30000);
  it('leaves a count of 1 as drawn, and gives a polymer\'s n as its repeat unit, not drawn out', async () => {
    // n-butane, C4H10 (PubChem CID 7843)
    expect((await structures(butane('1')))[0].formula).toBe('C4H10');
    // (a polymer, as the Analysis panel gives it: the end groups and the unit with its letter, never
    // butane, the one unit drawn; changed with the coordinators' structure-chemistry batch of 2026-12-21)
    // polyethylene with methyl ends: C2H6 end groups, C2H4 unit (no source needed: CH3 + CH3 and CH2CH2 as drawn)
    expect((await structures(butane('n')))[0].formula).toBe('C2H6(C2H4)n');
  }, 30000);
});

/**
 * The Analysis panel's numbers for a drawing of one structure, as its analysisExport and withUnits
 * (src/main.ts) make them: the numbered groups drawn out, the rest counted by withLeftUnits, with
 * the chemistry engine the command line uses.
 */
async function panelNumbers(doc: Doc, props = true) {
  const groups = repeatGroups(doc);
  const ids = [...doc.atoms.keys()];
  const x = expandNumbered(doc, ids, groups);
  const raw = x ? toMolfile(x.doc, x.ids) : toMolfile(doc, ids);
  const moved = movedCuts(x, raw);
  const ex = { ...raw, map: x ? raw.map.map((id) => (x.copies.has(id) ? -1 : id)) : raw.map, moved, left: x ? x.left : groups };
  const [r] = (await ask<'analyze'>({ type: 'analyze', mols: [{ molblock: ex.molblock, map: ex.map }] })).results;
  return withLeftUnits(doc, groups, ex, props ? r : { ...r, props: undefined }, async (molblock, cuts) => (await ask<'fragments'>({ type: 'fragments', molblock, cuts })).results);
}

describe('the Analysis panel with a numbered repeat group it can\'t draw out, as the command line', () => {
  it('counts CH3-[CH2CH2]5000-CH3 unit by unit, with no SMILES', async () => {
    // the n-alkane with 2 + 2 × 5000 = 10002 carbons, CnH2n+2: C10002H20006
    const w = await panelNumbers(butane('5000'));
    expect(w!.r.formula).toBe('C10002H20006');
    expect(w!.r.smiles).toBe('');
    expect(w!.r.error).toBeUndefined();
  }, 30000);
  it('refuses a count too big to give a formula of whole numbers, rather than C2e+25 or Infinity', async () => {
    for (const label of ['1000001', '1' + '0'.repeat(25), '9'.repeat(320)]) {
      const w = await panelNumbers(butane(label));
      expect(w!.r.formula, label.slice(0, 8)).toBe('');
      expect(w!.r.error, label.slice(0, 8)).toMatch(/too many to count/);
    }
  }, 30000);
  it('gives no formula for a group inside another that is repeated, rather than a wrong one', async () => {
    // (CH3-[O-[CH2]3000]5000-CH3: both groups too big to draw out)
    for (const doc of [nestedEther('5000', '3000', true), nestedEther('5000', '3000', false)]) {
      const w = await panelNumbers(doc);
      expect(w!.r.formula).toBe('');
      expect(w!.r.error).toMatch(/inside or overlapping another/);
    }
    // CH3-[O-[CH2]2]3-CH3, whichever group was drawn first: C 1 + 3 × 2 + 1 = 8, H 18, O 3 (worked by hand)
    for (const outerFirst of [true, false]) expect((await panelNumbers(nestedEther('3', '2', outerFirst)))!.r.formula).toBe('C8H18O3');
  }, 30000);
  it('gives no formula when the engine gives no element counts, rather than one unit\'s', async () => {
    const w = await panelNumbers(butane('5000'), false);
    expect(w!.r.formula).toBe('');
    expect(w!.r.error).toMatch(/element counts/);
  }, 30000);
});

describe('a polymer with charged units', () => {
  const result = (formula: string, counts: Record<string, number>, charge: number) => ({ formula, exact: 0, mw: 0, charge, smiles: '', props: { counts } }) as unknown as FragmentResult;
  it('counts a numbered group\'s charge into the end groups and keeps a charged unit\'s charge with the unit', () => {
    // CH3-[CH2-NH2+]5000-[CH2CH2]n-CH3, drawn with one of each unit: CH3 + CH2NH2 + CH2CH2 + CH3 is
    // C5H16N, charge +1. The 4999 more CH4N+ units make the ends C 5 - 2 + 4999 = 5002,
    // H 16 - 4 + 4 × 4999 = 20008, N 5000, charge +5000 (worked by hand)
    const both = withRepeats(result('C5H16N+', { C: 5, H: 16, N: 1 }, 1), [
      { text: '5000', count: 5000, counts: { C: 1, H: 4, N: 1 }, exact: 0, mw: 0, charge: 1 },
      { text: 'n', count: null, counts: { C: 2, H: 4 }, exact: 0, mw: 0 },
    ]);
    expect(both.polymer!.ends).toBe('C5002H20008N5000 5000+');
    expect(both.r.charge).toBe(5000);
    // CH3-[CH2-NH2+]n-CH3: C3H10N+ drawn; the unit CH4N+ carries the charge, the ends C2H6 none (worked by hand)
    const charged = withRepeats(result('C3H10N+', { C: 3, H: 10, N: 1 }, 1), [{ text: 'n', count: null, counts: { C: 1, H: 4, N: 1 }, exact: 0, mw: 0, charge: 1 }]);
    expect(charged.r.formula).toBe('C2H6(CH4N+)n');
  });
});

const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
const smilesOf = (doc: Doc, files = false) => {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', files ? { files: true } : {}).molblock);
  try { return m.get_smiles() as string; } finally { m.delete(); }
};
const TRANS_DECALIN = 'C1CC[C@H]2CCCC[C@@H]2C1', CIS_DECALIN = 'C1CC[C@H]2CCCC[C@H]2C1';

/** Decalin drawn flat with no wedges, its two ring-fusion carbons marked H-Dot or H-Dash. */
function decalin(h1: 'dot' | 'dash', h2: 'dot' | 'dash'): Doc {
  const m = RDKit.get_mol('C1CCC2CCCCC2C1');
  m.set_new_coords(true);
  const doc = new Doc();
  try { doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200)); } finally { m.delete(); }
  const fusion = [...doc.atoms.keys()].filter((id) => doc.neighbors(id).length === 3);
  expect(fusion.length).toBe(2);
  doc.edit('h', () => { doc.updateAtom(fusion[0], { hDot: h1 }); doc.updateAtom(fusion[1], { hDot: h2 }); });
  return doc;
}

describe('H-Dot and H-Dash at a ring fusion in a molfile (chemweavecoordinators #682)', () => {
  it('writes cis- and trans-decalin as the two molecules they are', () => {
    for (const files of [false, true]) {
      expect(smilesOf(decalin('dot', 'dot'), files)).toBe(canonical(CIS_DECALIN));
      expect(smilesOf(decalin('dash', 'dash'), files)).toBe(canonical(CIS_DECALIN));
      expect(smilesOf(decalin('dot', 'dash'), files)).toBe(canonical(TRANS_DECALIN));
    }
  });
  it('writes a hash for a dot and a wedge for a dash, from the carbon, on a bond to an unmarked atom', () => {
    const doc = decalin('dot', 'dash');
    const ex = toMolfile(doc, doc.atoms.keys(), '', { files: true });
    const lines = ex.molblock.split('\n');
    const [na, nb] = [+lines[3].slice(0, 3), +lines[3].slice(3, 6)];
    // (no atom added: ten carbons, eleven bonds)
    expect([na, nb]).toEqual([10, 11]);
    const at = (i: number) => doc.atoms.get(ex.map[i - 1])!;
    const stereo = lines.slice(4 + na, 4 + na + nb).filter((l) => +l.slice(9, 12)).map((l) => ({ from: at(+l.slice(0, 3)), to: at(+l.slice(3, 6)), s: +l.slice(9, 12) }));
    expect(stereo.map((x) => [x.from.hDot, x.s]).sort()).toEqual([['dash', 1], ['dot', 6]]);
    expect(stereo.every((x) => !x.to.hDot)).toBe(true);
  });
  it('leaves an H-Dot on a carbon a wedge already describes as that wedge, and one without three bonds alone', () => {
    // a wedge drawn by hand from a fusion carbon makes it the other face: trans, whatever its H-Dot says
    const doc = decalin('dot', 'dot');
    const atom = [...doc.atoms.values()].find((a) => a.hDot)!;
    const ring = doc.neighbors(atom.id).find((n) => !n.hDot)!;
    const b = doc.bondBetween(atom.id, ring.id)!;
    doc.edit('w', () => doc.updateBond(b.id, { a1: atom.id, a2: ring.id, display: 'wedge' }));
    expect(smilesOf(doc)).toBe(canonical(TRANS_DECALIN));
    // (a marked carbon with one bond, not three: nothing written for it)
    const me = new Doc();
    me.edit('m', () => { const c = me.addAtom(0, 0); const o = me.addAtom(14, 0); me.addBond(c.id, o.id, 1); me.updateAtom(c.id, { hDot: 'dot' }); });
    expect(toMolfile(me, me.atoms.keys()).molblock).not.toMatch(/^ {2}1 {2}2 {2}1 {2}[16]/m);
  });
});

describe('H-Dot and the chiral flag', () => {
  afterEach(() => { chiralPrefs.unflagged = 'racemic'; });
  it('counts an H-Dot or H-Dash as a wedge: absolute only when wedges alone mean one enantiomer', () => {
    // (BIOVIA CTfile Formats, V2000 counts line: the chiral flag in columns 13-15; the hydrogen's
    // hash or wedge is a wedge like any other, so Settings ▸ Preferences decides it as for wedges)
    const flag = () => { const doc = decalin('dot', 'dash'); return +molfileToSave(doc, [...doc.atoms.keys()]).molblock.split('\n')[3].slice(12, 15); };
    expect(flag()).toBe(0);
    chiralPrefs.unflagged = 'absolute';
    expect(flag()).toBe(1);
  });
});

describe('H-Dot with the three bonds within half a turn', () => {
  it('reads the same whichever order the bonds were drawn in, and as a hydrogen drawn on a wedge', () => {
    // C with F, Cl and Br at 30°, 90° and 150° (a bridgehead drawn in perspective); the H toward
    // the reader is the same molecule as the H drawn on a wedge (BIOVIA CTfile Formats, V2000 bond
    // block: stereo 1, up, from the first atom)
    const at = (deg: number) => ({ x: 14 * Math.cos(deg * Math.PI / 180), y: -14 * Math.sin(deg * Math.PI / 180) });
    const build = (order: number[], h: 'dot' | 'wedge') => {
      const doc = new Doc();
      doc.edit('d', () => {
        const c = doc.addAtom(0, 0);
        const sub = [[9, 30], [17, 90], [35, 150]];
        for (const i of order) { const p = at(sub[i][1]); doc.addBond(c.id, doc.addAtom(p.x, p.y, sub[i][0]).id, 1); }
        if (h === 'dot') doc.updateAtom(c.id, { hDot: 'dot' });
        else { const p = at(270); const hh = doc.addAtom(p.x, p.y, 1); doc.addBond(c.id, hh.id, 1, 'wedge'); }
      });
      return doc;
    };
    // (S)-CHBrClF: F at 30°, Cl at 90°, Br at 150° with the H toward the reader (see the sources above)
    const want = canonical('F[C@@H](Cl)Br');
    expect(canonical(smilesOf(build([0, 1, 2], 'wedge')))).toBe(want);
    for (const order of [[0, 1, 2], [1, 0, 2], [1, 2, 0], [2, 1, 0]]) expect(smilesOf(build(order, 'dot')), order.join('')).toBe(want);
  });
  it('takes two bonds drawn one over the other as no gap, not the widest', () => {
    // C with F at 30°, Cl at 30° beyond it, Br at 200°: the widest gap is between Br and the other
    // two (190°), so the hash goes on C–Br, beside it, not on C–F or C–Cl
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0);
      const put = (z: number, deg: number, r: number) => doc.addBond(c.id, doc.addAtom(r * Math.cos(deg * Math.PI / 180), -r * Math.sin(deg * Math.PI / 180), z).id, 1);
      put(9, 30, 14); put(17, 30, 28); put(35, 200, 14);
      doc.updateAtom(c.id, { hDot: 'dot' });
    });
    const ex = toMolfile(doc, doc.atoms.keys(), '', { files: true });
    const lines = ex.molblock.split('\n');
    const [na, nb] = [+lines[3].slice(0, 3), +lines[3].slice(3, 6)];
    const hashed = lines.slice(4 + na, 4 + na + nb).filter((l) => +l.slice(9, 12) === 6).map((l) => doc.atoms.get(ex.map[+l.slice(3, 6) - 1])!.z);
    expect(hashed).toEqual([35]);
  });
});

/** The label's atoms by element, and each bond as the two elements it joins, sorted. */
function shape(label: string): { first: number; bonds: string[] } {
  const g = labelGraph(label, 1)!;
  return { first: g.atoms[0].z, bonds: g.bonds.map((b) => [g.atoms[b.a].z, g.atoms[b.b].z].sort((p, q) => p - q).join('-')).sort() };
}

describe('a label read backwards with bracketed groups (chemweavecoordinators #681)', () => {
  it('joins (MeO)3Si through each O, as Si(OMe)3', () => {
    // Si–O three times and O–C three times; no Si–C
    expect(shape('(MeO)3Si')).toEqual({ first: 14, bonds: ['6-8', '6-8', '6-8', '8-14', '8-14', '8-14'] });
    expect(shape('(CH3O)3Si')).toEqual({ first: 14, bonds: ['6-8', '6-8', '6-8', '8-14', '8-14', '8-14'] });
    // (and as a whole label with no bond, (MeO)3SiH, read from its Si)
    const g = labelGraph('(MeO)3SiH', 0)!;
    expect(g.bonds.filter((b) => [g.atoms[b.a].z, g.atoms[b.b].z].sort().join('-') === '14-6').length).toBe(0);
  });
  it('does the same for (EtO)3Si, (MeO)2CH and (MeOCH2)2N', () => {
    expect(shape('(EtO)3Si')).toEqual({ first: 14, bonds: ['6-6', '6-6', '6-6', '6-8', '6-8', '6-8', '8-14', '8-14', '8-14'] });
    expect(shape('(MeO)2CH')).toEqual({ first: 6, bonds: ['6-8', '6-8', '6-8', '6-8'] });
    // N–CH2 twice, not N–CH3
    const g = labelGraph('(MeOCH2)2N', 1)!;
    const onN = g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => (b.a === 0 ? b.b : b.a));
    expect(onN.map((i) => g.bonds.filter((b) => b.a === i || b.b === i).length)).toEqual([2, 2]);
  });
  it('joins a chain group that starts the label to the structure as written', () => {
    // Br(CH2CH2)2 is a 4-bromobutyl group: the structure's bond on the CH2 at the far end from Br
    for (const [label, end] of [['Br(CH2CH2)2', 35], ['HO(CH2CH2)2', 8], ['F3C(CF2CF2)2', 9]] as const) {
      const g = labelGraph(label, 1)!;
      const deg = (i: number) => g.bonds.filter((b) => b.a === i || b.b === i).filter((b) => g.atoms[b.a === i ? b.b : b.a].z === 6).length;
      expect(g.atoms[0].z, label).toBe(6);
      expect(deg(0), label).toBe(1);
      expect(g.atoms.some((a) => a.z === end), label).toBe(true);
    }
  });
  it('keeps (HO)2B and (i-Pr)2N as before', () => {
    expect(shape('(HO)2B')).toEqual({ first: 5, bonds: ['5-8', '5-8'] });
    expect(shape('(i-Pr)2N')).toEqual({ first: 7, bonds: ['6-6', '6-6', '6-6', '6-6', '6-7', '6-7'] });
  });
});
