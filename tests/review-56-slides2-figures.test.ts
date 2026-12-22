// @vitest-environment jsdom
//
// Figures kept as data (energy diagrams, TLC plates, MO diagrams, torsion charts, layout diagrams) after a
// Slide Size change, Scale, a paste at another bond length or on a zoomed keyframe's slide: the next edit
// draws them at the size they are now.
// And 3-D Rotation with the real 3-D shape as one Undo step.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc, type Shape } from '../src/model';
import { shapeBox } from '../src/objects';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { Deck } from '../src/deck/deck';
import { newPlate, plateFromBox } from '../src/design/plates';
import { newDiagram, type DiagramData } from '../src/design/diagrams';
import { NEWMAN_LOOK } from '../src/design/newman';
import type { TorsionData } from '../src/design/torsion';
import { extrema, fitProfile } from '../src/chem/torsion-profile';
import { plotFromBox, type EnergyData } from '../src/design/energy';
import { keyframeDoc } from '../src/deck/canvas-export';
import { fitPasted } from '../src/io/fit-drawing';
import { AnimationUI } from '../src/ui/animation-ui';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

/** A presentation with one blank slide open in the editor. */
function open() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  const ed = new Editor(d.host, new Renderer(scene, overlay), host);
  return { d, ed, doc: d.host };
}

/** A made-up threefold curve, E = 1.45 (1 + cos 3φ) every 10°. (no source needed: a curve to draw, no chemistry value checked) */
function chart(): TorsionData {
  const points = Array.from({ length: 37 }, (_, i) => ({ phi: i * 10, energy: 1.45 * (1 + Math.cos(3 * i * 10 * Math.PI / 180)) }));
  const profile = fitProfile(points);
  const h = (from: number) => [0, 120, 240].map((a, i) => ({ atom: from + i, label: 'H', angle: a + (from > 4 ? 60 : 0) }));
  return {
    profile, extrema: extrema(profile), front: h(2) as never, back: h(5) as never, phi0: 60, unit: 'kcal/mol', insets: 'none', names: 'textbook', barriers: true,
    barrierColor: '#1a56db', digits: 1, w: 374, h: 115, look: structuredClone(NEWMAN_LOOK), sawhorse: false, points, shifts: { max120: 20 },
  };
}

const SMALL = { w: 480, h: 270 }, BIG = { w: 1920, h: 1080 };
const mid = (s: Shape) => { const b = shapeBox(s); return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2, w: b.x2 - b.x1, h: b.y2 - b.y1 }; };

