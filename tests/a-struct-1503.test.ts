// @vitest-environment jsdom
//
// Structure and label fixes of issue #1503: what a label stands for in every reader of it, Contract
// Label on a metal, circled rings in saved templates, and templates fused onto a single bond.
// Formulas are hand-counted from the structure each comment names; SMILES are written by hand and
// compared as the chemistry engine writes both.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { selectedGroup } from '../src/chem/group-smiles';
import { expandSmiles, expandWithMolblock, labelSmiles, ligandTemplateFor, oneBondSmiles } from '../src/chem/expand';
import { readSpecies } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { fusePlacements, freePlacement, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms, templatePoints, type Placement, type Template } from '../src/chem/templates';
import { moleculeSignature } from '../src/chem/template-choices';
import { dist } from '../src/geom';
import { isCircleRing } from '../src/chem/aromatic';
import { parseSettings, settingsText, DEFAULT_SETTINGS } from '../src/settings';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** A SMILES or molfile as the engine writes it, to compare two; null when it can't be read. */
const canonical = (text: string): string | null => {
  const m = RDKit.get_mol(text);
  try { return m?.is_valid() ? m.get_smiles() : null; } finally { m?.delete(); }
};
/** The whole drawing's structure, by way of its molfile. */
const structure = (doc: Doc) => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

/** A phenyl ring drawn out with a label on it. */
function phenylWith(label: string, order = 1, charge = 0): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(20 * Math.cos((i * Math.PI) / 3), 20 * Math.sin((i * Math.PI) / 3)).id);
    ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], order === 1 && i % 2 === 0 ? 2 : 1));
    doc.addBond(ring[0], doc.addAtom(40, 0, 6, { label, charge }).id, order);
  });
  return doc;
}
/** The structure with the label on a phenyl, read from the drawing, from its CDXML, and as Expand Label draws it. */
function readings(label: string): (string | null)[] {
  const doc = phenylWith(label);
  const atom = [...doc.atoms.values()].find((a) => a.label === label)!;
  return [structure(doc), structure(readCdxml(writeCdxml(doc)).doc), canonical('c1ccccc1' + labelSmiles(atom, 1))];
}
/** Every reading of the label on a phenyl is this structure. */
function reads(label: string, smiles: string) {
  const want = canonical(smiles);
  expect(want, smiles).not.toBeNull();
  expect(readings(label), label).toEqual([want, want, want]);
}

