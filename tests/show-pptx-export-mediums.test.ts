// @vitest-environment jsdom
//
// Slide show, presenter view, Header and Footer, PowerPoint files and printed SVG: medium fixes
// (batches #814, #981, #982, #983). Values are the test's own settings (no chemistry values).

import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({ ...(await orig<typeof import('../src/deck/slide-view')>()), paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

import { Doc } from '../src/model';
import { Deck, dateText, slideDate, type Master } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Player } from '../src/deck/playback';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';

const noop = () => undefined;
const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;

afterEach(() => { vi.restoreAllMocks(); });

describe('videos in the slide show (#873)', () => {
  it('play a data: URL from a blob: URL, let go when the show stops', () => {
    const host0 = new Doc();
    const d = Deck.blank(host0);
    d.attach();
    d.setLayout('blank' as never);
    const made: string[] = [], revoked: string[] = [];
    const U = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const was = { c: U.createObjectURL, r: U.revokeObjectURL };
    U.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
    U.revokeObjectURL = (u: string) => { revoked.push(u); };
    try {
      const canvas = document.createElement('canvas');
      const host = document.createElement('div');
      host.append(canvas);
      document.body.append(host);
      HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = noop;
      const doc = d.docOf(0);
      doc.edit('video', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } } as never));
      (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
      const p = new Player(canvas, d);
      p.resize(960, 540, 1);
      p.show(0);
      const v = host.querySelector('video')!;
      expect(v.getAttribute('src')).toBe('blob:test/0');
      p.stop();
      expect(host.querySelector('video')).toBeNull();
      expect(revoked).toEqual(['blob:test/0']);
      host.remove();
    } finally {
      U.createObjectURL = was.c;
      U.revokeObjectURL = was.r;
    }
  });
});

describe('videos in the slide show, shown again (#873)', () => {
  it('a slide\'s video lets its blob: URL go when the slide is left, and makes another when it is shown again', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank' as never);
    d.addSlide('blank');
    const made: string[] = [], revoked: string[] = [];
    const U = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const was = { c: U.createObjectURL, r: U.revokeObjectURL };
    U.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
    U.revokeObjectURL = (u: string) => { revoked.push(u); };
    try {
      const canvas = document.createElement('canvas');
      const host = document.createElement('div');
      host.append(canvas);
      document.body.append(host);
      HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = noop;
      const doc = d.docOf(0);
      doc.edit('video', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } } as never));
      (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
      const p = new Player(canvas, d);
      p.resize(960, 540, 1);
      p.show(0);
      p.show(1);
      expect(host.querySelector('video')).toBeNull();
      // (left: its copy of the file is not kept for the rest of the show)
      expect(revoked).toEqual(['blob:test/0']);
      p.show(0);
      expect(host.querySelector('video')!.getAttribute('src')).toBe('blob:test/1');
      expect(made).toEqual(['blob:test/0', 'blob:test/1']);
      p.stop();
      expect(revoked).toEqual(['blob:test/0', 'blob:test/1']);
      host.remove();
    } finally {
      U.createObjectURL = was.c;
      U.revokeObjectURL = was.r;
    }
  });
});

