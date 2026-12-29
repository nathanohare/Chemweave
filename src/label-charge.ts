// The charge an atom's typed label carries when the atom itself has none: CO2- is an anion, NH3+ a cation.
import { NICKNAMES, tokenize, unreadCharge } from './chem/labels';
import { elementNumber } from './chem/elements';
import { chargeAsUsual, numberFirst, oneAtomsCharge, severalAtoms } from './chem/typed-charge';

/** The largest charge a molfile's atom can have (BIOVIA CTfile Formats, M  CHG: −15 to +15); a larger number typed is no charge. */
export const MAX_CHARGE = 15;

/** The net charge written at the end of a label ("CO2-" -1, "NH3+" +1, "Fe3+" +3, "S2-" -2); 0 when it writes none. */
export function labelCharge(label: string | null | undefined): number {
  if (!label) return 0;
  // (a charge typed with an en dash for its sign, (CO)4Fe2–, as the label is read: otherwise the label would
  // seem to write none and the atom's own charge would be added to it)
  label = numberFirst(NICKNAMES[label.trim()] ? label.trim() : chargeAsUsual(label.trim()));
  // (not after a group's own number, R²– or OAr²–: a bond's line)
  if (/(?:[RX]|Ar)[⁰¹²³⁴-⁹]–$/.test(label)) return 0;
  label = label.replace(/([\d⁰¹²³⁴-⁹])(–{1,2})$/, (_all: string, before: string, dashes: string) => before + '−'.repeat(dashes.length));
  // (a raised digit before a sign written on the line, (CO)4Fe²- or SO4²–: the charge those digits write, as
  // the label is read (chargeOnTheLine). Raised digits of their own, the ³ of Fe³, count no charge)
  // (as raised ones; but the ² of R²− says which group it is, and so it may after a count, unless that is of one element: S₂²−)
  const level = /[RX][⁰¹²³⁴-⁹]|Ar[⁰¹²³⁴-⁹]|^[A-Z][a-z]?[\d₀-₉][⁰¹²³⁴-⁹]/.test(label) && !(/^[A-Z][a-z]?[\d₀-₉][²³⁴-⁸][+\-−]\s*$/.test(label) && !/^(?:Ar|Ac|Pr|Ts)/.test(label) && elementNumber(/^[A-Z][a-z]?/.exec(label)![0]) !== undefined);
  label = label.replace(/([⁰¹²³⁴-⁹]{1,3})([+\-−])\s*$/, (_all: string, digits: string, sign: string) =>
    level ? [...digits].map((c) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))).join('') + sign : digits + (sign === '+' ? '⁺' : '⁻'));
  // (after square brackets and a caret, [Mo2]^4+)
  const boxed = /^\[[^[\]]{1,80}\]\^([1-8])([+\-−])\s*$/.exec(label);
  if (boxed) return (boxed[2] === '+' ? 1 : -1) * Number(boxed[1]);
  // (a metal alone whose symbol is a group's name too, Pr3⁺ and Ac3⁺: its ion, as the label is read)
  // (and with all of it on the line, Ac3+)
  const lone = oneAtomsCharge(/^(?:Ac|Pr|Np|Am|Cm|Pm|Es|Bk)[2-4]\+$/.test(label) ? `${label.slice(0, -1)}⁺` : label);
  if (lone) return lone.charge;
  // (set apart by a space, Fe(CN)6 3-: the digit is the charge's)
  const apart = /\S\s{1,3}([1-8])([+\-−])\s*$/.exec(label);
  if (apart) return (apart[2] === '+' ? 1 : -1) * Number(apart[1]);
  // (O2⁻: one charge on two atoms; not [S2]2⁻, whose digit after the bracket is the charge's)
  if (/[⁺⁻]$/.test(label.trim()) && !/(?:\]\d|[\]⁰¹²³⁴⁵⁶⁷⁸⁹])[⁺⁻]$/.test(label.trim()) && severalAtoms(label)) return label.trim().endsWith('⁺⁺') ? 2 : label.trim().endsWith('⁺') ? 1 : label.trim().endsWith('⁻⁻') ? -2 : -1;
  const toks = tokenize(label);
  if (!toks.length) { const q = unreadCharge(label); return Math.abs(q) <= MAX_CHARGE ? q : 0; }
  const text = toks[toks.length - 1]?.charge ?? '';
  const m = /^(\d*)([+\-−]+)$/.exec(text);
  if (!m) return 0;
  const sign = m[2][0] === '+' ? 1 : -1;
  const n = m[1] ? Number(m[1]) : m[2].length;
  return n <= MAX_CHARGE ? sign * n : 0;
}

/** The charge beside an atom's label that its text doesn't say: none for NH3+ with a charge of +1, which is one charge given twice, as a file may have it. */
export function chargeBeside(a: { charge: number; label?: string | null; group?: string }): number {
  return a.charge && !a.group && labelCharge(a.label) === a.charge ? 0 : a.charge;
}

/** The atom with a charge its label says too left to the label (chargeBeside): what reads the label with the atom's charge reads one charge. */
export function oneCharge<A extends { charge: number; label?: string | null; group?: string }>(a: A): A {
  // (O2-, O3- and S2- with a charge of −1 are superoxide, ozonide and disulfide with one charge: the digit is a count there, not the charge)
  const oxygens = a.charge === -1 && !a.group ? /^(O[23]|S2|N2)(?:[-–−]|\([-–−]\)|\^[-–−])$/.exec(a.label?.trim() ?? '') : null;
  if (oxygens) return { ...a, label: oxygens[1] };
  return a.charge && !chargeBeside(a) ? { ...a, charge: 0 } : a;
}

/** Whether a label is a carboxylate, dithiocarboxylate, sulfinate or sulfonate with its − beside it (typed too, or not), CO2, CS2, SO2 or SO3 with −1: joined by its carbon or sulfur, which shares its bond to a metal, with the charge on an oxygen or the other sulfur. */
export const carboxylateBeside = (a: { charge: number; label?: string | null; group?: string }): boolean => a.charge === -1 && !a.group && /^(?:CO2|O2C|CS2|S2C|SO[23]|O[23]S)[-−⁻]?$/.test(chargeAsUsual(a.label?.trim() ?? ''));

/** An atom's charge as drawn: its own, or else the one its label writes. */
export function atomCharge(a: { charge: number; label?: string | null }): number {
  return a.charge || labelCharge(a.label);
}

/** A structure read from text or SMILES: the sum of its atoms' charges. */
export const netCharge = (g: { atoms: { charge: number }[] }): number => g.atoms.reduce((s, a) => s + a.charge, 0);
