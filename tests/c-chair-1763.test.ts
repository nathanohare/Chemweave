// @vitest-environment jsdom
//
// A chair read from its shape on the page alone (no depths: made with Flatten, or from a file without
// them) stays the same molecule when it is turned on the page (coordinators #1763).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { rotation, snapshot, transform } from '../src/editor/arrange';
import { flatten } from '../src/editor/perspective';
import { plainMeasure } from '../src/chem/reaction';
import { toMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };

// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';
/** The pyranose chairs of the template library, each as it reads before it is turned. */
const SUGARS = ['b-glc-chair', 'a-glc-chair', 'b-gal-chair', 'b-man-chair'];

function chair(id: string, flipped = false): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength));
    const got = viewRingOf(doc, doc.atoms.keys());
    if (flipped && 'ring' in got) stepRing(doc, got.ring, 'flip');
  });
  doc.edit('Flatten', () => flatten(doc, doc.atoms.keys()));
  return doc;
}
const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const turn = (doc: Doc, deg: number) => { const snap = snapshot(doc, all(doc), plainMeasure(doc)); doc.edit('Rotate', () => transform(doc, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false)); };

describe('a chair with no depths turned on the page', () => {
  it('stays the same molecule at every angle', () => {
    const wrong: string[] = [];
    expect(smilesOf(chair('b-glc-chair'))).toBe(canonical(BETA_GLUCOSE));
    for (const id of SUGARS) for (const flipped of [false, true]) for (let deg = 15; deg < 360; deg += 15) {
      const doc = chair(id, flipped), was = smilesOf(doc);
      expect([...doc.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
      turn(doc, deg);
      if (smilesOf(doc) !== was) wrong.push(`${id} ${flipped ? 'flipped ' : ''}${deg}`);
    }
    expect(wrong).toEqual([]);
  });

  it('stays the same molecule turned a step at a time, and as it is dragged round', () => {
    const steps = chair('b-glc-chair');
    for (let k = 1; k <= 12; k++) { turn(steps, 30); expect(smilesOf(steps), `${30 * k}°`).toBe(canonical(BETA_GLUCOSE)); }
    // (a drag turns the drawing as it was at its start, again and again)
    const drag = chair('b-glc-chair'), snap = snapshot(drag, all(drag), plainMeasure(drag));
    drag.begin('Rotate');
    for (const deg of [40, 95, 130, 180, 260, 300, 20]) {
      transform(drag, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false);
      expect(smilesOf(drag), `${deg}°`).toBe(canonical(BETA_GLUCOSE));
    }
    drag.commit();
  });

  it('is as it was after one Undo', () => {
    const doc = chair('b-glc-chair'), before = JSON.stringify([...doc.atoms.values()]);
    turn(doc, 180);
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    doc.undo();
    expect(JSON.stringify([...doc.atoms.values()])).toBe(before);
  });

  it('gets no depths where it reads the same, or shows no configuration', () => {
    const near = chair('b-glc-chair');
    turn(near, 30);
    expect([...near.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
    const plain = new Doc();
    plain.bulk(() => placeTemplate(plain, templateById('chair')!, freePlacement({ x: 200, y: 200 }, plain.style.bondLength)));
    plain.edit('Flatten', () => flatten(plain, plain.atoms.keys()));
    turn(plain, 180);
    expect([...plain.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
  });
});
