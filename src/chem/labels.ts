// Atom labels: reading label text ("OMe", "CO2Et", "NHBoc"), choosing which way it runs
// (OH vs HO, CH3 vs H3C), and turning it into atoms for the chemistry engine.

import { maxOf, minOf } from '../io/min-max';
import { trimEndChars } from '../text/space-runs';
import { chargeAsUsual, chargeDigitAt, isDiazoAnion, numberFirst, oneAtomsCharge, plainSigns, raisedCharge, severalAtoms, signLast } from './typed-charge';
import { strangeMetalSalt } from './metal-charges';
import { hLabel, labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { boxInk, inkCut, inPolygon, passParam, rectsOverlap, type Rect, type Vec } from '../geom';
import { arialWidth } from '../text-metrics';
import { lobesOn, type LobeRoom } from './lobe-room';
import { lineOffsets } from './double-bond-side';
import { ringsThroughBond } from './rings-through-bond';
import type { Atom, Doc } from '../model';
import { bondEndHalf, doubleBondGap } from '../style';
import { arylPlaces, borateSalt, plainSalt, respelled, respelledGroup } from './label-respell';
import { amineInIon, chargedMetalFormula, alkaliLast as porphyrinSalt, GROUP_13, ownName, AMINE_FIRST, PLATINUM_HYDRIDE, BRACKETED_GROUP, NICKELATE, nickelBeside, GROUP_LIKE, CYANAMIDES, SYMBOLS, boxedLabel, elementNumber, groupNumber, hasImplicitH, holdsMetal, implicitHydrogens, isMetal, isPhosphine, leadingMetal, loosePhosphinite, metalFormula, lewisAdduct, isLewisAdduct, isImido, hypervalentAnionMax, lowestValence, maxValence, metalBondRoom, negativeChargeSite, bracketedComplex, valenceOfBonds, tertiaryGroup, tablePosition, NITRIDO_METALS, porphyrinAt, CARBOXYLATE, CHAIN_END, besideOxides } from './elements';
import { LIGANDS } from './ligands';
import { HIGHEST_STATE, metalCompound } from './metal-oxides';
import { lacksCharge, paddlewheelHalves, BONDED_PAIRS, raisedCount, twoCompounds } from './loose-ligands';
import { isOniumSalt, leadingOnium } from './onium';
import { labelIsotopeAtom, labelMarksGoTo } from './label-own-marks';
import { rNumberDigits, rNumberPrefs } from './r-numbers';
import { anyMarks, readMark, withMark } from './label-marks';
import { dimerUnit, manyAmmines } from '../text/charge-digits';
import { notAfter } from '../regex-behind';
import { pushAll } from '../io/min-max';
import { netCharge } from '../label-charge';

/** The signs that write a bond in a label, and its order. */
const BOND_SIGNS: Record<string, number> = { '=': 2, '#': 3, '≡': 3 };

/**
 * Abbreviations, each written as SMILES whose first atom is the one bonded to the structure.
 * A subset of ChemDraw's 156 defaults (User Guide pp. 83–84) plus common protecting groups.
 */
// (a table with no prototype, so label text such as "constructor" or "toString" is no nickname)
export const NICKNAMES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  Me: 'C', Et: 'CC', Pr: 'CCC', 'n-Pr': 'CCC', nPr: 'CCC', 'i-Pr': 'C(C)C', iPr: 'C(C)C', Bu: 'CCCC', 'n-Bu': 'CCCC', nBu: 'CCCC',
  'i-Bu': 'CC(C)C', iBu: 'CC(C)C', 's-Bu': 'C(C)CC', sBu: 'C(C)CC', 't-Bu': 'C(C)(C)C', tBu: 'C(C)(C)C',
  Ph: 'c1ccccc1', C6H5: 'c1ccccc1', C6F5: 'c1c(F)c(F)c(F)c(F)c1F', C6D5: 'c1c([2H])c([2H])c([2H])c([2H])c1[2H]', C6H11: 'C1CCCCC1', C6D11: 'C1([2H])C([2H])([2H])C([2H])([2H])C([2H])([2H])C([2H])([2H])C1([2H])[2H]', Bn: 'Cc1ccccc1', Bz: 'C(=O)c1ccccc1', Ac: 'C(C)=O', Piv: 'C(=O)C(C)(C)C', Pv: 'C(=O)C(C)(C)C',
  Boc: 'C(=O)OC(C)(C)C', Cbz: 'C(=O)OCc1ccccc1', Fmoc: 'C(=O)OCC1c2ccccc2-c2ccccc21', Troc: 'C(=O)OCC(Cl)(Cl)Cl',
  Alloc: 'C(=O)OCC=C', Allyl: 'CC=C', Ts: 'S(=O)(=O)c1ccc(C)cc1', Tos: 'S(=O)(=O)c1ccc(C)cc1', Ms: 'S(=O)(=O)C',
  Tf: 'S(=O)(=O)C(F)(F)F', MTPA: 'C(=O)C(OC)(C(F)(F)F)c1ccccc1', Ns: 'S(=O)(=O)c1ccc(cc1)[N+](=O)[O-]', TMS: '[Si](C)(C)C', TES: '[Si](CC)(CC)CC',
  TBS: '[Si](C)(C)C(C)(C)C', TBDMS: '[Si](C)(C)C(C)(C)C', TIPS: '[Si](C(C)C)(C(C)C)C(C)C',
  TBDPS: '[Si](c1ccccc1)(c1ccccc1)C(C)(C)C', PMB: 'Cc1ccc(OC)cc1', MPM: 'Cc1ccc(OC)cc1', MOM: 'COC', MEM: 'COCCOC',
  SEM: 'COCC[Si](C)(C)C', THP: 'C1CCCCO1', Tr: 'C(c1ccccc1)(c1ccccc1)c1ccccc1', Trt: 'C(c1ccccc1)(c1ccccc1)c1ccccc1',
  MDP: 'c1ccc2OCOc2c1', '3,4-MDP': 'c1ccc2OCOc2c1', '(3,4)-MDP': 'c1ccc2OCOc2c1',
  Cy: 'C1CCCCC1', cHx: 'C1CCCCC1', TMP: 'N1C(C)(C)CCCC1(C)C', cHex: 'C1CCCCC1', 'c-Hex': 'C1CCCCC1', cPent: 'C1CCCC1', 'c-Pent': 'C1CCCC1', cBu: 'C1CCC1', 'c-Bu': 'C1CCC1', cPr: 'C1CC1', 'c-Pr': 'C1CC1', Mes: 'c1c(C)cc(C)cc1C', Tol: 'c1ccc(C)cc1', 'p-Tol': 'c1ccc(C)cc1', pTol: 'c1ccc(C)cc1', Np: 'c1cccc2ccccc12',
  Ar: '*', Het: '*', HetAr: '*', CN: 'C#N', NO2: '[N+](=O)[O-]', CF3: 'C(F)(F)F', CCl3: 'C(Cl)(Cl)Cl', N3: 'N=[N+]=[N-]',
  CO2H: 'C(=O)O', COOH: 'C(=O)O', CO2Me: 'C(=O)OC', CO2Et: 'C(=O)OCC', CO2tBu: 'C(=O)OC(C)(C)C', CO2Bn: 'C(=O)OCc1ccccc1',
  CO2R: 'C(=O)O*', CHO: 'C=O', COMe: 'C(C)=O', OAc: 'OC(C)=O', OTf: 'OS(=O)(=O)C(F)(F)F', SO2Ph: 'S(=O)(=O)c1ccccc1',
  SO2Me: 'S(=O)(=O)C', Bpin: 'B1OC(C)(C)C(C)(C)O1', BPin: 'B1OC(C)(C)C(C)(C)O1', Cp: 'C1C=CC=C1',
  // solvents and ligands, bonded through the atom a metal would hold
  'η2-C2H4': 'C=C', 'κN-HCN': 'N#C', 'κN-C5H11N': '[NH]1CCCCC1', 'κN-C4H9N': '[NH]1CCCC1', THF: 'O1CCCC1', DMF: 'O=CN(C)C', DMSO: 'O=S(C)C', Et2O: 'O(CC)CC', DME: 'O(C)CCOC', MeCN: 'N#CC', NCMe: 'N#CC', NCEt: 'N#CCC', MeNC: '[C-]#[N+]C', EtNC: '[C-]#[N+]CC', iPrNC: '[C-]#[N+]C(C)C', nBuNC: '[C-]#[N+]CCCC', PhNC: '[C-]#[N+]c1ccccc1', BnNC: '[C-]#[N+]Cc1ccccc1', MesNC: '[C-]#[N+]c1c(C)cc(C)cc1C', NCBn: 'N#CCc1ccccc1', NCiPr: 'N#CC(C)C', NCtBu: 'N#CC(C)(C)C', NCCD3: 'N#CC([2H])([2H])[2H]', PhCN: 'N#Cc1ccccc1',
  HMPA: 'O=P(N(C)C)(N(C)C)N(C)C',
  'o-Tol': 'c1ccccc1C', 'm-Tol': 'c1cccc(C)c1', oTol: 'c1ccccc1C', mTol: 'c1cccc(C)c1',
  // phosphines (P first; the second P of a chelating one is left free)
  PPh3: 'P(c1ccccc1)(c1ccccc1)c1ccccc1', PCy3: 'P(C1CCCCC1)(C1CCCCC1)C1CCCCC1', PMe3: 'P(C)(C)C', PEt3: 'P(CC)(CC)CC',
  PtBu3: 'P(C(C)(C)C)(C(C)(C)C)C(C)(C)C', PnBu3: 'P(CCCC)(CCCC)CCCC',
  dppm: 'P(c1ccccc1)(c1ccccc1)CP(c1ccccc1)c1ccccc1', dppe: 'P(c1ccccc1)(c1ccccc1)CCP(c1ccccc1)c1ccccc1',
  dppp: 'P(c1ccccc1)(c1ccccc1)CCCP(c1ccccc1)c1ccccc1', dppb: 'P(c1ccccc1)(c1ccccc1)CCCCP(c1ccccc1)c1ccccc1',
  BINAP: 'P(c1ccccc1)(c1ccccc1)c1ccc2ccccc2c1-c1c(P(c3ccccc3)c3ccccc3)ccc2ccccc12',
  binap: 'P(c1ccccc1)(c1ccccc1)c1ccc2ccccc2c1-c1c(P(c3ccccc3)c3ccccc3)ccc2ccccc12',
  Xantphos: 'P(c1ccccc1)(c1ccccc1)c1cccc2c1Oc1c(P(c3ccccc3)c3ccccc3)cccc1C2(C)C',
  XPhos: 'P(C1CCCCC1)(C1CCCCC1)c1ccccc1-c1c(C(C)C)cc(C(C)C)cc1C(C)C', SPhos: 'P(C1CCCCC1)(C1CCCCC1)c1ccccc1-c1c(OC)cccc1OC',
  RuPhos: 'P(C1CCCCC1)(C1CCCCC1)c1ccccc1-c1c(OC(C)C)cccc1OC(C)C', JohnPhos: 'P(C(C)(C)C)(C(C)(C)C)c1ccccc1-c1ccccc1',
  DavePhos: 'P(C1CCCCC1)(C1CCCCC1)c1ccccc1-c1ccccc1N(C)C',
  // nitrogen and carbon donors (N-heterocyclic carbenes bonded through the carbene carbon)
  py: 'N1=CC=CC=C1', bpy: 'N1=CC=CC=C1C1=CC=CC=N1', bipy: 'N1=CC=CC=C1C1=CC=CC=N1', phen: 'N1=CC=CC2=C1C1=NC=CC=C1C=C2',
  tmeda: 'N(C)(C)CCN(C)C', TMEDA: 'N(C)(C)CCN(C)C', en: 'NCCN',
  IMes: '[C]1N(c2c(C)cc(C)cc2C)C=CN1c1c(C)cc(C)cc1C', SIMes: '[C]1N(c2c(C)cc(C)cc2C)CCN1c1c(C)cc(C)cc1C',
  IPr: '[C]1N(c2c(C(C)C)cccc2C(C)C)C=CN1c1c(C(C)C)cccc1C(C)C', SIPr: '[C]1N(c2c(C(C)C)cccc2C(C)C)CCN1c1c(C(C)C)cccc1C(C)C',
  // π ligands and anionic ones
  'Cp*': 'C1(C)C(C)=C(C)C(C)=C1C', C5Me5: 'C1(C)C(C)=C(C)C(C)=C1C', Ind: 'C1C=Cc2ccccc12', COD: 'C1=CCCC=CCC1', 'η2-C2D4': 'C([2H])([2H])=C([2H])[2H]', 'η2-C2F4': 'FC(F)=C(F)F', NBD: 'C1=CC2C=CC1C2',
  dba: 'O=C(C=Cc1ccccc1)C=Cc1ccccc1', 'p-cymene': 'c1cc(C(C)C)ccc1C', C6Me6: 'c1(C)c(C)c(C)c(C)c(C)c1C', 'η6-benzene': 'c1ccccc1', 'η6-toluene': 'c1ccccc1C', 'η6-mesitylene': 'c1c(C)cc(C)cc1C', 'η6-hexamethylbenzene': 'c1(C)c(C)c(C)c(C)c(C)c1C',
  acac: 'OC(C)=CC(C)=O', hfac: 'OC(C(F)(F)F)=CC(C(F)(F)F)=O', OPiv: 'OC(=O)C(C)(C)C', TFA: 'OC(=O)C(F)(F)F', OTFA: 'OC(=O)C(F)(F)F',
  // groups on phosphorus in the Ligand Library's drawings (P(3,5-Xyl)2 on Xyl-BINAP, PAd2, P(DTBM)2)
  Ad: 'C12CC3CC(CC(C3)C1)C2', '3,5-Xyl': 'c1cc(C)cc(C)c1', DTBM: 'c1cc(C(C)(C)C)c(OC)c(C(C)(C)C)c1',
  '2-Fur': 'c1ccco1', PMP: 'c1ccc(OC)cc1',
  // vinyl, naphthyl and cyclopentadienyl written as formulas, as C6H5 is: their hydrogens are too few for
  // a chain (naphthyl joined at C1, as Np is; #1503)
  C2H3: 'C=C', C10H7: 'c1cccc2ccccc12', C5H5: 'C1C=CC=C1',
  // isocyanate and isothiocyanate, N=C=X (IUPAC Gold Book, "isocyanates")
  NCO: 'N=C=O', NCS: 'N=C=S',
});

/**
 * Ligands that give the metal a lone pair or a π-bond (L-type): their bond to a metal takes no
 * hydrogen off them, so PPh₃, COD and THF keep every hydrogen they have as free molecules.
 */
const L_LIGANDS: Set<string> = new Set(['CO', 'OC', 'THF', 'DMF', 'DMSO', 'Et2O', 'DME', 'MeCN', 'NCMe', 'NCEt', 'NCiPr', 'NCtBu', 'NCCD3', 'NCBn', 'HMPA', 'PhCN', 'PPh3', 'PCy3', 'PMe3', 'PEt3', 'PtBu3', 'PnBu3',
  'dppm', 'dppe', 'dppp', 'dppb', 'BINAP', 'binap', 'Xantphos', 'XPhos', 'SPhos', 'RuPhos', 'JohnPhos', 'DavePhos', 'py', 'bpy', 'bipy',
  'phen', 'tmeda', 'TMEDA', 'en', 'IMes', 'SIMes', 'IPr', 'SIPr', 'COD', 'NBD', 'η2-C2H4', 'η2-C2D4', 'η2-C2F4', 'κN-HCN', 'κN-C5H11N', 'κN-C4H9N', 'dba', 'p-cymene', 'C6Me6', 'η6-benzene', 'η6-toluene', 'η6-mesitylene', 'η6-hexamethylbenzene']);
// and the Ligand Library's neutral ligands (dppf, dtbbpy, IPr*, 18-crown-6)
for (const lig of LIGANDS) if (!lig.x) for (const a of lig.abbr) L_LIGANDS.add(a);
// and those written with the two acid hydrogens they would give up (H2salen, H2TPP)
for (const lig of LIGANDS) if (lig.x === 2 && !lig.hapto) for (const a of lig.abbr) if (/^H2/.test(a)) L_LIGANDS.add(a);
/** The L-type ligand labels (whole molecules when written on their own). */
export const L_LIGAND_NAMES = L_LIGANDS;

/** An isocyanide's name as the Ligand Library and ISOCYANIDES write it. */
const ISOCYANIDE_NAME = /^(?:[omp]-)?[A-Za-z]+NC$/;
/** The common isocyanides beside the Ligand Library's tBuNC and CyNC, a ligand's name in a metal's label: PdCl2(MeNC)2. */
const ISOCYANIDES: Record<string, string> = {
  'o-TolNC': '[C-]#[N+]c1ccccc1C', 'm-TolNC': '[C-]#[N+]c1cccc(C)c1', 'p-TolNC': '[C-]#[N+]c1ccc(C)cc1',
  MeNC: '[C-]#[N+]C', EtNC: '[C-]#[N+]CC', PrNC: '[C-]#[N+]CCC', nPrNC: '[C-]#[N+]CCC', iPrNC: '[C-]#[N+]C(C)C', BuNC: '[C-]#[N+]CCCC', nBuNC: '[C-]#[N+]CCCC', iBuNC: '[C-]#[N+]CC(C)C',
  sBuNC: '[C-]#[N+]C(C)CC', PhNC: '[C-]#[N+]c1ccccc1', BnNC: '[C-]#[N+]Cc1ccccc1', TolNC: '[C-]#[N+]c1ccc(C)cc1', XylNC: '[C-]#[N+]c1c(C)cccc1C', MesNC: '[C-]#[N+]c1c(C)cc(C)cc1C', AdNC: '[C-]#[N+]C12CC3CC(CC(C3)C1)C2',
};
const ISOCYANIDE_NAMES: ReadonlySet<string> = new Set(Object.keys(ISOCYANIDES));

/**
 * Does this label, bonded to a metal, give it a lone pair or π-bond rather than share an
 * electron (PPh3, NH3, OH2, NEt3, COD: yes; Cl, OMe, Me, OAc, Cp: no)? Written formulas give
 * a lone pair when their first atom already has a normal valence, its lowest or above, without
 * the bond, counting `others`, the label's bonds to atoms that aren't metals (dppf's PPh2 on its
 * Cp ring: yes; SO2Me and P(O)Ph2, short of S(VI) and P(V): no).
 */
export function labelDonates(label: string, others = 0, graph?: MiniGraph | null): boolean {
  // (`graph`: what the label stands for when that isn't read from its text, a contracted label's own group)
  // (not a CO with a bond to another atom: an acyl, M–C(=O)–R, its C sharing an electron with the
  // metal; outside review of PR #1232)
  if (!graph && L_LIGANDS.has(label) && !(others && isCarbonylLabel(label))) return true;
  // (an isocyanide however it is written, MeNC, H3CNC, Me3SiNC, CNPh, as tBuNC and CyNC from the
  // Ligand Library: its terminal C gives the metal its lone pair, an L ligand)
  if (!graph && isocyanideLabel(label)) return true;
  if (!graph && noPairWithBond(label, 1)) return false;
  // (nor has an adduct, BF3(THF): its boron holds the donor's pair)
  if (!graph && !NICKNAMES[label] && isLewisAdduct(label)) return false;
  // (a salt written as one label, PhONa: by its anion's O or S, else, as NaOAc, it has none to give)
  // (nor an alkoxide's or thiolate's label with an acid's − at its other end, OCH2CO2− or OCO2−: its O shares an electron)
  if (!graph && !others && acidAtFarEnd(label)) return false;
  // (nor a diazo compound's anion, EtO2CCN2−, whose carbon shares the electrons of its line: diazoOnMetal)
  if (!graph && isDiazoAnion(label)) return false;
  const salt = graph ? null : saltAnionAt(label);
  if (salt !== null) return salt >= 0 && !others;
  if (!graph && /^\(?(?:Li|Na|K|Rb|Cs)[2-9]/.test(label) && !NICKNAMES[label]) return false;
  // (a phosphine with one or two tert-butyls, PtBu2Et or PtBu2(Me), whose first letters spell platinum)
  if (!graph && !others && (tertiaryGroup(label) || (/Pt-?Bu/.test(label) && isPhosphine(label)))) return true;
  const g = graph ?? labelHeadGraph(label, others);
  const head = g?.atoms[0];
  if (!g || !head || head.dummy) return false;
  // (a carbocation, CCl2F+, has no pair to give)
  if (head.z === 6 && head.charge > 0) return false;
  const low = lowestValence(head.z, head.charge);
  if (low === undefined) return false;
  const orders = g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order);
  // (PO3H2, read alone as P(=O)2, is a phosphonate's P with its bond: no lone pair)
  if (head.z === 15 && orders.filter((o) => o === 2).length > 1) return false;
  const used = valenceOfBonds(orders, head.z) + (head.hCount ?? 0) + others;
  // (and has no room left up to its next normal valence, as an unlabelled atom's bond is counted
  // (metalBondRoom): a sulfonyl's S(=O)2R (5, room to S(VI)) and a phosphoryl's P(=O)R2 (4, room to
  // P(V)) share an electron, X ligands like an unlabelled one, so Ts, Ms, SO2Me and P(O)(OMe)2 on a
  // metal keep no phantom hydrogen; a sulfoxide's S(=O)R2 (4, S(IV)) and SO2 still give a pair;
  // outside review of PR #1232)
  return used >= low && metalBondRoom(head.z, used, head.charge) === 0;
}

/** Whether a label starts with an O, S or Se that has a bond to give and ends with a carboxylate's −: OCH2CO2−, OC6H4CO2−, OCO2−. */
export const acidAtFarEnd = (label: string): boolean => label.length <= 80 && /^(?:O|S|Se)(?=[A-Z(])(?!O|C?[-−⁻]|CO[-−⁻]).*(?:CO2|COO|CS2)[-−⁻]$/.test(label);

/**
 * A label's graph read from the atom it joins a metal by (labelDonates, the electron count): as
 * written, or, for a label written with its joining atom last, read from there once bonded
 * (H2NCH2CH2 and HOCH2 from their C, H3CO from its O). Read on its own such a label's first atom is
 * another one (the N, the O, the C) and a later atom is left short of bonds, so the label is a group
 * joined at that end, and the atom that end reads first is the one that gives a pair or shares an
 * electron (coordinators #795, from #1233). `others`: the label's bonds to atoms that aren't metals.
 */
export function labelHeadGraph(label: string, others = 0): MiniGraph | null {
  // (an acyl's CO written the other way round, OC: joined by its C all the same)
  if (others && label === 'OC') return labelHeadGraph('CO', others);
  // (an N2 or O2 label with a bond to another atom too, the diazenido M–N2–R, is the N–N or O–O group
  // that bond is on, never N≡N or O=O, which would count four bonds on its N and give a pair)
  if (others > 0 && diatomicOrder(label)) return labelGraph(label, others + 1);
  if (!others && acidAtFarEnd(label)) return labelGraph(label, 1);
  const g = labelGraph(label, 0);
  if (!g) return g;
  const joined = labelGraph(label, others + 1), alone = buildLabel(label, 0);
  const a0 = g.atoms[0], j0 = joined?.atoms[0];
  // (another first atom: another element, other hydrogens, or as for MeO(CH2)2O, read alone from its
  // ether O and joined from its far O, another number of bonds)
  const deg = (x: MiniGraph, k: number) => x.bonds.filter((b) => b.a === k || b.b === k).length;
  return joined && a0 && j0 && (a0.z !== j0.z || (a0.hCount ?? 0) !== (j0.hCount ?? 0) || deg(g, 0) !== deg(joined, 0)) && shortLater(g, alone.written ?? (g.atoms.some((x) => ALKALI.has(SYMBOLS[x.z])) ? undefined : alone.salt)) ? joined : g;
}

/**
 * Is the label an isocyanide, R–N≡C, written with its C last (MeNC, H3CNC, C2H5NC, Me3SiNC, PhNC)
 * or first (CNMe, CNPh): an N then a C with nothing on it, and one whole alkyl, aryl or silyl group R
 * on the N's other side (not CH2NC, an isocyanomethyl group joined by its CH2; not Me2NC or Et3NC,
 * with two or three groups on the N; not MeHNC, whose N has a hydrogen; not CNCN, whose R is a cyano group)? Its terminal C gives
 * a metal its lone pair (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed.,
 * section 4.1: isocyanides, CNR, are L ligands like CO).
 */
export function isocyanideLabel(label: string): boolean {
  return isocyanideR(label) !== null || (/^CN.{2,60}(?:NC|\(NC\))$/.test(label) && isocyanideGraph(label) !== null);
}

/** A label that starts and ends with (NC), as (NC)2C=C(NC)2: written outward both ways, so each is a nitrile. */
const mirroredNC = (label: string): boolean => /^\(NC\).*\(NC\)\d?$/.test(label);

/** The R of an isocyanide label (isocyanideLabel), or null. */
function isocyanideR(label: string): string | null {
  // (an R too big to read, Me((CH2)2001), is none)
  try { return isocyanideRead(label); } catch (e) { if (e instanceof TooBig) return null; throw e; }
}

function isocyanideRead(label: string): string | null {
  // (a label that starts with an (NC), (NC)CH2CH2(NC), is written from that end: nitriles all round)
  if (mirroredNC(label)) return null;
  // (nor an (NC) on a carbon that a metal has, CuCH2(NC): not read, so it is flagged)
  if (/^(?:Li|Na|K|Mg|Zn|Cu)CH2\(NC\)$/.test(label)) return null;
  const last = /^(.+)NC$/.exec(label) ?? /^(.+)\(NC\)$/.exec(label);
  const m = last ?? /^CN(.+)$/.exec(label);
  // (its R in brackets of its own, (CH3CH2)NC, as without them)
  const r = m && /^\([^()]*\)$/.test(m[1]) ? m[1].slice(1, -1) : m?.[1];
  // (several in brackets on one atom, C(NC)(NC)(NC), are no isocyanide of one R; each would be read again for the next)
  if (r?.endsWith('(NC)')) return null;
  // (nor CN over and over, whose R would start with an isocyanide again and again)
  if (r && (last ? /(?:NC){2}$/ : /^(?:CN){2}/).test(r)) return null;
  // (no charge: a + or −, or a - that isn't a prefix's, the p- of p-Tol or the t- of t-Bu)
  if (!r || /[+−]|-(?![A-Za-z])|^H\d*$/.test(r)) return null;
  // (one R: the token next to the N not counted, as the Me2 of Me2NC or the Et3 of Et3NC are; the
  // hydrogens of C2H5 are that C's own)
  const toks = tokenize(r);
  const next = last ? toks[toks.length - 1] : toks[0];
  // (nor a run of CH2, CH3(CH2)4NC)
  if (!next || (next.text !== 'H' && next.count > 1 && (last || next.kind !== 'el') && !/\(CH2\)\d{1,3}$/.test(r))) return null;
  // (a hydrogen of the N's own, after a whole abbreviation or a group in brackets, MeHNC, or right after the N, CNHMe: an amine)
  const before = toks[toks.length - 2];
  if (next.text === 'H' && next.count <= 1 && (!last || before?.kind === 'nick' || before?.text === 'H' || before?.text === ')')) return null;
  // (two groups on the N, PhMeNC or Ph(Me)NC, are an amine's)
  const parts = last ? groupItems(toks) : null;
  if (parts && parts.length > 1 && parts.every((it) => !isBond(it) && ('group' in it || it.tok.kind === 'nick') && terminal(it))) return null;
  if (isocyanideHolds(r)) return r;
  // (a chain written from its far end, CH3CH2NC: from the C on the N, CH2CH3)
  const back = parts ? acylBefore(parts)?.map(itemText).join('') : undefined;
  return back && back !== r && isocyanideHolds(back) ? back : null;
}

/** Whether an isocyanide's R reads whole, joined to the N by its first atom (isocyanideR). */
function isocyanideHolds(r: string): boolean {
  const g = labelGraph(r, 1);
  const head = g?.atoms[0];
  if (!g || !head || head.dummy || (head.z !== 6 && head.z !== 14)) return false;
  // (its atom on the N an alkyl's, aryl's or silyl's: no double or triple bond of its own, the C≡N of CNCN, but a vinyl's to a carbon)
  if (g.bonds.some((b) => (b.a === 0 || b.b === 0) && b.order > 1 && b.order !== 1.5 && !(b.order === 2 && g.atoms[b.a + b.b].z === 6 && /[=]/.test(r)))) return false;
  // (R whole: its first atom, written as an element, full with the bond to the N, and no atom written
  // in it left short; an abbreviation's atoms, Me or Ph, take the hydrogens their SMILES gives them)
  const written = buildLabel(r, 1).written;
  const low = lowestValence(head.z, head.charge);
  const own = valenceOfBonds(g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order), head.z) + (head.hCount ?? 0) + 1;
  if (written?.has(0) && !head.aromatic && (low === undefined || own < low)) return false;
  // (nor one with an atom over-full, the C of CH3HNC or CH3CH2HNC and the Si of Me3SiHNC: an amine's hydrogen written before its N)
  const over = (k: number) => (g.atoms[k].z === 6 || g.atoms[k].z === 14) && !g.atoms[k].aromatic && valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), g.atoms[k].z) + (g.atoms[k].hCount ?? 0) + (k ? 0 : 1) > 4;
  return !shortLater(g, written) && !g.atoms.some((_, k) => over(k));
}

/** Whether a label's first atom is a carbon with its hydrogens or groups written and two bonds left, CMe2, CHMe or CH2, and the rest whole. */
function carbonWithTwo(g: MiniGraph, label: string): boolean {
  const { over, written } = buildLabel(label, 2), own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  return !over.length && own.every((b) => b.order === 1) && own.length + (g.atoms[0].hCount ?? 0) === 2 && !shortLater(g, written);
}

/**
 * An isocyanide label (isocyanideLabel) read as what it is, R–N⁺≡C⁻ from its terminal C, as the
 * Ligand Library writes tBuNC ([C-]#[N+]C(C)(C)C): the label's atoms for the molfile writer, Expand
 * Label, the formula and the engine's checks, so they and the electron count (an L ligand by that C)
 * agree. Null for any other label.
 */
function isocyanideGraph(written: string): MiniGraph | null {
  // (the far one in brackets, CN(CH2)2(NC))
  const label = /^CN.{2,60}\(NC\)$/.test(written) ? `${written.slice(0, -4)}NC` : written;
  const r = isocyanideR(label);
  const end = (z: number, charge: number): MiniAtom => ({ z, charge, aromatic: false, dummy: false, hCount: 0 });
  // (an isocyanide at each end of a branched chain, CNCMe2NC or CNC(CH3)2CH2CH2C(CH3)2NC)
  const mid = /^CN(.{2,60})NC$/.exec(label)?.[1], link = mid && !/[+−]/.test(mid) ? linkRead(mid) : null, one = mid && !link ? labelGraph(mid, 2) : null;
  const between = link?.graph ?? one, sides = link ? [link.left, link.right] : [0, 0];
  if (between && sides.every((k) => between.atoms[k].z === 6 && !between.atoms[k].dummy) && (link || carbonWithTwo(between, mid!))) {
    return {
      atoms: [end(6, -1), end(7, 1), ...between.atoms, end(7, 1), end(6, -1)],
      bonds: [{ a: 0, b: 1, order: 3 }, { a: 1, b: sides[0] + 2, order: 1 }, ...between.bonds.map((b) => ({ ...b, a: b.a + 2, b: b.b + 2 })), { a: sides[1] + 2, b: between.atoms.length + 2, order: 1 }, { a: between.atoms.length + 2, b: between.atoms.length + 3, order: 3 }],
    };
  }
  const g = r === null ? null : labelGraph(r, 1);
  if (!g) return null;
  // (one at each end, CN(CH2)6NC: the far one, read as a nitrile, is joined by its N too)
  const ends = g.atoms.map((_, i) => g.bonds.filter((b) => b.a === i || b.b === i).length);
  const far = /^CN.*[^A-Z]NC$/.test(label) ? g.bonds.filter((b) => b.order === 3 && ((g.atoms[b.a].z === 7 && ends[b.a] === 1) || (g.atoms[b.b].z === 7 && ends[b.b] === 1))).pop() : undefined;
  const two = far ? g.atoms.map((a, i) => (i === far.a || i === far.b ? (a.z === 7 ? end(6, -1) : end(7, 1)) : a)) : g.atoms;
  return {
    atoms: [end(6, -1), end(7, 1), ...two],
    bonds: [{ a: 0, b: 1, order: 3 }, { a: 1, b: 2, order: 1 }, ...g.bonds.map((b) => ({ ...b, a: b.a + 2, b: b.b + 2 }))],
  };
}

/**
 * Has an atom of a label's graph after its first fewer bonds than its lowest valence, counting the
 * hydrogens the label writes on it (the CH2 of H2NCH2CH2 read from its N, the O of H3CO)? Only the
 * atoms written in the text as elements (`written`, LabelBuilder.written) count: an abbreviation's
 * take the hydrogens their SMILES gives them.
 */
function shortLater(g: MiniGraph, written: Set<number> | undefined): boolean {
  return g.atoms.some((a, k) => {
    if (k === 0 || !written?.has(k) || a.dummy || a.aromatic) return false;
    const low = lowestValence(a.z, a.charge);
    const orders = g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order);
    const used = valenceOfBonds(orders, a.z) + (a.hCount ?? 0);
    // (or between two of its normal valences, as the S of CH3SO2 is with five bonds)
    return low !== undefined && (used < low || !!metalBondRoom(a.z, used, a.charge));
  });
}

/**
 * Whether a ligand in a metal's label is a group written from its far end, the ethoxide CH3CH2O or the methylthiolate CH3S: its first
 * carbon is whole, and a later atom has one bond left for the metal. Not where the bonds left over pair up, the C=C of propene written CH3CHCH2.
 */
export function joinsByLaterAtom(label: string): boolean {
  const { g, written } = buildLabel(label, 0), head = g?.atoms[0];
  if (!g || !written || !head || head.z !== 6 || head.aromatic || head.dummy) return false;
  const orders: number[][] = g.atoms.map(() => []);
  for (const b of g.bonds) { orders[b.a].push(b.order); orders[b.b].push(b.order); }
  const left = g.atoms.reduce((t, a, k) => {
    const low = lowestValence(a.z, a.charge);
    if (!k || !written.has(k) || a.dummy || a.aromatic || low === undefined) return t;
    return t + Math.max(0, low - valenceOfBonds(orders[k], a.z) - (a.hCount ?? 0));
  }, 0);
  return left % 2 === 1;
}

/**
 * A label's graph read with `ext` bonds to the structure (0 or 1), when that leaves no atom written in it
 * short of bonds or over them: with none, the label is a whole molecule (H2NCH2Ph, PhCH2OH, CH3COCH3);
 * with one, a group joined by its first atom alone (CN, H2NCH2CH2). Null for any other, so the O of
 * CH3CO2, the C of PhCO, the last C of HOCH2C#C and the S of CH3SO2 say the label is no whole molecule,
 * and for an ion or a label with a group that could be anything. An abbreviation's atoms aren't looked at.
 * `nitro`: a nitro compound, MeNO2 or PhCH2NO2, is a molecule too, the + of its N and the − of its O within it.
 */
export function wholeLabel(label: string, ext: 0 | 1, nitro = false): MiniGraph | null {
  const { g, written, over } = buildLabel(label, ext);
  if (!g || !written || over.length || g.atoms.length < 2) return null;
  const to = (k: number, z: number, charge: number, order: number) => g.bonds.some((b) => { const o = b.a === k ? b.b : b.b === k ? b.a : -1; return o >= 0 && b.order === order && g.atoms[o].z === z && (g.atoms[o].charge ?? 0) === charge; });
  const inNitro = (a: MiniGraph['atoms'][number], k: number) => nitro && (a.z === 7 ? a.charge === 1 && to(k, 8, -1, 1) && to(k, 8, 0, 2) : a.z === 8 && a.charge === -1 && to(k, 7, 1, 1));
  const whole = g.atoms.every((a, k) => {
    if (a.dummy || (a.charge && !inNitro(a, k)) || a.rad) return false;
    if (!written.has(k) || a.aromatic) return true;
    const low = lowestValence(a.z, a.charge);
    const used = valenceOfBonds([...g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), ...(k === 0 && ext ? [1] : [])], a.z) + (a.hCount ?? 0);
    return low === undefined || (used >= low && metalBondRoom(a.z, used, a.charge) === 0);
  });
  return whole ? g : null;
}

/** Whether a label is a group with a bond still to make, NMe2, tBu or CO2Me, and no molecule: alone it would be a radical. Not one that holds a metal. */
export function openGroup(label: string): boolean {
  if (NICKNAMES[label]) return !labelDonates(label) && !!parseSmiles(NICKNAMES[label]) && !isMetalLabelled(label);
  const g = labelGraph(label, 0);
  // (an aryl with its bond in the ring, the tolyl C6H4Me or 4-MeC6H4, is not read alone at all)
  if (!g) return !!wholeLabel(label, 1, true)?.atoms.every((a) => !isMetal(a.z));
  return !g.atoms.some((a) => isMetal(a.z) || a.dummy) && !wholeLabel(label, 0, true) && !!wholeLabel(label, 1, true);
}
const isMetalLabelled = (label: string): boolean => !!parseSmiles(NICKNAMES[label])?.atoms.some((a) => isMetal(a.z));

/** Longest label read as a whole salt. */
const MAX_SALT = 200;

/** A label that ends in a ring with a bond still to make, NaO3SC6H4: a group, however it starts. */
const RING_END = /C6[HF]4$/;

/**
 * The atom that carries the − of a whole salt written as one label with an alkali metal, CH3COONa or PhSNa: −1 where
 * none can be named (a borate's) or the metal is written first, as the atom of the label then is (NaOAc), null for any other label, a group (SO3Na, CH2CO2Na, ONa) too.
 */
export function saltAnionAt(label: string): number | null {
  if (NICKNAMES[label] || label.length > MAX_SALT || !/^\(?(?:Li|Na|K|Rb|Cs)(?![a-z])|(?:Li|Na|K|Rb|Cs)\)?\d?$/.test(label) || RING_END.test(label)) return null;
  const { g, written, salt, over } = buildLabel(label, 0), own = salt ?? written;
  if (!g || !own || over.length || !g.atoms.some((a) => a.charge > 0 && ALKALI.has(SYMBOLS[a.z]))) return null;
  const at = g.atoms.map((): MiniBond[] => []);
  for (const b of g.bonds) { at[b.a].push(b); if (b.b !== b.a) at[b.b].push(b); }
  const full = g.atoms.every((a, k) => {
    if (a.dummy || a.rad) return false;
    if (ALKALI.has(SYMBOLS[a.z]) || !own.has(k) || a.aromatic || isMetal(a.z) || a.charge > 0) return true;
    const low = lowestValence(a.z), used = valenceOfBonds(at[k].map((b) => b.order), a.z) + (a.hCount ?? 0) - Math.min(0, a.charge);
    return low === undefined || a.z === 5 || (used >= low && metalBondRoom(a.z, used) === 0);
  });
  if (!full) return null;
  // (a phosphine with a sulfonate or carboxylate on it, PPh2C6H4SO3Na, gives a metal the pair of its P)
  const p = ALKALI.has(SYMBOLS[g.atoms[0].z]) ? -1 : g.atoms.findIndex((a, k) => (a.z === 15 || a.z === 33) && !a.charge && at[k].length === 3 && at[k].every((b) => b.order === 1) && !at[k].some((b) => [8, 16].includes(g.atoms[b.a === k ? b.b : b.a].z)));
  if (p >= 0) return p;
  if (/^\(?(?:Li|Na|K|Rb|Cs)/.test(label)) return -1;
  // (a nitro's or azide's − is balanced by the + beside it)
  const minus = g.atoms.map((_, k) => k).filter((k) => g.atoms[k].charge < 0 && !at[k].some((b) => g.atoms[b.a === k ? b.b : b.a].charge > 0));
  return minus.find((k) => [7, 8, 16, 34, 52].includes(g.atoms[k].z)) ?? (minus.length === 1 && oneBond(g.atoms[minus[0]].z) ? minus[0] : -1);
}

/** Is a label a whole molecule (wholeLabel) whose first atom is another one once it has a bond to the rest: H2NCH2Ph and HOCH2Ph, read from the ring then, not from the N or O written first? */
export function joinedFromFarEnd(label: string): boolean {
  const alone = wholeLabel(label, 0)?.atoms[0], joined = alone && labelGraph(label, 1)?.atoms[0];
  return !!alone && !!joined && (alone.z !== joined.z || (alone.hCount ?? 0) !== (joined.hCount ?? 0));
}

/** A label joined by a bond at each end, read as its text says: its atoms and the one the bond at the end of its text meets. */
export interface LinkRead { graph: MiniGraph; /** The atom the text's left end is. */ left: number; /** The atom the text's right end is. */ right: number }

/** The elements whose hydrogens the valence rule gives in a saved structure: B, C, N, O, Si, P, S, Se. */
const LINKED = new Set([5, 6, 7, 8, 14, 15, 16, 34]);

/**
 * A label with a bond at its left end and one at its right, read as a group with two free valences on
 * different atoms: ethane-1,2-diyl for CH2CH2, (CH2)2 and C2H4 (IUPAC Blue Book 2013, P-29.3.2.2), –C(=O)–NH–
 * for CONH, –O–CH2– for OCH2. The free valences are those the written hydrogens leave. Null where they are on one
 * atom (CH2, CO, CHMe, SO2: both bonds are that atom's), where there is none for the second bond (CH2CH3), or more
 * than one place for it (CH2CHCH2), for an abbreviation, and for an ion. `a`, `b`: the bonds' orders, left and right.
 */
export function linkRead(label: string, a = 1, b = 1): LinkRead | null {
  if (a < 1 || b < 1) return null;
  const key = `${a}|${b}|${label}`, known = linkReads.get(key);
  if (known !== undefined) return known;
  let read = readLink(label, a, b);
  const forwards = read ? null : eachForwards(label);
  if (forwards) read = readLink(forwards, a, b);
  if (linkReads.size > 2000) linkReads.clear();
  linkReads.set(key, read);
  return read;
}

const linkReads = new Map<string, LinkRead | null>();

/**
 * A label typed as one is shown on the left of a structure, its groups in their order but each back to front, with each
 * the right way round: NHCO for HNOC, OCO for OOC, OCH2 for OH2C, COCH2 for OCH2C. Null unless the whole label is such
 * groups, and for O2SCH2 and O2SO, whose oxygens may be the next atom's (linkRetyped).
 */
function eachForwards(label: string): string | null {
  const text = label.trim();
  if (text.length > 60) return null;
  const groups = text.match(/H2C|HN|NH|OC|O2S|O|S/g) ?? [];
  if (groups.join('') !== text || !groups.some((g) => g === 'H2C' || g === 'OC' || g === 'O2S') || (groups[0] === 'O2S' && !groups.some((g) => g === 'H2C' || g === 'HN'))) return null;
  return groups.map((g) => (g === 'H2C' ? 'CH2' : g === 'HN' ? 'NH' : g === 'OC' ? 'CO' : g === 'O2S' ? 'SO2' : g)).join('');
}

/**
 * How to type a label whose oxygens come first, O2SCH2 or (O)CCH2, to have a bond at each of its ends: SO2CH2, COCH2.
 * (linkRead gives nothing for it as typed.) Null for any other label, and where that is no such group either (O2SMe).
 */
export function linkRetyped(label: string, a = 1, b = 1): string | null {
  const m = /^(?:O2Se?|\(O\)C)(?=.)/.exec(label.trim()), text = m && (m[0] === 'O2S' ? 'SO2' : m[0] === 'O2Se' ? 'SeO2' : 'CO') + label.trim().slice(m[0].length);
  // (whichever end each bond is at)
  return text && (linkRead(text, a, b) || linkRead(text, b, a)) ? text : null;
}

function readLink(label: string, a: number, b: number): LinkRead | null {
  const text = label.trim();
  // (CnH2n between two single bonds is the straight chain, as C3H7 on one is n-propyl; CHOH is a carbon with its OH, as in CH2CHOH)
  const chain = /^C(\d{1,3})H(\d{1,3})$/.exec(text);
  const read = chain && a === 1 && b === 1 && +chain[1] > 1 && +chain[2] === 2 * +chain[1] ? `(CH2)${chain[1]}` : text.replace(/CHOH(?=.)/g, 'CH(OH)');
  if (NICKNAMES[read] || isGenericLabel(read)) return null;
  // (O2SCH2 and (O)CCH2: the oxygens may be the next atom's =O, so the left end can't be told)
  if (/^(\(O\)|O2S.)/.test(read)) return null;
  // (read from the atom one of the ends is: with the left end's bond on it, or the right end's)
  for (const [ext, rest] of a === b ? [[a, b]] : [[a, b], [b, a]]) {
    const { g, written, pos } = buildLabel(read, ext, 0, 0, true);
    if (!g || !written || g.atoms.length < 2 || g.atoms.some((x, k) => x.dummy || (x.charge && !inIsocyano(g, k)) || x.rad) || g.bonds.some((x) => x.order === 9)) continue;
    // (read from an atom inside a group its text names, the ring of Ph2P: no place for a bond)
    if (!written.has(0) || g.atoms[0].aromatic) continue;
    const bonds = g.bonds.map((x) => ({ ...x }));
    // (an amine's N, H2N of H2NCH2CH2, has none: only P, S and the elements below them take a higher valence here)
    const free = g.atoms.map((x, k) => {
      if (!written.has(k) || x.aromatic || x.z === 1 || x.charge) return 0;
      const used = valenceOfBonds([...bonds.filter((y) => y.a === k || y.b === k).map((y) => y.order), ...(k ? [] : [ext])], x.z) + (x.hCount ?? 0), low = lowestValence(x.z);
      return low === undefined ? 0 : used < low ? low - used : x.z < 10 ? Math.min(0, low - used) : metalBondRoom(x.z, used) ?? 0;
    });
    if (free.some((f) => f < 0)) continue;
    // (two neighbors each a bond short, the CH of CHCH and the N of CHN, share a double bond)
    const short = free.flatMap((f, k) => (f ? [k] : []));
    if (short.length === 2 && free[short[0]] && free[short[1]]) {
      const between = bonds.find((x) => (x.a === short[0] && x.b === short[1]) || (x.a === short[1] && x.b === short[0]));
      if (between?.order === 1 && Math.min(free[short[0]], free[short[1]]) === 1) { between.order = 2; free[short[0]]--; free[short[1]]--; }
    }
    const open = free.flatMap((f, k) => (f ? [k] : []));
    if (open.length !== 1 || !open[0] || free[open[0]] !== rest) continue;
    const end = open[0];
    if (!LINKED.has(g.atoms[0].z) || !LINKED.has(g.atoms[end].z)) continue;
    // (more bonds than its atom can have, the P of PO3: not a structure)
    if (g.atoms.some((x, k) => !x.aromatic && !x.charge && (maxValence(x.z) ?? 9) < valenceOfBonds([...bonds.filter((y) => y.a === k || y.b === k).map((y) => y.order), ...(k ? k === end ? [rest] : [] : [ext])], x.z) + (x.hCount ?? 0))) continue;
    // (its ends' hydrogens as written: each has one of the two bonds)
    const atoms = g.atoms.map((x, k) => (k === 0 || k === end ? { ...x, hCount: x.hCount ?? 0 } : { ...x }));
    // (an atom of a count has no place told, an O of O2C: it is before the other end where the text starts with its element)
    const place = (k: number) => Math.min(...[...(pos ?? [])].filter(([, x]) => x === k).map(([at]) => at));
    const start = tokenize(read).find((t) => t.kind === 'el' && t.text !== 'H')?.text, p = place(0), q = place(end);
    const turned = Number.isFinite(q) ? Number.isFinite(p) && q < p : p > 0 && Number.isFinite(p) && start === SYMBOLS[g.atoms[end].z];
    if (a !== b && turned !== (ext === b)) continue;
    return { graph: { atoms, bonds }, left: turned ? end : 0, right: turned ? 0 : end };
  }
  return null;
}

/** Labels that stand for "any group" and are left out of formula and mass. */
export const GENERIC = new Set(['R', "R'", "R''", 'R1', 'R2', 'R3', 'R4', 'R5', 'X', 'Z', 'A', 'Q', 'M', 'G', 'E', 'Nu', 'LG', 'PG', 'EWG', 'EDG', 'L', 'Ln']);
/** Numbered or primed R, Ar and Het groups (R6, R12, Ar1, R1', Ar', Het2) stand for any group too. */
const NUMBERED_GENERIC = /^(?:R\d+'*|(?:Ar|Het)\d*'*)/;

/** Does this whole label stand for "any group"? (Ar and Het too: abbreviations for any aryl or heteroaryl group, #366) */
export function isGenericLabel(label: string): boolean {
  // (a nickname someone gave a group under such a name, Ar', Het1, R1 or PG, stands for that group; Ar and Het are nicknames for any group)
  const nick = NICKNAMES[label];
  if (nick) return nick === '*';
  if (GENERIC.has(label)) return true;
  const m = NUMBERED_GENERIC.exec(label);
  return !!m && m[0] === label;
}

/**
 * The groups that could be anything in an atom's label, for the Analysis panel: R, R1 or Ar in
 * OR1 or OAr (#366). A contracted label stands for its own group whatever its name reads as, so it
 * counts, by its whole label, only when that group has a wildcard atom in it (O* contracted as OR1).
 */
export function anyGroupNames(a: { label: string | null; group?: string }): string[] {
  if (!a.label) return [];
  if (a.group) return a.group.includes('*') ? [a.label] : [];
  if (isGenericLabel(a.label)) return [a.label];
  return tokenize(a.label).filter((t) => t.kind === 'generic' || (t.kind === 'nick' && isGenericLabel(t.text))).map((t) => t.text);
}

/**
 * Ligand Library abbreviations read only as a whole label, never as part of a longer one: those
 * that read as a formula too (PNP, IMe: P–N–P, I–Me), so labels such as PNPh keep their meaning.
 */
// (and nitriles written from their N, whose first letters would take the NCiPr of NCiPr2)
// (and isocyanides, the ligand alone in its brackets, Pd(MeNC)2Cl2, whose letters would be a chain)
const WHOLE_ONLY = new Set<string>(['NCEt', 'NCiPr', 'NCtBu', 'NCBn']);
/** The Ligand Library's abbreviations. */
const LIGAND_NAMES: ReadonlySet<string> = new Set([...LIGANDS.flatMap((l) => l.abbr), ...Object.keys(ISOCYANIDES)]);

// Formula-like entries (CO2Me, NO2, CF3…) are shown as their elements so they can be
// reversed the ChemDraw way (MeO2C, O2N, F3C); true abbreviations stay whole. Phosphines
// (PPh3, PCy3, PtBu3) are P and their groups, so they read Ph₃P and Cy₃P on the right, as in ChemDraw.
const PHOSPHINE = /^P(?:Ph|Cy|Me|Et|t-?Bu|n-?Bu|i-?Pr)\d$/;
// (an entry is formula-like when it is only elements and counts, with the groups a formula writes
// by name: CO2Me, NO2, SO2Ph, OTs, NCO, COOH. Ones that only look like that are names and stay
// whole: SEM, COD, BPin, SIMes; SIPr, which spells elements too; and five or more element letters
// with no count or group, as a user's own BYPHOS. D and T are not elements here. Ligand Library names
// such as BCP or BISBI are whole-label only, WHOLE_ONLY below)
const NAMED_GROUPS = /Me|Et|t?Bu|Bn|Ph|Ac|Piv|Tf|Ts|Bz|Cy|Xyl|Ar|Oct|R/g;
const NAMES_NOT_FORMULAS = new Set(['SIPr']);
const formulaLike = (k: string): boolean => {
  if (NAMES_NOT_FORMULAS.has(k)) return false;
  const rest = k.replace(NAMED_GROUPS, '');
  const parts = rest.match(/[A-Z][a-z]?\d*/g) ?? [];
  if (parts.join('') !== rest || !parts.every((x) => { const el = trimEndChars(x, '0123456789'); return el !== 'D' && el !== 'T' && elementNumber(el) !== undefined; })) return false;
  return /\d/.test(k) || rest !== k || parts.length < 5;
};
// (names kept whole only because D and T are not counted as elements, COD: read as D or T, they
// are a formula, CH2COD a deuterated aldehyde. Inside a longer label such a name is split only right
// after an organic atom, or after any other nonmetal in a label with no metal; anywhere else, Rh(COD)Cl,
// RhCl(COD), (COD)PtCl2, NiBr2COD, M(COD), it is the ligand, as tokenize reads it)
const DT_FORMULA = (k: string): boolean => {
  const rest = k.replace(NAMED_GROUPS, '');
  const parts = rest.match(/[A-Z][a-z]?\d*/g) ?? [];
  return /[DT]/.test(rest) && parts.join('') === rest && parts.every((x) => { const e = trimEndChars(x, '0123456789'); return e === 'D' || e === 'T' || elementNumber(e) !== undefined; });
};
/** The names by their first character, so that a label isn't tried against every name at every letter of it (slow for a very long one). */
const byFirstLetter = (names: string[]): Map<string, string[]> => { const m = new Map<string, string[]>(); for (const n of names) { const at = m.get(n[0]); if (at) at.push(n); else m.set(n[0], [n]); } return m; };
const splitsLabels = (k: string): boolean => !(/^[CNOSB][A-Z0-9]/.test(k) && formulaLike(k)) && !PHOSPHINE.test(k) && !WHOLE_ONLY.has(k);
const nickNames = () => byFirstLetter(Object.keys(NICKNAMES).filter(splitsLabels).sort((a, b) => b.length - a.length));
/** `names`, new ones, put among NICK_NAMES where nickNames would have them, after those as long: a file of thousands of names adds them one at a time. */
const withNames = (names: readonly string[]): void => {
  for (const k of names) {
    if (!splitsLabels(k)) continue;
    let at = NICK_NAMES.get(k[0]);
    if (!at) NICK_NAMES.set(k[0], at = []);
    let lo = 0, hi = at.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (at[m].length >= k.length) lo = m + 1; else hi = m; }
    at.splice(lo, 0, k);
  }
};
const GENERIC_NAMES = byFirstLetter([...GENERIC].sort((a, b) => b.length - a.length));
let NICK_NAMES = nickNames();

// Every ligand in the Ligand Library works as a typed label (dppf, dtbbpy, IPr*, Cp′), unless the
// label already means something (Cp, PPh3, CO). Ones that also read as a formula, or have a
// space, are read only as the whole label.
for (const lig of LIGANDS) {
  for (const a of lig.abbr) {
    if (a in NICKNAMES || a === 'CO' || a === 'OC') continue;
    if (/\s/.test(a) || tokenize(a).every((t) => t.kind !== 'other' || t.text === '(' || t.text === ')')) WHOLE_ONLY.add(a);
    NICKNAMES[a] = lig.smiles;
  }
}
for (const [name, smiles] of Object.entries(ISOCYANIDES)) { WHOLE_ONLY.add(name); NICKNAMES[name] ??= smiles; L_LIGANDS.add(name); }
NICK_NAMES = nickNames();

/** The built-in nicknames, which one of the person's own can't replace. */
const BUILT_IN = new Set(Object.keys(NICKNAMES));
/** Those with another common meaning, TMP the trimethoxyphenyl too: the person's own replaces the built-in one, which is back once theirs is deleted. */
const MAY_REPLACE: ReadonlyMap<string, string> = new Map([['TMP', NICKNAMES.TMP]]);
/** Formulas that are no one's to name: a nickname NC would replace the isocyano group in every label, and one named N or O that element (those past bismuth aside: Th or Fm can be a group). */
const RESERVED = new Set(['NC', 'D', 'T', ...SYMBOLS.filter((x, z) => z > 0 && z < 84 && !GROUP_LIKE.has(x))]);

/** Is this one of the program's own nicknames (Boc, Ph, TBS…)? */
export const isBuiltInNickname = (name: string): boolean => BUILT_IN.has(name) && !MAY_REPLACE.has(name);
/** Is a name a formula or an element's symbol, which no one may give their own group (NC, the isocyano group; N)? */
export const isReservedNickname = (name: string): boolean => RESERVED.has(name) && !BUILT_IN.has(name);

/** The program's own nicknames and their SMILES (first atom where it joins). */
export const builtInNicknames = (): [string, string][] => [...BUILT_IN].map((n) => [n, NICKNAMES[n]]);

/** Whether two spellings read as the same group (sameReading), kept as worked out. */
const SAME_READING = new Map<string, boolean>();

/** Counts each change to the nicknames, so what is worked out from them and kept can be told stale. */
export let nicknameVersion = 0;

/** Whether a name is an element's symbol, alone or with its hydrogens, O or NH2: typed as a label it is always that element, so it can name no group. */
export function isElementName(name: string): boolean {
  const m = /^(?:H\d?)?([A-Z][a-z]?)(?:H\d?)?$/.exec(name);
  // (Ac, Pr and the like, and argon's Ar, are groups where hydrogens are written with them: AcH, ArH)
  return elementNumber(name) !== undefined || (!!m && elementNumber(m[1]) !== undefined && !GROUP_LIKE.has(m[1]) && m[1] !== 'Ar');
}

/**
 * Add nicknames of the person's own (or ones a drawing brings with it): name → SMILES, the
 * first atom being where it joins. Built-in names are left as they are (but MAY_REPLACE). Returns the names added.
 */
export function addNicknames(more: Record<string, string>): string[] {
  return putNicknames(more, false).added;
}

/** Nicknames a drawing brought with it (not the person's own): a later file's may replace them. */
const FROM_FILE = new Set<string>();

/**
 * Add the nicknames an opened file brings with it, for this session. A name already defined by
 * the person (or built in) keeps its own definition: the file's group stays on its own atoms only.
 * Returns the names added and the names kept that the file defines differently.
 */
export function addFileNicknames(more: Record<string, string>): { added: string[]; kept: string[] } {
  return putNicknames(more, true);
}

/** What a formula is written with besides its elements and groups: counts, mass numbers, brackets, bond signs and charges. */
const FORMULA_SIGN = /^[0-9⁰¹²³⁴⁵⁶⁷⁸⁹()[\]=≡+−*'-]/;

/**
 * Can a name be read as a formula from one end to the other, in elements (D and T too) and the
 * program's own abbreviations (CH2iPr, CO2CH3, N(CH3)3+), and with `generic` in R, Ar and Het
 * groups too (NR, CH2N+R)? Ar is always the aryl group here, never argon. Nicknames from files and the person's own don't count.
 */
function readsAsFormula(name: string, generic: boolean): boolean {
  if (name.length > 60) return false;
  // (which places in the name a reading gets to)
  const at = new Array<boolean>(name.length + 1).fill(false);
  at[0] = true;
  for (let i = 0; i < name.length; i++) {
    if (!at[i]) continue;
    if (FORMULA_SIGN.test(name[i])) at[i + 1] = true;
    for (let j = i + 1; j <= name.length; j++) {
      const part = name.slice(i, j);
      if (part === 'D' || part === 'T' || (part !== 'Ar' && elementNumber(part) !== undefined) || (BUILT_IN.has(part) && NICKNAMES[part] !== '*') || (generic && /^(?:R|Ar|Het)$/.test(part))) at[j] = true;
    }
  }
  return at[name.length];
}

/**
 * Is a file's label over a group no name for that group, so that the same text on another atom must
 * keep its own meaning? A sawhorse projection's groups are saved so. Two kinds: a formula over a
 * group with isotopes in it (OCD3, and CH2iPr on a ¹³C, its mass number kept on the atom), which would
 * label every CH2iPr typed later; and one with an R in it (NR over an azide), which stands for any group.
 */
function onlyThisGroup(name: string, smi: string): boolean {
  if (/\[\d+[A-Za-z]/.test(smi) && readsAsFormula(name, true)) return true;
  return /R|Ar|Het/.test(name) && !readsAsFormula(name, false) && readsAsFormula(name, true);
}

/** Whether a text's reading and a file's group are one group, charges and mass numbers too (NMe3 over [N+](C)(C)C is a name for that ion). */
const saysGroup = (read: MiniGraph | null, g: MiniGraph | null): boolean => !!read && !!g && readAsWritten(read, g) && read.atoms.every((x, i) => (x.charge ?? 0) === (g.atoms[i].charge ?? 0) && (x.iso ?? 0) === (g.atoms[i].iso ?? 0));

/** The group an atom's label keeps where it is more than its text says: not a contracted CH2CH2NH2's, whose metal then has the N's lone pair as the
 *  typed label's has. */
export function groupBeyondText(a: { label?: string | null; group?: string }): string | undefined {
  if (!a.group || !a.label || /[@/\\]/.test(a.group)) return a.group;
  const read = labelGraph(a.label), g = atomLabelGraph(a);
  return !NICKNAMES[a.label] && saysGroup(read, g) ? undefined : a.group;
}

function putNicknames(more: Record<string, string>, fromFile: boolean): { added: string[]; kept: string[] } {
  const added: string[] = [], kept: string[] = [], fresh: string[] = [];
  for (const [name, smi] of Object.entries(more)) {
    if (!name || (BUILT_IN.has(name) && !MAY_REPLACE.has(name)) || RESERVED.has(name) || typeof smi !== 'string' || !smi) continue;
    if (fromFile && onlyThisGroup(name, smi)) continue;
    // (nor a formula's text over the group it says, CH3CH2NH, a file's or the person's own from Contract Label: as a name, none of its characters would tell an atom any more; labelAtomAt)
    if (!(name in NICKNAMES) && !/[@/\\]/.test(smi) && readsAsFormula(name, false) && saysGroup(labelGraph(name), atomLabelGraph({ group: smi }))) continue;
    if (fromFile && name in NICKNAMES && !FROM_FILE.has(name)) {
      if (!BUILT_IN.has(name) && !sameNicknameSmiles(NICKNAMES[name], smi)) kept.push(name);
      continue;
    }
    // (the same name, group and source again, as a file gives on every atom that carries it: nothing changes)
    if (NICKNAMES[name] === smi && FROM_FILE.has(name) === fromFile) continue;
    if (fromFile) FROM_FILE.add(name); else { FROM_FILE.delete(name); ownName(name, true); BUILT_IN.delete(name); }
    if (!(name in NICKNAMES)) fresh.push(name);
    NICKNAMES[name] = smi;
    nickCache.delete(name);
    added.push(name);
  }
  if (added.length) { withNames(fresh); graphCache.clear(); linkReads.clear(); SAME_READING.clear(); nicknameVersion++; }
  return { added, kept };
}

/** Take away a nickname of the person's own. */
export function removeNickname(name: string): void {
  if (BUILT_IN.has(name) || !(name in NICKNAMES)) return;
  FROM_FILE.delete(name);
  ownName(name, false);
  const usual = MAY_REPLACE.get(name);
  if (usual) { NICKNAMES[name] = usual; BUILT_IN.add(name); } else delete NICKNAMES[name];
  nickCache.delete(name);
  NICK_NAMES = nickNames();
  graphCache.clear();
  linkReads.clear();
  SAME_READING.clear();
  nicknameVersion++;
}

export interface Token {
  kind: 'el' | 'nick' | 'generic' | 'other';
  text: string;
  /** Subscript count written after the token, e.g. 3 in CH3. */
  count: number;
  /** Charge text written after the token ("+", "2−"). */
  charge: string;
  /** The count was written out (so "Ar1" keeps its 1). */
  explicit?: boolean;
  /** Where on a phenylene (C6H4) the rest of the label is: its atom from the one that joins it, 1 ortho, 2 meta, 3 para (phenylenePosition). */
  far?: number;
  /** A mass number written before the label's first element (¹³CH3CO): its atoms only. */
  mass?: number;
  /** An R group's number (the 1 of R1 or OR1, not the 2 of NR2): raised when Settings ▸ Drawing says so. */
  rNum?: boolean;
  /** Where the token, its count and its charge start in the label text. */
  at?: number;
  countAt?: number;
  chargeAt?: number;
}

/**
 * Split label text into tokens. Abbreviations win over elements, as in ChemDraw
 * (so "Ac" is acetyl and "Pr" is propyl).
 */
/**
 * May a name such as COD (DT_FORMULA) be read as a formula here: right after C, H, O, N, S or B, or
 * after another nonmetal in a label with no metal? And right after an organic group (Ph, Me), in a
 * label with no metal, when the name starts with its carbon (PhCOD, benzaldehyde-d), not with N, O,
 * S or B (MeNBD is methylnorbornadiene, not MeN-B-D), and never in a metal's label (PtMe2COD is
 * cyclooctadiene on platinum).
 */
function splitsAsFormula(out: readonly Token[], hasMetal: () => boolean, name: string): boolean {
  const last = out[out.length - 1];
  const noMetal = () => !hasMetal();
  if (last?.kind === 'nick' && ['Ph', 'Me', 'Et', 'Bn', 'Bu', 'iPr', 'tBu'].includes(last.text)) return name.startsWith('C') && noMetal();
  if (!last || last.kind !== 'el' || isMetal(elementNumber(last.text) ?? 0)) return false;
  if (['C', 'H', 'O', 'N', 'S', 'B'].includes(last.text)) return true;
  return noMetal();
}

/**
 * The ions of several atoms of one element that people write with the count before the sign: a
 * diazonium's N2+, azide, dioxygenyl, ozonide, triiodide and tribromide. Any other lone element's digit is its charge
 * (Fe3+, O2−, and the oxidation states P5+ and S6+; #1503).
 */
const COUNTED_IONS = new Set(['N2+', 'N3-', 'O2+', 'O3-', 'I3-', 'Br3-']);

/** Whether what follows Et2O in a label is on its O, so that the ethyls are two groups of their own: AlEt2OMe, AlEt2OH, AlEt2OAc. `at`: where the Et2O starts (Et2OH+ is a protonated ether; before water or HCl, ZnCl2Et2OHCl, it is an ether). */
export const oxygenIsNext = (after: string, at: number): boolean =>
  /^(?:Me|Et|Ph|Bn|(?:[inst]-?)?(?:Pr|Bu)|Ac|Bz|Piv|Tf|Ts|Ms|TFA|THP|Cy|TMS|TES|TBS|TIPS|TBDMS|TBDPS|CF3|R(?![a-z])|Si(?:Me|Et|Ph|i-?Pr|Pr)3|SiMe2t-?Bu)/.test(after) || (at > 0 && /^H(?!2O|OH|Cl|Br|I|F|[a-z+)])/.test(after));

/** Do the digits before the sign of a lone element (`tail`: "3+", "2-") count atoms, as in N2+ and Br3−, not its charge, as in Fe3+? */
export function digitsCountAtoms(el: string, tail: string): boolean {
  // (no ion has a charge of ten: C60− has 60 atoms; nor has hydrogen one of two or more: H2+, H3+ and D2+)
  return /^[HDT]$/.test(el) && /^[2-9]/.test(tail) || COUNTED_IONS.has(el + tail.replace('−', '-')) || /^\d\d/.test(tail);
}

/** What the innermost brackets around the character at `at` hold, or the whole label where none do. */
interface BracketSpans {
  /** For each place of the label, where the innermost brackets round it open, or −1 for none. */
  open: Int32Array;
  /** For each opening bracket, where its own closes, or −1 where it never does. */
  close: Int32Array;
}

/** Where the brackets round each place of a label open and close, in one pass over it (so that a long label is read in the time its length takes, not its length squared). */
function bracketSpans(label: string): BracketSpans {
  const open = new Int32Array(label.length).fill(-1), close = new Int32Array(label.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < label.length; i++) { // bounded: one turn per character of the label
    const c = label[i];
    if (c === ')' || c === ']') { const o = stack.pop(); if (o !== undefined) close[o] = i; }
    open[i] = stack.length ? stack[stack.length - 1] : -1;
    if (c === '(' || c === '[') stack.push(i);
  }
  return { open, close };
}

/** What stands in the innermost brackets round `at` (the whole label where none do), by the spans worked out once. */
function around(label: string, at: number, spans: BracketSpans): string {
  const o = at < spans.open.length ? spans.open[at] : -1;
  return o >= 0 && spans.close[o] > at ? label.slice(o + 1, spans.close[o]) : label;
}

export function tokenize(label: string): Token[] {
  // (superoxide, and S2, N2 or S3 with only the sign raised, O2⁻: two atoms or three with one charge, as they are read (severalAtoms), drawn O₂⁻)
  if (/^(?:[OSN]2|S3)⁻$/.test(label)) return [{ kind: 'el', text: label[0], count: +label[1], charge: '−', explicit: true, countAt: 1, chargeAt: 2, at: 0 }];
  // (a charge typed in superscript characters, MnO4⁻ or C8H8²⁻, is the charge, and the digits before it a count)
  const raised = raisedCharge(label), last = raised && !/[+\-−⁺⁻⁰¹²³⁴-⁹]$/.test(label.slice(0, raised.at)) ? tokenize(label.slice(0, raised.at)) : [];
  if (raised && last.length) {
    Object.assign(last[last.length - 1], { charge: raised.charge, chargeAt: raised.at });
    return last;
  }
  label = plainSigns(label);
  const out: Token[] = [];
  // (the last token that is not an H, kept as tokens are added: a rescan per token would be quadratic)
  let lastNotH: Token | undefined;
  // (the brackets still open, and the one the last closing bracket closed, or −1: looked for backwards from each it was quadratic)
  const opened: number[] = [];
  let closedAt = -1;
  // (the closing brackets of a double bond written in brackets on an atom of the chain: C(=O), and each of S(=O)(=O))
  const doubles = new Set<Token>();
  const main = (t: Token | undefined) => t?.kind === 'el' && ['C', 'Si', 'N', 'O', 'S', 'P'].includes(t.text);
  let rDigits: Set<number> | undefined;
  // (where the run of charge signs that ends the label starts: a sign is a charge only inside it.
  // Found once, as a test of the rest of the label per sign was quadratic in a long run of signs)
  let signTail = label.length;
  while (signTail > 0 && '+-−'.includes(label[signTail - 1])) signTail--;
  // (the label without the signs at its end, and its brackets, worked out once: a label of many PtBu would
  // otherwise be copied and scanned again at each of them)
  let tail: string | null = null, spans: BracketSpans | null = null;
  const body = (): string => (tail ??= label.slice(0, signTail));
  // (whether the label has a metal symbol in it, for splitsAsFormula: worked out at most once, as a
  // scan of the whole label per name tried was quadratic in a long label)
  let metal: boolean | undefined;
  // (looked for once in each token: from the start at each TPP it was quadratic)
  let looked = 0, found = false;
  const metalBefore = (): boolean => {
    for (; !found && looked < out.length; looked++) found = out[looked].kind === 'el' && isMetal(elementNumber(out[looked].text) ?? 0);
    return found;
  };
  const hasMetal = () => (metal ??= (label.match(/[A-Z][a-z]?/g) ?? []).some((s) => isMetal(elementNumber(s) ?? 0)));
  let i = 0;
  while (i < label.length) {
    const rest = label.slice(i);
    const start = i;
    let tok: Token | null = null;
    let g = GENERIC_NAMES.get(label[i])?.find((x) => rest.startsWith(x) && !/[a-z]/.test(rest[x.length] ?? ''));
    // (the last digit of TiOR52− is its charge, as in PdOR42−)
    const numbered = NUMBERED_GENERIC.exec(rest)?.[0], digitAt = numbered && i + numbered.length === label.length - 1 ? chargeDigitAt(label) : undefined;
    const num = numbered && digitAt !== undefined ? numbered.slice(0, digitAt - i) : numbered;
    if (num && !/[a-z]/.test(rest[num.length] ?? '') && (!g || num.length > g.length)) g = num;
    const nick = NICK_NAMES.get(label[i])?.find((n) => rest.startsWith(n) && !/[a-z]/.test(rest[n.length] ?? '')
      && !(n === 'Et2O' && oxygenIsNext(rest.slice(4), i))
      && (i === 0 || !/^[CNOSB]/.test(n) || !DT_FORMULA(n) || !splitsAsFormula(out, hasMetal, n)));
    // (a name alone in brackets that is one abbreviation as a whole label, Ti(BINOL)2, is one there too)
    const alone = /^[([]$/.test(out[out.length - 1]?.text ?? '') ? /^(?:H2|[omp]-(?=TolNC))?[A-Za-z]+(?=[)\]])/.exec(rest)?.[0] : undefined;
    const whole = alone && WHOLE_ONLY.has(alone) ? tokenize(alone) : [];
    const porphyrin = /^(?:TPP|OEP)/.test(rest) && metalBefore() && !(alone && whole.length) ? porphyrinAt(label.slice(0, label.length - rest.length), rest) : null;
    if (alone && whole.length && (whole.length > 1 || whole[0].kind !== 'nick') && LIGAND_NAMES.has(alone) && alone !== 'NCN' && (isMetal(elementNumber(/^\[?(?:\(O2\)|(?:Cl|Br|I|F)\d?|(?:H|Me|Et|Ph)(?=[A-Z][a-z]?\())?([A-Z][a-z]?)/.exec(label)?.[1] ?? '') ?? 0) || (ISOCYANIDE_NAME.test(alone) && hasMetal()))) {
      // (a halide, a peroxide or a group may be before the metal, ClFe(TPP), (O2)Ti(TPP), MeFe(TPP))
      // (an isocyanide wherever the metal is, CpFe(CO)2(MeNC)+)
      // (nor is one that spells elements, Pd(PNP)Cl2 or Fe(TPP), those elements on a metal; NCN is cyanamide as often as the pincer)
      tok = { kind: 'nick', text: alone, count: 1, charge: '' };
      i += alone.length;
    } else if (porphyrin !== null) {
      // (a porphyrin or a phosphine oxide on its metal without brackets, ZnTPP as Zn(TPP) and VOTPP as VO(TPP), not a tritium and two phosphorus)
      // (another one's name, ZnTTPP or ZnTPPF20, can't be read)
      if (!porphyrin) return [];
      tok = { kind: 'nick', text: porphyrin, count: 1, charge: '' };
      i += porphyrin.length;
    } else if (whole.length === 1 && whole[0].kind === 'nick') {
      tok = whole[0];
      i += tok.text.length;
    } else if (nick && (!g || nick.length >= g.length)) {
      tok = { kind: 'nick', text: nick, count: 1, charge: '' };
      i += nick.length;
    } else if (/^EDTA(?![a-z])/.test(rest)) {
      // (EDTA is a word, not two groups of any kind with a deuterium and a tritium)
      tok = { kind: 'other', text: 'EDTA', count: 1, charge: '' };
      i += 4;
    } else if (g && !(g.length === 1 && elementNumber(rest.slice(0, 2)) !== undefined && /[a-z]/.test(rest[1] ?? ''))) {
      tok = { kind: 'generic', text: g, count: 1, charge: '' };
      i += g.length;
    } else if (/[A-Z]/.test(label[i])) {
      const two = label.slice(i, i + 2);
      // (the P of a phosphine such as PtBu3 or PnBu3, not platinum or nobelium, with a charge after it too: PtBu3+)
      // (and inside a label, CH2PtBu2: a P with tert- or n-butyl groups, never platinum)
      // (only after an atom that bonds as a group's does, C, Si, N, O or S, as in CH2PtBu2 and
      // CH2NiPr2; after a halogen or a group, ClPtBu2 or Me3PtBu, it is the metal)
      const before = lastNotH;
      // (after a bracketed chain, (CH2)2NiPr2: the bracket starts with such an atom, where a ligand's,
      // (PPh3)2NiPr2, doesn't; review of PR #1083)
      const close = out[out.length - 1]?.kind === 'other' && out[out.length - 1].text === ')' ? out.length - 1 : -1;
      const open = close >= 0 ? closedAt : -1;
      const inside = out[open + 1];
      // (and after a double bond written in brackets, C(=O)NiPr2)
      const chainIn = open >= 0 && ((inside?.kind === 'el' && ['C', 'Si'].includes(inside.text)) || doubles.has(out[close]));
      const afterMain = chainIn || (!!before && before.kind === 'el' && ['C', 'Si', 'N', 'O', 'S'].includes(before.text));
      // (alone in brackets of its own, (PtBu3) or [NiPr2], as isMetalLabel reads it: startsAsGroup)
      // (with its hydrogen before it too, (HPtBu3)+ or PdCl2(HPtBu2)2)
      const own = out[out.length - 1]?.text === 'H' && !(out[out.length - 1].count > 1) ? 'H' : '';
      const bracketed = /^[([]$/.test(out[out.length - (own ? 2 : 1)]?.text ?? '') && BRACKETED_GROUP.test(own + rest);
      // (and after its own hydrogen, HPtBu3+ or HPtBu2, a phosphonium or a phosphine)
      // (and after a metal, ClAuPtBu3 or ClAuPtBuMe2, its phosphine: a P with its tert-butyls and the
      // groups a phosphine's name writes beside them, never platinum with a butyl)
      // (three groups on the P and no more, as a phosphine has: PtBu3, PtBu2Me or PtBuMe2, never PtBuMe or PtBu3Me,
      // which name no phosphine and are platinum with a butyl)
      const onMetal = before?.kind === 'el' && isMetal(elementNumber(before.text) ?? 0) && /^Pt-?Bu(?:3|2(?:(?:Mes?|Et|Ph|Cy|Bn|Ad|Tol|(?:[in]-?)?Pr|(?:[nis]-?)?Bu|H)|\((?:Mes?|Et|Ph|Cy|Bn|Ad|Tol|(?:[in]-?)?Pr|(?:[nis]-?)?Bu|H)\))|(?:(?:Mes?|Et|Ph|Cy|Bn|Ad|Tol|(?:[in]-?)?Pr|(?:[nis]-?)?Bu|H)|\((?:Mes?|Et|Ph|Cy|Bn|Ad|Tol|(?:[in]-?)?Pr|(?:[nis]-?)?Bu|H)\))2)(?![a-z\d]|Me|Et|Ph|Cy|Bn|H)/.test(rest);
      // (a phosphine with its acid written after it, PtBu3HCl or PtBu3HBr: the phosphine, never platinum)
      const acid = i === 0 ? /^(.+)H(?:F|Cl|Br|I)$/.exec(body()) : null;
      // (a phosphine or an amine spelled with its groups before the donor, Ph2PtBu or Me2NiPr, where the label or the
      // brackets it is in hold that name and nothing else: the P or the N it names, never platinum or nickel)
      // (only for the two spellings that would read as a metal, so no other label is scanned for its brackets)
      const spelled = /^(?:Pt-?Bu|N(?:i-?Pr|i-?Bu))/.test(rest) ? around(body(), i, (spans ??= bracketSpans(body()))) : '';
      const phosphineP = onMetal || (/^Pt-?Bu/.test(rest) && !/^Pt-?Bu/.test(spelled) && isPhosphine(spelled)) || (i === 0 && PHOSPHINE.test(body())) || (!!acid && PHOSPHINE.test(acid[1])) || (/^H\d?Pt-?Bu\d?(?![a-z])/.test(label.trim()) && !PLATINUM_HYDRIDE.test(label.trim()) && /^Pt-?Bu/.test(rest) && out.length === 1) || (afterMain && /^Pt-?Bu\d?(?![a-z])/.test(rest))
        || (bracketed && rest[0] === 'P');
      // (the N of NiPr2 or NiBu2, an amino group, not nickel: as isMetalLabel reads it, startsAsGroup)
      // (at the start, after an alkali metal: LiNiPr2, lithium diisopropylamide, and after an organic
      // atom: CONiPr2 or SO2NiPr2, an amide or sulfonamide; review of PR #1074)
      // (and inside a label, CH2NiPr2 or SiMe2NiPr2: never nickel with praseodymium)
      // (but after a metal or a ligand's bracket, L2NiBu2 or (PPh3)2NiPr2, it stays nickel)
      // (and alone in brackets of its own, [NiPr2] or Pd(NiPr2)2, but not [NiBu2(PPh3)2], nickel)
      const aminoN = /^N(?:i-?Pr|i-?Bu)(?![a-z])/.test(rest) && !NICKELATE.test(label.trim()) && (AMINE_FIRST.test(spelled) || i === 0 || afterMain || bracketed || /^(?:C|H|O|S|N|P|Li|Na|K)$/.test(out[out.length - 1]?.text ?? ''));
      // (the O of a sec-butoxide, Al(OsBu)3, not osmium)
      const butoxide = /^Os-?Bu(?![a-z])/.test(rest);
      // (nor the C of an n-butyl or sec-butyl carboxylate copernicium or cesium, PdO2CnBu)
      const chainC = out[out.length - 1]?.text === 'O' && out[out.length - 1].count === 2 && /^C(?:n-?(?:Pr|Bu)|s-?Bu)(?![a-z])/.test(rest);
      if (two.length === 2 && !butoxide && !chainC && /[a-z]/.test(two[1]) && elementNumber(two) !== undefined && !phosphineP && !aminoN) {
        tok = { kind: 'el', text: two, count: 1, charge: '' };
        i += 2;
      } else if (elementNumber(label[i]) !== undefined) {
        tok = { kind: 'el', text: label[i], count: 1, charge: '' };
        i += 1;
      } else {
        tok = { kind: 'other', text: label[i], count: 1, charge: '' };
        i += 1;
      }
    } else {
      // stray characters (parentheses, lowercase, punctuation) are kept as text
      const prev = out[out.length - 1];
      // a sign is a charge only at the end of the label ("N+", "CO2−"), not a hyphen ("(3,4)-MDP")
      if (prev && /[+\-−]/.test(label[i]) && i + 1 >= signTail) {
        let m = label[i];
        if (!prev.charge) prev.chargeAt = i;
        i++;
        prev.charge += m;
        continue;
      }
      // digits count the group before them (CH3, (CH2)3), but not after other punctuation ("(3,4)")
      if (prev && /\d/.test(label[i]) && (prev.kind !== 'other' || /^[)\]]$/.test(prev.text))) {
        let j = i;
        while (j < label.length && /\d/.test(label[j])) j++;
        // SO42−, Hg22+, Fe(CN)63−: the last digit is the charge, the ones before it count
        const chargeAt = j + 1 === label.length ? chargeDigitAt(label) : undefined;
        if (chargeAt !== undefined && chargeAt >= i) {
          if (chargeAt > i) Object.assign(prev, { count: Number(label.slice(i, chargeAt)), explicit: true, countAt: i });
          prev.charge = label.slice(chargeAt);
          prev.chargeAt = chargeAt;
          i = label.length;
          continue;
        }
        if (/[+\-−]/.test(label[j] ?? '') && (j + 1 === label.length) && out.length === 1 && prev.kind === 'el' && i === prev.text.length && !digitsCountAtoms(prev.text, label.slice(i))) {
          // a lone element: Fe3+ is iron(III); otherwise digits count atoms, as in NH3+ and SO3−
          // (and in N2+, the diazonium group, N3−, azide, and I3−, triiodide: digitsCountAtoms)
          prev.charge = label.slice(i, j + 1);
          prev.chargeAt = i;
          i = j + 1;
          continue;
        }
        prev.count = Number(label.slice(i, j));
        prev.explicit = true;
        prev.countAt = i;
        i = j;
        continue;
      }
      tok = { kind: 'other', text: label[i], count: 1, charge: '' };
      i += 1;
    }
    tok.at = start;
    if (tok.kind === 'generic' && /\d$/.test(tok.text) && (rDigits ??= new Set(rNumberDigits(label))).has(start + tok.text.length - 1)) tok.rNum = true;
    if (tok.kind === 'other' && tok.text === '(') opened.push(out.length);
    else if (tok.kind === 'other' && tok.text === ')') {
      closedAt = opened.pop() ?? -1;
      const first = out[closedAt + 1], on = out[closedAt - 1];
      if (closedAt >= 0 && first?.kind === 'other' && BOND_SIGNS[first.text] && (main(on) || doubles.has(on))) doubles.add(tok);
    }
    out.push(tok);
    if (tok.text !== 'H') lastNotH = tok;
  }
  // (an abbreviation kept out of the list above as it starts like a formula, BINAP, BINOL or
  // SIMes, is one abbreviation when it is the whole label and its letters aren't all elements, as
  // labelGraph reads it: not B, I, N, A, P, drawn backwards and read as an R group; CO2R's R is one)
  // (only a name of letters alone: P(OMe)3 or H8BINAP keeps its brackets, counts and direction)
  if (/^[A-Za-z]+$/.test(label) && label in NICKNAMES && !NICKNAMES[label].includes('*') && out.some((t) => t.kind === 'generic' || t.kind === 'other')) return [{ kind: 'nick', text: label, count: 1, charge: '', at: 0 }];
  return out;
}

/** Text of one token as displayed, split into normal, subscript and superscript parts. */
export interface Piece { text: string; sub?: boolean; sup?: boolean; italic?: boolean; bold?: boolean; underline?: boolean; /** Where it starts in the label text. */ at?: number }

/**
 * The look set by hand on each character of a label, one mark per character of its text: where
 * it sits (raised, lowered, on the line or as the label puts it) and whether it is in italics
 * (the t of tBu, by the alkyl look, or by hand), bold or underlined. See label-marks.ts: "^"
 * superscript, "_" subscript, "=" on the line, "/" in italics, "." as the label would show it.
 */
export type LabelMarks = string;

/**
 * `supDigits`: the label's own choice for the numbers after R groups and abbreviations (R1, Ar2),
 * true raised, false on the line, undefined by the setting (R numbers only). A label's own "on the
 * line" wins over Settings ▸ Drawing, so R1 written flat in a ChemDraw file shows and saves flat
 * (F7b-R13; the maintainer, 2026-11-23).
 */
function tokenPieces(t: Token, supDigits?: boolean, marks?: LabelMarks): Piece[] {
  // Numbers after R groups and abbreviations (R1, Ar2) can be superscripts; element counts are subscripts.
  // (nor are those of a label that can't be read, whose letters are of kind 'other')
  const up = !!supDigits && t.kind !== 'el' && t.kind !== 'other';
  const m = t.kind === 'generic' ? /^(.*?\D)(\d+)$/.exec(t.text) : null;
  const at = t.at;
  // (an R group's own number goes up by the setting, wherever it is in the label: OR¹, CO₂R¹)
  const rUp = up || (!!t.rNum && supDigits !== false && rNumberPrefs.superscriptR);
  // (the hydrogens a ligand's name starts with, H2IMes or H2salen, counted as in any formula)
  const h = t.kind === 'nick' ? /^H(\d)(?=[A-Za-z])/.exec(t.text) : null;
  const p: Piece[] = m ? [{ text: m[1], at }, { text: m[2], sub: !rUp, sup: rUp, at: at === undefined ? undefined : at + m[1].length }]
    : h ? [{ text: 'H', at }, { text: h[1], sub: true, at: at === undefined ? undefined : at + 1 }, { text: t.text.slice(2), at: at === undefined ? undefined : at + 2 }] : [{ text: t.text, at }];
  if (t.count > 1 || t.explicit) p.push({ text: String(t.count), sub: !up, sup: up, at: t.countAt });
  if (t.charge) p.push({ text: t.charge.replace(/-/g, '−'), sup: true, at: t.chargeAt });
  return marks ? markPieces(p, marks) : p;
}

/**
 * How the n-, i-, s- and t- of alkyl groups (tBu, iPr, nBu, sBu, iBu) are written, from
 * Settings ▸ Preferences: as typed, or one of five looks (no dash or a dash, upright or in
 * italics, or raised in italics with no dash: ᵗBu). The look is given to labels and text as they are typed, and to what is already in a
 * drawing when asked; it is kept in the text (the dash) and the label marks (the italics).
 */
export type AlkylLook = 'typed' | 'plain' | 'italic' | 'dash' | 'both' | 'raised';
export const ALKYL_LOOKS: AlkylLook[] = ['typed', 'plain', 'italic', 'dash', 'both', 'raised'];
export const alkylPrefs: { look: AlkylLook } = { look: 'typed' };
/** What a look asks for: the prefix in italics or not, a dash after it or not, and raised or not (ᵗBu; null: as typed). */
export function alkylWants(look: AlkylLook = alkylPrefs.look): { italic: boolean; dash: boolean; sup: boolean } | null {
  return look === 'typed' ? null : { italic: look === 'italic' || look === 'both' || look === 'raised', dash: look === 'dash' || look === 'both', sup: look === 'raised' };
}

/**
 * The prefix letters of alkyl groups in some text: the letter's index, and whether a dash follows
 * it. A prefix counts at the start, after a non-letter (N(iPr)2, 2nBu) or after a capital
 * (OtBu, PtBu3), and only before Pr or Bu that ends the group (not t-Butyl).
 */
export function alkylPrefixes(text: string): { at: number; dash: boolean }[] {
  const out: { at: number; dash: boolean }[] = [];
  for (const m of text.matchAll(notAfter(/([nist])(-?)(?=(?:Pr|Bu)(?![a-z]))/g, /[a-z]/))) out.push({ at: m.index!, dash: !!m[2] });
  return out;
}

/**
 * Whether a dash may go after (or come out from after) the prefix at `at`: not where the letter
 * before and the prefix would read as an element (Pt-Bu, Ni-Pr, Si-Pr, Os-Bu), either way.
 */
export function dashFree(text: string, at: number): boolean {
  const before = text[at - 1];
  return !before || !/[A-Z]/.test(before) || elementNumber(before + text[at]) === undefined;
}

/**
 * A label (and its marks) in an alkyl look: a dash put in or taken out after each prefix of an
 * abbreviation it reads as (the t of OtBu, not of Ts), and the prefix marked italic ("/") or not.
 * The label is unchanged when the look is "as typed".
 */
export function styleLabel(label: string, marks?: LabelMarks, look: AlkylLook = alkylPrefs.look): { label: string; marks?: LabelMarks } {
  const want = alkylWants(look);
  const keep = { label, ...(marks ? { marks } : {}) };
  if (!want) return keep;
  // each prefix: whether it has a dash now, and whether the dash may change
  const at = new Map<number, { dash: boolean; free: boolean }>();
  for (const t of tokenize(label)) {
    if (t.kind !== 'nick' || t.at === undefined) continue;
    const fs = alkylPrefixes(t.text);
    // the abbreviation with its dashes as the look wants them: when that isn't an abbreviation too
    // (tBuDavePhos has no t-BuDavePhos, t-Bu-Xantphos no tBu-Xantphos), its dashes stay as typed
    let restyled = '';
    for (let i = 0; i < t.text.length; i++) {
      const f = fs.find((x) => x.at === i);
      restyled += t.text[i];
      if (!f) continue;
      const dash = dashFree(label, t.at + i) ? want.dash : f.dash;
      if (dash && !f.dash) restyled += '-';
      else if (!dash && f.dash) i++;
    }
    // (decided by reading: CO2tBu and CO2t-Bu, PnBu3 and Pn-Bu3 are the same groups and follow the
    // look; review F049)
    const free = restyled === t.text || sameReading(t.text, restyled);
    for (const f of fs) at.set(t.at + f.at, { dash: f.dash, free });
  }
  if (!at.size) return keep;
  const was = (marks ?? '').padEnd(label.length, '.');
  const restyle = (locked: boolean) => {
    let text = '', m = '';
    for (let i = 0; i < label.length; i++) {
      const p = at.get(i);
      if (p === undefined) { text += label[i]; m += was[i]; continue; }
      const had = p.dash;
      text += label[i];
      // (raised for ᵗBu; a prefix raised by an earlier look comes back down)
      m += withMark(was[i], { italic: want.italic, ...(want.sup ? { pos: 'up' as const } : readMark(was[i]).pos === 'up' ? { pos: 'auto' as const } : {}) });
      const dash = !locked && p.free && dashFree(label, i) ? want.dash : had;
      if (dash && !had) { text += '-'; m += '.'; }
      else if (!dash && had) i++;
    }
    return { label: text, ...(anyMarks(m) ? { marks: m } : {}) };
  };
  const out = restyle(false);
  // a whole label that is an abbreviation (tBuDavePhos, read only as a whole) keeps its spelling
  // unless the restyled one reads as the same group
  // (nor does the look turn a label into the name of another group, one of the person's own)
  // (nor a part of it, the CH2i-Pr of OCH2i-Pr)
  // (a salt, NaOCH2iPr, which no one graph has, by its pieces)
  if (out.label === label) return out;
  const same = NICKNAMES[label] || NICKNAMES[out.label] || labelGraph(label) ? sameReading(label, out.label) : samePieces(label, out.label);
  return same ? out : restyle(true);
}

/** Whether two spellings of a label are the same pieces in the same order, each abbreviation the same group. */
function samePieces(a: string, b: string): boolean {
  const s = tokenize(a), t = tokenize(b);
  return s.length === t.length && s.every((x, i) => x.kind === t[i].kind && x.count === t[i].count && (x.text === t[i].text || (x.kind === 'nick' && sameReading(x.text, t[i].text))));
}

/**
 * Whether two spellings of a label read as the same group (CO2tBu and CO2t-Bu), so a look may
 * change one into the other. A spelling that the abbreviation table knows only as a name, with
 * no reading of its own (a ligand listed by its paper's spelling), counts as different, as does
 * one that isn't read at all. Compared as structures (sameGroup), so a meta and a para isomer of
 * one group stay different, and a ring written aromatic or with alternating bonds is the same.
 */
function sameReading(a: string, b: string): boolean {
  const k = a + '\u0000' + b;
  let same = SAME_READING.get(k);
  if (same === undefined) {
    const ga = labelGraph(a), gb = labelGraph(b);
    same = !!ga && !!gb && sameGroup(ga, gb);
    // (labels are styled each time they are drawn: the answers are kept, a few hundred at most)
    if (SAME_READING.size > 2000) SAME_READING.clear();
    SAME_READING.set(k, same);
  }
  return same;
}

/** Pieces with the hand-set marks applied, split where a mark changes how a character sits. */
export function markPieces(pieces: Piece[], marks: LabelMarks): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    if (p.at === undefined) { out.push(p); continue; }
    [...p.text].forEach((ch, k) => {
      const m = readMark(marks[p.at! + k]);
      const sup = m.pos === 'up' ? true : m.pos === 'auto' ? !!p.sup : false;
      const sub = m.pos === 'down' ? true : m.pos === 'auto' ? !!p.sub : false;
      const bold = m.bold || !!p.bold;
      const italic = m.italic || !!p.italic;
      const underline = m.underline || !!p.underline;
      const last = out[out.length - 1];
      if (k > 0 && last && !!last.sup === sup && !!last.sub === sub && !!last.italic === italic && !!last.bold === bold && !!last.underline === underline) last.text += ch;
      else out.push({ text: ch, at: p.at! + k, ...(sup ? { sup } : {}), ...(sub ? { sub } : {}), ...(italic ? { italic } : {}), ...(bold ? { bold } : {}), ...(underline ? { underline } : {}) });
    });
  }
  return out;
}

/** Whether labels show R numbers raised (R¹, OR¹², CO₂R¹): set from Settings ▸ Drawing (the same object as rNumberPrefs). */
export const labelPrefs = rNumberPrefs;


/** How an atom's label raises its characters: R numbers (from the file, or by the preference) and marks set by hand. */
export function labelLook(a: { label: string | null; supDigits?: boolean; labelMarks?: string; centred?: boolean; stacked?: 'up' | 'down'; stackedLoose?: boolean }): { supDigits?: boolean; marks?: LabelMarks; centred?: boolean; stacked?: 'up' | 'down'; stackedLoose?: boolean } {
  // (R numbers go up by the setting token by token, unless the label's own, from its file, says otherwise)
  return { ...(a.supDigits !== undefined ? { supDigits: a.supDigits } : {}), ...(a.labelMarks && a.label ? { marks: a.labelMarks } : {}), ...(a.centred ? { centred: true } : {}), ...(a.stacked ? { stacked: a.stacked } : {}), ...(a.stacked && a.stackedLoose ? { stackedLoose: true } : {}) };
}

/** The label's pieces in reading order, as `layoutLabel` shows them (for the typing box). */
export function labelPieces(label: string, supDigits: boolean | undefined, marks?: LabelMarks): Piece[] {
  return shownTokens(label).flatMap((t) => tokenPieces(t, supDigits, marks));
}

export interface LabelSpec {
  /** Tokens in reading order with the bonded token first. */
  tokens: Token[];
  /** Hydrogens shown on the label (automatic labels only). */
  hCount: number;
  charge: number;
  /** Numbers after R groups raised (R¹: true) or on the line (false), as in the file the label came from; not set, R numbers follow Settings ▸ Drawing. */
  supDigits?: boolean;
  /** Characters raised or lowered by hand. */
  marks?: LabelMarks;
  /** Centre the whole label on the atom (a label on one line with no hydrogens or charge). */
  centred?: boolean;
  /** Stack the label above or below the atom, one piece per line. */
  stacked?: 'up' | 'down';
  /** Its lines 1.15 of the size apart (ChemDraw's LineHeight auto). */
  stackedLoose?: boolean;
  /** A mass number drawn raised before the element's symbol (¹³C, ¹⁸OH), on an automatic label. */
  isotope?: number;
  /**
   * Which of `tokens` the mass number goes before, on a typed label: the attaching atom's (the C of
   * H2C, the O of MeO). 0 or not set: the first token, where the atom sits.
   */
  isoAt?: number;
}

/**
 * The atom a label joins by, for a mass number kept on the drawn atom: the label read without what a
 * mass number doesn't depend on, the mass numbers and charges written inside it (CH2¹³CH3,
 * CH2NH2+CH3) and an R's *.
 */
export const massHead = (label: string): MiniAtom | undefined =>
  labelGraph(label.replace(/([A-Za-z0-9(=≡])[⁰¹²³⁴⁵⁶⁷⁸⁹]+(?=[A-Z])/g, '$1').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]*[+−](?=[A-Z(])/g, '').replace(/R\*$/, 'R'))?.atoms[0];

/**
 * The element of a labeled atom as a CDXML file gives it. A label that is a group (OCD3, ND2) has no
 * element of its own there: carbon, but the element of the atom it joins by when the node has a mass
 * number, which is that atom's (¹⁸O of OD, ¹⁵N of NHD). Not one a drawn carbon can have (¹¹C to ¹⁴C),
 * nor one that element can't: those say nothing about it (the writer notes the element, cdxml-more.ts).
 */
export function fileLabelZ(a: { label?: string | null; group?: string; isotope?: number }): number {
  const m = a.isotope ?? 0;
  if (!a.label || m < 15) return 6;
  const head = a.group ? atomLabelGraph(a)?.atoms[0] : massHead(a.label);
  return head && !head.dummy && head.z > 1 && m >= head.z && m <= 3 * head.z ? head.z : 6;
}

/** A raised digit or sign as a plain one. */
const plainSign = (c: string): string => '0123456789+−'['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'.indexOf(c)] ?? c;

/** The charge after a label's closing bracket, plain, raised or after a caret, in a match: the text before it, and its number and signs. */
const shownCharge = (label: string): RegExpExecArray | null => /^(.*\])\^?([\d⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}[+\-−⁺⁻]{1,4})$/.exec(label);

/** The charge a label that can't be read says after its closing bracket, −4 for [ZnTPPS4]4−; 0 for none. */
export function unreadCharge(label: string): number {
  const m = tokenize(label).length ? null : shownCharge(label.trim());
  if (!m) return 0;
  const said = [...m[2]].map(plainSign).join(''), n = parseInt(said, 10), signs = said.replace(/^\d+/, '');
  return (signs[0] === '+' ? 1 : -1) * (Number.isNaN(n) ? signs.length : n);
}

/** A label's tokens as it is drawn: one that can't be read at all, ZnTPPS4, as its letters with the numbers after them. */
function shownTokens(label: string): Token[] {
  const read = tokenize(label);
  if (read.length || !label.trim()) return read;
  // (a charge at its end is raised, with the number after a bracket, [ZnTPPS4]4−, however it is typed)
  const [, body, charge] = shownCharge(label) ?? /^(.*[^+\-−⁺⁻])([+\-−⁺⁻]{1,4})$/.exec(label) ?? ['', label, ''];
  const out: Token[] = [];
  for (const m of body.matchAll(/\D+|\d+/g)) {
    const last = out[out.length - 1];
    // (a number that starts with 0 stays as typed: ZnTPPS04)
    if (last && /^[1-9]\d{0,5}$/.test(m[0])) { last.count = Number(m[0]); last.explicit = true; last.countAt = m.index; }
    else out.push({ kind: 'other', text: m[0], count: 1, charge: '', at: m.index });
  }
  const last = out[out.length - 1];
  if (last && charge) { last.charge = [...charge].map(plainSign).join(''); last.chargeAt = label.length - charge.length; }
  return out;
}

/** Tokens to show for an atom: its custom label, or element + hydrogens. Null = no label (plain carbon). */
export function labelSpec(z: number, label: string | null, charge: number, isotope: number, bondOrderSum: number, degree: number, showCharge = true, showCarbon = false): LabelSpec | null {
  const shown = showCharge ? charge : 0;
  if (label) {
    // the atom's own mass number (a ¹³C typed CH2) is drawn when the atom that joins the label to
    // the structure is the atom's element and the label doesn't give a mass of its own, as the
    // molfile writer writes it on that atom (not on OMe on a carbon, which joins by its O)
    const head = isotope > 0 ? massHead(label) : undefined;
    const own = !!head && !head.dummy && !head.iso && labelMarksGoTo(z, head.z, label, isotope);
    const tokens = shownTokens(label);
    // (or on an atom inside the label, the O of CH2OH or the C of H3CO, before its own symbol there)
    const inner = !own && head && !head.dummy && z > 1 ? labelGraph(label)?.atoms : undefined;
    const at = inner ? labelIsotopeAtom(label, z, inner.map((x) => x.z), isotope) : -1;
    const sym = at > 0 && !inner![at].iso ? tokens.findIndex((t) => t.kind === 'el' && t.text === SYMBOLS[z]) : -1;
    // (the first symbol, the Cl of ClCH2, counts: the label joins by its CH2)
    if (sym >= 0) return { tokens, hCount: 0, charge: shown, isotope, isoAt: sym };
    return { tokens, hCount: 0, charge: shown, ...(own ? { isotope, isoAt: isotopeToken(label, tokens, head.z) } : {}) };
  }
  if (z === 6 && degree > 0 && isotope === 0 && !showCarbon) return null;
  const h = hasImplicitH(z) ? implicitHydrogens(z, bondOrderSum, charge) : 0;
  // (deuterium and tritium by their own symbols, D and T)
  const dt = z === 1 && (isotope === 2 || isotope === 3);
  const sym = dt ? (isotope === 2 ? 'D' : 'T') : SYMBOLS[z] ?? '?';
  // any other mass number is written raised before the symbol (IUPAC Red Book, 2005: ¹³C, ¹⁸O)
  return { tokens: [{ kind: 'el', text: sym, count: 1, charge: '' }], hCount: h, charge: shown, ...(isotope > 0 && !dt ? { isotope } : {}) };
}

/**
 * The token of a typed label that stands for the atom joining it to the structure, which a mass
 * number goes just before (IUPAC Red Book, 2005, IR-3.2: the mass number as the left upper index
 * of the nuclide's symbol): the element's first token when only hydrogens come before it (CH2,
 * H2C, HN), else its last (NC, MeO, BocHN, MeO2C, all written to end at the joining atom). A label
 * with no token for the element (Me, Ph on a ¹³C: the maintainer's choice) has its mass number
 * before the whole label, ¹³Me, as the molfile writer puts it on the group's first atom.
 */
function isotopeToken(label: string, tokens: Token[], z: number): number {
  const sym = SYMBOLS[z];
  const at = tokens.map((t, i) => (t.kind === 'el' && t.text === sym ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return 0;
  // (with the element written more than once, H3CCO or CH3CO, the one read as the joining atom, where that can be told)
  const joins = at.length > 1 ? at.find((i) => tokens[i].at !== undefined && labelAtomAt(label, 1, tokens[i].at!, 0) === 0) : undefined;
  if (joins !== undefined) return joins;
  if (tokens.slice(0, at[0]).every((t) => t.kind === 'el' && t.text === 'H')) return at[0];
  return at[at.length - 1];
}

/**
 * A label's atoms and bonds as one string, for telling two spellings of the same group apart: each atom
 * is named by its element, hydrogens and charge, then by the names of its neighbors and the bonds to
 * them, again and again until a name stands for the whole of what is round the atom (Weisfeiler and
 * Lehman, 1968, as chemical codes use it). Two labels print alike only if their atoms are joined alike,
 * with the atom that joins the structure printed first. Null for a label that can't be read.
 */
function graphPrint(g: MiniGraph | null): string | null {
  if (!g || !g.atoms.length || g.atoms.length > MAX_LABEL_ATOMS) return null;
  const near: { at: number; order: number }[][] = g.atoms.map(() => []);
  for (const b of g.bonds) {
    if (!near[b.a] || !near[b.b]) return null;
    near[b.a].push({ at: b.b, order: b.order });
    near[b.b].push({ at: b.a, order: b.order });
  }
  let names = g.atoms.map((a) => `${a.z}h${a.hCount ?? ''}c${a.charge ?? 0}${a.dummy ? 'd' : ''}`);
  // (as many rounds as there are atoms: by then a name holds the whole graph round its atom)
  for (let round = 0; round < g.atoms.length; round++) {
    names = names.map((name, i) => `${name}(${near[i].map((n) => `${n.order}${names[n.at]}`).sort().join('')})`.slice(0, 2000));
  }
  return `${names[0]}|${[...names].sort().join(',')}|${g.bonds.length}`;
}

/**
 * A typed label respelled so that the atom joining it to the structure is written first: OMe for MeO,
 * CN for NC, OCH3 for H3CO, NHBoc for BocHN, CO2Me for MeO2C, OH for HO. A label is laid out from its
 * first token, which is the one its bond meets, so a label written to end at its joining atom meets
 * the bond at its far end instead. The joining atom is the one the label reader joins by, not the
 * atom's own element, which a typed label takes from its first token. Null where the label is read
 * from its first token already, where its tokens can't be reordered with certainty (text that is not
 * a formula, brackets, hyphens, a charge or a mass number written in it, a joining atom written
 * anywhere but last), where the new spelling would start with the symbol of another element (NiPr2
 * for iPr2N reads as nickel), or where it would not read as the same group.
 */
export function labelFromJoiningAtom(label: string): string | null {
  const t = label.trim();
  if (!t || t.length > 40 || !/^[A-Za-z][A-Za-z\d]*$/.test(t)) return null;
  const was = labelGraph(t, 1);
  const z = was?.atoms[0]?.z;
  if (!z) return null;
  const tokens = shownTokens(t);
  const j = tokens.length > 1 ? isotopeToken(t, tokens, z) : 0;
  // (only a label written to end at its joining atom: any other is laid out from that atom already)
  if (j !== tokens.length - 1 || j < 1) return null;
  if (tokens.some((x) => (x.kind !== 'el' && x.kind !== 'nick') || x.charge || x.mass !== undefined || x.far !== undefined || x.rNum)) return null;
  const join = tokens[j];
  if (join.kind !== 'el' || join.count > 1) return null;
  const isH = (x: Token) => x.kind === 'el' && x.text === 'H';
  // (hydrogens are written on one atom of an element that can have them: the H3 of CH3O or H3CO is the
  // carbon's, while those beside an abbreviation or a pair of halogens, the H of BocHN or Cl2HC, are the
  // joining atom's)
  const takesH = (x: Token) => x.kind === 'el' && hasImplicitH(elementNumber(x.text) ?? 0);
  const units: { el: Token; hs: Token[] }[] = [];
  let waiting: Token[] = [];
  const last = () => units[units.length - 1];
  for (const x of tokens.slice(0, j)) {
    if (isH(x)) { if (units.length && takesH(last().el) && last().el.count === 1 && !waiting.length) last().hs.push(x); else waiting.push(x); continue; }
    if (waiting.length && takesH(x)) { units.push({ el: x, hs: waiting }); waiting = []; continue; }
    units.push({ el: x, hs: [] });
  }
  const count = (x: Token) => (x.count > 1 ? String(x.count) : '');
  const hs = (list: Token[]) => list.map((h) => `H${count(h)}`).join('');
  const written = units.reverse().map((u) => u.el.text + count(u.el) + hs(u.hs)).join('');
  // (the joining atom's own hydrogens go straight after it, NHBoc, CHCl2 and OH)
  const out = join.text + hs(waiting) + written;
  if (out === t) return null;
  // (a spelling whose first two letters are another element's symbol is not written: NiPr2, CoMe)
  const two = elementNumber(out.slice(0, 2));
  if (two !== null && two !== undefined && two !== z && join.text.length === 1) return null;
  // (and only where it is read as the group it was, the same atoms joined the same way)
  const print = graphPrint(was);
  return print && print === graphPrint(labelGraph(out, 1)) ? out : null;
}

/**
 * A bond as a label's layout sees it: the way it leaves the atom and, when known, its length,
 * how far its lines reach either side, and whether the atom at its far end shows a label too.
 */
export interface LabelBond {
  x: number; y: number; len?: number; spread?: number; far?: boolean;
  /** The rings the bond is in, as their atoms' places from the atom (looked up only for a charge kept outside rings). */
  rings?: Vec[][];
  /** How far to the side each line of a multiple bond runs, along the normal of the way it leaves (for a charged atom). */
  lines?: number[];
  /** How much further to each side than a plain line the bond is drawn at this atom (a wedge's wide end). */
  wide?: number;
  /** Where the sign of a charged atom at the far end is, from this atom: this atom's charge keeps off it. */
  sign?: Rect[];
  /** What is drawn past the far end, from this atom, which this atom's charge keeps off: the far atom's other bonds (half as wide as `half`), and the letters there. */
  beyond?: { bonds: { from: Vec; to: Vec; half: number }[]; letters: Rect[] };
  /** The lobes of the orbitals on this atom, which its charge keeps off (on its first bond). */
  lobes?: Rect[];
  /** The lobes of other atoms that lie over this one: its charge keeps off them where there is a place. */
  lobesNear?: Rect[];
}

/** Whether an atom shows a charge in its label: its own, or one typed at the end of its label (O-, CO2-, NMe3+). */
const showsSign = (a: Atom): boolean => (!!a.charge && !a.hideCharge) || (!a.attach && !a.multi && /[+\-−]$/.test(a.label ?? ''));

/**
 * Where charges go in labels (Settings ▸ Structure Drawing), app settings not saved with drawings.
 * `clear`: a charge a bond would run into moves to a clear place, so the bond keeps its length (off:
 * it stays raised after the label and the bond is cut short, as in ChemDraw). `outside`: the charge of
 * a ring atom goes outside its rings.
 */
export const chargePrefs: { clear: boolean; outside: boolean } = { clear: false, outside: false };

/** Where the sign of an atom's charge is, from the atom, before it gives way to a neighbor's; null when its label shows none. */
function signOf(n: Atom, lay: LabelLayout | null): Rect[] | null {
  if (n.attach || n.multi || !lay) return null;
  const r = lay.runs[lay.charge ?? lay.typedCharge ?? -1];
  return r ? chargeInk(r.text, r.dx, r.dy, r.size, (t, z) => arialWidth(t, z)) : null;
}

/** An atom's label as it is laid out by itself, for what a neighbor's charge keeps off; null when it shows none. */
function plainLayout(doc: Doc, n: Atom): LabelLayout | null {
  if (n.bare && !n.label && doc.degree(n.id) === 0) return null;
  const spec = labelSpec(n.z, n.label, n.charge, n.isotope, doc.valenceSum(n.id), doc.degree(n.id), !n.hideCharge, !!n.showCarbon);
  return spec && layoutLabel(Object.assign(spec, labelLook(n)), labelBonds(doc, n, false), doc.style.labelSize * (n.s ?? 1), (t, z) => arialWidth(t, z), n.just);
}

/** The letters of a label, without its charge, from the atom `a`. */
const lettersFrom = (n: Atom, lay: LabelLayout | null, a: Atom): Rect[] => (n.attach || n.multi ? [] : (lay?.boxes ?? []).filter((_, i) => i !== (lay!.charge ?? lay!.typedCharge)))
  .map((r) => ({ x1: r.x1 + n.x - a.x, y1: r.y1 + n.y - a.y, x2: r.x2 + n.x - a.x, y2: r.y2 + n.y - a.y }));

/** What is drawn past a neighbor `n` of `a` (LabelBond.beyond); of one with more than 12 bonds, only its own letters. */
function beyondOf(doc: Doc, a: Atom, n: Atom, own: LabelLayout | null, gap: number): NonNullable<LabelBond['beyond']> {
  const out: NonNullable<LabelBond['beyond']> = { bonds: [], letters: lettersFrom(n, own, a) };
  if (doc.degree(n.id) > 12) return out;
  for (const bid of doc.adj.get(n.id) ?? []) {
    const b = doc.bonds.get(bid), o = b && doc.atoms.get(b.a1 === n.id ? b.a2 : b.a1);
    if (!b || !o || o.id === a.id) continue;
    out.bonds.push({ from: { x: n.x - a.x, y: n.y - a.y }, to: { x: o.x - a.x, y: o.y - a.y }, half: Math.max(bondEndHalf(doc.style, b, n.id), bondEndHalf(doc.style, b, o.id)) + (b.order >= 1.5 ? gap : 0) });
    if (!doc.bondBetween(o.id, a.id)) for (const r of lettersFrom(o, plainLayout(doc, o), a)) out.letters.push(r);
  }
  return out;
}

/** The bonds round an atom, for laying out its label. */
export function labelBonds(doc: Doc, a: Atom, signs = true, lobes?: LobeRoom): LabelBond[] {
  const out: LabelBond[] = [];
  const k = a.s ?? 1, shown = showsSign(a);
  const gap = doubleBondGap(doc.style) * k;
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid);
    const n = b && doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
    if (!b || !n) continue;
    const l = Math.hypot(n.x - a.x, n.y - a.y);
    if (l < 1e-9) { out.push({ x: 0, y: 0, len: 0 }); continue; }
    // a double bond's second line can sit either side, so count it both ways
    const far = !!n.label || n.z !== 6 || !!n.showCarbon || !!n.isotope;
    const half = bondEndHalf(doc.style, b, a.id), wide = Math.max(0, half - (doc.style.lineWidth * k) / 2);
    out.push({ x: (n.x - a.x) / l, y: (n.y - a.y) / l, len: l, spread: half + (b.order >= 1.5 ? gap : 0), far, ...(wide > 0 ? { wide } : {}) });
    const lines = shown ? lineOffsets(doc, b, a, gap) : undefined;
    if (lines) out[out.length - 1].lines = lines;
    // (of two charged atoms the later one gives way, so they don't both move)
    const theirs = signs && shown ? plainLayout(doc, n) : null;
    if (signs && shown) out[out.length - 1].beyond = beyondOf(doc, a, n, theirs, gap);
    if (shown && out.length === 1) { const { own, near } = lobes ?? lobesOn(doc, a); if (own.length) out[0].lobes = own; if (near.length) out[0].lobesNear = near; }
    if (theirs && showsSign(n) && n.id < a.id) {
      const sign = signOf(n, theirs);
      if (sign) out[out.length - 1].sign = sign.map((r) => ({ x1: r.x1 + n.x - a.x, y1: r.y1 + n.y - a.y, x2: r.x2 + n.x - a.x, y2: r.y2 + n.y - a.y }));
    }
    if (chargePrefs.outside && shown && doc.degree(a.id) > 1 && doc.degree(n.id) > 1) {
      // (rings of up to 8 atoms, as far as a change to one redraws the label)
      const rings = ringsThroughBond(doc, bid);
      if (rings.length) out[out.length - 1].rings = rings.map((ring) => ring.map((id) => { const o = doc.atoms.get(id)!; return { x: o.x - a.x, y: o.y - a.y }; }));
    }
  }
  return out;
}

export interface GlyphRun {
  text: string;
  /** Left of the run, relative to the atom position. */
  dx: number;
  /** Baseline, relative to the atom position. */
  dy: number;
  size: number;
  /** Set in italics (the t of tBu, when asked for). */
  italic?: boolean;
  /** Set in bold, when the rest of the label needn't be. */
  bold?: boolean;
  /** Underlined. */
  underline?: boolean;
  /** Where its text starts in the label text (none for automatic hydrogens and the charge). */
  at?: number;
}

export interface LabelLayout {
  runs: GlyphRun[];
  /** The room each run takes, relative to the atom (bonds stop at the letters themselves: label-ink.ts). */
  boxes: { x1: number; y1: number; x2: number; y2: number }[];
  /** Which of the runs (and boxes) is the charge, when one is shown after the label. */
  charge?: number;
  /** Which of them is a charge typed at the end of the label (O-, CO2-, NMe3+): text of the label, which bonds keep off as they do off the atom's own charge. */
  typedCharge?: number;
  /** The middle of the label is on the atom, not a letter of it: a bond stops at whichever letters it comes to. */
  centred?: boolean;
  /** Set in bold (measured and drawn so). */
  bold?: boolean;
}

/** Width of label text at a size; `look` says when a piece is bold or italic by hand (wider or slanted). */
export type Measure = (text: string, size: number, look?: { bold?: boolean; italic?: boolean }) => number;
const lookArg = (p: Piece) => (p.bold || p.italic ? { ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}) } : undefined);

export const SUB_SCALE = 0.75;
export const CAP = 0.716; // Arial cap height as a fraction of the font size

/**
 * A label typed as an element and its hydrogens ("NH", "NH2", "OH") laid out as if the H were
 * automatic, so a typed NH in a ring stacks its H below or above the N, as ChemDraw does, rather
 * than running across a bond (issue #407). Labels with hand-raised characters are left alone.
 */
export function typedH(spec: LabelSpec): LabelSpec {
  const [el, h] = spec.tokens;
  if (spec.tokens.length !== 2 || spec.hCount || spec.marks) return spec;
  if (el.kind !== 'el' || el.text === 'H' || el.count !== 1 || el.charge) return spec;
  if (h.kind !== 'el' || h.text !== 'H' || h.charge) return spec;
  return { ...spec, tokens: [el], hCount: h.count };
}

/**
 * A label stacked above or below (Center alignment, or ChemDraw's Above and Below) goes on the
 * side away from its bonds: once the structure is turned or flipped over (#520), or a file says
 * Above for an NH whose bonds go up, the H would sit on the bonds, inside the ring.
 */
export function fitStacked<T extends { stacked?: 'up' | 'down' }>(spec: T, bondDirs: { x: number; y: number }[]): T {
  if (!spec.stacked || bondDirs.length === 0) return spec;
  let sy = 0;
  for (const d of bondDirs) sy += d.y;
  // y points down: bonds going up (sy < 0) leave room below, and the other way round
  const toward = spec.stacked === 'up' ? -sy : sy;
  return toward > 0.25 ? { ...spec, stacked: spec.stacked === 'up' ? 'down' : 'up' } : spec;
}

/** The elements hydrogen comes before in a formula: oxygen, sulfur, selenium, tellurium and the halogens. */
const AFTER_H = new Set(['O', 'S', 'Se', 'Te', 'F', 'Cl', 'Br', 'I', 'At']); // duplicate-ok: an order in formulas, not the NMR panel's atoms whose H exchanges (which has N)

/**
 * Is this the automatic label of an atom with no bonds that is written hydrogen first: HCl, H2O, H2S,
 * HS−, H3O+? IUPAC Red Book 2005, IR-4.4.2.1: the symbols go in the order of its Table VI, hydrogen
 * after nitrogen and carbon (NH3, CH4) and before the elements of groups 16 and 17. OH− and OH• stay
 * as usually written, which the book allows (IR-4.4.3.1). A label typed by hand stays as typed.
 */
export function loneHydrogenFirst(spec: LabelSpec, bonds: number): boolean {
  const [el] = spec.tokens;
  return bonds === 0 && spec.hCount > 0 && spec.tokens.length === 1 && el.count === 1 && AFTER_H.has(el.text) && !(el.text === 'O' && spec.hCount === 1);
}

/** Hydronium on its own (and its sulfur and selenium likes): H3O⁺, whose direction the CDXML writer tells other programs. */
export const hydronium = (spec: LabelSpec, bonds: number): boolean => spec.hCount === 3 && loneHydrogenFirst(spec, bonds);

/**
 * Which way a label runs from its atom: to the right (OH), to the left (HO), or with the
 * H stacked above or below (the NH of a ring).
 *
 * This follows what ChemDraw 25 showed for NH and OH at many bond angles. Add up the
 * directions of the bonds. When that sum points within 22.5° of straight up or down and the
 * atom has two or more bonds, the H is stacked on the opposite side (pyrrole's NH below).
 * Otherwise the label runs right, or left when the sum leans right at all (HO with a bond 5°
 * right of vertical). When the bonds cancel out (a straight line through the atom), the H
 * goes on the first free side of right, left, above, below. An atom with no bonds is written as
 * in a formula (loneHydrogenFirst).
 */
export function labelDir(spec: LabelSpec, bondDirs: { x: number; y: number }[], just: 'auto' | 'left' | 'right' = 'auto'): 'right' | 'left' | 'up' | 'down' {
  spec = fitStacked(spec, bondDirs);
  if (spec.stacked) return spec.stacked;
  if (just === 'left') return 'left';
  if (just === 'right') return 'right';
  if (loneHydrogenFirst(spec, bondDirs.length)) return 'left';
  spec = typedH(spec);
  let sx = 0, sy = 0;
  for (const d of bondDirs) { sx += d.x; sy += d.y; }
  const EPS = 1e-3; // saved coordinates are rounded, so smaller differences mean nothing
  const stack = bondDirs.length >= 2 && spec.tokens.length === 1 && spec.hCount > 0;
  if (Math.hypot(sx, sy) < EPS) {
    if (!bondDirs.some((d) => d.x > 0.7)) return 'right';
    if (!bondDirs.some((d) => d.x < -0.7)) return 'left';
    if (!stack) return 'right';
    const way = bondDirs.some((d) => d.y < -0.7) ? 'down' : 'up', other = way === 'up' ? 'down' : 'up';
    return bondDirs.length > 2 && !freeSide(way, bondDirs) && freeSide(other, bondDirs) ? other : way;
  }
  if (stack && Math.abs(sx) < Math.tan(Math.PI / 8) * Math.abs(sy) - EPS) {
    const way = sy > 0 ? 'up' : 'down';
    return bondDirs.length > 2 && !freeSide(way, bondDirs) ? (['right', 'left', way === 'up' ? 'down' : 'up'] as const).find((s) => freeSide(s, bondDirs)) ?? way : way;
  }
  return sx > EPS ? 'left' : 'right';
}

/**
 * Whether an H on this side of its atom is clear of every bond. Asked only of a stacked H with three bonds or more, where
 * two bonds on one side can outweigh the one on the other that the H would be drawn on (NH⁺ with bonds at 75° and 105°
 * below and one straight up); for two bonds the side is as ChemDraw chooses it.
 */
function freeSide(side: 'right' | 'left' | 'up' | 'down', bondDirs: { x: number; y: number }[]): boolean {
  // (the H's box is about as far from the atom as it is wide beside it, and nearly twice as far above or below)
  const flat = side === 'left' || side === 'right', sign = side === 'left' || side === 'up' ? -1 : 1;
  return !bondDirs.some((d) => (flat ? sign * d.x > 0.64 : sign * d.y > 0.84));
}

/**
 * The tokens after a label's first in reading units, a bracketed group and its count (the
 * "(t-Bu)2" of P(t-Bu)2, the "(OH)2" of B(OH)2) as one, or null if the label has other punctuation in it.
 */
function bracketUnits(tail: Token[]): Token[][] | null {
  const units: Token[][] = [];
  for (let i = 0; i < tail.length; i++) {
    const t = tail[i];
    if (t.kind !== 'other') { units.push([t]); continue; }
    if (t.text !== '(') return null;
    // the formula inside the brackets: one abbreviation (t-Bu) or elements and abbreviations (OH, OMe)
    let j = i + 1;
    while (j < tail.length && tail[j].kind !== 'other') j++;
    if (j === i + 1 || tail[j]?.text !== ')') return null;
    units.push(tail.slice(i, j + 1));
    i = j;
  }
  return units;
}

/**
 * Lay out a label. `bondDirs` are unit vectors from the atom to its neighbours, with the bonds'
 * lengths when known (so a charge can move out of the way of a short bond).
 * Follows ChemDraw's automatic justification: the bonded atom sits on the atom
 * position, and the rest of the label runs away from the bonds (p. 46).
 */
export function layoutLabel(spec: LabelSpec, bondDirs: LabelBond[], size: number, measure: Measure, just: 'auto' | 'left' | 'right' = 'auto'): LabelLayout {
  // (before typedH, which makes a typed SH2 look like an automatic one)
  const dir = labelDir(spec, bondDirs, just);
  spec = fitStacked(typedH(spec), bondDirs);
  const head = spec.tokens[0];
  const tail = spec.tokens.slice(1);
  const hTok: Token | null = spec.hCount > 0 ? { kind: 'el', text: 'H', count: spec.hCount, charge: '' } : null;
  const chargeText = spec.charge ? (Math.abs(spec.charge) > 1 ? String(Math.abs(spec.charge)) : '') + (spec.charge > 0 ? '+' : '−') : '';

  const runs: GlyphRun[] = [];
  const boxes: LabelLayout['boxes'] = [];
  // the charge goes on last, once the rest of the label is in place
  let chargeAt = 0;
  const pushCharge = (x: number) => { chargeAt = x; };
  const baseline = (CAP * size) / 2;
  const subSize = size * SUB_SCALE;

  const pieceWidth = (p: Piece) => measure(p.text, p.sub || p.sup ? subSize : size, lookArg(p));
  const pushPieces = (pieces: Piece[], x: number): number => {
    for (const p of pieces) {
      const s = p.sub || p.sup ? subSize : size;
      const dy = baseline + (p.sub ? size * 0.22 : p.sup ? -size * 0.42 : 0);
      const w = measure(p.text, s, lookArg(p));
      runs.push({ text: p.text, dx: x, dy, size: s, ...(p.italic ? { italic: true } : {}), ...(p.bold ? { bold: true } : {}), ...(p.underline ? { underline: true } : {}), ...(p.at !== undefined ? { at: p.at } : {}) });
      boxes.push({ x1: x, y1: dy - CAP * s, x2: x + w, y2: dy + (p.sub ? 0.1 * s : 0) });
      x += w;
    }
    return x;
  };

  // Head token: its first character is centred on the atom.
  const sd = spec.supDigits, mk = spec.marks;
  // a mass number goes before the head's symbol (headIso), or raised before another token's
  // (isoTok: the C of H2C on a ¹³C)
  const headIso = spec.isotope && !spec.isoAt ? spec.isotope : 0;
  let isoTok: Token | undefined = spec.isotope && spec.isoAt ? spec.tokens[spec.isoAt] : undefined;
  const piecesOf = (t: Token): Piece[] => (t === isoTok ? [{ text: String(spec.isotope), sup: true }, ...tokenPieces(t, sd, mk)] : tokenPieces(t, sd, mk));
  const headPieces = tokenPieces(head, sd, mk);
  const firstCharW = measure(head.text[0] ?? '', size); // (an atom with no symbol: an empty label)
  const headX = -firstCharW / 2;

  // where the head's first piece starts (its mass number goes just before it)
  let headAt: number | undefined;
  if (dir === 'right' || dir === 'up' || dir === 'down') {
    headAt = headX;
    let x = pushPieces(headPieces, headX);
    if (dir === 'right' && hTok) x = pushPieces(tokenPieces(hTok), x);
    if (spec.stacked && dir !== 'right') {
      // stacked as ChemDraw draws it: hydrogens, then each piece, on lines of their own lined up on
      // the left edge of the atom symbol; a charge stays by the symbol
      if (chargeText) pushCharge(x);
      let line = 0;
      for (const t of hTok ? [hTok, ...tail] : tail) {
        const start = runs.length;
        pushPieces(piecesOf(t), headX);
        const yOff = (dir === 'up' ? -1 : 1) * size * (spec.stackedLoose ? 1.15 : 1) * ++line;
        for (let i = start; i < runs.length; i++) runs[i].dy += yOff;
        for (let i = start; i < boxes.length; i++) { boxes[i].y1 += yOff; boxes[i].y2 += yOff; }
      }
    } else {
      for (const t of tail) x = pushPieces(piecesOf(t), x);
      if (chargeText) pushCharge(x);
      if (hTok && dir !== 'right') {
        // stacked H above or below the atom (e.g. the NH of a ring)
        const w = pieceWidth({ text: 'H' }) + (hTok.count > 1 ? pieceWidth({ text: String(hTok.count), sub: true }) : 0);
        const yOff = dir === 'up' ? -size * 1.0 : size * 1.0;
        const start = runs.length;
        pushPieces(tokenPieces(hTok), -firstCharW / 2 + (firstCharW - w) / 2 + (hTok.count > 1 ? 0 : 0));
        for (let i = start; i < runs.length; i++) runs[i].dy += yOff;
        for (let i = start; i < boxes.length; i++) { boxes[i].y1 += yOff; boxes[i].y2 += yOff; }
      }
    }
  } else if (spec.tokens.some((t) => t.kind === 'other') && (head.kind === 'other' || !bracketUnits(tail))) {
    // Text that is not a formula ("(3,4)-MDP", "Aryl") is never reversed: ChemDraw keeps its
    // reading order and puts the last letter or digit on the atom.
    // (its mass number stays before its own symbol, ¹³CH=CH2, as the text does)
    if (headIso) isoTok = head;
    const pieces: Piece[] = [];
    for (const t of spec.tokens) pieces.push(...piecesOf(t));
    let x = 0, anchor = 0;
    for (const p of pieces) {
      // (its last letter or digit)
      let i = p.sub || p.sup ? -1 : p.text.length - 1;
      while (i >= 0 && !/[A-Za-z0-9]/.test(p.text[i])) i--;
      if (i >= 0) anchor = x + measure(p.text.slice(0, i), size) + measure(p.text[i], size) / 2;
      x += pieceWidth(p);
    }
    const end = pushPieces(pieces, -anchor);
    if (chargeText) pushCharge(end);
  } else {
    // Reversed: rest of the label to the left, abbreviations kept whole (THPO, not PHTO), and a
    // bracketed group with its count too ((t-Bu)2P, not )2t-Bu(P).
    // what is inside brackets reads backwards too ((HO)2B, (MeO)2HC), as ChemDraw writes it
    // a charge written at the end (CO2−, NMe3+) stays at the end, after the atom (O2C−, Me3N+),
    // not inside the reversed text
    const lastTok = tail[tail.length - 1];
    let endCharge: Piece[] = [];
    let units = bracketUnits(tail) ?? tail.map((t) => [t]);
    // (a charge on the closing bracket of a group, (HO)3B−, moves to the end too, as one on an atom does)
    if (lastTok?.charge && (lastTok.kind !== 'other' || /^[)\]]$/.test(lastTok.text))) {
      const bare = { ...lastTok, charge: '' };
      const full = tokenPieces(lastTok, sd, mk);
      endCharge = lastTok.chargeAt !== undefined ? full.filter((p) => p.at !== undefined && p.at >= lastTok.chargeAt!) : full.slice(tokenPieces(bare, sd, mk).length);
      units = units.map((u) => u.map((t) => (t === lastTok ? bare : t)));
      if (isoTok === lastTok) isoTok = bare;
    }
    const leftTokens: Token[] = units.reverse()
      .flatMap((u) => (u.length > 3 ? [u[0], ...u.slice(1, -1).reverse(), u[u.length - 1]] : u));
    const leftPieces: Piece[] = [];
    for (const t of leftTokens) leftPieces.push(...piecesOf(t));
    if (hTok) leftPieces.push(...tokenPieces(hTok));
    let w = 0;
    for (const p of leftPieces) w += pieceWidth(p);
    let headStart = headX;
    if (head.text.length > 1) {
      // A right-justified label ("Ph", "Boc", "Cl") meets the bond at its last letter, as in ChemDraw;
      // a numbered one (R1, Ar¹) at the last letter before its small number
      let hw = 0, small = 0, k = headPieces.length - 1;
      for (const p of headPieces) hw += pieceWidth(p);
      for (; k > 0 && (headPieces[k].sub || headPieces[k].sup); k--) small += pieceWidth(headPieces[k]);
      const last = small ? headPieces[k].text.slice(-1) : head.text[head.text.length - 1];
      headStart = measure(last, size) / 2 - (hw - small);
    }
    // (a mass number goes between the hydrogens and the symbol: H₃¹³C)
    const iso = headIso ? measure(String(headIso), subSize) : 0;
    pushPieces(leftPieces, headStart - w - iso);
    headAt = headStart;
    const x = pushPieces(endCharge, pushPieces(headPieces, headStart));
    if (chargeText) pushCharge(x);
  }
  if (headIso && headAt !== undefined) {
    // the mass number raised before the symbol, as a superscript is
    const text = String(headIso), w = measure(text, subSize), dy = baseline - size * 0.42;
    runs.push({ text, dx: headAt - w, dy, size: subSize });
    boxes.push({ x1: headAt - w, y1: dy - CAP * subSize, x2: headAt, y2: dy });
  }
  let charge: number | undefined;
  if (chargeText) {
    const spot = chargeSpot(chargeText, chargeAt, boxes, dir, bondDirs, size, measure);
    charge = runs.length;
    const s = subSize, w = measure(chargeText, s);
    runs.push({ text: chargeText, dx: spot.x, dy: spot.dy, size: s });
    boxes.push({ x1: spot.x, y1: spot.dy - CAP * s, x2: spot.x + w, y2: spot.dy });
  }
  // a centred label: the middle of its letters on the atom
  const centred = !!spec.centred && charge === undefined && runs.length && runs.every((r) => Math.abs(r.dy - runs[0].dy) < size);
  if (centred) {
    const x1 = minOf(boxes.map((b) => b.x1)), x2 = maxOf(boxes.map((b) => b.x2));
    const dx = -(x1 + x2) / 2;
    for (const r of runs) r.dx += dx;
    for (const b of boxes) { b.x1 += dx; b.x2 += dx; }
  }
  // (a charge typed at the end of the label, raised where the atom's own would be)
  let typedCharge: number | undefined;
  const typed = chargeText ? undefined : spec.tokens[spec.tokens.length - 1];
  // (the hyphen of a group's name on its own, "Me-", "t-" or "(CH2)n-", is no charge)
  const hyphen = typed?.charge === '-' && (typed.kind === 'generic' || (typed.kind === 'other' && !/^[)\]]$/.test(typed.text)) || (typed.kind === 'nick' && spec.tokens.length === 1));
  if (typed?.charge && typed.chargeAt !== undefined && !hyphen) {
    const i = runs.findIndex((r) => r.at === typed.chargeAt && r.size === subSize && /^\d{0,2}[+−]$/.test(r.text) && Math.abs(r.dy - (baseline - size * 0.42)) < 1e-6);
    if (i >= 0) {
      typedCharge = i;
      // (it moves only from beside the atom's own symbol: past more letters it is out of the bonds' way, and beside the atom it would read as another's)
      if (boxes.some((b, k) => k !== i && b.x1 <= 0 && Math.abs(b.x2 - runs[i].dx) < 1e-6 && Math.abs(runs[k].dy - baseline) < 1e-6)) {
        const spot = chargeSpot(runs[i].text, runs[i].dx, boxes.filter((_, k) => k !== i), dir, bondDirs, size, measure);
        const b = boxes[i], dx = spot.x - runs[i].dx, dy = spot.dy - runs[i].dy;
        runs[i] = { ...runs[i], dx: spot.x, dy: spot.dy };
        boxes[i] = { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy };
      }
    }
  }
  return { runs, boxes, charge, ...(centred ? { centred } : {}), ...(typedCharge !== undefined ? { typedCharge } : {}) };
}

/**
 * Where the ink of a charge is, for a run of it at (x, baseline dy) in size s, as boxes: the
 * two bars of a "+", the one of a "−" (a number is taken as a whole box). The signs are much
 * smaller than a capital letter, so a bond can pass close by without touching them.
 */
export function chargeInk(text: string, x: number, dy: number, s: number, measure: Measure): Rect[] {
  const w = measure(text, s);
  if (/\d/.test(text)) return [{ x1: x, y1: dy - CAP * s, x2: x + w, y2: dy }];
  // Arial's plus and minus are bars 0.07 of the size thick, 0.06 in from each side, across at
  // 0.35 of the size above the baseline; the plus's upright runs 0.12–0.59
  const x1 = x + 0.06 * s, x2 = x + w - 0.06 * s, mid = dy - 0.35 * s, t = 0.035 * s;
  const across = { x1, y1: mid - t, x2, y2: mid + t };
  if (!text.endsWith('+')) return [across];
  const cx = (x1 + x2) / 2;
  return [across, { x1: cx - t, y1: dy - 0.59 * s, x2: cx + t, y2: dy - 0.11 * s }];
}

/**
 * Where a label's charge goes. Its place is raised after the label (N⁺), as in ChemDraw, and a
 * bond that runs under it is cut short there. Only when that would leave almost nothing of a
 * bond, or of one line of a multiple bond (short bonds, or a label at the far end too: a bent
 * C=N⁺=N⁻, some turns of a nitro group), does it move, to the first
 * of above the atom, raised before the label, lowered after it, below the atom or lowered
 * before it that no bond runs under, else to wherever leaves the most of the bonds; never onto the
 * sign of a neighbor drawn before it. With
 * `chargePrefs` it also moves off any bond that would run into it, or out of the atom's rings (chargeAround).
 * It moves off the lobes of orbitals too, those on its atom first: they stay in their place.
 * Bond lengths (`len`) are needed for the move; without them the charge stays in its place.
 */
function chargeSpot(text: string, end: number, boxes: Rect[], dir: string, bonds: LabelBond[], size: number, measure: Measure): { x: number; dy: number } {
  const spot = chargeOffBonds(text, end, boxes, dir, bonds, size, measure), lobes = bonds.flatMap((b) => b.lobes ?? []), others = bonds.flatMap((b) => b.lobesNear ?? []);
  if (!lobes.length && !others.length) return spot;
  type Spot = { x: number; dy: number };
  const near = (p: Spot, room: number) => chargeInk(text, p.x, p.dy, size * SUB_SCALE, measure).map((r) => ({ x1: r.x1 - room, y1: r.y1 - room, x2: r.x2 + room, y2: r.y2 + room }));
  const onLobe = (p: Spot) => near(p, 0.04 * size).some((r) => lobes.some((o) => rectsOverlap(r, o)));
  const onOther = (p: Spot) => near(p, 0.04 * size).some((r) => others.some((o) => rectsOverlap(r, o)));
  if (!onLobe(spot) && !onOther(spot)) return spot;
  const onBond = (p: Spot) => bonds.some((b) => !!b.len && near(p, CHARGE_ROOM * size + (b.spread ?? 0)).some((r) => passParam({ x: 0, y: 0 }, { x: b.x * b.len!, y: b.y * b.len! }, r) > 0));
  const signs = bonds.flatMap((b) => b.sign ?? []), past = bonds.flatMap((b) => b.beyond ?? []);
  const onSign = (p: Spot) => near(p, 0.15 * size).some((r) => signs.some((o) => rectsOverlap(r, o)));
  const onPast = (p: Spot) => near(p, 0).some((r) => past.some((o) => o.letters.some((l) => rectsOverlap(r, l)) || o.bonds.some((l) => passParam(l.from, l.to, { x1: r.x1 - l.half, y1: r.y1 - l.half, x2: r.x2 + l.half, y2: r.y2 + l.half }) > 0)));
  // (off as much of the rest as there is a place for: a bond is cut short for a charge, a lobe is not; inside a ring only to get off a lobe of its own atom, where no place outside is)
  const rings = bonds.flatMap((b) => b.rings ?? []), offs = [[onLobe, onOther, onSign, onPast, onBond], [onLobe, onOther, onSign, onPast], [onLobe, onOther, onSign], ...(onLobe(spot) ? [[onLobe, onSign, onPast], [onLobe, onSign]] : [])];
  const w = measure(text, size * SUB_SCALE), inside = rings.some((r) => inPolygon({ x: spot.x + w / 2, y: spot.dy - 0.35 * size * SUB_SCALE }, r));
  for (const out of !rings.length ? [[]] : inside || onLobe(spot) ? [rings, []] : [rings]) for (const off of offs) {
    const at = chargeAround(text, spot, boxes, size, measure, (p) => off.some((on) => on(p)), out);
    if (at) return at;
  }
  return spot;
}

/** The place of a charge with no lobes on its atom. */
function chargeOffBonds(text: string, end: number, boxes: Rect[], dir: string, bonds: LabelBond[], size: number, measure: Measure): { x: number; dy: number } {
  const s = size * SUB_SCALE, w = measure(text, s);
  const baseline = (CAP * size) / 2;
  const home = { x: end, dy: baseline - size * 0.42 };
  if (!bonds.some((b) => b.len)) return home;
  let left = Infinity, top = Infinity, bottom = -Infinity;
  for (const b of boxes) { left = Math.min(left, b.x1); top = Math.min(top, b.y1); bottom = Math.max(bottom, b.y2); }
  // how much of a bond a charge here cuts away, with the label at its far end (a fraction), and
  // whether any line of a bond comes within `room` of it
  const cut = 0.12 * size, farCut = 0.7 * size;
  const grow = (r: Rect, m: number): Rect => ({ x1: r.x1 - m, y1: r.y1 - m, x2: r.x2 + m, y2: r.y2 + m });
  // half a line's width, half a capital letter and the margin round it, and this label's letters with theirs
  const half = 0.03 * size, margin = 0.16 * size, reach = 0.36 * size, letters = boxes.map(boxInk);
  // (a neighbor's sign closer than this reads as one with it)
  const signs = bonds.flatMap((b) => b.sign ?? []).map((r) => grow(r, 0.15 * size));
  const atSign = (p: { x: number; dy: number }) => signs.length > 0 && chargeInk(text, p.x, p.dy, s, measure).some((r) => signs.some((o) => rectsOverlap(r, o)));
  // (nor does it sit on what is drawn past a neighbor, which no bond is cut short for)
  const past = bonds.flatMap((b) => b.beyond ?? []);
  const crossed = (p: { x: number; dy: number }, room: number) => past.length > 0 && chargeInk(text, p.x, p.dy, s, measure).some((r) =>
    past.some((o) => o.letters.some((l) => rectsOverlap(grow(r, room), l)) || o.bonds.some((l) => passParam(l.from, l.to, grow(r, room + l.half)) > 0)));
  const cost = (p: { x: number; dy: number }, room = CHARGE_ROOM * size, of = bonds) => {
    const ink = chargeInk(text, p.x, p.dy, s, measure);
    let worst = 0, widest = 0, lost = 0, touches = false;
    for (const b of of) {
      const l = b.len ?? 0;
      if (l <= 0) continue;
      const q = { x: b.x * l, y: b.y * l }, sp = b.spread ?? 0;
      if (ink.every((r) => passParam({ x: 0, y: 0 }, q, grow(r, room + sp)) <= 0)) continue;
      touches = true;
      const end = b.far ? farCut / l : 0;
      for (const r of ink) {
        worst = Math.max(worst, passParam({ x: 0, y: 0 }, q, grow(r, cut)) + end);
      }
      if (b.wide) widest = Math.max(widest, inkCut({ x: 0, y: 0 }, q, ink.map(boxInk), cut, room + sp) + end);
      // each line of a multiple bond is cut on its own: how much of the piece between the labels goes
      // (the far label taken as one capital letter)
      const free = b.lines ? inkCut({ x: 0, y: 0 }, q, letters, margin) : 0;
      const stop = b.lines && b.far ? 1 - inkCut(q, { x: 0, y: 0 }, [boxInk({ x1: q.x - reach, y1: q.y - reach, x2: q.x + reach, y2: q.y + reach })], margin) : 1;
      for (const o of b.lines ?? []) {
        const from = { x: -b.y * o, y: b.x * o }, to = { x: from.x + q.x, y: from.y + q.y };
        const start = Math.max(0, ...ink.filter((r) => passParam(from, to, grow(r, room + half)) > 0).map((r) => passParam(from, to, grow(r, cut))));
        if (start <= 0) continue;
        if (stop > free) lost = Math.max(lost, (start - free) / (stop - free));
      }
    }
    return { worst, widest, lost, touches };
  };
  const first = cost(home);
  /** The clear place nearest the usual one, out of the way of the neighbors' signs where there is one. */
  const around = (out: Vec[][]) => chargeAround(text, home, boxes, size, measure, (p) => cost(p, cut).touches || atSign(p) || crossed(p, 0.08 * size), out)
    ?? (past.length ? chargeAround(text, home, boxes, size, measure, (p) => cost(p, cut).touches || atSign(p) || crossed(p, 0), out) : null)
    ?? (past.length ? chargeAround(text, home, boxes, size, measure, (p) => cost(p, cut).touches || atSign(p), out) : null)
    ?? (signs.length ? chargeAround(text, home, boxes, size, measure, (p) => cost(p, cut).touches, out) : null);
  const rings = bonds.flatMap((b) => b.rings ?? []);
  if (rings.length) {
    const middle = { x: home.x + w / 2, y: home.dy - 0.35 * s };
    // (on a bond of the ring is halfway in)
    if (rings.some((r) => inPolygon(middle, r)) || cost(home, cut, bonds.filter((b) => b.rings)).touches) {
      const out = around(rings);
      if (out) return out;
    }
  }
  if ((first.touches && chargePrefs.clear) || atSign(home)) {
    const clear = around(rings) ?? (rings.length ? around([]) : null);
    if (clear) return clear;
  }
  // (its usual place is on another bond or label: moved only to a place that is on none)
  const covered = crossed(home, 0);
  if (covered) {
    const free = (out: Vec[][]) => chargeAround(text, home, boxes, size, measure, (p) => cost(p, cut).touches || atSign(p) || crossed(p, 0), out);
    const clear = free(rings) ?? (rings.length ? free([]) : null);
    if (clear) return clear;
  }
  // (a wedge's wide end needs more room: past 0.65 only a narrow stub of the wedge is left)
  // (two lines of a double bond with one cut to about a third read as a single bond)
  if (first.worst <= 0.8 && first.widest <= 0.65 && first.lost <= 0.55) return home;
  const raised = home.dy, lowered = baseline + size * 0.22;
  const spots = [
    dir !== 'up' && { x: -w / 2, dy: top - 0.05 * size },
    { x: left - w, dy: raised },
    { x: end, dy: lowered },
    dir !== 'down' && { x: -w / 2, dy: bottom + CAP * s + 0.05 * size },
    { x: left - w, dy: lowered },
  ].filter((p): p is { x: number; dy: number } => !!p);
  let best = home, bestCut = Math.max(first.worst, first.widest, first.lost);
  for (const p of spots) {
    // (two signs drawn as one are worse than a short line)
    if (atSign(p) || (!covered && crossed(p, 0))) continue;
    const c = cost(p);
    if (!c.touches) return p;
    const most = Math.max(c.worst, c.widest, c.lost);
    if (most < bestCut) { best = p; bestCut = most; }
  }
  return best;
}

/** How near a bond's line may come to a charge's ink before it is cut short there, as a fraction of the label's size. */
export const CHARGE_ROOM = 0.1;

/**
 * The best place round its atom for a charge that can't have its usual one: touching no bond (`touches`)
 * and no letter, outside `rings`, above the atom as near its usual place as it can be, else at a lower
 * corner. Null where there is none.
 */
function chargeAround(text: string, home: { x: number; dy: number }, boxes: Rect[], size: number, measure: Measure, touches: (p: { x: number; dy: number }) => boolean, rings: Vec[][] = []): { x: number; dy: number } | null {
  const ink = chargeInk(text, 0, 0, size * SUB_SCALE, measure);
  const x1 = minOf(ink.map((r) => r.x1)), x2 = maxOf(ink.map((r) => r.x2)), y1 = minOf(ink.map((r) => r.y1)), y2 = maxOf(ink.map((r) => r.y2));
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, half = (x2 - x1) / 2, gap = 0.1 * size;
  // (a minus takes some height too, or over a letter it would read as a bar on it)
  const tall = Math.max((y2 - y1) / 2, 0.3 * (x2 - x1));
  const off = (b: Rect, x: number, y: number) => ({ x: Math.max(x - half - b.x2, b.x1 - x - half), y: Math.max(y - tall - b.y2, b.y1 - y - tall) });
  const apart = (b: Rect, x: number, y: number) => { const o = off(b, x, y); return Math.hypot(Math.max(o.x, 0), Math.max(o.y, 0)); };
  const own = boxes.filter((b) => b.x1 <= 0 && b.x2 >= 0 && b.y1 <= 0 && b.y2 >= 0), others = boxes.filter((b) => !own.includes(b));
  const from = Math.atan2(home.dy + cy, home.x + cx), step = Math.PI / 36;
  let best: { x: number; dy: number } | null = null, least = Infinity;
  for (let k = -36; k < 36; k++) {
    const t = from + k * step, c = Math.cos(t), v = Math.sin(t);
    // as close to the atom as the letters allow
    let n = 6;
    while (n < 32 && boxes.some((b) => { const o = off(b, n * 0.05 * size * c, n * 0.05 * size * v); return o.x < gap && o.y < gap; })) n++;
    const r = n * 0.05 * size;
    const x = r * c, y = r * v, p = { x: x - cx, dy: y - cy };
    if (n >= 32 || rings.some((ring) => inPolygon({ x, y }, ring)) || touches(p)) continue;
    // beside the atom or below it only when no place above is clear, and then best at a corner
    let far = y < -0.2 * size ? Math.abs(k) : 100 + Math.abs(Math.atan2(v, Math.abs(c)) - Math.PI / 4) / step + (c < 0 ? 1 : 0);
    // (next to another letter it would read as that one's: H⁺)
    const mine = minOf(own.map((b) => apart(b, x, y)));
    if (others.some((b) => apart(b, x, y) < mine + 0.05 * size)) far += 200;
    if (far < least - 1e-9) { least = far; best = p; }
  }
  return best;
}

// ------------------------------------------------------------------ chemistry of labels

export interface MiniAtom {
  z: number;
  charge: number;
  aromatic: boolean;
  dummy: boolean;
  /** Hydrogens written in the label (NH2 → 2); undefined = worked out by the chemistry engine. */
  hCount?: number;
  /** Mass number (2 for D, 3 for T); 0 or undefined = natural. */
  iso?: number;
  /** A carbon of a custom abbreviation with a metal of its own ([Pd]C=O) whose bonds there leave it hydrogens: what the abbreviation says, so no carbon monoxide's. */
  ownH?: true;
  /** Radical, as a molfile's (1 singlet, 2 doublet, 3 triplet), where it is compared (sameGroupGraph); 0 or undefined = none. */
  rad?: number;
  /**
   * For a dummy atom read from a label: the group it stands for (R1 of OR1, R of CO2R and of each
   * R of NR2, Ar of OAr), so the same group is the same however the label is written.
   */
  generic?: string;
  /**
   * Stereo read from a group's SMILES (parseSmiles), kept however the atoms are numbered, copied or
   * reordered in a label: `sid` names this atom among the atoms read from that SMILES, and the stereo
   * below names its neighbours by theirs ('H': its one hydrogen; 'ext': the bond the group joins by,
   * written before its first atom). miniSmiles writes it back.
   */
  sid?: number;
  /** A tetrahedral centre: looking from ref[0], the others anticlockwise (@) or clockwise (@@), as SMILES writes it. */
  chiral?: { ref: StereoRef[]; at: '@' | '@@' };
  /**
   * A double bond to the atom `to` with its E/Z: neighbour `mine` of this atom and `theirs` of that
   * atom on the same side or not. `near`: the sids of both atoms' neighbours in the SMILES, so the
   * bond a group joins by ('ext') is told from them wherever the group is put.
   */
  dbl?: { to: number; mine: StereoRef; theirs: StereoRef; same: boolean; near: number[] }[];
}
/** A neighbour named in a stereo mark: another atom's sid, the atom's one hydrogen, or the bond the group joins by. */
export type StereoRef = number | 'H' | 'ext';
export interface MiniBond { a: number; b: number; order: number }
export interface MiniGraph { atoms: MiniAtom[]; bonds: MiniBond[] }

/**
 * Whether a group's SMILES has stereo marks (@ at an atom, / or \\ on a bond). parseSmiles keeps
 * them on its atoms (MiniAtom.chiral and dbl), for miniSmiles, graphSmiles and the molfile writer (label-stereo.ts).
 */
export function smilesHasStereo(smi: string): boolean {
  return /[@/\\]/.test(smi);
}

/** Numbers the atoms of each SMILES read with stereo marks (MiniAtom.sid), so no two readings share one. */
let nextSid = 1;

/** An atom's own number for stereo marks (MiniAtom.sid), given it if it has none. */
export const sidOf = (a: MiniAtom): number => (a.sid ??= nextSid++);

/**
 * Copies of a group's atoms with stereo sids of their own (MiniAtom.sid), the stereo's references
 * renamed to match: each copy of an abbreviation in a label (XvaXva, Xva2) is then told from the
 * others, and its E/Z and R/S name its own neighbours, never another copy's.
 */
export function freshSids(atoms: MiniAtom[]): MiniAtom[] {
  if (!atoms.some((a) => a.sid !== undefined)) return atoms.map((a) => ({ ...a }));
  const map = new Map<number, number>();
  for (const a of atoms) if (a.sid !== undefined) map.set(a.sid, nextSid++);
  const ref = (r: StereoRef): StereoRef => (typeof r === 'number' ? map.get(r) ?? r : r);
  return atoms.map((a) => ({
    ...a,
    ...(a.sid !== undefined ? { sid: map.get(a.sid) } : {}),
    ...(a.chiral ? { chiral: { ref: a.chiral.ref.map(ref), at: a.chiral.at } } : {}),
    ...(a.dbl ? { dbl: a.dbl.map((d) => ({ to: map.get(d.to) ?? d.to, mine: ref(d.mine), theirs: ref(d.theirs), same: d.same, near: d.near.map((n) => map.get(n) ?? n) })) } : {}),
  }));
}

/**
 * A small SMILES reader, enough for the abbreviation table. The first atom is the attachment, the
 * bond it joins by read as written before it (`*` + the SMILES). Stereo marks, @ and @@ at an atom
 * and / or \\ on the bonds round a double bond, are kept on the atoms (MiniAtom.chiral and dbl).
 */
export function parseSmiles(smi: string): MiniGraph {
  const atoms: MiniAtom[] = [];
  const bonds: MiniBond[] = [];
  const stack: number[] = [];
  const rings = new Map<number, { atom: number; order: number; dir?: number }>();
  let prev = -1;
  let pendingOrder = 0;
  let i = 0;
  // For the stereo marks: each atom's neighbours in the order the SMILES gives them (the atom before,
  // its hydrogen, its ring-closure digits, then the atoms after: OpenSMILES 3.9), the @ or @@ written,
  // and the / or \\ written on each bond, from the atom written first to the one after (+1 for /).
  const stereo = smilesHasStereo(smi);
  const nbrOrder: (StereoRef | { ring: number })[][] = [];
  const chiralAt = new Map<number, '@' | '@@'>();
  const dirs: { u: number | 'ext'; v: number; s: number }[] = [];
  let pendingDir = 0;
  let component = 0;
  const add = (z: number, aromatic: boolean, charge = 0, dummy = false, hCount?: number, iso?: number, chiral?: '@' | '@@') => {
    const idx = atoms.length;
    atoms.push({ z, charge, aromatic, dummy, hCount, ...(iso ? { iso } : {}) });
    if (stereo) {
      // (the first atom's bond to the rest comes before it, as * written before the SMILES)
      nbrOrder.push(prev >= 0 ? [prev] : idx === 0 && component === 0 ? ['ext'] : []);
      if (hCount === 1) nbrOrder[idx].push('H');
      if (prev >= 0) nbrOrder[prev].push(idx);
      if (chiral) chiralAt.set(idx, chiral);
      if (pendingDir && (prev >= 0 || (idx === 0 && component === 0))) dirs.push({ u: prev >= 0 ? prev : 'ext', v: idx, s: pendingDir });
    }
    pendingDir = 0;
    if (prev >= 0) {
      const ord = pendingOrder || (aromatic && atoms[prev].aromatic ? 1.5 : 1);
      bonds.push({ a: prev, b: idx, order: ord });
    }
    pendingOrder = 0;
    prev = idx;
  };
  while (i < smi.length) {
    const c = smi[i];
    if (c === '/' || c === '\\') { pendingDir = c === '/' ? 1 : -1; i++; continue; }
    if (c === '(') { stack.push(prev); i++; continue; }
    if (c === ')') { prev = stack.pop() ?? prev; i++; continue; }
    if (c === '=') { pendingOrder = 2; i++; continue; }
    if (c === '#') { pendingOrder = 3; i++; continue; }
    if (c === '-') { pendingOrder = 1; i++; continue; }
    if (c === '*') { add(0, false, 0, true); i++; continue; }
    // a dot starts a new molecule (salts: [Li+].[AlH4-])
    if (c === '.') { prev = -1; pendingOrder = 0; pendingDir = 0; component++; i++; continue; }
    if (/\d/.test(c) || (c === '%' && /^\d\d/.test(smi.slice(i + 1, i + 3)))) {
      // a ring number: one digit, or %nn for ten and over
      const n = c === '%' ? Number(smi.slice(i + 1, i + 3)) + 100 : Number(c);
      if (c === '%') i += 2;
      // (a ring number before any atom, or closing on the atom that opened it, as in a damaged
      // SMILES from settings or a file, is passed over; review F402)
      // (a / or \\ on a ring-closure bond: written where the ring opens, from the opening atom to the
      // closing one; where it closes, from the closing atom back, OpenSMILES 3.9.4, as RDKit reads it)
      const dir = pendingDir;
      pendingDir = 0;
      if (prev < 0) { pendingOrder = 0; i++; continue; }
      const open = rings.get(n);
      if (open && (open.atom === prev || !atoms[open.atom])) { rings.delete(n); pendingOrder = 0; i++; continue; }
      if (open) {
        const ord = pendingOrder || open.order || (atoms[open.atom].aromatic && atoms[prev].aromatic ? 1.5 : 1);
        bonds.push({ a: open.atom, b: prev, order: ord });
        rings.delete(n);
        if (stereo && open.dir) dirs.push({ u: open.atom, v: prev, s: open.dir });
        if (stereo && dir) dirs.push({ u: prev, v: open.atom, s: dir });
        if (stereo) {
          // (the digit's place in each atom's order: where it was opened, and here)
          const at = nbrOrder[open.atom].findIndex((x) => typeof x === 'object' && x.ring === n);
          if (at >= 0) nbrOrder[open.atom][at] = prev;
          nbrOrder[prev].push(open.atom);
        }
      } else {
        rings.set(n, { atom: prev, order: pendingOrder, dir });
        if (stereo) nbrOrder[prev].push({ ring: n });
      }
      pendingOrder = 0;
      i++;
      continue;
    }
    if (c === '[') {
      // (a nickname's SMILES can come from settings or an opened file: a bracket that isn't
      // closed, or an atom this doesn't read, is a dummy atom, and reading always moves on)
      const j = smi.indexOf(']', i);
      const inner = smi.slice(i + 1, j < 0 ? smi.length : j);
      // isotope, element, chirality (not used here), hydrogens, charge (+, ++, +2), atom map
      const m = j < 0 ? null : /^(\d*)([A-Za-z][a-z]?)(@@?)?(H\d*)?([+-]{1,2}|[+-]\d+)?(?::\d+)?$/.exec(inner);
      if (!m) { add(0, false, 0, true); i = j < 0 ? smi.length : j + 1; continue; }
      const aromatic = /^[a-z]/.test(m[2]);
      const sym = aromatic ? m[2][0].toUpperCase() + m[2].slice(1) : m[2];
      let charge = 0;
      if (m[5]) charge = (m[5][0] === '+' ? 1 : -1) * (/\d/.test(m[5]) ? Number(m[5].slice(1)) : m[5].length);
      const h = m[4] ? (m[4].length > 1 ? Number(m[4].slice(1)) : 1) : 0;
      add(elementNumber(sym) ?? 0, aromatic, charge, false, h, m[1] ? Number(m[1]) : undefined, (m[3] as '@' | '@@' | undefined));
      i = j + 1;
      continue;
    }
    const two = smi.slice(i, i + 2);
    if (two === 'Cl' || two === 'Br') { add(elementNumber(two)!, false); i += 2; continue; }
    if (/[BCNOPSFI]/.test(c)) { add(elementNumber(c)!, false); i++; continue; }
    if (/[bcnops]/.test(c)) { add(elementNumber(c.toUpperCase())!, true); i++; continue; }
    i++;
  }
  if (stereo) keepSmilesStereo(atoms, bonds, nbrOrder, chiralAt, dirs);
  return { atoms, bonds };
}

/**
 * The stereo marks parseSmiles read, put on its atoms with each atom named by a sid of its own
 * (MiniAtom.chiral and dbl). A centre's @ or @@ is kept with its neighbours in the SMILES's order; a
 * double bond's / and \\ become which of its neighbours are on the same side: a bond written from
 * atom u to atom v with / has v above u, so on F/C=C/F the two F are on opposite sides (OpenSMILES 3.9.4).
 */
function keepSmilesStereo(atoms: MiniAtom[], bonds: MiniBond[], nbrOrder: (StereoRef | { ring: number })[][], chiralAt: Map<number, '@' | '@@'>, dirs: { u: number | 'ext'; v: number; s: number }[]): void {
  const sids = atoms.map(() => nextSid++);
  atoms.forEach((a, k) => { a.sid = sids[k]; });
  const ref = (x: number | 'ext' | 'H'): StereoRef => (typeof x === 'number' ? sids[x] : x);
  for (const [k, at] of chiralAt) {
    const order = nbrOrder[k];
    // (a ring digit never closed, or more than four neighbours with the first atom's bond: none kept)
    let refs = order.filter((x): x is number | 'ext' | 'H' => typeof x !== 'object');
    if (refs.length !== order.length) continue;
    if (refs.length > 4 && refs[0] === 'ext') refs = refs.slice(1);
    if (refs.length < 3 || refs.length > 4) continue;
    atoms[k].chiral = { ref: refs.map(ref), at };
  }
  // the side of neighbour n of atom a that a written / or \\ gives, +1 or −1 (the marks and bonds
  // indexed by atom once, so a long group's SMILES is read in a time that grows with its length only)
  const dirsAt = new Map<number, typeof dirs>();
  for (const d of dirs) for (const k of [d.u, d.v]) if (typeof k === 'number') { const l = dirsAt.get(k); if (l) { if (!l.includes(d)) l.push(d); } else dirsAt.set(k, [d]); }
  const bondsAt = new Map<number, MiniBond[]>();
  for (const o of bonds) for (const k of [o.a, o.b]) { const l = bondsAt.get(k); if (l) l.push(o); else bondsAt.set(k, [o]); }
  const sideOf = (a: number, not: number): { n: number | 'ext'; side: number } | null => {
    for (const d of dirsAt.get(a) ?? []) {
      if (d.v === a && d.u !== not) return { n: d.u, side: -d.s };
      if (d.u === a && d.v !== not) return { n: d.v, side: d.s };
    }
    return null;
  };
  for (const b of bonds) {
    if (b.order !== 2) continue;
    const x = sideOf(b.a, b.b), y = sideOf(b.b, b.a);
    if (!x || !y) continue;
    const near = [...new Set([...(bondsAt.get(b.a) ?? []), ...(bondsAt.get(b.b) ?? [])])].flatMap((o) => [sids[o.a], sids[o.b]]);
    (atoms[b.a].dbl ??= []).push({ to: sids[b.b], mine: ref(x.n), theirs: ref(y.n), same: x.side === y.side, near: [...new Set(near)] });
  }
}

/**
 * The bonds of a small graph with aromatic (1.5) bonds written as alternating single and
 * double bonds, as ChemDraw draws them. ChemDraw ranks groups for R/S with these, so a phenyl
 * written with 1.5 bonds can flip a stereo label. Each ring system is done on its own: the
 * aromatic bonds of a system that no alternating pattern fits stay 1.5.
 */
export function kekulize(g: MiniGraph): MiniBond[] {
  const arom = g.bonds.map((b, i) => (b.order === 1.5 ? i : -1)).filter((i) => i >= 0);
  if (!arom.length) return g.bonds;
  // atoms that need one double bond: aromatic carbons, nitrogens without H as in pyridine (not
  // one with three bonds, as in an N-substituted pyrrole), and N+ with three as in pyridinium
  const degree = g.atoms.map(() => 0);
  const used = g.atoms.map(() => 0);
  for (const b of g.bonds) {
    if (b.order === 9) continue;
    degree[b.a]++; degree[b.b]++;
    const order = b.order === 1.5 ? 1 : b.order;
    used[b.a] += order;
    used[b.b] += order;
  }
  const needs = (i: number) => {
    const a = g.atoms[i];
    if (a.z === 6) return used[i] + (a.hCount ?? 0) < (maxValence(a.z, a.charge) ?? Infinity);
    if (a.z === 5) return true;
    if (a.z !== 7 && a.z !== 15) return false;
    const n = degree[i] + (a.hCount ?? 0);
    return a.charge === 1 ? n === 3 : a.charge === 0 && !a.hCount && n < 3;
  };
  const all = [...new Set(arom.flatMap((i) => [g.bonds[i].a, g.bonds[i].b]))];
  const needed = new Set(all.filter(needs));
  // Each ring system (atoms joined by aromatic bonds) on its own, as the structure reader does: a
  // system with no pattern keeps its 1.5 bonds, and the others still get theirs.
  const aromAdj = new Map<number, number[]>();
  for (const bi of arom) for (const [x, y] of [[g.bonds[bi].a, g.bonds[bi].b], [g.bonds[bi].b, g.bonds[bi].a]]) { const l = aromAdj.get(x) ?? []; l.push(y); aromAdj.set(x, l); }
  const sysOf = new Map<number, number>();
  let systems = 0;
  for (const start of all) {
    if (sysOf.has(start)) continue;
    const queue = [start];
    sysOf.set(start, systems);
    while (queue.length) {
      for (const y of aromAdj.get(queue.pop()!) ?? []) if (!sysOf.has(y)) { sysOf.set(y, systems); queue.push(y); }
    }
    systems++;
  }
  const mate = new Map<number, number>(); // atom → bond index of its double bond
  const failedSys = new Set<number>();
  let atoms: number[] = [];
  // (a search with a limit: a ring system with no Kekulé structure, in a nickname of the person's
  // own, would otherwise try every way round each ring before it, which takes for ever)
  let steps = 0;
  const solve = (k: number): boolean => {
    if (k === atoms.length) return true;
    if (++steps > 20000) return false;
    const x = atoms[k];
    if (mate.has(x)) return solve(k + 1);
    for (const bi of arom) {
      const b = g.bonds[bi];
      const y = b.a === x ? b.b : b.b === x ? b.a : -1;
      if (y < 0 || mate.has(y) || !needed.has(y)) continue;
      mate.set(x, bi);
      mate.set(y, bi);
      if (solve(k + 1)) return true;
      mate.delete(x);
      mate.delete(y);
    }
    return false;
  };
  for (let k = 0; k < systems; k++) {
    atoms = [...needed].filter((x) => sysOf.get(x) === k);
    steps = 0;
    if (solve(0)) continue;
    failedSys.add(k);
    for (const x of atoms) mate.delete(x);
  }
  if (failedSys.size === systems) return g.bonds;
  const doubles = new Set(mate.values());
  return g.bonds.map((b, i) => (b.order === 1.5 && !failedSys.has(sysOf.get(b.a)!) ? { ...b, order: doubles.has(i) ? 2 : 1 } : b));
}

/** For each bond, whether it is in a ring (not a bridge), by one iterative depth-first search. */
function ringBonds(n: number, bonds: MiniBond[]): boolean[] {
  const adj = Array.from({ length: n }, (): number[] => []);
  bonds.forEach((b, i) => { if (b.a !== b.b && adj[b.a] && adj[b.b]) { adj[b.a].push(i); adj[b.b].push(i); } });
  const ring = bonds.map(() => false);
  const order = Array<number>(n).fill(-1), low = Array<number>(n).fill(0);
  let time = 0;
  for (let root = 0; root < n; root++) {
    if (order[root] >= 0) continue;
    // (atom, the bond it was reached by, next of its bonds to look at)
    const stack: [number, number, number][] = [[root, -1, 0]];
    order[root] = low[root] = time++;
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [x, via] = top;
      if (top[2] < adj[x].length) {
        const bi = adj[x][top[2]++];
        if (bi === via) continue;
        const y = bonds[bi].a === x ? bonds[bi].b : bonds[bi].a;
        if (order[y] < 0) { order[y] = low[y] = time++; stack.push([y, bi, 0]); }
        // (a bond back to an atom already reached closes a ring)
        else { low[x] = Math.min(low[x], order[y]); ring[bi] = true; }
        continue;
      }
      stack.pop();
      if (via >= 0) {
        const parent = stack[stack.length - 1][0];
        low[parent] = Math.min(low[parent], low[x]);
        if (low[x] <= order[parent]) ring[via] = true;
      }
    }
  }
  return ring;
}

/**
 * Every Kekulé structure of a small graph, up to `limit`: its aromatic (1.5) bonds made
 * alternating as kekulize does, then each other way the double bonds of its rings can sit
 * (o-tolyl's two benzene structures, naphthalene's three). With `attachment`, that atom also has
 * one bond out of the group (an N-bonded pyrrole's N takes no double bond). Just the bonds as
 * they are when there is nothing to move.
 */
export function kekuleForms(g: MiniGraph, attachment?: number, limit = 64): MiniBond[][] {
  const m = kekuleMoves(g, attachment);
  if (!m.usable.some((u) => u)) return [m.start];
  const { forms } = kekuleSearch(m, m.atoms, limit, (mate) => {
    const set = new Set(mate.values());
    return m.start.map((b, i) => (m.usable[i] ? { ...b, order: set.has(i) ? 2 : 1 } : b));
  });
  return forms.length ? forms : [m.start];
}

/** What kekuleForms moves: its first structure, the ring bonds whose double bonds can move, the atoms they join, and each atom's such bonds. */
interface KekuleMoves { start: MiniBond[]; usable: boolean[]; atoms: number[]; byAtom: number[][] }

function kekuleMoves(g: MiniGraph, attachment?: number): KekuleMoves {
  const n = g.atoms.length;
  const out = attachment !== undefined && attachment < n;
  const withOut: MiniGraph = out ? { atoms: [...g.atoms, { z: 0, charge: 0, aromatic: false, dummy: true }], bonds: [...g.bonds, { a: attachment!, b: n, order: 1 }] } : g;
  let start = kekulize(withOut);
  if (out) start = start.slice(0, g.bonds.length);
  // (kekulize left an aromatic bond: nothing is moved)
  if (start.some((b) => b.order === 1.5)) return { start, usable: start.map(() => false), atoms: [], byAtom: g.atoms.map(() => []) };
  // bonds in a ring: the bonds that are not bridges, found in one depth-first pass (Tarjan's
  // bridge-finding), so a long chain read from a file takes no longer than its size
  const ring = ringBonds(n, start).map((r, i) => r && (start[i].order === 1 || start[i].order === 2));
  // atoms whose one double bond is in a ring can move it round the ring
  const doubles = Array<number>(n).fill(0);
  const other = Array<boolean>(n).fill(false);
  start.forEach((b, i) => {
    if (b.order !== 2) { if (b.order !== 1) { other[b.a] = true; other[b.b] = true; } return; }
    doubles[b.a]++; doubles[b.b]++;
    if (!ring[i]) { other[b.a] = true; other[b.b] = true; }
  });
  const movable = g.atoms.map((_, i) => doubles[i] === 1 && !other[i]);
  const usable = start.map((b, i) => ring[i] && movable[b.a] && movable[b.b]);
  const atoms = movable.map((mv, i) => (mv ? i : -1)).filter((i) => i >= 0);
  const byAtom = g.atoms.map((): number[] => []);
  start.forEach((b, bi) => { if (usable[bi]) { byAtom[b.a]?.push(bi); if (b.b !== b.a) byAtom[b.b]?.push(bi); } });
  return { start, usable, atoms, byAtom };
}

/**
 * Each way the double bonds can sit on these atoms (each atom's one double bond on one of its
 * movable bonds), as `form` makes it from the atoms' double bonds, up to `limit`; `cut` when the
 * search gave up (20,000 steps) before it had seen them all.
 */
function kekuleSearch<T>(m: KekuleMoves, atoms: number[], limit: number, form: (mate: Map<number, number>) => T): { forms: T[]; cut: boolean } {
  const mate = new Map<number, number>();
  const forms: T[] = [];
  let steps = 0;
  let cut = false;
  const solve = (k: number): void => {
    if (forms.length >= limit) return;
    if (++steps > 20000) { cut = true; return; }
    if (k === atoms.length) { forms.push(form(mate)); return; }
    const x = atoms[k];
    if (mate.has(x)) { solve(k + 1); return; }
    for (const bi of m.byAtom[x]) {
      const b = m.start[bi];
      const y = b.a === x ? b.b : b.a;
      if (mate.has(y)) continue;
      mate.set(x, bi); mate.set(y, bi);
      solve(k + 1);
      mate.delete(x); mate.delete(y);
    }
  };
  solve(0);
  return { forms, cut };
}

/**
 * The bonds of a group with each bond whose order differs between its Kekulé structures given as
 * 1.5, and the rest as in every structure: the same for every way its rings' double bonds are
 * drawn, so two groups are the same group when these are. Each ring system is worked out on its
 * own, so a group with many separate rings takes no more than its largest ring system does. Null
 * when a ring system has more than 64 structures, or kekulize leaves an aromatic bond.
 */
export function kekuleClass(g: MiniGraph, attachment?: number): MiniBond[] | null {
  const m = kekuleMoves(g, attachment);
  if (m.start.some((b) => b.order === 1.5)) return null;
  // the atoms joined by movable bonds, one ring system at a time
  const seen = new Set<number>();
  const varies = new Set<number>();
  for (const root of m.atoms) {
    if (seen.has(root)) continue;
    const system: number[] = [];
    const queue = [root];
    seen.add(root);
    while (queue.length) {
      const x = queue.pop()!;
      system.push(x);
      for (const bi of m.byAtom[x]) {
        const y = m.start[bi].a === x ? m.start[bi].b : m.start[bi].a;
        if (!seen.has(y)) { seen.add(y); queue.push(y); }
      }
    }
    system.sort((u, v) => u - v);
    // (65 asked for, so a system with more than 64 is seen to have them)
    const { forms: doubles, cut } = kekuleSearch(m, system, 65, (mate) => new Set(mate.values()));
    if (cut || doubles.length > 64) return null;
    const bonds = new Set(system.flatMap((x) => m.byAtom[x]));
    for (const bi of bonds) {
      const always = doubles.every((d) => d.has(bi)), never = doubles.every((d) => !d.has(bi));
      if (doubles.length && !always && !never) varies.add(bi);
    }
  }
  return m.start.map((b, i) => (varies.has(i) ? { ...b, order: 1.5 } : b));
}

/** Whether the graphs match, with atom 0 of `a` fixed to `attachment` in `b` when given. */
/** With `forms`, the Kekulé structures of `a` to try (kekuleForms by default). */
export function sameGroupGraph(a: MiniGraph, b: MiniGraph, attachment?: number, forms?: MiniBond[][]): boolean {
  const count = a.atoms.length;
  if (!count || count > MAX_LABEL_ATOMS || count !== b.atoms.length || a.bonds.length !== b.bonds.length) return false;
  const adjacency = (bonds: MiniBond[]) => {
    const edges = Array.from({ length: count }, () => new Map<number, number>());
    for (const { a, b, order } of bonds) {
      if (!edges[a] || !edges[b] || a === b || edges[a].has(b)) return null;
      edges[a].set(b, order);
      edges[b].set(a, order);
    }
    return edges;
  };
  const keys = (g: MiniGraph, edges: Map<number, number>[], head?: number) => g.atoms.map((at, i) =>
    `${i === head}:${at.dummy ? '*' : at.z}:${at.charge}:${at.iso ?? 0}:${at.rad ?? 0}:${at.hCount ?? '?'}:${[...edges[i].values()].sort().join(',')}`);
  const matches = (ab: MiniBond[], bb: MiniBond[]): boolean => {
    const left = adjacency(ab), right = adjacency(bb);
    if (!left || !right) return false;
    const buckets = new Map<string, number[]>();
    keys(b, right, attachment).forEach((key, i) => {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(i);
      else buckets.set(key, [i]);
    });
    const choices = keys(a, left, attachment === undefined ? undefined : 0).map((key) => buckets.get(key) ?? []);
    if (choices.some((c) => !c.length)) return false;
    const order = choices.map((_, i) => i).sort((u, v) => choices[u].length - choices[v].length || left[v].size - left[u].size);
    const paired = Array<number>(count).fill(-1);
    const taken = Array<boolean>(count).fill(false);
    let tried = 0;
    const walk = (depth: number): boolean => {
      if (depth === count) return true;
      const u = order[depth];
      for (const v of choices[u]) {
        if (taken[v]) continue;
        if (++tried > 20000) return false;
        const agrees = [...left[u]].every(([n, bond]) => paired[n] < 0 || right[v].get(paired[n]) === bond);
        if (!agrees) continue;
        paired[u] = v;
        taken[v] = true;
        if (walk(depth + 1)) return true;
        paired[u] = -1;
        taken[v] = false;
      }
      return false;
    };
    return walk(0);
  };
  if (matches(a.bonds, b.bonds)) return true;
  // (one Kekulé structure of b against each of a's: a ring can be drawn with its double bonds either way round)
  const bk = kekuleForms(b, attachment, 1)[0];
  return (forms ?? kekuleForms(a, attachment === undefined ? undefined : 0)).some((ak) => matches(ak, bk));
}

/**
 * Cache comparisons for nicknames repeated on many atoms. The pair is kept in a fixed order with a
 * length prefix, which separates the SMILES even when either contains a NUL; the comparison tries
 * both orders, so the answer does not depend on which SMILES came first.
 */
const SAME_NICKNAME = new Map<string, boolean>();
let nicknameKeyChars = 0;

/** Nickname SMILES are rooted at their first atom, where they bond to the drawing. */
export function sameNicknameSmiles(a: string, b: string): boolean {
  if (a === b) return true;
  const [first, second] = a < b ? [a, b] : [b, a];
  const key = `${first.length}:${first}${second}`;
  let same = SAME_NICKNAME.get(key);
  if (same === undefined) {
    same = compareNicknameSmiles(a, b);
    // (a long session of files is not kept forever: at most 1,000 pairs, and about 4 MB of SMILES)
    if (SAME_NICKNAME.size >= 1000 || nicknameKeyChars + key.length > 4_000_000) { SAME_NICKNAME.clear(); nicknameKeyChars = 0; }
    SAME_NICKNAME.set(key, same);
    nicknameKeyChars += key.length;
  }
  return same;
}

/** A group with the hydrogens each atom has filled in where none are written. */
function withHydrogens(g: MiniGraph, first: number): MiniGraph {
  const used = g.atoms.map((_, i) => (i === 0 ? first : 0));
  for (const { a, b, order } of kekuleForms(g, first ? 0 : undefined, 1)[0]) { used[a] += order; used[b] += order; }
  return { ...g, atoms: g.atoms.map((at, i) => ({ ...at, hCount: at.hCount ?? implicitHydrogens(at.z, used[i], at.charge) })) };
}

/** Whether two whole molecules, joined to nothing, are the same one, whatever order their atoms are in. */
export const sameMolecule = (a: MiniGraph, b: MiniGraph): boolean =>
  a.atoms.length === b.atoms.length && a.atoms.length <= MAX_LABEL_ATOMS && a.bonds.length === b.bonds.length && sameGroupGraph(withHydrogens(a, 0), withHydrogens(b, 0));

function compareNicknameSmiles(a: string, b: string): boolean {
  // The abbreviation reader does not retain stereo directions.
  if (/[@\/\\]/.test(a) || /[@\/\\]/.test(b)) return false;
  // (different sizes or elements are different groups: checked before any Kekulé structures are worked out)
  const ga = parseSmiles(a), gb = parseSmiles(b);
  if (ga.atoms.length !== gb.atoms.length || ga.bonds.length !== gb.bonds.length || ga.atoms.length > MAX_LABEL_ATOMS) return false;
  const kinds = (g: MiniGraph) => g.atoms.map((at) => `${at.dummy ? '*' : at.z}/${at.charge}/${at.iso ?? 0}`).sort().join(',');
  if (kinds(ga) !== kinds(gb)) return false;
  const left = withHydrogens(ga, 1), right = withHydrogens(gb, 1);
  // (the bonds that move between Kekulé structures marked as such, one ring system at a time: the
  // same for any way round the rings are drawn, so groups with many rings compare in one pass)
  const ka = kekuleClass(left, 0), kb = kekuleClass(right, 0);
  if (ka && kb) return sameGroupGraph({ ...left, bonds: ka }, { ...right, bonds: kb }, 0, []);
  // (a ring system with more structures than that: both ways round, as only the first 64
  // Kekulé structures of the first graph are tried)
  return sameGroupGraph(left, right, 0) || sameGroupGraph(right, left, 0);
}

/** The diazo group's own name (diazoItems): one no label can write. */
const DIAZO_GROUP = '=N2=';
/** The groups formulaGroups reads in a label that are no abbreviation of their own: a phenylene, a diazonium's N≡N⁺, an isocyano group on the atom before it, the (NC) of CH(NC)Me, and a diazo group. */
const FORMULA_ONLY: Record<string, string> = { C6H4: 'c1ccccc1', 'N2+': '[N+]#N', NC: '[N+]#[C-]', [DIAZO_GROUP]: '[N+]=[N-]' };
/** An aryl group of no kind with this group on it (arylFirst), by a name no label can write. */
const arylWith = (group: string, ar: string): string => `=${group} ${ar}=`;
for (const group of ['CN', 'NO2', 'N3', 'NCO', 'NCS']) for (const ar of ['Ar', 'Het', 'HetAr']) FORMULA_ONLY[arylWith(group, ar)] = `*${NICKNAMES[group]}`;
/** The phenylene's far atom, opposite the one that joins it to what is before it: its other bond, where the label gives no position. */
const PHENYLENE_FAR = 3;
const isPhenylene = (it: Item): boolean => 'tok' in it && it.tok.kind === 'nick' && it.tok.text === 'C6H4';

const nickCache = new Map<string, MiniGraph>();
function nickGraph(name: string): MiniGraph {
  let g = nickCache.get(name);
  if (!g) {
    g = parseSmiles(NICKNAMES[name] ?? FORMULA_ONLY[name]);
    // (its undefined group is the one it names: the R of CO2R, Ar, Het)
    const generic = /R\d*'*$/.exec(name)?.[0] ?? /^=\S+ (\w+)=$/.exec(name)?.[1] ?? name;
    for (const a of g.atoms) if (a.dummy) a.generic = generic;
    if (!BUILT_IN.has(name) && g.atoms.some((a) => isMetal(a.z) && !a.dummy)) {
      const used = g.atoms.map(() => 0);
      for (const b of g.bonds) { used[b.a] += b.order; used[b.b] += b.order; }
      g.atoms.forEach((a, i) => { if (a.z === 6 && !a.dummy && !a.aromatic && !a.charge && a.hCount === undefined && used[i] < 4) a.ownH = true; });
    }
    nickCache.set(name, g);
  }
  return g;
}

/** An atom of a label with too many bonds: its index in the label's graph, and the counts. */
export interface OverValent { atom: number; z: number; used: number; max: number; h: number }

/**
 * A label read as a list: tokens, bracketed groups with how many times they repeat, and bonds
 * written out (the = of CH=CH2, the # or ≡ of C≡CH) for the bond to the next atom.
 */
type Item = { tok: Token } | GroupItem | BondItem;
/**
 * `hang`: a group that hangs off the atom before it, whatever free valence its own atoms have (a
 * halogen moved in front of the atom it is on). `rev`: a group of a label read backwards ((MeO)3Si
 * read as Si(MeO)3), so it is joined by the end written next to the atom, its last atom with a
 * bond free (the O of MeO), not its first. `order`: the bond written first in its brackets, the = of C(=O)OMe
 * and C(=NH)NH2, to the atom before.
 */
interface GroupItem { group: Item[]; count: number; charge: string; hang?: boolean; rev?: boolean; order?: number }
interface BondItem { bond: number }

const isH = (it: Item) => 'tok' in it && it.tok.kind === 'el' && it.tok.text === 'H';
const isBond = (it: Item): it is BondItem => 'bond' in it;

/** The most atoms a label is read into ((CH2)1000000 is not read: it would take the program down). */
export const MAX_LABEL_ATOMS = 2000;
class TooBig extends Error {}
/** The longest text read as chemistry: several of the reader's steps take the length squared, so a file's huge label would stop the program. */
export const MAX_LABEL_TEXT = 2000;
/** The most brackets inside one another that a label is read with: each is read by the one around it, thousands would overflow the stack. */
const MAX_NESTING = 100;

function groupItems(toks: Token[]): Item[] | null {
  const root: Item[] = [];
  const stack: { items: Item[]; g?: GroupItem }[] = [{ items: root }];
  for (const t of toks) {
    if (t.kind === 'other' && t.text === '(') {
      const g: GroupItem = { group: [], count: 1, charge: '' };
      stack[stack.length - 1].items.push(g);
      stack.push({ items: g.group, g });
      if (stack.length > MAX_NESTING) return null;
    } else if (t.kind === 'other' && t.text === ')') {
      const top = stack.pop()!;
      if (!top.g || !top.g.group.length) return null;
      top.g.count = t.explicit ? t.count : 1;
      top.g.charge = t.charge;
    } else if (t.kind === 'other' && BOND_SIGNS[t.text] && !t.charge) {
      // a bond sign between two atoms (CH=CH2, C≡CH), not at either end nor after a group (R=H is text)
      const items = stack[stack.length - 1].items;
      const prev = items[items.length - 1];
      const { g } = stack[stack.length - 1], outer = stack[stack.length - 2]?.items;
      // (or first in brackets after an atom, or after another such group on it: C(=O)OMe, S(=O)(=NH)Me)
      const before = !prev && g && !g.order ? outer[outer.length - 2] : undefined;
      if (g && before && ('tok' in before ? before.tok.kind === 'el' && !HALIDES.has(elementNumber(before.tok.text) ?? 0) && (before.tok.text !== 'H' || outer.length > 2) : 'group' in before && !!before.order)) { g.order = BOND_SIGNS[t.text]; continue; }
      if (!prev || !('tok' in prev) || prev.tok.kind !== 'el') return null;
      items.push({ bond: BOND_SIGNS[t.text] });
    } else if (t.kind === 'other') return null;
    else stack[stack.length - 1].items.push({ tok: t });
  }
  if (stack.length !== 1 || !root.length) return null;
  // (a bond sign must have an atom after it, in the same brackets)
  const atomAfter = (it: Item | undefined) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text !== 'H';
  const dangling = (items: Item[]): boolean => items.some((it, k) => (isBond(it) && !atomAfter(items[k + 1])) || ('group' in it && dangling(it.group)));
  return dangling(root) ? null : root;
}

/** True if a label's brackets ( ) [ ] { } don't pair up. */
export function bracketsUnbalanced(label: string): boolean {
  const open: string[] = [];
  const pair: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (const c of label) {
    if (c === '(' || c === '[' || c === '{') open.push(c);
    else if (pair[c] && open.pop() !== pair[c]) return true;
  }
  return open.length > 0;
}

/** A charge as written: "+", "2−", "3+"; signs repeated without a number count ("++" is 2+, as in Fe++). */
const signedCharge = (text: string) => {
  const digits = text.replace(/[^0-9]/g, '');
  const n = digits ? Number(digits) : Math.max(1, text.replace(/[^+\-−]/g, '').length);
  return /[-−]/.test(text) ? -n : n;
};

/** The Ligand Library's diols and oxalate, whose two O both bond a boron or a metal (LabelBuilder.closeDiol). */
const DIOLS = new Set(['pin', 'cat', 'BINOL', 'binol', 'H8-BINOL', 'ox']);
/**
 * How many bonds a boron, silicon, phosphorus or arsenic has with both O of its diols and oxalates on it, by its charge: a boronic ester and a borate, B(ox)2−;
 * a silane and a silicate, Si(cat)3 2−; a phosphite, a phosphorane and a phosphate, P(cat)3− (IUPAC Red Book 2005, IR-9.3.3.4 for the coordination numbers).
 */
const CHELATED: Record<number, Record<number, number[]> | undefined> = { 5: { 0: [3], [-1]: [4] }, 14: { 0: [4], [-1]: [5], [-2]: [6] }, 15: { 0: [3, 5], 1: [4], [-1]: [6] }, 33: { 0: [3, 5], 1: [4], [-1]: [6] } };
/** Is an element N, O or S, the two atoms of a morpholine's, piperazine's or thiomorpholine's ring (LabelBuilder.ringOfTwo)? */
const isRingHetero = (z: number): boolean => z === 7 || z === 8 || z === 16;
/** Is a name a diol's or oxalate's of DIOLS, and does an element take both O of one (CHELATED)? */
export const isDiol = (name: string): boolean => DIOLS.has(name), isChelated = (z: number): boolean => !!CHELATED[z];
/** Its other ligands with two acid hydrogens, both given up on a metal: salens, VANOL and TADDOL, esp, and porphyrins (two N). One written with its two, H2salen, keeps them. */
const DIANIONS = new Set(LIGANDS.filter((l) => l.x === 2 && !l.hapto).flatMap((l) => l.abbr).filter((n) => !/^H\d/.test(n)));
/** Does an abbreviation's ligand bond a metal by two atoms that each give up a hydrogen (closeDiol)? */
export const twoAcidH = (name: string): boolean => DIOLS.has(name) || DIANIONS.has(name);
/** Metals whose dioxo complexes are written MO2 before their other ligands: MoO2(acac)2, UO2(THF)2. */
// duplicate-ok: the metals with two terminal oxides; the one in elements.ts is the metals with a nitride, manganese, iron and iridium among them
export const DIOXO: ReadonlySet<string> = new Set(['V', 'Nb', 'Ta', 'Cr', 'Mo', 'W', 'Tc', 'Re', 'Ru', 'Os', 'U', 'Np', 'Pu']);

/**
 * Oxyanions in brackets after a metal, each one ligand, not a chain of its atoms: Co(NO3)4 2−, Fe(C2O4)3 3−,
 * Ag(S2O3)2 3−. Written with a bond to the metal for each of their charges (IUPAC Red Book 2005, table IX), from the
 * atoms given, so they take no hydrogen and the label's charge is the complex's.
 */
const OXYANION_LIGANDS: Record<string, { smiles: string; ends: number[] } | undefined> = Object.assign(Object.create(null) as Record<string, { smiles: string; ends: number[] }>, {
  NO3: { smiles: 'O[N+](=O)[O-]', ends: [0] }, ClO4: { smiles: 'OCl(=O)(=O)=O', ends: [0] }, CO3: { smiles: 'OC(=O)O', ends: [0, 3] }, SO4: { smiles: 'OS(=O)(=O)O', ends: [0, 4] }, SO3: { smiles: 'OS(=O)O', ends: [0, 3] },
  // (a peroxide on the metal by both its O, as in Pt(O2)(PPh3)2)
  O2: { smiles: 'OO', ends: [0, 1] },
  // (a disulfide the same way, [MoO(S2)2]2−, and a longer chain by its two ends, the pentasulfide of Cp2Ti(S5): Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 15.2.1)
  ...Object.fromEntries(['S', 'Se', 'Te'].flatMap((e) => [2, 3, 4, 5, 6].map((n) => [`${e}${n}`, { smiles: (e === 'S' ? 'S' : `[${e}]`).repeat(n), ends: [0, n - 1] }]))),
  C2O4: { smiles: 'OC(=O)C(=O)O', ends: [0, 5] }, S2O3: { smiles: 'SS(=O)(=O)O', ends: [0, 4] },
});

/** A peroxide, a disulfide or a longer chain in brackets after a metal, the (S2) of [MoO(S2)2]2− or the (S4) of W(S4)(S). */
const bracketedPair = (it: Item): boolean => !isBond(it) && 'group' in it && !it.rev && !it.hang && /^(?:O2|(?:S|Se|Te)[2-6])$/.test(it.group.map(itemText).join(''));

/** A sulfide, selenide or telluride written on a metal, the S2 of MoS2(O2) or the (S) of [W(S)(S2)(S4)]2−, and how many; null for anything else. */
const sulfideItem = (it: Item): { tok: Token; count: number } | null => {
  const alone = !isBond(it) && 'group' in it && !it.rev && !it.hang && !it.charge && it.group.length === 1 ? it.group[0] : null, x = alone ?? it;
  if (!['S', 'Se', 'Te'].some((e) => plainItem(x, e, alone ? 1 : undefined))) return null;
  const { tok } = x as { tok: Token };
  return { tok, count: alone ? (it as { count: number }).count : tok.count };
};

/** A ligand in brackets of its own, joined by its first atom. */
const inBrackets = (it: Item): boolean => !isBond(it) && 'group' in it && !it.rev && !it.hang;

/**
 * A metal's label whose sulfates, sulfites and carbonates are written without brackets (FeOHSO4, VOSO4, PdClSO4,
 * PdSO4(PPh3)2), with each as it is in brackets, Fe(OH)(SO4), so its O give no hydrogens; so with a hydrogen sulfate or
 * hydrogen carbonate (CuHSO4, Cu(HCO3)2) and a sulfonate written from its S or its other end (AgMeSO3, CuSO3Ph, Cu(MeSO3)2),
 * joined by one O as OMs is. `items` itself for any other label, and null for one whose anion has no place for the
 * label's bond: Cu2SO4 on a structure.
 */
function metalAnions(items: Item[], ext: number, charge = 0): Item[] | null {
  const [m] = items;
  const metal = !!m && 'tok' in m && m.tok.kind === 'el' && isMetal(elementNumber(m.tok.text) ?? 0) && !ALKALI.has(m.tok.text) ? m.tok : null;
  if (!metal || items.length < 2) return items;
  if (items.length === 3 && OXYANION_BONDS[items.slice(1).map(itemText).join('')] && items.slice(1).every((x) => plainItem(x))) return ext && metal.count > 1 ? null : items;
  // (sulfides before a disulfide or a peroxide in brackets, [MoOS2(S2)]2− and MoS(O2)2: each S²⁻ on the metal, Mo=S, not a chain the brackets go on, nor the S of a sulfate, Pt(O2)SO4)
  if (metal.count === 1 && items.some((x) => bracketedPair(x)) && items.slice(1).every((x, i) => bracketedPair(x) || ['O', 'S', 'Se', 'Te', ...HALIDE_SYMBOLS].some((e) => plainItem(x, e)) || (inBrackets(x) && (!i || inBrackets(items[i]) || [...HALIDE_SYMBOLS].some((e) => plainItem(items[i], e))))) && items.some((x) => sulfideItem(x)) && !items.some((x, i) => i > 0 && plainItem(x, 'O') && ['S', 'Se', 'Te'].some((e) => plainItem(items[i - 1], e)))) {
    items = items.map((x) => { const at = sulfideItem(x); return at ? { group: [{ tok: { ...at.tok, count: 1 } }], count: Math.max(1, at.count), charge: '', order: 2 } as Item : x; });
  }
  // (of more than one metal, Fe2(HSO4)6, only an anion in brackets)
  // (or carboxylates counted without them, Rh2OAc4)
  if (metal.count > 1 && items.length > 2 && plainItem(items[1], 'O', 1) && 'tok' in items[2] && /^(?:Ac|Piv|Bz|Tf|Ts|Ms)$/.test(items[2].tok.text) && items[2].tok.count > 1) {
    const { tok } = items[2];
    return [m, { group: [items[1], { tok: { ...tok, count: 1, charge: '' } }], count: tok.count, charge: tok.charge }, ...items.slice(3)];
  }
  if (metal.count > 1) return items.map((it) => { const own = !isBond(it) && 'group' in it && !it.rev && !it.hang ? acidAnion(it.group) ?? sulfonateAnion(it.group) : null; return own ? { ...it, group: own } as Item : it; });
  const out: Item[] = [m];
  // (whether a ligand starts at an item: straight after the metal, brackets, a halide or a hydroxide, not after a C, N or S its O would be on, PdCOMe)
  // (and after alkoxides or thiolates counted without brackets, TiOMe2OEt2)
  let counted = -1;
  const starts = (i: number): boolean => { const before = items[i - 1]; return i === 1 || i === counted || (!isBond(before) && 'group' in before) || /^(?:F|Cl|Br|I)\d?$/.test(itemText(before)) || (isH(before) && isHydroxide(items[i - 2], before)); };
  // (the alkoxides after an oxo, VOOiPr3 as VO(OiPr)3)
  // (and after groups that are all on the metal, Cp2Ti(OMe)2 written Cp2TiOMe2)
  const afterGroups = (i: number): boolean => i > 1 && items.slice(1, i).every((x) => !isBond(x) && ('group' in x || x.tok.kind === 'nick' || ['F', 'Cl', 'Br', 'I'].includes(x.tok.text)));
  const afterOxo = (i: number): boolean => i === 2 && (plainItem(items[1], 'O', 1) || plainItem(items[1], 'O', 2)) && plainItem(items[2], 'O', 1) && 'tok' in (items[3] ?? {}) && Math.max(1, (items[3] as { tok: Token }).tok.count) > 1;
  let next0 = 1;
  for (let i = 1; i < items.length; i++) {
    const it = items[i];
    if (!isBond(it) && 'group' in it && !it.rev && !it.hang) {
      // (a nitride, Mn(N)(TPP) or Os(N)Cl3: M≡N, not an N that what follows is on; the N of Fe(TPP)(N)Fe(TPP) is between two metals)
      const nitride = isNitride(it) && NITRIDO_METALS.has(metal.text);
      if (nitride && !items.slice(i + 1).some(withTransition)) {
        out.push({ ...it, charge: '', order: 3 });
        // (its charge, OsO3(N)−, is the complex's, on the metal)
        if (it.charge) out[0] = { tok: { ...metal, charge: it.charge } };
        continue;
      }
      // (that one, with no hydrogen its text doesn't write: M=N–M; and an imido, W(NPh)Cl4 or OsO(NtBu)3: M=N–R)
      const other = items[i + 1];
      if (nitride && !it.charge && other && metalItem(other) && withTransition(other)) { out.push({ ...it, group: [...it.group, ...items.slice(i + 1)], order: 2 }); break; }
      if ((!it.charge || it.count < 2) && !it.order && it.count < 5 && isImido(metal.text, it.group.map(itemText).join(''))) {
        out.push({ ...it, charge: '', order: 2 });
        if (it.charge) out[0] = { tok: { ...metal, charge: it.charge } };
        continue;
      }
      // (an oxide in brackets beside a nitride, Os(N)(O)Cl2, whose three bonds would leave no room for its double one)
      if (!it.charge && !it.order && it.count < 4 && it.group.length === 1 && plainItem(it.group[0], 'O', 1) && NITRIDO_METALS.has(metal.text) && items.slice(1, i).some(isNitride)) { out.push({ ...it, order: 2 }); continue; }
      const own = acidAnion(it.group) ?? sulfonateAnion(it.group);
      out.push(own ? { ...it, group: own } : it);
      continue;
    }
    // (oxides without brackets after an imido or a nitride, Mo(NPh)OCl2, on the metal too: no hypochlorite)
    // (but O(iPr)3 after one is three alkoxides)
    const last = out[out.length - 1], next2 = items[i + 1];
    if (i > 1 && (plainItem(it, 'O', 1) || plainItem(it, 'O', 2)) && !isBond(last) && 'group' in last && (last.order ?? 0) > 1 && plainItem((last.group[0]), 'N', 1) && (!next2 || !isBond(next2) && (('group' in next2 && !organyl(next2.group, 0)) || /^(?:F|Cl|Br|I)\d?$/.test(itemText(next2))))) {
      const { tok } = it;
      out.push({ group: [{ tok: { ...tok, count: 1 } }], count: Math.max(1, tok.count), charge: '', order: 2 });
      continue;
    }
    // (what is written from here to the next brackets or the end, found and copied without walking
    // the whole list at every step: a label of thousands of items was read in time growing with its
    // length squared)
    if (next0 < i) next0 = i;
    while (next0 < items.length && !(!isBond(items[next0]) && 'group' in items[next0])) next0++;
    const runLen = next0 - i;
    let kept: Item[] | null = null;
    const run = (): Item[] => (kept ??= items.slice(i, next0));
    // (a sulfonate with its group in brackets, CuSO3(CF3); an SO3 before a ligand, PdSO3(PPh3)2, is a sulfite)
    const on = items[i + 2], split = starts(i) && runLen === 2 && plainItem(it, 'S', 1) && plainItem(items[i + 1], 'O', 3) && on && !isBond(on) && 'group' in on && on.count <= 1 && !on.charge && organyl(on.group, 0) === on.group.length ? sulfonateAnion([...run(), ...on.group]) : null;
    if (split) { out.push({ group: split, count: 1, charge: '' }); i += 2; continue; }
    // (the anion and what is written to the end or the next brackets: SO4, HSO4, SO3Me, MeSO3)
    const before = items[i - 1], hydroxide = isHydroxide(before, it), next = items[i + 1];
    // (methyltrioxorhenium, ReO3Me or ReO3CH3: the methyl on the metal, not on an oxo; but VO3Me is a methoxide)
    if (!ext && i === 1 && ORGANYL_TRIOXO.has(metal.text) && plainItem(it, 'O', 3) && (carbonNick(next) || (next && !isBond(next) && 'group' in next && next.count <= 1 && !next.charge && organyl(next.group, 0) === next.group.length) ? items.length === 3 : plainItem(next, 'C', 1) && plainItem(items[3], 'H', 3) && items.length === 4)) {
      out.push({ group: items.slice(2), count: 1, charge: '' }, it);
      break;
    }
    // (a carboxylate, CuOCOPh: O–C(=O)–Ph, not an oxo and an acyl)
    if (starts(i) && plainItem(it, 'O', 1) && plainItem(next, 'C', 1) && plainItem(items[i + 2], 'O', 1) && organyl(items, i + 3)) {
      const n = 3 + organyl(items, i + 3);
      out.push({ group: items.slice(i, i + n), count: 1, charge: '' });
      i += n - 1;
      continue;
    }
    // (cyanides, Zn(CN)2 written ZnCN2: not a carbon with a hydrazine; but calcium cyanamide, CaCN2, and lead's have that formula: not read)
    const nitrogens = starts(i) && plainItem(it, 'C', 1) && next && 'tok' in next && (!items[i + 2] || isMetalLigandStart(items[i + 2])) ? (next.tok.kind === 'nick' && next.tok.text === 'N3' && next.tok.count <= 1 ? 3 : next.tok.text === 'N' ? next.tok.count : 0) : 0;
    if (plainItem(it) && nitrogens > 1 && nitrogens < 9 && next && 'tok' in next) {
      if (nitrogens === 2 && CYANAMIDES.has(metal.text)) return null;
      out.push({ group: [{ tok: { ...it.tok, kind: 'nick', text: 'CN', count: 1 } }], count: nitrogens, charge: next.tok.charge });
      i++;
      continue;
    }
    // (an acid anion is three items (HSO4), and a sulfonate has its S and O3 at one end or the
    // other: asked here, so a long run is never copied or walked for a label that has neither)
    const acid = hydroxide || runLen !== 3 ? null : acidAnion(run());
    const sulfonateEnds = runLen >= 3 && ((plainItem(items[i], 'S', 1) && plainItem(items[i + 1], 'O', 3))
      || (plainItem(items[i], 'O', 3) && plainItem(items[i + 1], 'S', 1))
      || (plainItem(items[next0 - 2], 'S', 1) && plainItem(items[next0 - 1], 'O', 3)));
    const sulfonate = acid || !sulfonateEnds || !(starts(i) || carbonNick(it) || plainItem(it, 'C')) ? null : sulfonateAnion(run());
    // (OMs, OTs and OPh, one ligand each, not an oxo with a sulfonyl or aryl on the metal; but VOPc is an oxo's)
    // (two of them without brackets, PdPPh3OAc2 or PdOAc2, or one with the complex's charge, PdOAc-: each an acetate, no oxo with two acetyls)
    if (starts(i) && plainItem(it, 'O', 1) && next && 'tok' in next && (/^(?:Ac|Piv|Bz|Tf|Ts|Ms)$/.test(next.tok.text) || (next.tok.text === 'Ph' && next.tok.count <= 1)) && (next.tok.count > 1 || next.tok.charge) && next.tok.count < 5) {
      out.push({ group: [it, { tok: { ...next.tok, count: 1, charge: '' } }], count: Math.max(1, next.tok.count), charge: next.tok.charge });
      i++;
      continue;
    }
    // (alkoxides, thiolates and hydroxides counted without brackets, Ti(OiPr)4 written TiOiPr4, or the ether, sulfide or water they spell: PdCl2SMe2)
    // (and with an R or Ar group, whose count is no number of its own there: TiOR4, Al(OAr)3 written AlOAr3)
    const generic = starts(i) && plainItem(it, 'O', 1) && next && 'tok' in next && next.tok.kind === 'generic' ? /^(R|Ar)(\d{1,2})?$/.exec(next.tok.text) : null;
    const n = generic ? Number(generic[2] ?? (next as { tok: Token }).tok.count) : 0;
    // (as many as the metal holds: PdOR3 has one group with a number)
    const typed = generic ? (next as { tok: Token }).tok.charge : '', most = generic ? (USUAL_STATE[metal.text] ?? HIGHEST_STATE[metal.text] ?? 3) - Math.min(0, typed ? signedCharge(typed) : charge) : 0;
    if (generic && (n !== 2 || typed ? n > 0 && n <= most : n <= (USUAL_STATE[metal.text] ?? 3) - items.reduce((t, _x, k) => t + (k === 0 || k === i || k === i + 1 ? 0 : ligandCharge(items, k)), ext + Math.min(0, charge)))) {
      out.push({ group: [it, { tok: { ...(next as { tok: Token }).tok, text: n === 1 ? generic[0] : generic[1], count: 1, charge: '' } }], count: n, charge: typed });
      i++;
      counted = i + 1;
      continue;
    }
    // (more than the metal holds, PdOR3, or its number 1, TiOR1: one alkoxide whose group has a number)
    if (generic && n > 0) {
      out.push({ group: [it, { tok: { ...(next as { tok: Token }).tok, charge: '' } }], count: 1, charge: typed });
      i++;
      counted = i + 1;
      continue;
    }
    const several = starts(i) || afterOxo(i) || afterGroups(i) ? countedLigand(items, i, metal.text, ext + charge) : null;
    if (several) { out.push(several); i++; counted = i + 1; continue; }
    // (a silyloxide spelled out, PdPPh3OSiMe3)
    const on3 = items[i + 2];
    if (starts(i) && plainItem(it, 'O', 1) && plainItem(next, 'Si', 1) && on3 && 'tok' in on3 && on3.tok.kind === 'nick' && on3.tok.count === 3) {
      out.push({ group: [it, next, { tok: { ...on3.tok, charge: '' } }], count: 1, charge: on3.tok.charge });
      i += 2;
      counted = i + 1;
      continue;
    }
    // (and with two kinds of group, OSiMe2tBu)
    const on4 = items[i + 3];
    if (starts(i) && plainItem(it, 'O', 1) && plainItem(next, 'Si', 1) && on3 && on4 && 'tok' in on3 && 'tok' in on4 && !on3.tok.charge && [on3, on4].every((x) => x.tok.kind === 'nick' && nickGraph(x.tok.text).atoms[0]?.z === 6) && Math.max(1, on3.tok.count) + Math.max(1, on4.tok.count) === 3) {
      out.push({ group: [it, next, on3, { tok: { ...on4.tok, charge: '' } }], count: 1, charge: on4.tok.charge });
      i += 3;
      counted = i + 1;
      continue;
    }
    if (starts(i) && plainItem(it, 'O', 1) && (carbonNick(next) || sulfurNick(next))) {
      out.push({ group: [it, next], count: 1, charge: '' });
      i++;
      continue;
    }
    if (acid || sulfonate) { out.push({ group: (acid ?? sulfonate)!, count: 1, charge: '' }); i += runLen - 1; continue; }
    // (only a two-item anion is named here, SO4 or CO3: a long run is never joined into a string)
    const name = runLen === 2 ? run().map(itemText).join('') : '';
    // (not HSO4, whose H is the anion's, but the OH of FeOHSO4; an SO3 not after an organic group, whose sulfonate it is)
    // (nor an SO3 at the end of a chain on the metal, the CH2 of Cu(CH2)3SO3: a sulfonic acid)
    if (runLen === 2 && run().every((x) => plainItem(x)) && OXYANION_BONDS[name] && OXYANION_LIGANDS[name] && !(name === 'SO3' && isLinker(before))
      && (i === 1 || !isH(before) || isHydroxide(items[i - 2], before))
      && (name !== 'SO3' || i === 1 || isH(before) || (!isBond(before) && 'group' in before) || /^(?:O|F|Cl|Br|I)\d?$/.test(itemText(before)) && items.slice(1, i).every((x) => itemText(x) !== 'C'))) {
      out.push({ group: run(), count: 1, charge: '' });
      i++;
      continue;
    }
    out.push(it);
  }
  return out;
}

/** Whether an item after a ligand is a metal's next one: brackets, a halide, or an O or S. */
const isMetalLigandStart = (it: Item): boolean => !isBond(it) && ('group' in it || ['F', 'Cl', 'Br', 'I', 'O', 'S'].some((x) => plainItem(it, x)));

/**
 * The oxidation state each metal has in its ordinary alkoxides, hydroxides and halides, to tell M(OR)2 from the ether complex M·OR2
 * where a label writes MOR2 (N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, the halides and oxides of each
 * group's chapter). 3 for any metal left out, the lanthanides' state among them.
 */
const USUAL_STATE: Record<string, number | undefined> = Object.assign(Object.create(null) as Record<string, number>, {
  Be: 2, Mg: 2, Ca: 2, Sr: 2, Ba: 2, Zn: 2, Cd: 2, Hg: 2, Ni: 2, Cu: 2, Pd: 2, Pt: 2, Pb: 2, Ag: 1, Tl: 1,
  Ti: 4, Zr: 4, Hf: 4, Sn: 4, Th: 4, V: 5, Nb: 5, Ta: 5, Mo: 6, W: 6, Re: 7, U: 6,
});

/** Metals whose thiolates beside other charged ligands are ordinary ones, Cp2Ti(SPh)2 (Greenwood and Earnshaw, 2nd ed., 1997, chapter 21). */
const GROUP_4: ReadonlySet<string> = new Set(['Ti', 'Zr', 'Hf']);

/**
 * Lower states whose halides take an ether or water, by the halide's count: SnCl2·OH2, VCl3·OEt2, MoCl4·OEt2, not an alkoxide of the highest one
 * (Greenwood and Earnshaw, 2nd ed., 1997, chapters 10 and 22 to 24). TiCl2(OR)2 is titanium(IV)'s.
 */
const LOWER_HALIDES: Record<string, readonly number[] | undefined> = Object.assign(Object.create(null) as Record<string, readonly number[]>, {
  Sn: [2], V: [2, 3], Mo: [2, 3, 4], W: [4], Re: [3, 4, 5], U: [3, 4],
});

/** The metals whose hydroxides are not the ordinary compound a bare MOH2 means, Mg(OH)2 or Cu(OH)2: on these OH2 is water. */
const PRECIOUS: ReadonlySet<string> = new Set(['Ru', 'Rh', 'Pd', 'Os', 'Ir', 'Pt', 'Ag', 'Au']);

/** The halogens a metal holds as halides, by their symbols (HALIDES, imported, has their atomic numbers). */
// duplicate-ok: the symbols a label is written with, not the atomic numbers of a graph's atoms
const HALIDE_SYMBOLS: ReadonlySet<string> = new Set(['F', 'Cl', 'Br', 'I']);

/** How many halides an item is, bare (Cl2) or in brackets of its own ((Cl)2), and 0 for anything else. */
function halideAtoms(it: Item): number {
  if (isBond(it)) return 0;
  if ('group' in it) return it.group.length === 1 ? it.count * halideAtoms(it.group[0]) : 0;  // (a group of one atom only, (Cl)2, not one that starts with a halogen, (F3C))
  return it.tok.kind === 'el' && HALIDE_SYMBOLS.has(it.tok.text) ? Math.max(1, it.tok.count) : 0;
}

/** The charges a ligand written after a metal gives it: 1 for each halide, alkyl, cyanide, alkoxide or carboxylate, 2 for an oxo, and 0 for a phosphine, an ether or CO. */
function ligandCharge(items: Item[], i: number): number {
  const it = items[i], before = items[i - 1], n = 'tok' in it ? Math.max(1, it.tok.count) : 'group' in it ? it.count : 0;
  if (isBond(it)) return 0;
  if ('group' in it) {
    const [a, b] = it.group, name = it.group.map(itemText).join('');
    if (OXYANION_LIGANDS[name]) return n * OXYANION_LIGANDS[name].ends.length;
    // (a halide in brackets of its own, the Cl of Pd(Cl)2OEt2, gives what the bare one gives; not a group that starts with one, the (F3C) of Ti(F3C)2OEt2)
    if (it.group.length === 1 && !isBond(a) && 'tok' in a && a.tok.kind === 'el' && HALIDE_SYMBOLS.has(a.tok.text)) return n * Math.max(1, a.tok.count);
    if (it.group.length === 1) return !isBond(a) && 'tok' in a && a.tok.kind === 'nick' ? n * nickCharge(a.tok.text) : plainItem(a, 'O') || (it.order === 2 && (plainItem(a, 'S') || plainItem(a, 'Se'))) ? 2 * n : isH(a) || ['F', 'Cl', 'Br', 'I'].some((x) => plainItem(a, x, 1)) ? n : 0;
    // (an ether, water, a phosphine, an amine and CO have a pair to give, and no charge)
    if (plainItem(a, 'P') || plainItem(a, 'As') || plainItem(a, 'N') || name === 'CO' || name === 'OC' || (isH(a) && !isBond(b))) return 0;
    return plainItem(a, 'O') || plainItem(a, 'S') ? (it.group.length === 2 && !isBond(b) && 'tok' in b && b.tok.count > 1 ? 0 : n) : n;
  }
  if (it.tok.kind === 'nick') {
    // (on a phosphorus, a nitrogen or a carbon of the ligand's, the Ph3 of PPh3, it is not the metal's)
    let k = i - 1;
    while (k > 0 && !isBond(items[k]) && 'tok' in items[k] && ((items[k] as { tok: Token }).tok.kind === 'nick' || isH(items[k]))) k--; // bounded: k goes down to 0
    if (k > 0 && ['P', 'As', 'N', 'C', 'Si'].some((x) => plainItem(items[k], x))) return 0;
    return n * (before && plainItem(before, 'O', 1) ? 1 : nickCharge(it.tok.text));
  }
  if (it.tok.kind !== 'el') return 0;
  const next = items[i + 1];
  // (an O or S with a group or a hydrogen after it is counted by that)
  return ['F', 'Cl', 'Br', 'I'].includes(it.tok.text) ? n : isH(it) ? (i === 1 || (before && plainItem(before, 'O', 1)) ? n : 0) : (it.tok.text === 'O' || it.tok.text === 'S') && !(next && (isH(next) || ('tok' in next && next.tok.kind === 'nick'))) ? 2 * n : 0;
}
/** The same for an abbreviation. */
function nickCharge(name: string): number {
  if (/^Cp/.test(name)) return 1;
  if (L_LIGANDS.has(name) || L_LIGAND_NAMES.has(name)) return 0;
  if (twoAcidH(name)) return 2;
  const g = nickGraph(name), head = g.atoms[0];
  // (a phosphine's P or an amine's N has its three groups, PPh3: no bond left)
  return head && [7, 15, 33].includes(head.z) && !implicitHydrogens(head.z, valenceOfBonds(g.bonds.filter((x) => x.a === 0 || x.b === 0).map((x) => x.order), head.z), head.charge) ? 0 : 1;
}

/**
 * An O or S after a metal and a counted group or hydrogen, OiPr4, SPh2 or OH2, as the ligands it stands for: three or more are always
 * that many alkoxides or thiolates. Two are alkoxides where the metal's usual state has room for both, Pd(OMe)2, TiCl2(OiPr)2, and one
 * ether or water where it has not, PdCl2·OEt2 or Cr(CO)5·OEt2. An S with two groups beside other charged ligands is a sulfide, AuCl·SMe2 and CuBr·SMe2, but not on a metal of
 * group 4 with room for both, Cp2Ti(SPh)2. One SPh is a thiolate. Null for anything else.
 */
function countedLigand(items: Item[], i: number, metal: string, given: number): Item | null {
  const it = items[i], on = items[i + 1];
  if (!on || !('tok' in on) || !(plainItem(it, 'O', 1) || plainItem(it, 'S', 1))) return null;
  const n = Math.max(1, on.tok.count), one = { tok: { ...on.tok, count: 1, charge: '' } }, oxygen = it.tok.text === 'O', { charge } = on.tok;
  // (TiOTMS4 too, and SH)
  if (!(carbonNick(one) || (oxygen && nickOn(one, 14)) || (!oxygen && plainItem(one, 'H')) || (n > 1 && oxygen && plainItem(one, 'H'))) || n > 6) return null;
  if (n === 1) return { group: [it, one], count: 1, charge };
  // (the charge typed on any of them is the complex's, AlOMe2Cl2−)
  const total = given + items.reduce((t, x) => { const c = isBond(x) ? '' : ('tok' in x ? x.tok : x).charge; return t + (c ? signedCharge(c) : 0); }, 0);
  const others = items.reduce((t, _x, k) => t + (k === 0 || k === i || k === i + 1 ? 0 : ligandCharge(items, k)), total);
  // (OH2 on a platinum metal, silver or gold is water, as PdOH2 is counted; not in an anion, Au(OH)2−)
  const water = n === 2 && plainItem(one, 'H') && PRECIOUS.has(metal) && total >= 0;
  // (and beside three or more CO, two and a Cp, or five other donors, Cr(CO)5·OEt2, CpMn(CO)2·SMe2 and Co(NH3)5·OH2: no metal has the places, or in a
  // carbonyl the charge, for both; but not in an anion, Re(CO)3(OMe)2−, nor with two CO, Ru(CO)2(PPh3)2(SPh)2)
  const pairs = items.reduce((t, x, k) => t + (k && 'group' in x && !ligandCharge(items, k) ? x.count : 0), 0), carbonyls = items.reduce((t, x) => t + ('group' in x && /^(?:CO|OC)$/.test(x.group.map(itemText).join('')) ? x.count : 0), 0);
  const halides = items.reduce((t, x) => t + halideAtoms(x), 0);
  const sandwich = items.some((x) => !isBond(x) && 'tok' in x && x.tok.kind === 'nick' && /^Cp/.test(x.tok.text));
  const neutral = n === 2 && (water || (others >= 0 && (carbonyls > 2 || (carbonyls > 1 && sandwich) || pairs > 4)) || others + 2 > (metal === 'Cr' && plainItem(items[1], 'O') ? 6 : USUAL_STATE[metal] ?? 3) || (!oxygen && others > 0 && !GROUP_4.has(metal) && !sandwich) || (halides === others && !!LOWER_HALIDES[metal]?.includes(others)));
  return neutral ? { group: [it, { tok: { ...on.tok, charge: '' } }], count: 1, charge } : { group: [it, one], count: n, charge };
}

/**
 * A metal's label with the ligands countedLigand reads in it written in brackets, PdOMe2 as Pd(OMe)2 and PdCl2SMe2 as PdCl2(SMe2), for a
 * reader that goes by the text; the label itself where it has none. `ext` is what its bonds in the drawing come to, `charge` the
 * complex's charge where the text doesn't have it: the ligands are the same wherever the charge is written.
 */
export function countedInBrackets(label: string, ext = 0, charge = 0): string {
  try {
    return bracketsCounted(label, ext, charge);
  } catch (e) {
    // (a label of thousands of atoms, ZrO(CH2)3000Me, is not read)
    if (!(e instanceof TooBig)) throw e;
    return label;
  }
}
function bracketsCounted(label: string, ext: number, charge: number): string {
  if (label.length > MAX_LABEL_TEXT || !/[OS][^()]*\d|O(?:R|Ar)/.test(label)) return label;
  const items = groupItems(formulaGroups(tokenize(label))), read = items && metalAnions(items, ext, charge);
  if (!items || !read) return label;
  const given = new Set(items);
  let out = '', from = 0;
  for (const it of read) {
    if (given.has(it) || isBond(it) || !('group' in it) || it.group.length !== 2) continue;
    const [a, b] = it.group;
    // (an alkoxide with an open R, its count or number in the group's name: TiOR4 as Ti(OR)4, PdOR3 as Pd(OR3))
    if (!isBond(a) && !isBond(b) && 'tok' in a && 'tok' in b && b.tok.kind === 'generic' && a.tok.at !== undefined && b.tok.at !== undefined && a.tok.at >= from) {
      const end = b.tok.at + b.tok.text.length, digit = it.count > 1 ? String(it.count).length : 0;
      out += `${label.slice(from, a.tok.at)}(${label.slice(a.tok.at, end)})${it.count > 1 ? it.count : ''}`;
      from = end + digit;
      continue;
    }
    if (isBond(a) || isBond(b) || !('tok' in a) || !('tok' in b) || !(plainItem(a, 'O') || plainItem(a, 'S')) || a.tok.at === undefined || b.tok.countAt === undefined || a.tok.at < from) continue;
    const digits = /^\d*/.exec(label.slice(b.tok.countAt))![0];
    if (!(Number(digits) > 1)) continue;
    // (one O or S with both groups, or as many of them as the count)
    const whole = it.count <= 1;
    out += `${label.slice(from, a.tok.at)}(${label.slice(a.tok.at, b.tok.countAt)}${whole ? digits : ''})${whole ? '' : it.count}`;
    from = b.tok.countAt + (whole ? digits.length : String(it.count).length);
  }
  return out + label.slice(from);
}

/** Metals whose oxides RMO3 have the organic group on the metal: methyltrioxorhenium and its technetium and manganese kin. */
const ORGANYL_TRIOXO: ReadonlySet<string> = new Set(['Re', 'Tc', 'Mn']);
/** Whether an item is one abbreviation joined by an atom of element `z`, not a ligand that bonds a metal some other way (Cp, COD, IPr, salen). */
const nickOn = (it: Item | undefined, z: number): boolean => !!it && 'tok' in it && it.tok.kind === 'nick' && !it.tok.charge && Math.max(1, it.tok.count) === 1
  && nickGraph(it.tok.text).atoms[0]?.z === z && !/^Cp/.test(it.tok.text) && !L_LIGAND_NAMES.has(it.tok.text) && !twoAcidH(it.tok.text);
const carbonNick = (it: Item | undefined): boolean => nickOn(it, 6), sulfurNick = (it: Item | undefined): boolean => nickOn(it, 16);

/** How many items from `i` are a whole organic group joined by its C: 1 for Me, Ph or CF3 as an abbreviation, 2 for CH3, C2H5 or CF3 as elements; 0 for none. */
const organyl = (items: Item[], i: number): number => {
  if (carbonNick(items[i])) return 1;
  const [c, h] = [items[i], items[i + 1]];
  return plainItem(c, 'C') && (plainItem(h, 'H') || plainItem(h, 'F')) && h.tok.count === 2 * Math.max(1, c.tok.count) + 1 ? 2 : 0;
};

/** A metal of a label's formula, not one in a group in brackets. */
const metalItem = (it: Item): boolean => 'tok' in it && it.tok.kind === 'el' && isMetal(elementNumber(it.tok.text) ?? 0);
/** Whether an item is or holds a transition metal: what an N may stand between, unlike the tin of a stannyl beside it. */
const withTransition = (it: Item): boolean => !isBond(it) && ('group' in it ? it.group.some(withTransition) : metalItem(it) && dBlock(elementNumber(it.tok.text) ?? 0));
/** A nitride in brackets, the (N) of Mn(N)(TPP). */
const isNitride = (it: Item): boolean => !isBond(it) && 'group' in it && it.group.length === 1 && plainItem(it.group[0], 'N', 1) && it.count <= 1 && !it.order && !it.rev && !it.hang;
/** Whether an item is a metal, or a group in brackets with one in it. */
const withMetal = (it: Item): boolean => !isBond(it) && ('group' in it ? it.group.some(withMetal) : metalItem(it));
/** An element of a label with no charge or mass number of its own. */
const plainItem = (it: Item | undefined, symbol?: string, count?: number): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el' && !it.tok.charge && !it.tok.mass
  && (symbol === undefined || it.tok.text === symbol) && (count === undefined || Math.max(1, it.tok.count) === count);

/** HSO4, HSO3 and HCO3 as a metal's ligand, joined by an O: O–S(=O)2–OH and O–C(=O)–OH; null for any other items. */
function acidAnion(items: Item[]): Item[] | null {
  const [h, c, o] = items;
  if (items.length !== 3 || !plainItem(h, 'H', 1) || !(plainItem(c, 'S', 1) || plainItem(c, 'C', 1)) || !(plainItem(o, 'O', 3) || (c.tok.text === 'S' && plainItem(o, 'O', 4)))) return null;
  const one: Item = { tok: { ...o.tok, count: 1, explicit: false } };
  // (hydrogen sulfite is O–S(=O)–OH, not a sulfonic acid's S–H)
  if (c.tok.text === 'S' && o.tok.count === 3) return [one, c, { group: [one], count: 1, charge: '' }, { group: [one, h], count: 1, charge: '' }];
  return [one, c, { tok: { ...o.tok, count: o.tok.count - 1 } }, h];
}

/**
 * A group in brackets written from its far end after the atom it is on, N(PhCH2)3, P(CF3CH2)3 or N(PhCO)2, joined by its last
 * CH2, CO or CH2O: its first group, which makes one bond, has none for that atom. `items` itself for any other label.
 */
function groupsBack(items: Item[]): Item[] { // bounded: a group's own items are fewer than the label's
  const back = (it: Item, i: number): boolean => {
    if (!i || isBond(it) || !('group' in it) || it.rev || it.hang || it.charge) return false;
    const first = it.group[0];
    // (a phenylene has a bond at each end: O(C6H4CO)OMe is joined by the ring)
    if (!isBond(first) && isPhenylene(first)) return false;
    const on = sulfurNick(first) || ['F', 'Cl', 'Br', 'I'].some((x) => plainItem(first, x, 1)) ? 1 : organyl(it.group, 0);
    return on > 0 && /^(?:(?:CH2)+O?|CO)$/.test(it.group.slice(on).map((x) => (plainItem(x) ? itemText(x) : '?')).join(''));
  };
  // (and in the brackets of a ligand, Pd(P(PhCH2)3)2)
  const out = items.map((it, i): Item => {
    if (isBond(it) || !('group' in it)) return it;
    if (back(it, i)) return { ...it, rev: true };
    const group = it.rev || it.hang ? it.group : groupsBack(it.group);
    return group === it.group ? it : { ...it, group };
  });
  return out.some((it, i) => it !== items[i]) ? out : items;
}

/**
 * A sulfinate, sulfonate, phosphinate, carboxylate, dithiocarbamate or xanthate with no bond to a structure, however it is written
 * (PhSO2, O2SPh, SO2Ph, O3SMe, Ph2PO2, O2P(OEt)2, H2PO2, O2CPh, Et2NCS2, S2COEt), from the O or S that carries its −: O–S(=O)–Ph,
 * not a chain O–O–S. Null for any other items.
 */
function oxyanion(items: Item[]): Item[] | null {
  const n = items.length, whole = (out: Item[]): Item[] | null => { const b = new LabelBuilder(1); b.seq(out); return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() ? out : null; };
  const one = (it: { tok: Token }): Item => ({ tok: { ...it.tok, count: 1, explicit: false } });
  const oxo = (it: { tok: Token }): Item => ({ group: [one(it)], count: 1, charge: '', order: 2 });
  if (n < 3 || items.some(isBond)) return null;
  const [a, b] = items, y = items[n - 2], z = items[n - 1];
  // (not the C(=O)N of CONHCH2CH2SO3, which read from its S would be a methoxy's)
  if (plainItem(a, 'C', 1) && plainItem(b, 'O', 1)) return null;
  const sulfonate = sulfonateAnion(items);
  if (sulfonate) return sulfonate;
  const two = (it: Item | undefined): it is { tok: Token } => plainItem(it, 'O', 2) || plainItem(it, 'S', 2);
  const center = (it: Item | undefined, o: Item) => plainItem(it, 'C', 1) || plainItem(it, 'P', 1) || (plainItem(o, 'O') && (plainItem(it, 'S', 1) || plainItem(it, 'Se', 1)));
  // (what is on it: for a carbon or sulfur one group, by its C; for a phosphorus two, or hydrogens)
  const on = (its: Item[], c: Item, before: boolean): Item[] | null => {
    if (!plainItem(c, 'P')) return !before ? its : acylBefore(its);
    return before ? its.map((it) => ('group' in it ? { ...it, rev: true } : it)) : its;
  };
  const made = (o: { tok: Token }, c: Item, rest: Item[], before: boolean): Item[] | null => {
    const r = on(rest, c, before), first = r?.[0];
    if (!r || !first || (isH(first) && !plainItem(c, 'P') && !(plainItem(c, 'C') && plainItem(first, 'H', 1) && r.length === 1)) || ((plainItem(c, 'S') || plainItem(c, 'Se')) && !(carbonNick(first) || plainItem(first, 'C') || isPhenylene(first)))) return null;
    return whole([one(o), c, ...(isH(first) ? r : []), oxo(o), ...(isH(first) ? [] : r)]);
  };
  if (two(a) && center(b, a)) return made(a, b, items.slice(2), false);
  if (two(z) && center(y, z)) return made(z, y, items.slice(0, -2), true);
  return (plainItem(a, 'S', 1) || plainItem(a, 'P', 1)) && plainItem(b, 'O', 2) ? made(b, a, items.slice(2), false) : null;
}

/** A halogen's oxygens with one − (ClO, ClO2, ClO3, BrO3, IO4), each O with its bond single and the halogen with the charge left, as the files write perchlorate; null for any other items. */
function halogenOxide(items: Item[]): MiniGraph | null {
  const [x, o] = items;
  if (items.length !== 2 || !plainItem(x) || !['Cl', 'Br', 'I'].includes(x.tok.text) || x.tok.count > 1 || !plainItem(o, 'O') || o.tok.count > 4) return null;
  const n = Math.max(1, o.tok.count), at = (z: number, charge: number): MiniAtom => ({ z, charge, aromatic: false, dummy: false });
  return { atoms: [at(elementNumber(x.tok.text)!, n - 1), ...Array.from({ length: n }, () => at(8, -1))], bonds: Array.from({ length: n }, (_, i) => ({ a: 0, b: i + 1, order: 1 })) };
}

/** The anion of a group written with its own atom last, which its − goes on in place of a bond ((Me3Si)2N, EtS, Ph2P, Me3SiO): the group joined by that atom; null for any other label. */
function anionGroup(text: string): MiniGraph | null {
  // (not an acid's hydrogens first, H2SO4, nor a chain of its oxygens)
  const g = text && !/^H/.test(text) ? groupWritten(text)?.g : null, head = g?.atoms[0];
  if (g?.bonds.some((b) => g.atoms[b.a].z === 8 && g.atoms[b.b].z === 8)) return null;
  // (nor through the two sulfurs of a phosphorus, S2P(OEt)2)
  if (/^\(?S2(?:P|As)/.test(text)) return null;
  return g && head && [7, 8, 14, 15, 16, 32, 34, 50, 52].includes(head.z) && !head.charge ? { atoms: g.atoms.map((x) => ({ ...x })), bonds: g.bonds } : null;
}

/**
 * The ions of a salt with its alkali metal at the end of an O or S (PhONa, AcONa, HCO2Na, PhSNa), as NaOPh and NaOAc are read, and
 * of one with two or more of them before a metal and its ligands (K2PtCl4, K3Fe(CN)6), as KAuCl4 is: the − is the metal's.
 */
function alkaliIons(g: MiniGraph): void {
  const on = new Map<number, number[]>();
  g.atoms.forEach((a, i) => {
    if (!ALKALI.has(SYMBOLS[a.z]) || a.charge || a.hCount) return;
    const own = g.bonds.filter((b) => b.a === i || b.b === i), to = own.length === 1 && own[0].order === 1 ? (own[0].a === i ? own[0].b : own[0].a) : -1;
    if (to >= 0) on.set(to, [...(on.get(to) ?? []), i]);
  });
  for (const [to, metals] of on) {
    const z = g.atoms[to].z;
    if (g.atoms[to].charge || !(metals.length === 1 && [8, 16, 34, 52].includes(z)) && !(metals.length > 1 && isMetal(z) && !ALKALI.has(SYMBOLS[z]))) continue;
    g.atoms[to].charge = -metals.length;
    for (const i of metals) g.atoms[i].charge = 1;
    g.bonds = g.bonds.filter((b) => !((b.a === to && metals.includes(b.b)) || (b.b === to && metals.includes(b.a))));
  }
}

/** Whether an uncharged alkali metal has two or more plain bonds, the label's `ext` to the structure included, one of them to an atom that isn't a neutral ligand. */
function metalInChain(g: MiniGraph, ext: number): boolean {
  return g.atoms.some((a, i) => !a.dummy && !a.charge && ALKALI.has(SYMBOLS[a.z]) && g.bonds.reduce((t, b) => t + (b.order < 4 && (b.a === i || b.b === i) ? 1 : 0), i ? 0 : ext) + (a.hCount ?? 0) > 1);
}

/** Two to four alkali metal ions and the oxo ion written with them, its − on its oxygens (Na2WO4, K2CrO4, Na2HPO4), not bonded; undefined for any other label. */
function alkaliOxoSalt(label: string): MiniGraph | undefined {
  // (a phosphite, whose H is on its P: IUPAC Red Book 2005, table IX, hydridotrioxidophosphate)
  const phosphite = /^(Li|Na|K|Rb|Cs)(?:(2)HPO3|H2PO3)$/.exec(label);
  const sulfinate = /^(Li|Na|K|Rb|Cs)(?:SO2H|HSO2|O2SH|\((?:SO2H|HSO2|O2SH)\))$/.exec(label);
  if (sulfinate) return parseSmiles(`[${sulfinate[1]}+].[O-][SH]=O`);
  if (phosphite) return parseSmiles(phosphite[2] ? `[${phosphite[1]}+].[${phosphite[1]}+].[O-][PH](=O)[O-]` : `[${phosphite[1]}+].[O-][PH](=O)O`);
  const m = /^(Li|Na|K|Rb|Cs)([2-4])([A-Z][A-Za-z\d]{1,12})$/.exec(label);
  if (!m) return undefined;
  const n = Number(m[2]), hydrogen = n === 2 && m[3] === 'HPO4' ? buildLabel(m[3], 0, -2) : null, ion = hydrogen?.dianion ? hydrogen.g : oxoMetalate(m[3], -n);
  if (!ion || ion.atoms.filter((a) => a.z === 8 && a.charge === -1).length !== n) return undefined;
  const metals = Array.from({ length: n }, (): MiniAtom => ({ z: elementNumber(m[1])!, charge: 1, aromatic: false, dummy: false }));
  return { atoms: [...metals, ...ion.atoms], bonds: ion.bonds.map((b) => ({ ...b, a: b.a + n, b: b.b + n })) };
}

/** Whether a − on this group would go on its first carbon though its text may name another atom last (EtS, MeSO2S and (Me3Si)2N, but not CH2CO2 or CN): then anionGroup reads it. */
function carbonFirst(g: MiniGraph): boolean {
  const used = g.atoms.map((_, i) => g.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0));
  return g.atoms[0].z === 6 && !g.atoms.some((a) => a.charge) && g.bonds.every((b) => b.order < 3) && negativeChargeSite(g.atoms, used, 0, -1, undefined, g.bonds) === 0;
}

/** Whether a label's atoms are not all joined to each other. */
function inPieces(g: MiniGraph): boolean {
  const reached = new Set([0]), next = [0];
  const on = g.atoms.map((): number[] => []);
  for (const b of g.bonds) { on[b.a].push(b.b); on[b.b].push(b.a); }
  for (const i of next) for (const k of on[i]) if (!reached.has(k)) { reached.add(k); next.push(k); } // bounded: each atom once
  return reached.size < g.atoms.length;
}

/** Whether a label with a carbon or phosphorus in it, or a sulfur after its oxygens, was read with a bond between two oxygens or two sulfurs that its text writes with one count, the O2 of NaO2SMe. */
function chainedPair(g: MiniGraph, text: string): boolean {
  return /^[(\[]?(?:O|S)[2-4]\)?[A-Z(]/.test(text) && g.bonds.some((b) => (g.atoms[b.a].z === 8 || g.atoms[b.a].z === 16) && g.atoms[b.a].z === g.atoms[b.b].z) && g.atoms.some((a) => a.z === 6 || a.z === 15 || (a.z === 16 && /^[(\[]?O/.test(text)));
}

/** An alkali metal's ion and the anion written with it (NaBH4, KOtBu, PhSO2Na, KReO4), not bonded; null where the anion isn't read. */
function alkaliSalt(cation: Item, own: Item[], last: boolean, text = ''): { g: MiniGraph | null; over: OverValent[]; own?: Set<number> } | null {
  // (KCNBH3, like NaCNBH3, is the cyanoborohydride, its cyanide's C on the B)
  if (/^(?:CN|\(CN\))BH3$/.test(text)) return alkaliSalt(cation, groupItems(formulaGroups(tokenize('BH3CN')))!, last, 'BH3CN');
  const metal = new LabelBuilder(0);
  metal.seq([cation]);
  metal.g.atoms[0].charge = 1;
  // (NaHCO3, Na(HCO3) and KMeSO3: the − on an O, as on its own)
  const [only] = own, inside = own.length === 1 && !isBond(only) && 'group' in only && only.count <= 1 && !only.charge ? only.group : own;
  const read = acidAnion(inside) ?? oxyanion(inside);
  if (last && !read && !/^(?:SO3H|SeO3H|PO3H2|HSO3|HSeO3|H2PO3)$/.test(text)) return null;
  // (a metal's or nonmetal's oxygens, ReO4 and VO3: the ion, its charge on an O)
  const known = read || last ? null : halogenOxide(inside) ?? oxoMetalate(inside.map(itemText).join(''), -1), ion = known?.atoms.some((x) => x.z === 8 && x.charge) ? known : null;
  let anion = new LabelBuilder(0);
  anion.given = -1;
  if (!ion) anion.seq(read ?? own);
  let built = ion ? null : anion.finish(), group = ion || read || (built && anion.whole() && !anion.overValent().length && !carbonFirst(built) && !(!isBond(own[0]) && 'group' in own[0] && own[0].hang)) ? null : anionGroup(text);
  if (group) { group.atoms[0].charge -= 1; }
  // (a carbanion written after its groups, Na(Me3Si)2CH as NaCH(SiMe3)2)
  const turned = !ion && !read && !group && built && (anion.overValent().length || inPieces(built) || built.atoms[0].z === 14) && !isBond(own[0]) && 'group' in own[0] && own[0].count > 1 ? leadingGroupsFirst(own) : null;
  if (turned) { anion = new LabelBuilder(0); anion.seq(turned); built = anion.finish(); if (anion.isFull()) return { g: null, over: [] }; }
  let ga = group ?? (ion ? { atoms: ion.atoms.map((x) => ({ ...x })), bonds: ion.bonds } : built);
  if (!ga) return null;
  // (not one in pieces, nor a chain through oxygens or sulfurs the text writes on one atom, NaO2S(C6H4Me): not read, so it is flagged)
  if (built && ga === built && (inPieces(built) || chainedPair(built, text))) return { g: null, over: [] };
  // (NaSO3H and NaPO3H2: the − on an oxygen, as for SO3H− and PO3H2−)
  const acid: LabelRead = { g: group ? { ...ga, atoms: ga.atoms.map((x, i) => (i ? x : { ...x, charge: x.charge + 1 })) } : ga, over: [] };
  if (!ion && !read) sulfiteAnion(acid);
  if (acid.oxyanion) { ga = acid.g!; ga.atoms[0].charge -= 1; }
  // (else where a − beside the anion's own label goes: MeSO2S on its last S, EtO on its O)
  if (!ion && !group && !acid.oxyanion && !own.some((it) => (isBond(it) ? false : 'tok' in it ? it.tok.charge : it.charge))) {
    const at = read ? 0 : negativeChargeSite(ga.atoms, ga.atoms.map((_, i) => ga.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0)), 0, -1, undefined, ga.bonds);
    ga.atoms[Math.max(0, at)].charge -= 1;
  }
  const joined = (p: MiniGraph, q: MiniGraph): MiniGraph => ({ atoms: [...p.atoms, ...q.atoms], bonds: [...p.bonds, ...q.bonds.map((b) => ({ ...b, a: b.a + p.atoms.length, b: b.b + p.atoms.length }))] });
  const whole = ga;
  const mine = ion ? undefined : group ? buildLabel(text, 1).written : anion.written();
  return { g: last ? joined(whole, metal.g) : joined(metal.g, whole), own: mine && new Set([...mine].map((k) => k + (last ? 0 : 1))), over: group ? [] : anion.overValent().map((o) => ({ ...o, atom: o.atom + (last ? 0 : 1) })) };
}

/** alkaliSalt for a salt written with its metal last, as an acid's sodium salt is: PhSO2Na, CF3SO3K. Null for any other label. */
function alkaliLast(items: Item[]): ReturnType<typeof alkaliSalt> {
  const m = items[items.length - 1], own = items.slice(0, -1);
  return plainItem(m, undefined, 1) && ALKALI.has(m.tok.text) && !own.some((it) => !isBond(it) && ('tok' in it ? it.tok.charge : it.charge)) ? alkaliSalt(m, own, true, own.map(itemText).join('')) : null;
}

/** An anion on its own with its − typed after it (O2SPh−) or beside it, from the O or S that carries it (oxyanion); null for any other label. */
function chargedOxyanion(items: Item[], charge: number): Item[] | null {
  if (charge === -1) return oxyanion(items);
  const last = items[items.length - 1];
  if (charge || isBond(last)) return null;
  const q = 'tok' in last ? last.tok.charge : last.charge;
  if (!/^1?[-−]$/.test(q)) return null;
  const out = oxyanion([...items.slice(0, -1), 'tok' in last ? { tok: { ...last.tok, charge: '' } } : { ...last, charge: '' }]), first = out?.[0];
  return out && first && 'tok' in first ? [{ tok: { ...first.tok, charge: q } }, ...out.slice(1)] : null;
}

/** A sulfonate as a metal's ligand, SO3Me, O3SMe, MeSO3 or CF3SO3, joined by one of its O as OSO2Me is; null for any other items. */
function sulfonateAnion(items: Item[]): Item[] | null {
  const n = items.length;
  const made = (o: { tok: Token }, s: Item, on: Item[]): Item[] | null => {
    if (!on.length || on.some((x) => isBond(x) || ('tok' in x && x.tok.kind === 'el' && (isH(x) || isMetal(elementNumber(x.tok.text) ?? 0))) && x === on[0])) return null;
    const out: Item[] = [{ tok: { ...o.tok, count: 1, explicit: false } }, s, { tok: { ...o.tok, count: 2 } }, ...on];
    const b = new LabelBuilder(1);
    b.seq(out);
    return b.finish() && b.whole() ? out : null;
  };
  const carbon = (it: Item | undefined) => carbonNick(it) || plainItem(it, 'C');
  // (not the sulfonic acid of a phenylene on the metal, PdC6H4SO3)
  if (n < 3 || itemText(items[0]) === 'C6H4') return null;
  const [a, b] = items, [y, z] = items.slice(-2);
  if (plainItem(a, 'S', 1) && plainItem(b, 'O', 3) && carbon(items[2])) return made(b, a, items.slice(2));
  if (plainItem(a, 'O', 3) && plainItem(b, 'S', 1) && carbon(items[2])) return made(a, b, items.slice(2));
  if (plainItem(y, 'S', 1) && plainItem(z, 'O', 3) && (carbon(a) || (n > 3 && terminal(a) && isPhenylene(items[n - 3])))) {
    const on = acylBefore(items.slice(0, -2));
    return on && made(z, y, on);
  }
  return null;
}

/** Whether an item is a group in brackets with a bond free at each end, a link of a chain: (CH2)3, (C6H4), (OCH2CH2). Not a ligand, (PPh3) or (OH), nor one that could be read so: (O2), (N2), (CO2), (C2H4), (CH2O). */
function isLinker(it: Item | undefined): boolean {
  if (!it || isBond(it) || !('group' in it) || it.charge) return false;
  const text = it.group.map(itemText).join('');
  if (/^(?:O2|OO|N2|NN|CO2|OCO|COO|CS2|SO2|C2H[24]|CH2=CH2|CH=CH|CHCH|CH2[OS]|[OS]CH2)$/.test(text)) return false;
  return /^(?:C[HF]2|CMe2|CHMe|CHPh|C6[HF]4)$/.test(text) || linkRead(text) !== null;
}

/** Whether two items in a row are the OH of a hydroxide. */
const isHydroxide = (o: Item, h: Item): boolean => itemText(o) === 'O' && itemText(h) === 'H';

/** The bonds from the central atom of an anion written after a metal without brackets to its O, the ones that carry its charge last. */
const OXYANION_BONDS: Record<string, number[] | undefined> = Object.assign(Object.create(null) as Record<string, number[]>, {
  SO4: [2, 2, 1, 1], SO3: [2, 1, 1], CO3: [2, 1, 1], PO4: [2, 1, 1, 1],
});

/**
 * The charges of the metals' oxo ions in their simple salts, without the sign: chromate, dichromate, molybdate, tungstate, manganate and
 * permanganate, ferrate, vanadate, perrhenate and pertechnetate (Greenwood and Earnshaw, 2nd ed., 1997, chapters 22 to 25).
 */
const METALATES: Record<string, readonly number[] | undefined> = Object.assign(Object.create(null) as Record<string, number[]>, {
  CrO4: [2], Cr2O7: [2], MoO4: [2], WO4: [2], MnO4: [1, 2], FeO4: [2], VO4: [3], ReO4: [1], TcO4: [1],
});
/** The charges of the metal ions those salts are made with (the same, the chapter of each group). */
const SALT_CATIONS: Record<string, readonly number[] | undefined> = Object.assign(Object.create(null) as Record<string, number[]>, {
  Li: [1], Na: [1], K: [1], Rb: [1], Cs: [1], Ag: [1], Tl: [1], Be: [2], Mg: [2], Ca: [2], Sr: [2], Ba: [2], Ra: [2], Zn: [2], Cd: [2], Sn: [2], Pb: [2], Hg: [2], Al: [3], In: [3], Cr: [3],
  Mn: [2], Fe: [2, 3], Co: [2], Ni: [2], Cu: [2], Bi: [3], Sc: [3], Y: [3], La: [3], Ce: [3], Nd: [3], Sm: [3], Eu: [3], Gd: [3], Tb: [3], Dy: [3], Ho: [3], Er: [3], Tm: [3], Yb: [3], Lu: [3],
});

/** Builds the atoms of a label, reading it the way a chemist writes a condensed formula. */
class LabelBuilder {
  g: MiniGraph = { atoms: [], bonds: [] };
  /** The atom the next part of the label bonds to. */
  backbone = -1;
  /** A charge of the whole label that its text doesn't say, the − of the anion in K[CrO3(Cl)]. */
  given = 0;
  /** The charge set beside the label (the Charge tool's, a file's), which is on the atom its rings close on: B(cat)2 with a −. */
  beside = 0;
  private pendingH = 0;
  /** The charge written on hydrogens before any atom (H+, H−). */
  private pendingCharge = '';
  /** The order of the next bond, when written out (the = of CH=CH2). */
  private nextOrder = 0;
  /** Atoms inside abbreviations: their bonds are complete. */
  private body = new Set<number>();
  /** First atom of each abbreviation or R group (they bond once to the rest). */
  private heads = new Set<number>();
  /** The halogen a label ends with, where the charge is typed after it (CF3+). */
  private chargedLast = -1;
  /** The far atom of each phenylene, by its first: a bond between the two (ortho) is the ring's own. */
  private far = new Map<number, number>();
  /** Whether a bond from the first atom of an abbreviation goes out of it. */
  private leaves(i: number, o: number): boolean { return o >= 0 && !this.body.has(o) && this.far.get(i) !== o; }
  /**
   * The atom each element token of the text made (by where the token starts in the label, Token.at),
   * hydrogens included: the atom they went on. −1 for a token that made more than one (CF3's F3, a
   * repeated (CH2)3) or whose hydrogens were shared out (C2H5). However the label was reordered to be
   * read (HOCH2 read from its C, MeO from its O), so a character of the text finds its atom (labelAtomAt).
   */
  pos = new Map<number, number>();
  /** The diol a label starts with, its first O and where its atoms end. */
  private firstDiol: { name: string; head: number; end: number } | null = null;
  /** Atoms whose hydrogens the text counts for them all together, the C6 of C6H4 or the C2 of C2H5. */
  private counted: number[] = [];
  /** The second O of each diol or oxalate that is on a boron, silicon, phosphorus or arsenic (`on`) by its first so far (closeHalves). */
  private halves: { on: number; far: number; oxalate?: true }[] = [];
  /** The end of a ring's second chain, until the atom it closes on is there (ringOfTwo). */
  private ringTo = -1;
  /** The atoms closeHalves closed the rings of, which have the bonds their charge asks for. */
  readonly chelated = new Set<number>();
  /** Where the hydrogens written before any atom (H2N, HO) start in the text: they go on the next atom. */
  private pendingHAt: (number | undefined)[] = [];

  /** The acceptor of an adduct whose shared pair is written as charges (adductCharges). */
  adduct: number | undefined;

  constructor(private ext: number) {}

  /** The atoms written in the text as elements, not an abbreviation's or an R group's. */
  written(): Set<number> {
    const out = new Set<number>();
    this.g.atoms.forEach((_, i) => { if (!this.body.has(i) && !this.heads.has(i)) out.add(i); });
    return out;
  }

  mark(at: number | undefined, atom: number): void {
    if (at === undefined) return;
    const was = this.pos.get(at);
    this.pos.set(at, was === undefined || was === atom ? atom : -1);
  }

  private add(z: number, extra: Partial<MiniAtom> = {}): number {
    const i = this.g.atoms.length;
    if (i >= MAX_LABEL_ATOMS) throw new TooBig();
    this.g.atoms.push({ z, charge: 0, aromatic: false, dummy: false, ...extra });
    if (this.pendingH && !extra.dummy) {
      this.g.atoms[i].hCount = this.pendingH; this.pendingH = 0;
      for (const at of this.pendingHAt.splice(0)) this.mark(at, i);
    }
    return i;
  }

  /**
   * Whether what is built has one bond to make, as a thiol, thioether, phosphine or sulfonyl has: sulfur and its
   * like by their next even valence, phosphorus by its next odd one (SMe and SO2Me one, SO2 and SMe2 none).
   */
  oneFree(): boolean { return this.freeAtom() >= 0; }

  /** The atom that bond is on (oneFree), or -1. */
  freeAtom(): number {
    let chalcogen = false;
    const at: number[] = [];
    this.g.atoms.forEach((a, i) => {
      const own = !this.body.has(i) && !this.heads.has(i) && !a.charge && !a.dummy, u = this.used(i);
      let free = 0;
      if (own && [16, 34, 52].includes(a.z)) { chalcogen = true; free = u ? u % 2 : 2; }
      else if (own && [15, 33].includes(a.z)) { chalcogen = true; free = u ? (u + 1) % 2 || (u < 3 ? 3 - u : 0) : 3; }
      // (an iodane's I, PhICl2 or IF2, by its next odd one: three with two on it, five with four)
      else if (own && a.z === 53 && u > 1) { chalcogen = true; free = u % 2 ? 0 : 1; }
      else free = this.open(i);
      for (let k = 0; k < Math.min(free, 2); k++) at.push(i);
    });
    return chalcogen && at.length === 1 ? at[0] : -1;
  }

  private bond(a: number, b: number, order = 1): void {
    if (a >= 0 && b >= 0) this.g.bonds.push({ a, b, order });
  }

  private addSub(sub: MiniGraph): number {
    const off = this.g.atoms.length;
    if (off + sub.atoms.length > MAX_LABEL_ATOMS) throw new TooBig();
    this.g.atoms.push(...freshSids(sub.atoms));
    // (hydrogens written before it are on its first atom: the H of HCN)
    if (this.pendingH && sub.atoms.length && !sub.atoms[0].dummy) {
      this.g.atoms[off].hCount = (this.g.atoms[off].hCount ?? 0) + this.pendingH; this.pendingH = 0;
      for (const at of this.pendingHAt.splice(0)) this.mark(at, off);
    }
    this.g.bonds.push(...sub.bonds.map((b) => ({ a: b.a + off, b: b.b + off, order: b.order })));
    for (let i = off + 1; i < this.g.atoms.length; i++) this.body.add(i);
    this.heads.add(off);
    return off;
  }

  private listed: { of: MiniBond[] | null; count: number; on: MiniBond[][] } = { of: null, count: 0, on: [] };
  /** Bonds an atom makes, counting written hydrogens and, for the first atom, the structure's bonds. */
  used(i: number): number {
    // (each atom's bonds, listed as they are made: a long label asks this of every atom, many times)
    if (this.listed.of !== this.g.bonds || this.listed.count > this.g.bonds.length) this.listed = { of: this.g.bonds, count: 0, on: [] };
    for (; this.listed.count < this.g.bonds.length; this.listed.count++) { const b = this.g.bonds[this.listed.count]; (this.listed.on[b.a] ??= []).push(b); if (b.b !== b.a) (this.listed.on[b.b] ??= []).push(b); }
    // (a pair given to a metal, endOnOxygen's order 9, takes none of its atom's bonds)
    return valenceOfBonds((this.listed.on[i] ?? []).map((b) => (b.order === 9 && b.a === i ? 0 : b.order)), this.g.atoms[i].z) + (this.g.atoms[i].hCount ?? 0) + (i === 0 ? this.ext : 0);
  }

  /**
   * Has the text too few hydrogens for the chain it was read as (C6H4Br read as six CH2 in a row, C4H8
   * as a butyl, C2H3O as CH2CH2O)? The rest would be filled in with no word said, so a label like that
   * isn't read (#1503). On its own (no bond to the structure), one fewer on the first atom is the bond
   * the group joins by (C2H5, an ethyl radical).
   */
  shortOfHydrogens(): boolean {
    return this.counted.some((i) => implicitHydrogens(this.g.atoms[i].z, this.used(i), this.g.atoms[i].charge) > (i === 0 && !this.ext && this.g.atoms[0].hCount !== undefined ? 1 : 0));
  }

  /** Would an atom written as an element, with no hydrogens written on it, be given some (the C of PhCOMe joined by its C)? `noMetal`: one that isn't a metal or bonded to one in the label (the C of a carbonyl). */
  fillsAny(noMetal = false): boolean {
    // (nor, with `noMetal`, a P on an R that can stand for any group, the PR3 whose 3 is the R's number)
    const onR = (i: number) => this.g.atoms[i].z === 15 && this.g.bonds.some((b) => (b.a === i && this.g.atoms[b.b].dummy) || (b.b === i && this.g.atoms[b.a].dummy));
    return this.g.atoms.some((a, i) => !a.dummy && !(noMetal && onR(i)) && !(noMetal && (isMetal(a.z) || this.g.bonds.some((b) => (b.a === i || b.b === i) && isMetal(this.g.atoms[b.a === i ? b.b : b.a].z)))) && !this.body.has(i) && !this.heads.has(i) && a.hCount === undefined && implicitHydrogens(a.z, this.used(i), a.charge) > 0);
  }

  /** Would a carbon written as an element and joined to a metal of the label be given some (the C of Ag2CN2 read as a chain; not a carbonyl's)? */
  carbonFillsOnMetal(): boolean {
    return this.g.atoms.some((a, i) => a.z === 6 && !a.dummy && !a.aromatic && !this.body.has(i) && !this.heads.has(i) && implicitHydrogens(6, this.used(i), a.charge) > 0 && !this.isocyanideCarbon(i)
      && this.g.bonds.some((b) => (b.a === i || b.b === i) && isMetal(this.g.atoms[b.a === i ? b.b : b.a].z)) && !this.g.bonds.some((b) => (b.a === i || b.b === i) && this.g.atoms[b.a === i ? b.b : b.a].z === 8 && this.g.bonds.filter((x) => x !== b && (x.a === (b.a === i ? b.b : b.a) || x.b === (b.a === i ? b.b : b.a))).length === 0));
  }

  /** Is it the C of an isocyanide held by a metal, M–C=N–CH2R, which has no hydrogen to be given? */
  private isocyanideCarbon(i: number): boolean {
    const n = this.g.bonds.filter((b) => (b.a === i || b.b === i) && b.order === 2).map((b) => (b.a === i ? b.b : b.a)).find((k) => this.g.atoms[k].z === 7);
    return n !== undefined && !this.g.atoms[n].hCount && this.g.bonds.filter((b) => b.a === n || b.b === n).length === 2;
  }

  /** Is it a group with a free bond at one or two atoms, (CH2)3 or OCMe2CH2, which on its own stands for that group? */
  linker(): boolean {
    const free = this.g.atoms.map((a, i) => (a.dummy || a.aromatic || isMetal(a.z) || this.body.has(i) || this.heads.has(i) ? 0 : implicitHydrogens(a.z, this.used(i), a.charge) * ([5, 6, 7, 8, 14, 16].includes(a.z) ? 1 : 9)));
    return free.every((n) => n <= 1) && free.filter((n) => n).length <= 2 && !this.g.bonds.some((b) => free[b.a] && free[b.b] && this.g.atoms[b.a].z === 7 && this.g.atoms[b.b].z === 7);
  }

  /** Are its free valences those of double and triple bonds between carbons written with their hydrogens, HCCH, CH2CHCHCH2 or CH2CHMgBr? */
  pairsUp(): boolean {
    const free = this.g.atoms.map((a, i) => (a.dummy || a.aromatic || isMetal(a.z) || this.body.has(i) || this.heads.has(i) ? 0 : implicitHydrogens(a.z, this.used(i), a.charge)));
    if (free.some((n, i) => n > 0 && !(this.g.atoms[i].z === 6 && this.g.atoms[i].hCount))) return false;
    for (const b of this.g.bonds) { const n = Math.min(free[b.a], free[b.b], 2); free[b.a] -= n; free[b.b] -= n; }
    return free.every((n) => !n);
  }

  /** Would a carbon or silicon written with some hydrogens be given more (the CH of CHPh on one bond)? */
  fillsWritten(): boolean {
    return this.g.atoms.some((a, i) => (a.z === 6 || a.z === 14) && !a.dummy && !a.aromatic && !!a.hCount && !this.body.has(i) && !this.heads.has(i) && implicitHydrogens(a.z, this.used(i), a.charge) > 0
      && !this.g.bonds.some((b) => (b.a === i || b.b === i) && isMetal(this.g.atoms[b.a === i ? b.b : b.a].z)));
  }

  /** Would an O or S written on a metal in the label with no hydrogen be given one (TiO3, AlO2)? */
  fillsOnMetal(): boolean {
    return this.g.atoms.some((a, i) => (a.z === 8 || a.z === 16) && !a.dummy && !a.charge && a.hCount === undefined && !this.body.has(i) && !this.heads.has(i) && (i > 0 || this.ext > 0) && this.used(i) < 2
      && this.g.bonds.some((b) => (b.a === i || b.b === i) && isMetal(this.g.atoms[b.a === i ? b.b : b.a].z)));
  }

  /** Does it join two O to each other? */
  joinsOxygens(): boolean { return this.g.bonds.some((b) => [b.a, b.b].every((k) => this.g.atoms[k].z === 8 && !this.g.atoms[k].dummy)); }

  /** Does it join two O, or two halogens, to each other, as a label read from the wrong atom does (the Cl–Cl of ClOCl read from its O)? */
  joinsLike(): boolean {
    const halogen = (z: number) => z !== 1 && oneBond(z);
    return this.g.bonds.some((b) => { const [x, y] = [this.g.atoms[b.a], this.g.atoms[b.b]]; return !x.dummy && !y.dummy && ((x.z === 8 && y.z === 8) || (halogen(x.z) && halogen(y.z))); });
  }

  /** Free valence left on an atom (abbreviations have none, except one bond on their first atom). */
  open(i: number): number {
    if (this.body.has(i)) return 0;
    const a = this.g.atoms[i];
    if (this.heads.has(i) || a.dummy) {
      let extra = i === 0 ? this.ext : 0;
      for (const b of this.g.bonds) {
        const o = b.a === i ? b.b : b.b === i ? b.a : -1;
        if (this.leaves(i, o)) extra++;
      }
      return Math.max(0, 1 - extra);
    }
    // (a halogen with its one bond has none left, though Cl can make seven: the Cl of ClC6H4 and ClCH2CH2)
    if (oneBond(a.z) && a.z !== 1 && this.used(i) === 1 && !this.g.bonds.some((b) => (b.a === i || b.b === i) && this.g.atoms[b.a === i ? b.b : b.a].z === 8)) return 0;
    const max = maxValence(a.z, a.charge);
    return max === undefined ? 1 : Math.max(0, max - this.used(i));
  }

  /** Atoms with more bonds than their element allows (counting written hydrogens). */
  overValent(charge0 = 0): OverValent[] {
    const out: OverValent[] = [];
    // (a − beside the label goes on the atom the molfile writer gives it, in place of its hydrogen: the
    // OH of OPO3H or CH2CO2H, the B of CH2BF3)
    const site = charge0 === -1 || charge0 === 1 ? negativeChargeSite(this.g.atoms, this.g.atoms.map((a, i) => this.used(i) - (a.hCount ?? 0)), 0, charge0, undefined, this.g.bonds) : 0;
    this.g.atoms.forEach((a, i) => {
      if (a.dummy || this.body.has(i) || this.chelated.has(i)) return;
      // (an abbreviation has one bond: the last Me of PhNHMe or PhCOMe, a whole molecule with no bond
      // to give, joined to the structure by it too, would be a CH2; #1503)
      if (i === 0 && this.ext > 0 && this.heads.has(0) && this.g.bonds.some((b) => (b.a === 0 && this.leaves(0, b.b)) || (b.b === 0 && this.leaves(0, b.a)))) {
        out.push({ atom: 0, z: a.z, used: this.ext + 1, max: 1, h: 0 });
        return;
      }
      const q = a.charge + (i === site ? charge0 : 0);
      // (PF6 − and SbF6 −: a negative charge lets a heavier P or Si make six bonds)
      // (nor more than its one bond for the S or P of a group in brackets, the SMe of PhCH(SMe)2, a whole molecule with none to give)
      const cap = q || isMetal(a.z) ? undefined : this.caps.get(i), high = hypervalentAnionMax(a.z, q) ?? maxValence(a.z, q);
      const max = cap !== undefined && high !== undefined ? Math.min(cap, high) : high;
      // (or typed after it, NH2- and OH-)
      const typed = i === 0 && !charge0 && this.ext > 0 && a.charge === -1 && !!a.hCount && (a.z === 7 || a.z === 8);
      let used = this.used(i) - (typed || (i === site && a.hCount && (i > 0 || (charge0 === -1 && (this.ext > 0 ? a.z === 7 || a.z === 8 : (a.z === 8 || a.z === 16) && a.hCount === 1))) && a.z !== 5 && a.z !== 13) ? 1 : 0);
      // (the lone pair of a neutral ligand in brackets on the label's metal takes none of its valence: the N of PdCl2(NCMe)2, the O of PdCl2(THF)2, the C⁻ of an isocyanide, Cl2Pd(MeNC)2)
      if (this.ligands.has(i) && ((!q && (a.z === 7 || a.z === 8)) || (q === -1 && a.z === 6)) && used - 1 === max) used--;
      // (nor does it take a place on zinc, cadmium or mercury, the phosphine of ClHgPPh3; the OMe of (MeO)ZnCl does)
      if (!i && !q && groupNumber(a.z) === 12) used -= this.g.bonds.filter((b) => b.order === 1 && (b.a === i || b.b === i) && this.neutralDonor(b.a === i ? b.b : b.a)).length;
      // (a chlorine or bromine has an odd number of bonds, not the four of ClOCl's first Cl on a carbon; nor does an S or Se
      // with two bonds take a 2− no atom of the label can hold, SCH2CH2NH2 2−)
      // (nor a sulfoxide's S, joined to the structure, with a − beside it)
      const past = i === 0 && this.ext === 1 && ((charge0 === -1 && q === -1 && (a.z === 16 || a.z === 34) && used === 4) || (!q && (a.z === 17 || a.z === 35) && used % 2 === 0) || (used === 2 && q === -2 && charge0 === -2 && (a.z === 16 || a.z === 34)));
      if (past) out.push({ atom: i, z: a.z, used, max: 1, h: a.hCount ?? 0 });
      else if (max !== undefined && used > max) out.push({ atom: i, z: a.z, used, max, h: a.hCount ?? 0 });
    });
    return out;
  }

  /** Is this atom of a ligand a neutral donor: its lowest valence filled without its bond to the metal, the P of PPh3 or the O of THF? */
  private neutralDonor(i: number): boolean {
    const a = this.g.atoms[i], low = lowestValence(a.z);
    return this.ligands.has(i) && !a.charge && low !== null && low !== undefined && Math.ceil(this.used(i) - 1e-6) - 1 === low;
  }

  /**
   * Does the label read whole as built: no atom over its valence, no abbreviation's or R group's
   * first atom joined by more than its one bond (Me in the middle of a chain), and no atom whose
   * hydrogens are written left short of its lowest valence (the CH of a chain that ends there) or
   * at a valence its element doesn't have (the S of HS joined by its S too, three bonds; the P of
   * H2P joined so, four)? `overOk`: an atom over its valence is no reason (the label is shown flagged).
   */
  whole(overOk = false): boolean {
    if (this.bad || (!overOk && this.overValent().length)) return false;
    return this.g.atoms.every((a, i) => {
      if (this.body.has(i) || (a.dummy && !this.heads.has(i))) return true;
      if (this.heads.has(i)) {
        let joins = i === 0 ? this.ext : 0;
        for (const b of this.g.bonds) { const o = b.a === i ? b.b : b.b === i ? b.a : -1; if (this.leaves(i, o)) joins++; }
        return joins <= 1;
      }
      const low = a.hCount === undefined ? undefined : lowestValence(a.z, a.charge);
      if (low === undefined) return true;
      const used = this.used(i);
      // (between two of its valences, S with three bonds: short of the next one, as the CH is of its lowest)
      const max = maxValence(a.z, a.charge);
      return used >= low && (max !== undefined && used > max ? overOk : implicitHydrogens(a.z, used, a.charge) === 0);
    });
  }

  /**
   * Is a single I right after an aryl group (atom `b`, its head) a hypervalent centre holding the
   * rest of the label, as in PhICl2, PhIO2, PhI(OAc)2, PhIO and ArI(OAc)2? Only when the aryl has
   * no room left and everything after the I is its ligands (see hypervalentLigands). Not after a
   * metal, B, Si, Sn or a C written out (PdIPh, Bu3SnIPh, CHICl2, CH2IPh): there the I is the
   * atom before's, as before.
   */
  private hypervalentAfter(b: number, z: number, rest: Item[], aryl: Item): boolean {
    if (z !== 53 || !hypervalentLigands(rest, 1) || !this.heads.has(b) || this.body.has(b)) return false;
    if (this.open(b) - 1 >= ligandBonds(rest[0])) return false;
    // (the I is added next, as the chain goes on: the halogens after it bond to it)
    this.hyper = this.g.atoms.length;
    if (b === 0) {
      // In the phenyl SMILES, atom 3 is opposite the carbon holding the iodine. Other aryls (Tol,
      // Mes, C6F5, Np, Ar) have no one such carbon and attach at their atom 0, as before.
      const smiles = 'tok' in aryl && aryl.tok.kind === 'nick' ? NICKNAMES[aryl.tok.text] : undefined;
      this.arylAttachment = smiles === NICKNAMES.Ph ? 3 : 0;
    }
    return true;
  }

  /** The atoms by which whole molecules in brackets are on the label's metal, giving it a lone pair (group). */
  private ligands = new Set<number>();
  /** Has every atom the bonds of its lowest valence, a whole molecule with none to make: PPh3, SMe2, PR3, not SMe? */
  isFull(): boolean {
    return this.g.atoms.every((a, i) => (a.dummy ? this.g.atoms[0].z === 15 : this.body.has(i) || (this.heads.has(i) ? this.open(i) === 0 : (lowestValence(a.z, a.charge) ?? 99) === this.used(i))));
  }
  /** Has every atom the bonds of one of its valences, the S of a sulfonyl six, and no hydrogen left to be filled in? Not with a metal, which has no such count. */
  isSaturated(): boolean {
    return this.g.atoms.every((a, i) => this.body.has(i) || (this.heads.has(i) ? this.open(i) === 0 : !a.dummy && hasImplicitH(a.z) && implicitHydrogens(a.z, this.used(i), a.charge) === 0));
  }
  hasLigands(): boolean { return this.ligands.size > 0; }
  /** Whether an atom is on a five-membered ring of carbons with two double bonds, a cyclopentadienyl. */
  private onCp(m: number): boolean {
    const carbons = (i: number, not: number) => this.g.bonds.filter((b) => b.a === i || b.b === i).map((b) => (b.a === i ? b.b : b.a)).filter((k) => k !== not && this.g.atoms[k].z === 6);
    const double = (i: number, j: number) => this.g.bonds.some((b) => (b.order === 2 || b.order === 1.5) && ((b.a === i && b.b === j) || (b.a === j && b.b === i)));
    return carbons(m, -1).some((c) => carbons(c, m).some((p) => carbons(c, m).some((q) => q > p && carbons(p, c).some((x) => double(p, x) && carbons(q, c).some((y) => double(q, y) && carbons(x, p).includes(y))))));
  }

  /**
   * Whether the label's one transition metal, with no charge, has more bonds than the highest oxidation state it is known in (HIGHEST_STATE):
   * PdCl2Et2OH, read as two chlorides, two ethyls and a hydroxide. A ligand's lone pair isn't counted, nor a drawn bond, which may be one;
   * and an aluminum or tin may have a halide that bridges, Me2AlCl2.
   */
  overHighestState(): boolean {
    const metals = this.g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : []));
    // (two for magnesium and the metals below it, MgEt3 or Mg(CH2SiMe3)2Cl)
    const at = metals[0], m = this.g.atoms[at], top = metals.length === 1 ? HIGHEST_STATE[SYMBOLS[m.z]] ?? (groupNumber(m.z) === 2 ? 2 : undefined) : undefined;
    const on = (zs: number[]) => this.g.bonds.filter((b) => b.order === 1 && (b.a === at || b.b === at) && zs.includes(this.g.atoms[b.a === at ? b.b : b.a].z)).length;
    // (a halide of these metals may be an ion's, lacksCharge, or have one that bridges, Me2AlCl2; those beside three alkyls, AlEt3Cl and SnMe3Cl2, are counted)
    if (!top || m.charge || (groupNumber(m.z) === 2 && this.g.atoms.every((x) => x === m || HALOGENS_ON_O.has(x.z))) || ([13, 31, 49, 50, 81, 82, 83].includes(m.z) && on([9, 17, 35, 53]) && on([6]) < 3)) return false;
    const own = this.g.bonds.reduce((t, b) => {
      const other = b.a === at ? b.b : b.b === at ? b.a : -1;
      if (other < 0 || b.order === 9) return t;
      // (an O with three bonds or an N with four gives its lone pair, the ether of ZnCl2Et2O; of other atoms the whole ligands in brackets do, (cod))
      const o = this.g.atoms[other], given = ({ 7: [4], 8: [3], 15: [4, 6], 16: [3, 5, 7], 33: [4, 6], 34: [3, 5] } as Record<number, number[] | undefined>)[o.z];
      // (nor is a nitrosyl counted, NO+ on most metals; a nitro is)
      if (o.z === 7 && this.g.bonds.filter((x) => x.a === other || x.b === other).length === 2 && this.g.bonds.some((x) => x.order === 2 && (x.a === other || x.b === other) && this.g.atoms[x.a === other ? x.b : x.a].z === 8)) return t;
      // (an ethylenediamine's, Mg(en)2Cl2, whose hydrogens aren't counted here, gives its pair)
      const next = (i: number, but: number) => this.g.bonds.flatMap((x) => (x.a === i && x.b !== but ? [x.b] : x.b === i && x.a !== but ? [x.a] : []));
      if (o.z === 7 && !o.charge && this.used(other) === 2 && next(other, at).some((c) => this.g.atoms[c].z === 6 && next(c, other).some((d) => this.g.atoms[d].z === 6 && next(d, c).some((n) => this.g.atoms[n].z === 7 && next(n, d).every((x) => x === at))))) return t;
      // (a halide in brackets, Ag(Cl)4, is a halide)
      // (and an alkyl or aryl in brackets, Al(Et)3Cl or Al(C6F5)3Cl, is one; not a carbene between two nitrogens or an ylide's carbon)
      const near = this.g.bonds.filter((x) => x.a === other || x.b === other);
      const alkyl = o.z === 6 && !o.charge && near.every((x) => (x.order === 1 || (o.aromatic && x.order < 9)) && ![7, 15, 16].includes(this.g.atoms[x.a === other ? x.b : x.a].z));
      return (given ? !o.charge && !o.dummy && given.includes(this.used(other)) : this.ligands.has(other) && !alkyl && ![9, 17, 35, 53].includes(o.z)) ? t : t + b.order;
    }, 0);
    return own + (m.hCount ?? 0) > top;
  }
  /** The bonds the S, Se, P and other atoms of a group in brackets with one bond to make can have (freeAtom): the S of (SMe) two, not the four or six S can make. */
  private caps = new Map<number, number>();
  /** A repeated CH2O, CH2S or CH2Se in brackets, (CH2S)2: a link of a chain joined at both ends, not formaldehyde or thioformaldehyde. */
  private link = false;
  /** Built for a group in brackets. */
  private inner = false;
  /** The hypervalent I a label's ligands go on (PhICl2), or −1. */
  private hyper = -1;
  /** Read in a way that can't hold its text, a double bond written with no atom before it: no label. */
  private bad = false;
  /** The aryl atom a PhICl2-type label bonds to the structure by, when it has one bond (or 0). */
  private arylAttachment = 0;

  private setCharge(i: number, text: string): void {
    if (i >= 0 && text) this.g.atoms[i].charge = signedCharge(text);
  }

  seq(items: Item[]): void {
    let run: number[] = [], hydroxideOn = -1;
    const lastMetal = items.reduce((last, x, i) => (metalItem(x) ? i : last), -1);
    const plain = new Map<Item, Item>();
    items.forEach((typed, k) => {
      const it = plain.get(typed) ?? typed;
      const more = k < items.length - 1;
      if (isBond(it)) { this.nextOrder = it.bond; return; }
      const oxo = 'group' in it ? this.countedOxo(it, more) : null;
      if ('group' in it && !oxo && this.ringOfTwo(it, items.slice(k + 1))) { run = []; return; }
      if ('group' in it && !oxo) { this.group(it, more, k < lastMetal); run = []; return; }
      const t = oxo ?? (it as { tok: Token }).tok;
      if (t.kind === 'el' && t.text === 'H') {
        if (this.backbone < 0) { this.pendingH += t.count; this.pendingCharge += t.charge; this.pendingHAt.push(t.at); return; }
        if (run.length > 1) {
          if (this.g.atoms[run[0]].z === 6) this.counted.push(...run);
          // C2H5: share the hydrogens out along the chain, ends first (a charge written after them,
          // C2H5+, goes on the last atom, so it has room for one fewer: CH3CH2+, not CH2CH3 with a
          // fifth bond on the charged carbon)
          let left = t.count;
          const got = new Set<number>();
          const q = t.charge ? signedCharge(t.charge) : 0;
          // (the last keeps room for what follows it: all three F of C2H2F3, whose two H are then the CH2's,
          // as in CH2CF3; not C2H3F2 or C2H4Cl2, which name more than one group)
          const after = items[k + 1];
          const cx3 = !!after && 'tok' in after && after.tok.kind === 'el' && after.tok.count === 3 && !isH(after) && oneBond(elementNumber(after.tok.text) ?? 0) && t.count === 2 * (run.length - 1);
          const need = !more ? 0 : cx3 ? 3 : 1;
          for (let r = run.length - 1; r >= 0 && left > 0; r--) {
            const room = Math.max(0, (maxValence(this.g.atoms[run[r]].z, r === run.length - 1 && q ? q : this.g.atoms[run[r]].charge) ?? 4) - this.used(run[r]) - (r === run.length - 1 ? need : 0));
            const h = Math.min(room, left);
            this.g.atoms[run[r]].hCount = (this.g.atoms[run[r]].hCount ?? 0) + h;
            if (h) got.add(run[r]);
            left -= h;
          }
          if (left) { this.g.atoms[this.backbone].hCount = (this.g.atoms[this.backbone].hCount ?? 0) + left; got.add(this.backbone); }
          this.mark(t.at, got.size === 1 ? [...got][0] : -1);
        } else {
          const a = this.g.atoms[this.backbone];
          a.hCount = (a.hCount ?? 0) + t.count;
          this.mark(t.at, this.backbone);
        }
        // (a + after a metal's one OH is the metal's: CuOH+ is copper(II), not water on copper(I))
        this.setCharge(hydroxideOn >= 0 && signedCharge(t.charge) > 0 ? hydroxideOn : this.backbone, t.charge);
        run = [];
        // (what follows a metal's OH is on the metal: the Cl of CuOHCl)
        if (hydroxideOn >= 0 && more) this.backbone = hydroxideOn;
        hydroxideOn = -1;
        return;
      }
      const chain = run;
      run = [];
      let n = Math.max(1, t.count);
      // (the group a generic token stands for: R1 of OR1, R of NR2)
      let name = t.text;
      const prev = items[k - 1], next = items[k + 1];
      const oxoNext = !!next && 'tok' in next && next.tok.kind === 'el' && next.tok.text === 'O';
      // (the same halogen twice in a row, as in OFF, is written F2 in a formula, so it is no label)
      const twiceNext = !!next && 'tok' in next && next.tok.kind === 'el' && next.tok.text === t.text;
      if (t.kind === 'generic' && /^R\d$/.test(t.text) && !t.rNum && rCountedAfter((j) => { const x = items[j]; return x && 'tok' in x ? x.tok : null; }, k)) {
        // NR2, SiR3: R groups counted, not the R2 of a numbered set (OR², CO₂R², SO₂R³; see rNumberDigits)
        n = Number(t.text[1]);
        name = 'R';
      }
      if (t.kind === 'nick' || t.kind === 'generic') {
        // NMe3+, PPh3+, OTf−: the charge after groups on an atom belongs to that atom
        const on = this.backbone;
        const toAtom = !!t.charge && on >= 0 && !this.heads.has(on) && !this.g.atoms[on].dummy && !this.body.has(on);
        let head = -1;
        for (let r = 0; r < n; r++) {
          head = t.kind === 'nick' ? this.addSub(nickGraph(t.text)) : this.add(0, { dummy: true, generic: name });
          if (t.kind === 'generic') this.heads.add(head);
          // abbreviations end a branch, so what follows bonds to the same atom (NMeBn, PPh2Cl)
          if (this.backbone >= 0) this.bond(this.backbone, head);
          else this.backbone = head;
          this.closeDiol(on, t.text, head, t.charge);
        }
        if (isPhenylene(it)) {
          // C6H4Br, CH2C6H4OMe: what follows is on the ring's far carbon, para as Tol and PMP are; with
          // nothing there its one H too few shows (shortOfHydrogens)
          this.backbone = head + (t.far ?? PHENYLENE_FAR);
          this.body.delete(this.backbone);
          this.far.set(head, this.backbone);
          this.counted.push(head, this.backbone);
          this.setCharge(this.backbone, t.charge);
          return;
        }
        this.setCharge(toAtom ? on : head, t.charge);
        return;
      }
      const z = t.text === 'D' || t.text === 'T' ? 1 : elementNumber(t.text) ?? 0;
      const iso = t.mass ?? (t.text === 'D' ? 2 : t.text === 'T' ? 3 : undefined);
      if (this.ringTo >= 0) {
        const at = this.add(z);
        this.mark(t.at, at);
        this.bond(this.backbone, at);
        this.bond(this.ringTo, at);
        this.backbone = at;
        this.ringTo = -1;
        return;
      }
      // (the atom the token makes, for labelAtomAt: none to tell for two or more, CF3's F3 or CO2's O2)
      const before = this.g.atoms.length;
      const made = () => { const n = this.g.atoms.length - before; if (n) this.mark(t.at, n === 1 ? before : -1); };
      const extra: Partial<MiniAtom> = iso ? { iso } : {};
      const b = this.backbone;
      let last = -1;
      // (a bond written out before this atom: CH=CH2)
      const order = this.nextOrder || 1;
      this.nextOrder = 0;
      // (the room each atom of a chain just written, C2 of C2D5, has for deuteriums, ends first)
      const q = t.charge ? signedCharge(t.charge) : 0;
      // (halogens so only with one bond to the structure or none, and not on O: C2F4 between two atoms, or the O2F2 of a formula, stays marked)
      const shares = z === 1 || (oneBond(z) && this.ext <= 1 && b >= 0 && this.g.atoms[b].z !== 8);
      // (one place left over only for a label that is that chain, or has one H or halogen more: C2F4O and OC2F4 name none)
      const ends = chain[0] === 0 && (!more || (k === items.length - 2 && !!next && 'tok' in next && next.tok.kind === 'el' && Math.max(1, next.tok.count) === 1 && (isH(next) || oneBond(elementNumber(next.tok.text) ?? 0))));
      const dRooms = shares && n > 1 && chain.length > 1 && b === chain[chain.length - 1] && order === 1
        ? chain.map((at, r) => Math.max(0, (maxValence(this.g.atoms[at].z, r === chain.length - 1 && q ? q : this.g.atoms[at].charge) ?? 4) - this.used(at) - (r === chain.length - 1 && more ? 1 : 0)))
        : null;
      // (not S=S for SSMe, a disulfide)
      // (nor M=O before an H, the OH of HSnOH and HPbOH: a hydroxide's)
      const hydroxide = z === 8 && n === 1 && order === 1 && !!next && isH(next) && 'tok' in next && next.tok.count <= 1 && !this.heads.has(b) && b >= 0 && !this.g.atoms[b].dummy && isMetal(this.g.atoms[b].z);
      if (hydroxide) {
        hydroxideOn = b;
        // (on its own it takes no hydrogen the text doesn't write: AlOH, SnOH)
        if (!this.ext) this.g.atoms[b].hCount ??= 0;
      }
      if (order === 1 && (z === 8 || z === 16) && !hydroxide && !this.link && b >= 0 && !this.heads.has(b) && !this.g.atoms[b].dummy && this.g.atoms[b].z !== 1 && !(z === 16 && this.g.atoms[b].z === 16)) {
        // C=O and S(=O)2 written as CO, SO2: as many double-bonded O as the atom has room for,
        // keeping one bond free when more of the label follows (CONH2, SO3H, CO2Me)
        const room = (maxValence(this.g.atoms[b].z, this.g.atoms[b].charge) ?? 4) - this.used(b);
        // (nor where the oxo is written with its double bond: the last O of S(=O)OMe is a link, a sulfinate's)
        const written = n === 1 && !!prev && 'group' in prev && !!prev.order;
        // (a negative charge after two or more is on one of them, which is no oxo: SO2−, a sulfinate)
        const then = items[k + 2], oxyanionNext = !!next && 'tok' in next && next.tok.kind === 'el' && !!then && 'tok' in then && then.tok.kind === 'el' && then.tok.text === 'O' && then.tok.count > 1;
        if (z === 8 && n === 2 && more && !t.charge && this.g.atoms.length === 1 && DIOXO.has(SYMBOLS[this.g.atoms[b].z]) && next && !isH(next) && !oxyanionNext) {
          // (MoO2(acac)2, UO2(THF)2: two oxo, and what follows is on the metal, not on an O; UO2SO4 without brackets isn't read so)
          for (let r = 0; r < n; r++) { last = this.add(z, { ...extra }); this.bond(b, last, 2); }
          made();
          return;
        }
        // (and the three of MoO3(py)3 or ReO3(OSiMe3) and the four of OsO4(py), before ligands in brackets that the metal has places for)
        if (z === 8 && (n === 3 || n === 4) && more && !t.charge && this.g.atoms.length === 1) {
          // (a halide without brackets too, the Cl of ReO3Cl(py))
          const ligands = items.slice(k + 1).map((x) => (isBond(x) ? { name: '', count: 1 } : 'group' in x ? { name: (x.order ? (plainItem(x.group[0], 'N', 1) ? (x.order === 2 ? '=' : '#') : '\0') : '') + x.group.map(itemText).join(''), count: Math.max(1, x.count) }
            : { name: x.tok.kind === 'el' && oneBond(elementNumber(x.tok.text) ?? 0) && !isH(x) ? x.tok.text : '', count: Math.max(1, x.tok.count) }));
          const charge = [this.g.atoms[b].charge, ...items.slice(k + 1).map((x) => { const own = isBond(x) ? '' : 'group' in x ? x.charge : x.tok.charge; return own ? signedCharge(own) : 0; })].reduce((x, y) => x + y, 0);
          if (besideOxides(ligands, (HIGHEST_STATE[SYMBOLS[this.g.atoms[b].z]] ?? 0) - 2 * n - charge - this.given - this.ext - (this.g.atoms[b].hCount ?? 0))) {
            for (let r = 0; r < n; r++) { last = this.add(z, { ...extra }); this.bond(b, last, 2); }
            // (the charge typed after a halide without brackets, [CrO3(py)Cl]−, is the ion's, on its metal)
            for (const x of items.slice(k + 1)) {
              if (isBond(x) || !('tok' in x) || !x.tok.charge) continue;
              this.g.atoms[b].charge += signedCharge(x.tok.charge);
              plain.set(x, { tok: { ...x.tok, charge: '' } });
            }
            made();
            return;
          }
        }
        const oxo = written ? 0 : Math.max(0, Math.min(n > 1 && !more && t.charge && signedCharge(t.charge) < 0 ? n - 1 : n, Math.floor((room - (more ? 1 : 0)) / 2)));
        for (let r = 0; r < oxo; r++) { last = this.add(z, { ...extra }); this.bond(b, last, 2); }
        if (n - oxo > 1) {
          // two or more left over each hang off the atom (PO3H2 is P(=O)(OH)2, not P(=O)–O–OH),
          // and hydrogens after them are shared out among them
          for (let r = oxo; r < n; r++) { last = this.add(z, { ...extra }); this.bond(b, last); run.push(last); }
          this.backbone = last;
        } else for (let r = oxo; r < n; r++) { last = this.add(z, { ...extra }); this.bond(this.backbone, last); this.backbone = last; }
      } else if (dRooms && [n, this.ext === 0 && ends ? n + 1 : n].includes(dRooms.reduce((x, y) => x + y, 0))) {
        // C2D5, C2F5, C3F7: the deuteriums shared out along the chain, ends first, as C2H5's hydrogens are
        // (CD2CD3, not five D on the last carbon), on its own (C2D5 with no bond) with one place left; only where they fill the saturated chain, so
        // a ring or an unsaturated group (C6D5, C6D6, C3D5) isn't read as a chain with room left,
        // and stays marked as the formula it is not
        for (let r = chain.length - 1; r >= 0; r--) {
          for (let h = dRooms[r]; h > 0 && this.g.atoms.length - before < n; h--) { last = this.add(z, { ...extra }); this.bond(chain[r], last); }
        }
        // (one place left with no bond to the structure: written with no hydrogen there, as C2H5 on its own is)
        if (dRooms.reduce((x, y) => x + y, 0) > n) this.g.atoms[chain[0]].hCount ??= 0;
        last = b;
      } else if (oneBond(z) && n > 1) {
        // CF3, CCl3, CD3: each on the atom before (D5 on its own: just the atoms)
        for (let r = 0; r < n; r++) {
          last = this.add(z, { ...extra });
          if (b >= 0) this.bond(b, last);
          else if (r === 0) this.backbone = last;
        }
      } else if (oneBond(z) && z !== 1 && n === 1 && b >= 0 && order === 1 && (!oneBond(this.g.atoms[b].z) || b === this.hyper) && !(oxoNext && this.g.atoms[b].z === 8) && !twiceNext
        && !(prev && isArylItem(prev) && this.hypervalentAfter(b, z, items.slice(k + 1), prev))) {
        // a single Cl, Br or F makes its one bond and the label goes on from the atom before it
        // (NClMe, CHClBr, CH2ClOH, PClPh), unless an O follows an O, as on the Cl of OClO3 (the oxo
        // branch above), or an I after an aryl holds what follows (PhICl2, hypervalentAfter). Each
        // halogen after such an I is on the I too (PhIFCl), and the label goes on from the I.
        last = this.add(z, { ...extra });
        this.bond(b, last);
      } else if (z === 1 && n === 1 && b >= 0 && order === 1) {
        // a D or T on the atom before, as H is (CD=CD2: the chain goes on from the C, not the D)
        last = this.add(z, { ...extra });
        this.bond(b, last);
      } else {
        for (let r = 0; r < n; r++) {
          last = this.add(z, { ...extra });
          this.bond(this.backbone, last, r === 0 ? order : 1);
          this.backbone = last;
          run.push(last);
        }
      }
      made();
      // (a charge after deuteriums is the atom's they are on, as after hydrogens: OD⁻, ND₄⁺, BD₄⁻)
      this.setCharge(z === 1 && b >= 0 && this.g.atoms[b].z > 1 ? b : last, t.charge);
      // (or with only the atom's double-bonded group after it, which its text has first: O=CCl⁺, CH2=CCl⁺)
      if (t.charge && HALIDES.has(z) && items.slice(k + 1).every((x) => !isBond(x) && 'group' in x && x.order === 2 && !x.charge)) this.chargedLast = last;
    });
  }

  /**
   * A metal's sulfate, sulfite, carbonate or phosphate written as a formula (CuSO4, Ag2SO4, NiCO3, FePO4): the
   * O that carry the anion's charge on the metal, or one on each of two or three, so no hydrogen is counted for
   * them. One metal may be bonded to the structure too. False for any other label.
   */
  metalOxyanion(items: Item[]): boolean {
    const [m, s, o] = items;
    const el = (it: Item | undefined, most: number) => (it && 'tok' in it && it.tok.kind === 'el' && it.tok.count >= 1 && it.tok.count <= most && !it.tok.charge && !it.tok.mass ? it.tok : null);
    const [mt, st, ot] = [el(m, 3), el(s, 1), el(o, 4)];
    const orders = st && ot ? OXYANION_BONDS[st.text + 'O' + ot.count] : undefined;
    if (items.length === 3 && this.metalateSalt(items)) return true;
    if (items.length !== 3 || !mt || !st || !ot || ot.text !== 'O' || !orders || !isMetal(elementNumber(mt.text) ?? 0)) return false;
    const ends = orders.filter((order) => order === 1).length, count = Math.max(1, mt.count);
    if (ALKALI.has(mt.text) ? count !== ends || this.ext : count > ends || (count > 1 && this.ext)) return false;
    const metals = Array.from({ length: count }, () => this.add(elementNumber(mt.text)!, { hCount: 0 }));
    const center = this.add(elementNumber(st.text)!);
    const oxygens = orders.map((order) => { const at = this.add(8); this.bond(center, at, order); return at; });
    // (an alkali metal's is a salt, not bonded, as NaBH4 is read)
    oxygens.slice(-ends).forEach((at, i) => {
      const metal = metals[i % metals.length];
      if (!ALKALI.has(mt.text)) { this.bond(at, metal); return; }
      this.g.atoms[at].charge = -1;
      this.g.atoms[metal].charge += 1;
    });
    // (mercury(I) is Hg–Hg, Hg2SO4: Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, section 22.9)
    if (mt.text === 'Hg' && count === 2 && ends === 2) this.bond(metals[0], metals[1]);
    this.backbone = oxygens[oxygens.length - 1];
    this.mark(mt.at, metals.length === 1 ? metals[0] : -1);
    this.mark(st.at, center);
    this.mark(ot.at, -1);
    return true;
  }

  /**
   * A salt of a metal's oxo ion written as a formula (MgCrO4, Ag2CrO4, CaWO4, BiVO4, K2FeO4, BaCr2O7): the metal ions
   * and the ion, [O-][Cr](=O)(=O)[O-], where their charges are equal (METALATES, SALT_CATIONS), with no hydrogens. False for any other label.
   */
  private metalateSalt(items: Item[]): boolean {
    const [mt, xt, ot] = items.map((it) => ('tok' in it && it.tok.kind === 'el' && !it.tok.charge && !it.tok.mass ? it.tok : null));
    if (this.ext || !mt || !xt || ot?.text !== 'O') return false;
    const q = METALATES[`${xt.text}${xt.count > 1 ? xt.count : ''}O${ot.count}`], each = SALT_CATIONS[mt.text], count = Math.max(1, mt.count);
    const charge = q?.find((c) => each?.includes(c / count));
    const ion = charge ? oxoMetalate(`${xt.text}${xt.count > 1 ? xt.count : ''}O${ot.count}`, -charge) : null;
    if (!charge || !ion) return false;
    const metals = Array.from({ length: count }, () => this.add(elementNumber(mt.text)!, { hCount: 0, charge: charge / count })); // bounded: a cation's charge is 1 at least, the ion's 3 at most
    const off = this.g.atoms.length;
    this.addSub(ion);
    this.mark(mt.at, metals.length === 1 ? metals[0] : -1);
    this.mark(xt.at, xt.count > 1 ? -1 : off);
    this.mark(ot.at, -1);
    return true;
  }

  /**
   * S(O)2Me, S(O)2NH2, C(O)2Me: a bare O or S in brackets, counted, after an atom with room for a double
   * bond, is what SO2Me writes without them, given as that token; not a chain S–O–O (#1503). Null for
   * any other group, and where there is no such room: CH2(S)2CH3 is a disulfide.
   */
  private countedOxo(it: GroupItem, more: boolean): Token | null {
    const x = it.group[0], b = this.backbone;
    if (it.count < 2 || it.hang || it.group.length !== 1 || !bareChalcogen(x) || b < 0 || this.heads.has(b) || this.body.has(b)) return null;
    const a = this.g.atoms[b];
    if (a.dummy || a.z === 1 || isMetal(a.z) || (x.tok.text !== 'O' && (a.z === 16 || a.z === 34))) return null;
    const room = (maxValence(a.z, a.charge) ?? 4) - this.used(b) - (more ? 1 : 0);
    // (with the = written, C(=O)2Me, never one of them as a link: each has its double bond, and is flagged where there is no room)
    if (it.order && (it.order !== 2 || room < 2 * it.count)) return null;
    return room >= 2 ? { ...x.tok, count: it.count, explicit: true, charge: it.charge } : null;
  }

  /**
   * Bcat, B(pin), (pin)B: a diol's abbreviation on a boron with a bond still free is joined by both its
   * O, the ring Bpin has, not by one with an OH left over (#1503). So is one on a metal, and oxalate:
   * Fe(ox)3 3−, Ti(cat)3 2−; and a salen or a porphyrin (DIANIONS). `head`: its first O or N.
   * `first`: the diol began the label, so a boron that is a later group's own, as in pinBpin−, may take its second O too.
   */
  private closeDiol(b: number, name: string, head: number, charge = '', end = this.g.atoms.length, first = false): void {
    // (a label that starts with it, pinBH or (pin)BCl: closed on the boron after it once all is read)
    if (b < 0 && DIOLS.has(name)) this.firstDiol = { name, head, end };
    const metal = b >= 0 && !this.g.atoms[b].dummy && isMetal(this.g.atoms[b].z);
    const z = this.g.atoms[head].z;
    if (b < 0 || !(metal ? twoAcidH(name) : DIOLS.has(name) && !!CHELATED[this.g.atoms[b].z]) || (this.heads.has(b) && !first) || (z !== 8 && !(metal && z === 7))) return;
    const ends: number[] = [];
    for (let i = head + 1; i < end; i++) {
      const a = this.g.atoms[i], own = this.g.bonds.filter((x) => x.a === i || x.b === i);
      if (a.z === z && !a.charge && !a.iso && own.length === (z === 8 ? 1 : 2) && own.every((x) => x.order === 1)) ends.push(i);
    }
    // (of a salt of two alkali metals, Na2(ox) or Li2(BINOL), each has one)
    const second = metal && ALKALI.has(SYMBOLS[this.g.atoms[b].z]) ? this.g.atoms.findIndex((a, i) => i !== b && i < head && a.z === this.g.atoms[b].z && !this.g.bonds.some((x) => x.a === i || x.b === i)) : -1;
    if (ends.length !== 1) return;
    // (four bonds on a borate's B, B(cat)2−, its charge written after; what else is on it, and the charge of a salt's, are known once all is read)
    if (!metal && (this.g.atoms[b].z !== 5 || this.used(b) + 1 > (charge && signedCharge(charge) < 0 ? 4 : 3))) this.halves.push({ on: b, far: ends[0] });
    else this.bond(second < 0 ? b : second, ends[0]);
  }

  /**
   * The rings of the diols and oxalates on one atom by one O so far, once the label is read: LiB(ox)2, KB(pin)2, LiPF2(ox)2, PF4(ox)−, PCl(cat). All of
   * an atom's or none, and only where it then has as many bonds as its charge asks for (CHELATED).
   */
  private closeHalves(): void {
    const q = netCharge(this.g) + this.given + this.beside;
    for (const on of new Set(this.halves.map((h) => h.on))) {
      const mine = this.halves.filter((h) => h.on === on), a = this.g.atoms[on];
      if (CHELATED[a.z]?.[q]?.includes(this.used(on) + mine.length)) { for (const { far } of mine) this.bond(on, far); this.chelated.add(on); }
      else if (mine.some((h) => h.oxalate)) this.bad = true;
    }
    this.halves = [];
  }

  /**
   * The ring of a morpholine, piperazine or dioxane written with its two CH2CH2 counted together, N(CH2CH2)2O, HN(C2H4)2NH or O(CH2CH2)2O: both go
   * from the atom before them to the one after, where each has two bonds for them. False for any other: HN(CH2CH2)2, O(CH2CH2)2OH and S(CH2CH2)2NMe2.
   */
  private ringOfTwo(it: GroupItem, after: Item[]): boolean {
    const b = this.backbone, [y, on] = after, a = this.g.atoms[b];
    // (a piperidine from its CH2 or CHOH, CH2(CH2CH2)2NMe or HOCH(CH2CH2)2NH)
    const ringCH2 = a?.z === 6 && !!a.hCount && this.used(b) === 2 && !this.ext && !!y && itemText(y) === 'N';
    if (it.count !== 2 || it.charge || it.order || it.rev || it.group.map(itemText).join('') !== 'CH2CH2' || !a || a.dummy || a.charge || this.heads.has(b) || !(isRingHetero(a.z) || ringCH2) || !y || !('tok' in y)) return false;
    const z = y.tok.kind === 'el' ? elementNumber(y.tok.text) ?? 0 : 0;
    if (!(isRingHetero(z) || z === 6) || y.tok.count > 1 || y.tok.charge || y.tok.mass) return false;
    // (each with two places left, and the second N with its one hydrogen or group written)
    if (this.used(b) + 2 !== (a.z === 7 ? 3 : 2) && !ringCH2 && !(b === 0 && !this.ext && a.z === 7 && this.used(b) === 0)) return false;
    // (a piperidine's CH2 or CHOH too, not a CHO or CH=CH2 at the end of the chain)
    if (z === 6 ? !on || !isH(on) || !('tok' in on) || !!on.tok.charge || !(on.tok.count === 2 ? after.length === 2 : on.tok.count <= 1 && after.length > 2 && !isBond(after[2]) && !(after.length === 3 && 'tok' in after[2] && after[2].tok.text === 'O'))
      : z === 7 ? !on || isBond(on) || ('tok' in on && (on.tok.count > 1 || (isH(on) && after.length > 2) || ['N', 'O'].includes(on.tok.text) || (on.tok.text === 'S' && after.length === 2))) || ('group' in on && on.count > 1 && on.group.map(itemText).join('') !== 'CH2') : after.length > 1) return false;
    const link = () => { const from = this.add(6, { hCount: 2 }), to = this.add(6, { hCount: 2 }); this.bond(b, from); this.bond(from, to); return to; };
    const one = link(), two = link();
    this.backbone = one;
    // (closed on the atom after it, made next)
    this.ringTo = two;
    return true;
  }

  /** A counted oxyanion in brackets on a metal (OXYANION_LIGANDS); false for any other group. */
  private oxyanion(it: GroupItem): boolean {
    const b = this.backbone, known = it.rev || b < 0 || this.g.atoms[b].dummy || !isMetal(this.g.atoms[b].z) || ALKALI.has(SYMBOLS[this.g.atoms[b].z]) ? undefined : OXYANION_LIGANDS[it.group.map(itemText).join('')];
    // (the oxalate of a borate or a phosphate too, LiB(C2O4)2: as its abbreviation, ox)
    if (!known && !it.rev && b >= 0 && !this.g.atoms[b].dummy && CHELATED[this.g.atoms[b].z] && it.group.map(itemText).join('') === 'C2O4') {
      for (let r = 0; r < it.count; r++) {
        const head = this.addSub(nickGraph('ox'));
        this.bond(b, head);
        this.closeDiol(b, 'ox', head, it.charge);
        // (not read with a ring left open, Mg(B(C2O4)2)2: closeHalves)
        for (const h of this.halves) if (h.far >= head) h.oxalate = true;
      }
      this.setCharge(b, it.charge);
      return true;
    }
    if (!known) return false;
    for (let r = 0; r < it.count; r++) {
      const off = this.g.atoms.length;
      this.addSub(parseSmiles(known.smiles));
      for (const e of known.ends) this.bond(b, off + e);
    }
    this.setCharge(b, it.charge);
    return true;
  }

  /** Does a repeated CH2O or CH2S written next join a chain here: at the start with a bond or more of the label to come, or on an atom with one bond left? Not (CH2O)3 alone (trioxane's formula), nor on a metal or a branching atom, Cu(CH2O)2 or N(CH2O)2. */
  private linksHere(more: boolean): boolean {
    const b = this.backbone;
    if (b < 0) return this.ext > 0 || more || this.inner;
    const at = this.g.atoms[b];
    if (at.dummy || isMetal(at.z)) return false;
    // (the first atom of a label alone has its open end too, CH2(CH2O)2)
    return (this.heads.has(b) ? this.open(b) : (lowestValence(at.z, at.charge) ?? 0) - this.used(b)) <= (!this.ext && !this.inner && b === 0 ? 2 : 1);
  }

  /** Do these items, in brackets, make one group with its only free bond on its first atom? */
  static isBranch(items: Item[]): boolean {
    const b = new LabelBuilder(0);
    b.inner = true;
    b.seq(items);
    const head = b.g.atoms[0];
    return !b.bad && !!head && (b.open(0) === 1 || (lowestValence(head.z, head.charge) ?? 0) - b.used(0) - (head.hCount ?? 0) === 1) && b.g.atoms.every((_, i) => !i || !b.open(i));
  }

  private group(it: GroupItem, more = false, bridge = false): void {
    if (this.oxyanion(it)) return;
    // (the bond written first in its brackets takes its first atom's room: the O of C(=NOH) is no oxo)
    const sub = new LabelBuilder(it.order ?? 0);
    sub.inner = true;
    if (this.backbone < 0 && it.count <= 1) sub.given = this.given;
    sub.link = (it.count > 1 || !!it.rev || (this.backbone >= 0 && this.g.atoms[this.backbone].z === 16)) && !it.order && isMethyleneLink(it.group) && this.linksHere(more);
    // (an aryl written with its ring last, the (4-MeC6H4) of P(4-MeC6H4)3: joined by the ring)
    const last = it.group[it.group.length - 1];
    sub.seq((it.group.length > 1 && isPhenylene(last) && !it.group.some(isBond) && ((terminal(it.group[0]) && acylBefore(it.group)) || perhaloFirst(it.group, 1))) || leadingBranch(it.group) || it.group);
    sub.attachAryl(this.backbone >= 0 ? 1 : this.ext);
    // (a phosphine sulfide or its like, AuCl(SPPh3) or UO2Cl2(OAsPh3)2, and dinitrogen, W(CO)5(N2), on a metal: whole molecules that give
    // it a lone pair, as (OPPh3) and (N≡N) are read, not an SH or a chain of N with their hydrogens left out)
    if (this.backbone >= 0 && !it.order && !this.g.atoms[this.backbone].dummy && isMetal(this.g.atoms[this.backbone].z)) {
      // (not the N2 of two metals or more, which may be bound at both ends: as before; the iron of a dppf is none of them)
      const dinitrogen = it.group.length === 1 && plainItem(it.group[0], 'N', 2) && !bridge && this.g.atoms.filter((a, i) => !a.dummy && isMetal(a.z) && !this.body.has(i)).length === 1;
      sub.g.bonds = dinitrogen ? sub.g.bonds.map((x) => ({ ...x, order: 3 })) : oxideBonds(sub.g);
    }
    // (dihydrogen in brackets on a transition metal, W(H2)(CO)3(PCy3)2: the molecule H–H on its side, not the two hydrides of W(H)2, IUPAC Red Book 2005, IR-9.2.4.1)
    const column = this.backbone >= 0 && !this.g.atoms[this.backbone].dummy ? groupNumber(this.g.atoms[this.backbone].z) ?? 0 : 0;
    const both = it.group.length === 2 && it.group.every((x) => plainItem(x, 'H', 1) || plainItem(x, 'D', 1)) || (it.group.length === 1 && plainItem(it.group[0], 'D', 2));
    if (column > 2 && column < 13 && ((it.group.length === 1 && plainItem(it.group[0], 'H', 2)) || both) && !it.order && (both || !sub.g.atoms.length) && !sub.pendingCharge && !this.heads.has(this.backbone)) {
      sub.pendingH = 0;
      // (and its isotopologues, (HD) and (D2), W(HD)(CO)3(PCy3)2)
      const deuterium = both ? it.group.filter((x) => plainItem(x, 'D')).length + Number(it.group.length === 1) : 0;
      if (both) sub.g = { atoms: [], bonds: [] };
      sub.bond(sub.add(1, deuterium > 1 ? { iso: 2 } : {}), sub.add(1, deuterium ? { iso: 2 } : {}), 1);
    }
    const n = sub.g.atoms.length;
    // (hydrogens in brackets of their own, Rh(H)Cl2, C(H)3: on the atom before)
    if (!n && sub.pendingH && this.backbone >= 0 && !this.heads.has(this.backbone) && !this.g.atoms[this.backbone].dummy) {
      const a = this.g.atoms[this.backbone];
      a.hCount = (a.hCount ?? 0) + sub.pendingH * it.count;
      this.setCharge(this.backbone, sub.pendingCharge || it.charge);
    }
    if (!n) return;
    // C(O)Me, P(O)Ph2, S(O)Me: a bare O or S in brackets is double bonded to the atom before (an
    // oxo, as CO and SO2 are), not a link in the chain
    const b = this.backbone, only = sub.g.atoms[0];
    // (a bare S too, C(S)NMe2 or P(S)(OEt)2, but not on another S, nor on a metal, where S is a solvent)
    if (n === 1 && it.count === 1 && !it.charge && it.order !== 3 && (only.z === 8 || only.z === 16 || only.z === 34) && !only.charge && !only.hCount
      && !(only.z !== 8 && b >= 0 && ([16, 34].includes(this.g.atoms[b].z) || isMetal(this.g.atoms[b].z))) && b >= 0 && !this.heads.has(b) && !this.g.atoms[b].dummy && this.g.atoms[b].z !== 1) {
      const room = (maxValence(this.g.atoms[b].z, this.g.atoms[b].charge) ?? 4) - this.used(b);
      if (room >= 2) {
        const o = this.add(only.z, only.iso ? { iso: only.iso } : {});
        this.bond(b, o, 2);
        for (const at of sub.pos.keys()) this.mark(at, o);
        return;
      }
    }
    // (read from its other end, with no atom before it, its bond would be lost: not this way round)
    if ((it.order && b < 0) || sub.bad) this.bad = true;
    if (it.order && b >= 0) {
      // (each on the atom before by the bond written: the two of S(=O)2, the NH of C(=NH))
      if (this.g.atoms.length + n * it.count > MAX_LABEL_ATOMS) throw new TooBig();
      for (let r = 0; r < it.count; r++) {
        const off = this.g.atoms.length;
        pushAll(this.g.atoms, freshSids(sub.g.atoms));
        pushAll(this.g.bonds, sub.g.bonds.map((x) => ({ a: x.a + off, b: x.b + off, order: x.order })));
        for (const i of sub.body) this.body.add(i + off);
        for (const i of sub.heads) this.heads.add(i + off);
        for (const [i, o] of sub.far) this.far.set(i + off, o + off);
        for (const i of sub.ligands) this.ligands.add(i + off);
        pushAll(this.counted, sub.counted.map((i) => i + off));
        this.bond(b, off, it.order);
        for (const [at, i] of sub.pos) this.mark(at, i < 0 ? -1 : i + off);
      }
      this.setCharge(this.g.atoms.length - n, it.charge);
      return;
    }
    let open = 0, tail = 0, head = -1;
    for (let i = 0; i < n; i++) { const o = sub.open(i); open += o; if (o > 0) { tail = i; if (head < 0) head = i; } }
    // (read backwards after an atom, the group is joined to it by its last free atom and a chain
    // goes on from its first; one that starts the label is joined to the structure as written)
    let [join, end] = it.rev && b >= 0 && head >= 0 ? [tail, head] : [0, tail];
    // (a thiol, thioether or phosphine is joined by the one atom with a bond to make, CH2SH or HSCH2 by its C)
    const free1 = sub.freeAtom(), lone = b >= 0 ? free1 : -1;
    if (lone >= 0) [join, end] = [lone, lone];
    // (one that starts a label on its own goes on from there too, (CH2SH)CH2, and two are joined by it, (CH2PPh2)2; with a bond of its own it has none left)
    else if (free1 >= 0 && !this.ext && it.count <= 2) join = end = free1;
    if (free1 >= 0) sub.g.atoms.forEach((a, i) => { if ([15, 16, 33, 34, 52, 53].includes(a.z) && !sub.body.has(i) && !sub.heads.has(i)) sub.caps.set(i, sub.used(i) + (i === free1 ? 1 : 0)); });
    // (one read backwards that starts what is built, MeO(CH2CH2O)2 read from its far O, is joined
    // by the end written next to what it joins too: that atom made the first, which the bond out
    // meets, and the chain goes on from its other end)
    if (it.rev && b < 0 && head >= 0 && tail !== 0 && !this.g.atoms.length) {
      const p = (i: number) => (i === tail ? 0 : i < tail ? i + 1 : i);
      const atoms = sub.g.atoms.slice();
      sub.g.atoms.forEach((a, i) => { atoms[p(i)] = a; });
      sub.g.atoms = atoms;
      for (const x of sub.g.bonds) { x.a = p(x.a); x.b = p(x.b); }
      sub.listed.of = null;
      sub.body = new Set([...sub.body].map(p));
      sub.heads = new Set([...sub.heads].map(p));
      sub.counted = sub.counted.map(p);
      sub.halves = sub.halves.map((h) => ({ ...h, on: p(h.on), far: p(h.far) }));
      sub.caps = new Map([...sub.caps].map(([i, most]) => [p(i), most]));
      sub.far = new Map([...sub.far].map(([i, o]) => [p(i), p(o)]));
      for (const [at, i] of sub.pos) if (i >= 0) sub.pos.set(at, p(i));
      [join, end] = [0, p(head)];
    }
    // (CH2)3 links a chain; (OH)2, (CH3)2, (Ph)3 and (Cl)2 branch from the atom before.
    // (after a metal, a group in brackets that is a whole molecule, giving the metal a lone pair,
    // is one of its ligands, each copy on the metal: PdCl2(PPh3)2, Pd(PPh3)Cl, not a P–P chain; so
    // is carbon monoxide, Fe(CO)5. A group with free valence of its own, (CH2)3 in Zn(CH2)3CO2Et,
    // still links a chain)
    // (so is a group with one bond to make, a thiolate or phosphide, Pd(SMe)2: each copy on the metal, not
    // an S–S chain. Counted by each atom's lowest valence, an abbreviation's by its one bond: the P of PMe3
    // has none left and the S of SMe one, whatever their higher valences would hold)
    const whole = () => {
      let free = 0;
      return sub.g.atoms.every((a, i) => {
        if (sub.body.has(i) || a.dummy) return true;
        const low = sub.heads.has(i) ? undefined : lowestValence(a.z, a.charge);
        if (!sub.heads.has(i) && low === undefined) return false;
        free += low === undefined ? sub.open(i) : Math.max(0, low - sub.used(i));
        return free <= 1;
      });
    };
    const co = n === 2 && sub.g.bonds.length === 1 && sub.g.bonds[0].order === 2
      && sub.g.atoms[0].z === 6 && sub.g.atoms[1].z === 8 && sub.g.atoms[0].hCount === undefined && !sub.g.atoms[0].charge;
    // (and an isocyanide on a transition metal, Ni(CNtBu)4 or (CNiPr)4Ni: each copy on the metal by its own carbon,
    // R–N≡C→M, never an N–C chain. On a main-group metal, AlCl3(CNtBu), the adduct is written as an ate complex,
    // with the charge on the metal, which metalAdduct has its own reading for)
    const bGroup = b >= 0 ? groupNumber(this.g.atoms[b].z) : null;
    const isoCN = bGroup !== null && bGroup >= 3 && bGroup <= 12 && isocyanideSub(sub.g);
    const onMetal = b >= 0 && isMetal(this.g.atoms[b].z) && !this.g.atoms[b].dummy && (co || isoCN || whole());
    // (on the metal its carbon and nitrogen share a double bond and have no hydrogens, as a carbonyl's do:
    // the pair the carbon gives the metal makes it R–N⁺≡C⁻, which givenPairs writes)
    if (isoCN && onMetal) {
      const link = sub.g.bonds.find((x) => x.a === 0 || x.b === 0)!;
      const k = link.a === 0 ? link.b : link.a;
      link.order = 2;
      sub.g.atoms[0] = { ...sub.g.atoms[0], charge: 0, hCount: undefined };
      sub.g.atoms[k] = { ...sub.g.atoms[k], charge: 0, hCount: 0 };
    }
    // (so is a group with one bond to make on another atom, CH(SH)CO2H, C(SMe)2 or CH(CH2SH)CO2H: sulfur
    // and phosphorus take more bonds than they have in a group, so theirs are counted as thiol, thioether or phosphine)
    const single = lone >= 0;
    const chain = !it.hang && !onMetal && !single && (b < 0 || (open >= 2 && !(n === 1 && oneBond(only.z))));
    if (this.g.atoms.length + n * it.count > MAX_LABEL_ATOMS) throw new TooBig();
    for (let r = 0; r < it.count; r++) {
      const off = this.g.atoms.length;
      this.g.atoms.push(...freshSids(sub.g.atoms));
      this.g.bonds.push(...sub.g.bonds.map((b) => ({ a: b.a + off, b: b.b + off, order: b.order })));
      for (const i of sub.body) this.body.add(i + off);
      for (const i of sub.heads) this.heads.add(i + off);
      for (const [i, o] of sub.far) this.far.set(i + off, o + off);
      for (const i of sub.ligands) this.ligands.add(i + off);
      for (const [i, most] of sub.caps) this.caps.set(i + off, most);
      // (each copy of a repeated group, (CH2)3, makes its tokens stand for no one atom)
      for (const [at, i] of sub.pos) this.mark(at, i < 0 ? -1 : i + off);
      this.counted.push(...sub.counted.map((i) => i + off));
      pushAll(this.halves, sub.halves.map((h) => ({ ...h, on: h.on + off, far: h.far + off })));
      if (this.backbone >= 0) this.bond(this.backbone, off + join);
      if (onMetal) this.ligands.add(off + join);
      if (it.group.length === 1 && 'tok' in it.group[0]) this.closeDiol(this.backbone, it.group[0].tok.text, off, it.charge);
      if (chain) this.backbone = off + end;
    }
    // (a metal carbonyl's charge is the metal's, Fe(CO)4 2−, not a carbonyl carbon's)
    this.setCharge(onMetal && co ? b : this.backbone, it.charge);
  }

  /**
   * PhICl2 with one bond to the structure bonds by its para carbon (atom 3 moved to atom 0); with
   * none, or with more than its one H allows, it keeps atom 0, as other aryls do.
   */
  private attachAryl(ext: number): void {
    const at = this.arylAttachment;
    if (ext !== 1 || !at) return;
    [this.g.atoms[0], this.g.atoms[at]] = [this.g.atoms[at], this.g.atoms[0]];
    const swap = (i: number) => i === 0 ? at : i === at ? 0 : i;
    for (const b of this.g.bonds) { b.a = swap(b.a); b.b = swap(b.b); }
    this.listed.of = null;
    for (const [p, i] of this.pos) if (i >= 0) this.pos.set(p, swap(i));
    this.body.delete(at);
  }

  /**
   * The O2 on an iron porphyrin or phthalocyanine, held by one of its oxygens, Fe←O=O, not by both as a peroxide's are: Fe–O–O is
   * about 131° in Fe(PF)(1-MeIm)(O₂) (Bertini, Gray, Lippard and Valentine, Bioinorganic Chemistry, 1994, chapter 4, table 4.8). A cobalt one's is a
   * superoxide (cobaltSuperoxide in given-pairs.ts).
   */
  private endOnOxygen(): void {
    // (not in a complex ion, NaFe(TPP)(O2): a peroxide or superoxide)
    if (this.given) return;
    const { atoms, bonds } = this.g, m = atoms.findIndex((a) => a.z === 26 && !a.charge && !a.dummy);
    if (m < 0) return;
    const on = (i: number) => bonds.filter((b) => b.a === i || b.b === i), far = (b: MiniBond, i: number) => (b.a === i ? b.b : b.a);
    const held = on(m).map((b) => far(b, m)), oxygens = held.filter((i) => atoms[i].z === 8 && !atoms[i].charge && !atoms[i].hCount && on(i).length === 2 && on(i).every((b) => b.order === 1 && [8, atoms[m].z].includes(atoms[far(b, i)].z)));
    const link = oxygens.length === 2 ? bonds.find((b) => oxygens.includes(b.a) && oxygens.includes(b.b)) : undefined;
    if (!link) return;
    // (two of the macrocycle's N have the metal's own bonds, in one group of atoms with the other two, whose pairs are given later: not two amides, nor a bipyridine)
    const twoCarbons = (i: number) => atoms[i].z === 7 && !atoms[i].hCount && on(i).filter((b) => atoms[far(b, i)].z === 6).length === 2;
    const ring = held.filter((i) => twoCarbons(i) && on(i).some((b) => far(b, i) === m && b.order === 1));
    // (each ligand's atoms from its first N: a pyridine written before the macrocycle, Fe(py)(TPP)(O2), is one of its own)
    const seen = new Set<number>(), macrocycle = ring.some((start) => {
      if (seen.has(start)) return false;
      const part = [start];
      seen.add(start);
      for (let k = 0; k < part.length; k++) for (const b of on(part[k])) { const j = far(b, part[k]); if (j !== m && !seen.has(j)) { seen.add(j); part.push(j); } } // bounded: each atom once
      return part.filter((i) => ring.includes(i)).length > 1 && part.filter(twoCarbons).length > 3;
    });
    if (!macrocycle) return;
    const [own, other] = oxygens;
    link.order = 2;
    bonds.splice(bonds.findIndex((b) => (b.a === other && b.b === m) || (b.a === m && b.b === other)), 1);
    Object.assign(bonds.find((b) => (b.a === own && b.b === m) || (b.a === m && b.b === own))!, { a: own, b: m, order: 9 });
  }

  finish(): MiniGraph | null {
    if (this.bad) return null;
    this.attachAryl(this.ext);
    const d = this.firstDiol;
    if (d) {
      this.firstDiol = null;
      const on = this.g.bonds.filter((x) => (x.a === d.head) !== (x.b === d.head)).map((x) => (x.a === d.head ? x.b : x.a)).find((i) => i >= d.end && this.g.atoms[i].z === 5);
      if (on !== undefined) {
        // (the − typed last is the borate's, though it stands after a halogen or an OH: pinBF2−, pinB(Me)OH−)
        const boron = this.g.atoms[on], last = this.g.bonds.filter((x) => (x.a === on || x.b === on) && x.order === 1).map((x) => this.g.atoms[x.a === on ? x.b : x.a]).find((a) => a.charge === -1 && (HALIDES.has(a.z) || (a.z === 8 && !!a.hCount)));
        if (last && !boron.charge && this.used(on) === 3) { last.charge = 0; boron.charge = -1; }
        this.closeDiol(on, d.name, d.head, boron.charge < 0 ? '−' : '', d.end, true);
      }
    }
    if (this.halves.length) this.closeHalves();
    if (this.bad) return null;
    if (!this.g.atoms.length && this.pendingH) {
      // "H" on its own is a hydrogen atom, "H2" a hydrogen molecule, "H+" a proton, "H−" hydride
      const n = this.pendingH, q = this.pendingCharge;
      this.pendingH = 0;
      if (n > 2) return null;
      const h = this.add(1);
      if (n === 2) this.bond(h, this.add(1));
      this.setCharge(h, q);
    }
    this.carbonsCharge();
    this.halidesCharge();
    this.anionsBeside();
    this.sharedCharge();
    this.esterCharge();
    this.adductCharges();
    this.endOnOxygen();
    // (a main-group metal with whole molecules as ligands, (PPh3)2SnCl2 or (THF)2Pb, has the bonds written and no hydrogens filled in)
    // (and one on a cyclopentadienyl, CpAl+ or CpSn: known with the metal in that low state)
    this.g.atoms.forEach((m, i) => {
      if (!m.dummy && ([13, 31, 49, 50, 81, 82, 83].includes(m.z) && (this.hasLigands() || this.onCp(i)))) m.hCount ??= 0;
    });
    return this.g.atoms.length ? this.g : null;
  }

  /**
   * The charge typed after the halogens of a carbon with three bonds in all, its hydrogens and those drawn to the label
   * among them, is the carbon's, a carbocation or a carbanion: CF3⁺, CHCl2⁺, COCl⁺, CCl3⁻. Not of a carbon in a group's
   * name (CyBr⁺, iPrI⁺), which has hydrogens nobody wrote, nor of one on a metal.
   */
  private carbonsCharge(): void {
    const x = this.chargedLast, on = (i: number) => this.g.bonds.filter((e) => e.a === i || e.b === i);
    const own = x < 0 ? [] : on(x), q = this.g.atoms[x]?.charge;
    if (!q || Math.abs(q) !== 1 || this.inner || own.length !== 1 || own[0].order !== 1) return;
    const c = own[0].a === x ? own[0].b : own[0].a, atom = this.g.atoms[c], bonds = on(c);
    if (atom.z !== 6 || atom.charge || atom.dummy || this.heads.has(c) || this.body.has(c)) return;
    const beside = bonds.map((e) => (e.a === c ? e.b : e.a));
    if (beside.some((i) => isMetal(this.g.atoms[i].z))) return;
    // (O=CX2 written from its O, as OCF2 is: its charge is not on the carbon. The O of MeOCF2⁺ or HOCF2⁺ is an ether's or a hydroxyl's)
    if (!this.ext && this.g.atoms[0].z === 8 && !this.g.atoms[0].hCount && beside.includes(0) && on(0).length === 1) return;
    if (bonds.reduce((n, e) => n + e.order, (atom.hCount ?? 0) + (c === 0 ? this.ext : 0)) !== 3) return;
    this.g.atoms[x].charge = 0;
    atom.charge = q;
  }

  /**
   * An adduct's donor and acceptor get the charges of their shared pair, BF3(OEt2) as F3B⁻–O⁺Et2, as BF3OEt2 and BH3·THF are read:
   * a boron, or a silicon, germanium, phosphorus, arsenic or antimony with two halogens or more, with more bonds than it has uncharged, and
   * as many neighbors (O, S, N, P with a bond more than theirs) as it has bonds too many. Anything else is left as it is, to be flagged:
   * a silyl group with a solvent typed after it (CH2SiMe3(THF)), a phosphoryl chloride, or a label with two bonds or more.
   */
  private adductCharges(): void {
    if (this.ext > 1) return;
    this.g.atoms.forEach((c, i) => {
      if (c.dummy || c.charge || c.z === 13 || !(ATE.has(c.z) || c.z === 32) || this.body.has(i)) return;
      const most = c.z === 5 ? 3 : [14, 32].includes(c.z) ? 4 : 5, extra = this.used(i) - most;
      if (extra < 1 || most + extra > (c.z === 5 ? 4 : 6)) return;
      const own = this.g.bonds.filter((b) => b.a === i || b.b === i), next = own.map((b) => (b.a === i ? b.b : b.a));
      const z = (k: number) => this.g.atoms[k].z, to = (k: number) => this.g.bonds.filter((b) => b.a === k || b.b === k).map((b) => (b.a === k ? b.b : b.a)).filter((n) => n !== i);
      if (own.some((b) => b.order !== 1) || (c.z !== 5 && next.filter((k) => HALIDES.has(z(k))).length < 2)) return;
      const donors = next.filter((k) => { const d = this.g.atoms[k], full = { 7: 3, 15: 3, 33: 3, 8: 2, 16: 2, 34: 2 }[d.z]; return full !== undefined && !d.dummy && !d.charge && this.used(k) === full + 1; });
      // (a donor's own atoms are not donors themselves: no O(OAc)2 on germanium, no PCl3 on PCl5, and no Ph3P–PPh3 chain on boron)
      const apart = (k: number) => !to(k).some((n) => (z(k) === 8 && [7, 8].includes(z(n))) || (HALIDES.has(z(n)) && (z(k) === 8 || c.z !== 5)));
      if (donors.length !== extra || !donors.every(apart) || next.some((k) => z(k) === 15 && to(k).some((n) => z(n) === 15))) return;
      for (const k of donors) this.g.atoms[k].charge = 1;
      c.charge = -extra;
      this.adduct = i;
    });
  }

  /**
   * The BF4, BH4, PF6, AsF6 or SbF6 of a metal's label, Cu(PPh3)2BF4 or Pd(dppe)(SbF6)2, stands beside the metal as its ion: its
   * center has no bond left for one to the metal. Each leaves a + on the metal.
   */
  private anionsBeside(): void {
    this.g.atoms.forEach((c, i) => {
      const full = ({ 5: 4, 15: 6, 33: 6, 51: 6 } as Record<number, number | undefined>)[c.z];
      if (!full || c.charge || c.dummy) return;
      const own = this.g.bonds.filter((b) => b.a === i || b.b === i), to = (b: MiniBond) => this.g.atoms[b.a === i ? b.b : b.a];
      const on = own.filter((b) => isMetal(to(b).z) && !to(b).dummy), rest = own.filter((b) => !on.includes(b));
      if (on.length !== 1 || on[0].order !== 1 || !rest.every((b) => b.order === 1 && to(b).z === 9) || rest.length + (c.hCount ?? 0) !== full || (c.z !== 5 && c.hCount)) return;
      this.g.bonds = this.g.bonds.filter((b) => b !== on[0]);
      c.charge = -1;
      c.hCount ??= 0;
      to(on[0]).charge++;
    });
  }

  /**
   * The − typed after a halogen of a boron, aluminum, silicon, phosphorus, arsenic or antimony with a bond
   * more than it has uncharged is that atom's: BF3− on a carbon is a trifluoroborate, [B⁻]F3. Not where
   * it has a double bond (PO2F2−, whose O takes it), nor a CH2Cl− or BF3− alone, no such ion. A boron's or
   * aluminum's written hydrogens count as its bonds: BH2F− on a carbon is [B⁻]H2F.
   */
  private halidesCharge(): void {
    this.g.atoms.forEach((a, i) => {
      if (a.charge !== -1 || a.dummy || !HALIDES.has(a.z)) return;
      const own = this.g.bonds.filter((b) => b.a === i || b.b === i);
      const to = own.length === 1 && own[0].order === 1 ? (own[0].a === i ? own[0].b : own[0].a) : -1, c = this.g.atoms[to];
      if (!c || c.dummy || c.charge || this.body.has(to)) return;
      // (a metal's one halide, FeCl−: no halogen bonded to a metal has the charge itself. A metal of groups 1 and 2 makes salts, and
      // one of groups 13 to 15 has the charge only with a bond more than it needs, SnCl3− and PbCl3− but not SnCl−, SnCl2− or AlCl3−)
      const col = isMetal(c.z) && !ATE.has(c.z) ? tablePosition(c.z)?.col ?? 3 : 0;
      if (c.hCount && c.z !== 5 && c.z !== 13 && !(col >= 3 && col <= 12)) return;
      if (col ? col < 3 || (col > 12 && this.used(to) <= (col === 14 ? 2 : 3)) : !ATE.has(c.z) || this.used(to) <= (maxValence(c.z, 0) ?? 0)) return;
      if (this.g.bonds.some((b) => (b.a === to || b.b === to) && b.order !== 1)) return;
      a.charge = 0;
      c.charge = -1;
    });
  }

  /**
   * The − typed at the end of a carboxylate or sulfonate written from the O that joins, O2CMe−, O2CCF3− or OSO2CF3−, is
   * that O's, as in OAc− and OTf−: the C, S or F it was read on has all its bonds.
   */
  private esterCharge(): void {
    const at = (j: number) => this.g.bonds.filter((b) => b.a === j || b.b === j), o = this.g.atoms[0], own = at(0);
    if (o?.z !== 8 || o.dummy || o.charge || o.hCount || this.body.has(0) || own.length !== 1 || own[0].order !== 1) return;
    const c = own[0].a === 0 ? own[0].b : own[0].a, oxo = at(c).some((b) => b.order === 2 && this.g.atoms[b.a === c ? b.b : b.a].z === 8);
    const charged = this.g.atoms.flatMap((a, i) => (a.charge ? [i] : [])), i = charged[0], x = this.g.atoms[i];
    if (!oxo || (this.g.atoms[c].z !== 6 && this.g.atoms[c].z !== 16) || charged.length !== 1 || x.charge !== -1 || x.dummy || this.body.has(i)) return;
    // (or the N or O of O2CNMe2−, O2COMe− and O2CCH2OH−, which has all its bonds too, unlike the O of O2CCH2O−, also where it was read with a double bond)
    const full = (x.z === 7 || x.z === 8) && at(i).every((b) => b.order < 2) && at(i).reduce((n, b) => n + b.order, x.hCount ?? 0) >= lowestValence(x.z)!;
    if (i !== c && !HALIDES.has(x.z) && !full && !(x.z === 6 && this.used(i) > 3)) return;
    [o.charge, x.charge] = [-1, 0];
  }

  /**
   * A charge of 2− or more typed after the last halogen or oxygen of an ion, which one such atom can't
   * have: the atom they are on takes a halide's (SiF6 2−, BeF4 2−), and the oxygens of the ion take an
   * oxyanion's, one each: first those with a bond free, on it and then elsewhere (O2CCO2 2−), then as many of its
   * oxo groups as that needs and as it has the bonds for (SiO4 4−, SiO3 2−; a carboxylate's carbon would
   * take a hydrogen). Where there are too few the charge stays as typed, and is warned of. A + after the last
   * halogen on a metal or another atom but carbon is that atom's (Pt(NH3)4Cl2 2+, PCl4+): no halogen there has one.
   */
  private sharedCharge(): void {
    this.g.atoms.forEach((a, i) => {
      if ((a.charge > -2 && !(a.charge > 0 && HALIDES.has(a.z))) || a.dummy || !(HALIDES.has(a.z) || a.z === 8)) return;
      const at = (j: number) => this.g.bonds.filter((b) => b.a === j || b.b === j);
      const own = at(i), to = own.length === 1 ? (own[0].a === i ? own[0].b : own[0].a) : -1, c = this.g.atoms[to];
      if (!c || c.dummy || c.charge || this.body.has(to) || this.body.has(i)) return;
      // (nor where there is no such ion: the + takes one of its bonding electrons, so PF6+ has one bond too many; NF4+ gives a lone pair)
      if (a.charge > 0 && !isMetal(c.z) && (c.z === 6 || this.used(to) > (c.z === 7 ? 4 : (maxValence(c.z) ?? 0) - a.charge))) return;
      if (a.z !== 8) { [c.charge, a.charge] = [a.charge, 0]; return; }
      const q = -a.charge;
      // (not the oxygen the structure is bonded by, R–OPO3 2−)
      const oxygens = this.g.atoms.flatMap((x, o) => {
        const b = x.z !== 8 || this.body.has(o) || x.hCount || (o === 0 && this.ext) || (x.charge && o !== i) ? [] : at(o);
        const on = b.length === 1 ? (b[0].a === o ? b[0].b : b[0].a) : -1;
        return on < 0 || this.g.atoms[on].dummy || this.body.has(on) ? [] : [{ b: b[0], o, own: on === to }];
      });
      const free = [...oxygens.filter((x) => x.own && x.b.order === 1), ...oxygens.filter((x) => !x.own && x.b.order === 1)].slice(0, q);
      const oxo = oxygens.filter((x) => x.own && x.b.order === 2).slice(0, q - free.length);
      if (free.length + oxo.length < q || (oxo.length && !isMetal(c.z) && implicitHydrogens(c.z, this.used(to) - oxo.length, 0) > 0)) return;
      a.charge = 0;
      for (const { b, o } of [...free, ...oxo]) { this.g.atoms[o].charge = -1; b.order = 1; }
    });
  }
}

const HALIDES: ReadonlySet<number> = new Set([9, 17, 35, 53]);
/** B, Al, Si, P, As and Sb, whose halides take one more ligand with a − of their own. */
const ATE: ReadonlySet<number> = new Set([5, 13, 14, 15, 33, 51]);

/** A bare O, S or Se, uncounted: the one inside the brackets of C(O), P(S) or P(Se). */
const bareChalcogen = (it: Item | undefined): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el'
  && (it.tok.text === 'O' || it.tok.text === 'S' || it.tok.text === 'Se') && it.tok.count <= 1 && !it.tok.charge;

/**
 * A group in brackets written with its own groups first, the (Me2N) of (Me2N)2C=O or the (Me3C) of (Me3C)2C=O: its items with the atom
 * they hang from moved to the front, where that atom has the one bond left; null for any other.
 */
function leadingBranch(items: Item[]): Item[] | null {
  // (kept: brackets in brackets are asked about again at each level, twice as often with each one more)
  let turned = branches.get(items);
  if (turned === undefined) branches.set(items, turned = readBranch(items));
  return turned;
}
const branches = new WeakMap<Item[], Item[] | null>();

function readBranch(written: Item[]): Item[] | null {
  // (an abbreviation's atoms from its far end, the (O2N) of (O2N)2CH2 and the (F5C6) of (F5C6)2CO)
  const [a, b] = written, name = written.length === 2 && plainItem(a) && a.tok.count > 1 && plainItem(b) ? `${itemText(b)}${itemText(a)}` : '';
  if (name === 'NO2' || name === 'C6F5' || name === 'C6H5') return [{ tok: { kind: 'nick', text: name, count: 1, charge: '', at: a && 'tok' in a ? a.tok.at : undefined } }];
  // (an alkyl written out as its first group, the CH3 of (CH3O2C)2CH2)
  const items: Item[] = written.length > 2 && organyl(written, 0) === 2 ? [{ group: written.slice(0, 2), count: 1, charge: '' }, ...written.slice(2)] : written;
  if (items.length < 2 || !(terminal(items[0]) || plainItem(items[0], 'H', 1))) return null;
  // (an ester written from its alkyl, the (EtO2C) of (EtO2C)2CN2: CO2Et)
  const [first, o, c, d] = items;
  // (EtOOC and HO2C are such ones too, and the MeHN of (MeHN)2C=O is NHMe)
  const nick = !isBond(first) && ('group' in first ? items !== written : first.tok.kind === 'nick' && first.tok.count <= 1 && !first.tok.charge), start = nick || plainItem(first, 'H', 1);
  if (start && items.length === 4 && plainItem(o, 'O', 1) && plainItem(c, 'O', 1) && plainItem(d, 'C', 1)) return [d, { tok: { ...o.tok, count: 2 } }, first];
  if (start && items.length === 3 && plainItem(o, 'H', 1) && (plainItem(c, 'N', 1) || plainItem(c, 'P', 1))) return [c, o, first];
  // (and the sulfonyl and the acyl written so, the (MeO2S) of (MeO2S)2NH and the (MeOC) of (MeOC)2CH2)
  if (nick && items.length === 3 && plainItem(o, 'O', 1) && plainItem(c, 'C', 1)) return [c, { group: [o], count: 1, charge: '' }, first];
  const ester = items.length === 3 && start && plainItem(o, 'O', 2) && (plainItem(c, 'C', 1) || (nick && plainItem(c, 'S', 1))) ? [c, o, first] : null;
  const turned = ester ?? leadingGroupsFirst(items);
  return turned && LabelBuilder.isBranch(turned) ? turned : null;
}

/** (HO)2B, (MeO)3Si: whether a group in brackets hangs off the atom after it. */
function groupHangs(group: Item[]): boolean {
  if (leadingBranch(group)) return true;
  const b = new LabelBuilder(0);
  b.seq(group);
  if (b.g.atoms.length === 1 && oneBond(b.g.atoms[0].z)) return true;
  let open = 0;
  for (let i = 0; i < b.g.atoms.length; i++) open += b.open(i);
  return open <= 1 || b.oneFree();
}
const terminals = new WeakMap<Item[], boolean>();

/** A terminal piece of a label: an abbreviation, R group or one-bond element (F, Cl). */
function terminal(it: Item): boolean {
  if (isBond(it)) return false;
  if (!('tok' in it)) {
    if (it.hang) return true;
    // (the (CH2O)3 of (CH2O)3Me is a link of the chain)
    if (it.count > 1 && !it.order && isMethyleneLink(it.group)) return false;
    let hangs = terminals.get(it.group);
    if (hangs === undefined) terminals.set(it.group, hangs = groupHangs(it.group));
    return hangs;
  }
  const t = it.tok;
  // (a phenylene has a bond at each end: MeOC6H4 is joined by its ring)
  if (isPhenylene(it)) return false;
  if (t.kind === 'nick' || t.kind === 'generic') return true;
  return t.kind === 'el' && t.text !== 'H' && oneBond(elementNumber(t.text) ?? 0);
}

/** Bonds an item makes to the atom before it: Cl2 two, (OAc)2 two, O one, =O two. */
function ligandBonds(it: Item | undefined): number {
  if (!it) return 0;
  if (isBond(it)) return it.bond;
  return Math.max(1, 'group' in it ? it.count : it.tok.count);
}

/** One aryl group written as an abbreviation or Ar (Ph, Tol, Mes, Ar; not Ph2, Me or R). */
function isArylItem(it: Item): boolean {
  if (!('tok' in it) || it.tok.count > 1 || it.tok.charge) return false;
  const t = it.tok;
  if (t.kind === 'generic') return /^Ar\d*$/.test(t.text);
  const a = t.kind === 'nick' ? nickGraph(t.text).atoms[0] : undefined;
  return !!a && (a.aromatic || (!!a.dummy && /^Ar\d*$/.test(a.generic ?? '')));
}

/**
 * A group in brackets that is a ligand on a halogen: one starting with a single O or a halogen
 * ((OAc)2, (OH)2, (OTf)2, (Cl)2), not a chain ((CH2)3), a group of its own ((Ph)2), a bare O ((O)2)
 * an O2C written first ((O2CCF3)2) or an O before a group joined by its own O ((OTFA)2), which read O–O.
 */
function ligandGroup(g: GroupItem): boolean {
  const f = g.group[0];
  if (!f || !('tok' in f) || f.tok.kind !== 'el' || f.tok.count > 1 || !['O', 'F', 'Cl', 'Br', 'I'].includes(f.tok.text)) return false;
  // ((O)2 is no ligand: a bare O in brackets is an oxo, not a group; nor (OTFA)2, whose TFA has
  // an O of its own to join by, so the O before it would make an O–O)
  const second = g.group[1];
  if (f.tok.text === 'O' && second && 'tok' in second && second.tok.kind === 'nick' && nickGraph(second.tok.text).atoms[0]?.z === 8) return false;
  return g.group.length > 1 || f.tok.text !== 'O';
}

/**
 * Can these items, the rest of a label after a single I, all be the iodine's own ligands? Halogens,
 * O (as oxo, PhIO2), groups in brackets starting with an O or a halogen ((OAc)2, (OH)2, (OTf)2)
 * and a written double bond before an O: nothing else (not PhIMe, PhIPh, PhI(CH2)3), and no
 * charge; and with the `before` bonds the I already has, 3 or 5 in all, as for an iodine(III) or
 * (V) (not PhICl, PhICl3 or PhIO3).
 */
function hypervalentLigands(rest: Item[], before: number): boolean {
  if (!rest.length) return false;
  let bonds = before;
  const ok = rest.every((it, i) => {
    if (isBond(it)) { const o = rest[i + 1]; return it.bond === 2 && !!o && 'tok' in o && o.tok.text === 'O' && o.tok.count <= 1; }
    if ('group' in it) { bonds += it.count; return !it.charge && ligandGroup(it); }
    const t = it.tok;
    bonds += Math.max(1, t.count) * (t.text === 'O' ? 2 : 1);
    return t.kind === 'el' && !t.charge && (t.text === 'O' || t.text === 'F' || t.text === 'Cl' || t.text === 'Br');
  });
  // (an iodine(III) or (V): PhICl alone would be an I with two bonds)
  return ok && bonds % 2 === 1 && bonds <= 5;
}

/**
 * Elements that make one bond in a label: H and the halogens (whose highest valence is 7, as in
 * IF7, though in CCl3 or SiCl3 each makes one), and anything whose highest valence is 1.
 */
function oneBond(z: number): boolean {
  return z === 1 || z === 9 || z === 17 || z === 35 || z === 53 || z === 85 || (maxValence(z) ?? 2) <= 1;
}

const itemText = (it: Item): string => isBond(it) ? (it.bond === 2 ? '=' : '#') : 'tok' in it
  ? it.tok.text + (it.tok.count > 1 || it.tok.explicit ? it.tok.count : '') + it.tok.charge
  : '(' + (it.order ? (it.order === 2 ? '=' : '#') : '') + it.group.map(itemText).join('') + ')' + (it.count > 1 ? it.count : '') + it.charge;

/**
 * A label with its groups typed round an N, S or metal in an order the reader has no rule for, typed so that it has one: a carbamoyl Me2NCO as
 * CONMe2 (not an isocyanate with two groups on its N); a sulfite or sulfinate on its own, MeOS(O)OMe or PhS(O)OEt, as O=S(OMe)2 (not a sulfone);
 * and MeOPdOMe or EtOVOCl2 as Pd(OMe)OMe or V(OEt)OCl2. Null for any other label.
 */
function respelledChalcogen(label: string, ext: number, charge: number): string | null {
  const carbamoyl = /^(?:(Me|Et|Pr|nPr|iPr|i-Pr|Bu|nBu|iBu|Bn|Ph|Cy|Ar|Allyl|R)2|\((Me|Et|iPr|i-Pr|Bn|Ph|Cy)\)2|(Me|Et|iPr|Bn|Ph)(Me|Et|iPr|Bn|Ph))NC([OS])$/.exec(label);
  if (carbamoyl) { const [, two, both, one, other, x] = carbamoyl; return `C${x}N${two ? `${two}2` : both ? `${both}2` : `(${one})${other}`}`; }
  if (ext || charge) return null;
  const sulfinyl = /^(Me|Et|iPr|i-Pr|tBu|t-Bu|Bn|Ph|Ar|CF3|p-Tol|Tol)(O?)S\(O\)O(Me|Et|iPr|i-Pr|tBu|t-Bu|Bn|Ph|Ar|H)$/.exec(label);
  if (sulfinyl) return `O=S(${sulfinyl[2]}${sulfinyl[1]})(O${sulfinyl[3]})`;
  const metal = /^(Me|Et|iPr|tBu|Ph|Ac|Piv|Bz|Tf|Ms|Ts|Bn)([OS])([A-Z][a-z]?)([OS](?:Me|Et|iPr|tBu|Ph|Ac|Piv|Bz|Tf|Ms|Ts|Bn)|OCl\d?)$/.exec(label), column = metal && (groupNumber(elementNumber(metal[3]) ?? 0) ?? 0);
  return metal && column && column > 2 && column < 13 ? `${metal[3]}(${metal[2]}${metal[1]})${metal[4]}` : null;
}

/** Does a carbon with its hydrogens or groups written, an N or a phenylene follow a sulfoxide's O here: the CH2 of MeSOCH2, the CHMe of MeSOCHMe? */
function chainAfter(items: Item[], at: number): boolean {
  const it = items[at], h = items[at + 1], group = (x: Item | undefined) => !!x && !isBond(x) && ('group' in x ? !isOxoItem(x) : carbonNick(x));
  if (!it) return false;
  if (plainItem(it, 'N', 1) || isPhenylene(it)) return true;
  if (!plainItem(it, 'C', 1) || !h || isBond(h)) return false;
  return isH(h) ? plainItem(h, 'H', 2) || group(items[at + 2]) : 'tok' in h && h.tok.count === 2 && terminal(h);
}

/**
 * A label written backwards, as on the left of a structure (MeO, BocHN, F3C, O2N, HO2C, H3CO,
 * HOCH2, (CH3)2CH): the items in bonding order, or null if it reads forwards. Hydrogens are put
 * with their atom as ChemDraw writes a label on the left, before it (BocHN, H3CO); or, when that
 * leaves hydrogens over at the end, as written by hand, after it ((CH3)2CH, HOCH2: the H of HO and
 * any after a group that takes none go with the next atom). It reads backwards when its first
 * piece can't be where it joins (a group or a halogen, as in MeO and F3C), when backwards it is an
 * abbreviation (O2N), when forwards its first atom would have too many bonds for the hydrogens
 * written on it (H3CO), or when it starts with O2 or S2 (O2C, a carboxyl, not a peroxide). A
 * bare C before an O with one group on it is an acyl's C=O (H3CCO, H2NCO); NC and N3 first are a
 * nitrile and an azide (NCCH2, N3CH2). O2C or O2S with more after it (O2CMe) is not reversed but
 * read as an ester's O, –O–C(=O)Me.
 */
function reversedItems(items: Item[], ext: number): Item[] | 'unread' | null {
  const filled = (its: Item[]) => { const b = new LabelBuilder(ext); b.seq(its); return !!b.finish() && b.whole() && !b.overValent().length && !b.fillsAny(); };
  // (a bond written in it: read as written, but for an acyloxy end with a bond in what is before
  // its C, CH2=CHCO2 or HC≡CCO2, an acrylate or a propiolate, joined by its O as MeCO2 is; one that
  // can't be read so is read as written)
  if (items.some(isBond)) {
    const acyl = carboxylateFirst(items, ext, false);
    return acyl === 'unread' ? null : acyl;
  }
  const sulfate = ext === 1 ? hydrogenSulfate(items) : null;
  if (sulfate) return sulfate;
  // (a sulfoxide's O with no brackets before the rest of the chain, MeSOCH2 or PhSONH: as MeS(O)CH2, not a sulfenate S–O–C; nor a thioester
  // written from its other end, MeSOC or PhSOCNH, whose C has no hydrogens)
  const s = ext === 1 ? items.findIndex((it, i) => i > 0 && plainItem(it, 'S', 1) && plainItem(items[i + 1], 'O', 1)) : 0;
  if (s > 0 && (terminal(items[0]) || organyl(items, 0)) && chainAfter(items, s + 2) && (carbonNick(items[s - 1]) || nickOn(items[s - 1], 0) || isH(items[s - 1]) || organyl(items, 0) === s)) {
    const oxo = [...items.slice(0, s + 1), { group: [items[s + 1]], count: 1, charge: '' }, ...items.slice(s + 2)];
    return reversedItems(oxo, ext) ?? oxo;
  }
  // (a phosphinate, H2PO2 or Ph2PO2 on a carbon or a metal: joined by one of its oxygens)
  const phosphinate = ext === 1 && items.length > 2 && plainItem(items[items.length - 2], 'P', 1) && plainItem(items[items.length - 1], 'O', 2) ? oxyanion(items) : null;
  if (phosphinate && filled(phosphinate)) return phosphinate;
  // (one group on the P, MeOPO2 or PhPO3, leaves a bond of it to make: not read, so it is flagged)
  const [y, z] = items.slice(-2);
  if (ext === 1 && items.length > 2 && plainItem(y, 'P', 1) && (phosphinate || plainItem(z, 'O', 2) || plainItem(z, 'O', 3)) && (carbonNick(items[0]) || isHydroxide(items[1], items[0]))) return 'unread';
  const carbinyl = ext === 1 ? carbinylFirst(items) ?? oxoLast(items) ?? sulfinateFirst(items) ?? sulfinateLink(items) : null;
  if (carbinyl) return carbinyl;
  const hFirst = hydrogensFirst(items, ext);
  if (hFirst) return hFirst;
  // (a whole aldehyde, PhCHO or MeCHO, has no bond for a structure: read as written, so it is flagged, not backwards as an ether)
  // (not Me2CHO, Ph2CHO or F2CHO, whose C has its two groups: an alkoxy, joined by its O)
  const groups = items.slice(0, -3), two = groups.length < 3 && groups.every((it) => !isBond(it) && !isH(it) && !/^C(?:6H4|10H6)/.test(itemText(it)) && ('tok' in it ? carbonNick(it) || groups.length === 1 : terminal(it))) && groups.reduce((t, it) => t + ('tok' in it ? Math.max(1, it.tok.count) : 'count' in it ? it.count : 9), 0) === 2;
  if (ext === 1 && !two && items.length > 3 && plainItem(items[items.length - 3], 'C', 1) && plainItem(items[items.length - 2], 'H', 1) && plainItem(items[items.length - 1], 'O', 1) && !items.some(isBond)) {
    // (ClCH2CHO, HOCHO and 4-HOC6H4CHO too, whose first atom has room by the valences it can have: not read)
    if (/^(?:F|Cl|Br|I)$/.test(itemText(items[0])) || isHydroxide(items[1], items[0]) || isHydroxide(items[0], items[1])) return null;
    const written = new LabelBuilder(ext);
    written.seq(items);
    if (terminal(items[0]) && written.finish() && written.overValent().length) return items;
  }
  const sulfonate = sulfonateFirst(items, ext) ?? oxygensFirst(items, ext) ?? perhaloFirst(items, ext);
  if (sulfonate) return sulfonate;
  const thiol = thiolFirst(items, ext);
  if (thiol) return thiol;
  const back = readBackwards(items, ext);
  const acyl = carboxylateFirst(items, ext, back !== null) ?? acyloxyFirst(items, ext) ?? metalInside(items, ext) ?? joinedInside(items, ext, back);
  // (an acyloxy end whose part before the C can't be read whole, MeCHCO2 or CH2CH2PhCO2: 'unread',
  // so the label is shown as one that can't be read, not read backwards as a peroxide with no flag)
  return acyl ?? esterJoinedLast(items, ext) ?? back;
}

/**
 * A thiol, selenol, phosphine or arsine written first (HSCH2CH2O, H2PCH2CH2NH, a cysteine's HSCH2CH(CO2H)NH):
 * joined by the last atom of its chain, as HOCH2CH2O is, though its S or P has room for the bond in a higher
 * valence. Only for a plain chain of carbons with their hydrogens or groups, phenylenes, and O, S or NH between two
 * of them (HSCH2CH2OCH2CH2O), and only where the last atom has just that bond to make: not one with an acyl's or
 * thioacyl's bare C (HSCH2CO, HSCH2CH2COS), one that ends in a bare N (HSCH2CN) or a formyl (HSCHO), nor one with
 * no bond left (HSCH2CH2OH), which read as before. Null for any other label.
 */
function thiolFirst(items: Item[], ext: number): Item[] | null {
  const isEl = (it: Item | undefined, syms: string[]) => !!it && 'tok' in it && it.tok.kind === 'el' && syms.includes(it.tok.text) && it.tok.count <= 1 && !it.tok.charge && !it.tok.mass;
  const x = isH(items[0]) ? 1 : 0, h = items[1 - x];
  if (ext !== 1 || items.length < 3 || !isEl(items[x], ['S', 'Se', 'P', 'As']) || !isH(h) || !('tok' in h) || h.tok.charge
    || Math.max(1, h.tok.count) !== (isEl(items[x], ['S', 'Se']) ? 1 : 2)) return null;
  const reads = (out: Item[]): Item[] | null => {
    const b = new LabelBuilder(ext);
    b.seq(out);
    return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() ? out : null;
  };
  // (HS(CH2)3 and HS(CH2CH2O)3, as HO(CH2)3 is)
  const run = items[2];
  if (items.length === 3 && 'group' in run && !run.charge && run.count > 1 && !terminal(run) && isEl(run.group[0], ['C'])) return reads([{ ...run, rev: true }, items[x], h]);
  // (the last atom of the chain: what is written after it is its own, the H of NH, the CO2H of CH(CO2H), the Me of NMe)
  let k = items.length - 1;
  while (k > 2 && (isBond(items[k]) || isH(items[k]) || 'group' in items[k] || terminal(items[k]))) k--;
  if (items.length < 4 || k < 3 || !(isEl(items[k], ['C', 'N', 'O', 'S', 'Se']) || isPhenylene(items[k])) || (k === items.length - 1 && isEl(items[k], ['C', 'N']))) return null;
  for (let i = 2; i <= k; i++) {
    const it = items[i], next = items[i + 1], prev = items[i - 1];
    if (isBond(it)) return null;
    if (isH(it) || isPhenylene(it)) continue;
    if ('group' in it) { if (isOxoItem(it) || (!terminal(it) && (i !== 2 || it.count < 2))) return null; continue; }
    // (an OH or NH2 with no brackets, CHOHCH2, is no link of the chain)
    if (i < k && !isEl(it, ['C']) && !terminal(it) && next && isH(next) && !(isEl(it, ['N']) && 'tok' in next && next.tok.count <= 1)) return null;
    // (a C with one group and no H, CMeO, is a ketone's)
    if (isEl(it, ['C']) && next && !isH(next) && !isBond(next) && terminal(next) && ('group' in next ? next.count : Math.max(1, next.tok.count)) < 2 && !(items[i + 2] && terminal(items[i + 2]))) return null;
    if (i > 2 && terminal(it) && (isH(prev) || isEl(prev, ['C', 'N']))) continue;
    const own = !!next && !isBond(next) && (isH(next) || terminal(next) || ('group' in next && !isOxoItem(next)));
    if (isEl(it, ['C']) ? !own : i < k && !((isEl(it, ['O', 'S']) && !isEl(prev, ['C', 'S', 'O'])) || (isEl(it, ['N']) && own))) return null;
    // (an O, S or N after a bare CH, a formyl's or an imine's, not a chain)
    // (nor an S with a group of its own, HSCH2CH2SMe, a whole molecule)
    if (i === k && isEl(it, ['S', 'Se']) && items.length > k + 1 && !(items.length === k + 2 && 'group' in next && isOxoItem(next) && 'tok' in next.group[0] && next.group[0].tok.text === 'O')) return null;
    if (i === k && !isEl(it, ['C']) && isH(prev) && 'tok' in prev && Math.max(1, prev.tok.count) === 1) return null;
  }
  const before = acylBefore(items.slice(0, k));
  if (!before) return null;
  let n = k + 1;
  while (n < items.length && isH(items[n])) n++;
  return reads([...items.slice(k, n), { group: before, count: 1, charge: '', hang: true }, ...items.slice(n)]);
}

/**
 * A carbon with a group before it and its others after it, then an S, Se, SO, CO or CS that makes the bond: PhCH(Me)S, PhCMe2S and
 * PhCH(Me)CO, joined by that last S or C as PhCHMeS and PhCHMeCO are, not a chain through the groups. Null for any other label.
 */
function carbinylFirst(items: Item[]): Item[] | null {
  const lead = organyl(items, 0), last = items[items.length - 1], c = items[items.length - 2];
  // (or its O or S, PhOCH(Me)CO, MeSCH(Me)CO and HOCMe2CO)
  const n = items.length > 3 && !items.some(isBond) && isHydroxide(items[1], items[0]) ? 2 : lead && (plainItem(items[lead], 'O', 1) || plainItem(items[lead], 'S', 1)) ? lead + 1 : lead;
  if (!n || !('tok' in items[0]) || items[0].tok.count > 1 || !plainItem(items[n], 'C', 1)) return null;
  const oxo = (plainItem(last, 'O', 1) && (plainItem(c, 'C', 1) || plainItem(c, 'S', 1))) || (plainItem(last, 'S', 1) && plainItem(c, 'C', 1));
  if (!oxo && !plainItem(last, 'S', 1) && !plainItem(last, 'Se', 1)) return null;
  const end = items.length - (oxo ? 2 : 1), own = items.slice(n + 1, end);
  // (two on the carbon, hydrogens or groups of one bond each, one of them a group at least)
  const count = own.reduce((t, it) => t + (isBond(it) ? 9 : 'tok' in it ? Math.max(1, it.tok.count) : it.count), 0);
  if (count !== 2 || own.every(isH) || !own.every((it) => isH(it) || (terminal(it) && !isOxoItem(it)))) return null;
  const before = acylBefore(items.slice(0, end));
  if (!before) return null;
  const out: Item[] = [items[end], ...(oxo ? [{ group: [last], count: 1, charge: '' }] : []), { group: before, count: 1, charge: '', hang: true }];
  const b = new LabelBuilder(1);
  b.seq(out);
  return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() ? out : null;
}

/**
 * An acyl or sulfinyl group written with its C or S and the O last, ClCMe2CO, H2NCH(Me)CO, TBSOCH2CH2CO or PhSO: joined by that C or S, as
 * COCMe2Cl and SOPh are, not by the O. Only where the first item has no bond for the structure. Null for any other label.
 */
function oxoLast(items: Item[]): Item[] | null {
  const n = items.length, at = items[n - 2], first = items[0];
  if (n < 3 || !plainItem(items[n - 1], 'O', 1) || !(plainItem(at, 'C', 1) || plainItem(at, 'S', 1)) || items.some(isBond)) return null;
  const own = n > 3 && plainItem(first, 'H') && ['N', 'O', 'S'].some((x) => plainItem(items[1], x, 1));
  if (!terminal(first) && !own && !organyl(items, 0)) return null;
  const before = acylBefore(items.slice(0, -2));
  // (on a carbon of its own, or a group on the S; MeOCO and MeSCO are read already; Me2NCO is a carbamoyl)
  const on = before?.[0], generic = !!on && 'tok' in on && on.tok.kind === 'generic';
  if (!before || !(plainItem(on, 'C', 1) || (n > 3 && plainItem(on, 'N', 1)) || (plainItem(at, 'S', 1) && (plainItem(on, 'C') || plainItem(on, 'N', 1) || plainItem(on, 'Cl', 1) || carbonNick(on) || nickOn(on, 0) || generic)))) return null;
  const out: Item[] = [at, { group: [items[n - 1]], count: 1, charge: '' }, { group: before, count: 1, charge: '', hang: true }], b = new LabelBuilder(1);
  b.seq(out);
  return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.fillsAny() && !b.joinsLike() ? out : null;
}

/** A sulfinate's S(O) with an NH, NMe or O after it that makes the bond, MeOS(O)NH and MeOS(O)O: joined by that atom, the S with one oxo and the alkoxide. Null for any other label. */
function sulfinateLink(items: Item[]): Item[] | null {
  const k = items.findIndex((it, i) => i > 1 && !isBond(it) && 'group' in it && isOxoItem(it)), tail = items.slice(k + 1);
  if (k < 0 || !(plainItem(tail[0], 'N', 1) || plainItem(tail[0], 'O', 1)) || tail.length > 2 || !tail.slice(1).every((x) => plainItem(tail[0], 'N', 1) && (plainItem(x, 'H', 1) || (terminal(x) && carbonNick(x))))) return null;
  const own = sulfinateFirst(items.slice(0, k + 1));
  if (!own) return null;
  const out: Item[] = [...tail, { group: own, count: 1, charge: '', hang: true }], b = new LabelBuilder(1);
  b.seq(out);
  return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.fillsAny() ? out : null;
}

/**
 * An S or Se with its =O in brackets after an O and that O's group, MeOS(O), AcOS(O) and MeCO2S(O): a sulfinate or its mixed
 * anhydride joined by the S, RO–S(=O)–, not a sulfone that takes both oxygens. Null for any other label, and for a P, whose
 * bonds the two leave short.
 */
function sulfinateFirst(items: Item[]): Item[] | null {
  const n = items.length, s = items[n - 2], oxo = items[n - 1], o = items[n - 3];
  if (n < 4 || !(plainItem(s, 'S', 1) || plainItem(s, 'Se', 1)) || !isOxoItem(oxo) || !('group' in oxo) || oxo.count !== 1 || !plainItem(oxo.group[0], 'O') || items.some(isBond)) return null;
  if (!plainItem(o, 'O', 1) && !(n > 4 && plainItem(o, 'O', 2) && plainItem(items[n - 4], 'C', 1))) return null;
  // (an ester's or acid's O2: joined by one of them, as MeCO2 is)
  const lead = items.slice(0, n - 2), acyl = plainItem(o, 'O', 2) ? carboxylateFirst(lead, 1, true) : acylBefore(lead);
  if (!acyl || acyl === 'unread') return null;
  const out: Item[] = [s, oxo, { group: acyl, count: 1, charge: '', hang: true }], b = new LabelBuilder(1);
  b.seq(out);
  return b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.joinsLike() ? out : null;
}

/** HSO4 joined to a structure, the hydrogen sulfate O–S(=O)2–OH as OSO3H is, not a chain O–O–O–O–S; null for any other label. */
function hydrogenSulfate(items: Item[]): Item[] | null {
  const want = [['H', 1], ['S', 1], ['O', 4]] as const;
  if (items.length !== 3 || !items.every((it, i) => 'tok' in it && it.tok.kind === 'el' && it.tok.text === want[i][0] && Math.max(1, it.tok.count) === want[i][1] && !it.tok.charge && !it.tok.mass)) return null;
  const [h, s, o] = items as { tok: Token }[];
  const one: Token = { ...o.tok, count: 1, explicit: false };
  return [{ tok: one }, s, { tok: { ...o.tok, count: 2 } }, { tok: one }, h];
}

/**
 * A sulfonate written on the left of a structure, ending in a bare S and its three O (PhSO3, pTolSO3,
 * MeSO3, CF3SO3): joined by one O, the other two the S's oxo, with what is written before the S on
 * it, –O–S(=O)2–R, as OTs and OSO2Me are read; read as written backwards it would be a chain,
 * O–O–O–S. Null for any other label (HSO3, whose S joins, and one with a charge).
 */
function sulfonateFirst(items: Item[], ext: number): Item[] | null {
  const n = items.length, [s, o] = [items[n - 2], items[n - 1]];
  const plain = (it: Item | undefined, sym: string, count: number): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  if (ext !== 1 || n < 3 || !plain(s, 'S', 1) || !plain(o, 'O', 3)) return null;
  const before = items.slice(0, -2);
  if (before.some(isBond) || before.every(isH)) return null;
  // (joined by its first atom where it reads whole so: OCH2CH2SO3, CF2SO3 and CONHCH2CH2SO3 are a chain with a sulfonic
  // acid at its end; and no metal's sulfite, NaSO3)
  if (before.some((it) => !isBond(it) && 'tok' in it && it.tok.kind === 'el' && isMetal(elementNumber(it.tok.text) ?? 0))) return null;
  if (!terminal(items[0])) {
    const fwd = new LabelBuilder(ext);
    fwd.seq(items);
    if (fwd.finish() && fwd.whole()) return null;
  }
  const on = acylBefore(before);
  if (!on) return null;
  const out: Item[] = [{ tok: { ...o.tok, count: 1, explicit: false } }, s, { tok: { ...o.tok, count: 2 } }, ...on];
  const b = new LabelBuilder(ext);
  b.seq(out);
  return b.finish() && b.whole() ? out : null;
}

/**
 * A sulfonate written from its three O (O3SPh, O3SCF3), –O–S(=O)2–R as OSO2Ph is, and a sulfonic acid or its
 * sodium salt written with the H or metal first (HSO3, NaSO3), joined by its S as SO3H and SO3Na are; not a
 * chain O–O–O–S. HO3S is read backwards already. Null for any other label but a whole acid or ester (PhSO3H),
 * which is read as written.
 */
function oxygensFirst(items: Item[], ext: number): Item[] | null {
  const plain = (it: Item | undefined, sym: string, count: number): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  if (ext > 1 || items.length < 3) return null;
  const [a, b, c] = items, n = items.length;
  const oxygens = (it: { tok: Token }): [Item, Item] => [{ tok: { ...it.tok, count: 1, explicit: false } }, { tok: { ...it.tok, count: 2 } }];
  if (plain(a, 'O', 3) && plain(b, 'S', 1)) {
    const [one, two] = oxygens(a), out = [one, b, two, ...items.slice(2)];
    const read = new LabelBuilder(ext);
    read.seq(out);
    return !isH(c) && read.finish() && read.whole() ? out : null;
  }
  // (a whole sulfonic acid or ester, PhSO3H or PhSO3Me, has no bond for a structure: read as written, so it is
  // shown with one too many, not backwards as a chain S–O–O–O; PhCHSO3H is joined by its CH)
  if (ext && n > 3 && plain(items[n - 3], 'S', 1) && plain(items[n - 2], 'O', 3) && !items.some(isBond) && (plain(items[n - 1], 'H', 1) || terminal(items[n - 1]))) {
    // (ClCH2CH2SO3H read as written would have a Cl with two bonds: read from its other end, flagged for its O)
    const inside = joinedInside(items, ext, readBackwards(items, ext)), read = new LabelBuilder(ext);
    if (!inside) read.seq(items);
    return inside ?? (read.finish() && read.overValent().length ? items : null);
  }
  if (items.length !== 3 || !plain(b, 'S', 1) || !plain(c, 'O', 3)) return null;
  const alkali = ext === 1 && 'tok' in a && ALKALI.has(a.tok.text) && plain(a, a.tok.text, 1);
  if (!plain(a, 'H', 1) && !alkali) return null;
  const [one, two] = oxygens(c);
  return [b, two, one, a];
}

/**
 * A perhalogenated group written first with more after it (C2F5CH2, C3F7CH2, CF3CF2, CF3CH2): joined by the end
 * after it, which the group is on, as CH2C2F5 and CF2CF3 are. Null for any other label, and where that end has no
 * bond for the structure.
 */
function perhaloFirst(items: Item[], ext: number): Item[] | null {
  const [c, x] = items;
  if (ext !== 1 || items.length < 3 || items.some(isBond) || !c || !x || !('tok' in c) || !('tok' in x) || c.tok.kind !== 'el' || c.tok.text !== 'C' || c.tok.charge || c.tok.mass
    || x.tok.kind !== 'el' || isH(x) || !oneBond(elementNumber(x.tok.text) ?? 0) || x.tok.charge || x.tok.count !== 2 * Math.max(1, c.tok.count) + 1) return null;
  const rest = items.slice(2), last = rest[rest.length - 1];
  // (or an ether's or thioether's O or S alone, CF3O, C2F5O and CF3S: as OCF3, OC2F5 and SCF3 are)
  if (rest.length === 1 && 'tok' in last && last.tok.kind === 'el' && ['O', 'S', 'Se'].includes(last.tok.text) && last.tok.count <= 1 && !last.tok.charge && !last.tok.mass) return [last, c, x];
  // (what is after it starts with a phenylene, or a C written with its own hydrogens or halogens, CH2 or CF2; the rest, C2F5CO, are read well already)
  const own = rest[1], withOwn = 'tok' in rest[0] && rest[0].tok.kind === 'el' && rest[0].tok.text === 'C' && !!own && 'tok' in own && own.tok.kind === 'el' && oneBond(elementNumber(own.tok.text) ?? 0);
  if (!(withOwn || isPhenylene(rest[0])) || !('tok' in last) || !(last.tok.kind === 'el' || isPhenylene(last))) return null;
  const on = acylBefore(rest);
  if (!on) return null;
  const out: Item[] = [...on, { group: [c, x], count: 1, charge: '', hang: true }];
  const b = new LabelBuilder(ext);
  b.seq(out);
  return b.finish() && b.whole() && !b.joinsLike() ? out : null;
}

/** What an acyloxy group written first is on, besides a carbon: silicon, phosphorus, sulfur and their like, and a metal. */
const ACYLOXY_ON = new Set(['B', 'Si', 'Ge', 'Sn', 'P', 'As', 'S', 'Se', 'Te']);

/**
 * An acyloxy group written first on a silicon, phosphorus, sulfur or metal (MeCO2SiMe2, PhCO2PPh2,
 * AcOSiMe2, MeCO2Pd): joined by that atom, the acyloxy on it by its O, not read backwards with the
 * oxygens as that atom's oxo (MeCO2S as an ethyl sulfone). 'unread' for one that can't be whole so,
 * null for any other label.
 */
function acyloxyFirst(items: Item[], ext: number): Item[] | 'unread' | null {
  if (ext < 1 || items.some(isBond)) return null;
  const el = (it: Item | undefined, sym: string, count = 1): boolean => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  // (a nitrile or an azide first, NCCH2CO2SiMe2 or N3CH2CO2SiMe2, is that group, with no bond for the structure; NCO2SiMe2 is a carbamate's N)
  const end = el(items[0], 'N') && el(items[1], 'C') && onCarbon(items[2]) ? 2 : el(items[0], 'N', 3) && onCarbon(items[1]) ? 1 : 0;
  if (end) items = [{ tok: { kind: 'nick', text: end === 2 ? 'CN' : 'N3', count: 1, charge: '' } }, ...items.slice(end)];
  const k = items.findIndex((it, i) => i > 0 && 'tok' in it && it.tok.kind === 'el' && it.tok.count <= 1 && (ACYLOXY_ON.has(it.tok.text) || isMetal(elementNumber(it.tok.text) ?? 0)));
  const rest = items.slice(k + 1), oxo = rest.length === 1 && el(rest[0], 'O');
  // (on a metal, its ligands too, MeCO2Pd(PPh3)2)
  const onMetal = k > 0 && !ACYLOXY_ON.has((items[k] as { tok: Token }).tok.text);
  if (k < 2 || (!oxo && !rest.every((it) => isH(it) || terminal(it) || (onMetal && ('group' in it || ('tok' in it && it.tok.kind === 'nick')))))) return null;
  // (RCO2, RCOO, or an acyl's own name and an O: AcO, BzO)
  const n = el(items[k - 1], 'O', 2) && el(items[k - 2], 'C') ? 2 : el(items[k - 1], 'O') && el(items[k - 2], 'O') && el(items[k - 3], 'C') ? 3 : 0;
  const lead = items[0], named = k === 2 && el(items[1], 'O') && 'tok' in lead && lead.tok.kind === 'nick' && ['Ac', 'Bz', 'Piv'].includes(lead.tok.text) && lead.tok.count <= 1;
  const before = n ? items.slice(0, k - n) : [];
  // (what is before the C is a group with one bond, joined by its end: Me, CF3, PhCH2, MeO, or a formyl's H)
  const formyl = before.length === 1 && isH(before[0]) && 'tok' in before[0] && before[0].tok.count <= 1;
  const one = new LabelBuilder(0), whole = new LabelBuilder(ext);
  // (F3C or F3CCH2 has one bond, though its F3 is written first)
  const f3 = before.length > 1 && 'tok' in before[0] && ['F', 'Cl', 'Br', 'I'].some((x) => el(before[0], x, 3)) && el(before[1], 'C');
  one.seq(f3 ? before.slice(2) : before);
  const read = !named && !formyl ? acylBefore(before) : null;
  // (halogens or an oxygen written first, F2CH, Cl2CH or Cl3CCH2O, make a chain of their own read as
  // written: counted on the reading from the end that joins instead, where they are on their atom)
  const from = new LabelBuilder(0);
  if (read) from.seq(read);
  const joins = !!read && !!from.finish() && from.g.atoms.reduce((t, _, i) => t + from.open(i), 0) === 1;
  const r = read && ((f3 && before.length === 2) || one.g.atoms.reduce((t, _, i) => t + one.open(i), 0) === (f3 ? 2 : 1) || joins) ? read : null;
  if (!named && !formyl && !r) return null;
  // (one that reads whole as written, CH2OCO2SiMe3, is joined by its first atom; a nitro's N, NO2CH2CO2SiMe2, has no bond for that)
  const nitro = el(items[0], 'N') && el(items[1], 'O', 2);
  whole.seq(items);
  if (!formyl && !nitro && !f3 && whole.finish() && whole.whole() && !whole.overValent().length) return null;
  // (MeCO2PO, whose P would have an oxygen and no more; a metal's, MeCO2ZnO, is a link)
  const on = (items[k] as { tok: Token }).tok.text;
  if (oxo) return ACYLOXY_ON.has(on) && !(ext === 2 && named && (on === 'P' || on === 'As')) ? 'unread' : null;
  const o: Item = { tok: { kind: 'el', text: 'O', count: 1, charge: '' } };
  const acyl: Item[] = named ? [items[1], lead] : [o, items[k - n], { group: [{ ...o }], count: 1, charge: '' }, ...(r ?? before)];
  const out: Item[] = [...items.slice(k), { group: acyl, count: 1, charge: '', hang: true }];
  const b = new LabelBuilder(ext);
  b.seq(out);
  const g = b.finish();
  if (!g || !b.whole() || b.overValent().length) return 'unread';
  // (a P with four bonds, or five by one bond of the label's, or an S with three, MeCO2PPh2 on a carbon, would have a hydrogen the text doesn't write or none for the bond)
  const z = g.atoms[0].z, used = ext + g.bonds.reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), 0) + (g.atoms[0].hCount ?? 0);
  return ([15, 33].includes(z) && used > 3 && !(ext === 2 && used === 5)) || ([16, 34, 52].includes(z) && used > 2 && used % 2 === 1) ? 'unread' : out;
}

/**
 * An ester written with its acyl first and joined by the end after its O (MeCO2CH2, PhCO2CH2,
 * MeCOOCH2CH2: acetoxymethyl, benzoyloxymethyl, 2-acetoxyethyl), read from that end: CH2–O–C(=O)Me,
 * as AcOCH2 is, not a peroxide CH2–O–O–C. Only when it can't be joined by its first atom as written
 * and reads whole so; null for anything else.
 */
function esterJoinedLast(items: Item[], ext: number): Item[] | null {
  if (ext < 1 || items.some(isBond)) return null;
  const el = (it: Item | undefined, sym: string, count: number): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && it.tok.count === count && !it.tok.charge && !it.tok.mass;
  const bareC = (it: Item | undefined) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === 'C' && it.tok.count <= 1 && !it.tok.charge && !it.tok.mass;
  // (the C and its two O, CO2 or COO; the first such C, with something written before it and after its O)
  let i = -1, n = 0;
  for (let k = 1; k < items.length - 1 && i < 0; k++) {
    if (!bareC(items[k])) continue;
    if (el(items[k + 1], 'O', 2) && k + 2 < items.length) { i = k; n = 2; } else if (el(items[k + 1], 'O', 1) && el(items[k + 2], 'O', 1) && k + 3 < items.length) { i = k; n = 3; }
  }
  if (i < 0) return null;
  const before = items.slice(0, i), after = items.slice(i + n);
  // (what is after the O is a chain ending in the atom that joins: no group or halogen at that end)
  const last = after[after.length - 1];
  if (!before.length || !after.length || terminal(last) || isH(after[0]) || !after.some((x) => 'tok' in x && x.tok.kind === 'el' && !isH(x))) return null;
  // (an acyl, not a bare O, S or N before the C: OCO2CH2 isn't a carbonate with an OH the text
  // doesn't write, nor NCO2CH2 a carbamate's NH2)
  if (before.every((x) => isH(x) || ('tok' in x && x.tok.kind === 'el' && ['O', 'S', 'N'].includes(x.tok.text)))) return null;
  const fwd = new LabelBuilder(ext);
  fwd.seq(items);
  if (fwd.finish() && fwd.whole()) return null;
  const tail = acylBefore(after), acyl = acylBefore(before);
  if (!tail || !acyl) return null;
  const o: Item = { tok: { kind: 'el', text: 'O', count: 1, charge: '' } };
  // (the O put before the C is marked, −1 being no place in the text, so it is found again below)
  const joining: Item = { tok: { kind: 'el', text: 'O', count: 1, charge: '', at: -1 } };
  const out = [...tail, joining, items[i], o, ...acyl];
  const b = new LabelBuilder(ext);
  b.seq(out);
  const g = b.finish();
  if (!g || !b.whole()) return null;
  // (read as written: tail–O–C(=O)–acyl. A tail that can take the O as an oxo instead, the S of
  // MeCO2S or a C or a metal, would make another compound (a thioester S-oxide, a 1,2-dione): none)
  const ci = items[i];
  const c = 'tok' in ci && ci.tok.at !== undefined ? b.pos.get(ci.tok.at) : undefined;
  if (c === undefined || c < 0) return null;
  const deg = (x: number) => g.bonds.filter((e) => e.a === x || e.b === x).length;
  const at = g.bonds.filter((e) => e.a === c || e.b === c).map((e) => ({ to: e.a === c ? e.b : e.a, order: e.order }));
  const oxo = at.filter((x) => x.order === 2 && g.atoms[x.to].z === 8 && deg(x.to) === 1);
  // (the ether O is the one put before the C, never one of the acyl's own, the MeO of MeOCO2C)
  const o1 = b.pos.get(-1);
  const ether = at.find((x) => x.to === o1 && x.order === 1 && deg(x.to) === 2);
  if (at.length !== 3 || oxo.length !== 1 || !ether) return null;
  // (the ether O's other bond, to the tail, is single and the tail's atom has no oxo of its own)
  const other = (e: MiniBond, x: number) => (e.a === x ? e.b : e.a);
  const hasOxo = (x: number) => g.bonds.some((f) => (f.a === x || f.b === x) && f.order === 2 && g.atoms[other(f, x)].z === 8);
  const bridges = g.bonds.some((e) => (e.a === ether.to || e.b === ether.to) && other(e, ether.to) !== c && e.order === 1 && !hasOxo(other(e, ether.to)));
  return bridges ? [...tail, o, items[i], { ...o }, ...acyl] : null;
}

/** A carbon of a chain or ring after a nitrile or azide written first, the C of NCCH2 or N3CH2, the C6H4 of NCC6H4 or the bracket of NC(CH2)2. */
function onCarbon(it: Item | undefined): boolean {
  if (!it || isBond(it) || terminal(it)) return false;
  return 'group' in it ? onCarbon(it.group[0]) : /^C(?![a-z])/.test(it.tok.text) && !it.tok.charge;
}

/**
 * A label with a halide, aryl or alkoxide written before its metal and whole molecules as ligands after it
 * (ClPd(PPh3)2, PhPd(PPh3)2, MeOPd(PPh3)2, Cl2Ru(CO)3, ClAuPPh3): joined by the metal, not read backwards through a phosphine with
 * the others chained P–P. Null for one that reads whole from its first atom (CH2Pd(PPh3)2Cl), and any other label.
 */
function metalInside(items: Item[], ext: number): Item[] | null {
  const metal = (it: Item | undefined) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.count <= 1 && isMetal(elementNumber(it.tok.text) ?? 0);
  // (the last of two next to each other, Bu3SnPd(PPh3)2)
  const k = items.findIndex((it, i) => metal(it) && !metal(items[i + 1]));
  // (nor hydrogens and a halogen after it, Cp2ZrHCl: a hydride, not HCl; nor a carbonyl before one alone, COPdNEt3)
  if (k < 1 || (k < items.length - 1 && isH(items[k + 1]) && !items.slice(k).some((it) => 'group' in it))) return null;
  const builds = (its: Item[], n = ext) => { const b = new LabelBuilder(n); b.seq(its); return !!b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() ? b : null; };
  const el = (it: Item | undefined, sym: string, count = 1) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  const nick = (text: string): Item => ({ tok: { kind: 'nick', text, count: 1, charge: '' } });
  // (a nitrile, an azide or a nitro group first is that group, with no bond for the structure: NCPd(PPh3)2, N3Pd(PPh3)2, O2NC6H4Pd(PPh3)2)
  const written = items.slice(0, k), rest = items.slice(k + 1), n = written.length;
  // (NCSPd is a thiocyanate on its S, SCNPd one on its N)
  const pseudo = n === 3 && el(written[1], 'C') && el(written[2], 'N') ? (el(written[0], 'O') ? 'NCO' : el(written[0], 'S') ? 'NCS' : '') : '';
  const end = pseudo || (n === 2 || (n === 3 && (el(written[2], 'S') || el(written[2], 'O'))) || onCarbon(written[2])) && el(written[0], 'N') && el(written[1], 'C') ? pseudo || 'CN' : el(written[0], 'N', 3) ? 'N3'
    : (el(written[0], 'O', 2) && el(written[1], 'N')) || (el(written[0], 'N') && el(written[1], 'O', 2)) ? 'NO2' : '';
  // (an oxide written first with its double bond, O=Pd(PPh3)2, is on the metal)
  const bond = n === 2 ? written[1] : undefined, oxide = bond && isBond(bond) && bond.bond === 2 && ['O', 'S', 'Se'].some((sym) => el(written[0], sym));
  const lead: Item[] = end ? [nick(end), ...written.slice(pseudo ? 3 : end === 'N3' ? 1 : 2)] : oxide ? [{ group: [written[0]], count: 1, charge: '', order: 2 }] : written, bare = !!oxide || lead.every((it) => terminal(it));
  // (a halogen or an abbreviation first has no bond left for the structure, whatever valences a halogen can have; a
  // sulfonate is on the metal by its O, MeSO3Pd(PPh3)2, and a formyl by its C, OCHPd(PPh3)2 and CHOPd(PPh3)2 as HC(O)Pd(PPh3)2)
  const formyl = n === 3 && ['C', 'H', 'O'].every((sym) => written.some((it) => el(it, sym)));
  // (with one of these first, the metal needs no ligand of its own: NCPdCl, NCCH2ZnBr, OCHPd; any other label with the metal last or halogens alone after it reads from its metal already)
  const alone = (!!end || formyl) && rest.every((it) => 'tok' in it && it.tok.kind === 'el' && oneBond(elementNumber(it.tok.text) ?? 0) && !isH(it));
  if (!rest.length && !alone) return null;
  if (!end && !formyl && !(oxide && ext) && !terminal(items[0]) && [ext, ...(ext > 1 ? [1] : [])].some((m) => { const b = builds(items, m); return !!b && !b.joinsLike(); })) return null;
  const [c, h, o] = ['C', 'H', 'O'].map((sym) => written.find((it) => el(it, sym)));
  const before = bare ? null : formyl && c && h && o ? [c, h, { group: [o], count: 1, charge: '' }] : sulfonateFirst(lead, 1) ?? acylBefore(lead);
  if ((!before && !bare) || (!ext && n === 2 && el(written[0], 'C') && el(written[1], 'O'))) return null;
  const on: Item[] = [items[k], ...(before ? [{ group: before, count: 1, charge: '', hang: true }] : lead)];
  // (alkoxides or thiolates counted without brackets, CpTiOiPr3 and Cp2TiOMe2: not an ether)
  const m = items[k], counted = bare && !end && 'tok' in m && rest.length === 2 ? countedLigand([m, ...lead, ...rest], 1 + lead.length, m.tok.text, ext) : null;
  if (counted && 'group' in counted && (counted.count > 1 || plainItem(rest[0], 'S', 1))) return [m, ...lead, counted];
  // (one ligand with no brackets around it too, ClAuPPh3 or ClAuP(OMe)3)
  const donor = ['P', 'As', 'Sb', 'S', 'Se', 'N'].some((sym) => el(rest[0], sym));
  let grouped = rest.some((it) => 'group' in it);
  if (!alone && (!grouped || donor) && !(rest.length === 2 && el(rest[0], 'C') && el(rest[1], 'O'))) {
    const one = new LabelBuilder(0);
    one.seq(rest);
    const whole = !terminal(rest[0]) && !!one.finish() && one.isFull();
    if (!whole && !grouped) return null;
    if (whole) grouped = false;
  }
  const ligands: Item[] = grouped || alone ? rest : [{ group: rest, count: 1, charge: '' }];
  const acyloxy = ligands === rest && ext ? null : acyloxyFirst([...lead, items[k], ...ligands], ext || 1);
  if (acyloxy) return acyloxy === 'unread' ? null : acyloxy;
  const out = [...on, ...ligands];
  // (one bond too many for the metal, NCCH2ZnBr on a carbon, is flagged on the metal, as MeZnBr's is)
  if (alone) { const b = new LabelBuilder(ext); b.seq(out); return b.finish() && !b.shortOfHydrogens() ? out : null; }
  const b = builds(out);
  return b?.hasLigands() && !b.joinsLike() ? out : null;
}

/**
 * A label joined to a structure whose groups are written first with a double or triple bond after their atom, or in brackets by their last atom:
 * Me2C=CH and (Me2N)2C=N from the atom written last, (EtO)2P=O from the P, which has room for the bond. One with no room for it anywhere, Me2C=O or
 * (Me2N)3P, is that whole molecule (`full`), and a bond to it is one too many. Null for any other label.
 */
function groupsFirst(items: Item[], ext: number, link: boolean): { items: Item[]; full: boolean } | null {
  const inBrackets = !isBond(items[0]) && 'group' in items[0] && !!items[0].hang, bonds = items.some(isBond);
  // (Ph3P, Me2SO or (MeO)2CO on one bond too, with no charge that makes it an ion: between two atoms, Me2CO is a link)
  const plain = !inBrackets && !bonds;
  if (plain && (ext !== 1 || link || isH(items[0]) || items.some((it) => 'tok' in it && it.tok.kind === 'el' && (!!it.tok.charge || isMetal(elementNumber(it.tok.text) ?? 0))))) return null;
  const out = leadingGroupsFirst(items);
  if (!out) return null;
  const reads = (its: Item[], m: number): boolean => {
    const b = new LabelBuilder(m), g = (b.seq(its), b.finish());
    if (!g || !b.whole() || b.overValent().length || b.shortOfHydrogens()) return false;
    if (!m) return !plain || !b.fillsAny();
    const used = g.bonds.reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), m), z = g.atoms[0].z;
    // (nor one with an atom that would take a hydrogen no one wrote, the P of (Me2N)3P, or a sulfide's or thioxo's S with four bonds, Ph3P=S)
    return !b.fillsAny() && !((z === 16 || z === 34) && used === 4);
  };
  const atom = items.indexOf(out[0]), rest = items.slice(atom + 1);
  if (!bonds) {
    // (one that goes on past that atom, (Me3Si)2NCH2, is read as any chain)
    // (with an O after it as its oxo, (Me2N)3PO and (Me2N)2CO)
    const oxo = rest.length === 1 && ['O', 'S', 'Se'].some((x) => plainItem(rest[0], x, 1));
    const whole: Item[] = oxo ? [out[0], { group: rest, count: 1, charge: '', order: 2 }, ...out.slice(1, atom + 1)] : out;
    return (oxo || rest.every(isH)) && !reads(whole, ext) && reads(whole, 0) ? { items: whole, full: true } : null;
  }
  if (reads(out, ext)) return { items: out, full: false };
  // (each atom after it with the bond before it and what is on it, to write them from the last)
  const units: { bond: Item | null; own: Item[] }[] = [{ bond: null, own: [items[atom]] }];
  let bond: Item | null = null, chain = true;
  for (const it of rest) {
    if (isBond(it)) { bond = it; continue; }
    const last = units[units.length - 1], bare = !bond && units.length > 1 && last.own.length === 1;
    // (the O of an acyl or a sulfonyl, CHCO, CHCONH, CHCO2 and CHSO2, is double-bonded to the C or S before it)
    const oxo = bare && ((plainItem(last.own[0], 'C', 1) && (plainItem(it, 'O', 1) || plainItem(it, 'S', 1))) || (plainItem(last.own[0], 'S', 1) && plainItem(it, 'O', 1)));
    const two = bare && plainItem(it, 'O', 2) && (plainItem(last.own[0], 'C', 1) || plainItem(last.own[0], 'S', 1));
    const one: Item = two && 'tok' in it ? { ...it, tok: { ...it.tok, count: 1 } } : it;
    if (oxo || two) last.own.push({ group: [one], count: 1, charge: '', order: 2 });
    if (two) { if (plainItem(last.own[0], 'S', 1)) last.own.push({ group: [one], count: 1, charge: '', order: 2 }); else units.push({ bond: null, own: [one] }); }
    if (oxo || two) continue;
    if (!bond && (isH(it) || terminal(it) || !('tok' in it))) last.own.push(it);
    else if ('tok' in it && it.tok.kind === 'el' && it.tok.count <= 1) { units.push({ bond, own: [it] }); bond = null; }
    else chain = false;
  }
  if (chain && !bond) {
    // (or from the atom before a last =O, =S or =N that has no room for the bond: Me2NC=O and Me2NC=NPh by their C)
    const end = units[units.length - 1], order = end.bond && isBond(end.bond) ? end.bond.bond : 0;
    for (const by of units.length > 2 && order > 1 ? [0, 1] : [0]) {
      const back = (by ? units.slice(0, -1) : units).reverse().flatMap((u, i) => [...u.own, ...(!i && by ? [{ group: end.own, count: 1, charge: '', order } as Item] : []), ...(u.bond ? [u.bond] : [])]);
      if (!by) units.reverse();
      pushAll(back, out.slice(1, atom + 1));
      if (reads(back, ext)) return { items: back, full: false };
    }
  }
  return { items: out, full: true };
}

/**
 * A label joined to a structure that is written from its far end with a double or triple bond in it, PhCH=CH, EtO2CC≡C, HC≡C,
 * PhCH=N or MeCH=CHCO: joined by the atom written last, as CH=CHPh and C≡CCO2Et are by their first. Null where it reads whole
 * from the atom it is read from already (`read`; `bonds`: those the label has), where it can't be read whole from the end either, and with no bond written in it.
 */
function chainFirst(items: Item[], read: Item[], ext: number, bonds: number): Item[] | null {
  if (!ext || !items.some(isBond)) return null;
  const whole = (its: Item[]) => { const b = new LabelBuilder(ext); b.seq(its); return !!b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.fillsAny() && !b.joinsLike(); };
  // (S=Pd(PPh3)2 and Se=Pd(PPh3)2 on two bonds too, whose S or Se has room for them: on the metal, as O=Pd(PPh3)2)
  const [first, second, third] = items, sulfide = (plainItem(first, 'S', 1) || plainItem(first, 'Se', 1)) && isBond(second) && second.bond === 2 && !!third && !isBond(third) && 'tok' in third && third.tok.kind === 'el' && isMetal(elementNumber(third.tok.text) ?? 0);
  if (!sulfide && whole(read)) return null;
  // (on a metal with its ligands after it, PhC≡CPd(PPh3)2: joined by the metal, not through a phosphine with the other on its P)
  const onMetal = metalInside(items, bonds);
  if (onMetal) return onMetal;
  if (sulfide && whole(read)) return null;
  // (HC≡CPd(PPh3)2 on its own reads so as it is written)
  if (!bonds) { const b = new LabelBuilder(0); b.seq(items); if (b.finish() && b.hasLigands() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.joinsLike()) return null; }
  let before: Item[] | null = null, order = 0, own: Item[] = [], parts = 0;
  // (what is before each bond sign is a group on the part after it)
  const joined = () => { const back = acylBefore(own); return back && (before ? [...back, { group: before, count: 1, charge: '', order } as Item] : back); };
  for (const it of items) {
    if (!isBond(it)) { own.push(it); continue; }
    before = joined();
    if (!before || ++parts > 20) return null;
    order = it.bond;
    own = [];
  }
  const out = joined();
  // (with two bonds, only a carbon's, HOCH2CH=C: O=SMe2 is a whole molecule)
  return out && (ext === 1 || plainItem(out[0], 'C', 1)) && whole(out) ? out : null;
}

/** Whether a label with a = or ≡ in it is a group joined by the atom written last (chainFirst), EtO2CCH=CH, not a whole molecule, EtO2CCH=CH2. */
function endsOpen(label: string): boolean {
  const items = /[=≡]/.test(label) ? joinedByLast(groupItems(formulaGroups(tokenize(label)))) : null;
  return !!items && chainFirst(items, items, 1, 0) !== null;
}

/** Whether a label with its groups first and a = or ≡ after their atom has no lone pair for a metal: on any double bond, and on a single one where its own atoms are short of a bond, Ph2C=N or Me2NC=O. */
export function noPairWithBond(label: string, order: number): boolean {
  if (!/[=≡]/.test(label) || NICKNAMES[label] || label.length > MAX_LABEL_TEXT) return false;
  // (PhCH=C on a double bond is a vinylidene, joined by its last C, not by its ring)
  if (order > 1 && /[=≡]C$/.test(label)) return true;
  try {
    const items = joinedByLast(groupItems(formulaGroups(tokenize(label)))), out = items?.some(isBond) ? leadingGroupsFirst(items) : null;
    if (!out) return false;
    const b = new LabelBuilder(0);
    b.seq(out);
    return order > 1 || !b.finish() || b.shortOfHydrogens() || b.fillsAny();
  } catch (e) {
    // (a label of thousands of atoms, Me2001C=O, is not read)
    if (!(e instanceof TooBig)) throw e;
    return false;
  }
}

/**
 * A label with a nitrile, azide, nitro, isocyanate or isothiocyanate written first and a group with no bond left after it:
 * NCCH2CO2Me, N3SiMe3, NCNMe2, O2NC6H4Br, NO2CH3, SCNPh. It is that whole molecule, not a chain through the N and C with
 * hydrogens the text doesn't write; `full` is true, and a bond to it is one too many. One whose last atom has room for
 * the bond is joined by that atom, NCCH2SiMe2 by its Si. Null for any other label: one that starts with an amide's N
 * (NCOMe, NCSMe) or an amine's (NCH2CO2H), one a carbon joins (NCCH2), and with a bond sign, charge or mass number in
 * its first group. `countedEnd`: its last O or S in brackets has a count, NO2CH2CH2(S)2, and is read as it is written.
 */
function multipleBondFirst(items: Item[], ext: number, countedEnd = false): { items: Item[]; full: boolean } | null {
  const el = (it: Item | undefined, sym: string, count = 1) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  const cn = el(items[0], 'N') && el(items[1], 'C'), cyanate = el(items[1], 'C') && el(items[2], 'N') && (el(items[0], 'O') || el(items[0], 'S'));
  const [text, n] = cyanate ? [el(items[0], 'O') ? 'NCO' : 'NCS', 3] : cn ? ['CN', 2] : el(items[0], 'N', 3) ? ['N3', 1] : (el(items[0], 'O', 2) && el(items[1], 'N')) || (el(items[0], 'N') && el(items[1], 'O', 2) && items[2] && !isH(items[2])) ? ['NO2', 2] : ['', 0];
  const rest = items.slice(n), next = rest[0];
  if (!n || !next || isBond(next)) return null;
  const aryl = (it: Item) => 'tok' in it && it.tok.kind === 'nick' && /^(?:Ar|Het|HetAr)$/.test(it.tok.text) && NICKNAMES[it.tok.text] === '*' && it.tok.count <= 1;
  // (one that ends in an oxo in brackets, NCCH2S(O) or NCCH2P(O), is read by it: joinedInside; but for an aryl group's, O2NArC(O), and for NO2 written so, which that takes for an amine's N)
  const last = items[items.length - 1];
  if (!(aryl(next) && (rest.length === 2 || (rest.length === 3 && (el(rest[1], 'C') || el(rest[1], 'S') || (!ext && ['P', 'N', 'B', 'As'].some((sym) => el(rest[1], sym))))))) && !('tok' in last) && 'group' in last && last.group.length === 1 && (el(last.group[0], 'O') || el(last.group[0], 'S')) && items.length > n + 1 && !countedEnd) return text !== 'NO2' || !el(items[0], 'N') || last.order ? null : last.count > 1 ? multipleBondFirst(items, ext, true) : multipleBondFirst([...items.slice(0, -1), last.charge && 'tok' in last.group[0] ? { ...last.group[0], tok: { ...last.group[0].tok, charge: last.charge } } : last.group[0]], ext);
  // (a nitrile's C is on a carbon, a silicon and its like, a nitrogen, a phosphorus or a halogen: not on the hydrogens or groups of an amine's own carbon)
  // (nor a group that starts with a carbon, a silicon or a sulfonyl's sulfur, NCPh, NCTMS or NCTs, but the N-acyl NCOMe)
  const group = rest.length === 1 && 'tok' in next && next.tok.kind === 'nick' && next.tok.count <= 1 && !next.tok.charge ? NICKNAMES[next.tok.text] : undefined;
  if (cn && !aryl(next) && !(group && /^(?:C(?!l)|c|\[Si\]|S\(|\*$)/.test(group)) && !onCarbon(next) && !('tok' in next && next.tok.kind === 'el' && next.tok.count <= 1 && ['Si', 'Ge', 'Sn', 'N', 'P', 'As', 'F', 'Cl', 'Br', 'I'].includes(next.tok.text))) return null;
  const at = 'tok' in items[0] ? items[0].tok.at : undefined;
  const nick: Item = { tok: { kind: 'nick', text, count: 1, charge: '', ...(at !== undefined ? { at } : {}) } };
  const reads = readsWhole;
  if (aryl(next)) return arylFirst(nick, next, rest.slice(1), ext);
  const whole = [nick, ...rest];
  // (one with a group of any kind, O2NAr, has room there for the bond)
  const generic = () => { const b = new LabelBuilder(0); b.seq(whole); return b.g.atoms.some((x) => x.dummy); };
  if (reads(whole, 0) && !(ext && generic())) return { items: whole, full: true };
  // (a salt, NCCH2CO2Na or NCCH(Na)CO2Et: what it is of the acid, with the alkali metal where the hydrogen is)
  const acid = asAcid(whole);
  if (acid && reads(acid, 0)) return { items: whole, full: true };
  if (!ext) return null;
  for (let k = items.length - 1; k >= n; k--) {
    const it = items[k];
    // (an acetate's end, NO2CH2CO2, is joined by its O)
    if (k === items.length - 1 && ext === 1 && (el(it, 'O', 2) || el(it, 'O')) && k > n) {
      const acyl = carboxylateFirst([nick, ...rest], ext, true);
      if (acyl && acyl !== 'unread' && reads(acyl, ext)) return { items: acyl, full: false };
    }
    if (isH(it) || terminal(it) || (k > n && (((el(it, 'O') || el(it, 'S')) && el(items[k - 1], 'C')) || ((el(it, 'O') || el(it, 'O', 2)) && el(items[k - 1], 'S'))))) continue; // (the =O of an acyl or a sulfonyl, NCCH2CO: joined by its C)
    // (a double bond before it, NCCH=CH, is the one to what is before)
    const sign = items[k - 1], order = k > n + 1 && isBond(sign) ? sign.bond : 1;
    const before = k === n ? [nick] : acylBefore([nick, ...items.slice(n, order > 1 ? k - 1 : k)]);
    const out: Item[] | null = before && [it, ...items.slice(k + 1), { group: before, count: 1, charge: '', hang: true, ...(order > 1 ? { order } : {}) }];
    return out && reads(out, ext) ? { items: out, full: false } : null;
  }
  return null;
}

/** Items that start with a nitro group's NO2 on a carbon and end in a double bond in brackets, C(=O) or C(=NH), with it written O2N, which the readings of a chain's inner atom know; any others as they are. */
function nitroFromOxygen(items: Item[]): Item[] {
  const [n, o, next] = items, last = items[items.length - 1];
  if (!last || isBond(last) || !('group' in last) || !last.order) return items;
  if (!n || !o || !next || isBond(next) || isBond(n) || isBond(o) || !('tok' in n) || !('tok' in o) || !onCarbon(next)) return items;
  const plain = (t: Token, sym: string, count: number) => t.kind === 'el' && t.text === sym && Math.max(1, t.count) === count && !t.charge && !t.mass;
  return plain(n.tok, 'N', 1) && plain(o.tok, 'O', 2) ? [o, n, ...items.slice(2)] : items;
}

const readsWhole = (its: Item[], m: number): boolean => { const b = new LabelBuilder(m); b.seq(its); return !!b.finish() && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.joinsLike() && b.isSaturated(); };

/**
 * An aryl group of no kind with a nitrile, azide or nitro group written before it and `tail` after it, read as the aryl group with
 * that on it: O2NArO as ArO, joined by its O. Where the tail has no room for the bond, NCAr, O2NArBr and NCArZnCl, it is joined by the aryl group.
 */
function arylFirst(nick: Item, ar: Item, tail: Item[], ext: number): { items: Item[]; full: boolean } {
  const ring: Item = { tok: { ...(nick as { tok: Token }).tok, text: arylWith((nick as { tok: Token }).tok.text, (ar as { tok: Token }).tok.text) } }, whole = [ring, ...tail];
  if (!ext || !tail.length) return { items: whole, full: false };
  if (tail.some((it) => 'tok' in it && it.tok.kind === 'el' && isMetal(elementNumber(it.tok.text) ?? 0)) || (tail.length > 1 && 'tok' in tail[0] && tail[0].tok.kind === 'el' && tail[0].tok.text === 'I' && hypervalentLigands(tail.slice(1), 1)) || readsWhole(whole, 0)) return { items: [ar, { group: [nick], count: 1, charge: '', hang: true }, { group: tail, count: 1, charge: '', hang: true }], full: false };
  const back = reversedItems(whole, ext);
  return { items: back && back !== 'unread' ? back : whole, full: false };
}

/**
 * The ring of a morpholine, piperazine or piperidine written with its bond last, O(CH2CH2)2N, MeN(CH2CH2)2N, CH2(CH2CH2)2N or O(CH2CH2)2NCH2CH2O, from
 * that end: N(CH2CH2)2O (LabelBuilder.ringOfTwo). Any other label as it is.
 */
function ringBackwards(label: Item[], ext: number): Item[] {
  let items = label;
  const at = items.findIndex((it) => !isBond(it) && 'group' in it && it.count === 2 && it.group.map(itemText).join('') === 'CH2CH2');
  // (the NCO of a morpholine's carbonyl is no isocyanate)
  if (at > 0 && items.length === at + 2 && itemText(items[at + 1]) === 'NCO') items = [...items.slice(0, at + 1), ...groupItems([...tokenize('N'), ...tokenize('C'), ...tokenize('O')])!];
  const n = items[at + 1];
  if (at < 1 || !n || itemText(n) !== 'N') return label;
  // (the ring's other atom, with what is on it written before it: O, S, MeN, CH3N, CH2, H2C, HOCH)
  const texts = items.slice(0, at).map(itemText), last = texts[at - 1];
  const x = /^(?:H2C|CH2)$/.test(texts.join('')) ? (last === 'C' ? [items[1], items[0]] : items.slice(0, at)) : last === 'H' && texts[at - 2] === 'C' && at > 2 ? items.slice(at - 2, at) : at === 1 ? (last === 'O' || last === 'S' ? [items[0]] : null) : last === 'N' ? [items[at - 1]] : null;
  if (!x) return label;
  const on = items.slice(0, at - x.length), [one] = on;
  if (on.some(isBond) || (on.length === 1 && !isBond(one) && ('tok' in one ? (!isH(one) && one.tok.kind === 'el' && !HALIDES.has(elementNumber(one.tok.text) ?? 0)) || one.tok.count > 1 : one.count > 1))) return label;
  // (read back from the N to the bond: a chain of CH2, and at its end an acyl, a sulfonyl, an O, an S or an NH)
  const chain = /^((?:CH2)*|\(CH2\)[2-9])(|CO|C\(O\)|SO2|S\(O\)2|O|S|NH)$/.exec(items.slice(at + 2).map(itemText).join(''));
  if (!chain) return label;
  const ends = chain[2] ? items.length - ({ CO: 2, 'C(O)': 2, SO2: 2, 'S(O)2': 2, NH: 2 }[chain[2]] ?? 1) : items.length;
  const back: Item[] = [...items.slice(ends), ...items.slice(at + 2, ends), n, items[at], ...x, ...(on.length > 1 ? [{ group: on, count: 1, charge: '', rev: true }] : on.map((it): Item => ('group' in it ? { ...it, rev: true } : it)))];
  // (what is on it may not be a group: that label is read as it was)
  const b = new LabelBuilder(ext);
  b.seq(back);
  return b.finish() && b.whole() && !b.overValent().length && !b.fillsAny() ? back : label;
}

/**
 * A formula with an N2 written on a carbon, as the diazo compound it stands for: CH2N2, EtO2CCHN2, N2CHCO2Et, COCHN2, C(N2)CO2Et.
 * Read as a chain it would be a hydrazine, with hydrogens the text doesn't write. Its carbon has two hydrogens at most; an N2 with
 * its own hydrogens, CH2N2H3, is left, and so is one before an oxygen or another element, a molecular formula such as CH2N2O.
 * Between two groups it is an azo group. `inside`: what is written after another N2 of the label, joined to that.
 */
function diazoItems(items: Item[], ext = 0, inside = false): Item[] {
  const el = (it: Item | undefined, sym: string, count = 1) => !!it && 'tok' in it && it.tok.kind === 'el' && it.tok.text === sym && Math.max(1, it.tok.count) === count && !it.tok.charge && !it.tok.mass;
  const n2 = (it: Item | undefined) => el(it, 'N', 2) || (!!it && 'group' in it && it.count === 1 && !it.charge && it.group.length < 3 && (it.group.length === 1 || (isBond(it.group[0]) && it.group[0].bond === 2)) && el(it.group[it.group.length - 1], 'N', 2));
  const double = (it: Item | undefined) => !!it && isBond(it) && it.bond === 2;
  const hydrogens = (it: Item | undefined) => (it && isH(it) && 'tok' in it ? Math.max(1, it.tok.count) : 0);
  const group: Item = { group: [{ tok: { kind: 'nick', text: DIAZO_GROUP, count: 1, charge: '' } }], count: 1, charge: '', hang: true, order: 2 };
  const k = items.findIndex(n2);
  // (its hydrogen written after an N2 in brackets, PhC(N2)H: before it, as in PhCHN2)
  if (k > 0 && el(items[k - 1], 'C') && 'group' in items[k] && el(items[k + 1], 'H')) return diazoItems([...items.slice(0, k), items[k + 1], items[k], ...items.slice(k + 2)], ext, inside);
  // (nor in a metal's label, whose N2 is a ligand, and calcium cyanamide, CaCN2)
  // (but for the alkali metal of a salt, N2CHCO2Na)
  if (k < 0 || items.some((it, i) => 'tok' in it && it.tok.kind === 'el' && isMetal(elementNumber(it.tok.text) ?? 0) && !(ALKALI.has(it.tok.text) && (i > k + 1 || (i === k + 1 && 'group' in items[k]))) && !(it.tok.text === 'Sn' && ((i === k + 1 && k > 0 && items.length > i + 1) || (i > 0 && i < k && el(items[i + 1], 'C')) || (k === 0 && i > 1 && (el(items[i - 1], 'C') || (isH(items[i - 1]) && el(items[i - 2], 'C')))))))) return items;
  // (its nitro groups are each one group, O2NCN2NO2 and O2NCN2CNO2, not an N with a peroxide)
  const nitro = items.findIndex((it, i) => (!ext && el(it, 'O', 2) && el(items[i + 1], 'N') && i === 0 && el(items[2], 'C')) || (el(it, 'N') && el(items[i + 1], 'O', 2) && i === items.length - 2 && i > 0));
  if (nitro >= 0) {
    const [first] = items.slice(nitro), group: Item = { tok: { kind: 'nick', text: 'NO2', count: 1, charge: '', at: 'tok' in first ? first.tok.at : undefined } };
    const read = diazoItems([...items.slice(0, nitro), group, ...items.slice(nitro + 2)], ext, inside);
    if (read.some((it) => 'group' in it && it.order === 2)) return read;
  }
  // (what is after it may have one of its own, N2CHCOCHN2; a label has at most a few)
  if (!inside && items.length > 100 && items.filter(n2).length > 20) return items;
  const more = (its: Item[]): Item[] => (its.some(n2) && its.length < items.length ? diazoItems(its, 1, true) : its);
  // (a double-bonded O, S or NH in brackets as well: N2HC(S)NH2 is a thiosemicarbazide's part)
  const oxygen = (it: Item | undefined) => el(it, 'O') || el(it, 'O', 2) || (!!it && isBond(it)) || (!!it && 'group' in it && ((it.group.length === 1 && (el(it.group[0], 'O') || el(it.group[0], 'S') || el(it.group[0], 'Se'))) || (el(it.group[0], 'N') && (it.group.length === 1 || (it.group.length === 2 && isH(it.group[1]) && hydrogens(it.group[1]) === 1)))));
  // (beside a carbonyl's carbon it is an azo group: EtO2CN2CO2Et, and N2CONH2 on a bond, never a second double bond on that carbon)
  // (and so it is between any two groups, whose hydrogens the text would write on a hydrazine: PhN2Ph, CH3N2CH3, BocN2Boc)
  const n1 = (): Item => ({ tok: { kind: 'el', text: 'N', count: 1, charge: '' } });
  const azo = (): Item[] => {
    // (one in brackets is on the carbon before it, PhCOC(N2)Me)
    if ('group' in items[k]) return items;
    // (joined to a carbon, with its hydrogens, halogens or groups in brackets written after it, C2H5, CF3, C(Me)2 or C(O), or to one group)
    // (a silyl's silicon and a sulfonyl's sulfur as well)
    const carbon = (it: Item | undefined, i = -1) => !!it && 'tok' in it && it.tok.kind === 'el' && !it.tok.charge && (it.tok.text === 'C' || el(it, 'Si') || (el(it, 'S') && el(items[i + 1], 'O', 2)));
    const one = (it: Item | undefined) => !!it && !isBond(it) && !oxygen(it) && ('group' in it ? it.count === 1 && !it.charge : it.tok.kind !== 'el' && it.tok.count <= 1);
    const next = items[k + 1];
    let j = k - 1;
    while (j > 0 && !carbon(items[j], j) && (hydrogens(items[j]) || 'group' in items[j] || el(items[j], 'O') || el(items[j], 'O', 2) || isBond(items[j]) || terminal(items[j]))) j--; // bounded: j goes down to 0
    // (the CH2CH2 of PhN2(CH2)2N2Ph)
    const chain = (it: Item | undefined) => !!it && !isBond(it) && 'group' in it && !it.charge && el(it.group[0], 'C') && it.group.slice(1).every(isH);
    const before = k === 0 ? ext === 1 : (j < k && carbon(items[j], j)) || one(items[k - 1]) || (inside && k === 1 && chain(items[0])) || (k === 4 && double(items[1]) && el(items[0], 'N') && el(items[2], 'N') && chain(items[3]));
    // (a run of CH2 in brackets with more after it too, (CH2)3CH3)
    return before && (carbon(next, k + 1) || one(next) || (!!next && 'group' in next && !next.charge && !!items[k + 2] && carbon(next.group[0]))) ? [...items.slice(0, k), n1(), { bond: 2 }, n1(), ...more(items.slice(k + 1))] : items;
  };
  // (after an N2 that can only be the carbon's, in brackets, by a double bond, written first or on a carbon with no hydrogens, a silyl, phosphoryl, sulfonyl or halogen too: PhC(N2)SiMe3; not the thioamide of N2HCSNH2)
  // duplicate-ok: the elements a diazo carbon is written before, not the NMR readers' heteroatoms
  const hetero = (it: Item | undefined) => !!it && 'tok' in it && it.tok.kind === 'el' && !it.tok.charge && ['Si', 'Ge', 'Sn', 'B', 'P', 'S', 'Se', 'F', 'Cl', 'Br', 'I', 'Li', 'Na', 'K'].includes(it.tok.text);
  const goesOn = (it: Item | undefined) => !it || el(it, 'C') || (!isBond(it) && ('group' in it || it.tok.kind !== 'el'));
  /** The bonds a run of items makes to the carbon before it: one for each group, and those of the chain that ends it. */
  const bondsTo = (its: Item[]): number => {
    let sum = 0;
    for (const it of its) {
      if (n2(it)) return sum;
      if (isBond(it)) return sum + it.bond;
      if (!('group' in it) && !terminal(it)) return sum + 1;
      sum += 'tok' in it ? Math.max(1, it.tok.count) : it.count * (it.order ?? 1);
    }
    return sum;
  };
  // (written first: N2CHCO2Et, N2=CHCO2Et, N2C(CO2Me)2)
  if (k === 0) {
    // (and from the other end, N2HC)
    if (hydrogens(items[1]) && hydrogens(items[1]) < 3 && el(items[2], 'C') && (goesOn(items[3]) || (hetero(items[3]) && (!el(items[3], 'S') || el(items[4], 'O', 2)))) && !oxygen(items[3])) return [items[2], items[1], group, ...more(items.slice(3))];
    const c = double(items[1]) ? 2 : 1, h = hydrogens(items[c + 1]);
    // (a carbon with its two hydrogens, or one and two groups, has no room for the N2's double bond: the azo group of N2CH2CH3 and N2CHMe2)
    // (what follows is counted by the bonds it makes to that carbon: N2CH(Me)CH2CH3 and N2CH=CH2 on a bond are azo groups too)
    if (c === 1 && el(items[c], 'C') && h + bondsTo(items.slice(h ? c + 2 : c + 1)) === 3) return azo();
    if (!el(items[c], 'C') || h > 2 || (!h && c === 1 && oxygen(items[2]))) return c === 1 ? azo() : items;
    return [...items.slice(c, h ? c + 2 : c + 1), group, ...more(items.slice(h ? c + 2 : c + 1))];
  }
  const end = double(items[k - 1]) ? k - 1 : k, c = hydrogens(items[end - 1]) ? end - 2 : end - 1;
  // (with the groups before and after it and its hydrogens the carbon has two bonds left for the N2: not CH2N2CH3, a chain)
  // (groups written before their carbon each take a bond of it, the Me3 of Me3CN2CMe3; joined to an N2 before, it has that bond too)
  // (a nitrile's carbon has none left: NCN2CN; NMeN2Ph is a triazene)
  if (k === 2 && c === 1 && el(items[0], 'N') && el(items[1], 'C') && items[3] && !('group' in items[k])) {
    const out = azo();
    return out === items ? items : [{ tok: { kind: 'nick', text: 'CN', count: 1, charge: '' } }, ...out.slice(2)];
  }
  const lead = items.slice(0, Math.max(0, c)), counted = lead.length && lead.every((it) => terminal(it) || (!isBond(it) && 'group' in it)) ? lead.reduce((t, it) => t + (isBond(it) ? 0 : 'tok' in it ? Math.max(1, it.tok.count) : it.count), 0) : c > 0 ? 1 : inside && k + 1 < items.length && !('group' in items[k]) ? ext : 0;
  if (!el(items[c], 'C') || counted + hydrogens(items[end - 1]) + (k + 1 < items.length ? 1 : 0) > 2 || !(goesOn(items[k + 1]) || (((end !== k || 'group' in items[k]) && !!items[k + 2] && (el(items[k + 1], 'O') || el(items[k + 1], 'N'))) || (end !== k || 'group' in items[k] || (!hydrogens(items[end - 1]) && (c > 0 || ext > 0))) && hetero(items[k + 1])))) {
    // (three groups or hydrogens on it and nothing after the N2, Me3CN2 or (CH3CH2)2CHN2: flagged as one with a bond too many)
    const read = end === k ? azo() : items;
    if (read !== items || counted + (counted > 1 ? hydrogens(items[end - 1]) : 0) < 3 || items[k + 1] || !el(items[c], 'C')) return read;
  }
  const two = c === 1 && k === items.length - 1 && end - 1 === c ? items[0] : undefined;
  if (two && 'group' in two && two.count === 2) return [items[c], group, { ...two, rev: true }];
  if (end === k && c === k - 1 && !('group' in items[k]) && el(items[c - 1], 'O', 2) && !el(items[c - 2], 'S')) return azo();
  return [...items.slice(0, end), group, ...more(items.slice(k + 1))];
}

/** A formula with a hydrogen for each of its alkali metals, on their own or in brackets; null for one with none. */
function asAcid(items: Item[]): Item[] | null {
  let any = false;
  const out = items.map((it): Item => {
    if ('group' in it) { const inner = asAcid(it.group); any ||= !!inner; return inner ? { ...it, group: inner } : it; }
    if (!('tok' in it) || it.tok.kind !== 'el' || !ALKALI.has(it.tok.text) || it.tok.count > 1 || it.tok.charge) return it;
    any = true;
    return { ...it, tok: { ...it.tok, text: 'H' } };
  });
  return any ? out : null;
}

/** Atoms an oxo or thioxo is written after, C(O), P(S), SO2: the atom such a label joins by. */
const OXO_CENTRES = ['C', 'P', 'S', 'Se', 'As'];

/**
 * A label that joins neither by the first atom written nor by what is written last: an acyl, sulfonyl or
 * phosphoryl with a chain before it (CH3C(O), CF3CO, CF3SO2NH), joined from its end, and one that ends in
 * a group of its own, TsN(Me), AcNMe, PhCHOMe or PhPPh, joined by the atom those groups are on, never by
 * the carbon of the last Me (#1503). Only where the reading there is (`back`, or as written) doesn't hold
 * together, and the atom has room for the bond; else null.
 */
function joinedInside(items: Item[], ext: number, back: Item[] | null): Item[] | null {
  // (nor a word that happens to start with a D or T, TBD)
  const lead = items[0];
  if (back === items || ('tok' in lead && (lead.tok.text === 'D' || lead.tok.text === 'T'))) return null;
  const isEl = (it: Item | undefined, syms: string[]) => !!it && 'tok' in it && it.tok.kind === 'el' && syms.includes(it.tok.text) && it.tok.count <= 1 && !it.tok.charge;
  const builds = (its: Item[], full = true) => { const b = new LabelBuilder(ext); b.seq(its); return !!b.finish() && b.whole() && !b.shortOfHydrogens() && !(full && (b.fillsAny() || b.joinsLike())); };
  if (back) {
    if (!(terminal(back[0]) && back.length > 1) && builds(back, false)) return null;
  } else if (builds(items, false) || !items.some((it, k) => k > 0 && isEl(it, OXO_CENTRES) && isOxoItem(items[k + 1]))) return null;
  const whole = acylBefore(items);
  if (whole && !terminal(whole[0]) && builds(whole)) return whole;
  // (near the end: each place tried reads the whole label again)
  for (let k = items.length - 1; k > Math.max(0, items.length - 60); k--) {
    const at = items[k];
    if (!('tok' in at) || at.tok.kind !== 'el' || at.tok.count > 1 || isH(at) || terminal(at)) continue;
    const before = acylBefore(items.slice(0, k));
    if (!before) continue;
    // (what is written straight after the atom is its own, the H of PhCHOMe and the =O of EtOP(O)OEt)
    let n = k + 1;
    while (n < items.length && isH(items[n])) n++;
    const oxo = items[n];
    if (isOxoItem(oxo) && !('tok' in oxo && oxo.tok.count < 2)) n++;
    const out: Item[] = [...items.slice(k, n), { group: before, count: 1, charge: '', hang: true }, ...items.slice(n)];
    if (builds(out)) return out;
  }
  return null;
}

/** What a repeated group in brackets that links a chain at both ends is made of, the CH2O of HO(CH2O)3 or the CH2S of MeS(CH2S)2: not a formaldehyde. */
const isMethyleneLink = (its: Item[]): boolean => {
  const [c, h, x] = its;
  return its.length === 3 && !!c && 'tok' in c && c.tok.kind === 'el' && c.tok.text === 'C' && c.tok.count <= 1 && isH(h) && 'tok' in h && h.tok.count === 2 && 'tok' in x && bareChalcogen(x);
};

/** An oxo or thioxo as written after its atom: O, O2, (O), (O)2, (S), (Se), or another group with its double bond written: (=NH). */
const isOxoItem = (it: Item | undefined): boolean => !!it && !isBond(it) && ('tok' in it
  ? it.tok.kind === 'el' && it.tok.text === 'O' && it.tok.count <= 2 && !it.tok.charge
  : it.count <= 2 && !it.charge && ((it.group.length === 1 && bareChalcogen(it.group[0])) || (it.order === 2 && it.count === 1)));

/** O2C−, O3S−, O2S− and S2C− from their carbon or sulfur, the charge typed at the end on an oxygen or sulfur, as in CO2−; null for any other label. */
function anionFromCentre(items: Item[]): Item[] | null {
  const [o, centre] = items;
  if (items.length !== 2 || !('tok' in o) || !('tok' in centre) || o.tok.charge || centre.tok.count > 1 || !/^[-−]$/.test(centre.tok.charge) || !OXO_ANIONS.test(`${o.tok.text}${o.tok.count}${centre.tok.text}`)) return null;
  const { chargeAt, ...bare } = centre.tok;
  return [{ tok: { ...bare, charge: '' } }, { tok: { ...o.tok, charge: centre.tok.charge, ...(chargeAt === undefined ? {} : { chargeAt }) } }];
}

/** reversedItems for a label with no bond written in it and no hydrogens first to swap (hydrogensFirst). */
function readBackwards(items: Item[], ext: number): Item[] | null {
  // (a group in what is read backwards is joined by the end written next to the atom)
  const flip = (its: Item[]): Item[] => its.map((it) => ('group' in it && !it.hang ? { ...it, rev: true } : it));
  const mirror = (): Item[][] | null => {
    const units: Item[][] = [];
    let hs: Item[] = [];
    for (const it of items) {
      if (isH(it)) { hs.push(it); continue; }
      units.push([it, ...hs]);
      hs = [];
    }
    if (hs.length) return null;
    // (only where the hydrogens written before each atom can be its own: not on an abbreviation, the
    // H2 of H2NCH2Ph, nor past an element's lowest valence with its neighbours in the chain and the
    // bond the label joins by, the H2 of PhCH2O on the O; those are the atom before's, written after
    // it, as byHand reads them)
    const room = (u: Item[], k: number) => {
      const h = u.slice(1).reduce((t, x) => t + ('tok' in x ? x.tok.count : 0), 0);
      if (!h) return true;
      const a = u[0];
      if (!('tok' in a) || a.tok.kind !== 'el') return 'group' in a;
      const low = a.tok.count > 1 || a.tok.charge ? undefined : lowestValence(elementNumber(a.tok.text) ?? 0);
      const next = units[k + 1]?.[0], el = 'tok' in a && a.tok.text === 'C' && !!next;
      // (an oxo after a C takes two of its bonds and the chain goes on from the C: the H2 of PhCH2C(O) and
      // of PhCH2CO are the CH2's, whose C or N would be left without them; #1503)
      if (el && 'group' in next && isOxoItem(next)) return h + (k > 0 ? 1 : 0) + 2 + (k < units.length - 2 ? 1 : ext) <= 4;
      const before = units[k - 1];
      if (el && isOxoItem(next) && before?.length === 1 && 'tok' in before[0] && (before[0].tok.text === 'C' || before[0].tok.text === 'N') && before[0].tok.count <= 1 && !before[0].tok.charge) return false;
      const near = (k > 0 ? 1 : 0) + (k < units.length - 1 ? 1 : ext);
      return low === undefined || h + near <= low;
    };
    return units.every(room) ? units : null;
  };
  const byHand = (): Item[][] | null => {
    const units: Item[][] = [];
    let hs: Item[] = [];
    for (const it of items) {
      if (isH(it)) {
        const last = units[units.length - 1];
        if (last && !terminal(last[0])) last.push(it);
        else hs.push(it);
        continue;
      }
      units.push([it, ...hs]);
      hs = [];
    }
    return hs.length ? null : units;
  };
  const found = mirror() ?? byHand();
  if (!found || found.length < 2) return null;
  // (an S or Se written with O2 after it is a sulfonyl's S and its oxo groups (MeSO2, MeSO2NH):
  // read backwards they stay together, SO2Me, not an O–O–S chain. Not a C (MeCO2 is an acetate's
  // O), and not SO3 (MeSO3 is a mesylate's O))
  const units: Item[][] = [];
  for (const u of found) {
    const prev = units[units.length - 1], o = u[0], at = prev?.[0];
    if (prev && u.length === 1 && at && 'tok' in at && at.tok.kind === 'el' && (at.tok.text === 'S' || at.tok.text === 'Se') && at.tok.count <= 1 && !at.tok.charge
      && (('tok' in o && o.tok.kind === 'el' && o.tok.text === 'O' && o.tok.count === 2 && !o.tok.charge)
        // (or written S(O)2)
        || ('group' in o && o.count === 2 && !o.charge && o.group.length === 1 && 'tok' in o.group[0] && o.group[0].tok.kind === 'el' && o.group[0].tok.text === 'O' && o.group[0].tok.count <= 1 && !o.group[0].tok.charge))) {
      // (read as SO2, its two O on the S)
      prev.push('tok' in o ? o : { tok: { kind: 'el', text: 'O', count: 2, charge: '' } });
      continue;
    }
    // (an oxo or thioxo in brackets stays with the C, P, S or Se it is written after: PhC(O) is a benzoyl,
    // joined by its C, H2NC(O) a carbamoyl and (EtO)2P(O) a phosphoryl, never –O–C; #1503. Not after a
    // C with three groups already, F3C(O), which has no room for a double bond)
    if (prev && prev.length === 1 && u.length === 1 && 'group' in o && o.count === 1 && !o.charge && o.group.length === 1 && bareChalcogen(o.group[0])
      && 'tok' in at && at.tok.kind === 'el' && ['C', 'P', 'S', 'Se', 'As'].includes(at.tok.text) && at.tok.count <= 1 && !at.tok.charge) {
      const before = units[units.length - 2]?.[0];
      const on = !before || !terminal(before) ? 1 : 'tok' in before ? before.tok.count : (before as GroupItem).count;
      if (at.tok.text !== 'C' || on < 3) { prev.push(o); continue; }
    }
    units.push([...u]);
  }
  if (units.length < 2) return null;
  const first = units[0][0];
  const el = (u: Item[] | undefined, sym: string, count = 1) => !!u && u.length === 1 && 'tok' in u[0] && u[0].tok.kind === 'el' && u[0].tok.text === sym && u[0].tok.count <= count && !u[0].tok.charge;
  const hal = ['Cl', 'Br', 'I'].find((x) => el(units[0], x));
  // ClO3, ClO4, BrO3, IO3, IO4 on a structure are joined by one of their O, as OClO3 is; ICl2,
  // IF2, I(OAc)2 and IO2, an iodine with two or more of one ligand after it and nothing else, read
  // forwards (not ICl, BrCH2, Br(CH2)3, ClF2C or ClO2, which read as before).
  const second = units.length === 2 && units[1].length === 1 ? units[1][0] : null;
  if (hal && second && 'tok' in second && second.tok.kind === 'el' && second.tok.text === 'O' && (second.tok.count === 3 || second.tok.count === 4) && !second.tok.charge) {
    const o = (count: number): Item => ({ tok: { ...second.tok, count, explicit: false } });
    return [o(1), units[0][0], o(second.tok.count - 1)];
  }
  if (hal === 'I' && second && !isBond(second) && ('group' in second ? second.count > 1 : second.tok.count > 1) && hypervalentLigands([second], 1)) return items;
  // Build the aryl group and then the iodine with its ligands. The builder places the external
  // bond once the whole group is built.
  if (units.length >= 3 && units[0].length === 1 && isArylItem(first) && el(units[1], 'I') && hypervalentLigands(units.slice(2).flat(), 1)) return items;
  // O2C and S2 written first: a carboxyl or the like read from its C (O2C, O2CH). With more after
  // the C or S (O2CMe, O2CPh, O2SMe) it is an ester's O written forwards, –O–C(=O)Me: one O
  // joins, the other is the C's oxo.
  if ('tok' in first && first.tok.kind === 'el' && (first.tok.text === 'O' || first.tok.text === 'S') && first.tok.count > 1 && !first.tok.charge && units[0].length === 1) {
    const mid = units[1];
    const centre = mid[0];
    if (units.length > 2 && first.tok.count === 2 && 'tok' in centre && centre.tok.kind === 'el' && (centre.tok.text === 'C' || centre.tok.text === 'S') && centre.tok.count <= 1 && mid.length === 1) {
      const one: Item = { tok: { ...first.tok, count: 1, explicit: false } };
      return [one, centre, { tok: { ...first.tok, count: 1, explicit: false } }, ...units.slice(2).flat()];
    }
    // (O2N first is a nitro group: O2NCH2, O2NC6H4, as CH2NO2 and C6H4NO2 read forwards; not with a
    // mass number on it, 18O2N, which the abbreviation's atoms wouldn't keep)
    if (units.length > 2 && !first.tok.mass && first.tok.text === 'O' && first.tok.count === 2 && el(mid, 'N')) {
      const nitro = 'NO2';
      return [...flip([...units.slice(2)].reverse().flat()), { tok: { kind: 'nick', text: nitro, count: 1, charge: '' } }];
    }
    if (units.length === 2 && mid.length === 1) { const anion = anionFromCentre([first, centre]); if (anion) return anion; }
    return flip([...units].reverse().flat());
  }
  // NC and N3 written first, then the atom that joins (NCCH2, N3CH2): a nitrile or an azide read
  // from the other end, as long as that end has room for the bond (not NCCH3, acetonitrile)
  const lead = el(units[0], 'N') && el(units[1], 'C') ? 2 : el(units[0], 'N', 3) && 'tok' in first && first.tok.count === 3 ? 1 : 0;
  if (lead && units.length > lead && !terminal(units[units.length - 1][0])) {
    const nick: Item = { tok: { kind: 'nick', text: lead === 2 ? 'CN' : 'N3', count: 1, charge: '' } };
    const back = flip([...units.slice(lead)].reverse().flat()).concat(nick);
    const b = new LabelBuilder(ext);
    b.seq(back);
    // (nor is an ammonium at that end over its bonds once it has its + beside the label: N3CH2CH2NH3 is no chain of nitrogens)
    if (b.finish() && b.overValent().every((o) => lead === 1 && o.atom === 0 && o.z === 7)) return back;
  }
  // A bare C written before an O, with one other group on it (H3CCO, MeCO, H2NCO, H3CCONH):
  // the C=O of an acyl group, so read backwards it is C then O (COCH3), not an ether's O–C. A C
  // with more on it (F3CO, trifluoromethoxy) is an ether's.
  const order = units.slice();
  for (let i = 1; i < order.length - 1; i++) {
    if (!el(order[i], 'C') || !el(order[i + 1], 'O')) continue;
    const before = order[i - 1][0];
    const on = terminal(before) ? ('tok' in before ? Math.max(1, before.tok.count) : (before as GroupItem).count) : 1;
    if (on === 1 && (i === 1 || !terminal(before))) { [order[i], order[i + 1]] = [order[i + 1], order[i]]; i++; }
  }
  const rev = flip(order.reverse().flat());
  const text = rev.map(itemText).join('');
  if ((NICKNAMES[text] && !ISOCYANIDE_NAMES.has(text)) || terminal(first)) return rev;
  if (isH(items[0])) {
    // (HSCH2, H2PCH2, HSiCH2: an S, Se, P, As, Si or Ge with its hydrogens written first, then a C with its own: the
    // C joins, as HOCH2 and H2NCH2 do, though S and P have room for the bond forwards. Not HCO, a
    // formyl, whose C comes first)
    const last = units[units.length - 1];
    const lastAt = last[0];
    if ('tok' in first && first.tok.kind === 'el' && ['S', 'Se', 'P', 'As', 'Si', 'Ge'].includes(first.tok.text) && !first.tok.charge
      && last.length > 1 && 'tok' in lastAt && lastAt.tok.kind === 'el' && (lastAt.tok.text === 'C' || lastAt.tok.text === 'Si') && lastAt.tok.count <= 1) {
      // (only when that C has room for the bond: HPCH3, whose C has four already, joins by its P)
      const back = new LabelBuilder(ext);
      back.seq(rev);
      // (a charged label, HSCH2+, keeps the C-joined reading it had)
      if (rev.some((x) => 'tok' in x && !!x.tok.charge) || (back.finish() && !back.overValent().length)) return rev;
    }
    const fwd = new LabelBuilder(ext);
    fwd.seq(items);
    if (fwd.finish() && fwd.overValent().some((o) => o.atom === 0)) return rev;
  }
  return null;
}

/**
 * An acyloxy, carbonate or carboxylate label written on the left of a structure, ending in a bare C
 * and then its two O (MeCO2, CH3CO2, PhCH2CO2, CF3CO2, HCO2, MeOCO2; spelled COO, C(O)O, as in
 * CH3COO and MeC(O)O; or with S, MeCS2, MeC(O)S): joined by the last O or S, the other the C's oxo,
 * with what is written before the C on it, –O–C(=O)R, as O2CMe is read (acetate: IUPAC 2013
 * P-65.6.3.2). Read as written backwards it would be a peroxide, O–O–C. Only for a label that
 * can't be joined by its first atom as written (`backwards`: readBackwards reads it from its end; or
 * a group or halogen first, or a first reading that isn't whole, the over-full CH3 of CH3CO2 or the
 * short CH of HCOO): CH2CO2−, NHCH2CO2 and (CH2)2CO2 are joined by their first atom, a carboxylic acid
 * or carboxylate. A carboxylic acid with its H written last (MeCO2H, PhCOOH) is read the same way
 * with the H on that O, as AcOH is. What is before the C is read from its end next to the C
 * (acylBefore) and built on the C as the rest of the label, so it is checked as it is built; 'unread'
 * when it can't be read whole (no over-valent atom aside), so the label is read as written, flagged,
 * not as a peroxide; null when the label has no such end.
 */
function carboxylateFirst(items: Item[], ext: number, backwards: boolean): Item[] | 'unread' | null {
  const tail = acylTail(items);
  if (!tail) return null;
  const before = items.slice(0, items.length - tail.n);
  // (a bond sign may join atoms of what is before the C, CH2=CH, never be at its end, next to the C or first)
  if (!before.length || isBond(before[0]) || isBond(before[before.length - 1]) || before.some((x, i) => isBond(x) && isBond(before[i + 1] ?? x) && i + 1 < before.length)) return null;
  // (joined by its first atom when it reads whole that way and isn't otherwise read backwards: a
  // carboxylic acid or carboxylate written forwards)
  if (!backwards && !terminal(items[0])) {
    const fwd = new LabelBuilder(ext);
    fwd.seq(items);
    if (fwd.finish() && fwd.whole()) return null;
  }
  const head: Item[] = [tail.join, ...(tail.h ? [tail.h] : []), tail.c];
  // (a formate, HCO2: the H is the C's)
  if (before.every(isH)) return before.length === 1 && 'tok' in before[0] && before[0].tok.count <= 1 ? [...head, before[0], tail.oxo] : null;
  const on = acylBefore(before);
  if (!on) return 'unread';
  const out = [...head, tail.oxo, ...on];
  // (one that isn't whole only because an atom is over its valence is kept, so the label is shown
  // flagged, HMBCO2 with hexamethylbenzene, which has no room for the bond; not read as a peroxide)
  const b = new LabelBuilder(ext);
  b.seq(out);
  return b.finish() && b.whole(true) ? out : 'unread';
}

/**
 * A carboxylate ion written with its charge after the O2 (CH3CO2−, PhCO2−, HCO2−, MeCO2−), or a
 * carboxylic acid with its H written last (MeCO2H, PhCO2H, CH3COOH), read on its own (no bond to the
 * structure) from the O that carries the charge or the H, as it is read when joined by one bond
 * (carboxylateFirst) and as AcO− and AcOH are: the same ion or acid, with that O first, so it is the
 * O that gives a metal its pair along a line drawn to the label (labelDonates), not the C written
 * first, which has none to give. Null for anything else (CH2CO2−, joined by its CH2, as written).
 */
function carboxylateAnion(items: Item[]): Item[] | null {
  const tail = acylTail(items);
  if (!tail || !(tail.h || ('tok' in tail.join && tail.join.tok.charge && signedCharge(tail.join.tok.charge) < 0))) return null;
  const r = carboxylateFirst(items, 1, readBackwards(items, 1) !== null);
  return r === 'unread' ? null : r;
}

/**
 * The end of an acyloxy label (carboxylateFirst): a bare C, then O2 or S2 (CO2, CS2), two O written
 * apart (COO) or an oxo in brackets and an O or S (C(O)O, C(O)S), with an acid's H after it (CO2H,
 * COOH, C(O)OH) or not. `n`: how many items that is; `join`, the O or S that joins the structure
 * (with any charge written after it), `h` the acid's H on it, `oxo` the C's double-bonded one, each
 * as one atom. Null for anything else.
 */
function acylTail(all: Item[]): { n: number; c: Item; join: Item; oxo: Item; h?: Item } | null {
  const end = all[all.length - 1];
  // (an acid's one H, last)
  const acid = !!end && isH(end) && 'tok' in end && end.tok.count <= 1 && !end.tok.charge && !end.tok.mass;
  const items = acid ? all.slice(0, -1) : all;
  const el = (it: Item | undefined, syms: string[]): it is { tok: Token } => !!it && 'tok' in it && it.tok.kind === 'el' && syms.includes(it.tok.text) && !it.tok.mass;
  const one = (it: { tok: Token }, charge = ''): Item => ({ tok: { ...it.tok, count: 1, explicit: false, charge } });
  const bareC = (it: Item | undefined) => el(it, ['C']) && it.tok.count <= 1 && !it.tok.charge;
  const k = items.length;
  const last = items[k - 1], mid = items[k - 2];
  const done = (r: { n: number; c: Item; join: Item; oxo: Item }) => acid ? ('tok' in r.join && r.join.tok.charge ? null : { ...r, n: r.n + 1, h: end }) : r;
  // (CO2, CS2)
  if (el(last, ['O', 'S']) && last.tok.count === 2 && bareC(mid)) return done({ n: 2, c: mid, join: one(last, last.tok.charge), oxo: one(last) });
  if (!el(last, ['O', 'S']) || last.tok.count > 1) return null;
  // (COO)
  if (el(mid, ['O']) && mid.tok.count <= 1 && !mid.tok.charge && last.tok.text === 'O' && bareC(items[k - 3])) return done({ n: 3, c: items[k - 3], join: last, oxo: mid });
  // (C(O)O, C(O)S, C(S)S: a bare O or S in brackets)
  const g = mid && 'group' in mid ? mid : null;
  const inner = g && g.count === 1 && !g.charge && g.group.length === 1 ? g.group[0] : undefined;
  if (inner && el(inner, ['O', 'S']) && inner.tok.count <= 1 && !inner.tok.charge && bareC(items[k - 3])) return done({ n: 3, c: items[k - 3], join: last, oxo: one(inner) });
  return null;
}

/** The longest abbreviation's name, so a longer run of a label is never looked up as one (acylBefore). */
let longestNickname = 0, longestAt = -1;
const nicknameLength = (): number => {
  // (worked out again when the person's own nicknames change)
  if (longestAt !== nicknameVersion) { longestNickname = Math.max(0, ...Object.keys(NICKNAMES).map((k) => k.length)); longestAt = nicknameVersion; }
  return longestNickname;
};

/**
 * The abbreviation a run of a label's items spells as one name (CpMe, NO2 for O2N, C6F5 for F5C6), for
 * acylBefore: not a name that is only an abbreviation as the whole label (NCN, C2H4: WHOLE_ONLY), nor
 * for a run with a mass number or a ring's position written in it (13CF3, 2-MeC6H4), which one name loses.
 */
function nicknameOf(run: Item[]): string | null {
  if (!run.every((x) => 'tok' in x) || farOf(run) || run.some((x) => 'tok' in x && !!x.tok.mass)) return null;
  const text = run.map(itemText).join('');
  return text.length <= nicknameLength() && NICKNAMES[text] && !WHOLE_ONLY.has(text) ? text : null;
}

/**
 * What is written before the C of an acyloxy label (carboxylateFirst), read from its end next to that
 * C, as the rest of the label after the C: MeCH(OH) as CH(OH)Me (a lactate), (CH3)3C as C(CH3)3,
 * CH3CH2 as CH2CH3, MeO as OMe, CH3CO as COCH3 (a pyruvate), O2N as NO2, NC as CN, MeSO2 as SO2Me (a
 * sulfonyl's S keeps its two O, as readBackwards keeps them). Each atom keeps the hydrogens written
 * after it (or, written before it, H3CH2C, those an atom before has no room for) and the groups that
 * hang off it: an abbreviation, R or halogen written next to it (before it at the start, PhCH2, F3C,
 * (MeO)2CH, after it otherwise, CF3), a group in brackets that is no chain link ((OH), (Me)2, (O)),
 * and an O after a C that has room for it only as its oxo (the C=O of an acyl, CH3CO). A group in
 * brackets is joined by its end written next to the atom it is on ((MeO)2CH by the O of each MeO). An
 * abbreviation spelled with others at its start (CpMe) is that one group. Null when there is nothing
 * to read (a group in brackets alone before the C's atoms).
 */
function acylBefore(written: Item[]): Item[] | null {
  // (an abbreviation spelled with others at its start, CpMe, MeCp, COMe: that one group)
  let before = written;
  for (let k = Math.min(written.length, nicknameLength()); k >= 2; k--) {
    const name = nicknameOf(written.slice(0, k));
    // (the N and C of CNC, an isocyano group on a C, CH2=CNC, are no cyano group)
    if (name && !(name === 'CN' && written.length === 3 && plainItem(written[2], 'C', 1))) { before = [{ tok: { kind: 'nick', text: name, count: 1, charge: '' } }, ...written.slice(k)]; break; }
  }
  // (`bond`: a bond sign written before the atom, CH2=CH: read backwards, it goes after it, CH=CH2)
  type Unit = { at: Item; hs: Item[]; hangs: Item[]; bond?: Item };
  const units: Unit[] = [];
  let lead: Item[] = [];
  let bond: Item | undefined;
  const oxoGroup = (it: Item) => 'group' in it && it.count === 1 && !it.charge && it.group.length === 1 && bareChalcogen(it.group[0]);
  const bonds = (its: Item[]) => its.reduce((t, x) => t + ligandBonds(x), 0);
  const hCount = (its: Item[]) => its.reduce((t, x) => t + (isH(x) && 'tok' in x ? x.tok.count : 0), 0);
  const plain = (u: Unit | undefined, syms: string[]) => !!u && 'tok' in u.at && u.at.tok.kind === 'el' && syms.includes(u.at.tok.text) && u.at.tok.count <= 1 && !u.at.tok.charge;
  // (hydrogens written after an atom that has no room for them, with the atom before it, the one after
  // it and its groups: the H2 of H3CH2C or MeOH2C, written before the next atom, which they are on)
  let pendingH: Item[] = [];
  for (const it of before) {
    const u = units[units.length - 1];
    if (isBond(it)) {
      // (only between two atoms, with nothing put by: a bond after a group in front, F2C=, is not read here)
      if (!u || lead.length || pendingH.length || bond) return null;
      bond = it;
      continue;
    }
    if (isH(it)) {
      if (!u) { lead.push(it); continue; }
      const low = 'tok' in u.at && u.at.tok.kind === 'el' && u.at.tok.count <= 1 && !u.at.tok.charge ? lowestValence(elementNumber(u.at.tok.text) ?? 0) : undefined;
      if (low !== undefined && (units.length > 1 ? 1 : 0) + 1 + bonds(u.hangs) + hCount(u.hs) + hCount([it]) > low) pendingH.push(it);
      else u.hs.push(it);
      continue;
    }
    // (an S or Se with O2 or (O)2 after it: a sulfonyl's two oxo, on the S)
    const o2 = ('tok' in it && it.tok.kind === 'el' && it.tok.text === 'O' && it.tok.count === 2 && !it.tok.charge && !it.tok.mass)
      || ('group' in it && it.count === 2 && !it.charge && oxoGroup({ ...it, count: 1 }) && 'tok' in it.group[0] && it.group[0].tok.text === 'O');
    // (hydrogens put by for an atom that a group or oxo comes after instead are the atom before's after all)
    // (a group or oxo straight after a bond sign is no atom of the chain: not read here)
    if (bond && (o2 || terminal(it) || oxoGroup(it))) return null;
    if (pendingH.length && (o2 || terminal(it) || oxoGroup(it))) { u.hs.push(...pendingH); pendingH = []; }
    if (o2 && plain(u, ['S', 'Se']) && !hCount(u.hs)) { u.hangs.push({ tok: { kind: 'el', text: 'O', count: 2, charge: '' } }); continue; }
    if (terminal(it) || oxoGroup(it)) { if (u) u.hangs.push(it); else lead.push(it); continue; }
    // (a bare O after a C whose other bonds leave room for it only as a C=O: an acyl, CH3CO, PhCO, HCO)
    if (u && !pendingH.length && 'tok' in it && it.tok.kind === 'el' && it.tok.text === 'O' && it.tok.count <= 1 && !it.tok.charge && plain(u, ['C'])) {
      if ((units.length > 1 ? 1 : 0) + hCount(u.hs) + bonds(u.hangs) === 1) { u.hangs.push(it); continue; }
    }
    // (hydrogens and groups written before the first atom are its own: HO, F3C, PhCH2, (CH3)3C; a group
    // in brackets among them is joined by its end next to the atom, the O of (MeO)2CH)
    const hs = [...lead.filter(isH), ...pendingH], hangs = lead.filter((x) => !isH(x)).map((x) => ('group' in x && !x.hang ? { ...x, rev: true } : x));
    units.push({ at: it, hs, hangs, ...(bond ? { bond } : {}) });
    lead = [];
    pendingH = [];
    bond = undefined;
  }
  if (bond) return null;
  if (pendingH.length) units[units.length - 1].hs.push(...pendingH);
  if (!units.length) {
    // (one group alone, Me, Ph, Cl, tBu, R: as it is)
    return lead.length !== 1 || isH(lead[0]) ? null : lead;
  }
  if (lead.length) return null;
  // (a chain link read backwards, (CH2)2, is joined by its end written next to the C; and the
  // atoms read last that spell an abbreviation so, NO2 for O2N, C6F5 for F5C6, are that group)
  const parts = units.reverse().map((u) => [('group' in u.at ? { ...u.at, rev: true } : u.at), ...u.hs, ...u.hangs, ...(u.bond ? [u.bond] : [])]);
  // (each part at least one character: only the last few can spell a name, so a long chain is not
  // spelled out again for each of its atoms)
  for (let k = Math.max(0, parts.length - nicknameLength()); k < parts.length; k++) {
    const run = parts.slice(k).flat();
    const name = run.length <= nicknameLength() ? nicknameOf(run) : null;
    if (name) return [...parts.slice(0, k).flat(), { tok: { kind: 'nick', text: name, count: 1, charge: '' } }];
  }
  return parts.flat();
}

/**
 * A formula written with the hydrogens before the element that holds them, the element with a count
 * (H5C2, H7C3, H5C6, H5C6O, H5C6CH2 on a structure; H6C2, H4N2 on their own): the items with those two
 * swapped, read as C2H5 (ethyl), C3H7 (propyl), C6H5 (phenyl), C6H5O (phenoxy), C6H5CH2 (benzyl),
 * C2H6 (ethane) and N2H4 (hydrazine) are, and on a structure from the end that joins it. Only when
 * read as written the hydrogens would all go on the first atom, over its valence, and swapped they
 * don't; else null (H3C2 reads as written).
 */
function hydrogensFirst(items: Item[], ext: number): Item[] | null {
  const el = items[1];
  if (items.length < 2 || !isH(items[0]) || items.some(isBond) || !el || !('tok' in el) || el.tok.kind !== 'el' || isH(el) || el.tok.count < 2) return null;
  const over = (its: Item[]) => { const b = new LabelBuilder(ext); b.seq(its); return !b.finish() || b.overValent().length > 0; };
  if (!over(items)) return null;
  // (read again from its text, so C6H5 is the phenyl group it is when typed that way; it starts with
  // the element now, so reversedItems doesn't come back here)
  // (its tokens' places are in the text read again, not the label's: left out, so no character of the label finds them)
  // (a charge written after the element, H5C2+, is the formula's, written after its hydrogens once
  // swapped, C2H5+, as text with a charge in its middle, C2+H5, isn't read)
  const swapped = swapFirst(items);
  if (!swapped || (swapped[0] && isH(swapped[0]))) return null;
  const back = ext > 0 ? reversedItems(swapped, ext) : null;
  const read = back === 'unread' ? swapped : back ?? swapped;
  return over(read) ? null : read;
}

/** The items of a label with its first two elements (H5 and C2) the other way round, a charge on the second put after both, read again as text. */
function swapFirst(items: Item[]): Item[] | null {
  const h = items[0] as { tok: Token }, el = items[1] as { tok: Token };
  const swap: Item[] = el.tok.charge && !h.tok.charge
    ? [{ tok: { ...el.tok, charge: '' } }, { tok: { ...h.tok, charge: el.tok.charge } }]
    : [el, h];
  const read = withoutPlaces(groupItems(formulaGroups(tokenize([...swap, ...items.slice(2)].map(itemText).join('')))));
  // (the text has no place for a phenylene's position, 2-HO2CC6H4: put back on it, the only one there is)
  const far = farOf(items);
  return read && far ? withFar(read, far) : read;
}

/** The position written for the phenylene among a label's items (Token.far), if any. */
function farOf(items: readonly Item[]): number | undefined {
  for (const it of items) {
    const far = isBond(it) ? undefined : 'tok' in it ? it.tok.far : farOf(it.group);
    if (far) return far;
  }
  return undefined;
}

/** The items with that position on their phenylene. */
const withFar = (items: Item[], far: number): Item[] => items.map((it) => isBond(it) ? it
  : 'tok' in it ? (isPhenylene(it) ? { ...it, tok: { ...it.tok, far } } : it) : { ...it, group: withFar(it.group, far) });

/**
 * A label with no bond that starts with deuteriums or tritiums counted for a chain after them (D5C2,
 * D5C2+, D6C2): read as the same formula with its chain first, C2D5+ as CD3–CD2⁺ and C2D6 as ethane,
 * as H5C2+ is as C2H5+. Left unread where they don't fill the chain (D5C2 or D7C3 with no bond to fill
 * its last place, D5C6, a ring), rather than one on the first atom and the rest bonded to nothing.
 * Null for any other label.
 */
function deuteriumsFirst(items: Item[]): Item[] | 'unread' | null {
  const [d, el] = items;
  if (!d || !el || !('tok' in d) || !('tok' in el) || items.some(isBond) || d.tok.kind !== 'el' || !/^[DT]$/.test(d.tok.text) || d.tok.count < 2
    || el.tok.kind !== 'el' || el.tok.count < 2) return null;
  const v = lowestValence(elementNumber(el.tok.text) ?? 0);
  if (v === undefined || v < 2) return null;
  const full = el.tok.count * (v - 2) + 2;
  // (one short only with a charge or something more after it, D5C2OH, in the last place: D5C2 alone is left unread)
  const read = d.tok.count === full || (d.tok.count === full - 1 && (items.length > 2 || d.tok.charge || el.tok.charge)) ? swapFirst(items) : null;
  if (!read) return 'unread';
  const b = new LabelBuilder(0);
  b.seq(read);
  return b.finish() && !b.overValent().length ? read : 'unread';
}

/** Items with no token placed in the label's text (Token.at), for items read from another text. */
function withoutPlaces(items: Item[] | null): Item[] | null {
  const strip = (it: Item): Item => isBond(it) ? it : 'tok' in it ? { tok: { ...it.tok, at: undefined } } : { ...it, group: it.group.map(strip) };
  return items && items.map(strip);
}

/**
 * Whether the R2 or R3 at `k` of a label's tokens (`tokAt`: the token there, null for a bracketed
 * group or a bond) is R counted two or three times on an element (NR2, SiR3), not a numbered R:
 * after an element, or after abbreviations and hydrogens on one, which end their branch so what
 * follows bonds to that element (the R2 of NMeR2 and NHPhR2+, the R3 of PPhR3+ as PhPR3+ is read
 * with its P first, leadingGroupsFirst). The label reader and the R-group table (rgroup.ts) both ask this.
 */
export function rCountedAfter(tokAt: (j: number) => Token | null | undefined, k: number): boolean {
  const prev = tokAt(k - 1);
  if (prev?.kind === 'el') return true;
  let j = k - 1;
  for (let t = tokAt(j); t && (t.kind === 'nick' || (t.kind === 'el' && t.text === 'H')); t = tokAt(--j));
  const t = j < k - 1 && j >= 0 ? tokAt(j) : null;
  return !!t && t.kind === 'el' && t.text !== 'H';
}

/** Whether two readings of a group have the same atom first and the same atoms beside each one: HSO4 read from its S is not O–SO3H. */
function sameAround(a: MiniGraph, b: MiniGraph): boolean {
  const around = (g: MiniGraph) => g.atoms.map((x, i) => `${i ? '' : '*'}${x.z}:${g.bonds.flatMap((y) => (y.a === i ? [g.atoms[y.b].z] : y.b === i ? [g.atoms[y.a].z] : [])).sort((p, q) => p - q).join(',')}`).sort().join(' ');
  return a.atoms.length === b.atoms.length && around(a) === around(b);
}

/** EtO(Ph)PO2 and MeNH(Ph)P=O, a group written without its brackets before others in them on a P, as (EtO)(Ph)PO2: not a chain through the P. Any other items as they are. */
function etherFirst(items: Item[]): Item[] {
  const n = items.findIndex((it) => !isBond(it) && 'group' in it), p = items.findIndex((it) => plainItem(it, 'P', 1));
  if (n < 2 || p <= n || items.slice(0, n).some(isBond) || !items.slice(n, p).every((it) => 'group' in it)) return items;
  // (a CH2 or CH3 full with what is before it, MeOCH2(Ph)PO2 and CH3(Ph)PO2, is on the P too)
  const h = items[n - 1], full = 'tok' in h && isH(h) && plainItem(items[n - 2], 'C', 1) && h.tok.count === (n > 2 ? 2 : 3);
  if (full) return [{ group: items.slice(0, n), count: 1, charge: '' }, ...items.slice(n)];
  const last = isH(items[n - 1]) && plainItem(items[n - 2], 'N', 1) && n > 2 ? items[n - 2] : items[n - 1];
  if (!['O', 'S', 'N'].some((x) => plainItem(last, x, 1)) || (plainItem(last, 'N', 1) && last === items[n - 1])) return items;
  return [{ group: items.slice(0, n), count: 1, charge: '' }, ...items.slice(n)];
}

/** Whether a text's brackets are each opened before they are closed. */
function closes(text: string): boolean {
  let open = 0;
  for (const c of text) { if (c === '(') open++; else if (c === ')' && --open < 0) return false; }
  return !open;
}

/** Whether an atom's charge is one of an isocyano group's, N⁺≡C⁻. */
const inIsocyano = (g: MiniGraph, k: number): boolean => g.bonds.some((b) => b.order === 3 && (b.a === k || b.b === k) && g.atoms[b.a].charge * g.atoms[b.b].charge === -1);

/** How deep the brackets in these items go: 0 for none. */
const depthOf = (items: Item[]): number => items.reduce((most, it) => ('group' in it ? Math.max(most, 1 + depthOf(it.group)) : most), 0);

/**
 * A phosphate, phosphinate or dithiophosphate in brackets on a metal, (EtO)2PO2, Ph2PO2, S2P(OEt)2 or H2PO4, written from the O or S it is joined
 * by, and a phosphoryl group beside a C, N or O, the Ph2PO of (Ph2PO)2CH2, from its P. Null for any other items. `on` is the metal or atom.
 */
function phosphoryl(items: Item[], on: Item | undefined): Item[] | null {
  if (!plainItem(on)) return null;
  const metal = isMetal(elementNumber(on.tok.text) ?? 0), p = items.findIndex((it) => plainItem(it, 'P', 1) || plainItem(it, 'As', 1));
  if (p < 0 || depthOf(items) > 2 || items.some(isBond)) return null;
  const one = (it: Item & { tok: Token }): Item => ({ tok: { ...it.tok, count: 1, explicit: false } }), oxo = (it: Item): Item => ({ group: [it], count: 1, charge: '' });
  const pair = (it: Item | undefined): it is { tok: Token } => ['O', 'S', 'Se'].some((x) => plainItem(it, x, 2));
  let read: Item[] | null = null;
  const [h, , o] = items;
  if (metal && p === 1 && pair(h)) read = [one(h), items[p], oxo(one(h)), ...items.slice(2)];
  else if (metal && p === 1 && items.length === 3 && plainItem(h, 'H', 2) && (plainItem(o, 'O', 3) || plainItem(o, 'O', 4))) {
    const acid: Item = { group: [one(o), one(h)], count: o.tok.count - 2, charge: '', hang: true };
    read = [one(o), items[p], oxo(one(o)), ...(o.tok.count === 3 ? [one(h)] : []), acid];
  } else if (p > 0) {
    const ends = items.slice(p + 1), end = ends[0];
    const own = (ends.length === 1 && plainItem(end) && (pair(end) || plainItem(end, 'O', 1) || plainItem(end, 'S', 1))) || (ends.length === 2 && ends.every((x) => plainItem(x, 'O', 1) || plainItem(x, 'S', 1)));
    if (!own || !plainItem(end) || (ends.length === 1 && !pair(end)) === metal || (!metal && !(on.tok.count <= 1 && ['C', 'N', 'O', 'S', 'Se'].includes(on.tok.text)))) return null;
    const first = leadingGroupsFirst(joinedByLast(items.slice(0, p + 1))!);
    if (!first) return null;
    // (a thiophosphate, (EtO)2POS, by its S)
    const by = ends.find((x) => plainItem(x, 'S', 1)) ?? end, other = ends.find((x) => x !== by) ?? end;
    read = metal ? [plainItem(by) ? one(by) : by, first[0], oxo(plainItem(other) ? one(other) : other), ...first.slice(1)] : [first[0], oxo(end), ...first.slice(1)];
  }
  if (!read) return null;
  const b = new LabelBuilder(1), g = (b.seq(read), b.finish()), k = g ? g.atoms.findIndex((a) => a.z === 15 || a.z === 33) : -1;
  if (!g || !b.whole() || b.overValent().length || b.shortOfHydrogens() || b.fillsAny()) return null;
  // (five bonds on the P, its bond to the atom beside it with them)
  return valenceOfBonds(g.bonds.filter((x) => x.a === k || x.b === k).map((x) => x.order), g.atoms[k].z) + (g.atoms[k].hCount ?? 0) + (k ? 0 : 1) === 5 ? read : null;
}

/**
 * A label's items with each group in brackets that ends in the atom it is joined by after more than one group on it, (Me3Si)2N, (Me2N)3P or
 * (Me3SiO)2CH, written from that atom: (SiMe3)2N. Read as it stands it would be a chain, CMe2–Me–Si. Others are left as they are.
 */
function joinedByLast(written: Item[] | null): Item[] | null {
  const items = written && etherFirst(written);
  return items && items.map((it, i) => {
    const own = joinedGroup(items, it, i), next = items[1];
    // (one that starts the label before a carbon or silicon goes on in it, (Ph2PO)CH3 or ((Me3Si)2CH)CH3: that atom isn't moved to the front)
    return !i && own !== it && 'group' in own && own.count <= 1 && (plainItem(next, 'C') || plainItem(next, 'Si')) ? { ...own, hang: undefined } : own;
  });
}

/** An item of a label as joinedByLast writes it: the item itself where it is left as it is. */
function joinedGroup(items: Item[], it: Item, i: number): Item {
  const next = items[i + 1];
  if (!isBond(it) && 'group' in it && !it.hang && !it.rev && !it.order && !it.charge) {
    const acid = phosphoryl(it.group, i ? items[0] : next);
    if (acid) return { ...it, group: acid, hang: true };
  }
  // (one that starts the label with nothing after it to hang from, (Me3Si)2 or (Me2N)Ph, is a chain as it was)
  if (!i && !(plainItem(next) && !isH(next))) return it;
  if (isBond(it) || !('group' in it) || it.hang || it.rev || it.order || it.charge || it.group.length < 2 || it.group.some(isBond)) return it;
  // (Me3SiO, whose Si taken as an oxo's leaves the chain one free place too)
  const lead = it.group[0], several = it.group.length > 2 && !isBond(lead) && ('tok' in lead ? (lead.tok.kind === 'nick' || oneBond(elementNumber(lead.tok.text) ?? 0)) && !isH(lead) && lead.tok.count > 1 : lead.count > 1 && !lead.charge);
  // (one with such a group in it, ((Me3Si)2N)2Mg)
  // (three deep at most: each level is read again for the one it is in)
  const nested = 'group' in lead && !lead.hang && (i > 0 || it.count > 1) && depthOf(it.group) < 3 && it.group.slice(1).every((x) => plainItem(x)) ? leadingGroupsFirst(joinedByLast(it.group)!) : null;
  if (nested) {
    const b = new LabelBuilder(1), g = (b.seq(nested), b.finish());
    if (g && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && !b.fillsAny()) return { ...it, group: nested, hang: true };
  }
  if (!several && terminal(it) || it.group.every((x) => 'tok' in x && ['F', 'Cl', 'Br', 'I'].includes(x.tok.text))) return it;
  // (a second bond to make, the CH2CH2 of (CH2CH2)2N, or a group read from its first atom: not one of these)
  const whole = groupWritten(it.group.map(itemText).join(''))?.g, from = whole && readBackwards(it.group, 1);
  if (!from) return it;
  const b = new LabelBuilder(1);
  b.seq(from);
  const g = b.finish(), used = g ? 1 + g.bonds.reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), 0) : 0;
  // (nor one that would take a hydrogen no one wrote, the P of (Ph3P)2N+)
  const full = g && sameAround(g, whole) && b.whole() && !b.overValent().length && !b.shortOfHydrogens() && (g.atoms[0].hCount || !implicitHydrogens(g.atoms[0].z, used, 0));
  return full ? { ...it, group: from, hang: true } : it;
}

/**
 * A whole molecule written with its groups first (Me2SO, Me3N, Me2CO, (i-Pr)2NEt, Cl2CO): the
 * items with the first heavy atom moved to the front, so every group before it bonds to it, or
 * null when the label doesn't start that way. One group before the atom (MeOH, BrCH2CH2Br) reads
 * the same either way; read forwards, two or more would bond to each other.
 */
function leadingGroupsFirst(items: Item[]): Item[] | null {
  let k = 0, groups = 0;
  for (; k < items.length && terminal(items[k]); k++) {
    const it = items[k];
    if (isBond(it) || ('tok' in it && it.tok.kind === 'generic')) return null;
    groups += 'tok' in it ? Math.max(1, it.tok.count) : it.count;
  }
  const atom = items[k];
  if (!atom || !('tok' in atom) || atom.tok.kind !== 'el' || atom.tok.text === 'H' || atom.tok.count > 1) return null;
  // (one group before an O, N, S or P still moves it to the front: MeOH and MeNH2 given to a metal
  // give it the O's or N's lone pair, so that atom comes first)
  // (with a bond written after it, the groups before it hang from it too: (MeO)2C=O and Me2C=CH2, not a chain MeO–OMe)
  if (groups < 1 || (groups < 2 && (items.some(isBond) || !DONOR_ATOMS.has(atom.tok.text)))) return null;
  // (PhIO is iodosylbenzene, PhI=O: an I after an aryl group holds the O after it, not PhOI)
  const last = items[k - 1], lead = items[0];
  if (k === 2 && atom.tok.text === 'O' && !atom.tok.charge && k + 1 === items.length && 'tok' in last && last.tok.kind === 'el' && last.tok.text === 'I' && last.tok.count <= 1 && !last.tok.charge
    && isArylItem(lead)) return null;
  // (a single Cl, Br or F makes its one bond and ends there: wrapped as a group so that the groups
  // after it, and the hydrogens, hang off the atom (ClPPh2, ClNH2, ClOH), not off the halogen)
  // (a bracketed group written before the atom is joined to it by the end written next to it)
  const front = items.slice(0, k).map((it): Item => {
    if (!('tok' in it)) return 'group' in it && !it.hang ? { ...it, rev: true } : it;
    const t = it.tok;
    return t.kind === 'el' && Math.max(1, t.count) === 1 && !t.charge ? { group: [it], count: 1, charge: '', hang: true } : it;
  });
  return [atom, ...front, ...items.slice(k + 1)];
}

/** Atoms with a lone pair to give, for leadingGroupsFirst. */
const DONOR_ATOMS = new Set(['N', 'O', 'P', 'S', 'As', 'Se']);

/**
 * Formula-like abbreviations (shown as their elements, so not read as one piece when typed in a
 * longer label) whose atoms read one by one would be wrong: unsaturated or charged (CN, N3, NO2,
 * NCO) or a ring (C6H5). Inside a longer label (CH2CN, OC6H5, CH2NO2) they are read as the group.
 */
const FORMULA_GROUPS = ['C6H11', 'C6H5', 'C6F5', 'C6D5', 'C6D11', 'C10H7', 'C6H4', 'C5H5', 'C5Me5', 'C2H3', 'C3H5', 'NCO', 'NCS', 'NO2', 'N2+', 'N3', 'CN'];
/** Those that can stand before the ring they are on, 4-NO2C6H4 and CNC6H4. */
const ON_RING: ReadonlySet<string> = new Set(['NO2', 'CN', 'N3']);
/** Whether the next token starts a label or its brackets, after a ring position at most (4-). */
const startsGroup = (out: Token[]): boolean => { const k = out.length - (out[out.length - 1]?.text === '-' ? 2 : 0); return k <= 0 || out[k - 1].text === '('; };
/** Whether a phenylene, C6H4, is written from token `j`; after a dash of its own when the position before the group has one (`dashed`), 4-NO2-C6H4. */
const isC6H4 = (toks: Token[], j: number, dashed: boolean): boolean => {
  const k = dashed && toks[j]?.text === '-' ? j + 1 : j;
  return toks[k]?.kind === 'el' && toks[k].text === 'C' && toks[k].count === 6 && toks[k + 1]?.kind === 'el' && toks[k + 1].text === 'H' && toks[k + 1].count === 4;
};
/** The rings among them, which more of the label can follow (C6H5CH2, C6H4OMe, C5Me5RhCl2). */
const FORMULA_RINGS = /^C(?:6|10|5Me5)/;

/** Atoms whose bracketed, counted O are the O of the same formula without the brackets (plainOxo). */
// duplicate-ok: elements that hold an oxo in a condensed label, not the ones an NMR shift rule knows
const PLAIN_OXO = new Set(['C', 'N', 'P', 'S', 'Se', 'Cl', 'Br', 'I']);

/**
 * S(O)2Me, S(O)3−, S(O2)Me, N(O)2 and Cl(O)3: bare O in brackets, two or more, straight after the atom that
 * holds them, written as SO2Me, SO3−, NO2 and ClO3 are, so they are read as those are (#1503).
 */
function plainOxo(toks: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < toks.length; i++) {
    const [open, o, close, prev] = [toks[i], toks[i + 1], toks[i + 2], out[out.length - 1]];
    if (open.kind === 'other' && open.text === '(' && prev?.kind === 'el' && PLAIN_OXO.has(prev.text) && prev.count <= 1 && !prev.charge
      // (not the I of PhI(O)2, whose ligands hypervalentLigands reads)
      && !(oneBond(elementNumber(prev.text) ?? 0) && out.length > 1 && out[out.length - 2].kind !== 'el')
      // (nor a metal's halide, whose (O2) is a peroxide on the metal: MoO2Cl(O2), IrCl(O2)(CO)(PPh3)2)
      && !(oneBond(elementNumber(prev.text) ?? 0) && out.length > 1 && out[0].kind === 'el' && isMetal(elementNumber(out[0].text) ?? 0) && !ALKALI.has(out[0].text) && o?.count === 2)
      && o?.kind === 'el' && o.text === 'O' && !o.charge && !o.mass && close?.kind === 'other' && close.text === ')') {
      const [a, b] = [Math.max(1, o.count), Math.max(1, close.count)];
      if (a * b > 1 && Math.min(a, b) === 1) { out.push({ ...o, count: a * b, explicit: true, charge: close.charge }); i += 2; continue; }
    }
    out.push(open);
  }
  return out;
}

/** Whole molecules written as formulas in a complex's label, by the names they are read as. */
const WHOLE_ON_METAL: Record<string, string | undefined> = Object.assign(Object.create(null) as Record<string, string>, { C2D4: 'η2-C2D4', C2F4: 'η2-C2F4',
  HCN: 'κN-HCN', NCH: 'κN-HCN', C5H10NH: 'κN-C5H11N', HNC5H10: 'κN-C5H11N', NHC5H10: 'κN-C5H11N', C4H8NH: 'κN-C4H9N', HNC4H8: 'κN-C4H9N', NHC4H8: 'κN-C4H9N',
});

/** The abbreviation read as ethylene, C=C. */
const ETHYLENE = 'C2H4';
/** Whether two tokens are the C2 and H4 of C2H4, with no charge. */
const plainC2H4 = (c: Token | undefined, h: Token | undefined): boolean => c?.kind === 'el' && c.text === 'C' && c.count === 2 && !c.charge && h?.kind === 'el' && h.text === 'H' && h.count === 4 && !h.charge;

/** The metal a ligand in brackets after these tokens is on, in the brackets the ligand itself is in: 'd' for a transition metal, lanthanide or actinide, 'main' for any other, null for none. */
const metalBeside = (before: Token[]): 'd' | 'main' | null => {
  let depth = 0, found: 'd' | 'main' | null = null;
  for (let k = before.length - 1; k >= 0; k--) {
    const t = before[k];
    // (not in the brackets around those, the (C2H4) of PtCl2(NH2(C2H4)NH2))
    if (t.kind === 'other') { depth += t.text === ')' ? 1 : t.text === '(' ? -1 : 0; if (depth < 0) break; }
    const z = t.kind === 'el' && !depth ? elementNumber(t.text) ?? 0 : 0;
    if ((z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 57 && z <= 80) || (z >= 89 && z <= 103)) return 'd';
    if (isMetal(z)) found = 'main';
  }
  return found;
};

/** An abbreviation that joins by a carbon or silicon with single bonds only, Me, Ph or TMS, or an R or Ar; not Ac, Ts or Bpin. */
function alkylOrAryl(t: Token): boolean {
  if (t.kind === 'generic' || t.text === 'Ar') return /^(?:R|Ar)/.test(t.text);
  const g = t.kind === 'nick' ? nickGraph(t.text) : null, head = g?.atoms[0];
  return !!head && !head.dummy && (head.z === 6 || head.z === 14) && !g!.bonds.some((b) => (b.a === 0 || b.b === 0) && b.order > 1 && b.order !== 1.5);
}

/** An abbreviation whose own atoms are all saturated, Me or iPr; not Ph, which could hold what is written after it. */
const alkylOnly = (t: Token): boolean => t.kind === 'nick' && !!nickGraph(t.text)?.atoms.every((a) => a.z === 6 && !a.aromatic);

/**
 * What an (NC) after these tokens is: an isocyano group (NC) on the atom before it, a carbon or silicon with room for it, CH(NC) or CF2(NC), or a whole
 * alkyl or aryl group with nothing after the bracket (`more`), Ph(NC); a cyano group (CN) on the atom after it, (NC)2CH or H3C(NC)CH, and on a metal.
 * Null where the text doesn't tell, Ts(NC), O(NC) or C(=O)(NC): the label is not read.
 */
function bracketedNC(before: Token[], more: boolean): 'NC' | 'CN' | null {
  // (an alkali metal is no group on the atom: the Li of Li(NC) is what the cyanide is on)
  const h = (t: Token | undefined) => (t?.kind === 'el' && oneBond(elementNumber(t.text) ?? 0) && !isMetal(elementNumber(t.text) ?? 0) ? Math.max(1, t.count) : 0);
  // (the groups on the atom, counted back from the bracket)
  let on = 0, k = before.length - 1, link = false, open = false;
  let group: Token | undefined;
  for (; k >= 0; k--) {
    const t = before[k];
    if (t.kind === 'other' && t.text === ')') {
      let depth = 1, from = k - 1;
      for (; from >= 0; from--) { const x = before[from]; if (x.kind !== 'other') continue; if (x.text === ')') depth++; else if (x.text === '(' && !--depth) break; }
      // (brackets that don't pair up: not read)
      if (from < 0 || from + 1 === k) return null;
      const first = before[from + 1];
      // (a C=O or C=N, written (O) or (=NMe))
      if (first.text === '=' || (from + 2 === k && first.kind === 'el' && ['O', 'S', 'Se'].includes(first.text))) open = true;
      // (its last atom too: not the O of (CH2O)(NC) or the CO2 of (CO2)(NC))
      let end = k - 1;
      for (let inside = 0; end > from && (inside || h(before[end]) || before[end].text === ')'); end--) {
        const x = before[end];
        if (x.kind === 'other' && (x.text === ')' || x.text === '(')) inside += x.text === ')' ? 1 : -1;
        // (a C=O before it, (CH2C(=O))(NC))
        else if (inside === 1 && before[end - 1].text === '(' && (x.text === '=' || (['O', 'S', 'N'].includes(x.text) && before[end + 1].text === ')'))) open = true;
      }
      const last = before[end];
      link = first?.kind === 'el' && (first.text === 'C' || first.text === 'Si') && (last.kind !== 'el' || last.text === 'C' || last.text === 'Si');
      on += Math.max(1, t.count);
      k = from;
    } else if (h(t)) on += h(t);
    else if (t.kind === 'nick' && t.text !== 'C6H4') { group ??= t; on += Math.max(1, t.count); }
    else if (t.kind === 'generic') { group ??= t; on += Math.max(1, t.count); }
    else break;
  }
  const at = before[k];
  if (at?.kind === 'el' && isMetal(elementNumber(at.text) ?? 0)) return 'CN';
  if (at?.kind === 'nick') return 'NC';
  if (at?.kind !== 'el') {
    if (at && at.text !== '(') return more ? 'CN' : null;
    // (nothing before it, or groups only: on the atom after it, else on the one group)
    // (not a group with an O, N or S or a double bond in it, (C(=O)Me)(NC) or (CO2Me)(NC): the text doesn't tell)
    const hetero = before.some((t) => t.text === '=' || (t.kind === 'el' && ['O', 'S', 'N', 'Se'].includes(t.text)));
    return more || !on ? 'CN' : (group ? on === 1 && alkylOrAryl(group) : link && !open && !hetero) ? 'NC' : null;
  }
  if (at.text !== 'C' && at.text !== 'Si') return more ? 'CN' : null;
  // (a carbon on a metal, LiCH2(NC): not read, rather than joined by the isocyanide's carbon)
  if (before.slice(0, k).some((t) => t.kind === 'el' && isMetal(elementNumber(t.text) ?? 0))) return null;
  // (C2H5 and C3F7, whole, and a link C2H4)
  if (at.count > 1) return on === 2 * at.count + 1 ? (more ? 'CN' : 'NC') : on === 2 * at.count ? 'NC' : null;
  const last = before[before.length - 1], lead = before[k - 1];
  // (what is written before the atom: the groups on it, Me3C or (Me)3C, or else a chain by one bond, two after a =)
  let first = 0;
  for (let j = k - 1; j >= 0 && before[j].text !== '('; j--) {
    const t = before[j];
    if (h(t)) first += h(t);
    // (a phenylene is a link, by one bond, whatever is on its other side: the ring of MeC6H4CH(NC)Me)
    else if (t.kind === 'nick' && t.text === 'C6H4') { first += 1; break; }
    else if (t.kind === 'nick' || t.kind === 'generic') first += Math.max(1, t.count);
    else if (t.kind === 'other' && t.text === ')') {
      const end = j;
      for (let depth = 1; j > 0 && depth;) { const x = before[--j]; if (x.kind === 'other') depth += x.text === ')' ? 1 : x.text === '(' ? -1 : 0; }
      // (a link of a chain, the (CH2)2 of (CH2)2CH(NC), by one bond)
      const inside = before.slice(j + 1, end), carbons = inside.reduce((n, x) => n + (x.kind === 'el' && x.text === 'C' ? Math.max(1, x.count) : 0), 0);
      if (carbons && inside.every((x) => h(x) || (x.kind === 'el' && x.text === 'C')) && inside.reduce((n, x) => n + h(x), 0) === 2 * carbons) { first = 1; break; }
      first += Math.max(1, t.count);
    } else { first = lead.text === '=' ? 2 : 1; break; }
  }
  // (a C=O or C=N of its own, and an aryl after the C, CH2Ph(NC))
  if (open || (lead?.text === '=' && ['O', 'S', 'N'].includes(before[k - 2]?.text)) || (last === group && on > Math.max(1, last.count) && !alkylOnly(last))) return null;
  on += first;
  return on > 3 ? null : on === 3 && more ? 'CN' : 'NC';
}

/** Tokens with each formula-like group in FORMULA_GROUPS (written in a longer label) made one abbreviation. */
export function formulaGroups(written: Token[]): Token[] {
  const toks = plainOxo(written);
  const out: Token[] = [];
  // (worked out once for each token: a long label asks for the same one thousands of times)
  const columns = new Map<Token, number>();
  const column = (t: Token | undefined): number => {
    if (!t) return 0;
    const had = columns.get(t);
    if (had !== undefined) return had;
    const col = t.kind === 'el' && !GROUP_LIKE.has(t.text) ? /^(?:La|Ce|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu)$/.test(t.text) ? 3 : groupNumber(elementNumber(t.text) ?? 0) ?? 0 : 0;
    columns.set(t, col);
    return col;
  };
  const onMetal = toks.some((t) => column(t) >= 3 && column(t) <= 12), first = column(toks.find((t) => t.kind !== 'other'));
  // (and so are "a metal of groups 3 to 12 from here on" and "a transition metal before here")
  const metalFrom: boolean[] = new Array<boolean>(toks.length + 1).fill(false);
  for (let k = toks.length - 1; k >= 0; k--) metalFrom[k] = metalFrom[k + 1] || (toks[k].kind !== 'other' && column(toks[k]) >= 3 && column(toks[k]) <= 12);
  const transBefore: boolean[] = new Array<boolean>(toks.length + 1).fill(false);
  for (let k = 0; k < toks.length; k++) transBefore[k + 1] = transBefore[k] || column(toks[k]) >= 3 && column(toks[k]) <= 11;
  const transition = (t: Token | undefined) => column(t) >= 3 && column(t) <= 11;
  // (a CH2CH2 after a metal only where a donor on each side holds an end of it, TiO(C2H4)OMe and PdCl2PPh2(C2H4)PPh2; anything else after it is a ligand of its own, NH3 or OH2)
  const holdsEnd = (i: number) => (toks[i]?.text === 'H' && toks[i].count <= 1 && /^[NP]$/.test(toks[i - 1]?.text ?? '') && toks[i - 1].count <= 1) || (/^[ONPS]$/.test(toks[i]?.text ?? '') ? toks[i].count <= 1 : toks[i]?.kind === 'nick' && toks[i].count === 2 && /^[NP]$/.test(toks[i - 1]?.text ?? ''));
  const goesOn = (i: number, turns = 6): boolean => {
    if (turns < 1 || toks[i]?.text !== ')' || toks[i].count > 1 || !holdsEnd(i - 4)) return false;
    // (not from the O of a metal that takes it as its oxo, VO(C2H4)OMe: an ethylene beside it)
    if (toks[i - 4].text === 'O' && /^(?:V|Nb|Ta|Cr|Mo|W|Re|Os|U)$/.test(toks[i - 5]?.text ?? '')) return false;
    const shut = toks.findIndex((t, k) => k > i && t.kind === 'other');
    // (one after another, O(C2H4)O(C2H4)OMe, and an alkoxide in brackets of its own, O(i-Pr))
    if (shut === i + 2 && toks[shut].text === '(') return /^C2H4$/.test(toks.slice(shut + 1, shut + 3).map((t) => t.text + t.count).join('')) ? goesOn(shut + 3, turns - 1) : /^[OS]$/.test(toks[i + 1].text) && /^(?:Me|Et|Ph|Bn|[inst]?-?(?:Pr|Bu))$/.test(toks[shut + 1]?.text ?? '') && toks[shut + 2]?.text === ')' && toks[shut + 2].count <= 1;
    return CHAIN_END.test(toks.slice(i + 1, shut < 0 || shut > i + 8 ? i + 9 : shut).map((t) => t.text + (t.count > 1 ? t.count : '')).join(''));
  };
  // (after a metal with other ligands before it, Me2Pt(C2H4)PPh3 or PhPd(PPh3)(C2H4)Br, but not where the chain goes on to another metal)
  const lastMetal = (i: number) => !metalFrom[Math.min(Math.max(i, 0), toks.length)];
  const ends = (i: number) => !toks[i] || toks[i].text === '(' || oneBond(elementNumber(toks[i].text) ?? 0);
  const ethyleneAt = (i: number) => (transition(toks[i + 4]) && !!toks[i - 1] && oneBond(elementNumber(toks[i - 1].text) ?? 0) && toks[i - 1].text !== 'H') || (first >= 3 && first <= 12 && !goesOn(i + 3))
    || (lastMetal(i + 4) && (transition(toks[i - 1]) || (toks[i - 1]?.text === ')' && transBefore[Math.min(Math.max(i, 0), toks.length)] && ends(i + 4))));
  // (between two groups or atoms: not after a bare C, whose ring it may close, nor between a halide and a metal, which holds it as a ligand)
  const between = (a: Token | undefined, b: Token | undefined, c0 = false): boolean => !!a && !!b && a.kind !== 'other' && b.kind !== 'other' && !a.charge && (a.text !== 'C' || c0)
    && ![[a, b], [b, a]].some(([m, x]) => column(m) >= 3 && column(m) <= 11 && oneBond(elementNumber(x.text) ?? 0));
  // (nor is the C of a nitrile written first bare: NC(C2H4)CN)
  const nitrileFirst = (done: Token[]) => /(?:^|\()NC$/.test(done.slice(-4).map((t) => t.text + (t.count > 1 ? t.count : '')).join(''));
  // (the last atom of a ring as often, HN(C2H4)2NH, piperazine: not an open chain)
  const ringEnds = (i: number) => toks.length - i < 3 && /^(?:[NOS]|NH)$/.test(toks.slice(i).map((t) => t.text + (t.count > 1 ? t.count : '')).join(''));
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    let done = false;
    if (toks[i].kind === 'other') depth += toks[i].text === '(' ? 1 : toks[i].text === ')' ? -1 : 0;
    for (const name of FORMULA_GROUPS) {
      let text = '', j = i;
      while (j < toks.length && text.length < name.length) {
        const t = toks[j];
        // (the Me of C5Me5 is an abbreviation of its own)
        if (t.kind !== 'el' && !(t.kind === 'nick' && t.text === 'Me' && name === 'C5Me5')) break;
        const plus = t.charge === '+' && name.endsWith('+') ? '+' : '';
        const piece = t.text + (t.count > 1 || t.explicit ? t.count : '') + plus;
        if (!name.startsWith(text + piece)) break;
        text += piece;
        j++;
        // (a charge only on its last atom)
        if (t.charge && text !== name) { text = ''; break; }
      }
      // (NC5Me5 is a pyridine, not an amine, wherever it is in the label: Pd(NC5Me5)2Cl2)
      if (text !== name || (name === 'C5Me5' && out[out.length - 1]?.text === 'N')) continue;
      const next = toks[j], prev = out[out.length - 1];
      // (nor is C5Me5N, with nothing more on its nitrogen)
      if (name === 'C5Me5' && next?.text === 'N' && next.count === 1 && !next.charge && (!toks[j + 1] || toks[j + 1].text === ')')) continue;
      // (a chain group only at the end of the label or its brackets: the CN of CNtBu, an isocyanide, is C then N)
      // (but for one on a phenylene, written first: the NO2 of 4-NO2C6H4; not an aryl isocyanide's CN on a metal, Ni(CNC6H4Me)4)
      if (!FORMULA_RINGS.test(name) && next && !(next.kind === 'other' && next.text === ')') && !(ON_RING.has(name) && startsGroup(out) && isC6H4(toks, j, toks[i - 1]?.text === '-') && !(name === 'CN' && prev?.text !== '-' && isMetal(elementNumber(toks[0].text) ?? 0)))
        && !(next.text === '-' && j + 2 === toks.length && PHENYLENE_AT[toks[j + 1].text] !== undefined)) continue;
      // not an amine (CNH2), nor after a count (the N3 of C3N3Cl3, a ring of three C and three N)
      if (next && next.kind === 'el' && next.text === 'H') continue;
      // (hydrogens written first are the first atom's, as on the left of a bond: H2NCO is H2N–C=O)
      if (name !== 'N2+' && out.length && out.every((t) => t.kind === 'el' && t.text === 'H')) continue;
      // (after O2 or S2 of a sulfonyl or a halogen count, CF2CN or SO2N3, it is still the group)
      if (prev && prev.kind === 'el' && prev.text !== 'H' && prev.count > 1 && !['O', 'S'].includes(prev.text) && !oneBond(elementNumber(prev.text) ?? 0)
        // (nor after an azo group's N2, PhN2C6H4OMe or C6H5N2C6H5)
        && !(prev.text === 'N' && prev.count === 2 && (FORMULA_RINGS.test(name) || (name === 'CN' && out.length > 1)))) continue;
      out.push({ kind: 'nick', text: name, count: 1, charge: name.endsWith('+') ? '' : toks[j - 1].charge, ...(toks[i].at !== undefined ? { at: toks[i].at } : {}) });
      i = j - 1;
      done = true;
      break;
    }
    // (NCMe), (NCCH3) or (NCPh) in brackets: a nitrile written from its N, the atom a metal
    // holds, as in PdCl2(NCMe)2 (one molecule, N≡C–CH3, as MeCN is), not an N–C chain with room left on the C
    // (one Me only: (NCMe3)2 is a tert-butylimido, N–CMe3, not acetonitrile)
    const [o1, n1, c1, o2] = [toks[i], toks[i + 1], toks[i + 2], toks[i + 3]];
    const plainEl = (t: Token | undefined, sym: string, count = 1) => t?.kind === 'el' && t.text === sym && t.count <= count && !t.charge && !t.mass;
    const one = (name: string) => o2?.kind === 'nick' && o2.text === name && o2.count <= 1 && !o2.charge;
    const [nitrile, long]: [string, number] = one('Me') ? ['NCMe', 1] : one('Ph') ? ['PhCN', 1] : plainEl(o2, 'C') && toks[i + 4]?.kind === 'el' && toks[i + 4].text === 'H' && toks[i + 4].count === 3 && !toks[i + 4].charge ? ['NCMe', 2]
      // (the same of propionitrile, isobutyronitrile, pivalonitrile and deuterated acetonitrile)
      : one('Et') ? ['NCEt', 1] : one('Bn') ? ['NCBn', 1] : one('iPr') || one('i-Pr') ? ['NCiPr', 1] : one('tBu') || one('t-Bu') ? ['NCtBu', 1] : plainEl(o2, 'C') && plainEl(toks[i + 4], 'D', 3) && toks[i + 4].count === 3 ? ['NCCD3', 2] : ['', 0];
    const shut = long ? toks[i + 3 + long] : undefined;
    if (!done && long && o1.kind === 'other' && o1.text === '(' && plainEl(n1, 'N') && plainEl(c1, 'C') && shut?.kind === 'other' && shut.text === ')') {
      out.push(o1, { kind: 'nick', text: nitrile, count: 1, charge: '', ...(n1!.at !== undefined ? { at: n1!.at } : {}) });
      i += 2 + long;
      done = true;
    }
    // (C2H4), (CH2=CH2) and (H2C=CH2) in brackets on a metal, Zeise's KPtCl3(C2H4): ethylene, held by its π-bond
    if (!done && o1.kind === 'other' && o1.text === '(' && n1?.kind === 'el' && (n1.text === 'C' || n1.text === 'H')) {
      const h = (t: Token | undefined, k: number) => t?.kind === 'el' && t.text === 'H' && t.count === k && !t.charge, end = (t: Token | undefined) => t?.kind === 'other' && t.text === ')';
      const long = plainC2H4(n1, c1) && end(o2) ? 2
        : plainEl(n1, 'C') && h(c1, 2) && o2?.kind === 'other' && o2.text === '=' && plainEl(toks[i + 4], 'C') && h(toks[i + 5], 2) && end(toks[i + 6]) ? 5
          : h(n1, 2) && plainEl(c1, 'C') && o2?.kind === 'other' && o2.text === '=' && plainEl(toks[i + 4], 'C') && h(toks[i + 5], 2) && end(toks[i + 6]) ? 5 : 0;
      // (not between two donors, PdCl2NH(C2H4)NH2 or NaO(C2H4)OH: the chain below)
      const on = long && !(long === 2 && depth === 1 && ethyleneAt(i)) && !between(out[out.length - 1], toks[i + long + 2], nitrileFirst(out)) ? metalBeside(out) ?? (!out.length && transition(toks[i + long + 2]) ? 'd' : ['B', 'Si'].includes(out[out.length - 1]?.text ?? '') && !toks[i + long + 2] ? 'main' : null) : null;
      if (on === 'd') {
        out.push(o1, { kind: 'nick', text: ETHYLENE, count: 1, charge: '' });
        i += long;
        done = true;
      } else if (on) {
        // (on a main-group metal, Al(C2H4), it is neither: not read)
        out.push(o1, { kind: 'other', text: '?', count: 1, charge: '' });
        i += long;
        done = true;
      }
    }
    // (else a link of two CH2, ethane-1,2-diyl, as C2H4 is without brackets: O(C2H4)OMe, and the end of a unit, (OC2H4)2OH)
    const unit = plainC2H4(n1, c1) && o1.kind === 'other' && o1.text === '(' ? 1 : plainC2H4(o1, n1) && c1?.kind === 'other' && c1.text === ')' && out.length > 0 ? 0 : -1;
    if (!done && unit >= 0 && !(unit === 1 && depth === 1 && ethyleneAt(i)) && toks[i + unit + 2]?.kind === 'other' && toks[i + unit + 2].text === ')') {
      const at = toks[i + unit].at !== undefined ? { at: toks[i + unit].at } : {};
      if (unit) out.push(o1);
      for (let k = 0; k < 2; k++) out.push({ kind: 'el', text: 'C', count: 1, charge: '', ...at }, { kind: 'el', text: 'H', count: 2, charge: '', ...at });
      i += unit + 1;
      done = true;
    }
    // (CH3CN) in brackets: acetonitrile too, held by its N, as (MeCN) is
    if (!done && o1.kind === 'other' && o1.text === '(' && plainEl(n1, 'C') && c1?.kind === 'el' && c1.text === 'H' && c1.count === 3 && !c1.charge && plainEl(o2, 'C') && plainEl(toks[i + 4], 'N')
      && toks[i + 5]?.kind === 'other' && toks[i + 5].text === ')') {
      out.push(o1, { kind: 'nick', text: 'MeCN', count: 1, charge: '' });
      i += 4;
      done = true;
    }
    // (hydrogen cyanide, piperidine or pyrrolidine written as a formula on a transition metal: a ligand of its own, as (py) is)
    if (!done && onMetal && depth === 1 && o1.kind === 'other' && o1.text === '(') {
      const end = toks.findIndex((t, k) => k > i && t.kind === 'other');
      const inside = end > i && end - i < 6 && toks[end].text === ')' ? toks.slice(i + 1, end) : [];
      const whole = inside.every((t) => !t.charge && !t.mass) ? WHOLE_ON_METAL[inside.map((t) => t.text + (t.count > 1 ? t.count : '')).join('')] : undefined;
      if (whole) {
        out.push(o1, { kind: 'nick', text: whole, count: 1, charge: '', ...(inside[0].at !== undefined ? { at: inside[0].at } : {}) });
        i = end - 1;
        done = true;
      }
    }
    // ((C2H4) on a transition metal: an ethylene, a ligand of its own, not a chain's CH2CH2: Rh(C2H4)2Cl)
    if (!done && depth === 1 && ethyleneAt(i) && o1.kind === 'other' && o1.text === '(' && plainEl(n1, 'C', 2) && n1!.count === 2 && c1?.kind === 'el' && c1.text === 'H' && c1.count === 4 && !c1.charge && !c1.mass && o2?.kind === 'other' && o2.text === ')') {
      out.push(o1, { kind: 'nick', text: 'η2-C2H4', count: 1, charge: '', ...(n1!.at !== undefined ? { at: n1!.at } : {}) });
      i += 2;
      done = true;
    }
    // ((C2H4) between two groups, HO(C2H4)OH and Ph2P(C2H4)PPh2: a chain of that many CH2, not a CHMe with both on one carbon)
    if (!done && o1.kind === 'other' && o1.text === '(' && n1?.kind === 'el' && n1.text === 'C' && n1.count > 1 && n1.count <= 20 && !n1.charge && !n1.mass && c1?.kind === 'el' && c1.text === 'H' && c1.count === 2 * n1.count && !c1.charge && !c1.mass
      && o2?.kind === 'other' && o2.text === ')' && o2.count >= 1 && n1.count * o2.count <= 20 && !(o2.count > 1 && ringEnds(i + 4)) && !o2.charge && between(out[out.length - 1], toks[i + 4], nitrileFirst(out))) {
      // budget: 20 at most (above)
      for (let k = 0; k < n1.count * o2.count; k++) out.push({ ...n1, count: 1, ...(k ? { at: undefined } : {}) }, { ...c1, count: 2, ...(k ? { at: undefined } : {}) });
      i += 3;
      depth--;
      done = true;
    }
    // (NC) in brackets: an isocyano group on the atom written before it, CH(NC)Me, else a cyano group written from the other end, (NC)2CH
    if (!done && o1.kind === 'other' && o1.text === '(' && n1?.kind === 'el' && n1.text === 'N' && n1.count <= 1 && !n1.charge && c1?.kind === 'el' && c1.text === 'C' && c1.count <= 1 && o2?.kind === 'other' && o2.text === ')') {
      // (a label that starts with an (NC), (NC)2C=C(NC)2 or (NC)CH2CH2(NC), is written from that end: nitriles all round)
      const next = toks[i + 4], fromNitrile = toks[0]?.text === '(' && toks[1]?.text === 'N' && toks[2]?.text === 'C' && toks[3]?.text === ')';
      const what = c1.charge || fromNitrile ? 'CN' : bracketedNC(out, !!next && next.text !== ')');
      out.push(o1, what ? { kind: 'nick', text: what, count: 1, charge: c1.charge, ...(n1.at !== undefined ? { at: n1.at } : {}) } : { kind: 'other', text: '?', count: 1, charge: '' });
      i += 2;
      done = true;
    }
    // (OHCC6H4: the CHO of an aldehyde on the ring, written from its other end)
    if (!done && plainEl(o1, 'O') && n1?.kind === 'el' && n1.text === 'H' && n1.count <= 1 && !n1.charge && plainEl(c1, 'C') && startsGroup(out) && isC6H4(toks, i + 3, toks[i - 1]?.text === '-')) {
      out.push({ kind: 'nick', text: 'CHO', count: 1, charge: '', ...(o1.at !== undefined ? { at: o1.at } : {}) });
      i += 2;
      done = true;
    }
    if (!done) out.push(toks[i]);
  }
  return phenylenePosition(out);
}

/** The atom of a phenylene, counted from the one that joins it, that each way of writing its position names. */
const PHENYLENE_AT: Record<string, number | undefined> = { 2: 1, o: 1, 3: 2, m: 2, 4: 3, p: 3 };

/** A label's text without the position written for its C6H4 (phenylenePosition), 4-MeC6H4SO3H as MeC6H4SO3H: the same formula. */
export function withoutRingPlace(text: string): string {
  const toks = tokenize(text), kept = new Set(formulaGroups(toks).map((t) => t.at));
  return toks.some((t) => t.kind === 'other' && /^[234omp]$/.test(t.text) && !kept.has(t.at)) ? text.replace(/^([234omp]-[^-]+)-(?=C6H4)/, '$1').replace(/^(C6H4[^-]+)-[234omp]$/, '$1').replace(/^[234omp]-|(C6H4)-[234omp]-|(C6H4\()[234omp]-|(\()[234omp]-/, '$1$2$3') : text;
}

/**
 * A phenylene with its position written (4-MeC6H4, p-MeOC6H4CH2, 3-BrC6H4SO2, C6H4-4-Me, C6H4(2-Me)): the
 * position put on the C6H4 and taken out of the tokens, so the rest is read as it is without one. Left as it
 * is, not read, with more than one C6H4 or position, or any other number.
 */
function phenylenePosition(toks: Token[]): Token[] {
  const ring = (t: Token | undefined) => t?.kind === 'nick' && t.text === 'C6H4';
  const other = (t: Token | undefined, text: string) => t?.kind === 'other' && t.text === text && !t.charge;
  // (written last too, C6H4Me-4)
  const end = toks.length - 1, last = end > 2 && toks[end].kind === 'other' && other(toks[end - 1], '-') && ring(toks[0]) && !toks[end].charge ? PHENYLENE_AT[toks[end].text] : undefined;
  // (not after an atom with bonds left over, C6H4O-4 and C6H4NC-4, which would be given hydrogens)
  const [x, w] = [toks[end - 2], toks[end - 3]], open = x?.kind === 'el' && /^(?:C|N|O|P|S|Si|B)$/.test(x.text) && !(x.text === 'O' && w?.kind === 'el' && w.text === 'H');
  if (last !== undefined && !open && !toks.slice(1, end - 1).some((t) => ring(t) || other(t, '-'))) return toks.slice(0, end - 1).map((t, i) => (i ? t : { ...t, far: last }));
  const at = (k: number) => (toks[k]?.kind === 'other' && !toks[k].charge && other(toks[k + 1], '-') ? PHENYLENE_AT[toks[k].text] : undefined);
  const places = toks.map((_, k) => k).filter((k) => at(k) !== undefined);
  const rings = toks.map((_, k) => k).filter((k) => ring(toks[k]));
  if (places.length !== 1 || rings.length !== 1) return toks;
  const [k] = places, [c] = rings;
  // (before the group on the ring, at the start of the label or of its brackets, or straight after the ring)
  const dash = other(toks[c + 1], '-') && k === c + 2;
  // (what is between the position and the ring, looked at in one pass: copying the tokens inside
  // the test read a long label in time growing with its length squared)
  let opened = false, closed = false;
  for (let j = k; j < c; j++) { if (other(toks[j], '(')) opened = true; if (toks[j].text === ')') closed = true; }
  const before = k < c && (k === 0 || other(toks[k - 1], '(')) && !(opened && !closed);
  if (!before && !dash && !(other(toks[c + 1], '(') && k === c + 2)) return toks;
  // (4-Me-C6H4: with a dash after the group too)
  const drop = new Set(dash ? [c + 1, k, k + 1] : before && c > k + 2 && other(toks[c - 1], '-') ? [k, k + 1, c - 1] : [k, k + 1]);
  return toks.map((t, i) => (i === c ? { ...t, far: at(k) } : t)).filter((_, i) => !drop.has(i));
}

/** The sign typed at a label's end after a letter, as 1 or -1, NaCl−; 0 for none. */
const typedSign = (label: string): number => (/[A-Za-z\d)][-−⁻]$/.test(label) ? -1 : /[A-Za-z\d)][+⁺]$/.test(label) ? 1 : 0);

/** A label read: its graph, atoms with too many bonds, and the atom each element token made (LabelBuilder.pos). */
/** `dianion`: the graph has a phosphate's 2− on its oxygens (phosphateDianion). `oxyanion`: it is read from the O or S that takes a − beside it (chargedOxyanion). */
interface LabelRead { g: MiniGraph | null; over: OverValent[]; dianion?: true; oxyanion?: true; /** Rings of diols or oxalates closed on an atom that has the charge set beside the label. */ chelated?: true; /** An alkali metal's salt with a charge beside it, which could be of either ion. */ chargedSalt?: true; pos?: Map<number, number>; written?: Set<number>; doubt?: LabelDoubt; salt?: Set<number>; /** A carbon on the label's metal is given hydrogens the text doesn't have. */ carbon?: boolean }

/** What says that a label may have been read wrongly: hydrogens it doesn't write (Me2CHX joined by its X), or two of its oxygens joined to each other. */
export type LabelDoubt = 'hydrogens' | 'oxygens' | 'open' | 'state' | 'ion' | 'cluster' | 'halogen' | 'cation';

const graphCache = new Map<string, LabelRead>();

/** An element list such as [Cl, Br, I] (or [Rh]): any one of these, left out of the formula. */
export function isElementList(label: string): boolean {
  return elementListOf(label) !== null;
}

/** The elements of an element list ([Cl, Br], [ Cl,Br ]), spaces trimmed, or null when it is not one. */
export function elementListOf(label: string): string[] | null {
  const m = /^\[(.*)\]$/.exec(label.trim());
  const els = m ? m[1].split(',').map((x) => x.trim()) : null;
  return els && els.every((x) => elementNumber(x) !== undefined) ? els : null;
}

/**
 * Whole labels read as the species they are, whose text alone would be a loose or chained count of
 * atoms: triiodide, tribromide, dioxygenyl, and the diborons, one diol on each boron. (Tribromide is
 * Br− and Br2 side by side: the chemistry engine takes no bromine with two bonds, as it takes iodine's.)
 */
const WHOLE_FORMULAS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  // (hydrazoic, isocyanic and isothiocyanic acid, whose one hydrogen ends the text)
  N3H: 'N=[N+]=[N-]', OCNH: 'N=C=O', SCNH: 'N=C=S',
  // (cyanogen azide, and diazomethane with deuterium)
  N3CN: 'N(=[N+]=[N-])C#N', NCN3: 'N(=[N+]=[N-])C#N', CD2N2: 'C([2H])([2H])=[N+]=[N-]', CHDN2: 'C([2H])=[N+]=[N-]', CDHN2: 'C([2H])=[N+]=[N-]',
  'I3-': '[I-](I)I', 'Br3-': '[Br-].BrBr', 'O2+': '[O+]=[O]',
  // (the 1,4-dioxane complex of germanium dichloride, as its two parts: the Ge(II) has no hydrogen)
  ...Object.fromEntries(['Cl', 'Br'].flatMap((x) => [`Ge${x}2(dioxane)`, `Ge${x}2·dioxane`, `Ge${x}2•dioxane`, `Ge${x}2(1,4-dioxane)`, `Ge${x}2·1,4-dioxane`, `Ge${x}2•1,4-dioxane`, `Ge${x}2·(dioxane)`, `${x}2Ge(dioxane)`, `${x}2Ge(1,4-dioxane)`].map((name) => [name, `[Ge](${x})${x}.C1COCCO1`]))),
  B2pin2: 'B1(OC(C)(C)C(C)(C)O1)B1OC(C)(C)C(C)(C)O1', 'B2(pin)2': 'B1(OC(C)(C)C(C)(C)O1)B1OC(C)(C)C(C)(C)O1',
  B2cat2: 'B1(Oc2ccccc2O1)B1Oc2ccccc2O1', 'B2(cat)2': 'B1(Oc2ccccc2O1)B1Oc2ccccc2O1',
});

/**
 * Whole molecules typed as labels that read atom by atom would be a chain with hydrogens the text doesn't write: hydrogen
 * cyanide, pyridine, piperidine, pyrrolidine and THF, their N or O, which gives a metal its pair, first. On one atom they have
 * no bond to give either, and are flagged. Between two atoms
 * they are the linkers they were: HCN is CH=N, and C4H8NH a chain with an NH.
 */
const WHOLE_ALONE: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  HCN: 'N#C', NCH: 'N#C', C5H5N: 'N1=CC=CC=C1', NC5H5: 'N1=CC=CC=C1', C5H10NH: '[NH]1CCCCC1', HNC5H10: '[NH]1CCCCC1', NHC5H10: '[NH]1CCCCC1',
  C4H8NH: '[NH]1CCCC1', HNC4H8: '[NH]1CCCC1', NHC4H8: '[NH]1CCCC1', OC4H8: 'O1CCCC1',
  // (the deuterated solvents by their formulas, and sulfuric acid)
  ...Object.fromEntries(['C5D5N', 'NC5D5'].map((name) => [name, 'N1=C([2H])C([2H])=C([2H])C([2H])=C1[2H]'])), ...Object.fromEntries(['C4D8O', 'OC4D8'].map((name) => [name, 'O1C([2H])([2H])C([2H])([2H])C([2H])([2H])C1([2H])[2H]'])),
  C7D8: 'C([2H])([2H])([2H])c1c([2H])c([2H])c([2H])c([2H])c1[2H]', D2SO4: 'O([2H])S(=O)(=O)O[2H]', DOOCH: 'C(=O)O[2H]', HCOOD: 'C(=O)O[2H]',
});

/** Whether a label on its own is such a whole molecule, with no bond to give. */
export const isWholeAlone = (label: string): boolean => WHOLE_ALONE[label] !== undefined && !NICKNAMES[label];

/** Hydrogen sulfite, hydrogen phosphonate (the P–H form of H2PO3−) and the sulfinic acid's anion, with no bond to a structure (IUPAC Red Book 2005, table IR-8.1). */
const ACID_IONS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  'HSO3-': 'S(=O)(O)[O-]', 'H2PO3-': '[O-][PH](=O)O', 'SO2H-': '[SH](=O)[O-]', 'O2SH-': '[SH](=O)[O-]',
});

/** I3 and Br3 whose − is kept beside the label: the atoms of I3− and Br3−, the one the charge goes on first (atomLabelGraph). */
const BARE_IONS: Record<string, MiniGraph | undefined> = Object.assign(Object.create(null) as Record<string, MiniGraph>, {
  I3: parseSmiles('I(I)I'), Br3: parseSmiles('Br.BrBr'),
});

const ALKALI = new Set(['Li', 'Na', 'K', 'Rb', 'Cs', 'Fr']);

/** Whether a borate's boron has one carbon and no other atom but F and O. */
const organoborate = (g: MiniGraph): boolean => {
  const at = g.atoms.findIndex((a) => a.z === 5), on = g.bonds.filter((b) => b.a === at || b.b === at).map((b) => g.atoms[b.a === at ? b.b : b.a]);
  return on.filter((a) => a.dummy || a.z === 6).length === 1 && on.every((a) => a.dummy || [6, 8, 9].includes(a.z));
};

/** `link`: read to find a bond at each end of it (linkRead), as Me2CO is –CMe2–O– between two atoms, not acetone. */
/**
 * A label whose charge is typed raised at its end, or with an en dash for its sign, written as the reading has it:
 * (PPh3)2Pd²⁺ as (PPh3)2Pd2+, Fe⁺ as Fe+, (CO)4Fe2– as (CO)4Fe2−. Each character stands for one, so the places of
 * the label's characters stay as they were (labelAtomAt). A raised mass before a symbol, ¹⁸O⁻, keeps its own place.
 */
export function chargeOnTheLine(label: string): string {
  // (CuNH32⁺: its count stays the ammines' once the sign is on the line)
  if (!NICKNAMES[label]) label = raisedCount(label);
  // (an element on its own with its charge typed raised, Na⁺ or Fe²⁺, is that element with that charge, which the
  // readers and the writers take from the text as it is typed (raisedIon): it is left as it is)
  if (/^[A-Z][a-z]?[⁰¹²³⁴-⁹]{0,2}[⁺⁻]\s*$/.test(label) && elementNumber(/^[A-Z][a-z]?/.exec(label)![0]) !== undefined) return label;
  // (an element with its digit on the line and only its sign raised, Fe3⁺ or Pr3⁺, is that element's ion too
  // (oneAtomsCharge): the digit counts no atoms there, so the label is left as it is typed)
  if (oneAtomsCharge(label.trim())) return label;
  // (the sign typed on the line after raised digits, (CO)4Fe²– or SO4²−, as a file or a text box may have it)
  // (a sign typed several times over, (CO)4Fe⁻⁻ or SO4⁻⁻, is that charge: every one of them comes down together)
  const end = /([⁰¹²³⁴-⁹]{0,3})([⁺⁻]{1,9})(\s*)$/.exec(label) ?? /([⁰¹²³⁴-⁹]{1,3})([+\-−–])(\s*)$/.exec(label);
  // (digits after a closing bracket, Pd(PPh3)²⁺ or [Fe(CN)5(H2O)]²⁻, would count the ligands in it or the
  // brackets' own groups once they are on the line: the charge stays raised and is read where it is typed)
  if (end && end[1] && /[)\]]\s*$/.test(label.slice(0, end.index))) return label;
  // (an abbreviation with a raised charge, Pr³⁺, Ar⁺ or Ts⁺, is the element's ion or the group's, which the
  // writers and the formula read as it is typed: written on the line its digit would count groups)
  if (end && NICKNAMES[label.slice(0, end.index).trim()]) return label;
  // (raised digits count whatever stands before them once they are on the line: the chlorides of Co(NH3)5Cl²⁺, the
  // ammines of Co(NH3)5NH3³⁺, the methyls of Co(NH3)5Me²⁺, the hydrogens of C8H8²⁻. Only a metal's own symbol at the
  // end takes no count after it, (CO)4Fe²⁻, so that charge alone is written on the line as the readers take it)
  const metalEnd = end && end[1] ? /([A-Z][a-z]?)\s*$/.exec(label.slice(0, end.index)) : null;
  const metalSymbol = metalEnd && !GROUP_LIKE.has(metalEnd[1]) && isMetal(elementNumber(metalEnd[1]) ?? 0);
  if (end && end[1] && !metalSymbol) return label;
  if (end) return label.slice(0, end.index) + [...end[1]].map((d) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d))).join('') + [...end[2]].map((c) => (c === '⁺' || c === '+' ? '+' : '-')).join('') + end[3];
  // (an en dash after the digit of a charge, (CO)4Fe2–: a minus. One after a group, Me– or MeO–, is a bond's line or a
  // hyphen the writing turned into a dash, and is left as it is)
  return label.replace(/(\d)–(\s*)$/, '$1-$2');
}

/**
 * A label written as the label reader reads it: its charge on the line where it is typed raised, a geometry before a
 * complex taken off, and square brackets the reading knows written as round ones. For the readers that take the label
 * as text, the electron count and isMetalLabel, so that they read it as readLabel and readSpecies do. `boxed` false
 * keeps the square brackets for a reader that has its own rules for them, as the electron count has.
 */
export function labelAsRead(label: string, boxed = true): string {
  const t = chargeOnTheLine(label).trim();
  const geo = NICKNAMES[t] || !holdsMetal(t) ? null : /^(?:cis|trans|fac|mer)-(?=[A-Z[(])/.exec(t);
  const body = geo ? t.slice(geo[0].length) : t;
  // (an ion in square brackets with its charge after them, [Fe(CN)6]3−, as it is read without them: Fe(CN)63−)
  const box = boxed ? /^\[([^[\]]{1,80})\]([2-8]?[+\-−])$/.exec(plainSigns(body)) : null;
  return box ? box[1] + box[2] : (boxed ? boxedLabel(body) : null) ?? body;
}

/** A di-tert-butylphosphide after another metal, Pd(o-Tol)PtBu2, which no platinum is meant by, and SF6 on a metal, no ligand. */
const UNTOLD = /^(?:Pd|Ni|Rh|Ir|Ru|Au|Cu|Co|Fe)\S{0,40}(?:PtBu2$|SF6)/;

/**
 * A label with ethylene in brackets and an alkali metal, read with that metal bonded covalently or the ethylene opened
 * to a carbanion: PtCl3(CH2=CH2)K or K((C2H4)PtCl3). The metal is a cation there, so the reading is wrong: not read.
 */
function brokenEthyleneSalt(label: string, g: MiniGraph): boolean {
  if (!/\((?:C2H4|CH2=CH2|H2C=CH2)\)/.test(label)) return false;
  const alkali = new Set([3, 11, 19, 37, 55]);
  if (!g.atoms.some((a) => alkali.has(a.z)) || !g.atoms.some((a) => isMetal(a.z) && !alkali.has(a.z))) return false;
  if (g.bonds.some((b) => alkali.has(g.atoms[b.a].z) || alkali.has(g.atoms[b.b].z))) return true;
  // (the ethylene still whole: a C=C with no other carbon on it and no charge; a ligand written after it without brackets,
  // KPtCl3(C2H4)NH3, was joined to one of its carbons)
  const carbons = (k: number) => g.bonds.filter((b) => (b.a === k && g.atoms[b.b].z === 6) || (b.b === k && g.atoms[b.a].z === 6)).length;
  return !g.bonds.some((b) => b.order === 2 && [b.a, b.b].every((k) => g.atoms[k].z === 6 && !g.atoms[k].charge && carbons(k) === 1));
}

/**
 * A tris(pyrazolyl)borate beside the one metal it is on, TpCu(CO): its boron's − is the ligand's, and the metal has a + for each, so the label
 * has the charge it writes and none of its own. The graph itself where there is none.
 */
function scorpionateSalt(g: MiniGraph): MiniGraph {
  const borates = g.atoms.flatMap((a, i) => (a.z === 5 && a.charge === -1 && g.bonds.filter((b) => (b.a === i || b.b === i) && g.atoms[b.a + b.b - i].z === 7).length === 3 ? [i] : []));
  const every = borates.length ? g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : [])) : [];
  // (the iron of a ferrocene in a ligand, TpRuCl(dppf), has its own charge and is not the one the borate is on)
  const apart = every.filter((i) => !(g.atoms[i].z === 26 && g.atoms[i].charge === 2 && !g.bonds.some((b) => b.a === i || b.b === i))), metals = apart.length ? apart : every;
  // (an alkali metal's salt of a complex, KTpMo(CO)3: its own + balances the borate, and the complex's metal is neutral)
  const alkali = metals.filter((i) => ALKALI.has(SYMBOLS[g.atoms[i].z]));
  // (a ring's nitrogen that was given a − for the alkali metal; not an azide's, beside its N+)
  const freed = (a: MiniAtom, i: number): boolean => a.z === 7 && a.charge === -1 && !g.bonds.some((b) => (b.a === i || b.b === i) && g.atoms[b.a + b.b - i].charge > 0);
  if (metals.length === 2 && alkali.length === 1 && borates.length === 1) return { atoms: g.atoms.map((a, i) => (i === alkali[0] ? { ...a, charge: 1 } : freed(a, i) ? { ...a, charge: 0 } : a)), bonds: g.bonds.filter((b) => b.a !== alkali[0] && b.b !== alkali[0]) };
  // (an alkali metal's own + was given to a nitrogen of the ring)
  return metals.length === 1 ? { ...g, atoms: g.atoms.map((a, i) => (i === metals[0] ? { ...a, charge: ALKALI.has(SYMBOLS[a.z]) ? borates.length : a.charge + borates.length } : ALKALI.has(SYMBOLS[g.atoms[metals[0]].z]) && freed(a, i) ? { ...a, charge: 0 } : a)) } : g;
}

/** Tin(II) or lead(II) with a scorpionate, TpSnCl: its + balances the borate's −, and it has a lone pair, no hydrogens. */
function bareTetryl(g: MiniGraph): MiniGraph {
  const open = (a: MiniAtom): boolean => (a.z === 50 || a.z === 82) && a.charge === 1 && a.hCount === undefined, borate = (i: number): boolean => g.atoms[i].z === 5 && g.atoms[i].charge === -1 && g.bonds.filter((b) => (b.a === i && g.atoms[b.b].z === 7) || (b.b === i && g.atoms[b.a].z === 7)).length > 1;
  return g.atoms.some(open) && g.atoms.some((_, i) => borate(i)) ? { ...g, atoms: g.atoms.map((a) => (open(a) ? { ...a, hCount: 0 } : a)) } : g;
}

/** A germylene, Ge(N(SiMe3)2)2 or Ge(OtBu)2, its germanium with two groups by N, O, S or a CH(SiMe3)2 and no hydrogens, as Sn(N(SiMe3)2)2 is (J. Chem. Soc., Dalton Trans. 1976, 2268). */
function germylene(g: MiniGraph): MiniGraph {
  const near = (i: number): number[] => g.bonds.flatMap((b) => (b.order !== 1 ? [] : b.a === i ? [b.b] : b.b === i ? [b.a] : []));
  const silylAlkyl = (i: number): boolean => g.atoms[i].z === 6 && near(i).filter((k) => g.atoms[k].z === 14).length === 2;
  const at = g.atoms.findIndex((a, i) => a.z === 32 && a.hCount === undefined && !a.charge && g.bonds.filter((b) => b.a === i || b.b === i).length === 2
    && near(i).length === 2 && near(i).every((k) => [7, 8, 16].includes(g.atoms[k].z) || silylAlkyl(k)));
  return at < 0 ? g : { ...g, atoms: g.atoms.map((a, i) => (i === at ? { ...a, hCount: 0 } : a)) };
}

/** The bonds an atom has when it is full, so that a − typed after it isn't its own: the carbon of CH3−, the O of CH2OMe−, the F of CF3−. */
const FULL: Record<number, number> = { 6: 4, 7: 3, 8: 2, 9: 1, 14: 4, 15: 3, 16: 2, 17: 1, 35: 1, 53: 1 };
/**
 * A charge typed at the end of a complex whose last ligand is an alkyl, PtCl3CH3−, PtCl3CF3− or PtCl(CH2)3Ph−: on the metal, as in PtCl3Me− and
 * PtCl3(CH3)−, not on the alkyl's last atom, which has every bond it takes. A carbon with a bond still to make keeps it, PtCl2CH2CH2− or CpFe(CO)2CHPh+.
 */
function complexCharge(label: string, r: LabelRead): LabelRead {
  const g = r.g!, k = g.atoms.findIndex((a) => a.charge), at = g.atoms[k];
  if (k < 0 || at.dummy || at.aromatic || !/[+\-−⁺⁻]\]?$/.test(label) || g.atoms.some((a, i) => i !== k && a.charge)) return r;
  const metals = g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : [])), column = metals.length === 1 ? groupNumber(g.atoms[metals[0]].z) ?? 0 : 0;
  // (a metal of groups 13 to 15 may be on a carbanion, Me3SnCHPh−, and one of group 1 is a salt's; and a halide of the metal itself is read above)
  if (column < 2 || column > 12 || (at.charge > 0 && at.z !== 6)) return r;
  const beside = (i: number) => g.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
  if (at.z !== 6 && at.z !== 14 && beside(k).includes(metals[0])) return r;
  const used = (i: number) => valenceOfBonds(g.bonds.filter((b) => b.a === i || b.b === i).map((b) => (b.order === 9 ? 1 : b.order)), g.atoms[i].z) + (g.atoms[i].hCount ?? 0);
  // (its own ligand, each atom of which must be full; a methyl or butyl known by its name has its hydrogens)
  const ligand = new Set([k]);
  for (const i of ligand) for (const n of beside(i)) if (n !== metals[0]) ligand.add(n); // bounded: each atom of the label once
  const full = (i: number): boolean => { const a = g.atoms[i]; return a.dummy || a.aromatic || (a.z === 6 && a.hCount === undefined && !r.written?.has(i) ? used(i) <= 4 : used(i) === FULL[a.z] || (a.z === 16 || a.z === 15 ? used(i) > FULL[a.z] : i !== k && a.z !== 6)); };
  // (nor where it is read on a phosphine that the metal holds, PtHPMe3COMe+: the reading is of no such complex, so the charge isn't moved to make it one)
  if ([...ligand].some((i) => (g.atoms[i].z === 15 || g.atoms[i].z === 33) && beside(i).includes(metals[0]) && used(i) > 4)) return r;
  if (![...ligand].every(full)) return r;
  return { ...r, g: { ...g, atoms: g.atoms.map((a, i) => (i === k ? { ...a, charge: 0 } : i === metals[0] ? { ...a, charge: at.charge } : a)) }, over: r.over.filter((o) => o.atom !== k) };
}

/** An azide, a nitrile or a nitro group at one end and an ammonium at the other, N3CH2CH2NH3 or NCCH2NMe3. */
const FAR_AMMONIUM = /^(?:N3|NC|O2N)(?=C|\()[\w()]{1,40}N(?:H3|H2(?:Me|Et|CH3)|H(?:Me2|Et2|\(CH3\)2)|(?:Me|Et|Bu|nBu|Bn)3|\((?:CH3|Me|Et)\)3)$/;
/**
 * Such a label with its + beside it, or not given one yet, read as it is with the + typed at its end, N3CH2CH2NH3+: the nitrogen has four bonds,
 * and the azide is never a chain of nitrogens. The + is the caller's to add, and without one the four bonds are told. Null for any other label.
 */
function farAmmonium(label: string, ext: number, charge: number): LabelRead | null {
  if (!FAR_AMMONIUM.test(label)) return null;
  const r = buildLabel(`${label}+`, 0), g = r.g, at = g ? g.atoms.findIndex((a, i) => a.z === 7 && a.charge === 1 && g.bonds.every((b) => (b.a !== i && b.b !== i) || (b.order === 1 && !g.atoms[b.a + b.b - i].charge))) : -1;
  if (!g || at < 0 || netCharge(g) !== 1) return null;
  const used = (a: number) => valenceOfBonds(g.bonds.filter((b) => b.a === a || b.b === a).map((b) => b.order), 7) + (g.atoms[a].hCount ?? 0);
  // (on a bond there is no room for it: told on the ammonium's nitrogen)
  const n = used(at) + ext;
  return { ...r, g: { ...g, atoms: g.atoms.map((a, i) => (i === at ? { ...a, charge: 0 } : a)) }, over: n > (charge === 1 ? 4 : 3) ? [{ atom: at, z: 7, used: n, max: charge === 1 ? 4 : 3, h: g.atoms[at].hCount ?? 0 }] : [] };
}

function buildLabel(label: string, ext: number, charge = 0, mass = 0, link = false): LabelRead {
  // (its charge typed first, ⁻O2C or ⁺H3N, as with it last: each character one place further on)
  const lead = NICKNAMES[label] ? null : signLast(label);
  if (lead) { const own = buildLabel(lead, ext, charge, mass, link); return { ...own, ...(own.pos ? { pos: new Map([...own.pos].map(([at, k]) => [at + 1, k])) } : {}) }; }
  if (!NICKNAMES[label]) label = chargeAsUsual(label);
  const ammonium = !link && !mass && ext < 2 && !NICKNAMES[label] ? farAmmonium(label, ext, charge) : null;
  if (ammonium) return ammonium;
  const key = (link ? 'link|' : '') + ext + '|' + charge + '|' + mass + '|' + label;
  let r = graphCache.get(key);
  if (r) return r;
  try {
    // (O2CNa on the way to a longer label, or O2CCH2K: a sodium on that carbon is no compound anyone means)
    r = !NICKNAMES[label] && (/^O2[CS](?:Li|Na|K|Rb|Cs)\d?$/.test(label) || (ext === 0 && /^O2C(?:CH2|\(CH2\)\d{0,4}){1,60}(?:Li|Na|K|Rb|Cs)$/.test(label))) ? { g: null, over: [] } : readLabel(chargeOnTheLine(label), ext, charge, mass, link);
    // (a carboxylate or sulfonate ion on its own, O2CMe−, is the one it is when bonded, not a peroxide with a C⁻)
    // (never one with its cation in it, O2CNa: whether that has a salt's anion is asked of this reading)
    if (ext === 0 && /^O2[CS](?!.*(?:Li|Na|K|Rb|Cs|NH4)\)?\d?$)/.test(label) && r.g?.atoms[0]?.z === 8 && !r.g.atoms[0].charge) {
      const ion = readLabel(chargeOnTheLine(label), 1, charge, mass);
      if (ion.g?.atoms[0]?.z === 8 && ion.g.atoms[0].charge === -1 && ion.g.bonds.every((b) => (b.a && b.b) || [6, 16].includes(ion.g!.atoms[b.a || b.b].z))) r = { ...ion, over: ion.over.filter((o) => o.atom !== 0) };
    }
    // (a substituted ring's C6H3 is no chain of six carbons, NaOC6H3Me2; nor is PtBu2NMe2 on a bond a platinum with two butyls)
    if (r.g && !NICKNAMES[label] && ((/C6H[1-4](?!\d)|C10H[1-6](?!\d)/.test(label) && !r.g.atoms.some((a) => a.aromatic)) || (ext && /^PtBu2N(?:Me2|Et2|H2)$/.test(label)) || UNTOLD.test(label) || twoCompounds(label))) r = { g: null, over: [] };
  } catch (e) {
    // (a label of thousands of atoms, (CH2)1000000, is not read)
    if (!(e instanceof TooBig)) throw e;
    r = { g: null, over: [] };
  }
  if (r.g && brokenEthyleneSalt(label, r.g)) r = { g: null, over: [] };
  if (r.g) r = { ...r, g: bareTetryl(scorpionateSalt(r.g)) };
  if (r.g && !ext && /Ge(?![a-z])/.test(label)) r = { ...r, g: germylene(r.g) };
  if (r.g) r = complexCharge(label, r);
  if (graphCache.size > 2000) graphCache.clear();
  graphCache.set(key, r);
  return r;
}

/**
 * A − typed after a group that is full, the CH3 of CCH3− or the CF3 of CCF3−, in a label with two single bonds to the rest: on
 * the carbon the label starts with, which has the room for it, a cyclopentadienide's or any other carbanion's, as in CMe− (Red Book 2005, IR-10.2.5).
 */
function ringAnion(r: LabelRead): void {
  const g = r.g!, k = g.atoms.findIndex((a) => a.charge), at = g.atoms[k], head = g.atoms[0];
  if (k <= 0 || at.charge !== -1 || at.dummy || g.atoms.some((a, i) => i !== k && a.charge) || head.z !== 6 || head.dummy || head.hCount) return;
  const own = (i: number) => g.bonds.filter((b) => b.a === i || b.b === i);
  if (own(0).length !== 1 || own(0)[0].order !== 1) return;
  const used = valenceOfBonds(own(k).map((b) => b.order), at.z) + (at.hCount ?? 0);
  if (!([6, 14, 32, 50].includes(at.z) ? used === 4 : [9, 17, 35, 53].includes(at.z) && used === 1)) return;
  g.atoms = g.atoms.map((a, i) => (i === k ? { ...a, charge: 0 } : i ? a : { ...a, charge: -1 }));
  r.over = r.over.filter((o) => o.atom !== k);
}

/** A group that ends in an atom with a bond still to make or in an acid, CH2CH2, CONH or CO2H. */
const OPEN_END = /(?:CH2?|NH|PH|BH|SiH2?|SeH|[OS][23]?H|PO[23]|SO[23])$/;
/**
 * A carbon of a cyclopentadienide or another ring with one whole group on it and a − typed at the end of the label, CNMe2−, COMe−, CCO2Me− or CCHO−:
 * the − is the ring carbon's, as the group has every bond it takes. Null for any other label, and for a group that is an acid's or takes the − itself (CCO2H−, COH−).
 */
function ringCarbanion(label: string): MiniGraph | null {
  const rest = /^C((?!H(?![a-z])|C$)[A-Z(].{0,40})[-−]$/.exec(label)?.[1];
  // (not a digit before the sign that may be the charge's, CO2−)
  if (!rest || /^(?:[OS]\d|C$)|\)$/.test(rest)) return null;
  // (only a group with every hydrogen written, not the CONH or CH2CH2 of an amidate or an open chain, which hold the − themselves)
  const read = buildLabel(rest, 1), own = groupWritten(rest);
  if (!own || !read.g || read.over.length || read.doubt || OPEN_END.test(rest) || own.g.atoms.some((a) => a.dummy || isMetal(a.z) || a.z === 2) || netCharge(own.g)) return null;
  // (nor an acid, by its OH, SH or a sulfonamide's NH)
  const on = (i: number) => own.g.bonds.filter((b) => b.a === i || b.b === i).map((b) => own.g.atoms[b.a === i ? b.b : b.a]);
  if (own.g.atoms.some((a, i) => (a.hCount ?? 0) > 0 && (((a.z === 8 || a.z === 16 || a.z === 34) && i > 0) || a.z === 15 || (a.z === 7 && on(i).some((x) => x.z === 16))))) return null;
  return joinedParts({ g: { atoms: [{ z: 6, charge: -1, aromatic: false, dummy: false }], bonds: [] } }, 0, own, 1).g;
}

/**
 * An isocyano group at the end of a chain written from its first atom, CH2CH2NC, MeCH=CHNC or CH(CO2Me)NC: N⁺≡C⁻, not an N-methylamine whose
 * hydrogens no one wrote. Not after a C=O or C=N (CONC, an amide's), nor an N with two groups (Me2NC). Changes `g`.
 */
function isocyanoEnd(label: string, g: MiniGraph, b: LabelBuilder, ext: number): void {
  // (a label that starts with an (NC) is written from that end: its last (NC) is a nitrile too)
  if (mirroredNC(label)) return;
  // (nor one whose hydrogen is written before it, MeHNC or CH3HNC)
  if (!/[^N]NC$/.test(label) || /(?:[a-z)]\d*|H\d*)HNC$/.test(label)) return;
  const c = b.pos.get(label.length - 1), n = b.pos.get(label.length - 2), own = (k: number) => g.bonds.filter((x) => x.a === k || x.b === k);
  if (!c || !n || c < 0 || n < 0) return;
  const [ac, an] = [g.atoms[c], g.atoms[n]], end = own(c), on = own(n);
  if (ac.z !== 6 || an.z !== 7 || ac.charge || an.charge || ac.hCount || an.hCount || end.length !== 1 || end[0].order !== 1 || on.length !== 2 || !on.includes(end[0])) return;
  const to = on.find((x) => x !== end[0])!, r = to.a === n ? to.b : to.a;
  if (to.order !== 1 || g.atoms[r].z !== 6 || own(r).some((x) => x.order === 2 && g.atoms[x.a === r ? x.b : x.a].z !== 6)) return;
  // (nor on a bare C, CNC or CCNC, a skeleton typed without its hydrogens)
  const at = g.atoms[r];
  if (!at.aromatic && at.hCount === undefined && implicitHydrogens(6, valenceOfBonds(own(r).map((x) => x.order), 6) + (r ? 0 : ext || 1), at.charge) > 0) return;
  end[0].order = 3;
  g.atoms[n] = { ...an, charge: 1, hCount: 0 };
  g.atoms[c] = { ...ac, charge: -1, hCount: 0 };
}

/**
 * A − beside a sulfonic, selenonic or phosphonic acid group on its own (SO3H, SeO3H, PO3H2) or a sulfonyl (SO2Ph), whose center has one bond too
 * few: hydrogen sulfite O–S(=O)–OH, a sulfinate O–S(=O)–Ph and hydrogen phosphonate O–PH(=O)–OH (Red Book 2005, table IR-8.1), read from the O that
 * takes the −. Left as it is for any other group.
 */
function sulfiteAnion(r: LabelRead): void {
  const g = r.g, head = g?.atoms[0];
  if (!g || !head || g.atoms.some((a) => a.charge || a.dummy) || head.hCount) return;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0), used = own.reduce((t, b) => t + b.order, 0), far = (b: MiniBond) => b.a + b.b;
  const acid = head.z === 15 && used === 4;
  if (!(acid || ([16, 34, 52].includes(head.z) && used === 5))) return;
  const oxo = own.filter((b) => b.order === 2 && g.atoms[far(b)].z === 8);
  // (a phosphonic acid's OH loses its hydrogen, which goes on the P)
  const loses = acid ? own.find((b) => b.order === 1 && g.atoms[far(b)].z === 8 && !g.bonds.some((x) => x !== b && (x.a === far(b) || x.b === far(b)))) : oxo[0];
  if (!loses || !oxo.length) return;
  const o = far(loses), to = (k: number) => (k === 0 ? o : k === o ? 0 : k);
  const atoms = g.atoms.map((a, i) => (i === o ? { ...a, hCount: undefined } : i === 0 && acid ? { ...a, hCount: 1 } : a));
  r.g = { atoms: atoms.map((_, i) => atoms[to(i)]), bonds: g.bonds.map((b) => ({ ...b, a: to(b.a), b: to(b.b), order: b === loses ? 1 : b.order })) };
  // (the P of H2PO3, whose bonds are counted right now)
  r.over = r.over.filter((x) => !acid || x.atom !== 0).map((x) => ({ ...x, atom: to(x.atom) }));
  if (r.pos) r.pos = new Map([...r.pos].map(([at, k]) => [at, to(k)]));
  if (r.written) r.written = new Set([...r.written].map(to));
  r.oxyanion = true;
}

/**
 * A phosphine oxide, phosphoryl halide, phosphate, their sulfur kin or a sulfoxide typed on its own with its O or S first, OPCl3,
 * OP(OMe)3, SPPh3 or OSMe2: the O or S has no hydrogen written, so its bond is double, O=PCl3, as Cl3PO is read, not a phosphorane's OH.
 */
function oxideFirst(r: LabelRead): void { r.g!.bonds = oxideBonds(r.g!); }

/** The bonds of a graph whose first atom is such an O, S, Se or Te (oxideFirst), its bond double; of any other as they are. */
function oxideBonds(g: MiniGraph): MiniBond[] {
  const [x, y] = g.atoms;
  if (!y || ![8, 16, 34, 52].includes(x.z) || ![15, 16, 33, 34, 51].includes(y.z) || (y.z !== 15 && x.z === y.z) || [x, y].some((a) => a.charge || a.dummy) || x.hCount !== undefined || (y.hCount !== undefined && (y.z !== 15 || !y.hCount))) return g.bonds;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0), on = g.bonds.filter((b) => b.a === 1 || b.b === 1);
  // (a sulfone's or sulfate's, OS(O)Me2, with its other O in brackets)
  const sulfone = y.z !== 16 && y.z !== 34 ? 0 : Number(on.filter((b) => b.order === 2 && g.atoms[b.a === 1 ? b.b : b.a].z === 8).length === 1);
  if (own.length !== 1 || own[0].order !== 1 || !on.includes(own[0]) || on.length + (y.hCount ?? 0) !== ([15, 33, 51].includes(y.z) ? 4 : 3) + sulfone || on.some((b) => b.order !== 1 && !(sulfone && b.order === 2))) return g.bonds;
  return g.bonds.map((b) => (b === own[0] ? { ...b, order: 2 } : b));
}

/** A − typed after an acid's OH, PO(OH)2−, PhP(=O)(OH)− or C(O)(OH)−: on that O, which gives up its hydrogen, not on the P, S or C it is on. */
function acidMinus(r: LabelRead, label: string, ext: number): void {
  const g = r.g!, at = g.atoms.findIndex((a) => a.charge === -1 && [6, 15, 16, 33, 34].includes(a.z));
  if (at < 0) return;
  const own = g.bonds.filter((b) => b.a === at || b.b === at), far = (b: MiniBond) => (b.a === at ? b.b : b.a);
  const oh = own.filter((b) => b.order === 1 && g.atoms[far(b)].z === 8 && g.atoms[far(b)].hCount === 1).pop();
  if (!oh || !own.some((b) => b.order === 2 && g.atoms[far(b)].z === 8)) return;
  g.atoms = g.atoms.map((a, i) => (i === at ? { ...a, charge: 0 } : i === far(oh) ? { ...a, charge: -1, hCount: 0 } : a));
  // (that atom's bonds counted again without the charge)
  const z = g.atoms[at].z, used = valenceOfBonds(own.map((b) => b.order), z) + (g.atoms[at].hCount ?? 0) + (at ? 0 : ext), max = maxValence(z);
  r.over = r.over.filter((o) => o.atom !== at);
  if (max !== undefined && used > max) r.over = [...r.over, { atom: at, z, used, max, h: 0 }];
  // (what is doubtful is what the acid itself leaves open on its one bond, CHPO(OH)2)
  // (alone too, but not a whole acid, MeP(O)(OH)2, which has no bond to give)
  const acid = r.doubt !== 'oxygens' ? buildLabel(label.slice(0, -1), ext || 1) : undefined;
  if (acid && (ext || !acid.over.length)) r.doubt = acid.doubt;
}

/** Whether a graph has the atoms' bonds full where the text wrote them as elements: no atom short of a hydrogen it doesn't write. `joined`: the atom with one more bond. */
function fullAsWritten(g: MiniGraph, written: Set<number> | undefined, joined: number): boolean {
  return ![...written ?? []].some((i) => {
    const a = g.atoms[i], used = valenceOfBonds(g.bonds.filter((b) => b.a === i || b.b === i).map((b) => b.order), a.z) + (i === joined ? 1 : 0);
    return !a.dummy && a.hCount === undefined && implicitHydrogens(a.z, used, a.charge) > 0;
  });
}

/** A part of a label read: its graph, joined by its first atom, and the atom each of its characters made. */
interface Part { g: MiniGraph; pos?: Map<number, number> }

/** A label's text as a group on one bond, or null where it can't be one, has too many bonds or needs hydrogens it doesn't write. */
function groupWritten(text: string): Part | null {
  const { g, over, written, pos } = readLabel(text, 1, 0);
  if (!g?.atoms.length || over.length || !fullAsWritten(g, written, 0)) return null;
  // (a halogen that joins has no other bond, nor a sulfur without =O two more: BrMe2 of HO2CMe2Br is no group)
  const z = g.atoms[0].z, own = g.bonds.filter((b) => b.a === 0 || b.b === 0), h = g.atoms[0].hCount ?? 0;
  if (own.length && ([9, 17, 35, 53].includes(z) || ([16, 34, 52].includes(z) && own.length + h > 1 && !own.some((b) => b.order === 2)))) return null;
  // (nor is MeI, a halide, the carbene IMe written backwards)
  const halogen = /(?:F|Cl|Br|I)$/.exec(text)?.[0];
  if (halogen && !g.atoms.some((a) => a.z === elementNumber(halogen))) return null;
  // (nor MeOC, with nothing on its C, an acetyl written backwards)
  if (/[OSN]C$/.test(text)) return null;
  return { g, pos };
}

/** The group of an ester written before its O, with its joining atom last (CH3CH2 of CH3CH2O2CPh): the alcohol it is of, less its OH. */
function alkylBefore(lead: string): Part | null {
  const { g, over, written, pos } = buildLabel(`${lead}OH`, 0), o = pos?.get(lead.length);
  if (!g || over.length || o === undefined || o < 0 || g.atoms[o]?.z !== 8 || !fullAsWritten(g, written, -1)) return null;
  const bonds = g.bonds.filter((b) => b.a === o || b.b === o);
  // (MeCOH is an aldehyde, and no group is left of it without its O)
  if (bonds.length !== 1 || bonds[0].order !== 1) return null;
  // (the joining atom first, and the O left out)
  const at = bonds[0].a === o ? bonds[0].b : bonds[0].a, order = [at, ...g.atoms.map((_, i) => i).filter((i) => i !== at && i !== o)];
  const now = new Map(order.map((was, i) => [was, i]));
  return {
    g: { atoms: order.map((i) => g.atoms[i]), bonds: g.bonds.filter((b) => b !== bonds[0]).map((b) => ({ ...b, a: now.get(b.a)!, b: now.get(b.b)! })) },
    pos: new Map([...pos!].filter(([, i]) => i !== o).map(([c, i]) => [c, i < 0 ? -1 : now.get(i)!])),
  };
}

/** The cations of a carboxylate written with its metal first, NaO2CPh or AgO2CCF3. */
const FIRST_CATIONS = new Set([...ALKALI, 'Ag', 'Tl', 'NH4']);

/**
 * A whole molecule typed on its own with its acid, ester, amide, aldehyde or acyl halide first: HO2CPh or HOOCPh (benzoic
 * acid), MeO2CPh, H2NOCPh, OHCPh and ClOCPh, as PhCO2H, PhCO2Me, PhCONH2, PhCHO and PhCOCl are read. Read atom by atom they
 * would be a peroxide, O–O–C, or an alcohol, with hydrogens the text doesn't write. Null for any other label, and where
 * the C has all its bonds or its hydrogens written: HOOCMe3 and HOOCH2Ph are hydroperoxides, OHCPh3 an alcohol, and
 * tBuOOCOPh and PhCOOOCOPh, whose C is the CO of an acyl, a perester and a peroxide.
 */
function acylFirst(label: string): Part | null {
  const m = label.length <= 80 ? /^(?:(OH)|(.{1,40}?)(O2|OO|O))C(?:(?![a-z0-9])|(?=(?:[tnsic]|sec|tert|iso)-?(?:Bu|Pr|Pent|Hex|Hept|Oct|Am)|c-?Hx|[omp]-))(?!O(?![A-Za-z(])|\(=?O\)|H.)(.{1,60})$/.exec(label) : null;
  if (!m) return null;
  const [, aldehyde, lead = '', oxygens] = m, rest = m[4].replace(/^[-–]/, '');
  const acidH = lead === 'H' || lead === 'D' || lead === 'T';
  // (HOCOMe and tBuOOCOPh: the C is a carbonyl's already)
  // (an acid's or ester's dash only, HO2C-Ph)
  if (!rest || /^[-–]/.test(rest) || (rest !== m[4] && (aldehyde || oxygens === 'O'))) return null;
  if (/^O/.test(rest) && (aldehyde || oxygens === 'OO' || acidH)) return null;
  // (carboxylates one after another on a metal, PdO2CHO2CH, or one before its other ligands, PdO2CMeOAc: carboxylatesInside)
  if (oxygens === 'O2' && leadingMetal(lead) !== null && (/O2C/.test(lead) || (CARBOXYLATE.exec(rest)?.[0].length ?? rest.length) < rest.length)) return null;
  // (a salt written so, NaO2CPh: the cation and the carboxylate)
  const salt = oxygens !== 'O' && !aldehyde && FIRST_CATIONS.has(lead), one = oxygens === 'O' || !!aldehyde, start = label.length - rest.length;
  let r: Part = { g: parseSmiles(one ? 'C=O' : salt ? 'C(=O)[O-]' : 'C(=O)O') };
  if (acidH && lead !== 'H' && !one) r = joinedParts(r, 2, { g: parseSmiles(lead === 'D' ? '[2H]' : '[3H]') }, 0);
  else if (!salt && !aldehyde && (one || !acidH)) {
    const heads = one ? [7, 9, 17, 35, 53] : [6, 14];
    // (an ester's carbon or silicon, or any group, R; an amide's N; an acyl halide's halogen)
    const fits = (p: Part | null): p is Part => !!p && (heads.includes(p.g.atoms[0].z) || (!one && p.g.atoms[0].dummy && isGenericLabel(lead)));
    let on = groupWritten(lead);
    if (!fits(on) && !one) on = alkylBefore(lead);
    if (!fits(on)) return null;
    r = joinedParts(r, one ? 0 : 2, on, 0);
  }
  const pos = new Map(r.pos);
  // (HO2CH, formic acid, and OHCH, formaldehyde: the C's hydrogens, which no charge takes the place of)
  if (rest === 'H') r.g.atoms[0].hCount = aldehyde ? 2 : 1;
  else {
    // (an N2 on the ester's C, which has no bond left for a diazo group, is an azo group: EtO2CN2CH2N2CO2Et)
    const n2 = /^(?:N2|\(N2\))(?=[A-GI-Z(]|H(?!\d))/.exec(rest)?.[0].length, body = groupWritten(n2 ? `N=N${rest.slice(n2)}` : rest);
    if (n2 && body?.pos) body.pos = new Map([...body.pos].filter(([at]) => at !== 1).map(([at, i]) => [at < 1 ? +(n2 > 2) : at < 3 ? 1 + +(n2 > 2) : at + n2 - 3, i]));
    if (!body || body.g.atoms[0].dummy !== isGenericLabel(rest) || isMetal(body.g.atoms[0].z)) return null;
    r = joinedParts(r, 0, body, start);
    for (const [c, i] of r.pos!) pos.set(c, i);
  }
  if (r.g.atoms.length > MAX_LABEL_ATOMS) throw new TooBig();
  // (the C and its oxygens; which of the two in O2 a character means can't be told, so it is the one with the single bond)
  const c = label.length - m[4].length - 1, o = c - (oxygens?.length ?? 1);
  pos.set(c, 0).set(aldehyde ? 0 : o, one ? 1 : 2);
  if (oxygens === 'OO') pos.set(o + 1, 1);
  if (acidH) pos.set(0, pos.get(o)!);
  if (!salt) return { g: r.g, pos };
  const cation: MiniGraph = { atoms: [lead === 'NH4' ? { z: 7, hCount: 4, charge: 1, aromatic: false, dummy: false } : { z: elementNumber(lead)!, charge: 1, aromatic: false, dummy: false }], bonds: [] };
  return {
    g: { atoms: [...cation.atoms, ...r.g.atoms], bonds: r.g.bonds.map((b) => ({ ...b, a: b.a + 1, b: b.b + 1 })) },
    pos: new Map([[0, 0], ...[...pos].map(([k, i]): [number, number] => [k, i < 0 ? i : i + 1])]),
  };
}

/**
 * Whether the atom a label joins a metal by has a double bond of its own to a carbonyl or thiocarbonyl: the carbon
 * of COPh and COMe, of PhCO, MeCO and Ac written the other way round, and the oxygen or sulfur of a label read from
 * that end, PhCS. Its pair is that bond's, so a double bond to the metal leaves the atom past its valence. A carbonyl
 * ligand, CO or OC, is no such label: its pair is the metal's to take.
 */
export function acylHead(label: string, others = 0): boolean {
  if (isCarbonylLabel(label)) return false;
  const g = labelHeadGraph(label, others);
  const head = g?.atoms[0];
  if (!g || !head || head.dummy || ![6, 8, 16].includes(head.z)) return false;
  return g.bonds.some((b) => {
    const far = g.atoms[b.a === 0 ? b.b : b.a];
    return (b.a === 0 || b.b === 0) && b.order === 2 && (head.z === 6 ? [8, 16].includes(far.z) : far.z === 6);
  });
}

/**
 * Whether a group read for a bracket of its own is an isocyanide's, CNMe or CNtBu: a carbon with nothing on it but one
 * bond to a nitrogen, which carries one group and nothing else. Such a group is a ligand of its own on a metal (R–N≡C→M),
 * not a link in a chain. Not a cyanide, CN, whose nitrogen carries nothing.
 */
function isocyanideSub(g: MiniGraph): boolean {
  const head = g.atoms[0], own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  // (written either way round, CNMe or MeNC: read on its own it is C⁻≡N⁺ already, in a chain a plain C–N)
  if (!head || head.z !== 6 || head.dummy || head.charge === 1 || (head.charge ?? 0) < -1 || head.hCount || own.length !== 1) return false;
  const k = own[0].a === 0 ? own[0].b : own[0].a, n = g.atoms[k], onN = g.bonds.filter((b) => b.a === k || b.b === k);
  if (n.z !== 7 || n.dummy || (n.charge ?? 0) < 0 || (n.charge ?? 0) > 1 || n.hCount || onN.length !== 2) return false;
  const far = onN.find((b) => b !== own[0])!;
  return far.order === 1 && g.atoms[far.a === k ? far.b : far.a].z === 6;
}

/** Whether a label typed on its own is a whole molecule with its acid, ester, amide, aldehyde or acyl halide first (acylFirst). */
export function isAcylFirst(label: string): boolean {
  try {
    return !NICKNAMES[label] && !WHOLE_FORMULAS[label] && !!acylFirst(label);
  } catch (e) {
    if (!(e instanceof TooBig)) throw e;
    return false;
  }
}

/** Two parts of a label as one, `at` of the first joined to the first atom of the second, whose text starts at `from`. */
function joinedParts(p: Part, at: number, q: Part, from: number): Part {
  const n = p.g.atoms.length, pos = new Map(p.pos);
  for (const [c, i] of q.pos ?? []) pos.set(c + from, i < 0 ? i : i + n);
  return {
    g: { atoms: [...p.g.atoms, ...q.g.atoms].map((a) => ({ ...a })), bonds: [...p.g.bonds.map((b) => ({ ...b })), ...q.g.bonds.map((b) => ({ ...b, a: b.a + n, b: b.b + n })), { a: at, b: n, order: 1 }] },
    pos,
  };
}

/** What a charge beside a label read by acylFirst leaves over: an acid gives up its proton, an amide too; else the C has no room for it. */
function acylOver(g: MiniGraph, charge: number): OverValent[] {
  if (!charge) return [];
  const used = (k: number) => valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), g.atoms[k].z);
  if (charge === -1 && g.atoms.some((a, k) => k === 2 && ((a.z === 8 && used(2) === 1) || (a.z === 7 && used(2) < 3)))) return [];
  const h = g.atoms[0].hCount ?? 0;
  // (the acid at its other end, the CO2H of MeO2CCO2H and EtO2CCH2CO2H, whose proton the molfile writer takes: negativeChargeSite)
  if (charge === -1 && negativeChargeSite(g.atoms, g.atoms.map((_, k) => used(k)), 0, charge, undefined, g.bonds) > 0) return [];
  return used(0) + h > 3 ? [{ atom: 0, z: 6, used: used(0) + h, max: 3, h }] : [];
}

/** Whether a label is a whole molecule on its own with a pair to give, THF, OEt2, NH3 or MeCN: no ion, no gas, and no group with a bond still to make. */
function solventMolecule(label: string): boolean {
  if (/^(?:[HNO]2|CO2?|SO2|N?O\d?|N2O)$/.test(label) || !labelDonates(label)) return false;
  const r = buildLabel(label, 0), g = r.g;
  if (!g || r.over.length || g.atoms.some((a) => a.dummy || isMetal(a.z)) || netCharge(g)) return false;
  // (nor one with no atom that could give a pair, CH2Cl2 or CHCl3)
  if (g.atoms.every((a) => [1, 6, 9, 17, 35, 53].includes(a.z) && !a.aromatic) && g.bonds.every((b) => b.order === 1)) return false;
  return g.atoms.every((a, i) => {
    if (a.hCount === undefined || a.aromatic || a.charge) return true;
    const used = valenceOfBonds(g.bonds.filter((b) => b.a === i || b.b === i).map((b) => b.order), a.z) + a.hCount;
    return implicitHydrogens(a.z, used, 0) === 0 && used <= (maxValence(a.z, 0) ?? used);
  });
}

/** Whether every atom of an alkali metal's salt but the metal has all its bonds: LiOCH2 and LiSiMe2 are parts of something. */
function saltFull(g: MiniGraph, metal: number): boolean {
  const lack = (a: MiniGraph['atoms'][number], i: number) => (lowestValence(a.z, a.charge) ?? 0) - g.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0) - (a.hCount ?? 0);
  return g.atoms.every((a, i) => a.z === metal || a.dummy || a.aromatic || isMetal(a.z) || (a.hCount === undefined && (a.charge >= 0 || a.z === 6 || a.z === 8)) || lack(a, i) <= 0);
}

/**
 * An alkali metal's ion or salt with whole molecules on it, Na(H2O)6+, [Li(THF)4]+, LiCl(THF)3, LiN(SiMe3)2(THF) or Li(THF)3Cl: the ion or salt
 * as it reads by itself, and each molecule by itself on the metal, as on magnesium. `charge`: the + set beside the label. Null, not read, for an
 * ion with no + (Na(H2O)6), one on a structure, or more than twelve of a molecule (three of a crown ether). Undefined for any other label.
 */
function solvatedAlkali(label: string, ext: number, charge: number): MiniGraph | null | undefined {
  const m = label.length > 120 ? null : /^\[?(Li|Na|K|Rb|Cs|Fr)(?=[A-Z(])([^+[\]]*\))(\d{0,3})((?:F|Cl|Br|I|BF4|PF6|SbF6|ClO4|OTf|BPh4)?)\]?(\+?)$/.exec(label);
  if (!m || label.startsWith('[') !== label.includes(']')) return undefined;
  const parts = ligandTexts(m[2] + m[3]);
  let from = parts.length;
  while (from > 0 && parts[from - 1].startsWith('(') && solventMolecule(parts[from - 1].replace(/^\(|\)\d*$/g, ''))) from--;
  // (an ion with something else in brackets, K(NO3)2+ or Li(O2)+: not read)
  if (from === parts.length) return m[5] && !m[4] && parts.every((x) => x.startsWith('(')) ? null : undefined;
  const anion = parts.slice(0, from).join('') + m[4], plus = !!m[5] || charge === 1;
  if ((from && m[4]) || ext || !!anion === plus || (charge && (m[5] || charge !== 1)) || parts.slice(from).some((x) => Number(x.slice(x.lastIndexOf(')') + 1) || 1) > (x.includes('crown') ? 3 : 12))) return null;
  // (a nitrate as its ion: as a formula its nitrogen has a bond too many)
  const nitrate = anion === 'NO3' && parseSmiles(`[${m[1]}+].[O-][N+](=O)[O-]`);
  const salt = nitrate ? { g: nitrate, over: [], doubt: undefined } : anion ? buildLabel(m[1] + anion, 0) : null, on = buildLabel(metalFormula(`Mg${parts.slice(from).join('')}`), 0).g;
  // (another metal's salt has them on that metal, KPtCl3(NH3) or NaCo(CO)3(PPh3): read as the complex)
  if (salt?.g?.atoms.some((a) => a.z !== elementNumber(m[1]) && isMetal(a.z) && ![13, 31, 32, 49, 50, 51, 82, 83].includes(a.z))) return undefined;
  if (anion === 'C' || salt?.doubt || (salt?.g && !saltFull(salt.g, elementNumber(m[1])!))) return null;
  const base = salt ? salt.g : { atoms: [{ z: elementNumber(m[1])!, charge: m[5] ? 1 : 0, aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
  const metal = base?.atoms.findIndex((a) => a.z === elementNumber(m[1])) ?? -1;
  if (!base || salt?.over.length || metal < 0 || on?.atoms[0].z !== 12) return null;
  const n = base.atoms.length - 1, at = (k: number) => (k ? k + n : metal);
  return { atoms: [...base.atoms.map((a) => ({ ...a })), ...on.atoms.slice(1).map((a) => ({ ...a }))], bonds: [...base.bonds.map((b) => ({ ...b })), ...on.bonds.map((b) => ({ ...b, a: at(b.a), b: at(b.b) }))] };
}

/**
 * A diazo compound with the hydrogen of its carbon taken off, typed with its − (EtO2CCN2−, Me3SiC(N2)−, CHN2−), with the − set beside it
 * (`charge`, which the caller adds) or as its alkali metal's salt (LiCHN2, LiC(N2)CO2Et, Me3SiC(Li)N2): the − is that carbon's. Null, not
 * read, where the carbon has no room for it (EtO2CCHN2−, whose hydrogen is still there): as a chain it would be a hydrazine. Undefined for
 * any other label, and where the − is another atom's (N2CHCO2−, N2CHCOCH2−).
 */
function diazoAnion(label: string, ext: number, charge: number): MiniGraph | null | undefined {
  if (!label.includes('N2') || label.length > 60) return undefined;
  const first = /^(Li|Na|K|Rb|Cs|Fr)(?=C(?:[HD]\d?)?(?:N2|\(=?N2\)|=N2))(.+)$/.exec(label), last = first ? null : /^(.*C)(\((?:Li|Na|K|Rb|Cs|Fr)\)(?:N2|\(=?N2\))|(?:N2|\(=?N2\))(?:Li|Na|K|Rb|Cs|Fr))$/.exec(label);
  const metal = first?.[1] ?? (last ? /Li|Na|K|Rb|Cs|Fr/.exec(last[2])![0] : null), typed = metal || charge ? null : /^(.*C.*?)[-−]$/.exec(label);
  if (metal && charge) return null;
  if (charge && charge !== -1) return undefined;
  // (nor on another metal, AgC(N2)CO2Et or MgBrCHN2: not read, rather than as a hydrazine)
  if (!NICKNAMES[label] && !/^(?:Ac|Pr)/.test(label) && /^\[?[A-Z][a-z]?(?:Cl|Br|I)?C(?:HN2$|\(=?N2\))/.test(label) && isMetal(elementNumber(/^\[?([A-Z][a-z]?)/.exec(label)![1]) ?? 0) && !metal) return null;
  const text = first?.[2] ?? (last ? last[1] + last[2].replace(/\((?:Li|Na|K|Rb|Cs|Fr)\)|(?:Li|Na|K|Rb|Cs|Fr)$/, '') : typed?.[1] ?? (charge ? label : undefined));
  if (metal && ext) return null;
  // (the C of an ester written before its carbon, EtO2CN2−, is the C=O's: no diazo carbon there)
  if (text && /(?:^|[^SP])O2CN2$/.test(text)) return null;
  if (!text || /[+\-−]$/.test(text) || (!metal && /(?:O\d?|S)$/.test(text) && !/(?:TMS|TBS|TES|TIPS|TBDMS|TBDPS)$/.test(text)) || /^NCN2$/.test(text) || (!/^(?:Ac|Pr)(?=[A-Z(])/.test(text) && /^[A-Z][a-z]?/.test(text) && isMetal(elementNumber(/^[A-Z][a-z]?/.exec(text)![0]) ?? 0))) return undefined;
  // (a phosphonate's PO, (MeO)2POCN2−, has its double bond as in a phosphoryl; the group's =N2 as N2)
  const own = text.replace('(=N2)', '(N2)').replace(/=?N2$/, 'N2').replace(/C(D?)N2$/, 'C$1(N2)').replace(/^(\((?:MeO|EtO|PhO|iPrO|BnO)\)2P)O(?=C)/, '$1(O)');
  // (a − right after the diazo group can only be its carbon's; further on, N2CHCOCH2−, it is the last atom's)
  const near = !typed || /N2\)?$/.test(own);
  // (the carbon that would have the label's bond is the one with the −: read as a group, the diazo carbon first)
  for (const [bond, room] of ext ? [[ext, 3], [0, 3]] : [[1, 4], [0, 3]]) {
    const r = buildLabel(own, bond), g = r.g, order = (i: number) => g!.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), i === 0 ? bond : 0);
    const diazo = (i: number) => g!.atoms[i].z === 6 && g!.bonds.some((b) => b.order === 2 && (b.a === i || b.b === i) && g!.atoms[b.a + b.b - i].z === 7 && g!.atoms[b.a + b.b - i].charge === 1);
    const at = g ? g.atoms.flatMap((_, i) => (diazo(i) ? [i] : [])) : [];
    if (!g || at.length !== 1) continue;
    const c = g.atoms[at[0]], short = g.atoms.some((a, i) => i !== at[0] && a.z === 6 && !a.aromatic && !a.charge && a.hCount !== undefined && order(i) + a.hCount < 4);
    if ((bond === 1 && !ext && at[0]) || order(at[0]) + (c.hCount ?? 0) !== room || (ext && !bond)) { if (bond === 1 && !ext) continue; return near && !charge ? null : undefined; }
    if (short || r.over.some((o) => o.atom !== at[0])) return near ? null : undefined;
    const atoms = g.atoms.map((a, i) => (i === at[0] ? { ...a, charge: charge ? 0 : -1, hCount: a.hCount ?? 0 } : a));
    return metal ? { atoms: [{ z: elementNumber(metal)!, charge: 1, aromatic: false, dummy: false }, ...atoms], bonds: g.bonds.map((b) => ({ ...b, a: b.a + 1, b: b.b + 1 })) } : { atoms, bonds: g.bonds };
  }
  return undefined;
}

/** A label whose ion or salt is read whole, a solvated alkali metal's or a diazo compound's anion; null for one not read, undefined for any other. */
function chargedWhole(label: string, ext: number, charge: number): MiniGraph | null | undefined {
  const solvate = solvatedAlkali(label, ext, charge);
  return solvate !== undefined ? solvate : diazoAnion(label, ext, charge);
}

/** A metal that is often +1 with (I) after it, the count of the metal then, Cu(I)2O, and the text on both sides. */
const METAL_ONE = /(Cu|Ag|Au|Tl|Rh|Ir|In|Ga|Li|Na|K|Rb|Cs|Co|Ni|Fe|Mn|Ru|Os|Hg|Re|Mo|W|Tc|Pd|Pt|Cr|V)\(I\)(\d{0,2})/;
/** An alkyl, aryl, hydride or π-group as a ligand's whole text, with its count: (Ph), (C6H4Me)2, (H) or Ph. Not PhCN or PPh3. */
const ORGANYL = /^\(?(?:[omp]-)?(?:Ph|Ar|Mes|Tol|[Aa]llyl|C3H5|Vinyl|Bn|Np|Cp\*?|H|R|(?:[tnsic]-?)?(?:Bu|Pr)|Me|Et|Ac|CH3|CF3|CHO|CO(?:Me|Ph|R)|C\(=?O\)(?:Me|Ph|R)|C5(?:H5|Me5)|C6[HF][2-5][\w-]{0,12}|CH2[\w=()-]{0,30}|CH=CH[\w=()-]{0,30}|C≡C\w{0,12}|SiMe3|SnMe3)\)?\d?$/;
/** An anion as a ligand, in brackets or not: (SO4), (OAc)2, (NO3)2 or Cl; not water, an ether, a sulfide or an amine. */
const ANION_LIGAND = /^\(?(?:O(?!H2|Et2|Me2|PPh3|PMe3|=|SMe2)|S(?![a-z]|Me2|Et2|Ph2|\(Me\)2)|Se|Te|Cl|Br|F|I(?![A-Z])|N(?:O[23]|3|CO|CS)|CO3|C2O4|CN(?![A-Za-z])|SCN|BF4|BPh4|PF6|PO4|H2?[PS]O4|HCO3|ClO4|CrO4|WO4|MoO4|acac|TFA|CF3(?:SO3|CO2)|MeCO2|CH3CO2|CH3COO|PhCO2|Me3SiO)/;

/** The ligands a label's text spells beside a metal: each one in brackets with its count, and what is between them. */
function ligandTexts(text: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(' && !depth++) { if (i > from) out.push(text.slice(from, i)); from = i; }
    else if (text[i] === ')' && depth && !--depth) {
      while (/\d/.test(text[i + 1] ?? '')) i++;
      out.push(text.slice(from, i + 1));
      from = i + 1;
    }
  }
  return from < text.length ? [...out, text.slice(from)] : out;
}

/**
 * Whether a metal in a label has its oxidation number written after it. (II) to (VIII) always are one. (I) is one too, for the
 * iodide is written CuI: after a metal that is often +1, or before the end, a charge, a halide or an oxide, with a count of the metal between
 * as in Cu(I)2O or Ag(I)2(NO3)2, but not where it is an iodide among other ligands, Pd(I)2 or Pd(I)(Ph). On its own (`ext` 0), a complex with
 * neutral ligands only, Ni(I)(MeCN)4, could be either.
 */
export function writesOxidation(label: string, ext: number): boolean {
  if (/\((?:I{2,3}|IV|VI{0,3})\)/.test(label)) return true;
  const m = METAL_ONE.exec(label);
  if (!m) return false;
  const [metal, count] = [m[1], m[2]], rest = label.slice(m.index + m[0].length), before = label.slice(0, m.index).replace(/^\[/, '');
  const after = ligandTexts(rest);
  if (count) return after.some((x) => ANION_LIGAND.test(x));
  if (/^(?:Cu|Ag|Au|Tl|Rh|Ir|In|Ga|Li|Na|K|Rb|Cs)$/.test(metal)) return true;
  // (on a bond, an iodide with other ligands before it, LPd(I), has its place)
  if (/^(?:$|[\])+−-]|Cl|Br|F|O)/.test(rest) && (!/^P[dt]$/.test(metal) || !before)) return true;
  return !ext && ![...ligandTexts(before), ...after].some((x) => ORGANYL.test(x));
}

/**
 * An aldehyde written OHC as O=CH: one with a bond still to make at its far end, OHCCH2 or OHCCH2O, which is read from that end,
 * and a whole one, OHCPh, with a bond (`ext`), where it gives a metal the pair of its O. Null for any other label, and empty for one with more bonds to make than it has.
 */
function aldehydeGroup(label: string, ext: number): string | null {
  const rest = label.length <= 80 && !NICKNAMES[label] ? /^OHC(?=[A-Z(])(.+)$/.exec(label)?.[1] : undefined;
  // (OHCO, a formate, is read so already)
  if (!rest || rest === 'O' || /C6[HF]4/.test(rest)) return null;
  const typed = `O=CH${rest}`;
  const whole = wholeLabel(typed, 0) !== null;
  if (whole) return ext ? typed : null;
  // (OHCCH and OHCC have more than one bond to make: not read, nor a chain HO–C–C)
  if (wholeLabel(typed, 1) !== null) return typed;
  const { g, written } = buildLabel(typed, 0);
  const short = g && written && g.atoms.some((a, k) => a.z === 6 && !a.aromatic && written.has(k) && valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), 6) + (a.hCount ?? 0) < 3);
  return short ? '' : null;
}

/** A graph with each ring of six carbons that has its double and single bonds by turns, as the Ligand Library's have, as an aromatic one, and so each ring joined to one along a bond where the double bonds of the two share out (naphthyl). */
function ringsAromatic(g: MiniGraph): MiniGraph {
  const near = g.atoms.map(() => [] as { to: number; b: number; order: number }[]), ring = new Set<number>();
  g.bonds.forEach((b, i) => { near[b.a].push({ to: b.b, b: i, order: b.order }); near[b.b].push({ to: b.a, b: i, order: b.order }); });
  // (a carbon of such a ring has one double bond and two single ones, so a walk of six has two ways to go at most at each)
  const can = g.atoms.map((a, i) => a.z === 6 && near[i].length <= 3 && near[i].filter((n) => n.order === 2).length === 1);
  const sixes: { atoms: number[]; bonds: number[] }[] = [];
  const walk = (at: number, path: number[], bonds: number[]): void => near[at].forEach(({ to, b }) => {
    if (!can[to] || to < path[0]) return;
    // (each ring once, from its first atom, one way round)
    if (path.length === 6) { if (to === path[0] && path[1] < path[5]) sixes.push({ atoms: path, bonds: [...bonds, b] }); return; }
    if (!path.includes(to)) walk(to, [...path, to], [...bonds, b]);
  });
  can.forEach((ok, i) => { if (ok) walk(i, [i], []); });
  // (a ring counts once each of its atoms has its double bond in it, or is in a ring that counts)
  const within = new Set<number>(), double = new Set(g.bonds.flatMap((b, i) => (b.order === 2 ? [i] : [])));
  // (each ring looked at again only when one beside it is found to count)
  const at = new Map<number, number[]>(), counts = new Set<number>(), todo = sixes.map((_, r) => r);
  sixes.forEach((x, r) => x.atoms.forEach((i) => { const on = at.get(i); if (on) on.push(r); else at.set(i, [r]); }));
  // bounded: a ring is added again only for one of its six atoms that is newly in a ring that counts
  while (todo.length) {
    const r = todo.pop()!, x = sixes[r], own = new Set(x.bonds.flatMap((i) => (double.has(i) ? [g.bonds[i].a, g.bonds[i].b] : [])));
    if (counts.has(r) || !x.atoms.every((i) => own.has(i) || within.has(i))) continue;
    counts.add(r);
    for (const i of x.bonds) ring.add(i);
    for (const i of x.atoms) if (!within.has(i)) { within.add(i); for (const o of at.get(i)!) if (!counts.has(o)) todo.push(o); }
  }
  return ring.size ? { ...g, bonds: g.bonds.map((b, i) => (ring.has(i) ? { ...b, order: 1.5 } : b)) } : g;
}

/** The rings of six aromatic carbons in a graph that have four of them free, with a hydrogen: phenylenes. `joined`: the first atom has a bond to the rest. */
function phenylenes(g: MiniGraph, joined: boolean): number[][] {
  const near: number[][] = g.atoms.map(() => []), degree: number[] = g.atoms.map((_, i) => (i === 0 && joined ? 1 : 0)), seen = new Set<number>(), out: number[][] = [];
  for (const b of g.bonds) {
    degree[b.a]++; degree[b.b]++;
    if (b.order === 1.5) { near[b.a].push(b.b); near[b.b].push(b.a); }
  }
  for (let i = 0; i < g.atoms.length; i++) {
    if (seen.has(i) || !near[i].length) continue;
    const ring = [i];
    seen.add(i);
    for (const at of ring) for (const to of near[at]) if (!seen.has(to)) { seen.add(to); ring.push(to); }
    const free = ring.filter((k) => degree[k] === 2 && g.atoms[k].hCount !== 0);
    // (a group typed alone has the carbon that would join it free as well)
    const open = free.length === 5 && !joined ? free.filter((k) => k !== 0) : free;
    if (ring.length === 6 && open.length === 4 && ring.every((k) => g.atoms[k].z === 6)) out.push(open);
  }
  return out;
}

/** Whether an abbreviation's SMILES has a phenylene in it. One past what any label can have, from a damaged or made-up file, is not read and may have. */
function hasPhenylene(smiles: string): boolean {
  if (smiles.length > MAX_LABEL_ATOMS * 20) return true;
  const g = parseSmiles(smiles);
  return g.atoms.length > MAX_LABEL_ATOMS || phenylenes(ringsAromatic(g), true).length > 0;
}

/**
 * A label with phenylenes whose hydrogens are deuterium, C6D4Me, OC6D4NO2 or P(C6D4Me)3: read as the C6H4 one is, with deuterium
 * on the carbons of those rings that have a hydrogen. Not read with another phenylene in it, C6D4C6H4Me or C6D4OTs, as which
 * is which can't be told.
 */
function deuterated(label: string, ext: number, charge: number, mass: number, link: boolean): LabelRead {
  const plain = label.replace(/C6D4(?!\d)/g, 'C6H4'), own = readLabel(plain, ext, charge, mass, link), g = own.g;
  if (!g) return own;
  const other = /C6H4/.test(label) || tokenize(label.replace(/C6D4(?!\d)/g, 'C6F4')).some((t) => t.kind === 'nick' && (t.text === 'C6H4' || (!!NICKNAMES[t.text] && hasPhenylene(NICKNAMES[t.text]))));
  const rings = other ? [] : phenylenes(ringsAromatic(g), ext > 0);
  if (!rings.length || g.atoms.length + rings.length * 4 > MAX_LABEL_ATOMS) return { g: null, over: [] };
  const atoms = g.atoms.map((a) => ({ ...a })), bonds = [...g.bonds];
  for (const i of rings.flat()) {
    bonds.push({ a: i, b: atoms.length, order: 1 });
    atoms.push({ z: 1, charge: 0, aromatic: false, dummy: false, iso: 2 });
  }
  return { ...own, g: { atoms, bonds } };
}

/** The groups written one after another right after a ring's C6, as names with counts, and the text they take up: the H3Me2 of C6H3Me2, the (Me)5 of C6(Me)5. */
function runAfterRing(rest: string): { groups: { name: string; count: number }[]; text: string } {
  const groups: { name: string; count: number }[] = [];
  let taken = 0;
  // bounded: every turn takes at least one letter of the text, so it runs no more times than the label is long
  while (taken < rest.length) {
    const m = /^(\([^()]+\)|[A-Z][a-z]?|[nistc]-?[A-Z][a-z]*)(\d*)/.exec(rest.slice(taken));
    if (!m) break;
    groups.push({ name: m[1], count: m[2] ? Number(m[2]) : 1 });
    taken += m[0].length;
  }
  return { groups, text: rest.slice(0, taken) };
}

/**
 * A benzene ring whose groups the label writes without saying where they sit, NaOC6H3Me2, NaOC6H2tBu3,
 * NaOC6Cl3Me2 or NaOC6Ph5: C6H3 and its like are no group the reading knows, so the six carbons come
 * out as a chain, which is not what anyone wrote. The label is left unread and flagged instead. A ring
 * group with a name of its own, C6H5, C6H4, C6F5, C6D5, C6H11 or the Ligand Library's C6Me6, is read
 * as the ring it is. One kind of atom all round the ring, C6Cl6 or C6D6, and a ring whose groups are
 * written before it, F5C6CO2, keep the reading they had, whatever it is: this leaves them alone.
 */
function ringWithoutPlaces(label: string): boolean {
  // (a substituted cyclopentadienyl ring's formula on an alkoxide's O, NaOC5H3Me2, or a phenoxide's with a group too many, NaOC6F5Me)
  if (/^(?:Li|Na|K|Rb|Cs)OC(?:5H[1-4](?:Me|Et|Ph|tBu|\()|6[FD]5[A-Z])/.test(label)) return true;
  const named = (text: string): boolean => FORMULA_GROUPS.includes(text) || !!NICKNAMES[text];
  for (const m of label.matchAll(/C6(?![0-9])/g)) {
    // (groups written before the ring, F5C6, H5C6 or Me3C6, say where the rest of its places have gone;
    // a count of two is no ring's, as the CH2 of NaOCH2C6H3Me2 and the O2 of NaOSO2C6H3Me2 are not)
    if (/(?:[3-9]|\d\d)$/.test(label.slice(0, m.index))) continue;
    const { groups, text } = runAfterRing(label.slice(m.index + 2));
    const first = groups[0];
    if (!first || named(`C6${text}`) || named(`C6${first.name}${first.count > 1 ? first.count : ''}`)) continue;
    // (too few hydrogens for a chain of six carbons, C6H3, with more groups to put on the ring)
    if (first.name === 'H' && first.count <= 3 && (groups.length > 1 || label.slice(m.index + 2 + text.length).startsWith('('))) return true;
    // (or groups the reading has no rule to place: more than one kind of them, C6Cl3Me2, or a group
    // with a name of its own, C6Ph5, where they and the bond before them fill the ring's six places)
    if (groups.reduce((n, g) => n + g.count, 0) + 1 <= 6 && (groups.length > 1 || !SYMBOLS.includes(first.name))) return true;
  }
  return false;
}

/**
 * A hydrocarbon ligand on a transition metal that holds it side on, the (C2H4) of KPtCl3(C2H4), Zeise's
 * salt: a formula with an even number of hydrogens is a molecule of its own, which a metal holds across
 * its double bond or its ring, not by one of its atoms. Read atom by atom it comes out as an ethyl on
 * the platinum, so the label is left unread and flagged. The complex on its own, PtCl3(C2H4), is unread
 * already; this is the alkali salt of it, which alkaliSalt read, and the same label with the metal
 * written last. A group that can be joined by one atom, with an odd number of hydrogens, is read as it
 * always was: (C2H5), (C5H9), (C6H13).
 */
function sideOnLigand(typed: string): boolean {
  // (piperidine and pyrrolidine, held by their N)
  const label = typed.replace(/\(([A-Z\d]{3,8})\)/g, (g, name: string) => (WHOLE_ON_METAL[name] ? '(py)' : g));
  const transition = (sym: string): boolean => { const n = groupNumber(elementNumber(sym) ?? 0); return n !== null && n >= 3 && n <= 12; };
  // (the element symbols and the label's end are looked for once, not again for every ethylene in it)
  const symbols = [...label.matchAll(/[A-Z][a-z]?/g)];
  if (!/C\d/.test(label) || !symbols.some((m) => transition(m[0]))) return false;
  const alkali = symbols.some((x) => ALKALI.has(x[0]));
  const end = label.trimEnd().length;
  return [...label.matchAll(/\(C(\d+)H(\d+)\)|C(\d+)H(\d+)(?![A-Za-z(])/g)].some((m) => {
    const n = Number(m[1] ?? m[3]), h = Number(m[2] ?? m[4]);
    // (an ethylene in brackets is read as a ligand of its own beside the metal, Pt(C2H4)Cl2 or CpCo(C2H4)2, in an alkali metal's salt too)
    // (an alkali salt is read with its cation first only, KPtCl3(C2H4): written last, the K would be bonded to the platinum)
    if (m[1] === '2' && m[2] === '4' && (/^(?:Li|Na|K|Rb|Cs)(?!\d?\((?:C2H4|CH2=CH2|H2C=CH2)\))/.test(label) || !alkali)) return false;
    if (!(n > 1 && h % 2 === 0) || FORMULA_GROUPS.includes(`C${n}H${h}`)) return false;
    // (a bridge between two atoms is no ligand on the metal: the (C2H4) of TiO(C2H4)OH is a glycolate's,
    // and what follows it is written plainly. The metal itself before it, Pt(C2H4)Cl2, another ligand of
    // its own in brackets, a metal after it, or nothing but the label's end, brackets and a charge,
    // leaves it on the metal)
    // (what is on either side is read from the label where it stands, so a long label is not copied for each one)
    let b = m.index;
    if (b > 0 && /[([]/.test(label[b - 1])) b--;
    while (b > 0 && /\d/.test(label[b - 1])) b--; // bounded: the digits written before it
    const before = /([A-Z][a-z]?)$/.exec(label.slice(Math.max(0, b - 2), b))?.[1] ?? '';
    if (transition(before)) return true;
    let a = m.index + m[0].length;
    while (a < end && /[)\]\d+\u2212\u207a\u207b-]/.test(label[a])) a++; // bounded: the brackets and charge after it
    while (a < end && /\s/.test(label[a])) a++; // bounded: the spaces after those
    const metal = /^([A-Z][a-z]?)/.exec(label.slice(a, a + 2))?.[1] ?? '';
    return a >= end || /[([]/.test(label[a]) || transition(metal) || ALKALI.has(metal);
  });
}

/** A label that starts with an ethynyl group typed HCC: HCCPh, HCC(SiMe3), HCCtBu; not HCCO, HCCF3 or HCC(O)Me. */
const ETHYNYL = /^HCC(?:$|(?=\(?[A-Z])(?!\(?(?:H(?![gfo])|[NOSF](?![a-z])|Cl|Br|I(?![nr]))))/;
/** Whether all that follows HCC in a label is a group's name that starts with a small letter, bare or in brackets: the cHx of HCCcHx, the n-Bu of HCCn-Bu. */
const smallNamed = (label: string): boolean => {
  const rest = label.startsWith('HCC') ? label.slice(3).replace(/^\(([^()]+)\)$/, '$1') : '';
  return /^[a-z]/.test(rest) && !!(NICKNAMES[rest] || NICKNAMES[rest.replace('-', '')]);
};
/** Whether a name is one a person has defined, not one built in or that an opened file brought (its atoms keep their own group). */
const isTheirs = (name: string): boolean => !!NICKNAMES[name] && !BUILT_IN.has(name) && !FROM_FILE.has(name);
/** A label without the charge typed after it and the square brackets round it: DBUH+, DBUH + and [DBUH]+ are DBUH, SO42- and SO4 2− are SO4, NMe3+ is NMe3. */
export const withoutTypedCharge = (label: string): string => {
  const text = label.trim(), bare = trimEndChars(text, '-+–−⁻⁺');
  // (a digit is the charge's only after another one, a space or a bracket, or raised)
  const name = (bare === text ? text : bare.replace(/(\d|\s|\])\d$/, '$1').replace(/[¹²³⁴-⁹]$/, '')).trim();
  return /^\[([^[\]]+)\]$/.exec(name)?.[1].trim() ?? name;
};
/** Whether a label is a name a person has defined, DMP for a group of their own, with a charge typed after it or none. */
export const isOwnName = (label: string): boolean => isTheirs(label.trim()) || isTheirs(withoutTypedCharge(label));
/** Whether a name a person has defined starts at this character of a label. */
const ownNameAt = (label: string, at: number): boolean => !!NICK_NAMES.get(label[at])?.some((n) => isTheirs(n) && label.startsWith(n, at) && !/[a-z]/.test(label[at + n.length] ?? ''));

/** The d-block metals, zinc's group with them, and the lanthanides and actinides. */
const dBlock = (z: number): boolean => { const n = groupNumber(z) ?? (z > 56 && isMetal(z) ? 3 : 0); return n >= 3 && n <= 12; };

/**
 * A label whose text says plainly what it is, but which read from its first letter on would be a chain with hydrogens nobody wrote,
 * read by another spelling of it. Null for any other label.
 */
function spelledAgain(label: string, ext: number, charge: number, link: boolean): LabelRead | null {
  // (an ammonium salt as its potassium salt is read, CH3CO2NH4 and (NH4)2PdCl4: not a hydroxylamine, nor an amide on the metal)
  const last = /(?:(?:O2|O3|COO|O[ST]s|O[AT][cf]|OMs|O(?:Ph|Me|Et)|(?:Ac|Tf|Ts|Ms|Bz|Piv|Ph|Me|Et)O|S(?:Ph|Me|Et)?)|^(?:SCN|NC[OS]|N3))NH4$|^O2[CS].{2,40}NH4$/.test(label) && !/^(?:[NO]\d|S|O[^2])NH4$/.test(label), first = last ? null : /^(?:NH4|\(NH4\)([2-6]?))(?=S$|[A-Z])/.exec(label);
  if (last || (first && (/^(?:\(NH4\)2S|\(?NH4\)?HS)$/.test(label) || dBlock(leadingMetal(label.slice(first[0].length)) ?? 0)))) {
    const n = Number(first?.[1] || 1), text = last ? `${label.slice(0, -3)}K` : `K${first![1] ?? ''}${label.slice(first![0].length)}`;
    // (NH4NO2 has its cation first, and nothing else in a label is an ammonium: Pd(PPh3)NH4 is left)
    const own = /K/.test(text.replace('K', '')) || elementNumber(text) !== undefined || NICKNAMES[text] ? null : readLabel(text, ext, charge, 0, link), g = own?.g;
    const at = (k: number) => g!.bonds.filter((b) => b.a === k || b.b === k), ks = g ? g.atoms.flatMap((a, k) => (a.z === 19 ? [k] : [])) : [];
    // (the potassium of CO2K on a carbon has a bond to its oxygen, and K2S its two: those are the ions here)
    const near = ks.map((k) => at(k).map((b) => (b.a === k ? b.b : b.a)));
    // (the metal has the minus of the anion it is the middle of: NH4AuCl4, not NH4Au)
    if (g && !own.over.length && ks.length === n && (last || ((g.atoms.some((a) => a.charge < 0) || near.some((x) => x.length)) && g.atoms.length > n + (label.endsWith('S') ? 0 : 2))) && near.every((x) => x.length < 2 && x.every((k) => [7, 8, 16].includes(g.atoms[k].z)))) {
      const atoms = g.atoms.map((a, k) => (ks.includes(k) ? { z: 7, hCount: 4, charge: 1, aromatic: false, dummy: false } : { ...a }));
      for (const [k] of near) if (k !== undefined) atoms[k].charge -= 1;
      return { ...own, g: { atoms, bonds: g.bonds.filter((b) => !ks.includes(b.a) && !ks.includes(b.b)) }, pos: undefined, written: undefined, salt: new Set([...own.salt ?? [], ...ks]) };
    }
    return null;
  }
  if (ext || charge || link) return null;
  // (a dimer in brackets, ((CO)2RhCl)2 or [Cp*RhCl2]2: two of what is in them, the ligands of each on its own metal)
  const unit = halfOfDimer(label);
  if (unit) {
    const own = buildLabel(unit, 0), g = own.g, metals = g?.atoms.filter((a) => !a.dummy && isMetal(a.z)) ?? [];
    // (halves with no halide or the like to share are held by a bond between their metals: Co2(CO)8, Mn2(CO)10, [CpFe(CO)2]2)
    const bond = !shares(unit) && !GROUP_13.has(metals[0]?.z);
    // (the ring carbon of hexamethylbenzene by which a label joins its arene is not over its valence: the ring's pairs hold the metal)
    if (g && own.over.every((o) => o.atom !== undefined && g.atoms[o.atom]?.aromatic && unit.includes('η6')) && g.atoms.length * 2 <= MAX_LABEL_ATOMS && metals.length === 1 && (dBlock(metals[0].z) || (GROUP_13.has(metals[0].z) && !/CO|cod|nbd|NBD/.test(unit))) && g.atoms.length > 1 && g.atoms.every((a) => !a.dummy)) {
      const n = g.atoms.length, m = g.atoms.indexOf(metals[0]);
      return { ...own, g: { atoms: [...g.atoms, ...g.atoms].map((a) => ({ ...a })), bonds: [...g.bonds, ...g.bonds.map((b) => ({ ...b, a: b.a + n, b: b.b + n })), ...(bond ? [{ a: m, b: m + n, order: 1 as const }] : [])] }, over: [], pos: undefined, written: undefined, salt: undefined };
    }
  }
  // (two cyanides or two azides, one on each side of the metal: NCZnCN and N3PdN3)
  const sides = /^(NC|N3)([A-Z][a-z]?)(CN|N3)$/.exec(label);
  if (sides && (sides[1] === 'N3') === (sides[3] === 'N3') && dBlock(elementNumber(sides[2]) ?? 0)) return { ...readLabel(`${sides[2]}(${sides[3]})2`, 0, 0), pos: undefined };
  // (an azide on a metal with its groups after it, N3PbPh3)
  const azide = /^N3((?:Pb|Hg|Zn|Tl|In|Ga|Al)(?:(?:Me|Et|Ph|Bu)\d?))$/.exec(label);
  if (azide) return { ...readLabel(`${azide[1]}N3`, 0, 0), pos: undefined };
  // (a nitrite, its metal last)
  const nitrite = /^NO2(Li|Na|K|Rb|Cs|Ag)$/.exec(label);
  // (silver's as AgNO2 on its own is, an ion beside it)
  if (nitrite?.[1] === 'Ag') return { g: parseSmiles('[Ag+].[O-]N=O'), over: [] };
  if (nitrite && !NICKNAMES[`${nitrite[1]}NO2`]) return { ...readLabel(`${nitrite[1]}NO2`, 0, 0), pos: undefined };
  // (a thiocyanate from its nitrogen, NCSMe and NCSCH2Ph, not a thioamide, whose hydrogens would be written; on a silicon or tin the isothiocyanate or isocyanate it is)
  const cyanate = /^NC([SO])(?=[A-Z(])(?!.*(?:NC[SO]|SCN|OCN)$)/.exec(label), rest = cyanate ? groupWritten(label.slice(3)) : null, head = rest?.g.atoms[0];
  // (the carbon with its hydrogens as typed has all its bonds: not NCSCH2, a piece of a longer label)
  const short = !!head && head.hCount !== undefined && head.z === 6 && valenceOfBonds(rest!.g.bonds.filter((b) => !b.a || !b.b).map((b) => b.order)) + head.hCount !== 3;
  if (cyanate && head && !head.dummy && !head.charge && !short && rest!.g.atoms.length + 3 <= MAX_LABEL_ATOMS) {
    const silyl = [14, 32, 50].includes(head.z);
    if (silyl || (cyanate[1] === 'S' && head.z === 6)) return { g: joinedParts({ g: parseSmiles(silyl ? `N=C=${cyanate[1]}` : 'SC#N') }, 0, rest!, 3).g, over: [] };
  }
  return null;
}

/** What two metals of a dimer share: a halide, an alkoxide, a thiolate or a hydride (not the Cl of a ligand's name). */
const SHARED = /Cl|Br|[FI](?![a-z])|O(?!C\))[A-Z(]|S[A-Z(]|\(H\)/;
const shares = (unit: string): boolean => SHARED.test(unit.replace(/S?I(?:Pr|Mes)|COD|cod|NBD|nbd/g, '()'));

/**
 * What is in the brackets of a metal dimer's label, [Cp*RhCl2]2 or ((CO)2RhCl)2: a metal of groups 3 to 11 with a carbonyl, a cyclopentadienyl or another
 * ligand bonded by carbon, and a halide or the like to share; or one with carbonyls whose half has 17 electrons, Co(CO)4, Mn(CO)5 or CpFe(CO)2, which goes in
 * twos by a bond between the metals (Elschenbroich, Organometallics, 3rd ed., the 18-electron rule). Not a complex ion short of its sign, [PdCl4]2 or
 * [Fe(CN)6]2 or, with more than two halides beside its carbonyls, [Ru(CO)Cl5]2. Null for any other label.
 */
export function halfOfDimer(label: string): string | null {
  const two = /^(?:\((.{3,60})\)|\[(.{3,60})\])2$/.exec(label), unit = two?.[1] ?? two?.[2];
  // (and aluminum's, gallium's and indium's halides, Al2Cl6, each half with a halide to share, and trimethylaluminum's, Al2Me6: Greenwood and
  // Earnshaw, Chemistry of the Elements, 2nd ed., 1997, §§7.3.1 and 7.3.3)
  const plain = /^(?:(Al|Ga|In|Fe|Au)2(Cl|Br|I)6|(Al)2(Me|Et|\((?:CH3|Me|Et)\))6)$/.exec(label);
  if (plain) return `${plain[1] ?? plain[3]}${plain[2] ?? plain[4]}3`;
  // (and the alkylaluminum halides', Al2Me4Cl2 and Al2Et2Cl4)
  const mixed = /^Al2(Me|Et|\((?:CH3|Me|Et)\))(4(?:Cl|Br|I)2|2(?:Cl|Br|I)4)$/.exec(label.replace(/^Al2((?:Cl|Br|I)[24])((?:Me|Et)[24])$/, 'Al2$2$1'));
  if (mixed) return `Al${mixed[1]}${mixed[2][0] === '4' ? '2' : ''}${mixed[2].slice(1, -1)}${mixed[2][0] === '4' ? '' : '2'}`;
  // (typed as two halves too, (AlCl3)2, (Me2AlCl)2 or (AlEtCl2)2: a metal with three groups)
  if (unit && /^(?:(?:Me|Et|Ph|iBu|\(CH3\)|Cl|Br|I)[23]?)*(?:Al|Ga|In)(?:(?:Me|Et|Ph|iBu|\(CH3\)|Cl|Br|I)[23]?)*$/.test(unit)
    && [...unit.matchAll(/(?:Me|Et|Ph|iBu|\(CH3\)|Cl|Br|I(?!n))([23]?)/g)].reduce((n, m) => n + Number(m[1] || 1), 0) === 3) return unit;
  if (!unit || !holdsMetal(unit) || !/\(?CO\)?(?!D)|Cp|C\d?H|C6Me6|allyl|cymene|η6|cod|COD|nbd|NBD|^(?:Pd|Cu)\((?:OAc|OPiv|TFA|O2C(?:Me|CH3|CF3|tBu))\)2$/.test(unit) || !inOnePair(label)) return null;
  if (shares(unit)) {
    if (/Cp|C\d?H|C6Me6/.test(unit) || !/\((?:CO|OC)\)/.test(unit)) return unit;
    const halides = halidesOnMetal(unit);
    if (halides > 2) return null;
    // (carbonyls and halides alone, each half with one bridge's three electrons: an odd number is an ion short of its sign too, [Rh(CO)2I2]−, 17 where [Rh(CO)2Cl]2 has 16)
    const plain = /^(?:\((?:CO|OC)\)\d?|(?:Cl|Br|I|F)\d?|\((?:Cl|Br|I|F)\)\d?)*([A-Z][a-z]?)(?:\((?:CO|OC)\)\d?|(?:Cl|Br|I|F)\d?|\((?:Cl|Br|I|F)\)\d?)*$/.exec(unit), at = plain && elementNumber(plain[1]);
    return at && dBlock(at) && ((groupNumber(at) ?? 0) + halides) % 2 ? null : unit;
  }
  const of = /^((?:\(Cp\*?\)|Cp\*?)?)((?:\((?:CO|OC)\)[2-6]?)?)([A-Z][a-z]?)((?:\(Cp\*?\)|Cp\*?)?)((?:\((?:CO|OC)\)[2-6]?)?)((?:\(Cp\*?\)|Cp\*?)?)$/.exec(unit);
  const metal = of && elementNumber(of[3]), column = metal && dBlock(metal) ? groupNumber(metal) ?? 0 : 0;
  if (!of || !column || !of[2] === !of[5]) return null;
  return column + 5 * [of[1], of[4], of[6]].filter(Boolean).length + 2 * Number(/\d$/.exec(of[2] || of[5])?.[0] ?? 1) === 17 ? unit : null;
}

/** The halides a metal's label has on the metal itself: not the F of a CF3, C6F5 or PF3, the I of an IPr, nor one in a ligand's brackets. */
function halidesOnMetal(unit: string): number {
  let t = unit.replace(/S?I(?:Pr|Mes)/g, '');
  // (the innermost brackets first; one with a halide alone, (Cl)2, is the metal's)
  for (let k = 0; k < 10; k++) { // bounded: brackets this deep are no ligand's
    const out = t.replace(/\(([^()]*)\)\d{0,2}/g, (all, inner: string) => (/^(?:Cl|Br|I|F)$/.test(inner) ? all.replace(/[()]/g, '') : ' '));
    if (out === t) break;
    t = out;
  }
  t = t.replace(/(?:C\d{0,2}|P|S|N|B|Si)(?:H\d?)?(?:F|Cl|Br|I)\d?/g, ' ');
  return [...t.matchAll(/(?:Cl|Br|[FI](?![a-z]))(\d?)/g)].reduce((n, m) => n + Number(m[1] || 1), 0);
}

/** Is a label one pair of brackets with a count after it, the first bracket closed only by the last? */
function inOnePair(label: string): boolean {
  let depth = 0;
  for (let i = 0; i < label.length; i++) {
    if (label[i] === '(' || label[i] === '[') depth++;
    else if ((label[i] === ')' || label[i] === ']') && !--depth) return i === label.length - 2;
  }
  return false;
}

/** A complex ion, its O2 held by both oxygens where the neutral label would have it as a molecule on its iron: K[Fe(TPP)(O2)] is a peroxide or superoxide (LabelBuilder.endOnOxygen). */
export function sideOnOxygen(g: MiniGraph): MiniGraph {
  const ends = g.bonds.flatMap((b) => {
    const link = b.order === 9 && g.atoms[b.a].z === 8 && isMetal(g.atoms[b.b].z) ? g.bonds.find((x) => x !== b && x.order === 2 && (x.a === b.a || x.b === b.a)) : undefined;
    const other = link && (link.a === b.a ? link.b : link.a);
    return link && other !== undefined && g.atoms[other].z === 8 ? [{ b, link, other }] : [];
  });
  if (!ends.length) return g;
  const single = new Set(ends.flatMap((e) => [e.b, e.link]));
  return { ...g, bonds: [...g.bonds.map((x) => (single.has(x) ? { ...x, order: 1 } : x)), ...ends.map((e) => ({ ...e.b, a: e.other, order: 1 }))] };
}

/** Whether a label's first atom in its graph, the one that joins, is a carbonyl's carbon with a single bond of its own. */
const joinsLast = (g: MiniGraph): boolean => {
  const on = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  return g.atoms[0].z === 6 && on.length === 2 && on.some((b) => b.order === 2 && g.atoms[b.a + b.b].z === 8) && on.some((b) => b.order === 1);
};

/** Metals of groups 4 to 9, whose CHR in brackets is an alkylidene. */
const carbenesOn = (z: number): boolean => { const n = groupNumber(z) ?? 0; return n >= 4 && n <= 9; };

/** A ligand of one electron, in brackets or not. */
const ONE_ELECTRON = /^\(?(?:Cl|Br|I|F|H|Me|CH3|Et|Ph|C6H5|Bn|tBu|OMe|OCH3|OEt|OPh|OtBu|OiPr|OH|CF3|CH2tBu|SMe|SPh|NMe2|SnMe3|SiMe3|SnPh3|OTf|OAc|CN)\)?/;
/** The electrons of the ligands a carbonyl or cyclopentadienyl complex may have beside its alkylidene, each a covalent count (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127). */
const COUNTED: readonly [RegExp, number][] = [
  [/^\(?(?:Cp\*?|C5H5|C5Me5|Tp\*?)\)?/, 5], [/^\(?(?:CO|PPh3|PMe3|PEt3|PCy3|PBu3|PiPr3|PtBu3|P\([^()]{1,20}\)3|PPh2(?:Me|Et|Cy)|P(?:Me|Et|Cy)2Ph|PMePh2|PEtPh2|py|MeCN|NCMe|THF|NH3|IMes|IPr|SIMes)\)?/, 2], [/^\(?NO\)?/, 3],
  [/^\(P(?:\([^()]{1,20}\)3|(?:Ph|Me|Et|Cy|i-?Pr|[nt]-?Bu)\d?(?:Ph|Me|Et|Cy|i-?Pr|[nt]-?Bu))\)/, 2], [/^\(?(?:dppe|dppm|dppp|dppb|dppf|dmpe|dcpe|depe|dippe|dtbpe|tmeda|TMEDA|en|bpy|phen|cod|COD|nbd|NBD)\)?/, 4],
  [ONE_ELECTRON, 1],
];
/** The metal's electrons with a complex's CHR as an alkylidene, 2 each, the least there can be with ligands that aren't in the list; 0 where it writes a charge. */
function electronsWith(label: string, ylidene: RegExpExecArray): number {
  const typed = (label.slice(0, ylidene.index) + label.slice(ylidene.index + ylidene[0].length)).replace(/[-−⁻]$/, ''), minus = /[-−⁻]$/.test(label) ? 1 : 0;
  // (its ligands before the metal, Cp(CO)2FeBr: from the metal)
  const whole = /^\(|^(?:Cp\*?|C5H5|C5Me5)\(/.test(typed) ? metalFormula(typed) : typed;
  const rings = /^((?:Cp\*?|C5H5|C5Me5|Tp\*?)?)(\d?)([A-Z][a-z]?)/.exec(whole), own = rings && groupNumber(elementNumber(rings[3]) ?? 0);
  if (!rings || !own) return 0;
  let sum = own + minus + (rings[1] ? 5 * (Number(rings[2]) || 1) : 0) + 2 * (Number(ylidene[3]) || 1), rest = whole.slice(rings[0].length);
  while (rest) {
    const hit = COUNTED.find(([x]) => x.test(rest));
    // (any other ligand gives one electron at least)
    const other = hit ? null : /^(?:\((?:[^()]|\([^()]{0,20}\)){1,40}\)|[A-Z][^()]{0,20})(\d?)/.exec(rest);
    if (other) { sum += Number(other[1]) || 1; rest = rest.slice(other[0].length); continue; }
    if (!hit) return 0;
    rest = rest.slice(hit[0].exec(rest)![0].length);
    const n = /^\d/.exec(rest)?.[0] ?? '';
    sum += hit[1] * (Number(n) || 1);
    rest = rest.slice(n.length);
  }
  return sum;
}

/** The label of a cation whose charge isn't in it, CpFe(CO)2(CHPh) of [CpFe(CO)2(CHPh)]BF4, with its CHR written as the alkylidene it is where the metal has 18 electrons so; any other label as it is. */
export function cationYlidene(label: string): string {
  if (label.length >= 80 || NICKNAMES[label]) return label;
  // (its CHR before the metal or with the group first, (PhCH)FeCp(CO)2 and CpFe(CO)2(PhCH): as (CHPh) after it)
  const typed = ylideneBehind(label).replace(/\((Ph|C6H5|Cy|Mes)CH\)/, '(CH$1)'), ylidene = YLIDENE.exec(typed);
  if (!ylidene || ylidene[1] || ylidene[2] === 'CH2' || !carbenesOn(leadingMetal(metalFormula(typed)) ?? 0) || electronsWith(typed, ylidene) !== 19) return label;
  return `${typed.slice(0, ylidene.index)}(=${ylidene[2]})${ylidene[3]}${typed.slice(ylidene.index + ylidene[0].length)}`;
}

/** A label with its alkylidenes before the metal, (PhCH)RuCl2(PCy3)2, with them after it; any other as it is. */
export function ylideneBehind(label: string): string {
  // (a ring between the two, (PhCH)CpFe(CO)2)
  const ring = /^(\((?:(?:Ph|C6H5|Cy|Mes)CH|CH(?:Ph|C6H5|Cy|Mes))\))(Cp\*?)([A-Z][a-z]?)(?=[A-Z(])/.exec(label);
  if (ring) label = `${ring[1]}${ring[3]}(${ring[2]})${label.slice(ring[0].length)}`;
  const first = YLIDENE_FIRST.exec(label);
  return first && carbenesOn(elementNumber(first[4]) ?? 0) ? `${first[4]}(CH${first[1] ?? first[2]})${first[3]}${label.slice(first[0].length)}` : label;
}

/** Praseodymium with three groups of its own ([1]), Pr(OTf)3 or Pr(Cp)3, and ligands or water after them: a propyl has one bond. */
export const PRASEODYMIUM = /^Pr(\((?=O[A-Z\dit]|O-[it]|NO3\)|N\(|N(?:R|Me|Et|Tf|iPr)2\)|N3\)|Cp\*?\)|C5(?:H|Me)5\)|CH2SiMe3\)|CH\(SiMe3\)2\)|CF3SO3\)|ClO4\)|acac|hfac|dpm|thd|tmhd|fod|S2C)(?:[^+\-−]|-(?=iPr|tBu)){1,40}\)3(?:[(·•].{0,20})?)$/;
/** One or two alkylidenes before their metal ([4]), (PhCH) or (CHPh). */
const YLIDENE_FIRST = /^\((?:(Ph|Me|Et|C6H5|Cy|Mes|t-?Bu)CH|CH(Ph|Me|CH3|Et|C6H5|Cy|Bn|Mes|t-?Bu|CMe3|CMe2Ph|SiMe3|OMe|OEt|CH=C(?:Ph2|Me2|HPh|HMe)))\)(2?)([A-Z][a-z]?)(?=[A-Z(])/;
/** An alkylidene in brackets, with or without its double bond ([1]), CH2 or CH and a group ([2]), and how many ([3]). */
const YLIDENE = /\((=?)(CH2|CH(?:Ph|Me|CH3|Et|C6H5|Cy|Bn|Mes|t-?Bu|CMe3|CMe2Ph|SiMe3|OMe|OEt|CH=C(?:Ph2|Me2|HPh|HMe)))\)(2?)(?!\d)/;

/**
 * The graph with its alkylidenes, read as `count` alkyls that have a bromine as a mark, given their double bond to the metal and rid of the mark;
 * null where such a carbon isn't on a metal (the vinyl group of PdCH2C(=CHPh)Me), or where the metal has not that many electrons (Cp2Zr(CHMe)Cl, an alkyl with a chlorine).
 */
function withYlidenes(g: MiniGraph | null, count: number): MiniGraph | null {
  if (!g) return null;
  const others = (i: number): number[] => g.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
  const marks = g.atoms.flatMap((a, i) => (a.z === 35 && others(i).length === 1 && g.atoms[others(i)[0]].z === 6 ? [i] : [])).filter((i) => others(others(i)[0]).some((m) => isMetal(g.atoms[m].z)));
  if (marks.length !== count) return null;
  const carbons = new Set(marks.map((i) => others(i)[0]));
  const bonds = g.bonds.filter((b) => !marks.includes(b.a) && !marks.includes(b.b)).map((b) => ((carbons.has(b.a) && isMetal(g.atoms[b.b].z)) || (carbons.has(b.b) && isMetal(g.atoms[b.a].z)) ? { ...b, order: 2 as const } : b));
  for (const c of carbons) {
    const metal = others(c).find((m) => isMetal(g.atoms[m].z))!, column = groupNumber(g.atoms[metal].z);
    // (a carbonyl and a ligand by its pair take none of them)
    const own = (i: number): number => g.bonds.reduce((t, b) => t + ((b.a === i && b.b !== metal) || (b.b === i && b.a !== metal) ? b.order : 0), 0), full: Record<number, number> = { 7: 3, 8: 2, 15: 3, 16: 2 };
    const pair = (i: number): boolean => (g.atoms[i].z === 6 ? others(i).length === 2 && others(i).some((o) => g.atoms[o].z === 8) : own(i) >= (full[g.atoms[i].z] ?? 9));
    if (column && bonds.reduce((t, b) => t + ((b.a === metal && !pair(b.b)) || (b.b === metal && !pair(b.a)) ? b.order % 9 : 0), 0) > column) return null;
  }
  const now = new Map<number, number>();
  g.atoms.forEach((_, i) => { if (!marks.includes(i)) now.set(i, now.size); });
  return { ...g, atoms: g.atoms.filter((_, i) => now.has(i)), bonds: bonds.map((b) => ({ ...b, a: now.get(b.a)!, b: now.get(b.b)! })) };
}

/**
 * Whether a label's TMP isn't the 2,2,6,6-tetramethylpiperidide of a reagent, TMPMgCl, LiTMP or Zn(TMP)2: a longer name, TMPA, TMPP or PTMP, or
 * one alone on a metal that has a tetramesitylporphyrin of that name, Zn(TMP), Fe(TMP)Cl or Ru(CO)(TMP), which no list has.
 */
function otherTmp(label: string): boolean {
  if (!label.includes('TMP') || NICKNAMES[label] || !BUILT_IN.has('TMP')) return false;
  // (H2TMP and H2(TMP) are the free porphyrin)
  if (/^H2\(?TMP\)?$/.test(label)) return true;
  if (/[PT]TMP|TMP(?:[ADPSOTEVNRFGW](?![a-z])|Y)/.test(label)) return true;
  // (its salts, and those with two or written first, are amides)
  if (/^\(?TMP|TMP\)?[2-4]|(?:Bu|Et|Me|Pr)2Al\(?TMP/.test(label)) return false;
  const metals = [...label.matchAll(/[A-Z][a-z]?/g)].map((m) => elementNumber(m[0]) ?? 0).filter((z) => isMetal(z));
  const alkali = metals.some((z) => [3, 11, 19, 37, 55].includes(z)), rest = metals.filter((z) => ![3, 11, 19, 37, 55].includes(z));
  if (alkali && rest.every((z) => [12, 13, 30, 48].includes(z))) return false;
  // (one on magnesium with a halide or an alkyl)
  return rest.length > 0 && !(rest.every((z) => z === 12) && /Cl|Br|I(?![a-z])|Me|Et|Bu|Pr/.test(label));
}

/** The groups an alkylidene's carbon has beside its hydrogen, by their usual names. */
const ON_YLIDENE = /^(?:Ph|Me|Et|Ar|Cy|Mes|Tol|TMS|Bn|R[1-9]?|CH3|C6H5|C2H5|C6H4(?:Me|OMe|F|Cl|Br|CF3|NO2|NMe2)|C6D5|CD3|CO2(?:Me|Et|tBu)|(?:[inst]-?)?(?:Pr|Bu)|CMe3|C\(C[HD]3\)3|CMe2Ph|Si(?:Me|Et)3|NMe2|CH=C(?:Ph2|Me2|HPh|HMe)|F|Cl|Br|I)$/;
/** A bracket with what is in it, the = before that and the count after it. */
// redos-ok: at most 120 characters (alkylidenes)
const IN_BRACKET = /\((=?)((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)(\d*)/g;
/** What ends a chain of counted brackets, the Ph of (CHMe)2Ph or the CH2OMe of (CHMe)2CH2OMe, at the label's end, with its charge; or with a ligand in brackets after it. */
const CHAIN_CAP = /^(?:CH2){0,20}(?:CH3|CF3|CN|CO2(?:H|Me|Et|Bn|[it]-?(?:Pr|Bu))|CO(?:Me|Ph|NH2)|CHO|C2H5|C6H5|C6H11|C6F5|C6H4(?:Me|OMe|F|Cl|Br|CF3|NO2)|Me(?!s)|Et|Ph|Cy|Tol|Mes|Np|[in]?-?Pr|[inst]?-?Bu|Bn|Ar|O(?:H|Me|Et|Ph|Ac|Bn|TMS|TBS)|N(?:H|Me|Et|Ph)2|NH(?:Me|Et|Ph|Ac|Boc|Ts|[inst]?-?(?:Pr|Bu))|P(?:Me|Et|Ph|Cy)2|S(?:H|Me|Et|Ph)|SiMe3|SnMe3)(?=(?:\](?:[2-4²³⁴]?[+\-−⁺⁻])?|[+\-−⁺⁻])?$|\()/;
/** The same before it, the Ph of Ph(CHMe)2PtCl. */
const CHAIN_HEAD = /^(?:CH3|CF3|NC|C2H5|C6H5|Me|Et|Ph|(?:p-?)?Tol|[in]?-?Pr|[inst]?-?Bu|Bn|Ar|HO|MeO|EtO|PhO|(?:H|Me)2N|(?:H|Me|Ph)S)$/;
/** Alkylidenes with no hydrogen beside their carbon to lose, which metals of groups 5 to 9 keep: CHtBu, CHPh, CHCMe2Ph, CHSiMe3, CPh2. */
const STABLE_YLIDENE = /^C(?:[HD]\(?(?:t-?Bu|CMe3|C\(C[HD]3\)3|CMe2Ph|Ph|Ar|Mes|Tol|TMS|SiMe3|C6[HDF]\w{1,8})\)?|Ph2|Ar2)$/;
/**
 * Whether two or more bracketed groups counted together, the (CHMe)2 of PtCl(CHMe)2Ph, are how a chain is written: `text` the group's, `metal` what it
 * is on. Not the CHtBu or CHPh of a metal of groups 5 to 9, W(CHtBu)2Ph, nor one written from its other end, MeCH.
 */
const counted2 = (text: string, count: string, metal: number): boolean => Number(count) > 1 && /^C[HD\dA-Z(]/.test(text) && !!ylideneIn(text) && !/^C[DH]?$/.test(text)
  && !/2C$|C[HD]$/.test(text) && !(STABLE_YLIDENE.test(text) && (groupNumber(metal) ?? 0) >= 5 && (groupNumber(metal) ?? 0) <= 9);
/** The chain a label's text starts with on a metal, counted groups and what ends it, the (CHMe)2Ph of PtCl(CHMe)2Ph; or ''. Null where a ligand in brackets after it, PtCl(CHMe)2Ph(PMe3), leaves the Ph either's, or where the label has a charge, whose place a chain leaves open. */
export function countedChainAt(text: string, metal: number): string | null {
  const head = /^\(([^()]{3,12}|[^()]{1,6}\([^()]{1,10}\))\)(\d{1,2})/.exec(text);
  if (!head || !counted2(head[1], head[2], metal)) return '';
  const cap = CHAIN_CAP.exec(text.slice(head[0].length));
  if (!cap) return '';
  return /^(?:\(|\]?[\d²³⁴]?[+\-−⁺⁻])/.test(text.slice(head[0].length + cap[0].length)) ? null : head[0] + cap[0];
}
/** Whether a label is a chain of counted groups from its far end to its metal, Ph(CHMe)2PtCl. */
export function startsWithChain(label: string): boolean {
  const head = /^\[?([^()[\]]{1,8})\(([^()]{3,12})\)(\d{1,2})([A-Z][a-z]?)/.exec(label);
  return !!head && CHAIN_HEAD.test(head[1]) && counted2(head[2], head[3], elementNumber(head[4]) ?? 0);
}
/** What an alkylidene's bracket writes on its carbon beside the hydrogen or deuterium, `h` (`one`, the Ph of CHPh, CH(Ph) and PhCH), or twice (`two`, that of CPh2 and Ph2C); null for any other. */
function ylideneIn(text: string): { one?: string; two?: string; h?: string } | null {
  const two = /^(?:C(Ph|Me|Et|Ar|R)2|(Ph|Me|Et|Ar|R)2C)$/.exec(text);
  if (two) return { two: two[1] ?? two[2] };
  for (const h of ['H', 'D']) {
    const one = [text.startsWith(`C${h}(`) && text.endsWith(')') ? text.slice(3, -1) : '', text.startsWith(`C${h}`) ? text.slice(2) : '', text.endsWith(`C${h}`) ? text.slice(0, -2) : ''].find((x) => ON_YLIDENE.test(x));
    if (one) return { one, h };
  }
  return null;
}
/** Whether a ligand's text is that of an alkylidene, CHPh, CH(Ph) or CPh2. */
export const isYlidene = (text: string): boolean => !!ylideneIn(text);
/** How many carbons a label's metal has on it by a double bond. */
export function metalYlidenes(label: string, ext: number, charge: number): number {
  const g = readLabel(label, ext, charge).g, m = g ? g.atoms.findIndex((a) => !a.dummy && isMetal(a.z)) : -1;
  return m < 0 ? 0 : g!.bonds.filter((b) => b.order === 2 && (b.a === m || b.b === m) && g!.atoms[b.a === m ? b.b : b.a].z === 6).length;
}
/** The bonds a label's metal makes with electrons of its own: a ligand that gives a pair, PMe3, CO, an isocyanide, a carbene with two N or an alkene, is not counted. */
function boundState(g: MiniGraph, m: number): number {
  const on = (i: number) => g.bonds.filter((b) => b.a === i || b.b === i);
  return on(m).reduce((t, b) => {
    const i = b.a === m ? b.b : b.a, x = g.atoms[i], rest = on(i).filter((o) => o !== b), far = (o: MiniBond) => g.atoms[o.a === i ? o.b : o.a];
    const used = valenceOfBonds([b, ...rest].map((o) => o.order), x.z) + (x.hCount ?? 0);
    const gives = b.order === 9 || (!x.dummy && !x.charge && (({ 7: [4], 8: [3], 15: [4, 6], 16: [3, 5, 7], 33: [4, 6], 34: [3, 5] } as Record<number, number[] | undefined>)[x.z]?.includes(used)
      || (x.z === 7 && rest.length === 1 && rest[0].order === 2 && far(rest[0]).z === 8)
      || (x.z === 6 && (used > 4 || (b.order === 1 && !x.hCount && ((rest.length === 1 && rest[0].order > 1 && (far(rest[0]).z === 8 || on(rest[0].a === i ? rest[0].b : rest[0].a).length > 1)) || (rest.length === 2 && rest.every((o) => far(o).z === 7))))))));
    return gives ? t : t + b.order;
  }, 0);
}

/**
 * A metal's label with alkylidenes in brackets, Pd(CHPh)2, Cp2Ti(=CHPh)(PMe3) or W(CO)5(CPh2): each on the metal by a double bond, never a
 * chain of them, nor with the next ligand on their carbon. Read with an astatine in the place of the double bond's second line, as the alkyl ligands
 * they are then. Null where the metal can't have them (Zn(CHPh)2, Cp2Zr(CHPh)2: a CHPh2 or CH2Ph mistyped), undefined for any other label, one
 * with such a bracket in a ligand or a chain of its own too (NaO2C(CHPh)CH3, BrZn(CHMe)CO2Et, Pd(O(CMe2)2O)(PPh3)2).
 */
function alkylidenes(label: string, ext: number, charge: number, link: boolean): LabelRead | null | undefined {
  if (label.length > 120 || !label.includes('C') || /At(?![a-z])/.test(label)) return undefined;
  let bare = false, depth = 0, upTo = 0, joined = false, counted = false, heads = 0;
  const first = leadingMetal(label), lead = first === null ? -1 : (SYMBOLS[first] ?? '').length;
  // (not the Ac or Pr of an acetate or isopropyl before the metal, (AcO)W(CHtBu)2Ph)
  const held = first ?? elementNumber([...label.matchAll(/[A-Z][a-z]?/g)].map((x) => x[0]).find((x) => !/^(?:Ac|Pr|Np|Th)$/.test(x) && isMetal(elementNumber(x) ?? 0)) ?? '') ?? 0;
  let chain: string | null | undefined = startsWithChain(label) ? label : undefined;
  const asAlkyl = label.replace(IN_BRACKET, (all: string, line: string, text: string, count: string, at: number) => {
    const on = ylideneIn(text);
    if (!on) return all;
    // (one in a ligand's own brackets is that ligand's)
    for (; upTo < at; upTo++) depth += label[upTo] === '(' ? 1 : label[upTo] === ')' ? -1 : 0;
    if (depth > 0) return all;
    const after = label.slice(at + all.length);
    if (!line) bare = true;
    heads++;
    // (with a carbon group after it and no bracket between, PdCl(CHMe)Ph, it may be a chain)
    if (!line && !count && /^(?:C(?![a-z])|Me|Et|Ph|[in]?-?Pr|[inst]?-?Bu|Bn|Ar)/.test(after)) joined = true;
    const tail = line ? '' : countedChainAt(label.slice(at), held);
    if (tail !== '') chain = chain === null ? null : tail;
    if (at === lead && Number(count) > 1 && !after) counted = true;
    return `${on.one ? `(C${on.h}At(${on.one}))` : `(CAt(${on.two})2)`}${count}`;
  });
  if (!heads || !holdsMetal(label)) return undefined;
  if (chain !== undefined) return chain === null || charge ? null : undefined;
  const own = readLabel(asAlkyl, ext, charge, 0, link), g = own.g, metals = g ? g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : [])) : [];
  if (!g || metals.length !== 1) return counted && !g ? null : undefined;
  const [m] = metals, column = groupNumber(g.atoms[m].z) ?? 0;
  const spare = new Set(g.atoms.flatMap((a, i) => (a.z === 85 ? [i] : [])));
  const end = (b: { a: number; b: number }, i: number): number | undefined => (b.a === i ? b.b : b.b === i ? b.a : undefined);
  const carbons = new Set([...spare].flatMap((d) => g.bonds.flatMap((b) => end(b, d) ?? [])));
  const doubled = g.bonds.map((b) => (carbons.has(end(b, m) ?? -1) && b.order === 1 ? { ...b, order: 2 } : b));
  // (each on the metal; else a group's own carbon, in a chain)
  if (!spare.size || doubled.filter((b, i) => b !== g.bonds[i]).length !== spare.size) return undefined;
  const can = dBlock(g.atoms[m].z) && column <= 10;
  if (joined && (!can || column < 5 || column > 9)) return undefined;
  // (one with its = written and read as before is left so, where this can't do it; and on a main-group metal only a count of them says that they are ligands)
  const none = !bare ? undefined : can || counted ? null : undefined;
  if (!can) return none;
  // (and no more bonds than the metal has electrons for)
  if (boundState({ atoms: g.atoms, bonds: doubled.filter((b) => !spare.has(b.a) && !spare.has(b.b)) }, m) + ext + g.atoms[m].charge + charge > (HIGHEST_STATE[SYMBOLS[g.atoms[m].z]] ?? column)) return none;
  const kept = g.atoms.flatMap((_a, i) => (spare.has(i) ? [] : [i])), place = new Map(kept.map((i, k) => [i, k]));
  // (all that names atoms by their numbers, numbered as they are without those)
  const moved = (set?: Set<number>) => set && new Set([...set].flatMap((i) => place.get(i) ?? []));
  return {
    ...own, pos: undefined, written: moved(own.written), salt: moved(own.salt), over: own.over.flatMap((o) => (place.has(o.atom) ? [{ ...o, atom: place.get(o.atom)! }] : [])),
    g: { ...g, atoms: kept.map((i) => ({ ...g.atoms[i] })), bonds: doubled.filter((b) => !spare.has(b.a) && !spare.has(b.b)).map((b) => ({ ...b, a: place.get(b.a)!, b: place.get(b.b)! })) },
  };
}

function readLabel(label: string, ext: number, charge: number, mass = 0, link = false): LabelRead {
  const r: LabelRead = { g: null, over: [] };
  if (label.length > MAX_LABEL_TEXT) return r;
  // (the amine of a complex ion that ends with it, K[PtCl3PhNH2] or [Pd(PPh3)2PhNH2]2+, by the ion's charge)
  const ionic = NICKNAMES[label] ? null : amineInIon(label);
  if (ionic) return { ...readLabel(ionic, ext, charge, mass, link), pos: undefined };
  // (a hydrogen, a deuterium too, has one bond: C(=H)3, C(=D)3, C(=HHH) and C(#H) are mistyped, and not read as a CH3 or CH)
  if (/[=#≡][HDT]\d*(?=$|[()[\]]|[HDT](?![a-z]))/.test(label) && !NICKNAMES[label]) return r;
  // (an acyl group with its double bond written last, CH3C=O or PhC=O, joined by its C as CH3C(=O) is; not a chain that has its bond's place at its start, CH2C=O)
  if (ext === 1 && !charge && !mass && label.length < 40 && /[A-Za-z\d₀-₉)]C=O$/.test(label) && !NICKNAMES[label]) {
    const own = readLabel(`${label.slice(0, -2)}(=O)`, ext, 0, 0, link);
    if (own.g && !own.over.length && !own.doubt && joinsLast(own.g)) return { ...own, pos: own.pos && new Map([...own.pos].map(([at, k]) => [at > label.length - 2 ? at - 1 : at, k])) };
  }
  /** Is its CHR, on a metal of groups 4 to 9, an alkyl for the electrons that metal has? */
  let alkyl = false;
  // (alkylidenes in brackets on a metal, RuCl2(PCy3)2(=CHPh), Mo(NAr)(CHtBu)(OtBu)2 or (PhCH)RuCl2(PCy3)2: read as alkyls with a mark, whose carbons then have the double bond)
  if (!ext && !charge && !mass && label.length < 80 && !NICKNAMES[label] && label.includes('CH') && !/C(?:H\d?)?Br/.test(label)) {
    // (in square brackets with no charge, [CpMo(CO)3(CHPh)OMe]: as without them)
    const boxed = /^\[([^[\]]{1,78})\]$/.exec(label);
    if (boxed && YLIDENE.test(boxed[1])) return { ...readLabel(boxed[1], 0, 0, 0, link), pos: undefined };
    const typed = ylideneBehind(label);
    const ylidene = YLIDENE.exec(typed), rest = ylidene ? typed.slice(ylidene.index + ylidene[0].length) : '';
    const electrons = ylidene ? electronsWith(typed, ylidene) : 0;
    // (nor counted ones with a group after them, WCl(CHMe)2Ph: a chain, as alkylidenes has it)
    const chained = !!ylidene && !ylidene[1] && countedChainAt(typed.slice(ylidene.index), leadingMetal(metalFormula(typed)) ?? 0) !== '';
    const carbene = ylidene && !chained && (ylidene[1] || (ylidene[2] === 'CH2'
      // (a methylidene with no = only beside one group on a tantalocene, Cp2Ta(CH2)Me; elsewhere a benzyl's or a neopentyl's CH2)
      ? /Cp/.test(typed) && /^(?:Cp\*?2)?(?:Ta|Nb)(?:\(?Cp\*?\)?2)?\(CH2\)\(?(?:Me|CH3|Cl|I)\)?$|^Cp\*?2(?:Ta|Nb)(?:\((?:Me|CH3|Cl)\)|Me|Cl)\(CH2\)$/.test(typed)
      // (not an alkyl with one more group, CpFe(CO)2(CHPh)OMe or CpMo(CO)3(CHPh)OMe, 18 electrons as that and 20 with it on the metal, nor the carbanion of CpFe(CO)2(CHPh)−; a cation's has one more here, cationYlidene)
      : carbenesOn(leadingMetal(metalFormula(typed)) ?? 0) && (electrons <= 18 || !(ONE_ELECTRON.exec(rest)?.[0] === rest || /^[-−⁻]$/.test(rest) || /^CHO(?:Me|Et)$/.test(ylidene[2])))));
    // (an alkoxycarbene that would give its metal more than 18 electrons, a cation's written with no charge, is not read, never as an acyl)
    if (ylidene && !chained && !carbene && /^CHO(?:Me|Et)$/.test(ylidene[2]) && electrons === 19) return r;
    alkyl = !!ylidene && !chained && !carbene && ylidene[2] !== 'CH2' && carbenesOn(leadingMetal(metalFormula(typed)) ?? 0);
    if (ylidene && carbene) {
      const marked = `(${ylidene[2] === 'CH2' ? 'CH2Br' : `CHBr${ylidene[2].slice(2).replace(/^t-?Bu$/, 'CMe3')}`})`, count = Number(ylidene[3] || 1);
      const own = readLabel(typed.slice(0, ylidene.index) + marked.repeat(count) + rest, 0, 0, 0, link), g = own.over.length ? null : withYlidenes(own.g, count);
      // (19 electrons with no charge, CpFe(CO)2(CHPh): a cation's whose + was left out)
      if (g) return { ...own, g, pos: undefined, written: undefined, ...(electrons === 19 && !ylidene[1] && !own.doubt ? { doubt: 'cation' as const } : {}) };
    }
  }
  // (TBACl or TBAPF6, tetrabutylammonium's, where it isn't read as that salt: no tritium on a boron)
  if (/^\(?TBA/.test(label) && !NICKNAMES[label] && (ext || charge || !(respelled(label) ?? plainSalt(label)))) return charge ? { ...r, chargedSalt: true } : r;
  const spelled = mass || NICKNAMES[label] ? null : respelledChalcogen(label, ext, charge);
  if (spelled) return { ...readLabel(spelled, ext, charge, 0, link), pos: undefined };
  // (a ring closed on (CH2O)2, (CH2O)2PPh or (CH2O)2CMe2, is not a chain of two links)
  if (!ext && /^\(CH2(?:O|S|Se)\)[2-9](?:P(?![a-z]|MB)|B(?![a-z])|C(?=[MEP][a-z]\d|=|\(|H(?![23]))|S(?![a-z]|EM)|Si)/.test(label)) return r;
  // (a sulfone or sulfuryl halide on its own with its oxygens first, O2SMe2 or O2SCl2: as SO2Me2)
  if (!ext && !charge && !mass && !NICKNAMES[label] && /^O2S(?:(?:Me|Et|Ph|Bn|Cl|F|Br|CF3|OMe|OEt|OPh|NMe2)2|\((?:Me|Et|Ph|Bn|CF3|CH3|C6H5|OMe|OEt|OPh|OH|NH2|NMe2|NEt2)\)2)$/.test(label)) return { ...readLabel(`SO2${label.slice(3)}`, 0, 0, 0, link), pos: undefined };
  // (glyme in capitals, no yttrium)
  if (!mass && !NICKNAMES[label] && /^(?:GLYME|Glyme)$/.test(label)) return { ...readLabel('glyme', ext, charge, 0, link), pos: undefined };
  // (a methylidene before its metal's ring, (CH2)CpFe(CO)2: on the metal, not on the ring)
  const methylidene = ext || mass || NICKNAMES[label] ? null : /^\(CH2\)(Cp\*?(?:Fe|Ru|Os|Mn|Re|Mo|W))(?=\()/.exec(label);
  if (methylidene) return { ...readLabel(`${methylidene[1]}(=CH2)${label.slice(methylidene[0].length)}`, 0, charge, 0, link), pos: undefined };
  const byIon = porphyrinSalt(label);
  if (byIon) return { ...readLabel(byIon, ext, charge, mass, link), pos: undefined };
  if (otherTmp(label)) return r;
  const reordered = mass || NICKNAMES[label] ? null : respelledGroup(label, ext);
  if (reordered) return { ...readLabel(reordered, ext, charge, 0, link), pos: undefined };
  const carbenes = alkyl || mass || NICKNAMES[label] ? undefined : alkylidenes(label, ext, charge, link);
  if (carbenes !== undefined) return carbenes ?? r;
  // (one alkylidene with its double bond to the metal written in its brackets, RuCl2(PCy3)2(=CHPh): as with it last, RuCl2(PCy3)2=CHPh)
  const ylidene = !ext && !charge && !mass && label.length < 80 && !NICKNAMES[label] ? /\(=(CH2|CPh2|CH(?:Ph|Me|Et|C6H5|t-?Bu|CMe3))\)(?!\d)/.exec(label) : null;
  if (ylidene && label.split('=').length === 2 && /\d|\)$/.test(label) && (leadingMetal(label) !== null || /[A-Z][a-z]?\(=/.test(label))) {
    // (after a halide, not after a ligand's bracket, which would take the double bond)
    const rest = `${label.slice(0, ylidene.index)}${label.slice(ylidene.index + ylidene[0].length)}`.replace(/^([A-Z][a-z]?)((?:F|Cl|Br|I)\d?)((?:\([A-Za-z\d]{1,16}\)\d?){1,4})$/, '$1$3$2');
    const own = readLabel(`${rest}=${ylidene[1]}`, 0, 0, 0, link);
    if (own.g && !own.over.length && own.g.atoms.some((a, i) => isMetal(a.z) && own.g!.bonds.some((b) => b.order === 2 && (b.a === i || b.b === i)))) return { ...own, pos: undefined };
  }
  // (methoxide and methanethiolate with their minus typed, CH3O−: joined by the O, as MeO− is)
  const methoxide = ext <= 1 && !charge && !mass && !NICKNAMES[label] ? /^CH3([OS][-−])$/.exec(label) : null;
  if (methoxide) return { ...readLabel(`Me${methoxide[1]}`, ext, 0, 0, link), pos: undefined };
  // (an unsaturated acid's anion written from its oxygens, O2CCH=CH2: a carboxylate, not a peroxide)
  const acrylate = ext <= 1 && !mass && !NICKNAMES[label] ? /^O2C((?:CH2|CH|CMe|C\((?:Me|CH3)\))?(?:CH=C|C[≡#]C|=C|C\(=CH2\)).{0,16})$/.exec(label) : null;
  if (acrylate) { const own = readLabel(`OC(=O)${acrylate[1].replace(/^C(?:Me|\((?:Me|CH3)\))=CH2$/, 'C(=CH2)Me')}`, ext, charge, 0, link); if (own.g && !own.over.length) return { ...own, pos: undefined }; }
  // (Pr³⁺, Ac³⁺ or Np⁴⁺ alone, or with its digit or all of it on the line, Ac3+, is the metal's ion, not a propyl, acetyl or neopentyl: none of those has two charges or more)
  const cation = ext === 0 && !charge && !mass ? /^([A-Z][a-z])([²³⁴2-4])[⁺+]$/.exec(numberFirst(label.trim())) : null;
  if (cation && NICKNAMES[cation[1]] && isMetal(elementNumber(cation[1]) ?? 0)) {
    r.g = { atoms: [{ z: elementNumber(cation[1])!, charge: '²³⁴234'.indexOf(cation[2]) % 3 + 2, aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
    return r;
  }
  // (praseodymium's alkoxides, amides, carboxylates and the like, Pr(OTf)3 and Pr(N(SiMe3)2)3, as neodymium's are read: a propyl has one bond)
  const praseodymium = ext || charge || mass || NICKNAMES[label] ? null : PRASEODYMIUM.exec(label);
  if (praseodymium) {
    const own = readLabel(`Nd${praseodymium[1]}`, 0, 0, 0, link);
    if (own.g && !own.over.length) return { ...own, g: { ...own.g, atoms: own.g.atoms.map((x) => (x.z === 60 ? { ...x, z: 59 } : x)) } };
  }
  // (H2+, H3+ and D2+ are that many hydrogens with one charge between them: no structure is made of them, so they are flagged)
  if (!NICKNAMES[label] && /^[HDT][2-9][+\-−]{1,4}$/.test(label.trim())) return r;
  // (an oxidation number, Co(III), Pt(IV)Cl4 or [Fe(III)(CN)6], is not iodine or vanadium: not read, so it is flagged; by the text as typed)
  if (!NICKNAMES[label] && writesOxidation(label, ext)) return r;
  // (a phosphate, phosphinate or dithiophosphate group written before its metal, (H2PO4)K or ((EtO)2PO2)PdCl, as with
  // the metal first: read in that order it was the acid with a hydride or a bare metal beside it)
  const behind = ext || charge || NICKNAMES[label] ? null : /^\((.{1,60}(?:PO[234]|AsO2|PS2)|(?:O2|S2)P.{1,40})\)([A-Z][a-z]?)(.{0,20})$/.exec(label);
  if (behind && closes(behind[1]) && isMetal(elementNumber(behind[2]) ?? 0)) return { ...readLabel(`${behind[2]}${behind[3]}(${behind[1]})`, ext, charge, mass, link), pos: undefined };
  // (a phosphine before an alkali metal is no salt of it, nor an acyl beside a phosphoryl group on the P's own: not read)
  if (!NICKNAMES[label] && (/\)3P\)(?:Li|Na|K|Rb|Cs)$/.test(label) || (!ext && /^\(.{1,40}2P[OS]\)(?:CHO|C\(O\))/.test(label)))) return r;
  // (a salt with its anion in brackets, K2(PtCl4) or K3(Fe(CN)6), as K2PtCl4 is read)
  const salt2 = ext || charge || NICKNAMES[label] ? null : /^((?:Li|Na|K|Rb|Cs)[2-4])\((.{2,60})\)$/.exec(label);
  if (salt2 && closes(salt2[2])) {
    const bare = readLabel(salt2[1] + salt2[2], ext, charge, mass, link);
    // (one not read so is not read at all, rather than as a metal with one alkali metal on it and a hydride)
    // (but an abbreviation is read in its brackets, Li2(BINOL))
    if (bare.g && !bare.over.length && !bare.doubt) return { ...bare, pos: undefined };
    if (!NICKNAMES[salt2[2]]) return r;
  }
  // (a bipyridine or phenanthroline with two groups and no positions, Me2bpy, is not read, never as one with methyls on its metal)
  if (!NICKNAMES[label] && /(?:^|\()(?:Me|Et|Ph|OMe|CF3|Cl|Br|F)2(?:bpy|bipy|phen)(?![a-z])/.test(label)) return r;
  // (one CO with no count before a metal that has a bond is an acyl group's, the (CO)ZrCp2Cl of an acylzirconocene)
  if (!NICKNAMES[label] && !(ext > 0 && /^\(CO\)[A-Z]/.test(label))) label = (ext ? null : loosePhosphinite(label)) ?? lewisAdduct(metalFormula(label));
  // (a phenylene with deuterium, C6D4Me, as C6H4Me is read, its four hydrogens deuterium)
  if (/C6D4(?!\d)/.test(label) && !NICKNAMES[label]) return deuterated(label, ext, charge, mass, link);
  if (!NICKNAMES[label] && ringWithoutPlaces(label)) return r;
  if (!NICKNAMES[label] && sideOnLigand(label)) return r;
  // (a nitrate with no brackets after other ligands, Cu(PPh3)3NO3, Co(en)2Cl2NO3 or PdNO3, on the metal by its oxygen as (NO3) is)
  if (/(?:\)|^[A-Z][a-z]?O?|(?:^[A-Z]|[a-z\d)])(?:Cl|Br|F|I)|(?:OAc|Me|Et|Ph|Bn|Cp\*?|O2C(?:H|CH3|C2H5|C6H5|CF3)))\d?NO3$/.test(label) && label !== 'AgNO3' && !NICKNAMES[label] && leadingMetal(label) !== null) label = `${label.slice(0, -3)}(NO3)`;
  // (the water of H2OPtCH2, joined at its CH2, in brackets, not an oxide and two hydrides)
  const aqua = !NICKNAMES[label] ? /^(?:H2O([A-Z][a-z]?)((?:CH2){1,8})|((?:CH2){1,8})([A-Z][a-z]?)(?:OH2|\(OH2\)))$/.exec(label) : null, aquaGroup = aqua ? groupNumber(elementNumber(aqua[1] ?? aqua[4]) ?? 0) ?? 0 : 0;
  if (aqua && aquaGroup >= 3 && aquaGroup <= 12) label = ext > 0 ? `${aqua[2] ?? aqua[3]}${aqua[1] ?? aqua[4]}(OH2)` : `H2O${aqua[1] ?? aqua[4]}${aqua[2] ?? aqua[3]}`;
  if (!NICKNAMES[label]) {
    // (CNLi and SO2HNa, the cation written last: LiCN and NaHSO2)
    const last = charge ? null : /^(?:(CN|NC|HSO2|SO2H)(Li|Na|K|Rb|Cs)|(CN)(Cu|Ag|Au|Tl))$/.exec(label)?.filter((x) => x !== undefined);
    // (whole salts, with no atom for a bond)
    if (ext && (last || /^(?:Li|Na|K|Rb|Cs)(?:HSO2|\((?:HSO2|SO2H)\))$/.test(label))) return r;
    if (last) return { ...readLabel(last[2] + (last[1].length === 2 ? 'CN' : 'HSO2'), ext, charge, mass, link), pos: undefined };
    // (a ring with three groups or more and no positions for them, C6H3Me2, C6HMe4 or C6(Me)5: not read, never as a chain of six carbons)
    if (/(?:C6(?:H[23]?(?![\da-z])|\()|.C6(?:(?:Me|Et|Cl|Br|I|OMe)[45]|F[2-4](?!\d)))/.test(label) && !/C6(?:H[23]?)?\($/.test(label)) return r;
  }
  const placed = NICKNAMES[label] ? label : arylPlaces(label, holdsMetal(label));
  if (placed !== label) return { ...readLabel(placed, ext, charge, mass, link), pos: undefined };
  // (a silyl isocyanate's isomer on a structure, (Me3Si)2NCO as (iPr)2NCO: the carbamoyl group, joined by its C)
  const carbamoyl = ext === 1 && !charge && !mass && !NICKNAMES[label] ? /^\((Me3Si|Et3Si|Ph3Si|TMS|TES|TBS|TIPS)\)2N(CO|C\(O\)|CS)$/.exec(label) : null;
  if (carbamoyl) return { ...readLabel(`C(=${carbamoyl[2] === 'CS' ? 'S' : 'O'})N(${carbamoyl[1]})2`, ext, 0, 0, link), pos: undefined };
  // (the anion of an ester's or acid's carbonyl on its own, EtO2C−: its − on the C, as in CO2Et−)
  const carbonyl = ext || mass || NICKNAMES[label] ? null : /^(?:(Me|Et|Ph|Bn|[int]?-?Pr|[inst]?-?Bu|H)O2C|CO2(Me|Et|Ph|Bn|[int]?-?Pr|[inst]?-?Bu|H))([-−]?)$/.exec(label);
  if (carbonyl && (carbonyl[3] ? !charge : charge === -1 && carbonyl[1])) {
    // (an acid's is the formate, its − on an O)
    if ((carbonyl[1] ?? carbonyl[2]) === 'H') return { ...r, g: parseSmiles(carbonyl[3] ? '[O-]C=O' : 'OC=O'), oxyanion: carbonyl[3] ? undefined : true };
    const own = readLabel(`CO2${carbonyl[1] ?? carbonyl[2]}`, 0, 0, 0, link).g;
    // (typed on the line the − is the graph's; beside the label it is the caller's to add)
    if (own) return { ...r, g: { ...own, atoms: own.atoms.map((x, k) => (k ? x : { ...x, hCount: 0, charge: carbonyl[3] ? -1 : 0 })) }, oxyanion: carbonyl[3] ? undefined : true };
  }
  if (!ext && !mass && !NICKNAMES[label]) {
    const other = respelled(label), salt = plainSalt(label), borate = borateSalt(label);
    // (a sulfone or sulfonamide has no charge to take)
    if (other && charge && label.startsWith('O2S')) return { ...r, chargedSalt: true };
    if (other) return { ...readLabel(other, 0, charge, 0, link), pos: undefined };
    // (a salt with a charge of its own beside it, CaC2 with 2+, or two ureas' worth of N and CO, is no compound its text tells)
    if ((charge && (salt || borate)) || label === '(MeNCO)2') return r;
    if (salt) return { ...r, g: parseSmiles(salt) };
    const anion = borate && buildLabel(borate.borate, 0);
    if (borate && anion?.g && !anion.over.length && !anion.doubt && organoborate(anion.g)) return { ...r, g: { atoms: [...anion.g.atoms, { z: elementNumber(borate.metal)!, charge: 1, aromatic: false, dummy: false }], bonds: anion.g.bonds } };
  }
  // (two metals of a cluster typed as one formula, K4Mo2Cl8 or Re2Cl82−: which metal holds which halide isn't told by its text)
  if (/^(?:(?:Li|Na|K|Rb|Cs|Tl)\d?|\(NH4\)\d?)?(?:Mo|W|Re|Tc|Cr|Ru|Rh|Fe|Os|Ir|Ti|V|Nb|Ta)2(?:Cl|Br|I|F)(?:[789]|1\d)/.test(label) && !NICKNAMES[label]) return r;
  const special = NICKNAMES[label] || mass ? undefined : chargedWhole(label, ext, charge);
  if (special !== undefined) { r.g = special; r.oxyanion = charge ? true : undefined; return r; }
  // (a nitrile oxide or fulminate, R–C≡N⁺–O⁻, and fulminic acid, HCNO, not a nitroso carbon; CNO alone and uncharged is neither, and is not read)
  const fulminic = /^H?CNO$/.test(label) && !NICKNAMES[label] && !mass, lines = ext + (label === 'HCNO' ? 1 : 0);
  if (fulminic && !lines && !charge) return r;
  // (with two bonds or more it is a carbon with a nitroso group, as before)
  if (fulminic && (charge ? !lines && charge === -1 : lines === 1)) {
    r.g = { atoms: [{ z: 6, charge: 0, aromatic: false, dummy: false, hCount: label === 'HCNO' ? 1 : 0 }, { z: 7, charge: 1, aromatic: false, dummy: false, hCount: 0 }, { z: 8, charge: -1, aromatic: false, dummy: false, hCount: 0 }], bonds: [{ a: 0, b: 1, order: 3 }, { a: 1, b: 2, order: 1 }] };
    r.pos = new Map([[label.length - 3, 0], [label.length - 2, 1], [label.length - 1, 2]]);
    r.oxyanion = charge ? true : undefined;
    return r;
  }
  // (a carbon of a ring's or chain's two bonds has no ethynyl group on it, HCCnBu, and a thiosulfinate, MeOS(S), can't be told from its isomers: not read)
  if ((ext > 1 && /^HCC(?:[inst]-?(?:Pr|Bu)|[omp]-?Tol|c-?(?:Hx|Hex|Pr))/.test(label) && !NICKNAMES[label]) || /^(?:Me|Et|Ph|Bn|[inst]?-?(?:Pr|Bu))OS\(S\)$/.test(label)) return r;
  // (an alkali metal after a carbanion with its silyls or phosphinos first, ((Me3Si)2CH)Li, as LiCH(SiMe3)2 is read: not its hydride beside the neutral molecule)
  const carbanion = ext || charge || mass || NICKNAMES[label] ? null : /^\(\(((?:[A-Z][A-Za-z\d]{0,12})?(?:Si|P)|(?:Si|P)[A-Z][A-Za-z\d]{0,12})\)2CH\)(Li|Na|K|Rb|Cs)$/.exec(label);
  if (carbanion) return { ...readLabel(`${carbanion[2]}CH(${carbanion[1]})2`, 0, 0, 0, link), pos: undefined };
  // (a formate, as O2CMe is an acetate; HO2C, with its hydrogen first, is a carboxyl)
  if (label === 'O2CH' && !NICKNAMES[label]) return { ...readLabel('OCHO', ext, charge, mass, link), pos: undefined };
  // (an ethynyl group with its triple bond left out, HCCPh, HCCSiMe3, HCCCH2OH or HCCPd(PPh3)2: a carbon with no hydrogens
  // of its own written, HC≡C–. Not a ketene's or a nitrile's, HCCO and HCCN, a halide, HCCF3, nor HCCH2 and HCC(O)Me)
  // (and a haloalkyne alone, HCCBr, or an ethynyl sulfone, HCCSO2Ph)
  if (ext <= 1 && !link && !NICKNAMES[label] && (ETHYNYL.test(label) || smallNamed(label) || (!ext && /^HCC(?:F|Cl|Br|I|SO2[A-Z][A-Za-z\d]{0,8})$/.test(label))) && !ownNameAt(label, 0) && !ownNameAt(label, 1) && !ownNameAt(label, 2)) {
    // (HCCnBu, HCCs-Bu and HCCcHx with their group in brackets, or its first letter would make copernicium or cesium of the carbon)
    const rest = label.slice(3), boxed = /^[a-z]/.test(rest), text = `HC≡C${boxed ? `(${rest})` : rest}`;
    const own = readLabel(text, ext, charge, mass, link);
    // (nor HCCMe2 or HCCPh3, with more groups than the triple bond leaves room for)
    if (own.g && !(ext ? readLabel(text, 0, 0) : own).over.length) return { ...own, pos: own.pos && new Map([...own.pos].filter(([at]) => at !== 2 && !(boxed && at === 4)).map(([at, k]) => [boxed && at > 4 ? at - 2 : at > 2 ? at - 1 : at, k])) };
  }
  const aldehyde = !charge && ext <= 1 ? aldehydeGroup(label, ext) : null;
  if (aldehyde === '') return r;
  if (aldehyde) {
    const own = readLabel(aldehyde, ext, charge, mass, link);
    // (O, H, C of the text are O, =, C, H of the text read)
    return { ...own, pos: own.pos && new Map([...own.pos].filter(([at]) => at !== 1).map(([at, k]) => [at === 3 ? 1 : at > 3 ? at - 1 : at, k])) };
  }
  // (a germanium halide's thioethers, Cl2Ge(Me2S)2, whose S the reader has no pair for: not read, rather than as thiolates)
  if (/Ge/.test(label) && /\((?:(?:Me|Et|Ph|Bn|(?:[int]-?)?(?:Pr|Bu))2SO?|S(?:Me|Et|Ph|Bn)2)\)/.test(label)) return r;
  // (nor a diazo compound's alkali metal salt on a structure, whose carbon has no bond left)
  if (ext && /\(=?N2\)(?:Li|Na|K)$/.test(label)) return r;
  // (a trialkylborohydride with its boron after the groups, LiEt3BH or Li(sBu)3BH, as LiBHEt3 is read)
  const hydride = ext || NICKNAMES[label] ? null : /^(Li|Na|K|Rb|Cs)((?:Me|Et|Ph|(?:[inst]-?)?(?:Pr|Bu)|\((?:Me|Et|Ph|(?:[inst]-?)?(?:Pr|Bu))\))3)(B|Al)([HD])$/.exec(label);
  if (hydride) return { ...readLabel(hydride[1] + hydride[3] + `${hydride[4]}(${hydride[2].replace(/[()3-]/g, '')})3`, ext, charge, mass, link), pos: undefined };
  // (a geometry written before a complex, cis-(PPh3)2Pt2+, trans-PdCl2(PPh3)2 or fac-Mn(CO)3: the label behind it)
  // (only before a complex, cis-(PPh3)2Pt2+: cis-CH=CH or trans-(CH2)2 names a double bond's sides, which the label keeps)
  const geo = NICKNAMES[label] || !holdsMetal(label) ? null : /^(?:cis|trans|fac|mer)-(?=[A-Z[(])/.exec(label.trim());
  if (geo) {
    const own = readLabel(label.trim().slice(geo[0].length), ext, charge, mass, link);
    return { ...own, ...(own.pos ? { pos: new Map([...own.pos].map(([at, k]) => [at + geo[0].length, k])) } : {}) };
  }
  // (NCN alone on a metal is cyanamide, NCN²⁻, as Electron Count has it, not a chain with a hydrogen on its N nor the pincer)
  if (/^[A-Z][a-z]?\(NCN\)$/.test(label) && leadingMetal(label) !== null) label = label.replace('(', '(=');
  // (a metal dimer with its count and sign after the brackets, [Rh(cod)Cl]2−, says two units and one minus, not a
  // charge of two: the label keeps its brackets and is read as it was)
  const dimer = /^\[([^[\]]+)\]\d[+\-−]$/.exec(label.trim());
  const twoUnits = !!dimer && !!dimerUnit(dimer[1]) && !(/\+$/.test(label.trim()) && manyAmmines(dimer[1]));
  // (square brackets where the reading knows round ones, [(PPh3)2Pd]2+ or [NH4]2SO4. A charge beside the
  // label, from the Charge tool or a file, is placed on the complex as it was before: that reading is its own)
  // (a metal complex's charge of two or more stays apart from its last ligands and their count, [Co(NH3)4]2+, [Co(NH3)4Cl]2+ and [Co(NH3)5(H2O)]3+: below)
  // (not one of several metals, [Rh2(OAc)4]2+, [Mo6Cl14]2− or [Sn9]4−: how its atoms are joined isn't said; nor one whose charge the reading puts on an oxygen, [VO]2+)
  const boxed = NICKNAMES[label] || twoUnits ? null : /^\[([^[\]]{1,80})\]([2-8]?[+\-−])$/.exec(plainSigns(label));
  const asRaised = (): LabelRead => {
    const own = readLabel(boxed![1] + [...boxed![2]].map((c) => (c === '+' ? '⁺' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)] ?? '⁻')).join(''), ext, charge, mass);
    return { ...own, ...(own.pos ? { pos: new Map([...own.pos].map(([at, k]) => [at + 1, k])) } : {}) };
  };
  if (boxed && !charge && /^[2-8]/.test(boxed[2]) && !/^[A-Z][a-z]?\d*$/.test(boxed[1]) && holdsMetal(label)) {
    const own = asRaised(), metals = own.g?.atoms.filter((a) => !a.dummy && isMetal(a.z)) ?? [];
    if (metals.length && metals.every((a) => a.charge)) return own;
  }
  const round = NICKNAMES[label] || charge || twoUnits ? null : boxedLabel(label);
  if (round) {
    const own = readLabel(round, ext, charge, mass, link);
    const shift = round.length === label.trim().length ? 0 : 1;
    return { ...own, ...(own.pos && shift ? { pos: new Map([...own.pos].map(([at, k]) => [at + shift, k])) } : {}) };
  }
  // (an ion in square brackets with its charge after them, [Fe(CN)6]3− or [PF6]−, as it is without them: Fe(CN)6³⁻, PF6⁻)
  if (boxed) return asRaised();
  // (a complex in brackets, (FeOHSO4), or [Cu(NH3)4] with its 2+ beside it, by what is in them)
  const inner = NICKNAMES[label] ? null : bracketedComplex(label);
  if (inner) {
    const own = readLabel(inner, ext, charge, mass, link);
    return { ...own, ...(own.pos ? { pos: new Map([...own.pos].map(([at, k]) => [at + 1, k])) } : {}) };
  }
  const halves = NICKNAMES[label] ? null : label === '(RhCl(COD))2' ? ['RhCl(COD)', 'RhCl(COD)'] : paddlewheelHalves(label);
  if (halves) {
    // The two RhCl(COD) units share chlorides. The extra coordination bonds
    // are added by givenPairs for drawing and files, without consuming valence.
    const units = halves.map((half) => buildLabel(half, 0)), [one, two] = units.map((unit) => unit.g);
    if (!one || !two) return r;
    const metalsIn = (g: MiniGraph) => g.atoms.filter((a) => !a.dummy && isMetal(a.z)).length;
    // (not where a half is a nickname of the person's own, with another metal or none)
    if (metalsIn(one) !== 1 || metalsIn(two) !== 1) return r;
    if (one.atoms.length + two.atoms.length > MAX_LABEL_ATOMS) throw new TooBig();
    const n = one.atoms.length, bonds = [...one.bonds.map((b) => ({ ...b })), ...two.bonds.map((b) => ({ ...b, a: b.a + n, b: b.b + n }))];
    r.g = { atoms: [...one.atoms, ...two.atoms].map((a) => ({ ...a })), bonds };
    r.over = [...units[0].over, ...units[1].over.map((o) => ({ ...o, atom: o.atom + n }))];
    if (label !== '(RhCl(COD))2') {
      // Each carboxylate of Rh2(OAc)4 holds one metal by its C–O and gives the other a pair of its C=O (a coordination bond, order 9).
      const atoms = r.g.atoms, metals = atoms.flatMap((a, i) => (isMetal(a.z) ? [i] : []));
      const near = (i: number) => bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
      for (const b of [...bonds]) {
        const o = b.order !== 2 ? -1 : atoms[b.a].z === 8 ? b.a : atoms[b.b].z === 8 ? b.b : -1;
        const held = o < 0 ? [] : near(o === b.a ? b.b : b.a).filter((k) => k !== o && atoms[k].z === 8).flatMap(near).filter((k) => metals.includes(k));
        if (held.length === 1) bonds.push({ a: o, b: metals.find((k) => k !== held[0])!, order: 9 });
      }
      // (a double, triple or quadruple bond of the metals is a line too: no molfile has the last)
      if (BONDED_PAIRS.has(SYMBOLS[atoms[metals[0]].z])) bonds.push({ a: metals[0], b: metals[1], order: 1 });
    }
    return r;
  }
  const again = NICKNAMES[label] || mass ? null : spelledAgain(label, ext, charge, link);
  if (again) return again;
  // (an aryl isocyanide written out on a metal, Ni(CNC6H4Me)4, is not read: its CN is no nitrile on a ring, as in 4-CNC6H4)
  if (/(?:^|[^-])CNC6H[45]/.test(label) && isMetal(elementNumber(/^[A-Z][a-z]?/.exec(label)?.[0] ?? '') ?? 0) && !NICKNAMES[label]) return r;
  // (nor is a salt of two or more alkali metals on a bond, which has no atom for it)
  // (but a phosphonate's or phosphate's group, Na2O3PO and Na2O3PCH2, and an amide's, Li2N, are joined by a bond of their own)
  const group = NICKNAMES[label] ? null : /^(Li|Na|K|Rb|Cs)2O3P(?=$|O$|OCH2|CH2|C6H4$|NH$)/.exec(label);
  // (its characters are not those of the text read, so no place in it is kept)
  if (group) return { ...readLabel(`(${group[1]}O)2P(O)${label.slice(group[0].length)}`, ext, charge, mass, link), pos: undefined };
  // (CH2PO3Na2 and OPO3Na2, written the other way round)
  const last = !NICKNAMES[label] && (ext > 0 || /^(?:CH2|O?PO3|NHP)/.test(label)) ? /PO3(Li|Na|K|Rb|Cs)2$/.exec(label) : null;
  if (last) return { ...readLabel(`${label.slice(0, last.index)}P(O)(O${last[1]})2`, ext, charge, mass, link), pos: undefined };
  if (ext > 0 && /^(?:Li|Na|K|Rb|Cs)[2-9](?!N$)/.test(label) && !NICKNAMES[label]) return r;
  // (nor a whole salt of one, PhONa or NaOAc, whose anion is no group on a carbon)
  if (ext > 0 && !link && saltAnionAt(label) !== null) return r;
  // (only the amides, silanolates and phosphorus acids: a carboxylate, (MeCO2)MgCl, or a nitrate, (ONO2)K, reads right in its brackets)
  // (an alkali metal's salt with its anion in brackets, ((Me3Si)2N)Li or ((EtO)2PO2)Na, as it reads without them; a magnesium halide's, (iPr2N)MgCl, from its metal)
  const salt1 = !ext && !charge && !NICKNAMES[label] ? /^\((.{1,60}(?:N|P|Si\)?O|(?:P|As)O2|PS2|POS|PSO|[NOS]CS2)|S2(?:P|As).{1,58})\)(?:(Li|Na|K|Rb|Cs)|(Mg|Zn|Cd|Hg)(Cl|Br|I))$/.exec(label) : null;
  if (salt1 && !/[CNO]N$/.test(salt1[1]) && closes(salt1[1])) {
    // (an amide with its two groups, not an imide's N, (PhN)Li)
    const own = salt1[1].endsWith('N') ? groupWritten(salt1[1])?.g : null;
    if (own === undefined || (own && (own.atoms[0].z !== 7 || own.bonds.reduce((t, b) => t + (b.a === 0 || b.b === 0 ? b.order : 0), own.atoms[0].hCount ?? 0) !== 2))) return r;
    const plain = salt1[2] ? salt1[1] + salt1[2] : `${salt1[3]}(${salt1[1]})${salt1[4]}`, bare = NICKNAMES[salt1[1]] ? null : { ...readLabel(plain, ext, charge, mass, link), pos: undefined };
    if (bare?.g && !bare.over.length) return bare;
  }
  let items: Item[] | null = null;
  // (MeNC as the whole label is isocyanideGraph's: on a double bond it is the enamine CH–NH–CH3)
  let nick: string | null = NICKNAMES[label] && !ISOCYANIDE_NAMES.has(label) ? label : null;
  // (a salt of an ammonium or phosphonium has no atom for a bond: not a chain through its halide, HPCy3Cl as Cl–P)
  if (ext > 0 && !nick && !mass && isOniumSalt(label)) return r;
  let ion: MiniGraph | undefined, acid: Part | null = null, salt: ReturnType<typeof alkaliSalt> = null, anionFirst: Item[] | null = null;
  // (a metal's oxide alone, Mn2O7 or Fe3O4: its atoms as they are, with no hydrogens; one not read is left so)
  const oxide = ext === 0 && !charge && !mass && !nick ? metalCompound(label) : undefined;
  if (oxide !== undefined) { r.g = oxide; return r; }
  const whole = nick ? undefined : WHOLE_FORMULAS[label.replace('−', '-')] ?? (ext || charge ? undefined : ACID_IONS[label.replace('−', '-')]) ?? (ext > 1 || link || charge || mass ? undefined : WHOLE_ALONE[label]);
  if (whole) {
    r.g = parseSmiles(whole);
    // (none of them has a bond to give: joined to a structure it is shown flagged, as before)
    const own = valenceOfBonds(r.g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order), r.g.atoms[0].z) + (r.g.atoms[0].hCount ?? 0);
    if (ext > 0) r.over = [{ atom: 0, z: r.g.atoms[0].z, used: ext + own, max: Math.min(maxValence(r.g.atoms[0].z) ?? 0, own), h: 0 }];
  }
  // (H2PO3 and SO2H with their − beside them: from the O that takes it, as sulfiteAnion reads HSO3)
  else if (!nick && !ext && !mass && charge === -1 && (label === 'H2PO3' || label === 'SO2H' || label === 'O2SH' || label === 'HSO2')) { r.g = parseSmiles(label !== 'H2PO3' ? 'O[SH]=O' : 'O[PH](=O)O'); r.oxyanion = true; }
  else if (!nick && ext === 0 && !mass && !endsOpen(label) && (acid = acylFirst(label))) { r.g = acid.g; r.pos = acid.pos; r.over = acylOver(acid.g, charge); if (!charge) alkaliIons(acid.g); r.salt = new Set(acid.g.atoms.flatMap((x, k) => (x.hCount === undefined ? [] : [k]))); }
  // (S4 2−, Hg2 2+ and the like typed on the line: the ion itself, not a chain that takes hydrogens)
  else if (!nick && !charge && (ion = typedChainIon(label, ext))) r.g = ion;
  else if (!nick && (isGenericLabel(label) || isElementList(label))) r.g = { atoms: [{ z: 0, charge: 0, aromatic: false, dummy: true }], bonds: [] };
  else if (!nick && ext === 0 && !charge && !mass && (ion = alkaliOxoSalt(label))) r.g = ion;
  else if (!nick && ext === 0 && (items = joinedByLast(groupItems(formulaGroups(tokenize(label))))) && items.length > 1 && 'tok' in items[0] && ALKALI.has(items[0].tok.text) && items[0].tok.count <= 1 && !items[0].tok.charge && !items.slice(1).every(isH) && !RING_END.test(label) && !new LabelBuilder(0).metalOxyanion(items)) {
    // a salt written as one label (NaBH4, KOtBu, LiAlH4): the metal cation and the anion, not bonded
    salt = alkaliSalt(items[0], items.slice(1), false, label.slice(itemText(items[0]).length));
    // (a salt with a charge beside it: whose it is isn't told, and it is not the metal's, NaH with Cl−)
    if (salt && (charge || (typedSign(label) && salt.g && netCharge(salt.g) !== typedSign(label)))) return { ...r, chargedSalt: true };
    if (salt) { r.g = salt.g; r.over = salt.over; r.salt = salt.own ?? new Set(); if (r.g) alkaliIons(r.g); }
    items = null;
  } else if (!nick && ext === 0 && !mass && items && items.length > 2 && (salt = alkaliLast(items))) {
    // (PhSO2Na and PhSO3Na: its two ions, as PhCO2Na is)
    r.g = salt.g; r.over = salt.over; r.salt = salt.own ?? new Set();
    items = null;
  } else if (!nick && ext <= 1 && (r.g = isocyanideGraph(label))) {
    // (an isocyanide, MeNC or CNPh: R–N⁺≡C⁻ joined by its C, as tBuNC from the Ligand Library)
    items = null;
  } else if (!nick) {
    items = joinedByLast(groupItems(formulaGroups(tokenize(label))));
    if (items) items = carboxylatesInside(items);
    if (items && !mass && !charge) items = diazoItems(items, ext);
    if (items && ext && !mass && !charge) items = ringBackwards(items, ext);
    // (a hydrogen phosphate's 2− on its own, written from its oxygens, as OPO3 is read)
    if (items && ext === 0 && charge === -2 && !mass && label === 'O3PO') items = [...items.slice(1).reverse(), items[0]];
    // (a mass number written before it goes with the first element's atoms, wherever they end up)
    const lead = items?.[0];
    if (mass && items && lead && 'tok' in lead && lead.tok.kind === 'el') items = [{ ...lead, tok: { ...lead.tok, mass } }, ...items.slice(1)];
    // (a group 13 metal written after its ligands, Me2Al, Et2AlCl or ClAlEt2, joined by the metal,
    // which takes the bond as an acceptor, as AlEt2Cl is: not by its Cl or an ethyl carbon)
    const own = items && !mass ? multipleBondFirst(items, ext) : null;
    // (a nitro group written NO2 before a chain joined by an atom inside it, NO2CH2C(=O) or NO2CH2S(=O)2: read as O2NCH2C(=O) is, never from its N along its O)
    if (!own && items && ext && !mass) items = nitroFromOxygen(items);
    const first = items && !mass ? own ?? (ext ? groupsFirst(items, ext, link || !!charge) : null) : null;
    if (first?.full && ext > 0) {
      // (no atom of it has room for the bond: the whole molecule, flagged as NCMe on a bond is)
      const b = new LabelBuilder(0);
      b.seq(first.items);
      r.g = b.finish();
      r.pos = b.pos;
      r.written = b.written();
      const used = r.g ? ext + valenceOfBonds(r.g.bonds.filter((x) => x.a === 0 || x.b === 0).map((x) => x.order), r.g.atoms[0].z) : 0;
      if (r.g) r.over = [{ atom: 0, z: r.g.atoms[0].z, used, max: Math.min(used - ext, maxValence(r.g.atoms[0].z, r.g.atoms[0].charge) ?? 0), h: 0 }];
      return r;
    }
    let rev = first ? null : items && ext > 0 ? (ateFirst(items) ?? reversedItems(items, ext)) : null;
    if (items && !first && !charge && rev !== 'unread') rev = chainFirst(items, rev ?? items, ext, ext) ?? rev;
    let ds: Item[] | 'unread' | null, chain: Item[] | null;
    if (first) items = first.items;
    else if (rev === 'unread') items = null;
    else if (rev) {
      const t = rev.map(itemText).join('');
      // (not with a mass number or a ring's position written in it, which the abbreviation's atoms wouldn't keep)
      if (NICKNAMES[t] && !ISOCYANIDE_NAMES.has(t) && !farOf(rev) && !rev.some((x) => 'tok' in x && !!x.tok.mass)) nick = t;
      else items = rev;
    // (a group 13 metal written after its ligands taking a dative bond, ClAlEt2 or EtAlCl2, read from the
    // metal too, the acceptor, as for an ordinary bond; outside review of PR #1318)
    } else if (items && ext === 0 && (ds = deuteriumsFirst(items))) items = ds === 'unread' ? null : ds;
    // (a group with its bond still to make, PhCH=CH or EtO2CC≡C typed on its own or on a line that gives a metal a pair: from its end too)
    else if (items && ext === 0 && !charge && !mass && (chain = chainFirst(items, items, 1, 0))) items = chain;
    else if (items && ext === 0 && !new LabelBuilder(0).metalOxyanion(items)) items = metalInside(items, 0) ?? (anionFirst = chargedOxyanion(items, charge)) ?? oxygensFirst(items, 0) ?? carboxylateAnion(items) ?? hydrogensFirst(items, 0) ?? ateFirst(items) ?? (charge || items.length < 3 ? null : carbinylFirst(items) ?? sulfinateFirst(items)) ?? leadingGroupsFirst(items) ?? items;
  }
  // an abbreviation is read as one token, so a second bond to it shows up as too many bonds
  if (nick) items = [{ tok: { kind: 'nick', text: nick, count: 1, charge: '' } }];
  if (items) items = metalAnions(items, ext, charge);
  if (items) items = groupsBack(items);
  if (items) {
    const b = new LabelBuilder(ext);
    b.beside = charge;
    if (!b.metalOxyanion(items)) b.seq(items);
    r.g = b.finish();
    if (r.g && charge && b.chelated.size) r.chelated = true;
    // (not a chain of counted carbons, OC2H4 and OC5H10, which may as well be a ring's)
    if (r.g && ext === 0 && !charge && !mass && !nick && !/^O[A-Z][a-z]?\d/.test(label)) oxoFirst(r.g, b.written());
    if (r.g && b.shortOfHydrogens()) r.g = null;
    if (r.g) metalOxo(r.g, ext);
    if (r.g) halideCharge(r.g);
    if (r.g && anionFirst) r.oxyanion = true;
    // (a − typed after an amide's, thiolate's or phosphide's group written first, (Me3Si)2N−, or beside it)
    const minus = ext || nick || mass || anionFirst || r.chelated || (b.whole() && !(r.g && carbonFirst(r.g))) ? null : charge === -1 ? label : charge ? null : /^(.+[A-Za-z)]|PO3H2|H2PO3|HSO3)[-−]$/.exec(label)?.[1] ?? null, group = minus && anionGroup(minus);
    if (group) {
      const own: LabelRead = { g: group, over: [], oxyanion: true };
      sulfiteAnion(own);
      if (!charge) own.g!.atoms[0].charge -= 1;
      return own;
    }
    if (r.g && !charge && !nick && !mass) {
      isocyanoEnd(label, r.g, b, ext);
    }
    if (r.g) { joinStereoRefs(r.g); r.over = b.overValent(charge); r.pos = b.pos; r.written = b.written(); r.doubt = doubtOf(label, b, r.g, ext); r.carbon = !NICKNAMES[label] && b.carbonFillsOnMetal() && !b.pairsUp(); }
    if (r.g && !charge && !nick && !mass && label.includes('(OH)') && /[-−]$/.test(label)) acidMinus(r, label, ext);
    // (a charge set beside an adduct, BF3(OEt2) with a −, has no atom to go on: its boron and oxygen have theirs)
    if (r.g && charge && b.adduct !== undefined && !r.over.length) { const at = r.g.atoms[b.adduct], most = at.z === 5 ? 3 : [14, 32].includes(at.z) ? 4 : 5; r.over = [{ atom: b.adduct, z: at.z, used: most - at.charge, max: most, h: at.hCount ?? 0 }]; }
    if (r.g && ext === 2 && !nick) ringAnion(r);
    const onRing = ext === 2 && !charge && !nick && !mass && (r.over.length || r.doubt) ? ringCarbanion(label) : null;
    if (onRing) return { g: onRing, over: [] };
    // (a phosphine's abbreviation on one bond, Ph3P or PPh3 on a carbon, is a phosphonium short of its +: four bonds, not a P that takes a hydrogen)
    const p = nick && ext === 1 && !charge && !r.over.length ? r.g?.atoms[0] : undefined;
    if (r.g && p?.z === 15 && !p.charge && !p.hCount && r.g.bonds.reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), 1) === 4) r.over = [{ atom: 0, z: 15, used: 4, max: 3, h: 0 }];
    const acyl = r.g && !nick ? fullAcyl(label, ext, r.g, b, mass) : null;
    if (acyl) { r.g = acyl.g; r.pos = acyl.pos; r.written = acyl.written; r.over = [{ atom: 0, z: 6, used: 3 + ext, max: 4, h: 0 }]; }
    // (an S, Se or Te with two bonds and one group, PhS or SMe between two atoms, has three: a sulfonium with its +, never
    // the hydrogen no one wrote; their bonding numbers are 2, 4 and 6, IUPAC 2013, P-14.1)
    const s = r.g?.atoms[0];
    if (r.g && s && ext >= 1 && !charge && !s.charge && !s.dummy && [16, 34, 52].includes(s.z) && !r.over.some((o) => o.atom === 0)) {
      const used = ext + kekulize(r.g).reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), 0);
      if (!s.hCount && used > ext && (used === 3 || (used === 5 && ext > 1))) r.over = [...r.over, { atom: 0, z: s.z, used, max: used - 1, h: 0 }];
      // (nor a thiol's between two atoms or more, HSCH2CH2NH2 with two bonds: four bonds, one of them to its hydrogen)
      if (s.hCount === 1 && ext >= 2 && used >= 2 && used <= 4) r.over = [...r.over, { atom: 0, z: s.z, used: used + 1, max: 2, h: 1 }];
    }
    // (a phosphonium typed without its +, HPCy3 or MePPh3, has four bonds; with H on a carbon it has five, which no one draws)
    const onium = r.g && !charge && !nick && ext < 2 ? leadingOnium(label) : null;
    if (r.g && onium && !onium.rest && onium.element !== 'N' && !r.over.length && (onium.hydrogens || !ext)) {
      const p = r.g.atoms.findIndex((a) => a.z === (onium.element === 'P' ? 15 : 33));
      if (p >= 0) r.over = [{ atom: p, z: r.g.atoms[p].z, used: 4 + ext, max: 3, h: onium.hydrogens }]; // (Me3PtBu read as platinum has no P)
    }
    const anion = r.g && phosphateDianion(r.g, ext, charge);
    if (anion) { r.dianion = true; r.g = anion.g; r.over = b.overValent().filter((o) => o.atom !== anion.at); }
    if (ext === 0 && charge === -1 && !r.oxyanion) sulfiteAnion(r);
    if (r.g && !ext && !charge && !nick) { oxideFirst(r); alkaliIons(r.g); }
    // (dinitrogen and dioxygen taking no bond from the structure, N2 or O2 given a metal a pair by a
    // dative bond: N≡N and O=O, as the species are, not the N–N or O–O chain a count is read as,
    // which the valence rule fills with hydrogens to hydrazine or hydrogen peroxide)
    // (only uncharged: a charge given the label is the molfile writer's to place, which keeps the chain
    // for it, as before: O=O with an O⁻ is no valid structure; diatomicOrder)
    // (and only the element itself, not an abbreviation of one's own or a file's under the name, its
    // atoms what it was defined as; outside review of PR #1318)
    // (an alkali metal in the middle of a chain, the Na of C–Na–OPh or C–Li–Me, is a salt or an organolithium read past its end)
    if (r.g && ext > 0 && !nick && metalInChain(r.g, ext)) { r.g = null; r.over = []; }
    const order = ext === 0 && !charge && !nick ? diatomicOrder(label) : undefined;
    const z = elementNumber(label.trim()[0]);
    if (order && r.g?.atoms.length === 2 && r.g.bonds.length === 1 && r.g.atoms.every((x) => !x.dummy && x.z === z)) r.g = { ...r.g, bonds: [{ ...r.g.bonds[0], order }] };
  }
  return r;
}

/**
 * The O written first in a ketone, aldehyde, amide, sulfoxide or phosphine oxide typed on its own or given a metal, made
 * double-bonded: OCMe2 is acetone, OSMe2 DMSO and OCHNMe2 DMF, not an alcohol whose hydrogens the label doesn't write. Changes `g`.
 */
function oxoFirst(g: MiniGraph, written: Set<number>): void {
  const at = (k: number) => g.bonds.filter((b) => b.a === k || b.b === k), [o] = g.atoms, own = at(0);
  if (o?.z !== 8 || o.dummy || o.charge || o.hCount || !written.has(0) || own.length !== 1 || own[0].order !== 1) return;
  const c = own[0].a || own[0].b, x = g.atoms[c], used = (k: number) => at(k).reduce((n, b) => n + b.order, g.atoms[k].hCount ?? 0);
  if (x.dummy || x.charge || x.aromatic || !written.has(c) || used(c) !== ({ 6: 3, 16: 3, 15: 4 } as Record<number, number>)[x.z]) return;
  // (every other atom written has its bonds: not OCO2 or OCHCH2, whose text goes on)
  if ([...written].some((k) => k && k !== c && !g.atoms[k].dummy && !g.atoms[k].aromatic && used(k) < (lowestValence(g.atoms[k].z, g.atoms[k].charge) ?? 0))) return;
  own[0].order = 2;
}

/** An item of a label as it is written: C, H2, Me or (CH2)3; "(…" for a group with more in it, and nothing readable for a charge or a mass number. */
const plainText = (it: Item): string => {
  if (isBond(it)) return '=';
  if ('tok' in it) return it.tok.charge || it.tok.mass ? '?' : `${it.tok.text}${it.tok.count > 1 ? it.tok.count : ''}`;
  const text = it.group.length < 5 ? it.group.map((x) => ('tok' in x ? plainText(x) : '?')).join('') : '?';
  return text.includes('?') || it.charge ? '(…' : `(${text})${it.count > 1 ? it.count : ''}`;
};

/**
 * The carboxylates written O2CMe inside a label, in brackets or on the metal before them, with one O that joins and one on
 * the C: PhI(O2CMe)2, B(O2CMe)3 and Bu3SnO2CMe are read as with OCOMe or OAc, not as peroxides.
 */
function carboxylatesInside(items: Item[], inside = false): Item[] {
  const out: Item[] = [];
  const el = (it: Item | undefined): Token | null => (it && 'tok' in it && it.tok.kind === 'el' ? it.tok : null);
  // (on the metal itself, or after its halides and ligands in brackets, PdClO2CMe and Cp2ZrO2CH: the
  // last item that is neither, kept as the items are added instead of looked back for at each one,
  // which went through a long run of halides again and again)
  let last = -1;
  const add = (...xs: Item[]): void => {
    for (const x of xs) {
      if (isBond(x) || ('tok' in x && !/^(?:F|Cl|Br|I)$/.test(x.tok.text))) last = out.length;
      out.push(x);
    }
  };
  for (let i = 0; i < items.length; i++) {
    const it = items[i], o = el(it), c = el(items[i + 1]), next = items[i + 2];
    const prev = el(out[last]), start = i ? !!prev && isMetal(elementNumber(prev.text) ?? 0) : inside;
    if (start && o?.text === 'O' && o.count === 2 && !o.charge && !o.mass && c?.text === 'C' && c.count <= 1 && !c.charge && next && !isBond(next)) {
      const one: Item = { tok: { ...o, count: 1, explicit: false } };
      // (a formate, O2CH, an alkyl chain written out, O2CC2H5 or O2C(CH2)3CH3, and one before a halide, a ligand in brackets or another, SnO2CMeCl)
      const rest = items.slice(i + 2), text = rest.map(plainText), m = CARBOXYLATE.exec(text.join(''));
      // (in brackets, all of what is in them: not the O2CMeCl of Pd(O2CMeCl))
      if (m && (!inside || m[0].length === text.join('').length)) {
        let n = 0;
        for (let len = 0; len < m[0].length; n++) len += text[n].length; // bounded: the group's few letters
        const own = rest.slice(0, n);
        const acid: Item[] = [one, items[i + 1], ...(m[0] === 'H' ? own : [{ group: own, count: 1, charge: '' }]), one];
        // (all there is in brackets, the O2CH of PhI(O2CH)2: in those)
        if (inside && !i && rest.length === n) return acid;
        add({ group: acid, count: 1, charge: '' });
        i += 1 + n;
        continue;
      }
      // (a group with nothing after it: O2CPhMe2 is a peroxide's)
      if ('tok' in next ? next.tok.count <= 1 && next.tok.text !== 'H' && (next.tok.kind === 'el' || i + 3 === items.length) : next.count <= 1 && i + 3 === items.length) { add(one, items[++i], { tok: { ...o, count: 1, explicit: false } }); continue; }
    }
    add(!isBond(it) && 'group' in it ? { ...it, group: carboxylatesInside(it.group, true) } : it);
  }
  return out;
}

/**
 * An acyl group's label with two bonds, COPh or PhCO (or CSPh, C(NH)Ph): the group it is on one bond, whose C has no
 * bond left for its C=O, so it is flagged, as MeCO and C(O)Ph are; not the ether C(OPh), `g`, with a hydrogen the label
 * doesn't write. On three bonds C(OPh) is a whole carbon, and only CON, whose N would be given hydrogens, is an
 * amide's still. Null for any other label, and for one with a bond at each end, CONH or CO2 (linkRead).
 */
function fullAcyl(label: string, ext: number, g: MiniGraph, b: LabelBuilder, mass: number): LabelRead | null {
  const c = g.atoms[0];
  if (c.z !== 6 || c.hCount || b.overValent().length || !(ext === 2 || (ext === 3 && b.fillsAny()))) return null;
  const acyl = readLabel(label, 1, 0, mass), h = acyl.g;
  if (!h || acyl.over.length || h.atoms.length !== g.atoms.length || h.atoms[0].z !== 6 || h.atoms[0].hCount || sameBonds(h, g)) return null;
  const onC = h.bonds.filter((y) => y.a === 0 || y.b === 0), other = (y: MiniGraph['bonds'][number]) => h.atoms[y.a === 0 ? y.b : y.a];
  if (onC.length !== 2 || !onC.some((y) => y.order === 2 && [7, 8, 16, 34].includes(other(y).z)) || onC.some((y) => other(y).z === 1)) return null;
  return linkRead(label) ? null : acyl;
}

/** Do two readings of a label have the same bonds, atom for atom? */
const sameBonds = (g: MiniGraph, h: MiniGraph): boolean => g.bonds.length === h.bonds.length
  && g.bonds.every((b, i) => b.a === h.bonds[i].a && b.b === h.bonds[i].b && b.order === h.bonds[i].order);

/** The − at the end of a complex with an oxide or a nitride whose last ligand is a halide, [Os(N)Cl4]− or [V(O)Cl4]−, put on its metal: a halide bonded to one has no charge of its own. */
function halideCharge(g: MiniGraph): void {
  const oxo = new Set(g.bonds.filter((b) => b.order > 1).flatMap((b) => [g.atoms[b.a], g.atoms[b.b]]));
  for (const b of g.bonds) for (const [x, m] of [[g.atoms[b.a], g.atoms[b.b]], [g.atoms[b.b], g.atoms[b.a]]]) {
    if (oxo.has(m) && x.charge < 0 && !x.dummy && oneBond(x.z) && x.z !== 1 && !m.dummy && !m.charge && isMetal(m.z)) { m.charge = x.charge; x.charge = 0; }
  }
}

/**
 * A metal's oxygens written with no hydrogens (ReO3 on a methyl, OCrO3) made oxo, M=O, up to its highest oxidation
 * state, not hydroxides the label doesn't write: CH3ReO3 is C[Re](=O)(=O)=O, and OCrO3's last one an OH (a chromate's
 * acid, where a − goes). Changes `g`.
 */
function metalOxo(g: MiniGraph, ext: number): void {
  g.atoms.forEach((m, k) => {
    const top = m.dummy || !isMetal(m.z) ? undefined : HIGHEST_STATE[SYMBOLS[m.z]];
    if (!top) return;
    const at = g.bonds.filter((b) => b.a === k || b.b === k);
    let state = at.reduce((t, b) => t + (b.order === 9 ? 0 : b.order), k === 0 ? ext : 0) + m.charge;
    for (const b of at) {
      const i = b.a === k ? b.b : b.a, x = g.atoms[i];
      if (b.order !== 1 || x.z !== 8 || x.charge || x.dummy || x.hCount !== undefined || (i === 0 && ext > 0) || state + 1 > top || g.bonds.some((o) => o !== b && (o.a === i || o.b === i))) continue;
      b.order = 2;
      state++;
    }
  });
}

/** V, Nb and Ta. */
const GROUP_5: ReadonlySet<number> = new Set([23, 41, 73]);

/**
 * A phosphate or phosphonate monoester label with its 2− beside it (OPO3, PO3, CH2OPO3; AsO3 too): P(=O)(O⁻)2, one
 * charge on each of two oxygens, where the text alone reads as two P=O and one P–O with six bonds
 * on the P. A vanadate's too (OVO3), whose text reads as V=O and two OH. The graph with its charges, and its P; null for any other label.
 */
function phosphateDianion(g: MiniGraph, ext: number, charge: number): { g: MiniGraph; at: number } | null {
  if (charge !== -2 || g.atoms.some((a) => a.charge)) return null;
  const on = (k: number) => g.bonds.filter((b) => b.a === k || b.b === k);
  const found = g.atoms.flatMap((a, at): { at: number; bonds: MiniBond[] }[] => {
    const vanadate = GROUP_5.has(a.z);
    if (a.z !== 15 && a.z !== 33 && !vanadate) return [];
    const bonds = on(at);
    const oxo = bonds.filter((b) => {
      const o = b.a === at ? b.b : b.a;
      return g.atoms[o].z === 8 && !g.atoms[o].hCount && (o !== 0 || !ext) && on(o).length === 1;
    });
    const two = oxo.filter((b) => b.order === 2), one = oxo.filter((b) => b.order === 1);
    const used = valenceOfBonds(bonds.map((b) => b.order), a.z) + (a.hCount ?? 0) + (at === 0 ? ext : 0);
    // (the O of OPO3 alone is an OH, not one of the two)
    const minus = one.filter((b) => !(b.a === 0 || b.b === 0) || at === 0);
    // (OVO3: the metal has its five bonds already, one of them an oxo's)
    if (vanadate) return used === 5 && two.length === 1 && minus.length === 2 ? [{ at, bonds: minus }] : [];
    return used === 6 && two.length === 2 && minus.length === 1 ? [{ at, bonds: [minus[0], two[1]] }] : [];
  });
  if (found.length !== 1) return null;
  const { at, bonds } = found[0];
  const ions = new Set(bonds.map((b) => (b.a === at ? b.b : b.a)));
  return { at, g: { ...g, atoms: g.atoms.map((a, k) => (ions.has(k) ? { ...a, charge: -1 } : a)), bonds: g.bonds.map((b) => (b === bonds[1] ? { ...b, order: 1 } : b)) } };
}

/** N2 on one double bond, the diazo group of diazomethane (H2C=N⁺=N⁻), not a hydrazone's =N–NH2 (labelGraph). */
const DIAZO: MiniGraph = parseSmiles('[N+]=[N-]');

/** The S(=O)OH whose O takes the − of an SO2 label given one (atomLabelGraph). */
const SULFINIC: MiniGraph = parseSmiles('S(=O)O');

/** The bond of a homonuclear diatomic molecule a label of two atoms of the element is (N2, O2). */
const DIATOMIC_ORDER: Record<string, number> = { N: 3, O: 2 };

/**
 * The bond order of the diatomic molecule a label is, N≡N for N2 and O=O for O2 (no charge written
 * in it), or undefined for any other label. Read so when the label takes no bond from the structure.
 */
export function diatomicOrder(label: string): number | undefined {
  const m = /^(N|O)2$/.exec(label.trim());
  return m ? DIATOMIC_ORDER[m[1]] : undefined;
}

/**
 * The valence to read a label's structure with: what its bonds from the structure use, `ext`, but one
 * for an N2 or O2 label with a charge that takes none (on a dative bond, or alone), which is the
 * N–N or O–O chain the charge goes on: N≡N or O=O with a charged atom has a valence no atom has.
 */
export const readingBonds = (label: string, ext: number, charge: number): number => (ext === 0 && charge !== 0 && diatomicOrder(label) ? 1 : ext);

/**
 * The most oxygens in the oxoanions of B, Si, Ge, P, As, Sb, Se and Te by oxidation state (Greenwood and Earnshaw, as HIGHEST_STATE), and in the
 * halogens', whose own ions are read elsewhere.
 */
const OXOANION_STATES: Record<string, Readonly<Record<number, number>>> = Object.assign(Object.create(null) as Record<string, Readonly<Record<number, number>>>, {
  B: { 3: 3 }, Si: { 4: 4 }, Ge: { 4: 4 }, P: { 3: 3, 5: 4 }, As: { 3: 3, 5: 4 }, Sb: { 3: 3, 5: 4 }, Se: { 4: 3, 6: 4 }, Te: { 4: 3, 6: 6 },
  Cl: { 1: 1, 3: 2, 5: 3, 7: 4 }, Br: { 1: 1, 3: 2, 5: 3, 7: 4 }, I: { 1: 1, 3: 2, 5: 3, 7: 6 },
});

/**
 * The ion a label that takes no bond is with its charge, where that is one nonmetal's oxygens: orthosilicate SiO4 4−,
 * borate BO3 3−, arsenate AsO4 3−, arsenite AsO3 3−, selenate SeO4 2−, hydrogen arsenate HAsO4 2−, each − and each hydrogen on an oxygen of its own and the rest oxo.
 * `m`: the label as oxoMetalate splits it. Null for three oxygens or more with a charge that gives it a state it has no such ion in
 * (ClO4 2−, PO4 2−, BO3 −, PO3 2−); undefined where it is read elsewhere (a halogen's ion) or is no such label.
 */
function oxoanion(m: RegExpExecArray, charge: number): MiniGraph | null | undefined {
  const states = OXOANION_STATES[m[3]], n = /^O(\d?)$/.exec(m[5]);
  if (!states || !n || m[4] || charge >= 0) return undefined;
  const oxygens = Number(n[1] || 1), z = elementNumber(m[3])!, acid = m[1] ? Number(m[2] || 1) : 0;
  const oxo = oxygens + charge - acid, state = 2 * oxygens + charge - acid;
  // (a phosphorus keeps a hydrogen of its own, HPO3 2−, as arsenic, HAsO3 2−, does not)
  if (acid && z === 15) return undefined;
  if (!(oxygens <= (states[state] ?? 0)) || oxo < 0) return !acid && oxygens >= 3 ? null : undefined;
  if (HALOGENS.has(z)) return undefined;
  const at = (el: number, q: number, hCount = 0): MiniAtom => ({ z: el, charge: q, aromatic: false, dummy: false, hCount });
  const atoms = [at(z, 0), ...Array.from({ length: oxygens }, (_, i) => (i < oxo ? at(8, 0) : i < oxo + acid ? at(8, 0, 1) : at(8, -1)))];
  return { atoms, bonds: atoms.slice(1).map((_, i) => ({ a: 0, b: i + 1, order: i < oxo ? 2 : 1 })) };
}
const HALOGENS: ReadonlySet<number> = new Set([17, 35, 53]);

/**
 * The oxygens that lines from metals meet on a label drawn out as an oxoanion, SeO4 2−, SO4 2− or
 * CO3 2−: those carrying the charge, in order, which is where the metals are bonded, not the atom
 * they all stand on. Two metals on one sulfate take one oxygen each.
 *
 * Empty for any other graph, for an acid's (HSO4, whose oxygens hold a hydrogen), and where the atom
 * they stand on keeps a lone pair of its own, sulfite's S or phosphite's P, which is what a metal is
 * bonded to there (Housecroft and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2014, §16.9).
 */
export function oxoanionOxygens(g: MiniGraph): number[] {
  const first = g.atoms[0];
  if (!first || first.z === 8 || (first.charge && !(first.z === 7 && first.charge === 1)) || first.hCount || g.atoms.length < 3) return [];
  if (!g.atoms.slice(1).every((x) => x.z === 8 && !x.dummy) || g.bonds.length !== g.atoms.length - 1) return [];
  if (!g.bonds.every((b) => b.a === 0 || b.b === 0)) return [];
  const group = groupNumber(first.z), ve = group === null ? null : group >= 13 ? group - 10 : group;
  const orders = g.bonds.reduce((t, b) => t + b.order, 0);
  if (ve === null || ve - orders >= 2) return [];
  return g.atoms.flatMap((x, i) => (i > 0 && x.charge < 0 && !x.hCount && g.bonds.some((b) => (b.a === i || b.b === i) && b.order === 1) ? [i] : []));
}

/** A nitrate read with one − and an oxygen left a bond short, N(=O)(O)O⁻, with the + on its N and a − on both oxygens (IUPAC Red Book 2005, table IX); any other graph as it is. */
export function wholeNitrate(g: MiniGraph): MiniGraph {
  const singles = g.bonds.filter((b) => b.a === 0 && b.order === 1).map((b) => b.b), doubles = g.bonds.filter((b) => b.a === 0 && b.order === 2);
  if (g.atoms.length !== 4 || g.atoms[0].z !== 7 || g.atoms[0].charge || singles.length !== 2 || doubles.length !== 1 || !g.atoms.slice(1).every((x) => x.z === 8 && !x.hCount && !x.dummy)
    || g.atoms.filter((x) => x.charge).map((x) => x.charge).join() !== '-1') return g;
  return { ...g, atoms: g.atoms.map((x, i) => (i === 0 ? { ...x, charge: 1 } : singles.includes(i) ? { ...x, charge: -1 } : x)) };
}

/**
 * A metal's oxo ion (or thio), a label with no bond given its charge: CrO4 2−, MnO4 −, Cr2O7 2−, HCrO4 −, MoS4 2−,
 * CrO3Cl −, UO2 2+, or its halide, PtCl4 2−. Each − is on a singly bonded oxygen and the rest are oxo, a + (and a halide's −) is on the metal, with no hydrogens
 * but those written: [O-][Cr](=O)(=O)[O-] (IUPAC Red Book 2005, table IX, dioxidochromate and its like). Null for
 * one that gives the metal an oxidation state it doesn't have (CrO4 −, MnO4 +) or with more than one metal other
 * than M2O7 (Mo7O24), which isn't read; undefined for any other label. Boron's, silicon's and other nonmetals' too (oxoanion).
 */
export function oxoMetalate(label: string, charge: number): MiniGraph | null | undefined {
  const name = label.trim().replace(/^\[([A-Za-z\d]+)\]$/, '$1');
  const m = charge && name.length <= 20 ? /^(?:(H)(\d?))?([A-Z][a-z]?)(\d*)((?:(?:O|Se|S|F|Cl|Br|I)\d*)+)$/.exec(name) : null;
  const top = m && Object.prototype.hasOwnProperty.call(HIGHEST_STATE, m[3]) ? HIGHEST_STATE[m[3]] : 0;
  if (m && !top && !NICKNAMES[name]) return oxoanion(m, charge);
  if (!m || !top || NICKNAMES[name]) return undefined;
  const count = (s: string) => (s ? Number(s) : 1);
  const oxo: number[] = [], halide: number[] = [];
  const parts = [...m[5].matchAll(/(O|Se|S|F|Cl|Br|I)(\d*)/g)];
  if (parts.reduce((t, p) => t + count(p[2]), 0) > 60) return null;
  for (const [, el, n] of parts) for (let i = 0; i < count(n); i++) (el === 'O' || el === 'S' || el === 'Se' ? oxo : halide).push(elementNumber(el)!); // bounded: 60 atoms
  if (!oxo.length && (m[1] || m[4])) return undefined;
  const h = m[1] ? count(m[2]) : 0, metals = count(m[4]), z = elementNumber(m[3])!;
  const at = (el: number, q = 0, hCount = 0): MiniAtom => ({ z: el, charge: q, aromatic: false, dummy: false, hCount });
  const taken = Math.max(0, -charge) + h;
  // (two metals sharing an oxygen, each with three of its own: dichromate)
  const pair = metals === 2 && oxo.length === 7 && !halide.length && charge < 0 && taken % 2 === 0 && taken <= 6;
  if (metals !== 1 && !pair) return null;
  const state = (2 * oxo.length + halide.length + charge - h) / metals;
  // (a p-block metal has only its even or odd ones: aluminum 3, tin 2 and 4, bismuth 3 and 5)
  const pBlock = /^(?:Al|Ga|In|Tl|Sn|Pb|Bi)$/.test(m[3]);
  if (h > oxo.length || state < 1 || state > top || (pBlock && state !== top && (top === 3 && m[3] !== 'Tl' || state !== top - 2))) return oxo.length ? null : undefined;
  const atoms: MiniAtom[] = [], bonds: MiniBond[] = [];
  let acid = h, minus = Math.max(0, -charge);
  const ligands = (metal: number, own: number[], single: number) => own.forEach((el, i) => {
    const on = i < single, ofH = on && acid > 0, q = on && !ofH && minus > 0;
    if (ofH) acid--; else if (q) minus--;
    atoms.push(at(el, q ? -1 : 0, ofH ? 1 : 0));
    bonds.push({ a: metal, b: atoms.length - 1, order: on ? 1 : 2 });
  });
  atoms.push(at(z, charge > 0 ? charge : 0));
  if (pair) {
    ligands(0, oxo.slice(0, 3), taken / 2);
    atoms.push(at(oxo[3]), at(z));
    const bridge = atoms.length - 2;
    bonds.push({ a: 0, b: bridge, order: 1 }, { a: bridge, b: bridge + 1, order: 1 });
    ligands(bridge + 1, oxo.slice(4), taken / 2);
  } else {
    ligands(0, oxo, taken);
    for (const el of halide) { atoms.push(at(el)); bonds.push({ a: 0, b: atoms.length - 1, order: 1 }); }
    // (more − than oxygens, MoOCl5 2−: the rest on the metal)
    atoms[0].charge -= minus;
  }
  return { atoms, bonds };
}

/** The labels chargedDiatomic reads besides N2 and O2, each with the charges it reads them with. */
const PAIR_IONS: Record<string, { charge: number; atoms: [number, number][]; order: number }> = {
  C2: { charge: -2, atoms: [[6, -1], [6, -1]], order: 3 }, Hg2: { charge: 2, atoms: [[80, 1], [80, 1]], order: 1 }, NO: { charge: 1, atoms: [[7, 0], [8, 1]], order: 3 },
};
/** The groups of the anions CO2−, SO3−, SO2− and CS2−, written from either end. */
const OXO_ANIONS = /^(?:CO2|O2C|SO3|O3S|SO2|O2S|CS2|S2C)$/;
const CHAIN_IONS = /^(?:(S|Se|Te)([2-9]|1\d)|(O)(3))$/;

/**
 * The structure of an N2 or O2 label with a charge of its own that takes no bond from the structure (on a dative
 * bond, or alone), its atoms as they are, with no hydrogens: superoxide [O⁻]–[O•] and peroxide [O⁻]–[O⁻] (IUPAC Red
 * Book 2005, table IX), dinitrogen's [N⁻]=[N•] and [N⁻]=[N⁻], and the cations with their bond kept, the unpaired
 * electron on the far atom. So too the ions of table IX that are a chain of one element, S2 to S19 with 2− or − and
 * those of Se and Te, O3− (ozonide), C2 2− (acetylide) and Hg2 2+, NO+ (nitrosonium), and a metal's oxo ions (oxoMetalate). Undefined for any other
 * label or charge, read as readingBonds says.
 */
export function chargedDiatomic(label: string, ext: number, charge: number): MiniGraph | undefined {
  // (its sign alone raised after the brackets' digit, [C2]2⁻, is [C2]²⁻)
  if (/^\[[A-Z][a-z]?[2-9₂-₉]\][2-8][⁺⁻]$/.test(label.trim())) label = plainSigns(label.trim()).replace(/[₂-₉]/, (d) => String(d.charCodeAt(0) - 0x2080));
  // (N2+, O2+ and O3- with their sign typed: the same ions; and the O2 of [O2], with its charge beside the brackets)
  const name = charge ? label.trim().replace(/^\[([A-Z][a-z]?[2-9])\]$/, '$1') : label.trim();
  const typed = ext === 0 && !charge && !NICKNAMES[name] ? typedCharge(/^(?:O3|\[O3\])[–−⁻]$/.test(name) ? 'O3-' : name) : null;
  // (its brackets round them, [O3]-, say no more)
  if (typed) typed.body = typed.body.replace(/^\[([A-Z][a-z]?[2-9])\]$/, '$1');
  if (typed && (typed.digit || /^[NO]2$/.test(typed.body) && typed.charge === 1 || typed.body === 'O3' && typed.charge === -1 || oxoMetalate(typed.body, typed.charge))) return chargedDiatomic(typed.body, ext, typed.charge);
  if (ext !== 0 || !charge) return undefined;
  const at = (z: number, q: number, rad = 0): MiniAtom => ({ z, charge: q, aromatic: false, dummy: false, hCount: 0, ...(rad ? { rad } : {}) });
  // (an abbreviation someone defined, or a file brought, under one of these names is that group)
  if (NICKNAMES[name]) return undefined;
  const pair = Object.prototype.hasOwnProperty.call(PAIR_IONS, name) ? PAIR_IONS[name] : undefined;
  if (pair) return pair.charge === charge ? { atoms: pair.atoms.map(([z, q]) => at(z, q)), bonds: [{ a: 0, b: 1, order: pair.order }] } : undefined;
  const metal = oxoMetalate(name, charge);
  if (metal !== undefined) return metal ?? undefined;
  const m = CHAIN_IONS.exec(name);
  if (m) {
    if (charge !== -1 && (charge !== -2 || m[3])) return undefined;
    const z = elementNumber(m[1] ?? m[3])!, n = Number(m[2] ?? m[4]);
    const atoms = Array.from({ length: n }, (_, i) => (i === 0 ? at(z, -1) : i < n - 1 ? at(z, 0) : charge === -2 ? at(z, -1) : at(z, 0, 2)));
    return { atoms, bonds: atoms.slice(1).map((_, i) => ({ a: i, b: i + 1, order: 1 })) };
  }
  const order = diatomicOrder(name);
  if (!order || (charge !== 1 && charge !== -1 && charge !== -2)) return undefined;
  const z = name[0] === 'N' ? 7 : 8;
  // (the atom that gives the metal its pair is the first: the + is on the other)
  const atoms = charge === 1 ? [at(z, 0), at(z, 1, 2)] : charge === -1 ? [at(z, -1), at(z, 0, 2)] : [at(z, -1), at(z, -1)];
  return { atoms, bonds: [{ a: 0, b: 1, order: charge < 0 ? order - 1 : order }] };
}

/** A label's text and the charge typed at its end: the digit and sign after a count (SO42−; `digit`), or the signs alone, of one kind; null for none. */
function typedCharge(text: string): { body: string; charge: number; digit: boolean } | null {
  const plus = text.endsWith('+'), at = chargeDigitAt(text), sign = plus ? 1 : -1;
  if (at !== undefined) return { body: text.slice(0, at), charge: sign * Number(text[at]), digit: true };
  const body = trimEndChars(text, plus ? '+' : '-−');
  return body === text ? null : { body, charge: sign * (text.length - body.length), digit: false };
}

/** typedCharge for a charge typed raised, CrO4²⁻ or UO2²⁺. */
function typedRaised(text: string): { body: string; charge: number; digit: boolean } | null {
  const raised = raisedCharge(text), size = raised ? Number(/^\d+/.exec(raised.charge)?.[0] ?? raised.charge.length) : 0;
  return raised && { body: text.slice(0, raised.at), charge: raised.charge.endsWith('+') ? size : -size, digit: /^\d/.test(raised.charge) };
}

/** The ion chargedDiatomic reads a label of one element with its charge typed on the line as (Se22−, Hg22+), or undefined. */
function typedChainIon(label: string, ext: number): MiniGraph | undefined {
  const at = /^[A-Z][a-z]?\d\d[-−+]$/.test(label) ? chargeDigitAt(label) : undefined;
  return at === undefined ? undefined : chargedDiatomic(label.slice(0, at), ext, (label.endsWith('+') ? 1 : -1) * Number(label[at]));
}

/**
 * Whether an ion typed with its charge straight after a count (chargeDigitAt), N2O22−, has an atom with bonds
 * free that its label gives no hydrogens: the reading is not the ion's structure then, and the valence rule would
 * fill it with hydrogens nobody wrote. An atom on a metal may have a pair of its own there, and is left out.
 */
function typedIonShort(label: string, ext: number): boolean {
  if (NICKNAMES[label] || chargeDigitAt(label) === undefined) return false;
  const { g, written } = buildLabel(label, ext);
  return !!g && !!written && [...written].some((i) => {
    const a = g.atoms[i], own = g.bonds.filter((b) => b.a === i || b.b === i);
    if (a.dummy || a.hCount || isMetal(a.z) || !hasImplicitH(a.z) || own.some((b) => isMetal(g.atoms[b.a === i ? b.b : b.a].z))) return false;
    return implicitHydrogens(a.z, valenceOfBonds(own.map((b) => b.order), a.z) + (i === 0 ? ext : 0), a.charge) > 0;
  });
}

/**
 * Whether a metal's oxo ion with its charge, bonded to the structure, would have the metal past its highest oxidation state
 * (UO22+ or CrO42−, typed, on a carbon), or is dimercury(2+), whose atoms have no bond to spare: the ion on its own, not
 * a group, which read as one takes hydrogens nobody wrote.
 */
function overOxidized(name: string, ext: number, charge: number): boolean {
  if (!charge || NICKNAMES[name]) return false;
  if (name === 'Hg2') return charge === 2;
  const m = /^([A-Z][a-z]?)O(\d?)$/.exec(name);
  const top = m && Object.prototype.hasOwnProperty.call(HIGHEST_STATE, m[1]) ? HIGHEST_STATE[m[1]] : 0;
  return !!top && 2 * Number(m![2] || 1) + charge + ext > top;
}

/**
 * Whether a label with a charge, typed or beside it, that takes no bond is an ion with no structure of ordinary bonds:
 * a dihalogen's, Cl2 −, whose two atoms share three electrons, or Cl2 +. Left unread, not read as HCl beside Cl⁻.
 * So too a metal's oxo ion that can't have its charge (oxoMetalate), CrO4 −: not read as hydroxides. And
 * a cluster, borane or metal's hydride typed with its charge on the line, Sn94−, C602−, B12H122− or ReH92−,
 * bonded or not: neither 94 atoms nor nine with hydrogens. And an ion typed so whose atoms would take
 * hydrogens it doesn't write (typedIonShort).
 */
export const unreadIon = (label: string, ext: number, charge: number, read = false): boolean => {
  // (a geometry before a complex and square brackets the reading takes off, cis-Sn9⁴⁻ or [C60]−: what readLabel
  // builds from is what says whether it can be read. The charge itself is left as it is typed: a sign raised on
  // its own, Al13⁻, sets it apart from the digits before it)
  if (!read) {
    if (!NICKNAMES[label]) label = chargeAsUsual(label);
    const t = label.trim();
    const geo = NICKNAMES[t] || !holdsMetal(t) ? null : /^(?:cis|trans|fac|mer)-(?=[A-Z[(])/.exec(t);
    const body = geo ? t.slice(geo[0].length) : t;
    // (brackets round a few atoms of one element, or round a carbon dioxide, [Cl2]− or [CO2]−, are part of how
    // that ion is written: taking them off here would hide it from the rules below, which read it as typed)
    const few = /^\[(?:CO2|[A-Z][a-z]?[2-9])\][2-8]?[+\-−]$/.test(plainSigns(body));
    const box = few ? null : /^\[([^[\]]{1,80})\]([2-8]?[+\-−])$/.exec(plainSigns(body));
    const boxed = NICKNAMES[body] || few ? null : box ? box[1] + box[2] : boxedLabel(chargeOnTheLine(body));
    // (brackets with the charge beside them, [B12H12] with −2: what is in them, as atomLabelGraph reads it)
    const bare = charge && !NICKNAMES[t] ? /^\[([^[\]]{1,80})\]$/.exec(t) : null;
    if (bare) return unreadIon(bare[1], ext, charge, true);
    if (boxed || geo) return unreadIon(boxed ?? body, ext, charge, true);
  }
  // (an en dash for the sign, ReH92–)
  // (`raw` keeps a sign raised on its own, Al13⁻, which sets the charge apart from the digits before it: those count atoms)
  const raw = label.replace(/–/g, '−'), digits = /[⁰¹²³⁴-⁹][⁺⁻]\s*$/.test(label);
  label = chargeOnTheLine(label).replace(/–/g, '−');
  // (however its sign is set: ReH92⁻, ReH92^− or, as no metal has 92 hydrogens, ReH92 −. Of a metal's atoms alone only the
  // clusters named so, Sn9 4−, Pb9 4−, Bi5 3+ and Bi9 5+: Al13⁻ and Au25 − have that many atoms)
  const many = /^(?:([A-Z][a-z]?)\d?H\d\d+|(?:Sn|Pb|Bi)\d[2-5])(?: ?[⁻⁺]| ?\^[-−+]| [-−+])$/.exec(raw.trim());
  // (O2C−, O3S−, O2S− and S2C− with nothing at their carbon or sulfur: a group with a bond missing, not a chain of oxygens or sulfurs)
  // (its − typed, or beside it)
  if (ext === 0 && !NICKNAMES[raw.trim()] && (charge ? charge === -1 && /^(?:O2C|O3S|O2S|S2C)$/.test(raw.trim()) : /^(?:O2C|O3S|O2S|S2C)[-−⁻]$/.test(raw.trim()))) return true;
  // (a closo-borane's or a nido one's with its charge raised, B12H12²⁻ or B10H10(2−), is a cage as B12H122− is, not a chain of BH)
  // (with a halogen on it, B12H11I²⁻ or B12Cl12²⁻, and with its charge as −− or beside it, too)
  if (!NICKNAMES[raw.trim()] && /^B(?:[5-9]|[1-9]\d)(?:(?:H|F|Cl|Br|I)\d{0,2}){1,5}(?:[²³⁴]?[⁻−-]|[⁻−-]{2,4})$/.test(numberFirst(charge < 0 && !/[+⁺\-−⁻]$/.test(raw.trim()) ? `${raw.trim()}−` : raw.trim()))) return true;
  if (many && (!many[1] || isMetal(elementNumber(many[1]) ?? 0))) return true;
  // (an element that takes hydrogens, C60⁻, would be a chain of 60 of them carrying hydrogens the label never
  // writes, so a sign raised on its own is its charge there; Al13⁻ and Au25⁻ are clusters of that many atoms)
  const sym = /^([A-Z][a-z]?)\d/.exec(raw.trim()), withH = !!sym && hasImplicitH(elementNumber(sym[1]) ?? 0);
  const piled = (digits || withH ? plainSigns(raw) : raw).trim(), counted = /^([A-Z][a-z]?)(\d?H)?\d\d+[-−+]$/.exec(piled);
  if (counted && elementNumber(counted[1]) !== undefined && (!counted[2] || isMetal(elementNumber(counted[1])!)) && chargeDigitAt(piled) === undefined) return true;
  // (several atoms of one element in square brackets, or with only the sign raised, as those atoms: [S2]2− and O2⁻ are read, [Cl2]− and Cl2⁻ are not)
  // (on a bond only N2⁺, a diazonium group, is an ion)
  // (as it is typed, O2⁻ or [S2]−: the sign raised on its own is what says the digit counts atoms (severalAtoms))
  if (ext > 0 && (severalAtoms(raw.trim()) || severalAtoms(label)) && !/^\[?N[2₂]\]?[+⁺]$/.test(raw.trim())) return true;
  if (ext === 0 && !charge && severalAtoms(label)) {
    const m = /^\[?([A-Z][a-z]?)(\d)\]?([2-8]?)([+−-])$/.exec(plainSigns(label.trim()).replace(/[₂-₉]/, (d) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(d))).replace(/([+−-])\1$/, '2$1'));
    return !m || (chargedDiatomic(m[1] + m[2], 0, (m[4] === '+' ? 1 : -1) * Number(m[3] || 1)) === undefined && (!!m[3] || /^[HDT]$/.test(m[1]) || !digitsCountAtoms(m[1], m[2] + m[4])));
  }
  if (/^\[CO2\][−⁻-]$/.test(label.trim())) return true;
  if (/^B\d+H\d+2[-−]$/.test(label.trim()) && chargeDigitAt(label.trim()) !== undefined) return true;
  if (typedIonShort(label.trim(), ext)) return true;
  const m = ext === 0 ? /^((?:F|Cl|Br|I)2)([-−+]?)$/.exec(label.trim()) : null;
  if (m) return !NICKNAMES[m[1]] && (!!charge || !!m[2]);
  // (Cl²⁻ and H²⁺, charges no halide or hydrogen has: a Cl₂⁻ with its 2 raised, as likely)
  if (ext === 0 && /^(?:(?:F|Cl|Br|I)[²³⁴-⁹]⁻|[HDT][²³⁴-⁹]⁺)$/.test(label.trim())) return true;
  // (the signs typed at its end, of one kind, or the digit and sign after a count, SO42−)
  const text = label.trim(), typed = charge ? null : typedCharge(text) ?? (ext ? typedRaised(text) : null), body = typed?.body ?? text, q = typed?.charge ?? charge;
  if (ext !== 0) {
    if (typed?.digit && overOxidized(body, ext, q)) return true;
    // (chromate, permanganate or tungstate, and a plutonyl with its digits typed, are whole ions, with no bond to give)
    // (a metal below its highest state has one: the CrO3− of a chromate's ester or of FCrO3−)
    // (four oxygens on one metal, OsO4 or RuO4−, leave no room for a bond at any charge; dichromate and HCrO4− too)
    const bare = body.replace(/^\((.*)\)$|^\[(.*)\]$/, '$1$2'), metal = /^H?([A-Z][a-z]?)(2?)O(\d)$/.exec(bare);
    if (!metal || !isMetal(elementNumber(metal[1]) ?? 0) || NICKNAMES[bare]) return false;
    const n = Number(metal[3]);
    if (!metal[2] && n === 4 && q <= 0) return true;
    return (q < 0 ? !!metal[2] || 2 * n + q >= (HIGHEST_STATE[metal[1]] ?? 9) : !!typed?.digit) && !!oxoMetalate(bare, q);
  }
  // (Al2(SO4)3 2+, whose aluminum would be 4+)
  if (strangeMetalSalt(body, q)) return true;
  // (fluorides with one charge only, PF6 −: PF62− is no ion)
  if (q < -1 && /^(?:BF4|PF6|AsF6|SbF6)$/.test(body)) return true;
  // (a perchlorate on the metal is no oxo of its, AuClO4−)
  const ion = oxoMetalate(/ClO4/.test(body) && !NICKNAMES[body] ? metalFormula(body) : body, q);
  // (a metal's halide whose charge gives it a state it doesn't have, InCl62−)
  const halide = typed?.digit && ion === undefined ? /^([A-Z][a-z]?)(?:(?:F|Cl|Br|I)\d*)+$/.exec(body) : null;
  return ion === null || (!!halide && Object.prototype.hasOwnProperty.call(HIGHEST_STATE, halide[1]));
};

/** Group 13 metals, which take a fourth bond as an acceptor (an ate complex). */
const ATE_METALS = new Set(['Al', 'Ga', 'In', 'Tl']);

/** A bonded label with a group 13 metal written after its ligands (Me2Al, Et2AlCl, ClAlEt2) read from the metal, or null. */
function ateFirst(items: Item[]): Item[] | null {
  const lead = items[0];
  if (lead && 'tok' in lead && lead.tok.kind === 'el' && ATE_METALS.has(lead.tok.text)) return null;
  const metals = items.filter((it) => 'tok' in it && it.tok.kind === 'el' && isMetal(elementNumber(it.tok.text) ?? 0));
  if (metals.length !== 1) return null;
  const m = metals[0] as { tok: Token };
  if (!ATE_METALS.has(m.tok.text) || m.tok.count > 1 || m.tok.charge || items.some(isBond)) return null;
  const k = items.indexOf(m);
  // (only groups before it, each ending where it is written (Me2, Cl, iBu2), as leadingGroupsFirst
  // takes them: one Cl before it is enough here, ClAlEt2, as the metal is the acceptor either way)
  // (and only one-bond groups after it too, Et2AlCl: a group after it that takes another bond, the O
  // of Me2AlO or the CH2 of Me2AlCH2, carries the bond, the label read backwards; outside review of PR #1318)
  const ends = (it: Item) => terminal(it) && !('tok' in it && it.tok.kind === 'generic');
  if (!items.slice(0, k).every(ends) || !items.slice(k + 1).every(ends)) return null;
  const front = items.slice(0, k).map((it): Item => {
    if (!('tok' in it)) return 'group' in it && !it.hang ? { ...it, rev: true } : it;
    const t = it.tok;
    return t.kind === 'el' && Math.max(1, t.count) === 1 && !t.charge ? { group: [it], count: 1, charge: '', hang: true } : it;
  });
  return [m, ...front, ...items.slice(k + 1)];
}

/**
 * A group with stereo marks inside a label names the bond it joins by 'ext' (MiniAtom.chiral and
 * dbl). Where the label joins it to an atom of its own (the CH2 of CH2Xva, the first copy of XvaXva
 * for the second), that atom is named instead, by its sid (given one if it has none), so the mark
 * stays on that bond whatever else is joined to the group's atom: the CH= of XvaCH=CHXva on the first
 * Xva is not its joining bond, which is the label's own. 'ext' is left only on the label's first atom,
 * for the bond the label joins by. The atom joined to is the group's neighbour outside it that the
 * label reads first (the lowest-numbered, before the group's own atom); none such, 'ext' is left.
 */
function joinStereoRefs(g: MiniGraph): void {
  const nbrs = g.atoms.map(() => [] as number[]);
  for (const b of g.bonds) { nbrs[b.a].push(b.b); nbrs[b.b].push(b.a); }
  const joinOf = (h: number, inside: (k: number) => boolean): StereoRef => {
    if (h === 0) return 'ext';
    const outs = nbrs[h].filter((k) => !inside(k)).sort((p, q) => p - q);
    const j = outs[0];
    if (j === undefined || j > h) return 'ext';
    return (g.atoms[j].sid ??= nextSid++);
  };
  g.atoms.forEach((a, h) => {
    if (a.chiral?.ref.includes('ext')) {
      const own = new Set(a.chiral.ref);
      const to = joinOf(h, (k) => own.has(g.atoms[k].sid ?? -1));
      a.chiral = { ...a.chiral, ref: a.chiral.ref.map((r) => (r === 'ext' ? to : r)) };
    }
    if (!a.dbl?.some((d) => d.mine === 'ext' || d.theirs === 'ext')) return;
    a.dbl = a.dbl.map((d) => {
      const inside = (k: number) => d.near.includes(g.atoms[k].sid ?? -1);
      const other = nbrs[h].find((k) => g.atoms[k].sid === d.to);
      return {
        ...d,
        mine: d.mine === 'ext' ? joinOf(h, inside) : d.mine,
        theirs: d.theirs === 'ext' && other !== undefined ? joinOf(other, inside) : d.theirs,
      };
    });
  });
}

/**
 * Whether a label's group `g` (kept from a file, or a nickname's) is its text read as written
 * (`written`, from labelGraph), atom for atom: same elements, dummies, hydrogens where the group
 * fixes them, and bonds. Then a bond meeting another character of the label joins that atom; else
 * every bond joins the first. The molfile writer and Contract Label both ask this.
 */
export function readAsWritten(written: MiniGraph | null, g: MiniGraph): boolean {
  return !!written && written.atoms.length === g.atoms.length && written.bonds.length === g.bonds.length
    && written.atoms.every((wa, k) => wa.z === g.atoms[k].z && (g.atoms[k].hCount === undefined || (wa.hCount ?? 0) === g.atoms[k].hCount) && !!wa.dummy === !!g.atoms[k].dummy)
    && written.bonds.every((wb, k) => wb.a === g.bonds[k].a && wb.b === g.bonds[k].b && wb.order === g.bonds[k].order);
}

/**
 * Atoms and bonds that a text label stands for, with index 0 bonded to the structure.
 * Whole-label abbreviations (CO2Me, NO2) are looked up first; otherwise the label is read as
 * a condensed formula: OMe → O–CH3, NHBoc → N–Boc, CH2OH → C–O, CONH2 → C(=O)–N,
 * B(OH)2 → B with two OH, (CH2)3OH → a three-carbon chain, MeO and F3C read from the right.
 * `ext` is how many bonds the label makes to the structure, counted by their order, and `bonds`, where
 * the caller knows it, how many lines those are: N2 on one double bond is a diazo group, C=N⁺=N⁻, and
 * between two single bonds is not. Null if it can't be read.
 */
export function labelGraph(label: string, ext = 1, bonds?: number): MiniGraph | null {
  if (bonds === 1 && ext === 2 && label.trim() === 'N2' && !NICKNAMES.N2) return DIAZO;
  return buildLabel(label, ext).g;
}

/** Whether a label on its own is a molecule joined to nothing by an =O or =S written first: OPCl3, SPPh3, OSMe2. */
export const startsWithOxide = (label: string): boolean => {
  const g = /^(?:O|Se?)(?:P|S|As|Sb)/.test(label) ? labelGraph(label, 0) : null, on = g?.bonds.filter((b) => b.a === 0 || b.b === 0);
  return on?.length === 1 && on[0].order === 2;
};

/**
 * labelGraph for a label written with a mass number before it (¹³CH3CO given as CH3CO and 13):
 * the same graph, with the mass on the atoms of the first element written, wherever the label
 * joins. Null when it can't be read; no mass anywhere when the label is a whole abbreviation.
 */
export function labelGraphWithMass(label: string, mass: number, ext = 1): MiniGraph | null {
  return buildLabel(label, ext, 0, mass).g;
}

/**
 * Which atom of the label's graph (labelGraph(label, ext)) character `at` of the label stands for:
 * the C of the second CH2 in CH2CH2 for a bond that meets that character (ChemDraw's BeginAttach and
 * EndAttach). A hydrogen's character is its atom's (the one before it, or after it for a leading H).
 * Only for a label read as written: its element tokens, a count written out as that many atoms
 * (CF3's three F) and a bracketed run as that many copies ((CH2)2NH2, CH(CH3)2), give the graph's
 * atoms in order, each with the hydrogens written after it (the N of (CH2)2NH2).
 * Null for a character in a repeated run (which copy of (CH2)3 it means can't be told), in a
 * counted element (which of CF3's three F, or of a carboxylate's O2, can't be told either) and for
 * anything else (abbreviations, rings such as C6H5, a label read backwards), where the caller
 * keeps the label's first atom. `takes`: the valence the bond takes (0 for a dative bond); an atom
 * with no room for it is no answer either. `toMetal`: the bond's other end is a metal (a P or S is
 * then not held to its lowest valence: SOFT_DONORS). `others`: the label's other bonds, which its
 * first atom keeps (by default its valence less this bond's). `kept`: the group the label keeps, where it is the
 * text read as written (readAsWritten): it says itself which atom has a charge.
 */
export function labelAtomAt(label: string, ext: number, at: number, takes = 1, toMetal = false, others = ext - takes, kept?: MiniGraph | null): number | null {
  if (!Number.isInteger(at) || at < 0 || at >= label.length || NICKNAMES[label] || isGenericLabel(label)) return null;
  // (a metal complex read in another spelling, Pd[P(Ph)3]2 as Pd(PPh3)2: the characters of the text
  // as written are not those it was read from, so no character tells an atom; the first atom joins)
  // (one read with only brackets put in, Fe(CO)4CN as Fe(CO)4(CN), has every character of its own there, further on)
  const spelt = metalFormula(label);
  if (spelt !== label) {
    let i = 0, to = -1;
    for (let j = 0; j < spelt.length; j++) { // bounded: once for each character
      if (spelt[j] === label[i]) { if (i++ === at) to = j; } else if (spelt[j] !== '(' && spelt[j] !== ')') return null;
    }
    return i === label.length && to >= 0 && metalFormula(spelt) === spelt ? labelAtomAt(spelt, ext, to, takes, toMetal, others, kept) : null;
  }
  // (the graph first: it is null for a label too big to read, so the text is never spelled out past it)
  const g = labelGraph(label, ext);
  if (!g || g.atoms.length < 2) return null;
  const toks = tokenize(label);
  // (a label read in another order than written, HOCH2 from its C or ClCH2CH2 from its far CH2: the
  // atom the character's token made as the label was read, LabelBuilder.pos; coordinators #795, from #1233)
  const spelled = asSpelled(at, g, toks);
  const k = spelled ?? asRead(label, ext, at, toks);
  if (k === null) return null;
  // (an atom with no room for the bond, the F of CF3 or the =O of CO2Me, takes none: the first atom does, as before)
  if (k > 0) {
    // (nor the F of CCl2F+ or the Cl of CF2Cl-, whose charge is the carbon's in the label read without this bond; the Br of
    // CMe2Br+ on a carbon is a halonium's)
    // (a kept group has a halogen's charge where it says: on the Br of C(F)(F)[Br+], or on the C of [C+](F)(F)Br, whose Br takes no bond; nor does a neutral Br under a typed +)
    const own = HALIDES.has(g.atoms[k].z) ? kept?.atoms[k] : undefined, q = (own ?? g.atoms[k]).charge;
    if (takes > 0 && HALIDES.has(g.atoms[k].z) && (own ? q < 0 || (!q && (/[+⁺]$/.test(label.trim()) || kept!.atoms.some((x) => x.z === 6 && x.charge))) : Math.abs(q) === 1 && labelGraph(label, Math.max(0, ext - takes))?.atoms.some((x) => x.z === 6 && x.charge === q))) return null;
    const used = g.bonds.reduce((t, b) => t + (b.a === k || b.b === k ? b.order : 0), 0) + (g.atoms[k].hCount ?? 0);
    // (a neutral P or S at its lowest valence is full, as a phosphine's P or a thioether's S: a bond drawn to
    // the S of CH2SCH3 is not a sulfonium with an H more, it joins the first atom, as before; an S already
    // past it, the SO2 of a sulfone, has room by its highest; a metal's line is left as it was: SOFT_DONORS)
    // (only a bond that would leave it at a valence a neutral P or S never has, its lowest plus an odd
    // number: an =O drawn to the S of CH3SCH3 is a sulfoxide, S(IV), and to the P of a phosphine its
    // oxide, P(V), both at the S or P, Clayden, Organic Chemistry, 2nd ed., ch. 27)
    const z = g.atoms[k].z;
    const low = lowestValence(z);
    const soft = SOFT_DONORS.has(z) && !q && takes > 0 && !toMetal && low !== undefined && used <= low && (used + takes - low) % 2 !== 0;
    const max = soft ? low : maxValence(z, q);
    if (max !== undefined && used + takes > max) return null;
    // (nor, in a label read from another atom than its first, one that would leave the atom it is read
    // from short of bonds, with the label's other bonds on it: MeSCH2, read from its CH2, joined at the
    // S would need a hydrogen the label doesn't write; the CH2 is where it joins)
    const a0 = g.atoms[0];
    const low0 = spelled !== null || a0.dummy || a0.aromatic ? undefined : lowestValence(a0.z, a0.charge);
    const own0 = valenceOfBonds(g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order), a0.z) + (a0.hCount ?? 0);
    if (low0 !== undefined && own0 + Math.max(0, others) < low0) return null;
  }
  return k;
}

/** The atom of the label's graph `g` that the token holding character `at` made, as the label was read (LabelBuilder.pos), or null. */
function asRead(label: string, ext: number, at: number, toks: Token[]): number | null {
  const pos = buildLabel(label, ext).pos;
  let hit = -1;
  for (let k = 0; k < toks.length; k++) if ((toks[k].at ?? 0) <= at) hit = k;
  const t = toks[hit];
  if (!pos || !t || t.kind !== 'el' || t.at === undefined) return null;
  const i = pos.get(t.at);
  if (i === undefined || i < 0) return null;
  // (an element whose hydrogens, written after it or at the label's start before it, went on another
  // atom as the label was read, PhCH2O read from its O, is not the atom its character shows: none)
  const hs = [toks[hit + 1], hit === 1 ? toks[0] : undefined];
  for (const h of hs) if (t.text !== 'H' && h && h.kind === 'el' && h.text === 'H' && h.at !== undefined && pos.get(h.at) !== i) return null;
  return i;
}

/** labelAtomAt for a label read as written, atom for atom in the order of its text: the atom, or null. */
function asSpelled(at: number, g: MiniGraph, toks: Token[]): number | null {
  const cap = g.atoms.length;
  // the atoms the text spells out, in order (element and hydrogens), and the atom each token is
  type Spelled = { z: number; h: number };
  const atomOf = new Map<Token, Spelled>();
  const AMBIGUOUS: Spelled = { z: -1, h: 0 };
  const runs: Spelled[][] = [[]];
  // (the tokens of each run: those in a run repeated, (CH2)3, stand for no one copy, so for none)
  const runToks: Token[][] = [[]];
  let leadingH = 0;
  for (const t of toks) {
    const run = runs[runs.length - 1];
    if (t.kind === 'other') {
      if (t.text in BOND_SIGNS) continue;
      if (t.text === '(') { runs.push([]); runToks.push([]); continue; }
      if (t.text !== ')' || runs.length < 2 || t.charge) return null;
      const inner = runs.pop()!;
      const innerToks = runToks.pop()!;
      if (!inner.length) return null;
      for (const it of innerToks) runToks[runToks.length - 1].push(it);
      if (t.count > 1) for (const it of innerToks) atomOf.set(it, AMBIGUOUS);
      const outer = runs[runs.length - 1];
      if (outer.length + inner.length * Math.max(1, t.count) > cap) return null;
      for (const x of inner) outer.push(x);
      for (let c = 1; c < t.count; c++) for (const x of inner) outer.push({ ...x });
      continue;
    }
    if (t.kind !== 'el') return null;
    const z = elementNumber(t.text);
    if (z === undefined) return null;
    runToks[runToks.length - 1].push(t);
    if (t.text === 'H') {
      // (on the heavy atom written last in its run; a leading H, HN or HO, on the first atom)
      const owner = run[run.length - 1];
      if (owner) { owner.h += t.count; atomOf.set(t, owner); } else if (runs.length === 1) leadingH += t.count;
      else return null;
      continue;
    }
    if (run.length + Math.max(1, t.count) > cap) return null;
    const made: Spelled[] = Array.from({ length: Math.max(1, t.count) }, (_, c) => ({ z, h: c === 0 && leadingH && !runs[0].length ? leadingH : 0 }));
    if (made[0].h) leadingH = 0;
    for (const x of made) run.push(x);
    // (a counted element, the O2 of CO2 or the F3 of CF3, is no one atom either: its copies need not
    // be alike, the C=O and C–O of a carboxylate)
    atomOf.set(t, made.length > 1 ? AMBIGUOUS : made[0]);
  }
  if (runs.length !== 1 || leadingH) return null;
  const spelled = runs[0];
  for (const t of toks) if (t.kind === 'el' && t.text === 'H' && !atomOf.has(t)) atomOf.set(t, spelled[0]);
  if (g.atoms.length !== spelled.length) return null;
  // (read as written: each atom the element and hydrogens of its place in the text)
  if (g.atoms.some((a, k) => a.z !== spelled[k].z || (a.hCount ?? 0) !== spelled[k].h)) return null;
  let hit = -1;
  for (let k = 0; k < toks.length; k++) if ((toks[k].at ?? 0) <= at) hit = k;
  if (hit < 0 || toks[hit].kind !== 'el') return null;
  const target = atomOf.get(toks[hit]);
  const k = target ? spelled.indexOf(target) : -1;
  return k < 0 ? null : k;
}

/** Elements whose atom, with no room left for another bond, gives a metal its lone pair along a line drawn to it (an amine's N, an alcohol's or a carbonyl's O). */
const FULL_DONORS = new Set([7, 8]);
/** Elements whose neutral atom is full at its lowest valence for a bond drawn to a later atom of a label (labelAtomAt): a phosphine's P, a thioether's S. (Only at or below that valence: the S of a sulfone has room by its highest. A metal's line to one is left to labelJoinAt: the lone pair given on a chelate's arm, PAIR_DONORS; a lone line stays the atom's own bond.) */
const SOFT_DONORS = new Set([15, 16]);
/**
 * P and S have room for more bonds by maxValence, but a neutral P with its three bonds (a phosphine's)
 * or S with its two (a thioether's) on a chelate's arm gives a metal its lone pair along a line drawn
 * to it, as an amine's N does (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th
 * ed., section 4.2: phosphines; thioethers are L ligands too): the P of Ph2PCH2CH2 or the S of
 * MeSCH2CH2 joined to the metal by its CH2 too; and a selenide's Se or a telluride's Te, as the S.
 */
const PAIR_DONORS = new Map([[15, 3], [16, 2], [34, 2], [52, 2]]);
/**
 * A Cl, Br or I with its one bond, to a carbon that has no double bond to anything else, gives a
 * metal its lone pair along a line drawn to it, one line or a chelate's arm: an alkyl or aryl
 * halide is a neutral L ligand (Kulawiec and Crabtree, Coord. Chem. Rev. 1990, 99, 89,
 * "Coordination chemistry of halocarbons": iodo-, bromo- and chlorocarbons; fluorocarbons hardly
 * bind), as the N of CH2NH2 does. Not F, not a halogen on another element (the Cl of SnCl3, SiCl3
 * or CH2ZnCl: a bridging halide, left as before), and not an acyl halide's (COCl).
 */
const HALOCARBON_DONORS = new Set([17, 35, 53]);

/**
 * Which atom of a label a bond that meets its character `at` joins (labelAtomAt), and whether the
 * bond gives a metal that atom's lone pair. A single line from a metal to a later N or O that is full
 * with the label's own bonds and hydrogens, the N of CH2NH2 or the O of CH2O, is the atom's lone pair
 * given to the metal (Miessler, Inorganic Chemistry, 5th ed., ch. 9: amines and carbonyl O are
 * σ-donors), as is a later Cl, Br or I on a carbon (HALOCARBON_DONORS), and on a chelate's arm a
 * later P with three bonds or S with two (PAIR_DONORS): it takes none of the label's valence, so the
 * label is read without it (`ext` less one).
 * `ext`: the label's valence with this bond; `takes`: the valence the bond takes (0 for a dative one);
 * `toMetal`: the bond's other end is a metal and the label's own first atom isn't one (a metal-first
 * label, CuNH2, joins a metal at its metal, as the molfile writer joins it).
 */
export function labelJoinAt(label: string, ext: number, at: number, takes: number, toMetal: boolean, kept?: MiniGraph | null): { k: number | null; gives: boolean } {
  if (toMetal && takes === 1 && ext >= 1) {
    const d = labelAtomAt(label, ext - 1, at, 0);
    if (d) {
      const g = labelGraph(label, ext - 1);
      const atom = g?.atoms[d];
      const full = (z: number) => {
        const n = PAIR_DONORS.get(z);
        // (only as a chelate's arm, the label joined by another bond too: a lone line to the S of
        // CH2SCH3 stays the S's own bond, as the label's first atom would be left short without it)
        return n !== undefined && ext >= 2 && !atom!.aromatic && valenceOfBonds(g!.bonds.filter((b) => b.a === d || b.b === d).map((b) => b.order), z) + (atom!.hCount ?? 0) === n;
      };
      const halocarbon = (z: number) => {
        const own = g!.bonds.filter((b) => b.a === d || b.b === d);
        const c = own.length === 1 && own[0].order === 1 && !atom!.hCount ? (own[0].a === d ? own[0].b : own[0].a) : -1;
        return HALOCARBON_DONORS.has(z) && c >= 0 && g!.atoms[c].z === 6 && !g!.atoms[c].dummy
          && !g!.bonds.some((b) => (b.a === c || b.b === c) && b.order >= 2);
      };
      // (the atom's room for the line as an ordinary bond, in the label read without it, its first
      // atom keeping all the label's other bonds, ext − 1: counted one short, the O of CH2CH(Me)O
      // joined on by its CH2 too was taken for a full O)
      // (a kept group says itself which atom has a charge: one with a + has no pair to give)
      if (atom && !(kept?.atoms[d] ?? atom).charge && ((FULL_DONORS.has(atom.z) && labelAtomAt(label, ext - 1, at, 1, false, ext - 1) === null) || full(atom.z) || halocarbon(atom.z))) return { k: d, gives: true };
    }
  }
  return { k: labelAtomAt(label, ext, at, takes, toMetal, undefined, kept), gives: false };
}

/**
 * The atom a bond at character `ch` of a label meets, in the label read without the bonds at its later
 * atoms: `ext` is its valence with them and `read` without. Read so, the label can start from its other
 * end (Ph3PPdCl from its P, not its Cl), so the atom is the one of that reading. Null: its first atom.
 */
export function laterAtom(label: string, ext: number, read: number, ch: number, takes: number, toMetal: boolean, kept?: MiniGraph | null): number | null {
  const k = labelAtomAt(label, ext, ch, takes, toMetal, undefined, kept);
  return k && read !== ext ? labelAtomAt(label, read, ch, takes, toMetal, read, kept) ?? k : k;
}

const groupGraphs = new Map<string, MiniGraph>();

/** Whether a label with a charge of 2 or more beside it and no bond names a metal whose symbol is a group's too, Ac, Pr or Np: its ion Ac³⁺, not an acetyl. */
export const isMetalIonBeside = (a: { label?: string | null; charge?: number; group?: string }): boolean =>
  !a.group && (a.charge ?? 0) > 1 && GROUP_LIKE.has(a.label?.trim() ?? '') && isMetal(elementNumber(a.label!.trim()) ?? 0);

/**
 * A metal with three or four oxides and ligands after them whose charge is not in its text, CrO3(Cl) with a − from the charge tool or in
 * a salt: read as [CrO3(Cl)]−, as the charge says how many places the metal has (besideOxides). The charge is the caller's to add. Null for any other.
 */
export function oxideIon(label: string, charge: number, ext = 0): MiniGraph | null {
  const text = label.trim(), n = Math.abs(charge);
  if (n > 4 || !/^[A-Z][a-z]?(?:O[34]|\(O\)[34])(?=[(CBFI]|N$)(?:[^+\-−⁺⁻]|[a-z]-(?=[A-Z]))+$/.test(text) || leadingMetal(text) === null) return null;
  const g = labelGraph(`[${text}]${['', '', '²', '³', '⁴'][n]}${charge > 0 ? '⁺' : '⁻'}`, ext);
  if (!g || g.atoms[0].charge !== charge || !isMetal(g.atoms[0].z) || g.atoms.some((x) => x.dummy)) return null;
  return { ...g, atoms: g.atoms.map((x, i) => (i ? x : { ...x, charge: 0 })) };
}

/** Is a label a whole salt of ions with no charge left over, NaO2CMe, Et4NBF4 or Ph3CBF4 (a transition metal's complex aside)? */
function isWholeSalt(label: string): boolean {
  if (label.length > 60 || NICKNAMES[label]) return false;
  const g = labelGraph(label, 0);
  if (!g || g.atoms.length > 400 || !g.atoms.some((x) => x.charge > 0) || netCharge(g) !== 0 || g.atoms.some((x) => dBlock(x.z))) return false;
  const part = g.atoms.map((_x, i) => i), of = (i: number): number => { while (part[i] !== i) i = part[i]; return i; };
  for (const b of g.bonds) part[of(b.a)] = of(b.b);
  const net = new Map<number, number>();
  g.atoms.forEach((x, i) => net.set(of(i), (net.get(of(i)) ?? 0) + x.charge));
  return net.size > 1 && [...net.values()].every((q) => q !== 0);
}

/**
 * What an atom's label stands for: a contracted label's own group (the SMILES kept on the atom
 * when it was contracted, whatever nicknames this session has), otherwise the label read as
 * text (see labelGraph). Null when it can't be read.
 */
export function atomLabelGraph(a: { label?: string | null; group?: string; charge?: number }, ext = 1, bonds?: number): MiniGraph | null {
  if (a.group) {
    let g = groupGraphs.get(a.group);
    if (!g) {
      // (one past what any label can have, from a damaged or made-up file, is not read: MAX_LABEL_ATOMS)
      g = a.group.length > MAX_LABEL_ATOMS * 20 ? { atoms: [], bonds: [] } : parseSmiles(a.group);
      if (g.atoms.length > MAX_LABEL_ATOMS) g = { atoms: [], bonds: [] };
      if (groupGraphs.size > 500) groupGraphs.clear();
      groupGraphs.set(a.group, g);
    }
    return g.atoms.length ? g : null;
  }
  // (an aryl group with its position after a hyphen and a charge beside it, 4-Me-C6H4-N2: as 4-MeC6H4N2)
  const placed = a.label && a.charge && !NICKNAMES[a.label] ? arylPlaces(a.label, holdsMetal(a.label)) : a.label;
  if (placed !== a.label) return atomLabelGraph({ ...a, label: placed }, ext, bonds);
  // (nickel's ion with its charge beside it, as with it typed, [NiBu2Me]−: the charge is the caller's to add)
  const nickel = nickelBeside(a);
  if (nickel && !NICKNAMES[a.label!.trim()]) {
    const g = labelGraph(nickel, ext, bonds);
    if (g) return { ...g, atoms: g.atoms.map((x) => (x.charge ? { ...x, charge: 0 } : x)) };
  }
  // (an amine with its group first and the complex's charge beside it, PtCl3PhNH2 with a −: that charge says whether it is one, or a phenyl and an amide)
  if (a.label && a.charge && !NICKNAMES[a.label]) {
    const complex = a.label.trim().replace(/^\[([^[\]]{1,80})\]$/, '$1'), spelled = chargedMetalFormula(complex, a.charge);
    if (spelled !== metalFormula(complex)) return labelGraph(spelled, ext, bonds);
  }
  // (an ion in square brackets with its charge beside it, [PF6] or [NH4], by what is in them, as a ChemDraw file opens [PF6]−)
  const inner = a.charge && !NICKNAMES[a.label ?? ''] ? /^\[([^[\]]{1,80})\]$/.exec(a.label?.trim() ?? '')?.[1] : undefined;
  if (inner) return atomLabelGraph({ label: inner, charge: a.charge }, ext, bonds);
  // (a whole salt, NaO2CMe or Ph3CBF4, with one more charge beside it: whose it is isn't told)
  if (a.charge && !ext && a.label && isWholeSalt(a.label)) return null;
  // (N2 given its + by the charge tool, on one bond, is the diazonium N2+ is: N≡N, whose first N the + goes on)
  if (a.charge === 1 && ext === 1 && a.label?.trim() === 'N2') return labelGraph(a.label, 0);
  // (nor an aryldiazonium's with it beside the label, 4-MeC6H4N2)
  if (a.charge === 1 && !ext && a.label && a.label.length < 60 && ARYLDIAZONIUM.test(a.label)) {
    const g = labelGraph(`${a.label}+`, 0);
    if (g && netCharge(g) === 1) return { ...g, atoms: g.atoms.map((x) => (x.charge === 1 && x.z === 7 && g.bonds.some((b) => b.order === 3 && (g.atoms[b.a] === x || g.atoms[b.b] === x)) ? { ...x, charge: 0 } : x)) };
  }
  // (SO2 with a − beside it, from the charge tool or a file, is a sulfinate, S(=O)O−, not an S− with two oxo)
  if (a.charge === -1 && ext === 1 && /^(?:S(?:O2|\(O\)2|\(O2\))|O2S)$/.test(a.label?.trim() ?? '')) return SULFINIC;
  // (Ac, Pr or Np alone with a charge of 2 or more beside it, as a file has Ac3+, is the metal: no acetyl or propyl has two)
  if (ext === 0 && isMetalIonBeside(a)) {
    return { atoms: [{ z: elementNumber(a.label!.trim())!, charge: 0, aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
  }
  // (I3 or Br3 alone with a − beside it is the ion I3− and Br3− are, its atoms joined as they are there: the − is the caller's to add)
  const ion = ext === 0 && a.charge === -1 ? BARE_IONS[a.label?.trim() ?? ''] : undefined;
  if (ion) return ion;
  // (a metal's oxides and ligands with a charge beside them, before the − is taken for one on an oxygen)
  const oxides = a.label && a.charge ? oxideIon(a.label, a.charge, ext) : null;
  if (oxides) return oxides;
  // (a metal's hydride with its charge set beside it, ReH9 with 2−, FeH6 with 4− or AlH6 with 3−: with its hydrogens, as K2ReH9 is read)
  const hydride = !ext && (a.charge ?? 0) < 0 && a.label && !NICKNAMES[a.label.trim()] ? /^\[?([A-Z][a-z]?)H([2-9])\]?$/.exec(a.label.trim()) : null, bare = hydride && elementNumber(hydride[1]);
  if (hydride && bare && (dBlock(bare) || (hydride[1] === 'Al' && hydride[2] !== '4'))) return { atoms: [{ z: bare, charge: 0, aromatic: false, dummy: false, hCount: Number(hydride[2]) }], bonds: [] };
  // (a sulfinate's or phosphinate's − beside it, O2SPh and PhSO2: read from the O that takes it)
  // (a solvated alkali ion's + and a diazo anion's −, set beside the label: read with them, the charge the caller's to add)
  if ((a.charge === 1 || a.charge === -1) && a.label && !NICKNAMES[a.label] && (a.charge === 1 ? leadingMetal(a.label) !== null : a.label.includes('N2'))) { const g = chargedWhole(a.label, ext, a.charge); if (g !== undefined) return g; }
  if (a.charge && ext === 0 && a.label) { const r = buildLabel(a.label, 0, a.charge); if (a.charge === -1 && r.oxyanion) return r.g; if (r.chargedSalt) return null; }
  // (a phosphate's 2−, one on each of two oxygens: the graph carries its charges, negativeChargeSite adds none)
  if (a.charge === -2 && a.label) { const r = buildLabel(a.label, ext, -2); if (r.dianion) return r.g; }
  // (B(cat)2, PF2(ox)2 or Si(cat)3 with its − beside it: with the bonds that charge gives its boron, phosphorus or silicon)
  if (a.charge && a.label && /(?:B|P|Si|As)(?![a-z])/.test(a.label)) { const r = buildLabel(a.label, ext, a.charge); if (r.chelated) return r.g; }
  // (a metal's label, its charge beside it: AlCl2OMe2 with a − has two methoxides, as AlCl2OMe2− has)
  const own = a.label && (a.charge ?? 0) > 0 && !ext ? cationYlidene(a.label) : a.label;
  const read = own && a.charge && !NICKNAMES[own] && leadingMetal(own) !== null ? countedInBrackets(own, ext, a.charge) : own;
  const g = read ? labelGraph(read, ext, a.charge ? undefined : bonds) : null;
  // (the charge beside it makes it a complex ion, as with it typed: Fe(TPP)(O2) with −1)
  return g && a.charge ? sideOnOxygen(g) : g;
}

/**
 * A group's atoms and bonds, read the same however it was written: the ring bonds made alternating
 * (so an aromatic spelling and a Kekulé one agree, fused rings included), and each atom described
 * by its element, charge, isotope, hydrogens (as written, [CH2], or as its bonds leave them, a plain
 * C), bonds and their sum. The atom that joins the structure (the first) has one more bond, to it.
 */
export function groupForm(g: MiniGraph): { kind: string[]; nb: { to: number; order: number; ring: boolean }[][] } {
  const n = g.atoms.length;
  // (made alternating with the joining atom's bond to the structure in place, as kekuleForms does,
  // so a ring atom that joins the structure never takes a double bond it has no room for: the N of
  // an N-pyrrolyl; where that leaves rings aromatic, as for a pyridine-type N that joins by its lone
  // pair (bpy, phen), the group's own Kekulé structure, the one that leaves fewer)
  const left = (bs: MiniBond[]) => bs.filter((b) => b.order === 1.5).length;
  const joined = n ? kekulize({ atoms: [...g.atoms, { z: 0, charge: 0, aromatic: false, dummy: true }], bonds: [...g.bonds, { a: 0, b: n, order: 1 }] }).slice(0, g.bonds.length) : [];
  let bonds = joined;
  if (left(joined)) { const own = kekulize(g); if (left(own) < left(joined)) bonds = own; }
  const deg = g.atoms.map(() => 0), sum = g.atoms.map(() => 0);
  for (const b of bonds) { deg[b.a]++; deg[b.b]++; sum[b.a] += b.order; sum[b.b] += b.order; }
  const kind = g.atoms.map((a, i) => {
    const h = a.hCount ?? implicitHydrogens(a.z, sum[i] + (i === 0 ? 1 : 0), a.charge);
    return `${i === 0 ? '^' : ''}${a.z}${a.dummy ? '*' : ''}${a.charge}h${h}i${a.iso ?? 0}d${deg[i]}v${sum[i]}`;
  });
  const nb: { to: number; order: number; ring: boolean }[][] = g.atoms.map(() => []);
  // (a ring bond: a single or double one there may be either in another Kekulé form, so only the
  // atoms' own bond sums tell them apart)
  const inRing = ringBonds(n, bonds);
  bonds.forEach((b, k) => {
    if (b.a === b.b || b.a >= n || b.b >= n) return;
    const ring = (b.order === 1 || b.order === 2 || b.order === 1.5) && inRing[k];
    nb[b.a].push({ to: b.b, order: b.order, ring });
    nb[b.b].push({ to: b.a, order: b.order, ring });
  });
  return { kind, nb };
}

/** The most rounds of refining atom classes (a long chain would take as many as it has atoms; the atom-by-atom match after them is exact all the same). */
const SAME_GROUP_ROUNDS = 64;

/**
 * Whether two groups are the same structure, however either is written (groupForm): the same atoms
 * joined the same way, the joining atom to the joining atom. So p-tolyl and m-tolyl, or 1,5- and
 * 1,4-cyclooctadiene, are different groups although they have the same atoms and bonds.
 */
function sameGroup(p: MiniGraph, q: MiniGraph): boolean {
  const n = p.atoms.length;
  if (n !== q.atoms.length || p.bonds.length !== q.bonds.length) return false;
  if (!n) return true;
  const P = groupForm(p), Q = groupForm(q);
  const bondKey = (e: { order: number; ring: boolean }) => (e.ring && e.order !== 3 ? 'r' : String(e.order));
  // each atom's class, refined by its neighbours' classes until it no longer splits (the same names in both groups)
  const ids = new Map<string, number>();
  const intern = (k: string) => { let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); return v; };
  let cp = P.kind.map(intern), cq = Q.kind.map(intern);
  const count = (c: number[]) => new Set(c).size;
  for (let round = 0; round < Math.min(n, SAME_GROUP_ROUNDS); round++) {
    const next = (c: number[], f: typeof P) => c.map((x, i) => intern(`${x}:${f.nb[i].map((e) => `${bondKey(e)}${c[e.to]}`).sort().join(',')}`));
    const np = next(cp, P), nq = next(cq, Q);
    const settled = count(np) === count(cp) && count(nq) === count(cq);
    cp = np; cq = nq;
    if (settled) break;
  }
  const bag = (c: number[]) => [...c].sort((x, y) => x - y).join(',');
  if (bag(cp) !== bag(cq)) return false;
  // then atom by atom, from the joining atom outward, each to one of the same class
  // (the joining atom's part first, then the other separate parts, largest first: a lone atom, with
  // no bonds, always fits an unused atom of its class, so many alike ones come last, where they need
  // no going back, and a part that doesn't match is found before them)
  const part = new Array<number>(n).fill(-1);
  const parts: number[][] = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (part[s0] >= 0) continue;
    const list = [s0];
    part[s0] = parts.length;
    for (let k = 0; k < list.length; k++) for (const e of P.nb[list[k]]) if (part[e.to] < 0) { part[e.to] = parts.length; list.push(e.to); }
    parts.push(list);
  }
  const order = [parts[0], ...parts.slice(1).sort((x, y) => y.length - x.length)].flat();
  const to = new Array<number>(n).fill(-1), used = new Array<boolean>(n).fill(false);
  let steps = 0;
  // (an atom with no neighbour placed, the first of each separate part, tries only the atoms of its class)
  const byClass = new Map<number, number[]>();
  cq.forEach((c, j) => { const l = byClass.get(c); if (l) l.push(j); else byClass.set(c, [j]); });
  const fits = (i: number, j: number) => {
    if (cp[i] !== cq[j] || used[j]) return false;
    for (const e of P.nb[i]) {
      if (to[e.to] < 0) continue;
      const f = Q.nb[j].find((x) => x.to === to[e.to]);
      if (!f || bondKey(f) !== bondKey(e)) return false;
    }
    return true;
  };
  const place = (k: number): boolean => {
    if (k === n) return true;
    if (++steps > 200_000) return false;
    const i = order[k];
    // (an atom with a neighbour placed already goes to one of that neighbour's partner's neighbours)
    const by = P.nb[i].find((e) => to[e.to] >= 0);
    const tries = by ? [...new Set(Q.nb[to[by.to]].map((e) => e.to))] : byClass.get(cp[i]) ?? [];
    for (const j of tries) {
      if (!fits(i, j)) continue;
      to[i] = j; used[j] = true;
      if (place(k + 1)) return true;
      to[i] = -1; used[j] = false;
    }
    return false;
  };
  return place(0);
}

/**
 * Whether a label's name may stand for its class (Ind an indenyl, dppm a diphosphine): always for an
 * atom whose label is just text; for a contracted label (its own group kept on the atom) only when
 * the group is the group the name stands for, however either is written (aromatic or alternating
 * bonds, hydrogens written or left out). So a label named Ind or PNP over some other group is read
 * by the group it keeps. A name with no reading of its own (a ligand listed by its paper's spelling)
 * is trusted, as it has nothing to be compared with. Expand Label and the label's tip use this too.
 */
export function nameStandsForGroup(a: { label?: string | null; group?: string }): boolean {
  if (!a.group || !a.label) return true;
  // (asked on every electron count and tip: worked out once for each name and group)
  // (a nickname of the person's own, added or taken away, changes what a name stands for: nicknameVersion)
  const key = `${nicknameVersion}\u0000${a.label}\u0000${a.group}`;
  const was = standsFor.get(key);
  if (was !== undefined) return was;
  const named = labelGraph(a.label);
  const kept = atomLabelGraph(a, 0);
  const same = !named || !kept ? !named : sameGroup(named, kept);
  if (standsFor.size > 500) standsFor.clear();
  standsFor.set(key, same);
  return same;
}
/** nameStandsForGroup's answers, by name and group. */
const standsFor = new Map<string, boolean>();

/** The elements that give a lone pair in the ligands counted here: N, O, P, S, As, Se, Sb, Te. */
export const DONOR_ELEMENTS: ReadonlySet<number> = new Set([7, 8, 15, 16, 33, 34, 51, 52]);

/** A CO label given to a metal is carbon monoxide, M←C⁻≡O⁺ to the chemistry engine, not a formyl group. */
export const CARBONYL_LIGAND: MiniGraph = parseSmiles('[C-]#[O+]');
export const isCarbonylLabel = (label: string) => label === 'CO' || label === 'OC';
/** A CO label on a metal in a file: M–C≡O as drawn (as a drawn carbonyl is written), not a formyl group. */
export const CARBONYL_AS_DRAWN: MiniGraph = parseSmiles('C#O');

/** A peroxide written as one (tBuOOH, AcO2H, Bz2O2, tBuO2tBu, Pt(O2)(PPh3)2, KO2) and the elements (O2, O=O, O3). */
const PEROXIDE = /O[-–=]?O|\(O2\)|2O2$|^H?O[23]H?[-−]?$|^(?!Li|Na|K|Rb|Cs)(?:.{0,40}[a-z)])?O2H$|^(?:Li|Na|K|Rb|Cs)O2$|(?:Bu|Pr|Me|Et|Ac|Bz|Bn|Ph)O2(?:[tisn]-?)?(?:Bu|Pr|Me|Et|Ac|Bz|Bn|Ph)$|\(O2(?:[tisn]-?)?(?:Bu|Pr|Me|Et)\)|\((?:TPP|OEP|Pc)\)(?:\([^()]{1,8}\))?\(O2(?:H|Ph|Bn|Mes|CH3|C2H5|C6H5|CH2Ph)\)/;

/** Whether a label's graph has three atoms or more of one metal in a row. */
function inChain(g: MiniGraph): boolean {
  const joined = g.bonds.filter((b) => isMetal(g.atoms[b.a].z) && g.atoms[b.a].z === g.atoms[b.b].z);
  return joined.length > 1 && joined.some((b, i) => joined.some((c, k) => k !== i && (c.a === b.a || c.a === b.b || c.b === b.a || c.b === b.b)));
}

/** An aryl group with N2 at the end of its label, PhN2 or 4-MeC6H4N2, which a + makes a diazonium. */
const ARYLDIAZONIUM = /(?:C6H4|C6H5|Ph)[-‐‑–]?N2$/;
const HALOGENS_ON_O = new Set([9, 17, 35, 53]);
/**
 * Whether an oxygen, nitrogen or sulfide of a metal complex has a halogen on it that the label doesn't write so, CrO3Cl, CpNbO2Cl, Mo(N)2Cl2, Ru(S)Cl2 or
 * Pd(C6H4-4-SO3)Br: one with nothing else on it but the metal, and for an oxygen the sulfur of its acid.
 */
const haloOxide = (label: string, g: MiniGraph): boolean => {
  if (!g.atoms.some((a) => isMetal(a.z)) || !g.atoms.some((a) => HALOGENS_ON_O.has(a.z))) return false;
  const typed = label.replace(/([ONS])\d(?=Cl|Br|I|F)/g, '$1 ').replace(/NH2?(?=(?:Cl|Br|I|F)\))/g, 'N').replace(/([NS])\((Cl|Br|I|F)\)(?=[23])/g, '$1$2').replace(/\((Cl|Br|F|I)2([NOS])/g, '($1$2'), wrote = (x: string) => ['Cl', 'Br', 'I', 'F'].some((h) => typed.includes(x + h) || typed.includes(h + x));
  const by: Record<number, string> = { 7: 'N', 8: 'O', 16: 'S' };
  return g.atoms.some((o, i) => {
    if (!by[o.z] || o.charge) return false;
    const on = g.bonds.flatMap((b) => (b.a === i ? [g.atoms[b.b].z] : b.b === i ? [g.atoms[b.a].z] : []));
    return on.length > 1 && on.some((z) => HALOGENS_ON_O.has(z)) && on.every((z) => isMetal(z) || HALOGENS_ON_O.has(z) || (z === 16 && o.z === 8) || (z === 7 && o.z === 7)) && !wrote(by[o.z]);
  });
};

/** What makes a reading doubtful (LabelDoubt), whatever way the label was taken apart. A label of one element with its hydrogens, NH or P, has its own check. */
function doubtOf(label: string, b: LabelBuilder, g: MiniGraph, ext: number): LabelDoubt | undefined {
  if (g.atoms.length < 2) return undefined;
  // (three atoms or more of one metal, Au25, Al13 or Ru3(CO)12: joined in a chain, as their text tells no shape)
  if (inChain(g)) return 'cluster';
  if (b.joinsOxygens() && !PEROXIDE.test(label) && (ext || !/SO5$/.test(label))) return 'oxygens';
  // (an Me with two bonds, the chain MeO–Me–O of ((MeO)2S)2O, has lost a hydrogen of its own)
  const own = b.written(), middle = g.atoms.some((a, i) => {
    if (a.z !== 6 || a.dummy || a.aromatic || a.charge || own.has(i)) return false;
    const on = g.bonds.filter((x) => x.a === i || x.b === i);
    return on.length > 1 && on.every((x) => x.order === 1 && own.has(x.a === i ? x.b : x.a));
  });
  if (middle) return 'hydrogens';
  // (dinitrogen on a double bond is a diazo group, C=N⁺=N⁻)
  if (ext && b.overHighestState()) return 'state';
  if (haloOxide(label, g)) return 'halogen';
  if (ext) return label !== 'N2' && (b.fillsAny(true) || b.fillsWritten()) ? 'hydrogens' : b.fillsOnMetal() ? 'hydrogens' : undefined;
  // (on its own it is saved as it is written, with a bond left over: Bu3SnO)
  if (b.fillsOnMetal()) return 'open';
  if (b.overHighestState()) return 'state';
  if (lacksCharge(label)) return 'ion';
  if (label !== 'N2' && !NICKNAMES[label] && b.carbonFillsOnMetal() && !b.pairsUp()) return 'hydrogens';
  // (on its own, or giving a metal a pair, its first atom's bonds are still to make: the later ones, metals and their ligands aside)
  // (with an O or S first, OAsPh3, counted with the double bond oxideFirst gives it)
  const all = oxideBonds(g), written = b.written(), bonds = (i: number) => all.filter((x) => x.a === i || x.b === i);
  // (but the O or S that ends a label written from its CH3, CH3O, is the one that joins)
  const fromMethyl = /^(?:CH3|H3C)/.test(label);
  const filled = g.atoms.some((a, i) => i > 0 && written.has(i) && !(fromMethyl && (a.z === 7 || a.z === 8 || a.z === 16)) && !(a.z === 7 && /\(N2[A-Z]/.test(label)) && !a.dummy && !a.aromatic && a.hCount === undefined && !isMetal(a.z) && !bonds(i).some((x) => { const n = g.atoms[x.a === i ? x.b : x.a]; return n.dummy || isMetal(n.z); })
    && implicitHydrogens(a.z, valenceOfBonds(bonds(i).map((x) => x.order), a.z), a.charge) > 0);
  // (an element, Br2 or S8, is it)
  return filled && g.atoms.some((a) => a.z !== g.atoms[0].z) ? 'hydrogens' : undefined;
}

/** Whether a label written out gives a metal its pair from an atom that has none: a carbon or silicon with all four of its bonds single or to an O (EtO2CCH=CH2, Me4Si), a nitro's N or a sulfone's S. */
export function givesFromCarbon(label: string): boolean {
  if (NICKNAMES[label] || L_LIGANDS.has(label) || isocyanideLabel(label)) return false;
  const g = labelHeadGraph(label), head = g?.atoms[0];
  // (a ring gives its π-bonds, PhMe; but the pair or π-bond meant in PhN3 or PhCH=CH2 is another atom's)
  if (head?.aromatic) return /[=≡]|N3|N2|NO2|NC/.test(label);
  if (!g || !head || head.dummy) return false;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  // (nor have a nitro's N⁺, MeNO2, and a sulfone's S, PhSO2Me, one)
  if ((head.z === 7 && head.charge > 0) || (head.z === 16 && valenceOfBonds(own.map((b) => b.order), 16) === 6)) return true;
  if (head.charge || ![6, 14, 32].includes(head.z)) return false;
  return !own.some((b) => b.order === 3 || (b.order === 2 && g.atoms[b.a === 0 ? b.b : b.a].z === 6)) && !(head.z === 6 && valenceOfBonds(own.map((b) => b.order), 6) + (head.hCount ?? 0) < 4);
}

/** A molecular formula with its carbons and hydrogens first and each other element once: C4H8O, C10H12N2O2, C60. */
const MOLECULAR_FORMULA = /^C\d{1,3}(?:H\d{0,3})?(?:Br\d?)?(?:Cl\d?)?(?:F\d?)?(?:I\d?)?(?:N\d?)?(?:O\d{0,2})?(?:P\d?)?(?:S\d?)?$/;
/** The hydrogens a label's graph has, written, drawn as atoms and filled in. */
const hydrogensOf = (g: MiniGraph): number => g.atoms.reduce((t, a, i) => t + (a.z === 1 ? 1 : a.dummy ? 0 : a.hCount ?? (a.aromatic ? 0 : implicitHydrogens(a.z, valenceOfBonds(g.bonds.filter((x) => x.a === i || x.b === i).map((x) => x.order), a.z), a.charge))), 0);

/** Whether a label that can be read may have been read wrongly, and by what sign. `alone`: it has no bond at all. */
export function labelDoubt(label: string, ext = 1, charge = 0, alone = false): LabelDoubt | undefined {
  const r = buildLabel(label, ext, charge);
  // (a molecular formula on its own, C4H8O or C60, read as a chain that takes hydrogens the text doesn't have)
  if (alone && !ext && !charge && !NICKNAMES[label] && r.g && !r.over.length && MOLECULAR_FORMULA.test(label) && !r.g.atoms.some((a) => a.aromatic) && (!label.includes('H') || buildLabel(label, 1).doubt === 'hydrogens') && hydrogensOf(r.g) !== Number(/H(\d*)/.exec(label)?.[1] || (label.includes('H') ? 1 : 0))) return 'hydrogens';
  // (two groups in brackets before a germanium, tin or lead leave it two hydrogens the text doesn't write, ((Me3Si)2N)2Ge)
  if (r.g && ext === 1 && /^\(.+\)2(?:Ge|Sn|Pb)$/.test(label)) return 'hydrogens';
  // (a group on its own, MeO2C or O2CPh, is saved as it reads with a bond)
  const joined = alone && r.doubt === 'oxygens' ? buildLabel(label, 1, charge) : null;
  if (joined?.g && !joined.over.length && !joined.doubt && !joined.g.atoms.some((x) => isMetal(x.z))) return undefined;
  // (nor one read right with a bond, or a group with a bond at each end, CH2CO2)
  const joinedOnce = !ext && r.doubt === 'hydrogens' ? buildLabel(label, 1, charge) : r;
  if (!ext && r.doubt === 'hydrogens' && (isCarbonylLabel(label) || /^NC[-−]?$/.test(label) || (joinedOnce.g && !r.carbon && joinedOnce.over.every((o) => isMetal(o.z)) && joinedOnce.doubt !== 'hydrogens') || linkRead(label))) return undefined;
  // (two oxygens joined are said even where another atom has too many bonds, which a metal may take; so is a metal over its highest state)
  // (nor do the bonds of a metal's label, which Check Structure counts only on the metal, for its written hydrogens)
  const said = r.g?.atoms[0] && isMetal(r.g.atoms[0].z) ? r.over.filter((o) => o.atom === 0 && o.h > 0) : r.over;
  return r.g && (!said.length || r.doubt === 'oxygens' || r.doubt === 'state' || r.doubt === 'halogen' || r.doubt === 'ion' || r.doubt === 'cluster' || (r.doubt === 'cation' && !charge)) ? r.doubt : undefined;
}

/**
 * Atoms of a label with more bonds than their element allows, counting the hydrogens written in
 * the label and the `ext` bonds to the structure. `charge` is the atom's own charge (a node's
 * charge that is not written in the label text).
 */
export function labelOverValent(label: string, ext = 1, charge = 0): OverValent[] {
  const over = buildLabel(label, ext, charge).over;
  // (benzenediazonium with its + beside it, PhN2: its N has the four bonds, atomLabelGraph)
  if (charge === 1 && !ext && label.length < 60 && ARYLDIAZONIUM.test(label.trim())) {
    return over.filter((o) => o.z !== 6 || o.used !== 4);
  }
  // (a phosphine or amine with three groups in brackets and a hydrogen, P(tBu)3H or HP(Cy)3 with no +: as HPtBu3)
  const onium = charge || over.length ? null : /^(?:H([NP])\((?![OS]\)|Se\))[^()]{1,8}\)3|([NP])\((?![OS]\)|Se\))[^()]{1,8}\)3H)$/.exec(label.trim());
  return onium ? [{ atom: 0, z: (onium[1] ?? onium[2]) === 'N' ? 7 : 15, used: 4 + ext, max: 3, h: 1 }] : over;
}

/**
 * A label with one hydrogen fewer, for a new bond that takes its place: O for OH, HN for H2N, NBoc for NHBoc, BocHN or
 * BocNH (`group`: a nitrogen with groups, not one element with its hydrogens). Null where the label has none
 * to give (OMe, NO2), or what would be left can't be read as the same group (labelKeepsNH tells the two apart).
 */
export function labelLessOneH(label: string, z: number): { label: string; group: boolean } | null {
  const t = label.trim();
  // (a typed HN or H3N+ is kept under its first letter, the H: it is the nitrogen's)
  if (z === 1) z = elementNumber(/^H\d*([A-Z][a-z]?)[+\-−\d]*$/.exec(t)?.[1] ?? 'H') ?? 1;
  const bare = labelWithoutCharge(t, z), own = labelHydrogens(bare, z);
  if (own !== null) {
    if (!own) return null;
    const sym = SYMBOLS[z], sign = t.slice(bare.length);
    return { label: `${bare.startsWith(sym) ? hLabel(z, own - 1) : `${own > 1 ? 'H' : ''}${own > 2 ? own - 1 : ''}${sym}`}${sign}`, group: false };
  }
  const was = labelGraph(t, 1);
  // (one this program can't read, NH-Ph: its H is all there is to go by)
  if (!was) return /^NH(?![a-z\d])/.test(t) ? { label: `N${t.slice(2)}`, group: true } : null;
  if (!labelKeepsNH(t)) return null;
  // (the nitrogen first, NHBoc, or last, BocHN and BocNH, where one group stands before it; else the
  // label with that H taken out: HNBoc, N(H)Boc, N(Boc)H, PhCH2HN)
  const rest = /^NH(?!\d)(.+)$/.exec(t)?.[1] ?? /^((?:[a-z]-?)?[A-Z][a-z]{0,4})(?:HN|NH)$/.exec(t)?.[1];
  const tries = [...(rest ? [`N${rest}`, `N(${rest})`] : []), t.replace('N(H)', 'N'), t.replace(/^HN/, 'N'), t.replace(/HN$/, 'N'), t.replace(/NH$/, 'N'), t.replace(/\)H$/, ')')];
  const same = graphElements(was);
  for (const next of tries) {
    const g = next !== t && labelGraph(next, 2);
    if (g && g.atoms[0]?.z === 7 && graphElements(g) === same && !labelOverValent(next, 2, 0).length) return { label: next, group: true };
  }
  return null;
}

/** Whether a label with groups is joined through a nitrogen that still has a hydrogen (NHBoc, HNBoc; not NMe2 or NO2). */
export function labelKeepsNH(label: string): boolean {
  const g = labelGraph(label.trim(), 1), n = g?.atoms[0];
  if (!g || n?.z !== 7 || g.atoms.length < 2) return false;
  if (n.hCount) return true;
  // (an H the reader leaves to the valence rule: N(H)Boc, PhCH2HN)
  const used = g.bonds.reduce((sum, b) => sum + (b.a === 0 || b.b === 0 ? b.order : 0), 1);
  return used < (n.charge > 0 ? 4 : 3) && /^HN|HN$|^NH|NH$|N\(H\)/.test(label.trim());
}

/** The elements of a label's atoms and of the pairs its bonds join, to tell whether two labels are the same group. */
function graphElements(g: MiniGraph): string {
  const z = (i: number) => g.atoms[i].z;
  return `${g.atoms.map((x) => x.z).filter((x) => x !== 1).sort((x, y) => x - y).join()};${g.bonds.filter((b) => z(b.a) !== 1 && z(b.b) !== 1)
    .map((b) => `${Math.min(z(b.a), z(b.b))}-${Math.max(z(b.a), z(b.b))}-${b.order}`).sort().join()}`;
}
