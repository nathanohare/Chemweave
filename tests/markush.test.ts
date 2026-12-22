// Expand Generic Structure: finding the variable parts, every combination, and each structure drawn.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { addChiralFlag, structureFlag } from '../src/chem/chiral-flag';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { genericSites, combinations, buildVariant, copyVariant, drawCopies, ownBondLength, splitChoices, gridPlaces, notElements, validPick } from '../src/chem/markush';
import { POINTS, type Measure } from '../src/editor/arrange';
import { structureBox } from '../src/editor/attached';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const L = 14;
/** A benzene ring centred on the origin, atom 0 on the right, going round anticlockwise. */
function ring(doc: Doc): number[] {
  const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L));
  r.forEach((a, i) => doc.addBond(a.id, r[(i + 1) % 6].id, i % 2 ? 1 : 2));
  return r.map((a) => a.id);
}

function mol(doc: Doc): { formula: string; smiles: string } {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return { formula: formulaFromJson(m.get_json()).formula, smiles: m.get_smiles() }; } finally { m.delete(); }
}

describe('Expand Generic Structure', () => {
  it('reads choices typed with commas', () => {
    expect(splitChoices(' Me, Et ,, Ph ')).toEqual(['Me', 'Et', 'Ph']);
  });

  it('makes every combination, first site slowest, and stops past the cap', () => {
    expect(combinations([['a', 'b'], [1, 2]])).toEqual([['a', 1], ['a', 2], ['b', 1], ['b', 2]]);
    expect(combinations([['a'], []])).toEqual([]);
    expect(combinations([['a', 'b', 'c'], ['x', 'y', 'z']], 4)).toHaveLength(5);
  });

  it('finds R groups, element lists and variable attachments', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const x = doc.addAtom(2 * L, 0, 0, { label: '[Cl,Br,I]' });
      doc.addBond(r[0], x.id);
      const r1 = doc.addAtom(-2 * L, 0, 0, { label: 'R1' });
      doc.addBond(r[3], r1.id);
      const p = doc.addAtom(0, L * 0.6, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      const me = doc.addAtom(0, L * 2, 0, { label: 'Me' });
      doc.addBond(p.id, me.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites.map((s) => s.kind)).toEqual(['rgroup', 'list', 'position']);
    const list = sites[1];
    expect(list.kind === 'list' && list.elements).toEqual(['Cl', 'Br', 'I']);
    const pos = sites[2];
    expect(pos.kind === 'position' && pos.ring).toHaveLength(2);
  });

  it('draws each element of a list as that element', () => {
    // chlorobenzene C6H5Cl (PubChem CID 7964), bromobenzene C6H5Br (CID 7961), iodobenzene C6H5I (CID 11575)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const x = doc.addAtom(2 * L, 0, 0, { label: '[Cl,Br,I]' });
      doc.addBond(r[0], x.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const got = combinations([(sites[0] as { elements: string[] }).elements]).map((p) => mol(buildVariant(doc, doc.atoms.keys(), sites, p)).formula);
    expect(got).toEqual(['C6H5Cl', 'C6H5Br', 'C6H5I']);
  });

  it('puts R groups in place, H leaving an implicit hydrogen', () => {
    // anisole C7H8O (PubChem CID 7519); 4-chloroanisole C7H7ClO (CID 12167); 4-methylanisole C8H10O (CID 7731)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const o = doc.addAtom(2 * L, 0, 0, { label: 'OMe' });
      doc.addBond(r[0], o.id);
      const r1 = doc.addAtom(-2 * L, 0, 0, { label: 'R1' });
      doc.addBond(r[3], r1.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const f = (v: string) => mol(buildVariant(doc, doc.atoms.keys(), sites, [v])).formula;
    expect(f('H')).toBe('C7H8O');
    expect(f('Cl')).toBe('C7H7ClO');
    expect(f('Me')).toBe('C8H10O');
    // an empty choice leaves the R label as drawn
    expect(buildVariant(doc, doc.atoms.keys(), sites, ['']).atoms.size).toBe(doc.atoms.size);
  });

  it('bonds a variable attachment to each ring position, pointing out of the ring', () => {
    // 2-, 3- and 4-methylanisole: three different structures, each C8H10O (PubChem CIDs 33637, 7530, 7731)
    const doc = new Doc();
    let r: number[] = [];
    let me = 0;
    doc.edit('d', () => {
      r = ring(doc);
      const o = doc.addAtom(2 * L, 0, 0, { label: 'OMe' });
      doc.addBond(r[0], o.id);
      const p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2], r[3]], variable: true, ringOf: r });
      me = doc.addAtom(-L, -L, 0, { label: 'Me' }).id;
      doc.addBond(p.id, me);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const pos = sites[0];
    expect(pos.kind).toBe('position');
    const variants = combinations([(pos as { ring: number[] }).ring]).map((p) => buildVariant(doc, doc.atoms.keys(), sites, p));
    const mols = variants.map(mol);
    expect(mols.map((m) => m.formula)).toEqual(['C8H10O', 'C8H10O', 'C8H10O']);
    expect(new Set(mols.map((m) => m.smiles)).size).toBe(3);
    variants.forEach((v, i) => {
      const at = r[i + 1];
      expect([...v.atoms.values()].some((a) => a.multi)).toBe(false);
      expect([...v.bonds.values()].some((b) => (b.a1 === at && b.a2 === me) || (b.a2 === at && b.a1 === me))).toBe(true);
      // the group sits one bond length out from its ring atom, away from the ring's middle
      const a = v.atoms.get(at)!, m = v.atoms.get(me)!;
      expect(Math.hypot(m.x - a.x, m.y - a.y)).toBeCloseTo(L, 3); // (the structure was drawn with bonds of L)
      expect(Math.hypot(m.x, m.y)).toBeGreaterThan(Math.hypot(a.x, a.y));
    });
  });

  it('copies a variant into a drawing with new ids, moved', () => {
    const doc = new Doc();
    doc.edit('d', () => { const r = ring(doc); const x = doc.addAtom(2 * L, 0, 0, { label: 'R' }); doc.addBond(r[0], x.id); });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, ['Br']);
    const before = doc.atoms.size;
    let made: number[] = [];
    doc.edit('copy', () => { made = copyVariant(doc, v, 100, 0); });
    expect(made).toHaveLength(7);
    expect(doc.atoms.size).toBe(before + 7);
    expect(Math.min(...made.map((id) => doc.atoms.get(id)!.x))).toBeGreaterThan(80);
    expect(doc.bonds.size).toBe(14);
  });

  it('lays copies out in a near-square grid', () => {
    const g = gridPlaces(5, 10, 20, 5);
    expect(g).toEqual([{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 25 }, { x: 15, y: 25 }]);
  });
});

