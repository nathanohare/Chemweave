// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { isMetalAtom, isWedge, joinValence, otherIsMetal, outsideValence, type Bond, type Doc } from '../model';
import { NICKNAMES, isCarbonylLabel, labelGraph, labelJoinAt, labelOverValent, type MiniGraph } from './labels';
import { lowestValence, valenceOfBonds } from './elements';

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
    if (!b || !keep(b) || outsideValence(b) || otherIsMetal(doc, b, id)) continue;
    const at = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
    if (!at) continue;
    if (labelJoinAt(label, own, at, joinValence(b), false).k) later += joinValence(b);
  }
  return Math.min(later, own);
}

/** Elements whose atom, full with the label's own bonds and hydrogens, gives a metal its lone pair (N, O, P, S). */
const DONORS = new Set([7, 8, 15, 16]);

/** The bonds an atom of a label has in it, its written hydrogens included. */
const filled = (g: MiniGraph, k: number): number =>
  valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), g.atoms[k].z) + (g.atoms[k].hCount ?? 0);

/**
 * Where a label's plain lines to metals join it when its lines, taken one at a time (labelJoinAt),
 * can't be right together: by bond id, the label's atom (`k`) and whether the line gives the metal that
 * atom's lone pair. The molfile writer, the electron count, the tooltip and the valence check all ask
 * this. Only for a label with no other bond; empty where one line at a time is right. Three cases:
 * - every line drawn at the one atom that gives its pair, both at the N of H2NCH2CH2, leaving the
 *   label's own carbon a bond short: the last line is that carbon's (2-aminoethyl, a C,N-chelate);
 * - two lines to a label ending in C≡N (CN, NC, NCCH2): one is the bond of the atom the label joins by,
 *   the other the N's lone pair, as in a bridging cyanide M–C≡N→M′ (μ-cyanido-κC:κN, IUPAC Red
 *   Book 2005, IR-9.2.5), never a bond to an N that would take a hydrogen;
 * - one line to a label that is a whole molecule (H2NCH2Ph, PhCH2OH), wherever on it the line is
 *   drawn: its N, O, P or S gives the lone pair, never a carbon with no pair to give.
 */
export function metalEnds(doc: Doc, id: number): Map<number, { k: number; gives: boolean }> {
  const out = new Map<number, { k: number; gives: boolean }>();
  const a = doc.atoms.get(id);
  if (!a?.label || a.group || a.charge || isMetalAtom(a) || isCarbonylLabel(a.label)) return out;
  const label = a.label;
  const lines = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  if (!lines.length || lines.some((b) => outsideValence(b) || b.order !== 1 || isWedge(b.display) || b.display === 'wavy' || !otherIsMetal(doc, b, id))) return out;
  const charAt = (b: Bond) => (b.a1 === id ? b.beginAttach : b.endAttach);
  const metal = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
  if (lines.length === 1) {
    if (NICKNAMES[label] || labelOverValent(label, 0).length) return out;
    const g = labelGraph(label, 0);
    // (nor an ion, CH3CO2−: its O⁻ gives the pair, as it is read already)
    if (!g || g.atoms.length < 2 || g.atoms.some((x) => x.charge)) return out;
    const full = (k: number) => { const x = g.atoms[k]; return !x.dummy && filled(g, k) >= (lowestValence(x.z) ?? Infinity); };
    // (a whole molecule: right with no bond of its own, over-full with one, as is a carbon with its four)
    if (!labelOverValent(label, 1).length && !(g.atoms[0].z === 6 && full(0))) return out;
    if (!g.atoms.every((x, k) => x.hCount === undefined || x.dummy || lowestValence(x.z) === undefined || full(k))) return out;
    const donors = g.atoms.map((_, k) => k).filter((k) => DONORS.has(g.atoms[k].z) && full(k));
    const at = charAt(lines[0]);
    const drawn = at ? labelJoinAt(label, 0, at, 0, true).k ?? 0 : 0;
    const k = donors.includes(drawn) ? drawn : donors.includes(0) ? 0 : donors.length === 1 ? donors[0] : undefined;
    if (k !== undefined) out.set(lines[0].id, { k, gives: true });
    return out;
  }
  // (read as on one bond: right so, and with room for no other)
  const g = labelGraph(label, 1);
  if (!g || g.atoms.length < 2 || labelOverValent(label, 1).length) return out;
  const js = lines.map((b) => { const at = charAt(b); return at ? labelJoinAt(label, lines.length, at, 1, true) : { k: 0, gives: false }; });
  if (js.every((j) => j.gives && j.k === js[0].k)) {
    lines.forEach((b, i) => out.set(b.id, i < lines.length - 1 ? { k: js[i].k!, gives: true } : { k: 0, gives: false }));
    return out;
  }
  const n = g.atoms.findIndex((x, k) => x.z === 7 && !x.charge && !x.hCount && g.bonds.filter((b) => b.a === k || b.b === k).every((b) => b.order === 3));
  if (lines.length !== 2 || n <= 0 || js.filter((j) => j.gives).length === 1) return out;
  // the line drawn at the N; else, for a label that joins by another atom, at the nitrile's C; else, with
  // nothing to tell them apart, the metal drawn last (as the electron count shares them)
  const c = g.bonds.find((b) => b.a === n || b.b === n)!;
  const cn = c.a === n ? c.b : c.a;
  // (the C of a nitrile written first, NCCH2, has no room for a bond, so labelJoinAt gives none there)
  const on = lines.map((b) => { const at = charAt(b); return !at ? 0 : NICKNAMES[label] ? (label[at] === 'N' ? n : 0) : labelJoinAt(label, 1, at, 0, true).k ?? (at === 1 && label.startsWith('NC') ? cn : 0); });
  const pick = [n, cn].map((k) => (k ? on.filter((x) => x === k).length === 1 ? on.indexOf(k) : -1 : -1)).find((i) => i >= 0) ?? (metal(lines[0]) > metal(lines[1]) ? 0 : 1);
  out.set(lines[pick].id, { k: n, gives: true });
  out.set(lines[1 - pick].id, { k: 0, gives: false });
  return out;
}
