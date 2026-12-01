// @vitest-environment jsdom
//
// Code review 2026-11-26, batch 02: the Knowledge Base.
//   F627: "Ca" (NIOSH's carcinogen mark) was explained on calcium (the Symbol column, Ca²⁺).
//   F628: groups whose SMILES starts with a stereo bond ([*]/C=C/…) were "Attached through: Other".
//   F629: negative electron affinities, written with a real minus, sorted as positive and pasted as text.
// (F137, F630 and F631 were about the Reagent Safety table, since removed.)

import { describe, expect, it } from 'vitest';
import { explainPieces } from '../src/kb/glossary';
import { HAMMETT, joinedBy } from '../src/kb/hammett';
import { HSAB_TABLE } from '../src/kb/inorganic';
import { cellNumbers, sortRows, tableTsv, type RowMatch } from '../src/kb/tables';

describe('F627: Ca is calcium', () => {
  it('gives the element no abbreviation tip', () => {
    expect(explainPieces('Ca').some((p) => p.tip)).toBe(false);
    expect(explainPieces('Ca²⁺').some((p) => p.tip)).toBe(false);
  });
});

describe('F628: a stereo bond before the joining atom', () => {
  // Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I: 468 CH=CHC6H5 (styryl, joined by
  // carbon), 272 CH=CHMe (E), 419 N=NC6H5 (phenylazo, joined by nitrogen)
  const row = (n: number) => HAMMETT.find((x) => x.row === n)!;
  it('reads the joining atom after the / or \\', () => {
    expect(row(468).smiles.startsWith('[*]/')).toBe(true);
    expect(joinedBy(row(468))).toBe('Carbon');
    expect(joinedBy(row(272))).toBe('Carbon');
    expect(joinedBy(row(419))).toBe('Nitrogen');
  });
});

describe('F629: negative values written with a minus sign', () => {
  // Pearson, Inorg. Chem. 1988, 27, 734 (Miessler, Fischer and Tarr, Table 6.16): A of H₂O −6.4 eV, of Na⁺ 5.14 eV
  const hard = HSAB_TABLE.rows.filter((r) => r.part === 'hardness');
  const ea = HSAB_TABLE.parts!.find((p) => p.key === 'hardness')!.columns.find((c) => c.key === 'ea')!;
  it('reads them as negative, sorts them first and pastes them as numbers', () => {
    expect(cellNumbers('−6.4')).toEqual([-6.4]);
    const sorted = sortRows(hard.map((row) => ({ row }) as RowMatch), ea, false).map((m) => m.row.species);
    expect(sorted.slice(0, 5).sort()).toEqual(['BF₃', 'H₂O', 'NH₃', 'PF₃', 'PH₃'].sort());
    const tsv = tableTsv({ ...HSAB_TABLE, parts: undefined, columns: [ea] }, hard.filter((r) => r.species === 'H₂O').map((row) => ({ row }) as RowMatch));
    expect(tsv.split('\n')[1]).toBe('-6.4');
  });
});

describe('The compounds script can load the PubChem reader', () => {
  // scripts/kb/build-compounds.mjs loads src/kb/pubchem-record.ts in Node itself, which can't follow
  // an import of another .ts file written without its ending: only type imports may be there
  it('has only type imports, and loads in Node as the script loads it', async () => {
    const { readFileSync } = await import('node:fs');
    const { execFileSync } = await import('node:child_process');
    const text = readFileSync(`${process.cwd()}/src/kb/pubchem-record.ts`, 'utf8');
    const imports = text.split('\n').filter((l) => /^\s*import\b/.test(l));
    expect(imports.filter((l) => !/^\s*import type\b/.test(l))).toEqual([]);
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./src/kb/pubchem-record.ts'); console.log(Object.keys(m).sort().join(','))"], { cwd: process.cwd(), encoding: 'utf8' });
    expect(out).toMatch(/\bcompoundRecordFrom\b.*\bhasConstants\b/);
  });
});
