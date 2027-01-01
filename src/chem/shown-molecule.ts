// Whether a structure stays the same molecule when its depths are taken away (Flatten): the configurations the
// chemistry engine is shown, before and after. A drawing turned in perspective and seen nearly edge-on is shown to the
// engine opened out (molfile.ts), so its own picture doesn't tell what it is read as.

import type { BondDisplay, Doc } from '../model';
import { readMolfile, type FMol } from '../io/chem-formats';
import { ranksFor } from './axis-keep';
import { axisSenses, readMol } from './axial';
import { toMolfile, type MolExport } from './molfile';
import { isMetal } from './elements';
import { det3, type V3 } from './perspective';
import { stereocentresWithLabels, turnedDisplay } from './stereo';
import { drawnCisRing } from './stereo-ring';

/** The least of a center's volume, or of the sine of the angle at a double bond, that shows which way round it is. */
const CLEAR = 0.05;
/** What it takes for the engine to be sure to read it too: it reads nothing where the bonds are nearly in a line. */
const SURE = 0.12;
/** A bond this much shorter than the longest, one seen end on, has no direction the engine goes by. */
const SHORT = 0.05;
/** The same for a center drawn with four bonds, and the cosine of the least angle between two of them (12°): the engine is surer of three. */
const SHORT_OF_FOUR = 0.1, APART = Math.cos(Math.PI / 15);

/**
 * Which way round a center, a double bond or an axis is (1 or −1), whether the engine is sure to read it, and where its atoms are written.
 * `marks`: the stereo bonds that alone show it, as no ring's shape does: a center in a label (CHMe in a ring), and an axis.
 */
interface Shown { way: number; sure: boolean; picture: string; marks?: [bond: number, look: BondDisplay][] }

/** The atoms of a molfile told apart by what is on them, each round by their neighbors' (as possibleStereocentres does): two like groups have one class. */
function likeAtoms(mol: FMol): number[] {
  const near: [number, number][][] = mol.atoms.map(() => []);
  const unsaturated = new Set(mol.bonds.flatMap((b) => (b.order > 1 ? [b.a, b.b] : [])));
  /** Whether a bond is in a ring: its ends are joined without it. */
  const inRing = (bond: FMol['bonds'][number]): boolean => {
    const seen = new Set([bond.a]), reached = [bond.a];
    for (const at of reached) for (const n of joined[at]) if (!seen.has(n) && !(at === bond.a && n === bond.b)) { seen.add(n); reached.push(n); }
    return seen.has(bond.b);
  };
  const joined: number[][] = mol.atoms.map(() => []);
  for (const b of mol.bonds) { joined[b.a].push(b.b); joined[b.b].push(b.a); }
  // (a hydrogen written out is like one that isn't, and a bond of a conjugated ring may be single or double in another form)
  const drawn = (i: number) => mol.atoms[i].sym !== 'H' || !!mol.atoms[i].iso;
  for (const b of mol.bonds) if (drawn(b.a) && drawn(b.b)) {
    const order = unsaturated.has(b.a) && unsaturated.has(b.b) && inRing(b) ? 0 : b.order;
    near[b.a].push([b.b, order]);
    near[b.b].push([b.a, order]);
  }
  const number = (keys: string[]) => { const m = new Map<string, number>(); return keys.map((k) => { if (!m.has(k)) m.set(k, m.size); return m.get(k)!; }); };
  let cls = number(mol.atoms.map((a, i) => `${a.sym}|${a.charge ?? 0}|${a.iso ?? 0}|${a.rad ?? 0}|${near[i].length}`));
  // (each round but the last tells more of them apart)
  for (let round = 0, count = new Set(cls).size; round < mol.atoms.length; round++) {
    cls = number(cls.map((c, i) => `${c}|${near[i].map(([j, o]) => `${o}:${cls[j]}`).sort().join(';')}`));
    const now = new Set(cls).size;
    if (now === count) break;
    count = now;
  }
  return cls;
}

