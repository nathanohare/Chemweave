// @vitest-environment jsdom
//
// Canvas low-severity fixes: symbols and arrows stuck to atoms, bonds beside accented letters, and the
// repeat brackets of a structure whose atoms are each given a new place. The structures are a short alkane and its
// bromide, drawn for their shape alone: what is checked is that the same atoms stay in the brackets.

import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Doc, type Entity } from '../src/model';
import { bracketsAround } from '../src/objects';
import { dist } from '../src/geom';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { sheetTurn } from '../src/editor/perspective';
import { refitTableFigures } from '../src/editor/table-figs';
import { emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';
import { newDiagram, renderDiagramDoc } from '../src/design/diagrams';
import { followPins, makePin } from '../src/chem/pins';
import { arrowRules, handStart, pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { arrowEnd, productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { buildVariant, drawCopies, genericSites } from '../src/chem/markush';
import { placeView } from '../src/chem/place3d';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { straightenAt } from '../src/chem/chemgeom';
import * as refit from '../src/chem/bracket-refit';
import { makeSmart, slotToHolder } from '../src/chem/smart-scheme';
import { labelInk } from '../src/chem/label-ink';
import { labelSpec, layoutLabel } from '../src/chem/labels';

const L = new Doc().style.bondLength;
const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
/** A zigzag chain of `n` carbons from (x, y). */
function zigzag(doc: Doc, n: number, x: number, y: number): number[] {
  const ids = Array.from({ length: n }, (_, i) => doc.addAtom(x + i * L * 0.866, y - (i % 2 ? L / 2 : 0)).id);
  for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
  return ids;
}
/** Square brackets with an n round all of a zigzag chain but its end atoms. */
function bracket(doc: Doc, ids: number[], tall = 8, repeat = 'n', bracketPair = 1): number[] {
  const p = doc.atoms.get(ids[0])!, q = doc.atoms.get(ids[ids.length - 1])!, ys = ids.map((id) => doc.atoms.get(id)!.y);
  const [l, r] = bracketsAround({ x1: p.x + L * 0.43, y1: Math.min(...ys) - tall, x2: q.x - L * 0.43, y2: Math.max(...ys) + tall }, 'square');
  return [doc.addShape({ ...l, bracketPair }).id, doc.addShape({ ...r, repeat, bracketPair }).id];
}
const inside = (doc: Doc) => repeatGroups(doc).map((g) => [...g.inner].sort((a, b) => a - b));
const spots = (doc: Doc) => [...doc.shapes.values()].filter((s) => s.kind === 'bracket').map((s) => [s.x1, s.y1, s.x2, s.y2]);

/** An editor on a page with no canvas (a context that does nothing, text five points a character). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

describe('symbols stuck to atoms on a straight run', () => {
  /** A straight run along x of `n` atoms, then one bonded off the line, and a lone pair above its first bond's first atom. */
  function run(n: number) {
    const doc = new Doc();
    let ids: number[] = [], off = 0, pair = 0;
    doc.edit('d', () => {
      ids = Array.from({ length: n }, (_, i) => doc.addAtom(i * L, 0).id);
      for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
      off = doc.addAtom((n - 1) * L + 7, 12).id;
      doc.addBond(ids[n - 1], off, 1);
      const p = { x: 2, y: -8 };
      pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: p.x - 1.12, y1: p.y, x2: p.x + 1.12, y2: p.y }).id;
      doc.updateShape(pair, { pin: makePin(doc, 'atom', [ids[0]], p, { x: 1, y: 0 })! });
    });
    const y = () => { const s = doc.shapes.get(pair)!; return (s.y1 + s.y2) / 2; };
    return { doc, ids, off, pair, y };
  }

  it('looks only so far along a very long chain for what frames them', () => {
    const { doc, ids } = run(1500);
    const asked = vi.spyOn(doc, 'neighbors');
    makePin(doc, 'atom', [ids[0]], { x: 2, y: -8 });
    expect(asked.mock.calls.length).toBeLessThan(700);
  });

  it('stay on their side when the atom that framed them was cut off and moved over', () => {
    const { doc, ids, off, y } = run(3);
    doc.edit('cut', () => { doc.removeBond(doc.bondBetween(ids[2], off)!.id); followPins(doc); });
    doc.edit('move', () => { doc.updateAtom(off, { y: -40 }); followPins(doc); });
    expect(y()).toBeCloseTo(-8, 6);
    // (and still go with their own atoms: the run moved down)
    doc.edit('move', () => { doc.moveAtoms(ids, 0, 30); followPins(doc); });
    expect(y()).toBeCloseTo(22, 6);
  });

  it('still go to the other side when the whole structure is mirrored', () => {
    for (const n of [3, 14, 40]) {
      const { doc, y } = run(n);
      doc.edit('flip', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { y: -a.y }); });
      expect(y(), String(n)).toBeCloseTo(8, 6);
    }
  });

  it('go with their atom when the bond that framed them is cut in the same change', () => {
    const { doc, ids, y } = run(3);
    doc.edit('cut and move', () => { doc.removeBond(doc.bondBetween(ids[0], ids[1])!.id); doc.moveAtoms([ids[0]], 0, 50); });
    expect(y()).toBeCloseTo(42, 6);
  });
});