describe('issue 1503: labels read as the group they name', () => {
  it('N2+ is the diazonium group, and I3- and the like count their atoms', () => {
    // benzenediazonium: C6H5–N≡N, one + in all
    // (no source needed: the constitution its formula or name writes out, drawn by hand)
    reads('N2+', 'c1ccccc1[N+]#N');
    expect(labelTip('N2+')?.formula).toBe('N2+');
    // (its + given by the charge tool, and the diazo group on a double bond, H2C=N2: no hydrogen either)
    expect(structure(phenylWith('N2', 1, 1))).toBe(canonical('c1ccccc1[N+]#N'));
    expect(labelTip('N2', [2])?.formula).toBe('N2');
    expect(labelGraph('I3-', 0)!.atoms.map((a) => a.z)).toEqual([53, 53, 53]);
    expect(labelGraph('I3-', 0)!.atoms.reduce((q, a) => q + a.charge, 0)).toBe(-1);
    // (the ions of one atom, and an oxidation state, still are)
    for (const [label, z, charge] of [['O2-', 8, -2], ['S2-', 16, -2], ['Fe3+', 26, 3], ['P5+', 15, 5], ['S6+', 16, 6], ['Cl2+', 17, 2], ['I3+', 53, 3]] as const) {
      expect(labelGraph(label, 0)!.atoms.map((a) => [a.z, a.charge]), label).toEqual([[z, charge]]);
    }
  });

  it('Br3- on its own is tribromide, three Br and one negative charge, as text and as a label', () => {
    for (const label of ['Br3-', 'Br3−']) {
      const sp = readSpecies(label)!;
      expect([sp.graph.atoms.map((a) => a.z), sp.charge], label).toEqual([[35, 35, 35], -1]);
      const doc = new Doc();
      doc.edit('Draw', () => { doc.addAtom(0, 0, 6, { label }); });
      // (no source needed: bromide and Br2 side by side, as the engine takes no bromine with two bonds)
      expect(structure(doc), label).toBe(canonical('[Br-].BrBr'));
    }
  });

  it('N2 is a diazo group on one double bond only, and Expand Label keeps the charge tool\'s +', () => {
    /** N2 bonded to a carbon by each of these bonds. */
    const n2 = (orders: number[], charge = 0) => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(0, 0, 7, { label: 'N2', charge }).id; orders.forEach((o, i) => doc.addBond(doc.addAtom(i ? 20 : -20, 0).id, id, o)); });
      return { doc, id };
    };
    // (no source needed: diazomethane, 1,1-dimethylhydrazine and methanediazonium, written out by hand)
    expect(structure(n2([2]).doc)).toBe(canonical('C=[N+]=[N-]'));
    expect(structure(n2([1, 1]).doc)).toBe(canonical('CN(C)N'));
    for (const [orders, charge, smiles] of [[[1], 1, 'C[N+]#N'], [[2], 0, 'C=[N+]=[N-]']] as const) {
      const { doc, id } = n2([...orders], charge);
      const mol = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!));
      const molblock = mol.get_molblock();
      mol.delete();
      doc.edit('Expand', () => { expect(expandWithMolblock(doc, id, molblock)).not.toHaveLength(0); });
      expect([...doc.atoms.values()].some((a) => a.label), smiles).toBe(false);
      expect(structure(doc)).toBe(canonical(smiles));
    }
  });

  it('allyl, C3H5, methallyl and 2-Me-allyl join by their CH2', () => {
    // (no source needed: allyl, 2-methylallyl and allyloxy benzene, written out by hand)
    for (const label of ['allyl', 'C3H5', 'Allyl']) reads(label, 'c1ccccc1CC=C');
    for (const label of ['methallyl', '2-Me-allyl']) reads(label, 'c1ccccc1CC(C)=C');
    reads('Oallyl', 'c1ccccc1OCC=C');
  });

  it('allyl on a metal still counts as the η3 ligand', () => {
    // η3-allyl: LX, four electrons by the ionic count and three by the neutral one (Miessler, Fischer
    // and Tarr, Inorganic Chemistry, 5th ed., Table 13.1, as electron-count-panel.test.ts cites it)
    const doc = new Doc();
    let m = 0, l = 0;
    doc.edit('Draw', () => { m = doc.addAtom(0, 0, 46).id; l = doc.addAtom(20, 0, 6, { label: 'allyl' }).id; doc.addBond(m, l, 1); });
    expect(countElectrons(doc, m)[0].ligands).toMatchObject([{ hapto: 3, ionic: 4, neutral: 3 }]);
    // Expand Label draws it bonded through all three carbons, not as a propenyl
    const id = ligandTemplateFor(doc, doc.atoms.get(l)!);
    expect(templateById(id!)?.hapto?.[0][1]).toHaveLength(3);
  });

  it('C5H5 is a cyclopentadienyl, on a metal the same η5 ligand as Cp', () => {
    // (no source needed: cyclopentadienylbenzene, written out by hand; L2X, six electrons by the ionic
    // count and five by the neutral one, as Cp: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Table 13.1)
    reads('C5H5', 'c1ccccc1C1C=CC=C1');
    const on = (label: string) => {
      const doc = new Doc();
      let m = 0, l = 0;
      doc.edit('Draw', () => { m = doc.addAtom(0, 0, 26).id; l = doc.addAtom(20, 0, 6, { label }).id; doc.addBond(m, l, 1); });
      return [countElectrons(doc, m)[0].ligands[0], ligandTemplateFor(doc, doc.atoms.get(l)!)] as const;
    };
    expect(on('C5H5')[0]).toMatchObject({ hapto: 5, ionic: 6, neutral: 5 });
    expect(on('C5H5')[1]).toBe(on('Cp')[1]);
  });

  it('B(pin), Bcat and B(cat) are closed boronates, as Bpin is', () => {
    // (no source needed: phenylboronic acid's pinacol and catechol esters, written out by hand)
    const pin = 'c1ccccc1B1OC(C)(C)C(C)(C)O1', cat = 'c1ccccc1B1Oc2ccccc2O1';
    reads('Bpin', pin); reads('B(pin)', pin);
    reads('Bcat', cat); reads('B(cat)', cat);
    expect(labelTip('B(pin)')?.formula).toBe('C6H12BO2');
    expect(labelTip('Bcat')?.formula).toBe('C6H4BO2');
    // (a free acid and an open diester stay open)
    reads('B(OH)2', 'c1ccccc1B(O)O');
    reads('B(OMe)2', 'c1ccccc1B(OC)OC');
  });

  it('a phenylene, vinyl or naphthyl written as its formula is that group', () => {
    // (no source needed: the substituted benzenes the formulas name, written out by hand)
    reads('C6H4Br', 'c1ccccc1c1ccc(Br)cc1');
    reads('C6H4OMe', 'c1ccccc1c1ccc(OC)cc1');
    reads('C2H3', 'c1ccccc1C=C');
    reads('C10H7', 'c1ccccc1c1cccc2ccccc12');
    expect(labelTip('C6H4Br')?.formula).toBe('C6H4Br');
    // (the chains whose written hydrogens fit are as before)
    reads('C4H9', 'c1ccccc1CCCC');
    reads('C6H13', 'c1ccccc1CCCCCC');
  });

  it('O2NCH2 and O2NC6H4, a nitro group written first, are read as CH2NO2 and C6H4NO2 are', () => {
    // (no source needed: a nitromethyl and a 4-nitrophenyl, written out by hand)
    reads('O2NCH2', 'c1ccccc1C[N+](=O)[O-]');
    reads('O2NC6H4', 'c1ccccc1c1ccc([N+](=O)[O-])cc1');
  });

  it('C(S)Me is a thioacetyl and C(S)NMe2 a thioamide, not a C–S chain', () => {
    // (no source needed: the thioketone and thioamide written out by hand)
    reads('C(S)Me', 'c1ccccc1C(=S)C');
    reads('C(S)NMe2', 'c1ccccc1C(=S)N(C)C');
  });

  it('a formula whose written hydrogens fit no chain is not read, rather than filled with more', () => {
    expect(labelGraph('C4H5')).toBeNull();
    expect(labelGraph('C8H7')).toBeNull();
    expect(labelTip('C8H7')).toBeNull();
    // (three groups on a ring, whose places the formula doesn't say)
    for (const label of ['C6H3Cl2', 'C6H3Me2']) expect(labelGraph(label), label).toBeNull();
    // (one H fewer than the chain has: C4H9, C6H13, C3H6Br and C2H4O fit)
    for (const label of ['C4H8', 'C6H12', 'C3H5Br', 'C2H3O', 'OC2H3O']) expect(labelGraph(label), label).toBeNull();
    // (nor one that names two groups, CH2CHF2 and CF2CH3)
    expect(labelGraph('C2H3F2')).toBeNull();
  });

  it('C2H2F3 and the like are CH2CF3, the last carbon with its three halogens', () => {
    // (no source needed: 2,2,2-trifluoroethyl and its chain homologues, written out by hand)
    reads('C2H2F3', 'c1ccccc1CC(F)(F)F');
    reads('OC2H2F3', 'c1ccccc1OCC(F)(F)F');
    reads('C2H2Cl3', 'c1ccccc1CC(Cl)(Cl)Cl');
    reads('C3H4F3', 'c1ccccc1CCC(F)(F)F');
    reads('CH2C2H2F3', 'c1ccccc1CCC(F)(F)F');
  });

  it('S(O)2Me is the sulfone, S(O)Me the sulfoxide', () => {
    // (no source needed: phenyl sulfones and sulfoxides, written out by hand)
    reads('S(O)2Me', 'c1ccccc1S(C)(=O)=O');
    reads('S(O)2NH2', 'c1ccccc1S(N)(=O)=O');
    reads('S(O)Me', 'c1ccccc1S(C)=O');
  });

  it('S(O)3-, S(O)2-, C(O)2-, S(O2)Me and N(O)2 are read as SO3-, SO2-, CO2-, SO2Me and NO2 are', () => {
    // (no source needed: a sulfonate, sulfinate, carboxylate, sulfone, nitro group and iodyl, written out by hand)
    reads('S(O)3-', 'c1ccccc1S(=O)(=O)[O-]');
    for (const label of ['S(O)2-', 'SO2-']) reads(label, 'c1ccccc1S(=O)[O-]');
    reads('C(O)2-', 'c1ccccc1C(=O)[O-]');
    reads('S(O2)Me', 'c1ccccc1S(C)(=O)=O');
    reads('N(O)2', 'c1ccccc1[N+](=O)[O-]');
    reads('I(O)2', 'c1ccccc1I(=O)=O');
    // (a disulfide's chain is still one)
    reads('CH2(S)2CH3', 'c1ccccc1CSSC');
  });

  it('PhC(O), H2NC(O) and (EtO)2P(O) join by the atom that has the =O', () => {
    // (no source needed: the ketones, amides and phosphonate the labels write, written out by hand)
    reads('PhC(O)', 'c1ccccc1C(=O)c1ccccc1');
    reads('H2NC(O)', 'c1ccccc1C(N)=O');
    reads('(EtO)2P(O)', 'c1ccccc1P(=O)(OCC)OCC');
    // (the same groups written the other way round)
    reads('C(O)Ph', 'c1ccccc1C(=O)c1ccccc1');
    reads('P(O)(OEt)2', 'c1ccccc1P(=O)(OCC)OCC');
  });

  it('an acyl with a chain before it, CH3C(O), PhCH2C(O) or MeNHC(O), joins by its C(O)', () => {
    // (no source needed: each label's groups written out by hand on the C=O)
    for (const [label, smiles] of [
      ['CH3C(O)', 'c1ccccc1C(=O)C'], ['CH3CH2C(O)', 'c1ccccc1C(=O)CC'], ['PhCH2C(O)', 'c1ccccc1C(=O)Cc1ccccc1'],
      ['ClCH2C(O)', 'c1ccccc1C(=O)CCl'], ['BrCH2C(O)', 'c1ccccc1C(=O)CBr'], ['MeOCH2C(O)', 'c1ccccc1C(=O)COC'],
      ['Me2CHC(O)', 'c1ccccc1C(=O)C(C)C'], ['MeNHC(O)', 'c1ccccc1C(=O)NC'], ['PhNHC(O)', 'c1ccccc1C(=O)Nc1ccccc1'],
      ['EtNHC(S)', 'c1ccccc1C(=S)NCC'], ['HC(O)NH', 'c1ccccc1NC=O'], ['CF3C(O)', 'c1ccccc1C(=O)C(F)(F)F'],
      ['N3CH2C(O)', 'c1ccccc1C(=O)CN=[N+]=[N-]'], ['CF3C(O)NH', 'c1ccccc1NC(=O)C(F)(F)F'],
      ['Ph2P(Se)', 'c1ccccc1P(=[Se])(c1ccccc1)c1ccccc1'], ['CF3S(O)2', 'c1ccccc1S(=O)(=O)C(F)(F)F'],
      // (and without the brackets)
      ['PhCH2CO', 'c1ccccc1C(=O)Cc1ccccc1'], ['MeNHCO', 'c1ccccc1C(=O)NC'], ['CF3CO', 'c1ccccc1C(=O)C(F)(F)F'],
      // (an alkoxy written the same way round is still one, joined by its O)
      ['PhH2CO', 'c1ccccc1OCc1ccccc1'], ['PhH2CH2CO', 'c1ccccc1OCCc1ccccc1'],
      // (and a chain that ends in an aldehyde is joined by its first atom)
      ['CH2C(O)', 'c1ccccc1CC=O'], ['NHC(O)', 'c1ccccc1NC=O'],
    ]) reads(label, smiles);
  });

  it('TsN(Me), AcNMe and PhC(O)NMe join by the N, PhCHMe by the CH', () => {
    // (no source needed: each label's groups written out by hand on the atom they are on)
    for (const [label, smiles] of [
      ['TsN(Me)', 'c1ccccc1N(C)S(=O)(=O)c1ccc(C)cc1'], ['AcN(Me)', 'c1ccccc1N(C)C(C)=O'], ['AcNMe', 'c1ccccc1N(C)C(C)=O'],
      ['BocN(Me)', 'c1ccccc1N(C)C(=O)OC(C)(C)C'], ['MeN(Me)', 'c1ccccc1N(C)C'], ['PhC(O)N(Me)', 'c1ccccc1N(C)C(=O)c1ccccc1'],
      ['PhC(O)NMe', 'c1ccccc1N(C)C(=O)c1ccccc1'], ['MeC(O)NMe', 'c1ccccc1N(C)C(C)=O'],
      ['PhCHMe', 'c1ccccc1C(C)c1ccccc1'], ['PhCHOMe', 'c1ccccc1C(OC)c1ccccc1'], ['PhPPh', 'c1ccccc1P(c1ccccc1)c1ccccc1'],
    ]) reads(label, smiles);
    // (a whole molecule, with no bond to give, is flagged, not joined by the carbon of its last Me)
    for (const label of ['PhNHMe', 'PhCOMe']) {
      const doc = phenylWith(label);
      expect(atomWarnings(doc, [...doc.atoms.values()].find((a) => a.label)!), label).not.toHaveLength(0);
    }
  });
});