describe('a sound playing across slides in the slide show (#873)', () => {
  it('keeps its blob: URL while it plays on the next slide, and lets it go when the show stops', () => {
    vi.useFakeTimers();
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank' as never);
    d.addSlide('blank');
    const made: string[] = [], revoked: string[] = [];
    const U = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const was = { c: U.createObjectURL, r: U.revokeObjectURL };
    U.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
    U.revokeObjectURL = (u: string) => { revoked.push(u); };
    const playing = new WeakSet<object>();
    const paused = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'paused');
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get() { return !playing.has(this); } });
    try {
      const canvas = document.createElement('canvas');
      const host = document.createElement('div');
      host.append(canvas);
      document.body.append(host);
      HTMLMediaElement.prototype.play = function () { playing.add(this); return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = function () { playing.delete(this); };
      const doc = d.docOf(0);
      doc.edit('sound', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 40, y2: 40, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:audio/mpeg;base64,AAAA', audio: true, across: true } } as never));
      (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
      const p = new Player(canvas, d);
      p.resize(960, 540, 1);
      p.show(0);
      expect(host.querySelector('audio')!.getAttribute('src')).toBe('blob:test/0');
      p.next();
      vi.advanceTimersByTime(100);
      expect(host.querySelector('audio')!.paused).toBe(false);
      expect(revoked).toEqual([]);
      p.stop();
      expect(revoked).toEqual(['blob:test/0']);
      host.remove();
    } finally {
      U.createObjectURL = was.c;
      U.revokeObjectURL = was.r;
      if (paused) Object.defineProperty(HTMLMediaElement.prototype, 'paused', paused);
      vi.useRealTimers();
    }
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const pptxOpts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

describe('Header and Footer > Apply with a date (#965)', () => {
  const three = () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('blank');
    d.addSlide('blank');
    // Apply to All: today's date, in the first form, on every slide
    d.setHeaderFooter({ ...d.master, dateFormat: 'datetime1' }, { number: false, footer: false, date: true });
    return d;
  };
  const shown = (m: Master, d: Deck | { slides: { hf?: Parameters<typeof slideDate>[1] }[] }, i: number) => dateText(slideDate(m, d.slides[i].hf), new Date(2026, 9, 22));
  const save = (d: Deck) => writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, hf: s.hf })) }, pptxOpts);

  it('puts fixed date text and a form of date on the picked slides alone, as one undo step', () => {
    const d = three();
    d.setHeaderFooter({ ...d.master, dateFixed: 'Draft date' }, { number: false, footer: false, date: true }, [1]);
    d.setHeaderFooter({ ...d.master, dateFormat: 'datetime4' }, { number: false, footer: false, date: true }, [2]);
    expect(d.master.dateFixed).toBeUndefined();
    expect(d.master.dateFormat).toBe('datetime1');
    // (datetime1 and datetime4 for 22 October 2026, as the Header and Footer window lists them)
    expect(shown(d.master, d, 0)).toBe('10/22/2026');
    expect(shown(d.master, d, 1)).toBe('Draft date');
    expect(shown(d.master, d, 2)).toBe('October 22, 2026');
    d.undo();
    expect(shown(d.master, d, 2)).toBe('10/22/2026');
    expect(shown(d.master, d, 1)).toBe('Draft date');
    d.undo();
    expect(shown(d.master, d, 1)).toBe('10/22/2026');
  });

  it('keeps each slide\'s own date through a PowerPoint file', async () => {
    const d = three();
    d.setHeaderFooter({ ...d.master, dateFixed: 'Draft date' }, { number: false, footer: false, date: true }, [1]);
    d.setHeaderFooter({ ...d.master, dateFormat: 'datetime4' }, { number: false, footer: false, date: true }, [2]);
    const back = readPptx(await save(d));
    expect(shown(back.master, back, 0)).toBe('10/22/2026');
    expect(shown(back.master, back, 1)).toBe('Draft date');
    expect(shown(back.master, back, 2)).toBe('October 22, 2026');
  });

  it('keeps a slide\'s own date through a PowerPoint file while its date is turned off', async () => {
    const d = three();
    d.setHeaderFooter({ ...d.master, dateFixed: 'Draft date' }, { number: false, footer: false, date: false }, [1]);
    const back = readPptx(await save(d));
    expect(back.slides[1].hf?.date).toBe(false);
    expect(shown(back.master, back, 1)).toBe('Draft date');
    expect(shown(back.master, back, 0)).toBe('10/22/2026');
  });

  it('keeps a slide\'s own form of date through a PowerPoint file while it shows fixed date text', async () => {
    const d = three();
    d.setHeaderFooter({ ...d.master, dateFormat: 'datetime4', dateFixed: 'Draft date' }, { number: false, footer: false, date: true }, [1]);
    expect(d.slides[1].hf?.dateFormat).toBe('datetime4');
    const back = readPptx(await save(d));
    expect(shown(back.master, back, 1)).toBe('Draft date');
    // (Update Automatically again: the slide's own form, not the master's)
    expect(back.slides[1].hf?.dateFormat).toBe('datetime4');
    expect(dateText({ dateFormat: back.slides[1].hf?.dateFormat }, new Date(2026, 9, 22))).toBe('October 22, 2026');
  });
});

describe('ending a slide show (#919)', () => {
  it('keeps the slide\'s keys off behind Slide Sorter and Notes Page', async () => {
    const { editorPausedAfterShow } = await import('../src/ui/slide-view-buttons');
    expect(editorPausedAfterShow({ view: 'normal', mode: 'slides', drawing: false })).toBe(false);
    expect(editorPausedAfterShow({ view: 'outline', mode: 'slides', drawing: false })).toBe(false);
    expect(editorPausedAfterShow({ view: 'sorter', mode: 'slides', drawing: false })).toBe(true);
    expect(editorPausedAfterShow({ view: 'notes', mode: 'slides', drawing: false })).toBe(true);
    expect(editorPausedAfterShow({ view: 'normal', mode: 'document', drawing: false })).toBe(true);
    expect(editorPausedAfterShow({ view: 'normal', mode: 'sheet', drawing: true })).toBe(false);
  });

  it('is where the app takes the editor\'s pause from when a show ends', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('presenter.onEnd = presenterView.onEnd');
    expect(at).toBeGreaterThan(0);
    const body = src.slice(at, src.indexOf('};', at));
    expect(body).toContain('editorPausedAfterShow(');
    expect(body).not.toContain('editor.paused = false');
  });
});

