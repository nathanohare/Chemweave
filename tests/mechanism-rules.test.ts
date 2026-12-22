// @vitest-environment jsdom
//
// Where a curved arrow may start and end (src/chem/arrow-ends.ts), the lone pair drawn for one that
// starts from an atom, and how the arrows of three textbook steps are placed. The structures are
// built here; the rules are the usual ones for curved arrows (an arrow starts at a pair of electrons and
// shows where it goes, and a second-row atom holds no more than eight: IUPAC Gold Book, "curly arrows",
// https://goldbook.iupac.org/terms/view/08160, and the octet rule).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { makePin } from '../src/chem/pins';
import { endAt, startAt } from '../src/chem/arrow-ends';
import { arrowClash, arrowPath, cleanUpArrow, handStart, arrowRules, pairOwner, pushArrow, pushPins, type PushArrow } from '../src/chem/mechanism';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { dist, dot, norm, sub, type Vec } from '../src/geom';
import { arrowEllipse } from '../src/objects';
import { atomMargin } from '../src/style';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; arrowRules.fromMinus = false; });

const L = new Doc().style.bondLength;
const atom = (id: number) => ({ kind: 'atom', id }) as const;
const bond = (id: number) => ({ kind: 'bond', id }) as const;

/** Builds a drawing in bond lengths, y up. */
function build<T>(f: (at: (x: number, y: number, z?: number, more?: object) => number, join: (a: number, b: number, order?: 1 | 2 | 3) => number, sym: (symbol: string, x: number, y: number) => number) => T) {
  const doc = new Doc();
  const ids = doc.edit('build', () => f(
    (x, y, z = 6, more = {}) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id,
    (a, b, order = 1) => doc.addBond(a, b, order).id,
    (symbol, x, y) => doc.addShape({ kind: 'symbol', symbol: symbol as Shape['symbol'], x1: 199 + x * L, y1: 199 - y * L, x2: 201 + x * L, y2: 201 - y * L }).id,
  ));
  return { doc, m: plainMeasure(doc), ...ids };
}
/** Acetone, and a hydroxide to its left. */
const acetone = () => build((at, join) => {
  const c = at(0, 0), o = at(0, 1, 8), a = at(-0.87, -0.5), b = at(0.87, -0.5), n = at(-2.6, 0.6, 8, { charge: -1 });
  return { c, o, n, a, co: join(c, o, 2), ca: join(c, a), cb: join(c, b) };
});
const allPts = (r: PushArrow): Vec[] => arrowPath(r as never);
/** How far an arrow turns in all, from the way it sets off to the way it comes in (degrees). */
const turnOf = (r: Parameters<typeof arrowPath>[0]): number => {
  const pts = arrowPath(r, 60), way = pts.slice(1).map((p, i) => Math.atan2(p.y - pts[i].y, p.x - pts[i].x));
  return Math.abs(way.slice(1).reduce((t, a, i) => t + Math.atan2(Math.sin(a - way[i]), Math.cos(a - way[i])), 0)) * 180 / Math.PI;
};

