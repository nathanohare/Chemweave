// @vitest-environment jsdom
//
// How a short mechanism arrow (from one of an atom's own bonds onto that atom) and one that would be
// nearly straight are drawn, and that arrows, charges and lone pairs of hidden figures, group labels
// and arrows already drawn are treated as they should be. The structures are built here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { RADICAL_DOT } from '../src/render/radical-dots';
import { arrowClash, arrowGaps, arrowPath, arrowRules, bondMiddle, isSBez, pushArrow, PAIR_SIZE, pushPins, signReach, SMALL_HEAD, symbolAt, symbolPin, symbolSpot, type PushArrow, type PushEnd } from '../src/chem/mechanism';
import type { Measure } from '../src/editor/arrange';
import { inkDistance, inkReach } from '../src/chem/label-ink';
import { chargesByAtoms } from '../src/chem/charge-signs';
import { makePin, mapCurve, mirrorBend } from '../src/chem/pins';
import { arrowEllipse, arrowEllipseFrame, ellipseArrow } from '../src/objects';
import { nativeDrawing, nativeDrawingText } from '../src/io/clipboard';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { dist, distToSegment, dot, norm, sub, type Vec } from '../src/geom';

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

const L = new Doc().style.bondLength, DEG = Math.PI / 180;
const atom = (id: number): PushEnd => ({ kind: 'atom', id });
const bond = (id: number): PushEnd => ({ kind: 'bond', id });
const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;
const off = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / DEG;

/** Builds a drawing in bond lengths, y up. */
function build<T>(f: (at: (x: number, y: number, z?: number, more?: object) => number, join: (a: number, b: number, order?: 1 | 2 | 3) => number) => T) {
  const doc = new Doc();
  const ids = doc.edit('build', () => f(
    (x, y, z = 6, more = {}) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id,
    (a, b, order = 1) => doc.addBond(a, b, order).id,
  ));
  return { doc, m: plainMeasure(doc), ...ids };
}
const draw = (doc: Doc, p: PushArrow, more: object = {}): number =>
  doc.edit('arrow', () => doc.addArrow({ ...LOOK, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), ...(p.ellipse ? { ellipse: p.ellipse } : {}), pin: pushPins(doc, p), ...more }).id);
const editor = (doc: Doc) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ed as any;
};
const signs = (doc: Doc) => [...doc.shapes.values()].filter((s: Shape) => s.symbol === 'Plus' || s.symbol === 'Minus');

/** An oxonium's O with an H and two carbons on it, the whole turned round by `turn` degrees. */
const oxonium = (turn: number, angles: number[]) => build((at, join) => {
  const u = (deg: number): [number, number] => [Math.cos((turn + deg) * DEG), Math.sin((turn + deg) * DEG)];
  const o = at(0, 0, 8, { charge: 1 }), h = at(...u(angles[0]), 1);
  for (const a of angles.slice(1)) join(o, at(...u(a)));
  return { o, h, oh: join(o, h) };
});

describe('a short arrow from a bond onto its own atom', () => {
  it('leaves the bond at a right angle and points right at the atom, whichever way the bond runs', () => {
    for (const angles of [[60, 180, 300], [90, 180, 0], [60]]) for (let turn = 0; turn < 360; turn += 30) {
      const { doc, m, o, h, oh } = oxonium(turn, angles);
      const r = pushArrow(doc, m, bond(oh), atom(o))!, pts = arrowPath(r, 200), O = doc.atoms.get(o)!, H = doc.atoms.get(h)!;
      expect(Math.abs(off(sub(pts[2], pts[0]), sub(O, H)) - 90)).toBeLessThan(12);
      // the head goes from where its base sits on the line to its tip
      const size = 0.8 * doc.style.lineWidth * SMALL_HEAD.length, base = pts.findLast((p) => dist(p, r.head) >= size)!;
      expect(off(sub(r.head, base), sub(O, r.head))).toBeLessThan(15);
      expect(dist(r.head, O)).toBeLessThan(0.8 * L);
      // the line goes out well past the head before it turns back, so there is white behind the head
      expect(Math.max(...pts.map((p) => dot(sub(r.head, p), norm(sub(O, r.head))))) / size).toBeGreaterThan(1.6);
    }
  });

  it('stays an arc of an ellipse, with its width and height handles, through the clipboard and a binary ChemDraw file', () => {
    const { doc, m, o, oh } = oxonium(0, [60, 180, 300]);
    const was = arrowEllipse(doc.arrows.get(draw(doc, pushArrow(doc, m, bond(oh), atom(o))!))!)!;
    expect(was).not.toBeNull();
    const pasted = nativeDrawing(nativeDrawingText(doc))!, file = readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(doc)))).doc;
    for (const back of [pasted, file]) {
      const e = arrowEllipse([...back.arrows.values()][0])!;
      expect(e).not.toBeNull();
      expect(e.angularSize).toBeCloseTo(was.angularSize, 0);
      expect(dist(e.major, e.center)).toBeCloseTo(dist(was.major, was.center), 0);
    }
  });
});

