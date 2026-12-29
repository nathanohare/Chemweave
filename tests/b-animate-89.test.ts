// @vitest-environment jsdom
//
// Animate Reaction: which structures belong together, what of a saved pairing still fits, and turns with a by-product beside
// them (nathanohare/chemweavecoordinators#1806). The schemes are textbook ones (acetyl chloride, an acetate, a diene), built here.

import { describe, expect, it, vi } from 'vitest';
import { Doc, type MorphStep } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { buildSteps, planOf, type Plan } from '../src/morph/clip';
import { resolve } from '../src/morph/mapping';
import { frame } from '../src/morph/frame';
import { sceneOf } from '../src/morph/scene';
import { AnimateDialog } from '../src/ui/animate-dialog';

const none = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
const renderer = () => new Renderer(none, none);

/** A drawing with what puts zigzag chains, arrows and an equals sign in it, in bond lengths. */
function sheet() {
  const doc = new Doc(), L = doc.style.bondLength;
  /** A chain of these elements from (x, y); `oxo`: a =O on the second atom; `double`: the bonds, by their first atom, that are double. */
  const chain = (x: number, y: number, zs: number[], oxo = false, double: number[] = []): number[] => {
    const ids = zs.map((z, i) => doc.addAtom((x + i * 0.87) * L, (y + (i % 2) * 0.5) * L, z).id);
    for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], double.includes(i - 1) ? 2 : 1);
    if (oxo) { const o = doc.addAtom((x + 0.87) * L, (y + 1.5) * L, 8).id; doc.addBond(ids[1], o, 2); ids.push(o); }
    return ids;
  };
  const arrow = (x1: number, y1: number, x2: number, y2: number, more: object = {}): number => doc.addArrow({ tail: { x: x1 * L, y: y1 * L }, head: { x: x2 * L, y: y2 * L }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ctrl: null, ...more }).id;
  const equals = (x: number, y: number) => { for (const dy of [-2, 2]) doc.addShape({ kind: 'line', x1: x * L - 8, y1: y * L + dy, x2: x * L + 8, y2: y * L + dy } as never); };
  return { doc, L, chain, arrow, equals };
}
const has = (g: number[], atoms: number[]) => atoms.every((a) => g.includes(a));

describe('Animate Reaction: a saved pairing that no longer fits', () => {
  /** 1,3-Butadiene and 2-butene drawn from it, with these slides saved on the arrow. */
  const step = (slides: MorphStep['slides']) => {
    const s = sheet();
    let a: number[] = [], id = 0;
    s.doc.edit('scheme', () => { a = s.chain(0, 0, [6, 6, 6, 6], false, [0, 2]); id = s.arrow(4, 0.25, 7, 0.25); s.chain(8, 0, [6, 6, 6, 6], false, [1]); });
    s.doc.edit('pairing', () => s.doc.updateArrow(id, { morph: { slides: slides!.map(([p, q]) => [[a[p[0]], a[p[1]]], [a[q[0]], a[q[1]]]]) } }));
    return buildSteps(s.doc, planOf(s.doc), renderer())[0];
  };
  it('keeps the slides that fit, and says which one is left out', arial(() => {
    const both = step([[[0, 1], [1, 2]], [[2, 3], [0, 1]]]), one = step([[[0, 1], [1, 2]]]);
    expect(one.map.slides).toHaveLength(1);
    expect([both.map.slides, both.kept]).toEqual([one.map.slides, true]);
    expect(both.error).toMatch(/^Slide /);
    // (alone, the one that doesn't fit leaves nothing of what was saved)
    const bad = step([[[2, 3], [0, 1]]]);
    expect([bad.map.slides, bad.kept]).toEqual([[], undefined]);
  }));
  it('says that a double bond which becomes single is single in the product, not that it is there too', arial(() => {
    expect(step([[[2, 3], [0, 1]]]).error).toMatch(/that bond is single in the product, so/);
    const s = sheet();
    const [a, b] = s.doc.edit('scheme', () => [s.chain(0, 0, [6, 6, 6, 6], false, [0]), s.chain(8, 0, [6, 6, 6, 6])]);
    const A = sceneOf(s.doc, a, renderer()), B = sceneOf(s.doc, b, renderer()), k = a.map(String);
    expect(() => resolve({ slides: [[[k[0], k[1]], [k[1], k[2]]]] }, A, B)).toThrow(/that bond is single in the product too, so/);
  }));
});

