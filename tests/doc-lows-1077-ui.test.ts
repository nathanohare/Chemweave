// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 1077), run in the document window (each describe block
// names what was wrong).

import { beforeAll, describe, expect, it, vi } from 'vitest';

/** The size in pixels of the picture Picture Format loads. */
const own = vi.hoisted(() => ({ w: 400, h: 200 }));
vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  loadImage: async () => ({ naturalWidth: own.w, naturalHeight: own.h }),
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
  it('takes them from the picture itself, not from the small preview, whose sides are rounded', async () => {
    Object.assign(own, { w: 6000, h: 15 });
    try { expect((await reset({ w: 200, h: 200 }))!.aspect).toBe(400); } finally { Object.assign(own, { w: 400, h: 200 }); }
  });
});

/** The highlights of finds the page draws, on a window `h` pixels tall. */
function drawn(dm: unknown, h = 2000, scroll = 0): { x: number; x2: number; y1: number; y2: number }[] {
  const view = (dm as { view: { canvas: HTMLCanvasElement; w: number; h: number; scroller: HTMLElement; paint(): void } }).view;
  const boxes: { x: number; x2: number; y1: number; y2: number }[] = [];
  const pen = { fillStyle: '', fillRect(x: number, y: number, w: number, high: number) { if (pen.fillStyle === 'rgba(255, 200, 0, 0.45)') boxes.push({ x, x2: x + w, y1: y, y2: y + high }); } };
  const none = document.createElement('canvas').getContext('2d') as unknown as Record<PropertyKey, unknown>;
  view.canvas.getContext = (() => new Proxy(pen, { get: (o, k) => (k in o ? o[k as keyof typeof o] : none[k]), set: (o, k, v) => { if (k === 'fillStyle') o.fillStyle = v; return true; } })) as never;
  view.w = 2000;
  view.h = h;
  view.scroller.scrollTop = scroll;
  view.paint();
  return boxes;
}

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
    const boxes = drawn(dm);
    expect(boxes).toHaveLength(3);
    expect(boxes[2].x - boxes[1].x).toBeGreaterThan(90);
    p.navFound = null;
    expect(p.overlay().foundCells ?? []).toEqual([]);
  }, 60000);
});

