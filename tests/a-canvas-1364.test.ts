// @vitest-environment jsdom
//
// Canvas editor, rendering, charts and diagrams: the low findings of batch 1364. Every file here is
// built in the test. The one chemistry value (a base peak is 100 %) is cited where it is used; the
// bond orders 2.5 and 3.5 are ones ChemDraw's CDXML has (CambridgeSoft CDX specification, kCDXBondOrder).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Arrow, type Entity, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { arrowKind, plainMeasure, reactionSteps, rolesOf, schemeItems } from '../src/chem/reaction';
import { arrowBox } from '../src/objects';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { circleRings } from '../src/chem/aromatic';
import { recordPicture, pictureSvg } from '../src/render/picture';
import { imageFor } from '../src/render/images';
import { writeBatchItem } from '../src/io/batch-convert';
import { drawingSvgToShare } from '../src/io/clipboard';
import { analysisHtml } from '../src/ui/analysis-panel';
import { DEFAULT_ANALYSIS, nextCalcId } from '../src/chem/analysis-prefs';
import { StructureChecks } from '../src/chem/warnings';
import { StylePanel } from '../src/ui/style-panel';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { POINTS, units, withFrameContents } from '../src/editor/arrange';
import { frameBox, refitFrames } from '../src/editor/frames';
import { readScheme } from '../src/chem/scheme-arrange';
import { isotopeValue, listedPeaks } from '../src/sheet/isotopes';
import { withCompoundParts } from '../src/editor/compound-parts';

const MADE = 'data:image/png;base64,TUFERQ==';
/** Where lines are drawn on the canvases made while a test runs. */
let drawn: [number, number][] = [];

beforeAll(() => {
  const g = globalThis as { Path2D?: unknown; ResizeObserver?: unknown };
  g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  g.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : (x: number, y: number) => {
      if (k === 'moveTo' || k === 'lineTo') drawn.push([x, y]);
      return { width: 10, data: new Uint8ClampedArray(16) };
    }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
  HTMLCanvasElement.prototype.toDataURL = (() => MADE) as never;
  window.requestAnimationFrame = () => 0;
});

afterEach(() => { document.body.innerHTML = ''; });

/** A drawing each of whose parts is added in a step of its own (or in the step being made). */
class Drawing extends Doc {
  override addAtom(...a: Parameters<Doc['addAtom']>) { return this.edit('Add', () => super.addAtom(...a)); }
  override addBond(...a: Parameters<Doc['addBond']>) { return this.edit('Add', () => super.addBond(...a)); }
  override addCaption(...a: Parameters<Doc['addCaption']>) { return this.edit('Add', () => super.addCaption(...a)); }
  override addArrow(...a: Parameters<Doc['addArrow']>) { return this.edit('Add', () => super.addArrow(...a)); }
  override addShape(...a: Parameters<Doc['addShape']>) { return this.edit('Add', () => super.addShape(...a)); }
}

function editorOn(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  return ed;
}

const ARROW: Omit<Arrow, 'id' | 'tail' | 'head'> = {
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
  noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
};
const text = (t: string) => ({ runs: [{ text: t }], justify: 'center' as const });

