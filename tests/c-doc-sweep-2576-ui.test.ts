// @vitest-environment jsdom
//
// Document fixes from one round of findings, run in the document window (each describe block names
// what was wrong). Those that need no window are in c-doc-sweep-2576.test.ts.

import { describe, expect, it, vi } from 'vitest';

const win = vi.hoisted(() => ({ reply: {} as Record<string, string>, choice: 'no', during: () => {}, asked: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (title: string, fields: { name: string; value?: string }[]) => { win.asked.push(title); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply }; },
  askChoice: async (title: string) => { win.asked.push(title); win.during(); return win.choice; },
}));

import { docMode, press } from './doc-mode-harness';
import { cellsWith } from './c-doc-sweep-2576-harness';
import * as rt from '../src/richtext';
import type { TableData } from '../src/model';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { protection } from '../src/document/protect';
import { revText } from '../src/document/revisions';
import { DocSiPanel, DocSiUI } from '../src/ui/doc-si';

const settle = () => new Promise((r) => setTimeout(r, 5));
const link = { path: 'si', title: 'Example SI' };
const siView = (...compounds: [string, string][]) => ({ title: 'Example SI', pages: new Map(), targets: compounds.map(([k, label]) => ({ key: k, kind: 'compound', label, caption: 'Example', mark: k })), data: new Map() }) as never;
const idField = (key: string, text: string) => ({ kind: 'si', key, what: 'id', text }) as never as DocObject;

/** A Linked SI panel on a document, whose SI is `view()`. */
function panelOn(t: Partial<DocText>, view: () => unknown, picture: () => Promise<string | null> = async () => null) {
  const f = new DocFile({ ...newDocument(), siLink: link, ...t } as DocText);
  const si = { view: async () => view(), open: () => [link], openCompound: () => {}, pick: async () => null, renumber: async () => null };
  const host = { file: () => f, ed: () => f.ed, insertObject: () => 1, flash: () => {}, focus: () => {}, si: () => si, picture } as never;
  const sec = document.createElement('section'), body = document.createElement('div');
  const ui = new DocSiUI(host);
  return { f, ui, body, panel: new DocSiPanel(sec, body, ui, host) };
}

describe('the Linked SI panel for a compound deleted from the SI', () => {
  it('lists its number as a problem', async () => {
    const { panel, body } = panelOn({ runs: [{ text: 'Alcohol ' }, objectRun(1), { text: ' and ' }, objectRun(2)], paras: [{}], objects: { 1: idField('c1', '2a'), 2: idField('c9', '3b') } }, () => siView(['c1', '2a']));
    panel.refresh();
    await settle();
    expect(body.textContent).toContain('3b');
    expect(body.textContent).toContain('No longer in the SI');
  });
  it('and so a compound number of the document that is linked to it', async () => {
    const seq = { kind: 'seq', name: 'Compound', si: { '': 'c9' } } as never as DocObject;
    const { panel, body } = panelOn({ runs: [{ text: 'Alcohol ' }, objectRun(1)], paras: [{}], objects: { 1: seq } }, () => siView(['c1', '2a']));
    panel.refresh();
    await settle();
    expect(body.textContent).toContain('No longer in the SI');
  });
});

describe('an SI update finished after the document was unlinked', () => {
  it('leaves the document as it is', async () => {
    for (const unlink of [false, true]) {
      let open: (v: unknown) => void = () => {};
      const { f, ui } = panelOn({ runs: [{ text: 'Alcohol ' }, objectRun(1)], paras: [{}], objects: { 1: { ...idField('c1', '2a'), what: 'caption' } as never } }, () => new Promise((r) => { open = r; }));
      const { siLink: _gone, ...rest } = f.t;
      const update = ui.update();
      await settle();
      if (unlink) f.ed.update(rest as DocText, 'Unlink SI');
      open(siView(['c1', '7a']));
      await update;
      expect((f.t.objects[1] as never as { text: string }).text).toBe(unlink ? '2a' : '7a');
    }
  });
});

describe('the Linked SI panel after a structure was corrected', () => {
  type Dm = { siPanel: DocSiPanel; siChanged(path: string | null): void; siSeen: WeakMap<DocFile, number>; siTick: number };
  it('forgets the old pictures when the document is shown again', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}], siLink: link } as never);
    const d = dm as never as Dm;
    const forget = vi.spyOn(d.siPanel, 'forget');
    // (another document is shown while the SI changes)
    dm.show({ id: 2, mode: 'document', name: 'Other', document: new DocFile(newDocument()), sheetState: null } as never);
    d.siChanged(link.path);
    dm.show({ id: 1, mode: 'document', name: 'Test', document: f, sheetState: null } as never);
    expect(forget).toHaveBeenCalled();
  }, 60000);
});

describe('the Linked SI panel when the markup view is changed', () => {
  it('compares again', async () => {
    const { dm } = await docMode({ runs: [{ text: 'Text' }], paras: [{}], siLink: link } as never);
    const refresh = vi.spyOn((dm as never as { siPanel: DocSiPanel }).siPanel, 'refresh');
    dm.run('markup-none');
    expect(refresh).toHaveBeenCalled();
  }, 60000);
});

describe('a ChemDraw object with a rotation, made a drawing to edit it', () => {
  it('stays rotated and flipped', async () => {
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] }, { chemdrawDrawing: () => ({ contents, w: 100 }) });
    // (a CDX file of only its header: this test's app makes the drawing)
    const cdx = Uint8Array.from([...new TextEncoder().encode('VjCD0100'), 4, 3, 2, 1, ...Array(16).fill(0)]);
    const o = { kind: 'picture', w: 100, h: 40, rot: 90, flipH: true, embed: { prog: 'ChemDraw.Document.6.0', data: `data:chemical/x-cdx;base64,${btoa(String.fromCharCode(...cdx))}` } };
    const got = (dm as never as { drawingOfChemdraw(f: DocFile, o: unknown, notes: unknown): unknown }).drawingOfChemdraw(f, o, { join: () => {} });
    expect(got).toMatchObject({ kind: 'drawing', rot: 90, flipH: true });
  }, 60000);
});

