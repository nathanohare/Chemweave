// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 1077), run in the document window (each describe block
// names what was wrong).

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  loadImage: async () => ({ naturalWidth: 400, naturalHeight: 200 }),
}));
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';
import { pictureFormat } from '../src/ui/picture-dialog';
import type { Overlay } from '../src/ui/doc-view';

type Private = {
  startHf(page: number, kind: string): boolean;
  overlay(): Overlay;
  navFound: unknown;
  clipPicture: { w: number; h: number } | null;
};
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const clipEvent = (kind: string, data: Record<string, string> = {}) => {
  const set: Record<string, string> = {};
  const e = new Event(kind, { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => data[k] ?? '', types: Object.keys(data), files: [] } });
  return { e, set };
};
const LOGO: DocObject = { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 };

beforeAll(() => {
  (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
  (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
});

describe('Reset Picture on a stretched picture that is not cropped', () => {
  const reset = async (o: { w: number; h: number }) => {
    document.body.replaceChildren();
    const got = pictureFormat({ src: 'picture.png', ...o });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog')!;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Reset Picture')!.click();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return got;
  };
  it('gives it its own proportions back, as the preview shows', async () => {
    expect(await reset({ w: 200, h: 200 })).toMatchObject({ aspect: 2, reset: true });
    // (one with its own proportions keeps its size)
    expect((await reset({ w: 200, h: 100 }))!.aspect).toBeUndefined();
  });
});

describe('the Navigation Pane\'s finds in table cells', () => {
  it('are shown on the page, as those in the text are', async () => {
    const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Yield' }] }, { runs: [{ text: 'the yield' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'A yield\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    const p = dm as never as Private;
    p.navFound = { f, q: 'yield' };
    const ov = p.overlay();
    expect(ov.found).toEqual([[2, 7]]);
    expect(ov.foundCells).toEqual([{ id: 2, r: 0, c: 0, start: 0, end: 5 }, { id: 2, r: 0, c: 1, start: 4, end: 9 }]);
    // drawn on the page: the find in the text, and the one in each cell, in its own column
    const view = (dm as never as { view: { canvas: HTMLCanvasElement; w: number; h: number; paint(): void } }).view;
    const boxes: number[] = [];
    const own = { fillStyle: '', fillRect(x: number) { if (own.fillStyle === 'rgba(255, 200, 0, 0.45)') boxes.push(Math.round(x)); } };
    const none = document.createElement('canvas').getContext('2d') as unknown as Record<PropertyKey, unknown>;
    view.canvas.getContext = (() => new Proxy(own, { get: (o, k) => (k in o ? o[k as keyof typeof o] : none[k]), set: (o, k, v) => { if (k === 'fillStyle') o.fillStyle = v; return true; } })) as never;
    view.w = view.h = 2000;
    view.paint();
    expect(boxes).toHaveLength(3);
    expect(boxes[2] - boxes[1]).toBeGreaterThan(90);
    p.navFound = null;
    expect(p.overlay().foundCells ?? []).toEqual([]);
  }, 60000);
});

describe('a picture copied on its own', () => {
  const pic = (w: number): DocObject => ({ kind: 'picture', src: 'data:image/png;base64,AAAA', w, h: 50, px: { w: w * 2, h: 100 } });
  it('is not remembered as on the clipboard when the browser would not take it', async () => {
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic(100) } }, { copyPicture: async () => 'This browser would not take the picture.', flash: () => {} });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('copy').e);
    await tick(5);
    expect((dm as never as Private).clipPicture).toBeNull();
  }, 60000);
  it('is not put in place of the one copied after it when its own copy finishes late', async () => {
    const done: ((m: string) => void)[] = [];
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {}), { text: ' ' }, objectRun(2, {})], paras: [{}], objects: { 1: pic(100), 2: pic(200) } }, { copyPicture: () => new Promise<string>((r) => { done.push(r); }), flash: () => {} });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('copy').e);
    f.ed.select(2, 3);
    ta.dispatchEvent(clipEvent('copy').e);
    await tick(5);
    done[1]('Copied the picture.');
    await tick(5);
    done[0]('Copied the picture.');
    await tick(5);
    expect((dm as never as Private).clipPicture).toEqual({ w: 400, h: 100 });
  }, 60000);
});

describe('Paste from the ribbon into the document\'s text', () => {
  const setUp = async (readPaste: (e: unknown, html?: boolean) => Promise<{ text?: string; html?: string }>) => {
    const got = await docMode({ runs: [{ text: 'Logo ' }, objectRun(7, {}), { text: ' Lab' }], paras: [{}], objects: { 7: LOGO } }, { readPaste, flash: () => {} });
    got.f.ed.select(0, got.f.ed.text.length);
    const copy = clipEvent('copy');
    got.ta.dispatchEvent(copy.e);
    return { ...got, copy: copy.set };
  };
  const pictures = (t: DocText) => t.runs.filter((r) => r.obj !== undefined && t.objects[r.obj]?.kind === 'picture').length;
  it('does not take another copy of the same text for this window\'s: the mark in the HTML says', async () => {
    const asked: (boolean | undefined)[] = [];
    let clip: { text?: string; html?: string } = {};
    // (a browser's clipboard: the HTML only when it is asked for)
    const { dm, f, copy } = await setUp(async (_e, html) => { asked.push(html); return html ? clip : { text: clip.text }; });
    clip = { text: copy['text/plain'], html: '<div data-chemweave-copy="otherwindow"><p>Logo  Lab</p></div>' };
    await dm.paste(null);
    expect(pictures(f.t)).toBe(0);
    expect(f.ed.text).toContain('Lab');
    // this window's own: its picture comes back
    f.ed.select(0, f.ed.text.length);
    clip = { text: copy['text/plain'], html: copy['text/html'] };
    await dm.paste(null);
    expect(pictures(f.t)).toBe(1);
    // (other text: the HTML isn't asked for a second time)
    asked.length = 0;
    clip = { text: 'Something else' };
    await dm.paste(null);
    expect(asked).toEqual([undefined]);
  }, 60000);
  it('goes nowhere when another document is shown while the clipboard is read again', async () => {
    let shown: { tab: unknown } | null = null;
    const { dm, f, copy } = await setUp(async (_e, html) => { if (html) (shown as { tab: unknown }).tab = null; return { text: copy['text/plain'], ...(html ? { html: copy['text/html'] } : {}) }; });
    shown = dm as never as { tab: unknown };
    const was = f.t;
    await dm.paste(null);
    expect(f.t).toBe(was);
  }, 60000);
});

