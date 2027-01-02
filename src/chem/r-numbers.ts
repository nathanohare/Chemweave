// Numbered R groups (R1, R12, CO2R1, N(R1)R2) written with the number raised: R¹, R¹², CO₂R¹.
// Settings ▸ Drawing turns it on for chemically interpreted text (atom labels and text in formula
// style) and, as a second choice, for ordinary text as it is typed.

import { elementNumber } from './elements';

/** How many groups an atom written before R groups carries besides its bond to the structure (N and P may carry three: an amine or phosphine on a metal, or an onium ion). */
const R_ROOM: Record<string, number> = { C: 3, Si: 3, Ge: 3, Sn: 3, N: 3, P: 3, As: 3, B: 2, Al: 2, Ga: 2, O: 1, S: 1, Se: 1, Te: 1 };

/** How many R groups a neutral molecule of the element carries, for a formula on its own: BR3, AlR3, SiR4, MgR2, TiR4 (IUPAC Red Book 2005, ch. IR-7 and
 *  IR-10, for the parent hydrides and organometallic compounds). Not carbon: CR4 in a caption is a ring atom, "X = N or CR⁴". */
const MOLECULE_ROOM: Record<string, number> = { B: 3, Al: 3, Ga: 3, In: 3, Tl: 3, Si: 4, Ge: 4, Sn: 4, Pb: 4, As: 3, Sb: 3, Bi: 3, Mg: 2, Zn: 2, Cd: 2, Hg: 2, Ti: 4, Zr: 4, Hf: 4 };

/** The groups an atom that isn't an onium's N, P or As takes once the ion's charge gives it one more: an oxonium's or sulfonium's three (OR3+, SR3+), a borate's or aluminate's four (BR4−, AlR4−) (IUPAC Gold Book, "onium ions"; Clayden, Organic Chemistry, 2nd ed., ch. 4, for BH4− and its like). */
const ION_ROOM: Record<string, { sign: 1 | -1; room: number }> = {
  O: { sign: 1, room: 3 }, S: { sign: 1, room: 3 }, Se: { sign: 1, room: 3 }, Te: { sign: 1, room: 3 },
  B: { sign: -1, room: 4 }, Al: { sign: -1, room: 4 }, Ga: { sign: -1, room: 4 },
};

