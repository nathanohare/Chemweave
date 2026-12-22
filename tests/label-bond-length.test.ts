// @vitest-environment jsdom
//
// A bond stops at the letters of an atom label, not at a box around them, so its visible length stays
// the same as the structure is rotated: the corners of a box round an O stick out past the O, and cut a
// bond at 45° much shorter than one going straight up or across.

import { describe, it, expect } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { inkCut, labelInk, lerpInk, placeInk, roundInk, unionInk } from '../src/chem/label-ink';
import { layoutLabel, labelSpec } from '../src/chem/labels';
import { sceneOf } from '../src/morph/scene';
import { frame } from '../src/morph/frame';
import { paintFrame } from '../src/morph/paint';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const measure = (t: string, s: number) => arialWidth(t, s);
const L = 14.4; // the bond length of ACS Document 1996, the drawing's default style
const ANGLES = Array.from({ length: 72 }, (_, i) => i * 5);
const at = (deg: number, l = L) => ({ x: l * Math.cos((deg * Math.PI) / 180), y: l * Math.sin((deg * Math.PI) / 180) });

/** A carbon with one atom a bond length away at `deg`, and where the bond between them is drawn. */
function drawn(deg: number, z: number, extra: Partial<Atom> = {}, len = L) {
  const doc = new Doc();
  const v = at(deg, len);
  const [c, x] = doc.edit('Draw', () => {
    const c = doc.addAtom(100, 100), x = doc.addAtom(100 + v.x, 100 + v.y, z, extra);
    doc.addBond(c.id, x.id, 1);
    return [c, x];
  });
  const r = new Renderer(noCanvas, noCanvas);
  const [s, e] = r.bondEnds(doc, c, x);
  return { doc, r, c, x, s, e, length: Math.hypot(e.x - s.x, e.y - s.y) };
}
const spread = (ls: number[]) => (Math.max(...ls) - Math.min(...ls)) / L;

describe('a bond to an atom label keeps its visible length as it turns', () => {
  it('OH: the same to within 5% of a bond length at every angle', () => withMeasure(measure, () => {
    const ls = ANGLES.map((d) => drawn(d, 8).length);
    expect(spread(ls)).toBeLessThan(0.05);
    // and it neither runs into the O nor leaves most of the bond out
    expect(Math.min(...ls) / L).toBeGreaterThan(0.6);
    expect(Math.max(...ls) / L).toBeLessThan(0.72);
  }));

  it('a typed OMe, and a star point of attachment', () => withMeasure(measure, () => {
    expect(spread(ANGLES.map((d) => drawn(d, 8, { label: 'OMe' }).length))).toBeLessThan(0.05);
    expect(spread(ANGLES.map((d) => drawn(d, 6, { attach: 'Star' } as Partial<Atom>).length))).toBeLessThan(0.01);
  }));

  it('does not jump between neighboring angles, even at the corners of an N or a Cl', () => withMeasure(measure, () => {
    for (const z of [7, 8, 9, 16, 17]) {
      const ls = Array.from({ length: 360 }, (_, d) => drawn(d, z).length);
      // (labels turn from OH to HO as the bond passes the vertical, which leaves the letter on the atom where it is)
      for (let i = 0; i < 360; i++) expect(Math.abs(ls[i] - ls[(i + 1) % 360]), `${z} at ${i}`).toBeLessThan(0.06 * L);
    }
  }));

  it('leaves the margin between its end and the letters, whatever the margin, size and font width', () => withMeasure(measure, () => {
    for (const z of [7, 8, 16, 17]) for (const d of ANGLES) {
      const { r, doc, x, e } = drawn(d, z);
      const v = at(d, 1);
      for (const ink of r.atomInfo(doc, x).ink) {
        for (let i = 0; i < ink.length; i += 2) {
          const px = ink[i] - e.x, py = ink[i + 1] - e.y, along = px * v.x + py * v.y, across = py * v.x - px * v.y;
          if (Math.abs(across) < doc.style.marginWidth) expect(along).toBeGreaterThan(doc.style.marginWidth - 1e-6);
        }
      }
    }
  }));

  it('a mass number, a hydrogen or the far part of a label on the bond\'s line doesn\'t swallow the bond', () => withMeasure(measure, () => {
    // carbon-13, nitrogen-15 and oxygen-18, bonded from every side
    for (const [z, isotope] of [[6, 13], [7, 15], [8, 18]]) {
      for (let d = 0; d < 360; d++) expect(drawn(d, z, { isotope }).length / L, `${isotope} at ${d}`).toBeGreaterThan(0.5);
    }
    // typed labels in the middle of a chain
    for (const label of ['CO2', 'CH2CH2', 'SO2NH', 'NMe2', 'NH']) for (let d = 0; d < 360; d += 5) {
      const doc = new Doc(), v = at(d);
      const [x, ...cs] = doc.edit('Draw', () => {
        const x = doc.addAtom(0, 0, 7, { label }), c = doc.addAtom(v.x, v.y), e = doc.addAtom(-v.x, -v.y);
        doc.addBond(c.id, x.id, 1); doc.addBond(x.id, e.id, 1);
        return [x, c, e];
      });
      const r = new Renderer(noCanvas, noCanvas);
      for (const c of cs) { const [s, e] = r.bondEnds(doc, c, x); expect(Math.hypot(e.x - s.x, e.y - s.y) / L, `${label} at ${d}`).toBeGreaterThan(0.4); }
    }
  }));

  it('keeps the corners of a bold bond and a wedge\'s wide end off the letters when the margin is narrow', () => withMeasure(measure, () => {
    for (const display of ['bold', 'wedge', 'hashWedge'] as const) for (const d of ANGLES) {
      const doc = new Doc(), v = at(d), u = at(d, 1);
      const [c, x] = doc.edit('Draw', () => {
        doc.style = { ...doc.style, marginWidth: 0.2, boldWidth: 4 };
        const c = doc.addAtom(0, 0), x = doc.addAtom(v.x, v.y, 8);
        doc.addBond(c.id, x.id, 1, display);
        return [c, x];
      });
      const r = new Renderer(noCanvas, noCanvas), [, e] = r.bondEnds(doc, c, x), h = display === 'bold' ? 2 : 3;
      for (const ink of r.atomInfo(doc, x).ink) for (let i = 0; i < ink.length; i += 2) {
        const px = ink[i] - e.x, py = ink[i + 1] - e.y;
        if (Math.abs(py * u.x - px * u.y) < h) expect(px * u.x + py * u.y).toBeGreaterThan(0.2 - 1e-6);
      }
    }
  }));

  it('leaves the atoms where they are', () => withMeasure(measure, () => {
    const { x } = drawn(45, 8);
    expect(Math.hypot(x.x - 100, x.y - 100)).toBeCloseTo(L, 9);
  }));
});

