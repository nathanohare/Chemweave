// @vitest-environment jsdom
//
// What an outside review of the joined export branch found in the sheet: a turned number that lost its
// sign or a digit at the cell's edge, and numbers on the printed page.
//
// Excel shows a number that doesn't fit its cell as ### ("Correct a ##### error"), never part of it.
// Where the ink of digits is comes from Arial's own metrics (its hhea table: ascent 0.905, descent
// 0.212 of the font size; digits 0.716 tall, standing on the baseline).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { Workbook, type CellStyle } from '../src/sheet/workbook';

vi.setConfig({ testTimeout: 60000 });

const DIGIT = 0.716, MIDDLE = (0.905 - 0.212) / 2;
const ANGLES = [90, -90, 85, 75, 60, 45, 30, 15, 5, 1, -1, -20, -45, -70, 255];
const SIZES = [undefined, 8, 16, 28], WIDTHS = [12, 17, 20, 24, 30, 45, 64, 100], HEIGHTS = [undefined, 15, 20, 28, 40, 70];
const INPUT = '-1234.5';

/** Is the ink of a text `w` wide, its baseline's middle at `x`, `y` and turned `deg` clockwise, inside a cell from 0, 0? (half a pixel of smoothing aside) */
const inkInside = (x: number, y: number, w: number, size: number, deg: number, cell: { w: number; h: number }): boolean => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, 0], [w / 2, 0], [w / 2, -DIGIT * size], [-w / 2, -DIGIT * size]].every(([u, v]) => {
    const px = x + u * c - v * s, py = y + u * s + v * c;
    return px >= -0.5 && px <= cell.w + 0.5 && py >= -0.5 && py <= cell.h + 0.5;
  });
};
const each = (run: (style: CellStyle, w: number, h: number | undefined, what: string) => void, /** One in so many of them (a drawn grid takes its time). */ step = 1) => {
  let i = 0;
  for (const rotate of ANGLES) for (const size of SIZES) for (const w of WIDTHS) for (const h of HEIGHTS) {
    if (i++ % step) continue;
    const align = (['right', 'left', 'center'] as const)[(w + (h ?? 0)) % 3], valign = (['bottom', 'top', 'middle'] as const)[(w + (size ?? 0)) % 3];
    run({ rotate, numFmt: '0.0', align, valign, ...(size ? { size } : {}) }, w, h, JSON.stringify({ rotate, size, w, h, align, valign }));
  }
};

describe('a turned number in the picture of an embedded workbook', () => {
  it('is whole inside its cell, or ###, at every angle, size and width', () => {
    let whole = 0, hashes = 0;
    each((style, w, h, what) => {
      const wb = new Workbook();
      wb.sheet.setInput(0, 0, INPUT);
      wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, style);
      wb.sheet.colWidths.set(0, w);
      if (h) wb.sheet.rowHeights.set(0, h);
      const svg = new TextDecoder().decode(fromDataUrl(cellsPicture(wb)!.src).bytes);
      const high = Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)![1]);
      const texts = [...svg.matchAll(/<text x="([^"]*)" y="([^"]*)"([^>]*)>([^<]*)</g)];
      const text = texts.map((m) => m[4]).join('');
      if (/^#+$/.test(text)) { hashes++; return; }
      expect(text, what).toBe(INPUT);
      whole++;
      for (const [, x, y, rest, t] of texts) {
        const size = Number(/font-size="([^"]*)"/.exec(rest)![1]), len = Number(/textLength="([^"]*)"/.exec(rest)?.[1] ?? 0.5 * size * t.length);
        const turn = /rotate\((\S+) (\S+) (\S+)\)/.exec(rest)?.slice(1).map(Number);
        // (turned about its own middle: where the middle of its baseline goes)
        const a = ((turn?.[0] ?? 0) * Math.PI) / 180, dy = turn ? Number(y) - turn[2] : 0;
        const at = turn ? { x: turn[1] - dy * Math.sin(a), y: turn[2] + dy * Math.cos(a) } : { x: Number(x), y: Number(y) };
        expect(inkInside(at.x, at.y, len, size, turn?.[0] ?? 0, { w, h: high }), what).toBe(true);
      }
    });
    expect(whole).toBeGreaterThan(300);
    expect(hashes).toBeGreaterThan(300);
  });
  it('is whole in a row that fits itself to it, when its column is wide enough', () => {
    for (const rotate of ANGLES) {
      const wb = new Workbook();
      wb.sheet.setInput(0, 0, INPUT);
      wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { rotate, numFmt: '0.0' });
      const svg = new TextDecoder().decode(fromDataUrl(cellsPicture(wb)!.src).bytes);
      expect([...svg.matchAll(/<text [^>]*>([^<]*)</g)].map((m) => m[1]).join(''), String(rotate)).toBe(INPUT);
    }
  });
  it('has no more room in an indented cell than the grid gives it', () => {
    // (64 pixels less twice the 3 at the side and 9 for each of the 2 levels leaves 22: five digits of 7 pixels don't go in)
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, '12345');
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { indent: 2, numFmt: '0' });
    const svg = new TextDecoder().decode(fromDataUrl(cellsPicture(wb)!.src).bytes);
    expect(/<text [^>]*>([^<]*)</.exec(svg)![1]).toMatch(/^#+$/);
  });
});

