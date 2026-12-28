// @vitest-environment jsdom
// Drawing and editing, batch 2579: what a mechanism, the Hückel analysis, a drag, a cut, an area
// chart and some pictures got wrong. Structures and numbers are made up here in code.
// - Carbon forms no more than four bonds, on a metal too: more than an octet is refused as for any
//   carbon (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 5, on curly arrows).
// - In propenal (acrolein) each of the four atoms C=C–C=O gives one π electron and has no charge
//   (Streitwieser, Molecular Orbital Theory for Organic Chemists, 1961, ch. 5); a hydrogen bond to
//   the O uses a lone pair in the plane (IUPAC Recommendations 2011, Pure Appl. Chem. 83, 1637).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import type { Vec } from '../src/geom';
import { plainMeasure } from '../src/chem/reaction';
import { bondHapto } from '../src/chem/hapto';
import { piSystems } from '../src/chem/pi-system';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { fillHoldersDrawn, makeSmart, slotToHolder } from '../src/chem/smart-scheme';
import { radicalDotSpots } from '../src/render/radical-dots';
import { recordPicture } from '../src/render/picture';
import { drawChart } from '../src/render/chart-draw';
import type { SeriesData } from '../src/sheet/chart';
import type { Chart } from '../src/sheet/chart';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { copyForCut } from '../src/editor/cut-guard';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const draw = (doc: Doc, from: PushEnd, to: PushEnd): void => {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('Arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
};

describe('Draw Next Intermediate at a carbon on a metal', () => {
  /** Bromide beside a carbon with `methyls` methyls and one metal. */
  const site = (metal: number, methyls: number) => {
    const doc = new Doc(), L = doc.style.bondLength;
    return doc.edit('d', () => {
      const c = doc.addAtom(100, 100).id, m = doc.addAtom(100 + L, 100, metal).id;
      const bond = doc.addBond(c, m)!.id;
      for (const [x, y] of [[-0.5, 0.87], [-0.5, -0.87], [0.4, -0.9]].slice(0, methyls)) doc.addBond(c, doc.addAtom(100 + L * x, 100 + L * y).id);
      return { doc, c, m, bond, br: doc.addAtom(100, 100 + 3 * L, 35, { charge: -1 }).id };
    });
  };
  for (const [name, z] of [['zinc', 30], ['lithium', 3], ['palladium', 46]] as const) {
    it(`refuses a fifth bond at one on ${name}, however many hydrogens it has`, () => {
      for (const methyls of [0, 1, 3]) {
        const { doc, c, br } = site(z, methyls);
        draw(doc, { kind: 'atom', id: br }, { kind: 'atom', id: c });
        const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
        expect(r.issues.filter((i) => i.level === 'error' && i.atoms.includes(c)).map((i) => i.text), `${methyls}`).toEqual([expect.stringMatching(/5 bonds.*more than an octet/)]);
      }
    });
  }
  it('draws the step where the bond to the metal goes', () => {
    const { doc, c, m, bond, br } = site(30, 3);
    draw(doc, { kind: 'atom', id: br }, { kind: 'atom', id: c });
    draw(doc, { kind: 'bond', id: bond }, { kind: 'atom', id: m });
    const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(productDrawing(doc, r)).not.toBeNull();
  });
  it('draws the attack on a π-allyl drawn by three lines, wherever the metal stands, and a fishhook has its one message', () => {
    // (attack at an end of the allyl, its pair to palladium: Clayden, Greeves and Warren, 2nd ed., ch. 40)
    const L = new Doc().style.bondLength;
    for (const x of [-0.3, 0.5, 1.3]) {
      const doc = new Doc();
      const { c, cc, m, o } = doc.edit('d', () => {
        const a = [[0, 0], [0.87, 0.5], [1.73, 0]].map(([u, v]) => doc.addAtom(100 + u * L, 100 + v * L).id), pd = doc.addAtom(100 + x * L, 100 - 1.4 * L, 46).id;
        const dbl = doc.addBond(a[0], a[1], 2)!.id;
        doc.addBond(a[1], a[2]);
        for (const id of a) doc.addBond(pd, id);
        return { c: a[0], cc: dbl, m: pd, o: doc.addAtom(100 - L, 100 + 2 * L, 8, { charge: -1 }).id };
      });
      draw(doc, { kind: 'atom', id: o }, { kind: 'atom', id: c });
      draw(doc, { kind: 'bond', id: cc }, { kind: 'atom', id: m });
      const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
      expect(r.issues.filter((i) => i.level === 'error').map((i) => i.text), `${x}`).toEqual([]);
    }
    const { doc, c, br } = site(3, 0);
    draw(doc, { kind: 'atom', id: br }, { kind: 'atom', id: c });
    doc.edit('Fishhook', () => { for (const r of doc.arrows.values()) doc.updateArrow(r.id, { headStyle: 'halfLeft' }); });
    expect(readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())).issues.filter((i) => /octet/.test(i.text))).toEqual([]);
  });
  it('draws the attack on an alkene drawn on a metal by a line to each carbon, its pair going to the metal', () => {
    // (the Wacker process' step: Clayden, Greeves and Warren, 2nd ed., ch. 40)
    const doc = new Doc(), L = doc.style.bondLength;
    const { c, m, cc, o } = doc.edit('d', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(100 + L, 100).id, pd = doc.addAtom(100 + L / 2, 100 - 1.4 * L, 46).id;
      const dbl = doc.addBond(a, b, 2)!.id;
      doc.addBond(pd, a); doc.addBond(pd, b);
      return { c: a, m: pd, cc: dbl, o: doc.addAtom(100, 100 + 3 * L, 8, { charge: -1 }).id };
    });
    draw(doc, { kind: 'atom', id: o }, { kind: 'atom', id: c });
    draw(doc, { kind: 'bond', id: cc }, { kind: 'atom', id: m });
    const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(r.issues.filter((i) => /octet/.test(i.text))).toEqual([]);
  });
});

