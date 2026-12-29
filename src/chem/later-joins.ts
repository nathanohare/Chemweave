// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { isDiazoAnion } from './typed-charge';
import { isMetalAtom, isOxideBond, isWedge, joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { NICKNAMES, atomLabelGraph, groupBeyondText, isAcylFirst, isCarbonylLabel, labelDonates, labelGraph, labelJoinAt, laterAtom, saltAnionAt, wholeLabel, type MiniGraph } from './labels';
import { metalZ, pairsWanted } from './metal-bonds';
import { GROUP_13, isMetal, lowestValence, maxValence, valenceOfBonds } from './elements';

/** Does this bond, one of label `id`'s, join a later atom of the label? `own`: the label's valence from its bonds. A metal's line is left as it was. */
export function joinsLater(doc: Doc, id: number, label: string, own: number, b: Bond): boolean {
  if (outsideValence(b) || otherIsMetal(doc, b, id)) return false;
  const at = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
  return !!at && !!labelJoinAt(label, own, at, joinValence(b), false).k;
}

/**
 * The valence that bonds drawn to a later atom of a label take (the =O at the P of C(O)P(CH3)2,
 * labelAtomAt): it is that atom's, so the label is read with only the rest on its first atom, or the
 * first atom has no room left for its own groups. `own`: the label's valence from its bonds; `keep`:
 * which bonds count. A metal's line to a later metal (a Pd–Pt bond at the Pt of NH3PtCl) is that
 * metal's too; one to any other atom is left as it was (to a later N or O it is a lone pair given,
 * labelJoinAt). `at`, when given, is filled with the valence each later atom takes, by the atoms of the
 * label read without these bonds. `takesOf`: the valence a bond takes, when it is about to be another than drawn.
 */
export function laterJoinValence(doc: Doc, id: number, label: string, own: number, keep: (b: Bond) => boolean = () => true, at: Map<number, number> = new Map(), takesOf: (b: Bond) => number = joinValence): number {
  let later = 0;
  const met: { ch: number; takes: number; toMetal: boolean; k: number }[] = [];
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (!b || !keep(b) || outsideValence(b)) continue;
    const ch = b.a1 === id ? b.beginAttach : b.a2 === id ? b.endAttach : undefined;
    if (!ch) continue;
    const takes = takesOf(b), toMetal = otherIsMetal(doc, b, id);
    const j = labelJoinAt(label, own, ch, takes, toMetal);
    if (!j.k || j.gives || (toMetal && !isMetal(labelGraph(label, own)?.atoms[j.k].z ?? 0))) continue;
    later += takes;
    met.push({ ch, takes, toMetal, k: j.k });
  }
  later = Math.min(later, own);
  for (const m of met) {
    const k = laterAtom(label, own, own - later, m.ch, m.takes, m.toMetal);
    if (k !== null) at.set(k, (at.get(k) ?? 0) + m.takes);
  }
  return later;
}

/** Elements whose atom, full with the label's own bonds and hydrogens, gives a metal its lone pair (N, O, P, S, Se, Te). */
const DONORS = new Set([7, 8, 15, 16, 34, 52]);

/** The bonds an atom of a label has in it, its written hydrogens included. */
const filled = (g: MiniGraph, k: number): number =>
  valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), g.atoms[k].z) + (g.atoms[k].hCount ?? 0);

/**
 * Do the bonds drawn to later atoms of a label (`at`, laterJoinValence; the label itself read with `own`) leave each of them within its
 * valence, all together? Only the atoms that take more than they do now (`now`): one that is over it already is not the new bond's doing.
 */
export function laterFits(label: string, own: number, at: Map<number, number>, now: Map<number, number>): boolean {
  const g = at.size ? labelGraph(label, own) : null;
  return !g || [...at].every(([k, takes]) => { if (takes <= (now.get(k) ?? 0)) return true; const x = g.atoms[k], max = x && maxValence(x.z, x.charge); return max === undefined || filled(g, k) + takes <= max + 1e-6; });
}

/** Does every bond drawn to a later atom of a label still meet it with the valence it is about to take (`takesOf`)? A double bond doesn't at the CH2 of SCH2. */
export const laterKept = (doc: Doc, id: number, label: string, own: number, takesOf: (b: Bond) => number): boolean =>
  (doc.adj.get(id) ?? []).every((bid) => {
    const b = doc.bonds.get(bid), ch = b?.a1 === id ? b.beginAttach : b?.endAttach;
    if (!b || !ch || outsideValence(b)) return true;
    const was = joinValence(b), takes = takesOf(b), toMetal = otherIsMetal(doc, b, id);
    return takes <= was || !labelJoinAt(label, own - takes + was, ch, was, toMetal).k || !!labelJoinAt(label, own, ch, takes, toMetal).k;
  });

