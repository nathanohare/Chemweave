// @vitest-environment jsdom
//
// Text boxes read as chemistry: the curated list of ions, reagents and ligands, condensed
// formulas and salts, what is left as plain text, and counting them with a drawing.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { allSpecies, captionChemWarning, captionReading, captionSpecies, groupedIonFragments, groupedIons, placeSpecies, reagentSpecies, readSpecies, speciesFormula, speciesSmiles } from '../src/chem/species';
import { addMolfile } from '../src/io/chem-formats';
import { reactionSteps, schemeItems } from '../src/chem/reaction';
import { plainMeasure } from '../src/chem/reaction';
import { setSideText } from '../src/chem/arrow-text';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { textRuns } from '../src/chem/arrow-text';
import { SPECIES_ENTRIES } from '../src/chem/species-list';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

/** Canonical SMILES of what the chemistry engine reads from a species counted on its own. */
function engineSmiles(text: string): string | null {
  const sp = readSpecies(text);
  if (!sp) return null;
  const doc = new Doc();
  const { molblock } = toMolfile(doc, [], '', { species: [{ graph: sp.graph, x: 0, y: 0 }] });
  const mol = RDKit.get_mol(molblock);
  if (!mol?.is_valid()) return null;
  const s = mol.get_smiles();
  mol.delete();
  return s;
}

function canonical(smiles: string): string {
  const mol = RDKit.get_mol(smiles);
  expect(mol?.is_valid(), smiles).toBe(true);
  const s = mol.get_smiles();
  mol.delete();
  return s;
}

/** The net charge of a SMILES, from its bracket atoms ([Fe+3].[CH-]1C=CC=C1.[CH-]1C=CC=C1 is +1). */
function netCharge(smiles: string): number {
  let q = 0;
  for (const m of smiles.matchAll(/\[[^\]]*?([+-]+)(\d*)\]/g)) q += (m[1][0] === '+' ? 1 : -1) * (m[2] ? Number(m[2]) : m[1].length);
  return q;
}

describe('the list of ions, reagents and ligands', () => {
  it('is read by the chemistry engine as the molecule each entry names', () => {
    for (const e of SPECIES_ENTRIES) {
      const name = e.names[0];
      const sign = e.needsSign ? (netCharge(e.smiles) > 0 ? '+' : '−') : '';
      expect(engineSmiles(name + sign), name).toBe(canonical(e.smiles));
      // the SMILES written out again means the same
      expect(canonical(speciesSmiles(readSpecies(name + sign)!)), name).toBe(canonical(e.smiles));
    }
  });
  it('has no name twice with the same sign of charge', () => {
    // a name may stand for a cation and an anion (NO2+ nitronium, NO2− nitrite), never two of one sign
    const seen = new Map<string, string>();
    for (const e of SPECIES_ENTRIES) for (const n of e.names) {
      const sign = Math.sign(netCharge(e.smiles));
      const key = n + '|' + (e.needsSign ? sign : 'plain');
      expect(seen.get(key), `${n} in ${e.name} and ${seen.get(key)}`).toBeUndefined();
      seen.set(key, e.name);
    }
  });
});

