// @vitest-environment jsdom
//
// Check NMR Data: false warnings for correct lists of well-known compounds.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkData, parsePeakReport, type KnownPeak, type PredictedRow } from '../src/chem/nmr/check';
import { namerGraph, type NamerGraph } from '../src/chem/namer-graph';
import { molFacts } from '../src/si/chem';
import { checkRows, measuredOverlay, nmrRows } from '../src/ui/nmr-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const graphOf = (smiles: string): NamerGraph => { const m = RDKit.get_mol(smiles); try { return namerGraph(m); } finally { m.delete(); } };
/** The 13C rows of a structure whose carbons are given the shifts `c13`, in atom order of its carbons. */
function carbonRows(smiles: string, c13: number[]): PredictedRow[] {
  const g = graphOf(smiles);
  let k = 0;
  const shifts = g.atoms.map((a) => ({ c13: a.el === 'C' ? { value: c13[k++], spread: 1, n: 1, radius: 3 } : null, h1: null }));
  return checkRows({ rows: nmrRows(g, shifts as never), graph: g as never }, '13C').rows;
}
const signalsOf = (smiles: string): (number | undefined)[] => { const n = graphOf(smiles).atoms.length; return carbonRows(smiles, new Array<number>(n).fill(50)).filter((r) => r.n > 1).map((r) => r.signals); };
const list = (text: string) => parsePeakReport(text).lists[0];
const said = (text: string, rows: PredictedRow[], known: KnownPeak[] = []) => checkData(list(text), rows, known).findings.filter((f) => f.severity !== 'ok').map((f) => `${f.severity}: ${f.text}`);

