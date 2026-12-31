// The curved arrows that shift a ring's double bonds round by one place (benzene's two Kekulé
// forms). Found one at a time each would take the place that suits it best, one outside the ring
// and two crowded inside it. Drawn together they are all inside the ring or all outside it, all
// the same way round, so a regular ring's are the same arrow turned.

import type { Doc } from '../model';
import type { Vec } from '../geom';
import { add, DEG, dist, dot, mul, norm, perp, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { arrowPath, arrowRules, besideBond, crossings, pathClash, type PushArrow } from './mechanism';
import type { Flow } from './resonance';

/** A ring's bonds in order, `bonds[k]` from `atoms[k]` to the next atom; every other one, from the first, gives its π electrons to the bond beside it. */
export interface RingLoop { bonds: number[]; atoms: number[] }

/** The closed rings among some curved arrows whose double bonds all move one place along, and the arrows left. */
export function ringLoops(doc: Doc, flows: readonly Flow[]): { loops: RingLoop[]; rest: Flow[] } {
  const none = { loops: [], rest: [...flows] };
  // each bond between two atoms the arrows touch, with whether it gives its electrons or gets them
  const role = new Map<number, 'from' | 'to' | 'both'>(), lone = new Set<number>();
  for (const f of flows) for (const [e, r] of [[f.from, 'from'], [f.to, 'to']] as const) {
    if (e.kind === 'bond') role.set(e.id, role.has(e.id) || f.k === 1 ? 'both' : r);
    else if (e.kind === 'atom') lone.add(e.id);
  }
  const on = new Map<number, number[]>();
  for (const id of role.keys()) { const b = doc.bonds.get(id); if (!b) return none; for (const a of [b.a1, b.a2]) on.set(a, [...on.get(a) ?? [], id]); }
  const loops: RingLoop[] = [], used = new Set<number>(), seen = new Set<number>();
  for (const [first, r] of role) {
    if (r !== 'from' || seen.has(first)) continue;
    const bonds: number[] = [], atoms: number[] = [];
    let at = doc.bonds.get(first)!.a1, bond = first, whole = false;
    while (!seen.has(bond)) {
      seen.add(bond);
      const b = doc.bonds.get(bond)!, next = b.a1 === at ? b.a2 : b.a1, two = on.get(next)!;
      bonds.push(bond); atoms.push(at);
      if (role.get(bond) !== (bonds.length % 2 ? 'from' : 'to') || two.length !== 2 || lone.has(next)) break;
      at = next; bond = two[0] === bond ? two[1] : two[0];
      whole = bond === first;
    }
    if (whole && bonds.length >= 6 && bonds.length % 2 === 0) { loops.push({ bonds, atoms }); for (const id of bonds) used.add(id); }
  }
  return { loops, rest: flows.filter((f) => !(f.from.kind === 'bond' && used.has(f.from.id))) };
}

/** How far round each arrow turns: in the angle between its two bonds, and round the back of it. */
const TURN = 160 * DEG, WIDE = 200 * DEG;
/** An arrow this much in the way of something (pathClash), or this near another of its ring's, is blocked. */
const BLOCKED = 0.3;
/** Two of a ring's arrows nearer than this (in bond lengths) crowd each other. */
const APART = 0.2;

/**
 * A ring's arrows: on the side Settings say, whichever way round is clearer, or on the other side
 * where substituents are in the way there. Where neither side is clear all the way round (a fused
 * ring's outline has a bond ending in it on both sides), each arrow is on the side that is clear for it.
 */
export function ringArrows(doc: Doc, m: Measure, loop: RingLoop): PushArrow[] {
  const n = loop.bonds.length, L = doc.style.bondLength;
  const at = loop.atoms.map((id): Vec => doc.atoms.get(id)!);
  // (twice the ring's area, signed by which way round its atoms are listed: which side of each bond is inside)
  const area = at.reduce((t, p, k) => { const q = at[(k + 1) % n]; return t + p.x * q.y - q.x * p.y; }, 0);
  const spots = loop.bonds.map((id, k) => {
    const p = at[k], q = at[(k + 1) % n], u = norm(sub(q, p)), into = mul(perp(sub(q, p)), Math.sign(area) || 1);
    // (from the middle between its atoms, not of the line left beside a nitrogen's letter, or the ring's arrows differ and meet)
    const mid = (v: Vec): Vec => add(v, mul(u, dist(p, q) / 2 - dot(sub(v, p), u)));
    const two = besideBond(doc, m, id).map((x) => ({ way: x.way, start: mid(x.start), head: mid(x.head) }));
    const inside = two.reduce((x, y) => (dot(y.way, into) > dot(x.way, into) ? y : x));
    return { into, inside, outside: two.find((x) => x !== inside)! };
  });
  type Side = 'inside' | 'outside';
  type Made = { r: PushArrow; line: Vec[]; clash: number };
  /** The arrow from bond k to the next one that way round, and how much is in its way. */
  const arrow = (k: number, way: 1 | -1, side: Side): Made => {
    const to = (k + way + n) % n, tail = spots[k][side].start, head = spots[to][side].head;
    // (it bows into the ring, or away from it, and goes the long way round an atom that is in between: a benzene's from outside, one of a larger ring's dents from inside)
    const shared = at[way > 0 ? to : k], bow = mul(add(norm(spots[k].into), norm(spots[to].into)), side === 'inside' ? 1 : -1);
    const round = dot(sub(shared, mul(add(at[k], at[(k + 1) % n]), 0.5)), bow) > 0;
    const sweep = (round ? WIDE : TURN) * (dot(bow, perp(norm(sub(head, tail)))) > 0 ? -1 : 1);
    const r: PushArrow = { tail, head, sweep, start: { kind: 'bond', id: loop.bonds[k] }, end: { kind: 'bond', id: loop.bonds[to] }, ...(dist(tail, head) < 0.8 * L ? { small: true } : {}) };
    const line = arrowPath(r, 28), own = new Set([k, to].flatMap((x) => [loop.atoms[x], loop.atoms[(x + 1) % n]]));
    return { r, line, clash: pathClash(doc, m, line.slice(1, -1), tail, head, own, { bond: true }) + crossings(doc, own, line) };
  };
  let best: PushArrow[] = [], least = Infinity;
  const weigh = (all: Made[]): void => {
    let clash = Math.max(...all.map((x) => x.clash));
    all.forEach((x, i) => { const near = Math.min(...all[(i + 1) % all.length].line.flatMap((p) => x.line.map((q) => dist(p, q)))) / (APART * L); if (near < 1) clash = Math.max(clash, BLOCKED + 1 - near); });
    if (clash < least - 1e-6) { least = clash; best = all.map((x) => x.r); }
  };
  const firsts = loop.bonds.flatMap((_, k) => (k % 2 ? [] : [k])), ways = [1, -1] as const;
  const [first, other]: Side[] = arrowRules.ring === 'outside' ? ['outside', 'inside'] : ['inside', 'outside'];
  for (const side of [first, other]) {
    for (const way of ways) weigh(firsts.map((k) => arrow(k, way, side)));
    if (least < BLOCKED) return best;
  }
  for (const way of ways) weigh(firsts.map((k) => { const x = arrow(k, way, first), y = x.clash < BLOCKED ? x : arrow(k, way, other); return y.clash < x.clash ? y : x; }));
  return best;
}
