// What an atom is, for pairing atoms across a reaction step (Map Atoms, and the animation's own
// pairing): its element and isotope, or, for a label that stands for a group (Ph, Boc, CO2Me), the
// group it stands for. Such a label is stored as one atom (often a carbon), so by element alone a
// phenyl would pair with a Boc group or with any carbon of the skeleton, and an ¹⁸O with a plain O.

import { ELEMENT_WITH_H, isMetalAtom, joinValence, type Atom, type Doc } from '../model';
import { tokenize, atomLabelGraph, labelGraphWithMass, isGenericLabel, isCarbonylLabel, nicknameVersion, type MiniGraph } from '../chem/labels';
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
  /** For a group label: its atoms and how they are joined, without bond orders (see rootedKey), for comparing it with the atoms drawn out on the other side. */
  skeleton?: string;
  /** For a group label: what the atom its bonds meet is bonded to inside the group ("8", "8" for CO2Me's carbon), to tell which drawn atom it is. */
  around?: string[];
  /**
   * For a group label: the group as far as its first atoms other than carbon, without what is bonded
   * to them beyond (the same for CO2H, CO2Me and CO2Et, and for CH2OH and CH2OAc), and whether that
   * is the whole group (bare: CO2H, CH2OH), for pairing an acid or alcohol with its ester or ether.
   */
  core?: string;
  bare?: boolean;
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

/** What an atom is, for pairing (see AtomKind). Kept by what decides it, as a label can stand for a big group. */
const KINDS = new Map<string, AtomKind>();

/**
 * What an atom is, for pairing (see AtomKind). `degree` is the valence its bonds in its drawing give it
 * (joinValence): a label is read for that, as Expand Label reads it (CO with two single bonds or one
 * double is a C=O, with three a C–OH).
 */
export function kindOf(a: Pick<Atom, 'z' | 'label' | 'isotope'> & { group?: string }, degree = 1, toMetal = false): AtomKind {
  // (a carbonyl ligand on a metal, written OC when it sits left of the metal, is bonded through its
  // carbon, as CO is: M–C≡O, never a methoxy)
  // (with a mass written before it, 13CO on its carbon, 18OC on its oxygen)
  const text = a.label?.trim() ?? '';
  const pre = MASS.exec(text);
  const carbonyl = toMetal && !a.group && !!text && isCarbonylLabel(pre ? text.slice(pre[1].length) : text);
  const oMass = carbonyl && pre && text.slice(pre[1].length) === 'OC' ? massOf(pre[1]) : 0;
  // (with the nicknames' version: a label read by a nickname is read again once the nicknames change)
  const id = `${nicknameVersion}|${a.z}|${a.isotope || 0}|${a.label ?? ''}|${a.group ?? ''}|${degree}|${carbonyl ? 'M' : ''}`;
  let k = KINDS.get(id);
  if (!k) {
    k = kindNow(carbonyl ? { ...a, label: pre && !oMass ? text : 'CO' } : a, degree, oMass);
    if (KINDS.size > 2000) KINDS.clear();
    KINDS.set(id, k);
  }
  return k;
}

/** A mass written before a label (13 or ¹³) as a number. */
const massOf = (m: string) => Number([...m].map((c) => (SUPERSCRIPT.includes(c) ? String(SUPERSCRIPT.indexOf(c)) : c)).join(''));

