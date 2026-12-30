// The chiral flag drawn beside a structure (Chemistry > Chiral Flag: a boxed Abs, Rel or Rac), as
// the molfile writer and readers use it. A molfile's chiral flag (BIOVIA CTfile Formats, 2020: the
// counts line in V2000, COUNTS in V3000) is 1 when the wedges show the absolute configuration and
// 0 when they show only the relative one; this program draws that as an Abs flag.
//
// A flag belongs to one structure, and says so: it is stuck (pinned, see Pin in model.ts) to an
// atom of the structure it was made for, by the Chiral Flag command or when a file is read. So it
// goes where the structure goes, and two flagged structures side by side each keep their own flag
// (review F1b-R01). ChemDraw keeps a flag inside its structure's fragment, which is how a CDXML
// file says the same thing. Only a flag that is stuck to nothing (moved far away by hand, or
// detached) falls back to the nearest structure, one flag to a structure.

import { CHIRAL_FLAGS, type Doc, type Pin, type Shape } from '../model';
import type { Vec } from '../geom';
import { arialWidth } from '../text-metrics';
import { atomDrawn } from '../editor/frames';
import { maxOf, minOf } from '../io/min-max';

export type ChiralFlag = 'Absolute' | 'Relative' | 'Racemic';

/**
 * What wedges on a structure with no chiral flag drawn beside it mean (Settings ▸ Preferences ▸
 * Stereochemistry). 'racemic', the default, is ChemDraw's reading and BIOVIA's (CTfile Formats
 * 2026, Stereochemistry: wedges without the chiral flag show "a mixture of the stereoisomer as
 * drawn and its enantiomer"): such a structure is saved with the chiral flag 0. 'absolute' takes
 * the wedges as one enantiomer, as if an Abs flag were drawn: saved with the flag 1 (STEABS). A
 * flag drawn beside a structure always wins.
 */
export const chiralPrefs: { unflagged: 'racemic' | 'absolute' } = { unflagged: 'racemic' };

/** Is this shape a chiral flag? */
export const isChiralFlag = (s: Shape): boolean => s.kind === 'symbol' && !!s.symbol && !!CHIRAL_FLAGS[s.symbol];

/** How far (in bond lengths) a flag stuck to nothing may be from a structure and still count as its flag. */
const LOOSE_REACH = 3;

const centre = (s: Shape) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });

/** A pin holding a flag to one atom: it moves with that atom, without turning round it. */
export function flagPin(doc: Doc, s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>, atomId: number): Pin | undefined {
  const a = doc.atoms.get(atomId);
  if (!a) return undefined;
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  return { on: 'atom', ref: [atomId], at: { x: c.x - a.x, y: c.y - a.y }, hand: 1, was: c };
}