describe('the space beyond an arrow\'s head', () => {
  /** How far a head is from the letters of an atom's label. */
  const toLetters = (doc: Doc, m: ReturnType<typeof plainMeasure>, id: number, p: Vec) => Math.min(...m.atomInk!(doc.atoms.get(id)!).map((ink) => inkDistance(p, ink)));

  it('is the same at a letter whichever way the arrow comes in, at a bond and at a carbon, and the one set in Settings', () => {
    try {
      for (const set of [null, 0.5, 3]) {
        arrowGaps.end = set;
        const gap = set ?? 0.1 * L;
        // onto a letter: a short arrow from its own bond, turned all the way round
        for (let turn = 0; turn < 360; turn += 45) {
          const { doc, m, o, oh } = oxonium(turn, [60, 180, 300]);
          expect(toLetters(doc, m, o, pushArrow(doc, m, bond(oh), atom(o))!.head)).toBeCloseTo(gap, 2);
        }
        // onto a bond, from the lone pair beside it, and onto a bare carbon with only bonds behind it
        const { doc, m, o, c, co, n } = build((at, join) => {
          const c = at(0, 0), o = at(0, 1, 8, { charge: -1 }), n = at(3, 0.2, 7);
          join(c, at(-0.87, -0.5)); join(c, at(-0.87, 0.5));
          return { c, o, co: join(c, o), n };
        });
        const [C, O] = [doc.atoms.get(c)!, doc.atoms.get(o)!];
        expect(distToSegment(pushArrow(doc, m, atom(o), bond(co))!.head, C, O)).toBeCloseTo(gap + doc.style.lineWidth / 2, 2);
        expect(dist(pushArrow(doc, m, atom(n), atom(c))!.head, C)).toBeCloseTo(gap, 1);
      }
    } finally { arrowGaps.end = null; }
  });

  it('is kept from the second line of a double bond drawn to one side', () => {
    for (const side of [1, -1] as const) {
      const { doc, m, c, o, co, n } = build((at, join) => {
        const c = at(0, 0), o = at(0, 1, 8), n = at(-3, 0.9, 7), co = join(c, o, 2);
        join(c, at(-0.87, -0.5)); join(c, at(0.87, -0.5));
        return { c, o, co, n };
      });
      doc.edit('side', () => { doc.updateBond(co, { dpos: side === 1 ? 'left' : 'right' }); });
      const head = pushArrow(doc, m, atom(n), atom(c))!.head, C = doc.atoms.get(c)!, O = doc.atoms.get(o)!;
      // (its two lines: the one from atom to atom, and one as far again beyond the middle of the two)
      const second = 2 * (bondMiddle(doc, m, co).x - C.x);
      expect(Math.abs(second)).toBeGreaterThan(1);
      for (const x of [0, second]) expect(distToSegment(head, { x: C.x + x, y: C.y }, { x: O.x + x, y: O.y })).toBeGreaterThan(0.09 * L);
    }
  });

  it('from a letter to a lone pair is the same all round it, a little more than a head\'s', () => {
    const { doc, m, o } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }); join(o, at(-1, 0)); return { o }; });
    for (let deg = 0; deg < 360; deg += 15) {
      const at = symbolAt(doc, m, o, { x: Math.cos(deg * DEG), y: Math.sin(deg * DEG) }, PAIR_SIZE);
      expect(inkDistance(at, m.atomInk!(doc.atoms.get(o)!)[0])).toBeCloseTo(0.2 * L, 2);
    }
  });

  it('is measured right from letters with two corners all but on one another', () => {
    // a square with one corner doubled, at a place where the two round apart
    const ink = [100.1, 100.1, 110.1, 100.1, 110.1, 110.1, 110.1 - 1e-13, 110.1 + 1e-14, 100.1, 110.1];
    expect(inkDistance({ x: 105, y: 105 }, ink)).toBe(0);
    expect(inkDistance({ x: 112.1, y: 105 }, ink)).toBeCloseTo(2, 9);
    expect(inkReach({ x: 105, y: 105 }, { x: 1, y: 0 }, [ink], 2)).toBeCloseTo(7.1, 4);
    // never near it
    expect(inkReach({ x: 105, y: 130 }, { x: 1, y: 0 }, [ink], 2)).toBe(0);
  });
});

