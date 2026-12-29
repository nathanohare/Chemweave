// @vitest-environment jsdom
//
// Boiling points, densities, er and dr, NMR lists, result tables and lock files: the last ways of writing them that were read
// wrong. (no source needed: every text, table and project is made here, and the values expected are the numbers written in it)

import { describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
/** Waits before a lock file is written or looked for, to change the tab meanwhile. */
const gate: { write: Promise<void> | null; read: Promise<void> | null } = { write: null, read: null };
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'read_binary_file') { await gate.read; const b = disk.get(args.path); if (!b) throw new Error('not found'); return b.slice().buffer; }
    if (cmd === 'write_lock_file') { if (disk.has(args.path)) throw new Error('there already'); disk.set(args.path, new TextEncoder().encode(args.contents)); await gate.write; return undefined; }
    if (cmd === 'remove_lock_file') { disk.delete(args.path); return undefined; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(args.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    throw new Error('unexpected ' + cmd);
  },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { lockPath, lockText } from '../src/keep/shared';
import { ask } from '../src/cli/engine';
import { drawnOutMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity } from '../src/chem/bench';
import { addLookups, lookupOf } from '../src/chem/lookup-smiles';
import { densityCell, tempCell } from '../src/kb/compounds';
import { isAcidity, isCited } from '../src/chem/nmr/frequency';
import { peaks } from '../src/si/nmr';
import { parsePeakReport } from '../src/chem/nmr/check';
import { newCompound, parseData } from '../src/si/si-import';
import { wordTable } from '../src/si/ms-read';
import type { Tab, Workspace } from '../src/workspace';

const boils = (s: string) => readBoilingPoint([s])?.c ?? null;
const cell = (s: string) => tempCell(s, 'bp')?.value ?? null;

describe('A boiling point', () => {
  it('at a reduced pressure is not carried to 1 atm where three changes are denied only up to a temperature', () => {
    for (const s of ['no decomposition, sublimation or explosion below 150 °C', 'no decomposition, melting, or boiling below 150 °C', 'does not decompose, melt or sublime below 150 °C']) {
      expect([s, boils(`100 °C at 10 mm Hg; ${s}`), cell(`100 °C at 10 mm Hg; ${s}`)]).toEqual([s, null, null]);
    }
    // (denied at any temperature, it is)
    expect(boils('100 °C at 10 mm Hg; does not decompose, melt or sublime')).toBeGreaterThan(200);
  });
  it('at a gauge pressure is not given, with a comma or "pressure" before "gauge" too', () => {
    for (const s of ['10 mm Hg, gauge: 120 °C', '100 °C at 10 mm Hg pressure gauge', '100 °C at 10 mm Hg, gauge', '100 °C at 10 mm Hg (pressure gauge)', '10 mm Hg (gauge pressure): 100 °C', '10 mm Hg (pressure gauge): 100 °C', '10 mm Hg, pressure gauge: 100 °C', '100 °C at 10 mm Hg, g', '10 mm Hg, g: 120 °C', '100 °C at 10 mm Hg pressure (g)', '100 °C at 10 mm Hg (pressure) gauge']) expect([s, boils(s), cell(s)]).toEqual([s, null, null]);
    for (const s of ['100 °C at 10 [mm Hg], gauge', '100 °C (10 mm Hg), gauge', '100 °C at 10 [mm Hg] (gauge)']) expect([s, boils(s), cell(s)]).toEqual([s, null, null]);
    for (const s of ['100 °C at 10 [mm Hg]', '100 °C (10 mm Hg)']) expect([s, cell(s)]).toEqual([s, Math.round(boils('100 °C at 10 mm Hg')!)]);
  });
  it('with a length in mm beside it is read', () => {
    for (const s of ['100 °C, 5 mm plate', '100 °C, 3 mm capillary', '100 °C (3 mm tube)', '100 °C (capillary 3 mm)', '100 °C (i.d. 3 mm)']) expect([s, boils(s), cell(s)]).toEqual([s, 100, 100]);
    for (const s of ['100 °C (3 mm, capillary)', '100 °C (3 mm, i.d.)']) expect([s, boils(s), cell(s)]).toEqual([s, 100, 100]);
    expect([boils('100 °C (10 mm, short path)'), boils('100 °C (10 mm)')]).not.toContain(100);
    // (a bare "mm" with other words after it is a vacuum's)
    for (const s of ['100 °C at 5 mm with decomposition', '100 °C/0.1 mm Kugelrohr', '100 °C, 10 mm vac.', '100 °C, 15 mm water aspirator', '100 °C (short path 0.1 mm)', 'bp 100 °C (Vigreux column 10 mm)']) expect([s, boils(s), cell(s)]).toEqual([s, null, null]);
  });
  it('with its pressure after a comma, or a range of them, is estimated in the Physical Constants table as in the Analysis panel', () => {
    for (const s of ['100 °C, 5 mm pressure', '100 °C, 10 mm pressure', '100 °C, 10 mm Hg', 'bp 100 °C, 10 mm Hg (212 °F)', 'bp 100 °C, 10 mm Hg, 212 °F', '100 °C (212 °F), 10 mm Hg']) {
      expect(cell(s)).toBeGreaterThan(200);
      expect(cell(s)).toBe(Math.round(boils(s)!));
    }
    // (one that is the next temperature's is not this one's)
    expect(cell('100 °C, 10 mm Hg: 120 °C')).not.toBe(cell('100 °C, 10 mm Hg'));
    expect(boils('bp 100 °C, 10 mm Hg: 120 °C')).toBe(100);
    expect(boils('100 °C at 10 mm Hg, 5 mm Hg: 90 °C')).toBeCloseTo(boils('100 °C at 10 mm Hg')!, 5);
    expect(boils('118 °C at 10 mm Hg: colorless liquid')).toBeCloseTo(boils('118 °C at 10 mm Hg')!, 5);
    // (nor a vapor pressure's)
    for (const v of ['bp 78 °C, 44 mm Hg (vapor pressure)', 'bp 78 °C, 44 mm Hg vapor pressure', 'bp 78 °C, 44 mm Hg, vapor pressure']) expect([v, boils(v), cell(v)]).toEqual([v, 78, null]);
    expect(cell('100 °C (212 °F), 44 mm Hg (vapor pressure)')).toBeNull();
    expect([boils('100 °C (212 °F), 10 mm Hg: 120 °C'), cell('100 °C (212 °F), 10 mm Hg: 120 °C')]).toEqual([100, 100]);
    // (a range of pressures is taken at its middle)
    for (const s of ['bp10-15.5 mm Hg 100 °C', '100 °C at 10-15.5 mm Hg']) expect([s, cell(s)]).toEqual([s, Math.round(boils(s)!)]);
    // (a range of temperatures goes with it end by end)
    expect(String(cell('100-102 °C at 10-15 mm Hg')).split('–')[0]).toBe(String(Math.round(boils('100 °C at 10 mm Hg')!)));
  });
  it('of a range joined by a minus sign is read', () => {
    expect(String(cell('−78− −75 °C'))).toBe('−78 to −75');
    expect(cell('12.5−14.5 °C')).toBe('12.5–14.5');
    // (nor is a minus that is the number's own, or a range joined by a hyphen)
    for (const [s, v] of [['bp 760 −33.3 °C', -33.3], ['bp760 −33.3 °C', -33.3], ['-12.5-10.5 °C', '−12.5 to 10.5']] as const) expect([s, cell(s)]).toEqual([s, v]);
    // (whether the second is below zero too can't be told)
    expect(tempCell('−12.5−10.5 °C', 'bp')).toEqual({ value: -12.5, note: '−12.5−10.5 °C' });
  });
});

describe('A tolerance under a structure', () => {
  it('in g, h, µL, eq. and other units does not make it a racemate', async () => {
    const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
    const lookup = async (label: string) => {
      const doc = new Doc();
      doc.bulk(() => {
        // (alanine, one enantiomer)
        const c = doc.addAtom(0, 0).id, acid = doc.addAtom(12.5, 7.2).id;
        doc.addBond(c, doc.addAtom(-12.5, 7.2).id, 1); doc.addBond(c, acid, 1);
        doc.addBond(acid, doc.addAtom(12.5, 21.6, 8).id, 2); doc.addBond(acid, doc.addAtom(25, 0, 8).id, 1);
        doc.addBond(c, doc.addAtom(0, -14.4, 7).id, 1, 'wedge');
        doc.addCaption({ x: 6, y: 42, runs: [{ text: label }], justify: 'center' });
      });
      const m = drawnOutMolfile(doc, [...doc.atoms.keys()], {}, []), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
      await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], analyze);
      return lookupOf(r);
    };
    for (const label of ['± 2 g', '± 2 eq.', '± 5 µg', '± 5 µL', '± 2 h', '± 1 K', '± 2 kg', '± 5 uL', '± 2 hr']) expect([label, (await lookup(label)).includes('|')]).toEqual([label, false]);
    for (const label of ['±-3', '± 3', '±3g', '±3kg', '±3nm', '(±)-3h']) expect([label, (await lookup(label)).includes('|')]).toEqual([label, true]);
  }, 60_000);
});

