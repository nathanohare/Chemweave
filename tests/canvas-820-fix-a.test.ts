// @vitest-environment jsdom
//
// Fixes after review of batch 820: undo names the Preflight window gives its fixes, the Energy
// Diagram window when an axis quantity is refused, the Animate Reaction pairing editor, and row
// delete buttons in Settings. Each test fails on the code before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { readFileSync } from 'node:fs';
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

describe('the undo names of the Preflight fixes', () => {
  it('are in Title Case where the window makes all the steps of a fix one undo step (its name is the one shown)', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const labels = /const label = \{ fit: '([^']*)', text: '([^']*)', lines: '([^']*)', fonts: '([^']*)', style: '([^']*)' \}/.exec(main);
    expect(labels?.slice(1)).toEqual(['Make It Fit', 'Enlarge Small Text', 'Thicken Thin Lines', 'Change Fonts to Arial', 'Drawing Style']);
  });
});

describe('the Energy Diagram window when an axis quantity is refused', () => {
  it('names the axis as it stays in Max, Overall and Span, not the quantity that was refused', async () => {
    // (made-up energies in hartree: placeholders for the window's behavior, not chemistry claims;
    // the file gave no enthalpy for TS1)
    const data: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [{ name: 'R1', color: '#000000', points: [
        { label: 'SM', g: 0, eh: -1, ehs: { G: -1, H: -0.99, E: -1.01 } },
        { label: 'TS1', g: 10, eh: -0.98, ehs: { G: -0.98, E: -0.99 } },
        { label: 'P', g: -5, eh: -1.01, ehs: { G: -1.01, H: -1, E: -1.02 } },
      ] }],
    };
    const got = askEnergy(data, { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const text = () => [d.querySelector('input[name=barrier]')!.closest('label')!.textContent, d.querySelector('input[name=overall]')!.closest('label')!.textContent, d.querySelector('[data-act=span-mode]')!.textContent];
    expect(text()).toEqual(['Max ΔG‡', 'Overall ΔG', '📏 + ΔG Span']);
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'ΔH';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(q.value).toBe('ΔG');
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('No enthalpy');
    expect(text()).toEqual(['Max ΔG‡', 'Overall ΔG', '📏 + ΔG Span']);
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await got).toBeNull();
  });
});
