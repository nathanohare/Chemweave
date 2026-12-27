// @vitest-environment jsdom
//
// Coordinators #2510 and the last findings of the outside review of Chemweave #1868: percent formats at their limits, a fitted curve
// on a log axis, and printed text with line breaks. One describe for each line of changes/c-percent-formats-2510.md, in its order.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { chartItems } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { fitPoints, polyTurns } from '../src/sheet/fit';
import { replaceCell } from '../src/sheet/data-tools';
import { formatValue } from '../src/sheet/numfmt';
import { percentEntry } from '../src/sheet/values';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a number too large for its percent format', () => {
  it('is #NUM!, and 0 is 0 with any number of percent signs', () => {
    // no source needed: the largest number a cell holds is about 1.8E308 (IEEE 754), less than a hundred times 1E307
    for (const f of ['0%', 'General%', '0.0%;-0.0%', '#,##0%']) for (const v of [1e307, -1e307]) expect(formatValue(v, f), `${v} ${f}`).toEqual({ text: '#NUM!', align: 'center' });
    const many = '%'.repeat(200);
    expect(formatValue(0, `0${many}`).text).toBe(`0${many}`);
    expect(formatValue(0, `General${many}`).text).toBe(`0${many}`);
    // (a part that shows no number, and a large number that does fit)
    expect(formatValue(1e307, '"high %"').text).toBe('high %');
    // (nor one whose commas make it small enough: 1E307 in millions is 1E303%)
    expect(formatValue(1e307, '0,,%').text).toMatch(/^\d{304}%$/);
    expect(formatValue(1e300, '0%').text).toMatch(/^10{302}%$/);
    // (one that only its rounding makes too large; and many signs or commas over a number that they leave in range)
    expect(formatValue(Number.MAX_VALUE / 100, 'General%').text).toBe('#NUM!');
    expect(formatValue(1e-300, `0${'%'.repeat(155)}`).text).toMatch(/^1\d{10}%+$/);
    expect(formatValue(1e307, `0${','.repeat(102)}%`).text).toMatch(/^(?:1000|999)%$/);
    expect(formatValue(1234567, '0.0,,').text).toBe('1.2');
  });
  it('is that error in a formula, and in the middle of its cell when printed', () => {
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('fill', () => { s.setCell(0, 0, { input: '=ISERROR(TEXT(1E307,"0%"))' }); s.setCell(1, 0, { input: '1E307' }); s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '0%' }); });
    expect(s.values.get('0,0') ?? s.shownText(0, 0)).toSatisfy((v: unknown) => v === true || v === 'TRUE');
    const cell = (w: number) => JSON.stringify((r.mode as unknown as { cellHtml(...a: unknown[]): unknown }).cellHtml(s, 1, 0, false, { w, h: 20 }));
    expect(cell(100)).toContain('text-align:center');
    // (in a narrow column too, not ###)
    expect(cell(12)).toContain('#NUM!');
  });
});

describe('0 in a format that shows it without a percent sign', () => {
  it('is edited as 0', () => {
    const { wb } = rig(), s = wb.sheet;
    const edited = (input: string, numFmt: string) => { wb.edit('fill', () => { s.setCell(0, 0, { input }); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt }); }); return s.editInput(0, 0); };
    for (const f of ['0.0%;0.0%;General', '0.0%;-0.0%;0.0', '[>0]0.0%;[<0]-0.0%;General', '0%;-0%;"0"']) expect(edited('0', f), f).toBe('0');
    // (one that hides it, shows a dash or has a percent sign for it, and the other numbers)
    for (const f of ['0%', '0.0%;-0.0%;0%', '0%;-0%;"none"', '_(0%_);_((0%);_("-"??_);_(@_)', '0%;-0%;0\\%']) expect(edited('0', f), f).toBe('0%');
    expect(edited('0.5', '0.0%;0.0%;General')).toBe('50%');
    // (Replace puts in what typing it there would: 5 is 5%)
    edited('0', '0.0%;0.0%;General');
    wb.edit('replace', () => replaceCell(s, 0, 0, { text: '0' } as never, '5'));
    expect(s.shownText(0, 0)).toBe('5.0%');
  });
});

describe('a percent format with conditions', () => {
  it('takes a number typed as percent where the part that shows it does', () => {
    for (const [typed, format, want] of [['5', '[=0]0;0.0%', '5%'], ['0', '[=0]0;0.0%', '0'], ['5', '[>0]0%;0', '5%'], ['-5', '[>0]0%;0', '-5'], ['5', '[Red]0;0', '5'], ['5', '[<0]0;[Blue]0%', '5%']]) expect(percentEntry(typed, format), `${typed} ${format}`).toBe(want);
  });
});

