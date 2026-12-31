// Which of the two metals a carboxylate label bridges has its ordinary bond, and which the C=O's lone pair.
//
// A drawing with an OAc between two metals says only that each metal has one oxygen. A file and an electron count need more: one metal has
// the bond (X), the other the pair (L). Which is which depends on everything else the metals hold, so all the bridges that share metals are
// settled together, once, and every reader asks the same answer (ordinaryBridge).
import { isMetalAtom, isWedge, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { GROUP_13, groupNumber, lowestValence, valenceOfBonds } from './elements';
import { bondsAt, givenPairs, labelBondsAt, labelGivesPair, metalZ } from './given-pairs';
import { fischerCarbon, nhcCarbon } from './carbene';
import { labelBridge } from './diatomic-bridge';
import { metalCarbonyl } from './hapto';
import { atomLabelGraph, nicknameVersion, type MiniGraph } from './labels';
import { givesLonePair } from './ligand-bonding';
import { givesRingPair } from './ring-pair';

/** The most bridges, and atoms round them, settled together: a larger net of them is read a line at a time, as drawn. */
const MOST_BRIDGES = 40, MOST_ATOMS = 1500;
/** How many bonds away, at most, what is round an atom is looked at. */
const MOST_ROUNDS = 60;

/**
 * The two oxygens of a label that is a carboxylate, by its atoms as the label is read with that charge: `one`, the singly bonded one, by which it
 * joins, and `two`, the C=O's; the 0 and 2 of O2CMe, 0 and 3 of OAc. Null for anything else, for a − that could be another oxygen's, O2CCO2 or
 * OCO2, and for a − beside a label written from its carbon, CH3COO, which is read by its first atom.
 */
export function carboxylateEnds(a: Pick<Atom, 'label' | 'charge' | 'group'>): { one: number; two: number } | null {
  if (a.charge && a.charge !== -1) return null;
  const g = atomLabelGraph(a.charge ? a : { label: a.label, group: a.group }, a.charge ? 0 : 1);
  if (!g) return null;
  const near = (k: number) => g.bonds.filter((b) => b.a === k || b.b === k).map((b) => ({ to: b.a === k ? b.b : b.a, order: b.order }));
  const single = (k: number) => { const on = near(k); return g.atoms[k].z === 8 && !g.atoms[k].hCount && on.length === 1 && on[0].order === 1; };
  const ends = a.charge ? g.atoms.flatMap((_, k) => (single(k) ? [k] : [])) : [0];
  if (ends.length !== 1 || ends[0] || !single(0) || (!a.charge && g.atoms[0].charge)) return null;
  const c = near(0)[0].to, twos = g.atoms[c].z === 6 ? near(c).filter((x) => x.order === 2 && g.atoms[x.to].z === 8 && !g.atoms[x.to].charge) : [];
  return twos.length === 1 ? { one: 0, two: twos[0].to } : null;
}

const across = (b: Bond, id: number): number => (b.a1 === id ? b.a2 : b.a1);

/** An atom's plain lines to two metals and no other metal; null for any other atom. */
function twoMetals(doc: Doc, a: Atom): [Bond, Bond] | null {
  const on = doc.adj.get(a.id) ?? [];
  if (on.length < 2 || on.length > 8 || a.radical || a.multi || isMetalAtom(a)) return null;
  const lines = on.map((bid) => doc.bonds.get(bid)!).filter((b) => otherIsMetal(doc, b, a.id));
  if (lines.length !== 2 || across(lines[0], a.id) === across(lines[1], a.id)) return null;
  if (lines.some((b) => outsideValence(b) || b.order !== 1 || isWedge(b.display) || b.display === 'wavy')) return null;
  return [lines[0], lines[1]];
}

/** The lines of a carboxylate label, typed or contracted, that has two, drawn at none of its characters, each to a metal; null for any other atom. */
function carboxylateBridge(doc: Doc, a: Atom): [Bond, Bond] | null {
  const lines = a.label ? twoMetals(doc, a) : null;
  if (!lines || lines.some((b) => (b.a1 === a.id ? b.beginAttach : b.endAttach))) return null;
  // (one that only touches it, a hydrogen or ionic bond, is no line of its own)
  if (doc.adj.get(a.id)!.some((bid) => { const b = doc.bonds.get(bid)!; return !lines.includes(b) && b.display !== 'hydrogen' && b.display !== 'ionic'; })) return null;
  return carboxylateEnds(a) ? lines : null;
}

/** Another bridge with one bond to make and a pair to give, the Cl, OMe, NMe2, SPh, PPh2 or CN between two metals. */
function otherBridge(doc: Doc, a: Atom): [Bond, Bond] | null {
  const lines = a.charge ? null : twoMetals(doc, a);
  if (!lines || labelBridge(doc, a) || (a.label && carboxylateEnds(a))) return null;
  const others = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && !lines.includes(b)).map((b) => b.order);
  const g: MiniGraph | null = a.label ? atomLabelGraph(a, others.length + 1) : null, head = g?.atoms[0];
  if (a.label && (!g || !head || head.dummy || head.charge)) return null;
  const z = head?.z ?? a.z, inner = g ? g.bonds.filter((b) => b.a === 0 || b.b === 0).map((b) => b.order) : [], low = lowestValence(z);
  // (a carbon has no pair: only a cyanide's, whose N gives it)
  if (z === 6 && !(g && g.atoms.length === 2 && g.atoms[1].z === 7 && inner[0] === 3)) return null;
  return low !== undefined && low - valenceOfBonds([...others, ...inner], z) - (head?.hCount ?? 0) === 1 ? lines : null;
}

