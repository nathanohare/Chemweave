// @vitest-environment jsdom
//
// The reaction animation shows bonds, marks, circles and labels as the still drawing does, checked
// against the renderer itself: what each paints is turned into pixels and compared
// (morph-still-ink.ts). The structures are made here; no chemistry values are tested.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond, type BondDisplay } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { writeMark } from '../src/chem/label-marks';
import { Clip, DEFAULT_TIMING, buildSteps, planOf, type Step } from '../src/morph/clip';
import { frame } from '../src/morph/frame';
import type { Mapping } from '../src/morph/mapping';
import { fitFrom, rotation } from '../src/morph/rotate';
import { changeColor, SchemeClip, schemeCopy } from '../src/morph/scheme-clip';
import { hexRgb, type MScene } from '../src/morph/scene';
import { readColor, type Item } from '../src/render/vector';
import { arial, frameItems, frameOf, inkApart, newRenderer, pixels, sameIds, startPixels, stillItems, wholeScene } from './morph-still-ink';

beforeAll(startPixels);

const L = 14.4, H = L / 2, W = L * Math.sin(Math.PI / 3);
const BOX = { x1: -22, y1: -32, x2: 45, y2: 22 };
const DISPLAYS: BondDisplay[] = ['solid', 'wedge', 'hashWedge', 'hash', 'bold', 'dash', 'wavy', 'dative', 'hollowWedge', 'wavyWedge', 'hydrogen', 'ionic'];
const drawing = (fn: (d: Doc) => void) => { const d = new Doc(); d.edit('build', () => fn(d)); return d; };
const at = (d: Doc, x: number, y: number, z = 6, extra: Partial<Atom> = {}) => d.addAtom(x, y, z, extra).id;

/** Places for the bond under test, each giving its two atoms. */
const PLACES: Record<string, (d: Doc) => [number, number]> = {
  'in a chain': (d) => { const a = at(d, 0, 0), b = at(d, W, -H), c = at(d, 2 * W, 0), e = at(d, 3 * W, -H); d.addBond(a, b); d.addBond(c, e); return [b, c]; },
  'to a labeled atom': (d) => { const a = at(d, 0, 0), b = at(d, W, -H), c = at(d, 2 * W, 0), e = at(d, W, -H - L, 8); d.addBond(a, b); d.addBond(b, c); return [b, e]; },
  'from a labeled atom': (d) => { const a = at(d, 0, 0, 7), b = at(d, W, -H), c = at(d, 2 * W, 0); d.addBond(b, c); return [a, b]; },
  'from a bare end': (d) => { const a = at(d, 0, 0), b = at(d, W, -H), c = at(d, 2 * W, 0), e = at(d, W, -H - L); d.addBond(a, b); d.addBond(b, c); return [e, b]; },
  'in a ring': (d) => {
    const r = [0, 1, 2, 3, 4, 5].map((i) => at(d, L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)));
    for (let i = 1; i < 6; i++) d.addBond(r[i], r[(i + 1) % 6], i % 2 ? 1 : 2);
    return [r[0], r[1]];
  },
  'on its own': (d) => [at(d, 0, 0), at(d, 20, 8)],
};
/** Where the animation's first frame, its last, or one between a drawing and itself differs from the still drawing. */
function differences(order: number, displays: readonly BondDisplay[], extra: Partial<Bond> = {}, places = Object.keys(PLACES)): string[] {
  const out: string[] = [];
  for (const place of places) for (const display of displays) {
    const d = drawing((doc) => { const [a, b] = PLACES[place](doc); doc.addBond(a, b, order, display, extra); });
    const plain = drawing((doc) => { const [a, b] = PLACES[place](doc); doc.addBond(a, b); });
    const A = wholeScene(d), P = wholeScene(plain), still = stillItems(d);
    for (const [name, items] of [['first', frameOf(A, P, 0)], ['last', frameOf(P, A, 1)], ['middle', frameOf(A, A, 0.5)]] as const) {
      const n = inkApart(still, items, BOX);
      if (n > 4) out.push(`${display} ${place}, ${name} frame: ${n}`);
    }
  }
  return out;
}
/** The still drawing's ink against the first frame's, for a whole drawing. */
function apart(d: Doc, top = -Infinity): number {
  const A = wholeScene(d), e = A.extent();
  return inkApart(stillItems(d), frameOf(A, A, 0), { x1: e.x1 - 15, y1: Math.max(top, e.y1 - 15), x2: e.x2 + 15, y2: e.y2 + 15 });
}
const words = (items: Item[]) => items.flatMap((it) => (it.kind === 'text' ? [`${it.text} ${it.family} ${it.bold ? 'bold' : ''} ${it.italic ? 'italic' : ''} ${it.size.toFixed(1)} ${it.x.toFixed(1)} ${it.y.toFixed(1)}`] : []));

