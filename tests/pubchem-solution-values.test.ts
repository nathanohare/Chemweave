// A solution's value among PubChem's never takes the place of the compound's own.
//
// no source needed: the temperatures, densities and pressures are made up for the readers, which copy what is written.
import { describe, expect, it, vi } from 'vitest';
import { readRefractiveIndex } from '../src/chem/bench';
import { pubchemCard, pubchemCompound, type Fetch } from '../src/chem/pubchem';
import { cardFields } from '../src/sheet/compound';
import { benchValues } from '../src/ui/analysis-panel';
import { pubchemHtml } from '../src/ui/pubchem-panel';

// (requests wait their turn, a fifth of a second apart, which took this file a minute; nothing is asked of PubChem here, so
// that wait is skipped. tests/pubchem.test.ts checks it, and every longer time, such as a request's limit, stays as it is)
const wait = globalThis.setTimeout;
vi.stubGlobal('setTimeout', (f: () => void, ms = 0) => wait(f, ms < 1000 ? 0 : ms));

const SOLUTION = '88% solution: 110 °C at 760 mm Hg';

/** A PubChem that gives these texts under these headings. */
const answering = (texts: Record<string, string[]>, SMILES = 'C'): Fetch => (async (url: string) => {
  const heading = decodeURIComponent(/heading=([^&]+)/.exec(url)?.[1] ?? '');
  const body = /\/property\//.test(url) ? { PropertyTable: { Properties: [{ CID: 1, Title: 'Example', SMILES }] } }
    : texts[heading] ? { Record: { Section: [{ TOCHeading: heading, Information: texts[heading].map((String) => ({ Value: { StringWithMarkup: [{ String }] } })) }] } } : null;
  return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
}) as unknown as Fetch;

const compound = (texts: Record<string, string[]>, smiles = 'C') => pubchemCompound(1, answering(texts, smiles), smiles);
const bench = async (texts: Record<string, string[]>, smiles = 'C') => benchValues({ smiles } as Parameters<typeof benchValues>[0], await compound(texts, smiles));
const field = async (texts: Record<string, string[]>, name: string, smiles = 'C') => (await pubchemCard({ cid: 1 }, true, answering(texts, smiles)))?.fields[name];

const VACUUM = ['60 °C at 5 mm Hg', '70 °C at 10 mm Hg', '80 °C at 15 mm Hg'];

describe('boiling points from PubChem', () => {
  it('a solution at normal pressure does not push out the pure compound’s value', async () => {
    const texts = { 'Boiling Point': [...VACUUM, '200 °C', SOLUTION] };
    expect((await compound(texts)).boilingPoint).toEqual(['200 °C', VACUUM[0], VACUUM[1]]);
    expect((await bench(texts)).bp).toEqual({ v: 200, measured: true });
    expect(await field(texts, 'Boiling point')).toBe('200 °C');
  });
  it('nor do solutions listed first', async () => {
    const texts = { 'Boiling Point': [SOLUTION, '50% solution: 105 °C', '105 °C /30% aqueous solution/', '200 °C'] };
    expect((await compound(texts)).boilingPoint).toEqual(['200 °C', SOLUTION, '50% solution: 105 °C']);
    expect((await bench(texts)).bp).toEqual({ v: 200, measured: true });
  });
  it('a text that gives both is chosen by the compound’s own part and shown whole', async () => {
    const both = `70 °C at 10 mm Hg; ${SOLUTION}`, texts = { 'Boiling Point': [both, '71 °C at 10 mm Hg', '72 °C at 10 mm Hg', '200 °C'] };
    expect((await compound(texts)).boilingPoint).toEqual(['200 °C', both, '71 °C at 10 mm Hg']);
    const pure = `200 °C; ${SOLUTION}`;
    expect(await field({ 'Boiling Point': [VACUUM[0], pure] }, 'Boiling point')).toBe(pure);
  });
  it('a solution’s is still listed when there is no other, and never read or shown as the compound’s', async () => {
    const texts = { 'Boiling Point': [SOLUTION] };
    expect((await compound(texts)).boilingPoint).toEqual([SOLUTION]);
    expect((await bench(texts)).bp).toBeUndefined();
    expect(await field(texts, 'Boiling point')).toBeUndefined();
    // (on the Compound card of a sheet and in the Analysis panel alike)
    const solutions = { 'Melting Point': ['88% solution: 42 °C'], 'Boiling Point': [SOLUTION], Density: ['10% solution: 1.03 g/mL'] };
    const card = (await pubchemCard({ cid: 1 }, true, answering(solutions)))!;
    expect(cardFields(card).map(([k]) => k).filter((k) => /point|Density/.test(k))).toEqual([]);
    const html = pubchemHtml({ kind: 'found', c: await compound({ ...solutions, Density: ['0.98 g/mL', ...solutions.Density] }) }, 0);
    expect([...html.matchAll(/<th>([^<]*)<\/th><td>([^<]*)/g)].map((m) => [m[1], m[2]]).filter(([k]) => /point|Density/.test(k))).toEqual([
      ['Melting point (solution)', '88% solution: 42 °C'], ['Boiling point (solution)', SOLUTION], ['Density', '0.98 g/mL'], ['Density (solution)', '10% solution: 1.03 g/mL']]);
    expect((await compound({ 'Boiling Point': [] })).boilingPoint).toEqual([]);
  });
  it('a solution’s is told by its strength alone, and only in the list it is in', async () => {
    const got = await compound({ 'Melting Point': ['-15 °C (37% in water)', '100 °C'], 'Boiling Point': ['100 °C'], Density: ['1.11 g/mL (40 wt. % in H2O)', '1.08 (37% aq)', '1.09 g/mL (1 M solution)'] }, '[Na+].[Cl-]');
    expect(got.ofSolution).toEqual({ meltingPoint: ['-15 °C (37% in water)'], boilingPoint: ['100 °C'], density: got.density });
    expect(got.density).toHaveLength(3);
  });
  it('a density’s strength is told after the value too, and a grade is the compound itself', async () => {
    for (const Density of [['1.23 for 70% solution', '1.07 g/mL, 10% aq.', '1.23 for 70 wt% solution'], ['1.18 for 37% HCl', '1 at 68 °F for 60% slurry'], ['1.23 for 70 percent solution', '1.23 for 70%', '1.23 for solution of 70%'], ['1.18 g/mL at 20 °C and 1 atm for 37% HCl', '1.53 g/mL at 20 and 25 °C for 50% NaOH', '1.4 g/mL at 20 °C and 4 °C for 68%']]) {
      expect((await compound({ Density })).ofSolution?.density).toEqual(Density);
    }
    expect(await field({ Density: ['1.23 for 70%'] }, 'Density')).toBeUndefined();
    expect((await compound({ Density: ['1.23 g/mL for 90% technical grade'] })).ofSolution).toBeUndefined();
  });
  it('a density for a grade, an isomer or beside a solution’s is the compound’s own', async () => {
    for (const Density of [['1.84 g/mL for 98% H2SO4', '1.23 g/mL for 90% technical grade', '1.23 g/mL for 90% commercial product'], ['0.95 g/mL for 92%', '0.98 g/mL (pure) and 1.23 g/mL for 70%', '1.23 g/mL for solution of 100 wt%'], ['1.23 g/mL for 80%, cis isomer', '1.23 g/mL for 90%, technical grade'], ['0.98 g/mL for 90% material', '1.23 g/mL for 80% cis']]) expect((await compound({ Density })).ofSolution, Density[0]).toBeUndefined();
    expect((await bench({ Density: ['0.98 g/mL for 90% material'] })).density?.v).toBe(0.98);
    const own = { Density: ['0.98 g/mL (99%); 1.07 for a 10% solution'] };
    expect((await compound(own)).ofSolution).toBeUndefined();
    expect(await field(own, 'Density')).toBe(own.Density[0]);
  });
  it('a salt’s own is not pushed out by its solution’s water', async () => {
    // sodium chloride boils at 1465 °C (CRC Handbook of Chemistry and Physics, Physical Constants of Inorganic Compounds); the others are made up
    const salt = '[Na+].[Cl-]', texts = { 'Boiling Point': ['900 °C at 5 mm Hg', '950 °C at 10 mm Hg', '1465 °C', '108 °C at 760 mm Hg'] };
    expect((await bench(texts, salt)).bp).toEqual({ v: 1465, measured: true });
    expect(await field(texts, 'Boiling point', salt)).toBe('1465 °C');
  });
});

