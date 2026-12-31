// @vitest-environment jsdom
//
// Coordinators batch 1369, windows and panes: the Styles pane after Clear Character Style, Check
// for Updates while an update downloads, and the Energy Diagram window's level of theory when
// imported calculations are replaced. The Gaussian logs are made up in the test (water, with only
// its route line changed); the energies are not what is checked.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
vi.mock('../src/updates', async (orig) => ({ ...(await orig<typeof import('../src/updates')>()), findRelease: vi.fn(), appVersion: vi.fn(async () => '1.0.0') }));

import { StylesPane, type StylesPaneHost } from '../src/ui/styles-pane';
import { newDocument, type DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
import type * as rt from '../src/richtext';
import { UpdateUI } from '../src/ui/update-ui';
import { findRelease, type Release } from '../src/updates';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { document.body.replaceChildren(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Styles pane: Clear Character Style', () => {
  it('leaves Delete acting on the style the caret is in, not the character style just taken off', () => {
    const t0 = newDocument();
    const t: DocText = { ...t0, charStyles: { Compound: { id: 'Compound', name: 'Compound', custom: true, italic: true } as never } };
    const host = {
      doc: () => ({ t, para: { style: 'Normal' } as ParaStyle, look: {} as rt.RunStyle, at: '3:3' }),
      applyPara: vi.fn(), applyChar: vi.fn(), newStyle: vi.fn(), modify: vi.fn(), remove: vi.fn(), focus: vi.fn(),
    } satisfies StylesPaneHost;
    const pane = new StylesPane(host);
    document.body.append(pane['box'].el);
    pane.toggle();
    const item = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.sp-item')].find((b) => b.querySelector('.sp-name')!.textContent === name)!;
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.sp-buttons button')].find((b) => b.textContent === label)!;
    item('Compound').click();
    pane.refresh();
    expect(button('Delete').disabled).toBe(false);
    // the caret hasn't moved, and the text now has no character style: Normal is highlighted
    button('Clear Character Style').click();
    pane.refresh();
    expect(host.applyChar).toHaveBeenCalledWith(null);
    expect(button('Delete').disabled).toBe(true);
    button('Modify…').click();
    expect(host.modify).toHaveBeenCalledWith('para', 'Normal');
  });
});

describe('Check for Updates while an update downloads', () => {
  it('keeps the download\'s card and its progress, rather than putting a new card in its place', async () => {
    let finish!: (ok: boolean) => void;
    const r: Release = {
      version: '9.9.9', notes: '',
      install: (progress) => new Promise<void>((ok, no) => { progress(0.5); finish = (good) => (good ? ok() : no(new Error('the network went away'))); }),
    };
    vi.mocked(findRelease).mockResolvedValue(r);
    const ui = new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {}, closing: async () => {} });
    await ui.quietCheck();
    const card = document.querySelector<HTMLElement>('.update-box')!;
    [...card.querySelectorAll('button')].find((b) => b.textContent === 'Install and Restart')!.click();
    await tick();
    expect(card.querySelector('.update-progress')!.textContent).toBe('Downloading… 50%');
    await ui.check();
    expect(document.querySelectorAll('.update-box')).toHaveLength(1);
    expect(card.isConnected).toBe(true);
    // the failure is said on the card that shows
    finish(false);
    await tick();
    expect(card.querySelector('.update-progress')!.textContent).toContain('the network went away');
  });
  it('leaves the download\'s card showing under What\'s New when the quiet check finds the update again, and looks nothing up on Check for Updates', async () => {
    const r: Release = { version: '9.9.8', notes: '', install: (progress) => new Promise<void>(() => { progress(0.25); }) };
    vi.mocked(findRelease).mockClear();
    vi.mocked(findRelease).mockResolvedValue(r);
    const ui = new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {}, closing: async () => {} });
    await ui.quietCheck();
    const card = [...document.querySelectorAll<HTMLElement>('.update-box')].at(-1)!;
    [...card.querySelectorAll('button')].find((b) => b.textContent === 'Install and Restart')!.click();
    await tick();
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ versions: [{ version: '0.1.9', date: '', changes: [[2, 'Canvas: something works.']] }] }) }));
    await ui.whatsNew();
    vi.unstubAllGlobals();
    expect(document.querySelector('.whats-new')).not.toBeNull();
    await ui.quietCheck();
    expect(card.hidden).toBe(false);
    vi.mocked(findRelease).mockClear();
    await ui.check();
    expect(findRelease).not.toHaveBeenCalled();
    expect(card.hidden).toBe(false);
  });
});