describe('an arrow from a lone pair onto its atom\'s own bond', () => {
  it('leaves the lone pair outward, comes in square to the bond, and stays small', () => {
    // an alkoxide on a carbon with three other bonds, and an enolate
    for (const enolate of [false, true]) for (let turn = 0; turn < 360; turn += 60) {
      const { doc, m, c, o, co } = build((at, join) => {
        const u = (deg: number, r = 1): [number, number] => [r * Math.cos((turn + deg) * DEG), r * Math.sin((turn + deg) * DEG)];
        const c = at(0, 0), o = at(...u(90), 8, { charge: -1 });
        for (const a of enolate ? [210, 330] : [180, 270, 0]) join(c, at(...u(a)), enolate && a === 330 ? 2 : 1);
        return { c, o, co: join(c, o) };
      });
      const r = pushArrow(doc, m, atom(o), bond(co), { addPair: true })!, pts = arrowPath(r, 200), C = doc.atoms.get(c)!, O = doc.atoms.get(o)!;
      expect(r.pair).toBeTruthy();
      const size = 0.8 * doc.style.lineWidth * SMALL_HEAD.length, base = pts.findLast((p) => dist(p, r.head) >= size)!;
      const square = off(sub(r.head, base), sub(O, C));
      expect(Math.abs(square - 90)).toBeLessThan(25);
      // (a pair at 90° to the bond: the arrow may set off up to 45° toward the bond, for a rounder curve)
      expect(off(sub(pts[4], pts[0]), sub(r.tail, O))).toBeLessThan(46);
      for (const p of pts) expect(distToSegment(p, C, O)).toBeLessThan(1.1 * L);
    }
  });
});

describe('where the lone pair of an arrow into its atom\'s own bond goes', () => {
  const ang = (d: Vec) => (Math.round(Math.atan2(d.y, d.x) / DEG) + 360) % 360;
  const from = (z: number, bondsAt: number[], more: object) => {
    const { doc, m, a, first } = build((at, join) => {
      const a = at(0, 0, z, more);
      const ids = bondsAt.map((t) => join(a, at(Math.cos(t * DEG), -Math.sin(t * DEG))));
      return { a, first: ids[0] };
    });
    const r = pushArrow(doc, m, atom(a), bond(first), { addPair: true })!;
    expect(r.pair).toBeTruthy();
    return ang(sub(r.pair!.at, doc.atoms.get(a)!));
  };
  // (angles on the page, y down)
  it('is at 90° to the single bond, on a nitro group\'s or an enolate\'s oxygen', () => {
    for (let t = 0; t < 360; t += 30) {
      const at = from(8, [t], { charge: -1 });
      expect([(t + 90) % 360, (t + 270) % 360]).toContain(at);
    }
  });
  it('straddles the corner of a carbanion\'s two bonds, outside them', () => {
    for (const t of [30, 90, 150, 210, 270, 330]) expect(from(6, [t, t + 120], { charge: -1 })).toBe((t + 240) % 360);
  });
});

describe('fishhook arrows', () => {
  it('two from one bond, one to each atom, are on opposite sides of it', () => {
    for (let turn = 0; turn < 180; turn += 45) {
      const { doc, m, a, b, ab } = build((at, join) => {
        const a = at(0, 0, 35), b = at(1.4 * Math.cos(turn * DEG), 1.4 * Math.sin(turn * DEG), 35);
        return { a, b, ab: join(a, b) };
      });
      const A = doc.atoms.get(a)!, B = doc.atoms.get(b)!, across = (p: Vec) => (B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x);
      const one = pushArrow(doc, m, bond(ab), atom(a), { fishhook: true })!;
      draw(doc, one, { headStyle: 'half-left' });
      const two = pushArrow(doc, m, bond(ab), atom(b), { fishhook: true })!;
      expect(Math.sign(across(one.head)) * Math.sign(across(two.head))).toBe(-1);
    }
  });

  // (a dot's shape is a point, or all but one once it has been moved)
  it.each([0, 1e-9])('one from a single electron starts beside the dot, on the side it leaves by (moved off by %s)', (half) => {
    const { doc, m, br, h } = build((at, join) => {
      const br = at(0, 0, 35), h = at(2.4, 0.5, 1);
      join(h, at(3.4, 0.5));
      return { br, h };
    });
    const spot = { x: 200 + 0.6 * L, y: 200 };
    doc.edit('dot', () => doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: spot.x - half, y1: spot.y - half, x2: spot.x + half, y2: spot.y + half }));
    const r = pushArrow(doc, m, atom(br), atom(h), { fishhook: true })!, pts = arrowPath(r, 200);
    expect(dist(r.tail, spot)).toBeLessThan(0.25 * L);
    // with white between the dot's edge and the line's end, so the dot is seen
    expect(Math.min(...pts.map((p) => dist(p, spot))) - RADICAL_DOT).toBeGreaterThan(0.1 * L);
    // the line, carried back from its start, runs through the dot
    expect(off(sub(pts[3], pts[0]), sub(r.tail, spot))).toBeLessThan(20);
  });
});

