// @vitest-environment jsdom
//
// Batch 830: NMR, properties and analysis low-severity fixes. Each test fails on the code before
// the fix. Symbols new in this batch are imported at run time (`later`), so the file still loads
// there. Where a value is chemistry its source is named beside it; the rest (units converted,
// c1V1 = c2V2, counts added up, ids, settings) is plumbing worked out by hand.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Molecule } from 'openchemlib';

// the exact spectrum is "still being simulated" for the whole file (no worker in the test)
vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { askPlate } from '../src/ui/plate-dialog';
import type { PlateData } from '../src/design/plates';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';
import type { NamerGraph } from '../src/chem/namer-graph';
import { dilution, solutionMass } from '../src/chem/lab-calc';
import { putBackIons } from '../src/chem/model3d-build';
import type { Model3d } from '../src/chem/model3d-build';
import { refineWithXtb, type XtbRunner } from '../src/chem/xtb';
import { solventRows } from '../src/kb/solvents';
import { Doc } from '../src/model';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { countElectrons } from '../src/chem/electrons';
import { readQmOutput, orcaTheory } from '../src/chem/qm-output';
import { labeledIon } from '../src/chem/analysis';
import { parseAdduct } from '../src/chem/hrms';
import { ionInfo } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import { estimatePka } from '../src/chem/pka';
import { hammettSites } from '../src/chem/hammett-match';
import { predictSpectrum } from '../src/chem/nmr/spectrum';
import type { JAtom, JGraph } from '../src/chem/nmr/coupling';
import { parsePeakLists } from '../src/chem/nmr/check';
import { allWarnings } from '../src/si/checks';
import type { SiCompound } from '../src/si/project';
import { openProject } from './review-batch06-helpers';
import { couplings } from '../src/si/nmr';
import { isotopeMassOf } from '../src/si/isotope-masses';
import { nmrConditions } from '../src/si/spectra';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
class RO { observe() {} disconnect() {} }
(HTMLElement.prototype as unknown as Record<string, unknown>).setPointerCapture ??= () => {};
(HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView ??= () => {};
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let k = 0; k < 8; k++) await tick(0); };

beforeEach(() => { try { localStorage.clear(); } catch { /* none */ } document.body.innerHTML = ''; });
afterEach(() => { vi.unstubAllGlobals(); });

// ---------------------------------------------------------------- Insert ▸ Gel

describe('Gel window', () => {
  const q = <T extends Element>(s: string) => document.querySelector<T>(`dialog.plate-dialog ${s}`)!;
  const submit = () => q<HTMLFormElement>('form').dispatchEvent(new Event('submit', { cancelable: true }));
  const insert = async (unit?: PlateData['unit']): Promise<PlateData> => {
    const got = askPlate('gel', null, 14.4);
    if (unit) { const s = q<HTMLSelectElement>('select[name=unit]'); s.value = unit; s.dispatchEvent(new Event('change', { bubbles: true })); }
    submit();
    const out = (await got)!;
    for (const d of document.querySelectorAll('dialog')) d.remove();
    return out;
  };
  it('a new gel after one in bp has its marker and bands written in bp, not the kb numbers read as bp', async () => {
    await insert('bp');
    const g = await insert();
    expect(g.unit).toBe('bp');
    // the 1 kb ladder's 10 kb top band is 10000 bp (1 kb = 1000 bp), the sample band 3 kb is 3000 bp
    const marker = g.lanes.find((l) => l.ladder)!;
    expect(marker.marks.split(', ')[0]).toBe('10000');
    expect(g.lanes.some((l) => l.marks.startsWith('3000'))).toBe(true);
  });
  it('after one in kDa the marker is the protein marker, and after one in kb the gel is as before', async () => {
    await insert('kDa');
    const p = await insert();
    expect(p.unit).toBe('kDa');
    expect(p.lanes.find((l) => l.ladder)!.marks.split(', ')[0]).toBe('250');
    await insert('kb');
    const k = await insert();
    expect(k.unit).toBe('kb');
    expect(k.lanes.find((l) => l.ladder)!.marks.split(', ')[0]).toBe('10');
  });
});

// ---------------------------------------------------------------- NMR panel ▸ Check Data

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
const gAtom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
const gBond = (u: number, v: number) => ({ u, v, o: 1, ez: null, ring: false });
// ethanol: C0 (CH3), C1 (CH2), O2 (OH)
const ethanol: NamerGraph = { atoms: [gAtom('C', 3), gAtom('C', 2), gAtom('O', 1)], bonds: [gBond(0, 1), gBond(1, 2)] };
const ethanolMol = (x = 0, o = 'O') => ['', '', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  `${x.toFixed(4).padStart(10)}    0.0000    0.0000 C   0  0`, '    1.0000    0.0000    0.0000 C   0  0', `    2.0000    0.0000    0.0000 ${o.padEnd(3)} 0  0`,
  '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');

function panelSetup() {
  localStorage.setItem('ci-nmr-auto', '1');
  localStorage.setItem('ci-nmr-open', '1');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => emptyTable() })));
  const host: NmrHost = { url: 'nmr.bin', graph: vi.fn(async () => ({ graph: ethanol })), redraw: vi.fn(), copy: vi.fn(async () => {}), flash: vi.fn() };
  const nmr = new NmrPanel(host);
  return { nmr, host };
}
function attach(nmr: NmrPanel, molblock: string, map = [0, 1, 2]) {
  const root = document.createElement('div');
  root.id = 'analysis-section';
  root.innerHTML = '<div class="frag"><div class="an-buttons"></div></div>';
  document.body.append(root);
  nmr.attach(root, [{ molblock, map }]);
  return { root, details: root.querySelector<HTMLDetailsElement>('details.nmr')! };
}
async function check(details: HTMLElement, text: string) {
  details.querySelector<HTMLButtonElement>('.nmr-check')!.click();
  const ta = details.querySelector<HTMLTextAreaElement>('.ck-box textarea')!;
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  details.querySelector<HTMLButtonElement>('.ck-run')!.click();
  await settle();
}
// ethanol in CDCl3: CH2 3.72 (q), CH3 1.25 (t)
// ("NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1)
const ETHANOL_1H = '1H NMR (400 MHz, CDCl3) δ 3.72 (q, J = 7.0 Hz, 2H), 1.25 (t, J = 7.0 Hz, 3H)';

