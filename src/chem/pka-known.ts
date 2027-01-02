// The groups and sites the pKa reasons (src/chem/pka-why.ts) are given for. A group is written out
// whole, atom by atom, and looked up in one list; anything that isn't on the list, or is near a site
// and can't be written, is unknown, and then no reason is given at all. So a group one atom away from a
// known one (OCF3 from OCH3, COCl from COCH3) is never taken for it, and every rule reads what a group
// does from the same row.

// -------------------------------------------------------------------------- the structure

export interface Graph {
  z: number[]; hs: number[]; chg: number[];
  nb: { to: number; bo: number }[][];
  arom: Set<number>;
  rings: number[][];
}

export function graphOf(json: string): Graph {
  const j = JSON.parse(json);
  const d = j.defaults ?? {}, m = j.molecules[0];
  const n = m.atoms.length;
  const g: Graph = {
    z: m.atoms.map((a: { z?: number }) => a.z ?? d.atom?.z ?? 6),
    hs: m.atoms.map((a: { impHs?: number }) => a.impHs ?? d.atom?.impHs ?? 0),
    chg: m.atoms.map((a: { chg?: number }) => a.chg ?? d.atom?.chg ?? 0),
    nb: Array.from({ length: n }, () => []), arom: new Set(), rings: [],
  };
  for (const b of m.bonds ?? []) {
    const [p, q] = b.atoms as [number, number], bo = b.bo ?? d.bond?.bo ?? 1;
    // (a hydrogen drawn as an atom counts as one of its neighbor's)
    if (g.z[p] === 1 && g.z[q] !== 1) { g.hs[q]++; continue; }
    if (g.z[q] === 1 && g.z[p] !== 1) { g.hs[p]++; continue; }
    g.nb[p].push({ to: q, bo });
    g.nb[q].push({ to: p, bo });
  }
  const ext = (m.extensions ?? []).find((e: { name: string }) => e.name === 'rdkitRepresentation');
  g.arom = new Set(ext?.aromaticAtoms ?? []);
  g.rings = ext?.atomRings ?? [];
  return g;
}

export const HALOGENS = new Set([9, 17, 35, 53]);
export const SYMBOL: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 9: 'F', 15: 'P', 16: 'S', 17: 'Cl', 34: 'Se', 35: 'Br', 53: 'I' };
export const to = (g: Graph, a: number) => g.nb[a].map((b) => b.to);
export const order = (g: Graph, a: number, b: number) => g.nb[a].find((x) => x.to === b)?.bo ?? 0;
export const sp3Carbon = (g: Graph, a: number) => g.z[a] === 6 && !g.arom.has(a) && g.nb[a].every((b) => b.bo === 1);

// ------------------------------------------------------------------------------ the list

export interface GroupDef {
  /** What it is called, one and several. */
  names: [string, string];
  /** The groups it stands for, as `written` writes them. */
  is: string[];
  /** The electronegative element it withdraws electron density with, where one atom of it says why. */
  pullsBy?: string;
  /** It bears a charge. */
  charged?: true;
  /** It takes a ring's electrons into itself by resonance. */
  acceptor?: true;
  /** What takes the charge in it, for an acceptor. */
  holds?: 'oxygens' | 'nitrogen' | 'carbonyl oxygen';
  /** It gives a lone pair by resonance: `plain` where nothing else on it competes for the pair (so a carbonyl group or a positive charge gets it in full). */
  donor?: 'plain' | 'weak';
}

