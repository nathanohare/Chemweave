// @vitest-environment jsdom
//
// Coordinators #2338: labels typed as formulas that were read as another structure with no warning. The chemistry engine
// (RDKit) compares each with a SMILES written out by hand from what the formula says (no source needed: a group has the
// atoms its formula writes).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeCdxml } from '../src/io/cdxml-write';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { ionCharge, readSpecies, speciesFormula } from '../src/chem/species';
import { addFileNicknames, addNicknames, removeNickname } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label with its charge beside it, with `bonds` methyls on it. */
function label(text: string, charge = 0, bonds = 1) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, id, 1);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const read = (text: string, charge = 0, bonds = 1) => { const d = label(text, charge, bonds); return { smiles: engine(d.doc), warnings: atomWarnings(d.doc, d.atom) }; };
/** The label, with its charge if one is given, on a methyl, or on its own, is this structure, with no warning. */
const joined = (text: string, smiles: string, charge = 0) => expect(read(text, charge), text).toEqual({ smiles: canon(smiles), warnings: [] });
const alone = (text: string, smiles: string, charge = 0) => expect(read(text, charge, 0), text).toEqual({ smiles: canon(smiles), warnings: [] });
const formula = (text: string) => { const s = readSpecies(text); return s ? speciesFormula(s) : null; };
const tip = (text: string, charge = 0) => { const { doc, atom } = label(text, charge, 0); return labelTip(text, labelTipBonds(doc, atom), undefined, undefined, charge)?.formula ?? null; };
/** Expand Label, as the editor does it. */
function expanded(text: string, charge = 0, bonds = 0): string | null {
  const d = label(text, charge, bonds), mb = RDKit.get_mol(expandSmiles(d.doc, d.id, oneBondSmiles(d.doc, d.atom)!)).get_molblock();
  d.doc.edit('Expand Label', () => { expandWithMolblock(d.doc, d.id, mb); });
  return engine(d.doc);
}

describe('A phosphine oxide or sulfoxide typed with its O or S first', () => {
  it('has a double bond to it, not a hydroxide', () => {
    alone('OPCl3', 'O=P(Cl)(Cl)Cl');
    alone('OP(OMe)3', 'O=P(OC)(OC)OC');
    alone('OP(NMe2)3', 'O=P(N(C)C)(N(C)C)N(C)C');
    alone('OPMe3', 'O=P(C)(C)C');
    alone('SPPh3', 'S=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    alone('OSMe2', 'O=S(C)C');
    alone('OSCl2', 'O=S(Cl)Cl');
    alone('SePPh3', '[Se]=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    alone('OAsPh3', 'O=[As](c1ccccc1)(c1ccccc1)c1ccccc1');
  });
  it('has the formula of its text in the tooltip and is drawn out so', () => {
    // (no source needed: phosphoryl chloride's atoms and bonds are those its label writes, P=O and three P–Cl)
    expect(['OPCl3', 'SP(OMe)3', 'OSMe2'].map((x) => tip(x))).toEqual(['Cl3OP', 'C3H9O3PS', 'C2H6OS']);
    expect(expanded('OPCl3')).toBe(canon('O=P(Cl)(Cl)Cl'));
  });
  it('keeps it on aluminum, whose bond it gives', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const al = doc.addAtom(0, 0, 13).id;
      for (const [x, y] of [[-20, 0], [0, 20], [0, -20]]) doc.addBond(al, doc.addAtom(x, y, 17).id, 1);
      doc.addBond(al, doc.addAtom(20, 0, 6, { label: 'OPMe3' }).id, 1);
    });
    // (no source needed: trimethylphosphine oxide on the Al of AlCl3 by its O, as drawn above)
    expect(engine(doc)).toBe(canon('CP(C)(C)=[O+][Al-](Cl)(Cl)Cl'));
  });
  it('is still a group with a bond to make where the P has room for one', () => {
    joined('OPPh2', 'COP(c1ccccc1)c1ccccc1');
    joined('OPCl2', 'COP(Cl)Cl');
  });
});

