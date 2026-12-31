// Repeat brackets put round their atoms again after a structure is laid out afresh (Clean Up Structure).
// Moving a structure takes its brackets along (move-structure.ts), but a new layout moves each atom its own
// way, so brackets left or merely shifted can come to enclose other atoms, and the structure would be
// another compound: CH3-[CH2]4-CH3 read as propane.

import { Doc, type Atom, type Bond, type Shape } from '../model';
import type { Vec } from '../geom';
import { add, crosses, dist, distToSegment, dot, mul, sub } from '../geom';
import { heldGroups, repeatBracketsOf, type HeldGroup } from './move-structure';
import { isHidden } from '../live/visible';
import { keptRepeatGroups, lipDirection, repeatGroupOf, repeatGroups, visibleRepeatGroups, type RepeatGroup } from './polymer';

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
  if ([...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat)) for (const g of keptRepeatGroups(doc)) out.set(g.label.id, `${out.has(g.label.id) ? `${out.get(g.label.id)}/` : ''}${g.other.id}:${reading(doc, g)}`);
  return out;
}
/**
 * For a command that draws atoms where these are (Expand Label), called before it: gives what to call after, which marks the repeat
 * brackets unsettled when a pair that went round none of them, an empty one say, holds other atoms now.
 */
export function othersBrackets(doc: Doc, atoms: ReadonlySet<number>): () => void {
  const held = () => new Map([...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat) ? keptRepeatGroups(doc).map((g) => [`${g.label.id} ${g.other.id}`, g.inner] as const) : []);
  const was = [...held()].filter(([, inner]) => !inner.some((id) => atoms.has(id)));
  return () => {
    const now = was.length ? held() : null;
    if (now && was.some(([k, inner]) => { const it = now.get(k); return !!it && (it.length !== inner.length || it.some((id) => !inner.includes(id))); })) markBracketsUnsettled(doc);
  };
}
/** Whether every pair holds what it held at `was` (repeatReadings). */
export function sameRepeats(doc: Doc, was: ReadonlyMap<number, string>): boolean {
  const now = was.size ? repeatReadings(doc) : was;
  return now.size === was.size && [...was].every(([id, text]) => now.get(id) === text);
}

/**
 * The drawing without its hidden brackets where some show, or null: a hidden one lying on one that shows is paired in its place among
 * them all (polymer.ts, visibleRepeatGroups), so the ones that show are placed by themselves too.
 */
function withoutHidden(doc: Doc): Doc | null {
  const brackets = [...doc.shapes.values()].filter((s) => s.kind === 'bracket'), hidden = brackets.filter(isHidden);
  if (!hidden.length || hidden.length === brackets.length) return null;
  const out = new Doc();
  out.loadFrom(doc);
  out.bulk(() => { for (const s of hidden) out.removeShape(s.id); });
  return out;
}

/** A bracket's spine with its middle at c, h to each side, its lips pointing along v. */
const spineAt = (c: Vec, h: number, v: Vec): Spine => { const d = { x: v.y * h, y: -v.x * h }; return [sub(c, d), add(c, d)]; };

/** Every atom of the structures some atoms are in. */
function structuresOf(doc: Doc, ids: number[]): Set<number> {
  const out = new Set<number>();
  for (const id of ids) if (!out.has(id)) for (const x of doc.fragmentOf(id)) out.add(x);
  return out;
}

/**
 * Places to try for a group's brackets (the labeled one, the other), the likeliest first. `stay`: those of its atoms it had before.
 * `skip`: whether no brackets this way round can do, told by the region every pair of them goes round (a point: is it in there).
 */
