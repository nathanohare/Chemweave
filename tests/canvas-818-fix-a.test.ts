// @vitest-environment jsdom
//
// Review fixes for batch #818: double taps on lists drawn again under the finger, the Smart Scheme
// field's own Redo after the drawing's history moved, drags started only by the main button (and
// a drag the browser calls off saving nothing), the hover after what it named was deleted, a
// freeform being drawn when the drawing goes away, and the watch on an opened text file.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no disk here'); } }));

import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { installTouchUi } from '../src/ui/touch-ui';
import { RichField } from '../src/ui/rich-field';
import { GuideWindow } from '../src/ui/guide-window';
import { SymbolWindow } from '../src/ui/symbol-window';
import { openChartPane, closeChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { SiMode } from '../src/ui/si-mode';
import { Deck } from '../src/deck/deck';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { newDocument } from '../src/document/document';
import { TEXT_OBJECT_FILE, WATCH_EVERY_MS, watchObjectFile } from '../src/ui/watch-object-file';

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
// (jsdom has no pointer capture)
(Element.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture ??= () => {};
(HTMLDialogElement.prototype as unknown as { show: () => void }).show = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (o: unknown): any => o;

function editor(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return { doc, ed, r };
}

/** A mouse-like pointer event with these fields (jsdom's PointerEvent leaves some out). */
function ptr(type: string, o: { x?: number; y?: number; button?: number; buttons?: number; ctrlKey?: boolean; id?: number; touch?: boolean; primary?: boolean; at?: number } = {}): PointerEvent {
  const e = new PointerEvent(type, {
    clientX: o.x ?? 0, clientY: o.y ?? 0, button: o.button ?? 0, buttons: o.buttons ?? 0, ctrlKey: o.ctrlKey ?? false,
    pointerId: o.id ?? 1, pointerType: o.touch ? 'touch' : 'mouse', isPrimary: o.primary ?? true, bubbles: true, cancelable: true,
  });
  if (o.at !== undefined) Object.defineProperty(e, 'timeStamp', { value: o.at });
  return e;
}

/** Pretend to be on a Mac (or not) for what follows. */
function onMac(mac: boolean): void {
  Object.defineProperty(navigator, 'platform', { value: mac ? 'MacIntel' : 'Linux x86_64', configurable: true });
}

// ------------------------------------------------------------------ Touch Mode double tap

describe('double tap in Touch Mode (batch #818 review)', () => {
  let id = 100;
  /** A finger's tap on `el` at time `at` (ms). */
  const tap = (el: Element, at: number, x = 50, y = 50) => {
    id++;
    el.dispatchEvent(ptr('pointerdown', { x, y, id, touch: true, at }));
    el.dispatchEvent(ptr('pointerup', { x, y, id, touch: true, at: at + 40 }));
  };
  const doubles = (el: Element) => { const got: Element[] = []; el.addEventListener('dblclick', (e) => got.push(e.target as Element)); return got; };

  beforeAll(() => {
    vi.useFakeTimers();
    (document as unknown as { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
    const host = document.createElement('div');
    document.body.append(host);
    installTouchUi({ canvasHost: host, keypad: () => true, command: () => {}, say: () => {} }, 'on');
  });
  afterAll(() => vi.useRealTimers());

  it('makes a double-click when the first tap drew the list again under the finger', () => {
    const list = document.createElement('ul');
    list.innerHTML = '<li>Name1</li><li>Name2</li>';
    document.body.append(list);
    const got = doubles(list);
    const first = list.children[0];
    tap(first, 10_000);
    // (the Name Manager draws its rows again when one is clicked)
    list.innerHTML = '<li>Name1</li><li>Name2</li>';
    const again = list.children[0];
    tap(again, 10_200);
    vi.advanceTimersByTime(100);
    expect(got).toEqual([again]);
    list.remove();
  });

  it('makes a double-click for two taps on different parts of the same row', () => {
    const list = document.createElement('ul');
    list.innerHTML = '<li><span class="a">Name1</span> <span class="b">=Sheet1!A1</span></li>';
    document.body.append(list);
    const got = doubles(list);
    tap(list.querySelector('.a')!, 20_000);
    tap(list.querySelector('.b')!, 20_200, 56, 50);
    vi.advanceTimersByTime(100);
    expect(got.length).toBe(1);
    list.remove();
  });

  it('makes none for two taps on two different buttons', () => {
    const bar = document.createElement('div');
    bar.innerHTML = '<button>A</button><button>B</button>';
    document.body.append(bar);
    const got = doubles(bar);
    tap(bar.children[0], 30_000);
    tap(bar.children[1], 30_200, 56, 50);
    vi.advanceTimersByTime(100);
    expect(got).toEqual([]);
    bar.remove();
  });

  it('is not ended by another finger the browser calls off between the two taps', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const got = doubles(el);
    tap(el, 40_000);
    // a second finger rests and is taken over by the browser (pinch): the first finger's taps go on
    window.dispatchEvent(ptr('pointercancel', { id: 999, touch: true, primary: false, at: 40_100 }));
    tap(el, 40_200);
    vi.advanceTimersByTime(100);
    expect(got).toEqual([el]);
    el.remove();
  });
});

// ------------------------------------------------------------------ Smart Scheme field: Redo

describe('Smart Scheme field: Redo after the drawing’s history moved (batch #818 review)', () => {
  function make(text: string) {
    const history: boolean[] = [];
    const f = new RichField([{ text }], { placeholder: 'Species', label: 'Species 1', chem: () => false, done: () => {}, history: (redo) => history.push(redo) });
    document.body.replaceChildren(f.el);
    f.el.focus();
    return { f, history };
  }
  const input = (f: RichField, data: string) => f.el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, cancelable: true, bubbles: true }));
  const key = (f: RichField, k: string) => f.el.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, cancelable: true, bubbles: true }));

  it('Ctrl+Y after the drawing’s Undo is the drawing’s Redo, not the field’s old typing', () => {
    const { f, history } = make('A');
    f.select(1);
    input(f, 'b');
    key(f, 'z'); // the field's own: back to "A"
    key(f, 'z'); // nothing more in the field: the drawing's Undo
    expect(history).toEqual([false]);
    key(f, 'y');
    expect(f.text()).toBe('A');
    expect(history).toEqual([false, true]);
  });

  it('Ctrl+Y after leaving and coming back to the field doesn’t bring back text taken back before', () => {
    const { f, history } = make('A');
    f.select(1);
    input(f, 'b');
    key(f, 'z');
    expect(f.text()).toBe('A');
    f.el.blur();
    f.el.focus();
    key(f, 'y');
    expect(f.text()).toBe('A');
    expect(history).toEqual([true]);
  });
});

