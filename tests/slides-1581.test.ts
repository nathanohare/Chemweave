// @vitest-environment jsdom
//
// [A] batch 1581, problems seen in the running app: the Slide Sorter's keys and what a drag leaves
// picked, the slide list's mark and first picture, the chart pane after Undo, sizing a group by its
// box, the text bar beside a toolbox, pastes from documents, a table's empty rows, pastes put on top of
// each other, the flowchart templates, a new table's heading text, a bevel's shading, and the Slide
// Picker and Look Around buttons in Presenter View. Shapes and numbers are the tests' own; the one
// structure is benzene drawn with the program's own bond length, no chemistry value is checked.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import ts from 'typescript';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: () => ({ x: 0, y: 0, k: 1 }),
  drawDrawing: () => undefined,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => null }));

import { Doc, type Shape, type TableData } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Editor } from '../src/editor/editor';
import { withGroups } from '../src/editor/groups';
import { Renderer } from '../src/render/renderer';
import { shapeFx } from '../src/render/shape-fx';
import { elbowRoute } from '../src/objects';
import { DESIGN_TEMPLATES, fillTemplate } from '../src/design/templates';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { pastedTable, tableHtml } from '../src/io/table-clip';
import { emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';
import { newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { closeChartPane, openChartPane, type ChartBinding } from '../src/ui/chart-editor';
import * as hub from '../src/ui/chart-pane-hub';
import { PresenterView } from '../src/ui/presenter-view';
import { SlideList, type SlideListHooks } from '../src/ui/slide-list';
import { objectRun } from '../src/document/document';

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) })
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
beforeEach(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => noop }); } };
  (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = () => {};
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = noop;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const slice = (from: string, to: string, after = 0) => {
  const at = mainText.indexOf(from, after);
  expect(at, from).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf(to, at));
};
const js = (src: string) => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const a = r.toScreen(from), b = r.toScreen(to);
    overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x, clientY: a.y, bubbles: true }));
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, button: 0, buttons: 1, bubbles: true }));
    for (let i = 1; i <= 5; i++) overlay.dispatchEvent(new PointerEvent('pointermove', { clientX: a.x + (b.x - a.x) * i / 5, clientY: a.y + (b.y - a.y) * i / 5, buttons: 1, bubbles: true }));
    overlay.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, button: 0, bubbles: true }));
  };
  return { doc, ed, r, drag };
}

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('blank');
  d.go(0);
  return d;
}

/** main.ts's own handling of a change to the deck, set up by its own code for a presentation being shown; `seen`: the slide the last presentation left it at. */
function shownDeck(deck: Deck, seen: number) {
  const list = { rebuild: vi.fn(), switched: vi.fn(), refresh: vi.fn(), show: noop };
  const enter = slice('    listKey = slideListKey(deck);\n', '    slideList.show(');
  const changed = slice('function deckChanged(deck: Deck): void {', '\n}\n') + '\n}\n';
  const key = slice('const slideListKey = ', '\n');
  const none = { rebuild: noop, sync: noop, mark: noop, shown: false };
  // (`notesFor` and the notes box: the box follows the slide while nothing is being typed in it)
  const code = `let listKey = '', masterSeen = null, indexSeen = ${seen}; const deckWatchers = [], sorterOn = false, notesFor = null; ${js(key)}\n${js(changed)}\n${js(enter)}\nreturn deckChanged;`;
  const f = new Function('deck', 'slideList', 'sorterList', 'outlineView', 'notesView', 'showSlideState', 'showDesignState', 'showMasterView', 'ws', 'notesBox', 'showNotes', code)(
    deck, list, list, none, none, noop, noop, noop, { active: { mode: 'slides' }, noteChange: noop }, { value: '' }, noop) as (d: Deck) => void;
  return { list, changed: () => f(deck) };
}

