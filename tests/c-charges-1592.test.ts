// @vitest-environment jsdom
//
// Issue #1592: charges typed in labels, charge signs beside a neighbor's bonds and letters, a stacked H and
// centered labels. One describe for each line of changes/c-charges-1592.md, in its order; each has a test that
// fails on the code before the fix. Nothing here is a chemistry value: only where things are drawn.

import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond } from '../src/model';
import { chargeInk, chargePrefs } from '../src/chem/labels';
import { passParam, rectsOverlap, type Rect } from '../src/geom';
import { frame } from '../src/morph/frame';
import { paintFrame } from '../src/morph/paint';
import { sceneOf } from '../src/morph/scene';
import { Renderer, withMeasure } from '../src/render/renderer';
import type { Template } from '../src/chem/templates';
import { arialWidth } from '../src/text-metrics';
import { templateIcon } from '../src/ui/template-icons';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const measure = (t: string, s: number) => arialWidth(t, s);
const L = 14.4; // the bond length of ACS Document 1996, the drawing's default style
const at = (deg: number, l = L) => ({ x: l * Math.cos((deg * Math.PI) / 180), y: l * Math.sin((deg * Math.PI) / 180) });
const grow = (r: Rect, m: number): Rect => ({ x1: r.x1 - m, y1: r.y1 - m, x2: r.x2 + m, y2: r.y2 + m });
type Spot = { x: number; y: number; z?: number; is?: Partial<Atom> };

/** A drawing of these atoms and bonds turned by `deg`. */
function drawn(atoms: Spot[], bonds: [number, number, Bond['order']?][], deg = 0) {
  const doc = new Doc(), c = at(deg, 1);
  const ids = doc.edit('Draw', () => {
    const ids = atoms.map((a) => doc.addAtom(a.x * c.x - a.y * c.y, a.x * c.y + a.y * c.x, a.z ?? 6, a.is ?? {}).id);
    for (const [a, b, order] of bonds) doc.addBond(ids[a], ids[b], order ?? 1);
    return ids;
  });
  const r = new Renderer(noCanvas, noCanvas), atom = (i: number) => doc.atoms.get(ids[i])!;
  /** Where the sign of atom i's label is drawn. */
  const sign = (i: number): Rect[] => {
    const a = atom(i), g = r.atomInfo(doc, a).layout!.runs.find((x) => /^[+−]$/.test(x.text))!;
    return chargeInk(g.text, a.x + g.dx, a.y + g.dy, g.size, measure);
  };
  /** The letters of atom i's label. */
  const letters = (i: number): Rect[] => {
    const a = atom(i), lay = r.atomInfo(doc, a).layout!;
    return lay.boxes.filter((_, k) => !/^[+−]$/.test(lay.runs[k].text)).map((b) => ({ x1: a.x + b.x1, y1: a.y + b.y1, x2: a.x + b.x2, y2: a.y + b.y2 }));
  };
  return { doc, r, atom, sign, letters, ends: (i: number, j: number) => r.bondEnds(doc, atom(i), atom(j)) };
}

afterEach(() => { chargePrefs.clear = chargePrefs.outside = false; });

