// @vitest-environment jsdom
//
// High-severity review fixes, charts and science windows:
//   1. Saving while the chart pane is open put back a chart change undone on the ribbon.
//   2. Copy in the chart pane's grid with a whole column (or row, or the sheet) selected went
//      through every row of the sheet.
//   3. Importing a second pathway's files into the Energy Diagram window could leave the first
//      pathway's free energies under an axis of electronic energies.
//   4. In the Lab Calculator, typing the limiting reagent's amount a digit at a time changed the
//      amount already typed for the reagent.
//   5. Adding a marker lane to a gel changed the unit of the bands already there (3 kb became 3 bp).
//   6. Format Painter onto whole columns, rows or the whole sheet built a cell for every row.
//
// Values: 1 kb = 1000 bp (SI prefix kilo-, BIPM SI Brochure, 9th ed., 2019, Table 7); 1 hartree =
// 627.509474 kcal/mol (CODATA 2018, hartree energy 4.3597447222071e-18 J times the Avogadro
// constant over 4184 J/kcal); equivalents are the reagent's amount of substance over the limiting
// reagent's, a molar ratio (amount of substance n = m/M: IUPAC Green Book, Quantities, Units and
// Symbols in Physical Chemistry, 3rd ed., 2007, section 2.10; equivalents and the limiting reagent:
// Harwood, Moody and Percy, Experimental Organic Chemistry, 2nd ed., Blackwell, 1999, on
// stoichiometry and yield). Energies in the made-up output files are invented for the test.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, flushChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { showLabCalculator } from '../src/ui/lab-calc-dialog';
import { askPlate } from '../src/ui/plate-dialog';
import type { PlateData } from '../src/design/plates';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { paintCells } from '../src/format-painter';
import { flushChartPaneNow } from '../src/ui/chart-pane-hub';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));

describe('the chart pane', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** A chart "on a page" with its own list of steps (as the chart pane tests' page). */
  function page(start: ChartBox) {
    let now: ChartBox | null = start;
    const commits: ChartBox[] = [];
    const steps: ChartBox[] = [];
    const b: ChartBinding = {
      current: () => now,
      commit: (x, _final, pictureOnly) => { commits.push(x); if (!pictureOnly) steps.push(now!); now = sizedBox(x, now!.chart.w, now!.chart.h); },
      remove: () => { now = null; },
      undo: () => { const was = steps.pop(); if (was) now = was; },
      redo: () => {},
    };
    return { b, commits, get now() { return now; } };
  }
  const pane = () => document.getElementById('chart-pane')!;

  it('Save after Undo on the ribbon keeps the chart as undone (no change put back)', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    pane().querySelector<HTMLButtonElement>('.cpane-kinds [data-kind="line"]')!.click();
    vi.advanceTimersByTime(400);
    expect(p.commits).toHaveLength(1);
    expect(p.now!.chart.kind).toBe('line');
    // Undo on the ribbon: the page goes back, the pane is not told
    p.b.undo();
    expect(p.now!.chart.kind).toBe('column');
    // Save: the pane's waiting changes go onto the page first
    flushChartPane();
    expect(p.now!.chart.kind).toBe('column');
    expect(p.commits).toHaveLength(1);
  });

  it('Undo on the ribbon with a pane change still waiting takes that change back, and it never comes back', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    pane().querySelector<HTMLButtonElement>('.cpane-kinds [data-kind="line"]')!.click();
    // within the moment the pane waits: the change is not on the page yet
    expect(p.commits).toHaveLength(0);
    // the ribbon's Undo and Redo put the pane's waiting change on the page first (main.ts, read below)
    flushChartPaneNow();
    p.b.undo();
    vi.advanceTimersByTime(1000);
    flushChartPane();
    expect(p.now!.chart.kind).toBe('column');
    expect(p.commits).toHaveLength(1);
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    // (Undo through settlePendingEdits, which saves the chart pane's change first, whatever is in front)
    const first = (head: string) => { const at = main.indexOf(head); return main.slice(at, main.indexOf('\n}\n', at)).split('\n').slice(0, 5).join('\n'); };
    expect(first('function redo(): void {')).toContain('flushChartPaneNow();');
    expect(first('function undo(): void {')).toContain('settlePendingEdits(');
    expect(first('function settlePendingEdits(').split('\n')[1].trim()).toBe('flushChartPaneNow();');
  });

  it('Copy with a whole column selected copies only the rows in use', async () => {
    const start = newChartBox('column');
    const p = page(start);
    openChartPane(p.b, () => {});
    run();
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    const grid = pane().querySelector<HTMLElement>('.sh-scroll')!;
    // Ctrl+Space selects the whole column (Excel's key), then Ctrl+C
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true }));
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
    expect(copied).toHaveLength(1);
    // (each row ends in a line break, as Excel's copy does)
    expect(copied[0].endsWith('\n')).toBe(true);
    const lines = copied[0].slice(0, -1).split('\n');
    expect(lines.length).toBeLessThan(1000);
    expect(lines).toEqual(start.cells.map((r) => r[0] ?? ''));
  });
});

