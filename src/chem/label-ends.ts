// Keeping which end of a label each of its two bonds meets as its structure moves. The bond on the left meets the left end of CO2 or CONH (labelBridge),
// so a half turn, a flip, Clean Up or a drag that puts the other bond on the left would make the ester C(=O)O its reverse, OC(=O): another molecule.
// Every command's step comes through here as it ends (Doc.commit): the text is shown turned round instead, O2C, as a label beside a bond on its right is.

import { Doc, isWedge, type Atom, type Bond } from '../model';
import { endLetters, groupText, labelBridge, shownTurned } from './diatomic-bridge';
import { arrowStart } from './label-sides';

/** A label's two bonds, each with what it meets: the group read from that end. */
interface Ends { first: number; later: number; atFirst: string; atLater: string }

/** Whether a label's first atom has something of its own beside the text, which would go to another atom with the label typed from its other end. */
const onFirst = (a: Atom): boolean => !!a.isotope || a.mapNo !== undefined || !!a.ownNumber || !!a.atomNumber || !!a.enhStereo;

/** The ends of a label with a bond at each. Null for a label joined otherwise, and for one with two like ends (CH2CH2). */
function endsOf(doc: Doc, id: number): Ends | null {
  const a = doc.atoms.get(id), link = labelBridge(doc, a);
  if (!a || !link || !link.at) return null;
  // (a mass number, an atom number or a stereo group is its first atom's, which tells the ends of CH2CH2 apart too)
  // (and so does a metal on one N of NHNH)
  const gives = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b.display === 'dative' && b.a1 === id).map((b) => arrowStart(doc, b)), given = (k: number) => (gives.includes(k) ? '>' : '');
  const atFirst = `${groupText(link.graph, -1, 0, 0)}${onFirst(a) ? '*' : ''}${given(0)}`, atLater = `${groupText(link.graph, -1, link.at, 0)}${given(link.at)}`;
  const first = (doc.adj.get(id) ?? []).find((bid) => bid !== link.second && !['hydrogen', 'ionic', 'dative'].includes(doc.bonds.get(bid)!.display));
  return first === undefined || atFirst === atLater ? null : { first, later: link.second, atFirst, atLater };
}

/** What a bond meets in the label: undefined for a bond not at either end. */
const metBy = (e: Ends, bid: number): string | undefined => (bid === e.first ? e.atFirst : bid === e.later ? e.atLater : undefined);

/** The character of a label a bond is drawn to, if it says one. */
const charOf = (b: Bond, id: number): number | undefined => (b.a1 === id ? b.beginAttach : b.endAttach);

/** What a label's dative bond starts from, the carbonyl O of C(=O)NH and not its N; '' for any other bond. */
function givenBy(doc: Doc, id: number, bid: number): string {
  const b = doc.bonds.get(bid)!, link = b.display === 'dative' && b.a1 === id ? labelBridge(doc, doc.atoms.get(id)) : null;
  return link ? groupText(link.graph, -1, arrowStart(doc, b), 0) : '';
}

/** A label typed another way, with its marks (Atom.labelMarks), one for each character. `from`: where each character was. */
interface Typed { patch: { label: string; labelMarks?: string }; from: number[] }

/**
 * Ways to type a label from its other end, in parts that keep their own order: N=CH for CH=N, COO for OCO, O(CH2)2 for (CH2)2O. Fewest parts first,
 * and last without a double bond that the hydrogens say as well (OCHCH for CH=CHO).
 */
