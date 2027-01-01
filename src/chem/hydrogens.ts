// Showing and hiding hydrogens: terminal methyls written out (CH3 or Me), and H atoms drawn as atoms.

import { spaceOf } from './atom-place';
import type { Atom, Bond, BondDisplay, Doc, Pin } from '../model';
import type { Rect, Vec } from '../geom';
import { angleOf, DEG, dist, distToSegment, dot, fromAngle, normAngle, sub } from '../geom';
import { implicitHydrogens } from './elements';
import { bondLength, lookFrom, MERGE_FRACTION, sproutDir } from './chemgeom';
import { det3, type V3 } from './perspective';
import { haworthFaces } from './haworth';
import { depthHand, drawnHand, freeDeepBonds, freeShapeBonds, handWithHydrogen, needsHydrogen, sheetOf } from './ring-views';
import { stereoAnchor, stereoSense } from './stereo';
import { arrowDrawn } from '../editor/frames';

/** The atoms to work on: the ones given, or every atom when none are. */
const scope = (doc: Doc, ids: Iterable<number>): number[] => {
  const list = [...ids].filter((id) => doc.atoms.has(id));
  return list.length ? list : [...doc.atoms.keys()];
};

/** A way for the bond to a hydrogen, and how it is drawn. */
interface HydrogenBond { way: Vec; look: BondDisplay }

/**
 * The ways a stereocentre's one hydrogen can be drawn that leave its configuration as it was, where its three drawn bonds
 * have wedges or hashed wedges but not both. A bond opposite a wedge would be read as the mirror image: it goes in a
 * gap beside the wedge, on the other kind; or, with all three bonds on one side and the wedge in the middle, on the
 * open side, plain. Empty where any way will do.
 */
export function stereoHydrogens(doc: Doc, id: number): HydrogenBond[] {
  const a = doc.atoms.get(id)!;
  if (a.hDot || doc.degree(id) !== 3) return [];
  // (a Haworth ring's goes straight up or down, across the ring from the group there, plain)
  const f = doc.fragmentOf(id), ring = haworthFaces(doc, f).find((h) => h.free.has(id));
  if (ring) return ring.free.get(id)!.map((way) => ({ way, look: 'solid' }));
  const bonds = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!).map((b) => {
    const sense = stereoAnchor(doc, b) === id ? stereoSense(b) : null, look = sense === 'up' ? 1 : sense === 'down' ? -1 : 0;
    return { look, t: normAngle(angleOf(sub(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!, a))) };
  }).sort((x, y) => x.t - y.t);
  const front = bonds.some((b) => b.look > 0), back = bonds.some((b) => b.look < 0);
  if (front === back) return [];
  // gap i runs from bond i to the next one round
  const wide = bonds.map((b, i) => normAngle(bonds[(i + 1) % 3].t - b.t)), other: BondDisplay = front ? 'hashWedge' : 'wedge';
  const suits = (i: number) => bonds.every((b, w) => !b.look || (wide[(w + 1) % 3] > 179 * DEG ? i === (w + 1) % 3 : i !== (w + 1) % 3));
  return [0, 1, 2].filter(suits).sort((i, j) => wide[j] - wide[i]).map((i) => {
    const from = bonds[i], to = bonds[(i + 1) % 3], beside = Math.min(60 * DEG, wide[i] / 2);
    const open = wide[i] > 179 * DEG, t = open || from.look && to.look ? from.t + wide[i] / 2 : from.look ? from.t + beside : to.t - beside;
    const across = bonds.some((b) => b.look && Math.cos(t - b.t) < Math.cos(160 * DEG));
    return { way: fromAngle(t), look: across ? 'solid' : other };
  });
}

/** How the bond to an atom's hydrogen is drawn, one of `n` it has, when it goes that way: the wedge of its H-Dot or H-Dash, or as its configuration needs. */
export function hydrogenLook(doc: Doc, a: Atom, n: number, way: Vec): BondDisplay {
  if (a.hDot) return a.hDot === 'dot' ? 'wedge' : 'hashWedge';
  return (n === 1 ? stereoHydrogens(doc, a.id) : []).find((x) => dot(x.way, way) > 0.99)?.look ?? 'solid';
}

