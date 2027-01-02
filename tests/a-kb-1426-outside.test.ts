// Fixes from the outside review of the joined Knowledge Base and NMR pull request: solutions' values
// in Physical Constants and the Analysis panel, and records that held another compound's structure.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPOUND_RECORDS, constantsRow, type CompoundRecord } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { benchValues, calcParts } from '../src/ui/analysis-panel';
import { newCalc } from '../src/chem/bench';

const ALL = [...COMPOUND_RECORDS, ...EXTRA_RECORDS];
const record = (name: string) => ALL.find((r) => r.name === name)!;
const row = (name: string) => constantsRow(record(name));
const made = (o: object) => constantsRow({ cid: 1, name: 'x', formula: null, mw: null, smiles: null, vp: null, bp: null, mp: null, density: null, flash: null, ...o } as never);
const said = (text: string) => ({ text, source: 'test' });
/** The Analysis panel's values for a compound whose sources say what its record here says. */
const panel = (name: string) => {
  const r = record(name), t = (v: { text: string } | null) => (v ? [v.text] : []);
  return benchValues({ smiles: r.smiles ?? '' } as never, { cid: r.cid, title: r.name, density: t(r.density), boilingPoint: t(r.bp), meltingPoint: t(r.mp), vaporPressure: t(r.vp), flashPoint: t(r.flash) } as never);
};

describe('a solution\'s values are not the compound\'s', () => {
  // (each record's own text says it is a solution's, or it is a boiling point near water's for a salt)
  const bp = ['Sodium hypochlorite', 'Sodium nitrite', 'Aluminum Sulfate', 'Ammonium sulfide', 'Sodium hydrosulfide', 'Sodium Silicate', 'Chromium(III) acetate', 'Fluorosilicic acid'];
  const vp = ['Sodium Silicate', 'Sodium hydrosulfide', 'Barium hydroxide', 'Ammonium nitrate', 'Ammonium Sulfate', 'Glutaraldehyde'];
  it('in Physical Constants, which keeps the source\'s words', () => {
    for (const n of bp) expect(row(n), n).toMatchObject({ bp: null, bpNote: expect.stringMatching(/\d/) });
    for (const n of vp) expect(row(n).vp, n).toBeNull();
    expect(row('Sodium hypochlorite')).toMatchObject({ density: null, densityNote: '1.21 (14% aqueous solution, 20 °C)' });
    for (const n of ['Chlordane', 'Nickelocene', 'Methylamine']) expect(row(n).flash, n).toBeNull();
  });
  it('and in the Analysis panel, which gives no volume from one', () => {
    for (const n of vp) expect(panel(n).vp, n).toBeUndefined();
    for (const n of bp) expect(panel(n).bp, n).toBeUndefined();
    const b = panel('Sodium hypochlorite');
    expect(b.density).toBeUndefined();
    expect(calcParts({ ...newCalc(), amount: 0.5, unit: 'mmol', volume: true }, { mw: 74.44 } as never, b).join(' ')).not.toMatch(/µL|mL/);
  });
  it('the compound\'s own value beside a solution\'s is kept', () => {
    // (the records' own texts: "Anhydrous: 35 °C (closed cup)…; 88% solution: 42 °C", "1.8741 (100% solution); 1.6850 (85% solution)")
    expect(row('Morpholine')).toMatchObject({ flash: 35, flashNote: expect.stringContaining('88% solution') });
    expect(row('Formic Acid')).toMatchObject({ flash: 69, flashNote: expect.stringContaining('90% soln') });
    expect(row('Phosphoric acid').density).toBe(1.8741);
    expect(panel('Phosphoric acid').density!.v).toBe(1.8741);
    // acids, ammonia and peroxide sold as solutions have the pure compound's values
    // (CRC Handbook, 95th ed., section 4: HCl boils at −85, HBr at −66.4, HF at 20, HNO3 at 83, NH3 at −33.3, H2O2 at 150.2, N2H4 at 113.6 °C)
    for (const [n, c] of [['Hydrochloric acid', -85], ['Hydrobromic acid', -66.4], ['Hydrofluoric acid', 20], ['Nitric acid', 83], ['Ammonia', -33.3], ['Hydrogen peroxide', 150.2], ['Hydrazine', 113.6]] as const) expect(Math.abs(Number(row(n).bp) - c), n).toBeLessThan(1);
  });
  it('and words that only sound like it change nothing', () => {
    expect(made({ mp: said('91.5 to 92.5 °C, two crystalline structures which revert to one in solution.') }).mp).toBe('91.5–92.5');
    expect(made({ density: said('3.97 g/cu cm; insoluble in water; slightly soluble in alkaline solutions') }).density).toBe(3.97);
    expect(made({ bp: said('100 °C (decomposes)'), smiles: '[Na+].[Cl-]' }).bp).toBe(100);
    expect(made({ bp: said('212 °F at 760 mm Hg'), smiles: 'O' }).bp).toBe(100);
  });
  it('a critical density is not the liquid\'s in the panel', () => {
    // (the record's text gives both: 0.29 critical, 0.958 g/mL for the liquid at 25 °C)
    expect(panel('Hydrofluoric acid').density!.v).toBe(0.958);
  });
});