/** After an ion's R groups: a + at the end or before its anion (PhPR3+Br−, OR3+BF4−), not one joining another formula (PhNHR2+HCl). */
const POSITIVE = /^[+⁺](?:$|[^A-Za-z(]|(?:[A-Z][a-z]?|BF4|PF6|SbF6|AsF6|ClO4|BPh4|HSO4|OTf|TfO|NTf2)[-−⁻])/;
/** The same for an anion: a − at the end or before its cation (BR4−Na+), not a hyphen joining the next word (BR4-mediated). */
const NEGATIVE = /^[-−⁻](?:$|[^A-Za-z0-9]|(?:Li|Na|K|Rb|Cs|NH4|N(?:R|Me|Et|Pr|Bu)4)[+⁺])/;
const ALKALI = new Set(['Li', 'Na', 'K', 'Rb', 'Cs']);

/** Text ending in a carbonyl, thiocarbonyl or sulfonyl written as a formula: CO, CS, C(O), C(=O), SO2, SO₂, S(O)2. */
const AFTER_ACYL = /(?:C[OS]|C\(=?[OS]\)|S(?:O[2₂]|\(=?O\)[2₂]))$/;
/** The most characters AFTER_ACYL matches (S(=O)₂): only that much of the text before is tested. */
const ACYL_LONGEST = 6;

/** Groups written as letters before an atom that carries R groups (ArNHR2, PhPR2): each is one group on it. */
// (and the protecting and other groups written as names (labels.ts NICKNAMES): BocNHR2 is Boc, H and R² on N)
const NAMED = ['Piv', 'Pv', 'Boc', 'Cbz', 'Fmoc', 'Troc', 'Alloc', 'Allyl', 'Tos', 'MTPA', 'Ns', 'TMS', 'TES', 'TBS', 'TBDMS', 'TIPS', 'TBDPS', 'PMB', 'MPM', 'MOM', 'MEM', 'SEM', 'THP', 'Tr', 'Trt', 'Mes', 'Tol', 'Np', 'Ad', 'PMP'];
const GROUPS = new Set(['Ar', 'Het', 'Ph', 'Me', 'Et', 'Pr', 'iPr', 'nPr', 'Bu', 'nBu', 'iBu', 'sBu', 'tBu', 'Bn', 'Bz', 'Ac', 'Ts', 'Ms', 'Tf', 'Cy', ...NAMED]);
// (each of NAMED, a name before any shorter one it starts with: Trt before Tr, Allyl before Al)
const GROUP_OR_ATOM = /TBDMS|TBDPS|Alloc|Allyl|Fmoc|MTPA|TIPS|Troc|Boc|Cbz|Tos|TMS|TES|TBS|PMB|MPM|MOM|MEM|SEM|THP|Trt|Mes|Tol|PMP|Piv|Pv|Ns|Np|Tr|Ad|Het|[nist]?(?:Pr|Bu)|[A-Z][a-z]?/g;

/** The group of GROUPS that stands at `at` in a text, the longest (Trt before Tr), or ''. */
function groupAt(text: string, at: number): string {
  for (let n = 5; n > 0; n--) if (GROUPS.has(text.slice(at, at + n)) && !/[a-z]/.test(text[at + n] ?? '')) return text.slice(at, at + n); // bounded: five lengths
  return '';
}

/** The groups written as letters in a formula, for every reader of formulas in text (the digits lowered in captions and the SI, Raise Charge Digits), so one list serves them all. */
export const FORMULA_GROUP_NAMES: readonly string[] = [...GROUPS, 'Cp'];

/**
 * Those of the names a formula pattern needs beside its element symbols: not one that is a symbol too
 * (Pr, Ac, Ar), nor one readable as a run of other units (TBS is T, B and S; TIPS is T, I, P and S), as
 * a long word could then take the matcher a long time, nor an alkyl group with an i, n, s or t in front, which the patterns read themselves.
 */
export function formulaGroupNames(elements: readonly string[]): string[] {
  const units = new Set(elements);
  const out: string[] = [];
  for (const name of [...FORMULA_GROUP_NAMES].sort((a, b) => a.length - b.length)) {
    if (units.has(name) || /^[nist](?:Pr|Bu)$/.test(name)) continue;
    const ends = new Set([0]);
    for (let i = 0; i < name.length; i++) if (ends.has(i)) for (let j = i + 1; j <= name.length; j++) if (units.has(name.slice(i, j))) ends.add(j);
    if (!ends.has(name.length)) { units.add(name); out.push(name); }
  }
  return out;
}

/**
 * Groups whose letters also start the names of viruses, genes and proteins (HAdV5, AdC68, β-TrCP1, PvDBP2, NsP3,
 * HetC2, MOMP1, MEMS2, SEMA3, PMP22): in text they are a formula's only with chemistry after them (BEFORE_CHEMISTRY).
 */
const LIKE_NAMES = new Set(['Ad', 'Tr', 'Pv', 'Ns', 'Het', 'MOM', 'MEM', 'SEM', 'MPM', 'PMP', 'PMB']);

/**
 * What follows such a group in a formula: the end or a bracket (C6H4(OMOM)2, CO2Ad), or, perhaps after
 * its own count (Tr2O, Ad3P), an O, N, C, S, P, B, Si, halogen or metal with what it carries there
 * (`marks`: the characters that stand for the i, n, s and t of an alkyl group, as in AdPtBu2). MEMO1 is a gene.
 */
const beforeChemistry = (marks: string): string => {
  const alkyl = `Me|Et|Pr|Bu|Ph|Cy|Bn|Ar|[${marks}]|\\(`;
  return '(?=(?![A-Za-z0-9])|[23]?(?:'
    + `O(?!1)|N(?:H|3|C[HOF]|Boc|Ac|Ts|${alkyl})|C(?:O(?![013-9])|H(?![013-9])|F[23]|Cl3|N(?![0-9])|C(?![0-9a-z])|6[HF]|${alkyl})`
    + `|S(?:O[23]|C[HOF]|H(?![0-9])|i|n|e|${alkyl})|P(?:F6|H2|O|Cl|tBu|${alkyl})|B(?:F[34]|Cl|Br|r|H|O|${alkyl})|Cl(?!1)|Mg|Zn|Li)`
    + '|[23](?:P|N|S|C|O)(?![A-Za-z0-9]))';
};

/**
 * The units of a formula in text, as a regular expression's alternatives, longest first: the element
 * symbols and the named groups, one source for the captions' reader and the SI's.
 */
export function formulaUnits(elements: readonly string[], marks: string): string {
  const after = beforeChemistry(marks);
  // (and two of such a group on a P or N that has another unit before it, BuPAd2, LiNTr2: not PAd3, a virus)
  const like = [...LIKE_NAMES].join('|');
  return [...elements, ...formulaGroupNames(elements)].sort((a, b) => b.length - a.length)
    .map((n) => (LIKE_NAMES.has(n) ? n + after : n)).join('|') + `|[PN](?:${like})(?=2(?![A-Za-z0-9]))`;
}

const LONGEST_FIRST = [...FORMULA_GROUP_NAMES].sort((a, b) => b.length - a.length);

/** The groups and element symbols of a formula, in order (a group before an element it starts with: Trt, not T), or null when it has anything but those, digits and brackets. */
export function formulaSymbols(text: string): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    if (/[0-9()[\]]/.test(text[i])) { i++; continue; }
    const s = LONGEST_FIRST.find((n) => text.startsWith(n, i)) ?? /^[A-Z][a-z]?/.exec(text.slice(i, i + 2))?.[0];
    if (!s) return null;
    out.push(s);
    i += s.length;
  }
  return out;
}

