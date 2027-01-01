// Which atom of a step's products each atom of its starting materials becomes, by the bonds: the pairing of Map Atoms, which Animate
// Reaction takes where it makes and breaks fewer bonds than its own.

import type { Doc } from '../model';
import { kindIn, rootedKey, samePairing, type AtomKind } from './kind';
import { MScene, orderOf, sameOrder } from './scene';
import { acetal, acylTransfer, isomersApart } from './condense';
import { matchBonds, type NodeMap } from './match';
import { inRing } from '../chem/engine-guard';
import { stereoAnchor, stereoSense } from '../chem/stereo';

/**
 * The pairing of a step by its bonds, from one (`hint`) that breaks ties and the pairs chosen by hand. An ester or amide made from an
 * acid and an alcohol or amine, or an acetal, is paired by how it is made: the bonds kept are as many whichever C–O bond breaks. How the step
 * was made, and which isomer is which, are worked out only for structures of a size the search can take: on a polymer (`large`) the
 * rules walk every fragment again for every leaving group.
 */
export function pairByBonds(doc: Doc, A: MScene, B: MScene, hint: NodeMap, pairs: readonly [string, string][] = []): { nmap: NodeMap; large: boolean } {
  const large = A.nodes.size * B.nodes.size > MADE_LIMIT || Math.max(A.nodes.size, B.nodes.size) > MADE_SIDE;
  const known = pairs.length || large ? null : acylTransfer(A, B, new Map()) ?? acetal(A, B, new Map());
  const mapped = leastChanged(doc, A, B, hint, new Map(pairs), !!known);
  const own = large ? mapped : isomersApart(A, B, mapped, new Set(pairs.map(([a]) => a)));
  const nmap = known ? byHowMade(doc, A, B, own, chemMap(doc, A, B, hint, everyAcyl(A, B, known))) : own;
  return { nmap: large ? nmap : atTheAcyl(doc, A, B, nmap, new Set(pairs.map(([a]) => a))), large };
}

/**
 * `chemMap`'s pairing, or one that changes less found with one bond taken as broken, or as made, from the start. A
 * structure is laid on whole, as much of it as fits in one piece, so where a C–C bond in its middle breaks (the Cope
 * rearrangement) the largest piece that fits can be the wrong one.
 *
 * Tried where the pairing breaks a C–C bond and another bond: most substitutions, couplings and acyl transfers are right
 * already. Another pairing is taken when it makes and breaks fewer bonds, or as many with fewer C–C bonds among them, and
 * never more C–C bonds (with them a fat's transesterification would make glycerol of three methanols). It has to change
 * less when the atoms with more or fewer hydrogens than before are counted too: by the bonds alone a ring-closing
 * metathesis would break one C–C single bond rather than the two C=C bonds.
 *
 * Also where two bonds or more break and two or more are made, or one and a carbon's hydrogens change, none of them C–C (`swapped`): the oxygen of methanol can be taken
 * for that of the epoxide it opens. There, and for an isomer, a pairing that changes as much counting the hydrogens is taken too if
 * it changes fewer bonds, or for an isomer fewer C–C bonds, or the hydrogens of fewer carbons. Not where the step makes an ester, acid, amide or acetal (`known`):
 * an ester's C–O bonds on either side of its oxygen cost the same, and acylTransfer says which one breaks;
 * nor by breaking a P–O or S–O bond, for the same reason.
 *
 * Two kinds of step are told by what they are, and may change more C–C bonds: one molecule made into its isomer (the oxy-Cope
 * rearrangement, where moving the OH changes no C–C bond but more hydrogens), and a metathesis, which breaks and makes whole
 * C=C bonds and leaves every atom its hydrogens (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., the chapters on
 * sigmatropic reactions and on organometallic chemistry).
 */
