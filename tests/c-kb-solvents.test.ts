// The Solvents table's boiling and melting points and vapor pressures, where the table it is copied from prints a value far from the measured one.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { COMPOUND_RECORDS, constantsRow } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
/* eslint-disable @typescript-eslint/no-explicit-any */

const rows = SOLVENTS_TABLE.rows as any[];
const cell = (name: string, key: string) => parseFloat(String(rows.find((r) => r.name === name)[key]).replace('−', '-'));
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m?.get_smiles() ?? smiles; } finally { m?.delete(); } };

describe('the solvents table', () => {
  it('has the measured melting and boiling points where its source prints others', () => {
    // Hazardous Substances Data Bank (HSDB), in PubChem: CID 7505, 7967, 8868 and 8554
    expect([cell('Benzonitrile', 'bp'), cell('Cyclohexanone', 'mp'), cell('Ethyl acetoacetate', 'mp'), cell('Dimethyl phthalate', 'mp')]).toEqual([190.7, -31, -45, 5.5]);
    // Lohmann, Joh and Gmehling, J. Chem. Eng. Data 1997, 42, 1170: 3-pentanol melts at 204.2 K
    expect(cell('3-Pentanol', 'mp')).toBe(-69);
  });
  it('has the measured vapor pressures, in hPa at 25 °C', () => {
    // HSDB, in PubChem: 0.768, 8.84, 0.928 and 0.0057 mmHg at 25 °C; 1 mmHg is 1.33322 hPa
    for (const [name, mmHg] of [['Benzonitrile', 0.768], ['p-Xylene', 8.84], ['1-Hexanol', 0.928], ['Diethylene glycol', 0.0057]] as const) {
      expect(cell(name, 'vp') / (mmHg * 1.33322), name).toBeCloseTo(1, 1);
      expect(String(rows.find((r) => r.name === name).vp), name).toContain('*');
    }
  });
  it('agrees with the table of physical constants for every solvent that is in both', () => {
    // (no source needed: two tables of the same program, each with its own sources)
    const other = new Map([...COMPOUND_RECORDS, ...EXTRA_RECORDS].filter((r) => r.smiles && r.smiles.length < 40).map((r) => [canon(r.smiles!), constantsRow(r) as any]));
    const far: string[] = [];
    let seen = 0;
    for (const s of rows) {
      const o = other.get(canon(s.smiles));
      for (const key of ['bp', 'mp']) {
        if (!o || typeof o[key] !== 'number' || s[key] === null) continue;
        seen++;
        if (Math.abs(cell(s.name, key) - o[key]) > 7) far.push(`${s.name} ${key}`);
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(far).toEqual([]);
  });
});