describe('bonds in the animation look as drawn', () => {
  it('a partial bond', () => expect(differences(0.5, DISPLAYS)).toEqual([]), 60000);
  it('hydrogen and ionic bonds', () => expect(differences(1, ['hydrogen', 'ionic'])).toEqual([]), 60000);
  it('hollow and wavy wedges', () => expect(differences(1, ['hollowWedge', 'wavyWedge'])).toEqual([]), 60000);
  it('hashed wedges, hashed and dashed bonds have the still drawing\'s marks', () => expect(differences(1, ['hashWedge', 'hash', 'dash'])).toEqual([]), 60000);
  it('solid, wedged, bold, wavy and dative bonds', () => expect(differences(1, ['solid', 'wedge', 'bold', 'wavy', 'dative'])).toEqual([]), 60000);
  it('a double bond\'s main line', () => {
    for (const dpos of ['auto', 'left', 'right', 'center'] as const) expect(differences(2, DISPLAYS, { dpos }), dpos).toEqual([]);
  }, 120000);
  it('a double bond\'s dashed, bold or hashed second line', () => {
    for (const line2 of ['dash', 'bold', 'hash'] as const) expect(differences(2, ['solid', 'bold'], { line2 }), line2).toEqual([]);
  }, 60000);
  it('an aromatic bond drawn as one line', () => expect(differences(1.5, DISPLAYS, { plain: true })).toEqual([]), 60000);
  it('an aromatic bond with a dashed line', () => expect(differences(1.5, DISPLAYS)).toEqual([]), 60000);
  it('a triple bond, bold in its middle line only', () => expect(differences(3, DISPLAYS)).toEqual([]), 60000);
  it('a triple bond with a dashed third line, on either side', () => {
    for (const dpos of ['auto', 'left', 'right'] as const) expect(differences(3, ['solid', 'bold'], { line2: 'dash', dpos }), dpos).toEqual([]);
  }, 60000);
  it('a quadruple bond', () => expect(differences(4, DISPLAYS)).toEqual([]), 60000);
  it('bonds with a size or widths of their own', () => {
    for (const extra of [{ s: 2 }, { boldWidth: 4, hashSpacing: 4 }]) for (const o of [1, 2]) expect(differences(o, DISPLAYS, extra, ['in a chain']), JSON.stringify(extra)).toEqual([]);
  }, 60000);

  it('a wedge\'s wide end joins the bond it meets', () => {
    const off: string[] = [];
    for (const d2 of DISPLAYS) for (const wedgeLast of [true, false]) {
      const n = apart(drawing((d) => { const a = at(d, 0, 0), b = at(d, W, -H), c = at(d, 2 * W, 0); if (wedgeLast) d.addBond(a, b, 1, 'wedge'); else d.addBond(b, a, 1, 'wedge'); d.addBond(b, c, 1, d2); }));
      if (n > 4) off.push(`${d2} ${wedgeLast}: ${n}`);
    }
    expect(off).toEqual([]);
  });

  it('a wedge behind another bond has a gap where it crosses', () => {
    expect(apart(drawing((d) => { const a = at(d, 0, 0), b = at(d, 30, 0), c = at(d, 15, -14), e = at(d, 15, 14); d.addBond(a, b, 1, 'wedge'); d.addBond(c, e); }))).toBeLessThan(5);
  });

  it('a bond that would run under a charge starts past it', () => {
    expect(apart(drawing((d) => {
      const n = at(d, 0, 0, 7, { charge: 1 });
      for (const [x, y] of [[-W, H], [W, H], [0, -L], [W, -H]]) d.addBond(n, at(d, x, y));
    }))).toBeLessThan(5);
  });

  it('a ligand bonded face on: its circle, and lines to each of its atoms', () => {
    for (const spokes of [false, true]) {
      const n = apart(drawing((d) => {
        const ring = [0, 1, 2, 3, 4].map((i) => at(d, L * Math.cos((i * 2 * Math.PI) / 5), 0.4 * L * Math.sin((i * 2 * Math.PI) / 5)));
        ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 5], i === 0 || i === 2 ? 2 : 1));
        const b = bondHapto(d, at(d, 0, 30, 26), ring)!;
        if (spokes) d.updateBond(b.id, { spokes: true });
      // (with lines to each atom, from just under the ring down: the lines pass behind the ring's
      // near edge, in which the still drawing also leaves a gap for the one line it doesn't draw)
      }), spokes ? 6 : undefined);
      expect(n, `spokes ${spokes}`).toBeLessThan(5);
    }
  });

  it('an open ligand bonded face on: the arc along it', () => {
    for (const n of [3, 4, 5]) for (const colors of [[undefined], ['#0000ff', '#ff0000']]) expect(apart(openLigand(n, colors)), `${n} atoms ${colors.join()}`).toBeLessThan(5);
    // half way to the same one 20 pt over it is as drawn 10 pt over; from a ligand with no metal it fades in
    const A = wholeScene(openLigand(3)), F = frameOf(A, wholeScene(openLigand(3, [undefined], 20)), 0.5);
    expect(inkApart(stillItems(openLigand(3, [undefined], 10)), F, { x1: -20, y1: -30, x2: 60, y2: 50 })).toBeLessThan(5);
    const free = wholeScene(drawing((d) => { const [a, b, c] = [at(d, 0, 0), at(d, W, -H), at(d, 2 * W, 0)]; d.addBond(a, b, 2); d.addBond(b, c); }));
    expect(free.arcs).toEqual([]);
    const some = frame(free, A, sameIds(free, A), 0.5).arcs;
    expect(some.map((x) => x.alpha > 0.2 && x.alpha < 0.8)).toEqual([true]);
  });
});