describe('Slide Sorter', () => {
  it('Ctrl+Z and Ctrl+Y undo and redo there, but not while typing', async () => {
    const make = (await import('../src/editor/field-keys') as Record<string, unknown>).historyKeyHandler as ((h: unknown) => (e: KeyboardEvent) => void) | undefined;
    expect(make).toBeTypeOf('function');
    // (main.ts gives it the sorter, which covers the slide that answers these keys elsewhere)
    expect(slice('const slidesCovered = ', '\n')).toContain('sorterOn');
    const done: string[] = [];
    const h = make!({ active: () => true, lookup: (c: string) => ({ 'ctrl+z': 'command undo', 'ctrl+y': 'command redo' })[c.toLowerCase()], undo: () => done.push('undo'), redo: () => done.push('redo') });
    const press = (key: string, on: HTMLElement) => { document.body.append(on); on.addEventListener('keydown', h); on.dispatchEvent(new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, cancelable: true })); };
    press('z', document.createElement('div'));
    press('y', document.createElement('div'));
    press('z', document.createElement('textarea'));
    expect(done).toEqual(['undo', 'redo']);
  });

  it('a slide dragged to a new place is the one picked, so Delete takes it and not another', () => {
    const d = deckOf(5), el = document.createElement('div');
    document.body.append(el);
    const hooks: SlideListHooks = { go: (i) => d.go(i), remove() {}, duplicate() {}, add() {}, copy() {}, cut() {}, paste() {}, menu() {} };
    const list = new SlideList(el, hooks, { grid: true });
    list.show(d);
    const id = d.slides[2].id;
    const l = list as unknown as { dragFrom: number[] | null; picked: Set<number>; dropAt: () => unknown; onDrop: (e: unknown) => void };
    // slide 3 dragged past slide 5 while slide 1 is the one showing
    l.dragFrom = [2];
    l.dropAt = () => ({ at: 5, mark: { x: 0, y: 0, vertical: false } });
    l.onDrop({ clientX: 0, clientY: 0, preventDefault() {} });
    expect(d.slides[4].id).toBe(id);
    expect([...l.picked]).toEqual([4]);
    expect(d.index).toBe(4);
  });
});

describe('the slide list', () => {
  it('marks the slide gone to first in a presentation just opened, whatever slide the last one was at', () => {
    const d = deckOf(3), s = shownDeck(d, 1);
    d.go(1);
    s.changed();
    expect(s.list.switched).toHaveBeenCalledTimes(1);
  });

  it('draws the picture of a new presentation again after its first change', () => {
    const s = shownDeck(deckOf(1), -1);
    s.changed();
    expect(s.list.refresh).toHaveBeenCalledTimes(1);
  });
});

describe('the chart pane', () => {
  it('shows the chart as it is on the page after Undo', () => {
    document.body.innerHTML = '<main id="work"></main>';
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    const run = () => { for (let n = 0; frames.length && n < 20; n++) for (const f of frames.splice(0)) f(0); };
    const first = newChartBox('area');
    let now: ChartBox | null = first;
    const b: ChartBinding = { current: () => now, commit: (x) => { now = x; }, remove: () => { now = null; }, undo: noop, redo: noop, closed: noop };
    openChartPane(b);
    run();
    const on = () => document.querySelector<HTMLElement>('#chart-pane .cpane-kinds [aria-checked="true"]')?.dataset.kind;
    expect(on()).toBe('area');
    document.querySelector<HTMLButtonElement>('#chart-pane .cpane-kinds [data-kind="line"]')!.click();
    run();
    expect(on()).toBe('line');
    // Undo on the page (its button, or the page's own key)
    hub.flushChartPaneNow();
    now = first;
    (hub as unknown as { reloadChartPaneNow?: () => void }).reloadChartPaneNow?.();
    run();
    expect(on()).toBe('area');
    closeChartPane();
    vi.unstubAllGlobals();
  });
});

