// @vitest-environment jsdom
//
// Batch 1307: a command's button looked for in one way (src/ui/command-button.ts), so the copies
// Customize the Ribbon puts in groups of your own (data-own-cmd) are never missed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUICK_ACCESS_FROM, buttonFor, commandAt, onDropArrow, setCommandTip, under } from '../src/ui/command-button';
import { applyRibbon, parseRibbons, readRibbons } from '../src/ui/ribbon-custom';

const laidOut = (el: HTMLElement, left = 0, bottom = 0) => {
  Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });
  el.getBoundingClientRect = () => ({ left, bottom, top: bottom - 20, right: left + 40, width: 40, height: 20, x: left, y: bottom - 20, toJSON() {} });
};
const run = vi.fn();
/** The Presentation ribbon with Align Center on a tab that isn't showing, and a copy of it in a group of your own. */
function ribbon(): { own: HTMLElement; copy: HTMLElement } {
  document.body.innerHTML = '<header><div class="menu"><button data-cmd="align-hcenter">Align Center</button></div></header>'
    + '<div id="ribbon" class="ribbon"><div class="rb-tabs"><button data-sl-tab="home">Home</button><button data-sl-tab="arrange">Arrange</button></div>'
    + '<div class="rb-panel" data-sl-panel="home"></div>'
    + '<div class="rb-panel" data-sl-panel="arrange" hidden><div class="rb-group"><div class="rb-row"><button data-cmd="align-hcenter" title="Align Center">C<span class="cr-drop">▾</span></button></div><div class="rb-label">Arrange</div></div></div></div>';
  const p = parseRibbons({ slides: { own: { mine: { title: 'Mine', items: ['cmd:align-hcenter'] } }, groups: { home: ['own:mine'], arrange: ['g:arrange'] } } }).slides;
  const [info] = readRibbons(['slides']);
  applyRibbon(info, p, { run });
  const copy = document.querySelector<HTMLElement>('.rb-own [data-own-cmd="align-hcenter"]')!;
  laidOut(copy, 300, 90);
  return { own: document.querySelector<HTMLElement>('#ribbon [data-cmd="align-hcenter"]')!, copy };
}
beforeEach(() => { run.mockClear(); });
afterEach(() => { document.body.replaceChildren(); });

describe('a ribbon button copied into a group of your own', () => {
  it('opens its options from its ▾ rather than running the command', () => {
    const { copy } = ribbon();
    const open = vi.fn(() => true);
    onDropArrow('.ribbon:not(#canvas-ribbon) [data-cmd], .ribbon [data-own-cmd]', open);
    copy.querySelector<HTMLElement>('.cr-drop')!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe('align-hcenter');
    expect((open.mock.calls[0][1] as DOMRect).left).toBe(300);
    expect(run).not.toHaveBeenCalled();
    // (the button itself still runs it)
    copy.click();
    expect(run).toHaveBeenCalledWith('align-hcenter');
  });

  it('has its menu open under it, not at a fixed place or under a button that isn’t showing', () => {
    const { copy } = ribbon();
    copy.click();
    expect(buttonFor('align-hcenter')).toBe(copy);
    expect(under('align-hcenter', undefined, { gap: 2 })).toEqual({ left: 300, bottom: 92 });
    // (nothing showing: the fixed place)
    expect(under('section-menu')).toEqual({ left: 200, bottom: 120 });
  });

  it('is known by its command for the preview and the right-click menu', () => {
    const { copy } = ribbon();
    const inside = copy.querySelector('.cr-drop')!;
    expect(commandAt(inside)?.cmd).toBe('align-hcenter');
    expect(commandAt(inside, QUICK_ACCESS_FROM)).toEqual({ button: copy, cmd: 'align-hcenter' });
    expect(commandAt(document.body)).toBeNull();
  });

  it('gets a new tip when its button does', () => {
    const { own, copy } = ribbon();
    setCommandTip('align-hcenter', 'Align Center (focal points)');
    expect(own.title).toBe('Align Center (focal points)');
    expect(copy.title).toBe('Align Center (focal points)');
    // (a menu's item keeps its own words)
    expect(document.querySelector<HTMLElement>('header [data-cmd]')!.title).toBe('');
  });

  it('a menu item is not taken for the place to open under: its menu closes', () => {
    const { copy } = ribbon();
    const item = document.querySelector<HTMLElement>('header [data-cmd]')!;
    laidOut(item, 10, 40);
    item.click();
    expect(buttonFor('align-hcenter')).toBe(copy);
  });
});

describe('a Spreadsheet button copied into a group of your own', () => {
  it('has its menu open under it when the ribbon’s own is on a tab that isn’t showing', () => {
    // (as Insert and Delete Cells: before, the menu opened at the window's corner)
    document.body.innerHTML = '<div class="ribbon"><div hidden><button data-sh="insert">Insert</button></div><div class="rb-own"><button data-sh="insert">Insert</button></div></div>';
    const copy = document.querySelector<HTMLElement>('.rb-own button')!;
    laidOut(copy, 150, 80);
    copy.click();
    expect(under('insert', { left: 1, bottom: 1 }, { kind: 'sh', gap: 2 })).toEqual({ left: 150, bottom: 82 });
  });
});
