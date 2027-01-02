// @vitest-environment jsdom
//
// Fixes from an outside review of the chemistry windows: the Energy Diagram window (Position follows
// a dragged species, energies typed by hand on a unit change, imports into the pathway last worked
// in, ‡ added after a 2-D layout, three decimals, a fresh import, live brackets with decimal commas,
// "_in_" in file names), the Newman Projection window (a failed search, Reverse Direction on the
// Energy Chart tab, a failed 3-D engine search), the vapor pressure's temperature, the Compound Library
// (a compound the filter hides, tags through SD files, big SD files) and the Knowledge Base (a
// drawn structure searched as one, imported tables kept by another window).
//
// Energies are made up in the test itself from textbook unit conversions: 1 Eh = 627.5095 kcal/mol
// = 2625.4996 kJ/mol (CODATA 2018, the hartree energy). The structures are ethanol and water.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// the drawings themselves are not what is checked here
vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

import { askEnergy, reactionOrder } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { askNewman, type NewmanChoice, type NewmanHost } from '../src/ui/newman-dialog';
import type { NewmanConformer } from '../src/chem/newman';
import type { ChartHost } from '../src/ui/newman-chart-tab';
import { analysisHtml, benchValues } from '../src/ui/analysis-panel';
import type { Compound } from '../src/chem/pubchem';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { CompoundLibraryWindow, addStructures, compoundSdf, newCompound, type CompoundLibraryHost } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { KnowledgeBaseWindow, type KbDrawing, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import type { Contents } from '../src/model';
// (loaded ahead: the window loads its SD reader the first time a file is imported)
import '../src/io/sheet-files';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); vi.unstubAllGlobals(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));

// ---- Energy Diagram ---------------------------------------------------------------------------

const base = (paths: EnergyData['paths'], more: Partial<EnergyData> = {}): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180, paths, ...more,
});
const energyWindow = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

/** A made-up Gaussian log of water: its electronic energy only (no frequency job). */
const gLog = (scf: number) => [
  ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------', ' #p b3lyp/6-31g(d)',
  ' ----------------------------------------------------------------------',
  '                          Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  '      1          8           0        0.000000    0.000000    0.117000',
  '      2          1           0        0.000000    0.757000   -0.469000',
  '      3          1           0        0.000000   -0.757000   -0.469000',
  ' ---------------------------------------------------------------------',
  ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };
const importFiles = async (d: HTMLDialogElement, files: File[]) => {
  const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  fire(input, 'change');
  for (let i = 0; i < 5; i++) await tick();
};

describe('Energy Diagram: a species dragged to another row', () => {
  it('takes its Position with it', async () => {
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 5 }, { label: 'C', g: -2 }] }], { xs: [0, 5, 10] }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const rows = d.querySelectorAll('.energy-table tbody tr');
    rows[0].querySelector('.energy-grip')!.dispatchEvent(new Event('dragstart', { bubbles: true }));
    rows[2].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.label)).toEqual(['B', 'C', 'A']);
    expect(out.xs).toEqual([5, 10, 0]);
  });
});

