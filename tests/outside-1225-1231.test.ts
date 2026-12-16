// @vitest-environment jsdom
// Outside review of PRs 1225 (chemistry file formats) and 1231 (NMR). Every file and drawing is built
// in the tests. Chemistry: carbon dioxide O=C=O, carbon disulfide S=C=S and sulfur trioxide are neutral
// molecules whose atoms keep their own bonds when one gives a metal a lone pair (PubChem CIDs 280, 6348,
// 24682); an amine's N gives a lone pair to a metal as a sigma donor and aluminum takes it as a Lewis
// acid (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 9). Molfile bond type 9 is a
// coordination bond (BIOVIA CTfile Formats, 2020).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { toMolfile } from '../src/chem/molfile';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakMultiplicity, peakCount, plainJSpaces } from '../src/chem/nmr/peak-details';
import { importedPeaks, looksDeuterated } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { formatNmr, plain } from '../src/si/format';
import { solventNote, peakReadNote } from '../src/ui/nmr-panel';
import { nmrConditions } from '../src/si/spectra';
import type { SiCompound } from '../src/si/project';
import { nmrRangeMessage } from '../src/ui/nmr-settings';
import { readMolfile, readMrv, readScene, writeMolFile, writeMrvFile } from '../src/io/chem-formats';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

