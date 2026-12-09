// @vitest-environment jsdom
//
// Batch 831: NMR, properties and analysis low-severity fixes. Each test fails on the code before
// the fix. Where a value is chemistry its source is named beside it; the rest (counts, ids,
// settings, orders, labels) is plumbing worked out by hand.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { benchValues, withRepeats } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import type { PanelProps } from '../src/chem/props';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import type { KbTable, RowMatch } from '../src/kb/tables';
import { PKA_VALUES_TABLE } from '../src/kb/pka';
import { pictureDpi } from '../src/preflight';
import type { Item } from '../src/render/vector';
import { hammettSites } from '../src/chem/hammett-match';
import { HAMMETT } from '../src/kb/hammett';
import { joback } from '../src/chem/analysis';
import { checkData, measuredLines, parsePeakLists, type MeasuredList } from '../src/chem/nmr/check';
import { knownPeaks } from '../src/chem/nmr/known-peaks';
import { predictCouplings, type JGraph } from '../src/chem/nmr/coupling';
import { estimatePka } from '../src/chem/pka';
import { hasStereoisomers } from '../src/chem/nmr/measured';
import { namerGraph } from '../src/chem/namer-graph';
import { methodFor, QM_METHODS } from '../src/chem/qm-input';
import { gaussianTheory, orcaTheory } from '../src/chem/qm-output';
import { refineWithXtb, type XtbOptions, type XtbRunner } from '../src/chem/xtb';
import type { Model3d } from '../src/chem/model3d-build';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Analysis panel

describe('Analysis panel', () => {
  // a made-up structure's numbers: what is checked is which of them are kept
  const props = (): PanelProps => ({
    counts: { C: 4, H: 10 }, weights: { C: 12.011, H: 1.008 }, clogp: 1.8, mr: 20, tpsa: 0, hbd: 0, hba: 0, rotb: 1, heavy: 4, fsp3: 1,
    joback: { tb: 272, tm: 135, groups: { '-CH3': 2, '-CH2-': 2 } }, logS: -2, vp: 200000, henry: null, pka: [], density: 0.6,
  });
  const r0 = (): FragmentResult => ({ formula: 'C4H10', exact: 58.078, mw: 58.12, charge: 0, smiles: 'CCCC', props: props() });
  const unit = (count: number) => ({ text: String(count), count, counts: { C: 2, H: 4 }, exact: 28.031, mw: 28.05 });

  it('a numbered repeat group counted unit by unit shows no estimates worked out from one unit', () => {
    const w = withRepeats(r0(), [unit(3)]).r;
    // the counts are the whole structure's (C4H10 with two more C2H4 units: C8H18)
    expect(w.props!.counts).toEqual({ C: 8, H: 18 });
    // but the boiling point, density and vapor pressure from the drawn graph are one unit's: none shown
    expect(benchValues(w)).toEqual({});
  });
  it('a group of one unit keeps the estimates', () => {
    const w = withRepeats(r0(), [unit(1)]).r;
    expect(Object.keys(benchValues(w)).sort()).toEqual(['bp', 'density', 'mp', 'vp']);
  });
});

// ---------------------------------------------------------------- Knowledge Base

