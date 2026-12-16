// @vitest-environment jsdom
//
// Acyloxy labels written on the left of a structure (MeCO2, PhCO2, CF3CO2, HCO2, MeOCO2, MeC(O)O,
// CH3COO, MeCH(OH)CO2) are read as esters, –O–C(=O)R, joined by one O with the other the C's oxo,
// never as a peroxide O–O–C, while those joined by their first atom (CH2CO2−) stay acids and
// carboxylates; a metal's line to the Cl, Br or I of a haloalkyl label (ClCH2CH2, CH2Cl) is that
// halogen's lone pair, in the saved file, the electron count and the label tip; and a carboxylate
// ion written CH3CO2− gives a metal its O's pair, as AcO− does.
// Coordinators #795 (from #1282 and #1233). Drawings are made up here in code; molecules are
// compared by the chemistry engine (RDKit), not by the code under test.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { NICKNAMES, labelGraph, labelGraphWithMass, labelOverValent } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canon = (smi: string): string => {
  const m = RDKit.get_mol(smi);
  expect(m).toBeTruthy();
  const s = m.get_smiles();
  m.delete();
  return s;
};
const written = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  expect(m).toBeTruthy();
  const s = m.get_smiles();
  m.delete();
  return s;
};
/** Expand Label as the app runs it on a label with one bond. */
const expand = (doc: Doc, lab: number): void => {
  const smiles = oneBondSmiles(doc, doc.atoms.get(lab)!);
  expect(smiles).not.toBeNull();
  const m = RDKit.get_mol(expandSmiles(doc, lab, smiles!));
  expect(m).toBeTruthy();
  const mb = m.get_molblock();
  m.delete();
  doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
};
/** A carbon atom (a methyl group) with the label on its left, by one plain bond. */
const onMethyl = (label: string): { doc: Doc; lab: number } => {
  const doc = new Doc();
  let lab = 0;
  doc.edit('d', () => {
    const c = doc.addAtom(0, 0, 6), l = doc.addAtom(-20, 0, 6, { label });
    doc.addBond(c.id, l.id, 1, 'solid');
    lab = l.id;
  });
  return { doc, lab };
};
/** Bonds between two O or two S atoms of a graph. */
const chalcogenPairs = (label: string, ext: number): number => {
  const g = labelGraph(label, ext);
  if (!g) return 0;
  return g.bonds.filter((b) => { const x = g.atoms[b.a], y = g.atoms[b.b]; return x.z === y.z && (x.z === 8 || x.z === 16) && !x.aromatic; }).length;
};