/** Plain carbons at the end of a chain (one bond, no label). */
export function chainEnds(doc: Doc, ids: Iterable<number>): number[] {
  return scope(doc, ids).filter((id) => {
    const a = doc.atoms.get(id)!;
    return a.z === 6 && !a.label && !a.attach && doc.degree(id) === 1;
  });
}

/** How terminal methyls are written out: CH3, or Me (View > Terminal Methyls as …). */
export type MethylStyle = 'CH3' | 'Me';

/** A chain end that is a methyl (CH3: one single bond, no charge or isotope), so it can be written Me. */
const isMethyl = (doc: Doc, id: number): boolean => {
  const a = doc.atoms.get(id)!;
  return !a.charge && !a.isotope && doc.valenceSum(id) === 1;
};

/** A chain end written as Me (by this command or by hand). */
const isMeEnd = (doc: Doc, id: number): boolean => {
  const a = doc.atoms.get(id)!;
  return a.label === 'Me' && !a.attach && doc.degree(id) === 1;
};

/** Every chain end among these atoms, written out or not: plain ends, and ends labelled Me. */
export function terminalEnds(doc: Doc, ids: Iterable<number>): number[] {
  const plain = new Set(chainEnds(doc, ids));
  return scope(doc, ids).filter((id) => plain.has(id) || isMeEnd(doc, id));
}

const isShown = (doc: Doc, id: number) => isMeEnd(doc, id) || !!doc.atoms.get(id)!.showCarbon;

/** Write one chain end out in the style (CH2 and CH ends, which aren't methyls, are always written with C and H). */
function writeOut(doc: Doc, id: number, style: MethylStyle): void {
  if (style === 'Me' && isMethyl(doc, id)) doc.updateAtom(id, { label: 'Me', showCarbon: undefined, fileLabel: false });
  else doc.updateAtom(id, { label: null, z: 6, showCarbon: true, fileLabel: false });
}

/**
 * Show Terminal Methyls: write out CH3 (or Me, or CH2 and so on) at the chain ends among these
 * atoms, or take it off again if they all show it already. Returns how many changed and whether
 * they now show it.
 */
export function toggleChainEndLabels(doc: Doc, ids: Iterable<number>, style: MethylStyle = 'CH3'): { count: number; shown: boolean } {
  const ends = terminalEnds(doc, ids);
  // no chain ends among the atoms chosen: nothing to do (an empty list would mean every atom below)
  if (!ends.length) return { count: 0, shown: false };
  const show = ends.some((id) => !isShown(doc, id));
  writeTerminalMethyls(doc, ends, show ? style : 'hidden');
  return { count: ends.length, shown: show };
}

/** Write every chain end among these atoms one way: as plain line ends, or written out in a style. Returns how many there are. */
export function writeTerminalMethyls(doc: Doc, ids: Iterable<number>, how: MethylStyle | 'hidden'): number {
  const ends = terminalEnds(doc, ids);
  for (const id of ends) {
    if (how !== 'hidden') writeOut(doc, id, how);
    else if (isShown(doc, id)) doc.updateAtom(id, { label: null, z: 6, showCarbon: undefined, fileLabel: false });
  }
  return ends.length;
}

/** Rewrite the chain ends already written out among these atoms in another style. Returns how many changed. */
export function setMethylStyle(doc: Doc, ids: Iterable<number>, style: MethylStyle): number {
  let n = 0;
  for (const id of terminalEnds(doc, ids)) {
    if (!isShown(doc, id)) continue;
    const before = isMeEnd(doc, id);
    writeOut(doc, id, style);
    if (before !== isMeEnd(doc, id)) n++;
  }
  return n;
}