describe('Energy Diagram: changing the energy unit', () => {
  it('keeps energies typed by hand as typed, and says so', async () => {
    // A and B from files, 0.01 Eh apart (0.01 × 627.5095 = 6.275 kcal/mol); C typed by hand
    const got = askEnergy(base([{ name: '', color: '#000000', points: [
      { label: 'A', g: 0, eh: -76.400, ehs: { E: -76.400 } },
      { label: 'B', g: 6.275, eh: -76.390, ehs: { E: -76.390 } },
      { label: 'C', g: 10.5 },
    ] }], { quantity: 'ΔE' }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kJ/mol';
    fire(unit, 'change');
    const note = d.querySelector<HTMLElement>('.energy-unit-note')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('Energies typed as plain numbers are kept as entered and now read as kJ/mol');
    submit(d);
    const out = (await got)!;
    expect(out.unit).toBe('kJ/mol');
    // B converted: 0.01 × 2625.4996 = 26.255 kJ/mol; C as typed
    expect(out.paths[0].points[1].g).toBeCloseTo(26.255, 3);
    expect(out.paths[0].points[2].g).toBe(10.5);
  });
});

describe('Energy Diagram: Import Gaussian/ORCA', () => {
  it('goes into the pathway whose energy was last typed in, after the table was drawn again', async () => {
    const got = askEnergy(base([
      { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'P', g: -5 }] },
      { name: 'B', color: '#cc0000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
    ], { quantity: 'ΔE' }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    // an energy of pathway B, then + Species (the table is drawn again)
    d.querySelector<HTMLElement>('.energy-table tbody input[data-g="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=row]')!.click();
    await importFiles(d, [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))]);
    submit(d);
    const out = (await got)!;
    // pathway A is as it was
    expect(out.paths[0].points.slice(0, 2).map((p) => [p.label, p.g])).toEqual([['SM', 0], ['P', -5]]);
    // pathway B has the files: 0.01 Eh × 627.5095 kcal/mol per Eh = 6.275 kcal/mol
    expect(out.paths[1].points.slice(0, 2).map((p) => p.eh)).toEqual([-76.50, -76.49]);
    expect(out.paths[1].points[1].g).toBeCloseTo(6.275, 3);
  });

  it('a fresh import drops the preset table\'s positions and brackets', async () => {
    const got = askEnergy(null, { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const x = d.querySelector<HTMLInputElement>('.energy-table tbody input[data-x]')!;
    x.value = '3';
    fire(x);
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    const svg = d.querySelector<SVGSVGElement>('svg.energy-stage-overlay')!;
    svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="0"]')!.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
    svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="1"]')!.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
    expect(d.querySelectorAll('.energy-span-chip').length).toBe(1);
    await importFiles(d, [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))]);
    expect(d.querySelectorAll('.energy-span-chip').length).toBe(0);
    submit(d);
    const out = (await got)!;
    expect(out.xs).toBeUndefined();
    expect(out.brackets).toEqual([]);
  });

  it('keeps three decimals of an energy read from a file', async () => {
    // 0.001 Eh apart: 0.001 × 627.5095 = 0.6275 kcal/mol, 0.628 to three decimals (0.63 to two)
    const got = askEnergy(base([{ name: '', color: '#000000', points: [
      { label: 'A', g: 0, eh: -76.400, ehs: { E: -76.400 } },
      { label: 'B', g: 2.63, eh: -76.399, ehs: { E: -76.399 } },
    ] }], { quantity: 'ΔE', unit: 'kJ/mol', digits: 3 }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kcal/mol';
    fire(unit, 'change');
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points[1].g).toBeCloseTo(0.628, 3);
  });
});

describe('Energy Diagram: ‡ added after a 2-D layout', () => {
  it('lays the geometry out again as a transition state', async () => {
    const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.54, y: 0, z: 0 }, { el: 'O', x: 2.97, y: 0, z: 0 }];
    const stale: ([number, number] | null)[] = [[9, 9], [9, 9], [9, 9]];
    const layout = vi.fn(async (mb: string) => {
      const n = Number(mb.split('\n')[3].slice(0, 3));
      return Array.from({ length: n }, (_, k): [number, number] => [k + 0.5, 1]);
    });
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'TS', g: 0, geom, flat: stale }, { label: 'P', g: -5 }] }], { structures: '2d' }), { w: 300, h: 180 }, undefined, layout);
    await tick();
    const d = energyWindow();
    const name = d.querySelector<HTMLElement>('.energy-table tbody [data-l="0"]')!;
    name.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    await tick(5);
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points[0].label).toBe('TS‡');
    expect(layout).toHaveBeenCalled();
    expect(out.paths[0].points[0].flat).toEqual([[0.5, 1], [1.5, 1], [2.5, 1]]);
  });
});

describe('Energy Diagram: brackets', () => {
  it('say what they will show as an energy is typed, with a decimal comma', async () => {
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 5 }] }], { quantity: 'ΔE', brackets: [{ path: 0, from: 0, to: 1 }] }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const out = () => d.querySelector('.energy-span-chip')!.textContent ?? '';
    expect(out()).toContain('ΔE = 5.0');
    const g = d.querySelector<HTMLInputElement>('.energy-table tbody tr:nth-child(2) input[data-g="0"]')!;
    g.value = '7,5';
    fire(g);
    expect(out()).toContain('ΔE = 7.5');
    submit(d);
    await got;
  });
});

describe('Energy Diagram: files picked together in the reaction\'s order', () => {
  it('reads "in" as a word, not as an intermediate', () => {
    const names = ['p_in_thf.log', 'ts1_in_thf.log', 'sm_in_thf.log', 'in1_in_thf.log'].map((name) => ({ name }));
    expect(reactionOrder(names).map((f) => f.name)).toEqual(['sm_in_thf.log', 'ts1_in_thf.log', 'in1_in_thf.log', 'p_in_thf.log']);
  });
});

// ---- Newman Projection ------------------------------------------------------------------------

const conf = (e: number): NewmanConformer => ({ view: { dihedral: 60 * e }, energy: e } as unknown as NewmanConformer);
const newmanStart = (method: 'mmff' | 'engine') => ({ kind: 'newman', source: 'stable', method, reversed: false, index: 0, turn: 0, ideal: false, wedges: false, rs: false, mark: false, linked: false, text: { auto: true } }) as unknown as NewmanChoice;

