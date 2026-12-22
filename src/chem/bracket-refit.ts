// Repeat brackets put round their atoms again after a structure is laid out afresh (Clean Up Structure).
// Moving a structure takes its brackets along (move-structure.ts), but a new layout moves each atom its own
// way, so brackets left or merely shifted can come to enclose other atoms, and the structure would be
// another compound: CH3-[CH2]4-CH3 read as propane.

import { Doc, type Atom, type Bond, type Shape } from '../model';
import type { Vec } from '../geom';
import { add, crosses, dist, distToSegment, dot, mul, sub } from '../geom';
import { heldGroups, repeatBracketsOf } from './move-structure';
import { lipDirection, repeatGroupOf, repeatGroups, type RepeatGroup } from './polymer';

/** A structure's new layout: its atoms' places, and what else changes on its atoms and bonds. */
export interface Relaid { atoms: [number, Partial<Atom>][]; bonds: [number, Partial<Bond>][] }

type Spine = [Vec, Vec];
type Ends = Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>;
const endsOf = ([p, q]: Spine): Ends => ({ x1: p.x, y1: p.y, x2: q.x, y2: q.y });
const spineOf = (s: Ends): Spine => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];

/** Which atoms a group encloses and which bonds cross which of its brackets, as text to compare: the two brackets are alike. */
function reading(doc: Doc, g: RepeatGroup): string {
  const sides: number[][] = [[], [], []];
  for (const { bond } of g.crossing) {
    const b = doc.bonds.get(bond)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    const k = g.spines.findIndex(([c, d]) => crosses(p, q, c, d));
    sides[k < 0 ? 2 : k].push(bond);
  }
  const [a, b, neither] = sides.map((s) => s.sort((x, y) => x - y).join());
  return [[...g.inner].sort((x, y) => x - y).join(), ...[a, b].sort(), neither].join('|');
}

/** What every numbered pair of repeat brackets holds, an empty pair too, by its labeled bracket: to tell whether a move changed any of it (sameRepeats). */
export function repeatReadings(doc: Doc): Map<number, string> {
  const out = new Map<number, string>();
  if ([...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat)) for (const g of repeatGroups(doc)) out.set(g.label.id, `${g.other.id}:${reading(doc, g)}`);
  return out;
}
/** Whether every pair holds what it held at `was` (repeatReadings). */
export function sameRepeats(doc: Doc, was: ReadonlyMap<number, string>): boolean {
  const now = was.size ? repeatReadings(doc) : was;
  return now.size === was.size && [...was].every(([id, text]) => now.get(id) === text);
}

/** A bracket's spine with its middle at c, h to each side, its lips pointing along v. */
const spineAt = (c: Vec, h: number, v: Vec): Spine => { const d = { x: v.y * h, y: -v.x * h }; return [sub(c, d), add(c, d)]; };

/** Every atom of the structures some atoms are in. */
function structuresOf(doc: Doc, ids: number[]): Set<number> {
  const out = new Set<number>();
  for (const id of ids) if (!out.has(id)) for (const x of doc.fragmentOf(id)) out.add(x);
  return out;
}

/** Places to try for a group's brackets (the labeled one, the other), the likeliest first. `stay`: those of its atoms it had before. */
function* places(before: Doc, after: Doc, g: RepeatGroup, nested: Vec[], stay = g.inner): Generator<[Spine, Spine]> {
  const L = after.style.bondLength, now = g.inner.map((id) => after.atoms.get(id)!);
  // moved with the atoms they enclose, as they were
  const shift = mul(stay.reduce((t, id) => add(t, sub(after.atoms.get(id)!, before.atoms.get(id)!)), { x: 0, y: 0 }), 1 / stay.length);
  const moved = (s: Shape): Spine => spineOf(s).map((p) => add(p, shift)) as Spine;
  yield [moved(g.label), moved(g.other)];
  // else set round the atoms' new places, the labeled one on the side it was on if that can be, else turned
  const v0 = lipDirection(g.label), tall = dist(...spineOf(g.label)) / 2;
  const pts = [...now, ...nested];
  const gaps = [0.5, 0.35, 0.6, 0.25, 0.7];
  for (let k = 0; k <= 24; k++) {
    const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12), cos = Math.cos(turn), sin = Math.sin(turn);
    const v = { x: v0.x * cos - v0.y * sin, y: v0.x * sin + v0.y * cos }, w = { x: -v.y, y: v.x };
    const ts = pts.map((p) => dot(p, v)), ss = pts.map((p) => dot(p, w));
    const t1 = Math.min(...ts), t2 = Math.max(...ts), s1 = Math.min(...ss), s2 = Math.max(...ss), s = (s1 + s2) / 2;
    const at = (t: number): Vec => add(mul(v, t), mul(w, s));
    const halves = [0.5, 0.35, 0.25].map((pad) => (s2 - s1) / 2 + pad * L);
    for (const h of [Math.max(tall, halves[0]), ...halves]) for (const g1 of gaps) for (const g2 of gaps) {
      if (g.label === g.other) {
        // (a pair drawn as one shape is 0.6 as wide as it is tall)
        const wide = t2 - t1 + (g1 + g2) * L, half = Math.max(h, wide / 1.2), left = (t1 + t2) / 2 - 0.6 * half;
        const one = spineAt(at(left), half, v);
        yield [one, one];
      } else yield [spineAt(at(t1 - g1 * L), h, v), spineAt(at(t2 + g2 * L), h, mul(v, -1))];
    }
  }
}