describe.each([['smaller', SMALL, 0.5], ['larger', BIG, 2]] as const)('after a change to a %s slide', (_name, size, k) => {
  it.each(['tlc', 'gel', 'mo'] as const)('a %s is edited at the size and place it now has', (kind) => {
    const { d, ed, doc } = open();
    const was = newPlate(kind, doc.style.bondLength);
    ed.putPlateAt(was, { x: 400, y: 250 });
    const id = ed.selectedPlate()!;
    const at0 = plateFromBox(shapeBox(doc.shapes.get(id)!), doc.shapes.get(id)!.plate!, doc.style.bondLength).at;
    const steps = d.historyLength;
    d.setSize({ ...size }, 'fit');
    expect(d.historyLength).toBe(steps + 1);
    ed.putPlateAt({ ...doc.shapes.get(id)!.plate!, labels: false }, { x: 0, y: 0 }, id);
    const s = doc.shapes.get(id)!;
    expect(s.plate!.w).toBeCloseTo(was.w * k, 1);
    expect(s.plate!.h).toBeCloseTo(was.h * k, 1);
    const at = plateFromBox(shapeBox(s), s.plate!, doc.style.bondLength).at;
    expect(at.x).toBeCloseTo(at0.x * k, 0);
    expect(at.y).toBeCloseTo(at0.y * k, 0);
    d.undo();
    d.undo();
    expect(doc.shapes.get(id)!.plate!.w).toBeCloseTo(was.w, 6);
  });

  it('a torsion chart is, with its moved barrier', () => {
    const { d, ed, doc } = open();
    const id = ed.putTorsionChart(chart(), { at: { x: 450, y: 250 } })!;
    d.setSize({ ...size }, 'fit');
    const now = mid(doc.shapes.get(id)!);
    ed.putTorsionChart({ ...doc.shapes.get(id)!.torsion!, digits: 2 }, { id });
    const t = doc.shapes.get(id)!.torsion!;
    expect(t.w).toBeCloseTo(374 * k, 6);
    expect(t.h).toBeCloseTo(115 * k, 6);
    expect(t.shifts!.max120).toBeCloseTo(20 * k, 6);
    // (its words keep their size, so the whole is not exactly k times as big)
    expect(mid(doc.shapes.get(id)!).w / now.w).toBeGreaterThan(0.75);
    expect(mid(doc.shapes.get(id)!).w / now.w).toBeLessThan(1.35);
  });

  it('a layout diagram is, with the room it keeps for a structure', () => {
    const { d, ed, doc } = open();
    ed.putDiagramAt(newDiagram('process', 'Start\nMiddle\nEnd'), { x: 450, y: 250 });
    const id = [...doc.shapes.values()].find((s) => s.diagram)!.id;
    const old = doc.shapes.get(id)!.diagram!;
    doc.bulk(() => doc.updateShape(id, { diagram: { ...old, figs: { 1: { w: 40, h: 30 } } } }));
    d.setSize({ ...size }, 'fit');
    const now = mid(doc.shapes.get(id)!);
    const kept: DiagramData = doc.shapes.get(id)!.diagram!;
    expect(kept.figs![1]).toEqual({ w: 40 * k, h: 30 * k });
    const { figs: _, ...rest } = kept;
    ed.putDiagramAt({ ...rest, rounded: !kept.rounded }, { x: 0, y: 0 }, id);
    const after = mid(doc.shapes.get(id)!);
    // (to a point, or a hundredth of its height: its boxes are laid out afresh round words of whole sizes, and grow where those need the room)
    for (const x of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(after[x] - now[x]), x).toBeLessThan(Math.max(1, now.h / 100));
  });
});

describe('a TLC plate', () => {
  it('made bigger with Scale is edited at that size, where it is', () => {
    const { ed, doc } = open();
    const was = newPlate('tlc', doc.style.bondLength);
    ed.putPlateAt(was, { x: 400, y: 250 });
    const id = ed.selectedPlate()!;
    const plateBox = () => { const s = doc.shapes.get(id)!; return [...s.frame!.shapes.map((x) => doc.shapes.get(x)!)].filter((x) => x.kind === 'rect').map(mid)[0]; };
    const scaled = ed.scaleSelection(1.5);
    expect(scaled).toBe(true);
    const drawn = plateBox();
    expect(drawn.w).toBeCloseTo(was.w * 1.5, 1);
    ed.putPlateAt({ ...doc.shapes.get(id)!.plate!, lines: false }, { x: 0, y: 0 }, id);
    const after = plateBox();
    for (const x of ['x', 'y', 'w', 'h'] as const) expect(after[x]).toBeCloseTo(drawn[x], 0);
  });

  it('pasted at another bond length keeps its data the size it is drawn', () => {
    const { ed, doc } = open();
    const src = new Doc();
    src.style = { ...doc.style };
    ed.putPlateAt(newPlate('tlc', doc.style.bondLength), { x: 400, y: 250 });
    doc.bulk(() => { const a = doc.addAtom(0, 0), b = doc.addAtom(doc.style.bondLength, 0); doc.addBond(a.id, b.id); });
    src.restoreContents(doc.contents());
    fitPasted(src, src.style, src.style.bondLength * 2);
    const s = [...src.shapes.values()].find((x) => x.plate)!, was = [...doc.shapes.values()].find((x) => x.plate)!;
    expect(s.plate!.w).toBeCloseTo(was.plate!.w * 2, 6);
    expect(s.plate!.margins!.l).toBeCloseTo(was.plate!.margins!.l * 2, 6);
  });
});