/** How the chain ends among these atoms are written: not at all, CH3, Me, or a mixture. */
export function methylState(doc: Doc, ids: Iterable<number>): 'none' | 'hidden' | MethylStyle | 'mixed' {
  const ends = terminalEnds(doc, ids);
  if (!ends.length) return 'none';
  const kinds = new Set(ends.map((id) => (isMeEnd(doc, id) ? 'Me' : doc.atoms.get(id)!.showCarbon ? (isMethyl(doc, id) ? 'CH3' : 'C') : 'hidden')));
  // CH2 and CH ends are written with C whichever style is chosen
  if (kinds.size > 1 && kinds.has('C')) kinds.delete('C');
  if (kinds.size === 1) {
    const k = [...kinds][0];
    return k === 'C' ? 'CH3' : (k as 'hidden' | MethylStyle);
  }
  return 'mixed';
}

/** Atoms an arrow or symbol is stuck to, or to a bond of. */
export function heldAtoms(doc: Doc, free = false): Set<number> {
  const held = new Set<number>();
  const hold = (pin: Pin | undefined) => { if (pin) for (const id of pin.ref.slice(0, pin.on === 'atom' ? 1 : 2)) held.add(id); };
  // (`free`: a shown curved arrow drawn with Alt is stuck to nothing, but a drawn hydrogen it starts or ends right on, or on whose bond, counts all the same)
  const reach = 0.25 * doc.style.bondLength;
  // (as far off as the longest bond to a hydrogen, drawn longer than the others; the few drawn much longer are looked at one by one)
  let far = 1.2 * doc.style.bondLength, stretched: { x: Atom; box: Rect }[] | undefined;
  const longBonds = () => {
    const out: { x: Atom; box: Rect }[] = [];
    for (const x of doc.atoms.values()) {
      const n = x.z === 1 ? doc.neighbors(x.id)[0] : undefined, d = n ? dist(x, n) : 0;
      if (n && d > 3 * doc.style.bondLength) out.push({ x, box: { x1: Math.min(x.x, n.x) - reach, y1: Math.min(x.y, n.y) - reach, x2: Math.max(x.x, n.x) + reach, y2: Math.max(x.y, n.y) + reach } }); else far = Math.max(far, d);
    }
    return out;
  };
  const on = (p: Vec, x: Atom) => {
    const n = doc.neighbors(x.id)[0];
    if (!n) { if (dist(p, x) < reach) held.add(x.id); return; }
    // (on the hydrogen, not nearer the atom it is on, or along its bond: a quarter of a bond length out from that atom, or of a shorter bond)
    const long = dist(n, x), out = long ? dot(sub(p, n), sub(x, n)) / long : 0, end = dist(p, x);
    if ((end < reach && (end < dist(p, n) || !long)) || (distToSegment(p, n, x) < reach && out > 0 && dist(p, n) > reach) || (distToSegment(p, n, x) < reach && out > 0.25 * long)) held.add(x.id);
  };
  const at = (p: Vec) => {
    stretched ??= longBonds();
    for (const x of doc.atomsNear(p, far)) if (x.z === 1) on(p, x);
    for (const { x, box: b } of stretched) if (p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2) on(p, x);
  };
  for (const r of doc.arrows.values()) {
    hold(r.pin?.tail); hold(r.pin?.head);
    if (free && (r.sweep || r.bez?.length) && arrowDrawn(doc, r)) { if (!r.pin?.tail) at(r.tail); if (!r.pin?.head) at(r.head); }
  }
  for (const s of doc.shapes.values()) hold(s.pin);
  return held;
}

/**
 * H atoms that can go without losing anything: on a carbon, by a plain single bond, with no
 * charge, isotope, atom number shown, atom-map number or color of their own. Hydrogens on stereo (wedged or
 * hashed) bonds and on N, O and other heteroatoms stay, as they say something the drawing would
 * otherwise not.
 */
