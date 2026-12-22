// Practice: is a structure someone drew a resonance structure of another, and if not, why not?

import type { Doc } from '../model';
import { elementWord, gradeOne, readLewis, reasonFor, type Lewis, type Resonance } from './resonance';
import type { Flow } from './resonance';

export interface Verdict {
  ok: boolean;
  /** One or two sentences for the student. */
  text: string;
  /** The structure of the list it is, when it is one of them. */
  match?: number;
  /** The atoms of the drawn attempt to look at. */
  atoms: number[];
}

/** Pairs each atom of the starting structure with the attempt's: by the copy's own ids where they are known, else as they are bonded. */
export type AtomMap = ReadonlyMap<number, number>;

/** Say whether the structure `attempt` (its atoms named by `map`) is a resonance structure of `r`. */
export function checkAttempt(r: Resonance, attempt: Doc, map: AtomMap): Verdict {
  const { base, frame: f } = r;
  const no = (text: string, atoms: number[] = []): Verdict => ({ ok: false, text, atoms });
  const back = new Map([...map].map(([a, b]) => [b, a]));
  const word = (id: number) => { const i = f.at.get(id); return i === undefined ? 'atom' : elementWord(f.sites[i].z); };

  // the same atoms, in the same places, with the same σ bonds
  const lost = [...base.atoms.keys()].filter((id) => !attempt.atoms.has(map.get(id) ?? -1));
  if (lost.length) return no(`${lost.length > 1 ? 'Some atoms are' : `A ${word(lost[0])} is`} missing. Resonance structures have the same atoms; only electrons move.`);
  const own = new Set<number>(map.values());
  const added = [...own].flatMap((id) => attempt.neighbors(id).map((n) => n.id)).filter((id) => !own.has(id));
  if (added.length) return no('There is an atom the first structure doesn’t have. Resonance structures have the same atoms; only electrons move.', [...new Set(added)]);
  for (const [a, b] of map) {
    const p = base.atoms.get(a)!, q = attempt.atoms.get(b)!;
    if (p.z !== q.z && !p.label && !q.label) return no(`This atom was ${elementWord(p.z)}. Atoms don’t change in resonance; only electrons move.`, [b]);
  }
  for (const b of base.bonds.values()) {
    if (!attempt.bondBetween(map.get(b.a1)!, map.get(b.a2)!)) return no('A single bond is broken. Only π bonds and lone pairs move; every single bond stays.', [map.get(b.a1)!, map.get(b.a2)!]);
  }
  for (const b of attempt.bonds.values()) {
    const p = back.get(b.a1), q = back.get(b.a2);
    if (p !== undefined && q !== undefined && !base.bondBetween(p, q)) return no('There is a new single bond. Resonance never joins atoms that weren’t bonded.', [b.a1, b.a2]);
  }

  const read = readLewis(r, attempt, map);
  if (read === null) return no('Draw it with single, double and triple bonds.');
  const { s, hydrogens, charges, unread } = read;
  // (a carbon with five bonds has fewer electrons to give than it has bonds, so it can't be counted)
  const five = unread.filter((id) => { const a = attempt.atoms.get(id)!; return !a.label && a.z >= 5 && a.z <= 9 && attempt.bondOrderSum(id) > 4; });
  if (five.length) return no(`${cap(an(elementWord(attempt.atoms.get(five[0])!.z)))} here has ${attempt.bondOrderSum(five[0]) === 5 ? 'five' : 'more than four'} bonds, so more than eight electrons. When a new π bond forms, another bond or lone pair has to give way.`, five);
  if (unread.length) return no('This atom’s label can’t be read. Keep the labels as they were.', unread);
  // five bonds before anything else: it is the usual slip
  const at = (sites: number[]) => sites.map((i) => map.get(f.sites[i].id)!);
  const over = f.sites.flatMap((x, i) => s.shell[i] > x.limit && s.shell[i] > 8 && x.z >= 5 && x.z <= 9 ? [i] : []);
  if (over.length) return no(`${cap(an(elementWord(f.sites[over[0]].z)))} here has more than eight electrons. When a new π bond forms, another bond or lone pair has to give way.`, at(over));
  // hydrogens: the usual sign of a charge left out
  const h = hydrogens.filter((x) => x.now !== x.was);
  const total = charges.reduce((t, q) => t + q, 0);
  if (h.length) {
    const x = h[0], n = (k: number) => `${k} hydrogen${k === 1 ? '' : 's'}`;
    const moved = h.length > 1 && h.reduce((t, y) => t + y.now - y.was, 0) === 0;
    return no(moved ? `A hydrogen has moved, which makes this a tautomer, not a resonance structure. If you left out the charges, add them: this ${word(x.id)} had ${n(x.was)}.`
      : `This ${word(x.id)} had ${n(x.was)} and now has ${n(x.now)}. Hydrogens stay put in resonance: check its charge.`, [map.get(x.id)!]);
  }
  if (total !== f.charge) return no(`The charges add up to ${signed(total)}, but the first structure’s add up to ${signed(f.charge)}. The total never changes.`);
  if (s.electrons !== f.drawn.nb.reduce((t, n) => t + n, 0) + 2 * f.drawn.pi.reduce((t, n) => t + n, 0)) return no('The number of electrons has changed. Count the lone pairs, π bonds and unpaired electrons in both.');

  const verdict = gradeOne(r, s);
  if ('fault' in verdict) {
    const { rule, sites } = verdict.fault, x = elementWord(f.sites[sites[0]].z), atoms = at(sites);
    switch (rule) {
      case 'octet': case 'negative': return no(`${cap(an(x))} here has more than eight electrons. When a new π bond forms, another bond or lone pair has to give way.`, atoms);
      case 'six': return no(`${cap(an(x))} here has only six electrons. An atom this electronegative is never left short of an octet.`, atoms);
      case 'bredt': return no('This puts a double bond at a bridgehead, where the p orbitals can’t line up (Bredt’s rule).', atoms);
      case 'strain': return no('This needs two double bonds in a line, or a triple bond, inside a small ring. The ring can’t be that straight.', atoms);
      case 'like': return no('Two atoms next to each other have the same charge, so this structure hardly contributes.', atoms);
      default: return no(`${cap(an(x))} here has a charge of ${signed(charges[sites[0]])}. Spread the charges out: one per atom at most.`, atoms);
    }
  }
  if (verdict.same) return no('This is the structure you started from. Move a lone pair or a π bond.');
  if (verdict.match !== undefined) return { ok: true, match: verdict.match, atoms: [], text: reasonFor(r.list[verdict.match]) };
  if (!verdict.reached) return no('The electrons are counted right, but no set of curved arrows leads here. Check that each lone pair that moves is next to a π bond or an empty orbital, and not at a right angle to it.');
  if (verdict.good) return { ok: true, atoms: [], text: 'This is a valid resonance structure, as good as the major ones in the list.' };
  return { ok: true, atoms: [], text: 'This is a valid resonance structure, but a less important one than those in the list.' };
}

