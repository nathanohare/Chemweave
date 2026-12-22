// Coordinators batch #1220 (NMR, properties and analysis, low): Check NMR Data's wording and J
// reading, its peak-list solvent names, the 1H report's 0.00 merge, ORCA levels of theory, the
// boric acid pKa rule and deuterated solvents with Unicode hyphens in SI text. Peak lists, outputs
// and structures are made up here in code.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { nmrReportHtml, siText } from '../src/ui/nmr-panel';
import { readQmOutput } from '../src/chem/qm-output';
import { estimatePka } from '../src/chem/pka';
import { DEUTERATED, DEUTERATED_PREFIX, allMatches } from '../src/si/chemtext';
import * as siFormat from '../src/si/format';
import { prettyChem } from '../src/kb/pretty';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** Text with its tags taken out, again until none is left (so a tag split by another can't survive). */
const withoutTags = (html: string) => { let s = html; for (let was = ''; was !== s; ) { was = s; s = s.replace(/<[^>]*>/g, ''); } return s; };

describe('Check NMR Data: a peak counted for two carbons with one matched', () => {
  it('says how many of its carbons have no match, not that the whole peak has none', () => {
    const [list] = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 128.5 (2C).');
    const r = checkData(list, [{ shift: 128.5, spread: 2, n: 1, label: 'C1' }]);
    const bad = r.findings.filter((f) => f.severity === 'bad').map((f) => f.text);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/1C of its 2C has no match/);
  });
});

describe('Check NMR Data: J values listed each with its Hz', () => {
  it('reads all three of "ddd, J = 15.9 Hz, 7.1 Hz, 2.0 Hz"', () => {
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 6.95 (ddd, J = 15.9 Hz, 7.1 Hz, 2.0 Hz, 1H).');
    expect(list.peaks[0].j).toEqual([15.9, 7.1, 2.0]);
  });
});

describe('Check NMR Data: the peak list\'s solvent named as the Knowledge Base names it', () => {
  it('reads chloroform-d, MeOD, dimethyl sulfoxide-d6, deuterium oxide and C5D5N in the header', () => {
    const cases: [string, string][] = [['chloroform-d', 'CDCl3'], ['MeOD', 'CD3OD'], ['dimethyl sulfoxide-d6', 'DMSO-d6'], ['deuterium oxide', 'D2O'], ['C5D5N', 'pyridine-d5']];
    for (const [written, solvent] of cases) {
      const [list] = parsePeakLists(`1H NMR (400 MHz, ${written}) δ 2.05 (s, 3H).`);
      expect([written, list.solvent]).toEqual([written, solvent]);
    }
  });
});

describe('the 1H report: two signals that both print 0.00', () => {
  it('prints -0.004 and 0.004 ppm as one 0.00 signal with their hydrogens added', () => {
    const hit = (value: number) => ({ value, spread: 0.1, n: 3, radius: 2 });
    const rows = [
      { atoms: [0], label: '1', numbers: [1], h1: hit(0.004), hCount: 3, mult: 's' },
      { atoms: [1], label: '2', numbers: [2], h1: hit(-0.004), hCount: 6, mult: 's' },
    ];
    const text = withoutTags(nmrReportHtml(rows as Parameters<typeof nmrReportHtml>[0], 'CDCl3'));
    expect(text.match(/[−-]?0\.00/g)).toHaveLength(1);
    expect(text).toMatch(/9H/);
    // (and Copy as SI text the same, -0.001 and -0.003 as one 0.00, not "-0.00")
    const si = siText([{ ...rows[0], h1: hit(-0.001) }, { ...rows[1], h1: hit(-0.003) }] as Parameters<typeof siText>[0], 'CDCl3');
    expect(si).toMatch(/δ 0\.00 \(s, 9H\)/);
  });
  it('leaves out a nucleus the structure has no signals of', () => {
    const h1 = { atoms: [0], label: '1', numbers: [1], h1: { value: 1.5, spread: 0.1, n: 3, radius: 2 }, hCount: 3, mult: 's' };
    const c13 = { atoms: [1], label: '2', numbers: [2], c13: { value: 77, spread: 1, n: 3, radius: 2 }, hCount: 0 };
    const text = (rows: unknown[]) => withoutTags(nmrReportHtml(rows as Parameters<typeof nmrReportHtml>[0], 'CDCl3'));
    expect(text([h1])).toContain('1H NMR');
    expect(text([h1])).not.toContain('13C');
    expect(text([c13])).toContain('13C NMR');
    expect(text([c13])).not.toContain('1H NMR');
  });
});