/** Is this atom, or a label such as BF3 or Ph3B, a boron that takes a pair? */
const isBoron = (doc: Doc, id: number): boolean => { const a = doc.atoms.get(id)!; return a.label ? !!labelGraph(a.label, 0)?.atoms.some((x) => x.z === 5) : a.z === 5; };

/** A label's bonds as the elements and order of each, to tell two readings of it apart (HSO4 as a sulfate or as a chain of O). */
const skeleton = (g: MiniGraph): string =>
  g.bonds.map((b) => [g.atoms[b.a].z, g.atoms[b.b].z].sort((x, y) => x - y).join('-') + ':' + b.order).sort().join();

/** Whether atoms of a label that look alike close by differ somewhere farther out, as the two N of O2NC6H4N=NPh do. */
function differFarther(g: MiniGraph, atoms: number[]): boolean {
  const near: [number, number][][] = g.atoms.map(() => []);
  for (const b of g.bonds) { near[b.a].push([b.b, b.order]); near[b.b].push([b.a, b.order]); }
  // (each atom's kind, told apart by its neighbors' kinds one bond farther each time, until no more kinds appear)
  let kinds: number[] = g.atoms.map(() => 0), count = 0;
  // bounded: by the atoms of a label, and by 200 bonds' distance
  for (let n = 0; n <= Math.min(g.atoms.length, 200); n++) {
    const seen = new Map<string, number>();
    const next: number[] = g.atoms.map((a, i) => {
      const key = `${kinds[i]}|${n ? near[i].map(([to, order]) => `${order}:${kinds[to]}`).sort().join() : `${a.z}/${a.charge}/${a.hCount ?? Math.max(0, (lowestValence(a.z) ?? 0) - filled(g, i))}/${a.aromatic ? 1 : 0}`}`;
      if (!seen.has(key)) seen.set(key, seen.size);
      return seen.get(key)!;
    });
    kinds = next;
    if (n && seen.size === count) break;
    count = seen.size;
  }
  return atoms.some((i) => kinds[i] !== kinds[atoms[0]]);
}

/** The most dative bonds from one label looked at as an oxide's: each look goes through them all, and no label has pairs for more. */
const MOST_OXIDES = 12;

/**
 * The two oxygens of a label that is a carboxylate, by its atoms as the label is read with that charge: `one`, the singly bonded one, by which it
 * joins, and `two`, the C=O's; the 0 and 2 of O2CMe, 0 and 3 of OAc. Null for anything else, for a − that could be another oxygen's, O2CCO2 or
 * OCO2, and for a − beside a label written from its carbon, CH3COO, which is read by its first atom.
 */
export function carboxylateEnds(a: Atom): { one: number; two: number } | null {
  if (a.charge && a.charge !== -1) return null;
  const g = atomLabelGraph(a.charge ? a : { label: a.label, group: a.group }, a.charge ? 0 : 1);
  if (!g) return null;
  const near = bondsOfEach(g), single = (k: number) => g.atoms[k].z === 8 && !g.atoms[k].hCount && near[k].length === 1 && near[k][0].order === 1;
  const ends = a.charge ? g.atoms.flatMap((x, k) => (x.z === 8 && near[k].length === 1 && near[k][0].order === 1 ? [k] : [])) : [0];
  if (ends.length !== 1 || ends[0] || !single(0) || (!a.charge && g.atoms[0].charge)) return null;
  const c = near[ends[0]][0].to, twos = g.atoms[c].z === 6 ? near[c].filter((x) => x.order === 2 && g.atoms[x.to].z === 8 && !g.atoms[x.to].charge) : [];
  return twos.length === 1 ? { one: ends[0], two: twos[0].to } : null;
}

/** The most bridging carboxylates read together (ordinaryLine): a larger net of them goes by the lines as drawn. */
const MOST_BRIDGES = 200;

/**
 * Of a carboxylate's two lines to metals, the one that is its ordinary bond; the other metal is given the C=O's pair. An aluminum or
 * the like with four bonds is given a pair for each past its three (pairsWanted), and has an ordinary bond to the rest: the two acetates of
 * [Me2Al(μ-OAc)]2 give one to each Al. Other metals share them out evenly, one and one to each of Pd2(OAc)2. So all the carboxylates
 * that share metals are read together, whichever line was drawn first; that decides only between two metals alike.
 */
