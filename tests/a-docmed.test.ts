// @vitest-environment jsdom
// Document mode, a batch of twelve fixes: the page's text after a header or a field label is drawn;
// Undo of a picture or page setting changed while a table cell, box, note or header is typed into;
// Zotero, Mendeley and EndNote page numbers kept; right-click; Borders and Sort in a cell; tracked
// formatting of similar text; Paste of a cut shape and of a web page's picture; comments in the menu;
// an equation after a section break; Different first page in a linked section.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60000 });

let answers: Record<string, string>[] = [];
const asked: string[] = [];
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: vi.fn(async (t: string, fields: { name: string; value?: string }[]) => { asked.push(t); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...(answers.shift() ?? {}) }; }),
}));
let chosen: string[] | null = null;
vi.mock('../src/ui/references-dialog', async (orig) => ({ ...(await orig<typeof import('../src/ui/references-dialog')>()), chooseReferences: vi.fn(async () => chosen) }));
let equation: { tex: string; display?: boolean } | null = null;
vi.mock('../src/ui/equation-dialog', async (orig) => ({ ...(await orig<typeof import('../src/ui/equation-dialog')>()), askEquation: vi.fn(async () => equation) }));
let altAnswer: string | null = null;
vi.mock('../src/ui/accessibility-pane', async (orig) => ({ ...(await orig<typeof import('../src/ui/accessibility-pane')>()), askAltText: vi.fn(async () => altAnswer) }));

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { docMode, type } from './doc-mode-harness';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { writeCite, type CiteLive } from '../src/document/live-cites';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { setReviewAuthor } from '../src/document/revisions';
import { readWebClipboard } from '../src/io/clipboard';
import type { DocFile } from '../src/document/doc-file';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

/* eslint-disable @typescript-eslint/no-explicit-any */
const priv = (dm: unknown) => dm as any;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pngBytes = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0));
const picture = { kind: 'picture', src: PNG, w: 40, h: 30, px: { w: 1, h: 1 } } as DocObject;
const tableOf = (...rows: TextRun[][][]): DocObject => ({ kind: 'table', table: { cols: rows[0].map(() => 100), rows: rows.map((r) => r.map((runs) => ({ runs }))), head: 0, lines: 'grid' } }) as unknown as DocObject;
const cellText = (f: DocFile, id: number, r = 0, c = 0) => rt.plainText((f.t.objects[id] as any).table.rows[r][c].runs);
const shape = { kind: 'textbox', runs: [], w: 60, h: 40, geo: 'rect', fill: '#ff0000', float: { wrap: 'square', x: 200, y: 0 } } as unknown as DocObject;

afterEach(() => { answers = []; asked.length = 0; chosen = null; equation = null; altAnswer = null; document.querySelectorAll('.context-menu').forEach((m) => m.remove()); });

/** The canvas as a browser keeps it: its settings stay between paints, save and restore put them back. */
async function painted(change: (dm: any, f: DocFile) => void): Promise<string[]> {
  const { dm, f } = await docMode({ runs: [{ text: 'Benzoic acid' }], paras: [{}] });
  const p = priv(dm);
  let state: Record<string, unknown> = { textBaseline: 'alphabetic' };
  const stack: Record<string, unknown>[] = [];
  const drawn: string[] = [];
  const base = p.view.canvas.getContext('2d');
  const ctx = new Proxy({}, {
    get: (_t, k: string) => (k === 'save' ? () => { stack.push({ ...state }); } : k === 'restore' ? () => { state = stack.pop() ?? state; }
      : k === 'fillText' ? (t: string) => { if ('Benzoic acid'.includes(t)) drawn.push(String(state.textBaseline)); }
        : k in state ? state[k] : base[k]),
    set: (_t, k: string, v) => { state[k] = v; return true; },
  });
  p.view.canvas.getContext = () => ctx;
  p.view.sizeSpace = () => {};
  change(p, f);
  p.view.w = 2000; p.view.h = 2000; p.view.scroller.scrollTop = 0; p.view.scroller.scrollLeft = 0;
  p.view.paint();
  drawn.length = 0;
  p.view.paint();
  return drawn;
}

describe('the page\'s text stays on its line', () => {
  it('after a header was opened for typing', async () => {
    const drawn = await painted((p) => { p.startHf(0, 'header'); });
    expect(drawn.length).toBeGreaterThan(0);
    expect(new Set(drawn)).toEqual(new Set(['alphabetic']));
  });
  it('after a field\'s label was shown', async () => {
    const drawn = await painted((p) => {
      const was = p.view.overlay;
      p.view.overlay = () => ({ ...was(), marks: { brackets: [{ start: 0, end: 7, color: '#336699', label: 'Name' }] } });
    });
    expect(drawn.length).toBeGreaterThan(0);
    expect(new Set(drawn)).toEqual(new Set(['alphabetic']));
  });
});

