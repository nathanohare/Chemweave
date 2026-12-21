// Structure chemistry fixes: abbreviations told apart from drawn groups by what they stand for,
// a contracted group always one piece, the picture reader's wedge check run when its atoms and
// its SMILES are written in different orders, and the template choices' drawing signature.
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { possibleStereocentres } from '../src/chem/stereo';
import { selectedGroup } from '../src/chem/group-smiles';
import { addReadAt, readPlaced } from '../src/recognise/to-drawing';
import { parseSequence, type ReadGraph, type Vocab } from '../src/recognise/molscribe';

// (a label read as two pieces, to check that Contract Label refuses it: givenPairs is the step that
// could change a label's bonds, so it is made to drop them for one label used only here)
vi.mock('../src/chem/given-pairs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/chem/given-pairs')>();
  return {
    ...real,
    givenPairs: (...args: Parameters<typeof real.givenPairs>) => (args[1] === 'OEt' ? { atoms: args[0].atoms, bonds: [] } : real.givenPairs(...args)),
  };
});

/** A carbon with an OH, the label given and a drawn chain or ring on it; returns the doc and the carbon's id. */
function carbinol(label: string, drawn: (doc: Doc, from: number) => void): { doc: Doc; centre: number } {
  const doc = new Doc();
  const centre = doc.edit('d', () => {
    const c = doc.addAtom(0, 0);
    const o = doc.addAtom(0, -14, 8);
    const l = doc.addAtom(-14, 8, 6, { label });
    doc.addBond(c.id, o.id, 1);
    doc.addBond(c.id, l.id, 1);
    drawn(doc, c.id);
    return c.id;
  });
  return { doc, centre };
}

const chain = (n: number) => (doc: Doc, from: number) => {
  let prev = from;
  for (let k = 0; k < n; k++) { const a = doc.addAtom(14 + 14 * k, 8 + (k % 2) * 8); doc.addBond(prev, a.id, 1); prev = a.id; }
};

describe('possible stereocenters: an abbreviation is the group it stands for', () => {
  it('takes Et and a drawn CH2CH3 on one carbon as alike', () => {
    // pentan-3-ol, (CH3CH2)2CHOH, has two identical ethyl groups on C3 and no stereocenter
    // (IUPAC Gold Book, "chirality centre"; Clayden, Organic Chemistry, 2nd ed., ch. 14)
    const { doc, centre } = carbinol('Et', chain(2));
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(false);
  });

  it('still finds butan-2-ol\'s stereocenter, Et against a drawn methyl', () => {
    // butan-2-ol, CH3CH(OH)CH2CH3, is chiral at C2 (Clayden, Organic Chemistry, 2nd ed., ch. 14)
    const { doc, centre } = carbinol('Et', chain(1));
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(true);
  });

  it('takes Ph and a drawn phenyl on one carbon as alike', () => {
    // diphenylmethanol, Ph2CHOH, has two identical phenyl groups and no stereocenter
    const { doc, centre } = carbinol('Ph', (d, from) => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => d.addAtom(20 + 14 * Math.cos(k * Math.PI / 3), 8 + 14 * Math.sin(k * Math.PI / 3)));
      ring.forEach((a, k) => d.addBond(a.id, ring[(k + 1) % 6].id, k % 2 ? 1 : 2));
      d.addBond(from, ring[3].id, 1);
    });
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(false);
  });
});

describe('Contract Label: a group graph in more than one piece', () => {
  it('is refused, not written with a piece left out', () => {
    const doc = new Doc();
    const id = doc.edit('d', () => {
      const c = doc.addAtom(0, 0), l = doc.addAtom(14, 0, 8, { label: 'OEt' });
      doc.addBond(c.id, l.id, 1);
      return l.id;
    });
    expect('error' in selectedGroup(doc, [id])).toBe(true);
  });
});

// OpenSMILES specification 3.9.1, tetrahedral chirality: looking from the first neighbor (the
// carbon before the centre), H, Cl and Br run counterclockwise for @. Coordinates are drawing
// fixtures (as tests/batch-1425-recognition.test.ts), the SMILES starting with an atom the decoder
// gave no place, so it is in the SMILES but not among the symbols.
function placeless(center: string, withList: boolean): ReadGraph {
  return {
    smiles: `CC${center}(Cl)Br`,
    symbols: ['C', center, 'Cl', 'Br'],
    coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
    edges: [[0, 6, 0, 0], [5, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]],
    atomScores: [1, 1, 1, 1], confidence: 1,
    ...(withList ? { smilesAtoms: [1, 2, 3, 4] } : {}),
  };
}