describe('A density', () => {
  it('labeled as the liquid\'s at two temperatures is read in the Lab Calculator', () => {
    for (const at of ['20 °C/4 °C', '20/4', '20 degree C', '20/4 °C', '20 °C', '20 °C/4.0 °C', '20 °C/15.6 °C', '20 °C, 1 atm']) expect([at, readDensity([`Density (liquid, ${at}) 0.98`])]).toEqual([at, 0.98]);
  });
  it('against another gas, or with a pressure beside the temperature, is not the compound\'s', () => {
    for (const s of ['(H2, 0 °C = 1, 1 atm): 2.5', '(NO2 = 1): 1.5', '(CO2 = 1): 1.5', '(Cl2 = 1): 1.5', '(He = 1): 7', '(H2 = 1, STP): 2.5', '(CO2, 0 °C, 1 atm = 1): 1.5', '1.5 (NO2 = 1)', '1.5, 20 °C (NO2 = 1)']) expect([s, densityCell(s)?.value ?? null]).toEqual([s, null]);
    // (nor in the Lab Calculator)
    for (const s of ['Specific gravity (NO2 = 1): 1.5', 'Relative density (CO2 = 1): 1.5', 'Relative density (H2 = 1): 1.0; (liquid): 0.98', '1.5 (NO2 = 1)', '1.5, 20 °C (NO2 = 1)', 'Density (1.5, NO2 = 1)']) expect([s, readDensity([s])]).not.toEqual([s, s.includes('H2') ? 1 : 1.5]);
    expect(readDensity(['Relative density (water = 1): 0.98'])).toBe(0.98);
    expect(readDensity(['Relative density (H2 = 1): 1.0; (liquid): 0.98'])).toBe(0.98);
    expect(densityCell('0.98, 20 °C (water = 1)')?.value).toBe(0.98);
    for (const [s, v] of [['(water = 1): 0.98', 0.98], ['Relative density of liquid ammonia (water = 1): 0.68', 0.68], ['ammonia (water = 1): 0.9', 0.9], ['Specific gravity (no unit, water = 1): 0.98', 0.98]] as const) expect([s, densityCell(s)?.value]).toEqual([s, v]);
  });
});

