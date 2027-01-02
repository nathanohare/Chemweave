// Electron counting for metal complexes (Analysis panel): each ligand sorted into L (gives two
// electrons), X (shares one) or Z (takes two) as in Green's covalent bond classification
// (J. Organomet. Chem. 1995, 500, 127), and from that the metal's oxidation state, its dⁿ count
// and the complex's electron count (18 for a closed shell):
//   oxidation state = x + q,  dⁿ = m − oxidation state,  electrons = m + 2l + x − q
// where m is the metal's valence electrons (its group number, less ten for a p-block metal) and q the complex's charge. The neutral (covalent) and
// ionic ways of counting give the same totals; they only split them differently (an X ligand is
// one electron from a neutral radical, or two from an anion on an oxidised metal), so both are
// shown for each ligand.
//
// The two ways of counting follow Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson,
// 2014), section 13.3.1, pp. 480–483: Method A (donor pairs: each ligand gives pairs, X ligands as
// anions, the metal counted as its ion) is the ionic column, Method B (neutral ligands: the metal
// atom's own electrons, X ligands as neutral one-electron donors, the complex's charge added or taken
// away) the neutral one. Their Table 13.1 (p. 482) gives the same per-ligand numbers as electronsOf
// below (H, Cl: 2 and 1; η³-allyl: 4 and 3; η⁵-C₅H₅: 6 and 5; CO, PR₃: 2 and 2).
//
// Anything worked out here can be set by hand on the metal (Atom.ecount, from the Side Panel's
// Electron Count): a ligand's type, the oxidation state, the complex's charge and the count expected.

import { chargeAsUsual, numberFirst, chargeDigitAt, isDiazoAnion, plainSigns, raisedCharge, signLast } from './typed-charge';
import { arylPlaces, oniumOxide, solvateDot } from './label-respell';
import { Doc, isMetalAtom, joinValence, type ElectronCountSettings, isOxideBond, outsideValence, PARTIAL, radicalElectrons, ringCarbonCharge, type Atom, type Bond } from '../model';
import { amineInIon, chargedMetalFormula, negativeChargeSite, CYANAMIDES, namedBipyridine, isImido, CARBOXYLATE, CHAIN_END, silylEnd, GROUP_LIKE, bracketedSalt, SYMBOLS, elementNumber, implicitHydrogens, isMetal, isMetalLabel, leadingMetal, nickelBeside, startsAsGroup, lowestValence, metalBondRoom, metalAfterLigands, metalFormula, metalLigand, bracketedComplex as wholeComplex, groupNumber, valenceOfBonds, porphyrinAt, OXO_METALS, NITRIDO_METALS, peroxideAfter } from './elements';
import { looseLigands, paddlewheelHalves } from './loose-ligands';
import { isDiimine, outerSphere } from './outer-sphere';
import { ordinaryBridge } from './bridge-net';
import { fischerCarbon, heteroCarbene, nhcCarbon } from './carbene';
import { labelBridge } from './diatomic-bridge';
import { ylideneBehind, groupBeyondText, countedInBrackets, oxygenIsNext, DIOXO, countedChainAt, startsWithChain, isCarbonylLabel, isYlidene, metalYlidenes, NICKNAMES, atomLabelGraph, labelAsRead, joinsByLaterAtom, labelDonates, labelGraph, labelHeadGraph, labelJoinAt, nameStandsForGroup, tokenize, type MiniGraph } from './labels';
import { sameDonorAtoms } from './ligand-bonding';
import { firstElement, hapticAllene, metalCarbonyl, metalIsocyanide } from './hapto';
import { lineLigands, neutralHeteroring } from './hapto-kekule';
import { ionCharge, typedIonCharge } from './species';
import { givesRingPair, ringRoom } from './ring-pair';
import { carboxylateOnMetal, ionOnMetal, isOxyanion } from './given-pairs';
import { labelCharge, netCharge } from '../label-charge';
import { FIXED_CATIONS } from './metal-charges';
import { labelWithoutCharge } from './hydrogen-count';
import { metalEnds } from './later-joins';
import { drawnAsSingle } from './aromatic';
import { ligandByAbbr } from './ligands';
import { HIGHEST_STATE } from './metal-oxides';
import { parseType, sanitizeEcount, typeKey } from './ecount-settings';
import { after } from '../regex-behind';
import { pushAll } from '../io/min-max';
import { trimEndChars } from '../text/space-runs';

export type LigandKind = 'L' | 'X' | 'Z' | 'M–M';

export interface LigandCount {
  /** How the ligand is named in the breakdown: its label, its donor atom, or ηⁿ and its atoms. */
  name: string;
  l: number;
  x: number;
  z: number;
  /** Metal–metal bonds (each gives each metal one electron and doesn't change oxidation states). */
  mm: number;
  /** Electrons it gives counted neutral (covalent) and ionic. */
  neutral: number;
  ionic: number;
  /** The ηⁿ of a ligand bonded through its middle. */
  hapto?: number;
  /** How many such ligands (rows with the same name and class are put together). */
  count: number;
  /** Its type as letters and digits (L, X, L2X, Z…; M–M for a metal–metal bond), and the type worked out from the drawing. */
  type: string;
  auto: string;
  /** The type a hand-set one is kept by where that isn't `auto`: files saved when a contracted anion was still read as L. */
  setBy?: string;
  /** The name a hand-set one is kept by where that isn't `name`: files saved when a written-out anion was still read as OAc, OMs or OPh. */
  setAs?: string;
}

/** What a type set by hand for a ligand is kept by: its name and the type worked out for it. */
export const ligandKey = (r: LigandCount): string => typeKey(r.setAs ?? r.name, r.setBy ?? r.auto);

/** The name a carboxylate, sulfonate or aryloxide written out in a metal's label had before it was named as it is typed; null for any other ligand. */
function formerName(name: string): string | null {
  if (/^OCO(?=[A-Z])/.test(name)) return 'OAc';
  if (/^(?:SO3|O3S)(?=[A-Z])|[A-Za-z\d]SO3$/.test(name) && !/^O[A-Z]/.test(name) && name !== 'CF3SO3') return 'OMs';
  // (a disulfide, diselenide or ditelluride read as one ligand, S2, was two S of its own name before)
  if (/^(?:S|Se|Te)[2-6]$/.test(name)) return name.replace(/[2-6]$/, '');
  if (/^O.*C6H4/.test(name)) return 'OPh';
  // (one written after an = in a label, the alkylidene of Ru(=CHPh), was named with that = before)
  return /^[A-Z][^=]*$/.test(name) ? `=${name}` : null;
}

export interface MetalCount {
  metal: number;
  symbol: string;
  /** Group number. */
  group: number;
  /** Valence electrons of the neutral metal atom (metalElectrons). */
  valence: number;
  l: number;
  x: number;
  z: number;
  mm: number;
  /** The complex's charge (every charge drawn on it, shared out between its metals, or the one set by hand). */
  charge: number;
  /**
   * The part of it counted against the metal, which the oxidation state and the count use: the
   * same, less any charge out on a ligand's arm (a sulfonate on a phosphine) or left over from an
   * anion given by an arrow, which takes none of the metal's electrons.
   */
  metalCharge: number;
  /** The oxidation state (IUPAC 2016: a Z ligand takes none of the metal's electrons), and dⁿ from it (of a main-group metal, the s and p electrons it keeps: 2 for Sn(II)). */
  oxidation: number;
  dn: number;
  /**
   * With Z ligands only: Green's valence number VN = x + 2z + q and dⁿ = m − VN (Green, J. Organomet.
   * Chem. 1995, 500, 127; Green & Parkin, J. Chem. Educ. 2014, 91, 807), which differ from the
   * oxidation state and its dⁿ; shown beside them, labelled as Green's.
   */
  green?: { vn: number; dn: number };
  electrons: number;
  ligands: LigandCount[];
  /** The covalent bond classification, ML₃X and so on (with its charge). */
  classification: string;
  /** Why the count may be off (a metal label with ligands written in it that weren't understood). */
  notes: string[];
  /** The ionic (Method A) total: dⁿ and what each ligand gives; the same as `electrons` unless the oxidation state was set by hand. */
  ionicTotal: number;
  /** The values worked out from the drawing, where something was set by hand in their place. */
  autoCharge: number;
  autoOxidation: number;
  /** The count expected, why, and the automatic one (see expectedCount). */
  expected: { value: number; auto: number; reason: string; set: boolean };
  /** What was set by hand (Atom.ecount). */
  settings: ElectronCountSettings;
}

/** A ligand type as letters and digits (L2X), from its L, X and Z (and metal–metal bonds). */
export function typeCode(l: number, x: number, z: number, mm = 0): string {
  if (mm) return 'M–M';
  const part = (k: string, n: number) => (n ? k + (n > 1 ? n : '') : '');
  return part('L', l) + part('X', x) + part('Z', z) || '—';
}

export { parseType, typeKey };

/** A type code as shown, with real subscripts (L₂X). */
export const typeText = (code: string) => code.replace(/\d/g, (d) => SUB[d]);

/** The types offered for a ligand (Green's classes: one site or a chelate, π ligands up to η⁶). */
export const LIGAND_TYPES = ['L', 'X', 'Z', 'X2', 'X3', 'LX', 'L2', 'L2X', 'LX2', 'L3', 'L2X2'];

/**
 * A metal's valence electrons: its group number, less the ten of the filled d shell for a p-block
 * metal (groups 13 to 18), so three for aluminum and four for tin (IUPAC Red Book 2005, IR-3.5:
 * the groups numbered 1 to 18; Greenwood & Earnshaw, 2nd ed., 1997, ch. 7 and 10: ns²np¹ and ns²np²).
 */
const metalElectrons = (group: number): number => (group > 12 ? group - 10 : group);

/**
 * The electron count expected for a metal: 18 (the 18-electron rule), or 16 for a d⁸ metal of
 * groups 9 to 11 with four ligand sites, which is square planar: Miessler, Fischer and Tarr,
 * Inorganic Chemistry, 5th ed., section 13.3.3, pp. 485–486 (sixteen-electron square-planar
 * complexes are most common for d⁸ Ni²⁺, Pd²⁺, Pt²⁺, Rh⁺ and Ir⁺), and section 10.6, p. 396
 * ("The d⁸ ions Au(III), Pt(II), Pd(II), Rh(I), and Ir(I) often form square-planar" complexes),
 * which adds gold(III) of group 11. Eight for a main-group metal, which many adducts go past. The sites are the ligand bond
 * number l + x + z (section 13.7, p. 522: often the coordination number). A rule of thumb only:
 * the value can be set by hand.
 */
export function expectedCount(c: { group: number; dn: number; l: number; x: number; z: number }): { value: number; reason: string } {
  // (a main-group metal has no d electrons in its valence shell: eight, not eighteen)
  if (c.group < 3 || c.group > 12) return { value: 8, reason: 'octet rule' };
  if (c.dn === 8 && c.group >= 9 && c.group <= 11 && c.l + c.x + c.z === 4) return { value: 16, reason: 'usual for square planar d⁸' };
  return { value: 18, reason: '18-electron rule' };
}

/** Ligand labels whose class is not simply one L or one X: π ligands and chelates written as labels. */
// (no prototype: a label such as "constructor" or "toString" isn't one of these)
const LABEL_CLASS: Record<string, { l: number; x: number; hapto?: number }> = Object.assign(Object.create(null) as Record<string, { l: number; x: number; hapto?: number }>, {
  Cp: { l: 2, x: 1, hapto: 5 }, C5H5: { l: 2, x: 1, hapto: 5 }, 'Cp*': { l: 2, x: 1, hapto: 5 }, C5Me5: { l: 2, x: 1, hapto: 5 },
  Ind: { l: 2, x: 1, hapto: 5 }, C9H7: { l: 2, x: 1, hapto: 5 },
  COD: { l: 2, x: 0 }, cod: { l: 2, x: 0 }, NBD: { l: 2, x: 0 }, nbd: { l: 2, x: 0 },
  C6H6: { l: 3, x: 0, hapto: 6 }, 'p-cymene': { l: 3, x: 0, hapto: 6 }, C6Me6: { l: 3, x: 0, hapto: 6 }, 'η6-benzene': { l: 3, x: 0, hapto: 6 }, 'η6-toluene': { l: 3, x: 0, hapto: 6 }, 'η6-mesitylene': { l: 3, x: 0, hapto: 6 }, 'η6-hexamethylbenzene': { l: 3, x: 0, hapto: 6 },
  dppm: { l: 2, x: 0 }, dppe: { l: 2, x: 0 }, dppp: { l: 2, x: 0 }, dppb: { l: 2, x: 0 }, dppf: { l: 2, x: 0 },
  BINAP: { l: 2, x: 0 }, binap: { l: 2, x: 0 }, Xantphos: { l: 2, x: 0 }, bpy: { l: 2, x: 0 }, bipy: { l: 2, x: 0 }, phen: { l: 2, x: 0 },
  tmeda: { l: 2, x: 0 }, TMEDA: { l: 2, x: 0 }, en: { l: 2, x: 0 }, DME: { l: 2, x: 0 }, dme: { l: 2, x: 0 },
  IO3: { l: 0, x: 1 }, ClO3: { l: 0, x: 1 }, BrO3: { l: 0, x: 1 },
  acac: { l: 1, x: 1 }, hfac: { l: 1, x: 1 },
  // ethylenediamine written out: both its nitrogens, as en
  NH2CH2CH2NH2: { l: 2, x: 0 }, H2NCH2CH2NH2: { l: 2, x: 0 },
  // water (L); borohydride bonded by one hydrogen, κ¹-BH₄, and nitrate by one O, κ¹-NO₃, are one X
  // each in Green's covalent bond classification (J. Organomet. Chem. 1995, 500, 127)
  H2O: { l: 1, x: 0 }, BH4: { l: 0, x: 1 }, NO3: { l: 0, x: 1 },
  // a nitrosyl is LX, three electrons, bonded straight as most are; a bent one gives one, X (ibid.; Miessler, Fischer
  // and Tarr, 5th ed., Table 13.1)
  NO: { l: 1, x: 1 },
  // (one typed with its bond written: N≡O is the linear nitrosyl NO is read as, N=O the bent one, below)
  'N≡O': { l: 1, x: 1 },
  // acetonitrile written from its N, an L ligand as NCMe and MeCN are (ibid.)
  NCCH3: { l: 1, x: 0 },
});

/** A group with no charge and no donor of its own, as it is written on a ring: Me, tBu, CF3, CO2Me; in brackets or not. */
const PLAIN_GROUP = /^(?:Me|Et|(?:[nist]-?)?(?:Pr|Bu)|Ph|Bn|Cy|CH3|C2H5|CF3|CHO|COMe|COCH3|CO2(?:Me|Et|CH3)|CN|OMe|OCH3|NMe2|SiMe3|TMS|F|Cl|Br|I|D)$/;
/** The same for a cyclopentadienyl, whose phosphine or alcohol the metal's other ligands leave free: C5H4PPh2. */
const RING_GROUP = /^(?:P(?:Ph|Cy|iPr|tBu)2|CH2OH|CH2NMe2|CO2H|COOH)$/;
/** What is written after a ring's C and H as one group, or as `n` of one group ((SiMe3)2, tBu3): that group. */
const oneGroup = (rest: string, n: number): string => {
  const text = n > 1 ? (rest.endsWith(String(n)) ? rest.slice(0, -1) : '') : rest.replace(/^-(?:[2-4]-)?/, '');
  return /^\([^()]+\)$/.test(text) ? text.slice(1, -1) : n > 1 && /\d$/.test(text) ? '' : text;
};
/**
 * A ring written as a formula with its groups: a cyclopentadienyl, C5Me4H, C5(CH3)5, C5H4Me or C5H3(SiMe3)2, an η⁵ ring,
 * L₂X, as Cp is; or a pyridine, NC5H5, C5H5N or NC5H4Me, one L as py is (Green, J. Organomet. Chem. 1995, 500, 127).
 * Only with groups known to change neither: not a picolinate, NC5H4CO2, a phenylpyridine's carbanion or a pyridyl.
 */
function formulaRing(label: string): { l: number; x: number; hapto?: number } | undefined {
  if (label.length > 24) return undefined;
  const cp = { l: 2, x: 1, hapto: 5 }, py = { l: 1, x: 0 };
  if (/^C5(?:Ph5|D5|\((?:CH3|Me|Ph)\)5|HMe4|Me4H|\((?:CH3|Me)\)4H|H\((?:CH3|Me)\)4)$/.test(label)) return cp;
  if (/^(?:C5H5N|NC5[HD]5|C5D5N|NC5(?:Me5|Me4H|HMe4|\((?:CH3|Me)\)5)|C5Me5N)$/.test(label)) return py;
  const front = /^(?:[2-4]-)?([A-Za-z\d-]{1,8})C5H4(N?)$/.exec(label);
  if (front) return PLAIN_GROUP.test(front[1]) ? (front[2] ? py : cp) : undefined;
  const m = /^(N?)C5(H[234]|Me4)(.+)$/.exec(label);
  if (!m) return undefined;
  const group = oneGroup(m[3], m[2] === 'H3' ? 2 : m[2] === 'H2' ? 3 : 1);
  if (!PLAIN_GROUP.test(group) && !(!m[1] && RING_GROUP.test(group))) return undefined;
  return m[1] ? py : cp;
}
/**
 * Dianions bonded by two atoms that no list has a structure for, each two X as oxalate is: malonate, 1,1-cyclobutanedicarboxylate
 * (carboplatin's) and maleonitriledithiolate, by their usual abbreviations, those of the last two in capitals too, and malonate by its name (ChEBI 15792, malonate(2−);
 * ChEBI 31355, carboplatin; [Ni(mnt)2]− is Ni(III): Acta Crystallogr. 2011, E67, doi 10.1107/S1600536811042103).
 */
const DIANION_NAMES: ReadonlySet<string> = new Set(['mal', 'cbdca', 'mnt', 'CBDCA', 'MNT', 'malonate', 'malonato', 'Malonate', 'Malonato']);
/** A chelate of two phosphorus atoms, or of a phosphorus or nitrogen and a phosphorus, nitrogen or sulfur two or more CH2 apart, written out, PiPr2CH2PiPr2, P(tBu)2CH2CH2NMe2 or PPh2CH2CH2SMe: both donors, as dppm. */
const CHELATE_WRITTEN = /^(?:P(?:Ph|Cy|Me|Et|Bn|[int](?:Pr|Bu)|\([int](?:Pr|Bu)\))2(?:(?:CH2){1,6}|C2H4|C3H6|C4H8|\(CH2\)[1-6])P(?:Ph|Cy|Me|Et|Bn|[int](?:Pr|Bu)|\([int](?:Pr|Bu)\))2|(?:[PN](?:Ph|Cy|Me|Et|Bn|[int](?:Pr|Bu)|\([int](?:Pr|Bu)\))2|H2N)(?:(?:CH2){2,3}|C2H4|C3H6|\(CH2\)[23])(?:[PN](?:Ph|Cy|Me|Et|Bn|[int](?:Pr|Bu)|\([int](?:Pr|Bu)\))2|NH2|S(?:Me|Et|Ph|[int](?:Pr|Bu)|\([int](?:Pr|Bu)\))))$/;
/** The class of a ligand known by its name or formula. */
const namedClass = (label: string): { l: number; x: number; hapto?: number } | undefined => LABEL_CLASS[label] ?? (CHELATE_WRITTEN.test(label) ? { l: 2, x: 0 } : undefined) ?? (DIANION_NAMES.has(label) ? { l: 0, x: 2 } : formulaRing(label));

/** The atoms bonded to `id` (through ordinary bonds and through a ring's middle). */
function neighbours(doc: Doc, id: number): number[] {
  const out: number[] = [];
  for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; out.push(b.a1 === id ? b.a2 : b.a1); }
  const a = doc.atoms.get(id);
  for (const m of [...(a?.multi ?? []), ...(doc.centresOf.get(id) ?? [])]) out.push(m);
  return out;
}

/** Subscript digits (and n) for the classification and the names. */
const SUB: Record<string, string> = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
const SUP: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻' };
const sub = (n: number) => String(n).replace(/\d/g, (d) => SUB[d]);
export const sup = (s: string | number) => String(s).replace(/[\d+\-−]/g, (d) => SUP[d]);

/**
 * Oxidation states written as Roman numerals, as in Pd(II); 0 as 0, negative ones with a minus. Past
 * 100 in digits, and nothing for what is no number (a damaged file's charge can be any number: counted out in
 * X's, a trillion never ends).
 */
export function roman(n: number): string {
  if (n === 0) return '0';
  if (!Number.isFinite(n)) return '';
  // (numerals only for a number an oxidation state could be; a larger one in digits)
  if (!(Math.abs(n) <= 100)) return signed(n);
  const sign = n < 0 ? '−' : '';
  let v = Math.abs(n), out = '';
  for (const [k, r] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) while (v >= k) { out += r; v -= k; } // bounded: n ≤ 100 (checked above)
  return sign + out;
}

/** The most ligands a metal's label is read for (coordination numbers above 12 are rare; 24 leaves room for bridging counts). */
const MAX_LABEL_LIGANDS = 24;

/** The metal and the ligands before a sulfonate, carboxylate or aryloxide of its label: PdCl2, Pd(PPh3)2Cl, CuOH. */
const BEFORE_ANION = /^[A-Z][a-z]?(?:(?:\([A-Za-z\d-]{1,12}\)|OH|Cl|Br|I|F)\d?){0,6}/;
/** An organic group, bare or in brackets, to the end of its label, the next brackets or the SO3 it is on. */
const ORGANIC = /(?:CF3|CH3|C2H5|C3H7|Me|Et|Ph|Tol|(?:[234omp]-)?(?:Me|CH3|MeO|NO2|Cl|Br|F)?C6H4(?:Me|CH3|OMe|NO2|Cl|Br|F)?|C6[HF]5|C4F9|(?:[nit]-?)?(?:Pr|Bu)|Bn|Cy|Mes)(?=$|[([)]|SO3)/y;
/** The group of an alkoxide or siloxide written after a dioxo metal's third O, VO3SiMe3, to the same ends: any of those, and more. */
const ON_OXYGEN = /(?:CH2(?:CF3|CH3|Ph)|Si(?:Me|Et|Ph)3|s-?Bu)(?=$|[([)])/y;
/**
 * A metal's label with a sulfonate, carboxylate or aryloxide written out, AgMeSO3, PdCl2SO3Ph, CuOCOCF3 or PdOC6H4Me, as
 * one −1 ligand in brackets, (MeSO3), (OCOCF3) or (OC6H4Me), as the label reader joins it (labels.ts, metalAnions); and a sulfite before
 * other ligands, PdSO3(PPh3)2, in brackets.
 */
function organicAnions(label: string, ext: number): string {
  const start = BEFORE_ANION.exec(label)?.[0].length;
  // (nor one at the end of a chain on the metal, Cu(CH2)3SO3Me: the chain's own)
  if (!start || /\(CH2\)\d{1,2}$/.test(label.slice(0, start))) return label;
  /** Where an organic group from `at` ends, with its brackets; -1 for none. */
  const organic = (at: number, group = ORGANIC): number => {
    const open = label[at] === '(' ? 1 : 0;
    group.lastIndex = at + open;
    const m = group.exec(label), end = m ? at + open + m[0].length : -1;
    return end < 0 || !open ? end : label[end] === ')' && !/\d/.test(label[end + 1] ?? '') ? end + 1 : -1;
  };
  const ends = (at: number): boolean => at > 0 && (at === label.length || /[([]/.test(label[at]));
  // (named as it is typed, without brackets of its own, so a trifluoroacetate beside an acetate is a ligand of its own)
  const as = (end: number) => `${label.slice(0, start)}(${label.slice(start, end).replace(/[()]/g, '')})${label.slice(end)}`;
  const first = organic(start);
  if (first > 0 && label.startsWith('SO3', first) && ends(first + 3)) return as(first + 3);
  if (/^(?:SO3|O3S|OCO)/.test(label.slice(start))) {
    const end = organic(start + 3);
    if (ends(end)) return as(end);
  }
  // (diketonates after a bare oxo, VOacac2: VO(acac)2)
  const diketonates = /^([A-Z][a-z]?)O(acac|hfac|tfac|dbm)([2-4]?)(?=$|[([])/.exec(label);
  if (diketonates && (OXO_METALS.has(diketonates[1]) || diketonates[1] === 'Hf')) return `${diketonates[1]}(O)(${diketonates[2]})${diketonates[3]}${label.slice(diketonates[0].length)}`;
  // (an alkoxide of a dioxovanadium(V), niobium(V) or tantalum(V), VO3Me on its own, as the label reader reads it: not a methyl on a trioxide, as in ReO3Me)
  const three = !ext ? /^(V|Nb|Ta)O3/.exec(label) : null, group = three ? Math.max(organic(three[0].length), organic(three[0].length, ON_OXYGEN), silylEnd(label, three[0].length)) : -1;
  if (three && ends(group)) return `${three[1]}O2(O${label.slice(three[0].length, group)})${label.slice(group)}`;
  let aryl = label[start] === 'O' && /C6H4/.test(label.slice(start + 1, start + 12)) ? organic(start + 1) : -1;
  // (with a sulfonate on the ring, PdOC6H4SO3Me)
  if (aryl > 0 && label.startsWith('SO3', aryl)) aryl = organic(aryl + 3);
  if (ends(aryl)) return as(aryl);
  return label.replace(/^([A-Z][a-z]?)SO3(?=\()/, '$1(SO3)');
}

/**
 * A metal's label with its lowered digits typed plainly, K₂[PtCl₄] as K2[PtCl4], and so its charge where a square bracket
 * stands before it, [Fe(CN)₆]⁴⁻ as [Fe(CN)6]4−. With no bracket the charge is given apart (PtCl₄²⁻ and PtCl₄2− are PtCl4 and
 * −2), as plain digits would run the count and the charge together. Other raised digits (¹³CO, η⁵) stay.
 */
function plainLabel(label: string): { text: string; charge?: number } {
  let t = numberFirst(chargeAsUsual(label.trim()));
  // (only the sign raised, after a charge digit on the line, Fe3⁺ and PdCl42⁻: as Fe3+ and PdCl42− are read)
  if (/\d[⁺⁻]$/.test(t) && (!raisedCharge(t) || /[₀-₉\s]\d[⁺⁻]$/.test(t))) t = plainSigns(t);
  if (!/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/.test(t)) return { text: t };
  const digits = (s: string) => s.replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050)).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (d) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d))).replace(/⁺/g, '+').replace(/⁻/g, '−');
  const lowered = (s: string) => s.replace(/[₀-₉]/g, digits);
  // (after a lowered count, a plain digit is the charge's: PtCl₄2− and PtCl₄2⁻)
  const end = /(?<count>[₀-₉])\d?[+\-−⁺⁻]{1,8}$/.exec(t) ?? /[⁰¹²³⁴⁵⁶⁷⁸⁹]?[⁺⁻]{1,8}$|[⁰¹²³⁴⁵⁶⁷⁸⁹][+\-−]$/.exec(t);
  // (a raised sign after plain digits is that of plain text, Fe(CO)12⁻ and (PPh3)2Pd2⁺ as Fe(CO)12− and (PPh3)2Pd2+: which digit is the charge's is told there)
  if (/\d[⁺⁻]$/.test(t) && !end?.groups?.count) return { text: lowered(t.slice(0, -1)).replace(/\][⁰¹²³⁴⁵⁶⁷⁸⁹]?[⁺⁻]{1,8}/g, digits) + digits(t.slice(-1)) };
  const at = end ? end.index + (end.groups?.count ? 1 : 0) : t.length, body = lowered(t.slice(0, at)), typed = digits(t.slice(at));
  if (!typed || body.includes(']')) return { text: body.replace(/\][⁰¹²³⁴⁵⁶⁷⁸⁹]?[⁺⁻]{1,8}/g, digits) + typed };
  const size = /^\d/.test(typed) ? Number(typed[0]) : typed.length;
  return { text: body, charge: typed.endsWith('+') ? size : -size };
}