/** Two made-up levels, ethene drawn at the second, with line widths and text sizes of its own. (no source needed: energies to draw, none checked) */
function energy(doc: Doc): EnergyData {
  const t = new Doc();
  t.style = { ...doc.style };
  t.bulk(() => { const a = t.addAtom(0, 0), b = t.addAtom(doc.style.bondLength, 0); t.addBond(a.id, b.id, 2); });
  return {
    paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 5, drawn: t.contents() }] }], quantity: 'ΔG', unit: 'kcal/mol', style: 'levels',
    values: true, digits: 1, axis: true, barrier: false, w: 300, h: 160, look: { levelWidth: 2, joinWidth: 1, axisWidth: 1.5, labelSize: 12 },
  };
}

describe('an energy diagram', () => {
  function drawn() {
    const o = open();
    o.ed.putEnergyDiagram(energy(o.doc), { x: 400, y: 250 });
    return { ...o, id: [...o.doc.shapes.values()].find((s) => s.energy)!.id };
  }
  /** What the diagram in `doc` shows: where its plot is and how big, and where its structure is and how long its bond. */
  const seen = (doc: Doc, id: number) => {
    const [a, b] = [...doc.atoms.values()];
    const s = doc.shapes.get(id)!, p = plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength);
    return { plot: { x: p.at.x, y: p.at.y, w: p.w, h: p.h }, atoms: doc.atoms.size, bond: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  /** The diagram in `doc` edited, and that it is still where it was, as big as it was, its structure drawn once. */
  function editedInPlace(doc: Doc, ed: Editor, id: number): void {
    const was = seen(doc, id);
    ed.putEnergyDiagram({ ...doc.shapes.get(id)!.energy!, paths: doc.shapes.get(id)!.energy!.paths.map((p) => ({ ...p, points: p.points.map((q, i) => (i ? { ...q, g: 5.1 } : q)) })) }, { x: 0, y: 0 }, id);
    const now = seen(doc, id);
    expect(now.atoms).toBe(2);
    expect(now.bond).toBeCloseTo(was.bond, 3);
    // (the words round the plot are laid out afresh, so its frame can differ)
    for (const x of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(now.plot[x] - was.plot[x]), x).toBeLessThan(1);
    expect(Math.abs(now.x - was.x)).toBeLessThan(2);
  }

  it.each([1.5, 0.5])('resized with Scale (%s) is edited at that size', (f) => {
    const { ed, doc, id } = drawn();
    const L = seen(doc, id).bond;
    ed.selectThese({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) });
    expect(ed.scaleSelection(f)).toBe(true);
    const e = doc.shapes.get(id)!.energy!;
    expect([e.w, e.h]).toEqual([300 * f, 160 * f]);
    // (its lines grow as the arrows it drew do; text keeps its size)
    expect(e.look).toEqual({ levelWidth: 2 * f, joinWidth: f, axisWidth: 1.5 * f, labelSize: 12 });
    expect(seen(doc, id).bond).toBeCloseTo(L * f, 6);
    editedInPlace(doc, ed, id);
  });

  it('has its own line widths at the new size after a Slide Size change', () => {
    const { d, doc, id } = drawn();
    d.setSize({ ...SMALL }, 'fit');
    expect(doc.shapes.get(id)!.energy!.look).toEqual({ levelWidth: 1, joinWidth: 0.5, axisWidth: 0.75, labelSize: 12 });
  });

  it('keeps its plot in place when a text at its edge is deleted', () => {
    const { ed, doc, id } = drawn();
    const was = seen(doc, id).plot, box = mid(doc.shapes.get(id)!);
    const caps = doc.shapes.get(id)!.frame!.captions.map((c) => doc.captions.get(c)!);
    const lowest = caps.reduce((a, b) => (b.y > a.y ? b : a)), first = caps.reduce((a, b) => (b.x < a.x ? b : a));
    doc.edit('Delete', () => { for (const c of new Set([lowest.id, first.id])) doc.removeCaption(c); });
    ed.changed();
    expect(mid(doc.shapes.get(id)!).h).toBeLessThan(box.h);
    const now = seen(doc, id).plot;
    for (const x of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(now[x] - was[x]), x).toBeLessThan(0.05);
  });

  it('pasted at another bond length is edited at that size', () => {
    const { ed, doc, id } = drawn();
    const src = new Doc();
    src.style = { ...doc.style };
    src.restoreContents(doc.contents());
    fitPasted(src, src.style, src.style.bondLength * 2);
    const s = src.shapes.get(id)!;
    const e = s.energy!, k = e.w / 300;
    expect(k).toBeCloseTo(2, 6);
    expect(e.h).toBeCloseTo(320, 6);
    // (its text goes with it here)
    expect(e.look).toEqual({ levelWidth: 2 * k, joinWidth: k, axisWidth: 1.5 * k, labelSize: 12 * k });
    doc.bulk(() => doc.restoreContents(src.contents()));
    editedInPlace(doc, ed, id);
  });

  it('pasted into a drawing in another style keeps its structure as it looks, drawn once at the next edit', () => {
    const { ed, doc, id } = drawn();
    const src = new Doc();
    src.style = { ...doc.style, labelSize: doc.style.labelSize * 1.5, lineWidth: doc.style.lineWidth * 2 };
    src.restoreContents(doc.contents());
    fitPasted(src, doc.style);
    doc.bulk(() => doc.restoreContents(src.contents()));
    editedInPlace(doc, ed, id);
    expect([...doc.atoms.values()].map((a) => a.s)).toEqual([1.5, 1.5]);
  });
});

