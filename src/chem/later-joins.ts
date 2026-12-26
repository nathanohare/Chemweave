// The bonds a label's atom makes at a later atom of its label, as the molfile writer joins them.
import { isMetalAtom, isOxideBond, isWedge, joinValence, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { NICKNAMES, isAcylFirst, isCarbonylLabel, labelDonates, labelGraph, labelJoinAt, laterAtom, saltAnionAt, wholeLabel, type MiniGraph } from './labels';
import { isMetal, lowestValence, maxValence, valenceOfBonds } from './elements';
import { metalZ } from './given-pairs';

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

/** A label's bonds as the elements and order of each, to tell two readings of it apart (HSO4 as a sulfate or as a chain of O). */
const skeleton = (g: MiniGraph): string =>
  g.bonds.map((b) => [g.atoms[b.a].z, g.atoms[b.b].z].sort((x, y) => x - y).join('-') + ':' + b.order).sort().join();

/** The ranks of the O of a sulfone and of a nitro group as donors (donorRank). */
const SULFONE = 3, NITRO = 9;

/**
 * How good a donor an atom of a whole molecule is among its others, the lowest the best: an amine's or imine's N, a P or an S; a nitrile's
 * N; an O (a C=O, a P=O, an ether, an alcohol), after it one of a sulfone and one on Si or B, whose pairs are held; Se and Te only with
 * none of these; the O of a nitro group, a weak donor, only with nothing else. (Miessler, Inorganic Chemistry, 5th ed., ch. 6 and 9.)
 * A nitrosamine's N=O gives by its O. `hard`: to boron, Mg or Al, which take the pair of an N or an O before an S's (hard and soft acids and bases, ibid. ch. 6).
 */
function donorRank(g: MiniGraph, k: number, bondsOf: (k: number) => { to: number; order: number }[], hard: boolean): number {
  const { z } = g.atoms[k], by = bondsOf(k), beside = (...els: number[]) => by.some((x) => els.includes(g.atoms[x.to].z));
  if (by.some((x) => g.atoms[x.to].z === 7 && g.atoms[x.to].charge === 1)) return NITRO;
  if (z > 16) return 6;
  if (z === 7 && by.some((x) => x.order === 2 && g.atoms[x.to].z === 8) && beside(7)) return 5;
  if (z === 16 && hard) return 2.5;
  if (z !== 8) return by.some((x) => x.order === 3) ? 1 : 0;
  return beside(5, 14) ? 4 : by.some((x) => x.order === 2 && g.atoms[x.to].z === 16 && bondsOf(x.to).filter((y) => y.order === 2).length > 1) ? SULFONE : 2;
}

/** Can this atom share d electrons with a π bond: a metal of groups 3 to 11, a lanthanide or an actinide? (Mg, Al, Zn and B have none to give.) */
function sharesD(a: Atom): boolean {
  const z = metalZ(a);
  return (z >= 21 && z <= 29) || (z >= 39 && z <= 47) || (z >= 57 && z <= 79) || (z >= 89 && z <= 111);
}
/** Does an acceptor take the pair of an N or an O before an S's? Those with no d electrons to share do, but for cadmium and mercury, soft acids too (Miessler, Inorganic Chemistry, 5th ed., ch. 6). */
const isHard = (a: Atom): boolean => !sharesD(a) && ![48, 80].includes(metalZ(a));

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
export function metalEnds(doc: Doc, id: number): Map<number, { k: number; gives: boolean }> {
  const out = new Map<number, { k: number; gives: boolean }>();
  const a = doc.atoms.get(id);
  if (!a?.label || a.group || a.charge || isMetalAtom(a) || isCarbonylLabel(a.label)) return out;
  const label = a.label;
  const lines = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  // (a drawn dative bond, as a file gives such a line back, is one line as well: to a metal, or to a boron or another atom that takes the pair)
  // (an oxide's arrow starts where oxideStart says: the N of an N-oxide, the S of a sulfoxide)
  const given = lines.length === 1 && lines[0].display === 'dative' && lines[0].a1 === id && !isOxideBond(doc, lines[0]);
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
  if (lines.length === 1) {
    // (never a group, CH3CO2, PhCO or HOCH2C#C, whose own bond the line is)
    // (an acid, ester, amide or aldehyde written from its O, HO2CMe, is a whole molecule too; not HO2CCH2, whose CH2 has a bond to make)
    const g = NICKNAMES[label] || saltAnionAt(label) !== null ? null : wholeLabel(label, 0, true) ?? (isAcylFirst(label) ? labelGraph(label, 0) : null);
    if (!g) {
      // (a salt written as one label, CH3COONa or PhCOONa: its anion's O or S, not the carbon or ring written first)
      const minus = saltAnionAt(label);
      if (minus !== null && minus >= 0) out.set(lines[0].id, { k: minus, gives: true });
      return out;
    }
    if (g.atoms.some((a, k) => a.hCount !== undefined && !a.aromatic && !a.charge && !a.dummy && filled(g, k) < (lowestValence(a.z) ?? 0))) return out;
    const bondsOf = (k: number) => g.bonds.filter((b) => b.a === k || b.b === k).map((b) => ({ to: b.a === k ? b.b : b.a, order: b.order }));
    // (an O, N, P or S at its lowest valence has a pair, as has a sulfoxide S; the S of a sulfone or the P of a phosphine oxide has none)
    const donors = g.atoms.map((_, k) => k).filter((k) => DONORS.has(g.atoms[k].z) && !g.atoms[k].aromatic && (filled(g, k) === lowestValence(g.atoms[k].z) || (g.atoms[k].z === 16 && filled(g, k) === 4)));
    const at = charAt(lines[0]);
    const drawn = at ? labelJoinAt(label, 0, at, 0, true).k ?? 0 : 0;
    // (a line drawn at a C=C or C≡C may be its π-bond: left as it was. A metal or boron with no d electrons to share, Mg, Al or Zn, takes
    // none: a line to it from allylamine, drawn at no letter, is from the N)
    if ((at || sharesD(doc.atoms.get(metal(lines[0]))!)) && g.atoms[drawn].z === 6 && bondsOf(drawn).some((x) => x.order >= 2 && g.atoms[x.to].z === 6)) return out;
    // (an acid's OH, an ester's OR or an amide's N shares its pair with the C=O, whose O is the donor; a P keeps its pair beside a C=O)
    const shares = (k: number, by: (z: number) => boolean) => g.atoms[k].z !== 15 && !bondsOf(k).some((x) => x.order >= 2) && bondsOf(k).some((x) => by(g.atoms[x.to].z) && bondsOf(x.to).some((y) => y.order === 2 && y.to !== k && DONORS.has(g.atoms[y.to].z)));
    const free = donors.filter((k) => !shares(k, () => true));
    const hard = isHard(doc.atoms.get(metal(lines[0]))!), rank = (k: number) => donorRank(g, k, bondsOf, hard);
    // (not the S of a sulfoxide written from its O, OSMe2: S-bound DMSO is written with its S or its Me first)
    const oxide = !drawn && g.atoms[0].z === 8 ? bondsOf(0).find((x) => x.order === 2 && g.atoms[x.to].z === 16)?.to : undefined;
    const others = free.filter((k) => at || k !== oxide), first = Math.min(...others.map(rank)), best = others.filter((k) => rank(k) === first);
    // (the atom the label is drawn by, where none is better: a sulfonamide's N too, an acid's OH, as AcOH is
    // drawn, but not an ester's or an amide's own)
    const own = donors.includes(drawn) && (at || (rank(drawn) <= first && ((g.atoms[drawn].z === 8 && !!g.atoms[drawn].hCount) || !shares(drawn, (z) => z === 6 || z === 7 || g.atoms[drawn].z === 8))));
    // (two that are the same, as the oxygens of a sulfone or of a diether: the first of them. Two that differ: a dative bond is from the
    // first, as it is from no carbon; a plain line is left as it was, with its note. CO2, CS2 or SO3 on a metal is bound by its C or S,
    // and a plain line from a sulfone, a poor donor, may stand for a bond of its carbon)
    const like = (k: number) => `${g.atoms[k].z} ${g.atoms[k].hCount ?? 0} ${bondsOf(k).map((x) => `${x.order}:${g.atoms[x.to].z}`).sort().join()}`;
    if ((!given || isMetalAtom(doc.atoms.get(metal(lines[0]))!)) && g.bonds.length > 1 && g.bonds.every((b) => b.order === 2 && (b.a === 0 || b.b === 0)) && !at) return out;
    const k = own ? drawn : best.includes(0) ? 0 : given || best.every((x) => like(x) === like(best[0])) ? best[0] : undefined;
    // (a plain line from PhNO2 to a metal may stand for an aryl's own bond: read as before, with its note)
    if (k !== undefined && !given && !at && [SULFONE, NITRO].includes(rank(k))) return out;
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
