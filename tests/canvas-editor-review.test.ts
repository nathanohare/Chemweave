// @vitest-environment jsdom
//
// Canvas editor fixes found in a review: aligning and scaling what goes together (a structure and its
// label, a table and its structures, a diagram and its margins), ties kept when structures are cut or
// files reopened, drawing on crowded atoms, and commands that went past Lock Structures.

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Attachment } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { scaleShapeData } from '../src/deck/deck';
import { emptyTable } from '../src/table';
import { tableCells } from '../src/editor/table-figs';
import { shapeBox } from '../src/objects';
import { ENERGY_DEFAULTS, energyPlotGeometry, plotFromBox, putEnergy } from '../src/design/energy';
import { makeSmart, slotToHolder } from '../src/chem/smart-scheme';
import { stackItems } from '../src/editor/stacking';
import { fitPasted } from '../src/io/fit-drawing';
import { plainMeasure } from '../src/chem/reaction';
import { newDSplitPlate, plateFromBox, putPlate } from '../src/design/plates';

/** An editor on a page with no canvas (a context that does nothing, text five points a character). */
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

/** A chain of carbons a bond apart, from (x, y) to the right; its atoms' ids. */
function chain(doc: Doc, n: number, x: number, y: number): number[] {
  const L = doc.style.bondLength, ids: number[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(doc.addAtom(x + i * L, y, 6).id);
    if (i) doc.addBond(ids[i - 1], ids[i], 1);
  }
  return ids;
}

/** Text tied under a structure, put in its place. */
function tie(doc: Doc, ids: number[], text: string, role: Attachment['role'] = 'label'): number {
  return doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'center', attach: { atoms: ids, side: 'below', gap: 4, shift: 0, role } }).id;
}

const sel = (ed: any, s: Partial<Record<'atoms' | 'bonds' | 'captions' | 'arrows' | 'shapes', Iterable<number>>>) => {
  ed.sel = { atoms: new Set(s.atoms ?? []), bonds: new Set(s.bonds ?? []), captions: new Set(s.captions ?? []), arrows: new Set(s.arrows ?? []), shapes: new Set(s.shapes ?? []) };
};

describe('Align and Distribute with tied text', () => {
  /** Three propane chains, each with its label, at uneven heights and spacing. */
  function three(): { doc: Doc; ed: any; mols: number[][]; caps: number[] } {
    const { doc, ed } = editor();
    const mols: number[][] = [], caps: number[] = [];
    doc.edit('Build', () => {
      for (const [x, y] of [[0, 0], [60, 40], [200, 90]]) mols.push(chain(doc, 3, x, y));
      mols.forEach((m, i) => caps.push(tie(doc, m, String(i + 1))));
    });
    sel(ed, { atoms: mols.flat(), captions: caps });
    return { doc, ed, mols, caps };
  }
  /** Where a label sits from its structure's first atom. */
  const from = (doc: Doc, mol: number[], cap: number) => {
    const a = doc.atoms.get(mol[0])!, c = doc.captions.get(cap)!;
    return { x: +(c.x - a.x).toFixed(3), y: +(c.y - a.y).toFixed(3) };
  };

  it('moves a structure and its label as one object', () => {
    const { doc, ed, mols, caps } = three();
    const was = caps.map((c, i) => from(doc, mols[i], c));
    expect(ed.align('top')).toBe(true);
    expect(mols.map((m) => doc.atoms.get(m[0])!.y)).toEqual([0, 0, 0]);
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
    ed.undo();
    sel(ed, { atoms: mols.flat(), captions: caps });
    expect(ed.distribute('h')).toBe(true);
    // (the same width each, so equal gaps are equal steps)
    const x = mols.map((m) => doc.atoms.get(m[0])!.x);
    expect(x[1] - x[0]).toBeCloseTo(x[2] - x[1], 3);
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
  });

  it('counts a structure and its label as one thing, not two to line up', () => {
    const { ed, mols, caps } = three();
    sel(ed, { atoms: mols[0], captions: [caps[0]] });
    expect(ed.align('left')).toBe(false);
  });

  it('keeps descriptors with their structure when arranging in a row', () => {
    const { doc, ed, mols, caps } = three();
    doc.edit('Roles', () => { for (const c of caps) { const k = doc.captions.get(c)!; doc.updateCaption(c, { attach: { ...k.attach!, role: 'caption' } }); } });
    const was = caps.map((c, i) => from(doc, mols[i], c));
    expect(ed.gridCount()).toBe(3);
    ed.arrangeGrid({ kind: 'row', gap: 20 });
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
  });
});