/**
 * The configurations these atoms have as the chemistry engine is shown them: for each stereocenter its handedness, for each
 * double bond (or chain of three, a butatriene's) whether its two first neighbors are on one side (1) or across (−1), and for each
 * chiral axis (an allene's, a biaryl's, an alkylidenecyclohexane's) which way round it is. With them, which atom of a label
 * between two bonds each of the two is on, as CH(OH)CH2 is read the other way round where its bonds change sides. What the picture can't say
 * is left out, and so is a double bond in a small ring or a porphyrin's, or with two like groups on one end.
 */
function configurations(doc: Doc, atoms: readonly number[]): Map<string, Shown> {
  const out = new Map<string, Shown>(), { molblock, map, owners, bondAt } = toMolfile(doc, atoms), mol = readMolfile(molblock);
  if (!mol) return out;
  const centers = stereocentresWithLabels(doc, atoms, true), within = new Set(atoms);
  const near: { to: number; order: number; up: number }[][] = mol.atoms.map(() => []);
  let longest = 0;
  for (const b of mol.bonds) {
    const up = b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? -1 : 0, p = mol.atoms[b.a], q = mol.atoms[b.b];
    near[b.a].push({ to: b.b, order: b.order, up });
    near[b.b].push({ to: b.a, order: b.order, up: 0 });
    longest = Math.max(longest, Math.hypot(p.x - q.x, p.y - q.y));
  }
  // (by the drawing's own atoms, so that the order they are listed in says nothing)
  for (const l of near) l.sort((p, q) => owners[p.to] - owners[q.to] || p.to - q.to);
  const marks = marksOf(doc, bondAt);
  // (an atom of a label by the drawn atom the label is on and its place in the label)
  const count = new Map<number, number>();
  const name = owners.map((o) => { const k = count.get(o) ?? 0; count.set(o, k + 1); return k ? `${o}.${k}` : `${o}`; });
  // (two atoms of it with the same atoms about them, those of CH2CH2, are one)
  const inLabel = (at: number): string => {
    const out: string[] = [], seen = new Set([at]);
    for (let shell = [at]; shell.length;) {
      out.push(shell.map((i) => `${mol.atoms[i].sym}${mol.atoms[i].charge ?? 0}${mol.atoms[i].iso ?? ''}`).sort().join());
      // bounded: each atom is in one shell
      shell = shell.flatMap((i) => near[i].filter((n) => owners[n.to] === owners[at] && !seen.has(n.to) && seen.add(n.to)).map((n) => n.to));
    }
    return out.join(';');
  };
  for (const [id, [a, b]] of bondAt) for (const at of [a, b]) if (count.get(owners[at])! > 1) out.set(`${id}:${owners[at]}:${inLabel(at)}`, { way: 1, sure: true, picture: '' });
  const from = (i: number, j: number) => { const p = mol.atoms[i], q = mol.atoms[j], x = q.x - p.x, y = q.y - p.y, l = Math.hypot(x, y); return { x: x / (l || 1), y: y / (l || 1), length: l / (longest || 1), short: l < SHORT * longest, at: `${x.toFixed(3)},${y.toFixed(3)}` }; };
  let like: number[] | null = null;
  // (possibleStereocentres has no boron, tin or metal, which the engine reads a configuration for when all their groups differ)
  const other = (i: number): boolean => {
    const z = doc.atoms.get(map[i])?.z ?? 0;
    if ((z !== 5 && !isMetal(z)) || !near[i].some((n) => n.up)) return false;
    const cls = (like ??= likeAtoms(mol));
    return new Set(near[i].map((n) => cls[n.to])).size === near[i].length;
  };
  near.forEach((l, i) => {
    if (!(centers.has(owners[i]) || other(i)) || l.length < 3 || l.length > 4 || !l.some((n) => n.up)) return;
    const to = l.map((n) => from(i, n.to)), v = to.map((d, k): V3 => [d.x, d.y, l[k].up]);
    // (four are not surely read with one seen nearly end on, or two nearly on each other)
    const plain = v.length === 3 || !to.some((d, k) => d.length < SHORT_OF_FOUR || to.some((e, m) => m < k && d.x * e.x + d.y * e.y > APART));
    const spans = (w: V3[]) => { const off = (p: V3): V3 => [p[0] - w[0][0], p[1] - w[0][1], p[2] - w[0][2]]; return w.length === 3 ? det3(w[0], w[1], w[2]) : det3(off(w[1]), off(w[2]), off(w[3])); };
    const volume = spans(v), size = Math.abs(volume);
    // (two wedges that each say another thing alone say nothing: which of them the engine goes by isn't known)
    const lifted = l.flatMap((n, k) => (n.up ? [k] : []));
    if (l.length === 4 && lifted.length > 1 && lifted.some((k) => spans(v.map((p, m): V3 => [p[0], p[1], m === k ? p[2] : 0])) * volume <= 0)) return;
    // (four bonds span twice the volume of three)
    if (size >= CLEAR) out.set(name[i], { way: Math.sign(volume), sure: plain && size >= SURE * (v.length - 2) && !to.some((d) => d.short), picture: to.map((d, k) => `${d.at},${l[k].up}`).join(' '),
      ...(count.get(owners[i])! > 1 ? { marks: marks(l.flatMap((n) => (n.up ? [[i, n.to] as [number, number]] : []))) } : {}) });
  });
  // (a chain of double bonds from its first atom to its last, once: an odd number of them is cis or trans as one is, IUPAC Gold Book, "cumulenes")
  const chainFrom = (b: FMol['bonds'][number]): [number, number, number] | null => {
    const beyond = (at: number, past: number) => (near[at].length === 2 ? near[at].find((n) => n.to !== past && n.order === 2)?.to : undefined);
    const starts = [[b.a, b.b], [b.b, b.a]].filter(([at, next]) => beyond(at, next) === undefined);
    if (starts.length === 2) return [b.a, b.b, 1];
    if (!starts.length) return null;
    let [[first, at]] = starts, past = first, n = 1;
    // bounded: one more bond of the chain each time, and a chain that began at an end never comes round
    for (let next = beyond(at, past); next !== undefined && n < mol.atoms.length; next = beyond(at, past)) { past = at; at = next; n++; }
    return first < at ? [first, at, n] : null;
  };
  for (const b of mol.bonds) {
    const chain = b.order === 2 ? chainFrom(b) : null;
    if (chain && chain[2] > 1) {
      const [first, last, n] = chain;
      if (n % 2 === 0) continue;
      const arms = [[first, last], [last, first]].map(([end]) => near[end].filter((x) => x.order === 1)), along = from(first, last), cls = (like ??= likeAtoms(mol));
      if (arms.some((l) => !l.length || l.length > 2 || l.length !== near[l === arms[0] ? first : last].length - 1 || (l.length === 2 && cls[l[0].to] === cls[l[1].to]))) continue;
      const ways = arms.map((l, k) => l.map((x) => from(k ? last : first, x.to))), sines = ways.map((l) => l.map((d) => along.x * d.y - along.y * d.x)), least = Math.min(...sines.flat().map(Math.abs));
      if (least >= CLEAR) out.set(`${name[first]}=${name[last]}`, { way: Math.sign(sines[0][0] * sines[1][0]), sure: least >= SURE && ![along, ...ways.flat()].some((d) => d.short), picture: [along, ...ways.flat()].map((d) => d.at).join(' ') });
      continue;
    }
    const p = map[b.a], q = map[b.b], drawn = (doc.adj.get(p) ?? []).find((id) => { const d = doc.bonds.get(id)!; return d.a1 === q || d.a2 === q; });
    if (b.order !== 2 || b.stereo === 'wavy' || p < 0 || q < 0 || drawn === undefined || drawnCisRing(doc, doc.bonds.get(drawn)!, within)) continue;
    const ends = [[b.a, b.b], [b.b, b.a]].map(([end, far]) => near[end].filter((n) => n.to !== far));
    if (ends.some((l) => !l.length || l.length > 2 || l.some((n) => n.order !== 1))) continue;
    // (a CH2, or the NH2⁺ of an iminium ion, with one of its two hydrogens drawn has no E or Z; the N–H of an imine has)
    const twoH = (at: (typeof mol.atoms)[number]) => !at.rad && (at.sym === 'N' ? at.charge === 1 : /^(?:C|Si|Ge)$/.test(at.sym) && !at.charge);
    if (ends.some((l, k) => l.length === 1 && mol.atoms[l[0].to].sym === 'H' && !mol.atoms[l[0].to].iso && twoH(mol.atoms[k ? b.b : b.a]))) continue;
    const along = from(b.a, b.b), arms = ends.map((l, k) => l.map((n) => from(k ? b.b : b.a, n.to)));
    const sines = arms.map((l) => l.map((d) => along.x * d.y - along.y * d.x)), least = Math.min(...sines.flat().map(Math.abs));
    if (least < CLEAR || inMacrocycle(doc, drawn)) continue;
    const cls = (like ??= likeAtoms(mol));
    if (ends.some((l) => l.length === 2 && cls[l[0].to] === cls[l[1].to])) continue;
    out.set(`${Math.min(p, q)}=${Math.max(p, q)}`, { way: Math.sign(sines[0][0] * sines[1][0]), sure: least >= SURE && ![along, ...arms.flat()].some((d) => d.short), picture: [along, ...arms.flat()].map((d) => d.at).join(' ') });
  }
  for (const [key, axis] of axesIn(doc, { molblock, map, bondAt })) out.set(key, axis);
  return out;
}

