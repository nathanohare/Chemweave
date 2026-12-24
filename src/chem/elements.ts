// Element symbols and the default valences used to work out implicit hydrogens.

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
const FIRST_LIGAND = /\((PPh3|Ph3P|PCy3|PMe3|PEt3|PtBu3|Pn-?Bu3|PBu3|Pi-?Pr3|Pt-?Bu2(?:Me|Et|Ph|Cy|H)|Pt-?Bu(?:Me|Et|Ph|Cy|H)2|PPh2Me|PMePh2|PMe2Ph|PPhMe2|PCy2Ph|AsPh3|(?:Cy|Me|Et|Bu|n-?Bu|t-?Bu|i-?Pr)3P|NCMe|MeCN|NCCH3|CH3CN|NCPh|PhCN|salen|salophen|TPP|OEP|Pc|TADDOL|VANOL|BINOL|cat|ox|NCEt|NC(?:t-?Bu|i-?Pr)|NCCD3|(?:Et|t-?Bu|i-?Pr|CD3)CN|P\((?:OMe|OEt|OPh|Oi-?Pr|On-?Bu)\)3|\((?:MeO|EtO|PhO|i-?PrO|n-?BuO)\)3P|CO|OC)\)(\d*)|(?:F|Cl|Br|I)(?![a-z])\d?/g;
/** A metal's label with such ligands first, one to four of them, at least one in brackets. */
const LIGANDS_FIRST = /^((?:\((?:PPh3|Ph3P|PCy3|PMe3|PEt3|PtBu3|Pn-?Bu3|PBu3|Pi-?Pr3|Pt-?Bu2(?:Me|Et|Ph|Cy|H)|Pt-?Bu(?:Me|Et|Ph|Cy|H)2|PPh2Me|PMePh2|PMe2Ph|PPhMe2|PCy2Ph|AsPh3|(?:Cy|Me|Et|Bu|n-?Bu|t-?Bu|i-?Pr)3P|NCMe|MeCN|NCCH3|CH3CN|NCPh|PhCN|salen|salophen|TPP|OEP|Pc|TADDOL|VANOL|BINOL|cat|ox|NCEt|NC(?:t-?Bu|i-?Pr)|NCCD3|(?:Et|t-?Bu|i-?Pr|CD3)CN|P\((?:OMe|OEt|OPh|Oi-?Pr|On-?Bu)\)3|\((?:MeO|EtO|PhO|i-?PrO|n-?BuO)\)3P|CO|OC)\)\d*|(?:F|Cl|Br|I)(?![a-z])\d?){1,4})([A-Z][a-z]?)(.*)$/;

