// Polymer and repeat brackets: a pair of brackets round part of a structure, labeled n (a
// polymer's structural repeat unit, ChemDraw's "SRU") or a number (a group repeated that many
// times, ChemDraw's "Multiple Group"). Which atoms are inside and which bonds cross the brackets
// are worked out from where things are drawn, so moving atoms in or out changes the unit.

import { Doc, isMetalAtom, isWedge, outsideValence, type Shape, type Bond, type BondDisplay } from '../model';
import type { Rect, Vec } from '../geom';
import { perp, norm, sub, add, mul, crosses, distToSegment, inPolygon } from '../geom';
import { labelGraph } from './labels';
import { det3, type V3 } from './perspective';
import type { Held } from './held-ligand';
import { ENGINE_SKIPPED } from './client';
import { isHidden } from '../live/visible';
import { looseH } from './ring-views';
import { keepLabelEnds } from './label-ends';

/** What ties an atom to one place in the drawing (its numbers, alt text and group): not carried to a copy of it. */
export const PLACE_FIELDS = ['mapNo', 'ownNumber', 'atomNumber', 'showNumber', 'numberLabel', 'alt', 'grp', 'grpPath', 'grpName'] as const;

/**
 * A ligand's donor atom, an end of a chelate on a metal: N, O, P, S, As or Se, drawn as the
 * element or a label with it first, or last after no carbon (NH, PPh2, HN, Ph2P; not CH2OH), or
 * a carbon that isn't saturated (an aryl or alkenyl C, or a carbene C between two N, O or S). A
 * bracketed unit closed through one metal is a chelating ligand when either end is a donor
 * (Pt–CH2CH2CH2–NMe2), and a metallacycle, one bigger ring, when neither is ((CH2)n on Sn, a
 * silacycle's CH2SiMe2).
 */
function donor(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id);
  if (!a) return false;
  if (a.label && a.z !== 6) return /^(?:N|O|P|S|As|Se)(?![a-z])/.test(a.label) || (!/^C(?![a-z])/.test(a.label) && /(?:N|O|P|S|As|Se)(?:H\d*)?$/.test(a.label));
  if (a.z !== 6) return [7, 8, 15, 16, 33, 34].includes(a.z);
  const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  return bonds.some((b) => b.order !== 1) || bonds.filter((b) => [7, 8, 16].includes(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.z ?? 0)).length >= 2;
}

export interface RepeatGroup {
  /** The labeled bracket and the one facing it (the same shape for a pair drawn as one). */
  label: Shape;
  other: Shape;
  /** The label as typed: n, x, 3… */
  text: string;
  /** A number: the group is there that many times (0: no molecule's, so never weighed or drawn out). Null for a letter (a polymer). */
  count: number | null;
  /** The region between the two spines. */
  poly: Vec[];
  /** The two spines, each as two points. */
  spines: [Vec, Vec][];
  /** Atoms inside the brackets. */
  inner: number[];
  /** Bonds crossing a bracket: the bond, its atom inside, and which spine (index into `spines`). */
  crossing: { bond: number; inner: number; spine: number }[];
}

/** A repeat count read from a label: "3" is 3 and "0" is 0; "n", "x" or a range ("10-20", a polymer's length) is null. */
export function repeatCount(text: string): number | null {
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

/** A bracket's label with its charge on the line: raised (²⁺) and circled (⊕) ones as 2+ and +. */
const onLine = (text: string): string => text.trim().normalize('NFKC').replace(/[⊕⨁]/g, '+').replace(/[⊖⊝]/g, '−');

/**
 * Whether a bracket's label is an ion's charge, a radical's dot or a transition state's double dagger ([M]2+, [M]•+, [TS]‡), which
 * repeats nothing. A charge may be raised, circled or written sign first (+2), too.
 */
export const ionLabel = (text: string): boolean => {
  const t = onLine(text);
  // (the double dagger may stand before the dot or the charge, too)
  return /[+\-−–•·‡]/.test(t) && /^\d{0,2}[•·]?\d{0,2}[+\-−–]?[•·]?$|^[•·]?[+\-−–]\d{1,2}[•·]?$/.test(t.replace('‡', ''));
};

/** One of those with no charge to count: a transition state's ‡ or a radical's dot alone. */
export const isStateLabel = (text: string): boolean => ionLabel(text) && /[•·‡]/.test(text) && !/[+\-−–]/.test(onLine(text));

/** The repeat groups without every bracket that repeats nothing: an ion's charge, a radical's dot or a transition state's double dagger (ionLabel). */
export const withoutIons = (groups: readonly RepeatGroup[]): RepeatGroup[] => groups.filter((g) => !ionLabel(g.text));

const spineOf = (s: Shape): [Vec, Vec] => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];

/** The direction a bracket's lips point (to the right of its spine's direction, as ChemDraw stores them). */
export function lipDirection(s: Shape): Vec {
  const d = norm(sub({ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }));
  return { x: -d.y, y: d.x };
}

/** The bonds a bracket is drawn across, and the structure each is of (by one of its atoms); worked out once for each state of a drawing. */
interface Across { bonds: ReadonlySet<number>; structures: ReadonlySet<number> }
const across = new WeakMap<Doc, { stamp: string; of: Map<number, Across>; roots: Map<number, number> }>();
function bondsAcross(doc: Doc, s: Shape): Across {
  let memo = across.get(doc);
  if (memo?.stamp !== doc.stamp) across.set(doc, memo = { stamp: doc.stamp, of: new Map(), roots: new Map() });
  const known = memo.of.get(s.id);
  if (known) return known;
  const [p, q] = spineOf(s), bonds = new Set<number>(), structures = new Set<number>();
  const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x), y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
  for (const b of doc.bondsNear({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, Math.hypot(x2 - x1, y2 - y1) / 2 + 1)) {
    const u = doc.atoms.get(b.a1)!, v = doc.atoms.get(b.a2)!;
    if ((u.x < x1 && v.x < x1) || (u.x > x2 && v.x > x2) || (u.y < y1 && v.y < y1) || (u.y > y2 && v.y > y2) || !crosses(u, v, p, q)) continue;
    // (a hidden one is not seen to run through a bracket that shows)
    if (!isHidden(s) && (isHidden(u) || isHidden(v))) continue;
    bonds.add(b.id);
    if (!memo.roots.has(b.a1)) for (const id of doc.fragmentOf(b.a1)) memo.roots.set(id, b.a1);
    structures.add(memo.roots.get(b.a1)!);
  }
  const out = { bonds, structures };
  memo.of.set(s.id, out);
  return out;
}

/** Whether two brackets are drawn across bonds of one structure, or of none in common; undefined where either crosses no bond. */
function sameStructure(doc: Doc, a: Shape, b: Shape): boolean | undefined {
  const p = bondsAcross(doc, a).structures, q = bondsAcross(doc, b).structures;
  return p.size && q.size ? [...p].some((x) => q.has(x)) : undefined;
}

/** Whether a structure runs from the one bracket to the other, from a bond across the first, on its lips' side, to one across the second, with no bond across either between. */
function runsBetween(doc: Doc, a: Shape, b: Shape): boolean {
  const from = bondsAcross(doc, a).bonds, to = bondsAcross(doc, b).bonds;
  /** The atoms on the side of the bracket its lips point to, of the bonds across it. */
  const inside = (s: Shape, bonds: ReadonlySet<number>) => {
    const lip = lipDirection(s), ahead = (id: number) => { const at = doc.atoms.get(id)!; return (at.x - s.x1) * lip.x + (at.y - s.y1) * lip.y; };
    return [...bonds].map((id) => { const { a1, a2 } = doc.bonds.get(id)!; return ahead(a1) > ahead(a2) ? a1 : a2; });
  };
  const ends = new Set(inside(b, to)), queue = inside(a, from), seen = new Set(queue);
  // bounded: each atom is put in the queue once
  for (let i = 0; i < queue.length; i++) {
    if (ends.has(queue[i])) return true;
    for (const id of doc.adj.get(queue[i]) ?? []) {
      if (from.has(id) || to.has(id)) continue;
      const { a1, a2 } = doc.bonds.get(id)!, next = a1 === queue[i] ? a2 : a1;
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return false;
}

/**
 * Whether two brackets face each other: each on the side the other's lips point to, and side by side for some of their
 * height or, on a chain that slopes, with the chain running from the one to the other; never across two structures.
 */
function faceEachOther(doc: Doc, a: Shape, b: Shape): boolean {
  const la = lipDirection(a), lb = lipDirection(b);
  const x = (b.x1 + b.x2 - a.x1 - a.x2) / 2, y = (b.y1 + b.y2 - a.y1 - a.y2) / 2;
  const reach = (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) + Math.hypot(b.x2 - b.x1, b.y2 - b.y1)) / 2;
  if (!(la.x * lb.x + la.y * lb.y <= -0.7 && x * la.x + y * la.y > 0 && x * lb.x + y * lb.y < 0)) return false;
  if (sameStructure(doc, a, b) === false) return false;
  return Math.abs(x * la.y - y * la.x) < reach || runsBetween(doc, a, b);
}

/**
 * The brackets drawn as a pair (Shape.bracketPair), each with its other half, where both halves are there, once each, and still face each other.
 * A pair split by brackets added one at a time between its halves, a closing one and then an opening one, is two groups now: its halves pair by where they are.
 */
function drawnPairs(doc: Doc, /** The brackets to pair, where not every one in the drawing. */ among: Iterable<Shape> = doc.shapes.values()): Map<number, Shape> {
  const all = [...among], byNumber = new Map<number, Shape[]>();
  for (const s of all) {
    if (s.kind !== 'bracket' || s.pair || s.bracketPair === undefined) continue;
    const at = byNumber.get(s.bracketPair);
    if (at) at.push(s); else byNumber.set(s.bracketPair, [s]);
  }
  const pairs = [...byNumber.values()].filter(([a, b, more]) => b && !more && faceEachOther(doc, a, b)).map(([a, b]) => ({ a, b, wide: Math.hypot(a.x1 + a.x2 - b.x1 - b.x2, a.y1 + a.y2 - b.y1 - b.y2) }));
  const paired = new Set(pairs.flatMap((p) => [p.a.id, p.b.id]));
  const loose = all.filter((s) => s.kind === 'bracket' && !s.pair && !paired.has(s.id));
  const out = new Map<number, Shape>();
  // (the innermost first: one round a pair that was split has two whole groups in it)
  for (const { a, b } of pairs.sort((p, q) => p.wide - q.wide)) {
    // (a bracket on another chain, beside this one, splits nothing)
    if (loose.length > 1 && splitBetween(a, b, loose.filter((s) => sameStructure(doc, a, s) !== false))) { loose.push(a, b); continue; }
    out.set(a.id, b);
    out.set(b.id, a);
  }
  return out;
}

/** Do these brackets, those in line between a pair's halves, close a group that opens at the one half and open one that closes at the other: as many of each, a closing one with none open before it? */
function splitBetween(a: Shape, b: Shape, loose: readonly Shape[]): boolean {
  const lip = lipDirection(a), mid = { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 }, span = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) / 2;
  const along = (s: Shape) => ((s.x1 + s.x2) / 2 - mid.x) * lip.x + ((s.y1 + s.y2) / 2 - mid.y) * lip.y, end = along(b);
  const between: { at: number; turn: number }[] = [];
  for (const s of loose) {
    const at = along(s), back = lipDirection(s), turn = back.x * lip.x + back.y * lip.y;
    if (at > 0 && at < end && Math.abs(turn) >= 0.7 && Math.abs(((s.x1 + s.x2) / 2 - mid.x) * lip.y - ((s.y1 + s.y2) / 2 - mid.y) * lip.x) <= span) between.push({ at, turn });
  }
  let open = 0, least = 0;
  for (const x of between.sort((p, q) => p.at - q.at)) { open += x.turn > 0 ? 1 : -1; least = Math.min(least, open); }
  return open === 0 && least < 0;
}