function ordinaryLine(doc: Doc, a: Atom, lines: readonly Bond[]): Bond {
  const metal = (b: Bond, id: number) => (b.a1 === id ? b.a2 : b.a1), z = (m: number) => metalZ(doc.atoms.get(m)!);
  const fixed = (m: number) => GROUP_13.has(z(m));
  // (begun with the metal that has fewer bonds, or is the lighter)
  const ends = (id: number, on: readonly Bond[]): [number, number] => {
    const [p, q] = on.map((b) => metal(b, id));
    return (doc.adj.get(p)!.length - doc.adj.get(q)!.length || z(p) - z(q)) > 0 ? [q, p] : [p, q];
  };
  // each bridge's two metals, the one with its ordinary bond first
  const bridges = new Map<number, [number, number]>([[a.id, ends(a.id, lines)]]);
  const near = new Map<number, number[]>(), todo = [...bridges.get(a.id)!];
  for (let i = 0; i < todo.length; i++) { // bounded: each metal once, and no more than MOST_BRIDGES bridges
    const m = todo[i];
    if (near.has(m)) continue;
    const mine: number[] = [];
    for (const bid of doc.adj.get(m) ?? []) {
      const b = doc.bonds.get(bid)!, c = doc.atoms.get(metal(b, m))!, on = bridgeLines(doc, c);
      if (!on) continue;
      mine.push(c.id);
      if (bridges.has(c.id)) continue;
      const two = ends(c.id, on);
      bridges.set(c.id, two);
      todo.push(two[0], two[1]);
      if (bridges.size > MOST_BRIDGES) return lines[0];
    }
    near.set(m, mine.sort((p, q) => p - q));
  }
  // how many ordinary bonds each metal has, and the fewest and the most it should have: an aluminum's to the number, another's by halves
  const has = (m: number) => near.get(m)!.filter((c) => bridges.get(c)![0] === m).length;
  const room = new Map([...near].map(([m, on]): [number, [number, number]] => {
    if (!fixed(m)) return [m, [Math.floor(on.length / 2), Math.ceil(on.length / 2)]];
    const n = Math.max(0, on.length - (pairsWanted(doc, doc.atoms.get(m)!) ?? 0));
    return [m, [n, n]];
  }));
  // from a metal with one too many, or to one with one too few, a way along the bridges to a metal it can go to or come from:
  // the aluminums first, from any other metal, then the rest among themselves
  const inOrder = [...near.keys()].sort((p, q) => p - q);
  for (const first of [true, false]) for (const sign of [1, -1]) for (const from of inOrder) {
    if (fixed(from) !== first) continue;
    while (sign > 0 ? has(from) > room.get(from)![1] : has(from) < room.get(from)![0]) { // bounded: each turn takes one off
      const via = new Map<number, number>(), seen = new Set([from]), queue = [from];
      const takes = (m: number) => (!fixed(m) && first) || (fixed(m) === first && (sign > 0 ? has(m) < room.get(m)![1] : has(m) > room.get(m)![0]));
      let end: number | undefined;
      for (let i = 0; i < queue.length && end === undefined; i++) for (const c of near.get(queue[i])!) {
        const [x, l] = bridges.get(c)!, next = sign > 0 ? l : x;
        if ((sign > 0 ? x : l) !== queue[i] || seen.has(next)) continue;
        seen.add(next);
        via.set(next, c);
        queue.push(next);
        if (takes(next)) { end = next; break; }
      }
      if (end === undefined) break;
      for (let m = end; m !== from;) { const c = via.get(m)!, [x, l] = bridges.get(c)!; bridges.set(c, [l, x]); m = x === m ? l : x; }
    }
  }
  return metal(lines[0], a.id) === bridges.get(a.id)![0] ? lines[0] : lines[1];
}

/** The two plain lines of a carboxylate label that bridges two metals, uncharged and drawn at none of its characters; null for any other atom. */
function bridgeLines(doc: Doc, a: Atom): Bond[] | null {
  const on = doc.adj.get(a.id) ?? [];
  if (!a.label || a.charge || on.length !== 2) return null;
  const lines = on.map((bid) => doc.bonds.get(bid)!), other = (b: Bond) => (b.a1 === a.id ? b.a2 : b.a1);
  if (other(lines[0]) === other(lines[1]) || lines.some((b) => outsideValence(b) || b.order !== 1 || isWedge(b.display) || b.display === 'wavy' || !otherIsMetal(doc, b, a.id) || (b.a1 === a.id ? b.beginAttach : b.endAttach))) return null;
  return groupBeyondText(a) || isMetalAtom(a) || !carboxylateEnds(a) ? null : lines;
}

