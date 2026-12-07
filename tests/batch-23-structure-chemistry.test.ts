// Structure chemistry fixes from coordinators batch #798 (labels, stereo, valence, formulas).
//
// Sources of the chemistry:
// - Trimethylammonium, Me3N⁺–, and its N with four bonds and a positive charge: IUPAC 2013
//   recommendations, P-73.1.1 (ammonium ions). The ¹³CH3 group: IUPAC 2013, P-82.2.1 (isotopic
//   modification, written with the mass number before the symbol).
// - Hexafluorophosphate [PF6]−, hexafluoroantimonate [SbF6]− and hexafluorosilicate [SiF6]2−, each
//   with six bonds to its central atom: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
//   ch. 9 (Si) and ch. 12 and 13 (P, Sb).
// - Triphenylphosphine, PPh3, C18H15P: PubChem CID 11776. Bonded to a metal it gives the metal its
//   lone pair (an L-type ligand) and keeps all of its atoms: Crabtree, The Organometallic Chemistry
//   of the Transition Metals, 6th ed., ch. 4.
// - Nitromethane, CH3NO2 (PubChem CID 6375), and its N⁺(=O)O⁻ drawn with formal charges, a neutral
//   molecule: IUPAC 2013, P-62.5 (nitro compounds).
// - D-alanine, one residue: IUPAC-IUB, Nomenclature and Symbolism for Amino Acids and Peptides
//   (1983), 3AA-1 and 3AA-3 (three-letter codes, D- and L- prefixes).
// - CIP rule 2 for an atom given no mass number: its element's atomic weight, so ¹¹C ranks below
//   natural carbon (12.011) and ¹³C above it: Hanson, Musacchio, Mayfield, Vainio, Yerin and Redkin,
//   J. Chem. Inf. Model. 2018, 58, 1755; atomic weight of carbon from IUPAC CIAAW (12.011).
// - Salicylaldehyde's intramolecular O–H···O=C hydrogen bond closes a six-atom ring of atoms that is
//   not a ring of bonds: Clayden, Organic Chemistry, 2nd ed., ch. 3 and 21.
// (the program's newer functions are read off their modules, so this file still loads on the code
// before these fixes and each test fails there on its own)
// - BINAP and BINOL are single ligand names (2,2′-bis(diphenylphosphino)-1,1′-binaphthyl and
//   1,1′-bi-2-naphthol), not formulas: the Ligand Library's own entries.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { selectedGroup } from '../src/chem/group-smiles';
import { addExplicitHydrogens, removableHydrogens } from '../src/chem/hydrogens';
import { parsePeptide } from '../src/chem/biopolymer';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { inPlaceSmiles } from '../src/chem/expand';
import * as tips from '../src/chem/label-tip';
const { labelTip } = tips;
import { atomWarnings } from '../src/chem/warnings';
import { labelOverValent, tokenize, anyGroupNames, labelSpec } from '../src/chem/labels';
import * as hapto from '../src/chem/hapto';
const { centreFor, haptoTarget, splitHapto } = hapto;
import { circleRings } from '../src/chem/aromatic';
import { substituted } from '../src/chem/rgroup';
import { readMol, rankPair } from '../src/chem/axial';