describe('records that held another structure', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => {
    RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  }, 60000);
  // Abridged standard atomic weights, IUPAC (CIAAW, 2021)
  const WEIGHT: Record<string, number> = { H: 1.008, D: 2.014, Li: 6.94, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.990, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, K: 39.098, Cr: 51.996, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, As: 74.922, Mo: 95.95, I: 126.90, Pb: 207.2, Al: 26.982, Ca: 40.078, Zr: 91.224, Hg: 200.59, Br: 79.904, Sb: 121.76, Os: 190.23, V: 50.942, Cd: 112.41, In: 114.82 };
  const mass = (f: string) => [...f.matchAll(/([A-Z][a-z]?)(\d*)/g)].reduce((s, [, el, n]) => s + WEIGHT[el] * Number(n || 1), 0);
  it('methylcyclohexanol and the others have their own formula and molar mass', () => {
    // NIOSH Pocket Guide, Methylcyclohexanol: CH3C6H10OH, 114.2, freezing point −58 °F
    expect(row('Methylcyclohexanol')).toMatchObject({ formula: 'C7H14O', mw: 114.19, mp: -50 });
    // each formula is the one its name says, its mass from the weights above
    for (const [n, f] of [['Lithium bis(trimethylsilyl)amide', 'C6H18LiNSi2'], ['9-Borabicyclo[3.3.1]nonane', 'C8H15B'], ['Lithium triethylborohydride', 'C6H16BLi'], ['Borane dimethyl sulfide complex', 'C2H9BS'], ['Sodium hypophosphite', 'H2NaO2P'], ['Xylidine', 'C8H11N'], ['Vernolate', 'C10H21NOS']]) {
      expect(row(n).formula, n).toBe(f);
      expect(Math.abs(Number(row(n).mw) - mass(f)), n).toBeLessThan(0.02);
    }
  });
  it('every correction is in the table, and its formula, mass and structure agree', async () => {
    const at = '../scripts/kb/corrections.mjs';
    const { CORRECTIONS } = await import(/* @vite-ignore */ at) as { CORRECTIONS: Record<string, Partial<CompoundRecord>> };
    for (const [cid, c] of Object.entries(CORRECTIONS)) {
      const r = ALL.find((x) => x.cid === (c.cid ?? Number(cid)))!;
      expect(r, r.name).toMatchObject(c);
      // (a mixture has neither formula nor mass)
      if (!r.formula || !r.mw) { expect([r.formula, r.mw], r.name).toEqual([null, null]); continue; }
      expect(Math.abs(r.mw - mass(r.formula)), r.name).toBeLessThan(0.02);
      if (!r.smiles) continue;
      // (the engine's sulfur is 32.067, an older weight than the 32.06 above)
      const sulfur = Number(/S(?![a-z])(\d*)/.exec(r.formula)?.[1] || (/S(?![a-z])/.test(r.formula) ? 1 : 0));
      const m = RDKit.get_mol(r.smiles);
      try { expect(Math.abs(JSON.parse(m.get_descriptors()).amw - 0.007 * sulfur - r.mw), r.name).toBeLessThan(0.02); } finally { m.delete(); }
    }
  });
});
