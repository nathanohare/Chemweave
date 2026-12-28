// What the structure reader read, as atoms and bonds in a drawing: elements as atoms, groups it
// read as written (OMe, CO2Et, Boc, R1) as labels the app expands itself, rings it read as
// aromatic given alternating double bonds, and the layout of the picture kept.

import type { Doc } from '../model';
import { elementNumber, GROUP_LIKE, hasImplicitH, statedH } from '../chem/elements';
import { ruleHydrogens, statedHLabel } from '../chem/hydrogen-count';
import { parseSmiles } from '../chem/labels';
import { labelReadAsGroup, possibleStereocentres } from '../chem/stereo';
import { groupGraph } from '../chem/group-smiles';
import { groupFormula } from '../chem/group-formula';
import type { ReadGraph } from './molscribe';

export interface ReadAtom {
  /** The element, or undefined for a group written as a label. */
  z?: number;
  label?: string;
  charge: number;
  isotope?: number;
  /** Written in lower case (aromatic). */
  aromatic: boolean;
  /** Hydrogens written in brackets ([nH], [NH2+]). */
  h: number;
  /** Written in brackets, so `h` is all its hydrogens ([CH2] has two, and so is a radical with one bond). */
  bracket?: boolean;
  /** Written as a stereocentre ([C@H], [C@@H]). */
  centre?: boolean;
}

const AROMATIC = new Set(['b', 'c', 'n', 'o', 'p', 's', 'se', 'as', 'te']);

/**
 * Symbols the reader writes for groups as often as for elements, read as groups when they stand
 * alone ([Ts] tosyl, [Ac] acetyl, [Pr] propyl, [Ar] aryl, [Y] a group's letter): tennessine,
 * actinium, praseodymium, argon or yttrium in a drawing of an organic structure is far rarer.
 */
const GROUP_FIRST = new Set([...GROUP_LIKE, 'Ar', 'Y']);

/** An atom as the reader wrote it: C, c, Cl, [NH+], [13CH3], [O-], or a group such as [OMe] or [R1]. */
export function parseSymbol(sym: string): ReadAtom {
  const bracket = sym.startsWith('[') && sym.endsWith(']');
  const plain = bracket ? sym.slice(1, -1) : sym;
  if (GROUP_FIRST.has(plain)) return { label: plain, charge: 0, aromatic: false, h: 0 };
  if (AROMATIC.has(plain)) return { z: elementNumber(plain[0].toUpperCase() + plain.slice(1)), charge: 0, aromatic: true, h: 0 };
  const m = /^(\d+)?([A-Z][a-z]?|b|c|n|o|p|s|se|as|te)(@{0,2})(H(\d*))?([+-]+\d*|\+\d*|-\d*)?$/.exec(plain);
  if (m) {
    const el = m[2], low = el === el.toLowerCase();
    const z = elementNumber(low ? el[0].toUpperCase() + el.slice(1) : el);
    if (z !== undefined) {
      let charge = 0;
      const c = m[6];
      if (c) {
        const sign = c[0] === '+' ? 1 : -1;
        const digits = c.replace(/[+-]/g, '');
        charge = sign * (digits ? parseInt(digits, 10) : c.length);
      }
      // deuterium and tritium are hydrogen of mass 2 and 3 ([2H] and [3H]), as the rest of the app keeps them
      const isotope = m[1] ? parseInt(m[1], 10) : el === 'D' ? 2 : el === 'T' ? 3 : 0;
      return { z, charge, aromatic: low, h: m[4] ? (m[5] ? parseInt(m[5], 10) : 1) : 0, ...(isotope ? { isotope } : {}), ...(bracket ? { bracket: true } : {}), ...(m[3] ? { centre: true } : {}) };
    }
  }
  return { label: plain === '*' ? 'R' : plain, charge: 0, aromatic: false, h: 0 };
}

export interface ReadBond { a: number; b: number; order: number; display: 'solid' | 'wedge' | 'hashWedge'; aromatic: boolean }