describe('arrows and charges', () => {
  /** A borate's B with an O–O above it and a chain to its right, as in the oxidation of an alkylborane. */
  const borate = (more: object = {}) => build((at, join) => {
    const b = at(0, 0, 5, { charge: -1, ...more }), c = at(0.87, -0.5), o = at(0, 1, 8);
    join(c, at(1.73, 0)); join(b, o); join(o, at(0, 2, 8));
    return { b, o, bc: join(b, c) };
  });
  /** The space between the drawn edge of the boron's sign and an arrow. */
  const space = (doc: Doc, id: number) => {
    const s = [...doc.shapes.values()].find((x) => /Minus/.test(x.symbol ?? ''))!, c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    return Math.min(...arrowPath(doc.arrows.get(id)!, 100).map((p) => dist(p, c))) - signReach(doc, s);
  };
  const circle = (doc: Doc, b: number, m: Measure) => doc.edit('circle', () => {
    const s = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', ...((c) => ({ x1: c.x - 2.25, y1: c.y - 2.25, x2: c.x + 2.25, y2: c.y + 2.25 }))(symbolSpot(doc, m, b, [], 4.5).at) });
    doc.updateShape(s.id, { pin: symbolPin(doc, s) });
  });

  it.each(['plain', 'circled'])('an arrow drawn past a %s charge leaves a wide space round it', (kind) => {
    const { doc, b, o, bc } = borate(kind === 'circled' ? { hideCharge: true } : {}), ed = editor(doc);
    if (kind === 'circled') circle(doc, b, ed.measure());
    let id = 0;
    doc.edit('arrow', () => { id = ed.addPushArrow(pushArrow(doc, ed.measure(), bond(bc), atom(o), { addPair: true })!, { headStyle: 'full' }).id; });
    expect(space(doc, id)).toBeGreaterThan(0.2 * L);
  });

  it.each(['plain', 'circled'])('Clean Up Arrow takes an arrow drawn over a %s charge off it, in one step', (kind) => {
    const { doc, b, o, bc } = borate({ hideCharge: true }), ed = editor(doc);
    circle(doc, b, ed.measure());
    if (kind === 'plain') doc.edit('plain', () => { for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { symbol: 'Minus' }); });
    const s = [...doc.shapes.values()][0], B = doc.atoms.get(b)!, C = doc.atoms.get(doc.bonds.get(bc)!.a2)!, O = doc.atoms.get(o)!;
    // from the bond through the sign to the O
    const tail = { x: (B.x + C.x) / 2 + 1, y: (B.y + C.y) / 2 - 1.8 }, head = { x: O.x + 0.4 * L, y: O.y + 0.1 * L };
    const id = doc.edit('bad', () => doc.addArrow({ ...LOOK, tail, head, sweep: 0, bez: [{ x: 0.5, y: 0 }], pin: { tail: makePin(doc, 'bond', [b, C.id], tail)!, head: makePin(doc, 'atom', [o], head)! } }).id);
    doc.edit('onto it', () => { const at = arrowPath(doc.arrows.get(id)!, 100)[30], r = (s.x2 - s.x1) / 2; doc.updateShape(s.id, { x1: at.x - r, y1: at.y - r, x2: at.x + r, y2: at.y + r }); });
    expect(space(doc, id)).toBeLessThan(0);
    const before = JSON.stringify(doc.arrows.get(id));
    ed.sel.arrows = new Set([id]);
    expect(ed.cleanUpArrows()).toBe(1);
    expect(space(doc, id)).toBeGreaterThan(0.15 * L);
    doc.undo();
    expect(JSON.stringify(doc.arrows.get(id))).toBe(before);
  });

  it('a circled charge is not put on the letter of an atom two bonds away', () => {
    // (as the nitrogen of the arenium ion of a nitration, whose + went onto the H of the ring carbon)
    const doc = new Doc(), m = plainMeasure(doc), n = doc.edit('n', () => doc.addAtom(200, 200, 7).id), L = doc.style.bondLength;
    const plain = symbolSpot(doc, m, n, [], 4.5).at;
    const h = doc.edit('h', () => doc.addAtom(plain.x, plain.y, 1).id), box = m.atomBoxes(doc.atoms.get(h)!)[0];
    const { x, y } = symbolSpot(doc, m, n, [], 4.5).at;
    expect(x + 2.25 <= box.x1 || x - 2.25 >= box.x2 || y + 2.25 <= box.y1 || y - 2.25 >= box.y2).toBe(true);
    expect(dist({ x, y }, doc.atoms.get(n)!)).toBeLessThan(L);
  });
  it('a circled charge on a neighboring atom\'s letter moves to a clear corner, but one an arrow starts from stays', () => {
    const { doc, b, n } = build((at, join) => {
      const b = at(0, 0, 7, { charge: -1, hideCharge: true }), n = at(0.75, 0.75, 8);
      join(b, at(-1, 0));
      return { b, n };
    });
    const B = doc.atoms.get(b)!, m = plainMeasure(doc), size = 4.5;
    const at = symbolAt(doc, m, b, norm(sub(doc.atoms.get(n)!, B)), size);
    const s = doc.edit('s', () => { const x = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: at.x - size / 2, y1: at.y - size / 2, x2: at.x + size / 2, y2: at.y + size / 2 }); doc.updateShape(x.id, { pin: makePin(doc, 'atom', [b], at)! }); return x.id; });
    doc.edit('near', () => doc.updateAtom(n, { x: at.x + 5, y: at.y - 5 }));
    doc.edit('back', () => doc.updateShape(s, { x1: at.x - size / 2, y1: at.y - size / 2, x2: at.x + size / 2, y2: at.y + size / 2 }));
    const middle = () => { const x = doc.shapes.get(s)!; return { x: (x.x1 + x.x2) / 2, y: (x.y1 + x.y2) / 2 }; };
    doc.edit('from it', () => doc.addArrow({ ...LOOK, tail: { x: at.x + 1, y: at.y + 4 }, head: { x: at.x + 40, y: at.y + 20 }, sweep: 1 }));
    const was = middle();
    doc.edit('tidy', () => chargesByAtoms(doc, m, [b]));
    expect(dist(middle(), was)).toBeLessThan(0.01);
    doc.edit('no arrow', () => { for (const r of [...doc.arrows.keys()]) doc.removeArrow(r); chargesByAtoms(doc, m, [b]); });
    expect(dist(middle(), was)).toBeGreaterThan(0.2 * L);
    expect(dist(middle(), B)).toBeLessThan(L);
  });
});

