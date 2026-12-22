// Decision (coordinators #1188, maintainer 2026-12-21): a ¹H peak listed with no integral, in a list
// where others have one, counts as 0 H toward the total, in the SI Project's check and in Check NMR
// Data alike, and both say which peak has no integral.
import { describe, expect, it } from 'vitest';
import { checkData, parsePeakLists } from '../../src/chem/nmr/check';
import { allWarnings } from '../../src/si/checks';
import type { MolFacts } from '../../src/si/chem';
import type { SiCompound } from '../../src/si/project';
import { openProject } from '../review-batch06-helpers';

// ethyl acetate in CDCl3: 4.12 (q, 2H), 2.05 (s, 3H), 1.26 (t, 3H) ("NMR Chemical Shifts of Trace Impurities",
// Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1); 8 H (C4H8O2, PubChem CID 8857)
const rows = [
  { shift: 4.12, spread: 0.1, n: 2, mult: 'q', label: 'OCH2' },
  { shift: 2.05, spread: 0.1, n: 3, mult: 's', label: 'C(O)CH3' },
  { shift: 1.26, spread: 0.1, n: 3, mult: 't', label: 'CH3' },
];
const bare = '1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s), 1.26 (t, J = 7.1 Hz, 3H).';
const facts = { info: { smiles: 'CCOC(C)=O', formula: 'C4H8O2', counts: new Map([['C', 4], ['H', 8], ['O', 2]]), charge: 0, mw: 88.11 }, generic: [], pieces: [], uniqueCarbons: 4, hTotal: 8, hExch: 0 } as unknown as MolFacts;
const warnings = async (text: string): Promise<string[]> => {
  const { p } = await openProject();
  const c = { id: 'c-0000aaaa', data: { fields: [{ key: 'nmr' }], values: { nmr: [{ id: 'r-1', nucleus: '1H', label: '', text }] } } } as unknown as SiCompound;
  return allWarnings(p, c, p.idReport(), facts).filter((x) => x.check === 'h1').map((x) => x.message);
};

describe('decision: a peak with no integral counts as 0 H (coordinators #1188)', () => {
  it('in Check NMR Data', () => {
    const r = checkData(parsePeakLists(bare)[0], rows);
    expect(r.measuredTotal).toBe(5);
    expect(r.findings.map((f) => f.text)).toContain('The integrals add up to 5H; the structure has 8H.');
    expect(r.findings.map((f) => f.text)).toContain('The peak at 2.05 (s) has no integral, so it counts as 0 H in the total.');
  });
  it('in the SI Project', async () => {
    expect(await warnings(bare)).toEqual(['¹H NMR integrations add up to 5 H; the structure has 8 H. The peak at 2.05 has no integral, so it counts as 0 H in the total.']);
    // (said even when the rest adds up: another peak listed, a contaminant's say)
    expect(await warnings(bare.replace('2.05 (s)', '2.05 (s, 3H), 7.40–7.30 (m)'))).toEqual(['¹H NMR: The peak at 7.40–7.30 has no integral, so it counts as 0 H in the total.']);
    // (every peak integrated, or none: nothing about it)
    expect(await warnings(bare.replace('2.05 (s)', '2.05 (s, 3H)'))).toEqual([]);
    expect(await warnings('1H NMR (400 MHz, CDCl3) δ 4.12, 2.05, 1.26.')).toEqual([]);
  });
});
