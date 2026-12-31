// The charge of an ion typed as plain text, its digits run together: SO42- is SO₄²⁻, not S with
// 42 oxygens, and Fe(CN)63- is Fe(CN)₆³⁻ (IUPAC Red Book 2005, IR-4.3: a charge is a superscript,
// the number before the sign, so on one line it follows the last count). The one place that
// decides how a label or a species in text is read. The Raise Charge Digits command (text/charge-digits.ts)
// only changes how text someone selected looks, so it also raises a digit this leaves in the count
// (ReH92−, Sn94−), whose structure can't be read either way.

import { looseChargeAt } from './loose-ligands';
import { maxOf } from '../io/min-max';
import { GROUP_LIKE, elementNumber, isMetal, metalAfterLigands } from './elements';

/** A label or formula whose charge is written in superscript characters at its end, MnO4⁻ or CO3²⁻, with plain ones, each in the same place: MnO4−, CO32−. */
export function plainSigns(text: string): string {
  text = numberFirst(text);
  return /[⁺⁻]$/.test(text) ? text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}[⁺⁻]{1,9}$/, (s) => [...s].map((c) => '0123456789+−'['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'.indexOf(c)]).join('')) : text;
}

/** What a charge may be typed before, as a label at the left of a structure has it, ⁻O2C or ⁺H3N, and a few ions. A minus on the line only before an O, S, O2C or O3S: −OMe may be a bond's line. */
const SIGN_FIRST = /^(?:[⁻\-−](?:O|S|O2C|O3S|O2S|S2C)|⁻(?:O2C(?:Me|Et|Ph|H|CF3)|O3SCF3|O(?:H|Me|Et|Ph|[it]Pr|tBu|R|Ac|T[fs]|Ms|Piv)|S(?:H|Me|Et|Ph|R|CN)|CN|N3|NO[23]|NH2|F|Cl|Br|I|BF4|PF6|ClO4)|[⁺+](?:H[23]?N|(?:Me|Et|Ph|Bn|Bu|nBu|Pr|iPr|Cy|R|CH3)3[NP]|(?:Me|Et|Ph|R)2(?:HN|N|S)|(?:Me|R)(?:H2N|HN)|NHMe2|NH2Me|N(?:H[34]|Me[34]|Et[34]|Bu4|nBu4|R[34])|P(?:Ph|Bu|nBu)[34]))$/;

/** A label with its one-fold charge typed first, ⁻O2C or +H3N, with it last, O2C− and H3N+; null for any other, and for one with a sign at its end too. */
export function signLast(text: string): string | null {
  const m = SIGN_FIRST.exec(text);
  return m && `${text.slice(1)}${text[0] === '⁺' || text[0] === '+' ? '+' : '−'}`;
}

/**
 * A label whose charge is typed another way at its end, in superscript characters, as splitCharge reads it in a text box: in
 * brackets, NH3(+) or SO4(2-), after a caret, Fe^2+ or NH4^+, or with an en dash for the minus, CO2–. Any other label as it is.
 */