describe('Draw Next Intermediate at an alkene or an allyl on a metal by a line to each carbon', () => {
  // (attack from outside: the pair of the double bond becomes the bond from the other carbon to the metal; an allyl gives an
  // alkene on it. Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 40)
  const step = (allyl: boolean, head: 'full' | 'none' = 'full') => {
    const doc = new Doc(), L = doc.style.bondLength;
    const x = doc.edit('d', () => {
      const c = [[0, 0], [0.87, 0.5], [1.73, 0]].slice(0, allyl ? 3 : 2).map(([u, v]) => doc.addAtom(100 + u * L, 100 + v * L).id), pd = doc.addAtom(100 + 0.8 * L, 100 - 1.4 * L, 46).id;
      const cc = doc.addBond(c[0], c[1], 2)!.id;
      if (allyl) doc.addBond(c[1], c[2]);
      for (const id of c) doc.addBond(pd, id);
      return { c, pd, cc, o: doc.addAtom(100 - L, 100 + 2 * L, 8, { charge: -1 }).id };
    });
    if (head === 'full') draw(doc, { kind: 'atom', id: x.o }, { kind: 'atom', id: x.c[0] });
    draw(doc, { kind: 'bond', id: x.cc }, { kind: 'atom', id: x.pd });
    const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    const out = productDrawing(doc, r)!, orders = (p: number, q: number) => out.bondBetween(p, q)?.order ?? 0;
    return { ...x, orders };
  };
  it('leaves the attacked carbon off the metal, and the others on it by single bonds', () => {
    for (const allyl of [false, true]) {
      const { c, pd, o, orders } = step(allyl);
      expect([orders(o, c[0]), orders(c[0], c[1]), orders(c[0], pd), orders(c[1], pd), ...(allyl ? [orders(c[1], c[2]), orders(c[2], pd)] : [])], `${allyl}`).toEqual([1, 1, 0, 1, ...(allyl ? [1, 1] : [])]);
    }
  });
  it('refuses a fifth bond at a carbene and at a carbon between two metals', () => {
    for (const bridge of [false, true]) {
      const doc = new Doc(), L = doc.style.bondLength;
      const { c, br } = doc.edit('d', () => {
        const c = doc.addAtom(100, 100).id;
        doc.addBond(c, doc.addAtom(100 + L, 100, 44).id, bridge ? 1 : 2);
        if (bridge) doc.addBond(c, doc.addAtom(100 - L, 100, 44).id);
        for (const x of [-0.5, 0.5]) doc.addBond(c, doc.addAtom(100 + L * x, 100 - 0.87 * L).id);
        return { c, br: doc.addAtom(100, 100 + 3 * L, 35, { charge: -1 }).id };
      });
      draw(doc, { kind: 'atom', id: br }, { kind: 'atom', id: c });
      const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
      expect(r.issues.filter((i) => i.level === 'error' && i.atoms.includes(c)).map((i) => i.text), `${bridge}`).toEqual([expect.stringMatching(/5 bonds.*more than an octet/)]);
    }
  });
});