// ------------------------------------------------------------------ drags: main button only, called off saves nothing

describe('window and pane drags (batch #818 review)', () => {
  const rect = (left: number, top: number, w: number, h: number) => () => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) });

  it('Help window: a right-click on the title does not carry the window along', () => {
    onMac(false);
    const gw = new GuideWindow(() => {});
    const el = document.createElement('div'), head = document.createElement('div');
    el.append(head);
    document.body.replaceChildren(el);
    el.getBoundingClientRect = rect(100, 100, 300, 300);
    priv(gw).wireDrag(head, el);
    head.dispatchEvent(ptr('pointerdown', { x: 120, y: 110, button: 2, buttons: 2 }));
    head.dispatchEvent(ptr('pointermove', { x: 220, y: 210, buttons: 2 }));
    expect(el.style.left).toBe('');
  });

  it('Help window: a drag the browser calls off lets go of the window', () => {
    onMac(false);
    const gw = new GuideWindow(() => {});
    const el = document.createElement('div'), head = document.createElement('div');
    el.append(head);
    document.body.replaceChildren(el);
    el.getBoundingClientRect = rect(100, 100, 300, 300);
    priv(gw).wireDrag(head, el);
    head.dispatchEvent(ptr('pointerdown', { x: 120, y: 110, buttons: 1 }));
    head.dispatchEvent(ptr('pointermove', { x: 220, y: 210, buttons: 1 }));
    expect(el.style.left).toBe('200px');
    head.dispatchEvent(ptr('pointercancel'));
    head.dispatchEvent(ptr('pointermove', { x: 400, y: 400, buttons: 1 }));
    expect(el.style.left).toBe('200px');
  });

  it('Symbol window: Control-click on a Mac (its right-click) does not carry the window along', () => {
    onMac(true);
    try {
      const w = new SymbolWindow({ insert: () => true, recent: () => [], used: () => {} });
      document.body.replaceChildren();
      w.open();
      w.d.getBoundingClientRect = rect(100, 100, 200, 200);
      const title = w.d.querySelector('h2')!;
      title.dispatchEvent(ptr('pointerdown', { x: 120, y: 110, ctrlKey: true, buttons: 1 }));
      window.dispatchEvent(ptr('pointermove', { x: 220, y: 210 }));
      expect(w.d.style.left).toBe('');
      w.close();
    } finally { onMac(false); }
  });

  it('a press counts for a drag with the main button only, and not as Control-click on a Mac', async () => {
    // (loaded here, not at the top: on code without it, only this test fails)
    const at = '../src/ui/drag-press';
    const { dragPress } = await import(/* @vite-ignore */ at) as typeof import('../src/ui/drag-press');
    expect(dragPress(new MouseEvent('pointerdown', { button: 0 }), false)).toBe(true);
    expect(dragPress(new MouseEvent('pointerdown', { button: 2 }), false)).toBe(false);
    expect(dragPress(new MouseEvent('pointerdown', { button: 1 }), false)).toBe(false);
    expect(dragPress(new MouseEvent('pointerdown', { button: 0, ctrlKey: true }), true)).toBe(false);
    // (elsewhere Ctrl+drag is a drag)
    expect(dragPress(new MouseEvent('pointerdown', { button: 0, ctrlKey: true }), false)).toBe(true);
  });

  describe('Chart Data pane edge', () => {
    let pane: HTMLElement, grip: HTMLElement;
    const open = () => {
      localStorage.removeItem('chart.paneWidth');
      vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
      document.body.innerHTML = '<main id="work"></main>';
      let now: ChartBox | null = newChartBox('column');
      const b: ChartBinding = {
        current: () => now,
        commit: (x) => { now = sizedBox(x, x.chart.w, x.chart.h); },
        remove: () => { now = null; },
        undo: () => {}, redo: () => {}, closed: () => {},
      };
      openChartPane(b, () => {});
      pane = document.getElementById('chart-pane')!;
      grip = pane.querySelector<HTMLElement>('.cpane-grip')!;
      pane.getBoundingClientRect = rect(600, 0, 400, 700);
    };
    const done = () => { closeChartPane(); vi.unstubAllGlobals(); };

    it('is not moved by a right-click', () => {
      onMac(false);
      open();
      try {
        const was = pane.style.getPropertyValue('--cpane-w');
        grip.dispatchEvent(ptr('pointerdown', { x: 600, button: 2, buttons: 2 }));
        grip.dispatchEvent(ptr('pointermove', { x: 400, buttons: 2 }));
        expect(pane.style.getPropertyValue('--cpane-w')).toBe(was);
      } finally { done(); }
    });

    it('keeps its width, and saves none, when the browser calls the drag off', () => {
      onMac(false);
      open();
      try {
        const was = pane.style.getPropertyValue('--cpane-w');
        grip.dispatchEvent(ptr('pointerdown', { x: 600, buttons: 1 }));
        grip.dispatchEvent(ptr('pointermove', { x: 400, buttons: 1 }));
        expect(pane.style.getPropertyValue('--cpane-w')).toBe('600px');
        grip.dispatchEvent(ptr('pointercancel'));
        expect(pane.style.getPropertyValue('--cpane-w')).toBe(was);
        expect(localStorage.getItem('chart.paneWidth')).toBeNull();
      } finally { done(); }
    });
  });

  describe('SI project list edge', () => {
    const grip = () => {
      localStorage.removeItem('si.treeWidth');
      const pane = document.createElement('div');
      document.body.replaceChildren(pane);
      pane.getBoundingClientRect = rect(0, 0, 1000, 700);
      // (the list itself is the left-hand 260 px of the pane: a drag measures from its left edge)
      const tree = document.createElement('div');
      tree.className = 'si-tree';
      tree.getBoundingClientRect = rect(0, 0, 260, 700);
      pane.append(tree);
      const g: HTMLElement = priv(SiMode.prototype).treeGrip.call({ pane, tree, live: { view: null } });
      pane.append(g);
      return { pane, g };
    };

    it('is not moved by a right-click', () => {
      onMac(false);
      const { pane, g } = grip();
      g.dispatchEvent(ptr('pointerdown', { x: 250, button: 2, buttons: 2 }));
      g.dispatchEvent(ptr('pointermove', { x: 400, buttons: 2 }));
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('');
    });

    it('keeps its width, and saves none, when the browser calls the drag off', () => {
      onMac(false);
      const { pane, g } = grip();
      g.dispatchEvent(ptr('pointerdown', { x: 250, buttons: 1 }));
      g.dispatchEvent(ptr('pointermove', { x: 400, buttons: 1 }));
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('400px');
      g.dispatchEvent(ptr('pointercancel'));
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('');
      expect(localStorage.getItem('si.treeWidth')).toBeNull();
    });

    it('takes a touch drag, instead of letting it scroll the page away', () => {
      onMac(false);
      const { g } = grip();
      expect(g.style.touchAction).toBe('none');
      // (and it is not drawn as if it were being dragged before anyone has touched it)
      expect(g.classList.contains('on')).toBe(false);
    });

    it('is drawn where the list ends, with the Reviewing Pane open', () => {
      const css = readFileSync(join(__dirname, '..', 'src', 'app.css'), 'utf8');
      const value = (line: string, name: string): string => {
        const at = css.split('\n').find((l) => l.startsWith(line)) ?? '';
        const from = at.indexOf(`${name}:`);
        return from < 0 ? '' : at.slice(from + name.length + 1, at.indexOf(';', from)).trim();
      };
      // (the pane keeps the Reviewing Pane's width as padding, which the list's own width is measured inside)
      expect(value('#si-pane.si-reviewing {', 'padding-right')).toBe('var(--si-review-pad)');
      expect(value('#si-pane.si-reviewing {', '--si-review-pad')).toBe('min(var(--si-review-w, 320px), 40%)');
      // (the grip is placed against the pane itself, padding and all, so its own width says the same as the
      // list's only when the padding is taken off: without that it is drawn over the page)
      for (const [line, tree] of [['.si-tree-grip {', '#si-pane {'], ['#si-pane.si-live-off > .si-tree-grip {', '#si-pane.si-live-off {']] as const) {
        const left = value(line, 'left');
        expect(left).toContain('var(--si-review-pad, 0px)');
        expect(`calc(${value(tree, '--si-tree').replace('100%', '100% - var(--si-review-pad, 0px)')} - 3px)`).toBe(left);
      }
    });

    it('moves by the arrow keys, with Home for the usual width and End for the widest it goes', () => {
      onMac(false);
      const { pane, g } = grip();
      expect([g.tabIndex, g.getAttribute('role'), g.getAttribute('aria-valuemin')]).toEqual([0, 'separator', '160']);
      const press = (key: string): void => { g.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); g.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); };
      // (the list is to the left of its edge, so the right arrow makes it wider)
      press('ArrowRight');
      expect([pane.style.getPropertyValue('--si-tree-w'), localStorage.getItem('si.treeWidth')]).toEqual(['276px', '276px']);
      press('PageUp');
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('212px');
      press('End');
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('640px');
      press('Home');
      expect(pane.style.getPropertyValue('--si-tree-w')).toBe('');
    });
  });
});

