// @vitest-environment jsdom

// Dative bonds from labels, azides and phosphonium salts: what Chemweave #1964 left on coordinators #2338 and #2515. One describe for each
// line of changes/c-label-lefts-2-2338.md, in its order.
// Amines, ethers and carboxylates give a metal a lone pair of their N or O: Miessler, Inorganic Chemistry, 5th ed., ch. 9. An organic
// azide is bound by either end of its N3: Cenini, Gallo, Caselli, Ragaini, Fantauzzi, Piangiolino, Coord. Chem. Rev. 2006, 250, 1234.

import { describe, expect, it } from 'vitest';
import { atomWarnings } from '../src/chem/warnings';
import { structures } from '../src/cli/ops';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { savedMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

const IRON = 26, BORON = 5;
/** A label with an arrow from it to each atom, some drawn at a character of the label. */
function arrows(label: string, to: readonly number[], at: readonly (number | undefined)[] = []): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label });
    to.forEach((z, i) => doc.updateBond(doc.addBond(a.id, doc.addAtom(20 * (i - 1), 14, z).id)!.id, { display: 'dative', ...(at[i] === undefined ? {} : { beginAttach: at[i] }) }));
  });
  return doc;
}
const again = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;
const warned = (doc: Doc) => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ');
const SEVERAL = /could be from several of its atoms/;
/** The atoms that the coordination bonds of the drawing's molfile start from. */
function donors(doc: Doc): string[] {
  const text = savedMolfile(doc, [...doc.atoms.keys()], '').molblock, el = new Map<string, string>(), from: string[] = [];
  for (const line of text.split('\n')) {
    const atom = /^M  V30 (\d+) ([A-Z][a-z]?) -?\d/.exec(line), bond = /^M  V30 \d+ 9 (\d+) \d+/.exec(line);
    if (atom) el.set(atom[1], atom[2]); else if (bond && el.has(bond[1])) from.push(`${el.get(bond[1])}${bond[1]}`);
  }
  return from;
}

describe('a dative bond drawn at a letter beside one that is not', () => {
  it('leaves the other to an atom with a lone pair', () => {
    // no source needed: the N of benzylamine; the other N of ethylenediamine; the O of ethanolamine beside its N
    for (const [label, at, want] of [['PhCH2NH2', [5, undefined], ['N8', 'N8']], ['PhCH2NH2', [undefined, 5], ['N8', 'N8']], ['H2NCH2CH2NH2', [9, undefined], ['N4', 'N1']],
      ['H2NCH2CH2NH2', [2, undefined], ['N1', 'N4']], ['H2NCH2CH2OH', [2, undefined], ['N1', 'O4']], ['H2NCH2CH2OH', [undefined, 9], ['N1', 'O4']], ['PhCH2OCH2CH2NMe2', [5, undefined], ['O8', 'N11']]] as const) {
      const doc = arrows(label, [IRON, IRON], at);
      expect(donors(doc), `${label} ${at}`).toEqual(want);
      expect(donors(again(doc)), `${label} ${at}`).toEqual(want);
      if (label !== 'PhCH2NH2') expect(warned(doc), `${label} ${at}`).toBe('');
      else expect(warned(doc), label).toMatch(/one lone pair to two metals/);
    }
  });
});

describe('dative bonds from the label of a salt, an azide or an alkenyl amine', () => {
  it('start from the O of a carboxylate, and the one to boron from an amine\'s N', () => {
    for (const label of ['CH3COONa', 'PhCOONa']) {
      const doc = arrows(label, [IRON, IRON]);
      expect(donors(doc).map((x) => x[0]), label).toEqual(['O', 'O']);
      // no source needed: its two O are alike
      expect(warned(doc), label).toMatch(SEVERAL);
    }
    // no source needed: one O or S, which nobody has to tell
    for (const [label, want] of [['CH3CH2SNa', 'S'], ['PhONa', 'O']] as const) {
      expect(donors(arrows(label, [IRON, IRON])).map((x) => x[0]), label).toEqual([want, want]);
      expect(warned(arrows(label, [IRON, IRON])), label).toBe('');
    }
    expect(donors(arrows('CH3COONa', [IRON, IRON], [1])).map((x) => x[0])).toEqual(['O', 'O']);
    // no source needed: each of two metals on an O of its own; two bonds drawn at two O need no question
    expect(new Set(donors(arrows('CH3COONa', [IRON, IRON]))).size).toBe(2);
    expect(donors(arrows('CH3COONa', [IRON, IRON], [4, undefined]))).toEqual(['O3', 'O4']);
    expect(warned(arrows('CH3COONa', [IRON, IRON], [4, 5]))).toBe('');
    // no source needed: boron takes no π-bond, and an iron may
    expect(donors(arrows('CH2=CHCH2NH2', [IRON, BORON]))).toEqual(['C1', 'N4']);
  });
});

