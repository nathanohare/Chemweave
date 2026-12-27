// @vitest-environment jsdom
//
// Document mode: a table carried over to a column with a figure in it, a hidden figure's Wrap Text, Alt Text and
// Picture Format, and a turned figure in line with the text sized by its corner. No chemistry values.
import { describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, newDocument, type DocText, type Float } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { emptyTable } from '../src/table';
import { turnAbout, type Vec } from '../src/geom';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (float?: Partial<Float>, more: object = {}) => ({ kind: 'picture', src: PNG, w: 100, h: 80, px: { w: 100, h: 80 }, ...(float ? { float: { wrap: 'square', x: 0, y: 0, ...float } } : {}), ...more });
const start = (runs: unknown[], objects: Record<number, unknown>, paras: object[], more: Partial<DocText> = {}) => docMode({ runs, objects, paras, ...more } as Partial<DocText>);
const at = (f: DocFile, id: number) => f.layout().objects.find((o) => o.id === id)!;
type Inner = { view: { scroller: HTMLElement; toDoc(x: number, y: number): Vec }; arranging: { selectionPane(): void } };
const inner = (dm: unknown) => dm as Inner;
const wait = () => new Promise((r) => { setTimeout(r, 0); });

function drag(dm: unknown, from: Vec, to: Vec): void {
  const v = inner(dm).view;
  v.toDoc = (x, y) => ({ x, y });
  v.scroller.setPointerCapture = () => {};
  for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(v.scroller, k, { value: 5000, configurable: true });
  const send = (kind: string, p: Vec) => v.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
  send('pointerdown', from);
  send('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  send('pointermove', to);
  send('pointerup', to);
}

describe('A table carried over to a column with a figure in it', () => {
  /** The rows of a table of `n` rows, in two columns, that are over the figure in the second; and how many are in that column. */
  const over = async (fig: object, float: object, n = 60, change: (t: ReturnType<typeof emptyTable>) => void = () => {}) => {
    const table = emptyTable(n, 2, 10);
    change(table);
    const { f } = await start([objectRun(5, {}), { text: 'Start\n' }, objectRun(6, {})], { 5: pic({ xFrom: 'margin', yFrom: 'margin', x: 260, y: 0, ...float }, fig), 6: { kind: 'table', table } }, [{}, {}], { page: { ...newDocument().page, cols: 2 } });
    const o = at(f, 5), lay = f.layout();
    expect(o.page).toBe(0);
    const beside = lay.text.lines.slice(0, lay.pages[0].end).filter((l) => l.block !== undefined && l.x > o.x - 20);
    const top = (l: { y: number; above?: number; ascent: number }) => l.y - (l.above ?? l.ascent);
    return { rows: beside.length, under: beside.filter((l) => top(l) < o.y + o.h - 1 && top(l) + 8 > o.y + 1).length, all: lay.text.lines.filter((l) => l.block !== undefined).length };
  };
  it('goes on under the figure', async () => {
    const r = await over({}, {});
    expect(r.rows).toBeGreaterThan(5);
    expect(r).toMatchObject({ under: 0, all: 60 });
  }, 60000);
  it('goes under one further down the column, and past one with no room under it', async () => {
    const low = await over({}, { y: 200 });
    expect(low.rows).toBeGreaterThan(5);
    expect(low).toMatchObject({ under: 0, all: 60 });
    expect(await over({ h: 640 }, {}, 80)).toMatchObject({ under: 0, all: 80 });
  }, 60000);
  it('takes the rows of a merged cell with it', async () => {
    const r = await over({}, {}, 60, (t) => { for (let k = 0; k + 3 <= 60; k += 3) { t.rows[k][0].rowSpan = 3; } });
    expect(r.rows).toBeGreaterThan(5);
    expect(r).toMatchObject({ under: 0, all: 60 });
  }, 60000);
  it('keeps the rows of a merged cell together in a table that starts at the top of the column', async () => {
    const table = emptyTable(6, 2, 10), page = { ...newDocument().page, cols: 2 };
    table.rows[0][0].rowSpan = 6;
    // (the figure, at the top of the second column, leaves room for a row or two under it)
    const { f } = await start([objectRun(5, {}), { text: 'Start\n' }, objectRun(6, {})], { 5: pic({ xFrom: 'margin', yFrom: 'margin', x: 260, y: 0 }, { h: page.h - page.top - page.bottom - 40 }), 6: { kind: 'table', table } }, [{}, { colBreak: true }], { page });
    const lay = f.layout(), pages = lay.text.lines.flatMap((l, i) => (l.block !== undefined ? [lay.pages.findIndex((p) => i >= p.first && i < p.end)] : []));
    expect(pages).toEqual([1, 1, 1, 1, 1, 1]);
  }, 60000);
});

describe('A hidden figure picked in the Selection Pane', () => {
  it('takes Wrap Text, Alt Text and Picture Format', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), objectRun(6, {}), objectRun(7, {}), { text: 'Text' }], objects: { 5: pic({ name: 'A' }), 6: pic({ name: 'B', hidden: true }), 7: { kind: 'textbox', w: 100, h: 40, runs: [{ text: 'box' }], float: { wrap: 'square', x: 0, y: 200, name: 'C' } } }, paras: [{}] } as never, { flash });
    inner(dm).arranging.selectionPane();
    // (not the text box being typed in when it is chosen)
    (dm as unknown as { startBox(id: number): boolean }).startBox(7);
    [...document.querySelectorAll<HTMLElement>('.sel-row .sel-name')].find((e) => e.textContent === 'B')!.click();
    dm.run('wrap-behind');
    expect((f.t.objects[7] as { float?: Float }).float!.wrap).toBe('square');
    expect((f.t.objects[6] as { float?: Float }).float).toMatchObject({ wrap: 'behind', hidden: true });
    expect((f.t.objects[5] as { float?: Float }).float!.wrap).toBe('square');
    for (const cmd of ['alt-text', 'picture-format']) {
      const before = document.querySelectorAll('dialog').length;
      dm.run(cmd);
      await wait();
      expect(document.querySelectorAll('dialog').length, cmd).toBeGreaterThan(before);
      document.querySelectorAll('dialog').forEach((d) => d.remove());
    }
    expect(flash.mock.calls.flat().join()).not.toContain('first');
    document.querySelectorAll('.float-box').forEach((e) => e.remove());
  }, 60000);
});

