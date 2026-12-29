// Whether two saved structures with one SMILES are the same molecule. A SMILES leaves things out: what a label or * stands
// for, captions, cis and trans at a metal (cisplatin and transplatin), the enantiomers of an allene or a hindered biaryl,
// which atoms a repeat unit's brackets are round. The Excel reader asks this before it gives a copied cell a structure back.

import { labelGivesPair } from '../chem/given-pairs';
import { Doc, isMetalAtom, oxideBond, PARTIAL, type Atom, type Bond, type Contents } from '../model';
import { bracketRegions } from '../chem/polymer';
import { inPolygon } from '../geom';
import { SQUARE_PLANAR } from '../chem/left-out-stereo';

/** What a structure's molecule is told by. */
interface Told {
  /** Its atoms, each with those round it, and its captions: the same text for the same molecule however it was drawn. */
  marks: string;
  /** Where that can't tell all, the drawing, to be compared with the other's. */
  drawing: Drawing | null;
}

interface Drawing {
  atoms: { x: number; y: number; mark: string; /** The atoms a bond to several is to. */ to: number[] | null }[];
  bonds: { i: number; j: number; code: string }[];
}

/** A bond towards the reader (up) or away (down); narrow at its first atom (u, d) or as wide all along (U, D). A dash is read as a hash. */
const UP_DOWN: Partial<Record<Bond['display'], string>> = { wedge: 'u', hollowWedge: 'u', hashWedge: 'd', bold: 'U', hash: 'D', dash: 'D' };
/** The same bond seen from behind the page. */
const BEHIND: Record<string, string> = { u: 'd', d: 'u', U: 'D', D: 'U' };
const behind = (code: string): string => BEHIND[code] ?? code;

/** A short stand-in for a text, the same for the same text (kept in memory only). */
function short(text: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** The steps one structure's marks may take: a chain of about 1,000 atoms is followed to its ends, and a longer one is told by its drawing. */
const MARK_STEPS = 500_000;
/** The steps comparing two drawings may take. */
const DRAWING_STEPS = 2_000_000;
/** The metals of one structure whose ligands are told by their order, and the most ligands of one. */
const MAX_CENTERS = 20, MAX_LIGANDS = 12;

const list = <T>(v: readonly T[] | undefined): T[] => (Array.isArray(v) ? v.filter((x) => !!x && typeof x === 'object') : []);

/** Is each of these double bonds in a small ring, where its ends can only be cis? (`next`: each atom's neighbors.) */
function inSmallRings(doubles: readonly (readonly [number, number])[], next: readonly number[][]): boolean[] {
  // (a structure too large to look all through: the rest are taken as ones that aren't)
  let left = 20_000;
  return doubles.map(([a, b]) => {
    const seen = new Set([a]);
    let edge = [a];
    for (let n = 0; n < 7 && edge.length; n++) {
      const on: number[] = [];
      for (const i of edge) for (const j of next[i]) {
        if (--left < 0) return false;
        if (seen.has(j) || (i === a && j === b)) continue;
        if (j === b) return true;
        seen.add(j);
        on.push(j);
      }
      edge = on;
    }
    return false;
  });
}

/** Are two of an atom's neighbors joined other than through it (a chelate's donors, the carbons of a cyclopentadienyl ring)? */
function ringThrough(center: number, next: readonly number[][]): boolean {
  const from = new Map<number, number>();
  for (const start of next[center]) {
    if (from.has(start)) return true;
    from.set(start, start);
    const todo = [start];
    // bounded: each atom is put on the list once
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      for (const j of next[i]) if (j !== center && !from.has(j)) { from.set(j, start); todo.push(j); }
    }
  }
  return false;
}

/** Metals of groups 4 and 12 to 14, which have no d electrons or ten of them in their usual ions. */
const D0_OR_D10: ReadonlySet<number> = new Set([22, 40, 72, 30, 48, 80, 13, 31, 49, 32, 50, 82]);