describe('An alkyne typed as HCC', () => {
  it('has its triple bond', () => {
    alone('HCCPh', 'C#Cc1ccccc1');
    alone('HCCSiMe3', 'C#C[Si](C)(C)C');
    alone('HCCCO2Me', 'C#CC(=O)OC');
    alone('HCCCH2OH', 'C#CCO');
    // (a group whose name starts in small letters, or in brackets)
    alone('HCCtBu', 'C#CC(C)(C)C');
    alone('HCCiPr', 'C#CC(C)C');
    alone('HCCnBu', 'C#CCCCC');
    alone('HCCsBu', 'C#CC(C)CC');
    alone('HCC(Ph)', 'C#Cc1ccccc1');
    alone('HCC(SiMe3)', 'C#C[Si](C)(C)C');
    // (any group named with a small letter first, bare, in brackets or with its hyphen)
    alone('HCCcHx', 'C#CC1CCCCC1');
    alone('HCC(cHx)', 'C#CC1CCCCC1');
    alone('HCCpTol', 'C#Cc1ccc(C)cc1');
    alone('HCCn-Bu', 'C#CCCCC');
    alone('HCCs-Bu', 'C#CC(C)CC');
    alone('HCCallyl', 'C#CCC=C');
    joined('HCCCH2', 'CCC#C');
    joined('HCCCH2O', 'COCC#C');
    joined('HCC', 'CC#C');
  });
  it('is still the CH=C of a chain between two atoms', () => {
    // (no source needed: the label between two methyls, CH3–CH=C(Ph)–CH3, atom by atom)
    expect([read('HCCPh', 0, 2), read('HCCSiMe3', 0, 2)]).toEqual([{ smiles: canon('CC=C(C)c1ccccc1'), warnings: [] }, { smiles: canon('CC=C(C)[Si](C)(C)C'), warnings: [] }]);
  });
  it('is not read so with more groups than the triple bond leaves room for', () => {
    // (no source needed: one C carries the label's two phenyls, the other is filled up with hydrogens)
    expect(read('HCCPh2', 0, 0).smiles).toBe(canon('CC(c1ccccc1)c1ccccc1'));
  });
  it('is not taken for a ketene or a fluoride', () => {
    for (const x of ['HCCO', 'HCCF3', 'HCCH2', 'HCC(O)Me', 'HCC(Me)2', 'HCC(OH)']) expect(read(x, 0, 0).smiles ?? '', x).not.toContain('C#C');
  });
});

describe('An alkynyl or vinyl group written before a metal and its phosphines', () => {
  const pph3 = 'c1ccc(P(c2ccccc2)c2ccccc2)cc1';
  it('is on the metal, with each phosphine on the metal too', () => {
    alone('HC≡CPd(PPh3)2', `C#C[Pd].${pph3}.${pph3}`);
    alone('HCCPd(PPh3)2', `C#C[Pd].${pph3}.${pph3}`);
    joined('MeC≡CPd(PPh3)2', `CC#C[Pd]C.${pph3}.${pph3}`);
    joined('PhC≡CPt(PPh3)2', `C[Pt]C#Cc1ccccc1.${pph3}.${pph3}`);
    joined('PhC≡CAuPPh3', `C[Au]C#Cc1ccccc1.${pph3}`);
    alone('CH2=CHPd(PPh3)2', `C=C[Pd].${pph3}.${pph3}`);
  });
});

describe('A branched thiolate or acyl written from its far end', () => {
  it('is joined by its last atom', () => {
    joined('PhCH(Me)S', 'CSC(C)c1ccccc1');
    joined('PhCH(SMe)S', 'CSC(SC)c1ccccc1');
    joined('PhCMe2S', 'CSC(C)(C)c1ccccc1');
    joined('PhC(Me)2CO', 'CC(=O)C(C)(C)c1ccccc1');
    joined('PhCH(Me)CO', 'CC(=O)C(C)c1ccccc1');
    joined('PhCH(NH2)CO', 'CC(=O)C(N)c1ccccc1');
    joined('PhCH(Me)CS', 'CC(=S)C(C)c1ccccc1');
    joined('PhCH(OMe)Se', 'C[Se]C(OC)c1ccccc1');
  });
  it('is joined so with an ether, a thioether or an OH on its carbon', () => {
    joined('PhOCH(Me)CO', 'CC(=O)C(C)Oc1ccccc1');
    joined('MeSCH(Me)CO', 'CC(=O)C(C)SC');
    joined('HOCMe2CO', 'CC(=O)C(C)(C)O');
    joined('MeOCH(Me)S', 'CSC(C)OC');
  });
  it('has the formula of the group in the tooltip', () => {
    expect(['PhCH(Me)CO', 'PhCH(Me)S'].map((x) => tip(x))).toEqual(['C9H9O', 'C8H9S']);
  });
});

