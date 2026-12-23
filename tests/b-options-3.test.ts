// @vitest-environment jsdom
//
// Options people can choose: the nudge distances and the zooming mouse wheel in spreadsheets and documents too, the
// samples beside them in Settings, and the stereo labels' look on the command line and the MCP server. Each default is
// what the program did before.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStereoLook, stereoLook } from '../src/chem/stereo-look';
import { run } from '../src/cli/main';
import { answer } from '../src/cli/mcp';
import { DEFAULT_NUDGE, pageNudge, pageWheel, parseNudge, setPageInput, wheelBy, type NudgePrefs, type WheelDoes } from '../src/editor/input-prefs';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';
import { newChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { DocView } from '../src/ui/doc-view';
import { PageInk } from '../src/ui/page-ink';
import { nudgePreview, stereoSwatch } from '../src/ui/settings-previews';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';

const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: () => undefined })
    : () => undefined),
  set: () => true,
});
let nudge: NudgePrefs = { ...DEFAULT_NUDGE }, wheel: WheelDoes = 'scroll';
beforeEach(() => {
  nudge = { ...DEFAULT_NUDGE };
  wheel = 'scroll';
  setPageInput(() => nudge, () => wheel);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; setStereoLook(undefined, undefined, { labels: '', size: '' }); });

const turn = (init: WheelEventInit) => new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
const hold = (on: boolean) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: 'Control', ctrlKey: on }));
type Scroller = HTMLElement & { scrollBy: (x: number, y: number) => void };

describe('settings', () => {
  it('come as before, and are read back only where they mean something', () => {
    expect([DEFAULT_SETTINGS.nudge.pages, DEFAULT_SETTINGS.wheel]).toEqual([false, 'scroll']);
    const read = (o: unknown) => parseSettings(JSON.stringify(o));
    expect(read({ nudge: { small: 2, large: 20, pages: true }, wheel: 'zoom-all' })).toMatchObject({ nudge: { small: 2, large: 20, pages: true }, wheel: 'zoom-all' });
    expect(read({ nudge: { small: 2, large: 20, pages: 'yes' }, wheel: 'spin' })).toMatchObject({ nudge: { pages: false }, wheel: 'scroll' });
    expect(parseNudge({ small: 2, large: 20 }).pages).toBe(false);
  });
});

describe('an arrow key on a sheet or a page', () => {
  it('moves by a pixel, or 10 with Shift, until the distances are for these too', () => {
    nudge = { small: 3, large: 30, pages: false };
    expect([pageNudge(false), pageNudge(true)]).toEqual([1, 10]);
    nudge.pages = true;
    // (72 pt are 96 pixels)
    expect(pageNudge(false)).toBeCloseTo(4, 9);
    expect(pageNudge(true)).toBeCloseTo(40, 9);
  });

  it('moves a chart on a sheet by the distance set', () => {
    const { view, scroller } = sheet((wb) => wb.sheet.charts.push(newChartBox('column').chart));
    Object.assign(view, { chartSel: view.sheet!.charts[0].id });
    const press = (shiftKey = false) => { scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey, bubbles: true, cancelable: true })); return at(); };
    const v = view as unknown as { wb: Workbook; sheetBox(c: unknown): { x: number } };
    const at = () => v.sheetBox(v.wb.sheet.charts[0]).x;
    const from = at();
    expect(press() - from).toBeCloseTo(1, 6);
    nudge = { small: 3, large: 30, pages: true };
    expect(press() - from).toBeCloseTo(5, 6);
    expect(press(true) - from).toBeCloseTo(45, 6);
  });

  it('moves the pen strokes picked on a page by the distance set, in points', () => {
    const el = document.createElement('canvas');
    document.body.append(el);
    const move = vi.fn();
    const host = new Proxy({ el, move, ready: () => true, lines: () => [] } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => 1) });
    const ink = new PageInk(host as never, { changed: () => undefined } as never);
    (ink as unknown as { selected: Set<number> }).selected = new Set([7]);
    Object.assign(ink, { update: () => undefined });
    const press = (shiftKey: boolean) => { (ink as unknown as { key(e: KeyboardEvent): boolean }).key(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey })); return move.mock.lastCall![2] as number; };
    expect([press(false), press(true)]).toEqual([0.75, 7.5]);
    nudge = { small: 3, large: 30, pages: true };
    expect(press(false)).toBeCloseTo(3, 9);
    expect(press(true)).toBeCloseTo(30, 9);
  });
});

