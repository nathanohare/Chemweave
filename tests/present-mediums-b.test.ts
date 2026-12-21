// @vitest-environment jsdom
//
// Presentation-mode and PDF fixes from outside reviews (medium items of the coordination issues
// for UI sections and other areas):
// - Notes Page view shows what Undo brought back, so leaving a box doesn't write an undone note back;
// - indenting several outline lines keeps their words' looks;
// - Header & Footer ticks what a title slide has (Don't show on title slide aside), and Apply on one
//   slide doesn't show a new footer on the others;
// - Summary Zoom comes back after a section whose last slide is hidden;
// - Presenter View tells the audience window of a click as a point on the slide;
// - a chart's print covers its number formats and theme colors;
// - (late pictures and fonts over a black or white screen: present-mediums-b-show.test.ts);
// - PDF export inverts only CMYK JPEGs marked by Adobe;
// - the Font box's black is kept as a color over white default text;
// - a comment edit left as it was rebuilds its card.
// Values are the tests' own text and settings (no chemistry values).

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck, showsNumber, showsFooter } from '../src/deck/deck';
import { NotesPageView } from '../src/ui/notes-page-view';
import { OutlineView } from '../src/ui/outline-view';
import { slideOutline } from '../src/deck/outline';
import { editHeaderFooter } from '../src/ui/header-footer-dialog';
import { ShowActions } from '../src/ui/show-actions';
import { chartPrint, chartPrintMatches, legacyChartPrint } from '../src/io/native-print';
import { itemsToEps } from '../src/render/eps';
import { buildTextBar } from '../src/ui/text-bar';
import { threadCard } from '../src/ui/comment-cards';
import { writePdf, jpegInfo } from '../src/io/pdf';
import { FontBox } from '../src/ui/font-box';
import { SlideComments } from '../src/ui/slide-comments';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
const noop = () => undefined;
const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;

function deck(layout = 'title-content'): { host: Doc; d: Deck } {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.setLayout(layout as never);
  return { host, d };
}

describe('Notes Page view drawn again, and closed', () => {
  it('lets go of its wait for pictures still loading each time, not only once another picture loads', async () => {
    const { imageWaiters } = await import('../src/render/images');
    const { d } = deck();
    const parent = document.createElement('div');
    document.body.append(parent);
    const before = imageWaiters();
    const view = new NotesPageView(parent, { deck: () => d, open: noop });
    view.show(true);
    view.rebuild();
    view.rebuild();
    // (one wait, for the pages showing now)
    expect(imageWaiters()).toBe(before + 1);
    view.show(false);
    expect(imageWaiters()).toBe(before);
    parent.remove();
  });
});

describe('Notes Page view after Undo', () => {
  it('shows the note Undo brought back, so leaving its box keeps it', () => {
    const { d } = deck();
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new NotesPageView(parent, { deck: () => d, open: noop });
    view.show(true);
    d.setNotes('Mention the yield', 0);
    view.rebuild();
    const ta = parent.querySelector<HTMLTextAreaElement>('textarea.np-notes')!;
    expect(ta.value).toBe('Mention the yield');
    d.undo();
    view.sync();
    expect(ta.value).toBe('');
    ta.dispatchEvent(new Event('blur'));
    expect(d.slides[0].notes).toBe('');
    view.show(false);
    parent.remove();
  });

  it('updates a box with focus left as it was, but not one being typed in', () => {
    const { d } = deck();
    d.addSlide('title-content');
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new NotesPageView(parent, { deck: () => d, open: noop });
    view.show(true);
    d.setNotes('First', 0);
    d.setNotes('Second', 1);
    view.rebuild();
    const [a, b] = [...parent.querySelectorAll<HTMLTextAreaElement>('textarea.np-notes')];
    a.focus();
    d.undo();
    view.sync();
    expect(b.value).toBe('');
    b.value = 'Typed';
    d.undo();
    view.sync();
    expect(a.value).toBe('');
    expect(b.value).toBe('Typed');
    b.dispatchEvent(new Event('blur'));
    expect(d.slides[1].notes).toBe('Typed');
    view.show(false);
    parent.remove();
  });
});

