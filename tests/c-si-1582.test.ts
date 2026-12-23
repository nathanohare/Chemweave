// @vitest-environment jsdom
//
// Problems seen while using the SI Project page in a real browser (coordinators issue 1582): Undo
// from a box that was only used, not typed in; narrow windows; the Name box; the zoom of a folded
// preview; Project Settings ▸ Styles; the page chosen kept in view; spectrum headers with
// superscripts; Tab in a table. The example project is tests/fixtures/si-example, made by hand for
// the tests. No chemistry values. (The contents in the Live Preview: c-si-1582-contents.test.ts.)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fieldKeys from '../src/editor/field-keys';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText } from '../src/document/document';
import { DocFind } from '../src/ui/doc-find';
import { SiFrontPage } from '../src/ui/si-front';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { siSettingsWindow } from '../src/ui/si-settings';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import type { JournalFolder } from '../src/si/journal';
import { idTableOf, type Json } from '../src/si/project';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(modalWindows);
beforeEach(() => { document.body.innerHTML = ''; flashes.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); });

const CSS = readFileSync(join(__dirname, '..', 'src', 'app.css'), 'utf8');
const key = (k: string, more: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more });
const input = (el: HTMLInputElement, v: string): void => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };

describe('Undo from the Find and Replace boxes', () => {
  /** Find and Replace on a document; `reached`: the Undo keys that got past the boxes to the window. */
  function open(replace?: (r: [number, number][]) => Promise<number>) {
    fieldKeys.watchFieldTyping?.();
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'Dry over MgSO4, then MgSO4 again.' }], paras: [{}] } as DocText);
    const parent = document.createElement('div');
    document.body.append(parent);
    const find = new DocFind(parent, { file: () => f, focus: () => {}, flash: () => {}, redraw: () => {} }, replace ? { replace } : {});
    find.show(true);
    const reached: string[] = [];
    parent.addEventListener('keydown', (e) => { reached.push(e.key); });
    const findBox = parent.querySelector<HTMLInputElement>('.df-find')!, withBox = parent.querySelector<HTMLInputElement>('.df-with')!;
    findBox.focus();
    input(findBox, 'MgSO4');
    find.refresh();
    withBox.focus();
    input(withBox, 'Na2SO4');
    return { f, parent, withBox, reached, all: () => parent.querySelector<HTMLButtonElement>('[data-act="all"]')!.click() };
  }
  it('is the project’s after Replace All, and the box’s again once something is typed', async () => {
    const o = open(async (r) => r.length);
    // (nothing replaced yet: the typing in the box is what Ctrl+Z takes back)
    o.withBox.dispatchEvent(key('z', { ctrlKey: true }));
    expect(o.reached).toEqual([]);
    o.all();
    await tick(5);
    o.withBox.focus();
    o.withBox.dispatchEvent(key('z', { ctrlKey: true }));
    o.withBox.dispatchEvent(key('y', { ctrlKey: true }));
    expect(o.reached).toEqual(['z', 'y']);
    input(o.withBox, 'CaCl2');
    // (Enter only looks for the next place)
    o.withBox.dispatchEvent(new Event('change', { bubbles: true }));
    o.withBox.dispatchEvent(key('z', { ctrlKey: true }));
    expect(o.reached).toEqual(['z', 'y']);
  });
  it('is a document’s after Replace All there too', () => {
    const o = open();
    o.all();
    expect(o.f.ed.text).toBe('Dry over Na2SO4, then Na2SO4 again.');
    o.withBox.dispatchEvent(key('z', { ctrlKey: true }));
    expect(o.reached).toEqual(['z']);
  });
});

