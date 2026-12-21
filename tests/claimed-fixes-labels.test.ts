// Condensed labels, nicknames and molfile export: the claimed-issue fixes (workstream W1). Each
// expected structure is a textbook compound with its PubChem CID (or the source named beside it),
// never the program's own answer.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addNicknames, labelDonates, labelGraph, labelSpec, layoutLabel, parseSmiles, removeNickname, tokenize, NICKNAMES, kekulize } from '../src/chem/labels';
import { formulaFromJson } from '../src/chem/formula';
import { freeLigandFor, ligandTemplateFor } from '../src/chem/expand';
import { selectedGroup } from '../src/chem/group-smiles';
import { writeMolFile, writeSdfFile } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** RDKit's canonical SMILES of a molfile or SMILES ('INVALID' when it can't be read). */
function canon(input: string): string {
  const m = RDKit.get_mol(input);
  try {
    return m && m.is_valid() ? m.get_smiles() : 'INVALID';
  } finally {
    m?.delete();
  }
}

/** A methyl bonded to a label (the label on the left of it when `left`), as the chemistry engine reads it. */
function methylWith(label: string, left = false): string {
  const doc = new Doc();
  doc.edit('e', () => { const c = doc.addAtom(0, 0, 6); const x = doc.addAtom(left ? -14 : 14, 0, 6, { label }); doc.addBond(c.id, x.id); });
  return canon(toMolfile(doc, doc.atoms.keys()).molblock);
}

describe('condensed labels read as the structure they stand for (#190)', () => {
  // [label, the whole molecule CH3–label, its source]
  const cases: [string, string, string][] = [
    ['CH(CH3)2', 'CC(C)C', 'isobutane, PubChem CID 6360'],
    ['(CH3)2CH', 'CC(C)C', 'isobutane, PubChem CID 6360'],
    ['Me2CH', 'CC(C)C', 'isobutane, PubChem CID 6360'],
    ['H3CO', 'COC', 'dimethyl ether, PubChem CID 8254'],
    ['HOCH2', 'CCO', 'ethanol, PubChem CID 702'],
    ['O2C', 'CC(=O)O', 'acetic acid, PubChem CID 176 (the carboxyl written backwards)'],
    ['HO2C', 'CC(=O)O', 'acetic acid, PubChem CID 176'],
    ['NCO', 'CN=C=O', 'methyl isocyanate, PubChem CID 12228'],
    ['SCN', 'CSC#N', 'methyl thiocyanate, PubChem CID 11168'],
    ['CH2CN', 'CCC#N', 'propionitrile, PubChem CID 7854'],
    ['CH2NO2', 'CC[N+](=O)[O-]', 'nitroethane, PubChem CID 6587'],
    ['OC6H5', 'COc1ccccc1', 'anisole, PubChem CID 7519'],
    ['C6H5O', 'COc1ccccc1', 'anisole, PubChem CID 7519 (phenoxy written backwards)'],
    ['CH2C6H5', 'CCc1ccccc1', 'ethylbenzene, PubChem CID 7500'],
    ['C6H11', 'CC1CCCCC1', 'methylcyclohexane, PubChem CID 7962'],
    ['CH=CH2', 'C=CC', 'propene, PubChem CID 8252'],
    ['CH2CH=CH2', 'C=CCC', '1-butene, PubChem CID 7844'],
    ['SSMe', 'CSSC', 'dimethyl disulfide, PubChem CID 12232'],
    ['PO3H2', 'CP(=O)(O)O', 'methylphosphonic acid, PubChem CID 13818'],
    // an azide, R–N=N⁺=N⁻ (IUPAC Gold Book, "azides"): ethyl azide
    ['CH2N3', 'CCN=[N+]=[N-]', 'IUPAC Gold Book, azides'],
  ];
  for (const [label, smiles, source] of cases) {
    it(`${label}: ${source}`, () => {
      expect(methylWith(label)).toBe(canon(smiles));
    });
  }

  it('reads a label written backwards the same on the left of a bond', () => {
    expect(methylWith('(CH3)2CH', true)).toBe(canon('CC(C)C'));
    expect(methylWith('H3CO', true)).toBe(canon('COC'));
  });

  it('keeps the common labels as they were', () => {
    // methyl acetate (CID 6584), N-methylacetamide-like NHMe on methyl: dimethylamine (CID 674),
    // ethanol (CID 702), tert-butyl isocyanide's C≡N–tBu stays C–N then tBu
    expect(methylWith('CO2Me')).toBe(canon('CC(=O)OC'));
    expect(methylWith('MeO2C')).toBe(canon('CC(=O)OC'));
    expect(methylWith('NHMe')).toBe(canon('CNC'));
    expect(methylWith('CH2OH')).toBe(canon('CCO'));
    expect(methylWith('BocHN')).toBe(canon('CNC(=O)OC(C)(C)C'));
  });

  it('reads Fe++ as iron(2+) and PtBu3+ as a phosphonium, not platinum', () => {
    expect(labelGraph('Fe++', 0)!.atoms[0]).toMatchObject({ z: 26, charge: 2 });
    const g = labelGraph('PtBu3+', 1)!;
    expect(g.atoms[0]).toMatchObject({ z: 15, charge: 1 });
    expect(g.atoms.some((a) => a.z === 78)).toBe(false);
  });
});

