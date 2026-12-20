// @vitest-environment jsdom
//
// Document mode fixes from one batch of low-severity review findings. Each describe block names
// what was wrong; every test fails on the code before its fix.

import { describe, it, expect, vi, beforeAll } from 'vitest';

// (the app's windows: what each was asked, answered from a queue)
const asked = vi.hoisted(() => [] as { title: string; fields: { name: string; value?: string }[]; opts: { ok?: string } }[]);
const answers = vi.hoisted(() => [] as (Record<string, string> | null)[]);
// (what happens while a window is open, such as another document shown: run as it is asked)
const whileAsked = vi.hoisted(() => [] as (() => void)[]);
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (title: string, fields: { name: string; value?: string }[], opts: { ok?: string } = {}) => { asked.push({ title, fields, opts }); whileAsked.shift()?.(); return answers.shift() ?? null; },
}));
// (Zotero's commands: run here by the test, through the document's calls)
const zoteroDoes = vi.hoisted(() => [] as ((h: { change(t: unknown): void; insert(o: unknown, sup: boolean): number }) => void)[]);
vi.mock('../src/document/zotero-live', async (orig) => ({
  ...(await orig<object>()),
  runZotero: async (_c: string, h: { change(t: unknown): void; insert(o: unknown, sup: boolean): number }) => { zoteroDoes.shift()?.(h); return 'done'; },
}));
import { docMode, press } from './doc-mode-harness';
import { objectRun, newDocument, type DocObject, type DocText } from '../src/document/document';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { DocFile } from '../src/document/doc-file';
import { revText } from '../src/document/revisions';
import * as rt from '../src/richtext';
import { mathProblems } from '../src/document/math';
import { tocEntries } from '../src/document/toc';
import { documentSaveNote } from '../src/io/doc-sniff';
import { passwordOpens, passwordOpensAsync } from '../src/document/protect';
import { useSiLabel } from '../src/ui/doc-si';
import { clipToPane } from '../src/ui/doc-comments';
import { embedFile } from '../src/io/ole-object';
import type { SiView } from '../src/si/manuscript';

beforeAll(() => {
  const el = Element.prototype as unknown as Record<string, unknown>;
  el.setPointerCapture ??= () => undefined;
  el.releasePointerCapture ??= () => undefined;
});

const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// (ethane, C2H6: two carbons joined by a single bond)
const ETHANE = {
  atoms: [{ id: 1, x: 0, y: 0, element: 'C' }, { id: 2, x: 20, y: 0, element: 'C' }],
  bonds: [{ id: 3, a1: 1, a2: 2, order: 1 }], captions: [], arrows: [], shapes: [],
};
type Any = Record<string, never> & { [k: string]: never };
const priv = (dm: DocumentMode) => dm as never as Record<string, (...a: unknown[]) => unknown> & Any;
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-12-16T10:00:00Z' });

/** A document in a window 1600 × 1200 pixels, at 100%. */
async function sized(t: Partial<DocText>): Promise<{ dm: DocumentMode; f: DocFile; ta: HTMLTextAreaElement }> {
  const got = await docMode(t);
  const v = (got.dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void } }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.setZoom(1);
  return got;
}
const viewOf = (dm: DocumentMode) => (dm as never as { view: { scroller: HTMLElement; toScreen(x: number, y: number): { x: number; y: number } } }).view;
function pointer(dm: DocumentMode, type: string, x: number, y: number): void {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  viewOf(dm).scroller.dispatchEvent(e);
}

describe('Page Setup in the side panel', () => {
  it('turns away a page width or height of 0 (nothing can be laid out on it)', async () => {
    const { dm, f } = await docMode({});
    const fields = (dm as never as { panel: { fields: Map<string, HTMLInputElement> } }).panel.fields;
    const w0 = f.t.page.w, h0 = f.t.page.h;
    for (const key of ['pg-w', 'pg-h']) {
      const el = fields.get(key)!;
      el.dispatchEvent(new Event('focus'));
      el.value = '0';
      el.dispatchEvent(new Event('change'));
    }
    expect(f.t.page.w).toBe(w0);
    expect(f.t.page.h).toBe(h0);
    // (a real size still goes in: 5 in is 360 pt)
    const w = fields.get('pg-w')!;
    w.dispatchEvent(new Event('focus'));
    w.value = '5';
    w.dispatchEvent(new Event('change'));
    expect(f.t.page.w).toBe(360);
  }, 60000);
});

