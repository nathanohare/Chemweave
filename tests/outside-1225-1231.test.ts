// @vitest-environment jsdom
// Outside review of PRs 1225 (chemistry file formats) and 1231 (NMR). Every file and drawing is built
// in the tests. Chemistry: carbon dioxide O=C=O, carbon disulfide S=C=S and sulfur trioxide are neutral
// molecules whose atoms keep their own bonds when one gives a metal a lone pair (PubChem CIDs 280, 6348,
// 24682); an amine's N gives a lone pair to a metal as a sigma donor and aluminum takes it as a Lewis
// acid (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 9). Molfile bond type 9 is a
// coordination bond (BIOVIA CTfile Formats, 2020).
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { toMolfile } from '../src/chem/molfile';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakMultiplicity } from '../src/chem/nmr/peak-details';
import { importedPeaks, looksDeuterated } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { formatNmr, plain } from '../src/si/format';
import { solventNote } from '../src/ui/nmr-panel';
import { nmrRangeMessage } from '../src/ui/nmr-settings';
import { readMolfile, readMrv, readScene, writeMolFile, writeMrvFile } from '../src/io/chem-formats';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

describe('Marvin groups: many placeholders for one big group', () => {
  it('does not list the big group’s atoms again for each placeholder', () => {
    const K = 8100, M = 30;
    const ids = Array.from({ length: K }, (_, k) => `g${k}`);
    const group = `<molecule id="sg1" role="SuperatomSgroup" title="Big"><atomArray atomID="${ids.join(' ')}" elementType="${ids.map(() => 'C').join(' ')}" sgroupAttachmentPoint="1 ${Array(K - 1).fill(0).join(' ')}" x2="${ids.map((_, k) => k).join(' ')}" y2="${ids.map(() => 0).join(' ')}"/><bondArray>${ids.slice(1).map((id, k) => `<bond atomRefs2="${ids[k]} ${id}" order="1"/>`).join('')}</bondArray></molecule>`;
    const rs = Array.from({ length: M }, (_, k) => `r${k}`);
    const mrv = `<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => 'sg1').join(' ')}" x2="0 ${rs.map((_, k) => k + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="c ${r}" order="1"/>`).join('')}</bondArray>${group}</molecule></MChemicalStruct></MDocument></cml>`;
    let big = 0;
    const real = { map: Array.prototype.map, indexOf: Array.prototype.indexOf };
    const spy = (name: 'map' | 'indexOf') => vi.spyOn(Array.prototype, name).mockImplementation(function (this: unknown[], ...a: unknown[]) {
      if (this.length >= K) { big++; if (big > 200) throw new Error('too many passes over the group'); }
      return (real[name] as (...x: unknown[]) => unknown).apply(this, a);
    } as never);
    const s1 = spy('map'), s2 = spy('indexOf');
    try { readMrv(mrv); } finally { s1.mockRestore(); s2.mockRestore(); }
    fs.appendFileSync('/tmp/probe/big.txt', `big=${big}\n`);
    // (one pass or two to read the group, not one for each of the 30 placeholders)
    expect(big).toBeLessThan(M);
  });
});

/** A label joined to a palladium by a dative bond, the label's first atom giving the pair. */
const onPd = (label: string, extra: Record<string, unknown> = {}) => {
  const d = newDoc();
  d.edit('Draw', () => { const pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, 6, { label, ...extra }).id; d.addBond(lab, pd, 1, 'dative'); });
  return d;
};

describe('a bond from a metal-first label to a later atom of a donor label', () => {
  it('stays a coordination bond at that atom in a molfile, with no charge on the label’s first atom', () => {
    // the label AlCl3 accepting the pair of the N of CH2NH2: a plain line drawn to its N (character 3)
    const d = newDoc();
    d.edit('Draw', () => {
      const al = d.addAtom(0, 0, 6, { label: 'AlCl3' }), l = d.addAtom(30, 0, 6, { label: 'CH2NH2' });
      d.addBond(al.id, l.id, 1, 'solid', { endAttach: 3 });
    });
    const lines = toMolfile(d, [...d.atoms.keys()]).molblock.split('\n');
    const nAtoms = +lines[3].slice(0, 3), nBonds = +lines[3].slice(3, 6);
    const symOf = (k: number) => lines[3 + k].slice(31, 34).trim();
    const bonds = lines.slice(4 + nAtoms, 4 + nAtoms + nBonds).map((l) => [+l.slice(0, 3), +l.slice(3, 6), +l.slice(6, 9)]);
    // the bond to Al (atom 1) that isn't one of its chlorines: from the N, type 9
    const toAl = bonds.filter(([a, b]) => (a === 1 || b === 1) && symOf(a === 1 ? b : a) !== 'Cl');
    expect(toAl.map(([a, b, t]) => [symOf(a === 1 ? b : a), t])).toEqual([['N', 9]]);
    expect(lines.some((l) => l.startsWith('M  CHG'))).toBe(false);
  });
});

describe('a dative-joined CO2 label with an isotope or radical', () => {
  it('reopens as its label, keeping the isotope, from a molfile', () => {
    const d = onPd('CO2', { isotope: 13 });
    const m = readMolfile(writeMolFile(d).text)!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
    expect(m.atoms[1].iso).toBe(13);
  });
});

describe('a contracted dative-joined label keeps atom-map numbers', () => {
  // (a V3000 file with CO2 as a group on Pd, from the C by a coordination bond; the last number of an atom line is its atom-atom map)
  const v3 = (maps: [number, number, number]) => [
    'CO2 on Pd', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 Pd 0 0 0 0', `M  V30 2 C 2 0 0 ${maps[0]}`, `M  V30 3 O 2.5 -0.866 0 ${maps[1]}`, `M  V30 4 O 2.5 0.866 0 ${maps[2]}`,
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 2 2 3', 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('a map number on the label’s first atom stays on the label', () => {
    const m = readMolfile(v3([5, 0, 0]))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
    expect(m.atoms[1].map).toBe(5);
  });
  it('a map number on another atom of the group keeps the group drawn out', () => {
    const m = readMolfile(v3([0, 7, 0]))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(m.atoms[2].map).toBe(7);
  });
  it('a Marvin document gives the label the map number of the group’s first atom', () => {
    const d = onPd('CO2');
    d.edit('Map', () => { for (const a of d.atoms.values()) if (a.label) a.mapNo = 4; });
    const m = readMrv(writeMrvFile(d, { maps: true } as never).text)!.mols[0];
    expect(m.atoms.find((a) => a.sym === 'CO2')?.map).toBe(4);
  });
});

describe('a contracted dative-joined label does not swallow query atoms or bonds', () => {
  // (the CO2 group on Pd of the map test, an oxygen written as the atom list [O,S]: BIOVIA CTfile Formats
  // 2020, V3000 atom lists; or the C=O bond written as a query bond type 5, "single or double")
  const v3 = (oxygen: string, bondType: number) => [
    'CO2 on Pd', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 Pd 0 0 0 0', 'M  V30 2 C 2 0 0 0', `M  V30 3 ${oxygen} 2.5 -0.866 0 0`, 'M  V30 4 O 2.5 0.866 0 0',
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', `M  V30 1 ${bondType} 2 3`, 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('keeps a group with an atom list drawn out, and says the list was narrowed', () => {
    const s = readScene('mol', v3('[O,S]', 2))!;
    expect(s.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(s.queryAtoms).toBe(1);
  });
  it('keeps a group with a query bond drawn out, and says the bond was narrowed', () => {
    const s = readScene('mol', v3('O', 5))!;
    expect(s.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(s.queryBonds).toBe(1);
  });
  it('still contracts the same group with plain atoms and bonds', () => {
    expect(readScene('mol', v3('O', 2))!.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
  });
});


// ---------------------------------------------------------------- PR 1231 (NMR)
// Peak lists, frequencies and solvents are typed in here; the solvent names are the standard deuterated
// solvents (Fulmer et al., Organometallics 2010, 29, 2176, Table 1). A frequency of "400.13 MHz" is a
// proton frequency of a 9.4 T magnet (no source needed: typed-in text). "mHz" is a thousandth of a hertz
// (SI prefix milli, BIPM SI Brochure, 9th ed., Table 7).

describe('Check NMR Data: a frequency written MHZ or mhz is not read as a decimal shift', () => {
  const two = (mhz: string) => parsePeakLists(`1H NMR (400.13 ${mhz}, CDCl3) δ 7 (s, 1H). 1H NMR (400.13 ${mhz}, CDCl3) δ 2 (s, 3H).`);
  it('keeps two reports with whole-number shifts as two lists, in every spelling', () => {
    for (const mhz of ['MHz', 'MHZ', 'mhz']) expect(two(mhz).map((l) => l.peaks.length), mhz).toEqual([1, 1]);
  });
  it('still joins a heading with its list: "1H NMR (400.13 mhz, CDCl3) δH 7.26 (s, 1H)" is one list with its frequency', () => {
    const lists = parsePeakLists('1H NMR (400.13 mhz, CDCl3) δH 7.26 (s, 1H), 2.10 (s, 3H).');
    expect(lists).toHaveLength(1);
    expect(lists[0].sf).toBe(400.13);
  });
});

describe('Millihertz is not megahertz', () => {
  it('Copy as SI Text leaves "500 mHz" and "500mHz" alone, and spaces "500mhz"', () => {
    expect(plain(formatNmr([{ text: 'δ (500mHz, CDCl3)' }]))).not.toContain('MHz');
    expect(plain(formatNmr([{ text: 'δ (500mhz, CDCl3)' }]))).toContain('500 MHz');
  });
  it('the SI checks and the spectrum captions read no frequency from "400 mHz"', () => {
    expect(siNmr.frequency('1H NMR (400 mHz, CDCl3) δ 1.0 (s, 3H)')).toBeNull();
    expect(siNmr.frequency('1H NMR (400 MHZ, CDCl3) δ 1.0 (s, 3H)')).toBe(400);
  });
  it('Check NMR Data reads no frequency from "400 mHz"', () => {
    expect(parsePeakLists('1H NMR (400 mHz, CDCl3) δ 7.26 (s, 1H).')[0].sf).toBeUndefined();
  });
});

describe('A decimal-comma frequency is read whole in the SI checks and the spectrum captions', () => {
  it('reads "400,13 MHZ" as 400.13, not 13', () => {
    expect(siNmr.frequency('1H NMR (400,13 MHZ, CDCl3) δ 1.0 (s, 3H)')).toBe(400.13);
    expect(siNmr.frequency('1H NMR (400.13 MHz, CDCl3) δ 1.0 (s, 3H)')).toBe(400.13);
  });
  it('the shared reader gives the number with a point, and none after a digit', async () => {
    const at = '../src/chem/nmr/frequency';
    const { frequencyWritten } = await import(/* @vite-ignore */ at);
    expect(frequencyWritten('(400,13 MHZ, CDCl3)')).toBe('400.13');
    expect(frequencyWritten('a 12345 MHz signal')).toBeNull();
  });
  it('the spectrum caption reads the frequency through that reader', () => {
    expect(readFileSync('src/si/spectra.ts', 'utf8')).not.toMatch(/MHz\/i\.exec/);
  });
});

describe('SI coupling reader: a thin or narrow space, or a full-width hyphen, in a J peak', () => {
  it('takes no proton integral after "HZ" as a coupling when a thin or narrow no-break space precedes the H', () => {
    expect(siNmr.couplings('(d, J = 7.0 HZ, 24\u2009H)').map((c) => c.value)).toEqual([7]);
    expect(siNmr.couplings('(d, J = 7.0 Hz, 24\u202fH)').map((c) => c.value)).toEqual([7]);
  });
  it('reads a J 19F－1H = 47.4 Hz label with a full-width hyphen as a label, not an integration', () => {
    expect(siNmr.couplings('(d, J 19F\uFF0D1H = 47.4 Hz, 1H)').map((c) => c.value)).toEqual([47.4]);
  });
});

describe('SI multiplicity reader: "s + d" is no singlet', () => {
  it('reads two joined signals as no multiplicity, and still reads "s", "d" and "s, 2H"', () => {
    expect(peakMultiplicity('s + d, 2H')).toBe('');
    expect(peakMultiplicity('d & t, 2H')).toBe('');
    expect(peakMultiplicity('s, 2H')).toBe('s');
    expect(peakMultiplicity('2H, d, J = 8 Hz')).toBe('d');
  });
});

describe('SI multiplicity reader: pasted Unicode minus and subscript digits are plain ones', () => {
  it('reads "S\u2212CH2" as a name (no singlet) and "D\u2082O exch., s" as the singlet it names', () => {
    expect(peakMultiplicity('S\u2212CH2, 2H')).toBe('');
    expect(peakMultiplicity('D\u2082O exch., s')).toBe('s');
    expect(peakMultiplicity('D2O exch., s')).toBe('s');
  });
});

describe('Peak multiplicity: a comma inside J(H,P) splits nothing', () => {
  it('reads "(2H, J(H,P) = 12.0 Hz, s)" as a singlet, not a P', () => {
    expect(peakMultiplicity('2H, J(H,P) = 12.0 Hz, s')).toBe('s');
    expect(peakMultiplicity('2H, J(H,D) = 2.0 Hz')).toBe('');
  });
});

describe('Deuterated names written inside brackets or with a note', () => {
  it('reads "1H (d6-acetone)", "d-chloroform (1H)" and "(d6-DMSO)" as deuterated', () => {
    for (const v of ['1H (d6-acetone)', 'd-chloroform (1H)', '1H (d6-DMSO)', ' d-chloroform ']) expect(looksDeuterated(v), v).toBe(true);
  });
  it('still reads "D-glucose", "d-limonene" and "1H (acetone)" as no deuterated name', () => {
    for (const v of ['D-glucose', 'd-limonene', '1H (acetone)', 'd-chloroformate']) expect(looksDeuterated(v), v).toBe(false);
  });
  it('treats a Solvent column of d6-DMSO beside columns "1H (d6-DMSO)" and "1H (d6-acetone)" as a column per solvent', () => {
    // (acetone CH3 in DMSO-d6 is 2.09 ppm, Fulmer et al., Organometallics 2010, 29, 2176, Table 1; the other column's 2.05 is a placeholder)
    const table = JSON.stringify([{ id: 't', title: 'Example', columns: [
      { key: 'n', label: 'Compound' }, { key: 's', label: 'Solvent' },
      { key: 'a', label: '1H (d6-DMSO)', shift: '1H' }, { key: 'b', label: '1H (d6-acetone)', shift: '1H' },
    ], rows: [{ n: 'Acetone', s: 'd6-DMSO', a: '2.09', b: '2.05' }] }]);
    // the acetone-d6 column's 2.05 is not offered for DMSO-d6 (it is a column per solvent)
    expect(importedPeaks(table, 'DMSO-d6', '1H').map((p) => p.shift)).toEqual([2.09]);
  });
});

describe('Check NMR Data live readout subscripts a solvent formula', () => {
  it('writes CD₃NO₂ with subscripts, as the solvent note does', () => {
    const src = readFileSync('src/ui/nmr-panel.ts', 'utf8');
    const read = /private readNote\(st: CheckState\): string \{[\s\S]*?\n  \}/.exec(src)![0];
    expect(read).toContain('subscripted(l.solvent)');
    expect(read).not.toContain('solventLabel(l.solvent)');
    expect(solventNote('CD3NO2', 'CDCl3')).toContain('CD₃NO₂');
  });
});

describe('The note on NMR ranges not kept stays up for as many sentences as it says', () => {
  it('stays longer for two nuclei with one problem each, and not for one nucleus with two', async () => {
    const { nmrRangeNoteMs } = await import(/* @vite-ignore */ '../src/ui/nmr-settings');
    expect((nmrRangeMessage(['1H', '13C'], []).match(/wasn't changed/g) ?? []).length).toBe(2);
    expect(nmrRangeNoteMs(['1H', '13C'], [])).toBe(9000);
    expect(nmrRangeNoteMs(['1H'], ['1H'], ['1H'])).toBe(6000);
    expect(nmrRangeNoteMs([], [])).toBe(6000);
    expect(readFileSync('src/main.ts', 'utf8')).toContain('nmrRangeNoteMs(bad, far, blank)');
  });
});

describe('What\'s New entry of the NMR lows (the change file itself)', () => {
  const lines = readFileSync('changes/b-nmr-lows-1305.md', 'utf8').split('\n').filter(Boolean);
  it('names the button as the app does, with subscripts in formulas and the Settings path', () => {
    const all = lines.join('\n');
    expect(all).not.toMatch(/Copy as SI text/);
    expect(all).not.toMatch(/\bCH3OD\b|\bCD3OD\b|nitromethane-d3|\[D6\]/);
    expect(all).toContain('Settings ▸ NMR Prediction');
  });
  it('says what happens to "400mhz"', () => {
    expect(lines.find((l) => l.includes('400mhz'))).toMatch(/"400mhz" is written "400 MHz"/);
  });
});