describe('where a curved arrow may start', () => {
  it('starts at an atom with a lone pair and at a bond', () => {
    const { doc, n, o, co, ca } = acetone();
    expect(startAt(doc, atom(n), 2)).toEqual(atom(n));
    expect(startAt(doc, atom(o), 2)).toEqual(atom(o));
    expect(startAt(doc, bond(co), 2)).toEqual(bond(co));
    expect(startAt(doc, bond(ca), 2)).toEqual(bond(ca));
  });

  it('never starts at a carbocation, a bare H⁺, an ammonium nitrogen or a carbon with four bonds', () => {
    const { doc, cation, h, n, c } = build((at) => ({ cation: at(0, 0, 6, { charge: 1 }), h: at(3, 0, 1, { charge: 1 }), n: at(6, 0, 7, { charge: 1 }), c: at(9, 0) }));
    for (const id of [cation, h, n, c]) expect(startAt(doc, atom(id), 2)).toBeNull();
  });

  it('starts at a carbanion, and at a radical only with a fishhook', () => {
    const { doc, anion, radical } = build((at) => ({ anion: at(0, 0, 6, { charge: -1 }), radical: at(3, 0, 6, { radical: 'doublet' }) }));
    expect(startAt(doc, atom(anion), 2)).toEqual(atom(anion));
    expect(startAt(doc, atom(radical), 2)).toBeNull();
    expect(startAt(doc, atom(radical), 1)).toEqual(atom(radical));
  });

  it('takes a drawn minus sign as its atom, or as the start itself when Settings allow that, and never a plus', () => {
    const { doc, n, minus, plus } = build((at, _join, sym) => ({ n: at(0, 0, 8, { charge: -1 }), minus: sym('CircleMinus', 0.45, 0.45), c: at(4, 0, 6, { charge: 1 }), plus: sym('CirclePlus', 4.4, 0.4) }));
    expect(startAt(doc, { kind: 'pair', id: minus }, 2)).toEqual(atom(n));
    expect(startAt(doc, { kind: 'pair', id: plus }, 2)).toBeNull();
    arrowRules.fromMinus = true;
    expect(startAt(doc, { kind: 'pair', id: minus }, 2)).toEqual({ kind: 'pair', id: minus });
    expect(startAt(doc, { kind: 'pair', id: plus }, 2)).toBeNull();
  });

  it('allows a label whose electrons it can\'t tell, such as Nu', () => {
    const { doc, nu } = build((at) => ({ nu: at(0, 0, 6, { label: 'Nu' }) }));
    expect(startAt(doc, atom(nu), 2)).toEqual(atom(nu));
  });
});

describe('where a curved arrow may end', () => {
  it('ends at an atom with room or with a bond that can give way, and not at an atom with a full shell and no bond to lose', () => {
    const { doc, n, c, na, cl } = build((at, join) => {
      const c = at(0, 0), o = at(0, 1, 8);
      join(c, o, 2);
      return { n: at(-3, 0, 8, { charge: -1 }), c, na: at(3, 0, 6, { charge: 1 }), cl: at(6, 0, 17, { charge: -1 }) };
    });
    expect(endAt(doc, atom(n), atom(c))).toEqual(atom(c));
    expect(endAt(doc, atom(n), atom(na))).toEqual(atom(na));
    expect(endAt(doc, atom(n), atom(cl))).toBeNull();
    expect(endAt(doc, atom(n), atom(n))).toBeNull();
  });

  it('ends at a bond only next to its electrons, else at that bond\'s atom nearer the pointer', () => {
    const { doc, n, co, ca, c, o } = acetone();
    expect(endAt(doc, bond(ca), bond(co))).toEqual(bond(co));
    const C = doc.atoms.get(c)!, O = doc.atoms.get(o)!;
    expect(endAt(doc, atom(n), bond(co), { x: C.x, y: C.y - 0.4 * L })).toEqual(atom(c));
    // (O with its octet could take electrons only by losing a bond, so the rule for one arrow allows it: Check Arrows judges the set)
    expect(endAt(doc, atom(n), bond(co), { x: O.x, y: O.y + 0.4 * L })).toEqual(atom(o));
  });

  it('puts a bond\'s electrons on either of its own atoms, in the gap beside it, but not in a gap elsewhere', () => {
    const { doc, co, c, o, n, a } = acetone();
    expect(endAt(doc, bond(co), atom(o))).toEqual(atom(o));
    // (a proton has room for the pair, a hydroxide ion's full shell has not)
    const h = doc.edit('H', () => doc.addAtom(200, 200 + 2 * L, 1, { charge: 1 }).id);
    expect(endAt(doc, bond(co), { kind: 'gap', a1: c, a2: h })).toEqual({ kind: 'gap', a1: c, a2: h });
    expect(endAt(doc, bond(co), { kind: 'gap', a1: c, a2: n })).toBeNull();
    expect(endAt(doc, bond(co), { kind: 'gap', a1: a, a2: n })).toBeNull();
  });

  it('never makes a triple bond a quadruple one', () => {
    const { doc, cc, cn } = build((at, join) => { const x = at(0, 0), y = at(1, 0), z = at(2, 0, 7); return { cc: join(x, y), cn: join(y, z, 3) }; });
    expect(endAt(doc, bond(cc), bond(cn))).toBeNull();
  });
});