describe('Animate Reaction: a turn measured in 3-D', () => {
  /** A five-atom chain drawn twice with 3-D coordinates, the second turned about the x axis, and water beside the first. */
  const turned = (morph?: (a: number[], b: number[]) => MorphStep) => {
    const s = sheet(), zs = [6, 6, 8, 6, 7];
    const [a, b, water] = s.doc.edit('scheme', () => [s.chain(0, 0, zs), s.chain(9, 0, zs), s.chain(0, -6, [8])]);
    const at = (i: number, turn: number): [number, number, number] => { const y = i % 2 ? 0.8 : 0, z = i === 2 ? 1.1 : 0.2 * i, c = Math.cos(turn), n = Math.sin(turn); return [1.3 * i, y * c - z * n, y * n + z * c]; };
    s.doc.edit('3-D', () => { a.forEach((id, i) => s.doc.updateAtom(id, { xyz: at(i, 0) })); b.forEach((id, i) => s.doc.updateAtom(id, { xyz: at(i, 1) })); });
    const plan: Plan = { groups: [[...a, ...water], b], arrows: [null], kinds: ['turn'], poses: [null, null], aside: { 0: water } };
    return { a, b, water, step: buildSteps(s.doc, plan, renderer(), [morph?.(a, b)])[0] };
  };
  it('leaves a by-product beside it where it stands, and turns about the structure alone', arial(() => {
    const { a, b, water, step } = turned(), w = String(water[0]);
    expect(step.flat).toBeUndefined();
    expect(step.turn!.degrees).toBeCloseTo(180 / Math.PI, 0);
    expect([...step.map.nmap]).toEqual(a.map((id, i) => [String(id), String(b[i])]));
    expect(step.turn!.notTurning).toBe(0);
    const mid = (sc: typeof step.A, ids: number[]) => ids.reduce((n, id) => n + sc.nodes.get(String(id))!.p.y, 0) / ids.length;
    expect(Math.abs(mid(step.A, a) - mid(step.B, b))).toBeLessThan(1e-6);
    const from = frame(step.A, step.B, step.map, 0, step.opt).boxes, half = frame(step.A, step.B, step.map, 0.4, step.opt).boxes;
    const [p, q] = [from, half].map((m) => [...m].find(([k]) => k === `A:${w}`)![1].at);
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-6);
  }));
  it('still turns when a saved slide no longer fits, as slides have no part in it', arial(() => {
    const { step } = turned((a, b) => ({ pairs: [[a[0], b[0]]], slides: [[[a[0], a[1]], [a[1], a[2]]]] }));
    expect([step.flat, step.turn?.mode]).toEqual([undefined, '3d']);
  }));
});

describe('Animate Reaction: which structures a step takes', () => {
  /** Acetyl chloride to acetic acid, with methanol above the start and a curved arrow from it to the chloride. */
  const withCurve = (more: object) => {
    const s = sheet();
    let methanol: number[] = [], start: number[] = [];
    s.doc.edit('scheme', () => {
      start = s.chain(0, 0, [6, 6, 17], true);
      methanol = s.chain(-0.5, -4, [6, 8]);
      s.arrow(3, 0.25, 6, 0.25);
      s.chain(7, 0, [6, 6, 8], true);
      s.arrow(0.4, -3.4, 0.8, 0.4, { sweep: 60, ...more });
    });
    const plan = planOf(s.doc);
    expect(has(plan.groups[0], start)).toBe(true);
    return has(plan.groups[0], methanol);
  };
  it('reads a curved arrow that pushes electrons, and no plain curved line or equilibrium arrow', arial(() => {
    expect(withCurve({})).toBe(true);
    expect(withCurve({ headStyle: 'none' })).toBe(false);
    expect(withCurve({ equilibrium: true })).toBe(false);
  }));
  it('goes back over the equivalency sign where A → B = B′ is followed by B → D', arial(() => {
    const s = sheet();
    let b: number[] = [], b2: number[] = [], d: number[] = [];
    s.doc.edit('scheme', () => {
      s.chain(0, 0, [6, 6, 17], true);
      s.arrow(3, 0.25, 6, 0.25);
      b = s.chain(7, 0, [6, 6, 8], true);
      s.equals(10.5, 0.25);
      b2 = s.chain(12, 0, [6, 6, 8], true);
      s.arrow(8, 2.5, 8, 5.5);
      d = s.chain(7, 6.5, [6, 6, 7], true);
    });
    const plan = planOf(s.doc);
    expect([plan.groups.slice(1), plan.kinds]).toEqual([[b, b2, b, d], ['morph', 'turn', 'turn', 'morph']]);
    expect(buildSteps(s.doc, plan, renderer())[2].map.nmap.size).toBe(4);
  }));
});