describe('a dative bond drawn at a letter of a salt or an azide', () => {
  it('stays on that atom', () => {
    // no source needed: the letter that each is drawn at, counted from 0 (an oxygen, nitrogen or sulfur has a pair, and a chlorine keeps its bond)
    for (const [label, at, want] of [['CH3NHCH2CH2SNa', [3, 11], ['N2', 'S5']], ['CH3NHCH2CH2SNa', [3, undefined], ['N2', 'S5']], ['HOCH2CH2ONa', [1, 8], ['O1', 'O4']], ['H2NCH2CH2ONa', [2, undefined], ['N1', 'O4']],
      ['CH3SCH2CH2N3', [3, 3], ['S2', 'S2']], ['H2NCH2CH2Cl', [9, undefined], ['Cl4', 'N1']]] as const) {
      const doc = arrows(label, [IRON, IRON], at);
      expect(donors(doc), `${label} ${at}`).toEqual(want);
      expect(donors(again(doc)), `${label} ${at}`).toEqual(want);
      if (label.endsWith('Na')) expect(warned(doc), `${label} ${at}`).toBe('');
    }
    // no source needed: a sulfone's S has no pair, and an azide has a N at each end; beside one at the O or S of a salt, the other has only the N left
    for (const label of ['CH3SO2N3', 'PhSO2N3']) for (const to of [[IRON], [IRON, IRON]]) {
      const doc = arrows(label, to, to.map(() => label.indexOf('S')));
      expect(donors(doc).map((x) => x[0]), label).toEqual(to.map(() => 'N'));
      expect(warned(doc), label).toMatch(SEVERAL);
    }
    for (const [label, at, want] of [['H2NCH2CH2ONa', 9, ['O4', 'N1']], ['CH3NHCH2CH2SNa', 11, ['S5', 'N2']]] as const) {
      expect(donors(arrows(label, [IRON, IRON], [at, undefined])), label).toEqual(want);
      expect(warned(arrows(label, [IRON, IRON], [at, undefined])), label).toBe('');
    }
    // no source needed: an azide's other donor, an amine's N or a sulfide's S, gives its pair first, and which one is still asked
    for (const [label, want] of [['CH3SCH2CH2N3', 'S2'], ['H2NCH2CH2N3', 'N1']] as const) {
      expect(donors(arrows(label, [IRON])), label).toEqual([want]);
      expect(warned(arrows(label, [IRON, IRON])), label).toMatch(SEVERAL);
      expect(warned(arrows(label, [IRON, IRON])), label).not.toMatch(/lone pair/);
    }
  });
});

describe('a dative bond from an organic azide', () => {
  it('starts from a nitrogen', () => {
    for (const label of ['PhN3', 'N3Ph', 'TMSN3', 'TsN3']) for (const to of [[IRON], [IRON, IRON]]) {
      expect(donors(arrows(label, to)).map((x) => x[0]), label).toEqual(to.map(() => 'N'));
      expect(donors(again(arrows(label, to))).map((x) => x[0]), label).toEqual(to.map(() => 'N'));
    }
  });
});

describe('Check Structure for dative bonds from a label', () => {
  it('asks about azides however they are written', () => {
    for (const label of ['PhN3', 'N3Ph', 'N3CH2Ph', 'TMSN3', 'TsN3']) expect(warned(arrows(label, [IRON])), label).toMatch(/^The dative bond from “.*” could be from several of its atoms\. Draw it from/);
    // no source needed: an amine has one N, and hydrazoic acid is no organic azide
    for (const label of ['PhCH2NH2', 'HN3']) expect(warned(arrows(label, [IRON])), label).toBe('');
  });
  it('asks which of an N and a weaker donor holds each of two metals', () => {
    // no source needed: two kinds of donor
    for (const label of ['H2NCH2CH2SeMe', 'H2NCH2CH2NO2', 'H2NCH2CH2OH']) expect(warned(arrows(label, [IRON, IRON])), label).toMatch(/^The dative bonds from “.*” could be from several of its atoms\. Draw each from/);
    // no source needed: one N for each metal
    expect(warned(arrows('H2NCH2CH2NH2', [IRON, IRON]))).toBe('');
  });
  it('counts metals, not bonds', () => {
    // no source needed: three bonds, two of them to metals
    expect(warned(arrows('PhCH2NH2', [IRON, IRON, BORON]))).toMatch(/to two metals/);
    expect(warned(arrows('PhCH2NH2', [IRON, BORON]))).not.toMatch(/metals/);
    // no source needed: two N, three bonds
    expect(warned(arrows('H2NCH2CH2NH2', [IRON, IRON, BORON]))).toMatch(/one lone pair to a metal and another atom/);
    // no source needed: one N on two borons and the other on two irons
    expect(warned(arrows('H2NCH2CH2NH2', [BORON, IRON, BORON, IRON]))).toMatch(/one lone pair to two metals/);
    expect(warned(arrows('PhCH2NH2', Array<number>(13).fill(IRON)))).toMatch(/more than two metals/);
  });
});

describe('a phosphonium salt with brackets in its cation', () => {
  const smiles = async (label: string) => { const doc = new Doc(); doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label })); return (await structures(doc) as unknown as { smiles: string | null }[])[0]?.smiles ?? null; };
  it('is read with a hyphen in the group and with its H after the P', async () => {
    // no source needed: each the same salt written without the brackets
    for (const [label, flat] of [['[P(t-Bu)3H][BF4]', '[PtBu3H][BF4]'], ['[HP(i-Pr)3]Cl', '[HPiPr3]Cl'], ['[PH(tBu)3][BF4]', '[HPtBu3][BF4]'], ['[PH(t-Bu)3]BF4', '[HPtBu3]BF4'], ['[HP(t-Bu)3]2[PtCl4]', '[HP(tBu)3]2[PtCl4]']] as const) {
      expect(await smiles(label), label).not.toBeNull();
      expect(await smiles(label), label).toBe(await smiles(flat));
    }
  });
  it('is not read with a bracket that closes another', async () => {
    // no source needed: no formula
    for (const label of ['[HP(Cy)3][BF4)', '[HPCy3][BF4)', '[HP(-Me)3]Cl', '[HP(t--Bu)3][BF4]']) expect(await smiles(label), label).toBeNull();
  });
});