describe('a window open while another document is shown', () => {
  it('Rename does not put this document\'s text into the other one', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: PIC, w: 20, h: 20, float: { wrap: 'square', x: 0, y: 0 } } } as never });
    const other = await import('../src/document/doc-file').then(({ DocFile }) => new DocFile({ ...newDocument(), runs: [{ text: 'Other document' }] } as DocText));
    const arrange = (dm as never as { arranging: { rename(id: number): Promise<void>; host: { file(): DocFile | null } } }).arranging;
    let shown: DocFile = f;
    const host = arrange.host;
    const realFile = host.file;
    host.file = () => shown;
    answers.push({ name: 'Scheme 1' });
    const going = arrange.rename(1);
    shown = other;
    await going;
    host.file = realFile;
    expect(rt.plainText(other.t.runs)).toBe('Other document');
    expect(Object.keys(other.t.objects)).toHaveLength(0);
  }, 60000);

  it('More Rotation Options does not turn the other document\'s figure', async () => {
    const pic = { kind: 'picture', src: PIC, w: 20, h: 20 };
    const { dm, f } = await docMode({ runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: pic } as never });
    const { DocFile } = await import('../src/document/doc-file');
    const other = new DocFile({ ...newDocument(), runs: [{ text: 'B ' }, objectRun(1, {})], paras: [{}], objects: { 1: pic } } as never as DocText);
    const arrange = (dm as never as { arranging: { turnBy(id: number): Promise<void>; host: { file(): DocFile | null } } }).arranging;
    let shown: DocFile = f;
    const host = arrange.host;
    const realFile = host.file;
    host.file = () => shown;
    answers.push({ deg: '90' });
    whileAsked.push(() => { shown = other; });
    try { await arrange.turnBy(1); } finally { host.file = realFile; }
    expect(asked[asked.length - 1].title).toBe('Rotation');
    expect((other.t.objects[1] as { rot?: number }).rot).toBeUndefined();
  }, 60000);

  it('a reply to a comment, while the reviewer\'s name is asked for, is not put on the other document\'s comment', async () => {
    const thread = { author: 'Researcher', date: '2026-12-16T10:00:00Z', text: 'Check this' };
    const runs = [{ text: 'Benzene', comment: [1] }];
    const { dm, f } = await docMode({ runs, paras: [{}], comments: { 1: thread } } as never);
    const { DocFile } = await import('../src/document/doc-file');
    const other = new DocFile({ ...newDocument(), runs, paras: [{}], comments: { 1: thread } } as never as DocText);
    const c = (dm as never as { comments: { h: { file(): DocFile | null; askName(): Promise<boolean> }; actions(id: number): { reply(text: string): Promise<void> } } }).comments;
    let shown: DocFile = f;
    const realFile = c.h.file, realAsk = c.h.askName;
    c.h.file = () => shown;
    c.h.askName = async () => { shown = other; return true; };
    try {
      await c.actions(1).reply('Agreed');
    } finally {
      c.h.file = realFile;
      c.h.askName = realAsk;
    }
    expect(other.t.comments?.[1]?.replies).toBeUndefined();
  }, 60000);

  it('SI Reference does not put one document\'s SI fields into the other one', async () => {
    const view: SiView = { title: 'Example SI', targets: [{ key: 'c1', kind: 'compound', label: '1', caption: 'Aspirin', mark: 'cmp1' }], pages: new Map([['c1', 'S6']]), data: new Map() };
    const { dm, f } = await docMode({ runs: [{ text: 'See ' }], paras: [{}] });
    f.ed.setCaret(4);
    const { DocFile } = await import('../src/document/doc-file');
    const other = new DocFile({ ...newDocument(), runs: [{ text: 'Other document' }] } as DocText);
    const si = (dm as never as { siUi: { view: unknown; insertReference(): Promise<void> } }).siUi;
    si.view = async () => ({ link: { path: 'si', title: 'Example SI' }, view });
    answers.push({ key: 'c1', what: 'label' });
    // (the other document's tab shown while the window is open)
    whileAsked.push(() => dm.show({ id: 2, mode: 'document', name: 'Other', document: other, sheetState: null } as never));
    await si.insertReference();
    expect(asked[asked.length - 1].title).toBe('SI Reference');
    expect(rt.plainText(other.t.runs)).toBe('Other document');
    expect(Object.keys(other.t.objects)).toHaveLength(0);
  }, 60000);
});

