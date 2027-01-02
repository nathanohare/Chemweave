// A label drawn between two atoms, a bond at each end of it: N2 and O2 (the azo, azine, diazenido or peroxo group
// it is), and a chain or other group written out, (CH2)2, CH2CH2 or CONH.
import { isMetalAtom, isWedge, joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { lowestValence, valenceOfBonds } from './elements';
import { atomLabelGraph, diatomicOrder, labelBonds, labelDir, labelJoinAt, labelLook, labelSpec, layoutLabel, linkRead, NICKNAMES, type MiniGraph } from './labels';
import { stereoAnchor } from './stereo';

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
 * its pair, as before. A single bond to a metal and a double one to a C, N or O are a diazoalkane
 * ligand's (diazoalkane). `second`: the bond wanted on the second atom, where the label starts a group.
 */
export function diatomicBridge(doc: Doc, a: Atom | undefined, second?: (b: Bond) => boolean): DiatomicBridge | null {
  const diazo = diazoalkane(doc, a);
  if (diazo) return second && !second(doc.bonds.get(diazo.second)!) ? null : diazo;
  if (!a?.label || a.group || a.charge || a.radical || !diatomicOrder(a.label)) return null;
  const bonds = ownBonds(doc, a);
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
 * charge form of it has the same formula (diazomethane is CH2N2), with no hydrogen on a nitrogen. So with a double bond to
 * an O or N: dinitrogen monoxide, O=N⁺=N⁻, and an azide R–N=N⁺=N⁻. A dative bond drawn from the metal, or an ionic one, says the same.
 */
function diazoalkane(doc: Doc, a: Atom | undefined): DiatomicBridge | null {
  if (!a?.label || a.group || a.charge || a.radical || a.label.trim() !== 'N2' || NICKNAMES.N2) return null;
  // (an ionic bond to the metal is one of the two)
  const bonds = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => b.display !== 'hydrogen' && (b.display !== 'ionic' || otherIsMetal(doc, b, a.id)));
  if (bonds.length !== 2) return null;
  const metal = bonds.find((b) => b.order === 1 && otherIsMetal(doc, b, a.id) && (!outsideValence(b) || b.display === 'dative' || b.display === 'ionic'));
  const carbon = bonds.find((b) => b.order === 2 && !outsideValence(b) && !otherIsMetal(doc, b, a.id));
  if (!metal || !carbon) return null;
  const c = doc.atoms.get(carbon.a1 === a.id ? carbon.a2 : carbon.a1)!;
  // (a label by what it reads as, not by the element kept with it, which a file may give as carbon: PPh3)
  const g = c.label ? atomLabelGraph(c, 2) : null, z = c.label ? g?.atoms[0]?.z : c.z;
  if (c.multi || (z !== 6 && z !== 7 && z !== 8)) return null;
  // (an N with more than one group or hydrogen of its own, NH2, or an O with any, has no room for the double bond)
  const own = g ? (g.atoms[0].hCount ?? 0) + g.bonds.reduce((t, b) => t + (b.a === 0 || b.b === 0 ? b.order : 0), 0) : 0;
  // (and the groups drawn on it: no Fe–N2=O–C)
  const drawn = valenceOfBonds((doc.adj.get(c.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => b.id !== carbon.id && !outsideValence(b)).map((b) => b.order));
  // (nor does one with a charge: no Fe–N2=O⁻)
  if (z !== 6 && (own + drawn > 8 - z || c.charge || g?.atoms[0].charge)) return null;
  return { graph: { atoms: DIAZOALKANE.atoms.map((x) => ({ ...x })), bonds: DIAZOALKANE.bonds.map((b) => ({ ...b })) }, second: carbon.id, gives: metal.id };
}

/** Is this an N2 or O2 label with a charge, beside it or typed (N2+), and a bond to each of two atoms: which of its atoms has the charge can't be told? */
export function chargedBridge(doc: Doc, a: Atom): boolean {
  if (!a.label || a.group) return false;
  const text = a.label.trim(), typed = /^(?:N2|O2)2?[+−-]$/.test(text);
  if (!typed && !(a.charge && diatomicOrder(text)) || NICKNAMES[text]) return false;
  const bonds = ownBonds(doc, a);
  // (a dative bond to a metal is one of the two: drawn plain, the bond says no more of where the charge is)
  return bonds.length === 2 && !bonds.some((b) => outsideValence(b) && !(b.display === 'dative' && otherIsMetal(doc, b, a.id)));
}

/** How a label between two atoms is joined by a bond at each end: its atoms, the bond that meets a later one of them, and which. The other bond meets the first. `gives`: as DiatomicBridge's. */
export interface LabelBridge { graph: MiniGraph; second: number; at: number; gives?: number; /** Its one wedge, or plain bold or hashed bond, is at the later of the two atoms. */ later?: boolean; /** The bond at the left end of its text as typed (not of N2 or O2). */ left?: number }

/** Which end of a label's text as typed a bond has been said to be at (Bond.beginEnd): 1 the left, 2 the right, 0 none. */
const endSaid = (b: Bond, a: Atom): 0 | 1 | 2 => { const s = b.a1 === a.id ? b.beginEnd : b.endEnd; return s && s.slice(2) === a.label ? (s[0] === 'L' ? 1 : 2) : 0; };

/** What a group of a label is made of, atom layer by atom layer from the atom it is on, to tell two apart: the methyls of CMe2 are alike. */
export function groupText(g: MiniGraph, from: number, to: number, order: number): string {
  const seen = new Set([from, to]), out: string[] = [`${order}`];
  let layer = [to];
  for (let n = 0; n < 50 && layer.length; n++) {
    out.push(layer.map((k) => `${g.atoms[k].z}.${g.atoms[k].iso ?? 0}.${g.atoms[k].charge}.${g.atoms[k].hCount ?? ''}`).sort().join());
    const next = g.bonds.filter((b) => layer.includes(b.a) !== layer.includes(b.b)).map((b) => ({ to: layer.includes(b.a) ? b.b : b.a, order: b.order })).filter((x) => !seen.has(x.to));
    // (each with what it goes to: P(=O)(SMe) and P(=S)(OMe) differ)
    out.push(next.map((x) => `${x.order}.${g.atoms[x.to].z}`).sort().join());
    layer = [...new Set(next.map((x) => x.to))];
    for (const k of layer) seen.add(k);
  }
  return out.join('|');
}

/**
 * The later atom of a label between two bonds, the CH(OH) of CH2CH(OH), where only that one can be a stereocentre (not the CMe2, CF2 or SO2
 * before it, with two groups alike), or where both can and the label's one wedge is from it: the label's R or S, and its stereo group, are that atom's.
 */
export function laterCentre({ graph, at, later }: LabelBridge): number | undefined {
  const on = (k: number) => graph.bonds.filter((b) => b.a === k || b.b === k).map((b) => ({ order: b.order, k: b.a === k ? b.b : b.a, to: graph.atoms[b.a === k ? b.b : b.a] })).filter((x) => x.to.z !== 1 || !!x.to.iso);
  const first = on(0), told = (k: number) => { const said = on(k).map((x) => groupText(graph, k, x.k, x.order)); return new Set(said).size === said.length; };
  if (!at || on(at).length !== 2 || !told(at)) return undefined;
  // (a carbon with a double bond, a nitrogen with three bonds and a flat boron hold no configuration of their own)
  const flat = (k: number): boolean => { const { z, charge } = graph.atoms[k]; return z === 6 ? on(k).some((x) => x.order !== 1) : (z === 7 || z === 5) && !charge; };
  if (flat(at)) return undefined;
  return later || first.length < 2 || flat(0) || !told(0) ? at : undefined;
}

/** Whether an atom's R or S is that of a later atom of its label. */
export const showsLaterCentre = (doc: Doc, id: number): boolean => { const link = labelBridge(doc, doc.atoms.get(id)); return !!link && laterCentre(link) !== undefined; };

/** The atom of the label the bond meets, by the character it is drawn to (0: none said, or one past its end). */
const charAt = (b: Bond, a: Atom): number => { const ch = (b.a1 === a.id ? b.beginAttach : b.endAttach) ?? 0; return ch < (a.label ?? '').length ? ch : 0; };

/** Where the two ends of a label's text are, by their letters: the C and the O of CO2, and the last C of CH2CH(OH), not the O of the group on it. */
export function endLetters(label: string): [first: number, last: number] {
  const at: number[] = [];
  let deep = 0;
  for (let k = 0; k < label.length; k++) { if (label[k] === '(') deep++; else if (label[k] === ')') deep--; else if (!deep && /[A-GI-Z]/.test(label[k])) at.push(k); }
  // (a label all in brackets but one atom, (CH2)2O or O(CH2)2: any letter)
  const any = [...label].flatMap((c, k) => (/[A-GI-Z]/.test(c) ? [k] : [])), use = at.length > 1 ? at : any;
  // (one group and its count, (CH2)2: the count is the other end)
  const last = use.length === 1 && /\)\d+$/.test(label) ? label.length - 1 : use[use.length - 1];
  return use.length ? [use[0], last] : [0, 0];
}

/** Whether a label is shown with its text turned round, CONH as HNOC, as one whose bonds lean to the right is (layoutLabel). */
export function shownTurned(doc: Doc, a: Atom): boolean {
  const text = labelSpec(a.z, a.label, 0, 0, 1, 1, false, false), spec = text && { ...text, ...labelLook(a) }, dirs = labelBonds(doc, a);
  if (!spec || labelDir(spec, dirs, a.just) !== 'left') return false;
  const shown = layoutLabel(spec, dirs, 10, (t, size) => t.length * size, a.just).runs.sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
  return shown.replace(/\W/g, '') !== a.label!.replace(/\W/g, '');
}

/** An atom's bonds but the hydrogen and ionic bonds, which join no atom of its group: a ring's CH2CH(OH) with a hydrogen bond to its OH still has a bond at each end. */
const ownBonds = (doc: Doc, a: Atom): Bond[] => (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => b.display !== 'hydrogen' && b.display !== 'ionic');

/** The bonds a group between two atoms has at its ends: not a dative one, to or from a metal: the arrow from the OH of CH(OH)CH2. */
export const endBonds = (doc: Doc, a: Atom): Bond[] => ownBonds(doc, a).filter((b) => b.display !== 'dative');

/** Whether `b` is drawn up or down at the label, a wedge from it or a plain bold, hashed or dashed bond, and `other` is not. */
function onlyWedge(doc: Doc, a: Atom, b: Bond, other: Bond): boolean {
  // (a plain one can describe the atom at its other end instead)
  const said = (x: Bond) => (isWedge(x.display) ? x.a1 === a.id : (x.display === 'bold' || x.display === 'hash' || x.display === 'dash') && stereoAnchor(doc, x) === a.id);
  return said(b) && !said(other);
}

/** Whether the page shows the later of a label's two bonds at the left end of its text as typed: by the characters they are drawn to, else by where they go. */
function laterOnLeft(doc: Doc, a: Atom, bonds: readonly Bond[]): boolean {
  const at = bonds.map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!), [first] = endLetters(a.label!);
  // (which end each says it is at: 1 the left, 2 the right, 0 none)
  const [p, q] = bonds.map((b) => charAt(b, a)).map((c) => (!c ? 0 : c <= first ? 1 : 2)), dx = at[1].x - at[0].x, dy = at[1].y - at[0].y;
  return p !== q ? p === 2 || q === 1 : (Math.abs(dx) > 1e-3 * Math.hypot(dx, dy) ? dx < 0 : dy < 0) !== shownTurned(doc, a);
}

