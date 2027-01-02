// What a reagent's brackets say beside its amount is asked about unless it is known to be no strength (coordinators #3059).
// The weights are made up, 100 g/mol.
import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows } from '../src/chem/stoich-rows';
import { stoichiometryBook, type StoichRow } from '../src/chem/stoichiometry';
import type { StepMember } from '../src/chem/species';

const rows = async (text: string, role = 'Conditions'): Promise<StoichRow[]> => stoichRows(new Doc(), [{ role, cap: { runs: [{ text }], chem: true } as unknown as Caption, atoms: [], species: [] } as unknown as StepMember], async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
const reagents = async (text: string): Promise<StoichRow[]> => (await rows(text)).filter((x) => x.role === 'Reagent');

describe('what the brackets beside an amount say', () => {
  it('is asked about in any word or fraction that may be a strength', async () => {
    for (const said of ['concd.', 'diluted', 'paraffin oil', '10 g per 100 g', '10 g in 100 g', 'technical', 'in hexanes', 'H2O', 'Et2O']) {
      const r = await reagents(`HCl (${said}, 2 equiv)`), sh = stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, ...r], 1).sheets[0];
      expect(r.map((x) => [x.name, x.equiv, x.percent]), said).toEqual([['HCl', 2, said]]);
      expect(sh.value(2, 6), said).toBe('');
      expect(sh.noteAt(2, 7)?.text, said).toContain(`“${said}”`);
    }
    for (const said of ['concd.', 'paraffin oil', '10 g per 100 g']) {
      expect((await reagents(`HCl (2 equiv)\n(${said})`)).map((x) => x.percent), said).toEqual([`(${said})`]);
      expect((await rows(`HCl (${said}, 1 equiv)`, 'Starting material'))[0].percent, said).toBe(said);
    }
  });
  it('is not asked about where it says a role, a form, a condition, a label or another name', async () => {
    for (const said of ['cat.', 'powdered', 'freshly distilled', 'slow addition over 10 min', 'added in 3 portions', 'in portions', '0 °C', 'base', 'neat', 'flame-dried', 'L1', 'R = Me', 'CH3I', '1.2 g']) {
      expect((await reagents(`MeI (${said}, 2 equiv)`)).map((x) => [x.name, x.equiv, x.percent]), said).toEqual([['MeI', 2, undefined]]);
    }
    // (a starting material's brackets often hold words of the writer's own)
    expect((await rows('PhCHO (aldehyde, 1 equiv)', 'Starting material'))[0].percent).toBeUndefined();
    expect((await reagents('n-BuLi (2.5 M in hexanes, 1.1 equiv), K2CO3 (2 equiv)')).map((x) => [x.name, x.conc, x.percent])).toEqual([['n-BuLi', 2.5, undefined], ['K2CO3', undefined, undefined]]);
  });
});
describe('a solution on a line of its own', () => {
  it('is no reagent, and each reagent with no strength is asked about', async () => {
    for (const said of ['in Et2O (3 M)', '(in Et2O, 3 M)', 'in MeOH (25%)', '25 wt%/MeOH', 'solution in THF (1 M)', 'Et2O solution (3 M)', '3 M in Et2O']) for (const cut of ['\n', ', ']) {
      expect((await reagents(`MeMgBr (2 equiv), LiCl (1 equiv)${cut}${said}`)).map((x) => [x.name, x.equiv, x.percent]), said).toEqual([['MeMgBr', 2, said], ['LiCl', 1, said]]);
    }
  });
  it('is not taken for one where it is a mixture of solvents or an amount of one', async () => {
    for (const said of ['THF/H2O (4:1)', 'in THF (5 mL)', 'in THF/H2O (4:1)', 'aq. MeOH', '95% EtOH', '5% MeOH in DCM', 'THF (0.1 M)', 'vinylzinc bromide (0.5 M in THF)']) {
      expect((await reagents(`MeMgBr (2 equiv), ${said}`)).slice(0, 2).map((x) => x.percent === undefined || x.name !== 'MeMgBr'), said).toEqual([true, true]);
    }
  });
});