describe('Undo of a change to a picture in what is typed into', () => {
  /** A document with a picture in a table cell, box, note or header, letters typed after it and the picture picked. */
  async function open(where: 'cell' | 'textbox' | 'note' | 'header') {
    const holder: Record<string, DocObject> = {
      cell: tableOf([[{ text: 'Entry ' }, objectRun(1, {})]]),
      textbox: { kind: 'textbox', w: 150, runs: [{ text: 'Entry ' }, objectRun(1, {})] } as unknown as DocObject,
      note: { kind: 'note', runs: [{ text: 'Entry ' }, objectRun(1, {})] } as unknown as DocObject,
    };
    const { dm, f, ta } = await docMode({ runs: where === 'header' ? [{ text: 'Body' }] : [{ text: 'Body ' }, objectRun(2, {})], paras: [{}], objects: { 1: picture, ...(where === 'header' ? {} : { 2: holder[where] }) } as never });
    const p = priv(dm);
    if (where === 'header') f.ed.update({ ...f.t, hf: { ...f.t.hf, bodies: { header: { runs: [{ text: 'Entry ' }, objectRun(1, {})] } } } } as DocText, 'Header');
    if (where === 'cell') p.startCell(2, 0, 0); else if (where === 'header') p.startHf(0, 'header'); else p.startBox(2);
    f.textEd.setCaret(0);
    type(ta, 'abc');
    f.textEd.select(9, 10);
    expect(dm.pickedObject()).toBe(1);
    const text = () => (where === 'cell' ? cellText(f, 2) : where === 'header' ? rt.plainText(f.t.hf.bodies!.header!.runs) : rt.plainText((f.t.objects[2] as any).runs));
    expect(text()).toMatch(/^abcEntry/);
    return { dm, p, f, ta, text };
  }
  /** One Ctrl+Z takes back the change alone, the next one the typing, and Redo brings both back. */
  async function check(where: Parameters<typeof open>[0], change: (dm: any) => unknown) {
    const { dm, p, f, text } = await open(where);
    const was = f.t.objects[1];
    await change(p);
    const now = f.t.objects[1];
    expect(now).not.toEqual(was);
    // (still typed into, the picture still picked)
    expect(f.box).toBeTruthy();
    expect(dm.pickedObject()).toBe(1);
    dm.run('undo');
    expect(f.t.objects[1]).toEqual(was);
    expect(text()).toMatch(/^abcEntry/);
    dm.run('redo');
    expect(f.t.objects[1]).toEqual(now);
    dm.run('undo');
    dm.run('undo');
    expect(text()).toMatch(/^Entry/);
  }
  for (const where of ['cell', 'textbox', 'note', 'header'] as const) {
    it(`takes back Brightness in a ${where}, not the letters typed before it`, () => check(where, (p) => p.setPictureFx(1, { bright: 0.2 })));
  }
  it.each<[string, (p: any) => unknown]>([
    ['its size', (p) => p.setScale(1, 2)],
    ['its frame', (p) => p.setLook(1, { frame: 1 })],
    ['its alt text', (p) => { altAnswer = 'A flask'; return p.altText(1); }],
    ['its turn (Rotate)', (p) => p.arranging.update({ ...p.file.t, objects: { ...p.file.t.objects, 1: { ...p.file.t.objects[1], rot: 90 } } }, 'Rotate')],
  ])('takes back %s in a cell', (_k, change) => check('cell', change));

  it('takes back a page setting from the settings pane, not the typing', async () => {
    const { dm, p, f, text } = await open('cell');
    const top = f.t.page.top;
    p.panel.changeSec('Page Setup', (x: any) => ({ page: { ...x.page, top: 100 } }));
    expect(f.t.page.top).toBe(100);
    dm.run('undo');
    expect(f.t.page.top).toBe(top);
    expect(text()).toMatch(/^abcEntry/);
  });
  it('takes back a comment resolved in the margin, not the typing', async () => {
    const { dm, p, f, text } = await open('cell');
    p.comments.change({ ...f.t, comments: { 1: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check', done: true } } }, 'Resolve Comment');
    dm.run('undo');
    expect(f.t.comments).toBeUndefined();
    expect(text()).toMatch(/^abcEntry/);
  });
  it('takes back a text box\'s fill, not the text typed in it', async () => {
    const { dm, p, f, text } = await open('textbox');
    p.setFill(2, '#ffff00');
    dm.run('undo');
    expect((f.t.objects[2] as any).fill).toBeUndefined();
    expect(text()).toMatch(/^abcEntry/);
  });
  it('a drag of the picture\'s corner in a cell is one step', async () => {
    const { dm, p, f, text } = await open('cell');
    p.dragging = { kind: 'resize', id: 1, w0: 40, scale0: 1, x0: 0 };
    for (const x of [50, 60, 80]) { p.view.toDoc = () => ({ x, y: 0 }); p.pointerMove(new MouseEvent('pointermove')); }
    p.dragging = null;
    expect((f.t.objects[1] as any).scale).toBe(2);
    dm.run('undo');
    expect((f.t.objects[1] as any).scale).toBeUndefined();
    expect(text()).toMatch(/^abcEntry/);
  });

  /** A document with a comment and the plain header (or footer) a new one has, opened for typing. */
  async function plainHeader(typed: string) {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Alpha beta', cmt: '1' }], paras: [{}], comments: { 1: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check' } } as never });
    const p = priv(dm);
    p.startHf(0, 'header');
    f.textEd.setCaret(0);
    type(ta, typed);
    const text = () => { const hf = sectionsOf(f.t)[0].hf; return rt.plainText(hf.bodies?.header?.runs ?? []) + hf.header.join(''); };
    return { dm, p, f, text };
  }
  it.each(['', 'abc'])('one Ctrl+Z takes back a comment resolved while a plain-text header is typed into (typed: "%s")', async (typed) => {
    const { dm, p, f, text } = await plainHeader(typed);
    p.comments.change({ ...f.t, comments: { 1: { ...f.t.comments![1], done: true } } }, 'Resolve Comment');
    expect(f.box?.hf).toBeTruthy();
    dm.run('undo');
    expect(f.t.comments![1].done).toBeFalsy();
    expect(text()).toContain(typed);
    dm.run('redo');
    expect(f.t.comments![1].done).toBe(true);
    dm.run('undo');
    dm.run('undo');
    expect(text()).not.toContain('abc');
  });
  it('one Ctrl+Z takes back a page setting, or a ready-made header, with a plain-text header open', async () => {
    const { dm, p, f, text } = await plainHeader('abc');
    const top = f.t.page.top;
    p.setSection({ page: { ...f.t.page, top: 100 } }, 'Margins');
    expect(f.t.page.top).toBe(100);
    dm.run('undo');
    expect(f.t.page.top).toBe(top);
    expect(text()).toContain('abc');
    p.startHf(0, 'header');
    p.hfPreset({ kind: 'header', name: 'Title', zones: ['Benzoic acid', '', ''], number: -1 });
    expect(text()).toContain('Benzoic acid');
    dm.run('undo');
    expect(text()).toContain('abc');
    expect(text()).not.toContain('Benzoic acid');
  });
  it('a header only opened is still closed by Ctrl+Z, though a setting that changes nothing was chosen', async () => {
    const { dm, p, f } = await plainHeader('');
    f.ed.update({ ...f.t }, null);
    p.setSection({}, 'Margins');
    const was = f.ed.text;
    dm.run('undo');
    expect(f.box).toBeFalsy();
    expect(f.ed.text).toBe(was);
  });
  it.each(['one', 'all'])('takes back Replace (%s) in the document, not the typing in a cell', async (which) => {
    const { dm, p, f, text } = await open('cell');
    dm.find(true);
    const q = <T extends HTMLElement>(sel: string) => p.finder.el.querySelector(sel) as T;
    q<HTMLInputElement>('.df-find').value = 'Body';
    q<HTMLInputElement>('.df-find').dispatchEvent(new Event('input'));
    q<HTMLInputElement>('.df-with').value = 'Text';
    q<HTMLButtonElement>(`[data-act="${which}"]`).click();
    expect(f.ed.text).toMatch(/^Text /);
    dm.run('undo');
    expect(f.ed.text).toMatch(/^Body /);
    expect(text()).toMatch(/^abcEntry/);
  });
});

