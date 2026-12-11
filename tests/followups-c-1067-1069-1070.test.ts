// Follow-up fixes for the outside-review findings on the R-Group Table, chelate brackets, axial
// chirality (#1067), descriptor signatures (#1069) and η⁵ ligands in molfiles (#1070).
//
// Sources of the chemistry:
// - Formulas from PubChem: 4-methyldiphenyl ether C13H12O (also CRC Handbook, 97th ed.);
//   (4-methylphenyl)methanamine C8H11N (CID 66035); (4-methylphenyl)methanimine C8H9N (CID 221056); 4-methylbenzonitrile C8H7N (CID 7724);
//   stannolane C4H10Sn (CID 57375639); 6H-cyclopenta[b]thiophene C7H6S (CID 12702664);
//   4H-cyclopenta[b]furan C7H6O (CID 58099153); 5H-cyclopenta[b]pyridine C8H7N (CID 575987);
//   1,4-dihydrocyclopenta[b]pyrrole C7H7N (CID 23571381);
//   1,2,3,5,5-pentamethylcyclopenta-1,3-diene C10H16 (CID 142539); ferrocene C10H10Fe (CID 10219726).
//   An η⁵ ligand is the anion of its parent, one H fewer (Elschenbroich, Organometallics, 3rd ed.,
//   Wiley-VCH 2006, ch. 15): with a Cp (C5H5) on Fe, (cyclopenta[b]thienyl)FeCp is C12H10FeS,
//   the furyl one C12H10FeO, the pyrrolyl one C12H11FeN, (cyclopenta[b]pyridinyl)FeCp C13H11FeN and Cp*FeCp C15H20Fe.
//   Azaferrocene, (η⁵-pyrrolyl)(η⁵-Cp)Fe, is C9H9FeN (same chapter).
// - Chelating ligands bond to the metal through donor atoms (N, O, P, S): Housecroft and Sharpe,
//   Inorganic Chemistry, 5th ed., ch. 7. A (CH2)n closed through Sn is a metallacycle ring.
// - Axial chirality, IUPAC 2013 P-93.5.1.1: a wedge on a tetrahedral neighbour (a sulfoxide S, an
//   amine N that inverts) says nothing about the axis; the ring atoms of thiophene, furan and
//   pyrrole are sp2 (Eliel and Wilen, Stereochemistry of Organic Compounds, 1994, ch. 14).
// - The cubic graphs are textbook pairs with the same atom count and three bonds per atom: the
//   Heawood graph (LCF [5,-5]^7) and the generalized Petersen graph G(7,2); the dodecahedron
//   G(10,2) and the Desargues graph G(10,3) (Godsil and Royle, Algebraic Graph Theory, 2001).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Attachment } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import * as rgroup from '../src/chem/rgroup';
import { bracketsAround } from '../src/objects';
import { repeatGroups, expandNumbered } from '../src/chem/polymer';
import { axialTags } from '../src/chem/axial';
import { descriptorSig, descriptorSigNow } from '../src/editor/attached';
import { kekuleDoubles } from '../src/chem/aromatic';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
const molFormula = (d: Doc) => formulaOf(toMolfile(d, d.atoms.keys()).molblock);

describe('R-Group Table follow-ups', () => {
  /** Toluene with a label para to the methyl. */
  function core(label: string): { doc: Doc; ids: number[] } {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('core', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * 14, Math.sin((i * Math.PI) / 3) * 14));
      ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
      const me = doc.addAtom(42, 0);
      const o = doc.addAtom(-28, 0, 8, { label });
      doc.addBond(ring[0].id, me.id);
      doc.addBond(ring[3].id, o.id);
      ids.push(...ring.map((a) => a.id), me.id, o.id);
    });
    return { doc, ids };
  }

  it('keeps a numbered Ar as its own group (OAr2 is Ar2, not Ar counted twice)', () => {
    const t = core('OAr2');
    expect(rgroup.rGroupsOf(t.doc, t.ids, true).map((g) => g.label)).toEqual(['Ar2']);
    expect(formulaOf(rgroup.substituted(t.doc, t.ids, { Ar2: 'Ph' }).molblock)).toBe('C13H12O');
  });

  it('brackets a one-letter group that would join into another label (CR with N is not cyano)', () => {
    const t = core('CR');
    expect(formulaOf(rgroup.substituted(t.doc, t.ids, { R: 'N' }).molblock)).toBe('C8H11N');
  });

  it('writes a one-letter group right after a bond sign bare (C=R with N is C=N, an imine)', () => {
    const t = core('C=R');
    expect(formulaOf(rgroup.substituted(t.doc, t.ids, { R: 'N' }).molblock)).toBe('C8H9N');
    const before = core('R=N');
    expect(formulaOf(rgroup.substituted(before.doc, before.ids, { R: 'C' }).molblock)).toBe('C8H9N');
  });
});