function leastChanged(doc: Doc, A: MScene, B: MScene, hint: NodeMap, forced: NodeMap, known: boolean): NodeMap {
  const own = chemMap(doc, A, B, hint, forced);
  const bonded = (sc: MScene) => new Map([...sc.nodes.keys()].map((k) => [k, Math.round((sc.nbr.get(k) ?? []).reduce((n, v) => n + orderOf(sc, k, v), 0))]));
  const bondedA = bonded(A), bondedB = bonded(B), held = (a: string, b: string) => bondedA.get(a) === bondedB.get(b);
  const carbons = (b: { b: string; e: string }) => [b.b, b.e].every((k) => doc.atoms.get(Number(k))?.z === 6);
  /** What a pairing changes: the keys of the bonds it breaks and makes, how many bonds and atoms, how many C–C bonds, and that with the atoms whose hydrogens change. */
  const changes = (m: NodeMap) => {
    const kept = matchBonds(A, B, m), stay = new Set(kept.values()), ends = new Set(m.values());
    const broken = [...A.bonds].filter(([k]) => !kept.has(k)), made = [...B.bonds].filter(([k]) => !stay.has(k));
    const bonds = broken.length + made.length + A.nodes.size - m.size;
    return {
      m, bonds, broken: broken.map(([k]) => k), made: made.map(([k]) => k),
      cc: [...broken, ...made].filter(([, b]) => carbons(b)).length,
      all: bonds + [...m].filter(([a, b]) => !held(a, b)).length,
      // (the carbons among them: an acid's or alcohol's hydrogen moves far more easily than one on carbon)
      ch: [...m].filter(([a, b]) => !held(a, b) && doc.atoms.get(Number(a))?.z === 6).length,
      // (of a part left out as a whole nothing is known)
      several: broken.filter(([, b]) => m.has(b.b) || m.has(b.e)).length > 1 && broken.some(([, b]) => carbons(b) && (m.has(b.b) || m.has(b.e)))
        && (made.filter(([, b]) => ends.has(b.b) || ends.has(b.e)).length > 1 || (m.size < A.nodes.size && m.size < B.nodes.size)),
    };
  };
  const first = changes(own);
  const isomers = A.nodes.size === B.nodes.size && components(A).length === 1 && components(B).length === 1;
  const rearranged = isomers && first.broken.length > 0 && first.made.length > 0 && first.all > first.bonds;
  // (the C=C bonds of a side, and whether all a pairing changes are some of them)
  const double = (sc: MScene, k: string) => { const b = sc.bonds.get(k)!; return carbons(b) && b.order === 2 && b.kekule === undefined; };
  const doubles = [...A.bonds.keys()].filter((k) => double(A, k));
  const exchanged = (c: ReturnType<typeof changes>) => c.broken.length > 1 && c.made.length > 0 && c.all === c.bonds && c.broken.every((k) => double(A, k)) && c.made.every((k) => double(B, k));
  const metathesis = !isomers && doubles.length > 1 && !exchanged(first) && first.broken.some((k) => carbons(A.bonds.get(k)!)) && first.made.some((k) => carbons(B.bonds.get(k)!));
  const swapped = !known && first.cc === 0 && first.broken.length > 0 && first.made.length > 0 && (first.ch > 0 || (first.broken.length > 1 && first.made.length > 1));
  if (!first.several && !rearranged && !metathesis && !swapped) return own;
  const without = (sc: MScene, ...keys: string[]) => {
    const cut = new MScene(sc.style);
    cut.nodes = sc.nodes;
    cut.bonds = new Map([...sc.bonds].filter(([k]) => !keys.includes(k)));
    return cut;
  };
  /** The bonds within two of a change, the nearest first: a phenyl ring laid on its like far from any needs no second look. */
  const near = (sc: MScene, changed: string[]): string[] => {
    const reached = new Set(changed.flatMap((k) => [sc.bonds.get(k)!.b, sc.bonds.get(k)!.e])), out = new Set<string>();
    for (let step = 0; step < 3; step++) {
      for (const [k, b] of sc.bonds) if (reached.has(b.b) || reached.has(b.e)) out.add(k);
      for (const k of [...reached]) for (const v of sc.nbr.get(k) ?? []) reached.add(v);
    }
    return [...out];
  };
  const cutA = near(A, first.broken), cutB = near(B, first.made);
  let best = first;
  let left = Math.floor(CUT_BUDGET / (A.nodes.size * B.nodes.size * (A.nodes.size + B.nodes.size)));
  const see = (a: MScene, b: MScene) => {
    if (left-- <= 0) return;
    const c = changes(chemMap(doc, a, b, hint, forced, held));
    if (swapped && !isomers && c.broken.some((k) => oxoBond(doc, k))) return;
    // (the ties: fewer bonds and no C–C bond, the alcohol that opens an epoxide keeps its own O–C bond; for an isomer fewer C–C bonds, an
    // acyl group or an epoxide moves to the next oxygen of an unchanged chain; or each carbon keeps its hydrogens)
    const less = c.all === best.all && ((!known && c.cc === 0 && c.bonds < best.bonds)
      || (c.bonds === best.bonds && ((isomers && c.cc < best.cc) || ((isomers || swapped) && c.cc === best.cc && c.ch < best.ch))));
    if (less || (c.all < best.all && c.bonds <= first.bonds && (isomers || (c.bonds + c.cc < first.bonds + first.cc && c.cc <= first.cc)))) best = c;
  };
  if (metathesis) {
    for (let i = 0; i < doubles.length; i++) for (let j = i + 1; j < doubles.length && left > 0; j++) {
      left--;
      const c = changes(chemMap(doc, without(A, doubles[i], doubles[j]), B, hint, forced, held));
      if (exchanged(c) && c.all <= first.all) return c.m;
    }
    if (!first.several && !rearranged) return own;
  }
  // (the two sides in turn, so that a large step has the nearest bonds of both tried)
  for (let i = 0; i < Math.max(cutA.length, cutB.length) && left > 0; i++) {
    if (i < cutA.length) see(without(A, cutA[i]), B);
    if (i < cutB.length) see(A, without(B, cutB[i]));
  }
  // (one bond broken and one made, a rearrangement: both at once)
  if (best.several) {
    const cuts = cutB.map((key) => without(B, key));
    for (const key of cutA) { if (left <= 0) break; const a = without(A, key); for (const b of cuts) see(a, b); }
  }
  return best.m;
}

/** How much `leastChanged` may try: pairings times the size of the step, for well under a second (a few at 50 atoms a side, each bond at 25). */
const CUT_BUDGET = 1_500_000;

/**
 * Of a step's pairing along the bonds (`own`) and the one by how an ester or acetal is made (`made`), the second, unless it breaks and
 * makes more bonds (it took one of two like acyl groups for the other, the amide's of paracetamol acetate for the ester's), or
 * breaks a sulfonate's or phosphate's S–O or P–O bond: an alkyl tosylate is substituted at its carbon (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 15).
 */
function byHowMade(doc: Doc, A: MScene, B: MScene, own: NodeMap, made: NodeMap): NodeMap {
  const kept = matchBonds(A, B, made);
  if (kept.size < matchBonds(A, B, own).size) return own;
  return [...A.bonds.keys()].some((k) => !kept.has(k) && oxoBond(doc, k)) ? own : made;
}

/** Acyl transfers looked for in one step (a triglyceride has three). */
const TRANSFERS = 6;

/**
 * `known`, the pairing of one acyl transfer, with the others of the step: what made its product is taken away and the rest looked at
 * again, so that a fat gives each alcohol a whole acyl chain.
 */
function everyAcyl(A: MScene, B: MScene, known: NodeMap): NodeMap {
  const all: NodeMap = new Map(), goneA = new Set<string>(), goneB = new Set<string>();
  let next: NodeMap | null = known, last = known;
  for (let n = 0; next && n < TRANSFERS; n++) {
    const a = A.without(goneA), from = new Map(components(a).flatMap((f, i) => f.map((k) => [k, i] as const))), back = new Map([...next].map(([x, y]) => [y, x]));
    // (the product of this one: the structure with atoms of two of the starting materials)
    const product = components(B.without(goneB)).find((f) => new Set(f.flatMap((k) => (back.has(k) ? [from.get(back.get(k)!)] : []))).size > 1);
    if (!product) break;
    for (const k of product) { const x = back.get(k); goneB.add(k); if (x !== undefined) { all.set(x, k); goneA.add(x); } }
    next = acylTransfer(A.without(goneA), B.without(goneB), new Map());
    if (next) last = next;
  }
  // (what no transfer takes up keeps the partner it had with the last one)
  const taken = new Set(all.values());
  for (const [x, y] of last) if (!all.has(x) && !taken.has(y)) { all.set(x, y); taken.add(y); }
  return all;
}