describe('Contract Label', () => {
  it('keeps a label\'s own charge and mass number in the group, and refuses a radical on another of its atoms', () => {
    const doc = new Doc();
    const { start, nme3, c13 } = doc.edit('d', () => {
      const out = doc.addAtom(0, 0);
      const start = doc.addAtom(15, 0);
      const nme3 = doc.addAtom(30, 0, 7, { label: 'NMe3', charge: 1 });
      const c13 = doc.addAtom(15, 15, 6, { label: 'CH3', isotope: 13 });
      doc.addBond(out.id, start.id, 1);
      doc.addBond(start.id, nme3.id, 1);
      doc.addBond(start.id, c13.id, 1);
      return { start: start.id, nme3: nme3.id, c13: c13.id };
    });
    const g = selectedGroup(doc, [start, nme3, c13]);
    expect('smiles' in g && g.smiles).toMatch(/\[N\+\]\(C\)\(C\)C/);
    expect('smiles' in g && g.smiles).toContain('[13CH3]');

    const rad = new Doc();
    const ids = rad.edit('d', () => {
      const out = rad.addAtom(0, 0), s = rad.addAtom(15, 0), r = rad.addAtom(30, 0, 6, { radical: 'doublet' });
      rad.addBond(out.id, s.id, 1);
      rad.addBond(s.id, r.id, 1);
      return [s.id, r.id];
    });
    expect(selectedGroup(rad, ids)).toHaveProperty('error');

    // (a charge the label writes too is counted once; one no atom of the label can take is refused)
    const twice = new Doc();
    const [s2, n2] = twice.edit('d', () => {
      const out = twice.addAtom(0, 0), s = twice.addAtom(15, 0), n = twice.addAtom(30, 0, 7, { label: 'NMe3+', charge: 1 });
      twice.addBond(out.id, s.id, 1);
      twice.addBond(s.id, n.id, 1);
      return [s.id, n.id];
    });
    const g2 = selectedGroup(twice, [s2, n2]);
    expect('smiles' in g2 && g2.smiles).toBe('C[N+](C)(C)C');
    const ester = new Doc();
    const [s3, e3] = ester.edit('d', () => {
      const out = ester.addAtom(0, 0), s = ester.addAtom(15, 0), e = ester.addAtom(30, 0, 6, { label: 'CO2Me', charge: -1 });
      ester.addBond(out.id, s.id, 1);
      ester.addBond(s.id, e.id, 1);
      return [s.id, e.id];
    });
    expect(selectedGroup(ester, [s3, e3])).toHaveProperty('error');
  });
});

describe('explicit hydrogens', () => {
  it('doesn\'t hide an H that is part of an agostic multicentre bond', () => {
    const doc = new Doc();
    const { c, h } = doc.edit('d', () => {
      const c = doc.addAtom(0, 0), h = doc.addAtom(0, 15, 1), m = doc.addAtom(30, 8, 46);
      doc.addBond(c.id, h.id, 1);
      const p = doc.addAtom(0, 8, 0, { multi: [c.id, h.id] });
      doc.addBond(m.id, p.id, 1);
      return { c: c.id, h: h.id };
    });
    expect(removableHydrogens(doc, [c])).not.toContain(h);
  });

  it('draws an H-Dot carbon\'s hydrogen as a wedge and an H-Dash one as a hashed wedge, and clears the mark', () => {
    for (const [mark, look] of [['dot', 'wedge'], ['dash', 'hashWedge']] as const) {
      const doc = new Doc();
      const c = doc.edit('d', () => {
        const c = doc.addAtom(0, 0, 6, { hDot: mark });
        for (let k = 0; k < 3; k++) doc.addBond(c.id, doc.addAtom(15 * Math.cos(k * 2.1), 15 * Math.sin(k * 2.1)).id, 1);
        return c.id;
      });
      doc.edit('h', () => addExplicitHydrogens(doc, [c]));
      const toH = doc.neighbors(c).filter((n) => n.z === 1).map((n) => doc.bondBetween(c, n.id)!);
      expect(toH.map((b) => [b.display, b.a1])).toEqual([[look, c]]);
      expect(doc.atoms.get(c)!.hDot).toBeUndefined();
    }
  });
});

describe('peptide sequences', () => {
  it('reads D-ALA as one D-alanine, and refuses two FASTA records', () => {
    expect(parsePeptide('D-ALA')).toEqual({ residues: [{ code: 'A', d: true }], problems: [] });
    const two = parsePeptide('>one\nGAV\n>two\nKL\n');
    expect(two.residues).toEqual([]);
    expect(two.problems[0]).toMatch(/2 FASTA records/);
    expect(parsePeptide('>one\nGAV\n').residues).toHaveLength(3);
  });
});

