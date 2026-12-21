// @vitest-environment jsdom
//
// Batch 1307, copies of ribbon buttons in groups of your own, tested through the app's own code: the
// parts of src/main.ts that open a button's options, preview a layout, make its tip and its
// right-click menu are run here as they are written, on a ribbon with a copy. (They use nothing by
// a fixed list: whatever src/ui/command-button.ts has is handed to them, so the test also runs on
// code without that file.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cmdSel } from '../src/ui/escape';
import { applyRibbon, parseRibbons, readRibbons } from '../src/ui/ribbon-custom';
import { rig, stubBrowser } from './review-batch12-harness';

const shared = import.meta.glob<Record<string, unknown>>('../src/ui/command-button.ts');
const found = await Promise.all(Object.values(shared).map((load) => load()));

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** Run the code of src/main.ts from `first` up to `last`, with stand-ins for what it uses; gives `result`. */
function run(first: string, last: string, deps: Record<string, unknown>, result = 'undefined', wrap: [string, string] = ['', '']): unknown {
  const i = main.indexOf(first), j = main.indexOf(last, i + first.length);
  expect(i >= 0 && j > i, first).toBe(true);
  const js = ts.transpileModule(wrap[0] + main.slice(i, j) + wrap[1], { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const all: Record<string, unknown> = { cmdSel, ...Object.assign({}, ...found), ...deps };
  return new Function(...Object.keys(all), `${js}\nreturn ${result};`)(...Object.values(all));
}

const laidOut = (el: HTMLElement, left: number, bottom: number) => {
  Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });
  el.getBoundingClientRect = () => ({ left, bottom, top: bottom - 20, right: left + 40, width: 40, height: 20, x: left, y: bottom - 20, toJSON() {} });
};
const ran = vi.fn();
/** The Presentation ribbon with `cmd` on a tab that isn't showing, and a copy of it, at 300, 90, in a group of your own. */
function copyOf(cmd: string): HTMLElement {
  document.body.innerHTML = '<div id="ribbon" class="ribbon"><div class="rb-tabs"><button data-sl-tab="home">Home</button><button data-sl-tab="arrange">Arrange</button></div>'
    + '<div class="rb-panel" data-sl-panel="home"></div>'
    + `<div class="rb-panel" data-sl-panel="arrange" hidden><div class="rb-group"><div class="rb-row"><button data-cmd="${cmd}" title="The Command">C<span class="cr-drop">▾</span></button></div><div class="rb-label">Arrange</div></div></div></div>`;
  const p = parseRibbons({ slides: { own: { mine: { title: 'Mine', items: [`cmd:${cmd}`] } }, groups: { home: ['own:mine'], arrange: ['g:arrange'] } } }).slides;
  applyRibbon(readRibbons(['slides'])[0], p, { run: ran });
  const copy = document.querySelector<HTMLElement>(`.rb-own [data-own-cmd="${cmd}"]`)!;
  laidOut(copy, 300, 90);
  return copy;
}

beforeEach(() => { ran.mockClear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a copy of a ribbon button, in the app’s own code', () => {
  it('opens its options from its ▾, and runs its command from the rest of it', () => {
    const copy = copyOf('align-hcenter');
    const alignMenu = vi.fn(), distributeMenu = vi.fn();
    const optionsMenu = run('function optionsMenu(', '/** The Align Center and Middle buttons', { alignMenu, distributeMenu }, 'optionsMenu');
    run("for (const b of document.querySelectorAll<HTMLElement>(['distribute-h'", '/**\n * Show Reaction Roles', { optionsMenu });
    copy.querySelector<HTMLElement>('.cr-drop')!.click();
    expect(alignMenu).toHaveBeenCalledTimes(1);
    expect((alignMenu.mock.calls[0][0] as DOMRect).left).toBe(300);
    expect(ran).not.toHaveBeenCalled();
    copy.click();
    expect(ran).toHaveBeenCalledWith('align-hcenter');
    // (another command whose button has a ▾ isn't given the Distribute menu: it runs)
    ran.mockClear();
    copyOf('arrange-row').querySelector<HTMLElement>('.cr-drop')!.click();
    expect(distributeMenu).not.toHaveBeenCalled();
    expect(ran).toHaveBeenCalledWith('arrange-row');
    copyOf('distribute-v').querySelector<HTMLElement>('.cr-drop')!.click();
    expect(distributeMenu).toHaveBeenCalledTimes(1);
  });

  for (const [cmd, next] of [['shape-fill-menu', 'section-menu'], ['section-menu', 'view-normal']]) it(`has the menu of ${cmd} open under it`, () => {
    const copy = copyOf(cmd);
    const showContextMenu = vi.fn();
    const list = run(`  '${cmd}': () => {`, `  '${next}': `, { showContextMenu, deckNow: () => null, sectionItems: () => [], command: () => {}, commandKey: () => undefined }, 'list', ['const list = {\n', '};']) as Record<string, () => void>;
    copy.click();
    list[cmd]();
    expect(showContextMenu.mock.calls[0].slice(0, 2)).toEqual([300, 92]);
  });

  it('shows the layout preview when pointed at', () => {
    const copy = copyOf('align-hcenter');
    const previewLayout = vi.fn();
    run('const LAYOUT_PREVIEWS = ', '/** The Distribute buttons', { focalPrefs: { align: 'auto', distribute: 'auto' }, ws: { active: { mode: 'slides' } }, editor: { previewLayout } });
    copy.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(previewLayout).toHaveBeenCalledWith('align-hcenter-auto');
  });

  it('has the Quick Access Toolbar’s menu on a right-click', () => {
    const copy = copyOf('align-hcenter');
    const showContextMenu = vi.fn(), menuFor = vi.fn(() => []);
    run('// right-click a menu item, or a ribbon button that runs a menu command,', '// ------', { quickBar: { menuFor, run: () => {} }, showContextMenu });
    copy.dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
    expect(menuFor).toHaveBeenCalledWith('align-hcenter');
    expect(showContextMenu).toHaveBeenCalled();
  });

  it('gets the new tip when what Align Center lines up by is changed', () => {
    const copy = copyOf('align-hcenter');
    (run('function refreshAlignTips(', '\n/** What the Distribute buttons', { focalPrefs: { align: 'focal' } }, 'refreshAlignTips') as () => void)();
    expect(copy.title).toMatch(/^Align Center \(focal points/);
  });
});

describe('Insert and Delete Cells with the ribbon’s own button on a tab that isn’t showing', () => {
  it('open their menus under the copy in a group of your own', () => {
    stubBrowser();
    const { mode, priv } = rig();
    for (const [cmd, menu] of [['insert', 'insertMenu'], ['delete', 'deleteMenu']]) {
      const own = priv.ribbon.querySelector(`[data-sh="${cmd}"]`) as HTMLElement;
      const copy = own.cloneNode(true) as HTMLElement;
      priv.ribbon.append(copy);
      laidOut(copy, 150, 80);
      const opened = vi.spyOn(mode as never, menu as never).mockImplementation((() => {}) as never);
      priv[`${cmd}Cells`]();
      expect(opened).toHaveBeenCalledWith(150, 82);
    }
  });
});