describe('Structure from Picture: the wedge check with an atom left out of the symbols', () => {
  it('still checks the wedge against the SMILES', () => {
    expect(readPlaced(placeless('[C@H]', true)).problems).toEqual([]);
    expect(readPlaced(placeless('[C@@H]', true)).problems.join(' ')).toMatch(/opposite way/);
  });

  it('says so when the two orders can\'t be matched', () => {
    expect(readPlaced(placeless('[C@@H]', false)).problems.join(' ')).toMatch(/could not be checked/);
  });

  it('lists each symbol\'s atom in the SMILES, skipping one written with no place', () => {
    const v: Vocab = { itos: ['<pad>', '<sos>', '<eos>', '<unk>', '<mask>', 'C', 'l', 'O', '(', ')', '=', '[', ']', 'M', 'e'], offset: 15, maxx: 64, maxy: 64, special: 5, layers: 6, heads: 8, dk: 32, maxLen: 480, size: 384 };
    const x = (f: number) => 15 + Math.round(f * 63), y = (f: number) => 15 + 64 + Math.round(f * 63);
    // C (no place) C (x y) O (x y) <eos>
    const r = parseSequence(v, [5, 5, x(0), y(0), 7, x(1), y(1), 2]);
    expect(r.smiles).toBe('CCO');
    expect(r.symbols).toEqual(['C', 'O']);
    expect(r.smilesAtoms).toEqual([1, 2]);
  });
});

// Review fixes. Naphthalene's three Kekule structures and benzene's two are the same molecule
// (Clayden, Organic Chemistry, 2nd ed., ch. 7, "Delocalization and conjugation"): an aromatic ring
// is the same group however its bonds are drawn.
/** Six or ten ring carbons drawn from `from` (a phenyl, or a 1-naphthyl joined at C1), the double bonds given by pairs of ring places (all 1.5 with none). */
const ringFrom = (size: 6 | 10, doubles: [number, number][] | null) => (d: Doc, from: number) => {
  // 1-naphthyl places: 0 C1, 1 C2, 2 C3, 3 C4, 4 C4a, 5 C8a, 6 C5, 7 C6, 8 C7, 9 C8
  const bonds: [number, number][] = size === 6 ? [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]
    : [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [4, 6], [6, 7], [7, 8], [8, 9], [9, 5]];
  const at = Array.from({ length: size }, (_, k) => d.addAtom(30 + 14 * Math.cos(k), 30 + 14 * Math.sin(k)));
  for (const [a, b] of bonds) {
    const two = doubles?.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    d.addBond(at[a].id, at[b].id, doubles ? (two ? 2 : 1) : 1.5);
  }
  d.addBond(from, at[0].id, 1);
};
const benzeneKekule: [number, number][] = [[0, 1], [2, 3], [4, 5]];
const naphthaleneForms: [number, number][][] = [
  [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9]],
  [[5, 0], [1, 2], [3, 4], [6, 7], [8, 9]],
  [[0, 1], [2, 3], [4, 6], [7, 8], [9, 5]],
];

describe('possible stereocenters: an aromatic ring however its bonds are drawn', () => {
  it('takes Ph and a drawn phenyl with aromatic bonds as alike', () => {
    // diphenylmethanol, Ph2CHOH, has no stereocenter (Clayden, Organic Chemistry, 2nd ed., ch. 14)
    const { doc, centre } = carbinol('Ph', ringFrom(6, null));
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(false);
  });

  it('takes Np and a drawn 1-naphthyl as alike in each Kekule structure and with aromatic bonds', () => {
    // di(naphthalen-1-yl)methanol has two identical groups on its CH(OH) and no stereocenter (same source)
    for (const form of [...naphthaleneForms, null]) {
      const { doc, centre } = carbinol('Np', ringFrom(10, form));
      expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(false);
    }
  });

  it('takes two drawn phenyls as alike when one has aromatic bonds and one alternating bonds', () => {
    // diphenylmethanol again, both rings drawn out (same source)
    const doc = new Doc();
    const centre = doc.edit('d', () => {
      const c = doc.addAtom(0, 0), o = doc.addAtom(0, -14, 8);
      doc.addBond(c.id, o.id, 1);
      ringFrom(6, null)(doc, c.id);
      ringFrom(6, benzeneKekule)(doc, c.id);
      return c.id;
    });
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(false);
  });

  it('still finds cyclohex-2-en-1-ol\'s stereocenter', () => {
    // cyclohex-2-en-1-ol is chiral at C1: its ring arms are CH=CH and CH2 (Clayden, ch. 14)
    const doc = new Doc();
    const centre = doc.edit('d', () => {
      const c = doc.addAtom(0, 0), o = doc.addAtom(0, -14, 8);
      doc.addBond(c.id, o.id, 1);
      const r = [1, 2, 3, 4, 5].map((k) => doc.addAtom(14 * Math.cos(k), 14 * Math.sin(k)));
      doc.addBond(c.id, r[0].id, 1);
      doc.addBond(r[0].id, r[1].id, 2);
      for (let k = 1; k < 4; k++) doc.addBond(r[k].id, r[k + 1].id, 1);
      doc.addBond(r[4].id, c.id, 1);
      return c.id;
    });
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(centre)).toBe(true);
  });
});