/** The one structure whose bonds a bracket is drawn across, by one of its atoms; none where there is none, or more than one. */
const structureOf = (doc: Doc, s: Shape): number | undefined => { const on = bondsAcross(doc, s).structures; return on.size === 1 ? [...on][0] : undefined; };

/** Where each bracket's middle is, which way its lips point and its structure, worked out once for all that look for a partner among them (kept by their drawnPairs). */
interface Place { o: Shape; x: number; y: number; lip: Vec; structure: number | undefined }
const places = new WeakMap<ReadonlyMap<number, Shape>, { stamp: string; among: readonly Shape[] | null; list: Place[] }>();
function placesOf(doc: Doc, drawn: ReadonlyMap<number, Shape>, among: readonly Shape[] | null): Place[] {
  const known = places.get(drawn);
  if (known?.stamp === doc.stamp && known.among === among) return known.list;
  const list = [...among ?? doc.shapes.values()].filter((o) => o.kind === 'bracket').map((o): Place => ({ o, x: (o.x1 + o.x2) / 2, y: (o.y1 + o.y2) / 2, lip: lipDirection(o), structure: structureOf(doc, o) }));
  places.set(drawn, { stamp: doc.stamp, among, list });
  return list;
}

/**
 * The bracket that pairs with this one: the other half it was drawn with, while the two still face
 * each other; for one with no other half, the nearest bracket on its lips' side whose lips face back.
 */
function partner(doc: Doc, s: Shape, /** drawnPairs, where many are asked for. */ drawn = drawnPairs(doc), /** The brackets one may pair with, where not every one in the drawing. */ among: readonly Shape[] | null = null): { other: Shape; spine: [Vec, Vec] } | null {
  const [p, q] = spineOf(s);
  if (s.pair) {
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    const n = perp(norm(sub(q, p)));
    return { other: s, spine: [add(q, mul(n, l * 0.6)), add(p, mul(n, l * 0.6))] };
  }
  const half = drawn.get(s.id);
  if (half) return { other: half, spine: spineOf(half) };
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const lip = lipDirection(s);
  // Brackets facing each other along this one's line, as candidates, and the others in that line
  // that open or close a group between: the partner is the nearest facing bracket with as many
  // opening as closing between it and this one, as brackets pair in a formula. In a group drawn
  // inside another, the outer bracket faces the inner group's bracket first, and skips it
  const span = Math.hypot(q.x - p.x, q.y - p.y) / 2;
  const across = (m: Vec) => Math.abs((m.x - mid.x) * lip.y - (m.y - mid.y) * lip.x);
  const inLine: { o: Shape; at: number; opens: boolean }[] = [];
  const facing: { o: Shape; at: number }[] = [];
  const own = structureOf(doc, s);
  for (const { o, x, y, lip: back, structure } of placesOf(doc, drawn, among)) {
    // (a bracket with its own other half is neither this one's partner nor one to count between)
    if (o.id === s.id || drawn.has(o.id)) continue;
    const om = { x, y };
    const turn = back.x * lip.x + back.y * lip.y;
    const at = (x - mid.x) * lip.x + (y - mid.y) * lip.y;
    // (never one drawn across another structure's bonds)
    if (at > 0 && turn <= -0.7 && !(own !== undefined && structure !== undefined && own !== structure)) facing.push({ o, at: Math.hypot(x - mid.x, y - mid.y) });
    if (!o.pair && Math.abs(turn) >= 0.7 && across(om) <= span) inLine.push({ o, at, opens: turn < 0 });
  }
  // (the in-line brackets ahead, in order, with a running count of those that open: how many open
  // and close between this one and a candidate is then one search, not a pass over them all, so
  // a drawing with many brackets in one line isn't cubic)
  const lineOf = new Map(inLine.map((t) => [t.o, t]));
  const ahead = inLine.filter((t) => t.at > 0).sort((u, v) => u.at - v.at);
  const opensBefore = [0];
  for (const t of ahead) opensBefore.push(opensBefore[opensBefore.length - 1] + (t.opens ? 1 : 0));
  /** How many of `ahead` lie strictly nearer than `at`. */
  const nearer = (at: number): number => {
    let lo = 0, hi = ahead.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ahead[m].at < at) lo = m + 1; else hi = m; }
    return lo;
  };
  // (the nearest first; never one drawn across another structure's bonds)
  facing.sort((u, v) => u.at - v.at);
  let best: Shape | null = null, near: Shape | null = null;
  for (const c of facing) {
    const line = lineOf.get(c.o);
    // (the brackets between: ahead of this one and nearer than the candidate, the candidate itself not)
    const k = line && line.at > 0 ? nearer(line.at) : 0, balanced = !!line && opensBefore[k] === k - opensBefore[k];
    if ((near && !balanced) || sameStructure(doc, s, c.o) === false) continue;
    near ??= c.o;
    if (balanced) { best = c.o; break; }
  }
  best ??= near;
  return best ? { other: best, spine: spineOf(best) } : null;
}

/**
 * The given brackets as the pairs they belong to, each pair once: a bracket and the one facing it
 * (when that one faces it back), whether or not both were given; one alone, or one drawn as a pair,
 * by itself. The half that carries the label is last: the closing one (lips pointing back to the
 * left), as ChemDraw puts it.
 */
export function pairsOf(doc: Doc, brackets: Iterable<Shape>): Shape[][] {
  const out: Shape[][] = [];
  const seen = new Set<number>(), drawn = drawnPairs(doc);
  for (const s of brackets) {
    if (s.kind !== 'bracket' || seen.has(s.id)) continue;
    const o = partner(doc, s, drawn)?.other;
    const pair = o && o.id !== s.id && !seen.has(o.id) && partner(doc, o, drawn)?.other.id === s.id ? [s, o] : [s];
    for (const b of pair) seen.add(b.id);
    // (brackets facing up and down: the one labeled already keeps it)
    if (pair.length > 1 && (lipDirection(s).x < -0.5 || (lipDirection(pair[1]).x >= -0.5 && s.repeat && !pair[1].repeat))) pair.reverse();
    out.push(pair);
  }
  return out;
}

/** Label the pairs these brackets belong to (pairsOf), one label a pair; an empty `text` takes the label off. The brackets that carry it. Call inside an edit. */
export function labelBrackets(doc: Doc, ids: Iterable<number>, text: string): number[] {
  const picked = [...ids].map((id) => doc.shapes.get(id)).filter((s): s is Shape => !!s);
  return pairsOf(doc, picked).map((pair) => {
    const on = pair[pair.length - 1];
    // (a label moved from the other half keeps its own font size and color)
    const look = on.repeatLook ?? pair[0].repeatLook;
    for (const s of pair) if (s !== on && s.repeat) doc.updateShape(s.id, { repeat: undefined, repeatLook: undefined });
    doc.updateShape(on.id, { repeat: text || undefined, ...(text && look ? { repeatLook: look } : {}) });
    return on.id;
  });
}

/** The region between two facing brackets, from their spines: the four ends in order round it (the spines run opposite ways when facing). */
function regionOf(a: [Vec, Vec], b: [Vec, Vec]): Vec[] {
  const sameWay = (a[1].x - a[0].x) * (b[1].x - b[0].x) + (a[1].y - a[0].y) * (b[1].y - b[0].y) > 0;
  return sameWay ? [a[0], a[1], b[1], b[0]] : [a[0], a[1], b[0], b[1]];
}

/**
 * Every pair of facing brackets in the drawing, labeled or not, with the region between them. A labeled
 * bracket's pair is always the one repeatGroups counts by; two with no label are a pair only when each is
 * the other's partner, so a lone brace elsewhere doesn't take a bracket of another pair.
 */
