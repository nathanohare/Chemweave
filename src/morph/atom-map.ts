// Chemistry ▸ Reactions and Schemes ▸ Map Atoms: which atom goes where across each reaction step,
// as atom-atom map numbers. Each starting material is laid onto the products along its bonds,
// element to element, keeping as many of its bonds as it can (the fewest bonds made and broken).
// Where that leaves a choice, the pairing Animate Reaction uses breaks the tie (on steps of up to
// about 50 atoms a side), and pairs chosen by hand in its pairing editor are kept, so fixing a pair
// there fixes the map too.

import type { Doc } from '../model';
import type { Renderer } from '../render/renderer';
import type { Measure } from '../editor/arrange';
import { reactionSteps, schemeItems, plainMeasure } from '../chem/reaction';
import { planOf, configOf, savedMorph, type Plan } from './clip';
import { sceneOf, type MScene } from './scene';
import { atomNumbers } from './numbers';
import { pairByBonds, sameElement } from './bond-pairs';
import { byMetathesis } from './metathesis';
import { HINT_LIMIT, resolve } from './mapping';
import { matchBonds, matchEquivalent, type NodeMap } from './match';
import { mapColour } from '../render/atom-marks';

import { byMechanism } from './rearrangements';

export { chemMap } from './bond-pairs';

export interface AtomMap {
  /** The map number of each mapped atom. */
  numbers: Map<number, number>;
  /** Bonds made in each step (product bonds with no partner in the starting materials). */
  made: number[];
  /** Bonds broken (starting-material bonds with no partner in the products). */
  broken: number[];
  /** Reaction steps mapped. */
  steps: number;
  /** Product atoms with no starting-material atom (from reagents over the arrow, or not matched). */
  unmatched: number;
  /** Steps too large to pair by how an ester, amide or acetal is made: paired along the bonds only. */
  byBonds?: number;
  /** Steps that couldn't be paired, with why. */
  errors: string[];
  /** When one step was mapped: the atoms of its starting materials and of its products. Not set: every step was. */
  step?: { from: number[]; to: number[] };
}

/**
 * Turn step i of a plan (across an equivalency sign) as Animate Reaction pairs it, when its two
 * structures are one molecule drawn twice: every atom paired along the bonds, from structure i to
 * structure i + 1, with the pairs chosen by hand for it kept. Null when they are not (or the
 * pairing can't be found).
 */
function sameMolecule(doc: Doc, plan: Plan, i: number, r: Renderer, nums: Map<number, string>): NodeMap | null {
  try {
    const F = sceneOf(doc, plan.groups[i], r, nums), T = sceneOf(doc, plan.groups[i + 1], r, nums);
    if (F.nodes.size !== T.nodes.size || !matchEquivalent(F, T).size) return null;
    // (the matcher pairs by bonds and labels only: the same bond orders and charges too, so
    // cyclohexene is not taken as cyclohexane redrawn; a Kekulé structure drawn the other way, or with a circle, still is)
    const tally = (S: MScene) => [...[...S.bonds.values()].map((b) => 'b' + (b.kekule ?? b.order)), ...[...S.nodes.values()].map((n) => 'q' + (n.charge?.value ?? 0))].sort().join();
    if (tally(F) !== tally(T)) return null;
    // (its pairs only: a slide or shift saved there says how lines move, and one that no longer fits doesn't make this another molecule)
    const { pairs, exact } = configOf(savedMorph(doc, plan, i), F, T);
    const got = resolve({ pairs, exact }, F, T, true).nmap;
    return got.size ? got : null;
  } catch {
    return null;
  }
}

/**
 * Map numbers for one reaction step (`arrow`) or every step of the drawing. Steps are taken in the
 * order the scheme runs, so a product that starts the next step keeps its numbers there, and new
 * starting materials get the next free numbers.
 */
