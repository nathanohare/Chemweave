// Expand Generic Structure: a structure drawn with its variable parts (R groups, an element list
// such as [Cl, Br, I], a group on one of several ring positions) made into every real structure
// it stands for, each drawn in full. Ideas from ReShiki's generic-structure expansion
// (reshiki.com/developer/generic-structures); no code from it.

import { Doc, copyCrossing, enhancedGroupsFor, outsideValence, type Atom, type Bond, type Caption, type Shape } from '../model';
import { maxOf, minOf } from '../io/min-max';
import { fillLabels, rGroupsOf } from './rgroup';
import { graftGroup, isDrawnGroup, OWN_FIELDS, settleGroupFlags, type DrawnGroup, type GroupValue, type PutGroup } from './rgroup-draw';
import { toMolfile, type MolExport } from './molfile';
import { keepLabelEnds } from './label-ends';
import { anyGroupNames, isElementList } from './labels';
import { wholeByText } from './label-respell';
import { readSpecies } from './species';
import { elementNumber, hasImplicitH, implicitHydrogens, isMetal, statedH } from './elements';
import { structureBox } from '../editor/attached';
import type { Measure } from '../editor/arrange';
import { addChiralFlag, flagOwners as ownersOf, flagsByAtom, flagsOfSource, isChiralFlag, putSourceFlags, type ChiralFlag } from './chiral-flag';
import { groupNumberSource, groupsInUse } from '../group-numbers';
import { makePin, pointShape, repinned, shapeAxis } from './pins';
import { bracketedCopy, bracketsAt, markBracketsUnsettled } from './bracket-refit';
import { newBracketPair } from '../editor/groups';

/** A variable part of a generic structure, and what it can be. */
export type GenericSite =
  /** An R group (R1, X, Ar…) on these atoms: each choice is typed as an atom label is (Me, OMe, H). */
  | { kind: 'rgroup'; label: string; atoms: number[] }
  /** An element list ([Cl, Br, I]) on one atom: each choice is one of the elements. */
  | { kind: 'list'; atom: number; label: string; elements: string[] }
  /**
   * A variable attachment: the group on `sub` bonded through `bond` to one of `ring`'s atoms.
   * `hydrogens[i]` is how many hydrogens `ring[i]` has to give up and `order` how many the group
   * takes (its bond's order: 2 for =O), so groups from every attachment together can be kept from
   * overloading one atom (see `validPick`). A ring atom the group is already bonded to (a tether)
   * is not offered.
   */
  | { kind: 'position'; point: number; bond: number; sub: number; ring: number[]; hydrogens: number[]; order: number };

/**
 * The R groups (R1, R2, X, Ar…) written in a structure's labels, alone or inside longer ones (OR1),
 * and its element lists of two or more elements ([Cl, Br, I], as Expand Generic Structure takes
 * them; [Pd] is one metal): what makes a structure stand for several compounds, with no formula or
 * mass of its own (the Analysis panel, Attach Descriptors, the Stoichiometry Table).
 */
export function genericNamesOf(doc: Doc, atomIds: Iterable<number>): string[] {
  const ids = new Set(atomIds);
  const groups = new Set<string>();
  for (const id of ids) {
    const a = doc.atoms.get(id);
    // (Ar and Het too, and a contracted label whose group has a wildcard atom, OR1 for O*, #366)
    // (but not a lone label, bonded to nothing, that is a known reagent or formula, LDA, TEA, NaHMDS,
    // TBAF: its letters L, A, E and M are not R groups there, as the label reads as one species;
    // bonded, C–TEA, it is read as letters and still named)
    if (!a) continue;
    const names = anyGroupNames(a);
    if (names.length && a.label && !a.group && !(doc.adj.get(id)?.length) && readSpecies(a.label)) continue;
    // (nor a salt or a solvent read whole by its text, TBA2PdCl4 or GLYME: its letters A, E, G, L and M are no groups; an R or an X in it still is)
    if (names.length && a.label && !a.group && !doc.adj.get(id)?.length && names.every((t) => /^[AEGLMQ]$/.test(t)) && (/^glyme$/i.test(a.label) || wholeByText(a.label))) continue;
    for (const t of names) groups.add(t);
  }
  // (one spelling for each list: [Cl,Br], [Cl, Br] and [Br, Cl] are the same choice, named once,
  // as first met)
  const lists = new Map<string, string>();
  for (const s of genericSites(doc, ids)) if (s.kind === 'list') { const k = [...s.elements].sort().join(','); if (!lists.has(k)) lists.set(k, `[${s.elements.join(', ')}]`); }
  return [...[...groups].sort((p, q) => p.localeCompare(q, undefined, { numeric: true })), ...[...lists.values()].sort()];
}

/** The variable parts of a structure, in the order a reader meets them (R groups, then lists, then positions). With `inLabels`, R groups inside longer labels too (the R of OR). */
export function genericSites(doc: Doc, atomIds: Iterable<number>, inLabels = false): GenericSite[] {
  const ids = [...atomIds].filter((id) => doc.atoms.has(id));
  const out: GenericSite[] = rGroupsOf(doc, ids, inLabels).map((g) => ({ kind: 'rgroup', label: g.label, atoms: g.atoms }));
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    if (a.label && !a.multi && isElementList(a.label)) {
      const elements = a.label.trim().slice(1, -1).split(',').map((s) => s.trim()).filter((s) => s);
      // [Pd] is one metal written in brackets, not a choice
      if (elements.length < 2) continue;
      out.push({ kind: 'list', atom: id, label: a.label.trim(), elements });
    }
  }
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    if (!a.multi || !a.variable) continue;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      const sub = b.a1 === id ? b.a2 : b.a1;
      if (doc.atoms.get(sub)?.multi) continue;
      // only the ring atoms that still have a hydrogen to give up (not one that already carries a group)
      // a double bond (=O) takes two hydrogens; an atom the group is already bonded to isn't offered again
      const order = Math.max(1, Math.round(b.order));
      const ring = a.multi.filter((m) => doc.atoms.has(m) && freeHydrogens(doc, m) >= order && !doc.bondBetween(m, sub));
      out.push({ kind: 'position', point: id, bond: bid, sub, ring, hydrogens: ring.map((m) => freeHydrogens(doc, m)), order });
    }
  }
  return out;
}


