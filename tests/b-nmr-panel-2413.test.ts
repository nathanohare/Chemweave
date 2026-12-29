// @vitest-environment jsdom
//
// Batch 15 of the low findings (coordinators #2413): the NMR panel says what a list with no readable peak left out.
// The panel's "predicted" shifts are made up; what is checked is the text it shows.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';

vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { ShiftTable } from '../src/chem/nmr/lookup';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';

const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
Element.prototype.scrollIntoView ??= function () {};
window.requestAnimationFrame = () => 0;
const context = () => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } });
HTMLCanvasElement.prototype.getContext = context as never;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let k = 0; k < 8; k++) await tick(); };
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));

beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });


/** A shift table with no entries, in the shipped layout; the shifts come from predictAll below. */
function emptyTable(): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify({ version: 1, scale: { '13C': 50, '1H': 1000 }, params: { '13C': { maxr: 5, depth: 0 }, '1H': { maxr: 4, depth: 0 } }, sections: [] }));
  const pre = new Uint8Array(12 + head.length + ((8 - ((12 + head.length) % 8)) % 8));
  pre.set(new TextEncoder().encode('NMRH'));
  new DataView(pre.buffer).setUint32(4, 1, true);
  new DataView(pre.buffer).setUint32(8, head.length, true);
  pre.set(head, 12);
  return pre.buffer;
}
const hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 12 });
const atom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
const bond = (u: number, v: number) => ({ u, v, o: 1, ez: null, ring: false });
const graphOf = (...els: [string, number][]): NamerGraph => ({ atoms: els.map(([el, h]) => atom(el, h)), bonds: els.slice(1).map((_, k) => bond(k, k + 1)) });
const molOf = (g: NamerGraph) => ['', '', '', `${String(g.atoms.length).padStart(3)}${String(g.bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...g.atoms.map((a, k) => `    ${k}.0000    0.0000    0.0000 ${a.el.padEnd(2)}  0  0`), ...g.bonds.map((b) => `${String(b.u + 1).padStart(3)}${String(b.v + 1).padStart(3)}  1  0`), 'M  END'].join('\n');
const ethanol = graphOf(['C', 3], ['C', 2], ['O', 1]);

function panelSetup(graphs: NamerGraph[] = [ethanol], extra: Partial<NmrHost> = {}) {
  localStorage.setItem('ci-nmr-auto', '1');
  localStorage.setItem('ci-nmr-open', '1');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => emptyTable() })));
  vi.spyOn(ShiftTable.prototype, 'predictAll').mockImplementation((g) => g.atoms.map((a, i) => ({
    atom: i, c13: a.el === 'C' ? hit(20 * a.h + 5) : null, h1: a.el === 'C' && a.h ? hit(a.h) : null, hCount: a.h,
  })));
  const mols = graphs.map(molOf);
  const host = {
    url: 'nmr.bin', graph: vi.fn(async (m: string) => ({ graph: graphs[mols.indexOf(m)] ?? null })),
    redraw: vi.fn(), copy: vi.fn(async (_: string) => {}), flash: vi.fn(), ...extra,
  };
  const nmr = new NmrPanel(host as NmrHost);
  const root = document.createElement('div');
  root.id = 'analysis-section';
  root.innerHTML = graphs.map(() => '<div class="frag"><div class="an-buttons"></div></div>').join('');
  document.body.append(root);
  let first = 0;
  const items = graphs.map((g, k) => { const map = g.atoms.map((_, a) => first + a); first += g.atoms.length; return { molblock: mols[k], map }; });
  const attach = () => {
    for (const d of root.querySelectorAll('details.nmr')) d.remove();
    nmr.attach(root, items);
  };
  attach();
  const section = (i = 0) => root.querySelectorAll<HTMLDetailsElement>('details.nmr')[i];
  const press = (cls: string, i = 0) => section(i).querySelector<HTMLButtonElement>(cls)!.click();
  const solvent = (v: string) => { const s = section().querySelector<HTMLSelectElement>('.nmr-solvent')!; s.value = v; fire(s, 'change'); };
  const paste = (text: string) => { const ta = section().querySelector<HTMLTextAreaElement>('.ck-box textarea')!; ta.value = text; fire(ta); };
  return { nmr, host, root, attach, section, press, solvent, paste };
}

describe('Check NMR Data ▸ two lists in one report', () => {
  it('says what the list with no readable peak left out', async () => {
    const p = panelSetup([ethanol]);
    await settle();
    p.press('.nmr-check');
    p.paste('1H NMR (400 MHz, CDCl3) δ 3.70 (q, 2H), 1.22 (t, 3H). 13C NMR (101 MHz, CDCl3) δ 401.0.');
    p.press('.ck-run');
    await settle();
    expect(document.body.textContent).toContain('¹³C list: 401.0 was left out: outside the range of this nucleus’s shifts.');
  });
});