/** Whether the rest of a metal's label has the anion of an acid with its group, SO3Me, MeSO3, OCOPh or O2PPh2, outside brackets; the bare anion alone, PdbpySO4, is a ligand. */
const acidWritten = (rest: string): boolean => {
  const bare = rest.replace(/\([^()]*\)/g, '()');
  return !/^(?:SO[234]|CO3|PO4)$/.test(bare) && /SO[234](?!\d)|O[23]S(?![a-z])|CO[23]|O2C(?![a-z])|OCO(?![a-z])|PO[234](?!\d)|O[23]P(?![a-z])/.test(bare);
};

/**
 * A metal's label with what the label reader finds in it by name in brackets: a peroxide before its metal after it, (O2)Pt(PPh3)2
 * and [(O2)Co(CN)5]3− as Pt(O2)(PPh3)2 and [Co(O2)(CN)5]3−, and a porphyrin or a triphenylphosphine oxide, VOTPP and PdCl2TPPO.
 * Null where another ligand's name begins or ends so, ZnTTPP or ZnTPPS4, which no list has.
 */
function bareGroups(label: string): string | null {
  const moved = peroxideAfter(label);
  // (not in brackets of its own already, nor the end of a longer name, TTPP)
  if (!/TPP|OEP/.test(moved) || !/^[[({]*(?:[A-Z][a-z]?|\d)/.test(moved)) return moved;
  // (each name is weighed with all that is before it: no complex's label is this long)
  if (moved.length > 400) return null;
  // (after its ligands, (PPh3)2ClFeTTPP, or beside a cation only the names no list has are looked for; and one halide, hydride or group before it is the metal's, ClFeTPP)
  const ahead = /^(?:Cl|Br|I|F|H|Me|Et|Ph)(?=[A-Z][a-z]?(?:TPP|OEP)(?!O))/.test(moved) || leadingMetal(moved.replace(/^[[(]+/, '')) !== null;
  let other = false;
  const named = moved.replace(/TPPTS|TPPO|TPP|OEP/g, (name, at: number) => {
    const before = moved.slice(0, at), open = before.split('(').length > before.split(')').length, read = open ? null : porphyrinAt(before, moved.slice(at));
    // (a carboxylate or hydroperoxide after the O2 is no part of the name: (CO)RuTPPO2CMe)
    other ||= read === '' && (ahead || /T$/.test(before) || !/^TPPO2[CH]/.test(moved.slice(at)));
    return read ? `(${read})${name.slice(read.length)}` : name;
  });
  return other ? null : ahead ? named : moved;
}

/** An acid of a metal halide, HAuCl4 or H2PtCl6, with its anion in brackets, as the label is read; any other label as it is. */
function acidInBrackets(label: string): string {
  const acid = /^(?:(H)(Au(?:Cl|Br)4|(?:Nb|Ta)F6)|(H2)(PtCl[46]|PdCl4|IrCl6|(?:Ti|Zr|Hf|Sn)F6))$/.exec(label.replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050)));
  return acid ? `${acid[1] ?? acid[3]}[${acid[2] ?? acid[4]}]` : label;
}

/** Halides, a hydride or alkyls and aryls written before a metal, ClFe(TPP), ClBrPd(PPh3)2, HRh(CO)(PPh3)3 or PhPd(PPh3)2Br, and the rest, which is the same complex with them after it. */
function groupsFirst(label: string): [string, string] | null {
  const m = /^((?:(?:Cl|Br|I|F|H|Me|Et|Ph|Bn|Mes)\d?|\((?:Cl|Br|I|F|H|Me|Et|Ph|Bn|Mes)\)\d?){1,6})([A-Z][a-z]?\(.+)$/.exec(label)
    // (one halide or hydride, whatever comes after the metal, ClAuPPh3 or HPtMe(PCy3)2)
    ?? /^(Cl|Br|I|F|H)([A-Z][a-z]?(?![a-z]).+)$/.exec(label);
  // (an acid's hydrogen is no hydride: HMnO4, HFeCl4; dichloroalane HAlCl2 and trichlorostannane HSnCl3 have one)
  if (!/^H(?:(?:Al|Ga|In)(?=[A-Z][a-z]?2)|(?:Ge|Sn|Ti|Zr|Hf)(?=[A-Z][a-z]?3))(?:F|Cl|Br|I)[23]$/.test(label) && /^H[A-Z][a-z]?(?:(?:O|F|Cl|Br|I)[2-6])+(?:\d?[+\-−⁻])?$/.test(label)) return null;
  // (a phosphine at the end with its groups in brackets, ClAuP(tBu)3 or ClAuP(tBu)2Me, is one ligand)
  const phosphine = m && /^([A-Z][a-z]?)(P((?:\((?:Me|Et|Ph|Cy|[int]-?(?:Pr|Bu))\)[23]?|(?:Me|Et|Ph|Cy|[int]-?(?:Pr|Bu))[23]?){1,3}))$/.exec(m[2]);
  const whole = !!phosphine && phosphine[3].includes('(') && (phosphine[3].match(/[A-Z][a-z]?\)?[23]?/g) ?? []).reduce((t, x) => t + (Number(/[23]$/.exec(x)?.[0]) || 1), 0) === 3;
  return m && leadingMetal(m[2]) !== null ? [m[1], whole ? `${phosphine[1]}(${phosphine[2]})` : m[2]] : null;
}

/** A group with one bond as it is written before a transition metal; its name after the metal is worked out from it (oneGroupFirst). */
const GROUP_BEFORE = /^(HC≡C|(?:Ph|Me|Et|tBu|TMS|TIPS|TES|Me3Si)C≡C|CH2=CH|H2C=CH|(?:Ph|Me|Et|tBu|CF3|CH3)CO2|(?:Me|Et|iPr|tBu|Ph|H|Ac|Piv|Bz|Tf|Ms|Ts)O|(?:Me|Et|tBu|Ph)S|(?:Me|Et|Ph)2N|N3|NC|Ac|Bz|Me|Et|Ph|Bn|Mes)([A-Z][a-z]?)(?![a-z\d])/;

/** A transition metal's label with one group written before it, HC≡CAuPPh3, MeOPd(PPh3)2Cl or AcOPdCl(PPh3)2, with that group in brackets after the metal; any other label as it is. */
function oneGroupFirst(label: string): string {
  const m = GROUP_BEFORE.exec(label), column = m && (groupNumber(elementNumber(m[2]) ?? 0) ?? 0);
  if (!m || !column || column < 3 || column > 12 || NICKNAMES[label] || groupsFirst(label)) return label;
  const g = m[1], end = (tail: string) => g.slice(0, -tail.length);
  const after = g.endsWith('≡C') ? `C≡C${g === 'Me3SiC≡C' ? 'SiMe3' : end('C≡C')}` : g.endsWith('=CH') ? 'CH=CH2' : g.endsWith('CO2') ? `O2C${end('CO2')}` : g.endsWith('O') ? `O${end('O')}` : g.endsWith('S') ? `S${end('S')}` : g.endsWith('2N') ? `N${end('N')}` : g === 'NC' ? 'CN' : g;
  return `${m[2]}(${after})${label.slice(g.length + m[2].length)}`;
}

/** How many double bonds a label's structure has between a metal and a carbon, its alkylidenes'. */
function carbonDoubles(label: string): number {
  const g = labelGraph(label, 0);
  return g?.bonds.filter((b) => b.order === 2 && [[b.a, b.b], [b.b, b.a]].some(([m, c]) => isMetal(g.atoms[m].z) && g.atoms[c].z === 6)).length ?? 0;
}
/** A CHR in brackets and the group after it that ends the label, (CHPh)Br, which the label reader may have on that carbon. */
const CHR_LAST = /\(CH(Ph|Me|CH3|Et|C6H5|Cy|Bn|Mes|tBu|SiMe3)\)(Cl|Br|I|F|Me|CH3|Ph|Et|OMe|OCH3|OEt|OPh|OH|CF3)$/;
/** A label whose CHR has the group after it, CpFe(CO)2(CHPh)Br where the iron has no room for a double bond, with the two as one alkyl, (CH(Ph)Br), as the saved structure has them. */
function joinedAlkyl(label: string | null): string | null {
  const last = label && CHR_LAST.exec(label), g = last ? labelGraph(label, 0) : null;
  if (!last || !g || carbonDoubles(label)) return label;
  // (from its metal, Cp(CO)2Fe(CHMe)Br as Fe(Cp)(CO)2: brackets in brackets are read after it only)
  const own = `${last[1]})${last[2]}`, spelled = metalFormula(label);
  return `${(spelled.endsWith(`(CH${own}`) ? spelled : label).slice(0, -own.length - 3)}(CH(${own})`;
}

/**
 * Formula-style metal labels with their ligands written in (PdCl2, Pd(PPh3)4, RhCl(PPh3)3): the
 * metal and its ligands, or null when the label isn't one metal followed by ligands. (A charge typed at
 * its end, PdCl3−, is the metal's charge, not a ligand: countElectrons.) `ext` is what its bonds in the drawing come to,
 * `q` the charge beside it.
 */
function metalLabelParts(label: string, charged = false, ext = 0, q = 0): LabelParts | null {
  // (the amine of a complex ion that ends with it, K[PtCl3PhNH2], by the ion's charge, as for its structure)
  if (!NICKNAMES[label]) label = amineInIon(label) ?? label;
  // (a chain written from its far end, Ph(CHMe)2PtCl: its metal with the rest, and the chain as one alkyl)
  const from = startsWithChain(label) ? /^([^()[\]]+\([^()]+\)\d+)([A-Z].*)$/.exec(label) : null;
  if (from) {
    const parts = metalLabelParts(from[2], charged, ext, q);
    return parts && { ...parts, ligands: [from[1], ...parts.ligands], orders: [1, ...parts.orders], besideS: [] };
  }
  if (startsWithChain(label)) return null;
  // (an ammonium salt with its cation last, CrO4(NH4)2: as (NH4)2CrO4, not two ligands)
  if (!charged && !ext && !q && /(?:[A-Za-z\d]NH4|\(NH4\)[2-4]?)$/.test(label)) { const salt = alkaliSaltParts(label); if (salt) return salt; }
  // (halides that the metal has no place for, Co(NH3)5Cl3, as the structure is saved)
  const spheres = charged || ext || q ? null : outerSphere(label);
  if (spheres && spheres !== 'ambiguous') {
    const parts = metalLabelParts(spheres.inner, true);
    return parts && { ...parts, counter: [...parts.counter, ...spheres.ions.map((name) => ({ name, minus: SALT_ANIONS.get(name) ?? 1 }))], sealed: true, charge: spheres.charge };
  }
  // (a charge typed raised, or a geometry before the complex, as the label reader reads them)
  const named = joinedAlkyl(bareGroups(oniumOxide(solvateDot(labelAsRead(/^\((?:CHCH=C|(?:(?:Ph|C6H5|Cy|Mes)CH|CH(?:Ph|C6H5|Cy|Mes))\)Cp)/.test(label) ? ylideneBehind(label) : label, false)))));
  if (named === null) return null;
  if (!charged && !q && /^\[[^[\]]{0,76}\((?:CH[A-Z]|[A-Z][A-Za-z\d]*CH\))[^[\]]*\]$/.test(named)) return metalLabelParts(named.slice(1, -1), charged, ext, q);
  label = oneGroupFirst(ext ? named : acidInBrackets(named));
  // (square brackets that hold ligands before a metal, [(OAc)4(H2O)2Rh]2+ or [(Cp)2(CO)4Fe]2+: the count has no
  // rule of its own for them, so they are read as the label without them, (OAc)4(H2O)2Rh2+)
  const ligandsFirst = /^\[(\([^[\]]+)\]([2-8]?[+\-−])$/.exec(plainSigns(label.trim()));
  if (ligandsFirst && leadingMetal(ligandsFirst[1]) === null) label = ligandsFirst[1] + ligandsFirst[2];
  // (CrOH2³⁺, one water by its charge)
  if (/⁺$/.test(label) && !NICKNAMES[label]) label = looseLigands(label);
  const plain = plainLabel(label);
  if (plain.charge !== undefined) {
    const parts = metalLabelParts(plain.text, true, ext, plain.charge);
    return parts && { ...parts, charge: plain.charge };
  }
  // (hydrogen cyanide written from its N)
  label = (NICKNAMES[plain.text] ? plain.text : looseLigands(plain.text)).replace(/\(NCH\)/g, '(HCN)').replace(/\((?:D2|DH)\)/g, '(H2)');
  // (two metals that share their carboxylates, Rh2(OAc)4: one count can't say what each has)
  if (paddlewheelHalves(label)) return null;
  // (a diphosphine written out, PPh2(C2H4)PPh2, is one ligand)
  label = label.replace(/\(PPh2\(C([234])H([468])\)PPh2\)|PPh2\(C([234])H([468])\)PPh2(?=$|[()[\]+\-−\s])/g, (all, a: string | undefined, b: string, c: string, d: string, at: number, text: string) => (!(c && /[CNOPS]/.test(text[at - 1] ?? '')) && Number(b ?? d) === 2 * Number(a ?? c) ? `(dpp${'epb'[Number(a ?? c) - 2]})` : all));
  // (a cation's counterion with no brackets, CpRu(MeCN)3PF6: as [CpRu(MeCN)3]PF6)
  label = !charged && !ext && !q && !NICKNAMES[plain.text] && bracketedSalt(label) || label;
  // (and an alkoxide with a CH2CH2 in it, TiO(C2H4)OMe)
  if (/O\(C2H4\)/.test(label)) label = metalFormula(label);
  // (a CH2CH2 between two other donors, PdCl2NH(C2H4)NH2 or VO(C2H4)OMe, is part of one ligand, not an ethylene: not counted)
  const chain = /(?:[ONS]|[NP](?:H|(?:Me|Et|Ph|Bn|Cy|[inst]?-?(?:Pr|Bu))2))\(C(?:2H4|3H6|4H8|5H10|6H12)\)([ONPS][^()]{1,12}|O\((?:Me|Et|Ph|Bn|[inst]?-?(?:Pr|Bu))\))(?![^()])/.exec(label), before = chain ? label.slice(0, chain.index) : '';
  if (chain && CHAIN_END.test(chain[1].replace(/[()]/g, '')) && before.split('(').length === before.split(')').length) return null;
  // (solvent after a raised dot: read only where the label says what is on the metal, as [Cu(NH3)4]SO4·H2O does
  // and CuSO4·5H2O, with four of its waters on the copper, doesn't)
  const { main, beside } = splitBeside(label);
  if (beside.length) {
    const parts = metalLabelParts(main, charged, ext, q);
    return parts?.sealed ? { ...parts, beside } : null;
  }
  // (the metal last in the brackets, [Cp2Fe]PF6: as Cp2Fe is read, with what stands beside them)
  // (only of ligands known by name: a (η5-C5H5) or an NHC would be one X; and not the H2Y of an EDTA's [H2Y]2−)
  const turned = bracketedComplex(label);
  if (turned && leadingMetal(turned.ion) === null) {
    // (a charge after the brackets, [(OAc)4(H2O)2Rh]2+, is the complex's: the ligands in them are read as they are
    // without them, so a charged one whose ligands fill more places than one metal takes is left unread here too)
    const withCharge = charged || turned.charge !== undefined;
    const last = metalLastParts(turned.ion, withCharge);
    // (and it says the same as the label without its brackets: a metal alone, with no ligands and no charge)
    if (!last && withCharge && tooManyForOne(turned.ion)) return null;
    if (last?.ligands.every((l) => namedLigand(l) || l === 'CO') && last.ligands.some((l) => l !== 'H')) return boxedParts(turned, last);
  }
  // (a phosphine or an amide whose letters spell a metal, [PtBu2Me], [NiPr2], is no complex)
  const inBrackets = label.slice(ONIUM_BEFORE.exec(label)?.[0].length ?? 0);
  if (inBrackets.startsWith('[') && (startsAsGroup(inBrackets) || /^\[Pt-?Bu(?:\d?|2(?:Me|Et|Ph|Cy|H)|(?:Me|Et|Ph|Cy|H)2|Bu3)\]/.test(inBrackets) || !charged && GROUP_IN_BRACKETS.test(inBrackets))) return null;
  // (a complex in its square brackets, with what stands beside it: [Cu(MeCN)4]BF4, K2[PtCl4], [Fe(CO)5])
  const raised = raisedCharge(label), boxed = bracketedComplex(raised && label[raised.at - 1] === ']' ? label.slice(0, raised.at) + raised.charge : label);
  if (!boxed) {
    const salt = alkaliSaltParts(label);
    if (salt) return salt;
  }
  // (a metal after its ligands with its charge set apart, (bpy)3Ru 2+: as (bpy)3Ru2+)
  if (!boxed && !raised && /\s[2-4][+\-−]$/.test(label)) {
    const together = label.replace(/\s{1,3}(?=\d[+\-−]$)/, '');
    if (metalAfterLigands(together)) label = together;
  }
  // (a charge set apart by a space, MoO2(O2)2 2-)
  const apart = boxed ? null : /\s{1,3}([1-8]?)([+\-−])$/.exec(label);
  // (a metal after its ligands with its charge, (bpy)3Ru2+: the metal first, before the charge is taken off)
  const ion = boxed || apart || raised ? null : metalAfterLigands(plainSigns(label));
  // (ligands that hold more places than one metal takes, (OAc)4(H2O)2Rh2+ or (Cp)2(CO)4Fe2+: two metals, which the
  // count can't read. Without this it would drop the ligands and count the metal alone, which is no reading of the label)
  // (the charge may have been taken off the label already (plainLabel) or given beside it: `charged` says so)
  // (the same ligands in square brackets, [(OAc)4(H2O)2Rh]2+, or with the first one's brackets left out,
  // Cp2(CO)4Fe²⁺: the brackets hold no metal of their own, so they are read as the label without them is)
  if (/^[([]/.test(label) || /^[A-Z][a-z]?\*?\d\(/.test(label)) {
    const box = /^\[(\(.+)\]([2-8]?[+\-−])$/.exec(plainSigns(label.trim()));
    // (only where the metal ends the complex are the groups before it all its ligands: with something after it,
    // [(PPh3)2PdCl]+ or [(NH3)4PtCl2]2+, the label says which metal holds what, and the count reads it below)
    const last = /([A-Z][a-z]?)\*?\d*$/.exec(trimEndChars(box ? box[1] : plainSigns(label), ')]0123456789+-\u2212 \t'));
    const metalLast = !!last && isMetal(elementNumber(last[1]) ?? 0);
    // (the charge may sit on the atom instead of in the text, so the ligands are weighed as tooManyForOne weighs them)
    const inner = box ? box[1] + box[2] : bracketedComplex(label)?.ion ?? plainSigns(label);
    if (metalLast && tooManyForOne(inner) && leadingMetal(label) === null && (charged || box || /[+\-−]$/.test(plainSigns(label)))) return null;
  }
  // (the same complex in square brackets, [(OAc)4(H2O)2Rh]2+, or written without the brackets round its first
  // ligand, Cp2(CO)4Fe²⁺: the ligands before the metal are the same, so they are not one metal's either)

  const chargeOf = (signs: string) => (Number(/^\d/.exec(signs)?.[0]) || signs.length) * (signs.endsWith('+') ? 1 : -1);
  if (boxed) { label = boxed.ion; q = boxed.charge ?? q; }
  else if (apart) {
    q = chargeOf(apart[1] + apart[2]);
    label = label.slice(0, apart.index);
    charged = true;
  } else if (ion) {
    label = metalFormula(plainSigns(label)).slice(0, -ion.signs.length);
    charged = true;
  } else if (raised || /[+\-−]$/.test(label = plainSigns(label))) {
    // (Pd(PPh3)22+ is two phosphines and 2+; of two digits that can't be told apart, Fe(CO)12−, neither is read)
    if (!raised && /\D\d{2,}[+\-−]$/.test(label) && chargeDigitAt(label) === undefined) return null;
    const at = raised?.at ?? tokenize(label).at(-1)?.chargeAt;
    q = chargeOf(raised?.charge ?? label.slice(at));
    label = label.slice(0, at);
    charged = true;
  }
  // (a pyridine is named as the label has it, NC5H5, though the reading writes it (py))
  const pyridine = /\((NC5H5|C5H5N)\)/.exec(label), typed = typedNames(label);
  // (an amine or phosphine written after its ring, (4-MeC6H4NH2) or (4-Me-C6H4-PPh2), gives its pair as (NH2C6H4-4-Me) does)
  if (/C6H4[-‐‑–]?(?:PPh2|NH2|NMe2)\)/.test(label)) label = arylPlaces(label, true);
  if (!NICKNAMES[label]) label = chargedMetalFormula(wholeComplex(label) ?? label, q);
  if (pyridine && !NICKNAMES[label]) label = label.replace(/\(py\)/g, pyridine[0]);
  const first = groupsFirst(label);
  // (each in brackets: the Me3 of Me3Pt(C2H4)I is not on the I it comes after)
  // (before a ligand with no brackets, the I of IPr would be an iodide's beside it: ClAuIPr is Au(Cl)IPr)
  if (first && !first[1].includes('(')) label = first[1].replace(/^[A-Z][a-z]?/, (m) => `${m}(${first[0]})`);
  else if (first) label = first[1] + first[0].replace(/\(?([A-Z][a-z]*)\)?/g, '($1)');
  // (a benzyl or another CH2 group with its CH2 alone in brackets, Pd(CH2)Ph; a Cp with methyls after it, PtCpMe3; and a sulfur dioxide after ligands in brackets, Fe(CO)4SO2: as the label is read)
  label = label.replace(/^([A-Z][a-z]?)\(CH2\)(?=(?:Me|Et|Ph|C6H5|CF3|OMe|OEt|NMe2|SiMe3|tBu)$)/, '$1CH2').replace(/^([A-Z][a-z]?)(Cp\*?)(?=(?:Me|Et|Ph|Bn)(?![a-z]))/, '$1($2)').replace(/(\)\d?)SO2$/, '$1(SO2)');
  // (methoxide or ethoxide written from its far end, Ti(CH3CH2O)4)
  // (before the metal, (C2H5O)4Ti, too)
  const alkoxides = /^(\((?:CH3|CH3CH2|C2H5|Me|Et|Ph|Bn|Cy|[in]?-?Pr|[inst]?-?Bu)O\)\d?)([A-Z][a-z]?)$/.exec(label);
  if (alkoxides && isMetal(elementNumber(alkoxides[2]) ?? 0)) label = metalFormula(alkoxides[2] + alkoxides[1]);
  label = label.replace(/\((CH3|CH3CH2|C2H5)O\)/g, (_, r: string) => (r === 'CH3' ? '(OMe)' : '(OEt)'));
  // (a Cp before the metal, with ligands in brackets after it, CpCo(CNMe)2, or none, Cp2TiOMe2: the metal's first ligand)
  label = label.replace(/^(Cp\*?\d?)([A-Z][a-z]?)(?![a-z])/, (t, cp: string, sym: string) => (isMetal(elementNumber(sym) ?? 0) ? `${sym}(${cp.replace(/\d$/, '')})${/\d$/.exec(cp)?.[0] ?? ''}` : t));
  // (alkoxides, thiolates and hydroxides counted without brackets, PdOMe2, or the ether they spell, as the label itself is read)
  label = countedInBrackets(organicAnions(label, ext), ext, q);
  // L and Ln written before the metal ("LnPd", "L2Pd", "(L)nPd") aren't counted
  const bare = label.trim().replace(/^(?:\(L\)|L)[nₙ\d₀-₉_]*\s*(?=[A-Z])/, '');
  // (a metal of one letter before a ligand in small letters, or its oxo before one, Vacac3 and VOacac2: no Va, no Oacac; but Ybpy3 is ytterbium's)
  const small = /^(V|W|Y(?!bpy)|U)(O2?)?(?=(?:acac|bpy|bipy|phen|salen|salophen|en\d)(?![a-z]))(.+)$/.exec(bare) ?? /^([A-Z][a-z])(O2?)(?=(?:acac|bpy|bipy|phen|salen|salophen)(?![a-z]))(.+)$/.exec(bare);
  // (not before the anion of an acid written out, as below: Vacac2MeSO3)
  if (small && acidWritten(small[3].replace(/^[a-z]+\d*/, ''))) return null;
  const m = small ? [bare, small[1], `${small[2] ? `(O)${small[2].slice(1)}` : ''}${small[3].replace(/^[a-z]+/, '($&)')}`] : /^([A-Z][a-z]?)(.*)$/.exec(bare);
  if (!m) return null;
  const z = elementNumber(m[1]);
  if (z === undefined) return null;
  const ligands: string[] = [];
  /** How many bonds to the metal each ligand makes (2 for a methylidene, CH₂; otherwise 1). */
  const orders: number[] = [];
  const besideS: LabelParts['besideS'] = [];
  /** How many S, Se or Te the ligand just read was, written without brackets; 0 for any other. */
  let sulfurs = 0;
  const re = /\(((?:[^()]|\((?:[^()]|\([^()]{1,20}\)){1,40}\))+)\)(\d*)|([A-Z][a-z]?)(\d*)/y;
  let rest = m[2];
  while (rest.length) {
    re.lastIndex = 0;
    // (a ligand named in small letters after one in brackets, the py of Pd(OMe)2py)
    // (or straight after the metal, Pdbpy; but Copy, Been, Times and Repin are words)
    const small = /^[a-z]/.test(rest) && (ligands.length || !/^(?:py|en|mes|pin|ppy)$/.test(rest)) ? knownGroupAt(rest) : null;
    // (not before the anion of an acid written out, PdenSO3Me, PdbpyMeSO3 or PdacacOCOPh, whose atoms would be counted one by one)
    if (small && acidWritten(rest.slice(small.length))) return null;
    if (small) rest = `(${small})${rest.slice(small.length)}`;
    const t = re.exec(rest);
    if (!t) return null;
    let name = t[1] ?? t[3];
    let n = Number(t[2] || t[4] || 1);
    let used = t[0].length;
    let order = 1;
    // (a chain written with its CH2 counted, Cu(CH2)3OH, or its CH2CH2 on a metal of groups 12 to 14, which holds no ethylene, ClHg(C2H4)OH: one alkyl)
    const alkyl = /^(?:\(CH2\)\d{1,2}(?=[A-Z])|\(C2H4\)(?=O[A-Za-z\d]{1,8}\((?:F|Cl|Br|I)\)))(?:O(?:H|Me|Et|Ph|Ac|Bn|CH3|C2H5|[inst]?(?:Pr|Bu)|TMS|TES|TBS|TIPS|SiMe3|SiEt3|Si[int]BuMe2)|N(?:H2|HMe|Me2|Et2)|S(?:H|Me|Ph|O3(?:H|Na|K|Me|Et|Ph)?)|CN|CHO|CO2(?:H|Me|Et|Ph|Na|[int](?:Pr|Bu))|CF3|CH3|PPh2|Me|Ph|F|Cl|Br|I)(?=$|\()/.exec(rest);
    if (alkyl && (rest[2] !== '2' || (groupNumber(z) ?? 0) > 11)) { ligands.push(alkyl[0]); orders.push(1); rest = rest.slice(alkyl[0].length); continue; }
    // (a chain of counted groups, PtCl(CHMe)2Ph: one alkyl)
    const counted = countedChainAt(rest, z);
    if (counted === null || (counted && q)) return null;
    if (counted) { ligands.push(counted); orders.push(1); rest = rest.slice(counted.length); continue; }
    // (calcium cyanamide, CaCN2, and lead's: one NCN²⁻, not two cyanides)
    if (rest === 'CN2' && CYANAMIDES.has(m[1])) { ligands.push('NCN'); orders.push(1); break; }
    const spelled = t[3] !== undefined ? spelledAnionAt(rest) : null;
    // (two or more written without brackets, PdOAc2 or CuOTf2: each an anion of its own, as the label is read)
    const several = /^(O(?:Ac|Piv|Bz|Tf|Ts|Ms))([2-4])(?!\d)/.exec(rest);
    if (several) [name, n, used] = [several[1], Number(several[2]), several[0].length];
    else if (spelled) [name, n, used] = [spelled, 1, spelled.length];
    else if (t[3] !== undefined) {
      // a group written without brackets is one ligand, not its atoms one by one: a known
      // abbreviation (PdOAc, PdOTf, PtMe2, PdBH4), an atom with what is on it (PdCH3, PdOMe,
      // PdNMe2, PdSiMe3, PdCH2CH3, PdCHCl2, CuOtBu), or an atom with its hydrogens (NiOH, PdBH3)
      // (an N whose O has a group of its own, PdNOMe, PdNOiPr or PdNOAc, is no nitrosyl, nor is PdNOH; RuNOH(PPh3)3 and Fe(CO)3NOH have one and a hydride)
      if (!ligands.length && /^NOH$/.test(rest)) return null;
      if (/^NO(?:R|Me|Et|Ph|Ar|Bn|Cy|Ac|Bz|Tf|Ts|Ms|Mes|Piv|TMS|TES|TBS|TBDMS|TIPS|Boc|CH3|CD3|CH2(?:F|Cl|Br|I)|CH(?:F|Cl|Br|I)2|C(?:F|Cl|Br|I)3|CMe3|C\(CH3\)3|C2H5|C6H5|CH2(?:Ph|CH3|CF3)|[nits]?-?(?:Pr|Bu))(?![a-z\d]|CN)/.test(rest) || (rest.startsWith('NO') && silylEnd(rest, 2))) return null;
      const known = knownGroupAt(rest);
      // (not the S of SIPr or SIMes, PtSIPrCl2, as a sulfide's)
      const chain = /^SI(?:Pr|Mes)/.test(rest) ? null : chainGroupAt(rest);
      if (chain && chain.name.length > (known?.length ?? 0) && chain.name.length > t[3].length) {
        [name, n, used, order] = [chain.name, 1, chain.name.length, chain.order];
      } else if (known && known.length > t[3].length) {
        const d = /^\d*/.exec(rest.slice(known.length))![0];
        [name, n, used] = [known, Number(d || 1), known.length + d.length];
      } else if (HYDRIDE_HEADS.has(t[3]) && t[3] !== 'Sn') {
        const h = /^H(?![a-z])(\d*)/.exec(rest.slice(t[0].length));
        // (a count of 0, as in PdOH0, is no formula: not read, as PdCl0 isn't)
        if (h && h[1] && !(Number(h[1]) >= 1)) return null;
        if (h) [name, n, used] = [t[0] + h[0], 1, t[0].length + h[0].length];
      }
    } else if (/^[=≡#]/.test(name) && name.length > 1) {
      // (its bond to the metal written in its brackets, Ru(=CHPh)Cl2(PCy3)2, Mo(=O)2Cl2 or W(≡CMe)(CO)4Br: the ligand without it, joined by that many bonds)
      order = name[0] === '=' ? 2 : 3;
      name = name.slice(1);
      // (a carbonyl with its bonds all written, Ni(=C=O)4)
      if (name === 'C=O') [name, order] = ['CO', 1];
    } else if (n === 1) {
      // (one group in brackets is the same ligand as without them: Pd(CH2) a methylidene, as PdCH2 is. Several,
      // as in Pd(CH2)4, may be the chain of a ring closed on the metal: left one bond each)
      const chain = chainGroupAt(name);
      if (chain?.name === name) order = chain.order;
      // (a vinylcarbene, RuCl2(CHCH=CPh2)(PCy3)2, or (CHAr), where the structure has its double bond)
      else if (/^CH(?:CH=C(?:Ph2|Me2|HPh|HMe)|Ar)$/.test(name) && carbonDoubles(label) === 1) order = 2;
    } else if (n === 2 && /^CH(?:Me|CH3|Et|Ph|C6H5|Cy|Mes|t-?Bu|CMe3|CMe2Ph|SiMe3)$/.test(name) && carbonDoubles(label) === 2) order = 2; // (two alkylidenes, Os(CHtBu)2(CH2tBu)2)
    // (no real complex holds more than a few dozen ligands: a label that says so isn't read for them, rather
    // than one entry each for a typed count of millions; a count of 0, as in PdCl0, is no formula either,
    // as a formula is read elsewhere, and isn't taken as the ligand left out)
    if (!Number.isSafeInteger(n) || n < 1 || ligands.length + n > MAX_LABEL_LIGANDS) return null;
    for (let k = 0; k < n; k++) { ligands.push(name); orders.push(order); }
    // (what is in brackets is a ligand of its own)
    if (sulfurs && t[1] === undefined) besideS.push({ count: sulfurs, next: name });
    sulfurs = t[1] === undefined && name !== 'O' && CHALCOGENS.has(name) ? n : 0;
    rest = rest.slice(used);
  }
  // (alkylidenes, W(CHtBu)2Cl2 or W(CHtBu)(CHPh)Cl2: joined by the double bonds the structure of the label has, X2 each)
  const single = ligands.flatMap((l, k) => (orders[k] === 1 && isYlidene(l) ? [k] : []));
  // (one CHR in brackets that its structure has in a chain instead, PdCl(CHMe)Ph or BrZn(CHMe)CO2Et: one alkyl with the group after it, never an alkylidene)
  const bridge = !charged && !label.includes('(=') ? ligands.findIndex((l, k) => orders[k] === 2 && isYlidene(l) && label.includes(`(${l})`)) : -1;
  if (bridge >= 0 && !metalYlidenes(m[1] + m[2], ext, q)) {
    if (orders[bridge + 1] !== 1 || !/^(?:C(?![a-z])|Me|Et|Ph|Bn|Ar|[inst]?-?(?:Pr|Bu))/.test(ligands[bridge + 1])) return null;
    ligands.splice(bridge, 2, `(${ligands[bridge]})${ligands[bridge + 1]}`); orders.splice(bridge, 2, 1);
  }
  if (single.length && metalYlidenes(m[1] + m[2], ext, q) >= single.length + orders.filter((o, k) => o === 2 && ligands[k].includes('C')).length) for (const k of single) orders[k] = 2;
  // (an N and an O apart may be a nitride and oxides or parts of a group: not read, but for a nitride in brackets, Os(N)(O)Cl2; NO together is the nitrosyl)
  if (ligands.includes('N') && ligands.includes('O') && !(NITRIDO_METALS.has(m[1]) && /\([≡#]?N\)/.test(label))) return null;
  if (boxed) return boxedParts(boxed, { z, ligands, orders, besideS });
  // (a BF4 or PF6 written after the ligands, Cu(MeCN)4BF4, is a counterion too, and so is every anion
  // of a metal whose places are taken, Co(NH3)6Cl3)
  // (not where a charge is given: the 2+ of Pt(NH3)4Cl2 is what its other counterions leave, and the chlorides are on it)
  const full = !charged && placesTaken(z, ligands, orders);
  const inner = ligands.map((l) => !COUNTER_ANIONS.has(l) && !(full && SALT_ANIONS.has(l)));
  return {
    z, ligands: ligands.filter((_l, k) => inner[k]).map((l) => typed.get(l) ?? l), orders: orders.filter((_o, k) => inner[k]),
    counter: ligands.filter((_l, k) => !inner[k]).map((name) => ({ name, minus: SALT_ANIONS.get(name) ?? 1 })), beside: [], sealed: full, besideS,
    ...(apart ? { charge: (apart[2] === '+' ? 1 : -1) * Number(apart[1] || 1) } : {}),
  };
}

/** The molecules in brackets whose reading spells them another way, CH3OH as HO(Me), each by the name it is typed with: the count names it so. */
function typedNames(label: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const [, name] of label.matchAll(/\((4,4['′’]-?[A-Za-z()\d-]{3,8}2-?bpy|t-?Bu2-?bpy)\)/g)) names.set(namedBipyridine(name), name);
  for (const [g, name] of label.matchAll(/\(([A-Za-z][A-Za-z\d-]{1,15})\)/g)) {
    const spelled = metalLigand(g).slice(1, -1);
    // (one the reader writes with brackets inside; a name it knows, MeCN for CH3CN, says itself what it is)
    if (spelled !== name && /[(=≡]/.test(spelled) && !names.has(spelled)) { const a = labelClass(name, 1, 0), b = labelClass(spelled, 1, 0); if (a.l === b.l && a.x === b.x) names.set(spelled, name); }
  }
  return names;
}

/**
 * Whether the ligands written before the metal hold more places than one such metal takes, (OAc)4(H2O)2Rh or
 * (Cp)2(CO)4Fe: two metals, which the count can't read, so the label is left unread rather than counted as one.
 */
function tooManyForOne(label: string): boolean {
  // (the first ligand written without brackets of its own, Cp2(CO)4Fe²⁺: the same ligands as (Cp)2(CO)4Fe²⁺)
  const t = label.trim().replace(/^([A-Z][a-z]?\*?)(\d)(?=\()/, '($1)$2');
  // (the charge may be set on the atom with the Charge tool instead of typed, [(PPh3)2Pd] with a 2+ on it:
  // a complex written this way round is read only with a sign, so one is put on where the text carries none)
  const signed = /[+\-−]$/.test(t) ? t : t + '2+';
  return /^[([]/.test(t) && leadingMetal(t) === null && !metalAfterLigands(signed) && !bracketedComplex(t);
}

/** What a metal's label is read as (metalLabelParts). */
interface LabelParts {
  z: number;
  ligands: string[];
  /** How many bonds to the metal each ligand makes. */
  orders: number[];
  /** The ions beside the complex, each with the charge it takes (BF4 1, a K+ −1). */
  counter: { name: string; minus: number }[];
  /** What else stands beside it, after a raised dot: the H2O of [Ru(bpy)3]Cl2·6H2O. */
  beside: string[];
  /** Whether the label says which ligands are on the metal: by brackets, a cation before it, or places all taken. */
  sealed: boolean;
  /** Each S, Se or Te typed without brackets with a ligand straight after it, also without: how many of it, and that ligand (chalcogenInGroup). */
  besideS: { count: number; next: string }[];
  /** The complex's own charge, where the label says it or its counterions do; otherwise the counterions' sum or the atom's. */
  charge?: number;
}

/** The L and X the ligands of a label give, each as countElectrons reads it. */
const labelSum = (ligands: string[], orders: number[]) => ligands.reduce((t, name, k) => {
  const c = labelClass(name, orders[k], 0);
  return { l: t.l + c.l, x: t.x + c.x };
}, { l: 0, x: 0 });

/**
 * Whether the neutral donors written on a metal take all its places, so that the anions written with them
 * are counterions though no brackets say so: six pairs, where the anions would take it past 18 electrons
 * (Co(NH3)6Cl3 is hexaamminecobalt(III) chloride, Ru(bpy)3Cl2 tris(bipyridine)ruthenium(II) chloride; not
 * a seven-coordinate TaCl(CO)3(PMe3)3, with 18), or four on Pd(II) or Pt(II), which is square
 * planar (Pt(NH3)4Cl2) (Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, chapters 7 and 20 to 22).
 */
function placesTaken(z: number, ligands: string[], orders: number[]): boolean {
  const anion = ligands.map((l) => SALT_ANIONS.has(l));
  if (!anion.includes(true)) return false;
  const { l, x } = labelSum(ligands.filter((_l, k) => !anion[k]), orders.filter((_o, k) => !anion[k]));
  if (x) return false;
  const minus = ligands.reduce((t, name) => t + (SALT_ANIONS.get(name) ?? 0), 0);
  // (an anion on the metal gives one electron for each charge, counted neutral)
  return (l === 6 && (groupNumber(z) ?? 0) + 2 * l + minus > 18) || (l === 4 && minus === 2 && (z === 46 || z === 78));
}

/** A bracketed complex's own ligands and what stands beside it, or null where they can't be told apart. */
function boxedParts(boxed: BoxedComplex, read: Pick<LabelParts, 'z' | 'ligands' | 'orders' | 'besideS'>): LabelParts | null {
  let { counter } = boxed;
  const { l, x } = labelSum(read.ligands, read.orders);
  // (two of an ion with a halide or another X on it, [Cp*RhCl]2(PF6)2, may be a dimer it bridges)
  if (boxed.count > 1 && x) return null;
  // (I3 with no brackets of its own is three iodides on an ammine, [Co(NH3)6]I3, as Cl3 is, and one triiodide
  // otherwise: [FeCp2]I3, [Cu(bpy)2]I3, [Rh(COD)2]I3)
  // (a cation before the complex stays: K[Ni(NH3)6]I3 has its K+ and three iodides, whatever the metal; not where its cations leave the ion no plus charge for them, K3[ZnCl4]I3)
  const cations = counter.filter((c) => c.minus < 0);
  if (boxed.iodides && !(boxed.count === 1 && (cations.length ? !(x && cations.reduce((t, c) => t - c.minus, 0) > 2) && hardLigands(read.ligands) : takesThreeIodides(read.z, read.ligands, l, x)))) counter = [...cations, { name: 'I3', minus: 1 }];
  const sum = counter.reduce((t, c) => t + c.minus, 0);
  if (sum % boxed.count) return null;
  return { ...read, counter, beside: [], sealed: true, charge: boxed.charge ?? (counter.length ? sum / boxed.count : undefined) };
}

/** Whether a complex in square brackets with I3 after it, [Cu(bpy)2]I3, is read with one triiodide, not three iodides. */
export const takesTriiodide = (label: string): boolean => !!metalLabelParts(label)?.counter?.some((c) => c.name === 'I3');

/** The ligands of the classical ammine, aqua and halide complexes, whose metals are commonly 3+ (Housecroft and Sharpe, 5th ed., 2018, chapter 21). */
const HARD_LIGANDS: ReadonlySet<string> = new Set(['NH3', 'H2O', 'OH2', 'en', 'dien', 'py', 'MeCN', 'NCMe', 'F', 'Cl', 'Br', 'I', 'OH']);

const hardLigands = (ligands: string[]): boolean => ligands.every((name) => HARD_LIGANDS.has(name) || isDiimine(name) || formulaRing(name)?.x === 0);

/**
 * Whether a complex of these ligands, `l` pairs and `x` X, takes three iodides: metal(III), or Pt(IV) and Pd(IV) with all six places taken, [Pt(NH3)5Cl]I3
 * and not the platinum(II) of [Pt(terpy)Cl]I3; not Ni, Cu, Ag or the zinc group, seldom 3+.
 */
const takesThreeIodides = (z: number, ligands: string[], l: number, x: number): boolean => hardLigands(ligands)
  && ([46, 78].includes(z) ? x === 1 && l === 5 : x === 0 && ![28, 29, 47, 30, 48, 80].includes(z));

/**
 * A phosphine or an amine of tert-butyls or isopropyls alone in square brackets, whose first letters spell platinum or
 * nickel: [PtBu2Me], [PtBu2(Me)], [PtBu2Cl], [NiPr2Me]. With a charge, [PtBu2Cl]−, it may be the metal's.
 */
const GROUP_IN_BRACKETS = /^\[(?:Pt-?Bu(?:\d?|(?:Me|Et|Ph|Cy|H)2|Bu3)|(?:Pt-?Bu|NiPr|NiBu)(?:2\(?(?:Me|Et|(?:[ni]-?)?Pr|(?:[nits]-?)?Bu|Ph|Bn|Cy|CF3|Cl|H)\)?|\((?:Me|Et|Ph|Cy)\)2))\]$/;

/** Cations that are no metal, each 1+, before a complex anion in square brackets: ammonium, tetraalkylammonium, phosphonium and an acid's H+ ((NH4)2[PtCl6], NBu4[PtCl4], H2[PtCl6]). */
const ONIUM_BEFORE = /^(?:H([2-9]?)|(NH4|N\((?:n-?)?Bu\)4|N(?:Me|Et|Pr|n?Bu)4|(?:Me|Et|Pr|(?:n-?)?Bu)4N|\((?:n-?)?Bu\)4N|HNEt3|(?:Et|Me)3NH|(?:P|As)Ph4|Ph4(?:P|As)|PPN|[Pp]yH)|\((NH4|N\((?:n-?)?Bu\)4|N(?:Me|Et|Pr|n?Bu)4|(?:Me|Et|Pr|(?:n-?)?Bu)4N|\((?:n-?)?Bu\)4N|HNEt3|(?:Et|Me)3NH|(?:P|As)Ph4|Ph4(?:P|As)|PPN|[Pp]yH)\)([2-9]?)|\[(NH4|N\((?:n-?)?Bu\)4|N(?:Me|Et|Pr|n?Bu)4|(?:Me|Et|Pr|(?:n-?)?Bu)4N|\((?:n-?)?Bu\)4N|HNEt3|(?:Et|Me)3NH|(?:P|As)Ph4|Ph4(?:P|As)|PPN|[Pp]yH)\]([2-9]?)) ?(?=\[)/;

/** The cations a label starts with (the K2 of K2[PtCl4] or K2PtCl4, or the ammoniums of (NH4)2[PtCl6]), as counterions, and where the complex starts after them. */
function leadingCations(label: string): { counter: { name: string; minus: number }[]; end: number } {
  const counter: { name: string; minus: number }[] = [];
  const onium = ONIUM_BEFORE.exec(label);
  if (onium) {
    const [all, protons, bare, round, rounds, square, squares] = onium, name = bare ?? round ?? square ?? 'H';
    return { counter: Array.from({ length: Number(protons || rounds || squares || 1) }, () => ({ name, minus: -1 })), end: all.length };
  }
  const re = /([A-Z][a-z]?)([2-9]?)(?=[A-Z[])/y;
  let end = 0;
  for (;;) { // bounded: each pass reads one more symbol of the label, or returns
    re.lastIndex = end;
    const t = re.exec(label), plus = t ? FIXED_CATIONS[t[1]] : undefined;
    if (!t || !plus) return { counter, end };
    for (let k = 0; k < Number(t[2] || 1); k++) counter.push({ name: t[1], minus: -plus });
    end = re.lastIndex;
  }
}

/**
 * A complex anion of a d-block metal written after its cation with no brackets, K2PtCl4 or KMnO4; null for any
 * other label: LiNiPr2, K2CO3, LiAlH4, or a solid with no such ion in it (BaTiO3, LiCoO2, LiFePO4).
 */
function alkaliSaltParts(label: string): LabelParts | null {
  // (its cation last, MnO4K, CrO4(NH4)2 or PdCl4K2: read as with it first)
  const last = /^([A-Z(].*[\dA-Za-z)])((?:Li|Na|K|Rb|Cs)[2-4]?|Mg|Ca|Sr|Ba|\(NH4\)[2-4]?|NH4)$/.exec(label);
  // (magnesium's and calcium's only after an oxoanion, CrO4Mg)
  // (not one on the acid at a ligand's end, PdOSO3Na or PdCH2CO2K: that salt is the ligand's)
  if (last && !/(?:[SP]O3|CO2|BF3)$/.test(last[1]) && leadingMetal(last[1]) !== null && (!/^(?:Mg|Ca|Sr|Ba)$/.test(last[2]) || /O4$/.test(last[1]))) return alkaliSaltParts(`${last[2] === '(NH4)' ? 'NH4' : last[2]}${last[1]}`);
  const ammonium = /^(?:(NH4)|\((NH4)\)([2-4]?))(?=[A-Z])/.exec(label), cation = ammonium?.[1] ?? ammonium?.[2] ?? '';
  const { counter, end } = ammonium ? { counter: Array.from({ length: Number(ammonium[3] || 1) }, () => ({ name: cation, minus: -1 })), end: ammonium[0].length } : leadingCations(label);
  const rest = label.slice(end), z = counter.length && !/^\[|[+\-−]$/.test(rest) ? leadingMetal(rest) : null, g = z === null ? null : groupNumber(z);
  if (g === null || g < 3 || g > 12) return null;
  const parts = metalLabelParts(rest);
  if (!parts || parts.z !== z || parts.ligands.length < 2 || parts.counter.length) return null;
  if (parts.ligands.length !== 4 && parts.ligands.every((l) => BARE_ION[elementNumber(l) ?? 0])) return null;
  return { ...parts, counter, sealed: true, charge: counter.reduce((t, c) => t + c.minus, 0) };
}

/** Malonate, CH2(CO2)2 2−, written out. */
const MALONATES = ['C3H2O4', 'O2CCH2CO2', 'OOCCH2COO', 'CH2(CO2)2', 'CH2(COO)2'];

/**
 * Anions written out atom by atom after a metal, each read as one ligand (PdOCOCH3 is a palladium
 * acetate, PdOOH a hydroperoxide, PdSO4 a sulfate), not as its atoms one by one (O, CO, CH3), with
 * the X it gives: one for an acetate (CH3CO2⁻), trifluoroacetate, hydroperoxide (HOO⁻),
 * alkylperoxide or perchlorate (ClO4⁻); two for sulfate (SO4²⁻), sulfite (SO3²⁻), carbonate (CO3²⁻), thiosulfate (S2O3²⁻) and oxalate (C2O4²⁻); three for
 * phosphate (PO4³⁻) (IUPAC Nomenclature of Inorganic Chemistry, 2005, Table IX); one fewer for each
 * hydrogen on them (HSO4⁻, H2PO4⁻; ibid.). Their type can be
 * set by hand, as for any ligand.
 */
const SPELLED_ANIONS: Record<string, number> = Object.assign(Object.create(null) as Record<string, number>, {
  OCOCH3: 1, O2CCH3: 1, OOCCH3: 1, OCOMe: 1, O2CMe: 1, OOCMe: 1, OCOCF3: 1, O2CCF3: 1, OOCCF3: 1,
  OOH: 1, OOtBu: 1, OOMe: 1, ClO4: 1, SO4: 2, SO3: 2, CO3: 2, S2O3: 2, C2O4: 2, PO4: 3,
  // (with their hydrogens, written before or after: hydrogen sulfate HSO4⁻ and hydrogen carbonate
  // HCO3⁻ one X, hydrogen phosphate HPO4²⁻ two, dihydrogen phosphate H2PO4⁻ one, not a hydride
  // beside the anion; and triflate written out, OSO2CF3, CF3SO3⁻, one)
  HSO4: 1, SO4H: 1, HSO3: 1, HCO3: 1, CO3H: 1, HPO4: 2, PO4H: 2, H2PO4: 1, PO4H2: 1, OSO2CF3: 1,
  // (malonate, as oxalate is: two)
  ...Object.fromEntries(MALONATES.map((name) => [name, 2])),
  // (a nitrite bonded by its O, nitrito: one X (Red Book, IR-9.2.3.3), not an oxide beside a nitrosyl)
  ONO: 1,
});

/**
 * Anions that stay outside a complex's coordination sphere unless drawn bonded to it, as in
 * tetrakis(acetonitrile)copper(I) hexafluorophosphate, [Cu(MeCN)4]PF6 (Inorg. Synth. 1990, 28, 68):
 * one written in a metal's label is its counterion, with a charge of 1− each, not a ligand.
 */
const COUNTER_ANIONS = new Set(['BF4', 'PF6', 'SbF6', 'AsF6', 'BPh4', 'BAr4', 'B(C6F5)4', 'BArF', 'BArF4', 'BArF20', 'BArF24']);

/** Other anions written after a complex ion in its square brackets, [Co(NH3)6]Cl3 or [Cu(MeCN)4]OTf, and their charges: in the label's text these are ligands. */
const SALT_ANIONS = new Map<string, number>([...[...COUNTER_ANIONS].map((x) => [x, 1] as const),
  ...['F', 'Cl', 'Br', 'I', 'OTf', 'TfO', 'NTf2', 'Tf2N', 'ClO4', 'NO3', 'OAc', 'OMs', 'OTs', 'CF3SO3', 'OH', 'CN', 'SCN', 'N3', 'HSO4', 'HCO3', 'ReO4', 'I3', 'IO3', 'IO4', 'ClO3', 'BrO3'].map((x) => [x, 1] as const),
  // (acetate and trifluoroacetate written out: beside an OAc they are the same counterion)
  ...['OCOCH3', 'O2CCH3', 'OOCCH3', 'OCOMe', 'O2CMe', 'OOCMe', 'OCOCF3', 'O2CCF3', 'OOCCF3'].map((x) => [x, 1] as const),
  ['SO4', 2], ['CO3', 2], ['S2O8', 2], ['PO4', 3]]);

/** A complex in square brackets and what stands beside it (bracketedComplex). */
interface BoxedComplex {
  ion: string;
  /** How many of it there are for its counterions: the 2 of [Co(NH3)6]2(SO4)3. */
  count: number;
  /** The charge written on it. */
  charge?: number;
  counter: { name: string; minus: number }[];
  /** Its counterions are written I3, with no brackets: three iodides or a triiodide. */
  iodides: boolean;
}

/**
 * A complex in square brackets, neutral ([Fe(CO)5]) or an ion with its charge or its counterions, before it
 * (K2[PtCl4]) or after it, in brackets of their own or not ([Cu(MeCN)4]BF4, [Pd(MeCN)4][BF4]2,
 * [Co(NH3)6]Cl3, [Cu(MeCN)4]+PF6−). Null for any other label ([RhCl(COD)]2, a dimer; [Pd]Cl, a metal alone, with
 * ligands left out, which what follows is on).
 */
function bracketedComplex(label: string): BoxedComplex | null {
  const before = leadingCations(label);
  const m = /^\[([^[\]]{3,80})\](.{0,40})$/.exec(label.slice(before.end).trim());
  if (!m || !/[(A-Z]/.test(m[1].slice(1))) return null;
  // (its charge, 2+ or ++)
  const q = /^(?:(\d)([+\-−])|\++|[-−]+)/.exec(m[2]);
  const charge = q ? Number(q[1] ?? q[0].length) * (q[0].includes('+') ? 1 : -1) : undefined;
  const n = q ? null : /^[2-9](?=[A-Z([])/.exec(m[2])?.[0];
  const after = anionsIn(m[2].slice(q?.[0].length ?? n?.length ?? 0).trim());
  if (!after || charge === 0) return null;
  // (an ammonium or an H before it and an anion after it, H[AuCl4]Cl, is no salt of one complex)
  if (after.counter.length && before.counter.some((c) => FIXED_CATIONS[c.name] === undefined)) return null;
  return { ion: m[1], count: Number(n ?? 1), charge, counter: [...before.counter, ...after.counter], iodides: after.iodides };
}

/** A label and the solvent of crystallization written after it, each after a raised dot (the H2O of [Ru(bpy)3]Cl2·6H2O): none where what follows a dot is an anion or a halogen. */
function splitBeside(label: string): { main: string; beside: string[] } {
  const [main, ...rest] = solvateDot(label).split(/[·•∙⋅]/);
  const beside: string[] = [];
  for (const text of rest) {
    const name = /^(?:\d{1,2}(?:\.\d{1,2})?|\d\/\d|[nx])? ?([A-Za-z][A-Za-z0-9()]{1,19})$/.exec(text.trim())?.[1];
    if (!name || SALT_ANIONS.has(name) || /^(?:F|Cl|Br|I)\d?$/.test(name)) return { main: label, beside: [] };
    beside.push(name);
  }
  return { main: main.trim(), beside };
}

/** The anions written after a complex ion, one name and its count (Cl3, ClO4, (SO4)3, [BF4]2, 2PF6−), with a minus or none; null for any other text. */
function anionsIn(text: string): { counter: { name: string; minus: number }[]; iodides: boolean } | null {
  if (!text) return { counter: [], iodides: false };
  // (a charge typed on the anion is its own: PF6−, SO42−; I3 may be three iodides, below)
  const minusOf = (name: string): [string, number] | null => {
    for (const bare of [name, name.replace(/[\-−]$/, ''), name.replace(/[2-9][\-−]$/, '')]) { const minus = SALT_ANIONS.get(bare); if (minus && bare !== 'I3') return [bare, minus]; }
    return null;
  };
  const boxed = /^(?:\((.{1,20})\)|\[(.{1,20})\])([2-9]?)$/.exec(text), inside = boxed?.[1] ?? boxed?.[2];
  // (a triiodide: I3 in brackets or with its one minus)
  const triiodide = (name: string | undefined) => (name === 'I3−' || name === 'I3-' || (name === 'I3' && !!boxed) ? ['I3', 1] as [string, number] : null);
  let found = triiodide(inside ?? text) ?? minusOf(inside ?? text), n = Number(boxed?.[3] || 1);
  let iodides = false;
  if (!found) {
    // (Cl3 of [Co(NH3)6]Cl3: three chlorides; NO3 or ClO4 is one; 2PF6−, two)
    const counted = /^(F|Cl|Br|I)([2-9])$/.exec(text), ahead = /^([2-9])\s?(.+)$/.exec(text);
    if (counted) { found = [counted[1], 1]; n = Number(counted[2]); iodides = text === 'I3'; }
    else if (ahead) { found = triiodide(ahead[2]) ?? minusOf(ahead[2]); n = Number(ahead[1]); }
  }
  const [name, minus] = found ?? [];
  return name !== undefined && minus ? { counter: Array.from({ length: n }, () => ({ name, minus })), iodides } : null;
}

/** The H, alkyl, aryl or silyl of an acid or ester, one of it: not the Me2 of two methyls. */
const ESTER_GROUP = /^(?:H|R|Ar|Me|Et|Ph|Bn|Cy|[in]?-?Pr|[inst]?-?Bu|allyl|TMS|TES|TBS|TIPS|SiMe3|CF3|CD3|C2H5|C3H7|C4H9|C6H5|CHMe2|CMe3)(?![a-z\d])/;

/** Whether what is written after a carboxylate's O is the group of its acid or ester, not a ligand of its own (MeCN, H2O, CO, PPh3). */
function startsWithEsterGroup(text: string): boolean {
  const chain = /^C(?:H|\d)/.test(text) ? chainGroupAt(text) : null;
  const group = ESTER_GROUP.exec(text)?.[0] ?? (chain?.order === 1 ? chain.name : null);
  return group !== null && (knownGroupAt(text)?.length ?? 0) <= group.length;
}

/** The longest of SPELLED_ANIONS and COUNTER_ANIONS that `text` starts with, ending where a capital, a bracket or the end follows. */
function spelledAnionAt(text: string): string | null {
  for (let len = Math.min(text.length, 9); len >= 3; len--) {
    const head = text.slice(0, len);
    // (a sulfite only as the last of them: PdSO3Me is a methanesulfonate)
    if (head === 'SO3' && text.length > len && text[len] !== ')') continue;
    // (nor a malonate with an acid's or ester's group after it: PdO2CCH2CO2Me is its half ester, PdO2CCH2CO2PPh3 has a phosphine)
    if ((head === 'O2CCH2CO2' || head === 'OOCCH2COO') && startsWithEsterGroup(text.slice(len))) continue;
    if ((SPELLED_ANIONS[head] !== undefined || COUNTER_ANIONS.has(head)) && !/^[a-z0-9]/.test(text.slice(len))) return head;
  }
  return null;
}

/** Whether a metal's label says the complex's charge, typed or by counterions written with it, K3[Fe(CN)5] or [Co(NH3)5]Cl2, on so many bonds. */
export function labelSaysCharge(label: string, bonds = 0): boolean {
  const parts = metalLabelParts(label, false, bonds) ?? metalLastParts(label);
  return !!parts && (!!parts.charge || parts.counter.length > 0);
}

/**
 * A label with its metal written last (Cl2Pd, Br2Ni, (Ph3P)2Pd, MePd), read as metalLabelParts reads
 * it metal first, or null. Only where what comes before splits into whole ligands either way round:
 * halogens and H, or one abbreviation, and groups in brackets. Ph3PAu and MeOPd, written from the far
 * end of the ligand in, would come apart (P and Ph, Me and O), and an abbreviation beside a halogen or
 * another abbreviation can be one ligand (PhINi iodobenzene's I, ClPhPd a chlorophenyl), so they
 * aren't read.
 */
function metalLastParts(label: string, charged = false): ReturnType<typeof metalLabelParts> {
  // (square brackets round ligands written before the metal, [(OAc)4(H2O)2Rh]2+: read as the label without them)
  const ligandsFirst = /^\[(\([^[\]]+)\]([2-8]?[+\-−])$/.exec(plainSigns(label.trim()));
  if (ligandsFirst && leadingMetal(ligandsFirst[1]) === null) return metalLastParts(ligandsFirst[1] + ligandsFirst[2], charged);
  const plain = plainLabel(label);
  if (plain.charge !== undefined) {
    const parts = metalLastParts(plain.text, true);
    return parts && { ...parts, charge: plain.charge };
  }
  label = plain.text;
  // (ligands before a charged metal that hold more places than one takes, (OAc)4(H2O)2Rh2+ with its charge typed
  // raised or on the line: left unread here too, so that both spellings say the same. A neutral complex written
  // this way round, (PPh3)2Pd or (CO)5Cr, is one metal's and is read with its ligands as it always was)
  if (charged && tooManyForOne(label)) return null;
  // (a charge after the metal, Cl2Pd− or Cl4Pt−−, is the metal's, as in PdCl2−)
  const text = metalFormula(label.trim().slice(0, raisedCharge(label.trim())?.at).replace(/([A-Za-z])(?:\+{1,4}|[\-−]{1,4})$/, '$1'));
  if (NICKNAMES[label] || leadingMetal(text) !== null) return null;
  const last = /^(.+?)([A-Z][a-z]?)$/.exec(text);
  if (!last || !isMetal(elementNumber(last[2]) ?? 0) || GROUP_LIKE.has(last[2])) return null;
  const parts = metalLabelParts(last[2] + last[1]);
  const bracketed = new Set([...last[1].matchAll(/\(([^()]+)\)/g)].map((m) => m[1]));
  const whole = (name: string) => WHOLE_LIGANDS.has(name) || bracketed.has(name) || !!NICKNAMES[name];
  if (!parts || !isMetal(parts.z) || !parts.ligands.length || !parts.ligands.every(whole)) return null;
  const open = new Set(metalLabelParts(last[2] + last[1].replace(/\([^()]+\)\d*/g, ''))?.ligands);
  return open.size > 1 && [...open].some((name) => !WHOLE_LIGANDS.has(name)) ? null : parts;
}
const WHOLE_LIGANDS: ReadonlySet<string> = new Set(['H', 'F', 'Cl', 'Br', 'I']);

/**
 * Whether a metal has only a typed charge, and one that may be a charge of more than one or a count and a
 * charge of one ((PPh3)2Pd2+, Hg22+, Fe(CO)12−): a label not read for its ligands that ends in a digit and
 * a sign. Fe3+ and PdCl3− are read, and a charge after a closing square bracket, [Fe(CN)5NO]2− or [Mo2Cl8]^4−, is clear.
 */
const unclearCharge = (a: Atom) => !a.charge && !a.group && !!a.label && /(?:^|[^\]^]|(?:^|[^\]])\^)\d[+\-−⁺⁻]\s*$/.test(labelAsRead(a.label, false)) && !metalLabelParts(a.label);

/** Atoms that, written with their hydrogens after a metal (CH3, C2H5, NH3, OH, SiH3, SnCl3), make one group. */
// duplicate-ok: atoms that hold hydrogens beside a metal; the one in chem/nmr/features.ts is the carbon-13 model's fixed list, in its order
const HYDRIDE_HEADS = new Set(['B', 'C', 'N', 'O', 'Si', 'P', 'S', 'Ge', 'As', 'Se', 'Sn']);
/** Of those, the ones with a lone pair, which may hold one group more as a neutral donor (NH₃, OH₂, SMe₂). */
const LONE_PAIR_HEADS = new Set(['N', 'O', 'P', 'S', 'As', 'Se']);

/**
 * The group written without brackets at the start of `text` after a metal, read atom by atom from
 * its first atom, as far as that atom's valence goes: hydrogens (H, D, T), abbreviations (Me, Ph,
 * tBu, CF3), a halogen on a carbon or silicon (CHCl2), and a chain carbon (CH2CH3, OCH3, OC2H5),
 * which must then be filled. PdOMe is a methoxide, PdNMe2 an amide, PdSiMe3 a silyl, PdCH2Ph a
 * benzyl: one X each, not O and Me (Green, J. Organomet. Chem. 1995, 500, 127). A carbon left with
 * bonds free when the group ends is joined to the metal by them: CH₂ is a methylidene (X₂), CH a
 * methylidyne (X₃), as Green classes them. Null when no more than the first atom is read.
 */
function chainGroupAt(text: string): { name: string; order: number } | null {
  // (a count of 0 in the group, as in PdCH0 or PdOMe0, is no formula: null, and the label is not read for it)
  // (a carboxylate written from its O2, on the metal by one oxygen: O2CH, O2CC2H5)
  const acid = text.startsWith('O2C') ? CARBOXYLATE.exec(text.slice(3)) : null;
  if (acid) return { name: text.slice(0, 3) + acid[0], order: 1 };
  const two = text.slice(0, 2);
  const head = /^[A-Z][a-z]$/.test(two) && HYDRIDE_HEADS.has(two) ? two : text[0];
  if (!HYDRIDE_HEADS.has(head)) return null;
  const valence = lowestValence(elementNumber(head)!);
  if (valence === undefined) return null;
  // (the bond to the metal, and a lone pair's room for one more group)
  let free = valence - 1 + (LONE_PAIR_HEADS.has(head) ? 1 : 0);
  let pos = head.length, onHead = true, current = head;
  let best: { end: number; free: number } | null = null;
  // (the bonds a carbon has left for the metal with a silyl on it, TaCHSiMe3's and WCSiMe3's)
  let more = 0;
  // (at its second carbon, which takes some of them where it isn't filled: the propynyl CCCH3, the vinyl CHCH2)
  let second = false;
  const digits = (at: number) => /^\d*/.exec(text.slice(at))![0];
  for (;;) {
    // (the group may end here: on its first atom, or with a chain carbon filled)
    if (onHead || free === 0) best = { end: pos, free: onHead ? free : more };
    else if (second && free <= more) best = { end: pos, free: more - free };
    const at = text.slice(pos);
    if (!at || free <= 0) break;
    // (the T of OTMS or OTf is no tritium)
    // (the H of CHtBu, and no element Ht)
    if (/^(?:[HD]|T(?!MS|ES|BS|IPS|BDPS|BDMS|FA|HP))(?![a-z])|^H(?=[int]-?(?:Bu|Pr)(?![a-z]))/.test(at)) {
      const d = digits(pos + 1), n = Number(d || 1);
      if (n > free) break;
      if (n < 1) return null;
      free -= n; pos += 1 + d.length;
      continue;
    }
    const hal = /^(?:F|Cl|Br|I)(?![a-z])/.exec(at);
    if (hal && (current === 'C' || current === 'Si' || current === 'Ge' || current === 'Sn')) {
      const d = digits(pos + hal[0].length), n = Number(d || 1);
      if (n > free) break;
      if (n < 1) return null;
      free -= n; pos += hal[0].length + d.length;
      continue;
    }
    const nick = nicknameAt(at);
    if (nick) {
      const d = digits(pos + nick.length), n = Number(d || 1);
      if (n > free) break;
      if (n < 1) return null;
      free -= n; pos += nick.length + d.length;
      continue;
    }
    // (a silicon or germanium filled by its own groups, CH2SiMe3 and OSiMe3; a tin on a carbon, CH2SnMe3)
    const si = (current === 'C' ? /^(?:Si|Ge|Sn)(?![a-z\d])/ : /^(?:Si|Ge)(?![a-z\d])/).exec(at);
    // (not on an N with nothing else on it: WNSiMe3 is an imido, as WNMe is, left to labelClass)
    if (si && !(onHead && head !== 'C' && free > 2)) {
      if (onHead && head === 'C') more = free - 1;
      else if (second) more = Math.max(0, more - (free - 1));
      second = false;
      free = 3; pos += si[0].length; onHead = false; current = si[0];
      continue;
    }
    // (two or three alkyls or aryls in brackets that fill the first carbon, CH(CH3)2 and C(CH3)3: isopropyl and tert-butyl, not a carbyne beside them)
    const alkyls = onHead && head === 'C' ? /^\((?:CH3|C2H5|CH2CH3|Me|Et|Ph|C6H5)\)([23])(?!\d)/.exec(at) : null;
    if (alkyls && Number(alkyls[1]) === free) { free = 0; pos += alkyls[0].length; continue; }
    // (an ether's, amine's, thioether's or phosphine's group that fills a CH2 or a silicon, CH2OMe, CH2NMe2 or CH2SiMe2OMe: one alkyl, not a methylidene beside it)
    const hetero = (current === 'C' && head === 'C' && free === 1) || current === 'Si' ? /^(?:[OS](?:Me|Et|Ph|Bn|(?:[int]-?)?(?:Pr|Bu))|N(?:Me|Et|Ph|iPr)2|P(?:Me|Et|Ph|Cy|iPr|tBu)2)(?![a-z\d])/.exec(at) : null;
    if (hetero) { free -= 1; pos += hetero[0].length; continue; }
    // (its groups in brackets: Si(CH3)3 is SiMe3)
    const boxed = /^(?:Si|Ge|Sn)$/.test(current) ? /^\(([A-Za-z\d-]{1,10})\)([23]?)/.exec(at) : null, name = boxed?.[1].replace(/-/g, '');
    if (boxed && Number(boxed[2] || 1) <= free && name && (/^(?:O?(?:CH3|C2H5|CH3CH2|CH2CH3)|O(?:Me|Et|Ph|[in]?Pr|[int]?Bu|SiMe3)|F|Cl|Br|I)$/.test(name) || nicknameAt(name) === name)) {
      free -= Number(boxed[2] || 1); pos += boxed[0].length;
      continue;
    }
    const c = /^C(?![a-z])(\d*)/.exec(at);
    if (c) {
      // (what the first carbon has left for the metal: PdCHCH3's and PdCCH3's, an ethylidene and an ethylidyne)
      if (onHead && head === 'C') more = free - 1;
      else if (second) more = Math.max(0, more - (free - 1));
      // (a chain of n carbons, CnH2n+1 when filled: OCH3, OC2H5, CH2CH3)
      const n = Number(c[1] || 1);
      if (n < 1) return null;
      second = onHead && head === 'C' && n === 1;
      free = 2 * n + 1; pos += c[0].length; onHead = false; current = 'C';
      continue;
    }
    break;
  }
  // (a stannyl only with its three groups, PdSnCl3; else the tin is a metal of its own)
  if (!best || best.end <= head.length || (head === 'Sn' && best.free)) return null;
  // (only a carbon is read as joined by more than one bond: NMe is left to labelClass)
  const order = head === 'C' && best.free > 0 ? 1 + best.free : 1;
  return { name: text.slice(0, best.end), order };
}

/** The longest nickname (Me, Ph, tBu, CF3) that `text` starts with, ending where a capital, digit or the end follows. */
function nicknameAt(text: string): string | null {
  for (let len = Math.min(text.length, 12); len >= 2; len--) {
    const head = text.slice(0, len);
    if (/^[a-z]/.test(text.slice(len))) continue;
    if (NICKNAMES[head] !== undefined && NICKNAMES[head] !== '*') return head;
  }
  return null;
}

/**
 * A pyridine written as a formula ending in its nitrogen, C5H5N, C5D5N or C5Me5N: what follows is
 * on the metal, not on the ring's nitrogen (NiC5Me5NO is a Cp* and a nitrosyl, not a pyridine and
 * an oxygen). One written from its nitrogen, NC5H5, ends in no N and is not one of these.
 */
const pyridineFormula = (head: string): boolean => head.endsWith('N') && formulaRing(head)?.hapto === undefined && !!formulaRing(head);

/** The longest abbreviation (OAc, OTf, Me, CF3) that `text` starts with, by exact lookup, or null. */
function knownGroupAt(text: string): string | null {
  // (as long as a ring's formula is read: NC5H3(CO2Me)2)
  for (let len = Math.min(text.length, 24); len >= 2; len--) {
    const head = text.slice(0, len);
    // (NiC5H5NO is a Cp and a nitrosyl, not a pyridine; the C5H5N of PdC5H5NOAc or PtC5H5NOH is one)
    // (a group ends where the next one or a count starts, not inside a word: Ph, not Pho…)
    if (/^[a-z]/.test(text.slice(len))) continue;
    // (H2IPr and IPrH2 that are left so are two hydrides and an IPr, or the IPr and a water: those that are the ligand SIPr are named so by now)
    if (/^(?:H2I(?:Mes|Pr)|I(?:Mes|Pr)H2)$/.test(head)) continue;
    // (nor is the Cl of PtIPrCl2 the carbene IPrCl's: with no bracket, a chloride, as the label's structure has it)
    if (head === 'IPrCl') continue;
    if (head === 'Et2O' && oxygenIsNext(text.slice(4), 1)) continue;
    if (NICKNAMES[head] !== undefined || (namedClass(head) && !(pyridineFormula(head) && /^O(?!H|Ac|Me|Et|Ph|Tf|Ts|Ms|Bz|Piv|iPr|tBu|2C|CO(?:C|Me|Et|Ph)|C6|CH[23])/.test(text.slice(len)))) || ligandByAbbr(head)) return head;
  }
  return null;
}

/**
 * What a ring joined by a variable attachment is, by its own bonds: an aryl when it is aromatic (a
 * ring of six atoms each with a double or 1½ bond in the ring, benzene or pyridine; or of five with
 * one atom without, an N, O, S, Se or P giving a lone pair, as thiophene and pyrrole: Hückel's
 * 4n + 2 rule, IUPAC Gold Book), an alkenyl when it has a double bond (a cyclohexenyl), otherwise
 * an alkyl (a cyclohexyl).
 */
function variableRingKind(doc: Doc, ring: number[]): 'aryl' | 'alkenyl' | 'alkyl' {
  const atoms = new Set(ring);
  // (a 1½ bond that can only be single, every other bond of an old file's cyclohexane, is one: drawnAsSingle)
  const single = drawnAsSingle(doc, ring.flatMap((r) => (doc.adj.get(r) ?? []).filter((bid) => doc.bonds.get(bid)!.order === 1.5)));
  const unsaturated = (r: number) => (doc.adj.get(r) ?? []).some((bid) => {
    const b = doc.bonds.get(bid)!;
    return (b.order === 2 || (b.order === 1.5 && !single.has(bid))) && !outsideValence(b) && atoms.has(b.a1 === r ? b.a2 : b.a1);
  });
  const free = ring.filter((r) => !unsaturated(r));
  if (free.length === ring.length) return 'alkyl';
  if (ring.length === 6 && !free.length) return 'aryl';
  if (ring.length === 5 && free.length === 1) {
    const f = doc.atoms.get(free[0])!;
    if (!f.label && !f.charge && [7, 8, 15, 16, 34].includes(f.z)) return 'aryl';
  }
  return 'alkenyl';
}

/** The class of a ligand written as a label, bonded to the metal by one bond of `order`. */
function labelClass(label: string, order: number, others: number): { l: number; x: number; hapto?: number } {
  // (ethylene with deuterium or fluorine, held by its double bond as ethylene is)
  if (label === 'C2D4' || label === 'C2F4') label = 'C2H4';
  const known = namedClass(label);
  if (known) return known;
  if (order === 2 && !others && heteroCarbene(label)) return { l: 1, x: 0 };
  if (SPELLED_ANIONS[label] !== undefined) return { l: 0, x: SPELLED_ANIONS[label] };
  // a ligand from the Ligand Library: its L and X count (dtbbpy L₂, salen L₂X₂, Cp′ η⁵ L₂X)
  const lig = ligandByAbbr(label);
  // (one written with its two acid hydrogens, H2salen, is the neutral molecule)
  if (lig && lig.x === 2 && /^H2/.test(label)) return { l: lig.l, x: 0 };
  // (a bipyridine or phenanthroline with two groups, 4,4'-(MeO)2bpy or 4,7-Ph2phen, is its two pairs as bpy is)
  if (!lig && /^(?:\d,\d['′’]?-?)?(?:\([A-Za-z\d-]{1,6}\)|[A-Z][A-Za-z]{0,3}|t-?Bu|CO)2-?(?:bpy|bipy|phen)$/.test(label)) return { l: 2, x: 0 };
  if (lig) return { l: lig.l, x: lig.x, ...(lig.hapto ? { hapto: lig.hapto } : {}) };
  if (labelDonates(label, others) && (others || !joinsByLaterAtom(label))) return { l: 1, x: 0 };
  return { l: 0, x: order };
}

/** How many electrons a ligand gives, counted neutral and ionic. */
function electronsOf(l: number, x: number): { neutral: number; ionic: number } {
  return { neutral: 2 * l + x, ionic: 2 * l + 2 * x };
}

/** The ions a bare atom bonded only to metals is read as (IUPAC ionic approximation). */
const BARE_ION: Record<number, string> = { 7: 'a nitride (N³⁻)', 8: 'an oxide (O²⁻)', 15: 'a phosphide (P³⁻)', 16: 'a sulfide (S²⁻)', 34: 'a selenide (Se²⁻)', 52: 'a telluride (Te²⁻)' };

/**
 * The element of a label that is just the symbol of an oxide-, sulfide- or nitride-forming element
 * or a halogen (O, S, N, Cl typed as text: no hydrogens, nothing else), or null for any other label
 * (Me is a methyl; Ac, Pr, Np and Ts are acetyl, propyl, naphthyl and tosyl, not the elements).
 * Only where the molfile writer writes it with no hydrogens too (shownValence: the atom is that
 * element, and the label isn't a file's left to the valence rule), so the count and the formula
 * read the same atom: a label O on an atom that is another element is written as a group and gets
 * its hydrogen from the rule (OH), and is counted so.
 */
function bareLabelElement(a: Atom): number | null {
  if (a.group || !a.label) return null;
  // (a charge typed after it, O− or N3−, is the atom's charge, counted as a drawn one: ionCharge)
  const z = elementNumber(labelWithoutCharge(a.label.trim(), a.z));
  if (z === undefined || !(BARE_ION[z] || HALOGENS.has(z))) return null;
  return z === a.z && !(a.fileLabel && a.hByRule) ? z : null;
}

/**
 * Whether a chain of three held by its middle is a carbonate's, O–C(=O)–O, with two bare O ends: plain, or both
 * drawn as O⁻. Not a carbonate ester's or a hydrogencarbonate's, with a group or an H on an end.
 */
function carbonateChain(doc: Doc, chain: readonly number[], chargeAt: (id: number) => number): boolean {
  const mid = chain.find((id) => doc.atoms.get(id)?.z === 6);
  if (chain.length !== 3 || mid === undefined) return false;
  // (without the metal's own lines, of one drawn with a line to each atom)
  const bonds = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && !isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)));
  // (an end's charge its own or typed, O−)
  const ends = chain.filter((id) => id !== mid), charge = chargeAt(ends[0]);
  const oxygen = (x: Atom | undefined) => !!x && x.z === 8 && (!x.label || bareLabelElement(x) === 8) && !x.radical;
  if (!(charge === 0 || charge === -1) || !ends.every((id) => { const x = doc.atoms.get(id); return oxygen(x) && chargeAt(id) === charge && bonds(id).length === 1 && bonds(id)[0].order < 2 && !!doc.bondBetween(id, mid); })) return false;
  const away = bonds(mid).filter((b) => !ends.includes(b.a1) && !ends.includes(b.a2));
  return away.length === 1 && away[0].order === 2 && oxygen(doc.atoms.get(away[0].a1 === mid ? away[0].a2 : away[0].a1));
}

/**
 * How many electrons each of a transition metal's `n` O2 ligands gives as an ion, `x` the metal's oxidation state and `electrons` its count
 * without them: 2 as a peroxide, as in [Cr(O2)4]3−, Cr(V); 1 as a superoxide where one alone would give the metal more than 18 electrons as a
 * peroxide, as in [Co(O2)(CN)5]3−, Co(III); 0 where neither fits the metal's highest state.
 * (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 14.2.1: dioxygen complexes are classed as superoxo or peroxo.)
 */
function sideOnOxygen(z: number, n: number, x: number, electrons: number): 0 | 1 | 2 {
  const g = groupNumber(z);
  if (!n || g === null || g < 3 || g > 12) return 0;
  const highest = HIGHEST_STATE[SYMBOLS[z]] ?? g;
  // (zinc, cadmium and mercury have no odd state for a superoxide: ZnO2 and Zn(O2)(NH3)4 are peroxides)
  if (g === 12) return x + 2 * n <= highest ? 2 : 0;
  if (n === 1 && electrons + 2 > 18) return x + 1 <= highest ? 1 : 0;
  // (cobalt(II) with one O2 is a cobalt(III) superoxide, Co(salen)(O2) and Co(TPP)(O2), not a cobalt(IV) peroxide: R. D. Jones, D. A. Summerville and F. Basolo, Chem. Rev. 1979, 79, 139)
  if (z === 27 && n === 1 && x === 2) return 1;
  return x + 2 * n <= highest ? 2 : 0;
}

/**
 * Whether a ligand of this name is a porphyrin or another N₄ macrocycle of its kind (phthalocyanine),
 * by the Ligand Library's own name for it. An iron one holds O₂ end-on and bent, Fe–O–O about 131° in
 * Fe(PF)(1-MeIm)(O₂) (Bertini, Gray, Lippard and Valentine, Bioinorganic Chemistry, 1994, chapter 4,
 * table 4.8), and its oxy complex is counted as the neutral ligand that describes it; the peroxides of
 * titanium, manganese and molybdenum porphyrins, and a cobalt one's superoxide, are counted as before.
 */
const macrocycleO2 = (name: string): boolean => /porphyrin|phthalocyanine/i.test(ligandByAbbr(name)?.name ?? '');

/** Whether an O2 that fits a transition metal neither as a peroxide nor as a superoxide is a neutral ligand: on a charged one; on a neutral metal, and on one of the main groups that has the electrons for it (`x`: the X of all its ligands, the O2 as X₂), [Al(O2)Cl2]−, it is a peroxide. */
const neutralO2 = (z: number, charge: number, x: number): boolean => {
  const g = groupNumber(z);
  return charge !== 0 && g !== null && ((g >= 3 && g <= 12) || x + charge > (HIGHEST_STATE[SYMBOLS[z]] ?? g % 10));
};

/** Halogens, as a halide written in a metal label. */
const HALOGENS = new Set([9, 17, 35, 53, 85]);

/**
 * Whether the bare O, S, N, P, Se or Te written in a metal label (OsO₄, VOCl₃, TiO₂, MoS₂) is
 * counted as an oxide, sulfide, nitride, phosphide, selenide or telluride (X₂ or X₃), as a drawn
 * one is: only when they are all one element, or oxides, sulfides, selenides and tellurides together ([MoOS₃]²⁻,
 * [MoO₂S₂]²⁻ and [WOS₃]²⁻ are Mo(VI) and W(VI), as [MoS₄]²⁻ is: A. Müller et al., Angew. Chem. Int. Ed. Engl. 1981,
 * 20, 934), and every other ligand is a halide, an alkyl or aryl, or an anion written out (VOSO₄), so the label can't be an oxyanion or a group written out element
 * by element (CuSO₄, AgNO₃, NaOMe, CuCN, NaOH), and only when that gives the metal no more than its highest oxidation state (not NaN₃,
 * an azide, nor BaO₂, a peroxide), counting the charge set on the atom (MnO₄⁻ is Mn(VII), CrO₄²⁻
 * Cr(VI)). A disulfide, diselenide or ditelluride of a group 7 to 10 metal (FeS₂, pyrite; CoS₂,
 * NiS₂) holds an S₂²⁻ pair (Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch.
 * 15, metal sulfides), so it isn't counted so either, except those of Tc, Re and Pt, which are
 * layered with separate S²⁻, Se²⁻ or Te²⁻ (ReS₂ Re(IV), PtS₂ Pt(IV); ibid., ch. 24 and 27).
 * Otherwise each is read as before, X₁; the type can be set by hand either way. `drawn`: whether anything is drawn bonded to the metal too.
 */
function labelOxo({ z, ligands, besideS }: LabelParts, charge: number, drawn: boolean): boolean {
  const g = groupNumber(z);
  if (g === null) return false;
  const bare = ligands.filter((l) => { const lz = elementNumber(l); return lz !== undefined && !!BARE_ION[lz]; });
  if (!bare.length) return false;
  const kinds = new Set(bare), nitrido = bare.filter((l) => l === 'N').length === 1 && NITRIDO_METALS.has(SYMBOLS[z]);
  // (oxides beside one nitride are, Os(N)(O)Cl2 and [OsO3(N)]−; a nitride or phosphide beside another element, NS or PO, may be one group; and so may an S written with what follows it)
  if (kinds.size > 1 && !(nitrido && kinds.size === 2 && kinds.has('O')) && (![...kinds].every((l) => CHALCOGENS.has(l)) || chalcogenInGroup(g, ligands, besideS, drawn))) return false;
  // (the X of the ligands beside them: one for each halide or alkyl, and an anion's own, the two of a sulfate)
  // (on a metal whose oxo complexes hold any ligand, MoO2(acac)2 or VO(cat)2, each by its class: a catecholate two, a THF none)
  // (or molybdenum's and tungsten's sulfides beside a disulfide, Mo(S)(S2)(dtc)2; not where the S may be of the next group, the dithiolate of Mo(S2)S2C2H4)
  const oxoMetal = (g === 6 && z !== 24 && ligands.some((l) => POLYCHALCOGENIDE.test(l)) && !chalcogenInGroup(g, ligands, besideS, drawn)) || kinds.has('O') && (DIOXO.has(SYMBOLS[z]) || z === 22 || z === 40 || z === 72 || z === 41 || z === 73 || (z === 25 && ligands.filter((l) => l === 'O').length === 3));
  // (and a peroxide beside sulfides alone, MoS2(O2))
  const pair = (l: string) => POLYCHALCOGENIDE.test(l) || (l === 'O2' && [...kinds].every((k) => k !== 'O' && CHALCOGENS.has(k)));
  const xOf = (l: string) => (pair(l) ? 2 : undefined) ?? SPELLED_ANIONS[l] ?? ((oxoMetal || nitrido) && !HALOGENS.has(elementNumber(l) ?? 0) ? (isImido(SYMBOLS[z], l) ? 2 : labelClass(l, 1, 0).x) : 1);
  const besides = ligands.reduce((t, l) => t + (kinds.has(l) ? 0 : xOf(l)), 0);
  // (each ligand that isn't a bare one is checked; an alkyl or aryl, one X joined by its carbon, may be beside them as a halide may: ReO3Me,
  // methyltrioxorhenium, is Re(VII); and an anion written out, SPELLED_ANIONS: VOSO4, vanadyl
  // sulfate, is V(IV) (Greenwood & Earnshaw, 2nd ed., 1997, ch. 22); and a hydroxide: K2[OsO2(OH)4], potassium
  // osmate, is Os(VI) (ibid., ch. 25))
  if (!oxoMetal && !nitrido && ligands.some((l) => !kinds.has(l) && SPELLED_ANIONS[l] === undefined && !pair(l) && l !== 'OH' && !HALOGENS.has(elementNumber(l) ?? 0) && !carbonX(l))) return false;
  if (!['O', 'N', 'P'].some((l) => kinds.has(l)) && bare.length === 2 && !besides && g >= 7 && g <= 10 && z !== 43 && z !== 75 && z !== 78) return false;
  // (Cu(III)/Au(III); Zn, Cd, Hg(II); and no more than the metal is known in, nickel's 4, not its group's 10)
  const highest = Math.min(g <= 10 ? g : g === 11 ? 3 : g === 12 ? 2 : g - 10, HIGHEST_STATE[SYMBOLS[z]] ?? 10);
  return bare.reduce((t, l) => t + lowestValence(elementNumber(l)!)!, 0) + besides + charge <= highest;
}

/**
 * A disulfide, or a longer chain of S, Se or Te, written in brackets on a metal, the (S2) of [MoO(S2)2]2− and the (S5) of Cp2Ti(S5): a 2− ion that
 * gives an X at each end (IUPAC Red Book 2005, table IX: disulfido(2−); Greenwood and Earnshaw, 2nd ed., 1997, section 15.2.1). Two sulfides are written without them.
 */
const POLYCHALCOGENIDE = /^(?:S|Se|Te)[2-6]$/;

/** The elements whose bare atoms on a metal are counted together, each X₂: oxide, sulfide, selenide and telluride. */
const CHALCOGENS: ReadonlySet<string> = new Set(['O', 'S', 'Se', 'Te']);

/**
 * Whether an S, Se or Te typed in a label of a metal of group `g` may be one group with the ligand written straight after it, not a
 * sulfide on the metal: the S2C2H4 of MoOS2C2H4, or the SO2 of W(CO)5SO2. Not before a halide, another sulfide or an anion written out.
 * Before an O it may be an SO or SO2 only beside a ligand that gives a pair, as on the low-valent metals that hold them, or one
 * drawn, which may give one, or on a metal of groups 8 to 14: WSOCl2 and [MoSOS2]2− are WOSCl2 and [MoOS3]2−.
 */
function chalcogenInGroup(g: number, ligands: string[], besideS: LabelParts['besideS'], drawn: boolean): boolean {
  return besideS.some(({ count, next }) => {
    if (next === 'O') return count === 1 && (g > 7 || drawn || ligands.some((l) => labelClass(l, 1, 0).l > 0));
    // (SSO3 is a thiosulfate)
    if (SPELLED_ANIONS[next] !== undefined) return count === 1 && next === 'SO3';
    const first = /^[A-Z][a-z]?/.exec(next)?.[0] ?? next, z = elementNumber(first);
    if (first === 'O') return count === 1;
    return !CHALCOGENS.has(first) && !namedClass(first) && !(z !== undefined && (HALOGENS.has(z) || isMetal(z)));
  });
}

/**
 * Whether a label is a group 4 or 5 metal's trisulfide, triselenide or tritelluride (TiS3, ZrS3, NbSe3): counted as M(IV) with
 * one S²⁻ (X₂) and one S₂²⁻ (an X from each S), as metalOxide draws it (S. Furuseth et al., Acta Chem. Scand. 1975, A29, 623).
 */
function disulfideBeside(z: number, ligands: string[]): boolean {
  return (groupNumber(z) === 4 || groupNumber(z) === 5) && ligands.length === 3 && ligands.every((l) => l === ligands[0]) && ['S', 'Se', 'Te'].includes(ligands[0]);
}

/** A ligand written in a metal label that is an alkyl or aryl (Me, Ph, CH3): one X joined by a carbon. */
function carbonX(label: string): boolean {
  if (elementNumber(label) !== undefined || namedClass(label) || ligandByAbbr(label)) return false;
  const c = labelClass(label, 1, 0);
  const head = atomLabelGraph({ label }, 0)?.atoms[0];
  return c.l === 0 && c.x === 1 && !!head && !head.dummy && head.z === 6;
}

/**
 * Count the electrons of every metal in the structures among `atoms`, a salt's atoms with their grouped
 * counterions: each structure that has a metal, once, in order, whichever structure's atom comes first (a
 * bromide drawn before its metal complex is not the one counted; outside review of PR #1250). `typedIons`: how many
 * text boxes are anions of the salt.
 */
export function countSaltElectrons(doc: Doc, atoms: Iterable<number>, typedIons = 0): MetalCount[] {
  const list = [...atoms];
  // (the structures among the atoms, each once: a bare metal ion has counterions when there is more than one)
  const seen = new Set<number>();
  let structures = 0;
  for (const id of list) {
    if (seen.has(id)) continue;
    structures++;
    for (const x of doc.fragmentOf(id)) seen.add(x);
  }
  const done = new Set<number>();
  const out: MetalCount[] = [];
  for (const id of list) {
    if (done.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const x of frag) done.add(x);
    // (a counterion joined by an ionic bond is in the same structure)
    const ionic = [...frag].some((x) => isMetalAtom(doc.atoms.get(x)) && (doc.adj.get(x) ?? []).some((bid) => {
      const b = doc.bonds.get(bid), o = b?.display === 'ionic' ? doc.atoms.get(b.a1 === x ? b.a2 : b.a1) : undefined;
      return !!o && (ionCharge(o) < 0 || (!o.group && typedIonCharge(o) < 0));
    }));
    // (only a d-block metal: no d0 line for the Na+ of a sodium salt, nor 18 electrons for the aluminum of [AlCl4]-, and one with
    // ligands, as the selected-complex count reads, or a bare ion that has counterions, Fe2+ with two Cl-, which is the complex-like
    // part of its salt; outside review of PR #1269)
    if ([...frag].some((x) => countedMetal(doc, x))) out.push(...countElectrons(doc, id).filter((c) => isTransitionCount(c) && (c.ligands.length > 0 || c.notes.includes(NO_ELECTRON_HERE) || structures > 1 || (ionCharge(doc.atoms.get(c.metal)!) > 0 && (ionic || typedIons > 0)))));
  }
  return out;
}

/** A metal's oxide with four oxygens or more, WO4 or [WO4]. */
const BARE_OXIDE = /^\[?[A-Z][a-z]?O[4-9]\]?$/;
/** Said of a metal whose label the count and the structure take apart differently (countedAsDrawn). */
const READ_TWO_WAYS = 'The ligands of this label can be read in more than one way. Put each ligand in parentheses.';
/** A label that names a nitrosyl, drawn straight or with its bond written: NO, N=O, N≡O. */
const NITROSYL_LABEL = /^(?:NO|N[=\u2261]O)$/;

/** Said of a metal that a nitrosyl over four or more gives no electron. */
const NO_ELECTRON_HERE = 'A nitrosyl over more than three metals gives its three electrons to three of them, and none here.';

/** Labels that read as M and a ligand but stand for something else: molecular sieves (MS). */
const NOT_GENERIC_M: ReadonlySet<string> = new Set(['MS']);

/**
 * What a count splits into other ligands than the structure has, in a label with no brackets round its ligands: after a
 * carboxylate, an acyl, a phosphite, a silyl, a stannyl, a chlorophosphine or an oxygen with its group in brackets
 * (PdO2CMeCOCl, PdO2CEtP(OBu)3), a methyl or silyl in brackets after an oxygen (Cp2NbO(Me), VO3(SiMe2Ph)), an alkoxysilyloxide
 * (PdOSiMe2OEt) and a diphosphine written out (PPh2(C2H4)PPh2Cl2).
 */
const SPLIT_OTHERWISE = /O2C(?:\([A-Z][A-Za-z\d]{0,20}\)|[^()[\]]){1,40}(?:P\(O|CO(?:Cl|Br|F|I|\()|S[in][A-Z(]|P(?:Ph|Me|Et|Cy)2(?:Cl|Br)|O\()|O2C[^()[\]]{1,40}\)\d?P\(O|(?:^|[^NC(])O\d?\((?:C(?:H[23]|\dH\d?[13579]\)|F|\()|Me|Et|Ph|Bn|Bz|[nist]?(?:Bu|Pr)|Si|Ge|Sn)|OSi(?:Me|Et|Ph)2O(?:Me|Et|Ph|CH3|[nist]?(?:Bu|Pr))|PPh2\(C\d{0,2}H\d{0,2}\)PPh2/;

/** The elements a metal's ligands are bonded to it by, one entry for each ligand (Cl, N+N, O), in order of name. */
function donorsOf(g: MiniGraph, m: number): string[] {
  const seen = new Set<number>([m]), out: string[] = [];
  const at = new Map<number, { to: number }[]>();
  for (const b of g.bonds) for (const [x, y] of [[b.a, b.b], [b.b, b.a]]) { const l = at.get(x); if (l) l.push({ to: y }); else at.set(x, [{ to: y }]); }
  for (const { to } of at.get(m) ?? []) {
    if (seen.has(to)) continue;
    const donors = new Set<string>(), queue = [to];
    seen.add(to);
    // bounded: each atom of the label is taken once
    while (queue.length) {
      const k = queue.pop()!;
      for (const n of at.get(k) ?? []) {
        if (n.to === m) donors.add(g.atoms[k].dummy ? '*' : SYMBOLS[g.atoms[k].z]);
        else if (!seen.has(n.to)) { seen.add(n.to); queue.push(n.to); }
      }
    }
    out.push([...donors].sort().join('+'));
  }
  return out.sort();
}

/** Whether the ligands counted from a metal's label can be those of its structure: false where they are bonded by other atoms, in the spellings the count is known to split otherwise. `drawnBonds`: the valence of the metal's bonds to other atoms of the drawing. */
function countedAsDrawn(a: Atom, parts: LabelParts, drawnBonds: number): boolean {
  if (!a.label) return true;
  const text = plainLabel(a.label).text;
  // (a silyl ether taken for an O with a tritium, PdO2CMeOTMS; and two phosphine oxides with a group left of a porphyrin's
  // carboxylate or hydroperoxide, (PPh3)2ClFeTPPO2CMe)
  if (parts.ligands.includes('OT') && /[^(]OT[A-Z]/.test(text)) return false;
  if (parts.ligands.filter((x) => x === 'TPPO').length > (text.match(/\(TPPO\)/g) ?? []).length && /TPPO2(?:H(?!\d)|C(?:Me|Et|Ph|Bn|[nist]?(?:Bu|Pr)|Br|[HCFI\d(]))/.test(text)) return false;
  // (an oxide of a metal that has no such oxide, WO4 or FeO4 without its charge: not read as a structure, so with no count either)
  if (!a.charge && !/[-−+⁺⁻]/.test(a.label) && BARE_OXIDE.test(text) && !labelGraph(text, 0)) return false;
  if (!SPLIT_OTHERWISE.test(text)) return true;
  let label = a.label.replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050)); // (lowered counts as plain digits)
  if (parts.counter.length) {
    // (the complex of a salt alone: a counterion with no brackets is on the metal in the structure, and beside it in the count)
    const last = parts.counter[parts.counter.length - 1].name, inner = /^[A-Za-z\d]{0,20}\[(.*)\][^\][]{0,40}$/.exec(text)?.[1] ?? (text.endsWith(last) ? text.slice(0, -last.length) : ''), q = parts.counter.reduce((t, c) => t + c.minus, 0);
    if (!inner) return true;
    label = `[${inner}]${Math.abs(q) > 1 ? Math.abs(q) : ''}${q < 0 ? '-' : '+'}`;
  }
  const drawn = atomLabelGraph({ ...a, label }, drawnBonds), m = drawn?.atoms.findIndex((x) => x.z === parts.z) ?? -1;
  // (a label with no structure, or a salt's metal with no bonds)
  if (!drawn || m < 0 || !drawn.bonds.some((b) => b.a === m || b.b === m)) return true;
  const counted: string[] = [];
  for (const name of parts.ligands) {
    if (name === 'H') continue; // (hydrogens on a metal are no atoms of the structure)
    const one = labelGraph(`${SYMBOLS[parts.z]}(${name})`, 0), at = one?.atoms.findIndex((x) => x.z === parts.z) ?? -1;
    if (!one || at < 0) return false;
    pushAll(counted, donorsOf(one, at));
  }
  return counted.sort().join(' ') === donorsOf(drawn, m).join(' ');
}

/**
 * Whether one ligand name read off a generic metal's label (metalLabelParts) is a ligand: a known
 * abbreviation, ligand or anion, a stand-in (X, L, Ln, R), or atoms none of them a metal, each with
 * its count (CO, PPh3, OCH3), any of them an R group (PR3, OR).
 */
function readsAsLigand(name: string): boolean {
  if (namedLigand(name)) return true;
  let rest = name;
  while (rest) {
    const known = knownGroupAt(rest);
    if (known) { rest = rest.slice(known.length).replace(/^\d+/, ''); continue; }
    const r = /^R['′]*(?![a-z])\d*/.exec(rest);
    if (r) { rest = rest.slice(r[0].length); continue; }
    const t = /^([A-Z][a-z]?)(\d*)/.exec(rest);
    const z = t ? elementNumber(t[1]) : undefined;
    if (!t || z === undefined || isMetal(z)) return false;
    rest = rest.slice(t[0].length);
  }
  return true;
}

/** Whether a whole ligand name is one by itself: a stand-in, a halide, hydride or hydroxide, or a name in the ligand or abbreviation tables. */
const namedLigand = (name: string): boolean => /^(?:X|L|Ln|R|H|OH)$/.test(name) || HALOGENS.has(elementNumber(name) ?? 0)
  || SPELLED_ANIONS[name] !== undefined || !!namedClass(name) || !!ligandByAbbr(name) || NICKNAMES[name] !== undefined;

/** The note of each structure among these atoms whose count is not shown as its metal's label can be read in two ways (selectedComplex and countSaltElectrons leave a metal with no ligands out). */
export function twoWayNotes(doc: Doc, atoms: Iterable<number>): string[] {
  const seen = new Set<number>(), out: string[] = [];
  for (const id of atoms) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const x of frag) seen.add(x);
    if (![...frag].some((x) => doc.atoms.get(x)?.label && countedMetal(doc, x))) continue;
    if (!out.length && countElectrons(doc, id).some((c) => isTransitionCount(c) && !c.ligands.length && c.notes.includes(READ_TWO_WAYS))) out.push(READ_TWO_WAYS);
  }
  return out;
}

/**
 * Notes for the selected atoms whose label is a generic metal written with its ligands (MCl2,
 * M(PPh3)4, [M]Cl2): the count leaves them out, as M names no one metal, and the note says so and
 * how to have them counted. Abbreviations that start with M (Me, Mes, MOM) are no such label.
 */
export function genericMetalNotes(doc: Doc, atoms: Iterable<number>): string[] {
  const ids = [...atoms], out = twoWayNotes(doc, ids);
  for (const id of ids) {
    const label = doc.atoms.get(id)?.label?.trim();
    if (!label || NICKNAMES[label] !== undefined) continue;
    // (not a group that starts with M, MOM, MEM, MMTr, MPM, MTBE, MIDA, MVK (isMetalLabel), one
    // whose name starts the label (MOMO, MOMCl), molecular sieves (MS) or the like)
    if (!isMetalLabel(labelAsRead(label, false)) || nicknameAt(label) || NOT_GENERIC_M.has(label)) continue;
    const m = /^(?:\[M\]|(\[?)M)(?![a-z\]])(.+)$/.exec(label);
    // (read for its ligands as if a real metal stood there: only a label that is M and ligands,
    // each an abbreviation or non-metal atoms, so MCPBA, with an "A", and MW, M and W, are none)
    const parts = m ? metalLabelParts((m[1] ?? '') + 'Pd' + m[2]) : null;
    if (!parts?.ligands.length || !parts.ligands.every(readsAsLigand)) continue;
    // (and written as ligands are, with brackets or counts, or each a ligand's name: letters that only
    // happen to be non-metal symbols, MOPS or MPS, are another abbreviation)
    if (!/[([\d]/.test(m![2]) && !parts.ligands.every(namedLigand)) continue;
    const note = `The label ${label} names no one metal (M), so its electrons aren't counted. Type the metal's symbol in its place to count them.`;
    if (!out.includes(note)) out.push(note);
  }
  return out;
}

/** Whether two groups have the same heavy atoms, whatever their charges and hydrogens. */
function sameHeavyAtoms(p: MiniGraph | null, q: MiniGraph): boolean {
  const list = (g: MiniGraph) => g.atoms.map((x) => x.z).filter((z) => z !== 1).sort((x, y) => x - y).join();
  return !!p && list(p) === list(q);
}

/** Whether two groups with the same heavy atoms have as many rings and atoms with multiple bonds: Cp and a cyclopentadienide, not a pentyl, pentadienyl, cyclopentenyl or cyclopentyl anion. */
function asUnsaturated(p: MiniGraph | null, q: MiniGraph): boolean {
  const heavy = (g: MiniGraph) => g.bonds.filter((b) => g.atoms[b.a].z !== 1 && g.atoms[b.b].z !== 1);
  const flat = (g: MiniGraph) => new Set(heavy(g).flatMap((b) => (b.order > 1 ? [b.a, b.b] : []))).size;
  // (the carbon with the charge has a multiple bond when the ring is drawn with aromatic bonds only)
  return !!p && heavy(p).length === heavy(q).length && Math.abs(flat(p) - flat(q)) <= 1;
}

/**
 * Whether a kept group is a cyclopentadienide joined through its ring: one of its five ring carbons
 * with the charge and two C=C or an aromatic ring, whatever is on the ring, and the atom the bond
 * is on (`from`) one of the five. A ring hanging off a group joined by another atom, the phosphorus
 * of P(C)(C)C[C-]1C=CC=C1, is no ring ligand, whatever the label over it says.
 */
function ringAnion(g: MiniGraph, from: number): boolean {
  // (each neighbor once, however many bonds a damaged file draws between two atoms, and no carbon with more than four:
  // the search for a ring of five went round every one of them, for minutes)
  const on = g.atoms.map(() => new Set<number>()), dbl = g.atoms.map(() => new Set<number>());
  for (const b of g.bonds) if (g.atoms[b.a]?.z === 6 && g.atoms[b.b]?.z === 6) {
    on[b.a].add(b.b); on[b.b].add(b.a);
    if (b.order >= 1.5 && b.order <= 2) { dbl[b.a].add(b.b); dbl[b.b].add(b.a); }
  }
  const flat = (ring: number[]): boolean => ring.every((i) => g.atoms[i].charge === -1 || ring.some((n) => dbl[i].has(n)));
  const round = (at: number, path: number[]): boolean => {
    if (on[at].size > 4) return false;
    return path.length === 5 ? on[at].has(path[0]) && path.includes(from) && flat(path) : [...on[at]].some((n) => !path.includes(n) && round(n, [...path, n]));
  };
  return g.atoms.some((x, i) => x.z === 6 && x.charge === -1 && round(i, [i]));
}

/** Whether the N of M–C≡N has a group of its own, drawn or in its label (NMe): an isocyanide, not a cyanide, also one that bridges to another metal or a borane or takes a hydrogen bond. */
function holdsGroup(doc: Doc, n: Atom): boolean {
  // (or an R, which has no element, as a metal's label [Cu] or MLn can have none)
  const group = (z: number | undefined) => !z || z === 1 || z === 6 || z === 14;
  if (n.label) { const g = atomLabelGraph(n, 3); return !!g && g.atoms[0].z === 7 && g.bonds.some((b) => (b.a === 0 && group(g.atoms[b.b].z)) || (b.b === 0 && group(g.atoms[b.a].z))); }
  return (doc.adj.get(n.id) ?? []).some((id) => { const b = doc.bonds.get(id)!; const o = doc.atoms.get(b.a1 === n.id ? b.a2 : b.a1)!; return b.order === 1 && !outsideValence(b) && !(o.label && isMetalLabel(o.label)) && group(firstElement(o, 1)); });
}

/** The class a ligand's label stands for (acac LX), when its name is that ligand's: undefined for a name over some other group (countElectrons). */
function knownClass(a: Atom): { l: number; x: number; hapto?: number } | undefined {
  if (!a.label) return undefined;
  // (these names have no structure to compare a kept group with, so the group itself is read, by the last rule here)
  const asClass = a.group && DIANION_NAMES.has(a.label) ? undefined : namedClass(a.label);
  const lib = asClass ? undefined : ligandByAbbr(namedBipyridine(a.label));
  const cls = asClass ?? (lib && { l: lib.l, x: lib.x, ...(lib.hapto ? { hapto: lib.hapto } : {}) });
  const minus = a.group ? -ionCharge({ ...a, charge: 0 }) : 0;
  // (one kept with fewer charges than its X, salen with one OH left, gives that many X; the OH gives a lone pair)
  if (cls && !cls.hapto && minus > 0 && minus < cls.x && sameDonorAtoms(a)) return { l: cls.l + cls.x - minus, x: minus };
  // (one that gives a single X only over its anion, OAc over [O-]C(C)=O: over acetic acid it gives a lone pair)
  if (cls && (nameStandsForGroup(a) || (!cls.hapto && (cls.l + cls.x > 1 || (!cls.l && minus > 0)) && sameDonorAtoms(a)))) return cls;
  const kept = minus > 0 ? atomLabelGraph(a, 0) : null;
  if (!kept) return undefined;
  // (a ligand kept as its anion, Cp over [CH-]1C=CC=C1, is that ligand, L₂X)
  if (cls && cls.x === minus && sameHeavyAtoms(labelGraph(a.label), kept) && (!cls.hapto || asUnsaturated(labelGraph(a.label), kept))) return cls;
  // (nor need a Cp's group be bare: Cp over a methyl- or trimethylsilylcyclopentadienide)
  if (cls?.hapto === 5 && cls.x === minus && ringAnion(kept, 0)) return cls;
  // (any other anion joined by its charged atom, O2CMe, OMs, CN or NMe2, gives the one X it gives drawn out on the same bond)
  // (so does an alkyl under a ring ligand's name, Cp over a pentyl anion)
  return minus === 1 && kept.atoms[0]?.charge === -1 && (!cls?.hapto || kept.bonds.every((b) => b.order === 1) || (sameHeavyAtoms(labelGraph(a.label), kept) && !asUnsaturated(labelGraph(a.label), kept))) ? { l: 0, x: 1 } : undefined;
}

/** Whether a label on one line to a metal has a − typed at its end that is another atom's than the one on the metal: the carboxylate's of OCH2CO2−, the sulfonate's of PPh2C6H4SO3−. */
function typedAway(doc: Doc, a: Atom): boolean {
  // (its − typed first, ⁻O2C)
  const last = a.label && !a.charge ? signLast(a.label.trim()) : null;
  if (last) a = { ...a, label: last };
  // (an element and a number too large to be its count or its charge, O100−, is neither)
  if (a.charge || a.group || !a.label || a.label.length > 40 || !/[^\d⁰¹²³⁴⁵⁶⁷⁸⁹+\-−⁺⁻][₀-₉\d]*[-−⁻]$/.test(a.label.trim()) || /^[A-Z][a-z]?\d{2,}[-−⁻]$/.test(a.label.trim())) return false;
  const own = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b) || b.display === 'dative');
  if (own.length !== 1 || own[0].beginAttach || own[0].endAttach || !isMetalAtom(doc.atoms.get(own[0].a1 === a.id ? own[0].a2 : own[0].a1)!)) return false;
  const g = atomLabelGraph(a, 1), bare = a.label.trim().replace(/[-−⁻]$/, '');
  if (!g || g.atoms.length < 2 || g.atoms[0].charge || g.atoms.some((x) => isMetal(x.z)) || netCharge(g) !== -1) return false;
  // (as with the − beside it, or on a phosphine or amine that gives its pair: not OCH2CO2Me−, whose − is the oxygen's on the metal)
  return chargeAway(doc, { ...a, label: bare, charge: -1 }) || isOxyanion(bare) || labelDonates(bare, 0);
}

/** Whether the − beside a label on one single line to a metal is another atom's than the one on the metal: the carboxylate's of CH2CO2, the boron's of CH2BF3. */
function chargeAway(doc: Doc, a: Atom): boolean {
  if (a.charge !== -1 || a.group || !a.label || a.label.length > 40) return false;
  const own = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b) || b.display === 'dative');
  if (own.length !== 1 || own[0].order !== 1 || outsideValence(own[0]) || own[0].beginAttach || own[0].endAttach) return false;
  if (!isMetalAtom(doc.atoms.get(own[0].a1 === a.id ? own[0].a2 : own[0].a1)!)) return false;
  const g = labelGraph(plainLabel(a.label).text, 1);
  // (a carbon chain's or an alkoxide's: a sulfate, nitrate or the like is an oxyanion held by its oxygen, given-pairs.ts)
  if (!g || g.atoms.length < 2 || g.atoms.some((x) => x.charge || isMetal(x.z)) || isOxyanion(a.label)) return false;
  const used = g.atoms.map((_, k) => (k ? 0 : 1) + valenceOfBonds(g.bonds.filter((x) => x.a === k || x.b === k).map((x) => x.order)));
  return negativeChargeSite(g.atoms, used, 0, -1, undefined, g.bonds) > 0;
}

/**
 * The charge of the anion kept in a contracted ligand counted by its name (acac over [O-]C(C)=CC(C)=O), one for
 * each bond it shares at most: the X it gives is that charge, so the metal's own + is not counted on top of it.
 */
function keptAnion(a: Atom): number {
  const x = a.group ? knownClass(a)?.x ?? 0 : 0;
  return x ? Math.max(-x, Math.min(0, ionCharge({ ...a, charge: 0 }))) : 0;
}

/**
 * Whether an atom is a metal to count: one isMetalAtom takes for it, or a label on its own of a complex whose metal is not
 * its first element, after a cation or its ligands in square brackets ((NH4)2[PtCl6], (NH4)2CrO4, H[AuCl4], [Cp2Fe]PF6) or after its halides (Cl2Pt(NH3)2).
 */
function countedMetal(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  if (a?.label && !a.charge && sanitizeEcount(a.ecount)?.charge === undefined && GROUP_IN_BRACKETS.test(splitBeside(a.label.trim()).main)) return false;
  // (nor a contracted group's: its name need not say what is on the metal)
  // (typed with lowered digits, Cp₂Fe is Cp2Fe)
  if (isMetalAtom(a) || (a?.label && !a.group && /[₀-₉]/.test(a.label) && isMetalAtom({ ...a, label: plainLabel(a.label).text }))) return !(a?.label && (a.group || NICKNAMES[a.label]));
  const text = a?.label ? plainLabel(a.label).text.trim() : '', first = !!groupsFirst(text);
  if (!a?.label || !(first || a.label.includes('[') || /^(?:NH4|\(NH4\)[2-9]?)(?=[A-Z])/.test(text) || bracketedSalt(text)) || a.group || a.multi || (doc.adj.get(id) ?? []).some((bid) => !outsideValence(doc.bonds.get(bid)!))) return false;
  const parts = metalLabelParts(a.label);
  return !!parts && (parts.sealed || first) && isMetal(parts.z) && parts.ligands.length > 0;
}

/**
 * Count the electrons of every metal in the structure containing `atomId`. Metals of the f-block,
 * and "M" or other labels that don't name one metal, are left out.
 */
export function countElectrons(doc: Doc, atomId: number): MetalCount[] {
  const frag = doc.fragmentOf(atomId);
  const metals = [...frag].filter((id) => countedMetal(doc, id)).sort((a, b) => a - b);
  if (!metals.length) return [];
  const isMetalId = new Set(metals);

  // each atom's nearest metal (fewest bonds away), which its charge is counted against
  const near = new Map<number, number>();
  const queue: [number, number][] = metals.map((m) => [m, m]);
  for (const m of metals) near.set(m, m);
  while (queue.length) {
    const [id, m] = queue.shift()!;
    for (const n of neighbours(doc, id)) {
      if (near.has(n) || !frag.has(n)) continue;
      near.set(n, m);
      queue.push([n, m]);
    }
  }
  // (a charge typed in a label that is just an element, O− or N3−, as one drawn on the atom: the
  // bare atom it is read as below (bareLabelElement); a group's typed charge, CH3CO2−, stays the
  // label's, as it gives its pair)
  // (a metal's own, or else the one typed in its label, PdCl3−, when it is clear)
  const metalCharge = new Map(metals.map((m) => {
    const a = doc.atoms.get(m)!;
    // (a charge typed raised, square brackets or a geometry before the complex, as the label reader reads them)
    const plain = a.label && !a.group ? plainLabel(labelAsRead(a.label, false)) : undefined;
    return [m, unclearCharge(a) ? 0 : !a.charge && plain?.charge !== undefined ? plain.charge : ionCharge(a.label ? { ...a, label: plain?.text ?? a.label.trim() } : a)];
  }));
  const keptAnions = new Map([...frag].flatMap((id) => { const a = doc.atoms.get(id)!; return a.group && !isMetalId.has(id) ? [[id, keptAnion(a)] as const] : []; }));
  // (and one typed on a labeled carbon of a ring held by its middle, or by a line to each atom, the CH− or CMe− of a Cp)
  const inRingOn = (id: number) => { const spokes = doc.haptoWritten(id)?.spokes; return !!doc.centresOf.get(id)?.length || (!!spokes?.size && (doc.adj.get(id) ?? []).some((bid) => spokes.has(bid))); };
  // (superoxide on a metal has its − however it is typed, O2⁻ as O2 with −1; a peroxide or disulfide gives its pair with the charge on its atoms: drawn, not counted against the metal)
  const ionOn = (id: number): Atom | null => { const a = doc.atoms.get(id); return a && !isMetalId.has(id) ? ionOnMetal(doc, a) : null; };
  const typedCharge = (id: number, a: Atom) => (!a.label ? 0 : bareLabelElement(a) !== null ? ionCharge(a) : inRingOn(id) ? ringCarbonCharge(a) : 0);
  // (and a − beside a label whose far end takes it, CH2CO2 or CH2BF3, is that end's, away from the metal)
  const away = new Set([...frag].filter((id) => !isMetalId.has(id) && (chargeAway(doc, doc.atoms.get(id)!) || (typedAway(doc, doc.atoms.get(id)!) && !carboxylateOnMetal(doc, doc.atoms.get(id)!)))));
  // (a charge that a ring's or chain's atom has of its own beside the ligand's, the C⁻ of a ferrocene that lost a proton: drawn, not counted against the metal)
  const beside = new Set([...frag].filter((id) => doc.atoms.get(id)!.charge && doc.haptoWritten(id)?.beside.has(id)));
  const chargeAt = (id: number) => { const a = doc.atoms.get(id); const ion = ionOn(id); return ion ? ion.charge : metalCharge.get(id) ?? (!a || away.has(id) || beside.has(id) || carboxylateOnMetal(doc, a) ? 0 : (a.charge || typedCharge(id, a)) + (keptAnions.get(id) ?? 0)); };
  /** The metals an atom is bonded to by a bond that counts (not an ionic or partial contact). */
  const boundMetals = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) || b.display === 'dative').map((b) => (b.a1 === id ? b.a2 : b.a1)).filter((n) => isMetalId.has(n));
  /** The complex's charge as drawn, every charge on it added up, by metal: what the Charge box shows. */
  const drawn = new Map<number, number>(metals.map((m) => [m, 0]));
  /** The part of it counted against the metal (see `metalSide` below): what the oxidation state and the count use. */
  const counted = new Map<number, number>(metals.map((m) => [m, 0]));
  const count = (into: Map<number, number>, m: number | undefined, q: number) => { if (m !== undefined && q) into.set(m, into.get(m)! + q); };
  // (a CO2 or CS2 with its −, typed or beside it, has the charge on an oxygen or sulfur, away from the metal: drawn, not counted against it)
  const anion = (a: Atom) => carboxylateOnMetal(doc, a.charge || (a.label?.length ?? 0) > 12 || !/^[-−⁻]?[CSO][A-Z]?[23]/.test(a.label?.trim() ?? '') ? a : { ...a, charge: labelCharge(a.label) });
  // (such an anion's on the metal its bond is to, not on a counter-ion as near)
  for (const id of frag) { const own = away.has(id) || anion(doc.atoms.get(id)!); count(drawn, own ? boundMetals(id)[0] : near.get(id), own ? -1 : beside.has(id) ? doc.atoms.get(id)!.charge : ionOn(id)?.charge === 0 ? -2 : chargeAt(id)); }

  const rows = new Map<number, LigandCount[]>(metals.map((m) => [m, []]));
  const add = (metal: number, given: Omit<LigandCount, 'neutral' | 'ionic' | 'count' | 'mm' | 'type' | 'auto'> & { mm?: number }): LigandCount => {
    // (a type set by hand for one of these while it was counted as one X, or as L, still holds)
    const was = given.l || given.x !== 2 ? undefined : DIANION_NAMES.has(given.name) || MALONATES.includes(given.name) ? (given.name.startsWith('CH2(') ? 'L' : 'X') : undefined;
    const row = was ? { ...given, setBy: was } : given;
    const e = electronsOf(row.l, row.x);
    const type = typeCode(row.l, row.x, row.z, row.mm);
    const r: LigandCount = { mm: 0, ...row, neutral: e.neutral + (row.mm ?? 0), ionic: e.ionic + (row.mm ?? 0), count: 1, type, auto: type };
    rows.get(metal)!.push(r);
    return r;
  };
  /** The O2 ligands typed in a metal's label, and whether an oxide is beside them (`peroxo`). */
  const oxygens = new Map<number, { peroxo: boolean; z: number; rows: LigandCount[] }>();
  /** Lone pairs given to a metal (one L each), by the atom giving them: an anionic ligand's are made X below. */
  const pairs: { atom: number; metal: number; row: LigandCount }[] = [];
  const pair = (atom: number, metal: number, name: string) => pairs.push({ atom, metal, row: add(metal, { name, l: 1, x: 0, z: 0 }) });
  /** X a ligand's charged atoms already give by their own bonds (or a charged η ring by its odd atom), by atom: that much of the charge is balanced already. */
  const xCredit = new Map<number, number>();
  const credit = (atom: number, x: number) => {
    const c = -chargeAt(atom);
    if (c > 0 && x > 0) xCredit.set(atom, Math.min(c, (xCredit.get(atom) ?? 0) + x));
  };
  /** The X rows each atom gives by its own bonds (for an oxide, sulfide or nitride, below). */
  const xRows = new Map<number, LigandCount[]>();
  /** The metals each atom gives those X to, once for each X: its charge is counted against them (a μ-OAc⁻'s against the metal it is X to). */
  const xMetals = new Map<number, number[]>();
  /** Atoms whose own charge is counted against the metal: those giving X by their own bonds, and an η ring's atoms. */
  const ownCounted = new Set<number>();
  /** Labels of ligands with an X that bridge metals, which each count the whole ligand (below), by atom: its charge is counted against each. */
  const wholeOn = new Map<number, { metals: number[]; x: number }>();
  const xSoFar = new Map<number, number>(metals.map((m) => [m, 0]));
  /** The metals with a nitrosyl drawn N=O on one single bond. */
  const bentRows = new Set<LigandCount>();
  /** Rows of a ligand kept as a group under a known ligand's name (Cp over a pentadienyl), which that name's own class counted before. */
  const keptUnderName = new Set<LigandCount>();
  const notes = new Map<number, string[]>(metals.map((m) => [m, []]));

  // ligands written into a metal's own label (PdCl2, Pd(PPh3)4)
  /** Metals whose label writes a salt, its complex with the counterions. */
  const saltish = new Set<number>();
  /** Those of them whose complex the label already fills, which nothing drawn on them adds to. */
  const saltWhole = new Set<number>();
  const groups = new Map<number, number>();
  /** The element each labelled metal is (its label's, not the atom's own number, which a label may leave at C). */
  const metalZ = new Map<number, number>();
  for (const m of metals) {
    const a = doc.atoms.get(m)!;
    let z = a.z;
    if (a.label) {
      // (only a label that starts with a metal: ClPd or ClAlEt2 is the metal written last, below, not a
      // chlorine with a Pd or Al ligand; outside review of PR #1318)
      const drawnBonds = (doc.adj.get(m) ?? []).reduce((t, id) => { const b = doc.bonds.get(id); return b && !outsideValence(b) ? t + joinValence(b) : t; }, 0);
      const read = metalLabelParts(nickelBeside(a) ?? a.label, !!a.charge || sanitizeEcount(a.ecount)?.charge !== undefined, drawnBonds, a.charge);
      const own = read && isMetal(read.z) ? read : metalLastParts(a.label);
      // (one counted otherwise than it is drawn is left as unread: no count that says something else than the structure)
      const parts = own && countedAsDrawn(a, own, drawnBonds) ? own : null;
      if (parts) z = parts.z;
      else {
        // a label that can't be read for its ligands but starts with a metal ([Pd], Pd-X) is counted
        // from its drawn bonds, with a note saying so; one that names no metal (M, [M], MLn) is left out
        // (or written with the metal last, Me2Al or Et2AlCl: the metal it is bonded by, as isMetalAtom and
        // the molfile writer read it)
        const head = NICKNAMES[a.label] ? undefined : labelGraph(plainLabel(a.label).text, 1)?.atoms[0];
        // (nor the potassium of an unread complex anion's salt, K2Cr2O7 or K2[Pd2Cl6])
        const text = plainLabel(labelAsRead(a.label, false)).text, { end } = leadingCations(text);
        if (!own && end && leadingMetal(text.slice(end)) !== null) continue;
        const lead = own?.z ?? leadingMetal(text) ?? (head && !head.dummy && isMetal(head.z) ? head.z : null);
        if (lead === null) continue;
        z = lead;
        notes.get(m)!.push(`The label ${a.label} isn't read for its ligands${unclearCharge(a) ? ' or its charge' : ''}.${chargeAt(m) ? ' The oxidation state and the count are those of the metal with the complex\'s charge and no ligands from the label.' : ''}`);
        if (own && !BARE_OXIDE.test(text)) notes.get(m)!.push(READ_TWO_WAYS);
      }
      metalZ.set(m, z);
      // (the complex has the charge opposite to its counterions', unless one is given beside the label)
      // (typed on the complex itself: the minus at the end of [Cu(MeCN)4]+PF6− is the counterion's)
      const q = parts?.charge ?? (parts?.counter.length ? parts.counter.reduce((t, c) => t + c.minus, 0) : undefined), typed = chargeAt(m);
      if (q !== undefined && (!typed || (parts?.charge !== undefined && !a.charge))) { metalCharge.set(m, q); count(drawn, m, q - typed); }
      if (parts?.counter.length) {
        saltish.add(m);
        const names = [...new Set(parts.counter.map((c) => c.name))].map(typeText);
        notes.get(m)!.push(`${names.join(' and ')} ${names.length > 1 ? 'are counted as counterions, not as ligands' : 'is counted as a counterion, not as a ligand'}.`);
        if (/\]I3(?![\d+\-−])/.test(plainLabel(a.label).text)) notes.get(m)!.push(parts.counter.some((c) => c.name === 'I3') ? 'I₃ is read as one triiodide.' : 'I₃ is read as three iodides. Type it as (I3) for one triiodide.');
      }
      if (parts?.beside.length) {
        const names = [...new Set(parts.beside)].map(typeText);
        notes.get(m)!.push(`${names.join(' and ')} after the dot ${names.length > 1 ? 'are' : 'is'} left out of the count.`);
      }
      // (the charge set by hand, where there is one)
      const net = sanitizeEcount(doc.atoms.get(m)!.ecount)?.charge ?? chargeAt(m);
      const oxo = parts ? labelOxo(parts, net, !!doc.adj.get(m)?.length) : false;
      const beside = (parts?.ligands ?? []).map((l) => (l === 'O2' || POLYCHALCOGENIDE.test(l) || elementNumber(l) === 8 || isImido(SYMBOLS[z], l) || (oxo && CHALCOGENS.has(l)) ? 2 : labelClass(l, 1, 0).x)).reduce((t, x) => t + x, 0);
      const peroxo = oxo && !!parts?.ligands.includes('O') && beside + net <= (groupNumber(z) ?? 0) && (groupNumber(z) ?? 0) <= 7;
      const trisulfide = !!parts && !chargeAt(m) && disulfideBeside(z, parts.ligands);
      for (const [k, lig] of (parts?.ligands ?? []).entries()) {
        const lz = elementNumber(lig);
        const c = (oxo || (trisulfide && !k)) && lz !== undefined && BARE_ION[lz] ? { l: 0, x: lowestValence(lz)!, hapto: undefined }
          // (an O2 beside an oxide is a peroxide, X₂: CrO(O2)2 is Cr(VI) (Greenwood & Earnshaw, 2nd ed., 1997, ch. 23))
          // (and so is one in a neutral complex, Ti(O2) or Pt(O2)(PPh3)2, as the label is drawn)
          // (NCN alone on a metal is cyanamide, NCN²⁻, as its formula is read, not a pincer ligand: Zn(NCN))
          : lig === 'NCN' && parts!.ligands.length === 1 && !chargeAt(m) && (doc.adj.get(m) ?? []).every((id) => outsideValence(doc.bonds.get(id)!)) ? { l: 0, x: 2, hapto: undefined }
          : lig === 'O2' && (peroxo || !neutralO2(z, chargeAt(m), beside)) ? { l: 0, x: 2, hapto: undefined } : isImido(SYMBOLS[z], lig) || POLYCHALCOGENIDE.test(lig) ? { l: 0, x: 2, hapto: undefined } : labelClass(lig, parts!.orders[k], 0);
        const row = add(m, { name: lig, l: c.l, x: c.x, z: 0, hapto: c.hapto });
        // (its type set by hand while it was counted as a neutral ligand, on a main-group metal with a charge, still holds)
        if (lig === 'O2' && chargeAt(m) && !peroxo && !neutralO2(z, chargeAt(m), beside)) row.setBy = 'L';
        if (lig === 'O2') oxygens.set(m, { peroxo, z, rows: [...(oxygens.get(m)?.rows ?? []), row] });
        xSoFar.set(m, xSoFar.get(m)! + c.x);
      }
      if (parts?.ligands.includes('S2O3')) notes.get(m)!.push('Thiosulfate is counted as bonded by an S and an O. One bonded by its S alone gives two electrons fewer: set its type by hand.');
    }
    const g = groupNumber(z);
    if (g !== null) groups.set(m, g);
    // (what is drawn on a salt's label is left out only where the label's own complex is full: the
    // count its own ligands reach, against what that metal expects, 18 or 16 for square planar d⁸.
    // H2[PtCl6] and K2[PtCl4] are full, while a precursor such as [Rh(cod)]BF4 or K[PtCl3] is not,
    // and the phosphine drawn on that one is a ligand of its own)
    if (saltish.has(m) && g !== null) {
      const own = rows.get(m)!, ql = own.reduce((t, r) => t + r.l, 0), qx = own.reduce((t, r) => t + r.x, 0), qz = own.reduce((t, r) => t + r.z, 0);
      const q = metalCharge.get(m) ?? 0, valence = metalElectrons(g);
      if (valence + 2 * ql + qx - q >= expectedCount({ group: g, dn: valence - qx - q, l: ql, x: qx, z: qz }).value) saltWhole.add(m);
    }
  }

  /** A ligand bonded through the middle of these atoms to each of these metals: ηⁿ, X for an odd number of atoms, then L for each pair. */
  const eta = (atoms: number[], to: number[]) => {
    const n = atoms.length;
    // (an η³ carbonate, CO₃²⁻, is an anion at each end, X₂, not an allyl's LX; ends drawn as O⁻ pair
    // with those X already)
    if (carbonateChain(doc, atoms, chargeAt)) {
      for (const m of to) add(m, { name: 'η³-carbonate', l: 0, x: 2, z: 0, hapto: n });
      for (const r of atoms) { if (chargeAt(r) < 0) credit(r, to.length); ownCounted.add(r); }
      return;
    }
    // (an allene, C=C=C, is neutral and gives the pairs of its two π-bonds: no X)
    const allene = hapticAllene(doc, atoms);
    // (thiophene, furan, pyrrole: the heteroatom's lone pair makes three pairs, no X)
    const neutral = allene || neutralHeteroring(doc, atoms);
    const name = `η${sup(n)}-${n === 2 ? 'alkene' : allene ? (atoms.every((r) => doc.atoms.get(r)?.z === 6) ? 'allene' : 'heteroallene') : n === 3 ? 'allyl' : n === 5 ? neutral ? 'heteroarene' : 'C₅ ring' : n === 6 ? 'arene' : `C${sub(n)}`}`;
    for (const m of to) add(m, { name, l: allene ? 2 : neutral ? 3 : Math.floor(n / 2), x: neutral ? 0 : n % 2, z: 0, hapto: n });
    // (the X of a ring drawn with its charge, a C₅ ring with a C⁻, already pairs with that charge)
    const charged = atoms.find((r) => chargeAt(r) < 0);
    if (charged !== undefined && n % 2 && !neutral) credit(charged, to.length);
    // (only the ring's own atoms' charges: a carboxylate or an ammonium group on the ring takes or
    // gives the metal nothing, as in ferrocenecarboxylate)
    for (const r of atoms) ownCounted.add(r);
  };
  // (the same ligand drawn with a line from the metal to each of its atoms, Split Hapto Bond, counts the same)
  const onLines = new Set<number>();
  for (const l of lineLigands(doc, metals, frag)) {
    if (saltWhole.has(l.metal)) continue;
    const spokes = doc.haptoWritten(l.atoms[0])?.spokes;
    if (![...l.lines.values()].every((b) => spokes?.has(b.id))) continue;
    eta(l.atoms, [l.metal]);
    for (const b of l.lines.values()) onLines.add(b.id);
  }

  // (two joined atoms on partial bonds to the metal, an agostic C–H or an η²-arene split: they give it one pair,
  // as one bond to their middle does; not two metals of a cluster, nor two atoms parting in a transition state, on a partial bond themselves)
  for (const m of metals) {
    if (saltWhole.has(m)) continue;
    const partial = new Map<number, number>();
    for (const bid of doc.adj.get(m) ?? []) { const b = doc.bonds.get(bid)!; const o = b.a1 === m ? b.a2 : b.a1; if (b.order === PARTIAL && !onLines.has(bid) && !isMetalId.has(o)) partial.set(o, bid); }
    for (const id of partial.keys()) {
      const mates = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => (b.a1 === id ? b.a2 : b.a1)).filter((o) => partial.has(o));
      if (mates.length !== 1 || mates[0] < id) continue;
      const back = (doc.adj.get(mates[0]) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && partial.has(b.a1 === mates[0] ? b.a2 : b.a1));
      if (back.length !== 1) continue;
      eta([id, mates[0]], [m]);
      onLines.add(partial.get(id)!); onLines.add(partial.get(mates[0])!);
    }
  }

  // bonds to the metals, atom by atom (in order, so a bridging ligand's X goes to the metal with fewest so far)
  // (the nitrosyls over three metals or more last: which metals they give an electron goes by the X the others have, whatever was drawn first)
  const capping = (id: number): boolean => {
    const a = doc.atoms.get(id)!;
    return (a.z === 7 || !!a.label) && new Set(doc.neighbors(id).filter((n) => isMetalId.has(n.id)).map((n) => n.id)).size >= 3
      // (drawn N=O or N≡O, and typed either way: a capping nitrosyl is the same ligand however its bond is drawn)
      && (/^(?:NO|N[=≡]O)$/.test(a.label ?? '') || (!a.label && doc.neighbors(id).some((n) => n.z === 8 && (doc.bondBetween(id, n.id)?.order ?? 0) >= 2)));
  };
  const nonMetals = [...frag].filter((id) => !isMetalId.has(id)).sort((a, b) => a - b), caps = new Set(nonMetals.filter(capping));
  // (and after the bridges settled with a carboxylate: an O in the middle of Zn4O(OAc)6 makes up what those leave)
  const first = new Set(nonMetals.filter((id) => ordinaryBridge(doc, doc.atoms.get(id)!)));
  const donors = caps.size || first.size ? [...first, ...nonMetals.filter((id) => !caps.has(id) && !first.has(id)), ...caps] : nonMetals;
  for (const id of donors) {
    const a = doc.atoms.get(id)!;
    const drawnOn = (doc.adj.get(id) ?? []).filter((bid) => !onLines.has(bid)).map((bid) => doc.bonds.get(bid)!);
    // (a full salt written in a label, NH3 drawn on H2[PtCl6], has its complex counted as written: the
    // bonds drawn to it are left out of the count altogether, with a word for each metal they reach)
    for (const b of drawnOn) {
      const m = b.a1 === id ? b.a2 : b.a1;
      // (a hydrogen or ionic bond was never counted, so there is nothing to say of it)
      if (!saltWhole.has(m) || (outsideValence(b) && b.display !== 'dative')) continue;
      const said = 'The label writes a whole salt whose complex is full already, so what is drawn on it is not counted. To count it, write the complex without its counterions.';
      if (!notes.get(m)!.includes(said)) notes.get(m)!.push(said);
    }
    const all = drawnOn.filter((b) => !saltWhole.has(b.a1 === id ? b.a2 : b.a1));
    const toMetal = all.filter((b) => isMetalId.has(b.a1 === id ? b.a2 : b.a1));
    if (!toMetal.length) continue;
    const metalOf = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);

    // a variable attachment (a ring bonded to the metal by one of its atoms, which one not shown) is
    // an ordinary σ bond to that atom, an X ligand (an aryl on an aromatic ring, an alkenyl or an
    // alkyl on another), not a ring held by its middle; one drawn as a dative bond gives a lone pair
    // (L) as any dative bond does, below
    if (a.multi && a.variable) {
      const name = `σ-${variableRingKind(doc, a.ringOf ?? a.multi)}`;
      for (const b of toMetal) {
        if (outsideValence(b)) continue;
        add(metalOf(b), { name, l: 0, x: b.order, z: 0 });
        xSoFar.set(metalOf(b), xSoFar.get(metalOf(b))! + b.order);
      }
      // (the ring's own charge, a cyclopentadienide's C⁻, is on the atoms bonded to the metal, not
      // away from it: counted against the metal, and paired with the X, as for an η ring below)
      const ring = a.ringOf ?? a.multi;
      const charged = ring.find((r) => chargeAt(r) < 0);
      if (charged !== undefined) credit(charged, toMetal.filter((b) => !outsideValence(b)).length);
      for (const r of ring) ownCounted.add(r);
      for (const b of toMetal) {
        if (b.display !== 'dative') continue;
        if (b.a2 === metalOf(b)) pair(id, metalOf(b), name);
        else add(metalOf(b), { name: `${name} (acceptor)`, l: 0, x: 0, z: 1 });
      }
      continue;
    }
    // a ring or π-bond bonded through its middle
    if (a.multi) {
      // (an ionic or hydrogen bond to it is a contact, not a ligand, as at any atom)
      const on = toMetal.filter((b) => b.display !== 'ionic' && b.display !== 'hydrogen').map(metalOf);
      if (!on.length) continue;
      // (its charge is counted against a metal it is on, not one it only touches)
      // (as drawn too, where it was added up by the nearest metal)
      for (const r of a.multi) {
        if (on.includes(near.get(r)!)) continue;
        if (!anion(doc.atoms.get(r)!)) { count(drawn, near.get(r), -chargeAt(r)); count(drawn, on[0], chargeAt(r)); }
        near.set(r, on[0]);
      }
      eta(a.multi, on);
      continue;
    }
    // dative bonds: drawn from the atom giving the pair to the one taking it
    // (a nitrosyl over three metals or more with some or all of its lines dative has its three electrons in all, as with plain lines: capsMetals)
    // (metals it only touches, by an ionic or hydrogen bond, are none of them; a label NO is a nitrosyl's whatever atom a file gives it)
    const caps = !a.charge && new Set(toMetal.filter((b) => b.display !== 'ionic' && b.display !== 'hydrogen').map(metalOf)).size > 2
      && (a.label ? NITROSYL_LABEL.test(a.label) : a.z === 7 && all.some((b) => { const o = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!; return b.order >= 2 && b.order <= 3 && o.z === 8 && !o.label && !o.charge; }));
    const plain = toMetal.filter((b) => !outsideValence(b) || (caps && b.display === 'dative' && b.a1 === id));
    // (asked once for the atom, not for each of its bonds)
    const gives = a.label && plain.length < toMetal.length ? labelBridge(doc, a)?.gives : undefined;
    for (const b of toMetal) {
      if ((b.display !== 'dative' && b.display !== 'ionic') || plain.includes(b)) continue;
      // (a diazoalkane's N2 or N2O gives the metal its pair whichever way the arrow is drawn, or with an ionic bond, as it is saved and warned of: diatomicBridge)
      const given = gives === b.id;
      if (b.display === 'ionic' && !given) continue;
      const m = metalOf(b);
      const name = a.label ?? SYMBOLS[a.z] ?? '?';
      if (b.a2 === m || given) pair(id, m, name);
      else add(m, { name: `${name} (acceptor)`, l: 0, x: 0, z: 1 });
    }
    if (!plain.length) continue;

    // X as far as the atom has room for bonds, then L (a bridging Cl: X to one metal, L to the other);
    // the metals with fewest X so far get the X first
    const share1 = (name: string, room: number, bonds: Bond[]) => {
      // (a bridge among carboxylates between metals first to the metal that has its bond in a saved structure)
      const own = bonds.length > 1 ? ordinaryBridge(doc, doc.atoms.get(id)!) : undefined;
      const order = [...bonds].sort((p, q) => Number(q === own) - Number(p === own) || xSoFar.get(metalOf(p))! - xSoFar.get(metalOf(q))! || metalOf(p) - metalOf(q));
      let left = room;
      for (const b of order) {
        const m = metalOf(b);
        if (left >= b.order) {
          left -= b.order;
          const row = add(m, { name: b.order === 3 ? `≡${name}` : b.order === 2 ? `=${name}` : name, l: 0, x: b.order, z: 0 });
          xSoFar.set(m, xSoFar.get(m)! + b.order);
          credit(id, b.order);
          ownCounted.add(id);
          xRows.set(id, [...(xRows.get(id) ?? []), row]);
          xMetals.set(id, [...(xMetals.get(id) ?? []), ...Array<number>(Math.max(1, Math.round(b.order))).fill(m)]);
        } else pair(id, m, name);
      }
    };

    // (a nitrosyl over three metals or more, typed or drawn N=O: three electrons in all, one to each of three)
    const capsMetals = (name: string): boolean => {
      const caps = [...new Map(plain.map((b) => [metalOf(b), b])).values()];
      if (caps.length < 3 || plain.some((b) => b.order !== 1)) return false;
      // (those with the fewest X so far, then by where they are drawn, not by which line was drawn first)
      const place = (b: Bond) => doc.atoms.get(metalOf(b))!;
      caps.sort((p, q) => xSoFar.get(metalOf(p))! - xSoFar.get(metalOf(q))! || place(p).x - place(q).x || place(p).y - place(q).y);
      share1(name, 3, caps.slice(0, 3));
      for (const m of caps.slice(3).map(metalOf)) notes.get(m)!.push(NO_ELECTRON_HERE);
      return true;
    };

    // (an oxide's O typed as O is that atom)
    const oxide = all.some((b) => b.a2 === id && isOxideBond(doc, b));
    if (a.label && !oxide) {
      const others = all.filter((b) => !outsideValence(b) && !toMetal.includes(b)).reduce((s, b) => s + b.order, 0);
      // (superoxide or ozonide on a metal, M–O–O⁻, shares an electron; a peroxide or disulfide gives its pair)
      const ion = ionOn(id);
      if (ion) { for (const b of plain) if (ion.charge) share1(a.label, 1, [b]); else pair(id, metalOf(b), a.label); continue; }
      // (a group with a bond at each end, CH2CH2 or CONH: each end shares its electrons, X, as the molfile writer joins it)
      // (but a diazoalkane's N2 gives the metal a lone pair, L: diatomicBridge)
      const bridge = labelBridge(doc, a);
      if (bridge) { for (const b of plain) { if (b.id === bridge.gives) pair(id, metalOf(b), a.label); else share1(a.label, b.order, [b]); } continue; }
      // (a contracted label is read by the group it keeps first: its name stands for a class only
      // when the group is that ligand, or, for a chelate, has the same donor atoms: an iPr pincer
      // under the label PNP is still the three-site pincer; Ind over a propyl group is a σ-alkyl)
      // (a CO with a bond to another atom too is an acyl's C=O, X, not carbon monoxide: labelDonates)
      // (a diazo compound's anion shares its carbon's electron, X, as it is saved: diazoOnMetal)
      if (!others && !a.group && !a.charge && plain.length === 1 && isDiazoAnion(a.label)) { share1(a.label, 1, plain); continue; }
      const acyl = !!others && !a.group && isCarbonylLabel(a.label);
      // (a malonate drawn with a line from each of its two O gives one X by each)
      if (!acyl && !a.group && plain.length > 1 && DIANION_NAMES.has(a.label)) { for (const b of plain) share1(a.label, b.order, [b]); continue; }
      const known = acyl || (plain.length > 1 && DIANION_NAMES.has(a.label)) ? undefined : knownClass(a);
      if (known) {
        // A chelate of donors only (dppm, dppe) drawn to several metals gives its donors across them,
        // not all of them to each: L₂ over two metals is one L each (μ-dppm), over three one each as
        // well, as no bond drawn is left counting nothing. Which metal gets the extra donor of an odd
        // split goes by where the metals are drawn (left, then top), never by atom number. A label
        // with an X (acac, hfac, salen) can't be split without saying which metal gets the X, which
        // the drawing doesn't say, so each metal keeps the whole label, as before (to be confirmed by
        // the maintainer). The classes are the covalent bond classification's, J. Organomet. Chem.
        // 1995, 500, 127.
        const metals = [...new Set(plain.map(metalOf))];
        if (!known.hapto && !known.x && known.l >= 2 && metals.length >= 2) {
          const at = (m: number) => doc.atoms.get(m)!;
          metals.sort((p, q) => at(p).x - at(q).x || at(p).y - at(q).y || p - q);
          metals.forEach((m, i) => {
            const l = Math.max(1, Math.floor(known.l / metals.length) + (i < known.l % metals.length ? 1 : 0));
            add(m, { name: a.label!, ...known, l, z: 0 });
          });
          continue;
        }
        // (a one-X ligand bridging metals, μ-OAc or μ-OTf, is read as a bridging Cl is: X to one metal,
        // the metal with fewest X so far, and its lone pair, L, to the other, LX in all, as each of
        // its O gives one metal a bond; two bonds to one metal are its two O, LX; and one with a dative bond to another metal
        // has its X, and so its charge, on the metal of the plain bond)
        // (a bridging nitrosyl too, three electrons in all; one over three metals or more has given them when three have one each)
        if (NITROSYL_LABEL.test(a.label!) && known.l === 1 && known.x === 1 && capsMetals(a.label!)) continue;
        if (!known.hapto && (!known.l || NITROSYL_LABEL.test(a.label)) && known.x === 1 && toMetal.length >= 2 && plain.every((b) => b.order === 1)) { share1(a.label, 1, plain); continue; }
        for (const b of plain) { const row = add(metalOf(b), { name: a.label, ...known, z: 0, ...(known.x === 1 && !known.l && keptAnions.get(id) && (!nameStandsForGroup(a) || !(namedClass(a.label!) ?? ligandByAbbr(a.label!))) ? { setBy: 'L' } : {}) }); if (a.group) keptUnderName.add(row); xSoFar.set(metalOf(b), xSoFar.get(metalOf(b))! + known.x); credit(id, known.x); if (known.x) ownCounted.add(id); }
        if (known.x && metals.length > 1) wholeOn.set(id, { metals, x: known.x });
        continue;
      }
      // (a contracted label is read by the group it keeps, not its text; a label written with its
      // joining atom last, H2NCH2CH2 or HOCH2, from that atom, as labelDonates reads it: its C shares
      // an electron, X, and a chelate's second line is the N's lone pair, L)
      const kept = groupBeyondText(a), far = away.has(id), own = far || carboxylateOnMetal(doc, a), g = kept ? atomLabelGraph(a, 0) : far ? labelGraph(a.label, others + 1) : labelHeadGraph(own ? `${chargeAsUsual(a.label.trim()).replace(/[-−⁻]$/, '')}−` : a.label, others), q = own ? 0 : a.charge;
      const ext = others + plain.reduce((s, b) => s + joinValence(b), 0);
      // (lines joined together where one at a time can't be right, both at the N of H2NCH2CH2 or two to
      // a bridging CN: as the molfile writer joins them)
      const ends = metalEnds(doc, id);
      if (ends.size) {
        for (const b of plain) if (ends.get(b.id)?.gives) pair(id, metalOf(b), a.label);
        const own = plain.filter((b) => !ends.get(b.id)?.gives);
        if (own.length) share1(a.label, own.reduce((s, b) => s + b.order, 0), own);
        continue;
      }
      // (a metal's line to a later atom of the label joined as that atom's own bond (labelJoinAt), the O
      // of CH2CH(Me)O with a Cl on its CH2, shares an electron, X, as the molfile writer saves it,
      // whatever the label's first atom would give)
      if (!kept) {
        const later = plain.filter((b) => { const at = b.a1 === id ? b.beginAttach : b.endAttach; if (!at) return false; const j = labelJoinAt(a.label!, ext, at, joinValence(b), true); return !j.gives && !!j.k; });
        if (later.length) {
          share1(a.label, later.reduce((s, b) => s + b.order, 0), later);
          const rest = plain.filter((b) => !later.includes(b));
          if (!rest.length) continue;
          plain.splice(0, plain.length, ...rest);
        }
      }
      // (a ring's P or N typed as its letter is the one drawn without a label; and a phosphole's P=O or PMe2, a phosphorus(V) with all its
      // electrons in bonds, shares one with the metal, as one drawn with its two double bonds does)
      if (plain.length === 1 && plain[0].order === 1 && !a.charge && !a.radical && all.filter((b) => b.order === 1.5 && !outsideValence(b)).length === 2 && all.length === 3) {
        const at = g?.atoms[0], groups = g && at?.z === 15 && !at.charge ? (at.hCount ?? 0) + g.bonds.filter((x) => x.a === 0 || x.b === 0).reduce((t, x) => t + x.order, 0) : 0;
        if (groups === 2 || (/^[NP]$/.test(a.label.trim()) && givesRingPair(doc, id))) { share1(a.label, 1, plain); continue; }
      }
      if (!own && labelDonates(a.label, others, kept ? g : undefined)) { for (const b of plain) pair(id, metalOf(b), a.label); continue; }
      // (a metal's line to a later atom of the label that gives its lone pair, the N of CH2NH2 or the P
      // of CH2OH (labelJoinAt), is an L ligand, as the molfile writer saves it and Expand Label draws it)
      if (!kept) {
        const gives = plain.filter((b) => { const at = b.a1 === id ? b.beginAttach : b.endAttach; return !!at && labelJoinAt(a.label!, ext, at, joinValence(b), true).gives; });
        if (gives.length) {
          for (const b of gives) pair(id, metalOf(b), a.label);
          const rest = plain.filter((b) => !gives.includes(b));
          if (!rest.length) continue;
          plain.splice(0, plain.length, ...rest);
        }
      }
      const head = g?.atoms[0];
      const low = head && !head.dummy ? lowestValence(head.z, (head.charge ?? 0) + q) : undefined;
      // (a phosphole's PH or PMe, drawn with a circle, gives its pair as the P with its hydrogen drawn does)
      if (head?.z === 15 && plain.length === 1 && plain[0].order === 1 && !a.charge && !head.charge && !a.radical && all.filter((b) => b.order === 1.5 && !outsideValence(b)).length === 2 && g && (head.hCount ?? 0) + g.bonds.filter((x) => x.a === 0 || x.b === 0).length === 1) {
        const { room: r } = ringRoom(doc, id);
        if (r && r % 2 === 0) { pair(id, metalOf(plain[0]), a.label); continue; }
      }
      const inner = g ? valenceOfBonds(g.bonds.filter((x) => x.a === 0 || x.b === 0).map((x) => x.order), head?.z) + (head?.hCount ?? 0) : 0;
      // (past its lowest valence, up to its next one: a sulfonyl's S(=O)2R shares an electron, as labelDonates has it)
      // (a carbocation, CF3+, has no pair to give: its line is the bond it was drawn as)
      const room = low === undefined || (head!.z === 6 && (head!.charge ?? 0) + q > 0) ? plain.reduce((s, b) => s + b.order, 0) : low > inner + others ? low - inner - others : metalBondRoom(head!.z, inner + others, (head!.charge ?? 0) + q) ?? 0;
      if (NITROSYL_LABEL.test(a.label) && !a.charge && !a.radical && !others && capsMetals(a.label)) continue;
      if (fischerCarbon(doc, a, plain)) { add(metalOf(plain[0]), { name: a.label, l: 1, x: 0, z: 0 }); continue; }
      share1(a.label, room, plain);
      if (a.label === 'N=O' && !a.charge && !a.radical && plain.length === 1 && plain[0].order === 1) for (const r of xRows.get(id) ?? []) bentRows.add(r);
      continue;
    }
    // a carbonyl carbon or an N-heterocyclic carbene gives a lone pair
    const carbonyl = a.z === 6 && all.some((b) => b.order === 3 && metalCarbonyl(doc, doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!) !== null);
    // (and an isocyanide's, drawn as usual without its charges, M–C≡N–R)
    const isocyanide = !carbonyl && a.z === 6 && doc.neighbors(id).some((n) => metalIsocyanide(doc, n) === a && holdsGroup(doc, n));
    if (carbonyl || isocyanide || nhcCarbon(doc, a, plain) || fischerCarbon(doc, a, plain)) {
      for (const b of plain) add(metalOf(b), { name: carbonyl ? 'CO' : isocyanide ? 'CNR' : nhcCarbon(doc, a, plain) ? 'NHC' : 'carbene', l: 1, x: 0, z: 0 });
      continue;
    }
    const off = all.filter((b) => !toMetal.includes(b)), end = off.length === 1 ? doc.atoms.get(off[0].a1 === id ? off[0].a2 : off[0].a1)! : null;
    // (drawn N=O or N≡O: a capping nitrosyl is the same ligand whichever bond the drawing gives it)
    if (a.z === 7 && !a.charge && (off[0]?.order === 2 || off[0]?.order === 3) && end?.z === 8 && !end.label && capsMetals('N')) continue;
    // (one drawn M–N≡O on its own is the linear nitrosyl, LX, three electrons: that drawing leaves no
    // doubt, where N=O on a single bond is the bent one. Crabtree, The Organometallic Chemistry of the
    // Transition Metals, 6th ed., ch. 4)
    // (drawn with its formal charges, M–N⁺≡O, as well as without them)
    if (a.z === 7 && (!a.charge || (a.charge === 1 && !end?.charge)) && !a.radical && off.length === 1 && off[0].order === 3 && end?.z === 8 && !end.label
      && (doc.adj.get(end.id)?.length ?? 0) === 1 && plain.length === 1 && plain[0].order === 1) {
      const m = metalOf(plain[0]);
      const row = add(m, { name: 'N\u2261O', l: 1, x: 1, z: 0 });
      xSoFar.set(m, xSoFar.get(m)! + 1);
      credit(id, 1);
      ownCounted.add(id);
      xRows.set(id, [...(xRows.get(id) ?? []), row]);
      xMetals.set(id, [...(xMetals.get(id) ?? []), m]);
      continue;
    }
    const bent = a.z === 7 && !a.charge && !a.radical && off[0]?.order === 2 && end?.z === 8 && !end.label && (doc.adj.get(end.id)?.length ?? 0) === 1 && plain.length === 1 && plain[0].order === 1;
    // as many bonds as the atom has room for are X (shared), the rest L (a lone pair given)
    let own = 0;
    for (const b of all) if (!outsideValence(b) && !toMetal.includes(b)) own += b.order; else if (oxide && b.a2 === id && isOxideBond(doc, b)) own += 2; // (a phosphine oxide's O gives a lone pair)
    const drawnOwn = own;
    if (plain.length === 1 && own === 3 && !a.charge && !a.radical && (a.z === 7 || a.z === 15) && givesRingPair(doc, id)) own = 2;
    // (the P of a phosphole that has a hydrogen or group too gives its pair: the ring's other atoms share double bonds among them)
    const aromatic = all.filter((b) => b.order === 1.5 && !outsideValence(b)).length;
    if (plain.length === 1 && own === 4 && a.z === 15 && aromatic === 2 && !a.charge && !a.radical) { const { room: r } = ringRoom(doc, id); if (r && r % 2 === 0) own = doc.valenceSum(id); }
    // (and one with two groups or a =O besides, a phosphorus(V), shares an electron, as it does drawn with the ring's two double bonds)
    const five = plain.length === 1 && plain[0].order === 1 && drawnOwn === 5 && a.z === 15 && aromatic === 2 && !a.charge && !a.radical;
    const room = five ? 1 : Math.max(0, doc.valenceSum(id) - own - radicalElectrons(a));
    share1(SYMBOLS[a.z] ?? '?', room, plain);
    if (bent) for (const r of xRows.get(id) ?? []) bentRows.add(r);
  }

  // An atom bonded only to metals, with no hydrogens (a bare O, S or N), is an oxide, sulfide or
  // nitride: O²⁻, S²⁻, N³⁻ in the ionic count, giving as many X as its normal valence (O and S two,
  // N three) whatever charge is drawn on it or on the metal, since an oxidation state counts a
  // bonded O as −2 (IUPAC 2016 definition of the oxidation state: Karen et al., Pure Appl. Chem.
  // 2016, 88, 831). So the O⁻ of permanganate drawn [O-][Mn](=O)(=O)=O is X₂ like the =O groups,
  // Mn(VII); [O-2] by an arrow is X₂ too. Its lone pairs given to other metals are made X first,
  // so a bridging one gives each metal the same; what is still missing is added to its X bonds,
  // the metals with fewest added so far first. Its charge is counted against the metal.
  const bare = new Set<number>();
  // (the metals drawn with a + charge that hold a bare atom drawn with a − charge: the drawing may
  // have meant an ionic ligand such as a hydroxide drawn without its H, so a note says how it was
  // read; the maintainer's choice, 2026-12-01)
  const bareOnPlus = new Map<number, { z: number; rows: LigandCount[] }[]>();
  const pairsOf = new Map<number, typeof pairs>();
  for (const p of pairs) pairsOf.set(p.atom, [...(pairsOf.get(p.atom) ?? []), p]);
  for (const id of frag) {
    const a = doc.atoms.get(id)!;
    // (not a radical, as Ti–O•: its odd electron is its own)
    // (a label that is just the element, O or S typed as text, is a bare atom too: it says it has no H)
    const ez = a.label ? bareLabelElement(a) : a.z;
    if (ez === null || isMetalId.has(id) || a.multi || chargeAt(id) > 0 || radicalElectrons(a) || doc.centresOf.get(id)?.length) continue;
    const v = lowestValence(ez);
    const nb = neighbours(doc, id);
    if (v === undefined || !nb.length || nb.some((n) => !isMetalId.has(n))) continue;
    if (!a.label && implicitHydrogens(a.z, doc.valenceSum(id), a.charge, radicalElectrons(a)) > 0) continue;
    const xs = xRows.get(id) ?? [];
    // (the metal its charge is counted against first, as for a bridging Cl⁻ below)
    const ls = (pairsOf.get(id) ?? []).sort((p, q) => (p.metal === near.get(id) ? 0 : 1) - (q.metal === near.get(id) ? 0 : 1));
    if (!xs.length && !ls.length) continue;
    bare.add(id);
    ownCounted.delete(id);
    // (only where the drawn charge is less than the ion's, as O⁻ for O²⁻: a bridging Cl⁻ is read as drawn)
    let missing = v - xs.reduce((s, r) => s + r.x, 0);
    if (BARE_ION[ez] && chargeAt(id) < 0 && -chargeAt(id) < v) for (const n of nb) if (chargeAt(n) > 0) bareOnPlus.set(n, [...(bareOnPlus.get(n) ?? []), { z: ez, rows: xs }]);
    const setX = (row: LigandCount, x: number) => {
      const e = electronsOf(0, x), t = typeCode(0, x, 0);
      Object.assign(row, { l: 0, x, neutral: e.neutral, ionic: e.ionic, type: t, auto: t });
    };
    for (const p of ls) {
      if (missing <= 0) break;
      setX(p.row, 1);
      xs.push(p.row);
      missing--;
    }
    const added = new Map<LigandCount, number>();
    while (missing > 0 && xs.length) {
      const row = [...xs].sort((p, q) => (added.get(p) ?? 0) - (added.get(q) ?? 0))[0];
      setX(row, row.x + 1);
      added.set(row, (added.get(row) ?? 0) + 1);
      missing--;
    }
    // its charge goes with its X: each X it gives a metal takes one of its negative charges from that
    // metal (an O²⁻ between two Fe³⁺ gives X to each and takes one from each: Fe(III) and Fe(III); a
    // μ₃-O²⁻ giving X, X and L to three M²⁺ leaves all three M(II)). A charge smaller than its X goes
    // first to the metal with the highest oxidation state so far (its drawn charge and X), then the
    // heavier, so the drawing order doesn't matter (Fe²⁺–O⁻–Fe³⁺ is Fe(III) and Fe(III)); one larger
    // is shared out evenly. Only the metals it is bonded to: an ionic contact (Na⁺ by a dashed bond)
    // takes none. The complex's charge as drawn is split the same way, so no part of it reads as away.
    const n = -chargeAt(id);
    if (n > 0 && Number.isFinite(n)) {
      const bound = [...new Set(boundMetals(id))];
      const to = bound.length ? bound : [near.get(id)!];
      const xOf = (m: number) => xs.filter((r) => rows.get(m)!.includes(r)).reduce((t, r) => t + r.x, 0);
      const so = (m: number) => chargeAt(m) + rows.get(m)!.reduce((t, r) => t + r.x, 0);
      to.sort((p, q) => so(q) - so(p) || (metalZ.get(q) ?? doc.atoms.get(q)!.z) - (metalZ.get(p) ?? doc.atoms.get(p)!.z) || p - q);
      const give = new Map<number, number>();
      let left = n;
      for (const m of to) { const t = Math.min(xOf(m), left); give.set(m, t); left -= t; }
      const each = Math.floor(left / to.length), extra = left % to.length;
      to.forEach((m, k) => give.set(m, give.get(m)! + each + (k < extra ? 1 : 0)));
      count(drawn, near.get(id), n);
      for (const [m, t] of give) { count(counted, m, -t); count(drawn, m, -t); }
    }
  }
  if (bare.size) { const keep = pairs.filter((p) => !bare.has(p.atom)); pairs.length = 0; for (const p of keep) pairs.push(p); }

  // An anionic ligand drawn with its charge (cyanide as [C-]≡N, an amide as [N-]R₂, acetylacetonate
  // with an O⁻) gives its pair as an anion: X in Green's classification, not L. Each negative charge
  // of the ligand near the atoms giving pairs turns one of its lone pairs into X, the charged donor
  // atoms first (six [C-]≡N on Fe²⁺: Fe(II) and 18 electrons; CO drawn [C-]≡[O+] has none). Near:
  // the donor atoms, the atoms bonded to an atom giving a pair and, through an unsaturated atom, the
  // ones two bonds away (the O⁻ of a carboxylate given through its C=O), each with the charges
  // bonded to it of the other sign (a charge-separated sulfonate or perchlorate, S²⁺ or Cl³⁺ with
  // its O⁻, adds up to its own charge). Charge that a charged atom's own bond already took as X
  // ([N⁻]R on a plain bond, a C₅ ring with a C⁻) is not counted again. A pair made X gives the metal
  // one X and one negative charge, which leaves its oxidation state and count as they were: a
  // charge given by an arrow takes none of the metal's electrons. A charge left over, or one out on
  // a ligand's arm (a sulfonate on a phosphine), is not counted against the metal. A ligand bonded
  // to more than one metal gives its X first to the metal nearest its charge, so the result doesn't
  // depend on the order of drawing.
  /** Two atoms held only by an ionic or hydrogen bond: a counter-ion (Cl⁻ on a P⁺) is no part of the ligand. */
  const contactOnly = (a: number, b: number) => {
    const between = (doc.adj.get(a) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => x.a1 === b || x.a2 === b);
    return between.length > 0 && between.every((x) => x.display === 'ionic' || x.display === 'hydrogen');
  };
  /** The atoms whose charges the lone pairs' ligands counted (below), so none is counted twice. */
  const pairNear = new Set<number>();
  if (pairs.length) {
    const unsaturated = (id: number) => (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return b.order > 1 && !outsideValence(b) && !isMetalId.has(b.a1 === id ? b.a2 : b.a1); });
    const ligandOf = new Map<number, number>(), charge = new Map<number, number>(), chargedTo = new Map<number, Set<number>>();
    for (const { atom } of pairs) {
      if (ligandOf.has(atom)) continue;
      const members: number[] = [];
      const stack = [atom];
      ligandOf.set(atom, atom);
      while (stack.length) {
        const id = stack.pop()!;
        members.push(id);
        for (const n of neighbours(doc, id)) {
          if (ligandOf.has(n) || isMetalId.has(n) || !frag.has(n) || isMetalAtom(doc.atoms.get(n)) || contactOnly(id, n)) continue;
          ligandOf.set(n, atom);
          stack.push(n);
        }
      }
      const inLigand = new Set(members);
      // the charges near: the ligand's donor atoms, and round the atoms giving pairs
      const nearHere = new Set<number>();
      for (const id of members) if (neighbours(doc, id).some((n) => isMetalId.has(n))) nearHere.add(id);
      for (const giver of members) {
        if (!pairsOf.has(giver) || bare.has(giver)) continue;
        for (const n of neighbours(doc, giver)) {
          if (!inLigand.has(n) || doc.atoms.get(n)?.multi) continue;
          nearHere.add(n);
          if (unsaturated(n)) for (const n2 of neighbours(doc, n)) if (inLigand.has(n2)) nearHere.add(n2);
        }
      }
      // with the charges of the other sign bonded to them (a charge-separated group's net charge)
      const todo = [...nearHere].filter((id) => chargeAt(id));
      while (todo.length) {
        const id = todo.pop()!;
        for (const n of neighbours(doc, id)) {
          if (!inLigand.has(n) || nearHere.has(n) || chargeAt(n) * chargeAt(id) >= 0 || contactOnly(id, n)) continue;
          nearHere.add(n);
          todo.push(n);
        }
      }
      for (const id of nearHere) pairNear.add(id);
      let net = 0;
      const to = new Set<number>();
      for (const id of nearHere) {
        net += chargeAt(id) + (xCredit.get(id) ?? 0);
        if (chargeAt(id) < 0 && near.has(id)) to.add(near.get(id)!);
      }
      charge.set(atom, net);
      chargedTo.set(atom, to);
    }
    const own = (p: { atom: number }) => Math.min(0, chargeAt(p.atom));
    const away = (p: { atom: number; metal: number }) => (chargedTo.get(ligandOf.get(p.atom)!)!.has(p.metal) ? 0 : 1);
    for (const p of [...pairs].sort((p, q) => own(p) - own(q) || away(p) - away(q) || p.atom - q.atom || p.metal - q.metal).filter((p) => {
      const lig = ligandOf.get(p.atom)!, left = charge.get(lig)!;
      if (left >= 0) return false;
      charge.set(lig, left + 1);
      return true;
    })) {
      const e = electronsOf(0, 1);
      Object.assign(p.row, { l: 0, x: 1, neutral: e.neutral, ionic: e.ionic, type: 'X', auto: 'X', ...(keptAnions.get(p.atom) && !doc.atoms.get(p.atom)!.charge ? { setBy: 'L' } : {}) });
      count(counted, p.metal, -1);
    }
  }
  // the metals' own charges, and those of the atoms giving X by their own bonds or in an η ring.
  // (A positive charge on an atom giving X by a plain bond is not counted: that bond is the pair
  // the + was drawn for, as in a nitro N⁺ on Co(III), H₃N⁺–Pt²⁻ or [Re⁻]≡[O⁺], so it is the
  // atom's lone pair given, and counting the + would raise the metal one oxidation state.)
  for (const m of metals) count(counted, m, chargeAt(m));
  // (a negative charge goes with the X it gives, one for each, and what is left of it to the first of
  // those metals: two OAc⁻ bridging two Pd²⁺, each X to one and L to the other, leave both Pd(II). The
  // complex's charge as drawn is split the same way.)
  for (const id of ownCounted) {
    const q = chargeAt(id), to = xMetals.get(id);
    // (acac⁻ or salen²⁻ over two Cu²⁺ gives each the X that takes its charge: both stay Cu(II), as neutral copper with the plain label)
    if (q < 0 && wholeOn.has(id)) {
      // (what it has beyond its X is on the one its charge is drawn against; the complex's charge as drawn is split the same way)
      const { metals: on, x } = wholeOn.get(id)!;
      for (const m of on) { const part = m === near.get(id) ? q : Math.max(q, -x); count(counted, m, part); if (m !== near.get(id)) count(drawn, m, part); }
      continue;
    }
    if (q >= 0 || !to) { if (q < 0 || !xRows.has(id)) count(counted, near.get(id), q); continue; }
    const give = new Map<number, number>();
    const each = Math.min(-q, to.length);
    for (const m of to.slice(0, each)) give.set(m, (give.get(m) ?? 0) - 1);
    give.set(to[0], (give.get(to[0]) ?? 0) + q + each);
    count(drawn, near.get(id), -q);
    for (const [m, t] of give) { count(counted, m, t); count(drawn, m, t); }
  }
  // (with the charges of the other sign bonded to a charged atom giving X by its own bond, out to the
  // ligand's atoms not bonded to a metal: a charge-separated group's net charge, as for the lone pairs
  // above. Azide drawn M–N⁻–N⁺≡N is then X with no charge, as M–N=N⁺=N⁻ is: both resonance forms
  // give the same oxidation state.)
  // (by bonds that count: a counter-ion on an ionic bond is not part of the ligand. A partner shared by
  // the donors of two metals, as the N⁺ of a 1,3-bridging azide, goes to the metal with the lowest
  // oxidation state so far for a + (the highest for a −), then the heavier, so the drawing order doesn't
  // matter; the complex's charge as drawn is split the same way.)
  const bonded = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b)).map((b) => (b.a1 === id ? b.a2 : b.a1));
  const partnerOf = new Map<number, Set<number>>();
  for (const id of ownCounted) {
    if (chargeAt(id) >= 0 || !xRows.has(id) || doc.atoms.get(id)!.multi || near.get(id) === undefined) continue;
    const seen = new Set([id]);
    const todo = [id];
    while (todo.length) {
      const at = todo.pop()!;
      for (const n of bonded(at)) {
        if (seen.has(n) || ownCounted.has(n) || pairNear.has(n) || !frag.has(n) || isMetalId.has(n) || chargeAt(n) * chargeAt(at) >= 0) continue;
        if (neighbours(doc, n).some((x) => isMetalId.has(x)) || doc.atoms.get(n)!.multi) continue;
        seen.add(n);
        todo.push(n);
        partnerOf.set(n, (partnerOf.get(n) ?? new Set()).add(xMetals.get(id)?.[0] ?? near.get(id)!));
      }
    }
  }
  const soFar = (m: number) => chargeAt(m) + rows.get(m)!.reduce((t, r) => t + r.x, 0);
  for (const [n, ms] of partnerOf) {
    const q = chargeAt(n);
    const m = [...ms].sort((p, o) => Math.sign(q) * (soFar(p) - soFar(o)) || (metalZ.get(o) ?? doc.atoms.get(o)!.z) - (metalZ.get(p) ?? doc.atoms.get(p)!.z) || p - o)[0];
    count(counted, m, q);
    count(drawn, near.get(n), -q);
    count(drawn, m, q);
  }

  // metal–metal bonds: each metal gets one electron per bond. A dative one (drawn from the metal
  // giving the pair, Os→W) is L on the metal taking the pair and Z on the one giving it (Green's
  // covalent bond classification); a partial, hydrogen or ionic one gives nothing.
  for (const m of metals) {
    for (const bid of doc.adj.get(m) ?? []) {
      const b = doc.bonds.get(bid)!;
      const other = b.a1 === m ? b.a2 : b.a1;
      if (!isMetalId.has(other)) continue;
      const o = doc.atoms.get(other)!;
      const oName = o.label ?? SYMBOLS[o.z];
      if (b.display === 'dative') {
        if (b.a2 === m) add(m, { name: `${oName} (metal donor)`, l: 1, x: 0, z: 0 });
        else add(m, { name: `${oName} (metal acceptor)`, l: 0, x: 0, z: 1 });
        continue;
      }
      if (outsideValence(b)) continue;
      add(m, { name: `${o.label ?? SYMBOLS[o.z]} (metal–metal)`, l: 0, x: 0, z: 0, mm: b.order === 1.5 ? 1 : b.order });
    }
  }

  // (an O2 typed in a metal's label is a peroxide or a superoxide by all the metal's ligands, the drawn ones too)
  const dioxygen = new Map<number, 0 | 1 | 2>();
  const endOn = new Set<number>(), cobalt = new Set<number>();
  for (const [m, { peroxo, z, rows: own }] of oxygens) {
    // (with the charge and the ligands' types set by hand, where they are)
    const set = sanitizeEcount(doc.atoms.get(m)!.ecount) ?? {};
    const others = rows.get(m)!.filter((r) => !own.includes(r)).map((r) => { const t = r.mm ? null : parseType(set.types?.[ligandKey(r)] ?? ''); return t ? { ...r, ...t } : r; });
    const q = counted.get(m)! + (set.charge === undefined ? 0 : set.charge - drawn.get(m)!);
    const x0 = others.reduce((t, r) => t + r.x, q), e0 = (groupNumber(z) ?? 0) + others.reduce((t, r) => t + 2 * r.l + r.x + r.mm, 0) - q;
    const kind = sideOnOxygen(z, own.length, x0, e0);
    if (z === 27 && kind === 1 && e0 + 2 <= 18) cobalt.add(m);
    // (one O2 on a porphyrin or another such macrocycle is held end-on and bent, not side-on: it is
    // counted neutral, the metal's state left as the macrocycle alone makes it, and the note says so)
    const bent = own.length === 1 && !peroxo && !q && z === 26 && others.some((r) => macrocycleO2(r.name));
    if (bent) endOn.add(m);
    // (where neither fits, as typed with that charge: a neutral ligand on a charged metal, else a peroxide)
    const l = bent || (!kind && !peroxo && neutralO2(z, q, others.reduce((t, r) => t + r.x, 2 * own.length))) ? 1 : 0, x = bent ? 0 : kind || (l ? 0 : 2);
    if (kind && !bent) dioxygen.set(m, kind === 2 && (peroxo || !q || own.length > 1) ? 0 : kind);
    for (const r of own) {
      if (r.x === x && r.l === l) continue;
      const e = electronsOf(l, x), type = typeCode(l, x, 0);
      // (a type set by hand for it while it was counted as L or X₂ still holds)
      if (r.auto !== type) r.setBy = r.auto;
      Object.assign(r, { l, x, neutral: e.neutral, ionic: e.ionic, type, auto: type });
    }
  }

  const out: MetalCount[] = [];
  for (const m of metals) {
    const group = groups.get(m);
    if (group === undefined) continue;
    const a = doc.atoms.get(m)!;
    const valence = metalElectrons(group);
    const settings = sanitizeEcount(a.ecount) ?? {};
    // an oxidation state above the valence electrons would leave fewer than none: not used
    if (settings.ox !== undefined && settings.ox > valence) delete settings.ox;
    // a type set by hand for a ligand (ligandKey) takes the place of the one worked out
    // (one kept by L only where no ligand of its name gives L: a bridging acetate's own type is not a terminal one's)
    const gives = new Set(rows.get(m)!.flatMap((r) => (r.auto === 'L' ? [r.name] : [])));
    // (nor one whose type was set as an X's, while an acetate that gave L was there)
    for (const r of rows.get(m)!) if (r.setBy && ((r.setBy === 'L' && gives.has(r.name)) || (settings.types && settings.types[typeKey(r.name, r.setBy)] === undefined && settings.types[typeKey(r.name, r.auto)] !== undefined))) delete r.setBy;
    // (a sulfide, selenide or telluride beside an oxide in a label was an X before it was read as X2: a type set then still holds)
    if (settings.types) for (const r of rows.get(m)!) {
      // (and a disulfide read as one S2 was as many S then: [MoO(S2)2]²⁻)
      const bare = POLYCHALCOGENIDE.test(r.name) ? r.name.replace(/[2-6]$/, '') : r.name;
      if (!r.mm && !r.setBy && r.auto === 'X2' && bare !== 'O' && CHALCOGENS.has(bare) && settings.types[ligandKey(r)] === undefined && settings.types[typeKey(bare, 'X')] !== undefined
        && rows.get(m)!.some((o) => o.name === 'O') && !rows.get(m)!.some((o) => o.name === bare && o.auto === 'X')) { r.setBy = 'X'; if (bare !== r.name) r.setAs = bare; }
    }
    // (a ligand kept under a known ligand's name, Cp over a pentadienyl, was that ligand's own class
    // before it was read by the group it keeps: a type set then still holds)
    if (settings.types) for (const r of rows.get(m)!) {
      // (only a row of a group kept under that name: a bridging acetate's L row is no terminal one)
      if (r.mm || !keptUnderName.has(r) || settings.types[ligandKey(r)] !== undefined) continue;
      const cls = namedClass(r.name) ?? (() => { const lib = ligandByAbbr(r.name); return lib ? { l: lib.l, x: lib.x } : undefined; })();
      const code = cls ? typeCode(cls.l, cls.x, 0) : undefined;
      if (code && code !== r.auto && settings.types[typeKey(r.name, code)] !== undefined) r.setBy = code;
    }
    // (nor by its present name where one set by the name it had before is all there is, and no ligand has that name)
    if (settings.types) for (const r of rows.get(m)!) {
      const was = r.mm || settings.types[ligandKey(r)] !== undefined ? null : formerName(r.name);
      if (was && settings.types[typeKey(was, r.setBy ?? r.auto)] !== undefined && !rows.get(m)!.some((o) => o.name === was)) r.setAs = was;
    }
    for (const r of rows.get(m)!) {
      const own = r.mm ? null : settings.types?.[ligandKey(r)];
      const t = own ? parseType(own) : null;
      if (!t) continue;
      const e = electronsOf(t.l, t.x);
      Object.assign(r, t, { type: own, neutral: e.neutral, ionic: e.ionic });
    }
    // (said once the types set by hand are in, so neither contradicts one)
    if (endOn.has(m) && oxygens.get(m)!.rows.every((r) => r.l === 1 && !r.x)) notes.get(m)!.push('O₂ is counted as a neutral ligand, as on an iron porphyrin or phthalocyanine, so it leaves the iron the oxidation state its other ligands give it. For a superoxide, O₂⁻, or a side-on peroxide, O₂²⁻, set its type by hand.');
    const dioxygenX = dioxygen.get(m);
    if (dioxygenX && oxygens.get(m)!.rows.every((r) => !r.l && r.x === dioxygenX)) notes.get(m)!.push(dioxygenX === 2 ? 'O₂ is counted as a peroxide, O₂²⁻. For a superoxide, O₂⁻, set its type by hand.' : cobalt.has(m) ? 'O₂ is counted as a superoxide, O₂⁻, as in a cobalt(III) complex of O₂. For a peroxide, O₂²⁻, set its type by hand.' : 'O₂ is counted as a superoxide, O₂⁻: as a peroxide it would give the metal more than 18 electrons.');
    // (a positive atom giving X by its own bond has its + left out above, since that bond is its lone
    // pair given; once its type is set by hand to give no X, as H₃N⁺– set to L, the + is counted, so
    // the oxidation state follows the type chosen)
    for (const [id, xr] of xRows) {
      if (chargeAt(id) <= 0) continue;
      const here = xr.filter((r) => rows.get(m)!.includes(r));
      // (once, on the metal its charge is drawn against: a bridging one set to L on both isn't counted twice)
      if (near.get(id) === m && here.length && here.every((r) => r.x === 0)) count(counted, m, chargeAt(id));
    }
    // the same ligand more than once goes on one row
    const merged: LigandCount[] = [];
    for (const r of rows.get(m)!) {
      const same = merged.find((x) => x.name === r.name && x.auto === r.auto && x.setBy === r.setBy && x.setAs === r.setAs && x.type === r.type && x.l === r.l && x.x === r.x && x.z === r.z && x.mm === r.mm && x.hapto === r.hapto);
      if (same) same.count++;
      else merged.push({ ...r });
    }
    const l = merged.reduce((s, r) => s + r.l * r.count, 0);
    const x = merged.reduce((s, r) => s + r.x * r.count, 0);
    const z = merged.reduce((s, r) => s + r.z * r.count, 0);
    const mm = merged.reduce((s, r) => s + r.mm * r.count, 0);
    // the complex's charge as drawn (or as typed in its place), and the part of it counted against
    // the metal: a charge out on a ligand's arm is left out of the oxidation state and the count
    const autoCharge = drawn.get(m)!;
    const charge = settings.charge ?? autoCharge;
    const away = autoCharge - counted.get(m)!;
    const q = charge - away;
    // (not once the oxidation state or that atom's ligand type has been set by hand)
    const plusBare = settings.ox === undefined ? (bareOnPlus.get(m) ?? []).filter((b) => !b.rows.some((r) => rows.get(m)!.includes(r) && settings.types?.[ligandKey(r)])) : [];
    for (const z of new Set(plusBare.map((b) => b.z))) {
      const el = SYMBOLS[z]!;
      notes.get(m)!.push(`${/^[AEFHILMNORSX]/.test(el) ? 'An' : 'A'} ${el} bonded only to metals is read as ${BARE_ION[z]}, though it is drawn with a smaller charge on a metal drawn with a + charge. If it is meant as a ligand with a charge of its own (a hydroxide drawn without its H, say), draw the rest of the ligand, or set its type by hand.`);
    }
    if (away) notes.get(m)!.push(`A charge of ${signed(away)} on the ligands, away from the metal, isn't counted against it.`);
    // (never above the metal's valence electrons, which would leave fewer than none: a drawing that
    // gives more, such as Zn²⁺ with bare O⁻, is shown at that number with a note)
    let autoOxidation = x + q;
    if (autoOxidation > valence) {
      notes.get(m)!.push(`The ligands as drawn give an oxidation state of ${signed(autoOxidation)}, more than the metal's ${valence} electrons; ${signed(valence)} is shown. Set the oxidation state or the ligand types by hand.`);
      autoOxidation = valence;
    }
    // (said of the reading worked out, never of a type the person set themselves)
    const linear = rows.get(m)!.find((r) => NITROSYL_LABEL.test(r.name) && r.l === 1 && r.x === 1 && r.type === r.auto);
    if (linear) notes.get(m)!.push(`${linear.name} is counted as linear, LX, giving three electrons. For a bent one, ${linear.name === 'N≡O' ? 'draw it N=O on a single bond or ' : ''}set its type to X. Counted as NO⁺ instead, each nitrosyl makes the metal\'s oxidation state two lower.`);
    if (rows.get(m)!.some((r) => bentRows.has(r) && !r.l && r.x === 1)) notes.get(m)!.push('N=O on a single bond is counted as bent, X, giving one electron. For a linear one, set its type to LX.');
    const oxidation = settings.ox ?? autoOxidation;
    const dn = valence - oxidation;
    const exp = expectedCount({ group, dn, l, x, z });
    const symbol = a.label ? (metalZ.has(m) ? SYMBOLS[metalZ.get(m)!] : a.label) : SYMBOLS[a.z];
    const cls = `M${l ? 'L' + (l > 1 ? sub(l) : '') : ''}${x ? 'X' + (x > 1 ? sub(x) : '') : ''}${z ? 'Z' + (z > 1 ? sub(z) : '') : ''}`;
    out.push({
      metal: m, symbol, group, valence, l, x, z, mm, charge, metalCharge: q, oxidation, dn,
      ...(z ? { green: { vn: oxidation + 2 * z, dn: valence - oxidation - 2 * z } } : {}),
      electrons: valence + 2 * l + x + mm - q, ligands: merged,
      classification: charge ? `[${cls}]${sup(Math.abs(charge) > 1 ? Math.abs(charge) : '')}${charge > 0 ? '⁺' : '⁻'}` : cls,
      notes: notes.get(m)!,
      ionicTotal: dn + merged.reduce((s, r) => s + r.ionic * r.count, 0),
      autoCharge, autoOxidation,
      expected: { value: settings.expect ?? exp.value, auto: exp.value, reason: settings.expect !== undefined ? 'set by hand' : exp.reason, set: settings.expect !== undefined },
      settings,
    });
  }
  return out;
}

/** A d-block metal (groups 3 to 12), the metals the 18-electron rule is about. */
export const isTransitionCount = (c: MetalCount) => c.group >= 3 && c.group <= 12;

/**
 * The one transition-metal complex the Side Panel's Electron Count shows for a selection: the
 * structures the selected atoms are in must hold exactly one d-block metal with ligands; with
 * several (a dimer, or two complexes), only a metal atom selected on its own is counted.
 */
export function selectedComplex(doc: Doc, atomIds: Iterable<number>): MetalCount | null {
  const ids = [...atomIds];
  const seen = new Set<number>();
  const found: MetalCount[] = [];
  for (const id of ids) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const x of frag) seen.add(x);
    if (![...frag].some((x) => countedMetal(doc, x))) continue;
    for (const c of countElectrons(doc, id)) if (isTransitionCount(c) && c.ligands.length) found.push(c);
  }
  if (found.length === 1) return found[0];
  if (ids.length === 1) return found.find((c) => c.metal === ids[0]) ?? null;
  return null;
}

/** A ligand's name as shown: the digits of a formula written low (PPh₃), with ×n for repeats. */
export function ligandText(r: LigandCount): string {
  return r.name.replace(after(/(\d+)/g, /[A-Za-z)\]]/), (d) => sub(Number(d))) + (r.count > 1 ? ` ×${r.count}` : '');
}

/** The one-line summary: Rh(I), d⁸, 16 electrons · ML₃X (a main-group metal has no dⁿ: Sn(II), 10 electrons · ML₂X₂). */
export function countSummary(c: MetalCount): string {
  return `${c.symbol}(${roman(c.oxidation)}), ${isTransitionCount(c) ? `d${sup(c.dn)}, ` : ''}${c.electrons} electrons · ${c.classification}`;
}

/**
 * Why the neutral and ionic totals differ, or null when they agree: they can only differ when the
 * oxidation state set by hand is not the one the ligand types give (x + q).
 */
export function countsDiffer(c: MetalCount): string | null {
  if (c.electrons === c.ionicTotal) return null;
  return c.settings.ox === undefined ? 'The counts differ: the ligand types give an oxidation state above the metal\'s valence electrons.' : 'The counts differ: the oxidation state set does not fit the ligand types.';
}

/** A signed whole number with a real minus sign (+1, 0, −2). */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** Settings ▸ Analysis ▸ Electron counting: both columns, or only one of them. */
export type ElectronMethod = 'both' | 'neutral' | 'ionic';
export const ELECTRON_METHODS: ElectronMethod[] = ['both', 'neutral', 'ionic'];
/** The method in use (set from the saved settings when the program starts and when Preferences is saved). */
export const electronPrefs: { method: ElectronMethod } = { method: 'both' };

/** The count table's rows (Ligand, Type, then the Neutral and Ionic columns that the method shows), the total last. */
export function countTable(c: MetalCount, method: ElectronMethod = electronPrefs.method): string[][] {
  const neutral = method !== 'ionic', ionic = method !== 'neutral';
  const pick = (n: string, i: string): string[] => [...(neutral ? [n] : []), ...(ionic ? [i] : [])];
  const rows: string[][] = [['Ligand', 'Type', ...pick('Neutral', 'Ionic')]];
  rows.push([c.symbol, 'metal', ...pick(String(c.valence), isTransitionCount(c) ? `d${sup(c.dn)}: ${c.dn}` : String(c.dn))]);
  for (const r of c.ligands) rows.push([ligandText(r), typeText(r.type), ...pick(String(r.neutral * r.count), String(r.ionic * r.count))]);
  // (the charge counted against the metal: the one the total adds up with)
  if (c.metalCharge) rows.push([`Charge ${signed(c.metalCharge)}`, '', ...pick(signed(-c.metalCharge), isTransitionCount(c) ? `in d${sup(c.dn)}` : 'in the metal')]);
  rows.push(['Total', '', ...pick(String(c.electrons), String(c.ionicTotal))]);
  return rows;
}

/**
 * The count as rows of text (Ligand, Type, Neutral, Ionic): the metal, each ligand, the charge
 * when there is one, and the total; then the oxidation state, the charge and the summary. The
 * same rows the Side Panel shows, for Insert as Table.
 */
export function countRows(c: MetalCount, method: ElectronMethod = electronPrefs.method): string[][] {
  const rows = countTable(c, method);
  const blank = Array(rows[0].length - 2).fill('');
  rows.push(['Oxidation State', signed(c.oxidation), ...blank]);
  rows.push(['Charge', signed(c.charge), ...blank]);
  const why = countsDiffer(c);
  if (why) rows.push([why]);
  rows.push([countSummary(c)]);
  return rows;
}
