// @vitest-environment jsdom
//
// Presentation and Design fixes from the review of 2026-12-21 (batch 1523): Animate Reaction, Animation Painter, the
// typing caret, the Slide Master panel, Notes Page view, gradients, the Animate Steps suggestion, the Chart Pane, Outline
// View, page sizes, key views and the Playback window. The slide show's are in slides-lows-1523-show.test.ts.
// Values are the tests' own settings (no chemistry values).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';

vi.mock('../src/deck/slide-view', async (orig) => ({ ...(await orig<typeof import('../src/deck/slide-view')>()), paintSlide: () => ({ x: 0, y: 0, k: 1 }) }));
vi.mock('../src/deck/media', async (orig) => ({ ...(await orig<typeof import('../src/deck/media')>()), playableUrl: () => ({ url: '', done: () => undefined }) }));
vi.mock('../src/morph/gif', async (orig) => ({ ...(await orig<typeof import('../src/morph/gif')>()), encodeGif: vi.fn(async () => new Uint8Array([1])) }));
const steps = vi.hoisted(() => ({ arrows: [5] as number[], shapes: [] as number[] }));
vi.mock('../src/deck/auto-steps', async (orig) => ({
  ...(await orig<typeof import('../src/deck/auto-steps')>()),
  stepPieces: () => [1, 2].map((step) => ({ step, kind: steps.arrows.length ? 'arrow' : 'shape', box: { x1: 0, y1: 0, x2: 10, y2: 10 }, sel: { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(step === 1 ? steps.arrows : []), shapes: new Set() } })),
}));

import { changeWhileAwaiting, gate, pausingAt } from './mid-await';
import { Doc, type Caption, type Media } from '../src/model';
import { Deck } from '../src/deck/deck';
import { newAnim, slideParts, type Anim } from '../src/deck/animation';
import type { Background, GradientStop } from '../src/deck/background';
import { slideOutline } from '../src/deck/outline';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { AnimationUI } from '../src/ui/animation-ui';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { MasterPanel } from '../src/ui/master-panel';
import { NotesPageView } from '../src/ui/notes-page-view';
import { formatBackground } from '../src/ui/background-dialog';
import { BuildHint } from '../src/ui/build-hint';
import { OutlineView } from '../src/ui/outline-view';
import { DesignLibrary, pickDesignSize } from '../src/ui/design-panel';
import { askKeyViews } from '../src/ui/key-views';
import { editMedia } from '../src/ui/media-dialog';
import { openChartPane, closeChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';

const noop = () => undefined;
const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const flushed = () => new Promise((r) => setTimeout(r, 0));

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  Object.assign(HTMLMediaElement.prototype, { pause: noop, load: noop });
  // (jsdom draws nothing, and doesn't let a box that is only contenteditable have the focus)
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : noop), set: () => true })) as never;
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) { if (this.contentEditable === 'true' && !this.hasAttribute('tabindex')) this.setAttribute('tabindex', '-1'); focus.call(this, o); };
});
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const ph = (doc: Doc, kind: Caption['ph']) => [...doc.captions.values()].find((c) => c.ph === kind)!;
const say = (doc: Doc, kind: Caption['ph'], text: string) => doc.edit('t', () => doc.updateCaption(ph(doc, kind).id, { runs: [{ text }] }));

/** A deck of title-and-content slides with these titles, each with a line of text. */
function deckOf(...titles: string[]): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('title-content');
  for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
  titles.forEach((t, i) => { say(d.docOf(i), 'title', t); say(d.docOf(i), 'body', `Text ${i + 1}`); });
  d.go(0);
  return d;
}

// ---------------------------------------------------------------- Animate Reaction

