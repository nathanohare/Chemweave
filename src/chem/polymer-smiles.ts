// A polymer (brackets labeled n) written so that it is never taken for one molecule: as a CXSMILES
// that says which atoms repeat (ChemAxon Extended SMILES, "Sg:n:" for a structural repeat unit), and
// its repeat unit on its own, *CC*. The Compound Library keeps both, Find Structure in Files and the
// library search by the unit, and an assistant is given both. CH3–[CH2CH2]n–CH3 isn't butane.

import { Doc, type Shape } from '../model';
import type { Vec } from '../geom';
import { minOf, pushAll } from '../io/min-max';
import { flagOwners as flagOwnersOf } from './chiral-flag';
import { withoutAcceptors, type Held } from './held-ligand';
import { toMolfile } from './molfile';
import { v30Lines } from './molfile-header';
import { expandNumbered, withoutStrays, groupsRound, ionLabel, visibleRepeatGroups, speciesDrawnOut, type MadeFor, type RepeatExpansion, type RepeatGroup, unitOf } from './polymer';
import type { PlacedSpecies } from './species';

/** What the chemistry engine is asked for a polymer: its molfile, and each repeat unit's and the end groups'. */
export interface PolymerForm {
  molblock: string;
  /** Each molfile atom's set of repeat groups, from 1 (0: in none). */
  sets: number[];
  /** Each molfile atom's own atom map number (0 for none), where they are asked for: written beside the repeat groups. */
  maps?: number[];
  /** Each repeat group: its label, and the sets of atoms in it. */
  groups: { label: string; sets: number[] }[];
  /** Each repeat unit on its own, a * where the chain goes on. */
  units: string[];
  /** The end groups, each with a * where it is joined to a unit ('' for none). */
  ends: string;
}

/** A polymer's SMILES (a CXSMILES with its repeat groups), its repeat unit's (several, with a dot between them), and that unit with the end groups, each on its own (what a search reads). */
export interface PolymerSmiles { smiles: string; unit: string; parts: string }

/**
 * Whether a structure has a polymer's repeat group: one labeled with a letter or a range, not a
 * count. A molecule of its own drawn inside the brackets, a solvent or a counterion beside the
 * chain, is no polymer: the repeat group has to be one of this structure's (unitOf), with a bond of
 * its own crossing a bracket.
 */
export function isPolymer(atoms: Iterable<number>, groups: readonly RepeatGroup[]): boolean {
  if (!groups.some((g) => g.count === null)) return false;
  const ids = new Set(atoms);
  // (unitOf: a chain's brackets are this structure's only where one of the bonds crossing them is
  // its own, so a counterion or another molecule drawn inside them is no polymer)
  return groups.some((g) => g.count === null && !ionLabel(g.text) && unitOf(g, ids));
}

