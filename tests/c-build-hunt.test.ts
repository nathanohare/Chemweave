// What a typed sequence, reagent text or list of groups is read as: everyday ways of writing them that were read as something else.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { parsePeptide, peptideName } from '../src/chem/biopolymer';
import { formulaCounts } from '../src/chem/analysis';
import { splitChoices } from '../src/chem/markush';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { stoichRows } from '../src/chem/stoich-rows';
import { reagentPieces } from '../src/chem/stoichiometry';

const named = (text: string): string => { const p = parsePeptide(text); return p.problems.length ? p.problems.join(' ') : peptideName(p.residues, p); };

describe('a peptide’s sequence', () => {
  it('in one-letter codes may have its ends written on it', () => {
    expect(['Ac-DEVD-NH2', 'Ac-DEVD', 'DEVD-NH2', 'Boc-FF-OMe', 'H-YGGFL-OH', 'Z–VAD–OMe'].map(named)).toEqual([
      'Ac-Asp-Glu-Val-Asp-NH2', 'Ac-Asp-Glu-Val-Asp-OH', 'H-Asp-Glu-Val-Asp-NH2', 'Boc-Phe-Phe-OMe', 'H-Tyr-Gly-Gly-Phe-Leu-OH', 'Cbz-Val-Ala-Asp-OMe']);
    // (an H alone may be histidine, capitals are residues, and so is every letter of a FASTA record)
    expect(['H-GK', 'AC-DEVD', '>Example\nAC-NH'].map(named)).toEqual(['H-His-Gly-Lys-OH', 'H-Ala-Cys-Asp-Glu-Val-Asp-OH', 'H-Ala-Cys-Asn-His-OH']);
  });
  it('with an end that can’t be drawn says so', () => {
    expect(named('Ac-DEVD-AMC')).toContain('"AMC" after the hyphen');
    expect(named('Ac-DEVD-NH₂')).toBe('Ac-Asp-Glu-Val-Asp-NH2');
  });
  it('has its ends read however the 2 of NH2, the spaces and a period after it are written', () => {
    expect(named('Ac-Phe-Phe-NH₂')).toBe('Ac-Phe-Phe-NH2');
    expect(['Ac-DEVD-NH2.', 'Ac-DEVD  -  NH2', 'Ac  -  DEVD-NH₂ ;'].map(named)).toEqual(Array(3).fill('Ac-Asp-Glu-Val-Asp-NH2'));
    // (the free amine and acid written as their groups)
    expect(['H2N-FF-NH2', 'H₂N-FF-NH₂', 'NH2-FF-OH', 'H2N-FF', 'H2N-FF-COOH', 'FF-CO2H', 'H2N-Phe-Phe-COOH'].map(named)).toEqual([
      'H-Phe-Phe-NH2', 'H-Phe-Phe-NH2', ...Array(5).fill('H-Phe-Phe-OH')]);
    expect(['Ac-DEVD-NH ₂', 'Ac-DEVD-NH₂，', `Ac-DEVD-${' '.repeat(10)}NH2`, 'Ac－DEVD－NH2。'].map(named)).toEqual(Array(4).fill('Ac-Asp-Glu-Val-Asp-NH2'));
    for (const end of ['NMe₂', 'NHCH3', 'NHMe', 'NHCH₃.', 'CONH2']) for (const front of ['Ac-', '']) expect(named(`${front}DEVD-${end}`), front + end).toContain('after the hyphen is not an end');
    expect(['ACD-NHK', 'A1-C2-D3'].map(named)).toEqual(['H-Ala-Cys-Asp-Asn-His-Lys-OH', 'H-Ala-Cys-Asp-OH']);
  });
  it('may have its residues numbered, but not how many there are of one', () => {
    expect(['Ala1Gly2Ser3', 'Ac-Ala1-Gly2-Ser3-OH', 'Ala-Gly2-Ser', 'H-Ala8-Gly9-Ser10-OH'].map(named)).toEqual(['H-Ala-Gly-Ser-OH', 'Ac-Ala-Gly-Ser-OH', 'H-Ala-Gly-Ser-OH', 'H-Ala-Gly-Ser-OH']);
    for (const text of ['Ac-Gly₃-NH₂', 'Ac-Gly3-NH2', 'Ala-Gly3-Ser', 'Ala2Gly3Ser3']) expect(named(text), text).toMatch(/^The \d after (Gly|Ala|Ser) is not its place/);
  });
  it('in three-letter codes with one that is none says which', () => {
    for (const text of ['AlaGlySec', 'AlaAib', 'Ac-AlaGlySec-NH2']) expect(named(text), text).toMatch(/^"(Sec|Aib)" is not a three-letter/);
  });
  it('in three-letter codes may have nothing between them', () => {
    expect(['AlaGlySer', 'Ac-AlaGlySer-NH2', 'SerAla'].map(named)).toEqual(['H-Ala-Gly-Ser-OH', 'Ac-Ala-Gly-Ser-NH2', 'H-Ser-Ala-OH']);
    // (small letters that spell no code are D-amino acids as before)
    expect(named('AfAGlyS')).toBe('H-Ala-D-Phe-Ala-Gly-D-Leu-D-Tyr-Ser-OH');
  });
});

