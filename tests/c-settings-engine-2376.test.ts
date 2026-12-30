// @vitest-environment jsdom
//
// Settings of two browser tabs, and other small leftovers of 24 December 2026. (no source needed: the values are the
// tests' own text)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { stoppedBy } from '../src/library/left-out';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import * as st from '../src/settings';
import { CompoundLibraryWindow, type CompoundLibraryHost } from '../src/ui/compound-library';
import { newThemeId, SLIDE_TEMPLATES } from '../src/deck/templates';
import { cardPixels, type Pixels } from '../src/recognise/picture';

type Tab = { s: st.Settings; m: typeof st; save: (more: Partial<st.Settings>) => Promise<void> };
/** Two tabs of the page: each has a copy of the module of its own. */
const copies: (typeof st)[] = [];
beforeAll(async () => { for (let k = 0; k < 2; k++) { vi.resetModules(); copies.push(await import('../src/settings')); } }, 60_000);
/** One of them, just opened. */
async function tab(m = copies[0]): Promise<Tab> {
  const t: Tab = { s: await m.loadSettings(), m, save: async (more) => { t.s = { ...t.s, ...more }; m.saveSettings(t.s); await m.flushSettings(); } };
  m.settingsInUse?.(t.s);
  return t;
}
const both = async () => [await tab(copies[0]), await tab(copies[1])];
const KEY = 'chem-illustrator.settings';
const stored = () => st.parseSettings(localStorage.getItem(KEY));