describe('ORCA: levels of theory over two jobs', () => {
  const coords = ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
    '  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', ''];
  const banner = ['', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', '                                         JOB NUMBER  2', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', ''];
  const out = (first: string, second: string) => [
    '                                 * O   R   C   A *', '================================================================================',
    '                                       INPUT FILE', '================================================================================',
    `|  1> ${first}`, '|  2> * xyz 0 1', '|  3> O 0 0 0', '|  4> *', '|  5> $new_job', `|  6> ${second}`, '|  7> * xyz 0 1', '|  8> O 0 0 0', '|  9> *',
    '|                                  ****END OF INPUT****', ...coords, 'FINAL SINGLE POINT ENERGY       -76.400000000',
    ...banner, ...coords, 'FINAL SINGLE POINT ENERGY       -76.330000000', '                             ****ORCA TERMINATED NORMALLY****',
  ].join('\n');
  it('gives a job naming the 3-21G basis that basis, not the job before\'s', () => {
    expect(readQmOutput(out('! B3LYP D3BJ def2-TZVP Opt', '! MP2 3-21G'), 'h2o.out')!.theory).toMatch(/^MP2\/3-21G\b/);
    expect(readQmOutput(out('! B3LYP D3BJ def2-TZVP Opt', '! MP2 4-31G'), 'h2o.out')!.theory).toMatch(/^MP2\/4-31G\b/);
  });
  it('gives a method written with its D3(BJ) no D4 from the job before', () => {
    expect(readQmOutput(out('! B3LYP D4 def2-SVP Opt', '! B3LYP-D3BJ def2-SVP'), 'h2o.out')!.theory).not.toMatch(/D3\(BJ\)-D4/);
    // (and with zero damping: D3ZERO, D3(0))
    for (const m of ['B3LYP-D3ZERO', 'B3LYP-D3(0)']) expect(readQmOutput(out('! B3LYP D4 def2-SVP Opt', `! ${m} def2-SVP`), 'h2o.out')!.theory).not.toMatch(/-D4/);
  });
});

describe('Analysis panel: the boric acid rule', () => {
  it('does not take a hydroxyborohydride, [BH-](O)(O)O, for boric acid', () => {
    const acid = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()).find((x) => x.group === 'boric acid'); } finally { m.delete(); } };
    expect(acid('[BH-](O)(O)O')).toBeUndefined();
    // (boric acid itself, 9.27: CRC Handbook of Chemistry and Physics, 84th ed., Dissociation Constants of Inorganic Acids and Bases, 20 °C)
    expect(acid('OB(O)O')?.pka).toBeCloseTo(9.3, 2);
    // (nor a phenylhydroxyborate with a B–H, [BH-](c1ccccc1)(O)O, for a boronic acid; phenylboronic acid itself is one)
    const boronic = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()).find((x) => x.group === 'boronic acid'); } finally { m.delete(); } };
    expect(boronic('[BH-](c1ccccc1)(O)O')).toBeUndefined();
    expect(boronic('OB(O)c1ccccc1')).toBeDefined();
  });
});

describe('SI text: a deuterated solvent written with a Unicode hyphen', () => {
  it('finds DMSO‑d6 and d6‑DMSO with U+2010 or U+2011, as with a hyphen-minus', () => {
    for (const h of ['-', '‐', '‑']) {
      expect(allMatches(DEUTERATED, `in DMSO${h}d6 at 25 °C`).map((m) => m.groups[2])).toEqual(['6']);
      expect(allMatches(DEUTERATED_PREFIX, `in d6${h}DMSO at 25 °C`).map((m) => m.groups[1])).toEqual(['6']);
      // (formatted with the hyphen as written: a non-breaking one stays non-breaking)
      for (const text of [`in DMSO${h}d6 at`, `in d6${h}DMSO at`]) expect(siFormat.plain(siFormat.formatChemistry([{ text }]))).toBe(text);
      // (and the Knowledge Base's names the same: DMSO‑d₆)
      expect(prettyChem(`DMSO${h}d6`)).toBe(`DMSO${h}d₆`);
    }
  });
});