describe('acyloxy labels written on the left are esters, not peroxides', () => {
  // Each label on a methyl group is the methyl ester it names: methyl acetate, methyl propanoate,
  // methyl benzoate, methyl trifluoroacetate, methyl formate, methyl pivalate, methyl phenylacetate
  // and dimethyl carbonate (structures by their names, IUPAC Recommendations 2013, P-65.6.3 esters
  // and P-65.2.3 carbonic acid; PubChem CIDs 6584, 11124, 7150, 9893, 7865, 69027, 7559, 12021)
  it('writes and draws out MeCO2 and its siblings on a methyl group as the methyl ester', () => {
    for (const [label, ester] of [
      ['MeCO2', 'COC(C)=O'], ['CH3CO2', 'COC(C)=O'], ['H3CCO2', 'COC(C)=O'], ['EtCO2', 'CCC(=O)OC'], ['CH3CH2CO2', 'CCC(=O)OC'],
      ['PhCO2', 'COC(=O)c1ccccc1'], ['CF3CO2', 'COC(=O)C(F)(F)F'], ['HCO2', 'COC=O'], ['tBuCO2', 'COC(=O)C(C)(C)C'],
      ['(CH3)3CCO2', 'COC(=O)C(C)(C)C'], ['PhCH2CO2', 'COC(=O)Cc1ccccc1'], ['MeOCO2', 'COC(=O)OC'],
    ] as const) {
      const { doc, lab } = onMethyl(label);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
    }
  });

  // What is written before the C is read from its end next to the C, each atom with its own
  // hydrogens and the groups in brackets after it: on a methyl group each is the methyl ester it
  // names (PubChem, by CID: methyl lactate 11040, methyl 2-aminopropanoate 111314, methyl
  // isobutyrate 11039, methyl 2-methylbutanoate 13357, methyl pivalate 69027, methyl mandelate
  // 78066, methyl pyruvate 11748, methyl chloroacetate 7295, methyl glycolate 66774, methyl
  // cyanoformate 28660, methyl pentafluorobenzoate 606853, methyl butanoate 12180)
  it('reads the groups before the C of an acyloxy label from the C, keeping branches on their atom', () => {
    for (const [label, ester] of [
      ['MeCH(OH)CO2', 'CC(O)C(=O)OC'], ['HOCH(Me)CO2', 'CC(O)C(=O)OC'], ['MeCH(NH2)CO2', 'CC(N)C(=O)OC'],
      ['MeCH(Me)CO2', 'CC(C)C(=O)OC'], ['EtCH(Me)CO2', 'CCC(C)C(=O)OC'], ['MeC(Me)2CO2', 'CC(C)(C)C(=O)OC'],
      ['PhCH(OH)CO2', 'COC(=O)C(O)c1ccccc1'], ['CH3COCO2', 'CC(=O)C(=O)OC'], ['CH3C(O)CO2', 'CC(=O)C(=O)OC'],
      ['ClCH2CO2', 'COC(=O)CCl'], ['HOCH2CO2', 'COC(=O)CO'], ['NCCO2', 'COC(=O)C#N'],
      ['F5C6CO2', 'COC(=O)c1c(F)c(F)c(F)c(F)c1F'], ['CH3(CH2)2CO2', 'CCCC(=O)OC'],
    ] as const) {
      const { doc, lab } = onMethyl(label);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
    }
  });

  // the C(O)O, COO and C(O)S spellings are the same esters (PubChem, by CID: methyl acetate 6584,
  // methyl propanoate 11124, methyl benzoate 7150, dimethyl carbonate 12021, methyl formate 7865,
  // S-methyl thioacetate 73750)
  it('reads the C(O)O, COO and C(O)S spellings as the same esters', () => {
    for (const [label, ester] of [
      ['MeC(O)O', 'CC(=O)OC'], ['EtC(O)O', 'CCC(=O)OC'], ['PhC(O)O', 'COC(=O)c1ccccc1'], ['MeOC(O)O', 'COC(=O)OC'],
      ['CH3COO', 'CC(=O)OC'], ['MeCOO', 'CC(=O)OC'], ['HCOO', 'COC=O'], ['HC(O)O', 'COC=O'], ['MeC(O)S', 'CC(=O)SC'],
    ] as const) {
      const { doc, lab } = onMethyl(label);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
    }
  });

  // A label that can be joined by its first atom as written is: a carboxylic acid or carboxylate
  // on the structure, not turned round to an ester (PubChem, by CID: propanoate 104745, butanoate
  // 104775, 2-(methylamino)acetate 9543102, propanoic acid 1032)
  it('keeps CH2CO2−, (CH2)2CO2− and NHCH2CO2− joined by their first atom, as carboxylates', () => {
    for (const [label, acid] of [
      ['CH2CO2-', 'CCC(=O)[O-]'], ['(CH2)2CO2-', 'CCCC(=O)[O-]'], ['NHCH2CO2-', 'CNCC(=O)[O-]'], ['CH2CO2', 'CCC(=O)O'],
    ] as const) {
      const { doc, lab } = onMethyl(label);
      expect([label, written(doc)]).toEqual([label, canon(acid)]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(acid)]);
    }
  });

  // the spellings that already read right stay so: acetoxy written AcO or OAc, the ester written
  // O2CMe, and the methoxycarbonyl CO2Me joined by its C, each on a methyl group methyl acetate
  // (IUPAC 2013 P-65.6.3, PubChem CID 6584)
  it('still reads AcO, OAc, O2CMe and CO2Me on a methyl group as methyl acetate', () => {
    for (const label of ['AcO', 'OAc', 'O2CMe', 'CO2Me']) expect([label, written(onMethyl(label).doc)]).toEqual([label, canon('COC(C)=O')]);
  });

  // a dithioate, MeCS2 (methyl dithioacetate, CH3C(=S)SCH3: IUPAC 2013 P-65.1.5.1 thiocarboxylic
  // acids), is joined by one S with the other the C=S, not an S–S chain
  it('reads MeCS2 as a dithioate', () => {
    expect(written(onMethyl('MeCS2').doc)).toBe(canon('CSC(C)=S'));
  });

  // No abbreviation is a peroxide or a disulfide (none of them names one), and an acyloxy, carbonate
  // or carboxymethyl label built on any alkyl, aryl, acyl, sulfonyl or silyl abbreviation has no
  // O–O or S–S bond either, on a structure or alone (no source needed: a count of bonds, none expected)
  it('gives no O–O or S–S bond in any abbreviation or acyloxy label built on one', () => {
    const bad: string[] = [];
    for (const name of Object.keys(NICKNAMES)) for (const ext of [0, 1]) if (chalcogenPairs(name, ext)) bad.push(`${name}/${ext}`);
    // (the groups that hang off a structure by a C, Si or S of their own: Me to Np in the table)
    const groups = Object.keys(NICKNAMES).filter((k) => /^[A-Za-z]+$/.test(k) && /^(?:[Cc]|\[Si\]|S\(=O\)\(=O\))/.test(NICKNAMES[k]) && !NICKNAMES[k].includes('*') && !['C=O', 'C(=O)O'].includes(NICKNAMES[k]));
    expect(groups.length).toBeGreaterThan(30);
    // (and groups written out, read backwards on the left of a structure: nitro, cyano, aryl, haloalkyl)
    const spelled = ['O2N', 'NC', 'F5C6', 'H5C6', 'F3C', 'CF3', 'Cl3C', 'H3C', 'CH3CH2', 'HOCH2', 'MeOCH2', 'ClCH2', '(CH3)3C', 'MeCH(OH)', 'CH3CO', 'CH3C(O)'];
    for (const r of [...groups, ...spelled]) for (const suffix of ['CO2', 'CS2', 'CH2CO2', 'OCO2', 'COO', 'C(O)O', 'C(O)S']) for (const ext of [1, 2]) if (chalcogenPairs(r + suffix, ext)) bad.push(`${r}${suffix}/${ext}`);
    expect(bad).toEqual([]);
  });

  // Outside review of PR #1230. What is written before the C is read from the C and built on it as
  // the rest of the label: a sulfonyl's S keeps its two O (MeSO2), a group in brackets before an atom
  // is joined by its end next to that atom ((MeO)2CH by each MeO's O, (CH3CH2)2CH by each CH2), a
  // chain link that comes first is joined by its end next to the C (the O of the last CH2CH2O),
  // hydrogens written before an atom that the atom before has no room for are the next atom's
  // (H3CH2C, MeOH2C), a whole-label name inside (NCN) and an S or P left between two of its valences
  // (HSCH2 joined by its S, three bonds) are not taken, and O2C before the C stays a carboxyl. On a
  // methyl group each is the methyl ester it names (PubChem, by CID: methyl methylsulfonylformate
  // 13010848, methyl 2-(methylsulfonyl)acetate 2759918, methyl 2,2-dimethoxyacetate 66647, methyl
  // 2-ethylbutanoate 69951, methyl 2-(2-methoxyethoxy)ethyl carbonate 10888474, monomethyl oxalate
  // 425440, methyl propanoate 11124, methyl 2-methoxyacetate 80507, methyl N-cyanocarbamate 89023,
  // methyl thioglycolate 16907, methyl 2-phosphanylacetate 17938831), with no atom flagged
  it('reads sulfonyl, bracketed, chain-link and oxalyl groups before the C from the C', () => {
    for (const [label, ester] of [
      ['MeSO2CO2', 'COC(=O)S(C)(=O)=O'], ['MeS(O)2CO2', 'COC(=O)S(C)(=O)=O'], ['MeSO2CH2CO2', 'COC(=O)CS(=O)(=O)C'],
      ['(MeO)2CHCO2', 'COC(C(=O)OC)OC'], ['(CH3CH2)2CHCO2', 'CCC(CC)C(=O)OC'], ['MeO(CH2CH2O)2CO2', 'COCCOCCOC(=O)OC'],
      ['O2CCO2', 'COC(=O)C(=O)O'], ['H3CH2CCO2', 'CCC(=O)OC'], ['MeOH2CCO2', 'COCC(=O)OC'], ['NCNHCO2', 'COC(=O)NC#N'],
      ['HSCH2CO2', 'COC(=O)CS'], ['H2PCH2CO2', 'COC(=O)CP'],
    ] as const) {
      const { doc, lab } = onMethyl(label);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
      expect([label, labelOverValent(label, 1)]).toEqual([label, []]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(ester)]);
    }
  });

  // An acyloxy label whose part before the C can't be read whole (MeCHCO2, a CH short of a
  // hydrogen; CH2CH2PhCO2, a CH2 with five bonds and one with three) is one that can't be read, and
  // one only over a valence (Me2CO2, two methyls on the acyl C) is flagged: neither is read
  // backwards as a peroxide with no flag, and no name meant only for a whole label (C2H4, ethylene)
  // is taken from inside one (no source needed: counts of bonds and of flags)
  it('leaves acyloxy labels that cannot be read whole unread or flagged, never a peroxide', () => {
    for (const label of ['MeCHCO2', 'CH2CH2PhCO2']) expect([label, labelGraph(label, 1)]).toEqual([label, null]);
    expect(labelOverValent('Me2CO2', 1).length).toBeGreaterThan(0);
    for (const label of ['MeCHCO2', 'CH2CH2PhCO2', 'Me2CO2', 'C2H4ClCO2', 'NCNHCO2']) expect([label, chalcogenPairs(label, 1)]).toEqual([label, 0]);
  });

  // a mass number written before the label stays on the atom written after it, the C of CF3 in
  // ¹³CF3CO2 (methyl trifluoroacetate, PubChem CID 9893, labelled on its CF3 carbon), not lost
  // with the CF3 read as one abbreviation
  it('keeps the 13C of 13CF3CO2 on the CF3 carbon', () => {
    const g = labelGraphWithMass('CF3CO2', 13, 1)!;
    const cf3 = g.atoms.findIndex((a, i) => a.z === 6 && g.bonds.filter((b) => (b.a === i || b.b === i) && g.atoms[b.a === i ? b.b : b.a].z === 9).length === 3);
    expect(cf3).toBeGreaterThanOrEqual(0);
    expect(g.atoms.map((a, i) => (a.iso ? i : -1)).filter((i) => i >= 0)).toEqual([cf3]);
    expect(g.atoms[cf3].iso).toBe(13);
  });

  // acetate on Pt joined by one O, κ¹-O (IUPAC Red Book 2005, IR-9.2.4.2, the kappa convention): one
  // X ligand, Pt(I), 11 electrons by either count (Crabtree, The Organometallic Chemistry of the
  // Transition Metals, 6th ed., section 2.4: carboxylates are X ligands when κ¹)
  it('reads MeCO2 on Pt as a κ¹ acetate', () => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(-20, 0, 6, { label: 'MeCO2' });
      doc.addBond(p.id, l.id, 1, 'solid');
      pt = p.id; lab = l.id;
    });
    // (κ¹-acetato on Pt, IUPAC Red Book 2005, IR-9.2.4.2)
    expect(written(doc)).toBe(canon('CC(=O)O[Pt]'));
    const c = countElectrons(doc, pt)[0];
    expect([c.oxidation, c.electrons, c.l, c.x]).toEqual([1, 11, 0, 1]);
    expect(labelTipBonds(doc, doc.atoms.get(lab)!)).toEqual([1]);
  });
});

