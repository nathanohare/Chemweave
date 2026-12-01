// The ICH Q3C classes, the pKa in Water table and Hammett constants.

import { describe, expect, it } from 'vitest';
import { ICH_Q3C, PKA_TABLE } from '../src/kb/property-tables';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import { findRows } from '../src/kb/tables';

describe('solvents', () => {
  it('gives each solvent its ICH Q3C class', () => {
    expect(Object.keys(ICH_Q3C).length).toBeGreaterThan(30);
    const row = (n: string) => SOLVENTS_TABLE.rows.find((r) => r.name === n);
    expect(row('Benzene')?.ich).toBe('Class 1 (avoid)');
    expect(row('Dichloromethane')?.ich).toBe('Class 2 (limit)');
    expect(row('Ethanol')?.ich).toBe('Class 3 (low toxicity)');
    expect(row('Water')?.ich).toBe('Not listed');
    expect(findRows(SOLVENTS_TABLE, '', { ich: 'Class 2 (limit)' }).every((m) => m.row.ich === 'Class 2 (limit)')).toBe(true);
  });
});

describe('pKa in water', () => {
  it('lists recorded values', () => {
    expect(PKA_TABLE.rows.length).toBeGreaterThan(30);
    expect(String(findRows(PKA_TABLE, 'acetic acid')[0].row.pka)).toMatch(/4\.7/);
  });
});

describe('Hammett constants', () => {
  it('lists common groups with valid SMILES on benzene and finds them by group or name', async () => {
    const { HAMMETT, onBenzene, hammettId } = await import('../src/kb/hammett');
    const { HAMMETT_TABLE } = await import('../src/kb/hammett-table');
    expect(HAMMETT.length).toBeGreaterThan(500);
    expect(new Set(HAMMETT.map(hammettId)).size).toBe(HAMMETT.length);
    const nitro = findRows(HAMMETT_TABLE, 'nitro').find((m) => m.row.group === 'NO2')!.row;
    expect([nitro.sm, nitro.sp, nitro.F, nitro.R]).toEqual(['0.71', '0.78', '0.65', '0.13']);
    expect(findRows(HAMMETT_TABLE, 'OCH3').find((m) => m.row.group === 'OCH3')!.row.sp).toBe('-0.27');
    expect(onBenzene(HAMMETT.find((x) => x.name.startsWith('methylenedioxy'))!)).toBe('c1ccc2c(c1)OCO2');
    // σp = F + R within rounding, as the Swain–Lupton split requires (bracketed values aside)
    for (const x of HAMMETT) if (!x.uncertain && x.sp !== null && x.group !== 'H') expect(Math.abs(x.F! + x.R! - x.sp), x.group).toBeLessThan(0.025);
  });
});
