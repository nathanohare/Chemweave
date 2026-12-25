// A label with different groups on its atom, CMe(OH) or P(O)Ph between two bonds or CMeEt on one: its text doesn't say which group is on
// which side, so a wedge from it shows no R or S. Files, the engine, Check Structure and Expand Label all ask here.

import { outsideValence, type Atom, type Doc } from '../model';
import { labelBridge } from './diatomic-bridge';
import { isMetal, valenceOfBonds } from './elements';
import { labelMarksGoTo, withLabelCharge } from './label-own-marks';
import { atomLabelGraph, groupForm, labelGraph, labelJoinAt, readAsWritten, type MiniGraph, type StereoRef } from './labels';
import { joinsLater } from './later-joins';
import { wedgeEnd } from './stereo';

/** Tin and lead are metals here, but have four groups round them and an R or S as silicon does, their hydrogens left unsaid. */
const TETRAHEDRAL_METALS: ReadonlySet<number> = new Set([50, 82]);

/** Numbers equal words alike. */
const numbered = (words: string[]): number[] => { const ids = new Map<string, number>(); return words.map((w) => { if (!ids.has(w)) ids.set(w, ids.size); return ids.get(w)!; }); };

/** Whether putting a list in ascending order takes an odd number of swaps; null where two are equal. */
function oddOrder(list: number[]): boolean | null {
  let swaps = 0;
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) { if (list[i] === list[k]) return null; if (list[i] > list[k]) swaps++; }
  return swaps % 2 === 1;
}

/** Groups of more atoms than this, or alike for more rounds, aren't compared: they are taken as different. A file can hold a group of any size. */
const MOST_ATOMS = 500, MOST_ROUNDS = 64;

/** The atom next to `from` on the shortest way to `to`, or -1. */
function towards(g: MiniGraph, from: number, to: number): number {
  const near = g.atoms.map(() => [] as number[]), via = new Map([[to, -1]]), queue = [to];
  for (const b of g.bonds) { near[b.a].push(b.b); near[b.b].push(b.a); }
  for (const k of queue) for (const n of near[k]) if (!via.has(n)) { via.set(n, k); queue.push(n); }
  return via.get(from) ?? -1;
}

/**
 * Do the bonds drawn to a label (`drawn` of them, one or two) leave open which side its groups are on? With two bonds, where two different
 * groups are on its first atom, CMe(OH); with one, where all on it differ and it can be a stereocenter, CMeEt with its hydrogen. Two alike,
 * CMe2 or SO2, make no stereocenter, and an atom whose own stereo the label gives has its sides said. `g` has the label's own charge in it.
 * `radical`: its first atom has an odd electron; `gives`: it gives its lone pair to a drawn dative bond. `end`: for a label with a bond at
 * each end, CMe(OH)CH2, the atom asked about and the one at its other end: the way to that one is a side the drawing shows.
 */
export function hasTwoSides(g: MiniGraph, drawn = 2, own: { radical?: boolean; gives?: boolean; end?: { at: number; other: number } } = {}): boolean {
  const at = own.end?.at ?? 0, head = g.atoms[at];
  if (g.atoms.length < 3 || head.dummy || head.chiral) return false;
  const link = own.end ? towards(g, at, own.end.other) : -1;
  // (a written hydrogen is none of the groups, as the file writer has it; a D is one)
  const isGroup = (k: number): boolean => k !== link && (g.atoms[k].z !== 1 || !!g.atoms[k].iso);
  // (a metal's hydrides are four or more round it with the rest, PdHMeCl)
  const hydrides = (head.hCount ?? 0) + g.bonds.filter((b) => { const k = b.a === at ? b.b : b.b === at ? b.a : -1; return k >= 0 && g.atoms[k].z === 1 && !g.atoms[k].iso; }).length;
  const many = g.atoms.length > MOST_ATOMS ? g.bonds.filter((b) => (b.a === at && isGroup(b.b)) || (b.b === at && isGroup(b.a))).length : 0;
  if (many) return many > 1 && !(isMetal(head.z) && many + hydrides + drawn !== 4);
  // (alternating ring bonds and hydrogens as the bonds leave them, so an aromatic spelling is its Kekulé one)
  const { kind: form, nb: next } = groupForm(g), groups = next[at].filter((n) => isGroup(n.to));
  if (groups.length < 2) return false;
  if (isMetal(head.z) && !TETRAHEDRAL_METALS.has(head.z)) {
    // (a metal's wedge shows an R or S where it has four groups; one with more is drawn in space, which stays, and one with three is flat)
    if (groups.length + hydrides + drawn !== 4) return false;
  } else if (drawn === 1) {
    // (a flat C, or one with a charge or an odd electron, has no sides; nor has an N or B with three bonds, NMeEt, or a double one, NO2; nor an O or halogen)
    const flat = groups.some((n) => n.order !== 1);
    if (flat && [14, 32, 50, 82].includes(head.z)) return false;
    if (head.z === 6 && (flat || head.charge || own.radical)) return false;
    if (head.z < 14 && head.z !== 6 && (flat || !((head.z === 7 && (head.charge > 0 || own.gives)) || (head.z === 5 && head.charge < 0)))) return false;
  }
  // (alike groups get the same number however each is written, Me and CH3 or CH(OH)Me and CHMe(OH): numbered by what is round each atom, round by
  // round, until no more of them differ)
  const order = (n: { order: number; ring: boolean }): string => (n.ring ? 'ring' : String(n.order));
  let settled = true;
  const settle = (from: number[]): number[] => {
    let kind = from;
    let kinds = new Set(kind).size;
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const was = kind;
      kind = numbered(g.atoms.map((_, k) => `${was[k]}|${next[k].map((n) => `${order(n)}:${was[n.to]}`).sort().join()}`));
      const now = new Set(kind).size;
      if (now === kinds) return kind;
      kinds = now;
    }
    settled = false;
    return kind;
  };
  let kind = settle(numbered(g.atoms.map((a, k) => (k === at ? 'label' : `${form[k]}:${a.dummy ? a.generic ?? '*' : ''}:${a.rad ?? 0}`))));
  if (g.atoms.some((a) => a.chiral || a.dbl?.length)) {
    // (then by the stereo a contracted group keeps, an (R) and an (S) sec-butyl or an E and a Z alkene: told by the numbers of what is round it. Again
    // while that tells more apart, for a center that only others' stereo makes one)
    const bySid = new Map(g.atoms.flatMap((a, k) => (a.sid === undefined ? [] : [[a.sid, k] as const])));
    for (let n = 0, count = -1; n < MOST_ROUNDS && settled && new Set(kind).size !== count; n++) {
      count = new Set(kind).size;
      const was = kind, rank = (r: StereoRef): number => (typeof r === 'number' ? was[bySid.get(r) ?? 0] : r === 'H' ? -1 : -2);
      kind = settle(numbered(g.atoms.map((a, k) => {
        let word = String(was[k]);
        if (a.chiral) { const odd = oddOrder(a.chiral.ref.map(rank)); if (odd !== null) word += odd === (a.chiral.at === '@') ? '@' : '@@'; }
        for (const d of a.dbl ?? []) {
          // (the side of the higher-numbered neighbor at each end, whichever the mark names)
          // (two alike at one end, =CMe2, make no E or Z, whatever marks are written)
          const top = (end: number, other: number, ref: StereoRef): boolean => next[end].every((x) => x.to === other || was[x.to] <= rank(ref));
          const alike = (end: number, other: number): boolean => { const two = next[end].filter((x) => x.to !== other); return two.length === 2 && was[two[0].to] === was[two[1].to]; };
          const to = bySid.get(d.to);
          if (to !== undefined && !alike(k, to) && !alike(to, k)) word += d.same === (top(k, to, d.mine) === top(to, k, d.theirs)) ? 'Z' : 'E';
        }
        return word;
      })));
    }
  }
  const different = settled ? new Set(groups.map((n) => `${order(n)}:${kind[n.to]}`)).size : groups.length;
  return drawn === 1 ? different === groups.length : different > 1;
}