describe('a keyframe zoomed out to twice the slide', () => {
  it('has its figures\' sizes as it draws them', () => {
    const { ed, doc } = open();
    ed.putEnergyDiagram(energy(doc), { x: 400, y: 250 });
    ed.putPlateAt(newPlate('tlc', doc.style.bondLength), { x: 1000, y: 250 });
    ed.putTorsionChart(chart(), { at: { x: 450, y: 700 } });
    ed.putDiagramAt(newDiagram('process', 'Start\nEnd'), { x: 1200, y: 700 });
    const find = (d: Doc) => ({ e: [...d.shapes.values()].find((s) => s.energy)!.energy!, p: [...d.shapes.values()].find((s) => s.plate)!.plate!, t: [...d.shapes.values()].find((s) => s.torsion)!.torsion!, d: [...d.shapes.values()].find((s) => s.diagram)!.diagram! });
    const was = find(doc);
    const half = keyframeDoc(doc, { x1: 0, y1: 0, x2: 1920, y2: 1080 }, { w: 960, h: 540 });
    const now = find(half);
    for (const x of ['e', 'p', 't', 'd'] as const) expect([x, now[x].w, now[x].h]).toEqual([x, was[x].w / 2, was[x].h / 2]);
    const c = now.e.paths[0].points[1].drawn!, live = [...half.atoms.values()];
    expect(Math.hypot(c.atoms[0].x - c.atoms[1].x, c.atoms[0].y - c.atoms[1].y)).toBeCloseTo(Math.hypot(live[0].x - live[1].x, live[0].y - live[1].y), 6);
    expect(c.atoms.map((a) => a.s)).toEqual(live.map((a) => a.s));
    // and one at the slide's own size is as it was
    const same = keyframeDoc(doc, { x1: 100, y1: 0, x2: 1060, y2: 540 }, { w: 960, h: 540 });
    expect([...same.shapes.values()].find((s) => s.energy)!.energy).toEqual(was.e);
  });
});

