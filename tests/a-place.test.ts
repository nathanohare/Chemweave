// @vitest-environment jsdom
//
// Document mode: placing figures on the page (Layout > Position, dragging to another page,
// drawing one beside a paragraph carried over from the page before, Wrap Text, the Selection
// Pane, and the panel's Across). Documents are built here; a place kept in Word is checked by
// saving a .docx and reading it back.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocText, type Float } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (float?: Partial<Float>, more: object = {}) => ({ kind: 'picture', src: PNG, w: 100, h: 80, px: { w: 100, h: 80 }, ...(float ? { float: { wrap: 'square', x: 0, y: 0, ...float } } : {}), ...more });
const box = (float: Partial<Float> = {}) => ({ kind: 'textbox', runs: [{ text: 'Box' }], w: 100, float: { wrap: 'square', x: 0, y: 0, ...float } });
/** Text of about `lines` lines in one paragraph. */
const long = (lines: number) => 'heat the flask gently '.repeat(lines * 4).trim();
const paras = (n: number) => Array.from({ length: n }, () => ({}));
const start = (runs: unknown[], objects: Record<number, unknown>, n: number, calls: Record<string, unknown> = {}) => docMode({ runs, objects, paras: paras(n) } as Partial<DocText>, calls);

type Inner = {
  view: { scroller: HTMLElement; toDoc(x: number, y: number): { x: number; y: number } };
  run(cmd: string): boolean;
  insertFigure(r: object): void;
  placeShape(geo: string, r: object): void;
  editFigure(id: number): void;
  setWrap(id: number, w: string): void;
  arranging: { positionMenu(x: number, y: number): void; groupMenu(x: number, y: number): void; selectionPane(): void };
};
const inner = (dm: unknown) => dm as Inner;
const pick = (f: DocFile, id: number) => { let at = 0; for (const r of f.t.runs) { if (r.obj === id) break; at += r.text.length; } f.ed.select(at, at + 1); };
const items = () => [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')];
const choose = (label: string) => items().find((b) => b.textContent === label)!.click();
const position = (dm: unknown, label: string) => { inner(dm).arranging.positionMenu(0, 0); choose(label); };
const at = (f: DocFile, id: number) => f.layout().objects.find((o) => o.id === id)!;
const fl = (f: DocFile, id: number) => (f.t.objects[id] as { float?: Float }).float;
/** Drag with the mouse, points given in the document's coordinates. */
function drag(dm: unknown, from: { x: number; y: number }, to: { x: number; y: number }): void {
  const v = inner(dm).view;
  v.toDoc = (x, y) => ({ x, y });
  v.scroller.setPointerCapture = () => {};
  for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(v.scroller, k, { value: 5000, configurable: true });
  const send = (kind: string, p: { x: number; y: number }) => v.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
  send('pointerdown', from);
  send('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  send('pointermove', to);
  send('pointerup', to);
}
/** Saved as .docx and read back. */
async function saved(t: DocText): Promise<{ doc: DocText; layout: DocFile }> {
  const { readDocx, writeDocx } = await import('../src/io/docx');
  const { DocFile } = await import('../src/document/doc-file');
  const png = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0));
  const doc = (await readDocx(await writeDocx(t, { async picture() { return { png, w: 100, h: 80 }; }, async svgToPng() { return png; } }))).doc;
  return { doc, layout: new DocFile(doc) };
}
const row = (name: string) => [...document.querySelectorAll<HTMLElement>('.sel-row .sel-name')].find((e) => e.textContent === name)!;
const tool = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.sel-tools button')].find((b) => b.textContent === label)!;
const close = () => document.querySelector<HTMLButtonElement>('.doc-sel-pane .fb-close')?.click();
afterEach(() => { document.querySelectorAll('.float-box').forEach((e) => e.remove()); });