describe('two carbons drawn alike that give a 13C signal each', () => {
  it('a diastereotopic pair, menthol’s isopropyl CH₃', () => {
    // (16.80 and 21.80: Härtner & Reinscheid, J. Mol. Struct. 2008, 872, 145; the other shifts are made up)
    const rows = carbonRows('CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O', [20, 26, 20, 50, 23, 35, 32, 22.5, 45, 71]);
    const r = checkData(list('13C NMR (101 MHz, CDCl3) δ 71, 50, 45, 35, 32, 26, 23, 22.5, 21.80, 16.80.'), rows);
    expect(r.extras).toEqual([]);
    expect(r.measuredTotal).toBe(10);
    expect(r.findings.filter((f) => f.severity !== 'ok').map((f) => f.severity)).toEqual(['info']);
    expect(r.findings[1].text).toMatch(/^16\.8 is taken as a second signal of C1, C3: /);
  });
  it('the two CH₃ of an amide’s N, and no third', () => {
    // DMF in CDCl3: 162.62, 36.50, 31.45 (Gottlieb, Kotlyar & Nudelman, J. Org. Chem. 1997, 62, 7512)
    const rows = carbonRows('CN(C)C=O', [35, 35, 162.5]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 162.62, 36.50, 31.45.', rows)).toEqual([expect.stringMatching(/^info: 31\.[45] is taken as a second signal of C1, C2: /)]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 162.62, 36.50, 33.1, 31.45.', rows).filter((x) => x.startsWith('bad'))).toHaveLength(1);
  });
  it('is the peak nearest the prediction, not one too far or an impurity’s', () => {
    // (made-up shifts of valine's kind)
    const rows = carbonRows('CC(C)[C@H](N)C(=O)O', [18.8, 30, 18.8, 59, 175]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 175, 59, 30.1, 22.7, 19.1, 17.7.', rows).map((x) => x.slice(0, 10))).toEqual(['bad: 22.7 ', 'info: 17.7']);
    expect(said('13C NMR (101 MHz, CDCl3) δ 175, 59, 30.1, 25.9, 19.1.', rows)).toContain('bad: 25.9 has no match in the structure.');
    expect(said('13C NMR (101 MHz, CDCl3) δ 175, 59, 30.1, 19.3, 18.9, 17.0.', rows, [{ name: 'Impurity', shift: 19.3 }]).filter((x) => x.startsWith('bad'))).toEqual(['bad: 19.3 has no match in the structure. Impurity?']);
  });
  it('also when another carbon had taken it, geraniol’s CH₃ at 17.7', () => {
    // (made-up shifts of geraniol's kind: the gem pair near 25.7 and 17.7, the lone CH₃ near 16)
    const rows = carbonRows('CC(C)=CCCC(C)=CCO', [25.8, 131.8, 25.8, 124, 26.5, 39.6, 139, 17.6, 123.5, 59.3]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 139.0, 131.8, 124.0, 123.5, 59.3, 39.6, 26.5, 25.7, 17.7, 16.3.', rows)).toEqual([expect.stringMatching(/^info: 17\.7 is taken as a second signal of C1, C3: /)]);
  });
  it('also written as two carbons each, the four CH₃ of 2,5-dimethylhexa-2,4-diene', () => {
    // (made-up shifts of its kind)
    const rows = carbonRows('CC(C)=CC=C(C)C', [26, 131, 26, 121, 121, 131, 26, 26]), lines = '13C NMR (101 MHz, CDCl3) δ 131.0 (2C), 121.0 (2C), ';
    expect(said(`${lines}26.0 (2C), 18.0 (2C).`, rows)).toEqual([expect.stringMatching(/^info: (?:26|18)\.0 (?:\(2C\) )?is taken as a second signal/)]);
    // (more carbons than there are, and a third signal)
    expect(said(`${lines}26.0 (2C), 18.0 (3C).`, rows).some((x) => x.startsWith('bad'))).toBe(true);
    expect(said(`${lines}26.0 (2C), 20.0, 18.0.`, rows).some((x) => x.startsWith('bad'))).toBe(true);
  });
  it('is joined to its prediction in the spectrum window', () => {
    const pred = carbonRows('CN(C)C=O', [35, 35, 162.5]), l = list('13C NMR (101 MHz, CDCl3) δ 162.62, 36.50, 31.45.');
    const o = measuredOverlay({ list: l, res: checkData(l, pred), pred, rowIdx: [0, 1], basis: [] } as never, '13C', 101);
    expect(o.links.map((x) => x.m).sort()).toEqual([162.62, 31.45, 36.5]);
  });
  it('tells which pairs can: on a double bond, on an amide’s N, next to a stereocenter', () => {
    expect(signalsOf('CC(C)=CCO')).toEqual([2]);
    expect(signalsOf('CC(C)=NO')).toEqual([2]);
    expect(signalsOf('CCN(CC)C(C)=O')).toEqual([2, 2]);
    expect(signalsOf('CC(C)[C@H](N)C(=O)O')).toEqual([2]);
  });
  it('and which can’t', () => {
    expect(signalsOf('CC(C)=C')).toEqual([1]); // 2-methylpropene
    expect(signalsOf('CC(C)=C(C)C')).toEqual([1, 1]);
    expect(signalsOf('CC(C)=O')).toEqual([1]);
    expect(signalsOf('CC(C)CO')).toEqual([1]);
    expect(signalsOf('CCN(CC)CC')).toEqual([1, 1]);
    expect(signalsOf('CCNCC')).toEqual([1, 1]);
    expect(signalsOf('Cc1ccccc1')).toEqual([1, 1]);
    const rows = carbonRows('CC(C)=C', [24, 142, 24, 111]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 142, 111, 24.2, 20.0.', rows)).toEqual(['bad: 20.0 has no match in the structure.']);
  });
  it('a peak too far from the other one stays without a match', () => {
    const rows = carbonRows('CC(C)=CCO', [24, 136, 24, 124, 59]);
    expect(said('13C NMR (101 MHz, CDCl3) δ 136, 124, 59, 25.6, 14.1.', rows)).toEqual(['bad: 14.1 has no match in the structure.']);
  });
});

describe('a 13C peak left over while two carbons share another', () => {
  const row = (shift: number, label: string): PredictedRow => ({ shift, spread: 1, n: 1, label });
  it('is one of theirs when near enough', () => {
    // (made-up shifts)
    expect(said('13C NMR (101 MHz, CDCl3) δ 131.3, 128.5, 60.1.', [row(128.3, 'C1'), row(128.5, 'C2'), row(60, 'C3')]))
      .toEqual(['warn: 131.3 is 2.8 ppm from C2\'s prediction (128.5 ±1.0). Check the assignment or the structure.']);
  });
  it('but not when far, or when an impurity is known there', () => {
    const rows = [row(128.3, 'C1'), row(128.5, 'C2')];
    expect(said('13C NMR (101 MHz, CDCl3) δ 135.3, 128.5.', rows)).toContain('bad: 135.3 has no match in the structure.');
    expect(said('13C NMR (101 MHz, CDCl3) δ 131.3, 128.5.', rows, [{ name: 'Impurity', shift: 131.3 }])).toContain('bad: 131.3 has no match in the structure. Impurity?');
  });
});

describe('a multiplet over the water peak in a 1H list', () => {
  const rows: PredictedRow[] = [{ shift: 1.41, spread: 0.12, n: 2, label: 'C1' }, { shift: 1.45, spread: 0.12, n: 2, label: 'C2' }];
  const water = [{ name: 'Water', shift: 1.56 }];
  it('is the compound’s when it is a wide range with an integral', () => {
    expect(said('1H NMR (400 MHz, CDCl3) δ 1.70–1.55 (m, 2H), 1.49–1.35 (m, 2H).', rows, water)).toEqual([]);
  });
  it('a singlet there is still the water’s', () => {
    expect(said('1H NMR (400 MHz, CDCl3) δ 1.56 (s, 2H), 1.49–1.35 (m, 4H).', rows, water)).toEqual(['info: 1.56 (s, 2H): water.']);
  });
});

describe('the SI Project’s number of 13C signals', () => {
  const range = (smiles: string) => { const m = RDKit.get_mol(smiles), f = molFacts(RDKit, m.get_molblock())!; m.delete(); return [f.uniqueCarbons, f.uniqueCarbonsMax]; };
  it('may be one more for two like groups on a double bond or an amide’s N', () => {
    expect(range('CN(C)C=O')).toEqual([2, 3]); // three signals in Gottlieb's table (above)
    expect(range('CC(C)=CCCC(C)(O)C=C')).toEqual([9, 10]); // linalool: its two CH₃ on the double bond alike but for their place
  });
  it('but not for groups that turn freely or have no sides', () => {
    expect(range('CC(C)=C')).toEqual([3, 3]);
    expect(range('CC(=O)N1CCC(C(C)C)CC1')).toEqual([7, 9]); // N-acetyl-4-isopropylpiperidine: its isopropyl CH₃ alike
    expect(range('CN(C)c1ccccc1')).toEqual([5, 5]);
    expect(range('CC(=O)c1ccccc1')).toEqual([6, 6]);
  });
});