describe('Undo after moving a row of an ID Table', () => {
  it('puts the IDs back while the keys are in the moved row’s box', async () => {
    const { p } = await openProject();
    const s = p.dataSections[0];
    const before = idTableOf(s).slice();
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(40);
    [...document.querySelectorAll<HTMLElement>('.si-page button')].find((b) => b.textContent === 'ID Table')!.click();
    await tick(40);
    const boxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.si-idrow input')];
    const first = boxes()[0];
    expect(first.value).toBe(before[0]);
    first.focus();
    first.dispatchEvent(key('ArrowDown', { altKey: true }));
    await mode.saved();
    await tick(20);
    expect(idTableOf(p.dataSections[0]).slice(0, 2)).toEqual([before[1], before[0]]);
    expect((document.activeElement as HTMLInputElement).value).toBe(before[0]);
    await mode.undo();
    await tick(40);
    expect(idTableOf(p.dataSections[0])).toEqual(before);
    expect(boxes().slice(0, 2).map((b) => b.value)).toEqual(before.slice(0, 2));
  });
  it('Undo is the project’s from a box nobody typed in, and the box’s while it holds something typed', () => {
    fieldKeys.watchFieldTyping?.();
    document.body.innerHTML = '<input value="3a">';
    const box = document.querySelector('input')!;
    box.focus();
    expect(fieldKeys.fieldKeepsUndo(box)).toBe(false);
    input(box, '3ab');
    expect(fieldKeys.fieldKeepsUndo(box)).toBe(true);
    // (undone back to what it held: its Redo is still its own, its Undo isn't)
    box.value = '3a';
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyUndo' }));
    expect([fieldKeys.fieldKeepsUndo(box), fieldKeys.fieldKeepsUndo(box, true)]).toEqual([false, true]);
    // (put back with Backspace, there is still typing to undo)
    input(box, '3ab');
    input(box, '3a');
    expect(fieldKeys.fieldKeepsUndo(box)).toBe(true);
    // (Enter took the value: the next Undo is the project's)
    input(box, '3c');
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(fieldKeys.fieldKeepsUndo(box)).toBe(false);
  });
});

// (found by the outside review of #1519, coordinators issue 1747)
describe('Undo in an SI text box after it was saved', () => {
  it('is the project’s, and the box’s again once something more is typed', () => {
    fieldKeys.watchFieldTyping?.();
    const saved: string[] = [];
    let stored = true;
    const box = new SiRichBox('Dry', { changed: (t: string) => { saved.push(t); if (stored) fieldKeys.fieldsSaved(); } } as never);
    // (jsdom doesn't say which boxes can be typed in)
    Object.defineProperty(box.el, 'isContentEditable', { value: true });
    document.body.append(box.el);
    box.el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    box.el.textContent = 'Dry over MgSO4';
    box.el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(fieldKeys.fieldKeepsUndo(box.el)).toBe(true);
    // (what the timer does 0.7 s after the last key)
    box.commit();
    expect(saved).toEqual(['Dry over MgSO4']);
    expect(fieldKeys.fieldKeepsUndo(box.el)).toBe(false);
    // (typed in again, it is the box's again)
    box.el.textContent = 'Dry over MgSO4, filter';
    box.el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(fieldKeys.fieldKeepsUndo(box.el)).toBe(true);
    // (a save that changed nothing, or failed, is no step of the project's Undo: the typing is still the box's)
    stored = false;
    box.commit();
    expect(saved).toHaveLength(2);
    expect(fieldKeys.fieldKeepsUndo(box.el)).toBe(true);
  });
  it('is the project’s in a compound’s boxes and the front page’s too', async () => {
    fieldKeys.watchFieldTyping?.();
    const { p } = await openProject();
    // (as the app does)
    (p.folder as JournalFolder).onRecord = () => fieldKeys.fieldsSaved();
    const mode = makeMode(), tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    show(mode, tab);
    await tick(40);
    const front = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
    document.body.append(front.el, front.coverSpacing);
    const boxes = [
      document.querySelector<HTMLInputElement>('[data-part="ionization"] input')!,
      front.el.querySelector<HTMLInputElement>('.si-front-author input')!,
      front.coverSpacing.querySelector<HTMLInputElement>('.si-front-num')!,
    ];
    for (const box of boxes) {
      box.focus();
      input(box, box.type === 'number' ? '14' : 'EI');
      expect(fieldKeys.fieldKeepsUndo(box)).toBe(true);
      await tick(900);
      expect(document.activeElement).toBe(box);
      expect(fieldKeys.fieldKeepsUndo(box)).toBe(false);
    }
    await mode.saved();
  });
});