describe('the animation and the template pictures cut bonds the same way', () => {
  it('the animation\'s first frame ends a bond where the drawing does', () => withMeasure(measure, () => {
    for (const d of [0, 30, 45, 90, 135, 200, 315]) {
      const { doc, r, c, x, s, e } = drawn(d, 8);
      const sc = sceneOf(doc, [c.id, x.id], r);
      const ids: [string, string][] = [...sc.nodes.keys()].map((k) => [k, k]);
      const bids: [string, string][] = [...sc.bonds.keys()].map((k) => [k, k]);
      const F = frame(sc, sc, { nmap: new Map(ids), bmap: new Map(bids), shifts: new Map(), slides: [] }, 0);
      const pts: number[][] = [];
      const ctx = new Proxy({}, { get: (_, k) => (k === 'moveTo' || k === 'lineTo' ? (px: number, py: number) => pts.push([px, py]) : () => ({ width: 0 })), set: () => true });
      paintFrame(ctx as unknown as CanvasRenderingContext2D, F, sc.style, 0);
      const near = (p: { x: number; y: number }) => Math.min(...pts.map(([px, py]) => Math.hypot(px - p.x, py - p.y)));
      expect(near(s)).toBeLessThan(1e-6);
      expect(near(e)).toBeLessThan(1e-6);
    }
  }));

  it('a template\'s picture draws C–OH as long at 45° as across', () => {
    const line = (deg: number) => {
      const v = at(deg, 1);
      const t = { id: 'x', name: 'x', group: 'ring', atoms: [[0, 0, 'C'], [v.x, v.y, 'O']], bonds: [[0, 1, 1]] } as unknown as Template;
      const [, x1, y1, x2, y2] = /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/.exec(templateIcon(t, 400, 100))!.map(Number);
      return Math.hypot(x2 - x1, y2 - y1);
    };
    expect(line(45) / line(0)).toBeGreaterThan(0.95);
    expect(line(45) / line(0)).toBeLessThan(1.05);
  });
});

describe('inkCut', () => {
  const lay = (el: number, size = 10) => labelInk(layoutLabel(labelSpec(el, null, 0, 0, 1, 1)!, [{ x: -1, y: 0 }], size, measure)).filter((i) => i !== null);

  it('stops short of a round mark by its radius and the margin in every direction', () => {
    for (const d of ANGLES) expect(inkCut({ x: 0, y: 0 }, at(d, 10), [roundInk(2)], 1) * 10).toBeCloseTo(3, 0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [roundInk(2)], 1) * 10).toBeCloseTo(3, 9);
  });

  it('is 0 with nothing in the way, and stays finite for a bond of no length or a label longer than the bond', () => {
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [placeInk(roundInk(2), { x: -5, y: 0 })], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [placeInk(roundInk(2), { x: 5, y: 9 })], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 0, y: 0 }, [roundInk(2)], 1)).toBe(0);
    expect(inkCut({ x: 0, y: 0 }, { x: 1, y: 0 }, lay(8), 1.6)).toBe(1);
    expect(inkCut({ x: NaN, y: 0 }, { x: 1, y: 0 }, lay(8), 1.6)).toBe(0);
  });

  it('clears the rest of the label too when the bond runs across it', () => {
    const ink = lay(8); // OH, its H to the right
    expect(inkCut({ x: 0, y: 0 }, { x: 40, y: 0 }, ink, 1.6) * 40).toBeGreaterThan(measure('O', 10) / 2 + measure('H', 10) * 0.9);
  });

  it('joins, moves and blends outlines corner by corner', () => {
    const two = unionInk([roundInk(1), placeInk(roundInk(1), { x: 4, y: 0 })]);
    expect(inkCut({ x: 0, y: 0 }, { x: 10, y: 0 }, [two], 1) * 10).toBeCloseTo(6, 9);
    expect(lerpInk(roundInk(1), roundInk(3), 0.5)).toEqual(roundInk(2).map((v) => expect.closeTo(v, 9)));
  });

  it('gives a character it has not measured its whole box', () => {
    const spec = labelSpec(6, '漢', 0, 0, 1, 1)!;
    const l = layoutLabel(spec, [{ x: -1, y: 0 }], 10, () => 10);
    const cut = inkCut({ x: 0, y: 0 }, { x: 40, y: 0 }, labelInk(l).filter((i) => i !== null), 1) * 40;
    expect(cut).toBeGreaterThan(5);
    expect(cut).toBeLessThan(12);
  });
});