describe('An NMR list', () => {
  const acid = (s: string, n: string) => isAcidity(s, s.lastIndexOf(n));
  it('has no pH in brackets, second pH or numbered pKa among its shifts', () => {
    for (const [s, n] of [['pH (7.2)', '7.2'], ['(D2O, pH 7.4, 9.0)', '9.0'], ['pH 7.4, 9.0 buffers', '9.0'], ['pKa1 = 4.8', '4.8']]) expect([s, acid(s, n)]).toEqual([s, true]);
    for (const [s, n] of [['δ oH (7.45), mH (7.35), pH (7.20)', '7.20'], ['pH 7.4, 4.79 (s, 1H)', '4.79']]) expect([s, acid(s, n)]).toEqual([s, false]);
  });
  it('after "Product" starts with a shift where the next are equal to it or have decimals', () => {
    for (const s of ['Product 28, 21, 14.5', 'Product 28, 28, 14']) expect([s, isCited(s, 8)]).toEqual([s, false]);
    for (const s of ['Product 28, 171.4, 60', 'Product 28, 7.26, 3.80', 'Product 3, 4', 'See compound 28, 21, 14']) expect([s, isCited(s, s.search(/\d/))]).toEqual([s, true]);
  });
  // (Check NMR Data and the SI Project read a list alike)
  const shifts = (s: string) => {
    const check = parsePeakReport(s).lists.flatMap((l) => l.peaks.map((p) => p.value));
    expect([s, peaks(s).map((p) => p.shift)]).toEqual([s, check]);
    return check;
  };
  it('of whole numbers after "Product" is read as in the SI Project', () => {
    expect(shifts('13C NMR (101 MHz, CDCl3) Product 28, 21, 14.5')).toEqual([28, 21, 14.5]);
    expect(shifts('13C NMR (101 MHz, CDCl3) Product 28, 28, 14')).toEqual([28, 28, 14]);
    expect(shifts('13C NMR (101 MHz, CDCl3): δ 170.5. Product 45, 29.70, 22.65, 14.12')).toEqual([170.5, 45, 29.7, 22.65, 14.12]);
    expect(shifts('13C NMR (101 MHz, CDCl3): δ 170.5, 21.0. See compound 1.')).toEqual([170.5, 21]);
  });
  it('in a bracket before the frequency is not a literature value or a reference', () => {
    for (const s of ['δ 25.6, lit.', 'ext. std. δ 0.0', 'calibrated to CDCl3, δ 77.16', 'CDCl3, δ 77.16', 'internal standard: δ 0.0', 'DSS, δ 0.0', 'δ 77.16, CDCl3', 'δ 0.0, internal standard']) expect([s, shifts(`13C NMR (${s}) (101 MHz, CDCl3)`)]).toEqual([s, []]);
    expect(shifts('13C NMR (CDCl3, δ 25.6) (101 MHz)')).toEqual([25.6]);
    // (the solvent of that bracket is the report's)
    expect(parsePeakReport('13C NMR (CDCl3, δ 77.16) (101 MHz): δ 170.5, 21.0').lists[0].solvent).toBe('CDCl3');
    // (nor is a measured list with its standard named one)
    for (const s of ['δ 25.6, 14.1, TMS', 'δ 25.6, 14.1 ppm, TMS']) expect([s, shifts(`13C NMR (${s}) (101 MHz, CDCl3)`)]).toEqual([s, [25.6, 14.1]]);
    expect(shifts('13C NMR (D2O, DSS, δ 25.6, 14.1) (101 MHz)')).toEqual([25.6, 14.1]);
  });
  it('in a bracket before the frequency is read with a literature value or a delay after it', () => {
    for (const s of ['(δ 25.6) (101 MHz, CDCl3) (lit. 25.4)', '(δ 25.6) (101 MHz, CDCl3); lit. δ 25.4', '(δ 25.6) (101 MHz, CDCl3), d1 = 2.0 s', '(δ 25.6) (101 MHz, CDCl3), relaxation delay 2.0 s', '(δ 25.6) (101 MHz, CDCl3) (lit.[3] 25.4)', '(δ 25.6, lit. 25.4) (101 MHz, CDCl3)']) expect([s, shifts(`13C NMR ${s}`)]).toEqual([s, [25.6]]);
    for (const s of ['(δ 25.6) (101 MHz, CDCl3), DELAY 2.0 s', '(δ 25.6) (101 MHz, CDCl3), referenced to CDCl3 (77.16)', '(δ 25.6) (101 MHz, CDCl3), ref. δ 25.4']) expect([s, parsePeakReport(`13C NMR ${s}`).lists[0]?.peaks[0]?.value]).toEqual([s, 25.6]);
    // (a list after the standard is the measured one)
    for (const s of ['referenced to CDCl3 (77.16)', 'ref. CDCl3 77.16', 'referenced to residual solvent']) expect([s, shifts(`13C NMR (CDCl3, δ 77.16) (101 MHz), ${s}: δ 170.5, 21.0`)]).toEqual([s, [170.5, 21]]);
    expect(shifts('13C NMR (101 MHz, CDCl3) (lit. 77.0)')).toEqual([]);
  });
});