describe('right-to-left text in a printed SVG (#962)', () => {
  it('keeps the letters in the order the screen and the PDF show them', () => {
    // "shalom 123" in Hebrew, a right-to-left piece: by the Unicode Bidirectional Algorithm (UAX #9,
    // rules W2, N1, L2) the Hebrew word reads right to left and the number keeps its order, so from
    // the left the line shows 123, a space, then the word's letters last to first
    const word = '\u05E9\u05DC\u05D5\u05DD';
    const text = `${word} 123`;
    const item: Item = { kind: 'text', text, x: 10, y: 20, size: 12, family: 'Arial', bold: false, italic: false, color: '#000000', widths: [...text].map(() => 6), rtl: true };
    const svg = itemsToSvg([item], { x1: 0, y1: 0, x2: 200, y2: 100 });
    const el = /<text[^>]*>([^<]*)<\/text>/.exec(svg)!;
    // (wrapped in a left-to-right override, U+202D, and its end, U+202C, for a reader that ignores unicode-bidi)
    expect(el[1]).toBe(`\u202D123 ${[...word].reverse().join('')}\u202C`);
    expect(el[0]).toContain('unicode-bidi="bidi-override"');
    expect(el[0]).toContain('direction="ltr"');
    expect(el[0]).toContain('x="10"');
  });

  it('keeps Hebrew points after the letter they go with', () => {
    // "shalom" pointed: shin with qamats and shin dot, lamed, vav with holam, final mem. Turned round
    // for display, each point stays after its base letter (UAX #9, rule L3; points are nonspacing
    // marks, general category Mn, in the Unicode Character Database)
    const shin = '\u05E9\u05B8\u05C1', lamed = '\u05DC', vav = '\u05D5\u05B9', mem = '\u05DD';
    const text = shin + lamed + vav + mem;
    const item: Item = { kind: 'text', text, x: 10, y: 20, size: 12, family: 'Arial', bold: false, italic: false, color: '#000000', widths: [...text].map(() => 6), rtl: true };
    const el = /<text[^>]*>([^<]*)<\/text>/.exec(itemsToSvg([item], { x1: 0, y1: 0, x2: 200, y2: 100 }))!;
    expect(el[1]).toBe(`\u202D${mem}${vav}${lamed}${shin}\u202C`);
  });

  it('leaves left-to-right text as it was', () => {
    const item: Item = { kind: 'text', text: 'NaCl (aq)', x: 10, y: 20, size: 12, family: 'Arial', bold: false, italic: false, color: '#000000', widths: [...'NaCl (aq)'].map(() => 6) };
    const svg = itemsToSvg([item], { x1: 0, y1: 0, x2: 200, y2: 100 });
    expect(svg).toContain('>NaCl (aq)</text>');
    expect(svg).not.toContain('bidi-override');
  });
});

describe('a camera move on a slide with a video', () => {
  it.each([
    ['flying to the next place', (t0: number, dur: number) => ({ kind: 'fly', from: 0, to: 0, t0, dur })],
    ['going back (a click undone)', (t0: number, dur: number) => ({ kind: 'back', t0, dur, len: 1 })],
  ])('keeps the video\'s blob: URL through the move (%s) and uses it again after, rather than making the file again', (_what, move) => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank' as never);
    const made: string[] = [], revoked: string[] = [];
    const U = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const was = { c: U.createObjectURL, r: U.revokeObjectURL };
    U.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
    U.revokeObjectURL = (u: string) => { revoked.push(u); };
    try {
      const canvas = document.createElement('canvas');
      const host = document.createElement('div');
      host.append(canvas);
      document.body.append(host);
      HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = noop;
      const doc = d.docOf(0);
      doc.edit('video', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } } as never));
      (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
      const p = new Player(canvas, d);
      p.resize(960, 540, 1);
      p.show(0);
      expect(made).toEqual(['blob:test/0']);
      // (a camera move under way, as a canvas slide's view flies from one place to the next)
      const priv = p as unknown as { moving: unknown; paintOn(ctx: CanvasRenderingContext2D): void };
      priv.moving = move(performance.now(), 100);
      priv.paintOn(ctx2d as CanvasRenderingContext2D);
      priv.paintOn(ctx2d as CanvasRenderingContext2D);
      expect(revoked).toEqual([]);
      // the move ends: the video is shown again from the same copy of its file
      priv.moving = move(performance.now() - 1e6, 0.1);
      priv.paintOn(ctx2d as CanvasRenderingContext2D);
      expect(host.querySelector('video')!.getAttribute('src')).toBe('blob:test/0');
      expect(made).toEqual(['blob:test/0']);
      p.stop();
      expect(revoked).toEqual(['blob:test/0']);
      host.remove();
    } finally {
      U.createObjectURL = was.c;
      U.revokeObjectURL = was.r;
    }
  });
});