describe('The π system of a carbonyl with a hydrogen bond to its O', () => {
  const acrolein = (more?: (doc: Doc, o: number) => void) => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const a = [[0, 0, 6], [12, 7, 6], [24, 0, 6], [36, 7, 8]].map(([x, y, z]) => doc.addAtom(x, y, z).id);
      doc.addBond(a[0], a[1], 2); doc.addBond(a[1], a[2], 1); doc.addBond(a[2], a[3], 2);
      more?.(doc, a[3]);
      return a;
    });
    const got = piSystems(doc, ids);
    if (typeof got === 'string') return got;
    return got.map((s) => s.atoms.map((a) => [ids.indexOf(a.id), a.electrons, a.charge]).sort((p, q) => p[0] - q[0]));
  };
  it('is that of propenal, one electron from each of four neutral atoms', () => {
    const want = [[[0, 1, 0], [1, 1, 0], [2, 1, 0], [3, 1, 0]]];
    expect(acrolein()).toEqual(want);
    expect(acrolein((doc, o) => { doc.addBond(doc.addAtom(60, 7, 8).id, o, 1, 'hydrogen'); })).toEqual(want);
  });
  it('is the same where the O is written as a label', () => {
    expect(acrolein((doc, o) => { doc.updateAtom(o, { label: 'O' }); doc.addBond(doc.addAtom(60, 7, 8).id, o, 1, 'hydrogen'); })).toEqual([[[0, 1, 0], [1, 1, 0], [2, 1, 0], [3, 1, 0]]]);
  });
  it('is not calculated for a whole selected molecule either where its O gives a metal its pair', () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const a = [[0, 0, 6], [12, 7, 6], [24, 0, 6], [36, 7, 8], [60, 7, 30]].map(([x, y, z]) => doc.addAtom(x, y, z).id);
      doc.addBond(a[0], a[1], 2); doc.addBond(a[1], a[2], 1); doc.addBond(a[2], a[3], 2); doc.addBond(a[3], a[4], 1, 'dative');
      return a;
    });
    expect(piSystems(doc, ids, true)).toBe('metal');
    // (a part of it that is selected for itself is)
    expect(piSystems(doc, ids.slice(0, 2), true)).toHaveLength(1);
  });
  it('is not calculated without the O where that gives a metal its pair', () => {
    expect(acrolein((doc, o) => { doc.addBond(o, doc.addAtom(60, 7, 30).id, 1, 'dative'); })).toBe('metal');
  });
});

/** An editor whose pointer events are in the drawing's points. */
function editorOn(doc: Doc) {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = ed as any;
  Object.assign(overlay, { setPointerCapture: noop, releasePointerCapture: noop, hasPointerCapture: () => false });
  p.r.view.scale = 1; p.r.view.x = 0; p.r.view.y = 0;
  const fire = (type: string, q: Vec) => {
    const s = p.docPoint({ clientX: 0, clientY: 0 }), t = p.docPoint({ clientX: 100, clientY: 0 }), k = 100 / (t.x - s.x);
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: (q.x - s.x) * k, clientY: (q.y - s.y) * k, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.defineProperty(e, 'pointerId', { value: 1 }); Object.defineProperty(e, 'pointerType', { value: 'mouse' });
    overlay.dispatchEvent(e);
  };
  return { ed, fire };
}

