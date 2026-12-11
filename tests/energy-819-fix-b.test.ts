// @vitest-environment jsdom
//
// Review fixes for batch 819 (B) in the Diagram and Energy Diagram windows, and the desktop lock check. Some tests
// fail on the code before batch 819 (paths it had not fixed); the others cover gaps in the batch's own fixes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Doc, type Contents } from '../src/model';
import { newDiagram } from '../src/design/diagrams';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askEnergy, energyNumber, splitPasteLine } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => { document.body.replaceChildren(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

const chain = (): Contents => {
  const d = new Doc();
  d.edit('Chain', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14, 8, 6).id, 1); });
  return d.contents();
};

describe('a structure pasted for a Diagram item while the items change', () => {
  // Opens the window on `text`, asks to paste a structure for item `at`, runs `meanwhile` while the
  // clipboard is read, then gives the structure; returns the structures saved, by item number.
  const pasteWhile = async (text: string, at: number, meanwhile: (d: HTMLDialogElement) => void) => {
    let answer: (c: Contents) => void = () => {};
    let saved: Record<string, Contents> | undefined;
    const pending = askDiagram(newDiagram('process', text), {
      preview: () => '', scale: 1,
      structures: {},
      structureHooks: { edit: async () => null, paste: () => new Promise<Contents>((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: () => {} },
      onSaveStructures: (s) => { saved = s; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    // (an item with no structure opens its menu on a right-click)
    dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[at].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...dlg.querySelector<HTMLElement>('.popup-menu')!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Paste Structure')!.click();
    await tick();
    meanwhile(dlg);
    answer(chain());
    await tick();
    const has = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')].map((b) => b.classList.contains('has-struct'));
    const note = dlg.textContent ?? '';
    submit(dlg);
    await pending;
    return { saved: Object.keys(saved ?? {}), has, note };
  };
  const del = (d: HTMLDialogElement, i: number) => d.querySelectorAll<HTMLButtonElement>('[data-act="delete-row"]')[i].click();
  const add = (d: HTMLDialogElement) => d.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();

  it('goes to its item when an item before it is removed', async () => {
    const r = await pasteWhile('Reactant\nIntermediate\nProduct', 2, (d) => del(d, 0));
    expect(r.has).toEqual([false, true]);
    expect(r.saved).toEqual(['2']);
  });
  it('is not put on another item with the same name when its item is removed and one is added', async () => {
    const r = await pasteWhile('Step\nStep\nStep', 0, (d) => { del(d, 0); add(d); });
    expect(r.has).toEqual([false, false, false]);
    expect(r.saved).toEqual([]);
    expect(r.note).toMatch(/not added: its item was removed/);
  });
  it('goes to its item when items are only added after it', async () => {
    const r = await pasteWhile('Reactant\nProduct', 1, (d) => add(d));
    expect(r.has).toEqual([false, true, false]);
    expect(r.saved).toEqual(['2']);
  });
});

describe('energy text typed or pasted in the Energy Diagram window', () => {
  it('commas that are not thousands in threes make no number', () => {
    for (const t of ['1,5,3', '12,34,5', '1,5,3.2', '1.23.4,5']) expect(energyNumber(t)).toBeNull();
    expect(energyNumber('1,234,567')).toBe(1234567);
    expect(energyNumber('1,234.5')).toBe(1234.5);
    expect(energyNumber('1.234,5')).toBe(1234.5);
  });
  it('a unit the window offers, and a footnote mark, may follow the number', () => {
    expect(energyNumber('12.5 kcal/mol')).toBe(12.5);
    expect(energyNumber('−3.1 kJ mol−1')).toBe(-3.1);
    expect(energyNumber('52 kJ mol⁻¹')).toBe(52);
    expect(energyNumber('0.42 eV')).toBe(0.42);
    expect(energyNumber('12.5*')).toBe(12.5);
    expect(energyNumber('3.2 ‡')).toBe(3.2);
    expect(energyNumber('12.5 kcal/mol†')).toBe(12.5);
  });
  it('a unit other than the diagram\'s, or with no number, is no number; other extra text still is none', () => {
    expect(energyNumber('12.5 kJ/mol', 'kcal/mol')).toBeNull();
    expect(energyNumber('12.5 kcal/mol', 'kcal/mol')).toBe(12.5);
    for (const t of ['kcal/mol', '*', '12abc', '1.2.3', '12.5 kcal', '12.5 abc*']) expect(energyNumber(t)).toBeNull();
  });
  it('a pasted line of a name and an energy with its unit is two cells', () => {
    expect(splitPasteLine('TS1, 12.5 kcal/mol')).toEqual(['TS1', '12.5 kcal/mol']);
  });
});

describe('a structure pasted for a species that is gone by then', () => {
  const tick2 = async () => { for (let i = 0; i < 5; i++) await tick(); };
  const open = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const three = (): EnergyData => ({
    quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10, geom: [{ el: 'O', x: 0, y: 0, z: 0 }] }, { label: 'P', g: -5 }] }],
  });
  const drawn = { atoms: [{ id: 1 }], bonds: [] } as never;
  const run = async (between: (d: HTMLDialogElement) => Promise<void> | void) => {
    let answer: (v: unknown) => void = () => {};
    const structure = { edit: async () => null, paste: () => new Promise((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: () => {} };
    const got = askEnergy(three(), { w: 300, h: 180 }, undefined, undefined, structure as never);
    await tick();
    const d = open();
    d.querySelector<HTMLButtonElement>('[aria-label="Structure for TS"]')!.click();
    [...document.querySelectorAll<HTMLElement>('.popup-menu [role=menuitem]')].find((i) => i.textContent === 'Paste Structure')!.click();
    await tick();
    await between(d);
    answer(drawn);
    await tick();
    const note = d.querySelector('.energy-import-note')!.textContent ?? '';
    submit(d);
    return { pts: (await got)!.paths[0].points, note };
  };
  it('says the structure was not added when the species was removed', async () => {
    const { pts, note } = await run((d) => {
      [...d.querySelectorAll<HTMLButtonElement>('.energy-table tbody button')].filter((b) => b.textContent === '×')[1].click();
    });
    expect(pts.every((p) => !p.drawn)).toBe(true);
    expect(note).toMatch(/not added: its species was removed/);
  });
  it('is not put on a species read from files over it meanwhile', async () => {
    // (made-up Gaussian log; the energy is a placeholder, not a chemistry claim)
    const log = (scf: number) => [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.', ' #p b3lyp/6-31g(d)',
      ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };
    const { pts } = await run(async (d) => {
      const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [file('1_a.log', log(-76.5)), file('2_b.log', log(-76.49)), file('3_c.log', log(-76.48))] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await tick2();
    });
    expect(pts.map((p) => p.label)).not.toContain('TS');
    expect(pts.every((p) => !p.drawn)).toBe(true);
  });
});

describe('a lock file that is there but cannot be read (desktop)', () => {
  // (the keeper loaded afresh against a made-up desktop shell: a lock file there that can't be read,
  // as with no permission or one open in another program, and none beside another file)
  const keeperWith = async () => {
    vi.resetModules();
    const there = new Set(['/w/.~lock.a.cdxml#']);
    vi.doMock('@tauri-apps/api/core', () => ({
      isTauri: () => true,
      invoke: async (cmd: string, args: Record<string, string>) => {
        if (cmd === 'read_binary_file') throw new Error(there.has(args.path) ? `Could not read ${args.path}: Permission denied (os error 13)` : `Could not read ${args.path}: No such file or directory (os error 2)`);
        if (cmd === 'path_exists' || cmd === 'path_found') return there.has(args.path);
        if (cmd === 'file_held') return false;
        throw new Error('unexpected ' + cmd);
      },
    }));
    const { Keeper } = await import('../src/keep/keeper');
    const { memoryStore } = await import('../src/keep/store');
    const { DEFAULT_KEEP } = await import('../src/keep/prefs');
    const { holderText, lockPath } = await import('../src/keep/shared');
    expect(lockPath('/w/a.cdxml')).toBe('/w/.~lock.a.cdxml#');
    const ws = { tabs: [], fileTabs: [] } as never;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP }), setPrefs: () => {}, flash: () => {}, refresh: () => {} } as never, memoryStore());
    return { keeper, holderText };
  };
  it('is someone\'s lock, of someone unknown, not no lock', async () => {
    const { keeper, holderText } = await keeperWith();
    const h = await keeper.heldBy('/w/a.cdxml');
    expect(h).not.toBeNull();
    expect(holderText(h!)).toBe('someone unknown (its lock file can\'t be read)');
    // (a file with no lock file beside it is held by no one)
    expect(await keeper.heldBy('/w/b.cdxml')).toBeNull();
    vi.doUnmock('@tauri-apps/api/core');
  });
});

// The windows' look, checked in the style sheet's text (jsdom does not work out which rule wins).
describe('Insert Diagram and Energy Diagram window styles', () => {
  const css = readFileSync(resolve('src/app.css'), 'utf8');
  it('lets Insert Diagram grow past the usual 760px cap so its three panes fit', () => {
    expect(css).toMatch(/dialog\.diagram-dialog\.dlg-hero\.diagram-studio \{[^}]*max-width: min\(920px, calc\(100vw - 24px\)\)/);
  });
  it('marks the selected energy level on the plot (pill and drag dot), not only on hover', () => {
    expect(css).toMatch(/\.energy-level-handle\.is-selected \.energy-sel-pill,[^{]*\{ fill: color-mix/);
    expect(css).toMatch(/\.energy-level-handle\.is-selected \.energy-drag-dot,[^{]*\{ opacity: 1; \}/);
  });
});