describe('Marvin groups: many placeholders for one big group', () => {
  // (no source needed: a made-up file of one group of K atoms, whose attachment point is the last atom, and M
  // placeholders that name it; the group's attachment row is looked for in its AttachmentPointArray)
  const K = 3000, M = 40;
  const ids = Array.from({ length: K }, (_, k) => `g${k}`);
  const group = `<molecule id="sg1" role="SuperatomSgroup" title="Big"><atomArray atomID="${ids.join(' ')}" elementType="${ids.map(() => 'C').join(' ')}" x2="${ids.map((_, k) => k).join(' ')}" y2="${ids.map(() => 0).join(' ')}"/><bondArray>${ids.slice(1).map((id, k) => `<bond atomRefs2="${ids[k]} ${id}" order="1"/>`).join('')}</bondArray><AttachmentPointArray><attachmentPoint atom="${ids[K - 1]}" order="1" bond="b0"/></AttachmentPointArray></molecule>`;
  const rs = Array.from({ length: M }, (_, k) => `r${k}`);
  const mrv = `<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => 'sg1').join(' ')}" x2="0 ${rs.map((_, k) => k + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="c ${r}" order="1"/>`).join('')}</bondArray>${group}</molecule></MChemicalStruct></MDocument></cml>`;
  it('looks for the attachment atom once, not once for each placeholder', () => {
    // (a local spy on the reader of an attachment point's atom, thrown from after a few passes over the group's atoms)
    const real = Element.prototype.getAttribute;
    let looks = 0;
    Element.prototype.getAttribute = function (this: Element, name: string) {
      if (name === 'atom' && ++looks > 4 * K) throw new Error('too many looks at the attachment points');
      return real.call(this, name);
    };
    try { readMrv(mrv); } finally { Element.prototype.getAttribute = real; }
    // (one pass over the group's atoms to find its attachment atom)
    expect(looks).toBeLessThanOrEqual(2 * K);
  });
});

/** A label joined to a palladium by a dative bond, the label's first atom giving the pair. */
const onPd = (label: string, extra: Record<string, unknown> = {}, z = 6) => {
  const d = newDoc();
  d.edit('Draw', () => { const pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, z, { label, ...extra }).id; d.addBond(lab, pd, 1, 'dative'); });
  return d;
};

/** A V2000 molblock read back: element symbols, charges by atom number (from 1) and bonds [a, b, type]. */
const readBlock = (molblock: string) => {
  const lines = molblock.split('\n');
  const nAtoms = +lines[3].slice(0, 3), nBonds = +lines[3].slice(3, 6);
  const sym = (k: number) => lines[3 + k].slice(31, 34).trim();
  const bonds = lines.slice(4 + nAtoms, 4 + nAtoms + nBonds).map((l) => [+l.slice(0, 3), +l.slice(3, 6), +l.slice(6, 9)]);
  const charges = new Map<number, number>();
  for (const l of lines) if (l.startsWith('M  CHG')) { const f = l.trim().split(/\s+/).slice(3); for (let i = 0; i + 1 < f.length; i += 2) charges.set(+f[i], +f[i + 1]); }
  return { sym, bonds, charges, nAtoms };
};

describe('a bond from a metal-first label to a later atom of a donor label', () => {
  // the label AlCl3 accepting the pair of the N of CH2NH2 (a plain line drawn to the N, character 3), or
  // the first atom of NH3 (the donor's own first atom)
  const drawn = (donor: string, endAttach?: number) => {
    const d = newDoc();
    d.edit('Draw', () => {
      const al = d.addAtom(0, 0, 6, { label: 'AlCl3' }), l = d.addAtom(30, 0, 6, { label: donor });
      d.addBond(al.id, l.id, 1, 'solid', endAttach ? { endAttach } : {});
    });
    return d;
  };
  for (const files of [false, true]) {
    const where = files ? 'a saved file' : 'the molblock for the engine';
    it(`${where}: an ordinary bond from the N to the Al, with the + on the N and the − on the Al`, () => {
      const m = readBlock(toMolfile(drawn('CH2NH2', 3), [...drawn('CH2NH2', 3).atoms.keys()], '', files ? { files: true } : {}).molblock);
      const al = [...Array(m.nAtoms).keys()].map((k) => k + 1).find((k) => m.sym(k) === 'Al')!;
      const toAl = m.bonds.filter(([a, b]) => (a === al || b === al) && m.sym(a === al ? b : a) !== 'Cl');
      // (no coordination bond, type 9, which a four-bonded aluminum can't take: the engine refuses the molecule)
      expect(toAl.map(([a, b, t]) => [m.sym(a === al ? b : a), t])).toEqual([['N', 1]]);
      const charged = [...m.charges].map(([k, q]) => [m.sym(k), q]).sort();
      expect(charged).toEqual([['Al', -1], ['N', 1]]);
    });
  }
  it('a donor bonded at its first atom still gets the ate charges (NH3 on AlCl3: N⁺–Al⁻)', () => {
    const d = drawn('NH3');
    const m = readBlock(toMolfile(d, [...d.atoms.keys()]).molblock);
    expect([...m.charges].map(([k, q]) => [m.sym(k), q]).sort()).toEqual([['Al', -1], ['N', 1]]);
    expect(m.bonds.some(([, , t]) => t === 9)).toBe(false);
  });
});

describe('a dative-joined CO2 label with an isotope or radical', () => {
  it('reopens as its label, keeping the isotope, from a molfile', () => {
    const d = onPd('CO2', { isotope: 13 });
    const m = readMolfile(writeMolFile(d).text)!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
    expect(m.atoms[1].iso).toBe(13);
  });
  it('and so does a CS2 or SO3 label', () => {
    for (const [label, iso, z] of [['CS2', 13, 6], ['SO3', 34, 16]] as const) {
      const m = readMolfile(writeMolFile(onPd(label, { isotope: iso }, z)).text)!;
      expect(m.atoms.map((a) => a.sym), label).toEqual(['Pd', label]);
      expect(m.atoms[1].iso, label).toBe(iso);
    }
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
  it('a Marvin group with no bond out of it keeps the map number of its first atom on that atom, whichever atom is its attachment point', () => {
    // (no source needed: a made-up group CO2 of the atoms C (map 5), O, O, the last O its attachment point, and a placeholder bonded to nothing.
    // The label CO2 on its own is read O, C, O, so a label would put the C's map number on an O: the group stays
    // drawn out, the map on its C; outside review of PR #1244)
    const mrv = '<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="r1" elementType="R" sgroupRef="sg1" x2="0" y2="0"/>'
      + '<molecule id="sg1" role="SuperatomSgroup" title="CO2"><atomArray atomID="c1 o1 o2" elementType="C O O" x2="0 1 -1" y2="0 -1 -1" mrvMap="5 0 0" sgroupAttachmentPoint="0 0 1"/>'
      + '<bondArray><bond atomRefs2="c1 o1" order="2"/><bond atomRefs2="c1 o2" order="2"/></bondArray></molecule></molecule></MChemicalStruct></MDocument></cml>';
    const m = readMrv(mrv)!.mols[0];
    expect(m.atoms.map((a) => a.sym).sort()).toEqual(['C', 'O', 'O']);
    expect(m.atoms.find((a) => a.map)?.sym).toBe('C');
    expect(m.atoms.find((a) => a.map)?.map).toBe(5);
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
  it('keeps a Marvin group with a query bond drawn out too', () => {
    // (a made-up group OMe on a carbon; its O–C bond with a queryType, "single or double": SD, Marvin's own name for it)
    const mrv = (q: string) => '<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c0 r1" elementType="C R" sgroupRef="0 sg1" x2="0 1.5" y2="0 0"/>'
      + '<bondArray><bond atomRefs2="c0 r1" order="1"/></bondArray>'
      + '<molecule id="sg1" role="SuperatomSgroup" title="OMe"><atomArray atomID="o1 c1" elementType="O C" x2="1.5 2.5" y2="0 0" sgroupAttachmentPoint="1 0"/>'
      + `<bondArray><bond atomRefs2="o1 c1" order="1"${q}/></bondArray></molecule></molecule></MChemicalStruct></MDocument></cml>`;
    expect(readScene('mrv', mrv(' queryType="SD"'))!.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'O', 'C']);
    expect(readScene('mrv', mrv(''))!.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);
  });
  it('still contracts the same group with plain atoms and bonds', () => {
    expect(readScene('mol', v3('O', 2))!.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
  });
});


// ---------------------------------------------------------------- PR 1231 (NMR)
// Peak lists, frequencies and solvents are typed in here; the solvent names are the standard deuterated
// solvents (Fulmer et al., Organometallics 2010, 29, 2176, Table 1). A frequency of "400.13 MHz" is a
// proton frequency of a 9.4 T magnet (no source needed: typed-in text). "mHz" is a thousandth of a hertz
// (SI prefix milli, BIPM SI Brochure, 9th ed. (2019), section 3, SI prefixes).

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
  it('and so does a heading that says more in brackets: "(…, 298 K) of 3 (major isomer):" and "of compound 3 (CDCl3):"', () => {
    for (const head of ['1H NMR (400 MHz, CDCl3, 298 K) of 3 (major isomer):', '1H NMR of compound 3 (CDCl3):']) {
      const lists = parsePeakLists(`${head} δH 7.26 (s, 1H), 2.10 (s, 3H).`);
      expect(lists.map((l) => l.peaks.length), head).toEqual([2]);
    }
  });
  it('a 13C list with whole-number shifts goes on in a later paragraph, and two lists of whole-number shifts stay two', () => {
    expect(parsePeakLists('13C NMR (101 MHz, CDCl3) δ 170.1, 128.4,\n\nδC 55.2, 20.1.').map((l) => l.peaks.length)).toEqual([4]);
    expect(parsePeakLists('13C NMR (101 MHz, CDCl3) δ 170 (C=O), 128 (CH). 13C NMR (101 MHz, CDCl3) δ 55 (CH2).').map((l) => l.peaks.length)).toEqual([2, 1]);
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
  it('the spectrum caption reads the frequency as the SI checks do', () => {
    const c = (text: string): SiCompound => ({ kind: 'compound', id: 'c-1', folder: 'c-1', data: { fields: [{ key: 'nmr' }], values: { nmr: [{ nucleus: '1H', text }] } }, sectionId: 's-1', schemeId: null });
    expect(nmrConditions(c('1H NMR (400,13 MHZ, CDCl3) δ 1.0 (s, 3H)'), '1H')[0]).toBe('400.13 MHz');
    expect(nmrConditions(c('1H NMR (400 mhz, CDCl3) δ 1.0 (s, 3H)'), '1H')[0]).toBe('400 MHz');
  });
});

describe('The frequency is read wherever the header puts it', () => {
  it('after a comma with no space, before a glued solvent, and with a thousands comma before it', () => {
    expect(siNmr.frequency('1H NMR (CDCl3,400 MHz) δ 1.0 (s, 3H)')).toBe(400);
    expect(siNmr.frequency('13C NMR (CDCl3,100.6 MHz) δ 1.0')).toBe(100.6);
    expect(siNmr.frequency('1H-NMR(CDCl3,500MHz) δ 1.0')).toBe(500);
    expect(siNmr.frequency('1H NMR (400 MHzCDCl3) δ 1.0')).toBe(400);
    // (a thousands comma: the number whole, 1400, not the 400 after the comma; outside review of PR #1244)
    expect(siNmr.frequency('a magnet of 1,400 MHz')).toBe(1400);
    expect(siNmr.frequency('1H NMR (400,13 MHz, CDCl3) δ 1.0')).toBe(400.13);
  });
  it('a number of five digits is no frequency', () => {
    expect(siNmr.frequency('a 12345 MHz signal')).toBeNull();
  });
});

describe('The bracket with a frequency is taken out in linear time', () => {
  it('many opening brackets before it cost no more than a few passes', () => {
    const at = '../src/chem/nmr/frequency';
    return import(/* @vite-ignore */ at).then(({ withoutFrequencyBrackets }) => {
      const text = '('.repeat(60000) + '400 MHz) δ 7.26';
      const t0 = Date.now();
      withoutFrequencyBrackets(text);
      expect(Date.now() - t0).toBeLessThan(1500);
      expect(withoutFrequencyBrackets('1H NMR (400 MHz, (CD3)2SO) δ 7.26 (s, 1H)')).toBe('1H NMR  δ 7.26 (s, 1H)');
    });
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

describe('Every Unicode space and dash is plain in a peak’s details', () => {
  it('plainJSpaces gives a plain space for each space character and a hyphen for each dash, with the length kept', () => {
    // (no source needed: typed-in text; U+2007 figure space, U+200A hair space, U+3000 ideographic space, U+200B and
    // U+2060 zero-width, U+2012 figure dash, U+2015 horizontal bar)
    const t = 'a\u2007b\u200ac\u3000d\u200be\u2060f\u2012g\u2015h';
    expect(plainJSpaces(t)).toBe('a b c d e f-g-h');
    expect(plainJSpaces(t)).toHaveLength(t.length);
  });
  it('a proton integral after "HZ" is no coupling after a figure, hair or ideographic space', () => {
    for (const sp of ['\u2007', '\u200a', '\u3000']) expect(siNmr.couplings(`(d, J = 7.0 HZ, 24${sp}H)`).map((c) => c.value), JSON.stringify(sp)).toEqual([7]);
  });
  it('a J label with a figure dash, or a figure space, leaves the count of the peak at 2H', () => {
    expect(siNmr.integration({ shift: 7, end: null, details: 'd, J 1H\u20121H = 47.4 Hz, 2H' })).toBe(2);
    expect(siNmr.integration({ shift: 7, end: null, details: 'd, J\u20071H\u20131H = 47.4 Hz, 2H' })).toBe(2);
    expect(siNmr.integration({ shift: 7, end: null, details: 'S\u2212CH\u2082, J(H,P) = 12.0 Hz, 2H' })).toBe(2);
    expect(peakCount('s\u20072H', 'H')).toBe(2);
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
  it('and a bracket never closed, or a square one, does not swallow the multiplicity after it', () => {
    expect(peakMultiplicity('2H, J(H,F = 12.0 Hz, s')).toBe('s');
    expect(peakMultiplicity('2H, J[H,P] = 12.0 Hz, s')).toBe('s');
    expect(peakMultiplicity('2H, J[H,P] = 12.0 Hz')).toBe('');
  });
});

describe('Peak multiplicity: "s ±", "s plus" and "s overlapping" are no singlet', () => {
  it('reads none from them, and still reads "s" before a comma or alone', () => {
    for (const d of ['s \u00b1 0.01, 2H', 's plus d, 2H', 's overlapping, 2H']) expect(peakMultiplicity(d), d).toBe('');
    expect(peakMultiplicity('s')).toBe('s');
  });
});

describe('Deuterated names written inside brackets or with a note', () => {
  it('reads "1H (d6-acetone)", "d-chloroform (1H)" and "(d6-DMSO)" as deuterated', () => {
    for (const v of ['1H (d6-acetone)', 'd-chloroform (1H)', '1H (d6-DMSO)', ' d-chloroform ']) expect(looksDeuterated(v), v).toBe(true);
  });
  it('reads a deuterium count after the name, and a "d-" before a solvent’s plain name, as deuterated', () => {
    for (const v of ['acetone (d6)', 'thf(d8)', 'acetone_d6', 'd-methanol', 'd-dmso', 'd-acetone', 'd-benzene', '1H (d-CHCl3)']) expect(looksDeuterated(v), v).toBe(true);
  });
  it('still reads "D-glucose", "d-limonene" and "1H (acetone)" as no deuterated name', () => {
    for (const v of ['D-glucose', 'd-limonene', '1H (acetone)', 'd-chloroformate', 'vitamin (d3)', 'glucose (d)']) expect(looksDeuterated(v), v).toBe(false);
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
    expect(peakReadNote('1H NMR (400 MHz, CD3NO2) δ 7.26 (s, 1H), 2.10 (s, 3H).')).toBe('¹H list · 2 peaks · CD₃NO₂');
    expect(solventNote('CD3NO2', 'CDCl3')).toContain('CD₃NO₂');
  });
  it('says so when nothing is read, and when the box is empty', () => {
    expect(peakReadNote('no peaks here')).toBe('No peaks read yet');
    expect(peakReadNote('  ')).toBe('Paste a ¹H or ¹³C peak or multiplet report');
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