/** The atom of `atomIds` nearest the flag's middle (the one to stick it to). */
function nearestOf(doc: Doc, s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>, atomIds: Iterable<number>): number | undefined {
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  let best: number | undefined, bestD = Infinity;
  for (const id of atomIds) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    const d = Math.hypot(a.x - c.x, a.y - c.y);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

/** Stick a flag to the structure made of these atoms (at its atom nearest the flag). */
export function stickFlag(doc: Doc, s: Shape, atomIds: Iterable<number>): void {
  const id = nearestOf(doc, s, atomIds);
  const pin = id === undefined ? undefined : flagPin(doc, s, id);
  if (pin) doc.updateShape(s.id, { pin });
}

/** The atom of the structure of atom `first` that a loose flag is nearest to, and is stuck to when it goes with the structure. */
export const flagAtom = (doc: Doc, s: Shape, first: number): number | undefined => nearestOf(doc, s, [...doc.fragmentOf(first)].filter((id) => !doc.atoms.get(id)!.multi));

/**
 * Stick a loose flag to the atom `atomId` of the structure it is read as belonging to, as it goes with it by `by`: at a place nearer another
 * molecule it would be read as that one's. Call inside an edit, before the flag or the atom is moved.
 */
export function carryFlag(doc: Doc, id: number, atomId: number, by: Vec): void {
  const s = doc.shapes.get(id), pin = s && flagPin(doc, s, atomId);
  if (pin) doc.updateShape(id, { x1: s.x1 + by.x, y1: s.y1 + by.y, x2: s.x2 + by.x, y2: s.y2 + by.y, pin: { ...pin, was: { x: pin.was.x + by.x, y: pin.was.y + by.y } } });
}

/** How far each shown flag stuck to no atom goes with its structure when atoms are given new places: as the atom nearest it does, which is given too. */
export function looseFlagMoves(doc: Doc, to: ReadonlyMap<number, { x?: number; y?: number }>): { flag: number; atom: number; by: Vec }[] {
  if (!to.size || ![...doc.shapes.values()].some((s) => isChiralFlag(s) && !s.pin && !s.locked)) return [];
  const out: { flag: number; atom: number; by: Vec }[] = [];
  for (const [first, s] of flagOwners(doc)) {
    const near = s.pin || s.locked ? undefined : flagAtom(doc, s, first), a = near === undefined ? undefined : doc.atoms.get(near), p = near === undefined ? undefined : to.get(near);
    if (a && p) out.push({ flag: s.id, atom: a.id, by: { x: (p.x ?? a.x) - a.x, y: (p.y ?? a.y) - a.y } });
  }
  return out;
}

/**
 * In `cut`, a copy of `doc` with some of its bonds taken out (ids kept), each part of a structure that had a chiral flag
 * has that flag: it said what the stereocenters of all of them mean, and is stuck to one atom only. An atom on its own gets none.
 * Gives the structures that are in parts now, with their flags.
 */
export function flagEachPart(doc: Doc, cut: Doc): { flag: Shape; parts: Set<number>[] }[] {
  const out: { flag: Shape; parts: Set<number>[] }[] = [];
  for (const [first, flag] of flagOwners(doc)) {
    if (!cut.shapes.has(flag.id)) continue;
    const seen = new Set<number>(), parts: Set<number>[] = [];
    for (const id of doc.fragmentOf(first)) {
      if (seen.has(id) || !cut.atoms.has(id)) continue;
      const part = cut.fragmentOf(id);
      for (const x of part) seen.add(x);
      if (part.size > 1) parts.push(part);
    }
    // (in one piece still: as it was, but one stuck to nothing is stuck to it, or it would go to the original the copy is put over)
    if (parts[0]?.size === doc.fragmentOf(first).size) { if (!flag.pin) stickFlag(cut, cut.shapes.get(flag.id)!, parts[0]); continue; }
    out.push({ flag, parts });
    // (the one it is beside keeps it where it is; each other has its own beside it)
    const near = nearestOf(doc, flag, doc.fragmentOf(first))!, beside = parts.find((part) => part.has(near));
    parts.forEach((part, i) => {
      if (part !== beside) {
        const box = flagBox(cut, part, Math.abs(flag.x2 - flag.x1), Math.abs(flag.y2 - flag.y1));
        // (the drawing's own flag goes to the first of them where the atom it is beside isn't there)
        if (beside || i) { stickFlag(cut, cut.addShape({ ...structuredClone(flag), id: undefined, ...box }), part); return; }
        cut.updateShape(flag.id, box);
      }
      stickFlag(cut, cut.shapes.get(flag.id)!, part);
    });
  }
  return out;
}

// (minOf and maxOf, not a spread into Math.min or Math.max: a structure of a few hundred thousand
// atoms would overflow the stack)

/**
 * Which structure each chiral flag belongs to: by the lowest atom id of the structure, its flag.
 * A flag that is shown and stuck to an atom belongs to that atom's structure; a loose flag that is shown, to the nearest
 * structure that has none (within a few bond lengths), the nearest flag first. `withHidden`: hidden flags count too (what
 * showing them again would give), for taking a structure's flags away.
 */
export function flagOwners(doc: Doc, withHidden = false): Map<number, Shape> {
  return ownersWith(doc, withHidden, new Map());
}

/** flagOwners, with the flags of `fixed` already given to their structures (they take no other). */
function ownersWith(doc: Doc, withHidden: boolean, fixed: Map<number, Shape>): Map<number, Shape> {
  const out = new Map<number, Shape>();
  const held = new Set<number>();
  for (const [k, s] of fixed) if (doc.shapes.has(s.id)) { out.set(k, s); held.add(s.id); }
  // (a flag that is hidden, in the Layers panel or as a hidden ChemDraw object, is not drawn, so it is no structure's, stuck to an atom or not)
  const flags = [...doc.shapes.values()].filter((s) => isChiralFlag(s) && !held.has(s.id) && (withHidden || (!s.hidden && !s.ole?.hidden)));
  if (!flags.length) return out;
  const fragKey = new Map<number, number>();
  const keyOf = (id: number) => {
    let k = fragKey.get(id);
    if (k === undefined) { const f = doc.fragmentOf(id); k = minOf(f); for (const x of f) fragKey.set(x, k); }
    return k;
  };
  const loose: Shape[] = [];
  for (const s of flags) {
    const at = s.pin?.on === 'atom' ? s.pin.ref[0] : undefined;
    if (at !== undefined && doc.atoms.has(at)) { const k = keyOf(at); if (!out.has(k)) out.set(k, s); }
    else loose.push(s);
  }
  if (!loose.length) return out;
  const L = doc.style.bondLength;
  const pairs: { s: Shape; k: number; d: number }[] = [];
  for (const s of loose) {
    const c = centre(s);
    const best = new Map<number, number>();
    // (an atom of a hidden figure isn't drawn, so a loose flag beside one is no flag of it; a locked figure's structure keeps its own flag, as locking changes nothing in what is saved)
    for (const a of doc.atomsNear(c, LOOSE_REACH * L)) {
      if (a.multi || !atomDrawn(doc, a.id)) continue;
      const d = Math.hypot(a.x - c.x, a.y - c.y), k = keyOf(a.id);
      if (d <= LOOSE_REACH * L && d < (best.get(k) ?? Infinity)) best.set(k, d);
    }
    for (const [k, d] of best) pairs.push({ s, k, d });
  }
  const taken = new Set<Shape>();
  for (const p of pairs.sort((a, b) => a.d - b.d)) {
    if (taken.has(p.s) || out.has(p.k)) continue;
    out.set(p.k, p.s);
    taken.add(p.s);
  }
  return out;
}

/** The chiral flag of the structure made of these atoms, if it has one. */
export function structureFlag(doc: Doc, atomIds: Iterable<number>): Shape | undefined {
  const first = [...atomIds].find((id) => doc.atoms.has(id));
  if (first === undefined) return undefined;
  return flagOwners(doc).get(minOf(doc.fragmentOf(first)));
}

/**
 * Remove every chiral flag of the structure made of these atoms, hidden ones too: the one it owns
 * (flagOwners) and every flag stuck to one of its atoms. A hidden flag left behind would come back
 * as the structure's flag when shown again (the maintainer's call: setting a flag replaces them all).
 */
export function removeStructureFlags(doc: Doc, atomIds: Iterable<number>): number {
  const keys = new Set<number>(), frag = new Set<number>();
  // (one walk for each structure, not one for each atom: a structure of a few hundred thousand atoms would take hours)
  for (const id of atomIds) {
    if (frag.has(id) || !doc.atoms.has(id)) continue;
    const f = doc.fragmentOf(id);
    for (const k of f) frag.add(k);
    keys.add(minOf(f));
  }
  if (!keys.size) return 0;
  // every other structure keeps the flags it has now: a loose flag that was another structure's only because this one
  // had a flag of its own must not become this one's, and go, once this one's are taken away. The flags shown go first,
  // to the structures they are drawn as (as the window and the files see them); a hidden flag then goes only to a
  // structure that shows none, so a hidden flag of this one can't hand its shown flag to the structure beside it
  const others = new Map([...ownersWith(doc, true, flagOwners(doc))].filter(([k]) => !keys.has(k)));
  const gone = new Set<number>();
  // (every flag stuck to one of its atoms, then each flag it owns, shown or hidden, loose ones within reach included, until none is left)
  for (const s of [...doc.shapes.values()]) {
    if (isChiralFlag(s) && s.pin?.on === 'atom' && frag.has(s.pin.ref[0])) { gone.add(s.id); doc.removeShape(s.id); }
  }
  // bounded: each pass takes one flag out of the drawing, and there are only so many
  for (;;) {
    const owners = ownersWith(doc, true, others);
    const own = [...keys].map((k) => owners.get(k)).find((f): f is Shape => !!f);
    if (!own) break;
    gone.add(own.id);
    doc.removeShape(own.id);
  }
  return gone.size;
}

/**
 * The chiral flags of the structures among these atoms, each atom to the flag of its own: a salt's cation and its counterion
 * each have theirs, or none.
 */
export function flagsOfSource(doc: Doc, atomIds: Iterable<number>): Map<number, Shape> {
  const out = new Map<number, Shape>(), owners = flagOwners(doc);
  if (!owners.size) return out;
  const done = new Set<number>(), held = new Set(atomIds);
  for (const id of held) {
    if (done.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id), flag = owners.get(minOf(frag));
    for (const x of frag) { done.add(x); if (flag && held.has(x)) out.set(x, flag); }
  }
  return out;
}

/** Draw the flags of flagsOfSource in `doc`, each beside the structure made from its own; `to` gives a source atom's atom there. */
export function putSourceFlags(doc: Doc, flags: ReadonlyMap<number, Shape>, to: (id: number) => number | undefined, width?: (text: string, size: number) => number): void {
  const done = new Set<number>();
  for (const [from, flag] of flags) {
    const id = to(from);
    if (id === undefined || done.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const x of frag) done.add(x);
    addChiralFlag(doc, frag, flag.symbol as ChiralFlag, width);
  }
}

/** Each atom's structure's chiral flag (atoms of a structure without one are left out), with the structure's lowest atom id; `known`: flagOwners already worked out. */
export function flagsByAtom(doc: Doc, atomIds: Iterable<number>, known?: Map<number, Shape>): Map<number, { flag: ChiralFlag; frag: number }> {
  const out = new Map<number, { flag: ChiralFlag; frag: number }>();
  const owners = known ?? flagOwners(doc);
  if (!owners.size) return out;
  const done = new Set<number>();
  for (const id of atomIds) {
    if (done.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const k of frag) done.add(k);
    const first = minOf(frag);
    const f = owners.get(first)?.symbol as ChiralFlag | undefined;
    if (!f) continue;
    for (const k of frag) out.set(k, { flag: f, frag: first });
  }
  return out;
}

/** Where a flag this wide and high goes for the structure made of these atoms: below it, at its right. */
function flagBox(doc: Doc, atomIds: Iterable<number>, w: number, h: number): { x1: number; y1: number; x2: number; y2: number } {
  const atoms = [...atomIds].map((id) => doc.atoms.get(id)!), L = doc.style.bondLength;
  const x2 = maxOf(atoms.map((a) => a.x)) + L * 0.3, y1 = maxOf(atoms.map((a) => a.y)) + L * 0.6;
  return { x1: x2 - w, y1, x2, y2: y1 + h };
}

/** Draw a chiral flag below and to the right of the structure made of these atoms (as Chemistry > Chiral Flag places it), stuck to it. */
export function addChiralFlag(doc: Doc, atomIds: Iterable<number>, flag: ChiralFlag, width?: (text: string, size: number) => number): number | null {
  const ids = [...atomIds].filter((id) => doc.atoms.has(id));
  const atoms = ids.map((id) => doc.atoms.get(id)!);
  if (!atoms.length) return null;
  const size = doc.style.captionSize || 10;
  const w = (width ?? arialWidth)(CHIRAL_FLAGS[flag], size) + 4, h = size * 1.15 + 4;
  const box = flagBox(doc, ids, w, h);
  const at = nearestOf(doc, box, ids);
  const pin = at === undefined ? undefined : flagPin(doc, box, at);
  return doc.addShape({ kind: 'symbol', symbol: flag, ...box, ...(pin ? { pin } : {}) }).id;
}
