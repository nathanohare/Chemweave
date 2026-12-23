// @vitest-environment jsdom
//
// Coordinators #1849, what was left of it: complexes with carbenes, isocyanides, porphyrins and binap, complex salts in square
// brackets, charges set apart by a space, aromatic circle off beside metals, and partial bonds in CML.
// Formulas are added up by hand from the parts named in the comments; structures are compared by the chemistry engine (RDKit).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, PARTIAL } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { labelTip } from '../src/chem/label-tip';
import { ligandBonding } from '../src/chem/ligand-bonding';
import { labelCharge } from '../src/label-charge';
import { circleRings, kekulize } from '../src/chem/aromatic';
import { readSpecies, speciesFormula, speciesSmiles } from '../src/chem/species';
import { readCmlFile, sceneToDoc, writeCmlFile } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); if (!m) return null; const out = m.get_smiles(); m.delete(); return out; };
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
function label(text: string) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const formula = (text: string) => { const s = readSpecies(text); return s && speciesFormula(s); };
const count = (text: string) => { const { doc, id } = label(text); return countElectrons(doc, id).map((c) => [c.oxidation, c.dn]); };
const open = (cml: string) => { const style = new Doc().style; return sceneToDoc(readCmlFile(cml)!, style, null, { fromFile: true }).doc; };
const unread = (text: string) => { const { doc, atom } = label(text); return atomWarnings(doc, atom).some((w) => w.includes("can't be read")); };

describe('a carbene or isocyanide complex in a text box', () => {
  // (IMes C21H24N2, IPr C27H36N2, tBuNC C5H9N, by hand from their structures; no source needed)
  it.each([['Pd(IMes)Cl2', 'C21H24Cl2N2Pd'], ['AuCl(IPr)', 'C27H36AuClN2'], ['Pd(CNtBu)2Cl2', 'C10H18Cl2N2Pd'], ['[Pd(CNtBu)2Cl2]', 'C10H18Cl2N2Pd'], ['Fe(CO)4(CNtBu)', 'C9H9FeNO4'], ['tBuNC', 'C5H9N']])('%s is %s', (text, f) => {
    expect(formula(text)).toBe(f);
    expect(canon(speciesSmiles(readSpecies(text)!))).not.toBeNull();
  });

  it('still leaves an open group and an ambiguous nitrile unread', () => {
    for (const text of ['NHBoc', 'OMe', 'PdCl2MeCN', 'Copy', 'Bipy', 'Cupy', 'Yphen']) expect(readSpecies(text), text).toBeNull();
  });
});

describe('ligands named in other ways', () => {
  it('reads binap in small letters as BINAP', () => {
    expect(engine(label('binap').doc)).toBe(engine(label('BINAP').doc));
    expect(engine(label('Pd(binap)Cl2').doc)).toBe(engine(label('Pd(BINAP)Cl2').doc));
    expect(count('Pd(binap)Cl2')).toEqual([[2, 8]]);
    expect(formula('binap')).toBe(formula('BINAP'));
    expect(ligandBonding('binap')).toEqual(ligandBonding('BINAP'));
  });

  it('reads (O2CCF3) as trifluoroacetate, not a chain through O–O', () => {
    expect(engine(label('Pd(O2CCF3)2').doc)).toBe(engine(label('Pd(TFA)2').doc));
    // (palladium(II) trifluoroacetate, by hand; no source needed)
    expect(formula('Pd(O2CCF3)2')).toBe('C4F6O4Pd');
  });

  it('reads H2salen, H2Pc and H2TPP with both their acid hydrogens', () => {
    // (salen's, phthalocyanine's and tetraphenylporphyrin's formulas, by hand from their structures; no source needed)
    expect(['H2salen', 'H2Pc', 'H2TPP'].map(formula)).toEqual(['C16H16N2O2', 'C32H18N8', 'C44H30N4']);
  });

  it('reads a porphyrin after a halide and a metal', () => {
    expect(engine(label('ClFe(TPP)').doc)).toBe(engine(label('Fe(TPP)Cl').doc));
    expect(formula('ClFe(TPP)')).toBe(formula('Fe(TPP)Cl'));
    // (iron(III): one X₂ dianion and one chloride)
    for (const text of ['ClFe(TPP)', 'ClFe(salen)']) expect(count(text), text).toEqual([[3, 5]]);
    expect(count('Cl2Ti(TPP)')).toEqual([[4, 0]]);
  });
});

