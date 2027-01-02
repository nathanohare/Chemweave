// A phosphine, sulfoxide or the like taken without the metal it is on: which way the metal stands is how its wedge is read.

import type { Vec } from '../geom';
import { Doc, isMetalAtom, isWedge, type Atom, type Bond, type Shape } from '../model';
import { minOf } from '../io/min-max';
import { flagOwners } from './chiral-flag';
import { SYMBOLS } from './elements';
import { metalZ } from './given-pairs';
import { endBonds, labelBridge, shownTurned } from './diatomic-bridge';
import { atomLabelGraph } from './labels';
import { sideBonds } from './molfile';
import { keptRepeatGroups } from './polymer';
import { contactBond, PYRAMIDAL, shownDescriptor, stereoAnchor, stereoSense } from './stereo';

/**
 * Which way from a phosphorus or sulfur the metal its lone pair goes to is drawn, for each one taken without it (its atom id): all that is
 * kept of the metal, which is then no part of the drawing the ligand is written from. `mark`: a wedge (1) or hash (6) from the atom on that bond, which goes with it.
 */
export type Held = ReadonlyMap<number, HeldAt>;
export interface HeldAt extends Vec { mark?: 1 | 6 }

/** The wedge (1) or hash (6) that a bond has at its narrow end at atom `id`, as `Held` keeps it. */
export function markAt(doc: Doc, id: number, b: Bond): { mark?: 1 | 6 } {
  const sense = stereoAnchor(doc, b) === id ? stereoSense(b) : null;
  return sense === 'up' ? { mark: 1 } : sense === 'down' ? { mark: 6 } : {};
}

/** Whether a bond is a lone pair's to an acceptor, for the atom `id` that has the pair: a dative one, or a plain one to a metal, which is the same drawn otherwise (not an ionic or a hydrogen bond, which takes no pair). */
export function holdsLonePair(doc: Doc, id: number, b: Bond): boolean {
  const isToMetal = isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1));
  return b.display === 'dative' ? b.a1 === id || isToMetal : b.order === 1 && !contactBond(b) && isToMetal && !isMetalAtom(doc.atoms.get(id));
}

/** Whether an atom is a phosphorus, a sulfur or another that keeps a lone pair's place, or a label with one. */
function isPyramidal(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id)!;
  // (a PMe read from a file can be on a drawn carbon)
  return PYRAMIDAL.has(a.z) || !!a.label && !!atomLabelGraph(a, doc.degree(id))?.atoms.some((g) => PYRAMIDAL.has(g.z));
}

/**
 * The hydrogens drawn on a phosphorus or sulfur of `ids` with a wedge, and not among them, where `ids` are taken without the metal on its lone pair too:
 * its hand is read from them, a P–H phosphine's, so they are taken with it (as hydrogensReadBy says for a carbon's).
 */
export function hydrogensHeldBy(doc: Doc, ids: ReadonlySet<number>, leftOut?: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const id of ids) {
    const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !contactBond(b)), far = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
    // (a bond taken out of the selection counts as one to an atom that isn't in it)
    const missing = bonds.filter((b) => !ids.has(far(b)) || !!leftOut?.has(b.id));
    if (missing.length < 2 || !isPyramidal(doc, id) || !bonds.some((b) => isWedge(b.display) && b.a1 === id)) continue;
    const isH = (b: Bond) => { const h = doc.atoms.get(far(b))!; return !h.multi && doc.degree(h.id) === 1 && (h.z === 1 && !h.label || ['H', 'D', 'T'].includes(h.label ?? '')); };
    const hs = missing.filter(isH), rest = missing.filter((b) => !isH(b));
    if (hs.length && rest.length && rest.every((b) => holdsLonePair(doc, id, b))) for (const b of hs) if (!ids.has(far(b))) out.push(far(b));
  }
  return out;
}

