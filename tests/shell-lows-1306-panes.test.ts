// @vitest-environment jsdom
//
// Windows that stay open beside the work end above the status bar (UI style guide S100), wherever they
// are dragged and when the bar comes or goes (Read Mode), and Insert ▸ Symbol's Up and Down keys
// (coordinators #1306). jsdom lays nothing out, so each window's box and the bar's are given here; the
// same windows were also looked at in a real browser.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatBox } from '../src/ui/float-box';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { sampleSpectrumData, SpectrumWindow } from '../src/ui/nmr-spectrum';
import { GuideWindow } from '../src/ui/guide-window';
import { DiagramPane } from '../src/ui/diagram-pane';
import { CompareCard } from '../src/ui/doc-compare-card';
import { setOffScreen } from '../src/ui/modal-guard';
import { ToolWindow } from '../src/ui/tool-window';
import { SymbolWindow } from '../src/ui/symbol-window';
import { PeriodicTable } from '../src/ui/periodic-table';
import { LigandLibraryWindow } from '../src/ui/ligand-library';
import { KnowledgeBaseWindow } from '../src/ui/knowledge-base';
import { ENERGY_DEFAULTS, putEnergy } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import type { FromPicture } from '../src/document/document';

const BAR = 27;
let barShown = true;
/** What a ResizeObserver on the status bar would call. */
let barChanged: (() => void)[] = [];
class RO {
  constructor(private f: () => void) {}
  observe(el: Element) { if (el.id === 'status') barChanged.push(this.f); }
  unobserve() {}
  disconnect() { barChanged = barChanged.filter((f) => f !== this.f); }
}
vi.stubGlobal('ResizeObserver', RO);
(Element.prototype as { scrollIntoView?: () => void }).scrollIntoView ??= () => {};
HTMLDialogElement.prototype.show = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect;
const foot = () => window.innerHeight - (barShown ? BAR : 0);
/** Give a window a box: `w` × `h`, no taller than its max-height, at its left and top. */
function laidOut(el: HTMLElement, w: number, h: number, x = 100, y = 70): void {
  const tall = () => Math.min(h, parseFloat(el.style.maxHeight) || Infinity);
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => w });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: tall });
  const at = (s: string, or: number) => (Number.isNaN(parseFloat(s)) ? or : parseFloat(s));
  el.getBoundingClientRect = () => rect(at(el.style.left, x), at(el.style.top, y), w, tall());
}
const bottom = (el: HTMLElement) => el.getBoundingClientRect().bottom;
/** The most of the window its place and limits allow, whatever is in it or however it is sized. */
const reach = (el: HTMLElement) => (el.style.top ? parseFloat(el.style.top) : el.getBoundingClientRect().top) + parseFloat(el.style.maxHeight);