/**
 * The bonds read, each pair once. A wedge or hash has its narrow end at its stereocentre: the
 * reader's bond types run both ways (a wedge from a to b is a hash from b to a, molscribe.ts
 * bondsFrom), so the bond is drawn from the end more likely to be its stereocentre, whichever of
 * the two was read first. The decoder mostly writes its atoms without stereo (C, not [C@@H]: the
 * stereo comes from the bond reader, parity.ts), so the ends are weighed in turn by: written as a
 * stereocentre ([C@H], [C@@H]); three bonds or more (an atom with one or two can't be one); no
 * double, triple or aromatic bond; no other wedge or hash of its own (each stereocentre is
 * usually drawn with one); and, only where all of that is the same, the end read first.
 */
export function readBonds(g: ReadGraph): ReadBond[] {
  const out: ReadBond[] = [];
  const n = g.symbols.length;
  const type = (a: number, b: number) => g.edges[a]?.[b] || g.edges[b]?.[a] || 0;
  const degree: number[] = [], multiple: boolean[] = [], stereo: number[] = [];
  for (let i = 0; i < n; i++) {
    let d = 0, m = false, s = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const t = type(i, j);
      if (!t) continue;
      d++;
      if (t === 2 || t === 3 || t === 4) m = true;
      if (t === 5 || t === 6) s++;
    }
    degree.push(d); multiple.push(m); stereo.push(s);
  }
  const centre = (i: number) => (g.symbols[i] ?? '').includes('@');
  // how likely an end is to be the stereocentre, most telling first
  const weight = (i: number) => [centre(i) ? 1 : 0, degree[i] >= 3 ? 1 : 0, multiple[i] ? 0 : 1, stereo[i] > 1 ? 0 : 1];
  const fromB = (a: number, b: number) => {
    const wa = weight(a), wb = weight(b);
    for (let k = 0; k < wa.length; k++) if (wa[k] !== wb[k]) return wb[k] > wa[k];
    return false;
  };
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const t = g.edges[a]?.[b] ?? 0;
      if (!t) continue;
      if (t === 5 || t === 6) {
        if (fromB(a, b)) {
          // drawn from b: its own reading, or the same bond seen from the other end
          const back = g.edges[b]?.[a] ?? 0;
          const tb = back === 5 || back === 6 ? back : t === 5 ? 6 : 5;
          out.push({ a: b, b: a, order: 1, display: tb === 5 ? 'wedge' : 'hashWedge', aromatic: false });
        } else out.push({ a, b, order: 1, display: t === 5 ? 'wedge' : 'hashWedge', aromatic: false });
      }
      else out.push({ a, b, order: t === 4 ? 1 : t, display: 'solid', aromatic: t === 4 });
    }
  }
  return out;
}

/**
 * Bonds read as aromatic, as single and double bonds: each aromatic atom that needs a double
 * bond gets one (a pyrrole N, O or S, or an atom with a double bond outside the ring, doesn't).
 * Each connected set of aromatic bonds (a ring system) is solved on its own, so one misread ring
 * leaves only its own ring system single (to be checked), not every ring in the picture. Returns
 * false when some ring system has no such pattern; its atoms are added to `failed` when given.
 */
export function kekulize(atoms: ReadAtom[], bonds: ReadBond[], failed?: Set<number>): boolean {
  const arom = bonds.filter((b) => b.aromatic);
  if (!arom.length) return true;
  const degree = new Map<number, number>(), hasDouble = new Set<number>();
  for (const b of bonds) {
    for (const x of [b.a, b.b]) degree.set(x, (degree.get(x) ?? 0) + 1);
    if (!b.aromatic && b.order === 2) { hasDouble.add(b.a); hasDouble.add(b.b); }
  }
  // the ring systems: atoms joined through aromatic bonds
  const root = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (root.has(r) && root.get(r) !== r) r = root.get(r)!;
    root.set(x, r);
    return r;
  };
  for (const b of arom) {
    for (const x of [b.a, b.b]) if (!root.has(x)) root.set(x, x);
    const ra = find(b.a), rb = find(b.b);
    if (ra !== rb) root.set(ra, rb);
  }
  const groups = new Map<number, ReadBond[]>();
  for (const b of arom) {
    const r = find(b.a);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(b);
  }
  let allOk = true;
  for (const group of groups.values()) {
    const ok = kekulizeSystem(atoms, group, degree, hasDouble);
    if (!ok) {
      allOk = false;
      if (failed) for (const b of group) { failed.add(b.a); failed.add(b.b); }
    }
  }
  return allOk;
}