describe('a metal\'s line to the halogen of a 2-haloethyl label joined by its CH2 too', () => {
  /** A Pt with a label joined by one line per attach character (undefined: no character given). */
  const onPt = (label: string, attach: (number | undefined)[]) => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
      for (const at of attach) doc.addBond(p.id, l.id, 1, 'solid', at !== undefined ? { endAttach: at } : {});
      pt = p.id; lab = l.id;
    });
    return { doc, pt, lab };
  };
  /** Dative bonds (-> or <-) in the SMILES of the file the writer saves. */
  const datives = (doc: Doc): number => {
    const m = RDKit.get_mol(writeMolFile(doc).text);
    expect(m).toBeTruthy();
    const smi: string = m.get_smiles();
    m.delete();
    return (smi.match(/->|<-/g) ?? []).length;
  };

  // The CH2's own bond (X) and the halogen's lone pair (L): a halocarbon binds a metal as a neutral
  // L ligand (Kulawiec and Crabtree, Coord. Chem. Rev. 1990, 99, 89), so the chelate is Pt(I),
  // 13 electrons (Crabtree, 6th ed., section 2.4), as the saved file has it: one ordinary bond and
  // one dative. ClCH2CH2 and BrCH2CH2 are read from their far CH2 (no character given); CH2CH2Cl
  // as written, from its first CH2.
  it('counts and tips the halogen line as the halogen\'s lone pair, as the writer saves it', () => {
    for (const [label, xAt] of [['ClCH2CH2', 1], ['BrCH2CH2', 1], ['CH2CH2Cl', 7], ['ClCH2', 1]] as const) {
      const { doc, pt, lab } = onPt(label, [undefined, xAt]);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 1, 13, 1, 1]);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [1, 0]]);
      expect([label, datives(doc)]).toEqual([label, 1]);
    }
  });
});