describe('Expand Generic Structure: review cases', () => {
  const sub = (label: string) => {
    const doc = new Doc();
    doc.edit('d', () => { const r = ring(doc); const x = doc.addAtom(2 * L, 0, 0, { label }); doc.addBond(r[0], x.id); });
    return doc;
  };

  it('reads a choice as a label, so Ac is acetyl and not actinium', () => {
    // acetophenone C8H8O (PubChem CID 7410)
    const doc = sub('R');
    const sites = genericSites(doc, doc.atoms.keys());
    expect(mol(buildVariant(doc, doc.atoms.keys(), sites, ['Ac'])).formula).toBe('C8H8O');
  });

  it('keeps deuterium and tritium in an element list', () => {
    const doc = sub('[H,D,T]');
    const sites = genericSites(doc, doc.atoms.keys());
    const iso = (v: string) => [...buildVariant(doc, doc.atoms.keys(), sites, [v]).atoms.values()].find((a) => a.z === 1)!.isotope;
    expect([iso('H'), iso('D'), iso('T')]).toEqual([0, 2, 3]);
    expect(notElements(['Cl', 'D', 'Me'])).toEqual(['Me']);
  });

  it('does not take one element in brackets ([Pd]) for a list', () => {
    expect(genericSites(sub('[Pd]'), sub('[Pd]').atoms.keys())).toEqual([]);
  });

  it('keeps an explicit hydrogen on a metal when expanding R = H', () => {
    // IUPAC Periodic Table: palladium is element 46, hydrogen is element 1.
    // IUPAC Red Book, IR-9.2.2: hydrido is a ligand of a coordination entity.
    const doc = new Doc();
    const [pd, r] = doc.edit('Draw', () => {
      const metal = doc.addAtom(0, 0, 46);
      const group = doc.addAtom(L, 0, 0, { label: 'R1' });
      doc.addBond(metal.id, group.id);
      return [metal.id, group.id];
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const variant = buildVariant(doc, doc.atoms.keys(), sites, ['H']);
    expect(variant.atoms.get(r)).toMatchObject({ z: 1, label: null });
    expect(variant.bondBetween(pd, r)).toBeDefined();
    expect(doc.atoms.get(r)?.label).toBe('R1');
  });

  it('keeps R = H on a donor atom bonded to a metal, so the ligand keeps its hydrogen', () => {
    // dimethylphosphane, (CH3)2PH, C2H7P (PubChem CID 69607) and dimethylamine, (CH3)2NH, C2H7N
    // (PubChem CID 674), each bound to palladium (element 46) as a neutral L donor: Pd + ligand,
    // not the phosphido or amido Pd–PMe2 or Pd–NMe2 that has lost the H
    for (const [z, formula] of [[15, 'C2H7PPd'], [7, 'C2H7NPd']] as const) {
      const doc = new Doc();
      const [donor, r] = doc.edit('Draw', () => {
        const metal = doc.addAtom(-L, 0, 46);
        const d = doc.addAtom(0, 0, z);
        const g = doc.addAtom(L, 0, 0, { label: 'R1' });
        for (const [x, y] of [[0, L], [0, -L]]) doc.addBond(d.id, doc.addAtom(x, y).id);
        doc.addBond(metal.id, d.id);
        doc.addBond(d.id, g.id);
        return [d.id, g.id];
      });
      const variant = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
      expect(variant.atoms.get(r)).toMatchObject({ z: 1, label: null });
      expect(variant.bondBetween(donor, r)).toBeDefined();
      expect(mol(variant).formula).toBe(formula);
    }
  });

  it('leaves out R = H on a carbon bonded to a metal, which has the hydrogen without it', () => {
    // Pd–CH2–R1 with R1 = H is methylpalladium: a metal and a methyl group, CH3 (IUPAC 2013, P-29.2.1)
    const doc = new Doc();
    const [c, r] = doc.edit('Draw', () => {
      const metal = doc.addAtom(-L, 0, 46);
      const d = doc.addAtom(0, 0);
      const g = doc.addAtom(L, 0, 0, { label: 'R1' });
      doc.addBond(metal.id, d.id);
      doc.addBond(d.id, g.id);
      return [d.id, g.id];
    });
    const variant = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
    expect(variant.atoms.has(r)).toBe(false);
    expect(variant.degree(c)).toBe(1);
    expect(mol(variant).formula).toBe('CH3Pd');
  });

  it('leaves out R = H on the nitrogen of a pyrrole drawn with aromatic bonds', () => {
    // pyrrole, C4H5N (PubChem CID 8027)
    const doc = new Doc();
    const r = doc.edit('Draw', () => {
      const at = Array.from({ length: 5 }, (_, i) => doc.addAtom(Math.cos((i * 2 * Math.PI) / 5) * L, Math.sin((i * 2 * Math.PI) / 5) * L, i ? 6 : 7));
      at.forEach((a, i) => doc.addBond(a.id, at[(i + 1) % 5].id, 1.5));
      const g = doc.addAtom(2 * L, 0, 0, { label: 'R1' });
      doc.addBond(at[0].id, g.id);
      return g.id;
    });
    const variant = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
    expect(variant.atoms.has(r)).toBe(false);
    expect(variant.bonds.size).toBe(5);
    expect(mol(variant).formula).toBe('C4H5N');
  });

  it('leaves out R = H bonded to nothing: beside a carbon it adds no hydrogen', () => {
    // methane, CH4 (PubChem CID 297)
    const doc = new Doc();
    const r = doc.edit('Draw', () => { doc.addAtom(0, 0); return doc.addAtom(3 * L, 0, 0, { label: 'R1' }).id; });
    const variant = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
    expect(variant.atoms.has(r)).toBe(false);
    expect(mol(variant).formula).toBe('CH4');
  });

  it('keeps R = H bonded to nothing that has a charge, an unpaired electron or a mass of its own', () => {
    /** A drawing of `atoms` and `bonds` with a lone R1 beside it, expanded with R1 = H. */
    const expand = (atoms: [number, Partial<Atom>?][], bonds: [number, number, number][], lone: Partial<Atom>) => {
      const doc = new Doc();
      const r = doc.edit('Draw', () => {
        const ids = atoms.map(([z, extra], i) => doc.addAtom(i * L, (i % 2) * L, z, extra).id);
        for (const [p, q, order] of bonds) doc.addBond(ids[p], ids[q], order);
        return doc.addAtom(12 * L, 0, 0, { label: 'R1', ...lone }).id;
      });
      const v = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
      return { v, atom: v.atoms.get(r) };
    };
    // acetate and a proton: acetic acid, C2H4O2 (PubChem CID 176)
    const acid = expand([[6], [6], [8], [8, { charge: -1 }]], [[0, 1, 1], [1, 2, 2], [1, 3, 1]], { charge: 1 });
    expect(acid.atom).toMatchObject({ z: 1, label: null, charge: 1 });
    expect(mol(acid.v).formula).toBe('C2H4O2');
    // a sodium ion and hydride: sodium hydride, HNa (PubChem CID 24758)
    const hydride = expand([[11, { charge: 1 }]], [], { charge: -1 });
    expect(hydride.atom).toMatchObject({ z: 1, label: null, charge: -1 });
    expect(mol(hydride.v).formula).toBe('HNa');
    // a chlorine atom and a hydrogen atom: together hydrogen chloride, HCl (PubChem CID 313), in Hill order ClH
    const pair = expand([[17, { radical: 'doublet' }]], [], { radical: 'doublet' });
    expect(pair.atom).toMatchObject({ z: 1, label: null, radical: 'doublet' });
    expect(mol(pair.v).formula).toBe('ClH');
    // deuteride (a mass number on the R group) stays deuterium
    expect(expand([[3, { charge: 1 }]], [], { charge: -1, isotope: 2 }).atom).toMatchObject({ z: 1, label: null, charge: -1, isotope: 2 });
    // (one alone adds one deuterium or tritium, as choosing "D" or "T" for R does, and no hydrogen of its own)
    const chosen = (v: string) => {
      const doc = new Doc();
      doc.edit('Draw', () => { doc.addAtom(0, 0, 6); doc.addAtom(12 * L, 0, 0, { label: 'R1' }); });
      return mol(buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), [v])).formula;
    };
    const d = expand([[6]], [], { isotope: 2 }), t = expand([[6]], [], { isotope: 3 });
    expect(mol(d.v).formula).toBe(chosen('D'));
    expect(mol(t.v).formula).toBe(chosen('T'));
    expect(mol(d.v).formula).toBe('CH4D');
  });

  it('keeps a charged R = H on a carbon, whose charge the carbon doesn’t take over', () => {
    const doc = new Doc();
    const r = doc.edit('Draw', () => {
      const c = doc.addAtom(0, 0), g = doc.addAtom(L, 0, 0, { label: 'R1', charge: 1 });
      doc.addBond(c.id, g.id);
      return g.id;
    });
    const v = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
    expect(v.atoms.get(r)).toMatchObject({ z: 1, charge: 1 });
  });

  it('keeps R = H on tin, whose hydrogens are written rather than worked out', () => {
    // trimethylstannane, (CH3)3SnH, C3H10Sn (PubChem CID 12623)
    const doc = new Doc();
    const [sn, r] = doc.edit('Draw', () => {
      const tin = doc.addAtom(0, 0, 50);
      const g = doc.addAtom(L, 0, 0, { label: 'R1' });
      for (const [x, y] of [[-L, 0], [0, L], [0, -L]]) doc.addBond(tin.id, doc.addAtom(x, y).id);
      doc.addBond(tin.id, g.id);
      return [tin.id, g.id];
    });
    const variant = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['H']);
    expect(variant.atoms.get(r)).toMatchObject({ z: 1, label: null });
    expect(variant.bondBetween(sn, r)).toBeDefined();
    expect(mol(variant).formula).toBe('C3H10Sn');
  });

  it('keeps a drawn H where R = H sits on a wedge, so the stereocentre stays', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0);
      const f = doc.addAtom(L, 0, 9), cl = doc.addAtom(-L / 2, L, 17), me = doc.addAtom(-L / 2, -L);
      const r = doc.addAtom(L / 2, L / 2, 0, { label: 'R1' });
      doc.addBond(c.id, f.id); doc.addBond(c.id, cl.id); doc.addBond(c.id, me.id); doc.addBond(c.id, r.id, 1, 'wedge');
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, ['H']);
    expect(v.atoms.size).toBe(5);
    expect([...v.bonds.values()].some((b) => b.display === 'wedge')).toBe(true);
  });

  it('places two groups on one variable attachment on different ring atoms', () => {
    // o-xylene C8H10 (PubChem CID 7237)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const p = doc.addAtom(L * 0.7, L * 0.4, 0, { multi: [r[0], r[1]], variable: true });
      const a = doc.addAtom(L * 2, L, 0, { label: 'Me' }), b = doc.addAtom(L, L * 2, 0, { label: 'Me' });
      doc.addBond(p.id, a.id); doc.addBond(p.id, b.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites.map((s) => s.kind)).toEqual(['position', 'position']);
    const picks = combinations(sites.map((s) => (s as { ring: number[] }).ring)).filter((p) => validPick(sites, p));
    expect(picks).toHaveLength(2);
    const m = mol(buildVariant(doc, doc.atoms.keys(), sites, picks[0]));
    expect(m.formula).toBe('C8H10');
    expect(m.smiles).not.toContain('.');
  });

  it('never puts groups from two variable attachments on one ring atom with a single hydrogen', () => {
    // two methyl groups on benzene: o-, m- and p-xylene, C8H10 (PubChem CID 7237, 7929, 7809); an aromatic
    // ring carbon has one hydrogen, so it can give up for one group only (valence 4, as in any textbook)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      for (const y of [L * 2, -L * 2]) {
        const p = doc.addAtom(0, y / 2, 0, { multi: r, variable: true, ringOf: r });
        const me = doc.addAtom(0, y, 0, { label: 'Me' });
        doc.addBond(p.id, me.id);
      }
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites.map((s) => s.kind)).toEqual(['position', 'position']);
    const picks = combinations(sites.map((s) => (s as { ring: number[] }).ring));
    expect(picks).toHaveLength(36);
    const ok = picks.filter((p) => validPick(sites, p));
    // 6 places for the first group, the 5 others for the second
    expect(ok).toHaveLength(30);
    expect(ok.every((p) => p[0] !== p[1])).toBe(true);
    for (const p of ok) expect(mol(buildVariant(doc, doc.atoms.keys(), sites, p)).formula).toBe('C8H10');
  });

  it('lets a ring atom with two hydrogens take two groups, and no more', () => {
    // a CH2 in a ring has two hydrogens (methylcyclohexane C7H14, PubChem CID 7962; 1,1-dimethylcyclohexane C8H16, CID 11549)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L));
      r.forEach((a, i) => doc.addBond(a.id, r[(i + 1) % 6].id));
      const ids = r.map((a) => a.id);
      for (const y of [L * 2, -L * 2]) {
        const p = doc.addAtom(0, y / 2, 0, { multi: [ids[1]], variable: true, ringOf: ids });
        const me = doc.addAtom(0, y, 0, { label: 'Me' });
        doc.addBond(p.id, me.id);
      }
      const p3 = doc.addAtom(L, L * 3, 0, { multi: [ids[1]], variable: true, ringOf: ids });
      const me3 = doc.addAtom(L, L * 4, 0, { label: 'Me' });
      doc.addBond(p3.id, me3.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites).toHaveLength(3);
    const at = (sites[0] as { ring: number[] }).ring[0];
    expect(validPick(sites, [at, at, '' ])).toBe(true);
    expect(validPick(sites, [at, at, at])).toBe(false);
  });

  it('moves only the group, not the ring, when the group is also tied to a ring atom', () => {
    // a bridge to the para carbon: the group (an OMe) sits on a variable attachment over two positions
    // and is also bonded to r[4], like the end of a tether; the ring (benzene C6H6, PubChem CID 241)
    // must stay exactly where it was drawn, and the molecule stay whole
    const doc = new Doc();
    let r: number[] = [];
    let me = 0;
    doc.edit('d', () => {
      r = ring(doc);
      const p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      me = doc.addAtom(L * 0.5, L * 2.2, 0, { label: 'OMe' }).id;
      doc.addBond(p.id, me);
      doc.addBond(me, r[4]);
    });
    const before = r.map((id) => ({ ...doc.atoms.get(id)! }));
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites).toHaveLength(1);
    for (const at of (sites[0] as { ring: number[] }).ring) {
      const v = buildVariant(doc, doc.atoms.keys(), sites, [at]);
      r.forEach((id, i) => {
        expect(v.atoms.get(id)!.x).toBeCloseTo(before[i].x, 9);
        expect(v.atoms.get(id)!.y).toBeCloseTo(before[i].y, 9);
      });
      // the group is on the chosen atom, one bond length out, and the tether is still a bond
      const a = v.atoms.get(at)!, m = v.atoms.get(me)!;
      expect(Math.hypot(m.x - a.x, m.y - a.y)).toBeCloseTo(L, 3); // (the structure was drawn with bonds of L)
      expect(v.bondBetween(at, me)).toBeDefined();
      expect(v.bondBetween(me, r[4])).toBeDefined();
      expect([...v.atoms.values()].some((x) => x.multi)).toBe(false);
      for (const x of v.atoms.values()) { expect(Number.isFinite(x.x)).toBe(true); expect(Number.isFinite(x.y)).toBe(true); }
    }
  });

  it('does not offer the ring atom a tethered group is already bonded to', () => {
    // a saturated ring (cyclohexane carbons, each CH2) with a CH2 group that is bonded to ring atom r[2]
    // and sits on a variable attachment over r[1], r[2] and r[4]. Offered: r[1] and r[4] only, giving
    // bicyclo[4.1.0]heptane (PubChem CID 9245) and bicyclo[3.1.1]heptane (CID 638057), both C7H12;
    // had r[2] been taken, the group would lose its bond and the result would be methylcyclohexane C7H14
    const doc = new Doc();
    let r: number[] = [];
    let g = 0;
    doc.edit('d', () => {
      r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6]));
      const p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2], r[4]], variable: true, ringOf: r });
      g = doc.addAtom(-L * 0.5, L * 2.2, 6).id;
      doc.addBond(p.id, g);
      doc.addBond(g, r[2]);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites).toHaveLength(1);
    const pos = sites[0] as { ring: number[]; hydrogens: number[] };
    expect(pos.ring).toEqual([r[1], r[4]]);
    expect(pos.hydrogens).toEqual([2, 2]);
    const picks = combinations(sites.map((x) => (x as { ring: number[] }).ring)).filter((pk) => validPick(sites, pk));
    expect(picks).toEqual([[r[1]], [r[4]]]);
    for (const pk of picks) {
      const v = buildVariant(doc, doc.atoms.keys(), sites, pk);
      expect(v.atoms.size).toBe(7);
      expect(v.bondBetween(g, r[2])).toBeDefined();
      expect(v.bondBetween(g, Number(pk[0]))).toBeDefined();
      expect(mol(v).formula).toBe('C7H12');
    }
  });

  it('counts a double-bonded group as two hydrogens, so =O and Me never share a CH2 with too many bonds', () => {
    // cyclohexane with =O and Me attachments, each over r[1] and r[2]: only the two mixed picks are possible,
    // both 2-methylcyclohexan-1-one, C7H12O (PubChem CID 11419; cyclohexanone C6H10O, CID 7967)
    const doc = new Doc();
    let r: number[] = [];
    doc.edit('d', () => {
      r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6]));
      const p1 = doc.addAtom(0, L * 2, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      const o = doc.addAtom(0, L * 3, 8).id;
      doc.addBond(p1.id, o, 2);
      const p2 = doc.addAtom(0, -L * 2, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      const me = doc.addAtom(0, -L * 3, 0, { label: 'Me' }).id;
      doc.addBond(p2.id, me);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites.map((x) => (x as { order: number }).order)).toEqual([2, 1]);
    const all = combinations(sites.map((x) => (x as { ring: number[] }).ring));
    expect(all).toHaveLength(4);
    // =O and Me both on r[1] (or both on r[2]) would be bond-order 5 on a carbon
    expect(validPick(sites, [r[1], r[1]])).toBe(false);
    expect(validPick(sites, [r[2], r[2]])).toBe(false);
    const picks = all.filter((pk) => validPick(sites, pk));
    expect(picks).toEqual([[r[1], r[2]], [r[2], r[1]]]);
    for (const pk of picks) expect(mol(buildVariant(doc, doc.atoms.keys(), sites, pk)).formula).toBe('C7H12O');
  });

  it('offers a double-bonded group only a ring atom with two hydrogens', () => {
    // an aromatic CH has one hydrogen: it can't take =O (cyclohexanone needs a CH2)
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const p = doc.addAtom(0, L * 2, 0, { multi: r, variable: true, ringOf: r });
      const o = doc.addAtom(0, L * 3, 8).id;
      doc.addBond(p.id, o, 2);
    });
    expect((genericSites(doc, doc.atoms.keys())[0] as { ring: number[] }).ring).toEqual([]);
  });

  it('keeps the molecule whole and the ring still when a tether leaves a group atom beyond the first', () => {
    // known limitation: the group's second atom g is bonded to the ring (r[4]), so it stays where it was
    // drawn and only the first atom moves; the bridge is drawn stretched. Atoms: benzene ring carbons r[1]
    // and r[4] substituted (C6H4) plus a two-carbon bridge CH2CH2 = C8H8 (counted by atoms, not looked up)
    const doc = new Doc();
    let r: number[] = [];
    let s1 = 0, g = 0;
    doc.edit('d', () => {
      r = ring(doc);
      const p = doc.addAtom(0, 0, 0, { multi: [r[1]], variable: true, ringOf: r });
      s1 = doc.addAtom(L * 0.5, L * 2.2, 6).id;
      g = doc.addAtom(-L * 0.5, -L * 2.2, 6).id;
      doc.addBond(p.id, s1);
      doc.addBond(s1, g);
      doc.addBond(g, r[4]);
    });
    const before = r.map((id) => ({ ...doc.atoms.get(id)! }));
    const gBefore = { ...doc.atoms.get(g)! };
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, [r[1]]);
    r.forEach((id, i) => {
      expect(v.atoms.get(id)!.x).toBeCloseTo(before[i].x, 9);
      expect(v.atoms.get(id)!.y).toBeCloseTo(before[i].y, 9);
    });
    expect(v.atoms.get(g)!.x).toBeCloseTo(gBefore.x, 9);
    expect(v.atoms.get(g)!.y).toBeCloseTo(gBefore.y, 9);
    const m = mol(v);
    expect(m.formula).toBe('C8H8');
    expect(m.smiles).not.toContain('.');
    expect(v.bondBetween(s1, r[1])).toBeDefined();
    expect(v.bondBetween(s1, g)).toBeDefined();
    expect(v.bondBetween(g, r[4])).toBeDefined();
  });

  it('removes the variable attachment when its group is H', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const r = ring(doc);
      const p = doc.addAtom(0, 0, 0, { multi: r, variable: true, ringOf: r });
      const x = doc.addAtom(0, L * 2, 0, { label: 'R1' });
      doc.addBond(p.id, x.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, ['H', '']);
    expect([...v.atoms.values()].some((a) => a.multi)).toBe(false);
    expect(v.atoms.size).toBe(6);
  });

  it('offers only ring atoms with a hydrogen, and points the group out without a ring given', () => {
    const doc = new Doc();
    let r: number[] = [];
    doc.edit('d', () => {
      r = ring(doc);
      const o = doc.addAtom(2 * L, 0, 0, { label: 'OMe' });
      doc.addBond(r[0], o.id);
      const p = doc.addAtom(L * 0.6, L * 0.4, 0, { multi: [r[0], r[1], r[2]], variable: true });
      const me = doc.addAtom(L * 1.5, L * 2, 0, { label: 'Me' });
      doc.addBond(p.id, me.id);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const pos = sites[0] as { ring: number[]; sub: number };
    expect(pos.ring).toEqual([r[1], r[2]]);
    for (const at of pos.ring) {
      const v = buildVariant(doc, doc.atoms.keys(), sites, [at]);
      const a = v.atoms.get(at)!, m = v.atoms.get(pos.sub)!;
      // radial from the ring's middle (the origin): the bond and the atom's position point the same way
      const cos = ((m.x - a.x) * a.x + (m.y - a.y) * a.y) / (Math.hypot(m.x - a.x, m.y - a.y) * Math.hypot(a.x, a.y));
      expect(cos).toBeCloseTo(1, 3);
    }
  });

  it('copies leave out the source\'s group and alt text', () => {
    const doc = sub('R');
    doc.edit('g', () => { for (const id of doc.atoms.keys()) doc.updateAtom(id, { grp: 5, alt: 'core' }); });
    const sites = genericSites(doc, doc.atoms.keys());
    let made: number[] = [];
    doc.edit('c', () => { made = copyVariant(doc, buildVariant(doc, doc.atoms.keys(), sites, ['Me']), 50, 0); });
    expect(made.every((id) => doc.atoms.get(id)!.grp === undefined && doc.atoms.get(id)!.alt === undefined)).toBe(true);
  });
  it('takes the metal and its multicentre points along with a group that carries them', () => {
    // a ferrocenylmethyl group: CH2 bonded to one cyclopentadienyl (Cp) ring of ferrocene, Fe(C5H5)2
    // (PubChem CID 7611; the ligand is the cyclopentadienyl anion, CID 5460507). Fe is bonded to the
    // middle of each Cp ring (a multicentre point each). Moving the CH2 to another benzene position
    // must carry the whole ferrocenyl unit rigidly, and leave the benzene ring where it was drawn.
    const doc = new Doc();
    const cp = (cx: number, cy: number) => {
      const c = Array.from({ length: 5 }, (_, i) => doc.addAtom(cx + Math.cos((i * 2 * Math.PI) / 5) * L * 0.85, cy + Math.sin((i * 2 * Math.PI) / 5) * L * 0.85).id);
      c.forEach((a, i) => doc.addBond(a, c[(i + 1) % 5], i % 2 ? 1 : 2));
      return c;
    };
    let r: number[] = [];
    let unit: number[] = [];
    doc.edit('d', () => {
      r = ring(doc);
      const v = doc.addAtom(0, 0, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      const ch2 = doc.addAtom(L * 0.5, L * 2.2, 6);
      doc.addBond(v.id, ch2.id);
      const c1 = cp(L * 0.5, L * 4);
      doc.addBond(ch2.id, c1[0]);
      const fe = doc.addAtom(L * 3, L * 4, 26);
      const c2 = cp(L * 5.5, L * 4);
      const p1 = doc.addAtom(L * 0.5, L * 4, 0, { multi: c1 });
      const p2 = doc.addAtom(L * 5.5, L * 4, 0, { multi: c2 });
      doc.addBond(fe.id, p1.id);
      doc.addBond(fe.id, p2.id);
      unit = [ch2.id, ...c1, fe.id, ...c2, p1.id, p2.id];
    });
    const before = new Map([...r, ...unit].map((id) => [id, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }]));
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites).toHaveLength(1);
    for (const at of (sites[0] as { ring: number[] }).ring) {
      const v = buildVariant(doc, doc.atoms.keys(), sites, [at]);
      // the benzene ring stays
      for (const id of r) {
        expect(v.atoms.get(id)!.x).toBeCloseTo(before.get(id)!.x, 9);
        expect(v.atoms.get(id)!.y).toBeCloseTo(before.get(id)!.y, 9);
      }
      // the ferrocenyl unit moves rigidly: every distance inside it is as drawn
      for (const p of unit) for (const q of unit) {
        const was = Math.hypot(before.get(p)!.x - before.get(q)!.x, before.get(p)!.y - before.get(q)!.y);
        const now = Math.hypot(v.atoms.get(p)!.x - v.atoms.get(q)!.x, v.atoms.get(p)!.y - v.atoms.get(q)!.y);
        expect(now).toBeCloseTo(was, 6);
      }
      // the iron is still bonded to both ring middles, which still stand for their five atoms
      const fe = unit[6];
      expect([...(v.adj.get(fe) ?? [])]).toHaveLength(2);
      expect(v.atoms.get(unit[12])!.multi).toHaveLength(5);
      expect(v.atoms.get(unit[13])!.multi).toHaveLength(5);
    }
  });
  it('leaves the metal of the ring being varied where it is', () => {
    // a methyl on a variable attachment over one Cp ring of ferrocene (PubChem CID 7611): the iron, the
    // other ring and both ring middles stay as drawn while the methyl moves to each ring position
    const doc = new Doc();
    let c1: number[] = [];
    let rest: number[] = [];
    let me = 0;
    doc.edit('d', () => {
      const cp = (cx: number) => {
        const c = Array.from({ length: 5 }, (_, i) => doc.addAtom(cx + Math.cos((i * 2 * Math.PI) / 5) * L * 0.85, Math.sin((i * 2 * Math.PI) / 5) * L * 0.85).id);
        c.forEach((a, i) => doc.addBond(a, c[(i + 1) % 5], i % 2 ? 1 : 2));
        return c;
      };
      c1 = cp(0);
      const c2 = cp(L * 5);
      const fe = doc.addAtom(L * 2.5, 0, 26);
      const p1 = doc.addAtom(0, 0, 0, { multi: c1 });
      const p2 = doc.addAtom(L * 5, 0, 0, { multi: c2 });
      doc.addBond(fe.id, p1.id);
      doc.addBond(fe.id, p2.id);
      const v = doc.addAtom(0, 0, 0, { multi: c1, variable: true, ringOf: c1 });
      me = doc.addAtom(0, -L * 2, 6, { label: 'Me' }).id;
      doc.addBond(v.id, me);
      rest = [...c1, ...c2, fe.id, p1.id, p2.id];
    });
    const before = new Map(rest.map((id) => [id, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }]));
    const sites = genericSites(doc, doc.atoms.keys());
    expect(sites).toHaveLength(1);
    for (const at of (sites[0] as { ring: number[] }).ring) {
      const v = buildVariant(doc, doc.atoms.keys(), sites, [at]);
      for (const id of rest) {
        expect(v.atoms.get(id)!.x).toBeCloseTo(before.get(id)!.x, 9);
        expect(v.atoms.get(id)!.y).toBeCloseTo(before.get(id)!.y, 9);
      }
      expect(v.bondBetween(at, me)).toBeDefined();
    }
  });
  /** A measure that gives every labelled atom a box `half` points each side of it, as a long label takes. */
  const wide = (half: number): Measure => ({
    atomBoxes: (a) => (a.label ? [{ x1: a.x - half, y1: a.y - 5, x2: a.x + half, y2: a.y + 5 }] : []),
    captionBox: (c) => ({ x1: c.x, y1: c.y, x2: c.x, y2: c.y }),
  });

  it('leaves room for long labels between neighbouring copies', () => {
    // benzene C6H6 (PubChem CID 241) with R at one carbon, made as tert-butyl benzoate (R = CO2tBu, a long
    // label) and toluene (R = Me): copies are side by side, so the long label must not run into its neighbour
    const doc = sub('R');
    const sites = genericSites(doc, doc.atoms.keys());
    const variants = [['CO2tBu'], ['Me'], ['CO2tBu']].map((p) => buildVariant(doc, doc.atoms.keys(), sites, p));
    const m = wide(60);
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, doc.atoms.keys(), variants, { right: 40, top: -20 }, () => m); });
    const boxes = made.map((a) => structureBox(doc, new Set(a), m)!);
    expect(boxes).toHaveLength(3);
    // (a grid of two columns: the first two share a row)
    expect(boxes[1].x1).toBeGreaterThan(boxes[0].x2);
    for (const b of boxes) expect(b.x1).toBeGreaterThan(40);
    // copies are still all there, once each
    expect(made.every((a) => a.length === 7)).toBe(true);
  });

  it('places copies of plain structures as before (atom positions only)', () => {
    const doc = sub('R');
    const sites = genericSites(doc, doc.atoms.keys());
    const variants = [['Me'], ['Et']].map((p) => buildVariant(doc, doc.atoms.keys(), sites, p));
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, doc.atoms.keys(), variants, { right: 40, top: 0 }, () => POINTS); });
    const box = (a: number[]) => ({ x0: Math.min(...a.map((id) => doc.atoms.get(id)!.x)), x1: Math.max(...a.map((id) => doc.atoms.get(id)!.x)), y0: Math.min(...a.map((id) => doc.atoms.get(id)!.y)) });
    const b = made.map(box);
    const w = Math.max(...b.map((x) => x.x1 - x.x0));
    // the grid: the first at right + 4 bond lengths, the next a width and 2.5 bond lengths on, both from the top
    expect(b[0].x0).toBeCloseTo(40 + L * 4 + (w - (b[0].x1 - b[0].x0)) / 2, 6);
    expect(b[1].x0 - b[0].x0).toBeCloseTo(w + L * 2.5 + (w - (b[1].x1 - b[1].x0)) / 2 - (w - (b[0].x1 - b[0].x0)) / 2, 6);
  });
  it('gives each copy its own chiral flag and circled charge', () => {
    // an anilinium-like cation: benzene (C6H6, PubChem CID 241) with R and an N+ whose plus is a circle
    // stuck to it (hideCharge), flagged Abs. Each copy carries both, stuck to its own atoms.
    const doc = new Doc();
    let n = 0;
    doc.edit('d', () => {
      const r = ring(doc);
      const x = doc.addAtom(2 * L, 0, 0, { label: 'R' });
      doc.addBond(r[0], x.id);
      const nn = doc.addAtom(-2 * L, 0, 7, { charge: 1, hideCharge: true });
      n = nn.id;
      doc.addBond(r[3], n);
      const c = { x: nn.x + 6, y: nn.y - 8 };
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: c.x - 3, y1: c.y - 3, x2: c.x + 3, y2: c.y + 3, pin: { on: 'atom', ref: [n], at: { x: c.x - nn.x, y: c.y - nn.y }, hand: 1, was: c } });
      addChiralFlag(doc, doc.atoms.keys(), 'Absolute');
    });
    const ids = [...doc.atoms.keys()];
    const sites = genericSites(doc, ids);
    const variants = [['Me'], ['Et']].map((p) => buildVariant(doc, ids, sites, p));
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, ids, variants, { right: 40, top: 0 }, () => POINTS); });
    const circles = [...doc.shapes.values()].filter((s) => s.symbol === 'CirclePlus');
    expect(circles).toHaveLength(3);
    for (const atoms of made) {
      const set = new Set(atoms);
      const mine = circles.filter((s) => s.pin && set.has(s.pin.ref[0]));
      expect(mine).toHaveLength(1);
      // the circle sits where it did against its atom, which has moved with its copy
      const a = doc.atoms.get(mine[0].pin!.ref[0])!;
      expect((mine[0].x1 + mine[0].x2) / 2 - a.x).toBeCloseTo(6, 6);
      expect((mine[0].y1 + mine[0].y2) / 2 - a.y).toBeCloseTo(-8, 6);
      expect(mine[0].pin!.was.x).toBeCloseTo((mine[0].x1 + mine[0].x2) / 2, 6);
      expect(structureFlag(doc, atoms)?.symbol).toBe('Absolute');
    }
    // the source keeps its own, one flag to a structure
    expect(structureFlag(doc, ids)?.symbol).toBe('Absolute');
    expect([...doc.shapes.values()].filter((s) => s.symbol === 'Absolute')).toHaveLength(3);
    expect(circles.filter((s) => s.pin!.ref[0] === n)).toHaveLength(1);
  });
  it('uses the structure\'s own bond length, not the style\'s, for a structure drawn at another scale', () => {
    // benzene (C6H6, PubChem CID 241) drawn with 28-point bonds in a drawing whose style says 14.4 (as a
    // structure scaled by hand or pasted from a bigger drawing is): the group goes one of its bonds out
    // (28), and the copies are spaced by that scale
    const doc = new Doc();
    const big = 28;
    let r: number[] = [];
    doc.edit('d', () => {
      r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * big, Math.sin((i * Math.PI) / 3) * big).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6], i % 2 ? 1 : 2));
      const p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2]], variable: true, ringOf: r });
      const me = doc.addAtom(big * 0.5, big * 2.2, 0, { label: 'Me' });
      doc.addBond(p.id, me.id);
    });
    expect(doc.style.bondLength).not.toBeCloseTo(big, 0);
    expect(ownBondLength(doc, doc.atoms.keys())).toBeCloseTo(big, 6);
    const sites = genericSites(doc, doc.atoms.keys());
    const at = (sites[0] as { ring: number[] }).ring[0];
    const v = buildVariant(doc, doc.atoms.keys(), sites, [at]);
    const a = v.atoms.get(at)!;
    const me = [...v.atoms.values()].find((x) => x.label === 'Me')!;
    expect(Math.hypot(me.x - a.x, me.y - a.y)).toBeCloseTo(big, 6);
    // the copies start four of the structure's own bond lengths from the right edge
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, doc.atoms.keys(), [v], { right: 0, top: 0 }, () => POINTS); });
    expect(Math.min(...made[0].map((id) => doc.atoms.get(id)!.x))).toBeCloseTo(big * 4, 6);
  });

  it('falls back to the style\'s bond length when a structure has no bonds', () => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, 6, { label: 'R' }); });
    expect(ownBondLength(doc, doc.atoms.keys())).toBe(doc.style.bondLength || 14.4);
  });
});
