// @vitest-environment jsdom
//
// The lone pairs and charges round the atoms of a mechanism, and how its arrows point at them: pairs
// evenly spaced close by their atom, a charge by the atom that has it (not its hydrogens), a gap
// between a bond and the arrow from it, heads aimed at an atom's middle, and no pairs drawn on neutral
// atoms no arrow starts from. The structures are built here from formal charges and octets alone
// (IUPAC Gold Book, "formal charge" and "curly arrows", https://goldbook.iupac.org).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { makePin } from '../src/chem/pins';
import { arrowPath, pushArrow, pushPins, symbolAt, symbolDir, symbolPin, type PushEnd } from '../src/chem/mechanism';
import { pairDirs } from '../src/chem/lone-pairs';
import { chargesByAtoms } from '../src/chem/charge-signs';
import { carbonCharge } from '../src/render/carbon-charge';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { dist, dot, norm, perp, sub, type Rect, type Vec } from '../src/geom';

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
afterEach(() => { document.body.innerHTML = ''; });

const L = new Doc().style.bondLength, DEG = Math.PI / 180;
const atom = (id: number): PushEnd => ({ kind: 'atom', id });
const mid = (s: Shape): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const gapTo = (b: Rect, p: Vec) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2));
const angleBetween = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b)))));
const symbols = (doc: Doc, ...kinds: string[]) => [...doc.shapes.values()].filter((s) => kinds.includes(s.symbol!));

/** Builds a drawing in bond lengths, y up. */
function build<T>(f: (at: (x: number, y: number, z?: number, more?: object) => number, join: (a: number, b: number, order?: 1 | 2 | 3) => number) => T) {
  const doc = new Doc();
  const ids = doc.edit('build', () => f(
    (x, y, z = 6, more = {}) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id,
    (a, b, order = 1) => doc.addBond(a, b, order).id,
  ));
  return { doc, m: plainMeasure(doc), ...ids };
}
/** A lone pair on an atom in a direction (degrees, 0 to the right, clockwise). */
const pair = (doc: Doc, id: number, deg: number, symbol = 'LonePair') => doc.edit('pair', () => {
  const m = plainMeasure(doc), d = { x: Math.cos(deg * DEG), y: Math.sin(deg * DEG) }, c = symbolAt(doc, m, id, d, 2.6), n = perp(d);
  const s = doc.addShape({ kind: 'symbol', symbol: symbol as Shape['symbol'], x1: c.x - n.x * 1.12, y1: c.y - n.y * 1.12, x2: c.x + n.x * 1.12, y2: c.y + n.y * 1.12 });
  doc.updateShape(s.id, { pin: symbolPin(doc, s)! });
  return s.id;
});
const push = (doc: Doc, from: PushEnd, to: PushEnd) => {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  return doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
};
const editor = (doc: Doc) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed as unknown as { placeSymbol(kind: string, h: unknown, p: Vec, aim?: Vec): void };
};
/** The angles between neighboring directions round a circle, smallest first. */
const steps = (dirs: Vec[]) => {
  const at = dirs.map((d) => ((Math.atan2(d.y, d.x) / DEG) + 360) % 360).sort((a, b) => a - b);
  return at.map((a, i) => Math.round((at[(i + 1) % at.length] - a + 360) % 360)).sort((a, b) => a - b);
};

