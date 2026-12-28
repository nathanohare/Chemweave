// @vitest-environment jsdom
// Boiling and melting points, densities, HRMS tables, er and dr read from text, and what a racemate or meso compound is looked up by.
//
// (no source needed: the temperatures, masses, ratios and yields are made up for the readers, which copy what is printed; an
// estimate at 1 atm is compared with the one of the same measurement written plainly)
import { beforeAll, describe, expect, it } from 'vitest';
import { ask } from '../src/cli/engine';
import { readDensity, readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { addLookups, lookupOf } from '../src/chem/lookup-smiles';
import { drawnOutMolfile } from '../src/chem/molfile';
import { densityCell, tempCell } from '../src/kb/compounds';
import { Doc } from '../src/model';
import { compileSi } from '../src/si/compile-doc';
import { wordTable } from '../src/si/ms-read';
import { readTableText } from '../src/si/ms-reports';
import { editRecord } from '../src/si/picture-edit';
import { newCompound, parseData } from '../src/si/si-import';
import { modalWindows, openProject } from './review-batch06-helpers';

beforeAll(modalWindows);

/** A boiling point as the Physical Constants table and the Analysis panel have it, whole degrees, "est" for one estimated at 1 atm. */
const bp = (t: string): string[] => {
  const c = tempCell(t, 'bp'), p = readBoilingPoint([t]);
  return [`${c?.value ?? '-'}${c?.estimate ? ' est' : ''}`, p ? `${Math.round(p.c)}${p.estimate ? ' est' : ''}` : '-'];
};
/** A melting point as both have it. */
const mp = (t: string): string[] => [String(tempCell(t, 'mp')?.value ?? '-'), String(readMeltingPoint([t])?.c ?? '-')];
const both = (v: string): string[] => [v, v];

describe('boiling points', () => {
  it('what it was recrystallized from is no solution', () => {
    for (const t of ['120 °C (from 50% aq. EtOH)', '120 °C (from Et3N)', '120 °C (3M, 1995)', '120 °C (50% in ethanol)']) expect(mp(t), t).toEqual(both('120'));
  });
  it('a length after one is no pressure', () => {
    for (const t of ['100 °C, 5 micron filter', '100 °C (0.5 micron membrane)']) expect(bp(t), t).toEqual(both('100'));
    expect(bp('100 °C at 50 microns')).toEqual(both('-'));
    for (const t of ['capillary 3 mm, 100 °C', 'column 10 mm, 100 °C', 'capillary 3 mm: 100 °C']) expect(bp(t), t).toEqual(both('100'));
    for (const t of ['10 mm: 100 °C', 'bp 10 mm, 100 °C', 'b.p. (10 mm) 100 °C', 'boiling point 10 mm, 100 °C', 'pressure 10 mm, 100 °C', 'at 10 mm, 100 °C']) expect(bp(t), t).toEqual(bp('100 °C at 10 mm Hg'));
    for (const t of ['100 °C (capillary 3 mm)', '100 °C, capillary 3 mm']) expect(bp(t).join(), t).not.toContain('est');
  });
  it('a pressure after "under", with the word pressure, or as a range with decimals', () => {
    const plain = bp('100 °C at 10 mm Hg');
    expect(plain[0]).toMatch(/est$/);
    for (const t of ['100 °C under 10 mm Hg pressure', 'under 10 mm Hg pressure, 100 °C', 'under 10 mm Hg pressure: 100 °C', 'bp10-15.5 100 °C', 'Under 10 mm pressure: 100 °C', '10 mm pressure, 100 °C', '100 °C at 10 mm pressure']) expect(bp(t), t).toEqual(plain);
  });
  it('a gauge pressure or one with raised digits before one is not passed over', () => {
    for (const t of ['10 psig: 120 °C', 'at 10 barg: 120 °C', '120 °C at 1 atm gauge', '120 °C under 760 mm Hg gauge pressure', 'at 10 psig, 120 °C', 'at 10 psi gauge: 120 °C', 'at 1.0x10⁻³ mm Hg: 120 °C', '10⁻³ mm Hg: 120 °C', 'at 1.0×10-3 mm Hg: 120 °C', '10⁻² psi: 120 °C', '10⁻² in. Hg: 120 °C', '10⁰ barg: 120 °C', '10¹ psig: 120 °C', '10² µm Hg: 120 °C']) expect(bp(t), t).toEqual(both('-'));
    // (1 atm = 101325 Pa: NIST SP 811, appendix B.8)
    for (const t of ['760 mm Hg: 120 °C', '1.013×10⁵ Pa: 120 °C', '10⁵ Pa, 120 °C', '1.013×10^5 Pa: 120 °C', 'At 1.013x10+5 Pa: 120 °C', '100 °C at 10⁻² mm Hg, 120 °C at atmospheric pressure', '10⁵ Pa: 120 °C; 50 °C at 10 mm Hg']) expect(bp(t), t).toEqual(both('120'));
  });
  it('a comma or a point straight before the pressure does not hide it', () => {
    for (const t of ['Vigreux column,10 mm Hg: 120 °C', 'b.p.10 mm Hg: 120 °C']) expect(bp(t), t).toEqual(bp('10 mm Hg: 120 °C'));
    for (const t of ['.5 mm Hg: 120 °C', 'at -10 mm Hg: 120 °C']) expect(bp(t)[0], t).not.toBe('120');
  });
  it('"bp: decomposes at" is no boiling point beside one under vacuum', () => {
    for (const t of ['bp: decomposes at 250 °C; 100 °C at 10 mm Hg', '482 °F (250 °C) decomposes; 119 °C at 10 mm Hg']) expect(bp(t), t).toEqual(both('-'));
    for (const t of ['bp: decomposes at 250 °C', 'bp: 250 °C (decomposes)']) expect(bp(t), t).toEqual(both('250'));
  });
  it('is not carried to 1 atm where the source denies decomposition only for some conditions', () => {
    for (const t of ['120 °C at 10 mm Hg; no decomposition below −10 °C', '120 °C at 10 mm Hg. Does not decompose during distillation at 10 mm Hg', '120 °C at 10 mm Hg; no decomposition from 100 to 150 °C', '120 °C at 10 mm Hg; no decomposition or sublimation below 150 °C']) expect(bp(t), t).toEqual(both('-'));
    expect(bp('120 °C at 10 mm Hg; does not decompose')[0]).toMatch(/est$/);
  });
});

describe('melting points', () => {
  it('a range or a list a source denies is no melting point', () => {
    for (const t of ['No decomposition from 100 °C to 150 °C', 'No decomposition or sublimation below 200 °C', 'does not melt or decompose below 300 °C', 'does not melt, sublime or decompose below 300 °C', 'does not melt below 300 °C', 'no decomposition between 100 and 300 °C', 'No decomposition or melting below 200 °C', 'no melting below 200 °C', 'Does not melt when heated to 300 °C', 'does not melt readily below 300 °C']) expect(mp(t), t).toEqual(both('-'));
    expect(mp('does not melt or decompose at 300 °C; melts at 350 °C')).toEqual(both('350'));
    for (const t of ['does not melt, decomposes at 250 °C', 'Decomposes from 250 °C', 'Decomposes without melting at 250 °C (482 °F)', 'melts without decomposition at 250 °C']) expect(mp(t), t).toEqual(both('250'));
  });
  it('one it decomposes at after one it is stable to, a decimal after "dec.", and a later temperature of something else', () => {
    expect(readMeltingPoint(['Stable to 150 °C, 200 °C (dec.)'])).toEqual({ c: 200, how: 'decomposes' });
    expect(readBoilingPoint(['120 °C at 10 mm Hg; dec. 1000.5 °C'])).toBeNull();
    expect(readMeltingPoint(['Does not melt but chars at 250 °C'])?.c).toBe(250);
    expect(mp('Decomposes at 250 °C; ca. 25 °C (density 1.2)')).toEqual(both('250'));
    for (const t of ['Decomposes above 250 °C; ca. 120 °C (anhydrous)', 'Decomposes above 250 °C; ca. 120 °C (from EtOH)']) expect(mp(t), t).toEqual(['~120', '120']);
  });
});

describe('densities', () => {
  it('a gas’s against hydrogen or steam, and the 1 it is compared with, are not the compound’s', () => {
    for (const t of ['(H2, 0 °C = 1): 2.5', '(hydrogen, 0 °C = 1): 2.5', '(water (g) = 1): 0.6', '(water (steam) = 1): 0.6', '(steam = 1): 0.6', '(nitrogen = 1): 1.5', '(steam, 100 °C = 1): 0.6', '(N₂, 0 °C = 1): 1.5', '(oxygen, 0 °C = 1): 1.5', '(water (g) = 1, 100 °C): 0.6']) expect([densityCell(t)?.value, readDensity([t])], t).toEqual([null, null]);
  });
  it('against water, with the temperature after the 1 or "(liquid)" after the word density', () => {
    for (const t of ['(water = 1, 20 °C): 0.98', 'Density (liquid) (H₂O, 4 °C = 1): 0.98', 'Density (liquid) (water = 1): 0.98', 'Density (liquid): 0.98', 'Density (liquid, 20 °C) (water = 1): 0.98']) expect([densityCell(t)?.value, readDensity([t])], t).toEqual([0.98, 0.98]);
    for (const t of ['water (liquid) = 0.997 g/cm3', 'Specific gravity relative to water (liquid) = 0.98']) expect(densityCell(t)?.value, t).toBeCloseTo(0.99, 1);
    expect(readDensity(['Density (gas) (water = 1): 0.98'])).toBeNull();
    // (what else stands after "liquid" says what the number is)
    for (const t of ['Density (liquid, g/L): 1.25', 'Density (solid, bulk): 0.5', 'Density (liquid, 10% aq.): 1.07']) expect(readDensity([t]), t).toBeNull();
    for (const t of ['Density (liquid, 20 °C): 1.07 (10% aq.)', '1.07 (10% aq.)', '1.07 g/mL (10 wt% in water)', '1.07 at 20 °C (5% w/v)', '1.07 (aqueous solution, 10%)', '1.07 (aq., 10%)', '1.07 [10% aq.]', '1.07 (10 per cent aq)', '1.07 (in water, 10%)', '1.07 (1 M solution)', '1.07 (1.5 M)', '1.07 (saturated aqueous)', '1.07 (aq.)', '1.07 for a 10% solution', '1.07 g/mL, 10% aq.']) expect([densityCell(t)?.value ?? null, readDensity([t])], t).toEqual([null, null]);
    for (const t of ['1.07 (98% w/w)', '1.07 g/mL (99%)', '1.07 (100% in water)', '1.07 (water = 1)', '1.07 (99% purity)', '1.07, 100% solution', '1.07 (3M, 1995)']) expect([densityCell(t)?.value, readDensity([t])], t).toEqual([1.07, 1.07]);
    for (const t of ['Density (liquid, at 20 °C): 0.98', 'Density (liquid, 20/4 °C): 0.98', 'Density (liquid, 293 K): 0.98']) expect(readDensity([t]), t).toBe(0.98);
  });
});

const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
async function lookupKey(doc: Doc): Promise<{ smiles: string; lookup: string }> {
  const m = drawnOutMolfile(doc, [...doc.atoms.keys()], {}, []), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
  await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], analyze);
  return { smiles: r.smiles, lookup: lookupOf(r) };
}
/** 2,3-Butanediol as a zigzag with one OH up and one down, `x` to the right, and a label under it. */
function butanediol(x: number, label: string, second: 'wedge' | 'hash' = 'hash'): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    const [a, b, c, d] = [[0, 7.2], [12.5, 0], [25, 7.2], [37.5, 0]].map(([dx, y]) => doc.addAtom(x + dx, y).id);
    doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1);
    doc.addBond(b, doc.addAtom(x + 12.5, -14.4, 8).id, 1, 'wedge');
    doc.addBond(c, doc.addAtom(x + 25, 21.6, 8).id, 1, second);
    doc.addCaption({ x: x + 18, y: 50, runs: [{ text: label }], justify: 'center' });
  });
  return doc;
}