describe('issue 1503: Contract Label with a drawn-out ligand on a metal', () => {
  /** Ph–Pd(Cl)–L, the ligand's donor drawn with these many methyls, and the ids of all but the Ph. */
  const complex = (z: number, methyls: number) => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      const ph = doc.addAtom(-20, 0, 6, { label: 'Ph' }).id, pd = doc.addAtom(0, 0, 46).id, donor = doc.addAtom(20, 0, z).id;
      const cl = doc.addAtom(0, 20, 17).id;
      doc.addBond(ph, pd); doc.addBond(pd, cl); doc.addBond(pd, donor);
      ids.push(pd, cl, donor);
      for (let i = 0; i < methyls; i++) { const c = doc.addAtom(40, 20 * i - 20).id; doc.addBond(donor, c); ids.push(c); }
    });
    return { doc, ids };
  };
  /** The complex with an N-heterocyclic carbene, a pyridine or an atom labeled so (NH3) as its ligand. */
  const withLigand = (ligand: string) => {
    const { doc, ids } = complex(6, 0);
    const donor = ids[2], [d] = [doc.atoms.get(donor)!];
    doc.edit('Draw', () => {
      if (ligand === 'NHC') {
        // 1,3-dimethylimidazol-2-ylidene
        const [n1, c4, c5, n3] = [[7, 14, 12], [6, 32, 8], [6, 32, -8], [7, 14, -12]].map(([z, x, y]) => doc.addAtom(d.x + x, d.y + y, z).id);
        for (const [a, b, o] of [[donor, n1, 1], [n1, c4, 1], [c4, c5, 2], [c5, n3, 1], [n3, donor, 1]]) doc.addBond(a, b, o);
        const me = [n1, n3].map((n, i) => { const m = doc.addAtom(d.x + 8, d.y + (i ? -30 : 30)).id; doc.addBond(n, m); return m; });
        ids.push(n1, c4, c5, n3, ...me);
      } else if (ligand === 'pyridine') {
        doc.updateAtom(donor, { z: 7 });
        const ring = [donor, ...[1, 2, 3, 4, 5].map((i) => doc.addAtom(d.x + 20 - 20 * Math.cos((i * Math.PI) / 3), d.y + 20 * Math.sin((i * Math.PI) / 3)).id)];
        ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
        ids.push(...ring.slice(1));
      } else doc.updateAtom(donor, { z: { N: 7, H: 8, P: 15 }[ligand[0]]!, label: ligand });
    });
    return { doc, ids };
  };
  /** The whole complex with the metal and its ligands contracted to one label. */
  const contracted = (smiles: string) => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(-20, 0, 6, { label: 'Ph' }).id, doc.addAtom(0, 0, 46, { label: '[Pd]', group: smiles }).id); });
    return doc;
  };
  it('is refused where the ligand gives its lone pair and would gain a hydrogen (PMe3, SMe2, an NHC)', () => {
    for (const { doc, ids } of [complex(15, 3), complex(16, 2), withLigand('NHC')]) {
      expect(selectedGroup(doc, ids)).toHaveProperty('error', expect.stringContaining('lone pair'));
    }
  });
  it('contracts pyridine, NMe3, NH3, H2O and PH3 on the metal, and the structure stays the same', () => {
    for (const [name, { doc, ids }] of [['NMe3', complex(7, 3)], ...['pyridine', 'NH3', 'H2O', 'PH3'].map((l) => [l, withLigand(l)] as const)] as const) {
      const got = selectedGroup(doc, ids);
      expect(got, name).toHaveProperty('smiles');
      const before = structure(doc);
      expect(before, name).not.toBeNull();
      expect(structure(contracted((got as { smiles: string }).smiles)), name).toBe(before);
    }
    // (no source needed: the hydrogens of ammonia on the Pd, written out by hand)
    expect(structure(contracted('[Pd](Cl)[NH3]'))).toBe(canonical('[NH3]->[Pd](Cl)c1ccccc1'));
  });
  it('still contracts the metal with an amide, a methyl or the phosphine alone', () => {
    // (no source needed: the complex drawn above, written out atom by atom)
    const amide = complex(7, 2);
    expect(selectedGroup(amide.doc, amide.ids)).toMatchObject({ smiles: '[Pd](Cl)N(C)C' });
    const methyl = complex(6, 0);
    expect(selectedGroup(methyl.doc, methyl.ids)).toMatchObject({ smiles: '[Pd](Cl)C' });
    const phosphine = complex(15, 3);
    expect(selectedGroup(phosphine.doc, phosphine.ids.slice(2))).toMatchObject({ smiles: 'P(C)(C)C' });
  });
});

