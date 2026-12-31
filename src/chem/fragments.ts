// Mass fragmentation: a dashed line drawn across bonds breaks them, and each piece gets a
// caption with its formula and exact mass, as on a mass spectrum's fragmentation scheme.
// The masses come from the chemistry engine (massFragments in props.ts); this file works out
// which bonds the line crosses and where the captions go.

import { outsideValence, type Doc, type TextRun } from '../model';
import { haptoJoins, toMolfile, type MolExport } from './molfile';
import { buildVariant, genericSites, placeGroups } from './markush';
import { fragmentCuts, hasNumbered } from './polymer';
import { atomDrawn } from '../editor/frames';
import type { Vec, Rect } from '../geom';

/** Whether segments ab and cd cross (touching at an end doesn't count). */
function crosses(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const cross = (o: Vec, p: Vec, q: Vec) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** The bonds a line from p to q crosses, in the order it meets them (dative, ionic and hydrogen bonds, which hold two whole molecules together, left out). */
export function crossedBonds(doc: Doc, p: Vec, q: Vec): number[] {
  const out: { id: number; at: number }[] = [];
  const side = (a: Vec) => (q.x - p.x) * (a.y - p.y) - (q.y - p.y) * (a.x - p.x);
  for (const b of doc.bonds.values()) {
    // (a structure that isn't shown, in a hidden figure or ChemDraw object, is not crossed)
    if (outsideValence(b) || !atomDrawn(doc, b.a1) || !atomDrawn(doc, b.a2)) continue;
    const a1 = doc.atoms.get(b.a1), a2 = doc.atoms.get(b.a2);
    if (!a1 || !a2 || !crosses(p, q, a1, a2)) continue;
    // where on the bond the line passes, then how far along the line that is
    const t = side(a1) / (side(a1) - side(a2)), x = a1.x + t * (a2.x - a1.x), y = a1.y + t * (a2.y - a1.y);
    out.push({ id: b.id, at: (x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y) });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.id);
}

/** Whether an atom is the point in the middle of a ring, allyl or alkene that a metal is bonded to (not a variable attachment's, whose bond is an ordinary one). */
const isHapto = (doc: Doc, id: number): boolean => { const a = doc.atoms.get(id); return !!a?.multi && !a.variable; };

/** The bonds a line crosses (`all`, crossedBonds) of the first structure it meets: one structure is fragmented at a time. */
function ofFirst(doc: Doc, all: number[]): number[] {
  const first = all.length > 1 ? doc.fragmentOf(doc.bonds.get(all[0])!.a1) : null;
  return first ? all.filter((id) => first.has(doc.bonds.get(id)!.a1)) : all;
}

/** The bonds a line from p to q breaks: those it crosses of the first structure it meets, but for a metal's to the middle of a ring or allyl, which aren't broken. */
export function brokenBonds(doc: Doc, p: Vec, q: Vec): number[] {
  return ofFirst(doc, crossedBonds(doc, p, q)).filter((id) => { const b = doc.bonds.get(id)!; return !isHapto(doc, b.a1) && !isHapto(doc, b.a2); });
}

/**
 * The dashed line drawn for a line from p to q: across the structure it breaks, cut short halfway
 * to the next structure's first bond, so it doesn't look as if that one were broken too. The whole line
 * where the other structure's bonds are in among this one's.
 */
export function brokenLine(doc: Doc, p: Vec, q: Vec): { p: Vec; q: Vec } {
  const all = crossedBonds(doc, p, q), own = new Set(ofFirst(doc, all)), n = own.size;
  if (n === all.length || all.slice(0, n).some((id) => !own.has(id))) return { p, q };
  const along = (id: number): number => {
    const b = doc.bonds.get(id)!, a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
    const s1 = (q.x - p.x) * (a1.y - p.y) - (q.y - p.y) * (a1.x - p.x), s2 = (q.x - p.x) * (a2.y - p.y) - (q.y - p.y) * (a2.x - p.x), t = s1 / (s1 - s2);
    return ((a1.x + t * (a2.x - a1.x) - p.x) * (q.x - p.x) + (a1.y + t * (a2.y - a1.y) - p.y) * (q.y - p.y)) / ((q.x - p.x) ** 2 + (q.y - p.y) ** 2);
  };
  const last = along(all[n - 1]), next = along(all[n]), t = (last + next) / 2;
  // (two structures drawn one on the other: no room for an end between them)
  if (next - last < 1e-6) return { p, q };
  return { p, q: { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) } };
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
 * clear the structure (`box`) and the captions placed before them. `centres` are the pieces' middles and `widths` how wide each
 * caption is. Returns each caption's left baseline point.
 */
export function captionPlaces(p: Vec, q: Vec, centres: Vec[], widths: number[], size: number, box?: Rect): Vec[] {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
  const n = { x: -u.y, y: u.x };
  // the end of the line further down the page gets the captions (below a structure reads best)
  const end = q.y >= p.y ? q : p;
  const out = { x: end === q ? u.x : -u.x, y: end === q ? u.y : -u.y };
  // (the captions placed so far: with three or more pieces, two or more are on one side of the line)
  const placed: Rect[] = [];
  return centres.map((c, i) => {
    const side = (c.x - p.x) * n.x + (c.y - p.y) * n.y >= 0 ? 1 : -1;
    // a caption on the left of the line ends at the line, so both captions face it
    const left = n.x * side < -1e-6;
    // a caption above the line sits with its last line by the line
    const up = n.y * side < -0.5 ? size * 2.4 : 0;
    const place = (t: number): Vec => {
      const at = { x: end.x + out.x * t + n.x * side * size * 0.6, y: end.y + out.y * t + n.y * side * size * 0.6 };
      return { x: left ? at.x - widths[i] : at.x, y: at.y + size * 0.9 - up };
    };
    const area = (at: Vec): Rect => ({ x1: at.x, y1: at.y - size, x2: at.x + widths[i], y2: at.y + size * 1.5 });
    const clear = (a: Rect, b: Rect, gap: number) => a.x2 + gap < b.x1 || a.x1 - gap > b.x2 || a.y2 < b.y1 || a.y1 > b.y2;
    let t = size * 0.4;
    for (let step = 0; step < 500; step++, t += size * 0.4) { // bounded: 500 steps at most, whatever the size
      const a = area(place(t));
      // (captions side by side, off the end of a level line, keep a space between them)
      if ((!box || clear(a, box, 0)) && placed.every((b) => clear(a, b, size * 0.5))) break;
    }
    const at = place(t);
    placed.push(area(at));
    return at;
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
      cont = l.trimEnd().endsWith('-');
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
 * the formulas, so the pieces are still labeled (where the atoms are now). `molblock` is
 * fragmentSource's, with the groups on variable attachments in place (the drawing's own leaves out
 * the bonds to their points, so a change to one wouldn't show), and `bondIds` the broken bonds.
 */
export function fragmentUnchanged(doc: Doc, root: number, frag: ReadonlySet<number>, molblock: string, bondIds: readonly number[] = []): boolean {
  if (!doc.atoms.has(root)) return false;
  for (const id of frag) if (!doc.atoms.has(id)) return false;
  const now = doc.fragmentOf(root);
  if (now.size !== frag.size || [...now].some((id) => !frag.has(id))) return false;
  // (a repeat label numbered meanwhile is in no molfile: the masses are of the units drawn)
  if (hasNumbered(doc, frag)) return false;
  const src = fragmentSource(doc, frag, bondIds);
  return !src.refused && withoutPlaces(src.ex.molblock) === withoutPlaces(molblock);
}

/**
 * What Mass Fragmentation weighs for a structure `frag` with the bonds `bondIds` broken: its
 * molfile, with each group on a variable attachment bonded to one of its ring's atoms (the group's
 * atoms and one hydrogen fewer on the ring are in the ring's piece wherever it goes), and the
 * broken bonds as pairs of molfile atoms (a broken bond to the group's point is the group's bond
 * to that ring atom); `broken` is how many of the bonds are among them. Refused (`refused: 'ring'`)
 * when a line through the group's ring leaves its atoms in more than one piece: which piece the
 * group is in then depends on where it is, which isn't drawn; and (`refused: 'hydrogen'`) when no atom of a group's ring has a hydrogen left for
 * it, so the group would be weighed in no piece.
 */
export function fragmentSource(doc: Doc, frag: ReadonlySet<number>, bondIds: readonly number[]): { ex: MolExport; cuts: [number, number][]; broken: number; refused?: undefined } | { refused: 'ring' | 'hydrogen' } {
  const sites = genericSites(doc, frag);
  const broken = new Set(bondIds);
  /** Each group's bond to its point, as its bond in the variant. */
  const placed = new Map<number, number>();
  let src = doc;
  if (sites.some((s) => s.kind === 'position')) {
    const atoms = [...frag].filter((id) => !doc.atoms.get(id)?.multi);
    // (what holds pieces together with no bond in the engine's molfile: a hapto ring and its metal)
    const held = new Map<number, number[]>();
    for (const [i, j] of haptoJoins(doc, { map: atoms })) {
      for (const [p, q] of [[atoms[i], atoms[j]], [atoms[j], atoms[i]]]) { const l = held.get(p); if (l) l.push(q); else held.set(p, [q]); }
    }
    // the pieces of the drawing with the broken bonds, the bonds to multicentre points and those
    // the engine isn't given (dative, hydrogen, ionic, partial) left out
    const piece = new Map<number, number>();
    for (const start of atoms) {
      if (piece.has(start)) continue;
      piece.set(start, start);
      const stack = [start];
      while (stack.length) {
        const at = stack.pop()!;
        const near = [...(held.get(at) ?? [])];
        for (const bid of doc.adj.get(at) ?? []) {
          const b = doc.bonds.get(bid)!;
          if (!broken.has(bid) && !outsideValence(b)) near.push(b.a1 === at ? b.a2 : b.a1);
        }
        for (const o of near) {
          if (piece.has(o) || !frag.has(o) || doc.atoms.get(o)?.multi) continue;
          piece.set(o, start);
          stack.push(o);
        }
      }
    }
    for (const s of sites) if (s.kind === 'position' && new Set(s.ring.map((m) => piece.get(m))).size > 1) return { refused: 'ring' };
    // (a group with no ring hydrogen left to take the place of would be in no piece: said, not left out)
    const pick = placeGroups(sites);
    if (!pick) return { refused: 'hydrogen' };
    src = buildVariant(doc, frag, sites, pick);
    // (a group's bond to its point is, in the variant, its bond to its ring atom: one point can carry two groups)
    for (const [i, s] of sites.entries()) {
      const b = s.kind === 'position' ? src.bondBetween(Number(pick[i]), s.sub) : null;
      if (b && s.kind === 'position') placed.set(s.bond, b.id);
    }
  }
  const ex = toMolfile(src, src === doc ? frag : [...frag].filter((id) => src.atoms.has(id)));
  const index = new Map<number, number>();
  ex.map.forEach((id, i) => { if (id >= 0) index.set(id, i); });
  // (each cut where the bond was written, a later atom of a label too, the O of CH2CH2OH; one the
  // molfile leaves out, a hydrogen, ionic or partial bond, only starts a piece at each end: fragmentCuts)
  const each = bondIds.map((bid) => src.bonds.get(placed.get(bid) ?? bid)).map((b) => (b ? fragmentCuts([b], index, ex.bondAt) : []));
  return { ex, cuts: each.flat(), broken: each.filter((c) => c.length).length };
}
