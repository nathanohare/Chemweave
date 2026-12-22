// @vitest-environment jsdom
//
// Issues #1522 and #1551: NMR panel, Spectrum window, Properties section, Lab Calculator and Mass
// Fragmentation fixes. One describe for each line of changes/a-nmrui-1522.md that isn't about the
// desktop app's xtb (tested in src-tauri/src/xtb.rs), in its order; each has a test that fails on the
// code before the fix.
//
// The shifts the NMR panel "predicts" here are made up (every carbon and hydrogen of an element and
// hydrogen count alike): what is checked is when the panel works and what it writes, not the values.
// The other numbers are hand-worked: 100 °C is 212 °F (× 9/5 + 32), 10 mmHg is 1333.22 Pa (1 mmHg is
// 133.322 Pa), equivalents are an amount over the limiting reagent's, and c1V1 = c2V2.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';

const gap = vi.hoisted(() => ({ of: {} as Record<number, number> }));
vi.mock('../src/chem/nmr/spectrum', async (orig) => ({ ...await orig<typeof import('../src/chem/nmr/spectrum')>(), predictedGaps: () => ({ ...gap.of }) }));
vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';
import { ShiftTable } from '../src/chem/nmr/lookup';
import { sampleSpectrumData, setNmrSpectrumMhz, SpectrumWindow } from '../src/ui/nmr-spectrum';
import { analysisHtml } from '../src/ui/analysis-panel';
import { askLabCalc } from '../src/ui/analysis-settings';
import { DEFAULT_ANALYSIS, parseAnalysisPrefs } from '../src/chem/analysis-prefs';
import { newCalc } from '../src/chem/bench';
import { captionPlaces } from '../src/chem/fragments';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
Element.prototype.scrollIntoView ??= function () {};
// (no frames are painted: jsdom has no canvas context)
window.requestAnimationFrame = () => 0;
const context = () => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } });
HTMLCanvasElement.prototype.getContext = context as never;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let k = 0; k < 8; k++) await tick(); };
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));

beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; gap.of = {}; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

// ---- the NMR section ---------------------------------------------------------------------------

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

describe('Check Data when the gaps of a CH2 arrive', () => {
  const H_LIST = '1H NMR (400 MHz, CDCl3) δ 3.70 (m, 2H), 1.22 (t, 3H)';
  it('keeps the nucleus shown when the structure is selected again', async () => {
    gap.of = { 1: 0.3 };
    const p = panelSetup();
    await settle();
    p.press('.nmr-check');
    p.paste(H_LIST);
    p.press('.ck-run');
    await settle();
    p.press('.nmr-nuc button[data-nuc="13C"]');
    p.attach();
    await settle();
    expect(localStorage.getItem('ci-nmr-nuc')).toBe('13C');
    // (and the 1H list was still matched to the CH2's two protons)
    const checks = (p.nmr as unknown as { checkState(i: number, m: boolean): { results: Map<string, { pred: unknown[] }> } }).checkState(0, false).results;
    expect(checks.get('1H')!.pred).toHaveLength(3);
  });
  it('leaves an open paste box open, with what is typed in it', async () => {
    gap.of = { 1: 0.3 };
    const p = panelSetup();
    await settle();
    p.press('.nmr-check');
    p.paste(H_LIST);
    p.press('.ck-run');
    await settle();
    p.press('.ck-edit');
    p.paste(`${H_LIST}, 2.6`);
    p.attach();
    await settle();
    expect(p.section().querySelector<HTMLTextAreaElement>('.ck-box textarea')?.value).toBe(`${H_LIST}, 2.6`);
  });
});