// ---------------------------------------------------------------- Energy Diagram

const H2O: [number, number, number, number][] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]];
const geomBlock = [
  '                         Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  ...H2O.map(([z, x, y, zz], i) => `      ${i + 1}          ${z}           0        ${x.toFixed(6)}    ${y.toFixed(6)}    ${zz.toFixed(6)}`),
  ' ---------------------------------------------------------------------',
].join('\n');
/** A made-up Gaussian log: its electronic energy, and a free energy when it had a frequency job. */
const gLog = (scf: number, free?: number) => [
  ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------', free !== undefined ? ' #p opt freq b3lyp/6-31g(d)' : ' #p b3lyp/6-31g(d)',
  ' ----------------------------------------------------------------------',
  geomBlock, ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
  ...(free !== undefined ? [` Sum of electronic and thermal Free Energies=        ${free.toFixed(6)}`] : []),
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: () => Promise.resolve(text) }); return f; };

describe('the Energy Diagram window', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

  it('importing a second pathway without free energies puts every pathway in electronic energies', async () => {
    window.requestAnimationFrame = () => 0;
    // pathway 1 was read from files with frequency jobs: free energies on a ΔG axis
    const editing: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [
          { label: 'SM', g: 0, eh: -76.39, ehs: { G: -76.39, E: -76.40 } },
          { label: 'P', g: 9.41, eh: -76.375, ehs: { G: -76.375, E: -76.38 } },
        ] },
        { name: 'B', color: '#cc0000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    // the second pathway's name box was last typed in: the files go into that pathway
    d.querySelector<HTMLElement>('[data-l="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))] });
    fire(input, 'change');
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(d.querySelector<HTMLSelectElement>('select[name=quantity]')!.value).toBe('ΔE');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.quantity).toBe('ΔE');
    // pathway 1 now in electronic energies: (−76.38 − −76.40) hartree × 627.509474 = 12.55 kcal/mol
    // (its free energies would give 9.41)
    expect(out.paths[0].points[1].g).toBeCloseTo(12.55, 2);
    expect(out.paths[0].points[1].eh).toBe(-76.38);
    // pathway 2: 0.01 hartree = 6.28 kcal/mol
    expect(out.paths[1].points[1].g).toBeCloseTo(6.28, 2);
  });

  it('choosing ΔG on the axis when one pathway has no free energies changes no pathway, and the axis stays', async () => {
    window.requestAnimationFrame = () => 0;
    // both pathways in electronic energies; only pathway A's files had frequency jobs
    const editing: EnergyData = {
      quantity: 'ΔE', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [
          { label: 'SM', g: 0, eh: -76.40, ehs: { G: -76.39, E: -76.40 } },
          { label: 'P', g: 12.55, eh: -76.38, ehs: { G: -76.375, E: -76.38 } },
        ] },
        { name: 'B', color: '#cc0000', points: [
          { label: 'x', g: 0, eh: -76.50, ehs: { E: -76.50 } },
          { label: 'y', g: 6.28, eh: -76.49, ehs: { E: -76.49 } },
        ] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const sel = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    sel.value = 'ΔG';
    fire(sel, 'change');
    expect(sel.value).toBe('ΔE');
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('the axis stays ΔE');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.quantity).toBe('ΔE');
    // pathway A still in electronic energies: (−76.38 − −76.40) hartree × 627.509474 = 12.55 kcal/mol
    expect(out.paths[0].points[1].eh).toBe(-76.38);
    expect(out.paths[0].points[1].g).toBeCloseTo(12.55, 2);
  });
});

