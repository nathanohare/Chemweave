// @vitest-environment jsdom
//
// Redrawing a ring as a chair or boat, flat, flipped or walked round keeps the E or Z and the R or S of the groups on it: after a turn in 3-D, and with
// another ring redrawn at the far end of the group's double bond.
// no source needed: each InChI is compared with the one of the same drawing before the command.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { ringsThroughBond } from '../src/chem/aromatic';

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

type Step = 'chair' | 'boat' | 'flat' | 'flip' | 'cw';
/** The six-membered rings of the drawing, by their atoms. */
function sixRings(doc: Doc): number[][] {
  const out: number[][] = [];
  for (const b of doc.bonds.keys()) for (const r of ringsThroughBond(doc, b, 6)) if (r.length === 6 && !out.some((o) => o.some((id) => r.includes(id)))) out.push(r);
  return out;
}
function redraw(ed: Editor, ring: readonly number[], step: Step): void {
  ed.sel.bonds.clear();
  ed.sel.atoms.clear();
  for (const id of ring) ed.sel.atoms.add(id);
  ed.ringStep(step);
}
const turn = async (ed: Editor, x: number, y: number) => { ed.selectAll(); await ed.turnSelectionBy(x, y, 0, true); };

/** The ring steps after these turns that changed the molecule: every ring of it is redrawn in each way, after `first`. */
async function changed(smiles: string, turns: readonly (readonly [number, number])[], steps: readonly Step[], first: (ed: Editor, rings: number[][]) => void = () => {}): Promise<string[]> {
  const out: string[] = [];
  let tried = 0;
  for (const [x, y] of turns) for (const step of steps) {
    const doc = await drawn(smiles), ed = editorOf(doc), rings = sixRings(doc);
    first(ed, rings);
    const was = await inchi(doc);
    if (x || y) await turn(ed, x, y);
    expect(await inchi(doc), `${smiles} turned ${x},${y}`).toBe(was);
    for (const ring of rings) { redraw(ed, ring, step); tried++; }
    if (await inchi(doc) !== was) out.push(`${step} after ${x},${y}`);
  }
  expect(tried).toBeGreaterThan(0);
  return out;
}

const ALL: Step[] = ['chair', 'boat', 'flat', 'flip', 'cw'];
const TURNS = [[45, 0], [60, -30], [0, 60], [-60, 70], [100, -30]] as const;

describe('a ring redrawn after a turn in 3-D', () => {
  it.each(['C/C=C/C1CCCCC1', 'C/C=C\\C1CCCCC1', 'C/C=C/[C@@H]1CCCCO1', 'O/N=C/C1CCCCC1'])('keeps the E or Z of the double bond on it: %s', async (smiles) => {
    expect(await changed(smiles, TURNS, ALL)).toEqual([]);
  }, 60000);

  it.each(['C[C@H](O)C1CCCCC1', 'C[C@H](O)[C@@H]1CCCCO1', 'C[S@](=O)C1CCCCC1'])('keeps the R or S of a center in its group: %s', async (smiles) => {
    expect(await changed(smiles, [[-60, 70], [80, -30], [100, 45]], ALL)).toEqual([]);
  }, 60000);
});

describe('two rings joined by a double bond', () => {
  const both = (ed: Editor, rings: number[][]) => { for (const r of rings) redraw(ed, r, 'chair'); };
  it.each(['C1CCCCC1/C=C/C1CCCCC1', 'C1CCCCC1/C=C\\C1CCCCC1'])('keep its E or Z as one after the other is redrawn, with no turn: %s', async (smiles) => {
    expect(await changed(smiles, [[0, 0]], ALL, (ed) => { ed.selectAll(); ed.toggleHydrogens(); })).toEqual([]);
    expect(await changed(smiles, [[0, 0]], ALL, both)).toEqual([]);
  }, 60000);
  it('keep it after both chairs are turned', async () => {
    expect(await changed('C1CCCCC1/C=C/C1CCCCC1', [[30, 0], [80, 0], [-60, 70]], ALL, both)).toEqual([]);
    expect(await changed('C1CCCCC1/C=C\\C1CCCCC1', [[30, 0], [45, 0]], ALL, (ed) => { ed.selectAll(); ed.toggleHydrogens(); })).toEqual([]);
  }, 60000);
});