/**
 * Where a label's plain lines to metals join it when its lines, taken one at a time (labelJoinAt),
 * can't be right: by bond id, the label's atom (`k`) and whether the line gives the metal that atom's
 * lone pair. The molfile writer, the electron count, the tooltip, the valence check and Expand Label all
 * ask this. Only for a label with no other bond; empty where one line at a time is right. Three cases:
 * - two lines drawn at the one atom that gives its pair, both at the N of H2NCH2CH2, leaving the
 *   label's own carbon a bond short: the last line is that carbon's (2-aminoethyl, a C,N-chelate);
 * - lines from two metals to a carbon group ending in C≡N (CN, NC, NCCH2): one is the bond of the carbon
 *   the label joins by, the other the N's lone pair, as in a bridging cyanide M–C≡N→M′
 *   (μ-cyanido-κC:κN, IUPAC Red Book 2005, IR-9.2.5). Not a group joined by its N, O or S (N(CN)2, OCN,
 *   SCN), whose own atom may bridge the two;
 * - one line, or a dative bond, to a label that is a whole molecule (H2NCH2Ph, PhCH2OH, CH3COCH3), wherever on it the line
 *   is drawn: its N, O, P or S gives the lone pair, never a carbon with no pair to give. A group with a
 *   bond of its own to make (CH3CO2, PhCO, HOCH2C#C) keeps it.
 */
