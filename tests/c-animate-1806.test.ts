// @vitest-environment jsdom
//
// Animate Reaction where a step's by-product stands beside the product the next step goes on from
// (nathanohare/chemweavecoordinators#1806). The schemes are textbook ones (the hydrolysis of ethyl acetate, and
// acetic acid with SOCl2 or an amine), built here.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { buildSteps, planOf, stepSummary, DEFAULT_TIMING, type Plan, type Step } from '../src/morph/clip';
import { SchemeClip } from '../src/morph/scheme-clip';

const none = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
const sorted = (g: Iterable<number>) => [...g].sort((x, y) => x - y);

/** A drawing with what puts structures, plus signs, arrows and an equals sign in it, in bond lengths. */
function sheet() {
  const doc = new Doc(), L = doc.style.bondLength;
  /** A zigzag chain of these elements from (x, y); `oxo`: a =O on the second atom. */
  const chain = (x: number, y: number, zs: number[], oxo = false): number[] => {
    const ids = zs.map((z, i) => doc.addAtom((x + i * 0.87) * L, (y + (i % 2) * 0.5) * L, z).id);
    for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i]);
    if (oxo) { const o = doc.addAtom((x + 0.87) * L, (y + 1.5) * L, 8).id; doc.addBond(ids[1], o, 2); ids.push(o); }
    return ids;
  };
  const arrow = (x1: number, y1: number, x2: number, y2: number): number => doc.addArrow({ tail: { x: x1 * L, y: y1 * L }, head: { x: x2 * L, y: y2 * L }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ctrl: null }).id;
  const plus = (x: number, y: number) => doc.addCaption({ x: x * L, y: y * L + 4, runs: [{ text: '+' }], justify: 'left' });
  const equals = (x: number, y: number) => { for (const dy of [-2, 2]) doc.addShape({ kind: 'line', x1: x * L - 8, y1: y * L + dy, x2: x * L + 8, y2: y * L + dy } as never); };
  const bondsOf = (atoms: number[]) => sorted([...doc.bonds.values()].filter((b) => atoms.includes(b.a1)).map((b) => b.id));
  const play = (): { plan: Plan; steps: Step[]; clip: SchemeClip } => {
    const ren = new Renderer(none, none), plan = planOf(doc), steps = buildSteps(doc, plan, ren);
    return { plan, steps, clip: new SchemeClip(doc, plan, steps, { ...DEFAULT_TIMING }, ren) };
  };
  return { doc, chain, arrow, plus, equals, bondsOf, play };
}

/** CH3CO2Et → CH3CO2H + EtOH, then an arrow down from the acid to `last`, with `beside` before that arrow. */
function hydrolysis(amine = false, redrawn = false) {
  const s = sheet();
  const at = s.doc.edit('scheme', () => {
    const ester = s.chain(0, 0, [6, 6, 8, 6, 6], true);
    // (far enough from it that the first arrow does not take it)
    if (redrawn) { s.chain(-14, 0, [6, 6, 8, 6, 6], true); s.equals(-5, 0.25); }
    s.arrow(5, 0.25, 8, 0.25);
    const acid = s.chain(9, 0, [6, 6, 8], true);
    s.plus(12, 0.25);
    const ethanol = s.chain(13, 0, [6, 6, 8]);
    const reagent = amine ? s.chain(9.6, -2.5, [7, 6]) : [];
    const down = s.arrow(10, 2.5, 10, 5.5);
    const last = s.chain(9, 6.5, amine ? [6, 6, 7, 6] : [6, 6, 17], true);
    return { ester, acid, ethanol, reagent, last, down };
  });
  return { ...s, ...at };
}

