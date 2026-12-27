// @vitest-environment jsdom
//
// Documents: shading of paragraphs in cells, boxes and notes, lists in pasted tables, long searches,
// citations pasted into boxes, shapes in cells, and the column beside the page. No chemistry values.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode, type as typeText } from './doc-mode-harness';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { recordPages } from '../src/document/doc-paint';
import { findAll } from '../src/document/find';
import { checkDocument } from '../src/accessibility';
import { parseHtmlTable } from '../src/io/table-clip';
import { emptyTable, tableFromCells } from '../src/table';
import { DocComments } from '../src/ui/doc-comments';
import * as rt from '../src/richtext';
import { printPages } from '../src/ui/print';
import type { ParaStyle } from '../src/model';

const doc = (t: object): DocText => ({ ...newDocument(), ...t }) as DocText;
const NAVY = '#123456';
const shaded: ParaStyle = { shade: NAVY };
const white = (text: string) => ({ text, color: '#ffffff' });
/** A document with one table, whose first cell holds `runs` with `paras`. */
const withCell = (runs: object[], paras: ParaStyle[], more: object = {}) => {
  const table = emptyTable(2, 2, 10);
  table.cols = [200, 100];
  table.rows[0][0] = { runs: runs as never, paras };
  return doc({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'table', table }, ...more } });
};

/** The boxes filled with the shading on the first page: [x1, x2, height], as printed. */
const fills = (t: DocText, color = NAVY) => {
  const items = recordPages(t, new DocFile(t).layout(), () => null)[0].items as { kind: string; fill?: string; segs?: { x?: number; y?: number }[] }[];
  return items.filter((it) => it.kind === 'path' && it.fill?.toLowerCase() === color).map((it) => {
    const xs = it.segs!.flatMap((s) => (s.x === undefined ? [] : [s.x])), ys = it.segs!.flatMap((s) => (s.y === undefined ? [] : [s.y]));
    return { x1: Math.min(...xs), x2: Math.max(...xs), h: Math.max(...ys) - Math.min(...ys) };
  });
};

describe('Shading of a paragraph', () => {
  it('shows in a table cell, a text box, a footnote and a header', () => {
    expect(fills(withCell([white('In a cell')], [shaded]))).toHaveLength(1);
    expect(fills(doc({ runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'textbox', runs: [white('Box')], paras: [shaded], w: 150 } } }))).toHaveLength(1);
    expect(fills(doc({ runs: [{ text: 'A' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'note', runs: [white('Note')], paras: [shaded] } } }))).toHaveLength(1);
    const d = newDocument();
    expect(fills(doc({ runs: [{ text: 'A' }], paras: [{}], hf: { ...d.hf, bodies: { header: { runs: [white('Top')], paras: [shaded] } } } }))).toHaveLength(1);
  });
  it('in a cell goes from its indent to the cell\'s edge, as one piece with the next paragraph in its color', () => {
    const plain = fills(withCell([{ text: 'One\nTwo' }], [shaded, shaded]))[0];
    const [one] = fills(withCell([{ text: 'One' }], [shaded]));
    expect(plain.h).toBeGreaterThan(1.9 * one.h);
    const [set] = fills(withCell([{ text: 'One' }], [{ shade: NAVY, indent: 20, indentRight: 30 }]));
    expect(set.x1 - one.x1).toBeCloseTo(20, 3);
    expect(one.x2 - set.x2).toBeCloseTo(30, 3);
    // (a first line set in is shaded from where the others start; right to left, the indents change sides)
    const [first] = fills(withCell([{ text: 'One' }], [{ shade: NAVY, firstLine: 15 }]));
    expect(first.x1).toBeCloseTo(one.x1, 3);
    const [rtl] = fills(withCell([{ text: 'One' }], [{ shade: NAVY, indent: 20, rtl: true }]));
    expect([rtl.x1, rtl.x2 + 20].map((x) => +x.toFixed(2))).toEqual([one.x1, one.x2].map((x) => +x.toFixed(2)));
    // (two colors: two pieces)
    const two = withCell([{ text: 'One\nTwo' }], [shaded, { shade: '#ff0000' }]);
    expect([fills(two).length, fills(two, '#ff0000').length]).toEqual([1, 1]);
  });
  it('counts as what is behind the text when Check Accessibility looks at contrast', () => {
    const issues = (t: DocText) => checkDocument(t).filter((i) => i.rule === 'contrast').length;
    // white on navy reads well, and black on navy doesn't (WCAG 2.2, 1.4.3: at least 4.5 to 1)
    expect(issues(withCell([white('In a cell')], [shaded]))).toBe(0);
    expect(issues(withCell([{ text: 'In a cell' }], [shaded]))).toBe(1);
  });
});

