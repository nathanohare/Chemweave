// Chemistry warnings: atoms with too many bonds, labels that can't be read, impossible
// isotopes, atoms sitting on top of each other and lone bonds. They are shown as red boxes
// on screen (never printed, saved or copied) and never stop anything; each can be ignored.
//
// Checks are kept per atom and refreshed for edited atoms, nearby atoms, and affected
// aromatic ring systems.

import { isMetalAtom, isOxideBond, joinValence, LONG_BOND, otherIsMetal, outsideValence, PARTIAL, radicalElectrons, ringCarbonCharge, type Atom, type AtomWatch, type Bond, type Doc, type Shape } from '../model';
import { metalCarbonyl, ringAround } from './hapto';
import { aromaticAsSingle, aromaticBondInRing, drawnAsSingle, ringDoubles } from './aromatic';
import { lineLigands } from './hapto-kekule';
import { onContactsOnly, stereoDisagrees, stereoKey } from './stereo';
import { outerSphere } from './outer-sphere';
import { bracketedSalt, carbeneHydrogens, holdsMetal, isMetal, leadingMetal, LONE_PAIR_DONORS, SYMBOLS, elementNumber, hypervalentAnionMax, maxValence, minValence, statedH, valenceOfBonds } from './elements';
import { labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { electronsOf } from './atom-electrons';
import { pairCount } from './lone-pairs';
import { isLonePair, pairOwner, symbolShown } from './mechanism';
import { chargedBridge, labelBridge } from './diatomic-bridge';
import { NICKNAMES, isMetalIonBeside, acylHead, atomLabelGraph, chargedDiatomic, unreadIon, bracketsUnbalanced, isGenericLabel, isocyanideLabel, labelDonates, labelGraph, labelJoinAt, givesFromCarbon, labelDoubt, type LabelDoubt, labelOverValent, linkRetyped, noPairWithBond, saltAnionAt, tokenize, type OverValent } from './labels';
import { hapticReading } from './molfile';
import { labelMarksGoTo } from './label-own-marks';
import { arrowStart, wedgeNote } from './label-sides';
import { ionCharge, isLoneCompound, loneIon, readSpecies } from './species';
import { carboxylateOnMetal, isOxyanion, givenPairs, labelOnMetal } from './given-pairs';
import { metalEnds } from './later-joins';
import { unpairedRepeats, unpairedRepeatText } from './polymer';
import { ignoresType, isIgnored, typeShown, type Finding, type Ignores, type WarningPlace } from '../warnings/control';
import { factsCode } from '../warnings/facts';
import type { WarningId } from '../warnings/types';
import { atomDrawn, figureHeld } from '../editor/frames';
import { chargeAsUsual } from './typed-charge';

/** Whether two atoms are in one ligand: joined by bonds that pass through no metal. */
function sameLigand(doc: Doc, from: number, to: number): boolean {
  const queue = [from], seen = new Set(queue);
  for (const id of queue) {
    if (id === to) return true;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!, n = b.a1 === id ? b.a2 : b.a1;
      if (!seen.has(n) && !isMetalAtom(doc.atoms.get(n))) { seen.add(n); queue.push(n); }
    }
  }
  return false;
}

/** Whether a text box with a label's text is a species, as the molfile writer reads a label on its own: a complex in brackets, [Fe(CN)6]3−, or an ion with an en dash for its sign, SO42–, too. */
function readAsText(label: string, bonded: boolean): boolean {
  const sp = readSpecies(label, { fragments: true });
  return !!sp && !sp.expected && (!!sp.written || !bonded) && !sp.graph.atoms.some((x) => x.dummy);
}

/** Atoms closer than this (a fraction of the bond length) look dropped on top of each other. */
export const TOO_CLOSE_ATOM = 0.2;
/** An atom closer than this to a bond it isn't part of looks as if it sits on the bond. */
export const TOO_CLOSE_BOND = 0.1;
/**
 * The end of a structure closer than this (a fraction of the bond length) to an atom of another one
 * looks as if the two were meant to be joined. Lock Structures refuses nothing drawn there: it is
 * marked like any other likely slip (the maintainer's choice, 2026-12-23).
 */
export const NEAR_OTHER = 0.8;
/** The largest ring a loose atom is marked in: a crown ether or another macrocycle holds a guest on purpose. */
const LOOSE_IN_RING = 8;

function chargeText(charge: number): string {
  if (!charge) return '';
  return (Math.abs(charge) > 1 ? String(Math.abs(charge)) : '') + (charge > 0 ? '+' : '−');
}

const SUPER: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '−': '⁻' };

/** "⁺", "²⁻": a charge as it is written after a symbol. */
function supCharge(charge: number): string {
  return [...chargeText(charge)].map((c) => SUPER[c] ?? c).join('');
}

/** The neutral ligand an N2 label between a metal and a double bond is part of: a diazoalkane, an azide or dinitrogen monoxide. */
function n2Ligand(doc: Doc, a: Atom): string {
  const far = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).find((b) => b.order === 2);
  const c = far && doc.atoms.get(far.a1 === a.id ? far.a2 : far.a1), z = c && (c.label ? atomLabelGraph(c, 2)?.atoms[0]?.z : c.z);
  return z === 8 ? 'dinitrogen monoxide, O=N⁺=N⁻' : z === 7 ? 'an azide, N=N⁺=N⁻' : 'a diazoalkane, C=N⁺=N⁻';
}

/** "O", "O⁺", "N²⁻": an element with its charge, for valence messages. */
function species(z: number, charge: number): string {
  return (SYMBOLS[z] ?? '?') + supCharge(charge);
}

/** "3 bonds", "1 bond". */
const bondsText = (n: number) => `${n} bond${n === 1 ? '' : 's'}`;

/** B, C, N and O: where one unit of charge changes the valence in the familiar octet way. */
const OCTET = new Set([5, 6, 7, 8]);

/**
 * For B, C, N and O, the charge one unit away (no more than ±1) that would allow `bonds`:
 * "; O⁺ allows 3", "; O allows 2". Empty when there is none.
 */
function chargeHint(z: number, charge: number, bonds: number): string {
  if (!OCTET.has(z)) return '';
  for (const c of [charge + 1, charge - 1]) {
    const m = maxValence(z, c);
    if (Math.abs(c) > 1 || m === undefined || m < bonds) continue;
    return `; ${species(z, c)} allows ${m}`;
  }
  return '';
}

/**
 * A too-many-bonds warning, kept short for its tooltip: "O has 3 bonds (max 2; O⁺ allows 3)",
 * "O in “OH” has 3 bonds (max 2)" (a label's count includes its written H).
 */
export function tooManyText(who: string, z: number, charge: number, bonds: number, max: number, radicals = 0): string {
  const rad = radicals ? ` + ${radicals === 1 ? 'radical' : '2 radical e⁻'}` : '';
  return `${who} has ${bondsText(bonds)}${rad} (max ${max}${chargeHint(z, charge, bonds + radicals)})`;
}

/**
 * The hydrogens of a one-atom label on tin, lead, aluminum and the like (SnH3, AlH2−) past the
 * highest valence the molfile writer keeps them by (statedValence: maxValence for the atom's charge
 * and the one typed in the label), with `bonds` all the label's bonds: one entry, none, or null for any
 * other label.
 */
function statedOver(a: Atom, bonds: number): OverValent[] | null {
  // (the element the label names, as the writer reads it (labelZ): H3Sn's tin, though its atom is a hydrogen; outside review of PR #1232)
  const g = atomLabelGraph(a, bonds);
  const z = a.z === 1 && g?.atoms.length === 1 && g.atoms[0].z !== 1 ? g.atoms[0].z : a.z;
  const h = labelHydrogens(labelWithoutCharge(a.label!, z), z);
  if (!h || !statedH(z)) return null;
  const max = maxValence(z, a.charge + (g?.atoms[0]?.charge ?? 0));
  if (max === undefined) return null;
  const used = Math.round(bonds) + h;
  return used > max ? [{ atom: 0, z, used, max, h }] : [];
}

/**
 * The bonds to a metal's label from labels that give it their lone pair (NH3 or THF on AlH3), which
 * the molfile writer counts in none of its valence (a coordination bond, or the charges of an ate
 * complex that raise its highest valence by as much).
 */
function givenToIt(doc: Doc, a: Atom): number {
  let n = 0;
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (outsideValence(b)) continue;
    const o = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!;
    if (!o.label || o.charge > 0 || carboxylateOnMetal(doc, o) || isMetalAtom(o)) continue;
    const others = (doc.adj.get(o.id) ?? []).map((x) => doc.bonds.get(x)!).filter((x) => !outsideValence(x) && !isMetalAtom(doc.atoms.get(x.a1 === o.id ? x.a2 : x.a1))).reduce((t, x) => t + x.order, 0);
    if (labelDonates(o.label, others, o.group ? atomLabelGraph(o, 0) : undefined)) n += b.order;
  }
  return n;
}

/**
 * A group 13 metal's label with its groups written in (Me2AlCl2, AlCl4) and more bonds than its ate
 * complex holds: four for Al, Ga, In or Tl, neutral or 1−, and one more for each further minus (a
 * hexafluoroaluminate's six; Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 7).
 * Coordination bonds, in the label or drawn, aren't counted. Null when it has room.
 */
function ateOver(a: Atom, bonds: number): OverValent | null {
  if (bonds <= 0) return null;
  const g = labelGraph(a.label!, bonds);
  const head = g?.atoms[0];
  if (!g || !head || !GROUP_13_METALS.has(head.z)) return null;
  const paired = givenPairs(g, a.label!, { files: true, ext: bonds }) ?? g;
  const own = valenceOfBonds(paired.bonds.filter((b) => b.order !== 9 && (b.a === 0 || b.b === 0)).map((b) => b.order));
  const max = Math.max(4, 3 - a.charge - head.charge), used = own + bonds;
  // (one whose groups leave it room, Me2Al on two carbons, is not this warning's)
  return own >= max && used > max ? { atom: 0, z: head.z, used, max, h: 0 } : null;
}
/**
 * Whether an N or O with one bond too many gives the label's own metal its lone pair by it, as the molfile writer writes it: the NH3
 * of NH3PtCH2 and H3NPtCl. `giving`: the atoms that do, kept for the label's other atoms (a long label's were worked out again for each).
 */