describe('the other values from PubChem', () => {
  it('melting point', async () => {
    const texts = { 'Melting Point': ['88% solution: 42 °C', '70% solution: 30 °C', '50% solution: 20 °C', '35 °C'] };
    expect((await compound(texts)).meltingPoint[0]).toBe('35 °C');
    expect((await bench(texts)).mp).toEqual({ v: 35, measured: true });
    expect(await field(texts, 'Melting point')).toBe('35 °C');
  });
  it('density, vapor pressure, flash point and refractive index', async () => {
    const texts = {
      Density: ['10% solution: 1.03 g/mL', '20% solution: 1.07 g/mL', '30% solution: 1.11 g/mL', '0.98 g/mL'],
      'Vapor Pressure': ['3 mm Hg at 25 °C /30% aqueous solution/', '4 mm Hg at 25 °C /20% aqueous solution/', '5 mm Hg at 25 °C /10% aqueous solution/', '9 kPa at 25 °C'],
      'Flash Point': ['50 °C /30% aqueous solution/', '55 °C /20% aqueous solution/', '60 °C /10% aqueous solution/', '40 °C'],
      'Refractive Index': ['Index of refraction not given', 'High', 'See the source', '1.4567 at 20 °C'],
    };
    const got = await bench(texts);
    expect([got.density?.v, got.vp?.v, got.flash?.v, got.ri?.v]).toEqual([0.98, 9, 40, 1.4567]);
    expect((await compound(texts)).density).toEqual(['0.98 g/mL', texts.Density[0], texts.Density[1]]);
    expect(await field(texts, 'Density')).toBe('0.98 g/mL');
  });
  it('a density no text gives as the compound’s own is listed in PubChem’s order', async () => {
    const texts = { Density: ['Less dense than water', '10% solution: 1.03 g/mL'] };
    expect((await compound(texts)).density).toEqual(texts.Density);
  });
});

it('a refractive index of a solution is not the compound’s own', () => {
  // (no source needed: made-up texts, only which of them is read is tested)
  for (const t of ['1.3442 at 20 °C (10% solution)', '1.3442 at 20 °C, 10% solution', '1.3442 /10% aqueous solution/']) {
    expect(readRefractiveIndex([t]), t).toBeNull();
    expect(readRefractiveIndex([t, '1.5095 at 20 °C/D']), t).toBe(1.5095);
  }
  expect(readRefractiveIndex(['1.5095 (100% solution)'])).toBe(1.5095);
});
