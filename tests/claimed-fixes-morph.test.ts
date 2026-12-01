// @vitest-environment jsdom
//
// Claimed animation fixes (workstream W3): a ring drawn in its Kekulé form in one structure and as
// aromatic in the next (dashed bonds, or a circle) makes and breaks no π bond, in the Reaction
// morph's summary and in the Whole Scheme animation. Benzene's π electrons are delocalized over the
// ring (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 7): the two drawings are
// one structure. The rings are made-up carbon skeletons at a 14.4 pt bond length.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { MScene, sceneOf, type MBond, type MNode, type MStyle } from '../src/morph/scene';
import { summary } from '../src/morph/mapping';
import { bondChanges } from '../src/morph/scheme-clip';
import type { Step } from '../src/morph/clip';

const L = 14.4;
const STYLE: MStyle = { lineWidth: 0.6, boldWidth: 2, marginWidth: 1.6, hashSpacing: 2.5, bondLength: L, gap: 2.6, wedge: 4.5, labelSize: 10, font: 'Arial' };
const ring = (cx: number): [number, number][] => Array.from({ length: 6 }, (_, i) => [cx + L * Math.cos((Math.PI * i) / 3), L * Math.sin((Math.PI * i) / 3)]);

function benzene(cx: number, keys: string[], bond: (i: number) => Partial<MBond>): MScene {
  const sc = new MScene(STYLE);
  ring(cx).forEach(([x, y], i) => sc.nodes.set(keys[i], { key: keys[i], atom: Number(keys[i]), p: { x, y }, label: null, charge: null, color: [0, 0, 0], frag: '1', el: '6' } as MNode));
  for (let i = 0; i < 6; i++) {
    const key = String(i + 1);
    sc.bonds.set(key, { key, id: 1000 + i, b: keys[i], e: keys[(i + 1) % 6], order: 1, aromatic: false, display: 'solid', dpos: 'center', z: 0, color: [0, 0, 0], w: 0.6, s: 1, rungs: 0, ...bond(i) } as unknown as MBond);
  }
  return sc;
}
const KA = ['1', '2', '3', '4', '5', '6'], KB = ['11', '12', '13', '14', '15', '16'];
const kekule = (i: number) => ({ order: i % 2 ? 1 : 2 });
const mapOf = () => ({ nmap: new Map(KA.map((k, i) => [k, KB[i]])), bmap: new Map(KA.map((k) => [k, k])), shifts: new Map(), slides: [] });

describe('Kekulé and aromatic drawings of one ring', () => {
  it('the morph summary counts no π bond made going to dashed aromatic bonds', () => {
    const A = benzene(0, KA, kekule), B = benzene(100, KB, () => ({ order: 2, aromatic: true, delocal: true }));
    const s = summary(A, B, mapOf() as never);
    expect([s.piLost.length, s.piGained.length]).toEqual([0, 0]);
  });
  it('a ring drawn with a circle: its bonds are delocalized in the scene, and nothing is marked', () => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    const ids = doc.edit('ring', () => {
      const at = ring(0).map(([x, y]) => doc.addAtom(x, y).id);
      at.forEach((a, i) => doc.addBond(a, at[(i + 1) % 6], 1.5));
      return at;
    });
    for (const b of doc.bonds.values()) doc.edit('circle', () => doc.updateBond(b.id, { circle: true }));
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    expect([...sc.bonds.values()].every((b) => b.order === 1 && b.delocal)).toBe(true);
    const A = benzene(0, KA, kekule), B = benzene(100, KB, () => ({ order: 1, delocal: true }));
    const step = { A, B, kind: 'morph', map: mapOf(), opt: {}, swaps: new Map(), arrow: null } as unknown as Step;
    expect(bondChanges(step)).toEqual({ breaking: [], forming: [] });
    const s = summary(A, B, mapOf() as never);
    expect([s.piLost.length, s.piGained.length]).toEqual([0, 0]);
  }));
});