describe('where an arrow drawn by hand starts', () => {
  /** Methoxide's or a ketyl's C–O, its charge drawn as a symbol of its own above the O and `right` of it. */
  function charged(symbol: 'Minus' | 'RadicalAnion' | 'RadicalCation', right = 6) {
    const doc = new Doc(), c = { x: L + right, y: -7 };
    let o = 0;
    doc.edit('d', () => {
      const a = doc.addAtom(0, 0).id;
      o = doc.addAtom(L, 0, 8, { charge: symbol === 'RadicalCation' ? 1 : -1, hideCharge: true, ...(symbol === 'Minus' ? {} : { radical: 'doublet' as const }) }).id;
      doc.addBond(a, o, 1);
      // (a radical ion's dot is at its first point, its sign at its second)
      doc.addShape(symbol === 'Minus' ? { kind: 'symbol', symbol, x1: c.x - 2, y1: c.y - 2, x2: c.x + 2, y2: c.y + 2 } : { kind: 'symbol', symbol, x1: c.x - 1.5, y1: c.y, x2: c.x + 1.5, y2: c.y });
    });
    return { doc, o, c };
  }
  const start = (d: ReturnType<typeof charged>, fishhook: boolean) => handStart(d.doc, plainMeasure(d.doc), { kind: 'atom', id: d.o }, { x: L + 5, y: -40 }, fishhook)!.tail;

  it('a fishhook beside the dot of a radical ion\'s symbol', () => {
    for (const symbol of ['RadicalCation', 'RadicalAnion'] as const) {
      const d = charged(symbol);
      expect(dist(start(d, true), { x: d.c.x - 1.5, y: d.c.y }), symbol).toBeLessThan(3.5);
    }
  });

  it('beside the sign of a radical anion\'s symbol, as beside a plain minus sign moved off its label', () => {
    const was = arrowRules.fromMinus;
    arrowRules.fromMinus = true;
    try {
      // (the symbol on the bond's side of the O, away from where a sign in the label would be)
      for (const [symbol, sign] of [['RadicalAnion', L - 4.5], ['Minus', L - 6]] as const) {
        const d = charged(symbol, -6), t = start(d, false);
        expect(dist(t, { x: sign, y: d.c.y }), symbol).toBeLessThan(4);
        expect(t.y, symbol).toBeLessThan(d.c.y);
      }
    } finally { arrowRules.fromMinus = was; }
  });
});

describe('an arrow drawn by hand from a sign not stuck to its atom', () => {
  it('starts beside the sign, as from one that is', () => {
    const was = arrowRules.fromMinus;
    arrowRules.fromMinus = true;
    try {
      for (const symbol of ['RadicalAnion', 'Minus'] as const) {
        const doc = new Doc(), c = { x: L - 6, y: -7 };
        let o = 0;
        // (put in as a file's are, stuck to nothing)
        doc.bulk(() => {
          const a = doc.addAtom(0, 0).id;
          o = doc.addAtom(L, 0, 8, { charge: -1, hideCharge: true, ...(symbol === 'Minus' ? {} : { radical: 'doublet' as const }) }).id;
          doc.addBond(a, o, 1);
          doc.addShape({ kind: 'symbol', symbol, x1: c.x - 1.5, y1: symbol === 'Minus' ? c.y - 1.5 : c.y, x2: c.x + 1.5, y2: symbol === 'Minus' ? c.y + 1.5 : c.y });
        });
        expect([...doc.shapes.values()][0].pin).toBeUndefined();
        const t = handStart(doc, plainMeasure(doc), { kind: 'atom', id: o }, { x: L + 5, y: -40 }, false)!.tail;
        expect(dist(t, { x: symbol === 'Minus' ? c.x : c.x + 1.5, y: c.y }), symbol).toBeLessThan(4);
      }
    } finally { arrowRules.fromMinus = was; }
  });
});

