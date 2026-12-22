// @vitest-environment jsdom
//
// Arrow marks brought up to ChemDraw: a no-go arrow struck out with a cross or a hash, and a
// dipole arrow's crossed tail, on straight and curved arrows.

import { describe, it, expect } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { recordPicture } from '../src/render/picture';
import { arrowEllipseFrame, ellipseArrow, arrowEllipse, arrowHandles, dragArrowHandle, arrowMid, arcSpan, arcRatio, angleOfRatio, spanArrow, upright } from '../src/objects';
import type { Item } from '../src/render/vector';

function ed<T>(doc: Doc, f: () => T): T { let r!: T; doc.edit('t', () => { r = f(); }); return r; }

/** The straight strokes of a picture of one arrow (leaving out the head's outline). */
function strokes(extra: Partial<Arrow>): [number, number, number, number][] {
  const doc = new Doc();
  ed(doc, () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 70, y: 0 }, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ...extra }));
  const out: [number, number, number, number][] = [];
  for (const i of recordPicture(doc)!.items as Item[]) {
    if (i.kind !== 'path' || !i.stroke) continue;
    let at: { x: number; y: number } | null = null;
    for (const s of i.segs) {
      if (s.k === 'M') at = s;
      else if (s.k === 'L' && at) { out.push([at.x, at.y, s.x, s.y]); at = s; }
    }
  }
  return out;
}
const across = (ls: [number, number, number, number][]) => ls.filter(([, y1, , y2]) => Math.abs(y2 - y1) > 1);