describe('the lone pair an arrow starts from', () => {
  it('comes with an arrow from an atom that has none drawn, beside its label and facing the way it goes', () => {
    const { doc, m, n, c } = acetone();
    const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true, fishhook: false })!;
    const N = doc.atoms.get(n)!;
    expect(r.pair).toBeDefined();
    for (const b of m.atomBoxes(N)) expect(r.pair!.at.x < b.x1 || r.pair!.at.x > b.x2 || r.pair!.at.y < b.y1 || r.pair!.at.y > b.y2).toBe(true);
    // the arrow sets off beyond the pair, away from its atom
    expect(dist(r.tail, N)).toBeGreaterThan(dist(r.pair!.at, N));
    expect(dot(norm(sub(r.pair!.at, N)), norm(sub(doc.atoms.get(c)!, N)))).toBeGreaterThan(-0.2);
  });

  it('is not drawn again where the atom has one', () => {
    const { doc, m, n, c, lp } = build((at, join, sym) => {
      const c = at(0, 0), o = at(0, 1, 8);
      join(c, o, 2);
      return { c, n: at(-2.6, 0, 8, { charge: -1 }), lp: sym('LonePair', -2.6, 0.65) };
    });
    const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true, fishhook: false })!;
    expect(r.pair).toBeUndefined();
    expect(dist(r.tail, { x: 200 - 2.6 * L, y: 200 - 0.65 * L })).toBeLessThan(0.3 * L);
    void lp;
  });

  it('is left out when Settings let an arrow start from a minus charge, which it then starts beside', () => {
    const { doc, m, n, c } = acetone();
    arrowRules.fromMinus = true;
    const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true, fishhook: false })!;
    expect(r.pair).toBeUndefined();
    expect(dist(r.tail, doc.atoms.get(n)!)).toBeLessThan(1.3 * L);
  });

  it('is added with the arrow, stuck to its atom, and undone with it in one step', () => {
    const { doc, n, c } = acetone();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    document.body.append(host);
    host.append(scene, overlay);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    const p = ed as unknown as { tool: unknown; pushFor(d: unknown, p: Vec): PushArrow | null; addPushArrow(x: PushArrow, s: unknown): unknown };
    const style = { sweep: 2, headStyle: 'full' };
    p.tool = { kind: 'arrow', style };
    const N = doc.atoms.get(n)!, C = doc.atoms.get(c)!;
    const drag = { start: { x: N.x, y: N.y }, last: { x: C.x, y: C.y }, path: [{ x: N.x, y: N.y }, { x: C.x, y: C.y }], hit: { kind: 'atom', id: n }, alt: false };
    const push = p.pushFor(drag, C)!;
    doc.edit('Arrow', () => p.addPushArrow(push, style));
    // (its charge may be drawn beside it, clear of the arrow: Plus or Minus)
    const pair = [...doc.shapes.values()].filter((s) => s.symbol !== 'Minus');
    expect(pair).toHaveLength(1);
    expect(pair[0].symbol).toBe('LonePair');
    expect(pairOwner(doc, pair[0])).toBe(n);
    expect(doc.arrows.size).toBe(1);
    // moved with its atom
    const before = pair[0].x1;
    doc.edit('move', () => doc.updateAtom(n, { x: N.x - 10 }));
    expect(doc.shapes.get(pair[0].id)!.x1).toBeCloseTo(before - 10, 3);
    doc.undo();
    doc.undo();
    expect([doc.shapes.size, doc.arrows.size]).toEqual([0, 0]);
    // dragged from a carbon with only bonds, the arrow is a free one there, stuck to nothing
    const free = p.pushFor({ ...drag, start: { x: 200 - 0.87 * L, y: 200 + 0.5 * L } , hit: { kind: 'atom', id: [...doc.atoms.values()].find((x) => x.x < 200 && x.x > 180)!.id } }, C);
    expect(free?.pair).toBeUndefined();
    expect(free?.start?.kind ?? 'point').toBe('point');
  });
});