describe('issue 1503: Save as Template keeps how aromatic rings are drawn', () => {
  /** Toluene with its ring circled, or with aromatic bonds drawn as single lines. */
  const toluene = (look: { circle?: boolean; plain?: boolean }) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], 1.5, 'solid', look));
      doc.addBond(ring[0], doc.addAtom(2 * L, 0).id);
    });
    return doc;
  };
  const kept = (t: Template): Template => parseSettings(settingsText({ ...DEFAULT_SETTINGS, templates: [t] })).templates[0];
  const placed = (t: Template) => { const doc = new Doc(); let ids: number[] = []; doc.edit('Place', () => { ids = placeTemplate(doc, t, freePlacement({ x: 0, y: 0 }, doc.style.bondLength)); }); return { doc, ids }; };

  it('the circle, through the settings file and back into a drawing', () => {
    const doc = toluene({ circle: true });
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Toluene', 'own-1')!;
    expect(t.circle).toHaveLength(1);
    expect(kept(t).circle).toEqual(t.circle);
    const back = placed(kept(t));
    expect(isCircleRing(back.doc, back.ids.slice(0, 6))).toBe(true);
  });
  it('no circle for a ring only partly in the template', () => {
    const doc = toluene({ circle: true });
    expect(templateFromAtoms(doc, [...doc.atoms.keys()].slice(1), 'Part', 'own-2')!.circle).toBeUndefined();
  });
  it('aromatic bonds drawn as one line', () => {
    const doc = toluene({ plain: true });
    const back = placed(kept(templateFromAtoms(doc, doc.atoms.keys(), 'Toluene', 'own-3')!));
    expect([...back.doc.bonds.values()].filter((b) => b.order === 1.5).map((b) => !!b.plain)).toEqual(Array(6).fill(true));
  });
  it('a circle that is no ring of the template is left out of a settings file edited by hand', () => {
    const t = templateFromAtoms(toluene({ circle: true }), [1, 2, 3, 4, 5, 6, 7], 'Toluene', 'own-4')!;
    for (const circle of [[[0, 1]], [[0, 1, 2]], [[0, 1, 2, 3, 4, 9]], [[0, 0, 1, 2, 3, 4]], 'ring', [null]]) {
      expect(parseOwnTemplates([{ ...t, circle }])[0].circle, JSON.stringify(circle)).toBeUndefined();
    }
    expect(parseOwnTemplates([{ ...t, plain: ['x', 99, 6] }])[0].plain).toBeUndefined();
  });
});