describe('a fitted line or curve on a log axis', () => {
  const chart = (more: Partial<Chart>): Chart => ({ id: 1, kind: 'scatter', series: [], x: {}, y: { log: true }, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, ...more });
  /** The numbers on the value axis. */
  const ticks = (c: Chart, xs: number[], ys: number[]) => {
    const all = chartItems(c, [{ name: 's', cats: ys.map((_, i) => String(i + 1)), xs, ys, color: '#4472c4', index: 0 } as unknown as SeriesData]).flatMap((i) => (i.kind === 'text' ? [{ t: i.text, y: i.y }] : []));
    const under = Math.max(...all.map((x) => x.y));
    return all.filter((x) => x.y < under).map((x) => Number(x.t)).filter(Number.isFinite);
  };
  it('is reached by the axis whatever a point with no x says', () => {
    // no source needed: 100x is 10 at 0.1, where the line is carried back to
    const c = chart({ series: [{ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'linear', backward: 0.9 } as never }] });
    expect(Math.min(...ticks(c, [1, 2, 3, NaN], [100, 200, 300, 1e12]))).toBeLessThanOrEqual(10);
  });
  it('is reached at its top when it is carried on very far', () => {
    // no source needed: 500 − 2100(x − 2.5)² + 10(x − 2.5)³ is below 0 at 1, 2, 3 and 4 and has a top of 500 at 2.5
    const at = (x: number) => 500 - 2100 * (x - 2.5) ** 2 + 10 * (x - 2.5) ** 3, ys = [1, 2, 3, 4].map(at);
    const c = chart({ kind: 'line', stacked: true, series: [{ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'poly3', forward: 1e110 } as never }] });
    expect(Math.max(...ticks(c, [], ys))).toBeGreaterThanOrEqual(500);
    const f = fitPoints('poly2', [1, 2, 3, 4], [1, 2, 3, 4].map((x) => 5 - (x - 2.5) ** 2))!;
    expect(polyTurns(f, 1, 1e160)[0]).toBeCloseTo(2.5, 6);
    // (and between the two largest numbers there are, and with coefficients as large)
    expect(polyTurns(f, -Number.MAX_VALUE, Number.MAX_VALUE)[0]).toBeCloseTo(2.5, 6);
    // no source needed: x³/3 − x turns at −1 and 1, whatever it is multiplied by
    const large = polyTurns({ kind: 'poly3', coef: [0, -1e308, 0, 1e308 / 3] } as never, -5, 5);
    expect(large).toHaveLength(2);
    expect(large[0]).toBeCloseTo(-1, 6);
    expect(large[1]).toBeCloseTo(1, 6);
  });
});

describe('a point a log axis has no place for', () => {
  it('stretches neither axis', () => {
    const at = { row: 0, col: 0, dx: 0, dy: 0 };
    const numbers = (x: object, xs: number[], ys: number[]) => chartItems({ id: 1, kind: 'scatter', series: [{ x: 'A1:A4', y: 'B1:B4' }], x, y: {}, legend: 'none', at, w: 480, h: 290 } as unknown as Chart, [{ name: 's', cats: [], xs, ys, color: '#4472c4', index: 0 } as unknown as SeriesData]).flatMap((i) => (i.kind === 'text' ? [Number(i.text.replace(/,/g, ''))] : [])).filter(Number.isFinite);
    // no source needed: 0 has no logarithm, so the point at x = 0 is not drawn
    expect(Math.max(...numbers({ log: true }, [1, 10, 100, 0], [1, 2, 3, 90000]))).toBeLessThan(1000);
    expect(Math.max(...numbers({}, [1, 10, 100, 0], [1, 2, 3, 90000]))).toBeGreaterThan(10000);
  });
});

describe('text with line breaks in a cell without Wrap Text', () => {
  it('is printed on one line, as the grid shows it', () => {
    type Inner = { cellHtml(...a: unknown[]): { body: string } };
    const body = (text: string, more: object = {}, wrap = false, fit: object | null = { w: 200, h: 20 }) => {
      const r = rig(), s = r.wb.sheet;
      r.wb.edit('fill', () => { s.setCell(0, 0, { input: text, ...more } as never); if (wrap) s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { wrap }); });
      return (r.mode as unknown as Inner).cellHtml(s, 0, 0, false, fit ?? undefined).body;
    };
    for (const at of ['\n', '\r\n', '\r']) expect(body(`two${at}lines`), JSON.stringify(at)).toContain('two lines');
    expect(body('two\nlines', { runs: [{ text: 'two\n' }, { text: 'lines', bold: true }] })).not.toContain('<br>');
    // (with Wrap Text, and copied, the lines are kept)
    expect(body('two\nlines', {}, true)).toContain('two<br>lines');
    expect(body('two\nlines', {}, false, null)).toContain('two<br>lines');
  });
});
