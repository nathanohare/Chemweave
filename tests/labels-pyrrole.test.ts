// Hypervalent halogens written in a condensed label (PhICl2, PhIO2, PhI(OAc)2, OCl=O), and the
// H on the N of a pyrrole-type ring drawn with aromatic (1.5) bonds and no label.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { labelGraph, labelOverValent, type MiniGraph } from '../src/chem/labels';
import { implicitHydrogens, SYMBOLS } from '../src/chem/elements';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
import { kekuleDoubles } from '../src/chem/aromatic';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** The formula and average mass the chemistry engine gives the drawing ('INVALID' when it can't read it). */
function engine(doc: Doc): { formula: string; mw: number } | 'INVALID' {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try {
    if (!m || !m.is_valid()) return 'INVALID';
    return { formula: formulaFromJson(m.get_json()).formula, mw: JSON.parse(m.get_descriptors()).amw };
  } finally {
    m?.delete();
  }
}

/** The elements bonded to atom i, sorted, with the bond order after a colon when not single. */
function around(g: MiniGraph, i: number): string[] {
  const out: string[] = [];
  for (const b of g.bonds) {
    const o = b.a === i ? b.b : b.b === i ? b.a : -1;
    if (o < 0) continue;
    const z = g.atoms[o].z;
    out.push(String(z) + (b.order !== 1 && b.order !== 1.5 ? ':' + b.order : ''));
  }
  return out.sort();
}
const find = (g: MiniGraph, z: number) => g.atoms.findIndex((a) => a.z === z && !a.dummy);

describe('hypervalent halogens in a condensed label', () => {
  // Structures as given in the CRC Handbook of Chemistry and Physics (Physical Constants of
  // Organic Compounds): (dichloroiodo)benzene C6H5ICl2 has both Cl on the I; iodylbenzene
  // C6H5IO2 has both O on the I; (diacetoxyiodo)benzene C6H5I(OCOCH3)2 has both acetates on the
  // I; iodosylbenzene C6H5IO has its O on the I. The phenyl C bonded to the I has nothing else.
  it('PhICl2: both Cl on the I, and the phenyl C bonded only to the I', () => {
    const g = labelGraph('PhICl2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['17', '17', '6']);
  });

  it('PhIO2: both O double bonded to the I', () => {
    const g = labelGraph('PhIO2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8:2', '8:2']);
  });

  it('PhI(OAc)2: both acetate O on the I', () => {
    const g = labelGraph('PhI(OAc)2', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8', '8']);
  });

  it('PhIO: iodosylbenzene, the O on the I (not PhOI)', () => {
    const g = labelGraph('PhIO', 0)!;
    const i = find(g, 53);
    expect(around(g, i)).toEqual(['6', '8:2']);
  });

  it('ICl2, I(OAc)2 and IO2 on a structure join it by the I, their ligands on it', () => {
    for (const [label, ligands] of [['ICl2', ['17', '17']], ['I(OAc)2', ['8', '8']], ['IO2', ['8:2', '8:2']]] as const) {
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(53);
      expect(around(g, 0), label).toEqual([...ligands]);
    }
  });

  // Methyl perchlorate CH3OClO3 and methyl iodate CH3OIO2 (CRC Handbook): the O joins, the rest
  // are on the Cl or I
  it('ClO4 and IO3 on a structure join it by an O, as OClO3 does', () => {
    for (const [label, z, oxo] of [['ClO4', 17, 3], ['IO3', 53, 2]] as const) {
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(8);
      const x = find(g, z);
      expect(around(g, x), label).toEqual(['8', ...Array(oxo).fill('8:2')]);
    }
  });

  it('PhICl2, PhIF2, PhIO2, PhI(OAc)2, PhI(OH)2 written on a structure keep their ligands on the I', () => {
    for (const [label, ligands] of [['PhICl2', ['17', '17']], ['PhIF2', ['9', '9']], ['PhIO2', ['8:2', '8:2']], ['PhI(OAc)2', ['8', '8']], ['PhI(OH)2', ['8', '8']]] as const) {
      const g = labelGraph(label, 1)!;
      const i = find(g, 53);
      expect(around(g, i), label).toEqual(['6', ...ligands].sort());
      // IUPAC Blue Book (2013), substituted benzenes: an additional substituent
      // replaces a ring hydrogen and carbon keeps four bonds.
      expect(around(g, 0), label).toEqual(['6', '6']);
      expect(labelOverValent(label, 1), label).toEqual([]);
      // (every atom bonded: no Cl left loose)
      const seen = new Set([0]);
      for (let grew = true; grew;) { grew = false; for (const b of g.bonds) if (seen.has(b.a) !== seen.has(b.b)) { seen.add(b.a); seen.add(b.b); grew = true; } }
      expect(seen.size, label).toBe(g.atoms.length);
    }
  });

  // The aryl iodine(III) reagents' heavy atoms, from their names (IUPAC Nomenclature of Organic
  // Chemistry, 2013: tolyl C7H7, mesityl 2,4,6-trimethylphenyl C9H11, pentafluorophenyl C6F5,
  // naphthyl C10H7, acetate C2H3O2; (dichloroiodo)benzene C6H5ICl2, CRC Handbook). On a structure
  // each still reads, so its I and halogens count in the formula and mass.
  it('aryl iodine(III) labels other than Ph, and PhICl2 with two bonds, read on a structure', () => {
    const cases: [string, number, string][] = [
      ['ArICl2', 1, 'Cl2I'], ['TolICl2', 1, 'C7Cl2I'], ['TolIF2', 1, 'C7F2I'], ['MesI(OAc)2', 1, 'C13IO4'],
      ['C6F5ICl2', 1, 'C6Cl2F5I'], ['NpICl2', 1, 'C10Cl2I'], ['ArI(OAc)2', 1, 'C4IO4'], ['PhICl2', 2, 'C6Cl2I'],
    ];
    for (const [label, ext, heavy] of cases) {
      const g = labelGraph(label, ext);
      expect(g, label + ext).not.toBeNull();
      const n = new Map<string, number>();
      for (const a of g!.atoms) if (!a.dummy) n.set(SYMBOLS[a.z], (n.get(SYMBOLS[a.z]) ?? 0) + 1);
      expect([...n].sort(([x], [y]) => x < y ? -1 : 1).map(([el, k]) => el + (k > 1 ? k : '')).join(''), label + ext).toBe(heavy);
      expect(around(g!, find(g!, 53)).length, label + ext).toBe(3);
    }
  });

  // (Dichloroiodo)benzene, CRC Handbook of Chemistry and Physics: both Cl atoms bond to iodine.
  // The same dichloroiodanyl group on a structure is written ICl2 or I(Cl)2.
  it('connects each parenthesized chloride directly to iodine', () => {
    for (const [label, ext, neighbors] of [['I(Cl)2', 1, ['17', '17']], ['PhI(Cl)2', 0, ['17', '17', '6']], ['PhI(Cl)2', 1, ['17', '17', '6']]] as const) {
      const g = labelGraph(label, ext)!;
      const iodine = find(g, 53);
      expect(around(g, iodine), label).toEqual(neighbors);
      g.atoms.forEach((a, i) => { if (a.z === 17) expect(around(g, i), label).toEqual(['53']); });
    }
  });

  // (Difluoroiodo)benzene C6H5IF2 with a Cl for one F, and (chloro(oxido)iodo)benzene: each
  // ligand after the I is bonded to the I, as in PhICl2 (CRC Handbook)
  it('PhIFCl and PhIClBr have both halogens on the I, and PhI(OH)Cl its OH and Cl', () => {
    for (const label of ['PhIFCl', 'PhIClF', 'PhIClBr', 'PhIBrCl', 'PhI(OH)Cl']) for (const ext of [0, 1]) {
      const g = labelGraph(label, ext)!;
      const i = find(g, 53);
      expect(around(g, i).length, label + ext).toBe(3);
      // (no halogen with two bonds)
      g.atoms.forEach((a, k) => { if (a.z === 9 || a.z === 17 || a.z === 35) expect(around(g, k), label + ext).toEqual(['53']); });
    }
  });

  it('a label that would leave the I with an even number of bonds, or (O)2 groups, is read as before', () => {
    // PhICl: Ph–I–Cl would be an I with two bonds; PhI(O)2, PhI(OTFA)2: brackets
    // that would put an O on an O
    for (const label of ['PhICl', 'PhI(O)2', 'PhI(OTFA)2']) {
      const g = labelGraph(label, 0)!;
      const i = find(g, 53);
      expect(around(g, i), label).toEqual(['6']);
    }
  });

  // (Diacetoxyiodo)benzene C10H11IO4 and [bis(trifluoroacetoxy)iodo]benzene C10H5F6IO4 (CRC Handbook)
  it('PhI(OAc)2, PhI(OCOCF3)2 and PhI(O2CCF3)2 on their own have the formula they have', () => {
    for (const [label, formula] of [['PhI(OAc)2', 'C10H11IO4'], ['PhI(OCOCF3)2', 'C10H5F6IO4'], ['PhI(O2CCF3)2', 'C10H5F6IO4']] as const) {
      const doc = new Doc();
      doc.edit('e', () => doc.addAtom(0, 0, 6, { label }));
      const r = engine(doc);
      expect(r === 'INVALID' ? r : r.formula, label).toBe(formula);
    }
  });

  // Isothiocyanic acid HNCS, isocyanic acid HNCO, formaldehyde CH2O, nitrous acid HNO2 and formyl
  // chloride CHClO (NIST Chemistry WebBook): a lone label with a bond written in it is read as drawn
  it('lone labels with a written double bond keep their formulas', () => {
    for (const [label, formula] of [['N=C=S', 'CHNS'], ['N=C=O', 'CHNO'], ['C=O', 'CH2O'], ['HC=O', 'CH2O'], ['ON=O', 'HNO2'], ['CCl=O', 'CHClO']] as const) {
      const doc = new Doc();
      doc.edit('e', () => doc.addAtom(0, 0, 6, { label }));
      const r = engine(doc);
      expect(r === 'INVALID' ? r : r.formula, label).toBe(formula);
    }
  });

  // Bromodichloromethane CHBrCl2 (CRC Handbook): Br and both Cl on the one C
  it('CHBrCl2 still has the Br and both Cl on the C', () => {
    const g = labelGraph('CHBrCl2', 0)!;
    expect(around(g, 0)).toEqual(['17', '17', '35']);
  });
});

/** Each atom as its element and the sorted elements bonded to it ("C:Br,C"), atom 0 first, then the rest sorted. */
function shape(g: MiniGraph): string {
  const name = (i: number) => (g.atoms[i].dummy ? '*' : SYMBOLS[g.atoms[i].z]);
  const each = g.atoms.map((_, i) => name(i) + ':' + g.bonds.filter((b) => b.a === i || b.b === i).map((b) => name(b.a === i ? b.b : b.a) + (b.order === 2 ? '=' : '')).sort().join(','));
  return [each[0], ...each.slice(1).sort()].join(' ');
}

// Labels the hypervalent-halogen readings must leave as they were, whole (ext 0) and on a
// structure (ext 1): the structures are the textbook ones (CRC Handbook of Chemistry and
// Physics; IUPAC Nomenclature of Organic Chemistry 2013): 3-bromopropyl Br–CH2CH2CH2–,
// dichloroiodomethane CHCl2I (all on the C), phenylpalladium iodide (I on the Pd), copper(I)
// iodide with PPh3 (I and P on the Cu), methyl hypoiodite CH3OI, iodine monochloride ICl.
describe('labels the hypervalent-halogen readings leave alone', () => {
  // [label, ext, the atom joined (ext 1) or the first, then each other atom: its element and neighbours]
  const cases: [string, number, string][] = [
    ['Br(CH2)3', 1, 'C:C Br:C C:Br,C C:C,C'],
    ['Cl(CH2)4', 1, 'C:C C:C,C C:C,C C:C,Cl Cl:C'],
    ['I(CH2)2OH', 1, 'O:C C:C,I C:C,O I:C'],
    ['ClF2C', 1, 'C:Cl,F,F Cl:C F:C F:C'],
    ['ClO2S', 1, 'S:Cl,O=,O= Cl:S O:S= O:S='],
    ['ICl', 1, 'Cl:I I:Cl'],
    ['CHICl2', 0, 'C:Cl,Cl,I Cl:C Cl:C I:C'],
    ['CHICl2', 1, 'C:Cl,Cl,I Cl:C Cl:C I:C'],
    ['CH2IPh', 1, 'C:C,I C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C,C I:C'],
    ['PdIPh', 0, 'Pd:C,I C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C,Pd I:Pd'],
    ['CuIPPh3', 0, 'Cu:I,P C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C C:C,C,P C:C,C,P C:C,C,P I:Cu P:C,C,C,Cu'],
    ['MgIEt', 1, 'Mg:C,I C:C C:C,Mg I:Mg'],
    ['Bu3SnIPh', 0, ''],
    ['OIMe', 1, 'O:C,I C:O I:O'],
    ['NClMe', 1, 'N:C,Cl C:N Cl:N'],
    ['CH2ClOH', 0, 'C:Cl,O Cl:C O:C'],
    ['BrCH2', 1, 'C:Br Br:C'],
    // (a Cl or Br with two O on a structure is not joined by the Cl or Br, which would need a
    // valence the chemistry engine refuses: read as before)
    ['ClO2', 1, ''],
    ['Br(OH)2', 1, ''],
  ];
  for (const [label, ext, want] of cases) {
    it(`${label} (ext ${ext})`, () => {
      const g = labelGraph(label, ext)!;
      expect(g).not.toBeNull();
      // (Bu3SnIPh: only that the I stays on the Sn; ClO2, Br(OH)2: that the halogen is not the atom joined)
      if (!want && label === 'Bu3SnIPh') { const i = find(g, 53); expect(around(g, i)).toEqual(['50']); return; }
      if (!want) { expect([17, 35]).not.toContain(g.atoms[0].z); return; }
      expect(shape(g)).toBe(want);
    });
  }
});

/** Atoms and 1.5 bonds: `atoms` elements, `bonds` pairs of indexes. Returns the atom ids. */
function aromatic(doc: Doc, atoms: number[], bonds: [number, number][], order = 1.5): number[] {
  return doc.edit('draw', () => {
    const ids = atoms.map((z, i) => doc.addAtom(i * 10, (i % 2) * 7, z).id);
    for (const [a, b] of bonds) doc.addBond(ids[a], ids[b], order);
    return ids;
  });
}
const hs = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return implicitHydrogens(a.z, doc.valenceSum(id), a.charge); };
const ring5: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]];
const ring6: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]];
/** Total H worked out on the atoms. */
const totalH = (doc: Doc, ids: number[]) => ids.reduce((s, id) => s + hs(doc, id), 0);