describe('Energy Diagram import: files left out and excited states', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

  it('a file not read leaves its row empty, so the next species stays on its own step', async () => {
    window.requestAnimationFrame = () => 0;
    const editing: EnergyData = {
      quantity: 'ΔE', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }] },
        { name: 'B', color: '#cc0000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }, { label: 'z', g: 2 }] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelector<HTMLElement>('[data-l="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file('1_sm.log', gLog(-76.50)), file('2_ts.log', 'not a log'), file('3_p.log', gLog(-76.49))] });
    fire(input, 'change');
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('Not read: 2_ts.log');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    // (pathway B: the product's file on the third step, as pathway A's P; 0.01 hartree = 6.28 kcal/mol)
    expect(out.paths[1].points.map((p) => p.eh)).toEqual([-76.50, undefined, -76.49]);
    expect(out.paths[1].points[2].g).toBeCloseTo(6.28, 2);
  });

  it('says an excited state lacks its own frequency job, not that the file has none', async () => {
    window.requestAnimationFrame = () => 0;
    const got = askEnergy(null, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    // a ground-state opt and freq job, then a TD job on it (Link1): the TD energy has no free energy of its own
    const td = [gLog(-76.50, -76.48), ' ----------------------------------------------------------------------',
      ' #p td=(nstates=3,root=1) b3lyp/6-31g(d) geom=check guess=read',
      ' ----------------------------------------------------------------------',
      ' SCF Done:  E(RB3LYP) =  -76.5000000     A.U. after    1 cycles',
      ' Excited State   1:      Singlet-B1     7.0000 eV  177.12 nm  f=0.0100  <S**2>=0.000',
      ' Total Energy, E(TD-HF/TD-DFT) =  -76.250000000',
      ' Normal termination of Gaussian 16 at Mon Nov  2 06:10:00 2026.'].join('\n');
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file('1_s0.log', gLog(-76.50, -76.48)), file('2_s1.log', td)] });
    fire(input, 'change');
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    const note = d.querySelector('.energy-import-note')!.textContent!;
    expect(note).toContain('electronic energies (no frequency job on the excited state in every file)');
    expect(note).toContain('are the ground state\'s, so they are not used');
    d.querySelector('form')!.dispatchEvent(new Event('cancel'));
    void got;
  });

  it('says the SCF energies stand in for a method it couldn\'t read, and a missing frequency job only when there is one (#960)', async () => {
    window.requestAnimationFrame = () => 0;
    // a CCSD frequency job whose CCSD energy line isn't in the log: its free energy is at the SCF
    // level, so it isn't used, and the diagram uses electronic energies
    const ccsd = gLog(-76.40, -76.38).replace(' #p opt freq b3lyp/6-31g(d)', ' #p ccsd/cc-pvdz freq');
    const read = async (files: File[]): Promise<string> => {
      const got = askEnergy(null, { w: 300, h: 180 });
      await new Promise((r) => setTimeout(r, 0));
      const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
      const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      fire(input, 'change');
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
      const note = d.querySelector('.energy-import-note')!.textContent!;
      d.querySelector('form')!.dispatchEvent(new Event('cancel'));
      void got;
      return note;
    };
    const one = await read([file('1_sm.log', gLog(-76.50, -76.48)), file('2_p.log', ccsd)]);
    expect(one).toContain('electronic energies, relative to');
    expect(one).toContain('Could not read CCSD energies for 2_p. The diagram uses the SCF energies for those files.');
    // and a third file with no frequency job at all: that is said too
    const two = await read([file('1_sm.log', gLog(-76.50, -76.48)), file('2_p.log', ccsd), file('3_q.log', gLog(-76.45))]);
    expect(two).toContain('electronic energies (no frequency job in every file)');
    expect(two).toContain('Could not read CCSD energies for 2_p.');
  });
});

