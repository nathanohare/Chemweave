// What a molfile's drawing says of a structure's isomer that its SMILES and standard InChIKey leave out: which ligands are
// opposite each other on a metal (cisplatin and transplatin, fac and mer), and which way round an allene or a hindered
// biaryl is. Two drawings of one compound must never read as two, so only what a drawing says for sure is told, and two
// are called different only where both say.

import { isMetal } from './elements';
import { axialTags, readMol, type Mol } from './axial';
import { hashLong } from '../long-hash';

/**
 * Metals with four ligands whose places a flat drawing tells: Pd(II), Pt(II), Rh(I), Ir(I) and Au(III) are square planar (Miessler,
 * Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson 2014, §9.3.2 and §10.6). Not nickel, whose NiCl2(PPh3)2 is a tetrahedron.
 */
const SQUARE = new Set([45, 46, 77, 78, 79]);
/** Two bonds of a metal are opposite each other from this angle on, and at right angles in a T within these (degrees). */
const OPPOSITE = 165, RIGHT = [70, 110] as const;
/** A larger structure is not looked at: atoms times rounds. */
const MOST_STEPS = 400_000;

/**
 * Marks of the heavy atoms (and hydrides), the same for atoms the bonds can't tell apart. By elements, isotopes and what is joined
 * alone: a dative bond or a pair of charges, a Kekulé form and a drawn hydrogen are ways of drawing one ligand.
 */
function ligandMarks(m: Mol): string[] | null {
  const counts = m.atoms.map((a, i) => a.z !== 1 || a.iso > 0 || m.nbrs[i].some((n) => isMetal(m.atoms[n.to].z)));
  const next = m.nbrs.map((l) => l.filter((n) => counts[n.to]).map((n) => n.to));
  let now = m.atoms.map((a, i) => (counts[i] ? `${a.z}/${a.iso}` : '')), kinds = new Set(now).size;
  // bounded: each round but the last has more kinds of atom than the one before it, and no more than there are atoms
  for (let left = MOST_STEPS; ;) {
    left -= now.length;
    if (left < 0) return null;
    const was = now;
    now = was.map((w, i) => (w ? hashLong(`${w}(${next[i].map((j) => was[j]).sort().join()})`) : w));
    const n = new Set(now).size;
    if (n <= kinds) return now;
    kinds = n;
  }
}

/** The marks of the ligands opposite each other round a metal, or null where the drawing doesn't show it. */
function opposites(m: Mol, metal: number, marks: readonly string[]): string | null {
  const near = m.nbrs[metal], n = near.length, a = m.atoms[metal];
  if (n !== 6 && !(SQUARE.has(a.z) && (n === 4 || n === 3))) return null;
  const turn = near.map(({ to }) => Math.atan2(m.atoms[to].y - a.y, m.atoms[to].x - a.x));
  const angle = (i: number, j: number) => { const d = Math.abs(turn[i] - turn[j]) * (180 / Math.PI); return d > 180 ? 360 - d : d; };
  const facing = near.map((_, i) => near.flatMap((_x, j) => (j !== i && angle(i, j) >= OPPOSITE ? [j] : [])));
  const single = facing.filter((l) => l.length === 1).length, none = facing.filter((l) => !l.length).length;
  if (single + none !== n || none !== (n === 3 ? 1 : 0)) return null;
  // (three round it are a T only with the third at right angles; round a square one, a four drawn as an X that is almost a line is none)
  const pairs = facing.flatMap((l, i) => (l.length && i < l[0] ? [[i, l[0]]] : []));
  if (n < 6) for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const t = angle(i, j); if (t < OPPOSITE && (n === 3 ? t < RIGHT[0] || t > RIGHT[1] : t < 30)) return null; }
  return pairs.map((p) => p.map((i) => marks[near[i].to]).sort().join('+')).sort().join('&');
}

/**
 * What a molfile's drawing says of its isomer beyond its SMILES and InChIKey, as text for differentIsomers ('' for nothing).
 * Each part is a kind of metal or axis with what is known of each one of that kind, '?' where the drawing doesn't show it.
 */
export function leftOutStereo(molblock: string): string {
  const m = readMol(molblock);
  if (!m) return '';
  const metals = m.atoms.flatMap((a, i) => (isMetal(a.z) && m.nbrs[i].length > 2 ? [i] : [])), axes = axialTags(molblock, [], 'rings');
  if (!metals.length && !axes.atoms.length && !axes.bonds.length) return '';
  const marks = ligandMarks(m);
  if (!marks) return '';
  const kinds = new Map<string, string[]>();
  const say = (kind: string, what: string) => { const l = kinds.get(kind); if (l) l.push(what); else kinds.set(kind, [what]); };
  for (const i of metals) say(marks[i], opposites(m, i, marks) ?? '?');
  for (const [i, l] of axes.atoms) say(marks[i], l);
  for (const [i, j, l] of axes.bonds) say([marks[i], marks[j]].sort().join('-'), l);
  return [...kinds].filter(([, l]) => l.some((x) => x !== '?')).map(([k, l]) => `${k}=${l.sort().join()}`).sort().join(';');
}

/** Whether two structures with one SMILES or InChIKey are surely different isomers, by their leftOutStereo. */
export function differentIsomers(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a === b) return false;
  const other = new Map(b.split(';').map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
  return a.split(';').some((p) => {
    const i = p.indexOf('='), mine = p.slice(i + 1), theirs = other.get(p.slice(0, i));
    return theirs !== undefined && mine !== theirs && !mine.includes('?') && !theirs.includes('?') && mine.split(',').length === theirs.split(',').length;
  });
}