describe('chelate brackets follow-ups', () => {
  /** A bracketed X–C–C–X (count 2) bonded at both ends to one atom `metal`. */
  function bracketed(metal: [number, string | undefined], ends: number): { doc: Doc; m: number } {
    const doc = new Doc();
    const { m } = doc.edit('d', () => {
      const m = doc.addAtom(290, 96, metal[0], metal[1] ? { label: metal[1] } : {});
      const n1 = doc.addAtom(325, 86, ends), c1 = doc.addAtom(337, 86), c2 = doc.addAtom(337, 106), n2 = doc.addAtom(325, 106, ends);
      doc.addBond(n1.id, c1.id, 1);
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c2.id, n2.id, 1);
      doc.addBond(m.id, n1.id, 1);
      doc.addBond(m.id, n2.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '2' });
      return { m: m.id };
    });
    return { doc, m };
  }

  it('draws out a chelate on a metal written as a label ([Pd], PdCl2) as copies on the metal', () => {
    for (const label of ['[Pd]', 'PdCl2']) {
      const { doc, m } = bracketed([6, label], 7);
      const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
      expect(x.doc.adj.get(m)!.length).toBe(4);
      const nn = [...x.doc.bonds.values()].filter((b) => x.doc.atoms.get(b.a1)!.z === 7 && x.doc.atoms.get(b.a2)!.z === 7);
      expect(nn).toEqual([]);
    }
  });

  it('draws out a cyclometalated C,N ligand (an aryl C and an N) as copies on the metal', () => {
    // a bracketed C=C–C=N unit, its C and N ends on one Ir, as a 2-phenylpyridine drawn short
    const doc = new Doc();
    const { m } = doc.edit('d', () => {
      const m = doc.addAtom(290, 96, 77);
      const c1 = doc.addAtom(325, 86), c2 = doc.addAtom(337, 86), c3 = doc.addAtom(337, 106), n = doc.addAtom(325, 106, 7);
      doc.addBond(c1.id, c2.id, 2);
      doc.addBond(c2.id, c3.id, 1);
      doc.addBond(c3.id, n.id, 2);
      doc.addBond(m.id, c1.id, 1);
      doc.addBond(m.id, n.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '2' });
      return { m: m.id };
    });
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.doc.adj.get(m)!.length).toBe(4);
  });

  it('draws out a C,N chelate with a saturated CH2 end (Pt–CH2CH2CH2–NMe2) as copies on the metal', () => {
    const doc = new Doc();
    const { m } = doc.edit('d', () => {
      const m = doc.addAtom(290, 96, 78);
      const c1 = doc.addAtom(325, 86), c2 = doc.addAtom(337, 86), c3 = doc.addAtom(337, 106), n = doc.addAtom(325, 106, 7, { label: 'NMe2' });
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c2.id, c3.id, 1);
      doc.addBond(c3.id, n.id, 1);
      doc.addBond(m.id, c1.id, 1);
      doc.addBond(m.id, n.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '2' });
      return { m: m.id };
    });
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.doc.adj.get(m)!.length).toBe(4);
  });

  it('draws out a bracketed CH2–SiMe2 unit closed through Pt as one bigger ring (no donor end)', () => {
    const doc = new Doc();
    const { m } = doc.edit('d', () => {
      const m = doc.addAtom(290, 96, 78);
      const c1 = doc.addAtom(325, 86), si = doc.addAtom(337, 86, 14, { label: 'SiMe2' }), c3 = doc.addAtom(337, 106), si2 = doc.addAtom(325, 106, 14, { label: 'SiMe2' });
      doc.addBond(c1.id, si.id, 1);
      doc.addBond(si.id, c3.id, 1);
      doc.addBond(c3.id, si2.id, 1);
      doc.addBond(m.id, c1.id, 1);
      doc.addBond(m.id, si2.id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 76, x2: 343, y2: 116 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '2' });
      return { m: m.id };
    });
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.doc.adj.get(m)!.length).toBe(2);
  });

  it('draws out a bracketed (CH2)n closed through Sn as one bigger ring (stannolane), not two', () => {
    const { doc, m } = bracketed([50, undefined], 6);
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    // Sn and eight carbons, each in one ring: every atom with two bonds
    expect(x.ids).toHaveLength(9);
    expect(x.doc.adj.get(m)!.length).toBe(2);
    expect(x.ids.every((id) => x.doc.adj.get(id)!.length === 2)).toBe(true);
  });
});