describe('Escape in the ribbon\'s font, size, indent and spacing boxes', () => {
  it('puts the box back as it was, so leaving it applies nothing', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Benzene', font: 'Arial', size: 11 }], paras: [{}] });
    f.ed.select(0, 7);
    for (const id of ['#doc-font', '#doc-size', '#doc-sp-after']) {
      const el = document.querySelector<HTMLInputElement>(id)!;
      el.dispatchEvent(new Event('focus'));
      const was = el.value;
      el.value = id === '#doc-font' ? 'Courier New' : '30';
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      // (a browser sends change on leaving a box whose value is not what it was when clicked into)
      if (el.value !== was) el.dispatchEvent(new Event('change'));
    }
    expect(f.t.runs[0].font).toBe('Arial');
    expect(f.t.runs[0].size).toBe(11);
    expect(f.t.paras[0]?.spaceAfter).toBeUndefined();
    void dm;
  }, 60000);

  it('applies nothing when a change event comes after Escape anyway, or after Enter', async () => {
    // two sizes chosen: the box shows the first one's, which is not to be put on the other
    const { dm, f } = await docMode({ runs: [{ text: 'Benzene', size: 11 }, { text: ' ring', size: 14 }], paras: [{}] });
    f.ed.select(0, 12);
    const el = document.querySelector<HTMLInputElement>('#doc-size')!;
    el.dispatchEvent(new Event('focus'));
    el.value = '30';
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    el.dispatchEvent(new Event('change'));
    expect(f.t.runs.map((r) => r.size)).toEqual([11, 14]);
    // Enter applies once: the change event on leaving the box makes no second step
    f.ed.select(0, 12);
    el.dispatchEvent(new Event('focus'));
    el.value = '20';
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    el.dispatchEvent(new Event('change'));
    expect(f.t.runs.every((r) => r.size === 20)).toBe(true);
    dm.run('undo');
    expect(f.t.runs.map((r) => r.size)).toEqual([11, 14]);
  }, 60000);
});

describe('resizing a shape whose height is left to its text', () => {
  it('is a step of Undo of its own, not joined to the step before', async () => {
    const { dm, f } = await sized({ runs: [{ text: 'Some text before the object. ' }, objectRun(1, {}), { text: ' And after it.' }], paras: [{}], objects: { 1: { kind: 'textbox', geo: 'rect', runs: [{ text: '' }], w: 100, float: { wrap: 'square', x: 60, y: 30 } } } as never });
    // a step before: typing at the end
    f.ed.setCaret(rt.plainText(f.t.runs).length);
    f.ed.type('!');
    const typed = rt.plainText(f.t.runs);
    const d = priv(dm);
    (d as unknown as { dragging: unknown }).dragging = { kind: 'shape', id: 1, w0: 100, h0: 40, from: { x: 0, y: 0 } };
    const v = viewOf(dm);
    for (const k of [1, 2, 3]) { const s = v.toScreen(10 * k, 10 * k); (d.pointerMove as (e: unknown) => void).call(dm, { clientX: s.x, clientY: s.y, buttons: 1 }); }
    expect((f.t.objects[1] as { w: number }).w).not.toBe(100);
    dm.run('undo');
    expect((f.t.objects[1] as { w: number; h?: number }).w).toBe(100);
    expect((f.t.objects[1] as { h?: number }).h).toBeUndefined();
    // (the typing is still there: the resize was its own step)
    expect(rt.plainText(f.t.runs)).toBe(typed);
  }, 60000);
});

