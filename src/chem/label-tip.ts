// What a label stands for, for the tooltip shown when the mouse rests on it: the group written
// out as SMILES (with * where it joins the structure), its formula and, for the common
// abbreviations, its full name.

import { groupFormula } from './group-formula';
import { implicitHydrogens, isMetal, isMetalLabel, valenceOfBonds } from './elements';
import { LONE_PAIR, drawnComplex, givenPairs, headDonations, ionOnMetal, oxyanionOnMetal, labelGivesPair, labelOnMetal } from './given-pairs';
import { DIAZOALKANE, bridgeOrder, labelBridge } from './diatomic-bridge';
import { isMetalIonBeside, NICKNAMES, isAcylFirst, isWholeAlone, atomLabelGraph, chargedDiatomic, unreadIon, isGenericLabel, labelDonates, labelGraph, labelOverValent, linkRead, labelJoinAt, nameStandsForGroup, type MiniAtom, type MiniGraph, startsWithOxide } from './labels';
import { labelCharge, oneCharge } from '../label-charge';
import { chargeAsUsual } from './typed-charge';
import { withLabelCharge } from './label-own-marks';
import { onContactsOnly } from './stereo';
import { wholeByText } from './label-respell';
import { aloneGraph, ionCharge, isLoneCompound, netCharge, readSpecies } from './species';
import { joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { graphSmilesOf } from './group-smiles';
import { hapticReading } from './molfile';
import { metalCompound } from './metal-oxides';
import { metalEnds } from './later-joins';
import { arrowStart } from './label-sides';

import { ligandByAbbr } from './ligands';

export { groupFormula };

/** Full names of the common abbreviations (IUPAC substituent names where there is one). */
export const GROUP_NAMES: Record<string, string> = {
  Me: 'methyl', Et: 'ethyl', Pr: 'propyl', 'n-Pr': 'propyl', 'i-Pr': 'propan-2-yl (isopropyl)', iPr: 'propan-2-yl (isopropyl)',
  Bu: 'butyl', 'n-Bu': 'butyl', nBu: 'butyl', 'i-Bu': '2-methylpropyl (isobutyl)', iBu: '2-methylpropyl (isobutyl)',
  's-Bu': 'butan-2-yl (sec-butyl)', sBu: 'butan-2-yl (sec-butyl)', 't-Bu': 'tert-butyl', tBu: 'tert-butyl',
  Ph: 'phenyl', Bn: 'benzyl', Bz: 'benzoyl', Ac: 'acetyl', Piv: 'pivaloyl (2,2-dimethylpropanoyl)', Pv: 'pivaloyl (2,2-dimethylpropanoyl)',
  Boc: 'tert-butoxycarbonyl', Cbz: 'benzyloxycarbonyl', Fmoc: '9-fluorenylmethoxycarbonyl',
  Troc: '2,2,2-trichloroethoxycarbonyl', Alloc: 'allyloxycarbonyl', Allyl: 'allyl (prop-2-en-1-yl)',
  Ts: 'tosyl (4-methylbenzenesulfonyl)', Tos: 'tosyl (4-methylbenzenesulfonyl)', Ms: 'mesyl (methanesulfonyl)',
  Tf: 'triflyl (trifluoromethanesulfonyl)', MTPA: 'Mosher acyl (α-methoxy-α-(trifluoromethyl)phenylacetyl)', Ns: 'nosyl (4-nitrobenzenesulfonyl)', TMS: 'trimethylsilyl', TES: 'triethylsilyl',
  TBS: 'tert-butyldimethylsilyl', TBDMS: 'tert-butyldimethylsilyl', TIPS: 'triisopropylsilyl', TBDPS: 'tert-butyldiphenylsilyl',
  PMB: '4-methoxybenzyl', MPM: '4-methoxybenzyl', MOM: 'methoxymethyl', MEM: '(2-methoxyethoxy)methyl',
  SEM: '[2-(trimethylsilyl)ethoxy]methyl', THP: 'tetrahydropyran-2-yl', Tr: 'trityl (triphenylmethyl)', Trt: 'trityl (triphenylmethyl)',
  MDP: '3,4-methylenedioxyphenyl', '3,4-MDP': '3,4-methylenedioxyphenyl', '(3,4)-MDP': '3,4-methylenedioxyphenyl',
  Cy: 'cyclohexyl', cHx: 'cyclohexyl', cHex: 'cyclohexyl', 'c-Hex': 'cyclohexyl', cPent: 'cyclopentyl', 'c-Pent': 'cyclopentyl', cBu: 'cyclobutyl', 'c-Bu': 'cyclobutyl', cPr: 'cyclopropyl', 'c-Pr': 'cyclopropyl', Mes: 'mesityl (2,4,6-trimethylphenyl)', Tol: '4-methylphenyl (p-tolyl)', 'p-Tol': '4-methylphenyl (p-tolyl)', pTol: '4-methylphenyl (p-tolyl)',
  'o-Tol': '2-methylphenyl (o-tolyl)', oTol: '2-methylphenyl (o-tolyl)', 'm-Tol': '3-methylphenyl (m-tolyl)', mTol: '3-methylphenyl (m-tolyl)',
  Np: 'naphthalen-1-yl', CN: 'cyano', NO2: 'nitro', CF3: 'trifluoromethyl', CCl3: 'trichloromethyl', N3: 'azido',
  CO2H: 'carboxy', COOH: 'carboxy', CO2Me: 'methoxycarbonyl', CO2Et: 'ethoxycarbonyl', CO2tBu: 'tert-butoxycarbonyl',
  CO2Bn: 'benzyloxycarbonyl', CHO: 'formyl', COMe: 'acetyl', OAc: 'acetoxy', OTf: 'triflate (trifluoromethanesulfonyloxy)',
  SO2Ph: 'phenylsulfonyl', SO2Me: 'methylsulfonyl', Bpin: 'pinacolatoboryl', BPin: 'pinacolatoboryl', Cp: 'cyclopentadienyl',
  THF: 'tetrahydrofuran', DMF: 'N,N-dimethylformamide', DMSO: 'dimethyl sulfoxide',
  OMe: 'methoxy', OEt: 'ethoxy', OH: 'hydroxy', NH2: 'amino', NHBoc: 'tert-butoxycarbonylamino', OTBS: 'tert-butyldimethylsilyloxy',
  OTIPS: 'triisopropylsilyloxy', OTES: 'triethylsilyloxy', OTMS: 'trimethylsilyloxy', OTBDPS: 'tert-butyldiphenylsilyloxy',
  OBn: 'benzyloxy', OPMB: '4-methoxybenzyloxy', OMOM: 'methoxymethoxy', OBz: 'benzoyloxy', OPiv: 'pivaloyloxy',
  OTs: 'tosyloxy', OMs: 'mesyloxy', SPh: 'phenylsulfanyl', SMe: 'methylsulfanyl', NMe2: 'dimethylamino', NHAc: 'acetamido',
  allyl: 'allyl (prop-2-en-1-yl)', C3H5: 'allyl (prop-2-en-1-yl)', methallyl: '2-methylallyl (2-methylprop-2-en-1-yl)',
  C2H3: 'vinyl (ethenyl)', C10H7: 'naphthalen-1-yl', C5H5: 'cyclopentadienyl', C5Me5: 'pentamethylcyclopentadienyl', 'N2+': 'diazonio (a diazonium cation)',
  'B(pin)': 'pinacolatoboryl', Bcat: 'catecholatoboryl', 'B(cat)': 'catecholatoboryl',
};

export interface LabelTip {
  /** The group as SMILES, each bond to the structure written as a * atom (first atom of the label first). */
  smiles: string;
  /** Formula of the group alone (C5H9O2 for Boc), in Hill order. */
  formula: string;
  /** The full name, for labels in the list above. */
  name?: string;
  /**
   * For a ligand from the Ligand Library (dppf, XPhos, salen): the template drawn in the tooltip,
   * the ligand on a metal M the usual way round, with PPh2-style labels kept.
   */
  ligand?: string;
}

/**
 * The tooltip for a label, or null when there is nothing to show: a single atom (OH, Cl, NH2
 * still counts as one heavy atom), a group that stands for anything (R, Ar), or text that
 * can't be read as chemistry. `ext` lists the order of each bond the label makes to the
 * structure (all join at the label's first atom), 0 for a dative bond to a metal; none for a label that
 * is a whole compound (labelTipBonds). `group` is the
 * SMILES a contracted label keeps: when the label's name stands for another group (Ind over a
 * propyl group), the tip shows the group, not the name's entry.
 */
export function labelTip(label: string, ext: number[] = [1], group?: string, joins?: number[], beside = 0): LabelTip | null {
  // (a charge its text says too is one charge)
  const { label: text, charge } = oneCharge({ label: label.trim(), charge: beside });
  if (!text || isGenericLabel(text)) return null;
  // (a bond to a metal is given as 0: a dative bond, which takes none of the label's valence)
  const sum = ext.reduce((s, o) => s + o, 0);
  const own = !!group && !nameStandsForGroup({ label: text, group });
  // (N2 or O2 between two atoms, a bond on each: labelTipJoins gives one of them its second atom)
  const pair = !own && ext.length === 2 && joins?.length === 2 && joins[0] + joins[1] === 1 && ext[0] === ext[1] ? bridgeOrder(text, ext[0]) : 0;
  // (a group with a bond at each end, CH2CH2 or CONH, told the same way)
  const ends = !own && !pair && !charge && ext.length === 2 && joins?.length === 2 && !joins[0] !== !joins[1] ? [linkRead(text, ext[0], ext[1]), linkRead(text, ext[1], ext[0])].find((x) => x && (x.left || x.right) === (joins[0] || joins[1])) : null;
  // (a charge beside the label, N2 or SO2 from the charge tool, is read with it and shown on its atom, as in a saved file)
  const plain = charge ? atomLabelGraph({ label: text, charge }, Math.round(sum), ext.length) : labelGraph(text, Math.round(sum), ext.length);
  // (superoxide, a disulfide ion and the like on a dative bond, as the molfile writer has them)
  const taken = !own && ext.every((o) => o === 0) ? 0 : sum;
  const alone = ext.length || own ? null : aloneGraph({ label: text, charge, isotope: 0 }, 0);
  if (!own && !alone && unreadIon(text, taken, charge)) return null;
  const ion = !own && taken === 0 ? chargedDiatomic(text, 0, charge) : undefined;
  // (a complex salt, [Cu(MeCN)4]BF4, whose label has no structure read as one molecule)
  const salt = !ext.length && !own && !charge && !plain && !alone && text.includes('[') ? readSpecies(text)?.graph : undefined;
  // (a complex's ion, AgSCN2− or Co(NH3)5CN2+, as a saved file has it)
  const complex = !ext.length && !own && !charge && !alone && isComplexIon(text) ? readSpecies(text)?.graph : undefined;
  const read = ion ?? alone ?? salt ?? complex ?? (ends?.graph ?? (plain && withLabelCharge(plain, text, charge, sum)));
  // (N2 as a diazoalkane's between a metal and a C, N or O, C=N⁺=N⁻→M: that atom's double bond on its second atom)
  const diazo = !own && !charge && text === 'N2' && ext.includes(2) && ext.every((o, i) => (o === 0 && joins?.[i] === 0) || (o === 2 && joins?.[i] === 1));
  const g = own ? atomLabelGraph({ label: text, group }, 0) : diazo ? { atoms: DIAZOALKANE.atoms.map((x) => ({ ...x, hCount: 0 })), bonds: DIAZOALKANE.bonds } : pair && read ? { atoms: read.atoms.map((x) => ({ ...x, hCount: 0 })), bonds: [{ a: 0, b: 1, order: pair }] } : read;
  if (!g || !g.atoms.length) return null;
  const heavy = g.atoms.filter((a) => !a.dummy && a.z !== 1).length;
  if (heavy < 2) return null;
  // (a neutral ligand in it, PdCl2(dppe), keeps its own hydrogens: its bond to the metal is a lone pair given)
  const given = givenPairs(g, own ? '' : text, { ext: Math.round(sum) });
  // (a CH3O on a metal is bonded by its O: metalEnds)
  const by = !own && !given && ext.length && joins?.length === ext.length && joins.every((k) => k === joins[0]) && joins[0] < g.atoms.length ? joins[0] : 0;
  const formula = groupFormula(given ?? g, ion ? 0 : sum, by);
  // (nor has a metal's oxide a place to join)
  if ((ion && !ext.length) || (!own && !charge && taken === 0 && metalCompound(text))) return { smiles: graphSmilesOf(g), formula, name: undefined };
  // (drawn with each such ligand's bond to the metal dative, N->[Pt], so the picture shows the same
  // hydrogens as the formula; review of PR #1083; read as Expand Label draws it (drawnComplex), so a
  // cod or nbd, bonded side-on, is beside its metal, never on it by one carbon)
  const shown = given ? drawnComplex(g, own ? '' : text, Math.round(sum)) ?? given : g;
  if (!ext.length) return { smiles: graphSmilesOf(shown), formula, name: undefined };
  // the bonds to the structure, as * atoms on the label's first atom, or on the atom a bond meets
  // (`joins`, labelTipJoins: the Cl of CH2Cl a metal's line is drawn to)
  const withStar: MiniGraph = { atoms: shown.atoms.map((a) => ({ ...a })), bonds: shown.bonds.map((b) => ({ ...b })) };
  ext.forEach((o, i) => {
    const j = joins?.[i];
    const on = j !== undefined && j >= 0 && j < shown.atoms.length ? j : 0;
    withStar.atoms.push({ z: 0, charge: 0, aromatic: false, dummy: true });
    // (a lone pair given, drawn as a dative bond from the atom that gives it, the first atom or a later
    // one, the Cl of CH2Cl, the O⁻ of CH3CO2⁻, the N of en or the P of PPh3, which an ordinary bond
    // would leave over-full: an NH–Pt or a P with four bonds; not from an atom with no lone pair to
    // give, the B of BF3 or the Al of AlCl3, which takes a pair: an ordinary line, as before)
    const dative = o === 0 && (on !== 0 || !!shown.atoms[on].charge || LONE_PAIR.has(shown.atoms[on].z));
    withStar.bonds.push(dative ? { a: on, b: withStar.atoms.length - 1, order: 9 } : { a: on, b: withStar.atoms.length - 1, order: o === 1.5 || o === 0 ? 1 : o });
  });
  // (the first atom joined by none of them, the CH2 of CH2Cl given by its Cl, takes the hydrogen its
  // bond would have been, as the writer gives it: chloromethane, not a CH2 radical)
  const first = withStar.atoms[0];
  if (first && !first.dummy && first.hCount !== undefined && !withStar.bonds.some((b) => withStar.atoms[b.b].dummy && b.b >= shown.atoms.length && b.a === 0)) first.hCount = undefined;
  // start the SMILES at a * so the drawing shows where the group joins
  const star = withStar.atoms.length - 1;
  const order = [star, ...withStar.atoms.map((_, i) => i).filter((i) => i !== star)];
  const at = new Map(order.map((old, i) => [old, i]));
  const reordered: MiniGraph = {
    atoms: order.map((i) => withStar.atoms[i]),
    bonds: withStar.bonds.map((b) => ({ a: at.get(b.a)!, b: at.get(b.b)!, order: b.order })),
  };
  const lig = own ? undefined : ligandByAbbr(text);
  // (a ligand bonded side-on, Pd(dba)2, is drawn free beside the rest)
  return { smiles: graphSmilesOf(reordered), formula, name: own ? undefined : GROUP_NAMES[text] ?? lig?.name, ...(lig ? { ligand: lig.tpl } : {}) };
}

/** Positions (in SMILES atom order, which the molfile keeps) of the * atoms in a SMILES string. */
export function starAtoms(smiles: string): number[] {
  const out: number[] = [];
  let i = 0;
  for (const m of smiles.matchAll(/\[[^\]]*\]|Br|Cl|[BCNOPSFIbcnops*]/g)) {
    if (m[0] === '*' || /^\[\d*\*/.test(m[0])) out.push(i);
    i++;
  }
  return out;
}

/** Which atom of a label each line that metalEnds knows starts from, and each dative bond, from the N of PhCH2NMe2 or the O of CHOH (arrowStart). */
function tipEnds(doc: Doc, a: Atom): ReturnType<typeof metalEnds> {
  const ends = metalEnds(doc, a.id);
  if (a.label && !a.group) for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!, k = b.a1 === a.id && !ends.has(bid) ? arrowStart(doc, b) : 0;
    if (k) ends.set(bid, { k, gives: true });
  }
  return ends;
}