/** The ordinary bonds in a metal's label at its first atom: the two of AlMe2 and of AlMe2(THF), whose THF gives a pair, and none in Pd(PPh3)2. */
function labelShares(m: Atom): number {
  const g = m.label ? atomLabelGraph(m, 1) : null, less = g && givenPairs(g, m.label!, { ext: 1, charge: m.charge });
  return !g ? 0 : !less ? labelBondsAt(m) : less.bonds.reduce((t, b) => t + (b.a === 0 || b.b === 0 ? b.order : 0), less.atoms[0]?.hCount ?? 0);
}

/**
 * How many ordinary bonds a metal has besides those to the bridges: its other lines but the pairs given to it, the groups its label names, and its charge. An
 * atom on three metals or more, the O in the middle of Zn4O(OAc)6, is left out: it makes up what the bridges leave.
 */
function heldBy(doc: Doc, m: Atom, bridges: ReadonlyMap<number, unknown>): number {
  let n = m.charge + labelShares(m);
  for (const bid of doc.adj.get(m.id) ?? []) {
    const b = doc.bonds.get(bid)!, id = across(b, m.id), a = doc.atoms.get(id)!;
    if (bridges.has(id) || outsideValence(b) || isMetalAtom(a) || (doc.adj.get(id)!.length > 2 && doc.adj.get(id)!.filter((x) => otherIsMetal(doc, doc.bonds.get(x)!, id)).length > 2)) continue;
    if (nhcCarbon(doc, a, [b]) || fischerCarbon(doc, a, [b])) continue;
    const rest = (doc.adj.get(id) ?? []).map((x) => doc.bonds.get(x)!).filter((x) => x !== b && !outsideValence(x));
    // (the N of a ring drawn with a circle, typed or not: pyridine's gives a pair, pyrrolide's shares an electron, as Electron Count has it)
    if ((a.z === 7 || a.z === 15) && !a.charge && !a.radical && (!a.label || /^[NP]$/.test(a.label.trim())) && rest.length === 2 && rest.every((x) => x.order === 1.5)) { if (givesRingPair(doc, id)) n += b.order; continue; }
    if (a.label) { if (!labelGivesPair(doc, a, b)) n += b.order; continue; }
    // (an ether's O, a phosphine's P or a pyridine's N has all its bonds without this one; so has the carbon of a CO or an isocyanide)
    const sum = valenceOfBonds(rest.map((x) => x.order), a.z, a.charge);
    const end = a.z === 6 && rest.length === 1 && rest[0].order === 3 ? doc.atoms.get(across(rest[0], id))! : null;
    const pair = a.z === 6 ? !!end && (metalCarbonyl(doc, end) !== null || (end.z === 7 && doc.adj.get(end.id)!.length > 1)) : sum >= (lowestValence(a.z, a.charge) ?? Infinity) && givesLonePair(a.z, a.charge, sum, 0);
    if (!pair) n += b.order;
  }
  return n;
}

/**
 * The number of bonds and charges a metal of one usual state has: aluminum and the like three, zinc and the metals of group 2 two, sodium and
 * the like one. Null for the others, thallium, tin and mercury among them, whose bridges are shared out evenly.
 */
function usualState(doc: Doc, m: Atom): number | null {
  const z = metalZ(m);
  if (GROUP_13.has(z)) return z !== 81 || bondsAt(doc, m) >= 4 ? 3 : null;
  const group = groupNumber(z);
  return group === 1 || group === 2 ? group : z === 30 || z === 48 ? 2 : null;
}

/** The atoms joined to `from` by any line, or null when they are more than MOST_ATOMS. */
function joinedTo(doc: Doc, from: number): number[] | null {
  const seen = new Set([from]), list = [from];
  for (let i = 0; i < list.length; i++) for (const bid of doc.adj.get(list[i]) ?? []) { // bounded: each atom once, up to MOST_ATOMS
    const to = across(doc.bonds.get(bid)!, list[i]);
    if (seen.has(to)) continue;
    if (list.length >= MOST_ATOMS) return null;
    seen.add(to);
    list.push(to);
  }
  return list;
}