describe('NMR panel ▸ Check Data', () => {
  it('shows a structure\'s 1H findings after 19F was chosen for another structure', async () => {
    const { nmr } = panelSetup();
    const { root, details } = attach(nmr, ethanolMol());
    await settle();
    await check(details, ETHANOL_1H);
    expect(details.querySelector('.ck-tools')).not.toBeNull();
    // 19F chosen on a fluorinated structure elsewhere: ethanol's list still shows 1H, and so do its findings
    localStorage.setItem('ci-nmr-nuc', '19F');
    (nmr as unknown as { restyle(p: HTMLElement): void }).restyle(root);
    const text = details.querySelector('.nmr-body')!.textContent!;
    expect(text).not.toContain('was in the pasted text');
    expect(details.querySelectorAll('.ck-list li').length).toBeGreaterThan(0);
  });

  it('keeps the pasted peak report when an atom is moved, and not when an element changes', async () => {
    const { nmr } = panelSetup();
    const first = attach(nmr, ethanolMol());
    await settle();
    await check(first.details, ETHANOL_1H);
    expect(first.details.querySelector('.ck-tools')).not.toBeNull();
    // the CH3 carbon dragged 0.5 Å: the same structure, its check still there
    document.body.innerHTML = '';
    const moved = attach(nmr, ethanolMol(-0.5));
    await settle();
    expect(moved.details.querySelector('.ck-tools')).not.toBeNull();
    // O made N: another structure, with no check of its own
    document.body.innerHTML = '';
    const other = attach(nmr, ethanolMol(0, 'N'));
    await settle();
    expect(other.details.querySelector('.ck-tools')).toBeNull();
  });
  it('a second drawn copy of the same molecule has no share in the first one\'s pasted report', async () => {
    const { nmr } = panelSetup();
    const first = attach(nmr, ethanolMol());
    await settle();
    await check(first.details, ETHANOL_1H);
    expect(first.details.querySelector('.ck-tools')).not.toBeNull();
    // the same molfile, made of other atoms on the drawing
    document.body.innerHTML = '';
    const copy = attach(nmr, ethanolMol(), [3, 4, 5]);
    await settle();
    expect(copy.details.querySelector('.ck-tools')).toBeNull();
    // and the first copy, moved, still has its own
    document.body.innerHTML = '';
    const back = attach(nmr, ethanolMol(-0.5));
    await settle();
    expect(back.details.querySelector('.ck-tools')).not.toBeNull();
  });
});

// ---------------------------------------------------------------- Lab Calculator