/**
 * For a label whose ends have been said but that isn't read as between two bonds for now, with a charge or one of them dative: the bond said to be at the
 * left end of its text, and the one the page shows there. Null where the two bonds don't say.
 */
export function saidAndShown(doc: Doc, a: Atom): { said: number; shown: number } | null {
  const two = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => endSaid(b, a));
  if (two.length !== 2 || endSaid(two[0], a) === endSaid(two[1], a) || endBonds(doc, a).some((b) => !two.includes(b))) return null;
  return { said: two[endSaid(two[0], a) === 1 ? 0 : 1].id, shown: two[laterOnLeft(doc, a, two) ? 1 : 0].id };
}

/**
 * A label with two bonds that stands for a group with a free valence at each end (linkRead): (CH2)2, CH2CH2, CONH,
 * OCH2. Each bond meets the end it has been said to be at (Bond.beginEnd), as long as the label has its bonds. Said of neither, and for `page`, which
 * leaves that out, the page tells: the bond on the left meets the left end of its text (from one above and one below, the upper), as it reads on the
 * page (CONH shown turned round, HNOC, by its shown ends); where the bonds say which character each meets, that decides. Null for any other label, joined as before by its
 * first atom, and where a bond is drawn to a later atom that can be told (labelJoinAt).
 */