/** A Pt with a label joined by one line at a character of it (undefined: no character given). */
const onePt = (label: string, at?: number) => {
  const doc = new Doc();
  let pt = 0, lab = 0;
  doc.edit('d', () => {
    const p = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label });
    doc.addBond(p.id, l.id, 1, 'solid', at !== undefined ? { endAttach: at } : {});
    pt = p.id; lab = l.id;
  });
  return { doc, pt, lab };
};
/** Coordination bonds (V3000 bond type 9: BIOVIA CTfile Formats, bond block) in the file the writer saves. */
const coordination = (doc: Doc): number => (writeMolFile(doc).text.match(/^M {2}V30 \d+ 9 /gm) ?? []).length;

describe('a metal\'s one line to the Cl, Br or I of a haloalkyl label', () => {
  // A line drawn to the halogen of CH2Cl is that halogen's lone pair, as one to the O of CH2OH is
  // the O's: a halocarbon is a neutral L ligand (Kulawiec and Crabtree, Coord. Chem. Rev. 1990, 99,
  // 89), so Pt(0) with one L, 12 electrons (Crabtree, The Organometallic Chemistry of the Transition
  // Metals, 6th ed., section 2.4), a coordination bond in the saved file and no bond counted at the
  // label's tip. The ligand is the halocarbon with the label's CH2 given its third H, as CH2OH there
  // is methanol: chloromethane, bromomethane, iodomethane, chloroethane (PubChem CIDs 6327, 6323,
  // 6328, 6337).
  it('counts, tips and saves a line to the halogen of CH2Cl on Pt as its lone pair', () => {
    for (const [label, at, ligand] of [['CH2Cl', 3, 'C[Cl]->[Pt]'], ['CH2Br', 3, 'C[Br]->[Pt]'], ['CH2I', 3, 'C[I]->[Pt]'], ['CH2CH2Cl', 7, 'CC[Cl]->[Pt]']] as const) {
      const { doc, pt, lab } = onePt(label, at);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 0, 12, 1, 0]);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [0]]);
      expect([label, coordination(doc)]).toEqual([label, 1]);
      // (to the chemistry engine the ligand is the halocarbon, its pair given to the Pt)
      expect([label, written(doc)]).toEqual([label, canon(ligand)]);
    }
  });

  // The Group Tooltip draws the halocarbon with its pair given at the Cl the line meets, Cl→*
  // (chloromethane, PubChem CID 6327, as the ligand above), a structure the chemistry engine reads,
  // not the CH2Cl group joined by its C
  it('draws the tooltip of CH2Cl with the line at the Cl', () => {
    const { doc, lab } = onePt('CH2Cl', 3);
    const a = doc.atoms.get(lab)!;
    const tip = labelTip(a.label!, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))!;
    const m = RDKit.get_mol(tip.smiles);
    expect(m).toBeTruthy();
    m.delete();
    expect(canon(tip.smiles)).toBe(canon('C[Cl]->*'));
  });

  // A fluoroalkyl's F is no such donor (fluorocarbons hardly bind: Kulawiec and Crabtree 1990): the
  // line is the CH2F group's own, Pt–CH2F, an X ligand, Pt(I), 11 electrons (Crabtree, 6th ed., 2.4)
  it('leaves a line to the F of CH2F as the group\'s own bond', () => {
    const { doc, pt, lab } = onePt('CH2F', 3);
    const c = countElectrons(doc, pt)[0];
    expect([c.oxidation, c.electrons, c.l, c.x]).toEqual([1, 11, 0, 1]);
    expect(labelTipBonds(doc, doc.atoms.get(lab)!)).toEqual([1]);
    expect(coordination(doc)).toBe(0);
  });
});

