import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as aromatic from '../src/chem/aromatic';
import * as labels from '../src/chem/labels';
import * as molfile from '../src/chem/molfile';
import { rNumberDigits } from '../src/chem/r-numbers';
import { moleculeSignature } from '../src/chem/template-choices';
import type { Template } from '../src/chem/templates';

// A ring of n carbons drawn as a circled aromatic ring, at (cx, 0).
function circledRing(doc: Doc, n: number, cx: number): number[] {
  const ids: number[] = [];
  doc.edit('ring', () => {
    for (let i = 0; i < n; i++) ids.push(doc.addAtom(cx + 14 * Math.cos((2 * Math.PI * i) / n), 14 * Math.sin((2 * Math.PI * i) / n), 6).id);
    for (let i = 0; i < n; i++) doc.addBond(ids[i], ids[(i + 1) % n], 1.5, 'solid', { circle: true });
  });
  return ids;
}

describe('Aromatic Circles back to double bonds, one ring system at a time', () => {
  // Benzene has a Kekulé structure (two, alternating C=C); five neutral carbons in a ring have
  // none, since each C=C pairs two of them (Clayden, Organic Chemistry, 2nd ed., ch. 7).
  it('gives the benzene ring double bonds when another selected ring has no pattern', () => {
    const doc = new Doc();
    const six = circledRing(doc, 6, 0);
    const five = circledRing(doc, 5, 100);
    const failed = { rings: 0 };
    let n = 0;
    doc.edit('kekulize', () => { n = aromatic.kekulize(doc, [], failed); });
    expect(n).toBe(1);
    expect(failed.rings).toBe(1);
    const order = (ids: number[]) => ids.map((id, i) => [...doc.bonds.values()].find((b) => (b.a1 === id && b.a2 === ids[(i + 1) % ids.length]) || (b.a2 === id && b.a1 === ids[(i + 1) % ids.length]))!.order);
    expect(order(six).filter((o) => o === 2).length).toBe(3);
    expect(order(five).every((o) => o === 1.5)).toBe(true);
  });

  it('writes the benzene ring of a label graph with double bonds when another ring system has none', () => {
    const c = (): labels.MiniAtom => ({ z: 6, charge: 0, aromatic: true, dummy: false });
    const atoms = Array.from({ length: 11 }, c);
    const bonds: labels.MiniBond[] = [];
    for (let i = 0; i < 6; i++) bonds.push({ a: i, b: (i + 1) % 6, order: 1.5 });
    for (let i = 0; i < 5; i++) bonds.push({ a: 6 + i, b: 6 + ((i + 1) % 5), order: 1.5 });
    const out = labels.kekulize({ atoms, bonds });
    expect(out.slice(0, 6).filter((b) => b.order === 2).length).toBe(3);
    expect(out.slice(6).every((b) => b.order === 1.5)).toBe(true);
  });
});

describe('R numbers after a group written before the atom', () => {
  // A neutral N has three bonds (an amine), so in ArNHR2 the N already carries Ar and H and has
  // room for one R: the 2 numbers it, R², rather than counting two R groups.
  it('reads ArNHR2, PhNHR2 and HetNHR2 as R² and keeps ArPR2, ArSiR3 and PhBR2 counts', () => {
    expect(rNumberDigits('ArNHR2')).toEqual([5]);
    expect(rNumberDigits('PhNHR2')).toEqual([5]);
    expect(rNumberDigits('HetNHR2')).toEqual([6]);
    expect(rNumberDigits('NHR2')).toEqual([]);
    expect(rNumberDigits('ArPR2')).toEqual([]);
    // (silicon and boron have their full room besides the aryl: an aryl silane or borane counts its R groups)
    expect(rNumberDigits('ArSiR3')).toEqual([]);
    expect(rNumberDigits('PhBR2')).toEqual([]);
    expect(rNumberDigits('ArCHR2')).toEqual([]);
    expect(rNumberDigits('PrNHR2')).toEqual([5]);
    expect(rNumberDigits('iPrNHR2')).toEqual([6]);
  });
});