describe('more than 5000 atoms selected', () => {
  const big = () => {
    const doc = new Drawing();
    doc.bulk(() => {
      for (let i = 0; i < 5001; i++) doc.addAtom(i % 100, Math.floor(i / 100), 6);
      doc.addAtom(200, 25, 8, { label: 'OTBS' });
    });
    const ed = editorOn(doc);
    for (const id of doc.atoms.keys()) ed.sel.atoms.add(id);
    return { doc, ed };
  };
  it('the box something is placed beside holds the labels as drawn', () => {
    const { ed } = big();
    expect(ed.selBox(true)!.x2).toBeGreaterThan(201);
    // (a drag's box still goes by the atoms' positions, which is quick)
    expect(ed.selBox()!.x2).toBe(200);
  });
  it('Add Frame goes round the labels, not through them', () => {
    const { doc, ed } = big();
    ed.addFrame();
    const f = [...doc.shapes.values()][0];
    expect(f.x2 - f.frame!.padX).toBeGreaterThan(201);
    // (and the next change made to them all, selected again, doesn't cut it back)
    for (const id of doc.atoms.keys()) ed.sel.atoms.add(id);
    ed.sel.shapes.clear();
    ed.nudge(1, 0);
    const g = [...doc.shapes.values()][0];
    expect(g.x2).toBeCloseTo(f.x2 + 1);
  });
  it('moving a large frame with all it holds measures none of its labels, and changing one still fits it', () => {
    const doc = new Drawing();
    doc.bulk(() => { for (let i = 0; i < 1500; i++) doc.addAtom(i % 50, Math.floor(i / 50), 8, { label: 'OTBS' }); });
    let measured = 0;
    const m = { ...POINTS, atomBoxes: (a: { x: number; y: number }) => { measured++; return [{ x1: a.x - 5, y1: a.y - 5, x2: a.x + 9, y2: a.y + 5 }]; } };
    const ids = [...doc.atoms.keys()], pad = 4;
    const frame = { atoms: ids, captions: [], arrows: [], shapes: [], padX: pad, padY: pad, fit: true };
    const s = doc.addShape({ kind: 'rect', ...frameBox(doc, frame, m)!, frame });
    const x2 = s.x2, before = new Map<string, Entity | null>(ids.map((id) => ['a' + id, { ...doc.atoms.get(id)! }]));
    doc.edit('Move', () => { doc.moveAtoms(ids, 3, 0); measured = 0; refitFrames(doc, before, m); });
    expect(measured).toBe(0);
    expect(doc.shapes.get(s.id)!.x2).toBeCloseTo(x2 + 3);
    const last = new Map<string, Entity | null>([['a' + ids[49], { ...doc.atoms.get(ids[49])! }]]);
    doc.edit('Move One', () => { doc.moveAtoms([ids[49]], 20, 0); refitFrames(doc, last, m); });
    expect(doc.shapes.get(s.id)!.x2).toBeCloseTo(x2 + 23);
  });
});

