// @vitest-environment jsdom
// Slides: zooms, a long title on a band, Align Text after another layout, and text hidden in a locked figure
// (coordinators #2207). What is expected is what each command says it does; no chemistry values.
import { describe, expect, it, vi } from 'vitest';

/** What a slide is painted as here: its number and its zooms' pictures. */
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: { said?: string }, _w: number, _h: number, _d: number, page: { index: number }, doc: { shapes: Map<number, { src?: string; zoom?: object }>; captions: Map<number, { runs: { text: string }[] }> }) => {
    c.said = `${page.index}${[...doc.captions.values()].map((x) => x.runs.map((r) => r.text).join('')).join('')}(${[...doc.shapes.values()].filter((s) => s.zoom).map((s) => atob(s.src!.split(',')[1])).join('')})`;
    return { x: 0, y: 0, k: 1 };
  },
}));
vi.mock('../src/render/canvas-url', async (orig) => ({ ...(await orig<typeof import('../src/render/canvas-url')>()), canvasPngUrl: (c: { said?: string }) => `data:image/png;base64,${btoa(c.said ?? '')}` }));
vi.mock('../src/render/images', async (orig) => ({ ...(await orig<typeof import('../src/render/images')>()), imageLoading: () => false, picturesDecoded: async () => undefined }));

import { Doc, applyBase, type Caption } from '../src/model';
import { Deck, decorShapes, placeholderRect, textStyles } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';
import { refreshZooms, zoomsOn, zoomsReady } from '../src/deck/zoom';
import { layoutText, PPT_SINGLE } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { LayersPanel } from '../src/ui/layers-panel';
import { ShowActions } from '../src/ui/show-actions';

const noop = () => {};
const rect = { x1: 0, y1: 0, x2: 10, y2: 10 };

describe('A zoom that comes back', () => {
  const show = () => {
    const player = { i: 1, played: { done: 2, fired: [['t', 1]] }, zoom: vi.fn(), slidePlace: { x: 0, y: 0, k: 1 }, beforeNextSlide: undefined as undefined | (() => boolean), first: 0, last: 5, after: (i: number) => i + 1 };
    const zoomed = vi.fn();
    const a = new ShowActions({ slides: Array.from({ length: 6 }, (_, i) => ({ id: i + 1 })) } as never, player as never, document.createElement('canvas'), { go: noop, next: noop, prev: noop, end: noop, open: noop, zoomed } as never);
    return { a, player, zoomed };
  };
  it('comes back to the steps its slide had played, in the audience\'s window too', () => {
    const { a, player, zoomed } = show();
    a.follow('#slide=5', { back: true, rect, id: 9 });
    Object.assign(player, { i: 4, played: { done: 7 } });
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.zoom.mock.lastCall).toEqual([1, rect, true, 9, { done: 2, fired: [['t', 1]] }]);
    expect(zoomed.mock.lastCall!.slice(0, 3)).toEqual([1, rect, true]);
    expect(zoomed.mock.lastCall!.slice(4)).toEqual([9, { done: 2, fired: [['t', 1]] }]);
  });
  it('plays on from there, and is never past the last step', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank');
    let id = 0;
    d.host.edit('Box', () => { id = d.host.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 60, y2: 60 } as never).id; });
    const step = (effect: string) => ({ target: { kind: 'shape', id }, effect, start: 'click', dur: 0.1, delay: 0 });
    d.slides[0].anims = [step('fade'), step('pulse')] as never;
    d.addSlide('blank');
    d.go(0);
    const p = new Player(document.createElement('canvas'), d);
    p.show(0);
    expect(p.stepCount).toBe(2);
    p.zoom(1, rect);
    p.zoom(0, rect, true, id, { done: 1 });
    expect(p.done).toBe(1);
    p.zoom(0, rect, true, id, { done: 5 });
    expect(p.done).toBe(2);
    // (what its triggers brought in too)
    p.zoom(0, rect, true, id, { done: 1, fired: [['shape:1', 1]] });
    expect(p.played).toEqual({ done: 1, fired: [['shape:1', 1]] });
    p.zoom(1, rect);
    expect(p.played).toEqual({ done: 0 });
    p.stop();
  });
});

describe('A zoom to a slide with a zoom of its own', () => {
  it('shows that slide with its zoom as it is now', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank');
    d.addSlide('blank');
    d.addSlide('blank');
    const zoom = (on: number, to: number) => d.docOf(on).edit('Zoom', () => { d.docOf(on).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: `data:image/png;base64,${btoa('old')}`, link: `#slide=${d.slides[to].id}`, zoom: {} } as never); });
    zoom(0, 1);
    zoom(1, 2);
    d.docOf(2).edit('Text', () => { d.docOf(2).addCaption({ x: 10, y: 10, runs: [{ text: 'New' }], justify: 'left' }); });
    // (as every save does: the pictures waited for, then all made again)
    await zoomsReady(d);
    refreshZooms(d);
    expect(atob(zoomsOn(d.docOf(1))[0].src!.split(',')[1])).toBe('2New()');
    expect(atob(zoomsOn(d.docOf(0))[0].src!.split(',')[1])).toBe('1(2New())');
  });
  it('ends where slides zoom to each other', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank');
    d.addSlide('blank');
    for (const [on, to] of [[0, 1], [1, 0]]) d.docOf(on).edit('Zoom', () => { d.docOf(on).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: 'data:image/png;base64,', link: `#slide=${d.slides[to].id}`, zoom: {} } as never); });
    await zoomsReady(d);
    expect(zoomsOn(d.docOf(0))).toHaveLength(1);
  });
});

