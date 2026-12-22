// @vitest-environment jsdom
//
// Text typed in the Energy Diagram window's boxes for the picked state (name, energy, position) and
// pathway stays with that state or pathway when another one is picked while the cursor is still in the
// box. The energies are made-up placeholders for the window's behavior, not chemistry.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const el of document.querySelectorAll('dialog, .popup-menu')) el.remove(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const energies = [0, 22, 5, -8];
const labels = ['SM', 'TS', 'Int', 'P'];
const diagram = (paths = 1): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  xs: [0, 1, 2, 3],
  paths: Array.from({ length: paths }, (_, j) => ({
    name: `Route ${'AB'[j]}`, color: j ? '#ff0000' : '#000000',
    points: labels.map((label, i) => ({ label: label + (j ? ' b' : ''), g: energies[i] + j, eh: -100 - i, ehs: { G: -100 - i } })),
  })),
} as EnergyData);

const open = async (paths = 1) => {
  const got = askEnergy(diagram(paths), { w: 300, h: 180 });
  await tick();
  const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const energy = d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
  const x = d.querySelector<HTMLInputElement>('input[name=sel-x]')!;
  const name = d.querySelector<HTMLElement>('.energy-sel-name')!;
  const route = d.querySelector<HTMLElement>('.energy-path-rich')!;
  return {
    d, energy, x, name, route,
    /** Type over a number box, leaving the cursor in it. */
    type: (box: HTMLInputElement, v: string) => { box.focus(); box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); },
    /** Type over a name box, leaving the cursor in it. */
    write: (box: HTMLElement, v: string) => {
      box.focus();
      const s = document.getSelection()!;
      s.selectAllChildren(box);
      for (const c of v) {
        box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: c, bubbles: true, cancelable: true }));
        if (document.activeElement === box && !box.textContent!.endsWith(c)) throw new Error('not typed');
      }
    },
    /** Press and release a level on the plot, without dragging. */
    pick: (col: number, path = 0) => {
      const at = { pointerId: 1, clientX: 200, clientY: 100, bubbles: true, cancelable: true };
      d.querySelector(`[data-hit-path="${path}"][data-hit-col="${col}"]`)!.dispatchEvent(new PointerEvent('pointerdown', at));
      d.querySelector('svg.energy-stage-overlay')!.dispatchEvent(new PointerEvent('pointerup', at));
    },
    done: async () => {
      // (the cursor leaves the box only now, as when the focus moves after the press)
      (document.activeElement as HTMLElement | null)?.blur();
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      return (await got)!;
    },
  };
};
const gs = (v: EnergyData, j = 0) => v.paths[j].points.map((p) => p.g);
const names = (v: EnergyData, j = 0) => v.paths[j].points.map((p) => p.label);

