// @vitest-environment jsdom
//
// The ‡ Transition State button acts on the species the Energy Diagram window shows (coordinators
// #796, from #855). Energies are made-up placeholders for the window's behavior, not chemistry.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy } from '../src/ui/energy-dialog';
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
const diagram = (labels: string[]): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  paths: [{ name: 'R1', color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
} as EnergyData);

describe('the ‡ button after moving to another species by its energy (#796, from #855)', () => {
  it('marks the species shown, not the one whose name was typed in last', async () => {
    const got = askEnergy(diagram(['SM', 'TS', 'Int']), { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const rows = d.querySelectorAll<HTMLTableRowElement>('.energy-table tbody tr');
    // the name of TS worked in, then the energy of Int
    rows[1].querySelector<HTMLElement>('[data-l]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    rows[2].querySelector<HTMLElement>('[data-g]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const pts = (await got)!.paths[0].points.map((p) => p.label);
    expect(pts).toEqual(['SM', 'TS', 'Int‡']);
  });
});

describe('an energy typed over and typed back in the Energy Diagram window', () => {
  it('has the value from its file again', async () => {
    const e = diagram(['A', 'B']);
    // (0.02 hartree is 12.55 kcal/mol: 627.5095 kcal/mol a hartree, CODATA 2018)
    e.paths[0].points = [{ label: 'A', g: 0, eh: -1.5 }, { label: 'B', g: 12.55, eh: -1.48 }];
    const got = askEnergy(e, { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const box = d.querySelectorAll<HTMLTableRowElement>('.energy-table tbody tr')[1].querySelector<HTMLInputElement>('[data-g]')!, was = box.value;
    for (const v of ['14', was]) { box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); }
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)!.paths[0].points[1].eh).toBe(-1.48);
  });
});
