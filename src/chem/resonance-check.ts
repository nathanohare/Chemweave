// Practice: is a structure someone drew a resonance structure of another, and if not, why not?

import { PARTIAL, type Atom, type Bond, type Doc } from '../model';
import { atomLabelGraph } from './labels';
import { visibleRepeatGroups } from './polymer';
import { isLonePair, pairOwner, symbolShown } from './mechanism';
import { alikeFlat, alikeIn, elementWord, gradeOne, hash, readLewis, reasonFor, type Lewis, type Resonance } from './resonance';
import type { Flow } from './resonance';
import { stereoAnchor, stereoSense } from './stereo';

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
    if (p.isotope !== q.isotope) return no('This atom’s mass number has changed. Atoms don’t change in resonance; only electrons move.', [b]);
    if (p.z !== q.z && !p.label && !q.label) return no(`This atom was ${elementWord(p.z)}. Atoms don’t change in resonance; only electrons move.`, [b]);
  }
  for (const [a, b] of map) {
    const was = madeOf(base.atoms.get(a)!), now = madeOf(attempt.atoms.get(b)!);
    if (was !== null && now !== null && was !== now) return no('This atom’s label now stands for other atoms. Resonance structures have the same atoms; only electrons move.', [b]);
  }
  for (const b of base.bonds.values()) {
    if (!attempt.bondBetween(map.get(b.a1)!, map.get(b.a2)!)) return no('A single bond is broken. Only π bonds and lone pairs move; every single bond stays.', [map.get(b.a1)!, map.get(b.a2)!]);
  }
  for (const b of attempt.bonds.values()) {
    const p = back.get(b.a1), q = back.get(b.a2);
    if (p !== undefined && q !== undefined && !base.bondBetween(p, q)) return no('There is a new single bond. Resonance never joins atoms that weren’t bonded.', [b.a1, b.a2]);
  }

  const turned = [...map].find(([a, b]) => { const was = handOf(base, a, (id) => id), now = handOf(attempt, b, (id) => back.get(id) ?? -1); return was * now < 0 && !twoAlike(r, a); });
  if (turned) return no('This stereocenter now points the other way, which makes it another molecule. Wedges stay as they are in resonance.', [turned[1]]);

  // (a bond that is double in the first structure, also where it is single in this one: the atoms stay where they are)
  const flipped = [...base.bonds.values()].find((b) => {
    if (!holdsSides(base, b)) return false;
    const was = sideOf(base, b.a1, b.a2, (id) => id, (p, q) => alikeIn(r, p, q)), now = was && sideOf(attempt, map.get(b.a1)!, map.get(b.a2)!, (id) => back.get(id) ?? -1);
    return was * now < 0;
  });
  if (flipped) return no('The groups on this double bond have changed sides, which makes it another molecule (E and Z). Nothing rotates about a double bond in resonance; only electrons move.', [map.get(flipped.a1)!, map.get(flipped.a2)!]);

  // (and one that leaves the sides unsaid — a wavy bond on it or beside it, or a group drawn in line
  // with it — says less than the structure it came from, whether the bond is still double or not)
  const unsaid = [...base.bonds.values()].find((b) => {
    if (!holdsSides(base, b)) return false;
    const was = sideOf(base, b.a1, b.a2, (id) => id, (p, q) => alikeIn(r, p, q));
    return was !== 0 && sideOf(attempt, map.get(b.a1)!, map.get(b.a2)!, (id) => back.get(id) ?? -1) === 0;
  });
  if (unsaid) return no('This drawing doesn\u2019t say which side the groups on this bond are on (a wavy bond, or a group drawn in line with it, says neither), and the structure you started from does (E or Z). Nothing rotates about a double bond in resonance; draw the groups where they were, on plain bonds.', [map.get(unsaid.a1)!, map.get(unsaid.a2)!]);

  const read = readLewis(r, attempt, map);
  if (read === null) return no('Draw it with single, double and triple bonds.');
  const { s, hydrogens, charges, unread } = read;
  // (a carbon with five bonds has fewer electrons to give than it has bonds, so it can't be counted)
  const five = unread.filter((id) => { const a = attempt.atoms.get(id)!; return !a.label && a.z >= 5 && a.z <= 9 && attempt.bondOrderSum(id) > 4; });
  if (five.length) return no(`${cap(an(elementWord(attempt.atoms.get(five[0])!.z)))} here has ${attempt.bondOrderSum(five[0]) === 5 ? 'five' : 'more than four'} bonds, so more than eight electrons. When a new π bond forms, another bond or lone pair has to give way.`, five);
  // (drawn as an element: its bonds and charge don't go together, C⁺ or B with four bonds)
  // (a bond or a radical that isn't read is said whether the atom carries a label or not: the label
  // is not what stands in the way)
  const odd = unread.filter((id) => !attempt.atoms.get(id)!.label);
  if (unread.length) {
    const here = odd.length ? odd : unread;
    const a = attempt.atoms.get(here[0])!, on = (attempt.adj.get(a.id) ?? []).map((b) => attempt.bonds.get(b)!);
    if (on.some((b) => b.display === 'dative' || b.display === 'ionic')) return no('The electrons of a dative or ionic bond aren’t counted here. Draw it as a single bond with its charges.', here);
    // (a bond drawn as a partial one, which says no number of electrons)
    if (on.some((b) => b.order === PARTIAL)) return no('The electrons of a partial bond aren’t counted here. Draw each bond as a single, double or triple bond.', here);
    // (a label leaves the atom's own number at carbon, so it is named as an atom, not as an element)
    if (a.radical === 'triplet') return no(`${a.label ? 'This atom' : cap(an(elementWord(a.z)))} with two unpaired electrons isn’t read here. A resonance structure has as many unpaired electrons as the one it starts from.`, here);
    if (!a.label) return no(`${cap(an(elementWord(a.z)))} can’t have these bonds with ${a.charge ? 'this charge' : 'no charge'}. Check its charge and its bonds.`, here);
    return no('This atom’s label can’t be read. Keep the labels as they were.', here);
  }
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
    // (an atom whose hydrogens are its label's isn't counted above, so no number is given for it)
    const label = base.atoms.get(x.id)!.label || attempt.atoms.get(map.get(x.id)!)!.label;
    if (label && !moved) return no(`The hydrogens on this ${word(x.id)} have changed. Hydrogens stay put in resonance: check its label and charge.`, [map.get(x.id)!]);
    return no(moved ? `A hydrogen has moved, which makes this a tautomer, not a resonance structure.${label ? '' : ` If you left out the charges, add them: this ${word(x.id)} had ${n(x.was)}.`}`
      : `This ${word(x.id)} had ${n(x.was)} and now has ${n(x.now)}. Hydrogens stay put in resonance: check its charge.`, [map.get(x.id)!]);
  }
  if (total !== f.charge) return no(`The charges add up to ${signed(total)}, but the first structure’s add up to ${signed(f.charge)}. The total never changes.`);
  if (s.electrons !== f.drawn.nb.reduce((t, n) => t + n, 0) + 2 * f.drawn.pi.reduce((t, n) => t + n, 0)) return no('The number of electrons has changed. Count the lone pairs, π bonds and unpaired electrons in both.');

  // (a pair drawn on an atom whose bonds and charge leave no room for it: the one that moved, not taken off)
  const pairs = new Map<number, number>();
  for (const x of attempt.shapes?.values() ?? []) { const id = isLonePair(x) && symbolShown(attempt, x) ? pairOwner(attempt, x) : null; if (id !== null) pairs.set(id, (pairs.get(id) ?? 0) + 1); }
  const spare = f.sites.findIndex((x, i) => 2 * (pairs.get(map.get(x.id)!) ?? 0) > s.nb[i]);
  if (spare >= 0) {
    const drawn = 2 * pairs.get(at([spare])[0])!, n = s.shell[spare] - s.nb[spare] + drawn;
    return no(`${cap(an(elementWord(f.sites[spare].z)))} here has ${n} electrons with the lone pair${drawn > 2 ? 's' : ''} drawn on it. A pair that has become a bond is no longer a lone pair: delete it.`, at([spare]));
  }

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
  if (verdict.either) return { ok: true, atoms: [], text: `This is a valid resonance structure. ${verdict.either}` };
  return { ok: true, atoms: [], text: 'This is a valid resonance structure, but a less important one than those in the list.' };
}