describe('Stoichiometry Table', () => {
  it('gives two neutral molecules a row each when one is drawn with formal charges (a nitro group)', async () => {
    const doc = new Doc();
    const atoms = doc.edit('d', () => {
      const c = doc.addAtom(0, 0), n = doc.addAtom(15, 0, 7, { charge: 1 }), o1 = doc.addAtom(25, 10, 8), o2 = doc.addAtom(25, -10, 8, { charge: -1 });
      doc.addBond(c.id, n.id, 1);
      doc.addBond(n.id, o1.id, 2);
      doc.addBond(n.id, o2.id, 1);
      const e1 = doc.addAtom(100, 0), e2 = doc.addAtom(115, 0);
      doc.addBond(e1.id, e2.id, 1);
      return [c.id, n.id, o1.id, o2.id, e1.id, e2.id];
    });
    const analyze: StoichAnalyze = async (mols) => ({ results: mols.map((m) => ({ formula: `n${Number((m.molblock.split('\n')[3] ?? '').slice(0, 3))}`, mw: 1 })) });
    const rows = await stoichRows(doc, [{ role: 'Starting material', atoms, species: [] }], analyze);
    expect(rows.map((r) => r.name)).toEqual(['n4', 'n2']);
  });
});

describe('Expand Label in place', () => {
  it('counts a label\'s bonds by their order, so NMe with a double and a single bond isn\'t made a four-bonded N', () => {
    const make = (order: number) => {
      const doc = new Doc();
      const n = doc.edit('d', () => {
        const n = doc.addAtom(0, 0, 7, { label: 'NMe' });
        doc.addBond(n.id, doc.addAtom(-15, 0).id, order);
        doc.addBond(n.id, doc.addAtom(15, 0).id, 1);
        return n;
      });
      return inPlaceSmiles(doc, doc.atoms.get(n.id)!);
    };
    expect(make(1)).not.toBeNull();
    expect(make(2)).toBeNull();
  });
});

describe('label tooltips', () => {
  it('gives PPh3 on a metal its own formula, with no extra hydrogen', () => {
    const doc = new Doc();
    const { p, oac } = doc.edit('d', () => {
      const pd = doc.addAtom(0, 0, 46);
      const p = doc.addAtom(15, 0, 15, { label: 'PPh3' }), oac = doc.addAtom(-15, 0, 8, { label: 'OAc' });
      doc.addBond(pd.id, p.id, 1);
      doc.addBond(pd.id, oac.id, 1);
      return { p: doc.atoms.get(p.id)!, oac: doc.atoms.get(oac.id)! };
    });
    expect(labelTip('PPh3', tips.labelTipBonds(doc, p))!.formula).toBe('C18H15P');
    // (an acetate on the metal is one bond, a group: C2H3O2, not acetic acid)
    expect(labelTip('OAc', tips.labelTipBonds(doc, oac))!.formula).toBe('C2H3O2');
  });
});

describe('valence warnings', () => {
  it('allows six bonds on P−, Sb− and Si2− (PF6 −, SbF6 −, SiF6 2−), drawn or as labels', () => {
    for (const [z, q] of [[15, -1], [51, -1], [14, -2]] as const) {
      const doc = new Doc();
      const p = doc.edit('d', () => {
        const p = doc.addAtom(0, 0, z, { charge: q });
        for (let k = 0; k < 6; k++) doc.addBond(p.id, doc.addAtom(15 * Math.cos(k), 15 * Math.sin(k), 9).id, 1);
        return p.id;
      });
      expect(atomWarnings(doc, doc.atoms.get(p)!)).toEqual([]);
    }
    expect(labelOverValent('PF6', 0, -1)).toEqual([]);
    expect(labelOverValent('SbF6', 0, -1)).toEqual([]);
    // (a neutral P with six bonds is still too many)
    expect(labelOverValent('PF6', 0, 0)).not.toEqual([]);
  });
});

describe('variable attachment points', () => {
  it('are not taken as hapto centres', () => {
    const doc = new Doc();
    const { ring, point, bond } = doc.edit('d', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(20 * Math.cos(k * Math.PI / 3), 20 * Math.sin(k * Math.PI / 3)).id);
      for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], k % 2 ? 1 : 2);
      const point = doc.addAtom(0, 0, 0, { multi: ring.slice(), variable: true });
      const sub = doc.addAtom(0, -40, 17);
      const bond = doc.addBond(point.id, sub.id, 1);
      return { ring, point: point.id, bond: bond.id };
    });
    expect(haptoTarget(doc, { x: 0, y: 0 })?.centre?.id).not.toBe(point);
    expect(hapto.haptoEnd(doc, doc.bonds.get(bond)!)).toBeNull();
    expect(doc.edit('c', () => centreFor(doc, ring)).id).not.toBe(point);
    expect(doc.edit('s', () => splitHapto(doc, bond))).toEqual([]);
    expect(doc.bonds.has(bond)).toBe(true);
  });
});

