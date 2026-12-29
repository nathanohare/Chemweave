// @vitest-environment jsdom

// Labels on metals: mediums left on coordinators #2338 and #2515. One describe for each line of changes/c-label-mediums-2338.md, in its order.
// Amines, ethers, nitriles and sulfones give a metal a lone pair of their N or O: Miessler, Inorganic Chemistry, 5th ed., ch. 9. An organic
// azide is bound by either end of its N3: Cenini, Gallo, Caselli, Ragaini, Fantauzzi, Piangiolino, Coord. Chem. Rev. 2006, 250, 1234.

import { describe, expect, it } from 'vitest';
import { metalEnds } from '../src/chem/later-joins';
import { atomWarnings } from '../src/chem/warnings';
import { structures } from '../src/cli/ops';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { savedMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

const IRON = 26;
/** A label with plain lines to so many carbons. */
function onCarbon(label: string, lines = 1) {
  const doc = new Doc();
  doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label }); for (let i = 0; i < lines; i++) doc.addBond(a.id, doc.addAtom(i ? 14 : -14, 0, 6).id); });
  return doc;
}
/** A label with arrows from it to so many metals. */
function onMetals(label: string, count: number) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label });
    for (let i = 0; i < count; i++) doc.updateBond(doc.addBond(a.id, doc.addAtom(14 * (i - 1), 14, IRON).id)!.id, { display: 'dative' });
    return a.id;
  });
  return { doc, id };
}
const smiles = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null }[])[0]?.smiles ?? null;
const again = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;
const warned = (doc: Doc) => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ');
/** The elements that the coordination bonds of the drawing's molfile start from. */
function donors(doc: Doc): string[] {
  const text = savedMolfile(doc, [...doc.atoms.keys()], '').molblock, el = new Map<string, string>(), from: string[] = [];
  for (const line of text.split('\n')) {
    const atom = /^M  V30 (\d+) ([A-Z][a-z]?) -?\d/.exec(line), bond = /^M  V30 \d+ 9 (\d+) \d+/.exec(line);
    if (atom) el.set(atom[1], atom[2]); else if (bond && el.has(bond[1])) from.push(`${el.get(bond[1])}${bond[1]}`);
  }
  return from;
}

describe('an oxide written before its metal', () => {
  it('leaves the metal to join the structure', async () => {
    const PPh3 = 'c1ccc(P(c2ccccc2)c2ccccc2)cc1';
    // no source needed: each label's own ligands, on the metal it names
    for (const [label, want] of [
      ['O=Pd(PPh3)2', ['[CH3][Pd]=[O]', PPh3, PPh3]], ['O=PdCl(PPh3)', ['[CH3][Pd](=[O])[Cl]', PPh3]], ['O=PdPPh3', ['[CH3][Pd]=[O]', PPh3]],
      ['S=Pd(PPh3)2', ['[CH3][Pd]=[S]', PPh3, PPh3]], ['O=Ru(PPh3)2Cl', ['[CH3][Ru](=[O])[Cl]', PPh3, PPh3]], ['O=Re(CO)3', ['[C-]#[O+]', '[C-]#[O+]', '[C-]#[O+]', '[CH3][Re]=[O]']],
    ] as const) {
      const doc = onCarbon(label);
      expect((await smiles(doc))?.split('.').sort(), label).toEqual([...want].sort());
      expect((await smiles(again(doc)))?.split('.').sort(), label).toEqual([...want].sort());
      expect(warned(doc), label).toBe('');
    }
  });
  it('is joined by the metal on two bonds too, and stays as it was where it read right', async () => {
    // no source needed: as above
    expect(await smiles(onCarbon('O=V(acac)2', 2))).toContain('[V]([CH3])([CH3])(=[O])');
    expect(await smiles(onCarbon('S=V(acac)2', 2))).toContain('[V]([CH3])([CH3])(=[S])');
    // no source needed: two methoxides, as in O=V(OMe)2
    for (const label of ['O=VOMe2', 'O=V(OMe)2']) expect(await smiles(onCarbon(label)), label).toBe('C[O][V]([CH3])(=[O])[O]C');
    // (one ether beside a sulfide as beside an oxide, where the metal has no room for two methoxides)
    // no source needed: as above
    for (const x of ['O', 'S', 'Se']) expect((await smiles(onCarbon(`${x}=PdOMe2`)))?.split('.').sort(), x).toEqual(['COC', `[CH3][Pd]=[${x}]`]);
    // no source needed: as above
    expect(await smiles(onCarbon('O=PdCl'))).toBe('[CH3][Pd](=[O])[Cl]');
    expect(await smiles(onCarbon('O=PPh2'))).toBe('CP(=O)(c1ccccc1)c1ccccc1');
  });
});