export function metalEnds(doc: Doc, id: number, /** Told when several different atoms could give the pair: none is chosen, or the first of those that differ only farther away. */ say?: { several?: boolean }): Map<number, { k: number; gives: boolean }> {
  const out = new Map<number, { k: number; gives: boolean }>();
  const a = doc.atoms.get(id);
  if (!a?.label || groupBeyondText(a) || (a.charge && !carboxylateEnds(a)) || isMetalAtom(a) || isCarbonylLabel(a.label)) return out;
  // (a diazo compound's anion, EtO2CCN2−, holds a metal by its carbon: diazoOnMetal in given-pairs.ts)
  if (isDiazoAnion(a.label)) return out;
  const label = a.label;
  const lines = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  // (a drawn dative bond, as a file gives such a line back, is one line as well: to a metal, or to a boron or another atom that takes the pair)
  // (an oxide's arrow starts where oxideStart says: the N of an N-oxide, the S of a sulfoxide)
  // (as are several, PhCH2NH2 between two metals: each from an atom with a pair, one drawn at a letter from that one)
  const given = lines.length > 0 && lines.every((b) => b.display === 'dative' && b.a1 === id && (lines.length > MOST_OXIDES || !isOxideBond(doc, b)));
  if (!lines.length || lines.some((b) => (outsideValence(b) && !given) || b.order !== 1 || isWedge(b.display) || b.display === 'wavy' || (!otherIsMetal(doc, b, id) && !given))) return out;
  const charAt = (b: Bond) => (b.a1 === id ? b.beginAttach : b.endAttach);
  const metal = (b: Bond) => (b.a1 === id ? b.a2 : b.a1);
  // (CH3O, CH3NMe or CH3CHCH3, one bond to make and that not its first atom's: the first line is that bond, and a second metal has the O's or N's pair)
  const own = !given && !NICKNAMES[label] && !lines.some(charAt) ? fullFirst(label) : null;
  if (own) {
    if (lines.length > 1 && !own.donor) return out;
    lines.forEach((b, i) => out.set(b.id, { k: own.k, gives: i > 0 }));
    return out;
  }
  // (a carboxylate between two metals, O2CMe or OAc: one on each oxygen, the C=O's by its pair, as the acetates of [Pd(OAc)2]3 are:
  // Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., section 2.1)
  if (!given && lines.length === 2 && !lines.some(charAt) && metal(lines[0]) !== metal(lines[1])) {
    const ends = carboxylateEnds(a);
    if (ends) {
      const x = a.charge ? lines[0] : ordinaryLine(doc, a, lines);
      for (const b of lines) out.set(b.id, b === x ? { k: ends.one, gives: !!a.charge } : { k: ends.two, gives: true });
      return out;
    }
  }
  if (a.charge) return out;
  if (lines.length === 1 || given) {
    // (never a group, CH3CO2, PhCO or HOCH2C#C, whose own bond the line is)
    // (an acid, ester, amide or aldehyde written from its O, HO2CMe, is a whole molecule too; not HO2CCH2, whose CH2 has a bond to make)
    const g = NICKNAMES[label] || saltAnionAt(label) !== null ? null : wholeLabel(label, 0, true) ?? (isAcylFirst(label) ? labelGraph(label, 0) : null);
    if (!g) {
      // (a salt written as one label, CH3COONa or PhCOONa: its anion's O or S, not the carbon or ring written first)
      const minus = saltAnionAt(label), salt = (minus !== null && minus >= 0) || given ? labelGraph(label, 0) : null;
      const n = salt && minus === null ? azideStart(salt) : minus ?? -1;
      if (!salt || n < 0 || (minus === null && !given)) return out;
      // (one drawn at an atom that has a pair starts there: the N of H2NCH2CH2SNa, the S of MeSCH2CH2N3)
      const pins = lines.map((b) => (given ? drawnAt(label, salt, charAt(b)) : null)), taken = new Set<number>();
      lines.forEach((b, i) => { const k = pins[i]; if (typeof k === 'number') { out.set(b.id, { k, gives: true }); taken.add(k); } });
      const loose = lines.filter((_, i) => pins[i] === null), around = (k: number) => salt.bonds.filter((b) => b.a === k || b.b === k).map((b) => (b.a === k ? b.b : b.a));
      // (an azide's other donor gives its pair before it, the N of H2NCH2CH2N3; the two O of a carboxylate take a metal each)
      const others = plainDonors(salt).filter((k) => k !== n), alike = minus === null ? [] : around(n).flatMap(around).filter((k) => k !== n && salt.atoms[k].z === salt.atoms[n].z && around(k).length === 1);
      const pool = minus === null ? [...others.slice(0, 1), n] : [n, ...alike], untaken = pool.filter((k) => !taken.has(k));
      // (beside one drawn at a salt's only O or S, the other is its amine's: the N of H2NCH2CH2ONa)
      const all = [...new Set([...pool, ...others])], left = all.filter((k) => !taken.has(k));
      const each = lines.length < 2 || minus === null || !left.length ? pool.slice(0, 1) : untaken.length ? untaken : left.slice(0, 1);
      loose.forEach((b, i) => out.set(b.id, { k: each[i % each.length], gives: true }));
      // (which atom isn't told: an azide has one at each end, and a carboxylate's O are alike with a metal on each)
      if (say && given && loose.length && (minus === null || (lines.length > 1 && all.length > 1 && left.length !== 1))) say.several = true;
      return out;
    }
    if (g.atoms.some((a, k) => a.hCount !== undefined && !a.aromatic && !a.charge && !a.dummy && filled(g, k) < (lowestValence(a.z) ?? 0))) return out;
    const bondsOf = (k: number) => g.bonds.filter((b) => b.a === k || b.b === k).map((b) => ({ to: b.a === k ? b.b : b.a, order: b.order }));
    // (hydrogens written or not: CH3 and Me)
    const hydrogens = (k: number) => g.atoms[k].hCount ?? Math.max(0, (lowestValence(g.atoms[k].z) ?? 0) - filled(g, k));
    /** What is round an atom, up to so many bonds away, in words: two atoms of one kind have the same. */
    const around = (k: number, from: number, deep: number): string => (deep ? bondsOf(k).filter((x) => x.to !== from).map((x) => `${x.order}${g.atoms[x.to].z}/${hydrogens(x.to)}/${g.atoms[x.to].charge}(${around(x.to, k, deep - 1)})`).sort().join() : '');
    // (an O, N, P or S at its lowest valence has a pair, as has a sulfoxide S; the S of a sulfone or the P of a phosphine oxide has none)
    const donors = g.atoms.map((_, k) => k).filter((k) => DONORS.has(g.atoms[k].z) && !g.atoms[k].aromatic && (filled(g, k) === lowestValence(g.atoms[k].z) || (g.atoms[k].z === 16 && filled(g, k) === 4)));
    // (of several, those drawn at a letter start there, and what follows is for the others)
    const loose: Bond[] = [], taken = new Set<number>(), several = lines.length > 1;
    for (const b of lines) {
      const k = several ? drawnAt(label, g, charAt(b)) : null;
      if (k === null) loose.push(b);
      else if (typeof k === 'number' && donors.includes(k)) { out.set(b.id, { k, gives: true }); taken.add(k); }
    }
    if (!loose.length) return out;
    const at = several ? undefined : charAt(loose[0]);
    const drawn = at ? labelJoinAt(label, 0, at, 0, true).k ?? 0 : 0;
    // (a line drawn at a C=C or C≡C may be its π-bond: left as it was. Boron takes none, so a dative bond to it drawn at no letter is from the N or O of an allyl group)
    const boron = loose.filter((b) => !otherIsMetal(doc, b, id) && isBoron(doc, metal(b))), pi = onPi(g, drawn);
    if (pi && (at || !boron.length)) return out;
    /** The lines whose atom is looked for. */
    const asked = pi ? boron : loose;
    // (an acid's OH, an ester's OR or an amide's N shares its pair with the C=O, whose O is the donor)
    const free = donors.filter((k) => bondsOf(k).some((x) => x.order >= 2) || !bondsOf(k).some((x) => bondsOf(x.to).some((y) => y.order === 2 && y.to !== k && DONORS.has(g.atoms[y.to].z))));
    // (Se or Te only in a label with no N, O, P or S to give a pair, and the O of a nitro group, a weak donor, only in one with nothing else)
    const rank = (k: number) => (bondsOf(k).some((x) => g.atoms[x.to].z === 7 && g.atoms[x.to].charge === 1) ? 2 : g.atoms[k].z > 16 ? 1 : 0);
    const first = Math.min(...free.map(rank)), best = free.filter((k) => rank(k) === first);
    // (its own mass number or unpaired electron is on its first atom: read as before)
    const marked = !!a.isotope || !!a.radical;
    // (several that are the same, the oxygens of a sulfone or a diether: the first. Several that differ are for the person to tell: Check Structure asks)
    // (CO2, CS2 or SO3 on a metal is bound by its C or S, or a C=O, which nobody can tell from the label: Miessler, Inorganic Chemistry, 5th ed., ch. 14)
    if (!at && g.bonds.length > 1 && g.bonds.every((b) => b.order === 2 && (b.a === 0 || b.b === 0))) return out;
    const kind = (b: number) => `${g.atoms[b].z} ${around(b, -1, 3)}`, isOneKind = best.length > 0 && best.every((b) => kind(b) === kind(best[0])) && (best.length === 1 || !marked)
      // (a plain line from a sulfone, whose O is a poor donor, may be a bond of its carbon)
      && (given || best.length === 1 || !bondsOf(best[0]).some((x) => x.order === 2 && g.atoms[x.to].z === 16));
    // (nor is it from the single-bonded O, N or S that an ester, amide or thioester is written from, MeOC(=O)Me, where its C=O is one with nothing better; an acid drawn by its OH is as drawn)
    const x = g.atoms[drawn], isEster = !at && !free.includes(drawn) && x.z !== 15 && (x.z === 7 || !x.hCount) && !marked && (best.length === 1 || isOneKind) && best.some((b) => g.atoms[b].z === 8 && bondsOf(b).some((y) => y.order === 2 && g.atoms[y.to].z === 6 && bondsOf(drawn).some((d) => d.to === y.to)));
    const k = donors.includes(drawn) && !isEster && (at || rank(drawn) === first) ? drawn : best.includes(0) ? 0 : isOneKind || first === 2 ? best[0] : undefined;
    // (the donors with no line drawn at their letter: with one left, the line drawn at none is from that)
    const left = free.filter((f) => !taken.has(f)), settled = taken.size > 0 && left.length === 1;
    // (a plain line to a metal too, where the ones it could be from differ only farther away)
    if (say && !given && !several && !at && best.length > 1 && k !== undefined && k === best[0] && isOneKind && first < 2 && differFarther(g, best)) say.several = true;
    if (say && given && !settled && (best.length > 1 && (k === undefined || (!at && k === best[0] && isOneKind && differFarther(g, best)))
      // (nor which of an N and an O, or an N and a weaker donor, holds each of two metals, H2NCH2CH2OH and H2NCH2CH2SeMe)
      || (lines.length > 1 && !(isOneKind && best.length > 1) && free.length > 1))) say.several = true;
    // (a plain line from PhNO2 to a metal may stand for an aryl's own bond: read as before, with its note)
    if (k !== undefined && !given && rank(k) === 2) return out;
    if (lines.length > 1) {
      // (one atom for each line where several are the same, the two N of H2NCH2CH2NH2)
      // (those with a line drawn at their letter only where no other is left)
      const same = k !== undefined && isOneKind && best.includes(k) ? [k, ...best.filter((b) => b !== k)] : k !== undefined ? [k] : [];
      const untaken = same.filter((b) => !taken.has(b)), each = settled || (taken.size && !untaken.length && left.length) ? left.slice(0, 1) : [...untaken, ...same.filter((b) => taken.has(b))];
      if (each.some((b) => b) || taken.size) asked.forEach((b, i) => { if (each.length) out.set(b.id, { k: each[i % each.length], gives: true }); });
      return out;
    }
    // (nothing to say where the line, read by itself, gives that atom's pair already: MeNH2, NMe3;
    // a drawn dative bond, or a line drawn at a letter, is read otherwise by the tooltip and Expand Label, so its atom is always said)
    const alone = at ? labelJoinAt(label, 1, at, 1, true) : { k: 0, gives: false };
    const already = given || at ? undefined : alone.gives ? alone.k : !alone.k && labelDonates(label) ? drawn : undefined;
    // (nor where that line would be read as a bond of the atom's own: OCMe2 as an isopropoxide, not acetone)
    const other = !k && !at && !given ? labelGraph(label, 1) : null;
    if (k !== undefined && (k !== already || (other && skeleton(other) !== skeleton(g)))) out.set(lines[0].id, { k, gives: true });
    return out;
  }
  // (read as on one bond: its first atom has that one to make, and no other atom any)
  const g = lines.length === 2 ? wholeLabel(label, 1) : null, alone = labelGraph(label, 0);
  if (!g || !alone) return out;
  const js = lines.map((b) => { const at = charAt(b); return at ? labelJoinAt(label, lines.length, at, 1, true) : { k: 0, gives: false }; });
  if (js.every((j) => j.gives && j.k === js[0].k)) {
    if (wholeLabel(label, 0) || skeleton(alone) !== skeleton(g)) return out;
    lines.forEach((b, i) => out.set(b.id, i ? { k: 0, gives: false } : { k: js[0].k!, gives: true }));
    return out;
  }
  const n = g.atoms.findIndex((x, k) => x.z === 7 && !x.charge && !x.hCount && g.bonds.filter((b) => b.a === k || b.b === k).every((b) => b.order === 3));
  if (g.atoms[0].z !== 6 || metal(lines[0]) === metal(lines[1]) || n <= 0 || js.filter((j) => j.gives).length === 1) return out;
  // the line drawn at the N; else, for a label that joins by another atom, at the nitrile's C; else, with
  // nothing to tell them apart, the metal drawn last (as the electron count shares them)
  const c = g.bonds.find((b) => b.a === n || b.b === n)!;
  const cn = c.a === n ? c.b : c.a;
  // (the C of a nitrile written first, NCCH2, has no room for a bond, so labelJoinAt gives none there)
  const on = lines.map((b) => { const at = charAt(b); return !at ? 0 : NICKNAMES[label] ? (label[at] === 'N' ? n : 0) : labelJoinAt(label, 1, at, 0, true).k ?? (at === 1 && label.startsWith('NC') ? cn : 0); });
  const pick = [n, cn].map((k) => (k ? on.filter((x) => x === k).length === 1 ? on.indexOf(k) : -1 : -1)).find((i) => i >= 0) ?? (metal(lines[0]) > metal(lines[1]) ? 0 : 1);
  out.set(lines[pick].id, { k: n, gives: true });
  out.set(lines[1 - pick].id, { k: 0, gives: false });
  return out;
}