describe('reading a text box', () => {
  it('reads counterions with and without their charge', () => {
    for (const t of ['BF4−', 'BF4-', '[BF4]−', 'BF₄⁻', 'BF4 −']) {
      const sp = readSpecies(t)!;
      expect(sp.name, t).toBe('tetrafluoroborate');
      expect(sp.expected, t).toBeUndefined();
    }
    const bare = readSpecies('BF4')!;
    expect(bare.name).toBe('tetrafluoroborate');
    expect(bare.charge).toBe(-1);
    expect(bare.expected).toBe(-1);
    expect(speciesFormula(bare)).toBe('BF4−');
    expect(readSpecies('PF6−')!.name).toBe('hexafluorophosphate');
    expect(readSpecies('OTf')!.expected).toBe(-1);
    expect(readSpecies('OTf−')!.expected).toBeUndefined();
    for (const t of ['NTf2−', 'ClO4−', 'SbF6−', 'BArF−', 'OTs−', 'B(C6F5)4−', 'NBu4+', 'PPh4+', 'NH4+']) expect(readSpecies(t)?.expected, t).toBeUndefined();
    // a charge of the other sign is not read as the listed ion (NO2+ is not nitrite); BF4+ is then
    // left to the formula reader, which can't read it either
    expect(readSpecies('BF4+')).toBeNull();
    // a charge of the right sign but the wrong size is still flagged
    expect(readSpecies('SO4−')!.name).toBe('sulfate');
    expect(readSpecies('SO4−')!.expected).toBe(-2);
    expect(readSpecies('SO4 2−')!.charge).toBe(-2);
    expect(readSpecies('SO₄²⁻')!.expected).toBeUndefined();
    expect(readSpecies('SO4')!.expected).toBe(-2);
  });
  it('reads one element with a charge, but not a lone element', () => {
    expect(readSpecies('Na+')!.charge).toBe(1);
    expect(readSpecies('Fe3+')!.charge).toBe(3);
    expect(readSpecies('Cl−')!.charge).toBe(-1);
    for (const t of ['Cl', 'A', 'B', 'C', 'N', 'I', 'K', 'H', 'In', 'No', 'He']) expect(readSpecies(t), t).toBeNull();
  });
  it('reads names that mean something else without a charge only with it', () => {
    expect(readSpecies('CN')).toBeNull();
    expect(readSpecies('CN−')!.name).toBe('cyanide');
    expect(readSpecies('OH')).toBeNull();
    expect(readSpecies('OH−')!.name).toBe('hydroxide');
    expect(readSpecies('NO2')).toBeNull();
    expect(readSpecies('NO2−')!.name).toBe('nitrite');
    expect(readSpecies('TFA')!.name).toBe('trifluoroacetic acid');
    expect(readSpecies('TFA−')!.name).toBe('trifluoroacetate');
  });
  it('reads a name listed with both signs as the ion of the sign written', () => {
    // NO2+ nitronium, PubChem CID 3609161 (https://pubchem.ncbi.nlm.nih.gov/compound/3609161);
    // NO2− nitrite; NO+ nitrosonium, PubChem CID 84878 (https://pubchem.ncbi.nlm.nih.gov/compound/84878)
    for (const [t, name, f] of [['NO2+', 'nitronium', 'NO2+'], ['NO₂⁺', 'nitronium', 'NO2+'], ['NO2−', 'nitrite', 'NO2−'], ['NO+', 'nitrosonium', 'NO+'],
      // Ph3C+ trityl cation and Ph3C− (C19H15−, PubChem CID 5247854, https://pubchem.ncbi.nlm.nih.gov/compound/5247854)
      ['Ph3C+', 'trityl cation', 'C19H15+'], ['Tr+', 'trityl cation', 'C19H15+'], ['Tr−', 'trityl anion (triphenylmethanide)', 'C19H15−'], ['CPh3−', 'trityl anion (triphenylmethanide)', 'C19H15−'],
      // C7H7+ tropylium (PubChem CID 5224206), C7H7− (CID 21599263), C5H5− (CID 3490527), C5H5+ (CID 11966287)
      ['C7H7+', 'tropylium', 'C7H7+'], ['C7H7−', 'cycloheptatrienyl anion', 'C7H7−'], ['C5H5−', 'cyclopentadienide', 'C5H5−'], ['C5H5+', 'cyclopentadienyl cation', 'C5H5+']] as const) {
      const sp = readSpecies(t)!;
      expect(sp.name, t).toBe(name);
      expect(speciesFormula(sp), t).toBe(f);
      expect(sp.expected, t).toBeUndefined();
    }
    // nitric oxide without a charge, as before
    expect(readSpecies('NO')!.name).toBe('nitric oxide');
  });
  it('warns that an antiaromatic ring ion is seldom what is meant', () => {
    // C5H5+ (4 π electrons) and C7H7− (8 π electrons) are antiaromatic; C5H5− and C7H7+ (6) aromatic:
    // https://chem.libretexts.org/Bookshelves/Organic_Chemistry/Supplemental_Modules_(Organic_Chemistry)/Arenes/Properties_of_Arenes/Aromaticity/Aromaticity/Aromatic_Ions_and_Antiaromaticity
    const doc = new Doc();
    expect(captionChemWarning(doc, text(doc, 'C7H7−'))).toMatch(/“C₇H₇⁻” is read as the cycloheptatrienyl anion, which is antiaromatic \(8 π electrons/);
    expect(captionChemWarning(doc, text(doc, 'C5H5+', 200))).toMatch(/cyclopentadienyl cation, which is antiaromatic \(4 π electrons/);
    for (const [t, x] of [['C7H7+', 300], ['C5H5−', 400], ['NO2+', 500]] as const) expect(captionChemWarning(doc, text(doc, t, x)), t).toBeNull();
  });
  it('reads the trityl anion but asks for its charge to be checked, without calling it antiaromatic', () => {
    // Ph3C− is a real carbanion (triphenylmethylsodium, Org. Synth. 1939, 19, 83,
    // https://doi.org/10.15227/orgsyn.019.0083); C19H15−, PubChem CID 5247854
    const doc = new Doc();
    for (const [t, x, shown] of [['Ph3C−', 100, 'Ph₃C⁻'], ['Tr−', 200, 'Tr⁻'], ['Trt−', 300, 'Trt⁻'], ['CPh3−', 400, 'CPh₃⁻']] as const) {
      const w = captionChemWarning(doc, text(doc, t, x));
      expect(w, t).toBe(`“${shown}” is read as the trityl anion (triphenylmethanide): check its charge.`);
      expect(readSpecies(t)!.name, t).toBe('trityl anion (triphenylmethanide)');
    }
    // the trityl cation still reads quietly
    expect(captionChemWarning(doc, text(doc, 'Ph3C+', 500))).toBeNull();
  });
  it('reads reagents, solvents and ligands written as abbreviations', () => {
    for (const [t, f] of [['DMAP', 'C7H10N2'], ['THF', 'C4H8O'], ['mCPBA', 'C7H5ClO3'], ['DIPEA', 'C8H19N'], ['n-BuLi', 'C4H9Li'], ['PPh3', 'C18H15P'],
      ['dppe', 'C26H24P2'], ['COD', 'C8H12'], ['XPhos', 'C33H49P'], ['BINAP', 'C44H32P2'], ['9-BBN', 'C8H15B'], ['DMSO-d6', 'C2D6OS'], ['TBAF', 'C16H36FN']] as const) {
      expect(speciesFormula(readSpecies(t)!), t).toBe(f);
    }
  });
  it('reads condensed formulas that are whole molecules', () => {
    for (const [t, f] of [['CH2Cl2', 'CH2Cl2'], ['MeOH', 'CH4O'], ['H2O', 'H2O'], ['HCl', 'ClH'], ['CHCl3', 'CHCl3'], ['Pd(OAc)2', 'C4H6O4Pd'], ['CuI', 'CuI'],
      ['PdCl2', 'Cl2Pd'], ['NaH', 'HNa'], ['Et3N', 'C6H15N'], ['HNEt3+', 'C6H16N+'], ['PhCH2Br', 'C7H7Br'], ['Me3SiCl', 'C3H9ClSi']] as const) {
      expect(speciesFormula(readSpecies(t)!), t).toBe(f);
    }
  });
  it('reads a neutral ligand written in a metal formula with all its hydrogens', () => {
    // [1,2-bis(diphenylphosphino)ethane]dichloropalladium(II) is C26H24Cl2P2Pd and
    // dichloro(ethylenediamine)platinum(II) is C2H8Cl2N2Pt (PubChem); the ligand gives the metal a
    // lone pair, so it keeps every H it has as a free molecule (Crabtree, The Organometallic
    // Chemistry of the Transition Metals, 6th ed., sec. 2.2)
    for (const [t, f] of [['PdCl2(dppe)', 'C26H24Cl2P2Pd'], ['PtCl2(en)', 'C2H8Cl2N2Pt']] as const) {
      const sp = readSpecies(t);
      expect(sp && speciesFormula(sp), t).toBe(f);
    }
  });
  it('reads a phosphine written atom by atom, or one in two parts, in a metal formula with all its hydrogens', () => {
    // chloro(triphenylphosphine)gold(I) is C18H15AuClP, [1,1'-bis(diphenylphosphino)ferrocene]-
    // dichloropalladium(II) C34H28Cl2FeP2Pd (PubChem); dppf is C34H28FeP2 and 1,5-cyclooctadiene
    // C8H12, so Pd(dppf)(cod) is C42H40FeP2Pd (Crabtree, The Organometallic Chemistry of the
    // Transition Metals, 6th ed., sec. 2.2: a neutral ligand keeps the H it has as a free molecule)
    for (const [t, f] of [['AuCl(PPh3)', 'C18H15AuClP'], ['PdCl2(dppf)', 'C34H28Cl2FeP2Pd'], ['Pd(dppf)(cod)', 'C42H40FeP2Pd']] as const) {
      const sp = readSpecies(t);
      expect(sp && speciesFormula(sp), t).toBe(f);
    }
  });
  it('a neutral ligand in a metal formula gives its lone pair without taking a bond the engine refuses', () => {
    // chloro(1,5-cyclooctadiene)rhodium is C8H12ClRh, half of [RhCl(cod)]2, C16H24Cl2Rh2 (PubChem);
    // a neutral carbon has at most four bonds and a neutral nitrogen three (IUPAC Gold Book,
    // "valence"), counting its hydrogens, so the en's N and the cod's carbon keep to that
    for (const [t, f] of [['RhCl(cod)', 'C8H12ClRh'], ['PtCl2(en)', 'C2H8Cl2N2Pt']] as const) {
      const sp = readSpecies(t)!;
      expect(sp && speciesFormula(sp), t).toBe(f);
      const g = sp.graph;
      g.atoms.forEach((a, i) => {
        if ((a.z !== 6 && a.z !== 7) || a.charge) return;
        const bonds = g.bonds.filter((b) => b.a === i || b.b === i).reduce((s, b) => s + (b.order === 1.5 ? 1.5 : b.order), 0);
        expect(bonds + (a.hCount ?? 0), `${t} atom ${i}`).toBeLessThanOrEqual(a.z === 6 ? 4 : 3);
      });
      const mol = RDKit.get_mol(speciesSmiles(sp));
      expect(mol?.is_valid?.() ?? !!mol, t).toBe(true);
      mol?.delete();
    }
  });
  it('reads simple formulas whose bonds are worked out from the hydrogens', () => {
    for (const [t, smi] of [['CH2CH2', 'C=C'], ['HCCH', 'C#C'], ['C2H4', 'C=C'], ['C2H2', 'C#C'], ['CH2CHCH3', 'C=CC'], ['CH3NO2', 'C[N+](=O)[O-]'],
      ['PhNO2', 'O=[N+]([O-])c1ccccc1'], ['OEt2', 'CCOCC'], ['PBu3', 'CCCCP(CCCC)CCCC']] as const) {
      expect(engineSmiles(t), t).toBe(canonical(smi));
    }
    // groups and parts of molecules still aren't molecules on their own
    for (const t of ['CH2', 'CH', 'OH', 'CH3', 'NO2', 'CO2H', 'CF3', 'CHO']) expect(readSpecies(t), t).toBeNull();
  });
  it('bonds groups written before an atom to that atom (Me2SO is DMSO, Me2CO acetone, not their isomers)', () => {
    for (const [t, smi] of [['Me2SO', 'CS(C)=O'], ['Me2CO', 'CC(C)=O'], ['Me2O', 'COC'], ['Me3N', 'CN(C)C'], ['Me2NEt', 'CCN(C)C'],
      ['Me2SiCl2', 'C[Si](C)(Cl)Cl'], ['(i-Pr)2NEt', 'CCN(C(C)C)C(C)C'], ['Me2NCHO', 'CN(C)C=O'], ['Ph2CO', 'O=C(c1ccccc1)c1ccccc1'],
      ['Me3COH', 'CC(C)(C)O'], ['(CH3)2CO', 'CC(C)=O'], ['Cl2CO', 'O=C(Cl)Cl'], ['F3CCF3', 'FC(F)(F)C(F)(F)F'], ['Et2Zn', 'CC[Zn]CC'],
      // one group before the atom, or none, reads as before
      ['MeOtBu', 'COC(C)(C)C'], ['BrCH2CH2Br', 'BrCCBr'], ['Me2S', 'CSC']] as const) {
      expect(engineSmiles(t), t).toBe(canonical(smi));
    }
  });
  it('reads a group or atom set to Chemical as the radical or atom it stands for', () => {
    const read = (t: string) => readSpecies(t, { fragments: true })!;
    for (const [t, name, f] of [['OH', 'hydroxyl radical', 'HO'], ['CH3', 'methyl radical', 'CH3'], ['Me', 'methyl radical', 'CH3'], ['NO2', 'nitrogen dioxide', 'NO2'],
      ['CO2H', 'carboxyl radical', 'CHO2'], ['CN', 'cyano radical', 'CN'], ['Ph', 'phenyl radical', 'C6H5'], ['Cl', 'chlorine atom', 'Cl'], ['OTBS', 'OTBS radical', 'C6H15OSi']] as const) {
      expect(read(t)?.name, t).toBe(name);
      expect(speciesFormula(read(t)), t).toBe(f);
    }
    expect(read('OH').kind).toBe('radical');
    // whole molecules read the same way, and text still isn't chemistry
    expect(speciesFormula(read('H2O'))).toBe('H2O');
    expect(read('OH−').name).toBe('hydroxide');
    expect(read('Ar').name).toBe('argon');
    for (const t of ['Step 2', 'R', 'R1', 'X', 'NMR', 'rt', '85%']) expect(readSpecies(t, { fragments: true }), t).toBeNull();
  });
  it('reads salts written as one formula', () => {
    expect(speciesSmiles(readSpecies('NaBF4')!)).toBe('[Na+].F[B-](F)(F)F');
    expect(speciesFormula(readSpecies('Cs2CO3')!)).toBe('CCs2O3');
    expect(speciesFormula(readSpecies('K3PO4')!)).toBe('K3O4P');
    expect(speciesFormula(readSpecies('Mg(OTf)2')!)).toBe('C2F6MgO6S2');
    expect(speciesFormula(readSpecies('AgSbF6')!)).toBe('AgF6Sb');
    expect(speciesFormula(readSpecies('NBu4PF6')!)).toBe('C16H36F6NP');
    expect(speciesSmiles(readSpecies('NH4Cl')!)).toBe('[NH4+].[Cl-]');
    expect(speciesSmiles(readSpecies('LiCl')!)).toBe('[Li+].[Cl-]');
    expect(speciesFormula(readSpecies('BF3·OEt2')!)).toBe('C4H10BF3O');
  });
  it('leaves ordinary captions, groups and look-alike words as text', () => {
    for (const t of ['Step 2', 'rt, 12 h', '12 h', '1a', '2', '(±)-3', 'A', 'Ph', 'Me', 'Boc', 'OMe', 'OTBS', 'NHBoc', 'CO2Me', 'CF3', 'CHO', 'COOH',
      'PhD', 'TS1', 'TS', 'SN2', 'NMR', 'HPLC', 'IC50', 'Yes', 'No', 'OFF', 'Ar', 'R', 'R1', 'X', 'rt', 'hν', 'Δ', 'reflux', 'quant.', '85%', 'Scheme 1', 'Table S1',
      'BF4 and PF6', 'BF4\nPF6', 'Cl2 (g)']) {
      expect(readSpecies(t), JSON.stringify(t)).toBeNull();
    }
  });
});

describe('counting text boxes with a drawing', () => {
  it('adds each one as its own molecule', () => {
    const doc = new Doc();
    doc.edit('n', () => { doc.addAtom(0, 0, 7, { charge: 1 }); });
    const n = [...doc.atoms.keys()];
    const bf4 = readSpecies('BF4−')!;
    const { molblock, map } = toMolfile(doc, n, '', { species: [{ graph: bf4.graph, x: 30, y: 0 }] });
    expect(map.filter((m) => m === -1).length).toBe(5);
    const mol = RDKit.get_mol(molblock);
    expect(mol.get_smiles()).toBe(canonical('[NH4+].F[B-](F)(F)F'));
    mol.delete();
  });
  it('keeps a radical or a free carbene as one', () => {
    expect(engineSmiles('TEMPO')).toBe(canonical('CC1(C)CCCC(C)(C)N1[O]'));
    expect(engineSmiles('IMes')).toBe(canonical('[C]1N(c2c(C)cc(C)cc2C)C=CN1c1c(C)cc(C)cc1C'));
  });
});

const text = (doc: Doc, t: string, x = 100, y = 100, extra = {}) => doc.edit('t', () => doc.addCaption({ x, y, runs: textRuns(t), justify: 'left', ...extra }));

describe('text boxes in a drawing', () => {
  it('reads a free text box as chemistry, and leaves the text above and below arrows as text', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const r = doc.edit('arrow', () => doc.addArrow({ tail: { x: 100, y: 200 }, head: { x: 160, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }));
    doc.edit('t', () => setSideText(doc, m, r, 'above', 'DMAP'));
    doc.edit('t', () => setSideText(doc, m, doc.arrows.get(r.id)!, 'below', 'CH2Cl2'));
    const free = text(doc, 'DMAP', 300, 40);
    const above = [...doc.captions.values()].find((c) => c.id !== free.id && c.runs.map((x) => x.text).join('') === 'DMAP')!;
    expect(captionSpecies(doc, free, m)?.name).toBe('4-(dimethylamino)pyridine');
    expect(captionReading(doc, above, m)).toMatchObject({ species: null, why: 'arrow' });
    // set to Chemical by hand, it counts
    doc.edit('c', () => doc.updateCaption(above.id, { chem: true }));
    expect(captionSpecies(doc, doc.captions.get(above.id)!, m)?.name).toBe('4-(dimethylamino)pyridine');
    // and a free one set to Plain text doesn't
    doc.edit('c', () => doc.updateCaption(free.id, { chem: false }));
    expect(captionReading(doc, doc.captions.get(free.id)!, m)).toMatchObject({ species: null, why: 'plain' });
  });
  // Laptop bench 2026-11-03 (cd-recheck-414-text-reagent-smiles): Me2SO typed over the arrow and
  // Me2CO under it were left out of Copy Reaction as SMILES ("Conditions written as text are left
  // out"), and on a step opened from a file they weren't counted at all until Clean Up Reaction
  it('reads text typed over and under a step\'s arrow as its reagents, also on a step opened from a file', () => {
    const doc = new Doc();
    const at = (smi: string, x: number) => {
      const mol = RDKit.get_mol(smi);
      mol.set_new_coords();
      const mb = mol.get_molblock();
      mol.delete();
      let ids: number[] = [];
      doc.edit('Paste', () => { ids = addMolfile(doc, mb, 0, 0); });
      const xs = ids.map((id) => doc.atoms.get(id)!.x), ys = ids.map((id) => doc.atoms.get(id)!.y);
      doc.edit('Move', () => doc.moveAtoms(ids, x - Math.min(...xs), 200 - (Math.min(...ys) + Math.max(...ys)) / 2));
      return Math.max(...xs) - Math.min(...xs);
    };
    const w = at('CC(=O)c1ccccc1', 0);
    doc.edit('arrow', () => doc.addArrow({ tail: { x: w + 20, y: 200 }, head: { x: w + 100, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }));
    at('CC(O)c1ccccc1', w + 120);
    // saved and opened again: the step's roles are stored with its arrow
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([...back.arrows.values()][0].step).toBeTruthy();
    // then the reagents typed just over and under the arrow
    const over = text(back, 'Me2SO', w + 45, 195), under = text(back, 'Me2CO', w + 45, 212);
    const m = plainMeasure(back);
    const [step] = reactionSteps(back, schemeItems(back, m));
    expect(step.roles.above).toContain('c' + over.id);
    expect(step.roles.below).toContain('c' + under.id);
    // text over an arrow stays text in the drawing's own formula, but is the step's reagent
    expect(captionSpecies(back, over, m)).toBeNull();
    const smiles = (c: typeof over) => {
      const species = placeSpecies(back, [c], m, true);
      const mol = RDKit.get_mol(toMolfile(back, new Set(), '', { species }).molblock);
      const smi = mol.get_smiles();
      mol.delete();
      return smi;
    };
    expect(smiles(over)).toBe(canonical('CS(C)=O'));
    expect(smiles(under)).toBe(canonical('CC(C)=O'));
    // conditions that aren't a compound, and text set to Plain, stay conditions
    const temp = text(back, '0 °C', w + 45, 224);
    expect(reagentSpecies(back, temp, m)).toBeNull();
    back.edit('c', () => back.updateCaption(over.id, { chem: false }));
    expect(reagentSpecies(back, back.captions.get(over.id)!, m)).toBeNull();
  });
  it('leaves text tied to a structure and ordinary captions alone', () => {
    const doc = new Doc();
    const a = doc.edit('a', () => doc.addAtom(0, 0, 6));
    const tied = text(doc, 'C6H6', 0, 20, { attach: { atoms: [a.id], side: 'below', gap: 4, shift: 0, role: 'descriptors' } });
    const step = text(doc, 'Step 2', 0, 60);
    expect(captionReading(doc, tied)).toMatchObject({ species: null, why: 'tied' });
    expect(captionReading(doc, step)).toMatchObject({ species: null, why: 'unread' });
    expect(captionChemWarning(doc, step)).toBeNull();
  });
  it('flags a listed ion written with a charge of the other sign, without reading it as that ion', () => {
    const doc = new Doc();
    const cases = [['BF4+', 'BF₄', 'an anion (tetrafluoroborate)'], ['[BF4]+', 'BF₄', 'an anion (tetrafluoroborate)'], ['PF6+', 'PF₆', 'an anion (hexafluorophosphate)'],
      ['OTf+', 'OTf', 'an anion (triflate'], ['OAc+', 'OAc', 'an anion (acetate)'], ['TFA+', 'TFA', 'an anion (trifluoroacetate)'], ['SO4+', 'SO₄', 'an anion (sulfate)'],
      ['SO4 2+', 'SO₄', 'an anion (sulfate)'], ['NO3+', 'NO₃', 'an anion (nitrate)'], ['NH4−', 'NH₄', 'a cation (ammonium)']] as const;
    cases.forEach(([t, shown, what], k) => {
      const c = text(doc, t, 100 + 100 * k);
      expect(captionSpecies(doc, c), t).toBeNull();
      expect(captionChemWarning(doc, c), t).toContain(`“${shown}” is listed as ${what}`);
      expect(captionChemWarning(doc, c), t).toContain('check the charge');
    });
    // the right sign, or a sign for a name listed both ways, is no warning
    for (const [t, x] of [['BF4−', 1200], ['NO2+', 1300], ['NH4+', 1400]] as const) expect(captionChemWarning(doc, text(doc, t, x)), t).toBeNull();
  });
  it('shows formulas in warnings with real subscripts', () => {
    const doc = new Doc();
    expect(captionChemWarning(doc, text(doc, 'SO4'))).toMatch(/^Invalid valence: “SO₄” has no charge written/);
  });
  it('flags a counterion without its charge, and text set to Chemical that cannot be read', () => {
    const doc = new Doc();
    const bf4 = text(doc, 'BF4');
    expect(captionChemWarning(doc, bf4)).toMatch(/Invalid valence.*tetrafluoroborate carries a − charge/i);
    const ok = text(doc, 'BF4−', 200);
    expect(captionChemWarning(doc, ok)).toBeNull();
    const odd = text(doc, 'Step 2', 300, 100, { chem: true });
    expect(captionChemWarning(doc, odd)).toMatch(/can't be read as chemistry/);
  });
  it('reads a group typed on its own as chemistry once it is set to Chemical', () => {
    const doc = new Doc();
    const oh = text(doc, 'OH');
    expect(captionSpecies(doc, oh)).toBeNull();
    doc.edit('c', () => doc.updateCaption(oh.id, { chem: true }));
    const c = doc.captions.get(oh.id)!;
    expect(captionSpecies(doc, c)?.name).toBe('hydroxyl radical');
    expect(captionChemWarning(doc, c)).toBeNull();
    // counted as the radical, with its unpaired electron
    const { molblock } = toMolfile(doc, [], '', { species: allSpecies(doc) });
    const mol = RDKit.get_mol(molblock);
    expect(mol.get_smiles()).toBe(canonical('[OH]'));
    mol.delete();
  });
  it('counts an ion grouped with a structure as one salt', async () => {
    const doc = new Doc();
    const n = doc.edit('n', () => doc.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' }));
    const bf4 = text(doc, 'BF4−', 30, 0);
    expect(groupedIons(doc, [n.id])).toEqual([]);
    doc.edit('g', () => { doc.updateAtom(n.id, { grp: 1 }); doc.updateCaption(bf4.id, { grp: 1 }); });
    const ions = groupedIons(doc, [n.id]);
    expect(ions.map((c) => c.id)).toEqual([bf4.id]);
    const sp = allSpecies(doc).map((p) => p);
    const { molblock } = toMolfile(doc, [n.id], '', { species: sp });
    const mol = RDKit.get_mol(molblock);
    expect(mol.get_smiles()).toBe(canonical('C[N+](C)(C)C.F[B-](F)(F)F'));
    mol.delete();
  });
  it('counts a drawn counterion grouped with a charged structure as one salt (issue #646)', () => {
    const doc = new Doc();
    const { n, c, br, me } = doc.edit('salt', () => {
      const n = doc.addAtom(0, 0, 7, { charge: 1 });
      const c = doc.addAtom(15, 0, 6);
      doc.addBond(n.id, c.id, 1);
      const br = doc.addAtom(-30, 0, 35, { charge: -1 });
      const me = doc.addAtom(100, 0, 6); // a neutral methane in the same group stays on its own
      return { n, c, br, me };
    });
    const cation = doc.fragmentOf(n.id);
    expect(groupedIonFragments(doc, cation)).toEqual([]);
    doc.edit('g', () => { for (const id of [n.id, c.id, br.id, me.id]) doc.updateAtom(id, { grp: 1 }); });
    expect(groupedIonFragments(doc, cation).map((f) => [...f])).toEqual([[br.id]]);
    // a neutral structure never pulls ions in
    expect(groupedIonFragments(doc, doc.fragmentOf(me.id))).toEqual([]);
    const { molblock } = toMolfile(doc, [...cation, br.id], '');
    const mol = RDKit.get_mol(molblock);
    expect(mol.get_smiles()).toBe(canonical('C[NH3+].[Br-]'));
    mol.delete();
  });
  it('keeps the choice of Chemical or Plain text in CDXML, and marks chemistry for ChemDraw', () => {
    const doc = new Doc();
    text(doc, 'BF4−', 0, 0);
    text(doc, 'DMAP', 100, 0, { chem: false });
    text(doc, 'Step 2', 200, 0, { chem: true });
    text(doc, 'rt, 12 h', 300, 0);
    const xml = writeCdxml(doc, { name: 't' });
    expect((xml.match(/InterpretChemically="yes"/g) ?? []).length).toBe(1);
    const back = readCdxml(xml).doc;
    const by = (t: string) => [...back.captions.values()].find((c) => c.runs.map((r) => r.text).join('') === t)!;
    expect(by('BF4−').chem).toBeUndefined();
    expect(by('DMAP').chem).toBe(false);
    expect(by('Step 2').chem).toBe(true);
    expect(by('rt, 12 h').chem).toBeUndefined();
  });
});

describe('text boxes after a ChemDraw save', () => {
  // ChemDraw 25 turns text it interprets into lone labels on saving: BF4- as a nickname with the
  // charge on one F of its inner fragment, DMAP as an Unspecified label of D, M, A and P
  const saved = `<?xml version="1.0" encoding="UTF-8" ?><CDXML CreationProgram="ChemDraw 25.0.2.14" BondLength="14.40"><page id="1">`
    + `<fragment id="10"><n id="11" p="112.36 395.87" NodeType="Fragment" NeedsClean="yes"><fragment id="12">`
    + `<n id="13" p="141.14 399.46" Element="5" NumHydrogens="0"/><n id="14" p="128.71 406.63" Element="9" NumHydrogens="0"/>`
    + `<n id="15" p="153.57 406.63" Element="9" NumHydrogens="0"/><n id="16" p="141.14 385.11" Element="9" NumHydrogens="0"/>`
    + `<n id="17" p="114.36 395.87" Element="9" NumHydrogens="0" Charge="-1"/><b id="18" B="13" E="14"/><b id="19" B="13" E="15"/><b id="20" B="13" E="16"/></fragment>`
    + `<t id="21" p="109.03 399.77" BoundingBox="109.03 391.43 128.48 401.97" LabelJustification="Left"><s font="3" size="10" color="0" face="96">BF4-</s></t></n></fragment>`
    + `<fragment id="30"><n id="31" p="253.80 395.87" Warning="An atom in this label has an invalid valence." NodeType="Unspecified" NeedsClean="yes"><fragment id="32">`
    + `<n id="33" p="235.91 392.28" Element="1" Isotope="2"/><n id="34" p="248.34 399.46" NodeType="GenericNickname" GenericNickname="M"/></fragment>`
    + `<t id="35" p="250.19 399.77" BoundingBox="250.19 391.43 279.08 399.77"><s font="3" size="10" color="0" face="96">DMAP</s></t></n></fragment>`
    + `</page></CDXML>`;

  it('reads them back as text boxes read as chemistry, with no false valence warnings', () => {
    const doc = readCdxml(saved).doc;
    expect(doc.atoms.size).toBe(0);
    const caps = [...doc.captions.values()];
    expect(caps.map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['BF4-', 'DMAP']);
    for (const c of caps) expect(captionSpecies(doc, c)).toBeTruthy();
  });

  it('takes a label\'s charge from its inner fragment when the label has none of its own', () => {
    const bonded = saved.replace('<fragment id="10"><n id="11"', '<fragment id="10"><n id="9" p="90 395.87" Element="6"/><b id="8" B="9" E="11"/><n id="11"');
    const a = [...readCdxml(bonded).doc.atoms.values()].find((x) => x.label);
    expect(a?.charge).toBe(-1);
  });
});