function givesInLabel(label: string, ext: number, o: OverValent, giving: { atoms?: ReadonlySet<number> }): boolean {
  if ((o.z !== 7 && o.z !== 8) || o.used - o.max !== 1) return false;
  if (!giving.atoms) {
    const g = labelGraph(label, ext), paired = g?.atoms.some((x) => isMetal(x.z)) ? givenPairs(g, label, { files: true, ext }) : null;
    giving.atoms = new Set(paired?.bonds.flatMap((b) => (b.order === 9 ? [b.a] : [])));
  }
  return giving.atoms.has(o.atom);
}
const GROUP_13_METALS: ReadonlySet<number> = new Set([13, 31, 49, 81]);

/** True for a too-many-bonds warning made by tooManyText. */
export const isTooMany = (text: string): boolean => /\(max \d+[;)]/.test(text);

/**
 * The bonds of a label's atom that meet a later atom of it (labelJoinAt, as the molfile writer joins
 * them): the valence they take from the label as counted in `ext` (`taken`), and any later atom they
 * fill past its valence together (`over`, as labelOverValent gives it). Null when none does.
 * `ext`: the label's valence from its bonds; `donated`: the metal bonds were left out of it already
 * (the label's first atom gives them a lone pair), so a later donor's line was not counted either.
 */
function laterJoins(doc: Doc, a: Atom, ext: number, donated: boolean): { taken: number; over: { atom: number; z: number; used: number; max: number }[] } | null {
  if (!a.label) return null;
  let taken = 0;
  const at = new Map<number, number>();
  const ends = metalEnds(doc, a.id);
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!;
    const end = ends.get(bid);
    if (end) { if (end.gives && !donated && !outsideValence(b)) taken += joinValence(b); continue; }
    const ch = b.a1 === a.id ? b.beginAttach : b.a2 === a.id ? b.endAttach : undefined;
    if (!ch) continue;
    const toMetal = otherIsMetal(doc, b, a.id);
    const j = labelJoinAt(a.label, ext, ch, joinValence(b), toMetal);
    if (!j.k) continue;
    // (a metal's line to a later N or O gives its lone pair: none of the label's valence, but it was counted in ext unless the metal bonds were left out)
    if (j.gives) { if (!donated && !outsideValence(b)) taken += joinValence(b); continue; }
    if (outsideValence(b)) continue;
    taken += joinValence(b);
    at.set(j.k, (at.get(j.k) ?? 0) + joinValence(b));
  }
  if (!taken && !at.size) return null;
  const g = labelGraph(a.label, Math.max(0, ext - taken));
  const over: { atom: number; z: number; used: number; max: number }[] = [];
  for (const [k, n] of at) {
    const x = g?.atoms[k];
    if (!x) continue;
    const used = (g!.bonds.reduce((t, e) => t + (e.a === k || e.b === k ? e.order : 0), 0)) + (x.hCount ?? 0) + n;
    const max = maxValence(x.z, x.charge);
    if (max !== undefined && used > max) over.push({ atom: k, z: x.z, used, max });
  }
  return { taken, over };
}

/** Whether this atom of an aromatic ring has only single bonds in it where the ring's double bonds are written out. */
function singleInRing(doc: Doc, a: Atom): boolean {
  const ring = (doc.adj.get(a.id) ?? []).filter((bid) => aromaticBondInRing(doc, bid));
  const doubles = ring.length ? ringDoubles(doc, ring[0]) : null;
  return !!doubles && !ring.some((bid) => doubles.has(bid));
}

/**
 * labelDoubt for an atom: with a charge or radical beside the label, its bonds and hydrogens are counted by that (CMe2
 * with a +); and of two or more bonds to metals, some may be lone pairs (a PPh2 or PPh that bridges them).
 */
function doubtful(a: Atom, ext: number, toMetal: number, alone: boolean): LabelDoubt | undefined {
  // (counts typed in subscript characters, PdCl₂Et₂OH, are counts)
  const label = onTheLine(a.label!), doubt = labelDoubt(label, ext, a.charge, alone);
  if (doubt === 'oxygens') return doubt;
  // (a listed compound on its own, H2CrO4, or a reagent by its name, DCM or PCC, is read as that, not as its text is built)
  // (nor is a complex ion's cyanide or thiocyanate, FeSCN2+, read as the text alone is: its charge digit is told apart)
  if (alone && (isLoneCompound(a) || (doubt === 'hydrogens' && /CN[2-6]?\d?[+\-−]$/.test(a.label!) && holdsMetal(a.label!)))) return undefined;
  if (doubt === 'cluster' || doubt === 'halogen') return doubt;
  if (a.charge || a.radical) return undefined;
  if (doubt === 'state' || doubt === 'ion') return doubt;
  for (let k = 1; k < Math.min(toMetal, 6) && ext - k > 0; k++) if (!labelDoubt(label, ext - k)) return undefined;
  return doubt;
}

/** A label with its counts typed in subscript characters, PdCl₂Et₂OH, with them on the line. */
const onTheLine = (label: string): string => label.replace(/[₀-₉]/g, (c) => c.normalize('NFKC'));
/** What is said of a label that may have been read wrongly. */
const readWrongly = (label: string, doubt: LabelDoubt | 'carbon'): string =>
  `“${label}” may be read wrongly: ${doubt === 'hydrogens' ? 'it is given hydrogens that it doesn\'t show' : doubt === 'open' ? 'an oxygen or sulfur on the metal has a bond left over, which may be given a hydrogen' : doubt === 'state' ? 'the metal would be in a higher oxidation state than any it is known in' : doubt === 'halogen' ? 'a halogen is joined to one of its oxygens, nitrogens or sulfurs, not to the metal' : doubt === 'ion' ? 'it has more halides than any neutral compound of the metal. If it is an ion, add its charge' : doubt === 'cluster' ? 'its metal atoms are joined in a chain, as the text doesn\'t show their shape' : doubt === 'cation' ? 'its metal has 19 electrons, as a cation written with no charge does. If it is one, add its +' : doubt === 'carbon' ? 'the metal is joined to an atom that has no bond or lone pair to give' : 'two of its oxygens are joined to each other'}. Check its structure, or draw it.`;

/** A stereo label from the file that the rules don't agree with (the file's stays). */
const stereoFinding = (what: string, d: { file: string; rules: string }): Finding => ({
  type: 'structure.stereo-label', text: `${what} says ${d.file}, but the structure is ${d.rules}. A group label may be read differently.`, facts: `${stereoKey(d.file)}>${stereoKey(d.rules)}`, fix: 'stereo',
});

/** Whether an N is the one of an isocyanide drawn without its charges on a metal, M–C≡N–R: the usual way to draw one, though its N then has four bonds. */
function isocyanideOnMetal(doc: Doc, a: Atom): boolean {
  if (a.z !== 7 || a.charge) return false;
  return (doc.adj.get(a.id) ?? []).some((bid) => {
    const b = doc.bonds.get(bid)!, c = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
    return b.order === 3 && c?.z === 6 && !c.label && !c.charge && doc.neighbors(c.id).some((m) => isMetalAtom(m));
  });
}

/** What atomFindings finds, as its texts. */
export const atomWarnings = (doc: Doc, a: Atom, pairs = 0): string[] => atomFindings(doc, a, pairs).map((f) => f.text);

