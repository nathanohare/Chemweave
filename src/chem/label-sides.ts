// A label with different groups on its atom, CMe(OH) or P(O)Ph between two bonds or CMeEt on one: its text doesn't say which group is on
// which side, so a wedge from it shows no R or S. Files, the engine, Check Structure and Expand Label all ask here.

import { isMetalAtom, isOxideBond, joinValence, otherIsMetal, outsideValence, oxideStart, type Atom, type Bond, type Doc } from '../model';
import { aromaticBondInRing } from './aromatic';
import { labelBridge } from './diatomic-bridge';
import { implicitHydrogens, isMetal, valenceOfBonds } from './elements';
import { labelGivesPair } from './given-pairs';
import { labelMarksGoTo, withLabelCharge } from './label-own-marks';
import { atomLabelGraph, groupBeyondText, groupForm, isCarbonylLabel, kekulize, labelGraph, labelJoinAt, readAsWritten, type MiniGraph, type StereoRef } from './labels';
import { joinsLater, laterJoinValence, noPairAt, pairAfterFirst } from './later-joins';
import { wedgeEnd } from './stereo';

/** Tin and lead are metals here, but have four groups round them and an R or S as silicon does, their hydrogens left unsaid. */
const TETRAHEDRAL_METALS: ReadonlySet<number> = new Set([50, 82]);

/** Whether putting a list in ascending order takes an odd number of swaps; null where two are equal. */
function oddOrder(list: number[]): boolean | null {
  let swaps = 0;
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) { if (list[i] === list[k]) return null; if (list[i] > list[k]) swaps++; }
  return swaps % 2 === 1;
}

/** Groups of more atoms than this, or alike for more rounds, aren't compared: they are taken as different. A file can hold a group of any size. */
const MOST_ATOMS = 500, MOST_ROUNDS = 64, MOST_PICKS = 200;

/** A label's graph with the hydrogens written as atoms, C([H])([H])C, counted on the atom they are on, as CC has them; not those on atom `at`, nor atom `at` or `other` itself, nor a D. `now`: each atom's place in it. */
function foldHydrogens(g: MiniGraph, at: number, other?: number): { g: MiniGraph; now: (k: number) => number } {
  const deg = g.atoms.map(() => 0), sum = g.atoms.map(() => 0), more = g.atoms.map(() => 0), to = new Map<number, number>();
  for (const b of kekulize(g)) for (const k of [b.a, b.b]) { deg[k]++; sum[k] += b.order; }
  for (const b of g.bonds) for (const [h, k] of [[b.a, b.b], [b.b, b.a]]) {
    const x = g.atoms[h];
    if (x.z === 1 && h !== at && h !== other && !x.iso && !x.charge && !x.rad && !x.dummy && deg[h] === 1 && b.order === 1 && k !== at && g.atoms[k].z !== 1) { to.set(h, k); more[k]++; }
  }
  if (!to.size) return { g, now: (k) => k };
  const gone = new Set([...to.keys()].flatMap((h) => g.atoms[h].sid ?? [])), ref = (x: StereoRef): StereoRef => (typeof x === 'number' && gone.has(x) ? 'H' : x);
  const kept = g.atoms.map((_, k) => k).filter((k) => !to.has(k)), now = new Map(kept.map((k, i) => [k, i]));
  const atoms = kept.map((k) => {
    const a = g.atoms[k], h = more[k] ? { hCount: (a.hCount ?? implicitHydrogens(a.z, sum[k], a.charge)) + more[k] } : {};
    return { ...a, ...h, ...(a.chiral ? { chiral: { ...a.chiral, ref: a.chiral.ref.map(ref) } } : {}), ...(a.dbl ? { dbl: a.dbl.map((d) => ({ ...d, mine: ref(d.mine), theirs: ref(d.theirs) })) } : {}) };
  });
  const bonds = g.bonds.filter((b) => !to.has(b.a) && !to.has(b.b)).map((b) => ({ ...b, a: now.get(b.a)!, b: now.get(b.b)! }));
  return { g: { atoms, bonds }, now: (k) => now.get(k) ?? -1 };
}

