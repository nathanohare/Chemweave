// A label with different groups on its atom, CMe(OH) or P(O)Ph between two bonds or CMeEt on one: its text doesn't say which group is on
// which side, so a wedge from it shows no R or S. Files, the engine, Check Structure and Expand Label all ask here.

import { outsideValence, type Atom, type Doc } from '../model';
import { labelBridge } from './diatomic-bridge';
import { isMetal, valenceOfBonds } from './elements';
import { atomLabelGraph, type MiniGraph } from './labels';
import { wedgeEnd } from './stereo';

/** Tin and lead are metals here, but have four groups round them and an R or S as silicon does. */
const TETRAHEDRAL_METALS: ReadonlySet<number> = new Set([50, 82]);

/**
 * Do the bonds drawn to a label (`drawn` of them, one or two) leave open which side its groups are on? With two bonds, where two different
 * groups are on its first atom, CMe(OH); with one, where all on it differ and it can be a stereocenter, CMeEt with its hydrogen. Two alike,
 * CMe2 or SO2, make no stereocenter, and an atom whose own stereo the label gives has its sides said.
 */
export function hasTwoSides(g: MiniGraph, drawn = 2): boolean {
  const head = g.atoms[0];
  if (g.atoms.length < 3 || head.dummy || head.chiral || (isMetal(head.z) && !TETRAHEDRAL_METALS.has(head.z))) return false;
  const next = g.atoms.map(() => [] as { to: number; order: number }[]);
  for (const b of g.bonds) { next[b.a].push({ to: b.b, order: b.order }); next[b.b].push({ to: b.a, order: b.order }); }
  // (a flat C, or an N, O or halogen, is none)
  if (next[0].length < 2 || (drawn === 1 && ((head.z === 6 && next[0].some((n) => n.order !== 1)) || (head.z < 14 && head.z !== 6 && !head.charge)))) return false;
  // (alike groups get the same number however each is written, Me and CH3 or CH(OH)Me and CHMe(OH): numbered by what is round each atom, round by
  // round, until no more of them differ)
  const numbered = (words: string[]): number[] => { const ids = new Map<string, number>(); return words.map((w) => { if (!ids.has(w)) ids.set(w, ids.size); return ids.get(w)!; }); };
  let kind = numbered(g.atoms.map((a, k) => (k === 0 ? 'label' : `${a.dummy ? a.generic ?? '*' : a.z}:${a.charge}:${a.iso ?? 0}`)));
  for (let round = 0, kinds = new Set(kind).size; round < g.atoms.length; round++) {
    const was = kind;
    kind = numbered(g.atoms.map((_, k) => `${was[k]}|${next[k].map((n) => `${n.order}:${was[n.to]}`).sort().join()}`));
    const now = new Set(kind).size;
    if (now === kinds) break;
    kinds = now;
  }
  const different = new Set(next[0].map((n) => `${n.order}:${kind[n.to]}`)).size;
  return drawn === 1 ? different === next[0].length : different > 1;
}

/** The wedges and hashes from a label with different groups on its atom, on one bond or between two: the ones that show no R or S. */
export function unsaidWedges(doc: Doc, a: Atom | undefined, given?: MiniGraph | null): number[] {
  if (!a?.label) return [];
  // (a hydrogen bond or a metal's dative bond to it says nothing of its sides)
  const bonds = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
  if (bonds.length !== 1 && bonds.length !== 2) return [];
  const out = bonds.filter((b) => wedgeEnd(doc, b)?.at === a.id).map((b) => b.id);
  if (!out.length || labelBridge(doc, a)) return [];
  const g = given ?? atomLabelGraph(a, valenceOfBonds(bonds.map((b) => b.order)));
  return g && hasTwoSides(g, bonds.length) ? out : [];
}

/** What Check Structure says of such a wedge. */
export const UNSAID_WEDGE = 'This label has different groups on its atom and does not say which side each is on, so its wedge or hash shows no R or S. Draw the groups out to show one.';