describe('Lab Calculator', () => {
  it('a dilution with a value typed as 0 works nothing out, rather than taking the 0 for the unknown', () => {
    // c1 = 1 M, V1 = 10 mL, c2 = 0.5 M give V2 = 20 mL (c1V1 = c2V2); with V2 typed as 0 there is no unknown
    expect(dilution({ c1: 1, v1: 10, c2: 0.5 })!.v2).toBeCloseTo(20, 9);
    expect(dilution({ c1: 1, v1: 10, c2: 0.5, v2: 0 })).toBeNull();
    // and with a 0 among three values and one left empty: no answer either
    expect(dilution({ c1: 1, v1: 0, c2: 0.5 })).toBeNull();
  });
  it('a solution\'s mass for a purity of 0 % or less is no number', () => {
    // 0.1 M × 10 mL × 100 g/mol = 100 mg at 100 %, 200 mg at 50 %
    expect(solutionMass(0.1, 10, 100, 50)).toBeCloseTo(200, 9);
    expect(Number.isFinite(solutionMass(0.1, 10, 100, 0))).toBe(false);
    expect(Number.isFinite(solutionMass(0.1, 10, 100, -5))).toBe(false);
  });
  it('a purity typed as 0 in the window gives no mass to weigh, on Make a Solution and for an amount', async () => {
    const { LabCalculatorPane } = await later('ui/lab-calc-dialog');
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root: HTMLElement = pane.box.el;
    const rows = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .filter((r) => r.querySelector('span')!.firstChild?.textContent === label).map((r) => r.querySelector('input')!);
    const type = (input: HTMLInputElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    try {
      // Make a Solution: 0.1 M, 100 mL, 58.44 g/mol (plumbing: any numbers do); its Purity box is the second
      const [conc] = rows('Concentration'), [vol] = rows('Volume'), [, sMw] = rows('Mol. wt.'), [, sPur] = rows('Purity'), [weigh] = rows('Weigh out');
      type(conc, '0.1'); type(vol, '100'); type(sMw, '58.44'); type(sPur, '100');
      expect(weigh.value).not.toBe('');
      type(sPur, '0');
      expect(weigh.value).toBe('');
      // an amount: 1 mmol at 100 g/mol with a purity of 0: no mass (it was taken for 100 %)
      const [mw] = rows('Mol. wt.'), [pur] = rows('Purity');
      type(mw, '100'); type(pur, '0');
      const known = rows('Known amount')[0] ?? rows('Amount')[0];
      type(known, '1');
      expect(rows('Mass')[0].value).toBe('');
      type(pur, '50');
      expect(rows('Mass')[0].value).toBe('200');
    } finally {
      pane.box.el.remove();
    }
  });
});

// ---------------------------------------------------------------- 3-D models

describe('3-D Model', () => {
  it('a salt with more lone ions than atoms in the rest puts every ion at a real place', () => {
    // a lone C with three Na⁺ (made-up counts: what is checked is that no ion is placed from atom −1)
    const mol = new Molecule(4, 0);
    mol.addAtom(6);
    for (let k = 0; k < 3; k++) { const a = mol.addAtom(11); mol.setAtomCharge(a, 1); }
    const core = new Molecule(1, 0);
    core.addAtom(6);
    const out = putBackIons(core, mol, [1, 2, 3]);
    expect(out.getAllAtoms()).toBe(4);
    for (let i = 0; i < 4; i++) for (const v of [out.getAtomX(i), out.getAtomY(i), out.getAtomZ(i)]) expect(Number.isFinite(v)).toBe(true);
  });
  it('a salt of lone ions only, and an ion that must share an atom, are placed by the charge rule', () => {
    // (made-up counts and places: what is checked is where the ions go)
    // ions only (Na⁺ and Cl⁻ with nothing else): each at a real place, 3 Å apart or more
    const salt = new Molecule(2, 0);
    salt.setAtomCharge(salt.addAtom(11), 1);
    salt.setAtomCharge(salt.addAtom(17), -1);
    const two = putBackIons(new Molecule(0, 0), salt, [0, 1]);
    expect(two.getAllAtoms()).toBe(2);
    for (let i = 0; i < 2; i++) for (const v of [two.getAtomX(i), two.getAtomY(i), two.getAtomZ(i)]) expect(Number.isFinite(v)).toBe(true);
    // C, C⁻, C in a row with four Na⁺: once every atom has one, the fourth goes to the C⁻ again, as
    // the first did, not to the outermost C
    const mol = new Molecule(7, 0);
    mol.addAtom(6); mol.setAtomCharge(mol.addAtom(6), -1); mol.addAtom(6);
    for (let k = 0; k < 4; k++) mol.setAtomCharge(mol.addAtom(11), 1);
    const core = new Molecule(3, 2);
    [0, 1.5, 2.5].forEach((x, k) => { const a = core.addAtom(6); core.setAtomX(a, x); if (k === 1) core.setAtomCharge(a, -1); });
    const out = putBackIons(core, mol, [3, 4, 5, 6]);
    const from = (i: number, x: number) => Math.hypot(out.getAtomX(i) - x, out.getAtomY(i), out.getAtomZ(i));
    expect(from(3, 1.5)).toBeCloseTo(3, 6);
    expect(from(6, 1.5)).toBeCloseTo(3, 6);
  });

  // three carbons, no H: the shape is all that matters (made-up geometries and energies)
  const c3 = (): Model3d => ({
    atoms: [{ z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 6, charge: 0 }],
    bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 1, b: 2, order: 1, aromatic: false }],
    conformers: [{ xyz: [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0], energy: 1 }, { xyz: [0, 0, 0, 1.5, 0, 0, 3.0, 0.2, 0], energy: 2 }],
  });
  const xyz = (x3: number, y3: number) => `3\n\nC 0 0 0\nC 1.5 0 0\nC ${x3} ${y3} 0\n`;
  it('xTB Refine lists two conformers that optimized to the same shape once', async () => {
    const run: XtbRunner = async () => ({ xyz: xyz(2.0, 1.4), energy: -10 });
    const r = await refineWithXtb(c3(), { exe: 'xtb', solvent: '', opt: true, count: 2 }, run);
    expect(r.conformers).toHaveLength(1);
    expect(r.conformers[0].population).toBeCloseTo(1, 9);
  });
  it('xTB Refine keeps two that came out different, or the same shape 1 kcal/mol apart', async () => {
    let n = 0;
    const apart: XtbRunner = async () => ({ xyz: n++ ? xyz(4.5, 0) : xyz(2.0, 1.4), energy: -10 });
    expect((await refineWithXtb(c3(), { exe: 'xtb', solvent: '', opt: true, count: 2 }, apart)).conformers).toHaveLength(2);
    let m = 0;
    // 0.0016 hartree is 1.0 kcal/mol (1 hartree = 627.509 kcal/mol, CODATA 2018)
    const higher: XtbRunner = async () => ({ xyz: xyz(2.0, 1.4), energy: -10 + 0.0016 * m++ });
    expect((await refineWithXtb(c3(), { exe: 'xtb', solvent: '', opt: true, count: 2 }, higher)).conformers).toHaveLength(2);
  });
  it('xTB Refine counts a conformer that optimized to the mirror image of another once, with its forms in its degeneracy', async () => {
    // four carbons, the last one 1.3 Å above or below the plane of the other three: mirror images,
    // which no turn lays on each other (0.64 Å apart at best, more than the search's 0.5 Å; made-up
    // geometries and energies)
    const c4 = (): Model3d => ({
      atoms: [0, 1, 2, 3].map(() => ({ z: 6, charge: 0 })),
      bonds: [0, 1, 2].map((a) => ({ a, b: a + 1, order: 1, aromatic: false })),
      conformers: [{ xyz: [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0, 3.5, 1.4, 0], energy: 1, degeneracy: 1 }, { xyz: [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0, 1.5, 2.8, 0], energy: 2, degeneracy: 1 }],
    });
    const end = (sign: number) => `C 2.5 0.9 ${sign * 1.3}`;
    let n = 0;
    // (readXyz turns y and z over, as OpenChemLib's frame has them: a mirror either way)
    const mirror: XtbRunner = async () => ({ xyz: `4\n\nC 0 0 0\nC 1.5 0 0\nC 2.0 1.4 0\n${end(n++ ? -1 : 1)}\n`, energy: -10 });
    const r = await refineWithXtb(c4(), { exe: 'xtb', solvent: '', opt: true, count: 2 }, mirror);
    expect(r.conformers).toHaveLength(1);
    expect(r.conformers[0].degeneracy).toBe(2);
    // the same form twice: once, with the larger of the two degeneracies the search gave (not their sum)
    const twice = c4();
    twice.conformers[0].degeneracy = 2;
    const same: XtbRunner = async () => ({ xyz: `4\n\nC 0 0 0\nC 1.5 0 0\nC 2.0 1.4 0\n${end(1)}\n`, energy: -10 });
    const s = await refineWithXtb(twice, { exe: 'xtb', solvent: '', opt: true, count: 2 }, same);
    expect(s.conformers).toHaveLength(1);
    expect(s.conformers[0].degeneracy).toBe(2);
    expect(s.conformers[0].population).toBeCloseTo(1, 9);
  });
});

// ---------------------------------------------------------------- Knowledge Base ▸ Solvents