describe('Import SI', () => {
  const read = (s: string) => { const c = newCompound('1'); parseData(s, c); return { ee: c.values.ee, dr: c.values.dr?.value, left: c.unrecognised }; };
  const readDrOf = (s: string) => { const c = newCompound('1'); parseData(s, c); return c.values.dr; };
  it('keeps no column or solvent of an earlier ee with the final one', () => {
    expect(read('ee 90% before recrystallization, 97% ee after.')).toEqual({ ee: { value: '97% ee' }, dr: undefined, left: ['ee 90% before recrystallization'] });
    // (nor its conditions in a long bracket before or after "before recrystallization")
    const how = '(HPLC: Chiralpak AD-H, hexane/i-PrOH = 90/10, 1.0 mL/min, 254 nm)';
    for (const s of [`90% ee ${how} before recrystallization`, `90% ee before recrystallization ${how}`]) expect(read(`${s}, 99% ee after.`)).toEqual({ ee: { value: '99% ee' }, dr: undefined, left: [s] });
    expect(read('94% ee in starting material, 99% ee product.')).toEqual({ ee: { value: '99% ee' }, dr: undefined, left: ['94% ee in starting material'] });
    // (also with brackets in it)
    for (const how of ['(HPLC: Regis (S,S)-Whelk-O1, 10% i-PrOH/hexanes)', '(HPLC: tR (major) = 10.1 min, tR (minor) = 12.3 min)']) for (const s of [`90% ee before recrystallization ${how}`, `90% ee ${how} before recrystallization`]) expect(read(`${s}, 99% ee after.`)).toEqual({ ee: { value: '99% ee' }, dr: undefined, left: [s] });
    // (the final one's own are kept)
    expect(read('ee = 90% before recrystallization, 97% after (HPLC: Chiralpak IA, 10% i-PrOH/hexanes).').ee).toEqual({ value: '97% ee', method: 'HPLC', column: 'Chiralpak IA', eluent: '10% i-PrOH/hexanes' });
  });
  it('reads the final dr beside an earlier one at the start of a paragraph', () => {
    expect(read('6:1 dr before recrystallization, 10:1 dr after.')).toEqual({ ee: undefined, dr: '10:1', left: ['6:1 dr before recrystallization'] });
    expect(read('6:1 dr before recrystallization, 10:1 after.')).toEqual({ ee: undefined, dr: '10:1', left: ['6:1 dr before recrystallization'] });
    expect(readDrOf('6:1 dr before recrystallization, 10:1 dr after (NMR).')).toEqual({ value: '10:1', method: 'NMR' });
    expect(readDrOf('6:1 dr before recrystallization, 10:1 after (NMR).')).toEqual({ value: '10:1', method: 'NMR' });
  });
  it('reads the final er, ee or dr where only the earlier one has the label', () => {
    expect(read('er = 90:10 before recrystallization, 97:3 after.')).toEqual({ ee: { value: '97:3 er' }, dr: undefined, left: ['er = 90:10 before recrystallization'] });
    expect(read('ee 90% before recrystallization, 97% after.').ee?.value).toBe('97% ee');
    expect(read('dr = 6:1 before recrystallization, 10:1 after.')).toEqual({ ee: undefined, dr: '10:1', left: ['dr = 6:1 before recrystallization'] });
    expect(read('90:10 er before recrystallization, 97:3 after.').ee?.value).toBe('97:3 er');
    // (an arrow typed after it, and water in the conditions, whose last letters are no er)
    for (const arrow of ['->', '=>', '→']) expect(read(`er = 90:10 before recrystallization ${arrow} 97:3 after.`).ee?.value, arrow).toBe('97:3 er');
    expect(read('90% ee before recrystallization (HPLC: Chiralpak IA, acetonitrile/water 60:40), 99% ee after.').left).toEqual(['90% ee before recrystallization (HPLC: Chiralpak IA, acetonitrile/water 60:40)']);
    expect(read('ee (from 95% ee SM) => 99%').ee?.value ?? '').not.toMatch(/[>≥]/);
    // (a last value with two labels before it is not the first one's)
    expect(read('er = 90:10 before recrystallization, 6:1 dr before recrystallization, 10:1 after.').ee).toBeUndefined();
    // (nor of a label that comes after it)
    expect(read('6:1 dr before recrystallization, 10:1 after, from 2a (90:10 er).').ee).toBeUndefined();
    expect(read('er = 90:10 before recrystallization, 97 to 3 after.').ee?.value).toBe('97:3 er');
    // (not another number before "after")
    for (const s of ['ee 90% before recrystallization, yield 72% after.', 'ee 90% before recrystallization, purity 98% after.', 'ee = 90% before recrystallization, 72% after recovery']) expect([s, read(s).ee]).toEqual([s, undefined]);
    expect(read('dr = 6:1 before chromatography, ratio of E/Z 3:1 after.').dr).toBeUndefined();
  });
  it('reads the product\'s ee after an arrow from the starting material', () => {
    // (the arrow typed as -> or => is no "more than")
    for (const a of ['->', '-->', '=>', '→', '–>', '—>', '--->', '===>']) {
      expect(read(`ee: starting material (95% ee) ${a} 99% ee.`).ee?.value).toBe('99% ee');
      expect(read(`starting material (90:10 er) ${a} 99:1 er.`).ee?.value).toBe('99:1 er');
      expect(read(`dr: starting material (5:1 dr) ${a} 10:1 dr.`).dr).toBe('10:1');
    }
    for (const s of ['ee =>99%.', 'ee = >99%.', '>99% ee.', 'enantiomeric excess =>99%.']) expect([s, read(s).ee?.value]).toEqual([s, '>99% ee']);
    // (an arrow after a value with no label, or after "starting material")
    for (const a of ['->', '=>', '—>']) for (const s of [`ee: starting material (95%) ${a} 99% ee.`, `ee (95%) ${a} 99% ee.`, `ee = 90% in starting material ${a} 99% ee.`, `ee: 90% ee in starting material ${a} 99% ee.`, `ee: prepared from 2a (90% ee) ${a} 99% ee.`]) expect([s, read(s).ee?.value]).toEqual([s, '99% ee']);
    for (const a of ['->', '→']) expect(read(`ee: starting material (95% ee) ${a} product (99% ee).`)).toEqual({ ee: { value: '99% ee' }, dr: undefined, left: ['starting material (95% ee)'] });
  });
  it('lists an earlier er once, and not the ee that was read', () => {
    expect(read('99% ee, 97:3 er before recrystallization.').left).toEqual(['97:3 er before recrystallization']);
    expect(read('94% ee; 97:3 before recrystallization').left).toEqual(['97:3 before recrystallization']);
    expect(read('94% ee; 97 to 3 before recrystallization').left).toEqual(['97 to 3 before recrystallization']);
    expect(read('Yield: 45 mg (90%, 97:3 er before recrystallization, 99:1 er after).')).toEqual({ ee: { value: '99:1 er' }, dr: undefined, left: ['97:3 er before recrystallization'] });
  });
  it('reads a dr with an er written with "to" in brackets after it', () => {
    for (const s of ['10:1 dr (97 to 3 er).', '10:1 dr (er 97 to 3).']) expect([s, read(s).dr]).toEqual([s, '10:1']);
  });
  it('reads an er with its method before it in the brackets', () => {
    expect(read('er (HPLC: 97:3)').ee).toEqual({ value: '97:3 er', method: 'HPLC' });
    expect(read('dr (19F NMR: 97:3)').dr).toBe('97:3');
    for (const s of ['er (hexanes: 90:10)', 'er (SM: 90:10)', 'er (racemate: 50:50)', 'er (DCM: 95:5)']) expect([s, read(s).ee]).toEqual([s, undefined]);
    for (const s of ['er (racemate: 50:50); 97:3 er.', 'er (SM: 90:10), 97:3 er.']) expect([s, read(s).ee?.value]).toEqual([s, '97:3 er']);
  });
});

