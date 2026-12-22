// @vitest-environment jsdom
//
// 3-D Model on rings drawn with a circle that no double bonds fit, on circled pyrroles whose nitrogen is typed with
// its metal (NLi, NMgBr), and on aryl esters with a symmetric ring. Formulas worked out by hand.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Molecule, Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SYMBOLS } from '../src/chem/elements';
import { buildModel, drawnMolecule, searchModel, shapesOf } from '../src/chem/model3d-build';
import { buildPose } from '../src/chem/pose3d';
import { moleculeAt } from '../src/chem/torsion-scan';
import { toMolfile } from '../src/chem/molfile';
import { partAromatic } from '../src/chem/warnings';
import { Doc, type Atom } from '../src/model';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); });
const input = (doc: Doc, coordination = true) => toMolfile(doc, [...doc.atoms.keys()], '', { coordination }).molblock;
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); const out = m?.get_smiles() ?? null; m?.delete(); return out; };
const built = (mb: string) => { const m = buildModel(mb, 1, 1); if (!m) return null; const c: Record<string, number> = {}; for (const a of m.atoms) c[SYMBOLS[a.z]] = (c[SYMBOLS[a.z]] ?? 0) + 1; return c; };
/** A ring of 1½ bonds, with its circle or as the plain lines of some old files. */
function ring(n: number, set: Record<number, Partial<Atom>>, circle = true): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = Array.from({ length: n }, (_, k) => doc.addAtom(14 * Math.cos((2 * Math.PI * k) / n), 14 * Math.sin((2 * Math.PI * k) / n), set[k]?.z ?? 6, set[k] ?? {}).id);
    a.forEach((id, k) => { const b = doc.addBond(id, a[(k + 1) % n], 1.5)!; if (circle) doc.updateBond(b.id, { circle: true }); });
  });
  return doc;
}
const NMe = { z: 7, label: 'NMe' };

describe('a ring drawn with a circle', () => {
  it('that no double bonds fit has a message instead of the saturated ring\'s model', () => {
    const says = (doc: Doc) => [...partAromatic(doc, doc.bonds.values()).values()];
    // no source needed: five or seven neutral CH, and N,N'-dimethylimidazole less its charge, have an odd electron count
    for (const doc of [ring(5, {}), ring(7, {}), ring(5, { 0: NMe, 2: NMe })]) expect(says(doc)[0]).toMatch(/^This ring is drawn aromatic but counts as single bonds/);
    // (with its charge, or a metal's line to each of its carbons, it has a model as before)
    const cp = ring(5, { 0: { charge: -1 } }), tl = ring(5, {});
    tl.edit('Tl', () => { const m = tl.addAtom(0, 30, 81).id; for (const a of [...tl.atoms.keys()]) if (a !== m) tl.addBond(m, a, 1); });
    expect([says(cp), built(input(cp))]).toEqual([[], { C: 5, H: 5 }]);
    expect([says(tl), built(input(tl))]).toEqual([[], { C: 5, H: 5, Tl: 1 }]);
    const main = readFileSync('src/main.ts', 'utf8'), body = main.slice(main.indexOf('async function show3dModel()'));
    expect(body.indexOf('partAromatic(doc,')).toBeGreaterThan(0);
    expect(body.indexOf('partAromatic(doc,')).toBeLessThan(body.indexOf('model3d.build('));
  });

  it('keeps the metal bonded to the nitrogen of a pyrrole typed NLi, NNa, NK or NMgBr', () => {
    // (N-lithiopyrrole C4H4LiN and the others)
    for (const [label, smiles, formula] of [['NLi', '[Li]n1cccc1', { Li: 1 }], ['NNa', '[Na]n1cccc1', { Na: 1 }], ['NK', '[K]n1cccc1', { K: 1 }], ['NMgBr', 'Br[Mg]n1cccc1', { Mg: 1, Br: 1 }]] as const) {
      const doc = ring(5, { 0: { z: 7, label } });
      expect([label, canon(input(doc, false))]).toEqual([label, canon(smiles)]);
      expect([label, built(input(doc))]).toEqual([label, { C: 4, H: 4, N: 1, ...formula }]);
    }
    // (and drawn as two atoms, with the N typed or not)
    const drawn = (n: number, nitrogen: Partial<Atom>, z: number) => { const doc = ring(n, { 0: nitrogen }); doc.edit('m', () => doc.addBond([...doc.atoms.keys()][0], doc.addAtom(30, 0, z).id, 1)); return canon(input(doc, false)); };
    // no source needed: N-lithiopyrrole as above, and pyridine giving palladium its lone pair
    for (const nitrogen of [{ z: 7 }, { z: 7, label: 'N' }]) expect([drawn(5, nitrogen, 3), drawn(6, nitrogen, 46)]).toEqual([canon('[Li]n1cccc1'), canon('[Pd]<-n1ccccc1')]);
    // (a six-membered ring whose N has a metal typed on it has no double bonds that fit: it gets the message)
    const six = ring(6, { 0: { z: 7, label: 'NLi' } });
    expect(partAromatic(six, six.bonds.values()).size).toBeGreaterThan(0);
  });
});

describe('an aryl ester', () => {
  // (phenyl acetate C8H8O2, phenyl benzoate C13H10O2, p-tolyl acetate C9H10O2, diphenyl carbonate C13H10O3)
  const ESTERS: [string, Record<string, number>][] = [['CC(=O)Oc1ccccc1', { C: 8, H: 8, O: 2 }], ['O=C(Oc1ccccc1)c1ccccc1', { C: 13, H: 10, O: 2 }],
    ['CC(=O)Oc1ccc(C)cc1', { C: 9, H: 10, O: 2 }], ['O=C(Oc1ccccc1)Oc1ccccc1', { C: 13, H: 10, O: 3 }]];
  const block = (s: string): string => { const m = RDKit.get_mol(s); const b = m.get_molblock(); m.delete(); return b; };
  it('with a symmetric ring has a 3-D shape, in every window that builds one', () => {
    for (const [smiles, formula] of ESTERS) {
      const mb = block(smiles), m = buildModel(mb, 1, 1);
      expect([smiles, built(mb)]).toEqual([smiles, formula]);
      expect(searchModel(mb, { starts: 4, window: 10, rmsd: 0.5 })?.conformers.length, smiles).toBeGreaterThan(0);
      expect(moleculeAt(mb, m!.conformers[0].xyz)?.getAllAtoms()).toBe(m!.atoms.length);
      expect(buildPose(mb, { xy: [], wedges: [], near: [], far: [] }, 14)).not.toMatchObject({ problem: 'build' });
    }
  });
  it('keeps its own isotopes and no others', () => {
    for (const s of ['CC(=O)Oc1ccccc1', 'CC(=O)Oc1cc[13cH]cc1']) {
      const shape = shapesOf(drawnMolecule(block(s)), 1)!()!;
      const marked = Array.from({ length: shape.getAllAtoms() }, (_, i) => shape.getAtomMass(i)).filter(Boolean);
      expect([s, marked]).toEqual([s, s.includes('13') ? [13] : []]);
    }
    expect(Molecule.fromSmiles('C').getAtomMass(0)).toBe(0);
  });
});