describe('a complex salt in square brackets', () => {
  // (each formula added up by hand from the ions named; no source needed)
  it.each([['[Cu(MeCN)4]BF4', 'C8H12BCuF4N4'], ['[Co(NH3)6]Cl3', 'Cl3CoH18N6'], ['[Ru(bpy)3](PF6)2', 'C30H24F12N6P2Ru'], ['[Cp2Fe]PF6', 'C10H10F6FeP'], ['K2[PtCl4]', 'Cl4K2Pt'], ['(NH4)2[PtCl6]', 'Cl6H8N2Pt'], ['K3[Fe(CN)6]', 'C6FeK3N6'], ['[NBu4][PF6]', 'C16H36F6NP'], ['Na[BH4]', 'BH4Na'], ['[NH4]Cl', 'ClH4N'],
    ['(NBu4)[PF6]', 'C16H36F6NP'], ['(NH4)2[SO4]', 'H8N2O4S'], ['[NBu4][Au(CN)2]', 'C18H36AuN3'], ['[NH4]2[PtCl6]', 'Cl6H8N2Pt'], ['[(dppf)Pd(MeCN)2](BF4)2', 'C38H34B2F8FeN2P2Pd']])('%s is %s', (text, f) => {
    const s = readSpecies(text)!;
    expect([speciesFormula(s), s.charge]).toEqual([f, 0]);
    expect(canon(speciesSmiles(s))).not.toBeNull();
    expect(unread(text)).toBe(false);
  });

  it('has the charge that balances it on its metal', () => {
    // (tetrachloroplatinate(II) with two potassium ions, textbook)
    expect(engine(label('K2[PtCl4]').doc)).toBe(canon('[K+].[K+].Cl[Pt-2](Cl)(Cl)Cl'));
    expect(engine(label('[Co(NH3)6]Cl3').doc)).toBe(canon('[Co+3].N.N.N.N.N.N.[Cl-].[Cl-].[Cl-]'));
  });

  it('puts it on the metal, not on the iron of a dppf', () => {
    expect(readSpecies('[(dppf)Pd(MeCN)2](BF4)2')!.graph.atoms.filter((a) => a.z === 46 || a.z === 26).map((a) => [a.z, a.charge]).sort()).toEqual([[26, 2], [46, 2]]);
  });

  it('shows its formula when pointed at', () => {
    // (no source needed: added up from the ions, as above)
    expect(labelTip('[Cu(MeCN)4]BF4', [])?.formula).toBe('C8H12BCuF4N4');
  });

  it('leaves one that does not balance, or is no salt, unread', () => {
    for (const text of ['[Pd]Cl2', '[Pd(allyl)Cl]2', '[Cp*RhCl2]2', 'K[C]', '[N]Cl', '[Pt(NH3)4][PtCl4]', '(NBu4)2[Pt2Cl6]']) expect(readSpecies(text), text).toBeNull();
  });
});

describe('Electron Count of a typed complex', () => {
  it('counts a last ligand in small letters with no brackets', () => {
    expect(['Pd(OMe)2py', 'Pd(iPrS)2bpy', 'PdCl2dppe', 'FeCl2phen'].map(count)).toEqual([[[2, 8]], [[2, 8]], [[2, 8]], [[2, 6]]]);
    expect(count('Pd(OMe)2foo')).toEqual([[0, 10]]);
  });

  it('takes a charge set apart by a space', () => {
    // (hexacyanoferrate(III) and (II), tetrachloroplatinate(II), nonahydridorhenate(VII), textbook; a diperoxomolybdate is Mo(VI))
    expect(['Fe(CN)6 3-', 'Fe(CN)6 4−', 'PtCl4 2-', 'ReH9 2-', 'MoO2(O2)2 2-', 'Co(NH3)6 3+'].map(count)).toEqual([[[3, 5]], [[2, 6]], [[2, 8]], [[7, 0]], [[6, 0]], [[3, 6]]]);
    expect(['Fe(CN)6 3-', 'Cu 2+', 'NO3 -'].map(labelCharge)).toEqual([-3, 2, -1]);
  });

  it('counts the NCN alone on a metal as cyanamide', () => {
    expect(count('Zn(NCN)')).toEqual([[2, 10]]);
  });
});