describe('Circle Rings', () => {
  it('doesn\'t circle a ring closed by a hydrogen bond (salicylaldehyde)', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      // the benzene ring drawn with its double bonds, the CHO and OH on neighbouring carbons
      const r = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(20 * Math.cos(k * Math.PI / 3), 20 * Math.sin(k * Math.PI / 3)).id);
      for (let k = 0; k < 6; k++) doc.addBond(r[k], r[(k + 1) % 6], k % 2 ? 1 : 2);
      const cho = doc.addAtom(40, 0), o1 = doc.addAtom(50, 17, 8);
      doc.addBond(r[0], cho.id, 1);
      doc.addBond(cho.id, o1.id, 2);
      const o2 = doc.addAtom(20, 35, 8);
      doc.addBond(r[1], o2.id, 1);
      doc.addBond(o2.id, o1.id, 1, 'hydrogen');
    });
    expect(doc.edit('c', () => circleRings(doc, []))).toBe(1);
    // only the benzene ring's bonds are circled: not the C=O or the hydrogen bond
    expect([...doc.bonds.values()].filter((b) => b.circle)).toHaveLength(6);
  });
});

describe('ligand names read as a whole label', () => {
  it('keeps BINAP and BINOL whole, not read backwards or as an R group', () => {
    for (const name of ['BINAP', 'BINOL']) {
      expect(tokenize(name).map((t) => [t.kind, t.text])).toEqual([['nick', name]]);
      expect(anyGroupNames({ label: name })).toEqual([]);
      expect(labelSpec(6, name, 0, 0, 1, 1)!.tokens.map((t) => t.text)).toEqual([name]);
    }
    // (CO2R's R is still a group that stands for anything, and P(OMe)3 and H8BINAP keep their
    // brackets and counts, so they draw with subscripts and turn round on a bond to their right)
    expect(anyGroupNames({ label: 'CO2R' })).toEqual(['R']);
    expect(tokenize('P(OMe)3').length).toBeGreaterThan(1);
    expect(tokenize('H8BINAP').length).toBeGreaterThan(1);
  });
});

describe('R-Group Table compounds', () => {
  it('keep a file label\'s hydrogen rule and the metal\'s hapto bond to a ring', () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const ring = [0, 1, 2, 3, 4].map((k) => doc.addAtom(20 * Math.cos(k * 1.2566), 20 * Math.sin(k * 1.2566)).id);
      for (let k = 0; k < 5; k++) doc.addBond(ring[k], ring[(k + 1) % 5], 1.5);
      const point = doc.addAtom(0, 0, 0, { multi: ring.slice() });
      const fe = doc.addAtom(0, -40, 26);
      doc.addBond(fe.id, point.id, 1);
      const n = doc.addAtom(50, 0, 7, { label: 'N', fileLabel: true, hByRule: true });
      const r = doc.addAtom(65, 0, 0, { label: 'R1' });
      doc.addBond(ring[0], n.id, 1);
      doc.addBond(n.id, r.id, 1);
      return [...ring, point.id, fe.id, n.id, r.id];
    });
    const lines = substituted(doc, ids, { R1: 'Me' }).molblock.split('\n');
    // the N keeps reading its hydrogen by rule (an NH between the ring and the methyl): no valence
    // of 2 written for it, which would make it a bare N with no hydrogen
    const n = lines.find((l) => / N {3}/.test(l))!;
    expect(n.slice(48, 51).trim()).toBe('0');
    // the ring bonded to the iron as one η5 ligand is written as its anion, with double bonds,
    // not as a saturated ring
    expect(lines.filter((l) => /^ {2}\d {2}\d {2}2/.test(l)).length).toBe(2);
  });
});

describe('CIP rule 2', () => {
  it('ranks ¹¹C below natural carbon and ¹³C above it', () => {
    const mol = (iso: number) => ['t', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '   -1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', '  1  3  1  0', `M  ISO  1   2 ${String(iso).padStart(3)}`, 'M  END', ''].join('\n');
    expect(rankPair(readMol(mol(11))!, 0, 1, 2)).toBeLessThan(0);
    expect(rankPair(readMol(mol(13))!, 0, 1, 2)).toBeGreaterThan(0);
  });
});