export const rNumberPrefs = {
  /** Raise R numbers in atom labels and in text in formula style. */
  superscriptR: true,
  /** Raise them in ordinary text too, as each word is finished. */
  plainText: false,
};

/** The bonds an uncharged atom of each element has in its plain compounds (the parent hydrides, IUPAC Red Book 2005, ch. IR-6 and IR-7, and the dialkyl metals; a cuprate's copper with its metal, R2CuLi), for a formula that starts with R groups. */
const PLAIN_BONDS: Record<string, number> = { B: 3, Al: 3, Ga: 3, In: 3, C: 4, Si: 4, Ge: 4, Sn: 4, Pb: 4, N: 3, P: 3, As: 3, Sb: 3, O: 2, S: 2, Se: 2, Te: 2, Mg: 2, Zn: 2, Cd: 2, Hg: 2, Cu: 3 };
/** What takes one bond of that atom after it: hydrogen, a halogen, OH, a lithium, or a group with a name. */
const ONE_BOND = /^(?:OH|OMe|OEt|OTf|OAc|SH|NH2|CN|MgBr|MgCl|MgI|H|D|F|Cl|Br|I|Li|Na|K|X)(?![a-z])/;
/**
 * Whether the number after an R that a formula starts with (`rest` is the next 40 characters) counts R groups: R3SiCl, R2NH, R2C=O, R4N+. It does where that many groups
 * give the atom after them its plain number of bonds and one group wouldn't; R2OH and R2NH2 are R²'s, and anything not read to its end
 * (R2CO2H, R1MgBr) is left as it was.
 */
function countsLeading(n: number, rest: string): boolean {
  const atom = /^(?:[A-Z][a-z]?)/.exec(rest)?.[0] ?? '', el = atom in PLAIN_BONDS ? atom : atom[0], bonds = PLAIN_BONDS[el];
  if (!bonds || n < 2) return false;
  let at = el.length, others = 0;
  while (at < rest.length) { // bounded: each pass takes a group of a text of 40 characters
    const group = ONE_BOND.exec(rest.slice(at, at + 5))?.[0] ?? groupAt(rest, at);
    if (!group) break;
    at += group.length;
    const many = /^[2-4](?!\d)/.exec(rest.slice(at, at + 2))?.[0];
    if (many) at++;
    others += Number(many ?? 1);
  }
  const onium = el === 'N' || el === 'P' || el === 'O' || el === 'S';
  // (a quaternary salt: R4NBr, R4NOH)
  if (n === 4 && bonds === 3 && /^(?:F|Cl|Br|I|X|OH|BF4|PF6|OTf)(?![A-Za-z\d])/.test(rest.slice(el.length))) return true;
  // (an oxide, R3P=O, R3PO, R2SO or R2SO2, is beside the plain bonds; a ketone's or an imine's double bond takes two)
  const double = /^(?:=(?:O|S|NH|NR\d?|CR2|CH2)|O2?)(?![A-Za-z\d])/.exec(rest.slice(at, at + 6))?.[0];
  if (double) { others += el === 'P' || el === 'As' || el === 'S' || el === 'Se' ? 0 : 2; at += double.length; }
  // (an onium's + gives it one place more; its anion may follow)
  if (/^\][+⁺]/.test(rest.slice(at))) at++;
  const charge = onium && /^[+⁺]/.test(rest.slice(at)) ? 1 : 0, after = rest.slice(at + charge);
  const full = bonds + charge, isCount = n + others === full && 1 + others !== full;
  if (!isCount) return false;
  if (after && !(charge && POSITIVE.test(rest.slice(at))) && !/^(?:[\s,.;:)\]/·•→>]|-BH3)/.test(after)) return false;
  // (one of a list with its values, "R2O = OMe", is numbered)
  return !/^\s*=/.test(after);
}