/** The atom next to `from` on the shortest way to `to`, or -1. */
function towards(g: MiniGraph, from: number, to: number): number {
  const near = g.atoms.map(() => [] as number[]), via = new Map([[to, -1]]), queue = [to];
  for (const b of g.bonds) { near[b.a].push(b.b); near[b.b].push(b.a); }
  for (const k of queue) for (const n of near[k]) if (!via.has(n)) { via.set(n, k); queue.push(n); }
  return via.get(from) ?? -1;
}

/**
 * Do the bonds drawn to a label (`drawn` of them, one or two) leave open which side its groups are on? With two bonds, where two different
 * groups are on its first atom, CMe(OH); with one, where all on it differ and it can be a stereocenter, CMeEt with its hydrogen. Two alike,
 * CMe2 or SO2, make no stereocenter, and an atom whose own stereo the label gives has its sides said. `g` has the label's own charge in it.
 * `radical`: its first atom has an odd electron; `gives`: it gives its lone pair to a drawn dative bond. `end`: for a label with a bond at
 * each end, CMe(OH)CH2, the atom asked about and the one at its other end: the way to that one is a side the drawing shows. `shared`: an =O and
 * an O⁻ on it, which share the charge, are taken as alike, the two O of PO2⁻.
 */
export function hasTwoSides(whole: MiniGraph, drawn = 2, own: { radical?: boolean; gives?: boolean; end?: { at: number; other: number }; shared?: boolean; /** Later atoms with a bond to the drawing, and what it is to. */ joined?: ReadonlyMap<number, string> } = {}): boolean {
  const from = own.end?.at ?? 0;
  if (whole.atoms.length < 3 || whole.atoms[from].dummy || whole.atoms[from].chiral) return false;
  const { g, now } = whole.atoms.length > MOST_ATOMS ? { g: whole, now: (k: number) => k } : foldHydrogens(whole, from, own.end?.other);
  const at = now(from), head = g.atoms[at];
  const link = own.end ? towards(g, at, now(own.end.other)) : -1;
  // (a written hydrogen is none of the groups, as the file writer has it; a D is one)
  const isGroup = (k: number): boolean => k !== link && (g.atoms[k].z !== 1 || !!g.atoms[k].iso);
  // (a metal's hydrides are four or more round it with the rest, PdHMeCl)
  const hydrides = (head.hCount ?? 0) + g.bonds.filter((b) => { const k = b.a === at ? b.b : b.b === at ? b.a : -1; return k >= 0 && g.atoms[k].z === 1 && !g.atoms[k].iso; }).length;
  const many = g.atoms.length > MOST_ATOMS ? g.bonds.filter((b) => (b.a === at && isGroup(b.b)) || (b.b === at && isGroup(b.a))).length : 0;
  if (many) return many > 1 && !(isMetal(head.z) && many + hydrides + drawn !== 4);
  // (alternating ring bonds and hydrogens as the bonds leave them, so an aromatic spelling is its Kekulé one)
  const { kind: form, nb: next } = groupForm(g), groups = next[at].filter((n) => isGroup(n.to));
  if (groups.length < 2) return false;
  if (isMetal(head.z) && !TETRAHEDRAL_METALS.has(head.z)) {
    // (a metal's wedge shows an R or S where it has four groups; one with more is drawn in space, which stays, and one with three is flat)
    if (groups.length + hydrides + drawn !== 4) return false;
  } else if (drawn === 1) {
    // (a flat C, or one with a charge or an odd electron, has no sides; nor has an N or B with three bonds, NMeEt, or a double one, NO2; nor an O or halogen)
    const flat = groups.some((n) => n.order !== 1);
    if (flat && [14, 32, 50, 82].includes(head.z)) return false;
    if (head.z === 6 && (flat || head.charge || own.radical)) return false;
    if (head.z < 14 && head.z !== 6 && (flat || !((head.z === 7 && (head.charge > 0 || own.gives)) || (head.z === 5 && head.charge < 0)))) return false;
  }
  // (alike groups get the same number however each is written, Me and CH3 or CH(OH)Me and CHMe(OH): numbered by what is round each atom, round by
  // round, until no more of them differ. One number for each word, whichever part of the label it is asked for)
  const ids = new Map<string, number>(), id = (word: string): number => { if (!ids.has(word)) ids.set(word, ids.size); return ids.get(word)!; };
  const twin = (n: { to: number; order: number }): boolean => !!own.shared && next[n.to].length === 1 && !g.atoms[n.to].hCount && (n.order === 2 ? !g.atoms[n.to].charge : n.order === 1 && g.atoms[n.to].charge === -1);
  const twins = new Set(groups.filter(twin).map((n) => n.to));
  const order = (k: number, n: { to: number; order: number; ring: boolean }): string => (n.ring ? 'ring' : twins.has(n.to) || twins.has(k) ? 'shared' : String(n.order));
  const all = g.atoms.map((_, k) => k).filter((k) => k !== at), joined = new Map([...(own.joined ?? [])].map(([k, to]) => [now(k), to]));
  let settled = true;
  const settle = (from: readonly number[], part: readonly number[]): number[] => {
    let kind = [...from], kinds = new Set(part.map((k) => kind[k])).size;
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const was = kind;
      kind = [...was];
      for (const k of part) kind[k] = id(`${was[k]}|${next[k].map((n) => `${order(k, n)}:${was[n.to]}`).sort().join()}`);
      const now = new Set(part.map((k) => kind[k])).size;
      if (now === kinds) return kind;
      kinds = now;
    }
    settled = false;
    return kind;
  };
  const bySid = new Map(g.atoms.flatMap((a, k) => (a.sid === undefined ? [] : [[a.sid, k] as const])));
  const others = (end: number, other: number): number[] => next[end].filter((x) => x.to !== other).map((x) => x.to);
  /** The marks left out, which tell nothing apart, and those tried the other way round. */
  const dropped = new Set<number>(), flipped = new Set<number>();
  // (then by the stereo a contracted group keeps, an (R) and an (S) sec-butyl or an E and a Z alkene: told by the numbers of what is round it. Again
  // while that tells more apart, for a center that only others' stereo makes one)
  const withStereo = (from: number[], part: readonly number[]): number[] => {
    let kind = from;
    const count = (): number => new Set(part.map((k) => kind[k])).size;
    for (let n = 0, had = -1; n < MOST_ROUNDS && settled && count() !== had; n++) {
      had = count();
      const was = kind, rank = (r: StereoRef): number => (typeof r === 'number' ? was[bySid.get(r) ?? at] : r === 'H' ? -1 : -2);
      const words = [...was];
      for (const k of part) {
        const a = g.atoms[k];
        let word = String(was[k]);
        if (a.chiral && !dropped.has(k)) { const odd = oddOrder(a.chiral.ref.map(rank)); if (odd !== null) word += odd === (a.chiral.at === '@') !== flipped.has(k) ? '@' : '@@'; }
        if (!dropped.has(k)) for (const d of a.dbl ?? []) {
          // (the side of the higher-numbered neighbor at each end, whichever the mark names)
          // (two alike at one end, =CMe2, make no E or Z, whatever marks are written)
          const top = (end: number, other: number, ref: StereoRef): boolean => others(end, other).every((x) => was[x] <= rank(ref));
          const alike = (end: number, other: number): boolean => { const two = others(end, other); return two.length === 2 && was[two[0]] === was[two[1]]; };
          const to = bySid.get(d.to);
          if (to !== undefined && !alike(k, to) && !alike(to, k)) word += d.same === (top(k, to, d.mine) === top(to, k, d.theirs)) !== flipped.has(k) ? 'Z' : 'E';
        }
        words[k] = id(word);
      }
      kind = settle(words, part);
    }
    return kind;
  };
  const plain = settle(g.atoms.map((a, k) => id(k === at ? 'label' : `${twins.has(k) ? `shared${a.z}:${a.iso ?? 0}` : form[k]}:${a.dummy ? a.generic ?? '*' : ''}:${a.rad ?? 0}${joined.has(k) ? `:joined ${joined.get(k)!}` : ''}`)), all);
  // (first out: the mark at a center with two groups that are alike and have no marks of their own, at CHMe2. It tells nothing, nor then does one
  // at the CH(CHMe2)2 it is in)
  const marks = new Set(g.atoms.flatMap((a, k) => (a.chiral || a.dbl?.length ? [k] : [])));
  const unmarked = (from: number, not: number): boolean => {
    const seen = new Set([not, from]), queue = [from];
    for (const k of queue) {
      if (marks.has(k) && !dropped.has(k)) return false;
      for (const x of next[k]) if (!seen.has(x.to)) { seen.add(x.to); queue.push(x.to); }
    }
    return true;
  };
  for (let had = -1, n = 0; n < MOST_ROUNDS && had !== dropped.size; n++) {
    had = dropped.size;
    for (const k of marks) if (g.atoms[k].chiral && !g.atoms[k].dbl?.length && !dropped.has(k)) {
      const round = next[k].map((x) => x.to), two = round.filter((x, a) => round.some((y, b) => a !== b && plain[x] === plain[y]));
      if (two.length > 1 && two.filter((x) => unmarked(x, k)).some((x, a, clear) => clear.some((y, b) => a !== b && plain[x] === plain[y]))) dropped.add(k);
    }
  }
  const kind = withStereo(plain, all);
  const keys = groups.map((n) => `${order(at, n)}:${kind[n.to]}`);
  if (!settled) return true;
  // (and by the stereo between two centers of a ring that is the same both ways round, cis and trans 4-methylcyclohexyl: each way round is numbered
  // first in turn, and the ways compared. Not for two groups that are one ring)
  let picks = 0;
  /** The neighbors that a mark at atom k sets apart, by the two atoms or more at each place it does. */
  const marked = (k: number): number[][] => {
    const a = g.atoms[k];
    if (dropped.has(k)) return [];
    return [...(a.chiral ? [a.chiral.ref.flatMap((x) => (typeof x === 'number' ? bySid.get(x) ?? [] : []))] : []),
      ...(a.dbl ?? []).flatMap((d) => { const to = bySid.get(d.to); return to === undefined ? [] : [others(k, to), others(to, k)]; })];
  };
  const tiedAt = (k: number, from: readonly number[]): number[] => marked(k).flatMap((two) => two.filter((x, i) => two.some((y, j) => j !== i && from[y] === from[x])).map((x) => from[x]));
  const ways = (from: number[], part: readonly number[]): string => {
    const tied = Math.min(...part.flatMap((k) => tiedAt(k, from)));
    if (!Number.isFinite(tied) || picks > MOST_PICKS) return part.map((k) => from[k]).sort((x, y) => x - y).join();
    let best = '';
    for (const k of part) if (from[k] === tied && picks <= MOST_PICKS) {
      picks++;
      const one = ways(withStereo(settle(from.map((x, i) => (i === k ? id(`${x} first`) : x)), part), part), part);
      if (!best || one < best) best = one;
    }
    return best;
  };
  /** The ways of a part without the marks that say nothing, one at CHMe2: the same with the mark the other way round. */
  const waysOf = (part: readonly number[]): string => {
    let said = ways(kind, part);
    for (const k of part) if (tiedAt(k, kind).length && picks <= MOST_PICKS) {
      const both = [k, ...(g.atoms[k].dbl ?? []).flatMap((d) => bySid.get(d.to) ?? [])];
      for (const x of both) flipped.add(x);
      const other = ways(kind, part);
      flipped.clear();
      if (other !== said) continue;
      for (const x of both) dropped.add(x);
      said = ways(kind, part);
    }
    return said;
  };
  const parts = groups.map((n) => { const seen = new Set([at, n.to]), queue = [n.to]; for (const k of queue) for (const x of next[k]) if (!seen.has(x.to)) { seen.add(x.to); queue.push(x.to); } return queue; });
  const same = (i: number): number[] => keys.flatMap((x, j) => (x === keys[i] ? [j] : [])), alone = (i: number): boolean => !groups.some((n, j) => j !== i && parts[i].includes(n.to));
  const told = keys.map((key, i) => (same(i).length > 1 && same(i).some((j) => parts[j].some((k) => g.atoms[k].chiral || g.atoms[k].dbl?.length)) && same(i).every(alone) ? `${key}/${waysOf(parts[i])}` : key));
  if (!settled) return true;
  // (too many ways to try: as the numbers say, alike)
  if (picks > MOST_PICKS) keys.forEach((key, i) => { told[i] = key; });
  const different = new Set(told).size;
  return drawn === 1 ? different === groups.length : different > 1;
}