describe('Knowledge Base', { timeout: 30000 }, () => {
  afterEach(() => { document.body.replaceChildren(); });
  const mine: KbTable = {
    id: 'user-test', title: 'My table', about: 'A made-up table', personal: true,
    columns: [{ key: 'name', label: 'Name' }, { key: 'bp', label: 'bp', numeric: true }, { key: 'note', label: 'Note' }],
    rows: [{ name: 'Beta', bp: '80', note: 'two' }, { name: 'Alpha', bp: '120', note: 'one' }, { name: 'Gamma', bp: '40', note: 'three' }],
  };
  const hostWith = (readImported: () => Promise<string | null>, copied: string[] = [], saved: Record<string, { order?: string[] }> = {}): KnowledgeBaseHost => ({
    flash: () => {}, readImported, writeImported: async () => {}, pickTable: async () => null, copyText: async (t) => { copied.push(t); }, openUrl: () => {},
    canonical: async () => null, layout: { get: (id) => saved[id], set: () => {} },
  });

  it('a second Open while the tables load waits for all of them, imported ones too', async () => {
    let release!: (v: string) => void;
    const imported = new Promise<string>((r) => { release = r; });
    const w = new KnowledgeBaseWindow(hostWith(() => imported));
    const first = w.open();
    const sizes: boolean[] = [];
    const second = w.open().then(() => { sizes.push(w.allTables.some((t) => t.id === 'user-test')); });
    await tick(20);
    release(JSON.stringify([mine]));
    await Promise.all([first, second]);
    // (when the second Open was done, the imported table was there)
    expect(sizes).toEqual([true]);
    expect(document.querySelectorAll('.kb-window')).toHaveLength(1);
  });

  it('Copy Table copies the rows in the order sorted and the columns in the order moved', async () => {
    const copied: string[] = [];
    const w = new KnowledgeBaseWindow(hostWith(async () => JSON.stringify([mine]), copied, { 'user-test': { order: ['bp', 'name', 'note'] } }));
    await w.open();
    // (the window's own state, as clicking the table in the list and the bp heading sets it)
    const win = w as unknown as { current: KbTable; sort: { key: string; down: boolean } | null; copy(): Promise<void> };
    win.current = w.allTables.find((t) => t.id === 'user-test')!;
    win.sort = { key: 'bp', down: false };
    await win.copy();
    expect(copied[0]).toBe('bp\tName\tNote\n40\tGamma\tthree\n80\tBeta\ttwo\n120\tAlpha\tone');
    // unsorted, with no order saved: as the table has them
    const plain: string[] = [];
    const w2 = new KnowledgeBaseWindow(hostWith(async () => JSON.stringify([mine]), plain));
    await w2.open();
    const win2 = w2 as unknown as typeof win;
    win2.current = w2.allTables.find((t) => t.id === 'user-test')!;
    await win2.copy();
    expect(plain[0]).toBe('Name\tbp\tNote\nBeta\t80\ttwo\nAlpha\t120\tone\nGamma\t40\tthree');
  });

  it('a pKa series heading spans every value in its rows, a polyprotic acid\'s later ones too', () => {
    // phosphoric acid: pKa 2.16, 7.21, 12.32 (CRC Handbook of Chemistry and Physics, Dissociation
    // Constants of Inorganic Acids and Bases); a second made-up row with one value inside that range
    const rows = [{ row: { pka: '2.16, 7.21, 12.32' } }, { row: { pka: '6.5' } }] as unknown as RowMatch[];
    expect(PKA_VALUES_TABLE.groupHeading!('Phosphates in water', rows).note).toBe('pKa 2.16 to 12.32');
    // one row of one value: that value alone
    expect(PKA_VALUES_TABLE.groupHeading!('Phosphates in water', [{ row: { pka: '4.2' } }] as unknown as RowMatch[]).note).toBe('pKa 4.2');
  });
});

// ---------------------------------------------------------------- Lab Calculator

