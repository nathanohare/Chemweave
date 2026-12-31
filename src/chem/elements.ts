// Element symbols and the default valences used to work out implicit hydrogens.

import { clearerComplex } from './complex-respell';
import { looseLigands } from './loose-ligands';

export const SYMBOLS = [
  '', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar',
  'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr',
  'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe',
  'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu',
  'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn',
  'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm', 'Md', 'No', 'Lr',
  'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds', 'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
];

const BY_SYMBOL = new Map<string, number>(SYMBOLS.map((s, i) => [s, i] as [string, number]).filter(([s]) => s));

export function elementNumber(sym: string): number | undefined {
  if (sym === 'D' || sym === 'T') return 1;
  return BY_SYMBOL.get(sym);
}

/**
 * The usual valence of an atom of an η-bonded ring or chain on a metal (B, C, N, O, Si, P, S, Ge,
 * As, Se, Sb, Te), by atomic number: what the molfile writer writes such a ligand out Kekulé with
 * (toMolfile), what its reader takes back (chem-formats haptoRings) and what the hydrogen count of
 * an η³ chain's O or S end goes by (Doc.valenceSum), so all three agree.
 */
export const ETA_LIGAND_VALENCE: Readonly<Record<number, number>> = { 5: 3, 6: 4, 7: 3, 8: 2, 14: 4, 15: 3, 16: 2, 32: 4, 33: 3, 34: 2, 51: 3, 52: 2 };

/**
 * The mass number of each element's most abundant isotope (IUPAC CIAAW, Isotopic Compositions of the
 * Elements 2021), by atomic number from hydrogen to uranium; 0 for an element with no stable isotope
 * and no terrestrial isotopic composition (Tc, Pm, Po to Ac), and none past uranium.
 */
const MOST_ABUNDANT = [
  0,
  1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40, 39, 40, 45, 48, 51,
  52, 55, 56, 59, 58, 63, 64, 69, 74, 75, 80, 79, 84, 85, 88, 89, 90, 93, 98, 0, 102, 103, 106,
  107, 114, 115, 120, 121, 130, 127, 132, 133, 138, 139, 140, 141, 142, 0, 152, 153, 158, 159, 164, 165, 166, 169,
  174, 175, 180, 181, 184, 187, 192, 193, 195, 197, 202, 205, 208, 209, 0, 0, 0, 0, 0, 0, 232, 231, 238,
];

/**
 * The mass number a V2000 atom line's mass difference (-3 to 4) gives an element. CTfile Formats
 * (BIOVIA, 2020, V2000 atom block) defines it as the "difference from mass in periodic table"; read
 * here as RDKit and CDK read it, added to the mass number of the element's most abundant isotope, so
 * a file opens as those programs open it (Br with 2 is 81Br, Cu with 2 is 65Cu). Undefined for an
 * element with no such isotope (MOST_ABUNDANT), and for a difference that would give a mass number
 * of 0 or less (H with -2): such a difference is left unread.
 */
export function massFromDifference(z: number, difference: number): number | undefined {
  const base = MOST_ABUNDANT[z] ?? 0;
  return base && base + difference > 0 ? base + difference : undefined;
}

/**
 * The mass number a V2000 atom line gives its atom through its mass difference (columns 35 and 36,
 * -3 to 4: massFromDifference), or undefined for none (and for D and T, whose symbol is their mass).
 * Every V2000 reader goes through this one, and each drops what it gives once the molfile has an M  ISO
 * line: CTfile Formats (BIOVIA, 2020, V2000 atom block) says the M  ISO line takes precedence over the
 * mass difference, read here as it reads M  CHG over the charge column, for the whole molecule (RDKit
 * keeps the difference of an atom no M  ISO line lists).
 */
export function v2000LineMass(line: string): number | undefined {
  const dd = parseInt(line.slice(34, 36), 10);
  const sym = line.slice(31, 34).trim();
  if (!dd || dd < -3 || dd > 4 || sym === 'D' || sym === 'T') return undefined;
  const z = elementNumber(sym);
  return z === undefined ? undefined : massFromDifference(z, dd);
}

/** Normal valences for main-group elements that take implicit hydrogens. */
const VALENCES: Record<number, number[]> = {
  1: [1], 5: [3], 6: [4], 7: [3], 8: [2], 9: [1], 14: [4], 15: [3, 5], 16: [2, 4, 6], 17: [1],
  32: [4], 33: [3, 5], 34: [2, 4, 6], 35: [1], 50: [4], 51: [3, 5], 52: [2, 4, 6], 53: [1, 3, 5],
};

/** The valence a neutral singlet uses: a carbene-like atom's (C, Si, Ge, Sn) is two, a nitrene-like atom's (N, P, As) one. */
const SINGLET_USES: Record<number, number> = { 6: 2, 14: 2, 32: 2, 50: 2, 7: 1, 15: 1, 33: 1 };

/**
 * Whether a CML atom's spinMultiplicity="1" is a singlet (a carbene, a silylene, a nitrene). The
 * schema makes 1 every ordinary atom's, so where a file gives it on every atom it says nothing,
 * and is read as a singlet only where the atom's bonds and stated hydrogens `used` leave exactly
 * the singlet's valence; where the file gives it to some atoms of an element and not others, it marks them, and any
 * neutral one using no more than that valence (`own`: its double bonds to metals left out, as a
 * Fischer carbene's to its metal, but not its single bonds to them; its hydrogens, when the file
 * states them) is a singlet. With its hydrogens not stated (`hStated` false), its bonds alone must
 * use exactly that valence (a carbene :C(OMe)CH3 another program saved again), or it must have
 * none (a lone :CH2): a marked CH3 with one bond is not taken for CH3–CH: (outside review of
 * #1078). A marked CH2 between two carbons can't be told from a carbene without its hydrogen count,
 * and is read as the mark says. A singlet written here also carries radical="divalent1", which says
 * so whatever its bonds.
 */
export function spinOneIsSinglet(z: number | undefined, used: number, own: number, marksSome: boolean, hStated = true): boolean {
  const u = z === undefined ? undefined : SINGLET_USES[z];
  if (u === undefined) return false;
  if (!marksSome) return Math.abs(used - u) < 1e-6;
  return hStated ? own <= u + 1e-6 : Math.abs(own - u) < 1e-6 || Math.abs(own) < 1e-6;
}

export function hasImplicitH(z: number): boolean {
  return z in VALENCES;
}

/**
 * Elements whose hydrogens the chemistry engine (RDKit) works out otherwise than a label states
 * them: tin, whose first valence there is 2 (SnH4 read as SnH2), and the elements with no
 * hydrogen rule here (hasImplicitH), lead, aluminium and the rest. A label on one keeps its
 * hydrogens written (the molfile writer saves them by the atom's valence).
 */
export const statedH = (z: number): boolean => z === 50 || (!hasImplicitH(z) && z !== 1);

/** Group of a main-group element used to adjust valence for charge. */
function isPnictogenOrChalcogen(z: number): boolean {
  return [7, 8, 15, 16, 33, 34, 51, 52].includes(z);
}

/**
 * Implicit hydrogen count for an atom with the given total bond order and charge,
 * following the usual rules (e.g. N+ takes 4 bonds, C+ and C− take 3, O− takes 1).
 */
export function implicitHydrogens(z: number, bondOrderSum: number, charge: number, radical = 0): number {
  const vals = VALENCES[z];
  if (!vals) return 0;
  let adj = 0;
  if (charge !== 0) {
    if (z === 6 || z === 14) adj = -Math.abs(charge);
    else if (z === 5) adj = -charge; // B− takes 4
    else if (isPnictogenOrChalcogen(z)) adj = charge;
    else adj = -Math.abs(charge);
  }
  const used = Math.ceil(bondOrderSum - 1e-6) + radical;
  for (const val of vals) {
    const target = val + adj;
    if (target >= used) return target - used;
  }
  return 0;
}

/**
 * Most bonds an element normally makes, for the valence warning, adjusted for charge the same
 * way as the hydrogen count (N+ makes 4, C+ and C− make 3, O− makes 1, B− makes 4).
 * Undefined for elements that are not checked (transition metals, noble gases).
 */
export function maxValence(z: number, charge = 0): number | undefined {
  const max = MAX_VALENCE[z];
  if (max === undefined) return undefined;
  // a fluoronium ion R2F+ has two bonds to its F (IUPAC Gold Book, "halonium ions"); the heavier
  // halogens' cations already have room for two under the rule below
  if (z === 9 && charge === 1) return 2;
  let adj = 0;
  if (charge !== 0) {
    if (z === 6 || z === 14) adj = -Math.abs(charge);
    else if (GROUP_13.has(z)) adj = -charge;
    else if (isPnictogenOrChalcogen(z)) adj = charge;
    else adj = -Math.abs(charge);
  }
  return Math.max(0, max + adj);
}

/**
 * The bonds a heavier group 14 or 15 atom with a negative charge may make: one more for each
 * charge, up to six, as in hexafluorosilicate [SiF6]2−, hexafluorophosphate [PF6]− and
 * hexafluoroantimonate [SbF6]− (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
 * ch. 9 and 12). Undefined for any other atom.
 */
export function hypervalentAnionMax(z: number, charge: number): number | undefined {
  if (charge >= 0 || ![14, 32, 50, 82, 15, 33, 51, 83].includes(z)) return undefined;
  const max = maxValence(z, 0);
  return max === undefined ? undefined : Math.min(6, max - charge);
}

export const GROUP_13: ReadonlySet<number> = new Set([5, 13, 31, 49, 81]);

/** Highest normal valence: the hydrogen-taking elements above, plus main-group metals. */
const MAX_VALENCE: Record<number, number> = {
  ...Object.fromEntries(Object.entries(VALENCES).map(([z, v]) => [z, v[v.length - 1]])),
  17: 7, 35: 7, 53: 7, // perchlorate, periodinane
  3: 1, 11: 1, 19: 1, 37: 1, 55: 1, // alkali metals
  4: 2, 12: 2, 20: 2, 38: 2, 56: 2, // alkaline earths
  13: 3, 31: 3, 49: 3, 81: 3, 30: 2, 48: 2, 80: 2, 82: 4,
};

/**
 * How many bonds an atom's bonds add up to for valence: single 1, double 2, triple 3. Aromatic
 * (1.5) bonds count as drawn alternating. Neutral ring carbons usually get one double bond,
 * while a charged carbon (as in cyclopentadienide or tropylium) or a lone-pair donor may not.
 */
export function valenceOfBonds(orders: Iterable<number>, z = 6, charge = 0): number {
  let sum = 0, arom = 0;
  for (const o of orders) {
    if (o === 1.5) arom++;
    else sum += o;
  }
  if (!arom) return sum;
  return sum + arom + (LONE_PAIR_DONORS.has(z) || aromaticCarbonIon(z, charge, arom) ? 0 : 1);
}

export const LONE_PAIR_DONORS: ReadonlySet<number> = new Set([5, 7, 8, 15, 16, 34, 52]);

/** A singly charged ring carbon can contribute a lone pair or an empty orbital to the ring. */
export function aromaticCarbonIon(z: number, charge: number, aromaticBonds: number): boolean {
  return z === 6 && Math.abs(charge) === 1 && aromaticBonds >= 2;
}

/** Fewest bonds an element normally makes (with its hydrogens), adjusted for charge; undefined if not checked. */
export function minValence(z: number, charge = 0): number | undefined {
  const vals = VALENCES[z];
  const max = maxValence(z, charge);
  if (!vals || max === undefined) return undefined;
  return Math.max(0, vals[0] + (max - MAX_VALENCE[z]));
}

/** True if the atom carries more bonds than any of its normal valences allows. */
export function valenceExceeded(z: number, bondOrderSum: number, charge: number): boolean {
  const max = maxValence(z, charge);
  if (max === undefined) return false;
  return Math.ceil(bondOrderSum - 1e-6) > max;
}

/** Where an element sits in the periodic table: row 1–7, or 9–10 for the f-block rows below. */
export function tablePosition(z: number): { row: number; col: number } | null {
  if (z < 1 || z > 118) return null;
  const ends = [2, 10, 18, 36, 54, 86, 118];
  const period = ends.findIndex((e) => z <= e) + 1;
  const i = z - (period === 1 ? 0 : ends[period - 2]) - 1; // place within the period, from 0
  if (period === 1) return { row: 1, col: i === 0 ? 1 : 18 };
  if (period <= 3) return { row: period, col: i < 2 ? i + 1 : i + 11 };
  if (period <= 5) return { row: period, col: i + 1 };
  // periods 6 and 7: s-block, then the f-block (lanthanides, actinides) in its own row, then the rest
  if (i < 2) return { row: period, col: i + 1 };
  if (i < 17) return { row: period + 3, col: i + 1 };
  return { row: period, col: i - 13 };
}

/**
 * Metals: the alkali and alkaline-earth metals, the d- and f-blocks, and the metals of the
 * p-block (Al, Ga, In, Sn, Tl, Pb, Bi, Po). They take no implicit hydrogens, their bonds are
 * never counted against a valence (coordination numbers vary too much), and the atoms bonded
 * to them may give a lone pair to the bond.
 */
export function isMetal(z: number): boolean {
  if (z === 3 || z === 4 || z === 11 || z === 12 || z === 13) return true;
  if (z >= 19 && z <= 31) return true;
  if (z >= 37 && z <= 50) return true;
  if (z >= 55 && z <= 84) return true;
  return z >= 87 && z <= 116 && z !== 117;
}

// Symbols that also stand for groups when written as a label (Ac acetyl, Pr propyl, Np naphthyl…)
export const GROUP_LIKE: ReadonlySet<string> = new Set(['Ac', 'Pr', 'Np', 'Am', 'Cm', 'Pm', 'Es', 'No', 'Bk', 'Ts']);

/**
 * The element symbol a label starts with, past "[", "L" or "Ln" (Lₙ, L_n, L₂): letters that run on
 * past a symbol make a word, not that element (Ala, Alloc are not aluminum). Shared by every reader
 * of a metal label (isMetalLabel, leadingMetal and through it the electron count).
 */
