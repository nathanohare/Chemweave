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
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';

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
  it('and keeps C where a curved arrow says that it reacts with B', arial(() => {
    const s = hydrolysis(), { doc, acid, ethanol, last } = s;
    // (ethanol's oxygen attacks the acid: both are starting materials of the second step)
    doc.edit('curved arrow', () => {
      const o = doc.atoms.get(ethanol[2])!, c = doc.atoms.get(acid[1])!;
      doc.addArrow({ tail: { x: o.x, y: o.y }, head: { x: c.x, y: c.y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 90, ctrl: null });
    });
    const { plan, steps } = s.play();
    expect(plan.aside).toBeUndefined();
    expect(sorted(plan.groups[1])).toEqual(sorted([...acid, ...ethanol]));
    expect(sorted([...steps[1].map.nmap.values()].map(Number))).toEqual(expect.arrayContaining([last[0], last[1]]));
  }));
  it('but not where the person chose what the second arrow uses', arial(() => {
    const { doc, acid, ethanol, last, down, play } = hydrolysis(), ref = (ids: number[]) => `a${Math.min(...ids)}`;
    doc.edit('curved arrow', () => {
      const o = doc.atoms.get(ethanol[2])!, c = doc.atoms.get(acid[1])!;
      doc.updateArrow(down, { step: { reactants: [ref(acid)], products: [ref(last)], above: [], below: [], manual: true } });
      doc.addArrow({ tail: { x: o.x, y: o.y }, head: { x: c.x, y: c.y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 90, ctrl: null });
    });
    expect(Object.values(play().plan.aside ?? {}).map(sorted)).toEqual([sorted(ethanol)]);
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
  it('and with the product turned, flipped over, longer or with a group on it', arial(() => {
    // (the double-bonded oxygen stays one, the groups of carbon stay carbon, and the bond to the oxygen that leaves is the one that breaks)
    const s = sheet(), L = s.doc.style.bondLength;
    // (an atom with groups in the directions given, in degrees; `tail`: one more atom on that group)
    const draw = (x: number, y: number, centre: number, parts: { z: number; dir: number; order?: number; tail?: number }[], turn: number, flip: number): number[] => {
      const ids = [s.doc.addAtom(x * L, y * L, centre).id];
      for (const p of parts) {
        const at = (r: number) => [x * L + Math.cos((p.dir * flip + turn) * Math.PI / 180) * r * L, y * L + Math.sin((p.dir * flip + turn) * Math.PI / 180) * r * L];
        const [ax, ay] = at(1), id = s.doc.addAtom(ax, ay, p.z).id;
        s.doc.addBond(ids[0], id, p.order ?? 1);
        if (p.tail) { const t = ((p.dir + 60) * flip + turn) * Math.PI / 180; s.doc.addBond(id, s.doc.addAtom(ax + Math.cos(t) * L, ay + Math.sin(t) * L, p.tail).id); }
        ids.push(id);
      }
      return ids;
    };
    const oxo = { z: 8, dir: -90, order: 2 }, ch3 = { z: 6, dir: 150 }, hydroxy = { z: 8, dir: 30 };
    let y = 0;
    for (const [centre, first, second] of [
      [6, [ch3, oxo, hydroxy], [ch3, oxo, { z: 17, dir: 30 }]],
      [6, [ch3, oxo, hydroxy], [ch3, oxo, { z: 7, dir: 30, tail: 6 }]],
      [6, [{ ...ch3, tail: 6 }, oxo, hydroxy], [{ ...ch3, tail: 6 }, oxo, { z: 17, dir: 30 }]],
      [15, [oxo, { z: 17, dir: 0 }, { z: 17, dir: 90 }, { z: 17, dir: 180 }], [oxo, { z: 8, dir: 0, tail: 6 }, { z: 8, dir: 90, tail: 6 }, { z: 8, dir: 180, tail: 6 }]],
    ] as const) for (const [turn, flip] of [[0, 1], [120, 1], [-120, 1], [0, -1]]) {
      const { a, b } = s.doc.edit('scheme', () => ({ a: draw(0, y, centre, [...first], 0, 1), b: draw(9, y, centre, [...second], turn, flip) }));
      y += 6;
      const ren = new Renderer(none, none), A = sceneOf(s.doc, s.doc.fragmentOf(a[0]), ren), B = sceneOf(s.doc, s.doc.fragmentOf(b[0]), ren);
      const { nmap, bmap } = resolve({}, A, B), what = `${centre} ${second[2].z} ${turn} ${flip}`;
      const double = first.findIndex((p) => 'order' in p) + 1;
      expect([nmap.get(String(a[0])), nmap.get(String(a[double]))], what).toEqual([String(b[0]), String(b[double])]);
      for (const [from, to] of nmap) expect(s.doc.atoms.get(Number(from))!.z, what).toBe(s.doc.atoms.get(Number(to))!.z);
      expect(A.bonds.size - bmap.size, what).toBe(centre === 15 ? 3 : 1);
    }
  }));
  it('and pairs a group with an unchanged one only, however the product is turned', arial(() => {
    // (a carbon at (x, y) with these on it: an element or a label, its direction, its bond order, its isotope)
    type On = [string | number, number, number?, number?];
    const s = sheet(), L = s.doc.style.bondLength;
    const draw = (x: number, y: number, on: On[], turn: number, flip = 1): number[] => {
      const c = s.doc.addAtom(x * L, y * L, 6).id, ids = [c];
      for (const [what, dir, order = 1, isotope = 0] of on) {
        const a = (dir * flip + turn) * Math.PI / 180, z = typeof what === 'number' ? what : ({ OMe: 8, OEt: 8, Boc: 6, Bn: 6, Et: 6, '13CD3': 6, CD3: 6 } as Record<string, number>)[what];
        const at = s.doc.addAtom((x + Math.cos(a)) * L, (y + Math.sin(a)) * L, z).id;
        s.doc.updateAtom(at, { ...(typeof what === 'string' ? { label: what } : {}), ...(isotope ? { isotope } : {}) });
        s.doc.addBond(c, at, order);
        ids.push(at);
      }
      return ids;
    };
    const pair = (from: On[], to: On[], turn: number, y: number, flip = 1) => {
      const { a, b } = s.doc.edit('scheme', () => ({ a: draw(0, y, from, 0), b: draw(9, y, to, turn, flip) }));
      const ren = new Renderer(none, none), { nmap } = resolve({}, sceneOf(s.doc, s.doc.fragmentOf(a[0]), ren), sceneOf(s.doc, s.doc.fragmentOf(b[0]), ren));
      return a.map((k) => b.indexOf(Number(nmap.get(String(k)) ?? -1)));
    };
    let y = 0;
    for (const turn of [0, 60, 120, 180, -60, -120]) {
      // CH3CO2H → CH3CO2Me with an OMe label: the C=O stays one, and the OH becomes the OMe or goes
      for (const flip of [1, -1]) {
        const ester = pair([[6, 150], [8, -90, 2], [8, 30]], [[6, 150], [8, -90, 2], ['OMe', 30]], turn, y += 6, flip);
        expect(ester.slice(0, 3), `OMe ${turn} ${flip}`).toEqual([0, 1, 2]);
        expect([3, -1], `OMe ${turn} ${flip}`).toContain(ester[3]);
        // (and an OMe an OEt, not the =O one of them)
        expect(pair([[6, 150], [8, -90, 2], ['OMe', 30]], [[6, 150], [8, -90, 2], ['OEt', 30]], turn, y += 6, flip)[2], `OEt ${turn} ${flip}`).toBe(2);
      }
      // ¹³CD3 never becomes CH3
      expect(pair([['13CD3', 150], [8, -90, 2], [8, 30]], [[6, 150], [8, -90, 2], [17, 30]], turn, y += 6)[1], `13CD3 ${turn}`).toBe(-1);
      // nor does an ethyl group on a label become a bare CH3
      const ketone = pair([['Et', 150], [8, -90, 2], [8, 30]], [[6, 150], [8, -90, 2], ['Et', 30]], turn, y += 6);
      expect(ketone[1], `Et ${turn}`).not.toBe(1);
    }
  }));
  it('leaves the oxygens of acetate drawn in place, and a slide set by hand', arial(() => {
    // (the two forms of acetate: the C=O and the C–O⁻ change places, the atoms do not)
    const s = sheet();
    const { a, b } = s.doc.edit('scheme', () => {
      const a = s.chain(0, 0, [6, 6, 8], true), b = s.chain(9, 0, [6, 6, 8], true);
      s.doc.updateAtom(a[2], { charge: -1 });
      s.doc.updateAtom(b[3], { charge: -1 });
      s.doc.updateBond(s.doc.bondBetween(b[1], b[2])!.id, { order: 2 });
      s.doc.updateBond(s.doc.bondBetween(b[1], b[3])!.id, { order: 1 });
      return { a, b };
    });
    const ren = new Renderer(none, none), A = sceneOf(s.doc, a, ren), B = sceneOf(s.doc, b, ren), k = (i: number) => String(a[i]);
    for (const cfg of [{}, { slides: [[[k(1), k(3)], [k(1), k(2)]]] as [[string, string], [string, string]][] }]) {
      const { nmap } = resolve(cfg, A, B);
      expect(a.map((id) => nmap.get(String(id)))).toEqual(b.map(String));
    }
  }));
  it('keeps a C=O where a carbon is put in beside it', arial(() => {
    // (acetaldehyde → propanal: the pairing keeps as many bonds, and double bonds, as the one found first)
    for (const turned of [false, true]) {
      const s = sheet();
      const { a, b } = s.doc.edit('scheme', () => {
        const a = [...s.chain(0, 0, [6, 6, 8])]; s.doc.updateBond(s.doc.bondBetween(a[1], a[2])!.id, { order: 2 });
        const b = turned ? s.chain(9, 0, [8, 6, 6, 6]) : s.chain(9, 0, [6, 6, 6, 8]);
        s.doc.updateBond(s.doc.bondBetween(...(turned ? [b[0], b[1]] : [b[2], b[3]]) as [number, number])!.id, { order: 2 });
        return { a, b: turned ? [...b].reverse() : b };
      });
      const ren = new Renderer(none, none), { nmap } = resolve({}, sceneOf(s.doc, a, ren), sceneOf(s.doc, b, ren));
      expect([nmap.get(String(a[1])), nmap.get(String(a[2]))], String(turned)).toEqual([String(b[2]), String(b[3])]);
    }
  }));
});