/**
 * Are a metal's four ligands a tetrahedron, as round Sn(IV), Ti(IV) or Zn(II) (d0 and d10: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed.,
 * Pearson 2014, §9.3.2)? Which two are beside each other on the page then says nothing, as with a carbon's. Of groups 4 and 14 only
 * where the charge and the bonds (`shared`, less those the ligand gives) take all four electrons: tin(II), as in SnCl2(NH3)2 or [SnCl2Br2]2−, has a lone pair.
 */
const tetrahedron = (z: number, charge: number, ligands: number, shared: number): boolean => ligands === 4 && D0_OR_D10.has(z) && (![22, 40, 72, 32, 50, 82].includes(z) || 4 - charge - shared === 0);

/**
 * Has a main group atom with these bonds a lone pair? Four ligands round one are then not a tetrahedron: SeF2Cl2 is a seesaw and
 * XeF2Cl2 a square, so which ligands are beside each other tells isomers apart (VSEPR; polyhedral symbols SS-4 and SP-4, IUPAC Red Book 2005, IR-9.3.2.1).
 */
function lonePair(z: number, charge: number, orders: number): boolean {
  const group = [[15, 33, 51], [16, 34, 52], [17, 35, 53], [18, 36, 54]].findIndex((g) => g.includes(z));
  return group >= 0 && 5 + group - charge - orders >= 2;
}

/** O, S, Se and Te. */
const CHALCOGENS = [8, 16, 34, 52];

/** The most bonds an atom that gives a metal its pair has (DMSO's S: its O, two C and the metal). */
const MOST_DONOR_BONDS = 4;
/** The most a label that gives one has (a group on several metals and its own neighbors): each is asked about with all of them, so an atom with thousands is not. */
const MOST_LABEL_BONDS = 12;

/**
 * Has a neutral atom drawn without a label its usual bonds without the one to a metal, which it then gives its pair along: an amine's or a pyridine's
 * N, a phosphine's P, an ether's O, a sulfide's or sulfoxide's S, the C of carbon monoxide or an isocyanide, or one between two N (a carbene)?
 * Its charges may be drawn apart too: C⁻≡O⁺, R–N⁺≡C⁻, R3P⁺–O⁻, R3N⁺–O⁻, R3P⁺–S⁻.
 * An acetylide's or a cyanide's C is not: its bond is an ordinary one.
 */
function fullWithout(atoms: readonly Atom[], l: number, others: readonly { order: number; to: number }[], own: readonly (readonly Bond[])[]): boolean {
  const a = atoms[l], sum = others.reduce((t, x) => t + x.order, 0);
  if (a.label || others.some((x) => isMetalAtom(atoms[x.to]))) return false;
  if (a.charge === -1) return others.length === 1 && atoms[others[0].to].charge === 1 && sum === (a.z === 6 ? 3 : CHALCOGENS.includes(a.z) ? 1 : -1);
  if (a.charge) return false;
  if ([7, 15, 33, 51].includes(a.z)) return sum === 3;
  if (CHALCOGENS.includes(a.z)) return sum === 2 || (a.z !== 8 && sum === 4);
  if (a.z !== 6) return false;
  const to = others.map((x) => atoms[x.to]);
  if (others.length === 1) return to[0].z === 8 && !to[0].label && sum >= 2 && own[others[0].to].length === 1 || to[0].z === 7 && sum === 3 && own[others[0].to].length === 2;
  return others.length === 2 && (a.radical === 'singlet' || to.every((x) => x.z === 7)) && sum <= 3;
}

