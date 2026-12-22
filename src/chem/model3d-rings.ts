// Circled and other delocalized rings as the 3-D model builder needs them: OpenChemLib takes a
// molfile's aromatic bond (type 4) as a single one, so benzene drawn with a circle, or the Ph of a
// label, would get the hydrogens and the shape of cyclohexane.

import { Molecule } from 'openchemlib';
import { maximumMatching } from './aromatic';
import { isMetal, maxValence } from './elements';

const NO_PATTERN = 'an aromatic ring has no pattern of alternating single and double bonds. Check its charges and hydrogens, or draw its double bonds.';
/** How many ways of leaving atoms without a double bond are tried, and how many atoms at once (a borazine's three N). */
const MAX_TRIES = 500, MAX_LEFT_OUT = 4;

/** Whether an atom of a delocalized ring takes a double bond there: always, never, or unless the ring needs it not to (an N that can be N–H). */
type Role = 'always' | 'maybe' | 'never';

/** `sigma`: the atom's bonds counted as single ones, coordination bonds left out. */
function roleOf(z: number, charge: number, sigma: number): Role {
  switch (z) {
    case 6: case 14: case 32: return sigma >= (z === 6 ? maxValence(6, charge) ?? 4 : 4) ? 'never' : charge ? 'maybe' : 'always';
    // (N+ has its third bond or a hydrogen; a P or As with four bonds is a λ⁵ one)
    case 7: case 15: case 33: case 51:
      if (charge === 1) return sigma < 4 ? 'always' : 'never';
      if (charge) return 'never';
      return sigma < 3 ? 'maybe' : sigma === 4 && z !== 7 ? 'always' : 'never';
    case 5: return charge === -1 ? (sigma < 4 ? 'always' : 'never') : !charge && sigma < 3 ? 'maybe' : 'never';
    case 8: case 16: case 34: case 52: return charge === 1 && sigma < 3 ? 'always' : 'never';
    default: return 'never';
  }
}

/** Every way to take `k` of `list`, in order. */
function* choices<T>(list: T[], k: number, from = 0): Generator<T[]> {
  if (!k) { yield []; return; }
  for (let i = from; i <= list.length - k; i++) for (const rest of choices(list, k - 1, i + 1)) yield [list[i], ...rest];
}