describe('Position ▸ a picture in a table cell', () => {
  it('stays in its line, with a message', async () => {
    const flash = vi.fn();
    const table = { cols: [200], rows: [[{ runs: [objectRun(5, {})], paras: [{}] }]] };
    const { dm, f } = await start([objectRun(9, {}), { text: '\nAfter' }], { 5: pic(), 9: { kind: 'table', table } }, 2, { flash });
    (dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(9, 0, 0);
    f.textEd.select(0, 1);
    expect(dm.pickedObject()).toBe(5);
    position(dm, 'Top Left, Square Wrapping');
    expect(fl(f, 5)).toBeUndefined();
    expect(flash).toHaveBeenCalledWith('A structure or picture in a table cell stays in its line.', undefined);
  }, 60000);
});

describe('Drawing beside a paragraph carried over from the page before', () => {
  const rect = (f: DocFile) => { const p = f.layout().pages[1]; const y1 = p.top + 150; return { x1: 150, y1, x2: 300, y2: y1 + 100 }; };
  it('Insert > Figure puts the figure where it was drawn', async () => {
    const { dm, f } = await start([{ text: `${long(75)}\nNext\nLast` }], {}, 3);
    inner(dm).editFigure = () => {};
    expect(f.layout().paraTops[0].page).toBe(0);
    expect(f.layout().paraTops[1].page).toBe(1);
    const r = rect(f), before = f.t;
    inner(dm).insertFigure(r);
    const id = Number(Object.keys(f.t.objects)[0]);
    expect(at(f, id).page).toBe(1);
    expect(at(f, id).y).toBeCloseTo(r.y1, 0);
    expect(at(f, id).x).toBeCloseTo(r.x1, 0);
    // the same place in the saved Word file (its y is measured up from the paragraph)
    const back = await saved(f.t);
    expect(back.layout.layout().objects[0].page).toBe(1);
    expect(fl({ t: back.doc } as DocFile, Number(Object.keys(back.doc.objects)[0]))?.y).toBeCloseTo(fl(f, id)!.y, 0);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);
  it('Insert > Shapes puts the shape where it was drawn', async () => {
    const { dm, f } = await start([{ text: `${long(75)}\nNext\nLast` }], {}, 3);
    const r = rect(f);
    inner(dm).placeShape('rect', r);
    const id = Number(Object.keys(f.t.objects)[0]);
    expect(at(f, id).page).toBe(1);
    expect(Math.abs(at(f, id).y - r.y1)).toBeLessThan(2);
  }, 60000);
  it('Wrap Text keeps a picture there on its page', async () => {
    const text = long(75);
    const { dm, f } = await start([{ text }, objectRun(5, {}), { text: ' end\nNext\nLast' }], { 5: pic() }, 3);
    const was = at(f, 5), before = f.t;
    expect(was.page).toBe(1);
    pick(f, 5);
    inner(dm).setWrap(5, 'front');
    expect(at(f, 5).page).toBe(1);
    expect(at(f, 5).y).toBeCloseTo(was.y, 0);
    expect(at(f, 5).x).toBeCloseTo(was.x, 0);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);
});

describe('Dragging a floating figure to another page', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join('\n');
  for (const [name, float] of [['from its paragraph', {}], ['from the margin', { xFrom: 'margin', yFrom: 'margin' }], ['from the page', { xFrom: 'page', yFrom: 'page', x: 100, y: 100 }], ['centered', { align: 'center' }]] as [string, Partial<Float>][]) {
    it(`placed ${name}: stays where it is dropped, in one step of Undo`, async () => {
      const { dm, f } = await start([objectRun(5, {}), { text: lines(90) }], { 5: pic(float) }, 90);
      const o = at(f, 5), before = f.t;
      const top = f.layout().pages[1].top;
      drag(dm, { x: o.x + 50, y: o.y + 40 }, { x: 350, y: top + 340 });
      expect(at(f, 5).page).toBe(1);
      expect(at(f, 5).y).toBeCloseTo(top + 300, 0);
      expect(at(f, 5).x).toBeCloseTo(300, 0);
      expect(fl(f, 5)?.yFrom ?? 'para').toBe(float.yFrom ?? 'para');
      expect(dm.pickedObject()).toBe(5);
      const back = await saved(f.t);
      const b = back.layout.layout().objects[0];
      expect([b.page, Math.round(b.x), Math.round(b.y)]).toEqual([1, Math.round(at(f, 5).x), Math.round(at(f, 5).y)]);
      f.ed.undo();
      expect(f.t).toBe(before);
    }, 60000);
  }
  it('text above and below: the lines that move up into its old place do not take it back', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: lines(90) }], { 5: pic({ wrap: 'topBottom' }, { h: 300 }) }, 90);
    const o = at(f, 5), top = f.layout().pages[1].top;
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: top + 77 });
    expect(at(f, 5).page).toBe(1);
    expect(at(f, 5).y).toBeCloseTo(top + 72, 0);
  }, 60000);
  it('dropped past the foot of the page: held above its bottom margin, not sent on to the page after', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: lines(140) }], { 5: pic({}) }, 140);
    const o = at(f, 5), pg = f.layout().pages[1];
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: pg.top + pg.h - 10 });
    expect(at(f, 5).page).toBe(1);
    expect(at(f, 5).y + 80).toBeCloseTo(pg.top + pg.h - pg.setup.bottom, 0);
  }, 60000);
  it('takes its group, and goes back up to page 1', async () => {
    const { dm, f } = await start([objectRun(5, {}), objectRun(6, {}), { text: lines(90) }], { 5: pic({ wrap: 'front', group: 1 }), 6: pic({ wrap: 'front', x: 120, y: 30, group: 1 }) }, 90);
    const o = at(f, 5), top = f.layout().pages[1].top;
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: top + 205 });
    const [a, b] = [at(f, 5), at(f, 6)];
    expect([a.page, b.page]).toEqual([1, 1]);
    expect([b.x - a.x, b.y - a.y].map(Math.round)).toEqual([120, 30]);
    drag(dm, { x: a.x + 5, y: a.y + 5 }, { x: a.x + 5, y: 305 });
    expect(at(f, 5).page).toBe(0);
    expect(at(f, 5).y).toBeCloseTo(300, 0);
    expect(Math.round(at(f, 6).y - at(f, 5).y)).toBe(30);
  }, 60000);
  it('says so where no paragraph starts on the page, and keeps it whole on its own', async () => {
    const flash = vi.fn();
    const { dm, f } = await start([objectRun(5, {}), { text: long(150) }], { 5: pic({ wrap: 'front' }) }, 1, { flash });
    const o = at(f, 5), top = f.layout().pages[1].top;
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: top + 205 });
    expect(at(f, 5).page).toBe(0);
    expect(flash).toHaveBeenCalledWith(expect.stringMatching(/^No paragraph that starts on page 2 can hold the figure/), 6000);
  }, 60000);
});