/** The atoms other than hydrogen a label (or an atom without one) stands for, an R group among them by its name, and how they are joined, whatever its charge and hydrogens; null for a label that can't be read. */
function madeOf(a: Atom): string | null {
  if (!a.label) return `${a.z}/${a.isotope}`;
  const g = atomLabelGraph(a, 1);
  // (R1 on its own is the whole label, less a charge)
  const only = g?.atoms.length === 1 ? a.label.replace(/[+\-−⁺⁻]$/, '') : undefined;
  if (!g?.atoms.length || g.atoms.some((x) => x.dummy && !(x.generic ?? only))) return null;
  // (deuterium and tritium are other atoms than hydrogen: CD3 is no CH3)
  const heavyH = (i: number) => g.bonds.flatMap((b) => b.a === i ? [b.b] : b.b === i ? [b.a] : []).flatMap((k) => g.atoms[k].z === 1 && g.atoms[k].iso ? [g.atoms[k].iso] : []).sort().join(',');
  const heavy = g.atoms.flatMap((x, i) => x.z !== 1 ? [i] : []), word = (i: number) => `${heavyH(i) && `${heavyH(i)}:`}${g.atoms[i].dummy ? g.atoms[i].generic ?? only : g.atoms[i].z}/${g.atoms[i].iso ?? (i ? 0 : a.isotope)}`;
  if (heavy.length < 2) return word(heavy[0] ?? 0);
  // (each atom told apart by what is round it, further out each time; the first is the one that joins)
  let mark = g.atoms.map((x, i) => `${word(i)}${x.aromatic ? 'ar' : ''}${i ? '' : '*'}`);
  for (let round = 0; round < Math.min(8, g.atoms.length); round++) {
    const around = g.atoms.map((): string[] => []);
    for (const b of g.bonds) if (g.atoms[b.a].z !== 1 && g.atoms[b.b].z !== 1) { around[b.a].push(`${b.order}${mark[b.b]}`); around[b.b].push(`${b.order}${mark[b.a]}`); }
    mark = mark.map((m, i) => hash(`${m}(${around[i].sort().join(' ')})`));
  }
  return heavy.map((i) => mark[i]).sort().join(' ');
}