describe('a whole group sized by a corner of its box', () => {
  const pick = (ed: Editor, doc: Doc, id: number) => {
    ed.sel = withGroups(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) });
  };

  it('sizes every member in one step, and one Undo takes it back', () => {
    const { doc, ed, drag } = setup();
    const ids: number[] = [];
    doc.edit('build', () => { for (const x of [0, 100, 200]) ids.push(doc.addShape({ kind: 'geo', geo: 'ellipse', x1: x, y1: 0, x2: x + 50, y2: 50, filled: true, grp: 1 } as Omit<Shape, 'id'>).id); });
    pick(ed, doc, ids[0]);
    const box = () => ids.map((i) => { const s = doc.shapes.get(i)!; return [s.x1, s.y1, s.x2, s.y2]; });
    const se = ed.handles().find((h) => h.which === 'se')!;
    drag(se.at, { x: se.at.x * 2, y: se.at.y * 2 });
    const now = box();
    // the first stays at the corner across; the others move out and grow as much as it
    for (const b of now) expect(b[2] - b[0]).toBeCloseTo(now[0][2] - now[0][0], 3);
    expect(now[0][2] - now[0][0]).toBeGreaterThan(90);
    expect(now[2][0]).toBeGreaterThan(380);
    expect(ed.handles().filter((h) => h.which === 'se')).toHaveLength(1);
    doc.undo();
    expect(box()).toEqual([[0, 0, 50, 50], [100, 0, 150, 50], [200, 0, 250, 50]]);
  });

  it('keeps a structure in proportion, its bonds longer by as much as the group', () => {
    const { doc, ed, drag } = setup();
    const L = doc.style.bondLength;
    let shape = 0;
    doc.edit('build', () => {
      const at = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos(i * Math.PI / 3), L * Math.sin(i * Math.PI / 3), 6, { grp: 1 }).id);
      at.forEach((a, i) => doc.addBond(a, at[(i + 1) % 6], i % 2 ? 1 : 2));
      shape = doc.addShape({ kind: 'geo', geo: 'rect', x1: 60, y1: -20, x2: 120, y2: 20, filled: true, grp: 1 } as Omit<Shape, 'id'>).id;
    });
    pick(ed, doc, shape);
    const se = ed.handles().find((h) => h.which === 'se')!, nw = ed.handles().find((h) => h.which === 'nw')!;
    // (pulled mostly sideways: still in proportion)
    drag(se.at, { x: se.at.x + (se.at.x - nw.at.x), y: se.at.y + 5 });
    const lengths = [...doc.bonds.values()].map((b) => { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); });
    const s = doc.shapes.get(shape)!, k = (s.x2 - s.x1) / 60;
    expect(k).toBeGreaterThan(1.3);
    expect((s.y2 - s.y1) / 40).toBeCloseTo(k, 3);
    for (const l of lengths) expect(l / L).toBeCloseTo(k, 3);
  });

  it('keeps each structure of a table in its cell: columns and rows go with the group', () => {
    for (const out of [1.6, 0.6]) {
      const { doc, ed, drag } = setup();
      const L = doc.style.bondLength, text = (t: string) => ({ runs: [{ text: t }] });
      let id = 0;
      const mols: number[][] = [];
      doc.edit('build', () => {
        id = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 270, y2: 60, grp: 1, table: { cols: [90, 90, 90], rows: [[text('Product'), text('Entry'), text('Yield')], [{ runs: [] }, text('1'), text('35%')], [{ runs: [] }, text('2'), text('90%')]], head: 1, lines: 'acs' } } as Omit<Shape, 'id'>).id;
      });
      const lay = () => { const s = doc.shapes.get(id)!; return { s, l: layoutTable(s.table!, doc.style.captionSize, arialWidth) }; };
      // (ethanol in the last cell of the first row, propane in the one under it)
      for (const [r, c, n] of [[1, 2, 3], [2, 2, 3]]) {
        doc.edit('put', () => {
          const { s, l } = lay(), x = s.x1 + (l.xs[c] + l.xs[c + 1]) / 2, y = s.y1 + (l.ys[r] + l.ys[r + 1]) / 2;
          const at = Array.from({ length: n }, (_, i) => doc.addAtom(x + (i - 1) * L * 0.87, y + (i % 2 ? -L / 4 : L / 4), r === 1 && i === 2 ? 8 : 6, { grp: 1 }).id);
          at.slice(1).forEach((a, i) => doc.addBond(at[i], a));
          mols.push(at);
        });
      }
      const seats = () => mols.map((m) => {
        const { s, l } = lay(), xs = m.map((a) => doc.atoms.get(a)!.x), ys = m.map((a) => doc.atoms.get(a)!.y);
        const x = (Math.min(...xs) + Math.max(...xs)) / 2 - s.x1, y = (Math.min(...ys) + Math.max(...ys)) / 2 - s.y1;
        return [l.ys.findIndex((v) => v > y) - 1, l.xs.findIndex((v) => v > x) - 1];
      });
      expect(seats()).toEqual([[1, 2], [2, 2]]);
      const cols = lay().s.table!.cols;
      pick(ed, doc, id);
      const se = ed.handles().find((h) => h.which === 'se')!, nw = ed.handles().find((h) => h.which === 'nw')!;
      drag(se.at, { x: nw.at.x + (se.at.x - nw.at.x) * out, y: nw.at.y + (se.at.y - nw.at.y) * out });
      const now = lay();
      now.s.table!.cols.forEach((w, i) => expect(w / cols[i]).toBeCloseTo(out, 1));
      expect(now.s.x2 - now.s.x1).toBeCloseTo(now.l.width, 3);
      expect(now.s.y2 - now.s.y1).toBeCloseTo(now.l.height, 3);
      expect(seats()).toEqual([[1, 2], [2, 2]]);
      doc.undo();
      expect(lay().s.table!.cols).toEqual(cols);
    }
  });

  it('takes along what was drawn on to its structure, so a Z double bond stays Z', () => {
    for (const older of [false, true]) {
      const { doc, ed, drag } = setup();
      const at: number[] = [];
      let shape = 0;
      doc.edit('build', () => {
        for (const [x, y] of [[0, 0], [12, -7], [26, -7]]) at.push(doc.addAtom(x, y, 6, { grp: 1 }).id);
        doc.addBond(at[0], at[1]); doc.addBond(at[1], at[2], 2);
        shape = doc.addShape({ kind: 'geo', geo: 'rect', x1: 80, y1: -20, x2: 140, y2: 20, filled: true, grp: 1 } as Omit<Shape, 'id'>).id;
      });
      doc.edit('extend', () => { const f = doc.addAtom(38, 0, 9); at.push(f.id); doc.addBond(at[2], f.id); });
      expect(doc.atoms.get(at[3])!.grp).toBe(1);
      // (as a file saved before kept it: the atom drawn on has no group)
      if (older) { doc.edit('older', () => doc.updateAtom(at[3], { grp: undefined })); expect(doc.atoms.get(at[3])!.grp).toBeUndefined(); }
      const len = () => { const p = doc.atoms.get(at[2])!, q = doc.atoms.get(at[3])!; return Math.hypot(p.x - q.x, p.y - q.y); };
      const was = len();
      pick(ed, doc, shape);
      const se = ed.handles().find((h) => h.which === 'se')!, nw = ed.handles().find((h) => h.which === 'nw')!;
      drag(se.at, { x: (se.at.x + nw.at.x) / 2, y: (se.at.y + nw.at.y) / 2 });
      const s = doc.shapes.get(shape)!, k = (s.x2 - s.x1) / 60;
      expect(k).toBeLessThan(0.7);
      expect(len() / was).toBeCloseTo(k, 3);
    }
  });

  it('lets go of an arrow\'s end on a shape outside the group, as moving the group does', () => {
    const { doc, ed, drag } = setup();
    let shape = 0, arrow = 0, outside = 0;
    doc.edit('build', () => {
      shape = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 40, y2: 40, filled: true, grp: 1 } as Omit<Shape, 'id'>).id;
      outside = doc.addShape({ kind: 'geo', geo: 'rect', x1: 200, y1: 0, x2: 240, y2: 40, filled: true } as Omit<Shape, 'id'>).id;
      arrow = doc.addArrow({ tail: { x: 40, y: 20 }, head: { x: 200, y: 20 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 3, grp: 1, from: { shape, port: 1 }, to: { shape: outside, port: 3 } }).id;
    });
    pick(ed, doc, shape);
    ed.sel.arrows.add(arrow);
    const se = ed.handles().find((h) => h.which === 'se')!;
    drag(se.at, { x: se.at.x + 100, y: se.at.y + 40 });
    const r = doc.arrows.get(arrow)!;
    expect(r.from?.shape).toBe(shape);
    expect(r.to).toBeUndefined();
  });

  it('a structure pasted with only some of its atoms in a group keeps it so, until a bond joins it to another group', () => {
    const { doc } = setup();
    const ids: number[] = [];
    doc.edit('paste', () => { ids.push(doc.addAtom(0, 0, 6, { grp: 4 }).id, doc.addAtom(14, 0, 6).id); doc.addBond(ids[0], ids[1]); });
    expect(doc.atoms.get(ids[1])!.grp).toBeUndefined();
    doc.edit('other', () => { ids.push(doc.addAtom(28, 0, 6, { grp: 5 }).id); });
    doc.edit('join', () => { doc.addBond(ids[1], ids[2]); });
    // (a bond drawn to its atom in no group joins the two groups on its sides, as one between them does: coordinators #2337)
    expect(ids.map((i) => doc.atoms.get(i)!.grp)).toEqual([5, 5, 5]);
  });
});