describe('an arrow that would be nearly straight', () => {
  /** An alcohol's O above and to the left of a carbonyl's C. */
  const attack = () => build((at, join) => {
    const n = at(-2.4, 0.7, 8, { just: 'left' }), c = at(0, 0), o = at(0, 1, 8);
    join(n, at(-2.9, 1.57)); join(c, o, 2); join(c, at(-0.87, -0.5)); join(c, at(0.87, -0.5));
    return { n, c };
  });
  it('is a gentle S that leaves the lone pair straight and points at the atom', () => {
    const { doc, m, n, c } = attack();
    const r = pushArrow(doc, m, atom(n), atom(c), { addPair: true })!;
    expect(isSBez(r.bez)).toBe(true);
    const pts = arrowPath(r, 100);
    expect(off(sub(r.head, pts[pts.length - 6]), sub(doc.atoms.get(c)!, r.head))).toBeLessThan(15);
  });
  it('stays one curve where one is asked for', () => {
    const { doc, m, n, c } = attack();
    expect(isSBez(pushArrow(doc, m, atom(n), atom(c), { addPair: true, arcOnly: true })!.bez)).toBe(false);
  });
});

describe('arcs of an ellipse', () => {
  it('half an ellipse stays one, the same way round, drawn either way', () => {
    for (const way of [Math.PI, -Math.PI]) {
      const r = ellipseArrow({ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 12 }, 0.3, way);
      expect(arrowEllipseFrame(r)!.sweep).toBeCloseTo(way);
    }
  });
  it('one with a point missing, as a damaged clipboard may hold, is taken as a plain curve', () => {
    const r = { ...LOOK, id: 1, tail: { x: 0, y: 0 }, head: { x: 20, y: 0 }, sweep: 0, bez: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], ellipse: {} } as unknown as Arrow;
    expect(arrowEllipse(r)).toBeNull();
    expect(mapCurve(r, (p) => p).ellipse).toBeUndefined();
    expect(mirrorBend(r).bez).toHaveLength(2);
  });
  it('a new curve given to one drops the ellipse it no longer follows', () => {
    const { doc, m, o, oh } = oxonium(0, [60, 180, 300]);
    const id = draw(doc, pushArrow(doc, m, bond(oh), atom(o))!);
    expect(doc.arrows.get(id)!.ellipse).toBeDefined();
    doc.edit('shape', () => doc.updateArrow(id, { bez: [{ x: 0.2, y: 1 }, { x: 0.8, y: 1 }] }));
    expect(doc.arrows.get(id)!.ellipse).toBeUndefined();
  });
});

