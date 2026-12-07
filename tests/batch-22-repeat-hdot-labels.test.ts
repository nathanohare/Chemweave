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
// - the groups of the labels read backwards: Si(OCH3)3 is SiO3C3, nine heavy-atom bonds less the
//   three C–H: three Si–O and three O–C; Si(OCH2CH3)3 adds three C–C; N(CH(CH3)2)2 is two N–C and
//   four C–C (IUPAC 2013, P-29.6, isopropyl = propan-2-yl).
// - the trimethoxysilyl, triethoxysilyl and dimethoxymethyl groups: Si(OCH3)3, Si(OCH2CH3)3 and
//   CH(OCH3)2, each joined through its Si or C, with the O between it and each alkyl (IUPAC 2013
//   recommendations, P-68.2 for silyl groups and P-63.2.2 for alkoxy groups).

import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structures, smilesLines, writeDrawing } from '../src/cli/ops';
import { molfileToSave } from '../src/io/chem-formats';
import { chiralPrefs } from '../src/chem/chiral-flag';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { labelGraph } from '../src/chem/labels';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label` (as tests/repeat-expand.test.ts draws it). */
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
  it('says why a structure is left out of a SMILES file, and that a MOL file holds one unit', async () => {
    const big = await smilesLines([{ name: 'Long', doc: butane('5000') }]);
    expect(big.data).toBe('');
    expect(big.notes.join('\n')).toMatch(/^Long: left out: .*numbered repeat group/);
    const mol = await writeDrawing({ name: 'Octane', doc: butane('3') }, 'mol');
    expect(mol.notes.join('\n')).toMatch(/1 numbered repeat group written as one unit/);
    expect((await writeDrawing({ name: 'Butane', doc: butane('n') }, 'mol')).notes.join('\n')).not.toMatch(/numbered repeat group/);
  }, 30000);
  it('leaves a count of 1 and a polymer\'s n as drawn', async () => {
    for (const label of ['1', 'n']) expect((await structures(butane(label)))[0].formula, label).toBe('C4H10');
  }, 30000);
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
    // (a carbon with two bonds marked by hand: nothing written for it)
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