/** Problems with one atom on its own: too many bonds, an unreadable label, an impossible isotope. */
export function atomFindings(doc: Doc, given: Atom, /** How many lone pairs are drawn on it. */ pairs = 0): Finding[] {
  // (a charge its label says too is one charge: NH3+ with +1 is read as NH3+ is)
  const a = labelOnMetal(doc, given);
  const out: Finding[] = [];
  const add = (type: WarningId, text: string, more?: Partial<Finding>) => { out.push({ type, text, ...more }); };
  // (only where its electrons can be told: not a metal's or a group's)
  const room = pairs > 0 && electronsOf(doc, a.id, true) ? pairCount(doc, a.id) : pairs;
  if (pairs > room) add('structure.lone-pairs', `${SYMBOLS[a.z]} has ${pairs} lone pair${pairs > 1 ? 's' : ''} drawn (room for ${room || 'none'}).`, { facts: String(pairs) });
  // a stereo label from ChemDraw's file that the rules don't agree with (the file's stays)
  const atomLabel = stereoDisagrees('a', a, doc.stereo);
  if (atomLabel) out.push(stereoFinding('The stereo label', atomLabel));
  const wedge = wedgeNote(doc, a);
  if (wedge) add('structure.label-wedge', wedge);
  const orders: number[] = [];
  const realBonds: Bond[] = [];
  // a dative bond leaves both atoms' valences as they were (H3N→BF3); a bond to a metal may be
  // a lone pair the atom gives it (PPh3, a bridging Cl, a pyridine N), so it may go past the valence
  let toMetal = 0, partial = false;
  // (the 1½ ring bonds of an atom with four bonds or more, as a sugar ring's in some old files, can only be
  // single where the ring has no alternating double bonds: looked for only there, as a flat ring atom has three)
  const drawn = (doc.adj.get(a.id) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)!));
  const single = drawn.length > 3 ? drawnAsSingle(doc, drawn.filter((bid) => doc.bonds.get(bid)!.order === 1.5)) : null;
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.order === PARTIAL) partial = true;
    if (outsideValence(b)) { if (b.a2 === a.id && isOxideBond(doc, b)) orders.push(2); continue; } // (the O of an N-oxide drawn N→O is complete)
    realBonds.push(b);
    // a 1½ bond in no ring can't be aromatic: it is drawn, and counts, as single
    orders.push(b.order === 1.5 && (single?.has(bid) || !aromaticBondInRing(doc, bid)) ? 1 : b.order);
    if (isMetalAtom(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1))) toMetal++;
  }
  // (a mass number above hydrogen's on a label typed hydrogen first, ¹³C on HC or HOCH2, is its heavy atom's)
  const headZ = a.z === 1 && a.isotope > 3 && a.label && !a.group ? labelGraph(a.label)?.atoms[0]?.z : undefined;
  const isoZ = headZ !== undefined && labelMarksGoTo(a.z, headZ, a.label, a.isotope) ? headZ : a.z;
  const isotope = a.isotope && !isotopeOk(isoZ, a.isotope) ? `There is no isotope ${a.isotope}${SYMBOLS[isoZ] ?? ''}.` : null;
  // an atom in a transition state is part way between its valences
  if (a.attach || a.multi || partial) { if (isotope) add('structure.isotope', isotope); return out; }
  // metals: no valence check (how many ligands a metal holds varies too much)
  const metal = isMetalAtom(a);
  if ((metal && !a.label) || (isMetalIonBeside(a) && onContactsOnly(doc, a.id))) { if (isotope) add('structure.isotope', isotope); return out; }
  // A label such as pyrrole's NH supplies the lone pair in an odd aromatic ring with no
  // other donor. Otherwise the count includes a double bond.
  const head = a.label ? atomLabelGraph(a, 1)?.atoms[0] : undefined;
  // (an NH or NMe in a pyridone's six-membered ring, whose C=O leaves the ring no double bond for it, gives its pair as well; and
  // an atom that has its double bond drawn, that ring's C=O or a carbon of a ring beside it drawn with double bonds, takes no second one)
  const settled = orders.includes(1.5) && orders.some((o) => o >= 2) && singleInRing(doc, a);
  const gives = !!head && !head.dummy && LONE_PAIR_DONORS.has(head.z);
  const z = settled ? 8 : !a.label ? a.z : gives && (doc.inOddAromaticRing(a.id) || (head.z !== 5 && orders.includes(1.5) && singleInRing(doc, a))) ? head.z : 6;
  // (a charge lets a ring carbon go without a double bond only in an odd-sized carbocyclic ring: cyclopentadienide, not a phenyl anion or a 2-thienyl anion)
  // (and one labeled C, CH, CD or with a group, CMe, as Cp⁻ or fluorenide's C9 may be, with its charge
  // on the atom or typed in the label, CH-: the label names the same carbon)
  const ringCharge = ringCarbonCharge(a);
  // (nor does a singlet carbene in one take a double bond, an imidazol-2-ylidene's C)
  const bonds = valenceOfBonds(orders, z, a.z === 6 && a.radical === 'singlet' ? 1 : !ringCharge || !doc.inOddAromaticRing(a.id) ? 0 : ringCharge);
  // a label giving a metal a lone pair or π-bond (PPh3, NH3, COD) takes no valence from it
  // (a contracted label stands for the group it keeps, whatever its text says)
  const own = a.group ? atomLabelGraph(a, 0) : undefined;
  // (a double bond to a metal is no lone pair given it: COPh on Pd=)
  const ext = a.label && toMetal && !carboxylateOnMetal(doc, a) && !(!a.group && realBonds.some((x) => x.order === 2 || x.order === 3) && (/^C(?!N|O$)/.test(a.label) || acylHead(a.label) || noPairWithBond(a.label, 2) || (head?.z === 6 && !head.aromatic && /[=≡]/.test(a.label) && !isocyanideLabel(a.label)))) && labelDonates(a.label, Math.max(0, bonds - toMetal), own) ? Math.max(0, bonds - toMetal) : bonds;
  const h2 = a.label && !a.group && !NICKNAMES[a.label] ? carbeneHydrogens(onTheLine(a.label), a.charge) : null;
  if (h2) add('structure.label-unsure', `The H₂ in “${given.label}” is read as ${h2 === 'hydrides' ? "two hydrides on the metal, but could be the carbene's own. For that, write SIPr or SIMes" : "the carbene's own, but could be water's. For that, write (IPr)(H₂O) or (IMes)(H₂O)"}.`);
  if (a.label) {
    // (more ligands than the metal has places for, which its text can't place: saved bonded to it. With a hydrate's water, too)
    const spheres = !a.group && !a.charge && onContactsOnly(doc, a.id) ? a.label.split(/[·•]/).map(outerSphere) : [];
    if (!a.group && bracketsUnbalanced(a.label)) add('structure.label-brackets', `The brackets in “${a.label}” don't pair up.`);
    else if (spheres.includes('ambiguous') && !/[·•]0/.test(a.label)) add('structure.label-unsure', `“${given.label}” has more ligands than the metal usually has room for. Put square brackets around the complex, as in [Co(NH₃)₆]Cl₃, so that the ions beside it are told apart.`);
    // (an ion on its own, SO4 with a 2−, HSO4 with a − or typed so, is written as that ion, molfile.ts)
    else if (!a.group && !a.isotope && !a.radical && onContactsOnly(doc, a.id) && loneIon(a.label, a.charge)) { /* nothing to say */ }
    // (one the reading of labels can't take in, written as a text box reads it, molfile.ts: [Fe(CN)6]3−, SO42– with an en dash)
    else if (!a.group && !a.charge && !a.isotope && !a.radical && onContactsOnly(doc, a.id) && !isGenericLabel(a.label) && (!atomLabelGraph(a, 0) || unreadIon(a.label, 0, 0) || bracketedSalt(a.label.trim().normalize('NFKC'))) && (readAsText(a.label, !!doc.adj.get(a.id)?.length) || isLoneCompound(a))) {
      // (but for a metal in no state it is known in, its counts typed in subscript characters, PdCl₂Et₂OH)
      const doubt = isLoneCompound(a) || spheres.some((s) => s) ? undefined : labelDoubt(onTheLine(a.label), 0, 0, true);
      if (doubt === 'state' || doubt === 'ion' || doubt === 'cluster') add('structure.label-unsure', readWrongly(given.label!, doubt));
    }
    // (a sulfate between two metals, each held by an oxygen of its own, which its text can't show)
    else if (!a.group && toMetal > 1 && isOxyanion(a.label)) add('structure.label-unsure', `“${given.label}” may be read wrongly: the metal is joined to an atom that has no bond or lone pair to give. Check its structure, or draw it.`);
    // (nor on an ionic or a dative bond, which takes none of its valence)
    else if (!a.group && chargedDiatomic(a.label, ext, a.charge)) { /* nothing to say */ }
    // (N2, O2 or a group such as CH2CH2 between two atoms, one bond on each of its atoms: within their valences)
    else if (chargedBridge(doc, a)) add('structure.label-unsure', `The charge on “${a.label}” can't be placed, because it is bonded to two atoms, so its formula may be wrong. Draw its two atoms, with the charge on one of them.`);
    else if (labelBridge(doc, a)) { if (labelBridge(doc, a)!.gives !== undefined) add('structure.label-unsure', `This N2 is read as part of a neutral ligand, ${n2Ligand(doc, a)}, that gives the metal a lone pair. Draw its two atoms if you mean another form.`); if (arrowUnsaid(doc, a)) add('structure.label-unsure', whichAtom(doc, a)); }
    else if (!atomLabelGraph(a, ext) || (!a.group && unreadIon(a.label, ext, a.charge))) add('structure.label-unread', `“${a.label}” can't be read as chemistry, so it's excluded from the formula and mass.`);
    else {
      // (the label's first atom may give the metal a lone pair: THF's O, DMSO's S)
      // (a bridging OMe or Cl may go past its valence by its bonds to metals)
      // (a contracted group's valence was checked as drawn before it was contracted)
      // (a bond at a later atom of the label, the far CH2 of NH2CH2CH2, takes that atom's room, as the
      // writer joins it there: only the rest count on the first atom, and the later ones on theirs)
      const later = metal || a.group ? null : laterJoins(doc, a, ext, ext !== bonds);
      const headExt = later ? Math.max(0, ext - later.taken) : ext;
      // (on a metal's label, only hydrogens written on its first atom past a main-group metal's highest
      // valence: SnH3 on two carbons, SnH5, which the engine can't take as written; a ligand count is not checked)
      // (a one-atom label, SnH3 or AlH3, as the molfile writer counts it (statedValence): every bond,
      // one to a metal too, as a metal's label gives no lone pair, and the charge's highest valence, so an SnH3 on a carbon and Pt or an
      // SnH4− the writer can't keep is said; review of the #1300 fix)
      // (bonds from a label that gives its lone pair, NH3 on AlH3, count no more than the writer counts them;
      // and a hydrogen-first label, H3Sn, as its element-first spelling; outside review of PR #1232)
      const stated = a.group ? null : statedOver(a, bonds - (metal ? givenToIt(doc, a) : 0));
      const ate = metal && !a.group ? ateOver(a, ext - givenToIt(doc, a)) : null;
      // (a listed compound on its own, NH4Cl or HNO3, has too many bonds only when its text is read atom by atom)
      const lone = !bonds && !a.group && onContactsOnly(doc, a.id) && isLoneCompound(a);
      const giving = {};
      const over = a.group || lone ? [] : ate ? [ate] : stated ?? (metal
        // (and a zinc, cadmium or mercury with a group before it, ClHgPPh3 between two atoms, which has one bond for the structure)
        ? labelOverValent(a.label, ext, a.charge).filter((o) => o.atom === 0 && (o.h > 0 || (ext > 0 && /^(?!Tp).*(?:Zn|Cd|Hg)/.test(a.label!) && (leadingMetal(a.label!) === null || /^\(\(.{4,12}\)2(?:N|CH)\)2[A-Z]/.test(a.label!)))) && o.used - o.max > toMetal)
        // (a C has no lone pair for a metal: COPh on a carbon and Pd is over its valence; nor has a P with five bonds of its own)
        : [...labelOverValent(a.label, headExt, a.charge).filter((o) => (o.atom !== 0 || o.used - o.max > ((o.z === 15 && o.used - headExt >= o.max) || ((o.z === 6 || o.z === 14 || (o.z === 7 && o.max > 3) || (o.z === 16 && o.max > 5)) && ((ext === bonds && realBonds.length === 1) || bonds > toMetal || realBonds.some((x) => x.order > 1) || noPairWithBond(a.label!, 1))) ? 0 : toMetal)) && !givesInLabel(a.label!, headExt, o, giving)), ...(later?.over ?? []),
          // (an isocyanide, MeNC or tBuNC, is a whole molecule: its C⁻ of R–N⁺≡C⁻ has a lone pair for a metal
          // and no room for a bond to a carbon)
          ...(headExt > 0 && !a.charge && isocyanideLabel(a.label) ? [{ atom: 0, z: 6, used: 3 + headExt, max: 3, h: 0 }] : [])]);
      // (O2SCH2 between two atoms has both bonds on its first O, a sulfinate's: said, as SO2CH2 is the group with one at each end)
      const retype = !a.group && !later && realBonds.length === 2 ? linkRetyped(a.label, realBonds[0].order, realBonds[1].order) : null;
      if (retype) add('structure.label-unsure', `“${a.label}” has both of its bonds on its first atom. Type ${retype} for the group with a bond at each end.`);
      else if (over.length) {
        const o = over[0];
        const charge = maxValence(o.z, a.charge) === o.max ? a.charge : 0;
        add('structure.too-many-bonds', tooManyText(`${SYMBOLS[o.z] ?? '?'} in “${a.label}”`, o.z, charge, o.used, o.max));
      } else if (!a.asTyped && !a.group && !(a.fileLabel && a.hByRule)) {
        // (typed on its own, N or NH2 is that atom or radical as written; and a ChemDraw file's label
        // with no hydrogen count of its own has the valence rule's hydrogens, as molfile.ts shownValence
        // and the electron count read it, so a bare N on one bond is an amine, not an N short of bonds)
        // (an η-bonded ligand's atom, the CH2 or CH of an allyl or Cp, by its bonds as the molfile
        // writer writes them out, however they are drawn, and as the anion where it writes it so)
        const haptic = hapticReading(doc, a.id);
        const written = haptic ? realBonds.map((b) => haptic.kekule.get(b.id) ?? (b.order === 1.5 && !aromaticBondInRing(doc, b.id) ? 1 : b.order)) : orders;
        const few = tooFewBonds(a, written, haptic?.charged.get(a.id));
        // (or a dative bond that several of its atoms could give the pair for)
        const say: { several?: boolean } = {}, ends = metalEnds(doc, a.id, say);
        // (and beside its other bonds, CH(OH)(NH2)'s: arrowStart)
        if (!ends.size && arrowUnsaid(doc, a)) say.several = true;
        // (whatever way the label was read: hydrogens it doesn't write, or a peroxide it doesn't name, mean it was likely meant as something else)
        const doubt = few || later?.taken || lone ? undefined : doubtful(a, headExt, toMetal, !doc.adj.get(a.id)?.length) ?? (toMetal && !headExt && !ends.size && givesFromCarbon(a.label) ? 'carbon' : undefined)
          // (a salt between two metals, CH3COONa: which atoms hold them isn't told by its text)
          ?? (toMetal > 1 && !a.group && !headExt && saltAnionAt(a.label) !== null ? 'carbon' : undefined);
        if (few) add('structure.too-few-bonds', few);
        else if (say.several) add('structure.label-unsure', whichAtom(doc, a));
        else if (doubt) add('structure.label-unsure', readWrongly(given.label!, doubt));
      }
    }
  } else {
    let max = hypervalentAnionMax(a.z, a.charge) ?? maxValence(a.z, a.charge);
    const rad = radicalElectrons(a);
    // (a sulfur, selenium or tellurium drawn with an odd number of bonds past its own two, and no charge
    // or radical, is one bond past a valence it has: three bonds are a sulfonium's, as the label SMe says
    // when it is drawn between two atoms. Aromatic bonds, a thiophene's, are left to the ring)
    if (max !== undefined && !a.charge && !rad && [16, 34, 52].includes(a.z) && !orders.includes(1.5) && bonds >= 3 && bonds % 2 === 1 && bonds < max) max = bonds - 1;
    // a carbonyl ligand's O (M–C≡O)
    const carbonyl = metalCarbonyl(doc, a) || isocyanideOnMetal(doc, a) ? 1 : 0;
    if (max !== undefined && bonds + rad > max + toMetal + carbonyl) {
      // (an N with exactly four bonds and nothing else to explain them is an ammonium or iminium N without its charge)
      const plus = a.z === 7 && !a.charge && !rad && !toMetal && bonds === 4 && !orders.includes(1.5) && ammonium(doc, a);
      add('structure.too-many-bonds', tooManyText(species(a.z, a.charge), a.z, a.charge, bonds, max, rad), plus ? { fix: 'plus' } : undefined);
    }
  }
  if (isotope) add('structure.isotope', isotope);
  const shared = pairToMetals(doc, a);
  if (shared) add('structure.shared-lone-pair', `N${a.label ? ` in “${a.label}”` : ''} gives its one lone pair to ${shared > 2 ? 'more than two metals' : shared > 1 ? 'two metals' : 'a metal and another atom'}.`);
  return out;
}

