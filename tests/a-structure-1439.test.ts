// Structure chemistry fixes: abbreviations told apart from drawn groups by what they stand for,
// a contracted group always one piece, the picture reader's wedge check run when its atoms and
// its SMILES are written in different orders, and the template choices' drawing signature.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// (first: it has the givenPairs made up below only when it is loaded before what given-pairs.ts itself loads)
import { selectedGroup } from '../src/chem/group-smiles';
import { Doc } from '../src/model';
import { labelReadAsGroup, possibleStereocentres } from '../src/chem/stereo';
import { addNicknames, removeNickname } from '../src/chem/labels';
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

/** What a branch atom has beside its element. */
type AtomOver = Parameters<Doc['addAtom']>[3];
/** A branch: its atoms (element, and what else each has), the first joined to the center, and its bonds by their places. */
interface Branch { atoms: [number, AtomOver?][]; bonds?: [number, number, number][]; endAttach?: number }

/** Whether a CH(OH) carbon carrying the two branches is a possible stereocenter. */
function centreOf(...branches: Branch[]): boolean {
  const doc = new Doc();
  const centre = doc.edit('d', () => {
    const c = doc.addAtom(0, 0), o = doc.addAtom(0, -14, 8);
    doc.addBond(c.id, o.id, 1);
    branches.forEach((br, side) => {
      const at = br.atoms.map(([z, over], k) => doc.addAtom((side ? 1 : -1) * (14 + 14 * k), 8 + (k % 2) * 8, z, over).id);
      const join = doc.addBond(c.id, at[0], 1);
      if (br.endAttach !== undefined) doc.updateBond(join.id, { endAttach: br.endAttach });
      for (const [x, y, order] of br.bonds ?? []) doc.addBond(at[x], at[y], order);
    });
    return c.id;
  });
  return possibleStereocentres(doc, doc.atoms.keys()).has(centre);
}
const text = (label: string, over: AtomOver = {}, z = 6): Branch => ({ atoms: [[z, { label, ...over }]] });