/** The wedges and hashes from a label with different groups on its atom, on one bond or between two: the ones that show no R or S. */
export function unsaidWedges(doc: Doc, a: Atom | undefined, given?: MiniGraph | null): number[] {
  if (!a?.label) return [];
  const { id, label } = a, near = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  const wedges = near.filter((b) => !outsideValence(b) && wedgeEnd(doc, b)?.at === id);
  if (!wedges.length) return [];
  // (a hydrogen bond or a metal's dative bond to it says nothing of its sides)
  const all = near.filter((b) => !outsideValence(b)), own = valenceOfBonds(all.map((b) => b.order));
  const bridge = labelBridge(doc, a);
  if (bridge) {
    // (a bond at each end, CMe(OH)CH2: each wedge is asked about at the end it is drawn to)
    const g = given ?? bridge.graph;
    return wedges.filter((b) => hasTwoSides(g, 2, { end: b.id === bridge.second ? { at: bridge.at, other: 0 } : { at: 0, other: bridge.at } })).map((b) => b.id);
  }
  // (nor does one drawn to a later atom of the label, the O of CMe(OH); a contracted group's too, where it is the label as written)
  const text = !a.group || ((g) => !!g && readAsWritten(labelGraph(label, own, near.length), g))(atomLabelGraph(a, own));
  const bonds = text ? all.filter((b) => !joinsLater(doc, id, label, own, b)) : all;
  // (a lone pair given to its boron or metal is a side the drawing shows too: H3N→BMeEt, H3N→AlMeEt)
  // (one drawn to any letter of its first atom, the l of AlMeEt; not to a later atom)
  const atFirst = (ch: number | undefined): boolean => !ch || !text || !labelJoinAt(label, own, ch, 0, false).k;
  const taken = near.filter((b) => b.display === 'dative' && b.a2 === id && atFirst(b.endAttach)).length;
  const out = wedges.filter((b) => bonds.includes(b)).map((b) => b.id);
  if (!out.length || bonds.length > 2) return [];
  const ext = valenceOfBonds(bonds.map((b) => b.order)), read = given ?? atomLabelGraph(a, ext);
  if (!read) return [];
  const g = a.charge ? withLabelCharge(read, label, a.charge, ext) : read, z = g.atoms[0].z;
  // (tin and lead with one more than their four are drawn in space, as other metals with five are)
  if (taken && TETRAHEDRAL_METALS.has(z)) return [];
  const drawn = bonds.length + (z === 5 || isMetal(z) ? taken : 0);
  if (drawn > 2) return [];
  const radical = !!a.radical && labelMarksGoTo(a.z, z, a.group ? null : label, 'radical');
  return hasTwoSides(g, drawn, { radical, gives: near.some((b) => b.display === 'dative' && b.a1 === id && atFirst(b.beginAttach)) }) ? out : [];
}

/** What Check Structure says of such a wedge. */
export const UNSAID_WEDGE = 'This label has different groups on its atom and does not say which side each is on, so its wedge or hash shows no R or S. Draw the groups out to show one.';