export function chargeAsUsual(text: string): string {
  const lead = signLast(text);
  if (lead) return lead;
  // (one metal with its sign first, Fe+2 or Ca+2: its ion, Fe2+)
  const ion = /^\s{0,3}([A-Z][a-z]?)\+([1-8])\s{0,3}$/.exec(text);
  if (ion && isMetal(elementNumber(ion[1]) ?? 0) && !(GROUP_LIKE.has(ion[1]) && ion[2] === '1')) return `${ion[1]}${ion[2] === '1' ? '' : ion[2]}+`;
  // (with its sign first, Fe(+2), too)
  const first = /\(([+\-−–])([2-8])\)\s{0,3}$/.exec(text);
  if (first) text = `${text.slice(0, first.index)}(${first[2]}${first[1]})`;
  // (its number raised and a dash for the sign, PtCl₄²– or O²–; not after a letter otherwise, R²– or Ar²–, whose number says which
  // group it is, nor after one element with a count, S₂²–)
  if (/(?:[0-9₀-₉)\]]|^(?:O|S|Se|Te))[²³⁴-⁸]–\s{0,3}$/.test(text) && !/^[A-Z][a-z]?[\d₀-₉][²³⁴-⁸]–/.test(text)) return `${text.trimEnd().slice(0, -1)}⁻`;
  // (N2(+) and N2^+, a diazonium group: no ion has one nitrogen and 2+)
  if (/^N2(?:\(\+\)|\^\+)\s{0,3}$/.test(text)) return 'N2⁺';
  const m = /[A-Za-z0-9₀-₉)\]](?:\(([2-8]?)([+\-−–])\)|\^([2-8]?)([+\-−–])|(–))\s{0,3}$/.exec(text);
  if (!m) return text;
  const before = text.slice(0, m.index + 1), one = /^(?:[A-Z][a-z]?[\d₀-₉]|\[[A-Z][a-z]?[\d₀-₉]\])$/.exec(before.trim());
  // (D(+), L(−), R(+) and S(+) are how sugars, amino acids and sulfoxides are described; and after one element with a count, O2(−),
  // S2(2−) or Fe2(3+), the digit could be read as the charge's: left as typed, to be read as an ion only where the label is alone)
  if (!m[5] && (one || (m[2] && !m[1] && (/^[DLR]$/.test(before.trim()) || (m[2] === '+' && before.trim() === 'S'))))) return text;
  // (a dash alone is a minus on the line, whose digit before it is told as usual: CO2–, SO42–, or a lone O–. After a group, Me– or
  // MeO–, it is a bond's line or a hyphen the writing turned into a dash: chargeOnTheLine)
  if (m[5]) return !/[\d₀-₉]$/.test(before) && !/^\s{0,3}(?:O|S|F|Cl|Br|I|O2C|O3S|O2S|S2C)$/.test(before) ? text : `${before}−`;
  // (one with no number is on the line, NH3+)
  if (!m[1] && !m[3]) return `${before}${(m[2] ?? m[4]) === '+' ? '+' : '−'}`;
  return `${before}${'⁰¹²³⁴⁵⁶⁷⁸'[Number(m[1] || m[3])]}${(m[2] ?? m[4]) === '+' ? '⁺' : '⁻'}`;
}

/** A label or formula whose raised charge has its sign first, Fe⁺² or SO₄⁻², with its number first, as the others are written: Fe²⁺, SO₄²⁻. */
export function numberFirst(text: string): string {
  return /[⁺⁻][²³⁴-⁸]$/.test(text) ? text.slice(0, -2) + text.slice(-1) + text.slice(-2, -1) : text;
}

/**
 * A charge typed in superscript characters at the end of a label or formula, where it starts and in plain
 * characters: the 2− of C8H8²⁻, whose digits are never a count (IUPAC Red Book 2005, IR-4.3), and the − of MnO4⁻,
 * after which the 4 is one. Null where there is none, and where only the sign is raised after a charge digit on
 * the line: a lone element's, Fe3⁺, which is read as Fe3+ is, and the 2 of SO42⁻, read as SO42− is (chargeDigitAt).
 */
export function raisedCharge(text: string): { at: number; charge: string } | null {
  text = numberFirst(text);
  // (its digit on the line but set apart, Fe(CN)6 3⁻, or after a lowered count, Fe(CN)₆3⁻)
  const apart = /(?:\S(\s{1,3})|[₀-₉])[1-8][⁺⁻]$/.exec(text);
  if (apart) return { at: text.length - 2 - (apart[1]?.length ?? 0), charge: plainSigns(text.slice(-2)) };
  const m = /[⁺⁻]$/.test(text) ? /[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}[⁺⁻]{1,9}$/.exec(text) : null;
  if (!m?.index || /^[A-Z][a-z]?\d$/.test(text.slice(0, m.index)) && /^[⁺⁻]/.test(m[0])) return null;
  if (/^[⁺⁻]$/.test(m[0]) && chargeDigitAt(plainSigns(text)) !== undefined) return null;
  return { at: m.index, charge: plainSigns(m[0]) };
}

/**
 * A cation of a metalloid or non-metal in one of its usual oxidation states with only its sign raised, Sb3⁺, Ge4⁺, P5⁺ or S6⁺: the
 * element and its charge, as a metal's Fe3⁺ is read. No ion of that many of its atoms has one charge, as N5⁺ and N2⁺ have.
 */