/**
 * Is an N with four bonds certainly an ammonium or iminium N, on carbons and hydrogens with at most one double bond? A nitro
 * group's, an azide's, a diazo compound's, an N-oxide's or an isocyanide's has its − to draw as well, or another bond.
 */
function ammonium(doc: Doc, a: Atom): boolean {
  let double = 0;
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!, o = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!;
    if (o.label || o.charge || o.radical || (o.z !== 6 && o.z !== 1) || b.order > 2) return false;
    if (b.order === 2) { double++; if ((doc.adj.get(o.id) ?? []).some((x) => x !== bid && doc.bonds.get(x)!.order > 1)) return false; }
  }
  return double < 2;
}

/** Could the pair of a dative bond from a label with other bonds too be from several of its atoms (arrowStart)? */
const arrowUnsaid = (doc: Doc, a: Atom): boolean => (doc.adj.get(a.id) ?? []).some((bid) => { const say: { several?: boolean } = {}, b = doc.bonds.get(bid)!; if (b.a1 === a.id) arrowStart(doc, b, say); return !!say.several; });
/** Asks which atom of a label its dative bonds are from. */
const whichAtom = (doc: Doc, a: Atom): string => drawnFrom(doc, a.id) > 1 ? `The dative bonds from “${a.label}” could be from several of its atoms. Draw each from the letter of the one you mean, or draw the label out.` : `The ${(doc.adj.get(a.id) ?? []).some((id) => doc.bonds.get(id)?.display === 'dative') ? 'dative ' : ''}bond from “${a.label}” could be from several of its atoms. Draw it from the letter of the one you mean, or draw the label out.`;
/** How many dative bonds start at an atom. */
const drawnFrom = (doc: Doc, id: number): number => (doc.adj.get(id) ?? []).filter((bid) => { const b = doc.bonds.get(bid)!; return b.display === 'dative' && b.a1 === id; }).length;

/** How many metals an uncharged N that already has its three bonds, a pyridine's or an amine's, gives its one lone pair to, where they are two or more, or 1 for a metal and another atom (a boron); else 0. */
function pairToMetals(doc: Doc, a: Atom): number {
  if (a.charge || a.multi || a.attach || a.radical) return 0;
  let own = 0, double = false;
  const metals = new Set<number>();
  for (const bid of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(bid)!, other = doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1);
    if (b.order > 1 && !outsideValence(b)) double = true;
    if (isMetalAtom(other)) { if (b.order === 1 && b.display !== 'hydrogen' && b.display !== 'ionic' && (b.display !== 'dative' || b.a1 === a.id)) metals.add(other!.id); } else if (!outsideValence(b)) own += b.order;
  }
  if (metals.size < 2) return 0;
  // (not one side-on, N₂ or a nitrile whose other atom is on one of those metals too: its π electrons make that bond)
  // (an amine has none: one whose CH2 is on one of them, and one that a hydrogen or ionic bond joins to a group there, still have one pair)
  if (double && (doc.adj.get(a.id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!, n = b.a1 === a.id ? b.a2 : b.a1; return !outsideValence(b) && !metals.has(n) && (doc.adj.get(n) ?? []).some((x) => { const y = doc.bonds.get(x)!; return metals.has(y.a1 === n ? y.a2 : y.a1); }); })) return 0;
  if (!a.label) return a.z === 7 && own === 3 ? metals.size : 0;
  // (its N may be a later atom, PhCH2NH2, or one of two that three metals share, H2NCH2CH2NH2: metalEnds)
  // (by the atoms each gives its pair to: a second bond to the same metal is none)
  const by = new Map<number, Set<number>>(), say: { several?: boolean } = {}, ends = metalEnds(doc, a.id, say);
  // (nor where which atom each starts from is asked already)
  if (say.several) return 0;
  for (const [bid, e] of ends) {
    const b = doc.bonds.get(bid)!, other = b.a1 === a.id ? b.a2 : b.a1;
    if (e.gives) by.set(e.k, (by.get(e.k) ?? new Set()).add(other));
  }
  const g = own ? null : atomLabelGraph(a, 0), shared = [...by].filter(([k, on]) => on.size > 1 && g?.atoms[k]?.z === 7).map(([k, on]) => ({ k, on: [...on].filter((x) => metals.has(x)).length }));
  const twice = shared.length ? shared.reduce((m, x) => (x.on > m.on ? x : m)) : undefined, at = twice?.k ?? 0, on = twice?.on ?? metals.size, n = g?.atoms[at];
  // (one with another atom that can hold a metal may bridge by both: pyrazine, ethylenediamine)
  // (nor C5H10NH, which between two metals is a chain, joined by its carbon, nor HCN, a linker there)
  if (!g || n?.z !== 7 || /^(?:C[45]H(?:8|10)NH|HCN|NCH)$/.test(a.label) || n.charge || n.dummy || (!twice && g.atoms.some((x, i) => i !== at && !x.dummy && LONE_PAIR_DONORS.has(x.z)))) return 0;
  return valenceOfBonds(g.bonds.filter((b) => b.a === at || b.b === at).map((b) => b.order), 7) + (n.hCount ?? 0) === 3 ? on : 0;
}