describe('a citation from Zotero, Mendeley or EndNote edited here', () => {
  const ref = (id: string) => ({ id, type: 'article', authors: ['Researcher, A.'], title: `Article ${id}`, journal: 'J. Example', year: '2020', volume: '1', issue: '', pages: '1', doi: '', url: '', publisher: '', live: { app: 'zotero', id } });
  const live: CiteLive = { app: 'zotero', id: 'c1', items: { r1: { locator: '42', label: 'page', prefix: 'see ' }, r2: { locator: '7' } }, code: 'ITEM CSL_CITATION {}', text: '1,2', for: 'r1 r2', all: 'r1 r2' };
  const open = async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Known' }, objectRun(1, {})], paras: [{}], references: ['r1', 'r2', 'r3'].map(ref) as never, objects: { 1: { kind: 'cite', refs: ['r1', 'r2'], live } } as never });
    f.ed.select(5, 6);
    return { p: priv(dm), f };
  };
  it('changes nothing when Insert is pressed with the same references', async () => {
    const { p, f } = await open();
    const was = f.t;
    chosen = ['r1', 'r2'];
    await p.insertCitation();
    expect(f.t).toBe(was);
  });
  it('keeps the page number and prefix of a reference that stays, in the Word field too', async () => {
    const { p, f } = await open();
    chosen = ['r1', 'r3'];
    await p.insertCitation();
    const o = f.t.objects[1] as Extract<DocObject, { kind: 'cite' }>;
    expect(o).toEqual({ kind: 'cite', refs: ['r1', 'r3'], live: { app: 'zotero', id: 'c1', items: { r1: live.items!.r1 } } });
    const out = writeCite('zotero', o.refs.map((id) => f.t.references!.find((r) => r.id === id)!), o.live, '1,3').instr;
    const json = JSON.parse(out.slice(out.indexOf('{')));
    expect(json.citationItems[0]).toMatchObject({ locator: '42', label: 'page', prefix: 'see ' });
    expect(json.citationItems[1].locator).toBeUndefined();
  });
  it('keeps them in a saved Word file, for the references that stay', async () => {
    const { p, f } = await open();
    f.ed.update({ ...f.t, citeManager: 'zotero' } as DocText, 'Reference Manager');
    f.ed.select(5, 6);
    chosen = ['r1', 'r3'];
    await p.insertCitation();
    const deps = { figure: async () => { throw new Error('no figures'); }, measure: (t: string, st: { size: number }) => t.length * st.size * 0.5, cdxml: () => '', fromCdxml: () => null, scan: () => null, pictures: async () => [] } as unknown as DocxDeps;
    const { doc } = await readDocx(await writeDocx(f.t, deps));
    const o = Object.values(doc.objects).find((x) => x.kind === 'cite') as Extract<DocObject, { kind: 'cite' }>;
    expect(o.refs).toHaveLength(2);
    expect(o.live?.items?.[o.refs[0]]).toMatchObject({ locator: '42', label: 'page', prefix: 'see ' });
    expect(o.live?.items?.[o.refs[1]]?.locator).toBeUndefined();
  });
});