/** Whether an unlabelled atom has a hydrogen a group could take the place of. */
export function freeValence(doc: Doc, id: number): boolean {
  return freeHydrogens(doc, id) > 0;
}

/**
 * How many hydrogens an unlabeled atom has that groups could take the place of (0 for a labeled
 * atom or a multicenter point): the hydrogens the drawing gives it, worked out as the drawing does
 * (Doc.valenceSum: a ring NH between aromatic bonds, as pyrrole's, keeps its H), less no bond to a
 * multicenter point.
 */
export function freeHydrogens(doc: Doc, id: number): number {
  const a = doc.atoms.get(id);
  if (!a || a.label || a.multi) return 0;
  let toPoints = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (!outsideValence(b) && doc.atoms.get(b.a1 === id ? b.a2 : b.a1)?.multi) toPoints += b.order;
  }
  // (valenceSum has the radical's electrons in it already)
  return hasImplicitH(a.z) ? implicitHydrogens(a.z, doc.valenceSum(id) - toPoints, a.charge) : 0;
}

/** One choice for every site, in the order of `genericSites`: a label, an element, a group drawn in the R-Group Table, or a ring atom's id. */
export type GenericPick = (string | number | DrawnGroup)[];

/**
 * Every combination of the choices, the first site changing slowest (R1 = Me with each R2, then
 * R1 = Et…). Stops at `cap` + 1 so a huge product is noticed without being made.
 */
export function combinations(choices: readonly (readonly (string | number)[])[], cap = Infinity): GenericPick[] {
  if (choices.some((c) => !c.length)) return [];
  const out: GenericPick[] = [];
  const walk = (i: number, acc: GenericPick): boolean => {
    if (i === choices.length) { out.push([...acc]); return out.length <= cap; }
    for (const c of choices[i]) { acc.push(c); const go = walk(i + 1, acc); acc.pop(); if (!go) return false; }
    return true;
  };
  walk(0, []);
  return out;
}

/**
 * Whether a pick can be drawn: two groups on one variable attachment can't take the same ring
 * atom, and no ring atom takes more, from all the attachments together, than it has hydrogens
 * to give up: each group takes as many as its bond's order (a ring CH takes one single-bonded
 * group, a ring CH2 two, or one =O).
 */
export function validPick(sites: readonly GenericSite[], pick: GenericPick): boolean {
  const used = new Set<string>();
  const taken = new Map<number, number>();
  for (const [i, s] of sites.entries()) {
    if (s.kind !== 'position' || pick[i] === '' || pick[i] === undefined) continue;
    const k = s.point + ':' + pick[i];
    if (used.has(k)) return false;
    used.add(k);
    const at = Number(pick[i]);
    const n = (taken.get(at) ?? 0) + s.order;
    taken.set(at, n);
    const room = s.hydrogens[s.ring.indexOf(at)];
    if (room !== undefined && n > room) return false;
  }
  return true;
}

/** How many steps `placeGroups` takes at most: far more than any real drawing's groups need. */
const PLACE_STEPS = 20000;

/**
 * A ring atom for every variable attachment's group at once ('' for the other sites): no ring atom
 * gives up more hydrogens than it has, and no two atoms are joined twice (a group tied to a ring
 * through two attachments is bonded to two of its atoms). The choices are gone through, the group
 * with the fewest left first, so one that can go anywhere never takes the only place another has.
 * Null when they don't all fit. (Two groups on one attachment may share a CH2 here, where the
 * formula is all that is asked; `validPick`, for drawing each compound, keeps them apart.)
 */
export function placeGroups(sites: readonly GenericSite[]): GenericPick | null {
  const pick: GenericPick = sites.map(() => '');
  const left = new Map<number, number>();
  const joined = new Set<string>();
  const pair = (p: number, q: number) => (p < q ? `${p},${q}` : `${q},${p}`);
  const todo = new Map<number, Extract<GenericSite, { kind: 'position' }>>();
  for (const [i, s] of sites.entries()) {
    if (s.kind !== 'position') continue;
    todo.set(i, s);
    s.ring.forEach((m, j) => left.set(m, s.hydrogens[j]));
  }
  let steps = 0;
  const go = (): boolean => {
    if (!todo.size) return true;
    if (++steps > PLACE_STEPS) return false;
    let next = -1, open: number[] = [];
    for (const [i, s] of todo) {
      const can = s.ring.filter((m) => left.get(m)! >= s.order && !joined.has(pair(m, s.sub)));
      if (!can.length) return false;
      if (next < 0 || can.length < open.length) { next = i; open = can; }
    }
    const s = todo.get(next)!;
    todo.delete(next);
    for (const m of open) {
      const k = pair(m, s.sub);
      left.set(m, left.get(m)! - s.order);
      joined.add(k);
      pick[next] = m;
      if (go()) return true;
      left.set(m, left.get(m)! + s.order);
      joined.delete(k);
    }
    pick[next] = '';
    todo.set(next, s);
    return false;
  };
  return go() ? pick : null;
}