describe('Knowledge Base ▸ Solvents', () => {
  it('lists tert-butyl alcohol as ICH Q3C Class 2', () => {
    // ICH Q3C(R8), Impurities: Guideline for Residual Solvents (2021), Table 2: tertiary-butyl
    // alcohol, PDE 35 mg/day, concentration limit 3500 ppm
    const row = solventRows().find((r) => r.name === 'tert-Butyl alcohol')!;
    expect(row.ich).toBe('Class 2 (limit)');
    // (and a solvent the guideline doesn't list stays Not listed)
    expect(solventRows().find((r) => r.name === 'Water')!.ich).toBe('Not listed');
  });
  it('has the other solvents R8 gave PDEs: cyclopentyl methyl ether Class 2, 2-methyltetrahydrofuran Class 3', async () => {
    // ICH Q3C(R8) (2021): cyclopentyl methyl ether, PDE 15 mg/day, limit (15 × 1000)/10 = 1500 ppm,
    // Table 2; 2-methyltetrahydrofuran, PDE 50 mg/day, Table 3
    const { ICH_Q3C } = await later('kb/property-tables');
    expect(ICH_Q3C['Cyclopentyl methyl ether']).toEqual({ cls: 'Class 2 (limit)', ppm: 1500 });
    expect(ICH_Q3C['2-Methyltetrahydrofuran'].cls).toBe('Class 3 (low toxicity)');
  });
});

// ---------------------------------------------------------------- Side Panel ▸ Electron Count

describe('Side Panel ▸ Electron Count', () => {
  it('shows the count\'s notes, as the Analysis panel does', () => {
    // a metal written as a label that isn't read for its ligands, [Pd], with two Cl drawn on it
    const doc = new Doc();
    const m = doc.edit('m', () => {
      const metal = doc.addAtom(0, 0, 46, { label: '[Pd]' });
      doc.addBond(metal.id, doc.addAtom(30, 0, 17).id);
      doc.addBond(metal.id, doc.addAtom(-30, 0, 17).id);
      return metal.id;
    });
    const notes = countElectrons(doc, m)[0].notes;
    expect(notes.length).toBeGreaterThan(0);
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    const ids = [...doc.fragmentOf(m)];
    const sel = (): Selection => ({ atoms: new Set(ids), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }) as unknown as Selection;
    const p: StylePanel = new StylePanel(section, body, doc, sel, () => p.refresh());
    p.refresh(true);
    expect(body.querySelector('.ec-panel')!.textContent).toContain(notes[0]);
  });
});

// ---------------------------------------------------------------- Energy diagrams ▸ Gaussian and ORCA