/** What is said of a reaction's polymers in a file that has one unit of each, with their names where they have one; '' with none. */
export function polymersInOneUnit(names: readonly string[]): string {
  if (!names.length) return '';
  const named = names.filter(Boolean), rest = names.length - named.length, one = names.length === 1;
  const who = named.length ? ` (${named.join(', ')}${rest ? ` and ${rest} without a name` : ''})` : '';
  return ` ${one ? 'One species' : `${names.length} species`}${who} ${one ? 'is a polymer' : 'are polymers'}, with each repeat unit written once.`;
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

/** The atom map number of each atom of a molfile. */
function atomMapsIn(molblock: string, count: number): number[] {
  const lines = molblock.split('\n'), v3 = lines.findIndex((l) => l.startsWith('M  V30 BEGIN ATOM'));
  return Array.from({ length: count }, (_, i) => Number(v3 >= 0 ? lines[v3 + 1 + i].split(' ').filter(Boolean)[7] : lines[4 + i].slice(60, 63)) || 0);
}

/** The most sets of repeat groups atoms are in, for the three columns a V2000 molfile has for a map number. */
const SETS_MOST = 999;
/** The most sets numbered every way round to find the first SMILES in order (24 ways for 4). */
const ORDERED_MOST = 4;
/** The most SMILES steadyOrder asks for, and the most atoms in all of them together. */
const STEADY_SMILES = 1000, STEADY_ATOMS = 12_000;

/**
 * A structure's polymer form, or null for one that isn't a polymer (or has a numbered repeat group
 * that can't be drawn out: it has no SMILES at all). `species`: the ions typed as text in its salt, placed.
 * `genericKeys`: numbers for undefined groups, as structureKeys has them. `mapped`: with the atoms' own map numbers.
 */
export function polymerForm(doc: Doc, atoms: readonly number[], species: readonly PlacedSpecies[] = [], groups: readonly RepeatGroup[] = visibleRepeatGroups(doc), owners?: Map<number, Shape>, o: { genericKeys?: Map<string, number>; mapped?: boolean; held?: Held } = {}): PolymerForm | null {
  if (!isPolymer(atoms, groups)) return null;
  const alone = o.held ? null : withoutAcceptors(doc, new Set(atoms), owners);
  // (its brackets looked for again: a metal between them was one of a group's atoms)
  if (alone) return polymerForm(alone.doc, alone.ids, species, undefined, alone.owners, { ...o, held: alone.held });
  // (a hydrogen bonded to nothing is in none of them: with it, a group inside another would not be found inside the one drawn out)
  groups = withoutStrays(doc, groups.filter((g) => !ionLabel(g.text)));
  const x = expandNumbered(doc, atoms, groups, undefined, species, o.held), held = x ? x.held : o.held;
  const mine = new Set(atoms);
  // (the groups this structure is a unit of: a chain's brackets with a counterion of another
  // structure inside them are not among them, as isPolymer counts them)
  const left = x ? x.left : groups.filter((g) => g.count !== 1 && unitOf(g, mine));
  if (left.some((g) => g.count !== null)) return null;
  const d = x?.doc ?? doc, ids = x?.ids ?? [...atoms];
  const typed = speciesDrawnOut<PlacedSpecies & { from?: Vec; made?: MadeFor }>(species, x);
  const drawnAs = originals(x);
  // (a polymer inside a counted group is there once in each copy, each a repeat group of its own)
  const all = left.flatMap((group) => {
    const set = new Set(group.inner), round = (x?.drawn ?? []).filter((u) => u.group !== group && group.inner.every((id) => u.group.inner.includes(id)));
    // (which copy an atom, or a text box's ion, is in: the unit of each group round this one it was made for)
    const copyOf = (made: MadeFor) => made.filter(([u]) => round.some((r) => r.group === u)).map(([u, k]) => `${u.label.id}.${k}`).join();
    const copies = new Map<string, Set<number>>();
    for (const id of ids) {
      const at = drawnAs(id);
      if (!set.has(at.id)) continue;
      const key = copyOf(at.from);
      const copy = copies.get(key);
      if (copy) copy.add(id); else copies.set(key, new Set([id]));
    }
    return [...copies].map(([key, inside]) => ({ group, inside, holds: (s: Vec & { from?: Vec; made?: MadeFor }) => copyOf(s.made ?? []) === key && groupsRound(left, s.from ?? s).includes(group) }));
  });
  const flags = owners ?? flagOwnersOf(doc);
  const ex = toMolfile(d, ids, '', { species: typed, enhanced: true, flagOwners: flags, held, ...(o.genericKeys ? { genericKeys: o.genericKeys } : {}) });
  const typedIn = all.map(({ holds }) => new Set((ex.typed ?? []).filter(holds).flatMap((t) => t.atoms)));
  const numbers = new Map<string, number>();
  // (every atom of an abbreviation in the brackets repeats, not only the one it is joined by: all six of Ph's)
  const sets = ex.owners.map((id, k) => {
    const at = all.flatMap(({ inside }, i) => (inside.has(id) || typedIn[i].has(k) ? [i] : []));
    if (!at.length) return 0;
    const key = at.join();
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return numbers.get(key)!;
  });
  if (numbers.size > SETS_MOST) return null;
  const maps = o.mapped && ids.some((id) => d.atoms.get(id)?.mapNo)
    ? atomMapsIn(toMolfile(d, ids, '', { species: typed, enhanced: true, flagOwners: flags, held, maps: true }).molblock, sets.length) : undefined;
  const outside = new Set(ids.filter((id) => !all.some((g) => g.inside.has(id))));
  // (an ion typed beside the chain is of its ends, also where every drawn atom is in brackets)
  const beside = typed.filter((s) => !groupsRound(left, s.from ?? s).length);
  return {
    molblock: ex.molblock, sets, ...(maps ? { maps } : {}),
    groups: all.map(({ group }, i) => ({ label: group.text, sets: [...numbers].filter(([key]) => key.split(',').includes(String(i))).map(([, n]) => n) })),
    units: all.map(({ inside, holds }) => cutMolfile(d, ids, inside, typed.filter(holds), flags, held)),
    ends: outside.size || beside.length ? cutMolfile(d, ids, outside, beside, flags, held) : '',
  };
}

/** The drawn atom each atom of a structure drawn out stands for (itself, or the one a copy was made from), and the units it was copied for. */
function originals(x: RepeatExpansion | null): (id: number) => { id: number; from: MadeFor } {
  const made = new Map<number, { id: number; group: RepeatGroup; unit: number }>();
  for (const d of x?.drawn ?? []) d.units.forEach((u, unit) => { if (unit) for (const [id, copy] of u) made.set(copy, { id, group: d.group, unit }); });
  return (id) => {
    let at = id;
    const from: MadeFor = [];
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

/** Some whole structures of a drawing as one of their own (ids kept, and none of the drawing's given again); all of it where a hapto bond may join them to others. */
function structuresCopy(doc: Doc, atoms: ReadonlySet<number>): Doc {
  const d = new Doc();
  if (doc.centresOf.size || 2 * atoms.size > doc.atoms.size) { d.loadFrom(doc); return d; }
  d.style = { ...doc.style };
  d.reserveIds(doc.idMark);
  d.bulk(() => {
    for (const id of atoms) { const a = doc.atoms.get(id)!; d.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const id of [...new Set([...atoms].flatMap((x) => doc.adj.get(x) ?? []))].sort((p, q) => p - q)) { const b = doc.bonds.get(id)!; d.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b)); }
  });
  return d;
}

/** The molfile of the atoms on one side of the brackets, with a * in place of the atom each bond crossing them goes to. `own`: the structure's atoms (no * for a bond to one that isn't taken). `flags`: each whole structure's chiral flag (flagOwners), which every piece of it keeps. */
function cutMolfile(doc: Doc, own: readonly number[], inside: ReadonlySet<number>, species: PlacedSpecies[], flags: ReadonlyMap<number, Shape>, held: Held | undefined): string {
  // (the whole of the structures they are in, not the rest of the page: a drawing can hold many polymers)
  const whole = new Set<number>();
  for (const id of inside) if (!whole.has(id) && doc.atoms.has(id)) for (const x of doc.fragmentOf(id)) whole.add(x);
  const d = structuresCopy(doc, whole);
  const ids = [...inside], among = new Set(own);
  d.bulk(() => {
    for (const b of [...d.bonds.values()]) {
      if (inside.has(b.a1) === inside.has(b.a2)) continue;
      const end = inside.has(b.a1) ? 'a2' as const : 'a1' as const;
      if (!among.has(b[end])) continue;
      const out = d.atoms.get(b[end])!;
      const star = d.addAtom(out.x, out.y, 6, { label: 'R' }).id;
      d.updateBond(b.id, { [end]: star });
      ids.push(star);
    }
  });
  // (a racemic polymer's unit is racemic too: the flag beside the drawing is each piece's, not the nearest one's)
  // (every flag of the drawing first, below any atom's id, so each has the same number in every piece's molfile)
  const all = [...flags.keys()].sort((a, b) => a - b);
  const flagOwners = new Map<number, Shape>(all.map((k, i) => [i - all.length, flags.get(k)!])), done = new Set<number>();
  if (flags.size) for (const id of ids) {
    if (done.has(id)) continue;
    const piece = d.fragmentOf(id), from = [...piece].find((k) => doc.atoms.has(k));
    for (const k of piece) done.add(k);
    const flag = from === undefined ? undefined : flags.get(minOf(doc.fragmentOf(from)));
    if (flag) flagOwners.set(minOf(piece), flag);
  }
  // (the stereo groups of the whole drawing, so two structures' own stay two in the units as in the SMILES)
  return toMolfile(d, ids, '', { species, enhanced: true, flagOwners, drawing: doc, held }).molblock;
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

/** The and/or stereo groups in CXSMILES fields: each one's kind (& or o) and its atoms. */
const stereoGroups = (fields: string): [kind: string, atoms: number[]][] =>
  [...fields.matchAll(/(?:^|,)(a|[&o]\d{1,4}):(\d{1,6}(?:,\d{1,6})*)(?=,|$)/g)].map(([, tag, atoms]) => [tag[0], atoms.split(',').map(Number)]);

/** Several SMILES from the engine as one, with a dot between them, and the stereo groups of each, their atoms counted on and each and/or group with a number of its own. */
export function joinSmiles(list: readonly string[]): string {
  const bodies: string[] = [], fields: string[] = [], absolute: number[] = [];
  const next: Record<string, number> = { '&': 1, o: 1 };
  let at = 0;
  for (const s of list) {
    const [body, its] = splitFields(s);
    for (const [kind, atoms] of stereoGroups(its)) {
      const on = atoms.map((n) => n + at);
      if (kind === 'a') pushAll(absolute, on); else fields.push(`${kind}${next[kind]++}:${on.join(',')}`);
    }
    at += body.match(SMILES_ATOM)?.length ?? 0;
    bodies.push(body);
  }
  if (absolute.length) fields.push(`a:${absolute.join(',')}`);
  return `${bodies.join('.')}${fields.length ? ` |${fields.sort().join(',')}|` : ''}`;
}

/** Several V3000 molfiles written here as one, their atoms side by side: the stereo groups with the same number are one group. Null for one that isn't V3000. */
function joinMolfiles(list: readonly string[]): string | null {
  const atoms: string[] = [], bonds: string[] = [], groups = new Map<string, number[]>();
  for (const molblock of list) {
    if (!molblock.includes('M  V30 BEGIN CTAB')) return null;
    const from = atoms.length;
    let block = '', line = '';
    for (const l of molblock.split('\n')) {
      if (!l.startsWith('M  V30 ')) continue;
      line += l.slice(7).trimEnd();
      // (a line ending in "-" goes on in the next)
      if (line.endsWith('-')) { line = line.slice(0, -1); continue; }
      const w = line.split(' ').filter(Boolean), text = line;
      line = '';
      if (w[0] === 'BEGIN') block = w[1];
      else if (w[0] === 'END') block = '';
      else if (block === 'ATOM') atoms.push([atoms.length + 1, ...w.slice(1)].join(' '));
      else if (block === 'BOND') {
        if (text.includes('ENDPTS=')) return null;
        bonds.push([bonds.length + 1, w[1], Number(w[2]) + from, Number(w[3]) + from, ...w.slice(4)].join(' '));
      } else if (block === 'COLLECTION') {
        const its = /^(MDLV30\/\w{1,20}) ATOMS=\(\d{1,7} ([\d ]+)\)$/.exec(text.trim());
        if (!its) return null;
        groups.set(its[1], [...(groups.get(its[1]) ?? []), ...its[2].split(' ').filter(Boolean).map((n) => Number(n) + from)]);
      }
    }
  }
  const out = ['BEGIN CTAB', `COUNTS ${atoms.length} ${bonds.length} 0 0 0`, 'BEGIN ATOM', ...atoms, 'END ATOM', 'BEGIN BOND', ...bonds, 'END BOND', 'BEGIN COLLECTION',
    ...[...groups].map(([name, its]) => `${name} ATOMS=(${its.length} ${its.join(' ')})`), 'END COLLECTION', 'END CTAB'];
  return ['', '', '', '  0  0  0     0  0            999 V3000', ...out.flatMap(v30Lines), 'M  END', ''].join('\n');
}


/**
 * The pieces of a polymer (each one's SMILES and its molfile) as one SMILES. Two with and/or stereo
 * groups go to the engine together, which says which of their groups are one (a Rac flag's, or one
 * group drawn over both blocks) and which are independent: each alone has its groups from 1.
 */
async function joined(pieces: ReadonlyMap<string, string>, toSmiles: (mol: string) => Promise<string | null>): Promise<string> {
  const all = [...pieces.keys()];
  if (all.length === 1) return all[0];
  const grouped = all.filter((s) => stereoGroups(splitFields(s)[1]).some(([kind]) => kind !== 'a'));
  const mol = grouped.length > 1 ? joinMolfiles(grouped.map((s) => pieces.get(s)!)) : null;
  const together = mol ? await toSmiles(mol) : null;
  return joinSmiles(together ? [together, ...all.filter((s) => !grouped.includes(s))] : all);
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
  const drawn = [...new Set(form.units)];
  const units = await Promise.all(drawn.map((m) => toSmiles(m))), ends = form.ends ? await toSmiles(form.ends) : '';
  if (units.some((u) => !u) || ends === null) return null;
  // (each atom goes to the engine with its set's number as its atom map number, which changes the
  // atom the SMILES starts from: with every way of numbering the sets tried, the same polymer has the
  // same SMILES whichever way round, and in whatever order, it was drawn)
  const count = Math.max(0, ...form.sets);
  let smiles: string | null = null;
  for (const order of count <= ORDERED_MOST ? orders(count) : [await steadyOrder(form, (mols) => Promise.all(mols.map((m) => toSmiles(m)))) ?? drawnOrder(count)]) {
    const s = await markedSmiles(form, order, toSmiles);
    if (s === null) return null;
    if (smiles === null || s < smiles) smiles = s;
  }
  // (each unit keeps its and/or stereo groups: a racemic one isn't one enantiomer's)
  if (smiles === null) return null;
  const kinds = new Map<string, string>();
  units.forEach((u, i) => { if (!kinds.has(u!)) kinds.set(u!, drawn[i]); });
  const sorted = [...kinds].sort(([p], [q]) => (p < q ? -1 : 1));
  const unit = await joined(new Map(sorted), toSmiles);
  return { smiles, unit, parts: ends ? await joined(new Map([...sorted, ...(kinds.has(ends) ? [] : [[ends, form.ends] as const])]), toSmiles) : unit };
}

/**
 * The SMILES of atoms of a drawing that are, or hold, a polymer (polymerSmiles); undefined when none of them is one, to be
 * written as any structure is, and null for a polymer that can't be written. For Copy as SMILES, the clipboard, a picture's
 * alt text and a SMILES list, where one unit with its ends would be another compound. `mapped`: with the atoms' map numbers.
 */
export async function smilesOfPolymer(doc: Doc, atoms: Iterable<number>, species: readonly PlacedSpecies[] | undefined, toSmiles: (mol: string) => Promise<string | null>, mapped = false, held?: Held, flags?: Map<number, Shape>): Promise<string | null | undefined> {
  const form = polymerForm(doc, [...atoms], species ?? [], undefined, flags, { mapped, ...(held ? { held } : {}) });
  return form ? (await polymerSmiles(form, toSmiles))?.smiles ?? null : undefined;
}

/**
 * The molfiles whose SMILES tell a polymer from any other structure (compound-numbers.ts, structureKeys): each atom's map
 * number says which repeat groups it is in, with the groups numbered every way round where they are few. The key is the first
 * in order of each one's SMILES with its `groups` after it: which numbers each group has, and how often it is there (n, 10-20).
 */
export function polymerKeyMols(form: PolymerForm, /** steadyOrder's, for one with more groups. */ steady?: readonly number[] | null): { mol: string; groups: string }[] {
  const count = Math.max(0, ...form.sets);
  return (steady ? [steady] : count <= ORDERED_MOST ? orders(count) : [drawnOrder(count)]).map((order) => numbered(form, order));
}

/** The numbers as the groups were drawn. */
const drawnOrder = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);

/** A polymer's molfile with its sets of atoms numbered in this order, and which numbers each of its groups has. */
function numbered(form: PolymerForm, order: readonly number[]): { mol: string; groups: string } {
  return {
    mol: withAtomMaps(form.molblock, form.sets.map((n) => (n ? order[n - 1] : 0))),
    groups: form.groups.map((g) => `${g.sets.map((n) => order[n - 1]).sort((a, b) => a - b).join('+')}:${unitCount(g.label)}`).sort().join(),
  };
}

/** Each of these texts as its place among the different ones, in order, from 0. */
function ranks(texts: readonly string[]): number[] {
  const at = new Map([...new Set(texts)].sort((p, q) => (p < q ? -1 : 1)).map((t, i) => [t, i]));
  return texts.map((t) => at.get(t)!);
}

/**
 * The numbers of a polymer's sets of atoms, the same whatever order its brackets were drawn in, for one with too many to
 * try every order. The sets are first told apart by the units they are in and how often those repeat, then by the SMILES
 * with each one marked in turn while the rest are marked by what tells them apart so far, until that says no more. Sets
 * still alike then are so in the structure too (its two ends, the arms of a star): one of them goes first, and the rest
 * are told apart from there. Null for one with few sets, with more than are tried, or that the engine couldn't read;
 * rejects when the engine gave no answer.
 */
export async function steadyOrder(form: PolymerForm, toSmiles: (mols: string[]) => Promise<(string | null)[]>): Promise<number[] | null> {
  const count = Math.max(0, ...form.sets);
  if (count <= ORDERED_MOST || count >= SETS_MOST) return null;
  const kinds = [...new Set(form.units)], said = await toSmiles(kinds);
  if (said.some((u) => !u)) return null;
  const unit = new Map(kinds.map((k, i) => [k, said[i]!]));
  const inGroups = Array.from({ length: count }, (): string[] => []);
  form.groups.forEach((g, i) => { for (const n of g.sets) inGroups[n - 1].push(`${unit.get(form.units[i])} ${unitCount(g.label)}`); });
  let kind = ranks(inGroups.map((l) => l.sort().join('\n'))), asked = 0;
  // (each time round tells at least one more apart)
  for (let round = 0; round < count; round++) {
    const size = new Map<number, number>();
    for (const k of kind) size.set(k, (size.get(k) ?? 0) + 1);
    if (size.size === count) return kind.map((k) => k + 1);
    const alike = kind.flatMap((k, i) => (size.get(k)! > 1 ? [i] : []));
    asked += alike.length;
    if (asked > STEADY_SMILES || asked * form.sets.length > STEADY_ATOMS) return null;
    const tries = alike.map((at) => numbered(form, kind.map((k, i) => (i === at ? count + 1 : k + 1))));
    const got = await toSmiles(tries.map((t) => t.mol));
    if (got.some((x) => !x)) return null;
    const key = new Map(alike.map((at, i) => [at, `${got[i]} ${tries[i].groups}`]));
    const place = (k: number) => String(k).padStart(4, '0');
    let next = ranks(kind.map((k, i) => `${place(k)} ${key.get(i) ?? ''}`));
    if (new Set(next).size === size.size) {
      const first = next.findIndex((k) => k === Math.min(...alike.map((i) => next[i])));
      next = ranks(next.map((k, i) => `${place(k)} ${i === first ? 0 : 1}`));
    }
    kind = next;
  }
  return null;
}

/** How often a unit repeats, as a CXSMILES says it: n for any letter (n, m and x say the same), or a range, 10-20, typed with any dash or spaces. */
function unitCount(typed: string): string {
  const label = typed.trim().replace(/ {0,3}[-‐‑‒–—−] {0,3}/g, '-');
  return /^\d[\d-]{0,20}$/.test(label) ? label : 'n';
}

/** The polymer's CXSMILES with its sets of atoms numbered in this order. */
async function markedSmiles(form: PolymerForm, order: readonly number[], toSmiles: (mol: string) => Promise<string | null>): Promise<string | null> {
  // (an atom with a map number of its own goes with a mark for both: which of `own` it has, and its set)
  const base = Math.max(0, ...form.sets) + 1, own = [0, ...new Set((form.maps ?? []).filter((n) => n))];
  const at = new Map(own.map((n, i) => [n, i])), marks = form.sets.map((n, i) => (n ? order[n - 1] : 0) + base * at.get(form.maps?.[i] ?? 0)!);
  // (too many to number every pair of a set and a map number: only the pairs there are, in the same order, 0 still 0)
  const used = base * own.length > SETS_MOST + 1 ? [...new Set([0, ...marks])].sort((a, b) => a - b) : null;
  if (used && used.length > SETS_MOST + 1) return form.maps ? markedSmiles({ ...form, maps: undefined }, order, toSmiles) : null;
  const place = used && new Map(used.map((n, i) => [n, i]));
  const mapped = await toSmiles(withAtomMaps(form.molblock, place ? marks.map((n) => place.get(n)!) : marks));
  if (!mapped) return null;
  const [body, fields] = splitFields(mapped);
  const numbers: number[] = [];
  const written = (plain: boolean) => body.replace(SMILES_ATOM, (atom) => {
    const n = /:(\d+)\]$/.exec(atom), written = n ? Number(n[1]) : 0, mark = used ? used[written] ?? 0 : written, map = own[Math.floor(mark / base)];
    if (!plain) numbers.push(mark % base);
    if (!n) return atom;
    const sym = atom.slice(1, n.index);
    return map ? `[${sym}:${map}]` : (plain && plainAtom(sym)) || `[${sym}]`;
  });
  const bracketed = written(false), plain = written(true);
  // (without the brackets only where it is the same structure: a radical's [CH2] keeps them)
  const same = await Promise.all([bracketed, plain].map((m) => toSmiles(m)));
  const groups = form.groups.map((g) => {
    const its = new Set(g.sets.map((n) => order[n - 1]));
    return `Sg:n:${numbers.flatMap((n, i) => (its.has(n) ? [i] : [])).join(',')}:${unitCount(g.label)}:ht`;
  });
  // (in one order, whatever order the brackets were drawn in)
  return `${same[0] && same[0] === same[1] ? plain : bracketed} |${[...(fields ? [fields] : []), ...groups.sort()].join(',')}|`;
}

/** Whether a SMILES has and/or stereo groups of its own (&1:, o1:), which another species' in a reaction could be taken for. */
export const hasStereoGroups = (smiles: string): boolean => stereoGroups(splitFields(smiles)[1]).some(([kind]) => kind !== 'a');

/** What is said to an assistant with a polymer's SMILES, which it could read as the molecule before the |…|. */
export const polymerNote = (p: PolymerSmiles): string => `Note: ${p.smiles} is a polymer, not one molecule. Its repeat unit is ${p.unit} (* is where the chain goes on), repeated an unknown number of times. The SMILES before the | has one unit only, so don't take it for the compound or calculate a formula or mass from it.`;
