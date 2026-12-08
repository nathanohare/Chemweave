// @vitest-environment jsdom
//
// Fixes for batch 820 (B): the Energy Diagram window, Format Background, the accessibility check,
// Preflight, undo names, tooltips and the animation pairing editor. Each test fails on the code
// before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy } from '../src/ui/energy-dialog';
import { changingButton, dialogChanged, watchOutsideClick } from '../src/ui/outside-click';
import { formatBackground } from '../src/ui/background-dialog';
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

// (made-up energies: placeholders for the window's behavior, not chemistry claims)
const diagram = (labels: string[], quantity = 'ΔG', paths = 1): EnergyData => ({
  quantity, unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  paths: Array.from({ length: paths }, (_, j) => ({ name: `R${j + 1}`, color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) })),
});

describe('the Transition State button in the Energy Diagram window', () => {
  const toggle = async (label: string) => {
    const got = askEnergy(diagram(['SM', label, 'P']), { w: 300, h: 180 });
    await tick();
    const d = open();
    d.querySelectorAll<HTMLElement>('.energy-table tbody [data-l]')[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    const pressed = d.querySelector('[data-act=ddagger]')!.getAttribute('aria-pressed');
    submit(d);
    return { label: (await got)!.paths[0].points[1].label, pressed };
  };
  it('takes the ‡ out when other text follows it, instead of adding a second one', async () => {
    expect(await toggle('TS‡ (syn)')).toEqual({ label: 'TS (syn)', pressed: 'false' });
  });
  it('still takes out a ‡ at the end and adds one where there is none', async () => {
    expect((await toggle('TS1‡')).label).toBe('TS1');
    expect((await toggle('Int')).label).toBe('Int‡');
  });
});

describe('the Bulk Table delete buttons in the Energy Diagram window', () => {
  const opened = async (paths: number) => {
    void askEnergy(diagram(['SM', 'TS‡', 'Int', 'P'], 'ΔG', paths), { w: 300, h: 180 });
    await tick();
    const d = open();
    watchOutsideClick(d);
    return d;
  };
  it('count as a change, so a click outside the window asks before discarding', async () => {
    const d = await opened(2);
    expect(dialogChanged(d)).toBe(false);
    d.querySelector<HTMLButtonElement>('.energy-table tbody tr td:last-child button')!.click();
    expect(d.querySelectorAll('.energy-table tbody tr')).toHaveLength(3);
    expect(dialogChanged(d)).toBe(true);
  });
  it('count a removed pathway as a change too', async () => {
    const d = await opened(2);
    d.querySelector<HTMLButtonElement>('.energy-table thead th:last-child button')!.click();
    expect(d.querySelectorAll('.energy-table thead [data-p]')).toHaveLength(1);
    expect(dialogChanged(d)).toBe(true);
  });
});

describe('the barrier and span controls in the Energy Diagram window', () => {
  it('name the quantity on the axis, not always ΔG', async () => {
    const got = askEnergy(diagram(['SM', 'TS‡', 'P'], 'ΔH'), { w: 300, h: 180 });
    await tick();
    const d = open();
    const text = () => [d.querySelector('input[name=barrier]')!.closest('label')!.textContent, d.querySelector('input[name=overall]')!.closest('label')!.textContent, d.querySelector('[data-act=span-mode]')!.textContent];
    expect(text()).toEqual(['Max ΔH‡', 'Overall ΔH', '📏 + ΔH Span']);
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'E';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(text()).toEqual(['Max E‡', 'Overall E', '📏 + E Span']);
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    expect(d.querySelector('.energy-stage-banner')!.textContent).toContain('measure E span');
    submit(d);
    await got;
  });
});

describe('the Remove button of a gradient stop in Format Background', () => {
  it('counts as a change, so a click outside the window asks before discarding', async () => {
    const got = formatBackground({
      current: { kind: 'gradient', shape: 'linear', angle: 90, stops: [{ pos: 0, color: '#ffffff' }, { pos: 0.5, color: '#888888' }, { pos: 1, color: '#000000' }] },
      own: true, hideGraphics: false, count: 1, textColour: '#000000', preview: () => {}, aspect: 16 / 9, pickPicture: async () => null,
    });
    const d = document.querySelector<HTMLDialogElement>('dialog.bg-dialog')!;
    const remove = [...d.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.title === 'Remove this stop');
    expect(remove).toHaveLength(3);
    expect(remove.every(changingButton)).toBe(true);
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(await got).toBeNull();
  });
});