describe('a structure cut in two', () => {
  /** Ethylbenzene drawn from its CH3, with its ID label and descriptors; the ring's and the ethyl's atoms. */
  function ethylbenzene(): { doc: Doc; ed: any; me: number; cut: number; ring: number[]; label: number; desc: number } {
    const { doc, ed } = editor();
    let me = 0, cut = 0, label = 0, desc = 0, ring: number[] = [];
    doc.edit('Build', () => {
      const L = doc.style.bondLength;
      const ethyl = chain(doc, 3, 0, 0);
      me = ethyl[0];
      cut = doc.bondBetween(ethyl[0], ethyl[1])!.id;
      ring = [ethyl[2]];
      const c = { x: 3 * L, y: 0 };
      for (let i = 1; i < 6; i++) ring.push(doc.addAtom(c.x - L * Math.cos(i * Math.PI / 3), c.y + L * Math.sin(i * Math.PI / 3), 6).id);
      ring.forEach((x, i) => doc.addBond(x, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      const all = [...ethyl.slice(0, 2), ...ring];
      label = tie(doc, all, '1');
      desc = tie(doc, all, 'C8H10', 'descriptors');
    });
    return { doc, ed, me, cut, ring, label, desc };
  }

  it('keeps its descriptors with the larger piece, as its ID label', () => {
    const { doc, me, cut, ring, label, desc } = ethylbenzene();
    doc.edit('Cut', () => doc.removeBond(cut));
    doc.edit('Move', () => doc.moveAtoms([me], -20, 0));
    for (const id of [label, desc]) {
      expect(doc.captions.get(id)!.attach!.atoms).toContain(ring[0]);
      expect(doc.captions.get(id)!.attach!.atoms).not.toContain(me);
    }
    doc.edit('Delete', () => doc.removeAtom(me));
    expect(doc.captions.has(desc)).toBe(true);
  });

  it('counts a grouped counterion with the piece it is grouped with', () => {
    const { doc, me, cut, ring, desc } = ethylbenzene();
    // (each piece grouped with a one-atom chloride: the ring's is still the larger)
    doc.edit('Cut', () => {
      doc.removeBond(cut);
      const cl = doc.addAtom(0, 200, 17, { charge: -1, grp: 1 }).id;
      for (const x of doc.fragmentOf(ring[0])) doc.updateAtom(x, { grp: 1, ...(x === ring[0] ? { charge: 1 } : {}) });
      const c = doc.captions.get(desc)!;
      doc.updateCaption(desc, { attach: { ...c.attach!, atoms: [cl, ...c.attach!.atoms].sort((x, y) => x - y) } });
    });
    const at = doc.captions.get(desc)!.attach!.atoms;
    expect(at).toContain(ring[0]);
    expect([...at].some((x) => doc.atoms.get(x)!.z === 17)).toBe(true);
    expect(at).not.toContain(me);
  });
});

describe('a ring dragged from an atom', () => {
  /** Isobutane (PubChem CID 6360) and a cyclohexane ring dragged from its middle carbon. */
  function drag(over: { alt?: boolean; mid?: boolean; to?: { x: number; y: number } } = {}): { doc: Doc; at: number } {
    const { doc, ed } = editor();
    let at = 0;
    doc.edit('Build', () => {
      const L = doc.style.bondLength;
      const c = doc.addAtom(0, 0, 6);
      const ends = [90, 210, 330].map((deg) => doc.addAtom(L * Math.cos(deg * Math.PI / 180), L * Math.sin(deg * Math.PI / 180), 6).id);
      for (const e of ends) doc.addBond(c.id, e, 1, e === ends[0] ? 'wedge' : 'solid');
      at = over.mid === false ? ends[1] : c.id;
    });
    ed.tool = { kind: 'ring', size: 6, aromatic: false };
    const a = doc.atoms.get(at)!;
    const d = { start: { x: a.x, y: a.y }, startScreen: { x: 0, y: 0 }, hit: { kind: 'atom', id: at }, button: 0, moved: true, shift: false, alt: !!over.alt, ctrl: false, mode: 'draw', last: a };
    ed.finishDraw(d, over.to ?? { x: a.x + 5, y: a.y - 40 });
    return { doc, at };
  }
  it('hangs on a new bond where the atom has three bonds already', () => {
    const { doc, at } = drag();
    expect(doc.degree(at)).toBe(4);
    expect(doc.atoms.size).toBe(10);
  });
  it('hangs on a new bond with Alt, and shares an atom with room for it without', () => {
    expect(drag({ mid: false, alt: true })).toSatisfy((r: any) => r.doc.degree(r.at) === 2 && r.doc.atoms.size === 10);
    expect(drag({ mid: false })).toSatisfy((r: any) => r.doc.degree(r.at) === 3 && r.doc.atoms.size === 9);
  });
  it('leaves a bond it is dragged along as it is', () => {
    const { doc, at } = drag({ to: { x: 0, y: 40 } });
    expect(doc.degree(at)).toBe(4);
    expect([...doc.bonds.values()].filter((b) => b.display === 'wedge').length).toBe(1);
  });
});

describe('Scale takes what is kept in a table or diagram with it', () => {
  /** A canvas table with a structure in each of three cells of different rows and columns. */
  function table(): { doc: Doc; ed: any; tid: number; mols: Map<string, number[]>; layoutOf: (t: any) => any; where: () => Record<string, number[]> } {
    const { doc, ed } = editor();
    const layoutOf = (t: any) => ed.r.tableLayout(t);
    const t = emptyTable(5, 3, 10);
    const lay = layoutOf(t);
    let tid = 0;
    doc.edit('Table', () => { tid = doc.addShape({ kind: 'table', x1: 50, y1: 50, x2: 50 + lay.width, y2: 50 + lay.height, table: t }).id; });
    const mols = new Map<string, number[]>();
    for (const k of ['1,0', '3,1', '4,2']) {
      const [r, c] = k.split(',').map(Number);
      doc.edit('Put', () => {
        const at = doc.shapes.get(tid)!, now = layoutOf(at.table);
        mols.set(k, chain(doc, 2, at.x1 + (now.xs[c] + now.xs[c + 1]) / 2 - doc.style.bondLength / 2, at.y1 + (now.ys[r] + now.ys[r + 1]) / 2));
      });
    }
    const where = () => Object.fromEntries([...tableCells(doc, doc.shapes.get(tid)!, layoutOf)].map(([k, f]) => [k, [...f].sort((a, b) => a - b)]));
    return { doc, ed, tid, mols, layoutOf, where };
  }

  for (const f of [2, 0.5]) it(`keeps structures in their own cells of a table scaled to ${f * 100}%`, () => {
    const { doc, ed, tid, mols, layoutOf, where } = table();
    const own = Object.fromEntries(mols);
    expect(where()).toEqual(own);
    const cols = doc.shapes.get(tid)!.table!.cols;
    sel(ed, { atoms: doc.atoms.keys(), bonds: doc.bonds.keys(), shapes: [tid] });
    expect(ed.scaleSelection(f)).toBe(true);
    expect(where()).toEqual(own);
    const s = doc.shapes.get(tid)!, lay = layoutOf(s.table);
    if (f > 1) expect(s.table!.cols).toEqual(cols.map((w) => w * f));
    expect(s.x2 - s.x1).toBeCloseTo(lay.width, 6);
    expect(s.y2 - s.y1).toBeCloseTo(lay.height, 6);
    ed.undo();
    expect(doc.shapes.get(tid)!.table!.cols).toEqual(cols);
    expect(where()).toEqual(own);
  });

  for (const f of [2, 0.5]) it(`keeps the text and arrow of a cell beside its structures at ${f * 100}%`, () => {
    const { doc, ed, tid, mols } = table();
    const a = mols.get('3,1')![0];
    const { cap, arr } = doc.edit('Beside', () => {
      const p = doc.atoms.get(a)!;
      return { cap: doc.addCaption({ x: p.x, y: p.y + 6, runs: [{ text: '9', size: 4 }] }).id, arr: doc.addArrow({ tail: { x: p.x, y: p.y + 3 }, head: { x: p.x + 8, y: p.y + 3 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 3, headWidth: 1 }).id };
    });
    const off = () => { const p = doc.atoms.get(a)!, c = doc.captions.get(cap)!, r = doc.arrows.get(arr)!; return [c.x - p.x, c.y - p.y, r.tail.x - p.x, r.tail.y - p.y, r.head.y - p.y]; };
    const was = off();
    sel(ed, { atoms: doc.atoms.keys(), bonds: doc.bonds.keys(), captions: doc.captions.keys(), arrows: doc.arrows.keys(), shapes: [tid] });
    ed.scaleSelection(f);
    off().forEach((v, i) => expect(v, String(i)).toBeCloseTo(was[i] * f, 1));
  });

  it("keeps an energy diagram's and a plate's sizes with them when pasted at another bond length", () => {
    const src = new Doc();
    const m = plainMeasure(src), L = src.style.bondLength;
    const data = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }] };
    const { en, pl } = src.edit('Put', () => { chain(src, 2, 0, 0); return { en: putEnergy(src, m, data, { x: 80, y: 80 }), pl: putPlate(src, m, newDSplitPlate(L), { x: 500, y: 100 }) }; });
    const w = src.shapes.get(pl)!.plate!.w;
    fitPasted(src, { ...src.style, bondLength: 2 * L }, 2 * L);
    expect(src.shapes.get(en)!.energy!.w).toBeCloseTo(480, 6);
    expect(plotFromBox(shapeBox(src.shapes.get(en)!), src.shapes.get(en)!.energy!, L).w).toBeCloseTo(480, 0);
    expect(src.shapes.get(pl)!.plate!.w).toBeCloseTo(2 * w, 6);
  });

  it('keeps structures in their cells when they are scaled without their table', () => {
    const { doc, ed, mols, where } = table();
    sel(ed, { atoms: doc.atoms.keys(), bonds: doc.bonds.keys() });
    ed.scaleSelection(2);
    expect(where()).toEqual(Object.fromEntries(mols));
  });

  it('scales the plot of a torsion chart and the box and structures of a diagram with their shape', () => {
    const at = { x1: 0, y1: 0, x2: 200, y2: 100 };
    const torsion = { w: 200, h: 100, shifts: { a: 6 } }, diagram = { w: 200, h: 100, figs: { 0: { w: 40, h: 20 } } };
    const got = scaleShapeData({ id: 1, kind: 'geo', ...at, torsion, diagram } as never, 1.5) as any;
    expect(got.torsion).toEqual({ w: 300, h: 150, shifts: { a: 9 } });
    expect(got.diagram).toEqual({ w: 300, h: 150, figs: { 0: { w: 60, h: 30 } } });
  });

  it("finds an energy diagram's levels where they are drawn after scaling", () => {
    const { doc, ed } = editor();
    const L = doc.style.bondLength;
    let id = 0;
    const data = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }] };
    doc.edit('Put', () => { id = putEnergy(doc, ed.measure(), data, { x: 80, y: 80 }); });
    sel(ed, { shapes: [id] });
    ed.scaleSelection(2);
    const s = doc.shapes.get(id)!, p = plotFromBox(shapeBox(s), s.energy!, L);
    expect(p.w).toBeCloseTo(480, 0);
    expect(p.h).toBeCloseTo(320, 0);
    // each level's bar is a flat line, still where the diagram looks for it
    const flat = s.frame!.arrows.map((x) => doc.arrows.get(x)!).map((r) => ({ y: r.tail.y, x: (r.tail.x + r.head.x) / 2, flat: Math.abs(r.tail.y - r.head.y) < 1e-6 }))
      .concat(s.frame!.shapes.map((x) => doc.shapes.get(x)!).map((l) => ({ y: l.y1, x: (l.x1 + l.x2) / 2, flat: Math.abs(l.y1 - l.y2) < 1e-6 }))).filter((l) => l.flat);
    for (const pt of energyPlotGeometry({ ...s.energy!, w: p.w, h: p.h }, p.at, L).points) expect(flat.some((l) => Math.hypot(l.x - pt.x, l.y - pt.y) < 0.5), pt.label).toBe(true);
  });

  it("scales a plate's size and margins with it", () => {
    const { doc, ed } = editor();
    const L = doc.style.bondLength;
    let id = 0;
    doc.edit('Put', () => { id = putPlate(doc, ed.measure(), newDSplitPlate(L), { x: 100, y: 100 }); });
    const w = doc.shapes.get(id)!.plate!.w;
    sel(ed, { shapes: [id] });
    const was = { ...shapeBox(doc.shapes.get(id)!) }, at0 = plateFromBox(was, doc.shapes.get(id)!.plate!, L).at;
    const c = ed.selBox(), mid = { x: (c.x1 + c.x2) / 2, y: (c.y1 + c.y2) / 2 };
    ed.scaleSelection(2);
    const s = doc.shapes.get(id)!, p = plateFromBox(shapeBox(s), s.plate!, L);
    expect(s.plate!.w).toBeCloseTo(2 * w, 6);
    expect(p.w).toBeCloseTo(2 * w, 0);
    expect(p.at.x).toBeCloseTo(mid.x + 2 * (at0.x - mid.x), 0);
    expect(p.at.y).toBeCloseTo(mid.y + 2 * (at0.y - mid.y), 0);
  });

  it("scales a plate's size and margins with a slide made larger", async () => {
    const { Deck } = await import('../src/deck/deck');
    const deck = Deck.blank(new Doc());
    deck.attach();
    const doc = deck.docOf(0);
    let id = 0;
    doc.edit('Put', () => { id = putPlate(doc, plainMeasure(doc), newDSplitPlate(doc.style.bondLength), { x: 100, y: 100 }); });
    const p = doc.shapes.get(id)!.plate!;
    deck.setSize({ w: deck.size.w * 2, h: deck.size.h * 2 }, 'fit');
    const q = deck.docOf(0).shapes.get(id)!.plate!;
    expect([q.w, q.h, q.margins!.l, q.margins!.b]).toEqual([p.w, p.h, p.margins!.l, p.margins!.b].map((v) => expect.closeTo(2 * v, 6)));
  });
});