// ------------------------------------------------------------------ the hover after what it named was deleted

describe('the pointer’s hover after what it was over was deleted (batch #818 review)', () => {
  function built() {
    const doc = new Doc();
    const ids = doc.edit('Build', () => {
      const a = doc.addAtom(0, 0).id, b = doc.addAtom(14.4, 0).id, c = doc.addAtom(28.8, 0).id;
      const ab = doc.addBond(a, b).id, bc = doc.addBond(b, c).id;
      return { a, b, c, ab, bc };
    });
    return { doc, ...ids, ...editor(doc) };
  }

  it('Enter with a selection puts the keyboard highlight on it when the hovered bond is gone', () => {
    const { doc, ed, a, b, bc } = built();
    // the pointer was last over the bond b–c; then it is deleted by a key
    priv(ed).hover = { kind: 'bond', id: bc };
    doc.edit('Delete', () => doc.removeBond(bc));
    ed.selectOnly({ kind: 'atom', id: a });
    priv(ed).sel.atoms.add(b);
    priv(ed).onKey(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', cancelable: true }));
    expect(ed.hotspot()?.kind).toBe('atom');
  });

  it('shows no modifier hints for a hovered bond that is gone', () => {
    const { doc, ed, ab } = built();
    priv(ed).hover = { kind: 'bond', id: ab };
    expect(priv(ed).hintState().over).toBe('bond');
    doc.edit('Delete', () => doc.removeBond(ab));
    expect(priv(ed).hintState().over).toBeNull();
  });
});

// ------------------------------------------------------------------ a freeform being drawn when the drawing goes away

describe('a freeform being drawn when the drawing goes away (batch #818 review)', () => {
  it('is dropped, with no step, by dropUnfinished (Undo or Redo going to another slide)', () => {
    const { doc, ed, r } = editor();
    ed.setTool('shape-freeform');
    const click = (p: { x: number; y: number }) => {
      const s = r.toScreen(p);
      r.overlay.dispatchEvent(ptr('pointermove', { x: s.x, y: s.y }));
      r.overlay.dispatchEvent(ptr('pointerdown', { x: s.x, y: s.y, buttons: 1 }));
      r.overlay.dispatchEvent(ptr('pointerup', { x: s.x, y: s.y }));
    };
    click({ x: 0, y: 0 }); click({ x: 40, y: 0 }); click({ x: 40, y: 40 });
    expect(priv(ed).pen?.at.length).toBe(3);
    const before = doc.undoLabels().length;
    ed.dropUnfinished();
    expect(priv(ed).pen).toBeNull();
    expect(doc.shapes.size).toBe(0);
    expect(doc.undoLabels().length).toBe(before);
  });

  it('the slides tell their leave hook that Undo or Redo is moving to another slide', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.host.edit('Atom', () => d.host.addAtom(0, 0));
    d.go(0);
    const seen: boolean[] = [];
    d.onLeave = () => { seen.push(d.inHistory); };
    expect(d.undo()).toBe(true);
    expect(d.index).toBe(1);
    expect(d.redo()).toBe(true);
    d.go(0);
    expect(seen).toEqual([true, false]);
    expect(d.inHistory).toBe(false);
  });

  it('a split screen’s drawing beside a document is finished before it goes out of the app’s document', () => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    };
    const host = new Doc();
    // what the app does for a freeform still being drawn: it ends, as a shape, in the drawing it was drawn on
    (hooks as unknown as Record<string, unknown>).paneLeave = () => { host.edit('Freeform', () => host.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, color: '#000', width: 1 } as never)); };
    const ws = new Workspace(host, hooks);
    const d = ws.active;
    host.edit('draw', () => host.addAtom(0, 0));
    ws.noteChange();
    const w = ws.newDocument();
    ws.setSplit({ left: w, right: d });
    expect(ws.pane).toBe(d);
    ws.setSplit(null);
    expect(ws.docOf(d).shapes.size).toBe(1);
  });
});

