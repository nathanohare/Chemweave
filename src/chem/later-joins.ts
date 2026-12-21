// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { joinValence, otherIsMetal, outsideValence, type Bond, type Doc } from '../model';
import { labelJoinAt } from './labels';

/** Does this bond, one of label `id`'s, join a later atom of the label? `own`: the label's valence from its bonds. A metal's line is left as it was. */
export function joinsLater(doc: Doc, id: number, label: string, own: number, b: Bond): boolean {
  if (outsideValence(b) || otherIsMetal(doc, b, id)) return false;
  const at = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
  return !!at && !!labelJoinAt(label, own, at, joinValence(b), false).k;
}

/**
 * The valence that bonds drawn to a later atom of a label take (the =O at the P of C(O)P(CH3)2,
 * labelAtomAt): it is that atom's, so the label is read with only the rest on its first atom, or the
 * first atom has no room left for its own groups. `own`: the label's valence from its bonds; `keep`:
 * which bonds count. A metal's line is left as it was (one to a later N or O is a lone pair given,
 * labelJoinAt).
 */
export function laterJoinValence(doc: Doc, id: number, label: string, own: number, keep: (b: Bond) => boolean = () => true): number {
  let later = 0;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (b && keep(b) && joinsLater(doc, id, label, own, b)) later += joinValence(b);
  }
  return Math.min(later, own);
}
