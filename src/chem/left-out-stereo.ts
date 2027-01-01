// What a molfile's drawing says of a structure's isomer that its SMILES and standard InChIKey leave out: which ligands are
// opposite each other on a metal (cisplatin and transplatin, fac and mer), and which way round an allene or a hindered
// biaryl is. Two drawings of one compound must never read as two, so only what a drawing says for sure is told, and two
// are called different only where both say.

import { isMetal } from './elements';
import { axialTags, readMol, type Mol } from './axial';
import { hashLong } from '../long-hash';

/**
 * Metals whose d8 ions with four ligands are square planar, Pd(II), Pt(II), Rh(I), Ir(I) and Au(III) (Miessler, Fischer and Tarr,
 * Inorganic Chemistry, 5th ed., Pearson 2014, §9.3.2 and §10.6), with the ion's charge. Not nickel, whose NiCl2(PPh3)2 is a tetrahedron.
 */
export const SQUARE_PLANAR: ReadonlyMap<number, number> = new Map([[45, 1], [46, 2], [77, 1], [78, 2], [79, 3]]);
/** Two bonds of a metal are opposite each other from this angle on, and at right angles in a T within these (degrees). */
const OPPOSITE = 165, RIGHT = [70, 110] as const;
/** A larger structure is not looked at (the axes of a long polyphenylene take seconds): atoms, bonds, and atoms times rounds. */
const MOST_ATOMS = 600, MOST_BONDS = 900, MOST_STEPS = 400_000;

/** A molfile without its hydrogen bonds (10), which join no atoms: an oximate's O–H···O makes no chelate of two ligands. */
function readBonded(molblock: string): Mol | null {
  const m = readMol(molblock);
  return m && { ...m, nbrs: m.nbrs.map((l) => l.filter((n) => n.order !== 10)) };
}

/** The hydrogens of a carbon, drawn or not, by its bonds to other atoms; '' for any other atom, and for one on a metal, whose bond can be drawn several ways. */
function carbonH(m: Mol, i: number): number | '' {
  // (a coordination or hydrogen bond, 9 and 10 in a molfile, takes none)
  const a = m.atoms[i], bonds = m.nbrs[i].filter((n) => n.order < 9 && (m.atoms[n.to].z !== 1 || m.atoms[n.to].iso > 0));
  if (a.z !== 6 || bonds.some((n) => isMetal(m.atoms[n.to].z))) return '';
  // (bonds drawn as aromatic: a ring carbon with one hydrogen, or none where a third atom is on it)
  if (bonds.some((n) => n.order > 3)) return Math.max(0, 3 - bonds.length);
  return Math.max(0, 4 - Math.abs(a.charge) - bonds.reduce((t, n) => t + n.order, 0));
}

/**
 * Marks of the heavy atoms (and hydrides), the same for atoms the bonds can't tell apart. By elements, isotopes and what is joined
 * alone, and by the hydrogens on a carbon (propylamine is no allylamine): a dative bond or a pair of charges, a Kekulé form and a
 * drawn hydrogen are ways of drawing one ligand.
 */
