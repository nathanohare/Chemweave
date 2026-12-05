// Three leftovers from the second-pass outside reviews (chemweavecoordinators #685, #682, #681):
// the command line's structure facts and SMILES with a numbered repeat group drawn out, an H-Dot
// or H-Dash at a ring fusion written to the molfile as the hydrogen's wedge or hash, and a label
// read backwards ((MeO)3Si) joined to its bracketed groups through the atom written next to it.
//
// Sources of the molecules:
// - n-octane: PubChem CID 356, molecular formula C8H18, SMILES CCCCCCCC; n-butane: PubChem CID
//   7843, C4H10.
// - trans- and cis-decalin: written as tests/stereo-cleanup-ring.test.ts writes them (PubChem keeps
//   no record of either apart from decalin, CID 7044): the hydrogens on C4a and C8a on opposite
//   faces (trans) or the same face (cis), IUPAC 2013 recommendations, P-93.5.1.1.
// - the trimethoxysilyl, triethoxysilyl and dimethoxymethyl groups: Si(OCH3)3, Si(OCH2CH3)3 and
//   CH(OCH3)2, each joined through its Si or C, with the O between it and each alkyl (IUPAC 2013
//   recommendations, P-68.2 for silyl groups and P-63.2.2 for alkoxy groups).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structures } from '../src/cli/ops';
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
  it('gives no formula or SMILES for a numbered group too big to draw out, rather than one unit\'s', async () => {
    const [s] = await structures(butane('5000'));
    expect(s.smiles).toBeNull();
    expect(s.formula).toBe('');
    expect(s.error).toMatch(/numbered repeat group/);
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
    const want = smilesOf(build([0, 1, 2], 'wedge'));
    for (const order of [[0, 1, 2], [1, 0, 2], [1, 2, 0], [2, 1, 0]]) expect(smilesOf(build(order, 'dot')), order.join('')).toBe(canonical(want));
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
    expect(shape('(MeO)3Si')).toEqual(shape('Si(OMe)3'));
    expect(shape('(CH3O)3Si')).toEqual(shape('Si(OMe)3'));
    // (and as a whole label with no bond, (MeO)3SiH, read from its Si)
    const g = labelGraph('(MeO)3SiH', 0)!;
    expect(g.bonds.filter((b) => [g.atoms[b.a].z, g.atoms[b.b].z].sort().join('-') === '14-6').length).toBe(0);
  });
  it('does the same for (EtO)3Si, (MeO)2CH and (MeOCH2)2N', () => {
    expect(shape('(EtO)3Si')).toEqual(shape('Si(OEt)3'));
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
    expect(shape('(i-Pr)2N')).toEqual(shape('N(i-Pr)2'));
  });
});