describe('the mouse wheel over a sheet or a page', () => {
  const doc = () => {
    const view = new DocView(document.body.appendChild(document.createElement('div')));
    const scroller = (view as unknown as { scroller: Scroller }).scroller, by = vi.fn();
    scroller.scrollBy = by;
    return { view, scroller, by };
  };
  for (const [name, open] of [['sheet', () => sheet()], ['page', doc]] as const) {
    it(`over a ${name}: Ctrl zooms, unless Settings has the wheel zoom everywhere`, () => {
      const { view, scroller, by } = open();
      const zoom = vi.fn();
      Object.assign(view, { setZoom: zoom });
      const send = (init: WheelEventInit) => { zoom.mockClear(); by.mockClear(); const e = turn(init); scroller.dispatchEvent(e); return [zoom.mock.calls.length, by.mock.calls.length, e.defaultPrevented]; };
      for (const does of ['scroll', 'zoom'] as const) {
        wheel = does;
        expect(send({ deltaY: 100 }), does).toEqual([0, 0, false]);
        expect(send({ deltaY: 100, ctrlKey: true }), does).toEqual([1, 0, true]);
      }
      wheel = 'zoom-all';
      expect(send({ deltaY: -100 })).toEqual([1, 0, true]);
      expect(zoom.mock.calls[0][0]).toBeGreaterThan((view as unknown as { zoom: number }).zoom);
      // Shift, and two fingers sideways, still scroll
      expect(send({ deltaY: 100, shiftKey: true })).toEqual([0, 0, false]);
      expect(send({ deltaX: 100, deltaY: 5 })).toEqual([0, 0, false]);
      // a pinch comes as Ctrl with no key held
      expect(send({ deltaY: 10, ctrlKey: true })).toEqual([1, 0, true]);
      hold(true);
      expect(send({ deltaY: 100, ctrlKey: true })).toEqual([0, 1, true]);
      expect(by.mock.lastCall).toEqual([0, 100]);
      hold(false);
    });
  }

  it('adds up on a sheet: many turns too small for a whole percent zoom as far as one large one', () => {
    wheel = 'zoom-all';
    const zoomed = (dy: number, times: number, more: WheelEventInit = {}) => {
      const { view, scroller } = sheet();
      for (let i = 0; i < times; i++) scroller.dispatchEvent(turn({ deltaY: dy, ...more }));
      return (view as unknown as { zoom: number }).zoom;
    };
    for (const sign of [-1, 1]) {
      expect(zoomed(sign * 2, 50)).toBeCloseTo(zoomed(sign * 100, 1), 1);
      expect(zoomed(sign * 2, 50, { ctrlKey: true })).toBeCloseTo(zoomed(sign * 100, 1), 1);
      // (three lines, as some browsers count a notch: 48 pixels)
      expect(zoomed(sign * 3, 1, { deltaMode: 1 })).toBe(zoomed(sign * 48, 1));
    }
    expect(zoomed(-2, 50)).toBeGreaterThan(1.1);
    // from a zoom chosen another way, it goes on from there
    const { view, scroller } = sheet();
    scroller.dispatchEvent(turn({ deltaY: -2 }));
    view.setZoom(2);
    scroller.dispatchEvent(turn({ deltaY: -2 }));
    expect((view as unknown as { zoom: number }).zoom).toBeCloseTo(2.01, 6);
  });

  it('leaves a preview, a grid in a pane and Read Mode as they were', () => {
    wheel = 'zoom-all';
    for (const [name, open] of [['sheet', () => sheet()], ['page', doc], ['reading', doc]] as const) {
      const { view, scroller } = open();
      const zoom = vi.fn(), turned = vi.fn();
      Object.assign(view, { setZoom: zoom }, name === 'reading' ? { turnPages: turned } : { wheelBySettings: false });
      scroller.dispatchEvent(turn({ deltaY: 100 }));
      expect([zoom.mock.calls.length, turned.mock.calls.length], name).toEqual([0, name === 'reading' ? 1 : 0]);
      hold(true);
      scroller.dispatchEvent(turn({ deltaY: 100, ctrlKey: true }));
      hold(false);
      expect(zoom, name).toHaveBeenCalledTimes(1);
    }
  });

  it('scrolls by lines, by windows and across', () => {
    const el = { clientWidth: 300, clientHeight: 200 };
    expect(wheelBy(turn({ deltaY: 3, deltaMode: 1 }), el)).toEqual([0, 48]);
    expect(wheelBy(turn({ deltaY: 1, deltaMode: 2 }), el)).toEqual([0, 200]);
    expect(wheelBy(turn({ deltaY: 40, shiftKey: true }), el)).toEqual([40, 0]);
    expect(pageWheel(turn({ deltaY: 40, metaKey: true }))).toBe('zoom');
  });
});