describe('the SI page’s widths', () => {
  it('stacks each field’s name above its boxes when the page is narrow', () => {
    const seen: [HTMLElement, () => void][] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(private readonly f: () => void) {} observe(e: HTMLElement): void { seen.push([e, this.f]); } unobserve(): void {} disconnect(): void {} });
    makeMode();
    const page = document.querySelector<HTMLElement>('.si-page')!;
    const at = (w: number): boolean => {
      Object.defineProperty(page, 'clientWidth', { value: w, configurable: true });
      for (const [e, f] of seen) if (e === page) f();
      return page.classList.contains('si-narrow');
    };
    expect([at(380), at(800), at(420)]).toEqual([true, false, true]);
    expect(CSS).toMatch(/\.si-narrow \.si-field > \.si-fbody \{[^}]*grid-column: 1 \/ -1/);
  });

  it('keeps the page 380 px wide when the window is made narrower than the list and preview were dragged for', () => {
    // the pane's columns worked out as a browser does, from the style sheet's own rule
    const rule = /^#si-pane \{([^}]*)\}/m.exec(CSS)![1];
    const own = new Map([...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
    const cols = /grid-template-columns:\s*([^;]+);/.exec(rule)![1].split(/\s+minmax\(0, 1fr\)\s+/);
    const width = (pane: number, tree: number, live: number): number => {
      const set = new Map([['--si-tree-w', `${tree}px`], ['--si-live-w', `${live}px`]]);
      const px = (t: string): number => {
        let x = t;
        for (let i = 0; i < 9 && x.includes('var('); i++) x = x.replace(/var\((--[\w-]+)(?:,\s*[^()]*)?\)/g, (_m, n: string) => `(${set.get(n) ?? own.get(n)})`);
        const js = x.replace(/\b(min|max)\(/g, 'Math.$1(').replace(/([\d.]+)%/g, (_m, n: string) => String((Number(n) / 100) * pane)).replace(/([\d.]+)px/g, '$1');
        return Number(new Function(`return ${js}`)());
      };
      return pane - px(cols[0]) - px(cols[1]);
    };
    // (widened to the middle of a 1389 px window, then the window made 1024 px)
    expect(width(1024, 260, 700)).toBeGreaterThanOrEqual(380);
    expect(width(1024, 500, 700)).toBeGreaterThanOrEqual(380);
    // (with room, both keep the widths they were given)
    expect(width(1600, 260, 700)).toBe(640);
  });

  it('gives a compound’s Name box the free width', () => {
    const style = document.createElement('style');
    style.textContent = CSS.split('\n').filter((l) => /^\.si-(part|field\[data-key='name'\])/.test(l)).join('\n');
    document.body.innerHTML = '<div class="si-field" data-key="name"><span class="si-part"><input></span></div><div class="si-field" data-key="mp"><span class="si-part"><input></span></div>';
    document.head.append(style);
    const max = (k: string): string => getComputedStyle(document.querySelector(`[data-key="${k}"] input`)!).maxWidth;
    expect([max('name'), max('mp')]).toEqual(['none', '220px']);
    style.remove();
  });
});

describe('text boxes', () => {
  it('a superscript put in by a right-click Fix is read as one', () => {
    let kept = '';
    const box = new SiRichBox('1H NMR', { changed: (t: string) => { kept = t; } } as never);
    document.body.append(box.el);
    // (what the browser's insertHTML leaves of <sup>1</sup>H)
    box.el.innerHTML = '<span style="vertical-align: super;">1</span>H and H<span style="vertical-align: sub;">2</span>O';
    box.el.dispatchEvent(new Event('input', { bubbles: true }));
    box.commit();
    const same = new SiRichBox(kept, {} as never);
    expect([...same.el.querySelectorAll('sup, sub')].map((x) => `${x.tagName} ${x.textContent}`)).toEqual(['SUP 1', 'SUB 2']);
  });

  it('Tab goes to the next table cell with its text selected, Shift+Tab to the one before', async () => {
    const { p } = await openProject();
    const s = p.sections.find((x) => x.name === 'Reaction Optimization')!;
    const e = new SiTableEditor({ project: p, section: s, flash: () => {}, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f() } as unknown as SiTableHost, 't-1ece4eb2', 'Table S1');
    document.body.append(e.el);
    await e.load();
    const cells = [...e.el.querySelectorAll<HTMLElement>('td .si-rich')];
    const i = cells.findIndex((c, k) => k > 0 && c.textContent !== '' && cells[k - 1].textContent !== '');
    cells[i - 1].focus();
    const tab = key('Tab');
    cells[i - 1].dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(getSelection()!.toString()).toBe(cells[i].textContent);
    cells[i].dispatchEvent(key('Tab', { shiftKey: true }));
    expect(getSelection()!.toString()).toBe(cells[i - 1].textContent);
    // (out of the table from its last cell)
    const last = key('Tab');
    cells[cells.length - 1].dispatchEvent(last);
    expect(last.defaultPrevented).toBe(false);
  });
});

describe('the Live Preview', () => {
  it('folded away, the status bar’s zoom keeps its last value and is dimmed', () => {
    const mode = makeMode();
    const side = document.createElement('div');
    side.id = 'status-side';
    document.body.append(side);
    const m = mode as unknown as { live: { view: unknown }; liveOn: boolean; pane: HTMLElement; showZoom(on: boolean): void; zoomBar: { show(): void } };
    const view = { zoom: 96 / 72, fitWidth: () => {}, redraw: () => {}, setZoom: () => {} };
    Object.defineProperty(m.live, 'view', { value: view, configurable: true, writable: true });
    m.liveOn = true;
    m.pane.classList.remove('si-live-off');
    m.showZoom(true);
    const text = (): string => document.querySelector('#si-statusbar')!.textContent!;
    expect(text()).toContain('100%');
    // (the Dashboard: the preview folds to its strip, and fits it)
    m.pane.classList.add('si-live-off');
    view.zoom = 0.11;
    m.showZoom(true);
    m.zoomBar.show();
    expect(text()).toContain('100%');
    expect(document.querySelector('#si-statusbar')!.classList.contains('si-zoom-off')).toBe(true);
  });

  it('brings the page chosen back into view when an edit moves it to another page', () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, { flash: () => {} } as never);
    const doc = { ...newDocument(), runs: [{ text: 'Compound' }], paras: [{}] } as DocText;
    const compiled = { doc, sources: [], blocks: [{ node: 'c:1', start: 0, end: 8 }], notes: [], custom: [] };
    const shown = { compiled, key: 'whole', owner: {}, editable: false } as never;
    // (the window shows the first 500 points; the compound starts at `y` in each compile)
    let y = 0;
    const went: number[] = [];
    Object.assign(pv.view, {
      rangeRects: () => [{ x1: 0, x2: 10, y1: y, y2: y + 10 }], shows: (r: { y1: number }) => r.y1 < 500,
      revealTop: (r: { y1: number }) => { went.push(r.y1); }, redraw: () => { y = next; },
    });
    let next = 0;
    pv.show(shown);
    pv.setFocus('c:1', true);
    went.length = 0;
    pv.show(shown);
    expect(went).toEqual([]);
    next = 900;
    pv.show(shown);
    expect(went).toEqual([900]);
    // (scrolled away from it by hand: it stays where it was scrolled to)
    went.length = 0;
    pv.show(shown);
    expect(went).toEqual([]);
  });
});