// A CH(OH) with two identical groups has no stereocenter, one with two different groups has one
// (IUPAC Gold Book, "chirality centre"); the groups' structures are those of Clayden, Organic
// Chemistry, 2nd ed., ch. 2 (organic structures), ch. 8 (acidity, basicity) and ch. 37 (radicals).
describe('possible stereocenters: an abbreviation read with all its marks', () => {
  const nicks = { Xba: '[C@H](F)Cl', Xbb: '[C@@H](F)Cl', Xbe: '/C=C/C', Xbz: '/C=C\\C' };
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const k of Object.keys(nicks)) removeNickname(k); });

  it('tells abbreviations that differ only in R/S or E/Z apart', () => {
    // (a carbon with an R and an S group alike otherwise is a pseudoasymmetric stereocenter, one
    // with an E and a Z group a stereocenter: IUPAC 2013 recommendations, P-91.2.1.1 and P-93.5)
    expect(centreOf(text('Xba'), text('Xbb'))).toBe(true);
    expect(centreOf(text('Xbe'), text('Xbz'))).toBe(true);
    expect(centreOf(text('Xba'), text('Xba'))).toBe(false);
  });

  it('leaves a contracted group of thousands of atoms to its text', () => {
    const doc = new Doc();
    const [small, big] = doc.edit('d', () => ['CC', 'C'.repeat(5000)].map((group, k) => {
      const c = doc.addAtom(0, 40 * k), l = doc.addAtom(14, 40 * k, 6, { label: 'Grp', group });
      doc.addBond(c.id, l.id, 1);
      return l.id;
    }));
    expect(labelReadAsGroup(doc, small, () => true)?.atoms.length).toBe(2);
    expect(labelReadAsGroup(doc, big, () => true)).toBe(null);
  });

  it('tells a cyclopentenyl from a cyclopentyl diradical', () => {
    const ring = (order: number, over?: AtomOver): Branch => ({
      atoms: [[6], [6], [6, over], [6, over], [6]], bonds: [[0, 1, 1], [1, 2, 1], [2, 3, order], [3, 4, 1], [4, 0, 1]],
    });
    expect(centreOf(ring(2), ring(1, { radical: 'doublet' }))).toBe(true);
    expect(centreOf(ring(2), ring(2))).toBe(false);
  });

  it('takes a radical chain end and its CH2 label as alike', () => {
    const arm = (over?: AtomOver): Branch => ({ atoms: [[6], [6, over]], bonds: [[0, 1, 1]] });
    expect(centreOf(arm({ radical: 'doublet' }), arm({ label: 'CH2' }))).toBe(false);
    expect(centreOf(arm({ radical: 'doublet' }), arm())).toBe(true);
  });

  it('counts a hydrogen drawn out as one of its atom\'s hydrogens', () => {
    const ethyl: Branch = { atoms: [[6], [6], [1], [1], [1]], bonds: [[0, 1, 1], [0, 2, 1], [1, 3, 1], [1, 4, 1]] };
    expect(centreOf(text('Et'), ethyl)).toBe(false);
    expect(centreOf({ atoms: [[6], [6]], bonds: [[0, 1, 1]] }, ethyl)).toBe(false);
    const methoxy = (d: AtomOver): Branch => ({ atoms: [[8], [6], [1, d], [1, d], [1, d]], bonds: [[0, 1, 1], [1, 2, 1], [1, 3, 1], [1, 4, 1]] });
    expect(centreOf(text('OCD3', {}, 8), methoxy({ isotope: 2 }))).toBe(false);
    expect(centreOf(text('OMe', {}, 8), methoxy({ isotope: 2 }))).toBe(true);
  });

  it('reads an abbreviation whose bond meets a later character of it, which tells no atom', () => {
    const chain: Branch = { atoms: [[6], [6]], bonds: [[0, 1, 1]] };
    expect(centreOf({ ...text('Et'), endAttach: 1 }, chain)).toBe(false);
    // (the N of CH3NH is an atom of its own: joined there, the label is told by its text)
    const doc = new Doc();
    const [atN, atC] = doc.edit('d', () => [3, 0].map((endAttach) => {
      const c = doc.addAtom(0, 40 * endAttach), l = doc.addAtom(14, 40 * endAttach, 6, { label: 'CH3NH' });
      doc.updateBond(doc.addBond(c.id, l.id, 1).id, { endAttach });
      return l.id;
    }));
    expect(labelReadAsGroup(doc, atN, () => true)).toBe(null);
    expect(labelReadAsGroup(doc, atC, () => true)).not.toBe(null);
  });

  it('counts a charged abbreviation\'s hydrogens with its charge', () => {
    // dimethylammonium, NH+(CH3)2, and methylammonium, NH2+(CH3)
    expect(centreOf(text('NMe2', { charge: 1 }, 7), { atoms: [[7, { charge: 1 }], [6], [6]], bonds: [[0, 1, 1], [0, 2, 1]] })).toBe(false);
    expect(centreOf(text('NHMe', { charge: 1 }, 7), { atoms: [[7, { charge: 1 }], [6]], bonds: [[0, 1, 1]] })).toBe(false);
  });

  it('puts a label\'s own charge on the atom that takes it, once', () => {
    // a carboxylate, C(=O)O−, and trimethylammonium, N+(CH3)3
    expect(centreOf(text('CO2', { charge: -1 }), { atoms: [[6], [8], [8, { charge: -1 }]], bonds: [[0, 1, 2], [0, 2, 1]] })).toBe(false);
    expect(centreOf(text('NMe3+', { charge: 1 }, 7), { atoms: [[7, { charge: 1 }], [6], [6], [6]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]] })).toBe(false);
    expect(centreOf(text('NH3+', { charge: 1 }, 7), { atoms: [[7, { charge: 1 }]] })).toBe(false);
  });

  it('gives a label\'s mass number only to an atom of its element', () => {
    const methoxy = (over?: AtomOver): Branch => ({ atoms: [[8, over], [6]], bonds: [[0, 1, 1]] });
    expect(centreOf(text('OMe', { isotope: 2 }, 1), methoxy())).toBe(false);
    expect(centreOf(text('NH2', { isotope: 2 }, 1), { atoms: [[7]] })).toBe(false);
    expect(centreOf(text('OMe', { isotope: 18 }, 8), methoxy({ isotope: 18 }))).toBe(false);
    expect(centreOf(text('OMe', { isotope: 18 }, 8), methoxy())).toBe(true);
  });

  it('reads a label by the order of the bond it is on', () => {
    // CH=CH–NH–CH3, an enamine (Clayden, ch. 11): MeNC on a double bond is no isocyanide, whose C
    // takes a single bond
    const vinyl = (end: Branch['atoms'], bonds: [number, number, number][] = []): Branch => ({ atoms: [[6], ...end], bonds: [[0, 1, 2], ...bonds] });
    expect(centreOf(vinyl([[6, { label: 'MeNC' }]]), vinyl([[6], [7], [6]], [[1, 2, 1], [2, 3, 1]]))).toBe(false);
  });
});

describe('Contract Label: a label\'s own mass number', () => {
  it('stays with an atom of its element', () => {
    // an OMe typed on a deuterium atom is a methoxy group, on an oxygen-18 atom an 18O one
    const group = (z: number, isotope: number) => {
      const doc = new Doc();
      const id = doc.edit('d', () => {
        const c = doc.addAtom(0, 0), l = doc.addAtom(14, 0, z, { label: 'OMe', isotope });
        doc.addBond(c.id, l.id, 1);
        return l.id;
      });
      return JSON.stringify(selectedGroup(doc, [id]));
    };
    expect(group(1, 2)).toMatch(/OC/);
    expect(group(1, 2)).not.toContain('[2');
    expect(group(8, 18)).toContain('[18O');
  });
});

describe('Structure from Picture: a stereo mark the SMILES reader could not keep', () => {
  it('is reported as a wedge that could not be checked', () => {
    // a ring number opened at the centre and never closed (OpenSMILES 3.4: ring numbers come in pairs)
    const g: ReadGraph = {
      smiles: 'C[C@H]1(Cl)Br', symbols: ['C', '[C@H]', 'Cl', 'Br'],
      coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
      edges: [[0, 6, 0, 0], [5, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]],
      atomScores: [1, 1, 1, 1], confidence: 1,
    };
    expect(readPlaced(g).problems.join(' ')).toMatch(/could not be checked/);
    // (no mark written there: nothing to check against)
    expect(readPlaced({ ...g, smiles: 'C[CH]1(Cl)Br' }).problems.join(' ')).not.toMatch(/could not be checked/);
  });
});
