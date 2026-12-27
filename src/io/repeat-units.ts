// The repeat groups of Ketcher and Marvin files, drawn as this program's own. Both files list a
// group's atoms and say how many times it is there (a multiple group) or what it is labeled (a
// structural repeat unit's n), and neither says where its brackets are: they are worked out here,
// so that each pair encloses exactly the group's atoms, as a repeat group here is the atoms its
// brackets enclose (src/chem/polymer.ts). No unit is ever drawn out on reading, whatever the count.

import { Doc } from '../model';
import { repeatGroups } from '../chem/polymer';
import { soundLengths } from './far-places';
import type { FMol, FScene } from './chem-formats';

/** A repeat group as a Ketcher or Marvin file lists it: its atoms (-1 for one the file hasn't got) and its count or label. */
export interface RepeatUnit { atoms: number[]; label: string; /** A multiple group, whose label is a count. */ multiple?: boolean; /** Joined to the next one head-to-head, or either way round (HH, EU), which a drawing's brackets don't say. */ otherWay?: boolean }

/** The most repeat groups of one file drawn with their brackets; the rest are said, as those that can't be drawn are. */
export const MAX_REPEAT_UNITS = 200;
/** The longest label kept for a repeat unit. */
const MAX_UNIT_LABEL = 40;

/**
 * A group's label as its bracket shows it: a multiple group's count as a plain whole number, a
 * repeat unit's label (n when the file gives none). Null for a count that is none (0, -3, 2.5, a
 * number too large to be exact), which no bracket could say.
 */
function unitLabel(u: RepeatUnit): string | null {
  const t = u.label.trim();
  if (!u.multiple) return t.length > MAX_UNIT_LABEL ? null : t || 'n';
  const n = /^\d{1,16}$/.test(t) ? Number(t) : 0;
  return n >= 1 && Number.isSafeInteger(n) ? String(n) : null;
}

/** The abbreviations to contract, less those a repeat group cuts or lies in: the label would hide the group and its count. */
export function clearOfUnits<T extends { atoms: number[] }>(groups: T[], units: readonly RepeatUnit[] | undefined): T[] {
  if (!units?.length || !groups.length) return groups;
  const sets = units.map((u) => new Set(u.atoms));
  return groups.filter((g) => sets.every((s) => { const n = g.atoms.reduce((t, k) => t + (s.has(k) ? 1 : 0), 0); return n === 0 || n === g.atoms.length; }));
}

/** How many of the molecule's bonds join each group's atoms to the rest. */
function crossingBonds(m: FMol, groups: readonly RepeatUnit[]): number[] {
  const at = new Map<number, number[]>();
  for (const b of m.bonds) for (const [p, q] of [[b.a, b.b], [b.b, b.a]]) { const l = at.get(p); if (l) l.push(q); else at.set(p, [q]); }
  return groups.map((g) => {
    const own = new Set(g.atoms);
    let n = 0;
    for (const k of own) for (const o of at.get(k) ?? []) if (!own.has(o)) n++;
    return n;
  });
}

/**
 * The bonds that may join a multiple group to the rest: two, the units end to end, or none, a whole
 * molecule. Any other number has no meaning Ketcher or RDKit's Marvin reader gives it (RDKit refuses
 * the file), so none is read or written.
 */
const twoOrNone = (u: RepeatUnit, crossing: number) => !u.multiple || crossing === 2 || crossing === 0 || Number(u.label) === 1;

/** The highest count, and the only labels, a Ketcher file's schema allows (Ketcher, ket/schema.json: MUL `mul` 1 to 1000, SRU `subscript` ^[a-zA-Z]$). */
export const KET_MAX_COUNT = 1000;
const KET_LABEL = /^[a-zA-Z]$/;

/** Which of a molecule's repeat groups a Ketcher (`ket`) or Marvin file can hold; one it can't is written as one unit, and said. */
export function unitsFit(m: FMol, format: 'ket' | 'mrv'): boolean[] {
  const units = m.units ?? [], crossing = crossingBonds(m, units);
  return units.map((u, i) => unitLabel(u) !== null && twoOrNone(u, crossing[i])
    && (format !== 'ket' || (u.multiple ? Number(u.label) <= KET_MAX_COUNT : KET_LABEL.test(u.label))));
}

type Placed = { mol: FMol; atoms: Set<number>; label: string; /** How many groups are nested in it, and it in, at the deepest. */ under: number; over: number; within: Placed[]; otherWay?: boolean; brackets?: [number, number, number, number][] };

/**
 * Gives each molecule of a scene read from a Ketcher or Marvin file the brackets of its repeat
 * groups (FMol.repeats, from FMol.units). A group that names an atom the file hasn't got, whose
 * count is no whole number, that is a multiple group joined to the rest by other than two bonds or
 * none, that partly overlaps another or repeats its atoms, or that no pair of
 * brackets can enclose without other atoms gets none and is counted (FMol.unitsLeft), for the note.
 */