describe('labeling an atom that was something else', () => {
  function atoms(): { doc: Doc; ed: any; point: number; c13: number; d: number } {
    const { doc, ed } = editor();
    let point = 0, c13 = 0, d = 0;
    doc.edit('Build', () => {
      [c13, point] = chain(doc, 2, 0, 0);
      doc.updateAtom(point, { z: 0, attach: 'Unspecified', attachNum: 1 });
      doc.updateAtom(c13, { isotope: 13 });
      d = chain(doc, 2, 0, 60)[1];
      doc.updateAtom(d, { z: 1, isotope: 2 });
    });
    return { doc, ed, point, c13, d };
  }

  it('makes an attachment point the atom or group it is labeled', () => {
    for (const [text, z, label] of [['N', 7, null], ['OMe', 8, 'OMe'], ['C', 6, null]] as const) {
      const { doc, ed, point } = atoms();
      ed.labelKey(point, text);
      const a = doc.atoms.get(point)!;
      expect([a.z, a.label, a.attach, a.attachNum], text).toEqual([z, label, undefined, undefined]);
      ed.undo();
      expect(doc.atoms.get(point)!.attach).toBe('Unspecified');
    }
  });

  it("drops the old element's mass number, and keeps it while the element stays", () => {
    const { doc, ed, c13, d } = atoms();
    ed.labelKey(c13, 'CH3');
    expect(doc.atoms.get(c13)!.isotope).toBe(13);
    ed.labelKey(c13, 'NH2');
    expect([doc.atoms.get(c13)!.z, doc.atoms.get(c13)!.isotope]).toEqual([7, 0]);
    doc.edit('Element', () => ed.applyLabel(d, 'O', true));
    expect([doc.atoms.get(d)!.z, doc.atoms.get(d)!.isotope]).toEqual([8, 0]);
  });
});