describe('A turned figure in line with the text', () => {
  it('has the corner dragged stay under the mouse', async () => {
    for (const align of [undefined, 'center', 'right'] as const) for (const rot of [30, 90, 270]) {
      // (at the right margin a quarter turn left keeps that corner nearly where it is, whatever its size)
      if (align === 'right' && rot === 270) continue;
      const { dm, f } = await start([objectRun(5, {})], { 5: pic(undefined, { rot }) }, [align ? { align } : {}]);
      f.ed.select(0, 1);
      const corner = () => { const o = at(f, 5), m = { x: o.x + o.w / 2, y: o.y + o.h / 2 }; return turnAbout({ x: o.x + o.w, y: o.y + o.h }, m, rot); };
      const from = corner(), o = at(f, 5);
      // (where the corner is at one and a half times its size: its top stays, and its left edge, middle or right edge)
      const k = 1.5, x = align === 'center' ? o.x + o.w / 2 - (k * o.w) / 2 : align === 'right' ? o.x + o.w - k * o.w : o.x;
      const big = { x, y: o.y, w: k * o.w, h: k * o.h };
      const to = turnAbout({ x: big.x + big.w, y: big.y + big.h }, { x: big.x + big.w / 2, y: big.y + big.h / 2 }, rot);
      drag(dm, from, to);
      expect(at(f, 5).w, `${align} ${rot}`).toBeCloseTo(150, 0);
      expect(Math.hypot(corner().x - to.x, corner().y - to.y), `${align} ${rot}`).toBeLessThan(1);
    }
  }, 60000);
});
