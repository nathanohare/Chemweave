// Two lows left from Chemweave #2333: a list of R groups with a space after the comma between a
// name's locants, and a reporter group written after a sequence with no end group before it.
//
// AMC, pNA and the rest are the fluorogenic and chromogenic reporter groups of protease substrates:
// Ac-DEVD-AMC is a caspase-3 substrate (Movsesyan et al., Biochem. Biophys. Res. Commun. 2002, 299,
// 201-207, PMID 12437970). DEVD is Asp-Glu-Val-Asp in the one-letter codes (IUPAC-IUB, Pure Appl.
// Chem. 1984, 56, 595-624).

import { describe, expect, it } from 'vitest';
import { splitChoices } from '../src/chem/markush';
import { parsePeptide } from '../src/chem/biopolymer';

describe('a list of choices for an R group', () => {
  it('keeps a comma between locants that is typed with a space after it, and writes them without it', () => {
    expect(splitChoices('Me, Et, 3, 5-Me2C6H3')).toEqual(['Me', 'Et', '3,5-Me2C6H3']);
    expect(splitChoices('2, 4, 6-Me3C6H2, Ph')).toEqual(['2,4,6-Me3C6H2', 'Ph']);
    expect(splitChoices("1, 1'-biphenyl-4-yl, Ph")).toEqual(["1,1'-biphenyl-4-yl", 'Ph']);
  });

  it('still reads the lists it read before', () => {
    expect(splitChoices('Me, Et, 3,5-Me2C6H3')).toEqual(['Me', 'Et', '3,5-Me2C6H3']);
    // (the 3 of C6H3 ends a name: it is no locant, even with a number after the comma)
    expect(splitChoices('3,5-Me2C6H3, 4-MeOC6H4')).toEqual(['3,5-Me2C6H3', '4-MeOC6H4']);
    expect(splitChoices('N,N-Me2, OMe')).toEqual(['N,N-Me2', 'OMe']);
    expect(splitChoices('O, S, N-Me')).toEqual(['O', 'S', 'N-Me']);
    expect(splitChoices('Cl, Br, I')).toEqual(['Cl', 'Br', 'I']);
    expect(splitChoices('Me,Et')).toEqual(['Me', 'Et']);
    expect(splitChoices('Ac-1,2-13C2, Me')).toEqual(['Ac-1,2-13C2', 'Me']);
    expect(splitChoices('Ac-1, 2-13C2, Me')).toEqual(['Ac-1,2-13C2', 'Me']);
    // (a range of numbers is no locant: the hyphen has a name after it)
    expect(splitChoices('0, 1, 2-4')).toEqual(['0', '1', '2-4']);
    // (a comma inside brackets keeps the space it was typed with)
    expect(splitChoices('P(NMe2, OMe), Ph')).toEqual(['P(NMe2, OMe)', 'Ph']);
    expect(splitChoices('')).toEqual([]);
  });
});

describe('a sequence with a reporter group written after it', () => {
  it('says the group is no end that can be drawn, instead of reading its letters as residues', () => {
    for (const text of ['DEVD-AMC', 'DEVD-pNA', 'DEVD-AFC', 'QAR-MCA', 'DEVD-MNA']) {
      const p = parsePeptide(text);
      expect(p.residues, text).toEqual([]);
      expect(p.problems.join(' '), text).toContain('is not an end that can be drawn');
    }
  });

  it('says so too where the salt is written after the group', () => {
    for (const text of ['DEVD-AMC TFA', 'DEVD-AMC, TFA', 'DEVD-AMC-TFA', 'DEVD-AMC HCl', 'DEVD-pNA TFA']) {
      const p = parsePeptide(text);
      expect(p.residues, text).toEqual([]);
      expect(p.problems.join(' '), text).toContain('is not an end that can be drawn');
    }
  });

  it('reads the letters as residues where both ends are written, and asks about the H of H-ACC', () => {
    expect(parsePeptide('Ac-GG-ACC-NH2').residues.map((r) => r.code).join('')).toBe('GGACC');
    expect(parsePeptide('H-ACC').problems.join(' ')).toContain('may be the free amine or histidine');
  });

  it('leaves the sequences it read before as they were', () => {
    expect(parsePeptide('Boc-GLYP-OMe').residues.map((r) => r.code).join('')).toBe('GLYP');
    expect(parsePeptide('Ac-G-NH2').residues.map((r) => r.code).join('')).toBe('G');
    expect(parsePeptide('GLYP').residues.map((r) => r.code).join('')).toBe('GLYP');
    expect(parsePeptide('AMC').residues.map((r) => r.code).join('')).toBe('AMC');
    // (a word that is no end group at all is still read letter by letter)
    expect(parsePeptide('DEVD-KQ').residues.map((r) => r.code).join('')).toBe('DEVDKQ');
    expect(parsePeptide('AC-DEFGH').residues.map((r) => r.code).join('')).toBe('ACDEFGH');
  });
});