describe('Energy Diagram: importing calculations again', () => {
  const gLog = (route: string, scf: number) => [
    ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
    ' ----------------------------------------------------------------------', ` #p ${route}`,
    ' ----------------------------------------------------------------------',
    '                          Standard orientation:',
    ' ---------------------------------------------------------------------',
    ' Center     Atomic      Atomic             Coordinates (Angstroms)',
    ' Number     Number       Type             X           Y           Z',
    ' ---------------------------------------------------------------------',
    '      1          8           0        0.000000    0.000000    0.117000',
    '      2          1           0        0.000000    0.757000   -0.469000',
    '      3          1           0        0.000000   -0.757000   -0.469000',
    ' ---------------------------------------------------------------------',
    ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
    ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
  const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };
  const importFiles = async (d: HTMLElement, files: File[]) => {
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 5; i++) await tick();
  };
  const blank: EnergyData = { quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180, paths: [{ name: '', color: '#000000', points: [] }] };
  let askEnergyResult: Promise<EnergyData | null> | null = null;
  const reopen = async (data: EnergyData) => { askEnergyResult = askEnergy(data, { w: 300, h: 180 }); await tick(); return [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!; };
  const open = () => reopen(blank);
  /** Click Insert (or Redraw): what the window gives back. */
  const insert = async (d: HTMLElement): Promise<EnergyData> => {
    const got = askEnergyResult!;
    d.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const out = await got;
    expect(out).not.toBeNull();
    return out!;
  };

  it('puts the new files\' level of theory in the caption when they replace the pathway', async () => {
    const d = await open();
    const theory = d.querySelector<HTMLInputElement>('input[name=theory]')!;
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    const first = theory.value;
    expect(first).toMatch(/b3lyp/i);
    await importFiles(d, [file('a.log', gLog('m062x/def2tzvp', -76.4)), file('b.log', gLog('m062x/def2tzvp', -76.39))]);
    expect(theory.value).not.toBe(first);
    expect(theory.value).toMatch(/m06/i);
    expect(d.querySelector('.energy-import-note')!.textContent).not.toContain('different levels of theory');
  });
  it('takes the old level of theory out of the caption when the replacing files use several different ones', async () => {
    const d = await open();
    const theory = d.querySelector<HTMLInputElement>('input[name=theory]')!;
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    expect(theory.value).toMatch(/b3lyp/i);
    await importFiles(d, [file('a.log', gLog('m062x/def2tzvp', -76.4)), file('b.log', gLog('pbe1pbe/def2tzvp', -76.39))]);
    expect(theory.value).not.toMatch(/b3lyp/i);
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('different levels of theory');
  });
  it('still replaces the level of theory an import filled in after the window is closed and opened again', async () => {
    const d = await open();
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    const saved = await insert(d);
    expect(saved.theory).toMatch(/b3lyp/i);
    expect(saved.theoryAuto).toBe(true);
    // (each energy keeps the level of theory of its file)
    expect(saved.paths[0].points.every((q) => /b3lyp/i.test(q.theory ?? ''))).toBe(true);
    // (and a diagram saved to a file and read back: the same numbers and words, as JSON)
    const again = await reopen(JSON.parse(JSON.stringify(saved)));
    const theory = again.querySelector<HTMLInputElement>('input[name=theory]')!;
    await importFiles(again, [file('a.log', gLog('m062x/def2tzvp', -76.4)), file('b.log', gLog('m062x/def2tzvp', -76.39))]);
    expect(theory.value).toMatch(/m06/i);
  });
  it('keeps one typed by hand after the window is closed and opened again', async () => {
    const d = await open();
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    d.querySelector<HTMLInputElement>('input[name=theory]')!.value = 'Typed by hand';
    const saved = await insert(d);
    expect(saved.theoryAuto).toBeUndefined();
    const again = await reopen(saved);
    await importFiles(again, [file('a.log', gLog('m062x/def2tzvp', -76.4)), file('b.log', gLog('m062x/def2tzvp', -76.39))]);
    expect(again.querySelector<HTMLInputElement>('input[name=theory]')!.value).toBe('Typed by hand');
  });
  it('keeps another pathway\'s level of theory when a file of this import has none that could be read', async () => {
    const d = await open();
    const theory = d.querySelector<HTMLInputElement>('input[name=theory]')!;
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    const first = theory.value;
    expect(first).toMatch(/b3lyp/i);
    // (a second pathway, from CBS-QB3 logs whose CBS-QB3 energies are not in them: only the SCF energy
    // is read, and no level of theory)
    d.querySelector<HTMLButtonElement>('[data-act=path]')!.click();
    await importFiles(d, [file('c.log', gLog('cbs-qb3', -76.4)), file('e.log', gLog('cbs-qb3', -76.39))]);
    expect(theory.value).toBe(first);
  });
  it('keeps a level of theory typed by hand', async () => {
    const d = await open();
    const theory = d.querySelector<HTMLInputElement>('input[name=theory]')!;
    await importFiles(d, [file('a.log', gLog('b3lyp/6-31g(d)', -76.4)), file('b.log', gLog('b3lyp/6-31g(d)', -76.39))]);
    theory.value = 'Typed by hand';
    await importFiles(d, [file('a.log', gLog('m062x/def2tzvp', -76.4)), file('b.log', gLog('m062x/def2tzvp', -76.39))]);
    expect(theory.value).toBe('Typed by hand');
  });
});