describe('Esc, Delete and Backspace in the Spectrum window', () => {
  const setup = () => {
    const doc = new Doc();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), stage = document.createElement('div');
    stage.append(scene, overlay);
    document.body.append(stage);
    const ed = new Editor(doc, new Renderer(scene, overlay), stage);
    ed.setTool('select');
    const id = doc.edit('Draw', () => { const a = doc.addAtom(100, 100).id; doc.addBond(a, doc.addAtom(120, 100).id, 1); return a; });
    ed.selectAll();
    expect(ed.hasSelection()).toBe(true);
    return { doc, ed, id };
  };
  const spectrum = () => {
    const win = new SpectrumWindow({ data: () => sampleSpectrumData(400, false), hover: () => {}, copyPicture: async () => {}, putOnCanvas: () => {}, flash: () => {}, closed: () => {} });
    win.open(null);
    return { win, plot: win.el.querySelector('.nmr-spec-plot')! };
  };
  it('leave the drawing and its selection alone', () => {
    const { doc, ed, id } = setup(), { win, plot } = spectrum();
    key(plot, 'Delete');
    expect(doc.atoms.has(id)).toBe(true);
    key(plot, 'Backspace');
    expect(doc.atoms.has(id)).toBe(true);
    key(plot, 'Escape');
    expect(win.visible).toBe(false);
    expect(ed.hasSelection()).toBe(true);
    // (on the drawing itself Delete still deletes)
    key(document.body, 'Delete');
    expect(doc.atoms.has(id)).toBe(false);
  });
  it('and keep the same keys in the template window and the reference list from the drawing', () => {
    const { doc, id } = setup();
    for (const cls of ['template-window', 'refs-box']) {
      const box = document.createElement('div'), b = document.createElement('button');
      box.className = cls;
      box.append(b);
      document.body.append(box);
      key(b, 'Delete');
      expect(doc.atoms.has(id), cls).toBe(true);
    }
  });
});

describe('Properties section in the units chosen in Settings', () => {
  const joback = { tb: 373.15, tm: 273.15, tc: 373.15, pc: 40, vc: 300, hf: 1, gf: 1, cp: 1, hvap: 1, hfus: 1, groups: {} };
  const html = (units: object, vp: number) => {
    const props = { counts: { C: 2, H: 6 }, weights: {}, clogp: 1, mr: 1, tpsa: 0, hbd: 0, hba: 0, rotb: 0, heavy: 2, fsp3: 1, joback, logS: null, vp, henry: null, pka: [], density: null };
    const box = document.createElement('div');
    box.innerHTML = analysisHtml({ formula: 'C2H6', exact: 30.047, mw: 30.07, charge: 0, smiles: '', props } as never, 0, '[M+H]+', { prefs: { ...DEFAULT_ANALYSIS, units: units as never } });
    const rows = [...box.querySelectorAll('details.props tr')];
    return (name: string) => rows.find((r) => r.querySelector('th')?.textContent === name)?.querySelector('td')?.innerHTML;
  };
  it('writes °F and mmHg', () => {
    const cell = html({ temp: '°F', pressure: 'mmHg' }, 1333.22);
    expect(cell('Boiling point (est.)')).toBe('212 °F');
    expect(cell('Melting point (est.)')).toBe('32 °F');
    expect(cell('Critical temperature')).toBe('212 °F');
    expect(cell('Vapor pressure')).toBe('10 mmHg');
  });
  it('writes °C and kPa, a very low pressure with its power of ten raised', () => {
    const cell = html({ temp: '°C', pressure: 'kPa' }, 0.02);
    expect(cell('Boiling point (est.)')).toBe('100 °C');
    expect(cell('Vapor pressure')).toBe('2.0 × 10<sup>−5</sup> kPa');
  });
});

describe('A lab calculation saved with no amount', () => {
  it.each(['', '0', '-1'])('keeps the amount and scale it had when they are "%s"', async (typed) => {
    const c = { ...newCalc('1'), amount: 2, scale: 3 };
    const got = askLabCalc(c, null, () => ({}), parseAnalysisPrefs({ calcs: [c] }));
    await tick();
    const ask = document.querySelector('dialog.ask')!;
    for (const f of ['amount', 'scale']) ask.querySelector<HTMLInputElement>(`[data-field="${f}"] input`)!.value = typed;
    ask.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const { calc } = (await got)!;
    expect(calc.amount).toBe(2);
    expect(calc.scale).toBe(3);
  });
});

