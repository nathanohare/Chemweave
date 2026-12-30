// @vitest-environment jsdom
//
// Small fixes of 30 December 2026 to pasted text, copied and printed cells, a dashboard's table, and boiling points and
// densities as PubChem writes them. Every value here is made up for the test, as a source could write it (no source needed).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { pubchemCompound, type Fetch } from '../src/chem/pubchem';
import { newDashboard, type TableTile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { chosenCells } from '../src/sheet/text-run';
import { Workbook, type CellStyle } from '../src/sheet/workbook';
import { parseHtmlTable } from '../src/io/table-clip';
import { htmlToRich } from '../src/text/html';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;

describe('values as sources write them', () => {
  it('a boiling point with its pressure as a power of ten after "bp" in square brackets is one under vacuum', () => {
    // (10⁻³ mmHg is no normal pressure, however the bracket is written)
    for (const t of ['65 °C [bp 1x10-3]', '65 °C [bp 2.5×10-3]', '65 °C (bp 1x10-3)', '65 °C [bp 10-3]', '65 °C [bp: 1x10-3]', '65 °C [bp 1E-3]', '65 °C (bp 1x10-10)', '65 °C (bp 0.5)', '65 °C [bp 1e−3]', '65 °C (bp 10-12)', '65 °C, bp 1x10-10', '65 °C, bp 1X10-3; colorless']) expect(readBoilingPoint([t]), t).toBeNull();
    // (a pressure set apart from the bp is the same as one beside it)
    expect(readBoilingPoint(['65 °C (bp 10)'])).toEqual(readBoilingPoint(['65 °C (bp10)']));
    expect(readBoilingPoint(['65 °C'])?.c).toBe(65);
  });
  it('a solution’s density with a remark after it is not the compound’s own', async () => {
    const ofSolution = async (texts: string[]) => {
      const view = { Record: { Section: [{ TOCHeading: 'Density', Information: texts.map((String) => ({ Value: { StringWithMarkup: [{ String }] } })) }] } };
      const fetchFn = (async (url: string) => {
        const body = /heading=Density/.test(url) ? view : /property/.test(url) ? { PropertyTable: { Properties: [{ CID: 1, Title: 'Example' }] } } : null;
        return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
      }) as unknown as Fetch;
      return (await pubchemCompound(1, fetchFn)).ofSolution?.density ?? [];
    };
    const own = ['1.18 for 37% HCl - Denser than water; will sink', '1.18 for 37% HCl; sinks in water at 20 °C', '1.18 for 37% HCl; heavier than water (NTP, 1992)'];
    expect(await ofSolution(own)).toEqual(own);
    // (its own with a remark, and one of each, stay the compound's)
    expect(await ofSolution(['1.18 at 20 °C; will sink', '1.18 for 37% HCl; 0.79 at 20 °C', '1.639 g/L at 0 °C;', '1.64 g/L (gas); 1.18 for 37% HCl'])).toEqual([]);
  }, 20000);   // (each request waits its turn, a fifth of a second apart)
});

describe('text copied from a page', () => {
  it('that shows it in capitals or small capitals keeps them', () => {
    const runs = (html: string) => htmlToRich(html)!.runs.filter((r) => r.text.trim()).map((r) => [r.text, r.allCaps, r.smallCaps]);
    expect(runs('<p><span style="text-transform:uppercase">Notes <span style="text-transform:none">on</span></span> yield</p>')).toEqual([['Notes ', true, undefined], ['on yield', undefined, undefined]]);
    expect(runs('<p><span style="font-variant:small-caps">d</span>-glucose</p>')).toEqual([['d', undefined, true], ['-glucose', undefined, undefined]]);
    expect(runs('<p><span style="font:small-caps 12px Arial">d</span></p>')).toEqual([['d', undefined, true]]);
    // (set on a table's cells)
    const table = parseHtmlTable('<table><tr><th style="text-transform:uppercase">name</th><td style="font-variant:small-caps">abc</td></tr></table>')!;
    expect(JSON.stringify(table)).toMatch(/"allCaps":true,"text":"name"/);
    expect(JSON.stringify(table)).toMatch(/"smallCaps":true,"text":"abc"/);
  });
});

describe('cells', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('copied with an indent keep it in the HTML, on the side they are set to', () => {
    const { mode, wb } = rig(), s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'Flask'); s.setInput(1, 0, '12'); s.setInput(2, 0, 'Flask'); s.patchStyle({ r1: 0, c1: 0, r2: 1, c2: 0 }, { indent: 2 }); });
    const attrs = [0, 1, 2].map((r) => priv(mode).cellHtml(s, r, 0, false).attrs as string);
    expect(attrs[0]).toMatch(/padding-left:18px;mso-char-indent-count:2/);
    expect(attrs[1]).toMatch(/padding-right:18px;mso-char-indent-count:2/);
    expect(attrs[2]).not.toMatch(/padding|indent/);
  });
  it('shown leave the keyboard in a box that was gone to meanwhile, and take it otherwise', () => {
    const { mode, wb } = rig(), box = document.createElement('input');
    document.body.append(box);
    const focused = vi.spyOn(mode.view, 'focus');
    mode.show({ book: wb } as never);
    box.focus();
    settleFrames();
    expect([document.activeElement === box, focused.mock.calls.length]).toEqual([true, 0]);
    // (the box had it before the sheet was shown: the sheet takes it)
    mode.show({ book: wb } as never);
    settleFrames();
    expect(focused.mock.calls.length).toBeGreaterThan(0);
    // (nor from a window that is open: the one of templates had it all along)
    const window = document.createElement('dialog');
    window.setAttribute('open', '');
    window.append(box);
    document.body.append(window);
    box.focus();
    focused.mockClear();
    mode.show({ book: wb } as never);
    settleFrames();
    expect(focused.mock.calls.length).toBe(0);
  });
  it('chosen to print take an empty merged block whole that another one reaches', () => {
    const wb = new Workbook(), s = wb.sheets[0];
    // (A1:B1 is in use; B1:B3 empty and merged beside A2:A5, which only the rows of B1:B3 reach)
    wb.edit('t', () => { s.setInput(0, 0, 'a'); s.merges.push({ r1: 2, c1: 0, r2: 4, c2: 0 }, { r1: 0, c1: 1, r2: 2, c2: 1 }, { r1: 0, c1: 0, r2: 1, c2: 0 }); });
    expect(chosenCells(s, { r1: 0, c1: 0, r2: 20, c2: 1 }, () => 200)).toMatchObject({ r1: 0, c1: 0 });
    const { r2 } = chosenCells(s, { r1: 0, c1: 0, r2: 20, c2: 5 }, () => 10)!;
    expect(r2).toBe(1);
    wb.edit('t', () => s.setInput(0, 1, 'b'));
    expect(chosenCells(s, { r1: 0, c1: 0, r2: 20, c2: 5 }, () => 10)).toMatchObject({ r2: 4, c2: 1 });
    // (a long chain of them too: 60 blocks, each reached by the one before)
    const long = new Workbook(), chain = long.sheets[0];
    long.edit('t', () => { chain.setInput(0, 0, 'a'); chain.setInput(0, 1, 'b'); for (let k = 0; k < 60; k++) chain.merges.push({ r1: k, c1: k % 2, r2: k + 1, c2: k % 2 }); });
    expect(chosenCells(chain, { r1: 0, c1: 0, r2: 200, c2: 5 }, () => 10)).toMatchObject({ r2: 60, c2: 1 });
  });
});

