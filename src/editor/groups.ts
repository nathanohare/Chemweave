// Groups (Format > Group): structures, captions, arrows and shapes put together so they select
// and move as one, as in ChemDraw and PowerPoint. Each thing carries its group's number (grp);
// a structure is grouped whole. Groups are one level deep: grouping things already in groups
// makes one new group of everything.

import { Doc, type Atom } from '../model';
import { orbitalIdSource } from '../chem/orbitals';
import { groupNumberSource, groupsInUse, newGroupNumber } from '../group-numbers';
import type { Selection } from './arrange';

const empty = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** The group something is in, if any. */
export function groupOf(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'arrow' | 'shape', id: number): number | undefined {
  switch (kind) {
    case 'atom': return doc.atoms.get(id)?.grp;
    case 'bond': { const b = doc.bonds.get(id); return b ? doc.atoms.get(b.a1)?.grp : undefined; }
    case 'caption': return doc.captions.get(id)?.grp;
    case 'arrow': return doc.arrows.get(id)?.grp;
    case 'shape': return doc.shapes.get(id)?.grp;
  }
}

/** Which members of a group count: false for one that can't be picked (a hidden or locked one), which a click on a visible sibling leaves alone. */
export type MemberFilter = (kind: 'atom' | 'caption' | 'arrow' | 'shape', id: number) => boolean;

/** Everything in a group, with the bonds of its structures (only the members `ok` allows, when given). */
export function groupMembers(doc: Doc, grp: number, ok: MemberFilter = () => true): Selection {
  const sel = empty();
  for (const a of doc.atoms.values()) if (a.grp === grp && ok('atom', a.id)) sel.atoms.add(a.id);
  // (a structure is grouped whole: atoms of one drawn on in an earlier version, with no group of their own, are in it too)
  for (const id of sel.atoms) for (const n of doc.neighbors(id)) if (n.grp === undefined && ok('atom', n.id)) sel.atoms.add(n.id);
  for (const b of doc.bonds.values()) if (sel.atoms.has(b.a1) && sel.atoms.has(b.a2)) sel.bonds.add(b.id);
  for (const c of doc.captions.values()) if (c.grp === grp && ok('caption', c.id)) sel.captions.add(c.id);
  for (const r of doc.arrows.values()) if (r.grp === grp && ok('arrow', r.id)) sel.arrows.add(r.id);
  for (const s of doc.shapes.values()) if (s.grp === grp && ok('shape', s.id)) sel.shapes.add(s.id);
  return sel;
}

/** The groups that something selected is in. */
export function selectedGroups(doc: Doc, sel: Selection): Set<number> {
  const out = new Set<number>();
  const add = (g: number | undefined) => { if (g !== undefined) out.add(g); };
  const seen = new Set<number>();
  let grouped: boolean | undefined;
  for (const id of sel.atoms) {
    const own = doc.atoms.get(id)?.grp;
    add(own);
    if (own !== undefined || seen.has(id) || !(grouped ??= [...doc.atoms.values()].some((a) => a.grp !== undefined))) continue;
    // (an atom with no group of its own is in its structure's: groupMembers)
    const next = [id];
    seen.add(id);
    while (next.length) for (const n of doc.neighbors(next.pop()!)) {
      if (n.grp !== undefined) add(n.grp);
      else if (!seen.has(n.id)) { seen.add(n.id); next.push(n.id); }
    }
  }
  for (const id of sel.captions) add(doc.captions.get(id)?.grp);
  for (const id of sel.arrows) add(doc.arrows.get(id)?.grp);
  for (const id of sel.shapes) add(doc.shapes.get(id)?.grp);
  return out;
}

/** The selection grown to the whole of every group it touches (without the members `ok` refuses, when given: a hidden member is not picked through a visible one). */
export function withGroups(doc: Doc, sel: Selection, ok: MemberFilter = () => true): Selection {
  const out: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  for (const g of selectedGroups(doc, sel)) {
    const m = groupMembers(doc, g, ok);
    for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of m[k]) out[k].add(id);
  }
  return out;
}

/** Everything in the groups `goes`, and the atoms of no group in their structures, put in the group of `stay`. */
function joinGroups(doc: Doc, stay: Atom, goes: ReadonlySet<number>): void {
  const { grp, grpName, grpPath } = stay, to = { grp, grpName, grpPath }, all = new Set(goes).add(grp!);
  const atoms = new Set([...doc.atoms.values()].filter((a) => a.grp !== undefined && all.has(a.grp)).map((a) => a.id));
  // bounded: each atom is added once
  for (const id of atoms) for (const n of doc.neighbors(id)) if (n.grp === undefined) atoms.add(n.id);
  for (const id of atoms) if (doc.atoms.get(id)!.grp !== grp) doc.updateAtom(id, to);
  for (const c of [...doc.captions.values()]) if (c.grp !== undefined && goes.has(c.grp)) doc.updateCaption(c.id, to);
  for (const r of [...doc.arrows.values()]) if (r.grp !== undefined && goes.has(r.grp)) doc.updateArrow(r.id, to);
  for (const x of [...doc.shapes.values()]) if (x.grp !== undefined && goes.has(x.grp)) doc.updateShape(x.id, to);
}