describe('aromatic circle off on a sulfur ring bonded to metals', () => {
  it('gives the double bonds back to the carbons, not to sulfur', () => {
    // thieno[3,2-b]thiophene, S1 C2 C3 C3a S4 C5 C6 C6a, a gold on each sulfur by a plain line
    const doc = new Doc();
    doc.edit('d', () => {
      const at = ([[0, 0, 16], [0, 28, 6], [26, 36, 6], [42, 14, 6], [68, 6, 16], [68, -22, 6], [42, -30, 6], [26, -8, 6]] as const).map(([x, y, z]) => doc.addAtom(x, y, z).id);
      for (const [a, b, o] of [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 7, 2], [3, 4, 1], [4, 5, 1], [5, 6, 2], [6, 7, 1], [7, 0, 1]] as const) doc.addBond(at[a], at[b], o);
      doc.addBond(at[0], doc.addAtom(-25, -12, 79).id, 1);
      doc.addBond(at[4], doc.addAtom(93, 18, 79).id, 1);
    });
    const orders = () => [...doc.bonds.values()].map((b) => b.order), was = orders();
    doc.edit('on', () => circleRings(doc, []));
    expect(orders()).not.toEqual(was);
    doc.edit('off', () => kekulize(doc, []));
    const sulfur = new Set([...doc.atoms.values()].filter((a) => a.z === 16).map((a) => a.id));
    expect([...doc.bonds.values()].filter((b) => b.order === 2 && (sulfur.has(b.a1) || sulfur.has(b.a2)))).toEqual([]);
    expect(orders().filter((o) => o === 2)).toHaveLength(3);
  });
});

describe('partial bonds in a CML file', () => {
  const partials = (doc: Doc) => [...doc.bonds.values()].filter((b) => b.order === PARTIAL).map((b) => [doc.atoms.get(b.a1)!.z, doc.atoms.get(b.a2)!.z].sort((x, y) => x - y).join('-')).sort();
  it('are written, and are partial bonds when it is opened again', () => {
    // (a dihydrogen on iron, split: each H by a partial bond)
    const doc = new Doc();
    doc.edit('d', () => {
      const fe = doc.addAtom(0, 0, 26).id, h1 = doc.addAtom(30, 8, 1).id, h2 = doc.addAtom(30, -8, 1).id;
      doc.addBond(h1, h2, 1);
      doc.addBond(fe, h1, PARTIAL, 'dash');
      doc.addBond(fe, h2, PARTIAL, 'dash');
    });
    const { text, notes } = writeCmlFile(doc);
    expect(text.match(/order="partial01"/g)).toHaveLength(2);
    expect(notes.join(' ')).not.toMatch(/partial/);
    const back = open(text);
    expect(partials(back)).toEqual(['1-26', '1-26']);
    expect(engine(back)).toBe(engine(doc));
  });

  it('join the atoms they are drawn between when a hydrogen is drawn first', () => {
    // (formaldehyde with one hydrogen drawn, its O by a partial bond to palladium)
    const doc = new Doc();
    doc.edit('d', () => {
      const h = doc.addAtom(-20, 10, 1).id, c = doc.addAtom(0, 0, 6).id, pd = doc.addAtom(50, 10, 46).id, o = doc.addAtom(25, 0, 8).id;
      doc.addBond(h, c, 1); doc.addBond(c, o, 2); doc.addBond(o, pd, PARTIAL, 'dash');
    });
    expect(partials(open(writeCmlFile(doc).text))).toEqual(['8-46']);
  });

  it('leave the hydrogens of the atoms they join alone', () => {
    // (a methane beside a palladium, a partial bond from its C)
    const doc = new Doc();
    doc.edit('d', () => { doc.addBond(doc.addAtom(0, 0, 46).id, doc.addAtom(30, 0, 6).id, PARTIAL, 'dash'); });
    const back = open(writeCmlFile(doc).text);
    expect(partials(back)).toEqual(['6-46']);
    expect(engine(back)).toBe(engine(doc));
  });
});
