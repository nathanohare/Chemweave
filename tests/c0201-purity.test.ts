// The Stoichiometry Table made from a drawn step never weighs a reagent of a written strength as the pure compound
// (coordinators #3059). The weights are made up, 100 g/mol, and the masses worked out from them by hand.
import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows } from '../src/chem/stoich-rows';
import { stoichiometryBook, type StoichRow } from '../src/chem/stoichiometry';
import type { StepMember } from '../src/chem/species';

const rows = async (text: string, role = 'Conditions'): Promise<StoichRow[]> => stoichRows(new Doc(), [{ role, cap: { runs: [{ text }], chem: true } as unknown as Caption, atoms: [], species: [] } as unknown as StepMember], async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
/** The table of 1 mmol of a starting material and the text's reagents. */
const table = (r: StoichRow[]) => stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, ...r], 1).sheets[0];

describe('a reagent’s strength', () => {
  it('goes to the Purity column in its plain forms', async () => {
    // 2 equiv of 100 g/mol to 1 mmol is 200 mg of the pure compound: at 60% 333.3 mg, at 30% 666.7 mg
    for (const [t, purity, mass] of [['NaH (60% in mineral oil, 2 equiv)', 60, 200 / 0.6], ['NaH (2 equiv, 60% dispersion in mineral oil)', 60, 200 / 0.6], ['H2O2 (30% aq., 2 equiv)', 30, 200 / 0.3], ['H₂O₂ (30 wt% aq., 2 equiv)', 30, 200 / 0.3]] as const) {
      const sh = table(await rows(t));
      expect(sh.value(2, 7), t).toBe(purity);
      expect(Number(sh.value(2, 6)), t).toBeCloseTo(mass, 6);
      expect(sh.noteAt(2, 7), t).toBeFalsy();
    }
  });
  it('leaves the mass empty, with a note, in any other form until a number is typed', async () => {
    for (const [t, said] of [['NaOH (50 wt%, 2 equiv)', '50 wt%'], ['NaH (60%, 2 equiv)', '60%'], ['HCl (37%, 2 equiv)', '37%'], ['NaOH (50% w/w, 2 equiv)', '50% w/w'], ['m-CPBA (≤77%, 2 equiv)', '≤77%'], ['m-CPBA (25% water, 2 equiv)', '25% water'],
      ['NaH (40 wt% mineral oil, 2 equiv)', '40 wt% mineral oil'], ['H2O2 (30%, w/v, 2 equiv)', '30%, w/v'], ['H2O2 (30% aq., w/v, 2 equiv)', '30% aq., w/v'], ['HCl (12 M / 37% aq., 2 equiv)', '12 M / 37% aq.'], ['NaOH (.5 wt%, 2 equiv)', '.5 wt%'], ['NaOH (50 wt\u2011%, 2 equiv)', '50 wt\u2011%'],
      ['EtOH (95% aq., 2 equiv)', '95% aq.'], ['HCl (35–37%, 2 equiv)', '35–37%'], ['H2O2 (2 equiv), 30% (aq.)', '30% (aq.)'], ['MeI (85%, 2 equiv)', '85%'], ['NaOH (50 weight percent, 2 equiv)', '50 weight percent'],
      ['NaH (2 equiv), 60% (in mineral oil)', '60% (in mineral oil)'], ['NaH (2 equiv), 60% (mineral oil)', '60% (mineral oil)'], ['H2O2, 30% (aq., 2 equiv)', '30% aq.'], ['NaH, 60% (in mineral oil, 2 equiv)', '60% in mineral oil'], ['NH4OH (28% aq., 2 equiv)', '28% aq.'],
      ['HCl (2 equiv), conc.', 'conc.'], ['HCl (aq) (2 equiv)', 'HCl (aq)'], ['NaH (dispersion, 2 equiv)', 'dispersion'], ['NaH (dispersion in mineral oil, 2 equiv)', 'dispersion in mineral oil'], ['NaOMe (2 equiv), 25 wt% in MeOH', '25 wt% in MeOH'], ['HCl, 37% (aq.) (2 equiv)', '37% (aq.)'], ['NaOH (10% aq., 2 equiv)', '10% aq.'],
      ['HCl (conc., 2 equiv)', 'conc.'], ['HCl (aq., 2 equiv)', 'aq.'], ['NaOH (50 g/100 mL, 2 equiv)', '50 g/100 mL'], ['NaH (2 equiv), 60% in mineral oil', '60% in mineral oil'], ['NaH (2 equiv)\n(60% in mineral oil)', '(60% in mineral oil)'],
      ['H₂O₂ (2 equiv), 30% aq.', '30% aq.'], ['NaOH (2 equiv), 50 wt%', '50 wt%'], ['NaH, 60% in mineral oil (2 equiv)', '60% in mineral oil']] as const) {
      const r = await rows(t), sh = table(r);
      expect(r.filter((x) => x.role === 'Reagent').length, t).toBe(1);
      expect([r[0].mw, r[0].equiv, r[0].purity], t).toEqual([100, 2, undefined]);
      expect(sh.noteAt(2, 7)?.text, t).toContain(`“${said}”`);
      expect(sh.value(2, 6), t).toBe('');
      for (const typed of ['50 wt%', '0', '-5', 'neat']) { sh.setInput(2, 7, typed); expect(sh.value(2, 6), `${t}: ${typed}`).toBe(''); }
      // 200 mg at 50%
      for (const typed of ['50', '50%', '0.5']) { sh.setInput(2, 7, typed); expect(Number(sh.value(2, 6)), `${t}: ${typed}`).toBeCloseTo(400, 6); }
      sh.setInput(2, 7, '');
      expect(sh.value(2, 6), t).toBe('');
    }
  });
  it('weighs nothing as the pure compound where words are typed over a strength that was read', async () => {
    const sh = table(await rows('NaH (60% in mineral oil, 2 equiv)'));
    sh.setInput(2, 7, '55 wt%');
    expect(sh.value(2, 6)).toBe('');
    sh.setInput(2, 7, '50');
    expect(Number(sh.value(2, 6))).toBeCloseTo(400, 6);
  });
  it('is asked for of each reagent it may be of', async () => {
    const r = await rows('NaH (2 equiv), MeI (2 equiv), 60% in mineral oil');
    expect(r.map((x) => x.percent)).toEqual(['60% in mineral oil', '60% in mineral oil', undefined]);
  });
  it('is asked for once the weight of a row that couldn’t be read is typed', async () => {
    const sh = table([{ role: 'Reagent', name: 'H2O2 (30%)', equiv: 2, percent: '30%' }]);
    sh.setInput(2, 3, '100');
    expect(sh.value(2, 6)).toBe('');
    sh.setInput(2, 7, '50');
    expect(Number(sh.value(2, 6))).toBeCloseTo(400, 6);
  });
  it('is asked for where the name keeps it', async () => {
    expect((await rows('conc. HCl (2 equiv)'))[0].percent).toBe('conc. HCl');
    for (const t of ['H2O2 (30%) (2 equiv)', '30% H2O2 (2 equiv)', 'H2O2 (30%)']) expect((await rows(t))[0].percent, t).toContain('30%');
  });
  it('is no loading, ee or plain amount', async () => {
    for (const t of ['MeI (2 equiv)', 'MeI (200 mol%)', 'MeI (200 mol %)', 'MeI (2 equiv, 98% ee)', 'MeI (2 equiv, 98% de)', 'MeI (2 equiv, 98% e.e.)', 'MeI (2 equiv, ee 98%)', 'MeI (2 equiv), 85%', 'MeI (2 equiv), 85% (2 steps)', 'MeI (2 equiv), 85% (isolated)', 'MeI (2 equiv), 85% over 2 steps', 'MeI (2 equiv), 85% in 2 steps', 'MeI (2 equiv), (85%)', 'MeI (2 equiv), 50% aq. EtOH', 'MeI (2 equiv), 10% Pd/C']) {
      const sh = table(await rows(t));
      expect(Number(sh.value(2, 6)), t).toBeCloseTo(200, 6);
      expect(sh.noteAt(2, 7), t).toBeFalsy();
    }
    // (a solution's volume needs no purity: 2 mmol ÷ 2.5 M = 800 µL)
    expect(Number(table(await rows('n-BuLi (2.5 M in hexanes, 2 equiv)')).value(2, 10))).toBeCloseTo(800, 6);
  });
  it('is asked for beside a starting material written as text too', async () => {
    // (not beside a product, whose percentage is its yield)
    for (const [t, role] of [['3a (85%)', 'Product'], ['3a (50 mg, 1 equiv, 85%)', 'Product'], ['1 (92%)', 'Starting material']]) expect((await rows(t, role))[0].percent, t).toBeUndefined();
    const r = await rows('NaOH (50 wt%, 1 equiv)', 'Starting material');
    expect(r[0].percent).toBe('50 wt%');
    expect((await rows('NaOH (1 equiv), 50 wt%', 'Starting material'))[0].percent).toBe('50 wt%');
    expect(stoichiometryBook(r, 1).sheets[0].value(1, 6)).toBe('');
  });
});