/** Are two neighbors of an atom on one ring with it: joined by a way round that isn't through it? */
function linked(d: Doc, at: number, p: number, q: number): boolean {
  const seen = new Set([at, p]), todo = [p];
  // bounded: each atom is put in the list once
  for (let k = 0; k < todo.length; k++) for (const n of d.neighbors(todo[k])) if (!seen.has(n.id)) { if (n.id === q) return true; seen.add(n.id); todo.push(n.id); }
  return false;
}

/**
 * Has an atom two groups that are alike, a CH's two methyls or the two ways round a cyclohexyl ring: no stereocenter, so a wedge to one of them says nothing? Not where a
 * wedge or an H-dot stands on an atom of either group, or one has a double bond that is E or Z: either can make them two forms of one group.
 */
function twoAlike(r: Resonance, id: number): boolean {
  const { base } = r, near = base.neighbors(id).map((n) => n.id);
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    if (!alikeFlat(r, near[i], near[j])) continue;
    const seen = new Set([id, near[i]]), arms = [near[i]];
    // bounded: each atom is put in the list once
    for (let k = 0; k < arms.length; k++) for (const n of base.neighbors(arms[k])) if (!seen.has(n.id)) { seen.add(n.id); arms.push(n.id); }
    // (a ring that is the same both ways round, a cyclohexanecarboxylate's: its atoms are the arms of both)
    const from = arms.length;
    const ring = seen.has(near[j]);
    if (!ring) { seen.add(near[j]); arms.push(near[j]); }
    // bounded: as above, for the other group
    for (let k = from; k < arms.length; k++) for (const n of base.neighbors(arms[k])) if (!seen.has(n.id)) { seen.add(n.id); arms.push(n.id); }
    // (two chains drawn the same with other numbers on their repeat brackets are two groups: brackets round one part of these atoms and not another)
    const all = new Set([id, ...arms]);
    if (visibleRepeatGroups(base).some((g) => { const held = g.inner.filter((x) => all.has(x)).length; return held && held < all.size; })) continue;
    // (round a ring, a double bond or a spiro atom across it holds the mirror image: 4-methylcyclohexylideneacetate, whose ring carbons there are alike)
    const spiro = (x: number) => { const n = base.neighbors(x).map((m) => m.id); return n.length === 4 && n.every((p) => n.some((q) => q !== p && linked(base, x, p, q))); };
    const sided = (x: number) => (base.adj.get(x) ?? []).some((bid) => { const b = base.bonds.get(bid)!; return holdsSides(base, b) && !!sideOf(base, b.a1, b.a2, (n) => n, (p, q) => alikeFlat(r, p, q) && !(ring && linked(base, base.bondBetween(b.a1, p) ? b.a1 : b.a2, p, q))); });
    // (and the bridge of a tropane or a bicyclo[3.1.1]heptane is on one side of the ring: an sp3 carbon in the ring by three of its bonds, whose other hydrogen or group has a side)
    const bridged = (x: number) => { const n = base.neighbors(x).map((m) => m.id); return n.length > 2 && base.bondOrderSum(x) === n.length && n.filter((p) => n.some((q) => q !== p && linked(base, x, p, q))).length > 2; };
    if (!arms.some((x) => base.atoms.get(x)!.hDot || handOf(base, x, (n) => n) || sided(x) || ring && (spiro(x) || bridged(x)))) return true;
  }
  return false;
}