/** Is an atom of a label a carbon of a C=C or C≡C, whose π-bond may be what is given? */
const onPi = (g: MiniGraph, k: number): boolean => g.atoms[k].z === 6 && g.bonds.some((b) => (b.a === k || b.b === k) && b.order >= 2 && g.atoms[b.a === k ? b.b : b.a].z === 6);

/**
 * The atom of a label that a dative bond is drawn at, where it has a pair to give; 'kept' for another atom it stays on as before (a C=C's carbon, a
 * chlorine); null where it is drawn at no letter, or at one whose atom has none (a carbon, a metal, a sulfone's S, a phosphate's P), and the atom is to be looked for.
 */
function drawnAt(label: string, g: MiniGraph, at: number | undefined): number | 'kept' | null {
  const k = at ? labelJoinAt(label, 0, at, 0, true).k : null, x = k === null || k === undefined ? undefined : g.atoms[k];
  if (!x || k === null || k === undefined || isMetal(x.z) || (x.z === 6 && !onPi(g, k))) return null;
  // (a sulfur with six bonds or a phosphorus with five has used its pair)
  const used = x.z === 16 || x.z === 34 || x.z === 52 ? 6 : x.z === 15 ? 5 : 0;
  if (used && valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order), x.z) + (x.hCount ?? 0) >= used) return null;
  return DONORS.has(x.z) && x.charge <= 0 ? k : 'kept';
}