export function oneAtomsCharge(label: string): { el: string; charge: number } | null {
  const m = /^([A-Z][a-z]?)([2-8])⁺$/.exec(label);
  if (!m) return null;
  return isMetal(elementNumber(m[1]) ?? 0) || /^(?:B3|Si4|Ge[24]|P[35]|As[35]|Sb[35]|S[46]|Se[46]|Te[46])$/.test(m[1] + m[2]) ? { el: m[1], charge: Number(m[2]) } : null;
}

/**
 * Whether a label is several atoms of one element with a charge that is not that digit: O2⁻, N3⁻ or I3⁻, with only its sign raised
 * (a metal's, Fe3⁺, is its charge), and one in square brackets, [O3]−, [S2]2− or [N2]+.
 */
export function severalAtoms(label: string): boolean {
  const m = /^(?:([A-Z][a-z]?)[2-9](?:⁺|⁻){1,2}|\[[A-Z][a-z]?[2-9₂-₉]\][⁰¹²³⁴⁵⁶⁷⁸⁹\d]?[+\-−⁺⁻])$/.exec(label.trim());
  return !!m && (!m[1] || (!isMetal(elementNumber(m[1]) ?? 0) && !oneAtomsCharge(label.trim())));
}

/**
 * Where the charge starts in a formula that ends in digits and one sign ("SO42-": 3), when its last
 * digit can only be the charge; undefined when the digits count atoms (NH3+, C10H22+, NBu4+).
 * One digit is never split, Fe3+ and N3− being for digitsCountAtoms, but after square brackets round
 * the whole formula it is the charge: [PtCl4]2− (IR-4.4: the brackets enclose the ion), after a metal written
 * after its ligands, (PPh3)2Pd2+ (metalAfterLigands), and after one cyanide or thiocyanate on a metal, FeSCN2+, or after five ammonias or waters, Co(NH3)5Cl2+.
 */
