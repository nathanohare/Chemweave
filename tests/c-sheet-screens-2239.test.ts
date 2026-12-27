// @vitest-environment jsdom
//
// The spreadsheet's screens (coordinators #2239): Solver's Max Time from a file, a cell's address typed by hand and gone on
// from by Shift+click, long indented text, number format colors on a dashboard, and temperatures in "Kelvin".
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, type Tile } from '../src/sheet/dashboard';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { modelFromNames, modelNames, defaultModel } from '../src/sheet/solver';
import { readTemperature } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';
import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';
import { ToolWindow } from '../src/ui/tool-window';

const SLOW = 30_000;
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); this.querySelector('button')?.focus(); }; // (a browser focuses its first control)
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

beforeEach(() => {
  stubBrowser();
  // every character is 6 pixels wide
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k === 'measureText') return (text: string) => ({ width: 6 * String(text).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'canvas') return document.createElement('canvas');
      return k in t ? t[k as string] : () => undefined;
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
});
afterEach(() => {
  ToolWindow.open?.close();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open() {
  const r = rig();
  const view = r.priv.view, s = r.wb.sheet, sc: HTMLElement = view.scroller;
  // jsdom doesn't scroll or capture pointers: these remember what is set
  let top = 0, left = 0;
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: (v: number) => { top = v; }, configurable: true });
  Object.defineProperty(sc, 'scrollLeft', { get: () => left, set: (v: number) => { left = v; }, configurable: true });
  sc.setPointerCapture = () => {};
  sc.hasPointerCapture = () => false;
  sc.releasePointerCapture = () => {};
  /** The middle of a cell (or, with r or c below 0, of a column's letter or a row's number). */
  const at = (row: number, c: number) => {
    view.layout();
    return { x: c < 0 ? 5 : view.HW + view.cols.pos(c) - left + view.cols.size(c) / 2, y: row < 0 ? 5 : view.HH + view.rows.pos(row) - top + view.rows.size(row) / 2 };
  };
  const mouse = (type: string, p: { x: number; y: number }, init: MouseEventInit = {}) => {
    // (jsdom has no pointer capture or PointerEvent of its own everywhere: a mouse event with the pointer's parts)
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...init });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    sc.dispatchEvent(e);
  };
  const press = (p: { x: number; y: number }, init: MouseEventInit = {}) => { mouse('pointerdown', p, init); mouse('pointerup', p, init); };
  const key = (k: string, init: KeyboardEventInit = {}, el: HTMLElement = sc) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }); el.dispatchEvent(e); return e; };
  const type = (text: string) => { view.editCell(''); view.input.setRangeText(text, 0, 0, 'end'); view.input.el.dispatchEvent(new Event('input')); };
  return { ...r, view, s, sc, at, mouse, press, key, type };
}

describe('a Max Time of a million seconds or more in a Solver model from a file', () => {
  const solver = (maxTime: number) => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => { wb.sheets[0].setInput(0, 0, '1'); wb.sheets[0].setInput(0, 1, '=10-(A1-3)^2'); });
    wb.names = modelNames({ ...defaultModel(), objective: '=$B$1', vars: '=$A$1', maxTime }, wb.sheets[0]);
    const view = { wb, sheet: wb.sheets[0], sel: { range: { r1: 0, c1: 0, r2: 0, c2: 0 }, active: { r: 0, c: 0 } }, place: () => null, commitEdit: () => true, refresh: () => undefined, render: () => undefined, focus: () => undefined };
    const ui = new SheetAnalysis({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(wb.sheets[0])), editSheet: (s, l, fn) => { wb.edit(l, () => fn(s)); return true; }, flash: () => undefined });
    ui.solverWindow();
    const d = [...document.querySelectorAll('dialog.tool-window')].pop() as HTMLDialogElement;
    const time = [...d.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Max Time'))!.querySelector('input')!;
    return { text: d.textContent!, time, keep: () => { [...d.querySelectorAll('button')].find((b) => b.textContent === 'Close (Keep Model)')!.click(); return modelFromNames(wb.names, wb.sheets[0])!.maxTime; } };
  };
  it('is said, and stays when the model is kept', () => {
    // (2147483647 is what Excel writes for no limit)
    const none = solver(2147483647), long = solver(1000000);
    expect([none.time.value, long.time.value]).toEqual(['30', '30']);
    expect(none.text).toContain('no time limit');
    expect(long.text).toContain('1,000,000 seconds');
    expect(solver(12).text).not.toContain('Solve stops after');
  });
  it('is kept unless another time is typed', () => {
    expect(solver(2147483647).keep()).toBe(2147483647);
    const typed = solver(2147483647);
    typed.time.value = '45';
    expect(typed.keep()).toBe(45);
    // (30 typed over the 30 it shows is another time)
    const same = solver(2147483647);
    same.time.dispatchEvent(new Event('input'));
    expect(same.keep()).toBe(30);
  });
});