// In the patterns: R is an alkyl group, with nothing but carbon and hydrogen for two carbons; Ph a phenyl group, with alkyl groups on it at most; A either.
const GROUPS: Record<string, GroupDef> = {
  F: { names: ['fluorine atom', 'fluorine atoms'], is: ['F'], pullsBy: 'fluorine', donor: 'weak' },
  Cl: { names: ['chlorine atom', 'chlorine atoms'], is: ['Cl'], pullsBy: 'chlorine', donor: 'weak' },
  Br: { names: ['bromine atom', 'bromine atoms'], is: ['Br'], pullsBy: 'bromine', donor: 'weak' },
  I: { names: ['iodine atom', 'iodine atoms'], is: ['I'], pullsBy: 'iodine', donor: 'weak' },
  OH: { names: ['OH group', 'OH groups'], is: ['OH'], pullsBy: 'oxygen', donor: 'plain' },
  OR: { names: ['alkoxy group', 'alkoxy groups'], is: ['O(A)'], pullsBy: 'oxygen', donor: 'plain' },
  OCOR: { names: ['acyloxy group', 'acyloxy groups'], is: ['O(CH(=O))', 'O(C(=O)(A))'], pullsBy: 'oxygen', donor: 'weak' },
  OTf: { names: ['triflate group', 'triflate groups'], is: ['O(S(=O)(=O)(CF3))'], pullsBy: 'oxygen' },
  OSO2R: { names: ['sulfonate ester group', 'sulfonate ester groups'], is: ['O(S(=O)(=O)(A))'], pullsBy: 'oxygen' },
  NH2: { names: ['NH₂ group', 'NH₂ groups'], is: ['NH2'], donor: 'plain' },
  NR2: { names: ['amino group', 'amino groups'], is: ['NH(A)', 'N(A)(A)'], donor: 'plain' },
  NHCOR: { names: ['amido group', 'amido groups'], is: ['NH(CH(=O))', 'NH(C(=O)(A))'], donor: 'weak' },
  NHSO2R: { names: ['sulfonamido group', 'sulfonamido groups'], is: ['NH(S(=O)(=O)(A))'], donor: 'weak' },
  NH3: { names: ['NH₃⁺ group', 'NH₃⁺ groups'], is: ['N+H3', 'N+H2(R)', 'N+H(R)(R)'], charged: true },
  NMe3: { names: ['quaternary ammonium group', 'quaternary ammonium groups'], is: ['N+(R)(R)(R)'], charged: true },
  NO2: { names: ['nitro group', 'nitro groups'], is: ['N+(=O)(O-)', 'N(=O)(=O)'], acceptor: true, holds: 'oxygens' },
  SH: { names: ['SH group', 'SH groups'], is: ['SH'], donor: 'plain' },
  SR: { names: ['sulfide group', 'sulfide groups'], is: ['S(A)'], donor: 'plain' },
  SOR: { names: ['sulfinyl group', 'sulfinyl groups'], is: ['S(=O)(A)', 'S+(O-)(A)'] },
  SO2R: { names: ['sulfonyl group', 'sulfonyl groups'], is: ['S(=O)(=O)(A)'], acceptor: true, holds: 'oxygens' },
  SO2NR2: { names: ['sulfonamide group', 'sulfonamide groups'], is: ['S(=O)(=O)(NH2)', 'S(=O)(=O)(NH(A))', 'S(=O)(=O)(N(A)(A))'], acceptor: true, holds: 'oxygens' },
  P: { names: ['phosphonium group', 'phosphonium groups'], is: ['P+(A)(A)(A)'], charged: true },
  CN: { names: ['cyano group', 'cyano groups'], is: ['C(#N)'], acceptor: true, holds: 'nitrogen' },
  CHO: { names: ['aldehyde group', 'aldehyde groups'], is: ['CH(=O)'], acceptor: true, holds: 'carbonyl oxygen' },
  COR: { names: ['ketone carbonyl group', 'ketone carbonyl groups'], is: ['C(=O)(A)'], acceptor: true, holds: 'carbonyl oxygen' },
  CO2H: { names: ['COOH group', 'COOH groups'], is: ['C(=O)(OH)'], acceptor: true, holds: 'carbonyl oxygen' },
  CO2R: { names: ['ester group', 'ester groups'], is: ['C(=O)(O(A))'], acceptor: true, holds: 'carbonyl oxygen' },
  CONR2: { names: ['amide group', 'amide groups'], is: ['C(=O)(NH2)', 'C(=O)(NH(A))', 'C(=O)(N(A)(A))'], acceptor: true, holds: 'carbonyl oxygen' },
  'O-': { names: ['CO₂⁻ group', 'CO₂⁻ groups'], is: ['C(=O)(O-)'], charged: true },
  alkynyl: { names: ['alkynyl group', 'alkynyl groups'], is: ['C(#CH)', 'C(#C(A))'] },
  vinyl: { names: ['C=C', 'C=C bonds'], is: ['CH(=CH2)', 'CH(=CH(A))', 'CH(=C(A)(A))', 'C(=CH2)(A)', 'C(=CH(A))(A)', 'C(=C(A)(A))(A)'] },
  aryl: { names: ['phenyl ring', 'phenyl rings'], is: ['Ph'] },
  Me: { names: ['methyl group', 'methyl groups'], is: ['Me'] },
  alkyl: { names: ['alkyl group', 'alkyl groups'], is: ['R'] },
  CF3: { names: ['CF₃ group', 'CF₃ groups'], is: ['CF3'] },
  CCl3: { names: ['CCl₃ group', 'CCl₃ groups'], is: ['CCl3'] },
  CHF2: { names: ['CHF₂ group', 'CHF₂ groups'], is: ['CHF2'] },
  CH2F: { names: ['CH₂F group', 'CH₂F groups'], is: ['CH2F'] },
  CH2Cl: { names: ['CH₂Cl group', 'CH₂Cl groups'], is: ['CH2Cl'] },
  CH2Br: { names: ['CH₂Br group', 'CH₂Br groups'], is: ['CH2Br'] },
  CH2I: { names: ['CH₂I group', 'CH₂I groups'], is: ['CH2I'] },
  // (a nitrogen in the ring itself: counted from the ring, never written as a group)
  aza: { names: ['other ring nitrogen', 'other ring nitrogens'], is: [], pullsBy: 'nitrogen' },
};
export const groupDef = (key: string): GroupDef | undefined => GROUPS[key];

