// @vitest-environment jsdom
//
// Coordinators #2493: small faults in chart labels, percent formats, a log axis and text with line breaks from Windows. One describe
// for each line of changes/c-chart-lows-2493.md, in its order.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { chartXml } from '../src/io/xlsx-chart';
import { chartItems } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { percentEntry, percentToEdit } from '../src/sheet/values';
import { formatValue } from '../src/sheet/numfmt';
import { showsChem } from '../src/sheet/cell-text';
import { replaceCell } from '../src/sheet/data-tools';
import { withStacking } from '../src/ui/sheet-chart-ui';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const base = (more: Partial<Chart>): Chart => ({ id: 1, kind: 'column', series: [{ y: 'A1:A2' }], x: {}, y: {}, legend: 'none', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290, ...more });
const one = (more: Partial<SeriesData>): SeriesData => ({ name: 's', cats: [], xs: [], ys: [], color: '#4472c4', index: 0, ...more }) as SeriesData;
const texts = (c: Chart, d: SeriesData[]) => chartItems(c, d).flatMap((i) => (i.kind === 'text' ? [{ t: i.text, y: i.y }] : []));
const slices = [one({ cats: ['a', 'b', 'c'], xs: [1, 2, 3], ys: [1, 49, 50] })];
const pie = (labelFmt: string, more: object = {}): Chart => base({ kind: 'pie', series: [{ x: 'A1:A3', y: 'B1:B3', labels: true, labelFmt, ...more }] });
type Inner = { view: { sheet: unknown; drawText(...a: unknown[]): number; drawLine(...a: unknown[]): void }; cellHtml(...a: unknown[]): { body: string } };
const made = (text: string, runs?: { text: string; bold?: boolean }[]) => { const r = rig(), s = r.wb.sheet; r.wb.edit('fill', () => s.setCell(0, 0, { input: text, ...(runs ? { runs } : {}) } as never)); return { mode: r.mode as unknown as Inner, s }; };
const labels = (c: Chart) => texts(c, slices).map((x) => x.t).filter((t) => /[\d%;]/.test(t));

describe('a pie\'s Label Number Format that has a percent sign only where no slice comes', () => {
  it('is not used for its percentages', () => {
    // (a share is above 0 and at most 1)
    for (const f of ['0.0;[<0]0.0%', '[<0]0.0%;0.0', '[>1]0.0%;0.00', '0.0;0.0%']) {
      expect(labels(pie(f)), f).toEqual(['1%', '49%', '50%']);
      expect(chartXml(pie(f), slices), f).not.toContain('<c:dLbls><c:numFmt');
    }
    // (and one that has it for each of them, or hides or names some)
    expect(labels(pie('[<0]0.0;0.0%'))).toEqual(['1.0%', '49.0%', '50.0%']);
    expect(labels(pie('[<0.05]"";[<0.495]0%;0.0%'))).toEqual(['49%', '50.0%']);
    expect(texts(pie('[<0.05]"small";0%'), slices).map((x) => x.t)).toContain('small');
    // (nor is one that shows some shares as other numbers taken away: a condition at the whole pie, or on small slices)
    expect(labels(pie('[<1]0.0%;0'))).toEqual(['1.0%', '49.0%', '50.0%']);
    expect(labels(pie('[<0.05]0.00;0%'))).toEqual(['0.01', '49%', '50%']);
  });
});

describe('a pie\'s Label Number Format that hides its labels with empty quotes or a color alone', () => {
  it('hides them, and is written so', () => {
    for (const f of ['"";0%', '"";;', '[Red];0%', '[Red];;', '""']) {
      expect(labels(pie(f)), f).toEqual([]);
      expect(chartXml(pie(f), slices), f).toContain(`formatCode="${f.replace(/"/g, '&quot;')}"`);
    }
  });
});

describe('a value axis format that shows only some numbers as percentages', () => {
  it('goes with 100% when that is turned off', () => {
    const off = (numFmt: string) => withStacking(base({ stacked: true, percent: true, y: { numFmt } }), true, false).y.numFmt;
    for (const f of ['[>10000000000000000]0%;0', '0.0%;-0.0;0.0', '[<0.05]"";0%', '[>5]0%;0', '0.0%']) expect(off(f), f).toBeUndefined();
    // (none of the numbers above 0)
    for (const f of ['0.0;-0.0%', '0"%"', '0.0_%', '0.00']) expect(off(f), f).toBe(f);
  });
});

