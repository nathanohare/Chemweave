// Keeping which end of a label each of its two bonds meets as its structure moves. The bond on the left meets the left end of CO2 or CONH (labelBridge),
// so a half turn, a flip, Clean Up or a drag that puts the other bond on the left would make the ester C(=O)O its reverse, OC(=O): another molecule.
// Every command's step comes through here as it ends (Doc.commit): the text is shown turned round instead, O2C, as a label beside a bond on its right is.

import { Doc, type Atom, type Bond } from '../model';
import { groupText, labelBridge } from './diatomic-bridge';

/** A label's two bonds, each with what it meets: the group read from that end. */
interface Ends { first: number; later: number; atFirst: string; atLater: string }

/** The ends of a label with a bond at each. Null for a label joined otherwise, and for one with two like ends (CH2CH2). */
function endsOf(doc: Doc, id: number): Ends | null {
  const link = labelBridge(doc, doc.atoms.get(id));
  if (!link || !link.at) return null;
  const atFirst = groupText(link.graph, -1, 0, 0), atLater = groupText(link.graph, -1, link.at, 0);
  const first = (doc.adj.get(id) ?? []).find((bid) => bid !== link.second && !['hydrogen', 'ionic', 'dative'].includes(doc.bonds.get(bid)!.display));
  return first === undefined || atFirst === atLater ? null : { first, later: link.second, atFirst, atLater };
}

/** What a bond meets in the label: undefined for a bond not at either end. */
const metBy = (e: Ends, bid: number): string | undefined => (bid === e.first ? e.atFirst : bid === e.later ? e.atLater : undefined);

/** Ways to type a label from its other end, in parts that keep their own order: N=CH for CH=N, COO for OCO, O(CH2)2 for (CH2)2O. Fewest parts first. */
function otherWay(label: string): string[] {
  const units = label.trim().match(/(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[A-Z][a-z]?|[-=≡–])\d*/g) ?? []; // redos-ok: each bracket is matched by its own kind, in a label of at most 40 characters
  if (units.join('') !== label.trim() || units.length < 2 || units.length > 9) return [];
  const out: { text: string; cuts: number }[] = [];
  // bounded: 9 units have 8 places to cut, 255 ways
  for (let m = 1; m < 1 << (units.length - 1); m++) {
    const parts = [units[0]];
    for (let k = 1; k < units.length; k++) if (m & (1 << (k - 1))) parts.push(units[k]); else parts[parts.length - 1] += units[k];
    out.push({ text: parts.reverse().join(''), cuts: parts.length });
  }
  return out.sort((p, q) => p.cuts - q.cuts).map((x) => x.text);
}

/**
 * Show each label turned round whose two bonds have changed ends since `before` (the step's atoms and bonds as they were, by key), so that each is at the
 * end it was. A label typed over, or given other bonds, is what it is now. Call inside the step. `of`: the labels looked at, all of them if not given.
 */
export function keepLabelEnds(doc: Doc, before: ReadonlyMap<string, unknown>, of = (_id: number): boolean => true): void {
  const look = new Set<number>();
  for (const [key, was] of before) {
    if (key[0] !== 'a' || !was) continue;
    const id = Number(key.slice(1)), a = was as Atom, now = doc.atoms.get(id);
    if (!now || (now.x === a.x && now.y === a.y)) continue;
    if (now.label) look.add(id);
    for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!, o = b.a1 === id ? b.a2 : b.a1; if (doc.atoms.get(o)?.label) look.add(o); }
  }
  for (const id of look) {
    const now = doc.atoms.get(id)!, was = before.has(`a${id}`) ? before.get(`a${id}`) as Atom | null : now;
    if (!was || was.label !== now.label || doc.degree(id) < 2 || !of(id)) continue;
    const ends = endsOf(doc, id), then = ends && endsOf(asItWas(doc, id, before), id);
    if (!ends || !then) continue;
    // (by a bond it had then and has now: the other can be another bond, where an atom beside the label was joined to one)
    const held = (e = endsOf(doc, id)): boolean => !!e && [e.first, e.later].every((bid) => metBy(then, bid) === undefined || metBy(then, bid) === metBy(e, bid));
    if (!held(ends)) turnRound(doc, now, ends, held);
  }
}

/** Turn a label round so that its bonds meet what they met before (`held`), the plainest way that does. */
function turnRound(doc: Doc, a: Atom, ends: Ends, held: () => boolean): void {
  const { id, just } = a, label = a.label!;
  for (const to of ['auto', 'left', 'right'] as const) { doc.updateAtom(id, { just: to }); if (held()) return; }
  doc.updateAtom(id, { just });
  // (one that reads the same turned round, OCO, or that is not shown so, CH=N, is typed from its other end)
  if (!a.labelMarks) {
    for (const text of otherWay(label)) { doc.updateAtom(id, { label: text }); if (held()) return; }
    doc.updateAtom(id, { label });
  }
  // (any other: each bond is drawn to the end it was at)
  const last = label.length - 1 - [...label].reverse().findIndex((c) => /[A-GI-Z]/.test(c));
  const drawnTo = (bid: number, at: number | undefined) => doc.updateBond(bid, doc.bonds.get(bid)!.a1 === id ? { beginAttach: at } : { endAttach: at });
  const were = [ends.first, ends.later].map((bid) => { const b = doc.bonds.get(bid)!; return [bid, b.a1 === id ? b.beginAttach : b.endAttach] as const; });
  for (const [first, later] of [[last, 0], [0, last]]) { drawnTo(ends.first, first); drawnTo(ends.later, later); if (held()) return; }
  // (one whose ends are others now, its bonds of other orders, is left as it is)
  for (const [bid, at] of were) drawnTo(bid, at);
}

/** A label with its bonds and the atoms at their other ends, as they were before the step. */
function asItWas(doc: Doc, id: number, before: ReadonlyMap<string, unknown>): Doc {
  const old = new Doc(), of = <T>(key: string, now: T | undefined): T | undefined => (before.has(key) ? (before.get(key) as T | null) ?? undefined : now);
  old.style = doc.style;
  const own = new Set(doc.adj.get(id) ?? []);
  for (const [key, was] of before) if (key[0] === 'b' && was && ((was as Bond).a1 === id || (was as Bond).a2 === id)) own.add((was as Bond).id);
  old.bulk(() => {
    const add = (x: number) => { const a = old.atoms.has(x) ? undefined : of(`a${x}`, doc.atoms.get(x)); if (a) old.addAtom(a.x, a.y, a.z, structuredClone(a)); return old.atoms.has(x); };
    for (const bid of [...own].sort((p, q) => p - q)) {
      const b = of(`b${bid}`, doc.bonds.get(bid));
      if (b && (b.a1 === id || b.a2 === id) && add(b.a1) && add(b.a2)) old.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    }
  });
  return old;
}
