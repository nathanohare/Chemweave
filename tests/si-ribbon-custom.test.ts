// @vitest-environment jsdom
//
// View ▸ Ribbon ▸ Customize the Ribbon and the gear for SI Project mode's ribbon, as for the other
// modes' (the maintainer's request, 2026-12-01): its tabs and groups read, laid out with your
// changes, and its buttons copied into groups of your own, where they run as on the ribbon.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyRibbon, findItem, itemKey, ITEM_PATTERNS, parseRibbons, readRibbons } from '../src/ui/ribbon-custom';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; document.body.replaceChildren(); });

const ribbon = (): HTMLElement => document.querySelector<HTMLElement>('#si-ribbon')!;
const button = (sel: string): HTMLElement => ribbon().querySelector<HTMLElement>(sel)!;
const noHooks = { run: () => {} };

describe('the SI ribbon in Customize the Ribbon', () => {
  it('is read with its tabs, contextual ones too, and its groups', () => {
    makeMode();
    const [si] = readRibbons(['si']);
    expect(si.id).toBe('si');
    expect(si.title).toBe('SI Project');
    const tabs = si.plan.tabs.map((t) => t.key);
    expect(tabs.slice(0, 7)).toEqual(['home', 'project', 'insert', 'layout', 'references', 'review', 'view']);
    expect(tabs).toContain('cover');
    expect(si.plan.tabs.find((t) => t.key === 'home')!.groups.length).toBeGreaterThan(2);
    // (the other ribbons are not in this page: only the SI one is read)
    expect(readRibbons().map((r) => r.id)).toEqual(['si']);
  });

  it('names each SI button by its command, with its argument where buttons share one', () => {
    makeMode();
    expect(itemKey(button('[data-si="live-preview"]'))).toBe('si:live-preview');
    expect(itemKey(button('[data-si-para="page-break"]'))).toBe('si-para:page-break');
    expect(itemKey(button('[data-si-scheme="align"][data-arg="right"]'))).toBe('si-scheme:align@right');
    expect(itemKey(button('[data-si-scheme="align"][data-arg=""]'))).toBe('si-scheme:align');
    expect(itemKey(button('[data-si-paint]'))).toBe('si-paint:_');
    // (a tab is not a command)
    expect(itemKey(button('[data-si-tab="home"]'))).toBe('');
    // and each key finds its own button again
    for (const k of ['si-scheme:align@right', 'si-scheme:align', 'si-paint:_', 'si:live-preview']) expect(itemKey(findItem(ribbon(), k)!)).toBe(k);
    expect(findItem(ribbon(), 'si:no-such-command')).toBeUndefined();
  });

  it('accepts every kind of command it reads, in both patterns', () => {
    for (const k of ITEM_PATTERNS.kinds) {
      expect(ITEM_PATTERNS.item.test(`${k}:x`), k).toBe(true);
      expect(ITEM_PATTERNS.groupItem.test(`g:font ${k}:x`), k).toBe(true);
    }
    expect(ITEM_PATTERNS.item.test('si-tab:home')).toBe(false);
  });

  it('keeps saved SI layouts, and only commands that make sense', () => {
    const r = parseRibbons({ si: {
      tabs: ['view', 'home'], hiddenTabs: ['review'],
      own: { abc: { title: 'Mine', items: ['si:live-preview', 'si-scheme:align@left', 'si-paint:_', 'si-tab:home', 'si-evil:<x>', 'cmd:save'] } },
      hiddenItems: ['g:clipboard si:paste', 'g:clipboard si-nope:x'],
    } });
    expect(r.si).toEqual({
      tabs: ['view', 'home'], hiddenTabs: ['review'],
      own: { abc: { title: 'Mine', items: ['si:live-preview', 'si-scheme:align@left', 'si-paint:_', 'cmd:save'] } },
      hiddenItems: ['g:clipboard si:paste'],
    });
  });

  it('lays the SI ribbon out with your changes, and a copied button runs as the ribbon\'s own', async () => {
    const proj = await openProject();
    const mode = makeMode();
    show(mode, tabOf(proj.p));
    await tick(30);
    const [si] = readRibbons(['si']);
    const home = si.plan.tabs.find((t) => t.key === 'home')!;
    applyRibbon(si, {
      tabs: ['view'], hiddenTabs: ['review'], tabNames: { home: 'Start' }, hiddenGroups: [home.groups[0]],
      groups: { home: [...home.groups, 'own:mine'] }, own: { mine: { title: 'Mine', items: ['si:live-preview', 'si-scheme:align@right'] } },
    }, noHooks);
    const strip = [...ribbon().querySelectorAll<HTMLElement>('.rb-tablist [data-si-tab]')];
    expect(strip[0].dataset.siTab).toBe('view');
    expect(button('[data-si-tab="home"]').textContent).toBe('Start');
    expect(button('[data-si-tab="review"]').classList.contains('rb-user-hidden')).toBe(true);
    expect(si.groups.get(home.groups[0])!.el.classList.contains('rb-user-hidden')).toBe(true);
    // (the "i" about SI Project mode stays at the end of the tab row)
    expect(ribbon().querySelector('.rb-tabs')!.lastElementChild!.classList.contains('si-mode-info')).toBe(true);
    const own = ribbon().querySelector<HTMLElement>('[data-si-panel="home"] .rb-own')!;
    expect(own.querySelector('.rb-label')!.textContent).toBe('Mine');
    const copy = own.querySelector<HTMLElement>('[data-si="live-preview"]')!;
    expect(own.querySelector('[data-si-scheme="align"][data-arg="right"]')).not.toBeNull();
    // the copy runs Live Preview, as the ribbon's own button does
    const pane = document.querySelector('#si-pane')!;
    const before = pane.classList.contains('si-live-off');
    copy.click();
    await tick(10);
    expect(pane.classList.contains('si-live-off')).toBe(!before);
    // and as it came again
    applyRibbon(si, {}, noHooks);
    expect(ribbon().querySelector('.rb-own')).toBeNull();
    expect(button('[data-si-tab="home"]').textContent).toBe('Home');
    expect(button('[data-si-tab="review"]').classList.contains('rb-user-hidden')).toBe(false);
  });

  it('keeps a copy\'s pressed and grayed state in step with the ribbon\'s own button', async () => {
    const proj = await openProject();
    const mode = makeMode();
    show(mode, tabOf(proj.p));
    await tick(30);
    const [si] = readRibbons(['si']);
    // (a group of your own on Insert, before View and Home in the page, so the copy comes first there)
    applyRibbon(si, { groups: { insert: ['own:mine'] }, own: { mine: { title: 'Mine', items: ['si:nav-pane', 'si:show-marks'] } } }, noHooks);
    const own = ribbon().querySelector<HTMLElement>('[data-si-panel="insert"] .rb-own')!;
    const copies = (cmd: string) => [...ribbon().querySelectorAll<HTMLButtonElement>(`[data-si="${cmd}"]`)];
    expect(copies('nav-pane')).toHaveLength(2);
    own.querySelector<HTMLElement>('[data-si="nav-pane"]')!.click();
    await tick(10);
    // both show the Navigation Pane as it is now
    expect(copies('nav-pane').map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    // and Show/Hide ¶ is grayed in both while the Live Preview is off (the helpers start with it off)
    expect(copies('show-marks').map((b) => b.disabled)).toEqual([true, true]);
  });

  it('does not bring a tab you hid forward: the first tab showing comes instead', async () => {
    const proj = await openProject();
    const mode = makeMode();
    const tab = tabOf(proj.p);
    tab.sheetState = { pick: { kind: 'project' } };
    show(mode, tab);
    await tick(60);
    const [si] = readRibbons(['si']);
    applyRibbon(si, { hiddenTabs: ['home'] }, noHooks);
    // the Cover Page tab, opened and then left: Home would come back, but it is hidden
    document.querySelector<HTMLInputElement>('.si-front-cover input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    button('[data-si-tab="cover"]').click();
    const toc = [...document.querySelectorAll<HTMLElement>('.si-front .si-card')][1]!.querySelector('input')!;
    toc.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(button('[data-si-tab="home"]').getAttribute('aria-selected')).toBe('false');
    expect(button('[data-si-tab="project"]').getAttribute('aria-selected')).toBe('true');
    expect(ribbon().querySelector<HTMLElement>('[data-si-panel="project"]')!.hidden).toBe(false);
  });
});

describe('Customize the Ribbon in the View menu', () => {
  it('is offered in SI Project mode too', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
    const item = /<button data-modes="([^"]*)"[^>]*data-cmd="customize-ribbon"/.exec(html)!;
    expect(item[1].split(' ')).toContain('si');
  });
});
