// @vitest-environment jsdom
//
// The full code sweep of the NMR panel, Check NMR Data and the Gel window (coordinators #2582).
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkData, parsePeakLists, type PredictedRow } from '../src/chem/nmr/check';
import { predictCouplings, protonGroups, type JGraph } from '../src/chem/nmr/coupling';
import { exchangeRange, ratioAsOrder } from '../src/chem/nmr/exchange';
import { envCodes } from '../src/chem/nmr/env';
import { peakCount } from '../src/chem/nmr/peak-details';
import { namerGraph, type NamerGraph } from '../src/chem/namer-graph';
import { couplings } from '../src/si/nmr';
import { scaleBandSizes, type PlateData } from '../src/design/plates';
import { checkKey, checkRows, nmrRows, NmrPanel } from '../src/ui/nmr-panel';
import { askPlate } from '../src/ui/plate-dialog';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
afterEach(() => document.body.replaceChildren());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const graphOf = (smiles: string): NamerGraph => { const m = RDKit.get_mol(smiles); try { return namerGraph(m); } finally { m.delete(); } };
const jOf = (smiles: string) => { const g = graphOf(smiles) as unknown as JGraph; return predictCouplings(g).filter((c) => c.kind === 'cis' || c.kind === 'trans'); };

describe('the two halves of a diene, one E and one Z', () => {
  const rowsOf = (smiles: string) => { const g = graphOf(smiles); return nmrRows(g, g.atoms.map(() => ({ c13: null, h1: { value: 5.5, spread: 0.2, n: 1 } })) as never); };
  // (2,4-hexadienes: (2E,4E) has the two halves alike, (2E,4Z) has none)
  const EE = 'C/C=C/C=C/C', EZ = 'C/C=C/C=C\\C';
  it('are signals of their own, each with its J', () => {
    expect(rowsOf(EE).map((r) => r.atoms.length)).toEqual([2, 2, 2]);
    expect(rowsOf(EZ).map((r) => r.atoms.length)).toEqual([1, 1, 1, 1, 1, 1]);
    // (each group of protons has its own row, so none is written over)
    const g = graphOf(EZ) as unknown as JGraph, groups = protonGroups(g, g.atoms.map(() => 5.5), envCodes(g).map((c) => c[c.length - 1]));
    expect(groups.map((x) => x.atoms.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('a double bond in a ring of eight', () => {
  it('has the coupling it is drawn with: trans-cyclooctene’s is no cis one', () => {
    const [trans] = jOf('C1CCC/C=C/CC1'), [cis] = jOf('C1CCC/C=C\\CC1');
    expect([trans.kind, cis.kind]).toEqual(['trans', 'cis']);
    // (vicinal trans protons couple by 12 to 18 Hz, cis ones by 6 to 12: Silverstein, Spectrometric Identification of Organic Compounds, 7th ed., ch. 3)
    expect(trans.j).toBeGreaterThan(14);
    expect(cis.j).toBeLessThan(12);
    // (a ring of six has only the cis one)
    expect(jOf('C1CC/C=C\\C1').every((c) => c.kind === 'cis')).toBe(true);
  });
});

describe('Check Data', () => {
  const read = (text: string) => parsePeakLists(text)[0];
  it('gives no peak to a hydrogen that exchanged with the solvent’s deuterium', () => {
    // (ethanol)
    const g = graphOf('CCO') as unknown as JGraph;
    const rows = [[0, 1.2, 3], [1, 3.6, 2], [2, 2, 1]].map(([a, value, n]) => ({ atoms: [a], numbers: [a < 2 ? a + 1 : null], label: a < 2 ? String(a + 1) : 'OH', hCount: n, h1: { value, spread: 0.2 }, mult: 's', j: [], c13: null, ...(a === 2 ? { exch: { kind: 'alcohol', name: 'alcohol OH', lo: 1, hi: 4, gone: false } } : {}) }));
    const extra = (solvent: string) => { const list = read(`1H NMR (400 MHz, ${solvent}) δ 3.60 (s, 2H), 2.50 (s, 1H), 1.20 (s, 3H).`); return checkData(list, checkRows({ rows: rows as never, graph: g }, '1H', solvent).rows); };
    expect(extra('CDCl3').extras).toEqual([]);
    for (const solvent of ['CD3OD', 'D2O']) {
      const r = extra(solvent);
      expect(r.extras.map((e) => e.peak)).toEqual([1]);
      expect(r.findings.map((f) => f.text)).toContain('OH not listed: it exchanges with the solvent’s deuterium, so it is not seen.');
    }
  });
  const row = (shift: number, n: number, spread = 0.4): PredictedRow => ({ shift, spread, n, label: 'C1' });
  it('says a peak that took a part of a signal’s hydrogens and is too far away', () => {
    const r = checkData(read('1H NMR (400 MHz, CDCl3) δ 3.00 (s, 1H), 2.10 (s, 2H).'), [row(2.1, 3)]);
    expect([r.rows[0].peak, r.extras.map((e) => e.peak)]).toEqual([1, [0]]);
    // (the two protons of a CH2 may be that far apart)
    expect(checkData(read('1H NMR (400 MHz, CDCl3) δ 3.00 (d, 1H), 2.10 (d, 1H).'), [{ ...row(2.1, 2), pairs: true }]).extras).toEqual([]);
    // (but not the two hydrogens of two CH groups)
    expect(checkData(read('1H NMR (400 MHz, CDCl3) δ 3.00 (d, 1H), 2.10 (d, 1H).'), [row(2.1, 2)]).extras.map((e) => e.peak)).toEqual([0]);
  });
  it('gives the hydrogens taken from a far peak to the one beside them', () => {
    // (the far peak then goes to the signal that is there)
    const r = checkData(read('1H NMR (400 MHz, CDCl3) δ 4.10 (s, 1H), 2.10 (s, 2H).'), [row(2.1, 3), row(4.6, 1)]);
    expect([r.rows.map((x) => x.peak), r.extras]).toEqual([[1, 0], []]);
    // (of two peaks alike, the nearest is the signal's)
    expect(checkData(read('1H NMR (400 MHz, CDCl3) δ 2.60 (d, 1H), 2.15 (d, 1H).'), [{ ...row(2.1, 2), pairs: true }]).rows[0].peak).toBe(1);
  });
  it('matches a very long list of far peaks in a moment', () => {
    // (25 KB of peaks of 1 H each, all far from the signals: made up)
    const list = read(`1H NMR (400 MHz, CDCl3) δ ${Array.from({ length: 1700 }, (_, i) => `${(3.8 + i * 0.0004).toFixed(4)} (s, 1H)`).join(', ')}.`);
    const rows: PredictedRow[] = Array.from({ length: 12 }, (_, k) => ({ shift: 2.5 + k * 0.01, spread: 0.5, n: 3, label: `H${k}`, exchangeable: false }));
    const at = performance.now(), got = checkData(list, rows);
    expect(list.peaks.length).toBe(1700);
    // (and peaks near enough to be one half of a CH2)
    const near = performance.now(), ch2 = rows.map((r) => ({ ...r, n: 2, pairs: true, shift: 3.4 + r.shift / 10 }));
    expect(checkData(list, ch2).rows.length).toBe(12);
    expect(performance.now() - near).toBeLessThan(8000); // budget: about a second alone; one peak a round took far longer
    expect(got.extras.length).toBeGreaterThan(1600);
    expect(performance.now() - at).toBeLessThan(4000);
  });
  it('knows water with a little D2O from D2O with a little water', () => {
    const water = (solvent: string) => { const l = read(`1H NMR (400 MHz, ${solvent}) δ 3.60 (s, 2H), 1.20 (s, 3H).`); return [l.solvent, !!l.water]; };
    for (const s of ['H2O/D2O 9:1', '9:1 H2O/D2O', 'D2O/H2O 1:9', '10% D2O in H2O', '90% H2O/10% D2O', 'H2O/D2O', 'H₂O–D₂O (9:1)', 'H2O (10% D2O)', 'H2O (90%)/D2O (10%)', 'H2O/D2O 90%/10%', 'H2O with 10% deuterated water', '1:9 D2O/H2O', '0.5:9.5 D2O/H2O', 'H2O/D2O 9.5:0.5', '1:9 (v/v) D2O/H2O']) expect([s, ...water(s)]).toEqual([s, 'D2O', true]);
    for (const s of ['D2O', 'D2O/H2O 9:1', 'H2O/D2O 1:9', '5% H2O in D2O', 'D2O, water suppression', 'D2O/H2O', 'D2O (10% H2O)', 'deuterated water', '1:9 H2O/D2O', 'H2O/D2O 0.5:9.5', '9:1 (v/v) D2O/H2O']) expect([s, ...water(s)]).toEqual([s, 'D2O', false]);
  });
  it('reads a ratio in brackets of its own wherever the solvent is in the heading', () => {
    const got = (heading: string) => { const l = read(`1H NMR ${heading} δ 3.60 (s, 2H), 1.20 (s, 3H).`); return [heading, l.solvent, !!l.water, l.peaks.length]; };
    for (const h of ['(H2O/D2O (9:1), 400 MHz)', '(400 MHz, H2O/D2O (9:1))', '(H2O/D2O (9:1 v/v), 400 MHz)', '(H2O/D2O (9:1, v/v), 400 MHz)', '((1:9) D2O/H2O, 400 MHz)', '(1:9 v/v D2O/H2O, 400 MHz)', '(400 MHz, H2O:D2O = 9:1)', '(400 MHz, 9:1 mixture of H2O and D2O)', '(400 MHz, H2O and D2O (9:1))']) expect(got(h)).toEqual([h, 'D2O', true, 2]);
    for (const h of ['(D2O/H2O (9:1), 400 MHz)', '(400 MHz, D2O/H2O (9:1))', '(D2O/H2O (9:1, v/v), 400 MHz)', '(D2O/H2O 9:1, 400 MHz)', '(400 MHz, H2O and D2O 1:9)', '(400 MHz, H2O + D2O, 1:9)', '(400 MHz, 1:9 mixture of H2O and D2O)', '(400 MHz, H2O/D2O 10/90 v/v)', '(400 MHz, H2O−D2O 1:9)', '(400 MHz, H2O/D2O 1 : 9)']) expect(got(h)).toEqual([h, 'D2O', false, 2]);
  });
  it('takes no pair of shifts after D2O and water for a ratio', () => {
    expect(['δ 4.79/3.61 (D2O/H2O 9:1)', 'D2O/H2O 4.79/3.61', 'D2O/H2O 80/40'].map(ratioAsOrder)).toEqual(['δ 4.79/3.61 (D2O/H2O)', 'D2O/H2O 4.79/3.61', 'D2O/H2O 80/40']);
  });
  it('reads an integration with a decimal comma whole', () => {
    expect(['s, 0,5H', 's,2,97 H', '1,02H, d, J = 8,0 Hz', 'd, J = 8,0 Hz, 2,0H'].map((t) => peakCount(t, 'H'))).toEqual([0.5, 2.97, 1.02, 2]);
    expect(peakCount('d,2H, 3,5H', 'H')).toBe(2);
    // (no decimal: a coupling before a count, positions beside a count, a list with points)
    expect(['d, J = 7.5,2H', 'd, J 7, 2H', 'd, 2H, 3,5H', 'm,2H', 'dd, J = 8, 2,2H'].map((t) => peakCount(t, 'H'))).toEqual([2, 2, 2, 2, 2]);
  });
  it('reads a coupling written with a minus sign', () => {
    const js = (t: string) => read(`1H NMR (400 MHz, CDCl3) δ 2.70 (${t}, 1H).`).peaks[0].j;
    expect(['dd, J = -12.5, 7.0 Hz', 'dd, J = −12.5 Hz, 7.0 Hz', 'dd, J = 7.0, –12.5 Hz', 'dd, J −12.5, −7.0 Hz'].map(js)).toEqual([[12.5, 7], [12.5, 7], [12.5, 7], [12.5, 7]]);
    expect(js('d, J(H,F) = −47.5 Hz')).toEqual([47.5]);
    expect(['dd, J = 7.0; −12.5 Hz', 'dd, J = 7.0(2), −12.5(3) Hz', 'dd, J = \u2009‒12.5, 7.0 Hz'].map(js)).toEqual([[12.5, 7], [12.5, 7], [12.5, 7]]);
    expect(js('d, J(H,F) −47.5 Hz')).toEqual([47.5]);
    expect(couplings('δ 2.70 (dd, J = −12.5, 7.0 Hz, 1H)').map((c) => c.value)).toEqual([12.5, 7]);
  });
});

describe('a pasted peak report', () => {
  const mol = (y: number) => ['', '', '', '  4  3  0  0  0  0  0  0  0  0999 V2000', ...[[0, 1], [1, 0], [2, 0], [3, y]].map(([x, h]) => `${x.toFixed(4).padStart(10)}${h.toFixed(4).padStart(10)}    0.0000 C   0  0`), '  1  2  1  0', '  2  3  2  0', '  3  4  1  0', 'M  END'].join('\n');
  // (2-butene: both methyls on one side, or on opposite ones)
  const Z = mol(1), E = mol(-1);
  it('is of one isomer as drawn, and of one drawing', () => {
    expect(checkKey(Z)).not.toBe(checkKey(E));
    expect(checkKey(mol(1.4))).toBe(checkKey(Z));
    // (an end with two groups that differ only by a double bond, a charge or an isotope has two sides, as in 3-methyl-1,3-pentadiene)
    const ends = (y: number, extra: string[] = [], order = 1, stereo = 0) => ['', '', '', '  7  6  0  0  0  0  0  0  0  0999 V2000', ...[[0, 1], [1, 0], [2, 0], [3, y], [3, -y], [4, y], [4, -y]].map(([x, h]) => `${x.toFixed(4).padStart(10)}${h.toFixed(4).padStart(10)}    0.0000 C   0  0`), '  1  2  1  0', `  2  3  2  ${stereo}`, '  3  4  1  0', '  3  5  1  0', `  4  6  ${order}  0`, '  5  7  1  0', ...extra, 'M  END'].join('\n');
    expect(checkKey(ends(1))).toBe(checkKey(ends(-1)));
    expect(checkKey(ends(1, [], 2))).not.toBe(checkKey(ends(-1, [], 2)));
    for (const line of ['M  CHG  1   6  -1', 'M  ISO  1   6  13']) expect(checkKey(ends(1, [line]))).not.toBe(checkKey(ends(-1, [line])));
    // (a double bond drawn crossed has none)
    expect(checkKey(ends(1, [], 2, 3))).toBe(checkKey(ends(-1, [], 2, 3)));
    // (2-methyl-2-butene has no E or Z: its two methyls at one end may change places)
    const swap = (y: number) => ['', '', '', '  5  4  0  0  0  0  0  0  0  0999 V2000', ...[[0, 1], [1, 0], [2, 0], [3, y], [3, -y]].map(([x, h]) => `${x.toFixed(4).padStart(10)}${h.toFixed(4).padStart(10)}    0.0000 C   0  0`), '  1  2  1  0', '  2  3  2  0', '  3  4  1  0', '  3  5  1  0', 'M  END'].join('\n');
    expect(checkKey(swap(1))).toBe(checkKey(swap(-1)));
    const panel = Object.create(NmrPanel.prototype) as { items: object[]; checks: Map<string, unknown>; checkState(i: number, make: boolean): { text: string } | null };
    const one = {}, two = {};
    panel.checks = new Map();
    panel.items = [{ molblock: Z, map: [1, 2, 3, 4], drawing: one }, { molblock: Z, map: [1, 2, 3, 4], drawing: two }, { molblock: E, map: [1, 2, 3, 4], drawing: one }];
    panel.checkState(0, true)!.text = 'of the first';
    expect([1, 2].map((i) => panel.checkState(i, false))).toEqual([null, null]);
    // (drawn in a box over a document: each time it is opened its drawing is a new one)
    const box = { molblock: Z, map: [1, 2, 3, 4], owner: {} };
    panel.items = [{ ...box, drawing: {} }];
    panel.checkState(0, true)!.text = 'in a box';
    panel.items = [{ ...box, drawing: {} }];
    expect(panel.checkState(0, false)!.text).toBe('in a box');
    panel.items = [{ molblock: Z, map: [1, 2, 3, 4], drawing: one }];
    panel.items = [panel.items[0]];
    expect(panel.checkState(0, false)!.text).toBe('of the first');
  });
  it('that comes from the library after another structure was picked goes to the one it was asked for', async () => {
    const panel = Object.create(NmrPanel.prototype) as { items: object[]; checks: Map<string, unknown>; host: object; checkState(i: number, make: boolean): { text: string; editing: boolean } | null; fromLibrary(i: number, d: HTMLElement): Promise<void> };
    let give: (v: string[]) => void = () => {};
    const flash = vi.fn();
    const first = { molblock: Z, map: [1, 2, 3, 4] }, second = { molblock: E, map: [5, 6, 7, 8] };
    Object.assign(panel, { checks: new Map(), items: [first], host: { flash, savedReports: () => new Promise<string[]>((r) => { give = r; }) } });
    panel.checkState(0, true)!.editing = true;
    const asked = panel.fromLibrary(0, document.createElement('div'));
    panel.items = [second];
    give(['1H NMR δ 1.60 (d, 6H)']);
    await asked;
    expect(panel.checkState(0, false)).toBeNull();
    panel.items = [first];
    expect(panel.checkState(0, false)!.text).toBe('1H NMR δ 1.60 (d, 6H)');
    // (its paste box was closed before the report came)
    const closed = panel.fromLibrary(0, document.createElement('div'));
    panel.checkState(0, false)!.editing = false;
    give(['1H NMR δ 1.62 (d, 6H)']);
    await closed;
    expect(panel.checkState(0, false)!.text).toBe('1H NMR δ 1.60 (d, 6H)');
    // (nothing is picked any more)
    const again = panel.fromLibrary(0, document.createElement('div'));
    panel.items = [];
    give(['1H NMR δ 1.61 (d, 6H)']);
    await expect(again).resolves.toBeUndefined();
  });
});

describe('exchange with the solvent', () => {
  // (N-methylacetamide and ethanol)
  const rows = (smiles: string, el: string, solvent: string) => { const g = graphOf(smiles) as unknown as JGraph, i = g.atoms.findIndex((a) => a.el === el); return { g, r: exchangeRange(g, i, solvent)! }; };
  it('leaves an N-H seen in water with a little D2O, and an amide’s in CD3OD where it usually is', () => {
    expect(['H2O/D2O 9:1', 'D2O', 'CD3OD', '10% D2O in H2O', 'CDCl3', 'H2O/D2O 1:9', 'H2O in D2O'].map((s) => rows('CC(=O)NC', 'N', s).r.gone)).toEqual([false, true, true, false, false, true, true]);
    const g = rows('CC(=O)NC', 'N', 'CD3OD').g, i = g.atoms.findIndex((a) => a.el === 'N');
    const row = { atoms: [i], numbers: [null], label: 'NH', hCount: 1, h1: { value: 6, spread: 0.3 }, mult: 's', j: [], c13: null, exch: {} };
    const at = (ppm: string) => checkData(parsePeakLists(`1H NMR (400 MHz, CD3OD) δ ${ppm} (br s, 1H).`)[0], checkRows({ rows: [row] as never, graph: g }, '1H', 'CD3OD').rows).extras.length;
    expect([at('7.90'), at('2.50')]).toEqual([0, 1]);
  });
});

describe('the Gel window', () => {
  it('converts a size with its unit, and a range', () => {
    const to = (rf: string, from: 'bp' | 'kb', unit: 'bp' | 'kb') => scaleBandSizes([{ rf, strength: '', size: '', streak: false, color: '' }], from, unit)[0].rf;
    expect([to('1500bp', 'bp', 'kb'), to('100-500', 'bp', 'kb'), to('2kb', 'kb', 'bp'), to('2kb', 'bp', 'bp'), to('about', 'bp', 'kb')]).toEqual(['1.5', '0.1-0.5', '2000', '2000', 'about']);
  });
  const q = <T extends Element>(s: string) => document.querySelector<T>(`dialog.plate-dialog ${s}`)!;
  const sizes = () => [...document.querySelectorAll<HTMLInputElement>('dialog.plate-dialog input[data-k=rf]')].map((i) => i.value);
  const choose = (unit: string) => { const s = q<HTMLSelectElement>('select[name=unit]'); s.value = unit; s.dispatchEvent(new Event('change', { bubbles: true })); };
  const second = (): HTMLInputElement => document.querySelectorAll<HTMLInputElement>('dialog.plate-dialog input[data-k=rf]')[1];
  const gel = { kind: 'gel', lanes: [{ label: 'M', marks: '1500, 500 faint', ladder: true }], look: 'etbr', w: 120, h: 100, rf: false, lines: false, labels: true, note: '', unit: 'bp', sizes: true } as PlateData;
  it('converts the band sizes to the unit chosen, or keeps the numbers', async () => {
    const got = askPlate('gel', gel, 14.4);
    choose('kb');
    expect(sizes()).toEqual(['1.5', '0.5']);
    expect(q('.plate-unit-note').textContent).toBe('The band sizes were converted from bp to kb. Keep the Numbers');
    q<HTMLButtonElement>('.plate-unit-note button').click();
    expect(sizes()).toEqual(['1500', '500']);
    // (a size typed after the change goes with the new unit: the note and its button are over)
    choose('bp');
    const first = q<HTMLInputElement>('input[data-k=rf]');
    first.value = '3';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(q<HTMLElement>('.plate-unit-note').hidden).toBe(true);
    first.value = '1500';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    second().value = '500';
    second().dispatchEvent(new Event('input', { bubbles: true }));
    choose('kb');
    q<HTMLButtonElement>('.plate-unit-note button').click();
    // (kDa and base pairs: no factor)
    choose('kDa');
    expect([sizes(), q('.plate-unit-note').textContent]).toEqual([['1500', '500'], 'Sizes in kb can’t be converted to kDa: the numbers are unchanged.']);
    // (and back to a unit there is a factor for: from the numbers before)
    choose('kb');
    expect(sizes()).toEqual(['1500', '500']);
    // ("1,500" is one size, 1500)
    second().value = '1,500';
    second().dispatchEvent(new Event('input', { bubbles: true }));
    choose('bp');
    expect(sizes()).toEqual(['1500000', '1500000']);
    choose('kDa');
    expect(sizes()).toEqual(['1500', '1500']);
    choose('kb');
    q<HTMLFormElement>('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).toMatchObject({ unit: 'kb', lanes: [{ label: 'M', marks: '1500, 1500 faint', ladder: true }] });
  });
});