describe('stereo labels on the command line', () => {
  // (S)-lactic acid, PubChem CID 107689: C[C@@H](C(=O)O)O
  const LACTIC = 'C[C@@H](C(=O)O)O';
  let dir = '';
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cw-stereo-')); vi.spyOn(process.stderr, 'write').mockImplementation(() => true); });
  afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

  it('refuses a look or a size that is none', async () => {
    const names = { labels: 'labels', size: 'size' };
    setStereoLook('plain', '90', names);
    expect({ ...stereoLook }).toEqual({ parens: false, size: 90 });
    setStereoLook(undefined, undefined, names);
    expect({ ...stereoLook }).toEqual({ parens: true, size: 75 });
    for (const [l, z] of [['round', undefined], ['', undefined], [undefined, ''], [undefined, '0x50'], [undefined, 'big'], [undefined, 39], [undefined, 151], [undefined, NaN], [undefined, true], [undefined, [90]]]) expect(() => setStereoLook(l, z, names), String([l, z])).toThrow();
    expect(await run(['draw', LACTIC, '--smiles', '-o', join(dir, 'a.svg'), '--stereo-labels', 'round'])).not.toBe(0);
  });

  it('are drawn so in the file written', async () => {
    const doc = new Doc();
    doc.bulk(() => {
      const c = doc.addAtom(0, 0, 6, { showStereo: true }).id;
      doc.addBond(c, doc.addAtom(-12, 7).id, 1);
      doc.addBond(c, doc.addAtom(12, 7, 17).id, 1);
      doc.addBond(c, doc.addAtom(0, -14, 9).id, 1, 'wedge');
    });
    const from = join(dir, 'c.cdxml'), to = join(dir, 'c.svg');
    writeFileSync(from, writeCdxml(doc));
    const svg = async (...more: string[]) => { expect(await run(['convert', from, '-o', to, '--force', ...more])).toBe(0); return readFileSync(to, 'utf8'); };
    const usual = await svg();
    expect(await svg('--stereo-labels', 'parentheses', '--stereo-size', '75')).toBe(usual);
    const plain = await svg('--stereo-labels', 'plain'), large = await svg('--stereo-size', '150');
    expect(new Set([usual, plain, large]).size).toBe(3);
    // (and the next command is as usual again)
    expect(await svg()).toBe(usual);
  });

  it('are shown by draw once one of the options is given', async () => {
    const to = join(dir, 'd.svg');
    const svg = async (...more: string[]) => { expect(await run(['draw', LACTIC, '--smiles', '-o', to, '--force', ...more])).toBe(0); return readFileSync(to, 'utf8'); };
    const none = await svg(), usual = await svg('--stereo-size', '75'), plain = await svg('--stereo-labels', 'plain');
    expect(new Set([none, usual, plain]).size).toBe(3);
    expect(usual.length).toBeGreaterThan(plain.length);
    expect(plain.length).toBeGreaterThan(none.length);
  });

  it('are the look of one MCP call, not of the next', async () => {
    const call = async (args: Record<string, unknown>) => (await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_structures', arguments: { structures: [LACTIC], kind: 'smiles', output: join(dir, 'b.svg'), overwrite: true, preview: false, ...args } } }, '1')) as { result: { isError?: boolean } };
    expect((await call({ stereo_labels: 'plain', stereo_size: '120' })).result.isError).toBeUndefined();
    expect({ ...stereoLook }).toEqual({ parens: false, size: 120 });
    expect((await call({})).result.isError).toBeUndefined();
    expect({ ...stereoLook }).toEqual({ parens: true, size: 75 });
    expect((await call({ stereo_size: 1000 })).result.isError).toBe(true);
  });
});

describe('the samples in Settings', () => {
  it('leave the settings as they were', () => {
    expect(stereoSwatch({ parens: false, size: 120 }).nodeName).toBe('CANVAS');
    expect({ ...stereoLook }).toEqual({ parens: true, size: 75 });
    expect(nudgePreview(1, 10).nodeName).toBe('CANVAS');
  });
});

function sheet(build: (wb: Workbook) => void = () => undefined): { view: SheetView; scroller: Scroller; by: ReturnType<typeof vi.fn> } {
  const host = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => false) }) as unknown as SheetViewHost;
  const root = document.createElement('div');
  document.body.append(root);
  const view = new SheetView(root, host);
  const wb = new Workbook(['Sheet1']);
  build(wb);
  view.show(wb);
  const scroller = (view as unknown as { scroller: Scroller }).scroller;
  const by = vi.fn();
  scroller.scrollBy = by;
  return { view, scroller, by };
}
