// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { joinValence, otherIsMetal, outsideValence, type Bond, type Doc } from '../model';
import { isMetal } from './elements';
import { labelAtomAt, labelGraph, labelJoinAt } from './labels';

/**
 * The valence that bonds drawn to a later atom of a label take (the =O at the P of C(O)P(CH3)2,
 * labelAtomAt): it is that atom's, so the label is read with only the rest on its first atom, or the
 * first atom has no room left for its own groups. `own`: the label's valence from its bonds; `keep`:
 * which bonds count. A metal's line to a later metal (a Pd–Pt bond at the Pt of NH3PtCl) is that
 * metal's too; one to any other atom is left as it was (to a later N or O it is a lone pair given,
 * labelJoinAt). `at`, when given, is filled with the valence each later atom takes, by the atoms of the
 * label read without these bonds.
 */
export function laterJoinValence(doc: Doc, id: number, label: string, own: number, keep: (b: Bond) => boolean = () => true, at: Map<number, number> = new Map()): number {
  let later = 0;
  const met: { ch: number; takes: number; toMetal: boolean; k: number }[] = [];
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (!b || !keep(b) || outsideValence(b)) continue;
    const ch = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
    if (!ch) continue;
    const takes = joinValence(b), toMetal = otherIsMetal(doc, b, id);
    const j = labelJoinAt(label, own, ch, takes, toMetal);
    if (!j.k || j.gives || (toMetal && !isMetal(labelGraph(label, own)?.atoms[j.k].z ?? 0))) continue;
    later += takes;
    met.push({ ch, takes, toMetal, k: j.k });
  }
  later = Math.min(later, own);
  for (const m of met) {
    const k = laterAtom(label, own, own - later, m.ch, m.takes, m.toMetal);
    if (k !== null) at.set(k, (at.get(k) ?? 0) + m.takes);
  }
  return later;
}

/**
 * The atom a bond at character `ch` of a label meets, in the label read without the bonds at its later
 * atoms: `ext` is its valence with them and `read` without. Read so, the label can start from its other
 * end (Ph3PPdCl from its P, not its Cl), so the atom is the one of that reading. Null: its first atom.
 */
export function laterAtom(label: string, ext: number, read: number, ch: number, takes: number, toMetal: boolean): number | null {
  const k = labelAtomAt(label, ext, ch, takes, toMetal);
  return k && read !== ext ? labelAtomAt(label, read, ch, takes, toMetal, read) ?? k : k;
}
