// @vitest-environment jsdom
//
// Coordinators #2157 and #2163: ions typed with their sign first, complexes in brackets saved to ChemDraw XML, phosphines and
// amines whose letters spell a metal, ammonium salts of gold and platinum, and charges after a complex with alkyls.
// Structures are compared by the chemistry engine (RDKit) with a SMILES written out by hand from the formula (no source needed).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { oneBondSmiles } from '../src/chem/expand';
import { labelGraph } from '../src/chem/labels';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { readScene, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile } from '../src/io/chem-formats';
import { sureCharges } from '../src/text/charge-digits';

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
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
function label(text: string, charge = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id; });
  return { doc, id };
}
/** The structure of a label typed alone, saved to a ChemDraw XML file and opened again, and its warnings. */
function reopened(text: string) {
  const doc = readCdxml(writeCdxml(label(text).doc)).doc;
  return { smiles: engine(doc), warnings: [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)) };
}

describe('an ion typed with a raised sign first or doubled, opened again from a ChemDraw XML file', () => {
  it('is the same ion', () => {
    // (textbook ions: sulfate, phosphate, carbonate, sulfite, hydrogen phosphate, uranyl and tetrachloroplatinate)
    const ions: [string, string][] = [
      ['SO4⁻²', '[O-]S(=O)(=O)[O-]'], ['SO4⁻⁻', '[O-]S(=O)(=O)[O-]'], ['PO4⁻³', '[O-]P(=O)([O-])[O-]'], ['CO3⁻²', '[O-]C(=O)[O-]'],
      ['SO3⁻⁻', '[O-]S(=O)[O-]'], ['HPO4⁻²', 'OP(=O)([O-])[O-]'], ['UO2⁺²', 'O=[U+2]=O'], ['[PtCl4]⁻2', 'Cl[Pt-2](Cl)(Cl)Cl'],
    ];
    for (const [text, smiles] of ions) expect(reopened(text), text).toEqual({ smiles: canon(smiles), warnings: [] });
  });
});

describe('a metal complex typed with its charge, opened again from a ChemDraw XML file', () => {
  // (hexacyanoferrate(II) and (III), dicyanoaurate(I): Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, chapters 21 and 22)
  const CN6 = (q: number) => `N#C[Fe${q}](C#N)(C#N)(C#N)(C#N)C#N`;
  it('is the same complex with a space or ^ before the charge, lowered digits or square brackets', () => {
    for (const [text, smiles] of [
      ['Fe(CN)6 4-', CN6(-4)], ['Fe(CN)6^4-', CN6(-4)], ['Fe(CN)6^3-', CN6(-3)], ['Fe(CN)₆4-', CN6(-4)], ['[Fe(CN)6]3-', CN6(-3)], ['[Fe(CN)6]⁴⁻', CN6(-4)], ['[Au(CN)2]-', 'N#C[Au-]C#N'],
    ] as const) expect(reopened(text), text).toEqual({ smiles: canon(smiles), warnings: [] });
  });
  it('has its ligands joined to the metal when it is drawn out, its charge beside the label', () => {
    // (ammonia and water give the metal their lone pairs: Housecroft and Sharpe, chapter 7)
    for (const [text, q, metal, ligand, n] of [['[Co(NH3)6]', 3, 'Co', '[NH3]', 6], ['[Fe(H2O)6]', 2, 'Fe', '[OH2]', 6], ['[Cu(NH3)4]', 2, 'Cu', '[NH3]', 4]] as const) {
      const { doc, id } = label(text, q);
      expect(canon(oneBondSmiles(doc, doc.atoms.get(id)!) ?? ''), text).toBe(canon(`[${metal}+${q}]${`(<-${ligand})`.repeat(n - 1)}<-${ligand}`));
    }
  });
  it('keeps every ligand on the metal where one has carbon, and stays a label where the waters can\'t be joined', () => {
    // (no source needed: ammonia, acetonitrile and carbon monoxide bonded by their lone pairs, cyanide by an ordinary bond, written out from the formulas)
    for (const [text, q, smiles] of [['[Fe(CN)5(NH3)]', -3, 'N#C[Fe-3](C#N)(C#N)(C#N)(C#N)<-[NH3]'], ['[Cu(MeCN)4]', 1, '[Cu+](<-N#CC)(<-N#CC)(<-N#CC)<-N#CC'], ['[Fe(CO)4]', -2, '[Fe-2](<-[C-]#[O+])(<-[C-]#[O+])(<-[C-]#[O+])<-[C-]#[O+]']] as const) {
      const { doc, id } = label(text, q);
      expect(canon(oneBondSmiles(doc, doc.atoms.get(id)!) ?? ''), text).toBe(canon(smiles));
    }
    const { doc, id } = label('[Al(H2O)6]', 3);
    expect(oneBondSmiles(doc, doc.atoms.get(id)!)).toBeNull();
  });
  it('is read the same with its charge beside the label', () => {
    for (const [text, q] of [['[Co(NH3)6]', 3], ['[Fe(H2O)6]', 2], ['[Fe(CN)6]', -3]] as const) {
      const signs = `${Math.abs(q)}${q > 0 ? '+' : '-'}`;
      expect(engine(label(text, q).doc), text).toBe(engine(label(text + signs).doc));
    }
  });
});