describe('Insert on Slide in Animate Reaction', () => {
  type Inside = { video(): Promise<unknown>; frames(): unknown; makeClip(): unknown; build(): void; d: HTMLDialogElement };
  const clip = { mp4: new Uint8Array([1]), still: new Uint8Array([2]), w: 10, h: 10 };
  /** The window open, making a video at once (or, `gif`, none: a GIF is made instead). */
  function open(gif = false) {
    let slide: object = { n: 1 };
    const placed = vi.fn(), flash = vi.fn();
    const dlg = new AnimateDialog({
      doc: () => new Doc(), renderer: () => null, selectedAtoms: () => new Set(), setMorph: noop, name: () => 'Scheme', flash,
      onSlide: () => true, slide: () => slide, putOnSlide: placed,
    } as never);
    const inside = dlg as unknown as Inside;
    inside.build();
    inside.d.showModal();
    inside.video = async () => (gif ? null : clip);
    inside.makeClip = () => null;
    inside.frames = () => ({ n: 1, w: 10, h: 10, at: () => ({ canvas: { toBlob: (f: (b: unknown) => void) => f({ arrayBuffer: async () => new ArrayBuffer(1) }) } }) });
    const button = () => [...inside.d.querySelectorAll('button')].find((b) => b.textContent === 'Insert on Slide')!;
    return { dlg, inside, placed, button, other: () => { slide = { n: 2 }; } };
  }
  const settle = async () => { for (let i = 0; i < 10; i++) await flushed(); };

  it('puts nothing on a slide once its window is closed, or another slide shows', async () => {
    for (const gif of [false, true]) for (const how of ['close', 'slide'] as const) {
      const t = open(gif);
      const p = pausingAt(t.inside, 'video', () => { if (how === 'close') t.dlg.close(); else t.other(); });
      t.button().click();
      await settle();
      expect(p.calls()).toBe(1);
      expect(t.placed, `${gif ? 'GIF' : 'video'}, ${how}`).not.toHaveBeenCalled();
      if (how === 'slide') expect(t.inside.d.querySelector('.animate-status')!.textContent).toMatch(/not inserted: another slide/);
      t.dlg.close();
    }
    // (left alone, it goes on)
    const t = open();
    t.button().click();
    await settle();
    expect(t.placed).toHaveBeenCalledTimes(1);
  });

  it('a GIF is not put on another slide that came up while it was made', async () => {
    const { encodeGif } = await import('../src/morph/gif');
    const t = open(true);
    const r = await changeWhileAwaiting(async (pause) => {
      vi.mocked(encodeGif).mockImplementationOnce(async () => { await pause(); return new Uint8Array([1]); });
      t.button().click();
      await settle();
    }, () => { t.other(); });
    expect(r.error).toBeUndefined();
    expect(t.placed).not.toHaveBeenCalled();
    t.dlg.close();
  });

  it('a second click while the clip is being made does not insert it twice', async () => {
    const t = open();
    const g = gate();
    t.inside.video = async () => { await g.promise; return clip; };
    t.button().click();
    expect(t.button().disabled).toBe(true);
    t.button().click();
    g.open();
    await settle();
    expect(t.placed).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- Animation Painter

describe('Animation Painter', () => {
  function ribbon(d: Deck) {
    const page = new DOMParser().parseFromString(readFileSync(join(__dirname, '..', 'index.html'), 'utf8'), 'text/html');
    page.querySelectorAll('script').forEach((s) => s.remove());
    document.body.replaceChildren(...[...page.body.childNodes].map((n) => document.importNode(n, true)));
    let sel = noSel();
    const ui = new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
      deck: () => d, doc: () => d.host, selection: () => sel, select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}),
    } as never) as unknown as { selectionChanged(): void; pick(i: number): void; startPainter(sticky: boolean): void; removePicked(): void };
    return { ui, select: (id: number) => { sel = noSel(); sel.captions.add(id); ui.selectionChanged(); } };
  }
  const animsOf = (d: Deck) => d.current!.anims ?? [];

  it('leaves the ribbon and Remove on the object painted, not the one copied from', () => {
    const d = deckOf('One');
    const a = ph(d.host, 'title').id, b = ph(d.host, 'body').id;
    expect(slideParts(d.host).length).toBe(2);
    d.setAnims([newAnim({ kind: 'caption', id: a }, 'fly'), newAnim({ kind: 'caption', id: b }, 'wipe')], 'Animate');
    const t = ribbon(d);
    t.select(a);
    t.ui.pick(0);
    t.ui.startPainter(false);
    t.select(b);
    expect(animsOf(d).map((x: Anim) => [x.target.id, x.effect])).toEqual([[a, 'fly'], [b, 'fly']]);
    t.ui.removePicked();
    expect(animsOf(d).map((x: Anim) => x.target.id)).toEqual([a]);
  });

  it('paints the same object of a duplicated slide', () => {
    const d = deckOf('One');
    const a = ph(d.host, 'title').id;
    d.setAnims([newAnim({ kind: 'caption', id: a }, 'fly')], 'Animate');
    d.duplicate();
    d.setAnims([], 'Remove');
    const copy = d.index;
    d.go(0);
    const t = ribbon(d);
    t.select(a);
    t.ui.startPainter(true);
    // (not onto itself, on its own slide)
    t.select(a);
    expect(animsOf(d)).toHaveLength(1);
    d.go(copy);
    expect(animsOf(d)).toHaveLength(0);
    t.select(a);
    expect(animsOf(d).map((x: Anim) => [x.target.id, x.effect])).toEqual([[a, 'fly']]);
  });
});