describe('Outline View indenting several lines', () => {
  it('keeps each line\'s looks', () => {
    const { d } = deck();
    const doc = d.docOf(0);
    const body = [...doc.captions.values()].find((c) => c.ph === 'body')!;
    doc.edit('fill', () => doc.updateCaption(body.id, { runs: [{ text: 'CH' }, { text: '3', sub: true }, { text: 'OH\nH' }, { text: '2', sub: true }, { text: 'O' }], paras: [{ list: 'bullet' }, { list: 'bullet' }] }));
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new OutlineView(parent, { deck: () => d, go: noop, focusSlide: noop });
    view.show(true);
    const el = parent.querySelector<HTMLElement>('.ol-body')!;
    el.tabIndex = 0;
    el.focus();
    const spans = [...el.querySelectorAll('span')];
    const first = spans[0].firstChild as Text, last = spans.at(-1)!.firstChild as Text;
    getSelection()!.setBaseAndExtent(first, 0, last, last.data.length);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(slideOutline(doc).body!.map((l) => l.level)).toEqual([1, 1]);
    const runs = [...doc.captions.values()].find((c) => c.ph === 'body')!.runs;
    expect(runs.filter((r) => r.sub).map((r) => r.text)).toEqual(['3', '2']);
    view.show(false);
    parent.remove();
  });
});

describe('Header & Footer', () => {
  it('ticks what a title slide has, so Apply to All from it keeps numbers on', async () => {
    const { d } = deck('title');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab', footerOffTitle: true, numberTitleSlides: false }, { number: true, footer: true, date: false });
    document.body.replaceChildren();
    const got = editHeaderFooter(d.master, d.slides[0], 1, 'slide');
    const dlg = document.querySelector<HTMLDialogElement>('dialog.hf-dialog')!;
    const ticked = (name: string) => [...dlg.querySelectorAll<HTMLLabelElement>('label.hf-check')].find((l) => l.textContent!.trim() === name)!.querySelector('input')!.checked;
    expect(ticked('Slide number')).toBe(true);
    expect(ticked('Footer')).toBe(true);
    dlg.querySelector<HTMLButtonElement>('button.primary')!.click();
    const r = (await got)!;
    expect(r.show.number).toBe(true);
    expect(r.show.footer).toBe(true);
  });

  it('Apply of a new footer on one slide leaves the others without it, in one Undo step', () => {
    const { d } = deck();
    d.addSlide('title-content');
    const numbered = showsNumber(d.master, d.slides[0].layout, d.slides[0].hf);
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab' }, { number: false, footer: true, date: false }, [1]);
    expect(showsFooter(d.master, d.slides[1].layout, d.slides[1].hf)).toBe(true);
    expect(showsFooter(d.master, d.slides[0].layout, d.slides[0].hf)).toBe(false);
    // (the other slide's number shows as before)
    expect(showsNumber(d.master, d.slides[0].layout, d.slides[0].hf)).toBe(numbered);
    d.undo();
    expect(d.slides[0].hf).toBeUndefined();
    expect(d.master.footer).toBe('');
  });

  it('Apply pins on the other slides only what would change', () => {
    const { d } = deck();
    d.addSlide('title-content');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab' }, { number: false, footer: true, date: false }, [1]);
    // (the footer text typed goes on the picked slide alone, so the other slide has nothing to pin; coordinators #234)
    expect(d.slides[0].hf).toBeUndefined();
    expect(d.slides[1].hf?.footerText).toBe('Example Lab');
  });

  it('Apply on a title slide still hides what Don\'t show on title slide hides', () => {
    const { d } = deck('title');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab', footerOffTitle: true, numberTitleSlides: false }, { number: true, footer: true, date: false });
    d.setHeaderFooter(d.master, { number: true, footer: true, date: false }, [0]);
    expect(showsNumber(d.master, d.slides[0].layout, d.slides[0].hf)).toBe(false);
    expect(showsFooter(d.master, d.slides[0].layout, d.slides[0].hf)).toBe(false);
  });
});

describe('Summary Zoom with a hidden last slide', () => {
  it('comes back from the last slide shown', () => {
    const n = 8;
    const deckLike = { slides: Array.from({ length: n }, (_, i) => ({ id: i + 1 })) };
    // slide 5 (index 4) is hidden: after index 3 the show goes on to index 5
    const player = { i: 1, zoom: vi.fn(), beforeNextSlide: undefined as undefined | (() => boolean), first: 0, last: n - 1, after: (i: number) => (i === 3 ? 5 : i + 1 < n ? i + 1 : -1) };
    const hooks = { go: (i: number) => { player.i = i; }, next: noop, prev: noop, end: noop, open: noop, zoomed: noop };
    const a = new ShowActions(deckLike as never, player as never, document.createElement('canvas'), hooks as never);
    // a section zoom to slides 3 to 5 (indices 2 to 4), coming back
    a.follow('#slide=3', { back: true, to: '#slide=5', rect: { x1: 0, y1: 0, x2: 10, y2: 10 } });
    player.i = 3;
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.zoom).toHaveBeenCalledTimes(2);
  });
});