describe('PubChem lookups', () => {
  it('a tolerance under a structure doesn’t say that it is racemic', async () => {
    for (const label of ['± 5%', '±0.5', '± 0.02 g', '± 5 °C', '± 10 mol%', '± 2 equiv']) expect((await lookupKey(butanediol(0, label, 'wedge'))).lookup, label).not.toContain('|');
    for (const label of ['(±)-3', '±-3', '±3a', '±3g']) expect((await lookupKey(butanediol(0, label, 'wedge'))).lookup, label).toContain('|&1:');
  }, 60_000);
  it('a meso compound far to the right on the canvas is itself', async () => {
    // (a meso compound is achiral: IUPAC Gold Book, "meso-compound"; the zigzag has an inversion center. A V2000 file's x has
    // ten columns, four of them decimals: CTfile Formats, atom block)
    const k = await lookupKey(butanediol(150_000, 'rac-3'));
    expect(k.smiles).toContain('@');
    expect(k.lookup).toBe(k.smiles);
  }, 60_000);
});

describe('HRMS tables', () => {
  it('"m/z found Calc. m/z" with single spaces has two columns', () => {
    const masses = (text: string): unknown => { const r = readTableText(text); return [[...r.measured], r.calculated]; };
    // (no source needed: the masses are made up, and only read out of the table as written)
    for (const t of ['m/z found Calc. m/z\n285.0760 285.0757', 'Calc. m/z m/z found\n285.0757 285.0760', 'm/z found Calc. m/z ppm\n285.0760 285.0757 1.0']) expect(masses(t), t).toEqual([[285.076], [285.0757]]);
  });
});

