// @vitest-environment jsdom
//
// Outside review, batch C: Flip, Preserve Stereochemistry with only an auto-fit frame selected
// flips the structure inside the frame too, so its wedges and hashes must swap as well: the
// molecule stays the same. L-alanine, PubChem CID 5950 (isomeric SMILES as PubChem lists it).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { frameAround } from '../src/editor/frames';
import type { Selection } from '../src/editor/arrange';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const L_ALANINE = 'C[C@@H](C(=O)O)N';
const smilesOf = (doc: Doc) => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };

function framedAlanine(): { doc: Doc; ed: Editor; frame: number } {
  const m = RDKit.get_mol(L_ALANINE);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  const all: Selection = { atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  let frame = 0;
  doc.edit('Add Frame', () => { frame = doc.addShape(frameAround(doc, all, pm, 5)!).id; });
  return { doc, ed, frame };
}

describe('Flip, Preserve Stereochemistry with an auto-fit frame selected', () => {
  for (const axis of ['h', 'v'] as const) {
    it(`flip ${axis}: the structure inside the frame is the same molecule`, () => {
      const { doc, ed, frame } = framedAlanine();
      const want = canonical(L_ALANINE);
      expect(smilesOf(doc)).toBe(want);
      ed.clearSelection();
      ed.sel.shapes.add(frame);
      const before = [...doc.atoms.values()].map((a) => a.x + a.y);
      expect(ed.flip(axis, true)).toBe(true);
      // (the atoms did move: the frame's contents were flipped)
      expect([...doc.atoms.values()].map((a) => a.x + a.y)).not.toEqual(before);
      expect(smilesOf(doc)).toBe(want);
      // one undo puts it all back
      doc.undo();
      expect([...doc.atoms.values()].map((a) => a.x + a.y)).toEqual(before);
    });
  }
  it('a plain flip of the frame makes the mirror image, and says so', () => {
    const { doc, ed, frame } = framedAlanine();
    ed.clearSelection();
    ed.sel.shapes.add(frame);
    expect(ed.flip('h')).toBe('stereo');
    expect(smilesOf(doc)).toBe(canonical('C[C@H](C(=O)O)N'));
  });
});