describe('a table on a dashboard', () => {
  it('shows a cell’s own font color, under one its number format gives', () => {
    const wb = new Workbook(['Data', 'Dash']), s = wb.sheets[0];
    wb.edit('t', () => {
      ['Lot', 'A', 'B', 'C'].forEach((t, r) => s.setInput(r, 0, t));
      ['Change', '4', '-4', '5'].forEach((t, r) => s.setInput(r, 1, t));
      s.patchStyle({ r1: 1, c1: 1, r2: 2, c2: 1 }, { color: '#2f6fdf', numFmt: '0;[Red]-0' });
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'T1' }]);
    });
    const tile: TableTile = { id: 3, kind: 'table', x: 0, y: 0, w: 12, h: 12, source: { table: 'T1' } };
    let frames: FrameRequestCallback[] = [];
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    wb.sheets[1].dashboard = { ...newDashboard(), tiles: [tile] };
    const h = { wb, zoom: 1, structureBox: () => ({ w: 1, h: 1 }), structureBitmap: () => null, setDashboard: () => {}, picked: () => {}, open: () => {}, contextMenu: () => {}, flash: () => {}, key: () => false } as DashHost;
    const view = new DashboardView(document.body, h);
    view.show(wb.sheets[1]);
    for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); }
    vi.unstubAllGlobals();
    const colors = [...view.el.querySelectorAll<HTMLElement>('.dash-table tbody td.num')].map((td) => td.style.color);
    expect(colors).toEqual(['rgb(47, 111, 223)', 'rgb(255, 0, 0)', '']);
    // (a dark table style's white words come with its fill, and white ones with none keep the tile's color)
    const looks = (style: Partial<CellStyle>) => {
      wb.edit('t', () => s.patchStyle({ r1: 3, c1: 1, r2: 3, c2: 1 }, style));
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
      const again = new DashboardView(document.body, h);
      again.show(wb.sheets[1]);
      for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); }
      vi.unstubAllGlobals();
      const td = again.el.querySelector<HTMLElement>('.dash-table tbody tr:last-child td.num')!;
      return [td.style.color, td.style.background];
    };
    expect(looks({ color: '#ffffff', fill: '#203040' })).toEqual(['rgb(255, 255, 255)', 'rgb(32, 48, 64)']);
    // (also where the number format gives the white; a color that shows on the tile needs no fill, which one column alone would have)
    expect(looks({ numFmt: '[White]0', fill: '#203040' })).toEqual(['rgb(255, 255, 255)', 'rgb(32, 48, 64)']);
    expect(looks({ numFmt: '0', color: '#2f6fdf', fill: '#eef3fb' })).toEqual(['rgb(47, 111, 223)', '']);
    wb.edit('t', () => s.setTables(s.tables.map((t) => ({ ...t, bandRows: false }))));
    expect(looks({ color: '#ffffff', fill: undefined })).toEqual(['', '']);
  });
});