describe('label text that could take the program down (#191)', () => {
  it('reads "constructor" and other names of a plain object as no nickname', () => {
    for (const label of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(NICKNAMES[label]).toBeUndefined();
      expect(() => labelGraph(label)).not.toThrow();
      expect(() => tokenize(label)).not.toThrow();
      const doc = new Doc();
      doc.edit('e', () => { const c = doc.addAtom(0, 0, 6); const x = doc.addAtom(14, 0, 6, { label }); doc.addBond(c.id, x.id); });
      expect(() => toMolfile(doc, doc.atoms.keys())).not.toThrow();
    }
  });

  it('finds no ligand template for "constructor"', () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('e', () => { const pd = doc.addAtom(0, 0, 46); const x = doc.addAtom(14, 0, 6, { label: 'constructor' }); doc.addBond(pd.id, x.id); a = x.id; });
    expect(ligandTemplateFor(doc, doc.atoms.get(a)!)).toBeNull();
    expect(freeLigandFor('constructor')).toBeNull();
  });

  it('does not build a label of a million atoms', () => {
    const t = performance.now();
    expect(labelGraph('(CH2)1000000')).toBeNull();
    expect(labelGraph('C1000000H2000002', 0)).toBeNull();
    expect(labelGraph('Pd(PPh3)1000000', 0)).toBeNull();
    expect(performance.now() - t).toBeLessThan(2000);
    // a long chain of a reasonable size is still read: (CH2)20
    expect(labelGraph('(CH2)20', 2)!.atoms.length).toBe(20);
  });

  it('gives up quickly on a nickname with no Kekulé structure', () => {
    // twenty phenyl rings and a ring of five aromatic carbons, which can't have alternating bonds
    const g = parseSmiles('c1ccccc1-'.repeat(20) + 'c1cccc1');
    const t = performance.now();
    kekulize(g);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('labels in #296', () => {
  it('reads H+ as a proton and H2 as a hydrogen molecule', () => {
    expect(labelGraph('H+', 0)).toEqual({ atoms: [{ z: 1, charge: 1, aromatic: false, dummy: false }], bonds: [] });
    const h2 = labelGraph('H2', 0)!;
    expect(h2.atoms.map((a) => a.z)).toEqual([1, 1]);
    expect(h2.bonds).toEqual([{ a: 0, b: 1, order: 1 }]);
  });

  it('reads MeOH and MeNH2 on a metal as L-type donors through O and N', () => {
    // methanol and methylamine give a metal a lone pair (Crabtree, The Organometallic Chemistry of
    // the Transition Metals, 6th ed., ch. 2: neutral two-electron L ligands such as H2O and NH3)
    expect(labelDonates('MeOH')).toBe(true);
    expect(labelDonates('MeNH2')).toBe(true);
    expect(labelGraph('MeOH', 0)!.atoms[0].z).toBe(8);
    // and the X-type ones stay X-type: methoxide and chloride
    expect(labelDonates('OMe')).toBe(false);
    expect(labelDonates('Cl')).toBe(false);
  });

  it('shows tritium as T', () => {
    expect(labelSpec(1, null, 0, 3, 1, 1)!.tokens[0].text).toBe('T');
    expect(labelSpec(1, null, 0, 2, 1, 1)!.tokens[0].text).toBe('D');
  });

  it('meets the bond of a numbered label on the left at its letter, not its small number', () => {
    const measure = (t: string, s: number) => t.length * s * 0.6;
    const lay = layoutLabel({ tokens: tokenize('R1'), hCount: 0, charge: 0, supDigits: true }, [{ x: 1, y: 0, len: 14 }], 10, measure);
    const r = lay.runs.find((x) => x.text === 'R')!;
    // the R's middle on the atom
    expect(r.dx + measure('R', 10) / 2).toBeCloseTo(0, 6);
  });
});

describe('nicknames and contracted labels (#189)', () => {
  it('exports a contracted label by the group stored on it, not a nickname defined elsewhere', () => {
    const doc = new Doc();
    // a contracted ethyl, labelled Qx (Chemistry > Contract Label), on a methyl: propane, PubChem CID 6334
    doc.edit('e', () => { const c = doc.addAtom(0, 0, 6); const x = doc.addAtom(14, 0, 6, { label: 'Qx', group: 'CC' }); doc.addBond(c.id, x.id); });
    addNicknames({ Qx: 'CCCC' });
    try {
      expect(canon(toMolfile(doc, doc.atoms.keys()).molblock)).toBe(canon('CCC'));
    } finally {
      removeNickname('Qx');
    }
  });

  it('writes a contracted label inside a selected group by its own group', () => {
    // a methyl and a contracted ethyl Qy, selected as a group: propyl, CCC
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('e', () => { const c = doc.addAtom(0, 0, 6); const x = doc.addAtom(14, 0, 6, { label: 'Qy', group: 'CC' }); doc.addBond(c.id, x.id); ids.push(c.id, x.id); });
    addNicknames({ Qy: 'CCCC' });
    try {
      const got = selectedGroup(doc, ids);
      expect('smiles' in got && canon(got.smiles)).toBe(canon('CCC'));
    } finally {
      removeNickname('Qy');
    }
  });
});

describe('a bonded N-heterocyclic carbene label (#188)', () => {
  it('keeps the carbene carbon without hydrogens', () => {
    // IMes, C21H24N2 (Arduengo et al., J. Am. Chem. Soc. 1992, 114, 5530), on palladium
    const doc = new Doc();
    doc.edit('e', () => { const pd = doc.addAtom(0, 0, 46); const x = doc.addAtom(14, 0, 6, { label: 'IMes' }); doc.addBond(pd.id, x.id); });
    const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
    try {
      expect(formulaFromJson(m.get_json()).formula).toBe('C21H24N2Pd');
    } finally {
      m.delete();
    }
  });
});

describe('molfile export limits (#186)', () => {
  it('writes atom-atom map numbers over 999 as V3000 (V2000 has three columns for them)', () => {
    // BIOVIA CTfile Formats (2020), V2000 atom block: mmm, the atom-atom mapping number, 3 columns
    const doc = new Doc();
    doc.edit('e', () => { const a = doc.addAtom(0, 0, 6, { mapNo: 1000 }); const b = doc.addAtom(14, 0, 8, { mapNo: 2 }); doc.addBond(a.id, b.id); });
    const files = toMolfile(doc, doc.atoms.keys(), '', { maps: true, files: true });
    expect(files.molblock).toContain('V3000');
    expect(files.v3000Because).toContain('map numbers');
    // the chemistry engine's molfile (for a mapped SMILES) too
    const engine = toMolfile(doc, doc.atoms.keys(), '', { maps: true });
    expect(engine.molblock).toContain('V3000');
    expect(canon(engine.molblock)).toBe(canon('[CH3:1000][OH:2]'));
  });

  it('says when a quadruple bond is written as a single bond', () => {
    // no CTfile bond type is a quadruple bond (BIOVIA CTfile Formats 2020: types 1–8, 9, 10)
    const doc = new Doc();
    doc.edit('e', () => { const a = doc.addAtom(0, 0, 42); const b = doc.addAtom(14, 0, 42); doc.addBond(a.id, b.id, 4); });
    expect(toMolfile(doc, doc.atoms.keys(), '', { files: true }).quadrupleAsSingle).toBe(1);
    expect(writeMolFile(doc).notes!.join(' ')).toContain('quadruple');
    expect(writeSdfFile(doc).notes!.join(' ')).toContain('quadruple');
  });
});

describe('molfile bullets of #296', () => {
  it('keeps the name line and an alias on one line each', () => {
    const doc = new Doc();
    doc.edit('e', () => { const a = doc.addAtom(0, 0, 6); const b = doc.addAtom(14, 0, 6, { label: 'Xyz\nAbc' }); doc.addBond(a.id, b.id); });
    for (const v3000 of [false, true]) {
      const mb = toMolfile(doc, doc.atoms.keys(), 'First line\nSecond line', { files: true, v3000 }).molblock;
      const lines = mb.split('\n');
      expect(lines[0]).toBe('First line Second line');
      expect(lines.some((l) => l === 'Abc' || l.startsWith('Abc'))).toBe(false);
      expect(canon(mb)).not.toBe('INVALID');
    }
  });

  it('writes a CO label on a metal to a file as carbon monoxide, not a formyl group', () => {
    const doc = new Doc();
    doc.edit('e', () => { const fe = doc.addAtom(0, 0, 26); const co = doc.addAtom(14, 0, 6, { label: 'CO' }); doc.addBond(fe.id, co.id); });
    const mb = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
    // the bond block: C≡O triple (a formyl would be C=O with an H on the C), and the C's bond to Fe
    // a coordination bond, type 9, Fe←C⁻≡O⁺, as a drawn PPh3's is (review of the #1300 fix; it was
    // written single, M–C≡O with a neutral O, which no reader takes)
    const bonds = mb.split('\n').filter((l) => /^M  V30 \d+ \d+ \d+ \d+$/.test(l)).map((l) => l.slice(7).trim().split(/\s+/).map(Number));
    expect(bonds.map((b) => b[1]).sort()).toEqual([3, 9]);
  });

  it('writes AlCl3–THF as an ate complex the chemistry engine reads', () => {
    // the AlCl3·THF adduct: aluminium chloride (PubChem CID 24012) and THF (CID 8028), C4H8AlCl3O
    const doc = new Doc();
    doc.edit('e', () => {
      const al = doc.addAtom(0, 0, 13);
      for (const [x, y] of [[-14, 0], [0, 14], [0, -14]]) doc.addBond(al.id, doc.addAtom(x, y, 17).id);
      doc.addBond(al.id, doc.addAtom(14, 0, 6, { label: 'THF' }).id);
    });
    const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
    try {
      expect(m.is_valid()).toBe(true);
      expect(formulaFromJson(m.get_json()).formula).toBe('C4H8AlCl3O');
    } finally {
      m.delete();
    }
  });
});

describe('#187 molfile path: a charged ring of aromatic bonds written for export', () => {
  /** A ring of 1½ bonds with these elements and charges, and its molfile's bond orders and each atom's bonds. */
  function ring(r: [number, number][]): { orders: number[]; valence: number[] } {
    const doc = new Doc();
    doc.edit('e', () => {
      const ids = r.map(([z, q], i) => doc.addAtom(20 * Math.cos((i * 2 * Math.PI) / r.length), 20 * Math.sin((i * 2 * Math.PI) / r.length), z, q ? { charge: q } : {}).id);
      ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % ids.length], 1.5));
    });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n').filter((l) => /^\s*\d+\s+\d+\s+\d+\s+\d+$/.test(l)).map((l) => l.trim().split(/\s+/).map(Number));
    const valence = r.map(() => 0);
    for (const [a, b, o] of lines) { valence[a - 1] += o; valence[b - 1] += o; }
    return { orders: lines.map((l) => l[2]), valence };
  }

  it('never gives a neutral ring O a double bond (three bonds)', () => {
    // a neutral O makes two bonds; one with three is an oxonium ion, which carries a + charge
    // (IUPAC Gold Book, "oxonium ions")
    const rings: [number, number][][] = [
      [[6, -1], [6, 0], [6, 0], [8, 0], [6, 0]],
      [[6, -1], [8, 0], [6, 0], [6, 0], [6, 0]],
      [[6, 1], [8, 0], [6, 0], [6, 0], [6, 0], [6, 0], [6, 0]],
    ];
    for (const r of rings) {
      const { valence } = ring(r);
      r.forEach(([z], i) => { if (z === 8) expect(valence[i]).toBe(2); });
    }
  });

  it('writes a ring with no Kekulé pattern without a double bond to an O', () => {
    // C⁻, O, C, O, C: the C between the two O can have no double bond, so no pattern fits; the
    // ring is written as before such a ring always was (single bonds, as ChemDraw draws 1½ bonds
    // with no ring circle), never with a trivalent neutral O
    const r: [number, number][] = [[6, -1], [8, 0], [6, 0], [8, 0], [6, 0]];
    const { orders, valence } = ring(r);
    expect(orders.every((o) => o === 1 || o === 4)).toBe(true);
    r.forEach(([z], i) => { if (z === 8) expect(valence[i]).toBeLessThanOrEqual(2); });
  });
});

describe('a charged label on the left of its bond (#278)', () => {
  it('keeps the charge at the end of the reversed label', () => {
    const measure = (t: string, sz: number) => t.length * sz * 0.6;
    for (const [label, want] of [['CO2−', 'O2C−'], ['NMe3+', 'Me3N+']]) {
      // the bond goes right, so the label runs to the left
      const lay = layoutLabel({ tokens: tokenize(label), hCount: 0, charge: 0 }, [{ x: 1, y: 0 }], 10, measure);
      const text = [...lay.runs].sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
      expect(text).toBe(want);
    }
  });
});