export function removableHydrogens(doc: Doc, ids: Iterable<number>): number[] {
  const out = new Set<number>();
  // (an H in a multicentre point, an agostic C–H's, is part of the metal's bond: hiding it would
  // take the point and its hapto bond with it)
  const inPoint = new Set<number>();
  for (const a of doc.atoms.values()) for (const m of a.multi ?? []) inPoint.add(m);
  // (nor one an arrow or symbol is stuck to, on the H or its bond: the C–H an elimination's arrows start and end on)
  const held = heldAtoms(doc, true);
  for (const id of scope(doc, ids)) {
    const a = doc.atoms.get(id)!;
    // an H itself, or the H atoms on a selected atom
    const hs = a.z === 1 ? [id] : doc.neighbors(id).filter((n) => n.z === 1).map((n) => n.id);
    for (const h of hs) {
      const ha = doc.atoms.get(h)!;
      if (ha.label && ha.label !== 'H') continue;
      if (ha.charge || ha.isotope || ha.color || ha.mapNo || ha.showNumber || inPoint.has(h) || held.has(h) || doc.degree(h) !== 1) continue;
      const bid = [...(doc.adj.get(h) ?? [])][0];
      const b = doc.bonds.get(bid)!;
      if (b.order !== 1 || b.display !== 'solid') continue;
      const c = doc.atoms.get(b.a1 === h ? b.a2 : b.a1)!;
      if (c.z !== 6 || c.label) continue;
      // (nor the one a stereocentre is read by: turned nearly edge-on, or with a wedge that means the mirror image without it)
      if (needsHydrogen(doc, c.id, h)) continue;
      out.add(h);
    }
  }
  return [...out];
}

/**
 * The direction for the fourth bond of a stereocentre drawn with three, one a wedge or hash, so the
 * wedge still says the same: `usual`, or the middle of another gap between its bonds (`at`, their
 * directions, in the order of its neighbours). With three bonds the hydrogen is on the other side
 * from the wedge; drawn in the page between the two plain bonds, it would say the mirror image
 * (IUPAC 2006 recommendations, Graphical representation of stereochemical configuration, Pure Appl. Chem. 78, 1897).
 */
function keptHand(doc: Doc, id: number, at: number[], usual: number): number {
  if (at.length !== 3) return usual;
  const nbrs = doc.neighbors(id);
  const lift = nbrs.map((o) => {
    const b = doc.bondBetween(id, o.id), sense = b && stereoAnchor(doc, b) === id ? stereoSense(b) : null;
    return sense === 'up' ? 1 : sense === 'down' ? -1 : 0;
  });
  if (!lift.some((z) => z)) return usual;
  const v = at.map((t, i): V3 => [Math.cos(t), Math.sin(t), lift[i]]);
  const from = (p: V3): V3 => [p[0] - v[0][0], p[1] - v[0][1], p[2] - v[0][2]];
  const now = det3(v[0], v[1], v[2]);
  // (the hydrogen not drawn is opposite the sum of the three, so the two are of opposite sign)
  const kept = (t: number) => det3(from(v[1]), from(v[2]), from([Math.cos(t), Math.sin(t), 0])) * now < -0.05;
  if (Math.abs(now) < 0.05 || kept(usual)) return usual;
  const s = [...at].sort((p, q) => p - q);
  const gaps = s.map((p, i) => { const g = (i < 2 ? s[i + 1] : s[0] + 2 * Math.PI) - p; return { g, mid: p + g / 2 }; }).sort((p, q) => q.g - p.g);
  return gaps.find((x) => kept(x.mid))?.mid ?? usual;
}

/**
 * Where an atom's next hydrogen is drawn: where a new bond would go, or, when another atom is
 * there, turned a little either way (never past another of its bonds, which would change what a
 * wedge says), or on a shorter bond. The clearest such place when none is quite free.
 */
function clearPlace(doc: Doc, id: number, L: number): { x: number; y: number; depth?: number } {
  const a = doc.atoms.get(id)!, usual = sproutDir(doc, id);
  const bonds = doc.neighbors(id).map((o) => Math.atan2(o.y - a.y, o.x - a.x));
  const base = keptHand(doc, id, bonds, Math.atan2(usual.y, usual.x));
  const d = { x: Math.cos(base), y: Math.sin(base) };
  const off = (p: number, q: number) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));
  let best = { x: a.x + L * d.x, y: a.y + L * d.y }, most = -1;
  for (const l of [L, 0.65 * L]) {
    const stop = new Set<number>();
    for (const deg of [0, 20, -20, 40, -40]) {
      const side = Math.sign(deg), t = base + (deg * Math.PI) / 180;
      if (stop.has(side)) continue;
      if (deg && bonds.some((b) => off(b, t) < Math.PI / 6)) { stop.add(side); continue; }
      const p = { x: a.x + l * Math.cos(t), y: a.y + l * Math.sin(t) };
      const room = Math.min(L, ...[...doc.atomsNear(p, L)].filter((o) => o.id !== id && !o.multi).map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
      if (room > 1.5 * MERGE_FRACTION * L) return p;
      if (room > most) { most = room; best = p; }
    }
  }
  return best;
}

