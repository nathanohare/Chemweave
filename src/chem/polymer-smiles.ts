// A polymer (brackets labeled n) written so that it is never taken for one molecule: as a CXSMILES
// that says which atoms repeat (ChemAxon Extended SMILES, "Sg:n:" for a structural repeat unit), and
// its repeat unit on its own, *CC*. The Compound Library keeps both, Find Structure in Files and the
// library search by the unit, and an assistant is given both. CH3–[CH2CH2]n–CH3 isn't butane.

import { Doc, type Shape } from '../model';
import type { Vec } from '../geom';
import { minOf } from '../io/min-max';
import { flagOwners as flagOwnersOf } from './chiral-flag';
import { toMolfile } from './molfile';
import { expandNumbered, groupsRound, repeatGroups, speciesDrawnOut, type RepeatExpansion, type RepeatGroup, type TypedAtoms } from './polymer';
import type { PlacedSpecies } from './species';

/** What the chemistry engine is asked for a polymer: its molfile, and each repeat unit's and the end groups'. */
export interface PolymerForm {
  molblock: string;
  /** Each molfile atom's set of repeat groups, from 1 (0: in none). */
  sets: number[];
  /** Each repeat group: its label, and the sets of atoms in it. */
  groups: { label: string; sets: number[] }[];
  /** Each repeat unit on its own, a * where the chain goes on. */
  units: string[];
  /** The end groups, each with a * where it is joined to a unit ('' for none). */
  ends: string;
}

/** A polymer's SMILES (a CXSMILES with its repeat groups), its repeat unit's (several, with a dot between them), and that unit with the end groups, each on its own (what a search reads). */
export interface PolymerSmiles { smiles: string; unit: string; parts: string }

/** Whether a structure has a polymer's repeat group: one labeled with a letter or a range, not a count. */
export function isPolymer(atoms: Iterable<number>, groups: readonly RepeatGroup[]): boolean {
  if (!groups.some((g) => g.count === null)) return false;
  const ids = new Set(atoms);
  return groups.some((g) => g.count === null && g.inner.some((id) => ids.has(id)));
}

/** A molfile with these atom map numbers (0 for none), by atom, in place of any it has. */
function withAtomMaps(molblock: string, maps: readonly number[]): string {
  const lines = molblock.split('\n');
  const v3 = lines.findIndex((l) => l.startsWith('M  V30 BEGIN ATOM'));
  if (v3 >= 0) {
    for (let i = 0; i < maps.length; i++) {
      // M  V30 index type x y z aamap …
      const w = lines[v3 + 1 + i].split(' ');
      const at = w.map((x, k) => (x ? k : -1)).filter((k) => k >= 0)[7];
      if (at !== undefined) { w[at] = String(maps[i]); lines[v3 + 1 + i] = w.join(' '); }
    }
  } else {
    // (V2000: columns 61 to 63 of the atom line)
    for (let i = 0; i < maps.length; i++) {
      const l = lines[4 + i].padEnd(60, '  0');
      lines[4 + i] = `${l.slice(0, 60)}${String(maps[i]).padStart(3)}${l.slice(63)}`;
    }
  }
  return lines.join('\n');
}

/** The most sets of repeat groups atoms are in, for the three columns a V2000 molfile has for a map number. */
const SETS_MOST = 999;
/** The most sets numbered every way round to find the first SMILES in order (24 ways for 4). */
const ORDERED_MOST = 4;

/**
 * A structure's polymer form, or null for one that isn't a polymer (or has a numbered repeat group
 * that can't be drawn out: it has no SMILES at all). `species`: the ions typed as text in its salt, placed.
 */
export function polymerForm(doc: Doc, atoms: readonly number[], species: readonly PlacedSpecies[] = [], groups: readonly RepeatGroup[] = repeatGroups(doc), owners?: Map<number, Shape>): PolymerForm | null {
  if (!isPolymer(atoms, groups)) return null;
  const x = expandNumbered(doc, atoms, groups, undefined, species);
  const mine = new Set(atoms);
  const left = x ? x.left : groups.filter((g) => g.count !== 1 && g.inner.some((id) => mine.has(id)));
  if (left.some((g) => g.count !== null)) return null;
  const d = x?.doc ?? doc, ids = x?.ids ?? [...atoms];
  const typed = speciesDrawnOut<PlacedSpecies & { from?: Vec }>(species, x);
  const drawnAs = originals(x);
  // (a polymer inside a counted group is there once in each copy, each a repeat group of its own)
  const all = left.flatMap((group) => {
    const set = new Set(group.inner), round = (x?.drawn ?? []).filter((u) => u.group !== group && group.inner.every((id) => u.group.inner.includes(id)));
    const copies = new Map<string, Set<number>>();
    for (const id of ids) {
      const at = drawnAs(id);
      if (!set.has(at.id)) continue;
      const key = at.from.filter(([u]) => round.some((r) => r.group === u)).map(([u, k]) => `${u.label.id}.${k}`).join();
      const copy = copies.get(key);
      if (copy) copy.add(id); else copies.set(key, new Set([id]));
    }
    return [...copies.values()].map((inside) => ({ group, inside }));
  });
  const flags = owners ?? flagOwnersOf(doc);
  const ex = toMolfile(d, ids, '', { species: typed, enhanced: true, flagOwners: flags });
  const typedIn = typedGroups(left, ex.typed ?? []);
  const numbers = new Map<string, number>();
  // (every atom of an abbreviation in the brackets repeats, not only the one it is joined by: all six of Ph's)
  const sets = ex.owners.map((id, k) => {
    const at = all.flatMap(({ group, inside }, i) => (inside.has(id) || typedIn.get(group)!.has(k) ? [i] : []));
    if (!at.length) return 0;
    const key = at.join();
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return numbers.get(key)!;
  });
  if (numbers.size > SETS_MOST) return null;
  const outside = new Set(ids.filter((id) => !all.some((g) => g.inside.has(id))));
  return {
    molblock: ex.molblock, sets,
    groups: all.map(({ group }, i) => ({ label: group.text, sets: [...numbers].filter(([key]) => key.split(',').includes(String(i))).map(([, n]) => n) })),
    units: all.map(({ group, inside }) => cutMolfile(d, inside, typed.filter((s) => groupsRound(left, s.from ?? s).includes(group)), flags)),
    ends: outside.size ? cutMolfile(d, outside, typed.filter((s) => !groupsRound(left, s.from ?? s).length), flags) : '',
  };
}

