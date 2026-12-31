// Which structure or ion a text box holding an ion is grouped with as one salt (the setting "Group
// counterions with adjacent oppositely charged species as one salt"). Boxes and species come in as
// functions, so this can be tried without the program's window.

import type { Atom, Caption, Doc } from '../model';
import type { Rect } from '../geom';
import { drawnAtomIds, figureHeld } from '../editor/frames';
import { isHidden } from '../live/visible';
import { expandNumbered, timesIn, visibleRepeatGroups, unitsAt, withoutIons, type RepeatGroup } from './polymer';
import { chargeWithRepeats, ionCharge, signedCharge } from './species';

export interface CounterionPartner { atoms: number[]; caption?: number }

/**
 * The nearest structure or text box of the opposite charge within 2.5 bond lengths of text box `id`
 * (holding an ion of `charge`), or null. Not what is hidden (a structure with a hidden atom, a text
 * hidden in the Selection Pane or Layers panel, a hidden or locked figure's, or an atom `ok` refuses: the
 * caller passes Lock Structures that way), and not one that is in a salt already balanced (a second
 * cation next to a neutral salt would leave it charged), nor for an ion that sits in a balanced salt itself.
 * `box` is a text box's rectangle and `chargeOf` the charge of the ion a text box holds (null when it holds none).
 */