/** One ring system's aromatic bonds as single and double bonds (all single when there is no pattern). */
function kekulizeSystem(atoms: ReadAtom[], arom: ReadBond[], degree: Map<number, number>, hasDouble: Set<number>): boolean {
  const needs = (i: number): 'yes' | 'maybe' | 'no' => {
    const a = atoms[i], d = (degree.get(i) ?? 0) + a.h;
    if (hasDouble.has(i) || a.z === undefined) return 'no';
    if (a.z === 6) return a.charge === 0 ? (d <= 3 ? 'yes' : 'no') : 'maybe';
    if (a.z === 7 || a.z === 15) return a.charge > 0 ? (d <= 3 ? 'yes' : 'no') : d >= 3 ? 'no' : 'maybe';
    if (a.z === 8 || a.z === 16 || a.z === 34) return a.charge > 0 && d <= 2 ? 'yes' : 'no';
    return 'maybe';
  };
  const want = new Map<number, 'yes' | 'maybe'>();
  for (const b of arom) for (const x of [b.a, b.b]) { const w = needs(x); if (w !== 'no') want.set(x, w); }
  const nb = new Map<number, ReadBond[]>();
  for (const b of arom) {
    if (!want.has(b.a) || !want.has(b.b)) continue;
    for (const x of [b.a, b.b]) { if (!nb.has(x)) nb.set(x, []); nb.get(x)!.push(b); }
  }
  const matched = new Set<number>();
  const chosen = new Set<ReadBond>();
  const order = [...want.keys()].sort((x, y) => (nb.get(x)?.length ?? 0) - (nb.get(y)?.length ?? 0));
  let steps = 0;
  const solve = (k: number, maybesLeft: number): boolean => {
    if (++steps > 200000) return false;
    while (k < order.length && matched.has(order[k])) k++;
    if (k === order.length) return true;
    const x = order[k];
    for (const b of nb.get(x) ?? []) {
      const y = b.a === x ? b.b : b.a;
      if (matched.has(y)) continue;
      matched.add(x); matched.add(y); chosen.add(b);
      if (solve(k + 1, maybesLeft)) return true;
      matched.delete(x); matched.delete(y); chosen.delete(b);
    }
    // a pyrrole-type N may stay without one
    if (want.get(x) === 'maybe' && maybesLeft > 0) return solve(k + 1, maybesLeft - 1);
    return false;
  };
  const maybes = [...want.values()].filter((w) => w === 'maybe').length;
  const ok = solve(0, maybes);
  for (const b of arom) { b.order = ok && chosen.has(b) ? 2 : 1; b.aromatic = false; }
  return ok;
}

/** Positions in the picture (the reader's 0 to 1 across, for a picture w × h) as drawing points, one bond length apart on average. */
export function layout(g: ReadGraph, bonds: ReadBond[], w: number, h: number, bondLength: number): [number, number][] {
  const pts = g.coords.map(([x, y]) => [x * w, y * h] as [number, number]);
  const lens = bonds.map((b) => Math.hypot(pts[b.a][0] - pts[b.b][0], pts[b.a][1] - pts[b.b][1])).filter((l) => l > 0).sort((a, b) => a - b);
  const median = lens.length ? lens[Math.floor(lens.length / 2)] : Math.max(w, h) / 6;
  const k = bondLength / (median || 1);
  return pts.map(([x, y]) => [x * k, y * k]);
}

export interface Placed {
  ids: number[];
  problems: string[];
  /** Stereocentres of the reading drawn flat, read with no wedge or hash (reported in `problems`). */
  flat?: number;
}

/** Add what was read to the drawing, centred at (cx, cy). */
export function addRead(doc: Doc, g: ReadGraph, w: number, h: number, cx: number, cy: number): Placed {
  const bonds = readBonds(g);
  const pts = layout(g, bonds, w, h, doc.style.bondLength);
  let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x; my += y; }
  mx /= Math.max(1, pts.length); my /= Math.max(1, pts.length);
  return addReadAt(doc, g, pts.map(([x, y]) => [cx + x - mx, cy + y - my]));
}