// ---------------------------------------------------------------- typing on a slide

describe('the typing caret', () => {
  it('is the color of the text typed there, so it shows on a dark slide', () => {
    /** The color of the last box filled as the editor is drawn: the caret, drawn last. */
    const caret = (runs: { text: string; color?: string }[], defaults: { color?: string }) => {
      const host = document.createElement('div');
      document.body.replaceChildren(host);
      const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: noop };
      const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs }, defaults, noop, 0);
      ed.ed.setCaret(runs.reduce((n, r) => n + r.text.length, 0));
      let fill = '', last = '';
      const ctx = new Proxy({}, {
        get: (_t, k) => (k === 'fillRect' ? () => { last = fill; } : k === 'measureText' ? () => ({ width: 5 }) : noop),
        set: (_t, k, v) => { if (k === 'fillStyle') fill = String(v); return true; },
      }) as unknown as CanvasRenderingContext2D;
      ed.draw(ctx);
      return last;
    };
    expect(caret([{ text: 'On a dark slide', color: '#ffffff' }], {})).toBe('#ffffff');
    expect(caret([{ text: 'White from the template' }], { color: '#f4f6fa' })).toBe('#f4f6fa');
    expect(caret([{ text: 'a' }, { text: 'b', color: '#ff0000' }], { color: '#ffffff' })).toBe('#ff0000');
    expect(caret([{ text: 'Plain' }], {})).toBe('#000');
  });
});

// ---------------------------------------------------------------- Slide Master view

describe('the Slide Master panel', () => {
  function panelOn(decks: Deck[]) {
    const el = document.createElement('div');
    document.body.append(el);
    let k = 0, picked: Caption[] = [];
    const panel = new MasterPanel(el, { deck: () => decks[k], doc: () => decks[k].host, picked: () => picked, finishTyping: noop, pickPicture: async () => null });
    return { el, panel, show: (i: number) => { k = i; panel.refresh(); }, pick: (c: Caption[]) => { picked = c; panel.refresh(); } };
  }

  it('changes the presentation on the screen after switching tabs, not the one before', () => {
    const [a, b] = [deckOf('A'), deckOf('B')];
    for (const d of [a, b]) { d.openMasterView(); d.go(0); }
    const t = panelOn([a, b]);
    t.show(0);
    t.show(1);
    const size = t.el.querySelector<HTMLInputElement>('input[aria-label="Subtitle size"]')!;
    const was = a.master.subtitleSize;
    size.value = '31';
    size.dispatchEvent(new Event('change'));
    expect(b.master.subtitleSize).toBe(31);
    expect(a.master.subtitleSize).toBe(was);
  });

  it('Reset Placeholder to Master gives each picked placeholder its own kind\'s bullets and spacing', () => {
    const reset = (how: (el: HTMLElement) => HTMLButtonElement) => {
      const d = deckOf('A');
      d.openMasterView('title-content');
      const title = ph(d.host, 'title'), body = ph(d.host, 'body');
      const bulleted = body.paras?.[0]?.list;
      expect(bulleted).toBe('bullet');
      expect(title.paras?.[0]?.list).toBeUndefined();
      // (the title is the first picked; its own bullet shows the arrow beside Bullets)
      d.host.edit('Bullets', () => d.host.updateCaption(title.id, { paras: [{ list: 'number' }] }));
      const t = panelOn([d]);
      t.pick([ph(d.host, 'title'), ph(d.host, 'body')]);
      how(t.el).click();
      t.el.remove();
      return [ph(d.host, 'title').paras?.[0]?.list, ph(d.host, 'body').paras?.[0]?.list];
    };
    const wide = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.mp-wide')].find((b) => b.textContent === 'Reset Placeholder to Master')!;
    const arrow = (el: HTMLElement) => [...el.querySelectorAll('.mp-row')].find((r) => r.querySelector('.mp-label')?.textContent === 'Bullets')!.querySelector<HTMLButtonElement>('.mp-reset')!;
    expect(reset(wide)).toEqual([undefined, 'bullet']);
    expect(reset(arrow)).toEqual([undefined, 'bullet']);
  });
});