export function mapAtoms(doc: Doc, r: Renderer, opts: { arrow?: number; measure?: Measure } = {}): AtomMap {
  const m = opts.measure ?? plainMeasure(doc);
  const out: AtomMap = { numbers: new Map(), made: [], broken: [], steps: 0, unmatched: 0, errors: [] };
  const arrows = opts.arrow !== undefined ? [opts.arrow] : schemeOrder(doc, m);
  let next = 1;
  let shown: Map<number, string> | undefined;
  /** Map numbers already in use, when mapping one step (its starting materials keep theirs). */
  let inUse: Set<number> | null = null;
  /** That step's products. */
  let products: number[] = [];
  for (const arrow of arrows) {
    const plan = planOf(doc, { arrow, measure: m });
    const k = plan.kinds.indexOf('morph');
    if (k < 0) continue;
    if (!plan.groups[k]?.length || !plan.groups[k + 1]?.length) continue;
    // (with the atom numbers shown, so a message about a saved pairing names atoms by them)
    const nums = shown ??= atomNumbers(doc);
    // The structures across an equivalency sign from the starting materials or the products are
    // the same molecules redrawn, not more of them: they take the numbers of the ones they redraw,
    // paired atom for atom as Animate Reaction turns them (with a pairing chosen there kept). A
    // structure on that side that is not the same molecule as the one next to it (a second
    // starting material beside a redrawn one) is one more starting material or product.
    const turns: { i: number; back: boolean; nmap: NodeMap }[] = [];
    const sideOf = (from: number, back: boolean) => {
      const own = [...plan.groups[from]];
      for (let j = 0; j < plan.kinds.length; j++) {
        const i = back ? from - 1 - j : from + j;
        if (i < 0 || i >= plan.kinds.length || plan.kinds[i] !== 'turn') break;
        // (only two structures an equivalency sign joins can be one redrawn; one beside them, the first
        // A of A + A = A′, is a second equivalent, in both groups)
        const nmap = plan.signs?.[i] ? sameMolecule(doc, plan, i, r, nums) : null;
        if (nmap) turns.push({ i, back, nmap });
        else for (const id of plan.groups[back ? i : i + 1]) if (!own.includes(id)) own.push(id);
      }
      return own;
    };
    const start = sideOf(k, true), end = sideOf(k + 1, false);
    const A = sceneOf(doc, start, r, nums), B = sceneOf(doc, end, r, nums);
    let cfg = configOf(doc.arrows.get(arrow)?.morph, A, B);
    let hint: NodeMap;
    try {
      // (the animation's own pairing only breaks ties, and takes seconds on a big step: there, only
      // the pairs chosen by hand are used, however many there are (review F645); with 'Use only
      // my pairs' the pairing is just those pairs, checked as on a small step)
      hint = A.nodes.size * B.nodes.size > HINT_LIMIT && !(cfg.exact && cfg.pairs) ? handPairs(A, B, cfg.pairs) : resolve(cfg, A, B).nmap;
    } catch (e) {
      out.errors.push((e as Error).message);
      // pairs saved in Animate Reaction that no longer fit: the ones that still fit are kept (with
      // 'Use only my pairs' still on), and the rest is the matcher's to find; on a big step the
      // animation's pairing is not worked out either, bounded as for any big step
      const fit = handPairs(A, B, cfg.pairs);
      const exact = !!cfg.exact && fit.size > 0;
      const { pairs: _p, exact: _e, ...rest } = cfg;
      cfg = { ...rest, ...(fit.size ? { pairs: [...fit] } : {}), ...(exact ? { exact } : {}) };
      if (A.nodes.size * B.nodes.size > HINT_LIMIT && !exact) hint = fit;
      else {
        try {
          hint = resolve(cfg, A, B).nmap;
        } catch {
          // (still refused: only the pairs that fit, with 'Use only my pairs' as it was)
          cfg = { ...(fit.size ? { pairs: [...fit] } : {}), ...(exact ? { exact } : {}) };
          hint = exact ? fit : resolve(cfg, A, B).nmap;
        }
      }
    }
    out.steps++;
    let nmap: NodeMap;
    if (cfg.exact && cfg.pairs) nmap = sameElement(doc, hint);
    else {
      const found = pairByBonds(doc, A, B, hint, cfg.pairs);
      nmap = found.large ? found.nmap : byMetathesis(doc, A, B, found.nmap, new Map(cfg.pairs ?? [])) ?? byMechanism(doc, A, B, found.nmap, new Map(cfg.pairs ?? [])) ?? found.nmap;
      if (found.large && !cfg.pairs?.length) out.byBonds = (out.byBonds ?? 0) + 1;
    }
    const bmap = matchBonds(A, B, nmap);
    if (opts.arrow !== undefined && !inUse) {
      // one step mapped again: its starting materials keep the numbers they have (from the step
      // before, so the two still agree), and new ones go on from the highest number in the
      // drawing, so none is given twice (a product the map leaves alone keeps its number, and the
      // step after still has it)
      inUse = new Set();
      for (const a of doc.atoms.values()) if (a.mapNo) next = Math.max(next, a.mapNo + 1);
      products = end;
      out.step = { from: start, to: end };
    }
    for (const id of readingOrder(doc, start)) {
      if (out.numbers.has(id)) continue;
      const had = inUse ? doc.atoms.get(id)?.mapNo : undefined;
      if (had && !inUse!.has(had)) { out.numbers.set(id, had); inUse!.add(had); } else out.numbers.set(id, next++);
    }
    for (const [a, b] of nmap) {
      const n = out.numbers.get(Number(a));
      if (n !== undefined && !out.numbers.has(Number(b))) out.numbers.set(Number(b), n);
    }
    out.unmatched += end.filter((id) => !out.numbers.has(id)).length;
    // each redrawn copy, out from the step along its equivalency signs, takes its partner's numbers
    for (const { back, nmap: pairs } of turns) {
      for (const [a, b] of pairs) {
        const [from, to] = back ? [Number(b), Number(a)] : [Number(a), Number(b)];
        const n = out.numbers.get(from);
        if (n !== undefined && !out.numbers.has(to)) out.numbers.set(to, n);
      }
    }
    const kept = new Set(bmap.values());
    // (not one inside a part the other side doesn't show at all, a base drawn as a starting material or the Boc group that
    // leaves: nothing says it is broken, only the bond that held the part is)
    const paired = new Set([...nmap.keys(), ...nmap.values()]);
    // (H2 is not left out: a hydrogenation uses it up, and its hydrogens are seldom drawn in the product)
    // (nor where the other side has an atom of that element left over: the two could not be paired, ozone's and oxygen's, but both are shown)
    const spare = (sc: MScene) => new Set([...sc.nodes.keys()].filter((k) => !paired.has(k)).map((k) => doc.atoms.get(Number(k))?.z));
    const spareOf = new Map([[A, spare(B)], [B, spare(A)]]);
    const told = (sc: MScene, key: string) => {
      const ends = [sc.bonds.get(key)!.b, sc.bonds.get(key)!.e], z = ends.map((k) => doc.atoms.get(Number(k))?.z);
      return ends.some((k) => paired.has(k)) || z.every((v) => v === 1) || z.some((v) => spareOf.get(sc)!.has(v));
    };
    for (const key of A.bonds.keys()) if (!bmap.has(key) && told(A, key)) out.broken.push(Number(key));
    for (const key of B.bonds.keys()) if (!kept.has(key) && told(B, key)) out.made.push(Number(key));
  }
  // a product atom the step's map leaves without a partner keeps the number it had (the step after
  // pairs it by that number), unless the map gives that number to another atom now
  const given = new Set(out.numbers.values());
  for (const id of products) {
    if (out.numbers.has(id)) continue;
    const had = doc.atoms.get(id)?.mapNo;
    if (had && !given.has(had)) { out.numbers.set(id, had); given.add(had); }
  }
  return out;
}

