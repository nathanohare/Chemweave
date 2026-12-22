// @vitest-environment jsdom
//
// A 3-D model of a ring drawn with a circle (its bonds aromatic, type 4 in the molfile) and of a label with an
// aromatic ring in it (Ph, Bn, PPh3, py): built with its double bonds and its own hydrogens, not as a saturated
// ring. The atoms are compared with the chemistry engine's (RDKit) reading of the same drawing, and with
// formulas worked out by hand; ring bond lengths with benzene's 1.39 to 1.40 Å (CRC Handbook of Chemistry and
// Physics, "Structure of Free Molecules"), cyclohexane's being 1.53 Å.

import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildModel, drawnMolecule, searchModel, type Model3d } from '../src/chem/model3d-build';
import { buildPose } from '../src/chem/pose3d';
import { moleculeAt } from '../src/chem/torsion-scan';
import { NICKNAMES, labelGraph } from '../src/chem/labels';
import { SYMBOLS } from '../src/chem/elements';
import { toMolfile } from '../src/chem/molfile';
import { gaussianInput } from '../src/chem/qm-input';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { addMolfile } from '../src/io/chem-formats';
import { Doc, type Atom } from '../src/model';
import { molfile3d } from '../src/ui/viewer3d';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); });

/** The molfile the 3-D Model window builds from. */
const input = (doc: Doc) => toMolfile(doc, [...doc.atoms.keys()], '', { coordination: true }).molblock;
/** Element counts, hydrogens included. */
const counts = (zs: number[]) => { const c: Record<string, number> = {}; for (const z of zs.map((z) => SYMBOLS[z]).sort()) c[z] = (c[z] ?? 0) + 1; return c; };
const built = (m: Model3d | null) => m && counts(m.atoms.map((a) => a.z));
/** The same from the engine: heavy atoms and hydrogens of its molfile with hydrogens drawn. */
function engine(molblock: string): Record<string, number> | null {
  const m = RDKit.get_mol(molblock);
  if (!m) return null;
  const full = RDKit.get_mol(m.add_hs());
  const { atoms, defaults } = (() => { const j = JSON.parse(full.get_json()); return { atoms: j.molecules[0].atoms as { z?: number }[], defaults: j.defaults.atom.z as number }; })();
  m.delete(); full.delete();
  return counts(atoms.map((a) => a.z ?? defaults));
}
/** A ring of `n` drawn with a circle, some of its atoms given. */
function circled(n: number, set: Record<number, Partial<Atom>> = {}, fused = false): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const at = (cx: number, k: number, turn: number) => doc.addAtom(cx + 14 * Math.cos(turn + (2 * Math.PI * k) / n), 14 * Math.sin(turn + (2 * Math.PI * k) / n), set[k]?.z ?? 6, set[k] ?? {}).id;
    const a = Array.from({ length: n }, (_, k) => at(0, k, Math.PI / n));
    for (let k = 0; k < n; k++) doc.addBond(a[k], a[(k + 1) % n], 1.5);
    if (fused) {
      // (naphthalene: four more carbons on the bond between the first and last atoms)
      const b = [0, 1, 2, 3].map((k) => doc.addAtom([14, 26, 26, 14][k] + 12, [18, 7, -7, -18][k], 6).id);
      [[a[0], b[0]], [b[0], b[1]], [b[1], b[2]], [b[2], b[3]], [b[3], a[n - 1]]].forEach(([p, q]) => doc.addBond(p, q, 1.5));
    }
  });
  return doc;
}
function labelled(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => { doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(14, 0, 6, { label }).id, 1); });
  return doc;
}
const distance = (m: Model3d, b: { a: number; b: number }) => Math.hypot(...[0, 1, 2].map((k) => m.conformers[0].xyz[3 * b.a + k] - m.conformers[0].xyz[3 * b.b + k]));