// ---- Lab Calculator ----------------------------------------------------------------------------

function calc(look: 'standard' | 'guided') {
  const pane = new LabCalculatorPane({ look });
  const root: HTMLElement = pane.box.el;
  if (!root.isConnected) document.body.append(root);
  const all = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')].filter((r) => r.querySelector('span')!.firstChild?.textContent === label).map((r) => r.querySelector('input')!);
  const type = (input: HTMLInputElement, v: string) => { input.focus(); input.value = v; fire(input); };
  return { pane, root, all, type };
}

describe('Lab Calculator: the purity after another compound is picked', () => {
  // ethanol, 46.07 g/mol, then benzene, 78.11 g/mol (CRC Handbook of Chemistry and Physics)
  it('goes back to 100% in both tabs', () => {
    const { pane, all, type } = calc('standard');
    pane.setStructure({ label: 'C2H6O', mw: 46.07 });
    const [a, b] = all('Purity');
    type(a, '70');
    type(b, '80');
    pane.setStructure({ label: 'C6H6', mw: 78.11 });
    expect([a.value, b.value]).toEqual(['100', '100']);
  });
  it('keeps one typed before any compound was picked', () => {
    const { pane, all, type } = calc('standard');
    const [a] = all('Purity');
    type(a, '70');
    pane.setStructure({ label: 'C2H6O', mw: 46.07 });
    expect(a.value).toBe('70');
  });
});

describe('Lab Calculator: calculated equivalents', () => {
  it('go when the amount they came from is cleared', () => {
    const { all, type } = calc('standard');
    const [known] = all('Known amount'), [lim] = all('Limiting reagent'), [eq] = all('Equivalents');
    type(lim, '1');
    type(known, '2');
    expect(eq.value).toBe('2');
    type(known, '');
    expect(eq.value).toBe('');
    type(lim, '5');
    expect(eq.value).toBe('');
    type(known, '10');
    expect(eq.value).toBe('2');
  });
  it('go when the amount can\'t be worked out, and when the limiting reagent is 0', () => {
    const { all, type } = calc('standard');
    const [mw] = all('Mol. wt.'), [mass] = all('Mass'), [lim] = all('Limiting reagent'), [eq] = all('Equivalents');
    type(mw, '100');
    type(lim, '1');
    type(mass, '200');
    expect(eq.value).toBe('2');
    type(mw, '');
    expect(eq.value).toBe('');
    type(mw, '100');
    expect(eq.value).toBe('2');
    type(lim, '0');
    expect(eq.value).toBe('');
  });
  it('typed ones stay', () => {
    const { all, type } = calc('standard');
    const [known] = all('Known amount'), [eq] = all('Equivalents');
    type(eq, '1.5');
    type(known, '');
    expect(eq.value).toBe('1.5');
  });
});

describe('Lab Calculator: equivalents taken as the known value', () => {
  it('stay while the limiting reagent is retyped', () => {
    const { root, all, type } = calc('guided');
    const value = root.querySelector<HTMLInputElement>('.calc-guided-only input')!;
    const [lim] = all('Limiting reagent'), [eq] = all('Equivalents');
    type(lim, '1');
    type(value, '2');
    expect(eq.value).toBe('2');
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Equiv')!.click();
    type(lim, '');
    expect(eq.value).toBe('2');
    type(lim, '5');
    expect(value.value).toBe('2');
    expect(all('Known amount')[0].value).toBe('10');
  });
});