/**
 * A label that is one element with its hydrogens written out ("P", "NH", "B") fixes how many
 * hydrogens the atom has, so too few bonds is a problem too: the formula would not match what
 * is drawn. (Labels left to work out their own hydrogens never get this warning.)
 */
function tooFewBonds(a: Atom, orders: number[], extraCharge = 0): string | null {
  const label = a.label!, charge = a.charge + extraCharge;
  const toks = tokenize(chargeAsUsual(label));
  if (!toks.length || toks[0].kind !== 'el' || toks[0].count > 1) return null;
  if (toks.slice(1).some((t) => t.kind !== 'el' || t.text !== 'H')) return null;
  const z = elementNumber(toks[0].text);
  if (z === undefined) return null;
  const h = toks.slice(1).reduce((s, t) => s + t.count, 0);
  const signed = toks.reduce((s, t) => s + (t.charge ? (/[-−]/.test(t.charge) ? -1 : 1) * Number(t.charge.replace(/[^0-9]/g, '') || '1') : 0), 0);
  const min = minValence(z, charge + signed);
  // aromatic bonds counted at most (as for pyridine N), so only a real shortfall is reported
  const used = valenceOfBonds(orders, 6) + h + radicalElectrons(a);
  if (min === undefined || used >= min) return null;
  return `${SYMBOLS[z] ?? '?'} in “${label}” has ${bondsText(used)} (min ${min})`;
}

/**
 * A rough check that a mass number fits the element: at least as many nucleons as protons,
 * and not far beyond the heaviest known isotopes (about three times the atomic number; for the lightest elements the
 * heaviest that has been seen, ⁷H to ²²C, so that a 13 is never a hydrogen's: NUBASE2020, Chin. Phys. C 2021, 45, 030001).
 */
const HEAVIEST = [16, 7, 10, 13, 16, 21, 22];
export function isotopeOk(z: number, mass: number): boolean {
  return Number.isInteger(mass) && mass >= z && mass <= (HEAVIEST[z] ?? 3 * z + 16);
}

/**
 * A single bond on its own between two plain carbons, which reads as ethane. Not one drawn to be
 * something else (a dative, ionic or hydrogen bond), nor one whose ends already show what they are:
 * a radical (the ethyl radical), an isotope or a shown carbon (H3C–CH3).
 */
export function isLoneBond(doc: Doc, b: Bond): boolean {
  if (b.order !== 1 || b.display === 'dative' || b.display === 'ionic' || b.display === 'hydrogen') return false;
  const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
  if (!p || !q || p.label || q.label || p.z !== 6 || q.z !== 6 || p.charge || q.charge) return false;
  if (p.radical || q.radical || p.isotope || q.isotope || p.showCarbon || q.showCarbon) return false;
  return doc.degree(p.id) === 1 && doc.degree(q.id) === 1;
}

const LONE_BOND = 'A single bond on its own reads as ethane. If it is meant as a line, draw it with the line tool.';
const PART_AROMATIC = 'This aromatic bond counts as a single bond, because it is not in a complete aromatic ring. Make every bond of the ring aromatic, or draw double bonds.';
const LONE_AROMATIC_RING = 'This ring is drawn aromatic but counts as single bonds, because its atoms can\'t each have a double bond. Give it its charge, or bond a metal to its middle.';
const NOT_AROMATIC_RING = 'This ring is drawn aromatic but counts as single bonds, because its atoms can\'t each have a double bond. Draw its single and double bonds instead.';
const LIGAND_ON_LINES = 'This ligand is drawn aromatic but counts as single bonds, so its hydrogens are wrong. Bond the metal to its middle instead of to its atoms.';
/** The largest ring looked for through an aromatic bond that is in no aromatic ring: larger ones are too slow to look for in a big drawing. */
const PART_RING_LIMIT = 24;

/** Whether an aromatic bond is drawn as one line, with no circle in its ring to say what it is (a file's ring with one has both). */
const looksPlain = (b: Bond) => !!b.plain && !b.circle;

/**
 * Those of these bonds that are drawn as aromatic but count as single in the formula, the mass and SMILES
 * (aromaticAsSingle): the three double bonds of a pyridine made aromatic and the bonds between them not, say, which
 * reads as piperidine. Not one drawn as a plain line, as some files have single bonds, nor one of a Cp ring or allyl a
 * metal is bonded to the middle of, which is written with its metal, or to each atom of where that gives each its
 * hydrogens (C5H5 and C3H5, not Cp* or an indenyl), nor one out of a true aromatic
 * ring, as some files draw toluene's CH3, which can only be single. A ring aromatic all the way around that has no
 * Kekulé structure (a Cp ring with no charge or metal yet) has one warning, on its first bond. Gives each bond's warning.
 */
export const partAromatic = (doc: Doc, bonds: Iterable<Bond>): Map<number, string> => new Map([...aromaticFindings(doc, bonds)].map(([id, f]) => [id, f.text]));

/** partAromatic's warnings with their types; one about a whole ring system names its bonds. */
function aromaticFindings(doc: Doc, bonds: Iterable<Bond>): Map<number, Finding> {
  const drawn: Bond[] = [];
  for (const b of bonds) if (b.order === 1.5 && !looksPlain(b)) drawn.push(b);
  const out = new Map<number, Finding>();
  if (!drawn.length) return out;
  // the bonds within an odd ring or chain with a metal on its middle, of the ring systems these bonds are in: the
  // engine's file has them written out already (molfile.ts), and takes the rings fused to them on their own
  const written = new Map<number, number>();
  const onLines = new Set<number>(), asMiddle = new Set<number>();
  {
    const seen = new Set(drawn.map((b) => b.id));
    for (const id of seen) {
      const b = doc.bonds.get(id)!;
      for (const a of [b.a1, b.a2]) {
        for (const n of doc.adj.get(a) ?? []) {
          const x = doc.bonds.get(n)!;
          if (x.order === 1.5) seen.add(n);
          else if (isMetalAtom(doc.atoms.get(x.a1 === a ? x.a2 : x.a1))) onLines.add(x.a1 === a ? x.a2 : x.a1);
        }
        for (const c of doc.centresOf.get(a) ?? []) {
          const p = doc.atoms.get(c);
          if (!p?.multi || p.variable || p.multi.length % 2 === 0 || !doc.degree(c)) continue;
          const o = b.a1 === a ? b.a2 : b.a1;
          if (p.multi.includes(o)) written.set(id, 1);
        }
      }
    }
    // (or with a line from the metal to each of its atoms, lineLigands, an even one too)
    for (const l of lineLigands(doc, onLines, { has: (id) => !doc.atoms.get(id)?.multi })) {
      const hapto = doc.haptoWritten(l.atoms[0]);
      if (![...l.lines.values()].every((b) => hapto?.spokes.has(b.id))) continue;
      // (only the bonds the ligand has an order written for: a diene's, an even chain, are single as they are alone)
      const at = new Set(l.atoms);
      // (what is wrong there is not that the metal is on lines: its middle would give the same)
      for (const b of l.lines.values()) asMiddle.add(b.id);
      for (const a of at) for (const n of doc.adj.get(a) ?? []) { const x = doc.bonds.get(n)!; if (x.order === 1.5 && at.has(x.a1) && at.has(x.a2) && hapto!.kekule.has(n)) written.set(n, 1); }
    }
  }
  // (with the 1½ bonds next to each: whether one out of a ring can only be single depends on the ring, which an edit
  // near its far end alone doesn't bring in)
  const near = drawn.flatMap((b) => [b.a1, b.a2].flatMap((a) => (doc.adj.get(a) ?? []).filter((n) => doc.bonds.get(n)!.order === 1.5)));
  const single = aromaticAsSingle(doc, new Set([...drawn.map((b) => b.id), ...near].filter((id) => !written.has(id))), written);
  // A ring or allyl drawn with a bond from the metal to each of its carbons: single bonds give a carbon its hydrogens where
  // it has two other bonds at most (CH of C5H5), but one too many where it has a third, to a substituent or a fused ring.
  const metals = (id: number) => doc.neighbors(id).filter((n) => isMetalAtom(n) && !asMiddle.has(doc.bondBetween(id, n.id)!.id));
  const onMetal = (b: Bond) => { const m = metals(b.a1); return m.length > 0 && metals(b.a2).some((x) => m.includes(x)); };
  const rightOnMetal = (id: number) => {
    const a = doc.atoms.get(id)!;
    return a.z === 6 && !a.label && !a.charge && !a.radical && metals(id).length === 1 && doc.degree(id) <= 3;
  };
  // An atom of an aromatic ring, drawn with 1½ or alternating bonds: a bond out of the ring at it can only be single.
  const ofAromatic = (id: number) => (doc.adj.get(id) ?? []).some((n) => {
    const b = doc.bonds.get(n)!;
    if (b.order === 2) return !!doc.ringThroughBond(n);
    return b.order === 1.5 && (written.has(n) || (aromaticBondInRing(doc, n) && (onMetal(b) || !single.has(n))));
  });
  const covalent = (b: Bond) => !outsideValence(b) && !isMetalAtom(doc.atoms.get(b.a1)) && !isMetalAtom(doc.atoms.get(b.a2));
  const seen = new Set<number>();
  for (const b of drawn) {
    if (!single.has(b.id) || written.has(b.id)) continue;
    if (!aromaticBondInRing(doc, b.id)) {
      if (onMetal(b) && rightOnMetal(b.a1) && rightOnMetal(b.a2)) continue;
      // (one in a ring that is aromatic only part of the way around is warned about, beside a benzene ring too)
      if ((!ofAromatic(b.a1) && !ofAromatic(b.a2)) || doc.ringThroughBond(b.id, PART_RING_LIMIT, covalent)) out.set(b.id, onMetal(b) ? { type: 'structure.not-aromatic', text: LIGAND_ON_LINES } : { type: 'structure.partly-aromatic', text: PART_AROMATIC });
      continue;
    }
    if (seen.has(b.id)) continue;
    // the ring system, whichever of its bonds is met first
    const system = new Set([b.id]), atoms = new Set<number>();
    for (const id of system) {
      const x = doc.bonds.get(id)!;
      for (const a of [x.a1, x.a2]) {
        atoms.add(a);
        for (const n of doc.adj.get(a) ?? []) if (single.has(n) && !written.has(n) && aromaticBondInRing(doc, n)) system.add(n);
      }
    }
    for (const id of system) seen.add(id);
    const lines = new Map<number, number>();
    for (const a of atoms) for (const m of metals(a)) lines.set(m.id, (lines.get(m.id) ?? 0) + 1);
    if ([...lines.values()].includes(atoms.size) && [...atoms].every(rightOnMetal)) continue;
    let first = b.id;
    for (const id of system) { const x = doc.bonds.get(id)!; if (id < first && !looksPlain(x)) first = id; }
    // (one odd ring of atoms with room for a double bond, Cp or a tropylium ring: a charge or a metal is what it lacks)
    const lacksCharge = system.size === atoms.size && atoms.size % 2 === 1
      && [...atoms].every((a) => doc.degree(a) <= 3 && !(doc.adj.get(a) ?? []).some((n) => doc.bonds.get(n)!.order >= 2));
    out.set(first, { type: 'structure.not-aromatic', text: [...lines.values()].some((k) => k >= 2) ? LIGAND_ON_LINES : lacksCharge ? LONE_AROMATIC_RING : NOT_AROMATIC_RING, ring: [...system] });
  }
  return out;
}

