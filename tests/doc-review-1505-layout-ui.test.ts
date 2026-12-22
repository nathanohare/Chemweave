// @vitest-environment jsdom
//
// Draft, Web Layout and Outline on the screen: the printed page numbers brought up to date once
// typing stops, and dragging a figure placed on the page.
import { afterEach, beforeAll, describe, it, expect, vi } from 'vitest';
import { docMode, press, type } from './doc-mode-harness';
import { objectRun, type DocObject, type DocText, type Float } from '../src/document/document';
import { newOutline, type ScreenView } from '../src/document/doc-views';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { DocFile } from '../src/document/doc-file';

const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

beforeAll(() => {
  const el = Element.prototype as unknown as Record<string, unknown>;
  el.setPointerCapture ??= () => undefined;
  el.releasePointerCapture ??= () => undefined;
});
afterEach(() => { vi.useRealTimers(); });

describe('page numbers in Draft while typing', () => {
  /** A page number field, a paragraph, and the field's text as shown. */
  async function draft() {
    vi.useFakeTimers();
    const { dm, f, ta } = await docMode({ runs: [{ text: 'on ' }, objectRun(1, {}), { text: '\nend' }], paras: [{ pageBreak: false }, { pageBreak: true }], objects: { 1: { kind: 'field', code: 'numpages' } } as never });
    f.view = { kind: 'draft' };
    f.ed.setCaret(f.ed.text.length);
    const shown = () => f.layout().fields.get(1);
    expect(shown()).toBe('2');
    return { dm, f, ta, shown };
  }

  it('are brought up to date a moment after the last key', async () => {
    const { f, ta, shown } = await draft();
    const fresh = vi.spyOn(f, 'freshNumbers');
    press(ta, 'Enter', { ctrlKey: true });
    for (let i = 0; i < 5; i++) { type(ta, 'x'); vi.advanceTimersByTime(400); }
    expect(fresh).not.toHaveBeenCalled();
    expect(shown()).toBe('2');
    vi.advanceTimersByTime(400);
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(shown()).toBe('3');
    // (and nothing is left to do)
    vi.advanceTimersByTime(5000);
    expect(fresh).toHaveBeenCalledTimes(1);
  }, 60000);

  it('leave no timer behind when the document closes', async () => {
    const { dm, f, ta } = await draft();
    const fresh = vi.spyOn(f, 'freshNumbers');
    vi.advanceTimersByTime(5000);
    type(ta, 'x');
    const timer = () => (dm as never as { numbersTimer: number }).numbersTimer;
    expect(timer()).not.toBe(0);
    dm.show(null);
    expect(timer()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(fresh).not.toHaveBeenCalled();
    expect(f.numbersOld).toBe(true);
    // (shown again: brought up to date then)
    dm.show({ id: 1, mode: 'document', name: 'Test', document: f, sheetState: { zoom: 1, top: 0, left: 0, screen: { kind: 'draft' }, perRow: 1, sideways: false } } as never);
    vi.advanceTimersByTime(1000);
    expect(f.numbersOld).toBe(false);
    dm.show(null);
  }, 60000);
});

const VIEWS: [string, ScreenView][] = [
  ['Draft', { kind: 'draft' }], ['Web Layout', { kind: 'web', width: 500 }], ['Outline', { kind: 'outline', width: 500, outline: newOutline() }],
];

describe('a figure placed on the page, in the views without pages', () => {
  const text = 'Some text before the object. ';
  async function shown(floats: Float[], view: ScreenView, make = (float: Float): DocObject => ({ kind: 'picture', src: PIC, w: 120, h: 80, float }) as DocObject) {
    const flash = vi.fn();
    const objects = Object.fromEntries(floats.map((fl, i) => [i + 1, make(fl)]));
    const { dm, f } = await docMode({ runs: [{ text }, ...floats.map((_f, i) => objectRun(i + 1, {})), { text: ' And after it.' }], paras: [{}], objects } as Partial<DocText>, { flash });
    const v = (dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void } }).view;
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    f.view = view;
    v.setZoom(1);
    f.ed.select(text.length, text.length + 1);
    const float = (id = 1) => (f.t.objects[id] as { float: Float }).float;
    return { dm, f, flash, float };
  }
  function drag(dm: DocumentMode, f: DocFile, fx: number, fy: number, dx: number, dy: number): void {
    const o = f.layout().objects.find((x) => x.id === 1)!;
    const v = (dm as never as { view: { scroller: HTMLElement; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    const at = v.toScreen(o.x + o.w * fx, o.y + o.h * fy);
    const ev = (kind: string, x: number, y: number) => {
      const e = new MouseEvent(kind, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
      Object.defineProperty(e, 'pointerId', { value: 1 });
      v.scroller.dispatchEvent(e);
    };
    ev('pointerdown', at.x, at.y);
    for (let k = 1; k <= 5; k++) ev('pointermove', at.x + (dx * k) / 5, at.y + (dy * k) / 5);
    ev('pointerup', at.x + dx, at.y + dy);
  }

  it.each(VIEWS)('is moved sideways only by a drag in %s', async (_name, view) => {
    const { dm, f, flash, float } = await shown([{ wrap: 'square', x: 50, y: 20, yFrom: 'margin' }], view);
    const before = f.t;
    drag(dm, f, 0.5, 0.5, 0, 60);
    expect(f.t).toBe(before);
    expect(flash).toHaveBeenCalledTimes(1);
    drag(dm, f, 0.5, 0.5, 40, 30);
    expect(flash).toHaveBeenCalledTimes(1);
    expect(float().x).toBeCloseTo(90, 1);
    expect(float()).toMatchObject({ y: 20, yFrom: 'margin' });
    dm.run('undo');
    expect(float()).toEqual({ wrap: 'square', x: 50, y: 20, yFrom: 'margin' });
  }, 60000);

  it('is still moved both ways in Print Layout, and one placed from its paragraph in every view', async () => {
    const a = await shown([{ wrap: 'square', x: 50, y: 20, yFrom: 'margin' }], { kind: 'print' });
    drag(a.dm, a.f, 0.5, 0.5, 40, 30);
    expect(a.float().y).toBeCloseTo(50, 1);
    const b = await shown([{ wrap: 'square', x: 50, y: 20 }], { kind: 'draft' });
    drag(b.dm, b.f, 0.5, 0.5, 40, 30);
    expect(b.float().y).toBeCloseTo(50, 1);
    expect(b.flash).not.toHaveBeenCalled();
  }, 60000);

  it('keeps its group together', async () => {
    const { dm, f, float } = await shown([{ wrap: 'square', x: 50, y: 20, group: 1 }, { wrap: 'square', x: 200, y: 30, yFrom: 'page', group: 1 }], { kind: 'draft' });
    drag(dm, f, 0.5, 0.5, 40, 30);
    expect([float(1).x, float(1).y, float(2).x, float(2).y].map(Math.round)).toEqual([90, 20, 240, 30]);
  }, 60000);

  it('keeps its printed top when sized from a top corner', async () => {
    const contents = { atoms: [{ id: 1, x: 0, y: 0, element: 'C' }, { id: 2, x: 20, y: 0, element: 'C' }], bonds: [{ id: 3, a1: 1, a2: 2, order: 1 }], captions: [], arrows: [], shapes: [] };
    const { dm, f, float } = await shown([{ wrap: 'square', x: 60, y: 30, yFrom: 'margin' }], { kind: 'draft' }, (float) => ({ kind: 'drawing', contents, float }) as never);
    const w = f.layout().objects[0].w;
    drag(dm, f, 0, 0, -30, -20);
    expect(f.layout().objects[0].w).toBeGreaterThan(w + 10);
    expect(float().x).toBeLessThan(60);
    expect(float().y).toBe(30);
  }, 60000);

  it('takes a place typed in the panel, and measured from somewhere else stays where it prints', async () => {
    const { f, float, dm } = await shown([{ wrap: 'square', x: 50, y: 20, yFrom: 'margin' }], { kind: 'web', width: 500 });
    dm.run('doc-panel');
    const set = (key: string, value: string) => {
      const el = (dm as never as { panel: { fields: Map<string, HTMLInputElement> } }).panel.fields.get(key)!;
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('fig-y', '1');
    expect(float()).toMatchObject({ y: 72, yFrom: 'margin' });
    const at = () => { const o = f.printLayout().objects.find((x) => x.id === 1)!; return [o.x, o.y].map((n) => Math.round(n * 10) / 10); };
    const was = at();
    for (const [key, from] of [['fig-yfrom', 'para'], ['fig-yfrom', 'page'], ['fig-xfrom', 'page'], ['fig-yfrom', 'margin'], ['fig-xfrom', 'margin']]) {
      set(key, from);
      expect([key, from, ...at()]).toEqual([key, from, ...was]);
    }
    expect(float().y).toBeCloseTo(72, 1);
  }, 60000);
});