function toldBy(c: Contents, smiles: string): Told {
  const atoms = list(c.atoms), at = new Map(atoms.map((a, i) => [a.id, i]));
  const next: number[][] = atoms.map(() => []), own: Bond[][] = atoms.map(() => []);
  const bonds = list(c.bonds).flatMap((b) => { const i = at.get(b.a1), j = at.get(b.a2); return i === undefined || j === undefined ? [] : [{ b, i, j }]; });
  // (the orders of each atom's bonds together, not each bond's own: a benzene ring's double bonds may be drawn either way round)
  const orders = atoms.map(() => 0), shared = atoms.map(() => 0), charges = atoms.map((a) => a.charge || 0);
  for (const { b, i, j } of bonds) {
    next[i].push(j);
    next[j].push(i);
    own[i].push(b);
    own[j].push(b);
    orders[i] += b.order;
    orders[j] += b.order;
    if (b.display !== 'dative' && b.display !== 'hydrogen' && b.display !== 'ionic') { shared[i] += b.order; shared[j] += b.order; }
  }
  // (and a pair a neutral ligand gives along a plain line, NH3 typed as a label: SnCl2(NH3)2 is tin(II) however its bonds are drawn)
  const paired = bonds.filter(({ i, j }) => [[i, j], [j, i]].some(([m, l]) => D0_OR_D10.has(atoms[m].z) && !atoms[m].label && atoms[l].label && own[l].length <= MOST_LABEL_BONDS));
  if (paired.length) {
    const d = new Doc();
    d.restoreContents({ atoms: [...atoms], bonds: list(c.bonds), captions: [], arrows: [], shapes: [] });
    for (const { b, i, j } of paired) {
      if (b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic') continue;
      if ([i, j].some((l) => atoms[l].label && own[l].length <= MOST_LABEL_BONDS && labelGivesPair(d, d.atoms.get(atoms[l].id)!, d.bonds.get(b.id)!))) { shared[i] -= b.order; shared[j] -= b.order; }
    }
  }
  const atom = (id: number): Atom | undefined => atoms[at.get(id) ?? -1], bondsAt = (id: number): readonly Bond[] => own[at.get(id) ?? -1] ?? [];
  // (the O of an N-oxide or a phosphine oxide drawn with an arrow, R3N→O, is the O⁻ of R3N⁺–O⁻; so is the S or Se of a phosphine sulfide or selenide)
  const oxide = (l: number): boolean => CHALCOGENS.includes(atoms[l].z) && own[l].length === 2 && own[l].some((x) => x.display === 'dative' && x.a2 === atoms[l].id && bondsAt(x.a1).length <= MOST_DONOR_BONDS && oxideBond(x, atom, bondsAt));
  // (and one drawn out, NMe3, pyridine, THF, CO or an N-heterocyclic carbene)
  for (const { b, i, j } of bonds) {
    if (b.order !== 1 || b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic') continue;
    for (const [m, l] of [[i, j], [j, i]]) if (D0_OR_D10.has(atoms[m].z) && !atoms[m].label && !atoms[l].label && own[l].length <= MOST_DONOR_BONDS && (oxide(l) || fullWithout(atoms, l, own[l].filter((x) => x !== b).map((x) => ({ order: x.order, to: at.get(x.a1) === l ? at.get(x.a2)! : at.get(x.a1)! })), own))) { shared[i]--; shared[j]--; }
  }
  // which atom gives a dative bond, and the bonds a SMILES has no sign for (a hydrogen bond, an ionic one, a partial one)
  const extra = atoms.map((a): string[] => (a.attach || a.attachNum || a.mapNo ? [`${a.attach ?? ''}/${a.attachNum ?? ''}/${a.mapNo ?? ''}`] : []));
  const codes = bonds.map(({ b, i, j }) => {
    // (an N-oxide's arrow is the same bond as its charges)
    if (oxideBond(b, atom, bondsAt)) { charges[i]++; charges[j]--; return ''; }
    const kind = b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic' ? b.display : b.order === PARTIAL ? 'partial' : '';
    if (kind) {
      extra[i].push(kind === 'dative' ? 'gives' : kind);
      extra[j].push(kind);
    }
    return kind || (UP_DOWN[b.display] ?? '');
  });
  // the atoms each pair of brackets is round (a pair round the whole structure with no label, as round an ion, says nothing of it)
  const brackets = list(c.shapes).filter((x) => x.kind === 'bracket');
  let draw = false;
  const units: { inside: number[]; text: string }[] = [];
  if (brackets.length > 100) draw = true;
  else if (brackets.length) {
    const d = new Doc();
    d.restoreContents({ atoms: [], bonds: [], captions: [], arrows: [], shapes: brackets });
    for (const { shapes, poly } of bracketRegions(d)) {
      const inside = atoms.flatMap((a, i) => (inPolygon(a, poly) ? [i] : [])), text = shapes.map((x) => x.repeat ?? '').join('');
      if (!text && inside.length >= atoms.length) continue;
      for (const i of inside) extra[i].push(`in ${inside.length} ${text}`);
      units.push({ inside, text });
    }
  }
  let left = MARK_STEPS;
  /** Marks of the atoms, each with those round it, until a round tells no more atoms apart than the last. */
  const refined = (from: string[]): string[] => {
    let now = from;
    // bounded: each round but the last has more kinds of atom than the one before it, and there are no more than atoms
    for (let n = new Set(now).size; ;) {
      left -= atoms.length;
      if (left < 0) { draw = true; return now; }
      const seen = now;
      now = seen.map((m, i) => short(`${m}(${next[i].map((j) => seen[j]).sort().join(',')})`));
      const kinds = new Set(now).size;
      if (kinds <= n) return now;
      n = kinds;
    }
  };
  // the wedges and bold or hashed bonds the SMILES leaves out: those at an atom with a double bond (an allene's or a hindered
  // biaryl's), and any where more are drawn than it has stereocenters
  const starred = smiles.includes('*');
  const doubled = new Set(bonds.flatMap(({ b, i, j }) => (b.order === 2 || b.order === 1.5 ? [i, j] : [])));
  const centers = atoms.flatMap((a, i) => (next[i].length > ((isMetalAtom(a) && !tetrahedron(a.z, charges[i], next[i].length, shared[i])) || (next[i].length === 4 && lonePair(a.z, charges[i], orders[i])) ? 3 : 4) ? [i] : []));
  const ordered = centers.length <= MAX_CENTERS && centers.every((i) => next[i].length <= MAX_LIGANDS && !ringThrough(i, next)) ? new Set(centers) : null;
  if (!ordered) draw = true;
  const kindOf = (i: number) => `${atoms[i].label ?? ''}/${atoms[i].z}/${charges[i]}/${atoms[i].isotope || 0}/${extra[i].join()}`;
  /** An atom that two like atoms at the ends of its bonds keep from being a stereocenter, as in CH2 or N(CH3)4. */
  const plain = (i: number) => {
    const ends = next[i].filter((j) => next[j].length === 1).map(kindOf);
    return !doubled.has(i) && new Set(ends).size < ends.length;
  };
  /** Could it be a stereocenter: three or more bonds, none of them double (a sulfoxide's sulfur and the like may have one). */
  const central = (i: number) => next[i].length > 2 && !plain(i) && (!doubled.has(i) || [15, 16].includes(atoms[i].z));
  let branches: string[] | null = null;
  /**
   * Can a SMILES give it an @: carbon or silicon with four bonds, one of three drawn ones left to a hydrogen that isn't drawn (a flat boron or
   * carbocation has none, CH(OH) with one drawn has two); an ammonium's nitrogen, but no amine's, which turns inside out; phosphorus and sulfur with a lone pair or four bonds?
   */
  const tetrahedral = (i: number) => {
    const { z, radical, group } = atoms[i], drawn = next[i].length;
    if (radical || group || drawn > 4) return false;
    // (three bonds and a lone pair: a phosphine, a sulfonium or a sulfoxide, not a flat phosphenium or sulfur trioxide)
    if (z === 15) return drawn === 4 || (!charges[i] && orders[i] === 3);
    if (z === 16) return drawn === 4 || orders[i] + charges[i] === 4;
    if (z === 7) return charges[i] === 1 && drawn === 4;
    return (z === 6 || z === 14) && !charges[i] && orders[i] === drawn && (drawn === 4 || !next[i].some((j) => atoms[j].z === 1));
  };
  /** Is it a stereocenter by what is round it, each branch unlike the others (a cyclohexyl group's first carbon has two alike)? */
  const unlike = (i: number) => {
    if (!central(i) || !tetrahedral(i)) return false;
    branches ??= refined(atoms.map((_, k) => `${kindOf(k)}/${Math.floor(orders[k])}`));
    return new Set(next[i].map((j) => branches![j])).size === next[i].length;
  };
  const asCenters = new Set<number>(), shown = new Set<string>(), hidden = new Set<number>(atoms.flatMap((a, i) => (a.hDot ? [i] : [])));
  bonds.forEach(({ i, j }, n) => {
    const code = codes[n];
    if (!BEHIND[code]) return;
    if (ordered?.has(i) || ordered?.has(j)) {
      // (a stereocenter on a metal may have only this bond to show it: the SMILES has an @ for it that no other bond explains)
      for (const x of [i, j]) if (!ordered.has(x) && central(x)) hidden.add(x);
      return;
    }
    if ((plain(i) && next[j].length === 1) || (plain(j) && next[i].length === 1)) return;
    if ((code === 'u' || code === 'd') && unlike(i)) asCenters.add(i);
    const wedge = code === 'u' || code === 'd', sulfur = [15, 16].includes(atoms[i].z);
    if (wedge ? doubled.has(i) && !sulfur : starred) draw = true;
    // (nor is it a stereocenter's, but a biaryl's or an allene's, where the end it is narrow at isn't one, whatever other
    // stereocenters the SMILES has; one as wide all along may be either's)
    if ((doubled.has(i) || doubled.has(j)) && !(wedge && unlike(i))) draw = true;
    if (central(i)) hidden.delete(i);
    if (!wedge && central(j)) hidden.delete(j);
    shown.add(wedge ? `${i}` : `${i}-${j}`);
  });
  const signs = smiles.match(/@+/g)?.length ?? 0;
  if (!starred && shown.size + hidden.size > signs) draw = true;
  // (more of them than the SMILES has an @ for, those of a shortened label's own atoms apart: a SMILES may see two branches as one
  // that are drawn unlike, such as two nitro groups)
  const labels = atoms.reduce((n, a) => n + (a.group?.match(/@+/g)?.length ?? 0), 0);
  if (asCenters.size > Math.max(0, signs - labels)) draw = true;

  // (round a metal or another atom of more bonds than a SMILES orders, ligands that differ in an isotope, a charge or a bond order only count too)
  const detailed = starred || draw || centers.length > 0 || atoms.some((a, i) => SQUARE_PLANAR.has(a.z) && next[i].length === 3) || extra.some((x) => x.length > 0);
  let marks = atoms.map((a, i) => `${a.label ?? ''}/${a.z}${detailed ? `/${Math.floor(orders[i])}/${charges[i]}/${a.isotope || 0}/${a.radical ?? ''}/${a.enhStereo?.type ?? ''}/${a.multi ? (a.variable ? 'any' : 'all') : ''}/${extra[i].sort().join()}` : ''}`);
  const spread = () => { marks = refined(marks); };
  // a T-shaped palladium, platinum, rhodium, iridium or gold: three ligands, two of them opposite each other and the third at right angles (as trans- and cis-[PdArX(PR3)])
  const tees = atoms.flatMap((a, i): [number, number[]][] => {
    if (!SQUARE_PLANAR.has(a.z) || next[i].length !== 3) return [];
    const turn = next[i].map((j) => Math.atan2(atoms[j].y - a.y, atoms[j].x - a.x));
    const angle = (p: number, q: number) => { const d = (Math.abs(turn[p] - turn[q]) * 180) / Math.PI; return d > 180 ? 360 - d : d; };
    const lone = [0, 1, 2].find((k) => { const [p, q] = [0, 1, 2].filter((x) => x !== k); return angle(p, q) >= 165 && [p, q].every((x) => Math.abs(angle(k, x) - 90) <= 20); });
    return lone === undefined ? [] : [[i, next[i].filter((_, k) => k !== lone)]];
  });
  // (only a structure with something the SMILES may leave out needs telling apart)
  if (detailed || tees.length || centers.length || units.length || atoms.some((a) => a.label || a.multi)) spread();
  /** What the drawing says of each atom, told by its neighbors' marks, so the same however it is turned or sized; '?' where the drawing doesn't say. */
  const more = atoms.map((): string[] => []);
  const order = (x: number, y: number) => (marks[x] < marks[y] ? -1 : marks[x] > marks[y] ? 1 : 0);
  // a metal's ligands (and five or more round any atom) in the order they are round it, from whichever is first and from either side
  // of the page: cisplatin and transplatin are the cis and trans isomers of a square planar complex (IUPAC Red Book 2005, IR-9.3.3.3)
  for (const i of ordered ?? []) {
    const round = bonds.flatMap(({ i: p, j: q }, n) => (p === i || q === i ? [{ j: p === i ? q : p, code: codes[n], far: p !== i }] : []))
      .map((l) => ({ ...l, turn: Math.atan2(atoms[l.j].y - atoms[i].y, atoms[l.j].x - atoms[i].x) })).sort((x, y) => x.turn - y.turn);
    // (which end a bond was drawn from says something only of a narrow wedge or a dative bond)
    const from = (l: { code: string; far: boolean }) => (l.far && ['u', 'd', 'dative'].includes(l.code) ? '<' : '');
    const front = round.map((l) => `${marks[l.j]}${l.code}${from(l)}`), back = round.map((l) => `${marks[l.j]}${behind(l.code)}${from(l)}`).reverse();
    more[i].push([front, back].flatMap((l) => l.map((_, n) => [...l.slice(n), ...l.slice(0, n)].join())).sort()[0]);
  }
  for (const [i, l] of tees) more[i].push(`T ${l.map((j) => marks[j]).sort().join()}`);
  // the atoms in the same brackets, and those a bond to several goes to, by their marks: which they are, not only how many
  for (const { inside, text } of units) { const all = short(`${text} ${inside.map((i) => marks[i]).sort().join()}`); for (const i of inside) more[i].push(`with ${all}`); }
  const alike = new Map<string, number>();
  for (const m of marks) alike.set(m, (alike.get(m) ?? 0) + 1);
  atoms.forEach((a, i) => {
    const to = [...new Set(Array.isArray(a.multi) ? a.multi.flatMap((id) => at.get(id) ?? []) : [])];
    if (!to.length) return;
    more[i].push(`to ${short(to.map((j) => marks[j]).sort().join())}`);
    // (a group on either of some places of a ring whose other places are like them, 1 and 2 or 1 and 4 of one: which they are only the drawing tells)
    if (a.variable) for (const m of new Set(to.map((j) => marks[j]))) if (alike.get(m) !== to.filter((j) => marks[j] === m).length) draw = true;
  });
  if (starred) {
    const way = (i: number, j: number) => { const x = atoms[j].x - atoms[i].x, y = atoms[j].y - atoms[i].y, l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const sign = (v: number) => (Math.abs(v) < 0.05 ? '?' : v > 0 ? '+' : '-');
    const doubles = bonds.filter(({ b, i, j }) => b.order === 2 && next[i].length > 1 && next[j].length > 1);
    const ringed = inSmallRings(doubles.map(({ i, j }) => [i, j] as const), next);
    doubles.forEach(({ i, j }, n) => {
      if (ringed[n]) return;
      // (the first by its mark of the others on each end; two alike there have no sides to tell)
      const [p, q] = [[i, j], [j, i]].map(([from, to]) => { const l = next[from].filter((x) => x !== to).sort(order); return l.length > 1 && marks[l[0]] === marks[l[1]] ? undefined : l[0]; });
      if (p === undefined || q === undefined) return;
      const [x, y] = way(i, j), [px, py] = way(i, p), [qx, qy] = way(j, q), a = sign(x * py - y * px), b = sign(x * qy - y * qx);
      const side = a === '?' || b === '?' ? '?' : a === b ? 'cis' : 'trans';
      more[i].push(side);
      more[j].push(side);
    });
    const up = atoms.map((): Map<number, number> => new Map());
    bonds.forEach(({ b, i, j }, n) => {
      // (a metal's own wedges are told with its ligands' order, but one that is narrow at a carbon on it shows that carbon's configuration)
      if (ordered?.has(i) || (ordered?.has(j) && !['u', 'd'].includes(codes[n]))) return;
      if (codes[n] === 'u' || codes[n] === 'd') up[i].set(j, codes[n] === 'u' ? 1 : -1);
      else if (b.display === 'wavy' || b.display === 'wavyWedge') { more[i].push('wavy'); more[j].push('wavy'); }
    });
    up.forEach((z, i) => {
      if (!z.size) return;
      const l = [...next[i]].sort(order);
      if (l.length < 3 || l.length > 4 || l.some((x, n) => n && marks[x] === marks[l[n - 1]])) { more[i].push('?'); return; }
      const v = l.map((j) => [...way(i, j), z.get(j) ?? 0]);
      const [p, q, r] = v[3] ? v.slice(0, 3).map((x) => x.map((c, n) => c - v[3][n])) : v;
      more[i].push(sign(p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])));
    });
    // (and/or groups by the atoms in each: their numbers are only names)
    const groups = new Map<string, number[]>();
    atoms.forEach((a, i) => { if (a.enhStereo && a.enhStereo.type !== 'abs') { const k = `${a.enhStereo.type}${a.enhStereo.group ?? 1}`; const l = groups.get(k); if (l) l.push(i); else groups.set(k, [i]); } });
    for (const [k, l] of groups) { const all = short(l.map((i) => marks[i]).sort().join()); for (const i of l) more[i].push(`${k.slice(0, 2)}${l.length} ${all}`); }
    if (more.some((x) => x.includes('?')) || atoms.some((a) => a.multi || a.variable || a.ringOf)) draw = true;
  }
  if (more.some((x) => x.length)) {
    marks = marks.map((m, i) => short(`${m} ${more[i].sort().join()}`));
    spread();
  }
  const captions = list(c.captions).map((x) => JSON.stringify(list(x.runs).map((r) => r.text).join(''))).sort();
  return {
    marks: `${[...marks].sort().join(' ')}|${captions.join(' ')}`,
    drawing: !draw ? null : {
      atoms: atoms.map((a, i) => ({ x: a.x, y: a.y, mark: marks[i], to: a.multi || a.ringOf ? list([a.multi, a.ringOf]).flat().map((id) => at.get(id as number) ?? -1) : null })),
      bonds: bonds.map(({ i, j }, n) => ({ i, j, code: codes[n] })),
    },
  };
}

const middle = (d: Drawing) => {
  const n = d.atoms.length, x = d.atoms.reduce((t, a) => t + a.x, 0) / n, y = d.atoms.reduce((t, a) => t + a.y, 0) / n;
  return { x, y, size: Math.sqrt(d.atoms.reduce((t, a) => t + (a.x - x) ** 2 + (a.y - y) ** 2, 0) / n) };
};

/**
 * Whether two drawings are one, moved, turned, sized or turned over (seen from behind, where a wedge is a hashed wedge):
 * the molecule is then the same whatever its drawing says that isn't known here.
 */
function sameDrawing(a: Drawing, b: Drawing): boolean {
  const n = a.atoms.length;
  if (n !== b.atoms.length || a.bonds.length !== b.bonds.length) return false;
  if (!n) return true;
  // the places of each from its middle, at one size
  const [p, q] = [a, b].map((d) => { const m = middle(d); return { at: d.atoms.map((o) => [(o.x - m.x) / (m.size || 1), (o.y - m.y) / (m.size || 1)]), size: m.size || 1 }; });
  const long = a.bonds.reduce((t, { i, j }) => t + Math.hypot(p.at[i][0] - p.at[j][0], p.at[i][1] - p.at[j][1]), 0) / (a.bonds.length || 1);
  /** How far apart two places may be and still be one: a sixth of a bond. */
  const near = (long || 0.5) / 6;
  if (!Number.isFinite(near) || near <= 0) return false;
  // turned so that one atom of the rarest kind is over each of that kind in the other
  const far = (v: number[]) => Math.hypot(v[0], v[1]), kinds = new Map<string, number[]>();
  a.atoms.forEach((o, i) => { if (far(p.at[i]) > near * 2) { const l = kinds.get(o.mark); if (l) l.push(i); else kinds.set(o.mark, [i]); } });
  const rarest = [...kinds.values()].sort((x, y) => x.length - y.length)[0];
  // (every atom in the middle: one atom, or one on another)
  if (!rarest) return n === 1;
  const first = rarest.reduce((x, y) => (far(p.at[y]) > far(p.at[x]) ? y : x));
  const cell = (x: number, y: number) => `${Math.floor(x / near)},${Math.floor(y / near)}`, cells = new Map<string, number[]>();
  q.at.forEach(([x, y], i) => { const k = cell(x, y), l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); });
  const joined = new Map(b.bonds.map(({ i, j, code }) => [`${i} ${j}`, code]));
  let left = DRAWING_STEPS;
  const over = (to: number, mirror: 1 | -1): boolean => {
    const [x, y] = [p.at[first][0], p.at[first][1] * mirror], turn = Math.atan2(q.at[to][1], q.at[to][0]) - Math.atan2(y, x), cos = Math.cos(turn), sin = Math.sin(turn);
    const onto: number[] = [], taken = new Set<number>();
    for (let i = 0; i < n; i++) {
      const u = p.at[i][0], v = p.at[i][1] * mirror, px = u * cos - v * sin, py = u * sin + v * cos;
      let best = -1, off = near;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of cells.get(cell(px + dx * near, py + dy * near)) ?? []) {
        left--;
        const d = Math.hypot(q.at[j][0] - px, q.at[j][1] - py);
        if (d <= off && !taken.has(j) && b.atoms[j].mark === a.atoms[i].mark) { best = j; off = d; }
      }
      left--;
      if (best < 0 || left < 0) return false;
      taken.add(best);
      onto.push(best);
    }
    const sets = (l: number[] | null) => (l ? [...l].sort((s, t) => s - t).join() : '');
    if (a.atoms.some((o, i) => sets(o.to && o.to.map((j) => onto[j] ?? -1)) !== sets(b.atoms[onto[i]].to))) return false;
    return a.bonds.every(({ i, j, code }) => {
      const want = mirror < 0 ? behind(code) : code, same = joined.get(`${onto[i]} ${onto[j]}`);
      // (a wedge or an arrow runs from its first atom to its second; the rest have no direction)
      return same === want || (!['u', 'd', 'dative'].includes(want) && joined.get(`${onto[j]} ${onto[i]}`) === want);
    });
  };
  return b.atoms.some((o, i) => o.mark === a.atoms[first].mark && Math.abs(far(q.at[i]) - far(p.at[first])) <= near && left > 0 && (over(i, 1) || over(i, -1)));
}

const known = new WeakMap<Contents, Told>();
const told = (c: Contents, smiles: string): Told => {
  let t = known.get(c);
  if (!t) known.set(c, t = toldBy(c, smiles));
  return t;
};

/**
 * Whether two saved structures, both with this SMILES, are the same molecule. A label the SMILES gives as * is told by the
 * bonds and charges near it (R1 on the double bond's end or on the other), and by the sides of double bonds and the wedges it
 * is on. Where the atoms and bonds can't tell (the wedges of an allene, a chelate's metal), two are the same only when they
 * are one drawing, moved, turned, sized or turned over.
 */
export function sameMolecule(a: Contents, b: Contents, smiles: string): boolean {
  if (a === b) return true;
  const x = told(a, smiles), y = told(b, smiles);
  return x.marks === y.marks && (x.drawing && y.drawing ? sameDrawing(x.drawing, y.drawing) : !x.drawing && !y.drawing);
}