const steel = SLIDE_TEMPLATES.find((t) => t.id === 'steel-band')!;
const plain = SLIDE_TEMPLATES.find((t) => applyTemplate(Deck.blank(new Doc()).master, t).decor !== 'title-band')!;
const LONG = 'Palladium-catalyzed cross-coupling of aryl halides with boronic acids in water at room temperature, its scope in the substrates and the mechanism of the slow step, with every control experiment that was run';

describe('Steel Band ▸ a long title', () => {
  const titleOf = (d: Deck): Caption => [...d.host.captions.values()].find((c) => c.ph === 'title')!;
  /** The top of the title's first line and the bottom of its last, as drawn. */
  const drawn = (d: Deck) => {
    const c = titleOf(d), base = textStyles(d.master, d.slides[0].layout).title;
    const lay = layoutText({ ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE }, base.size!, (t, s, _f, st) => arialWidth(t, s, st.includes('bold')));
    return { y1: c.y + lay.box.y1 - lay.lines[0].y, y2: c.y + lay.box.y2 - lay.lines[0].y, scale: lay.fontScale ?? 1 };
  };
  const type = (d: Deck, text: string) => d.host.edit('Type', () => d.host.updateCaption(titleOf(d).id, { runs: [{ text }] }));
  const deck = (t = steel) => { const d = Deck.blank(new Doc()); d.attach(); d.setLayout('title-content'); d.setMaster(applyTemplate(d.master, t)); return d; };
  const onBand = (d: Deck) => {
    const band = decorShapes(d.size, d.master, 'title-content')[0] as { y1: number; y2: number }, at = drawn(d);
    // (the title's box on this layout, as an empty title has it)
    const box = placeholderRect(titleOf(deck()), textStyles(d.master, 'title-content').title);
    expect(at.scale).toBeLessThan(1);
    expect(at.y1).toBeGreaterThanOrEqual(box.y1 - 0.5);
    expect(at.y2).toBeLessThanOrEqual(box.y2 + 0.5);
    expect(at.y1).toBeGreaterThanOrEqual(band.y1 - 0.5);
    expect(at.y2).toBeLessThanOrEqual(band.y2 + 0.5);
  };
  it('stays in its box on the band when it is made smaller to fit', () => {
    const d = deck();
    type(d, LONG);
    onBand(d);
  });
  it('and so does one typed before the template was chosen; without it the title is back at its size and place', () => {
    const d = deck(plain), was = titleOf(d);
    type(d, LONG);
    const before = titleOf(d);
    d.setMaster(applyTemplate(d.master, steel));
    onBand(d);
    d.setMaster(applyTemplate(d.master, plain));
    const now = titleOf(d);
    expect([now.fit, now.inBox]).toEqual([undefined, undefined]);
    expect(now.y).toBeCloseTo(before.y, 3);
    expect(now.y).toBeCloseTo(was.y, 3);
  });
  it('and its box is where the layout has it, whatever its text is', () => {
    const d = deck(), base = () => textStyles(d.master, 'title-content').title, box = placeholderRect(titleOf(d), base());
    type(d, LONG);
    const now = placeholderRect(titleOf(d), base());
    for (const k of ['x1', 'y1', 'x2', 'y2'] as const) expect(now[k]).toBeCloseTo(box[k], 3);
  });
});

describe('Align Text ▸ another layout', () => {
  it('stays when a subtitle becomes a text box of the new layout', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('title');
    const sub = [...d.host.captions.values()].find((c) => c.ph === 'subtitle')!;
    d.host.edit('Align Text', () => d.host.updateCaption(sub.id, { runs: [{ text: 'Example Lab' }], inBox: { l: 0, t: 0, r: 0, b: 0, anchor: 'b', dy: 0 } }));
    d.setLayout('title-content');
    const now = d.host.captions.get(sub.id)!;
    expect(now.ph).toBe('body');
    expect(now.inBox?.anchor).toBe('b');
    d.setLayout('title');
    expect([d.host.captions.get(sub.id)!.ph, d.host.captions.get(sub.id)!.inBox?.anchor]).toEqual(['subtitle', 'b']);
  });
});

describe('Selection Pane ▸ text hidden on its own in a locked figure', () => {
  const rows = (figure: object, hidden: boolean) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const c = doc.addCaption({ x: 160, y: 160, runs: [{ text: 'TS' }], justify: 'left', ...(hidden ? { hidden: true } : {}) }).id;
      doc.addShape({ kind: 'rect', x1: 150, y1: 150, x2: 250, y2: 250, energy: {}, ...figure, frame: { atoms: [], captions: [c], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const section = document.createElement('section');
    const panel = new LayersPanel(section, { select: noop, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    panel.show(doc, true);
    return section.textContent!.includes('TS');
  };
  it('has a row, to show it again', () => {
    expect(rows({ locked: true }, true)).toBe(true);
  });
  it('but not where it shows, or its whole figure is hidden', () => {
    expect(rows({ locked: true }, false)).toBe(false);
    expect(rows({ hidden: true }, true)).toBe(false);
  });
});
