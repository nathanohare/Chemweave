// @vitest-environment jsdom
//
// App shell lows (coordinators #1750 and #1833): the AI settings page, palettes in a settings file,
// the shortcut chooser, the Customize windows, key names on a Mac, links, pasted HTML and the library.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { exportText, importSettings, parseSettings } from '../src/settings';
import { PALETTE_MAX, PALETTES_MAX } from '../src/palettes';
import { keyBoard, rowAction } from '../src/ui/key-board';
import { askCrystal } from '../src/ui/crystal-dialog';
import { ToolboxEditor } from '../src/ui/toolbox-editor';
import { defaultToolboxes, withGrid, type ToolboxState } from '../src/ui/toolboxes';
import { gridItems } from '../src/ui/toolbox-grid';
import { RibbonEditor } from '../src/ui/ribbon-editor';
import { readRibbons } from '../src/ui/ribbon-custom';
import { grammarIssues } from '../src/text/grammar';
import { querySmarts } from '../src/chem/props';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import { htmlToRich } from '../src/text/html';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import type { HolderPanelContext } from '../src/ui/references-dialog';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { DiskFolder, MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const change = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.scrollIntoView ??= () => {};
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };
});
afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('AI and Online', () => {
  const field = (name: string) => document.querySelector<HTMLInputElement>(`dialog.ask [data-field=${name}] input, dialog.ask [data-field=${name}] select`)!;
  const said = () => [...document.querySelectorAll<HTMLElement>('dialog.ask')].map((d) => d.textContent).join(' ');

  it('says whether a key is saved for the service chosen', async () => {
    vi.spyOn(ai, 'hasAiKey').mockImplementation(async (p) => p.provider === 'anthropic');
    void aiSettingsDialog({ ...ai.DEFAULT_AI, provider: 'anthropic' }, () => {});
    await vi.waitFor(() => expect(field('key')).toBeTruthy());
    expect(field('key').placeholder).toMatch(/^Saved/);
    change(field('provider'), 'openai');
    await tick();
    expect(field('key').placeholder).toBe('Paste your key');
    change(field('provider'), 'anthropic');
    await tick();
    expect(field('key').placeholder).toMatch(/^Saved/);
    // (another field changed before the answer comes: the answer still counts)
    change(field('provider'), 'openai');
    change(field('model'), 'example-model');
    await tick();
    expect(field('key').placeholder).toBe('Paste your key');
  });

  it.each([[false], [true]])('asks about a key for another address only when Other has one (%s)', async (other) => {
    vi.spyOn(ai, 'hasAiKey').mockImplementation(async (p) => p.provider === 'anthropic');
    vi.spyOn(ai, 'hasOtherKey').mockResolvedValue(other);
    vi.spyOn(ai, 'aiModels').mockResolvedValue(['example-model']);
    const save = vi.fn();
    void aiSettingsDialog({ ...ai.DEFAULT_AI, provider: 'anthropic' }, save);
    await vi.waitFor(() => expect(field('key')).toBeTruthy());
    change(field('provider'), 'compatible');
    change(field('model'), 'example-model');
    change(field('base'), 'http://localhost:11434/v1');
    document.querySelector('dialog.ask form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(said()).toMatch(other ? /for another address/ : /Linked:/));
    expect(save).toHaveBeenCalledTimes(other ? 0 : 1);
  });

  it('finds a key kept for Other whatever its address', async () => {
    expect(await ai.hasOtherKey()).toBe(false);
    await ai.setAiKey({ ...ai.DEFAULT_AI, provider: 'compatible', base: 'https://example.com/v1' }, 'k');
    expect(await ai.hasOtherKey()).toBe(true);
    await ai.setAiKey({ ...ai.DEFAULT_AI, provider: 'compatible', base: '' }, '');
    expect(await ai.hasOtherKey()).toBe(false);
  });
});

it('Import Settings says which palettes and colors there was no room for', () => {
  const file = (palettes: unknown) => JSON.stringify({ ...JSON.parse(exportText(parseSettings(null))), palettes });
  const colors = (n: number) => Array.from({ length: n }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`);
  expect(importSettings(file([{ name: 'Example', colors: colors(PALETTE_MAX) }]), parseSettings(null))!.cut).toBeUndefined();
  const many = importSettings(file([{ name: 'Long', colors: colors(PALETTE_MAX + 1) }, ...Array(PALETTES_MAX).fill({ name: 'Example', colors: [] })]), parseSettings(null))!;
  expect(many.cut).toMatch(/first 20 palettes.*file has 21.*1 palette had more than 24 colors/);
  expect(many.settings.palettes).toHaveLength(PALETTES_MAX);
});

it('the shortcut chooser: a list drawn under a mouse at rest leaves the row Enter takes', () => {
  const root = keyBoard({ mac: false, bind: () => {} });
  document.body.append(root);
  root.querySelector<HTMLButtonElement>('.kb-key[data-chord]')!.click();
  const rows = () => [...root.querySelectorAll<HTMLElement>('.kb-remap-item')];
  const active = () => rows().findIndex((r) => r.classList.contains('kb-active'));
  const mouse = (row: HTMLElement, x: number) => {
    row.dispatchEvent(new MouseEvent('mouseenter'));
    row.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, screenX: x, screenY: 5 }));
  };
  const first = active();
  mouse(rows()[3], 10);
  expect(active()).toBe(first);
  mouse(rows()[3], 10);
  expect(active()).toBe(first);
  // (stirred by a hand resting on it)
  mouse(rows()[3], 12);
  expect(active()).toBe(first);
  // (moved: now it is the one)
  mouse(rows()[4], 20);
  expect(active()).toBe(4);
  expect(rowAction(rows()[4])).toBeTruthy();
});

it('Crystal Structure: Place on Page works with a size out of range on the tab not showing, brought into range', async () => {
  const cif = `data_example
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.1 0.1 0.1
C2 C 0.25 0.1 0.1
`;
  const done = askCrystal(null, 14.4, { pickFile: async () => null, copy: async () => {}, file: { name: 'example.cif', text: cif } });
  const form = document.querySelector<HTMLFormElement>('dialog.crystal-dialog form')!;
  const w = form.querySelector<HTMLInputElement>('input[name=w]')!, h = form.querySelector<HTMLInputElement>('input[name=h]')!;
  // (a size begun and given up leaves the one there was, and one left out of range shows what is used)
  const was = h.value;
  h.value = '3';
  h.dispatchEvent(new Event('input', { bubbles: true }));
  change(h, '');
  expect(h.value).toBe(was);
  // (200 inches at most, the longest side a PDF page has: ISO 32000-1, Annex C.2)
  change(w, '99999');
  expect(w.value).toBe('14400');
  change(w, '20');
  expect(w.value).toBe('40');
  change(form.querySelector<HTMLInputElement>('input[name=labelSize]')!, '2');
  form.querySelector<HTMLButtonElement>('[data-tab="1"]')!.click();
  // (the browser's own check, which would only show its message on the box that is hidden, is off: jsdom checks as a browser does)
  form.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
  const got = await Promise.race([done, tick(200).then(() => 'stopped' as const)]);
  expect(got).toMatchObject({ kind: 'crystal', w: 40, crystal: { view: { labelSize: 4 } } });
});

describe('Customize Toolboxes: a click right after typing a grid size', () => {
  const keys = ['cmd:a', 'cmd:b', 'cmd:c'];
  function setUp(): () => ToolboxState {
    let st = withGrid(defaultToolboxes(), 'custom', { cols: 3, rows: 2, cells: [null, null, null, ...keys] });
    new ToolboxEditor({
      get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key.slice(4).toUpperCase() }),
      title: () => 'Custom Toolbox', given: () => [], palette: () => ({ title: 'Fly-out' }), flyGrid: () => ({ cols: 1, rows: 1, cells: [null] }), newPlace: () => ({ x: 0, y: 0 }),
    }).open('custom');
    return () => st;
  }
  const board = () => document.querySelector<HTMLElement>('.tbe-board')!;
  /** The mouse goes down on a cell's button, the size typed is taken as the box loses the focus, and the mouse comes up. */
  const click = (sel: string, i: number, up: MouseEventInit = {}) => {
    const b = board().querySelector<HTMLElement>(`.tbe-cell[data-i="${i}"] ${sel}`)!;
    b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 50, clientY: 50 }));
    change(document.querySelector<HTMLInputElement>('.tbe [data-act=cols]')!, '4');
    expect(b.isConnected).toBe(false);
    board().dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 50, clientY: 50, ...up }));
  };
  it('on × takes that button out, wherever the new grid has it', () => {
    const st = setUp();
    click('.tbe-x', 4);
    expect(gridItems(st().grids!.custom).sort()).toEqual(['cmd:a', 'cmd:c']);
    expect(st().grids!.custom.cols).toBe(4);
  });
  it('on the corner mark makes that button a fly-out', () => {
    const st = setUp();
    click('.tbe-mk', 5);
    expect(gridItems(st().grids!.custom).filter((k) => k.startsWith('pal:'))).toHaveLength(1);
    expect(gridItems(st().grids!.custom)).not.toContain('cmd:c');
  });
  it('on the mark of a line between rows sets that line', () => {
    const st = setUp();
    const b = board().querySelector<HTMLElement>('.tbe-rule[data-r="1"]')!;
    b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 50, clientY: 50 }));
    change(document.querySelector<HTMLInputElement>('.tbe [data-act=cols]')!, '4');
    board().dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 50, clientY: 50 }));
    expect(st().grids!.custom.lines).toEqual([1]);
  });
  it('does nothing when the mouse is moved away first', () => {
    const st = setUp();
    click('.tbe-x', 4, { clientX: 90 });
    expect(gridItems(st().grids!.custom)).toHaveLength(3);
  });
});

it('Customize Toolboxes: a button dragged right after typing a grid size is the one taken out', () => {
  let st = withGrid(defaultToolboxes(), 'custom', { cols: 2, rows: 2, cells: ['cmd:a', 'cmd:b', 'cmd:c', 'cmd:d'] });
  new ToolboxEditor({
    get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key.slice(4).toUpperCase() }),
    title: () => 'Custom Toolbox', given: () => [], palette: () => ({ title: 'Fly-out' }), flyGrid: () => ({ cols: 1, rows: 1, cells: [null] }), newPlace: () => ({ x: 0, y: 0 }),
  }).open('custom');
  const pointer = (type: string, at: number) => Object.assign(new MouseEvent(type, { bubbles: true, clientX: at, clientY: at, button: 0, buttons: 1 }), { pointerId: 1, isPrimary: true, pointerType: 'mouse' });
  document.querySelector<HTMLElement>('.tbe-board .tbe-cell[data-i="3"]')!.dispatchEvent(pointer('pointerdown', 5));
  change(document.querySelector<HTMLInputElement>('.tbe [data-act=cols]')!, '3');
  window.dispatchEvent(pointer('pointermove', 400));
  window.dispatchEvent(pointer('pointerup', 400));
  expect(gridItems(st.grids!.custom).sort()).toEqual(['cmd:a', 'cmd:b', 'cmd:c']);
});

it('Customize the Ribbon keeps the keyboard in its window as it is drawn again', () => {
  document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button><button data-doc-tab="insert">Insert</button></div>'
    + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div>'
    + '<div class="rb-panel" data-doc-panel="insert"><div class="rb-group"><div class="rb-row"><button data-doc="table">Table</button></div><div class="rb-label">Tables</div></div></div></div>';
  let prefs: Record<string, { hiddenGroups?: string[] }> = {};
  new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p: typeof prefs) => { prefs = p; }, menus: () => [], jiggle: () => false } as never).open('doc');
  const d = document.querySelector<HTMLDialogElement>('dialog.rbe')!;
  const x = d.querySelector<HTMLElement>('.rbe-groups .tbe-x')!;
  x.focus();
  x.click();
  expect(prefs.doc.hiddenGroups).toHaveLength(1);
  expect(d.contains(document.activeElement)).toBe(true);
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  expect(prefs.doc?.hiddenGroups ?? []).toHaveLength(0);
  // (a tab chosen keeps the focus on its tile)
  const tab = d.querySelectorAll<HTMLElement>('.rbe-tab')[1];
  tab.focus();
  tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect((document.activeElement as HTMLElement).dataset.key).toBe(tab.dataset.key);
});

it('on a Mac, help and link tips made as the app runs name Cmd', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  vi.resetModules();
  const { infoIcon } = await import('../src/ui/info-tip');
  const { linkTip } = await import('../src/ui/links-ui');
  expect(infoIcon('Undo with Ctrl+Z.').getAttribute('aria-label')).toBe('Undo with Cmd+Z.');
  expect(linkTip('https://example.com/', true)).toMatch(/Cmd\+click/);
  vi.resetModules();
});

it('on a Mac, tool tips made after the start name Cmd as the pointer comes to them', async () => {
  // (loaded here: the rest of this file can then be run on code from before it)
  const where = '../src/ui/mac-keys';
  const { macKeys, watchMacTips } = await import(/* @vite-ignore */ where) as typeof import('../src/ui/mac-keys');
  document.body.innerHTML = '<div id="mac" title="Close (Ctrl+W)"><button title="Undo the last change (Ctrl+Z)" aria-label="Undo (Ctrl+Z)"></button></div><div id="pc"><button title="Undo (Ctrl+Z)"></button></div>';
  const mac = document.querySelector<HTMLElement>('#mac')!, pc = document.querySelector<HTMLElement>('#pc')!;
  watchMacTips(mac, true);
  watchMacTips(pc, false);
  for (const b of document.querySelectorAll('button')) b.dispatchEvent(new Event('pointerover', { bubbles: true }));
  expect(mac.querySelector('button')!.title).toBe('Undo the last change (Cmd+Z)');
  expect(mac.querySelector('button')!.getAttribute('aria-label')).toBe('Undo (Cmd+Z)');
  expect(mac.title).toBe('Close (Cmd+W)');
  expect(pc.querySelector('button')!.title).toBe('Undo (Ctrl+Z)');
  expect(macKeys('Ctrl+Z', false)).toBe('Ctrl+Z');
});

describe('long texts', () => {
  const ms = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
  it('the grammar check takes no time to speak of on tens of thousands of sentences', () => {
    expect(ms(() => grammarIssues('It was cold. A dog ran. it slept. '.repeat(20_000)))).toBeLessThan(3000);
  });
  it('and finds what it found before', () => {
    const found = (t: string) => grammarIssues(t).map((i) => i.message);
    expect(found('Compound A is here.')).toEqual([]);
    expect(found('A apple.')).toHaveLength(1);
    expect(found('It fell. “Yes.” A apple.')).toHaveLength(1);
    expect(found('One\nA apple.')).toHaveLength(1);
    expect(found('Ring A apple.')).toEqual([]);
    expect(found('It fell. it broke.')).toEqual(['A sentence starting with a small letter']);
    expect(found('About 1. solid was left in the U.S. army.')).toEqual([]);
  });
  it('a query of brackets never closed is read at once', () => {
    expect(ms(() => querySmarts('[CH'.repeat(60_000)))).toBeLessThan(1500);
  });
});

it('a link is followed without the invisible characters after it', async () => {
  const openHere = vi.fn(async () => true);
  setLinkHost({ goTo: () => false, flash: () => {}, openHere });
  await followLink('file:///C:/x.cdxml\u200b\u2060 ');
  expect(openHere).toHaveBeenCalledWith('C:/x.cdxml');
  // (what belongs to the name stays: the selector that makes a sign an emoji, a space alone at a file name's end)
  await followLink('file:///C:/⚠️​');
  expect(openHere).toHaveBeenLastCalledWith('C:/⚠️');
  await followLink('file:///C:/notes ');
  expect(openHere).toHaveBeenLastCalledWith('C:/notes ');
  await followLink(' #notes.cdxml ');
  expect(openHere.mock.lastCall![0]).toMatch(/ #notes\.cdxml $/);
});

describe('two of one style on pasted text', () => {
  const color = (style: string) => htmlToRich(`<p><span style="${style}">x</span></p>`)!.runs[0].color;
  it('the later one counts, or the important one, and one that is no color is passed over', () => {
    expect(color('color:#ff0000;color:#0000ff')).toBe('#0000ff');
    expect(color('color:#ff0000 !important;color:#0000ff')).toBe('#ff0000');
    expect(color('color:#ff0000;color:12')).toBe('#ff0000');
    const run = (style: string) => htmlToRich(`<p><span style="${style}">x</span></p>`)!.runs[0];
    expect(run('font-weight:bold;font-weight:heavy').bold).toBe(true);
    expect(run('text-decoration:underline;text-decoration:wrong').underline).toBe(true);
    const size = (style: string) => htmlToRich(`<p><span style="${style}">x</span></p>`, { keepFonts: true })!.runs[0].size;
    expect(size('font-size:12pt;font-size:wrong')).toBe(12);
    expect(size('font-size:12pt;font-size:12pxx')).toBe(12);
    // (a size of the text around it is a size all the same, though it is not worked out here)
    expect(size('font-size:12pt;font-size:1.5em')).toBeUndefined();
    expect(htmlToRich('<p><span style="font-weight:bold;font-weight:normal">x</span></p>')!.runs[0].bold).toBeFalsy();
  });
});

it('a ";" in quotes or brackets in a pasted style is part of the value', () => {
  const run = htmlToRich(`<p><span style="font-family:'a;color:#0000ff;b';color:#ff0000">x</span></p>`)!.runs[0];
  expect(run.color).toBe('#ff0000');
  const next = htmlToRich(`<p><span style="background:url(data:image/png;base64,AA);color:#ff0000">x</span></p>`)!.runs[0];
  expect(next.color).toBe('#ff0000');
});

describe('Sync with Zotero with a connection that can’t be read', () => {
  function start(): { write: ReturnType<typeof vi.fn>; flash: ReturnType<typeof vi.fn> } {
    const write = vi.fn(async () => {}), flash = vi.fn();
    const place = { where: 'here', read: async () => null, write: async () => {} } as unknown as LibraryPlace;
    const host = {
      files: () => [], flash: () => {}, zotero: { read: async () => { throw new Error('permission denied'); }, write },
      get: async (url: string) => (url.includes('/collections') ? '[]' : '[]'),
    } as unknown as LibraryRefsHost;
    const panel = libraryHolder(new Library(place, 0, 60_000), host).panel!({ picked: () => [], select: () => {}, refresh: () => {}, flash } as unknown as HolderPanelContext);
    [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Sync with Zotero…')!.click();
    return { write, flash };
  }
  const press = async (label: string) => {
    const b = () => [...document.querySelectorAll<HTMLButtonElement>('dialog.ask button')].find((x) => x.textContent === label);
    await vi.waitFor(() => expect(b()).toBeTruthy());
    b()!.click();
    document.querySelector('dialog.ask form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  };
  it('changes nothing on Cancel', async () => {
    const { write } = start();
    await vi.waitFor(() => expect(document.querySelector('dialog.ask')?.textContent).toMatch(/permission denied/));
    await press('Cancel');
    await tick(20);
    expect(document.querySelector('dialog.ask')).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
  it('can be disconnected', async () => {
    const { write } = start();
    await press('Enter Again');
    const off = await vi.waitFor(() => { const b = document.querySelector<HTMLInputElement>('dialog.ask [data-field=forget] input, dialog.ask input[data-field=forget]'); expect(b).toBeTruthy(); return b!; });
    off.checked = true;
    off.dispatchEvent(new Event('change', { bubbles: true }));
    await press('Sync');
    await vi.waitFor(() => expect(write).toHaveBeenCalledWith(null));
  });
  it('says so when it can\u2019t be disconnected', async () => {
    const { write, flash } = start();
    write.mockRejectedValueOnce(new Error('Permission denied.'));
    await press('Enter Again');
    const off = await vi.waitFor(() => { const b = document.querySelector<HTMLInputElement>('dialog.ask [data-field=forget] input'); expect(b).toBeTruthy(); return b!; });
    off.checked = true;
    off.dispatchEvent(new Event('change', { bubbles: true }));
    await press('Sync');
    await vi.waitFor(() => expect(flash).toHaveBeenCalledWith('Zotero could not be disconnected: Permission denied.', 12000));
  });
  it('can be entered again', async () => {
    start();
    await press('Enter Again');
    await vi.waitFor(() => expect(document.querySelector('dialog.ask [data-field=library]')).toBeTruthy());
  });
});

it('a link of characters that show as nothing is said to be empty', async () => {
  const flash = vi.fn();
  setLinkHost({ goTo: () => false, flash });
  await followLink('\u200b\u2060 ');
  expect(flash).toHaveBeenCalledWith(expect.stringMatching(/^This link is empty/));
});

describe('an SI project with a folder that can’t be listed', () => {
  it('is told by the folder', async () => {
    const invoke = async (cmd: string) => (cmd === 'path_exists' ? true : { files: [{ path: '/data/Example SI/sections/a/section.json' }], complete: false, leftOut: ['unreadable'] });
    const why = vi.fn();
    expect(await new DiskFolder('/data/Example SI', invoke as never).list('sections', ['json'], why)).toEqual(['sections/a/section.json']);
    expect(why).toHaveBeenCalledWith(['unreadable']);
  });
  it('is said as the project opens', async () => {
    const f = new MemoryFolder();
    await f.writeText('project.json', '{"title":"Example"}');
    expect((await SiProject.open(f)).warnings).toEqual([]);
    const list = f.list.bind(f);
    f.list = async (rel: string, ext: readonly string[], leftOut?: (why: readonly string[]) => void) => { leftOut?.(['unreadable']); return list(rel, ext); };
    expect((await SiProject.open(f)).warnings.join(' ')).toMatch(/could not be read just now/);
    f.list = async (rel: string, ext: readonly string[], leftOut?: (why: readonly string[]) => void) => { leftOut?.(['device']); return list(rel, ext); };
    const said = (await SiProject.open(f)).warnings;
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/a name Windows keeps for a device/);
  });
});