describe('A table pasted from another program', () => {
  it('keeps the numbered and bulleted lists in its cells', () => {
    const rows = parseHtmlTable('<table><tr><td>Steps<ol><li>Weigh</li><li>Stir</li></ol></td><td><ul><li>Gloves</li></ul></td><td>Plain</td></tr></table>')!;
    const t = tableFromCells(rows, (s) => s.length * 5, 10, { head: 0 });
    const cell = t.rows[0][0];
    expect(rt.plainText(cell.runs)).toBe('Steps\nWeigh\nStir');
    expect(cell.paras!.map((p) => p.list)).toEqual([undefined, 'number', 'number']);
    expect(t.rows[0][1].paras!.map((p) => p.list)).toEqual(['bullet']);
    expect(t.rows[0][2].paras).toBeUndefined();
  });
});

describe('Find in a document', () => {
  it('finds a passage too long for one pattern', () => {
    const long = 'The mixture was stirred. '.repeat(1200).trimEnd();
    const text = `Before. ${long} After.`;
    expect(findAll(text, long)).toEqual([[8, 8 + long.length]]);
    expect(findAll(text, long.toUpperCase())).toHaveLength(1);
    expect(findAll(text, long.toUpperCase(), { matchCase: true })).toEqual([]);
    expect(findAll(text, `${long.slice(0, -1)}!`)).toEqual([]);
    // (not over the end of a paragraph, also when that is far into the search)
    const at = long.length - 10;
    expect(findAll(`${long.slice(0, at)}\n${long.slice(at + 1)}`, `${long.slice(0, at)}\n${long.slice(at + 1)}`)).toEqual([]);
  });
});

describe('Text copied from the document', () => {
  const cited = { runs: [{ text: 'Known' }, objectRun(1, {}), { text: ' ' }, objectRun(2, {}), objectRun(3, {})], paras: [{}],
    references: [{ id: 'r1', type: 'article', title: 'A Title', authors: ['Doe, J.'], year: '2020' }],
    objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'textbox', runs: [{ text: 'Box ' }], w: 150 }, 3: { kind: 'note', runs: [{ text: 'Note ' }] } } };
  const pasted = async (id: number) => {
    let clip: { text?: string; html?: string } = {};
    const { f, ta, dm } = await docMode(cited as never, { readPaste: async () => clip, flash: () => {} });
    f.ed.select(0, 6);
    const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    f.editBox(id)!.setCaret(4 + (id === 3 ? 1 : 0));
    await dm.paste(null);
    return { f, runs: (f.t.objects[id] as { runs: { obj?: number }[] }).runs };
  };
  it('keeps its citation when pasted into a text box or a footnote', async () => {
    for (const id of [2, 3]) {
      const { f, runs } = await pasted(id);
      const o = f.t.objects[runs.find((r) => r.obj !== undefined)?.obj ?? -1];
      expect(o).toMatchObject({ kind: 'cite', refs: ['r1'] });
      f.endBox();
      f.ed.undo();
      expect((f.t.objects[id] as { runs: { obj?: number }[] }).runs.some((r) => r.obj !== undefined)).toBe(false);
    }
  }, 60000);
});

describe('Text copied from the document with more than a citation in it', () => {
  it('keeps the citation, takes the note\'s number as text, and leaves the page\'s paragraph settings behind', async () => {
    const said: string[] = [];
    let clip: { text?: string; html?: string } = {};
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Intro\nKnown' }, objectRun(1, {}), { text: ' on page ' }, objectRun(4, {}), { text: ' and' }, objectRun(3, {}), { text: '\nEnd' }, objectRun(2, {})],
      paras: [{}, { style: 'Heading1', pageBreak: true, keepNext: true, shade: NAVY }, {}],
      references: [{ id: 'r1', type: 'article', title: 'A Title', authors: ['Doe, J.'], year: '2020' }],
      objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'textbox', runs: [{ text: 'Box ' }], w: 150 }, 3: { kind: 'note', runs: [{ text: 'Note ' }] }, 4: { kind: 'field', code: 'page' } },
    } as never, { readPaste: async () => clip, flash: (m: string) => said.push(m) });
    const at = rt.plainText(f.t.runs).indexOf('\nEnd');
    f.ed.select(0, at);
    const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    for (const [id, kinds] of [[2, ['cite', 'field']], [3, ['cite']]] as const) {
      f.editBox(id);
      await dm.paste(null);
      const o = f.t.objects[id] as { runs: { obj?: number; text: string }[]; paras?: ParaStyle[] };
      expect(o.runs.flatMap((r) => (r.obj === undefined ? [] : [f.t.objects[r.obj].kind]))).toEqual(kinds);
      expect(o.runs.map((r) => (r.obj === undefined ? r.text : '*')).join('')).toMatch(id === 2 ? /Intro\nKnown\* on page \* and1$/ : /Intro\nKnown\* on page 2 and1$/);
      expect((o.paras ?? []).some((p) => p.style || p.pageBreak || p.keepNext)).toBe(false);
      expect(said.pop()).toContain('notes');
      f.endBox();
    }
  }, 60000);
});