/** Whether `c` is the carbon of a C=O. */
const acylIn = (doc: Doc, sc: MScene, c: string): boolean => doc.atoms.get(Number(c))?.z === 6
  && (sc.nbr.get(c) ?? []).some((o) => doc.atoms.get(Number(o))?.z === 8 && orderOf(sc, c, o) === 2 && (sc.nbr.get(o) ?? []).length === 1);

/** A group label (tBu, PMB): which carbon of it the O joins isn't drawn. */
const grouped = (doc: Doc, k: string): boolean => { const a = doc.atoms.get(Number(k)); return !!a && kindIn(doc, a).key.startsWith('group:'); };

/**
 * Whether a carbon leaves an ester as its cation, so that its own bond to the O breaks: a tertiary one, and one beside two benzene rings or beside
 * one with an ether, OH or amine across from it (4-methoxybenzyl). None does where the step starts with hydroxide or an
 * alkoxide, which adds to the C=O (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., the chapters on substitution at saturated
 * carbon and on protecting groups).
 */
function asCation(doc: Doc, A: MScene): (c: string) => boolean {
  const near = (k: string) => A.nbr.get(k) ?? [], atom = (k: string) => doc.atoms.get(Number(k)), z = (k: string) => atom(k)?.z;
  let base: boolean | undefined;
  const basic = () => base ??= [...A.nodes.keys()].some((k) => z(k) === 8 && (atom(k)?.charge ?? 0) < 0 && !near(k).some((c) => acylIn(doc, A, c) || (atom(c)?.charge ?? 0) > 0));
  const flat = (k: string) => z(k) === 6 && near(k).some((q) => A.bonds.get(A.bondBetween(k, q) ?? '')?.kekule !== undefined || orderOf(A, k, q) === 2);
  /** Two ways from `i` that meet after three bonds: the atom across a ring of six. */
  const across = (i: string, c: string): string[] => {
    const ways = near(i).filter((k) => k !== c && flat(k)).flatMap((o) => near(o).filter((k) => k !== i && flat(k)).flatMap((m) => near(m).filter((k) => k !== o && flat(k))));
    return ways.filter((k, n) => ways.indexOf(k) !== n);
  };
  /** An OH, ether or amine: nothing on it but carbons that are no C=O's (a typed OMe too; not a nitro or acetoxy group). */
  const gives = (x: string, p: string) => (z(x) === 8 || z(x) === 7) && !(atom(x)?.charge ?? 0) && orderOf(A, p, x) === 1
    && (grouped(doc, x) ? /^(?:OMe|MeO|OCH3|CH3O|H3CO)$/.test(atom(x)?.label ?? '') : near(x).every((q) => z(q) === 6 && !acylIn(doc, A, q)));
  return (c) => {
    if (z(c) !== 6 || acylIn(doc, A, c) || basic()) return false;
    const carbons = near(c).filter((q) => z(q) === 6);
    if (carbons.length > 2) return near(c).every((q) => orderOf(A, c, q) === 1);
    const rings = carbons.filter((i) => flat(i) && across(i, c).length > 0);
    if (!rings.length || near(c).some((q) => orderOf(A, c, q) !== 1)) return false;
    return rings.length > 1 || across(rings[0], c).some((p) => near(p).some((x) => gives(x, p)));
  };
}

/**
 * How many of the bonds `broken` are not the one an ester, acid or anhydride breaks (0 in a step that starts from none): a bond from an O to a
 * carbon that is neither acyl nor leaves as its cation, and the acyl carbon's to an O whose other carbon does.
 */
export function offTheAcyl(doc: Doc, A: MScene, broken: readonly { b: string; e: string }[], cation = asCation(doc, A)): number {
  const z = (k: string) => doc.atoms.get(Number(k))?.z, near = (k: string) => A.nbr.get(k) ?? [];
  if (!broken.length || ![...A.nodes.keys()].some((k) => acylIn(doc, A, k) && near(k).some((o) => orderOf(A, k, o) === 1 && z(o) === 8))) return 0;
  return broken.filter((b) => [[b.b, b.e], [b.e, b.b]].some(([o, c]) => z(o) === 8 && z(c) === 6
    && (acylIn(doc, A, c) ? near(o).some((q) => q !== c && cation(q)) : !grouped(doc, c) && !cation(c)))).length;
}

/**
 * Which way round a stereocenter is drawn, its neighbors taken in this order: 1 or −1, or 0 where the drawing doesn't say. The fourth of
 * four, or the carbon itself with three, is what the others are seen from.
 */
function handed(doc: Doc, c: string, order: readonly string[]): number {
  const id = Number(c), at = doc.atoms.get(id), ids = order.map(Number);
  if (!at || ids.length < 3 || ids.length > 4) return 0;
  const v = ids.map((n) => {
    const a = doc.atoms.get(n), b = doc.bondBetween(id, n), sense = b && stereoAnchor(doc, b) === id ? stereoSense(b) : null;
    if (!a || sense === 'either') return null;
    const x = a.x - at.x, y = a.y - at.y, long = Math.hypot(x, y) || 1;
    return [x / long, y / long, sense === 'up' ? 1 : sense === 'down' ? -1 : 0];
  });
  if (v.some((w) => !w)) return 0;
  const o = v[3] ?? [0, 0, 0], [p, q, r] = (v as number[][]).slice(0, 3).map((w) => w.map((n, i) => n - o[i]));
  const turn = p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  return Math.abs(turn) < 0.05 ? 0 : Math.sign(turn);
}

/** Atoms near the bonds that change above which atTheAcyl leaves a pairing as it is. */
const NEAR_LIMIT = 60;

/**
 * `m` with the bond broken at the acyl carbon where another of an ester's or acid's bonds would cost the same: two like atoms change
 * places (the malonate's oxygen with a water's, a methyl with the glycol's carbon). Hydrolysis and esterification break the bond to the
 * C=O carbon (Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391), but a tertiary alkyl group leaves as its cation, and where P or S
 * takes up an oxygen (Mitsunobu) the alcohol's bond breaks. Where wedges on both sides say that the alcohol's carbon was turned over, as
 * when water opens a β-lactone from behind, its bond is the one that broke. The bond that breaks at a carbon and the one made in its place count
 * as one change: the alcohol may be left out of the products. An atom of `named`, paired by hand, keeps its partner, and a label or an isotope
 * is taken only for its like: an ¹⁸O drawn in the alcohol says which bond broke.
 */