/**
 * Which way round a stereocenter's wedges put its neighbors: 1 or −1, taken in the order of `name`; 0 where no wedge or
 * hash starts at it or its shape doesn't say.
 */
function handOf(d: Doc, id: number, name: (id: number) => number): number {
  const c = d.atoms.get(id)!, bonds = (d.adj.get(id) ?? []).map((b) => d.bonds.get(b)!);
  if (bonds.length < 3 || bonds.length > 4 || c.z !== 15 && c.z !== 16 && bonds.some((b) => b.order !== 1)) return 0;
  let said = false;
  const v = bonds.map((b) => {
    const n = b.a1 === id ? b.a2 : b.a1, a = d.atoms.get(n)!, far = Math.hypot(a.x - c.x, a.y - c.y) || 1;
    const sense = stereoAnchor(d, b) === id ? stereoSense(b) : null, z = sense === 'up' ? 1 : sense === 'down' ? -1 : 0;
    if (z) said = true;
    return { k: name(n), x: (a.x - c.x) / far, y: (a.y - c.y) / far, z };
  }).sort((p, q) => p.k - q.k);
  if (!said) return 0;
  // (four: seen from the last; three: the hydrogen not drawn is opposite them)
  const o = v.length === 4 ? v[3] : { x: 0, y: 0, z: 0 }, [p, q, s] = v.slice(0, 3).map((u) => ({ x: u.x - o.x, y: u.y - o.y, z: u.z - o.z }));
  const det = p.x * (q.y * s.z - q.z * s.y) - p.y * (q.x * s.z - q.z * s.x) + p.z * (q.x * s.y - q.y * s.x);
  return Math.abs(det) < 0.1 ? 0 : Math.sign(det);
}

/** Drawn as either way up? */
const wavy = (b: Bond | null | undefined): boolean => b?.display === 'wavy' || b?.display === 'wavyWedge';

/** Is this a double bond with an E and a Z (not wavy, nor one of a cumulene's)? */
const holdsSides = (d: Doc, b: Bond): boolean => b.order === 2 && !wavy(b) && [b.a1, b.a2].every((id) => (d.adj.get(id) ?? []).every((o) => o === b.id || d.bonds.get(o)!.order < 2));

/**
 * Which side of the bond between `a` and `b` their groups are on, taken by the lowest `name` at each end: 1 the same side,
 * −1 opposite sides; 0 where one end has no group, two that are alike (`alike`) or only one of its two hydrogens drawn, or the drawing doesn't say (a wavy bond, a group in line).
 */