/** An allyl or a longer open chain bonded to a metal as one, its bonds in `colors` in turn. */
const openLigand = (n: number, colors: (string | undefined)[] = [undefined], dx = 0) => drawing((d) => {
  const c = Array.from({ length: n }, (_, i) => at(d, dx + i * W, i % 2 ? -H : 0));
  c.slice(1).forEach((a, i) => d.addBond(c[i], a, i % 2 ? 1 : 2, 'solid', { color: colors[i % colors.length] }));
  bondHapto(d, at(d, dx + ((n - 1) * W) / 2, 28, 26), c);
});

describe('a step starts from the first drawing and ends in the second without a jump', () => {
  /** Ink that moves between the first drawing and just after it, and between just before the last and it. */
  const jumps = (A: MScene, B: MScene, M: Mapping, box = BOX): [number, number] => {
    const f = (t: number) => frameItems(frame(A, B, M, t), A, t);
    return [inkApart(f(0), f(0.0015), box), inkApart(f(1), f(0.9985), box)];
  };
  type Kind = [number, BondDisplay, Partial<Bond>?];
  const KINDS: Kind[] = [
    [0.5, 'dash'], [1, 'solid'], [1, 'wedge'], [1, 'bold'], [1.5, 'solid'], [1.5, 'dash'], [2, 'solid', { dpos: 'left' }], [2, 'solid', { dpos: 'right' }],
    [2, 'solid', { dpos: 'center' }], [2, 'dash'], [2, 'dash', { dpos: 'center' }], [2, 'bold', { dpos: 'center' }], [2, 'hash', { dpos: 'center' }], [2, 'wavy'],
    [2, 'solid', { line2: 'dash' }], [2, 'solid', { line2: 'bold', dpos: 'center' }], [3, 'solid'], [3, 'bold'], [3, 'solid', { line2: 'dash' }], [4, 'solid'],
  ];
  const other = { left: 'right', right: 'left' } as Record<string, Bond['dpos']>;

  it('for every kind of bond becoming every other, stored either way round', () => {
    for (const label of [false, true]) {
      const make = ([order, display, extra = {}]: Kind, back: boolean) => wholeScene(drawing((d) => {
        const a = at(d, 0, 0), b = at(d, W, -H), c = at(d, 2 * W, 0, label ? 7 : 6);
        d.addBond(a, b);
        // (the other way round, its left is its right)
        if (back) d.addBond(c, b, order, display, { ...extra, ...(extra.dpos && other[extra.dpos] ? { dpos: other[extra.dpos] } : {}) }); else d.addBond(b, c, order, display, extra);
        if (!label) d.addBond(c, at(d, 3 * W, -H));
      }));
      const from = KINDS.map((k) => make(k, false)), off: string[] = [];
      for (const back of [false, true]) {
        const to = KINDS.map((k) => make(k, back));
        from.forEach((A, i) => to.forEach((B, j) => { const [p, q] = jumps(A, B, sameIds(A, B)); if (p > 7 || q > 7) off.push(`${JSON.stringify(KINDS[i])} to ${JSON.stringify(KINDS[j])}, back ${back}: ${p} ${q}`); }));
      }
      expect(off, `label ${label}`).toEqual([]);
    }
  }, 120000);

  it('for a line that travels from a double bond to the bond beside it, past labels', () => {
    const off: string[] = [];
    for (const [u, v, w] of [[6, 6, 6], [8, 6, 6], [6, 7, 6], [6, 6, 8], [8, 6, 8]]) for (const back of [false, true]) for (const dA of ['auto', 'center'] as const) for (const dB of ['auto', 'center'] as const) for (const formed of [false, true]) {
      const make = (after: boolean) => wholeScene(drawing((d) => {
        const a = at(d, 0, 0, u), b = at(d, W, -H, v), c = at(d, 2 * W, 0, w);
        d.addBond(a, b, after ? 1 : 2, 'solid', after ? {} : { dpos: dA });
        // (a pair that forms a new bond, or one that makes a single bond double)
        if (after || !formed) { const [x, y] = back && after ? [c, b] : [b, c]; d.addBond(x, y, after && !formed ? 2 : 1, 'solid', after && !formed ? { dpos: dB } : {}); }
        if (u === 6) d.addBond(at(d, -W, -H), a);
      }));
      const A = make(false), B = make(true), id = (s: MScene, x: string, y: string) => s.bondBetween(x, y)!;
      const M = sameIds(A, B);
      M.bmap = new Map([[id(A, '1', '2'), id(B, '1', '2')], ...(formed ? [] : [[id(A, '2', '3'), id(B, '2', '3')] as [string, string]])]);
      if (u === 6) M.bmap.set(id(A, '1', '4'), id(B, '1', '4'));
      M.slides = [{ src: id(A, '1', '2'), tu: '2', tv: '3', tgtA: formed ? null : id(A, '2', '3'), tgtB: id(B, '2', '3') }];
      const [p, q] = jumps(A, B, M);
      if (p > 7 || q > 7) off.push(`${u} ${v} ${w} back ${back} ${dA} ${dB} formed ${formed}: ${p} ${q}`);
    }
    expect(off).toEqual([]);
  }, 60000);

  it('for a charge whose sign changes place as bonds form', () => {
    const make = (n: number) => wholeScene(drawing((d) => {
      const c = at(d, 0, 0, 7, { charge: 1 });
      for (const [x, y] of [[-W, H], [W, H], [0, -L], [W, -H]].slice(0, n)) d.addBond(c, at(d, x, y));
    }));
    const A = make(1), B = make(4);
    for (const [p, q] of [[A, B], [B, A]]) { const [i, j] = jumps(p, q, sameIds(p, q)); expect(Math.max(i, j)).toBeLessThan(8); }
  });

  it('for lines to each atom of a ligand that change color, look and number', () => {
    const make = (color: string, display: BondDisplay, held = 5) => wholeScene(drawing((d) => {
      const ring = [0, 1, 2, 3, 4].map((i) => at(d, L * Math.cos((i * 2 * Math.PI) / 5), 0.4 * L * Math.sin((i * 2 * Math.PI) / 5)));
      ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 5], i === 0 || i === 2 ? 2 : 1));
      const m = at(d, 0, 30, 26), b = bondHapto(d, m, ring.slice(0, held))!;
      d.updateBond(b.id, { spokes: true, color, display });
    }));
    const A = make('#0000ff', 'solid'), B = make('#ff0000', 'dash'), C = make('#0000ff', 'solid', 3);
    const box = { x1: -20, y1: -10, x2: 20, y2: 40 };
    for (const [p, q] of [[A, B], [B, A], [A, C], [C, A]]) { const [i, j] = jumps(p, q, sameIds(p, q), box); expect(Math.max(i, j)).toBeLessThan(8); }
    const spokes = (t: number) => frame(A, B, sameIds(A, B), t).lines.filter((l) => l.grp.includes('/')).map((l) => l.color.map((c) => Math.round(c * 10) / 10));
    expect(spokes(0.5)).toEqual(Array(5).fill([0.5, 0, 0.5]));
  });
});