describe('how textbook arrows are placed', () => {
  /** The way an arrow sets off, and the way its head points. */
  const ways = (r: PushArrow) => { const p = allPts(r); return { off: norm(sub(p[1], p[0])), into: norm(sub(p[p.length - 1], p[p.length - 2])) }; };

  it('C=O to O: from beside the middle of the double bond as it shows, square to it, with its head toward the O\'s middle', () => {
    const { doc, m, co, o, c } = acetone();
    const r = pushArrow(doc, m, bond(co), atom(o))!;
    const C = doc.atoms.get(c)!, O = doc.atoms.get(o)!;
    const label = m.atomBoxes(O), low = Math.max(...label.map((b) => b.y2));
    expect(r.tail.y).toBeCloseTo((C.y + low) / 2, 0);
    expect(Math.abs(r.tail.x - C.x)).toBeLessThan(0.3 * L);
    const { off } = ways(r);
    // within 45° of square to the (upright) bond: it turns in to point right at the O
    expect(Math.abs(off.x)).toBeGreaterThan(Math.cos((45 * Math.PI) / 180));
    // its head beside the O, clear of its letter (its box less the margin round it), turned toward it
    const g = atomMargin(doc.style, O);
    for (const b of label) expect(r.head.x > b.x2 - g || r.head.x < b.x1 + g || r.head.y > b.y2 - g || r.head.y < b.y1 + g).toBe(true);
    expect(dist(r.head, O)).toBeLessThan(0.75 * L);
    expect(dot(ways(r).into, norm(sub(O, r.head)))).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
  });

  it('hydroxide to C=O: the head points at the carbon\'s middle and the curve keeps off the other bonds', () => {
    const { doc, m, n, c } = acetone();
    const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true, fishhook: false })!;
    const C = doc.atoms.get(c)!;
    expect(dot(ways(r).into, norm(sub(C, r.head)))).toBeGreaterThan(Math.cos((45 * Math.PI) / 180));
    expect(dist(r.head, C)).toBeLessThan(0.45 * L);
    const id = doc.edit('arrow', () => doc.addArrow({ tail: r.tail, head: r.head, sweep: r.sweep, ...(r.bez ? { bez: r.bez } : {}), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id);
    expect(arrowClash(doc, m, doc.arrows.get(id)!)).toBeLessThan(0.3);
  });

  it('benzene: each arrow from a double bond to the next bond curves inside the ring', () => {
    const { doc, m, r, b } = build((at, join) => {
      const r = Array.from({ length: 6 }, (_, i) => at(Math.cos((i * Math.PI) / 3 + Math.PI / 6), Math.sin((i * Math.PI) / 3 + Math.PI / 6)));
      return { r, b: r.map((x, i) => join(x, r[(i + 1) % 6], i % 2 ? 1 : 2)) };
    });
    void r;
    const mid = { x: 200, y: 200 };
    for (const i of [0, 2, 4]) {
      const a = pushArrow(doc, m, bond(b[i]), bond(b[i + 1]))!;
      const pts = allPts(a);
      // the inside of the ring is within 0.87 bond lengths of its middle
      for (const p of pts) expect(dist(p, mid)).toBeLessThan(0.87 * L);
    }
  });

  it('short arrows curl more than long ones', () => {
    const { doc, m, co, o, n, c } = acetone();
    const short = pushArrow(doc, m, bond(co), atom(o))!, long = pushArrow(doc, m, atom(n), atom(c))!;
    expect(turnOf(short)).toBeGreaterThan(turnOf(long) + 30);
  });

  it('a short arrow is a U: it turns about halfway round, and its head is nearly straight, clear of its line', () => {
    const { doc, m, co, o, cn, n } = build((at, join) => {
      const c = at(0, 0), o = at(0, 1, 8), n = at(6.87, 0.5, 8, { charge: 1 }), h = at(6, 0, 1);
      join(c, at(-0.87, -0.5)); join(c, at(0.87, -0.5)); join(n, at(7.74, 0)); join(n, at(6.87, 1.5));
      return { co: join(c, o, 2), o, cn: join(h, n), n };
    });
    for (const r of [pushArrow(doc, m, bond(co), atom(o))!, pushArrow(doc, m, bond(cn), atom(n))!]) {
      expect(r.ellipse).toBeDefined();
      expect(turnOf(r)).toBeGreaterThan(110);
      expect(turnOf(r)).toBeLessThan(216);
      // over the length of its head, its line leaves the head's middle by less than half the head's width
      const head = 0.32 * L, pts = arrowPath(r, 200), into = norm(sub(r.head, pts[pts.length - 3]));
      for (const p of pts.filter((q) => dist(q, r.head) < head).slice(-60)) {
        const d = sub(p, r.head);
        expect(Math.abs(d.x * into.y - d.y * into.x)).toBeLessThan(0.1 * L);
      }
    }
  });

  it('a U-shaped arrow comes back from a ChemDraw file the same', () => {
    const { doc, m, co, o } = acetone();
    const r = pushArrow(doc, m, bond(co), atom(o))!;
    doc.edit('arrow', () => doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, tail: r.tail, head: r.head, sweep: r.sweep, bez: r.bez, ellipse: r.ellipse, pin: pushPins(doc, r) } as never));
    const back = readCdxml(writeCdxml(doc)).doc, now = [...back.arrows.values()][0];
    expect(now.ellipse).toBeDefined();
    const shift = sub(now.tail, r.tail), was = arrowPath(r, 12), is = arrowPath(now, 12);
    for (const p of was) expect(Math.min(...is.map((q) => dist(q, { x: p.x + shift.x, y: p.y + shift.y })))).toBeLessThan(0.05 * L);
  });

  it('two fishhooks into a new bond meet there, and neither counts as running into the other', () => {
    const { doc, m, a, b } = build((at) => ({ a: at(0, 0, 6, { radical: 'doublet' }), b: at(3.2, 0, 6, { radical: 'doublet' }) }));
    const gap = { kind: 'gap', a1: a, a2: b } as const;
    const ids: number[] = [];
    for (const x of [a, b]) {
      const p = pushArrow(doc, m, atom(x), gap, { fishhook: true })!;
      ids.push(doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'halfLeft', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id));
    }
    const [r, s] = ids.map((id) => doc.arrows.get(id)!);
    expect(dist(r.head, s.head)).toBeLessThan(0.5 * L);
    for (const x of [r, s]) expect(arrowClash(doc, m, x)).toBeLessThan(0.3);
  });
});