describe('right-click', () => {
  const click = (p: any, at: { x: number; y: number }) => {
    p.view.toDoc = () => at;
    p.view.scroller.dispatchEvent(new MouseEvent('contextmenu', { clientX: 5, clientY: 5, bubbles: true, cancelable: true, button: 2 }));
  };
  /** The point in the middle of the text from a to b. */
  const mid = (f: DocFile, ed: any, a: number, b: number) => { const s = ed.layout().lines.find((l: any) => l.start <= a && b <= l.end)!; return { x: s.x + ((a + b) / 2 - s.start) * (s.width / (s.end - s.start)), y: s.y - 2 }; };

  it('puts the caret where it was clicked, so Delete leaves the word selected elsewhere alone', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha beta\ngamma delta' }], paras: [{}, {}] });
    f.ed.select(0, 5);
    click(priv(dm), mid(f, f.ed, 13, 14));
    expect(f.ed.collapsed).toBe(true);
    expect(f.ed.start).toBeGreaterThanOrEqual(13);
    dm.run('delete');
    expect(f.ed.text.startsWith('Alpha beta\n')).toBe(true);
  });
  it('keeps the selection when it is clicked', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha beta\ngamma delta' }], paras: [{}, {}] });
    f.ed.select(0, 5);
    click(priv(dm), mid(f, f.ed, 2, 3));
    expect([f.ed.start, f.ed.end]).toEqual([0, 5]);
  });
  it('keeps the selection for the Menu key', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Alpha beta\ngamma delta' }], paras: [{}, {}] });
    f.ed.select(0, 5);
    const p = priv(dm);
    p.view.toDoc = () => mid(f, f.ed, 13, 14);
    ta.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect([f.ed.start, f.ed.end]).toEqual([0, 5]);
  });
  it('picks the picture clicked, in the text and in a table cell, and the menu is the picture\'s', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha ' }, objectRun(1, {}), objectRun(2, {})], paras: [{}], objects: { 1: picture, 2: tableOf([[{ text: 'Yield ' }, objectRun(3, {})]]), 3: { ...picture } } as never });
    const p = priv(dm);
    const over = (id: number) => { const o = f.layout().objects.find((x) => x.id === id)!; return { x: o.x + o.w / 2, y: o.y + o.h / 2 }; };
    f.ed.select(0, 3);
    click(p, over(1));
    expect(dm.pickedObject()).toBe(1);
    expect(document.querySelector('.context-menu')!.textContent).toContain('Picture Format…');
    click(p, over(3));
    expect(f.box?.cell).toEqual({ r: 0, c: 0 });
    expect(dm.pickedObject()).toBe(3);
  });
  it('on another place with similar formatting: Delete takes that one, bold still changes them all', async () => {
    const make = () => docMode({ runs: [{ text: 'one ' }, { text: 'two', italic: true }, { text: ' three ' }, { text: 'four', italic: true }], paras: [{}] });
    const { dm, f } = await make();
    f.ed.setCaret(5);
    dm.run('select-similar');
    click(priv(dm), mid(f, f.ed, 15, 16));
    dm.run('delete');
    expect(f.ed.text).toBe('one two three ');
    const again = await make();
    again.f.ed.setCaret(5);
    again.dm.run('select-similar');
    click(priv(again.dm), mid(again.f, again.f.ed, 15, 16));
    again.dm.run('doc-bold');
    expect(again.f.t.runs.filter((r) => r.bold).map((r) => r.text)).toEqual(['two', 'four']);
  });
  it.each(['right', 'left'])('a %s-click on a picture floating over a table picks the picture, not the cell under it', async (button) => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 1: { ...picture, float: { wrap: 'front', x: 20, y: 20 } }, 2: tableOf([[{ text: 'Toluene' }]], [[{ text: 'Acetone' }]]) } as never });
    const p = priv(dm);
    const o = f.layout().objects.find((x) => x.id === 1)!;
    const at = { x: o.x + 5, y: o.y + 5 };
    expect(p.cellAt(at)?.id).toBe(2);
    p.startCell(2, 1, 0);
    if (button === 'right') click(p, at);
    else { p.view.toDoc = () => at; p.view.scroller.setPointerCapture = () => {}; for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(p.view.scroller, k, { configurable: true, value: 600 }); p.pointerDown(new MouseEvent('pointerdown', { button: 0 })); }
    expect(f.box).toBeFalsy();
    expect(dm.pickedObject()).toBe(1);
  });
  it('on a table cell\'s start offers nothing for a comment at the start of the document', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha', cmt: '1' }, { text: ' beta ' }, objectRun(2, {})], paras: [{}], comments: { 1: { author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check' } } as never, objects: { 2: tableOf([[{ text: 'Entry' }]]) } as never });
    const p = priv(dm);
    expect(p.comments.placed()).toHaveLength(1);
    click(p, mid(f, f.ed, 1, 2));
    expect(document.querySelector('.context-menu')!.textContent).toContain('Delete Comment');
    p.startCell(2, 0, 0);
    p.contextMenu(1, 5, 5);
    expect(document.querySelector('.context-menu')!.textContent).toContain('New Comment');
    expect(document.querySelector('.context-menu')!.textContent).not.toContain('Delete Comment');
  });
});