// ---------------------------------------------------------------- Notes Page view

describe('Notes Page view', () => {
  it('the first note on a slide leaves the pages in place, so the box clicked next gets the cursor', () => {
    const d = deckOf('One', 'Two');
    const host = document.createElement('div');
    document.body.append(host);
    const view = new NotesPageView(host, { deck: () => d, open: noop });
    // (as the app does: whether a slide has a note is in the slide list, and a change there draws the pages again)
    d.onChange = () => view.rebuild();
    view.show(true);
    const boxes = () => [...host.querySelectorAll<HTMLTextAreaElement>('textarea')];
    const [first, second] = boxes();
    first.focus();
    first.value = 'Mention the workup';
    second.focus();
    expect(d.slides[0].notes).toBe('Mention the workup');
    expect(boxes()[1]).toBe(second);
    expect(document.activeElement).toBe(second);
    // (any other change still draws the pages again)
    second.blur();
    d.addSlide('title-content');
    expect(boxes()).toHaveLength(3);
  });
});

// ---------------------------------------------------------------- Format Background

describe('Add Stop in Format Background', () => {
  it('puts a stop between two see-through ones in as see-through as they are', () => {
    const shown: Background[] = [];
    const stops: GradientStop[] = [{ pos: 0, color: '#000000', transparency: 0.7 }, { pos: 1, color: '#204060', transparency: 0.9 }];
    void formatBackground({
      current: { kind: 'gradient', shape: 'linear', angle: 90, stops }, own: true, hideGraphics: false, count: 1, textColour: '#000000', aspect: 16 / 9,
      pickPicture: async () => null, preview: (_c, _w, _h, bg) => { shown.push(bg); },
    });
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add Stop')!.click();
    const bg = shown.at(-1) as Extract<Background, { kind: 'gradient' }>;
    expect(bg.stops).toHaveLength(3);
    expect(bg.stops[1].pos).toBe(0.5);
    expect(bg.stops[1].transparency).toBeCloseTo(0.8, 6);
    expect(bg.stops[1].color).toBe('#102030');
  });
});

// ---------------------------------------------------------------- the Animate Steps suggestion

describe('× on the Animate Steps suggestion', () => {
  function hint() {
    let slide: object = { n: 1 }, shapes = [1], version = 1;
    const h = new BuildHint({
      onSlide: () => true, slide: () => slide, doc: () => ({ version }) as never, measure: () => ({}) as never,
      scope: () => ({ scope: { atoms: new Set(), captions: new Set(), arrows: new Set(steps.arrows), shapes: new Set(shapes) }, smart: true }),
      anims: () => [], screenRect: (r: never) => r, area: () => ({ x1: 0, y1: 0, x2: 100, y2: 100 }), run: noop,
    } as never);
    const el = document.querySelector<HTMLElement>('.build-hint')!;
    return { h, el, go: (s: object) => { slide = s; version++; h.refresh(); }, scheme: (...ids: number[]) => { shapes = ids; h.refresh(); }, dismiss: () => el.querySelector<HTMLButtonElement>('.bh-x')!.click() };
  }
  it('hides it for that scheme only: not on a copy of the slide, nor for another scheme without arrows', () => {
    steps.arrows = [5];
    const t = hint(), slide = {}, copy = {};
    t.go(slide);
    expect(t.el.hidden).toBe(false);
    t.dismiss();
    t.go(slide);
    expect(t.el.hidden).toBe(true);
    t.go(copy);
    expect(t.el.hidden).toBe(false);
    // two Smart Schemes without arrows on one slide
    steps.arrows = [];
    t.scheme(10, 11);
    t.dismiss();
    t.scheme(20, 21);
    expect(t.el.hidden).toBe(false);
    t.scheme(10, 11, 12);
    expect(t.el.hidden).toBe(true);
  });
});

// ---------------------------------------------------------------- the Chart Pane