describe('Lab Calculator: a dilution value typed over the solved one', () => {
  it('is no longer marked as solved', () => {
    const { root, type } = calc('standard');
    const boxes = [...root.querySelectorAll<HTMLElement>('.calc-dl-grid label.calc-row')]; // c1, V1, c2, V2
    ['10', '1', '2'].forEach((v, k) => type(boxes[k].querySelector('input')!, v));
    const v2 = boxes[3];
    expect(v2.querySelector('input')!.value).toBe('5');
    expect(v2.textContent).toContain('= solved');
    type(v2.querySelector('input')!, '8');
    expect(v2.textContent).not.toContain('= solved');
    expect(v2.classList.contains('calc-answer')).toBe(false);
  });
});

// ---- solvents, folded sections, the SI text and the frequency ----------------------------------

describe('SI text and the library just after a solvent change', () => {
  it('name the solvent the shifts are for', async () => {
    const saveSpectra = vi.fn(async (_m: string, _e: { text: string; solvent: string }[]) => {});
    const p = panelSetup([ethanol], { saveSpectra });
    await settle();
    // the new prediction is still being made
    p.host.graph.mockImplementation(() => new Promise(() => {}));
    p.solvent('DMSO-d6');
    p.press('.nmr-copy');
    p.press('.nmr-save');
    expect(p.host.copy.mock.calls[0][0]).toContain('CDCl₃');
    expect(p.host.copy.mock.calls[0][0]).not.toContain('DMSO');
    expect(saveSpectra.mock.calls[0][1][0]).toMatchObject({ solvent: 'CDCl3', text: expect.stringContaining('CDCl₃') });
  });
  it('a list checked meanwhile is checked again for the new solvent', async () => {
    const p = panelSetup();
    await settle();
    let go = () => {};
    p.host.graph.mockImplementation(() => new Promise((r) => { go = () => r({ graph: ethanol }); }));
    p.solvent('DMSO-d6');
    p.press('.nmr-check');
    p.paste('1H NMR (400 MHz, DMSO-d6) δ 3.44 (q, 2H), 1.06 (t, 3H)');
    p.press('.ck-run');
    await settle();
    go();
    await settle();
    expect(p.section().querySelector('.nmr-body')!.textContent).not.toContain('Select DMSO-d₆ above');
    // (matched to the new prediction's rows, not left on the old ones)
    const inner = p.nmr as unknown as { shown: Map<number, { rows: unknown }>; checkState(i: number, m: boolean): { results: Map<string, { basis: unknown }> } };
    expect(inner.checkState(0, false).results.get('1H')!.basis).toBe(inner.shown.get(0)!.rows);
  });
});

describe('A solvent chosen in the Spectrum window with the NMR section folded', () => {
  it('is predicted, and the window shows it', async () => {
    const p = panelSetup();
    await settle();
    p.nmr.ribbon('window');
    p.section().open = false;
    await settle();
    const sel = document.querySelector<HTMLSelectElement>('.nmr-spec-solvent')!;
    sel.value = 'DMSO-d6';
    fire(sel, 'change');
    await settle();
    const inner = p.nmr as unknown as { shown: Map<number, { solvent: string }>; win: { d: unknown } };
    expect(inner.shown.get(0)!.solvent).toBe('DMSO-d6');
    expect(inner.win.d).not.toBeNull();
    expect(p.section().open).toBe(false);
  });
  it('predicts nothing for a folded section with no window open', async () => {
    const p = panelSetup();
    await settle();
    p.section().open = false;
    await settle();
    const n = p.host.graph.mock.calls.length;
    p.solvent('DMSO-d6');
    await settle();
    expect(p.host.graph.mock.calls.length).toBe(n);
  });
});