/** The drawn bonds that these bonds of a molfile are, and how each looks. */
const marksOf = (doc: Doc, bondAt: MolExport['bondAt']) => {
  const drawn = new Map([...bondAt].flatMap(([id, [a, b]]) => [[`${a},${b}`, id], [`${b},${a}`, id]] as [string, number][]));
  return (bonds: [number, number][]) => bonds.flatMap(([a, b]): [number, BondDisplay][] => { const id = drawn.get(`${a},${b}`); return id === undefined ? [] : [[id, doc.bonds.get(id)!.display]]; });
};

/** The chiral axes a structure's molfile shows with a wedge, by the drawn atoms at their ends: Ra or Sa, whichever end it is read from. Two like groups on an end make none. */
function axesIn(doc: Doc, { molblock, map, bondAt }: Pick<MolExport, 'molblock' | 'map' | 'bondAt'>): Map<string, Shown> {
  const out = new Map<string, Shown>(), m = readMol(molblock);
  if (!m?.bonds.some((b) => b.stereo === 1 || b.stereo === 6)) return out;
  const marks = marksOf(doc, bondAt), within = new Set(map.flatMap((id, i) => (id < 0 ? [i] : [])));
  for (const x of axisSenses(m, undefined, ranksFor(m.atoms, m.bonds), within)) {
    if (!x.ranked) continue;
    const [a, b] = x.ends.map((i) => map[i]);
    out.set(`${Math.min(a, b)}~${Math.max(a, b)}`, { way: x.turn, sure: true, picture: '', marks: marks(x.shownBy.map((i) => [m.bonds[i].a, m.bonds[i].b])) });
  }
  return out;
}

