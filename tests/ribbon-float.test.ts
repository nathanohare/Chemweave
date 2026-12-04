// @vitest-environment jsdom
//
// Floatable Canvas ribbon groups: unified per-group command lists (`ribbonSize: 'large' | 'small' | 'hidden'`),
// 4-cell-wide icon-only grid sizing with automatic 24-cell splitting, recall chips on the ribbon,
// and flush edge docking / collapsing.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CANVAS_TABS,
   CanvasRibbon,
  FLOAT_GRID_COLS,
  MAX_FLOAT_CELLS,
  allGroupCommands,
  buttonsOf,
  groupKey,
  splitGroupCommands,
  type GroupFloatCell,
} from '../src/ui/canvas-ribbon';
import { RibbonFloatManager, parseFloatedGroups } from '../src/ui/ribbon-float';

describe('unified per-group command lists and 4-cell grid splitting', () => {
  it('uses 4-cell-wide rows and a 24-cell maximum per floated toolbox', () => {
    expect(FLOAT_GRID_COLS).toBe(4);
    expect(MAX_FLOAT_CELLS).toBe(24);
  });

  it('includes ribbon-hidden commands when Home ▸ Clean Up or Home ▸ Font floats, while keeping the ribbon slim', () => {
    const home = CANVAS_TABS.find((t) => t.id === 'home')!;
    const cleanUp = home.groups.find((g) => g.name === 'Clean Up')!;
    const ribbonCmds = buttonsOf(cleanUp).flatMap((b) => ('cmd' in b ? [b.cmd] : []));
    expect(ribbonCmds).toEqual(['smart-clean', 'number-compounds']);
    const floatedCmds = allGroupCommands(cleanUp).map((c) => c.id);
    expect(floatedCmds).toEqual(['smart-clean', 'number-compounds', 'clean-up', 'clean-up-reaction']);

    const font = home.groups.find((g) => g.name === 'Font')!;
    const floatedFontIds = allGroupCommands(font).map((c) => c.id);
    // includes slim ribbon essentials AND Font-dialog commands (strike, charges, stereo, grow, shrink)
    for (const id of ['bold', 'italic', 'underline', 'strike', 'sub', 'sup', 'formula', 'charges', 'stereo', 'grow', 'shrink', 'clear']) {
      expect(floatedFontIds).toContain(id);
    }
  });

  it('splits groups with more than 24 commands into numbered 24-cell companion toolboxes', () => {
    const makeCells = (n: number): GroupFloatCell[] =>
      Array.from({ length: n }, (_, i) => ({ kind: 'cmd', id: `cmd-${i}`, label: `Command ${i}` }));

    expect(splitGroupCommands('Align', makeCells(11))).toEqual([
      { index: 0, title: 'Align', cells: makeCells(11) },
    ]);

    const split = splitGroupCommands('Templates', makeCells(30));
    expect(split).toHaveLength(2);
    expect(split[0]!.title).toBe('Templates');
    expect(split[0]!.cells).toHaveLength(24);
    expect(split[1]!.title).toBe('Templates (2)');
    expect(split[1]!.cells).toHaveLength(6);
  });

  it('parses persisted floated group state safely', () => {
    const parsed = parseFloatedGroups({
      'home:font': { dock: 'float', x: 120.4, y: 95.8 },
      'arrange:align': { dock: 'left', x: 0, y: 90, collapsed: true },
      'bad key!': { dock: 'float', x: 0, y: 0 },
    });
    expect([...parsed.keys()]).toEqual(['home:font', 'arrange:align']);
    expect(parsed.get('home:font')).toEqual({ dock: 'float', x: 120, y: 96 });
    expect(parsed.get('arrange:align')).toEqual({ dock: 'left', x: 0, y: 90, collapsed: true });
  });
});