describe('Selection Pane', () => {
  const three = () => start([objectRun(5, {}), objectRun(6, {}), objectRun(7, {}), { text: 'Text' }], { 5: pic({ name: 'A' }), 6: pic({ name: 'B', hidden: true }), 7: pic({ name: 'C' }) }, 1);
  const order = () => [...document.querySelectorAll('.sel-name')].map((e) => e.textContent);
  it('▲ moves the hidden figure whose row was clicked, not the one picked on the page', async () => {
    const { dm, f } = await three();
    inner(dm).arranging.selectionPane();
    pick(f, 5);
    expect(order()).toEqual(['C', 'B', 'A']);
    row('B').click();
    tool('▲').click();
    expect(order()).toEqual(['B', 'C', 'A']);
    tool('▼').click();
    expect(order()).toEqual(['C', 'B', 'A']);
  }, 60000);
  it('▲ moves a figure picked on the page after a row was clicked', async () => {
    const { dm, f } = await three();
    inner(dm).arranging.selectionPane();
    row('C').click();
    pick(f, 5);
    (dm as never as { changed(k: string): void }).changed('selection');
    tool('▲').click();
    expect(order()).toEqual(['C', 'A', 'B']);
  }, 60000);
  const ctrl = (name: string) => row(name).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
  it('closing it forgets the figures chosen in it, for Group', async () => {
    const { dm, f } = await three();
    inner(dm).arranging.selectionPane();
    ctrl('A'); ctrl('C');
    close();
    inner(dm).arranging.groupMenu(0, 0);
    choose('Group');
    expect(fl(f, 5)?.group).toBeUndefined();
    expect(document.querySelectorAll('.sel-row[aria-selected="true"]')).toHaveLength(0);
  }, 60000);
  it('another document forgets them too', async () => {
    const { dm } = await three();
    inner(dm).arranging.selectionPane();
    ctrl('A'); ctrl('C');
    const { DocFile } = await import('../src/document/doc-file');
    const { newDocument } = await import('../src/document/document');
    const other = new DocFile({ ...newDocument(), runs: [objectRun(5, {}), objectRun(7, {})], paras: [{}], objects: { 5: pic({}), 7: pic({}) } } as never as DocText);
    dm.show({ id: 2, mode: 'document', name: 'Other', document: other, sheetState: null } as never);
    inner(dm).arranging.groupMenu(0, 0);
    expect(items().find((b) => b.textContent === 'Group')!.disabled).toBe(true);
    choose('Group');
    expect(fl(other, 5)?.group).toBeUndefined();
  }, 60000);
});