export function atTheAcyl(doc: Doc, A: MScene, B: MScene, m: NodeMap, named: ReadonlySet<string> = new Set()): NodeMap {
  const z = (k: string) => doc.atoms.get(Number(k))?.z, near = (sc: MScene, k: string) => sc.nbr.get(k) ?? [];
  const acyl = (c: string) => acylIn(doc, A, c), cation = asCation(doc, A);
  if (![...A.nodes.keys()].some((k) => acyl(k) && near(A, k).some((o) => orderOf(A, k, o) === 1 && z(o) === 8))) return m;
  const ways = (b: { b: string; e: string }) => [[b.b, b.e], [b.e, b.b]];
  // (only where it is the one carbon with wedges: of two, a molecule with a mirror plane in it is paired as well end to end, where every wedge says the other)
  const drawn = [...A.nodes.keys()].filter((c) => near(A, c).some((q) => { const b = doc.bondBetween(Number(c), Number(q)); return !!b && !!stereoSense(b) && stereoAnchor(doc, b) === Number(c); }));
  /** The carbon of a C–O bond that wedges may say something of. */
  const centers = drawn.length !== 1 ? [] : drawn.filter((c) => z(c) === 6 && near(A, c).length > 2 && !acyl(c) && !cation(c) && near(A, c).some((o) => z(o) === 8));
  /** Whether it is drawn the other way round than a pairing has it (1 if so): turned over with no bond changed, or the same way with one O in place of another. */
  const against = (p: NodeMap) => centers.filter((c) => {
    const to = p.get(c), from = near(A, c);
    if (to === undefined) return false;
    const other = near(B, to), gone = from.filter((q) => !other.includes(p.get(q) ?? '')), come = other.filter((q) => !from.some((k) => p.get(k) === q));
    if (from.length !== other.length || gone.length > 1 || (gone.length && (z(gone[0]) !== 8 || z(come[0]) !== 8))) return false;
    const was = handed(doc, c, from), is = handed(doc, to, from.map((q) => (q === gone[0] ? come[0] : p.get(q)!)));
    return was * is === (gone.length ? 1 : -1);
  }).length;
  /** What a pairing changes: how many bonds, the C–C bonds among them, what the wedges say against it, and the C–O bonds broken at the wrong side of the O (offTheAcyl). */
  const seen = (p: NodeMap) => {
    const kept = matchBonds(A, B, p), stay = new Set(kept.values());
    // (of a part the product leaves out as a whole nothing breaks)
    const broken = [...A.bonds].flatMap(([k, b]) => (kept.has(k) || (!p.has(b.b) && !p.has(b.e)) ? [] : [b])), made = [...B.bonds].flatMap(([k, b]) => (stay.has(k) ? [] : [b]));
    // (at a carbon where an O leaves and another comes)
    const at = (l: typeof broken, c: string) => l.filter((b) => ways(b).some(([o, k]) => z(o) === 8 && k === c)).length;
    const swaps = new Set(broken.flatMap((b) => ways(b).flatMap(([o, c]) => (z(o) === 8 && z(c) === 6 && p.has(c) ? [c] : []))));
    const exchanged = [...swaps].reduce((n, c) => n + Math.min(at(broken, c), at(made, p.get(c)!)), 0);
    return {
      broken, made,
      cost: [broken.length + made.length - exchanged, [...broken, ...made].filter((b) => z(b.b) === 6 && z(b.e) === 6).length,
        centers.length ? against(p) : 0, offTheAcyl(doc, A, broken, cation)],
      ester: broken.some((b) => ways(b).some(([o, c]) => z(o) === 8 && near(A, o).some(acyl) && z(c) === 6)),
    };
  };
  let best = m, is = seen(m);
  const back = new Map([...m].map(([a, b]) => [b, a]));
  const toOxide = (made: { b: string; e: string }[]) => made.some((b) => ways(b).some(([k]) => z(k) === 15 || z(k) === 16));
  if (!(is.cost[1] + is.cost[2] + is.cost[3]) || toOxide(is.made)) return m;
  const ends = new Set([...is.broken.flatMap((b) => [b.b, b.e]), ...is.made.flatMap((b) => [b.b, b.e].flatMap((k) => back.get(k) ?? []))]);
  // (and an O that found no partner: the hydroxide's, where the products leave out the alcohol)
  const spare = [...A.nodes.keys()].filter((k) => z(k) === 8 && !m.has(k));
  const atoms = [...new Set([...ends, ...[...ends].flatMap((k) => near(A, k)), ...spare])].filter((k) => !named.has(k));
  if (atoms.length > NEAR_LIMIT) return m;
  const kinds = new Map<string, string>();
  const kind = (k: string): string => { let of = kinds.get(k); if (of === undefined) { const a = doc.atoms.get(Number(k)); kinds.set(k, of = a ? kindIn(doc, a).key : ''); } return of; };
  const alike = (x: string, y: string) => z(x) === z(y) && kind(x) === kind(y);
  for (let round = 0; round < atoms.length; round++) {
    const before = best;
    for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
      const a = atoms[i], b = atoms[j];
      if (!alike(a, b)) continue;
      // (alone, or each with a neighbor: a whole methoxy group and the glycol's O–CH2)
      const beside = near(A, a).flatMap((p) => (p !== b && !named.has(p) ? near(A, b).filter((q) => q !== a && q !== p && !named.has(q) && alike(p, q)).map((q) => [p, q]) : []));
      for (const more of [[], ...beside]) {
        const t = new Map(best);
        // (an atom the product leaves out has no partner to give)
        for (const [p, q] of more.length ? [[a, b], more] : [[a, b]]) for (const [x, y] of [[p, q], [q, p]]) { const to = best.get(y); if (to === undefined) t.delete(x); else t.set(x, to); }
        const now = seen(t), at = is.cost.findIndex((n, q) => n !== now.cost[q]);
        if (at >= 0 && now.cost[at] < is.cost[at] && !toOxide(now.made)) { best = t; is = now; }
      }
    }
    if (best === before) break;
  }
  return is.ester ? best : m;
}