/** The atoms that `ids` are taken without, each on the lone pair of a phosphorus or a sulfur of theirs or a contact beside it, and where those they are read by stand. Null for none. `ids`: with hydrogensHeldBy's. */
export function acceptorsOf(doc: Doc, ids: ReadonlySet<number>, leftOut?: ReadonlySet<number>): { outside: Set<number>; held: Map<number, HeldAt>; ids: ReadonlySet<number> } | null {
  const hs = hydrogensHeldBy(doc, ids, leftOut);
  if (hs.length) ids = new Set([...ids, ...hs]);
  const outside = new Set<number>(), held = new Map<number, HeldAt>();
  for (const id of ids) {
    const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !leftOut?.has(b.id)), far = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
    const away = bonds.filter((b) => !ids.has(far(b)) && (holdsLonePair(doc, id, b) || contactBond(b) && !!doc.atoms.get(id)!.label));
    if (!away.length || !isPyramidal(doc, id)) continue;
    // (one at an end of a label between two bonds, M–CH2PMe–R: without its bond the label would be read from its first atom, whichever the other bond is at)
    const ends = labelBridge(doc, doc.atoms.get(id)!) ? endBonds(doc, doc.atoms.get(id)!) : [];
    if (away.some((b) => ends.includes(b))) continue;
    for (const b of away) outside.add(far(b));
    // (the O or N of the ligand that a sulfur has an arrow to, S→O, is a group of it)
    const pairs = bonds.filter((b) => holdsLonePair(doc, id, b) && (!ids.has(far(b)) || isMetalAtom(doc.atoms.get(far(b))))), others = bonds.filter((b) => !contactBond(b) && b !== pairs[0]);
    // (one metal, and three other groups that are taken: no other is read by it (marksWithoutAcceptor in molfile.ts). A label has one of them itself: with two in it, nothing drawn says which is where)
    const a = doc.atoms.get(id)!, to = pairs.length === 1 && !ids.has(far(pairs[0])) ? doc.atoms.get(far(pairs[0]))! : null;
    if (!to || others.some((b) => !ids.has(far(b))) || (others.length !== 3 && !(a.label && others.length === 2))) continue;
    // (a metal on another atom of the label, the O of S(O), says nothing of the P's or S's own lone pair)
    if (a.label && (!PYRAMIDAL.has(atomLabelGraph(a, others.length)?.atoms[0]?.z ?? 0) || !sideBonds(doc, id).includes(pairs[0].id))) continue;
    held.set(id, { x: to.x - a.x, y: to.y - a.y, ...markAt(doc, id, pairs[0]) });
  }
  return outside.size ? { outside, held, ids } : null;
}

/**
 * A copy with each label's text turned the way it is in the drawing, with the bonds there that `out` has not (all but `leftOut`): S(NH) with a metal on its right
 * is shown as (HN)S, whose left bond is the nitrogen's (labelBridge).
 */
export function turnedAsDrawn(doc: Doc, out: Doc, ids: Iterable<number>, leftOut?: ReadonlySet<number>): [number, 'left' | 'right'][] {
  const turn: [number, 'left' | 'right'][] = [];
  for (const id of ids) {
    const a = doc.atoms.get(id), b = a?.label ? out.atoms.get(id) : undefined;
    // (one drawn out in the copy has no text to turn)
    if (!a || !b?.label || !(doc.adj.get(id) ?? []).some((bid) => !out.bonds.has(bid) && !leftOut?.has(bid))) continue;
    const was = shownTurned(doc, a);
    if (was !== shownTurned(out, b)) turn.push([id, was ? 'left' : 'right']);
  }
  return turn;
}

/** An atom's symbol, in a label that of the metal or the atom it is bonded by: the Pt of PtCl2, the B of BH3, the P of PMe. */
export function atomSymbol(a: Atom): string {
  const z = isMetalAtom(a) || !a.label ? metalZ(a) : atomLabelGraph(a, 1)?.atoms[0]?.z ?? a.z;
  return SYMBOLS[z] ?? a.label ?? '';
}

/** Said beside an R or S that counts a metal, in the Analysis and Style panels. */
export const METAL_COUNTED_INFO = 'An R or S at a phosphorus, sulfur or similar atom on a metal is found with the metal as one of its four groups. The free ligand’s is in parentheses: it is often the opposite letter, though the shape is the same. A metal written without its element, M or MLn, can’t be ranked, so the free ligand’s is shown. Settings ▸ Structure Drawing can show the free ligand’s instead.';