/** The chiral axes these atoms show (an allene's, a biaryl's), as the molfile of the drawing now has them: the engine's SMILES leave them out. */
export const axesShown = (doc: Doc, atoms: readonly number[]): Map<string, Shown> => axesIn(doc, toMolfile(doc, atoms));

/** Whether an axis shown before (`was`) reads the other way round now, or not at all. */
export const axisTurned = (was: ReadonlyMap<string, Shown>, now: ReadonlyMap<string, Shown>): boolean => [...was].some(([key, a]) => now.get(key)?.way !== a.way);

/** Turn over the wedge of each axis that reads the other way round than it did (`was`), where that puts it right. Call inside an edit. */
export function keepAxes(doc: Doc, atoms: readonly number[], was: ReadonlyMap<string, Shown>): void {
  for (const [key, a] of was) {
    if (!axisTurned(new Map([[key, a]]), axesShown(doc, atoms))) continue;
    for (const [id] of a.marks!) {
      const before = doc.bonds.get(id)!.display;
      doc.updateBond(id, { display: turnedDisplay(before) });
      if (axesShown(doc, atoms).get(key)?.way === a.way) break;
      doc.updateBond(id, { display: before });
    }
  }
}

/**
 * Whether a double bond is in a large ring that is aromatic, with no E or Z: a porphyrin's, through the N (O or S) of
 * three small rings or more, or an annulene's of 4n + 2 carbons. Not cyclohexadecaoctaene's or a polyene macrolide's.
 */
