// What a typed sequence, reagent text or list of groups is read as: everyday ways of writing them that were read as something else.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { parsePeptide, peptideName, threeLetter } from '../src/chem/biopolymer';
import { formulaCounts } from '../src/chem/analysis';
import { splitChoices } from '../src/chem/markush';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { stoichRows } from '../src/chem/stoich-rows';
import { reagentPieces } from '../src/chem/stoichiometry';

const named = (text: string): string => { const p = parsePeptide(text); return p.problems.length ? p.problems.join(' ') : peptideName(p.residues, p); };

describe('a peptide’s sequence', () => {
  it('made up and written in any usual way is read as it was made, and with a repeat count, a group or a sign put in is never read as another', () => {
    let seed = 7;
    const r = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const pick = <T,>(list: readonly T[]): T => list[r(list.length)];
    const sub = (t: string): string => t.replace(/\d/g, (d) => (r(2) ? '₀₁₂₃₄₅₆₇₈₉'[Number(d)] : d));
    const wrong: string[] = [];
    for (let k = 0; k < 600; k++) {
      const residues = Array.from({ length: 2 + r(7) }, () => { const code = pick([...'ACDEFGHIKLMNPQRSTVWY']); return { code, d: code !== 'G' && r(5) === 0 }; });
      const [nTerm, front] = pick([['H', ''], ['H', 'H2N-'], ['Ac', 'Ac-'], ['Boc', 'Boc-'], ['Fmoc', 'Fmoc-'], ['Cbz', 'Cbz-']] as const), [cTerm, back] = pick([['OH', ''], ['OH', '-CO2H'], ['NH2', '-NH2'], ['OMe', '-OMe']] as const);
      // (with an end written, a small letter is not read: three-letter codes say D)
      const three = r(2) === 1;
      if (!three && (front || back)) for (const x of residues) x.d = false;
      const want = peptideName(residues, { nTerm, cTerm });
      const join = three ? pick(['-', '–', ' - ', residues.some((x) => x.d) ? '-' : '']) : pick(['', '', '-', ' ']);
      const words = residues.map((x) => { const t = threeLetter(x.code); return three ? (x.d ? pick(['D-', 'D', 'd']) + t : t) : x.d ? x.code.toLowerCase() : x.code; });
      const write = (w: string[], f = front, b = back): string => sub(f) + w.join(join) + sub(b);
      const plain = write(words), at = r(words.length), put = (t: string) => write(words.map((w, i) => (i === at ? w + t : w)));
      if (named(plain) !== want) wrong.push(`${plain} → ${named(plain)}`);
      // (a count after a residue, something bonded to it, and an end that isn't drawn)
      const other = [put(pick(['2', '₃', '8', '₁₂'])), put(pick(['(OtBu)', '[13C]', 'ψ', '(Me)', '‡'])), write(words, pick(['Suc-', 'Pal-', 'Dansyl-', 'DOTA-'])), write(words, front, pick(['-NHMe', '-NMe₂', '-NH-CH₃', '-NHNH₂', '-pNA', '-CHO', '-SBn']))];
      for (const t of other) if (!parsePeptide(t).problems.length) wrong.push(`${t} → ${named(t)}`);
    }
    expect(wrong).toEqual([]);
  });
  it('in one-letter codes may have its ends written on it', () => {
    expect(['Ac-DEVD-NH2', 'Ac-DEVD', 'DEVD-NH2', 'Boc-FF-OMe', 'H-YGGFL-OH', 'Z–VAD–OMe'].map(named)).toEqual([
      'Ac-Asp-Glu-Val-Asp-NH2', 'Ac-Asp-Glu-Val-Asp-OH', 'H-Asp-Glu-Val-Asp-NH2', 'Boc-Phe-Phe-OMe', 'H-Tyr-Gly-Gly-Phe-Leu-OH', 'Cbz-Val-Ala-Asp-OMe']);
    // (capitals are residues, and so is every letter of a FASTA record)
    expect(['HGK', 'AC-DEVD', '>Example\nAC-NH'].map(named)).toEqual(['H-His-Gly-Lys-OH', 'H-Ala-Cys-Asp-Glu-Val-Asp-OH', 'H-Ala-Cys-Asn-His-OH']);
  });
  it('with an end that can’t be drawn says so', () => {
    expect(named('Ac-DEVD-AMC')).toContain('"AMC" after the hyphen');
    expect(named('Ac-DEVD-NH₂')).toBe('Ac-Asp-Glu-Val-Asp-NH2');
    for (const end of ['NH-CH₃', 'NMe ₂', 'NH-NH₂', 'NH-Me', 'NH-OH', 'pNA', 'NH']) expect(named(`DEVD-${end}`), end).toMatch(/after the hyphen is not an end|not a one-letter|pyrrolysine/);
    expect(['Suc-AAPF-NH2', 'Pal-KTTKS', 'FAM-DEVD-NH2'].map(named).every((x) => x.includes('before the hyphen is not an end'))).toBe(true);
    // (one letter at a time, and gaps, are residues)
    expect(['Ac-A-G-F', 'ACD---AGF'].map(named)).toEqual(['Ac-Ala-Gly-Phe-OH', 'H-Ala-Cys-Asp-Ala-Gly-Phe-OH']);
  });
  it('has its ends read however the 2 of NH2, the spaces and a period after it are written', () => {
    expect(named('Ac-Phe-Phe-NH₂')).toBe('Ac-Phe-Phe-NH2');
    expect(['Ac-DEVD-NH2.', 'Ac-DEVD  -  NH2', 'Ac  -  DEVD-NH₂ ;'].map(named)).toEqual(Array(3).fill('Ac-Asp-Glu-Val-Asp-NH2'));
    // (the free amine and acid written as their groups)
    expect(['H2N-FF-NH2', 'H₂N-FF-NH₂', 'NH2-FF-OH', 'H2N-FF', 'H2N-FF-COOH', 'FF-CO2H', 'H2N-Phe-Phe-COOH', 'H₂ N-FF', 'NH ₂-FF', 'NH 2-Phe-Phe-CO ₂H'].map(named)).toEqual([
      'H-Phe-Phe-NH2', 'H-Phe-Phe-NH2', ...Array(8).fill('H-Phe-Phe-OH')]);
    expect(['Ac-DEVD-NH ₂', 'Ac-DEVD-NH₂，', `Ac-DEVD-${' '.repeat(10)}NH2`, 'Ac－DEVD－NH2。', 'Ac-Asp、Glu、Val；Asp-NH₂。', 'Ac-DEVD-NH 2'].map(named)).toEqual(Array(6).fill('Ac-Asp-Glu-Val-Asp-NH2'));
    for (const end of ['NMe₂', 'NHCH3', 'NHMe', 'NHCH₃.', 'CONH2']) for (const front of ['Ac-', '']) expect(named(`${front}DEVD-${end}`), front + end).toContain('after the hyphen is not an end');
    expect(['ACD-NHK', 'A1-C2-D3'].map(named)).toEqual(['H-Ala-Cys-Asp-Asn-His-Lys-OH', 'H-Ala-Cys-Asp-OH']);
  });
  it('may have its residues numbered, but not how many there are of one', () => {
    expect(['Ala1Gly2Ser3', 'Ac-Ala1-Gly2-Ser3-OH', 'Ala1-Gly-Ser', 'H-Ala8-Gly9-Ser10-OH'].map(named)).toEqual(['H-Ala-Gly-Ser-OH', 'Ac-Ala-Gly-Ser-OH', 'H-Ala-Gly-Ser-OH', 'H-Ala-Gly-Ser-OH']);
    for (const text of ['Ac-Gly₃-NH₂', 'Ac-Gly3-NH2', 'Ala-Gly3-Ser', 'Ala-Gly2-Ser', 'Ala2Gly3Ser3', 'Ala-Gly₄-Ser']) expect(named(text), text).toMatch(/^The \d after (Gly|Ala|Ser) is not plainly its place/);
    for (const text of ['Gly₄Ser', 'Ac-AlaGly₃Ser-NH₂', 'Ac-Gly4Ser', 'AlaGly2Ser', '(Gly4Ser)3']) expect(named(text), text).toMatch(/is not a three-letter amino acid code .* Write a repeated residue out/);
    for (const text of ['G₄S', 'G4S', 'Ac-R₈', 'Ac-R8-NH2', 'Ac-R 8', 'R8', 'K 4 G', 'GGGGS3', 'A1C2D4']) expect(named(text), text).toMatch(/^The \d is not a place in the sequence|after the hyphen/);
  });
  it('in one-letter codes has only the numbers of a sequence database skipped', () => {
    expect(['1 ACDEFGHIKL 10', '61 acd 63', '        10\nACDEFGHIKL', 'ACDEF 5 GHIKL 10'].map((t) => parsePeptide(t, false)).map((p) => [p.residues.length, p.problems])).toEqual([[10, []], [3, []], [10, []], [10, []]]);
  });
  it('with a sign, a word or a letter that may be no residue says so', () => {
    for (const text of ['H-YGGFL', 'D-FPR', 'ᴰFPR', 'c-RGDfK', 'GGG·TFA', 'GGG.HCl', 'K.PEPTIDEK.A', 'MKTAY…QLVR', 'Gly-Gly…Gly', 'GG-amide', 'YGGFL amide', 'acetyl-DEVD', 'DEVD-fmk', 'RRApSLG', 'pEHWSYGLRPG-NH2', 'DEVDª', 'AcAlaGly', 'AlaGlypNA', 'H-Cys(Trt)-OH']) {
      for (const d of [true, false]) expect(parsePeptide(text, d).problems.length, text).toBeGreaterThan(0);
    }
    expect(named('H-Cys(Trt)-OH')).not.toContain('pyrrolysine');
    expect(['Ac GGG', 'DEVD NH₂', 'GGG-NH2*', 'DE\u00ADVD', 'Ala•Gly', 'Ala Gly Ser Leu Val\n 1               5', 'fpSkl'].map(named)).toEqual(['Ac-Gly-Gly-Gly-OH', 'H-Asp-Glu-Val-Asp-NH2', 'H-Gly-Gly-Gly-NH2', 'H-Asp-Glu-Val-Asp-OH', 'H-Ala-Gly-OH', 'H-Ala-Gly-Ser-Leu-Val-OH', 'H-D-Phe-D-Pro-Ser-D-Lys-D-Leu-OH']);
  });
  it('with a raised or lowered letter, dots, or ends with no hyphen is not guessed at', () => {
    for (const text of ['YᴰAGFL', 'Ac-Kₙ-NH₂', 'H₂N-GLY-COOH', 'Ac-ALA-NH2', 'Ac-pTEpY-NH₂', 'Ac-AlaGly-…-PheLeu-NH₂', 'AcDEVD-NH₂', 'DEVDNHMe', 'Ac-pSer-NH2', 'Ac-NMeAla-NH2', 'Ac-DEVD NHMe', 'Ac-AlaNHMe', 'DEVD NHMe', 'Ac-D-FPR-NH2', 'Ac-RGDfK-NH2']) expect(parsePeptide(text).problems.length, text).toBeGreaterThan(0);
  });
  it('may have D before a code with nothing between them', () => {
    expect(['Ac-ᴰPhe-Ala-NH₂', 'Ac-DPhe-Ala-NH2', 'Ac-dPheAla-NH2', 'Ac-D-PheAla-NH2'].map(named)).toEqual(Array(4).fill('Ac-D-Phe-Ala-NH2'));
    expect(named('ᴰPhe')).toBe('H-D-Phe-OH');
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
    expect(await rows('95–96% (EtOH) (2 equiv)')).toEqual(['Reagent: 95–96% (EtOH)']);
    expect(await rows('30-35% (H2O2 in water) (2 equiv)')).toEqual(['Reagent: 30-35% (H2O2 in water)']);
    // (what may be a reagent is one)
    expect(await rows('N2, 1-4 M HCl')).toEqual(['Reagent: N2', 'Reagent: 1-4 M HCl']);
  });
  it('has a reagent in brackets after a word for its amount or form in a row of its own', async () => {
    for (const text of ['excess (MeOH)', 'sat. (NaHCO3)', 'aq. (HCl)', 'aq.(HCl)', 'cat. (Pd/C)', 'cat. (compound 3)', 'conc. (H2SO4)', 'dry (THF)', 'neat (MeOH)', 'neat (compound 3)', 'buffer (PBS)', 'aq. (HCl, 0 °C)', 'excess (H2, 1 atm)']) expect(await rows(`NaH, ${text}`), text).toEqual(['Reagent: NaH', `Reagent: ${text}`]);
    for (const text of ['MW (150 W)', 'sealed tube (100 °C)', 'excess', 'quant. (by NMR)', 'argon (balloon)', 'dry (rt)', 'dry (argon)', 'aq. (pH 7)']) expect(await rows(`NaH, ${text}`), text).toEqual(['Reagent: NaH', `Conditions: ${text}`]);
  });
  it('numbered i. ii. is a reagent for each step', () => {
    expect(reagentPieces('i. NaH, THF ii. MeI iii. HCl').map((p) => p.name)).toEqual(['NaH', 'THF', 'MeI', 'HCl']);
    // (a text under the arrow goes on with the second step; a volume is no step)
    expect(reagentPieces('ii. MeI, 5 v. H2O iii. HCl').map((p) => p.name)).toEqual(['MeI', '5 v. H2O', 'HCl']);
    expect(reagentPieces('NaH i. vac').map((p) => p.name)).toEqual(['NaH i. vac']);
  });
});
