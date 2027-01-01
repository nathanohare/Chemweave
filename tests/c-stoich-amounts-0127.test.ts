// The Stoichiometry Table made from a drawn step reads a reagent's purity, and an amount written beside its name as well as in brackets after it.
import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows } from '../src/chem/stoich-rows';
import { stoichiometryBook, type StoichRow } from '../src/chem/stoichiometry';
import type { StepMember } from '../src/chem/species';

/** The rows of a text over an arrow, as name, equivalents, mol/L and purity. (A made-up weight stands for the engine's.) */
async function rows(text: string): Promise<StoichRow[]> {
  const cap = { runs: [{ text }], chem: true } as unknown as Caption;
  return stoichRows(new Doc(), [{ role: 'Conditions', cap, atoms: [], species: [] } as unknown as StepMember], async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
}
const read = async (text: string): Promise<unknown[]> => (await rows(text)).map((r) => [r.name, r.equiv, r.conc, r.purity, r.mw !== undefined]);

describe('a reagent’s purity', () => {
  it('goes to the Purity column, so that more of it is weighed out', async () => {
    for (const t of ['NaH (60% in mineral oil, 1.2 equiv)', 'NaH (1.2 equiv, 60% dispersion in mineral oil)', 'NaH (60%, 1.2 equiv)', 'NaH (60% w/w in mineral oil, 1.2 equiv)', 'NaH (60 wt.-% in oil, 1.2 equiv)', 'NaH\u00a0(60%\u00a0in\u00a0mineral\u00a0oil,\u00a01.2\u00a0equiv)']) expect(await read(t), t).toEqual([['NaH', 1.2, undefined, 60, true]]);
    expect(await read('m-CPBA (77%, 1.2 equiv)')).toEqual([['m-CPBA', 1.2, undefined, 77, true]]);
    for (const t of ['H2O2 (30% aq., 5 equiv)', 'H₂O₂ (30% aq., 5 equiv)', 'H₂O₂ 5 equiv (30%)']) expect((await read(t)).map((r) => (r as unknown[]).slice(1)), t).toEqual([[5, undefined, 30, true]]);
    expect(await read('NaOH (50 wt% aq., 2 equiv)')).toEqual([['NaOH', 2, undefined, 50, true]]);
    // (the column reads a number of 1 or less as a fraction)
    expect(await read('HCl (1 wt%, 2 equiv)')).toEqual([['HCl', 2, undefined, 0.01, true]]);
    // 1 mmol of the starting material, 1.2 equiv of a made-up 100 g/mol at 60%: 120 mg ÷ 0.60 = 200 mg
    const sh = stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, ...await rows('NaH (60% in mineral oil, 1.2 equiv)')], 1).sheets[0];
    expect(Number(sh.value(2, 6))).toBeCloseTo(200, 6);
  });
  it('is read with no equivalents beside it', async () => {
    for (const t of ['NaH (60%)', 'NaH (60% in oil)']) expect(await read(t), t).toEqual([['NaH', undefined, undefined, 60, true]]);
  });
  it('on a line of its own names no reagent', async () => {
    expect((await rows('NaH\n(60% in mineral oil)')).every((r) => r.name)).toBe(true);
  });
  it('is not a percentage that may be a yield, or a loading', async () => {
    expect(await read('MeI (1.5 equiv, 85%)')).toEqual([['MeI', 1.5, undefined, undefined, true]]);
    for (const t of ['PhCHO (85%)', 'Pd/C (10 wt%)', 'm-CPBA (≤77%)']) expect((await read(t)).map((r) => (r as unknown[])[3]), t).toEqual([undefined]);
  });
});