/**
 * A structure is grouped whole: atoms this change joined to a grouped structure (drawn on, a ring or a template put on, a
 * structure outside the group bonded to it) go in its group, so sizing or moving the group takes them along. A bond
 * drawn between two groups makes them one, the group of the bond's first atom (or the only one with a name): sizing or
 * moving either alone would stretch the bond. Runs inside the edit, before frames refit.
 */
export function keepGroupsWhole(doc: Doc, before: ReadonlyMap<string, unknown>): void {
  for (const [key, was] of before) {
    // (only for a bond made by this change)
    if (key[0] !== 'b' || was) continue;
    const b = doc.bonds.get(Number(key.slice(1)));
    if (!b) continue;
    // (a structure pasted or read is as it came: its atoms are new too)
    const ends = [b.a1, b.a2].map((id) => doc.atoms.get(id)!), old = ends.filter((a) => before.get('a' + a.id) !== null);
    const met = new Map<number, Atom>();
    for (const a of old) if (a.grp !== undefined && !met.has(a.grp)) met.set(a.grp, a);
    if (!met.size && old.length < 2) continue;
    if (ends.every((a) => a.grp !== undefined) && old.length < 2) continue;
    // (every group reached through atoms of none, on either side of the bond, before any is joined)
    const next = ends.filter((a) => a.grp === undefined).map((a) => a.id), seen = new Set(next), direct = met.size;
    while (next.length) for (const n of doc.neighbors(next.pop()!)) { // bounded: each atom is taken once
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      if (n.grp === undefined) next.push(n.id); else if (!met.has(n.grp)) met.set(n.grp, n);
    }
    if (!met.size || (!direct && met.size < 2) || (met.size === 1 && !seen.size)) continue;
    // (a name given to only some of them is kept)
    const all = [...met.values()], stay = all[0].grpName ? all[0] : all.find((a) => a.grpName) ?? all[0];
    // (atoms of no group drawn on one group only: nothing else in the drawing changes, so it isn't looked through)
    if (met.size === 1) { const { grp, grpName, grpPath } = stay; for (const id of seen) if (doc.atoms.get(id)!.grp === undefined) doc.updateAtom(id, { grp, grpName, grpPath }); }
    else joinGroups(doc, stay, new Set([...met.keys()].filter((g) => g !== stay.grp)));
  }
}

/**
 * Group the selection (inside an edit): its structures whole, its captions, arrows and shapes,
 * and everything in groups it touches. Returns the new group's number, or null when there are
 * fewer than two things to group.
 */
export function groupSelection(doc: Doc, sel: Selection): number | null {
  let all = withGroups(doc, sel);
  // (a structure whose atoms are in several groups joins them: what else is in those comes too)
  // bounded: it goes round again only when it took in another group
  for (let had = -1, now = selectedGroups(doc, all).size; now !== had;) {
    had = now;
    const whole = new Set(all.atoms), seen = new Set<number>();
    for (const id of all.atoms) if (doc.atoms.has(id) && !seen.has(id)) for (const x of doc.fragmentOf(id)) { seen.add(x); whole.add(x); }
    all = withGroups(doc, { ...all, atoms: whole });
    now = selectedGroups(doc, all).size;
  }
  const atoms = new Set<number>();
  let things = 0;
  for (const id of all.atoms) {
    if (atoms.has(id) || !doc.atoms.has(id)) continue;
    things++;
    for (const x of doc.fragmentOf(id)) atoms.add(x);
  }
  things += all.captions.size + all.arrows.size + all.shapes.size;
  if (things < 2) return null;
  const grp = newGroupNumber(doc);
  // (a new group: none of the names of the groups it took in)
  for (const id of atoms) doc.updateAtom(id, { grp, grpName: undefined });
  for (const id of all.captions) doc.updateCaption(id, { grp, grpName: undefined });
  for (const id of all.arrows) doc.updateArrow(id, { grp, grpName: undefined });
  for (const id of all.shapes) doc.updateShape(id, { grp, grpName: undefined });
  return grp;
}

