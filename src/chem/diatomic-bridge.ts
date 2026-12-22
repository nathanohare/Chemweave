// An N2 or O2 label drawn between two atoms: the azo, azine, diazenido or peroxo group it is.
import { otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { lowestValence } from './elements';
import { diatomicOrder, NICKNAMES, type MiniGraph } from './labels';

/** How an N2 or O2 label between two atoms is joined: its two atoms, and the bond that meets the second of them. */
export interface DiatomicBridge { graph: MiniGraph; second: number }

/** The bond between a bridging label's two atoms, each taking one of its two equal bonds (`order`), or 0 when it has none so. */
export function bridgeOrder(label: string, order: number): number {
  if (!diatomicOrder(label) || NICKNAMES[label.trim()]) return 0;
  const inner = (lowestValence(label.trim()[0] === 'N' ? 7 : 8, 0) ?? 0) - order;
  return order >= 1 && inner >= 1 ? inner : 0;
}

/**
 * An N2 or O2 label with one bond to each side is one atom of the pair on each: diazenediyl, –N=N–
 * (an azo compound's; on a metal a diazenido ligand's, M–N=N–R), an azine's =N–N=, and peroxy, –O–O–
 * (IUPAC Blue Book 2013, P-68.3.1.3.2 azo compounds, P-68.3.1.2.3 azines, P-63.3.1 peroxides). Read
 * from its first atom alone, as another label is, both bonds were on one N or O, and hydrogens
 * filled the other. Null for any
 * other label: with one bond, three or more, two of different orders, a charge or radical (its place
 * can't be told), a dative bond, or both to metals, where N2 or O2 is the neutral ligand giving each
 * its pair, as before. `second`: the bond wanted on the second atom, where the label starts a group.
 */
export function diatomicBridge(doc: Doc, a: Atom | undefined, second?: (b: Bond) => boolean): DiatomicBridge | null {
  if (!a?.label || a.group || a.charge || a.radical || !diatomicOrder(a.label)) return null;
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!);
  if (bonds.length !== 2 || bonds.some(outsideValence) || bonds[0].order !== bonds[1].order) return null;
  const order = bridgeOrder(a.label, bonds[0].order);
  const metals = bonds.map((b) => otherIsMetal(doc, b, a.id));
  if (!order || (metals[0] && metals[1])) return null;
  const z = a.label.trim()[0] === 'N' ? 7 : 8;
  const atom = () => ({ z, charge: 0, aromatic: false, dummy: false });
  // (the metal's bond on the first atom, the one the drawn atom is)
  const last = second ? bonds.find(second) ?? bonds[1] : metals[1] ? bonds[0] : bonds[1];
  return { graph: { atoms: [atom(), atom()], bonds: [{ a: 0, b: 1, order }] }, second: last.id };
}