/** A hydrogen's place in a given way: a bond length off, or where another atom is there, nearer or leaning a little, wherever it is clear. */
function roomAlong(doc: Doc, a: Atom, way: Vec, L: number): { x: number; y: number; depth?: number } {
  const at = (l: number, deg = 0) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    return { x: a.x + l * (c * way.x - s * way.y), y: a.y + l * (s * way.x + c * way.y) };
  };
  const near = 1.5 * MERGE_FRACTION * L;
  // (how far the nearest other atom is, up to the distance wanted)
  const room = (p: Vec) => Math.min(near, ...[...doc.atomsNear(p, near)].filter((o) => o.id !== a.id && !o.multi).map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
  let best = at(L), most = room(best);
  for (const [l, deg] of [[0.65, 0], [0.5, 0], [0.65, 25], [0.65, -25], [1, 25], [1, -25], [0.65, 45], [0.65, -45]]) {
    if (most >= near) break;
    const p = at(l * L, deg), r = room(p);
    if (r > most + 1e-6) { best = p; most = r; }
  }
  return best;
}

/** A hydrogen's place along a bond in 3-D, from an atom of a ring drawn in perspective: not hidden behind the atom, and clear of others where it can be. */
function inDepth(doc: Doc, a: Atom, [x, y, z]: V3, L: number): { x: number; y: number; depth: number | undefined } {
  const l = Math.hypot(x, y), far = Math.max(1, 0.5 / (l || 1)), usual = l < 0.01 ? sproutDir(doc, a.id) : null;
  const way = usual ? { x: 0.5 * usual.x, y: 0.5 * usual.y } : { x: x * far, y: y * far }, room = roomAlong(doc, a, way, L);
  // (a short bond is made no shorter for room)
  const at = Math.hypot(room.x - a.x, room.y - a.y) < 0.45 * L ? { x: a.x + L * way.x, y: a.y + L * way.y } : room;
  return { x: at.x, y: at.y, depth: a.depth === undefined ? undefined : a.depth + z * L };
}

/** Whether an atom's one wedge says the same with a hydrogen drawn along this bond in 3-D. */
function wedgeKept(doc: Doc, a: Atom, way: V3, L: number): boolean {
  const hand = handWithHydrogen(doc, a.id), wedge = (doc.adj.get(a.id) ?? []).map((b) => doc.bonds.get(b)!).find((b) => stereoAnchor(doc, b) === a.id);
  if (!hand || !wedge) return false;
  const at = inDepth(doc, a, way, L), to = [...doc.neighbors(a.id).sort((p, q) => p.id - q.id), at].map((o, i): V3 => {
    const l = Math.hypot(o.x - a.x, o.y - a.y) || 1, held = i < 3 && (o as Atom).id === (wedge.a1 === a.id ? wedge.a2 : wedge.a1);
    return [(o.x - a.x) / l, (o.y - a.y) / l, held ? (stereoSense(wedge) === 'up' ? 1 : -1) : 0];
  });
  const from = (i: number): V3 => [to[i][0] - to[0][0], to[i][1] - to[0][1], to[i][2] - to[0][2]];
  return det3(from(1), from(2), from(3)) * hand > 0.05;
}

