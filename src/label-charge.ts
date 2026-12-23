// The charge an atom's typed label carries when the atom itself has none: CO2- is an anion, NH3+ a cation.
import { tokenize } from './chem/labels';

/** The largest charge a molfile's atom can have (BIOVIA CTfile Formats, M  CHG: −15 to +15); a larger number typed is no charge. */
export const MAX_CHARGE = 15;

/** The net charge written at the end of a label ("CO2-" -1, "NH3+" +1, "Fe3+" +3, "S2-" -2); 0 when it writes none. */
export function labelCharge(label: string | null | undefined): number {
  if (!label) return 0;
  // (set apart by a space, Fe(CN)6 3-: the digit is the charge's)
  const apart = /\S\s{1,3}([2-8])([+\-−])$/.exec(label);
  if (apart) return (apart[2] === '+' ? 1 : -1) * Number(apart[1]);
  const toks = tokenize(label);
  const text = toks[toks.length - 1]?.charge ?? '';
  const m = /^(\d*)([+\-−]+)$/.exec(text);
  if (!m) return 0;
  const sign = m[2][0] === '+' ? 1 : -1;
  const n = m[1] ? Number(m[1]) : m[2].length;
  return n <= MAX_CHARGE ? sign * n : 0;
}

/** An atom's charge as drawn: its own, or else the one its label writes. */
export function atomCharge(a: { charge: number; label?: string | null }): number {
  return a.charge || labelCharge(a.label);
}