function inMacrocycle(doc: Doc, bond: number): boolean {
  const flat = (id: number) => (doc.adj.get(id) ?? []).some((b) => doc.bonds.get(b)!.order > 1) || [7, 8, 16].includes(doc.atoms.get(id)!.z);
  const ring = doc.ringThroughBond(bond, 24, (b) => flat(b.a1) && flat(b.a2)) ?? [];
  if (ring.length <= 12) return false;
  const small = ring.filter((id) => (doc.adj.get(id) ?? []).some((b) => doc.ringThroughBond(b, 7)));
  if (small.filter((id) => doc.atoms.get(id)!.z !== 6).length >= 3) return true;
  const within = new Set(ring);
  return !small.length && ring.length % 4 === 2 && ring.every((id) => doc.atoms.get(id)!.z === 6
    && (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return b.order > 1 && within.has(b.a1) && within.has(b.a2); }));
}

/** Whether every configuration that was shown still reads the same way, and surely so (one written just as it was reads as it did, however unclear). */
const stillShown = (was: Map<string, Shown>, now: Map<string, Shown>): boolean => [...was].every(([key, a]) => { const b = now.get(key); return b?.way === a.way && (b.sure || b.picture === a.picture); });

/**
 * How well a changed copy of the drawing (its ids kept) shows what these atoms show in it now: 2 every configuration, surely, 1 every one, though one
 * is not clear any more, 0 one reads the other way round or not at all. Read with the atoms in the order `listed`.
 */
export function configurationsKept(doc: Doc, atoms: readonly number[]): (copy: Doc, listed?: readonly number[]) => 0 | 1 | 2 {
  const was = configurations(doc, atoms);
  return (copy, listed = atoms) => { const now = configurations(copy, listed); return stillShown(was, now) ? 2 : [...was].every(([key, a]) => now.get(key)?.way === a.way) ? 1 : 0; };
}

/**
 * The stereo bonds to draw otherwise in a changed copy of the drawing so that it shows what these atoms show in it now, where only such a bond shows it
 * (Shown.marks): one the change took away is put back, or turned over where that reads the other way round. Empty where that isn't what is wrong.
 */
export function marksToKeep(doc: Doc, atoms: readonly number[]): (copy: Doc) => [bond: number, look: BondDisplay][] {
  const was = [...configurations(doc, atoms)].filter(([, a]) => a.marks?.length);
  return (copy) => {
    if (!was.length) return [];
    const wrong = () => { const now = configurations(copy, atoms); return was.filter(([key, a]) => now.get(key)?.way !== a.way); };
    const looks = new Map<number, BondDisplay>();
    for (const [key, a] of wrong()) for (const [id, look] of a.marks!) {
      const before = copy.bonds.get(id)!.display;
      const reads = [look, turnedDisplay(look)].find((display) => { copy.updateBond(id, { display }); return configurations(copy, atoms).get(key)?.way === a.way; });
      if (reads) { looks.set(id, reads); break; }
      copy.updateBond(id, { display: before });
    }
    return [...looks];
  };
}

/** Whether these atoms, changed in a copy of the drawing (their ids kept), show every configuration they show in the drawing. */
export const sameConfigurations = (doc: Doc, copy: Doc, atoms: readonly number[]): boolean => stillShown(configurations(doc, atoms), configurations(copy, atoms));

/**
 * Take a structure's depths away (`flat`), unless a stereocenter or a double bond would read the other way round, or
 * perhaps as none, without them: a chair rotated by more than about a quarter turn looks as its mirror image does
 * (coordinators #1815), and a drawing seen edge-on shows nothing (#2098). False: it keeps them. Call inside an edit.
 */
export function flatUnlessChanged(doc: Doc, atoms: readonly number[], flat: () => void): boolean {
  const depths = atoms.map((id) => { const a = doc.atoms.get(id); return { id, depth: a?.depth, xyz: a?.xyz, nudge: a?.nudge }; });
  if (depths.every((d) => d.depth === undefined && !d.xyz)) { flat(); return true; }
  const was = configurations(doc, atoms);
  flat();
  if (stillShown(was, configurations(doc, atoms))) return true;
  for (const { id, depth, xyz, nudge } of depths) if (doc.atoms.has(id)) doc.updateAtom(id, { depth, xyz, nudge });
  return false;
}