describe('resizing a structure\'s frame', () => {
  it('is one step of Undo, even when the drag goes back to its first size on the way', async () => {
    const frame = { x: 0, y: 0, w: 100, h: 60 };
    const { dm, f } = await sized({ runs: [{ text: 'Text before. ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents: ETHANE, frame } } as never });
    f.ed.setCaret(0);
    f.ed.type('!');
    const typed = rt.plainText(f.t.runs);
    const d = priv(dm);
    (d as unknown as { dragging: unknown }).dragging = { kind: 'frame', id: 1, frame, k: 1, min: { w: 18, h: 18 }, from: { x: 0, y: 0 } };
    const v = viewOf(dm);
    // (a first move that changes nothing, one that makes it bigger, one back to its first size, and on)
    for (const k of [0, 1, 0, 2, 3]) { const s = v.toScreen(10 * k, 10 * k); (d.pointerMove as (e: unknown) => void).call(dm, { clientX: s.x, clientY: s.y, buttons: 1 }); }
    expect((f.t.objects[1] as { frame: { w: number } }).frame.w).toBe(130);
    dm.run('undo');
    expect((f.t.objects[1] as { frame: { w: number; h: number } }).frame).toMatchObject({ w: 100, h: 60 });
    expect(rt.plainText(f.t.runs)).toBe(typed);
    // (the next Undo is the typing's: no step of the drag is left that seems to do nothing)
    dm.run('undo');
    expect(rt.plainText(f.t.runs)).not.toBe(typed);
  }, 60000);
});

describe('a grammar fix over text tracked as deleted', () => {
  it('keeps the deletion, with changes not tracked', async () => {
    // "the [big ]the cat": the doubled word reads as "the the cat" without the deleted word
    const { dm, f } = await docMode({ runs: [{ text: 'We saw the ' }, { text: 'big ', rev: rev('del') }, { text: 'the cat.' }], paras: [{}] });
    const pr = (dm as never as { proofing: { grammar: boolean; spelling(): void; proofed(): { list: { kind: string; start: number; end: number; choices: string[] }[] }; change(p: unknown, to: string): void } }).proofing;
    pr.grammar = true;
    pr.spelling();
    const p = pr.proofed().list.find((x) => x.kind === 'grammar' && x.start === 10 && x.end === 18);
    expect(p, 'the doubled word is found').toBeTruthy();
    (pr as unknown as { shownIn: unknown }).shownIn = { file: f, t: f.t, text: rt.plainText(f.t.runs).slice(p!.start, p!.end) };
    pr.change(p, p!.choices[0]);
    // the deleted word is still there, still marked deleted
    expect(f.t.runs.some((r) => r.text.includes('big') && r.rev && /del/.test(r.rev))).toBe(true);
    const kept = rt.plainText(f.t.runs.filter((r) => !(r.rev && /del/.test(r.rev))));
    expect(kept).toBe('We saw the cat.');
  }, 60000);

  it('keeps the deletion for a spelling suggestion from the right-click menu', async () => {
    // "te[xx]h" reads as "teh" without the deleted letters, and "the" is suggested for it
    const { dm, f } = await docMode({ runs: [{ text: 'See te' }, { text: 'xx', rev: rev('del') }, { text: 'h cat.' }], paras: [{}] });
    const fake = {
      misspelled: (text: string): [number, number][] => { const i = text.indexOf('teh'); return i < 0 ? [] : [[i, i + 3]]; },
      suggestions: (w: string) => (w === 'teh' ? ['the'] : []),
      setPersonal: () => undefined, ignore: () => undefined,
    };
    (dm as never as { speller: unknown }).speller = fake;
    f.ed.setCaret(0);
    (priv(dm).contextMenu as (o: number, x: number, y: number) => boolean).call(dm, 5, 10, 10);
    const b = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find((x) => x.textContent?.trim() === 'the');
    expect(b, 'the suggestion is offered').toBeTruthy();
    b!.click();
    expect(f.t.runs.some((r) => r.text === 'xx' && r.rev && /del/.test(r.rev))).toBe(true);
    expect(rt.plainText(f.t.runs.filter((r) => !(r.rev && /del/.test(r.rev))))).toBe('See the cat.');
  }, 60000);
});

describe('dragging a floating figure lined up in the margins', () => {
  // two sections: the second's margins 2 in each side (the first's 1 in)
  const twoSections = (o: DocObject): Partial<DocText> => {
    const page = newDocument().page;
    return {
      runs: [{ text: 'First section\nSecond ' }, objectRun(1, {}), { text: ' section' }],
      paras: [{}, { section: { kind: 'nextPage', page: { ...page, left: 144, right: 144 } } } as never],
      objects: { 1: o } as never,
    };
  };
  it('moves from where its own section\'s margins put it', async () => {
    const { dm, f } = await sized(twoSections({ kind: 'picture', src: PIC, w: 100, h: 50, float: { wrap: 'square', x: 0, y: 0, align: 'right' } }));
    const o = f.layout().objects.find((x) => x.id === 1)!;
    const s = viewOf(dm).toScreen(o.x + o.w / 2, o.y + o.h / 2);
    pointer(dm, 'pointerdown', s.x, s.y);
    const d = (dm as never as { dragging: { kind: string; float: { x: number; align?: string } } }).dragging;
    expect(d.kind).toBe('move');
    const page = newDocument().page;
    // right-aligned in the second section's text width: its width less the figure's
    expect(d.float.x).toBeCloseTo(page.w - 288 - o.w, 1);
    expect(d.float.align).toBeUndefined();
  }, 60000);
  it('sized from its left corner: no longer lined up, so its left edge moves', async () => {
    const { dm, f } = await sized(twoSections({ kind: 'drawing', contents: ETHANE as never, float: { wrap: 'square', x: 0, y: 0, align: 'right' } }));
    const at = rt.plainText(f.t.runs).indexOf('\uFFFC');
    f.ed.select(at, at + 1);
    const o = f.layout().objects.find((x) => x.id === 1)!;
    const s = viewOf(dm).toScreen(o.x, o.y);
    pointer(dm, 'pointerdown', s.x, s.y);
    const d = (dm as never as { dragging: { kind: string; float?: { x: number; align?: string } } }).dragging;
    expect(d.kind).toBe('resize');
    expect(d.float?.align).toBeUndefined();
  }, 60000);
});

describe('SI Reference: Label and page', () => {
  const view: SiView = {
    title: 'Example SI',
    targets: [{ key: 'c1', kind: 'compound', label: '1', caption: 'Aspirin', mark: 'cmp1' }],
    pages: new Map([['c1', 'S6']]),
    data: new Map(),
  };
  it('leaves the text after it plain and is one step of Undo', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'See ' }], paras: [{}] });
    f.ed.setCaret(4);
    const si = (dm as never as { siUi: { view: unknown; insertReference(): Promise<void> } }).siUi;
    si.view = async () => ({ link: { path: 'si', title: 'Example SI' }, view });
    answers.push({ key: 'c1', what: 'both' });
    await si.insertReference();
    expect(rt.plainText(f.t.runs)).toBe('See \uFFFC, page \uFFFC');
    // the ", page " after the bold ID is not bold
    expect(f.t.runs.find((r) => r.text.includes('page'))?.bold).toBeFalsy();
    dm.run('undo');
    expect(rt.plainText(f.t.runs)).toBe('See ');
  }, 60000);
});

