// @vitest-environment jsdom
//
// Review fixes for the Canvas and Smart Scheme fixes of batch #933 (part A): each test fails on the
// code before its fix.

import { describe, it, expect, beforeAll } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { addLoop, arrangeSmart, makeSmart, readSmart, setSlotText, setStepText, smartMarks } from '../src/chem/smart-scheme';
import { askLoop, closeLoopPop } from '../src/ui/smart-loop-pop';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import type { Selection } from '../src/editor/arrange';
import { LayersPanel } from '../src/ui/layers-panel';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { NEWMAN_LOOK, putNewman, type NewmanData } from '../src/design/newman';
import { putTorsion, type TorsionData } from '../src/design/torsion';
import { extrema, fitProfile } from '../src/chem/torsion-profile';
import type { NewmanGroup } from '../src/chem/newman';
import { stackItems } from '../src/editor/stacking';
import { withoutHidden } from '../src/live/visible';
import { canvasWithLoupe } from '../src/ui/gap-loupe';
import { showStyleGallery } from '../src/ui/shape-styles';
import { searchSymbols } from '../src/text/symbols';
import { savableChar } from '../src/richtext';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { arrowMid } from '../src/objects';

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

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.show = dlg.showModal = function (this: HTMLDialogElement) { this.open = true; };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  HTMLElement.prototype.scrollIntoView ??= () => {};
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
  }
});

const tick = () => new Promise((r) => setTimeout(r, 0));

function editorFor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return { ed, r };
}

/** A Layers panel showing `doc`, whose edits are the drawing's undo steps. */
function layers(doc: Doc) {
  const section = document.createElement('section');
  document.body.append(section);
  const panel = new LayersPanel(section, { select: noop, selected: () => [], edit: (label, f) => doc.edit(label, f) });
  panel.show(doc);
  const row = (id: number) => section.querySelector<HTMLElement>(`.layer[data-id="${id}"]`);
  const rows = () => [...section.querySelectorAll<HTMLElement>('.layer[data-id]')].map((r) => Number(r.dataset.id));
  const press = (id: number, which: 0 | 1) => { row(id)!.querySelectorAll<HTMLButtonElement>('.layer-toggle')[which].click(); panel.refresh(); };
  return { section, panel, row, rows, press };
}

/** A reaction's energy diagram: starting material, transition state and product (kcal/mol, made-up teaching numbers). */
function energyDiagram(doc: Doc): { id: number; data: EnergyData } {
  const data: EnergyData = {
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160,
    paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }],
  };
  const id = doc.edit('Put', () => putEnergy(doc, plainMeasure(doc), data, { x: 80, y: 80 }));
  return { id, data };
}

// Ethane seen down its C–C bond, staggered: the three hydrogens in front 120° apart and the three
// behind between them (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 16).
const front: NewmanGroup[] = [0, 120, 240].map((angle, i) => ({ atom: 2 + i, angle, label: 'H', size: 0 }));
const back: NewmanGroup[] = [60, 180, 300].map((angle, i) => ({ atom: 5 + i, angle, label: 'H', size: 0 }));
const ethane = (): NewmanData => ({ kind: 'newman', front, back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK) });

/**
 * Ethane's torsional energy: a threefold barrier of 2.9 kcal/mol (12 kJ/mol), lowest staggered and
 * highest eclipsed (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 16), as
 * E = 1.45 (1 + cos 3φ) every 10°.
 */