function* places(before: Doc, after: Doc, g: RepeatGroup, nested: Vec[], stay = g.inner, skip?: (within: (p: Vec) => boolean) => boolean): Generator<[Spine, Spine]> {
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
    const least = 0.25 * L - 1e-6;
    if (skip?.((p) => { const t = dot(p, v), u = dot(p, w); return t > t1 - least && t < t2 + least && u > s1 - least && u < s2 + least; })) continue;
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
  const seen = withoutHidden(doc);
  if (!seen) return relaidAmong(doc, layouts);
  // (a layout that one of the two leaves out moves no bracket of the other: bounded, as each turn leaves out at least one)
  // bounded: `use` is a smaller list each time round, or the loop ends
  for (let use = layouts; ;) {
    const all = relaidAmong(doc, use), shown = relaidAmong(seen, all.layouts);
    if (shown.layouts.length === use.length || !shown.layouts.length) return { layouts: shown.layouts, brackets: shown.layouts.length ? new Map([...all.brackets, ...shown.brackets]) : new Map<number, Ends>(), left: layouts.length - shown.layouts.length };
    use = shown.layouts;
  }
}
/** relaidWithBrackets for the pairs that all of the drawing's brackets make among themselves. */
function relaidAmong<T extends Relaid>(doc: Doc, layouts: T[]): { layouts: T[]; brackets: Map<number, Ends>; left: number } {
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

/** The bonds between these atoms, in the order they were drawn. */
function bondsAmong(doc: Doc, atoms: ReadonlySet<number>): Bond[] {
  const among = (b: Bond) => atoms.has(b.a1) && atoms.has(b.a2);
  if (4 * atoms.size > doc.atoms.size) return [...doc.bonds.values()].filter(among);
  return [...new Set([...atoms].flatMap((id) => doc.adj.get(id) ?? []))].sort((p, q) => p - q).map((id) => doc.bonds.get(id)!).filter(among);
}

/** A drawing's repeat groups as bracketedCopy reads them: once for all the copies made of it. */
export const readRepeats = (doc: Doc): { groups: HeldGroup[]; brackets: ReturnType<typeof repeatBracketsOf> } => ({ groups: heldGroups(doc), brackets: repeatBracketsOf(doc) });

/** Some of a drawing's atoms with the bonds between them, and these shapes, as a drawing of their own (ids kept). */
function partOf(doc: Doc, atoms: ReadonlySet<number>, shapes: Iterable<Shape> = []): Doc {
  const out = new Doc();
  out.style = { ...doc.style };
  out.bulk(() => {
    for (const id of atoms) { const a = doc.atoms.get(id); if (a) out.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of bondsAmong(doc, atoms)) out.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const s of shapes) out.addShape(structuredClone(s));
  });
  return out;
}

