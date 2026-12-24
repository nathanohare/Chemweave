// Expand Label for a label with a bond at each end, (CH2)2, CONH or OCH2: drawn out as the chain it stands for, one bond at
// its first atom and the other at its last, with the smaller side of the structure moved along to make room.

import type { Atom, Bond, Doc } from '../model';
import { add, angleOf, dist, mul, norm, sub, type Vec } from '../geom';
import { bondLength, sideOf, sproutDir } from './chemgeom';
import { labelBridge, type LabelBridge } from './diatomic-bridge';
import { diatomicOrder } from './labels';
import { moveRigid } from './join';
import { hasImplicitH } from './elements';
import { tookPlace } from './expand';
import { keepChairs } from './ring-views';
import { bracketedCopy, followBrackets } from './bracket-refit';

/** How a label with a bond at each end is drawn out: its atoms, which of them stays where the label is, and the bond that goes to `far` with the atoms past it. */
interface Plan { link: LabelBridge; here: number; far: number; bond: Bond; side: Set<number> }

function planOf(doc: Doc, a: Atom | undefined): Plan | null {
  if (!a?.label || a.group || a.xyz || a.depth !== undefined || a.isotope || diatomicOrder(a.label)) return null;
  const link = labelBridge(doc, a);
  // (nor one with an atom whose hydrogens a drawing doesn't add by itself, a charge, a radical or an isotope: CD2CH2)
  if (!link?.at || link.gives !== undefined || link.graph.atoms.some((x) => x.dummy || x.charge || x.rad || x.iso || !hasImplicitH(x.z))) return null;
  // (nor one with a ring in it, whose shape a chain doesn't give: NPhCO)
  if (link.graph.bonds.length >= link.graph.atoms.length) return null;
  const last = doc.bonds.get(link.second)!, first = doc.bonds.get((doc.adj.get(a.id) ?? []).find((id) => id !== link.second)!)!;
  // (nor one with a double bond that has an E or Z, in it or to it: the label says neither, or the drawing says which one, and a chain
  // laid out in a zigzag would answer for it)
  const single = (k: number) => link.graph.bonds.filter((b) => b.a === k || b.b === k).length < 2 && k !== 0 && k !== link.at;
  if (last.order === 2 || first.order === 2 || link.graph.bonds.some((b) => b.order === 2 && !single(b.a) && !single(b.b))) return null;
  const past = (b: Bond) => sideOf(doc, b.a1 === a.id ? b.a2 : b.a1, a.id);
  const end = past(last), start = past(first);
  // (in a ring there is no side to move: the ring would have to be drawn again)
  if (!end || !start) return null;
  const moves = end.size <= start.size;
  const side = moves ? end : start;
  // (a perspective drawing's atoms are kept as they are placed)
  if ([...side].some((id) => doc.atoms.get(id)?.xyz)) return null;
  return moves ? { link, here: 0, far: link.at, bond: last, side } : { link, here: link.at, far: 0, bond: first, side };
}

/** Can Expand Label draw this label out as a chain between its two bonds? */
export const expandsBetween = (doc: Doc, a: Atom | undefined): boolean => planOf(doc, a) !== null;