describe('a charge typed in a label', () => {
  const typed: [number, string][] = [[8, 'O-'], [7, 'N+'], [16, 'S-'], [6, 'CO2-'], [7, 'NMe3+']];
  it('is not touched by a bond, at any angle', () => withMeasure(measure, () => {
    for (const [z, label] of typed) for (let d = 0; d < 360; d += 2) {
      const p = drawn([{ x: 0, y: 0, z, is: { label } }, at(0)], [[0, 1]], d), [s, e] = p.ends(1, 0);
      for (const ink of p.sign(0)) expect(passParam(s, e, grow(ink, p.doc.style.lineWidth)), `${label} at ${d}`).toBe(0);
      expect(Math.hypot(e.x - s.x, e.y - s.y) / L, `${label} at ${d}`).toBeGreaterThan(0.25);
    }
  }));
  it('cuts a bond as the atom\'s own charge does, and moves with the settings as it does', () => withMeasure(measure, () => {
    for (const clear of [false, true]) for (let d = 0; d < 360; d += 5) {
      chargePrefs.clear = clear;
      const [a, b] = [{ label: 'O-' }, { charge: -1 }].map((is) => drawn([{ x: 0, y: 0, z: 8, is }, at(0)], [[0, 1]], d));
      const [p, q] = [a.ends(1, 0), b.ends(1, 0)];
      expect(p[1].x, String(d)).toBeCloseTo(q[1].x, 6);
      expect(p[1].y, String(d)).toBeCloseTo(q[1].y, 6);
    }
  }));
  it('is not picked up as the atom\'s own charge is', () => withMeasure(measure, () => {
    const p = drawn([{ x: 0, y: 0, z: 8, is: { label: 'O-' } }, at(0)], [[0, 1]]);
    expect(p.r.chargeBox(p.doc, p.atom(0))).toBeNull();
  }));
  it('stops the bond in an animation where the drawing does', () => withMeasure(measure, () => {
    for (const d of [-20, -30, -40]) {
      const p = drawn([{ x: 0, y: 0, z: 8, is: { label: 'O-' } }, at(0)], [[0, 1]], d), [, e] = p.ends(1, 0);
      const sc = sceneOf(p.doc, p.doc.atoms.keys(), p.r), same = (ks: Iterable<string>) => new Map([...ks].map((k) => [k, k]));
      for (const t of [0, 0.5]) {
        const F = frame(sc, sc, { nmap: same(sc.nodes.keys()), bmap: same(sc.bonds.keys()), shifts: new Map(), slides: [] }, t);
        const pts: number[][] = [];
        const ctx = new Proxy({}, { get: (_, k) => (k === 'moveTo' || k === 'lineTo' ? (x: number, y: number) => pts.push([x, y]) : () => ({ width: 0 })), set: () => true });
        paintFrame(ctx as unknown as CanvasRenderingContext2D, F, sc.style, t);
        expect(Math.min(...pts.map(([x, y]) => Math.hypot(x - e.x, y - e.y))), `${d} at ${t}`).toBeLessThan(1e-6);
      }
    }
  }));
  it('stops the bond in a template\'s picture', () => {
    const v = at(-30, 1);
    const long = (o: unknown[]) => {
      const t = { id: 'x', name: 'x', group: 'ring', atoms: [[0, 0, ...o], [v.x, v.y, 'C']], bonds: [[0, 1, 1]] } as unknown as Template;
      const [, x1, y1, x2, y2] = /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/.exec(templateIcon(t, 400, 100))!.map(Number);
      return Math.hypot(x2 - x1, y2 - y1);
    };
    expect(long(['O', 0, 'O-'])).toBeCloseTo(long(['O', -1]), 1);
  });
  it('is no hyphen at the end of a group\'s name', () => withMeasure(measure, () => {
    const sign = (label: string) => { const p = drawn([{ x: 0, y: 0, is: { label } }, at(-30)], [[0, 1]]); return p.r.atomInfo(p.doc, p.atom(0)).layout!.typedCharge !== undefined; };
    for (const label of ['Me-', 't-', 'R-', '(CH2)n-']) expect(sign(label), label).toBe(false);
    for (const label of ['O-', 'CO2-', 'NMe3+', 'BF3-', 'Me+', 'Na+']) expect(sign(label), label).toBe(true);
  }));
});

