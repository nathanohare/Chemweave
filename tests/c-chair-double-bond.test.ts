// @vitest-environment jsdom
//
// A double bond beside a ring stays E or Z when its drawing was tilted in 3-D and the ring is then made a chair or boat.
// (no source needed: each InChI is compared with the one of the same drawing before the commands)

import { expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';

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
const inchi = async (doc: Doc) => (await structures(doc)).map((x) => x.inchi).join('\n');

/** The structure tilted, its ring made a chair or boat, and made flat again: its InChI after each of the last two. */
async function redrawn(smiles: string, turn: [number, number], view: 'chair' | 'boat'): Promise<{ before: string; shaped: string; flat: string }> {
  const doc = await drawn(smiles), before = await inchi(doc), ed = editorOf(doc);
  await ed.turnSelectionBy(turn[0], turn[1], 0, false);
  ed.selectAll();
  ed.ringStep(view);
  const shaped = await inchi(doc);
  ed.selectAll();
  ed.ringStep('flat');
  return { before, shaped, flat: await inchi(doc) };
}

it('a tilted drawing keeps its E and Z double bonds when its ring is made a chair or boat', async () => {
  for (const [smiles, turn, view] of [['C/C=C/C1CCCCC1', [60, 0], 'boat'], ['C[C@@H](O)[C@H]1CC[C@@H](/C=C/C)CC1', [0, 60], 'chair'], ['OC(=O)/C=C/C1CCCCC1', [80, 10], 'chair'], ['N/N=C/C1CCCCC1', [60, 0], 'boat'], ['C/C=C/C=C/C1CCCCC1', [60, 0], 'boat']] as const) {
    const got = await redrawn(smiles, [...turn], view);
    expect(got.before, smiles).toContain('/b');
    expect(got.shaped, smiles).toBe(got.before);
    expect(got.flat, smiles).toBe(got.before);
  }
});

it('keeps the stereocenter further along the branch as well', async () => {
  for (const turn of [[60, 0], [45, 45], [0, 60], [20, 0]] as [number, number][]) for (const view of ['chair', 'boat'] as const) {
    const got = await redrawn('O[C@@H](CC)/C=C\\C1CCCCC1', turn, view);
    expect(got.before).toContain('/t');
    expect(got.shaped, `${turn} ${view}`).toBe(got.before);
    expect(got.flat, `${turn} ${view}`).toBe(got.before);
  }
});

it('keeps them when a chair is tilted and then drawn as another shape, one ring or both', async () => {
  for (const [smiles, turn, first, then] of [['C/C=C/C1CCCCC1', [0, 60], 'boat', 'chair'], ['C/C=C/C1CCCCC1', [75, 75], 'chair', 'boat'], ['O/N=C/C1CCCCC1', [80, -60], 'boat', 'chair'], ['C(\\C1CCCCC1)=C\\C1CCCCC1', [20, 0], 'chair', 'boat'], ['C/C=C/C1CCC(/C=C/C)CC1', [60, 0], 'chair', 'boat']] as const) {
    const doc = await drawn(smiles), before = await inchi(doc), ed = editorOf(doc);
    for (const step of [first, null, then, 'flat'] as const) {
      ed.selectAll();
      if (step) ed.ringStep(step); else await ed.turnSelectionBy(turn[0], turn[1], 0, false);
      expect(await inchi(doc), `${smiles} ${step}`).toBe(before);
    }
  }
});

it('keeps the one a drawing shows that was made a boat before, its branch left slanted', async () => {
  for (const step of [null, 'flat', 'chair', 'boat', 'flip'] as const) {
    const doc = new Doc();
    // (cyclohexylpropene, its branch tilted by 30° and drawn trans)
    doc.edit('Draw', () => {
      const at = ([[57.99, 32.89, -28.41], [69.75, 40.37, -32.03], [70.83, 54.28, -28.45], [75.85, 57.48], [95.81, 57.48], [103.57, 44.63], [95.81, 47.35], [75.85, 47.35], [68.09, 44.63]] as [number, number, number?][])
        .map(([x, y, depth]) => doc.addAtom(x, y, 6, depth === undefined ? {} : { depth }).id);
      for (let i = 1; i < at.length; i++) doc.addBond(at[i - 1], at[i], i === 2 ? 2 : 1);
      doc.addBond(at[8], at[3]);
    });
    const ed = editorOf(doc);
    if (step) ed.ringStep(step);
    // (no source needed: the same molecule typed)
    expect(await inchi(doc), `${step}`).toBe(await inchi(await drawn('C/C=C/C1CCCCC1')));
  }
});