function ethaneChart(): TorsionData {
  const points = Array.from({ length: 37 }, (_, i) => ({ phi: i * 10, energy: 1.45 * (1 + Math.cos(3 * i * 10 * Math.PI / 180)) }));
  const profile = fitProfile(points);
  return {
    profile, extrema: extrema(profile), front, back, phi0: 60, unit: 'kcal/mol', insets: 'minima', names: 'textbook', barriers: true,
    barrierColor: '#1a56db', digits: 1, w: 26 * 14.4, h: 8 * 14.4, look: structuredClone(NEWMAN_LOOK), sawhorse: false, points,
  };
}

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** Three species in a line joined by two arrows, made a Smart Scheme. */
function smartLine() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  const s = sel();
  let id = 0;
  doc.edit('make', () => {
    const caps = ['A', 'B', 'C'].map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }));
    for (const c of caps) s.captions.add(c.id);
    for (let i = 0; i < 2; i++) {
      s.arrows.add(doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 },
        step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: [], below: [], manual: true },
      }).id);
    }
    id = makeSmart(doc, m, s)!;
  });
  return { doc, m, id };
}

/** A cycle of three species with a second loop that shares one of them. */
function twoLoops() {
  const { doc, m, id } = smartLine();
  doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
  expect(doc.edit('Add Loop', () => addLoop(doc, m, id, { kind: 'share', slot: 0 }))).not.toBeNull();
  const read = readSmart(doc, m, id)!;
  const loops = read.net!.loops.map((lp) => lp.slots);
  const shared = read.slots.map((_, k) => k).find((k) => loops.every((lp) => lp.includes(k)))!;
  return { doc, m, id, read, loops, shared };
}

describe('Insert > Symbol: degrees Celsius and Fahrenheit', () => {
  it('finds degree Celsius and degree Fahrenheit as the degree sign and the letter, which ChemDraw files keep', () => {
    for (const [word, want] of [['celsius', '°C'], ['fahrenheit', '°F']]) {
      const got = searchSymbols(word)[0]?.ch;
      expect(got).toBe(want);
      expect([...got!].every(savableChar)).toBe(true);
    }
    expect(searchSymbols('degree').some((s) => /[℃℉]/.test(s.ch))).toBe(false);
  });
});

describe('Layers: a Newman projection or torsional energy chart row carries its lines', () => {
  it('lists the projection and the chart as one row each, and hides and shows all their lines with them in one step', () => {
    document.body.replaceChildren();
    const doc = new Doc();
    const m = plainMeasure(doc);
    const newman = doc.edit('Newman', () => putNewman(doc, m, ethane(), { x: 100, y: 100 }));
    const chart = doc.edit('Chart', () => putTorsion(doc, m, ethaneChart(), { x: 100, y: 400 }));
    const parts = (id: number) => doc.shapes.get(id)!.frame!.shapes;
    expect(parts(newman).length).toBeGreaterThan(0);
    expect(parts(chart).length).toBeGreaterThan(0);
    const { rows, press } = layers(doc);
    expect(rows().sort((a, b) => a - b)).toEqual([newman, chart].sort((a, b) => a - b));
    for (const id of [newman, chart]) {
      const undo = doc.undoStack.length;
      press(id, 0);
      expect(doc.undoStack.length).toBe(undo + 1);
      expect(parts(id).every((s) => doc.shapes.get(s)!.hidden)).toBe(true);
      press(id, 1);
      expect(parts(id).every((s) => doc.shapes.get(s)!.locked)).toBe(true);
      doc.undo();
      doc.undo();
      expect(parts(id).some((s) => doc.shapes.get(s)!.hidden || doc.shapes.get(s)!.locked)).toBe(false);
    }
  });
});

describe('Layers: a hidden or locked energy diagram takes its text and arrows with it', () => {
  it('leaves its labels and arrows undrawn, unsaved and unpicked while hidden, and lets clicks pass through them while locked', () => {
    document.body.replaceChildren();
    const doc = new Doc();
    const { id } = energyDiagram(doc);
    const f = doc.shapes.get(id)!.frame!;
    expect(f.captions.length).toBeGreaterThan(0);
    const { ed, r } = editorFor(doc);
    const { press } = layers(doc);
    const centre = (c: number) => { const b = r.captionBox(doc.captions.get(c)!); return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }; };
    const picks = (c: number) => { const h = ed.hitTest(centre(c)); return h?.kind === 'caption' && h.id === c; };
    expect(f.captions.some(picks)).toBe(true);
    const undo = doc.undoStack.length;
    press(id, 0);
    expect(doc.undoStack.length).toBe(undo + 1);
    expect(f.captions.some(picks)).toBe(false);
    // (what is sent to another program, or saved for one, is what shows)
    const shown = withoutHidden(doc);
    expect(f.captions.some((c) => shown.captions.has(c))).toBe(false);
    expect(f.arrows.some((a) => shown.arrows.has(a))).toBe(false);
    doc.undo();
    expect(f.captions.some(picks)).toBe(true);
    press(id, 1);
    expect(f.captions.some(picks)).toBe(false);
  });
});