describe('finds in tall and cut-off table cells', () => {
  const paint = async (table: unknown, web = false, scroll = 0) => {
    const { dm, f } = await docMode({ runs: [objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'table', table } } as never });
    if (web) dm.run('view-web');
    (dm as never as Private).navFound = { f, q: 'yield' };
    return { boxes: drawn(dm, 300, scroll), tb: f.layout().tables.get(2)!, kind: f.view.kind };
  };
  it('stay highlighted in a merged cell whose first row is scrolled away', async () => {
    const rows = Array.from({ length: 60 }, (_, r) => [r ? { runs: [] } : { runs: [{ text: 'a\n'.repeat(45) + 'yield' }], rowSpan: 60 }, { runs: [{ text: String(r) }] }]);
    const { boxes, kind } = await paint({ cols: [100, 100], head: 0, rows }, true, 500);
    expect(kind).toBe('web');
    expect(boxes).toHaveLength(1);
  }, 60000);
  it('are cut off with the text in a row of an exact height', async () => {
    const { boxes, tb } = await paint({ cols: [200], head: 0, rowH: [{ h: 20, exact: true }], rows: [[{ runs: [{ text: 'yield\nyield\nyield\nyield' }] }]] });
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.length).toBeLessThan(4);
    for (const { y2 } of boxes) expect(y2).toBeLessThanOrEqual(tb.rows[0].y + 20.01);
  }, 60000);
  it('are cut off at its sides too, where an indent takes the text past them', async () => {
    const cell = (indent: number) => paint({ cols: [200], head: 0, rowH: [{ h: 40, exact: true }], rows: [[{ runs: [{ text: 'yield' }], paras: [{ indent }] }]] });
    const [over, within] = [await cell(-20), await cell(0)];
    const left = over.tb.rows[0].x + over.tb.xs[0];
    expect(over.boxes).toHaveLength(1);
    expect(over.boxes[0].x).toBeCloseTo(left, 3);
    expect(over.boxes[0].x2).toBeLessThan(within.boxes[0].x2);
    // (wholly past the side: nothing)
    expect((await cell(-150)).boxes).toEqual([]);
  }, 60000);
  it('are drawn without going through all of a long cell for each', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'table', table: { cols: [200], head: 0, rows: [[{ runs: [{ text: Array(1000).fill('yield').join('\n') }] }]] } } } as never });
    (dm as never as Private).navFound = { f, q: 'yield' };
    drawn(dm);
    const cell = f.layout().tables.get(2)!.cells[0][0]!;
    let read = 0;
    const lines = cell.lines;
    cell.lines = lines.map((l) => new Proxy(l, { get: (o, k, r) => { if (k === 'start') read++; return Reflect.get(o, k, r); } }));
    expect(drawn(dm)).toHaveLength(1000);
    cell.lines = lines;
    expect(read).toBeLessThan(1000 * 100);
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
    // (the HTML asked for with the text, the clipboard read once)
    asked.length = 0;
    clip = { text: 'Something else' };
    await dm.paste(null);
    expect(asked).toEqual([true]);
  }, 60000);
  it('pastes another copy of the same text as it does any other text, without the look of the HTML read only for its mark', async () => {
    const got: { text?: string; mark?: string } = {};
    const { dm, f, copy } = await setUp(async () => got);
    Object.assign(got, { text: copy['text/plain'], mark: '<p><b>Logo  Lab</b></p>' });
    await dm.paste(null);
    expect(pictures(f.t)).toBe(0);
    expect(f.t.runs.some((r) => r.bold)).toBe(false);
    f.ed.select(0, f.ed.text.length);
    got.mark = copy['text/html'];
    await dm.paste(null);
    expect(pictures(f.t)).toBe(1);
  }, 60000);
  it('knows another program\'s copy of the same text by its having no HTML, where the browser says so', async () => {
    const got: { text?: string; mark?: string } = {};
    const { dm, f, copy } = await setUp(async () => got);
    Object.assign(got, { text: copy['text/plain'], mark: '' });
    await dm.paste(null);
    expect(pictures(f.t)).toBe(0);
    // (not said: known by its text, as before)
    f.ed.select(0, f.ed.text.length);
    delete got.mark;
    await dm.paste(null);
    expect(pictures(f.t)).toBe(1);
  }, 60000);
  it('goes nowhere when another document is shown while the clipboard is read', async () => {
    let shown: { tab: unknown } | null = null;
    const { dm, f, copy } = await setUp(async (_e, html) => { (shown as { tab: unknown }).tab = null; return { text: copy['text/plain'], ...(html ? { html: copy['text/html'] } : {}) }; });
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

describe('Paste from another program into a protected document', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
  const two = '<table><tr><td>a</td><td>b</td></tr></table><table><tr><td>c</td><td>d</td></tr></table>';
  const PASTES: [string, Record<string, unknown>][] = [
    ['a picture', { picture: { bytes: PNG, mime: 'image/png' } }], ['a structure', { drawing: empty }],
    ['cells', { text: 'a\tb\nc\td' }], ['two tables', { text: 'a b c d', html: two }],
  ];
  const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
  const open = async (protect: DocText['protect'], more: Partial<DocText> = {}, calls: Record<string, unknown> = {}) => {
    const clip: { now: Record<string, unknown> } = { now: {} };
    const got = await docMode({ runs: [{ text: 'Text\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never, ...more }, { readPaste: async () => clip.now, flash: () => {}, measure: (s: string, n: number) => s.length * n * 0.5, ...calls });
    got.f.ed.setCaret(2, false);
    got.f.ed.update({ ...got.f.t, protect } as DocText, 'Protect');
    return { ...got, clip };
  };
  it('leaves no unseen object and no step of Undo, in the text or in a table cell', async () => {
    const { dm, f, clip } = await open({ edit: 'readOnly' });
    const was = f.t, step = f.ed.lastStep;
    for (const cell of [false, true]) {
      if (cell) expect((dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(2, 0, 0)).toBe(true);
      for (const [name, now] of PASTES) {
        clip.now = now;
        await dm.paste(null);
        expect([name, Object.keys(f.t.objects)]).toEqual([name, ['2']]);
        expect([name, f.ed.lastStep === step]).toEqual([name, true]);
      }
    }
    expect(rt.plainText(f.t.runs)).toBe(rt.plainText(was.runs));
  }, 60000);
  it('still goes in as a tracked change, one step of Undo, where those are allowed', async () => {
    for (const [name, now] of PASTES) {
      const { dm, f, clip } = await open({ edit: 'trackedChanges' }, { track: true });
      clip.now = now;
      const was = f.t;
      await dm.paste(null);
      expect([name, Object.keys(f.t.objects).length > 1]).toEqual([name, true]);
      f.ed.undo();
      expect([name, f.t.runs]).toEqual([name, was.runs]);
    }
  }, 60000);
  it('nor does a structure to draw in place, which leaves the step before it alone', async () => {
    const { dm, f } = await open({ edit: 'readOnly' }, {}, { editInPlace: () => { throw new Error('nothing to draw in'); } });
    const step = f.ed.lastStep;
    expect((dm as never as { drawNewInPlace(): boolean }).drawNewInPlace()).toBe(true);
    expect(Object.keys(f.t.objects)).toEqual(['2']);
    expect(f.ed.lastStep).toBe(step);
  }, 60000);
});

describe('a paste a protected document turns away', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  it('leaves Redo and the unsaved mark as they were', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] }, { readPaste: async () => ({ picture: { bytes: PNG, mime: 'image/png' } }), flash: () => {} });
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as DocText, 'Protect');
    f.unprotected(() => { f.ed.setCaret(4); f.ed.type(' text'); f.ed.undo(); });
    const was = f.t, edits = f.edits, redo = f.ed.nextRedo, step = f.ed.lastStep;
    expect(redo).toBeDefined();
    const heard: number[] = [];
    const listen = f.listener;
    f.listener = (k) => { heard.push(f.edits); listen(k); };
    await dm.paste(null);
    expect(f.t).toBe(was);
    // (turned away before anything went in: no change is announced, where one and its taking back were)
    expect([f.edits, heard]).toEqual([edits, []]);
    expect(f.ed.nextRedo).toBe(redo);
    expect(f.ed.lastStep).toBe(step);
  }, 60000);
  it('takes out an unseen note that holds another reviewer\'s changes too', async () => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    const note: DocObject = { kind: 'note', runs: [{ text: 'added', rev: 'ins|Reviewer|2026-01-01T00:00:00Z' }] };
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Text' }, objectRun(3, {}), { text: '\n' }, objectRun(2, {})], paras: [{}, {}], track: true, objects: { 2: { kind: 'table', table }, 3: note } as never }, { flash: () => {} });
    f.ed.select(4, 5);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    f.ed.update({ ...f.t, protect: { edit: 'trackedChanges' } } as DocText, 'Protect');
    const was = f.t, step = f.ed.lastStep;
    // (a cell takes no note, so nothing is left to put in it)
    expect((dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(2, 0, 0)).toBe(true);
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await tick();
    expect(Object.keys(f.t.objects)).toEqual(Object.keys(was.objects));
    expect(f.ed.lastStep).toBe(step);
  }, 60000);
});

