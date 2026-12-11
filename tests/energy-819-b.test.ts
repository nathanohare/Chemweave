// @vitest-environment jsdom
//
// Fixes for batch 819 (B) in the Energy Diagram and Newman Projection windows: each test fails on
// the code before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy, energyNumber } from '../src/ui/energy-dialog';
import { askNewman, type NewmanChoice, type NewmanHost } from '../src/ui/newman-dialog';
import type { NewmanConformer } from '../src/chem/newman';
import type { EnergyData } from '../src/design/energy';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const open = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

describe('energy text typed in the Energy Diagram window', () => {
  it('is a number only when the whole text is one', () => {
    for (const t of ['12abc', '1.2.3', '5 kcal', '-', '.', 'e5', '1e', '--3', '3-']) expect(energyNumber(t)).toBeNull();
  });
  it('still reads signs, decimals, exponents and the minus sign', () => {
    expect(energyNumber('+2.5')).toBe(2.5);
    expect(energyNumber('−12.3')).toBe(-12.3);
    expect(energyNumber('-.5')).toBe(-0.5);
    expect(energyNumber('1.5e3')).toBe(1500);
    expect(energyNumber('2E−2')).toBe(0.02);
    expect(energyNumber('1,5')).toBe(1.5);
    expect(energyNumber('1 234.5')).toBe(1234.5);
  });
});

const spanned = (): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'P', g: -5 }] }],
  brackets: [{ path: 0, from: 0, to: 1 }],
});

describe('span chips in the Energy Diagram window', () => {
  it('follow a change of the quantity', async () => {
    const got = askEnergy(spanned(), { w: 300, h: 180 });
    await tick();
    const d = open();
    const chip = () => d.querySelector('.energy-span-chip')!.textContent!;
    expect(chip()).toContain('ΔG');
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = [...q.options].map((o) => o.value).find((v) => v.startsWith('ΔE'))!;
    q.dispatchEvent(new Event('input', { bubbles: true }));
    expect(chip()).toContain('ΔE');
    submit(d);
    await got;
  });
  it('follow a species renamed in the table', async () => {
    const got = askEnergy(spanned(), { w: 300, h: 180 });
    await tick();
    const d = open();
    const chip = () => d.querySelector('.energy-span-chip')!.textContent!;
    expect(chip()).toContain('SM → P');
    const name = d.querySelectorAll<HTMLElement>('.energy-table tbody [data-l]')[1];
    name.focus();
    const all = document.createRange();
    all.selectNodeContents(name);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(all);
    name.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'Product', bubbles: true, cancelable: true }));
    await tick();
    expect(chip()).toContain('SM → Product');
    submit(d);
    await got;
  });
});

describe('the Newman Projection window', () => {
  const conf = (e: number): NewmanConformer => ({ view: { dihedral: e }, energy: e } as unknown as NewmanConformer);
  it('stops a conformer search still running when Insert is chosen, as Cancel does', async () => {
    const host = { list: vi.fn(async () => [conf(1)]), drawn: vi.fn(), paint: vi.fn(), stop: vi.fn(), xtb: true } as unknown as NewmanHost;
    const start = { kind: 'newman', source: 'conformers', method: 'mmff', reversed: false, index: 0, turn: 0, ideal: false, wedges: false, rs: false, mark: false, linked: false, text: { auto: true } } as unknown as NewmanChoice;
    const got = askNewman(start, host, false);
    await tick(10);
    const d = document.querySelector('dialog.newman-dialog')!;
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).not.toBeNull();
    expect(host.stop).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- energy kinds of a second pathway

// (made-up Gaussian logs; the energies are placeholders for which kind is used, not chemistry claims)
const geomBlock = [
  '                         Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  '      1          8           0        0.000000    0.000000    0.117000',
  '      2          1           0        0.000000    0.757000   -0.469000',
  '      3          1           0        0.000000   -0.757000   -0.469000',
  ' ---------------------------------------------------------------------',
].join('\n');
const gLog = (scf: number) => [
  ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------', ' #p b3lyp/6-31g(d)',
  ' ----------------------------------------------------------------------',
  geomBlock, ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };

describe('a second pathway read from files in the Energy Diagram window', () => {
  it('is not added when it and the first have no kind of energy in common', async () => {
    // pathway A's files gave free energies only; the new files have electronic energies only
    const editing: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [
          { label: 'SM', g: 0, eh: -76.39, ehs: { G: -76.39 } },
          { label: 'P', g: 9.41, eh: -76.375, ehs: { G: -76.375 } },
        ] },
        { name: 'B', color: '#cc0000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await tick();
    const d = open();
    d.querySelector<HTMLElement>('[data-l="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 5; i++) await tick();
    expect(d.querySelector('.energy-import-note')!.textContent).toMatch(/^Not added/);
    expect(d.querySelector<HTMLSelectElement>('select[name=quantity]')!.value).toBe('ΔG');
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.g)).toEqual([0, 9.41]);
    expect(out.paths[1].points.map((p) => [p.label, p.g])).toEqual([['x', 0], ['y', 1]]);
  });
});

// ---------------------------------------------------------------- a structure for a species

describe('a structure pasted or looked up for a species in the Energy Diagram window', () => {
  const geom = [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.76, y: 0.59, z: 0 }];
  const three = (): EnergyData => ({
    quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10, geom }, { label: 'P', g: -5, geom }] }],
  });
  const drawn = { atoms: [{ id: 1 }], bonds: [] } as never;
  const run = async (between: (d: HTMLDialogElement) => void) => {
    let answer: (v: unknown) => void = () => {};
    const structure = { edit: async () => null, paste: () => new Promise((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: () => {} };
    const got = askEnergy(three(), { w: 300, h: 180 }, undefined, undefined, structure as never);
    await tick();
    const d = open();
    d.querySelector<HTMLButtonElement>('[aria-label="Structure for TS"]')!.click();
    [...document.querySelectorAll<HTMLElement>('.popup-menu [role=menuitem]')].find((i) => i.textContent === 'Paste Structure')!.click();
    await tick();
    // (while the clipboard is read, the table changes)
    between(d);
    answer(drawn);
    await tick();
    submit(d);
    return (await got)!.paths[0].points;
  };
  const removeSpecies = (d: HTMLDialogElement, i: number) => {
    const xs = [...d.querySelectorAll<HTMLButtonElement>('.energy-table tbody button')].filter((b) => b.textContent === '×');
    xs[i].click();
  };
  it('goes to that species after one before it is removed', async () => {
    const pts = await run((d) => removeSpecies(d, 0));
    expect(pts.map((p) => p.label)).toEqual(['TS', 'P']);
    expect(pts[0].drawn).toBeDefined();
    expect(pts[1].drawn).toBeUndefined();
  });
  it('is dropped when that species is removed', async () => {
    const pts = await run((d) => removeSpecies(d, 1));
    expect(pts.map((p) => p.label)).toEqual(['SM', 'P']);
    expect(pts.every((p) => !p.drawn)).toBe(true);
  });
});