describe('Layers: dragging an energy diagram\'s row with objects put in order', () => {
  it('keeps every row\'s place in the order and gives the diagram\'s lines its place', () => {
    document.body.replaceChildren();
    const doc = new Doc();
    const { id } = energyDiagram(doc);
    const lines = doc.shapes.get(id)!.frame!.shapes.filter((s) => doc.shapes.get(s)?.kind === 'line');
    expect(lines.length).toBeGreaterThan(0);
    // a rectangle in front of it, both with places of their own (Format > Order)
    const rect = doc.edit('Rect', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, color: '#000000', stack: 2 }).id);
    doc.edit('Order', () => doc.updateShape(id, { stack: 1 }));
    const { section, row } = layers(doc);
    const list = [...section.querySelectorAll<HTMLElement>('.layer[data-id]')];
    expect(list.map((x) => Number(x.dataset.id))).toEqual([rect, id]);
    list.forEach((x, i) => { x.getBoundingClientRect = () => new DOMRect(0, i * 20, 200, 20); });
    const grip = row(id)!.querySelector<HTMLElement>('.layer-grip')!;
    grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 30, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientY: 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientY: 2 }));
    expect(doc.shapes.get(rect)!.stack).toBe(1);
    expect(doc.shapes.get(id)!.stack).toBe(2);
    for (const l of lines) expect(doc.shapes.get(l)!.stack, `line ${l}`).toBe(2);
    const order = stackItems(doc).filter((it) => it.kind === 'shape').map((it) => it.ids[0]);
    for (const l of [...lines, id]) expect(order.indexOf(l), `shape ${l}`).toBeGreaterThan(order.indexOf(rect));
  });
});

describe('Layers: a hidden or locked figure drawn again', () => {
  it('keeps the lines of an energy diagram and a Newman projection hidden or locked when they are drawn again', () => {
    document.body.replaceChildren();
    const doc = new Doc();
    const m = plainMeasure(doc);
    const { id, data } = energyDiagram(doc);
    const newman = doc.edit('Newman', () => putNewman(doc, m, ethane(), { x: 500, y: 100 }));
    const { press } = layers(doc);
    press(id, 0);
    press(newman, 1);
    const drawn = (f: number) => doc.shapes.get(f)!.frame!.shapes.map((s) => doc.shapes.get(s)!).filter((s): s is Shape => s.kind === 'line');
    const before = drawn(id).map((s) => s.id);
    // new numbers for the diagram (the product lower), and the projection turned
    doc.edit('Energy', () => putEnergy(doc, m, { ...data, paths: [{ ...data.paths[0], points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -8 }] }] }, { x: 80, y: 80 }, id));
    doc.edit('Turn', () => putNewman(doc, m, { ...ethane(), turn: 60 }, { x: 500, y: 100 }, newman));
    expect(drawn(id).some((s) => !before.includes(s.id))).toBe(true);
    expect(drawn(id).every((s) => s.hidden)).toBe(true);
    expect(drawn(newman).length).toBeGreaterThan(0);
    expect(drawn(newman).every((s) => s.locked)).toBe(true);
  });
});