describe('Project Settings ▸ Styles', () => {
  it('opens in the wide window, so Line Spacing and Reset show', async () => {
    const { p } = await openProject();
    siSettingsWindow(p, { save: async () => {}, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} } as never, 'styles');
    await tick(100);
    expect(document.querySelector('.si-styles-table')).not.toBeNull();
    expect(document.querySelector('dialog.sw-wide, .sw-wide')).not.toBeNull();
  });
});

describe('a spectrum’s page', () => {
  it('shows its header and its place in the list with superscripts, as printed', async () => {
    const { p, f } = await openProject();
    const c = p.compounds[0];
    const spectra = (c.data.values as { spectra: Json[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'one.png', type: '13C' });
    // (a PNG's first bytes: 200 by 100 pixels)
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 200, 0, 0, 0, 100, 8, 2]);
    f.files.set(`${c.folder}/spectra/one.png`, b);
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => null, contentBox: async () => null, inkMap: async () => null, act: async (g: () => Promise<void>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.append(page.el);
    for (let i = 0; i < 100 && !page.el.querySelector('.si-spectra-head'); i++) await tick(5);
    const head = page.el.querySelector('.si-spectra-head')!;
    expect(head.textContent).toContain('13C NMR');
    expect(head.querySelector('sup')?.textContent).toBe('13');
    expect(page.el.querySelector('.si-spectra-type')!.textContent).toBe('¹³C');
  });
});