describe('template choices tell rings of different sizes apart', () => {
  // Decalin (decahydronaphthalene, two fused six-membered rings) and bicyclopentyl (two five-membered
  // rings joined by a bond) are different C10H18 compounds (Clayden, Organic Chemistry, 2nd ed., ch. 16); every atom has the same neighbour counts in both.
  const tpl = (bonds: [number, number][]): Template => ({ id: 'own-t', name: 't', group: 'own', attach: 0,
    atoms: Array.from({ length: 10 }, (_, i) => [i * 10, (i % 2) * 10, 'C'] as [number, number, string]), bonds: bonds.map(([a, b]) => [a, b, 1] as [number, number, number]) });
  const decalin = tpl([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [5, 6], [6, 7], [7, 8], [8, 9], [9, 0]]);
  const bicyclopentyl = tpl([[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 5]]);
  it('gives decalin and bicyclopentyl different molecule signatures', () => {
    const doc = new Doc();
    const choice = { pl: { origin: { x: 0, y: 0 }, scale: 14.4, angle: 0, mirror: false }, existing: new Map<number, number>() };
    expect(moleculeSignature(doc, decalin, choice)).not.toBe(moleculeSignature(doc, bicyclopentyl, choice));
  });
});

describe('Expand Label in place keeps the hydrogens the engine states on Al', () => {
  // The molfile valence field (atom line columns 49-51, "vvv") gives an atom's valence with its
  // hydrogens (BIOVIA, CTfile Formats); aluminum has no implicit-hydrogen rule there.
  const atomLine = (x: number, sym: string, vvv: number) => `${x.toFixed(4).padStart(10)}${'0.0000'.padStart(10)}${'0.0000'.padStart(10)} ${sym.padEnd(3)} 0  0  0  0  0${String(vvv).padStart(3)}  0  0  0  0  0  0`;
  const molblock = ['', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', atomLine(0, 'Al', 2), atomLine(1.5, 'C', 0), '  1  2  1  0', 'M  END'].join('\n');
  it('draws the H of an [AlH]C group bridging two atoms', async () => {
    const { expandInPlace } = await import('../src/chem/expand');
    const doc = new Doc();
    let al = 0;
    doc.edit('d', () => {
      const a = doc.addAtom(0, 0, 13, { label: 'AlHMe', group: '[AlH]C' });
      const l = doc.addAtom(-14, 8, 6), r = doc.addAtom(14, 8, 6);
      doc.addBond(l.id, a.id); doc.addBond(a.id, r.id);
      al = a.id;
    });
    doc.edit('e', () => { expandInPlace(doc, al, molblock); });
    expect(doc.neighbors(al).filter((n) => n.z === 1).length).toBe(1);
  });
});

describe('text boxes written to a molfile mark only a chain C=C "cis or trans"', () => {
  // 2-Methylbut-2-ene, Me2C=CHCH3, has no E/Z isomers (two methyls on one end), and benzene's
  // ring bonds have none (IUPAC Gold Book, "cis, trans"). But-2-ene has both (Clayden, Organic Chemistry, 2nd ed., ch. 17).
  const c = (hCount: number): labels.MiniAtom => ({ z: 6, charge: 0, aromatic: false, dummy: false, hCount });
  const stereoOf = (graph: labels.MiniGraph) => {
    const doc = new Doc();
    const mb = molfile.toMolfile(doc, [], '', { species: [{ graph, x: 0, y: 0 }] }).molblock;
    return mb.split('\n').filter((l) => /^ {0,2}\d+ {0,2}\d+ {2}2 /.test(l)).map((l) => Number(l.slice(9, 12)));
  };
  it('writes no "either" for 2-methylbut-2-ene or benzene, and keeps it for but-2-ene', () => {
    expect(stereoOf({ atoms: [c(0), c(3), c(3), c(1), c(3)], bonds: [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }, { a: 0, b: 3, order: 2 }, { a: 3, b: 4, order: 1 }] })).toEqual([0]);
    expect(stereoOf({ atoms: Array.from({ length: 6 }, () => c(1)), bonds: Array.from({ length: 6 }, (_, i) => ({ a: i, b: (i + 1) % 6, order: i % 2 ? 1 : 2 })) })).toEqual([0, 0, 0]);
    expect(stereoOf({ atoms: [c(3), c(1), c(1), c(3)], bonds: [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 2 }, { a: 2, b: 3, order: 1 }] })).toEqual([3]);
  });
});