describe('a log axis whose numbers are all 0 or less, with a fitted curve above it', () => {
  /** The numbers on the value axis of lines or points at 1, 2, 4 and 5 with fitted parabolas. */
  const ticks = (more: Partial<Chart>, ...all: number[][]) => {
    const c = base({ y: { log: true }, series: all.map(() => ({ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'poly2' } as never })), ...more });
    const got = texts(c, all.map((ys, index) => one({ xs: [1, 2, 4, 5], cats: ['1', '2', '4', '5'], ys, index }))), under = Math.max(...got.map((x) => x.y));
    return got.filter((x) => x.y < under).map((x) => Number(x.t)).filter(Number.isFinite);
  };
  it('reaches the top of each curve, whichever comes first', () => {
    // no source needed: min(0, P − (P + 2)(x − 3)²) is −2 at 2 and 4 and has its top P at 3
    const curve = (P: number) => [P - 4 * (P + 2), -2, -2, P - 4 * (P + 2)];
    for (const two of [[5, 500000], [500000, 5]]) expect(Math.max(...ticks({ kind: 'scatter' }, ...two.map(curve))), `${two}`).toBeGreaterThanOrEqual(500000);
  });
  it('does not run down to nothing where a curve crosses 0 or only touches it', () => {
    // no source needed: 1 to 4 across, 10 − 64(x − 2.5)² is −134 and −6, and −4(x − 2.5)² is −9 and −1 with its top at 0
    for (const ys of [[-134, -6, -6, -134], [-9, -1, -1, -9]]) for (const stacked of [undefined, true]) expect(Math.min(...ticks({ kind: 'line', stacked }, ys)), `${ys}`).toBeGreaterThanOrEqual(1);
  });
  it('does not run down to nothing where a fitted line or curve ends at 0', () => {
    // no source needed: 0.3(4 − x) is 0.9, 0.6 and 0.3 at 1, 2 and 3 and 0 at 4, where the line is carried on to
    const c = base({ kind: 'scatter', y: { log: true }, series: [{ x: 'A1:A3', y: 'B1:B3', fit: { kind: 'linear', forward: 1 } as never }] });
    const all = texts(c, [one({ xs: [1, 2, 3], cats: ['1', '2', '3'], ys: [0.3 * 3, 0.3 * 2, 0.3] })]), under = Math.max(...all.map((x) => x.y));
    expect(Math.min(...all.filter((x) => x.y < under).map((x) => Number(x.t)).filter(Number.isFinite))).toBeGreaterThanOrEqual(0.01);
  });
  it('is drawn for as many points as a chart may have', () => {
    const n = 200_000, xs = Array.from({ length: n }, (_, i) => i + 1);
    const c = base({ kind: 'scatter', series: [{ x: 'A1:A200000', y: 'B1:B200000', fit: { kind: 'linear' } as never }] });
    expect(texts(c, [one({ xs, ys: xs.map((x) => 2 * x) })]).length).toBeGreaterThan(2);
  });
  it('reaches the top of the curve', () => {
    // no source needed: y = 500 − 502(x − 3)² is −2 at 2 and at 4, −1508 at 1 and 5, and 500 at 3
    const c = base({ kind: 'scatter', y: { log: true }, series: [{ x: 'A1:A4', y: 'B1:B4', fit: { kind: 'poly2' } as never }] });
    const all = texts(c, [one({ xs: [1, 2, 4, 5], cats: ['1', '2', '4', '5'], ys: [-1508, -2, -2, -1508] })]), under = Math.max(...all.map((x) => x.y));
    expect(Math.max(...all.filter((x) => x.y < under).map((x) => Number(x.t)).filter(Number.isFinite))).toBeGreaterThanOrEqual(500);
  });
});