/** What the Analysis and Style panels add to an R or S at an atom on a metal: " (Pd counted; free ligand R)", " (free ligand; M not counted)", or '' for any other. */
export function metalCounted(doc: Doc, id: number): string {
  const at = doc.stereo?.countsMetal?.(id), metal = at && doc.atoms.get(at.metal);
  if (metal && !at.counted) return ` (free ligand; ${metal.label?.trim()} not counted)`;
  return metal ? ` (${atomSymbol(metal)} counted${at.free === undefined ? '' : `; free ligand ${at.free ? shownDescriptor(at.free) : 'none'}`})` : '';
}

/** What is said of an R or S at an atom on a metal (or boron), where it is pointed at: `metal`, its symbol; `free`: the free ligand's, null for none, undefined where it isn't known; `counted`: false for a metal whose element isn't given. */
export function metalCountedText(label: string, donor: string, metal: string, free: string | null | undefined, counted = true): string {
  if (!counted) return `${label} at ${donor} is the free ligand’s: ${metal} doesn’t say which metal to count.`;
  const alone = free === undefined ? '' : free === null ? ` The free ligand has no R or S at ${donor}.` : ` The free ligand is ${free}${free === label ? ' too' : ', with the same shape'}.`;
  return `${label} at ${donor} counts ${metal} as one of the four groups.${alone}`;
}

/**
 * The metals not among `ids`, bonded to one of them (an amine's N, an ether's O or a carbon too), that a repeat group of theirs has for an atom, in the brackets
 * or across them, with what else is on such a metal in the brackets: without them the group is one of a chain. Not where the chain ends at the metal, one of its
 * two bonds across the brackets going there: with that one gone the group would be read as branches of one atom.
 */
function metalsAtGroups(doc: Doc, ids: ReadonlySet<number>): number[] {
  const beside = new Set<number>(), far = (b: Bond, id: number) => (b.a1 === id ? b.a2 : b.a1);
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) { const m = far(doc.bonds.get(bid)!, id); if (!ids.has(m) && isMetalAtom(doc.atoms.get(m))) beside.add(m); }
  // (the groups looked for only then: every structure of a drawing is asked this)
  if (!beside.size || ![...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat)) return [];
  const out = new Set<number>();
  for (const g of keptRepeatGroups(doc)) {
    // (a chelate's two bonds to one metal are no two ends of a chain)
    const across = [...new Set(g.crossing.map((c) => far(doc.bonds.get(c.bond)!, c.inner)))], taken = across.filter((id) => ids.has(id)).length;
    // (and one that the brackets have beside its ligand, whose count is the complex's: withoutAcceptors takes them off)
    // (and one across brackets round the ligand alone, but not at an end of a chain's: Me–[OCH2CH2]3–Pd copied without either end is the group, as with a carbon there)
    if (!taken && g.inner.some((id) => ids.has(id))) for (const id of across.length > 1 ? g.inner : [...g.inner, ...across]) if (beside.has(id)) out.add(id);
    if (!taken || (taken === 1 && across.length > 1)) continue;
    const inner = new Set(g.inner), next = [...g.inner, ...across].filter((id) => beside.has(id));
    for (const id of next) out.add(id);
    // (the Cl of an AuCl in the brackets, but nothing that is bonded to the ligand itself)
    for (let id = next.pop(); id !== undefined; id = next.pop()) for (const o of doc.neighbors(id).map((n) => n.id)) {
      if (ids.has(o) || out.has(o) || !inner.has(o) || doc.neighbors(o).some((n) => ids.has(n.id))) continue;
      out.add(o);
      next.push(o);
    }
  }
  return [...out];
}