// ---------------------------------------------------------------- Lab Calculator

describe('the Lab Calculator', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog, .calc-pane')) d.remove(); });

  it('typing the limiting reagent\'s amount a digit at a time leaves the amount typed for the reagent', () => {
    void showLabCalculator({ mw: 100 });
    const d = document.querySelector('.calc-pane')!;
    const input = (label: string) => [...d.querySelectorAll<HTMLElement>('label.calc-row')].find((r) => { const t = r.querySelector('span')!.textContent ?? ''; return t === label || t === `Known ${label.toLowerCase()}`; })!.querySelector('input')!;
    const amount = input('Amount');
    amount.value = '2';
    fire(amount);
    const lim = input('Limiting reagent');
    // "10" typed: first 1, then 10
    lim.value = '1';
    fire(lim);
    lim.value = '10';
    fire(lim);
    expect(input('Amount').value).toBe('2');
    // 2 mmol over 10 mmol is 0.2 equiv; 2 mmol of mol. wt. 100 is 200 mg
    expect(input('Equivalents').value).toBe('0.2');
    expect(input('Mass').value).toBe('200');
    // typed equivalents still set the amount from the limiting reagent's
    const eq = input('Equivalents');
    eq.focus();
    eq.value = '1.5';
    fire(eq);
    expect(input('Amount').value).toBe('15');
    lim.value = '4';
    fire(lim);
    expect(input('Amount').value).toBe('6');
  });
});

// ---------------------------------------------------------------- Gel

describe('the Gel window\'s marker lane', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });
  const q = <T extends Element>(s: string) => document.querySelector<T>(`dialog.plate-dialog ${s}`)!;
  const submit = () => q<HTMLFormElement>('form').dispatchEvent(new Event('submit', { cancelable: true }));
  const gel = (unit: PlateData['unit'], marks: string) => ({ kind: 'gel', lanes: [{ label: '1', marks }], look: 'etbr', w: 120, h: 100, rf: false, lines: false, labels: true, note: '', unit, sizes: true } as PlateData);
  const addLadder = (id: string) => { const s = q<HTMLSelectElement>('select[name=ladder]'); s.value = id; fire(s, 'change'); };

  it('keeps the bands\' unit: a 100 bp ladder on a gel in kb is given in kb (3 kb stays 3 kb)', async () => {
    const got = askPlate('gel', gel('kb', '3'), 14.4);
    addLadder('100bp');
    expect(q<HTMLSelectElement>('select[name=unit]').value).toBe('kb');
    submit();
    const out = (await got)!;
    expect(out.unit).toBe('kb');
    expect(out.lanes[1].marks).toBe('3');
    // 1500 bp = 1.5 kb ... 100 bp = 0.1 kb
    expect(out.lanes[0].marks).toBe('1.5, 1.2, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1');
  });

  it('a 1 kb ladder on a gel in bp is given in bp; a protein marker on a DNA gel is not added', async () => {
    const got = askPlate('gel', gel('bp', '3000'), 14.4);
    addLadder('1kb');
    addLadder('protein');
    expect(q('.plate-ladder-note').textContent).toMatch(/no marker lane was added/);
    submit();
    const out = (await got)!;
    expect(out.unit).toBe('bp');
    expect(out.lanes).toHaveLength(2);
    expect(out.lanes[0].marks).toBe('10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500');
    expect(out.lanes[1].marks).toBe('3000');
  });

  it('a gel with no bands yet takes the marker\'s unit', async () => {
    const got = askPlate('gel', gel('bp', ''), 14.4);
    addLadder('1kb');
    submit();
    const out = (await got)!;
    expect(out.unit).toBe('kb');
    expect(out.lanes[0].marks).toBe('10, 8, 6, 5, 4, 3, 2, 1.5, 1, 0.5');
  });
});

