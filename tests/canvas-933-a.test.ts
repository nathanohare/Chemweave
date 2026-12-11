// @vitest-environment jsdom
//
// Canvas fixes (batch #933, part A): each test fails on the code before its fix.

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { Sketcher, type SketchHost } from '../src/editor/sketch';
import { plainMeasure } from '../src/chem/reaction';
import { addLoop, arrangeSmart, makeSmart, readSmart, setSlotText } from '../src/chem/smart-scheme';
import { askLoop, closeLoopPop } from '../src/ui/smart-loop-pop';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import type { Selection } from '../src/editor/arrange';
import { newmanSettings } from '../src/ui/newman-settings';
import { DEFAULT_NEWMAN_PREFS } from '../src/design/newman-prefs';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import { LayersPanel } from '../src/ui/layers-panel';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { shapeOrder } from '../src/objects';
import { canvasWithLoupe } from '../src/ui/gap-loupe';
import { showStyleGallery } from '../src/ui/shape-styles';
import { SYMBOLS } from '../src/ui/symbol-list';
import { savableChar } from '../src/richtext';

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

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return { doc, ed, r, overlay };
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

function pane(doc: Doc, id: number): SmartPane {
  const m = plainMeasure(doc);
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
  return p;
}

describe('Clean Up tells the panels once the step is finished', () => {
  it('calls the change hook after the step is committed, not only inside it', () => {
    const { doc, ed } = setup();
    const L = doc.style.bondLength;
    // a crooked chain of four carbons that Clean Up straightens
    doc.edit('Chain', () => {
      const ids = [[0, 0], [0.9, 0.2], [1.3, 1.1], [2.4, 0.9]].map(([x, y]) => doc.addAtom(100 + x * L, 100 + y * L).id);
      for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1], 1);
    });
    const during: boolean[] = [];
    ed.onChange = () => { during.push(doc.editing); };
    const undoBefore = doc.undoStack.length;
    expect(ed.cleanUp()).not.toBe(false);
    expect(doc.undoStack.length).toBe(undoBefore + 1);
    expect(during.length).toBeGreaterThan(0);
    // the last word the panels get comes after the frames and pins have been refitted
    expect(during[during.length - 1]).toBe(false);
  });
});

describe('Sketch letters that are not clear', () => {
  it('lists B among the letters it reads', () => {
    const doc = new Doc();
    const said: string[] = [];
    const h: SketchHost = { doc, label: noop, atomKey: noop, setHot: noop, done: noop, repaint: noop, say: (m) => said.push(m) };
    const sk = new Sketcher(h);
    // a small zig-zag scrawl that is no letter
    (sk as unknown as { letters(s: { x: number; y: number }[][]): void }).letters([[{ x: 0, y: 0 }, { x: 3, y: 9 }, { x: 1, y: 2 }, { x: 8, y: 1 }, { x: 2, y: 7 }]]);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/\bB\b/);
  });
});

describe('Smart pane with a tick box or number box focused', () => {
  it('draws the rows again while a tick box keeps the focus', () => {
    document.body.replaceChildren();
    const { doc, m, id } = smartLine();
    doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    const p = pane(doc, id);
    const row = () => document.querySelector('.sp-rich[data-key="s0"]')?.textContent;
    expect(row()).toBe('A');
    const box = document.querySelector<HTMLInputElement>('.smart-pane input[type=checkbox]')!;
    expect(box).not.toBeNull();
    box.focus();
    expect(document.activeElement).toBe(box);
    doc.edit('t', () => setSlotText(doc, m, id, 0, 'Renamed'));
    p.refresh();
    expect(row()).toBe('Renamed');
  });

  it('draws the rows again once a number box it left alone loses the focus', async () => {
    document.body.replaceChildren();
    const { doc, m, id } = smartLine();
    doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'rows' }));
    const p = pane(doc, id);
    const row = () => document.querySelector('.sp-rich[data-key="s0"]')?.textContent;
    const num = document.querySelector<HTMLInputElement>('.smart-pane input[type=number]')!;
    num.focus();
    expect(document.activeElement).toBe(num);
    doc.edit('t', () => setSlotText(doc, m, id, 0, 'Renamed'));
    p.refresh();
    // (left alone while it is typed in)
    expect(row()).toBe('A');
    num.blur();
    await new Promise((r) => setTimeout(r, 5));
    expect(row()).toBe('Renamed');
  });
});