/** The drawn atom each atom of a structure drawn out stands for (itself, or the one a copy was made from), and the units it was copied for. */
function originals(x: RepeatExpansion | null): (id: number) => { id: number; from: [RepeatGroup, number][] } {
  const made = new Map<number, { id: number; group: RepeatGroup; unit: number }>();
  for (const d of x?.drawn ?? []) d.units.forEach((u, unit) => { if (unit) for (const [id, copy] of u) made.set(copy, { id, group: d.group, unit }); });
  return (id) => {
    let at = id;
    const from: [RepeatGroup, number][] = [];
    // (a copy of a copy, where one group is inside another: bounded by how many there are)
    for (let k = 0; k <= made.size; k++) {
      const m = made.get(at);
      if (!m) break;
      from.push([m.group, m.unit]);
      at = m.id;
    }
    return { id: at, from };
  };
}

/** For each group, the molfile atoms of the text boxes inside its brackets. */
function typedGroups(left: readonly RepeatGroup[], typed: readonly TypedAtoms[]): Map<RepeatGroup, Set<number>> {
  const out = new Map(left.map((g) => [g, new Set<number>()]));
  for (const t of typed) for (const g of groupsRound(left, t)) for (const k of t.atoms) out.get(g)!.add(k);
  return out;
}

/** The molfile of the atoms on one side of the brackets, with a * in place of the atom each bond crossing them goes to. `flags`: each whole structure's chiral flag (flagOwners), which every piece of it keeps. */
function cutMolfile(doc: Doc, inside: ReadonlySet<number>, species: PlacedSpecies[], flags: ReadonlyMap<number, Shape>): string {
  const d = new Doc();
  d.loadFrom(doc);
  const ids = [...inside];
  d.bulk(() => {
    for (const b of [...d.bonds.values()]) {
      if (inside.has(b.a1) === inside.has(b.a2)) continue;
      const end = inside.has(b.a1) ? 'a2' as const : 'a1' as const;
      const out = d.atoms.get(b[end])!;
      const star = d.addAtom(out.x, out.y, 6, { label: 'R' }).id;
      d.updateBond(b.id, { [end]: star });
      ids.push(star);
    }
  });
  // (a racemic polymer's unit is racemic too: the flag beside the drawing is each piece's, not the nearest one's)
  const flagOwners = new Map<number, Shape>(), done = new Set<number>();
  if (flags.size) for (const id of ids) {
    if (done.has(id)) continue;
    const piece = d.fragmentOf(id), from = [...piece].find((k) => doc.atoms.has(k));
    for (const k of piece) done.add(k);
    const flag = from === undefined ? undefined : flags.get(minOf(doc.fragmentOf(from)));
    if (flag) flagOwners.set(minOf(piece), flag);
  }
  return toMolfile(d, ids, '', { species, enhanced: true, flagOwners }).molblock;
}

/** One atom of a SMILES: in brackets, or one of those written without. */
const SMILES_ATOM = /\[[^\]]*\]|Br|Cl|[BCNOPSFIbcnops*]/g;

/** An atom in brackets only for its map number, written as it is without: [CH2:1] is C. Not [nH], whose hydrogen must be written. */
const plainAtom = (sym: string): string => (/^(?:B|C|N|O|P|S|F|Cl|Br|I)H?\d?$/.test(sym) || /^(?:b|c|o|p|s)H?$/.test(sym) || sym === 'n' ? sym.replace(/H\d?$/, '') : sym === '*' ? '*' : '');

/** Splits a SMILES the engine wrote into the SMILES and its CXSMILES fields ('' for none). */
function splitFields(smiles: string): [string, string] {
  const at = smiles.indexOf(' |');
  return at < 0 ? [smiles, ''] : [smiles.slice(0, at), smiles.slice(at + 2).replace(/\|\s*$/, '')];
}