/**
 * New layouts put in with the repeat brackets round the same atoms as before: the layouts to use (one whose
 * repeat group no place of its brackets would keep is left out, so that structure stays as drawn rather than
 * become another compound) and where the brackets go. A layout that puts atoms inside the brackets of a structure
 * that stays, or was left out, is left out too. The drawing itself isn't changed.
 */
export function relaidWithBrackets<T extends Relaid>(doc: Doc, layouts: T[]): { layouts: T[]; brackets: Map<number, Ends>; left: number } {
  const none = { layouts, brackets: new Map<number, Ends>(), left: 0 };
  if (![...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat)) return none;
  // (the innermost first: a bracket round another group goes round its brackets too)
  // (an empty pair too: it stays, and an atom that came inside it would be repeated)
  const all = repeatGroups(doc).sort((a, b) => a.inner.length - b.inner.length);
  const L = doc.style.bondLength;
  let use = layouts;
  // bounded: every turn drops at least one layout, and it ends with none left
  for (;;) {
    const moving = new Set(use.flatMap((l) => l.atoms.map(([id]) => id)));
    // (with every atom of the structures it is in: one from further along can come to lie inside too)
    const held = all.map((g) => ({ g, atoms: structuresOf(doc, g.inner) }));
    const groups = held.filter(({ atoms }) => [...atoms].some((id) => moving.has(id)));
    // (the brackets of a structure that stays aren't moved, but what moves may not come inside them)
    const still = held.filter((h) => !groups.includes(h)).map(({ g }) => g);
    if (!moving.size || !held.length) return { ...none, layouts: use, left: layouts.length - use.length };
    const after = new Doc();
    after.loadFrom(doc);
    after.bulk(() => {
      for (const l of use) { for (const [id, p] of l.atoms) after.updateAtom(id, p); for (const [id, p] of l.bonds) after.updateBond(id, p); }
    });
    const put = (g: RepeatGroup, [a, b]: [Spine, Spine]) => after.bulk(() => { after.updateShape(g.label.id, endsOf(a)); if (g.other !== g.label) after.updateShape(g.other.id, endsOf(b)); });
    const holds = (g: RepeatGroup, want: string) => {
      const now = repeatGroupOf(after, after.shapes.get(g.label.id)!);
      return !!now && now.other.id === g.other.id && reading(after, now) === want;
    };
    // (how near the brackets come to an atom, none nearer than drawn or a little of a bond)
    const near = (d: Doc, spines: Spine[], atoms: ReadonlySet<number>, enough = 0) => {
      let least = Infinity;
      // (no nearer than `enough` is all that is asked: the first atom too near answers it)
      for (const [p, q] of spines) for (const id of atoms) { least = Math.min(least, distToSegment(d.atoms.get(id)!, p, q)); if (least < enough) return least; }
      return least;
    };
    const wants = groups.map(({ g }) => reading(doc, g));
    const failed = new Set<number>();
    const settled: { inner: Set<number>; ends: Vec[] }[] = [];
    groups.forEach(({ g, atoms }, i) => {
      const inner = new Set(g.inner);
      const nested = settled.filter((s) => s.inner.size < inner.size && [...s.inner].every((id) => inner.has(id))).flatMap((s) => s.ends);
      const room = Math.min(0.15 * L, 0.9 * near(doc, [spineOf(g.label), spineOf(g.other)], atoms));
      let ok = false;
      for (const place of places(doc, after, g, nested)) {
        if (near(after, place, atoms, room) < room) continue;
        put(g, place);
        if (holds(g, wants[i])) { ok = true; break; }
      }
      if (ok) settled.push({ inner, ends: [g.label, g.other].flatMap((s) => spineOf(after.shapes.get(s.id)!)) });
      else { put(g, [spineOf(g.label), spineOf(g.other)]); for (const id of atoms) failed.add(id); }
    });
    // (a bracket set down later can face one set earlier: each is read again with all in place)
    groups.forEach(({ g, atoms }, i) => { if (!holds(g, wants[i])) for (const id of atoms) failed.add(id); });
    for (const g of still) {
      if (holds(g, reading(doc, g))) continue;
      const now = repeatGroupOf(after, after.shapes.get(g.label.id)!), was = new Set(g.inner);
      const inside = structuresOf(doc, now?.inner.filter((id) => !was.has(id)) ?? []);
      for (const id of inside) failed.add(id);
      // (or it is another structure's bracket, set down facing this one)
      if (now && now.other.id !== g.other.id) for (const o of groups) if (o.g.label.id === now.other.id || o.g.other.id === now.other.id) for (const id of o.atoms) failed.add(id);
      // (with nothing to put it down to, no layout is used: below)
      failed.add(-1);
    }
    if (!failed.size) {
      const brackets = new Map<number, Ends>();
      for (const { g } of groups) for (const s of [g.label, g.other]) { const [p, q] = spineOf(after.shapes.get(s.id)!); brackets.set(s.id, endsOf([p, q])); }
      return { layouts: use, brackets, left: layouts.length - use.length };
    }
    const next = use.filter((l) => !l.atoms.some(([id]) => failed.has(id)));
    // (a group that was in no layout's way but reads otherwise now is another's doing: nothing is laid out)
    use = next.length < use.length ? next : [];
  }
}