describe('a second ring with configurations of its own', () => {
  // (no source needed: each is compared with itself before the step; chairs joined by a chain: from a review, each lost a center or a double bond at one step)
  it.each([
    ['O[C@@H]1CCCC[C@H]1/C=C/C=C/C1CCCCC1', [130, -40], ['0 chair', '1 chair']],
    ['C1CCCCC1/C=C/C=C/C1CCCCC1', [80, 0], ['0 chair', '1 chair']],
    ['O[C@@H]1CCCC[C@H]1/C=C/C1CCCCC1', [65, -35], ['1 chair']],
    ['C1CCCCC1/C=C/CC1CCCCC1', [80, 0], ['0 boat']],
    ['C1CCCCC1[C@H]1CC[C@@H](C)CC1', [45, 0], ['0 flip', '1 flip']],
    ['O=C1CCCC/C1=C\\C1CCCCC1', [0, 60], ['0 flip', '1 flip']],
  ] as [string, [number, number], string[]][])('keeps them: %s', async (smiles, [x, y], steps) => {
    const doc = await drawn(smiles), ed = editorOf(doc), rings = sixRings(doc);
    for (const r of rings) redraw(ed, r, 'chair');
    const was = await inchi(doc);
    await turn(ed, x, y);
    expect(await inchi(doc)).toBe(was);
    for (const s of steps) { const [k, step] = s.split(' '); redraw(ed, rings[Number(k)], step as Step); expect(await inchi(doc), s).toBe(was); }
  }, 30000);
  it('keeps the center of a ring on a double bond as the other ring is redrawn', async () => {
    const doc = await drawn('C1CCCCC1/C=C1/CCC[C@H](C)C1'), ed = editorOf(doc), rings = sixRings(doc), was = await inchi(doc);
    await turn(ed, 91, 45);
    expect(await inchi(doc)).toBe(was);
    for (const k of [0, 1, 0]) { redraw(ed, rings[k], 'chair'); expect(await inchi(doc)).toBe(was); }
  }, 30000);
});

describe('two rings on one bond', () => {
  // (no source needed: each is compared with itself before the step)
  it('keep their centers with every hydrogen drawn', async () => {
    const doc = await drawn('C[C@@H]1CC[C@H](CC1)[C@@H]1CC[C@H](C)CC1'), ed = editorOf(doc), rings = sixRings(doc), was = await inchi(doc);
    ed.selectAll();
    ed.toggleHydrogens();
    for (const r of rings) { redraw(ed, r, 'chair'); expect(await inchi(doc)).toBe(was); }
  }, 30000);
  // (no source needed: each is compared with itself before the step)
  it('are redrawn where only the order of their atoms is unclear', async () => {
    for (const step of ['chair', 'flip'] as const) for (const k of [0, 1]) {
      const doc = await drawn('O=C(O)[C@H]1CC[C@H](CC1)C=C1CCCCC1'), ed = editorOf(doc), rings = sixRings(doc), was = await inchi(doc);
      redraw(ed, rings[k], 'chair');
      ed.sel.atoms.clear();
      for (const id of rings[1 - k]) ed.sel.atoms.add(id);
      expect(ed.ringStep(step), `${k} ${step}`).not.toContain('left as it was');
      expect(await inchi(doc)).toBe(was);
    }
  }, 30000);
});

describe('a group laid flat again', () => {
  it('faces the page: the double bond of a propenylcyclohexane turned nearly edge-on is drawn in full view on the new chair, and undone in one step', async () => {
    const doc = await drawn('C/C=C/C1CCCCC1'), ed = editorOf(doc), [ring] = sixRings(doc);
    await turn(ed, 80, 0);
    const double = [...doc.bonds.values()].find((b) => b.order === 2)!, L = doc.style.bondLength;
    const long = () => { const a = doc.atoms.get(double.a1)!, b = doc.atoms.get(double.a2)!; return Math.hypot(a.x - b.x, a.y - b.y) / L; };
    const depths = () => [...doc.atoms.values()].map((a) => `${a.id} ${a.x.toFixed(3)} ${a.y.toFixed(3)} ${a.depth?.toFixed(3)}`).join('\n');
    const before = depths();
    redraw(ed, ring, 'chair');
    expect(long()).toBeCloseTo(1, 1);
    ed.undo();
    expect(depths()).toBe(before);
  });

  it.each(['C=CC1CCCCC1', 'O=CC1CCCCC1'])('keeps its angles however often the ring is redrawn: %s', async (smiles) => {
    const doc = await drawn(smiles), ed = editorOf(doc), [ring] = sixRings(doc);
    const first = [...doc.bonds.values()].find((b) => b.order === 1 && ring.includes(b.a1) !== ring.includes(b.a2))!, on = ring.includes(first.a1) ? first.a1 : first.a2, at = first.a1 === on ? first.a2 : first.a1;
    for (let i = 0; i < 12; i++) redraw(ed, ring, i % 2 ? 'flip' : 'chair');
    const c = doc.atoms.get(at)!, [p, q] = [on, doc.neighbors(at).find((n) => n.id !== on)!.id].map((id) => doc.atoms.get(id)!);
    const angle = Math.abs(Math.atan2((p.x - c.x) * (q.y - c.y) - (p.y - c.y) * (q.x - c.x), (p.x - c.x) * (q.x - c.x) + (p.y - c.y) * (q.y - c.y))) * 180 / Math.PI;
    expect(angle).toBeCloseTo(120, 0);
  });
});