describe('axial chirality follow-ups', () => {
  type A = [string, number, number];
  type B = [number, number, number, number?];
  function mol(atoms: A[], bonds: B[]): string {
    const f = (v: number) => v.toFixed(4).padStart(10);
    const i3 = (v: number) => String(v).padStart(3);
    return ['t', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
      ...atoms.map(([e, x, y]) => `${f(x)}${f(y)}${f(0)} ${e.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      ...bonds.map(([a, b, o, st]) => `${i3(a)}${i3(b)}${i3(o)}${i3(st ?? 0)}`), 'M  END', ''].join('\n');
  }
  /** CH2=C(X)–C(=CH2)CH3 with X = N(CH3)2 or S(=O)CH3, the CH3 on X wedged from X. */
  const onX = (x: 'N' | 'S') => mol(
    [['C', 0, 0], ['C', 1, 0], ['C', -0.5, 0.866], [x, -0.5, -0.866], ['C', 1.5, 0.866], ['C', 1.5, -0.866], ['C', -1.5, -0.866], [x === 'N' ? 'C' : 'O', 0, -1.732]],
    [[1, 2, 1], [1, 3, 2], [1, 4, 1], [2, 5, 2], [2, 6, 1], [4, 7, 1, 1], [4, 8, x === 'N' ? 1 : 2]]);

  it('gives no Ra/Sa for a wedge on a dimethylamino N or a sulfoxide S beside the axis', () => {
    expect(axialTags(onX('N')).bonds.map(String)).toEqual([]);
    expect(axialTags(onX('S')).bonds.map(String)).toEqual([]);
  });

  it('reads a wedge from a thiophene S beside the axis', () => {
    // thiophene S1 C2 C3 C4 C5 (C2=C3, C4=C5), C2 bonded to C(=CH2)CH3, the S1–C5 bond wedged from S
    const m = mol(
      [['C', 0, 0], ['S', -0.5, 0.866], ['C', -0.5, -0.866], ['C', -1.5, -0.7], ['C', -1.5, 0.7], ['C', 1, 0], ['C', 1.5, 0.866], ['C', 1.5, -0.866]],
      [[1, 2, 1], [1, 3, 2], [3, 4, 1], [4, 5, 2], [2, 5, 1, 1], [1, 6, 1], [6, 7, 2], [6, 8, 1]]);
    expect(axialTags(m).bonds).toHaveLength(1);
    // the same thiophene written with aromatic bonds (bond type 4)
    const aromatic = mol(
      [['C', 0, 0], ['S', -0.5, 0.866], ['C', -0.5, -0.866], ['C', -1.5, -0.7], ['C', -1.5, 0.7], ['C', 1, 0], ['C', 1.5, 0.866], ['C', 1.5, -0.866]],
      [[1, 2, 4], [1, 3, 4], [3, 4, 4], [4, 5, 4], [2, 5, 4, 1], [1, 6, 1], [6, 7, 2], [6, 8, 1]]);
    expect(axialTags(aromatic).bonds).toHaveLength(1);
  });

  it('gives no Ra/Sa for a wedge on an open-chain ether O beside the axis (the O–C bond turns freely)', () => {
    // CH2=C(O–CH=CH2)–C(=CH2)CH3, the O–vinyl bond wedged from O
    const m = mol(
      [['C', 0, 0], ['C', 1, 0], ['C', -0.5, 0.866], ['O', -0.5, -0.866], ['C', 1.5, 0.866], ['C', 1.5, -0.866], ['C', -1.5, -0.866], ['C', -2, -1.732]],
      [[1, 2, 1], [1, 3, 2], [1, 4, 1], [2, 5, 2], [2, 6, 1], [4, 7, 1, 1], [7, 8, 2]]);
    expect(axialTags(m).bonds.map(String)).toEqual([]);
  });
});

describe('descriptor signature follow-ups', () => {
  function graph(n: number, bonds: [number, number, number?][]): { doc: Doc; atoms: Set<number> } {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('g', () => {
      for (let i = 0; i < n; i++) ids.push(doc.addAtom(i * 20, (i % 3) * 15).id);
      for (const [a, b, o] of bonds) doc.addBond(ids[a], ids[b], o ?? 1);
    });
    return { doc, atoms: new Set(ids) };
  }
  const sig = (g: { doc: Doc; atoms: Set<number> }) => descriptorSig(g.doc, g.atoms);
  const ring = (start: number, size: number): [number, number][] => Array.from({ length: size }, (_, i) => [start + i, start + ((i + 1) % size)]);
  /** Generalized Petersen graph G(n, k): outer cycle 0..n-1, spokes to n..2n-1, inner steps of k. */
  const petersen = (n: number, k: number) => graph(2 * n, Array.from({ length: n }, (_, i) => [[i, (i + 1) % n], [i, n + i], [n + i, n + ((i + k) % n)]] as [number, number][]).flat());

  it('tell apart cubic cages that look alike to distance sums and short walks', () => {
    const heawood = graph(14, [...Array.from({ length: 14 }, (_, i) => [i, (i + 1) % 14] as [number, number]), ...Array.from({ length: 7 }, (_, i) => [2 * i, (2 * i + 5) % 14] as [number, number])]);
    expect(sig(heawood)).not.toBe(sig(petersen(7, 2)));
    expect(sig(petersen(10, 2))).not.toBe(sig(petersen(10, 3)));
  });

  it('tell apart a double bond moved along a long chain, far from both ends', () => {
    const chain = (at: number) => graph(121, Array.from({ length: 120 }, (_, i) => [i, i + 1, i === at ? 2 : 1] as [number, number, number]));
    expect(sig(chain(50))).not.toBe(sig(chain(55)));
  });

  it('take a signature saved with the first distance part as current while the structure is as it was', () => {
    const g = graph(6, ring(0, 6));
    const first = descriptorSig(g.doc, g.atoms, undefined, undefined, false, false, false, 'v1');
    expect(first).not.toBe(sig(g));
    const a = { sig: first, role: 'descriptor', show: ['formula'] } as unknown as Attachment;
    expect(descriptorSigNow(g.doc, a, g.atoms).current).toBe(true);
    expect(a.sig).toBe(sig(g));
  });

  it('work out a very large structure in time that grows about with its size, not its square', () => {
    const chain = (n: number) => graph(n, Array.from({ length: n - 1 }, (_, i) => [i, i + 1] as [number, number]));
    const time = (n: number) => { const g = chain(n); const t0 = performance.now(); sig(g); return performance.now() - t0; };
    time(3000);
    const small = Math.min(time(3000), time(3000)), large = time(30000);
    // ten times the atoms: about ten times the time when linear, a hundred when quadratic
    expect(large / small).toBeLessThan(40);
  }, 120000);
});

describe('η⁵ ligands in molfiles follow-ups', () => {
  /** An η⁵ five-ring on Fe with a Cp, fused at its 2nd and 3rd atoms to a ring of `fused` extra atoms (element numbers). */
  function fusedOnFe(fused: number[]): Doc {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('a', () => {
      const fe = doc.addAtom(0, 0, 26).id;
      const five: number[] = [];
      for (let i = 0; i < 5; i++) { const t = (-90 + i * 72) * Math.PI / 180; five.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 - 30).id); }
      const other = [five[1], ...fused.map((z, i) => doc.addAtom(L * (1.6 + 0.4 * i), -30 - L * (i < fused.length / 2 ? 0.5 : -0.5), z).id), five[2]];
      for (let i = 0; i < 5; i++) doc.addBond(five[i], five[(i + 1) % 5], 1.5, 'solid', { circle: true });
      for (let i = 0; i < other.length - 1; i++) doc.addBond(other[i], other[i + 1], 1.5, 'solid', { circle: true });
      bondHapto(doc, fe, five);
      cpOn(doc, fe, 30);
    });
    return doc;
  }
  function cpOn(doc: Doc, metal: number, dy: number, first?: { z: number; label?: string; charge?: number }): number[] {
    const L = doc.style.bondLength;
    const ring: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (-90 + i * 72) * Math.PI / 180;
      ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy, i === 0 && first ? first.z : 6, i === 0 && first ? { ...(first.label ? { label: first.label } : {}), ...(first.charge ? { charge: first.charge } : {}) } : {}).id);
    }
    for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
    bondHapto(doc, metal, ring);
    return ring;
  }

  it('keep the double bond of a thiophene or furan fused to an η⁵ ring', () => {
    expect(molFormula(fusedOnFe([16, 6, 6]))).toBe('C12H10FeS');
    expect(molFormula(fusedOnFe([8, 6, 6]))).toBe('C12H10FeO');
  });

  it('keep a pyrrole fused to an η⁵ ring readable, its N written NH', () => {
    // cyclopenta[b]pyrrolyl: 1,4-dihydrocyclopenta[b]pyrrole C7H7N (PubChem CID 23571381), less one H
    expect(molFormula(fusedOnFe([7, 6, 6]))).toBe('C12H11FeN');
  });

  it('write an aza-indenyl (a pyridine N in the six-ring) with no five-bonded carbon', () => {
    expect(molFormula(fusedOnFe([7, 6, 6, 6]))).toBe('C13H11FeN');
  });

  it('read a ring N labelled just "N" as the pyrrolyl anion of azaferrocene', () => {
    const doc = new Doc();
    doc.edit('a', () => { const fe = doc.addAtom(0, 0, 26).id; cpOn(doc, fe, -30, { z: 7, label: 'N' }); cpOn(doc, fe, 30); });
    expect(molFormula(doc)).toBe('C9H9FeN');
  });

  it('leave a pyrrolide drawn with N⁻ as drawn, with no second charge on a carbon', () => {
    const doc = new Doc();
    doc.edit('a', () => { const fe = doc.addAtom(0, 0, 26).id; cpOn(doc, fe, -30, { z: 7, charge: -1 }); });
    const molblock = toMolfile(doc, doc.atoms.keys()).molblock;
    const m = RDKit.get_mol(molblock);
    try {
      const atoms = JSON.parse(m.get_json()).molecules[0].atoms as { z?: number; chg?: number }[];
      // only the N carries a charge
      expect(atoms.filter((a) => a.chg).map((a) => [a.z ?? 6, a.chg])).toEqual([[7, -1]]);
    } finally { m.delete(); }
  });

  it('give Cp* the anion even when its methyls are joined by 1½ bonds, as some files have', () => {
    const doc = new Doc();
    doc.edit('a', () => {
      const fe = doc.addAtom(0, 0, 26).id;
      const ring = cpOn(doc, fe, -30);
      ring.forEach((c, i) => doc.addBond(c, doc.addAtom(i * 20, -80).id, 1.5));
      cpOn(doc, fe, 30);
    });
    expect(molFormula(doc)).toBe('C15H20Fe');
  });

  it('find a Kekulé structure for a very large ring system without running out of stack', () => {
    // a ladder of 6,000 fused four-rings is 12,002 carbons with a Kekulé structure (each rung double)
    const doc = new Doc();
    const todo = new Set<number>();
    doc.edit('a', () => {
      const n = 6001;
      const top = Array.from({ length: n }, (_, i) => doc.addAtom(i * 10, 0).id), bottom = Array.from({ length: n }, (_, i) => doc.addAtom(i * 10, 10).id);
      for (let i = 0; i < n; i++) {
        todo.add(doc.addBond(top[i], bottom[i], 1.5).id);
        if (i) { todo.add(doc.addBond(top[i - 1], top[i], 1.5).id); todo.add(doc.addBond(bottom[i - 1], bottom[i], 1.5).id); }
      }
    });
    expect(() => kekuleDoubles(doc, todo, true)).not.toThrow();
    expect(kekuleDoubles(doc, todo, true)?.size).toBe(6001);
  }, 60000);
});
