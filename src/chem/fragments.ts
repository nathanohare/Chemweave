// Mass fragmentation: a dashed line drawn across bonds breaks them, and each piece gets a
// caption with its formula and exact mass, as on a mass spectrum's fragmentation scheme.
// The masses come from the chemistry engine (massFragments in props.ts); this file works out
// which bonds the line crosses and where the captions go.

import type { Doc, TextRun } from '../model';
import { toMolfile, type MolExport } from './molfile';
import { buildVariant, genericSites, type GenericPick } from './markush';
import type { Vec, Rect } from '../geom';

/** Whether segments ab and cd cross (touching at an end doesn't count). */
function crosses(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const cross = (o: Vec, p: Vec, q: Vec) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** The bonds a line from p to q crosses (dative bonds, which hold two whole molecules together, left out). */
export function crossedBonds(doc: Doc, p: Vec, q: Vec): number[] {
  const out: number[] = [];
  for (const b of doc.bonds.values()) {
    if (b.display === 'dative') continue;
    const a1 = doc.atoms.get(b.a1), a2 = doc.atoms.get(b.a2);
    if (a1 && a2 && crosses(p, q, a1, a2)) out.push(b.id);
  }
  return out;
}

/** A line across one bond, through its middle and square to it, for clicking a bond with the tool. */
export function lineAcross(doc: Doc, bondId: number): { p: Vec; q: Vec } | null {
  const b = doc.bonds.get(bondId);
  const a1 = b && doc.atoms.get(b.a1), a2 = b && doc.atoms.get(b.a2);
  if (!a1 || !a2) return null;
  const m = { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 };
  const len = Math.hypot(a2.x - a1.x, a2.y - a1.y) || 1;
  const n = { x: -(a2.y - a1.y) / len, y: (a2.x - a1.x) / len };
  const h = doc.style.bondLength * 0.6;
  // drawn top to bottom (or left to right) so captions land the same way each time
  const p = { x: m.x - n.x * h, y: m.y - n.y * h }, q = { x: m.x + n.x * h, y: m.y + n.y * h };
  return p.y < q.y || (p.y === q.y && p.x < q.x) ? { p, q } : { p: q, q: p };
}

/** A piece's caption text: its formula, then its exact mass if known. */
export function fragmentRuns(formula: string, exact: number | null): TextRun[] {
  return [{ text: formula, formula: true }, { text: `\n${exact === null ? 'Mass unavailable' : exact.toFixed(4)}` }];
}

/**
 * Where each piece's caption goes: beyond the end of the line, on the piece's side of it, so the
 * two captions sit either side of the line like ChemDraw's, moved out along the line until they
 * clear the structure (`box`). `centres` are the pieces' middles and `widths` how wide each
 * caption is. Returns each caption's left baseline point.
 */
export function captionPlaces(p: Vec, q: Vec, centres: Vec[], widths: number[], size: number, box?: Rect): Vec[] {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
  const n = { x: -u.y, y: u.x };
  // the end of the line further down the page gets the captions (below a structure reads best)
  const end = q.y >= p.y ? q : p;
  const out = { x: end === q ? u.x : -u.x, y: end === q ? u.y : -u.y };
  const used = new Map<number, number>();
  return centres.map((c, i) => {
    const side = (c.x - p.x) * n.x + (c.y - p.y) * n.y >= 0 ? 1 : -1;
    const k = used.get(side) ?? 0;
    used.set(side, k + 1);
    // a caption on the left of the line ends at the line, so both captions face it
    const left = n.x * side < -1e-6;
    // a caption above the line sits with its last line by the line
    const up = n.y * side < -0.5 ? size * 2.4 : 0;
    const place = (t: number): Vec => {
      const at = { x: end.x + out.x * t + n.x * side * size * 0.6, y: end.y + out.y * t + n.y * side * size * 0.6 };
      return { x: left ? at.x - widths[i] : at.x, y: at.y + size * 0.9 + k * size * 2.6 - up };
    };
    let t = size * 0.4;
    for (let step = 0; box && step < 60; step++, t += size * 0.4) {
      const at = place(t);
      const r = { x1: at.x, y1: at.y - size, x2: at.x + widths[i], y2: at.y + size * 1.5 };
      if (r.x2 < box.x1 || r.x1 > box.x2 || r.y2 < box.y1 || r.y1 > box.y2) break;
    }
    return place(t);
  });
}

/**
 * A molfile without its atoms' places: the x, y and z of each atom line (V2000's first 30
 * columns, V3000's three numbers after the element), so a structure only moved is the same.
 */
function withoutPlaces(molblock: string): string {
  const lines = molblock.split('\n');
  if (/V3000/.test(lines[3] ?? '')) {
    let atoms = false, cont = false;
    return lines.map((l) => {
      // (any spaces after "M  V30", as some writers put more: each line is compared without them)
      if (/^M {2}V30 +BEGIN ATOM/.test(l)) { atoms = true; return 'M  V30 BEGIN ATOM'; }
      if (/^M {2}V30 +END ATOM/.test(l)) { atoms = false; return 'M  V30 END ATOM'; }
      if (!atoms || !l.startsWith('M  V30 ')) return l.startsWith('M  V30 ') ? `M  V30 ${l.slice(7).trim()}` : l;
      // (a line ending in "-" goes on in the next: only an atom's first line has its place)
      const first = !cont;
      cont = l.endsWith('-');
      if (!first) return l;
      const w = l.slice(7).trim().split(/\s+/);
      return `M  V30 ${[...w.slice(0, 2), ...w.slice(5)].join(' ')}`;
    }).join('\n');
  }
  const n = parseInt((lines[3] ?? '').slice(0, 3), 10) || 0;
  return lines.map((l, i) => (i >= 4 && i < 4 + n ? l.slice(30) : l)).join('\n');
}

/**
 * Whether the structure Mass Fragmentation worked on is still as it was when it asked the engine:
 * the same atoms in one piece with the atom `root`, written out as the same molfile (`molblock`)
 * but for the atoms' places. An element, charge or bond changed meanwhile keeps the atoms' ids but
 * not the molfile, so the pieces' formulas would be another structure's; an atom only moved keeps
 * the formulas, so the pieces are still labeled (where the atoms are now).
 */
export function fragmentUnchanged(doc: Doc, root: number, frag: ReadonlySet<number>, molblock: string): boolean {
  if (!doc.atoms.has(root)) return false;
  for (const id of frag) if (!doc.atoms.has(id)) return false;
  const now = doc.fragmentOf(root);
  if (now.size !== frag.size || [...now].some((id) => !frag.has(id))) return false;
  return withoutPlaces(toMolfile(doc, frag).molblock) === withoutPlaces(molblock);
}

/**
 * What Mass Fragmentation weighs for a structure `frag` with the bonds `bondIds` broken: its
 * molfile, with each group on a variable attachment bonded to one of its ring's atoms (the group's
 * atoms and one hydrogen fewer on the ring are in the ring's piece wherever it goes), and the
 * broken bonds as pairs of molfile atoms (a broken bond to the group's point is the group's bond
 * to that ring atom). Refused (`refused: 'ring'`) when a line through the group's ring leaves its
 * atoms in more than one piece: which piece the group is in then depends on where it is, which
 * isn't drawn; and (`refused: 'hydrogen'`) when no atom of a group's ring has a hydrogen left for
 * it, so the group would be weighed in no piece.
 */
export function fragmentSource(doc: Doc, frag: ReadonlySet<number>, bondIds: readonly number[]): { ex: MolExport; cuts: [number, number][]; refused?: undefined } | { refused: 'ring' | 'hydrogen' } {
  const sites = genericSites(doc, frag);
  const broken = new Set(bondIds);
  const pick: GenericPick = sites.map(() => '');
  // (the ring atom each group goes on, by the group's bond to its point: one point can carry two groups)
  const ringAtom = new Map<number, { ring: number; sub: number }>();
  if (sites.some((s) => s.kind === 'position')) {
    // the pieces of the drawing with the broken bonds and the bonds to multicentre points left out
    const piece = new Map<number, number>();
    for (const start of frag) {
      if (piece.has(start) || doc.atoms.get(start)?.multi) continue;
      piece.set(start, start);
      const stack = [start];
      while (stack.length) {
        const at = stack.pop()!;
        for (const bid of doc.adj.get(at) ?? []) {
          if (broken.has(bid)) continue;
          const b = doc.bonds.get(bid)!;
          const o = b.a1 === at ? b.a2 : b.a1;
          if (piece.has(o) || !frag.has(o) || doc.atoms.get(o)?.multi) continue;
          piece.set(o, start);
          stack.push(o);
        }
      }
    }
    // (each group on a ring atom with a hydrogen left for it, two groups on one ring on two atoms where they can be)
    const left = new Map<number, number>();
    for (const [i, s] of sites.entries()) {
      if (s.kind !== 'position') continue;
      if (new Set(s.ring.map((m) => piece.get(m))).size > 1) return { refused: 'ring' };
      const k = s.ring.findIndex((m, j) => (left.get(m) ?? s.hydrogens[j]) >= s.order);
      // (a group with no ring hydrogen left to take the place of would be in no piece: said, not left out)
      if (k < 0) return { refused: 'hydrogen' };
      const m = s.ring[k];
      left.set(m, (left.get(m) ?? s.hydrogens[k]) - s.order);
      pick[i] = m;
      ringAtom.set(s.bond, { ring: m, sub: s.sub });
    }
  }
  const src = ringAtom.size ? buildVariant(doc, frag, sites, pick) : doc;
  const ids = ringAtom.size ? new Set([...frag].filter((id) => src.atoms.has(id))) : frag;
  const ex = toMolfile(src, ids);
  const index = new Map<number, number>();
  ex.map.forEach((id, i) => { if (id >= 0) index.set(id, i); });
  const cuts: [number, number][] = [];
  for (const bid of bondIds) {
    const b = doc.bonds.get(bid);
    if (!b) continue;
    // (a group's bond to its point is its bond to its ring atom; any other bond, a hapto one, as drawn)
    const site = ringAtom.get(bid);
    const p = index.get(site ? site.ring : b.a1), q = index.get(site ? site.sub : b.a2);
    if (p !== undefined && q !== undefined && p !== q) cuts.push([p, q]);
  }
  return { ex, cuts };
}