describe('settings changed in two browser tabs', () => {
  beforeEach(() => localStorage.clear());
  it('are all kept', async () => {
    await (await tab()).save({ fixedLength: true });
    const [a, b] = await both();
    await a.save({ titleBar: a.s.titleBar, fixedLength: false });
    await b.save({ stickyHotspot: !b.s.stickyHotspot });
    await b.save({ snapAngleStep: 30 });
    expect(stored()).toMatchObject({ fixedLength: false, stickyHotspot: b.s.stickyHotspot, snapAngleStep: 30 });
    // (changed in both: the last one)
    await b.save({ fixedLength: false });
    await a.save({ fixedLength: true });
    expect(stored().fixedLength).toBe(true);
  });
  it('are written over where they are set on purpose, as by an import', async () => {
    await (await tab()).save({ snapAngleStep: 15 });
    const [a, b] = await both();
    await a.save({ snapAngleStep: 30 });
    b.m.settingsSet(['snapAngleStep']);
    await b.save({});
    expect(stored().snapAngleStep).toBe(15);
  });
  it('are put together where both changed one list or one group of choices', async () => {
    await (await tab()).save({ guides: { slides: true, design: true }, nicknames: { Old: 'CC', Gone: 'C' }, dictionary: ['one', 'two'] });
    const [a, b] = await both();
    await a.save({ guides: { slides: false, design: true }, nicknames: { Old: 'CC', Foo: 'CO' }, dictionary: ['one', 'two', 'three'] });
    await b.save({ guides: { slides: true, design: false }, nicknames: { Old: 'CC', Gone: 'C', Bar: 'CN' }, dictionary: ['two', 'four'] });
    const want = { guides: { slides: false, design: false }, nicknames: { Old: 'CC', Foo: 'CO', Bar: 'CN' }, dictionary: ['two', 'three', 'four'] };
    expect(stored()).toMatchObject(want);
    expect(Object.keys(stored().nicknames)).toHaveLength(3);
    // (and stay so at the next change in either)
    await b.save({ snapAngleStep: 30 });
    await a.save({ fixedLength: !a.s.fixedLength });
    expect(stored()).toMatchObject({ ...want, snapAngleStep: 30 });
  });
  it('are kept whole where two say one thing together: a citation style and what is changed in it', async () => {
    await (await tab()).save({ citeStyle: 'acs', citeOptions: {} });
    const [a, b] = await both();
    await a.save({ citeStyle: 'rsc', citeOptions: {} });
    await b.save({ citeOptions: { etAl: 3 } as never });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ citeStyle: 'acs', citeOptions: { etAl: 3 } });
  });
  it('stay unset, or are unset by a reset, where a setting is left out of the file', async () => {
    await (await tab()).save({ animations: 'off' } as never);
    let [a, b] = await both();
    await a.save({ animations: undefined } as never);
    await b.save({ snapAngleStep: 30 });
    expect(stored().animations).toBeUndefined();
    [a, b] = await both();
    await a.save({ animations: 'off' } as never);
    b.m.settingsSet(['animations']);
    await b.save({});
    expect(stored().animations).toBeUndefined();
  });
  it('an import sets only what is in its file', async () => {
    const s = st.parseSettings(null), got = st.importSettings(JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', version: 1, snapAngleStep: 30, ai: {}, recentFiles: [] }), s)!;
    expect(got.keys).toContain('snapAngleStep');
    for (const k of ['ai', 'recentFiles', 'fixedLength']) expect(got.keys).not.toContain(k);
  });

  it('keep the shortcuts of a context the other tab started, and one emptied here', async () => {
    await (await tab()).save({ hotkeys: { canvas: { 'Ctrl+1': 'bondSingle' } } } as never);
    const [a, b] = await both();
    // (a context neither tab had: the other tab's shortcut in it stays)
    await a.save({ hotkeys: { canvas: { 'Ctrl+1': 'bondSingle' }, sheet: { 'Ctrl+2': 'fillDown' } } } as never);
    await b.save({ hotkeys: { canvas: { 'Ctrl+1': 'bondSingle' }, document: { 'Ctrl+3': 'insertCitation' } } } as never);
    expect(stored().hotkeys).toEqual({ canvas: { 'Ctrl+1': 'bondSingle' }, sheet: { 'Ctrl+2': 'fillDown' }, document: { 'Ctrl+3': 'insertCitation' } });
    // (a context emptied here goes only where the other tab put nothing in it)
    const [c, d] = await both();
    await d.save({ hotkeys: { canvas: { 'Ctrl+1': 'bondSingle' }, sheet: { 'Ctrl+2': 'fillDown', 'Ctrl+4': 'fillRight' }, document: { 'Ctrl+3': 'insertCitation' } } } as never);
    await c.save({ hotkeys: { canvas: { 'Ctrl+1': 'bondSingle' }, document: { 'Ctrl+3': 'insertCitation' } } } as never);
    expect(stored().hotkeys).toEqual({ canvas: { 'Ctrl+1': 'bondSingle' }, sheet: { 'Ctrl+4': 'fillRight' }, document: { 'Ctrl+3': 'insertCitation' } });
  });

  it('keep the other tab\'s AI settings when a file changes only how the Assistant looks', async () => {
    await (await tab()).save({ ai: { service: 'local', assistantLook: 'panel' } } as never);
    const [a, b] = await both();
    await b.save({ ai: { service: 'local', assistantLook: 'panel', model: 'theirs' } } as never);
    const got = a.m.importSettings(JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', version: 1, ai: { assistantLook: 'window' } }), a.s)!;
    a.m.settingsSet(got.keys);
    a.s = got.settings;
    a.m.saveSettings(a.s);
    await a.m.flushSettings();
    expect(stored().ai).toMatchObject({ assistantLook: 'window', model: 'theirs' });
  });

  it('keep the other tab\'s other choices in a group where this tab resets only part of a page', async () => {
    await (await tab()).save({ ai: { provider: 'openai', model: 'theirs', base: '', localOnly: false, assistant: false, assistantLook: 'pane' } } as never);
    const [a, b] = await both();
    await b.save({ ai: { ...b.s.ai, model: 'their new one', assistantLook: 'window' } } as never);
    // (Reset Page on a page that shows only how the Assistant looks: that field is set on purpose, though it is
    // what this tab has already, and the rest of the AI choices are not the page's)
    a.m.settingsSet([], { ai: ['assistantLook'] });
    a.m.saveSettings(a.s);
    await a.m.flushSettings();
    expect(stored().ai).toMatchObject({ assistantLook: 'pane', model: 'their new one', provider: 'openai' });
  });

  it('keep both tabs\' edits to a list where two of its things have one name', async () => {
    await (await tab()).save({ dictionary: ['one', 'one', 'two'] } as never);
    const [a, b] = await both();
    await a.save({ dictionary: ['one', 'one', 'two', 'three'] } as never);
    await b.save({ dictionary: ['one', 'one', 'four'] } as never);
    expect(stored().dictionary).toEqual(['one', 'one', 'three', 'four']);
  });

  it('keep both tabs\' templates where two have one name', async () => {
    const t = (id: string, name: string) => ({ id, name, atoms: [[0, 0, 'C']], bonds: [] });
    await (await tab()).save({ templates: [t('1', 'Ring'), t('2', 'Ring')] } as never);
    const [a, b] = await both();
    // (the same two, one of them renamed here)
    await a.save({ templates: a.s.templates.map((x) => (x.id === '1' ? { ...x, name: 'Ring A' } : x)) });
    await b.save({ templates: [...b.s.templates, t('3', 'New') as never] });
    expect(stored().templates.map((x: { id: string; name: string }) => `${x.id}:${x.name}`)).toEqual(['1:Ring A', '2:Ring', '3:New']);
  });

  it('are written whole where the stored ones are damaged or gone, and again after a full storage', async () => {
    await (await tab()).save({ snapAngleStep: 15 });
    const a = await tab();
    localStorage.setItem(KEY, '{damaged');
    await a.save({ fixedLength: false });
    expect(stored()).toMatchObject({ snapAngleStep: 15, fixedLength: false });
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    await a.save({ snapAngleStep: 30 });
    full.mockRestore();
    await a.save({});
    expect(stored().snapAngleStep).toBe(30);
  });
});