describe('what names things that were deleted', () => {
  it('a small reagent arrow lets go of a deleted step arrow, and Undo gives it back', () => {
    const doc = new Drawing();
    const main = doc.addArrow({ ...ARROW, tail: { x: 0, y: 0 }, head: { x: 80, y: 0 } }).id;
    const small = doc.addArrow({ ...ARROW, tail: { x: 20, y: -30 }, head: { x: 40, y: 0 }, sweep: 0.6, reagentFor: main }).id;
    doc.edit('Delete', () => doc.removeArrow(main));
    expect(doc.arrows.get(small)!.reagentFor).toBeUndefined();
    // (still a plain arrow, not one that pushes electrons)
    expect(arrowKind(doc.arrows.get(small)!)).toBe('plain');
    doc.undo();
    expect(doc.arrows.get(small)!.reagentFor).toBe(main);
  });

  it('a frame and a step made in one change let go of what the same change made and took away', () => {
    const doc = new Drawing();
    const ids = doc.edit('Make', () => {
      const keep = doc.addAtom(10, 10, 6).id, atom = doc.addAtom(50, 10, 6).id, words = doc.addCaption({ x: 20, y: 20, ...text('cat.') }).id;
      const arrow = doc.addArrow({ ...ARROW, tail: { x: 30, y: 10 }, head: { x: 90, y: 10 }, step: { reactants: ['a' + keep], products: ['a' + atom], above: ['c' + words], below: [] } }).id;
      const frame = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 120, y2: 60, frame: { atoms: [keep, atom], captions: [words], arrows: [arrow], shapes: [], padX: 4, padY: 4, fit: false } }).id;
      doc.removeAtom(atom);
      doc.removeCaption(words);
      return { keep, arrow, frame };
    });
    expect(doc.shapes.get(ids.frame)!.frame).toMatchObject({ atoms: [ids.keep], captions: [] });
    expect(doc.arrows.get(ids.arrow)!.step).toMatchObject({ reactants: ['a' + ids.keep], products: [], above: [] });
  });

  it('a curved arrow whose product was deleted takes the one drawn in its place', () => {
    const doc = new Drawing();
    const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(120, 0, 6).id;
    doc.addArrow({ ...ARROW, tail: { x: 25, y: 0 }, head: { x: 95, y: 0 }, sweep: 0.7, step: { reactants: ['a' + a], products: ['a' + b], above: [], below: [] } });
    doc.edit('Delete', () => doc.removeAtom(b));
    const c = doc.edit('Draw', () => doc.addAtom(118, 0, 7).id);
    const [step] = reactionSteps(doc, schemeItems(doc, plainMeasure(doc)));
    expect(step.roles).toMatchObject({ reactants: ['a' + a], products: ['a' + c] });
  });

  // (the product where the arrow's curve leads, drawn on the arrow's own circle, however far round it goes)
  it.each([0.7, 1.6, 2.5, Math.PI, -0.7, -1.6, -2.5, -Math.PI])('a curved arrow of sweep %f too, with the product drawn where the deleted one was', (sweep) => {
    const doc = new Drawing(), R = 90, gap = 0.25 * Math.sign(sweep);
    const on = (t: number) => ({ x: R * Math.cos(t), y: R * Math.sin(t) });
    const p = on(-gap), q = on(sweep + gap);
    const a = doc.addAtom(p.x, p.y, 6).id, b = doc.addAtom(q.x, q.y, 6).id;
    doc.addArrow({ ...ARROW, tail: on(0), head: on(sweep), sweep, step: { reactants: ['a' + a], products: ['a' + b], above: [], below: [] } });
    doc.edit('Delete', () => doc.removeAtom(b));
    const c = doc.edit('Draw', () => doc.addAtom(q.x, q.y, 7).id);
    expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc)))[0].roles).toMatchObject({ reactants: ['a' + a], products: ['a' + c] });
  });

  it('a curved arrow whose product was deleted does not take the next step\'s product instead', () => {
    const doc = new Drawing();
    const [a, b, c] = [0, 40, 80].map((x) => doc.addAtom(x, 0, 6).id);
    const step = (from: number, to: number) => ({ reactants: ['a' + from], products: ['a' + to], above: [], below: [] });
    const one = doc.addArrow({ ...ARROW, tail: { x: 10, y: 0 }, head: { x: 45, y: 0 }, sweep: 0.5, step: step(a, b) }).id;
    doc.addArrow({ ...ARROW, tail: { x: 50, y: 0 }, head: { x: 70, y: 0 }, sweep: 0.5, step: step(b, c) });
    doc.edit('Delete', () => doc.removeAtom(b));
    const roles = () => reactionSteps(doc, schemeItems(doc, plainMeasure(doc))).find((s) => s.arrow.id === one)!.roles;
    expect(roles().products).toEqual([]);
    // (nor does it count it as its own when the next step is read: the two steps read by one list of things)
    const items = schemeItems(doc, plainMeasure(doc)), arrow = doc.arrows.get(one)!;
    expect(rolesOf(arrow, items, doc.style.bondLength, undefined, doc).products).toEqual([]);
  });

  it('a curved arrow whose product was drawn again is a step for Arrange Scheme too', () => {
    const doc = new Drawing(), R = 90, sweep = 2.5;
    const on = (t: number) => ({ x: R * Math.cos(t), y: R * Math.sin(t) });
    const p = on(-0.25), q = on(sweep + 0.25);
    const a = doc.addAtom(p.x, p.y, 6).id, b = doc.addAtom(q.x, q.y, 6).id;
    const arrow = doc.addArrow({ ...ARROW, tail: on(0), head: on(sweep), sweep, step: { reactants: ['a' + a], products: ['a' + b], above: [], below: [] } }).id;
    doc.edit('Delete', () => doc.removeAtom(b));
    const c = doc.edit('Draw', () => doc.addAtom(q.x, q.y, 7).id);
    const all = { atoms: new Set(doc.atoms.keys()), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set([arrow]), shapes: new Set<number>() };
    const { nodes, links } = readScheme(doc, plainMeasure(doc), all);
    expect(links.map((l) => [nodes[l.from], nodes[l.to]].map((n) => n.items.flatMap((it) => [...it.atoms])))).toEqual([[[a], [c]]]);
  });

  describe('a frame emptied by deleting what it held', () => {
    const emptied = () => {
      const doc = new Drawing();
      const atom = doc.addAtom(50, 50, 6).id;
      const id = doc.addShape({ kind: 'rect', x1: 20, y1: 20, x2: 100, y2: 100, color: '#000000', frame: { atoms: [atom], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } }).id;
      doc.edit('Delete', () => doc.removeAtom(atom));
      doc.edit('Draw', () => doc.addAtom(60, 60, 7));
      return { doc, id };
    };
    const frameOf = (d: Doc): Shape => [...d.shapes.values()].find((s) => s.frame)!;
    it('is still empty when the file is opened again', () => {
      const once = readCdxml(writeCdxml(emptied().doc)).doc, twice = readCdxml(writeCdxml(once)).doc;
      expect(frameOf(once).frame!.atoms).toEqual([]);
      expect(frameOf(twice).frame!.atoms).toEqual([]);
    });
    it('has Fit Now in the Style panel, which fills it, and which leaves an empty box marked empty', () => {
      const { doc, id } = emptied();
      const ed = editorOn(doc);
      const press = () => {
        const sec = document.createElement('section'), body = document.createElement('div');
        sec.appendChild(body);
        const panel = new StylePanel(sec, body, doc, () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) }), () => {});
        panel.frames = { add: () => {}, fit: (x) => ed.fitFrame(x) };
        panel.refresh();
        const b = [...body.querySelectorAll('button')].find((x) => x.textContent === 'Fit Now');
        b?.click();
        return !!b;
      };
      expect(press()).toBe(true);
      expect(doc.shapes.get(id)!.frame).toMatchObject({ fit: true });
      expect(doc.shapes.get(id)!.frame!.atoms).toHaveLength(1);
      // (it follows what it holds again, so there is nothing to press)
      expect(press()).toBe(false);
      doc.edit('Clear', () => { for (const a of [...doc.atoms.keys()]) doc.removeAtom(a); });
      expect(press()).toBe(true);
      expect(doc.shapes.get(id)!.frame!.empty).toBe(true);
    });
    it('takes what lies in it with Fit Now, and keeps it from then on', () => {
      const { doc, id } = emptied();
      editorOn(doc).fitFrame(id);
      expect(doc.shapes.get(id)!.frame!.atoms).toHaveLength(1);
      expect(frameOf(readCdxml(writeCdxml(doc)).doc).frame!.atoms).toHaveLength(1);
    });
  });
});