describe('the Chart Pane', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
  });
  afterEach(() => { closeChartPane(); vi.unstubAllGlobals(); });

  it('closing it after an Undo in it changes nothing on the page, so Redo still works', () => {
    let now: ChartBox = newChartBox('column');
    const undo: ChartBox[] = [];
    let redo: ChartBox[] = [];
    const page: ChartBinding = {
      current: () => now,
      // (a picture made again is not a step of its own, but like any change it empties Redo: Doc.amend)
      commit: (x, _final, pictureOnly) => { if (!pictureOnly) undo.push(now); redo = []; now = sizedBox(x, now.chart.w * 0.75, now.chart.h * 0.75); },
      remove: noop, undo: () => { const was = undo.pop(); if (was) { redo.push(now); now = was; } }, redo: noop, closed: noop,
    };
    openChartPane(page, noop);
    const pane = document.getElementById('chart-pane')!;
    pane.querySelector<HTMLButtonElement>('.cpane-kinds [data-kind="line"]')!.click();
    vi.advanceTimersByTime(400);
    expect(now.chart.kind).toBe('line');
    pane.querySelector('.cpane-kinds')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(now.chart.kind).toBe('column');
    expect(redo).toHaveLength(1);
    closeChartPane();
    expect(redo).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- Outline View

describe('Outline View', () => {
  function outline(d: Deck) {
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => d, go: (i) => d.go(i), focusSlide: noop });
    view.show(true);
    const box = (i: number, what: 'title' | 'body') => parent.querySelectorAll<HTMLElement>(`.ol-${what}`)[i];
    const type = (el: HTMLElement, text: string) => { el.focus(); el.textContent = text; el.dispatchEvent(new Event('input')); el.blur(); };
    return { view, box, type };
  }
  /** Another slide's text changed by a command, as a citation style renumbers them all. */
  const renumber = (d: Deck, i: number) => d.editSlides('Citation Style', [i], (doc) => { doc.updateCaption(ph(doc, 'title').id, { runs: [{ text: 'Two (Smith, 2020)' }] }); });

  it('clicking into a row that shows old text, and out again, leaves the slide as it is', () => {
    const d = deckOf('One', 'Two [1]');
    const t = outline(d);
    renumber(d, 1);
    const title = t.box(1, 'title');
    title.focus();
    title.blur();
    expect(slideOutline(d.docOf(1)).title).toBe('Two (Smith, 2020)');
    // typing in the row's text writes the text alone
    t.type(t.box(1, 'body'), 'More text');
    expect(slideOutline(d.docOf(1))).toEqual({ title: 'Two (Smith, 2020)', body: [{ text: 'More text', level: 0 }] });
  });

  it('a row shows what a command changed on its slide, keeping the boxes and what is being typed', () => {
    const d = deckOf('One', 'Two [1]', 'Three');
    const t = outline(d);
    d.onChange = () => (t.view as { sync?(): void }).sync?.();
    const title = t.box(1, 'title');
    const typing = t.box(2, 'body');
    typing.focus();
    typing.textContent = 'half a wo';
    typing.dispatchEvent(new Event('input'));
    renumber(d, 1);
    expect(t.box(1, 'title')).toBe(title);
    expect(title.textContent).toBe('Two (Smith, 2020)');
    d.editSlides('Replace All', [2], (doc) => { doc.updateCaption(ph(doc, 'title').id, { runs: [{ text: 'Third' }] }); });
    expect(t.box(2, 'title').textContent).toBe('Third');
    expect(typing.textContent).toBe('half a wo');
    typing.blur();
    expect(slideOutline(d.docOf(2))).toEqual({ title: 'Third', body: [{ text: 'half a wo', level: 0 }] });
    d.undo();
    expect(typing.textContent).toBe('Text 3');
  });

  it('every change to a presentation brings its rows up to date', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('function deckChanged(deck: Deck): void {');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const sync = vi.fn();
    const list = { rebuild: noop, switched: noop, refresh: noop };
    const run = new Function('deps', `with (deps) { ${js}; return deckChanged; }`)({
      deckWatchers: [], slideListKey: () => 'k', listKey: 'k', masterSeen: 1, indexSeen: 0, slideList: list, sorterList: list, sorterOn: false,
      outlineView: { rebuild: noop, mark: noop, sync }, notesView: { rebuild: noop, sync: noop }, showSlideState: noop, showDesignState: noop, showMasterView: noop,
      ws: { active: { mode: 'slides' }, noteChange: noop }, document,
      // (the notes box, which follows the slide while nothing is being typed in it)
      notesFor: null, notesBox: { value: '' }, showNotes: noop,
    }) as (d: unknown) => void;
    run({ master: 1, index: 0 });
    expect(sync).toHaveBeenCalledTimes(1);
    run({ master: 1, index: 1 });
    expect(sync).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------- Design mode

describe('the shape library', () => {
  it('puts the enlarged picture away when the shapes under the mouse are replaced', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    document.body.append(el);
    void new DesignLibrary(el, noop);
    const preview = () => document.querySelector<HTMLElement>('.dl-preview');
    el.querySelector('.dl-shape')!.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(500);
    expect(preview()!.hidden).toBe(false);
    const search = el.querySelector<HTMLInputElement>('input')!;
    search.value = 'nothing has this name';
    search.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(500);
    expect(el.querySelector('.dl-shape')).toBeNull();
    expect(preview()!.hidden).toBe(true);
  });
});

describe('Page Size', () => {
  const sizes = (current: { w: number; h: number }) => {
    const got = pickDesignSize('Page Size', current);
    const d = document.querySelector<HTMLDialogElement>('dialog.design-size')!;
    const [w, h] = d.querySelectorAll<HTMLInputElement>('.ds-num');
    const unit = d.querySelector('select')!;
    return {
      w, h, unit: (u: string) => { unit.value = u; unit.dispatchEvent(new Event('change')); },
      type: (i: HTMLInputElement, v: string) => { i.value = v; i.dispatchEvent(new Event('input')); },
      apply: () => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); return got; },
    };
  };
  it('Apply without a change keeps a custom size, and the unit shows it as it is', async () => {
    // 85 mm × 50 mm: 240.9 × 141.7 pt (1 in = 72 pt = 25.4 mm)
    const size = { w: 240.9, h: 141.7 };
    expect(await sizes(size).apply()).toEqual(size);
    const t = sizes(size);
    t.unit('mm');
    expect(Number(t.w.value)).toBeCloseTo(85, 1);
    expect(t.w.value).not.toBe('85.09');
    // one side typed: the other stays
    t.type(t.h, '60');
    expect(await t.apply()).toEqual({ w: 240.9, h: 170.1 });
    // an emptied box is still asked for
    const e = sizes(size);
    e.type(e.w, '');
    void e.apply();
    expect(document.querySelector('dialog.design-size .name-status')!.textContent).toMatch(/Each side must be/);
  });
});