function linkBridge(doc: Doc, a: Atom, wedges: boolean, page = false): LabelBridge | null {
  if (!a.label || a.group || a.charge || a.radical || isMetalAtom(a)) return null;
  const bonds = endBonds(doc, a);
  if (bonds.length !== 2 || bonds.some((b) => outsideValence(b) || ![1, 2, 3].includes(b.order))) return null;
  const own = bonds[0].order + bonds[1].order;
  // (one drawn to the last atom written and the other to the first is at the group's two ends)
  const chars = bonds.map((b) => charAt(b, a)), [first, last] = endLetters(a.label);
  const ends = Math.min(...chars) <= first && Math.max(...chars) >= last && last > first;
  if (!ends && bonds.some((b) => { const ch = charAt(b, a); return !!ch && !!labelJoinAt(a.label!, own, ch, joinValence(b), otherIsMetal(doc, b, a.id)).k; })) return null;
  // (nothing to work out for the labels that are no such group)
  if (!linkRead(a.label, bonds[0].order, bonds[1].order) && !linkRead(a.label, bonds[1].order, bonds[0].order)) return null;
  const [u, v] = page ? [0, 0] : bonds.map((b) => endSaid(b, a));
  const swap = u !== v ? u === 2 || v === 1 : laterOnLeft(doc, a, bonds);
  const [l, r] = swap ? [bonds[1], bonds[0]] : bonds;
  // (one double and one single bond: the other way round where only that is a group, =CH–CH2– for CHCH2)
  const read = linkRead(a.label, l.order, r.order), other = read || l.order === r.order ? null : linkRead(a.label, r.order, l.order);
  const link = read ?? other;
  if (!link) return null;
  const [left, right] = read ? [l, r] : [r, l];
  const [near, far] = link.left ? [right, left] : [left, right];
  return { graph: link.graph, second: far.id, at: link.left || link.right, left: left.id, ...(wedges && onlyWedge(doc, a, far, near) ? { later: true } : {}) };
}