describe('A table of results', () => {
  const rows = (t: string[][]) => wordTable(t)!.rows.map((r) => r.fields);
  it('starts with a row of "n/a", "no reaction", "SM" or a spaced footnote letter', () => {
    // ("24 h" and "48 h" name two groups)
    expect(rows([['Entry', 'Yield', 'Yield'], ['', '24 h', '48 h'], ['1', '80', '90']])).toEqual([{ entry: '1' }]);
    expect(rows([['Entry', 'Yield', 'Yield'], ['', '0 C', '25 C'], ['1', '80', '90']])).toEqual([{ entry: '1' }]);
    for (const [a, b] of [['n/a', 'no reaction'], ['80 a', 'SM']]) expect([a, rows([['Entry', 'Yield', 'Yield'], ['', a, b], ['2', '80', '70']]).length]).toEqual([a, 2]);
  });
  it('tells a Yield merged down from the NMR yield beside it', () => {
    expect(rows([['Entry', 'Yield', 'Yield'], ['Entry', 'Yield', 'NMR'], ['1', '80', '70']])).toEqual([{ entry: '1', yield: '80', yield_nmr: '70' }]);
    // (beside a crude yield on either side it is the product's own, and beside another run neither is)
    expect(rows([['Entry', 'Yield', 'Yield'], ['Entry', 'Yield', 'Crude'], ['1', '80', '70']])).toEqual([{ entry: '1', yield: '80' }]);
    expect(rows([['Entry', 'Yield', 'Yield'], ['Entry', 'Crude', 'Yield'], ['1', '70', '80']])).toEqual([{ entry: '1', yield: '80' }]);
    expect(rows([['Entry', 'Yield', 'Yield'], ['Entry', 'Yield', 'Run 2'], ['1', '80', '70']])).toEqual([{ entry: '1' }]);
  });
  it('gives no ee where two groups have opposite signs of rotation', () => {
    expect(rows([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'ee', 'ee'], ['1', '94% (+)', '94% (−)']])).toEqual([{ entry: '1' }]);
  });
  it('keeps the er after recrystallization where the ee is the same before', () => {
    expect(rows([['', 'Before', 'After'], ['Entry', 'ee', 'ee'], ['1', '94 (97:3 er)', '94 (99:1 er)']])[0]).toMatchObject({ ee: '94', er: '99:1' });
  });
  it('in two halves with one Entry column gives each product its own results', () => {
    expect(rows([['Entry', 'Product', 'Yield', 'ee', 'Product', 'Conversion', 'dr'], ['1', '3a', '90', '95', '3b', '80', '10:1']])).toEqual([{ entry: '1', product_id: '3a', yield: '90', ee: '95' }, { product_id: '3b', conversion: '80', dr: '10:1' }]);
  });
});

