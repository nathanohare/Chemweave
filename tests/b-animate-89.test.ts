// @vitest-environment jsdom
//
// Animate Reaction: which structures belong together, what of a saved pairing still fits, and turns with a by-product beside
// them (nathanohare/chemweavecoordinators#1806). The schemes are textbook ones (acetyl chloride, an acetate, a diene), built here.

import { describe, expect, it, vi } from 'vitest';
import { Doc, type MorphStep } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { buildSteps, planOf, savedMorph, setTurnMorph, type Plan } from '../src/morph/clip';
import { resolve } from '../src/morph/mapping';
import { frame } from '../src/morph/frame';
import { sceneOf } from '../src/morph/scene';
import { AnimateDialog, keepMorph, readTurns, type AnimateHooks } from '../src/ui/animate-dialog';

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
    // (however many are saved: the ones that fit stay, the first few of the others are named and the rest counted)
    const good = [[0, 1], [1, 2]] as [[number, number], [number, number]], stale = [[2, 3], [0, 1]] as [[number, number], [number, number]];
    const many = step([...Array.from({ length: 12 }, () => good), ...Array.from({ length: 5 }, () => stale)]);
    expect([many.map.slides.length, many.kept]).toEqual([12, true]);
    expect(many.error).toMatch(/^(?:Slide [^.]*\. ){3}2 more are left out the same way\.$/);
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
  it('measures nothing from a by-product that stands in both drawings, as it doesn’t turn', arial(() => {
    const s = sheet(), zs = [6, 6, 8, 6, 7];
    const [a, b, beside] = s.doc.edit('scheme', () => [s.chain(0, 0, zs), s.chain(9, 0, zs), s.chain(0, -6, zs)]);
    const at = (i: number): [number, number, number] => [1.3 * i, i % 2 ? 0.8 : 0, 0.2 * i];
    s.doc.edit('3-D', () => beside.forEach((id, i) => s.doc.updateAtom(id, { xyz: at(i) })));
    const plan: Plan = { groups: [[...a, ...beside], [...b, ...beside]], arrows: [null], kinds: ['turn'], poses: [null, null] };
    expect(buildSteps(s.doc, plan, renderer())[0].turn).toBeUndefined();
    // (with coordinates of its own, the structure's turn alone is what is measured)
    const turned = (i: number): [number, number, number] => { const [x, y, z] = at(i); return [x, y * Math.cos(1) - z * Math.sin(1), y * Math.sin(1) + z * Math.cos(1)]; };
    s.doc.edit('3-D', () => { a.forEach((id, i) => s.doc.updateAtom(id, { xyz: at(i) })); b.forEach((id, i) => s.doc.updateAtom(id, { xyz: turned(i) })); });
    const { turn } = buildSteps(s.doc, plan, renderer())[0];
    expect(turn!.degrees).toBeCloseTo(180 / Math.PI, 0);
    expect(turn!.rmsd).toBeLessThan(0.01);
  }));
  it('still turns when a saved slide no longer fits, as slides have no part in it', arial(() => {
    const { step } = turned((a, b) => ({ pairs: [[a[0], b[0]]], slides: [[[a[0], a[1]], [a[1], a[2]]]] }));
    expect([step.flat, step.turn?.mode, step.kept]).toEqual([undefined, '3d', true]);
    expect(step.error).toMatch(/^Slide .*only a double bond has a second line to move\.$/);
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
    // (drawn from its head to its tail, it pushes them just the same)
    expect(withCurve({ headStyle: 'none', tailStyle: 'full' })).toBe(true);
    expect(withCurve({ headStyle: 'none' })).toBe(false);
    expect(withCurve({ equilibrium: true })).toBe(false);
  }));
  /** Acetyl chloride → B = B′ (= B″), then B → D below, B an acid. */
  const redrawnThen = (forms: number) => {
    const s = sheet(), b: number[][] = [];
    const d = s.doc.edit('scheme', () => {
      s.chain(0, 0, [6, 6, 17], true);
      s.arrow(3, 0.25, 6, 0.25);
      for (let i = 0; i < forms; i++) { if (i) s.equals(5.5 + 5 * i, 0.25); b.push(s.chain(7 + 5 * i, 0, [6, 6, 8], true)); }
      s.arrow(8, 2.5, 8, 5.5);
      return s.chain(7, 6.5, [6, 6, 7], true);
    });
    return { doc: s.doc, b, d, plan: planOf(s.doc) };
  };
  it('goes back over the equivalency sign where A → B = B′ is followed by B → D', arial(() => {
    const { doc, b: [b, b2], d, plan } = redrawnThen(2);
    expect([plan.groups.slice(1), plan.kinds]).toEqual([[b, b2, b, d], ['morph', 'turn', 'turn', 'morph']]);
    expect(buildSteps(doc, plan, renderer())[2].map.nmap.size).toBe(4);
    // (over two signs too)
    expect(redrawnThen(3).plan.kinds).toEqual(['morph', 'turn', 'turn', 'turn', 'morph']);
  }));
  it('goes back with the pairing chosen for the way out', arial(() => {
    const { doc, b: [b, b2], plan } = redrawnThen(2);
    const pairs: [number, number][] = [[b[2], b2[3]], [b[3], b2[2]]];
    doc.edit('pairing', () => setTurnMorph(doc, plan.groups[2], { pairs }));
    const back = buildSteps(doc, plan, renderer())[2].map.nmap;
    expect(pairs.map(([, to]) => back.get(String(to)))).toEqual(pairs.map(([from]) => String(from)));
  }));
  it('keeps the pairings of the way out and the way back apart, whichever is saved first', arial(() => {
    const { doc, b: [b, b2], plan } = redrawnThen(2), hooks = { doc: () => doc } as unknown as AnimateHooks;
    const out = { pairs: [[b[2], b2[3]], [b[3], b2[2]]] as [number, number][] }, back = { pairs: [[b2[2], b[2]], [b2[3], b[3]]] as [number, number][] };
    const reversed = { pairs: out.pairs.map(([x, y]) => [y, x]) };
    // (the way back follows the way out at once, in the open window too)
    const morphs = plan.arrows.map((_, i) => savedMorph(doc, plan, i));
    keepMorph(hooks, plan, 1, out);
    readTurns(doc, plan, morphs);
    expect([morphs[1], morphs[2]]).toEqual([out, reversed]);
    // (one of its own stays when the way out is saved again)
    keepMorph(hooks, plan, 2, back);
    keepMorph(hooks, plan, 1, out);
    expect([savedMorph(doc, plan, 1), savedMorph(doc, plan, 2)]).toEqual([out, back]);
  }));
  it('keeps a pairing for each of two steps that end on the same structure (A → B₀ = B = B′, then B → D)', arial(() => {
    const { doc, b, plan } = redrawnThen(3), hooks = { doc: () => doc } as unknown as AnimateHooks;
    // the way out over two signs, and back to a structure that is the end of the turn before
    const to = (x: number, y: number) => ({ groups: [b[x], b[y]] });
    const steps = [to(0, 1), to(1, 2), to(2, 1)], three: Plan = { groups: [b[0], b[1], b[2], b[1]], arrows: [null, null, null], kinds: ['turn', 'turn', 'turn'], poses: [null, null, null, null] };
    const pair = (i: number) => ({ pairs: [[steps[i].groups[0][2], steps[i].groups[1][2]]] as [number, number][] });
    keepMorph(hooks, three, 0, pair(0));
    // (the first turn's is no pairing of the way back)
    expect(savedMorph(doc, three, 2)).toBeUndefined();
    expect(buildSteps(doc, three, renderer())[2].error).toBeUndefined();
    keepMorph(hooks, three, 2, pair(2));
    keepMorph(hooks, three, 1, pair(1));
    expect([0, 1, 2].map((i) => savedMorph(doc, three, i))).toEqual([pair(0), pair(1), pair(2)]);
    keepMorph(hooks, three, 2, undefined);
    expect([0, 1].map((i) => savedMorph(doc, three, i))).toEqual([pair(0), pair(1)]);
    expect(plan.kinds).toContain('turn');
  }));
  it('is worked out quickly for hundreds of structures joined by signs, and for a pairing with thousands of moves', arial(() => {
    const s = sheet(), n = 400;
    s.doc.edit('scheme', () => { for (let i = 0; i < n; i++) { s.chain(i * 4, 0, [6, 6, 8]); if (i < n - 1) s.equals(i * 4 + 2.8, 0.25); } });
    let at = performance.now();
    expect(planOf(s.doc).kinds.filter((k) => k === 'turn')).toHaveLength(n - 1);
    expect(performance.now() - at).toBeLessThan(2500);
    const t = sheet();
    let a: number[] = [], id = 0;
    t.doc.edit('scheme', () => { a = t.chain(0, 0, [6, 6, 6, 6], false, [0, 2]); id = t.arrow(4, 0.25, 7, 0.25); t.chain(8, 0, [6, 6, 6, 6], false, [1]); });
    const good = [[a[0], a[1]], [a[1], a[2]]] as [[number, number], [number, number]], stale = [[a[2], a[3]], [a[0], a[1]]] as [[number, number], [number, number]];
    t.doc.edit('pairing', () => t.doc.updateArrow(id, { morph: { slides: [good, stale, ...Array.from({ length: 20_000 }, () => good)] } }));
    const plan = planOf(t.doc);
    at = performance.now();
    const step = buildSteps(t.doc, plan, renderer())[0];
    expect(performance.now() - at).toBeLessThan(2500);
    expect(step.map.slides.length).toBeGreaterThan(0);
    expect(step.error).toMatch(/more than 200 shifts and slides/);
  }));
});

