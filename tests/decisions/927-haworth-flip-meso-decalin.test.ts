// @vitest-environment jsdom
// Decision (follow-ups of #927, the maintainer 2026-12-20):
// a. Flip Horizontal or Vertical, Preserve Stereochemistry keeps a Haworth ring's bold front edge
//    bold (it is perspective, not stereo); the ring's groups go to the other face instead, so each
//    stereocenter keeps its configuration.
// b. The bicyclic decalin and hydrindane templates, drawn as chairs fused cis, are named cis, and
//    trans-fused ones are offered beside them.
// c. A plain Flip of a structure that is its own mirror image (a meso compound) says nothing of
//    the enantiomer; a chiral one still gets the note.
// meso-tartaric acid: PubChem CID 447315 ((2R,3S)-2,3-dihydroxybutanedioic acid).
import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../../src/model';
import { templateById, placeTemplate, freePlacement } from '../../src/chem/templates';
import { addMolfile } from '../../src/io/chem-formats';
import { Editor } from '../../src/editor/editor';
import { Renderer } from '../../src/render/renderer';
import { plainMeasure } from '../../src/chem/reaction';
import { flipMadeOtherMolecule, flipMolfile } from '../../src/chem/flip-mirror';

window.requestAnimationFrame = () => 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const molSmiles = async (mb: string) => { const m = RDKit.get_mol(mb); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  ed.sel.atoms = new Set(doc.atoms.keys());
  ed.sel.bonds = new Set(doc.bonds.keys());
  return ed;
}

describe('decision: Haworth flips keep the bold edge, cis and trans decalin templates, no enantiomer note for a meso flip', () => {
  it('keeps a Haworth ring\'s bold front edge through Flip, Preserve Stereochemistry', () => {
    for (const axis of ['h', 'v'] as const) {
      const doc = new Doc();
      doc.bulk(() => placeTemplate(doc, templateById('b-glc')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
      const bold = [...doc.bonds.values()].filter((b) => b.display === 'bold').map((b) => b.id);
      editorOf(doc).flip(axis, true);
      expect([...doc.bonds.values()].filter((b) => b.display === 'bold').map((b) => b.id)).toEqual(bold);
      expect([...doc.bonds.values()].some((b) => b.display === 'hash')).toBe(false);
    }
  });
  it('names the bicyclic decalin and hydrindane cis, with trans ones beside them', () => {
    expect(templateById('bicyclo440')!.name).toMatch(/^cis-/);
    expect(templateById('bicyclo430')!.name).toMatch(/^cis-/);
    expect(templateById('bicyclo440-trans')!.name).toMatch(/^trans-.*trans-decalin/);
    expect(templateById('bicyclo430-trans')!.name).toMatch(/^trans-.*trans-hydrindane/);
  });
  it('reads a flipped meso compound as the same molecule, so no enantiomer note', async () => {
    const m = RDKit.get_mol('[C@@H]([C@@H](C(=O)O)O)(C(=O)O)O');
    m.set_new_coords(true);
    const doc = new Doc();
    doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
    m.delete();
    const ids = [...doc.atoms.keys()];
    const before = flipMolfile(doc, ids);
    expect(editorOf(doc).flip('h')).toBe('stereo');
    expect(await flipMadeOtherMolecule(before, flipMolfile(doc, ids), molSmiles)).toBe(false);
  });
});