/** The pairs chosen by hand whose atoms are still there, each atom in one pair at most. */
function handPairs(A: MScene, B: MScene, pairs: [string, string][] | undefined): NodeMap {
  const out: NodeMap = new Map();
  const taken = new Set<string>();
  for (const [a, b] of pairs ?? []) {
    if (!A.nodes.has(a) || !B.nodes.has(b) || out.has(a) || taken.has(b)) continue;
    out.set(a, b);
    taken.add(b);
  }
  return out;
}

/** The reaction arrows in the order the scheme runs: a step whose starting material another step makes comes after it. */
function schemeOrder(doc: Doc, m: Measure): number[] {
  const items = schemeItems(doc, m);
  const atomsOf = new Map(items.map((it) => [it.ref, it.atoms]));
  const steps = reactionSteps(doc, items).map(({ arrow, roles }) => ({
    arrow: arrow.id,
    from: new Set(roles.reactants.flatMap((r) => atomsOf.get(r) ?? [])),
    to: new Set(roles.products.flatMap((r) => atomsOf.get(r) ?? [])),
  }));
  const order: number[] = [];
  const left = [...steps];
  while (left.length) {
    // a step none of whose starting atoms is made by another step still to come
    let i = left.findIndex((s) => !left.some((o) => o !== s && [...s.from].some((a) => o.to.has(a))));
    if (i < 0) i = 0;
    order.push(left[i].arrow);
    left.splice(i, 1);
  }
  return order;
}

/** Atoms numbered structure by structure from the left, each walked along its bonds from its leftmost atom. */
function readingOrder(doc: Doc, ids: number[]): number[] {
  const want = new Set(ids);
  const out: number[] = [];
  const seen = new Set<number>();
  const byX = [...want].sort((a, b) => doc.atoms.get(a)!.x - doc.atoms.get(b)!.x || doc.atoms.get(a)!.y - doc.atoms.get(b)!.y);
  for (const s of byX) {
    if (seen.has(s)) continue;
    const q = [s];
    seen.add(s);
    while (q.length) {
      const id = q.shift()!;
      out.push(id);
      const nb = (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; })
        .filter((x) => want.has(x) && !seen.has(x))
        .sort((a, b) => doc.atoms.get(a)!.x - doc.atoms.get(b)!.x || doc.atoms.get(a)!.y - doc.atoms.get(b)!.y);
      for (const x of nb) { seen.add(x); q.push(x); }
    }
  }
  return out;
}

/** Soft colours for mapped atoms, one per map number (repeating after twelve). */
export { MAP_COLOURS, mapColour } from '../render/atom-marks';
/** Bonds made and broken, when marked. */
export const MADE_COLOUR = '#5cc26b';
export const BROKEN_COLOUR = '#ff7b7b';