const ON_ATOM = 'This atom is almost on top of another one, and the two are not joined.';
const ON_BOND = 'This atom sits on a bond it is not part of.';
const BY_OTHER = 'This atom is very close to another structure, and the two are not joined.';
const IN_RING = 'This atom is inside a ring and not joined to it.';

/** Whether an atom's warnings are only about where it is drawn beside another structure or in a ring, which never stops it from being read or copied. */
export const onlyPlace = (text: readonly string[]): boolean => text.every((t) => t === BY_OTHER || t === IN_RING);

/** Black, or the drawing's own color: a structure in another color may be a note drawn over it. */
const plainInk = (color: string | undefined): boolean => !color || /^#0{3}(?:0{3})?$|^black$/i.test(color);

/** An atom drawn in black, and every bond at it. */
const inBlack = (doc: Doc, a: Atom): boolean => plainInk(a.color) && (doc.adj.get(a.id) ?? []).every((bid) => plainInk(doc.bonds.get(bid)!.color));

/** The atoms bonded to an atom, as one number to compare: 0 for none. */
function joinedTo(doc: Doc, id: number): number {
  let sum = 0;
  for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; sum += Math.imul((b.a1 === id ? b.a2 : b.a1) + 1, 0x9e3779b1) >>> 0; }
  return sum;
}

/** How far from a loose atom the atoms of a ring round it are looked for: 2.2 bond lengths, of the longest bonds where they are longer than the drawing's (up to three times). */
const looseReach = (doc: Doc): number => 2.2 * Math.max(doc.style.bondLength, Math.min(doc.maxBondLength, 3 * doc.style.bondLength));

/** An atom whose place says something about what it is joined to: not a metal, an ion (one its label writes, SO42−, too), a radical or an attachment point, nor one drawn in color. */
function placed(doc: Doc, a: Atom): boolean {
  return !a.multi && !a.attach && !a.radical && !isMetalAtom(a) && inBlack(doc, a) && !a.charge && !ionCharge(a, doc);
}

/**
 * Are two atoms in one structure (the usual case, a few bonds apart, told without walking all of it)?
 * `walked` keeps each structure walked, by atom, so two large ones lying over each other are walked once, not once for every pair of atoms.
 */
function sameStructure(doc: Doc, a: number, b: number, walked: Map<number, Set<number>>): boolean {
  const near = new Set([a]);
  let front = [a];
  for (let k = 0; k < 6 && front.length; k++) {
    const next: number[] = [];
    for (const id of front) for (const n of doc.neighbors(id)) {
      if (n.id === b) return true;
      if (!near.has(n.id)) { near.add(n.id); next.push(n.id); }
    }
    front = next;
  }
  // (a ring held through a metal's multicenter point is in the metal's structure though no bond of its own leads there)
  let whole = walked.get(a);
  if (!whole) for (const id of (whole = doc.fragmentOf(a))) walked.set(id, whole);
  return whole.has(b);
}

function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): { d: number; t: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  return { d: Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy), t };
}

/** The most atoms of a structure looked at again after an edit beyond those one bond from it (nearest the edit first). */
const FRAGMENT_LIMIT = 250;

/** All warnings in a drawing, kept up to date as it changes. */
export class StructureChecks {
  /** What is found by atom id and by bond id (only entries with at least one), ignored or turned off or not. */
  private readonly onAtoms = new Map<number, Finding[]>();
  private readonly onBonds = new Map<number, Finding[]>();
  /** Goes up whenever the set of warnings changes. */
  version = 0;
  private watch: AtomWatch;
  /** Atoms linked by closeness (either way round), so moving one re-checks the other. */
  private links = new Map<number, Set<number>>();
  /** Atoms of figures hidden at the last update: hiding or showing a figure changes no atom, but what is close to them. */
  private held: ReadonlySet<number> = new Set();
  /** The structures walked by sameStructure in this update. */
  private walked = new Map<number, Set<number>>();
  /** The bonds at each atom when last looked at (joinedTo). */
  private joined = new Map<number, number>();
  /** The atoms each multicenter point stood for when last looked at. */
  private centres = new Map<number, number[]>();

  /** Warnings by bracket id: a repeat label that counts for nothing (unpairedRepeats). */
  private readonly onBrackets = new Map<number, Finding[]>();
  private bracketsAt = -1;
  /** The brackets whose warning came or went at the last update. */
  bracketsChanged: number[] = [];

  /** The types of warnings turned off for the file the drawing is in: the drawing's own, or those of the slide deck, document or workbook around it. */
  fileOff: () => readonly string[] | undefined = () => this.doc.style.warningsOff;

  constructor(private doc: Doc) {
    this.watch = doc.watchAtoms();
  }

  /** How many lone pairs are drawn on each atom, and the drawing they were counted in. */
  private pairs = new Map<number, number>();
  private pairsAt = -1;

  /** Counts the lone pairs drawn on each atom, and has the atoms with more or fewer than before looked at again. */
  private countPairs(): void {
    const doc = this.doc;
    if (this.pairsAt === doc.version) return;
    this.pairsAt = doc.version;
    const now = new Map<number, number>();
    for (const s of doc.shapes.values()) {
      const id = isLonePair(s) && symbolShown(doc, s) ? pairOwner(doc, s) : null;
      if (id !== null) now.set(id, (now.get(id) ?? 0) + 1);
    }
    for (const id of new Set([...now.keys(), ...this.pairs.keys()])) if (now.get(id) !== this.pairs.get(id)) this.watch.ids.add(id);
    this.pairs = now;
  }

  /** Looks for repeat brackets with no partner, in a drawing with a structure to count. */
  private checkBrackets(): void {
    const doc = this.doc;
    this.bracketsChanged = [];
    if (this.bracketsAt === doc.version) return;
    this.bracketsAt = doc.version;
    const now = new Map((doc.atoms.size ? unpairedRepeats(doc) : []).map((s): [number, Finding[]] => [s.id, [{ type: 'structure.repeat-bracket', text: unpairedRepeatText(s) }]]));
    for (const id of new Set([...now.keys(), ...this.onBrackets.keys()])) if (!sameList(now.get(id), this.onBrackets.get(id))) this.bracketsChanged.push(id);
    if (!this.bracketsChanged.length) return;
    this.onBrackets.clear();
    for (const [id, text] of now) this.onBrackets.set(id, text);
    this.version++;
  }

  /** Recheck these atoms and the atoms that carry warnings for these bonds' stereo labels. */
  recheck(atoms: Iterable<number>, bonds: Iterable<number> = []): void {
    for (const id of atoms) this.watch.ids.add(id);
    for (const bid of bonds) {
      const b = this.doc.bonds.get(bid);
      if (b) this.watch.ids.add(b.a1);
    }
  }