/**
 * An atom in brackets has its hydrogens written ([CH2], [CH], [NH], [O]); as in any SMILES, a
 * hydrogen read as an atom of its own is one of its bonds, not one of these (OpenSMILES
 * specification, Hydrogens), so the rule counts it with the bonds. Where the count is fewer than
 * the valence rule gives, the atom is a radical with the rest (one short a doublet, two short a
 * carbene, kept as a triplet as a molfile's RAD 3 is), so [CH2]C is the ethyl radical, not ethane.
 * A stereocentre ([C@H]) is never made a radical: one short there is a bond the reader missed, so
 * it keeps the hydrogens written in its label (CH), which stays right once that bond is drawn, and
 * is reported as a problem. Any other count below the rule is kept in its label, as a file's stated
 * count is; a count above the rule can only be a misreading, and the rule's count is kept. An atom
 * read without brackets has the hydrogens the rule gives.
 */
function statedHydrogens(a: ReadAtom, bondOrderSum: number): { radical?: 'doublet' | 'triplet'; label?: string; missedBond?: boolean } {
  if (!a.bracket || a.z === undefined || a.z === 1) return {};
  const rule = ruleHydrogens(a.z, bondOrderSum, a.charge);
  // (an element whose hydrogens a label states, [PbH4], [AlH3], or [SnH4] at its rule's count: kept
  // in its label, as a file's are; rule 6 review of the follow-up to PR #1203)
  if (statedH(a.z) && a.h > 0 && (!hasImplicitH(a.z) || a.h === rule)) {
    const label = statedHLabel(a.z, a.h, bondOrderSum, a.charge);
    if (label) return { label };
  }
  if (a.h >= rule) return {};
  const short = rule - a.h;
  const label = statedHLabel(a.z, a.h, bondOrderSum, a.charge);
  if (a.centre) return { ...(label ? { label } : {}), missedBond: true };
  if (short === 1 && ruleHydrogens(a.z, bondOrderSum, a.charge, 'doublet') === a.h) return { radical: 'doublet' };
  if (short === 2 && ruleHydrogens(a.z, bondOrderSum, a.charge, 'triplet') === a.h) return { radical: 'triplet' };
  return label ? { label } : {};
}

/** Each atom of a SMILES as written ([C@H], Cl, c), in the order parseSmiles reads them (a bracket never closed runs to the end). */
const smilesAtomText = (smi: string): string[] => smi.match(/\[[^\]]*(?:\]|$)|Cl|Br|[BCNOPSFIbcnops*]/g) ?? [];