describe('Paste where it can not go', () => {
  const withHeader = async (calls: Record<string, unknown> = {}) => {
    const hf = { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Logo ' }, objectRun(7, {})] as TextRun[] } } };
    const got = await docMode({ runs: [{ text: 'Body' }], paras: [{}], hf, objects: { 7: LOGO } }, { flash: () => {}, ...calls });
    const p = got.dm as never as Private;
    expect(p.startHf(0, 'header')).toBe(true);
    const ed = got.f.box!.ed;
    ed.select(0, ed.text.length);
    const copy = clipEvent('copy');
    got.ta.dispatchEvent(copy.e);
    return { ...got, copy: copy.set };
  };
  it('pastes nothing when the document turns the change away', async () => {
    const { f, ta, copy } = await withHeader();
    const ed = f.box!.ed;
    ed.setCaret(ed.text.length, false);
    // (protected while the header is typed into)
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as DocText, 'Protect');
    const text = rt.plainText(f.box!.ed.t.runs), was = f.t, step = f.ed.lastStep;
    ta.dispatchEvent(clipEvent('paste', copy).e);
    await tick();
    expect(rt.plainText(f.box!.ed.t.runs)).toBe(text);
    // (nor a figure nothing shows, nor a step of Undo that does nothing)
    expect(Object.keys(f.t.objects)).toEqual(Object.keys(was.objects));
    expect(f.ed.lastStep).toBe(step);
  }, 60000);
  it('nor into the text or a table cell of a protected document', async () => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Logo ' }, objectRun(7, {}), { text: '\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 7: LOGO, 2: { kind: 'table', table } } as never }, { flash: () => {} });
    f.ed.select(0, 6);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as DocText, 'Protect');
    const was = f.t, step = f.ed.lastStep;
    const paste = async () => {
      ta.dispatchEvent(clipEvent('paste', copy.set).e);
      await tick();
      expect(Object.keys(f.t.objects)).toEqual(Object.keys(was.objects));
      expect(f.ed.lastStep).toBe(step);
    };
    f.ed.setCaret(0, false);
    await paste();
    expect((dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(2, 0, 0)).toBe(true);
    await paste();
    expect(f.ed.text.startsWith('Logo ')).toBe(true);
  }, 60000);
  it('pastes nothing when another document was shown while the clipboard was read', async () => {
    let dm0: { tab: unknown } | null = null;
    let clip: { text?: string; html?: string } = {};
    const { dm, f, copy } = await withHeader({ readPaste: async () => { dm0!.tab = null; return clip; } });
    dm0 = dm as never as { tab: unknown };
    clip = { text: copy['text/plain'], html: copy['text/html'] };
    const ed = f.box!.ed;
    ed.setCaret(ed.text.length, false);
    const was = rt.plainText(ed.t.runs);
    await dm.paste(null);
    expect(rt.plainText(ed.t.runs)).toBe(was);
  }, 60000);
});

describe('Plain Text on a header with a title or author', () => {
  it('says that it no longer follows the document\'s properties', async () => {
    const flashes: string[] = [];
    const run = async (runs: TextRun[]) => {
      flashes.length = 0;
      const hf = { ...newDocument().hf, bodies: { header: { runs } } };
      const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], props: { title: 'Example Title' }, hf, objects: { 7: LOGO, 8: { kind: 'field', code: 'title' } } }, { flash: (m: string) => { flashes.push(m); } });
      dm.run('hf-plain');
      return f.t.hf.header;
    };
    expect(await run([objectRun(7, {}), objectRun(8, {})])).toEqual(['Example Title', '', '']);
    expect(flashes.join()).toContain('no longer update');
    expect(await run([objectRun(7, {}), { text: 'Lab' }])).toEqual(['Lab', '', '']);
    expect(flashes).toEqual([]);
  }, 60000);
});

describe('going to an accessibility issue in a header', () => {
  it('starts typing in it on a page that shows it, or says that none does', async () => {
    const flashes: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] }, { flash: (m: string) => { flashes.push(m); } });
    dm.revealHf(0, 'evenHeader');
    expect(f.box).toBeNull();
    expect(flashes).toEqual(['No page shows this header or footer now.']);
    dm.revealHf(0, 'footer');
    expect(f.box?.hf).toMatchObject({ page: 0, kind: 'footer' });
  }, 60000);
});
