// Which structure or ion a text box holding an ion is grouped with as one salt (the setting "Group
// counterions with adjacent oppositely charged species as one salt"). Boxes and species come in as
// functions, so this can be tried without the program's window.

import type { Atom, Caption, Doc } from '../model';
import type { Rect } from '../geom';
import { figureHeld } from '../editor/frames';
import { isHidden } from '../live/visible';
import { ionCharge, signedCharge } from './species';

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
        for (const x of doc.fragmentOf(at)) { counted.add(x); q += ionCharge(doc.atoms.get(x)!); }
      }
      for (const n of g?.captions ?? []) if (!caps.has(n)) { caps.add(n); q += chargeOf(n) ?? 0; }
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
    let q = 0, d = Infinity, hidden = false;
    for (const x of f) {
      const at = doc.atoms.get(x)!;
      if (gone(at)) hidden = true;
      q += ionCharge(at);
      d = Math.min(d, gap(at));
    }
    if (hidden || q * charge >= 0 || d > reach || (best && d >= best.d)) continue;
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

/**
 * The typed ions that leave a salt with a charge, each with the charge left: Mg²⁺ drawn with one Cl⁻
 * typed beside it is +1. The Warnings panel says so and nothing is changed; a saved file holds the ions
 * as they are drawn (countedIons in chem-formats.ts; the maintainer's choice). A salt is the structures and
 * text boxes of one group (Format ▸ Group), or a structure with the loose ions of the opposite charge
 * within 2.5 bond lengths whose nearest it is. One warning for each salt, on its first text box. None when
 * the whole drawing is balanced (two pyridiniums sharing one SO₄²⁻), nor for a typed ion with no structure
 * by it. `box` and `chargeOf` as for counterionPartner.
 */
export function unbalancedIons(doc: Doc, box: (caption: number) => Rect, chargeOf: (caption: number) => number | null): Map<number, number> {
  const out = new Map<number, number>();
  const ions = [...doc.captions.values()].flatMap((c) => { const q = isHidden(c) ? 0 : chargeOf(c.id) ?? 0; return q ? [{ c, q }] : []; });
  if (!ions.length || !doc.atoms.size) return out;
  const parts: { q: number; atoms: Atom[]; grp?: number }[] = [];
  const seen = new Set<number>();
  for (const a of doc.atoms.values()) {
    if (seen.has(a.id)) continue;
    const f = doc.fragmentOf(a.id);
    const atoms: Atom[] = [];
    let q = 0, hidden = false, grp: number | undefined;
    for (const x of f) {
      seen.add(x);
      const at = doc.atoms.get(x)!;
      atoms.push(at);
      if (isHidden(at)) hidden = true;
      q += ionCharge(at);
      grp ??= at.grp;
    }
    if (q && !hidden) parts.push({ q, atoms, ...(grp !== undefined ? { grp } : {}) });
  }
  if (!parts.length || parts.reduce((t, p) => t + p.q, 0) + ions.reduce((t, i) => t + i.q, 0) === 0) return out;
  // (each salt by its group, or by the structure when that is in none)
  const salts = new Map<number | object, { q: number; first?: number }>();
  const saltOf = (p: { grp?: number }): number | object => p.grp ?? p;
  for (const p of parts) { const k = saltOf(p); const s = salts.get(k); if (s) s.q += p.q; else salts.set(k, { q: p.q }); }
  const add = (k: number | object, i: { c: Caption; q: number }): void => { const s = salts.get(k)!; s.q += i.q; s.first ??= i.c.id; };
  const loose = ions.filter((i) => {
    if (i.c.grp === undefined || !salts.has(i.c.grp)) return true;
    add(i.c.grp, i);
    return false;
  });
  const reach = doc.style.bondLength * 2.5;
  for (const i of loose) {
    const b = box(i.c.id);
    let best: { d: number; k: number | object } | null = null;
    for (const p of parts) {
      if (p.q * i.q >= 0) continue;
      for (const a of p.atoms) {
        const d = Math.hypot(Math.max(b.x1 - a.x, 0, a.x - b.x2), Math.max(b.y1 - a.y, 0, a.y - b.y2));
        if (d <= reach && (!best || d < best.d)) best = { d, k: saltOf(p) };
      }
    }
    if (best) add(best.k, i);
  }
  for (const s of salts.values()) if (s.q && s.first !== undefined) out.set(s.first, s.q);
  return out;
}

/** What the Warnings panel says for a salt left with a charge (unbalancedIons). */
export const unbalancedText = (q: number): string => `The charges don't balance: this ion and the structure beside it add up to ${signedCharge(q)}. Add the missing counterions, or check the charges.`;