/** A comma-separated list of choices as typed (Me, Et, Ph): trimmed, empty ones left out. A comma in brackets, or between two locants (3,5-Me2C6H3, "3, 5-Me2C6H3", N,N-Me2NC6H4), parts none. */
export function splitChoices(text: string): string[] {
  const out: string[] = [];
  let from = 0, depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth) depth--;
    else if (ch === ',' && !locants(text.slice(Math.max(from, i - 8), i), text.slice(i + 1, i + 40)) && !(depth && /[)\]]/.test(text.slice(i)))) { out.push(text.slice(from, i)); from = i + 1; depth = 0; }
  }
  out.push(text.slice(from));
  // (a name's numbered locants are written without the spaces, 3,5-, however they were typed)
  return out.map((s) => s.trim().replace(/(\d{1,2}[′']?),\s+(?=\d{1,2}[′']?\s*[,-])/g, '$1,')).filter((s) => s);
}
/** Whether a comma with this before and after it is between two locants of one name: numbers with a hyphen after the last of them, or one letter twice. */
function locants(before: string, after: string): boolean {
  if (/(?:^|[\s,-])\d{1,2}[′']?$/.test(before)) {
    if (/^\d{1,2}[′']?(?:,\d{1,2}[′']?){0,9}-/.test(after)) return true;
    // (or typed with a space after each comma, "3, 5-Me2C6H3", as people write a list: not where a number alone ends it, "1, 2-4")
    if (/^\s*\d{1,2}[′']?(?:\s*,\s*\d{1,2}[′']?){0,9}\s*-(?!\d+\s*(?:,|$))/.test(after)) return true;
  }
  const letter = /(?:^|[\s,-])([NOS])[′']?$/.exec(before)?.[1];
  return letter !== undefined && after[0] === letter && /^.[′']?-/.test(after);
}

/**
 * The bond length a structure is drawn at: the median of its bonds' lengths, which is the style's
 * unless the structure was scaled by hand or came from a drawing with longer or shorter bonds
 * (a bond stretched by hand counts for little). The style's when it has no bonds to go by.
 */
export function ownBondLength(doc: Doc, atomIds: Iterable<number>): number {
  const ids = new Set(atomIds);
  const lens: number[] = [];
  const seen = new Set<number>();
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
    if (seen.has(bid)) continue;
    seen.add(bid);
    const b = doc.bonds.get(bid)!;
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    // (a hapto bond to a multicentre point isn't a bond length, and a conformer's bonds are foreshortened)
    if (!p || !q || p.multi || q.multi || !ids.has(b.a1) || !ids.has(b.a2) || p.xyz || q.xyz) continue;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d > 1e-6) lens.push(d);
  }
  if (!lens.length) return doc.style.bondLength || 14.4;
  lens.sort((x, y) => x - y);
  const m = lens.length >> 1;
  return lens.length % 2 ? lens[m] : (lens[m - 1] + lens[m]) / 2;
}

const rot = (x: number, y: number, t: number) => ({ x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) });

/** An element typed for a site (Cl, D, T) as the atom it makes: element number and isotope. */
function elementAtom(t: string): { z: number; isotope: number } | null {
  if (t === 'D') return { z: 1, isotope: 2 };
  if (t === 'T') return { z: 1, isotope: 3 };
  const z = elementNumber(t);
  return z !== undefined && z > 0 ? { z, isotope: 0 } : null;
}

/**
 * The structure with these choices made, as a Doc of its own with the same atom and bond ids as
 * the source (so a caller can tell which atoms came from where). An R group typed H at the end of
 * a plain bond can be left out when its neighbor gains an implicit hydrogen. On a metal, a
 * wedge, a hash or inside a chain, or with a charge, an unpaired electron or a mass number of its
 * own, the H stays drawn. An empty choice
 * leaves the site as drawn.
 */