describe('colors not written as #rrggbb', () => {
  it('are read in the animation, and see-through ones keep that in Whole Scheme', () => {
    // CSS Color Module Level 4: green is #008000, and hsl(240 100% 50%) is blue
    expect(hexRgb('green').map((c) => Math.round(c * 255))).toEqual([0, 128, 0]);
    expect(hexRgb('hsl(240, 100%, 50%)')).toEqual([0, 0, 1]);
    expect(hexRgb('rgb(255, 0, 0)')).toEqual([1, 0, 0]);
    expect(hexRgb('no color')).toEqual([0, 0, 0]);
    for (const kind of ['break', 'form'] as const) for (const t of [0, 1]) {
      const c = changeColor(kind, t, undefined, 'rgba(0, 0, 255, 0.5)');
      // (a forming bond is left as drawn at first)
      if (c === undefined) { expect([kind, t]).toEqual(['form', 0]); continue; }
      const k = readColor(c)!;
      expect([k.r, k.g, k.b, k.a], `${kind} ${t}`).toEqual([0, 0, 255, 0.5]);
    }
  });
});

describe('marks, circles and labels in the animation look as drawn', () => {
  it('ring-fusion hydrogens, moving with their atom', () => {
    for (const hDot of ['dot', 'dash'] as const) for (const up of [1, -1]) {
      const make = (dx: number) => drawing((d) => { const c = at(d, dx, 0, 6, { hDot, color: '#ff0000' }); for (const [x, y] of [[0, L * up], [W, -H * up], [-W, -H * up]]) d.addBond(c, at(d, x + dx, y)); });
      expect(apart(make(0)), `${hDot} ${up}`).toBeLessThan(5);
      // half way to the same structure 20 pt to the right: as drawn 10 pt over
      const F = frameOf(wholeScene(make(0)), wholeScene(make(20)), 0.5);
      expect(inkApart(stillItems(make(10)), F, { x1: -20, y1: -25, x2: 40, y2: 25 }), `${hDot} ${up} moving`).toBeLessThan(5);
    }
  });

  it('the circle of a colored ring, each stretch in its bond\'s color', () => {
    const ring = (colors: string[]) => drawing((d) => {
      const r = [0, 1, 2, 3, 4, 5].map((i) => at(d, L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)));
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % 6], 1.5, 'solid', { circle: true, color: colors[i % colors.length] }));
    });
    const box = { x1: -20, y1: -20, x2: 20, y2: 20 };
    for (const colors of [['#0000ff'], ['#0000ff', '#ff0000']]) {
      const d = ring(colors), A = wholeScene(d);
      const p = pixels(stillItems(d), box), q = pixels(frameOf(A, A, 0), box);
      let wrong = 0;
      for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
        // the circle's own pixels: 0.62 of the way out to the bonds' middles, clear of the bonds
        const X = (x + 0.5) / 6 - 20, Y = (y + 0.5) / 6 - 20;
        if (Math.abs(Math.hypot(X, Y) - 0.62 * W) > 0.1) continue;
        const i = 4 * (y * p.w + x);
        if (Math.abs(p.px[i] - q.px[i]) + Math.abs(p.px[i + 1] - q.px[i + 1]) + Math.abs(p.px[i + 2] - q.px[i + 2]) > 120) wrong++;
      }
      expect(wrong, colors.join()).toBeLessThan(12);
    }
    // half way from blue to red, the circle is half way between the two
    const mid = frameOf(wholeScene(ring(['#0000ff'])), wholeScene(ring(['#ff0000'])), 0.5);
    const strokes = mid.flatMap((it) => (it.kind === 'path' && it.stroke ? [readColor(it.stroke.color)!] : []));
    expect(strokes.length).toBe(7);
    for (const c of strokes) expect([c.r, c.g, c.b]).toEqual([128, 0, 128]);
  });

  it('labels in their own font, bold, italic and underlined', () => {
    const make = (extra: Partial<Atom>) => drawing((d) => d.addBond(at(d, 0, 0), at(d, W, -H, 8, extra)));
    const u = writeMark({ underline: true }), b = writeMark({ bold: true }), i = writeMark({ italic: true });
    for (const extra of [{ face: 1 }, { font: 'Courier New' }, { label: 'OMe', labelMarks: u + b + i }, { charge: -1, face: 1, font: 'Times New Roman' }] as Partial<Atom>[]) {
      const d = make(extra), A = wholeScene(d);
      expect(words(frameOf(A, A, 0.5)), JSON.stringify(extra)).toEqual(words(stillItems(d)));
      expect(apart(d), JSON.stringify(extra)).toBeLessThan(5);
    }
    // plain going bold: the one dissolves into the other
    const both = words(frameOf(wholeScene(make({})), wholeScene(make({ face: 1 })), 0.5));
    expect(both.some((w) => / bold /.test(w)) && both.some((w) => !/ bold /.test(w))).toBe(true);
  });
});