describe('structures left out as others are added to the Compound Library', () => {
  beforeAll(() => {
    const dlg = HTMLDialogElement.prototype;
    dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    Element.prototype.scrollIntoView ??= function () { /* jsdom has none */ };
  });
  const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
  for (const button of ['Add Selected', 'Add Numbered from File']) {
    it(`are said, with why (${button})`, async () => {
      let data: LibraryData = emptyLibrary();
      const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
      const flash = vi.fn((_text: string) => {});
      // (methane, as SMILES; two others have no answer from the engine and one can't be read)
      const read = async (said?: { stopped: string; missed?: number; unread?: number }) => { if (said) Object.assign(said, { stopped: 'It stopped.', missed: 2, unread: 1 }); return [{ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04, label: '1' }]; };
      const host = { flash, selected: read, numbered: read, insertsInto: () => 'the drawing', picture: () => null, fileName: () => '', location: async () => {} } as unknown as CompoundLibraryHost;
      await new CompoundLibraryWindow(lib, host).open([]);
      [...document.querySelectorAll('dialog.compound-library button')].find((b) => b.textContent === button)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => expect(flash).toHaveBeenCalled());
      expect(data.compounds).toHaveLength(1);
      expect(flash.mock.calls.at(-1)![0]).toMatch(/Added 1 compound .*2 structures weren't added: the chemistry engine stopped.* 1 structure wasn't added: it couldn't be read/);
      document.querySelectorAll('dialog').forEach((d) => d.remove());
    });
  }
  it('are counted as the structures are read', async () => {
    const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function structuresFor(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const none = () => null, each = [{ atoms: [1] }, { atoms: [2] }, { atoms: [3] }];
    const deps: Record<string, unknown> = {
      withSalts: () => each, repeatGroups: none, everyRepeatGroup: none, saltMolfile: () => '', flagOwners: none, copiedDrawing: () => ({ contents: none }), libraryPart: none, repeatsDrawnOut: () => each.map(() => ({ x: null, left: false })), genericNamesOf: () => [],
      polymerForm: none, placeSpecies: none, polymerFrom: async () => null, stoppedBy,
      weighMolfiles: async (_: string[], said: { stopped: string; missed?: number }) => { Object.assign(said, { stopped: 'It stopped.', missed: 1 }); return [{ smiles: 'C', formula: 'CH4', mw: 16.04 }, null, null]; },
    };
    const structuresFor = new Function(...Object.keys(deps), `${js}; return structuresFor;`)(...Object.values(deps)) as (d: unknown, given: unknown[], said: object) => Promise<unknown[]>;
    const said = { stopped: '' };
    expect(await structuresFor(null, each, said)).toHaveLength(1);
    expect(await structuresFor(null, each, said)).toHaveLength(1);
    expect(said).toEqual({ stopped: 'It stopped.', missed: 2, unread: 2 });
  });
});

describe('what the second outside review of this group found', () => {
  it('gives two windows that each add a slide theme ids of their own', () => {
    const made = new Set<string>();
    // (each window reads its own list, so both start from the same one: the number is the same, the id is not)
    for (let i = 0; i < 50; i++) made.add(newThemeId([]));
    expect([...made].every((id) => /^mine-1-[0-9a-f]{4}$/.test(id))).toBe(true);
    expect(made.size).toBeGreaterThan(40);
    // (and the number still counts on from the themes a list holds, whatever tail they carry)
    const theme = (id: string) => ({ ...SLIDE_TEMPLATES[0], id, name: id, group: 'Mine' as const });
    expect(newThemeId([theme('mine-1-ab12'), theme('mine-4-00ff')])).toMatch(/^mine-5-/);
  });

  it('keeps a service with the model and address it is reached by, and the two whole-document flags, together', async () => {
    await (await tab()).save({ ai: { provider: 'openai', model: 'gpt-x', base: '', localOnly: false, assistant: true, sendDocument: false, keepDocument: false } });
    const [a, b] = await both();
    // (one tab moves to a local service, the other picks a model for the service they both had)
    await a.save({ ai: { ...a.s.ai, provider: 'ollama', model: 'llama-y', base: 'http://localhost:11434/v1' } });
    await b.save({ ai: { ...b.s.ai, model: 'gpt-z' } });
    // (the last tab to choose has its three, never the other tab's service with this tab's model)
    expect(stored().ai).toMatchObject({ provider: 'openai', model: 'gpt-z', base: '' });
    // (the same of the two flags that stand for one choice of three: "once", "from then on" or "always")
    const [c, d] = await both();
    await c.save({ ai: { ...c.s.ai, sendDocument: true, keepDocument: true } });
    await d.save({ ai: { ...d.s.ai, sendDocument: true, keepDocument: false } });
    // (the last tab's pair, "once", never the one tab's "from then on" with the other's flag)
    expect(stored().ai.sendDocument).toBe(true);
    expect(stored().ai.keepDocument ?? false).toBe(false);
  });

  it('keeps colored ink whose solid patch is too small for a card, however much of that ink there is', () => {
    const width = 700, height = 300, n = width * height;
    const p: Pixels = { width, height, data: new Uint8ClampedArray(n * 4) };
    for (let i = 0; i < n; i++) p.data.set([255, 255, 255, 255], i * 4);
    // (a gray card over the left of the picture)
    for (let y = 20; y < 280; y++) for (let x = 20; x < 400; x++) p.data.set([190, 190, 190, 255], (y * width + x) * 4);
    // (orange of the card's own luminance: 0.299 r + 0.587 g + 0.114 b, as in tests/a-makeedit.test.ts)
    const orange: [number, number, number] = [255, 178, 81];
    // (a solid patch of it well under the 2% a card covers, and strokes of the same orange over the card that
    // hold more than 2% of the picture between them: the patch is no card, so none of the orange is a card's)
    for (let y = 60; y < 80; y++) for (let x = 500; x < 520; x++) p.data.set([...orange, 255], (y * width + x) * 4);
    let strokes = 0;
    for (let y = 40; y < 270; y += 6) for (let x = 30; x < 390; x++) { p.data.set([...orange, 255], (y * width + x) * 4); strokes++; }
    expect(20 * 20).toBeLessThan(0.02 * n);
    expect(20 * 20 + strokes).toBeGreaterThan(0.02 * n);
    const card = cardPixels(p, 20);
    expect(card[70 * width + 510]).toBe(0);
    expect(card[40 * width + 200]).toBe(0);
    expect(card[43 * width + 200]).toBe(1);
  });
});