// ---------------------------------------------------------------- Format Painter

describe('Format Painter onto whole columns, rows or the sheet', () => {
  const book = () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r + 1)); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    return s;
  };

  it('a bold cell painted onto a whole column makes the column bold without a cell for each row', () => {
    const s = book();
    const block = s.copy({ r1: 0, c1: 0, r2: 0, c2: 0 });
    paintCells(s, block, { r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 });
    expect(s.cells.size).toBeLessThan(100);
    expect(s.styleAt(0, 2)?.bold).toBe(true);
    expect(s.styleAt(500_000, 2)?.bold).toBe(true);
    expect(s.styleAt(MAX_ROWS - 1, 2)?.bold).toBe(true);
    expect(s.styleAt(500_000, 3)?.bold).toBeFalsy();
  });

  it('onto whole rows and onto the whole sheet as well', () => {
    const s = book();
    const block = s.copy({ r1: 0, c1: 0, r2: 0, c2: 0 });
    paintCells(s, block, { r1: 5, c1: 0, r2: 5, c2: MAX_COLS - 1 });
    expect(s.styleAt(5, MAX_COLS - 1)?.bold).toBe(true);
    expect(s.styleAt(6, 3)?.bold).toBeFalsy();
    paintCells(s, block, { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
    expect(s.cells.size).toBeLessThan(100);
    expect(s.styleAt(MAX_ROWS - 1, MAX_COLS - 1)?.bold).toBe(true);
    expect(s.styleAt(1, 0)?.bold).toBe(true);
  });

  it('a block of two looks still goes onto the cells in use', () => {
    const s = book();
    // A1 bold, A2 plain: repeated down column C over the rows in use
    const block = s.copy({ r1: 0, c1: 0, r2: 1, c2: 0 });
    paintCells(s, block, { r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 });
    expect(s.cells.size).toBeLessThan(100);
    expect([0, 1, 2].map((r) => !!s.styleAt(r, 2)?.bold)).toEqual([true, false, true]);
  });

  it('a block of two looks dragged over a large range that does not run to the end of the sheet paints all of it', () => {
    const s = book();
    const block = s.copy({ r1: 0, c1: 0, r2: 1, c2: 0 });
    // C1:C100000 (100,000 cells, past the 50,000 painted one by one before, under the 2,000,000 cap)
    paintCells(s, block, { r1: 0, c1: 2, r2: 99_999, c2: 2 });
    expect([0, 1, 50_000, 50_001, 99_998, 99_999].map((r) => !!s.styleAt(r, 2)?.bold)).toEqual([true, false, true, false, true, false]);
  });

  it('a whole row painted onto a whole column (or the sheet) is not pasted once for each of a million rows', () => {
    const s = book();
    // row 6, italic (a row of one look)
    s.patchStyle({ r1: 5, c1: 0, r2: 5, c2: MAX_COLS - 1 }, { italic: true });
    const block = s.copy({ r1: 5, c1: 0, r2: 5, c2: MAX_COLS - 1 });
    const paste = s.paste.bind(s);
    let n = 0;
    vi.spyOn(s, 'paste').mockImplementation((...a: Parameters<typeof paste>) => { if (++n > 100) throw new Error('a paste for every row'); return paste(...a); });
    paintCells(s, block, { r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 });
    expect(n).toBeLessThan(100);
    expect(s.styleAt(1, 1)?.italic).toBe(true);
    expect(s.styleAt(500_000, 7)?.italic).toBe(true);
    expect(s.styleAt(MAX_ROWS - 1, MAX_COLS - 1)?.italic).toBe(true);
  });
});