describe('Lab Calculator', () => {
  it('clearing the limiting reagent clears the equivalents worked out from it, not ones typed', async () => {
    const { LabCalculatorPane } = await later('ui/lab-calc-dialog');
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root: HTMLElement = pane.box.el;
    const rows = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .filter((r) => r.querySelector('span')!.firstChild?.textContent === label).map((r) => r.querySelector('input')!);
    const type = (input: HTMLInputElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    try {
      const [lim] = rows('Limiting reagent'), [eq] = rows('Equivalents'), [amount] = rows('Known amount');
      // 2 mmol over a 1 mmol limiting reagent is 2 equiv (both boxes in mmol)
      type(lim, '1'); type(amount, '2');
      expect(eq.value).toBe('2');
      type(lim, '');
      expect(eq.value).toBe('');
      // equivalents typed stay when the limiting reagent is cleared
      type(eq, '1.5');
      type(lim, '');
      expect(eq.value).toBe('1.5');
    } finally {
      pane.box.el.remove();
    }
  });
});

// ---------------------------------------------------------------- Preflight

describe('Preflight', () => {
  it('a picture stretched one way only is judged by its lower resolution', () => {
    // 600 × 300 px shown 2 in × 2 in (144 pt square): 300 dpi across, 150 dpi down
    const im = { kind: 'image', src: '', x: 0, y: 0, w: 144, h: 144, px: { w: 600, h: 300 } } as Extract<Item, { kind: 'image' }>;
    expect(pictureDpi(im, 1)).toBeCloseTo(150, 5);
    // cropped by half top and bottom: 150 px over 2 in, 75 dpi
    expect(pictureDpi({ ...im, crop: { l: 0, t: 0.25, r: 0, b: 0.25 } }, 1)).toBeCloseTo(75, 5);
    // stretched evenly: the same either way
    expect(pictureDpi({ ...im, px: { w: 600, h: 600 } }, 1)).toBeCloseTo(300, 5);
  });
});

// ---------------------------------------------------------------- Hammett and Joback

describe('Hammett constants and Joback groups', () => {
  it('a substituent drawn with a stereocenter is matched to the achiral Hammett row', () => {
    // CH(OH)Me is in Table I of "A survey of Hammett substituent constants and resonance and field
    // parameters", Chem. Rev. 1991, 91, 165, doi:10.1021/cr00002a004
    const row = HAMMETT.findIndex((h) => h.group === 'CH(OH)Me');
    expect(row).toBeGreaterThanOrEqual(0);
    const at = (smiles: string) => {
      const r = hammettSites(RDKit, smiles, '[NH2:1]c1ccc(*)cc1');
      return 'sites' in r ? r.sites.map((s) => s.row) : r.error;
    };
    expect(at('C[C@H](O)c1ccc(N)cc1')).toEqual([row]);
    expect(at('C[C@@H](O)c1ccc(N)cc1')).toEqual([row]);
    // drawn without a stereocenter: the same row, as before
    expect(at('CC(O)c1ccc(N)cc1')).toEqual([row]);
  });

  // Joback's groups: "Estimation of pure-component properties from group-contributions", Chem. Eng.
  // Commun. 1987, 57, 233, doi:10.1080/00986448708960487 (=C= and =O (other) for cumulated double bonds)
  it('a cumulated =C=O carbon (isocyanate, ketene, CO2) is =C= with =O, not a ketone', () => {
    expect(joback(jsonOf('CN=C=O')).groups).toEqual({ '-CH3': 1, '-N=': 1, '=C=': 1, '=O (other)': 1 });
    expect(joback(jsonOf('C=C=O')).groups).toEqual({ '=CH2': 1, '=C=': 1, '=O (other)': 1 });
    expect(joback(jsonOf('O=C=O')).groups).toEqual({ '=C=': 1, '=O (other)': 2 });
    // an ordinary ketone is still >C=O
    expect(joback(jsonOf('CC(C)=O')).groups).toEqual({ '-CH3': 2, '>C=O': 1 });
  });
  it('Joback says why it has no estimate for hydrogen sulfide and a C=S sulfur, and gives a sentence for no groups', () => {
    expect(joback(jsonOf('S')).missing).toMatch(/hydrogen sulfide/);
    expect(joback(jsonOf('CC(C)=S')).missing).toMatch(/C=S/);
    expect(joback(jsonOf('S')).missing).not.toMatch(/sulfoxide/);
    // a sulfoxide keeps its own message
    expect(joback(jsonOf('CS(C)=O')).missing).toMatch(/sulfoxides, sulfones/);
    expect(joback(jsonOf('[H][H]')).missing).toMatch(/^Joback's method has no groups/);
  });

  it('a pyridone ring NH is no pyridine-type N and its C=O no ether O', () => {
    const acid = (smiles: string) => estimatePka(jsonOf(smiles)).find((s) => s.group === 'carboxylic acid')!.pka;
    // (plumbing: 6-oxo-1,6-dihydropyridine-3-carboxylic acid has, beside its acid, a C=O para to it
    // and an NH, which adds nothing: the same sum as 4-acetylbenzoic acid's para acyl group)
    expect(acid('OC(=O)c1ccc(=O)[nH]c1')).toBe(acid('OC(=O)c1ccc(C(C)=O)cc1'));
    // pyridine's ring N still counts: isonicotinic acid is no benzoic acid
    expect(acid('OC(=O)c1ccncc1')).not.toBe(acid('OC(=O)c1ccccc1'));
    expect(estimatePka(jsonOf('c1ccncc1')).find((s) => s.kind === 'base')?.group).toBe('pyridine N');
  });
});

// ---------------------------------------------------------------- Check NMR Data

describe('Check NMR Data', () => {
  it('reads (CD₃)₂SO and (CD₃)₂CO written with subscripts after the bracket', () => {
    expect(parsePeakLists('¹H NMR (400 MHz, (CD₃)₂SO) δ 7.26 (s, 1H).')[0].solvent).toBe('DMSO-d6');
    expect(parsePeakLists('¹H NMR (400 MHz, (CD₃)₂CO) δ 7.26 (s, 1H).')[0].solvent).toBe('acetone-d6');
    // as before: CDCl₃
    expect(parsePeakLists('¹H NMR (400 MHz, CDCl₃) δ 7.26 (s, 1H).')[0].solvent).toBe('CDCl3');
  });

  it('reads back the multiplicities the predicted table writes (dsept, dp, oct, non) and draws them', () => {
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 2.10 (dsept, J = 7.0, 2.0 Hz, 1H), 1.90 (dp, J = 7.0, 6.0 Hz, 1H), 1.50 (oct, J = 7.0 Hz, 1H), 1.20 (non, J = 7.0 Hz, 1H), 7.26 (s, 1H), 3.00 (dd, J = 8.0, 4.0 Hz, 1H).');
    expect(list.peaks.map((p) => p.mult)).toEqual(['dsept', 'dp', 'oct', 'non', 's', 'dd']);
    // lines drawn: a doublet of septets 2 × 7, a doublet of pentets 2 × 5, an octet 8, a nonet 9, 1, 4
    const lines = (k: number) => measuredLines({ ...list, peaks: [list.peaks[k]] }, 400).hz.length;
    expect([0, 1, 2, 3, 4, 5].map(lines)).toEqual([14, 10, 8, 9, 1, 4]);
  });

  it('names a residual solvent peak with subscripts and writes a negative shift with a minus sign', async () => {
    const known = await knownPeaks('CDCl3', '1H');
    expect(known.map((k) => k.name)).toContain('Residual CDCl₃');
    expect((await knownPeaks('DMSO-d6', '1H')).map((k) => k.name)).toContain('Residual DMSO-d₆');
    const list: MeasuredList = { nuc: '1H', peaks: [{ value: 7.26, lo: 7.26, hi: 7.26, mult: 's', text: '7.26' }, { value: -0.05, lo: -0.05, hi: -0.05, mult: 's', n: 1, text: '-0.05' }] };
    const text = checkData(list, [], known).findings.map((f) => f.text).join('\n');
    expect(text).toContain('residual CDCl₃');
    expect(text).toContain('−0.05');
    expect(text).not.toContain('-0.05');
  });
});

// ---------------------------------------------------------------- NMR prediction

describe('NMR prediction', () => {
  const J = (el: string, h: number) => ({ el, arom: false, h });
  it('cyclopropene gets one coupling per pair of CH groups, not a 3-bond and an allylic one', () => {
    const g: JGraph = { atoms: [J('C', 1), J('C', 1), J('C', 2)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 0, o: 1 }] };
    const cs = predictCouplings(g).filter((c) => c.a !== c.b);
    const pairs = cs.map((c) => `${c.a},${c.b}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(cs.some((c) => c.kind === 'allylic')).toBe(false);
  });
  it('propene keeps its 4-bond allylic coupling', () => {
    const g: JGraph = { atoms: [J('C', 2), J('C', 1), J('C', 3)], bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }] };
    expect(predictCouplings(g).some((c) => c.a === 0 && c.b === 2 && c.kind === 'allylic')).toBe(true);
  });

  it('an oxime, imine or azo compound with a C=N or N=N that can be E or Z has stereoisomers', () => {
    const stereo = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return hasStereoisomers(namerGraph(m)); } finally { m.delete(); } };
    // acetophenone oxime and azobenzene have E and Z forms; acetone oxime (two methyls on C) has none
    expect(stereo('CC(=NO)c1ccccc1')).toBe(true);
    expect(stereo('c1ccc(N=Nc2ccccc2)cc1')).toBe(true);
    expect(stereo('CC(C)=NO')).toBe(false);
    expect(stereo('CC(C)=O')).toBe(false);
  });
});

// ---------------------------------------------------------------- QM input and output

describe('QM input and output', () => {
  it('a Gaussian input turns down an ORCA method with an auxiliary basis set (def2/J)', () => {
    expect(methodFor('gaussian', 'PBE0 D3BJ def2-TZVP def2/J RIJCOSX')).toBe(QM_METHODS.gaussian[0]);
    // Gaussian's own method/basis stays, and ORCA still turns down a Gaussian basis with a slash
    expect(methodFor('gaussian', 'B3LYP/def2SVP EmpiricalDispersion=GD3BJ')).toBe('B3LYP/def2SVP EmpiricalDispersion=GD3BJ');
    expect(methodFor('gaussian', 'M062X/def2-TZVP')).toBe('M062X/def2-TZVP');
    expect(methodFor('orca', 'B3LYP/6-31G(d)')).toBe(QM_METHODS.orca[0]);
    expect(methodFor('orca', 'PBE0 D3BJ def2-TZVP def2/J RIJCOSX')).toBe('PBE0 D3BJ def2-TZVP def2/J RIJCOSX');
  });

  it('an ORCA keyword line with a bare CPCM or SMD keeps its method', () => {
    const t = orcaTheory(['! PBE0 D3BJ def2-SVP CPCM']);
    expect(t).toMatch(/^PBE0-D3\(BJ\)\/def2-SVP, CPCM$/);
    expect(orcaTheory(['! PBE0 D3BJ def2-SVP SMD'])).toMatch(/^PBE0-D3\(BJ\)\/def2-SVP, SMD$/);
    // CPCM(solvent) as before
    expect(orcaTheory(['! PBE0 D3BJ def2-SVP CPCM(water)'])).toMatch(/^PBE0-D3\(BJ\)\/def2-SVP, CPCM\(/);
  });

  it('a Gaussian scrf=check or scrf=read job is not labeled as in water', () => {
    expect(gaussianTheory('#p b3lyp/6-31g(d) scrf=check geom=check guess=read')).toBe('B3LYP/6-31G(d)');
    expect(gaussianTheory('#p b3lyp/6-31g(d) scrf=(smd,read)')).toBe('B3LYP/6-31G(d), SMD');
    // a solvent named, or none and no check: as before
    expect(gaussianTheory('#p b3lyp/6-31g(d) scrf=(smd,solvent=thf)')).toMatch(/, SMD\(THF\)$/i);
    expect(gaussianTheory('#p b3lyp/6-31g(d) scrf=pcm')).toMatch(/, PCM\(water\)$/i);
  });
});

// ---------------------------------------------------------------- 3-D Model

describe('3-D Model', () => {
  // three carbons, no H (made-up geometry and energy): 18 electrons, so a lowest multiplicity of 1
  const c3 = (): Model3d => ({
    atoms: [{ z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 6, charge: 0 }],
    bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 1, b: 2, order: 1, aromatic: false }],
    conformers: [{ xyz: [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0], energy: 1 }],
  });
  it('xTB Refine runs at the multiplicity chosen (uhf = multiplicity − 1)', async () => {
    const uhf: number[] = [];
    const run: XtbRunner = async (job) => { uhf.push(job.uhf); return { xyz: '3\n\nC 0 0 0\nC 1.5 0 0\nC 2.0 1.4 0\n', energy: -10 }; };
    const base: XtbOptions = { exe: 'xtb', solvent: '', opt: false, count: 1 };
    await refineWithXtb(c3(), { ...base, multiplicity: 3 }, run);
    await refineWithXtb(c3(), base, run);
    expect(uhf).toEqual([2, 0]);
  });
});
