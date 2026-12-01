// What an atom is, for pairing atoms across a reaction step (Map Atoms, and the animation's own
// pairing): its element and isotope, or, for a label that stands for a group (Ph, Boc, CO2Me), the
// group it stands for. Such a label is stored as one atom (often a carbon), so by element alone a
// phenyl would pair with a Boc group or with any carbon of the skeleton, and an ¹⁸O with a plain O.

import { ELEMENT_WITH_H, type Atom } from '../model';
import { tokenize, labelGraph, isGenericLabel, type MiniGraph } from '../chem/labels';
import { SYMBOLS, elementNumber } from '../chem/elements';

/** Labels that stand for any group (R, R1, R', Ar, X, Het, Alk, Nu…), not for an atom. */
const GENERIC = /^(?:R|Ar|X|Het|Alk|Hal|Nu|E|G|Q|L|M|Y|Z)\d*'*$/;
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** A mass number written before the label's first element: 18OH, ¹⁸OH, 13CH3. */
const MASS = /^(\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?=[A-Z])/;

export interface AtomKind {
  /**
   * The same for two atoms only when one can become the other in a reaction: "8" for oxygen,
   * "8^18" for ¹⁸O, "1^2" for deuterium (as D or as hydrogen of mass 2), "6" for a Me label (one
   * carbon), "group:…" for a group label (the same for every way of writing that group: Ph and
   * C6H5, TMS and SiMe3, Boc and CO2tBu), "label:R" for a label that stands for any group.
   */
  key: string;
  /** For a group label: the element (and mass) of the atom its bonds meet, as an element key ("6" for Ph, "16" for Ts). */
  attach?: string;
  /** For a group label: that atom is written as an element in the label (OMe, CO2Me), not hidden in an abbreviation (Ph, Boc). */
  written?: boolean;
  /**
   * For a group label written with the atom its bonds meet and something other than carbon (OMe,
   * OAc, N3, CN, NHBoc, CO2Et): that atom's element key, for pairing with an atom drawn plainly
   * (the O of methoxide with the O of an OMe). Not for a hydrocarbon (C6H5, CH2Ph, C2H5), which is
   * a group in another spelling and pairs with drawn atoms only as Ph does.
   */
  main?: string;
  /** For a group label: what the atom its bonds meet looks like drawn out, for comparing it with a drawn atom: in a ring (Ph, Cy; not Ts or Boc), and how many atoms of the group it is bonded to (2 for Ph and Boc, 3 for Ts). */
  ring?: boolean;
  inner?: number;
}

/**
 * Whether two atoms may pair: the same key; or a plain atom and a group label written with that
 * atom (see AtomKind.main). Two group labels pair only when they stand for the same group.
 */
export function samePairing(x: AtomKind | undefined, y: AtomKind | undefined): boolean {
  if (!x || !y) return false;
  if (x.key === y.key) return true;
  if (x.key.startsWith('group:') && y.key.startsWith('group:')) return false;
  return (x.main ?? x.key) === (y.main ?? y.key);
}

const elKey = (z: number, iso: number) => (iso ? `${z}^${iso}` : String(z));

/** What an atom is, for pairing (see AtomKind). */
export function kindOf(a: Pick<Atom, 'z' | 'label' | 'isotope'>): AtomKind {
  let iso = a.isotope || 0;
  let label = a.label?.trim();
  if (!label || (GENERIC.test(label) && label === SYMBOLS[a.z])) return { key: elKey(a.z, iso) };
  if (isGenericLabel(label) || GENERIC.test(label)) return { key: `label:${label}` };
  const mass = MASS.exec(label);
  if (mass) {
    const digits = [...mass[1]].map((c) => (SUPERSCRIPT.includes(c) ? String(SUPERSCRIPT.indexOf(c)) : c)).join('');
    iso = iso || Number(digits);
    label = label.slice(mass[1].length);
  }
  const g = labelGraph(label);
  const at = g?.atoms[0];
  if (g && at && !at.dummy && at.z > 0) {
    const atIso = iso || at.iso || 0;
    // one atom with its hydrogens (Me, OH, D, Cl, 13CH3): that atom
    if (!g.atoms.some((x, i) => i > 0 && (x.dummy || x.z !== 1))) return { key: elKey(at.z, atIso) };
    const written = tokenize(label).some((t) => t.kind === 'el' && (t.text === 'D' || t.text === 'T' ? 1 : elementNumber(t.text)) === at.z);
    const attach = elKey(at.z, atIso);
    const hetero = g.atoms.some((x) => !x.dummy && x.z !== 1 && x.z !== 6);
    const heavy = (i: number) => g.atoms[i].dummy || g.atoms[i].z !== 1;
    const bonds = g.bonds.filter((b) => heavy(b.a) && heavy(b.b));
    const inner = bonds.filter((b) => b.a === 0 || b.b === 0).length;
    // (the atom the bonds meet is in a ring when a neighbour reaches it again another way round)
    const nb = (u: number) => bonds.flatMap((b) => (b.a === u ? [b.b] : b.b === u ? [b.a] : []));
    const ring = nb(0).some((start) => {
      const seen = new Set([0, start]);
      const stack = [start];
      while (stack.length) {
        const u = stack.pop()!;
        for (const v of nb(u)) {
          if (v === 0 && u !== start) return true;
          if (!seen.has(v)) { seen.add(v); stack.push(v); }
        }
      }
      return false;
    });
    return { key: `group:${canonical(g, atIso)}`, attach, written, ring, inner, ...(written && hetero ? { main: attach } : {}) };
  }
  if (!g) {
    // a label that can't be read as a formula: an element only when it is that element with its
    // hydrogens and charge (NH, NH3+), never by its first letters (Py is not P, nor Naph Na)
    const el = ELEMENT_WITH_H.exec(label.replace(/\d*[+\-−]+\d*$/, ''))?.[1];
    const z = el === undefined ? undefined : elementNumber(el);
    if (z !== undefined) return { key: elKey(z, iso || (el === 'D' ? 2 : el === 'T' ? 3 : 0)) };
  }
  return { key: `label:${label}` };
}

/** The pairing key alone (see AtomKind.key). */
export const atomKind = (a: Pick<Atom, 'z' | 'label' | 'isotope'>): string => kindOf(a).key;

/**
 * A string that is the same for two group graphs with the same atoms joined the same way, rooted
 * at the atom bonded to the structure. Hydrogens and bond orders are left out, so a group keeps
 * its key however it is written (Ph and C6H5) and as its bonds change (Ph and Cy).
 */
function canonical(g: MiniGraph, rootIso: number): string {
  const n = g.atoms.length;
  const keep = g.atoms.map((x, i) => i === 0 || x.dummy || x.z !== 1);
  const nbr: number[][] = g.atoms.map(() => []);
  for (const b of g.bonds) if (keep[b.a] && keep[b.b]) { nbr[b.a].push(b.b); nbr[b.b].push(b.a); }
  let lab = g.atoms.map((x, i) => (x.dummy ? '*' : elKey(x.z, i === 0 ? rootIso : x.iso ?? 0)) + (i === 0 ? '!' : ''));
  // (Weisfeiler–Lehman rounds, each label hashed short so it doesn't grow)
  for (let r = 0; r < n; r++) lab = lab.map((l, i) => hash(l + '(' + nbr[i].map((j) => lab[j]).sort().join(',') + ')'));
  return lab.filter((_, i) => keep[i]).sort().join('.') + '|' + lab[0];
}

/** FNV-1a, as eight hex digits. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