describe('phosphines and amines whose letters spell platinum and nickel', () => {
  const counted = (text: string) => { const { doc, id } = label(text); return countElectrons(doc, id); };
  it('are no complexes, with an H before them, brackets round a group or another group on them', () => {
    for (const text of ['H[PtBu2(Me)]', 'H[PtBu2Cl]', 'H[PtBu2(CF3)]', 'H[NiPr2Me]', '[PtBu2(Me)]', '[NiPr2Et]', '[NiBu2Et]', '[NiPr2Ph]', '[NiPr2(Et)]', '[PtBu2Cl]', '[NiPr2Cl]', '[PtBu2Me]', '[PtBu2(i-Pr)]', '[PtBu2(n-Bu)]', '[PtBu(Me)2]', '[PtBu2(Me)]·H2O']) expect(counted(text), text).toEqual([]);
    // (a complex of nickel with two phosphines, and one of platinum with four alkyls, still are)
    for (const text of ['[NiBu2(PPh3)2]', '[PtBu2Me2]']) expect(counted(text).flatMap((c) => c.ligands).length, text).toBe(2);
    // (with a charge it may be the metal's, platinum(II) with three ligands and 14 electrons)
    expect(counted('[PtBu2Cl]-').map((c) => [c.oxidation, c.electrons])).toEqual([[2, 14]]);
  });
  it('are read as their nitrogen or phosphorus in round brackets', () => {
    // (N,N-diisopropylethylamine's nitrogen, and the phosphorus of di-tert-butylmethylphosphine on palladium)
    expect(labelGraph('(NiPr2Et)', 0)?.atoms[0].z).toBe(7);
    for (const text of ['Pd(PtBu2(Me))2Cl2', 'Pd(PtBu2Cl)2Cl2', 'Pd(PtBu2(CF3))2Cl2', 'Pd(PtBu2(Cl))2Cl2', 'Pd(PtBu2(i-Pr))2Cl2', 'Pd(PtBu2Bn)2Cl2']) expect(labelGraph(text, 0)?.atoms.filter((a) => a.z === 15 || a.z === 78).map((a) => a.z), text).toEqual([15, 15]);
    // (chlorodiisopropylamine on palladium)
    expect(labelGraph('Pd(NiPr2Cl)2Cl2', 0)?.atoms.filter((a) => a.z === 7 || a.z === 28).map((a) => a.z)).toEqual([7, 7]);
  });
  it('give palladium their lone pair, however the groups on the phosphorus are written', () => {
    // (palladium(II) with two phosphines and two chlorides, 16 electrons, as PdCl2(PPh3)2: Hartwig, Organotransition Metal Chemistry, 2010, chapter 1; the phosphide PtBu2 and the amide NiPr2 share an electron)
    for (const l of ['PtBu2Me', 'PtBu2(Me)', 'PtBu2Cl', 'PtBu2(Cl)', 'PtBu2(CF3)', 'PtBu2(i-Pr)', 'PtBu2Bn', 'PtBuMe2', 'PtBu(Me)2', 'NiPr2Et', 'NiPr2Cl']) expect(counted(`Pd(${l})2Cl2`).map((c) => [c.oxidation, c.electrons]), l).toEqual([[2, 16]]);
    for (const l of ['PtBu2', 'NiPr2']) expect(counted(`Pd(${l})2`).map((c) => c.oxidation), l).toEqual([2]);
  });
});