export function buildVariant(src: Doc, atomIds: Iterable<number>, sites: readonly GenericSite[], pick: GenericPick, failed?: Set<string>): Doc {
  const ids = new Set([...atomIds].filter((id) => src.atoms.has(id)));
  const tmp = new Doc();
  tmp.style = src.style;
  tmp.edit('expand', () => {
    // plain atoms first, then multicentre points (they need their atoms in place)
    const order = [...ids].sort((p, q) => Number(!!src.atoms.get(p)!.multi) - Number(!!src.atoms.get(q)!.multi));
    for (const id of order) {
      const a = src.atoms.get(id)!;
      const { x, y, z, ...rest } = a;
      tmp.addAtom(x, y, z, { ...rest, ...(a.multi ? { multi: a.multi.filter((m) => ids.has(m)) } : {}), ...(a.ringOf ? { ringOf: a.ringOf.filter((m) => ids.has(m)) } : {}) });
    }
    const seen = new Set<number>();
    for (const id of ids) for (const bid of src.adj.get(id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      const b = src.bonds.get(bid)!;
      if (!ids.has(b.a1) || !ids.has(b.a2)) continue;
      const { a1, a2, order: o, display, ...rest } = b;
      tmp.addBond(a1, a2, o, display, rest);
    }
    const L = ownBondLength(src, ids);
    // typed as an atom label is read (Cl, Me, Ac, Ts…), as the R-Group Table reads it: Ac is acetyl, not actinium
    // (none of the file's reading of the label it replaces: its stated-H mark, its group, its inner
    // atoms, its letter marks or raised digits)
    const fresh = { fileLabel: undefined, hByRule: undefined, group: undefined, cdxInner: undefined, labelMarks: undefined, supDigits: undefined };
    const relabel = (id: number, t: string) => tmp.updateAtom(id, { z: 6, isotope: 0, label: t, ...fresh });
    // how many groups go on each ring atom, and how many of them are placed so far, so that two on
    // one ring CH2 are drawn side by side, not on top of each other
    const onAtom = new Map<number, number>(), placedOn = new Map<number, number[]>();
    sites.forEach((s, i) => {
      if (s.kind === 'position' && pick[i] !== undefined && pick[i] !== '') onAtom.set(Number(pick[i]), (onAtom.get(Number(pick[i])) ?? 0) + 1);
    });
    const points = new Set<number>();
    // positions first: the group moves to its ring atom while its bond to the point is still there
    sites.forEach((s, i) => {
      if (s.kind !== 'position') return;
      const v = pick[i];
      if (v === undefined || v === '') return;
      const ring = Number(v);
      const P = tmp.atoms.get(s.point), S = tmp.atoms.get(s.sub), R = tmp.atoms.get(ring);
      if (!P || !S || !R) return;
      points.add(s.point);
      const b = tmp.bonds.get(s.bond);
      // The ring's side: the chosen atom and the point's ring atoms, and all that is bonded to them
      // without going through the group or the point. The group's side is every atom reached from
      // `sub` without going back through the point and without entering the ring's side, so a
      // group that is also tied to a ring atom (a tether, a bridge) moves alone: the ring and what
      // hangs on it stay where they were drawn. The tether bond is kept and stretches (or
      // shortens) as the group moves: the structure stays whole and bonded as drawn, and Clean Up
      // Structure can tidy the length afterwards. Known limitation (the stretch): a tether that
      // leaves a group atom further from `sub` than `sub` itself splits the group, since that
      // atom is reached from the ring's side and stays put: only `sub` moves, the ring stays, and
      // the formula and bonds are right but the bridge is drawn stretched.
      const fixed = new Set<number>([ring, ...(P.multi ?? [])].filter((id) => id !== s.sub));
      const walk = [...fixed];
      while (walk.length) {
        const at = walk.pop()!;
        for (const bid of tmp.adj.get(at) ?? []) {
          const bb = tmp.bonds.get(bid)!;
          const o = bb.a1 === at ? bb.a2 : bb.a1;
          if (o === s.point || o === s.sub || fixed.has(o)) continue;
          fixed.add(o);
          walk.push(o);
        }
      }
      // A metal bonded to the middle of a ring (a hapto bond, as in ferrocene) goes with that ring:
      // the ring's multicentre points (not variable attachments), what they are bonded to, and
      // what hangs on that, are all fixed when the ring is.
      const hapto = (c: number) => { const a = tmp.atoms.get(c); return !!a?.multi && !a.variable; };
      const fixAround = (): void => {
        const todo = [...fixed];
        while (todo.length) {
          const at = todo.pop()!;
          const near: number[] = [...(tmp.centresOf.get(at) ?? [])].filter((c) => hapto(c) && !fixed.has(c));
          for (const bid of tmp.adj.get(at) ?? []) { const bb = tmp.bonds.get(bid)!; near.push(bb.a1 === at ? bb.a2 : bb.a1); }
          if (hapto(at)) near.push(...tmp.atoms.get(at)!.multi!);
          for (const o of near) {
            if (o === s.point || o === s.sub || fixed.has(o) || !tmp.atoms.has(o)) continue;
            fixed.add(o);
            todo.push(o);
          }
        }
      };
      fixAround();
      // The group's side also takes the multicentre points all of whose atoms it holds (a hapto-bonded
      // ring on the group), the metal bonded to them and everything on that (the metal's other ring).
      const side = new Set<number>([s.sub]);
      const stack = [s.sub];
      while (stack.length) {
        const at = stack.pop()!;
        const near: number[] = [];
        for (const bid of tmp.adj.get(at) ?? []) { const bb = tmp.bonds.get(bid)!; near.push(bb.a1 === at ? bb.a2 : bb.a1); }
        for (const c of tmp.centresOf.get(at) ?? []) if (hapto(c) && tmp.atoms.get(c)!.multi!.every((m) => side.has(m) || !tmp.atoms.has(m))) near.push(c);
        // a point reached from its metal brings its atoms
        if (hapto(at)) near.push(...tmp.atoms.get(at)!.multi!);
        for (const o of near) {
          if (o === s.point || side.has(o) || fixed.has(o) || !tmp.atoms.has(o)) continue;
          side.add(o);
          stack.push(o);
        }
      }
      // turn the group about `sub` so its bond points away from the chosen atom's other bonds (not
      // counting the groups placed on it here, which share the open side with this one)
      const earlier = placedOn.get(ring) ?? [];
      let ux = 0, uy = 0;
      const others: number[] = [];
      const otherIds: number[] = [];
      for (const bid of tmp.adj.get(ring) ?? []) {
        const bb = tmp.bonds.get(bid)!;
        const o = tmp.atoms.get(bb.a1 === ring ? bb.a2 : bb.a1);
        if (!o || o.multi || side.has(o.id) || earlier.includes(o.id)) continue;
        const d = Math.hypot(o.x - R.x, o.y - R.y) || 1;
        ux -= (o.x - R.x) / d; uy -= (o.y - R.y) / d;
        others.push(Math.atan2(o.y - R.y, o.x - R.x));
        otherIds.push(o.id);
      }
      // the open side: the gap between the ring's two bonds, outside the ring; with a substituent
      // already drawn on the atom, or at a ring fusion (three bonds at about 120°, which cancel), the
      // gap outside every ring: not the inside of this ring, nor of the ring the other bond belongs to
      // (two bonds that close a ring with the atom hold that ring's middle between them). Of two
      // gaps as wide as each other the one whose place is farther from the atoms drawn there is taken,
      // not the one at the lower angle.
      let open = (2 * Math.PI) / 3;
      let sideOpen = false;
      if (others.length >= 3) {
        const TAU = 2 * Math.PI;
        const inward = Math.atan2(P.y - R.y, P.x - R.x);
        const closesRing = (from: number, to: number): boolean => {
          // (a short way from one neighbour to the other that doesn't go through the atom)
          let level = [from];
          const seenAt = new Set<number>([ring, from]);
          for (let step = 0; step < 6 && level.length; step++) {
            const next: number[] = [];
            for (const at of level) for (const bid of tmp.adj.get(at) ?? []) {
              const bb = tmp.bonds.get(bid)!;
              const o = bb.a1 === at ? bb.a2 : bb.a1;
              if (seenAt.has(o)) continue;
              if (o === to) return true;
              seenAt.add(o);
              if (!tmp.atoms.get(o)?.multi) next.push(o);
            }
            level = next;
          }
          return false;
        };
        const order = others.map((_, i) => i).sort((p, q) => others[p] - others[q]);
        const free = (at: number, size: number): number => {
          // how far the new group's place is from the nearest atom drawn there
          const mid = at + size / 2;
          const px = R.x + Math.cos(mid) * L, py = R.y + Math.sin(mid) * L;
          let near = Infinity;
          for (const o of tmp.atoms.values()) if (o.id !== ring && !o.multi && !side.has(o.id)) near = Math.min(near, Math.hypot(o.x - px, o.y - py));
          return near;
        };
        let best: { at: number; size: number; room: number } | null = null;
        order.forEach((i, k) => {
          const j = order[(k + 1) % order.length];
          const at = others[i];
          const size = (k + 1 < order.length ? others[j] : others[j] + TAU) - at;
          const into = (((inward - at) % TAU) + TAU) % TAU;
          if (into < size || closesRing(otherIds[i], otherIds[j])) return;
          const room = free(at, size);
          if (!best || size > best.size + 0.1 || (Math.abs(size - best.size) <= 0.1 && room > best.room + 1e-9)) best = { at, size, room };
        });
        if (best) {
          const g = best as { at: number; size: number };
          const mid = g.at + g.size / 2;
          ux = Math.cos(mid); uy = Math.sin(mid);
          open = g.size;
          sideOpen = true;
        }
      }
      if (!sideOpen && Math.hypot(ux, uy) < 1e-6) { ux = R.x - P.x; uy = R.y - P.y; }
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      // two or more groups on one ring atom share out the open side evenly (the gap between the
      // ring's two bonds, outside the ring), the first one placed turned one way, the next the other
      const many = onAtom.get(ring) ?? 1;
      if (many > 1) {
        if (!sideOpen && others.length === 2) {
          let inner = Math.abs(others[0] - others[1]);
          if (inner > Math.PI) inner = 2 * Math.PI - inner;
          open = 2 * Math.PI - inner;
        }
        const gap = open / (many + 1);
        const turn = (earlier.length - (many - 1) / 2) * gap;
        const r = rot(ux, uy, turn);
        ux = r.x; uy = r.y;
      }
      placedOn.set(ring, [...earlier, s.sub]);
      const t = Math.atan2(uy, ux) - Math.atan2(S.y - P.y, S.x - P.x);
      const nx = R.x + ux * L, ny = R.y + uy * L;
      const old = new Map([...side].map((id) => [id, { x: tmp.atoms.get(id)!.x, y: tmp.atoms.get(id)!.y }]));
      const before = new Map([...side].map((id) => [`a${id}`, tmp.atoms.get(id)!])).set(`a${ring}`, { ...R, x: P.x, y: P.y });
      for (const id of side) {
        const p = old.get(id)!;
        const r = rot(p.x - S.x, p.y - S.y, t);
        tmp.updateAtom(id, { x: nx + r.x, y: ny + r.y });
      }
      // the new bond keeps the old one's look and its direction (a wedge still starts where it did)
      if (b) {
        const { id: _id, a1, a2: _a2, order: o, display, beginAttach, endAttach, ...rest } = b;
        tmp.removeBond(b.id);
        // (a group already bonded straight to the chosen atom keeps that bond: no second one beside it)
        if (tmp.bondBetween(ring, s.sub)) return;
        // (the group's label keeps the character its bond meets, BeginAttach or EndAttach; the
        // point's, which the ring atom takes over, isn't the ring atom's)
        if (a1 === s.sub) tmp.addBond(s.sub, ring, o, display, { ...rest, ...(beginAttach !== undefined ? { beginAttach } : {}) });
        else tmp.addBond(ring, s.sub, o, display, { ...rest, ...(endAttach !== undefined ? { endAttach } : {}) });
      } else if (!tmp.bondBetween(ring, s.sub)) tmp.addBond(ring, s.sub);
      // (turned with the group, its CO2 or CONH still has each bond at the end it was drawn at)
      keepLabelEnds(tmp, before, (id) => side.has(id));
    });
    // the points are gone once all their groups are placed (one still holding a group left as drawn,
    // its choice empty, stays with it)
    for (const p of points) if (tmp.atoms.has(p) && !tmp.degree(p)) tmp.removeAtom(p);
    // R groups inside longer labels (the R of OR): written in, or their label drawn out for a drawn one, its R groups filled in below
    const values = Object.fromEntries(sites.flatMap((s, i): [string, GroupValue][] => { const v = pick[i]; return s.kind === 'rgroup' && v !== undefined && v !== '' ? [[s.label, isDrawnGroup(v) ? v : String(v)]] : []; }));
    const own = (s: GenericSite) => (s.kind === 'rgroup' ? s.atoms.filter((id) => tmp.atoms.get(id)?.label === s.label) : []);
    const whole = sites.map(own), made = fillLabels(tmp, new Set(sites.flatMap((s, i) => (s.kind === 'rgroup' ? s.atoms.filter((id) => !whole[i].includes(id)) : []))), values, L, failed);
    const rAtoms = sites.map((s, i) => [...whole[i], ...(s.kind === 'rgroup' ? made.filter((id) => tmp.atoms.get(id)?.label === s.label) : [])]);
    const put: PutGroup[] = [], typed: [id: number, label: string][] = [];
    sites.forEach((s, i) => {
      const v = pick[i];
      if (v === undefined || v === '' || s.kind === 'position') return;
      if (isDrawnGroup(v)) {
        for (const id of rAtoms[i]) if (!graftGroup(tmp, id, v, L, put)) failed?.add(s.label);
        return;
      }
      if (s.kind === 'rgroup') {
        const t = String(v).trim();
        for (const id of rAtoms[i]) {
          if (!tmp.atoms.has(id)) continue;
          if (t !== 'H') { relabel(id, t); typed.push([id, s.label]); continue; }
          const a = tmp.atoms.get(id)!;
          // (a mass number the R group has, when it is one of hydrogen's: D or T)
          const isotope = a.isotope === 2 || a.isotope === 3 ? a.isotope : 0;
          // one with a charge, an unpaired electron or a mass of its own (the H+ beside an acetate, a
          // hydride, H•, D) is more than a hydrogen its neighbor shows without it: it always stays drawn
          const plain = !a.charge && !a.radical && !isotope;
          const bonds = [...(tmp.adj.get(id) ?? [])].map((bid) => tmp.bonds.get(bid)!);
          const b = bonds[0];
          const neighbor = b && tmp.atoms.get(b.a1 === id ? b.a2 : b.a1);
          // A variable attachment with no substituent disappears. At an ordinary atom the group
          // can disappear only if the atom then has exactly one more implicit hydrogen, which is
          // tried on the drawing itself (a ring N's hydrogen comes from its ring, a metal's
          // neighbor's from what the metal bond takes): never on a metal or tin (statedH: their
          // hydrogens are written, not worked out), nor where the freed valence goes to a metal bond
          // instead (Pd–PHMe2 would become the phosphido Pd–PMe2; Doc.valenceSum)
          const implicit = (a: Atom, bond: Bond): boolean => {
            if (a.multi || a.label || !hasImplicitH(a.z) || statedH(a.z) || isMetal(a.z)) return false;
            const hydrogens = () => implicitHydrogens(a.z, tmp.valenceSum(a.id), a.charge);
            const before = hydrogens();
            const { id: bondId, a1, a2, order, display, ...rest } = bond;
            tmp.removeBond(bondId);
            const after = hydrogens();
            tmp.addBond(a1, a2, order, display, { ...rest, id: bondId });
            return after === before + 1;
          };
          if (plain && bonds.length === 1 && b.display === 'solid' && b.order === 1 && neighbor && (neighbor.variable || implicit(neighbor, b))) {
            const pt = [...(tmp.centresOf.get(id) ?? [])];
            tmp.removeAtom(id);
            for (const c of pt) if (tmp.atoms.get(c)?.variable && !tmp.degree(c)) tmp.removeAtom(c);
          } else if (plain && !bonds.length && !tmp.centresOf.get(id)?.length && tmp.atoms.size > 1) {
            // (bonded to nothing, there is no hydrogen to show: left as an atom it would add an H to the formula)
            tmp.removeAtom(id);
          } else if (isotope && !bonds.length && !a.charge && !a.radical) {
            // (D or T bonded to nothing, drawn as choosing "D" draws it: a bare atom would take a hydrogen, HD)
            relabel(id, isotope === 2 ? 'D' : 'T');
          } else tmp.updateAtom(id, { z: 1, isotope, label: null, ...fresh });
        }
      } else if (tmp.atoms.has(s.atom)) {
        const e = elementAtom(String(v));
        if (e) tmp.updateAtom(s.atom, { z: e.z, isotope: e.isotope, label: null, ...fresh });
      }
    });
    // (a group typed with another R group in it, R1 = OR2, has that one's choice written in, or its drawing put on, as in the R-Group Table)
    for (const [at, own] of typed) for (const id of fillLabels(tmp, [at], Object.fromEntries(Object.entries(values).filter(([l]) => l !== own)), L, failed)) {
      const label = tmp.atoms.get(id)?.label, v = label ? values[label] : undefined;
      if (isDrawnGroup(v)) { if (!graftGroup(tmp, id, v, L, put)) failed?.add(label!); }
      else if (v === 'H') tmp.updateAtom(id, { z: 1, isotope: 0, label: null, ...fresh });
      else if (v) relabel(id, v);
    }
    settleGroupFlags(tmp, put, flagsByAtom(src, ids));
    // a variable attachment whose group was left out (R = H) has nothing to place
    for (const [id, a] of [...tmp.atoms]) if (a.multi && a.variable && !tmp.degree(id)) tmp.removeAtom(id);
  });
  return tmp;
}

/**
 * A variant's molfile for telling which variants are the same structure: with its and/or stereo
 * groups, so the two enantiomers R1 and R2 swapped give at a racemic (and) center are one racemate.
 * `flag`: the source's chiral flags (Rac, Rel) by its atoms (flagsOfSource), which each copy is drawn with (drawCopies) and says the same;
 * one flag alone is the whole variant's.
 */
export function variantMolfile(v: Doc, flag?: Shape | ReadonlyMap<number, Shape>): MolExport {
  // (each part of the variant has the flag of the source's part it was made from; one with none, the variant's own, which is
  // the flag of a group drawn Abs, Rel or Rac, so two rows that differ only in it are two compounds)
  const flagOwners = new Map(ownersOf(v));
  if (flag) for (const id of v.atoms.keys()) { const own = 'symbol' in flag ? flag : (flag as ReadonlyMap<number, Shape>).get(id); if (own) flagOwners.set(minOf(v.fragmentOf(id)), own); }
  return toMolfile(v, v.atoms.keys(), '', { enhanced: true, flagOwners });
}

/**
 * Draw a variant into `doc` moved by (dx, dy), with new ids. Returns the new atoms' ids. Call
 * inside an edit, so all the copies are one undo step. A copy is a structure of its own: it
 * is in no group of the source's and doesn't share its alt text, map numbers or atom numbers; a group
 * that joined parts of it that are not bonded (a salt's counterion) is made again under a number of its own.
 * `ids`, when given, is filled with each variant atom's id and the id of its copy.
 */
export function copyVariant(doc: Doc, v: Doc, dx: number, dy: number, ids: Map<number, number> = new Map()): number[] {
  const map = ids;
  const atoms = [...v.atoms.values()].sort((p, q) => Number(!!p.multi) - Number(!!q.multi));
  // (each copy is a mixture of its own, as a pasted one is: an AND or OR group numbered as one the
  // drawing has already goes to a free number, so two copies of a racemic center are not one group)
  const groups = enhancedGroupsFor(doc, atoms.map((a) => a.enhStereo));
  for (const a of atoms) {
    const { id, x, y, z, ...rest } = a;
    const extra: Partial<Atom> = { ...rest };
    for (const f of OWN_FIELDS) delete extra[f];
    if (extra.enhStereo && extra.enhStereo.type !== 'abs') extra.enhStereo = { ...extra.enhStereo, group: groups(extra.enhStereo.type, extra.enhStereo.group ?? 1) };
    if (a.multi) extra.multi = a.multi.map((m) => map.get(m)!).filter((m) => m !== undefined);
    if (a.ringOf) extra.ringOf = a.ringOf.map((m) => map.get(m)!).filter((m) => m !== undefined);
    if (extra.ringOf && extra.ringOf.length < 3) delete extra.ringOf;
    map.set(id, doc.addAtom(x + dx, y + dy, z, extra).id);
  }
  const bonds = new Map<number, number>();
  for (const b of v.bonds.values()) {
    const { id, a1, a2, order, display, ...rest } = b as Bond;
    const extra: Partial<Bond> = { ...rest };
    for (const f of ['grp', 'grpPath', 'grpName', 'piece', 'ole', 'alt'] as const) delete (extra as Record<string, unknown>)[f];
    if (map.has(a1) && map.has(a2)) bonds.set(id, doc.addBond(map.get(a1)!, map.get(a2)!, order, display, extra).id);
  }
  copyCrossing(doc, v.bonds.values(), bonds);
  // (a group of the source that holds parts of it that are not joined — a salt's counterion with its
  // ion — is what makes it one compound, so the copy is grouped the same way, under a number no one
  // in the drawing has yet. A group that is no more than one structure is the source's own, and is
  // left behind as its alt text and numbers are.)
  const byGroup = new Map<number, number[]>();
  for (const [from, to] of map) {
    const g = v.atoms.get(from)?.grp;
    if (g === undefined || !doc.atoms.has(to)) continue;
    const list = byGroup.get(g) ?? [];
    list.push(to);
    byGroup.set(g, list);
  }
  const next = groupNumberSource(groupsInUse(doc));
  for (const atoms of byGroup.values()) {
    const first = doc.fragmentOf(atoms[0]);
    if (atoms.length < 2 || atoms.every((id) => first.has(id))) continue;
    const g = next();
    for (const id of atoms) doc.updateAtom(id, { grp: g });
  }
  return [...map.values()];
}

/**
 * Draw the variants side by side in a grid, `where.right` (given the heights the grid takes) plus four bond lengths to the right and
 * level with `where.top`, each copy's place worked out from its box with its atom labels (a long
 * CO2tBu or TBDPS takes the room it needs, so neighbours don't run into it). Call inside an edit:
 * all the copies are one undo step. Each copy is drawn where its variant was first, measured
 * there (`measure` is called after the drawing, so it knows the new atoms), then moved into
 * place. What belongs to the source structure `srcAtoms` comes with each copy, stuck to the
 * copy's own atoms: its chiral flag (drawn again below the copy) and the circled charges, lone
 * pairs, radical dots and orbitals stuck to its atoms, and ring fills. Text tied to the source
 * is left behind: it names that structure (its formula, its number), but
 * for `ions`, the counterions typed as text and grouped with it, which come grouped with each copy. Returns each copy's atom
 * ids, in the order of `variants`.
 */
export function drawCopies(doc: Doc, srcAtoms: Iterable<number>, variants: readonly Doc[], where: { right: number | ((rows: { y1: number; y2: number }) => number); top: number }, measure: () => Measure, flagWidth?: (text: string, size: number) => number, ions: readonly Caption[] = []): number[][] {
  const src = new Set([...srcAtoms].filter((id) => doc.atoms.has(id)));
  const L = ownBondLength(doc, src);
  const flags = flagsOfSource(doc, src);
  // what is stuck to the source, taken before the copies add their own
  const stuck = [...doc.shapes.values()].filter((s) => !isChiralFlag(s) && (s.pin ? s.pin.ref.length > 0 && s.pin.ref.every((a) => src.has(a)) || (s.pin.on === 'atom' && src.has(s.pin.ref[0])) : !!s.ring?.length && s.ring.every((a) => src.has(a))));
  const bracketed = bracketedCopy(doc, src);
  const maps = variants.map(() => new Map<number, number>());
  const made = variants.map((v, k) => copyVariant(doc, v, 0, 0, maps[k]));
  const m = measure();
  // (with the room its repeat brackets take, or the ones of the next copy would go round its atoms)
  const brackets = made.map((atoms, k) => (bracketed ? copyBrackets(doc, bracketed, atoms, maps[k]) : []));
  const boxes = made.map((atoms, k) => {
    const b = { ...structureBox(doc, new Set(atoms), m)! };
    for (const c of ions) { const e = m.captionBox(c); b.x1 = Math.min(b.x1, e.x1); b.y1 = Math.min(b.y1, e.y1); b.x2 = Math.max(b.x2, e.x2); b.y2 = Math.max(b.y2, e.y2); }
    for (const { ends: e } of brackets[k]) { b.x1 = Math.min(b.x1, e.x1, e.x2); b.y1 = Math.min(b.y1, e.y1, e.y2); b.x2 = Math.max(b.x2, e.x1, e.x2); b.y2 = Math.max(b.y2, e.y1, e.y2); }
    return b;
  });
  const w = Math.max(...boxes.map((b) => b.x2 - b.x1)), h = Math.max(...boxes.map((b) => b.y2 - b.y1));
  const places = gridPlaces(made.length, w, h + L * 1.5, L * 2.5);
  // (each copy's row with the room below it for its number)
  const lowest = Math.max(...places.map((p) => p.y)) + h + L * 1.5;
  const right = typeof where.right === 'number' ? where.right : where.right({ y1: where.top - L, y2: where.top + lowest });
  made.forEach((atoms, k) => {
    const b = boxes[k];
    const dx = right + L * 4 + places[k].x + (w - (b.x2 - b.x1)) / 2 - b.x1, dy = where.top + places[k].y + (h - (b.y2 - b.y1)) / 2 - b.y1;
    doc.moveAtoms(atoms, dx, dy);
    const ids = maps[k];
    for (const s of stuck) {
      const { id: _id, ...rest } = structuredClone(s);
      let moved: { x: number; y: number; turn: number } | null = null;
      if (rest.pin) {
        const ref = rest.pin.ref.map((a) => ids.get(a));
        // a lone pair or charge whose atom is in the copy keeps its place against it, even when the atoms that gave it a direction aren't there
        if (ref[0] === undefined || (rest.pin.on !== 'atom' && ref.some((a) => a === undefined))) continue;
        const was = { x: rest.pin.was.x + dx, y: rest.pin.was.y + dy };
        // (when only the atoms that turned it are missing, it is stuck again to its atom in the
        // copy, at the same place, so it still follows that atom)
        if (ref.every((a) => a !== undefined)) rest.pin = { ...rest.pin, ref: ref as number[], was };
        else {
          // (and it keeps its place against the atom as the group was moved and turned onto its ring atom: the bond
          // the atom had to the point that is gone points the way the bond it has now does)
          const [from, now] = [doc.atoms.get(rest.pin.ref[0]), doc.atoms.get(ref[0])];
          if (from && now) {
            // (the turn is read off one bond in both: a neighbour that has a copy bonded to the atom's
            // copy (the N–CH3 of an N-methyl group), else the bond to the point that is gone, which
            // is the bond to the ring atom in the copy: the one neighbour that is no copy of another)
            const srcNbs = doc.neighbors(from.id).sort((p, q) => p.id - q.id);
            let pair: [{ x: number; y: number }, { x: number; y: number }] | null = null;
            for (const o of srcNbs) {
              const c = ids.get(o.id), cc = c === undefined ? undefined : doc.atoms.get(c);
              if (cc && doc.bondBetween(now.id, cc.id)) { pair = [o, cc]; break; }
            }
            if (!pair) {
              const images = new Set(srcNbs.map((o) => ids.get(o.id)));
              const old = doc.atoms.get(rest.pin.ref[1]), nb = doc.neighbors(now.id).filter((a) => !images.has(a.id)).sort((p, q) => p.id - q.id)[0];
              if (old && nb) pair = [old, nb];
            }
            const turn = pair ? Math.atan2(pair[1].y - now.y, pair[1].x - now.x) - Math.atan2(pair[0].y - from.y, pair[0].x - from.x) : 0;
            const off = rot(s.x1 / 2 + s.x2 / 2 - from.x, s.y1 / 2 + s.y2 / 2 - from.y, turn);
            const at = { x: now.x + off.x, y: now.y + off.y }, ax = shapeAxis(s);
            const c = { x: (s.x1 + s.x2) / 2 + dx, y: (s.y1 + s.y2) / 2 + dy };
            // (the shape itself is moved below, from where its box is now)
            moved = { x: at.x - c.x, y: at.y - c.y, turn };
            rest.pin = makePin(doc, 'atom', [ref[0]], at, ax ? rot(ax.x, ax.y, turn) : null) ?? undefined;
          } else rest.pin = undefined;
        }
      } else if (rest.ring) {
        const ring = rest.ring.map((a) => ids.get(a));
        if (ring.some((a) => a === undefined)) continue;
        rest.ring = ring as number[];
        if (rest.poly) rest.poly = rest.poly.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
      // (the copy's group is its own: not the source's)
      for (const f of ['grp', 'grpPath', 'grpName', 'piece', 'ole', 'stack'] as const) delete (rest as Record<string, unknown>)[f];
      const m = moved ?? { x: 0, y: 0, turn: 0 };
      const copy = doc.addShape({ ...rest, x1: s.x1 + dx + m.x, y1: s.y1 + dy + m.y, x2: s.x2 + dx + m.x, y2: s.y2 + dy + m.y });
      if (moved && moved.turn) { const ax = shapeAxis(s); if (ax) doc.updateShape(copy.id, pointShape(copy, rot(ax.x, ax.y, moved.turn))); }
      // (stuck to atoms the variant moved, as a group turned onto another ring atom: it goes where they are)
      if (copy.pin) doc.updateShape(copy.id, repinned(doc, copy));
    }
    const pairs = new Map<number, number>();
    for (const { shape, ends: e } of brackets[k]) {
      const { id: _id, bracketPair: pair, ...rest } = structuredClone(shape);
      for (const f of ['grp', 'grpPath', 'grpName', 'piece', 'ole', 'stack', 'pin'] as const) delete (rest as Record<string, unknown>)[f];
      if (pair !== undefined && !pairs.has(pair)) pairs.set(pair, newBracketPair(doc));
      doc.addShape({ ...rest, x1: e.x1 + dx, y1: e.y1 + dy, x2: e.x2 + dx, y2: e.y2 + dy, ...(pair !== undefined ? { bracketPair: pairs.get(pair)! } : {}) });
    }
    if (ions.length) {
      // (a salt still: in the group the copy's own parts have, or one made for it)
      const g = atoms.map((id) => doc.atoms.get(id)?.grp).find((x) => x !== undefined) ?? groupNumberSource(groupsInUse(doc))();
      for (const id of atoms) doc.updateAtom(id, { grp: g });
      for (const c of ions) {
        const { id: _id, ...rest } = structuredClone(c);
        for (const f of ['grpPath', 'grpName', 'piece', 'ole', 'alt', 'stack', 'attach'] as const) delete (rest as Record<string, unknown>)[f];
        doc.addCaption({ ...rest, x: c.x + dx, y: c.y + dy, grp: g });
      }
    }
    // (each part with the flag its own part of the source has; else the variant's own, which a group drawn Abs, Rel or Rac gives it)
    putSourceFlags(doc, flags, (id) => ids.get(id), flagWidth);
    for (const [first, own] of ownersOf(variants[k])) {
      const at = ids.get(first), frag = at === undefined ? [] : [...doc.fragmentOf(at)];
      if (frag.length && !structureFlagged(variants[k], first, flags)) addChiralFlag(doc, frag, own.symbol as ChiralFlag, flagWidth);
    }
  });
  return made;
}

/** Has the part of a variant that atom is in the flag of the source's part it was made from? */
const structureFlagged = (v: Doc, id: number, flags: ReadonlyMap<number, Shape>): boolean => [...v.fragmentOf(id)].some((x) => flags.has(x));

/**
 * Where the source's repeat brackets go round a copy's own atoms (`atoms`; `ids`: the source's atoms to the copy's). A pair
 * none of whose atoms are in the copy is left out.
 */
function copyBrackets(doc: Doc, source: Doc, atoms: readonly number[], ids: ReadonlyMap<number, number>): { shape: Shape; ends: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> }[] {
  // (a copy whose brackets no place keeps is said to be unsettled, as an edit that moves brackets is:
  // the command then says to check them, instead of drawing them where they were and saying nothing)
  // the copy, its atoms named as the source's are; the group put in for an R group is named for it by the atom it is bonded by
  const name = new Map<number, number>();
  for (const [from, to] of ids) if (source.atoms.has(from)) name.set(to, from);
  for (const a of source.atoms.values()) {
    if (ids.has(a.id)) continue;
    for (const n of source.neighbors(a.id)) {
      const to = ids.get(n.id), first = to === undefined ? undefined : doc.neighbors(to).find((x) => !name.has(x.id));
      if (first) { name.set(first.id, a.id); break; }
    }
  }
  const copy = new Doc();
  copy.style = { ...source.style };
  copy.reserveIds(maxOf(source.atoms.keys()));
  copy.bulk(() => {
    for (const id of atoms) {
      const a = doc.atoms.get(id)!, { id: _id, ...rest } = structuredClone(a), own = name.get(id);
      name.set(id, copy.addAtom(a.x, a.y, a.z, { ...rest, ...(own !== undefined ? { id: own } : {}) }).id);
    }
    for (const bid of new Set(atoms.flatMap((id) => doc.adj.get(id) ?? []))) { const b = doc.bonds.get(bid)!; copy.addBond(name.get(b.a1)!, name.get(b.a2)!, b.order, b.display); }
  });
  const { ends, left, unsure } = bracketsAt(source, copy);
  if (left || unsure) markBracketsUnsettled(doc);
  return [...ends].map(([id, e]) => ({ shape: source.shapes.get(id)!, ends: e }));
}

/** The choices typed for an element list that aren't elements (Me in [Cl, Me]). */
export function notElements(choices: readonly string[]): string[] {
  return choices.filter((c) => !elementAtom(c));
}

/** Places for `n` copies of a w × h drawing in a grid of roughly square shape, left to right then down. */
export function gridPlaces(n: number, w: number, h: number, gap: number): { x: number; y: number }[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return Array.from({ length: n }, (_, i) => ({ x: (i % cols) * (w + gap), y: Math.floor(i / cols) * (h + gap) }));
}
