// Hydrogen counts stated by a file, and the labels that show them.
//
// A file can say how many hydrogens an atom has where the usual valence rule would give another
// number: a molfile's valence (V2000 vvv, V3000 VAL=; BIOVIA CTfile Formats 2020) or CML's
// hydrogenCount (xml-cml.org schema: "the total number of hydrogens on an atom", including any
// hydrogen atoms drawn). This app shows such an atom with a label of the element and its
// hydrogens (OH for a hydroxyl radical, CH for a methine), the way ChemDraw does, and writes the
// count back out from that label. A label can always be typed over by hand.

import { chargeAsUsual, chargeDigitAt, plainSigns, raisedCharge, severalAtoms } from './typed-charge';
import { hasImplicitH, implicitHydrogens, maxValence, statedH, SYMBOLS } from './elements';

/** Electrons a radical keeps from bonding: 1 for a doublet, 2 for a singlet or a triplet. */
export function radicalElectrons(r: 'singlet' | 'doublet' | 'triplet' | undefined): number {
  return r === 'doublet' ? 1 : r === 'singlet' || r === 'triplet' ? 2 : 0;
}

/** The hydrogens on an element whose label is the element with hydrogens (NH, CH2, OH, H2N, HO; the bare symbol is 0), or null for any other label. */
export function labelHydrogens(label: string, z: number): number | null {
  const sym = SYMBOLS[z];
  if (!sym) return null;
  const t = label.trim();
  if (t === sym) return 0;
  const after = new RegExp(`^${sym}H(\\d*)$`).exec(t) ?? new RegExp(`^H(\\d*)${sym}$`).exec(t);
  return after ? (after[1] ? parseInt(after[1], 10) : 1) : null;
}

/**
 * A label without a charge written at its end (NH3+, O−, Fe3+). A digit before the sign is the
 * charge number after an element on its own (Fe3+), else it counts atoms (NH3+ has three hydrogens,
 * NHMe2+ two methyls); of two digits the last can be the charge (SO42−, Hg22+: chargeDigitAt).
 */
export function labelWithoutCharge(label: string, z: number): string {
  label = chargeAsUsual(label);
  // (the 2 of O2⁻ counts its atoms: a label of its own, not one oxygen's)
  if (severalAtoms(label)) return label.trim();
  const raised = raisedCharge(label.trim());
  if (raised) return label.trim().slice(0, raised.at);
  const t = plainSigns(label.trim()), sign = t.replace(/[+\-−]+\d*$/, '');
  if (labelHydrogens(sign, z) !== null || sign === t) return sign;
  // (a digit set apart is the charge's, ZrCl 1+)
  if (/\s\d[+\-−]$/.test(t)) return t.slice(0, -2).trimEnd();
  const at = chargeDigitAt(t);
  if (at !== undefined) return t.slice(0, at);
  return sign.replace(/^([A-Z][a-z]?)\d$/, '$1');
}

/** A hydride ion's label without its square brackets, [ReH9] or [FeH6]: ReH9, FeH6. Any other label is as it was. */
export const unboxedHydride = (label: string): string => label.replace(/^\[([A-Z][a-z]?H\d*)\]$/, '$1');

/** The p-block elements of groups 13 to 16 from boron to polonium (IUPAC periodic table). */
const P_BLOCK = new Set([5, 6, 7, 8, 13, 14, 15, 16, 31, 32, 33, 34, 49, 50, 51, 52, 81, 82, 83, 84]);

/** The label of an element with n hydrogens: N, OH, CH2. */
export function hLabel(z: number, n: number): string {
  return `${SYMBOLS[z]}${n > 0 ? 'H' : ''}${n > 1 ? n : ''}`;
}

/** The hydrogens the valence rule gives an unlabelled atom (none for elements it doesn't cover). */
export function ruleHydrogens(z: number, bondOrderSum: number, charge: number, radical?: 'singlet' | 'doublet' | 'triplet'): number {
  return hasImplicitH(z) ? implicitHydrogens(z, bondOrderSum, charge, radicalElectrons(radical)) : 0;
}

/**
 * The label for an atom whose file states `stated` hydrogens (not counting hydrogen atoms
 * drawn), or null when the valence rule already gives that many (so the atom needs no label).
 */
export function statedHLabel(z: number, stated: number, bondOrderSum: number, charge: number, radical?: 'singlet' | 'doublet' | 'triplet'): string | null {
  if (z === 1 || !Number.isFinite(stated) || stated < 0) return null;
  // (tin, lead, aluminum and the other p-block elements whose hydrogens a label states (statedH)
  // keep them written, SnH4, PbH4, AlH3, even when the rule would give as many: a bare Sn or Pb is
  // read without them; outside review of PR #1203. A metal of the s, d or f block, where a file's
  // count is more often a guess than a hydride, is left as it was)
  // (but a tin with the count the app's rule gives an unlabelled one, SnH4 alone or the SnH3 of
  // CH3SnH3, is that plain Sn: the molfile writer writes a bare tin's valence for the engine, and
  // reading it back as a typed label changed the drawing; coordinators #1346)
  // (a tin radical too, the SnH3• of a stannyl radical: the rule's count with its unpaired electron)
  const plainTin = z === 50 && stated === ruleHydrogens(z, bondOrderSum, charge, radical);
  if (P_BLOCK.has(z) && statedH(z) && stated > 0 && !plainTin) return hLabel(z, stated);
  // (a bonded lead, aluminum, magnesium, gallium or indium the file says has no hydrogen, Me3Pb•,
  // keeps its bare label, as the molfile writer's shownValence writes one, and as tin already did:
  // left unlabelled, it would gain the hydrogen the engine gives it; review of the #1300 fix)
  const max = maxValence(z, charge);
  if (statedH(z) && !hasImplicitH(z) && stated === 0 && bondOrderSum > 0 && max !== undefined && bondOrderSum <= max) return SYMBOLS[z];
  if (!hasImplicitH(z)) return null;
  return stated === ruleHydrogens(z, bondOrderSum, charge, radical) ? null : hLabel(z, stated);
}
