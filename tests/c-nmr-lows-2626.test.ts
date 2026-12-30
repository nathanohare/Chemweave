// @vitest-environment jsdom
//
// The low findings of the full code sweep on NMR text and physical data (coordinators #2626, #2627 and #2628). One describe for
// each line of changes/c-nmr-lows-2626.md, in its order; each fails on the code before the fix.
//
// The shifts and values here are typed text that the readers must give back as typed; the NMR panel's "predicted" shifts are made up.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';

vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { readDensity } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportHeaders, withoutLiteratureShifts } from '../src/chem/nmr/frequency';
import { ShiftTable } from '../src/chem/nmr/lookup';
import { readQmOutput } from '../src/chem/qm-output';
import { ownFlash } from '../src/chem/source-values';
import { readPeaks } from '../src/si/nmr';
import { parseCompound, parseHrms, parseData } from '../src/si/si-import';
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

type Atom = [el: string, x: number, y: number, z: number];
/** A Gaussian log of several jobs with their coordinates. */
const gaussian = (...jobs: { route: string; atoms: Atom[]; body: string[] }[]) => [' Entering Gaussian System, Link 0=g16', ...jobs.flatMap((j) => [
  ` ${'-'.repeat(70)}`, ` ${j.route}`, ` ${'-'.repeat(70)}`,
  '                         Standard orientation:', ` ${'-'.repeat(69)}`, ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z', ` ${'-'.repeat(69)}`,
  ...j.atoms.map(([el, ...p], i) => `${String(i + 1).padStart(7)}${String({ C: 6 }[el]).padStart(11)}           0${p.map((v) => v.toFixed(6).padStart(12)).join('')}`),
  ` ${'-'.repeat(69)}`, ...j.body, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'])].join('\n');


/** The shifts Check NMR Data reads (a range as its two ends), with the nucleus of each list. */
const check = (text: string) => parsePeakLists(text).map((l) => [l.nuc, ...l.peaks.map((p) => (p.lo === p.hi ? p.value : [p.lo, p.hi]))]);
const project = (text: string, nucleus: string) => readPeaks(text, nucleus).peaks.map((p) => p.shift);
const C13 = '13C NMR (101 MHz, CDCl3) δ', H1 = '1H NMR (400 MHz, CDCl3) δ';

describe('a retention time in square brackets after a carbon list', () => {
  it('is no shift', () => {
    const text = `${C13} 140.1, 128.3, 21.0; HPLC [12.4].`;
    expect(check(text)).toEqual([['13C', 140.1, 128.3, 21]]);
    expect(project(text, '13C')).toEqual([140.1, 128.3, 21]);
    // (a carbon's label with its shift in such brackets still gives it)
    expect(check(`${C13} C1 [170.5], C2 [128.4]`)).toEqual([['13C', 170.5, 128.4]]);
  });
});

describe('a text with thousands of notes', () => {
  it('is read in a moment', () => {
    const literature = `${H1} ${'7.26 (s, 1H), reported δ 7.30, '.repeat(12000)}`, headers = '(101 MHz, δ 170.5, 128.4) '.repeat(12000);
    const from = performance.now();
    expect(withoutLiteratureShifts(literature)).not.toContain('7.30');
    expect(reportHeaders(headers).length).toBe(12000);
    expect(performance.now() - from).toBeLessThan(4000); // budget: about 0.3 s alone; it took over 15 s
  });
});

describe('a very long note in square brackets', () => {
  it('has no shifts', () => {
    for (const n of [5, 90]) expect(project(`${C13} 140.1, 128.3, 21.0 [${'note text here, '.repeat(n)}99.9, 88.8]`, '13C'), String(n)).toEqual([140.1, 128.3, 21]);
    // (a rotation after it still ends the list, and a list in such brackets is read)
    expect(project(`${H1} 7.26 (s, 1H) [${'note text here, '.repeat(90)}99.9]; [a]D20 +12.5 (c 1.0, CHCl3). ${C13} 170.5, 21.0`, '1H')).toEqual([7.26]);
    expect(project(`13C NMR (101 MHz, CDCl3) [ δ 170.5, ${'60.1, '.repeat(200)}14.1 ]`, '13C').length).toBe(202);
  });
});

describe('a para proton with a whole-number shift', () => {
  it('is a peak, and an acidity is none', () => {
    for (const p of ['pH 7 (t, 1H)', 'pH 7 (1H, t)', 'pH 7 (br s, 1H)']) {
      expect(check(`${H1} ${p}, 2.10 (s, 3H)`), p).toEqual([['1H', 7, 2.1]]);
      expect(project(`${H1} ${p}, 2.10 (s, 3H)`, '1H'), p).toEqual([7, 2.1]);
    }
    for (const p of ['pH 7 (D2O buffer)', 'pH 7 (1H NMR sample)', 'pH 7']) expect(project(`${H1} 2.10 (s, 3H), ${p}`, '1H'), p).toEqual([2.1]);
  });
});

describe('a pH after a solvent’s shift written before the frequency', () => {
  it('leaves the measured list, whether it is a para proton or an acidity', () => {
    const early = '1H NMR (CD3CN, δ 1.32) (400 MHz)', rest = '7.20 (t, J = 7.4 Hz, 1H), 2.10 (s, 3H)';
    for (const t of [`${early} δ pH ${rest}`, `${early} pH 7.4; δ ${rest}`]) {
      expect(check(t), t).toEqual([['1H', 7.2, 2.1]]);
      expect(project(t, '1H'), t).toEqual([7.2, 2.1]);
    }
    // (shifts written before the frequency are the list where only a buffer's conditions come after it)
    for (const tail of ['pH 7.4, ionic strength 0.15', 'pH 7.4', 'pH of 7.4 (0.15 M NaCl)']) {
      const t = `13C NMR (δ 25.6, 30.1) (101 MHz, D2O), ${tail}`;
      expect(check(t), t).toEqual([['13C', 25.6, 30.1]]);
    }
  });
});

describe('carbons with labels and whole-number shifts', () => {
  it('are a carbon list with no nucleus in the heading', () => {
    expect(check('NMR (101 MHz, CDCl3) δ C-1 145, C-2 136')).toEqual([['13C', 145, 136]]);
    expect(check('13C NMR (101 MHz, CDCl3) δ C-1 145, C-2 136')).toEqual([['13C', 145, 136]]);
  });
  it('keep the solvent and frequency of a heading that names no nucleus', () => {
    for (const nucleus of ['', '13C ']) for (const colon of ['', ':']) {
      const [list] = parsePeakLists(`${nucleus}NMR${colon} (101 MHz, DMSO-d6) δ C-1 145, C-2 136, 57.3`);
      expect([list.nuc, list.solvent, list.sf, list.peaks.map((p) => p.value)], nucleus).toEqual(['13C', 'DMSO-d6', 101, [145, 136, 57.3]]);
    }
  });
});

describe('a multiplet written from its lower end', () => {
  it('is the same range', () => {
    for (const r of ['7.20 to 7.80', '7.80 to 7.20']) expect(check(`${H1} ${r}, 2.10 (s, 3H)`), r).toEqual([['1H', [7.2, 7.8], 2.1]]);
  });
});

describe('the charge of an ion with an isotope label', () => {
  // (the atomic masses of 12C, 13C, 1H and 14N, AME2020, https://www-nds.iaea.org/amdc/: C19[13C]N2H32 is 301.2599, half of it 150.6299; C20N2H32 300.2566, 150.1283)
  it('is told from the count before it by the calculated m/z', () => {
    const formula = (f: string, mz: string) => parseHrms(`HRMS (ESI+) m/z: [M]2+ Calcd for ${f} ${mz}; found ${mz}`)[2];
    expect(formula('C19[13C]N2H32+', '150.6294')).toBe('C19[13C]N2H32+');
    expect(formula('C20N2H32+', '150.1277')).toBe('C20N2H32+');
    expect(formula('C19[13C]N2H322+', '150.6294')).toBe('C19[13C]N2H32²+');
  });
});

describe('a first shift with too many digits after an equals sign', () => {
  it('is read rounded', () => {
    for (const d of ['=', '(ppm) =', '']) {
      expect(check(`${C13} ${d} 128.400000000, 77.1, 21.0`), d).toEqual([['13C', 128.4, 77.1, 21]]);
      expect(project(`${C13} ${d} 128.400000000, 77.1, 21.0`, '13C'), d).toEqual([128.4, 77.1, 21]);
    }
    // (a coupling's is none)
    expect(project(`${H1} 7.26 (d, J = 8.000000000 Hz, 1H)`, '1H')).toEqual([7.26]);
  });
});

describe('two shifts padded with many zeros', () => {
  it('are two', () => {
    for (const list of ['000000170,000000128', '0000170,0000128']) {
      expect(check(`${C13} ${list}`), list).toEqual([['13C', 170, 128]]);
      expect(project(`${C13} ${list}`, '13C'), list).toEqual([170, 128]);
    }
    // (zeros after the comma are decimals)
    expect(project(`${C13} 0000128,000000000`, '13C')).toEqual([128]);
  });
});

describe('the only shift of a report, before the frequency', () => {
  // residual peaks: CHCl3 7.26, CD3CN 1.32 (13C): Fulmer et al., Organometallics 2010, 29, 2176, doi:10.1021/om100106e
  it('is no reference of the other nucleus', () => {
    expect(check('13C NMR (CDCl3, δ 7.26) (101 MHz)')).toEqual([['13C', 7.26]]);
    expect(project('13C NMR (CDCl3, δ 7.26) (101 MHz)', '13C')).toEqual([7.26]);
    expect(project('1H NMR (CD3CN, δ 1.32) (400 MHz)', '1H')).toEqual([1.32]);
    // (its own nucleus's still is, and either is before a list)
    expect(project('13C NMR (CDCl3, δ 77.16) (101 MHz)', '13C')).toEqual([]);
    expect(project('13C NMR (CDCl3, δ 7.26) (101 MHz) 170.5, 21.0', '13C')).toEqual([170.5, 21]);
  });
});

describe('a benzoate beside a metal with no oxidation state', () => {
  it('is an anion of its own', () => {
    // no source needed: the anion’s formula and mass are typed in the line; what is checked is that they stay as typed
    const ion = (name: string) => { const c = parseCompound('1', name, []); parseData('HRMS (ESI−) m/z calcd for C7H5O2 121.0295, found 121.0290.', c); const h = c.values.hrms as { adduct?: string; formula?: string }; return [h.adduct, h.formula]; };
    for (const name of ['ruthenium tris(bipyridine) benzoate', 'ruthenium(II) tris(bipyridine) benzoate', 'copper bis(phenanthroline) benzoate']) expect(ion(name), name).toEqual(['[M]−', 'C7H5O2-']);
    // (an ester is none)
    expect(ion('palladium mediated methyl benzoate')[0]).toBe('[M−H]−');
  });
});

describe('a reference temperature after a slash', () => {
  it('is no density when the value follows it', () => {
    // no source needed: the values are the ones typed
    for (const t of ['20/2.00', '25/3.5', '20/4']) expect(readDensity([`Specific gravity ${t}: 0.98`]), t).toBe(0.98);
  });
});

describe('a pure compound’s flash point after a mixture’s', () => {
  it('is kept', () => {
    // no source needed: the text is cut, no value is worked out
    expect(ownFlash('132 °C (open cup) for the 80:20 mixture, 127 °C (closed cup) for the pure compound')).toBe('127 °C (closed cup) for the pure compound');
    expect(ownFlash('127 °C (closed cup), 132 °C (open cup) for the 80:20 mixture')).toBe('127 °C (closed cup)');
    // (never from its decimal point)
    for (const join of [' and', ',', '.']) expect(ownFlash(`132 °C for the 80:20 mixture${join} 127.5 °C for the pure compound`), join).toBe('127.5 °C for the pure compound');
    // (the mixture’s own reading in °F is none)
    expect(ownFlash('132 °C for the 80:20 mixture,127 °C for the pure compound')).toBe('127 °C for the pure compound');
    for (const more of ['270 °F', '270 °F (higher than for pure 2,4-isomer)', '120 °C for the mixture with pure glycerol']) expect(ownFlash(`132 °C for the 80:20 mixture, ${more}`), more).toBe('');
  });
});

describe('a liquid’s density before its vapor’s', () => {
  it('is read', () => {
    // no source needed: the values are the ones typed
    for (const v of ['(air = 1) 2.4', '(air = 1) 2.4.', '(air = 1) 2.4; NTP 1992', '2.4 (air = 1)']) expect(readDensity([`0.79 (liquid); vapor; ${v}`]), v).toBe(0.79);
    // (a gas's or vapor's own, against air)
    for (const t of ['1.25; gas; (NTP, 1992)', '2.07; gas; (air = 1)', '2.0; vapor; (air = 1)', '1.25; gas; (air = 1) 1.0', '2.07; vapor; (air = 1) 25 °C', '2.07; vapor; (air = 1) 20-25 °C', '2.07; vapor; (air = 1) 760 mmHg', '2.07; vapor; (air = 1) 1013 hPa', '2.07; vapor; (air = 1) 1992']) expect(readDensity([t]), t).toBeNull();
    expect(readDensity(['2.07; vapor; (air = 1); 0.60 at 20 °C (liquid)'])).toBe(0.6);
  });
});

describe('a compound said to distill without decomposition at normal pressure', () => {
  it('has the boiling point given beside it', () => {
    // no source needed: only whether there is one is checked, and the reading it comes from
    const from = (p: string) => readBoilingPoint([`100 °C at 10 mm Hg; distills without decomposition at ${p}`])?.from?.c ?? null;
    for (const p of ['760 mm Hg', '760 mmHg', '760 torr', '101.3 kPa', '1013 hPa', '1 atm']) expect(from(p), p).toBe(100);
    for (const p of ['20 mm Hg', '10 kPa', '76 mmHg']) expect(from(p), p).toBeNull();
  });
});

describe('thermal values at a geometry of like atoms', () => {
  // three carbons: an equilateral triangle, and one with a side longer by 0.15 Å
  const third = (a: number): Atom[] => [['C', 0, 0, 0], ['C', a, 0, 0], ['C', a / 2, Math.sqrt(1.5 ** 2 - (a / 2) ** 2), 0]];
  const sp = (atoms: Atom[]) => ({ route: '#p ccsd(t)/cc-pvtz', atoms, body: [' SCF Done:  E(RHF) = -115.0000000     A.U. after    9 cycles', ' CCSD(T)= -0.11550000000D+03'] });
  const freq = (atoms: Atom[]) => ({ route: '#p freq b3lyp/6-31g(d)', atoms, body: [' SCF Done:  E(RB3LYP) = -115.4000000     A.U. after    1 cycles',
    ' Sum of electronic and thermal Enthalpies=          -115.380000', ' Sum of electronic and thermal Free Energies=       -115.390000'] });
  it('are not used at another one', () => {
    const r = readQmOutput(gaussian(freq(third(1.5)), sp(third(1.65))), 'a.log')!;
    expect(r.free).toBeNull();
    expect(r.note).toMatch(/another geometry/);
    // no source needed: E(CCSD(T)) and the free energy's correction typed above
    expect(readQmOutput(gaussian(freq(third(1.5)), sp(third(1.5))), 'a.log')!.free).toBeCloseTo(-115.49, 9);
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

describe('a comparison made again in the background', () => {
  it('does not replace that of a list checked since', async () => {
    const held: (() => void)[] = [];
    let hold = false;
    const p = panelSetup([ethanol], { importedTables: () => (hold ? new Promise<null>((done) => { held.push(() => done(null)); }) : Promise.resolve(null)) } as unknown as Partial<NmrHost>);
    const shifts = () => (p.nmr as unknown as { checkState(i: number, m: boolean): { results: Map<string, { list: { peaks: { value: number }[] } }> } }).checkState(0, false).results.get('1H')!.list.peaks.map((x) => x.value);
    await settle();
    p.press('.nmr-check');
    p.paste('1H NMR (400 MHz) δ 3.70 (m, 2H), 1.22 (t, 3H)');
    p.press('.ck-run');
    await settle();
    p.press('.ck-edit');
    hold = true;
    p.press('.ck-cancel');
    await settle();
    expect(held.length).toBe(1);
    hold = false;
    p.press('.ck-edit');
    p.paste('1H NMR (400 MHz) δ 3.65 (m, 2H), 1.20 (t, 3H)');
    p.press('.ck-run');
    await settle();
    held[0]();
    await settle();
    expect(shifts()).toEqual([3.65, 1.2]);
  });
  it('is made with the prediction shown, when that changed while a pressed Check was at work', async () => {
    const held: (() => void)[] = [];
    let hold = true;
    const p = panelSetup([ethanol], { importedTables: () => (hold ? new Promise<null>((done) => { held.push(() => done(null)); }) : Promise.resolve(null)) } as unknown as Partial<NmrHost>);
    type Inner = { checkState(i: number, m: boolean): { solvent?: string; results: Map<string, unknown> }; shown: Map<number, { solvent: string }> };
    const inner = p.nmr as unknown as Inner;
    await settle();
    p.press('.nmr-check');
    p.paste('1H NMR (400 MHz) δ 3.70 (m, 2H), 1.22 (t, 3H)');
    p.press('.ck-run');
    await settle();
    expect(held.length).toBe(1);
    // (another prediction of the same structure is shown meanwhile)
    const was = inner.shown.get(0)!;
    inner.shown.set(0, { ...was, solvent: 'DMSO-d6' });
    hold = false;
    held[0]();
    await settle();
    expect(inner.checkState(0, false).solvent).toBe('DMSO-d6');
    expect(inner.checkState(0, false).results.size).toBe(1);
  });
});