export function chargeDigitAt(formula: string): number | undefined {
  // (a 1 there is the charge too, [Mn(CO)5]1−, though it needn't be written)
  if (/^\[(?:[^[\]]+\][2-8]|[^[\]]*[A-Z][^[\]]*\]1)[+\-−]$/.test(formula)) return formula.length - 2;
  if (/\d[+\-−]$/.test(formula) && metalAfterLigands(formula)) return formula.length - 2;
  const loose = looseChargeAt(formula);
  if (loose !== undefined) return loose ?? undefined;
  // (one cyanide or thiocyanate straight on a metal, FeSCN2+: its iron(III) complex, not two on a metal with 1+)
  // (and one more ligand after five, Co(NH3)5CN2+ or Co(NH3)5Cl2+: [Co(NH3)5X]2+ with six, Greenwood and Earnshaw, ch. 26, not seven)
  const pseudo = /^([A-Z][a-z]?)(?:(?:SCN|NCS|CN)[23]|\((?:NH3|H2O|OH2)\)5(?:SCN|NCS|CN|F|Cl|Br|I)2)\+$/.exec(formula);
  if (pseudo && isMetal(elementNumber(pseudo[1]) ?? 0)) return formula.length - 2;
  const m = /[A-Za-z)\]](\d{2,3})[+\-−]$/.exec(formula);
  if (!m) return undefined;
  const digits = m[1], count = Number(digits.slice(0, -1)), charge = Number(digits.slice(-1));
  // (no one writes a charge of 1 with its number, or a count of 1: C5H12+, C60−)
  if (charge < 2 || charge > 8 || count < 2 || digits[0] === '0') return undefined;
  const head = formula.slice(0, m.index + 1), at = formula.length - 2;
  const symbols: string[] = head.match(/[A-Z][a-z]?/g) ?? [];
  const last = /[A-Z][a-z]?$/.exec(head)?.[0];
  const z = last ? elementNumber(last) : undefined;
  if (last === head) return loneIon(z, count, charge, formula.endsWith('+')) ? at : undefined;
  // (an aryl group, not argon: BArF24−, an anion of 24 fluorines)
  // (an open alkoxide's count and the complex's charge, PdOR42− and AlOAr42−)
  if (/[A-Z][a-z]?O(?:R|Ar)$/.test(head) && isMetal(elementNumber(/([A-Z][a-z]?)O(?:R|Ar)$/.exec(head)![1]) ?? 0)) return at;
  const open = /^([A-Z][a-z]?)(?:(?:Cl|Br|I|F)\d?|\([^()]{1,30}\)\d?)*(?:O(?:R|Ar)|\(O(?:R|Ar)\))$/.exec(head);
  if (open && isMetal(elementNumber(open[1]) ?? 0)) return at;
  if (symbols.includes('Ar')) return undefined;
  // (a metal's symbol, not the start of a group's name: the Ac of AcO, the Pr of iPr, the Fm of Fmoc, the P with
  // a tBu of PtBu, the N with an iPr of NiPr, as startsAsGroup has them)
  const metal = (head.replace(/Pt-?Bu|N(?:iPr|iBu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && isMetal(elementNumber(s) ?? 0));
  // (a cluster's ligands or oxygens, Au38(SR)24− or Mo7O24 6−: a number of no more than four for each metal atom counts them)
  const metals = metal ? maxOf([0, ...[...head.matchAll(/([A-Z][a-z]?)(\d+)/g)].filter((s) => isMetal(elementNumber(s[1]) ?? 0)).map((s) => Number(s[2]))]) : 0;
  if (metals > 1 && Number(digits) <= 4 * metals) return undefined;
  // a count of ligands: Fe(CN)63−, Co(NH3)63+, PtMe62−; without a metal only round a central atom
  // that isn't an organic one (Si(OH)62−), and never of a chain's links, (CH2)22 or (CH2CH2O)22
  if (z === undefined && /\(CH2(?!=)[^()]*\)$/.test(head)) return undefined;
  if (z === undefined) return metal || /^(?:B|Si|P|Ge|As|Se|Te|I)\(/.test(head) ? at : undefined;
  // hydrogens and carbons can be many, and so can any atoms of an organic formula: there only a
  // number that no such compound has is split (C2O42−, C4H4O62−, not C10H22+ or C30H52O26−)
  // (and the boranes BnHn 2−, B12H12 2−: ch. 6 of Greenwood and Earnshaw)
  if (z === 1 && charge === 2 && head === `B${count}H` && formula.at(-1) !== '+') return at;
  // (the water or hydroxides last on a metal, Co(NH3)5OH23+ and CuOH22+: two hydrogens and 3+, not 23 of them)
  if (z === 1 && metal && count === 2 && /(?:^(?:(?:Cl|Br|F|I)\d?|\([^()]*\)\d?)*(?!Li|Na|K|Rb|Cs)[A-Z][a-z]?|\)\d*|(?:Cl|Br|F|I|Me|Et|Ph|Cp)\d?)OH$/.test(head)) return at;
  if (z === 1 || z === 6) return undefined;
  const carbons = countOf(head, 6);
  return carbons && Number(digits) <= 3 * carbons ? undefined : at;
}

/** The ions of several atoms of one element that a label or text is read as: Hg₂²⁺, C₂²⁻, N₂²⁻, O₂²⁻ and the chains of S, Se and Te (IUPAC Red Book 2005, table IX). */
function loneIon(z: number | undefined, count: number, charge: number, plus: boolean): boolean {
  if (z === undefined || charge !== 2 || count > 9) return false;
  return plus ? z === 80 && count === 2 : (count === 2 && [6, 7, 8].includes(z)) || [16, 34, 52].includes(z);
}

/** How many atoms of an element a formula has (its brackets' counts aside). */
function countOf(formula: string, z: number): number {
  let n = 0;
  for (const [, sym, c] of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) if (elementNumber(sym) === z) n += c ? Number(c) : 1;
  return n;
}

/** Is a label a diazo compound's anion, EtO2CCN2− or EtO₂CCN₂⁻, which holds a metal by its carbon (diazoOnMetal in given-pairs.ts)? */
export const isDiazoAnion = (label: string): boolean => /C[HD]?(?:N2|\(=?N2\))[-–−⁻]$/.test(label.normalize('NFKC'));