describe('the Linked SI panel\'s Use SI Value button', () => {
  it('adds % only to a bare number', () => {
    expect(useSiLabel({ si: '85', what: 'yield' })).toBe('Use 85% Here');
    expect(useSiLabel({ si: '85%', what: 'yield' })).toBe('Use 85% Here');
    expect(useSiLabel({ si: 'quant.', what: 'yield' })).toBe('Use quant. Here');
  });
});

describe('the right-click menu on text chosen in a table cell', () => {
  it('offers Raise Charge Digits', async () => {
    const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Fe3+' }] }, { runs: [{ text: 'B' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'Body\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    (priv(dm).startCell as (id: number, r: number, c: number) => boolean).call(dm, 2, 0, 0);
    f.textEd.select(0, 4);
    (priv(dm).contextMenu as (o: number, x: number, y: number) => boolean).call(dm, 6, 10, 10);
    expect(document.body.textContent).toContain('Raise Charge Digits');
  }, 60000);
});

describe('an original picture\'s card beside a scrolled page', () => {
  it('is cut to the document\'s pane, and hidden when out of it', () => {
    const pane = { top: 100, bottom: 600 };
    expect(clipToPane(200, 100, pane)).toEqual({ top: 0, bottom: 0 });
    expect(clipToPane(50, 100, pane)).toEqual({ top: 50, bottom: 0 });
    expect(clipToPane(550, 100, pane)).toEqual({ top: 0, bottom: 50 });
    expect(clipToPane(-200, 100, pane)).toBeNull();
    expect(clipToPane(700, 100, pane)).toBeNull();
  });
});

