// @vitest-environment jsdom
//
// Showing the hydrogens of rings drawn in perspective keeps the molecule: on a chair or boat turned on the page, on a ring
// made a chair once its hydrogens are drawn, and on fused and bridged rings shown by their depths.
// no source needed: each InChI is compared with the one of the same drawing before the command.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { canMarkH } from '../src/chem/hydrogens';
import { Renderer } from '../src/render/renderer';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

function editorOf(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  ed.selectAll();
  return ed;
}
const drawn = async (smiles: string) => (await drawingOfMany([{ text: smiles, kind: 'smiles' }])).doc;
const template = (id: string) => { const doc = new Doc(); doc.edit('Template', () => { placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, 14.4)); }); return doc; };
const inchi = async (doc: Doc) => (await structures(doc)).map((x) => x.inchi).join('\n');
const showHydrogens = (ed: Editor) => { ed.selectAll(); ed.toggleHydrogens(); };
const hydrogens = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.z === 1);

const GLUCOSE = 'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O';

describe('hydrogens drawn on a chair that was rotated', () => {
  for (const [name, smiles] of [['glucose', GLUCOSE], ['trans-1,2-dimethylcyclohexane', 'C[C@@H]1CCCC[C@H]1C'], ['1-tert-butyl-4-methylcyclohexan-4-ol', 'C[C@]1(O)CC[C@@H](C(C)(C)C)CC1']] as const) {
    it(`keep ${name} the same molecule`, async () => {
      for (const deg of [37, 75, -60]) {
        const doc = await drawn(smiles), before = await inchi(doc), ed = editorOf(doc);
        ed.ringStep('chair');
        ed.ringStep('flip');
        ed.rotateBy(deg);
        showHydrogens(ed);
        expect(hydrogens(doc).length, String(deg)).toBeGreaterThan(10);
        expect(await inchi(doc), String(deg)).toBe(before);
      }
    });
  }

  it('stand on the axial and equatorial bonds of cyclohexane, each a bond of its own', async () => {
    const doc = await drawn('C1CCCCC1'), ed = editorOf(doc);
    ed.ringStep('chair');
    showHydrogens(ed);
    const ring = [...doc.atoms.values()].filter((a) => a.z === 6);
    // (six straight up or down the page, as axial bonds are drawn: a half each way)
    const ways = ring.flatMap((a) => doc.neighbors(a.id).filter((h) => h.z === 1).map((h) => ({ dx: h.x - a.x, dy: h.y - a.y })));
    const axial = ways.filter((w) => Math.abs(w.dx) < 0.1 * Math.abs(w.dy));
    expect(ways).toHaveLength(12);
    expect(axial.filter((w) => w.dy < 0)).toHaveLength(3);
    expect(axial.filter((w) => w.dy > 0)).toHaveLength(3);
  });
});

describe('a ring made a chair once its hydrogens are drawn', () => {
  it('keeps a center whose wedge is on a ring bond and whose hydrogen is drawn into the ring', async () => {
    const doc = await drawn('C[C@@H](O)[C@H]1CC[C@@H](/C=C/C)CC1'), before = await inchi(doc), ed = editorOf(doc);
    showHydrogens(ed);
    expect(await inchi(doc)).toBe(before);
    ed.selectAll();
    ed.ringStep('chair');
    expect(await inchi(doc)).toBe(before);
    doc.undo();
    expect(await inchi(doc)).toBe(before);
  });
});

describe('hydrogens drawn on fused and bridged rings in perspective', () => {
  for (const id of ['trans-decalin', 'cis-decalin', 'steroid-5a', 'steroid-5b', 'camphor', 'tropane', 'pinane']) {
    it(`keep the configuration of ${id}`, async () => {
      const doc = template(id), before = await inchi(doc), ed = editorOf(doc);
      expect(before).toContain('/t');
      showHydrogens(ed);
      expect(hydrogens(doc).length).toBeGreaterThan(9);
      expect(await inchi(doc)).toBe(before);
      // (and rotated on the page, then hidden again)
      ed.selectAll();
      ed.rotateBy(37);
      showHydrogens(ed);
      expect(await inchi(doc)).toBe(before);
    });
  }

  it('stay beside their carbons on a chair turned in 3-D', async () => {
    const doc = await drawn('C1CCCCC1'), ed = editorOf(doc);
    ed.ringStep('chair');
    ed.selectAll();
    await ed.turnSelectionBy(60, 0, 0, true);
    showHydrogens(ed);
    expect(hydrogens(doc)).toHaveLength(12);
    for (const h of hydrogens(doc)) {
      const c = doc.neighbors(h.id)[0];
      expect(Math.hypot(h.x - c.x, h.y - c.y)).toBeGreaterThan(0.44 * 14.4);
    }
  });

  it('turn in 3-D with a cis-decalin turned once before', async () => {
    const doc = template('cis-decalin'), before = await inchi(doc), ed = editorOf(doc);
    await ed.turnSelectionBy(30, 0, 0, true);
    showHydrogens(ed);
    expect(hydrogens(doc).every((h) => h.depth !== undefined)).toBe(true);
    ed.selectAll();
    await ed.turnSelectionBy(-30, 25, 0, true);
    expect(await inchi(doc)).toBe(before);
  });
});