describe('The lock file of an SI project', () => {
  const PATH = '/w/a.chemsi', LOCK = lockPath(PATH);
  const open = () => {
    disk.clear();
    document.body.replaceChildren();
    const tab = { id: 1, name: 'a.chemsi', mode: 'si', si: { readOnly: false, isShared: false }, ref: { kind: 'path', path: PATH } } as unknown as Tab;
    const tabs = [tab], prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
    const keeper = new Keeper({ ws: { tabs, fileTabs: [] } as unknown as Workspace, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const look = async () => { const k = keeper as unknown as { lastLocks: number; tick(): Promise<void> }; k.lastLocks = 0; await k.tick(); };
    return { keeper, tab, tabs, prefs, look };
  };
  it('goes when the tab closes, the project turns read-only or locks are turned off, also while it is written', async () => {
    const changes: [string, (o: ReturnType<typeof open>) => void][] = [['closed', (o) => { o.tabs.length = 0; }], ['read-only', (o) => { (o.tab.si as { readOnly: boolean }).readOnly = true; }], ['off', (o) => { o.prefs.lockFiles = false; }]];
    for (const [name, change] of changes) {
      const o = open();
      let go = () => {};
      gate.write = new Promise<void>((r) => { go = r; });
      const writing = o.keeper.lockFor(o.tab, PATH);
      await vi.waitFor(() => expect(disk.has(LOCK)).toBe(true));
      change(o);
      go();
      await writing;
      gate.write = null;
      expect([name, disk.has(LOCK)]).toEqual([name, false]);
    }
    // (and when the project turns read-only later)
    const { keeper, tab, look } = open();
    await keeper.lockFor(tab, PATH);
    expect(disk.has(LOCK)).toBe(true);
    (tab.si as { readOnly: boolean }).readOnly = true;
    await look();
    expect(disk.has(LOCK)).toBe(false);
  });
  it('stays when the file is opened again while the closed tab\'s is written', async () => {
    const o = open();
    let go = () => {};
    gate.write = new Promise<void>((r) => { go = r; });
    const first = o.keeper.lockFor(o.tab, PATH);
    await vi.waitFor(() => expect(disk.has(LOCK)).toBe(true));
    const again = { ...o.tab, id: 2 } as Tab;
    o.tabs.splice(0, 1, again);
    const second = o.keeper.lockFor(again, PATH);
    go();
    await Promise.all([first, second]);
    gate.write = null;
    await o.look();
    expect(disk.has(LOCK)).toBe(true);
    o.keeper.dropped(again);
    await vi.waitFor(() => expect(disk.has(LOCK)).toBe(false));
  });
  it('of someone else is told of no longer once the project turns read-only, also while it is being read', async () => {
    const { tab, look } = open();
    disk.set(LOCK, new TextEncoder().encode(lockText({ user: 'jdoe', host: 'LAB-PC' }, 'another-session')));
    await look();
    expect(document.body.textContent).toContain('a.chemsi is open elsewhere');
    let go = () => {};
    gate.read = new Promise<void>((r) => { go = r; });
    const looking = look();
    await Promise.resolve();
    (tab.si as { readOnly: boolean }).readOnly = true;
    go();
    await looking;
    gate.read = null;
    expect(document.body.textContent).not.toContain('is open elsewhere');
  });
});