export function bracketRegions(doc: Doc): { shapes: Shape[]; poly: Vec[] }[] {
  const brackets = [...doc.shapes.values()].filter((s) => s.kind === 'bracket');
  if (!brackets.length) return [];
  // (the pairs are looked for once, not again for each bracket)
  const drawn = drawnPairs(doc, brackets), halves = new Map<number, Shape[]>();
  for (const s of brackets) if (s.bracketPair !== undefined) { const l = halves.get(s.bracketPair); if (l) l.push(s); else halves.set(s.bracketPair, [s]); }
  const out: { shapes: Shape[]; poly: Vec[] }[] = [];
  const done = new Set<number>();
  const take = (s: Shape, pr: { other: Shape; spine: [Vec, Vec] }) => {
    for (const x of [s, pr.other]) done.add(x.id);
    out.push({ shapes: [...new Set([s, pr.other])], poly: regionOf(spineOf(s), pr.spine) });
  };
  for (const s of brackets) if (s.repeat) { const pr = partner(doc, s, drawn, brackets); if (pr) take(s, pr); }
  // (drawn as a pair with the bracket tool: its own other half, whatever else faces it)
  const known = new Map<Shape, ReturnType<typeof partner>>();
  const facing = (s: Shape) => {
    const half = s.pair || s.bracketPair === undefined ? undefined : halves.get(s.bracketPair)!.find((o) => o !== s);
    if (half) return { other: half, spine: spineOf(half) };
    let pr = known.get(s);
    if (pr === undefined) known.set(s, pr = partner(doc, s, drawn, brackets));
    return pr;
  };
  for (const s of brackets) {
    if (done.has(s.id)) continue;
    const pr = facing(s);
    if (!pr || (pr.other !== s && (done.has(pr.other.id) || facing(pr.other)?.other !== s))) continue;
    take(s, pr);
  }
  return out;
}

/**
 * The labeled repeat brackets that count for nothing, as no bracket faces them (the other half was
 * deleted, hidden, turned round or moved out of reach). A bracket with no label is only decoration, and is left out.
 */
export function unpairedRepeats(doc: Doc): Shape[] {
  const labeled = [...doc.shapes.values()].filter((s) => s.kind === 'bracket' && !s.pair && !!s.repeat?.trim());
  if (!labeled.length) return [];
  const drawn = drawnPairs(doc), shown = shownBrackets(doc);
  if (!shown) return labeled.filter((s) => !partner(doc, s, drawn));
  // (one that shows counts for nothing beside a hidden half: visibleRepeatGroups)
  const seen = drawnPairs(doc, shown);
  return labeled.filter((s) => !(isHidden(s) ? partner(doc, s, drawn) : partner(doc, s, seen, shown)));
}

/** What the Warnings panel and the Analysis panel say about a bracket of unpairedRepeats. */
export function unpairedRepeatText(s: Shape): string {
  const t = (s.repeat ?? '').trim();
  // (one marked ‡, • or 2+ repeats nothing: it has no count to miss, but its charge)
  if (ionLabel(t)) return `The bracket labeled ${t} has no partner facing it${isStateLabel(t) ? '' : ', so its charge isn\'t counted'}.`;
  return `The repeat bracket labeled ${t.length > 12 ? `${t.slice(0, 12)}…` : t} has no partner facing it, so it isn't counted.`;
}

/** An atom of each bond a bracket is drawn across: one bracket may cut more than one structure. */
export function cutBondAtoms(doc: Doc, s: Shape): number[] {
  const [p, q] = spineOf(s);
  return [...doc.bonds.values()].filter((b) => crosses(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, p, q)).map((b) => b.a1);
}

/**
 * Atoms of the structures a bracket of unpairedRepeats was drawn on: an end of each bond that runs through it,
 * or else the atom nearest its spine, no farther off than the bracket is tall. None for one that stands by itself.
 */
export function unpairedRepeatAtoms(doc: Doc, s: Shape): number[] {
  const [p, q] = spineOf(s), cut = cutBondAtoms(doc, s);
  if (cut.length) return cut;
  let best: number | null = null, far = Math.hypot(q.x - p.x, q.y - p.y);
  for (const a of doc.atoms.values()) {
    const d = distToSegment(a, p, q);
    if (d < far) { far = d; best = a.id; }
  }
  return best === null ? [] : [best];
}

/** The labeled groups these brackets make among themselves. */
function groupsAmong(doc: Doc, among: readonly Shape[]): RepeatGroup[] {
  const out: RepeatGroup[] = [];
  let drawn: Map<number, Shape> | undefined;
  for (const s of among) {
    if (!s.repeat) continue;
    const g = repeatGroupOf(doc, s, drawn ??= drawnPairs(doc, among), among);
    if (g) out.push(g);
  }
  return out;
}

const bracketsOf = (doc: Doc): Shape[] => [...doc.shapes.values()].filter((s) => s.kind === 'bracket');

/** The brackets that show, or null where none is hidden. */
function shownBrackets(doc: Doc): Shape[] | null {
  const all = bracketsOf(doc), shown = all.filter((s) => !isHidden(s));
  return shown.length < all.length ? shown : null;
}

/**
 * Every labeled repeat group in the drawing, those of hidden brackets too: which atoms each pair of brackets is round,
 * for what keeps the brackets with them (saving, moving, copying, scaling, labeling). What a structure is (its formula,
 * mass, SMILES, name, a file for another program) is read by visibleRepeatGroups.
 */
export const repeatGroups = (doc: Doc): RepeatGroup[] => groupsAmong(doc, bracketsOf(doc));

/**
 * The labeled repeat groups a structure is read with: those the brackets that show make among themselves, so a hidden
 * bracket neither repeats anything nor comes between two that show. A structure hidden itself (a ChemDraw object from
 * PowerPoint) is read with the brackets hidden with it.
 */
export function visibleRepeatGroups(doc: Doc): RepeatGroup[] {
  const shown = shownBrackets(doc);
  if (!shown) return repeatGroups(doc);
  const out = groupsAmong(doc, shown);
  if (![...doc.atoms.values()].some(isHidden)) return out;
  return out.concat(groupsAmong(doc, bracketsOf(doc).filter(isHidden)).filter((g) => g.inner.length && g.inner.every((id) => isHidden(doc.atoms.get(id)!))));
}

/**
 * The groups whose brackets stay with a structure (moved, copied, kept in the library): every one, and beside them those it is read
 * with, where a hidden bracket on top of one that shows takes its place among all of them. A bracket can be in two of these.
 */
export function keptRepeatGroups(doc: Doc): RepeatGroup[] {
  const all = repeatGroups(doc);
  if (!shownBrackets(doc)) return all;
  const pair = (g: RepeatGroup) => `${g.label.id}/${g.other.id}`, had = new Set(all.map(pair));
  return all.concat(visibleRepeatGroups(doc).filter((g) => !had.has(pair(g))));
}

/**
 * Why a group can't become one label for a repeat unit in brackets that is a part of it, or null: the label takes the unit's atoms away,
 * and with them how many times they count. One wholly within the brackets keeps its place in them.
 */
export function repeatLoss(doc: Doc, ids: ReadonlySet<number>): string | null {
  const whole = [...ids].filter((id) => doc.atoms.has(id) && !doc.atoms.get(id)!.attach);
  if (whole.length < 2) return null;
  for (const g of withoutIons(keptRepeatGroups(doc))) {
    if (g.count === 1) continue;
    const inner = new Set(g.inner);
    if (whole.some((id) => inner.has(id)) && whole.some((id) => !inner.has(id))) return 'The group holds a repeat unit in brackets, whose number a label can\'t keep. Leave the group drawn out.';
  }
  return null;
}

