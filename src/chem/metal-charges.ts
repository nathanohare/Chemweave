// The charges metals' ions have in their common salts, and the salts of several of them written with brackets, Al2(SO4)3
// or Fe2(C2O4)3 2−. Read by the text of a box (species.ts) and by an atom label (labels.ts).

/** Metals whose cation always has one charge, for salts written as one formula (NaBF4, Cs2CO3, Mg(OTf)2). */
export const FIXED_CATIONS: Record<string, number> = { Li: 1, Na: 1, K: 1, Rb: 1, Cs: 1, Ag: 1, Tl: 1, Be: 2, Mg: 2, Ca: 2, Sr: 2, Ba: 2, Zn: 2 };

/** The charges of the metals' ions in their common salts, besides FIXED_CATIONS (textbook: Greenwood and Earnshaw, 2nd ed., each group's chapter; the lanthanides 3+, ch. 30). */
export const SALT_CHARGES: Record<string, readonly number[]> = {
  Al: [3], Ga: [3], In: [3], Sc: [3], Y: [3], Bi: [3], Sn: [2, 4], Pb: [2, 4], Cd: [2], Hg: [2], Ti: [2, 3, 4], V: [2, 3], Cr: [2, 3], Mn: [2, 3], Fe: [2, 3], Co: [2, 3], Ni: [2], Cu: [1, 2], Zr: [4], Hf: [4],
  Rh: [3], Pd: [2], Ir: [3], Pt: [2, 4],
  La: [3], Ce: [3, 4], Pr: [3], Nd: [3], Sm: [3], Eu: [3], Gd: [3], Tb: [3], Dy: [3], Ho: [3], Er: [3], Tm: [3], Yb: [3], Lu: [3], Th: [4], U: [4],
};

const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined);

/** The charges of the anions of two or more such a salt has in its brackets, for a label, which has no list of ions (species-list.ts) to ask. */
export const SALT_ANIONS: Record<string, number> = { SO4: 2, SO3: 2, S2O3: 2, S2O8: 2, CO3: 2, C2O4: 2, CrO4: 2, Cr2O7: 2, SeO4: 2, MoO4: 2, WO4: 2, HPO4: 2, PO4: 3, AsO4: 3, P2O7: 4, SiO4: 4 };

/** The metal's symbol, its count, the anion and its count in a salt of several of a metal's ions, Al2(SO4)3. */
const METAL_SALT = /^([A-Z][a-z]?)([2-4])\(([^()]+)\)([2-9])$/;

export interface MetalSalt { metal: string; anion: string; anions: number; /** Each of its metal ions' charges. */ charges: number[]; /** Whether the metal's ions have them. */ usual: boolean }

/** Text such as Fe2(SO4)3 or Fe2(C2O4)3 split into its parts; null for any other. */
export function metalSaltParts(body: string): { metal: string; metals: number; anion: string; anions: number } | null {
  const m = METAL_SALT.exec(body);
  return m && { metal: m[1], metals: Number(m[2]), anion: m[3], anions: Number(m[4]) };
}

/**
 * The charges a salt's metal ions share so that the whole has the charge `written`: two Fe2+ in Fe2(C2O4)3 2−, and one each of
 * two next to each other in Fe2(C2O4)3 −. `each`: the anion's. Null for an anion of 1− (Cu2(OAc)4 is a complex) and for four anions
 * round two metals with a charge of their own, the Cr–Cr of Cr2(CO3)4 4−.
 */
export function metalSaltCharges(body: string, each: number, written: number): MetalSalt | null {
  const p = metalSaltParts(body);
  if (!p || each < 2 || (written && p.metals === 2 && p.anions === 4)) return null;
  const sum = p.anions * each + written, low = Math.floor(sum / p.metals), over = sum - low * p.metals;
  const charges = Array.from({ length: p.metals }, (_, i) => (i < over ? low + 1 : low));
  const known = own(FIXED_CATIONS, p.metal) !== undefined ? [FIXED_CATIONS[p.metal]] : own(SALT_CHARGES, p.metal);
  return known ? { metal: p.metal, anion: p.anion, anions: p.anions, charges, usual: (!over || !!written) && charges.every((q) => known.includes(q)) } : null;
}

/** Whether a salt's text with a charge gives its metal one it doesn't have, Al2(SO4)3 2+: no structure to read it as. */
export function strangeMetalSalt(body: string, written: number): boolean {
  const each = own(SALT_ANIONS, metalSaltParts(body)?.anion ?? '');
  return !!written && each !== undefined && metalSaltCharges(body, each, written)?.usual === false;
}
