// An N2 or O2 label between a metal and another group (review finding): joined to both by plain
// bonds it is that group's N–N or O–O, not dinitrogen or dioxygen giving the metal a pair.
//
// Sources: dinitrogen, N≡N, is a two-electron L ligand and a diazenido, M–N=N–R, an X ligand or
// LX ligand, never a neutral donor only (Crabtree, The Organometallic Chemistry of the Transition
// Metals, 6th ed., sections 2.1 and 16.3); nitrogen's lowest valence is 3 and oxygen's 2.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { labelDonates } from '../src/chem/labels';
import { labelGivesPair } from '../src/chem/given-pairs';
import { toMolfile } from '../src/chem/molfile';

/** M–label–CH3 (or, with no `r`, M–label), every bond plain. */
function on(z: number, label: string, r = true): { d: Doc; a: number; b: number } {
  const d = new Doc();
  let a = 0, b = 0;
  d.edit('d', () => {
    const m = d.addAtom(100, 100, z), n = d.addAtom(114.4, 100, 7, { label });
    b = d.addBond(m.id, n.id, 1)!.id;
    a = n.id;
    if (r) d.addBond(n.id, d.addAtom(128.8, 100).id, 1);
  });
  return { d, a, b };
}

describe('an N2 or O2 label with a bond to another atom', () => {
  it('N2 between a metal and a methyl gives no pair: its bond to the metal is saved as an ordinary bond', () => {
    for (const z of [28, 44, 42]) {
      const { d, a, b } = on(z, 'N2');
      expect(labelGivesPair(d, d.atoms.get(a)!, d.bonds.get(b)!)).toBe(false);
      const { molblock } = toMolfile(d, [...d.atoms.keys()], '', { files: true, v3000: true });
      // (V3000 bond type 9 is a coordination bond: BIOVIA CTfile Formats)
      expect(molblock).not.toMatch(/^M {2}V30 \d+ 9 /m);
      // (nor is its N–N the N≡N of dinitrogen)
      expect(molblock).not.toMatch(/^M {2}V30 \d+ 3 /m);
    }
  });
  it('N2 and O2 on the metal alone still give it a pair', () => {
    for (const l of ['N2', 'O2']) {
      const { d, a, b } = on(28, l, false);
      expect(labelGivesPair(d, d.atoms.get(a)!, d.bonds.get(b)!), l).toBe(true);
    }
    // (an N with a double bond to the other atom and one to its N has its three bonds: a hydrazone's N gives a pair)
    expect([labelDonates('N2', 0), labelDonates('N2', 1), labelDonates('N2', 2)]).toEqual([true, false, true]);
    expect(labelDonates('NH3', 0)).toBe(true);
  });
});