describe('Presenter View clicks on media', () => {
  it('are sent as points on the slide, not fractions of the window', () => {
    const deckLike = { slides: [{ id: 1 }] };
    // the presenter's slide sits 100 px from the left at 0.5 px a point
    const player = { i: 0, beforeNextSlide: undefined, slidePlace: { x: 100, y: 20, k: 0.5 }, lookingRound: false, minimapKeyAt: () => -1, actionAt: () => null, compoundAt: () => -1, clickMedia: () => true };
    const taps: [number, number][] = [];
    const a = new ShowActions(deckLike as never, player as never, document.createElement('canvas'), { tapped: (x: number, y: number) => taps.push([x, y]) } as never);
    expect(a.click(150, 70)).toBe(true);
    expect(taps).toEqual([[100, 100]]);
  });
});

describe('a chart\'s print', () => {
  it('changes when Office changes a number format or a theme color', () => {
    const base = { id: 1, kind: 'column', series: [{ y: 'A1:A3', color: '#4472c4' }], x: {}, y: { numFmt: '0.0' }, legend: 'right', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300 } as never;
    const fmt = { ...(base as object), y: { numFmt: '0.00%' } } as never;
    const theme = { ...(base as object), series: [{ y: 'A1:A3', color: '#4472c4', themeColor: 'accent2' }] } as never;
    const moved = { ...(base as object), id: 7, at: { row: 5, col: 2, dx: 0, dy: 0 }, w: 500, series: [{ y: 'B1:B3', color: '#4472C4' }] } as never;
    expect(chartPrint(fmt)).not.toBe(chartPrint(base));
    expect(chartPrint(theme)).not.toBe(chartPrint(base));
    // where it sits and where its numbers come from aren't part of it
    expect(chartPrint(moved)).toBe(chartPrint(base));
    // a small axis step changed in Office counts too
    const step = (v: number) => chartPrint({ ...(base as object), y: { numFmt: '0.0', step: v } } as never);
    expect(step(0.001)).not.toBe(step(0.004));
  });

  it('of a file saved before is compared the old way', () => {
    const c = { id: 1, kind: 'column', series: [{ y: 'A1:A3', color: '#4472c4' }], x: {}, y: { numFmt: '0.0' }, legend: 'right', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300 } as never;
    const got = { print: chartPrint(c), legacyPrint: legacyChartPrint(c) };
    expect(chartPrintMatches(legacyChartPrint(c), got)).toBe(true);
    expect(chartPrintMatches(chartPrint(c), got)).toBe(true);
    const other = { ...(c as object), y: { numFmt: '0.00%' } } as never;
    expect(chartPrintMatches(chartPrint(other), got)).toBe(false);
  });
});

describe('CMYK JPEGs in a PDF', () => {
  // SOI, [APP14 "Adobe"], then a baseline frame header: 8 bits, 20 high, 30 wide, 4 components
  const sof = [0xff, 0xc0, 0, 20, 8, 0, 20, 0, 30, 4, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 4, 0x11, 0];
  // APP14: length 14, "Adobe", version 100, flags 0 0, transform 2 (Adobe Technical Note 5116)
  const app14 = [0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 2];
  const plain = new Uint8Array([0xff, 0xd8, ...sof]);
  const adobe = new Uint8Array([0xff, 0xd8, ...app14, ...sof]);
  it('reads whether Adobe marked one', () => {
    expect(jpegInfo(plain)).toEqual({ w: 30, h: 20, components: 4 });
    expect(jpegInfo(adobe)).toEqual({ w: 30, h: 20, components: 4, adobe: true });
  });
  it('inverts only the Adobe one', async () => {
    const pdfOf = async (b: Uint8Array) => new TextDecoder('latin1').decode(await writePdf([{ w: 100, h: 100, items: [{ kind: 'image', src: 'data:image/jpeg;base64,AAAA', x: 0, y: 0, w: 10, h: 10 }] }], { title: 'T', image: async () => ({ kind: 'jpeg', bytes: b, ...jpegInfo(b)! }) }));
    expect(await pdfOf(plain)).not.toContain('/Decode [1 0 1 0 1 0 1 0]');
    expect(await pdfOf(adobe)).toContain('/Decode [1 0 1 0 1 0 1 0]');
  });
  it('and in an EPS', async () => {
    const epsOf = (b: Uint8Array) => itemsToEps([{ kind: 'image', src: 'x', x: 0, y: 0, w: 10, h: 10 }], { x1: 0, y1: 0, x2: 10, y2: 10 }, async () => ({ kind: 'jpeg', bytes: b, ...jpegInfo(b)! }));
    expect(await epsOf(plain)).not.toContain('/Decode [1 0 1 0 1 0 1 0]');
    expect(await epsOf(adobe)).toContain('/Decode [1 0 1 0 1 0 1 0]');
  });
});