describe('Energy Diagram: typed values stay with their own state when another is picked', () => {
  it('keeps the keyboard in the window', async () => {
    const w = await open();
    w.type(w.energy, '30');
    w.pick(1);
    expect(w.d.contains(document.activeElement)).toBe(true);
    // (nor when nothing was being typed)
    (document.activeElement as HTMLElement).blur();
    w.pick(0);
    expect(document.activeElement).not.toBe(document.body);
    expect(w.d.contains(document.activeElement)).toBe(true);
  });

  it('keeps the keyboard in the window when the handle with it is drawn again, and when a level is measured from', async () => {
    const w = await open();
    const handle = (col: number) => w.d.querySelector<SVGElement>(`[data-hit-path="0"][data-hit-col="${col}"]`)!;
    handle(1).focus();
    expect(document.activeElement).toBe(handle(1));
    w.pick(1);
    expect(document.activeElement).toBe(handle(1));
    handle(1).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(handle(1));
    // measuring between two levels, with the keyboard nowhere
    [...w.d.querySelectorAll('button')].find((b) => /span/i.test(b.textContent! + b.title))!.click();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    w.pick(2);
    expect(w.d.contains(document.activeElement)).toBe(true);
  });

  it('a click on the level whose name is being typed leaves its Undo', async () => {
    const w = await open();
    w.write(w.name, 'new');
    w.pick(0);
    expect(document.activeElement).toBe(w.name);
    w.name.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(w.name.textContent).not.toBe('new');
  });

  it('a level clicked on the plot keeps its energy and its file value', async () => {
    const w = await open();
    w.type(w.energy, '10');
    w.pick(1);
    expect(w.energy.value).toBe('22');
    const v = await w.done();
    expect(gs(v)).toEqual([10, 22, 5, -8]);
    expect(v.paths[0].points.map((p) => p.eh)).toEqual([undefined, -101, -102, -103]);
  });

  it('a level clicked on the plot keeps its position', async () => {
    const w = await open();
    w.type(w.x, '0.4');
    w.pick(1);
    expect(w.x.value).toBe('1');
    expect((await w.done()).xs).toEqual([0.4, 1, 2, 3]);
  });

  it('a level clicked on the plot keeps its name', async () => {
    const w = await open();
    w.write(w.name, 'Start');
    w.pick(1);
    expect(w.name.textContent).toBe('TS');
    expect(names(await w.done())).toEqual(['Start', 'TS', 'Int', 'P']);
  });

  it('a level of another pathway keeps its own values and pathway name', async () => {
    const w = await open(2);
    w.write(w.route, 'Fast');
    w.pick(2, 1);
    expect(w.route.textContent).toBe('Route B');
    w.type(w.energy, '3');
    w.pick(1, 0);
    const v = await w.done();
    expect(v.paths.map((p) => p.name)).toEqual(['Fast', 'Route B']);
    expect([gs(v), gs(v, 1)]).toEqual([[0, 22, 5, -8], [1, 23, 3, -7]]);
  });

  // (the cursor still in the box: a press of the plot, a table cell, or a button pressed by a screen reader moves it later or not at all)
  it.each<[string, (w: Awaited<ReturnType<typeof open>>) => void, number, number[]]>([
    ['the next-state button', (w) => w.d.querySelector<HTMLButtonElement>('[data-act=next-state]')!.click(), 0, [10, 22, 5, -8]],
    ['the pathway button', (w) => w.d.querySelector<HTMLButtonElement>('[data-path-pill="1"]')!.click(), 1, [1, 23, 6, -7]],
    ['the arrow keys on a level', (w) => w.d.querySelector('[data-hit-path="0"][data-hit-col="2"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })), 0, [10, 22, 5.5, -8]],
    ['Enter on a level', (w) => w.d.querySelector('[data-hit-path="0"][data-hit-col="2"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), 0, [10, 22, 5, -8]],
    ['Tab on the plot', (w) => w.d.querySelector('svg.energy-stage-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })), 0, [10, 22, 5, -8]],
    ['a table cell', (w) => w.d.querySelectorAll('.energy-table tbody tr')[3].querySelector('[data-g]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 0, [10, 22, 5, -8]],
    ['a state being measured from', (w) => { w.d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click(); w.pick(2); }, 0, [10, 22, 5, -8]],
  ])('%s', async (_, go, path, want) => {
    const w = await open(2);
    w.type(w.energy, '10');
    go(w);
    const v = await w.done();
    expect(gs(v, path)).toEqual(want);
    expect(gs(v)[0]).toBe(10);
  });

  it('removing or adding a state leaves the others as they were', async () => {
    const w = await open();
    w.pick(1);
    w.type(w.energy, '30');
    w.d.querySelector<HTMLButtonElement>('[data-act=del-state]')!.click();
    expect(w.energy.value).toBe('5');
    w.type(w.energy, '6');
    w.write(w.name, 'Mid');
    w.d.querySelector<HTMLButtonElement>('[data-act=row]')!.click();
    expect([w.energy.value, w.name.textContent]).toEqual(['', '']);
    const v = await w.done();
    expect([names(v).slice(0, 3), gs(v).slice(0, 3)]).toEqual([['SM', 'Mid', 'P'], [0, 6, -8]]);
    expect(v.paths[0].points[3] ?? { label: '', g: null }).toMatchObject({ label: '', g: null });
  });

  it('Undo in the name box after another state is picked does not bring back the other name', async () => {
    const w = await open();
    w.write(w.name, 'Start');
    w.pick(1);
    w.name.focus();
    w.name.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(names(await w.done())).toEqual(['Start', 'TS', 'Int', 'P']);
  });

  it('typing on in the same box is not interrupted', async () => {
    const w = await open();
    w.type(w.energy, '1');
    w.type(w.energy, '1.');
    expect([w.energy.value, document.activeElement === w.energy]).toEqual(['1.', true]);
    w.write(w.name, 'Start ');
    expect([w.name.textContent, document.activeElement === w.name]).toEqual(['Start ', true]);
  });
});