describe('Shift+click after a cell typed by hand in a formula', () => {
  it('goes on from that cell to the one clicked', () => {
    for (const [text, want] of [['=SUM(B2', '=SUM(B2:B4'], ['=SUM(b2', '=SUM(B2:B4'], ['=1+B2', '=1+B2:B4'], ['=SUM(B2:B3', '=SUM(B2:B4'], ['=SUM($B$2', '=SUM($B$2:B4'], ['=SUM($B$2:$B$3', '=SUM($B$2:B4'], ["='My Data'!A1+B2", "='My Data'!A1+B2:B4"]]) {
      const o = open();
      o.view.selectCell(0, 0);
      o.type(text);
      o.press(o.at(3, 1), { shiftKey: true });
      expect([!!o.view.editing, o.view.input.value], text).toEqual([true, want]);
      // (and on again to another)
      o.press(o.at(4, 2), { shiftKey: true });
      expect(o.view.input.value, text).toBe(want.replace('B4', 'C5'));
    }
  }, SLOW);
  it('takes in merged cells whole, with $ signs typed too', () => {
    // (B3:D3 merged: from C2 to B5 the range takes in both sides of C)
    for (const [text, want] of [['=SUM(C2', '=SUM(B2:D5'], ['=SUM($C$2', '=SUM($B$2:D5'], ['=SUM(C$2', '=SUM(B$2:D5'], ['=SUM($D$2', '=SUM($D$2:B5'], ['=SUM($B$2', '=SUM($B$2:D5']]) {
      const o = open();
      o.s.merge({ r1: 2, c1: 1, r2: 2, c2: 3 });
      o.view.selectCell(0, 0);
      o.type(text);
      o.press(o.at(4, 1), { shiftKey: true });
      expect([!!o.view.editing, o.view.input.value], text).toEqual([true, want]);
    }
  }, SLOW);
  it('still enters what is no address, or is in quotes, and a click without Shift', () => {
    for (const [text, shiftKey] of [['=5', true], ['="B2', true], ['=SUM(B2)', true], ['=B2', false], ["='My B2", true], ['=Data!B2:B3', true]] as const) {
      const o = open();
      o.view.selectCell(0, 0);
      o.type(text);
      o.press(o.at(3, 1), { shiftKey });
      expect(o.view.editing, text).toBeNull();
    }
  }, SLOW);
});

describe('the cells under a stroke of the Highlighter', () => {
  it('take in how far an indented or a raised text runs on', () => {
    const o = open(), W = DEFAULT_COL_W, y = 1.5 * DEFAULT_ROW_H;
    // (six points a character: 10 end just before the first column does, an indent of three takes them past it)
    const chars = Math.floor((W - 8) / 6);
    o.s.setInput(1, 0, 'x'.repeat(chars));
    const past = [{ x: W + 4, y }, { x: W + 12, y }, { x: W + 20, y }];
    o.view.layout();
    expect(o.view.cellsUnder(past)).toEqual([]);
    o.s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { indent: 3 });
    o.view.layout();
    expect(o.view.cellsUnder(past)).toEqual([{ r1: 1, c1: 0, r2: 1, c2: 0 }]);
    // (printing measures it so too)
    expect(o.view.runningWidth(1, 0)).toBe(6 * chars + 2 * (3 + 27));
  }, SLOW);
});

describe('a dashboard', () => {
  it('shows the color a number format gives, in a table and a headline number', () => {
    const wb = new Workbook(['Data', 'Dash']), s = wb.sheets[0];
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Change'); s.setInput(1, 0, '-5'); s.setInput(2, 0, '5');
      s.patchStyle({ r1: 1, c1: 0, r2: 2, c2: 0 }, { numFmt: '0;[Red]-0' });
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 2, c2: 0 }, []), name: 'T1' }]);
    });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    wb.sheets[1].dashboard = { ...newDashboard(), tiles: [{ id: 1, kind: 'table', x: 0, y: 0, w: 6, h: 6, source: { table: 'T1' } } as Tile, { id: 2, kind: 'kpi', x: 6, y: 0, w: 3, h: 3, formula: '=Data!A2', numFmt: '0;[Red]-0' } as Tile] };
    const view = new DashboardView(document.body, { wb, zoom: 1, structureBox: () => ({ w: 1, h: 1 }), structureBitmap: () => null, setDashboard: () => {}, picked: () => {}, open: () => {}, contextMenu: () => {}, flash: () => {}, key: () => false } as unknown as DashHost);
    view.show(wb.sheets[1]);
    for (let n = 0; frames.length && n < 20; n++) for (const cb of frames.splice(0)) cb(0);
    expect([...view.el.querySelectorAll('td')].map((td) => [td.textContent, td.style.color])).toEqual([['-5', 'rgb(255, 0, 0)'], ['5', '']]);
    expect(view.el.querySelector<HTMLElement>('.dash-kpi')!.style.color).toBe('rgb(255, 0, 0)');
  });
});

describe('a temperature with its unit written out', () => {
  it('is read in Kelvin, Celsius and Fahrenheit', () => {
    // (the kelvin is offset from the degree Celsius by 273.15 and 212 °F is 100 °C: SI Brochure, 9th ed., section 2.3.1, and NIST SP 811, B.8)
    expect(readTemperature(['bp 388 Kelvin'])).toBeCloseTo(114.85, 6);
    expect(readTemperature(['mp 300 kelvin'])).toBeCloseTo(26.85, 6);
    expect(readTemperature(['212 Fahrenheit'])).toBeCloseTo(100, 6);
    expect(readTemperature(['25 Celsius'])).toBe(25);
    expect(readBoilingPoint(['Boiling point: 388 Kelvin'])?.c).toBeCloseTo(114.85, 6);
    // (a Knowledge Base value is kept to a tenth of a degree)
    expect(tempCell('388 °Kelvin')?.value).toBe(114.9);
    expect(tempCell('388 degrees Kelvin')?.value).toBe(114.9);
    expect(readBoilingPoint(['212 Fahrenheit'])?.c).toBeCloseTo(100, 6);
    for (const no of ['5 Kelley', '5 Felvin', '25 Kahrenheit']) expect(readTemperature([no]), no).toBeNull();
  });
});