/** Several SMILES from the engine as one, with a dot between them, and the and/or stereo groups of each, their atoms counted on. */
function joinSmiles(list: readonly string[]): string {
  const bodies: string[] = [], stereo = new Map<string, number[]>();
  let at = 0;
  for (const s of list) {
    const [body, fields] = splitFields(s);
    for (const [, tag, atoms] of fields.matchAll(/(?:^|,)(a|[&o]\d{1,4}):(\d{1,6}(?:,\d{1,6})*)(?=,|$)/g)) {
      stereo.set(tag, [...(stereo.get(tag) ?? []), ...atoms.split(',').map((n) => Number(n) + at)]);
    }
    at += body.match(SMILES_ATOM)?.length ?? 0;
    bodies.push(body);
  }
  const fields = [...stereo].map(([tag, atoms]) => `${tag}:${atoms.join(',')}`).sort();
  return `${bodies.join('.')}${fields.length ? ` |${fields.join(',')}|` : ''}`;
}

/** Every order of the numbers 1 to n. */
function orders(n: number): number[][] {
  if (n < 2) return [n ? [1] : []];
  return orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, at) => [...o.slice(0, at), n, ...o.slice(at)]));
}

/**
 * A polymer's SMILES from the engine (`toSmiles`), or null when it couldn't read it; rejects when the
 * engine gave no answer. The atoms of a CXSMILES are counted from 0 in the order they are written, as
 * its Sg field lists them.
 */
export async function polymerSmiles(form: PolymerForm, toSmiles: (mol: string) => Promise<string | null>): Promise<PolymerSmiles | null> {
  const units = await Promise.all([...new Set(form.units)].map(toSmiles)), ends = form.ends ? await toSmiles(form.ends) : '';
  if (units.some((u) => !u) || ends === null) return null;
  // (each atom goes to the engine with its set's number as its atom map number, which changes the
  // atom the SMILES starts from: with every way of numbering the sets tried, the same polymer has the
  // same SMILES whichever way round, and in whatever order, it was drawn)
  const count = Math.max(0, ...form.sets);
  let smiles: string | null = null;
  for (const order of count <= ORDERED_MOST ? orders(count) : [Array.from({ length: count }, (_, i) => i + 1)]) {
    const s = await markedSmiles(form, order, toSmiles);
    if (s === null) return null;
    if (smiles === null || s < smiles) smiles = s;
  }
  // (each unit keeps its and/or stereo groups: a racemic one isn't one enantiomer's)
  const kinds = [...new Set(units as string[])].sort();
  const bare = (list: string[]) => (list.length === 1 ? list[0] : joinSmiles(list));
  return smiles === null ? null : { smiles, unit: bare(kinds), parts: bare([...kinds, ...(ends ? [ends] : [])]) };
}

/** The polymer's CXSMILES with its sets of atoms numbered in this order. */
async function markedSmiles(form: PolymerForm, order: readonly number[], toSmiles: (mol: string) => Promise<string | null>): Promise<string | null> {
  const mapped = await toSmiles(withAtomMaps(form.molblock, form.sets.map((n) => (n ? order[n - 1] : 0))));
  if (!mapped) return null;
  const [body, fields] = splitFields(mapped);
  const numbers: number[] = [];
  const written = (plain: boolean) => body.replace(SMILES_ATOM, (atom) => {
    const n = /:(\d+)\]$/.exec(atom);
    if (plain) return n ? plainAtom(atom.slice(1, n.index)) || `[${atom.slice(1, n.index)}]` : atom;
    numbers.push(n ? Number(n[1]) : 0);
    return n ? `[${atom.slice(1, n.index)}]` : atom;
  });
  const bracketed = written(false), plain = written(true);
  // (without the brackets only where it is the same structure: a radical's [CH2] keeps them)
  const same = await Promise.all([bracketed, plain].map(toSmiles));
  const groups = form.groups.map((g) => {
    const its = new Set(g.sets.map((n) => order[n - 1]));
    // (n, m or x say the same: only a range, 10-20, tells one polymer from another)
    // (typed with a dash or spaces, 10–20 or 10 - 20, it is the same range)
    const label = g.label.trim().replace(/ {0,3}[-‐‑‒–—−] {0,3}/g, '-');
    return `Sg:n:${numbers.flatMap((n, i) => (its.has(n) ? [i] : [])).join(',')}:${/^\d[\d-]{0,20}$/.test(label) ? label : 'n'}:ht`;
  });
  // (in one order, whatever order the brackets were drawn in)
  return `${same[0] && same[0] === same[1] ? plain : bracketed} |${[...(fields ? [fields] : []), ...groups.sort()].join(',')}|`;
}

/** What is said to an assistant with a polymer's SMILES, which it could read as the molecule before the |…|. */
export const polymerNote = (p: PolymerSmiles): string => `Note: ${p.smiles} is a polymer, not one molecule. Its repeat unit is ${p.unit} (* is where the chain goes on), repeated an unknown number of times. The SMILES before the | has one unit only, so don't take it for the compound or calculate a formula or mass from it.`;
