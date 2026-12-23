// A label drawn between two atoms, a bond at each end of it: N2 and O2 (the azo, azine, diazenido or peroxo group
// it is), and a chain or other group written out, (CH2)2, CH2CH2 or CONH.
import { isMetalAtom, joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { lowestValence } from './elements';
import { diatomicOrder, labelBonds, labelDir, labelJoinAt, labelLook, labelSpec, layoutLabel, linkRead, NICKNAMES, type MiniGraph } from './labels';
import { metalEnds } from './later-joins';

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

/** How a label between two atoms is joined by a bond at each end: its atoms, the bond that meets a later one of them, and which. The other bond meets the first. */
export interface LabelBridge { graph: MiniGraph; second: number; at: number }

/** The atom of the label the bond meets, by the character it is drawn to (0: none said, or one past its end). */
const charAt = (b: Bond, a: Atom): number => { const ch = (b.a1 === a.id ? b.beginAttach : b.endAttach) ?? 0; return ch < (a.label ?? '').length ? ch : 0; };

/** Whether a label is shown with its text turned round, CONH as HNOC, as one whose bonds lean to the right is (layoutLabel). */
function shownTurned(doc: Doc, a: Atom): boolean {
  const text = labelSpec(a.z, a.label, 0, 0, 1, 1, false, false), spec = text && { ...text, ...labelLook(a) }, dirs = labelBonds(doc, a);
  if (!spec || labelDir(spec, dirs, a.just) !== 'left') return false;
  const shown = layoutLabel(spec, dirs, 10, (t, size) => t.length * size, a.just).runs.sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
  return shown.replace(/\W/g, '') !== a.label!.replace(/\W/g, '');
}

/**
 * A label with two bonds that stands for a group with a free valence at each end (linkRead): (CH2)2, CH2CH2, CONH,
 * OCH2. The bond on the left meets the left end of its text (from one above and one below, the upper), as it reads on the
 * page (CONH shown turned round, HNOC, by its shown ends); where the bonds say which character each meets, that decides. Null for any other label, joined as before by its
 * first atom, and where a bond is drawn to a later atom that can be told (labelJoinAt).
 */
function linkBridge(doc: Doc, a: Atom): LabelBridge | null {
  if (!a.label || a.group || a.charge || a.radical || isMetalAtom(a)) return null;
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!);
  if (bonds.length !== 2 || bonds.some((b) => outsideValence(b) || ![1, 2, 3].includes(b.order))) return null;
  const own = bonds[0].order + bonds[1].order;
  // (the ligand ethylene and the like, between two metals: as before)
  if (/^\s*C\d+H\d+\s*$/.test(a.label) && bonds.every((b) => otherIsMetal(doc, b, a.id))) return null;
  // (one drawn to the last atom written and the other to the first is at the group's two ends)
  const chars = bonds.map((b) => charAt(b, a)), atomAt = (k: number) => /[A-GI-Z]/.test(a.label![k]);
  let first = 0, last = a.label.length - 1;
  while (first < last && !atomAt(first)) first++;
  while (last > first && !atomAt(last)) last--;
  const ends = Math.min(...chars) <= first && Math.max(...chars) >= last && last > first;
  if (!ends && bonds.some((b) => { const ch = charAt(b, a); return !!ch && !!labelJoinAt(a.label!, own, ch, joinValence(b), otherIsMetal(doc, b, a.id)).k; })) return null;
  // (nothing to work out for the labels that are no such group)
  if (!linkRead(a.label, bonds[0].order, bonds[1].order) && !linkRead(a.label, bonds[1].order, bonds[0].order)) return null;
  const at = bonds.map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!);
  // (which end each says it is at: 1 the left, 2 the right, 0 none)
  const [p, q] = chars.map((c) => (!c ? 0 : c <= first ? 1 : 2)), dx = at[1].x - at[0].x, dy = at[1].y - at[0].y;
  const swap = p !== q ? p === 2 || q === 1 : (Math.abs(dx) > 1e-3 * Math.hypot(dx, dy) ? dx < 0 : dy < 0) !== shownTurned(doc, a);
  const [l, r] = swap ? [bonds[1], bonds[0]] : bonds;
  // (one double and one single bond: the other way round where only that is a group, =CH–CH2– for CHCH2)
  const read = linkRead(a.label, l.order, r.order), other = read || l.order === r.order ? null : linkRead(a.label, r.order, l.order);
  const link = read ?? other;
  if (!link || metalEnds(doc, a.id).size) return null;
  const [left, right] = read ? [l, r] : [r, l];
  return link.left ? { graph: link.graph, second: left.id, at: link.left } : { graph: link.graph, second: right.id, at: link.right };
}

/**
 * How a label between two atoms has a bond at each end: N2 and O2 (diatomicBridge) and any group such as CH2CH2 or CONH.
 * Every reader of a drawing asks this. `second`: the bond wanted on the later atom, where the label starts a group.
 */
export function labelBridge(doc: Doc, a: Atom | undefined, second?: (b: Bond) => boolean): LabelBridge | null {
  const two = diatomicBridge(doc, a, second);
  if (two) return { ...two, at: 1 };
  if (!a || (doc.adj.get(a.id) ?? []).length !== 2 || !a.label || diatomicOrder(a.label)) return null;
  const link = linkBridge(doc, a);
  if (!link || !second || second(doc.bonds.get(link.second)!)) return link;
  const other = (doc.adj.get(a.id) ?? []).find((id) => id !== link.second)!;
  if (!second(doc.bonds.get(other)!)) return link;
  // (the group told from its other end)
  const swap = (k: number) => (k === 0 ? link.at : k === link.at ? 0 : k);
  return { graph: { atoms: link.graph.atoms.map((_, k) => link.graph.atoms[swap(k)]), bonds: link.graph.bonds.map((b) => ({ ...b, a: swap(b.a), b: swap(b.b) })) }, second: other, at: link.at };
}