describe('a ring drawn with a circle, in 3-D', () => {
  // (formulas by hand: benzene C6H6, pyridine C5H5N, pyrrole C4H5N, N-methylpyrrole C5H7N, furan C4H4O, thiophene
  // C4H4S, imidazole C3H4N2, naphthalene C10H8, cyclopentadienide C5H5−, tropylium C7H7+, pyridinium C5H6N+, pyrylium C5H5O+)
  const RINGS: [string, () => Doc, Record<string, number>][] = [
    ['benzene', () => circled(6), { C: 6, H: 6 }], ['pyridine', () => circled(6, { 0: { z: 7 } }), { C: 5, H: 5, N: 1 }],
    ['pyridine with its N typed', () => circled(6, { 0: { z: 7, label: 'N' } }), { C: 5, H: 5, N: 1 }], ['pyrrole', () => circled(5, { 0: { z: 7, label: 'NH' } }), { C: 4, H: 5, N: 1 }],
    ['N-methylpyrrole', () => circled(5, { 0: { z: 7, label: 'NMe' } }), { C: 5, H: 7, N: 1 }], ['furan', () => circled(5, { 0: { z: 8 } }), { C: 4, H: 4, O: 1 }],
    ['thiophene', () => circled(5, { 0: { z: 16 } }), { C: 4, H: 4, S: 1 }], ['imidazole', () => circled(5, { 0: { z: 7, label: 'NH' }, 2: { z: 7 } }), { C: 3, H: 4, N: 2 }],
    ['naphthalene', () => circled(6, {}, true), { C: 10, H: 8 }], ['cyclopentadienide', () => circled(5, { 0: { charge: -1 } }), { C: 5, H: 5 }],
    ['tropylium', () => circled(7, { 0: { charge: 1 } }), { C: 7, H: 7 }], ['pyridinium', () => circled(6, { 0: { z: 7, label: 'NH', charge: 1 } }), { C: 5, H: 6, N: 1 }],
    ['pyrylium', () => circled(6, { 0: { z: 8, charge: 1 } }), { C: 5, H: 5, O: 1 }],
    ["benzene's radical cation", () => circled(6, { 0: { charge: 1, radical: 'doublet' } }), { C: 6, H: 6 }], ["naphthalene's radical anion", () => circled(6, { 1: { charge: -1, radical: 'doublet' } }, true), { C: 10, H: 8 }],
  ];
  it.each(RINGS)('%s has its own hydrogens, built and searched', (_name, doc, formula) => {
    const mb = input(doc());
    expect(built(buildModel(mb, 1, 1))).toEqual(formula);
    expect(built(searchModel(mb, { starts: 2, window: 10, rmsd: 0.5 }))).toEqual(formula);
  });

  it('benzene is flat with bonds of 1.40 Å, and so in the files and the drawing turned in 3-D', () => {
    const mb = input(circled(6)), m = buildModel(mb, 1, 1)!;
    expect(mb).toMatch(/^ {2}1 {2}2 {2}4/m);
    const ring = m.bonds.filter((b) => b.a < 6 && b.b < 6);
    expect(ring).toHaveLength(6);
    for (const b of ring) expect(Math.abs(distance(m, b) - 1.395)).toBeLessThan(0.02);
    // (no source needed: benzene)
    const back = RDKit.get_mol(molfile3d(m, 0), JSON.stringify({ removeHs: true }));
    expect(back.get_smiles()).toBe('c1ccccc1');
    back.delete();
    // (twelve atoms in the Gaussian input, C6H6)
    expect(gaussianInput(m, 0, { method: 'B3LYP', basis: '6-31G(d)', job: 'opt' } as never).match(/^\s*[CH]\s+-?\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+/gm)).toHaveLength(12);
    expect(moleculeAt(mb, m.conformers[0].xyz)?.getAllAtoms()).toBe(12);
    expect(buildPose(mb, { xy: [], wedges: [], near: [], far: [] }, 14)).toBeTruthy();
  });

  it('a pattern no ring can have is not built as a saturated ring', () => {
    // (no source needed: five carbons of a neutral ring can't each have one double bond)
    const five = ['', '', '', '  5  5  0  0  0  0  0  0  0  0999 V2000', ...[0, 1, 2, 3, 4].map((k) => `${Math.cos(k * 1.2566).toFixed(4).padStart(10)}${Math.sin(k * 1.2566).toFixed(4).padStart(10)}    0.0000 C   0  0`), ...[1, 2, 3, 4, 5].map((k) => `${String(k).padStart(3)}${String((k % 5) + 1).padStart(3)}  4  0`), 'M  END', ''].join('\n');
    expect(buildModel(five, 1, 1)).toBeNull();
  });
});