const orientation = (atoms: [number, number, number, number][]) => [
  '                         Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  ...atoms.map(([z, x, y, w], i) => `      ${i + 1}          ${z}           0        ${x.toFixed(6)}    ${y.toFixed(6)}    ${w.toFixed(6)}`),
  ' ---------------------------------------------------------------------',
];
const gJob = (route: string, body: string[], first = false) => [
  ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
  ' ----------------------------------------------------------------------', ` ${route}`,
  ' ----------------------------------------------------------------------', ...body,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
// geometries built from textbook bond lengths (C–C 1.53, C–O 1.43, C–H 1.09, O–H 0.94-0.96 Å):
// ethanol and dimethyl ether, both C2H6O
const ETHANOL: [number, number, number, number][] = [[6, 0, 0, 0], [6, 1.53, 0, 0], [8, 2.04, 1.35, 0], [1, -0.37, -1.03, 0], [1, -0.37, 0.51, 0.89], [1, -0.37, 0.51, -0.89], [1, 1.9, -0.51, 0.89], [1, 1.9, -0.51, -0.89], [1, 2.98, 1.33, 0]];
const DME: [number, number, number, number][] = [[6, 0, 0, 0], [8, 1.41, 0, 0], [6, 2.0, 1.28, 0], [1, -0.37, -1.03, 0], [1, -0.37, 0.51, 0.89], [1, -0.37, 0.51, -0.89], [1, 3.09, 1.28, 0], [1, 1.64, 1.79, 0.89], [1, 1.64, 1.79, -0.89]];
const thermal = [' Sum of electronic and thermal Enthalpies=           -154.900000', ' Sum of electronic and thermal Free Energies=        -154.930000'];

describe('Energy diagrams ▸ Gaussian and ORCA logs', () => {
  it('a log whose jobs are on two isomers (same formula) takes no thermal values from the other one', () => {
    const log = [
      gJob('#p opt freq b3lyp/6-31g(d)', [...orientation(ETHANOL), ' SCF Done:  E(RB3LYP) =  -155.0000000     A.U. after    9 cycles', ...thermal], true),
      gJob('#p b3lyp/6-311+g(d,p) geom=check', [...orientation(DME), ' SCF Done:  E(RB3LYP) =  -155.0500000     A.U. after    9 cycles']),
    ].join('\n');
    const r = readQmOutput(log, 'x.log')!;
    expect(r.free).toBeNull();
    expect(r.note).toMatch(/Job 1 of the log is on another molecule/);
    // the same molecule in both jobs (moved a little): the frequency job's thermal correction is used (G − E added to the single point)
    const moved = ETHANOL.map(([z, x, y, w]) => [z, x + 0.02, y, w] as [number, number, number, number]);
    const same = [
      gJob('#p opt freq b3lyp/6-31g(d)', [...orientation(ETHANOL), ' SCF Done:  E(RB3LYP) =  -155.0000000     A.U. after    9 cycles', ...thermal], true),
      gJob('#p b3lyp/6-311+g(d,p) geom=check', [...orientation(moved), ' SCF Done:  E(RB3LYP) =  -155.0500000     A.U. after    9 cycles']),
    ].join('\n');
    expect(readQmOutput(same, 'x.log')!.free).toBeCloseTo(-155.05 + (-154.93 - -155.0), 6);
  });

  // a benzene ring (C–C 1.39 Å) with C–H 1.09 and C–F 1.35 Å outward (textbook bond lengths), F on
  // the ring carbons given: 1,2 (ortho) or 1,4 (para) difluorobenzene, both C6H4F2
  const difluoro = (f: number[]): [number, number, number, number][] => [0, 1, 2, 3, 4, 5].flatMap((k) => {
    const t = (k * Math.PI) / 3, out = f.includes(k) ? 1.35 : 1.09;
    return [[6, 1.39 * Math.cos(t), 1.39 * Math.sin(t), 0], [f.includes(k) ? 9 : 1, (1.39 + out) * Math.cos(t), (1.39 + out) * Math.sin(t), 0]] as [number, number, number, number][];
  });
  const sp = ' SCF Done:  E(RB3LYP) =  -430.0500000     A.U. after    9 cycles';
  const opt = [' SCF Done:  E(RB3LYP) =  -430.0000000     A.U. after    9 cycles', ' Sum of electronic and thermal Enthalpies=           -429.900000', ' Sum of electronic and thermal Free Energies=        -429.930000'];
  it('isomers whose atoms have the same kinds of neighbors (o- and p-difluorobenzene) are two molecules', () => {
    const log = [
      gJob('#p opt freq b3lyp/6-31g(d)', [...orientation(difluoro([0, 1])), ...opt], true),
      gJob('#p b3lyp/6-311+g(d,p) geom=check', [...orientation(difluoro([0, 3])), sp]),
    ].join('\n');
    const r = readQmOutput(log, 'x.log')!;
    expect(r.free).toBeNull();
    expect(r.note).toMatch(/Job 1 of the log is on another molecule/);
  });
  it('a partial bond a little either side of the bond cutoff in two jobs is the same molecule', () => {
    // an SN2 transition state, [Cl···CH3···Cl]−: C–Cl 2.25 Å in one job and 2.21 Å in the next, either
    // side of the C–Cl cutoff (covalent radii 0.76 + 1.02, plus 0.45 Å = 2.23 Å); planar CH3, C–H 1.07 Å
    const ts = (cl: number): [number, number, number, number][] => [[6, 0, 0, 0], [17, cl, 0, 0], [17, -cl, 0, 0],
      [1, 0, 1.07, 0], [1, 0, -0.535, 0.927], [1, 0, -0.535, -0.927]];
    const log = [
      gJob('#p opt=ts freq b3lyp/6-31g(d)', [...orientation(ts(2.25)), ...opt], true),
      gJob('#p b3lyp/6-311+g(d,p) geom=check', [...orientation(ts(2.21)), sp]),
    ].join('\n');
    const r = readQmOutput(log, 'x.log')!;
    expect(r.free).toBeCloseTo(-430.05 + (-429.93 - -430.0), 6);
    expect(r.note ?? '').not.toMatch(/another molecule/);
  });
  it('a broken last job of a log that stopped early does not make the good jobs another molecule; most jobs choose the bonds', () => {
    // (ethanol with its O 2.6 Å from its C: a clear break)
    const broken = ETHANOL.map(([z, x, y, w], i) => (i === 2 || i === 8 ? [z, x + 1.2, y + 1.2, w] : [z, x, y, w]) as [number, number, number, number]);
    const stopped = [
      gJob('#p opt freq b3lyp/6-31g(d)', [...orientation(ETHANOL), ' SCF Done:  E(RB3LYP) =  -155.0000000     A.U. after    9 cycles', ...thermal], true),
      [' ----------------------------------------------------------------------', ' #p b3lyp/6-311+g(d,p) geom=check',
        ' ----------------------------------------------------------------------', ...orientation(broken)].join('\n'),
    ].join('\n');
    const r = readQmOutput(stopped, 'x.log')!;
    expect(r.free).toBeCloseTo(-154.93, 6);
    expect(r.note ?? '').not.toMatch(/another molecule/);
    // two jobs on ethanol and a finished last one on dimethyl ether: the ethanol jobs are kept
    const most = [
      gJob('#p opt freq b3lyp/6-31g(d)', [...orientation(ETHANOL), ' SCF Done:  E(RB3LYP) =  -155.0000000     A.U. after    9 cycles', ...thermal], true),
      gJob('#p b3lyp/6-311+g(d,p) geom=check', [...orientation(ETHANOL), ' SCF Done:  E(RB3LYP) =  -155.0500000     A.U. after    9 cycles']),
      gJob('#p b3lyp/6-311+g(d,p)', [...orientation(DME), ' SCF Done:  E(RB3LYP) =  -155.0600000     A.U. after    9 cycles']),
    ].join('\n');
    const m = readQmOutput(most, 'x.log')!;
    expect(m.scf).toBeCloseTo(-155.05, 6);
    expect(m.free).toBeCloseTo(-155.05 + (-154.93 - -155.0), 6);
    expect(m.note).toMatch(/Job 3 of the log is on another molecule/);
  });

  const WATER: [number, number, number, number][] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]];
  const METHANE: [number, number, number, number][] = [[6, 0, 0, 0], [1, 0.63, 0.63, 0.63], [1, -0.63, -0.63, 0.63], [1, -0.63, 0.63, -0.63], [1, 0.63, -0.63, -0.63]];
  const cbs = [' CBS-QB3 (0 K)=          -76.337396 CBS-QB3 Energy=          -76.334561', ' CBS-QB3 Enthalpy=       -76.333617 CBS-QB3 Free Energy=     -76.355045'];
  it('a composite job followed by a --Link1-- job is two jobs: no composite energy with the other job\'s geometry', () => {
    // a --Link1-- job on another molecule: the energy and the geometry both from that job, and a note
    // (Gaussian announces a --Link1-- job after the one before it ends)
    const link1 = ' Link1:  Proceeding to internal job step number  2.';
    const other = [
      gJob('#p cbs-qb3', [...orientation(WATER), ' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after    9 cycles', ...cbs], true), link1,
      gJob('#p b3lyp/6-31g(d)', [...orientation(METHANE), ' SCF Done:  E(RB3LYP) =  -40.5000000     A.U. after    9 cycles']),
    ].join('\n');
    const r = readQmOutput(other, 'h2o.log')!;
    expect(r.atoms.map((a) => a.el)).toEqual(['C', 'H', 'H', 'H', 'H']);
    expect(r.scf).toBeCloseTo(-40.5, 6);
    expect(r.note).toMatch(/Job 1 of the log is on another molecule/);
    // a --Link1-- job on the same molecule: the composite's own energies are kept
    const same = [
      gJob('#p cbs-qb3', [...orientation(WATER), ' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after    9 cycles', ...cbs], true), link1,
      gJob('#p b3lyp/6-31g(d) pop=nbo geom=check', [...orientation(WATER), ' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles']),
    ].join('\n');
    const w = readQmOutput(same, 'h2o.log')!;
    expect(w.atoms.map((a) => a.el)).toEqual(['O', 'H', 'H']);
    expect(w.scf).toBeCloseTo(-76.337396, 6);
    expect(w.free).toBeCloseTo(-76.355045, 6);
  });
  it('a composite job\'s own steps, with no Normal termination between them, stay one job', () => {
    const steps = [
      ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
      ' ----------------------------------------------------------------------', ' #p cbs-qb3',
      ' ----------------------------------------------------------------------', ...orientation(WATER),
      ' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after    9 cycles',
      ' ----------------------------------------------------------------------', ' #P Geom=AllCheck Guess=TCheck SCRF=Check RMP2(Full)/CBSB3',
      ' ----------------------------------------------------------------------', ...orientation(WATER), ...cbs,
      ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    const r = readQmOutput(steps, 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.337396, 6);
    expect(r.note).toBeUndefined();
  });
  it('a composite step after a Normal termination of its own stays with its job; only a --Link1-- job is split off', () => {
    // a step whose route Gaussian wrote (Geom=AllCheck Guess=TCheck), after a Normal termination and
    // the step's announcement, and a route after a Normal termination with no announcement
    const step = (route: string, announce: boolean) => [
      ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
      ' ----------------------------------------------------------------------', ' #p cbs-qb3',
      ' ----------------------------------------------------------------------', ...orientation(WATER),
      ' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after    9 cycles',
      ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.', ...(announce ? [' Link1:  Proceeding to internal job step number  2.'] : []),
      ' ----------------------------------------------------------------------', ` ${route}`,
      ' ----------------------------------------------------------------------', ...orientation(METHANE), ...cbs,
      ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    for (const log of [step('#P Geom=AllCheck Guess=TCheck SCRF=Check RMP2(Full)/CBSB3', true), step('#P RMP2(Full)/CBSB3', false)]) {
      const r = readQmOutput(log, 'h2o.log')!;
      expect(r.scf).toBeCloseTo(-76.337396, 6);
      expect(r.note ?? '').not.toMatch(/another molecule/);
    }
  });

  it('an ORCA job that names only a new basis set is labeled with that basis', () => {
    const out = [
      '                                 * O   R   C   A *',
      '|  1> ! B3LYP D3BJ def2-SVP Opt',
      '|  2> * xyz 0 1',
      '|  3> $new_job',
      '|  4> ! def2-TZVP',
      'FINAL SINGLE POINT ENERGY      -76.300000000000',
      '                         $$$$$$$$$$$$$$$$  JOB NUMBER  2 $$$$$$$$$$$$$$',
      'FINAL SINGLE POINT ENERGY      -76.400000000000',
      '                             ****ORCA TERMINATED NORMALLY****',
    ].join('\n');
    const r = readQmOutput(out, 'w.out')!;
    // (the label's spelling is the reader's own for that input line)
    expect(r.theory).toBe(orcaTheory(['! B3LYP D3BJ def2-TZVP']));
    expect(r.theory).toContain('TZVP');
  });
  it('an ORCA job that names only a dispersion correction is labeled with it and the method and basis before it', () => {
    const out = [
      '                                 * O   R   C   A *',
      '|  1> ! B3LYP def2-SVP Opt',
      '|  2> * xyz 0 1',
      '|  3> $new_job',
      '|  4> ! D3BJ',
      'FINAL SINGLE POINT ENERGY      -76.300000000000',
      '                         $$$$$$$$$$$$$$$$  JOB NUMBER  2 $$$$$$$$$$$$$$',
      'FINAL SINGLE POINT ENERGY      -76.400000000000',
      '                             ****ORCA TERMINATED NORMALLY****',
    ].join('\n');
    expect(readQmOutput(out, 'w.out')!.theory).toBe(orcaTheory(['! B3LYP D3BJ def2-SVP']));
  });
});

// ---------------------------------------------------------------- Analysis panel ▸ ions

describe('Analysis panel ▸ ions', () => {
  // ethanol-18O, CH3CH2[18OH]: C2H6O with its O labeled (counts added up by hand). Atomic masses from
  // "The AME 2020 atomic mass evaluation (II). Tables, graphs and references", Chinese Physics C 45,
  // 030003 (2021), doi:10.1088/1674-1137/abddaf: 1H 1.00782503223 u, 18O 17.99915961286 u, 12C 12 u;
  // electron 0.000548579909065 u (CODATA 2018). Exact mass 24 + 6 × 1.00782503223 + 17.99915961286
  // = 48.04610980624 u.
  const ethanol18 = (smiles = 'CC[18OH]') => ({ formula: 'C2H6O', exact: 48.04610980624, mw: 48.07, charge: 0, smiles, labeled: smiles.includes('['), props: { counts: { C: 2, H: 6, O: 1 } } }) as unknown as FragmentResult;
  it('[M+H-H2[18O]]+ of an 18O-labeled alcohol is made: C2H5, the labeled O lost with the water', () => {
    const counts = new Map([['C', 2], ['H', 6], ['O', 1]]);
    const lab = labeledIon(counts, parseAdduct('[M+H-H2[18O]]+'), 'CC[18OH]')!;
    expect(lab).not.toBeNull();
    expect(Object.fromEntries(lab.counts!)).toEqual({ C: 2, H: 5 });
    const ion = ionInfo(ethanol18(), '[M+H-H2[18O]]+');
    expect(ion).not.toBeNull();
    expect(ion!.formula).toBe('C2H5');
    // m/z = 48.04610980624 + 1.00782503223 − 0.000548579909065 − (2 × 1.00782503223 + 17.99915961286)
    // = 29.0385766 (C2H5+: 24 + 5 × 1.00782503223 − 0.000548579909065); the 18O the adduct names is
    // weighed once, not taken off again as a labeled loss
    expect(lab.loss).toBeCloseTo(0, 6);
    expect(ion!.mz).toBeCloseTo(29.0385766, 4);
  });
  it('an unlabeled alcohol has no [18O] to lose', () => {
    expect(labeledIon(new Map([['C', 2], ['H', 6], ['O', 1]]), parseAdduct('[M+H-H2[18O]]+'), 'CCO')).toBeNull();
    expect(ionInfo(ethanol18('CCO'), '[M+H-H2[18O]]+')).toBeNull();
  });
  it('the HRMS formula of a 14C-labeled compound writes its 14C apart', () => {
    // acetic acid-2-14C, [14CH3]C(=O)O: C2H4O2, one C a 14C; [M+H]+ adds an H
    const r = { formula: 'C2H4O2', exact: 62.0216, mw: 62.05, charge: 0, smiles: '[14CH3]C(=O)O', labeled: true, props: { counts: { C: 2, H: 4, O: 2 } } } as unknown as FragmentResult;
    const ion = ionInfo(r, '[M+H]+')!;
    expect(ion.formula).not.toBe('C2H5O2');
    expect(ion.formula).toContain('¹⁴C');
    // (a radionuclide has no isotope pattern)
    expect(ion.pattern).toBeNull();
  });
});

// ---------------------------------------------------------------- pKa and Hammett

describe('pKa estimates', () => {
  const sites = (smiles: string) => estimatePka(jsonOf(smiles)).filter((s) => s.kind === 'acid');
  it('boric acid is not called a boronic acid; phenyl- and methylboronic acids still are', () => {
    expect(sites('OB(O)O').filter((s) => s.group === 'boronic acid')).toEqual([]);
    expect(sites('OB(O)c1ccccc1').filter((s) => s.group === 'boronic acid')).toHaveLength(1);
    expect(sites('CB(O)O').filter((s) => s.group === 'boronic acid')).toHaveLength(1);
    // diphenylborinic acid, Ph2B–OH, is no boronic acid either
    expect(sites('OB(c1ccccc1)c1ccccc1').filter((s) => s.group === 'boronic acid')).toEqual([]);
  });
  it('sulfuric acid is no sulfonic acid, and has no two sites the same; a disulfonic acid keeps one per S', () => {
    // (sulfuric acid's first pKa gets no estimate: it is far below the rules' range, and published
    // values differ by several units; hydrogen sulfate is read as its neutral parent, sulfuric acid)
    expect(sites('OS(=O)(=O)O')).toEqual([]);
    expect(sites('OS(=O)(=O)[O-]')).toEqual([]);
    expect(sites('CS(=O)(=O)O')).toHaveLength(1);
    expect(sites('OS(=O)(=O)CCS(=O)(=O)O')).toHaveLength(2);
  });
});

describe('Hammett constants', () => {
  it('a core whose marked ring is a pyridine is refused; a benzene core still reads', () => {
    expect(hammettSites(RDKit, 'Nc1ccc(Cl)cn1', '[NH2:1]c1ccc(*)cn1')).toEqual({ error: expect.stringMatching(/benzene/) });
    expect(hammettSites(RDKit, 'Nc1ccc(Cl)cc1', '[NH2:1]c1ccc(*)cc1')).toHaveProperty('sites');
  });
});

// ---------------------------------------------------------------- Simulated 1H spectrum

const J = (el: string, h: number): JAtom => ({ el, arom: false, h });
const linesNear = (s: ReturnType<typeof predictSpectrum>, ppm: number, within = 0.3) => {
  const f = [...s.lines.hz].map((x, k) => [x, s.lines.intensity[k]]).filter(([x, i]) => Math.abs(x / s.sf - ppm) < within && i > 0.02).map(([x]) => x).sort((a, b) => a - b);
  return f.filter((x, k) => k === 0 || x - f[k - 1] > 0.5);
};

describe('Simulated 1H spectrum', () => {
  it('ethylene is a singlet on Fast, as on Balanced', () => {
    // ethylene: δ 5.40 (s) in CDCl3
    // ("NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1)
    const eth: JGraph = { atoms: [J('C', 2), J('C', 2)], bonds: [{ u: 0, v: 1, o: 2 }] };
    for (const q of ['fast', 'balanced'] as const) expect(linesNear(predictSpectrum(eth, [5.40, 5.40], ['a', 'a'], 400, q), 5.40), q).toHaveLength(1);
  });
  it('a CH2 with a predicted gap is drawn at its two shifts on Fast, as the table lists it', async () => {
    // a CH2 between two carbons with no H (no couplings): a 0.3 ppm gap puts its protons at 3.15
    // and 2.85 ppm (the gap is given; plumbing)
    const g: JGraph = { atoms: [J('C', 0), J('C', 2), J('C', 0)], bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }] };
    const s = predictSpectrum(g, [NaN, 3.0, NaN], ['a', 'b', 'c'], 400, 'fast', 0.9, [], { 1: 0.3 });
    // each proton a doublet from its geminal partner, with the same sp3 geminal coupling Balanced and
    // the table use for a CH2 that has none of its own: four lines, two about each shift
    const { GEM_SP3 } = await later('chem/nmr/spectrum');
    const at = linesNear(s, 3.0);
    const half = Math.abs(GEM_SP3) / 2;
    expect(at).toHaveLength(4);
    [2.85 * 400 - half, 2.85 * 400 + half, 3.15 * 400 - half, 3.15 * 400 + half].forEach((hz, k) => expect(at[k]).toBeCloseTo(hz, 1));
    // two equivalent CH2 (one group) with gaps 0.2 and 0.4 ppm: drawn at the group's mean gap, 0.3,
    // as the table's rows give it
    const g2: JGraph = { atoms: [J('C', 0), J('C', 2), J('C', 0), J('C', 2), J('C', 0)], bonds: [0, 1, 2, 3].map((u) => ({ u, v: u + 1, o: 1 })) };
    const s2 = predictSpectrum(g2, [NaN, 3.0, NaN, 3.0, NaN], ['a', 'b', 'c', 'b', 'a'], 400, 'fast', 0.9, [], { 1: 0.2, 3: 0.4 });
    const at2 = linesNear(s2, 3.0);
    expect(at2).toHaveLength(4);
    [2.85 * 400 - half, 2.85 * 400 + half, 3.15 * 400 - half, 3.15 * 400 + half].forEach((hz, k) => expect(at2[k]).toBeCloseTo(hz, 1));
    // with no gap, one line at 3.00
    expect(linesNear(predictSpectrum(g, [NaN, 3.0, NaN], ['a', 'b', 'c'], 400, 'fast'), 3.0)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- Check NMR Data ▸ reading lists

describe('Check NMR Data ▸ reading lists', () => {
  it('a 31P list on its own is no 13C list', () => {
    // (the 31P value is no chemistry, only a number: one above 20 is what a list with no heading would
    // be guessed 13C for. The 19F one is CFCl3, 0 by definition: "NMR nomenclature. Nuclear spin
    // properties and conventions for chemical shifts (IUPAC Recommendations 2001)", Pure Appl. Chem.
    // 2001, 73, 1795, doi:10.1351/pac200173111795)
    expect(parsePeakLists('31P NMR (162 MHz, CDCl3) δ 29.1.')).toEqual([]);
    expect(parsePeakLists('  19F NMR (376 MHz, CDCl3) δ 0.0 (s, 1F).')).toEqual([]);
    // a list with no header is still read, and guessed from its own numbers, not an HRMS m/z after it
    const plain = parsePeakLists('δ 7.26 (s, 1H), 2.17 (s, 3H). HRMS (ESI) calcd 151.0754');
    expect(plain.map((l) => l.nuc)).toEqual(['1H']);
    expect(plain[0].peaks.map((p) => p.value)).toEqual([7.26, 2.17]);
  });
  it('a list with no heading after an Rf or a melting point is still read', () => {
    // (the shifts are only numbers to read back: they are not compared with any structure)
    for (const text of ['Rf 0.35 (hexanes/EtOAc 4:1); δ 7.26 (s, 1H), 2.17 (s, 3H).', 'mp 120 °C. δ 7.26 (s, 1H), 2.17 (s, 3H).']) {
      const lists = parsePeakLists(text);
      expect(lists.map((l) => l.nuc), text).toEqual(['1H']);
      expect(lists[0].peaks.map((p) => p.value), text).toEqual([7.26, 2.17]);
    }
  });
});

// ---------------------------------------------------------------- SI Project

const compound = (nmr: unknown[]): SiCompound => ({ kind: 'compound', id: 'c-1', folder: 'c-1', data: { fields: [{ key: 'nmr' }], values: { nmr } }, sectionId: 's-1', schemeId: null });

describe('SI Project', () => {
  it('two NMR reports with no id each keep their own text for the checks', async () => {
    // CHCl3 in CDCl3 at δ 7.26 (s)
    // ("NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1)
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    c.data.values = { nmr: [
      { id: '', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' },
      { id: '', nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 128.4' },
    ] };
    const ws = allWarnings(p, c, p.idReport(), null);
    expect(ws.some((w) => w.check === 'impurity' && w.message.includes('7.26'))).toBe(true);
  });
  it('a report with no id and one whose id is "0" keep their warnings apart; a lone report with no id keeps SI Assistant\'s key', async () => {
    // (CHCl3 at δ 7.26, as above)
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    c.data.values = { nmr: [
      { nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' },
      { id: '0', nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 2.17 (s, 3H)' },
    ] };
    const keys = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity' && w.message.includes('7.26')).map((w) => w.key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    // (with no report whose id is "0", the place is the key, as SI Assistant writes it)
    c.data.values = { nmr: [{ nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' }] };
    expect(allWarnings(p, c, p.idReport(), null).find((w) => w.check === 'impurity')!.key).toBe('impurity:0:7.26');
  });
  it('a decimal integration of 10 or more is no coupling constant', () => {
    expect(couplings('7.20 (m, J = 7.0 Hz, 21.5H)').map((c) => c.value)).toEqual([7]);
    // (and the usual lists still read)
    expect(couplings('J = 8.3, 2.0 Hz').map((c) => c.value)).toEqual([8.3, 2]);
    expect(couplings('J = 7,5 Hz').map((c) => c.value)).toEqual([7.5]);
  });
  it('an element with no isotope masses gives none, not NaN', () => {
    expect(isotopeMassOf('Db', 0)).toBeNull();
    // (an element with masses still has them: ¹²C is 12 u exactly, by definition of the unit)
    expect(isotopeMassOf('C', 12)).toBe(12);
  });
  it('the spectrum caption takes its conditions from the first NMR report of the nucleus that gives them', () => {
    const c = compound([
      { nucleus: '1H', text: '' },
      { nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' },
    ]);
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'CDCl₃']);
    expect(nmrConditions(compound([{ nucleus: '1H', text: '' }]), '1H')).toEqual(['', '']);
  });
});

// ---------------------------------------------------------------- Mass Fragmentation

describe('Mass Fragmentation', () => {
  it('a structure whose element changed while the engine worked is not labeled with the old pieces', async () => {
    const { fragmentUnchanged } = await later('chem/fragments');
    const { toMolfile } = await later('chem/molfile');
    const doc = new Doc();
    const ids = doc.edit('m', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6), c = doc.addAtom(28.8, 0, 8);
      doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
      return [a.id, b.id, c.id];
    });
    const frag = doc.fragmentOf(ids[0]);
    const mb = toMolfile(doc, frag).molblock;
    expect(fragmentUnchanged(doc, ids[0], frag, mb)).toBe(true);
    // O made N: the same ids, another structure
    doc.edit('n', () => doc.updateAtom(ids[2], { z: 7 }));
    expect(fragmentUnchanged(doc, ids[0], frag, mb)).toBe(false);
  });
});