describe('commands in a table cell', () => {
  const open = async () => {
    const got = await docMode({ runs: [{ text: 'Alpha\nbeta\n' }, objectRun(2, {})], paras: [{}, {}, {}], objects: { 2: tableOf([[{ text: 'Toluene' }], [{ text: '9' }]], [[{ text: 'Acetone' }], [{ text: '3' }]]) } as never });
    got.f.ed.select(0, 8);
    priv(got.dm).startCell(2, 0, 0);
    return got;
  };
  it.each(['para-border-last', 'border-all', 'borders-shading', 'shading-none'])('%s works on the cell\'s paragraph, not the document\'s', async (cmd) => {
    const { dm, f } = await open();
    if (cmd === 'shading-none') f.textEd.setSelectedParas({ shade: '#d9e2f3' }, 'Shading');
    const body = f.t.paras;
    answers = [{ top: 'true' }];
    dm.run(cmd);
    await vi.waitFor(() => { const p0 = (f.t.objects[2] as any).table.rows[0][0].paras?.[0]; if (cmd === 'shading-none') expect(p0?.shade).toBeUndefined(); else expect(p0?.border).toBeTruthy(); });
    expect(f.box?.cell).toBeTruthy();
    expect(f.t.paras).toEqual(body);
  });
  it('Borders works on the text box typed into', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 } } as never });
    priv(dm).startBox(1);
    dm.run('para-border-last');
    expect((f.t.objects[1] as any).paras?.[0]?.border).toBeTruthy();
    expect(f.t.paras[0].border).toBeUndefined();
  });
  it.each([['bulletlib-0', 'bullet'], ['multilevel-outline', 'number']])('%s makes a list of the cell\'s paragraph, not the document\'s', async (cmd, list) => {
    const { dm, f } = await open();
    const body = f.t.paras;
    dm.run(cmd);
    expect((f.t.objects[2] as any).table.rows[0][0].paras?.[0]).toMatchObject({ list });
    expect(f.box?.cell).toBeTruthy();
    expect(f.t.paras).toEqual(body);
    dm.run('undo');
    expect((f.t.objects[2] as any).table.rows[0][0].paras?.[0]?.list).toBeUndefined();
  });
  it('Page Break in a cell breaks after its table, and leaves the text selected before alone', async () => {
    const { dm, f } = await open();
    dm.run('page-break');
    expect(f.ed.text).toBe('Alpha\nbeta\n\ufffc\n');
    expect(f.t.paras.map((x) => !!x.pageBreak)).toEqual([false, false, false, true]);
    dm.run('undo');
    expect(f.ed.text).toBe('Alpha\nbeta\n\ufffc');
  });
  it('an equation goes in beside the note left for it, and in the text box or table cell typed in, also of a table in a cell', async () => {
    const holders: [string, DocObject, (p: any) => void][] = [
      ['cell', tableOf([[{ text: 'Entry' }]]), (p) => p.startCell(2, 0, 0)],
      ['text box', { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 } as unknown as DocObject, (p) => p.startBox(2)],
      ['note', { kind: 'note', runs: [{ text: 'Note' }] } as unknown as DocObject, (p) => p.startBox(2)],
      ['table in a cell', tableOf([[objectRun(3, {})]]), (p) => p.startCell(3, 0, 0)],
    ];
    for (const [what, o, start] of holders) {
      const { dm, f } = await docMode({ runs: [{ text: 'Alpha\n' }, objectRun(2, {}), { text: '\nbeta' }], paras: [{}, {}, {}], objects: { 2: o, 3: tableOf([[{ text: 'Inner' }]]) } as never });
      f.ed.select(0, 5);
      start(priv(dm));
      expect(f.box, what).toBeTruthy();
      equation = { tex: 'E = mc^2', display: false };
      dm.run('insert-equation');
      if (what !== 'note') {
        // (a cell or text box holds one itself)
        await vi.waitFor(() => expect(f.box!.ed.text, what).toContain('\ufffc'));
        expect(f.t.objects[f.box!.ed.t.runs.find((r) => r.obj !== undefined)!.obj!].kind, what).toBe('math');
        expect(f.ed.text, what).toBe('Alpha\n\ufffc\nbeta');
        continue;
      }
      await vi.waitFor(() => expect(f.ed.text, what).toBe('Alpha\n\ufffc\ufffc\nbeta'));
      expect(f.t.objects[f.t.runs.filter((r) => r.obj !== undefined)[1].obj!].kind, what).toBe('math');
    }
  });
  it('Sort sorts the table\'s rows', async () => {
    const { dm, f } = await open();
    dm.run('para-sort');
    await vi.waitFor(() => expect(cellText(f, 2, 0, 0)).toBe('Acetone'));
    expect(asked).toEqual(['Sort Table']);
    expect(cellText(f, 2, 0, 1)).toBe('3');
    expect(f.ed.text.startsWith('Alpha\nbeta')).toBe(true);
    dm.run('undo');
    expect(cellText(f, 2, 0, 0)).toBe('Toluene');
  });
});