/** Some atoms with those of every structure that shares a pair of repeat brackets with them (a polymer's counter-ions). */
export function heldWith(doc: Doc, atoms: ReadonlySet<number>): Set<number> {
  const out = new Set(atoms), groups = heldGroups(doc);
  // (bounded: each turn adds a group's atoms, and ends when none is added)
  for (let more = groups.length > 0; more;) {
    more = false;
    for (const g of groups) if (g.inner.some((id) => out.has(id)) && !g.atoms.every((id) => out.has(id))) { for (const id of structuresOf(doc, g.atoms)) out.add(id); more = true; }
  }
  return out;
}

/**
 * Some atoms as they are drawn, with their bonds, what shares their repeat brackets (heldWith) and those brackets (ids
 * kept), taken before each atom is given a place of its own (a 3-D turn, a chair, a swung side). Null when they have no brackets.
 */
export function bracketedCopy(doc: Doc, some: ReadonlySet<number>): Doc | null {
  const atoms = heldWith(doc, some), ids = repeatBracketsOf(doc)(atoms);
  if (!ids.length) return null;
  const out = new Doc();
  out.style = { ...doc.style };
  out.bulk(() => {
    for (const id of atoms) { const a = doc.atoms.get(id); if (a) out.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2)) out.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const id of ids) out.addShape(structuredClone(doc.shapes.get(id)!));
  });
  return out;
}

/** Which of these bonds (each named by its two atoms) cross which of a group's brackets. */
function sides(doc: Doc, g: RepeatGroup, only?: ReadonlySet<string>): string {
  const lists: string[][] = [[], []];
  for (const { bond } of g.crossing) {
    const b = doc.bonds.get(bond)!, name = b.a1 < b.a2 ? `${b.a1}-${b.a2}` : `${b.a2}-${b.a1}`;
    if (only && !only.has(name)) continue;
    lists[crosses(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, ...g.spines[0]) ? 0 : 1].push(name);
  }
  return lists.map((l) => l.sort().join()).sort().join('|');
}

/**
 * The atoms a group's brackets go round once bonds have changed (a mechanism step's product, `after`): what came away
 * from the repeat unit without a bond on through the brackets (a leaving group) is outside, and what is now bonded to it and to
 * nothing outside (the nucleophile that took its place) is inside.
 */