describe('numbers on the sheet and on its printed page', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  /** What the grid's canvas is asked to draw: each text with its place and turn on the page, and the clip it is drawn in. */
  const recorder = () => {
    type M = [number, number, number, number, number, number];
    const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const texts: { text: string; m: M; x: number; y: number; font: string; base: string; clip: number[] }[] = [];
    let now = { m: [1, 0, 0, 1, 0, 0] as M, clip: [] as number[] }, rect: number[] = [];
    const stack: (typeof now)[] = [], look: Record<string, unknown> = { font: '10px Arial', textBaseline: 'alphabetic' };
    const size = () => Number(/([\d.]+)px/.exec(String(look.font))?.[1] ?? 10);
    const own: Record<string, unknown> = {
      save: () => stack.push({ ...now }), restore: () => { now = stack.pop() ?? now; },
      setTransform: (...m: number[]) => { now.m = m as M; }, scale: (x: number, y: number) => { now.m = mul(now.m, [x, 0, 0, y, 0, 0]); },
      translate: (x: number, y: number) => { now.m = mul(now.m, [1, 0, 0, 1, x, y]); },
      rotate: (a: number) => { now.m = mul(now.m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
      beginPath: () => { rect = []; }, rect: (...r: number[]) => { rect = [r[0] * now.m[0] + now.m[4], r[1] * now.m[3] + now.m[5], r[2] * now.m[0], r[3] * now.m[3]]; }, clip: () => { now.clip = rect; },
      measureText: (t: string) => ({ width: 0.55 * size() * t.length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
      fillText: (text: string, x: number, y: number) => { texts.push({ text, m: now.m, x, y, font: String(look.font), base: String(look.textBaseline), clip: now.clip }); },
    };
    const ctx = new Proxy(look, { get: (t, k: string) => own[k] ?? (k === 'canvas' ? document.createElement('canvas') : k in t ? t[k] : () => undefined), set: (t, k: string, v) => { t[k] = v; return true; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    return texts;
  };

  it('a turned number is whole inside its cell on the grid, or ###', () => {
    const texts = recorder();
    // (a small window: a few cells are drawn each time)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(180);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(260);
    const { wb, priv } = rig();
    const s = wb.sheets[0];
    let whole = 0, hashes = 0;
    each((style, w, h, what) => {
      wb.edit('t', () => { s.setInput(0, 0, INPUT); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { size: undefined, ...style }); s.colWidths.set(0, w); if (h) s.rowHeights.set(0, h); else s.rowHeights.delete(0); });
      texts.length = 0;
      priv.view.metricsKey = ''; priv.view.draw();
      const got = texts.filter((t) => /^[-\d.#]+$/.test(t.text) && t.clip.length && Math.abs(t.clip[2] - (w - 1)) < 1e-6 && t.clip[0] > 0 && t.clip[1] > 0);
      const text = got.map((t) => t.text).join('');
      if (/^#+$/.test(text)) { hashes++; return; }
      expect(text, what).toBe(INPUT);
      whole++;
      for (const t of got) {
        const size = Number(/([\d.]+)px/.exec(t.font)![1]), deg = (Math.atan2(t.m[1], t.m[0]) * 180) / Math.PI;
        const y = t.y + (t.base === 'middle' ? MIDDLE * size : 0);
        const px = t.m[0] * t.x + t.m[2] * y + t.m[4] - t.clip[0], py = t.m[1] * t.x + t.m[3] * y + t.m[5] - t.clip[1];
        expect(inkInside(px, py, 0.55 * size * t.text.length, size, deg, { w: t.clip[2], h: t.clip[3] }), what).toBe(true);
      }
    }, 3);
    expect(whole).toBeGreaterThan(100);
    expect(hashes).toBeGreaterThan(100);
  });

  // (the stub measures every character as 6 px)
  const printed = (inputs: string[], look: (s: Workbook['sheets'][number]) => void): HTMLTableCellElement[] => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { inputs.forEach((x, i) => s.setInput(0, i, x)); look(s); });
    const page = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[0];
    return [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('td')];
  };
  const all = { r1: 0, c1: 0, r2: 0, c2: 3 };

  it('a turned number prints turned, whole where the grid shows it whole', () => {
    // (42 pixels long: its row grows to hold it upright, in a column of 30)
    const [td] = printed(['-1234.5'], (s) => { s.patchStyle(all, { rotate: 90, numFmt: '0.0' }); s.colWidths.set(0, 30); });
    expect(td.textContent).toBe('-1234.5');
    expect(td.querySelector('span')!.getAttribute('style')).toContain('rotate(-90deg)');
    expect(td.getAttribute('style')).toContain('position:relative');
    // its middle: 3 pixels and half a line (18 pixels at 11 points) in from the right
    expect(td.querySelector('span')!.getAttribute('style')).toContain('left:18px');
  });
  it('a turned number too long for its row prints as ###, stacked digits one under another', () => {
    const cells = printed(['-1234.5', '-12'], (s) => { s.patchStyle({ ...all, c2: 0 }, { rotate: 90, numFmt: '0.0' }); s.patchStyle({ ...all, c1: 1 }, { rotate: 255 }); });
    expect(cells[1].querySelectorAll('br')).toHaveLength(2);
    const [short] = printed(['-1234.5'], (s) => { s.patchStyle(all, { rotate: 90, numFmt: '0.0' }); s.rowHeights.set(0, 30); });
    expect(short.textContent).toMatch(/^#+$/);
  });
  it('a turned heading prints turned too', () => {
    const [td] = printed(['Yield'], (s) => s.patchStyle(all, { rotate: 45, bold: true, underline: true }));
    expect(td.querySelector('span')!.getAttribute('style')).toMatch(/rotate\(-45deg\).*text-decoration:underline/);
    expect(td.textContent).toBe('Yield');
  });
  it('a printed number is fitted inside the lines at its sides, the ones of the cells beside it too', () => {
    // (nine characters are 54 pixels: in 60 less 6 they fit, with half of two 3-pixel lines gone they don't)
    const fmt = (s: Workbook['sheets'][number]) => { s.patchStyle(all, { numFmt: '0.00', wrap: true }); s.colWidths.set(0, 60); };
    expect(printed(['123456.78'], fmt)[0].textContent).toBe('123456.78');
    expect(printed(['123456.78'], (s) => { fmt(s); s.patchStyle({ ...all, c2: 0 }, { borders: { left: { style: 'thick' }, right: { style: 'thick' } } }); })[0].textContent).toMatch(/^#+$/);
    expect(printed(['123456.78', '1'], (s) => { fmt(s); s.patchStyle({ ...all, c1: 1, c2: 1 }, { borders: { left: { style: 'thick' } } }); })[0].textContent).toMatch(/^#+$/);
  });
  it('a printed number is never left for the browser to break, in a wrapped cell or not', () => {
    const [n, date, words] = printed(['-1234.5', '46082', 'melting point'], (s) => { s.patchStyle(all, { wrap: true }); s.patchStyle({ ...all, c1: 1, c2: 1 }, { numFmt: 'd mmmm yyyy' }); });
    expect(n.getAttribute('style')).toContain('white-space:pre;');
    // (day 46082 is 1 March 2026, 12 characters of 6 pixels: over two lines, as in the grid)
    expect(date.innerHTML).toBe('1 March<br>2026');
    expect(date.getAttribute('style')).toContain('white-space:pre;');
    expect(words.getAttribute('style')).toContain('white-space:pre-wrap');
  });
  it('a printed or copied number has the color its format asks for', () => {
    const look = (s: Workbook['sheets'][number]) => s.patchStyle(all, { numFmt: '0.00;[Red]0.00', color: '#0000ff' });
    const [less, more] = printed(['-12.5', '12.5'], look);
    expect([less.textContent, more.textContent]).toEqual(['12.50', '12.50']);
    expect(less.getAttribute('style')).toMatch(/(?:^|;)color:#ff0000/);
    expect(more.getAttribute('style')).toMatch(/(?:^|;)color:#0000ff/);
    const { priv, wb } = rig();
    wb.edit('t', () => { wb.sheets[0].setInput(0, 0, '-12.5'); look(wb.sheets[0]); });
    expect(priv.htmlTable(wb.sheets[0], { r1: 0, c1: 0, r2: 0, c2: 0 })).toContain('color:#ff0000');
  });
  it('an indented number prints moved in from its side', () => {
    const [right, left] = printed(['12.5', '12.5'], (s) => { s.patchStyle(all, { indent: 1 }); s.patchStyle({ ...all, c1: 1, c2: 1 }, { align: 'left' }); });
    expect(right.getAttribute('style')).toContain('padding-right:12px');
    expect(left.getAttribute('style')).toContain('padding-left:12px');
  });
});
