// @vitest-environment jsdom
//
// Acyloxy labels written on the left of a structure (MeCO2, PhCO2, CF3CO2, HCO2, MeOCO2) are read
// as esters, –O–C(=O)R, joined by one O with the other the C's oxo, never as a peroxide O–O–C; and
// a metal's line to the halogen of a 2-haloethyl label (ClCH2CH2) that is joined by its CH2 too is
// that halogen's lone pair, in the electron count and the label tip as in the saved file.
// Coordinators #795 (from #1282 and #1233). Drawings are made up here in code; molecules are
// compared by the chemistry engine (RDKit), not by the code under test.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { NICKNAMES, labelGraph } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { countElectrons } from '../src/chem/electrons';
import { labelTipBonds } from '../src/chem/label-tip';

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
  // and P-65.2.3 carbonic acid; PubChem CIDs 6584, 11124, 7150, 9893, 7865, 70610, 7559, 12021)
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
    for (const r of groups) for (const suffix of ['CO2', 'CS2', 'CH2CO2', 'OCO2']) for (const ext of [1, 2]) if (chalcogenPairs(r + suffix, ext)) bad.push(`${r}${suffix}/${ext}`);
    expect(bad).toEqual([]);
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