describe('Manuscript Check: Word tables', () => {
  const fields = (rows: string[][]): unknown => wordTable(rows)!.rows.map((r) => r.fields);
  it('group names under the titles are no row of results', () => {
    expect(fields([['Entry', 'Yield', 'Yield'], ['', 'Isolated', 'NMR'], ['1', '80%', '90%']])).toEqual([{ entry: '1', yield: '80', yield_nmr: '90' }]);
    expect(fields([['Entry', 'Yield', 'Yield', 'ee'], ['', 'Isolated', 'NMR', '(HPLC)'], ['1', '80%', '90%', '95']])).toEqual([{ entry: '1', yield: '80', yield_nmr: '90', ee: '95' }]);
    expect(fields([['Entry', 'Yield', 'Yield'], ['', 'Complex A', 'Complex B'], ['1', '80%', '90%']])).toEqual([{ entry: '1' }]);
    // (one Yield across both columns, names that are yields themselves, and names that start with a number)
    for (const t of [[['Entry', 'Yield', ''], ['Entry', 'Isolated', 'NMR']], [['Entry', 'Yield', 'Yield'], ['', 'Isolated yield', 'NMR yield']]]) expect(fields([...t, ['1', '80%', '90%']])).toEqual([{ entry: '1', yield: '80', yield_nmr: '90' }]);
    expect(fields([['Entry', 'Yield', 'Yield'], ['', '24 h', '48 h'], ['1', '80%', '90%']])).toEqual([{ entry: '1' }]);
    expect(fields([['Entry', 'Yield', 'Yield'], ['', '70%', '75%a'], ['1', '80%', '90%']])).toHaveLength(2);
    // (a cell merged down repeats its title)
    expect(fields([['Entry', 'Yield', 'Yield'], ['Entry', 'Isolated', 'NMR'], ['1', '80%', '90%']])).toEqual([{ entry: '1', yield: '80', yield_nmr: '90' }]);
    expect(fields([['Entry', 'Yield', 'ee'], ['', 'trace', 'n.d.'], ['1', '80', '90']])).toHaveLength(2);
  });
  it('halves whose results differ have rows of their own', () => {
    expect(fields([['Product', 'Yield', 'ee', 'Product', 'Conversion', 'dr'], ['3a', '90', '95', '3d', '70', '10:1']])).toEqual([{ product_id: '3a', yield: '90', ee: '95' }, { product_id: '3d', conversion: '70', dr: '10:1' }]);
  });
  it('the er of "Before" is not kept beside the ee of "After"', () => {
    expect(fields([['', 'Before', 'After'], ['Entry', 'ee / er', 'ee / er'], ['1', '90:10', '97%']])).toEqual([{ entry: '1', ee: '97' }]);
    expect(fields([['', 'Before', '', 'After', ''], ['Entry', 'ee', 'er', 'ee', 'er'], ['1', '80%', '90:10', '94%', '']])).toEqual([{ entry: '1', ee: '94' }]);
    // (titles that differ)
    expect(fields([['', 'Before', 'After'], ['Entry', 'ee', 'er'], ['1', '80%', '97:3']])).toEqual([{ entry: '1', er: '97:3' }]);
    expect(fields([['', 'Before', 'After'], ['Entry', 'er', 'ee'], ['1', '90:10', '97%']])).toEqual([{ entry: '1', ee: '97' }]);
    expect(fields([['', 'Before', 'After'], ['Entry', 'ee', 'ee'], ['1', '80%', '']])).toEqual([{ entry: '1', ee: '80' }]);
    // ("—" and the like after it give nothing to go by)
    for (const none of ['—', 'n.d.', 'trace']) expect(fields([['', 'Before', 'After'], ['Entry', 'er', 'ee'], ['1', '90:10', none]]), none).toMatchObject([{ er: '90:10' }]);
    expect(fields([['', 'Before', 'After'], ['Entry', 'er', 'ee'], ['1', '90:10', 'rac']])).not.toMatchObject([{ er: '90:10' }]);
  });
  it('"80%" and "80" in two groups are one yield', () => {
    expect(fields([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'Yield', 'Yield'], ['1', '80%', '80']])).toEqual([{ entry: '1', yield: '80' }]);
    expect(fields([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'Yield', 'Yield'], ['1', '80%', '85']])).toEqual([{ entry: '1' }]);
    expect(fields([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'ee', 'ee'], ['1', '94 (97:3 er)', '94 (99:1 er)']])).toEqual([{ entry: '1', ee: '94' }]);
    expect(fields([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'ee', 'ee'], ['1', '94% (R)', '94% (S)']])).toEqual([{ entry: '1' }]);
  });
});

