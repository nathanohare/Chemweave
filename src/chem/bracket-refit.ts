// Repeat brackets put round their atoms again after a structure is laid out afresh (Clean Up Structure).
// Moving a structure takes its brackets along (move-structure.ts), but a new layout moves each atom its own
// way, so brackets left or merely shifted can come to enclose other atoms, and the structure would be
// another compound: CH3-[CH2]4-CH3 read as propane.

import { Doc, type Atom, type Bond, type Shape } from '../model';
import type { Vec } from '../geom';
import { add, crosses, dist, distToSegment, dot, mul, sub } from '../geom';
import { repeatBracketsOf } from './move-structure';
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

/** A bracket's spine with its middle at c, h to each side, its lips pointing along v. */
const spineAt = (c: Vec, h: number, v: Vec): Spine => { const d = { x: v.y * h, y: -v.x * h }; return [sub(c, d), add(c, d)]; };

/** Every atom of the structures some atoms are in. */
function structuresOf(doc: Doc, ids: number[]): Set<number> {
  const out = new Set<number>();
  for (const id of ids) if (!out.has(id)) for (const x of doc.fragmentOf(id)) out.add(x);
  return out;
}

/** Places to try for a group's brackets (the labeled one, the other), the likeliest first. */
function* places(before: Doc, after: Doc, g: RepeatGroup, nested: Vec[]): Generator<[Spine, Spine]> {
  const L = after.style.bondLength, now = g.inner.map((id) => after.atoms.get(id)!);
  // moved with the atoms they enclose, as they were
  const shift = mul(g.inner.reduce((t, id, i) => add(t, sub(now[i], before.atoms.get(id)!)), { x: 0, y: 0 }), 1 / now.length);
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
  const all = repeatGroups(doc).filter((g) => g.inner.length).sort((a, b) => a.inner.length - b.inner.length);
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

/**
 * Some atoms as they are drawn, with their bonds and the repeat brackets that go with them (ids kept), taken before each
 * atom is given a place of its own (a 3-D turn, a chair, a swung side). Null when no brackets go with them.
 */
export function bracketedCopy(doc: Doc, atoms: ReadonlySet<number>): Doc | null {
  const ids = repeatBracketsOf(doc)(atoms);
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

/**
 * Where the repeat brackets of `before` (a bracketedCopy) go now that its atoms are at `at`: round the same atoms, across
 * the same bonds. Where no place of a group's brackets keeps those (a turn that puts the chain's atoms one over another),
 * they go with the middle of the atoms they enclosed.
 */
export function bracketsAt(before: Doc, at: (id: number) => Vec | undefined): Map<number, Ends> {
  const atoms: Relaid['atoms'] = [];
  for (const a of before.atoms.values()) { const p = at(a.id); if (p) atoms.push([a.id, { x: p.x, y: p.y }]); }
  const fit = relaidWithBrackets(before, [{ atoms, bonds: [] }]);
  if (!fit.left) return fit.brackets;
  const out = new Map<number, Ends>();
  for (const g of repeatGroups(before)) {
    if (!g.inner.length) continue;
    const d = mul(g.inner.reduce((t, id) => { const a = before.atoms.get(id)!; return add(t, sub(at(id) ?? a, a)); }, { x: 0, y: 0 }), 1 / g.inner.length);
    for (const s of [g.label, g.other]) out.set(s.id, { x1: s.x1 + d.x, y1: s.y1 + d.y, x2: s.x2 + d.x, y2: s.y2 + d.y });
  }
  return out;
}

/** Puts the repeat brackets of `before` (a bracketedCopy; null: none) round their atoms where `doc` has them now. Call inside an edit. */
export function followBrackets(doc: Doc, before: Doc | null): void {
  if (!before) return;
  for (const [id, ends] of bracketsAt(before, (a) => doc.atoms.get(a))) if (doc.shapes.has(id)) doc.updateShape(id, ends);
}