describe('issue 1503: a template fused onto a single bond keeps its double bonds', () => {
  /** Cyclohexane (its first bond double when `order` is 2, with a methyl on each of that bond's atoms when `methyls`) and the ways of fusing the template there, the new ring outside. */
  const onRing = (id: string | Template, order = 1, methyls = false, display: 'solid' | 'bold' = 'solid') => {
    const doc = new Doc();
    const L = doc.style.bondLength, t = typeof id === 'string' ? templateById(id)! : id;
    let ends: number[] = [];
    doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i ? 1 : order, i ? 'solid' : display));
      ends = [ring[0], ring[1]];
      // (inside the ring, out of the way of the template)
      if (methyls) for (const e of ends) { const a = doc.atoms.get(e)!; doc.addBond(e, doc.addAtom(a.x * 0.3, a.y * 0.3).id); }
    });
    const [p, q] = ends.map((e) => doc.atoms.get(e)!);
    const far = (pl: Placement) => { const m = templatePoints(t, pl).reduce((s, v) => ({ x: s.x + v.x, y: s.y + v.y }), { x: 0, y: 0 }); return Math.hypot(m.x, m.y); };
    const pl = fusePlacements(t, p, q).sort((x, y) => far(y) - far(x))[0];
    const near = (i: number) => (dist(templatePoints(t, pl)[i], p) < dist(templatePoints(t, pl)[i], q) ? p.id : q.id);
    const existing = new Map(t.fuse!.map((i) => [i, near(i)]));
    const signature = moleculeSignature(doc, t, { pl, existing });
    doc.edit('Fuse', () => placeTemplate(doc, t, pl, { existing }));
    return { doc, signature };
  };

  it('pyrrole, furan and thiophene give the tetrahydro bicycle, not a dihydropyrrole', () => {
    // 4,5,6,7-tetrahydro-1H-indole, -1-benzofuran, -1-benzothiophene and -1H-benzimidazole: the
    // template's C2=C3 (imidazole's C4=C5) is the ring fusion
    for (const [id, smiles] of [['pyrrole', 'C1CCc2[nH]ccc2C1'], ['furan', 'C1CCc2occc2C1'], ['thiophene', 'C1CCc2sccc2C1'], ['imidazole', 'C1CCc2[nH]cnc2C1']]) expect(structure(onRing(id).doc), id).toBe(canonical(smiles));
  });
  it('pyrimidine moves its double bonds and leaves the drawn bond as it was', () => {
    // 5,6,7,8-tetrahydroquinazoline (no source needed: the constitution its formula or name writes out, drawn by hand)
    const { doc } = onRing('pyrimidine');
    expect(structure(doc)).toBe(canonical('C1CCc2ncncc2C1'));
    expect([...doc.bonds.values()][0].order).toBe(1);
  });
  it('the drawn bond stays single where its atoms have no room, or it is drawn bold', () => {
    for (const { doc } of [onRing('pyrrole', 1, true), onRing('pyrrole', 1, false, 'bold')]) expect([...doc.bonds.values()][0].order).toBe(1);
    expect(structure(onRing('pyrrole', 1, true).doc)).not.toBeNull();
  });
  it('no double bond is put on a bond to a metal', () => {
    for (const id of ['pyrrole', 'furan', 'indole', 'tetralin', 'pyridine']) for (const mirror of [0, 1]) {
      const doc = new Doc(), t = templateById(id)!;
      doc.edit('Draw', () => { doc.addBond(doc.addAtom(0, 0, 46).id, doc.addAtom(doc.style.bondLength, 0).id); });
      const [pd, c] = [...doc.atoms.values()];
      const pl = fusePlacements(t, pd, c)[mirror];
      const near = (i: number) => (dist(templatePoints(t, pl)[i], pd) < dist(templatePoints(t, pl)[i], c) ? pd.id : c.id);
      doc.edit('Fuse', () => placeTemplate(doc, t, pl, { existing: new Map(t.fuse!.map((i) => [i, near(i)])) }));
      expect(doc.adj.get(pd.id)!.map((b) => doc.bonds.get(b)!.order), `${id} ${mirror}`).toEqual([1, 1]);
    }
  });
  it('a ring put down over a drawn one leaves its single bonds', () => {
    const doc = new Doc(), t = templateById('naphthalene')!, L = doc.style.bondLength;
    const pl = freePlacement({ x: 0, y: 0 }, L), pts = templatePoints(t, pl);
    // (the ring of the template that the fuse bond is in, drawn with single bonds)
    const ring = [t.fuse![0]];
    const next = (i: number) => t.bonds.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : []));
    const walk = (path: number[]): number[] | null => {
      if (path.length === 6) return next(path[5]).includes(path[0]) ? path : null;
      for (const n of next(path[path.length - 1])) if (!path.includes(n)) { const r = walk([...path, n]); if (r) return r; }
      return null;
    };
    const six = walk([...ring, t.fuse![1]])!;
    doc.edit('Draw', () => { const ids = six.map((i) => doc.addAtom(pts[i].x, pts[i].y).id); ids.forEach((a, i) => doc.addBond(a, ids[(i + 1) % 6])); });
    doc.edit('Place', () => placeTemplate(doc, t, pl));
    expect(doc.atoms.size).toBe(10);
    expect([...doc.bonds.values()].slice(0, 6).map((b) => b.order)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it('a benzene saved with aromatic bonds and no circle gives tetralin on a single or a double bond', () => {
    for (const plain of [false, true]) for (const order of [1, 2]) {
      const own = new Doc(), L = own.style.bondLength;
      own.edit('Draw', () => {
        const ring = Array.from({ length: 6 }, (_, i) => own.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
        ring.forEach((a, i) => own.addBond(a, ring[(i + 1) % 6], 1.5, 'solid', plain ? { plain: true } : {}));
      });
      // (no source needed: tetralin, written out by hand)
      expect(structure(onRing(templateFromAtoms(own, own.atoms.keys(), 'Ring', 'own-5')!, order).doc)).toBe(canonical('C1CCc2ccccc2C1'));
    }
  });
  it('is undone in one step', () => {
    const { doc } = onRing('pyrrole');
    doc.undo();
    expect(doc.atoms.size).toBe(6);
    expect([...doc.bonds.values()].every((b) => b.order === 1)).toBe(true);
  });
  it('Tab compares the molecule as it is really drawn: onto a single or a double bond, one product', () => {
    expect(onRing('pyrrole').signature).toBe(onRing('pyrrole', 2).signature);
  });
});