describe('text opened and closed with nothing typed', () => {
  // (as the PowerPoint reader makes runs: the text first, and one style split over two runs)
  const runs = () => [{ text: 'Ben', bold: true }, { text: 'zene', bold: true }, { text: ' ring' }] as any[];
  it('makes no Undo step in a shape', () => {
    const { doc, ed } = editor();
    let id = 0;
    doc.edit('Build', () => { id = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 200, y2: 80, textAlign: 'center', text: { runs: runs() } } as never).id; });
    const top = doc.topStep;
    ed.editGeoText(id);
    ed.closeCaption();
    expect(doc.topStep).toBe(top);
    expect(doc.shapes.get(id)!.text!.runs).toEqual(runs());
  });
  it('makes no Undo step in a table cell or a text box', () => {
    const { doc, ed } = editor();
    const t = emptyTable(2, 2, 10);
    t.rows[1][0] = { runs: runs() };
    let id = 0, cap = 0;
    doc.edit('Build', () => {
      const lay = ed.r.tableLayout(t);
      id = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      cap = doc.addCaption({ x: 0, y: 200, runs: runs(), justify: 'left' }).id;
    });
    const top = doc.topStep;
    ed.editTable(id, { r: 1, c: 0 });
    ed.closeCaption();
    expect(doc.topStep).toBe(top);
    ed.typeInto(cap);
    ed.closeCaption();
    expect(doc.topStep).toBe(top);
  });
});