describe('Zotero in a document protected for tracked changes', () => {
  it('is told it can insert only while Track Changes is on', async () => {
    const told = async (more: Partial<DocText>) => {
      const steps: [string, unknown[]][] = [['Application.getActiveDocument', []], ['Document.canInsertField', ['doc-1', 'Http']], ['Document.complete', ['doc-1']]];
      let i = 0;
      const answers: unknown[] = [];
      const zoteroPost = async (_endpoint: string, body: string) => { answers.push(body); const [command, args] = steps[i++]; return { status: 200, text: JSON.stringify({ command, arguments: args }) }; };
      const { dm } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], ...more }, { zoteroPost, flash: () => {} });
      await (dm as never as { zotero(c: string): Promise<void> }).zotero('addEditCitation');
      return answers[2];
    };
    expect(await told({})).toBe('true');
    expect(await told({ protect: { edit: 'trackedChanges' }, track: true })).toBe('true');
    expect(await told({ protect: { edit: 'trackedChanges' } })).toBe('false');
    // (one that takes no change of Zotero's doesn't start it)
    expect(await told({ protect: { edit: 'readOnly' }, track: true })).toBeUndefined();
  }, 60000);
});

describe('Layout ▸ Columns and Paragraph on the ribbon', () => {
  it('take nothing that leaves no room for the text', async () => {
    const flashes: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], page: { ...newDocument().page, colGap: 300 } }, { flash: (m: string) => { flashes.push(m); } });
    const was = f.t;
    (dm as never as { layoutCommand(what: string, v: string): boolean }).layoutCommand('columns', '3');
    expect(f.t).toBe(was);
    expect(flashes.join()).toContain('no room for the text');
    const box = document.querySelector<HTMLInputElement>('#doc-ind-left')!;
    const type = (v: string) => { box.focus(); box.value = v; box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
    type('20');
    expect(f.t).toBe(was);
    expect(box.value).toBe('0');
    type('2');
    expect(f.t.paras[0].indent).toBe(144);
  }, 60000);
  it('nor an indent one of the paragraphs selected has no room for', async () => {
    const { f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{ indentRight: 360 }, {}] }, { flash: () => {} });
    f.ed.select(0, f.ed.text.length);
    const box = document.querySelector<HTMLInputElement>('#doc-ind-left')!;
    box.focus();
    box.value = '2';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(f.t.paras.map((p) => p.indent ?? 0)).toEqual([0, 0]);
  }, 60000);
});