describe('A sulfinate written before its S(O)', () => {
  it('is an ester or mixed anhydride joined by the S, not a sulfone', () => {
    joined('MeOS(O)', 'COS(C)=O');
    joined('PhOS(O)', 'CS(=O)Oc1ccccc1');
    joined('AcOS(O)', 'CC(=O)OS(C)=O');
    joined('MeCO2S(O)', 'CC(=O)OS(C)=O');
    joined('MeOSe(O)', 'CO[Se](C)=O');
    // (a sulfonate's S, with two)
    joined('MeOS(O)2', 'COS(C)(=O)=O');
    joined('MeNHS(O)', 'CNS(C)=O');
  });
});

describe('A protonated base with a + beside it', () => {
  it('is its cation: DBU, DMAP and tri-tert-butylphosphine', () => {
    alone('DBUH', 'C1CCC2=[NH+]CCCN2CC1', 1);
    alone('DMAPH', 'CN(C)c1cc[nH+]cc1', 1);
    alone('PtBu3H', 'CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C', 1);
    expect(['[DBUH]Cl', 'DBUHBF4', '[HDMAP]Cl', '[PtBu3H]BF4'].map(formula)).toEqual(['C9H17ClN2', 'C9H17BF4N2', 'C7H11ClN2', 'C12H28BF4P']);
  });
  it('is its cation on its own with no charge typed too', () => {
    alone('DBUH', 'C1CCC2=[NH+]CCCN2CC1', 0);
    alone('HDMAP', 'CN(C)c1cc[nH+]cc1', 0);
    expect(['DBUH', 'DMAPH'].map((x) => ionCharge(label(x, 0, 0).atom))).toEqual([1, 1]);
  });
  it('is it in a ChemDraw file, as chloroauric acid is its two ions there', () => {
    const inside = (text: string): { atoms: number; charges: string[]; elements: string[] } => {
      const xml = writeCdxml(label(text, 0, 0).doc), nodes = (/<n [^>]*>\s*<fragment[\s\S]*?<\/fragment>/.exec(xml)?.[0].match(/<n [^>]*>/g) ?? []).slice(1).filter((x) => !x.includes('ExternalConnectionPoint'));
      return { atoms: nodes.length, charges: nodes.flatMap((x) => / Charge="(-?\d+)"/.exec(x)?.[1] ?? []).sort(), elements: [...new Set(nodes.map((x) => / Element="(\d+)"/.exec(x)?.[1] ?? '6'))].sort() };
    };
    // (no source needed: the atoms of the SMILES above, C9H17N2+ and C7H11N2+)
    expect(inside('DBUH')).toEqual({ atoms: 11, charges: ['1'], elements: ['6', '7'] });
    expect(inside('DMAPH')).toEqual({ atoms: 9, charges: ['1'], elements: ['6', '7'] });
    expect(inside('HAuCl4')).toEqual({ atoms: 6, charges: ['-1', '1'], elements: ['1', '17', '79'] });
  });
  it('is a cation only on its own, with no mass number or unpaired electron', () => {
    const bonded = label('DBUH', 0, 1);
    expect([ionCharge(bonded.atom, bonded.doc), ionCharge({ ...label('DBUH', 0, 0).atom, radical: 'doublet' }), ionCharge({ ...label('DMAPH', 0, 0).atom, isotope: 11 })]).toEqual([0, 0, 0]);
  });
  it('leaves a hydrogen bond at the O of methanol in a ChemDraw file', () => {
    for (const text of ['MeOH', 'EtOH', 'PhOH']) {
      const { doc, id } = label(text, 0, 0);
      const f = doc.edit('d', () => { const x = doc.addAtom(30, 0, 9).id; doc.updateBond(doc.addBond(x, id, 1)!.id, { display: 'hydrogen' }); return x; });
      expect(f).toBeGreaterThan(0);
      const xml = writeCdxml(doc), inner = /<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<\/fragment>/.exec(xml)![0];
      const point = /<n id="(\d+)"[^>]*NodeType="ExternalConnectionPoint"/.exec(inner)?.[1];
      const bond = [...inner.matchAll(/<b [^>]*B="(\d+)" E="(\d+)"/g)].find((m) => m[1] === point || m[2] === point)!, at = bond[1] === point ? bond[2] : bond[1];
      expect(inner.match(/<n [^>]*>/g)!.find((x) => x.startsWith(`<n id="${at}"`)), text).toContain('Element="8"');
    }
  });
  it('has a hydrogen bond at the letter it is drawn to, or at the N of an abbreviated cation, in a ChemDraw file', () => {
    // (no source needed: the element of the letter, and the atom with the +)
    for (const [text, beginAttach, element] of [['AgCl', 2, 17], ['AgCl', 0, 47], ['NH4Cl', 3, 17], ['DBUH', 0, 7], ['DMAPH', 4, 7]] as const) {
      const { doc, id } = label(text, 0, 0);
      doc.edit('d', () => { doc.addBond(id, doc.addAtom(30, 0, 9).id, 1, 'hydrogen', beginAttach ? { beginAttach } : {}); });
      const inner = /<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<\/fragment>/.exec(writeCdxml(doc))![0], point = /<n id="(\d+)"[^>]*NodeType="ExternalConnectionPoint"/.exec(inner)?.[1];
      const bond = [...inner.matchAll(/<b [^>]*B="(\d+)" E="(\d+)"/g)].find((m) => m[1] === point || m[2] === point)!, at = bond[1] === point ? bond[2] : bond[1];
      expect(inner.match(/<n [^>]*>/g)!.find((x) => x.startsWith(`<n id="${at}"`)), `${text} ${beginAttach}`).toContain(`Element="${element}"`);
    }
  });
  it('has it at the N or P with the + in a molfile, with its charge typed or beside it, and drawn out too', () => {
    // (no source needed: the element of the letter, and the atom with the +)
    for (const [text, charge, beginAttach, element, z] of [['DBUH', 0, 0, 'N', 7], ['DBUH+', 0, 4, 'N', 7], ['DBUH +', 0, 2, 'N', 7], ['[DBUH]+', 0, 3, 'N', 7], ['DBUH', 1, 0, 'N', 7], ['DMAPH', 1, 2, 'N', 7], ['PtBu3H+', 0, 5, 'P', 15], ['PtBu3H', 1, 5, 'P', 15], ['HPtBu3+', 0, 1, 'P', 15], ['HPtBu3', 1, 1, 'P', 15]] as const) {
      const { doc, id } = label(text, charge, 0);
      doc.edit('d', () => { doc.addBond(id, doc.addAtom(30, 0, 9).id, 1, 'hydrogen', beginAttach ? { beginAttach } : {}); });
      const lines = toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock.split('\n');
      const end = /^M {2}V30 \d+ 10 (\d+) /.exec(lines.find((l) => /^M {2}V30 \d+ 10 /.test(l))!)![1], atom = lines.find((l) => l.startsWith(`M  V30 ${end} `))!;
      const smiles = oneBondSmiles(doc, doc.atoms.get(id)!)!;
      expect(atom.split(' ')[4], text).toBe(element);
      expect(atom, text).toContain('CHG=1');
      expect(smiles, text).toMatch(/^\[(?:N|n|P)H\+\]/);
      const inner = /<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<\/fragment>/.exec(writeCdxml(doc))![0], point = /<n id="(\d+)"[^>]*NodeType="ExternalConnectionPoint"/.exec(inner)?.[1];
      const bond = [...inner.matchAll(/<b [^>]*B="(\d+)" E="(\d+)"/g)].find((m) => m[1] === point || m[2] === point)!, at = bond[1] === point ? bond[2] : bond[1];
      const node = inner.match(/<n [^>]*>/g)!.find((x) => x.startsWith(`<n id="${at}"`))!;
      expect(node, text).toContain(`Element="${z}"`);
    }
  });
  it('is a group of a person\'s own named DBUH, with a + beside it too', () => {
    // (no source needed: the group is the ethyl the test itself defines)
    addNicknames({ DBUH: 'CC' });
    try { const { doc } = label('DBUH', 1, 0); expect(writeCdxml(doc).match(/Element="7"/g)).toBeNull(); expect(toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock).not.toMatch(/ N /); } finally { removeNickname('DBUH'); }
  });
  it('is read in square brackets with its count before an anion', () => {
    expect(['[DBUH]2SO4', '[NBu4]2SO4'].map(formula)).toEqual(['C18H34N4O4S', 'C32H72N2O4S']);
    expect(readSpecies('(DBUH)4[AuCl1999]4')).toBeNull();
  });
  it('is not the listed reagent where a person has given its name to a group', () => {
    // (no source needed: the group is the phenyl the test itself defines)
    addNicknames({ DMP: 'c1ccccc1' });
    try { const { doc } = label('DMP', 0, 0); expect([engine(doc), writeCdxml(doc).includes('Element="53"')]).toEqual([canon('c1ccccc1'), false]); } finally { removeNickname('DMP'); }
  });
  it('is the listed reagent where only a file opened before had a group of that name', () => {
    // (Source: Dess-Martin periodinane, PubChem CID 159087: one iodine; the group is the phenyl the test itself defines)
    addFileNicknames({ DMP: 'c1ccccc1' });
    try { const { doc } = label('DMP', 0, 0); expect([toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock.includes(' I '), writeCdxml(doc).includes('Element="53"')]).toEqual([true, true]); } finally { removeNickname('DMP'); }
  });
  it('is the cation where only a file opened before had a group named DBUH', () => {
    // (no source needed: a fresh DBUH has its N with the +; the group is the ethyl the test itself defines)
    addFileNicknames({ DBUH: 'CC' });
    try {
      for (const [text, charge] of [['DBUH', 0], ['DBUH', 1], ['DBUH+', 0]] as const) {
        const { doc, id } = label(text, charge, 0);
        expect([toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock.includes(' N '), writeCdxml(doc).includes('Element="7"'), ionCharge(doc.atoms.get(id)!, doc)], text).toEqual([true, true, 1]);
      }
    } finally { removeNickname('DBUH'); }
  });
  it('is the group a person has named DBUH with its + typed, in a molfile, drawn out and in the tooltip as in a ChemDraw file', () => {
    // (no source needed: the group is the ethyl the test itself defines)
    addNicknames({ DBUH: 'CC' });
    try {
      for (const text of ['DBUH+', ' DBUH', 'DBUH⁺', 'DBUH +', '[DBUH]+']) {
        const { doc, id } = label(text, 0, 0), out = toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock;
        expect([out.includes(' N '), /Element="7"/.test(writeCdxml(doc)), oneBondSmiles(doc, doc.atoms.get(id)!)?.includes('N') ?? false, tip(text)?.includes('N') ?? false], text).toEqual([false, false, false, false]);
      }
    } finally { removeNickname('DBUH'); }
  });
  it('keeps its numbers on its own first atom where a hydrogen bond at its N is drawn out', () => {
    // (no source needed: the first atom of the DBU as it is listed is a carbon, and the bond is at its N)
    const { doc, id } = label('DBUH', 0, 0);
    doc.edit('d', () => { doc.addBond(id, doc.addAtom(30, 0, 9).id, 1, 'hydrogen', { beginAttach: 2 }); doc.updateAtom(id, { mapNo: 7 }); });
    const mb = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!)).get_molblock();
    doc.edit('Expand Label', () => { expandWithMolblock(doc, id, mb); });
    expect([...doc.atoms.values()].filter((x) => x.mapNo).map((x) => x.z)).toEqual([6]);
  });
  it('is the group a person has named HCC, not an alkyne', () => {
    addNicknames({ HCCx: 'C1CCCCC1' });
    try { expect(read('HCCxOMe', 0, 1).smiles).not.toContain('#'); } finally { removeNickname('HCCx'); }
    // (one that ends within a longer symbol is no name there: CM in HCCMe)
    addNicknames({ CM: 'CC' });
    try { alone('HCCMe', 'C#CC'); } finally { removeNickname('CM'); }
    addNicknames({ CCLink: 'OC' });
    try { expect(read('HCCLink', 0, 0).smiles ?? '').not.toContain('#'); } finally { removeNickname('CCLink'); }
  });
  it('has no more atoms in a salt or an adduct than any other label', () => {
    expect(readSpecies('NaCl·24(PPh4)24(BF4)24')).toBeNull();
    expect(readSpecies('CuSO4·5H2O')?.graph.atoms.length).toBe(11);
  });
  it('is still platinum with no charge', () => {
    expect(read('PtBu3H', 0, 0).smiles).toContain('Pt');
    expect(readSpecies('PtBu3H')?.expected).toBeUndefined();
  });
});

