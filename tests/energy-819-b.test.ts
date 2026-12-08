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
