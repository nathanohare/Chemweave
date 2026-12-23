// @vitest-environment jsdom
//
// Issue #1702: the Knowledge Base, Stoichiometry, Find Structure in Files, the Compound Library, Check NMR
// Data and Import SI. One describe for each line of changes/c-kb-1702.md, in its order; each has a test that
// fails on the code before the fix.
//
// The shifts the NMR panel "predicts" here are made up: what is checked is when it compares, not the values.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';

vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { ShiftTable } from '../src/chem/nmr/lookup';
import { ChemClient, type WorkerLike } from '../src/chem/client';
import { readDensity, readPressureAt } from '../src/chem/bench';
import { isStepResult } from '../src/chem/stoichiometry';
import type { ChemRequest, ChemResponse } from '../src/worker/chem-worker';
import { constantsRow } from '../src/kb/compounds';
import { fullRecord } from '../src/kb/compounds-extra';
import { explainPieces } from '../src/kb/glossary';
import { parseUserTable } from '../src/kb/tables';
import * as fileIndex from '../src/library/file-index';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { newCompound, newPlan } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { pdfSpectra } from '../src/si/si-import-spectra';
import { impurityMatch, projectImpurityTable } from '../src/si/nmr';
import { addStructures, CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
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

const vp = (text: string) => { const r = constantsRow(fullRecord({ name: 'Example', cid: 1, vp: { text, source: 'test' } })); return [r.vp, r.vpAt]; };

describe('a vapor pressure with its temperature before it', () => {
  // (77 °F is 25 °C and 68 °F is 20 °C: (F − 32) × 5/9)
  it('gives that temperature, in brackets or at the start', () => {
    expect(vp('(77 °F): 0.6 mmHg')).toEqual(['0.6', 25]);
    expect(vp('68 °F: 5 mmHg')).toEqual(['5', 20]);
    expect(readPressureAt(['(77 °F): 0.6 mmHg'])?.at).toBe(25);
    // (not a number that only ends the 80 characters looked at)
    expect(vp(`Vapor pressure ${'x'.repeat(66)} 1168 °F: 5 mmHg`)).toEqual(['5', null]);
  });
});

describe('a vapor pressure or density followed by a remark', () => {
  it('is kept when only a later part is a solution\'s', () => {
    const text = '5 mm Hg at 25 °C; 3 mm Hg /30% aqueous solution/';
    expect(vp(text)).toEqual(['5', 25]);
    expect(readPressureAt([text])?.at).toBe(25);
  });
  it('is left out when the solution is named first, with every value after it', () => {
    for (const text of ['Vapor pressure of saturated solution: 0.901 kPa at 10 °C; 1.319 kPa at 15 °C', '3 mm Hg /30% aqueous solution/; 5 mm Hg at 25 °C']) {
      expect(vp(text)).toEqual([null, null]);
      expect(readPressureAt([text])).toBeNull();
    }
  });
  it('is kept with a remark that names no substance, and left out with another salt\'s name', () => {
    expect(readDensity(['1.2 g/cu cm /estimate/'], 'Example')).toBe(1.2);
    expect(readDensity(['1.2 g/cu cm /Example phosphate/'], 'Example')).toBeNull();
  });
  it('is left out when the remark is about it, with a semicolon before or in the remark', () => {
    for (const text of ['23 mm Hg at 20 °C; /30% aqueous solution/', '23 mm Hg at 20 °C; (37% solution)', '5 mm Hg at 25 °C /30% solution; technical grade/', '5 mm Hg at 25 °C /Example phosphate; anhydrous/']) expect(vp(text), text).toEqual([null, null]);
  });
});

describe('a pair of solvents with a hyphen', () => {
  it('has the tooltip on the solvent it explains only', () => {
    const tips = (t: string) => explainPieces(t).filter((p) => p.tip).map((p) => p.text);
    expect(tips('DCM-MeOH')).toEqual(['DCM']);
    expect(tips('EtOAc-hexanes')).toEqual(['EtOAc']);
    expect(tips('THF-H2O')).toEqual(['THF']);
    expect(tips('DMSO-d6')).toEqual(['DMSO-d6']);
    expect(explainPieces('EtOAc-hexanes').map((p) => p.text).join('')).toBe('EtOAc-hexanes');
  });
});

describe('the heading of an imported shift column', () => {
  const shiftOf = (h: string) => parseUserTable(`Name,${h}\nx,1.5`, 'Mine', 'mine')!.columns[1].shift ?? null;
  it('is carbon\'s with an atom number after the C', () => {
    expect(shiftOf('δC1 (ppm)')).toBe('13C');
    expect(shiftOf('δH2 (ppm)')).toBe('1H');
    expect(shiftOf('δ CDCl3')).toBe('1H');
  });
  it('is no proton\'s when it names another nucleus', () => {
    for (const h of ['19F shift', 'δ 31P', '¹⁹F (ppm)', 'δF', 'Phosphorus shift', '31P{1H} (ppm)']) expect(shiftOf(h), h).not.toBe('1H');
    for (const h of ['shift', 'δ', '1H shift (15N-coupled)', 'Proton shift (31P-decoupled)', 'δ N-H (ppm)', 'δ P (ppm)', 'shift (under nitrogen)', 'δ (3H, s)']) expect(shiftOf(h), h).toBe('1H');
  });
});

describe('a yield or a selectivity over a reaction arrow', () => {
  it('is no reagent with dots, a decimal comma or its name in brackets', () => {
    for (const t of ['98% e.e.', '96% d.e.', '85,5%', '95:5 (dr)', '95:5 (d.r.)', 'dr (95:5)', '98% (ee)', 'dr (>20:1)', '92% (95:5)', '85% yield (10:1)', '85% (dr)', 'dr 10:1 (5:1)']) expect(isStepResult(t), t).toBe(true);
    for (const t of ['95:5 (MeCN)', '10% HCl', '5% Pd/C', '1,2-DCE']) expect(isStepResult(t), t).toBe(false);
  });
});

const deps = (smiles: fileIndex.SearchDeps['smiles'], mols: string[]): fileIndex.SearchDeps => ({
  read: async () => new Uint8Array(),
  found: async () => mols.map((molblock) => ({ spot: { kind: 'drawing' as const }, atoms: [1], molblock })),
  smiles,
  contains: async (q, list) => list.map((s) => s.includes(q)),
});

/** A stand-in for the engine's worker: breaks on a molfile saying "breaks" while `bad`, refuses "refused". */
const engine = () => {
  const state = { bad: true };
  const chem = new ChemClient('http://localhost/', () => {
    const w: WorkerLike = {
      onmessage: null, onerror: null, onmessageerror: null, terminate: () => {},
      postMessage: (m: unknown) => {
        const r = m as ChemRequest & { id: number; mols: { molblock: string }[] };
        const say = (x: ChemResponse) => queueMicrotask(() => w.onmessage?.({ data: x } as MessageEvent));
        if (r.type === 'init') say({ type: 'ready', ms: 1, version: 'test' });
        else if (state.bad && r.mols.some((x) => x.molblock === 'breaks')) say({ type: 'error', id: r.id, message: 'memory access out of bounds', fatal: true });
        else say({ type: 'analyze', id: r.id, ms: 0, results: r.mols.map((x) => (x.molblock === 'refused' ? { formula: '', exact: 0, mw: 0, charge: 0, smiles: '', error: 'Could not read this structure (check valences).' } : { formula: '', exact: 0, mw: 0, charge: 0, smiles: x.molblock })) });
      },
    };
    return w;
  });
  return { chem, state };
};

describe('Find Structure in Files after the chemistry engine stops', () => {
  const files = [{ path: '/f/a.cdxml', size: 10, modified: 1000 }];
  const search = (e: ReturnType<typeof engine>, ix: fileIndex.FileIndex, mols: string[]) => fileIndex.searchFiles(files, 'CC', 'contains', ix, deps((mbs) => fileIndex.engineSmiles(mbs, (m) => e.chem.analyze(m)), mols));

  it('counts one stop once, however often the files are searched before the program is started again', async () => {
    const ix = fileIndex.emptyIndex(), e = engine();
    for (let i = 0; i < 3; i++) expect((await search(e, ix, ['CCO', 'breaks'])).read).toBe(1);
    // the program started again, where the engine reads it
    const again = engine();
    again.state.bad = false;
    expect((await search(again, ix, ['CCO', 'breaks'])).failed).toEqual([]);
  });
  it('remembers a structure it stops on twice, also one that is in the file two times', async () => {
    for (const mols of [['CCO', 'breaks'], ['breaks', 'CCO', 'breaks']]) {
      const ix = fileIndex.emptyIndex(), read: number[] = [];
      for (let i = 0; i < 3; i++) {
        const e = engine();
        read.push((await search(e, ix, mols)).read);
        // (searched again before the next start: still the same stop)
        if (!i) await search(e, ix, mols);
      }
      expect(read).toEqual([1, 1, 0]);
    }
  });
  it('remembers a structure it stops on in all the files that have it after two starts', async () => {
    const files = ['/a', '/b', '/c'].map((path) => ({ path, size: 1, modified: 1 })), ix = fileIndex.emptyIndex(), read: number[] = [];
    for (let start = 0; start < 3; start++) {
      const e = engine();
      await tick(3);
      const since = Date.now();
      for (let k = 0; k < 2; k++) read.push((await fileIndex.searchFiles(files, 'CC', 'contains', ix, { ...deps((mbs) => fileIndex.engineSmiles(mbs, (m) => e.chem.analyze(m)), ['CCO', 'breaks']), since })).read);
    }
    expect(read).toEqual([3, 3, 3, 0, 0, 0]);
  });
});

describe('what Find Structure in Files says of a file it could not search in full', () => {
  it('reads as a sentence for a file with one structure', async () => {
    const why = async (n: number) => (await fileIndex.searchFiles([{ path: '/a', size: 1, modified: 1 }], 'C', 'exact', fileIndex.emptyIndex(), {
      read: async () => new Uint8Array(), found: async () => Array.from({ length: n }, () => ({ spot: { kind: 'drawing' as const }, atoms: [1], molblock: 'x' })),
      smiles: async (m) => m.map((_, i) => (i < 3 ? undefined : 'C')), contains: async () => [],
    })).failed[0].why;
    expect(await why(1)).toBe('The chemistry engine gave no answer for its only structure.');
    expect(await why(2)).toBe('The chemistry engine gave no answer for both of its structures.');
    expect(await why(3)).toBe('The chemistry engine gave no answer for all 3 of its structures.');
    expect(await why(5)).toBe('The chemistry engine gave no answer for 3 of its 5 structures.');
  });
});

async function library(start: StructureIn[], sd = '') {
  let data: LibraryData = start.length ? addStructures(emptyLibrary(), start, '', 1).lib : emptyLibrary();
  const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
  const host = {
    flash: vi.fn(), selected: vi.fn(async () => start), numbered: vi.fn(), fromText: vi.fn(), insert: vi.fn(() => ''), insertsInto: () => 'the drawing',
    picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), saveSdf: vi.fn(), fileName: () => '', location: vi.fn(async () => {}),
    pickSdf: vi.fn(async () => ({ name: 'set.sdf', text: sd })), fromMolfiles: vi.fn(),
  } as unknown as CompoundLibraryHost & { flash: ReturnType<typeof vi.fn> };
  document.querySelectorAll('dialog').forEach((x) => x.remove());
  await new CompoundLibraryWindow(lib, host).open([]);
  const d = document.querySelector('dialog.compound-library')!;
  return { d, host, data: () => data, click: (name: string) => [...d.querySelectorAll('button')].find((x) => x.textContent === name)!.click() };
}