describe('a carboxylate ion written CH3CO2− on a metal gives it an O\'s pair', () => {
  // A line from a metal to a carboxylate ion written with its charge after the O2 joins one of its
  // O, κ¹-O (IUPAC Red Book 2005, IR-9.2.4.2), as AcO− does: never the CH3, the phenyl or the
  // formyl C written first, which has no lone pair. The ion keeps its charge and gives the Pt a
  // pair: Pt(0), one L, 12 electrons (Crabtree, 6th ed., section 2.4: the metal's oxidation state is
  // the charge left on it once each ligand is taken off closed-shell, here as the acetate ion), with
  // no bond counted at the label's tip. The ions: acetate, benzoate, formate and trifluoroacetate
  // (PubChem CIDs 175, 242, 283, 84468).
  it('joins CH3CO2−, PhCO2−, HCO2− and CF3CO2− on Pt by an O, as AcO−', () => {
    for (const [label, ion] of [['CH3CO2-', 'CC(=O)[O-]'], ['PhCO2-', 'O=C([O-])c1ccccc1'], ['HCO2-', 'O=C[O-]'], ['CF3CO2-', 'O=C([O-])C(F)(F)F'], ['MeCO2-', 'CC(=O)[O-]'], ['AcO-', 'CC(=O)[O-]']] as const) {
      const { doc, pt, lab } = onePt(label);
      expect([label, written(doc)]).toEqual([label, canon(ion.replace('[O-]', '[O-]->[Pt]'))]);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 0, 12, 1, 0]);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [0]]);
      // (the Group Tooltip draws the ion giving its O⁻'s pair, a structure the chemistry engine reads)
      const tip = labelTip(label, labelTipBonds(doc, doc.atoms.get(lab)!))!;
      expect([label, canon(tip.smiles)]).toEqual([label, canon(ion.replace('[O-]', '[O-]->*'))]);
    }
  });
});