describe('An atom dragged onto another at a fixed page edge', () => {
  const chainAndO = () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const { chain, o } = doc.edit('d', () => {
      const ids = Array.from({ length: 8 }, (_, i) => doc.addAtom(100 + i * L * 0.87, 200 + (i % 2) * L * 0.5).id);
      ids.slice(1).forEach((id, i) => doc.addBond(ids[i], id));
      return { chain: ids, o: doc.addAtom(240, 200, 8).id };
    });
    return { doc, chain, o };
  };
  for (const [name, right, joins] of [['held back by the edge, joins nothing', 270, false], ['with room for it, joins', 600, true]] as const) {
    it(name, () => {
      const { doc, chain, o } = chainAndO();
      const { ed, fire } = editorOn(doc);
      ed.walls = () => ({ x1: 0, y1: 0, x2: right, y2: 400 });
      ed.sel.atoms = new Set(chain); ed.sel.bonds = new Set(doc.bonds.keys());
      ed.setTool?.('select' as never);
      const from = doc.atoms.get(chain[0])!, to = doc.atoms.get(o)!;
      fire('pointerdown', { x: from.x, y: from.y });
      fire('pointermove', { x: from.x + 40, y: from.y }); fire('pointermove', { x: to.x, y: to.y });
      fire('pointerup', { x: to.x, y: to.y });
      expect(doc.atoms.size).toBe(joins ? 8 : 9);
      for (const b of doc.bonds.values()) { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1.1 * doc.style.bondLength); }
      expect(Math.max(...chain.filter((id) => doc.atoms.has(id)).map((id) => doc.atoms.get(id)!.x))).toBeGreaterThan(200);
    });
  }
});