describe('Add Loop: Shares a species', () => {
  /** A cycle of three species with a second loop that shares its first species. */
  function twoLoops() {
    const { doc, m, id } = smartLine();
    doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    expect(doc.edit('Add Loop', () => addLoop(doc, m, id, { kind: 'share', slot: 0 }))).not.toBeNull();
    const read = readSmart(doc, m, id)!;
    const loops = read.net!.loops.map((lp) => lp.slots);
    return { doc, m, id, read, loops };
  }

  it('refuses a species two loops already share', () => {
    const { doc, m, id, read, loops } = twoLoops();
    expect(loops).toHaveLength(2);
    const shared = read.slots.map((_, k) => k).filter((k) => loops.every((lp) => lp.includes(k)));
    expect(shared.length).toBeGreaterThan(0);
    const before = doc.shapes.get(id)!.frame!.captions.length;
    const got = doc.edit('Add Loop', () => addLoop(doc, m, id, { kind: 'share', slot: shared[0] }));
    expect(got).toBeNull();
    expect(doc.shapes.get(id)!.frame!.captions.length).toBe(before);
    // one on a single loop still can be shared
    const single = read.slots.map((_, k) => k).find((k) => loops.filter((lp) => lp.includes(k)).length === 1)!;
    expect(doc.edit('Add Loop', () => addLoop(doc, m, id, { kind: 'share', slot: single }))).not.toBeNull();
  });

  it('offers only species on exactly one loop', () => {
    document.body.replaceChildren();
    const { read, loops } = twoLoops();
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const species = read.slots.map((_, k) => ({ k, name: `S${k}` }));
    // a species off the loops too (a precatalyst)
    species.push({ k: species.length, name: 'Off' });
    void askLoop(anchor, { species, steps: [], loops, slot: 0 });
    const at = document.querySelectorAll<HTMLSelectElement>('.smart-loop-pop select')[1];
    const offered = [...at.options].map((o) => Number(o.value));
    const want = species.map((s) => s.k).filter((k) => loops.filter((lp) => lp.includes(k)).length === 1);
    expect(offered).toEqual(want);
    closeLoopPop();
  });
});

describe('Settings ▸ Newman Projections wording', () => {
  it('calls the ring bond a ring bond, not a fused one, and the chart a chart', () => {
    document.body.replaceChildren();
    void newmanSettings(DEFAULT_NEWMAN_PREFS, { projections: () => {}, chart: () => {} }, () => {}, 0);
    const d = document.querySelector<HTMLDialogElement>('dialog.newman-settings')!;
    // the ring preview is a bond in one cyclohexane ring: nothing in it is fused
    const words = [d.textContent ?? '', ...[...d.querySelectorAll('[data-info], [aria-label]')].map((e) => `${e.getAttribute('data-info') ?? ''} ${e.getAttribute('aria-label') ?? ''}`)].join(' ');
    expect(words).not.toMatch(/fus(ed|ion)/i);
    // the Newman window and the ribbon call it Torsional Energy Chart
    expect(words).not.toMatch(/energy diagram/i);
    expect(d.querySelector('h3[data-sec=chart]')!.textContent).toBe('Torsional energy chart');
    d.remove();
  });
});

describe('3-D Model ▸ Full Search settings', () => {
  it('says RMSD once on the duplicate threshold row', () => {
    document.body.replaceChildren();
    const v = new Viewer3d(() => {});
    v.tools = { search: vi.fn(), stop: vi.fn(), saveFiles: vi.fn(async () => {}) } as unknown as ConformerTools;
    // water, as three atoms (only the window's wording is checked)
    v.show({
      atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
      bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
      conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 0 }],
    }, 'Water', () => {});
    void (v as unknown as { searchConformers(): Promise<void> }).searchConformers();
    const row = document.querySelector<HTMLElement>('dialog.ask [data-field=rmsd]')!;
    expect(row.textContent).toContain('Å');
    expect(row.textContent!.match(/RMSD/g)).toHaveLength(1);
    for (const d of document.querySelectorAll('dialog, .float-box')) d.remove();
  });
});

