// The carbons that give a metal a lone pair and take none of its electrons: an N-heterocyclic carbene's and a Fischer carbene's, drawn out or in a label.
import { outsideValence, type Atom, type Bond, type Doc } from '../model';
import { atomLabelGraph, labelGraph, type MiniGraph } from './labels';

/** How many bonds an O, S or N has at most with a pair left to give the carbon it is on, which makes that a Fischer carbene's (below): not a nitro's N or a sulfonyl's S. */
const CARBENE_HETERO: Record<number, number | undefined> = { 7: 3, 8: 2, 16: 2 };
/** Whether atom `i` of a label has such a pair, with `more` bonds to what the label is on. */
const givesPair = (g: MiniGraph, i: number, more = 0): boolean => g.atoms[i].charge <= 0 && g.bonds.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), more) <= (CARBENE_HETERO[g.atoms[i].z] ?? -1);
/**
 * Whether a label joined by a double bond is a Fischer carbene, whose carbon has an O, N or S on it, C(OMe)Ph, C(NMe2)H or C(OMe)2: it gives the metal
 * a pair and leaves its oxidation state, Cr(0) with 18 electrons in Cr(CO)5[C(OCH3)C6H5] (Miessler, Fischer and Tarr, 5th ed., ch. 13.6.2, table 13.7).
 */
export const heteroCarbene = (label: string): boolean => {
  if (!/^C(?!l|H\d|=|≡)/.test(label) || !/[NOS]/.test(label)) return false;
  const g = labelGraph(label, 2), on = g?.bonds.filter((b) => b.a === 0 || b.b === 0) ?? [];
  return g?.atoms[0]?.z === 6 && !g.atoms[0].charge && on.length + (g.atoms[0].hCount ?? 0) === 2 && on.every((b) => b.order === 1) && on.some((b) => givesPair(g, b.a || b.b));
};

/** An N-heterocyclic carbene's carbon: two single bonds to N and one to the metal (it gives a lone pair). */
export function nhcCarbon(doc: Doc, a: Atom, metalBonds: Bond[]): boolean {
  if (a.z !== 6 || a.label || a.charge || a.radical || metalBonds.length !== 1) return false;
  const rest = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b !== metalBonds[0]);
  return rest.length === 2 && rest.every((b) => b.order === 1 && doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)?.z === 7);
}

/** The same carbon of a Fischer carbene drawn out, M=C(OMe)Ph: a double bond to one metal, and an O, N or S on it (heteroCarbene is that of a label). */
export function fischerCarbon(doc: Doc, a: Atom, metalBonds: Bond[]): boolean {
  if (a.z !== 6 || a.charge || a.radical || metalBonds.length !== 1 || metalBonds[0].order !== 2) return false;
  const rest = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b !== metalBonds[0]);
  if (a.label && !rest.length) return heteroCarbene(a.label);
  // (what its label writes on it, the Me of a CMe with its OMe drawn or the OMe of a C(OMe) with its Ph drawn)
  const g = a.label && a.label.trim() !== 'C' ? atomLabelGraph(a, 2 + rest.length) : null, inside = g ? g.bonds.filter((b) => b.a === 0 || b.b === 0) : [];
  if (a.label && a.label.trim() !== 'C' && (!g || g.atoms[0]?.z !== 6 || g.atoms[0].charge || inside.some((b) => b.order !== 1) || inside.length + rest.length > 2)) return false;
  const gives = (x: Atom): boolean => {
    if (x.label) { const g = atomLabelGraph(x); return !!g?.atoms.length && (x.charge ?? 0) <= 0 && givesPair(g, 0, 1); }
    return (x.charge ?? 0) <= 0 && (doc.adj.get(x.id) ?? []).reduce((t, bid) => t + doc.bonds.get(bid)!.order, 0) <= (CARBENE_HETERO[x.z] ?? -1);
  };
  return rest.length > 0 && rest.length <= 2 && rest.every((b) => b.order === 1 && !outsideValence(b)) && (rest.some((b) => gives(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!)) || inside.some((b) => givesPair(g!, b.a || b.b)));
}