/** Whether a bond joins P or S to an O, as in a phosphate or a sulfonate. */
function oxoBond(doc: Doc, key: string): boolean {
  const b = doc.bonds.get(Number(key)), z = (id: number) => doc.atoms.get(id)?.z ?? 0;
  return !!b && [[b.a1, b.a2], [b.a2, b.a1]].some(([p, q]) => (z(p) === 15 || z(p) === 16) && z(q) === 8);
}

/** Up to this many pairs of atoms, the ester, amide and acetal rules are tried (a polymer is far past it). */
const MADE_LIMIT = 1000 * 1000;
/** The most atoms on either side for that search, which goes through each side by itself too. */
const MADE_SIDE = 3000;

/**
 * What an atom is, for pairing: its element and isotope (a deuterium is not a hydrogen, nor ¹⁸O an
 * oxygen), or for a label that stands for a group (R, Ph, Boc) the group, so it is not taken for the
 * carbon it is stored as, nor for another group, however it is written (see kindOf in kind.ts).
 */
type Kind = string | undefined;
const kindsOf = (doc: Doc) => {
  const seen = new Map<string, AtomKind | undefined>();
  return (k: string): AtomKind | undefined => {
    if (seen.has(k)) return seen.get(k);
    const a = doc.atoms.get(Number(k));
    const kind = a ? kindIn(doc, a) : undefined;
    seen.set(k, kind);
    return kind;
  };
};

/** Only pairs of atoms of the same element: those chosen by hand (a hydrogen with a deuterium, R with Ar) are the person's to make, so only the element is held to. */
export function sameElement(doc: Doc, m: NodeMap): NodeMap {
  const z = (k: string) => doc.atoms.get(Number(k))?.z;
  return new Map([...m].filter(([a, b]) => z(a) === z(b)));
}

/**
 * Starting-material atoms (A) to product atoms (B), element to element, keeping as many bonds as
 * possible. Pairs in `forced` (chosen by hand) come first; `hint` (the animation's pairing) breaks ties, after `held` (the
 * atoms that keep their hydrogens, where a bond is taken as broken: see leastChanged).
 */
