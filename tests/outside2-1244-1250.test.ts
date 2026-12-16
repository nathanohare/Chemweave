// @vitest-environment jsdom
// Outside review of PRs 1244 (chemistry file formats, NMR reading) and 1250 (NMR, density, adducts,
// exchangeable hydrogens). One describe for each line of changes/b-outside2-1244-1250.md, in the same
// order; each has a test that fails on the code before it. Every file, drawing and report is made up
// here in code. No expected value is taken from running the code under test: it is what was typed in,
// a value from the cited source, or two results of the program that must agree.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile, readMrv } from '../src/io/chem-formats';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { ionCounts, labeledLoss } from '../src/chem/analysis';
import { peakCount, peakMultiplicity, plainDigits } from '../src/chem/nmr/peak-details';
import { looksDeuterated, namesSolvent, nmrSolventOf, isNmrSolventName } from '../src/chem/nmr/known-peaks';
import { frequencyWritten, reportFrequency, withoutFrequencies } from '../src/chem/nmr/frequency';
import * as siNmr from '../src/si/nmr';
import { parseAdduct } from '../src/chem/hrms';
import { propertyValue, type MolProps } from '../src/sheet/properties';
import { isotopeValue } from '../src/sheet/isotopes';
import { countElectrons } from '../src/chem/electrons';
import { checkRows, isExchangeableH } from '../src/ui/nmr-panel';
import type { JGraph } from '../src/chem/nmr/coupling';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

/** A V2000 molblock read back: element symbols and bonds [a, b, type] by atom number (from 1), and charges. */
const readBlock = (molblock: string) => {
  const lines = molblock.split('\n');
  const nAtoms = +lines[3].slice(0, 3), nBonds = +lines[3].slice(3, 6);
  const sym = (k: number) => lines[3 + k].slice(31, 34).trim();
  const bonds = lines.slice(4 + nAtoms, 4 + nAtoms + nBonds).map((l) => [+l.slice(0, 3), +l.slice(3, 6), +l.slice(6, 9)]);
  const charges = new Map<number, number>();
  for (const l of lines) if (l.startsWith('M  CHG')) { const f = l.trim().split(/\s+/).slice(3); for (let i = 0; i + 1 < f.length; i += 2) charges.set(+f[i], +f[i + 1]); }
  return { sym, bonds, charges, nAtoms };
};

describe('Canvas ▸ a metal label bonded to a later atom of a donor label', () => {
  // AlCl3 accepting the lone pair of the O of formaldehyde, H2C=O (PubChem CID 712), drawn as a plain line to the
  // label CH2O at its O (character 3, counted from 0): a Lewis adduct, H2C=O⁺–Al⁻Cl3, the O keeping its double bond
  // to C (IUPAC Compendium of Chemical Terminology, "Lewis adduct", doi:10.1351/goldbook.L03513)
  const drawn = (donor: string, endAttach: number) => {
    const d = newDoc();
    d.edit('Draw', () => {
      const al = d.addAtom(0, 0, 6, { label: 'AlCl3' }), l = d.addAtom(30, 0, 6, { label: donor });
      d.addBond(al.id, l.id, 1, 'solid', { endAttach });
    });
    return d;
  };
  it('writes H2C=O⁺–Al⁻ for the engine, with the bond at the O and the C=O double bond kept', () => {
    const d = drawn('CH2O', 3);
    const m = readBlock(toMolfile(d, [...d.atoms.keys()]).molblock);
    const at = (s: string) => [...Array(m.nAtoms).keys()].map((k) => k + 1).find((k) => m.sym(k) === s)!;
    const al = at('Al'), o = at('O'), c = at('C');
    const bond = (x: number, y: number) => m.bonds.find(([a, b]) => (a === x && b === y) || (a === y && b === x))?.[2];
    expect(bond(al, o)).toBe(1);
    expect(bond(c, o)).toBe(2);
    expect(bond(al, c)).toBeUndefined();
    expect([...m.charges].map(([k, q]) => [m.sym(k), q]).sort()).toEqual([['Al', -1], ['O', 1]]);
  });
  it('keeps the S=O of a Me2SO label bonded at its O', () => {
    // dimethyl sulfoxide, (CH3)2S=O (PubChem CID 679), giving AlCl3 the lone pair of its O
    const d = drawn('Me2SO', 4);
    const m = readBlock(toMolfile(d, [...d.atoms.keys()]).molblock);
    const at = (s: string) => [...Array(m.nAtoms).keys()].map((k) => k + 1).find((k) => m.sym(k) === s)!;
    const bond = (x: number, y: number) => m.bonds.find(([a, b]) => (a === x && b === y) || (a === y && b === x))?.[2];
    expect(bond(at('S'), at('O'))).toBe(2);
    expect(bond(at('Al'), at('O'))).toBe(1);
  });
});