describe('A minus beside a hydroxide complex or an acid', () => {
  it('goes on the metal of a hydroxide complex, whose hydrogens stay', () => {
    // (Source: tetrahydroxozincate and hexahydroxostannate(IV) in Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 29 and 10)
    alone('Zn(OH)4', 'O[Zn-2](O)(O)O', -2);
    alone('Sn(OH)6', 'O[Sn-2](O)(O)(O)(O)O', -2);
    alone('Pb(OH)4', 'O[Pb-2](O)(O)O', -2);
    expect([expanded('Sn(OH)6', -2), expanded('Zn(OH)4', -2)]).toEqual([canon('O[Sn-2](O)(O)(O)(O)O'), canon('O[Zn-2](O)(O)O')]);
    expect([tip('Zn(OH)4', -2), tip('Ga(OH)4', -1), tip('Sn(OH)6', -2)]).toEqual(['H4O4Zn 2−', 'GaH4O4−', 'H6O6Sn 2−']);
  });
  it('goes on the oxygen or sulfur of the acid, not on carbon or a metal', () => {
    alone('CH2CS2H', 'CC(=S)[S-]', -1);
    alone('CH2COSH', 'CC(=O)[S-]', -1);
    alone('CH2SO2H', 'C[S-](=O)=O', -1);
    // (a hydroxy or thio acid's, not its alcohol's or thiol's: glycolic acid, pKa 3.83, and mercaptoacetic acid, 3.55: CRC Handbook, 97th ed., section 5)
    const own = (text: string) => read(text, -1, 0).smiles;
    expect([own('CH2(OH)CO2H'), own('HOCH2CO2H'), own('HSCH2CO2H'), own('C6H4(OH)CO2H')]).toEqual(['OCC(=O)[O-]', 'OCC(=O)[O-]', 'SCC(=O)[O-]', 'Oc1ccc(cc1)C(=O)[O-]'].map(canon));
    for (const x of ['HOCH2CO2H', 'CH2(NH2)CO2H', 'HSCH2CO2H', 'MeCO2H']) expect(read(x, -1, 0).warnings, x).toEqual([]);
    expect(read('CH2(OH)CO2H', -1).smiles).toBe(canon('COC(=O)C[O-]'));
    expect(expanded('CH2(OH)CO2H', -1, 1)).toBe(canon('COC(=O)C[O-]'));
    // (joined by its S, whose hydrogen is the bond's)
    for (const [x, smiles] of [['HSCH2CH2OH', 'CSCC[O-]'], ['HO2CCH2SH', 'CSCC(=O)[O-]']]) expect([read(x, -1), expanded(x, -1, 1)], x).toEqual([{ smiles: canon(smiles), warnings: [] }, canon(smiles)]);
    alone('Cu(CH2)3SO3', '[Cu]CCCS(=O)(=O)[O-]', -1);
    alone('Cu(CH2)3CS2H', '[Cu]CCCC(=S)[S-]', -1);
    joined('Cu(CH2)3SO3', 'C[Cu]CCCS(=O)(=O)[O-]', -1);
    expect([expanded('Cu(CH2)3SO3', -1, 1), expanded('Zn(OH)3', -1, 1)]).toEqual([read('Cu(CH2)3SO3', -1).smiles, read('Zn(OH)3', -1).smiles]);
  });
});

describe('A thiol between two atoms', () => {
  it('is flagged: its S has four bonds with its hydrogen', () => {
    for (const x of ['HSCH2CH2NH2', 'HSPh', 'HSCH2CH2SMe']) expect(read(x, 0, 2).warnings, x).toEqual([`S in “${x}” has 4 bonds (max 2)`]);
    expect(read('HSCH2CH2NH2', 0, 3).warnings).toEqual(['S in “HSCH2CH2NH2” has 5 bonds (max 2)']);
    joined('HSCH2CH2NH2', 'CSCCN');
  });
});
