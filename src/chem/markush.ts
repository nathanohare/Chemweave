// Expand Generic Structure: a structure drawn with its variable parts (R groups, an element list
// such as [Cl, Br, I], a group on one of several ring positions) made into every real structure
// it stands for, each drawn in full. Ideas from ReShiki's generic-structure expansion
// (reshiki.com/developer/generic-structures); no code from it.

import { Doc, type Atom, type Bond } from '../model';
import { rGroupsOf } from './rgroup';
import { isElementList } from './labels';
import { elementNumber } from './elements';

/** A variable part of a generic structure, and what it can be. */
export type GenericSite =
  /** An R group (R1, X, Ar…) on these atoms: each choice is typed as an atom label is (Me, OMe, H). */
  | { kind: 'rgroup'; label: string; atoms: number[] }
  /** An element list ([Cl, Br, I]) on one atom: each choice is one of the elements. */
  | { kind: 'list'; atom: number; label: string; elements: string[] }
  /** A variable attachment: the group on `sub` bonded through `bond` to one of `ring`'s atoms. */
  | { kind: 'position'; point: number; bond: number; sub: number; ring: number[] };

/** The variable parts of a structure, in the order a reader meets them (R groups, then lists, then positions). */
export function genericSites(doc: Doc, atomIds: Iterable<number>): GenericSite[] {
  const ids = [...atomIds].filter((id) => doc.atoms.has(id));
  const out: GenericSite[] = rGroupsOf(doc, ids).map((g) => ({ kind: 'rgroup', label: g.label, atoms: g.atoms }));
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    if (a.label && !a.multi && isElementList(a.label)) {
      const elements = a.label.trim().slice(1, -1).split(',').map((s) => s.trim()).filter((s) => s);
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
      out.push({ kind: 'position', point: id, bond: bid, sub, ring: a.multi.filter((m) => doc.atoms.has(m)) });
    }
  }
  return out;
}

/** One choice for every site, in the order of `genericSites`: a label, an element, or a ring atom's id. */
export type GenericPick = (string | number)[];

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

/** A comma-separated list of choices as typed (Me, Et, Ph): trimmed, empty ones left out. */
export function splitChoices(text: string): string[] {
  return text.split(',').map((s) => s.trim()).filter((s) => s);
}

const rot = (x: number, y: number, t: number) => ({ x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) });

/**
 * The structure with these choices made, as a Doc of its own with the same atom and bond ids as
 * the source (so a caller can tell which atoms came from where). An R group typed H is left out
 * (its place goes back to an implicit hydrogen); an empty choice leaves the site as drawn.
 */
export function buildVariant(src: Doc, atomIds: Iterable<number>, sites: readonly GenericSite[], pick: GenericPick): Doc {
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
    const L = src.style.bondLength || 14.4;
    sites.forEach((s, i) => {
      const v = pick[i];
      if (v === undefined || v === '') return;
      if (s.kind === 'rgroup') {
        const t = String(v).trim();
        for (const id of s.atoms) {
          if (!tmp.atoms.has(id)) continue;
          if (t === 'H') tmp.removeAtom(id);
          else {
            const z = elementNumber(t);
            // a single element typed (Cl, F) is that atom; anything else is a label (Me, OMe, CO2Et)
            tmp.updateAtom(id, z !== undefined && z > 1 ? { z, label: null } : { z: 6, label: t });
          }
        }
      } else if (s.kind === 'list') {
        const z = elementNumber(String(v));
        if (z !== undefined && tmp.atoms.has(s.atom)) tmp.updateAtom(s.atom, { z, label: null });
      } else {
        const ring = Number(v);
        const P = tmp.atoms.get(s.point), S = tmp.atoms.get(s.sub), R = tmp.atoms.get(ring);
        if (!P || !S || !R) return;
        const b = tmp.bonds.get(s.bond);
        // the group's side: every atom reached from `sub` without going back through the point
        const side = new Set<number>([s.sub]);
        const stack = [s.sub];
        while (stack.length) {
          const at = stack.pop()!;
          for (const bid of tmp.adj.get(at) ?? []) {
            const bb = tmp.bonds.get(bid)!;
            const o = bb.a1 === at ? bb.a2 : bb.a1;
            if (o === s.point || side.has(o)) continue;
            side.add(o);
            stack.push(o);
          }
        }
        // turn the group about `sub` so its bond points out from the ring's middle at the chosen atom
        const ringAtoms = (P.ringOf ?? P.multi ?? []).map((m) => tmp.atoms.get(m)).filter((x): x is Atom => !!x);
        const cx = ringAtoms.reduce((t, x) => t + x.x, 0) / (ringAtoms.length || 1);
        const cy = ringAtoms.reduce((t, x) => t + x.y, 0) / (ringAtoms.length || 1);
        let ux = R.x - cx, uy = R.y - cy;
        const ul = Math.hypot(ux, uy) || 1;
        ux /= ul; uy /= ul;
        const was = Math.atan2(S.y - P.y, S.x - P.x);
        const t = Math.atan2(uy, ux) - was;
        const nx = R.x + ux * L, ny = R.y + uy * L;
        const old = new Map([...side].map((id) => [id, { x: tmp.atoms.get(id)!.x, y: tmp.atoms.get(id)!.y }]));
        for (const id of side) {
          const p = old.get(id)!;
          const r = rot(p.x - S.x, p.y - S.y, t);
          tmp.updateAtom(id, { x: nx + r.x, y: ny + r.y });
        }
        const order = b?.order ?? 1, display = b?.display ?? 'solid';
        tmp.removeAtom(s.point);
        tmp.addBond(ring, s.sub, order, display);
      }
    });
  });
  return tmp;
}

/**
 * Draw a variant into `doc` moved by (dx, dy), with new ids. Returns the new atoms' ids. Call
 * inside an edit, so all the copies are one undo step.
 */
export function copyVariant(doc: Doc, v: Doc, dx: number, dy: number): number[] {
  const map = new Map<number, number>();
  const atoms = [...v.atoms.values()].sort((p, q) => Number(!!p.multi) - Number(!!q.multi));
  for (const a of atoms) {
    const { id, x, y, z, ...rest } = a;
    const extra: Partial<Atom> = { ...rest };
    if (a.multi) extra.multi = a.multi.map((m) => map.get(m)!).filter((m) => m !== undefined);
    if (a.ringOf) extra.ringOf = a.ringOf.map((m) => map.get(m)!).filter((m) => m !== undefined);
    map.set(id, doc.addAtom(x + dx, y + dy, z, extra).id);
  }
  for (const b of v.bonds.values()) {
    const { id: _id, a1, a2, order, display, ...rest } = b as Bond;
    if (map.has(a1) && map.has(a2)) doc.addBond(map.get(a1)!, map.get(a2)!, order, display, rest);
  }
  return [...map.values()];
}

/** Places for `n` copies of a w × h drawing in a grid of roughly square shape, left to right then down. */
export function gridPlaces(n: number, w: number, h: number, gap: number): { x: number; y: number }[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return Array.from({ length: n }, (_, i) => ({ x: (i % cols) * (w + gap), y: Math.floor(i / cols) * (h + gap) }));
}