describe('arrow marks', () => {
  it('draws the cross, hash and dipole on a square-bend shaft', () => {
    const elbow = { elbow: true, head: { x: 70, y: 30 } };
    for (const noGoKind of [undefined, 'hash'] as const) {
      const lines = strokes({ ...elbow, noGo: true, noGoKind });
      const marks = lines.filter(([x, y, a, b]) => Math.abs(x - a) > 1 && Math.abs(y - b) > 1);
      expect(marks).toHaveLength(2);
      for (const [x, , a] of marks) expect((x + a) / 2).toBeCloseTo(35);
    }
    const dipole = strokes({ ...elbow, dipole: true });
    expect(dipole.some(([x, y, a, b]) => x === a && x > 0 && x < 5 && y * b < 0)).toBe(true);
    // ends almost together, the route going up out of one side and back down into the other: still marked
    const loop = strokes({ elbow: true, head: { x: 0.05, y: 0 }, from: { shape: 1, port: 0 }, to: { shape: 2, port: 0 }, noGo: true });
    expect(loop.filter(([x, y, a, b]) => Math.abs(x - a) > 1 && Math.abs(y - b) > 1)).toHaveLength(2);
  });

  it('strikes a no-go arrow out with a cross in the middle', () => {
    const ls = across(strokes({ noGo: true }));
    expect(ls).toHaveLength(2);
    // the two strokes slope opposite ways and cross at the middle
    expect(Math.sign(ls[0][3] - ls[0][1]) * Math.sign(ls[0][2] - ls[0][0])).toBe(-Math.sign(ls[1][3] - ls[1][1]) * Math.sign(ls[1][2] - ls[1][0]));
    for (const [x1, , x2] of ls) expect((x1 + x2) / 2).toBeCloseTo(35, 3);
  });

  it('strikes a hashed no-go arrow out with two parallel strokes', () => {
    const ls = across(strokes({ noGo: true, noGoKind: 'hash' }));
    expect(ls).toHaveLength(2);
    const slope = ([x1, y1, x2, y2]: number[]) => (y2 - y1) / (x2 - x1);
    expect(slope(ls[0])).toBeCloseTo(slope(ls[1]), 6);
    expect(Math.abs(ls[0][0] - ls[1][0])).toBeGreaterThan(1);
  });

  it('crosses a dipole arrow near its tail, square to the shaft', () => {
    const ls = across(strokes({ dipole: true }));
    expect(ls).toHaveLength(1);
    expect(ls[0][0]).toBeCloseTo(ls[0][2], 6);
    expect(ls[0][0]).toBeGreaterThan(1);
    expect(ls[0][0]).toBeLessThan(70 * 0.2);
  });

  it('puts a curved arrow’s marks on its arc', () => {
    const doc = new Doc();
    const r = ed(doc, () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 70, y: 0 }, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: true, equilibrium: false, sweep: Math.PI / 2, headLength: 6, headWidth: 1.5 }));
    // the arc's middle is off the chord; the cross's strokes meet there, not on the chord
    const ls = strokes({ noGo: true, sweep: r.sweep });
    const mids = ls.filter(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) < 12 && Math.hypot(x2 - x1, y2 - y1) > 1).map(([x1, y1, x2, y2]) => (y1 + y2) / 2);
    expect(mids.length).toBe(2);
    for (const y of mids) expect(Math.abs(y)).toBeGreaterThan(5);
  });

  describe('elliptical arcs', () => {
    const arc = (sweep: number) => ({ tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, sweep, bez: undefined, ellipse: undefined } as unknown as Arrow);

    for (const sweep of [Math.PI / 2, -2]) {
      it(`reads a circular arc (sweep ${sweep.toFixed(2)}) as a circle and builds it back unchanged`, () => {
        const f = arrowEllipseFrame(arc(sweep))!;
        const back = ellipseArrow(f.c, f.u, f.v, f.t0, f.sweep);
        expect(back.tail.x).toBeCloseTo(0, 6); expect(back.tail.y).toBeCloseTo(0, 6);
        expect(back.head.x).toBeCloseTo(60, 6); expect(back.head.y).toBeCloseTo(0, 6);
        expect(back.sweep).toBeCloseTo(sweep, 6);
        expect(back.bez).toBeUndefined();
      });

      it(`stretches the arc (sweep ${sweep.toFixed(2)}) into an ellipse ChemDraw can keep`, () => {
        const r = arc(sweep);
        const f = arrowEllipseFrame(r)!;
        const e = { ...r, ...ellipseArrow(f.c, f.u, { x: f.v.x * 0.5, y: f.v.y * 0.5 }, f.t0, f.sweep) } as Arrow;
        expect(e.bez?.length).toBeGreaterThan(1);
        expect(arrowEllipse(e)).not.toBeNull();
        const g = arrowEllipseFrame(e)!;
        // the same ellipse, the same turn, and the arc's middle still on it
        expect(Math.hypot(g.u.x, g.u.y) / Math.hypot(g.v.x, g.v.y)).toBeCloseTo(2, 4);
        expect(Math.abs(g.sweep)).toBeCloseTo(Math.abs(sweep), 4);
        const m = arrowMid(e);
        const det = g.u.x * g.v.y - g.u.y * g.v.x, dx = m.x - g.c.x, dy = m.y - g.c.y;
        const a = (dx * g.v.y - dy * g.v.x) / det, b = (g.u.x * dy - g.u.y * dx) / det;
        expect(a * a + b * b).toBeCloseTo(1, 2);
      });
    }

    describe('width and height handles', () => {
      const at = (r: Arrow, which: string) => arrowHandles(r).find((h) => h.which === which)!.at;
      const tilt = (r: Arrow) => ({ ...r, head: { x: 60 * Math.cos(0.7), y: 60 * Math.sin(0.7) } }) as Arrow;
      const ends = (r: Arrow, q: Partial<Arrow>) => {
        expect(Math.hypot(q.tail!.x - r.tail.x, q.tail!.y - r.tail.y)).toBeLessThan(1e-9);
        expect(Math.hypot(q.head!.x - r.head.x, q.head!.y - r.head.y)).toBeLessThan(1e-9);
      };

      for (const sweep of [-162 * Math.PI / 180, 1.2, 4]) for (const turn of [false, true]) {
        const base = { ...(turn ? tilt(arc(sweep)) : arc(sweep)), id: 1 } as Arrow;

        it(`width (sweep ${sweep.toFixed(1)}${turn ? ', turned' : ''}): follows the pointer, with no jump and the ends and height fixed`, () => {
          const s0 = arcSpan(base)!, h0 = at(base, 'ea');
          const l = Math.hypot(s0.half.x, s0.half.y), u = { x: s0.half.x / l, y: s0.half.y / l };
          let last = h0;
          for (let k = 0; k <= 60; k++) {
            const p = { x: h0.x + u.x * k * 0.5, y: h0.y + u.y * k * 0.5 };
            const q = dragArrowHandle(base, 'ea', p, true);
            ends(base, q);
            const r = { ...base, ...q } as Arrow, s = arcSpan(r)!, h = at(r, 'ea');
            expect(Math.hypot(s.top.x, s.top.y) / Math.hypot(s0.top.x, s0.top.y)).toBeCloseTo(1, 2);
            expect(Math.hypot(h.x - last.x, h.y - last.y)).toBeLessThan(0.8);
            if (s.angle < 2.8) expect(Math.abs((h.x - p.x) * u.x + (h.y - p.y) * u.y)).toBeLessThan(0.3);
            last = h;
          }
        });

        it(`height (sweep ${sweep.toFixed(1)}${turn ? ', turned' : ''}): follows the pointer past a circle, with the ends and width fixed`, () => {
          // an ellipse to start from
          const e = { ...base, ...dragArrowHandle(base, 'ea', { x: at(base, 'ea').x + (base.head.x - base.tail.x) * 0.2, y: at(base, 'ea').y + (base.head.y - base.tail.y) * 0.2 }, true) } as Arrow;
          const s0 = arcSpan(e)!, l = Math.hypot(s0.top.x, s0.top.y);
          for (let k = 0.3; k < 3; k += 0.01) {
            const p = { x: s0.mid.x + s0.top.x * k, y: s0.mid.y + s0.top.y * k };
            const q = dragArrowHandle(e, 'eb', p, true);
            ends(e, q);
            const s = arcSpan({ ...e, ...q } as Arrow)!;
            expect(Math.hypot(s.top.x, s.top.y) / (k * l)).toBeCloseTo(1, 2);
            expect(s.angle).toBeCloseTo(s0.angle, 3);
          }
        });
      }

      it('snaps to a circle, and Alt stops it', () => {
        const r = { ...arc(Math.PI / 2), id: 1 } as Arrow, h = at(r, 'ea');
        const wide = { ...r, ...dragArrowHandle(r, 'ea', { x: h.x + 8, y: h.y }, false) } as Arrow;
        expect(wide.ellipse).toBeDefined();
        expect(arrowHandles(wide).map((x) => x.which)).toEqual(['tail', 'head', 'ea', 'eb']);
        const round = dragArrowHandle(wide, 'ea', { x: h.x + 0.1, y: h.y }, false);
        expect(round.bez).toBeUndefined();
        expect(Math.abs(round.sweep!)).toBeCloseTo(Math.PI / 2, 1);
      });

      it('keeps a fishhook’s barb outside when the height is dragged through the ends', () => {
        const r = { ...arc(2), id: 1, headStyle: 'halfLeft' } as Arrow;
        const e = { ...r, ...dragArrowHandle(r, 'ea', { x: at(r, 'ea').x + 6, y: at(r, 'ea').y }, true) } as Arrow;
        const s = arcSpan(e)!;
        const over = dragArrowHandle(e, 'eb', { x: s.mid.x - s.top.x, y: s.mid.y - s.top.y }, true);
        expect(over.headStyle).toBe('halfRight');
        const on = arcSpan({ ...e, ...over } as Arrow)!;
        expect(on.top.y * s.top.y).toBeLessThan(0);
      });

      it('keeps the ends of a tilted ellipse from a file', () => {
        const e = { ...arc(1), id: 1, ...ellipseArrow({ x: 0, y: 0 }, { x: 30, y: 20 }, { x: -10, y: 15 }, 0.3, 2.2) } as Arrow;
        const h = at(e, 'ea');
        const q = dragArrowHandle(e, 'ea', { x: h.x, y: h.y }, true);
        ends(e, q);
        const s = arcSpan(e)!, t = arcSpan({ ...e, ...q } as Arrow)!;
        expect(t.top.x).toBeCloseTo(s.top.x, 3); expect(t.top.y).toBeCloseTo(s.top.y, 3); expect(t.angle).toBeCloseTo(s.angle, 3);
      });

      it('leaves a shallow arc as it is until the pointer moves, and gives nearly flat or closed arcs no width handle', () => {
        const r = { ...arc(0.15), id: 1 } as Arrow, h = at(r, 'ea');
        const q = dragArrowHandle(r, 'ea', h, true);
        expect(q.sweep).toBeCloseTo(0.15, 3);
        for (const sweep of [1e-7, 2 * Math.PI, 6.27]) {
          const odd = { ...arc(sweep), id: 1 } as Arrow;
          expect(arrowHandles(odd).map((x) => x.which)).not.toContain('ea');
          expect(arcSpan(odd)).toBeNull();
        }
      });

      it('makes a leaning ellipse from a file a circle at 100%', () => {
        const e = { ...arc(1), id: 1, ...ellipseArrow({ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 20 }, 0.3, 2.2) } as Arrow;
        // (axes 40 and 20, leaning a little from the line between its ends)
        // (measured along that line and square to it: how far an ellipse reaches in a direction is √(a²cos² + b²sin²))
        const s0 = arcSpan(e)!, lean = Math.atan2(s0.half.y, s0.half.x), reach = (t: number) => Math.hypot(40 * Math.cos(t), 20 * Math.sin(t));
        expect(arcRatio(s0)).toBeCloseTo(reach(lean) / reach(lean + Math.PI / 2), 4);
        const s = upright(arcSpan(e)!);
        const round = { ...e, ...spanArrow(e, { ...s, angle: angleOfRatio(s, 1) }) } as Arrow;
        expect(round.bez).toBeUndefined();
        expect(arcRatio(arcSpan(round)!)).toBeCloseTo(1, 3);
      });

      it('reads Width/Height as 100% for a circle, and more when wider', () => {
        const s = arcSpan(arc(2))!;
        expect(arcRatio(s)).toBeCloseTo(1, 6);
        const wide = spanArrow(arc(2), { ...s, angle: angleOfRatio(s, 1.5) });
        expect(arcRatio(arcSpan({ ...arc(2), ...wide } as Arrow)!)).toBeCloseTo(1.5, 3);
      });

      it('bends a curved arrow smoothly, in 15° steps with Shift, and a straight one in steps', () => {
        const r = { ...arc(1), id: 1 } as Arrow;
        const m = arrowMid({ ...r, sweep: 1.13 });
        expect(dragArrowHandle(r, 'mid', m, false).sweep).toBeCloseTo(1.13, 6);
        expect(dragArrowHandle(r, 'mid', m, false, true).sweep).toBeCloseTo((60 * Math.PI) / 180, 6);
        expect(dragArrowHandle({ ...r, sweep: 0 }, 'mid', m, false).sweep).toBeCloseTo((60 * Math.PI) / 180, 6);
      });
    });
  });
});
