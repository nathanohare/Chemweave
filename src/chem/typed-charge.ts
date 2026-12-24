// The charge of an ion typed as plain text, its digits run together: SO42- is SO₄²⁻, not S with
// 42 oxygens, and Fe(CN)63- is Fe(CN)₆³⁻ (IUPAC Red Book 2005, IR-4.3: a charge is a superscript,
// the number before the sign, so on one line it follows the last count). The one place that
// decides how a label or a species in text is read. The Raise Charge Digits command (text/charge-digits.ts)
// only changes how text someone selected looks, so it also raises a digit this leaves in the count
// (ReH92−, Sn94−), whose structure can't be read either way.

import { GROUP_LIKE, elementNumber, isMetal } from './elements';

/**
 * Where the charge starts in a formula that ends in digits and one sign ("SO42-": 3), when its last
 * digit can only be the charge; undefined when the digits count atoms (NH3+, C10H22+, NBu4+).
 * One digit is never split, Fe3+ and N3− being for digitsCountAtoms, but after square brackets round
 * the whole formula it is the charge: [PtCl4]2− (IR-4.4: the brackets enclose the ion), and after a metal written
 * after its ligands, (PPh3)2Pd2+ (afterLigands).
 */
export function chargeDigitAt(formula: string): number | undefined {
  if (/^\[[^[\]]+\][2-8][+\-−]$/.test(formula)) return formula.length - 2;
  if (afterLigands(formula)) return formula.length - 2;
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
  if (symbols.includes('Ar')) return undefined;
  // (a metal's symbol, not the start of a group's name: the Ac of AcO, the Pr of iPr, the Fm of Fmoc, the P with
  // a tBu of PtBu, the N with an iPr of NiPr, as startsAsGroup has them)
  const metal = (head.replace(/Pt-?Bu|N(?:iPr|iBu)/g, '').match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && isMetal(elementNumber(s) ?? 0));
  // (a cluster's ligands or oxygens, Au38(SR)24− or Mo7O24 6−: a number of no more than four for each metal atom counts them)
  const metals = metal ? Math.max(0, ...[...head.matchAll(/([A-Z][a-z]?)(\d+)/g)].filter((s) => isMetal(elementNumber(s[1]) ?? 0)).map((s) => Number(s[2]))) : 0;
  if (metals > 1 && Number(digits) <= 4 * metals) return undefined;
  // a count of ligands: Fe(CN)63−, Co(NH3)63+, PtMe62−; without a metal only round a central atom
  // that isn't an organic one (Si(OH)62−), and never of a chain's links, (CH2)22 or (CH2CH2O)22
  if (z === undefined && /\(CH2(?!=)[^()]*\)$/.test(head)) return undefined;
  if (z === undefined) return metal || /^(?:B|Si|P|Ge|As|Se|Te|I)\(/.test(head) ? at : undefined;
  // hydrogens and carbons can be many, and so can any atoms of an organic formula: there only a
  // number that no such compound has is split (C2O42−, C4H4O62−, not C10H22+ or C30H52O26−)
  // (and the boranes BnHn 2−, B12H12 2−: ch. 6 of Greenwood and Earnshaw)
  if (z === 1 && charge === 2 && head === `B${count}H` && formula.at(-1) !== '+') return at;
  if (z === 1 || z === 6) return undefined;
  const carbons = countOf(head, 6);
  return carbons && Number(digits) <= 3 * carbons ? undefined : at;
}

/**
 * Whether a formula is one metal after its ligands, in brackets or cyclopentadienyls, with a charge of 2 to 4: (PPh3)2Pd2+,
 * (NH3)4Cu2+, Cp2Zr2+, (CO)4Fe2−. The number is the metal's charge, not a count of metals, which a dimer has written first or
 * with a count of its own before the charge; past six ligands it can be a cluster's, (CO)9Co3+.
 */
function afterLigands(formula: string): boolean {
  const m = /([A-Z][a-z]?)[2-4][+\-−]$/.exec(formula);
  if (!m || GROUP_LIKE.has(m[1]) || !isMetal(elementNumber(m[1]) ?? 0)) return false;
  const head = formula.slice(0, m.index), ligands = /(?:\)|^Cp\*?)(\d*)$/.exec(head);
  // (one metal: not one with another in what is before it, nor a bracket opened there, [(PPh3)2Pd2+)
  return !!ligands && Number(ligands[1] || 1) <= 6 && /^(?:\(|Cp)/.test(head) && !(head.match(/[A-Z][a-z]?(?![a-z])/g) ?? []).some((s) => !GROUP_LIKE.has(s) && s !== 'Cp' && isMetal(elementNumber(s) ?? 0));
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