interface Bridge { id: number; /** The metals: the one with the ordinary bond first. */ ends: [number, number]; settled: boolean }

/**
 * The bridges that share metals with the carboxylate `start`, each with the metal of its ordinary bond first. The metals come as near as they can
 * to their usual states, and the others to one another's (the least sum of squares, found by turning bridges round along a way through the net).
 * Ways that are equally good are told apart by what is round the metals, never by the order anything was drawn in. Null for a net too large, and for one
 * whose aluminum would have more than three bonds however it is read.
 */
function settle(doc: Doc, start: number): Map<number, [number, number]> | null {
  const atoms = joinedTo(doc, start);
  if (!atoms) return null;
  // the net: bridges, and the metals they join
  const net = new Map<number, Bridge>(), near = new Map<number, Bridge[]>(), todo = [start];
  const add = (id: number, lines: [Bond, Bond]) => {
    const bridge: Bridge = { id, ends: [across(lines[0], id), across(lines[1], id)], settled: false };
    net.set(id, bridge);
    for (const m of bridge.ends) { if (!near.has(m)) { near.set(m, []); todo.push(m); } near.get(m)!.push(bridge); }
  };
  todo.pop();
  add(start, carboxylateBridge(doc, doc.atoms.get(start)!)!);
  for (let i = 0; i < todo.length; i++) for (const bid of doc.adj.get(todo[i])!) { // bounded: each metal once
    const id = across(doc.bonds.get(bid)!, todo[i]), a = doc.atoms.get(id)!, lines = net.has(id) ? null : carboxylateBridge(doc, a) ?? otherBridge(doc, a);
    if (!lines) continue;
    if (net.size >= MOST_BRIDGES) return null;
    add(id, lines);
  }
  const usual = new Map([...near.keys()].map((m) => [m, usualState(doc, doc.atoms.get(m)!)])), held = new Map([...near.keys()].map((m) => [m, heldBy(doc, doc.atoms.get(m)!, net)]));
  for (const b of net.values()) held.set(b.ends[0], held.get(b.ends[0])! + 1);
  // (a fourth bond to an aluminum last of all: the engine takes none)
  const cost = (m: number, n: number) => { const want = usual.get(m)!; return want === null ? n * n : (want === 3 && n > 3 ? 1e6 : 1000) * (n - want) ** 2; };
  /** What a metal gains or loses in cost by one bond more or fewer. */
  const step = (m: number, by: 1 | -1) => cost(m, held.get(m)! + by) - cost(m, held.get(m)!);
  /** The bridges to turn round to take a bond from one metal and give it to another. `not`: one not to go by. */
  const ways = (from: number, not?: Bridge) => {
    const via = new Map<number, Bridge>(), list = [from], seen = new Set(list);
    for (let i = 0; i < list.length; i++) for (const b of near.get(list[i])!) { // bounded: each metal once
      if (b === not || b.settled || b.ends[0] !== list[i] || seen.has(b.ends[1])) continue;
      seen.add(b.ends[1]);
      via.set(b.ends[1], b);
      list.push(b.ends[1]);
    }
    return { list, turn: (to: number) => { for (let m = to; m !== from;) { const b = via.get(m)!; m = b.ends[0]; b.ends.reverse(); } } };
  };
  const move = (from: number, to: number) => { if (from !== to) { held.set(from, held.get(from)! - 1); held.set(to, held.get(to)! + 1); } };
  // turned round while that brings the metals nearer: each time takes a whole number off the sum, and a net has few bridges
  for (let again = true, n = 0; again && n < MOST_BRIDGES * MOST_BRIDGES; n++) {
    again = false;
    for (const from of near.keys()) {
      const { list, turn } = ways(from), to = list.find((m) => m !== from && step(from, -1) + step(m, 1) < 0);
      if (to === undefined) continue;
      turn(to);
      move(from, to);
      again = true;
    }
  }
  if ([...near.keys()].some((m) => GROUP_13.has(metalZ(doc.atoms.get(m)!)) && held.get(m)! > 3)) return null;
  // Of the ways equally good, one by what is round each atom: ranks that start from the element, label and lines, and take in the neighbors' in turn
  const at = new Map(atoms.map((id, i) => [id, i]));
  const round = atoms.map((id) => doc.adj.get(id)!.map((bid) => { const b = doc.bonds.get(bid)!; return { to: at.get(across(b, id))!, line: `${b.order}${b.display}` }; }));
  const rankOf = (keys: string[]): number[] => { const order = new Map([...new Set(keys)].sort().map((k, i) => [k, i])); return keys.map((k) => order.get(k)!); };
  const digits = (n: number) => String(n).padStart(5, '0');
  let ranks = rankOf(atoms.map((id) => { const a = doc.atoms.get(id)!; const typed = a.label ? atomLabelGraph(a, 1) : null, bare = typed?.atoms.length === 1 && !typed.atoms[0].hCount && !typed.atoms[0].charge && !typed.atoms[0].dummy;
    // (Cl typed is the Cl drawn)
    return JSON.stringify([bare ? typed.atoms[0].z : a.z, bare ? '' : a.label ?? '', bare ? '' : a.group ?? '', a.charge, a.isotope ?? 0, a.radical ?? 0]); }));
  /** Which atoms' ranks can still change: all of them first, then those of the net alone. */
  let still = (_: number) => true;
  const refine = () => {
    for (let kinds = new Set(ranks).size, n = 0; n < MOST_ROUNDS; n++) { // bounded: MOST_ROUNDS
      ranks = rankOf(ranks.map((r, i) => {
        if (!still(i)) return digits(r);
        // (a settled bridge's line that is its ordinary bond is marked, seen from either end)
        const has = (p: number, q: number) => { const b = net.get(atoms[p]); return !!b?.settled && b.ends[0] === atoms[q]; };
        return `${digits(r)}|${round[i].map((x) => `${digits(ranks[x.to])}${x.line}${has(i, x.to) || has(x.to, i) ? '+' : ''}`).sort().join()}`;
      }));
      const now = new Set(ranks).size;
      if (now === kinds) break;
      kinds = now;
    }
    still = (i) => net.has(atoms[i]) || near.has(atoms[i]);
  };
  const rank = (id: number) => ranks[at.get(id)!];
  for (let left = [...net.values()]; left.length; left = left.filter((b) => !b.settled)) { // bounded: each turn settles one
    refine();
    const b = left.reduce((p, q) => (rank(q.id) < rank(p.id) ? q : p));
    const [x, l] = b.ends;
    // turned round where the other metal comes first and an equally good way has the bond there: the bridges beyond take it round a
    // ring back to this metal, or from a metal `from` that can do with one fewer to a metal `to` that can do with one more
    if (rank(l) < rank(x)) {
      const beyond = ways(l, b);
      if (beyond.list.includes(x)) { beyond.turn(x); b.ends.reverse(); } else for (const from of near.keys()) {
        const before = ways(from, b), to = before.list.includes(x) ? beyond.list.find((m) => m !== from && step(from, -1) + step(m, 1) === 0) : undefined;
        if (to === undefined) continue;
        before.turn(x);
        beyond.turn(to);
        b.ends.reverse();
        move(from, to);
        break;
      }
    }
    b.settled = true;
  }
  return new Map([...net.values()].map((b) => [b.id, b.ends]));
}