function innerAfter(before: Doc, after: Doc, g: RepeatGroup): number[] {
  const inner = new Set(g.inner), out = new Set<number>(), done = new Set<number>();
  for (const id of g.inner) {
    if (done.has(id)) continue;
    const was = before.fragmentOf(id), left: { atoms: number[]; through: boolean }[] = [];
    for (const x of was) {
      if (done.has(x)) continue;
      const piece = [...after.fragmentOf(x)].filter((y) => was.has(y));
      for (const y of piece) done.add(y);
      if (piece.some((y) => inner.has(y))) left.push({ atoms: piece.filter((y) => inner.has(y)), through: piece.some((y) => !inner.has(y)) });
    }
    const some = left.some((p) => p.through);
    for (const p of left) if (p.through || !some) for (const y of p.atoms) out.add(y);
  }
  // (what is newly bonded to it, a piece at a time)
  for (const id of [...out]) for (const n of after.neighbors(id)) {
    if (out.has(n.id) || before.bondBetween(id, n.id) || before.fragmentOf(id).has(n.id)) continue;
    const from = before.fragmentOf(id), piece = new Set([n.id]), stack = [n.id];
    let outside = false;
    while (stack.length) for (const m of after.neighbors(stack.pop()!)) {
      if (from.has(m.id)) { if (!out.has(m.id)) outside = true; } else if (!piece.has(m.id)) { piece.add(m.id); stack.push(m.id); }
    }
    if (!outside) for (const m of piece) out.add(m);
  }
  return [...out];
}

/** How a group's atoms went from their places to their new ones, as nearly as a slant, stretch and turn of the page can say it. */
function slanted(from: Vec[], to: Vec[]): (p: Vec) => Vec {
  const mid = (l: Vec[]) => mul(l.reduce(add, { x: 0, y: 0 }), 1 / l.length), c = mid(from), d = mid(to);
  const p = from.map((q) => sub(q, c)), r = to.map((q) => sub(q, d));
  let xx = 0, xy = 0, yy = 0;
  for (const q of p) { xx += q.x * q.x; xy += q.x * q.y; yy += q.y * q.y; }
  const turn = Math.atan2(2 * xy, xx - yy) / 2, u = { x: Math.cos(turn), y: Math.sin(turn) }, v = { x: -u.y, y: u.x };
  // (where each of the two directions the atoms spread along went)
  const went = (w: Vec): Vec | null => {
    const all = p.reduce((t, q) => t + dot(q, w) ** 2, 0);
    return all < 1e-6 * (1 + xx + yy) ? null : mul(p.reduce((t, q, i) => add(t, mul(r[i], dot(q, w))), { x: 0, y: 0 }), 1 / all);
  };
  const a = went(u) ?? u, l = Math.hypot(a.x, a.y) || 1, b = went(v) ?? { x: -a.y / l, y: a.x / l };
  return (q) => { const e = sub(q, c); return add(d, add(mul(a, dot(e, u)), mul(b, dot(e, v)))); };
}

/** How to place brackets (bracketsAt). */
export interface BracketsAt {
  /** The atoms turned as one, as a sheet or a model does: the brackets turned with them are tried first. */
  turned?: boolean;
  /** Only the quick places, for a turn that is still going on. */
  quick?: boolean;
}

/**
 * Where the repeat brackets of `before` (a bracketedCopy) go with its atoms where `after` has them: round the same atoms,
 * across the same bonds (or, where `after` has other bonds, those innerAfter tells). `left`: how many groups have no place that
 * keeps those (a turn that puts the chain's atoms one over another); their brackets go with the middle of the atoms they enclosed.
 */