const ptr = (type: string, x: number, y: number) => Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 1, pointerType: 'mouse' });
function dragTo(handle: HTMLElement, y: number, on: EventTarget = handle): void {
  (handle as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {};
  (handle as unknown as { releasePointerCapture: () => void }).releasePointerCapture = () => {};
  handle.dispatchEvent(ptr('pointerdown', 110, 75));
  on.dispatchEvent(ptr('pointermove', 110, y));
  on.dispatchEvent(ptr('pointerup', 110, y));
}
function readMode(on: boolean): void {
  barShown = !on;
  for (const f of [...barChanged]) f();
}

beforeEach(() => {
  document.body.replaceChildren();
  barShown = true;
  const bar = document.createElement('footer');
  bar.id = 'status';
  bar.getBoundingClientRect = () => (barShown ? rect(0, window.innerHeight - BAR, window.innerWidth, BAR) : rect(0, 0, 0, 0));
  bar.getClientRects = () => (barShown ? [bar.getBoundingClientRect()] : []) as unknown as DOMRectList;
  document.body.append(bar);
});
afterEach(() => { readMode(false); });

describe('the floating panes (Font, Charts, Analysis and the others)', () => {
  it('a pinned pane ends at the status bar, and follows it when it goes and comes back', () => {
    const f = new FloatBox('Charts', () => f.dock(!f.docked));
    laidOut(f.el, 300, 400);
    f.show();
    f.dock(true);
    expect(f.el.style.bottom).toBe(`${BAR}px`);
    readMode(true);
    expect(f.el.style.bottom).toBe('0px');
    readMode(false);
    expect(f.el.style.bottom).toBe(`${BAR}px`);
    // unpinned, it is placed by its top alone again
    f.dock(false);
    expect(f.el.style.bottom).toBe('');
  });

  it('an unpinned pane follows the status bar without waiting for the window to be resized', () => {
    const f = new FloatBox('Charts', () => {});
    laidOut(f.el, 300, 2000);
    f.show();
    const before = reach(f.el);
    expect(before).toBeLessThanOrEqual(foot());
    readMode(true);
    expect(reach(f.el)).toBe(before + BAR);
    readMode(false);
    expect(reach(f.el)).toBe(before);
  });

  it('the Lab Calculator stays where it opened when the window is resized', () => {
    const ribbon = document.createElement('div');
    ribbon.id = 'canvas-ribbon';
    const button = document.createElement('button');
    ribbon.append(button);
    document.body.append(ribbon);
    ribbon.getBoundingClientRect = () => rect(0, 0, 900, 60);
    button.getBoundingClientRect = () => rect(500, 30, 60, 24);
    const pane = new LabCalculatorPane();
    const el = document.querySelector<HTMLElement>('.float-box')!;
    laidOut(el, 296, 380);
    void pane.show({}, button);
    // (just under the ribbon)
    expect(el.style.top).toBe('68px');
    const left = el.style.left;
    window.dispatchEvent(new Event('resize'));
    expect(el.style.top).toBe('68px');
    expect(el.style.left).toBe(left);
    pane.close();
  });
});

describe('the other windows that stay open beside the work', () => {
  it('the Assistant as a window', async () => {
    let prefs = { provider: 'none', model: '', base: '', localOnly: false, assistant: true, assistantLook: 'window' } as ReturnType<AssistantHost['prefs']>;
    const bar = new AssistantBar({
      prefs: () => prefs, savePrefs: (p) => { prefs = p; }, mode: () => 'drawing', items: async () => [], apply: async () => '', markStep: () => true, undo: () => {},
      position: () => [], openSettings: async () => {}, area: () => rect(0, 60, 1000, foot() - 60), tab: () => bar,
    } as unknown as AssistantHost);
    laidOut(bar.el, 420, 400);
    await bar.show();
    dragTo(bar.el.querySelector<HTMLElement>('.ai-head')!, window.innerHeight - 5);
    expect(bottom(bar.el)).toBe(foot());
    expect(reach(bar.el)).toBe(foot());
    readMode(true);
    expect(reach(bar.el)).toBe(window.innerHeight);
    readMode(false);
    expect(reach(bar.el)).toBe(foot());
  });

  it('the predicted spectrum', () => {
    const w = new SpectrumWindow({ data: () => sampleSpectrumData(400, false), hover: () => {}, copyPicture: async () => {}, putOnCanvas: () => {}, flash: () => {}, closed: () => {} } as unknown as ConstructorParameters<typeof SpectrumWindow>[0]);
    laidOut(w.el, 700, 1000);
    w.open(null);
    expect(reach(w.el)).toBe(foot());
    dragTo(w.el.querySelector<HTMLElement>('.nmr-spec-hd')!, window.innerHeight - 5);
    expect(reach(w.el)).toBe(foot());
    readMode(true);
    expect(reach(w.el)).toBe(window.innerHeight);
    w.close();
  });

  it('the User Guide', async () => {
    const g = new GuideWindow(() => {});
    await g.open();
    const el = document.querySelector<HTMLElement>('.guide-window')!;
    laidOut(el, 860, 2000);
    // (its style sheet's place, 70 px down)
    el.style.top = '';
    window.dispatchEvent(new Event('resize'));
    expect(el.style.top).toBe('70px');
    expect(reach(el)).toBe(foot());
    dragTo(el.querySelector<HTMLElement>('.gw-head')!, window.innerHeight - 5);
    expect(reach(el)).toBe(foot());
    readMode(true);
    expect(reach(el)).toBe(window.innerHeight);
    g.close();
  });

  it('an energy diagram’s settings', () => {
    const doc = new Doc();
    const id = doc.edit('Put', () => putEnergy(doc, plainMeasure(doc), { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 280, h: 180, paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'P', g: -5 }] }] }, { x: 100, y: 100 }));
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, restyleEnergy: () => {}, restylePlate: () => {}, restyleNewman: () => {}, restyleDiagram: () => {},
    } as unknown as ConstructorParameters<typeof DiagramPane>[0]);
    pane.refresh();
    // (the card stands near the foot of the window)
    pane.el.getBoundingClientRect = () => rect(300, window.innerHeight - 90, 260, 80);
    pane.el.querySelector<HTMLButtonElement>('button.dp-gear')!.click();
    const fly = document.querySelector<HTMLElement>('.dp-settings-fly')!;
    // (jsdom gives it no height: the pane takes 248 px then)
    expect(parseFloat(fly.style.top) + 248).toBeLessThanOrEqual(foot());
  });

  it('Compare with Original', () => {
    const fp = { picture: { kind: 'picture', src: '', w: 100, h: 50 }, at: { x: 0, y: 0, w: 100, h: 50 }, style: 'match' } as unknown as FromPicture;
    const heights = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    const frames = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    try {
      const card = new CompareCard(1, new Doc().contents(), fp, ACS_1996, [], { where: () => rect(100, window.innerHeight - 60, 100, 50), revert: () => {}, edit: () => {}, closed: () => {} });
      expect(parseFloat(card.el.style.top) + 200).toBeLessThanOrEqual(foot());
      card.close();
    } finally { heights.mockRestore(); frames.mockRestore(); }
  });

  it('the spreadsheet’s tool windows and Symbol, dragged by their titles', () => {
    const tool = new ToolWindow('Goal Seek');
    const symbols = new SymbolWindow({ insert: () => true, recent: () => [], used: () => {} });
    for (const [d, open] of [[tool.d, () => tool.show()], [symbols.d, () => symbols.open()]] as const) {
      laidOut(d, 400, 2000, 100, 96);
      open();
      expect(reach(d)).toBe(foot());
      dragTo(d.querySelector('h2')!, window.innerHeight - 5, window);
      expect(reach(d)).toBe(foot());
      readMode(true);
      expect(reach(d)).toBe(window.innerHeight);
      readMode(false);
      // closed, it follows the bar no more
      d.close();
      const was = d.style.maxHeight;
      readMode(true);
      expect(d.style.maxHeight).toBe(was);
      readMode(false);
    }
  });

  it('the periodic table, the Ligand Library and the Knowledge Base', async () => {
    new PeriodicTable(() => {}, () => 6).open();
    new LigandLibraryWindow({ useTemplate: () => {}, openUrl: () => {}, copyText: () => {} }).open();
    await new KnowledgeBaseWindow({
      flash: () => {}, readImported: async () => null, writeImported: async () => {}, pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
      canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    }).open();
    const all = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    expect(all).toHaveLength(3);
    for (const d of all) {
      expect(reach(d), d.className).toBe(foot());
      laidOut(d, 600, 2000, 100, 56);
    }
    readMode(true);
    for (const d of all) expect(reach(d), d.className).toBe(window.innerHeight);
    // (jsdom builds the Knowledge Base's tables slowly on a loaded machine)
  }, 60_000);

  it('a window stands where its style sheet puts it until the bar needs it higher, and goes back there', () => {
    const tool = new ToolWindow('Goal Seek');
    // (its style sheet's place follows the top of the room, --dlg-top)
    let css = 96;
    laidOut(tool.d, 400, 2000);
    tool.d.getBoundingClientRect = () => rect(100, tool.d.style.top ? parseFloat(tool.d.style.top) : css, 400, 300);
    tool.show();
    expect(tool.d.style.top).toBe('');
    css = 140;
    setOffScreen({ top: 140, right: 0, bottom: 0, left: 0 });
    expect(tool.d.style.top).toBe('');
    expect(reach(tool.d)).toBe(foot());
    const h = window.innerHeight;
    try {
      window.innerHeight = 200;
      window.dispatchEvent(new Event('resize'));
      expect(parseFloat(tool.d.style.top)).toBeLessThan(css);
      expect(reach(tool.d)).toBe(foot());
    } finally { window.innerHeight = h; setOffScreen(null); }
    window.dispatchEvent(new Event('resize'));
    expect(tool.d.style.top).toBe('');
    tool.close();
  });

  it('is looked after once however often it is shown, and no more once it is taken off the page', () => {
      const tool = new ToolWindow('Goal Seek');
      let asked = 0;
      const box = () => { asked++; return rect(100, 96, 400, 300); };
      tool.d.getBoundingClientRect = box;
      tool.show(); tool.show();
      asked = 0;
      readMode(true);
      expect(asked).toBe(1);
      tool.d.remove();
      readMode(false);
      tool.d.getBoundingClientRect = box;
      document.body.append(tool.d);
      asked = 0;
      readMode(true);
      expect(asked).toBe(0);
      tool.close();
  });
});

describe('Insert ▸ Symbol', () => {
  it('Up and Down go to the symbol straight above or below, by the row as it is shown', () => {
    const w = new SymbolWindow({ insert: () => true, recent: () => [], used: () => {} });
    w.open();
    const grid = w.d.querySelector<HTMLElement>('.sym-grid')!;
    const tiles = [...grid.querySelectorAll<HTMLElement>('button.sym')];
    // 32 px tiles 2 px apart in a box 288 px wide: 8 to a row (measured in a browser), not 288 / 32 = 9
    Object.defineProperty(grid, 'clientWidth', { value: 288 });
    tiles.forEach((t, i) => {
      Object.defineProperty(t, 'offsetWidth', { value: 32 });
      Object.defineProperty(t, 'offsetTop', { value: Math.floor(i / 8) * 34 });
    });
    const key = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    tiles[2].focus();
    key('ArrowDown');
    expect(tiles.indexOf(document.activeElement as HTMLElement)).toBe(10);
    key('ArrowUp');
    expect(tiles.indexOf(document.activeElement as HTMLElement)).toBe(2);
  });
});
