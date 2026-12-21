// Structure chemistry fixes: abbreviations told apart from drawn groups by what they stand for,
// a contracted group always one piece, the picture reader's wedge check run when its atoms and
// its SMILES are written in different orders, and the template choices' drawing signature.
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { possibleStereocentres } from '../src/chem/stereo';
import { selectedGroup } from '../src/chem/group-smiles';
import { readPlaced } from '../src/recognise/to-drawing';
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