describe('smaller canvas fixes', () => {
  it('keeps what Redo hides out of the selection', () => {
    const { doc, ed } = editor();
    let id = 0;
    doc.edit('Build', () => { id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50 }).id; });
    doc.edit('Hide', () => doc.updateShape(id, { hidden: true }));
    ed.undo();
    expect(ed.sel.shapes.has(id)).toBe(true);
    ed.redo();
    expect(doc.shapes.get(id)!.hidden).toBe(true);
    expect(ed.sel.shapes.size).toBe(0);
  });

  for (const display of ['wavy', 'dash', 'bold'] as const) it(`makes a ${display} double bond plain with the Double Bond tool`, () => {
    const { doc, ed } = editor();
    let id = 0;
    doc.edit('Build', () => { const [a, b] = chain(doc, 2, 0, 0); id = doc.bondBetween(a, b)!.id; doc.updateBond(id, { order: 2, display }); });
    const tool = { kind: 'bond', order: 2, display: 'solid' };
    doc.edit('Click', () => ed.clickBond(id, tool, { x: 5, y: 0 }));
    expect(doc.bonds.get(id)).toMatchObject({ order: 2, display: 'solid', dpos: 'auto' });
    // (a plain one clicked again still turns its second line to the next side)
    doc.edit('Click', () => ed.clickBond(id, tool, { x: 5, y: 0 }));
    expect(doc.bonds.get(id)!.dpos).toBe('center');
  });

  it("forgets the orbital diagram's place when the next right-click is inside a ring", () => {
    const { doc, ed } = editor();
    doc.edit('Build', () => {
      const L = doc.style.bondLength, ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(100 + L * Math.cos(i * Math.PI / 3), 100 + L * Math.sin(i * Math.PI / 3), 6).id);
      ring.forEach((x, i) => doc.addBond(x, ring[(i + 1) % 6], i % 2 ? 1 : 2));
    });
    ed.contextMo = { frame: 99, level: null, column: 'left', e: 0.5 };
    ed.docPoint = () => ({ x: 100, y: 100 });
    ed.contextPick(new MouseEvent('contextmenu'));
    expect(ed.contextRing).toHaveLength(6);
    expect(ed.contextMo).toBeNull();
  });

  it('gives no key hints for a text box handle or a crop handle', () => {
    const { doc, ed } = editor();
    let id = 0;
    doc.edit('Build', () => { id = doc.addShape({ kind: 'picture', src: '', x1: 0, y1: 0, x2: 50, y2: 50 }).id; });
    ed.tool = { kind: 'select' };
    const hints = (handle: object): string[] => {
      ed.drag = { start: { x: 0, y: 0 }, startScreen: { x: 0, y: 0 }, hit: null, button: 0, moved: true, shift: false, alt: false, ctrl: false, mode: 'handle', last: { x: 5, y: 5 }, handle };
      return ed.statusState().dragKeys.map((k: string[]) => k[0]);
    };
    expect(hints({ kind: 'shape', id, which: 'se', at: { x: 0, y: 0 } })).toEqual(['Shift', 'Ctrl']);
    ed.cropping = id;
    expect(hints({ kind: 'shape', id, which: 'se', at: { x: 0, y: 0 } })).toEqual([]);
    ed.cropping = null;
    expect(hints({ kind: 'caption', id: 1, which: 'se', at: { x: 0, y: 0 } })).toEqual([]);
  });
});