/** Some atoms with those of every structure that shares a pair of repeat brackets with them (a polymer's counter-ions). */
export function heldWith(doc: Doc, atoms: ReadonlySet<number>, groups = heldGroups(doc)): Set<number> {
  const out = new Set(atoms);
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
export function bracketedCopy(doc: Doc, some: ReadonlySet<number>, /** The drawing's repeat groups, where many copies are made of it. */ read = readRepeats(doc)): Doc | null {
  const atoms = heldWith(doc, some, read.groups), ids = read.brackets(atoms);
  if (!ids.length) return null;
  return partOf(doc, atoms, ids.map((id) => doc.shapes.get(id)!));
}

/** Which of these bonds (each named by its two atoms) cross which of a group's brackets. */
function sides(doc: Doc, g: RepeatGroup, only?: ReadonlySet<string>): string {
  // (the last: those that go in or out past the ends of the brackets, across neither)
  const lists: string[][] = [[], [], []];
  for (const { bond } of g.crossing) {
    const b = doc.bonds.get(bond)!, name = b.a1 < b.a2 ? `${b.a1}-${b.a2}` : `${b.a2}-${b.a1}`;
    if (only && !only.has(name)) continue;
    const k = g.spines.findIndex((x) => crosses(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, ...x));
    lists[k < 0 ? 2 : k].push(name);
  }
  const [a, b, past] = lists.map((l) => l.sort().join());
  return [...[a, b].sort(), past].join('|');
}

/**
 * The atoms a group's brackets go round once bonds have changed (a mechanism step's product, `after`): what came away
 * from the repeat unit without a bond on through the brackets (a leaving group) is outside, and what is now bonded to it and to
 * nothing outside (the nucleophile that took its place) is inside. A counter-ion the leaving group is now bonded to goes with it.
 * `unsure`: it is bonded to a repeat unit of another pair of brackets (`others`): each pair keeps to its own atoms, as
 * neither unit is a group on the other, and how the two repeat is for the person to say.
 */
function innerAfter(before: Doc, after: Doc, g: RepeatGroup, others: readonly RepeatGroup[] = []): { inner: number[]; unsure: boolean } {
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
  const gone = new Set(g.inner.filter((id) => !out.has(id)));
  const ion = (id: number) => [...before.fragmentOf(id)].every((x) => inner.has(x));
  if (gone.size) for (const id of [...out]) {
    if (!out.has(id) || !ion(id)) continue;
    const now = [...after.fragmentOf(id)];
    if (now.some((x) => gone.has(x)) && now.every((x) => !out.has(x) || ion(x))) for (const x of now) if (out.delete(x)) gone.add(x);
  }
  // (one group inside the other is no crossing of two repeat units)
  const apart = new Set<number>();
  for (const o of others) if (o !== g && !o.inner.every((id) => inner.has(id)) && !(o.inner.length > inner.size && g.inner.every((id) => o.inner.includes(id)))) for (const id of o.inner) if (!inner.has(id)) apart.add(id);
  let unsure = false;
  // (what is newly bonded to it, a piece at a time)
  for (const id of [...out]) for (const n of after.neighbors(id)) {
    if (out.has(n.id) || gone.has(n.id) || before.bondBetween(id, n.id) || before.fragmentOf(id).has(n.id)) continue;
    if (apart.has(n.id)) { unsure = true; continue; }
    const from = before.fragmentOf(id), piece = new Set([n.id]), stack = [n.id];
    let outside = false;
    while (stack.length) for (const m of after.neighbors(stack.pop()!)) {
      if (from.has(m.id)) { if (!out.has(m.id)) outside = true; } else if (!piece.has(m.id)) { piece.add(m.id); stack.push(m.id); }
    }
    if (!outside) for (const m of piece) out.add(m);
  }
  return { inner: [...out], unsure };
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
  /** Atoms of `after` that are no part of it, only near (another molecule on the page): kept out of the brackets where that can be. */
  beside?: ReadonlySet<number>;
  /** Other brackets near them. */
  brackets?: readonly Shape[];
}

/**
 * Where the repeat brackets of `before` (a bracketedCopy) go with its atoms where `after` has them: round the same atoms,
 * across the same bonds (or, where `after` has other bonds, those innerAfter tells). `left`: how many groups have no place that
 * keeps those (a turn that puts the chain's atoms one over another); their brackets go with the middle of the atoms they enclosed,
 * or, where only what is `beside` them is in the way, round their own atoms and that. `unsure`: how many are bonded to another
 * pair's repeat unit now.
 */
export function bracketsAt(before: Doc, after: Doc, how: BracketsAt = {}): { ends: Map<number, Ends>; left: number; unsure: number } {
  const all = bracketsAmong(before, after, how), seen = withoutHidden(before);
  if (!seen) return all;
  // (those that show go where the structure reads right: a hidden one's place comes after theirs)
  const shown = bracketsAmong(seen, after, { ...how, brackets: how.brackets?.filter((s) => !isHidden(s)) });
  return { ends: new Map([...all.ends, ...shown.ends]), left: Math.max(all.left, shown.left), unsure: Math.max(all.unsure, shown.unsure) };
}
/** bracketsAt for the pairs that all of the brackets of `before` make among themselves. */
function bracketsAmong(before: Doc, after: Doc, how: BracketsAt): { ends: Map<number, Ends>; left: number; unsure: number } {
  const now = partOf(after, new Set(after.atoms.keys()), [...before.shapes.values(), ...(how.brackets ?? [])]), L = after.style.bondLength;
  // (the innermost first: a bracket round another group goes round its brackets too)
  const beside = how.beside ?? new Set<number>(), all = repeatGroups(before);
  const groups = all.map((g) => {
    const { inner: held, unsure } = innerAfter(before, now, g, all), inner = held.filter((id) => now.atoms.has(id)), set = new Set(inner), stay = g.inner.filter((id) => set.has(id));
    const kept = new Set(g.crossing.map((c) => before.bonds.get(c.bond)!).filter((b) => now.bondBetween(b.a1, b.a2)).map((b) => (b.a1 < b.a2 ? `${b.a1}-${b.a2}` : `${b.a2}-${b.a1}`)));
    return { g, inner, stay, kept, unsure, set, atoms: structuresOf(now, inner), want: sides(before, g, kept) };
  }).filter((x) => x.stay.length).sort((a, b) => a.inner.length - b.inner.length);
  type Item = (typeof groups)[number];
  const put = ({ g }: Item, [a, b]: [Spine, Spine]) => now.bulk(() => { now.updateShape(g.label.id, endsOf(a)); if (g.other !== g.label) now.updateShape(g.other.id, endsOf(b)); });
  /** What the brackets go round now: the right atoms only, those and some of what is beside them, or others. */
  const holds = (x: Item): 'own' | 'more' | false => {
    const got = repeatGroupOf(now, now.shapes.get(x.g.label.id)!);
    if (!got || got.other.id !== x.g.other.id) return false;
    const own = got.inner.filter((id) => !beside.has(id));
    if (own.length !== x.set.size || !own.every((id) => x.set.has(id)) || sides(now, got, x.kept) !== x.want) return false;
    return own.length === got.inner.length ? 'own' : 'more';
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
    // (the first place with the right atoms of its own in it but something beside them too, or, turned, lying on an atom: for when there is no better)
    let more: [Spine, Spine] | null = null, tight: [Spine, Spine] | null = null;
    const at = (place: [Spine, Spine] | null, clear = true): boolean => {
      if (!place) return false;
      put(x, place);
      const got = holds(x);
      if (got === 'own' && clear) return true;
      if (got === 'own') tight ??= place; else if (got) more ??= place;
      return false;
    };
    const first = shifted(x);
    // (where they are beside their atoms already, however near)
    if ((x.stay.every((id) => dist(sub(now.atoms.get(id)!, before.atoms.get(id)!), sub(now.atoms.get(x.stay[0])!, before.atoms.get(x.stay[0])!)) < 1e-6) || room(x, first)) && at(first)) return true;
    const turned = slant(x);
    if (how.turned && turned && at(turned, room(x, turned))) return true;
    if (!how.quick) {
      const nested = settled.filter((s) => s.inner.size < x.set.size && [...s.inner].every((id) => x.set.has(id))).flatMap((s) => s.ends);
      const outside = [...now.atoms.values()].filter((a) => !x.set.has(a.id)), own = outside.filter((a) => !beside.has(a.id)), others = outside.filter((a) => beside.has(a.id));
      const skip = (within: (p: Vec) => boolean) => own.some(within) || (!!more && others.some(within));
      for (const place of places(before, now, { ...x.g, inner: x.inner }, nested, x.stay, skip)) if (room(x, place) && at(place)) return true;
      if (!how.turned && turned && at(turned, room(x, turned))) return true;
    }
    if (tight) { put(x, tight); return true; }
    put(x, more ?? first);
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
  for (const x of groups) if (holds(x) !== 'own') failed.add(x);
  const ends = new Map<number, Ends>();
  for (const { g } of groups) for (const s of [g.label, g.other]) ends.set(s.id, endsOf(spineOf(now.shapes.get(s.id)!)));
  return { ends, left: failed.size, unsure: groups.filter((x) => x.unsure).length };
}

/** Drawings whose repeat brackets followBrackets could not put round the right atoms alone (or can't tell which those are). */
const unsettled = new WeakSet<Doc>();
let unsettledTimes = 0;
/** How often that has happened, for a command that changes drawings kept in slides, cells or documents: more than before it means one of them. */
export const timesUnsettled = (): number => unsettledTimes;
/** Say that a drawing's repeat brackets may not go round the right atoms now, for a command that puts brackets round atoms of its own (drawCopies). */
export function markBracketsUnsettled(doc: Doc): void {
  unsettled.add(doc);
  unsettledTimes++;
}

/** Whether that happened in this drawing since it was last asked, for the command that did it to say so (BRACKETS_UNSETTLED). */
export const bracketsUnsettled = (doc: Doc): boolean => unsettled.delete(doc);
export const BRACKETS_UNSETTLED = 'Check the repeat brackets: they may not go round the right atoms now.';

/** What is on the page near some atoms and brackets, as far as those brackets could reach: other atoms, and other repeat brackets. */
function besides(doc: Doc, own: Doc, before: Doc): { atoms: Set<number>; brackets: Shape[] } {
  const L = doc.style.bondLength;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, reach = 0;
  for (const a of own.atoms.values()) { x1 = Math.min(x1, a.x); y1 = Math.min(y1, a.y); x2 = Math.max(x2, a.x); y2 = Math.max(y2, a.y); }
  for (const s of before.shapes.values()) reach = Math.max(reach, dist(...spineOf(s)));
  // (and as far as the brackets stand from their atoms, a pair drawn wide)
  const was = [...before.atoms.values()];
  let u1 = Infinity, v1 = Infinity, u2 = -Infinity, v2 = -Infinity;
  for (const a of was) { u1 = Math.min(u1, a.x); v1 = Math.min(v1, a.y); u2 = Math.max(u2, a.x); v2 = Math.max(v2, a.y); }
  if (was.length) for (const s of before.shapes.values()) for (const p of spineOf(s)) reach = Math.max(reach, u1 - p.x, p.x - u2, v1 - p.y, p.y - v2);
  reach += 2 * L;
  const near = (p: Vec) => p.x > x1 - reach && p.x < x2 + reach && p.y > y1 - reach && p.y < y2 + reach;
  const atoms = new Set<number>(), brackets: Shape[] = [];
  for (const a of doc.atoms.values()) if (!own.atoms.has(a.id) && near(a)) atoms.add(a.id);
  for (const s of doc.shapes.values()) if (s.kind === 'bracket' && !before.shapes.has(s.id) && spineOf(s).some(near)) brackets.push(s);
  return { atoms, brackets };
}

/**
 * Puts the repeat brackets of `before` (a bracketedCopy; null: none) round their atoms where `doc` has them now, and round nothing else
 * on the page where that can be. Call inside an edit. Gives how many groups no place keeps; bracketsUnsettled tells of those afterwards.
 */
export function followBrackets(doc: Doc, before: Doc | null, how?: BracketsAt): number {
  if (!before) return 0;
  // (the atoms the brackets were read with, and what is bonded to them now)
  const own = partOf(doc, structuresOf(doc, [...before.atoms.keys()].filter((id) => doc.atoms.has(id))));
  const { atoms: beside, brackets } = besides(doc, own, before);
  const { ends, left, unsure } = bracketsAt(before, beside.size ? partOf(doc, new Set([...own.atoms.keys(), ...beside])) : own, { ...how, beside, brackets });
  for (const [id, e] of ends) if (doc.shapes.has(id)) doc.updateShape(id, e);
  if (how?.quick) return left;
  // (or another structure's brackets go round atoms that came to them)
  const into = brackets.some((s) => { const g = repeatGroupOf(doc, s); return !!g && (before.shapes.has(g.other.id) || g.inner.some((id) => own.atoms.has(id))); });
  if (left || unsure || into) { unsettled.add(doc); unsettledTimes++; }
  return left;
}

/**
 * Puts the repeat brackets of structures just resized (`before`: a bracketedCopy of each from before; `was`: repeatReadings then)
 * round their own atoms again, where they have come to hold others: made bigger, they can reach round an atom of a structure
 * beside theirs. bracketsUnsettled tells of any no place keeps. Call inside an edit.
 */
export function refitBrackets(doc: Doc, before: readonly Doc[], was: ReadonlyMap<number, string>): void {
  if (!before.length) return;
  const now = repeatReadings(doc);
  for (const d of before) if ([...d.shapes.keys()].some((id) => was.has(id) && was.get(id) !== now.get(id))) followBrackets(doc, d);
}

/**
 * Puts right the repeat brackets of `before` (a bracketedCopy) just resized with their atoms, where they have come to hold others: a
 * little less high where that is enough, else as followBrackets puts them. Call inside an edit.
 */
export function keepRepeats(doc: Doc, before: Doc): void {
  if (withoutHidden(before)) {
    const is = (d: Doc): string => visibleRepeatGroups(d).filter((g) => before.shapes.has(g.label.id)).map((g) => `${g.label.id}/${g.other.id}:${reading(d, g)}`).sort().join(';');
    if (is(doc) !== is(before)) { followBrackets(doc, before); return; }
  }
  for (const g of repeatGroups(before)) {
    // (the same atoms, with the same bonds through the brackets)
    const was = reading(before, g), holds = () => { const s = doc.shapes.get(g.label.id), now = s && repeatGroupOf(doc, s); return !!now && reading(doc, now) === was; };
    if (holds()) continue;
    const drawn = (g.other === g.label ? [g.label] : [g.label, g.other]).flatMap((s) => doc.shapes.get(s.id) ?? []).map((s) => ({ ...s }));
    const at = (f: number) => { for (const s of drawn) { const x = (s.x1 + s.x2) / 2, y = (s.y1 + s.y2) / 2; doc.updateShape(s.id, { x1: x + (s.x1 - x) * f, y1: y + (s.y1 - y) * f, x2: x + (s.x2 - x) * f, y2: y + (s.y2 - y) * f }); } };
    if (g.other !== g.label && [0.9, 0.8, 0.7, 0.6, 0.5].some((f) => { at(f); return holds(); })) continue;
    at(1);
    followBrackets(doc, before);
    return;
  }
}