describe('Cut while the clipboard is still taking the copy', () => {
  const sel = (atoms: number[]) => ({ atoms: new Set(atoms), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  const drawing = () => {
    const doc = new Doc();
    const [a, c] = doc.edit('d', () => [doc.addAtom(100, 100, 8).id, doc.addCaption({ x: 100, y: 130, justify: 'center', runs: [{ text: 'water' }] }).id]);
    return { doc, a, c };
  };
  it('leaves a structure that a text was linked to meanwhile, which would go uncopied', async () => {
    const { doc, a, c } = drawing();
    const got = await copyForCut(doc, sel([a]), async () => { doc.edit('Link', () => doc.updateCaption(c, { attach: { atoms: [a], side: 'below' } as never })); return { message: '', onClipboard: true }; });
    expect(got.kept).toBe('changed');
  });
  it('leaves the structure when the last other atom its text is linked to goes meanwhile', async () => {
    const doc = new Doc();
    const { a, b, c } = doc.edit('d', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(114, 100).id, c = doc.addAtom(128, 100).id;
      doc.addBond(a, b); doc.addBond(b, c);
      doc.addCaption({ x: 114, y: 120, runs: [{ text: '1' }], attach: { atoms: [a, b, c], side: 'below' } } as never);
      return { a, b, c };
    });
    const got = await copyForCut(doc, sel([a, b]), async () => { doc.edit('Delete', () => doc.removeAtom(c)); return { message: '', onClipboard: true }; });
    expect(got.kept).toBe('changed');
  });
  it('still cuts when a text was only typed in', async () => {
    const { doc, a, c } = drawing();
    const got = await copyForCut(doc, sel([a]), async () => { doc.edit('Type', () => doc.updateCaption(c, { runs: [{ text: 'solvent' }] })); return { message: '', onClipboard: true }; });
    expect(got.kept).toBeNull();
  });
});

describe('An area chart whose axis ends inside its values', () => {
  /** The filled areas' points. */
  const areas = (y: object, series: number[][], stacked = false) => {
    const paths: Vec[][] = [], filled: Vec[][] = [];
    const add = (x: number, yy: number) => { paths.at(-1)?.push({ x, y: yy }); };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 }) : k === 'beginPath' ? () => { paths.push([]); } : k === 'moveTo' || k === 'lineTo' ? add
        : k === 'fill' ? () => { filled.push(paths.at(-1)!); } : k in o ? o[k as string] : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const c = { id: 1, kind: 'area', stacked, at: { r: 0, c: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y, legend: 'none', series: series.map((_, i) => ({ y: `=S!$${'AB'[i]}$1:$${'AB'[i]}$3` })) } as unknown as Chart;
    drawChart(ctx, c, series.map((ys, i): SeriesData => ({ name: `S${i}`, xs: ys.map((_, j) => j + 1), cats: ys.map((_, j) => `C${j}`), ys, color: '#000000', index: i })), 400, 300);
    return filled;
  };
  /** How high the area's upper edge is at `x`. */
  const top = (area: Vec[], x: number) => { for (let i = 1; i < area.length; i++) { const p = area[i - 1], q = area[i]; if (p.x <= x && x <= q.x && q.x > p.x) return p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x); } return NaN; };
  it('is cut off at the edge, its slopes kept (no source needed: made-up numbers)', () => {
    const [cut] = areas({ min: 0, max: 50 }, [[0, 100, 0]]);
    // (its first and last points are at 0, the one between them, at 100, at the plot's top)
    const x0 = Math.min(...cut.map((p) => p.x)), x2 = Math.max(...cut.map((p) => p.x)), x1 = (x0 + x2) / 2, bottom = cut[0].y, edge = Math.min(...cut.map((p) => p.y));
    // 50, the axis' end, is reached half way up to 100 and left half way down
    for (const x of [(x0 + x1) / 2, x1, (x1 + x2) / 2]) expect(top(cut, x)).toBeCloseTo(edge, 6);
    // (25 a quarter of the way)
    for (const x of [x0 + (x1 - x0) / 4, x2 - (x2 - x1) / 4]) expect(top(cut, x)).toBeCloseTo((bottom + edge) / 2, 6);
  });
  it('is cut off at both edges of one steep piece, up and down', () => {
    const [a] = areas({ min: 40, max: 60 }, [[0, 100, 0]]);
    const xs = a.slice(0, 7).map((p) => p.x), ys = a.slice(0, 7).map((p) => p.y);
    expect(xs).toEqual([...xs].sort((p, q) => p - q));
    const at = (f: number) => xs[0] + (xs[3] - xs[0]) * f;
    expect(xs[1]).toBeCloseTo(at(0.4), 6); expect(xs[2]).toBeCloseTo(at(0.6), 6);
    expect(ys[1]).toBeCloseTo(ys[0], 6); expect(ys[2]).toBeCloseTo(ys[3], 6);
  });
  it('fills as much with very many clipped peaks as they do', () => {
    // (every fifth value a peak over the axis' end at 50, the others 0. One of height h is over 50 for 2(1 − 50/h) of its two steps and
    // rises and falls in the rest, half filled: (2(1 − 50/h) + 50/h)/5 of the plot; geometry, no source needed)
    for (const h of [60, 1000]) {
      const [a] = areas({ min: 0, max: 50 }, [Array.from({ length: 150000 }, (_, i) => (i % 5 ? 0 : h))]), edge = a.slice(0, -2), bottom = Math.max(...edge.map((p) => p.y)), topY = Math.min(...edge.map((p) => p.y));
      let filled = 0;
      for (let i = 1; i < edge.length; i++) filled += ((bottom - edge[i].y + bottom - edge[i - 1].y) / 2) * (edge[i].x - edge[i - 1].x);
      expect(Math.abs(filled / ((bottom - topY) * (edge.at(-1)!.x - edge[0].x)) - (2 - 50 / h) / 5), `${h}`).toBeLessThan(0.03);
    }
  });
  it('is cut off at the top for a value too large to have a place', () => {
    const [a] = areas({ min: 0, max: 1 }, [[0, 1e307, 0]]);
    expect(a.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    const xs = a.map((p) => p.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2, topY = Math.min(...a.map((p) => p.y));
    expect(topY).toBeLessThan(a[0].y - 50);
    expect(top(a, mid)).toBeCloseTo(topY, 6);
  });
  it('is drawn point by point inside the axis', () => {
    expect(areas({ min: 0, max: 200 }, [[10, 100, 30]])[0]).toHaveLength(5);
  });
});

describe('A radical whose Electron symbol is hidden', () => {
  it('is given its dot again', () => {
    const doc = new Doc();
    const { a, s } = doc.edit('d', () => ({ a: doc.addAtom(100, 100, 6, { radical: 'doublet' }).id, s: doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 95, y1: 100, x2: 95, y2: 100 }).id }));
    const dots = () => radicalDotSpots(doc, doc.atoms.get(a)!, [], 10).length;
    expect(dots()).toBe(0);
    doc.edit('Hide', () => doc.updateShape(s, { hidden: true }));
    expect(dots()).toBe(1);
  });
});