describe('a carboxylic acid label written MeCO2H on a metal gives it the OH O\'s pair, as AcOH does', () => {
  // A carboxylic acid label with its H last (MeCO2H, CH3COOH, MeC(O)OH, PhCO2H) on a metal is the
  // acid joined by its OH O, as AcOH is read: never a peroxide O–O. A neutral acid gives the Pt a
  // lone pair, an L ligand: Pt(0), 12 electrons (Crabtree, The Organometallic Chemistry of the
  // Transition Metals, 6th ed., section 2.4), with no bond counted at the label's tip. The acids:
  // acetic acid and benzoic acid (PubChem CIDs 176, 243).
  it('reads MeCO2H, CH3COOH, MeC(O)OH and PhCO2H on Pt as the acid joined by its O', () => {
    for (const [label, acid] of [['MeCO2H', 'CC(=O)[OH]->[Pt]'], ['CH3COOH', 'CC(=O)[OH]->[Pt]'], ['MeC(O)OH', 'CC(=O)[OH]->[Pt]'], ['PhCO2H', 'O=C([OH]->[Pt])c1ccccc1']] as const) {
      const { doc, pt, lab } = onePt(label);
      expect([label, written(doc)]).toEqual([label, canon(acid)]);
      const c = countElectrons(doc, pt)[0];
      expect([label, c.oxidation, c.electrons, c.l, c.x]).toEqual([label, 0, 12, 1, 0]);
      expect([label, labelTipBonds(doc, doc.atoms.get(lab)!)]).toEqual([label, [0]]);
      expect([label, chalcogenPairs(label, 1), chalcogenPairs(label, 0)]).toEqual([label, 0, 0]);
    }
  });
});

describe('a structure\'s one line to the heteroatom written first in a label joins the label\'s C', () => {
  // The Cl of ClCH2, the O of HOCH2CH2, the N of H2NCH2CH2 and the S of MeSCH2 have no room for a
  // second bond, so a line drawn to that character joins the CH2 the label is read from, in the
  // saved file and in Expand Label alike: on a methyl group, chloroethane, 1-chloropropane,
  // propan-1-ol, propan-1-amine and methylsulfanylethane (PubChem CIDs 6337, 10899, 1031, 7852, 12230)
  it('writes and draws out each on a methyl group joined by its far CH2', () => {
    for (const [label, at, mol] of [['ClCH2', 1, 'CCCl'], ['ClCH2CH2', 1, 'CCCCl'], ['HOCH2CH2', 1, 'CCCO'], ['H2NCH2CH2', 2, 'CCCN'], ['MeSCH2', 2, 'CCSC']] as const) {
      const doc = new Doc();
      let lab = 0;
      doc.edit('d', () => {
        const c = doc.addAtom(0, 0, 6), l = doc.addAtom(-20, 0, 6, { label });
        doc.addBond(c.id, l.id, 1, 'solid', { endAttach: at });
        lab = l.id;
      });
      expect([label, written(doc)]).toEqual([label, canon(mol)]);
      expand(doc, lab);
      expect([label, written(doc)]).toEqual([label, canon(mol)]);
    }
  });
});