describe('the rules hold however an arrow is drawn or changed', () => {
  const editor = (doc: Doc, style: object = { sweep: 2, headStyle: 'full' }) => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = ed as any;
    p.tool = { kind: 'arrow', style };
    return p;
  };
  const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;
  const draw = (doc: Doc, p: PushArrow, more: object = {}): number =>
    doc.edit('arrow', () => doc.addArrow({ ...LOOK, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), ...more } as never).id);

  it('accepts water, hydronium, HBr and ammonium drawn as one atom as targets, and refuses a bare metal cation or charged label as a start', () => {
    const { doc, n, ends, na, pd, me3n } = build((at) => ({
      n: at(-4, 0, 8, { charge: -1 }), ends: [at(0, 0, 8), at(3, 0, 8, { charge: 1 }), at(6, 0, 35), at(9, 0, 7, { charge: 1 })],
      na: at(12, 0, 11, { charge: 1 }), pd: at(15, 0, 46), me3n: at(18, 0, 7, { label: 'NMe3', charge: 1 }),
    }));
    for (const e of ends) expect(endAt(doc, atom(n), atom(e))).toEqual(atom(e));
    expect(startAt(doc, atom(na), 2)).toBeNull();
    expect(startAt(doc, atom(me3n), 2)).toBeNull();
    // (palladium(0) gives its d electrons in an oxidative addition)
    expect(startAt(doc, atom(pd), 2)).toEqual(atom(pd));
  });

  it('starts at a drawn lone pair, even one facing away, when drawn through points or freehand', () => {
    const { doc, m, n, c, lp } = build((at, _j, sym) => ({ c: at(0, 0, 6, { charge: 1 }), n: at(-3, 0, 8, { charge: -1 }), lp: sym('LonePair', -3, -0.65) }));
    const h = handStart(doc, m, atom(n), { x: 200 - 1.5 * L, y: 200 - L }, false)!;
    expect(h.start).toEqual({ kind: 'pair', id: lp });
    expect(h.pair).toBeUndefined();
    expect(dist(h.tail, { x: 200 - 3 * L, y: 200 + 0.65 * L })).toBeLessThan(0.3 * L);
    const p = editor(doc);
    p.startRoute({ x: 200 - 3 * L, y: 200 });
    p.routePoint({ x: 200 - 1.5 * L, y: 200 + 1.5 * L }, null);
    p.finishRoute(atom(c));
    const r = [...doc.arrows.values()][0];
    expect(dist(r.tail, { x: 200 - 3 * L, y: 200 + 0.65 * L })).toBeLessThan(0.3 * L);
    expect([...doc.shapes.values()].filter((s) => s.symbol === 'LonePair')).toHaveLength(1);
  });

  it('uses a drawn lone pair facing away rather than the minus charge or a second pair', () => {
    for (const minus of [false, true]) {
      arrowRules.fromMinus = minus;
      const { doc, m, n, c, lp } = build((at, _j, sym) => ({ c: at(0, 0, 6, { charge: 1 }), n: at(-3, 0, 8, { charge: -1 }), lp: sym('LonePair', -3.65, 0) }));
      const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true, fishhook: false })!;
      expect(r.pair).toBeUndefined();
      expect(r.start).toEqual({ kind: 'pair', id: lp });
    }
  });

  it('starts a fishhook from a radical with no dot symbol at the dot drawn for it, with no lone pair added', () => {
    const { doc, m, cl, h } = build((at) => ({ cl: at(0, 0, 17, { radical: 'doublet' }), h: at(3, 0, 1) }));
    const r = pushArrow(doc, m, atom(cl), atom(h), { addPair: true, fishhook: true })!;
    expect(r.pair).toBeUndefined();
    expect(dist(r.tail, doc.atoms.get(cl)!)).toBeLessThan(1.3 * L);
    expect(handStart(doc, m, atom(cl), { x: 200 + 2 * L, y: 200 }, true)!.pair).toBeUndefined();
  });

  it('reads an arrow from a triple bond back as on that bond, at any angle and label size, so Clean Up Arrow keeps it', () => {
    for (const size of [10, 12, 16]) for (let deg = 0; deg < 360; deg += 30) {
      const u = { x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) };
      const { doc, n, cn } = build((at, join) => { const a = at(-u.x, -u.y), c = at(0, 0), n = at(u.x, u.y, 7); join(a, c); return { n, cn: join(c, n, 3) }; });
      doc.style = { ...doc.style, labelSize: size };
      const m = plainMeasure(doc);
      const p = pushArrow(doc, m, bond(cn), atom(n))!;
      // both as it was drawn, stuck to the bond, and as read from a file with nothing stuck
      for (const pin of [pushPins(doc, p), undefined]) {
        const again = cleanUpArrow(doc, m, doc.arrows.get(draw(doc, p, { pin }))!)!;
        expect(again.start, `${size} pt, ${deg}°`).toEqual(bond(cn));
      }
    }
  });

  it('Clean Up Arrow moves an arrow off a minus charge onto a lone pair it draws, once for two arrows, in one undo step', () => {
    const { doc, m, n, c, d } = build((at) => ({ n: at(-3, 0, 8, { charge: -1 }), c: at(0, 0, 6, { charge: 1 }), d: at(0, 0.8, 6, { charge: 1 }) }));
    arrowRules.fromMinus = true;
    const ids = [c, d].map((x) => draw(doc, pushArrow(doc, m, atom(n), atom(x), { addPair: true })!));
    expect(doc.shapes.size).toBe(0);
    arrowRules.fromMinus = false;
    const p = editor(doc);
    for (const id of ids) p.sel.arrows.add(id);
    expect(p.cleanUpArrows()).toBe(2);
    expect([...doc.shapes.values()].map((s) => s.symbol).filter((s) => s === 'LonePair')).toEqual(['LonePair']);
    doc.undo();
    expect(doc.shapes.size).toBe(0);
  });

  it('dragging an arrow\'s tail onto an anion gives the lone pair to draw there', () => {
    const { doc, m, co, o, n } = acetone();
    const id = draw(doc, pushArrow(doc, m, bond(co), atom(o))!);
    const N = doc.atoms.get(n)!;
    const got = editor(doc).snapPushEnd(doc.arrows.get(id)!, 'tail', { x: N.x, y: N.y });
    expect(got.push.pair).toBeDefined();
    expect(got.patch.tail).toEqual(got.push.tail);
  });

  it('keeps a U-shaped arrow that was shaped by hand when its end is dragged, and draws a new U for one that was not', () => {
    for (const bent of [true, false]) {
      const { doc, m, co, o, c } = acetone();
      const r = pushArrow(doc, m, bond(co), atom(o))!;
      const bez = r.bez!.map((q) => ({ x: q.x, y: bent ? q.y * 1.3 : q.y }));
      const id = draw(doc, r, { bez, ...(r.ellipse && !bent ? { ellipse: r.ellipse } : {}), ...(bent ? { bent: true } : {}) });
      const C = doc.atoms.get(c)!, N = doc.atoms.get(o)!;
      const got = editor(doc).snapPushEnd(doc.arrows.get(id)!, 'head', { x: N.x, y: N.y });
      expect(got.patch.bez).toBeDefined();
      // (kept, but for its last bend turned to come in at the atom)
      if (bent) { expect(got.patch.bez).toHaveLength(bez.length); expect(got.patch.ellipse).toBeUndefined(); expect(Math.abs(turnOf(got.patch) - turnOf(doc.arrows.get(id)!))).toBeLessThan(30); } else expect(got.patch.ellipse).toBeDefined();
      expect(dist(got.patch.head, N)).toBeLessThan(dist(got.patch.head, C));
    }
  });

  it('Clean Up Arrow, Flip Arrow Bend, Reverse Direction and turning the drawing over keep a short arrow a U', () => {
    const { doc, m, co, o } = acetone();
    const id = draw(doc, pushArrow(doc, m, bond(co), atom(o))!, { bez: undefined, sweep: 3.4 });
    const p = editor(doc);
    p.sel.arrows.add(id);
    expect(p.cleanUpArrows()).toBe(1);
    const u = doc.arrows.get(id)!;
    expect(u.ellipse).toBeDefined();
    expect(p.flipArrowBend()).toBe(1);
    const flipped = doc.arrows.get(id)!;
    const top = (r: typeof u) => { const q = arrowPath(r, 20); return q[q.length >> 1].x - r.tail.x; };
    expect(top(flipped) * top(u)).toBeLessThan(0);
    expect(turnOf(flipped)).toBeCloseTo(turnOf(u), 3);
    // (the diamond handles read the ellipse, so it must be the flipped arrow's)
    expect(arrowEllipse(flipped)).toBeTruthy();
    expect(p.reverseArrows()).toBe(1);
    const back = doc.arrows.get(id)!;
    expect(turnOf(back)).toBeCloseTo(turnOf(u), 3);
    expect(arrowEllipse(back)).toBeTruthy();
    p.sel.atoms = new Set(doc.atoms.keys());
    p.flip('h');
    expect(doc.arrows.get(id)!.head.x).not.toBeCloseTo(back.head.x, 3);
    expect(arrowEllipse(doc.arrows.get(id)!)).toBeTruthy();
  });

  it('gives up an arrow drawn through points when what it starts from is deleted', () => {
    const { doc, n } = acetone();
    const p = editor(doc);
    const N = doc.atoms.get(n)!;
    p.startRoute({ x: N.x, y: N.y });
    doc.edit('Delete', () => doc.removeAtom(n));
    expect(() => p.routeClick({ x: 200, y: 200 })).not.toThrow();
    expect(p.route).toBeNull();
    expect(p.finishRoute()).toBe(false);
  });

  it('takes an arrow from a plain minus sign moved off its label as from its atom, and lights up no plus sign', () => {
    const { doc, n, minus, plus, c } = build((at, _j, sym) => ({ n: at(0, 0, 8, { charge: -1, hideCharge: true }), minus: sym('Minus', 0.5, 0.4), c: at(4, 0, 6, { charge: 1 }), plus: sym('CirclePlus', 4.4, 0.4) }));
    const C = doc.atoms.get(c)!, s = doc.shapes.get(minus)!;
    const at = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    doc.edit('pin', () => doc.updateShape(minus, { pin: makePin(doc, 'atom', [n], at)! }));
    const p = editor(doc);
    const push = p.pushFor({ start: at, last: C, path: [at, C], hit: { kind: 'shape', id: minus }, alt: false }, C);
    expect(push.start).toEqual(atom(n));
    expect(push.pair).toBeDefined();
    expect(p.arrowSpot({ kind: 'shape', id: plus })).toBeNull();
  });

  it('treats the plain curved and S-shaped arrow tools, whose style says nothing of a head, as moving two electrons', () => {
    // a methyl radical has one electron no pair; a fishhook may start at it, a full arrow may not
    const { doc, rad, c } = build((at) => ({ rad: at(0, 0, 6, { radical: 'doublet' }), c: at(3, 0, 6, { charge: 1 }) }));
    const R = doc.atoms.get(rad)!, C = doc.atoms.get(c)!;
    const drag = { start: { x: R.x, y: R.y }, last: { x: C.x, y: C.y }, path: [{ x: R.x, y: R.y }, { x: C.x, y: C.y }], hit: { kind: 'atom', id: rad }, alt: false };
    for (const s of [false, true]) {
      const kind = (style: object) => editor(doc, { sweep: 2, ...(s ? { s } : {}), ...style }).pushFor(drag, C)?.start?.kind;
      expect(kind({})).toBe('point');
      expect(kind({ headStyle: 'halfLeft' })).toBe('atom');
    }
  });

  it('gives a triplet carbene no lone pair, and a singlet one its pair', () => {
    // CH2: two unpaired electrons as a triplet, one pair as a singlet (Gold Book, "carbenes")
    const { doc, m, t, s, c } = build((at) => ({ t: at(0, 0, 6, { radical: 'triplet' }), s: at(0, 4, 6, { radical: 'singlet' }), c: at(3, 2, 6, { charge: 1 }) }));
    expect(startAt(doc, atom(t), 2)).toBeNull();
    expect(startAt(doc, atom(t), 1)).toEqual(atom(t));
    expect(startAt(doc, atom(s), 2)).toEqual(atom(s));
    expect(pushArrow(doc, m, atom(t), atom(c), { addPair: true, fishhook: true })?.pair).toBeUndefined();
    expect(pushArrow(doc, m, atom(s), atom(c), { addPair: true })?.pair).toBeDefined();
  });

  it('draws the lone pair an S-shaped arrow starts from, and does not end a pair in a gap beside a full atom', () => {
    const { doc, m, n, c, cl } = build((at) => ({ n: at(0, 0, 8, { charge: -1 }), c: at(3, 0, 6, { charge: 1 }), cl: at(0, 3, 17, { charge: -1 }) }));
    const p = pushArrow(doc, m, atom(n), atom(c), { s: true, addPair: true })!;
    expect(p.bez).toBeDefined();
    expect(p.pair).toBeDefined();
    expect(dist(p.pair!.at, p.tail)).toBeLessThan(0.4 * L);
    expect(endAt(doc, atom(n), { kind: 'gap', a1: n, a2: c })).toEqual({ kind: 'gap', a1: n, a2: c });
    expect(endAt(doc, atom(n), { kind: 'gap', a1: n, a2: cl })).toBeNull();
  });

  it('Clean Up Arrow adds no lone pair for a curved arrow made plain', () => {
    for (const kind of ['plain', 'mechanism'] as const) {
      const { doc, m, n, c } = build((at) => ({ n: at(0, 0, 8, { charge: -1 }), c: at(3, 0, 6, { charge: 1 }) }));
      const id = draw(doc, pushArrow(doc, m, atom(n), atom(c))!, { kind });
      const ed = editor(doc);
      ed.sel.arrows.add(id);
      ed.cleanUpArrows();
      expect([...doc.shapes.values()].filter((s) => s.symbol === 'LonePair')).toHaveLength(kind === 'plain' ? 0 : 1);
    }
  });
});
