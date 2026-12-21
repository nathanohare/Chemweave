// Keeping a chiral axis (a biaryl's such as BINOL's, an allene's) as drawn when a command moves or
// mirrors atoms. A wedge beside such an axis says which way round it is only together with the side
// its other end's groups are drawn on (axial.ts), so mirroring one ring in the page, with the wedge
// left as it is, draws the other atropisomer (IUPAC 2013 recommendations, P-93.5.1).

import type { Vec } from '../geom';
import { ELEMENT_WITH_H, isWedge, outsideValence, type Bond, type BondDisplay, type Doc } from '../model';
import { axisSenses, finish, type AxisRanks, type MAtom, type MBond } from './axial';
import { SYMBOLS } from './elements';
import { stereoAnchor, stereoSense, turnedDisplay } from './stereo';

/** An axis as drawn: the atoms at its ends, which way round it is (to compare with another drawing of the same atoms), and the bonds that show it. */
export interface DrawnAxis { ends: [number, number]; turn: 1 | -1; /** Each end's two groups rank differently: the axis is chiral. */ ranked: boolean; shownBy: number[] }

/**
 * The groups' ranks of the structures looked at last, by their atoms and bonds. Ranking is the costly
 * part and doesn't change while atoms only move or wedges turn over, and a turn in 3-D asks
 * several times for every frame.
 */
const ranksOf = new Map<string, AxisRanks>();
const RANKS_KEPT = 8;
function ranksFor(atoms: readonly MAtom[], bonds: readonly MBond[]): AxisRanks {
  const key = `${atoms.map((a) => `${a.z},${a.charge},${a.iso}`).join(' ')}|${bonds.map((b) => `${Math.min(b.a, b.b)},${Math.max(b.a, b.b)},${b.order}`).join(' ')}`;
  const ranks: AxisRanks = ranksOf.get(key) ?? new Map();
  ranksOf.delete(key);
  ranksOf.set(key, ranks);
  if (ranksOf.size > RANKS_KEPT) ranksOf.delete(ranksOf.keys().next().value!);
  return ranks;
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
  const mAtoms: MAtom[] = ids.map((id) => {
    const a = doc.atoms.get(id)!;
    const p = at?.(id) ?? a;
    // (a label that is not one element with its hydrogens stands for a group: no axis ends at it)
    const z = a.multi || (a.label && ELEMENT_WITH_H.exec(a.label.trim())?.[1] !== SYMBOLS[a.z]) ? 0 : a.z;
    // (y up, as in a molfile)
    return { z, x: p.x, y: -p.y, charge: a.charge ?? 0, iso: a.isotope ?? 0, h: 0 };
  });
  const mBonds: MBond[] = own.map((b) => {
    const s = stereoSense(b), from = stereoAnchor(doc, b);
    const [a, z] = from === b.a2 ? [b.a2, b.a1] : [b.a1, b.a2];
    return { a: index.get(a)!, b: index.get(z)!, order: b.order === 1.5 ? 4 : b.order, stereo: s === 'up' ? 1 : s === 'down' ? 6 : 0 };
  });
  const ranks = ranksFor(mAtoms, mBonds);
  const m = finish(mAtoms, mBonds);
  if (!m) return [];
  return axisSenses(m, inSpace ? ids.map((id) => (at?.(id) ?? doc.atoms.get(id)!).depth ?? 0) : undefined, ranks)
    .filter((x) => x.ranked || x.shownBy.some((i) => isWedge(own[i].display)))
    .map((x) => ({ ends: [ids[x.ends[0]], ids[x.ends[1]]], turn: x.turn, ranked: x.ranked, shownBy: x.shownBy.map((i) => own[i].id) }));
}

const axisKey = (x: DrawnAxis) => `${x.ends[0]}-${x.ends[1]}`;

/**
 * The wedges to turn over so that each axis drawn before (`was`) is still the same one with the atoms
 * at `at` and the bonds looking as `display` says (the drawing's own where it says nothing). Null
 * when turning wedges can't do it: one wedge shows two chiral axes and only one of them came out
 * reversed. (An axis whose groups rank the same gives way to a chiral one beside it.)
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
  const chiral = off.filter((x) => x.ranked);
  for (const some of [off, chiral]) {
    const looks = new Map(display);
    const turned = new Set(some.flatMap((x) => x.shownBy));
    for (const id of turned) looks.set(id, turnedDisplay(looks.get(id) ?? doc.bonds.get(id)!.display));
    if (!wrong(looks).some((x) => x.ranked || some === off)) return [...turned].map((id) => [id, looks.get(id)!]);
  }
  return null;
}

/** Whether some chiral axis is the other way round in `now` than in `was` (one in only one of them says nothing). */
export function axesDiffer(was: readonly DrawnAxis[], now: readonly DrawnAxis[]): boolean {
  const turns = new Map(was.filter((x) => x.ranked).map((x) => [axisKey(x), x.turn]));
  return now.some((x) => { const t = turns.get(axisKey(x)); return t !== undefined && t !== x.turn; });
}