describe('Files ▸ a group with no bond out of it keeps its map number on the right atom', () => {
  // (no source needed: a made-up V3000 file of carbon dioxide, O=C=O, as a superatom group CO2 with no bond out
  // of it; the last number of an atom line is its atom-atom map. The label CO2 on its own is read O, C, O, so its
  // first atom is an O: a map on the C, listed first, would move to an O)
  const v3 = (first: 'O' | 'C') => [
    'CO2', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 1 0 0', 'M  V30 BEGIN ATOM',
    ...(first === 'O' ? ['M  V30 1 O 0 0 0 7', 'M  V30 2 C 1 0 0 0', 'M  V30 3 O 2 0 0 0'] : ['M  V30 1 C 1 0 0 7', 'M  V30 2 O 0 0 0 0', 'M  V30 3 O 2 0 0 0']),
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...(first === 'O' ? ['M  V30 1 2 1 2', 'M  V30 2 2 2 3'] : ['M  V30 1 2 2 1', 'M  V30 2 2 1 3']), 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 1 2 3) LABEL=CO2', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('keeps the group drawn out when the mapped atom listed first is the C', () => {
    const m = readMolfile(v3('C'))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['C', 'O', 'O']);
    expect(m.atoms[0].map).toBe(7);
  });
  it('keeps a Marvin group drawn out too, its map number on its C', () => {
    const mrv = '<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="r1" elementType="R" sgroupRef="sg1" x2="0" y2="0"/>'
      + '<molecule id="sg1" role="SuperatomSgroup" title="CO2"><atomArray atomID="c1 o1 o2" elementType="C O O" x2="0 1 -1" y2="0 -1 -1" mrvMap="5 0 0"/>'
      + '<bondArray><bond atomRefs2="c1 o1" order="2"/><bond atomRefs2="c1 o2" order="2"/></bondArray></molecule></molecule></MChemicalStruct></MDocument></cml>';
    const m = readMrv(mrv)!.mols[0];
    expect(m.atoms.find((a) => a.map)?.sym).toBe('C');
  });
  it('still makes the label when the mapped atom is the label’s first, an O', () => {
    const m = readMolfile(v3('O'))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['CO2']);
    expect(m.atoms[0].map).toBe(7);
  });
});