/** The repeat group a labeled bracket and the one facing it make (null for any other shape, or with none facing it). */
export function repeatGroupOf(doc: Doc, s: Shape, /** The brackets drawn as pairs, where they are known. */ drawn?: Map<number, Shape>, /** The brackets one may pair with, where not every one in the drawing. */ among?: readonly Shape[]): RepeatGroup | null {
  if (s.kind !== 'bracket' || !s.repeat) return null;
  const pr = partner(doc, s, drawn, among);
  if (!pr) return null;
  const a = spineOf(s), b = pr.spine;
  const poly = regionOf(a, b);
  const x1 = Math.min(...poly.map((v) => v.x)), x2 = Math.max(...poly.map((v) => v.x)), y1 = Math.min(...poly.map((v) => v.y)), y2 = Math.max(...poly.map((v) => v.y));
  const inner: number[] = [];
  for (const at of doc.atoms.values()) if (at.x >= x1 && at.x <= x2 && at.y >= y1 && at.y <= y2 && inPolygon(at, poly)) inner.push(at.id);
  const inSet = new Set(inner);
  const crossing: RepeatGroup['crossing'] = [];
  const seen = new Set<number>();
  for (const id of inner) {
    for (const bid of doc.adj.get(id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      const bond = doc.bonds.get(bid) as Bond;
      const outer = bond.a1 === id ? bond.a2 : bond.a1;
      if (inSet.has(outer)) continue;
      const p = doc.atoms.get(id)!, q = doc.atoms.get(outer)!;
      // (a hidden one is not seen to run through a bracket that shows, as in bondsAcross)
      if (!isHidden(s) && (isHidden(p) || isHidden(q))) continue;
      const spine = crosses(p, q, a[0], a[1]) ? 0 : crosses(p, q, b[0], b[1]) ? 1 : 0;
      crossing.push({ bond: bid, inner: id, spine });
    }
  }
  return { label: s, other: pr.other, text: s.repeat, count: repeatCount(s.repeat), poly, spines: [a, b], inner, crossing };
}

/**
 * The groups a text box's middle is in, each repeating it: the group whose region it is in, and those round that
 * one. In brackets that lie across each other, with atoms of their own (two units side by side, their brackets
 * drawn over one another), it is one unit's, as an atom is: the one whose middle is nearest.
 */
export function groupsRound(groups: readonly RepeatGroup[], p: Vec): RepeatGroup[] {
  const at = groups.filter((g) => inPolygon(p, g.poly));
  if (at.length < 2) return at;
  const sets = new Map(at.map((g) => [g, new Set(g.inner)]));
  const holds = (g: RepeatGroup, h: RepeatGroup) => h.inner.every((id) => sets.get(g)!.has(id));
  const far = (g: RepeatGroup) => Math.hypot(g.poly.reduce((t, q) => t + q.x, 0) / g.poly.length - p.x, g.poly.reduce((t, q) => t + q.y, 0) / g.poly.length - p.y);
  const inmost = at.filter((g) => !at.some((h) => h.inner.length < g.inner.length && holds(g, h)));
  const own = inmost.reduce((a, b) => (far(b) < far(a) ? b : a));
  return at.filter((g) => g === own || holds(g, own));
}

/** How many of a text with this box a structure with these groups stands for: one for each unit of the numbered groups round its middle. */
export const timesIn = (groups: readonly RepeatGroup[], b: Rect): number =>
  (groups.length ? groupsRound(groups, { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }).reduce((n, g) => n * (g.count ?? 1), 1) : 1);

/** Where a bracket's label goes: by its lower end, outside the brackets. Returns the text's left baseline point. */
export function repeatLabelPlace(s: Shape, size: number, width: number): Vec {
  const lip = lipDirection(s);
  let low = s.y2 >= s.y1 ? { x: s.x2, y: s.y2 } : { x: s.x1, y: s.y1 };
  // outward is away from the lips; the text hangs just below the end
  let out = { x: -lip.x, y: -lip.y };
  // a pair drawn as one shape, its own half opening to the right (drawn from the bottom up, at any slant: its
  // lips have any rightward part): the label goes by the other half, 0.6 of the spine's length along the lips,
  // which closes to the left, as ChemDraw puts it on the closing bracket (setRepeatGroup), not on the opening one
  if (s.pair && lip.x > 1e-9) {
    const gap = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * 0.6;
    low = { x: low.x + lip.x * gap, y: low.y + lip.y * gap };
    out = lip;
  }
  const x = low.x + out.x * size * 0.3 - (out.x < -0.5 ? width : 0);
  return { x, y: low.y + size * 0.31 };
}

/**
 * The largest repeat count weighed unit by unit: above it a formula's counts would no longer be
 * plain whole numbers (2e+25), and no molecule is that long.
 */
export const REPEAT_COUNT_MAX = 1_000_000;

/** The most atoms a structure with numbered repeat groups is drawn out to (a bracket labeled 5000 is weighed by counting instead). */
export const REPEAT_ATOM_CAP = 2000;

/** The most atoms a whole file's numbered repeat groups add when drawn out, over all its structures (docToScene). */
export const REPEAT_FILE_CAP = 20_000;

export interface RepeatExpansion {
  /** The structure with its numbered repeat groups drawn out: a group labeled 3 is three units. */
  doc: Doc;
  /** The atoms of that structure in the new doc. */
  ids: number[];
  /** The atoms made for the extra units: they are not in the drawing. */
  copies: Set<number>;
  /** The repeat groups of the structure that were not drawn out (a polymer's n, a count too big or a group that has no one way to repeat). */
  left: RepeatGroup[];
  /**
   * Bonds of the drawing that join other atoms in the new doc: a chain's far crossing bond goes
   * from the last unit, so a bracket beside it (a polymer's n) is cut there, not at the atoms
   * it joined in the drawing. By the drawing's bond id, the two atoms it now joins.
   */
  moved: Map<number, [number, number]>;
  /** The new doc's bond standing for each bond of `moved`, by the drawing's bond id. */
  movedBond: Map<number, number>;
  /**
   * Each group drawn out, with its units: unit 0 is the drawn atoms (and the copies of any group
   * drawn out inside it), each later unit the same atoms' copies, by the unit-0 atom they copy.
   * A group that holds or is held by another drawn out is `nested`.
   */
  drawn: { group: RepeatGroup; units: Map<number, number>[]; nested: boolean }[];
  /** Which way the metals went that the ligand is taken without (Held), by the new doc's atoms. */
  held?: Held;
}

/**
 * Is a repeat group one of the structure's whose atoms are `ids`? Not a polymer's round a counterion
 * or a solvent drawn whole inside its brackets: with no bond crossing them, it is a molecule of its
 * own, weighed as one. (A numbered group's says how many of it there are, so it stays its own.)
 */
export function unitOf(g: RepeatGroup, ids: ReadonlySet<number>): boolean {
  return g.inner.some((id) => ids.has(id)) && (g.count !== null || !g.crossing.length || g.crossing.some((c) => ids.has(c.inner)));
}

/** Said when a structure with a numbered repeat group too large to draw out is asked for its SMILES. */
export const REPEAT_LEFT_SMILES = 'The structure has a numbered repeat group that can\'t be drawn out (labeled 0, too large to draw out, or with no one way to repeat it), so it has no one SMILES (one unit\'s would be another compound).';
/** Said when a structure with a numbered repeat group too large to draw out is asked for its name. */
export const REPEAT_LEFT_NAME = 'The structure has a numbered repeat group that can\'t be drawn out (labeled 0, too large to draw out, or with no one way to repeat it), so it has no one name (one unit\'s would be another compound).';
/** Said when a polymer is asked for its name, or to be looked up as one compound. */
export const POLYMER_NAME = 'The structure is a polymer (a repeat group labeled n, or with a range), so it has no one name (one unit\'s would be another compound). Type a number in place of the n for a molecule of that length.';
/** Whether a structure has a numbered repeat group, only one of whose units is drawn. */
export function hasNumbered(doc: Doc, atoms: Iterable<number>, groups: readonly RepeatGroup[] = visibleRepeatGroups(doc)): boolean {
  const ids = new Set(atoms);
  // (a loose hydrogen in the brackets has none: withoutStrays)
  return withoutStrays(doc, groups).some((g) => g.count !== null && g.count !== 1 && g.inner.some((id) => ids.has(id)));
}

/** Said when a 3-D model or a Newman projection is asked for of a structure with a numbered repeat group that can't be drawn out. */
/** Said when a polymer is asked for a 3-D model: one unit's shape would be another compound's. */
export const POLYMER_SHAPE = 'The structure is a polymer (a repeat group labeled n, or with a range), so it has no one 3-D shape (one unit\'s would be another compound). Type a number in place of the n for a molecule of that length.';
export const REPEAT_LEFT_SHAPE = 'The structure has a numbered repeat group that can\'t be drawn out (labeled 0, too large to draw out, or with no one way to repeat it), so it has no one 3-D shape (one unit\'s would be another compound).';

/**
 * Whether a structure has a numbered repeat group that can't be drawn out (a count too big, or a
 * group with no one way to repeat): its molfile is then one unit of it, so no formula or weight
 * is given for it rather than a wrong one. (A polymer's n is a repeat unit, kept as it is.)
 * `groups`: every repeat group in the drawing, to look them up once for many structures; `species`:
 * the ions typed as text that are written with it (expandNumbered).
 */
export function numberedLeft(doc: Doc, atoms: number[], groups: readonly RepeatGroup[] = visibleRepeatGroups(doc), species: Parameters<typeof expandNumbered>[4] = []): boolean {
  if (!groups.length) return false;
  return leftNumbered(expandNumbered(doc, atoms, groups, undefined, species), withoutStrays(doc, groups), atoms);
}

/**
 * The same question of a structure already drawn out (`x`, null where nothing could be): whether a
 * numbered repeat group of it is still only one unit, so that its formula, weight and SMILES would
 * be another compound's. For a caller that has drawn it out already and would not draw it twice.
 */
export function leftNumbered(x: RepeatExpansion | null, groups: readonly RepeatGroup[], atoms: Iterable<number>): boolean {
  const ids = new Set(atoms);
  const left = x ? x.left : groups.filter((g) => g.inner.some((id) => ids.has(id)));
  return left.some((g) => g.count !== null && g.count !== 1);
}

/** Whether a bond's look says how its narrow end is arranged: a wedge or hash, or a wavy one (not known). */
const marked = (d: BondDisplay): boolean => isWedge(d) || d === 'wavy';
const isWavy = (d: BondDisplay): boolean => d === 'wavy' || d === 'wavyWedge';

/** An atom's neighbors, and what its own marks (its narrow ends) say: its hand, by the neighbors in this order (0: nothing, or it can't be read), and a wavy bond of its own. */
interface Marks { hand: number; wavy?: BondDisplay; metal?: Vec }

/**
 * The hand that the marks at an atom's three or four bonds give it, as the chemistry engine reads them: +1 or -1, 0 where they say nothing.
 * `up`: each neighbor's own mark, +1 for a wedge and -1 for a hash. `metal`: which way the metal of a ligand taken without it went, one of the four.
 * Marks that contradict each other count by the first of them (null for `sure`: only by the order the bonds were drawn in), or not at all round three bonds that are open on every side.
 */
function handOf(doc: Doc, c: number, to: readonly number[], up: (id: number) => number, metal?: Vec, sure = false): number | null {
  const o = doc.atoms.get(c)!, flat = to.map((id): [number, number] => { const a = doc.atoms.get(id)!, dx = a.x - o.x, dy = a.y - o.y, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; });
  if (metal) { const l = Math.hypot(metal.x, metal.y) || 1; flat.push([metal.x / l, metal.y / l]); }
  if (flat.length < 3 || flat.length > 4) return 0;
  const minus = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], sign = (d: number, least: number) => (Math.abs(d) < least ? 0 : Math.sign(d));
  // (one mark by itself. On the middle bond of a T it is read as if the other two were bent toward it)
  const hand = (i: number, z: number): number => {
    const v = (bend: number) => flat.map(([x, y], k): V3 => (k === i ? [x, y, z] : [x + bend * flat[i][0], y + bend * flat[i][1], 0]));
    const three = (w: V3[]) => sign(det3(w[0], w[1], w[2]), 0.035), v0 = v(0);
    return flat.length === 4 ? sign(det3(minus(v0[1], v0[0]), minus(v0[2], v0[0]), minus(v0[3], v0[0])), 0.01) : three(v0) || three(v(0.2));
  };
  const marks = to.map((id, i) => ({ i, z: up(id), bond: doc.bondBetween(c, id)!.id })).filter((m) => m.z).sort((p, q) => p.bond - q.bond).map((m) => ({ ...m, hand: hand(m.i, m.z) }));
  if (!marks.length || marks.every((m) => m.hand === marks[0].hand)) return marks[0]?.hand ?? 0;
  if (sure) return null;
  if (flat.length === 3) {
    // (three bonds all on one side of a line have a middle one, whose mark says the opposite of the same mark on the others)
    const cross = (p: number, q: number) => flat[p][0] * flat[q][1] - flat[p][1] * flat[q][0];
    const middle = [0, 1, 2].find((i) => { const [p, q] = [0, 1, 2].filter((k) => k !== i); return cross(p, i) * cross(i, q) > 0 && cross(p, i) * cross(p, q) > -0.01; });
    const ends = marks.filter((m) => m.i !== middle);
    if (middle === undefined || ends.some((m) => m.hand !== ends[0].hand)) return 0;
  }
  return marks[0].hand;
}