/** A hydrogen just drawn on a stereocentre in the gap between its bonds that would turn it over: moved to the clearest place that keeps it. */
function keepHand(doc: Doc, c: number, h: number, hand: number, L: number): void {
  const wedge = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).find((b) => stereoAnchor(doc, b) === c && ['up', 'down'].includes(stereoSense(b) ?? ''));
  if (!wedge) return;
  const right = () => drawnHand(doc, c, wedge.id, stereoSense(wedge) === 'up') === hand;
  if (right()) return;
  const a = doc.atoms.get(c)!, was = { x: doc.atoms.get(h)!.x, y: doc.atoms.get(h)!.y }, others = doc.neighbors(c).filter((o) => o.id !== h);
  let best: Vec = was, most = 0;
  for (const l of [1, 0.65]) for (let deg = 0; deg < 360; deg += 15) {
    const w = { x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) }, p = { x: a.x + l * L * w.x, y: a.y + l * L * w.y };
    const apart = Math.min(...others.map((o) => Math.acos(Math.max(-1, Math.min(1, ((o.x - a.x) * w.x + (o.y - a.y) * w.y) / (Math.hypot(o.x - a.x, o.y - a.y) || 1))))));
    const clear = Math.min(L, ...[...doc.atomsNear(p, L)].filter((o) => o.id !== c && o.id !== h).map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
    const score = apart * (clear / L);
    if (apart < 0.2 || score <= most + 1e-6) continue;
    doc.updateAtom(h, p);
    if (right()) { best = p; most = score; }
  }
  doc.updateAtom(h, best);
}

/** The same on a drawing turned in 3-D: in its own plane (unit normal `n`), in the widest gap between the atom's bonds. */
function inSheet(doc: Doc, id: number, n: V3, L: number): { x: number; y: number; depth: number } {
  const a = doc.atoms.get(id)!;
  const r = Math.hypot(n[0], n[1]);
  const u: V3 = r > 1e-6 ? [n[1] / r, -n[0] / r, 0] : [1, 0, 0];
  const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const angle = (from: Atom, to: Atom) => {
    const p = spaceOf(from), q = spaceOf(to), d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    return Math.atan2(d[0] * v[0] + d[1] * v[1] + d[2] * v[2], d[0] * u[0] + d[1] * u[1] + d[2] * u[2]);
  };
  const nbrs = doc.neighbors(id), round = nbrs.map((o) => angle(a, o)), at = [...round].sort((p, q) => p - q);
  let t = 0;
  if (at.length === 1 && doc.bondBetween(id, nbrs[0].id)?.order === 3) t = at[0] + Math.PI;
  else if (at.length === 1) {
    // (across from the chain it ends)
    const next = doc.neighbors(nbrs[0].id).find((o) => o.id !== id);
    const s = next ? Math.sin(angle(nbrs[0], next) - angle(nbrs[0], a)) : 1;
    t = at[0] + (s > 0 ? 2 : -2) * (Math.PI / 3);
  } else if (at.length) {
    let wide = -1;
    at.forEach((p, i) => { const g = (i + 1 < at.length ? at[i + 1] : at[0] + 2 * Math.PI) - p; if (g > wide) { wide = g; t = p + g / 2; } });
  }
  t = keptHand(doc, id, round, t);
  const c = L * Math.cos(t), s = L * Math.sin(t);
  return { x: a.x + c * u[0] + s * v[0], y: a.y + c * u[1] + s * v[1], depth: (a.depth ?? 0) + c * u[2] + s * v[2] };
}

/**
 * Whether an atom can show its hydrogen as an H-Dot or H-Dash: a carbon with no label, charge or
 * radical, three single bonds to atoms, and so one hydrogen (a ring fusion, or a ring carbon with a
 * substituent). These are the carbons whose mark gives them a configuration (molfile.ts); on any
 * other the mark would say nothing: a CH2 with one H drawn, or a carbon a wedge, wavy, bold, hashed
 * or dashed bond already describes (stereoAnchor). Nor on one with a mass number, whose label hides the mark.
 * `shown`: whether a carbon that writes its own hydrogen (Show C and its H) may keep a mark it was
 * given, which is not drawn while the hydrogen stands there but says what it said once it is hidden.
 */
export function canMarkH(doc: Doc, id: number, shown = false): boolean {
  const a = doc.atoms.get(id);
  if (!a || a.z !== 6 || a.label || (a.showCarbon && !shown) || a.charge || a.radical || a.isotope || a.multi || a.attach) return false;
  const bonds = [...(doc.adj.get(id) ?? [])].map((b) => doc.bonds.get(b)!);
  return bonds.length === 3 && bonds.every((b) => b.order === 1 && !doc.atoms.get(b.a1)?.multi && !doc.atoms.get(b.a2)?.multi
    && stereoAnchor(doc, b) !== id)
    && !doc.neighbors(id).some((n) => n.z === 1 && !n.isotope && !n.attach)
    && implicitHydrogens(a.z, doc.valenceSum(id), a.charge) === 1;
}

