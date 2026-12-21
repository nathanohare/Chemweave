// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { joinValence, otherIsMetal, outsideValence, type Bond, type Doc } from '../model';
import { isMetal } from './elements';
import { labelJoinAt, type MiniGraph } from './labels';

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

/**
 * The metal of a label written ligand first and bonded by a later atom, ClPtCH2 or NH3PtCH2 by its
 * CH2: it takes the label's charge, not the ligand written before it, which is a whole group already,
 * nor the CH2. Undefined for any other label, with its charge placed as before: one with no metal or
 * two, one that starts with the metal or a carbon, or with a bare O or S on the metal (a stannolate's O⁻
 * has room for the charge). `joined`: the label's atoms (of `g`) that the drawn bonds join.
 */
export function chargedMetal(label: string, g: Pick<MiniGraph, 'atoms' | 'bonds'>, joined: ReadonlySet<number>): number | undefined {
  const metals = g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : []));
  if (metals.length !== 1 || metals[0] === 0 || g.atoms.some((a) => a.charge)) return undefined;
  // (a halogen written first is read last, the label's graph starting at the CH2 of ClPtCH2)
  if (/^(F|Cl|Br|I)(?![a-z])/.test(label.trim())) return metals[0];
  if (!joined.size || joined.has(0) || !LIGAND_HEADS.has(g.atoms[0].z)) return undefined;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  const bare = [8, 16, 34, 52].includes(g.atoms[0].z) && !g.atoms[0].hCount && own.length === 1 && own[0].order !== 9;
  return bare ? undefined : metals[0];
}
/** N, P, As, Sb, O, S, Se and Te. */
const LIGAND_HEADS = new Set([7, 15, 33, 51, 8, 16, 34, 52]);