describe('a Zotero citation put in', () => {
  it('joins the step of Undo of the Zotero command that put it in', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] }, { zoteroPost: async () => ({ status: 200, text: '' }) });
    f.ed.setCaret(4);
    f.ed.type('!');
    // (Zotero's Add Citation: a change to the text, then the citation put in)
    zoteroDoes.push((h) => {
      h.change({ ...f.t, runs: [{ text: 'Text!.' }] } as DocText);
      f.ed.setCaret(6);
      h.insert({ kind: 'cite', ids: ['r1'] } as never, false);
    });
    await (priv(dm).zotero as (c: string) => Promise<void>).call(dm, 'addEditCitation');
    expect(rt.plainText(f.t.runs)).toBe('Text!.\uFFFC');
    dm.run('undo');
    // (the whole command undone, and only it: the typing before stays)
    expect(rt.plainText(f.t.runs)).toBe('Text!');
  }, 60000);
});

describe('Show/Hide ¶ from the lower pane of a split window', () => {
  it('shows the marks in both panes', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    const d = dm as never as { view: { showMarks: boolean }; views: { showMarks: boolean }[]; split: { view: { showMarks: boolean } } | null; setSplit(on: boolean): void };
    d.setSplit(true);
    expect(d.split).toBeTruthy();
    // the lower pane worked in
    d.view = d.split!.view;
    dm.run('show-marks');
    expect(d.views.every((v) => v.showMarks)).toBe(true);
  }, 60000);
});

describe('Split Table with a word just typed in the cell', () => {
  it('keeps what leaving the cell does to that word', async () => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Row 1' }] }], [{ runs: [{ text: 'Row 2' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'Body\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    (priv(dm).startCell as (id: number, r: number, c: number) => boolean).call(dm, 2, 1, 0);
    // leaving the cell changes its text (as finishing a word may: AutoCorrect)
    const tables = (dm as never as { tables: { host: { leaveCell(): void } ; splitTable(): void } }).tables;
    const leave = tables.host.leaveCell;
    tables.host.leaveCell = () => {
      leave();
      const t = f.t.objects[2] as { kind: 'table'; table: { rows: { runs: { text: string }[] }[][] } };
      const rows = t.table.rows.map((r, i) => (i === 1 ? [{ ...r[0], runs: [{ text: 'Row 2 finished' }] }] : r));
      f.ed.update({ ...f.t, objects: { ...f.t.objects, 2: { ...t, table: { ...t.table, rows } } } } as never, 'AutoCorrect');
    };
    tables.splitTable();
    const texts = Object.values(f.t.objects).filter((o) => o.kind === 'table').flatMap((o) => (o as { table: { rows: { runs: { text: string }[] }[][] } }).table.rows.flat().map((c) => rt.plainText(c.runs as never)));
    expect(texts).toContain('Row 2 finished');
  }, 60000);
});

describe('Restrict Editing and form fields', () => {
  it('does not count a deleted form field as one to fill in', async () => {
    const flashes: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'Name' }], paras: [{}], objects: { 3: { kind: 'form', type: 'text', name: 'Name' } } as never }, { flash: (m: string) => { flashes.push(m); } });
    answers.push({ edit: 'forms', pw: '', pw2: '' });
    await (dm as never as { indexes: { restrictEditing(): Promise<void> } }).indexes.restrictEditing();
    expect(f.t.protect).toBeUndefined();
    expect(flashes.join(' ')).toMatch(/no form fields/);
  }, 60000);
  it('does not ask for a form field\'s entry when the document is read-only', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Name ' }, objectRun(3, {})], paras: [{}], objects: { 3: { kind: 'form', type: 'text', name: 'Name' } } as never });
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as never, 'Restrict Editing');
    const n = asked.length;
    await (dm as never as { indexes: { formOptions(id: number): Promise<void> } }).indexes.formOptions(3);
    expect(asked.length).toBe(n);
  }, 60000);
});