describe('Lock Structures', () => {
  /** Ethane to text to propane, a step between each; as a Smart Scheme when asked. */
  function scheme(smart: boolean, mids: 'text' | 'box' = 'text'): { doc: Doc; ed: any; id: number; text: number; box: number; where: () => string; said: () => number } {
    const { doc, ed } = editor();
    const L = doc.style.bondLength;
    let id = 0, text = 0, box = 0;
    const arrow = (x: number) => doc.addArrow({ tail: { x, y: 100 }, head: { x: x + 3 * L, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
    doc.edit('Draw', () => {
      const [a] = chain(doc, 2, 100, 100);
      const r1 = arrow(100 + 2 * L);
      text = doc.addCaption({ x: 100 + 7 * L, y: 100, runs: [{ text: 'alkene' }], justify: 'center' }).id;
      const r2 = arrow(100 + 10 * L);
      const [b] = chain(doc, 3, 100 + 14 * L, 100);
      doc.updateArrow(r1, { step: { reactants: ['a' + a], products: ['c' + text], above: [], below: [] } });
      doc.updateArrow(r2, { step: { reactants: ['c' + text], products: ['a' + b], above: [], below: [] } });
      if (smart) id = makeSmart(doc, ed.fullMeasure(), { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set([text]), arrows: new Set([r1, r2]), shapes: new Set() }, { layout: 'line' })!;
      if (mids === 'box') box = slotToHolder(doc, ed.fullMeasure(), id, 1)!;
    });
    // (off the line a layout gives, so laying it out again moves the structures)
    doc.edit('Nudge', () => doc.moveAtoms([...doc.atoms.keys()].slice(2), 9, 14));
    let n = 0;
    ed.onSmartLocked = () => { n++; };
    ed.structuresLocked = true;
    return { doc, ed, id, text, box, where: () => JSON.stringify([...doc.atoms.values()].map((a) => [a.x, a.y])), said: () => n };
  }

  it('keeps Arrange Scheme from moving structures', () => {
    const { doc, ed, where } = scheme(false);
    const was = where(), top = doc.topStep;
    expect(ed.arrangeScheme({ kind: 'down' })).toBe(false);
    expect(where()).toBe(was);
    expect(ed.arrangeHoldsStructures()).toBe(true);
    expect(doc.topStep).toBe(top);
    ed.structuresLocked = false;
    expect(ed.arrangeScheme({ kind: 'down' })).toBe(true);
    expect(where()).not.toBe(was);
  });

  it('still lets Arrange Scheme lay out a scheme of text alone', () => {
    const { doc, ed } = editor();
    doc.edit('Draw', () => {
      const words = [100, 260].map((x) => doc.addCaption({ x, y: 100, runs: [{ text: 'alkene' }], justify: 'center' }).id);
      doc.addArrow({ tail: { x: 130, y: 100 }, head: { x: 230, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, step: { reactants: ['c' + words[0]], products: ['c' + words[1]], above: [], below: [] } });
    });
    ed.structuresLocked = true;
    expect(ed.arrangeHoldsStructures()).toBe(false);
    expect(ed.arrangeScheme({ kind: 'down' })).toBe(true);
  });

  it('keeps Delete and Cut from taking a species out of a Smart Scheme with structures', () => {
    const { doc, ed, text, where, said } = scheme(true);
    const was = where();
    sel(ed, { captions: [text] });
    ed.deleteSelection();
    expect(doc.captions.has(text)).toBe(true);
    expect(where()).toBe(was);
    expect(said()).toBe(1);
    expect([...ed.sel.captions]).toEqual([text]);
    // (what Cut asks before it copies anything)
    expect(ed.speciesHeld()).toBe(true);
    ed.structuresLocked = false;
    expect(ed.speciesHeld()).toBe(false);
    ed.deleteSelection();
    expect(doc.captions.has(text)).toBe(false);
  });

  it("keeps a paste into a dashed species box from moving the scheme's structures", () => {
    const { doc, ed, box, where, said } = scheme(true, 'box');
    const was = where(), top = doc.topStep;
    const drawing = new Doc();
    drawing.edit('Draw', () => { chain(drawing, 2, 0, 0); });
    expect(ed.fillSpeciesBox(box, drawing)).toBe(false);
    expect(doc.shapes.has(box)).toBe(true);
    expect(where()).toBe(was);
    expect(doc.topStep).toBe(top);
    expect(said()).toBe(1);
    // (what Paste asks before it reads the clipboard's structure)
    expect(ed.boxHeld(box)).toBe(true);
    ed.structuresLocked = false;
    expect(ed.boxHeld(box)).toBe(false);
    expect(ed.fillSpeciesBox(box, drawing)).toBe(true);
    expect(doc.atoms.size).toBe(7);
  });
});

describe('Bring Forward and Send Backward beside a group', () => {
  /** Shapes from back to front, those of a group with its number. */
  function stack(groups: (number | undefined)[]): { doc: Doc; ed: any; ids: number[]; order: () => number[] } {
    const { doc, ed } = editor();
    const ids: number[] = [];
    doc.edit('Draw', () => groups.forEach((grp, i) => { ids.push(doc.addShape({ kind: 'rect', x1: i * 5, y1: 0, x2: i * 5 + 40, y2: 30, z: i + 1, stack: i + 1, ...(grp ? { grp } : {}) } as never).id); }));
    return { doc, ed, ids, order: () => stackItems(doc).map((it) => ids.indexOf(it.ids[0])) };
  }

  it('steps past the whole group in one press, either way', () => {
    const { ed, ids, order } = stack([undefined, 7, 7, 7, undefined]);
    sel(ed, { shapes: [ids[0]] });
    ed.setObjectLayer('forward');
    expect(order()).toEqual([1, 2, 3, 0, 4]);
    ed.setObjectLayer('backward');
    expect(order()).toEqual([0, 1, 2, 3, 4]);
  });

  it('steps a whole group past another, and a member of a group within it', () => {
    const { ed, ids, order } = stack([7, 7, 8, 8]);
    sel(ed, { shapes: [ids[0], ids[1]] });
    ed.setObjectLayer('forward');
    expect(order()).toEqual([2, 3, 0, 1]);
    const inner = stack([7, 7, 7]);
    sel(inner.ed, { shapes: [inner.ids[0]] });
    inner.ed.setObjectLayer('forward');
    expect(inner.order()).toEqual([1, 0, 2]);
  });
});