const KEY_OF = new Map<string, string>();
for (const [key, def] of Object.entries(GROUPS)) for (const p of def.is) {
  // (each A is R or Ph on its own; the parts of a group are written in alphabetical order, so Ph comes first)
  const fill = (s: string): string[] => (/\bA\b/.test(s) ? ['Ph', 'R'].flatMap((x) => fill(s.replace(/\bA\b/, x))) : [s]);
  for (const s of fill(p)) KEY_OF.set(s, key);
}

// ------------------------------------------------------------------------- writing a group

/** Nothing but carbon and hydrogen on the saturated carbon `x` and on the carbons next to it, `from` and the site's own atoms (`home`) aside. */
function plainAlkyl(g: Graph, x: number, from: number, home: ReadonlySet<number>): boolean {
  const ok = (c: number, but: number) => !g.chg[c] && to(g, c).every((y) => y === but || y === from || home.has(y) || (g.z[y] === 6 && !g.chg[y]));
  return sp3Carbon(g, x) && ok(x, from) && to(g, x).every((y) => y === from || home.has(y) || (sp3Carbon(g, y) && ok(y, x)) || plainPhenyl(g, y, x, home));
}
/** A benzene ring at `x` with hydrogen or alkyl groups on it. */
function plainPhenyl(g: Graph, x: number, from: number, home: ReadonlySet<number>): boolean {
  const ring = benzene(g, x);
  if (!ring) return false;
  const alkyl = (y: number) => sp3Carbon(g, y) && to(g, y).every((w) => home.has(w) || (g.z[w] === 6 && !g.chg[w]));
  // (phthalimide: the ring leads back to the site by its other C=O)
  const back = (y: number, c: number) => g.z[y] === 6 && !g.chg[y] && to(g, y).some((w) => home.has(w)) && to(g, y).every((w) => w === c || home.has(w) || (order(g, y, w) === 2 && g.z[w] === 8));
  return ring.every((c) => to(g, c).every((y) => ring.includes(y) || home.has(y) || (c === x && y === from) || alkyl(y) || back(y, c)));
}
function benzene(g: Graph, x: number): number[] | undefined {
  const of = g.rings.filter((r) => r.includes(x) && r.every((c) => g.arom.has(c)));
  return of.length === 1 && of[0].length === 6 && of[0].every((c) => g.z[c] === 6 && !g.chg[c]) ? of[0] : undefined;
}

/** The whole group at `x`, bonded to `from`, as one string: 'O(R)', 'C(=O)(NH2)'. With a '?' in it where some part has no name here. */
function written(g: Graph, x: number, from: number, home: ReadonlySet<number>, deep = 0): string {
  const rest = g.nb[x].filter((b) => b.to !== from), el = SYMBOL[g.z[x]];
  if (!el || deep > 4 || home.has(x)) return '?';
  const h = g.hs[x] ? `H${g.hs[x] > 1 ? g.hs[x] : ''}` : '';
  if (g.arom.has(x)) return plainPhenyl(g, x, from, home) ? 'Ph' : '?';
  if (sp3Carbon(g, x)) {
    const on = rest.map((b) => g.z[b.to]);
    if (on.length && on.every((z) => z === on[0]) && HALOGENS.has(on[0]) && g.hs[x] + on.length === 3) return `C${h}${SYMBOL[on[0]]}${on.length > 1 ? on.length : ''}`;
    return !plainAlkyl(g, x, from, home) ? '?' : !deep && g.hs[x] === 3 ? 'Me' : 'R';
  }
  const q = g.chg[x] === 1 ? '+' : g.chg[x] === -1 ? '-' : g.chg[x] ? '?' : '';
  return `${el}${q}${h}${rest.map((b) => `(${b.bo === 3 ? '#' : b.bo === 2 ? '=' : ''}${written(g, b.to, x, home, deep + 1)})`).sort().join('')}`;
}