/** The bond from `c` to `id`. */
const bondTo = (doc: Doc, c: number, id: number): Bond => doc.bondBetween(c, id)!;
/** Whether a bond's mark is of the atom at its narrow end: a wavy double bond is neither cis nor trans, and says nothing of its atoms. */
const ofAtom = (b: Bond, c: number): boolean => b.a1 === c && b.order !== 2 && marked(b.display);
/** Which way a bond's own mark lifts its far end from atom `c`. */
const lift = (b: Bond, c: number): number => (!ofAtom(b, c) || isWavy(b.display) ? 0 : b.display === 'hashWedge' ? -1 : 1);

function marksOf(doc: Doc, c: number, to: readonly number[], metal?: Vec): Marks {
  const bonds = to.map((id) => bondTo(doc, c, id));
  return { hand: handOf(doc, c, to, (id) => lift(bondTo(doc, c, id), c), metal)!, wavy: bonds.find((b) => ofAtom(b, c) && isWavy(b.display))?.display, metal };
}

/**
 * An atom at the end of a unit reads as `was`, where the bond into the next unit shows the other atom's wedge or lies another way
 * than the drawn one did: its wedge goes on the bond that says so. `to`: its neighbors now, each in its old one's place.
 */
function keepMarks(doc: Doc, c: number, was: Marks, to: readonly number[]): void {
  const own = to.map((id) => bondTo(doc, c, id)), free = own.filter((b) => b.order === 1 && (b.display === 'solid' || marked(b.display) && b.a1 === c));
  if (!was.wavy && !was.hand) {
    // (marks that say nothing as drawn say nothing in a copy either)
    if (marksOf(doc, c, to, was.metal).hand) for (const b of free) if (marked(b.display)) doc.updateBond(b.id, { display: 'solid' });
    return;
  }
  if (was.wavy ? marksOf(doc, c, to, was.metal).wavy : handOf(doc, c, to, (id) => lift(bondTo(doc, c, id), c), was.metal, true) === was.hand) return;
  const from = (b: Bond) => (b.a1 === c ? b.a2 : b.a1);
  // (a bond that has a mark already, first)
  for (const b of free.sort((p, q) => Number(marked(q.display)) - Number(marked(p.display)))) {
    const display = was.wavy ?? ([1, -1] as const).filter((z) => handOf(doc, c, to, (id) => (id === from(b) ? z : 0), was.metal) === was.hand).map((z): BondDisplay => (z > 0 ? 'wedge' : 'hashWedge'))[0];
    if (!display) continue;
    for (const x of free) if (x !== b && marked(x.display)) doc.updateBond(x.id, { display: 'solid' });
    doc.updateBond(b.id, { display, ...(b.a1 === c ? {} : { a1: b.a2, a2: b.a1 }) });
    return;
  }
}

/**
 * The repeat groups without what is no part of what their brackets repeat: the hydrogens bonded to nothing that lie in them
 * (one is there once, however many units), and the hydrogen bonds that cross them, which only touch another structure (the
 * first unit's stays). So the chain is drawn out and written with its count, not as one unit. A group with nothing else is left.
 */
export function withoutStrays(doc: Doc, groups: readonly RepeatGroup[]): readonly RepeatGroup[] {
  const stray = (id: number) => looseH(doc, id), touches = (c: RepeatGroup['crossing'][number]) => doc.bonds.get(c.bond)?.display === 'hydrogen';
  return groups.map((g) => {
    const inner = g.inner.some(stray) ? g.inner.filter((id) => !stray(id)) : g.inner, crossing = g.crossing.some(touches) ? g.crossing.filter((c) => !touches(c)) : g.crossing;
    return (inner === g.inner || !inner.length) && (crossing === g.crossing || !crossing.length) ? g : { ...g, ...(inner.length ? { inner } : {}), ...(crossing.length ? { crossing } : {}) };
  });
}

/** An atom and the bonds round it, by their places: each neighbor's own, its bond's order and look, and whether the narrow end is the atom's. */
export interface Round { x: number; y: number; to: { x: number; y: number; order: number; display: BondDisplay; own: boolean }[] }
/**
 * How each bond round an atom looks for its marks to say what they said when its neighbors stood elsewhere (`was`, in the same order):
 * the units of a group drawn out put back into the one drawn. Null where they say it already.
 */
export function marksKept(was: Round, now: Round): { display: BondDisplay; own: boolean }[] | null {
  const drawn = (r: Round) => {
    const doc = new Doc();
    let c = 0, to: number[] = [];
    doc.bulk(() => {
      c = doc.addAtom(r.x, r.y).id; to = r.to.map((t) => doc.addAtom(t.x, t.y).id);
      r.to.forEach((t, i) => (t.own ? doc.addBond(c, to[i], t.order, t.display) : doc.addBond(to[i], c, t.order, t.display)));
    });
    return { doc, c, to };
  };
  const p = drawn(was), q = drawn(now), looks = () => q.to.map((id) => { const b = bondTo(q.doc, q.c, id); return { display: b.display, own: b.a1 === q.c }; });
  const before = JSON.stringify(looks());
  q.doc.bulk(() => keepMarks(q.doc, q.c, marksOf(p.doc, p.c, p.to), q.to));
  const after = looks();
  return JSON.stringify(after) === before ? null : after;
}

/**
 * A structure with each numbered repeat group (a Multiple Group, labeled 3) drawn out in full, so
 * that the molecule is the one the label says and every property of it (formula, mass, SMILES,
 * name, CAS number, NMR) is of that one molecule. A group with two bonds crossing its brackets is
 * a chain, the units joined end to end with the structure's two outside bonds at the ends (unless
 * both go to the same atom, a chelating ligand's to its metal: then each copy is bonded to it the
 * same way); one
 * with one crossing bond is that many copies on the same outside atom (the CH3 of C(CH3)3). A
 * group with any other number of crossing bonds, a unit with a hapto point in it, a count of 0 or
 * too many atoms is left as it is (listed in "left"), as is a polymer (a letter). Null when no group was
 * drawn out. Two chain groups side by side share the bond between them ([CH2]3-[CF2]3): each is
 * drawn out, that bond then joining the end units. The drawing itself is not changed. A chain's copies go toward its far bracket, and
 * the rest of the structure beyond it moves along with them (farSideAlong), so the stereo there
 * reads as drawn. `species`: the ions typed as text to be written with it, once for each unit of a
 * group they are in (speciesDrawnOut); a group whose ions would come to too many atoms is left as it is, too.
 * `held`: which way the metals went that the ligand is taken without, for its copies too.
 */