/** A bond's order as a file has it: a 1½ bond in no ring can't be aromatic, and is written as single. */
const orderOf = (doc: Doc, b: Bond): number => (b.order === 1.5 && !aromaticBondInRing(doc, b.id) ? 1 : b.order);

/** The wedges and hashes from a label with different groups on its atom, on one bond or between two: the ones that show no R or S. */
export function unsaidWedges(doc: Doc, a: Atom | undefined, given?: MiniGraph | null, shared = false): number[] {
  if (!a?.label) return [];
  const { id, label } = a, near = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  const wedges = near.filter((b) => !outsideValence(b) && wedgeEnd(doc, b)?.at === id);
  if (!wedges.length) return [];
  // (a hydrogen bond or a metal's dative bond to it says nothing of its sides, nor does a plain line it gives a metal its lone pair along take its valence)
  const all = near.filter((b) => !outsideValence(b)), kekule = new Map(all.map((x) => [x.id, orderOf(doc, x)])), pair = new Set(all.filter((b) => labelGivesPair(doc, a, b, { files: true, kekule })));
  const own = valenceOfBonds(all.filter((b) => !pair.has(b)).map((b) => orderOf(doc, b)));
  const bridge = labelBridge(doc, a);
  if (bridge) {
    // (a bond at each end, CMe(OH)CH2: each wedge is asked about at the end it is drawn to)
    const g = given ?? bridge.graph;
    return wedges.filter((b) => hasTwoSides(g, 2, { shared, end: b.id === bridge.second ? { at: bridge.at, other: 0 } : { at: 0, other: bridge.at } })).map((b) => b.id);
  }
  // (nor does one drawn to a later atom of the label, the O of CMe(OH); a contracted group's too, where it is the label as written)
  const text = !a.group || ((g) => !!g && readAsWritten(labelGraph(label, own, near.length), g))(atomLabelGraph(a, own));
  const bonds = text ? all.filter((b) => !joinsLater(doc, id, label, own, b)) : all;
  // (a lone pair given to its boron or metal is a side the drawing shows too: H3N→BMeEt, H3N→AlMeEt)
  // (one drawn to any letter of its first atom, the l of AlMeEt; not to a later atom)
  const atFirst = (ch: number | undefined): boolean => !ch || !text || !labelJoinAt(label, own, ch, 0, false).k;
  const taken = near.filter((b) => b.display === 'dative' && b.a2 === id && atFirst(b.endAttach)).length;
  const out = wedges.filter((b) => bonds.includes(b)).map((b) => b.id);
  if (!out.length || bonds.length > 2) return [];
  const ext = valenceOfBonds(bonds.filter((b) => !pair.has(b)).map((b) => orderOf(doc, b))), read = given ?? atomLabelGraph(a, ext);
  if (!read) return [];
  const g = a.charge ? withLabelCharge(read, label, a.charge, ext) : read, z = g.atoms[0].z;
  // (tin and lead with one more than their four are drawn in space, as other metals with five are)
  if (taken && TETRAHEDRAL_METALS.has(z)) return [];
  const drawn = bonds.length + (z === 5 || isMetal(z) ? taken : 0);
  if (drawn > 2) return [];
  const radical = !!a.radical && labelMarksGoTo(a.z, z, a.group ? null : label, 'radical');
  // (one of two alike groups with a bond of its own to the drawing, the O of C(CH2OH)CH2OH on a boron, is not the other)
  const joined = new Map(text ? near.flatMap((b): [number, string][] => {
    const k = b.display === 'dative' && b.a1 === id ? arrowStart(doc, b) : joinsLater(doc, id, label, own, b) ? labelJoinAt(label, own, (b.a1 === id ? b.beginAttach : b.endAttach)!, joinValence(b), false).k : 0;
    const to = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
    // (with what is on it: BF3 and BCl3 drawn out are two different ends)
    // (by the atom each is joined through, so that an F typed as a label is the F drawn as an atom, and without its hydrogens, drawn or not)
    const on = k && !to.label ? (doc.adj.get(to.id) ?? []).slice(0, 16).flatMap((bid) => {
      const x = doc.bonds.get(bid)!, far = doc.atoms.get(x.a1 === to.id ? x.a2 : x.a1)!;
      const z = far.label ? atomLabelGraph(far, x.order)?.atoms[0]?.z ?? far.label : far.z;
      return far === a || z === 1 ? [] : [`${x.order}/${z}`];
    }).sort().join() : '';
    return k ? [[k, `${to.label ?? ''} ${to.z} ${on}`]] : [];
  }) : []);
  return hasTwoSides(g, drawn, { shared, radical, joined, gives: near.some((b) => b.display === 'dative' && b.a1 === id && atFirst(b.beginAttach)) }) ? out : [];
}