describe('lone pairs round an atom', () => {
  it('sit 90° apart when there are three and 120° apart when there are two, clear of the bonds', () => {
    // an alkoxide's O and an ether's, whichever way their bonds run
    for (let turn = 0; turn < 360; turn += 45) {
      const u = (deg: number): [number, number] => [Math.cos((turn + deg) * DEG), Math.sin((turn + deg) * DEG)];
      const { doc, m, o, e } = build((at, join) => {
        const o = at(0, 0, 8, { charge: -1 }), e = at(8, 0, 8);
        join(o, at(...u(0)));
        for (const d of [0, 120]) { const [x, y] = u(d); join(e, at(8 + x, y)); }
        return { o, e };
      });
      const three = pairDirs(doc, m, o, 3), two = pairDirs(doc, m, e, 2);
      expect(steps(three)).toEqual([90, 90, 180]);
      const between = angleBetween(two[0], two[1]) / DEG;
      expect(between).toBeGreaterThan(74);
      for (const [id, dirs] of [[o, three], [e, two]] as const) for (const n of doc.neighbors(id)) for (const d of dirs) expect(angleBetween(d, norm(sub(n, doc.atoms.get(id)!))) / DEG).toBeGreaterThan(59);
    }
    // a carbonyl's O: 120° apart, 120° from its bond
    const { doc, m, o } = build((at, join) => { const o = at(0, 1, 8); join(at(0, 0), o, 2); return { o }; });
    expect(steps(pairDirs(doc, m, o, 2))).toEqual([120, 240]);
  });

  it('are never put beyond the hydrogens of a label', () => {
    const { doc, m, o } = build((at) => ({ o: at(0, 0, 8, { charge: -1 }) }));
    const own = plainMeasure(doc).atomBoxes(doc.atoms.get(o)!);
    for (let deg = 0; deg < 360; deg += 15) {
      const at = symbolAt(doc, m, o, symbolDir(doc, m, o, { x: Math.cos(deg * DEG), y: Math.sin(deg * DEG) }), 2.6);
      const gaps = own.map((b) => gapTo(b, at));
      // nearest the box that holds the O itself
      const O = doc.atoms.get(o)!, mine = own.findIndex((b) => gapTo(b, O) === 0);
      expect(gaps[mine]).toBeLessThanOrEqual(Math.min(...gaps.filter((_, i) => i !== mine && i !== own.length - 1)) + 1e-6);
    }
  });

  it('clicked on one after another stay evenly spaced, in one undo step each', () => {
    const { doc, o } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }); join(o, at(-1, 0)); return { o }; });
    const ed = editor(doc), O = doc.atoms.get(o)!;
    const ways = () => symbols(doc, 'LonePair').map((s) => norm(sub(mid(s), O)));
    ed.placeSymbol('LonePair', { kind: 'atom', id: o }, O);
    ed.placeSymbol('LonePair', { kind: 'atom', id: o }, O);
    // (109° on an sp3 oxygen)
    expect(steps(ways())).toEqual([109, 251]);
    ed.placeSymbol('LonePair', { kind: 'atom', id: o }, O);
    expect(steps(ways())).toEqual([90, 90, 180]);
    doc.undo();
    expect(steps(ways())).toEqual([109, 251]);
  });

  it('put somewhere by hand stay there when another is clicked on', () => {
    const { doc, o } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }); join(o, at(-1, 0)); return { o }; });
    const id = pair(doc, o, 37), was = { ...doc.shapes.get(id)! };
    editor(doc).placeSymbol('LonePair', { kind: 'atom', id: o }, doc.atoms.get(o)!);
    expect(symbols(doc, 'LonePair')).toHaveLength(2);
    expect(mid(doc.shapes.get(id)!)).toEqual(mid(was as Shape));
  });
});