/**
 * The places in `text` of the digits that number an R group: the 1 of R1, OR1, CO2R1, N(R1)R2.
 * Digits after an R that follows an atom able to carry that many R groups count them instead
 * (NR2, PR3, SiR3, CHR2: the number stays a subscript); OR2 is R² (oxygen has room for one).
 * An R at the end of a word that isn't atoms is left alone. In text on its own (`formula`: a caption, a line over an arrow), not a label
 * on a bond, a whole molecule's groups are a count too: BR3, AlR3, SiR4.
 */
export function rNumberDigits(text: string, formula = false): number[] {
  const out: number[] = [];
  // (groups of other numbers with the same rest, "R1O, R2O", are a list of numbered groups)
  let listed: Map<string, string> | undefined;
  const isListed = (n: string, at: number): boolean => {
    if (!listed) {
      listed = new Map();
      for (const x of text.matchAll(/R(\d+)([A-Za-z\d]{0,12})/g)) listed.set(x[2], listed.has(x[2]) && listed.get(x[2]) !== x[1] ? '' : x[1]);
    }
    return listed.get(/^[A-Za-z\d]{0,12}/.exec(text.slice(at, at + 12))![0]) !== n;
  };
  for (const m of text.matchAll(/R(\d+)(?![\d.])/g)) {
    const at = m.index!;
    // the letters just before the R: none (R1, CO2R1, N(R1)2), or the atoms it hangs on (OR1, NR2, CHR2)
    // (walked back by hand: an end-anchored pattern on everything before the R was tried from each
    // character of it, quadratic in a long run of R1R1R1...)
    let from = at;
    while (from > 0 && /[A-Za-z]/.test(text[from - 1])) from--;
    const letters = text.slice(from, at);
    if (!letters && formula && !/[\d)\]]/.test(text[at - 1] ?? '') && countsLeading(Number(m[1]), text.slice(at + 1 + m[1].length, at + 41)) && !isListed(m[1], at + 1 + m[1].length)) continue;
    if (letters) {
      // (a group written before the atom, ArNHR2, PhNHR2, HetNHR2, is a group, not argon: Ar, Het,
      // Ph, Me and the like take one of that atom's places)
      const toks = letters.match(GROUP_OR_ATOM);
      if (!toks || toks.join('') !== letters) continue;
      let lead = 0;
      while (lead < toks.length && GROUPS.has(toks[lead])) lead++;
      // (deuterium and tritium are hydrogens: ND in NDR2 as NH in NHR2)
      const atoms = toks.slice(lead).map((a) => (a === 'D' || a === 'T' ? 'H' : a));
      // (a word, not atoms: left alone; a group alone before R, AcR1 or PhR1, is R¹: the group has
      // no room for R groups to count)
      if (atoms.some((a) => elementNumber(a) === undefined && !GROUPS.has(a))) continue;
      // (groups written after the atom, NMeR2, NHMeR2, HNMeR2, CONMeR2, PPhR3+: each takes one of its
      // places, as an H does; a group anywhere else leaves the word alone; outside review of PR #1205)
      let groupsAfter = 0;
      if (atoms.some((a) => GROUPS.has(a))) {
        let h = atoms.length - 1;
        while (h >= 0 && (atoms[h] === 'H' || GROUPS.has(atoms[h]))) h--;
        if (h < 0 || atoms.slice(0, h).some((a) => GROUPS.has(a))) continue;
        groupsAfter = atoms.slice(h + 1).filter((a) => GROUPS.has(a)).length;
        atoms.splice(h + 1, atoms.length, ...atoms.slice(h + 1).filter((a) => a === 'H'));
      }
      // the atom the R groups hang on, and the hydrogens written on it: those after it (CHR2), or
      // before it when nothing else is (HNR2), not every H in the word (NHCHR2 is CH with R2)
      let k = atoms.length - 1;
      while (k >= 0 && atoms[k] === 'H') k--;
      const heavy = k >= 0 ? atoms[k] : undefined;
      const before = atoms.slice(0, Math.max(0, k));
      const hs = atoms.length - 1 - k + (before.every((a) => a === 'H') ? before.length : 0);
      // (the N of an amide or sulfonamide, written right after its C=O, C=S or SO2 (CONHR2, CSNHR2,
      // C(O)NHR2, SO2NHR2), is bonded to it: room for two groups, not the three of an amine on a
      // metal or an onium; an N or P after a metal or an O (AuPR3, CuNR3, OPR3) keeps its three)
      const amide = heavy === 'N' && AFTER_ACYL.test(text.slice(Math.max(0, from - ACYL_LONGEST), from) + atoms.slice(0, k).join(''));
      const room = heavy === undefined ? 0 : amide ? 2 : R_ROOM[heavy] ?? 0;
      // (groups written just before an N, P or As, with nothing else between: ArNHR2 is Ar, H and
      // R² on N. Their room of three counts an onium's or a metal's fourth bond, which the group
      // takes; the room of C, Si, B and the others leaves one bond out, which the group is: ArSiR3)
      const full = heavy === 'N' || heavy === 'P' || heavy === 'As';
      // (an onium, PhNHR2+ or PhPR3+, has the fourth bond the group took: R2 and R3 count again;
      // not a + joining another formula, PhNHR2+HCl; a salt's anion after it, PhPR3+Br-, is still one)
      const rest = text.slice(at + 1 + m[1].length);
      const prior = text[at - letters.length - 1] ?? '';
      // (the ion's own bracket closed before its charge, [NR4]+, [BR4]−)
      const sign = (prior === '[' && rest[0] === ']') || (prior === '(' && rest[0] === ')') ? rest.slice(1) : rest;
      const positive = POSITIVE.test(sign);
      const alone = before.every((a) => a === 'H');
      // (an oxonium or sulfonium, OR3+ and PhSR2+, and a borate or aluminate, BR4− and HAlR3−, count
      // every group on the atom, less the one it hangs from in CH2SR2+; a salt written with its metal
      // first, LiAlR4 or NaBHR3, too, when that is just the atom's number; not a hyphen joining the
      // next word, BR4-mediated)
      const ion = heavy !== undefined ? ION_ROOM[heavy] : undefined;
      const ionRoom = ion ? ion.room - hs - groupsAfter - lead - (/[\d)\]]/.test(prior) ? 1 : 0) : 0;
      const charged = !!ion && (alone ? (ion.sign > 0 ? positive : NEGATIVE.test(sign))
        : ion.sign < 0 && !/[\d)\]]/.test(prior) && !lead && ALKALI.has(before[0]) && before.slice(1).every((a) => a === 'H') && Number(m[1]) === ionRoom - (before.length - 1));
      // (a word that starts with the atom and is a whole molecule; SR2 and OR2 stay R²)
      const molecule = formula && alone && !lead && heavy !== undefined && heavy in MOLECULE_ROOM
        && (!prior || /[\s,;:/([{]/.test(prior)) && !/^[A-Za-z[]/.test(rest);
      const free = charged ? ionRoom : (molecule ? MOLECULE_ROOM[heavy!] : room) - hs - groupsAfter - (full && alone ? lead : 0) + (full && positive ? 1 : 0);
      // a count of R groups on that atom (NR2, PR3, SiR3, CHR2), not R²
      const n = Number(m[1]);
      if (n >= 2 && n <= free) continue;
    }
    for (let i = 0; i < m[1].length; i++) out.push(at + 1 + i);
  }
  return out;
}