describe('Layers: an energy diagram row carries its lines', () => {
  function diagram() {
    document.body.replaceChildren();
    const doc = new Doc();
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160,
      paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] }],
    };
    const id = doc.edit('Put', () => putEnergy(doc, plainMeasure(doc), data, { x: 80, y: 80 }));
    const lines = doc.shapes.get(id)!.frame!.shapes.filter((s) => doc.shapes.get(s)?.kind === 'line');
    expect(lines.length).toBeGreaterThan(0);
    // a rectangle drawn after it, so in front of it
    const rect = doc.edit('Rect', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, color: '#000000' }).id);
    const section = document.createElement('section');
    document.body.append(section);
    const panel = new LayersPanel(section, { select: noop, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    panel.show(doc);
    const row = () => section.querySelector<HTMLElement>(`.layer[data-id="${id}"]`)!;
    return { doc, id, lines, rect, section, panel, row };
  }

  it('hides and locks the lines with the diagram, each in one step', () => {
    const { doc, lines, panel, row } = diagram();
    const undo = doc.undoStack.length;
    row().querySelectorAll<HTMLButtonElement>('.layer-toggle')[0].click();
    expect(lines.every((l) => doc.shapes.get(l)!.hidden)).toBe(true);
    expect(doc.undoStack.length).toBe(undo + 1);
    panel.refresh();
    row().querySelectorAll<HTMLButtonElement>('.layer-toggle')[1].click();
    expect(lines.every((l) => doc.shapes.get(l)!.locked)).toBe(true);
    doc.undo();
    doc.undo();
    expect(lines.some((l) => doc.shapes.get(l)!.hidden || doc.shapes.get(l)!.locked)).toBe(false);
  });

  it('brings the lines forward with the diagram when its row is dragged to the top', () => {
    const { doc, id, lines, rect, section, row } = diagram();
    const rows = [...section.querySelectorAll<HTMLElement>('.layer[data-id]')];
    expect(rows.map((r) => Number(r.dataset.id))).toEqual([rect, id]);
    rows.forEach((r, i) => { r.getBoundingClientRect = () => new DOMRect(0, i * 20, 200, 20); });
    const grip = row().querySelector<HTMLElement>('.layer-grip')!;
    grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 30, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientY: 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientY: 2 }));
    const order = shapeOrder([...doc.shapes.values()]).map((s) => s.id);
    // the rectangle is now behind the diagram and every one of its lines
    for (const l of [...lines, id]) expect(order.indexOf(l), `shape ${l}`).toBeGreaterThan(order.indexOf(rect));
  });
});

describe('Settings preview magnifier beside a short drawing', () => {
  it('keeps the preview its own height when the magnifier goes to the right', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a = 0, b = 0;
    doc.edit('Chain', () => {
      const ids = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(i * L * 0.87, (i % 2) * L * 0.5).id);
      for (let i = 0; i < 5; i++) doc.addBond(ids[i], ids[i + 1], 1);
      a = ids[0]; b = ids[1];
    });
    const p = (id: number) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y });
    // as Settings ▸ Schemes draws its preview: 350 wide and 77 high (350 × 0.22), magnifier on the right
    const c = canvasWithLoupe(doc, 350, 77, 6, 3, { from: p(a), to: p(b), label: '1.0 pt' }, { band: 'right' });
    expect(c.style.height).toBe('77px');
    expect(parseFloat(c.style.width)).toBeGreaterThan(350);
  });
});

describe('Shape Styles gallery', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const colours = ['#333333', '#2f6fb0'];

  it('closes on Esc without the Esc going on to clear the selection', async () => {
    document.body.replaceChildren();
    const button = document.createElement('button');
    document.body.append(button);
    showStyleGallery(button, colours, noop);
    await tick();
    let reached = 0;
    const page = (e: KeyboardEvent) => { if (e.key === 'Escape') reached++; };
    document.addEventListener('keydown', page);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keydown', page);
    expect(document.querySelector('.shape-style-pop')).toBeNull();
    expect(reached).toBe(0);
  });

  it('closes when its button is pressed again, rather than opening again', async () => {
    document.body.replaceChildren();
    const button = document.createElement('button');
    button.dataset.cmd = 'shape-styles';
    document.body.append(button);
    // the ribbon button opens it on click
    button.addEventListener('click', () => showStyleGallery(button, colours, noop));
    button.click();
    await tick();
    expect(document.querySelector('.shape-style-pop')).not.toBeNull();
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    button.click();
    expect(document.querySelector('.shape-style-pop')).toBeNull();
    button.click();
    expect(document.querySelector('.shape-style-pop')).not.toBeNull();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

  it('takes away the old gallery\'s listeners when another is opened over it', async () => {
    document.body.replaceChildren();
    showStyleGallery({ left: 10, bottom: 10 }, colours, noop);
    await tick();
    const off = vi.spyOn(window, 'removeEventListener');
    showStyleGallery({ left: 20, bottom: 20 }, colours, noop);
    expect(off.mock.calls.map((c) => c[0]).sort()).toEqual(['keydown', 'pointerdown']);
    off.mockRestore();
    await tick();
    expect(document.querySelectorAll('.shape-style-pop')).toHaveLength(1);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelectorAll('.shape-style-pop')).toHaveLength(0);
  });
});

describe('Symbol list: degrees Celsius', () => {
  it('inserts °C (degree sign and C), which ChemDraw files keep, not the one-character ℃', () => {
    const c = SYMBOLS.find(([, name]) => name === 'degrees Celsius');
    expect(c?.[0]).toBe('°C');
    expect([...c![0]].every(savableChar)).toBe(true);
    expect(SYMBOLS.some(([s]) => s.includes('℃'))).toBe(false);
  });
});