describe('Newman Projection: a search that fails', () => {
  it('after Reverse Direction leaves no conformer of the other direction to show or insert', async () => {
    let n = 0;
    const host = {
      list: vi.fn(async () => { if (n++ === 0) return [conf(0), conf(1)]; throw new Error('The search failed.'); }),
      drawn: vi.fn(), stop: vi.fn(), paint: vi.fn(),
    } as unknown as NewmanHost;
    void askNewman(newmanStart('mmff'), host, false);
    await tick(5);
    const d = document.querySelector('dialog.newman-dialog')!;
    expect(d.querySelectorAll('tbody tr')).toHaveLength(2);
    d.querySelector<HTMLButtonElement>('[data-page=proj] [data-act=swap]')!.click();
    await tick(5);
    expect(d.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(d.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    expect(d.querySelector('.np-status')!.textContent).toBe('The search failed.');
  });

  it('with the 3-D engine searches again with MMFF94s+, as the menu then says', async () => {
    const host = {
      list: vi.fn(async (_r: boolean, method: string) => { if (method === 'engine') throw new Error('The 3-D engine’s file couldn’t be downloaded'); return [conf(0)]; }),
      drawn: vi.fn(), stop: vi.fn(), paint: vi.fn(),
    } as unknown as NewmanHost;
    void askNewman(newmanStart('engine'), host, false);
    await tick(10);
    const d = document.querySelector('dialog.newman-dialog')!;
    expect(d.querySelector<HTMLSelectElement>('select[name=method]')!.value).toBe('mmff');
    expect((host.list as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[1])).toEqual(['engine', 'mmff']);
    expect(d.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(d.querySelector('.np-status')!.textContent).toBe('The 3-D engine’s file couldn’t be downloaded. Using the force field instead.');
  });
});

describe('Newman Projection: Reverse Direction on the Energy Chart tab', () => {
  it('reverses once', async () => {
    const host = { list: vi.fn(async () => [conf(0)]), drawn: vi.fn(), stop: vi.fn(), paint: vi.fn() } as unknown as NewmanHost;
    const chartHost: ChartHost<number> = { pairs: async () => [], scan: async () => 1, paint: () => {}, copy: () => {} };
    const start = { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: false, method: 'mmff', layout: 'rows' } as const;
    void askNewman(newmanStart('mmff'), host, false, { host: chartHost, start });
    await tick(5);
    const d = document.querySelector('dialog.newman-dialog')!;
    d.querySelector<HTMLButtonElement>('[data-page=chart] [data-act=swap]')!.click();
    await tick(5);
    expect((host.list as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual([false, true]);
  });
});

// ---- Vapor pressure ---------------------------------------------------------------------------

describe('a measured vapor pressure', () => {
  it('is labeled with the temperature PubChem\'s source gives, not 25 °C', () => {
    // water: 17.5 mm Hg at 20 °C (CRC Handbook of Chemistry and Physics, Vapor Pressure of Water: 2.339 kPa at 20 °C)
    const r = { formula: 'H2O', exact: 18.0106, mw: 18.015, charge: 0, smiles: 'O' } as never;
    const bench = benchValues(r, { density: [], boilingPoint: [], meltingPoint: [], vaporPressure: ['17.5 mm Hg at 20 °C'] } as unknown as Compound);
    expect(bench.vp?.v).toBeCloseTo(17.5 * 0.133322, 3);
    const prefs = { ...DEFAULT_ANALYSIS, rows: DEFAULT_ANALYSIS.rows.map((x) => (x.key === 'vp' ? { ...x, on: true } : x)) };
    const html = analysisHtml(r, 0, '[M+H]+', { bench, prefs });
    const at = html.indexOf('data-row="vp"');
    expect(at).toBeGreaterThan(-1);
    const row = html.slice(at, html.indexOf('</tr>', at));
    expect(row).toContain('20 °C');
    expect(row).not.toContain('25 °C');
  });
});

// ---- Compound Library -------------------------------------------------------------------------

const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
function libraryOf(list: ReturnType<typeof newCompound>[]) {
  let data: LibraryData = { ...emptyLibrary(), compounds: list };
  const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' };
  return lib as unknown as Library;
}
function compoundHost(over: Partial<CompoundLibraryHost> = {}) {
  const host = {
    flash: vi.fn(), selected: vi.fn(async () => 'nothing'), numbered: vi.fn(async () => 'nothing'), fromText: vi.fn(), fromMolfiles: vi.fn(),
    insert: vi.fn(() => ''), insertsInto: () => 'the drawing', picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), pickSdf: vi.fn(), saveSdf: vi.fn(),
    fileName: () => '', location: vi.fn(async () => {}), ...over,
  };
  return host as typeof host & CompoundLibraryHost;
}

describe('Compound Library: a compound the search hides', () => {
  it('is not inserted', async () => {
    const a = newCompound({ molfile: MOL, smiles: 'CCO', formula: 'C2H6O', mw: 46.07, label: '1', name: 'ethanol' }, []);
    const b = newCompound({ molfile: MOL, smiles: 'O', formula: 'H2O', mw: 18.02, label: '2', name: 'water' }, [a.id]);
    const host = compoundHost();
    const w = new CompoundLibraryWindow(libraryOf([a, b]), host);
    await w.open([a.id]);
    const d = document.querySelector('dialog.compound-library')!;
    const search = d.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'water';
    fire(search);
    const insert = [...d.querySelectorAll('button')].find((x) => x.textContent === 'Insert')!;
    expect(insert.disabled).toBe(true);
    d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(host.insert).not.toHaveBeenCalled();
  });
});

describe('Compound Library: SD files', () => {
  it('keep a compound\'s tags through export and import', async () => {
    const c = { ...newCompound({ molfile: MOL, smiles: 'CCO', formula: 'C2H6O', mw: 46.07, label: '1', name: 'ethanol' }, []), tags: ['solvent', 'teaching'] };
    const text = compoundSdf(c);
    const lib = libraryOf([]);
    const host = compoundHost({
      pickSdf: vi.fn(async () => ({ name: 'Example Lab.sdf', text })),
      fromMolfiles: vi.fn(async (list: string[]) => list.map(() => ({ molfile: MOL, smiles: 'CCO', formula: 'C2H6O', mw: 46.07 }))),
    });
    const w = new CompoundLibraryWindow(lib, host);
    await w.open();
    const d = document.querySelector('dialog.compound-library')!;
    [...d.querySelectorAll('button')].find((x) => x.textContent === 'Import SD File…')!.click();
    for (let i = 0; i < 500 && !lib.now.compounds.length; i++) await tick(20);
    await tick(5);
    expect(lib.now.compounds).toHaveLength(1);
    expect(lib.now.compounds[0].tags).toEqual(['solvent', 'teaching']);
  }, 30000);

  it('a big one is added without reading the library again for each record', { timeout: 60000 }, () => {
    const list = Array.from({ length: 20000 }, (_, i) => ({ molfile: MOL, smiles: `C${i}`, formula: 'CH4', mw: 16.04 }));
    const t0 = performance.now();
    const r = addStructures(emptyLibrary(), list, '');
    const ms = performance.now() - t0;
    expect(r.added).toHaveLength(20000);
    expect(new Set(r.lib.compounds.map((c) => c.id)).size).toBe(20000);
    // (reading the library again for each record took about 16 s here; once for the whole list
    // takes a small fraction of a second, so the limit leaves room for a slow, busy machine)
    expect(ms).toBeLessThan(6000);
  });
});

// ---- Knowledge Base ---------------------------------------------------------------------------

function kbHost(over: Partial<KnowledgeBaseHost> = {}) {
  const calls: string[] = [];
  const host: KnowledgeBaseHost = {
    flash: () => {}, canonical: async (s) => { calls.push(s); return s; }, readImported: async () => null, writeImported: async () => {},
    pickTable: async () => null, copyText: async () => {}, openUrl: () => {}, ...over,
  };
  return { host, calls };
}
const closeKb = () => document.querySelector('dialog.kb-window')?.dispatchEvent(new Event('close'));

describe('Knowledge Base: a structure drawn to search for', () => {
  it('is searched as a structure even when its SMILES reads like a word (CCO)', async () => {
    const drawing = (n: number) => ({ atoms: Array.from({ length: n }, (_, i) => ({ id: i + 1 })), bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents;
    let done: ((c: Contents | null) => void) | null = null;
    const tools: KbDrawing = {
      start: (_c, _area, d) => { done = d; }, finish: (keep) => done?.(keep ? drawing(3) : null),
      tool: () => {}, current: () => 'bond-single', selection: () => 'none', smiles: async () => ({ smiles: 'CCO' }), group: () => drawing(2),
    };
    const { host, calls } = kbHost({ drawing: tools, contains: async () => [] });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    const press = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-window button')].find((b) => b.textContent === label)!.click();
    press('Draw…');
    press('Search');
    await vi.waitFor(() => expect(calls).toContain('CCO'), { timeout: 10000 });
    expect(document.querySelector<HTMLInputElement>('.kb-window input[type=search]')!.value).toBe('CCO');
    closeKb();
  }, 60000);
});

describe('Knowledge Base: importing a table', () => {
  const imported = (id: string) => ({ id, title: id, about: '', columns: [{ key: 'name', label: 'Name' }], rows: [{ name: 'a' }], sources: [] });
  const importTable = async (w: KnowledgeBaseWindow) => {
    const done = (w as unknown as { importTable(): Promise<void> }).importTable();
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('dialog.ask form')!;
    form.querySelector<HTMLTextAreaElement>('[data-field=paste] textarea')!.value = 'Name,Value\nA,1\nB,2';
    form.querySelector<HTMLInputElement>('[data-field=title] input')!.value = 'Mine';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
  };

  it('keeps the tables another window saved since this one opened', async () => {
    let kept = '[]';
    const writes: string[] = [];
    const { host } = kbHost({ readImported: async () => kept, writeImported: async (j) => { writes.push(j); kept = j; } });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    // another window imports a table meanwhile
    kept = JSON.stringify([imported('user-other')]);
    await importTable(w);
    expect(writes).toHaveLength(1);
    const ids = (JSON.parse(writes[0]) as { id: string }[]).map((t) => t.id);
    expect(ids).toContain('user-other');
    expect(ids).toHaveLength(2);
    closeKb();
  }, 60000);

  it('writes nothing when the kept tables can\'t be read', async () => {
    let fail = false;
    const writeImported = vi.fn(async () => {});
    const said: string[] = [];
    const { host } = kbHost({ readImported: async () => { if (fail) throw new Error('locked'); return JSON.stringify([imported('user-1')]); }, writeImported, flash: (m) => said.push(m) });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    fail = true;
    await importTable(w);
    expect(writeImported).not.toHaveBeenCalled();
    expect(said.some((m) => m.includes('couldn\'t be read'))).toBe(true);
    closeKb();
  }, 60000);
});

// ---- After review: the same fixes, further cases -----------------------------------------------

describe('Energy Diagram: the pathway last worked in, further cases', () => {
  it('+ Pathway makes the new pathway the one an import goes into', async () => {
    const got = askEnergy(base([{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'P', g: -5 }] }], { quantity: 'ΔE' }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    d.querySelector<HTMLElement>('.energy-table tbody input[data-g="0"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=path]')!.click();
    await importFiles(d, [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))]);
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => [p.label, p.g])).toEqual([['SM', 0], ['P', -5]]);
    expect(out.paths[1].points.map((p) => p.eh)).toEqual([-76.50, -76.49]);
  });

  it('a press on a pathway\'s Structure button picks that pathway (a click does not focus a button on macOS)', async () => {
    const structure = { edit: async () => null, paste: async () => ({ error: 'none' }), fromText: async () => ({ error: 'none' }), thumb: () => {} };
    const got = askEnergy(base([
      { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'P', g: -5 }] },
      { name: 'B', color: '#cc0000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
    ], { quantity: 'ΔE' }), { w: 300, h: 180 }, undefined, undefined, structure as never);
    await tick();
    const d = energyWindow();
    d.querySelector<HTMLElement>('.energy-table tbody [data-s="1"]')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await importFiles(d, [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))]);
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.label)).toEqual(['SM', 'P']);
    expect(out.paths[1].points.map((p) => p.eh)).toEqual([-76.50, -76.49]);
  });

  it('a new starting table forgets the species name last typed in: ‡ goes on the first', async () => {
    const got = askEnergy(null, { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const names = d.querySelectorAll<HTMLElement>('.energy-table tbody [data-l="0"]');
    names[names.length - 1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const preset = d.querySelector<HTMLSelectElement>('select[name=preset]')!;
    preset.value = preset.options[preset.options.length > 1 ? 1 : 0].value;
    fire(preset, 'change');
    d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points[0].label.endsWith('‡')).toBe(true);
    expect(out.paths[0].points.slice(1).some((p) => p.label.endsWith('‡') && !/TS/i.test(p.label))).toBe(false);
  });
});

