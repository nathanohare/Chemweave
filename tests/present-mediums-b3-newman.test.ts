// @vitest-environment jsdom
//
// A Newman projection on a slide keeps its link through a PowerPoint file (coordinators #153): its
// link names the atoms by the ids they are saved with, which they get back on reading, so moving
// the structure afterwards is not taken for a change that resets the chosen conformer. (A guard:
// the round trip already worked when this was checked.)
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { searchModel } from '../src/chem/model3d-build';
import { newmanConformers } from '../src/chem/newman';
import { NEWMAN_LOOK, putMark, putNewman, refitNewman, structureKey, type NewmanData } from '../src/design/newman';
import { plainMeasure } from '../src/chem/reaction';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  // a structure's picture (its drawing goes beside it in the file)
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const xs = pts.map((a) => a.x), ys = pts.map((a) => a.y);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: { x1: Math.min(...xs) - 5, y1: Math.min(...ys) - 5, x2: Math.max(...xs) + 5, y2: Math.max(...ys) + 5 } };
  },
  async svgToPng() { return PNG; },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

describe('a Newman projection through a PowerPoint file (coordinators #153)', () => {
  it('keeps its link to the structure, so moving the structure leaves it as it is', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    // butane, and its most stable projection down C2-C3 beside it, linked
    const m = RDKit.get_mol('CCCC');
    host.edit('Butane', () => addMolfile(host, m.get_molblock(), 200, 200));
    m.delete();
    const ex = toMolfile(host, host.atoms.keys());
    const model = searchModel(ex.molblock, { starts: 40, window: 6, rmsd: 0.3 })!;
    const ids = [...host.atoms.keys()];
    const [front, back] = [ex.map[1], ex.map[2]];
    const pic = newmanConformers(model, model.conformers, 1, 2)[0];
    const nd: NewmanData = { kind: 'newman', front: pic.view.front, back: pic.view.back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front, back, key: structureKey(host, ids) } };
    host.edit('Newman', () => {
      nd.mark = putMark(host, nd, '#1a56db');
      putNewman(host, plainMeasure(host), nd, { x: 500, y: 200 });
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
    const got = readPptx(bytes);
    const doc = new Doc();
    doc.restoreContents(got.slides[0].contents);
    const shape = [...doc.shapes.values()].find((s) => s.newman?.link);
    expect(shape).toBeTruthy();
    const link = shape!.newman!.link!;
    expect(link.key).toBe(structureKey(doc, doc.fragmentOf(link.front)));
    // the structure moved: nothing to work out again
    let stale: number[] = [];
    doc.edit('Move', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x + 30, y: a.y }); });
    doc.edit('check', () => { stale = refitNewman(doc, new Map([...doc.atoms.keys()].map((id) => ['a' + id, null]))); });
    expect(stale).toEqual([]);
  }, 60000);
});