describe('Animate Reaction: the other form of a carboxylate where another group is lost too', () => {
  it('moves its electrons and leaves both oxygens where they are, however long the chain', arial(() => {
    // (also where a methyl elsewhere is drawn anew)
    for (const [n, methyl] of [[2, 0], [120, 0], [4, 1], [40, 1], [120, 1]]) {
      const s = sheet(), L = s.L;
      const acid = (x: number, up: boolean) => {
        // (and a chlorine at the other end of the first that the second has lost)
        const c = s.chain(x, 0, Array.from({ length: n }, () => 6)), end = s.doc.atoms.get(c[n - 1])!, side = n % 2 ? -1 : 1;
        const o = [-1, 1].map((k) => s.doc.addAtom(end.x + 0.5 * L + (k < 0 ? 0.3 : 0) * L, end.y + k * side * 0.87 * L, 8).id);
        o.forEach((id, i) => { const twice = (i === 0) === up; s.doc.addBond(c[n - 1], id, twice ? 2 : 1); if (!twice) s.doc.updateAtom(id, { charge: -1 }); });
        if (methyl) { const at = s.doc.atoms.get(c[1])!, a = up ? 1.2 : 0.4; c.push(s.doc.addAtom(at.x + Math.cos(a) * L, at.y + Math.sin(a) * L, 6).id); s.doc.addBond(c[1], c[n]); }
        const cl = up ? [s.doc.addAtom((x - 0.87) * L, 0.5 * L, 17).id] : [];
        if (cl.length) s.doc.addBond(cl[0], c[0]);
        return { all: [...cl, ...c, ...o], o };
      };
      const [a, b] = s.doc.edit('scheme', () => [acid(0, true), acid(130, false)]);
      const { nmap } = resolve({}, sceneOf(s.doc, a.all, renderer()), sceneOf(s.doc, b.all, renderer()));
      expect([n, methyl, a.o.map((id) => b.o.indexOf(Number(nmap.get(String(id)))))]).toEqual([n, methyl, [0, 1]]);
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
    const fake = { pause() {}, hooks: { doc: () => s.doc }, steps, morphs: [undefined], pairPane: pane, previewPane: document.createElement('div'), side: document.createElement('div'), plan, nums: new Map(), };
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