describe('the Compound Library\'s search', () => {
  it('finds an ion by its formula as the table shows it', async () => {
    // ethylenediammonium, C2H10N2 2+: ethylenediamine, C2H8N2 (PubChem CID 3301), with two protons more
    const ion: StructureIn = { molfile: 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n', smiles: '[NH3+]CC[NH3+]', formula: 'C2H10N2 2+', mw: 62.11 };
    const w = await library([ion]);
    const search = w.d.querySelector<HTMLInputElement>('input[type=search]')!;
    const rows = async (q: string) => { search.value = q; fire(search); await tick(300); return w.d.querySelectorAll('tbody tr[data-id]').length; };
    const shown = w.d.querySelectorAll('tbody tr td')[3].textContent!;
    for (const q of [shown, 'C₂H₁₀N₂²⁺', 'C2H10N2 2+']) expect(await rows(q), q).toBe(1);
    expect(await rows('C2H10N23+')).toBe(0);
  });
});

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

describe('Cancel in Check NMR Data', () => {
  const LIST = '1H NMR (400 MHz) δ 3.70 (m, 2H), 1.22 (t, 3H)';
  const open = async () => {
    const p = panelSetup();
    await settle();
    p.press('.nmr-check');
    p.paste(LIST);
    p.press('.ck-run');
    await settle();
    p.press('.ck-edit');
    p.paste(LIST.replace('3.70', '9.99'));
    p.solvent('DMSO-d6');
    await settle();
    return p;
  };
  const state = (p: ReturnType<typeof panelSetup>) => (p.nmr as unknown as { checkState(i: number, m: boolean): { solvent: string; results: Map<string, { list: { peaks: { value: number }[] } }> } }).checkState(0, false);
  it('compares the list again when the solvent was changed meanwhile, without the changes canceled', async () => {
    for (const cls of ['.ck-cancel', '.nmr-check']) {
      const p = await open();
      p.press(cls);
      await settle();
      expect(state(p).solvent, cls).toBe('DMSO-d6');
      expect(state(p).results.get('1H')!.list.peaks.map((x) => x.value), cls).toEqual([3.7, 1.22]);
      expect(p.section().querySelector('.ck-box textarea'), cls).toBeNull();
      p.press('.ck-edit');
      expect(p.section().querySelector<HTMLTextAreaElement>('.ck-box textarea')!.value, cls).toBe(LIST);
      p.root.remove();
      localStorage.clear();
    }
  });
});

describe('a project\'s own impurity table with the old CH₂Cl₂ shift in CD₃CN', () => {
  // Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 2, dichloromethane: 55.32 in CD3CN, 54.24 in CD2Cl2
  it('is read with the published one, its other rows as they are', () => {
    const row = { solvent: 'CD3CN', nucleus: '13C', shift: 54.24, what: 'CH₂Cl₂', on: true };
    const mine = { ...row, what: 'my impurity' }, off = { ...row, on: false };
    const t = projectImpurityTable({ impurity_table: [row, mine, off] });
    expect(t.map((r) => [r.shift, r.on])).toEqual([[55.32, true], [54.24, true], [55.32, false]]);
    expect(impurityMatch('CD3CN', '13C', 55.32, false, projectImpurityTable({ impurity_table: [row] }), 0.01, 0.05)).toBe('CH₂Cl₂');
  });
});

describe('Import SI: the numbers of a spectrum\'s vertical axis', () => {
  type Spot = [text: string, x0: number, y: number];
  const spans = (list: Spot[]) => list.map(([text, x0, y]) => ({ text, x0, x1: x0 + 5 * text.length, y0: y - 8, y1: y + 2, size: 10, bold: false, italic: false, font: 'Helvetica' }));
  const cids = async (list: Spot[], ...ids: string[]) => {
    const pdf = { spans: async () => spans(list), size: async () => [600, 800], cut: async () => ({ data: new Uint8Array([1]), ext: '.png' }) } as unknown as PdfPages;
    return (await pdfSpectra(pdf, { ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) }, [1])).map((s) => s.cid);
  };
  const head: Spot = ['1H NMR (500 MHz, CDCl3)', 60, 40];
  it('name no compound, and a label beside the axis still does', async () => {
    const axis: Spot[] = [['10', 40, 200], ['8', 45, 300], ['6', 45, 400], ['4', 45, 500], ['2', 45, 600]];
    expect(await cids([head, ...axis], '2', '12')).toEqual(['']);
    expect(await cids([head, ...axis, ['12', 300, 250]], '2', '12')).toEqual(['12']);
    expect(await cids([head, ['2', 45, 600]], '2', '12')).toEqual(['2']);
    // (a label in the axis's own column, and one compound's label at each of three spectra)
    expect(await cids([head, ['2', 45, 100], ...axis.slice(1, 4)], '2', '12')).toEqual(['2']);
    expect(await cids([head, ['5', 500, 60], ['5', 500, 300], ['5', 500, 540]], '5')).toEqual(['5']);
  });
});