describe('a bond order kept from a ChemDraw file (2.5, 3.5)', () => {
  it('goes when the bond is given the order it is drawn as', () => {
    const doc = new Drawing();
    const t = doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(30, 0, 6).id, 3, 'solid', { fileOrder: '3.5' }).id;
    doc.edit('Sketch Bonds', () => doc.updateBond(t, { order: 3, display: 'solid' }));
    expect(doc.bonds.get(t)!.fileOrder).toBeUndefined();
    // (a change that gives no order keeps it)
    doc.undo();
    doc.edit('Color', () => doc.updateBond(t, { color: '#ff0000' }));
    expect(doc.bonds.get(t)!.fileOrder).toBe('3.5');
  });
  it('shows in the Style panel, where Double can be picked for a 2.5 bond', () => {
    const doc = new Drawing();
    const id = doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(30, 0, 6).id, 2, 'solid', { fileOrder: '2.5' }).id;
    const sec = document.createElement('section'), body = document.createElement('div');
    sec.appendChild(body);
    new StylePanel(sec, body, doc, () => ({ atoms: new Set(), bonds: new Set([id]), captions: new Set(), arrows: new Set(), shapes: new Set() }), () => {}).refresh();
    const order = [...body.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent === 'Quadruple'))!;
    expect(order.selectedOptions[0].textContent).toBe('2.5 (from file)');
    order.value = '2';
    order.dispatchEvent(new Event('change', { bubbles: true }));
    expect(doc.bonds.get(id)).toMatchObject({ order: 2 });
    expect(doc.bonds.get(id)!.fileOrder).toBeUndefined();
    doc.undo();
    expect(doc.bonds.get(id)!.fileOrder).toBe('2.5');
  });
  it('circling a ring still makes every bond of it aromatic', () => {
    const doc = new Drawing();
    const at = Array.from({ length: 6 }, (_, k) => doc.addAtom(100 + 30 * Math.cos((k * Math.PI) / 3), 100 + 30 * Math.sin((k * Math.PI) / 3), 6).id);
    at.forEach((a, k) => doc.addBond(a, at[(k + 1) % 6], k % 2 ? 1 : 2, 'solid', k === 0 ? { fileOrder: '2.5' } : {}));
    doc.edit('Circle Rings', () => circleRings(doc, []));
    expect([...doc.bonds.values()].map((b) => [b.order, b.fileOrder])).toEqual(at.map(() => [1.5, undefined]));
  });
});

