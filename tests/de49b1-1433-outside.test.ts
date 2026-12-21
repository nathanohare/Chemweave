// @vitest-environment jsdom
//
// A chair drawn by its shape alone (no depths) and turned exactly a quarter turn on the page fits
// its mirror image turned a quarter turn the other way just as well. Which of the two was read
// hung on which ring atom the fits were tried from, that is on the atoms' numbering, so the same
// drawing could read as β-D-glucose or as its mirror image (outside review of PR 1309).
//
// The drawing: β-D-glucopyranose ⁴C₁ as the app's chair template, its depths taken away, as
// another program's file gives it. The configuration it must read as when turned a quarter turn
// the positive way, as the same chair turned a little less does: β-D-glucopyranose as PubChem
// lists it (CID 64689).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc) => { const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

/** The β-D-glucose chair turned `deg` degrees, its atoms made in the order k·stride (mod n). */
function chair(deg: number, stride: number): Doc {
  const drawn = new Doc();
  drawn.bulk(() => {
    placeTemplate(drawn, templateById('b-glc-chair')!, freePlacement({ x: 0, y: 0 }, drawn.style.bondLength, (deg * Math.PI) / 180));
    for (const a of drawn.atoms.values()) drawn.updateAtom(a.id, { depth: undefined });
  });
  const atoms = [...drawn.atoms.values()];
  const order = atoms.map((_, k) => (k * stride) % atoms.length);
  expect(new Set(order).size).toBe(atoms.length);
  const doc = new Doc();
  const id = new Map<number, number>();
  doc.bulk(() => {
    for (const k of order) { const { id: was, ...a } = atoms[k]; id.set(was, doc.addAtom(a.x, a.y, a.z, a).id); }
    for (const b of drawn.bonds.values()) doc.addBond(id.get(b.a1)!, id.get(b.a2)!, b.order, b.display);
  });
  return doc;
}

const STRIDES = [1, 5, 7, 11, 13];

describe('a chair drawn by its shape alone, turned exactly a quarter turn', () => {
  it('reads as the same configuration whatever its atoms are numbered', () => {
    for (const deg of [90, -90, 270]) {
      const got = new Set(STRIDES.map((s) => smilesOf(chair(deg, s))));
      expect(got.size, `${deg}°`).toBe(1);
      expect([...got][0]).toContain('@');
    }
  });

  it('turned the positive way, reads as the β-D-glucose it reads as turned a little less', () => {
    for (const s of STRIDES) {
      expect(smilesOf(chair(89, s))).toBe(canon(BETA_GLUCOSE));
      expect(smilesOf(chair(90, s)), `stride ${s}`).toBe(canon(BETA_GLUCOSE));
    }
  });
});
