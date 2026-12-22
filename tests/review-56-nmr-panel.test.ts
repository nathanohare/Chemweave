// @vitest-environment jsdom
//
// V02-48: with "Predict NMR as soon as a structure is selected" off (the default), any edit to the drawing made the Analysis
// panel's sections again, closed, and the open Spectrum window went blank until its section was opened again. The window now
// follows its structure; with the window closed an edit works nothing out.
// The shift table is a one-line stand-in with no entries (as in review-batch14-nmr.test.ts): what is checked is when the
// panel predicts, not what it predicts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';

vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';

class RO { observe() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => { setTimeout(() => cb(0), 0); return 1; };
beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; });
const settle = async () => { for (let k = 0; k < 8; k++) await new Promise((r) => setTimeout(r, 0)); };

/** A table with no entries, in the shipped layout (header, then the sections' arrays). */
function emptyTable(): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify({ version: 1, scale: { '13C': 50, '1H': 1000 }, params: { '13C': { maxr: 5, depth: 0 }, '1H': { maxr: 4, depth: 0 } }, sections: [] }));
  const pre = new Uint8Array(12 + head.length + ((8 - ((12 + head.length) % 8)) % 8));
  pre.set(new TextEncoder().encode('NMRH'));
  new DataView(pre.buffer).setUint32(4, 1, true);
  new DataView(pre.buffer).setUint32(8, head.length, true);
  pre.set(head, 12);
  return pre.buffer;
}
const atom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
const bond = (u: number, v: number) => ({ u, v, o: 1, ez: null, ring: false });
const block = (els: string[]) => ['', '', '', `  ${els.length}  ${els.length - 1}  0  0  0  0  0  0  0  0999 V2000`,
  ...els.map((el, k) => `    ${k}.0000    0.0000    0.0000 ${el}   0  0`), ...els.slice(1).map((_, k) => `  ${k + 1}  ${k + 2}  1  0`), 'M  END'].join('\n');
type G = { graph: NamerGraph };
// ethanol CH3CH2OH and propan-1-ol CH3CH2CH2OH
const ethanol: G = { graph: { atoms: [atom('C', 3), atom('C', 2), atom('O', 1)], bonds: [bond(0, 1), bond(1, 2)] } };
const propanol: G = { graph: { atoms: [atom('C', 3), atom('C', 2), atom('C', 2), atom('O', 1)], bonds: [bond(0, 1), bond(1, 2), bond(2, 3)] } };
const ETHANOL = block(['C', 'C', 'O']), PROPANOL = block(['C', 'C', 'C', 'O']);
/** A structure as the panel gets it: its atoms in the drawing are numbered from `from`. */
const itemOf = (molblock: string, from = 0, drawing?: object) => ({ molblock, map: (molblock === ETHANOL ? [0, 1, 2] : [0, 1, 2, 3]).map((k) => from + k), ...(drawing ? { drawing } : {}) });

/** The panel with the default settings: nothing predicted until a section is opened. */
function setup() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => emptyTable() })));
  const graph = vi.fn(async (m: string): Promise<G> => (m === ETHANOL ? ethanol : propanol));
  const nmr = new NmrPanel({ url: 'nmr.bin', graph, redraw: vi.fn(), copy: vi.fn(async () => {}), flash: vi.fn() } as unknown as NmrHost);
  /** What every edit to the drawing does: the section is made again and attached. */
  const edit = (...mols: (string | ReturnType<typeof itemOf>)[]) => {
    document.querySelector('#analysis-section')?.remove();
    const root = document.createElement('div');
    root.id = 'analysis-section';
    root.innerHTML = mols.map(() => '<div class="frag"><div class="an-buttons"></div></div>').join('');
    document.body.append(root);
    // (main.ts: the old sections go at once, the new ones come when the analysis is done)
    nmr.attach(root, []);
    nmr.attach(root, mols.map((m) => (typeof m === 'string' ? itemOf(m) : m)));
  };
  const section = (k = 0) => document.querySelectorAll<HTMLDetailsElement>('details.nmr')[k];
  const openWindow = async (k = 0) => {
    section(k).open = true;
    await settle();
    section(k).querySelector<HTMLElement>('.nmr-popout')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    // (the preference goes back to the default, as for a person who opened the section by hand once)
    localStorage.removeItem('ci-nmr-open');
    localStorage.removeItem('ci-nmr-auto');
  };
  const win = () => document.querySelector<HTMLElement>('.nmr-spec-win')!;
  const blank = () => !win().querySelector('.nmr-spec-svg svg');
  return { nmr, graph, edit, section, openWindow, win, blank };
}