/** The atoms of a group that are marked on the drawing: all but the alkyl and aryl parts that only hang on it. */
function atomsOf(g: Graph, x: number, from: number, key: string): number[] {
  const rest = to(g, x).filter((b) => b !== from), oxo = rest.filter((b) => g.z[b] === 8 && g.nb[b].length === 1);
  if (key === 'aryl') return [x, ...benzene(g, x)!.filter((b) => b !== x)];
  if (key === 'CN' || key === 'alkynyl' || key === 'vinyl') return [x, g.nb[x].find((b) => b.bo > 1)!.to];
  if (g.z[x] === 6 && !sp3Carbon(g, x)) return key === 'O-' ? [x, ...oxo.sort((p, q) => g.chg[p] - g.chg[q])] : [x, ...oxo.sort((p, q) => order(g, x, q) - order(g, x, p))];
  if (g.z[x] === 6) return [x, ...rest.filter((b) => HALOGENS.has(g.z[b]))];
  return [x, ...(g.z[x] === 7 || g.z[x] === 16 ? oxo : [])];
}

const NONE: ReadonlySet<number> = new Set();

/** The group at `x`, bonded to `from`, where it is on the list. `home`: the site's own atoms, which a ring may lead back to. */
export function knownGroup(g: Graph, x: number, from: number, home: ReadonlySet<number> = NONE): { key: string; def: GroupDef; atoms: number[] } | null {
  if (order(g, x, from) !== 1) return null;
  const key = KEY_OF.get(written(g, x, from, home));
  return key ? { key, def: GROUPS[key], atoms: atomsOf(g, x, from, key) } : null;
}

/** Whether the group at `x` is an alkyl group: carbon and hydrogen only. Every rule that calls something one asks here. */
export const isAlkyl = (g: Graph, x: number, from: number, home: ReadonlySet<number> = NONE) => ['Me', 'alkyl'].includes(knownGroup(g, x, from, home)?.key ?? '');

/** Whether the O, N or S at `x` gives its lone pair to what `from` is part of, with nothing else on it that competes for it. */
export const givesPair = (g: Graph, x: number, from: number, home: ReadonlySet<number> = NONE) => knownGroup(g, x, from, home)?.def.donor === 'plain' && !HALOGENS.has(g.z[x]);

// --------------------------------------------------------------- is all near a site known?

/** The aromatic rings fused to each other that hold any of `start`. */
export function aromaticSystem(g: Graph, start: readonly number[]): Set<number> {
  const out = new Set<number>(), rings = g.rings.filter((r) => r.every((x) => g.arom.has(x)));
  for (let grown = true, first = true; grown; first = false) {
    grown = false;
    for (const r of rings) if (r.some((x) => !out.has(x)) && (first ? r.some((x) => start.includes(x)) : r.filter((x) => out.has(x)).length > 1)) { r.forEach((x) => out.add(x)); grown = true; }
  }
  return out;
}

/**
 * The atoms near a site that nothing here is known of: none where every atom that can matter is part of
 * the site, of a ring system or of a group on the list. `ring`: the six-membered ring whose groups are
 * counted from the site. `other`: the site it is compared with, for two different kinds of site in one
 * molecule. Only what each site itself is made of is told then, so what hangs on by saturated carbons doesn't count.
 */