/** The molecule with its delocalized bonds made alternating single and double ones, in place. Throws where a ring has no such pattern: any model of it would have the wrong hydrogens. */
export function withDoubleBonds(mol: Molecule): Molecule {
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  const ends = (b: number): [number, number] => [mol.getBondAtom(0, b), mol.getBondAtom(1, b)];
  const ring = new Map<number, { to: number; b: number }[]>(), delocalized: number[] = [], others: number[] = [];
  for (let b = 0; b < mol.getAllBonds(); b++) {
    if (mol.getBondType(b) !== Molecule.cBondTypeDelocalized) { others.push(b); continue; }
    delocalized.push(b);
    const [x, y] = ends(b);
    for (const [a, to] of [[x, y], [y, x]]) { const l = ring.get(a); if (l) l.push({ to, b }); else ring.set(a, [{ to, b }]); }
  }
  if (!delocalized.length) return mol;
  const sigma = new Map([...ring].map(([a, l]) => [a, l.length]));
  /** Each ring atom's bonds to metals. */
  const toMetal = new Map<number, { metal: number; b: number }[]>();
  for (const b of others) for (const [a, to] of [ends(b), ends(b).reverse()]) {
    if (!ring.has(a)) continue;
    sigma.set(a, sigma.get(a)! + mol.getBondOrder(b));
    if (isMetal(mol.getAtomicNo(to))) { const l = toMetal.get(a); if (l) l.push({ metal: to, b }); else toMetal.set(a, [{ metal: to, b }]); }
  }
  // (a metal bonded to three or more carbons side by side holds the ring's π electrons, not carbons in place
  // of their H: coordination bonds. Two can be a benzyne's or an o-phenylene's own bonds. Aluminum with
  // nothing but coordination bonds would be given hydrogens)
  const onMetal = (a: number, metal: number) => mol.getAtomicNo(a) === 6 && toMetal.get(a)?.some((o) => o.metal === metal && mol.getBondOrder(o.b) === 1);
  const held: { a: number; b: number; metal: number }[] = [];
  for (const [a, l] of toMetal) for (const { metal, b } of l) {
    if (mol.getAtomicNo(metal) === 13 || !onMetal(a, metal)) continue;
    const beside = (x: number) => ring.get(x)!.filter(({ to }) => onMetal(to, metal));
    if (beside(a).length > 1 || beside(a).some(({ to }) => beside(to).length > 1)) held.push({ a, b, metal });
  }
  for (const { a, b, metal } of held) {
    mol.setBondType(b, Molecule.cBondTypeMetalLigand);
    sigma.set(a, sigma.get(a)! - 1);
    stateValence(metal, -1);
  }
  const role = new Map([...sigma].map(([a, s]) => [a, roleOf(mol.getAtomicNo(a), mol.getAtomCharge(a), s)]));
  const doubles = new Set<number>(), seen = new Set<number>();
  for (const start of ring.keys()) {
    if (seen.has(start)) continue;
    // (each ring system on its own)
    const part = [start];
    seen.add(start);
    for (let h = 0; h < part.length; h++) for (const { to } of ring.get(part[h])!) if (!seen.has(to)) { seen.add(to); part.push(to); }
    const open = part.filter((a) => role.get(a) !== 'never');
    // (a B takes one only where the ring has no pattern without it: borabenzene, not borole, borazine or azaborine)
    const pattern = doublesOf(open.filter((a) => mol.getAtomicNo(a) !== 5 || role.get(a) === 'always')) ?? doublesOf(open);
    if (!pattern) throw new Error(NO_PATTERN);
    for (const b of pattern.doubles) doubles.add(b);
    // (an N with no double bond is bonded to its metal in place of a hydrogen, as in pyrrolylzinc)
    for (const a of pattern.leftOut) {
      const m = mol.getAtomicNo(a) === 7 ? toMetal.get(a)?.find(({ b }) => !mol.getBondOrder(b)) : undefined;
      if (!m) continue;
      mol.setBondType(m.b, Molecule.cBondTypeSingle);
      stateValence(m.metal, 1);
    }
  }
  for (const b of delocalized) mol.setBondType(b, doubles.has(b) ? Molecule.cBondTypeDouble : Molecule.cBondTypeSingle);
  return mol;

  /** A metal's valence as the file gives it, if it does, which counts its ordinary bonds and not its coordination bonds. */
  function stateValence(metal: number, change: number): void {
    const valence = mol.getAtomAbnormalValence(metal);
    if (valence >= 0) mol.setAtomAbnormalValence(metal, Math.max(0, valence + change));
  }

  /** The bonds to make double so that every atom has one, but for as few of those that can go without as it takes. */
  function doublesOf(atoms: number[]): { doubles: number[]; leftOut: number[] } | null {
    // (left out first: one on a metal, then any N or B, then a charged C)
    const rank = (a: number) => (toMetal.has(a) ? 0 : mol.getAtomicNo(a) === 6 ? 2 : 1);
    const maybe = atoms.filter((a) => role.get(a) === 'maybe').sort((a, b) => rank(a) - rank(b));
    let tries = 0;
    for (let k = atoms.length % 2; k <= Math.min(maybe.length, MAX_LEFT_OUT); k += 2) {
      for (const leftOut of choices(maybe, k)) {
        if (++tries > MAX_TRIES) return null;
        const left = atoms.filter((a) => !leftOut.includes(a)), at = new Map(left.map((a, i) => [a, i]));
        const match = maximumMatching(left.map((a) => ring.get(a)!.flatMap(({ to }) => at.get(to) ?? [])));
        if (match.every((m) => m >= 0)) return { doubles: left.flatMap((a, i) => (match[i] > i ? ring.get(a)!.filter(({ to }) => to === left[match[i]]).map(({ b }) => b) : [])), leftOut };
      }
    }
    return null;
  }
}