  /**
   * Bring the warnings up to date with the drawing. Returns the atoms whose warnings changed
   * (including the ends of bonds whose warnings changed), or null when everything was redone.
   */
  update(): number[] | null {
    const w = this.watch;
    const doc = this.doc;
    this.walked.clear();
    const held = figureHeld(doc).hidden.atoms;
    for (const [from, other] of [[held, this.held], [this.held, held]]) for (const id of from) if (!other.has(id)) w.ids.add(id);
    this.held = held;
    this.countPairs();
    this.checkBrackets();
    if (w.all) {
      w.all = false;
      w.ids.clear();
      this.onAtoms.clear();
      this.onBonds.clear();
      this.links.clear();
      this.centres.clear();
      this.joined.clear();
      for (const a of doc.atoms.values()) { this.checkAtom(a, null); if (a.multi) this.centres.set(a.id, a.multi); const to = joinedTo(doc, a.id); if (to) this.joined.set(a.id, to); }
      const part = aromaticFindings(doc, doc.bonds.values());
      for (const b of doc.bonds.values()) { const found = this.bondFindings(b, part.get(b.id)); if (found) this.onBonds.set(b.id, found); }
      this.version++;
      return null;
    }
    if (!w.ids.size) return [];
    const queue = [...w.ids];
    w.ids.clear();
    const todo = new Set(queue);
    const add = (o: number) => { if (!todo.has(o)) { todo.add(o); queue.push(o); } };
    const aromatic = new Set(queue);
    const dirty = queue.length;
    /** Atoms with a bond drawn or taken away: two structures may be one now, or one two, and a ring may be open or closed. */
    const rejoined = queue.filter((id) => {
      const now = joinedTo(doc, id), was = this.joined.get(id) ?? 0;
      if (now) this.joined.set(id, now); else this.joined.delete(id);
      return now !== was;
    });
    // Each entry in joined is now an atom with at least one bond.
    const loosed = new Set<number>();
    const lookForLoose = this.joined.size !== doc.atoms.size;
    for (let k = 0; k < dirty; k++) {
      const id = queue[k];
      // atoms that were close to a changed atom need looking at again
      for (const o of this.links.get(id) ?? []) {
        this.links.get(o)?.delete(id);
        add(o);
      }
      this.links.delete(id);
      const a = doc.atoms.get(id);
      // the ring a metal is, or was, on the middle of: whether its aromatic bonds count as single depends on it
      for (const m of [...(this.centres.get(id) ?? []), ...(a?.multi ?? [])]) if (doc.atoms.has(m)) { aromatic.add(m); add(m); }
      if (a?.multi) this.centres.set(id, a.multi);
      else this.centres.delete(id);
      // and so do atoms that a changed atom's bonds now run over
      if (!a) continue;
      // (a loose atom may now be inside the ring, or outside it: ringAround looks as far)
      if (lookForLoose && doc.adj.get(id)?.length) for (const o of doc.atomsNear(a, looseReach(doc))) if (!doc.adj.get(o.id)?.length) this.addLoose(o.id, add, loosed);
      const r = TOO_CLOSE_BOND * doc.style.bondLength * (a.s ?? 1);
      for (const n of doc.neighbors(id)) {
        aromatic.add(n.id);
        const mid = { x: (a.x + n.x) / 2, y: (a.y + n.y) / 2 };
        for (const o of doc.atomsNear(mid, Math.hypot(a.x - n.x, a.y - n.y) / 2 + r)) add(o.id);
      }
    }
    // What a warning depends on can be bonds away (a ring that was opened, an onium next door that
    // is no longer saturated, a metal a carbonyl hangs on, a Cp ring's metal through its multicenter
    // point), so the structure the edit is in is looked at again, nearest atoms first: every atom one
    // bond away, however many were edited, then on up to FRAGMENT_LIMIT more, so a drag in a huge
    // drawing stays quick.
    const linked = (id: number): number[] => {
      const out = doc.neighbors(id).map((n) => n.id);
      // (a multicenter point and the atoms it stands for are joined too, both ways)
      for (const c of doc.centresOf.get(id) ?? []) out.push(c);
      for (const m of doc.atoms.get(id)?.multi ?? []) out.push(m);
      return out;
    };
    const seen = new Set<number>();
    let front: number[] = [];
    for (let k = 0; k < dirty; k++) if (doc.atoms.has(queue[k]) && !seen.has(queue[k])) { seen.add(queue[k]); front.push(queue[k]); }
    let budget = FRAGMENT_LIMIT;
    for (let depth = 0; front.length && (depth === 0 || budget > 0); depth++) {
      const next: number[] = [];
      for (const id of front) for (const n of linked(id)) {
        if (seen.has(n) || !doc.atoms.has(n) || (depth > 0 && budget <= 0)) continue;
        seen.add(n);
        add(n);
        next.push(n);
        if (depth > 0) budget--;
      }
      front = next;
    }
    if (rejoined.length) this.nearAgain(rejoined, seen, add, loosed);
    // A distant bond or donor can change the valence at a ring atom. Follow 1½ bonds
    // from the edited atoms and their neighbors even if an edit has opened the ring.
    // (The whole system joined by 1½ bonds is looked at again, not only the rings through the
    // edit: which ring N carries the H is settled for the whole fused system at once, ringNH and
    // systemKekule, so an edit in one ring of a fused system such as purine can move the NH in the other.
    // The set grows while it is walked, which a Set's iteration allows; each atom is seen once.)
    for (const id of aromatic) {
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (b.order !== 1.5) continue;
        aromatic.add(b.a1 === id ? b.a2 : b.a1);
        add(id);
      }
    }
    const changed: number[] = [];
    // (as checkAtom adds atoms only for closeness, the bonds to look at are those of the atoms queued now)
    const aromaticBonds = new Set<Bond>();
    for (const id of queue) for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (b.order === 1.5) aromaticBonds.add(b);
    }
    const part = aromaticFindings(doc, aromaticBonds);
    const looked = new Set(queue);
    for (let k = 0; k < queue.length; k++) {
      const id = queue[k];
      const a = doc.atoms.get(id);
      const before = this.onAtoms.get(id);
      if (!a) {
        if (before) { this.onAtoms.delete(id); changed.push(id); }
        continue;
      }
      this.checkAtom(a, add);
      if (!sameList(before, this.onAtoms.get(id))) changed.push(id);
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        const had = this.onBonds.get(bid);
        // (a ring's bonds are all looked at only with the atoms queued at first)
        const says = this.bondFindings(b, (looked.has(id) ? undefined : had?.find((f) => RING_TYPES.has(f.type))) ?? part.get(bid));
        if (sameList(says, had)) continue;
        if (says) this.onBonds.set(bid, says);
        else this.onBonds.delete(bid);
        changed.push(b.a1, b.a2);
      }
    }
    // bonds that no longer exist
    for (const bid of this.onBonds.keys()) if (!doc.bonds.has(bid)) this.onBonds.delete(bid);
    if (changed.length) this.version++;
    return changed;
  }

  /** Has a loose atom looked at again, and the atoms it was close to: one inside a ring now has that warning alone, and they have none for it. `done`: those looked at again already in this update, once each. */
  private addLoose(id: number, add: (id: number) => void, done: Set<number>): void {
    if (done.has(id)) return;
    done.add(id);
    add(id);
    for (const x of this.links.get(id) ?? []) add(x);
  }

  /**
   * After a bond is drawn or taken away: the loose atoms beside the atoms already looked at (`seen`; `loosed`: addLoose), as a ring may be closed or open now,
   * and, in a structure larger than FRAGMENT_LIMIT, the atoms not looked at that nearly touch another one or are marked so.
   */
  private nearAgain(rejoined: readonly number[], seen: ReadonlySet<number>, add: (id: number) => void, loosed: Set<number>): void {
    const doc = this.doc;
    if (this.joined.size !== doc.atoms.size) {
      const reach = looseReach(doc);
      for (const id of seen) for (const o of doc.atomsNear(doc.atoms.get(id)!, reach)) {
        if (doc.adj.get(o.id)?.length) continue;
        this.addLoose(o.id, add, loosed);
      }
    }
    const done = new Set<number>();
    for (const start of rejoined) {
      if (done.has(start) || !doc.atoms.has(start)) continue;
      for (const id of doc.fragmentOf(start)) {
        done.add(id);
        if (seen.has(id)) continue;
        const a = doc.atoms.get(id)!;
        if (this.onAtoms.get(id)?.some((f) => f.text === BY_OTHER) || doc.atomsNear(a, NEAR_OTHER * doc.style.bondLength * (a.s ?? 1)).some((o) => o.id !== id && !doc.bondBetween(id, o.id))) add(id);
      }
    }
  }

  /** Work out one atom's warnings; `found` is told about close atoms that should be re-checked too. */
  private checkAtom(a: Atom, found: ((id: number) => void) | null): void {
    const doc = this.doc;
    // a ring's middle, where a metal is bonded (η⁵), is not an atom: nothing to check
    if (a.multi) { this.onAtoms.delete(a.id); return; }
    const list = atomFindings(doc, a, this.pairs.get(a.id));
    const L = doc.style.bondLength * (a.s ?? 1);
    // in a structure turned in 3-D, atoms that only look close (one well behind the other) are fine
    const behind = (depth: number | undefined) => a.depth !== undefined && depth !== undefined && Math.abs(a.depth - depth) > 0.5 * L;
    // another atom almost on top of this one
    const under: number[] = [];
    for (const o of doc.atomsNear(a, TOO_CLOSE_ATOM * L)) {
      // (nor one that isn't drawn: hidden in the Selection Pane, or in a hidden figure)
      if (o.id === a.id || o.multi || behind(o.depth) || !atomDrawn(doc, o.id)) continue;
      under.push(o.id);
      this.link(a.id, o.id);
      found?.(o.id);
    }
    const onAtom = under.length > 0;
    if (onAtom) list.push({ type: 'structure.atom-on-atom', text: ON_ATOM, with: under });
    // a bond running through this atom
    const r = TOO_CLOSE_BOND * L;
    // (the nearer end of a bond running through it is up to half the bond's length away: as far
    // as Doc.bondsNear looks, not only for bonds of up to 4 bond lengths)
    const reach = Math.min(doc.maxBondLength, LONG_BOND) / 2 + r, reach2 = reach * reach;
    const crossed: number[] = [];
    const inReach = (p: Atom) => (p.x - a.x) ** 2 + (p.y - a.y) ** 2 <= reach2;
    const candidates: Bond[] = [];
    for (const n of doc.atomsNear(a, reach)) {
      for (const bid of doc.adj.get(n.id) ?? []) {
        const b = doc.bonds.get(bid)!;
        // each bond once: through its first atom, or its second when the first is out of reach
        const p = doc.atoms.get(b.a1)!;
        if (p === n || !inReach(p)) candidates.push(b);
      }
    }
    // a bond longer than that can run through it with both its atoms out of reach: those are in
    // the drawing's list of long bonds (the one Doc.bondsNear uses too)
    if (doc.maxBondLength > LONG_BOND) {
      for (const b of doc.longBonds()) if (!inReach(doc.atoms.get(b.a1)!) && !inReach(doc.atoms.get(b.a2)!)) candidates.push(b);
    }
    const spokes = candidates.length ? doc.haptoWritten(a.id)?.spokes : undefined;
    const ownSpokes = spokes?.size ? (doc.adj.get(a.id) ?? []).filter((bid) => spokes.has(bid)).map((bid) => doc.bonds.get(bid)!) : [];
    for (const b of candidates) {
      if (b.a1 === a.id || b.a2 === a.id) continue;
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      if (Math.max(p.x, q.x) < a.x - r || Math.min(p.x, q.x) > a.x + r || Math.max(p.y, q.y) < a.y - r || Math.min(p.y, q.y) > a.y + r) continue;
      // a bond to a ring's middle runs over the ring as it is meant to
      if (p.multi || q.multi) continue;
      // (and so do the lines from the metal to each of its atoms, over the ligand's other atoms)
      if (spokes?.has(b.id) && ownSpokes.some((o) => [b.a1, b.a2].some((m) => (m === o.a1 || m === o.a2) && isMetalAtom(doc.atoms.get(m)) && sameLigand(doc, a.id, b.a1 === m ? b.a2 : b.a1)))) continue;
      if (!atomDrawn(doc, p.id) || !atomDrawn(doc, q.id)) continue;
      const { d, t } = segDist(a, p, q);
      if (t <= 0 || t >= 1 || d >= r) continue;
      if (p.depth !== undefined && q.depth !== undefined && behind(p.depth + (q.depth - p.depth) * t)) continue;
      crossed.push(p.id, q.id);
      this.link(a.id, p.id);
      this.link(a.id, q.id);
    }
    const onBond = crossed.length > 0;
    if (onBond && !onAtom) list.push({ type: 'structure.atom-on-bond', text: ON_BOND, with: crossed });
    if (!onAtom && !onBond && atomDrawn(doc, a.id) && placed(doc, a)) {
      const loose = !doc.adj.get(a.id)?.length, ring = loose ? this.ringOf(a) : null;
      if (ring) {
        list.push({ type: 'structure.inside-ring', text: IN_RING, with: ring });
        for (const id of ring) this.link(a.id, id);
      } else {
        const by: number[] = [];
        for (const o of doc.atomsNear(a, NEAR_OTHER * L)) {
          if (o.id === a.id || behind(o.depth) || !placed(doc, o) || !atomDrawn(doc, o.id)) continue;
          // (by the shorter bonds of the two, so both ends are marked or neither)
          if (Math.hypot(o.x - a.x, o.y - a.y) > NEAR_OTHER * doc.style.bondLength * (o.s ?? 1)) continue;
          // (a single atom beside a structure is marked with it, but not two single atoms; one inside a small ring has its own warning)
          if (doc.adj.get(o.id)?.length ? !loose && sameStructure(doc, a.id, o.id, this.walked) : loose || this.ringOf(o)) continue;
          by.push(o.id);
          this.link(a.id, o.id);
          found?.(o.id);
        }
        if (by.length) list.push({ type: 'structure.near-structure', text: BY_OTHER, with: by });
      }
    }
    else if (found && (onAtom || onBond)) {
      // (it has the other warning alone, but an atom beside it may have this one now)
      for (const o of doc.atomsNear(a, NEAR_OTHER * L)) if (o.id !== a.id && !doc.bondBetween(a.id, o.id)) { this.link(a.id, o.id); found(o.id); }
    }
    if (list.length) this.onAtoms.set(a.id, list);
    else this.onAtoms.delete(a.id);
  }

  /** The small ring a loose atom lies inside, if any: drawn in black, whatever hangs on it, and not well in front of the atom or behind it in 3-D. */
  private ringOf(a: Atom): number[] | null {
    const doc = this.doc;
    const ring = ringAround(doc, a, (id) => atomDrawn(doc, id) && plainInk(doc.atoms.get(id)!.color), looseReach(doc), (b) => plainInk(b.color));
    if (!ring || ring.length > LOOSE_IN_RING) return null;
    const depths = ring.map((id) => doc.atoms.get(id)!.depth).filter((d) => d !== undefined);
    const middle = depths.reduce((t, d) => t + d, 0) / depths.length;
    return a.depth !== undefined && depths.length === ring.length && Math.abs(a.depth - middle) > 0.5 * doc.style.bondLength * (a.s ?? 1) ? null : ring;
  }

  private link(x: number, y: number): void {
    let s = this.links.get(x);
    if (!s) this.links.set(x, (s = new Set()));
    s.add(y);
    let t = this.links.get(y);
    if (!t) this.links.set(y, (t = new Set()));
    t.add(x);
  }

  /** A bond's own warnings, with that of its ring (`ring`). */
  private bondFindings(b: Bond, ring: Finding | undefined): Finding[] | undefined {
    const stereo = stereoDisagrees('b', b, this.doc.stereo);
    const out: Finding[] = isLoneBond(this.doc, b) ? [{ type: 'structure.lone-bond', text: LONE_BOND, fix: 'line' }] : ring ? [ring] : [];
    if (stereo) out.push(stereoFinding("The double bond's stereo label", stereo));
    return out.length ? out : undefined;
  }

  /** The things a warning can be ignored on: its own, and any other bond of its ring (the bond a ring's is given on can be another after a paste). */
  private holders(kind: ProblemKind, x: Ignores & { id: number }, f: Finding): Ignores[] {
    // (a double bond's E or Z was ignored on its first atom before each warning was ignored on its own)
    if (kind === 'bond' && f.type === 'structure.stereo-label') { const a = this.doc.atoms.get(this.doc.bonds.get(x.id)!.a1); return a?.ignoreWarnings && !a.ignored ? [x, a] : [x]; }
    if (!f.ring) return [x];
    return [x, ...f.ring.map((id) => this.doc.bonds.get(id)).filter((b): b is Bond => !!(b?.ignored || b?.ignoreWarnings))];
  }

  private ignoredHere(kind: ProblemKind, x: Ignores & { id: number }, f: Finding): boolean {
    if (!x.ignoreWarnings && !x.ignored && !f.ring && f.type !== 'structure.stereo-label') return false;
    return this.holders(kind, x, f).some((h) => isIgnored(h, f.type, () => factsCode(this.doc, kind, x.id, f)));
  }

  /** What is found on something that is neither ignored nor turned off for this place. */
  private shown(kind: ProblemKind, x: Ignores & { id: number }, found: Finding[] | undefined, place: WarningPlace | 'any'): Finding[] | undefined {
    if (!found) return undefined;
    const off = this.fileOff();
    const out = found.filter((f) => typeShown(f.type, place, off) && !this.ignoredHere(kind, x, f));
    return out.length ? out : undefined;
  }

  /** Warnings shown for an atom (not those the person chose to ignore or turned off). */
  forAtom(a: Atom): string[] | undefined {
    return this.shown('atom', a, this.onAtoms.get(a.id), 'list')?.map((f) => f.text);
  }

  forBond(b: Bond): string[] | undefined {
    return this.shown('bond', b, this.onBonds.get(b.id), 'list')?.map((f) => f.text);
  }

  forShape(s: Shape): string[] | undefined {
    return this.shown('shape', s, this.onBrackets.get(s.id), 'list')?.map((f) => f.text);
  }

  /** Everything found, with where it is. */
  private *everything(): Generator<{ kind: ProblemKind; on: Ignores & { id: number }; found: Finding[]; x: number; y: number }> {
    const doc = this.doc;
    for (const [id, found] of this.onAtoms) {
      const a = doc.atoms.get(id);
      if (a) yield { kind: 'atom', on: a, found, x: a.x, y: a.y };
    }
    for (const [id, found] of this.onBonds) {
      const b = doc.bonds.get(id);
      if (!b) continue;
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      yield { kind: 'bond', on: b, found, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    }
    for (const [id, found] of this.onBrackets) {
      const s = doc.shapes.get(id);
      if (s) yield { kind: 'shape', on: s, found, x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    }
  }

  /** Every warning not ignored, in drawing order (top to bottom, then left to right): those listed, those a review stops on, or (`any`) those turned off too. */
  list(place: WarningPlace | 'any' = 'list'): Problem[] {
    const out: Problem[] = [];
    for (const { kind, on, found, x, y } of this.everything()) {
      const shown = this.shown(kind, on, found, place);
      if (shown) out.push({ kind, id: on.id, text: shown.map((f) => f.text), found: shown, x, y });
    }
    const row = this.doc.style.bondLength * 3;
    return out.sort((u, v) => Math.floor(u.y / row) - Math.floor(v.y / row) || u.x - v.x);
  }

  /** How many atoms, bonds and brackets have warnings the person has chosen to ignore. */
  ignoredCount(): number {
    return this.ignored().length;
  }

  /** The atoms, bonds and brackets with warnings the person has chosen to ignore, and those warnings (of a type that is off too: turned on again, they are still ignored). */
  ignored(): { kind: ProblemKind; id: number; found: Finding[] }[] {
    const out: { kind: ProblemKind; id: number; found: Finding[] }[] = [];
    for (const { kind, on, found } of this.everything()) {
      const hidden = found.filter((f) => this.ignoredHere(kind, on, f));
      if (hidden.length) out.push({ kind, id: on.id, found: hidden });
    }
    return out;
  }

  /** The texts of all that is found, by atom and by bond, ignored or turned off or not. */
  get atoms(): Map<number, string[]> { return texts(this.onAtoms); }
  get bonds(): Map<number, string[]> { return texts(this.onBonds); }

  /** What is found on one thing, ignored or turned off or not. */
  foundOn(kind: ProblemKind, id: number): readonly Finding[] {
    return (kind === 'atom' ? this.onAtoms : kind === 'bond' ? this.onBonds : this.onBrackets).get(id) ?? [];
  }
}

const texts = (found: ReadonlyMap<number, Finding[]>): Map<number, string[]> => new Map([...found].map(([id, list]) => [id, list.map((f) => f.text)]));

/** What a structure's warning is on. */
export type ProblemKind = 'atom' | 'bond' | 'shape';
export interface Problem { kind: ProblemKind; id: number; text: string[]; found: Finding[]; x: number; y: number }

const RING_TYPES: ReadonlySet<WarningId> = new Set(['structure.partly-aromatic', 'structure.not-aromatic']);

/** Whether a repeat bracket's warning that it has no partner is ignored. */
export const ignoresBracket = (s: Shape): boolean => ignoresType(s, 'structure.repeat-bracket');

function sameList(x: readonly Finding[] | undefined, y: readonly Finding[] | undefined): boolean {
  if (!x || !y) return x === y;
  const ids = (a: readonly number[] | undefined, b: readonly number[] | undefined) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
  return x.length === y.length && x.every((f, i) => { const g = y[i]; return f.type === g.type && f.text === g.text && f.facts === g.facts && ids(f.with, g.with) && ids(f.ring, g.ring); });
}