export function chemMap(doc: Doc, A: MScene, B: MScene, hint: NodeMap, forced: NodeMap = new Map(), held?: (a: string, b: string) => boolean): NodeMap {
  const info = kindsOf(doc);
  /** The key atoms are grouped by (a plain atom with the labels written with it). */
  const z = (k: string): Kind => { const i = info(k); return i?.main ?? i?.key; };
  /**
   * 2 for two group labels written with the same atom their bonds meet, one with more than carbon
   * and hydrogen, that are an acid or alcohol and its ester or ether (CO2H and CO2Me, CH2OH and
   * CH2OAc): the same up to their first atoms other than carbon, and one of them no more than that
   * (see AtomKind.core). They pair as that atom would, rather than each with a plain carbon on the
   * other side (the chain turned end to end). Two esters (CO2Me and CO2Et), or OMe and OAc, are
   * other groups, as before.
   */
  // (only for a label with more of its kind on its own side than on the other, and a partner with
  // more on its: an unchanged HO2C–CH2–CO2Me keeps each label with its own, never acid with ester)
  const tally = (sc: MScene) => {
    const n = new Map<string, number>();
    for (const k of sc.nodes.keys()) { const key = info(k)?.key; if (key) n.set(key, (n.get(key) ?? 0) + 1); }
    return n;
  };
  const countA = tally(A), countB = tally(B);
  const spare = (key: string, own: Map<string, number>, other: Map<string, number>) => (own.get(key) ?? 0) > (other.get(key) ?? 0);
  const twin = (x: string, y: string) => {
    const p = info(x), q = info(y);
    if (!p?.attach || !q?.attach || p.key === q.key || !p.key.startsWith('group:') || !q.key.startsWith('group:')) return 0;
    if (!spare(p.key, countA, countB) || !spare(q.key, countB, countA)) return 0;
    return p.attach === q.attach && !!p.written && !!q.written && (!!p.main || !!q.main) && p.core === q.core && !!p.bare !== !!q.bare ? 2 : 0;
  };
  const same = (x: string, y: string) => samePairing(info(x), info(y)) || twin(x, y) > 0;
  // Exact group matches and matches through a plain atom use separate buckets.
  // For a non-group kind, the exact key also determines its main ?? key value.
  const bucket = (atoms: Iterable<string>, includeSkeleton = false) => {
    const by = new Map<string, string[]>();
    const add = (key: string, atom: string) => {
      const list = by.get(key);
      if (list) list.push(atom);
      else by.set(key, [atom]);
    };
    for (const atom of atoms) {
      const i = info(atom);
      if (!i) continue;
      if (i.key.startsWith('group:')) {
        add(`k:${i.key}`, atom);
        if (i.main) add(`g:${i.main}`, atom);
      } else {
        add(`p:${i.main ?? i.key}`, atom);
      }
      if (includeSkeleton && i.skeleton) add(`s:${i.skeleton}`, atom);
    }
    return by;
  };
  /** The buckets that satisfy samePairing, plus equal skeletons for the leftover pass. */
  const bucketsFor = (by: Map<string, string[]>, x: string, includeSkeleton = false): string[][] => {
    const i = info(x);
    if (!i) return [];
    const main = i.main ?? i.key;
    const keys = i.key.startsWith('group:') ? [`k:${i.key}`, `p:${main}`] : [`p:${main}`, `g:${main}`];
    if (includeSkeleton && i.skeleton) keys.push(`s:${i.skeleton}`);
    const lists: string[][] = [];
    for (const key of keys) {
      const list = by.get(key);
      if (list) lists.push(list);
    }
    // (an acid's ester or an alcohol's ether, see twin: kept under the atom its bonds meet; from either side)
    if (i.key.startsWith('group:') && i.attach) {
      const other = by.get(`g:${i.attach}`)?.filter((y) => (A.nodes.has(x) ? twin(x, y) : twin(y, x)) > 0);
      if (other?.length) lists.push(other);
    }
    return lists;
  };
  const byKindB = bucket(B.nodes.keys());
  const orderB = new Map([...B.nodes.keys()].map((y, i) => [y, i]));
  /**
   * For a group label and a plain atom: how many of the atoms the label's own atom is bonded to in
   * the group are bonded to the plain atom too (2 for MeO2C's carbon and an acid's, none for a
   * methyl's), twice over.
   */
  const near = (x: string, y: string) => {
    const [g, p, sc] = info(x)?.around ? [x, y, B] : info(y)?.around ? [y, x, A] : [null, null, null];
    if (!g || !p || !sc || info(p)?.attach) return 0;
    const left = [...info(g)!.around!];
    let n = 0;
    for (const v of sc.nbr.get(p) ?? []) { const i = left.indexOf(info(v)?.key ?? ''); if (i >= 0) { left.splice(i, 1); n++; } }
    return 2 * n;
  };
  /** 1 for two atoms that are exactly alike, a CD3 label with a CD3 label rather than with a CH3 (they may pair, as a CD3 with a drawn carbon) */
  const exact = (x: string, y: string) => (info(x)?.key === info(y)?.key ? 1 : 0);
  const deg = (sc: MScene, u: string) => (sc.nbr.get(u) ?? []).length;
  const ringA = ringAtoms(A), ringB = ringAtoms(B);
  // (a group label as the atom its bonds meet would be drawn out: Ph as a ring carbon with three neighbours)
  const inRing = (ring: Set<string>, u: string) => ring.has(u) || !!info(u)?.ring;
  const degOf = (sc: MScene, u: string) => deg(sc, u) + (info(u)?.inner ?? 0);
  /** How alike two atoms are: in a ring or not, and the same number of neighbours. */
  const alike = (x: string, y: string) => (ringA.has(x) === ringB.has(y) ? 3 : 0) + (deg(A, x) === deg(B, y) ? 2 : 0);
  /** The same, with a group label taken as drawn out: 5 when both match. */
  const shape = (x: string, y: string) => (inRing(ringA, x) === inRing(ringB, y) ? 3 : 0) + (degOf(A, x) === degOf(B, y) ? 2 : 0);
  /**
   * A group label and an atom of the element its bonds meet, drawn out on the other side (Ph with
   * the ring carbon it is bonded through, Boc with the carbamate carbon), or two groups written
   * with that atom (CO2Me with CO2H): paired only beside a pair already made, keeping the bond
   * between them, and never one abbreviation with another (Ph with Boc).
   */
  const through = (x: AtomKind | undefined, y: AtomKind | undefined) => {
    if (!x || !y || x.key === y.key) return false;
    // (two labels for one skeleton, Ph and Cy as a ring is hydrogenated, Ph3P and PPh3; or two written with that atom when one has
    // more than carbon and hydrogen, CO2Me and CO2H, C6H5 and C6H4NO2, CH2CH3 and CH2CH2Br; never two hydrocarbons, C6H5 and C2H5)
    if (x.attach && y.attach) {
      if (x.skeleton && x.skeleton === y.skeleton) return true;
      return x.attach === y.attach && !!x.written && !!y.written && (!!x.main || !!y.main);
    }
    return x.attach ? x.attach === y.key : !!y.attach && y.attach === x.key;
  };

  /** Pair along the bonds out from the pairs already made, as far as it goes. */
  const grow = (m: NodeMap, used: Set<string>, from: [string, string][] = [...m], added?: [string, string][]) => {
    const queue = from.slice();
    for (let q = 0; q < queue.length; q++) {
      const [a, b] = queue[q];
      for (const y of B.nbr.get(b) ?? []) {
        if (used.has(y)) continue;
        let best: string | null = null, bestScore = -1;
        // (an acid or ester twin only where no label exactly like y is left beside a: an unchanged
        // ester stays with its ester even when the step as a whole has an acid to spare)
        const exactLeft = (A.nbr.get(a) ?? []).some((x) => !m.has(x) && exact(x, y) > 0 && !!info(x)?.key.startsWith('group:'));
        for (const x of A.nbr.get(a) ?? []) {
          if (m.has(x) || !same(x, y)) continue;
          const tw = twin(x, y);
          if (tw && exactLeft) continue;
          const score = ((held ? held(x, y) : sameOrder(A, a, x, B, b, y)) ? 4 : 0) + alike(x, y) + (hint.get(x) === y ? 1 : 0) + exact(x, y) + near(x, y) + tw;
          if (score > bestScore) { best = x; bestScore = score; }
        }
        if (best === null) continue;
        m.set(best, y);
        used.add(y);
        queue.push([best, y]);
        added?.push([best, y]);
      }
    }
  };
  /** Bonds of these starting-material atoms that the pairing keeps (×10), and those kept with the same order (not with `held`: the double bonds move in a rearrangement). */
  const keeps = (m: NodeMap, atoms: string[]) => {
    let n = 0;
    for (const u of atoms) {
      for (const v of A.nbr.get(u) ?? []) {
        if (u >= v || !m.has(u) || !m.has(v)) continue;
        const x = m.get(u)!, y = m.get(v)!;
        if (B.bondBetween(x, y) !== undefined) n += 10 + (!held && sameOrder(A, u, v, B, x, y) ? 1 : 0);
      }
    }
    return n;
  };

  const m: NodeMap = sameElement(doc, forced);
  const used = new Set(m.values());
  grow(m, used);
  /** The most bonds a starting material's pairing can keep: every one, with its order. */
  const allKept = (atoms: string[]) => {
    let n = 0;
    for (const u of atoms) for (const v of A.nbr.get(u) ?? []) if (u < v) n += held ? 10 : 11;
    return n;
  };
  // Each starting material in turn, biggest first, from the seed pair that keeps most of its
  // bonds; then again for what is left of each, so one that falls apart into several products
  // (a Boc group off as CO2 and isobutylene, an acetate as acetic acid, a retro-Diels–Alder) is
  // paired with all of them. A later round only takes a pairing that keeps another bond.
  for (let round = 0, more = true; more && round < 8; round++) {
    more = false;
    // (in the first round, a structure that would keep none of its bonds waits until the others
    // are laid on, so a benzene that is acylated doesn't take the acyl chloride's carbonyl carbon)
    const queue = components(A).sort((p, q) => q.length - p.length).map((frag) => ({ frag, late: false }));
    for (let qi = 0; qi < queue.length; qi++) {
      const { frag, late } = queue[qi];
      if (frag.every((x) => m.has(x))) continue;
      const free = frag.filter((x) => !m.has(x));
      // every atom as a seed for a small structure; for a big one, the rarest element's atoms (a lone
      // N or O rather than every carbon) and those the animation paired, to keep this quick. Rarest
      // among the kinds the products still have, so a lone Cl that leaves doesn't leave no seed
      const count = new Map<Kind, number>();
      // (a kind with a partner on the other side: a Ph label with none there seeds nothing; kept by
      // the atom's exact kind (what decides its buckets and its twins), so a CO2Me label with no partner doesn't
      // stand for a plain carbon that has one)
      // (made afresh for each structure, before any pair is taken, so `used` is the same for every lookup in it)
      const partner = new Map<string, boolean>();
      const has = (x: string) => {
        // (the key alone is not enough: Boc and CO2tBu are one group key but fall in other buckets, by main)
        const i = info(x);
        const k = i ? JSON.stringify([i.key, i.main, i.attach, i.written, i.core, i.bare]) : '';
        if (!partner.has(k)) partner.set(k, bucketsFor(byKindB, x).some((list) => list.some((y) => !used.has(y))));
        return partner.get(k)!;
      };
      for (const x of free) if (has(x)) count.set(z(x), (count.get(z(x)) ?? 0) + 1);
      if (!count.size) continue;
      const rare = Math.min(...count.values());
      const big = free.length * B.nodes.size > 20000;
      const seeds = big ? free.filter((x) => count.get(z(x)) === rare || hint.has(x)).slice(0, 60) : free;
      // seed pairs to try: all of them, in drawing order, when there are few; for a big structure the
      // likeliest first (the animation's pair, then atoms most alike), as many as time allows
      let tries: [string, string][] = [];
      for (const x of seeds) {
        // Merge the disjoint buckets (each in drawing order) to keep the original drawing order.
        const lists = bucketsFor(byKindB, x);
        const at = lists.map(() => 0);
        // bounded: each turn takes one atom off a list, and the last turn finds every list empty
        for (;;) {
          let k = -1;
          for (let l = 0; l < lists.length; l++) if (at[l] < lists[l].length && (k < 0 || orderB.get(lists[l][at[l]])! < orderB.get(lists[k][at[k]])!)) k = l;
          if (k < 0) break;
          const y = lists[k][at[k]++];
          if (!used.has(y)) tries.push([x, y]);
        }
      }
      const budget = Math.max(400, Math.floor(TRIAL_BUDGET / (A.nodes.size + B.nodes.size)));
      const pruned = tries.length > budget;
      if (pruned) {
        const rank = ([x, y]: [string, string]) => (hint.get(x) === y ? 100 : 0) + alike(x, y);
        tries = tries.map((t, i) => ({ t, r: rank(t), i })).sort((p, q) => q.r - p.r || p.i - q.i).slice(0, budget).map((o) => o.t);
      }
      const before = keeps(m, frag), most = allKept(frag);
      let best: { pairs: [string, string][]; score: number; kept: number } | null = null;
      // Each try is laid on the pairing so far and taken off again, keeping only the pairs it adds:
      // the pairing so far has already grown as far as it goes, so only the new seed's pairs can grow
      // (copying the whole pairing for every try made a step of many small structures slow).
      const tm = m;
      for (const [x, y] of tries) {
        const added: [string, string][] = [[x, y]];
        tm.set(x, y);
        used.add(y);
        grow(tm, used, [[x, y]], added);
        let agree = 0, like = 0;
        for (const k of frag) {
          if (!tm.has(k)) continue;
          if (hint.get(k) === tm.get(k)) agree++;
          if (held?.(k, tm.get(k)!)) like += 10;
          like += alike(k, tm.get(k)!) + exact(k, tm.get(k)!) + near(k, tm.get(k)!) + twin(k, tm.get(k)!);
        }
        // most bonds kept, then atoms most like their partners (a methyl to a methyl, not to a ring carbon)
        const kept = keeps(tm, frag);
        const score = kept * 1000 + like * 10 + frag.filter((k) => tm.has(k)).length * 5 + agree;
        if (!best || score > best.score) best = { pairs: added, score, kept };
        for (const [a, b] of added) { tm.delete(a); used.delete(b); }
        // (cut short, a structure laid on with every bond kept: nothing better to find)
        if (pruned && kept === most) break;
      }
      if (best && round === 0 && !late && best.kept === 0 && frag.length > 1) { queue.push({ frag, late: true }); continue; }
      if (best && (round === 0 || best.kept > before)) {
        for (const [a, b] of best.pairs) { m.set(a, b); used.add(b); }
        more = true;
      }
    }
  }
  // Then a group label beside a pair already made, with the atom it is bonded through drawn out
  // on the other side (on either side: the label can be the starting material's or the product's).
  // It may take that atom from a plain atom on the same anchor when it is clearly more like it
  // (anisole's Ph label, not its methyl, is the ring carbon of the drawn phenol); the plain atom is
  // then left unpaired. A pair chosen by hand is never taken.
  const owner = new Map([...m].map(([a, b]) => [b, a]));
  /** The atoms drawn out from `x` away from `anchor`, as a group's skeleton (see rootedKey), or null when they run back to it or past `most` atoms. */
  const drawnKey = (sc: MScene, x: string, anchor: string, most: number): string | null => {
    const ids = [x], at = new Map([[x, 0]]);
    for (let i = 0; i < ids.length; i++) {
      for (const v of sc.nbr.get(ids[i]) ?? []) {
        if (v === anchor) { if (i > 0) return null; continue; }
        if (at.has(v)) continue;
        if (info(v)?.attach || ids.length > most) return null;
        at.set(v, ids.length);
        ids.push(v);
      }
    }
    const nodes = ids.map((k) => info(k)?.key ?? '');
    const keep = nodes.map((k, i) => i === 0 || !/^1(?:$|\+)/.test(k));
    const edges: [number, number, number][] = [];
    for (const u of ids) for (const v of sc.nbr.get(u) ?? []) if (at.has(v) && at.get(u)! < at.get(v)!) edges.push([at.get(u)!, at.get(v)!, orderOf(sc, u, v)]);
    return rootedKey(nodes.map((k) => k.replace(/\+.*$/, '')), edges, keep, false);
  };
  /** Whether the atoms drawn out from plain atom `p` (beside `anchor`) are those of group label `g`: Ph a ring of six carbons, never Boc an isopropyl. */
  const drawnAs = (sc: MScene, p: string, anchor: string, g: string) => {
    const sk = info(g)?.skeleton;
    return !sk || drawnKey(sc, p, anchor, sk.split('|')[0].split('.').length + 1) === sk;
  };
  const besides = () => {
    for (let added = true; added;) {
      added = false;
      // (from each side: P the side of the unpaired atom, Q the other; `to`/`from` the pairs read P to Q and back)
      for (const fromA of [true, false]) {
        const P = fromA ? A : B, Q = fromA ? B : A;
        const to = fromA ? m : owner, from = fromA ? owner : m;
        const sh = (p: string, q: string) => (fromA ? shape(p, q) : shape(q, p));
        const ok = (p: string, q: string) => (fromA ? through(info(p), info(q)) : through(info(q), info(p)));
        for (const x of P.nodes.keys()) {
          if (to.has(x)) continue;
          // (from the product's side, only its group labels: the rest was laid on from the starting materials)
          if (!fromA && !info(x)?.attach) continue;
          let best: string | null = null, bestScore = -1;
          for (const a of P.nbr.get(x) ?? []) {
            const b = to.get(a);
            if (b === undefined) continue;
            for (const y of Q.nbr.get(b) ?? []) {
              if (!ok(x, y)) continue;
              // (a group label and a drawn atom only when the atom is shaped as the group's would be,
              // Ph with a ring carbon of three neighbours, never with a CH2 or a methyl, and the atoms
              // drawn out from it are the group's)
              const plainPair = !info(x)?.attach || !info(y)?.attach;
              if (plainPair && sh(x, y) < 5) continue;
              if (plainPair && (info(x)?.attach ? !drawnAs(Q, y, b, x) : !drawnAs(P, x, a, y))) continue;
              const score = (sameOrder(P, a, x, Q, b, y) ? 4 : 0) + sh(x, y) + (hint.get(fromA ? x : y) === (fromA ? y : x) ? 1 : 0);
              if (from.has(y)) {
                // (held by a plain atom on the same anchor, not chosen by hand, that fits it worse by a ring)
                const h = from.get(y)!;
                if (!info(x)?.attach || info(h)?.attach || !(P.nbr.get(a) ?? []).includes(h) || (fromA ? forced.has(h) : forced.has(y))) continue;
                const held = (sameOrder(P, a, h, Q, b, y) ? 4 : 0) + sh(h, y);
                if (score < held + 3) continue;
              }
              if (score > bestScore) { best = y; bestScore = score; }
            }
          }
          if (best === null) continue;
          const h = from.get(best);
          if (h !== undefined) { to.delete(h); if (!fromA) used.delete(h); }
          to.set(x, best);
          from.set(best, x);
          if (fromA) used.add(best);
          else used.add(x);
          added = true;
        }
      }
    }
  };
  besides();
  // Pair an atom left over on each side when each is the other's only partner.
  const fa = [...A.nodes.keys()].filter((k) => !m.has(k)), fb = [...B.nodes.keys()].filter((k) => !used.has(k));
  const byA = bucket(fa, true), byB = bucket(fb, true);
  /** The one compatible atom still free, or null for none or several. */
  const onlyOne = (by: Map<string, string[]>, x: string, ok: (k: string) => boolean): string | null => {
    let hit: string | null = null;
    for (const list of bucketsFor(by, x, true)) {
      for (const k of list) {
        if (k === hit || !ok(k)) continue;
        if (hit !== null) return null;
        hit = k;
      }
    }
    return hit;
  };
  for (const x of fa) {
    const y = onlyOne(byB, x, (k) => !used.has(k));
    if (y === null || onlyOne(byA, y, (k) => !m.has(k)) !== x) continue;
    m.set(x, y);
    used.add(y);
    owner.set(y, x);
  }
  // a structure left whole on one side that is a group label left over on the other (benzene,
  // acylated, as the second Ph of benzophenone): its atom that the label's bonds would meet
  for (const fromA of [true, false]) {
    const P = fromA ? A : B, Q = fromA ? B : A;
    const to = fromA ? m : owner, from = fromA ? owner : m;
    const whole = components(Q).filter((c) => c.every((k) => !from.has(k)));
    for (const x of P.nodes.keys()) {
      const sk = info(x)?.skeleton;
      if (to.has(x) || !sk) continue;
      const size = sk.split('|')[0].split('.').length;
      let hit: string | null = null;
      for (const c of whole) {
        if (c.length !== size || c.some((k) => from.has(k))) continue;
        hit = c.find((k) => info(k)?.key === info(x)?.attach && drawnKey(Q, k, '', size) === sk) ?? null;
        if (hit) break;
      }
      if (!hit) continue;
      to.set(x, hit);
      from.set(hit, x);
      used.add(fromA ? hit : x);
    }
  }
  // and again beside the pairs that made
  besides();
  return m;
}

/** Seed pairs tried for one structure, times the atoms on both sides: keeps a big step to a fraction of a second. */
const TRIAL_BUDGET = 250000;

/** Atoms in a ring: an end of a bond whose ends are still joined without it (worked out once for the whole drawing). */
function ringAtoms(sc: MScene): Set<string> {
  const ids = new Map([...sc.nodes.keys()].map((key, i) => [key, i]));
  const bonds = [...sc.bonds.values()];
  const rings = inRing(ids.size, bonds.map((b) => [ids.get(b.b)!, ids.get(b.e)!]));
  const out = new Set<string>();
  bonds.forEach((b, i) => { if (rings[i]) { out.add(b.b); out.add(b.e); } });
  return out;
}

/** The separate structures of a scene, as lists of atom keys. */
function components(sc: MScene): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const k of sc.nodes.keys()) {
    if (seen.has(k)) continue;
    const part: string[] = [];
    const stack = [k];
    seen.add(k);
    while (stack.length) {
      const u = stack.pop()!;
      part.push(u);
      for (const v of sc.nbr.get(u) ?? []) if (!seen.has(v)) { seen.add(v); stack.push(v); }
    }
    out.push(part);
  }
  return out;
}