export function unknownNear(g: Graph, a: number, kind: 'acid' | 'base', own: ReadonlySet<number>, ring: readonly number[] | null, other: number | null): number[] {
  const bad: number[] = [], z = g.z[a], acyl = own.size > 1, coreOnly = other !== null, home = coreOnly ? new Set([...own, other]) : own;
  if (g.chg[a] || (kind === 'acid' && !g.hs[a])) return [a];
  // (the ring of a cyclopentadiene, an indene or a fluorene is the site's own)
  const cyclic = z === 6 && sp3Carbon(g, a) ? g.rings.filter((r) => r.includes(a) && r.length < 8 && r.every((x) => x === a || (g.z[x] === 6 && g.nb[x].some((b) => b.bo === 2 && g.z[b.to] === 6)))).flat() : [];
  const sys = new Set([...cyclic, ...aromaticSystem(g, [...(ring ?? [a]), ...cyclic])]);
  // ---- the ring system, one or two rings, and all that is on it
  if (sys.size > (cyclic.length ? 13 : 10)) bad.push(a);
  for (const c of sys) {
    // (a positive ring nitrogen is known beside the C–H of a thiazolium or an imidazolium only)
    if (g.chg[c] && !(g.z[c] === 7 && g.chg[c] === 1 && z === 6 && sys.has(a) && to(g, a).includes(c))) bad.push(c);
    for (const x of to(g, c)) {
      if (sys.has(x) || own.has(x)) continue;
      if (coreOnly && sp3Carbon(g, x)) continue;
      // (only on the site's own six-membered ring is it known what ortho, meta and para do)
      if (ring?.includes(c) && !cyclic.length ? !knownGroup(g, x, c, home) : !isAlkyl(g, x, c, home)) bad.push(x);
    }
  }
  // (2- and 4-hydroxypyridine are mostly the N–H form, another compound)
  if (ring) {
    const at = (c: number, d: number) => ring[(ring.indexOf(c) + d) % 6], keto = (n: number) => [1, 3, 5].some((d) => to(g, at(n, d)).some((x) => !ring.includes(x) && (g.z[x] === 8 || g.z[x] === 16) && g.hs[x] > 0 && order(g, x, at(n, d)) === 1));
    for (const n of ring) if (g.z[n] === 7 && (n === a || to(g, a).some((c) => ring.includes(c))) && keto(n)) bad.push(n);
  }
  // ---- what is bonded to the site itself, and out along saturated carbons
  const chain = (x: number, from: number, place: number) => {
    if (sys.has(x)) return;
    const grp = knownGroup(g, x, from, home);
    if (place === 0) {
      if (acyl && g.z[x] !== 6) { bad.push(x); return; }
      // (an O or N bonded to another heteroatom is its own kind of acid or base: known are sulfonic acids and sulfonamides, hydroxamic acids and oximes)
      if (!acyl && z !== 6 && g.z[x] !== 6) {
        const oxime = z === 8 && g.z[x] === 7 && /^N\(=C(H2|H\((R|Ph)\)|\((R|Ph)\)\((R|Ph)\))\)$/.test(written(g, x, from, home));
        if (!oxime && !(kind === 'acid' && (['SO2R'].includes(grp?.key ?? '') || (z === 8 && grp?.key === 'NHCOR')))) bad.push(x);
        return;
      }
      if (order(g, x, from) > 1) { multiple(x, from); return; }
    }
    if (grp && !sp3Carbon(g, x)) return;
    if (sp3Carbon(g, x)) {
      if (g.chg[x]) bad.push(x);
      else if (!coreOnly && place < 3) for (const y of to(g, x)) if (y !== from && !own.has(y)) chain(y, x, place + 1);
      return;
    }
    // (three carbons away and farther only a charge still tells)
    if (place >= 3 && !reachesCharge(g, x, from)) return;
    // (a benzene ring out on a chain passes little on from what is on it)
    const far = place > 0 ? benzene(g, x) : undefined;
    if (far && far.every((c) => to(g, c).every((y) => far.includes(y) || y === from || sp3Carbon(g, y) || (knownGroup(g, y, c, home) && !reachesCharge(g, y, c))))) return;
    bad.push(x);
  };
  // the other end of the site's own C=N, C=C or C≡C: hydrogen, alkyl or phenyl on it, or the N, O or S of an amidine or a guanidine
  const multiple = (x: number, from: number) => {
    if (g.chg[x] || ![6, 7].includes(g.z[x]) || (g.z[x] === 7 && g.nb[x].length > 1)) { bad.push(x); return; }
    for (const y of to(g, x)) if (y !== from && !(coreOnly && sp3Carbon(g, y)) && !['Me', 'alkyl', 'aryl'].includes(knownGroup(g, y, x, home)?.key ?? '') && !(z === 7 && givesPair(g, y, x, home))) bad.push(y);
  };
  for (const o of own) for (const x of to(g, o)) if (!own.has(x)) chain(x, o, 0);
  return bad;
}

/** Whether the group at `x` has a charged atom within three bonds, a nitro group or N-oxide aside. */
function reachesCharge(g: Graph, x: number, from: number): boolean {
  const seen = new Set([from, x]);
  let edge = [x];
  for (let i = 0; i < 4 && edge.length; i++) {
    if (edge.some((a) => g.chg[a] && !to(g, a).some((b) => g.chg[b] === -g.chg[a]))) return true;
    edge = edge.flatMap((a) => to(g, a)).filter((b) => !seen.has(b) && (seen.add(b), true));
  }
  return false;
}
