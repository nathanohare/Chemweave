// A polymer (brackets labeled n) written so that it is never taken for one molecule: as a CXSMILES
// that says which atoms repeat (ChemAxon Extended SMILES, "Sg:n:" for a structural repeat unit), and
// its repeat unit on its own, *CC*. The Compound Library keeps both, Find Structure in Files and the
// library search by the unit, and an assistant is given both. CH3–[CH2CH2]n–CH3 isn't butane.

import { Doc, type Shape } from '../model';
import type { Vec } from '../geom';
import { flagOwners as flagOwnersOf } from './chiral-flag';
import { toMolfile } from './molfile';
import { expandNumbered, groupsRound, repeatGroups, speciesDrawnOut, type RepeatExpansion, type RepeatGroup, type TypedAtoms } from './polymer';
import type { PlacedSpecies } from './species';

/** What the chemistry engine is asked for a polymer: its molfile with the repeating atoms numbered (atom maps), and each repeat unit's. */
export interface PolymerForm {
  molblock: string;
  /** Each repeat group: its label, and the atom map numbers of its atoms. */
  groups: { label: string; maps: number[] }[];
  /** Each repeat unit on its own, a * where the chain goes on. */
  units: string[];
}

/** A polymer's SMILES (a CXSMILES with its repeat groups) and its repeat unit's (several, with a dot between them). */
export interface PolymerSmiles { smiles: string; unit: string }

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

/** The most sets of repeat groups an atom can be in, for the three columns a V2000 molfile has for a map number. */
const MAPS_MOST = 999;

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
  const inside = left.map((g) => { const set = new Set(g.inner); return new Set(ids.filter((id) => set.has(drawnAs(id)))); });
  const ex = toMolfile(d, ids, '', { species: typed, enhanced: true, flagOwners: owners ?? flagOwnersOf(doc) });
  // (each atom numbered by the groups it is in, one in brackets inside others in more than one; an
  // atom map number changes which atom the engine starts from, so the same polymer drawn the other
  // way round has the same SMILES)
  const typedIn = typedGroups(left, ex.typed ?? []);
  const numbers = new Map<string, number>();
  const maps = ex.map.map((id, k) => {
    // (a hydrogen keeps no number: the engine would keep it as an atom of its own)
    if (isHydrogen(ex.molblock, k)) return 0;
    const at = left.flatMap((_, i) => (inside[i].has(id) || typedIn[i].has(k) ? [i] : []));
    if (!at.length) return 0;
    const key = at.join();
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return numbers.get(key)!;
  });
  if (numbers.size > MAPS_MOST) return null;
  return {
    molblock: withAtomMaps(ex.molblock, maps),
    groups: left.map((g, i) => ({ label: g.text, maps: [...numbers].filter(([key]) => key.split(',').includes(String(i))).map(([, n]) => n) })),
    units: left.map((g, i) => unitMolfile(d, inside[i], typed.filter((s) => groupsRound(left, s.from ?? s).includes(g)))),
  };
}

/** The drawn atom each atom of a structure drawn out stands for: itself, or the one a copy was made from. */
function originals(x: RepeatExpansion | null): (id: number) => number {
  const from = new Map<number, number>();
  for (const d of x?.drawn ?? []) for (const u of d.units.slice(1)) for (const [a, copy] of u) from.set(copy, a);
  return (id) => {
    let at = id;
    // (a copy of a copy, where one group is inside another: bounded by how many there are)
    for (let k = 0; k <= from.size && from.has(at); k++) at = from.get(at)!;
    return at;
  };
}

/** For each group, the molfile atoms of the text boxes inside its brackets. */
function typedGroups(left: readonly RepeatGroup[], typed: readonly TypedAtoms[]): Set<number>[] {
  const out = left.map(() => new Set<number>());
  for (const t of typed) {
    const round = new Set(groupsRound(left, t));
    left.forEach((g, i) => { if (round.has(g)) for (const k of t.atoms) out[i].add(k); });
  }
  return out;
}

/** Whether a molfile's atom (from 0) is a hydrogen. */
function isHydrogen(molblock: string, k: number): boolean {
  const lines = molblock.split('\n');
  const v3 = lines.findIndex((l) => l.startsWith('M  V30 BEGIN ATOM'));
  return v3 >= 0 ? lines[v3 + 1 + k].split(' ').filter(Boolean)[3] === 'H' : lines[4 + k].slice(31, 34).trim() === 'H';
}

/** A repeat unit's molfile: its atoms, with a * in place of the atom each bond crossing the brackets goes to. */
function unitMolfile(doc: Doc, inside: ReadonlySet<number>, species: PlacedSpecies[]): string {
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
  return toMolfile(d, ids, '', { species, enhanced: true }).molblock;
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

/**
 * A polymer's SMILES from the engine (`toSmiles`), or null when it couldn't read it. The atoms of a
 * CXSMILES are counted from 0 in the order they are written, as its Sg field lists them.
 */
export async function polymerSmiles(form: PolymerForm, toSmiles: (mol: string) => Promise<string | null>): Promise<PolymerSmiles | null> {
  const [mapped, ...units] = await Promise.all([form.molblock, ...form.units].map((mb) => toSmiles(mb).catch(() => null)));
  if (!mapped || units.some((u) => !u)) return null;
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
  const same = await Promise.all([bracketed, plain].map((s) => toSmiles(s).catch(() => null)));
  const smiles = same[0] && same[0] === same[1] ? plain : bracketed;
  const groups = form.groups.map((g) => {
    const its = new Set(g.maps);
    const label = g.label.trim();
    return `Sg:n:${numbers.flatMap((n, i) => (its.has(n) ? [i] : [])).join(',')}:${/^[A-Za-z0-9-]{1,20}$/.test(label) ? label : 'n'}:ht`;
  });
  // (in one order, whatever order the brackets were drawn in)
  return { smiles: `${smiles} |${[...(fields ? [fields] : []), ...groups.sort()].join(',')}|`, unit: [...new Set(units.map((u) => splitFields(u!)[0]))].sort().join('.') };
}

/** Whether a SMILES is a polymer's, as polymerSmiles writes it. */
export const isPolymerSmiles = (smiles: string): boolean => / \|[^|]*\bSg:n:/.test(smiles);

/** What is said to an assistant with a polymer's SMILES, which it could read as the molecule before the |…|. */
export const polymerNote = (p: PolymerSmiles): string => `Note: ${p.smiles} is a polymer, not one molecule. Its repeat unit is ${p.unit} (* is where the chain goes on), repeated an unknown number of times. The SMILES before the | has one unit only, so don't take it for the compound or calculate a formula or mass from it.`;