/** Take apart the groups the selection touches (inside an edit). False when none does. */
export function ungroupSelection(doc: Doc, sel: Selection): boolean {
  const groups = selectedGroups(doc, sel);
  if (!groups.size) return false;
  for (const g of groups) {
    const m = groupMembers(doc, g);
    for (const id of m.atoms) doc.updateAtom(id, { grp: undefined, grpName: undefined });
    for (const id of m.captions) doc.updateCaption(id, { grp: undefined, grpName: undefined });
    for (const id of m.arrows) doc.updateArrow(id, { grp: undefined, grpName: undefined });
    for (const id of m.shapes) doc.updateShape(id, { grp: undefined, grpName: undefined });
  }
  return true;
}

/** The other half of a bracket drawn as a pair with the bracket tool, if it is still there. */
export function bracketPartner(doc: Doc, id: number): number | undefined {
  const k = doc.shapes.get(id)?.bracketPair;
  if (k === undefined) return undefined;
  for (const s of doc.shapes.values()) if (s.id !== id && s.kind === 'bracket' && s.bracketPair === k) return s.id;
  return undefined;
}

/** A number for a new pair of brackets, not used by any other pair. */
export function newBracketPair(doc: Doc): number {
  let top = 0;
  for (const s of doc.shapes.values()) if (s.bracketPair !== undefined && s.bracketPair > top) top = s.bracketPair;
  return top + 1;
}

/** The selection with the other half of every selected bracket pair added (unless `ok` refuses it: a hidden half isn't picked through a visible one). */
export function withBracketPartners(doc: Doc, sel: Selection, ok: (shape: number) => boolean = () => true): Selection {
  let out: Selection | null = null;
  for (const id of sel.shapes) {
    const p = bracketPartner(doc, id);
    if (p === undefined || sel.shapes.has(p) || !ok(p)) continue;
    out ??= { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
    out.shapes.add(p);
  }
  return out ?? sel;
}

/** Give the groups among things just added new numbers of their own (inside an edit). */
export function freshGroups(doc: Doc, added: Selection): void {
  const mine = new Set<string>();
  for (const id of added.atoms) mine.add('a' + id);
  for (const id of added.captions) mine.add('c' + id);
  for (const id of added.arrows) mine.add('r' + id);
  for (const id of added.shapes) mine.add('s' + id);
  const fresh = groupNumberSource(groupsInUse(doc, (key) => mine.has(key)));
  const renum = new Map<number, number>();
  const next = (g: number) => { let n = renum.get(g); if (n === undefined) renum.set(g, (n = fresh())); return n; };
  // (the groups inside a group too: each keeps its place in the copy)
  const within = (g: number, path?: number[]) => ({ grp: next(g), ...(path ? { grpPath: path[0] === g ? path.map(next) : undefined } : {}) });
  for (const id of added.atoms) { const g = doc.atoms.get(id)?.grp; if (g !== undefined) doc.updateAtom(id, within(g, doc.atoms.get(id)?.grpPath)); }
  for (const id of added.captions) { const g = doc.captions.get(id)?.grp; if (g !== undefined) doc.updateCaption(id, within(g, doc.captions.get(id)?.grpPath)); }
  for (const id of added.arrows) { const g = doc.arrows.get(id)?.grp; if (g !== undefined) doc.updateArrow(id, within(g, doc.arrows.get(id)?.grpPath)); }
  for (const id of added.shapes) { const g = doc.shapes.get(id)?.grp; if (g !== undefined) doc.updateShape(id, within(g, doc.shapes.get(id)?.grpPath)); }
  // pasted orbitals too: each is a new orbital, so parts copied from two grouped orbitals don't read as one
  const usedOrbs: number[] = [];
  for (const s of doc.shapes.values()) if (!added.shapes.has(s.id) && s.orb?.id !== undefined) usedOrbs.push(s.orb.id);
  const nextOrb = orbitalIdSource(usedOrbs);
  // (by the group each is in too: two groups drawn apart can use the same number for different orbitals)
  const orbs = new Map<string, number>();
  for (const id of added.shapes) {
    const s = doc.shapes.get(id), o = s?.orb;
    if (!s || o?.id === undefined) continue;
    // (a π system's lobes are one object whatever groups they are in)
    const key = `${o.kind === 'pi' ? 'pi' : s.grp ?? ''}|${o.id}`;
    let n = orbs.get(key);
    if (n === undefined) orbs.set(key, (n = nextOrb()));
    doc.updateShape(id, { orb: { ...o, id: n } });
  }
  // pasted bracket pairs too, so a copy's halves pair with each other and not with the original's
  let top2 = 0;
  for (const s of doc.shapes.values()) if (!added.shapes.has(s.id) && s.bracketPair !== undefined && s.bracketPair > top2) top2 = s.bracketPair;
  const pairs = new Map<number, number>();
  for (const id of added.shapes) {
    const k = doc.shapes.get(id)?.bracketPair;
    if (k === undefined) continue;
    let n = pairs.get(k);
    if (n === undefined) pairs.set(k, (n = top2 + pairs.size + 1));
    doc.updateShape(id, { bracketPair: n });
  }
}