/** What Check Structure says of the wedges from a label that show no R or S; null where it has none. */
export function wedgeNote(doc: Doc, a: Atom): string | null {
  if (!unsaidWedges(doc, a).length) return null;
  return unsaidWedges(doc, a, null, true).length ? UNSAID_WEDGE : ALIKE_WEDGE;
}

/** Of one with two groups that are the same but for the charge they share, PO2⁻ or PO3H⁻. */
export const ALIKE_WEDGE = "Two groups on this label's atom are alike, since they share its charge, so its wedge or hash shows no R or S. Draw a plain bond instead.";

/** Of any other. */
export const UNSAID_WEDGE = 'This label has different groups on its atom and does not say which side each is on, so its wedge or hash shows no R or S. Draw the groups out to show one.';

/**
 * Which atom of its label a dative bond from it starts from, where the label has other bonds too: the one it is drawn at, or, drawn at none or at
 * a carbon with no pair (either C of CH2CH2OH), the one that has a pair to give (pairAfterFirst); 0 for its first. Every reader of a drawing asks this
 * (metalEnds tells it for a label with dative bonds only). `say`: told when several different atoms could give the pair.
 */
export function arrowStart(doc: Doc, b: Bond, say?: { several?: boolean }): number {
  const a = doc.atoms.get(b.a1);
  // (nor for a label with more bonds than any can have: read again for each of thousands of them, a damaged file would stall)
  if (b.display !== 'dative' || !a?.label || groupBeyondText(a) || isMetalAtom(a) || isCarbonylLabel(a.label) || doc.degree(a.id) > 16) return 0;
  if (!b.beginAttach && isOxideBond(doc, b)) return oxideStart(doc, b);
  const others = (doc.adj.get(a.id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => !outsideValence(x));
  const own = valenceOfBonds(others.map((x) => orderOf(doc, x)));
  const drawnAt = b.beginAttach ? labelJoinAt(a.label, own, b.beginAttach, 0, otherIsMetal(doc, b, a.id)).k ?? 0 : 0;
  if (!others.length) return drawnAt;
  const bridge = labelBridge(doc, a), taken = new Map<number, number>();
  let first = own;
  if (bridge) for (const x of others) taken.set(x.id === bridge.second ? bridge.at : 0, joinValence(x));
  else taken.set(0, first = own - laterJoinValence(doc, a.id, a.label, own, undefined, taken));
  const read = bridge?.graph ?? atomLabelGraph(a, first), g = read && withLabelCharge(read, a.label, a.charge, first);
  if (!g) return drawnAt;
  // (as drawn where no atom has a pair, CH2CH2Ph)
  return drawnAt && !noPairAt(g, drawnAt) ? drawnAt : pairAfterFirst(g, taken, say) || (g.atoms[0].z === 6 ? drawnAt : 0);
}