it('HOAt, NHS and BSTFA are the reagents of those names', () => {
  // Formulas of 1-hydroxy-7-azabenzotriazole (CAS 39968-33-7), N-hydroxysuccinimide (CAS 6066-82-6) and N,O-bis(trimethylsilyl)trifluoroacetamide
  // (CAS 25561-30-2), as in the Sigma-Aldrich catalog.
  for (const [name, formula] of [['HOAt', 'C5H4N4O'], ['NHS', 'C4H5NO3'], ['BSTFA', 'C8H18F3NOSi2']]) {
    const plain = speciesFormula(readSpecies(name)!).replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));
    expect(formulaCounts(plain), name).toEqual(formulaCounts(formula));
  }
});

it('a list of groups keeps the locants of a name together', () => {
  expect(splitChoices('3,5-Me2C6H3, Ph,2,4,6-Me3C6H2 , H')).toEqual(['3,5-Me2C6H3', 'Ph', '2,4,6-Me3C6H2', 'H']);
  expect(splitChoices('H,Me, 4-MeO-C6H4,2-furyl')).toEqual(['H', 'Me', '4-MeO-C6H4', '2-furyl']);
  expect(splitChoices('C6H3-3,5-Me2, 4-(3,5-Me2C6H3)C6H4, N,N-Me2NC6H4, N, O')).toEqual(['C6H3-3,5-Me2', '4-(3,5-Me2C6H3)C6H4', 'N,N-Me2NC6H4', 'N', 'O']);
  expect(splitChoices('1,2,3, CO(Me, Et')).toEqual(['1', '2', '3', 'CO(Me', 'Et']);
});

describe('the text over an arrow', () => {
  const rows = async (text: string) => {
    const doc = new Doc(), cap = doc.edit('cap', () => doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'left' }));
    return (await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], async (m) => ({ results: m.map(() => ({ formula: '', mw: 1 })) }))).map((r) => `${r.role}: ${r.name}`);
  };
  it('has its conditions on one line of the Stoichiometry Table, however they are written', async () => {
    expect(await rows('NaH, 16–24 h, 25 ˚C, ambient temperature, MW, sealed tube, 72–85%, quant.')).toEqual(['Reagent: NaH', 'Conditions: 16–24 h, 25 ˚C, ambient temperature, MW, sealed tube, 72–85%, quant.']);
    expect(await rows('NaH, 1 week, 80 oC, 25℃, room temp.')).toEqual(['Reagent: NaH', 'Conditions: 1 week, 80 oC, 25℃, room temp.']);
    expect(await rows('NaH, MW (150 W), sealed tube (100 °C)')).toEqual(['Reagent: NaH', 'Conditions: MW (150 W), sealed tube (100 °C)']);
    // (with an amount it stands for a reagent, and a strength of a compound is one)
    expect(await rows('excess (2 equiv), 95–98% (H2SO4)')).toEqual(['Reagent: excess', 'Reagent: 95–98% (H2SO4)']);
    // (what may be a reagent is one)
    expect(await rows('N2, 1-4 M HCl')).toEqual(['Reagent: N2', 'Reagent: 1-4 M HCl']);
  });
  it('numbered i. ii. is a reagent for each step', () => {
    expect(reagentPieces('i. NaH, THF ii. MeI iii. HCl').map((p) => p.name)).toEqual(['NaH', 'THF', 'MeI', 'HCl']);
    // (a text under the arrow goes on with the second step; a volume is no step)
    expect(reagentPieces('ii. MeI, 5 v. H2O iii. HCl').map((p) => p.name)).toEqual(['MeI', '5 v. H2O', 'HCl']);
    expect(reagentPieces('NaH i. vac').map((p) => p.name)).toEqual(['NaH i. vac']);
  });
});