/** A label with a ring ligand ([1]) or a chelate or ring in brackets ([2]), its count ([3]), a transition metal ([4]; not the P of a PtBu2 or N of an NiPr2) and the metal's other ligands ([5]). */
const RING_FIRST = /^(?:(Cp\*?|C5H5|C5Me5|Ind)|\((Cp\*?|C5H5|C5Me5|Ind|cod|COD|nbd|NBD|bpy|bipy|dtbbpy|dtbpy|phen|tpy|terpy|en|dppm|dppe|DPPE|dppp|dppb|dppf|dcpe|dmpe|dme|BINAP|Xantphos|TMEDA|tmeda|acac|NO)\))(\d?)(?!Pt-?Bu|Ni-?(?:Pr|Bu))([A-Z][a-z]?)(?=[A-Z([])(.{1,80})$/;
/** Other ligands that say such a label is left as written: a counterion with no brackets, a ferrocenyl's C5H4, an acyl's C(O). */
const NOT_TURNED = /(?:PF6|BF4|SbF6|BPh4)\)?\d?$|C5H4|C\(=?O\)/;

/** Whether text names a metal among its elements, the Sn of (CO)2SnPh3 or the Na of (CO)2Na. */
const namesMetal = (text: string): boolean => [...text.matchAll(/([A-Z][a-z]?)(?![a-z])/g)].some((m) => !GROUP_LIKE.has(m[1]) && isMetal(elementNumber(m[1]) ?? 0));

/**
 * A formula of one metal after its ligands, in brackets or cyclopentadienyls, with a charge typed as 2 to 4 and a sign or as signs:
 * (PPh3)2Pd2+, (NH3)4Cu2+, Cp2Zr2+, (CO)4Fe2−. The number is the metal's charge, not a count of metals, which a dimer has written
 * first or with a count of its own before the charge; past six ligands, a cyclopentadienyl counted as two, it can be a cluster's,
 * (CO)9Co3+, Cp2(CO)4Fe2+, and so are four carboxylates, which bridge two, (OAc)4Rh2+. An alkali metal's one charge is the reader's
 * own, (THF)4Li+, and L names no ligand.
 */
export function metalAfterLigands(formula: string): { metal: string; ligands: string[]; signs: string } | null {
  const end = /([A-Z][a-z]?)(?:([2-4])([+\-−])|(\+{1,4}|[\-−]{1,4}))$/.exec(formula);
  if (!end || !end.index || GROUP_LIKE.has(end[1]) || /^(?:Li|Na|K|Rb|Cs|Fr)$/.test(end[1]) || !isMetal(elementNumber(end[1]) ?? 0)) return null;
  if (/^\((?:OAc|OPiv|OBz|O2C[^()]*|[^()]*(?:CO2|COO))\)4[A-Z][a-z]?2[+\-−]$/.test(formula)) return null;
  const ligands: string[] = [];
  let at = 0, sites = 0;
  while (at < end.index) { // bounded: each turn moves on by a Cp or a bracket
    const from = at, cp = formula.startsWith('Cp', at);
    if (cp) at += formula[at + 2] === '*' ? 3 : 2;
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
    if (sites > 6) return null;
    ligands.push(formula.slice(from, at));
  }
  // (one metal: not one with another in a ligand; the Pt of PtBu3 and the Ni of NiPr2 are no metals)
  if (ligands.some((l) => (l.replace(/Pt-?Bu|N(?:iPr|iBu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && s !== 'Cp' && isMetal(elementNumber(s) ?? 0)))) return null;
  return { metal: end[1], ligands, signs: end[4] ?? end[3].repeat(Number(end[2])) };
}

/** Equivalent spellings of coordination formulas for the chemistry reader. Keep the drawn text. */
export function metalFormula(label: string): string {
  const t = label.replace(/^RHCL(?=\(COD\))/, 'RhCl');
  if (/^\[Rh(?:Cl\(COD\)|\(COD\)Cl)\]2$/.test(t)) return '(RhCl(COD))2';
  // (a complex in square brackets of its own, [Pd(CNtBu)2Cl2], by what is in them)
  const own = /^\[([A-Z][^[\]]*)\]([+\-−\d]*)$/.exec(t);
  if (own) return `[${metalFormula(own[1])}]${own[2]}`;
  const ion = metalAfterLigands(t);
  // (a half-sandwich or chelate complex, its ring or chelate first: CpMn(CO)3, Cp*Ir(CO)2, (cod)PdCl2)
  const ring = RING_FIRST.exec(t), ringColumn = ring && !GROUP_LIKE.has(ring[4]) ? groupNumber(elementNumber(ring[4]) ?? 0) ?? 0 : 0;
  if (ring && !ion && ringColumn >= 3 && ringColumn <= 12 && !NOT_TURNED.test(ring[5]) && !namesMetal(ring[5])) {
    // (an ethylene is read as a ligand only straight after its metal)
    const alkene = /^(?:\(C2H4\)\d?|(?:\([^()]{1,20}\)\d?){1,3}(?=\(C2H4\)))/.exec(ring[5])?.[0] === undefined ? '' : /\(C2H4\)\d?/.exec(ring[5])![0];
    return metalFormula(`${ring[4]}${alkene}(${ring[1] ?? ring[2]})${ring[3]}${ring[5].replace(alkene, '')}`);
  }
  // (its ligands before the metal, one after another, a halide or two among them: (PPh3)2PdCl2, (CO)5W, (Ph3P)2ClRh, Cl(CO)Rh(PPh3)2)
  const lead = LIGANDS_FIRST.exec(t);
  // (one CO with no count is an acyl group's as often, the (CO)ZrCp2Cl of an acylzirconocene, and a carbonyl's metal is one of groups 3 to 12: never (CO)2Na)
  const metal = elementNumber(lead?.[2] ?? '') ?? 0, column = groupNumber(metal) ?? 0;
  if (lead?.[1].includes('(') && isMetal(metal) && !GROUP_LIKE.has(lead[2]) && lead[1] !== '(CO)' && (!/\((?:CO|OC)\)/.test(lead[1]) || (column >= 3 && column <= 12))) {
    const ligands = lead[1].replace(FIRST_LIGAND, (whole, name: string | undefined, count: string | undefined) => {
      if (!name) return whole;
      // (written without the dash of n-Bu, i-Pr or t-Bu: the same ligand, and Pt-Bu3 would read as platinum)
      // (a phosphite written P last, ((MeO)3P)2PdCl2, too: P(OMe)3)
      const phosphite = /^\((.+)O\)3P$/.exec(name);
      const ligand = (phosphite ? `P(O${phosphite[1]})3` : name.endsWith('3P') ? `P${name.slice(0, -2)}3` : name === 'OC' ? 'CO' : name).replace('-', '');
      return `${metalLigand(`(${ligand})`)}${count ?? ''}`;
    });
    // (the ligands straight after the metal, Pd(PPh3)2Cl2: put after the rest, (PPh3)2NiPr2 would read as an amine)
    // (after a count of its own the digit before the sign is the charge, (PPh3)2Pd22+, as chargeDigitAt reads it: its signs written
    // out; a metal without one is metalAfterLigands')
    const dimer = /^([2-9])([2-4])([+\-−])$/.exec(lead[3]);
    if (dimer) return `${lead[2]}${dimer[1]}${ligands}${dimer[3].repeat(Number(dimer[2]))}`;
    if (ion) return `${lead[2]}${ligands}${ion.signs}`;
    // (a count written on the metal stays on it, (PPh3)2Pd2Cl2 as Pd2(PPh3)2Cl2, not run into the ligands' count)
    const own = /^\d*/.exec(lead[3])![0];
    return `${lead[2]}${own}${ligands}${lead[3].slice(own.length)}`;
  }
  if (ion) return `${ion.metal}${ion.ligands.map((l) => l.replace(/^\(.*\)(?=\d*$)/, metalLigand)).join('')}${ion.signs}`;
  const first = /^([A-Z][a-z]?)/.exec(t)?.[1];
  if (!first || !isMetal(elementNumber(first) ?? 0)) return t;
  return t.replace(/\[P\(Ph\)3\]|\[PPh3\]|\(Ph3P\)/g, '(PPh3)').replace(/\([A-Za-z\d-]{2,9}\)/g, (g, at: number, whole: string) => (ligandOfItsOwn(whole, at, at + g.length) ? metalLigand(g) : g));
}

/**
 * A ligand named in small letters, or a group such as tBu, right after another ligand in brackets, a ligand of its own: the
 * py of Pd(iPrS)2py, the acac of Pd(MeO)2acac. Any word of two letters or more, so one the label reader doesn't know leaves the label unread, not misread.
 */
const SMALL_LETTERS = /^\d?(?:[a-z]{2}|[nist]-?(?:Pr|Bu)|[omp]-[A-Za-z])/;

/** Whether the brackets from `at` to `end` of a metal's label are a ligand of its own, not a part of one's name: the (MeO)2 of Pd(4,4'-(MeO)2bpy)Cl2. */
function ligandOfItsOwn(label: string, at: number, end: number): boolean {
  let depth = 0;
  for (let i = 0; i < at; i++) { if (label[i] === '(' || label[i] === '[') depth++; else if (label[i] === ')' || label[i] === ']') depth--; }
  return depth === 0 && /[A-Za-z\d)\]]/.test(label[at - 1] ?? '') && (!/^\d*[a-z]/.test(label.slice(end, end + 6)) || SMALL_LETTERS.test(label.slice(end, end + 7)));
}

/** A ligand in brackets with its donor atom last: a group and O or S, three groups and P, N or As, and CN and a group (metalLigand). */
const DONOR_LAST = /^\((?:((?:Me|Et|n-?Pr|i-?Pr|n-?Bu|i-?Bu|t-?Bu|Ph|Cy|Bn|Ac|Bz|Piv|Tf|Ts|Ms))([OS])|(Me|Et|n-?Pr|i-?Pr|n-?Bu|i-?Bu|t-?Bu|Ph|Cy|Bn)3(P|N|As))\)$/;
/** The same written donor first, where S or N and the i or n of the group would be read as silicon, tin or nickel: (SiPr), (NiPr3). */
const DONOR_FIRST = /^\((?:(S)([in](?:Pr|Bu))|(N)([in](?:Pr|Bu))3)\)$/;
/** Isocyanides written so whose name the other way round, tBuNC and CyNC, the label reader knows. */
const ISOCYANIDE_N_LAST = /^\(CN(t-?Bu|Cy)\)$/;
/** Nitriles written carbon first, with a dash, or as a chain: (EtCN), (NCt-Bu), (NCCH2CH3). */
const NITRILE = /^\((?:(Et|t-?Bu|i-?Pr|CD3)CN|NC(t-Bu|i-Pr|CH2CH3|C2H5))\)$/;
/** Diphosphines written in capitals. */
const IN_CAPITALS = /^\((?:DPPM|DPPE|DPPP|DPPB|DPPF)\)$/;

/**
 * One ligand in brackets on a metal, written with its donor atom last or in capitals, as the label reader reads
 * it, with the group in brackets of its own where the letters would spell an element ((iPrS) as (S(iPr)), not silicon): (MeO), (AcO), (PhS), (Et3N), (CNtBu), (OPPh3) and (DPPF) as (OMe), (OAc), (SPh), (NEt3), (tBuNC), (TPPO) and (dppf).
 */
function metalLigand(g: string): string {
  if (IN_CAPITALS.test(g)) return g.toLowerCase();
  const nitrile = NITRILE.exec(g);
  if (nitrile) return `(NC${(nitrile[1] ?? nitrile[2]).replace('-', '').replace(/^(?:CH2CH3|C2H5)$/, 'Et')})`;
  const last = DONOR_LAST.exec(g);
  const first = last ? null : DONOR_FIRST.exec(g);
  const donor = last?.[2] ?? last?.[4] ?? first?.[1] ?? first?.[3], group = (last?.[1] ?? last?.[3] ?? first?.[2] ?? first?.[4])?.replace('-', '');
  if (donor && group) return `(${donor}${/^[SN]$/.test(donor) && /^[in]/.test(group) ? `(${group})` : group}${last?.[3] || first?.[3] ? 3 : ''})`;
  // (an acetate or trifluoroacetate written out carbon last, whose O2 would read as a chain O–O)
  if (/^\((?:O2C|OOC|OCO)(?:Me|CH3)\)$/.test(g)) return '(OAc)';
  if (/^\((?:O2C|OOC|OCO)CF3\)$/.test(g)) return '(TFA)';
  if (g === '(OPPh3)' || g === '(Ph3PO)') return '(TPPO)';
  const cn = ISOCYANIDE_N_LAST.exec(g);
  return cn ? `(${cn[1].replace('-', '')}NC)` : g;
}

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

/** The complex a whole label in brackets is, the PdCl2 of (PdCl2) or the Cu(NH3)4 of [Cu(NH3)4]; null for any other label ((PtBu3) is a phosphine). */
export function bracketedComplex(label: string): string | null {
  // redos-ok: each character has one branch, and a label is short
  const t = label.trim(), m = /^(?:\(.*\)|\[.*\])$/.test(t) ? /^([A-Z][a-z]?)(?![a-z])(?:[^()[\]]|\((?:[^()[\]]|\([^()[\]]*\))*\))+$/.exec(t.slice(1, -1)) : null;
  return m && isMetal(elementNumber(m[1]) ?? 0) && !GROUP_LIKE.has(m[1]) && !startsAsGroup(label) ? m[0] : null;
}

/**
 * Labels whose first letters read like a metal but are a group's: P with tert-butyls (PtBu2, not
 * Pt), N with isopropyls or isobutyls (NiPr2, diisopropylamino, not Ni), and MOM or MEM ethers;
 * also with the P or N group in brackets of its own ([NiPr2], (PtBu3), [PtBu3+]), as the label
 * reader reads them (tokenize), unless a metal is written after it: (PtBu3)2Pd is palladium's
 * label, its ligands first.
 */
export function startsAsGroup(label: string): boolean {
  const t = label.trim();
  if (/^(?:PtBu|N(?:iPr|iBu)|MOM|MEM)/.test(t) || /^H\d?Pt-?Bu\d?(?![a-z])/.test(t)) return true;
  const own = /^[[(]/.test(t) ? BRACKETED_GROUP.exec(t.slice(1)) : null;
  // (the P or N of another such group after it, (NiPr2)2PtBu, is no metal either)
  return !!own && !(t.slice(1 + own[0].length).replace(/Pt-?Bu|N(?:iPr|iBu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? [])
    .some((s) => !GROUP_LIKE.has(s) && isMetal(elementNumber(s) ?? 0));
}

/**
 * NiPr2, NiBu2, PtBu3 or PtBu2Me alone in its brackets, from after the opening one, with a charge or none:
 * the amino or phosphine group. With more in the brackets, [NiBu2(PPh3)2], it is the metal, and so it is in
 * square ones of its own, [PtBu2Me]+. With its hydrogen too, (HPtBu3)+ or (HPtBu2); (HPtBu) is a platinum's.
 */
export const BRACKETED_GROUP = /^(?:(?:N(?:iPr|iBu)2?|Pt-?Bu\d?|HPt-?Bu[23])[+\-−]*[)\]]|(?:Pt-?Bu2(?:Me|Et|Ph|Cy|H)|Pt-?Bu(?:Me|Et|Ph|Cy|H)2)\))/;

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
 * Which atom of a group takes a negative charge given to the whole group (a label's charge, kept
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
  if (q >= 0 || atoms.length < 2) return head;
  // (a phosphate's two, already on its oxygens: atomLabelGraph. Not two nitro groups', whose charges cancel)
  const signed = (sign: number): number => atoms.filter((x) => Math.sign(x.charge ?? 0) === sign).length;
  if (q === -2 && signed(-1) - signed(1) === 2) return -1;
  const ate = q === -1 ? ateAtom(atoms, used) : -1;
  if (ate >= 0) return ate;
  const u = Math.ceil(used[head] - 1e-6) + (atoms[head].hCount ?? 0);
  const most = maxValence(atoms[head].z, q);
  // (only when the charge would break that atom's valence: B of B(OH)3 − takes it with its four bonds)
  // (nor S or Se with an oxo and an OH, a sulfinic acid's: its O takes the charge)
  // (nor one with two single bonds, a disulfide's: the last S of CH3–S2 −, the acid O of SCH2CO2 −)
  // (a label on its own whose first carbon has room for the charge and whose acid has not lost its proton, CH2CO2 −: the acid's)
  const own = bonds.reduce((t, b) => t + (b.a === head || b.b === head ? b.order : 0), 0);
  // (an abbreviation's carbon first, MeCHCO2 −, too, and a halogen, ClCHCO2 −)
  if (q === -1 && [6, 9, 17, 35, 53].includes(atoms[head].z) && atoms[head].hCount !== 0 && used[head] <= own + 1e-6) {
    const oh = acidSite(atoms, bonds, atoms.flatMap((x, i) => (i !== head && x.z === 8 && !x.charge && hasH(i) && bonds.some((b) => (b.a === i || b.b === i) && bonds.some((c) => c !== b && c.order === 2
      && [c.a, c.b].includes(b.a === i ? b.b : b.a) && atoms[[c.a, c.b].find((y) => y !== (b.a === i ? b.b : b.a))!].z === 8)) ? [i] : [])));
    if (oh >= 0) return oh;
  }
  const oxoS = (atoms[head].z === 16 || atoms[head].z === 34) && (u === 4 || (u === 2 && q === -1));
  if ((atoms[head].hCount === undefined && implicitHydrogens(atoms[head].z, u, 0) > 0) || most === undefined || (u <= most && !oxoS)) return head;
  // (an O or S before an N: the acid of CH(NH2)CO2H, not its amine)
  const open = (z: readonly number[]) => acidSite(atoms, bonds, atoms.flatMap((x, i) => (i !== head && z.includes(x.z) && !x.charge && hasH(i) ? [i] : [])));
  const acid = open([8, 16, 34]), k = acid >= 0 || u === 2 ? acid : open([7]);
  return k >= 0 ? k : head;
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

/**
 * The boron or aluminum of a group that has four bonds with no charge (BF3 or CH2BH3 on a carbon), so
 * takes the group's −, or -1. `used` is each atom's bond total without its written hydrogens (`hCount`).
 */
export function ateAtom(atoms: readonly { z: number; charge?: number; hCount?: number }[], used: readonly number[]): number {
  return atoms.findIndex((x, i) => (x.z === 5 || x.z === 13) && !x.charge && Math.ceil(used[i] - 1e-6) + (x.hCount ?? 0) === 4);
}

/** The group number of a d-block (or s- or p-block) metal; f-block metals aren't counted. */
export function groupNumber(z: number): number | null {
  const p = tablePosition(z);
  if (!p || p.row > 7) return null;
  return p.col;
}