/** What was read as it is placed: its atoms, bonds (aromatic rings given double bonds), each atom's stated hydrogens, and the problems found. */
export function readPlaced(g: ReadGraph, pts = g.coords): { atoms: ReadAtom[]; bonds: ReadBond[]; stated: { radical?: 'doublet' | 'triplet'; label?: string }[]; problems: string[]; flat: number } {
  const atoms = g.symbols.map(parseSymbol);
  const bonds = readBonds(g);
  const problems: string[] = [];
  const unsolved = new Set<number>();
  const kekule = kekulize(atoms, bonds, unsolved);
  if (!kekule) problems.push('An aromatic ring could not be given alternating double bonds; check its bonds.');
  const bondSum = atoms.map(() => 0);
  for (const b of bonds) { bondSum[b.a] += b.order; bondSum[b.b] += b.order; }
  const missed = new Set<number>();
  const stated = atoms.map((a, i) => {
    // (an aromatic atom in a ring left without its double bonds keeps the rule's hydrogens)
    if (a.z === undefined || (a.aromatic && unsolved.has(i))) return {};
    const { missedBond, ...s } = statedHydrogens(a, bondSum[i]);
    if (missedBond) missed.add(i);
    return s;
  });
  if (missed.size) problems.push('A stereocenter was read with too few bonds; check its bonds.');
  // (a stereocentre read as one, [C@H] or [C@@H], with no wedge or hash of its own (one whose
  // narrow end, `a`, is on it: the wide end of a neighbour's wedge gives it no configuration) is
  // drawn flat: its configuration would be lost without a word, so it is reported)
  // (an allene's middle carbon, [C@] between two double bonds, is a chiral axis, not a centre: its
  // wedges are on the end carbons' other bonds, IUPAC 2013 P-93.5.7, so it is not reported here)
  const wedged = new Set(bonds.flatMap((b) => (b.display === 'solid' ? [] : [b.a])));
  const doubles = atoms.map(() => 0);
  for (const b of bonds) if (b.order === 2) { doubles[b.a]++; doubles[b.b]++; }
  // (only a carbon: a sulfoximine's S, [S@](=O)(=N), or a P or Se with two double bonds is a real
  // centre, still reported)
  const degree = atoms.map(() => 0);
  for (const b of bonds) { degree[b.a]++; degree[b.b]++; }
  const allene = (i: number) => atoms[i].z === 6 && doubles[i] === 2 && degree[i] === 2;
  const flat = atoms.filter((a, i) => a.centre && !wedged.has(i) && !missed.has(i) && !allene(i)).length;
  if (flat) problems.push('A stereocenter was read without a wedge or hash bond, so it is drawn without its stereochemistry; check it.');
  // (a saved reading, Make Editable done again, keeps no SMILES: there is nothing to check a wedge
  // against, and the first reading already did)
  if (g.smiles && atoms.some((a) => a.centre)) {
    const parsed = parseSmiles(g.smiles);
    // (each symbol's atom in the SMILES, as the decoder wrote them: an atom it gave no place is in
    // the SMILES only, so the two orders can differ; without that list, the same order. A list that
    // points outside the SMILES, or at one atom twice, matches nothing)
    const listed = g.smilesAtoms && g.smilesAtoms.length === atoms.length ? g.smilesAtoms : null;
    const ofSymbol = listed ?? atoms.map((_, i) => i);
    const sound = ofSymbol.every((p) => Number.isInteger(p) && p >= 0 && p < parsed.atoms.length) && new Set(ofSymbol).size === ofSymbol.length;
    const symbolOf = new Map(ofSymbol.map((p, i) => [p, i]));
    const index = new Map(parsed.atoms.map((a, i) => [a.sid, symbolOf.get(i)]));
    // (a letter the SMILES reader drops, a bare R or X, shifts every atom after it: coordinators #1627)
    const sameCount = g.smilesAtomCount === undefined || g.smilesAtomCount === parsed.atoms.length;
    const matches = sound && sameCount && (listed || parsed.atoms.length === atoms.length) && ofSymbol.every((p, i) => atoms[i].z === undefined || atoms[i].z === parsed.atoms[p].z);
    // (a wedge read the wrong way round gives the other enantiomer without a word: its sense is
    // checked against the @ or @@ the SMILES has. A wedged centre that can't be checked is reported:
    // the SMILES not matched to the symbols, two wedges or hashes on it (it is judged with the other
    // neighbours taken as flat, which a second one is not), a neighbour with no place, bonds that
    // don't join the neighbours the SMILES gives (a centre with three neighbours and no H, a
    // sulfoxide's S, among them), or neighbours on one line. A centre with no wedge is reported
    // above; one whose atom the matched SMILES writes with no @ or @@ has no configuration to check,
    // but one written with a mark the SMILES reader could not keep, by a ring number never closed or
    // too few or too many neighbours, can't be checked)
    const written = smilesAtomText(g.smiles);
    let reversed = false, unchecked = false;
    atoms.forEach((a, i) => {
      if (!a.centre) return;
      const wedges = bonds.filter((b) => b.a === i && b.display !== 'solid');
      if (!wedges.length) return;
      if (!matches) { unchecked = true; return; }
      const chiral = parsed.atoms[ofSymbol[i]].chiral;
      if (!chiral) { if (written.length !== parsed.atoms.length || written[ofSymbol[i]].includes('@')) unchecked = true; return; }
      if (wedges.length !== 1) { unchecked = true; return; }
      // OpenSMILES 3.9.1: the incoming neighbor comes first, then H and the neighbors
      // in SMILES order (including ring closures). A whole molecule has no external atom.
      const refs = chiral.ref.filter((r) => r !== 'ext').map((r) => r === 'H' ? i : index.get(r));
      const neighbors = bonds.filter((b) => b.a === i || b.b === i).map((b) => b.a === i ? b.b : b.a);
      if (refs.length !== 4 || new Set(refs).size !== 4 || refs.some((r) => r === undefined || !pts[r])
        || neighbors.length !== 4 - Number(refs.includes(i)) || neighbors.some((n) => !refs.includes(n))) { unchecked = true; return; }
      for (const b of wedges) {
        // Look from the wedged neighbor. Moving it to the front reverses parity
        // for each swap. H projects at the center, and page y increases downwards.
        const k = refs.indexOf(b.b);
        const [p, q, r] = refs.filter((_, j) => j !== k).map((j) => pts[j!]);
        const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        if (!Number.isFinite(area) || Math.abs(area) < 1e-10) { unchecked = true; continue; }
        const sense = Math.sign(area) * (k % 2 ? -1 : 1) * (b.display === 'wedge' ? 1 : -1);
        if ((sense < 0) !== (chiral.at === '@')) reversed = true;
      }
    });
    if (reversed) problems.push('A wedge points the opposite way from the stereochemistry in the reading. Check its direction.');
    if (unchecked) problems.push('A wedge could not be checked against the stereochemistry in the reading. Check its direction.');
  }
  return { atoms, bonds, stated, problems, flat };
}

