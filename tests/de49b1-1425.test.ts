// Batch #1425 (structure chemistry lows): the fixes made on top of the outside patch, and the
// cross-check's finding (a label's other bonds counted by order).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { headDonations } from '../src/chem/given-pairs';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { expandWithMolblock } from '../src/chem/expand';
import { freePlacement, parseOwnTemplates, placeTemplate, templateFromAtoms } from '../src/chem/templates';
import { labelGraph } from '../src/chem/labels';

describe('de49b1-1425 a label on a metal with a double bond to its first atom', () => {
  // An imine, R2C=NH, bonds to a metal through its nitrogen's lone pair: a neutral two-electron
  // donor, an L ligand (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127-148, the covalent bond
  // classification; R. H. Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed.,
  // chapter 2, L ligands). Its N keeps its H: C=N(H)->Pt, not an amido C=N-Pt.
  const imine = () => {
    const d = new Doc();
    let nh = 0, toPt = 0;
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0, 6).id;
      nh = d.addAtom(20, 0, 7, { label: 'NH' }).id;
      const pt = d.addAtom(40, 0, 78).id;
      d.addBond(c, nh, 2);
      toPt = d.addBond(nh, pt, 1).id;
    });
    return { d, nh, toPt };
  };
  it('counts the double bond twice, so the line to the metal is the lone pair given', () => {
    const { d, nh, toPt } = imine();
    expect([...headDonations(d, d.atoms.get(nh)!)]).toEqual([toPt]);
  });
  it('gives the tooltip the same reading: none of the label\'s valence for the line to the metal', () => {
    const { d, nh } = imine();
    // (the C=N bond, 2, and the lone pair given to Pt, 0)
    expect(labelTipBonds(d, d.atoms.get(nh)!).sort()).toEqual([0, 2]);
  });
});

describe('de49b1-1425 the label tooltip\'s picture of a ligand on a metal', () => {
  // Triphenylphosphine and ethylenediamine are neutral L ligands: each donor keeps the hydrogens and
  // bonds it has as a free molecule, P with three phenyls and each N with two H (R. H. Crabtree, The Organometallic
  // Chemistry of the Transition Metals, 6th ed., chapter 2 on L ligands and chapter 4 on phosphines; PubChem: PPh3 C18H15P, en C2H8N2).
  it('draws the line to the metal as the lone pair given, not as a fourth bond on P or an NH', () => {
    for (const label of ['PPh3', 'en']) expect(labelTip(label, [0])?.smiles, label).toMatch(/^\*<-/);
  });
});

describe('de49b1-1425 a V3000 molfile with a dative bond keeps the valence the engine states', () => {
  // Ammonia-alane, H3N->AlH3: aluminum with three hydrogens, taking ammonia's lone pair
  // (N. N. Greenwood, A. Earnshaw, Chemistry of the Elements, 2nd ed., section 7.3.2). VAL= is
  // the atom's valence, hydrogens included; bond type 9 a coordination bond from its donor
  // (BIOVIA CTfile Formats 2020, V3000 atom and bond blocks).
  it('draws the three hydrogens on Al', () => {
    const mb = ['', 'Example', '', '  0  0  0  0  0  0  0  0  0  0999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 N 0 0 0 0', 'M  V30 2 Al 1.5 0 0 0 VAL=4', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 9 1 2', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'].join('\n');
    const d = new Doc();
    d.edit('Expand', () => { expandWithMolblock(d, d.addAtom(0, 0, 6, { label: 'Example' }).id, mb); });
    const al = [...d.atoms.values()].find((a) => a.z === 13)!;
    expect(d.neighbors(al.id).filter((a) => a.z === 1)).toHaveLength(3);
    expect([...d.bonds.values()].filter((b) => b.display === 'dative')).toHaveLength(1);
  });
});

describe('de49b1-1425 a saved template keeps a contracted label\'s group', () => {
  it('places the label again standing for the group it was contracted from', () => {
    // (a label "Example" contracted from an ethyl group, SMILES CC: the label's text reads as no chemistry)
    const src = new Doc();
    src.edit('Draw', () => {
      const a = src.addAtom(0, 0, 6).id;
      src.addBond(a, src.addAtom(20, 0, 6, { label: 'Example', group: 'CC' }).id);
    });
    const saved = templateFromAtoms(src, src.atoms.keys(), 'Example', 'own-example')!;
    const [t] = parseOwnTemplates(JSON.parse(JSON.stringify([saved])));
    const d = new Doc();
    let ids: number[] = [];
    d.edit('Place', () => { ids = placeTemplate(d, t, freePlacement({ x: 0, y: 0 }, 20)); });
    const label = ids.map((id) => d.atoms.get(id)!).find((a) => a.label === 'Example');
    expect(label?.group).toBe('CC');
  });
});

describe('de49b1-1425 a phosphine written before the metal', () => {
  it('still reads (PPh3)2NiPr2 with its nickel', () => {
    expect(labelGraph('(PPh3)2NiPr2', 0)?.atoms.some((a) => a.z === 28)).toBe(true);
  });
});