export function bracketsAt(before: Doc, after: Doc, how: BracketsAt = {}): { ends: Map<number, Ends>; left: number } {
  const now = new Doc(), L = before.style.bondLength;
  now.style = { ...before.style };
  now.bulk(() => {
    for (const a of after.atoms.values()) now.addAtom(a.x, a.y, a.z, structuredClone(a));
    for (const b of after.bonds.values()) now.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const s of before.shapes.values()) now.addShape(structuredClone(s));
  });
  // (the innermost first: a bracket round another group goes round its brackets too)
  const groups = repeatGroups(before).map((g) => {
    const inner = innerAfter(before, now, g).filter((id) => now.atoms.has(id)), stay = g.inner.filter((id) => now.atoms.has(id) && inner.includes(id));
    const kept = new Set(g.crossing.map((c) => before.bonds.get(c.bond)!).filter((b) => now.bondBetween(b.a1, b.a2)).map((b) => (b.a1 < b.a2 ? `${b.a1}-${b.a2}` : `${b.a2}-${b.a1}`)));
    return { g, inner, stay, kept, set: new Set(inner), atoms: structuresOf(now, inner), want: sides(before, g, kept) };
  }).filter((x) => x.stay.length).sort((a, b) => a.inner.length - b.inner.length);
  type Item = (typeof groups)[number];
  const put = ({ g }: Item, [a, b]: [Spine, Spine]) => now.bulk(() => { now.updateShape(g.label.id, endsOf(a)); if (g.other !== g.label) now.updateShape(g.other.id, endsOf(b)); });
  const holds = (x: Item) => {
    const got = repeatGroupOf(now, now.shapes.get(x.g.label.id)!);
    return !!got && got.other.id === x.g.other.id && got.inner.length === x.set.size && got.inner.every((id) => x.set.has(id)) && sides(now, got, x.kept) === x.want;
  };
  const room = (x: Item, spines: Spine[]) => { for (const [p, q] of spines) for (const id of x.atoms) if (distToSegment(now.atoms.get(id)!, p, q) < 0.15 * L) return false; return true; };
  const shifted = (x: Item): [Spine, Spine] => {
    const d = mul(x.stay.reduce((t, id) => add(t, sub(now.atoms.get(id)!, before.atoms.get(id)!)), { x: 0, y: 0 }), 1 / x.stay.length);
    return [x.g.label, x.g.other].map((s) => spineOf(s).map((p) => add(p, d)) as Spine) as [Spine, Spine];
  };
  const slant = (x: Item): [Spine, Spine] | null => {
    // (a pair drawn as one shape has its width from its height)
    if (x.g.label === x.g.other) return null;
    const ids = [...new Set([...x.stay, ...x.g.crossing.flatMap((c) => { const b = before.bonds.get(c.bond)!; return [b.a1, b.a2]; })])].filter((id) => now.atoms.has(id));
    const f = slanted(ids.map((id) => before.atoms.get(id)!), ids.map((id) => now.atoms.get(id)!));
    const o = f({ x: 0, y: 0 }), a = sub(f({ x: 1, y: 0 }), o), b = sub(f({ x: 0, y: 1 }), o), over = a.x * b.y - a.y * b.x < 0;
    // (seen from behind, its ends change over so that its lips still point inward)
    return [x.g.label, x.g.other].map((s) => { const [p, q] = spineOf(s).map(f); return over ? [q, p] : [p, q]; }) as [Spine, Spine];
  };
  const settled: { inner: Set<number>; ends: Vec[] }[] = [];
  const settle = (x: Item): boolean => {
    const at = (place: [Spine, Spine] | null) => { if (!place) return false; put(x, place); return holds(x); };
    const first = shifted(x);
    // (where they are beside their atoms already, however near)
    if ((x.stay.every((id) => dist(sub(now.atoms.get(id)!, before.atoms.get(id)!), sub(now.atoms.get(x.stay[0])!, before.atoms.get(x.stay[0])!)) < 1e-6) || room(x, first)) && at(first)) return true;
    if (how.turned && at(slant(x))) return true;
    if (!how.quick) {
      const nested = settled.filter((s) => s.inner.size < x.set.size && [...s.inner].every((id) => x.set.has(id))).flatMap((s) => s.ends);
      for (const place of places(before, now, { ...x.g, inner: x.inner }, nested, x.stay)) if (room(x, place) && at(place)) return true;
      if (!how.turned && at(slant(x))) return true;
    }
    put(x, first);
    return false;
  };
  // (none left where it was, to face one already set down)
  for (const x of groups) put(x, (how.turned && slant(x)) || shifted(x));
  const failed = new Set<Item>();
  for (const x of groups) {
    if (settle(x)) settled.push({ inner: x.set, ends: [x.g.label, x.g.other].flatMap((s) => spineOf(now.shapes.get(s.id)!)) });
    else failed.add(x);
  }
  // (a bracket set down later can face one set earlier: each is read again with all in place)
  for (const x of groups) if (!holds(x)) failed.add(x);
  const ends = new Map<number, Ends>();
  for (const { g } of groups) for (const s of [g.label, g.other]) ends.set(s.id, endsOf(spineOf(now.shapes.get(s.id)!)));
  return { ends, left: failed.size };
}

/** Puts the repeat brackets of `before` (a bracketedCopy; null: none) round their atoms where `doc` has them now. Call inside an edit. Gives how many groups no place keeps. */
export function followBrackets(doc: Doc, before: Doc | null, how?: BracketsAt): number {
  if (!before) return 0;
  // (the atoms the brackets were read with, and what is bonded to them now)
  const ids = structuresOf(doc, [...before.atoms.keys()].filter((id) => doc.atoms.has(id))), now = new Doc();
  now.style = { ...doc.style };
  now.bulk(() => {
    for (const id of ids) { const a = doc.atoms.get(id)!; now.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of doc.bonds.values()) if (ids.has(b.a1) && ids.has(b.a2)) now.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
  });
  const { ends, left } = bracketsAt(before, now, how);
  for (const [id, e] of ends) if (doc.shapes.has(id)) doc.updateShape(id, e);
  return left;
}