describe('the text bar along the top of the drawing', () => {
  it('is put beside a floating toolbox, not under it', () => {
    const host = document.createElement('div'), box = document.createElement('div');
    box.className = 'toolbox floating';
    document.body.append(host, box);
    Object.defineProperty(host, 'clientWidth', { value: 1000 });
    const rect = (x: number, w: number, h: number) => () => ({ left: x, top: 0, right: x + w, bottom: h, width: w, height: h, x, y: 0 }) as DOMRect;
    host.getBoundingClientRect = rect(0, 1000, 600);
    box.getBoundingClientRect = rect(6, 64, 300);
    const was = CaptionEditor.barPlace;
    CaptionEditor.barPlace = 'docked';
    try {
      const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: noop };
      const ed = new CaptionEditor(h, { x: 200, y: 200 }, { runs: [{ text: 'ab' }] }, {}, noop);
      ed.place();
      const bar = (ed as unknown as { bar: HTMLElement }).bar;
      expect(parseFloat(bar.style.left)).toBeGreaterThanOrEqual(70);
    } finally { CaptionEditor.barPlace = was; }
  });
});

describe('copying from a document to a slide or canvas', () => {
  it('says that a structure in the copied text was not pasted', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const c = new Doc();
    c.edit('build', () => { c.addAtom(0, 0, 6); });
    const { f, ta } = await docMode({ runs: [{ text: 'Compound ' }, objectRun(1, {}), { text: ' was made.' }], paras: [{}], objects: { 1: { kind: 'drawing', contents: c.contents() } } as never });
    f.ed.select(0, f.ed.text.length);
    let html = '';
    const e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (t: string, v: string) => { if (t === 'text/html') html = v; }, getData: () => '' } });
    ta.dispatchEvent(e);
    expect(html).toContain('was made.');
    const note = (await import('../src/text/html') as Record<string, unknown>).leftOutNote as ((h: string) => string) | undefined;
    expect(note?.(html)).toMatch(/^Not pasted: 1 structure /);
    // (what other programs copy says nothing)
    expect(note?.('<p>Compound was made.</p>')).toBe('');
    // (and the canvas and slides' paste gives the note)
    expect(slice('async function pasteText(', '\n}\n')).toContain('leftOutNote(html)');
  }, 60000);

  it('keeps the empty rows of a table made here, and still drops the ones Excel adds', () => {
    const t = emptyTable(4, 3);
    t.rows[0][0] = { runs: [{ text: 'Entry' }] };
    const html = tableHtml(t);
    expect(pastedTable(html, null)).toHaveLength(4);
    expect(pastedTable('<table><tr><td>a</td><td>b</td></tr><tr><td></td><td></td></tr></table>', null)).toHaveLength(1);
  });
});

