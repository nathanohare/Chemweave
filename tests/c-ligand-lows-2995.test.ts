// Metal ligands and what a drawing says of its isomer (coordinators #2995 and #2970, the lows of two outside
// reviews). Every structure here is drawn in the test itself, with textbook chemistry only.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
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
  // (an isocyanide is read as M←C⁻≡N⁺–R, as a carbonyl is read as M←C⁻≡O⁺: the nitrogen as drawn has four
  // bonds, which no neutral nitrogen has. Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed.,
  // §13.4.2, "Ligands Similar to CO": CNR binds through its carbon as CO does, and a free isocyanide is
  // written [C-]#[N+]R, as PubChem writes methyl isocyanide, CID 11646.)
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

  // (no source needed: what is written is the three atoms selected, M–C≡N, which is the drawing above)
  it('writes the part selected as it is drawn, where the R on the nitrogen is left out', async () => {
    const doc = drawn(7, true);
    const some = [...doc.atoms.keys()].slice(0, 3);
    expect(drawnOutMolfile(doc, some, { coordination: true }).molblock).toBe(drawnOutMolfile(drawn(7, false), drawn(7, false).atoms.keys(), { coordination: true }).molblock);
  });
});

describe('a thiocyanate whose sulfur is on a second metal', () => {
  // (a thiocyanate is a pseudohalide, an ion of one minus: IUPAC Gold Book, "pseudohalogens". Bridging it
  // end to end to a second metal takes nothing away from the first, which still holds the N end of a −1
  // ligand, so platinum is platinum(II), square planar: Miessler, Fischer and Tarr, Inorganic Chemistry,
  // 5th ed., §10.6. Its two forms are then cis and trans, §9.3.2.)
  it('still counts as a ligand that takes an electron, so cis and trans are told apart', () => {
    const cis = tagOf(complex(78, [BRIDGING_NCS, BRIDGING_NCS, AMMINE, AMMINE]));
    const trans = tagOf(complex(78, [BRIDGING_NCS, AMMINE, BRIDGING_NCS, AMMINE]));
    expect(cis).not.toBe('');
    expect(differentIsomers(cis, trans)).toBe(true);
    // and the lone thiocyanate is told apart as before
    expect(differentIsomers(tagOf(complex(78, [NCS, NCS, AMMINE, AMMINE])), tagOf(complex(78, [NCS, AMMINE, NCS, AMMINE])))).toBe(true);
  });

  it('but one carrying a carbon on its sulfur is no such ligand', () => {
    const onSulfur: Chain = [[7, 1], [6, 2], [16, 2], [6, 1]];
    expect(tagOf(complex(78, [onSulfur, onSulfur, AMMINE, AMMINE]))).toBe('');
  });
});

describe('a metal with six ligands, one chelate ring and four ligands alike', () => {
  // (the ring lies across two neighboring places, since a ring of seven atoms at most cannot reach across
  // the metal, and every other place holds the same ligand: Miessler, Fischer and Tarr, §9.3, on the
  // isomers of six-coordinate complexes, gives one form for [M(AA)B4]. The same follows for a ring whose
  // two donors are unlike, [M(AB)C4]: the octahedron's rotations carry any pair of neighboring places to
  // any other, in either order, so A and B can be placed one way only, and the plane through the metal, A
  // and B is a mirror, so there is no second hand either.)
  /** Cobalt with four ammines and a two-carbon chelate ring, its donors the elements given. */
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

describe('Electron Count and the reader agree about an isocyanide', () => {
  // (CNR gives two electrons through its carbon, as CO does: Miessler, Fischer and Tarr, §13.4.2. So
  // Cr(CNMe)6, like Cr(CO)6, is an 18-electron complex.)
  it('counts it as a ligand that gives a pair, as a carbonyl is counted', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const cr = doc.addAtom(0, 0, 24).id;
      const corners = [[1, 0], [0.5, 0.85], [-0.5, 0.85], [-1, 0], [-0.5, -0.85], [0.5, -0.85]];
      for (const [x, y] of corners) {
        const c = doc.addAtom(x * 16, y * 16, 6).id, n = doc.addAtom(x * 32, y * 32, 7).id;
        doc.addBond(cr, c, 1);
        doc.addBond(c, n, 3);
        doc.addBond(n, doc.addAtom(x * 48, y * 48, 6).id, 1);
      }
    });
    const [cr] = doc.atoms.keys();
    expect(countElectrons(doc, cr).map((c) => `${c.symbol}${c.oxidation}/${c.electrons}`)).toEqual(['Cr0/18']);
  });
});

describe('a carbonyl or isocyanide bridging two metals', () => {
  // (a bridging CO gives one electron to each metal in the neutral count, not a pair to each: in the
  // bridged form of Co2(CO)8 each cobalt has three terminal CO, a share of two bridging CO and the
  // cobalt–cobalt bond, which is 18 electrons with cobalt(0). Miessler, Fischer and Tarr, Inorganic
  // Chemistry, 5th ed., §13.4.2 and §13.4.3 (bridging carbonyls in Co2(CO)8, each metal 18 electrons).
  // An isocyanide is counted as a carbonyl is, §13.4.2, "Ligands Similar to CO".)
  const dimer = (end: number, methyl: boolean): { doc: Doc; metals: number[] } => {
    const doc = new Doc();
    let first = 0, second = 0;
    doc.edit('Draw', () => {
      first = doc.addAtom(-20, 0, 27).id;
      second = doc.addAtom(20, 0, 27).id;
      doc.addBond(first, second, 1);
      for (const [m, side] of [[first, -1], [second, 1]] as const) {
        for (let i = 0; i < 3; i++) {
          const c = doc.addAtom(side * 45, -30 + i * 30, 6).id, o = doc.addAtom(side * 70, -30 + i * 30, 8).id;
          doc.addBond(m, c, 1);
          doc.addBond(c, o, 3);
        }
      }
      for (const up of [-1, 1]) {
        const c = doc.addAtom(0, up * 25, 6).id, far = doc.addAtom(0, up * 50, end).id;
        doc.addBond(first, c, 1);
        doc.addBond(second, c, 1);
        doc.addBond(c, far, 3);
        if (methyl) doc.addBond(far, doc.addAtom(20, up * 70, 6).id, 1);
      }
    });
    return { doc, metals: [first, second] };
  };

  it('gives each metal one of its electrons, not a pair each', () => {
    for (const [end, methyl] of [[8, false], [7, true]] as const) {
      const { doc, metals } = dimer(end, methyl);
      expect(countElectrons(doc, metals[0]).map((c) => `${c.symbol}${c.oxidation}/${c.electrons}`)).toEqual(['Co0/18', 'Co0/18']);
    }
  });
});