function otherWay({ label, labelMarks }: Atom): Typed[] {
  const units: string[] = label!.match(/(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[A-Z][a-z]?|[-=≡–])\d*/g) ?? []; // redos-ok: each bracket is matched by its own kind, in a label a person typed
  if (units.join('') !== label || units.length < 2 || units.length > 9) return [];
  const places: number[][] = [];
  let at = 0;
  for (const u of units) places.push([...u].map(() => at++));
  const out: { typed: Typed; cuts: number }[] = [];
  for (const plain of [false, true]) {
    if (plain && !units.includes('=')) break;
    // bounded: 9 units have 8 places to cut, 255 ways
    for (let m = 1; m < 1 << (units.length - 1); m++) {
      const parts = [[0]];
      for (let k = 1; k < units.length; k++) if (m & (1 << (k - 1))) parts.push([k]); else parts[parts.length - 1].push(k);
      const order = parts.reverse().flat().filter((k) => !plain || units[k] !== '=');
      const text = order.map((k) => units[k]).join(''), from = order.flatMap((k) => places[k]);
      // (the hydrogens stay after their atom: no H=NNCH for CH=NNH)
      if (/^H(?![a-z])|[-=≡–]H(?![a-z])/.test(text) && !/^H(?![a-z])/.test(label!)) continue;
      out.push({ typed: { patch: { label: text, ...(labelMarks !== undefined ? { labelMarks: from.map((k) => labelMarks[k] ?? '.').join('') } : {}) }, from }, cuts: parts.length + (plain ? 9 : 0) });
    }
  }
  return out.sort((p, q) => p.cuts - q.cuts).map((x) => x.typed);
}

/**
 * Show each label turned round whose two bonds have changed ends since `before` (the step's atoms and bonds as they were, by key), so that each is at the
 * end it was. A label typed over, or given other bonds, is what it is now. Call inside the step. `of`: the labels looked at, all of them if not given.
 */
export function keepLabelEnds(doc: Doc, before: ReadonlyMap<string, unknown>, of = (_id: number): boolean => true): void {
  const look = new Set<number>(), gone = new Map<number, Bond[]>();
  const see = (id: number) => { if (doc.atoms.get(id)?.label && of(id)) look.add(id); };
  for (const [key, was] of before) {
    if (key[0] === 'b') {
      // (a bond gone, made or changed at the label: its atom joined to another, which puts that one's place at the end)
      const id = Number(key.slice(1));
      for (const b of [was as Bond | null, doc.bonds.get(id)]) if (b) { see(b.a1); see(b.a2); }
      if (was && !doc.bonds.has(id)) for (const end of [(was as Bond).a1, (was as Bond).a2]) gone.set(end, [...(gone.get(end) ?? []), was as Bond]);
    }
    if (key[0] !== 'a' || !was) continue;
    const id = Number(key.slice(1)), a = was as Atom, now = doc.atoms.get(id);
    if (!now) continue;
    // (centered or stacked, or no longer, it is shown the other way round too)
    if (now.just === 'auto' && (!now.centred !== !a.centred || now.stacked !== a.stacked)) see(id);
    if (now.x === a.x && now.y === a.y) continue;
    see(id);
    for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; see(b.a1 === id ? b.a2 : b.a1); }
  }
  for (const id of look) {
    const now = doc.atoms.get(id)!, was = before.has(`a${id}`) ? before.get(`a${id}`) as Atom | null : now;
    if (!was || was.label !== now.label || doc.degree(id) < 2) continue;
    // (a bond drawn to another character of it in this step says itself which end it is at)
    if ((doc.adj.get(id) ?? []).some((bid) => { const b = before.get(`b${bid}`) as Bond | null | undefined, ch = b && charOf(doc.bonds.get(bid)!, id); return ch !== undefined && ch !== null && ch !== charOf(b!, id); })) continue;
    const ends = endsOf(doc, id), then = ends && endsOf(asItWas(doc, id, before, gone.get(id) ?? []), id);
    if (!ends || !then) continue;
    // (by the bonds it had then and has now, drawn as they were: the other can be a new one, where the atom beside the label was joined to another)
    const same = [then.first, then.later].filter((bid) => doc.bonds.has(bid) && (before.get(`b${bid}`) as Bond | undefined ?? doc.bonds.get(bid)!).order === doc.bonds.get(bid)!.order);
    const held = (e = endsOf(doc, id)): boolean => !!e && same.every((bid) => metBy(then, bid) === metBy(e, bid));
    if (!held(ends)) turnRound(doc, now, ends, held);
  }
}