describe('Position ▸ a group', () => {
  const two = () => start([objectRun(5, {}), objectRun(6, {}), { text: 'Text' }], { 5: pic({ group: 1 }), 6: pic({ x: 120, y: 30, group: 1, wrap: 'front' }) }, 1);
  it('goes to the place as one, in one step of Undo', async () => {
    const { dm, f } = await two();
    const before = f.t, a0 = at(f, 5), b0 = at(f, 6), pg = f.t.page;
    pick(f, 5);
    position(dm, 'Bottom Right, Square Wrapping');
    const a = at(f, 5), b = at(f, 6);
    expect([b.x - a.x, b.y - a.y].map(Math.round)).toEqual([b0.x - a0.x, b0.y - a0.y].map(Math.round));
    expect(b.x + b.w).toBeCloseTo(pg.w - pg.right, 0);
    expect(b.y + b.h).toBeCloseTo(pg.h - pg.bottom, 0);
    expect(fl(f, 6)?.wrap).toBe('front');
    const back = (await saved(f.t)).layout.layout().objects;
    expect(back.map((o) => [Math.round(o.x), Math.round(o.y)])).toEqual([a, b].map((o) => [Math.round(o.x), Math.round(o.y)]));
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);
  it('In Line with Text puts the whole group in the text, from Position and from Wrap Text', async () => {
    const { dm, f } = await two();
    pick(f, 5);
    position(dm, 'In Line with Text');
    expect([fl(f, 5), fl(f, 6)]).toEqual([undefined, undefined]);
    f.ed.undo();
    expect(fl(f, 6)?.group).toBe(1);
    inner(dm).setWrap(5, 'inline');
    expect([fl(f, 5), fl(f, 6)]).toEqual([undefined, undefined]);
  }, 60000);
});

describe('Position ▸ an embedded object and a text box', () => {
  it('an embedded object stays in line, as Word keeps it', async () => {
    const flash = vi.fn();
    const { dm, f } = await start([objectRun(5, {}), { text: 'Text' }], { 5: pic(undefined, { embed: { name: 'data.bin', data: 'AAAA' } }) }, 1, { flash });
    pick(f, 5);
    position(dm, 'Top Left, Square Wrapping');
    expect(fl(f, 5)).toBeUndefined();
    expect(flash).toHaveBeenCalledWith('Embedded objects stay in line with the text, as Word keeps them.', undefined);
  }, 60000);
  it('a text box is not offered In Line with Text', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: 'Text' }], { 5: box() }, 1);
    pick(f, 5);
    inner(dm).arranging.positionMenu(0, 0);
    expect(items()).toHaveLength(9);
    expect(items()[0].textContent).toBe('Top Left, Square Wrapping');
  }, 60000);
});

describe('Wrap Text ▸ the Selection Pane name', () => {
  it('is kept in line with the text, back on the page and in Word', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: 'Text' }], { 5: pic({ name: 'Setup photo' }) }, 1);
    pick(f, 5);
    inner(dm).setWrap(5, 'inline');
    expect(fl(f, 5)).toBeUndefined();
    inner(dm).setWrap(5, 'square');
    expect(fl(f, 5)?.name).toBe('Setup photo');
    expect((f.t.objects[5] as { wordPr?: object }).wordPr).toBeUndefined();
    const back = (await saved(f.t)).doc;
    expect((Object.values(back.objects)[0] as { float?: Float }).float?.name).toBe('Setup photo');
  }, 60000);
});

describe('The panel\'s Across for a figure centered between the margins', () => {
  const field = (dm: unknown, key: string) => (dm as { panel: { fields: Map<string, HTMLInputElement> } }).panel.fields.get(key)!;
  const centered = async () => {
    const got = await start([objectRun(5, {}), { text: 'Text' }], { 5: pic({ align: 'center', x: 0 }) }, 1);
    pick(got.f, 5);
    (got.dm as never as { panel: { update(): void } }).panel.update();
    return got;
  };
  it('changing … from leaves it where it is', async () => {
    const { dm, f } = await centered();
    const x = at(f, 5).x;
    expect(x).toBeCloseTo((f.t.page.w - 100) / 2, 0);
    const sel = field(dm, 'fig-xfrom');
    sel.value = 'page';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(at(f, 5).x).toBeCloseTo(x, 1);
    expect(fl(f, 5)?.xFrom).toBe('page');
    expect((await saved(f.t)).layout.layout().objects[0].x).toBeCloseTo(x, 0);
  }, 60000);
  it('shows where it is, and typing its old number moves it there', async () => {
    const { dm, f } = await centered();
    const inp = field(dm, 'fig-x');
    expect(parseFloat(inp.value)).toBeCloseTo((at(f, 5).x - f.t.page.left) / 72, 1);
    inp.value = '0';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    expect(at(f, 5).x).toBeCloseTo(f.t.page.left, 1);
  }, 60000);
});