describe('V02-48: the Spectrum window follows its structure', () => {
  it('shows a spectrum after an edit though the section came back closed', async () => {
    const t = setup();
    t.edit(ETHANOL);
    await t.openWindow();
    expect(t.blank()).toBe(false);
    t.edit(ETHANOL);
    expect(t.section().open).toBe(false);
    await settle();
    expect(t.blank()).toBe(false);
    t.edit(PROPANOL);
    await settle();
    expect(t.blank()).toBe(false);
    expect(t.graph).toHaveBeenLastCalledWith(PROPANOL);
  });

  it('works nothing out on an edit once the window is closed, nor for the structures it does not show', async () => {
    const t = setup();
    t.edit(ETHANOL, PROPANOL);
    await t.openWindow();
    t.graph.mockClear();
    t.edit(ETHANOL, PROPANOL);
    await settle();
    expect(t.graph.mock.calls.map((c) => c[0])).toEqual([ETHANOL]);
    t.graph.mockClear();
    t.win().querySelector<HTMLElement>('.nmr-spec-close')!.click();
    t.edit(ETHANOL, PROPANOL);
    await settle();
    expect(t.graph).not.toHaveBeenCalled();
  });

  it('ignores a slow prediction that lands after another edit', async () => {
    const t = setup();
    t.edit(ETHANOL);
    await t.openWindow();
    let late!: (g: G) => void;
    t.graph.mockImplementationOnce(() => new Promise<G>((r) => { late = r; }));
    t.edit(ETHANOL);
    await settle();
    t.edit(PROPANOL);
    await settle();
    const after = t.win().innerHTML;
    const body = t.section().innerHTML;
    late(ethanol);
    await settle();
    expect(t.blank()).toBe(false);
    expect(t.win().innerHTML).toBe(after);
    expect(t.section().innerHTML).toBe(body);
  });

  it('predicts again for a new solvent with the section closed', async () => {
    const t = setup();
    t.edit(ETHANOL);
    await t.openWindow();
    t.edit(ETHANOL);
    await settle();
    const sel = t.section().querySelector<HTMLSelectElement>('.nmr-solvent')!;
    sel.value = 'DMSO-d6';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(t.blank()).toBe(false);
  });

  it('goes on with its own structure when one before it is deleted, never with the one now in its place', async () => {
    const t = setup();
    const [a, b, c] = [itemOf(ETHANOL), itemOf(PROPANOL, 10), itemOf(ETHANOL, 20)];
    t.edit(a, b, c);
    await t.openWindow(1);
    t.graph.mockClear();
    t.edit(b, c);
    await settle();
    expect(t.blank()).toBe(false);
    // (only the window's structure is predicted: its section is closed)
    expect(t.graph.mock.calls.map((x) => x[0])).toEqual([PROPANOL]);
    // (an edit to it, now with other atoms too, is followed as well)
    t.graph.mockClear();
    t.edit(c, { molblock: ETHANOL, map: [11, 12, 40] });
    await settle();
    expect(t.blank()).toBe(false);
    t.section(1).open = true;
    await settle();
    expect(t.win().textContent).not.toMatch(/no longer selected/);
  });

  it('does not take a compound joined to its structure for a while, then cut off again, for its own', async () => {
    const t = setup();
    const [a, b] = [itemOf(ETHANOL), itemOf(PROPANOL, 10)];
    t.edit(a, b);
    await t.openWindow();
    t.edit({ molblock: PROPANOL, map: [0, 1, 2, 10, 11, 12, 13] });
    await settle();
    expect(t.blank()).toBe(false);
    t.edit(b);
    await settle();
    expect(t.blank()).toBe(true);
    expect(t.win().textContent).toMatch(/no longer selected/);
  });

  it('says so when its structure is gone, and shows it again when it is back', async () => {
    const t = setup();
    const [a, b] = [itemOf(ETHANOL), itemOf(PROPANOL, 10)];
    t.edit(a, b);
    await t.openWindow(1);
    t.graph.mockClear();
    t.edit(a);
    await settle();
    expect(t.blank()).toBe(true);
    expect(t.graph).not.toHaveBeenCalled();
    expect(t.win().textContent).toMatch(/no longer selected, or was deleted/);
    // (opening the section of another compound doesn't bring that one into the window)
    t.section().open = true;
    await settle();
    expect(t.blank()).toBe(true);
    t.edit();
    await settle();
    expect(t.blank()).toBe(true);
    // (Undo)
    t.edit(a, b);
    await settle();
    expect(t.blank()).toBe(false);
  });

  it('takes no structure of another drawing for its own, though its atoms have the same numbers', async () => {
    const t = setup();
    const one = {}, two = {};
    t.edit(itemOf(ETHANOL, 0, one));
    await t.openWindow();
    t.edit(itemOf(PROPANOL, 0, two));
    await settle();
    expect(t.blank()).toBe(true);
    t.edit(itemOf(ETHANOL, 0, one));
    await settle();
    expect(t.blank()).toBe(false);
  });
});