export function counterionPartner(doc: Doc, id: number, charge: number, box: (caption: number) => Rect, chargeOf: (caption: number) => number | null, ok: (atomId: number) => boolean = () => true): CounterionPartner | null {
  const c = doc.captions.get(id);
  if (!c) return null;
  const held = figureHeld(doc).locked;
  const gone = (a: Atom): boolean => isHidden(a) || held.atoms.has(a.id) || !ok(a.id);
  const goneText = (o: Caption): boolean => isHidden(o) || held.captions.has(o.id);
  const mine = box(id);
  const reach = doc.style.bondLength * 2.5;
  const gap = (p: { x: number; y: number }) => Math.hypot(Math.max(mine.x1 - p.x, 0, p.x - mine.x2), Math.max(mine.y1 - p.y, 0, p.y - mine.y2));
  // Each group's members, from one pass over the drawing: its atoms, text boxes, and whether any member (an arrow or a
  // shape too) is hidden or locked. Each group is then tested once, however many atoms of it a structure has.
  const members = new Map<number, { atoms: number[]; captions: number[]; held: boolean }>();
  const of = (grp: number) => { let g = members.get(grp); if (!g) members.set(grp, g = { atoms: [], captions: [], held: false }); return g; };
  for (const a of doc.atoms.values()) if (a.grp !== undefined) { const g = of(a.grp); g.atoms.push(a.id); if (gone(a)) g.held = true; }
  for (const o of doc.captions.values()) if (o.grp !== undefined) { const g = of(o.grp); g.captions.push(o.id); if (o.id !== id && goneText(o)) g.held = true; }
  for (const r of doc.arrows.values()) if (r.grp !== undefined && (isHidden(r) || held.arrows.has(r.id))) of(r.grp).held = true;
  for (const sh of doc.shapes.values()) if (sh.grp !== undefined && (isHidden(sh) || sh.locked)) of(sh.grp).held = true;
  // (groups that one structure spans, two salts joined by a bond, are one: a charge, and a hold, of the whole chain of them, so
  // it is counted once however many groups it touches)
  const parent = new Map<number, number>();
  const root = (grp: number): number => { let r = grp; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!; return r; };
  const join = (x: number, y: number) => { const a = root(x), b = root(y); if (a !== b) parent.set(b, a); };
  const done = new Set<number>();
  for (const [grp, g] of members) {
    for (const at of g.atoms) {
      if (done.has(at)) continue;
      for (const x of doc.fragmentOf(at)) { done.add(x); const k = doc.atoms.get(x)?.grp; if (k !== undefined) join(grp, k); }
    }
  }
  const joined = new Map<number, number[]>();
  for (const grp of members.keys()) { const r = root(grp); const l = joined.get(r); if (l) l.push(grp); else joined.set(r, [grp]); }
  const together = (grp: number): number[] => joined.get(root(grp)) ?? [grp];
  // (the charge of a whole group with those it is joined to, atoms and text boxes together, the hidden and locked members
  // too: what a partner in it has been given already; a grouped atom counts its whole structure, as an atom added to it
  // after grouping has no group; each fragment and each text box once)
  const charges = new Map<number, number>();
  // (a numbered repeat group's charges as many times as it says)
  let found: RepeatGroup[] | undefined;
  const repeats = () => (found ??= withoutIons(visibleRepeatGroups(doc)));
  const chargeOfAll = (f: Iterable<number>) => chargeWithRepeats(doc, f, repeats);
  const groupCharge = (grp: number): number => {
    const r = root(grp);
    let q = charges.get(r);
    if (q !== undefined) return q;
    q = 0;
    const counted = new Set<number>(), caps = new Set<number>();
    for (const k of together(grp)) {
      const g = members.get(k);
      for (const at of g?.atoms ?? []) {
        if (counted.has(at)) continue;
        const f = doc.fragmentOf(at);
        for (const x of f) counted.add(x);
        q += chargeOfAll(f);
      }
      for (const n of g?.captions ?? []) if (!caps.has(n)) { caps.add(n); const own = chargeOf(n); if (own) q += own * timesIn(repeats(), box(n)); }
    }
    charges.set(r, q);
    return q;
  };
  // (a group with a hidden or locked member, an arrow or shape included, or one joined to such a group, is left alone: grouping again would rewrite that member's group)
  const groupHeld = (grp: number): boolean => together(grp).some((k) => !!members.get(k)?.held);
  if (c.grp !== undefined && groupHeld(c.grp)) return null;
  // (an ion in a salt that is balanced already is not paired again: its group has to still hold a charge of its own sign)
  if (c.grp !== undefined && groupCharge(c.grp) * charge <= 0) return null;
  // (a partner in a group of its own: not this ion's own group, which is already one with it, and one still short of a charge of this ion's sign)
  const needs = (grp: number | undefined): boolean => grp === undefined || ((c.grp === undefined || root(grp) !== root(c.grp)) && !groupHeld(grp) && groupCharge(grp) * charge < 0);
  let best: { d: number; atoms: number[]; caption?: number } | null = null;
  const seen = new Set<number>();
  for (const a of doc.atomsNear({ x: (mine.x1 + mine.x2) / 2, y: (mine.y1 + mine.y2) / 2 }, reach + Math.hypot(mine.x2 - mine.x1, mine.y2 - mine.y1) / 2)) {
    if (seen.has(a.id)) continue;
    const f = doc.fragmentOf(a.id);
    for (const x of f) seen.add(x);
    let d = Infinity, hidden = false;
    for (const x of f) {
      const at = doc.atoms.get(x)!;
      if (gone(at)) hidden = true;
      d = Math.min(d, gap(at));
    }
    if (hidden || d > reach || (best && d >= best.d) || chargeOfAll(f) * charge >= 0) continue;
    // (the group of the whole structure: an atom added after grouping has none of its own, so any member's is read; each
    // group once)
    const grps = new Set<number | undefined>();
    for (const x of f) grps.add(doc.atoms.get(x)?.grp);
    if (![...grps].every((g) => g === undefined || needs(g))) continue;
    best = { d, atoms: [...f] };
  }
  for (const o of doc.captions.values()) {
    if (o.id === id || goneText(o)) continue;
    const q = chargeOf(o.id);
    if (q === null || q * charge >= 0) continue;
    const ob = box(o.id);
    const d = Math.hypot(Math.max(ob.x1 - mine.x2, 0, mine.x1 - ob.x2), Math.max(ob.y1 - mine.y2, 0, mine.y1 - ob.y2));
    if (d > reach || (best && d >= best.d) || !needs(o.grp)) continue;
    best = { d, atoms: [], caption: o.id };
  }
  return best ? { atoms: best.atoms, ...(best.caption !== undefined ? { caption: best.caption } : {}) } : null;
}

