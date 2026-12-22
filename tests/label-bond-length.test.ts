// @vitest-environment jsdom
//
// A bond stops at the letters of an atom label, not at a box around them, so its visible length stays
// the same as the structure is rotated: the corners of a box round an O stick out past the O, and cut a
// bond at 45° much shorter than one going straight up or across.

import { describe, it, expect } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { chargeInk, chargePrefs } from '../src/chem/labels';
import { passParam } from '../src/geom';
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
    // (a line drawn off the atoms' centers, as a crossed double bond's, stops at the star too)
    const { r, doc, x } = drawn(0, 6, { attach: 'Star' } as Partial<Atom>);
    expect((r.atomInfo(doc, x) as unknown as { allInk: unknown[] }).allInk).toHaveLength(1);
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

  it('stops at a letter beside the atom too, in a centered label', () => withMeasure(measure, () => {
    for (const label of ['A B', 'Il', 'I I', 'l   l']) for (let d = 0; d < 360; d += 5) {
      const { r, doc, x, s, e } = drawn(d, 6, { label, centred: true }, 40);
      const u = { x: (e.x - s.x) / Math.hypot(e.x - s.x, e.y - s.y), y: (e.y - s.y) / Math.hypot(e.x - s.x, e.y - s.y) };
      const { allInk } = r.atomInfo(doc, x) as unknown as { allInk: number[][] };
      expect(allInk.length).toBeGreaterThan(0);
      for (const ink of allInk) for (let i = 0; i < ink.length; i += 2) {
        // no corner of a letter on the bond's line lies on the drawn side of its end
        const px = ink[i] - e.x, py = ink[i + 1] - e.y;
        if (Math.abs(py * u.x - px * u.y) < 0.3) expect(px * u.x + py * u.y, `${label} at ${d}`).toBeGreaterThan(0);
      }
    }
  }));

  it('keeps a hash bond, a hollow wedge and a plain line off the letters when the margin is narrow', () => withMeasure(measure, () => {
    for (const [display, h] of [['hash', 2], ['hollowWedge', 3], ['solid', 0.3]] as const) for (const d of ANGLES) {
      const doc = new Doc(), v = at(d), u = at(d, 1);
      const [c, x] = doc.edit('Draw', () => {
        doc.style = { ...doc.style, marginWidth: 0.1, boldWidth: 4 };
        const c = doc.addAtom(0, 0), x = doc.addAtom(v.x, v.y, 8);
        doc.addBond(c.id, x.id, 1, display);
        return [c, x];
      });
      const r = new Renderer(noCanvas, noCanvas), [, e] = r.bondEnds(doc, c, x);
      for (const ink of r.atomInfo(doc, x).ink) for (let i = 0; i < ink.length; i += 2) {
        const px = ink[i] - e.x, py = ink[i + 1] - e.y;
        if (Math.abs(py * u.x - px * u.y) < h) expect(px * u.x + py * u.y, `${display} at ${d}`).toBeGreaterThan(0.1 - 1e-6);
      }
    }
  }));

  it('O⁻ and N⁺: the bond never comes near the charge, at any angle', () => withMeasure(measure, () => {
    for (const [z, charge] of [[8, -1], [7, 1], [7, -1]]) for (let d = 0; d < 360; d++) {
      const { r, doc, x, s, e } = drawn(d, z, { charge });
      const run = r.atomInfo(doc, x).layout!.runs[r.atomInfo(doc, x).layout!.charge!];
      // the line with half its width and as much again clear of it
      const room = doc.style.lineWidth;
      for (const b of chargeInk(run.text, x.x + run.dx, x.y + run.dy, run.size, measure)) {
        expect(passParam(s, e, { x1: b.x1 - room, y1: b.y1 - room, x2: b.x2 + room, y2: b.y2 + room }), `${z} at ${d}`).toBe(0);
      }
    }
  }));

  it('O⁻ and N⁺: nor does the wide end of a wedge, a hashed wedge or a bold bond, even with a narrow margin', () => withMeasure(measure, () => {
    for (const [marginWidth, long] of [[1.6, L], [0.1, L], [1.6, 12]]) for (const [z, charge] of [[8, -1], [7, 1]]) for (const display of ['wedge', 'hashWedge', 'hollowWedge', 'wavyWedge', 'bold', 'hash'] as const) for (let d = 0; d < 360; d += 2) {
      const doc = new Doc(), v = at(d, long), u = at(d, 1);
      const [c, x] = doc.edit('Draw', () => {
        doc.style = { ...doc.style, marginWidth };
        const c = doc.addAtom(0, 0), x = doc.addAtom(v.x, v.y, z, { charge });
        doc.addBond(c.id, x.id, 1, display);
        return [c, x];
      });
      const r = new Renderer(noCanvas, noCanvas), [s, e] = r.bondEnds(doc, c, x), lay = r.atomInfo(doc, x).layout!, run = lay.runs[lay.charge!];
      const half = (display === 'bold' || display === 'hash' ? 0.5 : 0.75) * doc.style.boldWidth;
      for (const ink of chargeInk(run.text, x.x + run.dx, x.y + run.dy, run.size, measure)) for (const k of [-1, 0, 1]) {
        // (each side of the end, and its middle; a wedge narrows to nothing at the carbon)
        const w = k * half, t = display === 'bold' || display === 'hash' ? w : 0;
        expect(passParam({ x: s.x - u.y * t, y: s.y + u.x * t }, { x: e.x - u.y * w, y: e.y + u.x * w }, ink), `${display} ${z} ${long} long at ${d}`).toBe(0);
      }
    }
  }));

  it('O⁻ and N⁺: a wedge or a bold bond past the charge is left about as long as a plain bond, not cut to a stub', () => withMeasure(measure, () => {
    const left = (z: number, charge: number, d: number, display: 'solid' | 'wedge' | 'bold') => {
      const doc = new Doc(), v = at(d);
      const [c, x] = doc.edit('Draw', () => { const c = doc.addAtom(v.x, v.y), x = doc.addAtom(0, 0, z, { charge }); doc.addBond(c.id, x.id, 1, display); return [c, x]; });
      const [s, e] = new Renderer(noCanvas, noCanvas).bondEnds(doc, c, x);
      return Math.hypot(e.x - s.x, e.y - s.y);
    };
    for (const [z, charge] of [[8, -1], [7, 1]]) {
      const shortest = Math.min(...ANGLES.map((d) => left(z, charge, d, 'solid')));
      for (const display of ['wedge', 'bold'] as const) for (const d of ANGLES) expect(left(z, charge, d, display), `${display} ${z} at ${d}`).toBeGreaterThan(shortest - 0.05 * L);
    }
  }));

  it('O⁻ and N⁺ with charges moved out of the way: no jump as the bond passes the charge', () => withMeasure(measure, () => {
    chargePrefs.clear = true;
    try {
      for (const [z, charge] of [[8, -1], [7, 1], [7, -1]]) {
        const ls = Array.from({ length: 360 }, (_, d) => drawn(d, z, { charge }).length);
        for (let i = 0; i < 360; i++) expect(Math.abs(ls[i] - ls[(i + 1) % 360]), `${z} at ${i}`).toBeLessThan(0.06 * L);
        expect(Math.min(...ls) / L, String(z)).toBeGreaterThan(0.55);
      }
    } finally { chargePrefs.clear = false; }
  }));

  it('nitro, azoxy, diazonium and azide: a charge never cuts one line of a multiple bond down to a dot, so it still reads as one', () => withMeasure(measure, () => {
    // (atoms as [angle from the N⁺, element, charge, bond order], and one more on the first of them)
    const groups: Record<string, { round: [number, number, number, 1 | 2 | 3][]; end?: number }> = {
      nitro: { round: [[0, 8, 0, 2], [120, 8, -1, 1], [240, 6, 0, 1]] },
      azoxy: { round: [[0, 7, 0, 2], [120, 8, -1, 1], [240, 6, 0, 1]], end: 60 },
      'azoxy, other way': { round: [[0, 7, 0, 2], [120, 8, -1, 1], [240, 6, 0, 1]], end: -60 },
      diazonium: { round: [[0, 7, 0, 3], [180, 6, 0, 1]] },
      azide: { round: [[0, 7, 0, 2], [180, 7, -1, 2]], end: 60 },
    };
    for (const [name, { round, end }] of Object.entries(groups)) for (let d = 0; d < 360; d += 2) {
      const doc = new Doc();
      const n = doc.edit('Draw', () => {
        const n = doc.addAtom(0, 0, 7, { charge: 1 });
        round.forEach(([deg, z, charge, order], i) => {
          const v = at(d + deg), x = doc.addAtom(v.x, v.y, z, { charge });
          doc.addBond(n.id, x.id, order);
          if (!i && end !== undefined) { const w = at(d + end); doc.addBond(x.id, doc.addAtom(v.x + w.x, v.y + w.y).id, 1); }
        });
        return n;
      });
      const r = new Renderer(noCanvas, noCanvas);
      for (const b of doc.bonds.values()) if (b.order > 1) {
        // how long each line along the bond is, by how far to the side of the atoms it runs
        const o = doc.atoms.get(b.a2)!, ux = (o.x - n.x) / L, uy = (o.y - n.y) / L, lines: { off: number; long: number }[] = [];
        let px = 0, py = 0;
        const path = {
          moveTo: (x: number, y: number) => { px = x; py = y; },
          lineTo: (x: number, y: number) => {
            const long = Math.hypot(x - px, y - py), off = (x - n.x) * uy - (y - n.y) * ux;
            if (long > 1e-6 && Math.abs((x - px) * uy - (y - py) * ux) < 0.05 * long) {
              const same = lines.find((l) => Math.abs(l.off - off) < 0.8);
              if (same) same.long = Math.max(same.long, long); else lines.push({ off, long });
            }
            px = x; py = y;
          },
          closePath: () => {}, arc: () => {}, quadraticCurveTo: () => {},
        };
        (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(doc, b, doc.atoms.get(b.a1), o, { thin: path, bold: path, dashed: path, fills: path, tips: path });
        const ls = lines.map((l) => l.long);
        expect(ls.length, `${name} at ${d}`).toBe(b.order);
        expect(Math.min(...ls) / Math.max(...ls), `${name} at ${d}`).toBeGreaterThan(0.33);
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

  it('a template\'s picture keeps a bond off a charge', () => {
    // N+ with a bond up to the right, past its sign, and one up to the left
    const v = at(-30, 1);
    const t = { id: 'x', name: 'x', group: 'ring', atoms: [[0, 0, 'N', 1], [v.x, v.y, 'C'], [-v.x, v.y, 'C'], [0, 1, 'C'], [0.5, 1, 'C']], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]] } as unknown as Template;
    const lines = [...templateIcon(t, 400, 100).matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    const long = lines.map(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1));
    expect(long[0]).toBeLessThan(0.9 * long[1]);
  });
});