describe('3-D Rotation with the real 3-D shape', () => {
  const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const noSel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
  /** An animation ribbon on a slide with a structure, main.ts's own Key Views behind it; `shape`: what the 3-D model does to the drawing (null: it can't be made). */
  function setup(shape: ((doc: Doc) => void) | null, views = [[1, 0, 0, 0, 1, 0, 0, 0, 1]]) {
    const parsed = new DOMParser().parseFromString(readFileSync(join(__dirname, '..', 'index.html'), 'utf8'), 'text/html');
    parsed.querySelectorAll('script').forEach((s) => s.remove());
    document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
    const deck = Deck.blank(new Doc());
    deck.attach();
    deck.setLayout('blank');
    deck.addSlide('blank');
    const doc = deck.host;
    let atom = 0;
    doc.edit('Draw', () => { const a = doc.addAtom(100, 100), b = doc.addAtom(130, 100); doc.addBond(a.id, b.id); atom = a.id; });
    const realShape = async (_a: number, on: Doc = doc, still: () => boolean = () => true): Promise<string | null> => {
      await Promise.resolve();
      if (!still()) return 'gone';
      if (!shape) return 'No 3-D shape could be made.';
      on.edit('Real 3-D Shape', () => shape(on));
      return null;
    };
    const at = mainText.indexOf('  keyViews: async (atom, views, dur) => {');
    const src = 'const keyViews = ' + mainText.slice(at + '  keyViews: '.length, mainText.indexOf('\n  },\n});', at) + 4);
    const deps: Record<string, unknown> = {
      doc, Doc, flash: noop, sameDrawing: () => ({ left: () => false }), deckNow: () => deck,
      askKeyViews: async () => ({ views, dur: 1, real: true }), editor: { perspectiveHost: null, realShape },
    };
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const keyViews: unknown = new Function(...Object.keys(deps), `${js}; return keyViews;`)(...Object.values(deps));
    const ui = new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
      deck: () => deck, doc: () => doc, selection: () => ({ ...noSel, atoms: new Set(doc.atoms.keys()) }), select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}) as never, keyViews,
    } as never);
    return { deck, doc, ui, atom };
  }
  const flat = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.x, a.y]);
  const bend = (doc: Doc) => { const a = [...doc.atoms.values()][1]; doc.updateAtom(a.id, { y: a.y + 12 }); };

  it('is one Undo step, the shape and the rotation together', async () => {
    const { deck, doc, ui } = setup(bend);
    const steps = deck.historyLength, was = flat(doc);
    await ui.keyViews();
    const bent = flat(doc);
    expect(bent).not.toEqual(was);
    expect(deck.current!.anims).toHaveLength(1);
    expect(deck.historyLength).toBe(steps + 1);
    expect(deck.undoLabels().slice(0, 2)).toEqual(['3-D Rotation', 'Draw (slide 2)']);
    // from another slide too
    deck.go(0);
    deck.undo();
    expect(deck.index).toBe(1);
    expect(flat(doc)).toEqual(was);
    expect(deck.current!.anims ?? []).toHaveLength(0);
    deck.redo();
    expect(flat(doc)).toEqual(bent);
    expect(deck.current!.anims).toHaveLength(1);
    // and the edits round it are undone in their order
    doc.edit('Later', () => { doc.addAtom(300, 300); });
    deck.undo();
    deck.undo();
    expect(flat(doc)).toEqual(was);
    deck.undo();
    expect(doc.atoms.size).toBe(0);
    deck.redo();
    deck.redo();
    deck.redo();
    expect(doc.atoms.size).toBe(3);
  });

  it('is one step when the shape is as it was drawn, or can not be made', async () => {
    for (const shape of [noop, null]) {
      const { deck, ui } = setup(shape);
      const steps = deck.historyLength;
      await ui.keyViews();
      expect(deck.historyLength).toBe(steps + 1);
      expect(deck.current!.anims).toHaveLength(1);
      deck.undo();
      expect(deck.undoLabel).toBe('Draw');
    }
  });
});