/** Draw the label out between its two bonds; the atoms it became (none where it can't be). Call inside an edit. */
export function expandBetween(doc: Doc, id: number): number[] {
  const a = doc.atoms.get(id), plan = planOf(doc, a);
  if (!a || !plan) return [];
  const { link: { graph }, here, far, bond, side } = plan, L = bondLength(doc, a);
  const near = bond.a1 === id ? bond.a2 : bond.a1, was = { ...doc.atoms.get(near)! }, length = dist(was, a);
  const brackets = bracketedCopy(doc, doc.fragmentOf(id));
  const extra = a.s && a.s !== 1 ? { s: a.s } : {}, look = { ...extra, ...(a.color ? { color: a.color } : {}) };
  doc.removeBond(bond.id);
  for (const bid of [...(doc.adj.get(id) ?? [])]) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 === id && b.beginAttach !== undefined) doc.updateBond(bid, { beginAttach: undefined });
    if (b.a2 === id && b.endAttach !== undefined) doc.updateBond(bid, { endAttach: undefined });
  }
  doc.updateAtom(id, { z: graph.atoms[here].z, label: null });
  const ids: number[] = [];
  ids[here] = id;
  const grow = (from: number, to: number, order: number) => {
    const at = doc.atoms.get(ids[from])!, p = add(at, mul(sproutDir(doc, at.id, order), L));
    ids[to] = doc.addAtom(p.x, p.y, graph.atoms[to].z, look).id;
    doc.addBond(at.id, ids[to], order, 'solid', extra);
  };
  // the chain from one end to the other first, so that it runs on in a zigzag
  const next = graph.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of graph.bonds) { next[b.a].push({ to: b.b, order: b.order }); next[b.b].push({ to: b.a, order: b.order }); }
  const back = new Map<number, number>([[here, -1]]), queue = [here];
  for (let i = 0; i < queue.length; i++) for (const { to } of next[queue[i]]) if (!back.has(to)) { back.set(to, queue[i]); queue.push(to); }
  const chain: number[] = [];
  for (let k: number | undefined = far; k !== undefined && k !== here && k >= 0; k = back.get(k)) chain.unshift(k);
  let from = here;
  for (const to of chain) { grow(from, to, next[from].find((x) => x.to === to)!.order); from = to; }
  // then the side of the structure past it, turned to carry on from its last atom
  const end = doc.atoms.get(ids[far])!, dir = clearDir(doc, end, sproutDir(doc, end.id, bond.order), side, was, a, length);
  keepChairs(doc, side, () => moveRigid(doc, side, was, turnTo(dir, was, a), sub(add(end, mul(dir, length)), was)));
  const { id: _id, a1: _a1, a2: _a2, ...rest } = structuredClone(bond);
  // (the character of the label it met is gone with the label)
  if (bond.a1 === id) { delete rest.beginAttach; doc.addBond(end.id, near, bond.order, bond.display, rest); } else { delete rest.endAttach; doc.addBond(near, end.id, bond.order, bond.display, rest); }
  // and what is on the chain, the O of CONH, in the room left beside it
  for (const k of queue) for (const { to, order } of next[k]) {
    if (ids[to] === undefined) grow(k, to, order);
    else if (k < to && !doc.bondBetween(ids[k], ids[to])) doc.addBond(ids[k], ids[to], order, 'solid', extra);
  }
  tookPlace(doc, a, ids);
  if (brackets) drawIn(doc, brackets, a, ids, bond);
  followBrackets(doc, brackets);
  return ids;
}

/**
 * The atoms a label became, put in the copy of the drawing before (bracketedCopy) all but where the label was: a repeat
 * unit drawn as one label is all of them, so its brackets go round them all.
 */
function drawIn(doc: Doc, before: Doc, a: Atom, ids: readonly number[], bond: Bond): void {
  const made = new Set(ids), tiny = 1e-4 * doc.style.bondLength;
  before.bulk(() => {
    before.removeBond(bond.id);
    ids.forEach((id, k) => { if (id !== a.id) { const { x: _x, y: _y, ...rest } = structuredClone(doc.atoms.get(id)!); before.addAtom(a.x + tiny * (k + 1), a.y, rest.z, rest); } });
    for (const b of doc.bonds.values()) if ((made.has(b.a1) || made.has(b.a2)) && !before.bondBetween(b.a1, b.a2)) before.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
  });
}

/** The turn that has the bond from `was` back to the label at `a` point back along `dir`. */
const turnTo = (dir: Vec, was: Vec, a: Vec): number => angleOf(mul(dir, -1)) - angleOf(sub(a, was));

/** `dir`, or its mirror image about the bond before it where the side moved there lies clearer of the rest. */
function clearDir(doc: Doc, end: Atom, dir: Vec, side: ReadonlySet<number>, was: Vec, a: Vec, length: number): Vec {
  const before = doc.neighbors(end.id)[0];
  if (!before) return dir;
  const u = norm(sub(end, before)), t = 2 * (dir.x * u.x + dir.y * u.y), other = { x: t * u.x - dir.x, y: t * u.y - dir.y };
  const near = 0.7 * doc.style.bondLength;
  const met = (d: Vec): number => {
    const turn = turnTo(d, was, a), c = Math.cos(turn), s = Math.sin(turn), to = add(end, mul(d, length));
    let n = 0;
    for (const id of side) {
      const p = sub(doc.atoms.get(id)!, was), at = { x: to.x + p.x * c - p.y * s, y: to.y + p.x * s + p.y * c };
      for (const q of doc.atomsNear(at, near)) if (!side.has(q.id)) n++;
    }
    return n;
  };
  return met(other) < met(dir) ? other : dir;
}