describe('design shapes filled with a picture', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let n = 0;
  /** A right triangle filled with a picture nothing has asked for yet. */
  const triangle = (look: Partial<Shape> = {}) => {
    const d = new Drawing();
    d.addShape({ kind: 'geo', geo: 'rtTriangle', x1: 0, y1: 0, x2: 80, y2: 80, filled: true, picFill: { src: `${PNG}#${n++}`, px: { w: 100, h: 100 } }, ...look });
    return d;
  };
  const real = globalThis.Image;
  beforeAll(() => {
    globalThis.Image = class {
      onload: (() => void) | null = null;
      naturalWidth = 100; naturalHeight = 100; width = 100; height = 100;
      decode() { return Promise.resolve(); }
      set src(_: string) { setTimeout(() => this.onload?.(), 5); }
    } as unknown as typeof Image;
    return () => { globalThis.Image = real; };
  });

  it('are cut to their outline as flipped', async () => {
    /** Which corners of the box the outline of the cut picture touches, as right,bottom. */
    const corners = async (look: Partial<Shape>) => {
      const d = triangle(look);
      imageFor([...d.shapes.values()][0].picFill!.src);
      await new Promise((r) => setTimeout(r, 30));
      drawn = [];
      recordPicture(d, 2);
      const seen = new Set(drawn.filter(([x, y]) => [0, 100].includes(x) && [0, 100].includes(y)).map(([x, y]) => `${x / 100},${y / 100}`));
      return [...seen].sort();
    };
    // (PowerPoint's rtTriangle has its right angle at the lower left: ECMA-376 Part 1, presetShapeDefinitions)
    expect(await corners({})).toEqual(['0,0', '0,1', '1,1']);
    expect(await corners({ flipH: true })).toEqual(['0,1', '1,0', '1,1']);
    expect(await corners({ flipV: true })).toEqual(['0,0', '0,1', '1,0']);
  });

});

it('a highlight with effects is not drawn round a structure hidden in PowerPoint, nor joined to one that shows', () => {
  const d = new Drawing();
  const look = { highlight: '#ffeb3b', hl: { glow: true } } as const, hidden = { ole: { id: 1, hidden: true } } as never;
  d.addAtom(10, 10, 6, look);
  const before = pictureSvg(recordPicture(d, 2)!);
  d.addAtom(300, 300, 6, { ...look, ...(hidden as object) });
  expect(before.toLowerCase()).toContain('ffeb3b');
  expect(pictureSvg(recordPicture(d, 2)!)).toBe(before);
});

it('the isotope pattern of a very large formula shows its tallest peak', () => {
  // (the base peak is the tallest one, given as 100 %: IUPAC Gold Book, "base peak", doi:10.1351/goldbook.B00602)
  const html = analysisHtml({
    smiles: '', formula: 'C2000H4002', exact: 0, mw: 0, charge: 0,
    props: { counts: { C: 2000, H: 4002 }, weights: { C: 12.011, H: 1.008 }, countsOnly: true } as never,
  } as never, 0, '[M+H]+', { prefs: DEFAULT_ANALYSIS });
  expect(html).toContain('<td>100.0%</td>');
  expect(html.match(/%<\/td>/g)!.length).toBeLessThanOrEqual(12);
  // (and the Spreadsheet's Isotope Pattern lists the same peaks)
  // (also where M itself is too small to be kept at all: Br50, C2800H5602 and a formula as large as a protein's)
  for (const formula of ['C2000H4002', 'Br50', 'C2800H5602', 'C6400H9900N1700O2000S40']) {
    const ion = { formula } as never, listed = listedPeaks(ion, '[M]+') as number[];
    expect(Math.max(...listed.map((k) => isotopeValue('ISOABUND', ion, '[M]+', k) as number)), formula).toBeCloseTo(100, 6);
    expect(listed.length).toBeLessThanOrEqual(12);
  }
});

it('a new lab calculation never gets the id of a deleted one, which labels in drawings may still name', () => {
  // (asked for with the settings it was once worked out from; the one made first has been deleted from them)
  const next = nextCalcId as (p: typeof DEFAULT_ANALYSIS) => string;
  const first = next(DEFAULT_ANALYSIS), second = next(DEFAULT_ANALYSIS);
  expect(second).not.toBe(first);
  // (as a label's file keeps it: editor/attached.ts)
  expect(`calc:${second}`).toMatch(/^calc:[\w-]{1,20}$/);
});