// ---------------------------------------------------------------- windows

describe('Save Views in Key Views', () => {
  it('keeps the real 3-D shape ticked while it is still being built', async () => {
    const base = new Doc();
    base.edit('a', () => { base.addAtom(0, 0); base.addAtom(10, 0); });
    const g = gate<{ note: string }>();
    const open = () => {
      const got = askKeyViews({ base, views: [], dur: 1, real: () => g.promise });
      const d = document.querySelector<HTMLDialogElement>('dialog.key-views')!;
      return { got, box: d.querySelector<HTMLInputElement>('input[name=real]')!, save: () => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })) };
    };
    const t = open();
    t.box.checked = true;
    t.box.dispatchEvent(new Event('change'));
    t.save();
    expect((await t.got)!.real).toBe(true);
    // a shape that couldn't be built is not asked for
    const u = open();
    u.box.checked = true;
    u.box.dispatchEvent(new Event('change'));
    g.open({ note: 'It could not be built.' });
    await flushed();
    u.save();
    expect((await u.got)!.real).toBe(false);
  });
});

describe('the Playback window', () => {
  const apply = async (m: Media, change: (d: HTMLDialogElement, vol: HTMLSelectElement) => void) => {
    const got = editMedia(m);
    const d = document.querySelector<HTMLDialogElement>('dialog.media-dialog')!;
    const vol = [...d.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'Medium'))!;
    change(d, vol);
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Apply')!.click();
    return (await got)!;
  };
  it('keeps a file\'s own volume when something else is changed', async () => {
    const m: Media = { src: 'data:video/mp4;base64,', vol: 0.5 };
    const trimmed = await apply(m, (d, vol) => {
      expect(vol.value).toBe('50%');
      d.querySelector<HTMLInputElement>('input[type=number]')!.value = '2';
    });
    expect(trimmed).toMatchObject({ vol: 0.5, trimStart: 2 });
    expect((await apply({ ...m, vol: 0.333 }, noop)).vol).toBe(0.333);
    expect(await apply({ ...m, mute: true }, noop)).toMatchObject({ vol: 0.5, mute: true });
    // a volume chosen is that volume
    expect((await apply(m, (_d, vol) => { vol.value = 'Medium'; })).vol).toBe(0.66);
    expect((await apply(m, (_d, vol) => { vol.value = 'High'; })).vol).toBeUndefined();
    expect((await apply(m, (_d, vol) => { vol.value = 'Mute'; })).mute).toBe(true);
  });
});
