// An N2 or O2 label drawn between two atoms: the azo, azine, diazenido or peroxo group it is.
import { otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { lowestValence } from './elements';
import { atomLabelGraph, diatomicOrder, NICKNAMES, type MiniGraph } from './labels';

/**
 * How an N2 or O2 label between two atoms is joined: its two atoms, and the bond that meets the second of
 * them. `gives`: the metal's bond when the first atom gives it a lone pair (a diazoalkane's).
 */
export interface DiatomicBridge { graph: MiniGraph; second: number; gives?: number }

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
 * its pair, as before. A single bond to a metal and a double one to a carbon are a diazoalkane
 * ligand's (diazoalkane). `second`: the bond wanted on the second atom, where the label starts a group.
 */
export function diatomicBridge(doc: Doc, a: Atom | undefined, second?: (b: Bond) => boolean): DiatomicBridge | null {
  const diazo = diazoalkane(doc, a);
  if (diazo) return second && !second(doc.bonds.get(diazo.second)!) ? null : diazo;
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

/** The two N of a diazoalkane on a metal, N⁻=N⁺: the metal's first, the carbon's second. */
export const DIAZOALKANE: MiniGraph = { atoms: [{ z: 7, charge: -1, aromatic: false, dummy: false }, { z: 7, charge: 1, aromatic: false, dummy: false }], bonds: [{ a: 0, b: 1, order: 2 }] };

/**
 * N2 with a single (or dative) bond to a metal and a double bond to a carbon, M–N2=CH2: a diazoalkane
 * bonded by its end N, read as the neutral ligand CH2=N⁺=N⁻ giving the metal a lone pair. Every
 * charge form of it has the same formula (diazomethane is CH2N2), with no hydrogen on a nitrogen.
 */
function diazoalkane(doc: Doc, a: Atom | undefined): DiatomicBridge | null {
  if (!a?.label || a.group || a.charge || a.radical || a.label.trim() !== 'N2' || NICKNAMES.N2) return null;
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!);
  if (bonds.length !== 2) return null;
  const metal = bonds.find((b) => b.order === 1 && otherIsMetal(doc, b, a.id) && (!outsideValence(b) || (b.display === 'dative' && b.a1 === a.id)));
  const carbon = bonds.find((b) => b.order === 2 && !outsideValence(b) && !otherIsMetal(doc, b, a.id));
  if (!metal || !carbon) return null;
  const c = doc.atoms.get(carbon.a1 === a.id ? carbon.a2 : carbon.a1)!;
  // (a label by what it reads as, not by the element kept with it, which a file may give as carbon: PPh3)
  if (c.multi || (c.label ? atomLabelGraph(c, 2)?.atoms[0]?.z : c.z) !== 6) return null;
  return { graph: { atoms: DIAZOALKANE.atoms.map((x) => ({ ...x })), bonds: DIAZOALKANE.bonds.map((b) => ({ ...b })) }, second: carbon.id, gives: metal.id };
}

/** Is this an N2 or O2 label with a charge, beside it or typed (N2+), and a bond to each of two atoms: which of its atoms has the charge can't be told? */
export function chargedBridge(doc: Doc, a: Atom): boolean {
  if (!a.label || a.group) return false;
  const text = a.label.trim(), typed = /^(?:N2|O2)2?[+−-]$/.test(text);
  if (!typed && !(a.charge && diatomicOrder(text)) || NICKNAMES[text]) return false;
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!);
  // (a dative bond to a metal is one of the two: drawn plain, the bond says no more of where the charge is)
  return bonds.length === 2 && !bonds.some((b) => outsideValence(b) && !(b.display === 'dative' && otherIsMetal(doc, b, a.id)));
}