const LEADING_SYMBOL = /^\[?(?:\(?L\)?[nₙ\d₀-₉_]*)?\]?\s*\[?([A-Z][a-z]?)(?![a-z])/;

/** A ligand in brackets that may stand before its metal, with its count, or a halide. */
const FIRST_LIGAND = /\((PPh3|(?:Me|Et|Ph|Bn|Cy|Mes|(?:t|n)-?Bu|i-?Pr)NC|CN(?:Me|Et|Ph|Bn|Cy|Mes|(?:t|n)-?Bu|i-?Pr)|Ph3P|PCy3|PMe3|PEt3|PtBu3|Pn-?Bu3|PBu3|Pi-?Pr3|Pt-?Bu2(?:Me|Et|Ph|Cy|Bn|(?:[in]-?)?(?:Pr|Bu)|H)|Pt-?Bu(?:Me|Et|Ph|Cy|H)2|PPh2Me|PMePh2|PMe2Ph|PPhMe2|PCy2Ph|AsPh3|(?:Cy|Me|Et|Bu|n-?Bu|t-?Bu|i-?Pr)3P|NCMe|MeCN|NCCH3|CH3CN|NCPh|NCBn|PhCN|bpy|bipy|phen|(?:Me|Et)3N|N(?:Me|Et)3|DPP[MEPBF]|PNP|salen|salophen|TPP|OEP|Pc|TADDOL|VANOL|BINOL|cat|ox|S?I(?:Pr|Mes)|I(?:Cy|Ad|tBu|Me)|CAAC|[XS]Phos|RuPhos|JohnPhos|DavePhos|BrettPhos|t-?BuXPhos|binap|SEGPHOS|DTBM-SEGPHOS|NCEt|NC(?:t-?Bu|i-?Pr)|NCCD3|(?:Et|t-?Bu|i-?Pr|CD3)CN|P\((?:OMe|OEt|OPh|Oi-?Pr|O[int]-?Bu|OBn|OCy)\)3|\((?:MeO|EtO|PhO|BnO|CyO|i-?PrO|[int]-?BuO)\)3P|(?:O|Se?)P(?:Ph|Me|Et|Cy)3|(?:Ph|Me|Et|Cy)3P(?:O|Se?)|N2|CO|OC)\)(\d*)|(?:F|Cl|Br|I)(?![a-z])\d?/g;
/** A metal's label with such ligands first, one to four of them, at least one in brackets. */
const LIGANDS_FIRST = /^((?:\((?:PPh3|(?:Me|Et|Ph|Bn|Cy|Mes|(?:t|n)-?Bu|i-?Pr)NC|CN(?:Me|Et|Ph|Bn|Cy|Mes|(?:t|n)-?Bu|i-?Pr)|Ph3P|PCy3|PMe3|PEt3|PtBu3|Pn-?Bu3|PBu3|Pi-?Pr3|Pt-?Bu2(?:Me|Et|Ph|Cy|Bn|(?:[in]-?)?(?:Pr|Bu)|H)|Pt-?Bu(?:Me|Et|Ph|Cy|H)2|PPh2Me|PMePh2|PMe2Ph|PPhMe2|PCy2Ph|AsPh3|(?:Cy|Me|Et|Bu|n-?Bu|t-?Bu|i-?Pr)3P|NCMe|MeCN|NCCH3|CH3CN|NCPh|NCBn|PhCN|bpy|bipy|phen|(?:Me|Et)3N|N(?:Me|Et)3|DPP[MEPBF]|PNP|salen|salophen|TPP|OEP|Pc|TADDOL|VANOL|BINOL|cat|ox|S?I(?:Pr|Mes)|I(?:Cy|Ad|tBu|Me)|CAAC|[XS]Phos|RuPhos|JohnPhos|DavePhos|BrettPhos|t-?BuXPhos|binap|SEGPHOS|DTBM-SEGPHOS|NCEt|NC(?:t-?Bu|i-?Pr)|NCCD3|(?:Et|t-?Bu|i-?Pr|CD3)CN|P\((?:OMe|OEt|OPh|Oi-?Pr|O[int]-?Bu|OBn|OCy)\)3|\((?:MeO|EtO|PhO|BnO|CyO|i-?PrO|[int]-?BuO)\)3P|(?:O|Se?)P(?:Ph|Me|Et|Cy)3|(?:Ph|Me|Et|Cy)3P(?:O|Se?)|N2|CO|OC)\)\d*|(?:F|Cl|Br|I)(?![a-z])\d?){1,4})([A-Z][a-z]?)(.*)$/;

/**
 * What a carboxylate written from its O2 holds after its C, the Me of O2CMe or the H of a formate, where the group ends: at the
 * label's end or before a ligand in brackets, a halide, another carboxylate or an anion joined by its O, PdO2CMeOAc.
 */
export const CARBOXYLATE = /^(?:H|(?:CH2){1,16}CH3|\(CH2\)[1-9]\d?CH3|C2H5|C3H7|CH3|CHMe2|CMe3|CH2Ph|C6H5|[inst]?-?(?:Pr|Bu)|\((?:[inst]?-?(?:Pr|Bu)|Me|Et|Ph|CF3|CH3|C2H5|C3H7|C6H5)\)|\((?:CH2)?CH3\)|C\(CH3\)3|Me|Et|Ph|CF3)(?=$|[(]|O2C|O(?:Ac|Piv|Bz|Tf|Ts|Ms|H|Me|Et|Ph|Bn|Cy|TMS|TES|TBS|TIPS|Si|CH3|C2H5|C6H5|\(C2H4\)|[in]?-?Pr|[inst]?-?Bu)(?![a-z])|NO3|N3|NH3|SCN|NCS|S(?:Me|Et|Ph|Bn|Cy|[in]?-?Pr|[inst]?-?Bu)(?![a-z])|P(?:Me|Et|Ph|Cy|[in]?-?Pr|[int]?-?Bu)[23](?!(?:F|Cl|Br|I)(?![a-z]))|P\(O|AsPh3|CO(?=$|[(]|(?:F|Cl|Br|I)(?![a-z]))|(?:F|Cl|Br|I)\d?(?![a-z]))/;

/** What holds the far end of a CH2CH2 written (C2H4), a donor with as many groups as it takes: the OMe of TiO(C2H4)OMe, the PPh2 of dppe. */
export const CHAIN_END = /^(?:[OS](?:H|Me|Et|Ph|Bn|CH3|C2H5|CH2CH3|C6H5|[inst]?-?(?:Pr|Bu))|O(?:Si(?:Me|Et|Ph)3|TMS|TES|TBS|TIPS)|[NP](?:H2|H(?:Me|Et|Ph|Bn|Cy)|(?:Me|Et|Ph|Bn|Cy|CH3|C6H5|[inst]?-?(?:Pr|Bu))2))$/;

/** The alkoxide of a glycol's ether or an amino alcohol that is all of a label's end, O(C2H4)OMe, OCH2CH2NMe2 or O(C2H4)O(C2H4)OMe; '' for anything else. */
const glycolate = (text: string): string => { const m = text.length < 60 ? /^(?:O(?:CH2CH2|\(C2H4\))){1,6}/.exec(text) : null; const end = m ? text.slice(m[0].length) : ''; return CHAIN_END.test(end) || /^(?:OAc|O2CMe|O\((?:Me|Et|Ph|Bn|[inst]?-?(?:Pr|Bu))\))$/.test(end) ? text : ''; };

/** An alkoxide or silyloxide as it is written in brackets on its metal, O(C2H4)OMe as OCH2CH2OMe. */
const chainOf = (oxide: string): string => oxide.replace(/-/g, '').replace(/\(C2H4\)/g, 'CH2CH2').replace(/O2CMe$/, 'OAc');

/** One, two or three groups of a silyl with their count, Me2, (t-Bu) or (OEt)3. */
const ON_SILICON = /(?:(?:Me|Et|Ph|Bn|Cy|Vi|CH3|C2H5|C6H5|[inst]?-?(?:Pr|Bu))|\((?:Me|Et|Ph|Bn|Cy|Vi|CH3|C2H5|CH2CH3|C6H5|[inst]?-?(?:Pr|Bu)|O(?:Me|Et|Ph|CH3|C2H5|CH2CH3|C6H5|SiMe3|-?[inst]?-?(?:Pr|Bu)))\))([23]?)(?!\d)/y;
/** Where a silyl of three groups that starts at `from` of `text` ends, SiMe2Ph, Si(t-Bu)(Me)2 or Si(C2H5)3, or 0 where there is none. */
export function silylEnd(text: string, from: number): number {
  if (!text.startsWith('Si', from)) return 0;
  let at = from + 2, n = 0;
  while (n < 3) { // bounded: each turn takes a group, three at most
    ON_SILICON.lastIndex = at;
    const m = ON_SILICON.exec(text);
    if (!m) return 0;
    n += Number(m[1] || 1);
    at += m[0].length;
  }
  return n === 3 ? at : 0;
}

/** A halide where a ligand can stand: Cl, not the C of CO nor the I of Ir. */
const HALIDE_AT = /^(?:Cl|Br|F|I)(?![a-z])/;

/** A group on phosphorus with its count, as written in a phosphine's formula. */
const ON_PHOSPHORUS = /(3,5-Xyl|[omp]-Tol|Ph|Mes|Ar|HetAr|Het|Me|Et|n-?Pr|i-?Pr|n-?Bu|i-?Bu|s-?Bu|t-?Bu|Pr|Bu|Cy|Bn|Tol|Ad|H)([23]?)/y;

/** A label with a ring ligand ([1]) or a chelate or ring in brackets ([2]), its count ([3]), a transition metal ([4]; not the P of a PtBu2 or N of an NiPr2) and the metal's other ligands ([5]). */
const RING_FIRST = /^(?:(Cp[*′]?|C5H5|C5Me5|Ind|Tp\*?)|\((Cp[*′]?|Tp\*?|C5H5|C5Me5|Ind|cod|COD|nbd|NBD|bpy|bipy|dmbpy|dtbbpy|dtbpy|phen|tpy|terpy|en|dppm|dppe|DPPE|dppp|dppb|dppf|dcpe|dmpe|dme|BINAP|Xantphos|TMEDA|tmeda|acac|NO)\))(\d?)(?!Pt-?Bu|Ni-?(?:Pr|Bu))([A-Z][a-z]?)(?=[A-Z([])(.{1,80})$/;
/** One with neutral ligands in brackets ([3]) between its cyclopentadienyls ([1], their count [2]) and the metal ([4]). */
const RING_THEN = /^(Cp[*′']?|C5H5|C5Me5|Ind)([23]?)((?:\((?:CO|C2H4|NO|PPh3|PMe3|PEt3|PCy3|MeCN|NCMe|cod|COD|nbd|NBD|bpy|bipy|phen|dppe|dppm|dppp|dmpe)\)[1-4]?){1,3})(?!Pt-?Bu|Ni-?(?:Pr|Bu))([A-Z][a-z]?)(?![a-z\d])(.{0,80})$/;
/**
 * Other ligands that say such a label is left as written: a counterion with no brackets, a chain of sulfur, selenium or tellurium atoms (the
 * titanocene pentasulfide Cp2TiS5, whose label the reader keeps as one chain), a ferrocenyl's C5H4, an acyl's C(O).
 */
const NOT_TURNED = /(?:PF6|BF4|SbF6|BPh4)\)?\d?$|(?:ClO4|NO3|OTf|TfO|NTf2|Tf2N|I3|(?:S|Se|Te)[2-9])$|C5H4|C\(=?O\)/;

/** Nor one with alkoxides or thiolates counted with no brackets, Cp2MoSPh2 and CpTiOiPr3, which the label's reader sets by the metal's state. */
const COUNTED_BARE = /[OS](?!Cl|Br|F|I(?!nd)|i(?:Me|Et|Ph))[a-z]?-?[A-Z][a-z]{0,3}[2-6]/;

/** Whether text names a metal among its elements, the Sn of (CO)2SnPh3 or the Na of (CO)2Na. */
const namesMetal = (text: string): boolean => [...text.matchAll(/([A-Z][a-z]?)(?![a-z])/g)].some((m) => !GROUP_LIKE.has(m[1]) && isMetal(elementNumber(m[1]) ?? 0));

/**
 * A phosphine's formula out of its brackets, with its P first and its tert-butyls in brackets, where Pt would be platinum: MePPh2 and
 * Ph2PMe as PMePh2 and PPh2Me, tBu2PTol as P(tBu)2Tol. Null for anything but one P with three groups or hydrogens.
 */
function phosphine(name: string): string | null {
  const groups: string[] = [];
  let on = 0, at = 0, donor = false, tert = 0;
  while (at < name.length) { // bounded: each turn moves on by the P or a group
    // (a group in brackets of its own, the (o-Tol) of (o-Tol)PtBu2 or the (tBu)2 of PhP(tBu)2)
    const inner = name[at] === '(' ? /^\(([\w,-]{2,8})\)([23]?)/.exec(name.slice(at, at + 12)) : null;
    if (inner) {
      ON_PHOSPHORUS.lastIndex = 0;
      if (ON_PHOSPHORUS.exec(inner[1])?.[0] !== inner[1]) return null;
      const n = Number(inner[2] || 1);
      on += n;
      if (on > 3) return null;
      if (/^t-?Bu/.test(inner[1])) tert += n; else groups.push(`(${inner[1]})${inner[2]}`);
      at += inner[0].length;
      continue;
    }
    if (!donor && name[at] === 'P' && !/^P[hr]/.test(name.slice(at, at + 2))) { donor = true; at++; continue; }
    ON_PHOSPHORUS.lastIndex = at;
    const m = ON_PHOSPHORUS.exec(name);
    if (!m) return null;
    on += Number(m[2] || 1);
    if (on > 3) return null;
    if (/^t-?Bu/.test(m[0])) tert += Number(m[2] || 1); else groups.push(/^(?:3,|[omp]-)/.test(m[0]) ? `(${m[1]})${m[2]}` : m[0].replace('-', ''));
    at += m[0].length;
  }
  if (!donor || on !== 3) return null;
  if (tert === 3) return 'PtBu3';
  const hydrogens = groups.filter((g) => g.startsWith('H')), others = groups.filter((g) => !g.startsWith('H'));
  return `P${hydrogens.join('')}${tert ? `(tBu)${tert > 1 ? tert : ''}` : ''}${others.join('')}`;
}
/** Whether a name is a phosphine's: one P with three groups or hydrogens, in any order. */
export const isPhosphine = (name: string): boolean => phosphine(name) !== null;

/** An amine written with its groups before its N, Me2NiPr or Et2NiBu, where the N and the group's first letter would spell nickel. */
export const AMINE_FIRST = /^(?:Me|Et|Ph|Cy|Bn|(?:[int]-?)?(?:Pr|Bu))2N(?:[in]-?(?:Pr|Bu))$/;

/** A group on an O written out, for phosphorusLigand: the CH2CH3 of Ph2POCH2CH3. */
const ON_OXYGEN = /(CH2CH3|C2H5|CH3|C6H5|SiMe3|TMS|TBS)/y;

/**
 * A phosphine, phosphite, phosphonite or phosphinite's formula out of its brackets with its P first, whatever way round it is written:
 * MeOPPh2, Ph2POMe and (MeO)2PPh as P(OMe)Ph2 and P(OMe)2Ph, (o-Tol)3P as P(o-Tol)3. Null for anything but one P with three groups.
 */
function phosphorusLigand(name: string): string | null {
  const plain = phosphine(name);
  if (plain || name.length > 40 || !/O|\(/.test(name)) return plain;
  const carbon: string[] = [], oxygen: string[] = [];
  let on = 0, at = 0, donor = false;
  while (at < name.length) { // bounded: each turn moves on by the P or a group
    if (!donor && name[at] === 'P' && !/^P[hr]/.test(name.slice(at, at + 2))) { donor = true; at++; continue; }
    // (a group in brackets of its own, (MeO)2, (OMe)3 or (o-Tol)3, or one with none, the MeO before the P and the OMe after it)
    const open = name[at] === '(', close = open ? name.indexOf(')', at) : -1;
    if (open && close < 0) return null;
    const first = (open || donor) && name[at + (open ? 1 : 0)] === 'O';
    ON_PHOSPHORUS.lastIndex = at + (open ? 1 : 0) + (first ? 1 : 0);
    ON_OXYGEN.lastIndex = ON_PHOSPHORUS.lastIndex;
    const long = first ? ON_OXYGEN.exec(name) : null, m = long ? [long[0], long[0], ''] : ON_PHOSPHORUS.exec(name);
    if (!m || m[1] === 'H' || (open && m[2])) return null;
    let end = at + (open ? 1 : 0) + (first ? 1 : 0) + m[0].length;
    const last = !first && (open || !donor) && name[end] === 'O' && !m[2];
    if (last) end++;
    if (open && end !== close) return null;
    // (O with a count, POMe3 or PO2Me, is an oxide's or an acid's)
    if (first && !open && m[2]) return null;
    const count = open ? /^[23]?/.exec(name.slice(close + 1))![0] : m[2];
    on += Number(count || 1);
    if (on > 3) return null;
    const group = m[1].replace(/^([nist])-/, '$1');
    if (first || last) oxygen.push(`(O${group})${count}`);
    else carbon.push(/^(?:3,|[omp]-|[ts]Bu)/.test(group) ? `(${group})${count}` : group + count);
    at = open ? close + 1 + count.length : end;
  }
  if (!donor || on !== 3) return null;
  return `P${oxygen.join('')}${carbon.join('')}`;
}

/** A phosphinite or phosphonite that is a label of its own, written with an O after its P, Ph2POEt, with its P first; null for any other. */
export const loosePhosphinite = (label: string): string | null => (/[A-Za-z\d)]P\(?O[A-Za-z]/.test(label) ? phosphorusLigand(label) : null);

/** A sulfoxide written S and O last, Et2SO (metalLigand). */
const SULFOXIDE = /^(?:Me|Et|Ph|Bn|(?:[inst]-?)?(?:Pr|Bu))2SO$/;
/** A thioether written S last, Me2S or i-Pr2S, whose S would take one group and the other its carbon. */
const THIOETHER = /^(Me|Et|Ph|Bn|(?:[int]-?)?(?:Pr|Bu))2S$/;

/** Whole molecules that are ligands and are read as a chain, or as the metal's other atoms, when written before their metal; and those only a halide with them needs. */
const MOLECULE_LIGAND = /^(?:(?:Me|Et|Ph)2SO|OSMe2|CO|OC|NH3|H3N|H2O|OH2|THF|Et2O|OEt2|SMe2|SEt2|SPh2)$/;
const NAMED_LIGAND = /^(?:py|bpy|bipy|phen|en|tmeda|TMEDA|cod|COD|nbd|NBD|dppm|dppe|dppp|dppb|dppf|MeCN|NCMe|CH3CN|NCCH3|PhCN|NCPh|NCBn|DMSO|dmso|DMF|dmf|AsPh3|Ph3As)$/;

/**
 * A label with whole molecules in brackets before its metal, and halides with them or not, written with the metal first:
 * (CO)4Fe as Fe(CO)4, (OC)5MnBr as Mn(CO)5Br, Cl2(PPh3)2Pd as PdCl2(PPh3)2, (HPPh2)2PdCl2 as Pd(HPPh2)2Cl2. A count of the metal
 * stays with it, (CO)8Co2 as Co2(CO)8. Null for any other label.
 */
function metalFirst(label: string): string | null {
  const groups: string[] = [], halides: string[] = [];
  let at = 0, moves = false;
  while (at < label.length) { // bounded: each turn moves on by a halide or a bracket
    const halide = HALIDE_AT.exec(label.slice(at, at + 3));
    const end = halide ? at + halide[0].length : label[at] === '(' ? closing(label, at) + 1 : 0;
    if (!end) break;
    const name = halide ? '' : label.slice(at + 1, end - 1), digits = /^\d{0,2}/.exec(label.slice(end, end + 2))![0];
    if (digits.startsWith('0')) return null;
    if (halide) halides.push(halide[0] + digits);
    else {
      const own = MOLECULE_LIGAND.test(name) || THIOETHER.test(name) || phosphorusLigand(name) !== null || AMINE_FIRST.test(name) || smallMolecule(name) !== null;
      if (!own && !NAMED_LIGAND.test(name)) return null;
      moves ||= own;
      groups.push(`(${name})${digits}`);
    }
    at = end + digits.length;
  }
  const metal = /^([A-Z][a-z]?)(?![a-z])(\d*)/.exec(label.slice(at));
  if (!metal || !groups.length || !(moves || halides.length) || GROUP_LIKE.has(metal[1]) || ALKALI_METAL.test(metal[1]) || !isMetal(elementNumber(metal[1]) ?? 0)) return null;
  // (the digit of an ion with more ligands than metalAfterLigands takes, Cl(H2O)6Fe3+, is its charge, not a count)
  if (metal[2] && /^[+\-−]/.test(label.slice(at + metal[0].length))) return null;
  // (a phosphine's own P or N, (CO)2PtBu3, is no metal)
  if (/^(?:Pt-?Bu|N(?:iPr|iBu))/.test(label.slice(at))) return null;
  return metal[0] + halides.join('') + groups.join('') + label.slice(at + metal[0].length);
}

/** Where the bracket opened at `at` closes, or -1. */
function closing(label: string, at: number): number {
  let depth = 0;
  for (let i = at; i < label.length; i++) if (label[i] === '(') depth++; else if (label[i] === ')' && !--depth) return i;
  return -1;
}

const ALKALI_METAL = /^(?:Li|Na|K|Rb|Cs|Fr)$/;

/**
 * A formula of one metal after its ligands, in brackets or cyclopentadienyls, with a charge typed as 1 to 4 and a sign or as signs:
 * (PPh3)2Pd2+, (NH3)4Cu2+, Cp2Zr2+, (CO)4Fe2−. The number is the metal's charge, not a count of metals, which a dimer has written
 * first or with a count of its own before the charge. Halides may stand with the ligands, Cl2(PPh3)2Pd2+, or alone, Cl4Pt2−. Past six ligands (ten of water
 * or ammonia, (H2O)9Nd3+, halides among them), a cyclopentadienyl counted as two, it can be a cluster's,
 * (CO)9Co3+, Cp2(CO)4Fe2+, and so are four carboxylates, which bridge two, (OAc)4Rh2+. An alkali metal's one charge is the reader's
 * own, (THF)4Li+, and L names no ligand.
 */
export function metalAfterLigands(formula: string): { metal: string; ligands: string[]; signs: string } | null {
  const end = /([A-Z][a-z]?)(?:([1-4])([+\-−])|(\+{1,4}|[\-−]{1,4}))$/.exec(formula);
  if (!end || !end.index || GROUP_LIKE.has(end[1]) || ALKALI_METAL.test(end[1]) || !isMetal(elementNumber(end[1]) ?? 0)) return null;
  // (four bridging carboxylates, however they are spelled, hold two metals whatever else stands with them:
  // (OAc)4Rh2+ and (OAc)4(H2O)2Rh2+ alike are the dimer's, not one metal with a 2+ charge)
  // (the axial ligands may be written before the four as well as after them, (H2O)2(OAc)4Rh2+)
  if (/^(?:\([^()]*\)\d*|(?:F|Cl|Br|I)\d?)*\((?:OAc|AcO|OPiv|PivO|OBz|BzO|TFA|O2C[^()]*|[^()]*(?:CO2|COO))\)4(?:\([^()]*\)\d*|(?:F|Cl|Br|I)\d?)*[A-Z][a-z]?2[+\-−]$/.test(formula)) return null;
  const ligands: string[] = [];
  let at = 0, sites = 0, groups = 0;
  const most = /^(?:(?:F|Cl|Br|I)\d?|\((?:H2O|OH2|NH3)\)\d*)+[A-Z][a-z]?[\d+\-−]+$/.test(formula) ? 10 : 6;
  while (at < end.index) { // bounded: each turn moves on by a halide, a Cp or a bracket
    // (a cyclopentadienyl in brackets of its own, (Cp)2 or (C5H5)2, holds the two sites a bare Cp does)
    const boxedCp = /^\((?:Cp\*?|C5H5|C5Me5)\)/.exec(formula.slice(at, at + 8));
    const from = at, cp = formula.startsWith('Cp', at) || !!boxedCp, halide = HALIDE_AT.exec(formula.slice(at, at + 3));
    if (!halide) groups++;
    if (halide) at += halide[0].length;
    else if (boxedCp) at += boxedCp[0].length;
    else if (cp) at += formula[at + 2] === '*' ? 3 : 2;
    else {
      if (formula[at] !== '(' || formula.startsWith('(L)', at)) return null;
      let depth = 0;
      do { if (formula[at] === '(') depth++; else if (formula[at] === ')') depth--; at++; } while (depth && at < end.index);
      if (depth) return null;
    }
    const digits = /^\d*/.exec(formula.slice(at, Math.min(at + 4, end.index)))![0];
    if (digits.startsWith('0')) return null;
    at += digits.length;
    sites += (cp ? 2 : 1) * Number(digits || 1);
    if (sites > most) return null;
    ligands.push(formula.slice(from, at));
  }
  // (of halides alone only a 2− to 4−: Cl4Au− is read as it is, and ClPd2+ can be two metals)
  if (!groups && !(end[2] && end[3] !== '+')) return null;
  // (one metal: not one with another in a ligand; the Pt of PtBu3 and the Ni of NiPr2 are no metals)
  // (the N of NiPr2 is no metal where the label reader reads it so: at the start of the ligand or after an atom a
  // group bonds from. After a group, (Me2NiPr)2Pd2+, the reader has nickel, so the label names two metals and is
  // left unread. A PtBu is the P of a phosphine wherever it is written, as the label reader reads it)
  const notMetal = (l: string): string => {
    // (an amine spelled with its groups before its N, (Me2NiPr)2, as the label reader reads it)
    const inner = /^\((.+)\)\d*$/.exec(l)?.[1] ?? l;
    const amine = AMINE_FIRST.test(inner) ? l.replace(/N(?:i-?Pr|i-?Bu)/g, '') : l;
    return amine.replace(/Pt-?Bu/g, '').replace(/(^|[([]|Si|[HCNOS])N(?:i-?Pr|i-?Bu)/g, (_all: string, before: string) => before);
  };
  if (ligands.some((l) => (notMetal(l).match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && s !== 'Cp' && isMetal(elementNumber(s) ?? 0)))) return null;
  return { metal: end[1], ligands, signs: end[4] ?? end[3].repeat(Number(end[2])) };
}

/**
 * A phosphine written with no brackets between its metal and a halide or another group, ClPdPPh3Cl or PdPPh3(OAc)2, in brackets of
 * its own, ClPd(PPh3)Cl: the halide is the metal's, not the phosphorus's. Any other label as it is.
 */
function phosphineBracketed(label: string): string {
  for (const m of label.matchAll(/[A-Z][a-z]?(?![a-z])/g)) {
    if (GROUP_LIKE.has(m[0]) || !isMetal(elementNumber(m[0]) ?? 0)) continue;
    const before = /^(?:(?:Cl|Br|I(?!Pr|Mes)|F)\d?(?![a-z])|\([A-Za-z\d]{2,12}\)\d?){0,4}/.exec(label.slice(m.index + m[0].length))![0];
    const from = m.index + m[0].length + before.length, name = /^P(?:(?:Ph|Me|Et|Cy|[int]-?(?:Pr|Bu)|Pr|Bu)[23]?){1,3}(?=(?:Cl|Br|I|F|Me|O(?:Ac|Tf|Ts|Ms|Bz|Piv|H|Me|Et|Ph|Bn|TFA|THP|Cy|TMS|TES|TBS|TIPS|TBDMS|TBDPS|Si(?:Me|Et|Ph|i-?Pr|Pr)3|SiMe2t-?Bu|(?:[inst]-?)?(?:Pr|Bu))|S(?:Me|Et|Ph|Bn|H|(?:[inst]-?)?(?:Pr|Bu))|OCOCF3|Si(?:Me|Et|Ph|i-?Pr)3|NTf2|CN|SCN|NCS|N3(?!\d)|NO3(?!\d)|ClO4|BF4|PF6|AsF6|SbF6|H(?=$))(?:\d?(?:$|[A-Z(+−-])|\d?\d[+−-])|\((?!P))/.exec(label.slice(from, from + 24))?.[0];
    // (an N-heterocyclic carbene before an anion that has no bond to it, AuIPrSbF6)
    const carbene = /^S?I(?:Pr|Mes)(?=(?:ClO4|BF4|PF6|AsF6|SbF6|NO3|N3|NCS|SCN|OT[fs]|H)$)/.exec(label.slice(from))?.[0];
    if (carbene) return `${label.slice(0, from)}(${carbene})${label.slice(from + carbene.length)}`;
    if (!name) continue;
    // (the longest that is a whole phosphine: the Me of PdPPh3Me is the metal's, that of PdPPh2MeCl2 the phosphine's; never one that a count follows, PdPPh2Me2Cl)
    for (let end = name.length; end > 3; end--) if (isPhosphine(name.slice(0, end)) && !/^\d/.test(label.slice(from + end))) return `${label.slice(0, from)}(${name.slice(0, end)})${label.slice(from + end)}`;
  }
  return label;
}

/** A label that ends in one raised sign, with it on the line: (CO)4Fe2⁻ as (CO)4Fe2−. */
const plainSign = (label: string): string => label.replace(/[⁺⁻]$/, (s) => (s === '⁺' ? '+' : '−'));

const spelled = new Map<string, string>();
/** The groups of one bond an alkyl or silyl chain in brackets is written with, for chainGoesOn. */
const ONE_BOND_GROUP = /^(?:Me|Et|Ph|Bn|Cy|(?:[nist]-?)?(?:Pr|Bu)|Cl|Br|[HDFI](?![a-z]))(\d*)/;

/**
 * Whether the alkyl or silyl groups written in brackets after a metal, the (CEt2CH2) of BrMg(CEt2CH2), leave a bond free besides the
 * metal's: a chain that joins the drawing by its far end, not a group of the metal's own as in ClZn(CF3), ClSn(CMe3) or ClMg(SiMe3).
 * Counted from the bonds each atom has (two free on a chain, two more for each C, Si, Ge or Sn, one less for each group on it).
 */
function chainGoesOn(text: string): boolean {
  if (!/^\(O?(?:C(?:\(|(?:[nist]-?)?(?:Pr|Bu)|Me|Et|Ph|Bn|Cy|Cl|Br|[FDI](?![a-z]))|(?:Si|Ge|Sn)(?!-?(?:Pr|Bu)))/.test(text) || text.length > 200) return false;
  let left = 2, i = 0;
  const open: number[] = [];
  // bounded: i grows by at least one character each time
  while (i < text.length) {
    const rest = text.slice(i), oxo = /^\(=?[OS]\)/.exec(rest), one = ONE_BOND_GROUP.exec(rest), atom = /^(?:C(?![a-z])|Si|Ge|Sn|[NPOS](?![a-z]))(\d*)/.exec(rest);
    if (oxo) { left -= 2; i += oxo[0].length; continue; }
    if (rest[0] === '(') { open.push(left); i++; continue; }
    if (rest[0] === ')') {
      const n = /^\)(\d*)/.exec(rest)!, before = open.pop();
      if (before === undefined) return false;
      left = before + (left - before) * Number(n[1] || 1);
      i += n[0].length;
      continue;
    }
    const hit = one ?? atom;
    if (!hit) return false;
    left += Number(hit[1] || 1) * (one ? -1 : /^[OS](?!i|n)/.test(rest) ? 0 : /^[NP]/.test(rest) ? 1 : 2);
    i += hit[0].length;
  }
  return !open.length && left >= 2;
}

/** The dimethyl- and di-tert-butylbipyridine written with their positions, 4,4'-Me2bpy and 4,4'-(tBu)2bpy, by the names the label reader knows; and tBu2bpy, which is the 4,4' one. */
export const namedBipyridine = (label: string): string => (!label.includes('bpy') || label.length > 200 ? label
  : label.replace(/4,4['′’]-?(?:(Me2|\(Me\)2|\(CH3\)2)|t-?Bu2|\(t-?Bu\)2)-?bpy(?![a-z])/g, (_all, methyl: string | undefined) => (methyl ? 'dmbpy' : 'dtbbpy')).replace(/(^|\()t-?Bu2-?bpy(?![a-z])/g, '$1dtbbpy'));

/** Two to five ligands in brackets, a carbonyl among them, then their one metal and at most one ligand or charge: (CO)2(acac)Rh, (Cp)(CO)2FeI. */
const CARBONYLS_THEN = /^((?:\((?:CO|OC|PPh3|PMe3|PEt3|PCy3|Ph3P|Me3P|NO|py|THF|MeCN|Cp\*?|Cp′|C5H5|C5Me5|C6H6|p-cymene|Ind|Tp\*?|acac|hfac|Cl|Br|I|H|Me|Et|Ph|OAc|O2CMe)\)[2-6]?){2,5})([A-Z][a-z]?)(?![a-z\d])((?:Cl|Br|I|H|Me|Et|Ph|\((?![IV]+\))[A-Z][A-Za-z\d]{0,5}\))?(?:[+\-−]|[23]\+)?)$/;
/** Whether those ligands are surely the metal's: carbonyls with a count, or one with no alkyl or aryl beside it, as an acyl has; and a ligand beside them that is no neutral phosphine or solvent. */
const onOneMetal = (ligands: string, after: string): boolean => /\((?:Cp|C5|C6|p-c|Ind|Tp|acac|hfac|Cl|Br|I\)|H\)|Me\)|Et\)|Ph\)|OAc|O2C|NO)/.test(ligands) && (/\((?:CO|OC)\)[2-6]/.test(ligands) || (/\((?:CO|OC)\)/.test(ligands) && !/\((?:Me|Et|Ph)\)|\)[2-6]/.test(ligands.replace(/\((?:PPh3|PMe3|PEt3|PCy3|Ph3P|Me3P)\)[2-6]/g, '')) && !/^(?:Me|Et|Ph)|^\((?:Me|Et|Ph)\)/.test(after)));
/** What may stand right before a carbene's name with no bracket between: a halide, or a metal that seldom has two hydrides, whose H2 is the carbene's: AuClH2IMes and PdH2IMes, but not CH2IMes or RuH2IPr. */
const BEFORE_CARBENE: ReadonlySet<string> = new Set(['F', 'Cl', 'Br', 'I', 'Ni', 'Pd', 'Cu', 'Ag', 'Au']);
/** The hydrogens of a water, an amine or hydrogen sulfide after IMes or IPr, IMesH2O or IMesH2NPh, not those of its ring; IPrH2OTf, IPrH2NMe2, IMesH2OH2 and IMesH2NiCl2 have the ligand or the metal after it. */
const OTHER_H2 = /^(?:\d|O(?!s|Ac|T[A-Z]|Tf|Ts|Ms|Bz|Piv|SO2|NO2|ClO\d|H(?![a-z\d])|H2|Me|Et|Ph|Bn|Cy|Ar|Mes|Si|2C(?![a-z])|\(|C(?![a-z])|[inst]?-?(?:Pr|Bu))|N(?![abd]|p(?!-)|i(?!-?(?:Pr|Bu))|Tf|C(?![a-z]|[26][HF]|H[23])|O(?![a-z])|3|H(?![a-z])|H[inst]-?(?:Pr|Bu)|(?:Me|Et|Ph|Cy|Bn|Ar|TMS|SiMe3|T[sf]|Ms|[inst]?-?(?:Pr|Bu)|\([A-Za-z\d]{1,12}\)){2}(?![a-z\d])|\([A-Za-z\d]{1,12}\)H(?![a-z\d])|\((?:[^()]|\([^()]{1,12}\)){1,24}\)2|(?:Me|Et|Ph|Cy|Bn|Ar|TMS|[inst]?-?(?:Pr|Bu))2)|S(?:$|[^A-Za-z]))/;
/** A metal of groups 7 to 10 with IPrH2 or IMesH2 and only ligands that give a pair, in brackets. */
const HYDRIDE_COMPLEX = /^\[?(?:Mn|Re|Fe|Ru|Os|Co|Rh|Ir|Pt)I(?:Pr|Mes)H2(?:\((?:CO|P(?:Me|Et|Ph|Cy|[in]Pr|tBu)3|NH3|MeCN|NCMe|py|THF|dpp[empbf]|cod|COD|C2H4|CH3CN|NCCH3|S?I(?:Pr|Mes))\)\d?){0,6}\]?(?:\d?[+\-−⁺⁻]|[²³][⁺⁻])?$/;
/** A saturated carbene with an alkoxide or amide after it that ends the label: one bracket on its O or N, but a ligand's of its own. */
// redos-ok: at most 40 characters in the bracket, each read one way
const CARBENE_THEN = /(SI(?:Pr|Mes))(O\((?!acac|py|bpy|OAc|OTf|O2|OH)(?:[^()]|\([^()]{1,12}\)\d?){1,40}\)|N\([A-Za-z\d]{1,12}\)H)(?=\]?(?:\d?[+\-−⁺⁻])?$)/;
/** A methyl or phenyl of a coinage metal, nickel or palladium right before H2IPr, AuMeH2IPr. */
const ALKYL_ON_LATE = /^\[?(?:Ni|Pd|Cu|Ag|Au)(?:Cl|Br|I|F)?(?:Me|Et|Ph|Bn)$/;
/**
 * The saturated carbenes SIMes and SIPr by those names where they are written as IMes and IPr with two hydrogens on the ring, H2IMes and
 * IMesH2. Not where the H2 is another atom's: CH2IMes, NH2IPr, IMesH2O; nor two hydrides, right after their metal, RuH2IPr.
 */
const saturatedCarbene = (label: string): string => (!/H2I(?:Mes|Pr)|I(?:Mes|Pr)H2/.test(label) ? label
  // (the water of PdCl2IMesH2O, in brackets of its own)
  // (and that of (IMesH2O), a ligand beside it; not the hydrogens of SIPr before an alkoxide, IPrH2O(tBu), so only before a bracket that starts as a ligand of its own does)
  : label.replace(/\((I(?:Mes|Pr))H2O\)(?!\d)/g, '($1)(H2O)').replace(/(I(?:Mes|Pr))H2O(?=$|[)\]+·.]|(?:Cl(?!O\d)|Br|[IF])(?![a-z])|\((?=C[lO](?![a-z\d])|CN|CH3CN|C2H4|C6H6|Cp|Br|[IF](?![a-z])|H[)2]|N(?!p)|O|P(?![a-z]|h\)|h[12-]|r|iv)|S(?!i)|(?:Me|Et|Ph|Cy|[inst]?-?(?:Pr|Bu))(?:CN|OH|\d?[PNS](?![a-z]))|py|bpy|phen|d[mp]|D[Mm]|[Tt][Hh][Ff]|[Cc][Oo][Dd]|nbd|acac))/g, '$1(H2O)').replace(/H2I(Mes|Pr)(?![a-z*])|I(Mes|Pr)H2/g, (all: string, after: string | undefined, before: string | undefined, at: number, whole: string) => {
    // (two hydrides after the carbene, RuIPrH2(CO)3, on a metal of groups 7 to 10 that nothing else in its label has a bond with)
    if (before && HYDRIDE_COMPLEX.test(whole)) return all;
    const beside = /[A-Za-z]{1,2}$/.exec(whole.slice(Math.max(0, at - 2), at))?.[0], atom = beside && (/[A-Z][a-z]?$/.exec(beside)?.[0] ?? beside);
    return (atom && !(before ? !/^[CNOPSBH]$/.test(atom) : BEFORE_CARBENE.has(atom) || ALKYL_ON_LATE.test(whole.slice(0, at))) && !/I(?:Mes|Pr)$/.test(whole.slice(Math.max(0, at - 4), at))) || (before && OTHER_H2.test(whole.slice(at + all.length, at + all.length + 30))) ? all : `SI${after ?? before}`;
  })
  // (the alkoxide or amide right after it, SIPrO(C6F5) or SIPrN(Dipp)H, in brackets of its own: an O before a bracket is otherwise the metal's oxide)
  .replace(CARBENE_THEN, '$1($2)'));

/** Equivalent spellings of coordination formulas for the chemistry reader. Keep the drawn text. */
export function metalFormula(label: string): string {
  // (asked several times for every label each time a drawing is read: kept, of the very long ones only the last)
  let t = spelled.get(label);
  if (t === undefined) {
    // (a substituted Cp with a typewriter's apostrophe, Cp'Mn(CO)3, is Cp′)
    t = spellMetal(looseLigands(saturatedCarbene(namedBipyridine(label.length < 200 ? clearerComplex(label.replace(/Cp['’](?![a-z])/g, 'Cp′'), namesTransition) : label))));
    // (and one seen as such only when what is before it has its brackets, the cyanide of AuCNIPrH2)
    const again = saturatedCarbene(t);
    if (again !== t) t = spellMetal(again);
    if (spelled.size >= 5000) spelled.clear();
    if (label.length > 200) { for (const long of spelled.keys()) if (long.length > 200) { spelled.delete(long); break; } }
    spelled.set(label, t);
  }
  return t;
}
/** One ligand that may stand between a metal and a cyanide of its own: a halide, an alkyl, a Cp or a phosphine, whole. */
const LIGAND_BEFORE = /(?:Cl|Br|I|F)(?![a-z])\d?|(?:Me|Et|Ph|Cp\*?)\d?|P(?:Ph|Me|Et|Cy|[int]-?(?:Pr|Bu))3/y;
/** Whether a text is nothing but such ligands and groups in brackets. */
function ligandsOnly(text: string): boolean {
  let at = 0;
  while (at < text.length) { // bounded: each turn moves on by a ligand or a bracket
    const end = text[at] === '(' ? closing(text, at) + 1 : 0;
    LIGAND_BEFORE.lastIndex = at;
    const m = end ? null : LIGAND_BEFORE.exec(text);
    if (!end && !m) return false;
    at = end ? end + (/\d/.test(text[end] ?? '') ? 1 : 0) : at + m![0].length;
  }
  return true;
}
/** Metals whose cyanides often keep an oxo, VO(CN)2 and MoO2(CN)2. */
/** Metals whose porphyrins take an O2, as dioxygen (Cr, Mn, Fe, Co, Ru, Rh: Jones, Summerville and Basolo, Chem. Rev. 1979, 79, 139) or as a peroxide or two oxides. */
const DIOXYGEN_METALS: ReadonlySet<string> = new Set(['Ti', 'Cr', 'Mn', 'Fe', 'Co', 'Nb', 'Mo', 'W', 'Ru', 'Os', 'Rh', 'Ir']);
/** The end of a label after a porphyrin's O2: nothing, or one ligand of one place in brackets, and the complex's charge. */
const AFTER_O2 = /^(?:\((?:py|C5H5N|NC5H5|(?:[\dN]-?)?(?:Me)?Im|NMI|NH3|H3N|H2O|OH2?|CO|OC|CN|NO|MeCN|NCMe|CH3CN|NCCH3|THF|thf|OC4H8|C4H8O|DMSO|dmso|Me2SO|OSMe2|P(?:Ph|Me|Et|Cy)3|(?:Ph|Me|Et|Cy)3P|PR3)\))?(?:$|[\].·•\s]|\d?[+\-−⁺⁻]$)/;
/**
 * The metals whose porphyrins with an O2 written after them, Ru(TPP)O2 or OsTPPO2, are dioxo complexes of the metal(VI), not dioxygen
 * ones: the trans-dioxoruthenium(VI) porphyrins of Groves and Quinn, J. Am. Chem. Soc. 1985, 107, 5790, and osmium's, molybdenum's and
 * tungsten's like them. In brackets, Ru(TPP)(O2), it is a dioxygen on any metal.
 */
const DIOXO_PORPHYRINS: ReadonlySet<string> = new Set(['Ru', 'Os', 'Mo', 'W']);
/**
 * Whether a porphyrin can stand after this start of a label with an O of its own ligand after it, the O2 of CoTPPO2: right after a metal that takes a dioxygen,
 * or with one aryl or methyl between them, FeC6F5TPPO2. After any other ligand, PdCl2TPPO2, or on another metal, ZnTPPO2, it is triphenylphosphine oxide.
 */
function porphyrinWithO(start: string): boolean {
  const m = /^(?:\[|\(|(?:Li|Na|K|Rb|Cs)(?:\d?\[)?)?([A-Z][a-z]?)\(?(?:C6[HF]5|Ph|Me)?\)?$/.exec(start);
  return !!m && DIOXYGEN_METALS.has(m[1]);
}
/** What a porphyrin named with no brackets may stand after: a metal or a ligand before it, not the T of TTPP. */
const BEFORE_PORPHYRIN = /[a-z\d)\]OVWUYFIS]$|^\[?(?:K|[A-Z][a-z]H)$/;
/**
 * The ligand that TPP, OEP or TPPO without brackets is after this start of a metal's label, and before this rest: "TPPO" for the
 * phosphine oxide of RuCl2(PPh3)2TPPO and PdCl2TPPO2, the porphyrin of ZnTPP, VOTPP and MnTPPOAc, and "TPPTS" for that
 * phosphine. "" where the letters are a part of another ligand's name, TTPP, TPPS4, TPPMS or TPPF20, which no list has, and null for none of them.
 */
export function porphyrinAt(start: string, rest: string): string | null {
  if (!/^(?:TPP|OEP)/.test(rest)) return null;
  // (the S of a thiolate or thiocyanate, FeTPPSPh and FeTPPSCN, is a ligand's)
  if (!BEFORE_PORPHYRIN.test(start) || /^(?:TPP|OEP)(?:M?S(?![A-Za-z]|O3)|M?SO3|MS|(?:F|Cl|Br)(?:[4-9]|\d\d)|S(?:Cl|Br|F|I)(?![a-z]))/.test(rest)) return '';
  if (/^TPPTS(?![A-Za-z])/.test(rest)) return 'TPPTS';
  if (rest.startsWith('TPPO')) {
    const next = rest.slice(4), own = porphyrinWithO(start);
    // (another carboxylate than peroxideAfter brackets is unread; not a carbonyl, a cyanide or water after two phosphine oxides)
    if (/^2(?:C(?![a-z]|[ON](?![a-z]))|H(?![a-z\d]))/.test(next)) return '';
    if (!/^[A-Za-z\d]/.test(next) || /^(?:[3-6]|(?:Cl|Br|I|F)[2-4])/.test(next) || (next[0] === '2' && !(own && AFTER_O2.test(next.slice(1))))) return 'TPPO';
    // (a chloride and the phosphine oxide, or a hypochlorite and the porphyrin: which can't be told)
    if (own && /^(?:Cl|Br|I|F)(?![a-z])/.test(next)) return '';
    // (an alkoxide's or a carboxylate's O, MnTPPOAc, is no phosphine oxide's)
    if (next[0] !== '2' && !own && !/^(?:Ac|H|Me|Et|Tf|Ts|Ms|Si|TMS|TES|TBS|TBDMS|TIPS|Ph|Bz|Bn|Piv|C[\dH]|[nit]?-?(?:Pr|Bu))/.test(next)) return 'TPPO';
  }
  return /^...(?=[a-z])(?!py(?![a-z]))/.test(rest) ? null : rest.slice(0, 3);
}

export const OXO_METALS: ReadonlySet<string> = new Set(['Ti', 'Zr', 'V', 'Nb', 'Ta', 'Cr', 'Mo', 'W', 'Re', 'Os', 'U']);
/** Metals of groups 5 to 9 whose nitrides M≡N are known as complexes with other ligands: Mn(N)(TPP), [Os(N)Cl4]−, Cr(N)(salen) (Greenwood and Earnshaw, 2nd ed., 1997, section 11.3.2). */
export const NITRIDO_METALS: ReadonlySet<string> = new Set(['V', 'Nb', 'Ta', 'Cr', 'Mo', 'W', 'Mn', 'Tc', 'Re', 'Fe', 'Ru', 'Os', 'Ir']);
/** Whether a ligand written on a metal, NPh, NtBu or NSiMe3, is an imido, M=N–R: an N with one group on a metal of groups 4 to 10 (an NH, 4 to 8), which would be an amide a hydrogen short. */
export const isImido = (metal: string, ligand: string): boolean => /^=?N(?:H|Me|Et|Ph|Ar|Cy|Ad|Mes|Bn|Ts|Tol|[omp]-?Tol|Dipp|TMS|SiMe3|CMe3|CF3|C6H5|C6F5|C6H4Me|C6H3iPr2|(?:[inst]-?)?(?:Pr|Bu))$/.test(ligand) && !GROUP_LIKE.has(metal) && (groupNumber(elementNumber(metal) ?? 0) ?? 0) > 3 && groupNumber(elementNumber(metal) ?? 0)! < (/NH$/.test(ligand) ? 9 : 11);
/** Metals whose MCN2 is the cyanamide's formula, M(NCN) (Greenwood and Earnshaw, 2nd ed., 1997, section 8.3): no cyanide where it stands alone. */
export const CYANAMIDES: ReadonlySet<string> = new Set(['Mg', 'Ca', 'Sr', 'Ba', 'Pb']);
/**
 * Cyanides, thiocyanates and cyanates counted on a metal without brackets, or one with a halide after it, in brackets of their own: K4FeCN6 as
 * K4Fe(CN)6, PdCN2dppe as Pd(CN)2dppe, PdCNCl as Pd(CN)Cl; and the hydroxides of an anion, ZnOH42− as Zn(OH)42−. Not calcium cyanamide, CaCN2. Any other label as it is.
 */
function pseudohalidesBracketed(label: string): string {
  if (label.length > 60 || !/(?:CN|SCN|NCS|OCN|NCO)(?:\d|Cl|Br|I|F)|OH\d\d?[-−]$/.test(label)) return label;
  const metal = [...label.matchAll(/[A-Z][a-z]?(?![a-z])/g)].find((m) => !GROUP_LIKE.has(m[0]) && !ALKALI_METAL.test(m[0]) && isMetal(elementNumber(m[0]) ?? 0));
  if (!metal) return label;
  const from = metal.index + metal[0].length, rest = label.slice(from), hydroxides = /^OH([2-6])(\d?[-−])$/.exec(rest);
  if (hydroxides) return `${label.slice(0, from)}(OH)${hydroxides[1]}${hydroxides[2]}`;
  // (on a metal that has oxo cyanides, VOCN2 is VO(CN)2, not a cyanate)
  const m = (OXO_METALS.has(metal[0]) ? /(SCN|NCS|NCO|CN)(?:([2-8])(?!\d)(?![+\-−=≡#])|(?=(?:Cl|Br|I|F)(?![a-z])\d?(?:$|[A-Z(])))/ : /(SCN|NCS|OCN|NCO|CN)(?:([2-8])(?!\d)(?![+\-−=≡#])|(?=(?:Cl|Br|I|F)(?![a-z])\d?(?:$|[A-Z(])))/).exec(rest);
  if (!m || !ligandsOnly(rest.slice(0, m.index).replace(OXO_METALS.has(metal[0]) ? /^O2?(?=$|Cl|Br|F|I)/ : /^$/, '')) || (m[1] === 'CN' && m[2] === '2' && !m.index && CYANAMIDES.has(metal[0]))) return label;
  return `${label.slice(0, from + m.index)}(${m[1]})${m[2] ?? ''}${rest.slice(m.index + m[0].length)}`;
}

/**
 * An anion written out from its O, OSO2CF3, OS(O)2CF3, OC(O)CF3, OCH3, OCHMe2 or ONO2 ([1]), one that only a whole phosphine before it leaves to the
 * metal, SCN, N3 or CH3 ([2]), or a permethylcyclopentadienyl or its like before a nitrosyl, C5Me5NO ([3], [4]), up to the metal's next ligand, its
 * charge or the label's end.
 */
const SPELLED_OUT = /^(?:(OSO3(?:H|C(?:F2)?F3|CCl3|C4F9|(?:Li|Na|K|Rb|Cs)(?=$|[)\]])|Me|Et|CH3|C2H5|Ph|Bn|Tol|R|Ar|(?:[int]-?)?(?:Pr|Bu))|O(?:SO2|S\(=?O\)2)(?:C(?:F2)?F3|CF2CF3|CH2CF3|CH3|C2H5|C4F9|C6H5|C6F5|C6H4(?:-?(?:Me|CH3|NO2|OMe|F|Cl|Br))?|Me|Et|Ph|Tol|Ar|Bn|Mes|F|NMe2|NEt2|OMe|OEt|(?:[int]-?)?(?:Pr|Bu))|OC\(=?O\)(?:CF3|CH3|C2F5|C6H5|Me|Et|Ph|(?:[int]-?)?(?:Pr|Bu))|OCH3|OC2H5|OCH2CH3|OCH2CF3|OCH2Ph|OC6H5|OC6F5|OCHMe2|OCMe3|OCH\(CH3\)2|OC\(CH3\)3|ONO2)|(SCN|NCS|NCO|N3|CH3|C2H5|C6H5|C6F5)|(C5(?:H|D|Me)5)(NO)(?!Ac|H|Me|Et|Ph|Bn|Bz|Piv|T[fsBEIM]|Ms|[int]|Pr|Bu|C[HO]))(?=$|[A-Z([+\-−])/;
/** Where one of them may start. */
const SPELLED_START = /O(?=SO[23]|S\(|C[(H26M]|NO2)|(?:SCN|NC[SO]|N3|CH3|C2H5|C6[HF]5)(?!\d)|C5(?:H|D|Me)5NO/g;
const WHOLE_PHOSPHINE = /P(?:Ph|Me|Et|Cy|[int]-?(?:Pr|Bu))3$/;
/** A chain's or ring's part in brackets, whose O after it is an ether's: Pd(CH2)2OCH3, Pd(C6H4)OCH3. */
const CHAIN_BEFORE = /\((?:C[HDF]2|C6[HF]4|CH|CMe2|SiMe2)\)\d?$/;
/**
 * A sulfonate, alkoxide or nitrosyl written out after a metal and its other ligands, in brackets of its own: Pd(Cl)OSO2CF3 as Pd(Cl)(OSO2CF3), whose
 * O is the triflate's and no oxide, AlEt2OCH3 as AlEt2(OCH3), no ether, PdPPh3SCN as PdPPh3(SCN), and NiC5Me5NO as Ni(C5Me5)(NO), no pyridine.
 * Any other label as it is.
 */
function spelledOutBracketed(label: string): string {
  if (label.length >= 80 || !/O[CNS]|[SN]C[NSO]|N3|C[H256]/.test(label)) return label;
  const metal = [...label.matchAll(/[A-Z][a-z]?(?![a-z])/g)].find((x) => !GROUP_LIKE.has(x[0]) && !ALKALI_METAL.test(x[0]) && isMetal(elementNumber(x[0]) ?? 0) && !startsAsGroup(label.slice(x.index)));
  if (!metal) return label;
  const from = metal.index + metal[0].length;
  // (the first that is in no brackets of its own: the second of Pd(OSO2CF3)OSO2CF3)
  for (const { index: at } of label.matchAll(SPELLED_START)) {
    const m = at < from ? null : SPELLED_OUT.exec(label.slice(at)), before = label.slice(from, at);
    if (!m || !ligandsOnly(before) || (m[1] && !m[1].startsWith('OS') && (!before || CHAIN_BEFORE.test(before))) || (m[2] && !WHOLE_PHOSPHINE.test(before))) continue;
    return `${label.slice(0, at)}${m[3] ? `(${m[3]})(${m[4]})` : `(${m[1] ?? m[2]})`}${spelledOutRest(label.slice(at + m[0].length))}`;
  }
  return label;
}
/** What is after one of them, with a second one in brackets too: Pd(OSO2CF3)OSO2CF3. */
function spelledOutRest(rest: string): string {
  const m = SPELLED_OUT.exec(rest);
  return m?.[1] ? `(${m[1]})${rest.slice(m[1].length)}` : rest;
}

/** A tert-butylphosphine after a metal and its other ligands, or counted on the metal, in brackets of its own, AuCl(PtBu3) and Pd(PtBu3)2: no platinum. Any other label as it is. */
function butylphosphineBracketed(label: string): string {
  if (label.length > 60 || !label.includes('PtBu')) return label;
  // (its third group in brackets, in brackets of its own, Pd(PtBu2(Ad))2, or before its metal, PtBu2(Ph)AuCl)
  label = label.replace(/\(PtBu2\((Me|Et|i-?Pr|[inst]-?Bu|OMe|OEt|OPh|Ph|Cy|Bn|Ad|Mes|Np|o-?Tol|C6H5|C6H11|CH2Ph|NMe2|NEt2)\)\)/g, '(P(tBu)2($1))')
    .replace(/^PtBu2\((Me|Et|i-?Pr|[nst]-?Bu|OMe|OEt|OPh|Ph|Cy|Bn|Ad|Mes|o-?Tol)\)([A-Z][a-z]?)(?![a-z])/, (all, group: string, metal: string) => (namesTransition(metal) ? `(P(tBu)2(${group}))${metal}` : all));
  // (written before the metal, TolPtBu2PdCl or PtBu3PdCl: platinum there would hold the other metal)
  const first = /^((?:(?:[omp]-)?Tol|\([omp]-?Tol\)|Mes|Ad|Me|Et|iPr|Ph|Cy|Bn)PtBu2|PtBu(?:3|2(?:Me|Et|Ph|Cy|Bn|Ad|Tol|Mes|[ins]?-?Bu|[in]?-?Pr)|(?:Me|Et|Ph|Cy|Bn|n?-?Bu|[in]?-?Pr)2))([A-Z][a-z]?)(?![a-z])(?=$|[A-Z([+\-−\d])/.exec(label);
  if (first && namesTransition(first[2]) && !startsAsGroup(label.slice(first[1].length))) return `(${first[1]})${label.slice(first[1].length)}`;
  // (its third group before the P only where none is after it: PdClPhPtBu2Me has a phenyl of its own)
  const m = /[^(]PtBu(?:3|(?:Me|Et|Ph|Cy|Bn|Ad){2}(?!\d)|(?:Me|Et|Ph|Cy|Bn|n?-?Bu|[in]?-?Pr)2|2(?:Me|Et|Ph|Cy|Bn|Ad|Tol|Mes|[ins]?-?Bu|[in]?-?Pr|\(o-?Tol\)|\((?:[mp]?-?Tol|Me|Et|i-?Pr|[inst]-?Bu|OMe|OEt|OPh|Ph|Cy|Bn|Ad|Mes)\)(?!\d)))(?=[2-4]?(?:$|[A-Z([+\-−]))/.exec(label) ?? /[^(](?:Tol|Mes|Ad|Me|Et|Ph|Cy|Bn)PtBu2(?=[2-4]?(?:$|[A-Z([+\-−]))/.exec(label), at = m ? m.index + 1 : 0;
  const metal = m && [...label.slice(0, at).matchAll(/[A-Z][a-z]?(?![a-z])/g)].find((x) => !GROUP_LIKE.has(x[0]) && !ALKALI_METAL.test(x[0]) && isMetal(elementNumber(x[0]) ?? 0) && !startsAsGroup(label.slice(x.index)));
  if (!m || !metal || !ligandsOnly(label.slice(metal.index + metal[0].length, at))) return label;
  // (its third group out of brackets of its own, AuPtBu2(Ad)Cl)
  return `${label.slice(0, at)}(${m[0].slice(1).replace(/^PtBu2\((i-?Pr|[inst]-?Bu|O(?:Me|Et|Ph)|Ad)\)$/, (_t, r: string) => (r === 'Ad' ? 'PtBu2Ad' : `P(tBu)2(${r.replace('-', '')})`))})${label.slice(m.index + m[0].length)}`;
}

/** An anion with no brackets at the end of a complex's label: one that metals hardly hold ([1]), or one they often do ([2]). */
const ENDS_IN_ANION = /(?:(ClO4|PF6|BF4|SbF6|AsF6|BPh4|BArF(?:4|20|24)?)|(NO3|OTf|NTf2|I3|\(I3\)))$/;
/** A neutral ligand in brackets or a cyclopentadienyl, with its count, or a halide or hydride, as they follow or precede the metal of a cation. */
const OF_A_CATION = /(Cp\*?|C5H5|C5Me5|Ind|\((?:Cp\*?|C5H5|C5Me5|Ind)\))(\d?)(?![a-z])|\((?:MeCN|NCMe|CH3CN|NCCH3|PhCN|CO|THF|py|NH3|H2O|OH2|PPh3|PMe3|PEt3|PCy3|C2H4|cod|COD|nbd|NBD|bpy|bipy|phen|en|dppe|dppm|dppp|dppf|PPh2\(C[2-4]H[468]\)PPh2|C6H6|p-cymene|NCH|HCN|DMSO|DMF|P\((?:OMe|OEt|OPh)\)3|S?I(?:Pr|Mes)|H2I(?:Pr|Mes)|I(?:Pr|Mes)H2)\)(\d?)|(Cl|Br|I|F|H)(\d?)(?![a-z])/y;
/** Those of them that take two places on the metal, or three. */
const CHELATES = /^\((?:cod|COD|nbd|NBD|bpy|bipy|phen|en|dppe|dppm|dppp|dppf|PPh2\(C[2-4]H[468]\)PPh2)\)/, ARENES = /^\((?:C6H6|p-cymene)\)/;

/**
 * A complex of neutral ligands and cyclopentadienyls with an anion after it, neither in brackets, as the salt it is: CpRu(MeCN)3PF6
 * as [CpRu(MeCN)3]PF6. An anion that metals often hold, nitrate or triflate, only on a metal of groups 8 to 12 beside two Cp, a Cp
 * and three ligands or four ligands, CpRu(MeCN)3OTf, not Rh(PPh3)3OTf or Cp2ZrOTf, or where its six places are taken, Co(en)2Cl2NO3; a triiodide only beside two Cp. Null for any other label.
 */
export function bracketedSalt(t: string): string | null {
  if (t.length < 80) t = looseLigands(t);
  const ion = t.length < 80 ? ENDS_IN_ANION.exec(t) : null;
  if (!ion) return null;
  const cation = t.slice(0, ion.index);
  let at = 0, metal = 0, rings = 0, others = 0, places = 0, halides = 0, chelated = false;
  while (at < cation.length) { // bounded: each turn moves on by the metal or a ligand
    OF_A_CATION.lastIndex = at;
    const m = OF_A_CATION.exec(cation);
    if (m) {
      const n = Number(m[2] || m[3] || m[5] || 1);
      if (m[1]) rings += n;
      else if (m[4]) halides += n;
      else { others += n; chelated ||= CHELATES.test(m[0]); places += n * (ARENES.test(m[0]) ? 3 : CHELATES.test(m[0]) ? 2 : 1); }
      at += m[0].length;
      continue;
    }
    const el = metal ? null : /^[A-Z][a-z]?(?![a-z\d])/.exec(cation.slice(at, at + 3)), column = el && !GROUP_LIKE.has(el[0]) ? groupNumber(elementNumber(el[0]) ?? 0) ?? 0 : 0;
    if (!el || column < 3 || column > 12) return null;
    metal = column;
    at += el[0].length;
  }
  const held = metal > 7 && (rings > 1 || (!/I3/.test(ion[2]) && (others > 3 || (rings ? places > 2 || (chelated && places + halides === 3) : places + halides === 6))));
  return metal && (ion[1] ? rings + others : held) ? `[${cation}]${ion[0].replace('(I3)', 'I3')}` : null;
}

/** Whether text names a metal of groups 3 to 12, a lanthanide or an actinide among its elements. */
const namesTransition = (text: string): boolean => [...text.matchAll(/[A-Z][a-z]?(?![a-z])/g)].some((m) => { const z = elementNumber(m[0]) ?? 0, column = GROUP_LIKE.has(m[0]) ? 0 : groupNumber(z) ?? 0; return (column >= 3 && column <= 12) || (!GROUP_LIKE.has(m[0]) && ((z >= 57 && z <= 71) || (z >= 89 && z <= 103))); });

/** A metal's label with each ketone, sulfoxide or phosphine oxide written from its O with its groups in brackets, (OC(CH3)2), as (O=C(CH3)2). */
const oxoDonors = (t: string): string => t.replace(/\(O(?:([CS])(\((?:CH3|C2H5|CH2CH3|C6H5|Me|Et|Ph)\)2)|P(\((?:CH3|C2H5|CH2CH3|C6H5|Me|Et|Ph)\)3))\)/g, (_, x: string | undefined, two: string, three: string) => `(O=${x ? x + two : `P${three}`})`);

/** What makes a porphyrin's O2 a carboxylate's or a hydroperoxide's: the CMe of FeTPPO2CMe, the H of FeTPPO2H. */
const PEROXY_REST = /^(?:C(?:H|Me|Et|Ph|C[HF]3|C6H5|[HF]3|[nit]?-?(?:Pr|Bu))|H)(?=$|[\]+\-−⁺⁻\s])/;
/** A porphyrin's O2 complex with the alkali metal of its salt last, Fe(TPP)(O2)Na, with that first, NaFe(TPP)(O2). Null for any other label. */
export function alkaliLast(label: string): string | null {
  const m = /^(([A-Z][a-z]?)\((?:TPP|OEP|Pc)\))(?:\(O2\)|O2)(Li|Na|K|Rb|Cs)$/.exec(label);
  return m && DIOXYGEN_METALS.has(m[2]) ? `${m[3]}${m[1]}(O2)` : null;
}
/** What makes it an alkylperoxide's: the Me of FeTPPO2Me. */
const PEROXO_ALKYL = /^(?:Me|Et|Ph|Bn|Mes|CH3|C2H5|C6H5|CH2Ph|(?:[int]-?)?(?:Pr|Bu))(?=$|[\]+\-−⁺⁻\s])/;
/**
 * A peroxide or dioxygen written before its metal, (O2)Pt(PPh3)2 or [(O2)Co(CN)5]3−, after it as the metal's other ligands are: Pt(O2)(PPh3)2;
 * not before a phosphine or an amine, (O2)PtBu3. And the one after a porphyrin, CoTPPO2, in brackets as the porphyrin is: Co(TPP)(O2).
 */
export function peroxideAfter(label: string): string {
  // (a phosphine in square brackets after it as in round ones: FeTPPO2[PPh3])
  if (/(?:TPP|OEP)O2\[/.test(label)) label = label.replace(/((?:TPP|OEP)O2)\[(?:PPh3|P\(Ph\)3)\]/, '$1(PPh3)');
  // (with another ligand between a bare name and the O2, FeTPP(H2O)O2: as Fe(TPP)(H2O)O2)
  if (/O2/.test(label)) label = label.replace(/^(\[?[A-Z][a-z]?)(TPP|OEP|Pc)(?=\([A-Za-z\d-]{1,6}\)O2)/, '$1($2)');
  // (and an iron or cobalt phthalocyanine's, FePcO2)
  label = label.replace(/^(\[?(?:Fe|Co|Mn))PcO2(?!\d)/, '$1(Pc)O2');
  const p = /(?:TPP|OEP)O2/.exec(label), start = p ? label.slice(0, p.index) : '', after = p ? label.slice(p.index + 5) : '';
  // (and its carboxylate or hydroperoxide, FeTPPO2CMe and FeTPPO2H, which is no two phosphine oxides on any metal)
  const acid = p ? PEROXY_REST.exec(after) ?? (porphyrinWithO(start) ? PEROXO_ALKYL.exec(after) : null) : null;
  const metal = /^[[(]?([A-Z][a-z]?)/.exec(start)?.[1];
  if (p && acid && metal && BEFORE_PORPHYRIN.test(start) && isMetal(elementNumber(metal) ?? 0) && !startsAsGroup(label)) return `${start}(${p[0].slice(0, 3)})(O2${acid[0]})${after.slice(acid[0].length)}`;
  if (p && porphyrinWithO(start) && AFTER_O2.test(after)) return `${start}(${p[0].slice(0, 3)})${metal && DIOXO_PORPHYRINS.has(metal) ? 'O2' : '(O2)'}${after}`;
  const salt = alkaliLast(label);
  if (salt) return salt;
  // (the porphyrin in brackets of its own, Fe(TPP)O2 and Fe(TPP)(C6F5)O2, as FeTPPO2 and FeC6F5TPPO2 are:
  // the O2 is the metal's dioxygen, not two oxo on an iron porphyrin; and with a ligand on its other side, Fe(TPP)(1-MeIm)O2)
  const inBox = /^(?:\[|\(|(?:Li|Na|K|Rb|Cs)\[?)?([A-Z][a-z]?)(?=\()/.exec(label)?.[1];
  const boxed = inBox && (DIOXO_PORPHYRINS.has(inBox) || (!/^(?:Fe|Co|Mn)$/.test(inBox) && /\(Pc\)/.test(label))) ? null : /\((?:TPP|OEP|Pc|salen)\)(?:\((?:C6[HF]5|Ph|Me|Cl|Br|I|F|py|(?:(?:1|N)-?)?(?:Me)?Im|NMI|H2O|OH2|NH3|MeCN|NCMe|CO|NO|THF|P(?:Ph|Me|Et|Cy)3)\))?O2/.exec(label);
  // (salen's only on cobalt, and with a halide only on iron and manganese: a cobalt(III) halide binds none)
  const held = boxed && !(inBox !== 'Co' && /\(salen\)/.test(boxed[0])) && !(!/^(?:Fe|Mn)$/.test(inBox ?? '') && /\((?:Cl|Br|I|F)\)/.test(boxed[0]));
  if (boxed && held) {
    const front = label.slice(0, boxed.index), rest = label.slice(boxed.index + boxed[0].length);
    if (porphyrinWithO(front) && AFTER_O2.test(rest)) return `${front}${boxed[0].slice(0, -2)}(O2)${rest}`;
    // (its hydroperoxide or carboxylate, Fe(TPP)O2H, as FeTPPO2H is)
    const own = PEROXY_REST.exec(rest) ?? PEROXO_ALKYL.exec(rest);
    if (own && porphyrinWithO(front)) return `${front}${boxed[0].slice(0, -2)}(O2${own[0]})${rest.slice(own[0].length)}`;
  }
  // (dihydrogen, a disulfide and the like too, (H2)W(CO)3(PCy3)2, (S2)Pt(PPh3)2 and (S5)TiCp2)
  return label.replace(/(^|\[)\((O2|(?:S|Se|Te)[2-6]|H2)\)([23]?)([A-Z][a-z]?)(?=[([A-Z]|$)/, (all, open: string, two: string, n: string, m: string, at: number) =>
    (isMetal(elementNumber(m) ?? 0) && !(n && two !== 'H2') && !startsAsGroup(label.slice(at + all.length - m.length)) ? `${open}${m}(${two})${n}` : all));
}

/** Where a label's first metal that is no alkali metal ends, not one whose letters are a group's (Ac, Pr, PtBu); -1 for none. */
function metalAt(label: string): number {
  const m = [...label.matchAll(/[A-Z][a-z]?(?![a-z])/g)].find((x) => !GROUP_LIKE.has(x[0]) && !ALKALI_METAL.test(x[0]) && isMetal(elementNumber(x[0]) ?? 0) && !/^(?:Pt-?Bu|N(?:iPr|iBu))/.test(label.slice(x.index)));
  return m ? m.index + m[0].length : -1;
}
/**
 * A nitrate, perchlorate or borohydride after a metal, a halide, an alkyl or a ligand in brackets, Ag(PPh3)NO3, PdMeNO3, AgNO3(PPh3) or
 * CpFe(CO)2ClO4, in brackets of its own: the first two are on the metal by an O. A digit before the sign is the complex's charge, Co(NH3)5NO32+.
 */
function oxyanionsBracketed(label: string): string {
  if (!/NO3|ClO4|BH4/.test(label)) return label;
  const from = metalAt(label);
  if (from < 0) return label;
  const metal = /[A-Z][a-z]?$/.exec(label.slice(0, from))![0];
  let rest = label.slice(from), oxo = '';
  // (an oxo before it, VONO3 or UO2NO3+)
  if (OXO_METALS.has(metal)) { oxo = /^O2?(?=NO3|ClO4)/.exec(rest)?.[0] ?? ''; rest = rest.slice(oxo.length); }
  for (let n = 0; n < 3; n++) { // bounded: three turns, for anions one after another
    const next = rest.replace(/(^|\)\d?|(?:Cl|Br|I|F|Me|Et|Ph|Cp|OAc|OTf|bpy|phen|py|acac|CO3(?=NO3|ClO4|BH4)|CO|CF3|CH3|NH3|OH2|H2O)\d?)(NO3|ClO4|BH4)(?:([2-6])(?=$|[A-Z(])|([2-8])([+\-−])$|(?=$|[A-Z(+\-−]))/g,
      (_g, before: string, ion: string, count = '', charge = '', sign = '') => `${before.replace(/^(CO3|CO|CF3|CH3|NH3|OH2|H2O)/, '($1)')}(${ion})${count}${sign.repeat(Number(charge))}`);
    if (next === rest) break;
    rest = next;
  }
  return label.slice(0, from) + oxo + rest;
}

/** metalAt for a transition metal; −1 where the label's metal is a main-group one, zinc, cadmium or mercury. */
function transitionAt(label: string): number {
  const at = metalAt(label);
  return at >= 0 && !/(?:Mg|Be|Ca|Sr|Ba|Al|Ga|In|Tl|Sn|Pb|Bi|Zn|Cd|Hg)$/.test(label.slice(0, at)) ? at : -1;
}

/** What a ligand with no brackets may stand after in a metal's formula, so that it is one of its own: a halide, a hydride, a cyclopentadienyl or brackets, each with its count; or the metal (onMetal). */
const AFTER_LIGAND = /(?:Cl|Br|I|F|[^NOSCBP]H|[)\]]|Cp\*?)\d?$/;
/** Whether a ligand written straight after this start of a metal's formula is one of its own. */
const onMetal = (start: string): boolean => { const last = /[A-Z][a-z]?$/.exec(start)?.[0]; return namesTransition(start) && (AFTER_LIGAND.test(start) || (!!last && namesTransition(last))); };
/** Neutral ligands known by name, as they stand in brackets after a CO or an oxide. */
const NEUTRAL_LIGAND = /^(?:CO|N2|NO|py|pyridine|C5H5N|NC5H5|NH3|H3N|N(?:Me|Et)3|(?:Me|Et)3N|bpy|bipy|dmbpy|dtbbpy|dtbpy|phen|en|H2O|OH2|THF|thf|DMSO|dmso|DMF|dmf|SMe2|Me2S|S\(Me\)2|MeCN|CH3CN|NCMe|NCCH3|PhCN|NCPh|NCBn|CNt-?Bu|t-?BuNC|BINAP|binap|[Xx]antphos|XPhos|SPhos|RuPhos|JohnPhos|DavePhos|S?I(?:Pr|Mes)|tmeda|TMEDA|dpp[a-z]{1,2}|dmp[a-z]|cod|COD|nbd|NBD|C2H4|P(?:F|Cl|R)3)$/;
/** A ligand that takes one place, in brackets after a CO: a carboxylate, an alkoxide or a chelate; and a halide or hydride where more follows it, as alone it can be an acyl chloride's or a formyl's. */
const ANION_LIGAND = /^\((?:(?:OAc|O2C(?:Me|Et|Ph|CF3|CH3|H)|acac|OTf|CN|NCS)\)|(?:Cl|Br|I|F|H)\)\d?(?=[(A-Z]))/;
/** Whether a name is one of those, or a phosphine or phosphite. */
const neutralLigand = (name: string): boolean => NEUTRAL_LIGAND.test(name) || phosphorusLigand(name) !== null;
/** Whether brackets at the start of this rest of a metal's formula hold a ligand of the metal's own. */
function ownLigand(rest: string): boolean {
  const end = closing(rest, 0), name = rest.slice(1, end);
  return end > 0 && end < 40 && (neutralLigand(name) || ANION_LIGAND.test(rest));
}
/**
 * A metal's formula with these ligands in brackets of their own, which without them would run into the ones beside them: a carbonyl before
 * a ligand in brackets, IrClCO(PPh3)2 as IrCl(CO)(PPh3)2 (Vaska's complex); a methyl, phenyl or hydride before a carboxylate, PdPhO2CMe as
 * Pd(Ph)O2CMe; the methoxide of CpMoOCH3; and two to four oxides in brackets before another ligand, Mo(O)2(OSiMe3)2 as MoO2(OSiMe3)2.
 */
function apartLigands(t: string): string {
  if (t.length > 400 || !/CO\(|O2C|OCH3|\(O\)[2-4]/.test(t) || !namesTransition(t)) return t;
  // (not inside a ligand's own brackets)
  const outside = (text: string, at: number): boolean => { const start = text.slice(0, at); return start.split('(').length === start.split(')').length; };
  return t
    .replace(/CO(?=\()/g, (all, at: number, text: string) => (outside(text, at) && onMetal(text.slice(0, at)) && ownLigand(text.slice(at + 2)) ? '(CO)' : all))
    .replace(/(Me|Et|Ph)(?=O2C(?:Me|Et|Ph|CF3|CH3|H)(?:$|[(\]]|[+\-−]$))/g, (all, _r, at: number, text: string) => (outside(text, at) && onMetal(text.slice(0, at)) ? `(${all})` : all))
    .replace(/^(\[?)([A-Z][a-z]?)H(?=O2C(?:Me|Et|Ph|CF3|CH3|H)(?:$|[(\]]))/, (all, open: string, metal: string) => (namesTransition(metal) ? `${open}${metal}(H)` : all))
    .replace(/^(Cp\*?2?)([A-Z][a-z]?)OCH3(?=$|\()/, (all, ring: string, metal: string) => (namesTransition(metal) ? `${ring}${metal}(OCH3)` : all))
    .replace(/^(\[?)([A-Z][a-z]?)\(O\)([2-4])(?=\(|(?:Cl|Br|F|I)(?![a-z]))/, (all, open: string, metal: string, n: string) => ((n === '2' ? /^(?:Cr|Mo|W|Tc|Re|Ru|Os|U)$/ : n === '3' ? /^(?:Cr|Mo|W|Tc|Re|Os|U)$/ : /^(?:Ru|Os)$/).test(metal) ? `${open}${metal}O${n}` : all));
}
/**
 * Whether what follows three or four oxides on a metal, OsO4(py) or ReO3(OSiMe3), is on the metal beside them: ligands in brackets that are neutral, or
 * that take one place each (an alkoxide, siloxide, carboxylate, halide or alkyl), with room for them in the metal's highest state (`room`, its places after the
 * oxides). Not a cation, RuO4(K), nor a silyl or stannyl, ReO3(SiMe3), which are on an oxygen.
 */
export function besideOxides(ligands: readonly { name: string; count: number }[], room: number): boolean {
  let places = 0, imido = false;
  for (const { name, count } of ligands) {
    // (a nitrosyl's places are not known from its text)
    if (name === 'NO') return false;
    // (an imido, =NR, takes two places and a nitride three: OsO3(NtBu) and [OsO3(N)]−)
    if (/^[=#]N/.test(name)) { places += (name[0] === '=' ? 2 : 3) * count; imido = true; continue; }
    if (name === 'TPPO' || neutralLigand(name)) continue;
    if (!/^(?:O(?:H|Me|Et|Ph|Bn|Bz|Piv|CF3|CMe3|Ac|Tf|CH3|C2H5|[inst]-?(?:Pr|Bu)|Si(?:Me|Et|Ph)3|SiMe2(?:Ph|t-?Bu)|TMS|TBS|TES|TIPS)|O2C(?:Me|Et|Ph|CF3|CH3|H|t-?Bu|CMe3|C6H5)|OCO(?:Me|Et|Ph|CF3|CH3|t-?Bu|CMe3|C6H5)|OC\((?:Me|Et|Ph|CF3|CH3|H|t-?Bu|CMe3|C6H5)\)O|OCHO|TFA|Cl|Br|I|F|CN|Me|Et|Ph|CH3)$/.test(name)) return false;
    places += count;
  }
  // (an imido or a nitride is on the metal whatever its state would be, ReO3(NtBu), which is said to be too high)
  return ligands.length > 0 && (imido || places <= room);
}

/**
 * A sulfonate written from its S and O3 after a transition metal's other ligands, in brackets of its own, joined by an O: PdPPh3SO3Me as Pd(PPh3)(SO3Me),
 * PdMeSO3Me and PdPhSO3CF3 alike. Not after an O, OSO3Me, nor at the end of a chain, Cu(CH2)3SO3Me, whose acid's ester it is.
 */
function sulfonateBracketed(label: string): string {
  const m = label.length < 80 ? /SO3(Me|CH3|Et|Ph|CF3|(?:[omp]-?)?Tol|C6H4Me)$/.exec(label) : null, from = m ? transitionAt(label) : -1;
  if (!m || from < 0 || from >= m.index) return label;
  const before = label.slice(from, m.index);
  return !/CH2\)?\d{0,2}$/.test(before) && ligandsOnly(before) ? `${label.slice(0, from)}${before.replace(/(?:O?P|As)(?:Ph|Me|Et|Cy|[int]?Bu|iPr)3(?=$|[A-Z])|P(?:Ph2Me|MePh2|Me2Ph|PhMe2)(?=$|[A-Z])/g, (p, at: number) => (before[at - 1] === '(' ? p : `(${p})`))}(SO3${m[1]})` : label;
}

/** A sulfonate, carboxylate, phenoxide or thiolate at the end of a metal's label with its group in brackets ([1] and [2]), or one that ends in its aryl without them ([3] and [4]). */
const ACID_LAST = /(?:(SO3|OSO2|O2C|OCO|CO2|O|S)\(((?:(?:[2-6]|[omp])-)?(?:Me|CH3|MeO|CH3O|NO2|CF3|t-?Bu|Et|Ph|CN|Cl|Br|F|I)?C6H4(?:Me|CH3|OMe|OCH3|NO2|CF3|t-?Bu|Et|Ph|CN|Cl|Br|F|I)?|C6[HF]5|C6H11|CF3|CCl3|CH2CF3|CH2Ph|C2F5|C4F9|Me|CH3|Et|C2H5|Ph|Bn|Cy|Ad|(?:[omp]-?)?Tol|Mes|[nit]-?(?:Pr|Bu)|Si(?:Me|Et|Ph)3)\)|(O2C|CO2|S)(C6H4(?:Me|CH3|OMe|NO2|CF3|Cl|Br|F)|Ph))$/;
/**
 * Such an acid's anion on a metal in brackets of its own, joined by its O (an ester by its C): CuSO3(4-MeC6H4) as Cu(OSO2(4-MeC6H4)) and CuO2C(4-MeC6H4)
 * as Cu(O2C(4-MeC6H4)), not an oxo with an acyl or a sulfite with an aryl. An O or S alone only on a metal of groups 10 to 14, which holds no oxo so: VO(Ph) may be one.
 */
function acidBracketed(label: string): string {
  const m = label.length < 80 ? ACID_LAST.exec(label) : null, from = m ? /^(?:Li|Na|K|Rb|Cs)(?=[A-Z])/.exec(label)?.[0].length ?? metalAt(label) : -1;
  if (!m || from < 0 || from > m.index) return label;
  const chain = /(?:\(CH2\)\d{0,2}|(?:CH2)+)$/.exec(label.slice(from, m.index));
  if (!ligandsOnly(label.slice(from, chain ? from + chain.index : m.index))) return label;
  const acid = m[1] ?? m[3], group = m[2] ?? m[4], column = groupNumber(elementNumber(/[A-Z][a-z]?$/.exec(label.slice(0, from))![0]) ?? 0) ?? 0;
  // (a group that starts with a number, a position or its dash keeps its brackets: S(n-Bu) and S(nBu) are no tin, S(iPr) no silicon)
  const own = /^(?:\d|[a-z]-)/.test(group) || (acid === 'S' && /^[in](?=[A-Z])/.test(group));
  // (at the end of a chain it is the chain's, Cu(CH2)3CO2Ph and Cu(CH2)3S(Me))
  if (chain) return `${label.slice(0, from + chain.index)}(${chain[0]}${acid === 'O2C' ? 'OCO' : acid}${own ? `(${group})` : group})`;
  if (acid.length === 1 && (column < 10 || column > 12)) return label;
  // (without brackets only on a transition metal, and a phenyl's thiolate and carboxylate are read as they are: CuSPh, CuO2CPh; so is a small group's in brackets, AgO2C(CF3))
  if (m[3] ? column < 3 || column > 12 || (group === 'Ph' && acid !== 'CO2') : acid === 'O2C' && !/C6H4|^C6H11$|^Cy$/.test(group)) return label;
  return `${label.slice(0, m.index)}(${own ? `${acid === 'SO3' ? 'OSO2' : acid}(${group})` : acid + group})`;
}

/** The oxides straight after a metal that holds them so, before a halide, a ligand in brackets or its charge: the O2 of MoO2Cl2, the O3 of ReO3+. */
const oxidesOn = (metal: string, rest: string): string => (OXO_METALS.has(metal) ? /^O[2-4]?(?=(?:F|Cl|Br|I)(?![a-z])|\()|^O2(?=(?:2?[+\-−]|\+\+)$)|^O3?(?=[+\-−]$)/.exec(rest)?.[0] ?? '' : '');

/** A neutral ligand known by name with no brackets straight before a metal ([2]) that has more on it. */
const BARE_FIRST = /^(S?I(?:Pr|Mes)|I(?:Cy|Ad|tBu)|CAAC|[XS]Phos|RuPhos|JohnPhos|DavePhos|BrettPhos|t-?BuXPhos|BINAP|binap|SEGPHOS|Xantphos|dpp[mepbf]|bpy|phen|dmbpy|dtbbpy|COD|cod|tmeda|TMEDA|MeCN|P(?:Ph|Me|Et|Cy)3|P(?:Ph2Me|Me2Ph)|P\((?:OMe|OEt|OPh|Ph|Me|Et|Cy|i-?Pr|t-?Bu)\)3|(?:Ph|Me|Et|Cy)3P)([A-Z][a-z]?)(?![a-z])(?=[A-Z([])(?!G\d|\((?:I{1,3}|IV|VI?)\)$)/;

/** A small organic group or a silyl, as it stands in an alkyl's or amide's brackets. */
const GROUP_BEFORE = /^(?:Ph|Me|Et|Bn|Cy|Ad|Ar|Mes|Dipp|(?:[inst]-?)?(?:Pr|Bu)|(?:Me|Et|Ph|iPr)3Si|PhMe2Si|Me2PhSi|tBuMe2Si)$/;
/** One to six alkyls, amides or imides in brackets, their groups written first ([1] or [3], with a count [2] or [4]) or after their N or CH ([6] and [7]), before a metal ([9]) with more on it. */
const ANIONS_FIRST = /^(?:\((?:\(([A-Z][A-Za-z\d]{1,8})\)([23])|([A-Za-z][A-Za-z-]{1,4}?(?:[23]Si)?|[A-Z][A-Za-z]{1,3}2(?:Me|Ph)?Si|tBuMe2Si)([23]?))(CH2|CH|N|C)\)|\((N|CH)([A-Za-z-]{2,5})?\))([2-6]?)([A-Z][a-z]?)(?![a-z])(?=[A-Z([]|$)/;
const silylLast = (group: string): string => group.replace(/^(Me|Et|Ph)3Si$/, 'Si$13').replace(/^iPr3Si$/, 'Si(iPr)3').replace(/^(?:PhMe2Si|Me2PhSi)$/, 'SiMe2Ph').replace(/^tBuMe2Si$/, 'Si(tBu)Me2');

/**
 * A complex with such an alkyl, amide, imide or nitride before its metal, the metal first: (Me3SiCH2)MgCl as Mg(CH2SiMe3)Cl, ((Me3Si)2N)Li(THF) as
 * Li(N(SiMe3)2)(THF), (tBuN)2WCl2 and (NtBu)2WCl2 as W(NtBu)2Cl2, never the metal's hydride beside the neutral molecule. Any other label as it is.
 */
function anionsFirst(typed: string): string {
  if (typed.length > 80 || typed[0] !== '(') return typed;
  // (an alkali metal's amide or alkyl with no brackets of its own, (Me3Si)2NLi(THF))
  const label = typed.replace(/^(\((?:Me|Et|Ph|iPr)3Si\)2(?:N|CH))(?=(?:Li|Na|K)\()/, '($1)'), m = ANIONS_FIRST.exec(label);
  if (!m || GROUP_LIKE.has(m[9]) || !isMetal(elementNumber(m[9]) ?? 0) || startsAsGroup(label.slice(m[0].length - m[9].length))) return typed;
  const group = m[1] ?? m[3] ?? m[7], count = Number(m[2] ?? m[4] ?? 1) || 1, on = m[5] ?? m[6], column = groupNumber(elementNumber(m[9])!) ?? 0;
  if (group ? !GROUP_BEFORE.test(group) : on !== 'N') return typed;
  // (an amide, a benzyl or a neopentyl on a bare metal, (iPr2N)Li or (PhCH2)Li, is read as it is typed)
  if (m[0].length === label.length && (on === 'N' || (on === 'CH2' && !/Si/.test(group ?? '')))) return typed;
  // (an imide, a nitride or an alkylidene only on a metal of groups 4 to 9, which has them)
  const bonds = on === 'CH2' ? 1 : on === 'C' ? 3 : 2;
  if (group && count === bonds ? false : !(count === 1 && (on === 'N' || on === 'CH') && column >= 4 && column <= (on === 'N' ? 8 : 9))) return typed;
  // (two alkylidenes are read by readLabel; two nitrides aren't)
  if (m[8] && (on === 'CH' && bonds === 2 && count === 1 || !group)) return typed;
  const last = group ? silylLast(group.replace('-', '')) : '', anion = count > 1 ? (last.startsWith('Si') ? `${on}(${last})${count}` : `${on}${last}${count}`) : on + last;
  // (a donor with no brackets on an alkali metal, (iPr2N)LiTHF)
  return `${m[9]}(${anion})${m[8]}${label.slice(m[0].length).replace(/^(THF|TMEDA|tmeda|DME|OEt2|Et2O)$/, '($1)')}`;
}

/** A metal ([1]), its other ligands ([2]) and last a carboxylate ([3]) of an unsaturated acid or of one with a halogen or another group on its chain. */
const CARBOXYLATE_LAST = /^((?:Cl|Br|I|\([^()]{2,20}\)[23]?)?[A-Z][a-z]?)(.*)((?:O2C|OCO)(?:CH=CH(?:2|Me|Ph)|C(?:Me|\((?:Me|CH3)\))=CH2|C[≡#]C(?:H|Me|Ph)|CH2(?:Cl|Br|I|F|CF3|CN|O(?:Me|Et|Ph|H)|N(?:Me2|H2|HBoc|HAc)|S(?:Me|Ph)|Me|Et|iPr|tBu|CH2(?:Cl|Br|I|OMe|Ph)|CH=CH2)|CH(?:Cl2|Br2|F2|Ph2)|C(?:Cl3|Br3|F2H|F2CF3)|Cy))$/;

/** A phosphine ([2]), with or without brackets, and a sulfinate or sulfonate ([3]) written after it on a metal. */
const SULFINATE_LAST = /^([A-Z][a-z]?(?:(?:Cl|Br|I|H|Me|Ph)(?![a-z])\d?)?)(\(P[A-Za-z]{2,5}\d?(?:Me|Ph)?\)\d?|P(?:Ph|Me|Et|Cy|tBu)3|P(?:Ph2Me|MePh2|Me2Ph|PhMe2))(SO2(?:Me|CH3|Et|Ph|Bn|iPr|[nt]Bu|(?:p-?)?Tol|Mes|CF3|C6H4Me|NMe2|NH2)|SO3(?:H|Na|K|Li|Me|Ph|CF3))$/;

/** Whole ligands that may stand, one after another, between a metal and its last ligand: a halide, hydride, alkyl or ring with its count; or a carbene or phosphine with no brackets ([1]). */
const SIMPLE_LIGAND = /(?:Cl|Br|I(?!Pr|Mes|Cy|Ad|t-?Bu)|F|Me|Et|Ph|Cp\*?|H(?!2?[NO]))(?![a-z])[2-6]?|(S?I(?:Pr|Mes)\*?|I(?:Cy|Ad|t-?Bu)|(?:X|S|Ru|John|Dave|Brett)Phos|(?:P|As)(?:Ph|Me|Et|Cy|[int]?Bu|iPr)3|P(?:Ph2Me|MePh2|Me2Ph|PhMe2))(?:(?![a-z])|(?=(?:py|bpy|bipy|phen|cod|nbd|thf|dmso|dmf)\d?(?:$|[^A-Za-z])))/y;
/** An acid's anion or an alkoxide joined by its O (a sulfinate by its S), whole. */
// redos-ok: at most 80 characters, and each part starts with letters of its own
const ACID_WHOLE = /^(?:O(?:H|Ac|Tf|Ts|Ms|Bz|Piv|TMS|TBS|TIPS|Si(?:Me|Et|Ph|iPr)3|CHO|CO2H|NO2|ClO3|SO2(?:F|NMe2)|3SCF3|P\(O\)(?:(?:Ph|Me|Et)2|\((?:OPh|OMe|OEt)\)2))|OCH2(?:CF3|t-?Bu)|O\((?:Me|Et|Ph|Bn|Cy|Ar|Mes|Tol|[inst]?-?(?:Pr|Bu)|CH3|CH2Ph|C2H5|C6H5|SiMe3)\)|(?:O|OSO[23]|SO[23]|OCO2?|O2C)(?:CH3|CF3|CCl3|C2H5|C2F5|C6H5|C6F5|C6H4(?:Me|CH3|OMe|NO2|Br|Cl|F|CF3)|CH2CF3|CH2Ph|CHMe2|CMe3|Me|Et|Ph|Bn|Cy|Ad|Ar|(?:p-?)?Tol|Mes|[int]-?(?:Pr|Bu)|Pr|Bu)|OC\(=?O\)(?:CH3|CF3|CCl3|C2H5|C2F5|C6H5|C6F5|C6H4(?:Me|CH3|OMe|NO2|Br|Cl|F|CF3)|CH2CF3|CH2Ph|CHMe2|CMe3|Me|Et|Ph|Bn|Cy|Ad|Ar|(?:p-?)?Tol|Mes|[int]-?(?:Pr|Bu)|Pr|Bu)|(?:OSO3|SO3|O2C|OCO)H)$/;
/** An alkyl, acyl, silyl or amide last in a label, whole. */
const ALKYL_LAST = /^(?:CH3|CF3|C2H5|C6H5|C6F5|CH2(?:Ph|CN|SiMe3|CMe3|t-?Bu|CO2Me|CO2Et|CH3|CH2Ph|CH2CH3)|CHMe2|CHPh2?|CPh2|CMe3|C\(?O\)?(?:Me|Et|Ph|CH3)|CH=CH2|CCPh|CN|SiMe3|SiPh3|SnMe3|SnBu3|SPh|SMe|SEt|NTf2|N(?:Me|Et|Ph)2|N\((?:SiMe3|CH3|C2H5|C6H5|Me|Et|Ph|[in]?-?Pr)\)2|N(?:H|\(H\))?(?:Me|Et|Ph|Cy|Bn|Ar|Tol|Mes|TMS|SiMe3|[inst]?-?(?:Pr|Bu)|\((?:Me|Et|Ph|SiMe3|[inst]?-?(?:Pr|Bu))\)){1,2})$/;
/** An amine written from its hydrogens or with its group after the N; or another neutral ligand. */
const AMINE_WHOLE = /^(?:H2N(?:CH3|C2H5|C6H5|C6H4(?:Me|CH3|OMe|NO2|Br|Cl|F|CF3)|CH2Ph|Me|Et|Ph|Bn|Cy|Ad|Ar|(?:p-?)?Tol|Mes|[int]-?(?:Pr|Bu)|Pr|Bu)|NH2(?:CH3|C2H5|C6H5|C6H4(?:Me|CH3|OMe|NO2|Br|Cl|F|CF3)|CH2Ph|Me|Et|Ph|Bn|Cy|Ad|Ar|(?:p-?)?Tol|Mes|[int]-?(?:Pr|Bu)|Pr|Bu)|HN(?:Me|Et|Ph|iPr|Cy|Bn)2|NH(?:Me|Et|Ph|iPr|Cy|Bn)2|(?:Me|Et|iPr)2NH|NH(?:Me|Et)Ph|(?:Me|Et)3N)$/;
/** An amine with its group first, PhNH2, which may also be that group and an amide. */
const GROUP_AMINE = /^(?:(?:CH3|C2H5|C6H5|C6H4(?:Me|CH3|OMe|NO2|Br|Cl|F|CF3)|CH2Ph|Me|Et|Ph|Bn|Cy|Ad|Ar|(?:p-?)?Tol|Mes|[int]-?(?:Pr|Bu)|Pr|Bu)NH2|Ph(?:NHMe|NHEt|NMe2|NEt2))$/;
/** The charges a late metal usually has: a PhNH2 written after ligands that give it that one is aniline, PdCl2PhNH2, and otherwise a phenyl and an amide, PdClPhNH2. */
const USUAL_CHARGE: Record<string, readonly number[]> = { Ti: [4], Zr: [4], Cr: [2, 3], Mn: [2], Fe: [2, 3], Ru: [2, 3], Os: [2, 3], Co: [2, 3], Rh: [1, 3], Ir: [1, 3], Ni: [2], Pd: [2], Pt: [2, 4], Cu: [1, 2], Ag: [1], Au: [1, 3], Zn: [2], Cd: [2], Hg: [2] };
/** An alkyl with its CH2 and CH3 written out: a chain with what ends it, or a methyl or ethyl. */
const ALKYL_WHOLE = /(?:\(CH2\)[1-9]\d?|(?:CH2){1,20})(?:CH3|CF3|C6H5|Me(?!s)|Et|Ph|[in]?Pr|[int]?Bu|OH|OMe|OEt|OPh|SiMe3|NMe2|CO2Me|CO2Et)|CH3|C2H5/y;

/**
 * A transition metal's label whose last ligand has no brackets, nor the carbene or phosphine before it, with each in its own: AuIPrOMs as Au(IPr)(OMs),
 * not a sulfonyl beside an oxo, and PdCl2IMesH2NPh as PdCl2(IMes)(H2NPh), not two hydrides and an amide. So is an alkyl before a neutral ligand in
 * brackets, whose end that isn't on: PtCl(CH2)3Ph(PPh3) as PtCl((CH2)3Ph)(PPh3). Any label with something else in it is left as it is.
 */
function lastApart(typed: string): string {
  if (typed.length >= 80) return typed;
  const [, open, ring, metal, rest, end] = /^(\[?)((?:Cp\*?[23]?)?)([A-Z][a-z]?)(?![a-z])(.*?)((?:[²³]?[+\-−⁺⁻])?\]?(?:[²³]?[+\-−⁺⁻])?)$/.exec(typed) ?? [];
  const column = metal && !GROUP_LIKE.has(metal) ? groupNumber(elementNumber(metal) ?? 0) ?? 0 : 0;
  if (!metal || column < 3 || column > 12) return typed;
  let at = 0, out = '', charge = ring ? Number(/\d$/.exec(ring)?.[0] ?? 1) : 0, neutral = false, any = !!ring, known = true;
  while (at < rest.length) { // bounded: each turn moves on by a ligand
    const tail = rest.slice(at);
    if (any) {
      const signs = /[+⁺]/.test(end) ? 1 : /[-−⁻]/.test(end) ? -1 : 0, total = charge + signs * (end.includes('²') ? 2 : end.includes('³') ? 3 : 1);
      const amine = AMINE_WHOLE.test(tail) || (GROUP_AMINE.test(tail) && known && USUAL_CHARGE[metal]?.includes(total));
      if (amine || (neutral && (ACID_WHOLE.test(tail) || ALKYL_LAST.test(tail) || (!/^(?:NO|N2|en|CO)$/.test(tail) && NEUTRAL_LIGAND.test(tail))))) return `${open}${ring}${metal}${out}(${tail})${end}`;
      const rings = neutral ? /^(py)([2-5])$/.exec(tail) : null;
      if (rings) return `${open}${ring}${metal}${out}(${rings[1]})${rings[2]}${end}`;
      // (a phenyl and an amide, on the metal and not on the phosphine before them)
      if (neutral && GROUP_AMINE.test(tail)) return `${open}${ring}${metal}${out}${tail}${end}`;
    }
    ALKYL_WHOLE.lastIndex = at;
    const alkyl = ALKYL_WHOLE.exec(rest)?.[0], next = alkyl ? at + alkyl.length : -1;
    if (alkyl && rest[next] === '(') {
      const to = closing(rest, next);
      if (to > 0 && neutralLigand(rest.slice(next + 1, to))) return `${open}${ring}${metal}${out}(${alkyl})${rest.slice(next)}${end}`;
      return typed;
    }
    if (rest[at] === '(') {
      const to = closing(rest, at), count = to > 0 ? /^\d?/.exec(rest.slice(to + 1))![0] : '';
      if (to < 0) return typed;
      const name = rest.slice(at + 1, to);
      neutral = neutralLigand(name) || name === 'CO';
      if (!neutral) { if (/^(?:Cl|Br|I|F|H|Me|Et|Ph|CH3|OAc|OTf|OMe|CN)$/.test(name)) charge += Number(count || 1); else known = false; }
      out += rest.slice(at, to + 1 + count.length); at = to + 1 + count.length;
    } else {
      SIMPLE_LIGAND.lastIndex = at;
      const m = SIMPLE_LIGAND.exec(rest);
      if (!m) return typed;
      neutral = !!m[1]; at += m[0].length;
      if (!neutral) charge += Number(/\d$/.exec(m[0])?.[0] ?? 1);
      out += neutral ? `(${m[0]})` : m[0];
    }
    any = true;
  }
  // (whole to its end, a halide or alkyl last: PdMePCy3Cl−, whose chlorine isn't on the phosphorus)
  return `${open}${ring}${metal}${out}${end}`;
}

function spellMetal(typed: string): string {
  // (a nitrosyl with no brackets before a carbonyl, a phosphine or a halide, CoNO(CO)3)
  let label = lastApart(anionsFirst(typed)).replace(/^((?:Cp[*′]?)?)([A-Z][a-z]?)NO(?=\((?:CO|P[A-Z(]|NH3|dpp[mepbf]|dcpe|dmpe|cod|COD|CN|NO3|py|bpy|en|phen)|(?:Cl|Br|I|Cp)(?![a-z])|H\()/, (t, ring: string, metal: string) => (namesTransition(metal) ? `${ring}${metal}(NO)` : t));
  // (methyltrioxorhenium with a donor on it, ReO3Me(py): the methyl on the metal, not a methoxide)
  label = label.replace(/^(Re|Tc)O3(Me|CH3|Et|Ph)(?=\()/, '$1(O)3($2)').replace(/^(OsO4|RuO4|CrO3|MoO3)(py|bpy|NEt3|NMe3)([2-9]?)$/, '$1($2)$3');
  // (a carboxylate with no brackets last on a metal, PdO2CCH=CH2 or PdO2CCH2Cl: joined by its O, not an oxo beside an acyl)
  const carboxylate = label.length < 80 ? CARBOXYLATE_LAST.exec(label) : null;
  if (carboxylate && namesTransition(carboxylate[1].replace(/^(?:Cl|Br|I|\(.*\)[23]?)(?=[A-Z])/, '')) && /^$|[)\d*]$|(?:Cl|Br|I|Cp)$/.test(carboxylate[2])) label = `${carboxylate[1]}${carboxylate[2]}(${carboxylate[3].replace(/C(?:Me|\((?:Me|CH3)\))=CH2$/, 'C(=CH2)Me')})`;
  const sulfinate = label.length < 80 ? SULFINATE_LAST.exec(label) : null;
  if (sulfinate && namesTransition(/^[A-Z][a-z]?/.exec(sulfinate[1])![0])) label = `${sulfinate[1]}${sulfinate[2].startsWith('(') ? sulfinate[2] : `(${sulfinate[2]})`}(${sulfinate[3]})`;
  // (small molecules in brackets are a metal's ligands: ((CH3)2CO) alone is left as it is typed)
  if (/P|SH/.test(label) && metalAt(label) >= 0) {
    // (a phosphinite with its last group in brackets, Ph2PO(tBu); a phosphine oxide, Ph2P(O)Me, joined by its O; and a hydrosulfide, PPh3AuSH)
    label = label.replace(/\(((?:Ph|Cy|Me|Et)2PO)\((Me|Et|iPr|tBu|nBu|Ph|Bn)\)\)/g, '($1$2)').replace(/\((Ph|Cy|Me|Et)2P\(=?O\)(Me|Et|iPr|tBu|nBu|Ph|Bn)\)/g, '(O=P$2$12)').replace(/\(OP((?:(?:Ph|Cy|Me|Et|iPr|tBu|nBu|Bu|Oct)[23]?){1,3})\)/g, (t, groups: string) => (/^(?:Ph|Me|Et|Bu|Cy)3$/.test(groups) ? t : `(O=P${groups})`))
      .replace(/(Au|Ag|Cu)SH$/, '$1(SH)');
  }
  // (a chain of sulfur beside two cyclopentadienyls with no brackets, Cp2TiS5 or TiS5Cp2, holds the metal by its two ends: Greenwood and Earnshaw, 2nd ed.,
  // 1997, section 15.2.1; and an oxide after the sulfides beside a disulfide, [MoS2O(S2)]2−, is on the metal, no sulfoxide)
  if (/S/.test(label)) label = label.replace(/^(\(?Cp\*?\)?2|\(C5(?:H|Me)5\)2)(Ti|Zr|Hf|V|Nb|Ta|Mo|W)(Se?[3-6])$/, '$1$2($3)').replace(/^(Ti|Zr|Hf|V|Nb|Ta|Mo|W)(Se?[3-6])(\(?Cp\*?\)?2|\(C5(?:H|Me)5\)2)$/, '$3$1($2)').replace(/^(\[?(?:Mo|W))(S2?)O(?=\(S[2-6]\))/, '$1O$2');
  // (its butyl apart from the ligand after it, whose own name may start with one, HPtBu(tBuXPhos))
  if (PLATINUM_HYDRIDE.test(label)) label = label.replace(/^H(\d?)Pt-?Bu(?=\()/, 'PtH$1(Bu)');
  // (a tert-butylphosphorus amide in brackets of its own, PdCl2(PtBu2NMe2)2, is no platinum)
  label = label.replace(/^(\(PtBu2N(?:Me|Et)2\)\d?)([A-Z][a-z]?)(?![a-z])/, (t, ligand: string, sym: string) => (isMetal(elementNumber(sym) ?? 0) ? sym + ligand : t)).replace(/\(PtBu2(N(?:Me|Et)2)\)/g, '(P(tBu)2($1))');
  // (a thioether after a halide, PdCl2Me2S or CuBrMe2S, is one ligand, no two alkyls and a sulfide)
  if (/(?:Cl|Br|I|OTf|OAc|CN|\))\d?(?:Me|Et)2SO?$/.test(label) && (transitionAt(label) >= 0 || /^(?:(?:Sn|Ge|Pb)(?:Cl|Br|I|F)4|(?:Al|Ga|In)(?:Cl|Br|I|F)3|(?:Zn|Cd|Hg|Mg)(?:Cl|Br|I|F)2)(?:Me|Et)2SO?$/.test(label))) label = label.replace(/((?:Me|Et)2SO?)$/, '($1)');
  // (or straight after a metal that holds no sulfide so, AuMe2S, PdMe2S or AuMe2SCl)
  label = label.replace(/^(Cu|Ag|Au|Ni|Pd|Pt|Rh|Ir|Ru|Os|Co|Fe)((?:Me|Et)2SO?)(?=(?:(?:Cl|Br|I)\d?)?$)/, '$1($2)');
  if (label.length < 60) {
    // (acetates and the like counted beside alkyls or aryls, IrEt2OAc2 or Ph3BiOAc2: no acetic anhydride)
    label = label.replace(/^((?:(?:Me|Et|Ph|Bn|Cy|[nit]?Bu|i?Pr|Cp\*?)\d?)*)([A-Z][a-z]?)((?:(?:Me|Et|Ph|Bn|Cy|[nit]?Bu|i?Pr|Cp\*?)\d?)*)(OAc|OPiv|OBz|OTf|OTs|OMs)([2-4])(?=$|[A-Z(])/,
      (w: string, before: string, sym: string, after: string, acid: string, n: string) => ((before || after) && isMetal(elementNumber(sym) ?? 0) ? `${before}${sym}${after}(${acid})${n}` : w));
    // (amides counted, TiNR24, TiNMe24 or ClTiNR23: four or three of them)
    label = label.replace(/^((?:(?:Cl|Br|I|F)\d?)?)([A-Z][a-z]?)(N(?:R|Ar|Me|Et|Ph|iPr)2)([2-6])((?:(?:Cl|Br|I|F)\d?)?)$/, (w: string, before: string, sym: string, amide: string, n: string, after: string) => (isMetal(elementNumber(sym) ?? 0) && !ALKALI_METAL.test(sym) ? `${before}${sym}(${amide})${n}${after}` : w));
  }
  // (a nitride after its oxides, [OsO3N]−, in brackets as they are read: not an amide on one of them)
  if (/^(?:Li|Na|K|Rb|Cs)?\[?OsO3N(?![A-Za-z\d(])/.test(label)) label = label.replace('OsO3N', 'OsO3(N)');
  // (other neutral ligands before a metal with oxides, (THF)2MoO2Cl2, (dmbpy)MoO2Cl2 or (NH3)3TcO3+: after them, MoO2Cl2(THF)2)
  const oxoLast = label.length < 80 ? /^((?:\([A-Za-z\d,'-]{2,12}\)\d?){1,4})([A-Z][a-z]?)(O[23]?)((?:(?:F|Cl|Br|I)\d?)?)(\+?)$/.exec(label) : null;
  if (oxoLast && (oxoLast[4] || oxoLast[5]) && !(oxoLast[5] && oxoLast[3] !== 'O3') && OXO_METALS.has(oxoLast[2]) && [...oxoLast[1].matchAll(/\(([^()]*)\)/g)].every((x) => neutralLigand(x[1]))) return spellMetal(`${oxoLast[2]}${oxoLast[3]}${oxoLast[4]}${oxoLast[1]}${oxoLast[5]}`);
  // (an oxo or sulfide written first with its double bond, O=TiSMe2 or O=Pd(PPh3)2: after its metal, Ti(=O)SMe2)
  const oxoFirst = /^([OS])=([A-Z][a-z]?)(?![a-z])(?=[A-Z(])/.exec(label);
  if (oxoFirst && namesTransition(oxoFirst[2]) && !startsAsGroup(label.slice(2))) {
    // (with its other oxides, O=MoOCl2 as MoO2Cl2)
    const rest = label.slice(oxoFirst[0].length), more = oxoFirst[1] === 'O' ? oxidesOn(oxoFirst[2], rest) : '';
    // (three oxides beside halides are no compound: as typed)
    if (more.length < 2) label = more ? `${oxoFirst[2]}O${Number(more.slice(1) || 1) + 1}${rest.slice(more.length)}` : `${oxoFirst[2]}(=${oxoFirst[1]})${rest}`;
  }
  // (a halide, hydride or alkyl before a late metal and one alkoxide or acid after it, ClPdOAc or PhPdOAc: as PdCl(OAc))
  label = label.replace(/^(Cl|Br|I|F|H|Me|Ph)(Ru|Rh|Pd|Os|Ir|Pt|Cu|Ag|Au|Ni|Co|Fe)(O(?:Ac|Tf|Ts|Ms|Piv|Bz|Me|Et|Ph|i-?Pr|t-?Bu))$/, '$2($1)($3)');
  // (one with no brackets of its own before the metal, IPrCuOtBu, Ph3PAuOAc or XPhosPdOAc: as (IPr)CuOtBu, not an oxo with a butyl)
  const unboxed = BARE_FIRST.exec(label);
  if (unboxed && label.length < 80 && namesTransition(unboxed[2]) && !startsAsGroup(label.slice(unboxed[1].length))) return spellMetal(`(${unboxed[1].replace(/^P\((Ph|Me|Et|Cy|i-?Pr|t-?Bu)\)3$/, 'P$13')})${label.slice(unboxed[1].length)}`);
  // (a trioxide's methyl on vanadium with more ligands, VO3Me(py): a methoxide, as VO3Me is)
  label = acidBracketed(sulfonateBracketed(label)).replace(/^(V|Nb|Ta)O3(Me|Et|iPr|tBu|nBu|Ph)(?=\()/, '$1O2(O$2)');
  let t = apartLigands(oxyanionsBracketed(phosphineBracketed(pseudohalidesBracketed(spelledOutBracketed(butylphosphineBracketed(peroxideAfter(metalAt(label) < 0 ? label : bracketsInside(label)).replace(/^RHCL(?=\(COD\))/, 'RhCl')))))));
  // (only its sign raised, (PPh3)2ClRh2⁺, (PPh3)2Pd22⁺ or Cl2Pd(O2CCF3)2⁻: as with the sign on the line)
  if (/[\d)][⁺⁻]$/.test(t)) {
    const level = plainSign(t), read = spellMetal(level);
    if (read !== level) return read;
  }
  // (a metal after its ligands with its charge set apart, (bpy)3Ru 2+: as (bpy)3Ru2+)
  if (/\s[2-4][+\-−]$/.test(t)) {
    const together = t.replace(/\s{1,3}(?=\d[+\-−]$)/, '');
    if (metalAfterLigands(together)) t = together;
  }
  // (a cyclopentadienyl dioxo cation, CpMoO2+: as with its charge set apart)
  const cpOxo = /^((?:Cp\*?|C5H5|C5Me5|Ind)(?:V|Cr|Mo|W|Re)O2)([2-4]?\+)$/.exec(t);
  if (cpOxo) return spellMetal(`${cpOxo[1]} ${cpOxo[2]}`);
  // (any other charge that is no count, Cl2Pd(O2CCF3)2²⁻, (PPh3)2Pd⁺² or Cl2Pd(O2CMe)2 2−: the formula without it, its signs written out after it)
  const apart = /^(.*[A-Za-z\d)])(?:([¹²³⁴-⁸])([⁺⁻])|([⁺⁻])([¹²³⁴-⁸])|\s{1,3}([1-8]?)([+\-−⁺⁻])|(⁺{2,4}|⁻{2,4}))$/.exec(t);
  if (apart) {
    const sign = apart[3] ?? apart[4] ?? apart[7] ?? apart[8][0], n = apart[8] ? apart[8].length : Number((apart[2] ?? apart[5] ?? (apart[6] || '1')).normalize('NFKC'));
    // (a dioxo cation after its ligands, (OPPh3)2UO2 2+: as with its charge straight after it)
    const oxo = /[A-Z][a-z]?O2$/.test(apart[1]) && !/(?:Ti|Zr|Hf)O2$/.test(apart[1]) && LIGANDS_FIRST.test(apart[1]) && /[+⁺]/.test(sign) ? `${apart[1]}${n > 1 ? n : ''}+` : '', whole = oxo && spellMetal(oxo);
    if (whole !== oxo) return whole;
    const read = spellMetal(apart[1]);
    if (read !== apart[1]) return `${read}${(sign === '⁺' ? '+' : sign === '⁻' ? '−' : sign).repeat(n)}`;
  }
  if (/^(?:\[(?:RhCl\((?:COD|cod)\)|Rh\((?:COD|cod)\)Cl|\((?:COD|cod)\)RhCl)\]|\((?:RhCl\(cod\)|Rh\((?:COD|cod)\)Cl|\((?:COD|cod)\)RhCl)\))2$/.test(t)) return '(RhCl(COD))2';
  // (a cyclopentadienyl on a phosphine's or an amine's own atom, with no metal: CpPtBu2 is Cp–P(tBu)2, CpNiPr2 Cp–N(iPr)2)
  const onRing = /^(Cp\*?|C5H5|C5Me5|Ind)(P(?=t)|N(?=i))([ti])-?(Bu|Pr)2$/.exec(t);
  if (onRing) return `${onRing[1] === 'C5H5' ? 'Cp' : onRing[1] === 'C5Me5' ? 'Cp*' : onRing[1]}${onRing[2]}(${onRing[3]}${onRing[4]})2`;
  // (an oxo and an ethylene on a metal with one more ligand, RuO(C2H4)PPh3 or RuO(C2H4)OAc: no chain from the O)
  const oxoEthylene = /^(V|Nb|Ta|Cr|Mo|W|Re|Ru|Os)O(\(C2H4\)(?:O2C|OAc|P(?:Me|Et|Ph|Cy|[in]?-?Pr|[int]?-?Bu)3))/.exec(t);
  if (oxoEthylene) return spellMetal(`${oxoEthylene[1]}(O)${t.slice(oxoEthylene[1].length + 1)}`);
  // (a silyloxide or CH3O with no brackets straight after titanium, zirconium or a metal that has no oxo: PdOSiMe3 as Pd(OSiMe3); or after a carbene there, AuIPrOSiMe3)
  const beforeOxide = /^(?:(?:Cl|Br|F|I)\d?(?![a-z])){0,3}[A-Z][a-z]?(?![a-z])(?:(?:Cl|Br|F|I(?!(?:Pr|Mes)O(?:Si|C)))\d?(?![a-z])){0,3}(?:S?I(?:Pr|Mes)(?=O(?:Si|CH3|C2H5|CH2CH3)))?/.exec(t)?.[0] ?? '', acid = beforeOxide && t.startsWith('O2C', beforeOxide.length) ? CARBOXYLATE.exec(t.slice(beforeOxide.length + 3))?.[0] : undefined;
  const oxideFrom = beforeOxide.length + (acid === undefined ? 0 : 3 + acid.length), oxideAt = beforeOxide && /^O(?:Si|CH3|C2H5|CH2CH[23]|\(C2H4\))/.test(t.slice(oxideFrom, oxideFrom + 8)) ? t.slice(0, oxideFrom) : '', silyl = oxideAt ? silylEnd(t, oxideAt.length + 1) : 0;
  const oxide = !oxideAt ? '' : silyl ? t.slice(oxideAt.length, silyl) : /^O(?:CH3|C2H5|CH2CH3)/.exec(t.slice(oxideAt.length))?.[0] ?? glycolate(t.slice(oxideAt.length));
  const bareOxide = oxide && /^(?:$|[A-Z(])/.test(t.slice(oxideAt.length + oxide.length)) ? [oxideAt + oxide, oxideAt, oxide] : null, onto = bareOxide ? /^(?:(?:Cl|Br|F|I)\d?(?![a-z]))*([A-Z][a-z]?)(?=[A-Z]|$)/.exec(bareOxide[1])?.[1] ?? '' : '', ontoZ = elementNumber(onto) ?? 0;
  // (an oxide with a silyl on the metal is no usual compound: a silyloxide on any of them)
  const oxideOn = bareOxide && (!OXO_METALS.has(onto) || /^(?:Ti|Zr)$/.test(onto) || bareOxide[2].startsWith('OSi')) && !GROUP_LIKE.has(onto) ? ((ontoZ >= 57 && ontoZ <= 71) || (ontoZ >= 89 && ontoZ <= 103) ? 3 : groupNumber(ontoZ) ?? 0) : 0;
  if (bareOxide && oxideOn >= 3 && oxideOn <= 12) return spellMetal(`${bareOxide[1]}(${chainOf(bareOxide[2])})${t.slice(bareOxide[0].length)}`);
  // (the oxo of a cyclopentadienyl complex straight after its metal, where it is read as one: Cp2MoOCl2 as MoOCl2(Cp)2, CpMoO2Cl as MoO2Cl(Cp))
  const oxoCp = /^(Cp\*?|C5H5|C5Me5|Ind)(2?)(?:(V|Cr|Mo|W|Re)(O2?|\(O\)2?)|(Nb|Ta)(O|\(O\))(?!\d))((?:(?:Cl|Br|F|I)\d?|\((?:Cl|Br|F|I)\)\d?|(?:Me|Et|Ph|Bn|CH3|\((?:Me|Et|Ph|Bn|CH3)\)))?)$/.exec(t);
  // (an alkyl only after two oxygens or one in brackets: CpMoOMe is a methoxide)
  if (oxoCp && !(/^\(?(?:Me|Et|Ph|Bn|CH3)/.test(oxoCp[7]) && (oxoCp[4] ?? oxoCp[6]) === 'O')) return `${oxoCp[3] ?? oxoCp[5]}${(oxoCp[4] ?? oxoCp[6]).replace(/[()]/g, '')}${oxoCp[7].replace(/^\((.*)\)/, '$1').replace(/^(?:Me|Et|Ph|Bn|CH3)$/, '($&)')}(${oxoCp[1].replace('C5H5', 'Cp').replace('C5Me5', 'Cp*')})${oxoCp[2]}`;
  // (a nitrate, triflate or perchlorate with no brackets that is no salt's, CpFe(CO)2NO3 and Me2PtClO4, is on the metal)
  const held = /^(.*[A-Za-z\d)])(NO3|OTf|ClO4|\(ClO4\))$/.exec(t.length < 80 ? t : '');
  if (held && /^(?:Cp|Ind|C5(?:H|Me)5|(?:Me|Et|Ph|Bn|Cy|Vi|[nits]?-?(?:Pr|Bu))\d?[A-Z])/.test(held[1]) && !COUNTED_BARE.test(held[1]) && !bracketedSalt(t) && (namesTransition(held[1].replace(/Pt(?=-?Bu)/g, 'P').replace(/Ni(?=-?(?:Pr|Bu))/g, 'N')) || /^(?:(?:Me|Et|Ph|Bn|Cy|Vi|[nits]?-?(?:Pr|Bu))\d?){1,3}(?:Sn|Pb|Tl)(?:Cl|Br|I)?$/.test(held[1]))) return spellMetal(`${held[1]}(${held[2].includes('ClO4') ? 'OClO3' : held[2]})`);
  // (a complex in square brackets of its own, [Pd(CNtBu)2Cl2], by what is in them)
  const own = /^\[([A-Z][^[\]]*)\]([+\-−\d]*)$/.exec(t);
  // (an isopropyl- or isobutylthiolate, AuSiPr or AuPPh3SiPr: SiPr3 is the silyl, but one propyl on a silicon is no group anyone writes)
  const thiolate = /^([A-Z][a-z]?)((?:\([A-Za-z\d-]{1,20}\)\d?|Cl\d?|Br\d?)*)S(i(?:Pr|Bu))((?:(?:Cl|Br|I|F)?\d?|\([A-Za-z\d-]{2,20}\)\d?)[+\-−]?)$/.exec(t);
  if (thiolate && !/^\d/.test(thiolate[4]) && !GROUP_LIKE.has(thiolate[1]) && isMetal(elementNumber(thiolate[1]) ?? 0)) return metalFormula(`${thiolate[1]}${thiolate[2]}(S(${thiolate[3]}))${thiolate[4]}`);
  // (a phosphine with tert-butyls that is a label of its own, TolPtBu2, and a thioether in brackets of its own, (Me2S): not platinum, not a chain)
  const bare = /^\([^()]*\)$/.test(t) ? t.slice(1, -1) : t;
  if (/P(?:t-?Bu|[omp]-Tol)/.test(bare) && isPhosphine(bare)) return phosphine(bare)!;
  if (/^\(.*S\)$/.test(t) && THIOETHER.test(t.slice(1, -1))) return t.slice(1, -1);
  if (own) return `[${metalFormula(own[1])}]${own[2]}`;
  // (and a ketone, sulfoxide or phosphine oxide of a transition metal that isn't written first, Cl2Pd(OC(CH3)2): as below)
  if (!/^[A-Z][a-z]?(?![a-z])/.test(t) || !namesTransition(/^[A-Z][a-z]?/.exec(t)![0])) {
    const donors = namesTransition(t) ? oxoDonors(t) : t;
    if (donors !== t) return spellMetal(donors);
  }
  const ion = metalAfterLigands(t);
  // (a half-sandwich or chelate complex, its ring or chelate first: CpMn(CO)3, Cp*Ir(CO)2, (cod)PdCl2)
  const ring = RING_FIRST.exec(t), ringColumn = ring && !GROUP_LIKE.has(ring[4]) ? groupNumber(elementNumber(ring[4]) ?? 0) ?? 0 : 0;
  // (one triflate or nitrate beside a chelate, (dppf)AuOTf, is on the metal)
  const others = ring?.[2] ? ring[5].replace(/^(?:NO3|OTf)$/, '($&)') : ring?.[5] ?? '';
  if (ring && !ion && ringColumn >= 3 && ringColumn <= 12 && (!NOT_TURNED.test(others) || (/^[^IS]*I3$/.test(ring[5]) && !bracketedSalt(t))) && !COUNTED_BARE.test(ring[5].replace(/\([^()]*\)/g, '()')) && !namesMetal(ring[5])) {
    // (its oxides stay on it, (bpy)MoO2Cl2 as MoO2(bpy)Cl2, as after other ligands)
    const oxides = ring[2] ? oxidesOn(ring[4], ring[5]) : '';
    return metalFormula(`${ring[4]}${oxides}(${ring[1] ?? ring[2]})${ring[3]}${others.slice(oxides.length)}`);
  }
  // (or before both, (CO)2CpFeBr: as Cp(CO)2FeBr)
  const coFirst = /^((?:\((?:CO|NO|PPh3|PMe3|PEt3|PCy3|MeCN|dppe|dppm|dmpe)\)[1-4]?){1,3})(Cp[*′']?)(?=[A-Z][a-z]?(?![a-z\d]))/.exec(t);
  if (coFirst && !ion && namesTransition(/^[A-Z][a-z]?/.exec(t.slice(coFirst[0].length))![0])) return spellMetal(`${coFirst[2]}${coFirst[1]}${t.slice(coFirst[0].length)}`);
  // (and with neutral ligands between the ring and the metal, Cp(CO)2FeI and Cp(C2H4)2Rh)
  const between = ion ? null : RING_THEN.exec(t), betweenColumn = between && !GROUP_LIKE.has(between[4]) ? groupNumber(elementNumber(between[4]) ?? 0) ?? 0 : 0;
  // (a nitrate or triflate that is no salt's, Cp(CO)2FeNO3, is on the metal)
  const more = between?.[5].replace(/^(?:NO3|OTf)$/, '($&)') ?? '';
  if (between && betweenColumn >= 3 && betweenColumn <= 12 && ((more === 'I3' && !bracketedSalt(t)) || !NOT_TURNED.test(more)) && !COUNTED_BARE.test(more.replace(/\([^()]*\)/g, '()')) && !namesMetal(more)) {
    return metalFormula(`${between[4]}(${between[1]})${between[2]}${between[3]}${more}`);
  }
  // (its ligands before the metal, one after another, a halide or two among them: (PPh3)2PdCl2, (CO)5W, (Ph3P)2ClRh, Cl(CO)Rh(PPh3)2)
  // (an ethylene complex from its ligands, (C2H4)2RhCl or (C2H4)Pt(PPh3)2: from its metal, where the ethylene is a ligand of its own, not a chain's CH2CH2)
  const ethylene = /^(\(C2H4\)[2-4]?)([A-Z][a-z]?)(?=[A-Z(])(?![A-Z(].*C2H4)(.{1,40})$/.exec(t), ethyleneOn = ethylene && !GROUP_LIKE.has(ethylene[2]) ? groupNumber(elementNumber(ethylene[2]) ?? 0) ?? 0 : 0;
  // (not an aminoethyl's or a phosphinoethyl's N or P before its propyls or tert-butyls: (C2H4)NiPr2, (C2H4)PtBu2)
  if (ethylene && !/^(?:Ni(?:Pr|Bu)|PtBu|OsBu)/.test(ethylene[2] + ethylene[3]) && ethyleneOn > 4 && ethyleneOn < 12) return spellMetal(`${ethylene[2]}${ethylene[3]}${ethylene[1]}`);
  // (a cyclopentadienyl, acetylacetonate, halide or acetate in brackets beside the carbonyls, (CO)2(acac)Rh or (Cp)(CO)3MoH: all of them on the metal, not a chain of acyls)
  const mixed = CARBONYLS_THEN.exec(t);
  if (mixed && namesTransition(mixed[2]) && onOneMetal(mixed[1], mixed[3]) && !startsAsGroup(t.slice(mixed[1].length))) return metalFormula(`${mixed[2]}${mixed[1]}${mixed[3]}`);
  const lead = LIGANDS_FIRST.exec(t);
  // (one CO with no count is an acyl group's as often, the (CO)ZrCp2Cl of an acylzirconocene, and a carbonyl's metal is one of groups 3 to 12: never (CO)2Na)
  const metal = elementNumber(lead?.[2] ?? '') ?? 0, column = groupNumber(metal) ?? 0;
  if (lead?.[1].includes('(') && !((column < 3 || column > 12) && /PNP|3N\)|N(?:Me|Et)3|I(?:Pr|Mes|Cy|Ad|tBu|Me)\)|CAAC|[Pp]hos|PHOS|binap/.test(lead[1])) && !/^Pt-?Bu3/.test(t.slice(lead[1].length)) && isMetal(metal) && !GROUP_LIKE.has(lead[2]) && !/^\((?:CO|OC)\)$/.test(lead[1]) && (!/\((?:CO|OC)\)/.test(lead[1]) || (column >= 3 && column <= 12))) {
    const ligands = lead[1].replace(FIRST_LIGAND, (whole, name: string | undefined, count: string | undefined) => {
      if (!name) return whole;
      // (written without the dash of n-Bu, i-Pr or t-Bu: the same ligand, and Pt-Bu3 would read as platinum)
      // (a phosphite written P last, ((MeO)3P)2PdCl2, too: P(OMe)3)
      const phosphite = /^\((.+)O\)3P$/.exec(name);
      const ligand = (phosphite ? `P(O${phosphite[1]})3` : name.endsWith('3P') ? `P${name.slice(0, -2)}3` : name === 'OC' ? 'CO' : name).replace(/-(?!SEG)/, '');
      return `${metalLigand(`(${ligand})`)}${count ?? ''}`;
    });
    // (the ligands straight after the metal, Pd(PPh3)2Cl2: put after the rest, (PPh3)2NiPr2 would read as an amine)
    // (after a count of its own the digit before the sign is the charge, (PPh3)2Pd22+, as chargeDigitAt reads it: its signs written
    // out; a metal without one is metalAfterLigands')
    const dimer = /^([2-9])([2-4])([+\-−])$/.exec(lead[3]);
    if (dimer) return `${lead[2]}${dimer[1]}${ligands}${dimer[3].repeat(Number(dimer[2]))}`;
    if (ion) return `${lead[2]}${ligands}${ion.signs}`;
    // (a count written on the metal stays on it, (PPh3)2Pd2Cl2 as Pd2(PPh3)2Cl2, not run into the ligands' count)
    // (and its oxygens stay on it before a halide or brackets, (OPPh3)2MoO2Cl2 as MoO2(OPPh3)2Cl2: Cl after an O of its own would be a hypochlorite's; before its charge too, (PPh3)2ReO2+ or (OPPh3)2UO22+; but the O of a glycolate, (PPh3)TiO(C2H4)OMe, is not the metal's)
    const chain = /^(?:Ti|Zr)$/.test(lead[2]) && lead[3].startsWith('O(C2H4)') ? glycolate(lead[3]) : '';
    if (chain) return `${lead[2]}(${chainOf(chain)})${ligands}${lead[3].slice(chain.length)}`;
    // (titanyl and zirconyl are one oxygen with 2+, (OPPh3)2TiO2+)
    const own = column === 4 && lead[3] === 'O2+' ? 'O' : oxidesOn(lead[2], lead[3]) || /^\d*/.exec(lead[3])![0];
    // (after them the digit before the sign is the charge, (PPh3)2(OPPh3)UO22+: its signs written out, or it would count the last ligand)
    const charged = own && /^([2-4])([+\-−])$/.exec(lead[3].slice(own.length));
    const after = lead[3].slice(own.length).replace(/\(([A-Za-z\d-]{2,16})\)/g, (g, name: string) => (smallMolecule(name) || SULFOXIDE.test(name) ? metalLigand(g) : g));
    // (an iodide before a methyl, (IPr)IPdMe, in brackets: IMe is a carbene's name)
    return `${lead[2]}${own}${/I$/.test(ligands) && /^(?:Me|Mes|Ad|Cy|[it]?(?:Pr|Bu))/.test(after) ? `${ligands.slice(0, -1)}(I)` : ligands}${charged ? charged[2].repeat(Number(charged[1])) : after}`;
  }
  if (ion) return `${ion.metal}${ion.ligands.map((l) => l.replace(/^\(.*\)(?=\d*$)/, metalLigand)).join('')}${ion.signs}`;
  // (groups before a metal, then its hydrogen and a halide, Me2SnHCl or Et2AlHCl: the metal first, as
  // Me2SnCl already is read, so the halide is the metal's and not the hydrogen's)
  // (a count of 0 is no formula, Me2SnH0Cl: not read, rather than read with the atom left out)
  const hydride = /^((?:(?:Me|Et|Ph|Bn|Cy|Mes|[int]-?(?:Pr|Bu)|Pr|Bu|Oct|Vi|All)[1-9]?)+)([A-Z][a-z]?)(H[1-9]?(?:F|Cl|Br|I)[1-9]?)$/.exec(t);
  const hz = hydride ? elementNumber(hydride[2]) ?? 0 : 0;
  // (silicon and germanium too: Me2SiHCl is read the same way)
  if (hydride && (isMetal(hz) || hz === 14 || hz === 32) && !GROUP_LIKE.has(hydride[2])) return metalFormula(`${hydride[2]}${hydride[1]}${hydride[3]}`);
  const moved = metalFirst(t);
  if (moved) return metalFormula(moved);
  const first = /^([A-Z][a-z]?)/.exec(t)?.[1];
  if (!first || !isMetal(elementNumber(first) ?? 0)) {
    // (halides, then the metal and its ligands in brackets, Cl2Pd(PPh3)2: PdCl2(PPh3)2; not a chain's, BrMg(CH2)3)
    const halides = /^((?:(?:Cl|Br|F|I)[2-6]?(?![a-z]))+)([A-Z][a-z]?)(?=\((?!O?C(?:[HFD]2?(?!\d)|6H4|[=≡#])|(?:O?C(?:Me2?C|\([A-Z][a-zA-Z\d]{0,8}\)2|6F4|10H[68]\))|(?:Si|Ge|Sn)(?:Me|Et|Ph)2\))))/.exec(t);
    if (halides && !(/^(?:Mg|Zn|Cd|Hg|Al|Sn)$/.test(halides[2]) && (/^\(C(?:\d?H|O2)/.test(t.slice(halides[0].length)) || chainGoesOn(t.slice(halides[0].length)))) && !GROUP_LIKE.has(halides[2]) && !ALKALI_METAL.test(halides[2]) && isMetal(elementNumber(halides[2]) ?? 0)) return metalFormula(halides[2] + halides[1] + t.slice(halides[0].length));
    // (a halide or group before the metal, ClPd(Me3P)2 or ClPd(OC)2: the ligands after it as they are read there)
    const metal = [...t.matchAll(/[A-Z][a-z]?(?![a-z])/g)].find((m) => !GROUP_LIKE.has(m[0]) && isMetal(elementNumber(m[0]) ?? 0) && !/^(?:Pt-?Bu|N(?:iPr|iBu))/.test(t.slice(m.index)));
    const from = metal ? metal.index + metal[0].length : 0;
    if (!from || !/^[A-Za-z\d]*\(/.test(t.slice(from))) return t;
    const spelt = t.slice(0, from) + nestedLigands(t.slice(from));
    return spelt.slice(0, from) + spelt.slice(from).replace(/\((OC|(?:3,5-)?[A-Za-z\d-]{3,16})\)/g, (g, name: string, at: number) => ((/^\d*(?:$|[A-Z(+\-−])/.test(spelt.slice(from + at + g.length)) || ligandOfItsOwn(spelt, from + at, from + at + g.length)) && (name === 'OC' || name === 'Me2O' || SULFOXIDE.test(name) || smallMolecule(name) !== null || name === 'OSMe2' || isPhosphinite(g) || THIOETHER.test(name) || isPhosphine(name) || /^(?:O2C|OOC|OCO)(?:Me|CH3|CF3)$|^(?:Me|CH3|CF3)(?:CO2|COO)$/.test(name) || ISOCYANIDE_N_LAST.test(g) || ISOCYANIDE_DASHED.test(g)) ? metalLigand(g) : g));
  }
  const spelt = oxoDonors(nestedLigands(t));
  return spelt.replace(/\[P\(Ph\)3\]|\[PPh3\]|\(Ph3P\)/g, '(PPh3)').replace(/\((?:3,5-)?[A-Za-z\d-]{2,16}\)/g, (g, at: number, whole: string) => (ligandOfItsOwn(whole, at, at + g.length) ? metalLigand(g) : g));
}

/**
 * A ligand named in small letters, or a group such as tBu, right after another ligand in brackets, a ligand of its own: the
 * py of Pd(iPrS)2py, the acac of Pd(MeO)2acac. Any word of two letters or more, so one the label reader doesn't know leaves the label unread, not misread.
 */
const SMALL_LETTERS = /^\d?(?:[a-z]{2}|[nist]-?(?:Pr|Bu)|[omp]-[A-Za-z])/;

/** Whether the brackets from `at` to `end` of a metal's label are a ligand of its own, not a part of one's name: the (MeO)2 of Pd(4,4'-(MeO)2bpy)Cl2. */
function ligandOfItsOwn(label: string, at: number, end: number): boolean {
  return depthBefore(label, at) === 0 && /[A-Za-z\d)\]]/.test(label[at - 1] ?? '') && (!/^\d*[a-z]/.test(label.slice(end, end + 6)) || SMALL_LETTERS.test(label.slice(end, end + 7)));
}

/** How many brackets a label is inside at each character, worked out once for each label: every group in it is asked about in turn, and going back through the label for each went through a long one again and again. */
let bracketDepths: { label: string; depths: Int32Array } = { label: '', depths: new Int32Array(1) };
function depthBefore(label: string, at: number): number {
  if (bracketDepths.label !== label) {
    const depths = new Int32Array(label.length + 1);
    let depth = 0;
    for (let i = 0; i < label.length; i++) { // bounded: the label's own characters
      depths[i] = depth;
      if (label[i] === '(' || label[i] === '[') depth++;
      else if (label[i] === ')' || label[i] === ']') depth--;
    }
    depths[label.length] = depth;
    bracketDepths = { label, depths };
  }
  return bracketDepths.depths[Math.max(0, Math.min(at, label.length))];
}

/** A ligand in brackets with its donor atom last: a group and O or S, three groups and P, N or As, and CN and a group (metalLigand). */
const DONOR_LAST = /^\((?:((?:Me|Et|n-?Pr|i-?Pr|n-?Bu|i-?Bu|t-?Bu|Ph|Cy|Bn|Ac|Bz|Piv|Tf|Ts|Ms))([OS])|(Me|Et|n-?Pr|i-?Pr|n-?Bu|i-?Bu|t-?Bu|Ph|Cy|Bn)3(P|N|As))\)$/;
/** The same written donor first, where S or N and the i or n of the group would be read as silicon, tin or nickel: (SiPr), (NiPr3). */
const DONOR_FIRST = /^\((?:(S)([in](?:Pr|Bu))|(N)([in](?:Pr|Bu))3)\)$/;
/** Isocyanides written so whose name the other way round, tBuNC and CyNC, the label reader knows. */
const ISOCYANIDE_N_LAST = /^\(CN(t-?Bu|Cy|Me|Et|i-?Pr|n-?Bu|Ph|Bn|Mes)\)$/;
/** Isocyanides written with the dash of their group, (t-BuNC), which the label reader knows without it. */
const ISOCYANIDE_DASHED = /^\((?:[tn]-Bu|i-Pr)NC\)$/;
/** A group as written at the start of a small molecule's name, and at its end (smallMolecule). */
const GROUP_FIRST = /^(CH3CH2CH2|CH3CH2|MeCH2|C2H5|CH3|H3C|PhCH2|C6H5CH2|C6H5|Me2CH|Me3C|Me(?!s)|Et|(?:[in]-?)?Pr|(?:[inst]-?)?Bu|Ph|Cy|Bn|Ac|Bz|Piv|Mes|(?:[omp]-)?Tol|Ad)(2?)/;
const GROUP_ALONE = /^(?:CH2CH2CH3|CH2CH3|CH3CH2|C2H5|CH3|CH2Ph|CH2C6H5|C6H5|CHMe2|CMe3|Me|Et|(?:[in]-?)?Pr|(?:[inst]-?)?Bu|Ph|Cy|Bn|Ac|Bz|Piv|Mes|(?:[omp]-)?Tol|Ad)$/;
/** Those groups by the names the label reader knows. */
const GROUP_NAMES: Record<string, string | undefined> = Object.assign(Object.create(null) as Record<string, string>, {
  CH3: 'Me', H3C: 'Me', C2H5: 'Et', CH3CH2: 'Et', CH2CH3: 'Et', MeCH2: 'Et', CH3CH2CH2: 'Pr', CH2CH2CH3: 'Pr', C6H5: 'Ph',
  PhCH2: 'Bn', C6H5CH2: 'Bn', CH2Ph: 'Bn', CH2C6H5: 'Bn', Me2CH: 'iPr', CHMe2: 'iPr', Me3C: 'tBu', CMe3: 'tBu',
});
const groupName = (g: string): string => GROUP_NAMES[g] ?? (g.endsWith('Tol') ? g : g.replace('-', ''));
/** The group on an acyl's C=O: Ac, Bz and Piv. */
const ACYL_GROUPS: Record<string, string | undefined> = Object.assign(Object.create(null) as Record<string, string>, { Ac: 'Me', Bz: 'Ph', Piv: 'tBu' });

/** Those written as no group and a function: urea and thiourea, formic acid and formamides, and two by name. */
const SMALL_MOLECULES: Record<string, string | undefined> = Object.assign(Object.create(null) as Record<string, string>, {
  acetone: 'O=C(Me)2', pyridine: 'py', urea: 'O=C(NH2)2', thiourea: 'S=C(NH2)2', H2NCONH2: 'O=C(NH2)2', H2NCSNH2: 'S=C(NH2)2',
  HCO2H: 'O=CH(OH)', HCOOH: 'O=CH(OH)', HCO2Me: 'O=CH(OMe)', HCO2Et: 'O=CH(OEt)', HCONH2: 'O=CH(NH2)', HCONMe2: 'DMF', Me2NCHO: 'DMF', AcNMe2: 'O=C(N(Me)2)Me', Me2NAc: 'O=C(N(Me)2)Me',
});
/** The same small molecules with a group in brackets of its own, ((CH3)2CO) and ((H2N)2CO), without them. */
const bracketsInside = (label: string): string => (label.includes('((') || label.includes('S=O)') ? label
  .replace(/\(((?:Me|Et|Ph|Bn|(?:[inst]-?)?(?:Pr|Bu))2S)=O\)/g, '($1O)').replace(/\(\((?:(CH3)|C2H5|CH3CH2)\)2S(?:=O|O)\)/g, (_g, methyl: string | undefined) => (methyl ? '(Me2SO)' : '(Et2SO)'))
  .replace(/\(\((?:CH3|Me)\)2(CO|NH|O|SO?|CHOH)\)/g, '(Me2$1)').replace(/\(\((?:(CH3)|C2H5|CH3CH2)\)3N\)/g, (_g, methyl: string | undefined) => (methyl ? '(NMe3)' : '(NEt3)')).replace(/\(\((?:CH3|Me)\)3COH\)/g, '(tBuOH)').replace(/\(\((?:C2H5|CH3CH2|Et)\)2(CO|NH|O|S)\)/g, '(Et2$1)')
  .replace(/\(\((?:H2N|NH2)\)2CO\)/g, '(urea)').replace(/\(\((?:H2N|NH2)\)2CS\)/g, '(thiourea)') : label);

/**
 * A small neutral molecule in brackets on a metal written as it is on its own, with its donor atom first as the label reader
 * reads a ligand: MeOH as HO(Me), PhNH2 as NH2(Ph), Me2CO and OCMe2 as O=C(Me)2, EtOAc as O=C(OEt)Me, MeNO2 as O=N(=O)Me,
 * Ph2POH as P(OH)(Ph)2, and an isocyanide, CNMe, as MeNC. Read from its first letter each would be a chain on the metal,
 * the CH2OH of a hydroxymethyl. Null for anything else, a charged ligand (OMe, MeO, O2CMe) among them.
 */
function smallMolecule(name: string): string | null {
  const known = SMALL_MOLECULES[name], isAcyl = (g: string | null): boolean => g !== null && ACYL_GROUPS[g] !== undefined;
  if (known) return known;
  // (written donor first, or its other end first: CNMe, OCMe2, PPh2OH)
  if (name === 'CNXyl' || name === 'XylNC') return 'XylNC';
  // (a carboxylate written from a group that is no hydrocarbon's, CF3CO2, or from none, HCO2)
  const acid = /^(CF3|CCl3|H|R|Ar)(?:CO2|COO)$/.exec(name);
  if (acid) return acid[1] === 'H' ? 'OCH(=O)' : `OC(=O)${acid[1]}`;
  if (name.startsWith('CN')) return GROUP_ALONE.test(name.slice(2)) && !isAcyl(name.slice(2)) ? `${groupName(name.slice(2))}NC` : null;
  if (name.startsWith('OC') && name.endsWith('2')) return GROUP_ALONE.test(name.slice(2, -1)) ? `O=C(${groupName(name.slice(2, -1))})2` : null;
  if (/^P(?!h|r).+2OH$/.test(name)) return GROUP_ALONE.test(name.slice(1, -3)) ? `P(OH)(${groupName(name.slice(1, -3))})2` : null;
  const m = GROUP_FIRST.exec(name);
  if (!m) return null;
  const acyl = ACYL_GROUPS[m[1]], r = groupName(m[1]), rest = name.slice(m[0].length);
  if (m[2]) {
    if (acyl) return null;
    // (an amine with another group, Me2NPh)
    const third = rest.startsWith('N') && GROUP_ALONE.test(rest.slice(1)) && !isAcyl(rest.slice(1)) ? groupName(rest.slice(1)) : null;
    if (third) return `N(${r})2(${third})`;
    return rest === 'O' ? `O(${r})2` : rest === 'S' ? `S(${r})2` : rest === 'NH' ? `NH(${r})2` : rest === 'CO' ? `O=C(${r})2` : rest === 'POH' ? `P(OH)(${r})2` : null;
  }
  const last = (from: string): string | null => (rest.startsWith(from) && GROUP_ALONE.test(rest.slice(from.length)) ? groupName(rest.slice(from.length)) : null);
  if (acyl) {
    const ester = last('O');
    return rest === 'OH' ? `O=C(OH)${acyl}` : rest === 'Cl' ? `O=C(Cl)${acyl}` : rest === 'NH2' ? `O=C(NH2)${acyl}` : rest && GROUP_ALONE.test(rest) && !isAcyl(rest) ? `O=C(${groupName(rest)})${acyl}` : ester && !isAcyl(ester) ? `O=C(O(${ester}))${acyl}` : null;
  }
  switch (rest) {
    case 'OH': return `HO(${r})`;
    case 'SH': return `HS(${r})`;
    case 'NH2': return `NH2(${r})`;
    case 'NC': return `${r}NC`;
    case 'CN': return r === 'Me' || r === 'Ph' ? null : `N≡C(${r})`;
    case 'CHO': return `O=CH(${r})`;
    case 'COCl': return `O=C(Cl)${r}`;
    case 'NO2': return `O=N(=O)${r}`;
    case 'CO2H': case 'COOH': return `O=C(OH)${r}`;
    case 'CONH2': return `O=C(NH2)${r}`;
    case 'CONMe2': return `O=C(N(Me)2)${r}`;
    case 'CONHMe': return `O=C(NH(Me))${r}`;
    case 'NMe2': case 'NEt2': return `N(${rest.slice(1, 3)})2(${r})`;
    // (a carboxylate written from its group, MeCO2 or PhCOO: the anion)
    case 'CO2': case 'COO': return r === 'Me' ? 'OAc' : `OC(=O)${r}`;
  }
  const ester = last('CO2') ?? last('COO');
  if (ester) return isAcyl(ester) ? null : `O=C(O(${ester}))${r}`;
  const ketone = last('CO');
  if (ketone) return isAcyl(ketone) ? null : `O=C(${r})${ketone}`;
  const sulfoxide = last('SO');
  if (sulfoxide) return isAcyl(sulfoxide) ? null : `O=S(${r})${sulfoxide}`;
  const sulfide = last('S'), amine = last('NH');
  // (an amide written from its N, MeNHBz)
  if (amine && isAcyl(amine)) return `O=C(NH(${r}))${ACYL_GROUPS[amine]}`;
  if (sulfide || amine) return isAcyl(sulfide) ? null : sulfide ? `S(${r})${sulfide}` : `NH(${r})${amine}`;
  const other = last('O');
  return isAcyl(other) ? `O=C(O(${r}))${ACYL_GROUPS[other!]}` : other ? `O(${r})${other}` : null;
}
/** Nitriles written carbon first, with a dash, or as a chain: (EtCN), (NCt-Bu), (NCCH2CH3). */
const NITRILE = /^\((?:(Et|t-?Bu|i-?Pr|CD3)CN|NC(t-Bu|i-Pr|CH2CH3|C2H5))\)$/;
/**
 * A metal's ligands with a phosphorus in them and brackets or an O, each with its P first: ((MeO)3P) as (P(OMe)3), (PhP(tBu)2) as (P(tBu)2Ph),
 * ((o-Tol)PtBu2) as (P(tBu)2(o-Tol)).
 */
function nestedLigands(label: string): string {
  if (!/P/.test(label) || !/\(\(|\([^()]*(?:O|P\()/.test(label)) return label;
  let out = '', from = 0;
  for (let at = label.indexOf('('); at >= 0; at = label.indexOf('(', at)) { // bounded: each turn moves past a bracket
    const end = closing(label, at);
    if (end < 0) break;
    const name = label.slice(at + 1, end), own = end - at < 45 && /[(O]/.test(name) && /P/.test(name) ? phosphorusLigand(name) : null;
    if (own && own !== name) { out += `${label.slice(from, at)}(${own})`; from = end + 1; }
    at = end + 1;
  }
  return out + label.slice(from);
}
/** A phosphinite or phosphonite in brackets, (MeOPPh2) or (Ph2POMe). */
const isPhosphinite = (g: string): boolean => /O/.test(g) && phosphorusLigand(g.slice(1, -1)) !== null;
/** Diphosphines written in capitals. */
const IN_CAPITALS = /^\((?:DPPM|DPPE|DPPP|DPPB|DPPF)\)$/;

/** The person's own abbreviations: in a complex, (acetone) is what they say it is. */
const OWN_NAMES = new Set<string>();
/** Tells the metal speller of an abbreviation of the person's own, or that it is gone (addNicknames, removeNickname): what was worked out before is read again. */
export function ownName(name: string, is: boolean): void {
  if (is === OWN_NAMES.has(name)) return;
  if (is) OWN_NAMES.add(name); else OWN_NAMES.delete(name);
  spelled.clear();
}

/**
 * One ligand in brackets on a metal, written with its donor atom last or in capitals, as the label reader reads
 * it, with the group in brackets of its own where the letters would spell an element ((iPrS) as (S(iPr)), not silicon): (MeO), (AcO), (PhS), (Et3N), (CNtBu), (OPPh3) and (DPPF) as (OMe), (OAc), (SPh), (NEt3), (tBuNC), (TPPO) and (dppf).
 */
export function metalLigand(g: string): string {
  if (OWN_NAMES.has(g.slice(1, -1))) return g;
  if (IN_CAPITALS.test(g)) return g.toLowerCase();
  if (g === '(OC)') return '(CO)';
  if (g === '(Me2SO)' || g === '(OSMe2)') return '(DMSO)';
  if (g === '(C5H5N)' || g === '(NC5H5)') return '(py)';
  if (g === '(NCH)') return '(HCN)';
  if (g === '(OC4H8)' || g === '(C4H8O)') return '(THF)';
  // (a ketone, aldehyde, amide or phosphine oxide written from its O, no alkoxide: (OCMe2), (OPMe3))
  const oxo = /^\(O(CMe2|CHPh|CHMe|CHNMe2|P(?:Me|Et|Bu|Cy)3)\)$/.exec(g);
  if (oxo) return `(O=${oxo[1]})`;
  // (a phosphine oxide, sulfide or selenide written from its groups: (Me3PO), (Ph3PS), (Me3PSe). (Ph3PO) has a name, below)
  const chalcogenide = /^\((Me|Et|Ph|Cy|(?:[in]-?)?Pr|(?:[int]-?)?Bu)3P(O|Se?|Te)\)$/.exec(g);
  if (chalcogenide && g !== '(Ph3PO)') return `(${chalcogenide[2]}P(${chalcogenide[1].replace('-', '')})3)`;
  const sulfoxide = /^\((?:(Ph|Et|Bn|(?:[in]-?)?Pr|(?:[inst]-?)?Bu)2SO|OS(Ph|Et|Bn)2)\)$/.exec(g);
  if (sulfoxide) return `(O=S(${(sulfoxide[1] ?? sulfoxide[2]).replace('-', '')})2)`;
  // (a phosphinite, (MeOPPh2) or (Ph2POMe): P(OMe)Ph2)
  if (isPhosphinite(g)) return `(${phosphorusLigand(g.slice(1, -1))!})`;
  const thioether = THIOETHER.exec(g.slice(1, -1));
  if (thioether) return `(S(${thioether[1].replace('-', '')})2)`;
  if (g === '(Me2O)') return '(OMe2)';
  // (a phosphine with groups before its P and after it, or a hydrogen last: (MePPh2), (PhPMe2), (Ph2PH), (Me2PPh))
  const mixed = /^\((?:3,5-)?[A-Za-z][A-Za-z\d-]{2,12}\)$/.test(g) && (!/^\(P(?![hr])/.test(g) || /^\(Pt-?Bu/.test(g)) ? phosphine(g.slice(1, -1)) : null;
  if (mixed && !DONOR_LAST.test(g)) return `(${mixed})`;
  const nitrile = NITRILE.exec(g);
  if (nitrile) return `(NC${(nitrile[1] ?? nitrile[2]).replace('-', '').replace(/^(?:CH2CH3|C2H5)$/, 'Et')})`;
  const last = DONOR_LAST.exec(g);
  const first = last ? null : DONOR_FIRST.exec(g);
  const donor = last?.[2] ?? last?.[4] ?? first?.[1] ?? first?.[3], group = (last?.[1] ?? last?.[3] ?? first?.[2] ?? first?.[4])?.replace('-', '');
  if (donor && group) return `(${donor}${/^[SN]$/.test(donor) && /^[in]/.test(group) ? `(${group})` : group}${last?.[3] || first?.[3] ? 3 : ''})`;
  // (an amine written with its groups before its N, (Me2NiPr): its N first, with the group whose letters would
  // spell nickel in brackets of its own, as (SiPr) is written (DONOR_FIRST))
  const amine = /^\((Me|Et|Ph|Cy|Bn|(?:[int]-?)?(?:Pr|Bu))2N([in]-?(?:Pr|Bu))\)$/.exec(g);
  if (amine) return `(N(${amine[2].replace('-', '')})${amine[1].replace('-', '')}2)`;
  // (an acetate written out carbon last, whose O2 would read as a chain O–O)
  if (/^\((?:O2C|OOC|OCO)(?:Me|CH3)\)$/.test(g)) return '(OAc)';
  // (an acetate or trifluoroacetate written out carbon last, whose O2 would read as a chain O–O)
  if (/^\((?:(?:O2C|OOC|OCO)(?:Me|CH3)|(?:Me|CH3)(?:CO2|COO))\)$/.test(g)) return '(OAc)';
  if (/^\((?:(?:O2C|OOC|OCO)CF3|CF3(?:CO2|COO))\)$/.test(g)) return '(TFA)';
  if (g === '(OPPh3)' || g === '(Ph3PO)') return '(TPPO)';
  if (ISOCYANIDE_DASHED.test(g)) return g.replace('-', '');
  const cn = ISOCYANIDE_N_LAST.exec(g);
  if (cn) return `(${cn[1].replace('-', '')}NC)`;
  const own = smallMolecule(g.slice(1, -1));
  return own ? `(${own})` : g;
}

/** Halides, alkyls and hydrides with every bond taken that a donor adds one to (Greenwood and Earnshaw, 2nd ed., chapters 6, 9 and 13): BF3, BH3, B(C6F5)3, SiCl4, SbCl5; the donor after it, or before it. */
const ACID_FIRST = /^(B(?:(?:[HDFI]|Cl|Br|Ph|Me|Et)3|\((?:C6F5|OMe|OH|OPh)\)3)|(?:Si|Ge)(?:F|Cl|Br)4|(?:P|As|Sb)(?:F|Cl)5)(\([A-Za-z\d-]{2,16}\))(2?)$/;
const DONOR_THEN_ACID = /^(\([A-Za-z\d-]{2,16}\)|Et2O|Me2O)(2?)(B(?:(?:[HDFI]|Cl|Br|Ph|Me|Et)3|\((?:C6F5|OMe|OH|OPh)\)3)|(?:Si|Ge)(?:F|Cl|Br)4|(?:P|As|Sb)(?:F|Cl)5)$/;
/**
 * An adduct of one of those in one label with its acid first and its donor joined by the atom with the pair, as a metal's
 * ligand is spelled (metalLigand): (Et2O)BF3 and F3BOEt2 as BF3(OEt2), BH3(Me2S) as BH3(SMe2). Any other label as it is.
 */
export function lewisAdduct(label: string): string {
  const t = /^[HF]3B|^(?:Cl|Br)3B/.test(label) ? label.replace(/^(H|F|Cl|Br)3B(?=\(|N(?:H3|Me3|Et3)$|(?:OEt2|OMe2|SMe2|THF|py|PPh3|PMe3)$)/, 'B$13') : label;
  const m = ACID_FIRST.exec(t);
  if (m) return `${m[1]}${metalLigand(m[2])}${m[3]}`;
  const d = DONOR_THEN_ACID.exec(t);
  return d ? `${d[3]}${metalLigand(d[1].startsWith('(') ? d[1] : `(${d[1]})`)}${d[2]}` : t;
}
/** Whether a label is such an adduct, its donor in brackets or not (BF3OEt2). */
export const isLewisAdduct = (label: string): boolean => label.length < 40 && (ACID_FIRST.test(label) || lewisAdduct(label) !== label ||  /^B(?:[HF]|Cl|Br)3(?:OEt2|OMe2|SMe2|THF|NH3|NMe3|NEt3|py|PPh3|PMe3)$/.test(label));

/**
 * Whether any element a label names is a metal, wherever it is written: the Pt of cis-(PPh3)2Pt2+, where
 * leadingMetal has none. The P of a PtBu and the N of an NiPr or an NiBu spell a metal and are none, as the
 * label reader reads them, so they are left out: cis-PtBu3 is a phosphine.
 */
export const holdsMetal = (label: string): boolean =>
  ((label.replace(/Pt-?Bu|Os-?Bu|N(?:i-?Pr|i-?Bu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && isMetal(elementNumber(s) ?? 0)));

/**
 * Does label text stand for a metal (with or without its ligands): Pd, PdCl2, Pd(PPh3)4, LnPd,
 * [M], M, MLn? The first element written decides, after any L or Ln before it (Lₙ, L_n and L₂ too); letters that run
 * on past a symbol make a word, not that element (Ala, Alloc are not aluminum).
 */
export function isMetalLabel(label: string): boolean {
  const t = metalFormula(label.trim()).replace(/^\(RhCl\(COD\)\)2$/, 'RhCl(COD)');
  if (startsAsGroup(t)) return false;
  const m = LEADING_SYMBOL.exec(t);
  const sym = m?.[1];
  if (!sym) return false;
  // a generic metal M, MLn, [M], with its ligands (MCl2, MX2, MH, MO, MCp2); not the M of a group
  // that starts with one (MOM and MEM, caught above, MPM, MTM, MMTr, MMT, MTPA, MDP, MACHO, MTBE,
  // MIDA, MVK, MAO, MBn, MTHP)
  if (sym === 'M') return !/^M(?:PM|TM|MT|TPA|DP|ACHO|TBE|IDA|VK|AO|Bn|THP)/.test(t.slice(m!.index + m![0].length - 1));
  return leadingMetal(t) !== null;
}

/** An amine or a phosphine spelled with its groups before its donor atom, Me2NiPr or Ph2PtBu: a name read only whole. */
const groupsFirst = (text: string): boolean => AMINE_FIRST.test(text) || (/^(?:Me|Et|Ph|Cy|Bn|(?:[int]-?)?(?:Pr|Bu))\d?P/.test(text) && isPhosphine(text));

export function boxedLabel(label: string): string | null {
  const t = label.trim();
  if (!t.includes('[') || !t.includes(']') || /\[\d+[A-Z]/.test(t) || startsAsGroup(t)) return null;
  // (an element list, any one of which the atom may be, is no bracketed formula)
  const list = /^\[([^[\]]*)\]$/.exec(t);
  if (list && list[1].split(',').every((x) => elementNumber(x.trim()) !== undefined)) return null;
  // (brackets round the whole label with a charge typed after them, [BF4]− or [(PPh3)2Pd]2+: the charge is the
  // complex's. Without one, [Co(NH3)6] or [Fe(CO)4], the brackets are the complex's own and it is read as before)
  // (a charge of 0 or of ten and more is no charge: [Fe(CN)6]10− says nothing the reading can use)
  const whole = /^\[([^[\]]+)\]([1-9]?[+\-−])$/.exec(t);
  // (one symbol or one abbreviation in brackets, [Pr]³⁺, [Ar]⁺ or [Pd], is that element's ion or that group's,
  // as it is read with its brackets: the brackets stay. So does an amine or a phosphine spelled with its
  // groups first, [Me2NiPr]2+, whose name is read only whole)
  // (a phosphine's name, [PtBu2Me]+, is read whole wherever it stands: without its brackets its letters would
  // start with a metal's symbol, and the readers would not agree on it)
  if (whole && (/^[A-Za-z][a-z]?$/.test(whole[1]) || groupsFirst(whole[1]) || isPhosphine(whole[1]))) return null;
  // (a count of atoms at the end of the formula and a charge of more than one would run into each other,
  // [Sn9]4− as Sn94−: a space keeps them apart, as the charge is written after a formula (chargeText))
  if (whole) return /\d$/.test(whole[1]) && /^\d/.test(whole[2]) ? `${whole[1]} ${whole[2]}` : whole[1] + whole[2];
  if (/^\[[^[\]]+\]$/.test(t)) return null;
  // (a count after the brackets and more of the formula after it, [NH4]2SO4: they stand for round ones, as in
  // (NH4)2SO4. Brackets with anything else after them, H[AuCl4]Cl or [Ph3P]Br, are a salt's own and are read as
  // before; and a count with nothing after it, [NO]2, is a concentration's brackets or a count of drawn atoms)
  // bounded: one pass over the label's characters
  // (only of a cation with no metal in it: [Cu(NH3)4]2SO4 would be read as two coppers bonded to the sulfur,
  // which is no reading of the salt. [Me2NiPr]2+ is the amine, and keeps its brackets too)
  const salt = /^\[([^[\]]+)\]\d+(?=[A-Za-z(])/.exec(t);
  // (nor of a salt whose anion holds the metal, [NH4]2PtCl6: round brackets there would bond the ammoniums to it)
  if (!salt || holdsMetal(salt[1]) || holdsMetal(t.slice(salt[0].length)) || groupsFirst(salt[1])) return null;
  return t.replace(/\[/g, '(').replace(/\]/g, ')');
}

/** The complex a whole label in brackets is, the PdCl2 of (PdCl2) or the Cu(NH3)4 of [Cu(NH3)4]; null for any other label ((PtBu3) is a phosphine). */
export function bracketedComplex(label: string): string | null {
  // redos-ok: each character has one branch, and a label is short
  const t = label.trim(), m = /^(?:\(.*\)|\[.*\])$/.test(t) ? /^([A-Z][a-z]?)(?![a-z])(?:[^()[\]]|\((?:[^()[\]]|\([^()[\]]*\))*\))+$/.exec(t.slice(1, -1)) : null;
  return m && isMetal(elementNumber(m[1]) ?? 0) && !GROUP_LIKE.has(m[1]) && !startsAsGroup(label) ? m[0] : null;
}

/** A platinum hydride with a butyl and its other ligands in brackets, HPtBu(PMe3)2 or HPtBu(CO)(PPh3): no phosphine, which holds no whole phosphine or CO. */
export const PLATINUM_HYDRIDE = /^H\d?Pt-?Bu\((?:P[A-Z(]|CO\)|CN|NC|dpp|dcpe|dmpe|cod|COD|bpy|bipy|phen|C2H4\)|AsPh3|SMe2|(?:[A-Za-z]{1,8})?[Pp]hos\)|BINAP|SEGPHOS|nbd|NBD|tmeda|TMEDA|NH[23]|NMe3|NEt3|NCMe|MeCN|py\)|THF|thf|dtbpy|S?IMes|S?IPr)/;

/**
 * [NiBu2Me]− or [NiPr2Cl]−, with brackets or none: nickel's ion with three groups, as [NiMe2Cl]− is, and [NiBu3]−, [NiBu2OMe]− and [NiBu2(PPh3)]−. An
 * amine with three has no − to take; nor has a chloroamine a + without a hydrogen more, so [NiPr2Cl]+ is nickel's too (NiPr2Cl2+ is not: its 2 may be of either).
 */
export const NICKELATE = /^(?:\[(?=.*\]))?N(?:iPr|iBu)(?:(?:3|2(?:Me|Et|Ph|Bn|Cy|Cl|Br|I|\((?:Me|Et|Ph|Bn|Cy)\)|O(?:Me|Et|Ph)|\((?:OMe|OEt|OPh|P(?:Me|Et|Ph|Cy)3)\)))\]?[-−⁻]|2(?:Cl|Br|I)\]?[+⁺])$/;

/** A label with its charge typed at its end, where that is what makes it such an ion of nickel ([NiBu2Me] given its − by the Charge tool: its text alone would be an amine's); else null. */
export const nickelBeside = (a: { label?: string | null; charge?: number; group?: string }): string | null => {
  const text = a.label && !a.group && !OWN_NAMES.has(a.label.trim()) && Math.abs(a.charge ?? 0) === 1 ? `${a.label.trim()}${a.charge === 1 ? '+' : '−'}` : null;
  return text && NICKELATE.test(text) ? text : null;
};

/**
 * Labels whose first letters read like a metal but are a group's: P with tert-butyls (PtBu2, not
 * Pt), N with isopropyls or isobutyls (NiPr2, diisopropylamino, not Ni), and MOM or MEM ethers;
 * also with the P or N group in brackets of its own ([NiPr2], (PtBu3), [PtBu3+]), as the label
 * reader reads them (tokenize), unless a metal is written after it: (PtBu3)2Pd is palladium's
 * label, its ligands first.
 */
export function startsAsGroup(label: string): boolean {
  const t = label.trim();
  if (NICKELATE.test(t)) return false;
  if (/^(?:PtBu|Os-?Bu|N(?:iPr|iBu)|MOM|MEM)/.test(t) || (/^H\d?Pt-?Bu\d?(?![a-z])/.test(t) && !PLATINUM_HYDRIDE.test(t))) return true;
  const own = /^[[(]/.test(t) ? BRACKETED_GROUP.exec(t.slice(1)) : null;
  // (the P or N of another such group after it, (NiPr2)2PtBu, is no metal either)
  return !!own && !(t.slice(1 + own[0].length).replace(/Pt-?Bu|N(?:iPr|iBu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? [])
    .some((s) => !GROUP_LIKE.has(s) && isMetal(elementNumber(s) ?? 0));
}

/**
 * NiPr2, NiBu2, NiPr2Et, PtBu3 or PtBu2Me alone in its brackets, from after the opening one, with a charge or none:
 * the amine or phosphine. With more in the brackets, [NiBu2(PPh3)2], it is the metal, and so PtBu2Me is in
 * square ones of its own, [PtBu2Me]+. With its hydrogen too, (HPtBu3)+ or (HPtBu2); (HPtBu) is a platinum's.
 */
export const BRACKETED_GROUP = /^(?:(?:N(?:iPr|iBu)(?:2?|2(?:Me|Et|Ph|Bn|Cy|H)|2\((?:Me|Et|Ph|Bn|Cy)\))|Pt-?Bu\d?|HPt-?Bu[23])[+\-−]*[)\]]|(?:(?:Pt-?Bu|N(?:iPr|iBu))2(?:Mes?|Et|Tol|(?:[ni]-?)?Pr|(?:[nits]-?)?Bu|Ph|Bn|Cy|CF3|Cl|H|\((?:Mes?|Et|Tol|(?:[ni]-?)?Pr|(?:[nits]-?)?Bu|Ph|Bn|Cy|CF3|Cl|H)\))|Pt-?Bu(?:Mes?|Et|Ph|Cy|Bn|Tol|H|\((?:Mes?|Et|Ph|Cy|Bn|Tol)\))2)\))/;

/** Whether a label is such an amine or phosphine with three groups on its N or P, PtBu2(Me), PtBuMe2 or NiPr2Et: neutral, with a lone pair. */
export const tertiaryGroup = (label: string): boolean => /^(?:Pt-?Bu|N(?:iPr|iBu))(?:2[A-Z(]|[A-Z(])/.test(label) && BRACKETED_GROUP.exec(label + ')')?.[0].length === label.length + 1;

/** Which of a label's atoms, by their elements, is the one metal after its cyclopentadienyl, the tin of CpSn: a + beside the label is its, as in CpSn+, not a ring carbon's. -1 for any other label. */
export const metalAfterRing = (label: string, zs: number[], group = false): number => (/^(?:Cp|C5H5|C5Me5|Ind(?![a-z]))/.test(label) && leadingMetal(label) === null && zs.filter(isMetal).length === 1 && (!group || (label.match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => s === SYMBOLS[zs.find(isMetal)!])) ? zs.findIndex(isMetal) : -1);

/**
 * The metal written first in a label (past "[", "L" or "Ln"), as its atomic number, or null: a
 * group-like symbol (Am, Pr, Ac) or a non-metal first, or a group that only starts like a metal.
 */
export function leadingMetal(label: string): number | null {
  const t = metalFormula(label.trim()).replace(/^\(RhCl\(COD\)\)2$/, 'RhCl(COD)');
  if (startsAsGroup(t)) return null;
  const sym = LEADING_SYMBOL.exec(t)?.[1];
  if (!sym || GROUP_LIKE.has(sym)) return null;
  const z = elementNumber(sym);
  return z !== undefined && isMetal(z) ? z : null;
}

/** The lowest valence an element normally has (adjusted for charge as for hydrogens), if it takes hydrogens. */
export function lowestValence(z: number, charge = 0): number | undefined {
  return VALENCES[z] ? implicitHydrogens(z, 0, charge) : undefined;
}

/**
 * How much of an atom's bonding to metals counts toward its valence: what is left up to its next
 * normal valence after its other bonds (`own`) and radical electrons; the rest of the metal bonds
 * are lone pairs it gives. PPh₃ (own 3) has none left, so stays P; a phosphonate's P(=O)(OEt)₂
 * (own 4) has one up to P(V), as does a sulfonyl's S(=O)₂R (own 5) up to S(VI), so neither
 * gains a hydrogen. Undefined for elements without normal valences.
 */
export function metalBondRoom(z: number, own: number, charge = 0, radical = 0): number | undefined {
  return VALENCES[z] ? implicitHydrogens(z, own, charge, radical) : undefined;
}

/**
 * An anion with a lone pair (C⁻, N⁻, O⁻, P⁻, S⁻…) on one single bond to a metal and bonded to a
 * saturated onium (see `saturatedOnium`) gives the metal that lone pair: an ylide's carbanion,
 * Pd–CH₂⁻–P⁺Me₃, or an iminophosphorane's N⁻, is an L donor like PR₃ (Miessler, Fischer and Tarr,
 * Inorganic Chemistry, 5th ed., section 13.3.1, Table 13.1), so the bond to the metal takes none of
 * its valence and it keeps its hydrogens (CH₂, not CH). An onium with a multiple bond (the N⁺ of an
 * azide, M–N⁻–N⁺≡N, or of a nitro group) is one resonance form of a covalent X ligand instead.
 * Shared by Doc.valenceSum, the CML writer and the template icons, so they count hydrogens alike.
 */
export function givesPairToMetal(z: number, charge: number, metalOrders: number[], nextToOnium: boolean): boolean {
  return charge === -1 && PAIR_ANIONS.has(z) && metalOrders.length === 1 && metalOrders[0] === 1 && nextToOnium;
}
const PAIR_ANIONS: ReadonlySet<number> = new Set([6, 7, 8, 15, 16, 33, 34]);

/** A saturated onium: N, P or As with four single bonds drawn, or S or Se with three, a + charge, and none to a metal (bonds that count: not dative, ionic or partial). */
export function saturatedOnium(z: number, charge: number, orders: number[], toMetal: boolean): boolean {
  return charge === 1 && !toMetal && orders.length === (z === 16 || z === 34 ? 3 : [7, 15, 33].includes(z) ? 4 : -1) && orders.every((o) => o === 1);
}

/** O, S, Se and Te: in an aromatic ring with no charge they give the ring a lone pair (furan, thiophene), so take no hydrogen. */
export const AROMATIC_CHALCOGENS: ReadonlySet<number> = new Set([8, 16, 34, 52]);

/**
 * Which atom of a group takes a charge given to the whole group, a + the one that is an onium's (oniumSite), a negative one as here (a label's charge, kept
 * apart from its text: CO2 −, SO3 −). The head atom, unless its bonds already fill its valence:
 * then the group's first uncharged O, S or N that carries a hydrogen, which the charge replaces
 * (CO2 − is the carboxylate's O⁻, not C⁻; SO3 − the sulfonate's), an acid's before an alcohol's or a
 * phenol's: the CO2 of CH(OH)CO2 (acidSite; `bonds` are the group's own). `used` is each atom's bond
 * total, the head's including its bonds outside the group, without the hydrogens the label writes on it
 * (`hCount`), which count for the head: the CH2 of CH2CO2 is full. `hasH` says whether an atom carries a
 * hydrogen (by default a written or an implicit one). -1 when the atoms carry the charge already. Shared by the molfile writer and Expand Label (review
 * F398), so a label reads and expands the same way.
 */
export function negativeChargeSite(atoms: readonly { z: number; charge?: number; hCount?: number }[], used: readonly number[], head: number, q: number,
  hasH: ((i: number) => boolean) | undefined, bonds: readonly GroupBond[]): number {
  hasH ??= (i) => (atoms[i].hCount ?? implicitHydrogens(atoms[i].z, Math.ceil(used[i] - 1e-6), 0)) > 0;
  if (q === 1) return oniumSite(atoms, used, head);
  if (q >= 0 || atoms.length < 2) return head;
  // (a phosphate's two, already on its oxygens: atomLabelGraph. Not two nitro groups', whose charges cancel)
  const signed = (sign: number): number => atoms.filter((x) => Math.sign(x.charge ?? 0) === sign).length;
  if (q === -2 && signed(-1) - signed(1) === 2) return -1;
  const ate = q === -1 ? ateAtom(atoms, used) : -1;
  if (ate >= 0) return ate;
  // (a hydroxide complex, Zn(OH)4 2− or Sn(OH)6 2−: on its metal, as Al(OH)4 − has it, not on one of its oxygens)
  const beside: { to: number; order: number }[][] = atoms.map(() => []);
  for (const b of bonds) { beside[b.a]?.push({ to: b.b, order: b.order }); beside[b.b]?.push({ to: b.a, order: b.order }); }
  const near = (i: number, order?: number): number[] => (beside[i] ?? []).filter((x) => order === undefined || x.order === order).map((x) => x.to);
  // (without the * that Expand Label hangs the label from)
  const metal = isMetal(atoms[head].z), on = near(head).filter((i) => atoms[i].z), chalcogen = (i: number) => [8, 16, 34].includes(atoms[i].z);
  if (metal && on.length > 2 && on.length === atoms.filter((x) => x.z).length - 1 && on.every((i) => atoms[i].z === 8 && !atoms[i].charge && hasH(i))) return head;
  // (a metal's alkylsulfonate or carboxylate, Cu(CH2)3SO3 −: on the acid's oxygen, or a dithio one's sulfur, not on the metal)
  if (metal && q === -1 && on.length === 1) {
    const acid = atoms.findIndex((x, i) => chalcogen(i) && !x.charge && hasH(i) && near(i).some((k) => k !== head && !on.includes(k) && near(k, 2).some(chalcogen)));
    if (acid >= 0) return acid;
  }
  // (a phosphine with an acid on one of its groups, PPh2C6H4SO3 −: the acid's oxygen, not the phosphorus on its metal)
  if (q === -1 && [15, 33].includes(atoms[head].z) && on.length === 3) {
    const acid = acidSite(atoms, bonds, atoms.flatMap((x, i) => (chalcogen(i) && !x.charge && hasH!(i) && near(i).some((k) => near(k, 2).some(chalcogen)) ? [i] : [])));
    if (acid >= 0) return acid;
  }
  const u = Math.ceil(used[head] - 1e-6) + (atoms[head].hCount ?? 0);
  const most = maxValence(atoms[head].z, q);
  // (only when the charge would break that atom's valence: B of B(OH)3 − takes it with its four bonds)
  // (nor S or Se with an oxo and an OH, a sulfinic acid's: its O takes the charge)
  // (nor one with two single bonds, a disulfide's: the last S of CH3–S2 −, the acid O of SCH2CO2 −)
  // (a label on its own whose first carbon has room for the charge and whose acid has not lost its proton, CH2CO2 −: the acid's)
  const own = bonds.reduce((t, b) => t + (b.a === head || b.b === head ? b.order : 0), 0);
  // (an abbreviation's carbon first, MeCHCO2 −, too, and a halogen, ClCHCO2 −)
  if (q === -1 && [6, 9, 17, 35, 53].includes(atoms[head].z) && atoms[head].hCount !== 0 && used[head] <= own + 1e-6) {
    // (a dithio or thio acid's S as well, CH2CS2 − and CH2COS −, and a sulfinic acid's, CH2SO2H −)
    const oh = acidSite(atoms, bonds, atoms.flatMap((x, i) => (i !== head && chalcogen(i) && !x.charge && hasH(i)
      && (near(i).some((k) => near(k, 2).some((o) => o !== i && chalcogen(o))) || (x.z !== 8 && near(i, 2).filter((o) => atoms[o].z === 8).length === 2)) ? [i] : [])));
    if (oh >= 0) return oh;
    // (a phenolate, an alkoxide or a thiolate with its halogen written first, ClC6H4O − or BrCH2CH2S −)
    const alkoxide = [17, 35, 53].includes(atoms[head].z) && own === 1 ? acidSite(atoms, bonds, atoms.flatMap((x, i) => (chalcogen(i) && !x.charge && hasH(i) ? [i] : []))) : -1;
    if (alkoxide >= 0) return alkoxide;
  }
  // (a carbanion with its hydrogens written, MeO2CCHCO2Me − and MeCOCHCO2Et −: on the one carbon a bond short of its four, not on the
  // group written first, which has all its bonds. Not where an O, N, P or S has a hydrogen, HOC(=O)CH2 − or MeOCHCO2H −: any of those is the
  // stronger acid, and which bond the text left out isn't told)
  const lacks = (i: number): boolean => atoms[i].z === 6 && !atoms[i].charge && atoms[i].hCount !== undefined && Math.ceil(used[i] - 1e-6) + atoms[i].hCount! === 3;
  // (an amide's N–H beside it, MeO2CCHCONH2 −, is the weaker acid of the two; and with a bond on a carbon written first, R–CH2CHCN −, too)
  const amide = (i: number): boolean => atoms[i].z === 7 && near(i).some((k) => atoms[k].z === 6 && near(k, 2).some((o) => atoms[o].z === 8));
  // (where the one written first is a bond short as well: the one beside a C=O, C≡N, NO2 or SO2, the CH of CH2CHCN −)
  const stable = (i: number): boolean => near(i).some((k) => [...near(k, 2), ...near(k, 3)].some((o) => [7, 8].includes(atoms[o].z)));
  if (q === -1 && !metal && (used[head] <= own + 1e-6 || atoms[head].z === 6) && !atoms.some((x, i) => [7, 8, 15, 16, 34].includes(x.z) && !x.charge && hasH!(i) && (i === head || !amide(i)))) {
    const short = atoms.flatMap((_, i) => (i !== head && lacks(i) ? [i] : []));
    if (short.length === 1 && (!lacks(head) || (stable(short[0]) && !stable(head)))) return short[0];
  }
  const oxoS = (atoms[head].z === 16 || atoms[head].z === 34) && (u === 4 || ((u === 2 || (u === 3 && atoms[head].hCount === 1 && used[head] > own + 1e-6)) && q === -1));
  if ((atoms[head].hCount === undefined && implicitHydrogens(atoms[head].z, u, 0) > 0) || most === undefined || (u <= most && !oxoS)) return head;
  // (an O or S before an N: the acid of CH(NH2)CO2H, not its amine)
  // (an acid read from the O of its own OH, HOCH2CO2H, counts with the others: not its alcohol)
  const acidHead = q === -1 && used[head] <= own + 1e-6 && chalcogen(head) && !atoms[head].charge && hasH(head) && near(head).some((k) => near(k, 2).some((o) => o !== head && chalcogen(o)));
  const open = (z: readonly number[]) => acidSite(atoms, bonds, atoms.flatMap((x, i) => ((i !== head || acidHead) && z.includes(x.z) && !x.charge && hasH(i) ? [i] : [])));
  const acid = open([8, 16, 34]), k = acid >= 0 || u === 2 ? acid : open([7]);
  return k >= 0 ? k : head;
}

/**
 * Which atom of a group takes a + set beside its label: the one N, P, O or S that has one bond more than it makes uncharged, the N of CH2NH3 or
 * CH2CH2NMe3 and the S of CH2SMe2, where the head has no such bond itself; else the head.
 */
export function oniumSite(atoms: readonly { z: number; charge?: number; hCount?: number; aromatic?: boolean }[], used: readonly number[], head: number): number {
  const most: Record<number, number> = { 7: 3, 8: 2, 15: 3, 16: 2, 33: 3, 34: 2 };
  // (a nitro's or an azide's own charges cancel: N3CH2CH2NH3's is the ammonium's)
  const signs = (q: number): number => atoms.filter((x) => Math.sign(x.charge ?? 0) === q).length;
  if (signs(1) !== signs(-1)) return head;
  // (an aromatic ring's O, S or N has two bonds of 1.5 there, no bond too many: the furyl of CH(2-Fur))
  const over = atoms.flatMap((x, i) => (!x.aromatic && !x.charge && Math.ceil(used[i] - 1e-6) + (x.hCount ?? 0) === (most[x.z] ?? -9) + 1 ? [i] : []));
  return over.length === 1 ? over[0] : head;
}

/** A bond of a group's atoms, by their place in its list. */
interface GroupBond { a: number; b: number; order: number }

/**
 * Which of these atoms of a group, each with a hydrogen, is the most acidic, the first of the most
 * acidic kind, or -1 for none: an acid's (on a C, S, P, As, Se, N or B with a double bond to O, S or Se,
 * or on a halogen's or metal's oxo: CO2H, SO3H, PO3H2, CS2H), then a thiol's or selenol's, a phenol's
 * (on an sp² carbon) and an alcohol's (pKa in water about 5 or less, 10, 10 and 16).
 */
export function acidSite(atoms: readonly { z: number; charge?: number }[], bonds: readonly GroupBond[], from: readonly number[]): number {
  if (from.length < 2) return from[0] ?? -1;
  const at = atoms.map((): { to: number; order: number }[] => []);
  for (const { a, b, order } of bonds) { at[a]?.push({ to: b, order }); at[b]?.push({ to: a, order }); }
  const chalcogen = (i: number) => [8, 16, 34].includes(atoms[i].z);
  const rank = (i: number): number => {
    let r = atoms[i].z === 8 ? 3 : 1;
    for (const { to } of at[i]) {
      // (an oxo drawn S⁺–O⁻ is one too)
      if (at[to].some((x) => x.to !== i && chalcogen(x.to) && (x.order === 2 || (atoms[x.to].charge ?? 0) < 0 && (atoms[to].charge ?? 0) > 0))) return 0;
      if (atoms[to].z === 6 && at[to].some((x) => x.order === 1.5 || x.order === 2)) r = Math.min(r, 2);
    }
    return r;
  };
  const ranks = from.map(rank);
  return from[ranks.indexOf(Math.min(...ranks))];
}

/**
 * The atoms of a ligand that take a negative charge of `n` (two or more), one each, or null when there are too few: those
 * a hydrogen, or a bond to the metal in its place, can leave by their bonds in the ligand alone (`bonds`), the most acidic
 * O, S or Se first (acidSite), then N: salen's, BINOL's and oxalate's O, a porphyrin's N. `free`: whether the atom may take one.
 * Shared by the molfile writer and Expand Label.
 */
export function negativeChargeSites(atoms: readonly { z: number; charge?: number }[], bonds: readonly GroupBond[], n: number, free: (i: number) => boolean = () => true): number[] | null {
  const out: number[] = [], now = atoms.map((x) => ({ z: x.z, charge: x.charge }));
  const open = atoms.flatMap((x, i) => (!x.charge && free(i) && (lowestValence(x.z) ?? 0) - Math.ceil(bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0) - 1e-6) >= 1 ? [i] : []));
  while (out.length < n) {
    const left = open.filter((i) => !out.includes(i)), acids = left.filter((i) => [8, 16, 34].includes(atoms[i].z));
    const k = acidSite(now, bonds, acids.length ? acids : left.filter((i) => atoms[i].z === 7));
    if (k < 0) return null;
    now[k].charge = -1;
    out.push(k);
  }
  return out;
}

/** How many bonds an atom has when it takes a − for one more than it has uncharged. */
const ATE_BONDS: Record<number, number | undefined> = { 5: 4, 13: 4, 14: 5, 15: 6, 33: 6 };
/**
 * The boron or aluminum of a group that has four bonds with no charge (BF3 or CH2BH3 on a carbon), the silicon that has five or
 * the phosphorus or arsenic that has six (PhSi(cat)2), so takes the group's −, or -1. `used` is each atom's bond total without its written hydrogens (`hCount`).
 */
export function ateAtom(atoms: readonly { z: number; charge?: number; hCount?: number }[], used: readonly number[]): number {
  return atoms.findIndex((x, i) => !x.charge && Math.ceil(used[i] - 1e-6) + (x.hCount ?? 0) === ATE_BONDS[x.z]);
}

/** The group number of a d-block (or s- or p-block) metal; f-block metals aren't counted. */
export function groupNumber(z: number): number | null {
  const p = tablePosition(z);
  if (!p || p.row > 7) return null;
  return p.col;
}