function ligandMarks(m: Mol): string[] | null {
  const counts = m.atoms.map((a, i) => a.z !== 1 || a.iso > 0 || m.nbrs[i].some((n) => isMetal(m.atoms[n.to].z)));
  const next = m.nbrs.map((l) => l.filter((n) => counts[n.to]).map((n) => n.to));
  let now = m.atoms.map((a, i) => (counts[i] ? `${a.z}/${a.iso}/${carbonH(m, i)}` : '')), kinds = new Set(now).size;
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

/** Is a metal's ligand atom one end of a side-on ligand or in an η-bonded ring (Cp, Cp*): a carbon of an all-carbon ring of five, or one bonded to another ligand atom? */
function sideOn(m: Mol, metal: number, to: number): boolean {
  const ligands = new Set(m.nbrs[metal].map((n) => n.to)), carbons = (i: number) => m.nbrs[i].flatMap((n) => (m.atoms[n.to].z === 6 ? [n.to] : []));
  if (m.nbrs[to].some((n) => ligands.has(n.to))) return true;
  if (m.atoms[to].z !== 6) return false;
  // (two carbons away on either side and joined there: a ring of five)
  const two = carbons(to).map((a) => new Set(carbons(a).filter((b) => b !== to)));
  return two.some((a, i) => two.some((b, j) => j !== i && [...a].some((x) => !b.has(x) && m.nbrs[x].some((n) => b.has(n.to) && !a.has(n.to)))));
}

/**
 * Does a neutral O, S or Se with a single bond to a metal give a pair, not take an electron: water with both its hydrogens
 * drawn, an ether, a sulfide or a sulfoxide, which have all their bonds without the metal's? Not a hydroxide or a thiolate.
 */
function givesPair(m: Mol, metal: number, i: number): boolean {
  // (a bond to another metal, of a hydroxide or thiolate that bridges two, makes no pair of it)
  const a = m.atoms[i], others = m.nbrs[i].filter((n) => n.to !== metal && n.order < 9 && !isMetal(m.atoms[n.to].z));
  // (a sulfoxide drawn S⁺–O⁻ is one drawn S=O)
  const oxide = a.z !== 8 && a.charge === 1 && others.some((n) => m.atoms[n.to].z === 8 && m.atoms[n.to].charge === -1);
  if ((a.charge !== 0 && !oxide) || ![8, 16, 34].includes(a.z)) return false;
  // (the two bonds of a thiophene's S or a furan's O in its ring, drawn aromatic, are single)
  const used = others.reduce((t, n) => t + (n.order === 4 ? 1 : n.order), 0) + (oxide ? 1 : 0);
  return used >= 2 && used % 2 === 0;
}

/**
 * Is an N on a metal the end of an azide, an isothiocyanate or an isocyanate, M–N=N⁺=N⁻, M–N⁻–N⁺≡N or M–N=C=S, which takes an electron?
 * (An imine, or a diazoalkane M–N=N⁺=CR2, gives a pair.)
 */
function pseudohalide(m: Mol, metal: number, i: number): boolean {
  const on = m.nbrs[i].filter((n) => n.to !== metal), far = on.length === 1 ? m.nbrs[on[0].to].filter((n) => n.to !== i) : [];
  // (the far end carries nothing, or another metal it bridges to: a thiocyanate's S on a second metal
  // still takes one electron from this one, as the N-bound end of a lone one does)
  if (far.length !== 1 || m.nbrs[far[0].to].some((n) => n.to !== on[0].to && !isMetal(m.atoms[n.to].z))) return false;
  if (m.nbrs[far[0].to].length > 2) return false;
  const mid = m.atoms[on[0].to].z, end = m.atoms[far[0].to].z;
  if (!(mid === 7 && end === 7) && !(mid === 6 && [8, 16, 34].includes(end))) return false;
  const { charge } = m.atoms[i];
  return (charge === 0 && on[0].order === 2 && far[0].order === 2) || (charge === -1 && on[0].order === 1 && far[0].order === 3 && mid === 7);
}

/** Is a metal with three or four ligands its square planar d8 ion, by its charge and the ligands that surely take an electron each (a halide, a hydride, an alkyl, an O or S, an azide)? */
function squarePlanar(m: Mol, metal: number): boolean {
  const { z, charge } = m.atoms[metal], ion = SQUARE_PLANAR.get(z);
  const takes = new Set(m.nbrs[metal].filter(({ to, order }) => {
    const x = m.atoms[to].z;
    // (no carbonyl, isocyanide or carbene, also one drawn with a single bond between its two nitrogens: an N-heterocyclic carbene gives a pair)
    if (x === 6 && m.nbrs[to].filter((n) => n.to !== metal && m.atoms[n.to].z === 7).length === 2) return false;
    if (order !== 1 || givesPair(m, metal, to)) return false;
    if ([1, 8, 9, 16, 17, 34, 35, 53].includes(x)) return true;
    if (x === 7) return pseudohalide(m, metal, to);
    if (x !== 6) return false;
    // (a cyanide, whose N has nothing else on it, an alkynyl and a vinyl with no other group on its carbon take one electron too; CO and CNR give a pair)
    const pi = m.nbrs[to].find((n) => n.to !== metal && (n.order === 3 || n.order === 2)), far = pi && m.atoms[pi.to];
    if (!pi || !far) return true;
    if (far.z === 6) return m.atoms[to].charge === 0;
    if (pi.order === 3) return far.z === 7 && far.charge === 0 && m.atoms[to].charge === 0 && m.nbrs[pi.to].length === 1;
    return m.nbrs[to].length !== 2;
  }).map(({ to }) => to));
  // (a pair given to the metal may be drawn as a pair of charges instead of a line: the plus on a
  // ligand says it gave the pair, whether the minus is on the metal, Pt2−(NH3+)2Cl2, or the complex
  // is a cation and the metal is drawn without one, [Pt(NH3+)2(py+)2]2+)
  // (each ligand once: the O of an aqua ligand drawn O+ is counted by its line already; and a plus with its minus beside it,
  // a nitro's N+, is the ligand's own and says nothing about the pair: such a ligand, NO2 or NH2BH3, takes an electron as a halide does)
  const plus = m.nbrs[metal].reduce((n, { to, order }) => {
    // (a sulfoxide drawn S⁺–O⁻ gives its pair: givesPair)
    if (order !== 1 || takes.has(to) || !(m.atoms[to].charge > 0) || givesPair(m, metal, to)) return n;
    const beside = m.nbrs[to].reduce((t, x) => t + (x.to !== metal ? Math.min(0, m.atoms[x.to].charge) : 0), 0);
    return n + (beside < 0 ? 1 : 0) + Math.max(0, m.atoms[to].charge + beside);
  }, 0);
  return ion !== undefined && takes.size + charge + plus === ion;
}

/** The marks of the ligands opposite each other round a metal, or null where the drawing doesn't show it. */
function opposites(m: Mol, metal: number, marks: readonly string[]): string | null {
  const near = m.nbrs[metal], n = near.length, a = m.atoms[metal];
  if (n !== 6 && !((n === 4 || n === 3) && squarePlanar(m, metal))) return null;
  if (near.some(({ to }) => sideOn(m, metal, to))) return null;
  const turn = near.map(({ to }) => Math.atan2(m.atoms[to].y - a.y, m.atoms[to].x - a.x));
  const angle = (i: number, j: number) => { const d = Math.abs(turn[i] - turn[j]) * (180 / Math.PI); return d > 180 ? 360 - d : d; };
  // (six as a flat hexagon with no wedge is how a structure read from a SMILES or a name is laid out, whichever isomer it is)
  if (n === 6 && !near.some((l) => [1, 6].includes(m.bonds[l.bond].stereo)) && near.every((_, i) => near.filter((_x, j) => j !== i && Math.abs(angle(i, j) - 60) <= 8).length === 2)) return null;
  const facing = near.map((_, i) => near.flatMap((_x, j) => (j !== i && angle(i, j) >= OPPOSITE ? [j] : [])));
  const single = facing.filter((l) => l.length === 1).length, none = facing.filter((l) => !l.length).length;
  if (single + none !== n || none !== (n === 3 ? 1 : 0)) return null;
  // (three are a T only with the third at right angles to both; four drawn almost on one line show nothing)
  if (n < 6) for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const t = angle(i, j); if (t < OPPOSITE && (n === 3 ? t < RIGHT[0] || t > RIGHT[1] : t < 30)) return null; }
  const pairs = facing.flatMap((l, i) => (l.length && i < l[0] ? [[i, l[0]]] : []));
  return pairs.map((p) => p.map((i) => marks[near[i].to]).sort().join('+')).sort().join('&');
}