describe('charges and arrows', () => {
  const over = (doc: Doc, p: Vec, more: object = {}) => doc.edit('arrow', () => doc.addArrow({ ...LOOK, tail: { x: p.x - 5, y: p.y - 5 }, head: { x: p.x + 5, y: p.y + 5 }, sweep: 0.4, ...more }).id);

  it('a hidden arrow moves no charge', () => {
    const { doc, c } = build((at, join) => { const c = at(0, 0, 6, { charge: 1 }); for (const [x, y] of [[-0.87, -0.5], [0.87, -0.5], [0, 1]]) join(c, at(x, y)); return { c }; });
    const A = doc.atoms.get(c)!;
    for (let k = 0; k < 8; k++) over(doc, { x: A.x + 0.35 * L * Math.cos((k * Math.PI) / 4), y: A.y + 0.35 * L * Math.sin((k * Math.PI) / 4) }, { ole: { hidden: true } });
    doc.edit('signs', () => chargesByAtoms(doc, plainMeasure(doc), [c]));
    expect(signs(doc)).toHaveLength(0);
  });

  it('a group label such as CO₂⁻ keeps its charge in the label', () => {
    const { doc, g } = build((at, join) => { const g = at(0, 0, 6, { label: 'CO2', charge: -1 }); join(at(-1, 0), g); return { g }; });
    const A = doc.atoms.get(g)!;
    for (const x of [0.6, 1, 1.4]) over(doc, { x: A.x + x * L, y: A.y - 0.3 * L });
    doc.edit('signs', () => chargesByAtoms(doc, plainMeasure(doc), [g]));
    expect(signs(doc)).toHaveLength(0);
  });

  it('a minus charge an arrow starts from stays where the arrow starts', () => {
    arrowRules.fromMinus = true;
    const { doc, m, o, c } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }); join(at(-1, 0), o); return { o, c: at(3, 0.6, 6, { charge: 1 }) }; });
    draw(doc, pushArrow(doc, m, atom(o), atom(c), { addPair: true })!);
    doc.edit('signs', () => chargesByAtoms(doc, plainMeasure(doc), [o]));
    expect(doc.atoms.get(o)!.hideCharge).toBeFalsy();
    expect(signs(doc)).toHaveLength(0);
  });

  it('an arrow drawn through points with only its start on an atom is stuck there, with its lone pair', () => {
    const { doc, o } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }); join(at(-1, 0), o); return { o }; });
    const ed = editor(doc);
    ed.tool = { kind: 'arrow', style: { sweep: 2, headStyle: 'full' } };
    const O = doc.atoms.get(o)!;
    ed.route = { from: atom(o), at: [{ x: O.x, y: O.y }], dirs: [null] };
    ed.finishRoute();
    const r = [...doc.arrows.values()][0];
    expect(r.pin?.tail).toBeDefined();
    expect([...doc.shapes.values()].some((s) => s.symbol === 'LonePair')).toBe(true);
    doc.undo();
    expect([doc.arrows.size, doc.shapes.size]).toEqual([0, 0]);
  });

  it('an arrow drawn before, clear by the old measure, is not seen as in the way', () => {
    // half a bond from an O's label: near, but not on it
    const { doc, m } = build((at, join) => { const c = at(0, 0); join(c, at(1, 0, 8)); return {}; });
    const r = doc.arrows.get(over(doc, { x: 200 + 1 * L, y: 200 - 1.1 * L }))!;
    expect(arrowClash(doc, m, r)).toBeLessThan(0.3);
  });
});