const nets = new WeakMap<Doc, { stamp: string; of: Map<number, [number, number] | null> }>();

/**
 * The line of a bridge between two metals that is its ordinary bond, where a carboxylate label is among the bridges that share those
 * metals; the other line gives a lone pair. Undefined for any other atom, and where the net is too large or can't be settled: each line is
 * then read by itself.
 */
export function ordinaryBridge(doc: Doc, a: Atom): Bond | undefined {
  const lines = twoMetals(doc, a);
  if (!lines) return undefined;
  const stamp = `${doc.stamp}/${nicknameVersion}`;
  let kept = nets.get(doc);
  if (kept?.stamp !== stamp) nets.set(doc, kept = { stamp, of: new Map() });
  if (!kept.of.has(a.id)) {
    const start = nearCarboxylate(doc, a);
    const got = start === null ? null : settle(doc, start);
    if (got) for (const [id, ends] of got) kept.of.set(id, ends);
    if (!kept.of.has(a.id)) kept.of.set(a.id, null);
  }
  const ends = kept.of.get(a.id);
  return ends ? lines.find((b) => across(b, a.id) === ends[0]) : undefined;
}

/** The nearest carboxylate among the bridges that share metals with this one, itself first; null where there is none, or they are too many. */
function nearCarboxylate(doc: Doc, a: Atom): number | null {
  if (carboxylateBridge(doc, a)) return a.id;
  const seen = new Set([a.id]), list = otherBridge(doc, a) ? [a] : [];
  for (let i = 0; i < list.length; i++) { // bounded: up to MOST_BRIDGES
    for (const line of twoMetals(doc, list[i])!) for (const bid of doc.adj.get(across(line, list[i].id))!) {
      const id = across(doc.bonds.get(bid)!, across(line, list[i].id));
      if (seen.has(id)) continue;
      seen.add(id);
      const other = doc.atoms.get(id)!;
      if (carboxylateBridge(doc, other)) return id;
      if (!otherBridge(doc, other)) continue;
      if (list.length >= MOST_BRIDGES) return null;
      list.push(other);
    }
  }
  return null;
}