describe('A hapto bond drawn to each atom of its ligand, as wedges', () => {
  const ferrocenyl = (display: BondDisplay, fromMetal = true) => {
    const doc = new Doc(), L = doc.style.bondLength;
    doc.edit('d', () => {
      const ring = [0, 1, 2, 3, 4].map((i) => doc.addAtom(L * Math.cos((i * 2 * Math.PI) / 5), 0.4 * L * Math.sin((i * 2 * Math.PI) / 5)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 5], i === 0 || i === 2 ? 2 : 1));
      const fe = doc.addAtom(0, 40, 26).id, b = bondHapto(doc, fe, ring)!;
      const ends = doc.bonds.get(b.id)!, other = ends.a1 === fe ? ends.a2 : ends.a1;
      doc.updateBond(b.id, { spokes: true, display, ...(fromMetal ? { a1: fe, a2: other } : { a1: other, a2: fe }) });
    });
    return doc;
  };
  /** How wide each filled shape that reaches the metal is there, in line widths (a line is cut where the ring's near edge crosses it). */
  const atMetal = (doc: Doc): number[] => recordPicture(doc)!.items.flatMap((it) => {
    if (it.kind !== 'path' || !it.fill) return [];
    const shapes: Vec[][] = [];
    for (const g of it.segs) { if (g.k === 'M') shapes.push([]); if (g.k === 'M' || g.k === 'L') shapes.at(-1)!.push({ x: g.x, y: g.y }); }
    return shapes.filter((pts) => pts.some((p) => p.y > 30)).map((pts) => { const [p, q] = [...pts].sort((u, v) => v.y - u.y); return Math.hypot(p.x - q.x, p.y - q.y) / doc.style.lineWidth; });
  });
  it('shows a wedge to each, narrow at the metal', () => {
    const got = atMetal(ferrocenyl('wedge'));
    expect(got).toHaveLength(5);
    for (const w of got) expect(w).toBeCloseTo(1, 6);
  });
  it('is wide at the metal where the bond was drawn from the ligand', () => {
    const got = atMetal(ferrocenyl('wedge', false));
    expect(got).toHaveLength(5);
    for (const w of got) expect(w).toBeGreaterThan(2);
  });
});

describe('Drawing over a Smart Scheme\'s dashed box', () => {
  const scheme = () => {
    const doc = new Doc(), m = plainMeasure(doc);
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    const { frame, box } = doc.edit('make', () => {
      const [a, b] = ['A', 'B'].map((text, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text }], justify: 'center' }).id);
      const r = doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: 35, y: 0 }, head: { x: 85, y: 0 }, step: { reactants: [`c${a}`], products: [`c${b}`], above: [], below: [], manual: true },
      });
      for (const c of [a, b]) sel.captions.add(c);
      sel.arrows.add(r.id);
      const id = makeSmart(doc, m, sel)!;
      return { frame: id, box: slotToHolder(doc, m, id, 1)! };
    });
    doc.beforeCommit = (before) => fillHoldersDrawn(doc, before, m);
    const s = doc.shapes.get(box)!, x = (s.x1 + s.x2) / 2, y = (s.y1 + s.y2) / 2;
    return { doc, frame, box, ethane: () => doc.edit('bond', () => { doc.addBond(doc.addAtom(x - 7, y).id, doc.addAtom(x + 7, y).id); }) };
  };
  it('takes its place, but not that of a hidden or locked one or one of a hidden or locked scheme', () => {
    const left = (patch: object, of: 'box' | 'frame') => { const s = scheme(); s.doc.edit('Set', () => s.doc.updateShape(s[of], patch)); s.ethane(); return s.doc.shapes.has(s.box); };
    expect(left({}, 'box')).toBe(false);
    for (const patch of [{ hidden: true }, { locked: true }]) for (const of of ['box', 'frame'] as const) expect(left(patch, of), `${of} ${JSON.stringify(patch)}`).toBe(true);
  });
});