describe('a pie\'s labels of number and percentage whose number is hidden', () => {
  it('have no semicolon before the percentage', () => {
    expect(labels(pie(';;;', { pieLabels: 'both' }))).toEqual(['1%', '49%', '50%']);
    expect(labels(pie('0', { pieLabels: 'both' }))).toEqual(['1; 1%', '49; 49%', '50; 50%']);
    expect(labels(pie('0_)', { pieLabels: 'both' }))).toEqual(['1 ; 1%', '49 ; 49%', '50 ; 50%']);
  });
});

describe('a cell format with percentages above 0 and General below', () => {
  it('edits a number as it is', () => {
    expect(percentToEdit('-0.5', '0.0%;General')).toBeNull();
    expect(percentEntry('-5', '0.0%;general')).toBe('-5');
    // (one above 0 is a percentage still)
    for (const f of ['0.0%', '0.0%;General', '0.0%;[Red]-General']) { expect(percentToEdit('0.95', f), f).toBe('95%'); expect(percentEntry('95', f), f).toBe('95%'); }
    expect(percentToEdit('0.95', '0.0%;"none"')).toBe('95%');
  });
  it('keeps the number that Replace puts in', () => {
    const { s } = made('0.95'); s.setCell(0, 0, { input: '0.95', style: { numFmt: '0.0%;General' } } as never);
    replaceCell(s, 0, 0, { text: '95%' }, '-5');
    expect(s.cell(0, 0)?.input).toBe('-5');
  });
});

describe('text with the line breaks of Windows in a cell that does not wrap', () => {
  it('is measured as it is drawn, and its formulas are read', () => {
    const wide = (text: string, runs?: { text: string; bold?: boolean }[]) => (made(text, runs).mode.view as never as { runningWidth(r: number, c: number): number }).runningWidth(0, 0);
    expect(wide('two\r\nlines')).toBe(wide('two lines'));
    expect(wide('two\r\nlines', [{ text: 'two\r\n' }, { text: 'lines', bold: true }])).toBe(wide('two\nlines', [{ text: 'two\n' }, { text: 'lines', bold: true }]));
    for (const at of ['\r\n', '\r', '\n']) expect(showsChem(undefined, `H2O${at}water`, true), JSON.stringify(at)).toBe(true);
  });
  it('is on one line in the grid, each letter in its own look', () => {
    const drawn = (text: string, runs?: { text: string; bold?: boolean }[]) => {
      const { mode: { view } } = made(text, runs), line = vi.spyOn(view, 'drawLine').mockImplementation(() => {});
      view.drawText(0, 0, 0, 0, 300, 20, undefined, () => 0);
      const a = line.mock.calls[0];
      return { text: a[0], bold: (a[7] as { bold?: boolean }[] | undefined)?.map((x) => !!x.bold) };
    };
    expect(drawn('two\r\nlines').text).toBe('two lines');
    expect(drawn('two\rlines').text).toBe('two lines');
    expect(drawn('two\r\nlines', [{ text: 'two\r\n' }, { text: 'lines', bold: true }])).toEqual(drawn('two\nlines', [{ text: 'two\n' }, { text: 'lines', bold: true }]));
  });
  it('and copied and printed with one line break', () => {
    const html = (text: string, runs?: { text: string; bold?: boolean }[]) => { const { mode, s } = made(text, runs); return mode.cellHtml(s, 0, 0, false).body; };
    expect(html('two\r\nlines')).toBe('two<br>lines');
    expect(html('two\rlines')).toBe('two<br>lines');
    const bold = (at: string) => html(`two${at}lines`, [{ text: `two${at}` }, { text: 'lines', bold: true }]);
    expect(bold('\r\n')).toBe(bold('\n'));
    expect(html('two\r\nlines', [{ text: 'two\r' }, { text: '\nlines', bold: true }])).toBe(html('two\nlines', [{ text: 'two' }, { text: '\nlines', bold: true }]));
    expect(html('H2O\r\nCO2')).toBe(html('H2O\nCO2'));
  });
});

describe('the number format General%', () => {
  it('shows General% as a percentage', () => {
    // no source needed: 50% is 0.5
    expect(formatValue(0.5, 'General%').text).toBe('50%');
    expect(formatValue(0.07, 'General%').text).toBe('7%');
    expect(formatValue(-0.5, '0;General%').text).toBe('50%');
  });
});
