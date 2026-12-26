// @vitest-environment node
//
// Coordinators #2337: the charge typed after the halogens of a carbon is the carbon's.

import { describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { labelSmiles, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { Doc } from '../src/model';

/** The charges in a file of `label`, alone or on a methyl: "C+1", and how many hydrogens its species has. */
function charges(label: string, bonded = false): string[] {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(14.4, 0, 6, { label }).id; if (bonded) doc.addBond(doc.addAtom(0, 0, 6).id, id, 1); });
  const lines = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n'), n = Number(lines[3].slice(0, 3));
  const symbols = lines.slice(4, 4 + n).map((l) => l.slice(31, 34).trim());
  return lines.filter((l) => l.startsWith('M  CHG')).flatMap((l) => [...l.slice(9).matchAll(/(\d+) +(-?\d+)/g)].map((m) => `${symbols[Number(m[1]) - 1]}${Number(m[2]) > 0 ? '+' : ''}${m[2]}`));
}

describe('a halogenated carbocation or carbanion typed as a formula', () => {
  it('has its charge on the carbon, not on the last halogen', () => {
    // (Source: IUPAC Gold Book, "carbenium ion" and "carbanion": a carbon with three bonds that bears the charge; "acylium ions" for COCl+)
    for (const label of ['CF3+', 'CCl3+', 'CHF2+', 'CHCl2+', 'CH2F+', 'COCl+']) expect(charges(label), label).toEqual(['C+1']);
    for (const label of ['CF3-', 'CCl3-', 'CHCl2-']) expect(charges(label), label).toEqual(['C-1']);
    expect(labelSmiles({ label: 'CF3+' } as never, 0)).toBe('[C+](F)(F)F');
    expect(readSpecies('CHCl2+')).toMatchObject({ charge: 1 });
    expect(charges('CF2+', true)).toEqual(['C+1']);
    // (its other groups written as abbreviations, tritium, a C=S, an ether's CF2, and a CF3 written before it)
    for (const label of ['Me2CCl+', 'CMe2Cl+', 'Ph2CCl+', 'CT2F+', 'CSCl+', 'MeOCF2+', 'HOCF2+', 'CF3CF2+']) expect(charges(label), label).toEqual(['C+1']);
  });
  it('is drawn out by Expand Label with the bond it has', () => {
    const smiles = (order: 1 | 2, label = 'CF2+', isotope?: number): string | null => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(14.4, 0, isotope ? 17 : 6, { label, ...(isotope ? { isotope } : {}) }).id; doc.addBond(doc.addAtom(0, 0, 6).id, id, order); });
      return oneBondSmiles(doc, doc.atoms.get(id)!);
    };
    // (no source needed: the label's own atoms, two F on the C with its +)
    expect(smiles(1)).toBe('[C+](F)F');
    // (on a double bond the carbon has four: no carbocation)
    expect(smiles(2)).toMatch(/\[F\+\]/);
    expect(smiles(2)).not.toContain('[C+]');
    // (the sign typed raised, and a chlorine with a mass number: the same)
    expect(smiles(2, 'CF2⁺')).toBe(smiles(2));
    expect(smiles(2, 'CFCl+', 37)).toMatch(/\[37Cl\+\]/);
    expect(smiles(2, 'CFCl+', 37)).not.toContain('[C+]');
  });
  it('and a bond drawn to its halogen leaves no neutral halogen with two bonds', () => {
    // (each label, with the character each bond is drawn to: a carbocation, carbanions, a neutral CHClF, and a second bond at the N)
    for (const [label, ...at] of [['CCl2F+', 4], ['CF2Cl-', 3], ['CF2Br-', 3], ['CHClF', 2], ['CHClF+', 2], ['C(=N)F+', 3, 5]] as [string, ...number[]][]) {
      const doc = new Doc();
      doc.edit('Draw', () => { const l = doc.addAtom(14.4, 0, 6, { label }).id; at.forEach((beginAttach, k) => doc.addBond(l, doc.addAtom(28.8, 14.4 * k, 6).id, 1, 'solid', { beginAttach })); });
      const lines = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n'), [n, m] = [Number(lines[3].slice(0, 3)), Number(lines[3].slice(3, 6))];
      const symbols = lines.slice(4, 4 + n).map((l) => l.slice(31, 34).trim()), bonds = lines.slice(4 + n, 4 + n + m).map((l) => [Number(l.slice(0, 3)), Number(l.slice(3, 6))]);
      const charged = new Set(lines.filter((l) => l.startsWith('M  CHG')).flatMap((l) => [...l.slice(9).matchAll(/(\d+) +(-?\d+)/g)].map((x) => Number(x[1]))));
      expect(symbols.filter((x, i) => ['F', 'Cl', 'Br'].includes(x) && !charged.has(i + 1) && bonds.filter((b) => b.includes(i + 1)).length > 1), label).toEqual([]);
    }
  });
  it('and a halogen that can have the bond keeps it: a bridging chloride, and a halonium', () => {
    // (Source: IUPAC Gold Book, "halonium ions" (R2X+); Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 27, the chloride bridges of [PdCl2(PR3)]2)
    const ends = (label: string, first: number, at: number, z: number): string[] => {
      const doc = new Doc();
      doc.edit('Draw', () => { const l = doc.addAtom(14.4, 0, first, { label }).id; if (first === 6) doc.addBond(doc.addAtom(0, 0, 6).id, l, 1); doc.addBond(l, doc.addAtom(28.8, 0, z).id, 1, 'solid', { beginAttach: at }); });
      const lines = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n'), v3 = lines.filter((l) => /^M {2}V30 \d/.test(l)).map((l) => l.slice(7).split(/\s+/)), n = Number(lines[3].slice(0, 3));
      const symbols = v3.length ? v3.filter((x) => /[A-Z]/.test(x[1])).map((x) => x[1]) : lines.slice(4, 4 + n).map((l) => l.slice(31, 34).trim());
      const bonds = v3.length ? v3.filter((x) => !/[A-Z]/.test(x[1])).map((x) => [Number(x[2]), Number(x[3])]) : lines.slice(4 + n, 4 + n + Number(lines[3].slice(3, 6))).map((l) => [Number(l.slice(0, 3)), Number(l.slice(3, 6))]);
      return bonds.map((b) => b.map((i) => symbols[i - 1]).sort().join('-')).sort();
    };
    expect(ends('PdCl', 46, 2, 46)).toEqual(['Cl-Pd', 'Cl-Pd']);
    expect(ends('PdBr', 46, 2, 46)).toEqual(['Br-Pd', 'Br-Pd']);
    expect(ends('CH2I+', 6, 3, 6)).toEqual(['C-C', 'C-I', 'C-I']);
    expect(ends('CF2Br+', 6, 3, 6)).toEqual(['Br-C', 'Br-C', 'C-C', 'C-F', 'C-F']);
  });
  it('and a carbocation gives a metal no pair of electrons', () => {
    // (Source: Green, J. Organomet. Chem. 1995, 500, 127: an alkyl, one electron from it and one from the metal, is an X ligand)
    const count = (label: string): number[] => {
      const doc = new Doc();
      let pd = 0;
      doc.edit('Draw', () => { pd = doc.addAtom(0, 0, 46).id; doc.addBond(pd, doc.addAtom(14.4, 0, 6, { label }).id, 1); });
      const c = countElectrons(doc, pd).find((x) => x.metal === pd)!;
      return [c.l, c.x];
    };
    expect([count('CF3+'), count('CF3')]).toEqual([[0, 1], [0, 1]]);
  });
  it('stays as it was where the carbon has four bonds, or the charge is another atom’s', () => {
    // (Source: IUPAC Gold Book, "halonium ions", for a charge on the halogen of a carbon with four bonds)
    expect(charges('CF3I+')).toEqual(['I+1']);
    // (a C=F written so has a double bond to it)
    expect(labelSmiles({ label: 'C=F+' } as never, 1)).toMatch(/=\[F\+\]/);
    expect(charges('CF3CH2+')).toEqual(['C+1']);
    expect(charges('BF4-')).toEqual(['B-1']);
    expect(charges('SCl3+')).toEqual(['S+1']);
    // (a group's name, whose carbon has hydrogens of its own, and a carbonyl written from its O)
    for (const label of ['CyBr+', 'iPrI+', 'PhBr+', 'OCF2+']) expect(labelSmiles({ label } as never, 0), label).toMatch(/\[(?:Br|I|F)\+\]/);
  });
});