export function placeRepeatUnits(scene: FScene, /** How many groups may still be drawn, in all its molecules together. */ room = { left: MAX_REPEAT_UNITS }): FScene {
  if (!scene.mols.some((m) => m.units?.length)) return scene;
  // (a file whose y goes down, Chem4Word's: placed as one whose y goes up, or the brackets' lips would face out)
  if (scene.yDown) {
    const turnAtoms = () => { for (const m of scene.mols) for (const a of m.atoms) a.y = -a.y; };
    turnAtoms();
    placeRepeatUnits({ ...scene, yDown: false }, room);
    turnAtoms();
    for (const m of scene.mols) for (const r of m.repeats ?? []) r.brackets = r.brackets.map(([x1, y1, x2, y2]) => [x1, -y1, x2, -y2]);
    return scene;
  }
  // (a reaction with no arrow of its own is laid out afresh by sceneToDoc, its molecules side by
  // side: each is looked at alone, as they can lie on top of one another in the file)
  if (scene.mols.length > 1 && !scene.arrows.length && scene.mols.some((m) => m.role)) {
    for (const m of scene.mols) placeRepeatUnits({ ...scene, mols: [m] }, room);
    return scene;
  }
  const groups: Placed[] = [];
  const left = (m: FMol) => { m.unitsLeft = (m.unitsLeft ?? 0) + 1; };
  for (const m of scene.mols) {
    const units = m.units ?? [];
    delete m.units;
    // (each atom's groups accepted so far, the smallest first: nested or apart, never across one another)
    const holds = new Map<number, Placed[]>();
    const joins = new Map(crossingBonds(m, units).map((n, i) => [units[i], n]));
    for (const u of [...units].sort((p, q) => p.atoms.length - q.atoms.length)) {
      const atoms = new Set(u.atoms);
      const label = unitLabel(u);
      if (label === null || !twoOrNone(u, joins.get(u)!) || !atoms.size || room.left <= 0 || [...atoms].some((k) => !m.atoms[k])) { left(m); continue; }
      const shared = new Map<Placed, number>();
      for (const k of atoms) for (const g of holds.get(k) ?? []) shared.set(g, (shared.get(g) ?? 0) + 1);
      if ([...shared].some(([g, n]) => n !== g.atoms.size || n === atoms.size)) { left(m); continue; }
      const inner = [...shared.keys()];
      const it: Placed = { mol: m, atoms, label, under: inner.reduce((t, g) => Math.max(t, g.under + 1), 0), over: 0, within: inner, ...(u.otherWay ? { otherWay: true } : {}) };
      for (const k of atoms) { const l = holds.get(k); if (l) l.push(it); else holds.set(k, [it]); }
      groups.push(it);
      room.left--;
    }
  }
  // (from the outermost in: how many groups lie round each)
  for (const g of [...groups].reverse()) for (const h of g.within) h.over = Math.max(h.over, g.over + 1);
  const L = usualBond(scene);
  for (const g of groups) g.brackets = bracketsRound(scene, g, L) ?? undefined;
  // (checked as the drawing will read them: each bracket paired with its own, round its own atoms.
  // One that isn't is left out, and the rest looked at again)
  let kept = groups.filter((g) => g.brackets);
  for (let pass = 0; pass < 4 && kept.length; pass++) {
    const good = readBack(scene, kept);
    if (good.length === kept.length) break;
    kept = pass === 3 ? [] : good;
  }
  const drawn = new Set(kept);
  for (const g of groups) {
    if (drawn.has(g)) (g.mol.repeats ??= []).push({ brackets: g.brackets!, label: g.label, ...(g.otherWay ? { otherWay: true } : {}) });
    else left(g.mol);
  }
  return scene;
}

/** The scene's middle bond length. */
function usualBond(scene: FScene): number {
  const ls = soundLengths(scene.mols.flatMap((m) => m.bonds.map((b) => Math.hypot(m.atoms[b.a].x - m.atoms[b.b].x, m.atoms[b.a].y - m.atoms[b.b].y))).filter((l) => l > 1e-6));
  return ls[ls.length >> 1] || scene.unit || 1;
}

/** The slants tried for a pair of brackets, upright first, in degrees. */
const SLANTS = [0, 90, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75];

/**
 * A pair of brackets round a group's atoms and no others, [left, right] as x1, y1, x2, y2 with
 * their lips facing, or null when no pair at any slant tried encloses just them. One that a
 * chain's two bonds cross one on each side is taken before any other.
 */
