// The chiral axes of a molecule read from its 3-D coordinates, drawn with a wedge in its flat
// molfile. The chemistry engine writes wedges for stereocentres only, so BINOL opened from a 3-D
// molfile came out with nothing to say whether it is Ra or Sa.

import { axesInSpace, axisSenses, readMol, type Mol } from './axial';

/**
 * The flat molfile `flat` (as the engine lays it out) with a wedge or hash for each chiral axis that
 * `solid`, the same atoms and bonds in the same order with 3-D coordinates, holds: an allene's, and a
 * biaryl's (or N-aryl lactam's) whose rings can't turn past each other. `shown`: how many axes it wedged.
 * Null when one can't be drawn so that it reads right.
 */
export function withAxes(solid: string, flat: string): { molblock: string; shown: number } | null {
  const space = readMol(solid);
  const all = space ? axesInSpace(space) : [];
  const axes = all.filter((x) => x.held && x.turn);
  if (!axes.length) return { molblock: flat, shown: 0 };
  const m = readMol(flat);
  const table = bondLines(flat);
  if (!m || m.atoms.length !== space!.atoms.length || table?.at.length !== m.bonds.length) return null;
  const ends = (x: { ends: [number, number] }) => [...x.ends].sort((p, q) => p - q).join('-');
  // (every axis the geometry gives, one that turns freely too: a wedge beside it may show it as well. One
  // whose rings lie in one plane, turn 0, must not be shown: the wedge would make its Ra or Sa up)
  const want = new Map(all.map((x) => [ends(x), x.turn]));
  const ranks = new Map<string, number>();
  const changed = new Set<number>();
  const drawn = () => new Map(axisSenses(m, undefined, ranks).filter((x) => x.ranked).map((x) => [ends(x), x.turn]));
  const before = drawn();
  // (`alone`: showing no axis the geometry says nothing of either, as an ester's beside the ring)
  const reads = (due: string[], alone = false) => {
    const now = drawn();
    return due.every((k) => now.has(k)) && [...now].every(([k, t]) => (want.has(k) ? want.get(k) === t : !alone || before.has(k)));
  };
  const done: string[] = [];
  for (const x of axes) {
    const due = [...done, ends(x)];
    const wedge = (alone: boolean) => candidates(m, x.ends, table.orders).some(([i, from]) => {
      const b = m.bonds[i], was = { ...b };
      if (b.a !== from) [b.a, b.b] = [b.b, b.a];
      for (b.stereo of [1, 6]) if (reads(due, alone)) { changed.add(i); return true; }
      Object.assign(b, was);
      return false;
    });
    if (!reads(due) && !wedge(true) && !wedge(false)) return null;
    done.push(ends(x));
  }
  const lines = flat.split('\n');
  for (const i of changed) lines[table.at[i]] = table.write(lines[table.at[i]], m.bonds[i].a + 1, m.bonds[i].b + 1, m.bonds[i].stereo === 1);
  return { molblock: lines.join('\n'), shown: axes.length };
}

/**
 * The bonds that can show an axis, each with its narrow end, best first: a ring atom beside the axis to
 * its own group (BINOL's C–O), a ring bond of it, then the axis end's own bonds (an allene's).
 */
function candidates(m: Mol, ends: [number, number], orders: number[]): [bond: number, from: number][] {
  const free = (i: number) => orders[i] === 1 && !m.bonds[i].stereo;
  const beside = ends.flatMap((e) => m.nbrs[e].filter((n) => !ends.includes(n.to) && m.nbrs[n.to].length > 1).flatMap((n) => m.nbrs[n.to].filter((o) => o.to !== e && free(o.bond)).map((o) => ({ o, from: n.to }))));
  const own = ends.flatMap((e) => m.nbrs[e].filter((n) => !ends.includes(n.to) && free(n.bond)).map((n): [number, number] => [n.bond, e]));
  // (a bond in an aromatic ring is read as order 4)
  return [...beside.filter(({ o }) => o.order === 1), ...beside.filter(({ o }) => o.order !== 1)].map(({ o, from }): [number, number] => [o.bond, from]).concat(own);
}

/** The bond lines of a molfile the engine wrote (V2000 or V3000): where each is, its order as written, and how one is written with a wedge or hash from `a` to `b`. */
function bondLines(molblock: string): { at: number[]; orders: number[]; write(line: string, a: number, b: number, up: boolean): string } | null {
  const lines = molblock.split('\n');
  const at: number[] = [], orders: number[] = [];
  if (/V3000/.test(lines[3] ?? '')) {
    const from = lines.findIndex((l) => /^M {2}V30 BEGIN BOND/.test(l)), to = lines.findIndex((l) => /^M {2}V30 END BOND/.test(l));
    for (let k = from + 1; from >= 0 && k < to; k++) { at.push(k); orders.push(Number(lines[k].trim().split(/\s+/)[3])); }
    return { at, orders, write: (l, a, b, up) => { const w = l.trim().split(/\s+/); return `M  V30 ${w[2]} ${w[3]} ${a} ${b} CFG=${up ? 1 : 3}`; } };
  }
  const n = parseInt(lines[3]?.slice(0, 3), 10), k = parseInt(lines[3]?.slice(3, 6), 10);
  if (!(n >= 0) || !(k >= 0)) return null;
  for (let i = 4 + n; i < 4 + n + k; i++) { at.push(i); orders.push(parseInt(lines[i]?.slice(6, 9), 10)); }
  const f = (v: number) => String(v).padStart(3);
  return { at, orders, write: (l, a, b, up) => f(a) + f(b) + l.slice(6, 9) + f(up ? 1 : 6) + l.slice(12) };
}