describe('pasting the same thing again', () => {
  it('never puts one copy exactly on another on a full slide', () => {
    const { doc, ed } = setup();
    const page = { w: 320, h: 180 };
    const copy = () => {
      let id = 0;
      doc.edit('Paste', () => { id = doc.addShape({ kind: 'geo', geo: 'rect', x1: 60, y1: 40, x2: 260, y2: 140, filled: true } as Omit<Shape, 'id'>).id; ed.selectOnly({ kind: 'shape', id }); ed.placeClear(page); });
      const s = doc.shapes.get(id)!;
      return `${s.x1},${s.y1}`;
    };
    expect(new Set([copy(), copy(), copy()]).size).toBe(3);
  });

  it('nor a copy of a group, told by the box round all of it', () => {
    const { doc, ed } = setup();
    const page = { w: 320, h: 180 };
    doc.edit('slide', () => { doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 320, y2: 180, filled: true } as Omit<Shape, 'id'>); });
    const copy = (grp: number) => {
      let ids: number[] = [];
      doc.edit('Paste', () => {
        ids = [100, 160].map((x) => doc.addShape({ kind: 'geo', geo: 'rect', x1: x, y1: 60, x2: x + 40, y2: 100, filled: true, grp } as Omit<Shape, 'id'>).id);
        ed.sel = withGroups(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids) });
        ed.placeClear(page);
      });
      const s = doc.shapes.get(ids[0])!;
      return `${s.x1},${s.y1}`;
    };
    expect(new Set([copy(1), copy(2), copy(3)]).size).toBe(3);
  });
});