/** Add what was read to the drawing with each atom at the point given (drawing points). */
export function addReadAt(doc: Doc, g: ReadGraph, pts: [number, number][]): Placed {
  const { atoms, bonds, stated, problems, flat } = readPlaced(g, pts);
  // (one the reader gave no place is in its SMILES only)
  const lost = (g.smilesAtomCount ?? 0) - atoms.length;
  if (lost > 0) problems.push(`${lost === 1 ? 'An atom was' : `${lost} atoms were`} read without a place in the picture, so ${lost === 1 ? 'it isn’t' : 'they aren’t'} drawn; compare the drawing with the picture.`);
  const ids: number[] = [];
  atoms.forEach((a, i) => {
    const atom = doc.addAtom(pts[i][0], pts[i][1], a.z ?? 6, {
      charge: a.charge, label: a.z === undefined ? a.label ?? 'R' : null, ...(a.isotope ? { isotope: a.isotope } : {}), ...stated[i],
    });
    ids.push(atom.id);
  });
  for (const b of bonds) doc.addBond(ids[b.a], ids[b.b], b.order, b.display);
  const marked = new Set(bonds.filter((b) => b.display !== 'solid').map((b) => b.a));
  if (atoms.some((a, i) => a.z === 6 && !a.centre && !marked.has(i))) {
    const possible = possibleStereocentres(doc, ids);
    const made = new Set(ids);
    if (ids.some((id, i) => possible.has(id) && atoms[i].z === 6 && !atoms[i].centre && !marked.has(i) && !abbreviationAlike(doc, id, (n) => made.has(n))))
      problems.push('A possible stereocenter has no wedge. Check whether the picture specifies its configuration.');
  }
  return { ids, problems, flat };
}

/**
 * Has the atom an abbreviation on it that possibleStereocentres tells by its text (one with an R
 * group in it, stereo marks of its own, very many atoms, or joined at a later atom: labelReadAsGroup), the same group as another of its
 * branches drawn out? Told here by the groups' formulas (a branch in a ring, which reaches the atom
 * again, is no group), so two groups of one formula are taken as alike too. An abbreviation it reads
 * as its atoms (Et, Ph, iPr) is left to it: Et and a drawn ethyl are alike there, iPr and a drawn
 * n-propyl are not.
 */
function abbreviationAlike(doc: Doc, id: number, inside: (atom: number) => boolean): boolean {
  const branch = (n: number): Set<number> | null => {
    const seen = new Set([n]);
    for (const todo = [n]; todo.length;) {
      const at = todo.pop()!;
      for (const m of doc.neighbors(at)) {
        if (m.id === id) { if (at !== n) return null; continue; }
        if (seen.size > 200) return null;
        if (!seen.has(m.id)) { seen.add(m.id); todo.push(m.id); }
      }
    }
    return seen;
  };
  const formulas = doc.neighbors(id).map((n) => {
    const part = branch(n.id);
    const g = part && groupGraph(doc, part, n.id);
    return { label: !!n.label && !!g && g.atoms.length > 1 && !labelReadAsGroup(doc, n.id, inside), formula: g ? groupFormula(g, 1) : null };
  });
  return formulas.some((f, i) => f.label && f.formula !== null && formulas.some((o, j) => j !== i && o.formula === f.formula));
}