describe('Smart pane: a tick box focused when the rows are drawn again', () => {
  it('keeps the keyboard on the tick box drawn in its place', () => {
    document.body.replaceChildren();
    const { doc, m, id } = smartLine();
    doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    const hooks = {
      doc: () => doc, measure: () => m, selected: () => id,
      screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 1000, y2: 800 }), work: () => new DOMRect(0, 0, 1000, 800),
      add: noop, dock: noop, slotRuns: noop, remove: noop, move: noop, picked: () => undefined, hot: noop,
      stepRuns: noop, toStructure: noop, toText: noop, stepToStructure: noop, stepToText: noop, selectHolder: noop, arrange: noop, format: noop, ungroup: noop,
      addLoop: noop, removeLoop: noop, addBranch: noop, removeBranch: noop, reverseStep: noop, loopMiddle: noop, stepNames: noop, cleanUpCycle: noop,
    } as unknown as SmartPaneHooks;
    const p = new SmartPane(hooks);
    p.setOutlineOpen(true);
    p.refresh();
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.smart-pane input[type=checkbox]')];
    expect(boxes().length).toBeGreaterThan(0);
    const box = boxes()[boxes().length - 1];
    const at = boxes().indexOf(box);
    box.focus();
    doc.edit('t', () => setSlotText(doc, m, id, 0, 'Renamed'));
    p.refresh();
    expect(box.isConnected).toBe(false);
    expect(document.activeElement).toBe(boxes()[at]);
  });
});

describe('Shape Styles gallery opened under the ribbon\'s tabs', () => {
  const colours = ['#333333', '#2f6fb0'];

  it('closes when a tab is pressed, when it opened under the tabs because no Shape Styles button showed', async () => {
    document.body.replaceChildren();
    const tabs = document.createElement('div');
    tabs.className = 'rb-tabs';
    const tab = document.createElement('button');
    tab.textContent = 'Home';
    tabs.append(tab);
    document.body.append(tabs);
    showStyleGallery(tabs, colours, noop);
    await tick();
    expect(document.querySelector('.shape-style-pop')).not.toBeNull();
    tab.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.querySelector('.shape-style-pop')).toBeNull();
  });

  it('closes when the Shape Styles button the ribbon has made again is pressed', async () => {
    document.body.replaceChildren();
    const make = () => {
      const b = document.createElement('button');
      b.dataset.cmd = 'shape-styles';
      b.addEventListener('click', () => showStyleGallery(b, colours, noop));
      return b;
    };
    const first = make();
    document.body.append(first);
    first.click();
    await tick();
    expect(document.querySelector('.shape-style-pop')).not.toBeNull();
    const again = make();
    first.replaceWith(again);
    again.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    again.click();
    expect(document.querySelector('.shape-style-pop')).toBeNull();
  });
});

describe('Settings preview magnifier beside a very short drawing', () => {
  it('keeps a preview 40 high its own height, with the magnifier beside it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a = 0, b = 0;
    doc.edit('Chain', () => {
      const ids = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(i * L * 0.87, (i % 2) * L * 0.5).id);
      for (let i = 0; i < 5; i++) doc.addBond(ids[i], ids[i + 1], 1);
      a = ids[0]; b = ids[1];
    });
    const p = (id: number) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y });
    const c = canvasWithLoupe(doc, 350, 40, 6, 3, { from: p(a), to: p(b), label: '1.0 pt' }, { band: 'right' });
    expect(c.style.height).toBe('40px');
    expect(parseFloat(c.style.width)).toBeGreaterThan(350);
  });
});

