// A chair seen down one of its ring bonds, as its Newman projection shows it: which groups are on the
// front and back carbons, at what angles, and which of them are gauche or anti.

import { cross3, dot3, commonName, norm180, norm360, type V3 } from './newman';
import { isAxial, type ChairRing, type CostRow } from './chair-energy';

/** A ring bond looked down: the places (0 to 5) of its front and back carbons, next to each other. */
export interface RingBond { f: number; b: number }

/** One of the three bonds on the front or back carbon. */
export interface ViewSub {
  /** Degrees clockwise from straight up; axial bonds are upright. */
  angle: number;
  kind: 'ax' | 'eq' | 'ring';
  /** Its place in the ring's groups; none for a hydrogen or the ring itself. */
  group?: number;
  /** For the ring: the place of the carbon it goes to. */
  to?: number;
}

const at6 = (p: number): number => ((p % 6) + 6) % 6;
/** The parallel bond across the ring: the two are seen side by side down either. */
export const across = ({ f, b }: RingBond): RingBond => { const s = b - f === 1 || b - f === -5 ? 1 : -1; return { f: at6(f - 2 * s), b: at6(f - 3 * s) }; };
/** The carbon that joins the two front atoms of a bond and the one across from it, and the one that joins the two back atoms. */
export const joints = (v: RingBond): { front: number; back: number } => { const w = across(v), s = at6(v.b - v.f) === 1 ? 1 : -1; return { front: at6(v.f - s), back: at6(w.b - s) }; };

// The ring from above, its places clockwise and its bonds 1 long: with every angle tetrahedral its
// carbons are 2√2/3 from the middle and 1/6 above or below it, and each axial bond is upright.
const OUT = (2 * Math.SQRT2) / 3;
const carbon = (chair: number, pos: number): V3 => { const t = (-pos * Math.PI) / 3; return [OUT * Math.cos(t), OUT * Math.sin(t), isAxial(chair, pos, true) ? 1 / 6 : -1 / 6]; };
const bondTo = (chair: number, pos: number, up: boolean): V3 => {
  if (isAxial(chair, pos, up)) return [0, 0, up ? 1 : -1];
  const t = (-pos * Math.PI) / 3;
  return [OUT * Math.cos(t), OUT * Math.sin(t), up ? 1 / 3 : -1 / 3];
};

/** What is on the front and back carbons of a bond in chair 0 or 1, seen from the front one's end. */
export function seenDown(r: ChairRing, chair: number, v: RingBond): { front: ViewSub[]; back: ViewSub[] } {
  const p = carbon(chair, v.f), q = carbon(chair, v.b), along: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const lean = along[2], up: V3 = [-lean * along[0], -lean * along[1], 1 - lean * along[2]], right = cross3(along, up);
  const angle = (d: V3) => Math.round(norm360((Math.atan2(dot3(d, right), dot3(d, up)) * 180) / Math.PI)) % 360;
  const on = (pos: number, other: number): ViewSub[] => {
    const next = at6(2 * pos - other), c = carbon(chair, pos), n = carbon(chair, next);
    const subs = [true, false].map((face): ViewSub => {
      const group = r.groups.findIndex((g) => g.pos === pos && g.up === face);
      return { angle: angle(bondTo(chair, pos, face)), kind: isAxial(chair, pos, face) ? 'ax' : 'eq', ...(group >= 0 ? { group } : {}) };
    });
    return [...subs, { angle: angle([n[0] - c[0], n[1] - c[1], n[2] - c[2]]), kind: 'ring', to: next }];
  };
  return { front: on(v.f, v.b), back: on(v.b, v.f) };
}

/** Two things on the front and back carbons, and whether they are gauche or anti. */
export interface SeenPair { front: ViewSub; back: ViewSub; name: 'gauche' | 'anti' }
/** The pairs a chemist reads off the projection: group with group first, then each group with the ring carbon on the other end. Hydrogens are left out. */
export function pairsDown(r: ChairRing, chair: number, v: RingBond): SeenPair[] {
  const { front, back } = seenDown(r, chair, v), out: SeenPair[] = [];
  for (const f of front) for (const b of back) {
    if ((f.group === undefined && f.kind !== 'ring') || (b.group === undefined && b.kind !== 'ring') || (f.kind === 'ring' && b.kind === 'ring')) continue;
    const name = commonName(norm180(b.angle - f.angle));
    if (name === 'gauche' || name === 'anti') out.push({ front: f, back: b, name });
  }
  const own = (p: SeenPair) => (p.front.kind !== 'ring' && p.back.kind !== 'ring' ? 0 : 1);
  return out.sort((p, q) => own(p) - own(q));
}

/** Where to look to see what a cost is for: the bond two neighbors share; one beside an axial group; for two axial groups, the two parallel bonds they are on. `again` for the other bond that shows it. */
export function viewOf(r: ChairRing, row: CostRow, again = false): RingBond & { whole: boolean } {
  const g = r.groups[row.of[0]], h = row.of.length > 1 ? r.groups[row.of[1]] : undefined;
  if (row.kind === 'gauche') return { f: g.pos, b: h!.pos, whole: false };
  if (row.kind === 'diaxial') return { f: g.pos, b: at6(h!.pos - g.pos) === 2 ? at6(g.pos - 1) : at6(g.pos + 1), whole: true };
  // (toward the neighbor with nothing on it first, where the group and the ring stand alone, then the one with the higher number)
  const bare = (p: number) => (r.groups.some((x) => x.pos === p) ? 1 : 0);
  const next = [at6(g.pos + 1), at6(g.pos - 1)].sort((p, q) => bare(p) - bare(q) || r.loc[q] - r.loc[p]);
  return { f: g.pos, b: next[again ? 1 : 0], whole: false };
}

/** The bond to start with: one whose two carbons both have a group, else one beside a group, else C1 to C2. */
export function firstBond(r: ChairRing): RingBond {
  const on = (pos: number) => r.groups.some((g) => g.pos === pos);
  const byLoc = [1, 2, 3, 4, 5, 6].map((n) => r.loc.indexOf(n));
  const all = byLoc.map((f, i): RingBond => ({ f, b: byLoc[(i + 1) % 6] }));
  return all.find((v) => on(v.f) && on(v.b)) ?? all.find((v) => on(v.f)) ?? all[0];
}