/** Turn a label round so that its bonds meet what they met before (`held`), the plainest way that does. */
function turnRound(doc: Doc, a: Atom, ends: Ends, held: () => boolean): void {
  const { id, just } = a, label = a.label!;
  const at = (bid: number) => charOf(doc.bonds.get(bid)!, id);
  const drawTo = (bid: number, ch: number | undefined) => { if (at(bid) !== ch) doc.updateBond(bid, doc.bonds.get(bid)!.a1 === id ? { beginAttach: ch } : { endAttach: ch }); };
  // (a label typed anew forgets the characters its bonds were drawn to, so they are kept here; and what its other bonds meet, a metal's or a hydrogen bond)
  const were = (doc.adj.get(id) ?? []).map((bid) => ({ bid, ch: at(bid), gives: givenBy(doc, id, bid) })), others = were.filter((w) => w.bid !== ends.first && w.bid !== ends.later);
  const kept = () => held() && others.every((w) => givenBy(doc, id, w.bid) === w.gives);
  for (const to of ['auto', 'left', 'right'] as const) { doc.updateAtom(id, { just: to }); if (kept()) return; }
  doc.updateAtom(id, { just });
  // (one that reads the same turned round, OCO, or that is not shown so, CH=N, is typed from its other end)
  // (not one whose first atom has more than its text says, nor one drawn with a wedge, whose groups the text puts in their order)
  const wedged = were.some((w) => { const b = doc.bonds.get(w.bid)!; return isWedge(b.display) && b.a1 === id; });
  for (const { patch, from } of onFirst(a) || wedged ? [] : otherWay(a)) {
    doc.updateAtom(id, patch);
    if (!held()) continue;
    for (const w of others) {
      if (w.ch !== undefined && from.includes(w.ch)) drawTo(w.bid, from.indexOf(w.ch));
      // (drawn to the atom it starts from, where the label typed so would start it from another)
      for (let k = 0; k < from.length && givenBy(doc, id, w.bid) !== w.gives; k++) if (/[A-GI-Z]/.test(patch.label[k])) drawTo(w.bid, k);
    }
    if (kept()) return;
  }
  doc.updateAtom(id, { label, ...(a.labelMarks !== undefined ? { labelMarks: a.labelMarks } : {}) });
  for (const { bid, ch } of were) drawTo(bid, ch);
  // (any other: each bond is drawn to the end it was at)
  const [left, right] = endLetters(label);
  for (const [first, later] of [[right, left], [left, right]]) { drawTo(ends.first, first); drawTo(ends.later, later); if (held()) return; }
  // (one whose ends are others now, its bonds of other orders, is left as it is)
  for (const { bid, ch } of were) drawTo(bid, ch);
}

/** A label with its bonds and the atoms at their other ends, as they were before the step (`gone`: the bonds it lost). */
function asItWas(doc: Doc, id: number, before: ReadonlyMap<string, unknown>, gone: readonly Bond[]): Doc {
  const old = new Doc(), of = <T>(key: string, now: T | undefined): T | undefined => (before.has(key) ? (before.get(key) as T | null) ?? undefined : now);
  old.style = doc.style;
  const own = new Set([...(doc.adj.get(id) ?? []), ...gone.map((b) => b.id)]);
  old.bulk(() => {
    const add = (x: number) => { const a = old.atoms.has(x) ? undefined : of(`a${x}`, doc.atoms.get(x)); if (a) old.addAtom(a.x, a.y, a.z, structuredClone(a)); return old.atoms.has(x); };
    for (const bid of [...own].sort((p, q) => p - q)) {
      const b = of(`b${bid}`, doc.bonds.get(bid));
      if (b && (b.a1 === id || b.a2 === id) && add(b.a1) && add(b.a2)) old.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    }
  });
  return old;
}

/** Whether showing a label this way would exchange its two ends: each bond would be at the other one (O2C for CO2 between the same two bonds). */
export const turnsEnds = (doc: Doc, a: Atom, patch: Partial<Atom>): boolean => !!endsOf(doc, a.id) && shownTurned(doc, a) !== shownTurned(doc, { ...a, ...patch });