/** A label's bonds that its tooltip shows: those that count toward valence, and a dative bond that starts at a known atom of it (tipEnds). */
const tipBonds = (doc: Doc, a: Atom, ends: ReturnType<typeof metalEnds>): Bond[] =>
  (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b && (!outsideValence(b) || ends.has(b.id)));

/** A label's text and charge as its tooltip reads them: an ion of two atoms of one element on a metal, O2⁻ or [S2]2−, in one spelling (ionOnMetal). */
export function labelTipText(doc: Doc, a: Atom): { label: string; charge: number } {
  const { label, charge } = ionOnMetal(doc, a) ?? oxyanionOnMetal(doc, a) ?? a;
  return { label: label ?? '', charge };
}

/**
 * Which atom of the label's tooltip graph each of its bonds (as labelTipBonds lists them) meets: the
 * later atom a metal's line is drawn to when the label is joined there (the Cl of CH2Cl, the N of
 * CH2NH2), as the writer and the electron count join it (labelJoinAt); otherwise the first atom, 0.
 */
export function labelTipJoins(doc: Doc, a: Atom): number[] {
  const ends = tipEnds(doc, a), bonds = tipBonds(doc, a, ends);
  const all = bonds.reduce((t, b) => t + joinValence(b), 0);
  // (N2, O2 or a group such as CH2CH2 between two atoms: a bond at each end)
  const bridge = labelBridge(doc, a);
  if (bridge) return bonds.map((b) => (b.id === bridge.second ? bridge.at : 0));
  return bonds.map((b) => {
    const end = ends.get(b.id);
    if (end) return end.k;
    const at = b.a1 === a.id ? b.beginAttach : b.endAttach;
    if (!a.label || a.group || !at || !otherIsMetal(doc, b, a.id)) return 0;
    return labelJoinAt(a.label, all, at, joinValence(b), true).k ?? 0;
  });
}