describe('the flowchart templates', () => {
  const flows = DESIGN_TEMPLATES.filter((t) => t.category === 'flowchart');
  const filled = (id: string) => { const doc = new Doc(); doc.edit('build', () => fillTemplate(doc, flows.find((t) => t.id === id)!)); return doc; };

  it('no arrow turns back through a decision diamond', () => {
    for (const t of flows) {
      const doc = filled(t.id);
      for (const r of doc.arrows.values()) {
        const route = r.elbow ? elbowRoute(r) : [r.tail, r.head];
        for (const s of doc.shapes.values()) {
          if (s.geo !== 'fcDecision') continue;
          const cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2;
          for (let i = 1; i < route.length; i++) for (let k = 0; k <= 40; k++) {
            const x = route[i - 1].x + (route[i].x - route[i - 1].x) * k / 40, y = route[i - 1].y + (route[i].y - route[i - 1].y) * k / 40;
            // (inside a diamond: the shares of the way out to its corners come to less than 1)
            expect(Math.abs(x - cx) / ((s.x2 - s.x1) / 2) + Math.abs(y - cy) / ((s.y2 - s.y1) / 2), `${t.id} at ${x},${y}`).toBeGreaterThan(0.99);
          }
        }
      }
    }
  });

  it('no Yes or No is printed over a box edge or an arrow', () => {
    for (const t of flows) {
      const doc = filled(t.id), shapes = [...doc.shapes.values()];
      const word = (s: Shape) => s.text?.runs.map((r) => r.text).join('') ?? '';
      for (const s of shapes.filter((x) => word(x) === 'Yes' || word(x) === 'No')) {
        // the letters themselves: 11-point bold in the middle of their box
        const w = arialWidth(word(s), 11, true) / 2, cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2;
        const b = { x1: cx - w, y1: cy - 5, x2: cx + w, y2: cy + 5 }, where = `${t.id}: ${word(s)} at ${s.x1},${s.y1}`;
        const over = (x: number, y: number) => x > b.x1 && x < b.x2 && y > b.y1 && y < b.y2;
        for (const o of shapes) if (o !== s && word(o) !== 'Yes' && word(o) !== 'No' && o.geo !== 'fcDecision') expect(o.x1 < b.x2 && o.x2 > b.x1 && o.y1 < b.y2 && o.y2 > b.y1, where).toBe(false);
        for (const r of doc.arrows.values()) {
          const route = r.elbow ? elbowRoute(r) : [r.tail, r.head];
          for (let i = 1; i < route.length; i++) for (let k = 0; k <= 200; k++) expect(over(route[i - 1].x + (route[i].x - route[i - 1].x) * k / 200, route[i - 1].y + (route[i].y - route[i - 1].y) * k / 200), where).toBe(false);
        }
      }
    }
  });
});