/** A charged structure of a drawing: its charge as the kept molfile writes it, its atoms, and the group it is in. */
interface ChargedPart { q: number; atoms: Atom[]; grp?: number }

/**
 * The structures among the atoms `ids` that have a charge, each numbered repeat group counted as many times
 * as its number says ([CH2–NMe2⁺]3 is +3), as every whole-drawing file writes it. A zwitterion has none.
 */
export function chargedParts(doc: Doc, ids: Iterable<number>): ChargedPart[] {
  const given = [...ids];
  const groups = visibleRepeatGroups(doc);
  const x = groups.length ? expandNumbered(doc, given, groups) : null;
  const d = x?.doc ?? doc;
  const out: ChargedPart[] = [], seen = new Set<number>();
  for (const id of x?.ids ?? given) {
    if (seen.has(id)) continue;
    const part: ChargedPart = { q: 0, atoms: [] };
    for (const k of d.fragmentOf(id)) {
      seen.add(k);
      const a = d.atoms.get(k)!;
      part.atoms.push(a);
      part.q += ionCharge(a, d);
      part.grp ??= a.grp;
    }
    if (part.q) out.push(part);
  }
  return out;
}

/** Text boxes times atoms and text boxes compared by unbalancedIons, at most (under a tenth of a second). */
const MAX_PAIRS = 4e6;

/**
 * The typed ions that leave a salt with a charge, each with the charge left: Mg²⁺ drawn with one Cl⁻
 * typed beside it is +1. The Warnings panel says so and nothing is changed; a saved file holds the same ions, as
 * they are drawn (drawingSpecies in chem-formats.ts; the maintainer's choice). A salt is what one group holds
 * (Format ▸ Group), or the structures and loose ions of opposite charge within 2.5 bond lengths of each other
 * (a loose ion with none that near goes with the nearest loose one). One warning for each salt, on its first text box. None when
 * the whole drawing is balanced, when structures drawn elsewhere make up the charge (two pyridiniums sharing one
 * SO₄²⁻), when no structure has a charge, or when there are so many ions that comparing them would hold up the
 * window (MAX_PAIRS). What is hidden, a hidden figure's included, isn't in a saved file and isn't counted. `box` and `chargeOf` as for counterionPartner.
 */