describe('a label inside a group joins at the character its bond meets', () => {
  // F–CH2CH2–Cl drawn with the middle as one label, the Cl bond meeting its second C (ChemDraw's
  // BeginAttach, a character index): 1-chloro-2-fluoroethane, FCH2CH2Cl, not 1-chloro-1-fluoroethane
  // (IUPAC substitutive names, Nomenclature of Organic Chemistry 2013, P-61.3).
  it('puts F and Cl on different carbons of CH2CH2', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const doc = new Doc();
    const ids = new Set<number>();
    let f = 0;
    doc.edit('d', () => {
      const fa = doc.addAtom(0, 0, 9), lab = doc.addAtom(14, 0, 6, { label: 'CH2CH2' }), cl = doc.addAtom(40, 0, 17);
      doc.addBond(fa.id, lab.id);
      doc.addBond(lab.id, cl.id, 1, 'solid', { beginAttach: 3 });
      for (const a of [fa, lab, cl]) ids.add(a.id);
      f = fa.id;
    });
    const g = groupGraph(doc, ids, f)!;
    const zOf = (i: number) => g.atoms[i].z;
    const carbonsOf = (z: number) => g.bonds.filter((b) => zOf(b.a) === z || zOf(b.b) === z).map((b) => (zOf(b.a) === z ? b.b : b.a));
    expect(carbonsOf(9)).toHaveLength(1);
    expect(carbonsOf(17)).toHaveLength(1);
    expect(carbonsOf(9)[0]).not.toBe(carbonsOf(17)[0]);
  });
});

describe('Expand Label leaves a two-bond label whose bonds meet different atoms', () => {
  // As above, the Cl bond meets the second C of CH2CH2 (a group CC kept from the file): drawing
  // both bonds on the first carbon would make 1-chloro-1-fluoroethane instead.
  it('offers no in-place expansion that would put both bonds on its first carbon', async () => {
    const { inPlaceSmiles } = await import('../src/chem/expand');
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const fa = doc.addAtom(0, 0, 9), l = doc.addAtom(14, 0, 6, { label: 'CH2CH2', group: 'CC' }), cl = doc.addAtom(40, 0, 17);
      doc.addBond(fa.id, l.id);
      doc.addBond(l.id, cl.id, 1, 'solid', { beginAttach: 3 });
      lab = l.id;
    });
    expect(inPlaceSmiles(doc, doc.atoms.get(lab)!)).toBeNull();
  });
});

describe('a group that starts at a label joins the rest at that label\'s first atom only', () => {
  // The bond to the rest meets the second C of CH2CH2 and Cl the first: written from the first C,
  // the group would put the join and Cl on one carbon (1-chloroethyl, not 2-chloroethyl; IUPAC 2013, P-61.3).
  it('writes CH2CH2 between the two from the carbon joined to the rest', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const doc = new Doc();
    const ids = new Set<number>();
    let lab = 0;
    doc.edit('d', () => {
      const rest = doc.addAtom(-14, 0, 6), l = doc.addAtom(14, 0, 6, { label: 'CH2CH2' }), cl = doc.addAtom(40, 0, 17);
      doc.addBond(rest.id, l.id, 1, 'solid', { endAttach: 3 });
      doc.addBond(l.id, cl.id);
      ids.add(l.id); ids.add(cl.id);
      lab = l.id;
    });
    const g = groupGraph(doc, ids, lab)!;
    expect(g.atoms.map((a) => [a.z, a.hCount ?? 0])).toEqual([[6, 2], [6, 2], [17, 0]]);
    expect(g.bonds.map((b) => [b.a, b.b].sort((x, y) => x - y).join()).sort()).toEqual(['0,1', '1,2']);
  });

  // The rest at the CH2 of CHCH2, whose CH has two Cl: 2,2-dichloroethyl, not 1,1-dichloroethyl.
  it('refuses the group rather than joining it at the wrong carbon', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const doc = new Doc();
    const ids = new Set<number>();
    let lab = 0;
    doc.edit('d', () => {
      const rest = doc.addAtom(-14, 0, 6), l = doc.addAtom(14, 0, 6, { label: 'CHCH2' });
      doc.addBond(rest.id, l.id, 1, 'solid', { endAttach: 2 });
      for (const y of [-14, 14]) { const cl = doc.addAtom(40, y, 17); doc.addBond(l.id, cl.id); ids.add(cl.id); }
      ids.add(l.id);
      lab = l.id;
    });
    expect(groupGraph(doc, ids, lab)).toBeNull();
  });
});