describe('form fields in the cells of a table', () => {
  const field = (name: string): DocObject => ({ kind: 'form', type: 'text', name }) as never;
  const form = (edit = true): Partial<DocText> => {
    const o = cellsWith(['Name', ''], ['Date', '']) as never as { kind: 'table'; table: TableData };
    o.table.rows[0][1].runs = [objectRun(2)];
    o.table.rows[1][1].runs = [{ text: 'On ' }, objectRun(3)];
    return { runs: [objectRun(4), { text: '\n' }, objectRun(1), { text: '\n' }, objectRun(5)], paras: [{}, {}, {}], objects: { 1: o as never, 2: field('Name'), 3: field('Date'), 4: field('First'), 5: field('Last') }, ...(edit ? { protect: protection('forms', '') } : {}) };
  };
  const picked = (dm: unknown) => (dm as { indexes: { pickedForm(): number | null } }).indexes.pickedForm();
  it('are gone to with Tab, in the order of the page', async () => {
    const { dm, f, ta } = await docMode(form());
    f.ed.setCaret(0);
    const went: (number | null)[] = [];
    for (let i = 0; i < 5; i++) { press(ta, 'Tab'); went.push(picked(dm)); }
    expect(went).toEqual([4, 2, 3, 5, 4]);
    const back: (number | null)[] = [];
    for (let i = 0; i < 4; i++) { press(ta, 'Tab', { shiftKey: true }); back.push(picked(dm)); }
    expect(back).toEqual([5, 3, 2, 4]);
  }, 60000);
  it('are gone to in that order round a table inside a cell', async () => {
    const outer = cellsWith(['Name', '']) as never as { kind: 'table'; table: TableData }, inner = cellsWith(['']) as never as { kind: 'table'; table: TableData };
    outer.table.rows[0][1].runs = [objectRun(6), { text: '\n' }, objectRun(3)];
    inner.table.rows[0][0].runs = [objectRun(2)];
    const { dm, f, ta } = await docMode({ runs: [objectRun(1)], paras: [{}], objects: { 1: outer as never, 2: field('Inner'), 3: field('After'), 6: inner as never }, protect: protection('forms', '') });
    f.ed.setCaret(0);
    const went: (number | null)[] = [];
    for (let i = 0; i < 3; i++) { press(ta, 'Tab'); went.push(picked(dm)); }
    expect(went).toEqual([2, 3, 2]);
  }, 60000);
  it('are filled in with a click, or Enter on one gone to', async () => {
    const { dm, f, ta } = await docMode(form());
    const v = (dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    v.scroller.setPointerCapture = () => {};
    v.scroller.releasePointerCapture = () => {};
    v.setZoom(1);
    win.reply = { value: 'Researcher' };
    const tb = f.layout().tables.get(1)!, s = v.toScreen(tb.rows[0].x + tb.xs[1] + 8, tb.rows[0].y + tb.hs[0] / 2);
    const click = (x: number, y: number) => v.scroller.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
    // (beside the field in its cell: only the caret)
    const far = v.toScreen(tb.rows[0].x + tb.xs[2] - 4, tb.rows[0].y + tb.hs[0] / 2);
    click(far.x, far.y);
    await settle();
    expect((f.t.objects[2] as never as { value?: string }).value).toBeUndefined();
    click(s.x, s.y);
    await settle();
    expect(f.t.objects[2]).toMatchObject({ value: 'Researcher' });
    expect(picked(dm)).toBe(2);
    press(ta, 'Tab');
    expect(picked(dm)).toBe(3);
    win.reply = { value: '2026-12-28' };
    press(ta, 'Enter');
    await settle();
    expect(f.t.objects[3]).toMatchObject({ value: '2026-12-28' });
    dm.run('undo');
    expect((f.t.objects[3] as never as { value?: string }).value).toBeUndefined();
    expect(f.t.objects[2]).toMatchObject({ value: 'Researcher' });
  }, 60000);
});

describe('Change All with Track Changes and letters put in', () => {
  type Pane = { shiftFor(f: DocFile, edits: { start: number; end: number; text?: string }[]): (at: number) => number };
  it('moves the places after each change by what it adds', async () => {
    const ins = revText({ kind: 'ins', author: 'Researcher', date: '2026-12-16T10:00:00Z' });
    const { dm, f } = await docMode({ runs: [{ text: 'teh ' }, { text: 'teh', rev: ins }, { text: ' teh' }], paras: [{}] });
    const pr = (dm as never as { proofing: Pane }).proofing;
    const edits = [{ start: 8, end: 11, text: 'them' }, { start: 0, end: 3, text: 'them' }, { start: 4, end: 7, text: 'them' }];
    // (tracked off: each word is replaced; on: the old word stays, crossed out, but one put in is replaced)
    expect([0, 3, 4, 7, 11].map(pr.shiftFor(f, edits))).toEqual([0, 4, 5, 9, 14]);
    f.ed.track = () => ({ author: 'Researcher', date: '2026-12-16T10:00:00Z' }) as never;
    expect([0, 3, 4, 7, 11].map(pr.shiftFor(f, edits))).toEqual([0, 7, 8, 12, 20]);
    expect(rt.plainText(f.t.runs)).toBe('teh teh teh');
  }, 60000);
});