// (OpenSMILES 3.9.1 as above; coordinates and bond types are drawing fixtures)
describe('Structure from Picture: the wedge check reports what it cannot check', () => {
  const graph = (over: Partial<ReadGraph>): ReadGraph => ({
    smiles: 'C[C@H](Cl)Br', symbols: ['C', '[C@H]', 'Cl', 'Br'],
    coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
    edges: [[0, 6, 0, 0], [5, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]],
    atomScores: [1, 1, 1, 1], confidence: 1, ...over,
  });
  const text = (g: ReadGraph) => readPlaced(g).problems.join(' ');

  it('gives no warning for a saved reading, which keeps no SMILES to check against', () => {
    expect(text(graph({ smiles: '' }))).not.toMatch(/could not be checked/);
  });

  it('still checks the plain case', () => {
    expect(readPlaced(graph({})).problems).toEqual([]);
  });

  it('warns for a centre with two wedges', () => {
    expect(text(graph({ edges: [[0, 1, 0, 0], [1, 0, 5, 5], [0, 6, 0, 0], [0, 6, 0, 0]] }))).toMatch(/could not be checked/);
  });

  it('warns when the other neighbors in the picture lie on one line', () => {
    expect(text(graph({ coords: [[0, -1], [0, 0], [-1, 0], [1, 0]] }))).toMatch(/could not be checked/);
  });

  it('warns when the bonds read don\'t join the neighbors the SMILES gives', () => {
    // the centre bonded to the O, and the Br to the O, where the SMILES bonds the centre to the Br
    expect(text(graph({
      smiles: 'C[C@H](Cl)Br.O', symbols: ['C', '[C@H]', 'Cl', 'Br', 'O'],
      coords: [[0, -1], [0, 0], [-1, 1], [1, 1], [1, 0]],
      edges: [[0, 6, 0, 0, 0], [5, 0, 1, 0, 1], [0, 1, 0, 0, 0], [0, 0, 0, 0, 1], [0, 1, 0, 1, 0]],
      atomScores: [1, 1, 1, 1, 1],
    }))).toMatch(/could not be checked/);
  });

  it('warns for a sulfoxide, whose lone pair the check does not place', () => {
    // methyl ethyl sulfoxide, C[S@](=O)CC, is chiral at S (Clayden, ch. 14); its three neighbors and lone pair
    expect(text(graph({
      smiles: 'C[S@](=O)CC', symbols: ['C', '[S@]', 'O', 'C', 'C'],
      coords: [[0, -1], [0, 0], [-1, 1], [1, 1], [2, 0]],
      edges: [[0, 6, 0, 0, 0], [5, 0, 2, 1, 0], [0, 2, 0, 0, 0], [0, 1, 0, 0, 1], [0, 0, 0, 1, 0]],
      atomScores: [1, 1, 1, 1, 1],
    }))).toMatch(/could not be checked/);
  });

  it('warns when a neighbor of the centre has no place', () => {
    // CC[C@H](Cl)Br: the second carbon, the centre's neighbor, is in the SMILES only
    expect(text(graph({ smiles: 'CC[C@H](Cl)Br', smilesAtoms: [0, 2, 3, 4] }))).toMatch(/could not be checked/);
  });

  it('warns, without failing, for a symbol list that points outside the SMILES', () => {
    for (const bad of [[-1, 2, 3, 4], [0.5, 1, 2, 3], [0, 1, 2, 9]]) expect(text(graph({ smiles: 'CC[C@H](Cl)Br', smilesAtoms: bad }))).toMatch(/could not be checked/);
  });
});

describe('Structure from Picture: a possible stereocenter with an abbreviation on it', () => {
  // C, O, the label, and a drawn chain of `drawn` carbons from the first carbon, no wedges
  const read = (label: string, drawn: number): string[] => {
    const symbols = ['C', 'O', label, ...Array<string>(drawn).fill('C')];
    const n = symbols.length;
    const edges = symbols.map(() => Array<number>(n).fill(0));
    const bond = (a: number, b: number) => { edges[a][b] = 1; edges[b][a] = 1; };
    bond(0, 1); bond(0, 2);
    for (let k = 0; k < drawn; k++) bond(k ? 2 + k : 0, 3 + k);
    const pts = symbols.map((_, k) => [14 * Math.cos(k * 1.3), 14 * Math.sin(k * 1.3)] as [number, number]);
    const doc = new Doc();
    return doc.edit('d', () => addReadAt(doc, { smiles: '', symbols, coords: pts, edges, atomScores: symbols.map(() => 1), confidence: 1 }, pts)).problems;
  };

  it('warns for iPr against a drawn propyl, which are different groups', () => {
    // 2-methylhexan-3-ol, (CH3)2CHCH(OH)CH2CH2CH3, is chiral at C3 (Clayden, ch. 14)
    expect(read('iPr', 3).join(' ')).toMatch(/possible stereocenter has no wedge/);
  });

  it('gives no warning for Et against a drawn ethyl', () => {
    // pentan-3-ol has no stereocenter (as above)
    expect(read('Et', 2).join(' ')).not.toMatch(/possible stereocenter/);
  });
});