describe('a percentage that can’t be told from a loading or a yield', () => {
  it('leaves the mass empty, with a note, until the purity is typed', async () => {
    for (const [t, percent] of [['NaOH (50 wt%, 2 equiv)', '50 wt%'], ['NaOCl (12% w/w, 2 equiv)', '12%'], ['NaOH (50% w/w, 2 equiv)', '50%'], ['m-CPBA (≤77%, 2 equiv)', '≤77%'], ['MeI (85%, 2 equiv)', '85%'], ['NaOH (50 w%, 2 equiv)', '50 w%'], ['NaOH (10 w/v%, 2 equiv)', '10 w/v%'], ['TBHP (70% decane, 2 equiv)', '70%']]) {
      // (made-up weights: 2 equiv of 100 g/mol to 1 mmol, 200 mg when pure and 400 mg at 50%)
      const row = (await rows(t))[0], sh = stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, row], 1).sheets[0];
      expect([row.percent, row.purity, sh.value(2, 6)], t).toEqual([percent, undefined, '']);
      expect(sh.noteAt(2, 7)?.text, t).toContain(percent);
      sh.setInput(2, 7, '50');
      expect(Number(sh.value(2, 6)), t).toBeCloseTo(400, 6);
    }
    for (const t of ['MeI (2 equiv)', 'MeI (2 equiv, 98% ee)', 'MeI (2 equiv, ee 98%)', 'MeI (2 equiv, 99% D)', 'Pd(OAc)2 (5 mol%)', 'MeI (2 equiv, 85% yield)']) expect((await rows(t))[0].percent, t).toBeUndefined();
  });
});

describe('an amount with no brackets', () => {
  it('is read before or after the name', async () => {
    for (const t of ['K2CO3 2 equiv', '2 equiv K2CO3', '2.0 eq. of K2CO3', 'K2CO3 2,0 equiv']) expect(await read(t), t).toEqual([['K2CO3', 2, undefined, undefined, true]]);
    expect(await read('K₂CO₃ 2 equiv')).toEqual([['K₂CO₃', 2, undefined, undefined, true]]);
    expect(await read('5 mol% Pd(OAc)2, K3PO4')).toEqual([['Pd(OAc)2', 0.05, undefined, undefined, true], ['K3PO4', undefined, undefined, undefined, true]]);
  });
  it('is read before a name that starts with a number, and with a bracket’s', async () => {
    expect(await read('2 equiv of 2,6-lutidine')).toEqual([['2,6-lutidine', 2, undefined, undefined, true]]);
    expect(await read('1.5 equiv of 4 M HCl in dioxane')).toEqual([['HCl', 1.5, 4, undefined, true]]);
    expect(await read('NaH 1.2 equiv (60% in mineral oil)')).toEqual([['NaH', 1.2, undefined, 60, true]]);
    expect(await read('n-BuLi (2.5 M in hexanes) 1.1 equiv')).toEqual([['n-BuLi', 1.1, 2.5, undefined, true]]);
  });
  it('is a solution’s concentration', async () => {
    for (const t of ['4 M HCl in dioxane', '4 M HCl in diethyl ether', 'HCl 4 M in dioxane', '4 M aq. HCl']) expect(await read(t), t).toEqual([['HCl', undefined, 4, undefined, true]]);
    expect(await read('4 M HCl in dioxane (10 equiv)')).toEqual([['HCl', 10, 4, undefined, true]]);
  });
  it('stays as written where it can be read two ways, or is no reagent’s', async () => {
    for (const t of ['LDA 1.1–1.5 equiv', 'NaH 1,500 equiv', '10 mol% in THF', '2 equiv', '0.1 M in THF', '1 M solution of TBAF', 'NaH 2 x 1.1 equiv', 'LDA 1.1 to 1.5 equiv', '2 equiv each of NaH and MeI', 'NaH 1.2 equiv + MeI 1.5 equiv', 'c 0.1 M', 'THF 0.1 M', '4M MS']) expect((await read(t)).map((r) => (r as unknown[]).slice(0, 4)), t).toEqual([[t, undefined, undefined, undefined]]);
    expect((await rows('K2CO3, 5 mol% Pd/C 2 h')).at(-1)).toMatchObject({ role: 'Conditions', name: '5 mol% Pd/C 2 h' });
  });
});