describe('RibbonFloatManager undocking, docking, collapsing, and returning to the ribbon', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `
      <div id="sheet-ribbon"></div>
      <div id="dock-top" class="dock dock-h"></div>
      <div id="dock-left" class="dock dock-v"></div>
      <div id="work"></div>
      <div id="dock-right" class="dock dock-v"></div>
      <div id="dock-bottom" class="dock dock-h"></div>
    `;
  });

  it('floats a group via its ↗ button into a 4-cell icon-only toolbox, leaves a recall chip, docks & collapses, and returns cleanly', () => {
    const ranCmds: string[] = [];
    const ranFmts: string[] = [];
    let mgr!: RibbonFloatManager;

    const ribbon = new CanvasRibbon({
      command: (c) => ranCmds.push(c),
      pickTool: () => {},
      hasTool: () => true,
      icon: (it) => `<svg data-ic="${'cmd' in it ? it.cmd : it.tool}"></svg>`,
      textGroups: () => {},
      pasteMenu: () => {},
      floatGroup: (k, at) => mgr.floatGroup(k, at),
      returnGroup: (k) => mgr.returnGroup(k),
      groupMenu: (k, name, x, y) => mgr.openRibbonGroupMenu(k, name, x, y),
    }, document.getElementById('sheet-ribbon')!);

    mgr = new RibbonFloatManager({
      ribbonEl: () => ribbon.el,
      work: () => document.getElementById('work')!,
      command: (c) => ranCmds.push(c),
      pickTool: () => {},
      hasTool: () => true,
      icon: (it) => `<svg data-ic="${'cmd' in it ? it.cmd : it.tool}"></svg>`,
      runFormat: (id) => ranFmts.push(id),
      isFormatActive: (id) => id === 'bold',
      syncRibbon: (floated) => ribbon.setFloatedGroups(floated),
    });

    const fontKey = groupKey('home', 'Font');
    const fontGroup = ribbon.el.querySelector<HTMLElement>(`.rb-group[data-rg-key="${fontKey}"]`)!;
    const popBtn = fontGroup.querySelector<HTMLButtonElement>(':scope > .rb-popout-btn')!;
    popBtn.click();

    // Ribbon slot swaps to its recall chip
    expect(mgr.isFloated(fontKey)).toBe(true);
    expect(fontGroup.classList.contains('rb-is-floated')).toBe(true);
    const recall = fontGroup.querySelector<HTMLButtonElement>(':scope > .rb-recall-chip')!;
    expect(recall.hidden).toBe(false);

    // 4-cell-wide icon-only toolbox is mounted in #work
    const box = document.querySelector<HTMLElement>(`#work > .rg-toolbox[data-rg-box="${fontKey}"]`)!;
    expect(box).not.toBeNull();
    expect(box.classList.contains('floating')).toBe(true);
    const body = box.querySelector<HTMLElement>(':scope > .rg-cells')!;
    expect(body.style.getPropertyValue('--rg-cols')).toBe('4');
    const cells = [...body.querySelectorAll<HTMLButtonElement>(':scope > .rg-cell')];
    expect(cells.length).toBe(12);

    // Bold reflects active formatting state and runs format on click
    const boldBtn = body.querySelector<HTMLButtonElement>('button[data-rg-fmt="bold"]')!;
    expect(boldBtn.getAttribute('aria-pressed')).toBe('true');
    boldBtn.click();
    expect(ranFmts).toEqual(['bold']);

    // Collapse toggles .collapsed on the toolbox
    box.querySelector<HTMLButtonElement>(':scope > .tb-head > .tb-fold')!.click();
    expect(box.classList.contains('collapsed')).toBe(true);

    // Clicking the ribbon recall chip returns the group to the ribbon
    recall.click();
    expect(mgr.isFloated(fontKey)).toBe(false);
    expect(fontGroup.classList.contains('rb-is-floated')).toBe(false);
    expect(recall.hidden).toBe(true);
    expect(document.querySelector(`.rg-toolbox[data-rg-box="${fontKey}"]`)).toBeNull();

    // Floating two groups and docking both to #dock-left stacks both in #dock-left
    mgr.floatGroup('arrange:align');
    mgr.floatGroup('arrange:rotate');
    const seeded = parseFloatedGroups({
      'arrange:align': { dock: 'left', x: 0, y: 90 },
      'arrange:rotate': { dock: 'left', x: 0, y: 220, collapsed: true },
    });
    const dockedMgr = new RibbonFloatManager({
      ribbonEl: () => ribbon.el,
      work: () => document.getElementById('work')!,
      command: (c) => ranCmds.push(c),
      pickTool: () => {},
      hasTool: () => true,
      icon: (it) => `<svg data-ic="${'cmd' in it ? it.cmd : it.tool}"></svg>`,
      runFormat: (id) => ranFmts.push(id),
      syncRibbon: (floated) => ribbon.setFloatedGroups(floated),
    }, seeded);
    const leftDockKids = [...document.querySelectorAll<HTMLElement>('#dock-left > .rg-toolbox')];
    expect(leftDockKids.map((el) => el.dataset.rgBox)).toEqual(['arrange:align', 'arrange:rotate']);
    expect(leftDockKids[0]!.classList.contains('vertical')).toBe(true);
    expect(leftDockKids[1]!.classList.contains('collapsed')).toBe(true);

    // Return via the floated box's ↙ Return to Ribbon button
    leftDockKids[0]!.querySelector<HTMLButtonElement>(':scope > .tb-head > .tb-dock-ribbon')!.click();
    expect(dockedMgr.isFloated('arrange:align')).toBe(false);
    expect(dockedMgr.isFloated('arrange:rotate')).toBe(true);

    dockedMgr.resetAll();
    expect(dockedMgr.floatedKeys.size).toBe(0);
  });
});