function bracketsRound(scene: FScene, g: Placed, L: number): [number, number, number, number][] | null {
  const m = g.mol;
  const inner = [...g.atoms].map((k) => m.atoms[k]);
  const crossing: { p: { x: number; y: number }; q: { x: number; y: number } }[] = [];
  for (const b of m.bonds) {
    const a = g.atoms.has(b.a), c = g.atoms.has(b.b);
    if (a !== c) crossing.push(a ? { p: m.atoms[b.a], q: m.atoms[b.b] } : { p: m.atoms[b.b], q: m.atoms[b.a] });
  }
  // (a nested group's brackets stand inside those round it: the gap from the atoms to the next ones shared out)
  const out = 0.7 * L * (g.under + 1) / (g.under + g.over + 2), up = L * (0.5 + 0.12 * Math.min(g.under, 4));
  // (the atoms near enough to be in the way at any slant, looked for once and not again for each)
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of inner) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const mid = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, reach = 1.5 * Math.hypot(x2 - x1, y2 - y1) + 2 * (out + up + L);
  const others: { x: number; y: number }[] = [];
  for (const o of scene.mols) o.atoms.forEach((p, k) => { if ((o !== m || !g.atoms.has(k)) && Math.abs(p.x - mid.x) < reach && Math.abs(p.y - mid.y) < reach) others.push(p); });
  let best: { score: number; at: [number, number, number, number][] } | null = null;
  // (the chain's own direction too, for one drawn at another slant)
  const slants = [...SLANTS];
  if (crossing.length === 2) {
    const t = Math.atan2(crossing[1].q.y - crossing[0].q.y, crossing[1].q.x - crossing[0].q.x) * 180 / Math.PI;
    slants.splice(1, 0, t > 90 ? t - 180 : t <= -90 ? t + 180 : t);
  }
  for (const deg of slants) {
    const ux = Math.cos(deg * Math.PI / 180), uy = Math.sin(deg * Math.PI / 180);
    const U = (p: { x: number; y: number }) => p.x * ux + p.y * uy, V = (p: { x: number; y: number }) => p.y * ux - p.x * uy;
    let u1 = Infinity, u2 = -Infinity, v1 = Infinity, v2 = -Infinity;
    for (const p of inner) { const u = U(p), v = V(p); u1 = Math.min(u1, u); u2 = Math.max(u2, u); v1 = Math.min(v1, v); v2 = Math.max(v2, v); }
    const near: { u: number; v: number }[] = [];
    const gap = 0.05 * L;
    for (const p of others) {
      const u = U(p), v = V(p);
      if (u > u1 - out - gap && u < u2 + out + gap && v > v1 - up - gap && v < v2 + up + gap) near.push({ u, v });
    }
    for (const [s, t] of [[1, 1], [0.7, 1], [1, 0.6], [0.7, 0.6], [0.4, 0.6], [0.4, 0.3]]) {
      const a = u1 - out * s, b = u2 + out * s, c = v1 - up * t, d = v2 + up * t;
      if (near.some((p) => p.u > a - gap && p.u < b + gap && p.v > c - gap && p.v < d + gap)) continue;
      // (which spine each bond out of the group crosses: -1 the left, 1 the right, 0 neither, over the top or bottom)
      const side = crossing.map(({ p, q }) => {
        const pu = U(p), pv = V(p), qu = U(q), qv = V(q);
        const at = qu < a ? a : qu > b ? b : null;
        if (at === null) return 0;
        const v = pv + (qv - pv) * (at - pu) / (qu - pu);
        return v > c && v < d ? (at === a ? -1 : 1) : 0;
      });
      const score = side.filter((x) => !x).length + (side.length === 2 && side[0] === side[1] ? 1 : 0);
      if (best && score >= best.score) continue;
      const P = (u: number, v: number): [number, number] => [u * ux - v * uy, u * uy + v * ux];
      best = { score, at: [[...P(a, c), ...P(a, d)], [...P(b, d), ...P(b, c)]] };
      if (!score) return best.at;
    }
  }
  return best?.at ?? null;
}

/** The groups whose brackets, all drawn together, enclose just their own atoms as a drawing's repeat groups are read. */
function readBack(scene: FScene, groups: Placed[]): Placed[] {
  const doc = new Doc();
  const shapeOf = new Map<Placed, number>();
  const idsOf = new Map<FMol, number[]>();
  doc.bulk(() => {
    // (the drawing's y goes down, the file's up)
    for (const m of scene.mols) idsOf.set(m, m.atoms.map((a) => doc.addAtom(a.x, -a.y).id));
    for (const [i, g] of groups.entries()) g.brackets!.forEach(([x1, y1, x2, y2], k) => {
      const s = doc.addShape({ kind: 'bracket', bracket: 'square', x1, y1: -y1, x2, y2: -y2, bracketPair: i + 1, ...(k ? { repeat: g.label } : {}) });
      if (k) shapeOf.set(g, s.id);
    });
  });
  const read = new Map(repeatGroups(doc).map((r) => [r.label.id, r]));
  return groups.filter((g) => {
    const r = read.get(shapeOf.get(g)!);
    if (!r || r.inner.length !== g.atoms.size) return false;
    const own = new Set(r.inner), ids = idsOf.get(g.mol)!;
    return [...g.atoms].every((k) => own.has(ids[k]));
  });
}