describe('Plain Text on a header with a title or author', () => {
  it('says that it no longer follows the document\'s properties', async () => {
    const flashes: string[] = [];
    const run = async (runs: TextRun[], protect?: DocText['protect'], more: Record<number, DocObject> = {}) => {
      flashes.length = 0;
      const hf = { ...newDocument().hf, bodies: { header: { runs } } };
      const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], props: { title: 'Example Title' }, hf, objects: { 7: LOGO, 8: { kind: 'field', code: 'title' }, 9: { kind: 'field', code: 'createdate' }, ...more }, ...(protect ? { protect } : {}) }, { flash: (m: string) => { flashes.push(m); } });
      dm.run('hf-plain');
      return f.t.hf.header;
    };
    expect(await run([objectRun(7, {}), objectRun(8, {})])).toEqual(['Example Title', '', '']);
    expect(flashes.join()).toContain('no longer update');
    expect(await run([objectRun(7, {}), { text: 'Lab' }])).toEqual(['Lab', '', '']);
    expect(flashes).toEqual([]);
    // (one already deleted with Track Changes on, or the day the document was made, which never changed)
    await run([objectRun(7, {}), objectRun(8, { rev: 'del|Researcher|2026-01-01T00:00:00Z' }), objectRun(9, {})]);
    expect(flashes).toEqual([]);
    // (one in a table, which is taken out whole)
    const table: DocObject = { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [objectRun(8, {})] }]] } };
    await run([objectRun(5, {}), { text: 'Lab' }], undefined, { 5: table });
    expect(flashes).toEqual([]);
    // turned away by a protected document: nothing became plain text
    await run([objectRun(7, {}), objectRun(8, {})], { edit: 'readOnly' });
    expect(flashes.join()).not.toContain('no longer update');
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
  it('picks the picture it is about there, or the table it is in', async () => {
    const table: DocObject = { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [objectRun(8, {})] }]] } };
    const hf = { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Lab ' }, objectRun(7, {}), { text: '\n' }, objectRun(5, {})] as TextRun[], paras: [{}, {}] } } };
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], hf, objects: { 5: table, 7: LOGO, 8: LOGO } }, { flash: () => {} });
    dm.revealHf(0, 'header', 7);
    expect([f.box!.ed.start, f.box!.ed.end]).toEqual([4, 5]);
    // (Add Alt Text there, while the header is typed into)
    const asked = dm.altText(7);
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog')].find((x) => x.querySelector('textarea'))!;
    d.querySelector('textarea')!.value = 'Lab logo';
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(await asked).toBe(true);
    expect(f.t.objects[7]).toMatchObject({ alt: 'Lab logo' });
    expect(f.t.hf.bodies?.header?.runs.some((r) => r.obj === 7)).toBe(true);
    dm.revealHf(0, 'header', 8);
    expect([f.box!.ed.start, f.box!.ed.end]).toEqual([6, 7]);
  }, 60000);
  it('finds it on a linked section\'s page when its own section shows none', async () => {
    const hf = { ...newDocument().hf, bodies: { firstHeader: { runs: [{ text: 'pale' }] } } };
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{}, { section: { kind: 'nextPage', titlePg: true } }], hf }, { flash: () => {} });
    dm.revealHf(0, 'firstHeader');
    expect(f.box?.hf).toMatchObject({ page: 1, kind: 'header', key: 'firstHeader' });
  }, 60000);
});