export function expandNumbered(doc: Doc, atomIds: Iterable<number>, groups: readonly RepeatGroup[], budget?: { left: number }, species: readonly (Vec & { graph: { atoms: readonly unknown[] } })[] = [], held?: Held): RepeatExpansion | null {
  const ids = new Set([...atomIds].filter((id) => doc.atoms.has(id)));
  // (each atom by the atoms it is written as: a label such as (CH2)19CH3 is twenty atoms in the
  // file, so the cap counts what is written, never the drawn atoms alone; outside review of #1285)
  const labelAtoms = new Map<string, number>();
  const written = (id: number) => {
    const label = doc.atoms.get(id)?.label;
    if (!label) return 1;
    let n = labelAtoms.get(label);
    if (n === undefined) labelAtoms.set(label, (n = Math.max(1, labelGraph(label)?.atoms.length ?? 1)));
    return n;
  };
  // (brackets marked ‡, • or with a charge repeat nothing, nor do they take an ion typed inside a repeat they lie across, whoever asks)
  const told = withoutIons(groups), whole = withoutStrays(doc, told), mine = whole.filter((g) => unitOf(g, ids));
  // (the ions typed as text inside each group, copied with its unit (speciesDrawnOut), and the text boxes they are: with a
  // cap of their own, so a structure that can be drawn out still is with the ion each unit needs. So have the ions drawn there with no
  // bond, which the typed ones are once a file written here is opened. A group marked 1 is the drawing as it is, and has none)
  const typedIn = new Map<RepeatGroup, number>(), typedUnit = new Map<RepeatGroup, number>(), loose = new Set<number>();
  let typed = 0;
  const repeated = mine.filter((g) => g.count !== 1);
  if (repeated.length) for (const sp of species) {
    const round = groupsRound(repeated, sp);
    if (round.length) typed += sp.graph.atoms.length;
    for (const g of round) typedIn.set(g, (typedIn.get(g) ?? 0) + sp.graph.atoms.length);
  }
  for (const g of repeated) if (g.crossing.length) for (const id of g.inner) {
    if (!ids.has(id) || doc.adj.get(id)?.length) continue;
    if (!loose.has(id)) { loose.add(id); typed += written(id); }
    typedIn.set(g, (typedIn.get(g) ?? 0) + written(id));
  }
  const weigh = (list: Iterable<number>) => { let t = 0; for (const id of list) if (!loose.has(id)) t += written(id); return t; };
  const todo: RepeatGroup[] = [];
  const left: RepeatGroup[] = mine.filter((g) => g.count === null);
  // (the groups to be drawn out that each crossing bond crosses)
  const used = new Map<number, RepeatGroup[]>();
  // (each atom's group drawn out so far, and the atoms a group holds once the groups inside it
  // are drawn out: its own and the copies made of theirs)
  const takenBy = new Map<number, RepeatGroup>();
  const unitSize = new Map<RepeatGroup, number>();
  let size = weigh(ids);
  // Innermost first (fewest atoms), so a group inside another is drawn out before the outer one
  // copies it: outer ×3 round inner ×2 gives six inner units, not four
  // (each group's atoms as a set, made once: a test of every atom against a list would be quadratic)
  const innerSets = new Map<RepeatGroup, Set<number>>();
  const innerOf = (q: RepeatGroup) => { let s = innerSets.get(q); if (!s) innerSets.set(q, (s = new Set(q.inner))); return s; };
  const within = (p: RepeatGroup, q: RepeatGroup) => p !== q && p.inner.every((id) => innerOf(q).has(id));
  const outerOf = (c: RepeatGroup['crossing'][number]) => { const b = doc.bonds.get(c.bond)!; return b.a1 === c.inner ? b.a2 : b.a1; };
  // (two groups one after the other in a chain, [CH2]3-[CF2]3: the bond between them has an end in
  // each, and moves with both. Neither one closed on a single atom, whose two bonds may both go to it)
  const inChain = (g: RepeatGroup) => g.crossing.length === 2 && outerOf(g.crossing[0]) !== outerOf(g.crossing[1]);
  const beside = (g: RepeatGroup, h: RepeatGroup) => inChain(g) && inChain(h) && !g.inner.some((id) => innerOf(h).has(id));
  for (const g of mine.filter((x) => x.count !== null).sort((p, q) => p.inner.length - q.inner.length)) {
    // (a count of 1 is the structure as drawn)
    if (g.count === 1) continue;
    const n = g.count!;
    const nested = todo.filter((h) => within(h, g));
    const unit = weigh(g.inner) + nested.filter((h) => !nested.some((o) => within(h, o))).reduce((t, h) => t + (unitSize.get(h)! - weigh(h.inner)), 0);
    const ions = (typedIn.get(g) ?? 0) + nested.filter((h) => !nested.some((o) => within(h, o))).reduce((t, h) => t + (typedUnit.get(h)! - (typedIn.get(h) ?? 0)), 0);
    const ok = n > 0 && (g.crossing.length === 1 || g.crossing.length === 2) && !crowded(doc, g)
      && g.inner.every((id) => ids.has(id) && !doc.atoms.get(id)!.multi && (!takenBy.has(id) || within(takenBy.get(id)!, g)))
      && g.crossing.every((c) => (used.get(c.bond) ?? []).every((h) => beside(g, h)) && ids.has(doc.bonds.get(c.bond)!.a1) && ids.has(doc.bonds.get(c.bond)!.a2))
      && size + (n - 1) * unit <= REPEAT_ATOM_CAP && (!ions || typed + (n - 1) * ions <= REPEAT_ATOM_CAP)
      // (and what a whole file draws out, over all its structures, given a budget: many structures
      // each just under the cap would still make millions of atoms)
      && (!budget || (n - 1) * (unit + ions) <= budget.left);
    if (!ok) { left.push(g); continue; }
    size += (n - 1) * unit;
    typed += (n - 1) * ions;
    typedUnit.set(g, ions * n);
    if (budget) budget.left -= (n - 1) * (unit + ions);
    unitSize.set(g, unit * n);
    g.inner.forEach((id) => takenBy.set(id, g));
    g.crossing.forEach((c) => used.set(c.bond, [...(used.get(c.bond) ?? []), g]));
    todo.push(g);
  }
  if (!todo.length) return null;
  const tmp = new Doc();
  tmp.style = doc.style;
  const copies = new Set<number>();
  const moved = new Map<number, [number, number]>();
  // (a moved bond's id in the new doc, by the drawing's: a group beside this one moves it again)
  const movedBond = new Map<number, number>();
  const drawn: RepeatExpansion['drawn'] = [];
  // (the drawing's atom that each copy is of)
  const copyOf = new Map<number, number>();
  tmp.edit('expand', () => {
    const order = [...ids].sort((p, q) => Number(!!doc.atoms.get(p)!.multi) - Number(!!doc.atoms.get(q)!.multi));
    for (const id of order) {
      const { x, y, z, ...rest } = doc.atoms.get(id)!;
      tmp.addAtom(x, y, z, { ...rest, id });
    }
    const seen = new Set<number>();
    for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      const b = doc.bonds.get(bid)!;
      if (!ids.has(b.a1) || !ids.has(b.a2)) continue;
      const { a1, a2, order: o, display, ...rest } = b;
      tmp.addBond(a1, a2, o, display, rest);
    }
    // the copies each group drawn out made, for an outer group to copy with its own atoms
    const madeBy = new Map<RepeatGroup, number[]>();
    const nestedIn = (g: RepeatGroup) => todo.some((h) => within(h, g) || within(g, h));
    for (const g of todo) {
      // (the unit as it is now: its atoms, with the copies of the groups inside it drawn out, and
      // the bonds among them)
      const members = [...new Set([...g.inner, ...todo.filter((h) => madeBy.has(h) && within(h, g)).flatMap((h) => madeBy.get(h)!)])];
      const inner = new Set(members);
      const internal = [...new Set(members.flatMap((id) => [...(tmp.adj.get(id) ?? [])]))].map((bid) => tmp.bonds.get(bid)!).filter((b) => inner.has(b.a1) && inner.has(b.a2));
      const made: number[] = [];
      // the units are laid out one period apart (the way between the brackets), so none sit on another
      const mid = (s: [Vec, Vec]) => ({ x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 });
      const m0 = mid(g.spines[0]), m1 = mid(g.spines[1]);
      // (a pair drawn as one shape has two spines too, its own and its other half's: never no step,
      // which would put every copy on the first unit; outside review of #1285)
      const step = { x: m1.x - m0.x, y: m1.y - m0.y };
      const chain = g.crossing.length === 2;
      // the end that joins the one before (on the first bracket's side) and the end that joins the next
      const [left0, right0] = chain ? (g.crossing[0].spine <= g.crossing[1].spine ? [g.crossing[0], g.crossing[1]] : [g.crossing[1], g.crossing[0]]) : [g.crossing[0], g.crossing[0]];
      const bondOf = (c: RepeatGroup['crossing'][number]) => doc.bonds.get(c.bond)!;
      const outer = outerOf;
      const chelate = chain && outer(left0) === outer(right0) && isMetalAtom(doc.atoms.get(outer(left0))) && (donor(doc, left0.inner) || donor(doc, right0.inner));
      if (chain && !chelate) {
        // (a unit made longer by a group inside it drawn out first, whose far side moved along: the
        // units one such unit apart, not on top of each other)
        const shift = (id: number) => { const a = tmp.atoms.get(id)!, d = doc.atoms.get(id)!; return { x: a.x - d.x, y: a.y - d.y }; };
        const r = shift(right0.inner), l = shift(left0.inner);
        step.x += r.x - l.x;
        step.y += r.y - l.y;
      }
      const unit: Map<number, number>[] = [new Map(members.map((id) => [id, id]))];
      for (let k = 1; k < g.count!; k++) {
        const map = new Map<number, number>();
        for (const id of members) {
          const { x, y, z, id: _id, ...rest } = tmp.atoms.get(id)!;
          for (const f of PLACE_FIELDS) delete (rest as Record<string, unknown>)[f];
          const a = tmp.addAtom(x + step.x * k, y + step.y * k, z, rest);
          map.set(id, a.id);
          copies.add(a.id);
          copyOf.set(a.id, copyOf.get(id) ?? id);
          made.push(a.id);
        }
        for (const b of internal) {
          const { id: _id, a1, a2, order: o, display, ...rest } = b;
          tmp.addBond(map.get(a1)!, map.get(a2)!, o, display, rest);
        }
        unit.push(map);
      }
      // the same bond as drawn, from an atom of the unit to the atom outside (or the next unit): the inner end where it was
      // (`toUnit`: `to` is the next unit's end of the other crossing bond, met where that bond meets it, not where this one meets the atom outside)
      const join = (c: RepeatGroup['crossing'][number], from: number, to: number, toUnit?: RepeatGroup['crossing'][number]) => {
        const { id: _id, a1, a2: _a2, order: o, ...rest } = bondOf(c);
        let { display } = rest;
        if (toUnit) {
          const t = bondOf(toUnit);
          // (a wedge is read at its narrow end: one on the bond into the next unit is that unit's, where this bond has none of its own unit's; one from an atom outside is of neither)
          // (a wavy double bond, neither cis nor trans, is so from either end)
          const either = o === 2 && isWavy(display);
          const own = marked(display) && (either || a1 === c.inner), theirs = marked(t.display) && (t.a1 === toUnit.inner || (t.order === 2 && isWavy(t.display)));
          if (theirs && !own) return join(toUnit, to, from, c);
          if (!own && marked(display)) display = 'solid';
          const meets = t.a1 === toUnit.inner ? t.beginAttach : t.endAttach, key = a1 === c.inner ? 'endAttach' : 'beginAttach';
          if (meets === undefined) delete rest[key]; else rest[key] = meets;
        }
        return a1 === c.inner ? tmp.addBond(from, to, o, display, { ...rest, display }) : tmp.addBond(to, from, o, display, { ...rest, display });
      };
      // (what the wedges of the unit's end atoms say, and those of an atom of a ring the group is in, for each copy to say too)
      const read = (c: number) => {
        const bonds = (tmp.adj.get(c) ?? []).map((id) => tmp.bonds.get(id)!).filter((b) => !outsideValence(b)), other = (b: Bond) => (b.a1 === c ? b.a2 : b.a1);
        const place = (id: number) => { const { x, y } = tmp.atoms.get(id)!; return { x, y }; };
        return { c, at: place(c), places: bonds.map((b) => place(other(b))), bonds: bonds.map((b) => ({ id: b.id, to: other(b) })), was: marksOf(tmp, c, bonds.map(other), held?.get(copyOf.get(c) ?? c)) };
      };
      // (a label there, CO2 or CONH, has each bond at the end it was drawn at, in each unit)
      const keepEnds = (e: ReturnType<typeof read>, c: number, to: readonly number[]) => {
        if (tmp.atoms.get(c)?.label) keepLabelEnds(tmp, new Map([[c, e.at] as const, ...to.map((id, k) => [id, e.places[k]] as const)].map(([id, p]) => [`a${id}`, { ...tmp.atoms.get(id)!, ...p }])), (id) => id === c);
      };
      const ends = [...new Set([left0.inner, right0.inner])].map(read);
      if (chelate) {
        // (both bonds go to the same metal outside (an element or a label for one: M, [Pd], L2PdCl2),
        // and either end is a donor (see donor): a chelating ligand's two. Each copy
        // is bonded to it the same way, not joined to the next copy as a chain. A ring closed through
        // one carbon with a bracketed (CH2)n is still a chain, a bigger ring, and so is a
        // metallacycle's (CH2)n on Sn or Pt)
        for (let k = 1; k < unit.length; k++) for (const c of [left0, right0]) join(c, unit[k].get(c.inner)!, outer(c));
      } else if (chain) {
        // the outside bond at the far end moves to the last unit, and each unit joins the next
        // (from where it now ends: a group beside this one, drawn out before, may have moved its other end)
        const far = tmp.bonds.get(movedBond.get(right0.bond) ?? right0.bond)!, near = movedBond.get(left0.bond) ?? left0.bond;
        const beyond = far.a1 === right0.inner ? far.a2 : far.a1, end = unit[unit.length - 1].get(right0.inner)!, after = read(beyond);
        tmp.removeBond(far.id);
        movedBond.set(right0.bond, join(right0, end, beyond).id);
        moved.set(right0.bond, [end, beyond]);
        for (let k = 1; k < unit.length; k++) join(right0, unit[k - 1].get(right0.inner)!, unit[k].get(left0.inner)!, left0);
        // the rest of the structure beyond the far bracket moves along with the last unit, so the far
        // bond is the one drawn, moved: a double bond or a stereocentre there keeps its sense
        // (CH3-CH=CH-[CH2]4-CH3 drawn trans stays (E), never (Z) from a bond drawn back across it).
        // Not when the far side joins the group again (the group in a ring): then nothing moves
        if (unit.length > 1) farSideAlong(tmp, beyond, new Set(unit.flatMap((u) => [...u.values()])), { x: step.x * (unit.length - 1), y: step.y * (unit.length - 1) });
        for (const e of ends) unit.forEach((map, k) => {
          const { c, bonds, was } = e;
          const to = bonds.map((b) => (b.id === far.id && k < unit.length - 1 ? unit[k + 1].get(left0.inner)! : b.id === near && k ? unit[k - 1].get(right0.inner)! : map.get(b.to) ?? b.to));
          keepMarks(tmp, map.get(c)!, was, to);
          keepEnds(e, map.get(c)!, to);
        });
        const to = after.bonds.map((b) => (b.id === far.id ? end : b.to));
        keepMarks(tmp, beyond, after.was, to);
        keepEnds(after, beyond, to);
      } else {
        for (let k = 1; k < unit.length; k++) join(g.crossing[0], unit[k].get(g.crossing[0].inner)!, outer(g.crossing[0]));
      }
      // (a copy on the same atom outside stands on another side of it than the drawn one)
      if (chelate || !chain) for (const e of ends) for (const map of unit.slice(1)) { const to = e.bonds.map((b) => map.get(b.to) ?? b.to); keepMarks(tmp, map.get(e.c)!, e.was, to); keepEnds(e, map.get(e.c)!, to); }
      madeBy.set(g, [...members.filter((id) => !g.inner.includes(id)), ...made]);
      drawn.push({ group: g, units: unit, nested: nestedIn(g) });
    }
  });
  // (those left are the caller's own groups, which it looks up among all it gave: leftUnitsProblem)
  const given = new Map(whole.map((g, k) => [g, told[k]]));
  // (a unit is only moved, never turned: its metal stands the same way from it)
  const metals = held && new Map([...tmp.atoms.keys()].flatMap((id): [number, Vec][] => { const v = held.get(copyOf.get(id) ?? id); return v ? [[id, v]] : []; }));
  return { doc: tmp, ids: [...tmp.atoms.keys()], copies, left: left.map((g) => given.get(g)!), moved, movedBond, drawn, ...(metals ? { held: metals } : {}) };
}

