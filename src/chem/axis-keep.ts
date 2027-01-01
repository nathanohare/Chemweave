// Keeping a chiral axis (a biaryl's such as BINOL's, an allene's) as drawn when a command moves or
// mirrors atoms. A wedge beside such an axis says which way round it is only together with the side
// its other end's groups are drawn on (axial.ts), so mirroring one ring in the page, with the wedge
// left as it is, draws the other atropisomer (IUPAC 2013 recommendations, P-93.5.1).

import { spaceOf } from './atom-place';
import type { Vec } from '../geom';
import { ELEMENT_WITH_H, isWedge, outsideValence, type Atom, type Bond, type BondDisplay, type Doc } from '../model';
import { aromaticAsSingle } from './aromatic';
import { axisSenses, finish, type AxisRanks, type MAtom, type MBond } from './axial';
import { SYMBOLS, valenceOfBonds } from './elements';
import { atomLabelGraph, type MiniGraph } from './labels';
import { stereoAnchor, stereoSense, turnedDisplay } from './stereo';

/** An axis as drawn: the atoms at its ends, which way round it is (to compare with another drawing of the same atoms), and the bonds that show it. */
export interface DrawnAxis { ends: [number, number]; turn: 1 | -1; /** Each end's two groups rank differently: the axis is chiral. */ ranked: boolean; shownBy: number[]; /** How each of those bonds looks. */ looks: BondDisplay[] }

/**
 * The groups' ranks of the structures looked at last, by their atoms and bonds. Ranking is the costly
 * part and doesn't change while atoms only move or wedges turn over, and a turn in 3-D asks
 * several times for every frame.
 */
const ranksOf = new Map<string, AxisRanks>();
const RANKS_KEPT = 8;
export function ranksFor(atoms: readonly MAtom[], bonds: readonly MBond[]): AxisRanks {
  const key = `${atoms.map((a) => `${a.z},${a.charge},${a.iso}`).join(' ')}|${bonds.map((b) => `${Math.min(b.a, b.b)},${Math.max(b.a, b.b)},${b.order}`).join(' ')}`;
  const ranks: AxisRanks = ranksOf.get(key) ?? new Map();
  ranksOf.delete(key);
  ranksOf.set(key, ranks);
  if (ranksOf.size > RANKS_KEPT) ranksOf.delete(ranksOf.keys().next().value!);
  return ranks;
}

/** The group an abbreviation stands for (OMe, CO2Et), its first atom the one drawn; null for an atom, a generic label (R1) or one that can't be read. */
function groupOf(doc: Doc, a: Atom): MiniGraph | null {
  const bonds = (doc.adj.get(a.id) ?? []).map((b) => doc.bonds.get(b)!).filter((b) => !outsideValence(b));
  const g = atomLabelGraph(a, valenceOfBonds(bonds.map((b) => b.order)));
  return g?.atoms.length && !g.atoms.some((x) => x.dummy) ? g : null;
}

/**
 * The axes some atoms show with a wedge or hash. `at` and `display` give other places for the atoms
 * and other looks for the bonds than the drawing's, to see what the drawing would show with those.
 * `inSpace`: which way round each axis is by its atoms' depths (a structure turned in 3-D), whatever
 * its wedges say. An axis whose groups rank the same is left out when only a plain bold or hashed bond
 * shows it: that is an accent (biphenyl's front edge), not a configuration.
 */
export function drawnAxes(doc: Doc, atoms: Iterable<number>, at?: (id: number) => Vec & { depth?: number }, display?: ReadonlyMap<number, BondDisplay>, inSpace = false): DrawnAxis[] {
  const ids = [...new Set(atoms)].filter((id) => doc.atoms.has(id));
  const index = new Map(ids.map((id, i) => [id, i]));
  const own: Bond[] = [];
  let shown = false;
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 !== id || !index.has(b.a2) || outsideValence(b)) continue;
    const look = display?.get(bid);
    const d = look && look !== b.display ? { ...b, display: look } : b;
    own.push(d);
    const s = stereoSense(d);
    shown ||= s === 'up' || s === 'down';
  }
  if (!shown) return [];
  // (a label that is not one element with its hydrogens stands for a group: no axis ends at it, and it
  // ranks by the group's atoms, as in the molfile the Ra or Sa label is read from; one that can't be
  // read (R1, R2) by its text, which tells it from another)
  const skip = new Set<number>();
  const inner: { of: number; g: MiniGraph }[] = [];
  const unread = new Map<string, number>();
  const mAtoms: MAtom[] = ids.map((id, i) => {
    const a = doc.atoms.get(id)!;
    const p = at?.(id) ?? a;
    let z = a.multi ? 0 : a.z, iso = a.isotope ?? 0, charge = a.charge ?? 0;
    const text = a.multi ? undefined : a.label?.trim();
    if (text && (a.group || ELEMENT_WITH_H.exec(text)?.[1] !== SYMBOLS[a.z])) {
      skip.add(i);
      const g = groupOf(doc, a);
      if (g) {
        if (g.atoms.length > 1) inner.push({ of: i, g });
        z = g.atoms[0].z; iso ||= g.atoms[0].iso ?? 0; charge += g.atoms[0].charge;
      } else {
        z = 0;
        if (!unread.has(text)) unread.set(text, unread.size + 1);
        iso = unread.get(text)!;
      }
    }
    // (y up, as in a molfile)
    return { z, x: p.x, y: -p.y, charge, iso, h: 0 };
  });
  // (a 1½ bond that can only be single, one between two rings, is read as single, as the molfile writes it)
  const single = aromaticAsSingle(doc, own.filter((b) => b.order === 1.5).map((b) => b.id));
  const mBonds: MBond[] = own.map((b) => {
    const s = stereoSense(b), from = stereoAnchor(doc, b);
    const [a, z] = from === b.a2 ? [b.a2, b.a1] : [b.a1, b.a2];
    return { a: index.get(a)!, b: index.get(z)!, order: b.order !== 1.5 ? b.order : single.has(b.id) ? 1 : 4, stereo: s === 'up' ? 1 : s === 'down' ? 6 : 0 };
  });
  for (const { of, g } of inner) {
    const base = mAtoms.length - 1, n = (k: number) => (k ? base + k : of);
    for (const x of g.atoms.slice(1)) { skip.add(mAtoms.length); mAtoms.push({ z: x.z, x: mAtoms[of].x, y: mAtoms[of].y, charge: x.charge, iso: x.iso ?? 0, h: 0 }); }
    // (order 9: a coordination bond)
    for (const b of g.bonds) if (b.order !== 9) mBonds.push({ a: n(b.a), b: n(b.b), order: b.order === 1.5 ? 4 : b.order, stereo: 0 });
  }
  const ranks = ranksFor(mAtoms, mBonds);
  const m = finish(mAtoms, mBonds);
  if (!m) return [];
  return axisSenses(m, inSpace ? ids.map((id) => (at?.(id) ?? doc.atoms.get(id)!).depth ?? 0) : undefined, ranks, skip)
    .filter((x) => x.ranked || x.shownBy.some((i) => isWedge(own[i].display)))
    .map((x) => ({ ends: [ids[x.ends[0]], ids[x.ends[1]]], turn: x.turn, ranked: x.ranked, shownBy: x.shownBy.map((i) => own[i].id), looks: x.shownBy.map((i) => own[i].display) }));
}