// ------------------------------------------------------------------ the watch on an opened text file

describe('the watch on an opened text file (batch #818 review)', () => {
  it('counts only kinds it opens as text files', () => {
    for (const n of ['a.tsv', 'run.log', 'README.md']) expect(TEXT_OBJECT_FILE.test(n), n).toBe(false);
    expect(TEXT_OBJECT_FILE.test('a.txt') && TEXT_OBJECT_FILE.test('b.csv')).toBe(true);
  });

  it('takes an emptied text file only once it has stayed empty for three looks', async () => {
    vi.useFakeTimers();
    try {
      const got: number[] = [];
      // the editor empties the file, then writes it again after four seconds
      let stamp = 'empty', bytes = new Uint8Array(0);
      watchObjectFile({ stamp: async () => stamp, read: async () => bytes, changed: (b) => got.push(b.length), alive: () => true, emptyOk: true }, 'old');
      await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS * 2 + 10);
      expect(got).toEqual([]);
      stamp = 'written'; bytes = new Uint8Array([65, 66]);
      await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS * 2 + 10);
      expect(got).toEqual([2]);
      // emptied for good: taken after three looks
      stamp = 'emptied'; bytes = new Uint8Array(0);
      await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS * 2 + 10);
      expect(got).toEqual([2]);
      await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS);
      expect(got).toEqual([2, 0]);
    } finally { vi.clearAllTimers(); vi.useRealTimers(); }
  });
});
