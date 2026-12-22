// @vitest-environment jsdom
//
// A dashboard's tiles: keys on a slicer's buttons, a drag the system takes away (a touch that
// became a scroll), tiles keeping how far they are scrolled when they are drawn again, and a chart
// tile's submenus opening where its menu was.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { newDashboard, type ChartTile, type SlicerTile, type TableTile, type Tile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { chartFromRange } from '../src/sheet/chart';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); Element.prototype.setPointerCapture ??= () => {}; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const SLICER: SlicerTile = { id: 1, kind: 'slicer', x: 0, y: 0, w: 3, h: 4, source: { table: 'T1' }, column: 'Catalyst' };
const TABLE: TableTile = { id: 2, kind: 'table', x: 3, y: 0, w: 5, h: 4, source: { table: 'T1' } };

function dash(...tiles: Tile[]) {
  const r = rig(['Data', 'Board']);
  const [s, b] = r.wb.sheets;
  r.wb.edit('fill', () => {
    [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60'], ['Cu', '50']].forEach((row, i) => row.forEach((v, c) => s.setInput(i, c, v)));
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'T1' }]);
    b.setDashboard({ ...newDashboard(), tiles });
  });
  r.mode.view.goSheet(1);
  settleFrames();
  const view = r.mode.view.dash;
  const tile = (id: number) => view.el.querySelector<HTMLElement>(`.dash-tile[data-id="${id}"]`)!;
  const button = (text: string) => [...view.el.querySelectorAll('button')].find((x) => x.textContent === text)!;
  const key = (el: Element, k: string) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); el.dispatchEvent(e); settleFrames(); return e.defaultPrevented; };
  return { ...r, board: b, view, tile, button, key };
}

describe('keys on a slicer\'s button', () => {
  it('Enter is left to the button, and an arrow does not move the tile', () => {
    const t = dash(SLICER);
    const open = vi.fn();
    (t.view as unknown as { host: { open: unknown } }).host.open = open;
    t.view.pick(1);
    // (not prevented: the browser then presses the button)
    expect(t.key(t.button('Pd'), 'Enter')).toBe(false);
    expect(open).not.toHaveBeenCalled();
    t.key(t.button('Pd'), 'ArrowRight');
    expect(t.board.dashboard!.tiles[0].x).toBe(0);
    // on the tile itself both still work
    expect(t.key(t.view.el, 'Enter')).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    t.key(t.view.el, 'ArrowRight');
    expect(t.board.dashboard!.tiles[0].x).toBe(1);
  });

  it('the button pressed keeps the keyboard focus when the tiles are drawn again', () => {
    const t = dash(SLICER);
    t.button('Ni').focus();
    t.button('Ni').click();
    settleFrames();
    expect((t.board.dashboard!.tiles[0] as SlicerTile).selected).toEqual(['Ni']);
    expect(document.activeElement).toBe(t.button('Ni'));
  });
});

describe('a tile\'s drag the system takes away', () => {
  it('puts the tile back and changes nothing', () => {
    const t = dash(SLICER);
    const el = t.tile(1), left = el.style.left;
    const send = (type: string, x: number) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10, button: 0, buttons: 1 }), { pointerId: 7, pointerType: 'touch', isPrimary: true }));
    send('pointerdown', 10);
    send('pointermove', 400);
    expect(el.style.left).not.toBe(left);
    const edits = t.wb.edits;
    send('pointercancel', 400);
    settleFrames();
    expect(t.tile(1).style.left).toBe(left);
    expect(t.tile(1).classList.contains('dragging')).toBe(false);
    send('pointerup', 400);
    settleFrames();
    expect(t.wb.edits).toBe(edits);
  });
});

describe('scrolled tiles', () => {
  it('stay where they are scrolled after a slicer click or a sort, but not on another dashboard', () => {
    const t = dash(SLICER, TABLE);
    const body = (id: number) => t.tile(id).querySelector<HTMLElement>('.dash-body')!;
    body(1).scrollTop = 120;
    body(2).scrollLeft = 45;
    t.button('Cu').click();
    settleFrames();
    expect([body(1).scrollTop, body(2).scrollLeft]).toEqual([120, 45]);
    t.view.el.querySelector<HTMLElement>('th')!.click();
    settleFrames();
    expect([body(1).scrollTop, body(2).scrollLeft]).toEqual([120, 45]);
    t.wb.edit('other', () => { t.wb.sheets[0].setDashboard({ ...newDashboard(), tiles: [SLICER] }); });
    t.view.show(t.wb.sheets[0]);
    settleFrames();
    expect(body(1).scrollTop).toBe(0);
  });
});

describe('a chart tile\'s menu', () => {
  it('opens its submenus where it was opened itself', () => {
    const t = dash();
    const chart = chartFromRange(t.wb.sheets[0], { r1: 0, c1: 0, r2: 3, c2: 1 }, 'column');
    const tile: ChartTile = { id: 9, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart: chart as ChartTile['chart'] };
    t.wb.edit('chart', () => t.board.setDashboard({ ...newDashboard(), tiles: [tile] }));
    t.view.show(t.board);
    settleFrames();
    t.view.pick(9);
    t.priv.dashUi.contextMenu(320, 210);
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Legend ▸')!.click();
    const menu = [...document.querySelectorAll('button')].find((b) => b.textContent!.trim().endsWith('Bottom') && !b.closest('[hidden]'))!.closest<HTMLElement>('[style*="left"]')!;
    expect([menu.style.left, menu.style.top]).toEqual(['320px', '210px']);
  });
});