/** The bonds of each atom of a label in it, in one pass over them. */
function bondsOfEach(g: MiniGraph): { to: number; order: number }[][] {
  const out: { to: number; order: number }[][] = g.atoms.map(() => []);
  for (const b of g.bonds) { out[b.a].push({ to: b.b, order: b.order }); out[b.b].push({ to: b.a, order: b.order }); }
  return out;
}

/** The neutral N, O, P and S of a label at their lowest valence with single bonds only, none of them beside a double bond that shares their pair (an amide's N, a sulfonyl's O). */
function plainDonors(g: MiniGraph): number[] {
  const on = bondsOfEach(g);
  return g.atoms.map((_, k) => k).filter((k) => {
    const x = g.atoms[k];
    return DONORS.has(x.z) && x.z <= 16 && !x.charge && !x.aromatic && on[k].every((b) => b.order === 1 && !on[b.to].some((y) => y.order >= 2))
      && (x.hCount === undefined || valenceOfBonds(on[k].map((b) => b.order), x.z) + x.hCount === lowestValence(x.z));
  });
}

/** The N by which an organic azide that is whole on its own, PhN3, N3CH2Ph or TMSN3, is bonded to its group; −1 for any other label (CH2N3, which has a bond to make, or HN3). */
function azideStart(g: MiniGraph): number {
  const on = bondsOfEach(g);
  // (the middle N has two double bonds, one to the N with a group on it)
  const middle = g.atoms.findIndex((x, k) => x.z === 7 && x.charge === 1 && on[k].filter((b) => b.order === 2).length === 2);
  if (middle < 0 || !g.atoms.every((x, k) => x.hCount === undefined || x.aromatic || !!x.charge || valenceOfBonds(on[k].map((b) => b.order), x.z) + x.hCount >= (lowestValence(x.z) ?? 0))) return -1;
  return on[middle].find((b) => g.atoms[b.to].z === 7 && !g.atoms[b.to].charge && on[b.to].some((x) => x.to !== middle && g.atoms[x.to].z !== 7))?.to ?? -1;
}