/**
 * What a molfile's drawing says of its isomer beyond its SMILES and InChIKey, as text for differentIsomers ('' for nothing).
 * Each part is a kind of metal or axis with what is known of each one of that kind, '?' where the drawing doesn't show it.
 */
export function leftOutStereo(molblock: string): string {
  const m = readBonded(molblock);
  if (!m || m.atoms.length > MOST_ATOMS || m.bonds.length > MOST_BONDS) return '';
  const metals = m.atoms.flatMap((a, i) => (isMetal(a.z) && m.nbrs[i].length > 2 ? [i] : [])), axes = axialTags(molblock, [], 'rings');
  if (!metals.length && !axes.atoms.length && !axes.bonds.length) return '';
  const marks = ligandMarks(m);
  if (!marks) return '';
  const kinds = new Map<string, string[]>();
  const say = (kind: string, what: string) => { const l = kinds.get(kind); if (l) l.push(what); else kinds.set(kind, [what]); };
  // (one that its chelate rings leave a single isomer says 'one', however it is drawn: its kind still tells S-bound DMSO from O-bound)
  for (const i of metals) say(marks[i], (m.nbrs[i].length === 4 || m.nbrs[i].length === 6) && oneByChelates(m, i, marks) ? 'one' : opposites(m, i, marks) ?? '?');
  for (const [i, l] of axes.atoms) say(marks[i], l);
  const ends = (i: number, j: number) => [marks[i], marks[j]].sort().join('-');
  for (const [i, j, l] of axes.bonds) say(ends(i, j), l);
  // (the axes like one of these that the drawing says nothing of: another drawing may show those instead)
  if (axes.atoms.length) m.atoms.forEach((_, i) => { if (kinds.has(marks[i]) && !isMetal(m.atoms[i].z) && !axes.atoms.some((x) => x[0] === i)) say(marks[i], '?'); });
  if (axes.bonds.length) m.bonds.forEach(({ a, b }) => { const k = ends(a, b); if (kinds.has(k) && !axes.bonds.some(([i, j]) => (i === a && j === b) || (i === b && j === a))) say(k, '?'); });
  return [...kinds].filter(([, l]) => l.some((x) => x !== '?')).map(([k, l]) => `${k}=${l.sort().join()}`).sort().join(';');
}

/** Whether a leftOutStereo tells of a metal or axis that has another isomer: not of one that its chelate rings leave a single one. */
export const tellsIsomer = (tag: string): boolean => tag.split(';').some((p) => p !== '' && !p.slice(p.indexOf('=') + 1).split(',').every((l) => l === 'one' || l === '?'));