describe('Contract Label joins a bond inside a group\'s label where the saved file does', () => {
  // CH2CH2 kept with the group C[CH3]: the group is not the label as written (its second carbon is a
  // CH3, saturated), so the molfile writer keeps the Cl bond on the first carbon; joined to the CH3
  // it would be a carbon with five bonds (carbon is tetravalent: Clayden, Organic Chemistry, 2nd ed., ch. 4).
  it('gives no carbon more than four bonds and hydrogens', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const doc = new Doc();
    const ids = new Set<number>();
    let f = 0;
    doc.edit('d', () => {
      const fa = doc.addAtom(0, 0, 9), lab = doc.addAtom(14, 0, 6, { label: 'CH2CH2', group: 'C[CH3]' }), cl = doc.addAtom(40, 0, 17);
      doc.addBond(fa.id, lab.id);
      doc.addBond(lab.id, cl.id, 1, 'solid', { beginAttach: 3 });
      for (const a of [fa, lab, cl]) ids.add(a.id);
      f = fa.id;
    });
    const g = groupGraph(doc, ids, f)!;
    expect(g).not.toBeNull();
    const load = g.atoms.map((a) => a.hCount ?? 0);
    for (const b of g.bonds) { load[b.a] += b.order; load[b.b] += b.order; }
    g.atoms.forEach((a, i) => { if (a.z === 6) expect(load[i]).toBeLessThanOrEqual(4); });
  });
});

describe('a group that starts at a label refuses a dative join on a later atom of it', () => {
  // ClCH2NH2 on Pt through the N of its label (an amine is a σ-donor through N: Miessler, Inorganic
  // Chemistry, 5th ed., ch. 9): written from the label's first atom, the donor would become the carbon.
  it('refuses the group rather than moving the dative bond to the carbon', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const doc = new Doc();
    const ids = new Set<number>();
    let lab = 0;
    doc.edit('d', () => {
      const cl = doc.addAtom(-14, 0, 17), l = doc.addAtom(14, 0, 6, { label: 'CH2NH2' }), pt = doc.addAtom(40, 0, 78);
      doc.addBond(cl.id, l.id);
      doc.addBond(l.id, pt.id, 1, 'dative', { beginAttach: 3 });
      ids.add(l.id); ids.add(cl.id);
      lab = l.id;
    });
    expect(groupGraph(doc, ids, lab)).toBeNull();
  });
});

describe('Expand Label in place for a two-bond label whose kept group is not its text', () => {
  // CH2CH2 kept with a group that is not the label read as written (C(C)C, as a file may hold): the
  // saved file has both bonds on the group's first carbon, so the expansion may put them there too
  it('still offers the in-place expansion', async () => {
    const { inPlaceSmiles } = await import('../src/chem/expand');
    const doc = new Doc();
    let lab = 0;
    doc.edit('d', () => {
      const fa = doc.addAtom(0, 0, 9), l = doc.addAtom(14, 0, 6, { label: 'CH2CH2', group: 'C(C)C' }), cl = doc.addAtom(40, 0, 17);
      doc.addBond(fa.id, l.id);
      doc.addBond(l.id, cl.id, 1, 'solid', { beginAttach: 3 });
      lab = l.id;
    });
    expect(inPlaceSmiles(doc, doc.atoms.get(lab)!)).not.toBeNull();
  });
});