describe('Animate Reaction: the other form of a carboxylate where another group is lost too', () => {
  it('moves its electrons and leaves both oxygens where they are, however long the chain', arial(() => {
    for (const n of [2, 120]) {
      const s = sheet(), L = s.L;
      const acid = (x: number, up: boolean) => {
        // (and a chlorine at the other end of the first that the second has lost)
        const c = s.chain(x, 0, Array.from({ length: n }, () => 6)), end = s.doc.atoms.get(c[n - 1])!, side = n % 2 ? -1 : 1;
        const o = [-1, 1].map((k) => s.doc.addAtom(end.x + 0.5 * L + (k < 0 ? 0.3 : 0) * L, end.y + k * side * 0.87 * L, 8).id);
        o.forEach((id, i) => { const twice = (i === 0) === up; s.doc.addBond(c[n - 1], id, twice ? 2 : 1); if (!twice) s.doc.updateAtom(id, { charge: -1 }); });
        const cl = up ? [s.doc.addAtom((x - 0.87) * L, 0.5 * L, 17).id] : [];
        if (cl.length) s.doc.addBond(cl[0], c[0]);
        return { all: [...cl, ...c, ...o], o };
      };
      const [a, b] = s.doc.edit('scheme', () => [acid(0, true), acid(130, false)]);
      const { nmap } = resolve({}, sceneOf(s.doc, a.all, renderer()), sceneOf(s.doc, b.all, renderer()));
      expect([n, a.o.map((id) => b.o.indexOf(Number(nmap.get(String(id)))))]).toEqual([n, [0, 1]]);
    }
  }));
});

describe('Edit Pairing: the atoms of a by-product that stands beside the step', () => {
  it('are numbered in a paler gray than those paired automatically, and the help says what it means', arial(() => {
    const s = sheet();
    const [a, b, water] = s.doc.edit('scheme', () => [s.chain(0, 0, [6, 6, 8]), s.chain(9, 0, [6, 6, 8]), s.chain(0, -4, [8])]);
    const plan: Plan = { groups: [[...a, ...water], b], arrows: [1], kinds: ['morph'], poses: [null, null], aside: { 0: water } };
    const steps = buildSteps(s.doc, plan, renderer(), [undefined]);
    const pane = document.createElement('div'), colors = new Map<string, string>();
    const fake = { pause() {}, steps, morphs: [undefined], pairPane: pane, previewPane: document.createElement('div'), side: document.createElement('div'), plan, nums: new Map(), };
    const set: Record<string, unknown> = {};
    const ctx = new Proxy(set, { get: (t, k: string) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'fillText' ? (text: string) => { colors.set(text, String(t.fillStyle)); } : () => undefined), set: (t, k: string, v) => { t[k] = v; return true; } });
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    try { (AnimateDialog.prototype as unknown as { editPairing(i: number): void }).editPairing.call(fake, 0); } finally { canvas.mockRestore(); }
    const [auto, beside] = [a[0], water[0]].map((id) => colors.get(String(id)));
    expect(auto).toMatch(/^rgba/);
    expect(beside).toMatch(/^rgba/);
    expect(beside).not.toBe(auto);
    expect(pane.innerHTML).toMatch(/light gray: a by-product that fades out/);
  }));
});
