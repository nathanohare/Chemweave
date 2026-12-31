// @vitest-environment jsdom
//
// What the outside review of merged #2219 found in older code (coordinators #2939): drawings that held up Animate Reaction, and the density of a solution
// given with w/w. Structures are made-up skeletons, so no source is needed for them; the densities are made up and only read.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { anotherDensity } from '../src/chem/source-values';
import { Doc } from '../src/model';
import { buildSteps, planOf } from '../src/morph/clip';
import { resolve } from '../src/morph/mapping';
import { frame } from '../src/morph/frame';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { frameItems, wholeScene } from './morph-still-ink';

const seconds = (f: () => void): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };

describe('Animate Reaction', () => {
  const none = { getContext: () => null } as unknown as HTMLCanvasElement;
  const measured = (f: () => void) => () => withMeasure((t, s) => arialWidth(t, s), f);
  it('opens on atoms all bonded to one another with hundreds of others on them', measured(() => {
    const d = new Doc();
    d.bulk(() => {
      for (const x0 of [400, 1400]) {
        const ids = Array.from({ length: 20 }, (_, i) => d.addAtom(x0 + 60 * Math.cos(i), 260 + 60 * Math.sin(i), 6).id);
        ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => d.addBond(a, b)));
        for (let i = 0; i < 520; i++) d.addBond(ids[i % 20], d.addAtom(x0 + 90 * Math.cos(i), 260 + 90 * Math.sin(i), 6).id);
      }
      d.addArrow({ tail: { x: 800, y: 260 }, head: { x: 1150, y: 260 }, kind: 'reaction' } as never);
    });
    expect(seconds(() => { expect(buildSteps(d, planOf(d), new Renderer(none, none))).toHaveLength(1); })).toBeLessThan(8);
  }), 120_000);
  it('pairs a structure of over 1,000 atoms outward from an atom paired by hand', measured(() => {
    // (a zigzag chain with a bromine at one end that the product has as a chlorine)
    const chain = (end: number): [ReturnType<typeof wholeScene>, string[]] => {
      const d = new Doc(), ids: number[] = [];
      d.bulk(() => { for (let i = 0; i < 1100; i++) { ids.push(d.addAtom(i * 12, (i % 2) * 7, i ? 6 : end).id); if (i) d.addBond(ids[i - 1], ids[i]); } });
      const sc = wholeScene(d);
      return [sc, ids.map((id) => [...sc.nodes.keys()].find((k) => k === String(id) || k.endsWith(`:${id}`) || k.endsWith(`a${id}`))!)];
    };
    const [A, a] = chain(35), [B, b] = chain(17);
    expect([a[1], b[1]].every(Boolean)).toBe(true);
    const got = resolve({ pairs: [[a[1], b[1]]] }, A, B).nmap;
    expect(a.slice(1).every((k, i) => got.get(k) === b[i + 1])).toBe(true);
    expect(got.has(a[0])).toBe(false);
  }), 60_000);
  it('draws a frame of tens of thousands of crossing bonds without a long wait', () => {
    const d = new Doc();
    d.bulk(() => {
      for (let i = 0; i < 200; i++) d.addBond(d.addAtom(0, 100 + i * 20, 6).id, d.addAtom(4600, 100 + i * 20, 6).id);
      for (let i = 0; i < 230; i++) d.addBond(d.addAtom(i * 20, 90, 6).id, d.addAtom(i * 20, 5100, 6).id);
    });
    const A = wholeScene(d), same = (m: ReadonlyMap<string, unknown>) => new Map([...m.keys()].map((k): [string, string] => [k, k]));
    const F = frame(A, A, { nmap: same(A.nodes), bmap: same(A.bonds), shifts: new Map(), slides: [] } as never, 0);
    let drawn = 0;
    expect(seconds(() => { drawn = frameItems(F, A, 0).length; })).toBeLessThan(5);
    expect(drawn).toBeGreaterThan(400);
  }, 120_000);
});

describe('the density of a solution', () => {
  it('is not the compound’s where its strength has w/w, or a comma is before it', () => {
    for (const after of [' at 40 °C for 30% w/w H2O2', ' at 40 °C, for 30% w/w H2O2', ' for 30% w/w H2O2', ' g/cu cm at 20 C and 1.10 g/cu cm at 40 C for 30% w/w H2O2', ' for 30% (w/w) H2O2', ' for 37% by weight HCl', ', for 30% H2O2']) expect(anotherDensity(after), after).toBe(true);
    for (const after of [' at 20 °C', ' for 98% w/w H2SO4', ' at 25 °C, for 99% w/w material', ' for 90% w/w technical grade']) expect(anotherDensity(after), after).toBe(false);
  });
});