describe('Energy Diagram: the note on a unit change, further cases', () => {
  const mixed = () => base([{ name: '', color: '#000000', points: [
    { label: 'A', g: 0, eh: -76.400, ehs: { E: -76.400 } },
    { label: 'B', g: 6.275, eh: -76.390, ehs: { E: -76.390 } },
    { label: 'C', g: 3 },
  ] }], { quantity: 'ΔE' });

  it('says nothing when no energy came from a file', async () => {
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 10.5 }] }]), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kJ/mol';
    fire(unit, 'change');
    expect(d.querySelector<HTMLElement>('.energy-unit-note')!.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>('.energy-import-note')!.hidden).toBe(true);
    submit(d);
    await got;
  });

  it('keeps the import\'s note, and goes when no typed energy is left', async () => {
    const got = askEnergy(mixed(), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const importNote = d.querySelector<HTMLElement>('.energy-import-note')!;
    importNote.hidden = false;
    importNote.textContent = 'Did not finish normally: B.';
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kJ/mol';
    fire(unit, 'change');
    const note = d.querySelector<HTMLElement>('.energy-unit-note')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('now read as kJ/mol');
    expect(importNote.textContent).toBe('Did not finish normally: B.');
    // the typed energy taken away: the note goes at the next unit change
    const g = d.querySelector<HTMLInputElement>('.energy-table tbody tr:nth-child(3) input[data-g="0"]')!;
    g.value = '';
    fire(g);
    unit.value = 'kcal/mol';
    fire(unit, 'change');
    expect(note.hidden).toBe(true);
    submit(d);
    await got;
  });
});