describe('an embedded object shown as its icon, saved in its program', () => {
  it('keeps the icon\'s pixel size', async () => {
    const embed = embedFile('notes.txt', new TextEncoder().encode('hello'), true);
    const { dm, f } = await docMode({ runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: PIC, w: 40, h: 40, px: { w: 64, h: 64 }, embed } } as never }, { objectPicture: async () => ({ src: PIC, w: 40, h: 40 }) });
    await (priv(dm).objectSaved as (f: DocFile, id: number, name: string, b: Uint8Array) => Promise<void>).call(dm, f, 1, 'notes.txt', new TextEncoder().encode('hello again'));
    expect((f.t.objects[1] as { px?: unknown }).px).toEqual({ w: 64, h: 64 });
  }, 60000);
});

describe('Delete Table on a table inside a text box', () => {
  it('takes the table out of the text box', async () => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    const { dm, f } = await docMode({
      runs: [{ text: 'Body ' }, objectRun(1, {})], paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'In the box ' }, objectRun(2, {})], w: 200, float: { wrap: 'square', x: 0, y: 0 } }, 2: { kind: 'table', table } } as never,
    });
    expect((priv(dm).startCell as (id: number, r: number, c: number) => boolean).call(dm, 2, 0, 0)).toBe(true);
    dm.run('table-delete');
    expect((f.t.objects[1] as { runs: { obj?: number }[] }).runs.some((r) => r.obj === 2)).toBe(false);
  }, 60000);
});

describe('the equation check', () => {
  it('knows \\langle and \\rangle after \\left and \\right', () => {
    expect(mathProblems('\\left\\langle x \\right\\rangle').unknown).toEqual([]);
    // (alone they are still not known: the reader shows them as typed)
    expect(mathProblems('\\langle x').unknown).toEqual(['\\langle']);
    // (after a \right that closes no \left, the reader shows \rangle as typed, so it is still not known)
    expect(mathProblems('x \\right\\rangle').unknown).toEqual(['\\rangle']);
  });
});

describe('Insert ▸ Bookmark', () => {
  it('names its button OK, as it adds, goes to or deletes', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Results' }], paras: [{}] });
    const n = asked.length;
    await (priv(dm).bookmarkDialog as () => Promise<void>).call(dm);
    expect(asked[n].title).toBe('Bookmark');
    expect(asked[n].opts.ok).toBe('OK');
  }, 60000);
});

describe('a heading carried on after a line break (Shift+Enter)', () => {
  it('is one entry in the table of contents, at its first line', () => {
    const t = { ...newDocument(), runs: [{ text: 'Synthesis of\nAspirin\nBody' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, {}] } as DocText;
    expect(tocEntries(t)).toEqual([{ level: 1, text: 'Synthesis of Aspirin', para: 0 }]);
  });

  it('keeps the number of a numbered heading whose first line is empty', () => {
    const t = { ...newDocument(), runs: [{ text: '\nAspirin\nBody' }], paras: [{ style: 'Heading1', list: 'number' }, { style: 'Heading1', list: 'number', cont: true, soft: true }, {}] } as DocText;
    const got = tocEntries(t);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ level: 1, text: 'Aspirin', para: 0 });
    expect(got[0].num).toBeTruthy();
  });
});

describe('the note after saving as RTF or OpenDocument', () => {
  it('says comments are left out (only their text\'s place was kept)', () => {
    for (const name of ['Report.rtf', 'Report.odt']) {
      const note = documentSaveNote(name, false);
      expect(note).toMatch(/comments are left out/);
      expect(note).not.toMatch(/comments as their text/);
    }
    expect(documentSaveNote('Report.rtf', true)).toMatch(/comments are left out/);
  });
});

describe('stopping protection from a file with a damaged salt', () => {
  it('says the password does not open it, rather than failing', async () => {
    const p = { edit: 'readOnly' as const, hash: 'AAAA', salt: '***not base64***', alg: 'SHA-512', spin: 10 };
    expect(passwordOpens(p, 'secret')).toBe(false);
    await expect(passwordOpensAsync(p, 'secret')).resolves.toBe(false);
  });
});

void press;