function sideOf(d: Doc, a: number, b: number, name: (id: number) => number, alike: (p: number, q: number) => boolean = () => false): number {
  const p = d.atoms.get(a)!, q = d.atoms.get(b)!, x = q.x - p.x, y = q.y - p.y, long = Math.hypot(x, y) || 1;
  let side = wavy(d.bondBetween(a, b)) ? 0 : 1;
  for (const [at, other] of [[p, b], [q, a]] as const) {
    const near = d.neighbors(at.id).filter((n) => n.id !== other);
    if (!near.length || near.length > 2 || near.some((n) => wavy(d.bondBetween(at.id, n.id))) || near.length === 2 && alike(near[0].id, near[1].id)) return 0;
    // (=CH2 with one of its hydrogens drawn; an N's one hydrogen has two places)
    if (near.length === 1 && near[0].z === 1 && !near[0].isotope && !near[0].label && at.z === 6 && !at.charge && !at.label) return 0;
    const off = near.map((n) => ({ k: name(n.id), v: (x * (n.y - at.y) - y * (n.x - at.x)) / (long * (Math.hypot(n.x - at.x, n.y - at.y) || 1)) })).sort((u, v) => u.k - v.k);
    if (Math.abs(off[0].v) < 0.2 || off[1] && off[0].v * off[1].v > 0) return 0;
    side *= Math.sign(off[0].v);
  }
  return side;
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
  const what = x.k === 1 ? (x.from.kind === 'atom' ? `${f.drawn.nb[f.at.get(x.from.id)!] % 2 ? 'the unpaired electron' : 'one electron of a lone pair'} on ${site(x.from.id)}` : 'one electron of a π bond') : x.from.kind === 'atom' ? `a lone pair on ${site(x.from.id)}` : x.from.kind === 'bond' ? `the π bond of a ${bond(x.from.id).replace('–', '=')} bond` : 'a pair of electrons';
  const to = x.to.kind === 'bond' ? `into the ${bond(x.to.id)} bond next to it` : x.to.kind === 'atom' ? `onto ${site(x.to.id)}` : 'over';
  return `Move ${what} ${to}${flows.length > 1 && x.from.kind === 'atom' ? ', then see what has to give way' : ''}.`;
}
const SYMBOL = (z: number): string => ({ 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 34: 'Se', 35: 'Br', 53: 'I' } as Record<number, string>)[z] ?? 'X';

/**
 * Which atom of `attempt` stands for each of the starting structure's, by how they are bonded:
 * for a structure drawn from nothing. Null when the two don't have the same skeleton.
 */
export function matchAtoms(base: Doc, attempt: Doc, /** Told of each way they match, until it says one will do. */ takes: (map: ReadonlyMap<number, number>) => boolean = () => true): Map<number, number> | null {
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
    if (k === order.length) return takes(map);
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

/** The most ways of pairing a redrawn structure's like atoms that are looked at. */
const MAX_WAYS = 200;

/**
 * The verdict on a structure drawn from nothing (`own`: it alone; `attempt`: the drawing it is in). Its two like atoms, a
 * carboxylate's oxygens, can each stand for either of the first structure's: the pairing that lies the most as the
 * first structure does is taken, and where that one is no resonance structure, any that is. One laid just over the first structure
 * is that structure again.
 */
export function checkRedrawn(r: Resonance, attempt: Doc, own: Doc): Verdict | null {
  const { base } = r, L = base.style.bondLength || 14.4;
  const mid = (d: Doc) => { let x = 0, y = 0; for (const a of d.atoms.values()) { x += a.x; y += a.y; } return { x: x / d.atoms.size, y: y / d.atoms.size }; };
  const p = mid(base), q = mid(own), ways: { map: Map<number, number>; off: number }[] = [];
  matchAtoms(base, own, (map) => {
    let off = 0;
    for (const [a, b] of map) { const u = base.atoms.get(a)!, v = own.atoms.get(b)!; off = Math.max(off, Math.hypot(u.x - p.x - v.x + q.x, u.y - p.y - v.y + q.y)); }
    ways.push({ map: new Map(map), off });
    return ways.length >= MAX_WAYS;
  });
  if (!ways.length) return null;
  ways.sort((a, b) => a.off - b.off);
  const first = checkAttempt(r, attempt, ways[0].map);
  if (first.ok || ways[0].off < 0.3 * L) return first;
  for (const w of ways.slice(1)) { const v = checkAttempt(r, attempt, w.map); if (v.ok) return v; }
  return first;
}

export type { Lewis };