describe('a chair that says nothing of a center', () => {
  for (const [name, smiles] of [['1,4-dimethylcyclohexane', 'CC1CCC(C)CC1'], ['1-methyl-4-vinylcyclohexane', 'C=CC1CCC(C)CC1'], ['menthol with one center open', 'CC(C)[C@@H]1CCC(C)C[C@H]1O']] as const) {
    it(`says nothing of it once the hydrogens of ${name} are drawn`, async () => {
      for (const view of ['chair', 'boat'] as const) {
        const doc = await drawn(smiles), before = await inchi(doc), ed = editorOf(doc);
        ed.ringStep(view);
        showHydrogens(ed);
        expect(hydrogens(doc).length, view).toBeGreaterThan(10);
        expect(await inchi(doc), view).toBe(before);
      }
    });
  }

  it('keeps what an H-Dot or H-Dash there says, its hydrogen drawn and hidden again', async () => {
    for (const marks of [['dot', 'dot'], ['dot', 'dash'], ['dash', 'dot']] as const) {
      const doc = await drawn('C=CC1CCCCC1C(C)=O'), ed = editorOf(doc);
      ed.ringStep('chair');
      const at = [...doc.atoms.values()].filter((a) => canMarkH(doc, a.id));
      expect(at).toHaveLength(2);
      doc.edit('Marks', () => at.forEach((a, i) => doc.updateAtom(a.id, { hDot: marks[i] })));
      const said = await inchi(doc);
      expect(said, marks.join()).toMatch(/\/t/);
      showHydrogens(ed);
      expect(await inchi(doc), `${marks} drawn`).toBe(said);
      showHydrogens(ed);
      expect(await inchi(doc), `${marks} hidden`).toBe(said);
    }
  });
});

describe('an H-Dot or H-Dash on a chair or boat turned in 3-D', () => {
  for (const smiles of ['C=CC1CCCCC1=O', 'C=CC1CCCC(=O)C1', 'O=CC1CCCCC1']) {
    it(`says the same of ${smiles} with its hydrogens drawn, hidden, and the ring drawn flat`, async () => {
      for (const view of ['chair', 'boat'] as const) for (const turn of [[0, -60], [60, 0], [0, 120]]) for (const hDot of ['dot', 'dash'] as const) {
        const doc = await drawn(smiles), ed = editorOf(doc), at = `${view} ${turn} ${hDot}`;
        ed.ringStep(view);
        ed.selectAll();
        await ed.turnSelectionBy(turn[0], turn[1], 0, true);
        const marked = [...doc.atoms.values()].filter((a) => canMarkH(doc, a.id));
        doc.edit('Marks', () => marked.forEach((a) => doc.updateAtom(a.id, { hDot })));
        const said = await inchi(doc);
        showHydrogens(ed);
        expect(await inchi(doc), `${at} drawn`).toBe(said);
        showHydrogens(ed);
        expect(await inchi(doc), `${at} hidden`).toBe(said);
        doc.undo();
        doc.undo();
        ed.selectAll();
        ed.ringStep('flat');
        expect(await inchi(doc), `${at} flat`).toBe(said);
      }
    });
  }
});

it('a ring with its hydrogens drawn, tilted in 3-D and then made a chair, keeps its centers', async () => {
  for (const turn of [[20, 0], [-30, 20], [0, 200]]) {
    const doc = await drawn('C[C@@H](O)[C@H]1CC[C@@H](/C=C/C)CC1'), before = await inchi(doc), ed = editorOf(doc);
    showHydrogens(ed);
    ed.selectAll();
    await ed.turnSelectionBy(turn[0], turn[1], 0, false);
    ed.selectAll();
    ed.ringStep('chair');
    expect(await inchi(doc), String(turn)).toBe(before);
  }
});