describe('the animation\'s picture', () => {
  it('holds an atom that swings widest between two quarters of a turn', () => {
    const d = drawing((doc) => doc.addBond(at(doc, 0, 0), at(doc, 100, 0)));
    const A = wholeScene(d), [c, o] = [...A.nodes.keys()];
    // half a turn that is furthest right an eighth of the way through
    const place = (t: number) => { const a = Math.PI * t - Math.PI / 8; return { pos: new Map([[c, { x: 0, y: 0 }], [o, { x: 100 * Math.cos(a), y: 0 }]]), depth: new Map([[c, 0], [o, 0]]) }; };
    const start = { ...A.nodes.get(o)!, p: place(0).pos.get(o)! }, end = { ...A.nodes.get(o)!, p: place(1).pos.get(o)! };
    const scene = (n: typeof start) => { const s = A.translated(0, 0); s.nodes.set(o, n); return s; };
    const S = scene(start), E = scene(end);
    const step = { A: S, B: E, map: sameIds(S, E), opt: { place }, swaps: new Map(), arrow: null, kind: 'turn' } as unknown as Step;
    expect(new Clip([step], DEFAULT_TIMING).box.x2).toBeGreaterThan(100.3);
  });

  it('of the whole scheme holds a long label at its edge', () => {
    const { doc, plan, r } = oxidation((d) => { d.updateAtom([...d.atoms.keys()].pop()!, { label: 'OSiPh2C(CH3)3' }); });
    const clip = arial(() => new SchemeClip(doc, plan, [], DEFAULT_TIMING, r));
    const box = arial(() => { r.useStyle(doc); return r.atomLayout(doc, [...doc.atoms.values()].pop()!).boxes; });
    expect(clip.box.x2).toBeGreaterThanOrEqual(Math.max(...box.map((b) => b.x2)));
  });
});

