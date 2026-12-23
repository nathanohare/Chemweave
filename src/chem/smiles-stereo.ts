// The @, @@, / and \ marks of a group read from SMILES (MiniAtom.chiral and dbl), written again for
// the order its atoms are written in: for Expand Label's SMILES (miniSmiles) and a contracted group's
// or an abbreviation's own (graphSmiles).

import type { MiniGraph, StereoRef } from './labels';

/**
 * A centre's @ or @@ for the order its neighbours are written in here: the atom before it (or, for
 * the first atom, `isRoot`, the bond the label joins by), its hydrogen, its ring-closure digits
 * (`ringTo`), then the atoms after it (`kids`) (OpenSMILES 3.9), compared with the order the group's
 * own SMILES had; an even permutation keeps the mark, an odd one turns it. None when the neighbours
 * aren't the same ones.
 */
export function chiralMark(g: MiniGraph, i: number, hs: number, parent: number, ringTo: number[], kids: number[], isRoot: boolean): string {
  const ch = g.atoms[i].chiral;
  if (!ch || hs > 1) return '';
  const refOf = (j: number): StereoRef => {
    const sid = g.atoms[j].sid;
    return sid !== undefined && ch.ref.includes(sid) ? sid : 'ext';
  };
  const written: StereoRef[] = [];
  if (parent >= 0) written.push(refOf(parent));
  if (hs === 1) written.push('H');
  for (const to of ringTo) written.push(refOf(to));
  for (const to of kids) written.push(refOf(to));
  if (isRoot && parent < 0 && ch.ref.includes('ext') && !written.includes('ext')) written.unshift('ext');
  if (written.length !== ch.ref.length || new Set(written).size !== written.length || !written.every((r) => ch.ref.includes(r))) return '';
  let odd = false;
  const p = written.map((r) => ch.ref.indexOf(r));
  for (let a = 0; a < p.length; a++) for (let b = a + 1; b < p.length; b++) if (p[a] > p[b]) odd = !odd;
  return odd ? (ch.at === '@' ? '@@' : '@') : ch.at;
}

/**
 * The / and \\ marks that give each double bond of a group read from SMILES its E or Z
 * (MiniAtom.dbl) when written from the atoms' parents here: `marks` by "parent-child" bond, and
 * `lead`, a mark on the bond the label joins by, written before the first atom. A double bond whose
 * marks would clash with another's, or whose neighbours aren't there, is written without.
 */