describe('Show on Drawing with one of two NMR sections folded', () => {
  const drawn = (p: ReturnType<typeof panelSetup>) => {
    const at = new Set<number>();
    p.nmr.drawMarks(context() as never, 1, (id) => { at.add(id); return { x: 20 * id, y: 0 }; }, () => [], '#000');
    return [...at].sort((a, b) => a - b);
  };
  it('keeps the shifts and the hover marks of the other structure', async () => {
    const p = panelSetup([ethanol, graphOf(['C', 3], ['C', 3])]); // atoms 0 to 2, and 3 and 4
    await settle();
    p.press('.nmr-marks');
    expect(drawn(p)).toEqual([0, 1, 2, 3, 4]);
    p.section(0).open = false;
    await settle();
    expect(drawn(p)).toEqual([3, 4]);
    p.press('.nmr-marks', 1);
    p.section(1).querySelector('[data-row]')!.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    expect(drawn(p)).toEqual([3, 4]);
    p.section(1).open = false;
    await settle();
    expect(drawn(p)).toEqual([]);
  });
});

describe('SI text of a compound with no signals of a nucleus', () => {
  it('leaves that nucleus out', async () => {
    const p = panelSetup([graphOf(['C', 0], ['C', 0])]);
    await settle();
    p.press('.nmr-copy');
    expect(p.host.copy).toHaveBeenCalledWith('¹³C NMR (101 MHz, CDCl₃) δ 5.0.');
  });
  it('copies nothing when no nucleus has a signal', async () => {
    const p = panelSetup([graphOf(['O', 2])]);
    await settle();
    p.press('.nmr-copy');
    expect(p.host.copy).not.toHaveBeenCalled();
    expect(p.host.flash).toHaveBeenCalledWith('No predicted signals to copy.');
  });
});

describe('Spectrum window: the frequency changed in NMR Settings', () => {
  it('shows in its MHz list', async () => {
    const p = panelSetup();
    await settle();
    p.nmr.ribbon('window');
    const list = document.querySelector<HTMLSelectElement>('.nmr-spec-mhz')!;
    expect(list.value).toBe('400');
    setNmrSpectrumMhz(600);
    p.nmr.settingsChanged(p.root);
    expect(list.value).toBe('600');
  });
});

describe('Mass Fragmentation captions on the same side of the line', () => {
  const size = 10, wide = 40;
  const box = { x1: -60, y1: -30, x2: 60, y2: 30 };
  type At = { x: number; y: number };
  // a caption is two lines of text: one above its place (its first baseline) and one below
  const apart = (a: At, b: At) => a.x + wide <= b.x || b.x + wide <= a.x || a.y + size * 1.5 <= b.y - size || b.y + size * 1.5 <= a.y - size;
  const check = (p: At, q: At, centers: At[]) => {
    const at = captionPlaces(p, q, centers, centers.map(() => wide), size, box);
    at.forEach((a, i) => {
      expect(a.x + wide < box.x1 || a.x > box.x2 || a.y + size * 1.5 < box.y1 || a.y - size > box.y2, `caption ${i} clears the structure`).toBe(true);
      for (let j = 0; j < i; j++) expect(apart(at[j], a), `captions ${j} and ${i} are apart`).toBe(true);
    });
    return at;
  };
  it('are not printed on each other when the line ends within the structure', () => {
    // a line down across two bonds: two pieces on its left, one on its right
    const [a, b, c] = check({ x: 0, y: -40 }, { x: 0, y: 10 }, [{ x: -20, y: -15 }, { x: 20, y: 0 }, { x: -20, y: 15 }]);
    expect(a.x + wide).toBeLessThan(0);
    expect(c.x + wide).toBeLessThan(0);
    expect(b.x).toBeGreaterThan(0);
  });
  it('are apart also for a line that is level or slanted, with three pieces on a side', () => {
    const sides = [{ x: -20, y: -20 }, { x: 0, y: -22 }, { x: 20, y: -20 }, { x: 0, y: 25 }];
    check({ x: -40, y: 0 }, { x: 40, y: 0 }, sides);
    check({ x: 40, y: 0 }, { x: -40, y: 0 }, sides);
    check({ x: -40, y: -10 }, { x: 30, y: 10 }, sides);
    check({ x: 30, y: -25 }, { x: -20, y: 20 }, sides);
  });
});
