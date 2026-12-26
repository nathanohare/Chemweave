// @vitest-environment node
//
// Coordinators #2337: the charge typed after the halogens of a carbon is the carbon's.

import { describe, expect, it } from 'vitest';
import { labelSmiles } from '../src/chem/expand';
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
  });
  it('stays as it was where the carbon has four bonds, or the charge is another atom’s', () => {
    // (Source: IUPAC Gold Book, "halonium ions", for a charge on the halogen of a carbon with four bonds)
    expect(charges('CF3I+')).toEqual(['I+1']);
    expect(charges('CF3CH2+')).toEqual(['C+1']);
    expect(charges('BF4-')).toEqual(['B-1']);
    expect(charges('SCl3+')).toEqual(['S+1']);
    // (a group's name, whose carbon has hydrogens of its own, and a carbonyl written from its O)
    for (const label of ['CyBr+', 'iPrI+', 'PhBr+', 'OCF2+']) expect(labelSmiles({ label } as never, 0), label).toMatch(/\[(?:Br|I|F)\+\]/);
  });
});