/** The bond said to be at the left end of a label's text as typed, which a double bond that only goes at the other end may be read against. */
export function leftAsSaid(doc: Doc, a: Atom): number | undefined {
  const [p, q] = endBonds(doc, a), u = p && endSaid(p, a), v = q && endSaid(q, a);
  return p && q && u !== v ? (u === 1 || v === 2 ? p : q).id : undefined;
}

/** The bond at the left end of a label's text as typed, as the page alone tells it. Undefined for a label with no bond at each end. */
export const leftOnPage = (doc: Doc, a: Atom): number | undefined => (a.label && !diatomicOrder(a.label) ? linkBridge(doc, a, false, true)?.left : undefined);

/**
 * How a label between two atoms has a bond at each end: N2 and O2 (diatomicBridge) and any group such as CH2CH2 or CONH.
 * Every reader of a drawing asks this. `second`: the bond wanted on the later atom, where the label starts a group.
 * `wedges`: false leaves out `later`, for stereoAnchor, which that is worked out with.
 */
export function labelBridge(doc: Doc, a: Atom | undefined, second?: (b: Bond) => boolean, wedges = true): LabelBridge | null {
  const two = diatomicBridge(doc, a, second);
  if (two) return { ...two, at: 1 };
  if (!a || !a.label || endBonds(doc, a).length !== 2 || diatomicOrder(a.label)) return null;
  const link = linkBridge(doc, a, wedges);
  if (!link || !second || second(doc.bonds.get(link.second)!)) return link;
  const other = endBonds(doc, a).find((b) => b.id !== link.second)!.id;
  if (!second(doc.bonds.get(other)!)) return link;
  // (the group told from its other end)
  const swap = (k: number) => (k === 0 ? link.at : k === link.at ? 0 : k);
  return { graph: { atoms: link.graph.atoms.map((_, k) => link.graph.atoms[swap(k)]), bonds: link.graph.bonds.map((b) => ({ ...b, a: swap(b.a), b: swap(b.b) })) }, second: other, at: link.at, ...(wedges && onlyWedge(doc, a, doc.bonds.get(other)!, doc.bonds.get(link.second)!) ? { later: true } : {}) };
}