describe('what a stuck arrow is on', () => {
  it('is read without going through the drawing', () => {
    const doc = new Doc();
    let a = 0, b = 0;
    doc.edit('d', () => { a = doc.addAtom(0, 0, 8).id; b = doc.addAtom(4 * L, 0).id; });
    const m = plainMeasure(doc), p = pushArrow(doc, m, { kind: 'atom', id: a }, { kind: 'atom', id: b })!;
    let r = doc.edit('arrow', () => doc.addArrow({ ...LINE, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }));
    r = doc.arrows.get(r.id)!;
    expect(r.pin?.tail?.on).toBe('atom');
    const near = vi.spyOn(doc, 'atomsNear'), all = vi.spyOn(doc.shapes, 'values'), every = vi.spyOn(doc.atoms, 'values');
    expect(arrowEnd(doc, m, r, 'tail')).toEqual({ kind: 'atom', id: a });
    expect(near.mock.calls.length + all.mock.calls.length + every.mock.calls.length).toBe(0);
  });
});

describe('a bond at an accented letter', () => {
  it('stops at the accent, which stands above a capital', () => {
    // no source needed: a letter with an accent is taller than the same letter without
    const ink = (label: string) => {
      const spec = labelSpec(6, label, 0, 0, 1, 1)!;
      const ys = labelInk(layoutLabel(spec, [{ x: 0, y: 1 }], 10, (t, size) => arialWidth(t, size))).filter((i) => i !== null).flatMap((i) => [...i].filter((_v, k) => k % 2));
      return Math.min(...ys);
    };
    for (const c of ['\u00c9', '\u010c', '\u0158']) expect(ink(c), c).toBeLessThan(ink('E') - 1);
  });
});

