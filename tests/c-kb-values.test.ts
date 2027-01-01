// Values in the Knowledge Base that no compound can have, and pKa rows with another compound's
// structure: what the tables show for them, and a check over every compound for the same faults.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import WATER from '../src/kb/pka-water.json';
import DMSO from '../src/kb/pka-dmso.json';
import PICS from '../src/kb/pka-pics.json';
import SERIES from '../src/kb/pka-series.json';
import { COMPOUND_RECORDS, constantsRow } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
/* eslint-disable @typescript-eslint/no-explicit-any */

const ALL = [...COMPOUND_RECORDS, ...EXTRA_RECORDS];
const row = (name: string) => constantsRow(ALL.find((r) => r.name === name)!) as any;
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_smiles(); } finally { m.delete(); } };

describe('the properties table', () => {
  it('gives hydrogen and trans-2-butene their own melting and boiling points, or none', () => {
    // CRC Handbook of Chemistry and Physics, hydrogen: melts at −259.16 °C, boils at −252.88 °C (HSDB: −252.762 °C)
    const h = row('Hydrogen');
    expect([Math.round(h.mp), Math.round(h.bp)]).toEqual([-259, -253]);
    // NIST Chemistry WebBook, (Z)-2-butene: Tboil 276.8 K, Tfus 134.3 K. Its record gave the same two
    // temperatures to (E)-2-butene, which boils at 274.2 K and melts at 167.6 K
    const e = row('trans-2-BUTENE'), z = row('cis-2-BUTENE');
    expect([e.mp, e.bp, e.vp]).toEqual([null, null, null]);
    expect([z.mp, z.bp].map(Math.round)).toEqual([-139, 4]);
  });
  it('has the right value where a digit or the decimal point was wrong', () => {
    // NIOSH Pocket Guide, Cadmium dust: MLT 610 °F (321 °C)
    expect(Math.round(row('Cadmium').mp)).toBe(321);
    // NOAA CAMEO Chemicals, Vanadium tetrachloride: boils at 309.2 °F (154 °C); Methylethanolamine: 316 °F (158 °C)
    expect(Math.round(row('Vanadium tetrachloride').bp)).toBe(154);
    expect(Math.round(row('2-(Methylamino)ethanol').bp)).toBe(158);
    // Sigma-Aldrich W277002, nerol: 0.876 g/mL at 25 °C
    expect(Number(row('Nerol').density)).toBeCloseTo(0.876, 2);
  });
  it('leaves a value out that cannot be the compound\'s', () => {
    // NIOSH Pocket Guide, m-Phthalodinitrile: Sp.Gr 4.42, which is 128.1 g/mol over air's 29.0
    expect(row('Isophthalonitrile').density).toBeNull();
    // (no source needed: no solid boils below the temperature it melts at, 188 °C)
    expect(row('2,4-Dinitroaniline').bp).toBeNull();
    // NIOSH Pocket Guide, Methyl ethyl ketone peroxide: BP 244 °F (Decomposes)
    expect([row('Methyl ethyl ketone peroxide').bp, row('Methyl ethyl ketone peroxide').bpNote]).toEqual([null, 'Decomposes']);
    // NIOSH Pocket Guide, Cyanogen chloride: FL.P NA
    expect(row('Cyanogen Chloride').flash).toBeNull();
  });
  it('has no compound that melts above its boiling point, unless it sublimes, decomposes or was measured under pressure', () => {
    // these four sublime, which their sources leave out (CRC Handbook of Chemistry and Physics, Physical Constants of Inorganic Compounds)
    const sublimes = ['Aluminum fluoride', 'Zirconium chloride', 'Germanium tetrafluoride', 'Zinc Phosphide'];
    const wrong = ALL.filter((r) => {
      if (!r.bp || !r.mp || sublimes.includes(r.name) || /sublim|decomp|triple|vacuum|greater than|pressure|\(-H2O\)|kPa/i.test(r.bp.text + r.mp.text)) return false;
      const t = constantsRow(r) as any;
      return typeof t.mp === 'number' && typeof t.bp === 'number' && t.mp > t.bp + 3;
    });
    expect(wrong.map((r) => r.name)).toEqual([]);
  });
});

describe('the pKa values in water', () => {
  const rows = WATER.rows as [string, string, string, ...unknown[]][];
  const named = (name: string) => rows.filter((r) => r[0] === name);
  it('draw the compound each row names', () => {
    for (const [name, smiles] of [
      ['4-(Dimethylamino)benzonitrile', 'CN(C)c1ccc(cc1)C#N'], // PubChem CID 70967
      ['3-(Dimethylamino)benzonitrile', 'CN(C)c1cccc(c1)C#N'], // (no source needed: the name's own structure, its 3- isomer)
      ['(Biphenyl-2-yl)phosphonic acid (monoanion)', 'OP(=O)([O-])c1ccccc1-c1ccccc1'], // (no source needed: the name's own structure; 8.13 is the second step)
    ]) {
      const [r] = named(name);
      expect(canon(r[1]), name).toBe(canon(smiles));
      const m = RDKit.get_mol(smiles), atoms = m.get_num_atoms();
      m.delete();
      expect((PICS as any)[r[1]].atoms.length, name).toBe(atoms);
      // (no two atoms of the drawing on top of each other: a bond is 1 long)
      const at = (PICS as any)[r[1]].atoms as [number, number, string][];
      expect(Math.min(...at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))), name).toBeGreaterThan(0.9);
    }
  });
  it('draw the monoanion where only the second step of a phosphonic acid was measured', () => {
    // (no source needed: the note of each row says that the acid was not soluble enough for the first step)
    const second = rows.filter((r) => /not soluble enough for the first step/.test(String(r[6])));
    expect(second).toHaveLength(3);
    for (const r of second) expect([r[0].endsWith('(monoanion)'), /P\((?:=O\)\()?\[O-\]\)/.test(r[1])], r[0]).toEqual([true, true]);
  });
  it('stand in the series of their own kind, and no series holds a structure the tables don\'t', () => {
    const at = SERIES.rows as Record<string, number>, kind = (smiles: string) => Object.entries(at).find(([k]) => k.startsWith(`${smiles}|`))?.[1];
    // (no source needed: dimethylaniline is their parent)
    expect(kind('CN(C)c1ccc(C#N)cc1')).toBe(kind('CN(C)c1ccccc1'));
    expect(kind('CN(C)c1cccc(C#N)c1')).toBe(kind('CN(C)c1ccccc1'));
    const have = new Set([...rows, ...(DMSO.rows as unknown as typeof rows)].map((r) => r[1]));
    expect(Object.keys(at).filter((k) => !have.has(k.split('|')[0]))).toEqual([]);
  });
  it('number benzo[f]quinolines from C1 to N4', () => {
    // IUPAC fused-ring nomenclature (FR-5.4): the nitrogen of benzo[f]quinoline is N4 and C3 is next to it;
    // PubChem CID 6797 is 3-methylbenzo[f]quinoline
    expect(canon(named('3-Methylbenzo[f]quinoline')[0][1])).toBe(canon('Cc1ccc2c(ccc3ccccc32)n1'));
    expect(named('1-Aminobenzo[f]quinoline').length).toBe(1);
    expect(named('3-Amino-1-methylbenzo[f]quinoline').length).toBe(2);
    expect(rows.filter((r) => /^(?:4-|2-Methyl|2-Amino).*benzo\[f\]quinoline$/.test(r[0]))).toEqual([]);
  });
});
