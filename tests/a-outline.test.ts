// @vitest-environment jsdom
//
// What is typed goes where it was typed: a box still being typed in (Outline View, a ribbon or panel
// box, a slide comment, a sheet's text box) when another tab, slide or sheet comes to the front.
// No chemistry values: slides, text and plain boxes only.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { newDocument } from '../src/document/document';
import { leaveTypedBox } from '../src/editor/field-keys';
import { OutlineView } from '../src/ui/outline-view';
import { MasterPanel } from '../src/ui/master-panel';
import { SlideComments } from '../src/ui/slide-comments';
import { SheetObjects } from '../src/ui/sheet-objects-ui';
import { Workbook } from '../src/sheet/workbook';
import type { SheetObject } from '../src/sheet/sheet-objects';
import type { PinnedComment } from '../src/document/comments';

// (jsdom has no scrolling)
beforeAll(() => { Element.prototype.scrollIntoView ??= () => undefined; });
beforeEach(() => { document.body.replaceChildren(); });

/** A piece of the app's start file, run with stand-ins for what it uses (the file itself can't be loaded in a test). */
function fromMain<T>(first: string, last: string, wrap: (code: string) => string, result: string, deps: Record<string, unknown>): T {
  const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const i = main.indexOf(first), j = main.indexOf(last, i);
  expect(i >= 0 && j > i, first).toBe(true);
  const js = ts.transpileModule(wrap(main.slice(i, j + last.length)), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${result};`)(...Object.values(deps)) as T;
}

const titleOf = (d: Deck, i = 0) => [...d.docOf(i).captions.values()].find((c) => c.ph === 'title')!.runs.map((r) => r.text).join('');
function titled(text: string): Deck {
  const d = Deck.blank(new Doc());
  const doc = d.docOf(0), id = [...doc.captions.values()].find((c) => c.ph === 'title')!.id;
  doc.edit('fill', () => doc.updateCaption(id, { runs: [{ text }] }));
  return d;
}

describe('Outline View when another presentation comes to the front', () => {
  /** Outline View on `first`, its title box typed in and still focused. */
  function typing() {
    const first = titled('First'), second = titled('Second');
    const tabs = { showing: first };
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => tabs.showing, go: () => undefined, focusSlide: () => undefined });
    view.show(true);
    const box = parent.querySelector<HTMLElement>('.ol-title')!;
    box.tabIndex = 0;
    box.focus();
    expect(document.activeElement).toBe(box);
    box.textContent = 'Typed in the first';
    box.dispatchEvent(new Event('input'));
    return { first, second, tabs, view };
  }

  it('leaves the other presentation as it was, and keeps what was typed in its own', () => {
    const { first, second, tabs, view } = typing();
    tabs.showing = second;
    view.show(false);
    expect(titleOf(second)).toBe('Second');
    expect(titleOf(first)).toBe('Typed in the first');
  });

  it.each(['added before it', 'deleted before it'])('writes nothing into another slide when the row typed in goes as one is %s', (what) => {
    const d = titled('One');
    d.attach();
    for (const t of ['Two', 'Three']) {
      d.addSlide('title-content');
      const doc = d.docOf(d.index), id = [...doc.captions.values()].find((c) => c.ph === 'title')!.id;
      doc.edit('fill', () => doc.updateCaption(id, { runs: [{ text: t }] }));
    }
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    view.show(true);
    const box = parent.querySelectorAll<HTMLElement>('.ol-title')[1];
    box.tabIndex = 0;
    box.focus();
    box.textContent = 'Typed';
    box.dispatchEvent(new Event('input'));
    if (what.startsWith('added')) d.insertSlide(0, 'title-content', () => {}, 'New Slide');
    else d.remove([0]);
    // (a browser says the box lost the focus while the rows are being taken away, when the new list is known)
    const replace = view.el.replaceChildren.bind(view.el);
    view.el.replaceChildren = (...rows: (string | Node)[]) => { box.dispatchEvent(new Event('blur')); replace(...rows); };
    view.rebuild();
    expect(d.slides.map((_s, i) => titleOf(d, i))).toEqual(what.startsWith('added') ? ['', 'One', 'Typed', 'Three'] : ['Typed', 'Three']);
  });

  it('keeps what was typed a moment ago when the outline is made again for the other one', () => {
    const { first, second, tabs, view } = typing();
    tabs.showing = second;
    view.rebuild();
    expect(titleOf(second)).toBe('Second');
    expect(titleOf(first)).toBe('Typed in the first');
  });
});

describe('A ribbon or panel box when its tab or window is left', () => {
  /** A box that, as in a browser, sends "change" when it loses the focus with something typed in it. */
  function typedBox(onChange: (v: string) => void, into: HTMLElement = document.body): HTMLInputElement {
    const box = document.createElement('input');
    let was = '';
    box.addEventListener('focus', () => { was = box.value; });
    box.addEventListener('blur', () => { if (box.value !== was) box.dispatchEvent(new Event('change')); });
    box.addEventListener('change', () => onChange(box.value));
    into.append(box);
    box.focus();
    box.value = '44';
    return box;
  }

  it('gives what was typed to the tab being left, not the one coming to the front', () => {
    const got: string[] = [];
    const none = () => undefined;
    // the app's own hook for leaving a tab
    const leave = fromMain<WorkspaceHooks['leave']>('  leave: (tab) => {\n', '\n  },\n', (c) => `const hooks = {\n${c}};`, 'hooks.leave', {
      dropSlideDrags: none, leaveTypedBox, outlineView: { shown: false }, closeTemplateWindow: none, canvasFont: null, closeChartPaneNow: none, finishTab: none, keepSplitPicture: none,
      ws: { besideOf: () => null, pane: null }, sheetMode: null, docMode: null, modeTool: {}, editor: { toolName: 'select' }, renderer: { view: {} },
    });
    const hooks: WorkspaceHooks = {
      leave, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    };
    const ws = new Workspace(new Doc(), hooks);
    ws.newSlides();
    const first = ws.active;
    ws.newSlides();
    const second = ws.active;
    expect(second).not.toBe(first);
    ws.activate(first);
    const box = typedBox((v) => got.push(`${ws.active === first ? 'first' : 'second'} ${v}`));
    ws.activate(second);
    // (the focus going elsewhere later says nothing more)
    box.blur();
    expect(got).toEqual(['first 44']);
  });

  it('gives what was typed to the slide it was typed for when another slide is gone to', () => {
    const d = titled('First');
    d.attach();
    d.addSlide('title-content');
    d.setTransition({ kind: 'fade', dur: 1 }, [0, 1]);
    d.go(0);
    const none = () => undefined;
    const go = fromMain<(i: number) => void>('function leaveSlideBox(', '\n  d.go(i);\n}\n', (c) => c, 'goSlide', { leaveTypedBox, deckNow: () => d, closeMasterView: none, finishTyping: none });
    const box = typedBox((v) => d.setTransition({ kind: 'fade', dur: Number(v) }));
    go(1);
    box.blur();
    expect(d.slides.map((s) => s.transition?.dur)).toEqual([44, 1]);
    // the speaker notes keep the focus (they know their slide)
    const notes = document.createElement('div');
    notes.id = 'notes-pane';
    document.body.append(notes);
    const typing = typedBox(none, notes);
    go(0);
    expect(document.activeElement).toBe(typing);
  });

  it('gives what was typed to its slide when a new slide is made', () => {
    const d = titled('First');
    d.attach();
    d.setTransition({ kind: 'fade', dur: 1 }, [0]);
    const none = () => undefined;
    const make = fromMain<(l?: string) => void>('function leaveSlideBox(', '\n  d.addSlide(layout);\n}\n', (c) => c, 'newSlide', { leaveTypedBox, deckNow: () => d, closeMasterView: none, finishTyping: none, flash: none });
    typedBox((v) => d.setTransition({ kind: 'fade', dur: Number(v) }));
    make('title-content');
    expect(d.slides.map((s) => s.transition?.dur)).toEqual([44, undefined]);
  });

  it('leaves the text box of an open window, a document\'s text and a button alone', () => {
    const win = document.createElement('dialog');
    win.setAttribute('open', '');
    document.body.append(win);
    const box = typedBox(() => undefined, win);
    leaveTypedBox();
    expect(document.activeElement).toBe(box);
    const text = document.createElement('textarea');
    text.className = 'doc-input';
    const button = document.createElement('button');
    document.body.append(text, button);
    for (const el of [text, button]) { el.focus(); leaveTypedBox(); expect(document.activeElement).toBe(el); }
    button.blur();
    expect(() => leaveTypedBox()).not.toThrow();
  });
});

describe('Slide Master view open in two presentations', () => {
  it('changes the presentation showing, not the one whose panel showed before', () => {
    const decks = [titled('First'), titled('Second')];
    for (const d of decks) { d.attach(); d.openMasterView(); d.go(0); }
    let showing = decks[1];
    const el = document.createElement('div');
    document.body.append(el);
    const panel = new MasterPanel(el, { deck: () => showing, doc: () => showing.host, picked: () => [], finishTyping: () => undefined, pickPicture: async () => null });
    panel.refresh();
    showing = decks[0];
    panel.refresh();
    const footer = el.querySelector<HTMLInputElement>('input[aria-label="Footer"]')!;
    footer.value = 'Group meeting';
    footer.dispatchEvent(new Event('change'));
    // (said again as the box is left: nothing more to undo)
    const master = decks[0].master;
    footer.dispatchEvent(new Event('change'));
    expect(decks[0].master).toBe(master);
    expect(decks.map((d) => d.master.footer)).toEqual(['Group meeting', '']);
  });
});

describe('A slide comment still being typed when another slide shows', () => {
  const note = (text: string): PinnedComment => ({ id: 0, x: 5, y: 5, author: 'Researcher', date: '2026-01-01T00:00:00Z', text });
  function pane(comments: (string | null)[]) {
    const d = titled('First');
    d.attach();
    d.addSlide('title-content');
    comments.forEach((t, i) => { if (t !== null) d.setComments([note(t)], 'Comment', i); });
    d.go(0);
    const section = document.createElement('section'), host = document.createElement('div');
    document.body.append(section, host);
    const sc = new SlideComments(section, host, { deck: () => d, anchor: () => null, view: () => ({ ox: 0, oy: 0, scale: 1 }) as never, askName: async () => true, flash: () => undefined, focus: () => undefined, reveal: () => undefined });
    d.onSwitch = () => sc.slideChanged();
    sc.show(true);
    const type = (text: string) => {
      const box = section.querySelector<HTMLElement>('.cmt-input')!;
      box.tabIndex = 0;
      box.focus();
      box.textContent = text;
      box.dispatchEvent(new Event('input'));
    };
    const press = (name: string) => [...section.querySelectorAll<HTMLButtonElement>('.cmt-btn')].find((b) => b.textContent === name)!.click();
    const texts = () => d.slides.map((s) => (s.comments ?? []).map((c) => [c.text, ...(c.replies ?? []).map((r) => r.text)].join(' > ')));
    return { d, sc, type, press, texts };
  }

  it('keeps an edited comment on its own slide, in one step to undo', () => {
    const { d, type, press, texts } = pane(['On one', 'On two']);
    press('Edit');
    type('Changed on one');
    d.go(1);
    expect(texts()).toEqual([['Changed on one'], ['On two']]);
    d.undo();
    expect(texts()).toEqual([['On one'], ['On two']]);
  });

  it('goes into the copy of the presentation showing, not another copy open beside it', () => {
    const copy = () => { const d = titled('First'); d.attach(); d.setComments([note('Same')], 'Comment', 0); return d; };
    const decks = [copy(), copy()];
    // (two copies of one file: their slides and comments have the same numbers)
    expect(decks[1].current!.id).toBe(decks[0].current!.id);
    let showing = decks[0];
    const section = document.createElement('section'), host = document.createElement('div');
    document.body.append(section, host);
    const sc = new SlideComments(section, host, { deck: () => showing, anchor: () => null, view: () => ({ ox: 0, oy: 0, scale: 1 }) as never, askName: async () => true, flash: () => undefined, focus: () => undefined, reveal: () => undefined });
    sc.show(true);
    const edit = (text: string) => {
      [...section.querySelectorAll<HTMLButtonElement>('.cmt-btn')].find((b) => b.textContent === 'Edit')!.click();
      const box = section.querySelector<HTMLElement>('.cmt-input')!;
      box.tabIndex = 0;
      box.focus();
      box.textContent = text;
      box.dispatchEvent(new Event('input'));
    };
    const texts = () => decks.map((d) => d.slides[0].comments!.map((c) => c.text).join());
    showing = decks[1];
    sc.update();
    edit('In the second');
    (document.activeElement as HTMLElement).blur();
    expect(texts()).toEqual(['Same', 'In the second']);
    // still being typed when the other copy shows: kept in its own
    edit('Second again');
    showing = decks[0];
    sc.update();
    expect(texts()).toEqual(['Same', 'Second again']);
    edit('In the first');
    (document.activeElement as HTMLElement).blur();
    expect(texts()).toEqual(['In the first', 'Second again']);
  });

  it('keeps a new comment on its own slide, and drops an empty one without touching the other slide', async () => {
    const { d, sc, type, texts } = pane([null, 'On two']);
    await sc.add();
    type('New on one');
    d.go(1);
    expect(texts()).toEqual([['New on one'], ['On two']]);
    d.setComments([], 'Comment', 0);
    d.go(0);
    await sc.add();
    type('');
    d.go(1);
    expect(texts()).toEqual([[], ['On two']]);
  });
});

describe('A sheet\'s text box still being typed in when another sheet shows', () => {
  it('is kept on its own sheet, not written into the other sheet\'s object of the same number', () => {
    const wbs = ['a', 'b'].map((t) => {
      const wb = new Workbook();
      if (!wb.sheets.length) wb.addSheet('Sheet1');
      wb.sheets[0].setObjects([{ id: 1, kind: 'text', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 200, h: 80, text: t } as SheetObject]);
      return wb;
    });
    let shown = wbs[0];
    const view = {
      get wb() { return shown; },
      place: () => undefined,
      get sheet() { return shown.sheets[0]; },
      zoom: 1, scroller: document.createElement('div'), focus: () => undefined, chartBox: () => ({ x: 0, y: 0, w: 200, h: 80 }),
      replaceObject: (o: SheetObject) => { const s = shown.sheets[0]; s.setObjects(s.objects.map((x) => (x.id === o.id ? o : x))); },
    };
    const objects = new SheetObjects({ view: view as never, edit: () => undefined, flash: () => undefined });
    const texts = () => wbs.map((w) => w.sheets[0].objects[0].text);
    const type = (text: string) => { objects.editText(1); const ta = document.querySelector<HTMLTextAreaElement>('.sh-object-text')!; ta.value = text; return ta; };
    type('typed in a').blur();
    expect(texts()).toEqual(['typed in a', 'b']);
    const ta = type('more in a');
    shown = wbs[1];
    ta.blur();
    expect(texts()).toEqual(['more in a', 'b']);
    wbs[0].undo();
    expect(texts()).toEqual(['typed in a', 'b']);
  });
});