/** `oMass`: a CO label's oxygen is of this mass (a carbonyl ligand written 18OC on a metal). */
function kindNow(a: Pick<Atom, 'z' | 'label' | 'isotope'> & { group?: string }, degree: number, oMass = 0): AtomKind {
  let iso = a.isotope || 0;
  // (counts written as subscripts, SiMe₃, read as SiMe3)
  const orig = a.label?.trim().replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));
  let label = orig;
  if (!label || (GENERIC.test(label) && label === SYMBOLS[a.z])) return { key: elKey(a.z, iso) };
  if (isGenericLabel(label) || GENERIC.test(label)) return { key: `label:${label}` };
  // (a label that can't be read keeps its isotope: two atoms with one alias, one of them ¹³C, are not the same)
  const unread = (): AtomKind => ({ key: `label:${orig}${a.isotope ? `^${a.isotope}` : ''}` });
  const mass = a.group ? null : MASS.exec(label);
  if (mass) {
    const digits = [...mass[1]].map((c) => (SUPERSCRIPT.includes(c) ? String(SUPERSCRIPT.indexOf(c)) : c)).join('');
    iso = iso || Number(digits);
    label = label.slice(mass[1].length);
  }
  // (a contracted label stands for the group it keeps, not for what its name means now)
  const read = atomLabelGraph({ label, group: a.group }, degree);
  const g = oMass && read ? { ...read, atoms: read.atoms.map((x) => (x.z === 8 ? { ...x, iso: oMass } : x)) } : read;
  const at = g?.atoms[0];
  // (the mass goes with the element written right after it: in ¹⁸O2N the bonds meet the nitrogen, and the ¹⁸O are its oxygens)
  const massZ = mass ? elementNumber(/^[A-Z][a-z]?/.exec(label)?.[0] ?? '') : undefined;
  // (the label read again with its mass: the atoms the reader built from that first element, and
  // only those: in 13CH3CH2O one C, in 18O2N both O, wherever the label joins)
  const massNo = mass ? Number(mass[1].replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUPERSCRIPT.indexOf(c)))) : 0;
  const gm = mass && g && massZ !== undefined ? labelGraphWithMass(label, massNo) : null;
  const marked = new Set<number>();
  if (gm && g && gm.atoms.length === g.atoms.length) gm.atoms.forEach((x, i) => { if (x.iso === massNo && !g.atoms[i].iso && x.z === g.atoms[i].z) marked.add(i); });
  // (an abbreviation read whole takes none: the old reading, the mass on the joining atom when it is that element, else on each of its atoms)
  const fallback = !!mass && !marked.size;
  const elsewhere = fallback && !!at && massZ !== undefined && massZ !== at.z;
  if (mass && (fallback ? elsewhere : !marked.has(0))) iso = a.isotope || 0;
  const isoOf = (x: MiniGraph['atoms'][number], i: number) => (i === 0 ? 0 : (marked.has(i) || (elsewhere && x.z === massZ)) && !x.iso ? massNo : x.iso ?? 0);
  if (g && at && !at.dummy && at.z > 0) {
    const atIso = iso || at.iso || 0;
    // (a hydrogen of another mass, the D of CD3 or OD, is part of what the atom is)
    const heavyH = (x: MiniGraph['atoms'][number]) => x.z === 1 && !!x.iso;
    // one atom with its hydrogens (Me, OH, Cl, 13CH3): that atom; with deuterium or tritium (CD3, OD), that atom with them
    if (!g.atoms.some((x, i) => i > 0 && (x.dummy || x.z !== 1))) {
      const hs = g.atoms.filter((x, i) => i > 0 && heavyH(x)).map((x) => x.iso).sort().join(',');
      // (which may still pair with that atom drawn, its deuterium drawn as atoms of their own)
      return hs ? { key: `${elKey(at.z, atIso)}+${hs}`, main: elKey(at.z, atIso) } : { key: elKey(at.z, atIso) };
    }
    const written = !!a.label && tokenize(label).some((t) => t.kind === 'el' && (t.text === 'D' || t.text === 'T' ? 1 : elementNumber(t.text)) === at.z);
    const attach = elKey(at.z, atIso);
    const hetero = g.atoms.some((x) => !x.dummy && x.z !== 1 && x.z !== 6);
    const heavy = (i: number) => g.atoms[i].dummy || g.atoms[i].z !== 1;
    const bonds = g.bonds.filter((b) => heavy(b.a) && heavy(b.b));
    const inner = bonds.filter((b) => b.a === 0 || b.b === 0).length;
    // (the atom the bonds meet is in a ring when a neighbour reaches it again another way round)
    const nbs: number[][] = g.atoms.map(() => []);
    for (const b of bonds) { nbs[b.a].push(b.b); nbs[b.b].push(b.a); }
    const ring = nbs[0].some((start) => {
      const seen = new Set([0, start]);
      const stack = [start];
      while (stack.length) {
        const u = stack.pop()!;
        for (const v of nbs[u]) {
          if (v === 0 && u !== start) return true;
          if (!seen.has(v)) { seen.add(v); stack.push(v); }
        }
      }
      return false;
    });
    const keep = g.atoms.map((x, i) => i === 0 || x.dummy || x.z !== 1 || heavyH(x));
    const nodes = g.atoms.map((x, i) => (x.dummy ? '*' : elKey(x.z, i === 0 ? atIso : isoOf(x, i))));
    const edges = g.bonds.filter((b) => keep[b.a] && keep[b.b]).map((b) => [b.a, b.b, b.order] as [number, number, number]);
    const skeleton = rootedKey(nodes, edges, keep, false);
    const around = nbs[0].map((i) => nodes[i]).sort();
    // (the group up to its first atoms other than carbon, reached through carbon from the atom its
    // bonds meet, without what hangs on them: CO2H, CO2Me and CO2Et all C(=O)O, CH2OH and CH2OAc C–O)
    const near = new Set([0]);
    const todo = [0];
    while (todo.length) {
      const u = todo.pop()!;
      if (u !== 0 && (g.atoms[u].dummy || g.atoms[u].z !== 6)) continue;
      for (const v of nbs[u]) if (!near.has(v)) { near.add(v); todo.push(v); }
    }
    // (with a deuterium on one of those atoms: CO2D is as bare as CO2H)
    const onNear = (i: number) => g.bonds.some((b) => (b.a === i && near.has(b.b)) || (b.b === i && near.has(b.a)));
    const nearKeep = keep.map((k, i) => k && (near.has(i) || (!heavy(i) && onNear(i))));
    const core = rootedKey(nodes, edges, nearKeep, true);
    const bare = keep.every((k, i) => !k || nearKeep[i]);
    return { key: `group:${rootedKey(nodes, edges, keep, true)}`, attach, written, ring, inner, skeleton, around, core, bare, ...(written && hetero ? { main: attach } : {}) };
  }
  if (!g) {
    // a label that can't be read as a formula: an element only when it is that element with its
    // hydrogens and charge (NH, NH3+), never by its first letters (Py is not P, nor Naph Na)
    const el = ELEMENT_WITH_H.exec(label.replace(/\d*[+\-−]+\d*$/, ''))?.[1];
    const z = el === undefined ? undefined : elementNumber(el);
    if (z !== undefined) return { key: elKey(z, iso || (el === 'D' ? 2 : el === 'T' ? 3 : 0)) };
  }
  return unread();
}