export function unbalancedIons(doc: Doc, box: (caption: number) => Rect, chargeOf: (caption: number) => number | null): Map<number, number> {
  const out = new Map<number, number>();
  const hidden = figureHeld(doc).hidden.captions;
  const ions = [...doc.captions.values()].flatMap((c) => { const q = isHidden(c) || hidden.has(c.id) ? 0 : chargeOf(c.id) ?? 0; return q ? [{ c, q, b: box(c.id) }] : []; });
  if (!ions.length || !doc.atoms.size) return out;
  // (one inside the brackets of a numbered group is there once for each unit, as the group's own charges are)
  const groups = visibleRepeatGroups(doc), x = groups.length ? expandNumbered(doc, drawnAtomIds(doc), groups) : null;
  if (x) for (const i of ions) i.q *= unitsAt({ x: (i.b.x1 + i.b.x2) / 2, y: (i.b.y1 + i.b.y2) / 2 }, x);
  const parts = chargedParts(doc, drawnAtomIds(doc)).filter((p) => !p.atoms.some((a) => isHidden(a)));
  const total = (l: readonly { q: number }[]) => l.reduce((t, x) => t + x.q, 0);
  if (!parts.length || !(total(parts) + total(ions))) return out;
  // (each group is one piece, and one that is balanced by itself is done)
  type Piece = { q: number; atoms: Atom[]; boxes: Rect[]; first?: number; grouped: boolean };
  const byGroup = new Map<number, Piece>(), pieces: Piece[] = [];
  const pieceOf = (grp: number | undefined): Piece => {
    let p = grp === undefined ? undefined : byGroup.get(grp);
    if (!p) { p = { q: 0, atoms: [], boxes: [], grouped: grp !== undefined }; pieces.push(p); if (grp !== undefined) byGroup.set(grp, p); }
    return p;
  };
  for (const x of parts) { const p = pieceOf(x.grp); p.q += x.q; for (const a of x.atoms) p.atoms.push(a); }
  for (const x of ions) { const p = pieceOf(x.c.grp); p.q += x.q; p.boxes.push(x.b); p.first ??= x.c.id; }
  const left = pieces.filter((p) => p.q);
  const boxes = left.reduce((n, p) => n + p.boxes.length, 0), places = left.reduce((n, p) => n + p.boxes.length + p.atoms.length, 0);
  if (boxes * places > MAX_PAIRS) return out;
  const gap = (b: Rect, x1: number, y1: number, x2: number, y2: number) => Math.hypot(Math.max(b.x1 - x2, 0, x1 - b.x2), Math.max(b.y1 - y2, 0, y1 - b.y2));
  const apart = (p: Piece, o: Piece): number => {
    let d = Infinity;
    for (const b of p.boxes) {
      for (const a of o.atoms) d = Math.min(d, gap(b, a.x, a.y, a.x, a.y));
      for (const c of o.boxes) d = Math.min(d, gap(b, c.x1, c.y1, c.x2, c.y2));
    }
    return d;
  };
  const up = new Map<Piece, Piece>();
  const root = (p: Piece): Piece => {
    let r = p;
    while (up.has(r)) r = up.get(r)!;
    // (each piece on the way then points straight at it: a long row of ions is otherwise walked whole for every pair)
    for (let k = p; k !== r;) { const next = up.get(k)!; up.set(k, r); k = next; }
    return r;
  };
  const join = (p: Piece, o: Piece): void => { const a = root(p), b = root(o); if (a !== b) up.set(b, a); };
  const reach = doc.style.bondLength * 2.5;
  for (const p of left) {
    if (!p.boxes.length) continue;
    let near: { d: number; o: Piece } | null = null, within = false;
    for (const o of left) {
      // (a group is one salt: not joined to another group, nor to an ion out of reach)
      if (o.q * p.q >= 0 || (p.grouped && o.grouped)) continue;
      const d = apart(p, o);
      if (d <= reach) { join(p, o); within = true; }
      if (!p.grouped && !o.grouped && (!near || d < near.d)) near = { d, o };
    }
    if (near && !within && near.d > reach) join(p, near.o);
  }
  const salts = new Map<Piece, { q: number; first?: number }>();
  for (const p of left) {
    const r = root(p), s = salts.get(r);
    if (s) { s.q += p.q; s.first ??= p.first; } else salts.set(r, { q: p.q, first: p.first });
  }
  // (structures with no ion typed by them, for a salt whose charge they make up exactly)
  const bare = [...salts.values()].filter((s) => s.first === undefined && s.q);
  for (const s of salts.values()) {
    if (!s.q || s.first === undefined) continue;
    const used: typeof bare = [];
    let q = s.q;
    for (const b of bare) if (q && b.q * q < 0 && Math.abs(b.q) <= Math.abs(q)) { used.push(b); q += b.q; }
    if (!q) for (const b of used) bare.splice(bare.indexOf(b), 1);
    else out.set(s.first, s.q);
  }
  return out;
}

/** What the Warnings panel says for a salt left with a charge (unbalancedIons). */
export const unbalancedText = (q: number): string => `This salt's charges add up to ${signedCharge(q)}, so a counterion is missing or a charge is wrong.`;