/** Whether a label is a group's abbreviation with one + after it, Et+ or Ts⁺, whose atom that joins the rest has the charge. */
function isGroupCation(label: string): boolean {
  const name = /^(.*[A-Za-z0-9)])[+⁺]$/.exec(chargeAsUsual(label))?.[1];
  const first = name && NICKNAMES[name] && !NICKNAMES[label] ? labelGraph(label, 0)?.atoms[0] : undefined;
  return first?.charge === 1 && (first.z === 6 || first.z === 16);
}

/** Whether a label is a metal complex's ion with its charge typed after it, AgSCN2− or Co(NH3)5CN2+. */
const isComplexIon = (label: string): boolean => /[A-Za-z)\]]\d*[+\-−–⁺⁻]$/.test(label) && isMetalLabel(label);

/** Whether a label is a phosphine, arsine or stibine with its three groups, P(C6H4Me)3, which is a molecule on its own. */
function isPnictine(label: string): boolean {
  // (also with a group before it, TolPtBu2 or o-TolPtBu2, or its tert-butyls first, PtBuPh2)
  const g = /^(?:P|As|Sb)[A-Z(]|^P[tins]-?(?:Bu|Pr)|(?:Tol|Ph|Bn|Cy|Ad|Np|Me|Et|Bu|Pr|Mes|Xyl|Ar)P(?:[A-Z(]|[tins]-?(?:Bu|Pr))/.test(label) && (!NICKNAMES[label] || !label.startsWith('P')) ? labelGraph(label, 0) : null, head = g?.atoms[0];
  if (!g || !head || ![15, 33, 51].includes(head.z) || head.charge || netCharge(g) !== 0) return false;
  const own = g.bonds.filter((b) => !b.a || !b.b), orders: number[][] = g.atoms.map(() => []);
  for (const b of g.bonds) { orders[b.a].push(b.order); orders[b.b].push(b.order); }
  // (a selenium only where the label is joined by it, PH2CH2Se: AsPh2Se is not read with a bond)
  const byEnd = ![15, 33, 51].includes(labelGraph(label, 1)?.atoms[0].z ?? 15);
  // (a later atom with a bond to give, the CH2 of PPh2CH2, or the O of PPh2CH2O, typed with no hydrogen)
  const open = (m: MiniAtom, k: number) => (m.hCount !== undefined || [7, 8, 16].includes(m.z) || (byEnd && m.z === 34)) && !m.aromatic && implicitHydrogens(m.z, valenceOfBonds(orders[k], m.z), m.charge) > (m.hCount ?? 0);
  return !g.atoms.some((m, k) => k > 0 && open(m, k)) && own.every((b) => b.order === 1) && own.length + (head.hCount ?? 0) === 3;
}

/** Whether a label reads only on its own, with no bond to give: MeCO2SiMe3, or (CH2PPh2)2, whose atoms have no room for one, or OPCl3. */
const readWholeOnly = (label: string): boolean => startsWithOxide(label) ||
  (!labelGraph(label, 1) || labelOverValent(label, 1).length > 0) && !!labelGraph(label, 0) && !labelOverValent(label, 0).length;

/**
 * The orders of a label's bonds for its tooltip (labelTip's `ext`): its bonds that count toward
 * valence, a bond to a metal as 0 when the label gives the metal a lone pair (PPh3, NH3), as the
 * valence check counts it, so PPh3 on Pd is still PPh3 while OAc or Ph on a metal is one bond.
 * A label with none is a group on one bond.
 */
export function labelTipBonds(doc: Doc, drawn: Atom): number[] {
  const a = labelOnMetal(doc, drawn);
  const ends = tipEnds(doc, a), bonds = tipBonds(doc, a, ends);
  // (the lines along which the label gives a metal its lone pair, by the molfile writer's rule: a
  // C=NH's N on a metal gives its pair, NH3 with a + of its own on Al− doesn't; and the second line of an
  // SPh bridging two metals)
  const shared = headDonations(doc, a);
  const donor = (b: Bond) => labelGivesPair(doc, a, b) || shared.has(b.id);
  // (a metal's line to a later atom of the label that gives its lone pair, the N of CH2NH2: none of its valence, as the writer and the electron count read it)
  const all = bonds.reduce((t, b) => t + joinValence(b), 0);
  const gives = (b: Bond) => { const at = b.a1 === a.id ? b.beginAttach : b.endAttach; return !!a.label && !a.group && !!at && otherIsMetal(doc, b, a.id) && labelJoinAt(a.label, all, at, joinValence(b), true).gives; };
  // (and a metal's line to a later atom joined as that atom's own bond, the O of CH2CH(Me)O with a Cl
  // on its CH2, is that atom's bond, whatever the label's first atom gives, as the writer saves it)
  const later = (b: Bond) => { const at = b.a1 === a.id ? b.beginAttach : b.endAttach; if (!a.label || a.group || !at || !otherIsMetal(doc, b, a.id)) return false; const j = labelJoinAt(a.label, all, at, joinValence(b), true); return !j.gives && !!j.k; };
  const ext = bonds.map((b) => (ends.has(b.id) ? (ends.get(b.id)!.gives ? 0 : b.order) : (donor(b) && !later(b)) || gives(b) ? 0 : b.order === 4 ? 1 : b.order));
  // (an η-bonded ligand's own bonds, a Cp's or an allyl's, share its double bonds however they are
  // drawn: each counts as a 1½ bond, so CMe is the same group in a ring drawn with single bonds)
  const haptic = a.label ? hapticReading(doc, a.id) : null;
  if (ext.length) return haptic ? ext.map((o, i) => (haptic.kekule.has(bonds[i].id) ? 1.5 : o)) : ext;
  // (only a dative bond or another outside valence, PPh3 → Pd drawn as a dative bond: a label that gives
  // a lone pair is the whole molecule, with no bond of its own, as the valence check counts it)
  // (an ion such as S2 2−, or one with no structure, Cl2 −, is no group with a bond to give: read with none)
  if (a.label && !a.group && (chargedDiatomic(a.label, 0, a.charge) || unreadIon(a.label, 0, a.charge))) return [];
  // (and one with a name and several atoms, PO4 3− or SO4 2−: the ion itself, as the file has it)
  if (!bonds.length && a.label && (ionCharge(a, doc) || /[–⁺⁻]$/.test(a.label)) && aloneGraph(a, onContactsOnly(doc, a.id) ? 0 : 1)) return [];
  // (nor has a group with a + as its own cation, typed or beside it, Et+, Ts+ or tBu+: its carbon or sulfur has the charge where the bond would be; nor Ac with 3+, the metal)
  if (!bonds.length && onContactsOnly(doc, a.id) && a.label && !a.group && (isMetalIonBeside(a) || (a.charge === 1 ? isGroupCation(`${a.label.trim()}+`) : !a.charge && isGroupCation(a.label.trim())))) return [];
  // (nor has a listed compound on its own, NaHCO3, NH4Cl or HNO3, a bond to give; a metal's oxide is below)
  if (!bonds.length && onContactsOnly(doc, a.id) && isLoneCompound(a) && metalCompound(a.label!) === undefined) return [];
  // (nor has a whole carbocation or carbanion, CF3+ or CHCl2+: on a bond its charge would be read on a halogen)
  if (!bonds.length && a.label && !a.group && !a.charge && labelCharge(a.label)) {
    const ion = (ext: number) => { const g = labelGraph(a.label!.trim(), ext), x = g?.atoms[0]; return !!x && x.z === 6 && !!x.charge && g!.bonds.reduce((t, b) => t + (b.a && b.b ? 0 : b.order), x.hCount ?? 0) === 3; };
    if (ion(0) && !ion(1)) return [];
  }
  const outside = (doc.adj.get(a.id) ?? []).some((bid) => { const b = doc.bonds.get(bid); return !!b && outsideValence(b); });
  if (outside && a.label && labelDonates(a.label, 0, a.group ? atomLabelGraph(a, 0) : undefined)) return [0];
  // (nor a salt or molecule read by another spelling, CaC2 or PPh2OMe)
  if (!bonds.length && a.label && !a.group && !a.charge && wholeByText(a.label.trim())) return [];
  // (a metal's sulfate or carbonate with no bond, CuSO4 or Fe2(CO3)3, is the whole compound; SnBu3 or MgBr is a group still)
  if (!bonds.length && a.label && !a.group && /^[A-Z][a-z]?[23]?(?:SO[34]|CO3|PO4|\((?:SO[34]|CO3|PO4)\)[2-4])$/.test(a.label.trim()) && isMetalLabel(a.label)) return [];
  // (a metal's oxide on its own, Mn2O7, is a whole compound, with no bond to give; one that isn't read, V6O13, has no tooltip)
  if (a.label && !a.group && metalCompound(a.label) !== undefined) return [0];
  // (nor has a molecule typed with its acid or aldehyde first, HO2CPh, OHCPh or AgO2CCF3)
  if (!bonds.length && a.label && !a.group && isAcylFirst(a.label.trim())) return [];
  // (nor a whole molecule typed as its formula, NC5H5 or C5H10NH)
  if (!bonds.length && !(doc.adj.get(a.id) ?? []).length && a.label && !a.group && isWholeAlone(a.label.trim())) return [];
  // (nor has a ketone, sulfoxide or phosphine oxide typed from its O, OCMe2, whose O has a double bond on its own)
  if (!bonds.length && !(doc.adj.get(a.id) ?? []).length && a.label && !a.group && /^O[A-Z]/.test(a.label.trim())) {
    const oxo = (ext: number) => labelGraph(a.label!.trim(), ext)?.bonds.find((b) => !b.a || !b.b)?.order === 2;
    if (oxo(0) && !oxo(1)) return [];
  }
  // (nor a phosphine, arsine or stibine typed from its P, As or Sb with three bonds to its groups, P(C6H4Me)3 or P(Tol)3)
  if (!bonds.length && !(doc.adj.get(a.id) ?? []).length && a.label && !a.group && !a.charge && (isPnictine(a.label.trim()) || isComplexIon(a.label.trim()))) return [];
  // (nor has one that can only be read whole, MeCO2SiMe3 or (CH2PPh2)2)
  if (!bonds.length && !(doc.adj.get(a.id) ?? []).length && a.label && !a.group && readWholeOnly(a.label.trim())) return [];
  // (nor a metal's label whose ligands are counted by its state, PdOMe2: the whole Pd(OMe)2, not a group with an ether on it)
  if (!bonds.length && a.label && !a.group && /[OS].*[2-9]/.test(a.label)) {
    // (with the charge beside it, FeOH2 with a +)
    const whole = atomLabelGraph(a, 0);
    if (whole?.atoms.some((m) => !m.dummy && isMetal(m.z)) && whole.atoms.length !== atomLabelGraph(a, 1)?.atoms.length) return [];
  }
  return [1];
}