describe('Energy Diagram: brackets, further cases', () => {
  it('keep their rows while decimal places out of range are typed', async () => {
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 5 }] }], { quantity: 'ΔE', brackets: [{ path: 0, from: 0, to: 1 }] }), { w: 300, h: 180 });
    await tick();
    const d = energyWindow();
    const digits = d.querySelector<HTMLInputElement>('input[name=digits]')!;
    for (const v of ['-1', '200']) {
      digits.value = v;
      fire(digits);
      expect(d.querySelectorAll('.energy-span-chip')).toHaveLength(1);
    }
    expect(d.querySelector('.energy-span-chip')!.textContent).toContain('ΔE = 5.000');
    submit(d);
    await got;
  });
});

describe('Energy Diagram: file names, further cases', () => {
  it('keeps in1 and in_1 as intermediates', () => {
    const names = ['p.log', 'in_1.log', 'ts2.log', 'sm.log', 'ts1.log'].map((name) => ({ name }));
    expect(reactionOrder(names).map((f) => f.name)).toEqual(['sm.log', 'ts1.log', 'in_1.log', 'ts2.log', 'p.log']);
    const glued = ['p.log', 'in1.log', 'ts2.log', 'sm.log', 'ts1.log'].map((name) => ({ name }));
    expect(reactionOrder(glued).map((f) => f.name)).toEqual(['sm.log', 'ts1.log', 'in1.log', 'ts2.log', 'p.log']);
  });
});