describe('a label with an aromatic ring, in 3-D', () => {
  it('Ph, Bn, OPh, NPh2 and PPh3 have their hydrogens', () => {
    // (toluene C7H8, ethylbenzene C8H10, anisole C7H8O, methyldiphenylamine C13H13N; triphenylphosphine on a methyl as a
    // methyltriphenylphosphonium is C19H18P+)
    for (const [label, formula] of [['Ph', { C: 7, H: 8 }], ['Bn', { C: 8, H: 10 }], ['OPh', { C: 7, H: 8, O: 1 }], ['NPh2', { C: 13, H: 13, N: 1 }]] as const) expect([label, built(buildModel(input(labelled(label)), 1, 1))]).toEqual([label, formula]);
    const doc = labelled('PPh3');
    doc.edit('c', () => { doc.updateAtom([...doc.atoms.values()].find((a) => a.label)!.id, { charge: 1 }); });
    expect(built(buildModel(input(doc), 1, 1))).toEqual({ C: 19, H: 18, P: 1 });
  });
  it('every abbreviation with an aromatic ring has the atoms the engine reads', () => {
    const wrong: unknown[] = [];
    let checked = 0;
    for (const label of Object.keys(NICKNAMES)) {
      const g = labelGraph(label, 1);
      if (!g?.bonds.some((b) => b.order === 1.5)) continue;
      const mb = input(labelled(label)), want = engine(mb);
      if (!want) continue;
      checked++;
      // (the molecule the model is built from, hydrogens added: a shape for each of them takes minutes)
      const mol = drawnMolecule(mb);
      mol.addImplicitHydrogens();
      const got = counts(Array.from({ length: mol.getAllAtoms() }, (_, i) => mol.getAtomicNo(i)));
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push([label, got, want]);
    }
    expect(checked).toBeGreaterThan(50);
    expect(wrong).toEqual([]);
  });
});

describe('a metal and its ligands, in 3-D', () => {
  /** Coordination bonds (order 0) and ordinary bonds of the metal. */
  const metalBonds = (m: Model3d, z: number) => { const mine = m.bonds.filter((b) => m.atoms[b.a].z === z || m.atoms[b.b].z === z); return [mine.filter((b) => b.order === 0).length, mine.filter((b) => b.order > 0).length]; };
  // (formulas as the labels are written; each CO, NH3 and phosphine is one coordination bond)
  it.each([
    ['Ni(CO)4', 28, { C: 4, Ni: 1, O: 4 }, [4, 0]], ['Fe(CO)5', 26, { C: 5, Fe: 1, O: 5 }, [5, 0]], ['Cr(CO)6', 24, { C: 6, Cr: 1, O: 6 }, [6, 0]],
    ['PtCl2(NH3)2', 78, { Cl: 2, H: 6, N: 2, Pt: 1 }, [2, 2]], ['PdCl2(PMe3)2', 46, { C: 6, Cl: 2, H: 18, P: 2, Pd: 1 }, [2, 2]],
  ] as const)('%s typed as one label is one complex, its ligands on the metal', (label, z, formula, bonds) => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, 6, { label }); });
    const m = buildModel(input(doc), 1, 1)!;
    expect(built(m)).toEqual(formula);
    expect(metalBonds(m, z)).toEqual(bonds);
  });
  it('a label with ligands of its own on a carbon keeps them on its metal too', () => {
    const m = buildModel(input(labelled('Mn(CO)5')), 1, 1)!;
    expect(built(m)).toEqual({ C: 6, H: 3, Mn: 1, O: 5 });
    expect(metalBonds(m, 25)).toEqual([5, 1]);
  });

  // (formulas by hand: THF C4H8O, dimethyl ether C2H6O. A lithium cation, a magnesium dication and lead(II) or tin(II)
  // chloride have no unpaired electron)
  it.each([
    ['[Li+]<-O1CCCC1', 3, { C: 4, H: 8, Li: 1, O: 1 }], ['[Na+]<-O(C)C', 11, { C: 2, H: 6, Na: 1, O: 1 }],
    ['O->[Mg+2]<-O', 12, { H: 4, Mg: 1, O: 2 }], ['C1CCCO1->[Pb](Cl)Cl', 82, { C: 4, Cl: 2, H: 8, O: 1, Pb: 1 }],
    ['C1CCCO1->[Sn](Cl)Cl', 50, { C: 4, Cl: 2, H: 8, O: 1, Sn: 1 }],
  ] as const)('%s pasted has no radical or hydrogen the donor\'s pair made up', (smiles, z, formula) => {
    const doc = new Doc();
    doc.edit('d', () => { addMolfile(doc, smilesMolblock(RDKit, smiles)!, 0, 0); });
    expect([...doc.atoms.values()].find((a) => a.z === z)!.radical).toBeUndefined();
    const m = buildModel(input(doc), 1, 1);
    expect(built(m)).toEqual(formula);
  });
});