describe('a phosphonium salt with brackets in its cation', () => {
  it('is read as the same salt without them', async () => {
    const alone = (label: string) => { const doc = new Doc(); doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label })); return doc; };
    const tBu3 = 'CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C';
    // no source needed: the ions written, tri-tert-butylphosphonium and tetrafluoroborate
    expect(await smiles(alone('[P(tBu)3H][BF4]'))).toBe(`${tBu3}.F[B-](F)(F)F`);
    for (const [label, same] of [['[P(tBu)3H][BF4]', '[PtBu3H][BF4]'], ['[HP(tBu)3][BF4]', '[PtBu3H][BF4]'], ['[P(tBu)3H][PF6]', '[PtBu3H][PF6]'], ['[P(tBu)3H]2SO4', '[PtBu3H]2SO4'], ['[P(tBu)3H]2[PtCl4]', '[PtBu3H]2[PtCl4]'], ['[HP(Cy)3]Cl', '[HPCy3]Cl'], ['[P(Ph)3H][BF4]', '[PPh3H][BF4]']]) {
      const want = await smiles(alone(same));
      expect(want, same).toContain('[PH+]');
      expect(await smiles(alone(label)), label).toBe(want);
      expect(await smiles(again(alone(label))), label).toBe(want);
      expect(warned(alone(label)), label).toBe('');
    }
    // (a phosphine on a metal is no cation of its own)
    expect(await smiles(alone('[Pd(P(tBu)3H)2][BF4]'))).toContain('[Pd');
    expect((await smiles(alone('Na[P(tBu)3H]'))) ?? '').not.toContain('Pt');
  });
});

describe('several dative bonds from one label', () => {
  it('start from the atom that has a pair', () => {
    // no source needed: the label's own N, S or O (its number is its place in the molfile)
    for (const [label, want] of [['PhCH2NH2', ['N8', 'N8']], ['PhCH2SMe', ['S8', 'S8']], ['PhCH2CN', ['N9', 'N9']], ['CH3OH', ['O2', 'O2']], ['MeCN', ['N1', 'N1']]] as const) {
      const { doc } = onMetals(label, 2);
      expect(donors(doc), label).toEqual(want);
      expect(donors(again(doc)), label).toEqual(want);
    }
  });
  it('start from one atom each where the label has several alike', () => {
    // no source needed: two N of ethylenediamine, two O of a diether or a sulfone
    for (const [label, want] of [['H2NCH2CH2NH2', ['N1', 'N4']], ['MeOCH2CH2OMe', ['O1', 'O5']], ['MeSO2Me', ['O3', 'O4']], ['N2', ['N1', 'N2']]] as const) {
      const { doc } = onMetals(label, 2);
      expect(donors(doc), label).toEqual(want);
      expect(donors(again(doc)), label).toEqual(want);
    }
    expect([...metalEnds(onMetals('H2NCH2CH2NH2', 3).doc, 1).values()].every((e) => e.gives)).toBe(true);
  });
});

describe('Check Structure for a dative bond from a label', () => {
  it('asks which N of an azide, and which atom of an isocyanate on two metals', () => {
    for (const [label, count] of [['PhN3', 1], ['MeN3', 1], ['PhN3', 2], ['PhNCO', 1], ['PhNCO', 2]] as const) expect(warned(onMetals(label, count).doc), `${label} ${count}`).toMatch(/could be from several of its atoms/);
    // no source needed: an N and an O, or two kinds of N, on two metals
    for (const label of ['H2NCH2CH2OH', 'HOCH2CH2NH2', 'H2NCH2CH2NHCH2CH2NH2']) expect(warned(onMetals(label, 2).doc), label).toMatch(/could be from several of its atoms/);
    // no source needed: an amine and a nitrile have one N
    for (const label of ['PhCH2NH2', 'MeCN', 'PMe3']) expect(warned(onMetals(label, 1).doc), label).toBe('');
  });
  it('says when one N gives its pair to two metals', () => {
    for (const label of ['PhCH2NH2', 'PhCH2CN', 'MeCN']) expect(warned(onMetals(label, 2).doc), label).toMatch(/one lone pair to two metals/);
    // no source needed: one N for each metal
    expect(warned(onMetals('H2NCH2CH2NH2', 2).doc)).toBe('');
    expect(warned(onMetals('H2NCH2CH2NH2', 3).doc)).toMatch(/one lone pair to two metals/);
  });
});