describe('Newman Projection: the 3-D engine\'s notes and a search that goes back to MMFF94s+', () => {
  it('says the engine\'s caution under the list', async () => {
    const found = Object.assign([conf(0)], { note: 'The engine is less accurate for phosphorus compounds.' });
    const host = { list: vi.fn(async () => found), drawn: vi.fn(), stop: vi.fn(), paint: vi.fn() } as unknown as NewmanHost;
    void askNewman(newmanStart('engine'), host, false);
    await tick(10);
    expect(document.querySelector('dialog.newman-dialog .np-status')!.textContent).toBe('The engine is less accurate for phosphorus compounds.');
  });
  it('starts the MMFF94s+ list at its first conformer, not the one picked in the engine\'s', async () => {
    const host = {
      list: vi.fn(async (_r: boolean, method: string) => { if (method === 'engine') throw new Error('The 3-D engine gave no energy for a shape'); return [conf(0), conf(1), conf(2)]; }),
      drawn: vi.fn(), stop: vi.fn(), paint: vi.fn(),
    } as unknown as NewmanHost;
    void askNewman({ ...newmanStart('engine'), index: 2 }, host, false);
    await tick(10);
    const rows = [...document.querySelectorAll('dialog.newman-dialog tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows.findIndex((r) => r.classList.contains('sel') || r.getAttribute('aria-selected') === 'true')).toBe(0);
  });
});

describe('Newman Projection: a 3-D engine search whose MMFF94s+ search failed', () => {
  it('is not searched again with MMFF94s+, and the menu stays', async () => {
    const host = {
      list: vi.fn(async () => { throw Object.assign(new Error('The 3-D model could not be built.'), { stage: 'mmff' }); }),
      drawn: vi.fn(), stop: vi.fn(), paint: vi.fn(),
    } as unknown as NewmanHost;
    void askNewman(newmanStart('engine'), host, false);
    await tick(10);
    const d = document.querySelector('dialog.newman-dialog')!;
    expect(host.list).toHaveBeenCalledTimes(1);
    expect(d.querySelector<HTMLSelectElement>('select[name=method]')!.value).toBe('engine');
    expect(d.querySelector('.np-status')!.textContent).toBe('The 3-D model could not be built.');
  });
});

describe('a measured vapor pressure, further wordings', () => {
  // (each a pressure with another property's temperature beside it, or one measured at a named temperature)
  it.each([
    ['0.03 mm Hg. Decomposes at 200 °C', null],
    ['16 mm Hg. mp 5 °C', null],
    ['bp 78 °C, vp 5.9 kPa', null],
    ['1 Pa (calculated). Melting point: 120 °C', null],
    ['0.01 mm Hg, 5 K above', null],
    ['Vapor pressure: 0.5 kPa. Boiling point: 120 °C', null],
    ['mp 12 °C, vapor pressure 3 kPa', null],
    ['3 kPa, 2 hours at 50 °C', null],
    ['2.5 mm Hg at 25 deg. C', 25],
    ['17.5 mm Hg at 20 °C', 20],
    ['0.03 atm (20 °C)', 20],
    ['At 20 °C: 2.3 kPa', 20],
    // 68 °F = 20 °C; 373.15 K = 100 °C (the Celsius and Fahrenheit scales, NIST SP 811)
    ['2.3 kPa @ 68 °F', 20],
    ['760 mm Hg at 373.15 K', 100],
  ])('"%s" is for %s °C', async (text, at) => {
    const { readPressureAt } = await import('../src/chem/bench');
    expect(readPressureAt([text])?.at ?? null).toBe(at);
  });

  it('shows its temperature on the ribbon too', async () => {
    const { ribbonRow } = await import('../src/ui/analysis-panel');
    const r = { formula: 'H2O', exact: 18.0106, mw: 18.015, charge: 0, smiles: 'O' } as never;
    // water: 17.5 mm Hg at 20 °C (CRC Handbook of Chemistry and Physics, Vapor Pressure of Water)
    const row = ribbonRow('vp', r, '[M+H]+', DEFAULT_ANALYSIS, { vp: { v: 17.5 * 0.133322, measured: true, at: 20 } })!;
    expect(row.value).toContain('(20 °C)');
  });
});

describe('Compound Library: a compound asked for that the search hides', () => {
  it('shows: the search is cleared, and it stays selected', async () => {
    const a = newCompound({ molfile: MOL, smiles: 'CCO', formula: 'C2H6O', mw: 46.07, label: '1', name: 'ethanol' }, []);
    const b = newCompound({ molfile: MOL, smiles: 'O', formula: 'H2O', mw: 18.02, label: '2', name: 'water' }, [a.id]);
    const w = new CompoundLibraryWindow(libraryOf([a, b]), compoundHost());
    await w.open();
    const d = document.querySelector('dialog.compound-library')!;
    const search = d.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'water';
    fire(search);
    await w.open([a.id]);
    expect(search.value).toBe('');
    expect([...d.querySelectorAll<HTMLElement>('tr.picked')].map((t) => t.dataset.id)).toEqual([a.id]);
  });
});

describe('Knowledge Base: imported tables, further cases', () => {
  const imported = (id: string) => ({ id, title: id, about: '', columns: [{ key: 'name', label: 'Name' }], rows: [{ name: 'a' }], sources: [] });
  const importTable = async (w: KnowledgeBaseWindow, title = 'Mine') => {
    const done = (w as unknown as { importTable(): Promise<void> }).importTable();
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('dialog.ask form')!;
    form.querySelector<HTMLTextAreaElement>('[data-field=paste] textarea')!.value = 'Name,Value\nA,1\nB,2';
    form.querySelector<HTMLInputElement>('[data-field=title] input')!.value = title;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
  };

  it('a damaged file is copied aside, the person told, and a new list written', async () => {
    let kept = '[{"id": "user-1", "rows": [';
    const copies: string[] = [];
    const said: string[] = [];
    const { host } = kbHost({
      readImported: async () => kept, writeImported: async (j) => { kept = j; }, flash: (m) => said.push(m),
      keepDamaged: async (text) => { copies.push(text); return 'kb/imported-tables.damaged-1.json'; },
    });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    await importTable(w);
    expect(copies).toEqual(['[{"id": "user-1", "rows": [']);
    expect(said.some((m) => m.includes('kb/imported-tables.damaged-1.json'))).toBe(true);
    expect((JSON.parse(kept) as { title: string }[]).map((t) => t.title)).toEqual(['Mine']);
    closeKb();
  }, 60000);

  it('an entry not read as a table is written back as it was', async () => {
    const odd = { id: 'user-later', kind: 'chart', points: [1, 2] };
    let kept = JSON.stringify([odd, imported('user-1')]);
    const { host } = kbHost({ readImported: async () => kept, writeImported: async (j) => { kept = j; } });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    await importTable(w);
    const out = JSON.parse(kept) as { id: string }[];
    expect(out).toContainEqual(odd);
    expect(out).toHaveLength(3);
    closeKb();
  }, 60000);

  it('two tables imported in the same millisecond get their own ids', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      let kept = '[]';
      const { host } = kbHost({ readImported: async () => kept, writeImported: async (j) => { kept = j; } });
      const w = new KnowledgeBaseWindow(host);
      await w.open();
      await importTable(w, 'First');
      await importTable(w, 'Second');
      const out = JSON.parse(kept) as { id: string; title: string }[];
      expect(out.map((t) => t.title)).toEqual(['First', 'Second']);
      expect(new Set(out.map((t) => t.id)).size).toBe(2);
    } finally { vi.restoreAllMocks(); closeKb(); }
  }, 60000);
});