describe('A shape in a table cell', () => {
  it('takes what is typed when it is picked, instead of being replaced', async () => {
    const t = withCell([{ text: 'A ' }, objectRun(2, {})], [{}], { 2: { kind: 'textbox', geo: 'rect', runs: [], w: 60, h: 40 } });
    const { f, ta } = await docMode(t);
    f.editCell(1, 0, 0)!.select(2, 3);
    typeText(ta, 'Hi');
    expect(rt.plainText((f.t.objects[2] as { runs: { text: string }[] }).runs)).toBe('Hi');
    const table = f.t.objects[1] as { table: { rows: { runs: { obj?: number }[] }[][] } };
    expect(table.table.rows[0][0].runs.some((r) => r.obj === 2)).toBe(true);
  }, 60000);
});

describe('The original picture beside a figure', () => {
  it('gets a wider column when the page is zoomed in, and the zoom stays', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const calls: string[] = [];
    const view = { gutter: 0, sideways: false, sizeSpace: () => {}, redraw: () => {}, overflows: () => false, fitWidth: () => calls.push('fit'), fitPages: () => calls.push('fit'),
      pageIndexAt: () => 0, pageShown: () => true, toScreen: (x: number, y: number) => ({ x, y }), pageWidth: () => 612, zoom: 1, file: null };
    const file = { t: doc({ runs: [{ text: 'A' }], paras: [{}] }), layout: () => null, ed: {} };
    const c = new DocComments(host, view as never, { file: () => file } as never);
    let width = 200;
    const el = document.createElement('div');
    c.extras = () => [{ el, y: 0, width }];
    c.update();
    const before = view.gutter;
    width = 900;
    c.place();
    expect(view.gutter).toBeGreaterThanOrEqual(900);
    expect(view.gutter).toBeGreaterThan(before);
    // (and a narrower one again when it is zoomed out)
    width = 200;
    c.place();
    expect(view.gutter).toBe(before);
    expect(calls).toEqual([]);
    host.remove();
  });
});

describe('Page Width beside an original picture', () => {
  it('is the same zoom from any zoom, with the page and the picture filling the window', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'A' }], paras: [{}] });
    const view = (dm as unknown as { view: { zoom: number; gutter: number; scroller: HTMLElement; setZoom(z: number): void; fitWidth(): void; pageWidth(): number } }).view;
    Object.defineProperty(view.scroller, 'clientWidth', { value: 1200, configurable: true });
    expect(f.layout().pages.length).toBe(1);
    const el = document.createElement('div');
    dm.comments.extras = () => [{ el, y: 0, width: 200 * view.zoom + 22, widthAt: (z) => 200 * z + 22 }];
    dm.comments.update();
    const zooms = [1, 5, 0.3].map((z) => { view.setZoom(z); view.fitWidth(); return view.zoom; });
    for (const z of zooms) expect(z).toBeCloseTo(zooms[0], 4);
    const used = view.zoom * view.pageWidth() + view.gutter;
    expect(used).toBeLessThanOrEqual(1200);
    expect(used).toBeGreaterThan(1100);
  }, 60000);
});

describe('Printing twice', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('prints the second pages once when the first are still waiting for a picture', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    window.print = print;
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => { f(); return 1; });
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    printPages({ pages: ['<img src="data:,">'], w: 612, h: 792 });
    const img = document.querySelector<HTMLImageElement>('#print-root img')!;
    printPages({ pages: ['<p>Second</p>'], w: 612, h: 792 });
    img.dispatchEvent(new Event('load'));
    await new Promise((r) => setTimeout(r, 10));
    expect(document.querySelector('#print-root')?.textContent).toBe('Second');
    expect(print).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('#print-root')).toBeNull();
    complete.mockRestore();
  });
});