describe('overlap warnings and what is hidden', () => {
  const flagged = (c: StructureChecks, d: Doc, id: number) => { c.update(); return !!c.forAtom(d.atoms.get(id)!)?.length; };
  const ethane = (d: Doc) => { const a = d.addAtom(50, 50, 6, { showCarbon: true }).id; d.addBond(a, d.addAtom(80, 50, 6).id, 1); return a; };
  it('a structure hidden in PowerPoint is not one an atom is on top of, until it is shown', () => {
    const d = new Drawing(), a = ethane(d), h = d.addAtom(50, 50, 8, { ole: { id: 1, hidden: true } } as never).id;
    const c = new StructureChecks(d);
    expect(flagged(c, d, a)).toBe(false);
    d.edit('Show', () => d.updateAtom(h, { ole: { id: 1 } } as never));
    expect(flagged(c, d, a)).toBe(true);
    d.edit('Hide', () => d.updateAtom(h, { ole: { id: 1, hidden: true } } as never));
    expect(flagged(c, d, a)).toBe(false);
  });
  it('nor is a hidden figure\'s, whose Hide changes no atom', () => {
    const d = new Drawing(), a = ethane(d);
    // (a bond of the figure runs through the atom)
    const p = d.addAtom(50, 35, 8).id;
    d.addBond(p, d.addAtom(50, 65, 8).id, 1);
    const fig = d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 100, newman: {} as never, frame: { atoms: [p], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } }).id;
    const c = new StructureChecks(d);
    expect(flagged(c, d, a)).toBe(true);
    d.edit('Hide', () => d.updateShape(fig, { hidden: true }));
    expect(flagged(c, d, a)).toBe(false);
    d.edit('Show', () => d.updateShape(fig, { hidden: undefined }));
    expect(flagged(c, d, a)).toBe(true);
  });
});

it('a diagram from a file that says it doesn\'t follow its contents still takes them along', () => {
  const d = new Drawing();
  let id = 0;
  d.edit('Diagram', () => { id = putDiagram(d, POINTS, newDiagram('blocks', 'Step A\nStep B'), { x: 20, y: 20 }); });
  d.edit('As the file has it', () => d.updateShape(id, { frame: { ...d.shapes.get(id)!.frame!, fit: false } }));
  const boxes = d.shapes.get(id)!.frame!.shapes;
  expect(boxes.length).toBeGreaterThan(1);
  const item = d.shapes.get(boxes[0])!, atom = d.addAtom((item.x1 + item.x2) / 2, (item.y1 + item.y2) / 2, 8).id;
  const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([id]) };
  expect([...withFrameContents(d, sel).shapes]).toEqual(expect.arrayContaining(boxes));
  expect(withFrameContents(d, sel).atoms.has(atom)).toBe(true);
  expect(units(d, sel, POINTS)).toHaveLength(1);
  expect(units(d, sel, POINTS)[0].shapes).toEqual(expect.arrayContaining(boxes));
  // (as Cut and Copy take it)
  expect([...withCompoundParts(d, sel).shapes].sort()).toEqual([...withFrameContents(d, sel).shapes].sort());
  // dragged or nudged too
  const left = () => Math.min(...d.shapes.get(id)!.frame!.shapes.map((x) => d.shapes.get(x)!.x1));
  const ed = editorOn(d), x = left(), ax = d.atoms.get(atom)!.x;
  ed.sel.shapes.add(id);
  ed.nudge(10, 0);
  expect(left()).toBeCloseTo(x + 10);
  // (put back in the middle of its box as drawn, so not by just 10)
  expect(d.atoms.get(atom)!.x).toBeGreaterThan(ax + 5);
});

it('turning a diagram that doesn\'t follow its contents keeps its frame round them', () => {
  const d = new Drawing();
  let id = 0;
  d.edit('Diagram', () => { id = putDiagram(d, POINTS, newDiagram('blocks', 'Step A\nStep B\nStep C'), { x: 20, y: 20 }); });
  d.edit('As the file has it', () => d.updateShape(id, { frame: { ...d.shapes.get(id)!.frame!, fit: false } }));
  const ed = editorOn(d);
  ed.sel.shapes.add(id);
  ed.rotateBy(90);
  const f = d.shapes.get(id)!, held = f.frame!.shapes.map((x) => d.shapes.get(x)!);
  expect(f.frame!.fit).toBe(false);
  expect(f.y1).toBeLessThanOrEqual(Math.min(...held.flatMap((x) => [x.y1, x.y2])));
  expect(f.y2).toBeGreaterThanOrEqual(Math.max(...held.flatMap((x) => [x.y1, x.y2])));
});