describe('Knowledge Base: a structure drawn to search for, typed over', () => {
  it('is words again once other text is typed', async () => {
    const drawing = (n: number) => ({ atoms: Array.from({ length: n }, (_, i) => ({ id: i + 1 })), bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents;
    let done: ((c: Contents | null) => void) | null = null;
    const tools: KbDrawing = {
      start: (_c, _area, d) => { done = d; }, finish: (keep) => done?.(keep ? drawing(3) : null),
      tool: () => {}, current: () => 'bond-single', selection: () => 'none', smiles: async () => ({ smiles: 'CCO' }), group: () => drawing(2),
    };
    const { host, calls } = kbHost({ drawing: tools, contains: async () => [] });
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    const press = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-window button')].find((b) => b.textContent === label)!.click();
    press('Draw…');
    press('Search');
    await vi.waitFor(() => expect(calls).toContain('CCO'), { timeout: 10000 });
    // (and any second search of it, which would follow the first)
    await tick(300);
    const searched = calls.filter((c) => c === 'CCO').length;
    const box = document.querySelector<HTMLInputElement>('.kb-window input[type=search]')!;
    for (const v of ['CCOx', 'CCO']) { box.value = v; box.dispatchEvent(new Event('input')); }
    await tick(300);
    expect(calls.filter((c) => c === 'CCO').length).toBe(searched);
    closeKb();
  }, 60000);
});

// ---- After the third review --------------------------------------------------------------------

describe('Knowledge Base: Physical Constants vapor pressures', () => {
  it('each carries the temperature its source gives, in a column of its own', async () => {
    const { constantsRow, PHYSICAL_CONSTANTS } = await import('../src/kb/compounds');
    // water: 17.5 mm Hg at 20 °C (CRC Handbook of Chemistry and Physics, Vapor Pressure of Water)
    const rec = { name: 'Water', cid: 962, formula: 'H2O', mw: 18.015, smiles: 'O', vp: { text: '17.5 mm Hg at 20 °C', source: 'HSDB' }, bp: null, mp: null, density: null, flash: null };
    const row = constantsRow(rec as never);
    expect(row.vp).toBe('17.5');
    expect(row.vpAt).toBe(20);
    expect(constantsRow({ ...rec, vp: { text: '17.5 mm Hg', source: 'HSDB' } } as never).vpAt).toBeNull();
    const cols = PHYSICAL_CONSTANTS.columns;
    expect(cols.find((c) => c.key === 'vp')!.label).not.toContain('25 °C');
    expect(cols.find((c) => c.key === 'vp')!.numeric).toBe(true);
    expect(cols.find((c) => c.key === 'vpAt')).toBeDefined();
  });
});

describe('Energy Diagram: file names without numbers', () => {
  it('a bare "in" is an intermediate, and the role nearest the start counts', () => {
    const names = ['p_thf.log', 'in_thf.log', 'sm_thf.log'].map((name) => ({ name }));
    expect(reactionOrder(names).map((f) => f.name)).toEqual(['sm_thf.log', 'in_thf.log', 'p_thf.log']);
  });
});

describe('Energy Diagram: numbers typed with thousands separators', () => {
  it('reads commas and spaces between digit groups beside a decimal point or comma', async () => {
    const { energyNumber } = await import('../src/ui/energy-dialog');
    expect(energyNumber('1,5')).toBe(1.5);
    expect(energyNumber('−2,25')).toBe(-2.25);
    expect(energyNumber('1,234.5')).toBe(1234.5);
    expect(energyNumber('1 234.5')).toBe(1234.5);
    expect(energyNumber('1.234,5')).toBe(1234.5);
    expect(energyNumber('1 234,5')).toBe(1234.5);
    expect(energyNumber('1,234,567')).toBe(1234567);
    expect(energyNumber('')).toBeNull();
    expect(energyNumber('abc')).toBeNull();
  });
});

describe('Energy Diagram: ‡ typed by hand after a 2-D layout', () => {
  it('lays the geometry out again for the preview, before Insert', async () => {
    const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.54, y: 0, z: 0 }, { el: 'O', x: 2.97, y: 0, z: 0 }];
    const layout = vi.fn(async (mb: string) => {
      const n = Number(mb.split('\n')[3].slice(0, 3));
      return Array.from({ length: n }, (_, k): [number, number] => [k + 0.5, 1]);
    });
    const got = askEnergy(base([{ name: '', color: '#000000', points: [{ label: 'TS', g: 0, geom, flat: [[9, 9], [9, 9], [9, 9]] }, { label: 'P', g: -5 }] }], { structures: '2d' }), { w: 300, h: 180 }, undefined, layout);
    await tick();
    const d = energyWindow();
    const name = d.querySelector<HTMLElement>('.energy-table tbody [data-l="0"]')!;
    name.focus();
    name.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: '‡', bubbles: true, cancelable: true }));
    // (laid out 300 ms after the last key: waited for, however busy the machine)
    await vi.waitFor(() => expect(layout).toHaveBeenCalled(), { timeout: 5000 });
    submit(d);
    const out = (await got)!;
    // (where the caret puts it is the field's business: the name now marks a transition state)
    expect(out.paths[0].points[0].label).toContain('‡');
  });
});