export function doubleBondMarks(g: MiniGraph, nbrs: { to: number; order: number }[][], parent: number[], root: number): { marks: Map<string, string>; lead: string } {
  const marks = new Map<string, string>();
  let lead = '';
  // the side (+1 above, −1 below) a marked bond gives neighbour n of atom a ('ext': the joining bond
  // of the first atom), and the mark that gives it: written from a to n it is the side, from n to a
  // the other (OpenSMILES 3.9.4)
  const sideOf = (a: number, n: number | 'ext'): number => {
    const m = n === 'ext' ? (a === root ? lead : '') : marks.get(`${a}-${n}`) ?? marks.get(`${n}-${a}`) ?? '';
    if (!m) return 0;
    const s = m === '/' ? 1 : -1;
    return n !== 'ext' && parent[n] === a ? s : -s;
  };
  const setSide = (a: number, n: number | 'ext', side: number) => {
    if (n === 'ext') { lead = side > 0 ? '\\' : '/'; return; }
    const written = parent[n] === a ? side : -side;
    marks.set(parent[n] === a ? `${a}-${n}` : `${n}-${a}`, written > 0 ? '/' : '\\');
  };
  // each end's neighbours that a mark can go on: single bonds written parent to child (not ring
  // closures, and not a bond between two aromatic atoms), or the first atom's joining bond; an aryl
  // on a double bond's end takes one (the phenyl of a styryl, /C=C\\c1ccccc1)
  const ends = (at: number, other: number): (number | 'ext')[] => {
    const out: (number | 'ext')[] = nbrs[at].filter((x) => x.to !== other && x.order === 1 && !(g.atoms[at].aromatic && g.atoms[x.to].aromatic) && (parent[x.to] === at || parent[at] === x.to)).map((x) => x.to);
    if (at === root && parent[at] < 0) out.push('ext');
    return out;
  };
  // the double bonds with their two ends (a, b) and the neighbours (x of a, y of b) their E/Z names
  const todo: { a: number; b: number; x: number | 'ext'; y: number | 'ext'; same: boolean; ea: (number | 'ext')[]; eb: (number | 'ext')[] }[] = [];
  for (let a = 0; a < g.atoms.length; a++) {
    for (const d of g.atoms[a].dbl ?? []) {
      const b = nbrs[a].find((x) => x.order === 2 && g.atoms[x.to].sid === d.to)?.to;
      if (b === undefined) continue;
      // (the bond the group joins by: its one neighbour from outside the group's SMILES, or for the first atom the bond the label joins by)
      const find = (at: number, r: StereoRef): number | 'ext' | null => {
        if (r === 'H') return null;
        if (r !== 'ext') return nbrs[at].find((x) => g.atoms[x.to].sid === r)?.to ?? null;
        // (a group joined to an atom of the label names that atom (joinStereoRefs): 'ext' is only the
        // bond the label joins by, before its first atom; written from another atom, that bond isn't
        // there, and the E/Z is not written rather than put on another neighbour)
        return at === root && parent[at] < 0 ? 'ext' : null;
      };
      const x = find(a, d.mine), y = find(b, d.theirs);
      if (x === null || y === null) continue;
      const ea = ends(a, b), eb = ends(b, a);
      if (!ea.length || !eb.length) continue;
      todo.push({ a, b, x, y, same: d.same, ea, eb });
    }
  }
  // the side of neighbour ref of atom at, from a mark already on one of at's bonds (a conjugated
  // diene's middle bond); a neighbour other than ref is on ref's other side
  const sideAt = (at: number, list: (number | 'ext')[], ref: number | 'ext'): number => {
    for (const n of list) { const s = sideOf(at, n); if (s) return n === ref ? s : -s; }
    return 0;
  };
  const put = (at: number, list: (number | 'ext')[], ref: number | 'ext', side: number) => {
    const n = list.includes(ref) ? ref : list[0];
    setSide(at, n, n === ref ? side : -side);
  };
  // (each next a double bond with an end already marked, when there is one: a conjugated triene's
  // middle bond right after one outer bond and before the other, so no two ends are chosen apart)
  const left = [...todo];
  while (left.length) {
    const i = Math.max(0, left.findIndex((u) => sideAt(u.a, u.ea, u.x) || sideAt(u.b, u.eb, u.y)));
    const t = left.splice(i, 1)[0];
    const sx = sideAt(t.a, t.ea, t.x), sy = sideAt(t.b, t.eb, t.y);
    // (an end already marked by another double bond, in a conjugated system, gives the other end its side)
    if (sx && !sy) put(t.b, t.eb, t.y, t.same ? sx : -sx);
    else if (!sx && sy) put(t.a, t.ea, t.x, t.same ? sy : -sy);
    else if (!sx && !sy) { put(t.a, t.ea, t.x, 1); put(t.b, t.eb, t.y, t.same ? 1 : -1); }
  }
  // Every double bond read back from the marks as written: one that comes out other than its E or Z
  // (marks that clash round a ring or a cross-conjugated system, or two marks on one atom's bonds on
  // the same side) means none are written: the engine then lays the group out as it would with no
  // marks, and the drawing's geometry gives each double bond its E or Z, as before marks were kept
  const sides = (at: number, list: (number | 'ext')[]): Map<number | 'ext', number> => {
    const m = new Map<number | 'ext', number>();
    for (const n of list) { const s = sideOf(at, n); if (s) m.set(n, s); }
    return m;
  };
  const sideFrom = (m: Map<number | 'ext', number>, ref: number | 'ext'): number | null => {
    if (!m.size) return 0;
    const vals = [...m.values()];
    if (vals.length > 1 && new Set(vals).size < vals.length) return null;
    const [n, s] = [...m.entries()][0];
    return n === ref ? s : m.has(ref) ? m.get(ref)! : -s;
  };
  for (const t of todo) {
    const sx = sideFrom(sides(t.a, t.ea), t.x), sy = sideFrom(sides(t.b, t.eb), t.y);
    if (sx === null || sy === null || !sx || !sy || (t.same ? sx !== sy : sx !== -sy)) return { marks: new Map(), lead: '' };
  }
  // nor may a double bond with no E/Z of its own (the CH=CH of XvaCH=CHXva) be given one by the marks
  // its neighbours' double bonds put on both its ends: then none are written either (one in a ring of
  // up to seven atoms is cis whatever its marks say, IUPAC 2013 P-93.5.1.4.1, so it takes none away)
  const done = new Set(todo.map((t) => `${Math.min(t.a, t.b)}-${Math.max(t.a, t.b)}`));
  for (const e of g.bonds) {
    if (e.order !== 2 || g.atoms[e.a].aromatic || g.atoms[e.b].aromatic || done.has(`${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`)) continue;
    if (sides(e.a, ends(e.a, e.b)).size && sides(e.b, ends(e.b, e.a)).size && !inSmallRing(nbrs, e.a, e.b)) return { marks: new Map(), lead: '' };
  }
  return { marks, lead };
}

/** Is the bond between atoms a and b in a ring of up to seven atoms? */
function inSmallRing(nbrs: { to: number }[][], a: number, b: number): boolean {
  let edge = [a];
  const seen = new Set([a]);
  // (each step one bond further from a, never along the bond itself: b reached in six is a ring of seven)
  for (let step = 1; step <= 6; step++) {
    const next: number[] = [];
    for (const i of edge) for (const { to } of nbrs[i]) {
      if (seen.has(to) || (i === a && to === b)) continue;
      if (to === b) return true;
      seen.add(to);
      next.push(to);
    }
    edge = next;
  }
  return false;
}