// Formulas from the CRC Handbook of Chemistry and Physics (Physical Constants of Organic
// Compounds) and the NIST Chemistry WebBook: pyrrole C4H5N (1H-pyrrole, the H on N), pyridine
// C5H5N, imidazole C3H4N2, pyrazole C3H4N2, 1H-1,2,3-triazole C2H3N3, 1H-1,2,4-triazole C2H3N3,
// 1H-tetrazole CH2N4, oxazole C3H3NO, thiazole C3H3NS, indole C8H7N, benzimidazole C7H6N2,
// purine C5H4N4, 1-methylpyrrole C5H7N.
describe('the H on a ring N drawn with aromatic bonds', () => {
  it('pyrrole: one H on the N, one on each C (C4H5N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    expect(hs(doc, ids[0])).toBe(1);
    expect(totalH(doc, ids)).toBe(5);
  });

  it('pyridine: no H on the N (C5H5N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6, 6], ring6);
    expect(hs(doc, ids[0])).toBe(0);
    expect(totalH(doc, ids)).toBe(5);
  });

  it('azoles: one N has an H, the pyridine-type N none; oxazole and thiazole have none', () => {
    // [elements round the ring, H in all]
    const cases: [string, number[], number][] = [
      ['imidazole', [7, 6, 7, 6, 6], 4],
      ['pyrazole', [7, 7, 6, 6, 6], 4],
      ['1,2,3-triazole', [7, 7, 7, 6, 6], 3],
      ['1,2,4-triazole', [7, 7, 6, 7, 6], 3],
      ['tetrazole', [7, 7, 7, 7, 6], 2],
      ['oxazole', [8, 6, 7, 6, 6], 3],
      ['thiazole', [16, 6, 7, 6, 6], 3],
    ];
    for (const [name, zs, h] of cases) {
      const doc = new Doc();
      const ids = aromatic(doc, zs, ring5);
      expect(totalH(doc, ids), name).toBe(h);
      const nh = ids.filter((id, i) => zs[i] === 7 && hs(doc, id) === 1);
      expect(nh.length, name).toBe(zs.some((z) => z === 8 || z === 16) ? 0 : 1);
    }
  });

  it('imidazole: the H goes on the N drawn first, and stays there on redraw', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 7, 6, 6], ring5);
    expect([hs(doc, ids[0]), hs(doc, ids[2])]).toEqual([1, 0]);
    expect([hs(doc, ids[0]), hs(doc, ids[2])]).toEqual([1, 0]);
  });

  it('fused systems: indole, benzimidazole and purine have one NH', () => {
    // indole: 0 N1, 1 C2, 2 C3, 3 C3a, 4–7 C4–C7, 8 C7a
    const indole = new Doc();
    const iids = aromatic(indole, [7, 6, 6, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]]);
    expect(hs(indole, iids[0])).toBe(1);
    expect(totalH(indole, iids)).toBe(7);
    // benzimidazole: 0 N1, 1 C2, 2 N3, 3 C3a, 4–7 C4–C7, 8 C7a
    const bzim = new Doc();
    const bids = aromatic(bzim, [7, 6, 7, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]]);
    expect(totalH(bzim, bids)).toBe(6);
    expect([hs(bzim, bids[0]), hs(bzim, bids[2])].sort()).toEqual([0, 1]);
    // purine: 0 N1, 1 C2, 2 N3, 3 C4, 4 C5, 5 C6, 6 N7, 7 C8, 8 N9
    const purine = new Doc();
    const pids = aromatic(purine, [7, 6, 7, 6, 6, 6, 7, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]]);
    expect(totalH(purine, pids)).toBe(4);
    expect(pids.filter((id, i) => [0, 2, 6, 8].includes(i) && hs(purine, id) === 1)).toHaveLength(1);
  });

  // 9H-purine is the tautomer the CRC Handbook and IUPAC (2013, P-25.2.2.4) name; 1H-indazole likewise
  it('purine has its H on N9 and indazole on N1, whatever order they were drawn in', () => {
    const purine = new Doc();
    // 0 N1, 1 C2, 2 N3, 3 C4, 4 C5, 5 C6, 6 N7, 7 C8, 8 N9: N7 drawn before N9
    const pids = aromatic(purine, [7, 6, 7, 6, 6, 6, 7, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]]);
    expect([0, 2, 6, 8].map((i) => hs(purine, pids[i]))).toEqual([0, 0, 0, 1]);
    // indazole: 0 N2 drawn first, 1 N1, 2 C7a, 3–6 C7–C4, 7 C3a, 8 C3
    const indazole = new Doc();
    const zids = aromatic(indazole, [7, 7, 6, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 2], [7, 8], [8, 0]]);
    expect([hs(indazole, zids[0]), hs(indazole, zids[1])]).toEqual([0, 1]);
  });

  it('a file written from the drawing has the H on the same N as the drawing shows', () => {
    for (const [zs, bonds] of [
      [[7, 6, 7, 6, 6], ring5],
      [[7, 6, 7, 6, 6, 6, 7, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]]],
    ] as [number[], [number, number][]][]) {
      const doc = new Doc();
      const ids = aromatic(doc, zs, bonds);
      const all = new Set([...doc.bonds.keys()]);
      const doubles = kekuleDoubles(doc, all, true)!;
      const withDouble = new Set([...doubles].flatMap((b) => [doc.bonds.get(b)!.a1, doc.bonds.get(b)!.a2]));
      for (const id of ids) if (doc.atoms.get(id)!.z === 7) expect(withDouble.has(id), String(id)).toBe(hs(doc, id) === 0);
    }
  });

  // Pyrrole C4H5N 67.09, imidazole C3H4N2 68.08, indole C8H7N 117.15 (CRC Handbook of Chemistry
  // and Physics, Physical Constants of Organic Compounds)
  it('the chemistry engine reads a pyrrole, imidazole and indole drawn with aromatic bonds', () => {
    const cases: [number[], [number, number][], string, number][] = [
      [[7, 6, 6, 6, 6], ring5, 'C4H5N', 67.09],
      [[7, 6, 7, 6, 6], ring5, 'C3H4N2', 68.08],
      [[7, 6, 6, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]], 'C8H7N', 117.15],
    ];
    for (const [zs, bonds, formula, mw] of cases) {
      const doc = new Doc();
      aromatic(doc, zs, bonds);
      const r = engine(doc);
      expect(r, formula).not.toBe('INVALID');
      if (r === 'INVALID') continue;
      expect(r.formula).toBe(formula);
      expect(r.mw).toBeCloseTo(mw, 1);
    }
  });

  // A long strip of fused six-membered rings (an acene) ending in a five-membered ring with one N,
  // as 2H-isoindole ends benzene: an even number of carbons and one N, so the N has the H in
  // every Kekulé structure (as in 2H-isoindole, CRC Handbook C8H7N)
  it('a fused system of thousands of atoms still gives its N the H, quickly and without running out of stack', () => {
    for (const rings of [20, 1600]) {
      const doc = new Doc();
      const n = doc.edit('draw', () => {
        const top: number[] = [], bottom: number[] = [];
        for (let i = 0; i <= 2 * rings; i++) { top.push(doc.addAtom(i * 12, 0).id); bottom.push(doc.addAtom(i * 12, 20).id); }
        for (let i = 0; i < 2 * rings; i++) { doc.addBond(top[i], top[i + 1], 1.5); doc.addBond(bottom[i], bottom[i + 1], 1.5); }
        for (let i = 0; i <= rings; i++) doc.addBond(top[2 * i], bottom[2 * i], 1.5);
        const a = doc.addAtom(rings * 24 + 12, 0).id, b = doc.addAtom(rings * 24 + 12, 20).id, nId = doc.addAtom(rings * 24 + 20, 10, 7).id;
        doc.addBond(top[2 * rings], a, 1.5); doc.addBond(a, nId, 1.5); doc.addBond(nId, b, 1.5); doc.addBond(b, bottom[2 * rings], 1.5);
        return nId;
      });
      const t0 = Date.now();
      expect(hs(doc, n), String(rings)).toBe(1);
      expect(Date.now() - t0).toBeLessThan(10000);
    }
  });

  it('a labeled ring carbon is still a ring carbon: pyridine with a CMe has no NH, pyrrole keeps its NH', () => {
    const py = new Doc();
    const pids = aromatic(py, [7, 6, 6, 6, 6, 6], ring6);
    py.edit('label', () => py.updateAtom(pids[1], { label: 'CMe' }));
    expect(hs(py, pids[0])).toBe(0);
    const pr = new Doc();
    const rids = aromatic(pr, [7, 6, 6, 6, 6], ring5);
    pr.edit('label', () => pr.updateAtom(rids[1], { label: 'CMe' }));
    expect(hs(pr, rids[0])).toBe(1);
  });

  // a nitrite drawn delocalized, O≈N≈O, is an open chain: no H on its N
  it('an N between two aromatic bonds in no ring gets no H', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [8, 7, 8], [[0, 1], [1, 2]]);
    expect(hs(doc, ids[1])).toBe(0);
  });

  /** The chemistry engine's canonical SMILES of the drawing. */
  const smiles = (doc: Doc) => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m && m.is_valid() ? m.get_smiles() : 'INVALID'; } finally { m?.delete(); } };
  const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
  /** The drawing with its atoms added in another order (a rotation of the list), so their ids differ. */
  function shuffled(zs: number[], bonds: [number, number][], shift: number, extra: (doc: Doc, ids: number[]) => void = () => {}): Doc {
    const doc = new Doc();
    doc.edit('draw', () => {
      const ids: number[] = new Array(zs.length);
      for (let k = 0; k < zs.length; k++) { const i = (k + shift) % zs.length; ids[i] = doc.addAtom(i * 10, (i % 2) * 7, zs[i]).id; }
      for (const [a, b] of bonds) doc.addBond(ids[a], ids[b], 1.5);
      extra(doc, ids);
    });
    return doc;
  }

  // 5H-cyclopenta[d]pyridazine C7H6N2 drawn aromatic: seven carbons, so one ring N has the H
  // (by symmetry either); the chemistry engine reads the same molecule whichever atom came first
  it('cyclopenta[d]pyridazine drawn aromatic: one NH, the same whatever order the atoms were drawn in', () => {
    const zs = [7, 6, 6, 6, 6, 7, 6, 6, 6];
    const bonds: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 6], [6, 7], [7, 8], [8, 2]];
    const seen = new Set<string>();
    for (let shift = 0; shift < zs.length; shift++) {
      const doc = shuffled(zs, bonds, shift);
      const ns = [...doc.atoms.values()].filter((a) => a.z === 7);
      expect(ns.filter((a) => hs(doc, a.id) === 1)).toHaveLength(1);
      const all = new Set([...doc.bonds.keys()]);
      const doubles = kekuleDoubles(doc, all, true)!;
      expect(doubles.size).toBe(4);
      seen.add(smiles(doc));
    }
    expect([...seen]).toHaveLength(1);
    expect([...seen][0]).not.toBe('INVALID');
  });

  // 9H-purine, 1H-1,2,4-triazole, 1H-indazole, 1H-benzotriazole (CRC Handbook; IUPAC 2013):
  // the same tautomer whatever order the atoms were drawn in
  it('purine, 1,2,4-triazole, indazole and benzotriazole give the same tautomer in any drawing order', () => {
    const cases: [number[], [number, number][], string][] = [
      [[7, 6, 7, 6, 6, 6, 7, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]], 'c1ncc2nc[nH]c2n1'],
      // 1,2,4-triazole: 0 N1, 1 N2, 2 C3, 3 N4, 4 C5
      [[7, 7, 6, 7, 6], ring5, 'c1nc[nH]n1'],
      [[7, 7, 6, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 2], [7, 8], [8, 0]], 'c1ccc2[nH]ncc2c1'],
      [[7, 7, 6, 6, 6, 6, 6, 6, 7], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 2], [7, 8], [8, 0]], 'c1ccc2[nH]nnc2c1'],
    ];
    for (const [zs, bonds, want] of cases) for (let shift = 0; shift < zs.length; shift++) {
      expect(smiles(shuffled(zs, bonds, shift)), want + ' ' + shift).toBe(canon(want));
    }
  });

  // Lactams drawn with aromatic bonds and a C=O out of the ring keep the NH next to the C=O:
  // guanine C5H5N5O, hypoxanthine C5H4N4O, xanthine C5H4N4O2, 2-benzimidazolinone C7H6N2O,
  // 2-pyridone C5H5NO (CRC Handbook; NIST WebBook); 1,4-dihydropyrrolo[3,2-b]pyrrole C6H6N2;
  // free-base porphine C20H14N4, two NH (CRC Handbook)
  it('lactams, fused pyrroles and porphine drawn with aromatic bonds get the formula they have', () => {
    const exo = (doc: Doc, on: number, z = 8, order = 2) => { const x = doc.addAtom(0, -30, z); doc.addBond(on, x.id, order); };
    // purine numbering: 0 N1, 1 C2, 2 N3, 3 C4, 4 C5, 5 C6, 6 N7, 7 C8, 8 N9
    const purine: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]];
    const pz = [7, 6, 7, 6, 6, 6, 7, 6, 7];
    const cases: [string, Doc, string][] = [
      ['guanine', shuffled(pz, purine, 0, (d, ids) => { exo(d, ids[5]); exo(d, ids[1], 7, 1); }), 'C5H5N5O'],
      ['hypoxanthine', shuffled(pz, purine, 0, (d, ids) => exo(d, ids[5])), 'C5H4N4O'],
      ['xanthine', shuffled(pz, purine, 0, (d, ids) => { exo(d, ids[5]); exo(d, ids[1]); }), 'C5H4N4O2'],
      ['benzimidazolinone', shuffled([7, 6, 7, 6, 6, 6, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 3], [8, 0]], 0, (d, ids) => exo(d, ids[1])), 'C7H6N2O'],
      ['2-pyridone', shuffled([7, 6, 6, 6, 6, 6], ring6, 0, (d, ids) => exo(d, ids[1])), 'C5H5NO'],
    ];
    // pyrrolo[3,2-b]pyrrole: 0 N1, 1 C2, 2 C3, 3 C3a, 4 N4, 5 C5, 6 C6, 7 C6a
    cases.push(['pyrrolopyrrole', shuffled([7, 6, 6, 6, 7, 6, 6, 6], [[0, 1], [1, 2], [2, 3], [3, 7], [7, 0], [3, 4], [4, 5], [5, 6], [6, 7]], 0), 'C6H6N2']);
    // porphine: four pyrroles (N, Ca, Cb, Cb, Ca) joined by four meso C
    const pz2: number[] = [], pb: [number, number][] = [];
    for (let r = 0; r < 4; r++) {
      const o = r * 6;
      pz2.push(7, 6, 6, 6, 6, 6);
      pb.push([o, o + 1], [o + 1, o + 2], [o + 2, o + 3], [o + 3, o + 4], [o + 4, o], [o + 4, o + 5], [o + 5, (o + 7) % 24]);
    }
    for (const shift of [0, 5, 13]) cases.push(['porphine ' + shift, shuffled(pz2, pb, shift), 'C20H14N4']);
    for (const [name, doc, formula] of cases) {
      const r = engine(doc);
      expect(r === 'INVALID' ? r : r.formula, name).toBe(formula);
    }
  });

  // The same lactams (formulas as above, CRC Handbook; NIST WebBook) with the C=O oxygen styled,
  // which keeps "O" as its label: it is still the lactam's C=O.
  it('lactams whose C=O oxygen carries a plain "O" label keep their NH', () => {
    const exo = (doc: Doc, on: number) => { const x = doc.addAtom(0, -30, 8, { label: 'O' }); doc.addBond(on, x.id, 2); };
    const purine: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 3]];
    const pz = [7, 6, 7, 6, 6, 6, 7, 6, 7];
    const cases: [string, Doc, string][] = [
      ['guanine', shuffled(pz, purine, 0, (d, ids) => { exo(d, ids[5]); const n = d.addAtom(0, -30, 7); d.addBond(ids[1], n.id, 1); }), 'C5H5N5O'],
      ['hypoxanthine', shuffled(pz, purine, 0, (d, ids) => exo(d, ids[5])), 'C5H4N4O'],
      ['xanthine', shuffled(pz, purine, 0, (d, ids) => { exo(d, ids[5]); exo(d, ids[1]); }), 'C5H4N4O2'],
      ['2-pyridone', shuffled([7, 6, 6, 6, 6, 6], ring6, 0, (d, ids) => exo(d, ids[1])), 'C5H5NO'],
    ];
    for (const [name, doc, formula] of cases) {
      const r = engine(doc);
      expect(r === 'INVALID' ? r : r.formula, name).toBe(formula);
    }
  });

  it('1-methylpyrrole has no H on its N (C5H7N)', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    doc.edit('me', () => { const c = doc.addAtom(0, -14); doc.addBond(ids[0], c.id, 1); });
    expect(hs(doc, ids[0])).toBe(0);
  });

  it('a hand label wins: imidazole with "NH" written on the other N has no H on the first', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 7, 6, 6], ring5);
    doc.edit('label', () => doc.updateAtom(ids[2], { label: 'NH' }));
    expect(hs(doc, ids[0])).toBe(0);
  });

  it('follows edits and their undo', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    expect(hs(doc, ids[0])).toBe(1);
    doc.edit('me', () => { const c = doc.addAtom(0, -14); doc.addBond(ids[0], c.id, 1); });
    expect(hs(doc, ids[0])).toBe(0);
    doc.undo();
    expect(hs(doc, ids[0])).toBe(1);
  });

  it('Show Explicit Hydrogens puts an H on a pyrrole N drawn with aromatic bonds', () => {
    const doc = new Doc();
    const ids = aromatic(doc, [7, 6, 6, 6, 6], ring5);
    const before = doc.atoms.size;
    doc.edit('h', () => addExplicitHydrogens(doc, [ids[0]]));
    expect(doc.atoms.size - before).toBe(1);
  });
});