describe('Import SI: er, dr and ee', () => {
  const read = (t: string) => { const c = newCompound('1a', 'x'); parseData(t, c); return { ee: c.values.ee?.value, dr: c.values.dr?.value, method: c.values.dr?.method, left: c.unrecognised }; };
  it('another material’s, or one before recrystallization, is not the compound’s', () => {
    expect(read('White solid (45 mg, 90%, 10:1 dr starting material).')).toMatchObject({ dr: undefined, left: ['10:1 dr starting material'] });
    expect(read('94% ee before recrystallization, 99% ee after.')).toMatchObject({ ee: '99% ee' });
    const one = read('94% ee before recrystallization.');
    expect(one.ee).toBeUndefined();
    expect(one.left.join(' ')).toContain('94% ee before recrystallization');
    for (const t of ['99% ee (from 94% ee starting material).', '99% ee (starting material 95% ee).', '99% ee (before recrystallization: 94% ee).', '80% ee before recrystallization and 99% ee after.', 'White solid (45 mg, 90%, 99% ee (starting material, 95% ee)).']) expect(read(t).ee, t).toBe('99% ee');
    expect(read('99% ee, 10:1 dr (starting material).')).toMatchObject({ ee: '99% ee', dr: undefined });
    expect(read('94% ee of starting material was recovered.').ee).toBeUndefined();
    // (a dr of its own after it is the one saved)
    for (const t of ['White solid (45 mg, 90%). dr 6:1 before recrystallization, dr 10:1 after.', '97:3 er. dr 6:1 (starting material), dr 10:1.']) {
      const one = read(t);
      expect(one.dr, t).toBe('10:1');
      expect(one.left.join(' '), t).toContain('6:1');
    }
    expect(read('White solid (45 mg, 90%). 90 to 10 ER.').ee).toBe('90:10 er');
    // (listed as it is printed, "to" and all)
    for (const t of ['97 to 3 er before recrystallization', 'er 97 to 3 before recrystallization']) expect(read(`White solid (45 mg, 90%). 99% ee, ${t}.`).left.join(' '), t).toContain(t);
    for (const t of ['er (97 to 3) before recrystallization', '(97 to 3) er before recrystallization', 'er (HPLC) 97 to 3 before recrystallization', 'er of 97 to 3 before recrystallization', '97 to 3 er (from 90 to 10 er alcohol)'])
      expect(read(`White solid (45 mg, 90%). 99% ee, ${t}.`).left.join(' '), t).toContain(t);
    // (only the alcohol's: its own er was read)
    expect(read('Yellow oil (45 mg, 90%, 97 to 3 er (from 90 to 10 er alcohol)).')).toMatchObject({ ee: '97:3 er', left: ['from 90 to 10 er alcohol'] });
    for (const t of ['er: (97 to 3) before recrystallization', 'er (97 to 3; HPLC) before recrystallization']) expect(read(`94% ee, ${t}.`).left.join(' '), t).toContain(t);
    expect(read('88 to 12 er, er (97:3, HPLC).').left.join(' ')).toContain('88 to 12 er, er (97:3, HPLC)');
    expect(read('White solid (45 mg, 90%, 10:1 dr (starting material recovered)).').dr).toBe('10:1');
  });
  it('"97 to 3 er", "DR." at a sentence’s end and "E.R. (S/R = 3:97)" are read', () => {
    expect(read('White solid (45 mg, 90%). 97 to 3 er.')).toMatchObject({ ee: '97:3 er', left: [] });
    for (const t of ['er (97 to 3)', 'er (HPLC) 97 to 3', 'er of 97 to 3', '(97 to 3) er', '( 97 to 3 ) er', 'er = 97 to 3', 'er (97 to 3, HPLC)']) expect(read(`White solid (45 mg, 90%). ${t}.`).ee, t).toBe('97:3 er');
    expect(read('White solid (45 mg, 90%). 10:1 DR.')).toMatchObject({ dr: '10:1', left: [] });
    // (with which way round it is, so that the 97 is the R)
    expect(read('White solid (45 mg, 90%). E.R. (S/R = 97 to 3).')).toMatchObject({ ee: '97:3 er (S/R)', left: [] });
    expect(read('White solid (45 mg, 90%). E.R. (S/R = 3:97).')).toMatchObject({ ee: '3:97 er (S/R)', left: [] });
  });
  it('a percentage of ee or de is no eluent', () => {
    const eluent = (t: string): unknown => { const c = newCompound('1a', 'x'); parseData(t, c); return c.values.ee?.eluent; };
    for (const t of ['99% ee, er (97:3) before recrystallization.', '97:3 er, 99% de.', '99% ee.']) expect(eluent(t), t).toBeUndefined();
    expect(eluent('99% ee, 10% iPrOH/hexanes, 1.0 mL/min.')).toBe('10% iPrOH/hexanes');
  });
  it('a dr of before in a later sentence is listed, and the brackets of a method stay whole', () => {
    expect(read('97:3 er (HPLC). The major isomer had 10:1 dr before recrystallization.')).toMatchObject({ ee: '97:3 er', dr: undefined, left: ['10:1 dr before recrystallization'] });
    expect(read('White solid (45 mg, 90%, 10:1 dr (NMR, 6:1 dr before recrystallization)).')).toMatchObject({ dr: '10:1', method: 'NMR', left: ['6:1 dr before recrystallization'] });
  });
});