describe('Select Text with Similar Formatting with Track Changes on', () => {
  it('marks each place\'s new formatting as a change, to accept or reject', async () => {
    setReviewAuthor('Researcher');
    const { dm, f } = await docMode({ runs: [{ text: 'one ' }, { text: 'two', italic: true }, { text: ' three ' }, { text: 'four', italic: true }], paras: [{}], track: true });
    f.ed.track ??= () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    f.ed.setCaret(5);
    dm.run('select-similar');
    dm.run('doc-bold');
    const bold = f.t.runs.filter((r) => r.bold);
    expect(bold.map((r) => r.text)).toEqual(['two', 'four']);
    expect(bold.every((r) => !!r.fmt)).toBe(true);
    expect(f.t.runs.filter((r) => !r.bold).some((r) => r.fmt)).toBe(false);
    dm.run('undo');
    expect(f.t.runs.some((r) => r.bold || r.fmt)).toBe(false);
  });
});

/** A clipboard event that keeps what is put on it. */
const clipEvent = (data: Record<string, string> = {}) => ({ preventDefault() {}, stopPropagation() {}, clipboardData: { setData: (k: string, v: string) => { data[k] = v; }, getData: (k: string) => data[k] ?? '', files: [], types: Object.keys(data) } }) as unknown as ClipboardEvent;