/** The units a copy was made for: each group and which of its units (from 1, the first being the drawing's own), the outermost group first. */
export type MadeFor = [RepeatGroup, number][];

/**
 * Text boxes read as chemistry (`species`, placed) for a structure with its numbered repeat groups drawn out: one
 * inside the brackets of a group, a Cl⁻ typed beside each unit's cation, is there once for each unit, as a drawn
 * counterion there is. A copy goes where its unit does, and says where the text box itself is (`from`) and the units it
 * was made for (`made`: each group and which of its units, the outermost first, none for a first unit).
 */
export function speciesDrawnOut<T extends Vec & { from?: Vec; made?: MadeFor }>(species: readonly T[], x: Pick<RepeatExpansion, 'doc' | 'drawn' | 'left'> | null): T[] {
  if (!x) return [...species];
  const groups = [...x.drawn.map((d) => d.group), ...x.left];
  return species.flatMap((sp) => {
    let all: T[] = [sp];
    const round = new Set(groupsRound(groups, sp.from ?? sp));
    // (the groups inside others come first, so an outer one copies what an inner one made)
    for (const { group, units } of x.drawn) {
      if (!round.has(group)) continue;
      const at = (k: number) => x.doc.atoms.get(units[k].get(group.inner[0])!)!;
      const from = at(0), one = all;
      all = units.flatMap((_, k) => one.map((s): T => (k ? { ...s, x: s.x + at(k).x - from.x, y: s.y + at(k).y - from.y, from: sp.from ?? { x: sp.x, y: sp.y }, made: [[group, k], ...(s.made ?? [])] } : s)));
    }
    return all;
  });
}

/** How many of a text box with its middle at `p` a structure drawn out has: one for each unit of the groups it is in (speciesDrawnOut). */
export function unitsAt(p: Vec, x: Pick<RepeatExpansion, 'drawn' | 'left'>): number {
  const round = new Set(groupsRound([...x.drawn.map((d) => d.group), ...x.left], p));
  return x.drawn.reduce((n, d) => (round.has(d.group) ? n * d.units.length : n), 1);
}

/** The molfile atoms (0-based) a text box read as chemistry was written as, and where the text box is in the drawing. `copy`: for a later unit of a group drawn out (speciesDrawnOut), after the first unit's, and `made`, which. */
export interface TypedAtoms { x: number; y: number; atoms: number[]; copy?: true; made?: MadeFor }

/**
 * The pairs `fragments` is asked to break for each bond the drawing-out moved (`moved`), by the
 * drawing's bond id: where the bond standing for it is in the molfile `raw` written from the
 * drawn-out structure (fragmentCuts), for weighLeftUnits to cut there.
 */
export function movedCuts(x: Pick<RepeatExpansion, 'doc' | 'movedBond'> | null, raw: { map: number[]; bondAt: ReadonlyMap<number, [number, number]> }): Map<number, [number, number][]> {
  const out = new Map<number, [number, number][]>();
  if (!x?.movedBond.size) return out;
  const index = new Map<number, number>();
  raw.map.forEach((id, k) => { if (id >= 0) index.set(id, k); });
  for (const [bond, now] of x.movedBond) {
    const cuts = fragmentCuts([x.doc.bonds.get(now)!], index, raw.bondAt);
    if (cuts.length) out.set(bond, cuts);
  }
  return out;
}

/**
 * The pairs `fragments` is asked to break for these drawn bonds, by the molfile atoms each was
 * written on (`ends`, molfile.ts bondAt; a bond to a label meets the label's atom named by its
 * BeginAttach or EndAttach). A bond with both atoms in the molfile (`index`, by drawn atom id) that
 * the molfile leaves out (a dative bond) is given as each atom with itself: nothing to break there,
 * only where a piece starts.
 */
export function fragmentCuts(bonds: readonly Pick<Bond, 'id' | 'a1' | 'a2'>[], index: ReadonlyMap<number, number>, ends: ReadonlyMap<number, [number, number]>): [number, number][] {
  return bonds.flatMap((b): [number, number][] => {
    const i = index.get(b.a1), j = index.get(b.a2);
    if (i === undefined || j === undefined) return [];
    const at = ends.get(b.id);
    return at ? [at] : [[i, i], [j, j]];
  });
}

/**
 * Moves the atoms on the far side of a chain group drawn out (`from`, the outside atom of its far
 * crossing bond, and all joined to it not through the group's units `units`) by `by`, unless they
 * join the units again by another bond (the group in a ring). shownUnits (io/chem-formats.ts) moves
 * them back when a kept molfile is read back as drawn, by the same rule.
 */
function farSideAlong(tmp: Doc, from: number, units: ReadonlySet<number>, by: Vec): void {
  const seen = new Set<number>([from]);
  const todo = [from];
  let touches = 0;
  while (todo.length) {
    const id = todo.pop()!;
    for (const bid of tmp.adj.get(id) ?? []) {
      const b = tmp.bonds.get(bid)!;
      const o = b.a1 === id ? b.a2 : b.a1;
      // (a hydrogen bond back to a unit only touches it)
      if (units.has(o)) { if (b.display !== 'hydrogen') touches++; continue; }
      if (!seen.has(o)) { seen.add(o); todo.push(o); }
    }
  }
  // (the far bond itself, from the last unit, is the one bond to the units allowed: none is counted where it is a hydrogen bond, as all that cross such a group are)
  if (touches > 1) return;
  tmp.moveAtoms(seen, by.x, by.y);
}

/**
 * Why a repeat group's unit wasn't weighed: no bond crosses its brackets (round the whole molecule), its brackets
 * cross what holds a hapto complex together, the chemistry engine gave no answer (it stopped or failed: asking
 * again may do), the engine answered that it couldn't cut the unit out (the same each time), or the engine's
 * pieces held none with the group's first atom.
 */
export type UnitMiss = 'noCrossing' | 'hapto' | 'engine' | 'engineError' | 'noPiece';

/** The sentence the Analysis panel and the command line give for a repeat group whose unit wasn't weighed (`numbered`: a count, not a polymer's n). */
export function unitMissText(miss: UnitMiss, numbered: boolean): string {
  const group = `a ${numbered ? 'numbered ' : ''}repeat group`;
  const tail = 'so its formula, mass and SMILES aren\'t given.';
  if (miss === 'noCrossing') return `This structure has ${group} with no bond crossing its brackets: its unit can't be cut out and weighed on its own, ${tail}`;
  if (miss === 'hapto') return `This structure has ${group} whose brackets cross a hapto bond (a metal bonded to a ring or π bond): its unit can't be cut out and weighed on its own, ${tail}`;
  if (miss === 'engine') return `The chemistry engine didn't weigh the unit of this structure's ${numbered ? 'numbered ' : ''}repeat group, ${tail} Try again.`;
  // (an answer the engine gives again each time: asking again won't help)
  if (miss === 'engineError') return `The chemistry engine couldn't cut out the unit of this structure's ${numbered ? 'numbered ' : ''}repeat group, ${tail}`;
  return `This structure has ${group} whose unit can't be cut out at its brackets, ${tail}`;
}

/** A repeat group's unit as the chemistry engine weighed it (cut out at its crossing bonds). */
export interface WeighedUnit { text: string; count: number | null; counts: Record<string, number>; exact: number; mw: number; partial?: boolean; charge?: number }