describe('Compile: a cropped picture whose file ends too soon', () => {
  it('is named as its file is, not as the picture made of it', async () => {
    const be = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const chunk = (type: string, data: number[]): number[] => [...be(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
    /** A 200 × 100 PNG's chunks (PNG 1.2, 3.2). */
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(200), ...be(100), 8, 6, 0, 0, 0]), ...chunk('IDAT', new Array(40).fill(1)), ...chunk('IEND', [])]);
    // (a photo's size, for the JPEG a cropped photo is kept as: ITU T.81, B.2.2)
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 100, 0, 200, 1, 1, 0x11, 0, 0xff, 0xd9]);
    const { p } = await openProject();
    await p.addTextFigure('general', png.slice(0, 60), 'png', { stem: 'plate' });
    const [key, entry] = Object.entries(await p.ownerFigures('general')).pop()!;
    await p.setFigureEntry('general', key, { ...entry as object, chemweave_picture: editRecord({ original: String((entry as { file: string }).file), rotate: 0, flip: false, crop: { l: 0.25, t: 0, r: 0, b: 0 } }) } as never);
    await p.writeFrontText('general', `Text.\n!figure{${key}} One`);
    const host = { drawingFiles: () => null, contentsOf: () => null, facts: async (m: string[]) => m.map(() => null), pdfPages: async () => null, editPicture: async () => ({ bytes: jpg, mime: 'image/jpeg' }) } as never;
    const said = (await compileSi(p, host)).notes.filter((n) => n.includes('is incomplete'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('.png is incomplete');
  });
});