describe('a charge moved out of the way of its bonds', () => {
  // a nitro group on an sp3 ring carbon that has a drawn H, as in the arenium ion of a nitration
  const [h, n] = [at(-120), at(-60)];
  const arenium: Spot[] = [{ x: 0, y: 0 }, { ...h, z: 1 }, { ...n, z: 7, is: { charge: 1 } }, { x: n.x + L, y: n.y, z: 8, is: { charge: -1 } }, { x: n.x + h.x, y: n.y + h.y, z: 8 }, at(30), at(150)];
  it('is not on a neighbor\'s letters or bonds, whichever way the structure is turned', () => withMeasure(measure, () => {
    chargePrefs.clear = true;
    for (let d = 0; d < 360; d += 5) {
      const p = drawn(arenium, [[0, 1], [0, 2], [2, 3], [2, 4, 2], [0, 5], [0, 6]], d), ink = p.sign(2);
      for (const i of [1, 3, 4]) for (const r of p.letters(i)) expect(ink.some((k) => rectsOverlap(k, r)), `atom ${i} at ${d}`).toBe(false);
      for (const j of [1, 5, 6]) { const [s, e] = p.ends(0, j); expect(ink.some((k) => passParam(s, e, k) > 0), `bond to ${j} at ${d}`).toBe(false); }
    }
  }));
  it('is off a neighbor\'s bond that folds back over it with the settings off too', () => withMeasure(measure, () => {
    const c = at(-80);
    const p = drawn([{ x: 0, y: 0, z: 7, is: { charge: 1 } }, c, { x: 8, y: 6 }], [[0, 1], [1, 2]]), [s, e] = p.ends(1, 2);
    expect(p.sign(0).some((k) => passParam(s, e, k) > 0)).toBe(false);
  }));
  it('stays raised after the letter where nothing is in its way', () => withMeasure(measure, () => {
    const alone = drawn([{ x: 0, y: 0, z: 7, is: { charge: 1 } }, at(180)], [[0, 1]]);
    const chain = drawn([{ x: 0, y: 0, z: 7, is: { charge: 1 } }, at(180), { x: -L - 7.2, y: -12.47 }], [[0, 1], [1, 2]]);
    expect(chain.sign(0)).toEqual(alone.sign(0));
  }));
});

describe('the H of an NH⁺ with three bonds', () => {
  const hOf = (degs: number[]) => {
    const p = drawn([{ x: 0, y: 0, z: 7, is: { charge: 1 } }, ...degs.map((d) => at(d))], degs.map((_, i) => [0, i + 1]));
    const lay = p.r.atomInfo(p.doc, p.atom(0)).layout!, box = lay.boxes[lay.runs.findIndex((r) => r.text === 'H')];
    return { box, hit: degs.filter((_, i) => { const [s, e] = p.ends(0, i + 1); return passParam(s, e, grow(box, -1)) > 0; }) };
  };
  it('is on no bond when two bonds below face one above, or the other way round', () => withMeasure(measure, () => {
    for (const degs of [[75, 105, -90], [-75, -105, 90], [70, 110, -90], [105, 225, 345], [75, 195, 315]]) expect(hOf(degs).hit, degs.join()).toEqual([]);
  }));
  it('stays above or below where that is free', () => withMeasure(measure, () => {
    expect(hOf([30, 150, 90]).box.y2).toBeLessThan(0);
    expect(hOf([-30, -150, -90]).box.y1).toBeGreaterThan(0);
  }));
});

describe('a label set to Center', () => {
  it('stops a bond at the letter on its side', () => withMeasure(measure, () => {
    for (const label of ['IO', 'SO2', 'OMe']) for (let d = 0; d < 360; d += 5) {
      const p = drawn([{ x: 0, y: 0, z: 8, is: { label, centred: true } }, at(0, 2 * L)], [[0, 1]], d), [s, e] = p.ends(1, 0);
      for (const r of p.letters(0)) expect(passParam(s, e, grow(r, -1)), `${label} at ${d}`).toBe(0);
    }
  }));
  it('leaves something of a bond of the usual length', () => withMeasure(measure, () => {
    for (const label of ['IO', 'SO2', 'OMe', 'SiMe3', 'CO2H']) for (let d = 0; d < 360; d += 5) {
      const [s, e] = drawn([{ x: 0, y: 0, z: 8, is: { label, centred: true } }, at(0)], [[0, 1]], d).ends(1, 0);
      expect(Math.hypot(e.x - s.x, e.y - s.y) / L, `${label} at ${d}`).toBeGreaterThan(0.15);
    }
  }));
});