describe('repeat brackets', () => {
  it('come with the next intermediate, and round the same atoms in a structure brought alongside', () => {
    const doc = new Doc();
    let chain: number[] = [], o = 0, br = 0;
    doc.edit('d', () => {
      // (bromide far smaller than the nucleophile's chain, so the bracketed one is the one that stays or moves by size)
      chain = zigzag(doc, 5, 0, 0);
      bracket(doc, chain);
      br = doc.addAtom(5 * L * 0.866, -L / 2, 35).id;
      doc.addBond(chain[4], br, 1);
      const big = zigzag(doc, 9, 0, 80);
      o = doc.addAtom(9 * L * 0.866, 80 - L / 2, 8, { charge: -1 }).id;
      doc.addBond(big[8], o, 1);
    });
    const was = inside(doc);
    expect(was).toEqual([chain.slice(1, 4)]);
    const push = (from: PushEnd, to: PushEnd) => { const p = pushArrow(doc, plainMeasure(doc), from, to)!; doc.edit('arrow', () => doc.addArrow({ ...LINE, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) })); };
    push({ kind: 'atom', id: o }, { kind: 'atom', id: chain[4] });
    push({ kind: 'bond', id: doc.bondBetween(chain[4], br)!.id }, { kind: 'atom', id: br });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out.bondBetween(o, chain[4])).toBeDefined();
    expect(dist(out.atoms.get(chain[0])!, doc.atoms.get(chain[0])!)).toBeGreaterThan(L);
    expect(inside(out)).toEqual(was);
    expect(repeatGroups(out)[0].text).toBe('n');
  });

  /** A chain of 7 in brackets, `group` on its middle atom, and a nucleophile below it, reacted: the product. */
  function substituted(nucleophile: number, tall: number, side: 1 | -1) {
    const doc = new Doc();
    let chain: number[] = [], lg = 0, nu = 0, na = 0;
    doc.edit('d', () => {
      chain = zigzag(doc, 7, 0, 0);
      const mid = doc.atoms.get(chain[3])!;
      lg = doc.addAtom(mid.x, mid.y - L, 17).id;
      doc.addBond(chain[3], lg, 1);
      bracket(doc, [...chain], tall + L / 2);
      nu = doc.addAtom(mid.x + 10, mid.y + side * 4 * L, nucleophile, { charge: -1 }).id;
      na = doc.addAtom(chain.length * L * 0.3, 6, 11, { charge: 1 }).id;
    });
    const push = (from: PushEnd, to: PushEnd) => { const p = pushArrow(doc, plainMeasure(doc), from, to)!; doc.edit('arrow', () => doc.addArrow({ ...LINE, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) })); };
    push({ kind: 'atom', id: nu }, { kind: 'atom', id: chain[3] });
    push({ kind: 'bond', id: doc.bondBetween(chain[3], lg)!.id }, { kind: 'atom', id: lg });
    const was = repeatGroups(doc)[0].inner;
    return { was, out: productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!, chain, lg, nu, na };
  }

  it('hold what took the place of a group on the repeat unit in the next intermediate, not what left', () => {
    for (const z of [8, 53]) for (const tall of [8, 16]) for (const side of [1, -1] as const) {
      const { was, out, chain, lg, nu, na } = substituted(z, tall, side), g = repeatGroups(out)[0], name = `${z} ${tall} ${side}`;
      expect(was, name).toContain(lg);
      expect(g?.inner.includes(nu), `${name}: in`).toBe(true);
      expect(g.inner.includes(lg), `${name}: left`).toBe(false);
      expect(chain.slice(1, 6).every((id) => g.inner.includes(id)), name).toBe(true);
      expect(g.crossing, name).toHaveLength(2);
      // (the counter-ion drawn in the brackets comes along)
      expect(g.inner.includes(na), name).toBe(true);
    }
  });

  /** The mechanism arrows from `nu` to `to` and of the bond to `lg` to `end`, and what they make. */
  function reacted(doc: Doc, nu: number, to: number, lg: number, end: number) {
    const push = (from: PushEnd, on: PushEnd) => { const p = pushArrow(doc, plainMeasure(doc), from, on)!; doc.edit('arrow', () => doc.addArrow({ ...LINE, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) })); };
    push({ kind: 'atom', id: nu }, { kind: 'atom', id: to });
    push({ kind: 'bond', id: doc.bondBetween(to, lg)!.id }, { kind: 'atom', id: end });
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    return { out: productDrawing(doc, reading)!, said: reading.issues.map((i) => `${i.level}: ${i.text}`).join() };
  }

  it('of two polymers joined at their repeat units each keep to their own atoms, and are said to need a look', () => {
    for (const tall of [8, 16]) {
      const doc = new Doc();
      let a: number[] = [], b: number[] = [], lg = 0, o = 0;
      doc.edit('d', () => {
        a = zigzag(doc, 7, 0, 0);
        b = zigzag(doc, 7, 0, 6 * L);
        const p = doc.atoms.get(a[3])!, q = doc.atoms.get(b[3])!;
        lg = doc.addAtom(p.x, p.y - L, 17).id;
        doc.addBond(a[3], lg, 1);
        o = doc.addAtom(q.x, q.y - L, 8, { charge: -1 }).id;
        doc.addBond(b[3], o, 1);
        bracket(doc, a, tall + L / 2);
        bracket(doc, b, tall + L / 2, 'm', 2);
      });
      const { out, said } = reacted(doc, o, a[3], lg, lg);
      expect(out.bondBetween(o, a[3])).toBeDefined();
      const held = new Map(repeatGroups(out).map((g) => [g.text, [...g.inner].sort((x, y) => x - y)]));
      expect(held.get('n'), String(tall)).toEqual(a.slice(1, 6));
      expect(held.get('m'), String(tall)).toEqual([...b.slice(1, 6), o]);
      expect(said).toContain('warning: Check the repeat brackets');
    }
  });

  it('let a leaving group go with the counter-ion it is bonded to', () => {
    for (const tall of [8, 16]) {
      const doc = new Doc();
      let chain: number[] = [], lg = 0, nu = 0, na = 0;
      doc.edit('d', () => {
        chain = zigzag(doc, 7, 0, 0);
        const mid = doc.atoms.get(chain[3])!;
        lg = doc.addAtom(mid.x, mid.y - L, 17).id;
        doc.addBond(chain[3], lg, 1);
        bracket(doc, chain, tall + L / 2);
        na = doc.addAtom(mid.x + 1.4 * L, mid.y - L, 11, { charge: 1 }).id;
        nu = doc.addAtom(mid.x, mid.y + 4 * L, 8, { charge: -1 }).id;
      });
      expect(inside(doc)[0]).toContain(na);
      const { out, said } = reacted(doc, nu, chain[3], lg, na);
      expect(out.bondBetween(lg, na)).toBeDefined();
      expect(inside(out), String(tall)).toEqual([[...chain.slice(1, 6), nu]]);
      expect(said).not.toContain('repeat brackets');
    }
  });

  it('of one structure fit though another, turned on end, has no place for its own', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('d', () => { a = zigzag(doc, 6, 0, 0); bracket(doc, a); b = zigzag(doc, 6, 0, 90); bracket(doc, b); });
    // (the first seen from its end, the second stood on end)
    const view = [...a.map((_id, i) => [i % 2 ? 0.7 : 0, 0, i * 1.25]), ...b.map((_id, i) => [8 + (i % 2 ? 0.7 : 0), i * 1.25, 0])] as [number, number, number][];
    doc.edit('3-D Rotation', () => { placeView(doc, [...a, ...b], view); });
    expect(inside(doc)).toContainEqual(b.slice(1, 5));
  });

  it('are drawn round each copy of a generic structure', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 5, 0, 0); bracket(doc, chain); doc.updateAtom(chain[4], { label: 'R1' }); });
    const sites = genericSites(doc, chain);
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, chain, ['Cl', 'Et'].map((p) => buildVariant(doc, chain, sites, [p])), { right: 80, top: 0 }, () => plainMeasure(doc)); });
    expect(made).toHaveLength(2);
    const groups = repeatGroups(doc);
    expect(groups.map((g) => [g.text, g.inner.length, g.crossing.length])).toEqual([['n', 3, 2], ['n', 3, 2], ['n', 3, 2]]);
    made.forEach((ids, k) => expect(groups[k + 1].inner.every((id) => ids.includes(id))).toBe(true));
    // (each pair is one of its own)
    expect(new Set([...doc.shapes.values()].map((s) => s.bracketPair)).size).toBe(3);
  });

  it('go round the same atoms after a structure is placed from its 3-D model', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 6, 0, 0); bracket(doc, chain); });
    const was = inside(doc), n = chain.length;
    // (stood on end, a little toward the reader)
    doc.edit('3-D Rotation', () => { placeView(doc, chain, chain.map((_id, i) => [i % 2 ? 0.7 : 0, i * 1.2 - n * 0.6, i * 0.2])); });
    expect(Math.abs(doc.atoms.get(chain[5])!.y - doc.atoms.get(chain[0])!.y)).toBeGreaterThan(3 * L);
    expect(inside(doc)).toEqual(was);
  });

  it('go round the same atoms as a structure is turned in perspective, and back where they were', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 6, 0, 0); bracket(doc, chain); });
    const was = inside(doc), places = spots(doc), turn = sheetTurn(doc, chain);
    const about = (deg: number): Parameters<typeof turn.apply>[1] => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return [c, -s, 0, s, c, 0, 0, 0, 1] as unknown as Parameters<typeof turn.apply>[1]; };
    doc.edit('turn', () => { turn.apply(doc, about(80)); });
    expect(Math.abs(doc.atoms.get(chain[5])!.y - doc.atoms.get(chain[0])!.y)).toBeGreaterThan(3 * L);
    expect(inside(doc)).toEqual(was);
    // (out of the page too, nearly edge-on and from behind; `final`: as when the pointer is let go)
    for (const deg of [40, 75, 84, 100, 150]) for (const final of [false, true]) {
      const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
      doc.edit('turn', () => { turn.apply(doc, [c, 0, s, 0, 1, 0, -s, 0, c], final); });
      expect(inside(doc), `${deg} ${final}`).toEqual(was);
    }
    doc.edit('turn', () => { turn.apply(doc, about(0)); });
    spots(doc).forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(places[i][k], 6)));
  });

  /** Whether the last command left brackets to be checked. */
  const toCheck = (doc: Doc) => (refit as { bracketsUnsettled?: (d: Doc) => boolean }).bracketsUnsettled?.(doc);
  /** A chain in brackets stood on end, as a model or as a flat sheet. */
  const stand = (doc: Doc, chain: number[], how: 'model' | 'sheet') => doc.edit('turn', () => {
    if (how === 'model') placeView(doc, chain, chain.map((_id, i) => [i % 2 ? 0.7 : 0, i * 1.2, i * 0.2]));
    else sheetTurn(doc, chain).apply(doc, [0, -1, 0, 1, 0, 0, 0, 0, 1], true);
  });

  it('keep out another molecule, or another polymer, beside a structure stood on end', () => {
    for (const how of ['model', 'sheet'] as const) for (const beside of ['molecule', 'polymer'] as const) for (const gap of [0.5, 0.8]) {
      const doc = new Doc(), name = `${how} ${beside} ${gap}`;
      let chain: number[] = [];
      doc.edit('d', () => { chain = zigzag(doc, 6, 0, 0); bracket(doc, chain); });
      const trial = new Doc();
      trial.loadFrom(doc);
      stand(trial, chain, how);
      const [p, q] = [chain[2], chain[3]].map((id) => trial.atoms.get(id)!);
      // (beside where the middle of the chain comes to stand, and clear of the brackets as drawn)
      const x = Math.max(p.x, q.x) + gap * L, y = (p.y + q.y) / 2 - 1.3 * L;
      doc.edit('beside', () => { if (beside === 'molecule') doc.addAtom(x, y, 8); else bracket(doc, zigzag(doc, 6, x, y), 8, 'm', 2); });
      const was = inside(doc);
      expect(was[0], name).toEqual(chain.slice(1, 5));
      stand(doc, chain, how);
      expect(inside(doc), name).toEqual(was);
      expect(toCheck(doc), name).toBe(false);
    }
  });

  it('that can\'t keep another molecule out are said to need a look', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 6, 0, 0); bracket(doc, chain); });
    const trial = new Doc();
    trial.loadFrom(doc);
    stand(trial, chain, 'model');
    const [p, q] = [chain[1], chain[2]].map((id) => trial.atoms.get(id)!);
    // (where two atoms of the repeat unit come to stand)
    doc.edit('beside', () => { doc.addAtom((p.x + q.x) / 2, (p.y + q.y) / 2, 8); });
    expect(inside(doc)).toEqual([chain.slice(1, 5)]);
    toCheck(doc);
    stand(doc, chain, 'model');
    // (its own atoms are all still in)
    expect(chain.slice(1, 5).every((id) => inside(doc)[0].includes(id))).toBe(true);
    expect(toCheck(doc)).toBe(true);
    expect(toCheck(doc)).toBe(false);
  });

  it('of a long chain seen from its end are not looked for place by place', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 100, 0, 0); bracket(doc, chain); });
    const before = refit.bracketedCopy(doc, new Set(chain)), tried = vi.spyOn(Doc.prototype, 'updateShape');
    onTestFinished(() => tried.mockRestore());
    doc.edit('edge-on', () => { for (const id of chain) doc.updateAtom(id, { x: 0 }); refit.followBrackets(doc, before, { turned: true }); });
    expect(tried.mock.calls.length).toBeLessThan(50);
  });

  it('go round the same atoms when a ring is redrawn as a chair', () => {
    const doc = new Doc();
    let ring: number[] = [], sub: number[] = [];
    doc.edit('d', () => {
      ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.sin(i * Math.PI / 3), -L * Math.cos(i * Math.PI / 3)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], 1));
      const ring1 = doc.atoms.get(ring[1])!;
      // (hexylcyclohexane, the middle of its chain in the brackets)
      sub = zigzag(doc, 6, ring1.x + L * 0.866, ring1.y + L / 2);
      doc.addBond(ring[1], sub[0], 1);
      bracket(doc, sub);
    });
    const was = inside(doc);
    expect(was[0]?.length).toBeGreaterThan(0);
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    const at = { ...doc.atoms.get(sub[2])! };
    doc.edit('Chair', () => { stepRing(doc, got.ring, 'chair'); });
    expect(dist(doc.atoms.get(sub[2])!, at)).toBeGreaterThan(2);
    expect(inside(doc)).toEqual(was);
  });

  it('go round the same atoms when a new triple bond straightens the chain', () => {
    const doc = new Doc();
    let chain: number[] = [];
    doc.edit('d', () => { chain = zigzag(doc, 9, 0, 0); bracket(doc, chain.slice(0, 5)); });
    const was = inside(doc);
    doc.edit('triple', () => { const b = doc.bondBetween(chain[3], chain[4])!.id; doc.updateBond(b, { order: 3 }); straightenAt(doc, b); });
    expect(inside(doc)).toEqual(was);
  });

  it('count in the room a diagram gives a structure', () => {
    const figs = (tall: number) => {
      const d = new Doc();
      d.edit('d', () => { bracket(d, zigzag(d, 5, 0, 0), tall); });
      const out = renderDiagramDoc(newDiagram('process', 'Start\nEnd'), { 1: d.contents() });
      return [...out.shapes.values()].find((s) => s.diagram)!.diagram!.figs!['1'].h;
    };
    expect(figs(40)).toBeGreaterThan(figs(20) + 35);
  });

  it('count in the room a table cell gives a structure', () => {
    const h = (tall: number) => {
      const doc = new Doc(), layoutOf = (t: Parameters<typeof layoutTable>[0]) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
      const t = emptyTable(2, 2, 10), lay = layoutOf(t);
      let id = 0;
      doc.edit('d', () => {
        id = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
        const ids = zigzag(doc, 3, lay.xs[1] + 8, (lay.ys[1] + lay.ys[2]) / 2 + 3);
        bracket(doc, ids, tall);
        refitTableFigures(doc, new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before), plainMeasure(doc), layoutOf);
      });
      return doc.shapes.get(id)!.table!.rows[1][1].fig!.h;
    };
    expect(h(40)).toBeGreaterThan(h(20) + 35);
  });

  for (const [name, where] of [['a species', 'slot'], ['a species\' dashed box', 'box'], ['a step\'s reagent', 'step']] as const) {
    it(`stay round a long chain put in as ${name} of a Smart Scheme`, () => {
      const { doc, ed } = editor();
      let id = 0, box = 0;
      const arrow = (x: number) => doc.addArrow({ ...LINE, tail: { x, y: 100 }, head: { x: x + 3 * L, y: 100 } }).id;
      doc.edit('Draw', () => {
        const [a] = zigzag(doc, 2, 100, 100), r1 = arrow(100 + 2 * L);
        const text = doc.addCaption({ x: 100 + 7 * L, y: 100, runs: [{ text: 'alkene' }], justify: 'center' }).id;
        const r2 = arrow(100 + 10 * L), [b] = zigzag(doc, 3, 100 + 14 * L, 100);
        doc.updateArrow(r1, { step: { reactants: ['a' + a], products: ['c' + text], above: [], below: [] } });
        doc.updateArrow(r2, { step: { reactants: ['c' + text], products: ['a' + b], above: [], below: [] } });
        id = makeSmart(doc, ed.fullMeasure(), { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set([text]), arrows: new Set([r1, r2]), shapes: new Set() }, { layout: 'line' })!;
        if (where === 'box') box = slotToHolder(doc, ed.fullMeasure(), id, 1)!;
      });
      const had = new Set(doc.atoms.keys()), d = new Doc();
      d.edit('d', () => { bracket(d, zigzag(d, 24, 0, 0)); });
      expect(where === 'slot' ? ed.smartPutSlotStructure(id, 1, d) : where === 'box' ? ed.fillSpeciesBox(box, d) : ed.smartPutStepStructure(id, 0, 'above', d)).toBe(true);
      const [g] = repeatGroups(doc);
      expect([g.inner.length, g.crossing.length]).toEqual([22, 2]);
      expect(g.inner.some((x) => had.has(x))).toBe(false);
    });
  }
});