/**
 * Take the H-Dot or H-Dash off the atoms a change (`before`, as Doc.beforeCommit gives it) left with no such
 * hydrogen: a bond to it added, removed or made double, wedged or bold, or the atom given a charge, label, radical or
 * mass number. A mark that came with new atoms (a paste), or on an atom only moved, stays as it is.
 */
export function dropStaleHMarks(doc: Doc, before: ReadonlyMap<string, unknown>): void {
  const look = new Set<number>();
  for (const [key, was] of before) {
    const id = Number(key.slice(1));
    if (key[0] === 'a') {
      const a = doc.atoms.get(id), old = was as Atom | null;
      // (a neighbor made a drawn H is the carbon's hydrogen)
      if (a && old && a.z !== old.z) for (const n of doc.neighbors(id)) look.add(n.id);
      if (a?.hDot && old && (['z', 'label', 'charge', 'radical', 'isotope', 'showCarbon', 'attach'] as const).some((k) => (a[k] || null) !== (old[k] || null))) look.add(id);
    } else if (key[0] === 'b') {
      const b = doc.bonds.get(id), old = was as Bond | null;
      if (b && old && b.order === old.order && b.display === old.display && b.a1 === old.a1 && b.a2 === old.a2) continue;
      for (const x of [b, old]) if (x) { look.add(x.a1); look.add(x.a2); }
    }
  }
  // (Show C and its H only writes the hydrogen the mark is about: the mark is kept, and not drawn
  // while the H stands there, so turning the setting off shows the configuration again. Anything else
  // that leaves the carbon without that one hydrogen still takes the mark off, shown or not.)
  for (const id of look) if (doc.atoms.get(id)?.hDot && before.get(`a${id}`) !== null && !canMarkH(doc, id, true)) doc.updateAtom(id, { hDot: undefined });
}