describe('Paste from the ribbon or the right-click menu', () => {
  for (const [what, o] of [['a shape', shape], ['an equation', { kind: 'math', tex: 'E = mc^2' }]] as [string, DocObject][]) {
    it(`gives back ${what} that was cut`, async () => {
      const data: Record<string, string> = {};
      const { dm, f } = await docMode({ runs: [{ text: 'Alpha ' }, objectRun(1, {}), { text: ' beta' }], paras: [{}], objects: { 1: o } as never }, { readPaste: async () => ({ text: data['text/plain'], html: data['text/html'] }) });
      const p = priv(dm);
      f.ed.select(6, 7);
      p.copy(clipEvent(data), true);
      expect(data['text/plain'].trim()).toBe('');
      expect(f.t.runs.some((r) => r.obj !== undefined)).toBe(false);
      f.ed.setCaret(0);
      await dm.paste(null);
      const id = f.t.runs.find((r) => r.obj !== undefined)?.obj;
      expect(id).toBeDefined();
      expect(f.t.objects[id!].kind).toBe(o.kind);
    });
  }
  it.each(['cell', 'text box'])('leaves the text selected in a %s when what was cut is a shape, and says so', async (where) => {
    const data: Record<string, string> = {}, said: string[] = [];
    const holder = where === 'cell' ? tableOf([[{ text: 'Keep me' }]]) : { kind: 'textbox', runs: [{ text: 'Keep me' }], w: 100 } as unknown as DocObject;
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), objectRun(2, {})], paras: [{}], objects: { 1: shape, 2: holder } as never }, { readPaste: async () => ({ text: data['text/plain'], html: data['text/html'] }), flash: (m: string) => { said.push(m); } });
    const p = priv(dm);
    f.ed.select(0, 1);
    p.copy(clipEvent(data), true);
    // (the ribbon's Paste, then Ctrl+V)
    for (const e of [null, clipEvent(data)]) {
      if (where === 'cell') p.startCell(2, 0, 0); else p.startBox(2);
      f.textEd.select(0, 4);
      await dm.paste(e);
      expect(f.textEd.text).toBe('Keep me');
      expect(said.pop()).toMatch(/^Left out of the paste into a (table cell|text box): /);
    }
  });
  it('says so when there is nothing to paste, and does not take an older copy for it', async () => {
    const said: string[] = [];
    let got: object = { html: '<div></div>' };
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha ' }, objectRun(1, {})], paras: [{}], objects: { 1: shape } as never }, { readPaste: async () => got, flash: (m: string) => { said.push(m); } });
    f.ed.select(6, 7);
    priv(dm).copy(clipEvent(), false);
    f.ed.setCaret(0);
    const was = f.t;
    await dm.paste(null);
    got = {};
    await dm.paste(null);
    expect(f.t).toBe(was);
    expect(said).toEqual(['There is nothing to paste here.', 'There is nothing to paste here.']);
  });
  it('the browser\'s clipboard gives its HTML when it has no text', async () => {
    const html = '<div data-chemweave-copy="abc"></div>';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => '', read: async () => [{ types: ['text/html'], getType: async () => ({ text: async () => html }) }] } });
    expect(await readWebClipboard(true)).toEqual({ kind: 'nothing', html });
  });
});

