// Metal ligands and what a drawing says of its isomer (coordinators #2995 and #2970, the lows of two outside
// reviews). Every structure here is drawn in the test itself, with textbook chemistry only.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { structures } from '../src/cli/ops';
import { differentIsomers, leftOutStereo, tellsIsomer } from '../src/chem/left-out-stereo';
import { drawnOutMolfile } from '../src/chem/molfile';

const smiles = async (doc: Doc): Promise<string> => (await structures(doc)).map((s) => s.smiles).join('.');
const tagOf = (doc: Doc): string => leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock);

type Chain = [element: number, order: number, charge?: number][];
/** A metal with these ligands round it, each a chain of [element, order of the bond to the atom before it]. */
function complex(z: number, ligands: Chain[], { charge = 0, hexagon = false } = {}): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const m = doc.addAtom(0, 0, z, { charge }).id;
    const corners = hexagon
      ? [[1, 0], [0.5, 0.85], [-0.5, 0.85], [-1, 0], [-0.5, -0.85], [0.5, -0.85]]
      : [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ligands.forEach((l, i) => {
      let last = m;
      const [x, y] = corners[i];
      l.forEach(([el, order, c = 0], k) => { const a = doc.addAtom(x * 16 * (k + 1), y * 16 * (k + 1), el, { charge: c }).id; doc.addBond(last, a, order); last = a; });
    });
  });
  return doc;
}
const AMMINE: Chain = [[7, 1]];
/** An N-bound thiocyanate, M–N=C=S, and the same with its sulfur on a silver. */
const NCS: Chain = [[7, 1], [6, 2], [16, 2]], BRIDGING_NCS: Chain = [[7, 1], [6, 2], [16, 2], [47, 1]];

describe('an isocyanide drawn with plain atoms', () => {
  // (an isocyanide is read as M←C⁻≡N⁺–R, as a carbonyl is read as M←C⁻≡O⁺: a neutral nitrogen with three
  // bonds where the carbon beside it also carries a metal has a valence no atom has. Miessler, Fischer and
  // Tarr, Inorganic Chemistry, 5th ed., §13.2: CNR binds as CO does, through its carbon.)
  const drawn = (end: number, methyl: boolean): Doc => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const fe = doc.addAtom(0, 0, 26).id, c = doc.addAtom(20, 0, 6).id, far = doc.addAtom(40, 0, end).id;
      doc.addBond(fe, c, 1);
      doc.addBond(c, far, 3);
      if (methyl) doc.addBond(far, doc.addAtom(60, 0, 6).id, 1);
    });
    return doc;
  };

  it('is read, as a carbonyl drawn the same way is', async () => {
    expect(await smiles(drawn(7, true))).toBe('C[N+]#[C-]->[Fe]');
    expect(await smiles(drawn(8, false))).toBe('[O+]#[C-]->[Fe]');
  });

  // (no source needed: a cyanide's nitrogen carries nothing, so M–C≡N is drawn as it is read, and the
  // SMILES below is that drawing written out, not a compound looked up)
  it('leaves a cyanide, whose nitrogen carries nothing, as it is drawn', async () => {
    expect(await smiles(drawn(7, false))).toBe('N#[C][Fe]');
  });
});

describe('a thiocyanate whose sulfur is on a second metal', () => {
  // (a thiocyanate is a pseudohalide, an ion of one minus: IUPAC Gold Book, "pseudohalogens". Bridging it
  // to a second metal takes nothing away from the first, which still holds the N end of a −1 ligand, so
  // PtII is square planar and its two forms are cis and trans: Miessler, Fischer and Tarr, §10.6.)
  it('still counts as a ligand that takes an electron, so cis and trans are told apart', () => {
    const cis = tagOf(complex(78, [BRIDGING_NCS, BRIDGING_NCS, AMMINE, AMMINE]));
    const trans = tagOf(complex(78, [BRIDGING_NCS, AMMINE, BRIDGING_NCS, AMMINE]));
    expect(cis).not.toBe('');
    expect(differentIsomers(cis, trans)).toBe(true);
    // and the lone thiocyanate is told apart as before
    expect(differentIsomers(tagOf(complex(78, [NCS, NCS, AMMINE, AMMINE])), tagOf(complex(78, [NCS, AMMINE, NCS, AMMINE])))).toBe(true);
  });

  it('but a thiocyanate carrying a carbon, a thiocyanate ester, is no such ligand', () => {
    const ester: Chain = [[7, 1], [6, 2], [16, 2], [6, 1]];
    expect(tagOf(complex(78, [ester, ester, AMMINE, AMMINE]))).toBe('');
  });
});

describe('ligands joined through another metal', () => {
  // (a chelate ring is a ring through the ligands themselves: IUPAC Gold Book, "chelation". Two ammines
  // both bonded to a potassium are not joined to each other for this metal's sake.)
  it('are no chelate ring, so they say nothing of this metal\u2019s isomer', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, 78).id;
      const at = [[-16, -16], [16, -16], [16, 16], [-16, 16]].map(([x, y], i) => doc.addAtom(x, y, i < 2 ? 7 : 17).id);
      for (const id of at) doc.addBond(m, id, 1);
      const k = doc.addAtom(0, -34, 19).id;
      doc.addBond(at[0], k, 1);
      doc.addBond(k, at[1], 1);
    });
    const through = tagOf(doc);
    expect(through).not.toBe('');
    expect(tellsIsomer(through)).toBe(true);
  });
});

describe('a metal with six ligands, one chelate ring and four ligands alike', () => {
  // (the ring lies across two neighboring places and every other place holds the same ligand, so there is
  // one form whether the ring's two donors are alike or not: [Co(en)(NH3)4]³⁺ and [Co(gly)(NH3)4]²⁺.
  // Miessler, Fischer and Tarr, §9.3, on the isomers of [M(AA)(B)4].)
  const cobalt = (donors: [number, number], hexagon: boolean): string => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, 27, { charge: 3 }).id;
      const corners = hexagon ? [[14, 0], [7, 12], [-7, 12], [-14, 0], [-7, -12], [7, -12]] : [[18, 4], [10, 16], [-14, 14], [-18, -2], [-8, -16], [10, -14]];
      const at = corners.map(([x, y], i) => doc.addAtom(x, y, i < 2 ? donors[i] : 7).id);
      for (const id of at) doc.addBond(m, id, 1);
      const c1 = doc.addAtom(26, 16, 6).id, c2 = doc.addAtom(18, 26, 6).id;
      doc.addBond(at[0], c1, 1);
      doc.addBond(c1, c2, 1);
      doc.addBond(c2, at[1], 1);
    });
    return leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock);
  };

  it('has one form, drawn as a hexagon or crooked, whether its ring\u2019s donors are alike or not', () => {
    for (const donors of [[7, 7], [7, 8]] as [number, number][]) {
      expect(tellsIsomer(cobalt(donors, false))).toBe(false);
      expect(tellsIsomer(cobalt(donors, true))).toBe(false);
      expect(cobalt(donors, false)).toBe(cobalt(donors, true));
    }
  });
});