describe('Check NMR Data ▸ a heading with a compound number and a note in brackets', () => {
  it('reads "of 3 (major isomer)" as part of the heading, with its frequency and solvent, not as a peak', () => {
    // (no source needed: a made-up report; 400 MHz and CDCl3 as typed)
    const lists = parsePeakLists('1H NMR (400 MHz, CDCl3) of 3 (major isomer) δH 7.26 (s, 1H), 2.10 (s, 3H).');
    expect(lists).toHaveLength(1);
    expect(lists[0].sf).toBe(400);
    expect(lists[0].solvent).toBe('CDCl3');
    expect(lists[0].peaks.map((p) => p.value)).toEqual([7.26, 2.1]);
  });
  it('reads it so with no δ after it, with a colon, or with no shift at all before the next list', () => {
    const peaks = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
    expect(peaks('1H NMR (400 MHz, CDCl3) of compound 3 (major) 7.26 (s, 1H), 2.10 (s, 3H).')).toEqual([[7.26, 2.1]]);
    expect(peaks('1H NMR (400 MHz, CDCl3) of 3 (major): 7.26 (s, 1H), 2.10 (s, 3H).')).toEqual([[7.26, 2.1]]);
    expect(peaks('1H NMR spectrum of 3 (major)\n7 (s, 1H), 2 (s, 3H).')).toEqual([[7, 2]]);
    expect(peaks('1H NMR (400 MHz, CDCl3) of 3 (major isomer)\n13C NMR (101 MHz, CDCl3) δ 170.5, 21.0.')).toEqual([[170.5, 21]]);
  });
  it('is read so by the SI Project checks, and a peak’s own brackets are never taken for a note', async () => {
    const at = '../src/chem/nmr/frequency';
    const { withoutHeadingNote } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/nmr/frequency');
    expect(siNmr.peaks('1H NMR (400 MHz, CDCl3) of 3 (major isomer) 7.26 (s, 1H), 2.10 (s, 3H).').map((p) => p.shift)).toEqual([7.26, 2.1]);
    expect(withoutHeadingNote('7.26 (s, 1H, CH of 3 (br))')).toBe('7.26 (s, 1H, CH of 3 (br))');
  });
  it('reads a long text with the same start of a note quickly', async () => {
    const at = '../src/chem/nmr/frequency';
    const { withoutHeadingNote } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/nmr/frequency');
    const t = 'of 1 ('.repeat(30000);
    const t0 = performance.now();
    withoutHeadingNote(t);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('Check NMR Data ▸ a J label with a horizontal bar', () => {
  it('reads J for "J 19F―1H = 47.4 Hz" as for a hyphen', () => {
    // (no source needed: 47.4 Hz as typed)
    for (const dash of ['\u2015', '\u2012', '-']) {
      const lists = parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 4.50 (d, J 19F${dash}1H = 47.4 Hz, 2H).`);
      expect(lists[0].peaks[0].j, JSON.stringify(dash)).toEqual([47.4]);
    }
  });
  it('takes its value out of the shifts when it decides whether a list is 1H or 13C', () => {
    // (a list with no nucleus named: a 245.0 Hz coupling is no shift above 20 ppm, so the list stays 1H)
    for (const dash of ['\u2015', '\u2012', '-']) expect(parsePeakLists(`δ 4.50 (d, J 19F${dash}1H = 245.0 Hz, 2H).`)[0].nuc, JSON.stringify(dash)).toBe('1H');
  });
});

describe('NMR ▸ a frequency after a comma', () => {
  it('reads "CDCl3,400,13 MHz" as 400.13 MHz, its comma after the solvent a separator', () => {
    // (no source needed: the frequency as typed)
    expect(frequencyWritten('1H NMR, CDCl3,400,13 MHz')).toBe('400.13');
    expect(siNmr.frequency('1H NMR CDCl3,400,13 MHz δ 1.0 (s, 3H)')).toBe(400.13);
  });
  it('reads "1,000 MHz" and "1,200 MHz" whole', () => {
    expect(frequencyWritten('1,000 MHz')).toBe('1000');
    expect(frequencyWritten('1H NMR, 1,200 MHz, CDCl3')).toBe('1200');
    expect(siNmr.frequency('1H NMR (1,200 MHz, CDCl3) δ 1.0 (s, 3H)')).toBe(1200);
    expect(parsePeakLists('13C NMR, 1,200 MHz, CDCl3 170.5, 21.0.')[0].sf).toBe(1200);
  });
  it('reads a group of thousands whole only for a lone 1 and a frequency spectrometers reach', () => {
    // (the highest commercial high-resolution NMR frequency is 1.2 GHz: 1,400 MHz is none, its 400 is the frequency)
    expect(frequencyWritten('a magnet of 1,400 MHz')).toBe('400');
    for (const [t, f] of [['(3,400 MHz)', '400'], ['H-2,400 MHz', '400'], ['2,2,400 MHz', '400'], ['0,400 MHz', '400'], ['5,400.13 MHz', '400.13'], ['13C NMR 170,1,125 MHz', '125']]) expect(frequencyWritten(t), t).toBe(f);
    expect(frequencyWritten('compound 2,400 MHz')).toBe('400');
    expect(frequencyWritten('9:1,400 MHz')).toBe('400');
    expect(frequencyWritten('13C NMR 170,5,125 MHz')).toBe('125');
    expect(frequencyWritten('1,300 MHz')).toBe('1300');
    expect(withoutFrequencies('compound 2,400 MHz δ 1.0')).toMatch(/compound 2/);
    expect(withoutFrequencies('ratio 9:1,400 MHz')).toMatch(/9:1/);
  });
  it('still reads a shift then a frequency, and a decimal comma', () => {
    expect(frequencyWritten('128.45,100 MHz')).toBe('100');
    expect(frequencyWritten('(400,13 MHz, CDCl3)')).toBe('400.13');
  });
});

describe('Check NMR Data ▸ a five-digit number before MHz in brackets', () => {
  it('reads no frequency from "(12345 MHz, CDCl3)", as the SI Project checks do', () => {
    const lists = parsePeakLists('1H NMR (12345 MHz, CDCl3) δ 7.26 (s, 1H).');
    expect(lists[0].sf).toBeUndefined();
    expect(reportFrequency('1H NMR (12345 MHz, CDCl3) δ 7.26 (s, 1H).')).toBeNull();
    expect(reportFrequency('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).')).toBe('400');
  });
  it('reads none from "12345 MHz" outside brackets either, and leaves the shifts as they are', () => {
    const lists = parsePeakLists('13C NMR 12345 MHz δ 170.5, 21.0.');
    expect(lists[0].sf).toBeUndefined();
    expect(lists[0].peaks.map((p) => p.value)).toEqual([170.5, 21]);
  });
});

describe('NMR ▸ a frequency glued to a solvent outside brackets', () => {
  it('takes "CDCl3,100.6 MHz" and "100.6 MHzCDCl3" out of the shifts', () => {
    // (no source needed: 100.6 MHz as typed, which the frequency reader reads too)
    expect(frequencyWritten('CDCl3,100.6 MHz')).toBe('100.6');
    expect(withoutFrequencies('CDCl3,100.6 MHz')).not.toMatch(/100/);
    expect(withoutFrequencies('100.6 MHzCDCl3')).not.toMatch(/100/);
    for (const t of ['13C NMR CDCl3,100.6 MHz 170.5, 21.0.', '13C NMR 100.6 MHzCDCl3 170.5, 21.0.']) {
      expect(parsePeakLists(t)[0].peaks.map((p) => p.value), t).toEqual([170.5, 21]);
    }
  });
});

describe('NMR ▸ a frequency written after a shift and a comma', () => {
  it('takes "128.45,100 MHz" out of the shifts as frequencyWritten reads it, and "600 MHzs" is no frequency', () => {
    // (no source needed: the numbers as typed)
    expect(frequencyWritten('13C NMR δ 128.45,100 MHz')).toBe('100');
    expect(withoutFrequencies('128.45,100 MHz')).not.toMatch(/100/);
    let found: number | undefined;
    withoutFrequencies('13C NMR δ 170.5, 128.45,100 MHz', (f) => { found = f; });
    expect(found).toBe(100);
    expect(frequencyWritten('600 MHzs')).toBeNull();
    expect(withoutFrequencies('600 MHzs')).toMatch(/600/);
  });
});

describe('NMR ▸ a hydrogen count after a J label with a comma or square brackets', () => {
  it('reads 2H after "J ¹H,¹⁹F = 47.4 Hz"', () => {
    // (no source needed: 2H as typed)
    expect(peakCount('d, J ¹H,¹⁹F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 1H,19F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 7Hz, 2H', 'H')).toBe(2);
  });
  it('reads the count after a label with a mass number on one nucleus only, or in curly brackets', () => {
    // (no source needed: the counts as typed)
    expect(peakCount('d, J 1H,F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 13C,F = 245 Hz, 1C', 'C')).toBe(1);
    expect(peakCount('d, J ¹H,F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 1H;19F = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J {1H,19F} = 47.4 Hz, 2H', 'H')).toBe(2);
    expect(peakCount('d, J 2H, 3H', 'H')).toBe(2);
    expect(peakCount('d, J 7.5, 2H', 'H')).toBe(2);
  });
  it('reads no count from "J[13C,19F]"', () => {
    expect(peakCount('d, J[13C,19F] = 245 Hz', 'C')).toBeNull();
    expect(peakCount('d, J[1H,19F] = 47 Hz, 2H', 'H')).toBe(2);
  });
  it('strips "J[" quickly in a long text with no closing bracket', () => {
    const t = 'J['.repeat(20000);
    const t0 = performance.now();
    peakCount(t, 'H');
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('NMR ▸ a multiplicity after a J label in brackets and an unclosed bracket', () => {
  it('reads s, not P, from "2H, J(H,P) = 12.0 Hz, s (broad"', () => {
    // (no source needed: the multiplicity as typed)
    expect(peakMultiplicity('2H, J(H,P) = 12.0 Hz, s (broad')).toBe('s');
    expect(peakMultiplicity('2H, J_{H,P} = 12.0 Hz, s')).toBe('s');
  });
  it('reads it so in Check NMR Data and the SI Project checks, for a last peak whose bracket is never closed', () => {
    const t = '1H NMR (400 MHz, CDCl3) δ 4.50 (2H, J(H,P) = 12.0 Hz, s (broad';
    expect(parsePeakLists(t)[0].peaks[0].mult).toBe('s');
    expect(siNmr.multiplicity({ shift: 4.5, end: null, details: '2H, J(H,P) = 12.0 Hz, s (broad' })).toBe('s');
  });
});

describe('NMR ▸ a deuterated solvent written after another word with a deuterium note', () => {
  it('finds the solvent past the first word that looks like one', () => {
    expect(looksDeuterated('1H (product(d), acetone(d6))')).toBe(true);
    expect(looksDeuterated('1H recorded THF(d8)')).toBe(true);
    expect(looksDeuterated('D-glucose')).toBe(false);
  });
  it('reads a very long word quickly', () => {
    const t = 'a'.repeat(100000);
    const t0 = performance.now();
    looksDeuterated(t);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('NMR ▸ d-DMSO, d-acetone and benzene (d6) as solvent names', () => {
  it('names the deuterated solvent', () => {
    // (no source needed: the solvent names as typed; d- before a name says it is deuterated)
    expect(nmrSolventOf('d-DMSO')).toBe('DMSO-d6');
    expect(nmrSolventOf('d-acetone')).toBe('acetone-d6');
    expect(isNmrSolventName('d-DMSO')).toBe(true);
    expect(namesSolvent('1H benzene (d6)')).toBe(true);
    expect(nmrSolventOf('D-glucose')).toBeNull();
  });
  it('takes a count before the dash only when it is the solvent’s own', () => {
    // (no source needed: the count is the one in the formula, (CD3)2SO and C6D6 six, CD3OD four, CDCl3 one)
    expect(nmrSolventOf('d6-DMSO')).toBe('DMSO-d6');
    expect(nmrSolventOf('d6-benzene')).toBe('C6D6');
    expect(nmrSolventOf('d4-methanol')).toBe('CD3OD');
    expect(nmrSolventOf('d1-methanol')).toBeNull();
    expect(nmrSolventOf('d3-methanol')).toBeNull();
    expect(nmrSolventOf('d5-benzene')).toBeNull();
    expect(nmrSolventOf('d1-chloroform')).toBe('CDCl3');
  });
  it('agrees on "d- acetone" in both readers', () => {
    expect(nmrSolventOf('d- acetone')).toBe('acetone-d6');
    expect(isNmrSolventName('d- acetone')).toBe(true);
  });
});

describe('Files ▸ a group with an atom list that starts with hydrogen', () => {
  // (no source needed: a made-up V3000 file of an OH superatom group on a carbon whose H is an atom list [H,F])
  const v3 = (third: string) => [
    'OH', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1 0 0 0', `M  V30 3 ${third} 2 0 0 0`,
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(2 2 3) XBONDS=(1 1) LABEL=OH', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('keeps the group drawn out, with its list', () => {
    const m = readMolfile(v3('[H,F]'))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['C', 'O', 'H']);
    expect(m.atoms[2].list).toBe(true);
  });
  it('still makes the label for a plain H', () => {
    expect(readMolfile(v3('H'))!.atoms.map((a) => a.sym)).toEqual(['C', 'OH']);
  });
});

describe('NMR ▸ a long run of superscript digits', () => {
  it('is read quickly', () => {
    const t = '¹'.repeat(50000) + 'x';
    const t0 = performance.now();
    expect(plainDigits(t)).toBe(t);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(plainDigits('¹³C NMR')).toBe('13C NMR');
  });
});

describe('Analysis ▸ [M−H−D]²⁻ of a molecule with no D', () => {
  it('gives no ion for CT4', () => {
    // (no source needed: CT4 has no H and no D, so the adduct takes away atoms it does not have)
    expect(ionCounts(new Map([['C', 1], ['[3H]', 4]]), parseAdduct('[M-H-D]2-'))).toBeNull();
    expect(ionCounts(new Map([['C', 1], ['[3H]', 2], ['O', 1]]), parseAdduct('[M-H-D]2-'))).toBeNull();
  });
});

describe('Analysis ▸ the HRMS m/z of [M−H+D]⁻ of a fully deuterated compound', () => {
  // Masses (u) from the Atomic Mass Evaluation AME2020 (Chinese Physics C 2021, 45, 030003): 2H 2.01410177812;
  // 12C is 12 u by definition; the electron 5.48579909065e-4 u (CODATA 2018, Rev. Mod. Phys. 2021, 93, 025010).
  // CD4 losing a D and gaining a D is CD4 with one electron more.
  const D2 = 2.01410177812, ELECTRON = 5.48579909065e-4;
  const exact = 12 + 4 * D2;
  const props: MolProps = { formula: 'CD4', mw: exact, exact, charge: 0, smiles: '[2H]C([2H])([2H])[2H]', inchikey: '', clogp: null, tpsa: 0, hbd: 0, hba: 0, rotb: 0 };
  it('is the mass of CD4 and an electron', () => {
    expect(propertyValue('HRMS', props, ['[M-H+D]-']) as number).toBeCloseTo(exact + ELECTRON, 6);
  });
});

describe('Analysis ▸ the mass lost with atoms of a label written [2H], or of a label with no mass in the table', () => {
  it('weighs a D lost from a molecule typed with [2H] as the adduct’s own D: nothing more is lost', () => {
    // (no source needed: [M-D]- of CD4 typed as C and four [2H] takes one D, which the adduct names itself, so no
    // other labeled atom is lost and nothing is added to the mass)
    const mol = new Map([['C', 1], ['[2H]', 4]]);
    const adduct = parseAdduct('[M-D]-');
    const ion = ionCounts(mol, adduct)!;
    expect(labeledLoss(mol, ion, 1, adduct)).toBe(0);
  });
  it('gives no loss, not none, when the atoms lost are of a label the table has no mass for', () => {
    // (14C is a radionuclide the isotope table has no mass for; a molecule of 14C and O losing its carbon)
    expect(labeledLoss(new Map([['[14C]', 1], ['O', 1]]), new Map([['O', 1]]), 1)).toBeNull();
  });
});

describe('Analysis ▸ the electron count of a salt whose counterion was drawn first', () => {
  it('counts the metal of the complex, not the bromide', async () => {
    const at = '../src/chem/electrons';
    const { countSaltElectrons } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/electrons');
    // cisplatin, Pt(NH3)2Cl2, a square-planar platinum(II) complex of 16 valence electrons (d8 and four ligands of two
    // electrons each; the 16-electron rule for square-planar d8 complexes, Inorganic Chemistry, 5th ed., Pearson, 2014); a bromide drawn
    // before it in the same salt must not be the one counted
    const d = newDoc();
    let br = 0, pt = 0;
    d.edit('Draw', () => {
      br = d.addAtom(-60, 0, 35, { charge: -1 }).id;
      pt = d.addAtom(0, 0, 78).id;
      // (two chlorides, X ligands, and two ammonia molecules, L ligands, each a dative bond from its N)
      for (const [x, y] of [[20, 0], [-20, 0]] as const) d.addBond(pt, d.addAtom(x, y, 17).id, 1);
      for (const [x, y] of [[0, 20], [0, -20]] as const) d.addBond(d.addAtom(x, y, 7).id, pt, 1, 'dative');
    });
    const ids = [br, ...[...d.atoms.keys()].filter((k) => k !== br)];
    const got = countSaltElectrons(d, ids);
    expect(got).toHaveLength(1);
    expect(got[0].electrons).toBe(16);
    // (and the platinum atom's own structure first gives the same)
    expect(countElectrons(d, pt)[0].electrons).toBe(16);
  });
});

describe('Check Data ▸ a hydrogen on Si, P or B has no predicted pattern to compare', () => {
  it('compares no multiplicity or J for Si-H, P-H and B-H, and keeps them for C-H and O-H', () => {
    const els = ['Si', 'P', 'B', 'O', 'C'];
    const graph: JGraph = { atoms: els.map((el) => ({ el, arom: false, h: 1 })), bonds: [] };
    const rows = els.map((el, i) => ({ atoms: [i], numbers: [i + 1], label: `${el}H`, hCount: 1, h1: { value: 2, spread: 1 }, mult: el === 'C' ? 'd' : 'br s', j: el === 'C' ? [7] : [] }));
    const got = checkRows({ rows: rows as never, graph }, '1H').rows;
    expect(got.map((r) => r.mult)).toEqual([undefined, undefined, undefined, 'br s', 'd']);
    expect(got[4].j).toEqual([7]);
  });
  it('reports no "predicted br s" for a P-H doublet in Check Data’s own output', () => {
    // (no source needed: a made-up phosphine hydrogen, δ 2.0, written as the doublet it is; P-H couplings are large)
    const graph: JGraph = { atoms: [{ el: 'P', arom: false, h: 1 }], bonds: [] };
    const rows = [{ atoms: [0], numbers: [1], label: 'PH', hCount: 1, h1: { value: 2, spread: 1 }, mult: 'br s', j: [] }];
    const predicted = checkRows({ rows: rows as never, graph }, '1H').rows;
    const peak = { value: 2, lo: 2, hi: 2, text: '2.00 (d, J = 190 Hz, 1H)', mult: 'd', j: [190], n: 1 };
    const res = checkData({ nuc: '1H', peaks: [peak] }, predicted);
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].pattern).toBeUndefined();
  });
});

describe('Lab Calculator and Knowledge Base ▸ a density with a temperature after a comma, or a decimal comma in a range', () => {
  it('reads "0.98,20 °C" and "Specific gravity: 0.98,20 °C" as 0.98', () => {
    // (no source needed: the value as typed, 20 °C its temperature)
    expect(readDensity(['0.98,20 °C'])).toBe(0.98);
    expect(readDensity(['Specific gravity: 0.98,20 °C'])).toBe(0.98);
    expect(readDensity(['Relative density: 1.25,20 °C'])).toBe(1.25);
    expect(readDensity(['Specific gravity: 1,25'])).toBeNull();
    expect(densityCell('1.25,20 °C')?.value).toBe(1.25);
  });
  it('does not read "1–1,25 g/mL" as 1', () => {
    expect(densityCell('1–1,25 g/mL')?.value ?? null).toBeNull();
    expect(densityCell('1–2,5 g/mL')?.value ?? null).toBeNull();
    expect(densityCell('1.0–1.2 g/mL')?.value).not.toBeNull();
  });
  it('reads a comma after a decimal number as a separator only before a temperature', () => {
    // (no source needed: the numbers as typed)
    for (const t of ['1.0,5%', '1.5,3.0 g/mL', '0.9,5 g/mL', '1.2,000 kg/m3', '2.5,10 mm Hg', 'Density: 1.2,3 g/mL']) {
      expect(densityCell(t)?.value ?? null, t).toBeNull();
      expect(readDensity([t]), t).toBeNull();
    }
    expect(readDensity(['Specific gravity: 1.5,3.0'])).toBeNull();
    expect(densityCell('1.25,20 °C')?.value).toBe(1.25);
    expect(densityCell('1.25, 25 deg C')?.value).toBe(1.25);
    expect(readDensity(['1.25,293 K'])).toBe(1.25);
  });
});

describe('Check Data ▸ the hydrogen of a hydrogen halide is exchangeable', () => {
  it('treats an H on F, Cl, Br or I as exchanging', () => {
    // the hydrogen halides are Brønsted acids whose H exchanges with a protic or deuterated solvent (IUPAC
    // Compendium of Chemical Terminology, "Brønsted acid", doi:10.1351/goldbook.B00744)
    const els = ['F', 'Cl', 'Br', 'I', 'C'];
    const graph: JGraph = { atoms: els.map((el) => ({ el, arom: false, h: 1 })), bonds: [] };
    expect(els.map((_, i) => isExchangeableH(graph, i))).toEqual([true, true, true, true, false]);
  });
});

describe('Spreadsheet ▸ the error for an adduct that takes away too much', () => {
  it('says it removes atoms the molecule does not have, or every atom of it', () => {
    const want = /removes atoms the molecule does not have, or every atom of it/;
    const v = isotopeValue('ISOMZ', { formula: 'H2O' }, '[M-H2O]+', 0) as { message?: string };
    expect(JSON.stringify(v)).toMatch(want);
    // (water, H2O: 2 × 1.00782503223 + 15.99491461957 u, AME2020, Chinese Physics C 2021, 45, 030003)
    const exact = 2 * 1.00782503223 + 15.99491461957;
    const props: MolProps = { formula: 'H2O', mw: exact, exact, charge: 0, smiles: 'O', inchikey: '', clogp: null, tpsa: 0, hbd: 0, hba: 0, rotb: 0 };
    expect(JSON.stringify(propertyValue('HRMS', props, ['[M-H2O]+']))).toMatch(want);
  });
});