/**
 * The unit of each repeat group `expandNumbered` left (a polymer's n, a numbered group that can't
 * be drawn out), for counting by arithmetic: the molfile is cut at the group's crossing bonds (where
 * `ex.bondAt` says each was written) and the piece holding the group's first atom is weighed by `fragments` (the chemistry engine's
 * "fragments" request). `ex.map` gives each molfile atom's drawn atom id (-1 for one made for a
 * drawn-out unit) and `ex.moved` the cuts of a crossing bond the drawing-out moved (movedCuts). One
 * entry per group of `left`, in order: null for a group with no crossing bond or no piece found.
 * The Analysis panel and the command line both count with it. Null when `stale` says another run
 * came up while the engine worked. `ex.typed`: the text boxes counted with the structure, which count in a unit when
 * they are inside its brackets. `misses` gets, one per group, why its unit wasn't weighed (null where it was).
 */
export async function weighLeftUnits(
  doc: Doc,
  ex: { molblock: string; map: number[]; bondAt: ReadonlyMap<number, [number, number]>; moved?: ReadonlyMap<number, [number, number][]>; joins?: [number, number][]; typed?: readonly TypedAtoms[] },
  left: readonly RepeatGroup[],
  fragments: (molblock: string, cuts: [number, number][], joins: [number, number][]) => Promise<{ atoms: number[]; counts: Record<string, number>; exact: number; mw: number; partial?: boolean; charge?: number }[] | { error: string } | null>,
  stale: () => boolean = () => false,
  misses: (UnitMiss | null)[] = [],
): Promise<(WeighedUnit | null)[] | null> {
  const index = new Map<number, number>();
  ex.map.forEach((id, k) => { if (id >= 0) index.set(id, k); });
  const units: (WeighedUnit | null)[] = [];
  // (each text box's own groups, by the labeled bracket: repeatGroups makes new objects each time it is asked)
  const groups = ex.typed?.length ? visibleRepeatGroups(doc).filter((g) => g.count !== 1 && g.inner.some((id) => index.has(id))) : [];
  const typedIn = (ex.typed ?? []).map((t) => ({ atoms: t.atoms, groups: new Set(groupsRound(groups, t).map((g) => g.label.id)) }));
  for (const g of withoutStrays(doc, left)) {
    const cuts = g.crossing.flatMap((c) => {
      const m = ex.moved?.get(c.bond), b = doc.bonds.get(c.bond);
      return m ?? (b ? fragmentCuts([b], index, ex.bondAt) : []);
    });
    // (what holds a hapto complex together, molfile.ts haptoJoins: brackets across one, a ring in
    // the unit and its metal outside it or the other way round, can't cut the unit out, as a hapto
    // bond isn't broken; the unit would take the metal and all beyond it, or be the engine's ionic
    // Cp⁻, so it isn't weighed)
    const inside = new Set(g.inner.map((id) => index.get(id)).filter((k): k is number => k !== undefined));
    const joins = ex.joins ?? [];
    if (joins.some(([p, q]) => inside.has(p) !== inside.has(q))) { units.push(null); misses.push('hapto'); continue; }
    // (each atom inside is asked for as well, by a cut of the atom with itself, which breaks nothing and only
    // starts a piece there: a counterion has no broken bond, and the engine gives only the pieces it is asked for)
    // (and a counterion typed as text inside the brackets, Cl⁻, is there in every unit just as a drawn one is)
    const typed = new Set(typedIn.filter((t) => t.groups.has(g.label.id)).flatMap((t) => t.atoms));
    const starts = cuts.length ? [...inside, ...typed].map((k): [number, number] => [k, k]) : [];
    // (a request the engine stopped on before is skipped each time it is asked again: an answer, not a miss to try again)
    const pieces = cuts.length ? await fragments(ex.molblock, [...cuts, ...starts], joins).catch((e: unknown) => (e instanceof Error && e.message === ENGINE_SKIPPED ? { error: e.message } : null)) : null;
    // (another run, or another drawing, came up while the engine worked: the next group's bonds mean nothing now)
    if (stale()) return null;
    const at = index.get(g.inner[0]);
    const piece = pieces && !('error' in pieces) ? pieces.find((p) => at !== undefined && p.atoms.includes(at)) : null;
    // (a piece that holds an atom drawn outside the brackets is not the unit: no numbers rather than wrong ones)
    const unit = piece && !piece.atoms.some((k) => ex.map[k] >= 0 && !inside.has(k)) ? piece : null;
    // (and what else is drawn whole inside the brackets, a counterion or a solvent, which is in every unit as well: coordinators #1627)
    const others = unit && pieces && !('error' in pieces) ? pieces.filter((p) => p !== unit && p.atoms.some((k) => inside.has(k) || typed.has(k)) && p.atoms.every((k) => ex.map[k] < 0 || inside.has(k))) : [];
    units.push(unit ? weighedUnit(g, [unit, ...others]) : null);
    // (a group whose crossing bonds were all lost from the molfile, as a bond with a variable attachment is, has bonds
    // crossing its brackets: its unit can't be cut out at them)
    misses.push(unit ? null : !g.crossing.length ? 'noCrossing' : !cuts.length ? 'noPiece' : !pieces ? 'engine' : 'error' in pieces ? 'engineError' : 'noPiece');
  }
  return units;
}

/** A group's unit from the pieces that make it up: their atoms, masses and charges added. */
function weighedUnit(g: RepeatGroup, pieces: readonly { counts: Record<string, number>; exact: number; mw: number; partial?: boolean; charge?: number }[]): WeighedUnit {
  const counts: Record<string, number> = {};
  for (const p of pieces) for (const [el, n] of Object.entries(p.counts)) counts[el] = (counts[el] ?? 0) + n;
  const sum = (of: (p: (typeof pieces)[number]) => number) => pieces.reduce((t, p) => t + of(p), 0);
  const charge = sum((p) => p.charge ?? 0);
  return {
    text: g.text, count: g.count, counts, exact: sum((p) => p.exact), mw: sum((p) => p.mw),
    partial: pieces.some((p) => p.partial), ...(charge ? { charge } : {}),
  };
}

/** The most units counted on one atom: no atom is given more, a metal's neighbors included. */
const MOST_ON_ONE_ATOM = 12;
/**
 * Whether every copy of a numbered group is on the same outside atom, more than it has room for: one
 * with one bond across its brackets (the units of one with two are joined in a row, a ring where both
 * go to one atom). A label there, a cluster's or a dendrimer's core, may hold any number.
 */
function crowded(doc: Doc, g: RepeatGroup): boolean {
  if (!(g.count! > MOST_ON_ONE_ATOM) || g.crossing.length !== 1) return false;
  // (the drawing may have changed while the engine worked: a bond or atom taken away since)
  const b = doc.bonds.get(g.crossing[0].bond), outer = b && doc.atoms.get(b.a1 === g.crossing[0].inner ? b.a2 : b.a1);
  return !!outer && !outer.label && !outer.multi;
}

/**
 * Why the repeat groups `expandNumbered` left in a structure (`ids`, its atoms in the drawing: a
 * polymer's n, a numbered group that can't be drawn out) can't be counted unit by unit, as the
 * sentence to show; null when they can. Counting adds each numbered unit's numbers count - 1 more
 * times, and takes each polymer unit's off the end groups, which is right only for a group on its
 * own: one inside a group that is repeated (drawn out or counted) is in every copy of that one, not
 * once, and one round another would be weighed with only one copy of it (CH3-[O-[CH2]3000]5000-CH3
 * would come out with 5000 + 2999 CH2, not 5000 × 3000, and the CH2 of CH3-[O-[CH2]m]n-CH3 would be
 * taken off its end groups twice). A count over REPEAT_COUNT_MAX would give a formula such as
 * C2e+25, or Infinity; and with no element counts from the engine (`hasCounts` false) one unit's
 * numbers would be all there is. The Analysis panel and the command line both check with it, so
 * neither gives a wrong formula.
 */
export function leftUnitsProblem(groups: readonly RepeatGroup[], left: readonly RepeatGroup[], ids: ReadonlySet<number>, hasCounts: boolean, doc?: Doc): string | null {
  const mine = (g: RepeatGroup) => g.count !== 1 && unitOf(g, ids);
  const counted = left.filter(mine);
  if (!counted.length) return null;
  const numbered = counted.filter((g) => g.count !== null);
  const why = (s: string, isNumbered: boolean) => `This structure has a ${isNumbered ? 'numbered ' : ''}repeat group ${s}, so its formula, mass and SMILES aren't given.`;
  const huge = numbered.find((g) => !Number.isSafeInteger(g.count) || g.count! > REPEAT_COUNT_MAX);
  if (huge) { const t = huge.text.trim(); return why(`labeled ${t.length > 12 ? `${t.slice(0, 12)}…` : t}, more than ${REPEAT_COUNT_MAX.toLocaleString('en-US')} units, too many to count`, true); }
  const full = doc && numbered.find((g) => crowded(doc, withoutStrays(doc, [g])[0]));
  if (full) return why(`labeled ${full.text.trim()} that puts more units on one atom than it can hold`, true);
  if (numbered.some((g) => g.count === 0)) return why('labeled 0 (no units at all)', true);
  const sets = new Map(groups.map((g) => [g, new Set(g.inner)]));
  const overlap = (g: RepeatGroup, h: RepeatGroup) => g.inner.some((id) => sets.get(h)!.has(id));
  // (a group drawn out inside one left is weighed with its copies, so that one is right)
  const drawn = groups.filter((g) => g.count !== null && mine(g) && !left.includes(g));
  const inDrawn = counted.find((g) => drawn.some((h) => overlap(g, h) && !h.inner.every((id) => sets.get(g)!.has(id))));
  if (inDrawn) return why('inside or overlapping another one that is drawn out', inDrawn.count !== null);
  // (two groups left, one in or across the other: neither is weighed with the other's copies)
  if (numbered.some((g) => counted.some((h) => h !== g && overlap(g, h)))) return why('inside or overlapping another one that can\'t be drawn out', true);
  if (counted.some((g, k) => counted.some((h, i) => i > k && overlap(g, h)))) return why('inside or overlapping another one', false);
  if (!hasCounts) return why('and its element counts couldn\'t be calculated', numbered.length > 0);
  return null;
}