describe('Animate Reaction: A → B + C, then B → D', () => {
  it('pairs only B with D, and shows no bond of C as breaking', arial(() => {
    const { acid, ethanol, last, bondsOf, play } = hydrolysis();
    const { plan, steps, clip } = play();
    expect(plan.groups.map(sorted)[1]).toEqual(sorted([...acid, ...ethanol]));
    expect([...steps[1].map.nmap.keys()].map(Number).filter((k) => ethanol.includes(k))).toEqual([]);
    expect(steps[1].map.nmap.get(String(acid[0]))).toBe(String(last[0]));
    const gone = bondsOf(ethanol);
    expect(gone).toHaveLength(2);
    expect(clip.changes[1].breaking.filter((b) => gone.includes(b.id))).toEqual([]);
    const sm = stepSummary(steps[1]);
    expect([sm.startAtoms, sm.breaking.flat().map(Number).filter((k) => ethanol.includes(k)), sm.unpairedStart.map(Number).filter((k) => ethanol.includes(k))]).toEqual([acid.length, [], []]);
    // (the step that makes it still forms its bonds from the ester's)
    expect([...steps[0].map.nmap.values()].map(Number).filter((k) => ethanol.includes(k)).length).toBeGreaterThan(0);
  }));
  it('and does so with the first structure drawn twice, an equals sign between', arial(() => {
    const { ethanol, bondsOf, play } = hydrolysis(false, true);
    const { plan, clip } = play();
    expect(plan.kinds).toEqual(['turn', 'morph', 'morph']);
    expect(Object.keys(plan.aside ?? {})).toEqual(['2']);
    expect(clip.changes[2].breaking.filter((b) => bondsOf(ethanol).includes(b.id))).toEqual([]);
  }));
  it('and where B is drawn twice after the arrow that makes it', arial(() => {
    // (ester → acid = acid + ethanol; the second drawing of the acid meets methylamine)
    const s = sheet();
    const { ethanol, second, amine } = s.doc.edit('scheme', () => {
      s.chain(0, 0, [6, 6, 8, 6, 6], true);
      s.arrow(5, 0.25, 8, 0.25);
      const ethanol = s.chain(9, 0, [6, 6, 8]);
      s.plus(11.4, 0.25);
      s.chain(12.4, 0, [6, 6, 8], true); s.equals(15.4, 0.25);
      const second = s.chain(16.6, 0, [6, 6, 8], true);
      const amine = s.chain(17.2, -2.5, [7, 6]);
      s.arrow(17.6, 2.5, 17.6, 5.5);
      s.chain(16.6, 6.5, [6, 6, 7, 6], true);
      return { ethanol, second, amine };
    });
    const { plan, steps, clip } = s.play();
    expect(plan.kinds).toEqual(['morph', 'turn', 'next', 'morph']);
    expect(sorted(plan.groups[3])).toEqual(sorted([...second, ...amine]));
    expect([...steps[2].map.nmap.keys()].map(Number).filter((k) => ethanol.includes(k))).toEqual([]);
    expect(clip.changes[2]).toEqual({ breaking: [], forming: [] });
  }));
  it('takes C in again where a pair chosen by hand names an atom of it', arial(() => {
    const { doc, ethanol, last, down, bondsOf, play } = hydrolysis();
    doc.edit('Animation Pairing', () => doc.updateArrow(down, { morph: { pairs: [[ethanol[2], last[2]]] } }));
    const { steps, clip } = play();
    expect(steps[1].error).toBeUndefined();
    expect(steps[1].map.nmap.get(String(ethanol[2]))).toBe(String(last[2]));
    expect(clip.changes[1].breaking.some((b) => bondsOf(ethanol).includes(b.id))).toBe(true);
    expect(stepSummary(steps[1]).startAtoms).toBe(steps[1].A.nodes.size);
  }));
  it('keeps B on screen where a new reagent takes the place of C', arial(() => {
    const { acid, play } = hydrolysis(true);
    const { plan, steps, clip } = play();
    expect(plan.kinds).toEqual(['morph', 'next', 'morph']);
    expect(sorted([...steps[1].map.nmap.keys()].map(Number))).toEqual(sorted(acid));
    for (const [a, b] of steps[1].map.nmap) {
      expect(a).toBe(b);
      const p = steps[1].A.nodes.get(a)!.p, q = steps[1].B.nodes.get(b)!.p;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-6);
    }
    expect(clip.changes[1]).toEqual({ breaking: [], forming: [] });
  }));
});

describe('Animate Reaction: one end atom of a group replaced', () => {
  it('takes the bond to the OH as broken, not the CH3 for the Cl', arial(() => {
    // (acetic acid → acetyl chloride, acetamide and acetone, drawn alike: the methyl keeps its place, and a C–O bond breaks)
    for (const z of [17, 7, 6]) {
      const s = sheet();
      const { acid, last } = s.doc.edit('scheme', () => {
        const acid = s.chain(0, 0, [6, 6, 8], true);
        s.arrow(3, 0.25, 6, 0.25);
        return { acid, last: s.chain(7, 0, [6, 6, z], true) };
      });
      const { steps, clip } = s.play();
      const to = (k: number) => steps[0].map.nmap.get(String(k));
      expect([to(acid[0]), to(acid[1]), to(acid[3])]).toEqual([last[0], last[1], last[3]].map(String));
      if (z === 6) continue;
      expect(to(acid[2])).toBeUndefined();
      expect(clip.changes[0]).toEqual({ breaking: [{ id: s.doc.bondBetween(acid[1], acid[2])!.id, lines: 0 }], forming: [{ id: s.doc.bondBetween(last[1], last[2])!.id, lines: 0 }] });
    }
  }));
});