/** The metals of `outside` that a repeat group's chain ends at, one of its two bonds across the brackets going there. Not one a label's hand is read by, which takes its place as if it were gone. */
function chainEnds(doc: Doc, { outside, held }: { outside: ReadonlySet<number>; held: Held }): number[] {
  const far = (c: { bond: number; inner: number }) => { const b = doc.bonds.get(c.bond)!; return b.a1 === c.inner ? b.a2 : b.a1; };
  return keptRepeatGroups(doc).flatMap((g) => (new Set(g.crossing.map(far)).size < 2 ? [] : g.crossing.filter((c) => outside.has(far(c)) && !(held.has(c.inner) && doc.atoms.get(c.inner)!.label)).map(far)));
}

/**
 * The brackets of `alone`, the drawing `doc` without the metals a ligand is taken without, that the ligand has alone: the metal was one of their group's
 * atoms, or inside them. Not those round the whole complex (its count), nor those round all of the ligand, where only the bond to the metal crossed them,
 * nor those of a chain that ends at the metal (one bond across them is then left, as a branch has).
 */
export function bracketsAlone(doc: Doc, alone: Doc): Set<number> {
  const across = new Map(keptRepeatGroups(doc).map((g) => [g.label.id, g.crossing.length]));
  return new Set(keptRepeatGroups(alone).filter((g) => g.crossing.length > 1 || (g.crossing.length > 0 && g.crossing.length === across.get(g.label.id))).flatMap((g) => [g.label.id, g.other.id]));
}

/**
 * The drawing without the metals that the atoms `ids` are taken without, and where they stood; null where there are none. A ligand is written from this,
 * as a copy of it is, so that a label is read (S(NH) from its S or its N) and a repeat group drawn out as in the ligand alone. `owners`: each structure's
 * chiral flag, as flagOwners has them for the drawing, or `given`. `ids`: the atoms to write, with the hydrogens they are read by (hydrogensHeldBy).
 */
export function withoutAcceptors(doc: Doc, ids: ReadonlySet<number>, given?: ReadonlyMap<number, Shape>): { doc: Doc; ids: number[]; held: Held; owners: Map<number, Shape> } | null {
  const pairs = acceptorsOf(doc, ids), lines = metalsAtGroups(doc, pairs?.ids ?? ids);
  // (the metal at an end of a repeat group's chain stays, for the group to be read, whether an O, an S or a P is there: it isn't written)
  if (pairs) for (const m of chainEnds(doc, pairs)) pairs.outside.delete(m);
  if (!pairs?.outside.size && !pairs?.held.size && !lines.length) return null;
  const found = { ids: pairs?.ids ?? ids, held: pairs?.held ?? new Map<number, HeldAt>(), outside: new Set([...(pairs?.outside ?? []), ...lines]) };
  ids = found.ids;
  const out = new Doc();
  out.loadFrom(doc);
  out.bulk(() => { for (const id of found.outside) out.removeAtom(id); });
  // (the count round a complex is not its ligand's: the brackets whose atoms were taken out of them, but those a ligand has alone)
  const groups = keptRepeatGroups(doc).filter((g) => g.inner.some((id) => found.outside.has(id)) || g.crossing.some((c) => { const b = doc.bonds.get(c.bond)!; return found.outside.has(b.a1) || found.outside.has(b.a2); }));
  if (groups.length) {
    const own = bracketsAlone(doc, out);
    out.bulk(() => { for (const g of groups) for (const s of [g.label.id, g.other.id]) if (!own.has(s)) out.removeShape(s); });
  }
  const turn = turnedAsDrawn(doc, out, ids);
  if (turn.length) out.bulk(() => { for (const [id, just] of turn) out.updateAtom(id, { just }); });
  // (two ligands on one metal are one structure in the drawing, with one flag for both)
  const flags = given ?? flagOwners(doc), owners = new Map<number, Shape>(), seen = new Set<number>();
  if (flags.size) for (const id of ids) {
    if (seen.has(id) || !out.atoms.has(id)) continue;
    const mine = out.fragmentOf(id), flag = flags.get(minOf(doc.fragmentOf(id)));
    for (const k of mine) seen.add(k);
    if (flag) owners.set(minOf(mine), flag);
  }
  return { doc: out, ids: [...ids], held: found.held, owners };
}