describe('Add Loop: Shares a stretch of species', () => {
  it('refuses, and doesn\'t offer, a stretch that ends on or runs through a species two loops share already', () => {
    document.body.replaceChildren();
    const { doc, m, id, read, loops, shared } = twoLoops();
    // the loop of the first three species: a stretch along it that ends on the shared species
    const lp = loops.find((x) => x.length === 3 && x.includes(shared))!;
    const i = lp.indexOf(shared);
    const before = lp[(i + 2) % 3];
    const captions = doc.shapes.get(id)!.frame!.captions.length;
    expect(doc.edit('Add Loop', () => addLoop(doc, m, id, { kind: 'fused', from: before, to: shared }))).toBeNull();
    expect(doc.shapes.get(id)!.frame!.captions.length).toBe(captions);
    // the window offers no stretch to it or through it, and says why the shared species can't start one
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const species = read.slots.map((_, k) => ({ k, name: `S${k}` }));
    void askLoop(anchor, { species, steps: [], loops, slot: shared });
    const [, at, from, to] = [...document.querySelectorAll<HTMLSelectElement>('.smart-loop-pop select')];
    expect([...at.options].map((o) => Number(o.value))).not.toContain(shared);
    expect([...from.options].map((o) => Number(o.value))).not.toContain(shared);
    for (const f of [...from.options]) {
      from.value = f.value;
      from.dispatchEvent(new Event('change'));
      expect([...to.options].map((o) => Number(o.value)), `from ${f.value}`).not.toContain(shared);
    }
    expect(document.querySelector('.smart-loop-pop')!.textContent).toContain('two loops share it already');
    closeLoopPop();
  });
});

describe('Smart Scheme + buttons on a cycle of several loops', () => {
  it('puts a step\'s + clear of the step\'s conditions', () => {
    const { doc, m, id } = twoLoops();
    let read = readSmart(doc, m, id)!;
    const net = read.net!;
    // a step round one loop only, not coupled with another
    const li = read.links.findIndex((_, k) => net.loops.filter((x) => x.links.includes(k)).length === 1 && !net.joins.some((j) => j.kind === 'mesh' && (j.a === k || j.b === k)));
    expect(li).toBeGreaterThanOrEqual(0);
    doc.edit('Conditions', () => setStepText(doc, m, id, li, 'above', 'heat'));
    read = readSmart(doc, m, id)!;
    const l = read.links[li];
    const cond = l.above[0];
    expect(cond?.caption).toBeDefined();
    // the condition moved by hand to straight out from its loop, just past the arrow
    const loop = read.net!.loops.find((x) => x.links.includes(li))!;
    const ps = loop.slots.map((k) => read.slots[k].box);
    const centre = { x: ps.reduce((t, b) => t + (b.x1 + b.x2) / 2, 0) / ps.length, y: ps.reduce((t, b) => t + (b.y1 + b.y2) / 2, 0) / ps.length };
    const p = arrowMid(l.arrow), d = Math.hypot(p.x - centre.x, p.y - centre.y);
    const L = doc.style.bondLength;
    const want = { x: p.x + (p.x - centre.x) / d * 0.8 * L, y: p.y + (p.y - centre.y) / d * 0.8 * L };
    const c = doc.captions.get(cond.caption!)!;
    doc.edit('move', () => doc.updateCaption(c.id, { x: c.x + want.x - (cond.box.x1 + cond.box.x2) / 2, y: c.y + want.y - (cond.box.y1 + cond.box.y2) / 2 }));
    read = readSmart(doc, m, id)!;
    const b = read.links[li].above[0].box;
    const add = smartMarks(doc, m, id)!.adds.find((a) => a.link === li)!;
    expect(add.at.x > b.x1 - 0.1 * L && add.at.x < b.x2 + 0.1 * L && add.at.y > b.y1 - 0.1 * L && add.at.y < b.y2 + 0.1 * L).toBe(false);
  });
});

describe('Spreadsheet Table Styles gallery', () => {
  it('closes on Esc without the Esc going on to the cells', async () => {
    document.body.replaceChildren();
    const grid = document.createElement('div');
    grid.tabIndex = 0;
    document.body.append(grid);
    grid.focus();
    let reached = 0;
    grid.addEventListener('keydown', (e) => { if (e.key === 'Escape') reached++; });
    new SheetFormatting({} as ConstructorParameters<typeof SheetFormatting>[0]).tableMenu(10, 10);
    await tick();
    expect(document.querySelector('.table-gallery')).not.toBeNull();
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.table-gallery')).toBeNull();
    expect(reached).toBe(0);
  });
});