/** Draw each of these atoms' hydrogens as H atoms on bonds. Returns how many were added. */
export function addExplicitHydrogens(doc: Doc, ids: Iterable<number>): number {
  let added = 0;
  // (the normal of the turned sheet each structure is, if it is one: worked out once, before any is added)
  const tilts = new Map<number, V3 | null>();
  const tilt = (id: number): V3 | null => {
    if (doc.atoms.get(id)?.depth === undefined) return null;
    if (!tilts.has(id)) {
      const f = [...doc.fragmentOf(id)], n = sheetOf(doc, f)?.n ?? null;
      for (const k of f) tilts.set(k, n);
    }
    return tilts.get(id)!;
  };
  const all = [...ids];
  // (a Haworth ring's hydrogens stand above or below it, where its groups leave room: anywhere else it is no Haworth projection)
  const whole = new Set<number>();
  for (const id of all) if (doc.atoms.has(id) && !whole.has(id)) for (const x of doc.fragmentOf(id)) whole.add(x);
  const sugar = new Map(haworthFaces(doc, whole).flatMap((h) => [...h.free]));
  // (and a chair's or boat's on the axial or equatorial bond its group leaves free)
  const shaped = freeShapeBonds(doc, whole);
  for (const id of all) {
    const a = doc.atoms.get(id);
    if (!a || a.z === 1 || a.attach || a.multi || a.label) continue;
    const n = implicitHydrogens(a.z, doc.valenceSum(id), a.charge);
    // (an H-Dot's or H-Dash's hydrogen, now drawn, takes its wedge or hashed wedge, pointing
    // from the carbon: the dot is a hydrogen toward the viewer, the dash one away)
    const look = a.hDot === 'dot' ? 'wedge' : a.hDot === 'dash' ? 'hashWedge' : 'solid';
    if (!n) continue;
    // Explicit H always creates a new atom. A nearby atom belongs to the existing drawing.
    const L = bondLength(doc, a), style = lookFrom(doc, a);
    const n3 = tilt(id);
    // (two wedges of one kind: no plain bond to the hydrogen says what they said, so it has its own)
    const wedged = [...(doc.adj.get(id) ?? [])].filter((b) => stereoAnchor(doc, doc.bonds.get(b)!) === id).length;
    const kept = n === 1 && !n3 && wedged > 1 ? stereoHydrogens(doc, id)[0] : undefined;
    // (on a chair that gives its group there no face, a vinyl's, the mark is what says the configuration: its wedge stays)
    const said = look !== 'solid' && (doc.adj.get(id) ?? []).some((b) => doc.bonds.get(b)!.faceGuessed);
    const ways = sugar.get(id), free = ways || said ? undefined : shaped.get(id)?.map((x): V3 => [x.way.x / L, x.way.y / L, x.z / L]);
    // (and in a fused or bridged ring shown by its depths, where its other bonds leave room in 3-D)
    const deep = ways || free || n3 || look !== 'solid' ? null : freeDeepBonds(doc, id), hand3 = deep && n === 1 ? depthHand(doc, id) : 0;
    // (with a wedge there, drawn by a turn in 3-D, only where the wedge still says the same: else its place on the page is the one the wedge is read by)
    const open = free ?? (deep && (!wedged || (hand3 && wedged === 1 && wedgeKept(doc, a, deep[0], L))) ? deep : null);
    for (let i = 0; i < n; i++) {
      const at = open?.[i] ? inDepth(doc, a, open[i], L) : ways?.[i] ? roomAlong(doc, a, ways[i], L) : n3 ? inSheet(doc, id, n3, L) : kept ? { x: a.x + L * kept.way.x, y: a.y + L * kept.way.y, depth: undefined } : clearPlace(doc, id, L);
      const hand = n === 1 && !ways && !open && !n3 && !kept && look === 'solid' ? handWithHydrogen(doc, id) : 0;
      // (an atom moved along the page for a bond to show takes its hydrogen with it)
      const by = a.nudge;
      const h = doc.addAtom(at.x, at.y, 1, { ...style.atom, ...(at.depth === undefined ? {} : { depth: at.depth, xyz: [at.x - (by?.dx ?? 0), at.y - (by?.dy ?? 0), -at.depth] as [number, number, number], ...(by ? { nudge: { ...by } } : {}) }) });
      doc.addBond(id, h.id, 1, ways?.[i] || free ? 'solid' : kept?.look ?? (i === 0 ? look : 'solid'), style.bond);
      if (hand) keepHand(doc, id, h.id, hand, L);
      // (its depth too, for the next turn in 3-D, where that says the same; and one moved aside for room that would turn the
      // atom over goes where its bond does)
      if (hand3 && (!open || depthHand(doc, id) !== -hand3)) {
        const [x, y, z] = deep![0], p = open ? { x: a.x + L * x, y: a.y + L * y } : { x: doc.atoms.get(h.id)!.x, y: doc.atoms.get(h.id)!.y }, depth = a.depth! + z * L;
        doc.updateAtom(h.id, { ...p, depth, xyz: [p.x - (by?.dx ?? 0), p.y - (by?.dy ?? 0), -depth], ...(by ? { nudge: { ...by } } : {}) });
        if (depthHand(doc, id) !== -hand3) doc.updateAtom(h.id, { depth: undefined, xyz: undefined, nudge: undefined });
      }
      added++;
    }
    if (n && a.hDot) doc.updateAtom(id, { hDot: undefined });
  }
  return added;
}

/**
 * Hide the H atoms that don't matter among these atoms (all, when none are given); when there
 * are none to hide, draw the selected atoms' hydrogens as atoms instead.
 */
export function toggleExplicitHydrogens(doc: Doc, ids: Iterable<number>): { removed: number; added: number } {
  const list = [...ids];
  const gone = removableHydrogens(doc, list);
  if (gone.length) {
    for (const h of gone) doc.removeAtom(h);
    return { removed: gone.length, added: 0 };
  }
  return { removed: 0, added: list.length ? addExplicitHydrogens(doc, list) : 0 };
}