describe('the text bar\'s color over white default text', () => {
  it('shows white, and keeps black as the text\'s own color', () => {
    const got: unknown[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    const bar = buildTextBar(host, {
      format: (f) => { got.push(f); return true; }, type: () => true, link: noop, back: noop,
      state: () => ({ style: {}, align: 'left', line: 1, before: 0, after: 0, link: false, defaultColor: '#ffffff' }),
    });
    bar.refresh();
    const color = host.querySelector<HTMLInputElement>('input[type=color]')!;
    expect(color.value).toBe('#ffffff');
    color.value = '#000000';
    color.dispatchEvent(new Event('change'));
    expect(got).toContainEqual({ kind: 'style', patch: { color: '#000000' } });
    host.remove();
  });
});

describe('the Font box over white default text', () => {
  it('keeps black as the text\'s own color', () => {
    const applied: Record<string, unknown>[] = [];
    const box = new FontBox({ look: () => ({}), apply: (p) => applied.push(p), changeCase: noop, defaultColor: () => '#ffffff' });
    const near = document.createElement('button');
    document.body.append(near);
    box.toggle(near);
    const input = document.querySelector<HTMLInputElement>('.fb-font input[type=color]')!;
    // (shown as the white the text has)
    expect(input.value).toBe('#ffffff');
    input.value = '#000000';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(applied.at(-1)).toEqual({ color: '#000000' });
    box.close();
  });
});

describe('a comment edit left as it was', () => {
  it('builds its card again, so Reply and Edit come back', () => {
    const { d } = deck('blank');
    d.setComments([{ id: 0, x: 10, y: 10, author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check the scale' }], 'New comment');
    const host = document.createElement('div'), section = document.createElement('section');
    document.body.append(section, host);
    const c = new SlideComments(section, host, { deck: () => d, anchor: () => null, focus: noop, slideSize: () => ({ w: 960, h: 540 }), view: () => ({ scale: 1, ox: 0, oy: 0, toScreen: (x: number, y: number) => ({ x, y }) }), askName: async () => true, flash: noop, reveal: noop } as never);
    (c as unknown as { shown: boolean }).shown = true;
    c.update();
    const before = section.querySelector('.cmt-card');
    expect(before).not.toBeNull();
    (c as unknown as { actions(id: number): { edit(t: string): void } }).actions(0).edit('Check the scale');
    expect(section.querySelector('.cmt-card')).not.toBe(before);
    section.remove();
    host.remove();
  });

  it('comes back in any card whose host doesn\'t build it again', () => {
    const actions = { edit: noop, reply: noop, removeReply: noop, resolve: noop, remove: noop, focus: noop };
    const card = threadCard({ id: 0, x: 0, y: 0, author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check the scale', replies: [{ author: 'Researcher', date: '2026-01-02T00:00:00Z', text: 'Done' }] } as never, { active: true, editing: false, actions });
    document.body.append(card);
    const bar = card.querySelector<HTMLElement>('.cmt-bar')!;
    [...bar.querySelectorAll('button')].find((b) => b.textContent === 'Edit')!.click();
    expect(bar.hidden).toBe(true);
    card.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(bar.hidden).toBe(false);
    expect(card.querySelector('textarea')).toBeNull();
    expect(card.querySelector('.cmt-note .cmt-text')!.textContent).toBe('Check the scale');
    // a reply's Edit
    const reply = card.querySelector('.cmt-reply')!;
    [...reply.querySelectorAll('button')].find((b) => b.textContent === 'Edit')!.click();
    reply.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(reply.querySelector('textarea')).toBeNull();
    expect(reply.querySelector('.cmt-tools')).not.toBeNull();
    card.remove();
  });
});
