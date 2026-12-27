// @vitest-environment jsdom
//
// Coordinators #2367 and two items of #2239: the heads of arrows Arrange Scheme adds, the lasso round a line, and 10⁵ pasted into a
// chart's data and by Paste from a menu. Every drawing and everything pasted is built here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { Editor } from '../src/editor/editor';
import * as clipboard from '../src/io/clipboard';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { newChartBox } from '../src/sheet/chart-box';
import { closeChartPane, flushChartPane, openChartPane, type ChartBinding } from '../src/ui/chart-editor';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } disconnect() { /* nor here */ } });

describe('Arrange Scheme', () => {
  it('adds arrows with the head size of the drawing style', () => {
    const heads = (style: object) => {
      const doc = new Doc();
      Object.assign(doc.style, style);
      const m = plainMeasure(doc);
      const atoms = new Set<number>();
      doc.edit('Draw', () => { for (const x of [0, 100, 200]) { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 14, 0, 8); doc.addBond(a.id, b.id, 1); atoms.add(a.id).add(b.id); } });
      applyArrange(doc, m, planArrange(doc, m, { atoms, captions: new Set(), arrows: new Set(), shapes: new Set() } as never, { kind: 'rows', perRow: 3 } as never)!);
      return [...doc.arrows.values()].map((r) => [r.headLength, r.headWidth, r.lineWidth]);
    };
    expect(heads({ arrowHeadLength: 9, arrowHeadWidth: 4 })).toEqual([[9, 4, undefined], [9, 4, undefined]]);
    // (an arrow width of 2 and no head size: the head is 10 and 2.5 of those, as the Arrow tool draws it)
    expect(heads({ arrowWidth: 2, arrowHeadLength: undefined, arrowHeadWidth: undefined })).toEqual([[20, 5, 2], [20, 5, 2]]);
    const lw = new Doc().style.lineWidth;
    expect(heads({ arrowHeadLength: undefined, arrowHeadWidth: undefined })).toEqual([[lw * 10, lw * 2.5, undefined], [lw * 10, lw * 2.5, undefined]]);
  });
});

describe('the lasso', () => {
  it('leaves a line alone when it goes round its ends and not its middle', () => {
    const doc = new Doc(), scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, over);
    const ed = new Editor(doc, new Renderer(scene, over), host), ids: number[] = [];
    doc.edit('Draw', () => {
      ids.push(doc.addShape({ kind: 'line', x1: 0, y1: 0, x2: 90, y2: 0 } as never).id);
      ids.push(doc.addShape({ kind: 'line', x1: 0, y1: 0, x2: 90, y2: 30 } as never).id);
    });
    const pick = (inside: (x: number, y: number) => boolean) => {
      (ed as unknown as { selectWithin(r: object, inside: (x: number, y: number) => boolean, add: boolean): void }).selectWithin({ x1: -99, y1: -99, x2: 99, y2: 99 }, inside, false);
      return [...ed.sel.shapes];
    };
    // (a C lying on its back: both sides, joined below)
    expect(pick((x, y) => x < 20 || x > 70 || y > 40)).toEqual([]);
    expect(pick((x, y) => y > -5 && y < 35 && x > -5 && x < 95)).toEqual(ids);
  });
});

describe('10⁵ copied from another program', () => {
  afterEach(() => closeChartPane());

  it("stays 10⁵ in a chart's data", () => {
    const box = newChartBox('column'), seen: string[][][] = [];
    openChartPane({ current: () => box, commit: (b) => { seen.push(b.cells); }, remove: () => {}, undo: () => {}, redo: () => {} } satisfies ChartBinding, () => {});
    const paste = (text: string, html: string) => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { types: ['text/plain', 'text/html'], getData: (t: string) => (t === 'text/html' ? html : text) } });
      document.querySelector('.cpane .cpane-grid, .cpane-grid')!.dispatchEvent(e);
    };
    paste('105\t2e-3\t105', '<table><tr><td>10<sup>5</sup></td><td>2e<sup>-3</sup></td><td>105</td></tr></table>');
    flushChartPane();
    expect(seen.at(-1)![0].slice(0, 3)).toEqual(['10⁵', '2e⁻³', '105']);
    // (a raised letter has no letter of its own to go in as; a raised 5.5 stays text, never the number 105.5)
    paste('105 Ma\t105.5\t=105', '<table><tr><td>10<sup>5</sup> M<sup>a</sup></td><td>10<sup>5.5</sup></td><td>=10<sup>5</sup></td></tr></table>');
    closeChartPane();
    expect(seen.at(-1)![0].slice(0, 3)).toEqual(["'10⁵ Ma", "'105.5", "'=10⁵"]);
  });

  it('is read by a Paste from the menu together with its text, so the browser asks once', async () => {
    const reads: string[] = [];
    const blob = (t: string) => ({ text: async () => t });
    const board = (read: unknown) => vi.stubGlobal('navigator', { clipboard: { read, readText: async () => { reads.push('text'); return 'old'; } } });
    const item = { types: ['text/plain', 'text/html'], getType: async (t: string) => blob(t === 'text/html' ? '10<sup>5</sup>' : '105') };
    try {
      board(async () => { reads.push('all'); return [item]; });
      const got = await clipboard.readMenuClipboard();
      expect([got.text, await got.html(), reads]).toEqual(['105', '10<sup>5</sup>', ['all']]);
      // (a no is not asked again, and a browser without that reading gives the text alone)
      board(async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); });
      expect((await clipboard.readMenuClipboard()).text).toBe('');
      expect(reads).toEqual(['all']);
      board(undefined);
      const plain = await clipboard.readMenuClipboard();
      expect([plain.text, await plain.html()]).toEqual(['old', null]);
    } finally { vi.unstubAllGlobals(); }
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n'), body = main.slice(main.indexOf('async function readCells('));
    expect(body.slice(0, body.indexOf('\n}\n'))).toContain('await readMenuClipboard()');
  });
});