describe('tetrabutylammonium written (n-Bu)4N before a complex', () => {
  it('is a counterion, the metal with its electron count', () => {
    // (gold(III) is d8 and platinum(II) too, each square planar with 16 electrons: Housecroft and Sharpe, chapter 22)
    for (const [text, oxidation] of [['(n-Bu)4N[AuCl4]', 3], ['[(n-Bu)4N][AuCl4]', 3], ['((n-Bu)4N)2[PtCl4]', 2], ['[(Bu)4N]2[PtCl4]', 2]] as const) {
      const { doc, id } = label(text);
      expect(countElectrons(doc, id).map((c) => [c.oxidation, c.dn, c.electrons]), text).toEqual([[oxidation, 8, 16]]);
    }
  });
});

describe('the charge after a complex with alkyls and aryls', () => {
  const raised = (text: string) => [...sureCharges(text)].map((i) => text[i]).join('');
  it('is raised with a methyl and a phenyl on the metal, each in brackets or not', () => {
    for (const text of ['[Pt(Me)(Ph)Cl2]2-', '[PtMePhCl2]2-', '[PtCl2MePh]2-', '[PtMe2Cl2]2-']) expect(raised(text), text).toBe('2-');
  });
  it('stays as typed where the groups are on a ligand and the 2 may count a dimer', () => {
    // (dimethyl sulfoxide and triphenylphosphine oxide, two chlorides that can bridge)
    for (const text of ['[PtCl2(S(O)Me2)]2-', '[PtCl2(P(O)Ph3)]2-', '[PtCl2(P(Ph)3)]2-', '[PtCl2(NHMe2)]2-', '[PtCl2Me2PhP]2-', '[PtCl2Me2AsMe]2-']) expect(raised(text), text).toBe('');
  });
});

describe('a complex ion with neutral ligands saved to a file', () => {
  // (no source needed: ammonia, water, acetonitrile and carbon monoxide bonded by their lone pairs, one bond from each to the metal)
  const IONS = [['[Co(NH3)6]', 3, 6], ['[Fe(H2O)6]', 2, 6], ['[Cu(MeCN)4]', 1, 4], ['[Fe(CO)4]', -2, 4], ['[Ru(bpy)3]', 2, 6]] as const;
  const typed = (text: string, q: number, beside: boolean) => (beside ? label(text, q) : label(`${text}${Math.abs(q) > 1 ? Math.abs(q) : ''}${q > 0 ? '+' : '-'}`)).doc;
  /** The coordination bonds of a molfile. */
  const coordination = (text: string) => (text.match(/^M {2}V30 \d+ 9 \d+ \d+/gm) ?? []).length;
  it('has them bonded to the metal, with the charge typed in the label or beside it', () => {
    for (const [text, q, n] of IONS) for (const beside of [true, false]) {
      const doc = typed(text, q, beside);
      expect(coordination(writeMolFile(doc).text), `${text} ${beside}`).toBe(n);
      expect((writeCdxml(doc).match(/Order="dative"/g) ?? []).length, `${text} ${beside}`).toBe(n);
      // (CML has a single bond for each)
      const metal = readScene('cml', writeCmlFile(doc).text)!.mols[0];
      expect(metal.bonds.filter((b) => b.a === 0 || b.b === 0).length, `${text} ${beside}`).toBe(n);
    }
  });
  it('is the label again when the file is opened', () => {
    for (const [text, q] of IONS) for (const beside of [true, false]) {
      const doc = typed(text, q, beside), want = [...doc.atoms.values()].map((a) => [a.label, a.charge || 0]);
      for (const [format, write] of [['mol', writeMolFile], ['mrv', writeMrvFile], ['ket', writeKetFile]] as const) {
        const back = readScene(format, write(doc).text)!;
        expect(back.mols.flatMap((m) => m.atoms).map((a) => [a.sym, a.charge ?? 0]), `${format} ${text} ${beside}`).toEqual(want);
      }
    }
  });
  it('is the label too in a file from before the bonds were written', () => {
    const file = writeMolFile(label('[Co(NH3)6]', 3).doc).text;
    const old = file.replace(/^M {2}V30 \d+ 9 .*\n/gm, '').replace(/^M {2}V30 (?:BEGIN|END) BOND\n/gm, '').replace(/COUNTS 7 6/, 'COUNTS 7 0');
    expect(coordination(old)).toBe(0);
    expect(readScene('mol', old)!.mols.flatMap((m) => m.atoms).map((a) => [a.sym, a.charge ?? 0])).toEqual([['[Co(NH3)6]', 3]]);
  });
});