describe('a formal charge in a mechanism', () => {
  const run = (doc: Doc, ids: number[]) => doc.edit('signs', () => chargesByAtoms(doc, plainMeasure(doc), ids));

  it('goes by the atom that has it, not after its hydrogens', () => {
    // (hydronium set to run right, OH3: by itself it is H3O, whose sign is by its O as it is)
    const { doc, m, hydronium, oxonium } = build((at, join) => {
      const hydronium = at(0, 0, 8, { charge: 1, just: 'right' }), oxonium = at(6, 0, 8, { charge: 1 });
      join(oxonium, at(5.13, -0.5));
      return { hydronium, oxonium };
    });
    run(doc, [hydronium, oxonium]);
    const signs = symbols(doc, 'Plus');
    expect(signs).toHaveLength(2);
    for (const id of [hydronium, oxonium]) {
      const a = doc.atoms.get(id)!, s = signs.find((x) => x.pin?.ref[0] === id)!, boxes = m.atomBoxes(a);
      expect(a).toMatchObject({ charge: 1, hideCharge: true });
      const mine = boxes.findIndex((b) => gapTo(b, a) === 0), gaps = boxes.map((b) => gapTo(b, mid(s)));
      expect(gaps[mine]).toBe(Math.min(...gaps));
      expect(dist(mid(s), a)).toBeLessThan(0.75 * L);
      // off to the side: not straight above, below or beside
      const d = norm(sub(mid(s), a));
      expect(Math.min(Math.abs(d.x), Math.abs(d.y))).toBeGreaterThan(0.25);
    }
  });

  it('goes above its atom at the right where that is clear, and to another place above it where a bond is there', () => {
    const { doc, open, bonded } = build((at, join) => {
      const open = at(0, 0, 8, { charge: 1 }), bonded = at(6, 0, 8, { charge: 1 });
      join(open, at(-0.87, -0.5)); join(bonded, at(6.87, 0.5));
      return { open, bonded };
    });
    run(doc, [open, bonded]);
    const off = (id: number) => { const s = symbols(doc, 'Plus').find((x) => x.pin?.ref[0] === id)!; return sub(mid(s), doc.atoms.get(id)!); };
    expect(off(open).x).toBeGreaterThan(0.15 * L);
    expect(off(open).y).toBeLessThan(-0.15 * L);
    expect(off(bonded).y).toBeLessThan(-0.15 * L);
  });

  it('already next to its atom stays in the label', () => {
    const { doc, ids } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }), br = at(5, 0, 35, { charge: -1 }); join(at(-1, 0), o); return { ids: [o, br] }; });
    expect(run(doc, ids)).toEqual([]);
    expect(doc.shapes.size).toBe(0);
  });

  it('moves out from under an arrow, a carbocation\'s too, but one moved by hand stays', () => {
    const { doc, c, h } = build((at, join) => {
      const c = at(0, 0, 6, { charge: 1 });
      for (const [x, y] of [[-0.87, -0.5], [0.87, -0.5], [0, 1]]) join(c, at(x, y));
      return { c, h: at(6, 0, 8, { charge: 1, just: 'right' }) };
    });
    run(doc, [c, h]);
    // nothing by the carbocation: its sign stays as it is drawn
    expect(symbols(doc, 'Plus')).toHaveLength(1);
    const arrowAt = (p: Vec) => doc.edit('arrow', () => doc.addArrow({ tail: { x: p.x - 4, y: p.y - 4 }, head: { x: p.x + 4, y: p.y + 4 }, sweep: 0.4, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
    const near = (p: Vec) => Math.min(...[...doc.arrows.values()].flatMap((r) => arrowPath(r)).map((q) => dist(p, q)));
    const auto = symbols(doc, 'Plus')[0];
    arrowAt(mid(auto));
    run(doc, [h]);
    expect(near(mid(doc.shapes.get(auto.id)!))).toBeGreaterThan(0.25 * L);
    // moved by hand onto the arrow: left there
    const hand = { x1: auto.x1 + 1, y1: auto.y1 + 1.7, x2: auto.x2 + 1, y2: auto.y2 + 1.7 };
    doc.edit('hand', () => doc.updateShape(auto.id, { ...hand, pin: makePin(doc, 'atom', [h], mid({ ...auto, ...hand } as Shape))! }));
    run(doc, [h]);
    expect(doc.shapes.get(auto.id)).toMatchObject(hand);
    // an arrow over the carbocation's sign
    const C = doc.atoms.get(c)!;
    arrowAt(carbonCharge(doc, C).at);
    run(doc, [c]);
    const sign = symbols(doc, 'Plus').find((s) => s.pin?.ref[0] === c)!;
    expect(doc.atoms.get(c)).toMatchObject({ charge: 1, hideCharge: true });
    expect(near(mid(sign))).toBeGreaterThan(0.25 * L);
    expect(dist(mid(sign), C)).toBeLessThan(0.6 * L);
  });

  it('put by its atom comes back from a ChemDraw file as the atom\'s charge, in the same place', () => {
    const { doc, o } = build((at, join) => { const o = at(0, 0, 8, { charge: 1 }); join(o, at(-0.87, -0.5)); return { o }; });
    run(doc, [o]);
    const s = symbols(doc, 'Plus')[0], back = readCdxml(writeCdxml(doc)).doc;
    const O = [...back.atoms.values()].find((a) => a.z === 8)!, t = symbols(back, 'Plus')[0];
    expect(O).toMatchObject({ charge: 1, hideCharge: true });
    const off = sub(mid(s), doc.atoms.get(o)!), now = sub(mid(t), O);
    expect(dist(off, now)).toBeLessThan(0.1);
  });
});

describe('where an arrow leaves and lands', () => {
  it('leaves a gap between a bond and the arrow that starts from it', () => {
    for (const order of [1, 2, 3] as const) {
      const { doc, m, b, y } = build((at, join) => { const x = at(0, 0, order === 3 ? 6 : 8), y = at(0, 1, order === 3 ? 7 : 8); return { b: join(x, y, order), y }; });
      const r = pushArrow(doc, m, { kind: 'bond', id: b }, atom(y))!;
      expect(Math.abs(r.tail.x - 200)).toBeGreaterThan(0.12 * L);
      expect(Math.abs(r.tail.x - 200)).toBeLessThan(0.45 * L);
    }
  });

  it('points at the middle of the atom it goes to, whatever the rest of its label', () => {
    // hydroperoxide to borane's B; hydroxide to a carbocation's C; an O–H bond's pair to its O
    const { doc, m, nu, b, c, oh, o } = build((at, join) => {
      const nu = at(0, 0, 8, { charge: -1 }), b = at(3, 0.4, 5), c = at(0, 3.5, 6, { charge: 1 });
      join(b, at(3.87, 0.9));
      for (const [x, y] of [[0.5, 0.87], [-0.5, 0.87]]) join(c, at(x, 3.5 + y));
      const o = at(8, 0, 8, { charge: 1 }), h = at(8.87, 0.5, 1);
      join(o, at(7.13, 0.5)); join(o, at(8, -1));
      return { nu, b, c, oh: join(o, h), o };
    });
    for (const [from, to] of [[atom(nu), b], [atom(nu), c], [{ kind: 'bond', id: oh } as PushEnd, o]] as const) {
      const r = pushArrow(doc, m, from, atom(to))!, pts = arrowPath(r as never), A = doc.atoms.get(to)!;
      const near = pts.filter((p) => dist(p, r.head) > 2), into = norm(sub(r.head, near[near.length - 1]));
      expect(dot(into, norm(sub(A, r.head)))).toBeGreaterThan(Math.cos(25 * DEG));
      expect(dist(r.head, A)).toBeLessThan(0.8 * L);
    }
  });
});

describe('lone pairs in the next intermediate', () => {
  /** Hydroxide and bromomethane, with the hydroxide's three pairs drawn, and `onBr` of the Br's. */
  const sn2 = (onBr: number) => {
    const { doc, o, c, br, cb } = build((at, join) => { const o = at(0, 0, 8, { charge: -1 }), c = at(2, 0), br = at(3, 0, 35); return { o, c, br, cb: join(c, br) }; });
    const from = pair(doc, o, -90);
    pair(doc, o, 180); pair(doc, o, 90);
    for (const way of [-90, 0, 90].slice(0, onBr)) pair(doc, br, way);
    push(doc, { kind: 'pair', id: from }, atom(c));
    push(doc, { kind: 'bond', id: cb }, atom(br));
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    const on = (id: number) => symbols(out, 'LonePair').filter((s) => s.pin?.ref[0] === id).length;
    return { o: on(o), br: on(br), charge: out.atoms.get(br)!.charge };
  };

  it('are the drawn ones no arrow took, the pair an arrow gives an atom being read from its charge', () => {
    expect(sn2(0)).toEqual({ o: 2, br: 0, charge: -1 });
    expect(sn2(1)).toEqual({ o: 2, br: 1, charge: -1 });
  });

  it('are all drawn where the starting structure had all of its own drawn', () => {
    expect(sn2(3)).toEqual({ o: 2, br: 4, charge: -1 });
  });
});
