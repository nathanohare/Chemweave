// Molecular formula in Hill order from RDKit's JSON output.

import { SYMBOLS } from './elements';

/** Hill-order formula (carbon, hydrogen, then alphabetical; alphabetical if no carbon) and net charge. */
export function formulaFromJson(json: string | { defaults?: { atom?: { z?: number; impHs?: number } }; molecules: { atoms: { z?: number }[] }[] }): { formula: string; charge: number; labeled: boolean } {
  const j = typeof json === 'string' ? JSON.parse(json) : json;
  const defs = j.defaults?.atom ?? {};
  const mol = j.molecules[0];
  const counts = new Map<string, number>();
  let charge = 0, labeled = false;
  const bump = (s: string, n: number) => counts.set(s, (counts.get(s) ?? 0) + n);
  for (const a of mol.atoms) {
    const z = a.z ?? defs.z ?? 6;
    const h = a.impHs ?? defs.impHs ?? 0;
    charge += a.chg ?? 0;
    if (h) bump('H', h);
    if (z === 0) continue; // R groups and other "any atom" labels are left out
    // an atom with a mass number ([13C]) other than D, which the formula already tells apart
    if (a.isotope && !(z === 1 && a.isotope === 2)) labeled = true;
    bump(z === 1 && a.isotope === 2 ? 'D' : SYMBOLS[z] ?? '?', 1);
  }
  const keys = [...counts.keys()];
  const hasC = counts.has('C');
  keys.sort((x, y) => {
    if (hasC) {
      const r = (s: string) => (s === 'C' ? 0 : s === 'H' ? 1 : 2);
      if (r(x) !== r(y)) return r(x) - r(y);
    }
    return x < y ? -1 : x > y ? 1 : 0;
  });
  let formula = keys.map((k) => k + (counts.get(k)! > 1 ? counts.get(k) : '')).join('');
  if (charge) formula += chargeText(charge);
  return { formula, charge, labeled };
}

/**
 * Does the structure (RDKit's JSON, as text or already read) have a wildcard (*) or another atom
 * of no known element (z = 0, read through the JSON's default atom)? It has no one formula or mass.
 */
export function hasUnknownAtoms(json: string | { defaults?: { atom?: { z?: number } }; molecules: { atoms: { z?: number }[] }[] }): boolean {
  const j = typeof json === 'string' ? JSON.parse(json) : json;
  const dz = j.defaults?.atom?.z ?? 6;
  return j.molecules[0].atoms.some((a: { z?: number }) => (a.z ?? dz) === 0);
}

/**
 * Does a structure stand for more than one compound because of a wildcard atom (*), so that it has
 * no one formula, mass, ion or isotope pattern? Read from what the chemistry engine said of it
 * (`unknownAtoms`, on its own or under `props`) or from its SMILES, where * is the wildcard atom
 * (OpenSMILES, "Wildcard atom"). Every place that gives a formula or mass asks this one question.
 */
export function hasWildcard(x: { unknownAtoms?: boolean; smiles?: string | null; props?: { unknownAtoms?: boolean } | null } | null | undefined): boolean {
  return !!x && (!!x.unknownAtoms || !!x.props?.unknownAtoms || smilesHasWildcard(x.smiles));
}

/** Does a SMILES (or reaction SMILES) have a wildcard atom (*)? */
export function smilesHasWildcard(smiles: string | null | undefined): boolean {
  return !!smiles && smiles.includes('*');
}

/** Element counts from RDKit's JSON output (explicit and implicit hydrogens together; D kept apart). */
export function countsFromJson(json: string | { defaults?: { atom?: { z?: number; impHs?: number } }; molecules: { atoms: { z?: number }[] }[] }): Record<string, number> {
  const j = typeof json === 'string' ? JSON.parse(json) : json;
  const defs = j.defaults?.atom ?? {};
  const out: Record<string, number> = {};
  const bump = (s: string, n: number) => { out[s] = (out[s] ?? 0) + n; };
  for (const a of j.molecules[0].atoms) {
    const z = a.z ?? defs.z ?? 6;
    const h = a.impHs ?? defs.impHs ?? 0;
    if (h) bump('H', h);
    if (z === 0) continue;
    bump(z === 1 && a.isotope === 2 ? 'D' : SYMBOLS[z] ?? '?', 1);
  }
  return out;
}

/** A formula in Hill order from element counts, with the charge after it (C7H7O, NH4+). */
export function hillFormula(counts: Record<string, number>, charge = 0): string {
  const keys = Object.keys(counts).filter((k) => counts[k] > 0);
  const hasC = keys.includes('C');
  keys.sort((x, y) => {
    if (hasC) {
      const r = (s: string) => (s === 'C' ? 0 : s === 'H' ? 1 : 2);
      if (r(x) !== r(y)) return r(x) - r(y);
    }
    return x < y ? -1 : x > y ? 1 : 0;
  });
  let formula = keys.map((k) => k + (counts[k] > 1 ? counts[k] : '')).join('');
  if (charge) formula += chargeText(charge);
  return formula;
}

/**
 * The charge written after a formula: + or − for one, and a space before a bigger one (C4H12N2 2+),
 * so the 2 can't be read as the last element's count.
 */
export function chargeText(charge: number): string {
  return (Math.abs(charge) > 1 ? ` ${Math.abs(charge)}` : '') + (charge > 0 ? '+' : '−');
}

/**
 * A formula (its charge written as chargeText writes it) with real subscripts and a raised charge, for
 * places that hold only plain text (a tip, a message): C₈H₁₀N₄O₂, C₄H₁₂N₂²⁺. Never for a file, and in a search only
 * beside the formula itself.
 */
export function formulaCharacters(formula: string): string {
  const sign = /[+−]$/.exec(formula)?.[0] ?? '';
  const neutral = formula.slice(0, formula.length - sign.length), size = /\s(\d+)$/.exec(neutral);
  const digits = (t: string, set: string) => t.replace(/\d/g, (d) => set[Number(d)]);
  const body = (size ? neutral.slice(0, size.index).trimEnd() : neutral).replace(/([A-Za-z)])(\d+)/g, (_, a: string, d: string) => a + digits(d, '₀₁₂₃₄₅₆₇₈₉'));
  return body + (sign ? digits(size?.[1] ?? '', '⁰¹²³⁴⁵⁶⁷⁸⁹') + (sign === '+' ? '⁺' : '⁻') : size ? ` ${size[1]}` : '');
}

/** A formula as written with its charge (C8H11N4O2+, C4H12N2 2+), without the charge. */
export function withoutCharge(formula: string, charge: number): string {
  if (!charge) return formula;
  const tail = chargeText(charge);
  if (formula.endsWith(tail)) return formula.slice(0, -tail.length).trimEnd();
  return formula.replace(/\s*[+\-−]$/, '');
}

/**
 * The charge at the end of a formula as chargeText writes it (with any of +, - and −): what comes
 * before it, its size after a space ('' when only a sign), and the sign. Null when no sign ends it.
 */
export function chargeAtEnd(formula: string): { body: string; size: string; sign: string } | null {
  const sign = /[+\-−]$/.exec(formula)?.[0];
  if (!sign) return null;
  const head = formula.slice(0, -1);
  const m = /^([^]*\S|)\s+(\d+)$/.exec(head);
  return m ? { body: m[1], size: m[2], sign } : { body: head, size: '', sign };
}