describe('a picture copied from a web page', () => {
  const html = '<html><body><!--StartFragment--><img src="https://example.com/flask.png" alt="A flask"><!--EndFragment--></body></html>';
  it('goes into the document, though HTML came with it', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha' }], paras: [{}] }, { readPaste: async () => ({ picture: { bytes: pngBytes, mime: 'image/png' } }) });
    f.ed.setCaret(5);
    await dm.paste(clipEvent({ 'text/html': html }));
    expect(Object.values(f.t.objects).map((o) => o.kind)).toEqual(['picture']);
  });
  it('is not taken in place of formatted text', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha' }], paras: [{}] }, { readPaste: async () => ({ picture: { bytes: pngBytes, mime: 'image/png' } }) });
    f.ed.setCaret(5);
    await dm.paste(clipEvent({ 'text/html': '<p> beta<img src="x.png"></p>' }));
    expect(f.ed.text).toContain('beta');
    expect(Object.keys(f.t.objects)).toHaveLength(0);
  });
  it('is read by the Windows app beside its HTML', async () => {
    // (main.ts starts the app when imported, so its function is run from its source with the clipboard stubbed)
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const head = 'async function readDocPaste(';
    const src = ts.transpileModule(main.slice(main.indexOf(head), main.indexOf('\n}\n', main.indexOf(head)) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const deps = {
      refusedCopyDrawing: () => null, nativeClipboard: true, nativeClipboardDrawing: async () => null, nativeText: async () => '', looksLikeCdxml: () => false,
      nativeFirst: async () => ['HTML Format', new Uint8Array()], fromCfHtml: () => html,
      readNativeClipboard: async () => ({ kind: 'picture', mime: 'image/png', bytes: pngBytes }),
    };
    const read = new Function(...Object.keys(deps), `${src}; return readDocPaste;`)(...Object.values(deps)) as (e: null) => Promise<unknown>;
    expect(await read(null)).toEqual({ html, picture: { mime: 'image/png', bytes: pngBytes } });
  });
});

describe('a display equation in a section\'s first paragraph', () => {
  const page = { kind: 'nextPage' as const };
  it('starts no other section, and leaves bookmarks, index entries and list numbers where they were', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'First\nSecond' }], paras: [{}, {}] });
    const s = sectionsOf(f.t)[0];
    f.ed.setParas(1, 1, { section: { ...page, page: s.page }, marks: ['place'], xe: [{ text: 'acid' }], ta: [{ text: 'Case' }], restart: true, spaceAfter: 7 } as never);
    f.ed.setCaret(f.ed.text.length);
    expect(sectionsOf(f.t)).toHaveLength(2);
    equation = { tex: 'E = mc^2', display: true };
    await priv(dm).insertEquation();
    expect(f.ed.text.split('\n')).toHaveLength(4);
    expect(sectionsOf(f.t)).toHaveLength(2);
    const after = f.t.paras[3] as any;
    for (const k of ['section', 'marks', 'xe', 'ta', 'restart']) expect(after[k]).toBeUndefined();
    // (how it looks is carried on)
    expect(after.spaceAfter).toBe(7);
    expect(f.t.paras[1].marks).toEqual(['place']);
    dm.run('undo');
    expect(f.ed.text).toBe('First\nSecond');
  });
});

describe('Different first page in a section linked to the one before', () => {
  const open = async () => {
    const got = await docMode({ runs: [{ text: 'First\nSecond' }], paras: [{}, {}] });
    const { f } = got;
    f.ed.setParas(1, 1, { section: { kind: 'nextPage', page: sectionsOf(f.t)[0].page } } as never);
    f.ed.setCaret(f.ed.text.length);
    expect(sectionsOf(f.t)[1].linked).toBe(true);
    return got;
  };
  it('from the Header settings: stays linked', async () => {
    const { dm, f } = await open();
    const box = priv(dm).panel.fields.get('hf-diffFirst') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(sectionsOf(f.t)[1]).toMatchObject({ linked: true, titlePg: true });
    expect(sectionsOf(f.t)[1].hf.firstPage).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(sectionsOf(f.t)[1].linked).toBe(true);
    expect(sectionsOf(f.t)[1].hf.firstPage).toBeFalsy();
  });
  it('from the command, with no header open: stays linked', async () => {
    const { dm, f } = await open();
    dm.run('hf-first');
    expect(sectionsOf(f.t)[1]).toMatchObject({ linked: true, titlePg: true });
    dm.run('undo');
    expect(sectionsOf(f.t)[1].hf.firstPage).toBeFalsy();
  });
});

describe('an equation changed in its window', () => {
  it('changes nothing when another document came to the front meanwhile', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'math', tex: 'x' } } as never });
    const p = priv(dm);
    const was = f.t;
    equation = { tex: 'y' };
    const done = p.editEquation(1);
    dm.show(null);
    await done;
    expect(f.t).toBe(was);
  });
});