/**
 * The atom a label written with its CH3 first is bonded by, CH3O, CH3NMe, CH3CH2O or CH3CHCH3: the one atom short of a
 * bond, never the methyl, which has all of its own. `donor`: whether it is an O, N, P or S, with a pair for another metal.
 */
function fullFirst(label: string): { k: number; donor: boolean } | null {
  if (!/^CH3(?!\d)/.test(label)) return null;
  const g = labelGraph(label, 1);
  if (!g || g.atoms.length < 2 || g.atoms.some((x) => x.dummy || x.charge || x.aromatic) || g.atoms[0].z !== 6 || filled(g, 0) !== 4) return null;
  const short = g.atoms.flatMap((x, k) => { const low = lowestValence(x.z); return !k || low === undefined || filled(g, k) >= low ? [] : [{ k, by: low - filled(g, k) }]; });
  // (a methyl typed without its hydrogens, the Me of NMe, is not short of any)
  const open = short.filter(({ k }) => !(g.atoms[k].z === 6 && g.atoms[k].hCount === undefined && g.bonds.filter((b) => b.a === k || b.b === k).length === 1));
  return open.length === 1 && open[0].by === 1 ? { k: open[0].k, donor: DONORS.has(g.atoms[open[0].k].z) } : null;
}

/**
 * The metal of a label written ligand first and bonded by a later atom, ClPtCH2 or NH3PtCH2 by its
 * CH2: it takes the label's charge, not the ligand written before it, which is a whole group already,
 * nor the CH2. Undefined for any other label, with its charge placed as before: one with no metal or
 * two, one that starts with the metal or a carbon, or with a bare O or S on the metal (a stannolate's O⁻
 * has room for the charge). `joined`: the label's atoms (of `g`) that the drawn bonds join.
 */
export function chargedMetal(label: string, g: Pick<MiniGraph, 'atoms' | 'bonds'>, joined: ReadonlySet<number>): number | undefined {
  const metals = g.atoms.flatMap((a, i) => (!a.dummy && isMetal(a.z) ? [i] : []));
  if (metals.length !== 1 || metals[0] === 0 || g.atoms.some((a) => a.charge)) return undefined;
  // (a halogen written first is read last, the label's graph starting at the CH2 of ClPtCH2)
  if (/^(F|Cl|Br|I)(?![a-z])/.test(label.trim())) return metals[0];
  if (!joined.size || joined.has(0) || !LIGAND_HEADS.has(g.atoms[0].z)) return undefined;
  const own = g.bonds.filter((b) => b.a === 0 || b.b === 0);
  const bare = [8, 16, 34, 52].includes(g.atoms[0].z) && !g.atoms[0].hCount && own.length === 1 && own[0].order !== 9;
  return bare ? undefined : metals[0];
}
/** N, P, As, Sb, O, S, Se and Te. */
const LIGAND_HEADS = new Set([7, 15, 33, 51, 8, 16, 34, 52]);