export interface MapLook {
  /** Show each map number beside its atom (as the atom number, which ChemDraw shows too). */
  numbers: boolean;
  /** Highlight each atom and its partners in a colour of their own. */
  colours: boolean;
  /** Highlight bonds made (green, in the products) and broken (red, in the starting materials). */
  bonds: boolean;
}

/**
 * Take the map off these atoms (all of them when not given): their map numbers, and the numbers,
 * colours and bond marks Map Atoms put on. Numbers and highlights put on by hand stay, and a hidden
 * number that a map number was written over is back, hidden (Atom.ownNumber). With `marks`,
 * bonds made lose their mark only among its `to` atoms and bonds broken only among its `from`
 * atoms: the marks another step put on the same structures stay.
 */
export function clearAtomMap(doc: Doc, atoms?: Iterable<number>, marks?: { from: ReadonlySet<number>; to: ReadonlySet<number> }): number {
  const ids = new Set(atoms ?? doc.atoms.keys());
  let n = 0;
  for (const id of ids) {
    const a = doc.atoms.get(id);
    if (!a?.mapNo) continue;
    const { ownNumber: own } = a, ours = a.atomNumber === String(a.mapNo) && own !== true;
    doc.updateAtom(id, {
      mapNo: undefined, ownNumber: undefined,
      ...(ours ? { atomNumber: own || undefined, showNumber: undefined, numberLabel: undefined } : {}),
      ...(a.highlight === mapColour(a.mapNo) ? { highlight: undefined, hl: undefined } : {}),
    });
    n++;
  }
  for (const b of doc.bonds.values()) {
    const of = b.highlight === MADE_COLOUR ? marks?.to ?? ids : b.highlight === BROKEN_COLOUR ? marks?.from ?? ids : null;
    if (of?.has(b.a1) && of.has(b.a2)) doc.updateBond(b.id, { highlight: undefined, hl: undefined });
  }
  return n;
}

/**
 * Put a map on the drawing, as one edit's worth of changes (call inside doc.edit). Returns how
 * many atom numbers and highlights put on by hand were left as they were. With every step mapped, the
 * numbers start from 1 again, so the old map goes from every structure that has one first (one no
 * longer in a step would keep numbers now given to other atoms); a structure with no map is not touched. A bond one step makes and a later one
 * breaks is marked broken.
 */
export function applyAtomMap(doc: Doc, map: AtomMap, look: MapLook): { keptNumbers: number; keptColours: number } {
  const scope = new Set<number>();
  // (each structure walked once, however many of its atoms are mapped)
  const add = (id: number) => { if (!scope.has(id)) for (const x of doc.fragmentOf(id)) scope.add(x); };
  for (const id of map.numbers.keys()) add(id);
  for (const id of [...map.made, ...map.broken]) { const b = doc.bonds.get(id); if (b) { scope.add(b.a1); scope.add(b.a2); } }
  if (!map.step) for (const a of doc.atoms.values()) if (a.mapNo) add(a.id);
  // (one step's products can be the next step's starting materials, and the other way round: those marks are that step's)
  clearAtomMap(doc, scope, map.step && { from: new Set(map.step.from), to: new Set(map.step.to) });
  let keptNumbers = 0, keptColours = 0;
  for (const [id, n] of map.numbers) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    const patch: Partial<typeof a> = { mapNo: n };
    if (look.numbers) {
      if (a.atomNumber && a.showNumber) keptNumbers++;
      else Object.assign(patch, { atomNumber: String(n), showNumber: true, numberLabel: undefined, ownNumber: a.atomNumber || undefined });
    }
    // (left in place, and the map number too by chance: Clear Atom Map tells by this that it isn't the map's)
    if (a.atomNumber === String(n) && !(look.numbers && !a.showNumber)) patch.ownNumber = true;
    if (look.colours) {
      if (a.highlight) keptColours++;
      else patch.highlight = mapColour(n);
    }
    doc.updateAtom(id, patch);
  }
  if (look.bonds) {
    // (a bond made and later broken is in both lists: its highlight is one)
    const own = new Set<number>();
    for (const [ids, colour] of [[map.made, MADE_COLOUR], [map.broken, BROKEN_COLOUR]] as const) {
      for (const id of ids) {
        const b = doc.bonds.get(id);
        if (!b) continue;
        // (a mark of another step on the same bond is no highlight of the person's; broken shows over made)
        const ours = b.highlight === MADE_COLOUR || b.highlight === BROKEN_COLOUR;
        if (b.highlight && !ours) own.add(id);
        else if (b.highlight !== BROKEN_COLOUR) doc.updateBond(id, { highlight: colour });
      }
    }
    keptColours += own.size;
  }
  return { keptNumbers, keptColours };
}