/** Whether two structures with one SMILES or InChIKey are surely different isomers, by their leftOutStereo. */
export function differentIsomers(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a === b) return false;
  const other = new Map(b.split(';').map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
  return a.split(';').some((p) => {
    const i = p.indexOf('='), mine = p.slice(i + 1), theirs = other.get(p.slice(0, i));
    return theirs !== undefined && mine !== theirs && !mine.includes('?') && !theirs.includes('?') && mine.split(',').length === theirs.split(',').length;
  });
}

/**
 * A drawing's leftOutStereo without the metals whose ligands leave one isomer however they are drawn, [Co(NH3)6]3+ or
 * Pt(NH3)3Cl+: '' where nothing is left. Two drawings with one SMILES and one of these are the same as far as they show.
 */
export function isomerShown(tag: string | undefined): string {
  if (!tag) return '';
  const one = (l: string): boolean => {
    const ligands = l.split(/[&+]/), most = Math.max(...ligands.map((x) => ligands.filter((y) => y === x).length));
    return l.includes('+') && most >= (ligands.length === 6 ? 5 : ligands.length === 4 ? 3 : Infinity);
  };
  return tag.split(';').filter((p) => !p.slice(p.indexOf('=') + 1).split(',').every((l) => l === '?' || one(l))).join(';');
}

/**
 * Does a molfile have a metal that could be either of two isomers, cis or trans, fac or mer, whose drawing doesn't show which: a square planar
 * one with no ligand of its four there three times, or one with six and none there five times, drawn crooked or as a hexagon? Not one
 * whose chelate rings leave it one isomer, as ethylenediamine beside ligands all alike; two of glycinate have two.
 */
export function unshownIsomer(molblock: string): boolean {
  const m = readBonded(molblock);
  if (!m || m.atoms.length > MOST_ATOMS || m.bonds.length > MOST_BONDS) return false;
  const metals = m.atoms.flatMap((a, i) => (isMetal(a.z) && (m.nbrs[i].length === 4 || m.nbrs[i].length === 6) ? [i] : []));
  const marks = metals.length ? ligandMarks(m) : null;
  if (!marks) return false;
  return metals.some((i) => {
    const near = m.nbrs[i], n = near.length;
    if ((n === 4 && !squarePlanar(m, i)) || near.some(({ to }) => sideOn(m, i, to)) || opposites(m, i, marks) !== null) return false;
    const counts = new Map<string, number>();
    for (const { to } of near) counts.set(marks[to], (counts.get(marks[to]) ?? 0) + 1);
    if (Math.max(...counts.values()) > n - 2) return false;
    return !oneByChelates(m, i, marks);
  });
}
/**
 * Do the chelate rings of a metal with four or six ligands leave it one isomer: one chelate with two donors alike beside ligands all alike,
 * [Co(en)(NH3)4]³⁺ or PtCl2(en), or, in a square, three or four donors of one ligand, a salen's?
 */
function oneByChelates(m: Mol, i: number, marks: readonly string[]): boolean {
  const near = m.nbrs[i], pairs = near.flatMap(({ to }, k) => near.slice(k + 1).filter((x) => joinedOffMetal(m, i, to, x.to)).map((x) => [to, x.to]));
  if (!pairs.length) return false;
  const [ring] = pairs, others = near.map(({ to }) => to).filter((to) => !ring.includes(to)), alike = (atoms: number[]) => atoms.every((k) => marks[k] === marks[atoms[0]]);
  if (near.length === 4) return !(new Set(pairs.flat()).size === 2 * pairs.length && !alike(ring) && !alike(others));
  // (six with one chelate ring and four ligands alike leave one isomer whether the ring's two donors are
  // alike or not: the ring must lie across two neighboring places, and every other place holds the same
  // ligand, so [Co(gly)(NH3)4]²⁺ has one form as [Co(en)(NH3)4]³⁺ has)
  return pairs.length === 1 && alike(others);
}

/**
 * Are two donors of a metal joined to each other by a chain of up to four atoms, a chelate ring of up to
 * seven? A chain through another metal counts: a bridging one holds its two donors side by side as a
 * chelate ring does, and a ligand's own backbone may hold a metal, as a ferrocene diphosphine's does.
 */
function joinedOffMetal(m: Mol, metal: number, from: number, to: number): boolean {
  const seen = new Set([metal, from]);
  let at = [from];
  for (let step = 0; step < 5 && at.length; step++) {
    at = at.flatMap((k) => m.nbrs[k].flatMap((n) => (seen.has(n.to) ? [] : [(seen.add(n.to), n.to)])));
    if (at.includes(to)) return true;
  }
  return false;
}