describe("a new table's heading row", () => {
  const styled = (): TableData => ({ ...emptyTable(2, 2), head: 1, style: 'pp-medium2-1' });

  it('is typed in the white and bold of its style', () => {
    const { doc, ed } = setup();
    let id = 0;
    doc.edit('build', () => { id = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 200, y2: 60, table: styled() } as Omit<Shape, 'id'>).id; });
    ed.editTable(id, { r: 0, c: 0 });
    const typing = (ed as unknown as { captionEd: CaptionEditor }).captionEd.ed.typingStyle();
    expect(typing.color?.toLowerCase()).toBe('#ffffff');
    expect(typing.bold).toBe(true);
  });

  it('leaves its color to the style in a PowerPoint file, not black', async () => {
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };
    const t = styled();
    t.rows[0][0] = { runs: [{ text: 'Entry' }] };
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    const lay = layoutTable(t, doc.style.captionSize, (s, size) => arialWidth(s, size));
    doc.edit('table', () => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 100 + lay.width, y2: 120 + lay.height, table: t }); });
    const xml = strFromU8(unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts))['ppt/slides/slide1.xml']);
    const run = /<a:r>(?:(?!<\/a:r>).)*Entry/.exec(xml)![0];
    expect(run).toContain('<a:rPr');
    expect(run).not.toContain('<a:solidFill>');
  });
});

describe('a bevel', () => {
  it('shades the edges only, with no line across the flat face', () => {
    const polys = [[{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }]];
    const { over } = shapeFx({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 200, y2: 120, bevel: { kind: 'circle', w: 10 } } as never, polys, '#4472c4');
    expect(over.length).toBeGreaterThan(4);
    // no edge of any band passes over the face inside the bevel
    for (const p of over) for (const ring of p.region) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      for (let k = 0; k <= 50; k++) {
        const x = a.x + (b.x - a.x) * k / 50, y = a.y + (b.y - a.y) * k / 50;
        expect(x > 10.5 && x < 189.5 && y > 10.5 && y < 109.5, `${x},${y}`).toBe(false);
      }
    });
  });
});

describe('Presenter View ▸ action buttons', () => {
  /** Presenter View running for a deck, with every message to the audience's window kept. */
  async function presenting(d: Deck) {
    vi.stubGlobal('open', () => null);
    const pv = new PresenterView();
    await pv.start(d);
    const sent: { kind: string; view?: unknown; i?: number }[] = [];
    const inner = pv as unknown as { link: { send: (m: never) => void }; actions: { follow: (l: string) => void }; player: Player };
    inner.link = { send: (m: never) => { sent.push(m); }, close: noop } as never;
    return { pv, sent, inner };
  }

  it('a Slide Picker button shows every slide, and the audience goes to the one picked', async () => {
    const { pv, sent, inner } = await presenting(deckOf(3));
    inner.actions.follow('#grid');
    const tiles = document.querySelectorAll<HTMLButtonElement>('.presenter-view .show-grid-slide');
    expect(tiles).toHaveLength(3);
    tiles[2].click();
    expect(inner.player.i).toBe(2);
    expect(sent).toContainEqual({ kind: 'go', i: 2 });
    expect(document.querySelector('.show-grid')).toBeNull();
    pv.stop();
  });

  it('a Look Around button moves the audience with the presenter, and Esc brings both back', async () => {
    const d = deckOf(1);
    d.addCanvasSlide();
    d.go(1);
    const { pv, sent, inner } = await presenting(d);
    inner.player.show(1);
    inner.player.resize(800, 450, 1);
    inner.actions.follow('#look');
    inner.player.zoomAt(2);
    const views = sent.filter((m) => m.kind === 'look');
    const view = inner.player.freeView!;
    expect(views[views.length - 1]?.view).toEqual(view);
    // the audience's window shows the same part of the canvas
    const c = document.createElement('canvas'), p = new Player(c, d);
    p.resize(1600, 900, 1);
    p.show(1);
    (p as unknown as { lookAt: (v: unknown) => void }).lookAt(view);
    expect(p.freeView!.x1).toBeCloseTo(view.x1, 3);
    expect(p.freeView!.x2).toBeCloseTo(view.x2, 3);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sent[sent.length - 1]).toEqual({ kind: 'look', view: null });
    expect(pv.running).toBe(true);
    pv.stop();
  });
});