const signed = (n: number): string => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
const an = (word: string): string => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
const cap = (t: string): string => t[0].toUpperCase() + t.slice(1);

/** The first arrow towards a structure, in words. */
export function hintFor(r: Resonance, flows: readonly Flow[]): string {
  const f = r.frame;
  const site = (id: number) => elementWord(f.sites[f.at.get(id)!].z);
  const bond = (id: number) => { const l = f.links.find((x) => x.id === id)!; return `${SYMBOL(f.sites[l.i].z)}–${SYMBOL(f.sites[l.j].z)}`; };
  // (the arrow that starts from an atom says most; in a ring's shift there is none)
  const x = flows.find((y) => y.from.kind === 'atom') ?? flows[0];
  if (!x) return 'Look for a lone pair next to a π bond.';
  const what = x.k === 1 ? (x.from.kind === 'atom' ? `the unpaired electron on ${site(x.from.id)}` : 'one electron of a π bond') : x.from.kind === 'atom' ? `a lone pair on ${site(x.from.id)}` : x.from.kind === 'bond' ? `the π bond of a ${bond(x.from.id).replace('–', '=')} bond` : 'a pair of electrons';
  const to = x.to.kind === 'bond' ? `into the ${bond(x.to.id)} bond next to it` : x.to.kind === 'atom' ? `onto ${site(x.to.id)}` : 'over';
  return `Move ${what} ${to}${flows.length > 1 && x.from.kind === 'atom' ? ', then see what has to give way' : ''}.`;
}
const SYMBOL = (z: number): string => ({ 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 34: 'Se', 35: 'Br', 53: 'I' } as Record<number, string>)[z] ?? 'X';

/**
 * Which atom of `attempt` stands for each of the starting structure's, by how they are bonded:
 * for a structure drawn from nothing. Null when the two don't have the same skeleton.
 */
export function matchAtoms(base: Doc, attempt: Doc): Map<number, number> | null {
  const from = [...base.atoms.keys()], to = [...attempt.atoms.keys()];
  if (from.length !== to.length || base.bonds.size !== attempt.bonds.size || !from.length) return null;
  const deg = (d: Doc, id: number) => (d.adj.get(id) ?? []).length;
  const same = (a: number, b: number) => { const p = base.atoms.get(a)!, q = attempt.atoms.get(b)!; return p.z === q.z && (p.label ?? '') === (q.label ?? '') && deg(base, a) === deg(attempt, b); };
  // atoms in an order where each is bonded to one before it, so a wrong start is found out early
  const order = [from.reduce((a, b) => deg(base, b) > deg(base, a) ? b : a)], seen = new Set(order);
  for (let k = 0; k < order.length; k++) for (const n of base.neighbors(order[k])) if (!seen.has(n.id)) { seen.add(n.id); order.push(n.id); }
  if (order.length !== from.length) return null;
  const map = new Map<number, number>(), used = new Set<number>();
  let work = 0;
  const go = (k: number): boolean => {
    if (k === order.length) return true;
    if (++work > 50_000) return false;
    const a = order[k], near = base.neighbors(a).map((n) => n.id).filter((id) => map.has(id));
    const pool = near.length ? attempt.neighbors(map.get(near[0])!).map((n) => n.id) : to;
    for (const b of pool) {
      if (used.has(b) || !same(a, b) || near.some((n) => !attempt.bondBetween(map.get(n)!, b))) continue;
      map.set(a, b); used.add(b);
      if (go(k + 1)) return true;
      map.delete(a); used.delete(b);
    }
    return false;
  };
  return go(0) ? map : null;
}

export type { Lewis };