/** Ethanol to acetaldehyde (atoms 1 to 3, and the last three with the oxygen last), with what `more` adds. */
function oxidation(more: (d: Doc) => void = () => {}) {
  const doc = drawing((d) => {
    const lw = d.style.lineWidth;
    const a = at(d, 0, 0), b = at(d, W, -H), o = at(d, 2 * W, 0, 8);
    d.addBond(a, b); d.addBond(b, o, 1, 'solid', { color: '#0000ff' });
    d.addArrow({ tail: { x: 45, y: -4 }, head: { x: 125, y: -4 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
    const e = at(d, 140, 0), f = at(d, 140 + W, -H), g = at(d, 140 + 2 * W, 0, 8);
    d.addBond(e, f); d.addBond(f, g, 2, 'solid', { color: '#0000ff' });
  });
  doc.edit('more', () => more(doc));
  const r = newRenderer();
  return { doc, r, plan: arial(() => planOf(doc)) };
}

describe('Whole Scheme', () => {
  it('keeps several lines of conditions above an arrow between flat molecules', () => {
    const { doc, plan } = oxidation((d) => { d.addCaption({ x: 85, y: -56, runs: [{ text: 'reagent\nsolvent\ntemperature\ntime' }], justify: 'center' }); });
    expect(schemeCopy(doc, plan).captions.size).toBe(1);
  });

  it('keeps other text that reaches the scheme, and not text far from it', () => {
    const { doc, plan } = oxidation((d) => {
      d.addCaption({ x: 0, y: -50, runs: [{ text: 'one\ntwo\nthree\nfour' }], justify: 'left' });
      d.addCaption({ x: 0, y: -300, runs: [{ text: 'a title' }], justify: 'left' });
    });
    expect([...schemeCopy(doc, plan).captions.values()].map((c) => c.y)).toEqual([-50]);
  });

  it('mixes a changing bond from its own color, and back to it', () => {
    const { doc, plan, r } = oxidation();
    const clip = arial(() => new SchemeClip(doc, plan, buildSteps(doc, plan, r), DEFAULT_TIMING, r));
    const rgb = (c: string) => { const k = readColor(c)!; return [k.r, k.g, k.b, k.a]; };
    // the new π line of the blue C=O
    const [end] = [...clip.colorsAt(0, 1).pi.values()];
    expect(rgb(end.color)).toEqual([0, 0, 255, 1]);
    // a whole blue bond that goes: blue on the first frame and the last
    const { doc: d2, plan: p2, r: r2 } = oxidation((d) => { const b = d.bondBetween(1, 2)!; d.updateBond(b.id, { color: '#0000ff' }); });
    const c2 = arial(() => new SchemeClip(d2, p2, buildSteps(d2, p2, r2), DEFAULT_TIMING, r2)), id = d2.bondBetween(1, 2)!.id;
    c2.changes[0].breaking.push({ id, lines: 0 });
    for (const t of [0, 1]) expect(rgb(c2.colorsAt(0, t).bonds.get(id)!), `t ${t}`).toEqual([0, 0, 255, 1]);
  });
});

describe('two 3-D poses', () => {
  type V = [number, number, number];
  const turn = (R: readonly number[], [x, y, z]: V): V => [0, 3, 6].map((i) => R[i] * x + R[i + 1] * y + R[i + 2] * z) as V;
  const posed = (pts: V[]) => ({ nodes: new Map(pts.map((xyz, i) => [String(i), { key: String(i), xyz }])) }) as unknown as MScene;
  const fit = (P: V[], Q: V[]) => fitFrom(posed(P), posed(Q), new Map(P.map((_, i) => [String(i), String(i)])));

  it('of a flat molecule are not called mirror images', () => {
    const flat = [0, 1, 2, 3, 4, 5].map((i): V => [L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3), 0]);
    flat.push([2 * L, 0, 0]);
    const wrong: number[] = [];
    for (let k = 0; k < 60; k++) {
      const P = flat.map((p) => turn(rotation([0.6, 0.8, 0], 0.1 * k + 0.05), p)), Q = flat.map((p) => turn(rotation([0, 0.6, 0.8], 0.07 * k + 0.3), p));
      if (fit(P, Q).reflected) wrong.push(k);
      // as a file writes them, to a hundredth
      const cut = (l: V[]) => l.map((p) => p.map((v) => Math.round(v * 100) / 100) as V);
      if (fit(cut(P), cut(Q)).reflected) wrong.push(k + 0.5);
    }
    expect(wrong).toEqual([]);
  });

  it('that are mirror images still are', () => {
    // a center with four neighbors at four distances
    const P: V[] = [[0, 0, 0], [8, 8, 8], [-11, -11, 11], [-14, 14, -14], [18, -18, -18]];
    expect(fit(P, P.map((p) => turn(rotation([0, 0, 1], 1), p))).reflected).toBe(false);
    expect(fit(P, P.map(([x, y, z]) => turn(rotation([0, 0, 1], 1), [x, y, -z]))).reflected).toBe(true);
  });
});