/** What an atom of a drawing is, for pairing (see kindOf): read for its bonds there, and a CO or OC label on a metal as carbon monoxide. */
export function kindIn(doc: Doc, a: Atom): AtomKind {
  const toMetal = !!a.label && (doc.adj.get(a.id) ?? []).some((bid) => {
    const b = doc.bonds.get(bid);
    return !!b && isMetalAtom(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1));
  });
  const valence = (doc.adj.get(a.id) ?? []).reduce((n, bid) => { const b = doc.bonds.get(bid); return b ? n + joinValence(b) : n; }, 0);
  return kindOf(a, valence, toMetal);
}

/** The pairing key alone (see AtomKind.key). */
export const atomKind = (a: Pick<Atom, 'z' | 'label' | 'isotope'> & { group?: string }): string => kindOf(a).key;

/**
 * Whether two pairing keys (or the keys of the atoms group labels' bonds meet) are atoms that one
 * can't become in a reaction: one element in two masses (¹⁸O and O, D and H), or a labeled isotope
 * and another element.
 */
export function isotopeClash(p: string, q: string): boolean {
  // (a mass is held to on a carbon with its deuterium too, "6^13+2,2,2" of 13CD3)
  const a = /^(\d+)(?:\^(\d+))?(?:\+[\d,]+)?$/.exec(p), b = /^(\d+)(?:\^(\d+))?(?:\+[\d,]+)?$/.exec(q);
  if (!a || !b) return false;
  return a[1] === b[1] ? (a[2] ?? '') !== (b[2] ?? '') : !!(a[2] || b[2]);
}

/**
 * A string that is the same for two group graphs with the same atoms joined the same way, rooted
 * at atom 0 (the one bonded to the structure; `keep` the atoms counted, the others left out).
 * Hydrogens are left out, so a group keeps its key however it is written (Ph and C6H5); with
 * `orders`, how many bonds each atom has counts too (a double bond two), so Ph is not Cy nor allyl propyl.
 */
export function rootedKey(nodes: string[], edges: [number, number, number][], keep: boolean[], orders: boolean): string {
  const nbr: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) if (keep[a] && keep[b]) { nbr[a].push(b); nbr[b].push(a); }
  // (with orders, each atom's bonds summed, so an aromatic ring and the same ring drawn Kekulé, Ph and Ph3P's rings, agree)
  const sum = nodes.map(() => 0);
  for (const [a, b, o] of edges) if (keep[a] && keep[b]) { sum[a] += o; sum[b] += o; }
  let lab = nodes.map((x, i) => x + (orders ? `~${sum[i]}` : '') + (i === 0 ? '!' : ''));
  // (Weisfeiler–Lehman rounds, each label hashed short so it doesn't grow, until the atoms stop being
  // told further apart, and no more than a group's atoms a few dozen bonds apart need)
  let kinds = new Set(lab).size;
  for (let r = 0; r < Math.min(nodes.length, 40); r++) {
    lab = lab.map((l, i) => hash(l + '(' + nbr[i].map((j) => lab[j]).sort().join(',') + ')'));
    const now = new Set(lab).size;
    if (now === kinds && r > 0) break;
    kinds = now;
  }
  return lab.filter((_, i) => keep[i]).sort().join('.') + '|' + lab[0];
}

/** FNV-1a, as eight hex digits. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