/** How many wedges are tried on their own (axisTurns). */
const MAX_SINGLE = 8;
const axisKey = (x: DrawnAxis) => `${x.ends[0]}-${x.ends[1]}`;

/**
 * The wedges to turn over so that each axis drawn before (`was`) is still the same one with the atoms
 * at `at` and the bonds looking as `display` says (the drawing's own where it says nothing). Null
 * when turning wedges can't do it: one wedge shows two chiral axes and only one of them came out
 * reversed. (An axis whose groups rank the same gives way to a chiral one beside it.) An axis with a
 * wedge at each end, of which one end was mirrored, has only that end's turned over.
 */
export function axisTurns(doc: Doc, atoms: Iterable<number>, was: readonly DrawnAxis[], at?: (id: number) => Vec, display: ReadonlyMap<number, BondDisplay> = new Map()): [number, BondDisplay][] | null {
  if (!was.length) return [];
  const ids = [...atoms];
  const wrong = (looks: ReadonlyMap<number, BondDisplay>) => {
    const now = new Map(drawnAxes(doc, ids, at, looks).map((x) => [axisKey(x), x.turn]));
    return was.filter((x) => now.get(axisKey(x)) !== x.turn);
  };
  const off = wrong(display);
  if (!off.length) return [];
  const drawn = new Map(was.flatMap((x) => x.shownBy.map((id, i): [number, BondDisplay] => [id, x.looks[i]])));
  // (a wedge turned over once already goes back to what it was: a hollow one is hollow again)
  const over = (id: number): BondDisplay => { const d = display.get(id) ?? doc.bonds.get(id)!.display, first = drawn.get(id)!; return turnedDisplay(first) === d ? first : turnedDisplay(d); };
  const wedges = (of: DrawnAxis[]) => [...new Set(of.flatMap((x) => x.shownBy))];
  const chiral = off.filter((x) => x.ranked);
  const ways: [number[], boolean][] = [[wedges(off), true], [wedges(chiral), false], ...wedges(chiral).slice(0, MAX_SINGLE).map((id): [number[], boolean] => [[id], false])];
  for (const [turned, all] of ways) {
    const looks = new Map(display);
    for (const id of turned) looks.set(id, over(id));
    if (!wrong(looks).some((x) => x.ranked || all)) return turned.map((id) => [id, looks.get(id)!]);
  }
  return null;
}

/** Whether some chiral axis is the other way round in `now` than in `was` (one in only one of them says nothing). */
export function axesDiffer(was: readonly DrawnAxis[], now: readonly DrawnAxis[]): boolean {
  const turns = new Map(was.filter((x) => x.ranked).map((x) => [axisKey(x), x.turn]));
  return now.some((x) => { const t = turns.get(axisKey(x)); return t !== undefined && t !== x.turn; });
}

/** Whether each chiral axis drawn with the atoms at `pos` and the bonds looking as `display` says is the same one by the atoms' depths. */
export function axisInDepth(doc: Doc, atoms: Iterable<number>, pos: ReadonlyMap<number, Vec>, display: ReadonlyMap<number, BondDisplay>): boolean {
  const ids = [...atoms];
  const at = (id: number) => { const a = doc.atoms.get(id)!, s = spaceOf(a), p = pos.get(id) ?? { x: s[0], y: s[1] }; return { x: p.x, y: p.y, depth: a.depth }; };
  const deep = new Map(drawnAxes(doc, ids, at, display, true).map((x) => [axisKey(x), x.turn]));
  return drawnAxes(doc, ids, at, display).every((x) => !x.ranked || deep.get(axisKey(x)) === x.turn);
}
