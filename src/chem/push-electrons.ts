// Drawing what curved arrows make. The electron-pushing arrows drawn on a structure are read as
// electrons moving (a full head moves a pair, a fishhook one), and the next intermediate is drawn
// from them: bonds made and broken, charges and radicals moved, lone pairs drawn where the
// starting structure showed them. Before that the arrows are checked: each must start at
// electrons there are (a lone pair, a negative charge, a radical, a bond) and end somewhere they
// can go, and nothing may end up with more than an octet (a five-bond carbon). The checks follow
// the usual electron bookkeeping (formal charge = valence electrons − non-bonding electrons −
// bonds), so they don't depend on how the arrows look.

import { pushAll } from '../io/min-max';
import { nudgeOver } from './atom-place';
import type { Arrow, Atom, Bond, Doc, Shape } from '../model';
import { PARTIAL, Doc as Drawing, isMetalAtom, isWedge, outsideValence, turnedOverWedge } from '../model';
import { doubleBondGap } from '../style';
import type { Rect, Vec } from '../geom';
import { add, angleOf, DEG, dist, distToSegment, fromAngle, mul, norm, normAngle, perp, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { arrowPoints, isCurved, turnsIn } from '../objects';
import { lineLigands } from './hapto-kekule';
import { isMetal, hasImplicitH, implicitHydrogens, SYMBOLS, valenceOfBonds } from './elements';
import { electronsOf, OCTET } from './atom-electrons';
import { chargesByAtoms, chargeSpot } from './charge-signs';
import { ARROW_GAP_MAX, arrowRules, drawnEnd, isAtomSymbol, isLonePair, pairOwner, placedSign, symbolAt, symbolAtom, symbolPin, symbolSpot, unpairedOn, withoutCharge, type PushEnd } from './mechanism';
import { pairCount, pairDirs, shellOf } from './lone-pairs';
import { sproutDir } from './chemgeom';
import { arrowKind, plainMeasure } from './reaction';
import { atomDrawn, figureHeld } from '../editor/frames';
import { isHidden } from '../live/visible';
import { makePin, shapeAxis } from './pins';
import { atomWarnings, isTooMany } from './warnings';
import { aromaticBondInRing } from './aromatic';
import { formulaCounts } from './analysis';
import { atomLabelGraph, labelFromJoiningAtom, labelGraph, labelOverValent, tokenize } from './labels';
import { labelIsotopeAtom } from './label-own-marks';
import { oneBondSmiles } from './expand';
import { labelElectrons } from './resonance';
import { labelCharge } from '../label-charge';
import { keepLabelEnds } from './label-ends';
import { chargeAsUsual } from './typed-charge';
import { typedPlusOnly } from './arrow-ends';
import { labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { undrawnCount } from './undrawn-hydrogens';
import { joinsLater, laterJoinValence, metalEnds } from './later-joins';
import { arrowStart } from './label-sides';
import { stereoSense } from './stereo';
import { layerByDepth } from './crossing';
import { bracketedCopy, BRACKETS_UNSETTLED, bracketsUnsettled, followBrackets, heldWith } from './bracket-refit';

/** Something wrong (or worth a second look) with the arrows: what, and the arrows, atoms and bonds it is about. */
export interface PushIssue {
  /** An error stops the next structure being drawn; a warning is only said. */
  level: 'error' | 'warning';
  text: string;
  arrows: number[];
  atoms: number[];
  bonds: number[];
}

/** One arrow read as electrons moving: how many (2 for a full head, 1 for a fishhook), from where to where. */
export interface PushStep { arrow: number; k: number; from: PushEnd; to: PushEnd }

/** What a set of arrows does to the structure they are drawn on. */
export interface PushReading {
  steps: PushStep[];
  /** Change in each atom's non-bonding electrons. */
  dn: Map<number, number>;
  /** Change in the electrons of the bond between two atoms (key "a-b", lower id first). */
  de: Map<string, number>;
  /** The atoms the arrows change, with their charge, unpaired electrons and hydrogens after. */
  after: Map<number, { charge: number; radical: Atom['radical']; h: number | null }>;
  /** The lines that held a double bond to a metal before it gave its pair as a bond from one of its ends, by key: they go, and a bond in one's place is a new one. */
  slipped: Set<string>;
  /** The atoms that no longer take part in a bond to the middle of several, by the middle's id: the ends of such a double bond (`gone`), and the metals of several on it that let go. */
  unheld: Map<number, { gone: Set<number>; metals: Set<number> }>;
  issues: PushIssue[];
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const unkey = (k: string): [number, number] => k.split('-').map(Number) as [number, number];
const bump = <K>(m: Map<K, number>, k: K, by: number) => m.set(k, (m.get(k) ?? 0) + by);

/**
 * An electron-pushing arrow: curved, one-way, with a head (full or fishhook), and a mechanism
 * arrow by its kind (a catalytic cycle's curved step arrows, with their step roles, and arrows set
 * to another kind by hand are not).
 */
export function isPushArrow(r: Arrow): boolean {
  return isCurved(r) && !r.equilibrium && !r.elbow && r.headStyle !== 'none' && arrowKind(r) === 'mechanism';
}

/** What an arrow's end is on: what it is stuck to, else what lies under it. */
export function arrowEnd(doc: Doc, m: Measure, r: Arrow, which: 'tail' | 'head'): PushEnd {
  // (stuck to an atom, it is on that atom, whichever of its lone pairs it stands beside: nothing need be looked for)
  const pin = r.pin?.[which];
  if (pin?.on === 'atom' && doc.atoms.has(pin.ref[0])) return { kind: 'atom', id: pin.ref[0] };
  const t = drawnEnd(doc, m, r, which);
  if (t.kind !== 'pair') return t;
  const o = pairOwner(doc, doc.shapes.get(t.id)!);
  return o === null ? { kind: 'point', p: r[which] } : { kind: 'atom', id: o };
}

const NAMES: Record<number, string> = { 1: 'hydrogen', 2: 'helium', 5: 'boron', 6: 'carbon', 7: 'nitrogen', 8: 'oxygen', 9: 'fluorine', 10: 'neon', 14: 'silicon', 15: 'phosphorus', 16: 'sulfur', 17: 'chlorine', 18: 'argon', 35: 'bromine', 53: 'iodine' };

/** "this carbon", "this O⁻", "“OMe”": how a message names an atom. */
function atomWord(a: Atom): string {
  if (a.label) return `“${a.label}”`;
  const sign = a.charge ? (Math.abs(a.charge) > 1 ? String(Math.abs(a.charge)) : '') + (a.charge > 0 ? '+' : '−') : '';
  if (!sign && NAMES[a.z]) return `this ${NAMES[a.z]}`;
  return `this ${SYMBOLS[a.z] ?? '?'}${sign}`;
}

/** Si and Ge: in an aromatic ring, held to four neighbors as B to F are (productDrawing). */
const HEAVY_GROUP_14 = new Set([14, 32]);
/** A saline hydride written as one label. */
const METAL_HYDRIDE = /^(?:(?:Li|Na|K|Rb|Cs)H|(?:Mg|Ca|Sr|Ba)H2)$/;
/** Superoxide and ozonide, radical ions: O₂⁻ with its 2 lowered or a space or a raised minus after it, and O3−. O2− typed plainly is oxide, as everywhere (species.ts, #1753). */
const SUPEROXIDE = /^O(?:[2₂3₃]\s{1,3}[-−–⁻]|[₂3₃][-−–⁻]|2⁻)$/;
/** Halide ions of several atoms, I3− or ICl2−: without the charge the label is read as one halogen with the rest let go. */
const POLYHALIDE = /^(?:(?:Cl|Br|I)\d?){1,3}$/;
/** An ion typed with a space before its charge, "O2 2-", "Hg2 2+": [1] the ion, [2] the charge's number, [3] its signs. */
const SPACED_ION = /^(\S{1,40})\s{1,3}(\d?)([+⁺]{1,3}|[-−–⁻]{1,3})$/;
/** An oxoanion whose charge is its oxygens', with no pair on the atom its label is read from: CO3 2−, HSO4−, NO3−, ClO4−. */
const OXOANION = /^(?:H\d?)?(?:C|N|S|P|Cl|Br|I)O\d$|^(?:O2C|O3S|[OS]2[SC])$/;

/**
 * The charge typed in an atom's label and the label without it (`bare`): O2 of O2−− and "O2 2-", NMe3 of NMe3+. `own`: it is the
 * charge of the atom the label is read from, the one an arrow is at, so it goes from the label once the arrow has changed it.
 */
function typedIon(doc: Doc, id: number): { typed: number; bare: string; own: boolean; spaced: boolean } | null {
  const a = doc.atoms.get(id)!, t = chargeAsUsual(a.label?.trim() ?? ''), spaced = SPACED_ION.exec(t);
  const typed = !t || a.group ? 0 : spaced ? (/[+⁺]/.test(spaced[3]) ? 1 : -1) * (Number(spaced[2]) || spaced[3].length) : labelCharge(t);
  if (!typed) return null;
  // (the 2 of N2+ and the 3 of N3− count atoms: only the sign comes off)
  // (as they do in O2−− and Hg2++, whose charge is the signs, not the digit)
  const bare = spaced ? spaced[1] : Math.abs(typed) === 1 || /[+\-−–⁺⁻]{2}$/.test(t) ? t.replace(/[+\-−–⁺⁻]{1,9}$/, '') : labelWithoutCharge(t, a.z);
  // (where the charge is on the atom the label starts with: NMe3+, CN−, or on both ends of an ion of one element, S2−−; one kept
  // on the atom too is counted once)
  const own = !(POLYHALIDE.test(bare) && /\d|[A-Z].*[A-Z]/.test(bare)) && ((Math.abs(typed) === 2 && /^(?:O2|C2|Hg2|Se?\d)$/.test(bare)) || labelHydrogens(bare, a.z) !== null
    // (one on its own, RO−, is read as it is once bonded too: the group comes first otherwise)
    || [Math.round(doc.valenceSum(id)), 1].some((n) => [t, turned(t)].some((l) => Math.sign(labelGraph(spaced ? `${bare}${typed > 0 ? '+' : '-'}` : l, n)?.atoms[0]?.charge ?? 0) === Math.sign(typed)))
    // (C2H5O−, whose carbon has no room for a bond: its last atom has the charge)
    || (!doc.degree(id) && labelOverValent(bare, 1, 0).length > 0 && fromItsEnd(bare) !== null));
  return { typed, bare, own, spaced: !!spaced };
}

/** Carbon dioxide's label, also where the carboxylate was written from its oxygens, O2C−. */
const dioxide = (bare: string): string => bare.replace(/^O([2₂])C$/, 'CO$1');

/** A label that starts with CH3 written to be joined by its other end: H3CO for CH3O. */
const turned = (label: string): string => label.replace(/^CH([3₃])(?=[A-Z])/, 'H$1C');

/** A small group at the start of a label, a chain and the atom at its end, CH3CH2O, NCCH2 and PhCO2; or groups alike on one atom, Me2N and (CH3)3CO. */
const CHAIN = /^(CH3|H3C|C[2-9]H\d{1,2}|CF3|CCl3|F3C|NC|O2N|HO|Me|Et|[in]?-?Pr|[nt]?-?Bu|Ph|Bn|Ac|Ts|R|Ar)((?:O?CH2){0,9}|C6H4)(O|S|Se|NH|CH2|CO2|)$/;
const BRANCHED = /^(\(CH3\)[23]|(?:Me|Et|[in]?-?Pr|[nt]?-?Bu|Ph|Bn|R)[23])(N|P|Si|C|CH)(O|S|)$/;
/** How a group is written from its other end. */
const OTHER_WAY: Readonly<Record<string, string>> = { H3C: 'CH3', F3C: 'CF3', NC: 'CN', O2N: 'NO2', HO: 'OH', CO2: 'O2C' };

/**
 * A label written from its last atom, as it is drawn on either side of a bond to that atom: MeO as OMe, CH3CH2O as OCH2CH3, O2NCH2 as
 * CH2NO2, NC as CN. Null for any but the plain shapes of CHAIN and BRANCHED, which can be read one way only.
 */
function fromItsEnd(label: string): string | null {
  const m = CHAIN.exec(label), b = m ? null : BRANCHED.exec(label), way = (x: string) => OTHER_WAY[x] ?? x;
  const back = m ? way(m[3]) + (m[2].match(/CH2|C6H4|O/g) ?? []).reverse().join('') + way(m[1]) : b ? b[3] + b[2] + b[1] : null;
  // (of the same elements, with a second bond on it too: iPrS the other way round is SiPr, silicon and a propyl, and stays as it is)
  const made = (l: string, n: number) => [...new Set(labelGraph(l, n)?.atoms.map((x) => x.z))].sort((p, q) => p - q).join(), want = made(label, 1);
  const fits = (l: string) => !!want && made(l, 1) === want && [want, ''].includes(made(l, 2)) && !labelOverValent(l, 1, 0).length;
  return back && fits(back) ? back : null;
}

/**
 * Whether the atom a label joins by can't be told once an arrow used its dot or charge, so that no product can be drawn: a name read letter by
 * letter (TEMPO), a second bond that only an atom further on has room for (the O of a bonded CH2O•), or a mass number that the
 * label written the other way would put on another atom (¹³C on CH3CH2O−).
 */
function joinUnclear(a: Atom, was: string, now: string, order: number, before: number): boolean {
  if (order < 1 || a.group) return false;
  if (/^[A-Z]{3,}$/.test(was) && tokenize(was).some((t) => t.kind === 'other' || t.text === 'D' || t.text === 'T')) return true;
  const g = labelGraph(now, Math.max(1, order));
  if (before && order > before && (g?.atoms.length ?? 0) > 1 && labelOverValent(now, order, 0).some((x) => x.atom === 0)) return true;
  return !!a.isotope && !before && !!g && g.atoms.filter((x) => x.z > 1).length > 1 && (now !== was || a.z !== g.atoms[0].z) && labelIsotopeAtom(now, a.z, g.atoms.map((x) => x.z), a.isotope) < 0;
}

/**
 * A label whose dot or charge an arrow used, as it is written with `order` bonds, and its element. One with no bond `before` is written
 * from the atom that has the new one: OCH3 for CH3O− and CH3O•, where the C would have five, and CN for NC−.
 */
function joined(a: Atom, label: string, order: number, before: number): { label: string; z?: number } {
  const head = labelGraph(label, Math.max(1, order))?.atoms[0], [first, next] = tokenize(label);
  const wrong = !before && order > 0 && (labelOverValent(label, order, 0).length > 0 || (!!head && (first?.text !== SYMBOLS[head.z] || (first.count > 1 && next?.text === 'N'))));
  // (a mass number is the atom's element's, and is drawn on the C of H3CO, not of OCH3)
  const heavy = !!a.isotope && !!fromItsEnd(label) && labelGraph(fromItsEnd(label)!, 1)?.atoms[0].z !== a.z, other = turned(label);
  const l = (wrong && ((!heavy && fromItsEnd(label)) || (labelOverValent(other, order, 0).length ? null : other))) || label, z = labelGraph(l, Math.max(1, order))?.atoms[0];
  return { label: l, ...(z && !z.dummy && z.z && !a.isotope ? { z: z.z } : {}) };
}

/**
 * Whether the charge typed in a label is on an atom next to the one it joins by, and goes as the two share a pair: the label without it, with the
 * `order` bonds left, has one double bond more between them. So in OPPh3+ and CO2− that leave, and not in the ylide CH2PPh3+ gives, which has both charges.
 */
function besideTyped(label: string, ion: { typed: number; bare: string }, order: number, before: number): boolean {
  const g = labelGraph(chargeAsUsual(label.trim()), 1), after = labelGraph(ion.bare, order), at = g?.atoms.findIndex((x) => Math.sign(x.charge) === Math.sign(ion.typed)) ?? -1;
  if (at < 1 || !after) return false;
  // (a new bond by the atom that had the −, where the label without it is joined: NC−, HC≡C−, O2NC6H4O−)
  if (ion.typed < 0 && order > before && g!.atoms.some((x) => x.charge < 0 && x.z === after.atoms[0].z) && !labelOverValent(ion.bare, order, 0).length) return true;
  if (!g!.bonds.some((b) => (b.a === 0 && b.b === at) || (b.b === 0 && b.a === at))) return false;
  const first = g!.atoms[0].z, other = g!.atoms[at].z;
  /** The double bonds from the first atom to one of this element. */
  const doubles = (x: NonNullable<typeof g>, z: number) => x.bonds.filter((b) => b.order === 2 && (b.a === 0 || b.b === 0) && x.atoms[b.a || b.b].z === z).length;
  return after.atoms[0].z === first && doubles(after, other) === doubles(g!, other) + 1;
}

/**
 * The label of a radical whose dot is not the atom's, without the dot typed in it: Br•, R• and CH2•, and, on their own, Br, HO and CF3,
 * formulas with an odd number of electrons. Null for any other, as H2O, Cl2 and CO.
 */
function typedRadical(doc: Doc, a: Atom): string | null {
  if (!a.label || a.charge || a.radical) return null;
  const t = a.label.trim(), bare = t.replace(/^[•·∙]|[•·∙]$/, '').trim();
  if (!bare || /[•·∙]/.test(bare) || labelCharge(bare)) return null;
  if (bare !== t) return bare;
  if (doc.degree(a.id)) return null;
  const counts = isMetal(a.z) ? null : formulaCounts(t), zs = [...(counts ?? [])].map(([symbol, n]) => [SYMBOLS.indexOf(symbol), n]);
  return zs.every(([z]) => z > 0) && zs.reduce((sum, [z, n]) => sum + z * n, 0) % 2 ? t : null;
}

/** Whether Expand Label can draw an atom's label out. */
const expands = (doc: Doc, id: number): boolean => !!oneBondSmiles(doc, doc.atoms.get(id)!);

/** The message of an atom that would go past its octet (readPushes). */
const PAST_OCTET = /: more than an octet\./;

/** The arrows among these that push electrons and show, in the order they were drawn. */
export function pushArrowsOf(doc: Doc, ids: Iterable<number>): Arrow[] {
  const hidden = figureHeld(doc).hidden.arrows;
  return [...ids].map((id) => doc.arrows.get(id)).filter((r): r is Arrow => !!r && isPushArrow(r) && !isHidden(r) && !hidden.has(r.id)).sort((a, b) => a.id - b.id);
}

/** Hydride reagents known by a name that shows no B or Al (L. A. Paquette, ed., Encyclopedia of Reagents for Organic Synthesis), by the atom their hydride is on. */
const NAMED_HYDRIDE: [RegExp, 'B' | 'Al'][] = [
  [/^(?:DIBAL(?:-?[HD])?|DIBAH|Red-?Al|Vitride|SMEAH|LA[HD]|LTBA)$/i, 'Al'],
  [/^(?:(?:Li|Na|K)?Super-?\s?[Hh]ydride|(?:[LKN]|Li|LS|KS)-?\s?[Ss]electride|9-?BBN(?:-H)?|STAB)$/i, 'B'],
];

/**
 * The bond that holds the pair a hydride reagent typed as one label gives ("a B–H", "an Al–H", "a B–D"): NaBH4, NaCNBH3,
 * NaBH(OAc)3, NaB(OAc)3D, LiAlD4 or Zn(BH4)2, iBu2AlH, BH3CN with a −, or DIBAL-H and others known by name, whose B or Al
 * has no lone pair. A salt is told by its text, as the label reader puts the − of NaCNBH3 elsewhere and can't read every
 * group. Null for any other atom, and for a BH4−, whose hydrogens can be pointed at in its label. `expands`: Expand Label
 * draws the reagent with that bond.
 */
function hydrideInLabel(doc: Doc, id: number): { bond: string; expands: boolean } | null {
  const a = doc.atoms.get(id);
  if (!a?.label || undrawnCount(doc, id)) return null;
  const t = a.label.trim(), alone = !doc.degree(id);
  const bond = (at: string, h: string) => `${at === 'B' ? 'a B' : 'an Al'}–${h}`;
  // (a contracted group is what it keeps, whatever its name: LAH may be a trimethylamine's, and DIBAL-H the reagent)
  const graph = a.group ? atomLabelGraph(a, 0) : null, kept = a.group ? graph?.atoms ?? [] : null, byName = !kept || kept.some((x) => x.z === 5 || x.z === 13);
  // (a boronic acid named LAH or 9-BBN has no aluminum, nor a hydrogen on its boron)
  const holds = (z: number): boolean => !kept || kept.some((x, i) => {
    if (x.z !== z) return false;
    const on = graph!.bonds.filter((b) => b.a === i || b.b === i);
    return (x.hCount ?? implicitHydrogens(z, valenceOfBonds(on.map((b) => b.order)), x.charge)) > 0 || on.some((b) => kept[b.a === i ? b.b : b.a].z === 1);
  });
  const named = alone && byName ? NAMED_HYDRIDE.find(([x, at]) => x.test(t) && holds(at === 'B' ? 5 : 13)) : undefined;
  if (named) return { bond: bond(named[1], /D$/i.test(t) ? 'D' : 'H'), expands: /\[(?:B|Al)H/.test(oneBondSmiles(doc, a) ?? '') };
  // (a salt, a tetraalkylammonium's Me4NBH(OAc)3 too, is the whole reagent even with a bond drawn on its label; 9-BBN on a carbon has no B–H left)
  if (byName && /^(?:(?:Li|Na|K|Cs|Mg|Ca|Zn)(?![a-z])|n?-?(?:Me|Et|Bu)4N\+?(?=B)|TBA(?=B))/.test(t)) {
    const x = /(B|Al)([HD])(?![a-z])|([HD])\d?(B|Al)(?![a-z])|(B|Al)(?:\([^()]{1,20}\)\d?|(?:Et|Me|Ph|(?:[nist]-?)?(?:Bu|Pr))\d?){1,3}\(?([HD])\)?\d?$|(B|Al)\(([HD])\)/.exec(t);
    if (!x) return null;
    // (drawn out with its − on the B or Al: that of NaCNBH3 is read as on its C)
    return { bond: bond((x[1] ?? x[4] ?? x[5] ?? x[7])!, (x[2] ?? x[3] ?? x[6] ?? x[8])!), expands: alone && /\[(?:B|Al)(?:H\d?)?-\d?\]/.test(oneBondSmiles(doc, a) ?? '') && !/\[C-/.test(oneBondSmiles(doc, a) ?? '') };
  }
  if (!alone) return null;
  const g = atomLabelGraph(a, 0);
  // (a borane adduct, NH3BH3, pinacolborane written pinBH, or a silane, germane or stannane, Et3SiH: the H is on an atom further on in the
  // label; not where an oxygen or nitrogen has a pair to give: HOSiH3, MeOSiH3, Me2NSiH3)
  const later = (shellOf(doc, id)?.nb ?? 0) >= 2 || /^(?:Me|Et|Ph|CH3)OSiH3|^(?!H3N)[^\s]*?N(?!H3)/.test(t) ? undefined : g?.atoms.find((x, i) => ((i > 0 && x.z === 5) || x.z === 14 || x.z === 32 || x.z === 50) && !!x.hCount && x.charge <= 0);
  if (later && !a.charge && !labelCharge(t)) return { bond: `${later.z === 5 || later.z === 32 ? 'a' : 'an'} ${SYMBOLS[later.z]}–H`, expands: !labelOverValent(t, 0, 0).length && (later.z !== 5 || /\[BH3\]/.test(oneBondSmiles(doc, a) ?? '')) };
  // (BHT is no borane: its T would be tritium)
  // (a deuterium is an atom of its own in the label's graph: iBu2AlD)
  const deuteride = (i: number) => !!g?.bonds.some((b) => (b.a === i || b.b === i) && g.atoms[b.a === i ? b.b : b.a].iso === 2);
  const at = g?.atoms.some((x) => x.iso === 3) ? undefined : g?.atoms.find((x, i) => (x.z === 5 || x.z === 13) && (!!x.hCount || deuteride(i)) && (x.charge === -1 || (i === 0 && a.charge <= 0)));
  return at ? { bond: bond(at.z === 5 ? 'B' : 'Al', at.hCount ? 'H' : 'D'), expands: true } : null;
}

/**
 * Whether the nitrogen of a typed amine (NMe3, NEt3) has its lone pair in a bond drawn on it (not on the O of NMe2CH2CH2OH), to boron or a metal: with all
 * its groups it has no other place for one. A hydrogen or ionic bond leaves it the pair, and DABCO on one boron has another.
 */
const pairInBond = (doc: Doc, id: number): boolean => {
  const a = doc.atoms.get(id)!;
  if (!a.label || a.group || a.z !== 7 || a.charge) return false;
  const ends = metalEnds(doc, id);
  return (doc.adj.get(id) ?? []).some((x) => { const b = doc.bonds.get(x)!; return b.display === 'dative' ? b.a1 === id && !(ends.get(x)?.k ?? arrowStart(doc, b)) : !outsideValence(b) && !ends.get(x)?.k; })
    && atomLabelGraph(a, 0)?.atoms.filter((x) => x.z === 7).length === 1 && !labelOverValent(a.label, 0, 0).length && labelOverValent(a.label, 1, 0).some((x) => x.atom === 0 && x.z === 7);
};

/** Said of an arrow from a double bond to a metal, or into the gap beside it, where neither end has room to be the one that gives the pair. */
const BOTH_ENDS = 'Other arrows bring electrons to both ends of this double bond, so neither end can take its pair to the metal.';

/** An arrow from a bond to an atom beyond it: which of the bond's two ends the new bond is from is still to be found. */
interface OpenPush { ends: [number, number]; to: number; k: number }
/** The open arrows of one place whose ends are chosen together (each more doubles the ways to try): any more are chosen after them. */
const TOGETHER = 10;

/**
 * The end each open arrow's new bond is from, those that share an atom chosen together, so that the order the arrows were drawn in says nothing: not one whose bond to that
 * atom another arrow takes; then where the electrons round each atom change least (an end that an arrow brings a pair to has no room, one that a leaving group
 * leaves has; a metal has no octet, so the group on it goes, not the metal); then not one end for two pairs; then the group on the end of a single bond, which moves to the
 * atom beside it (a methyl shift); then the nearer ends. `round` is each atom's change by everything but these choices.
 */
function chooseEnds(doc: Doc, open: readonly OpenPush[], round: ReadonlyMap<number, number>, taken: readonly string[]): number[] {
  const name = (x: OpenPush): number[] => [Math.min(...x.ends), Math.max(...x.ends), x.to, x.k];
  const less = (p: readonly number[], q: readonly number[]): number => { const n = p.findIndex((v, i) => Math.abs(v - q[i]) > 1e-6); return n < 0 ? 0 : p[n] - q[n]; };
  // (those that share an atom, however many arrows lie between)
  let places: { atoms: Set<number>; arrows: number[] }[] = [];
  for (const i of open.map((_, n) => n).sort((a, b) => less(name(open[a]), name(open[b])))) {
    const atoms = new Set([...open[i].ends, open[i].to]), meets = places.filter((p) => [...atoms].some((id) => p.atoms.has(id)));
    if (meets.length) places = places.filter((p) => !meets.includes(p));
    places.push({ atoms: new Set([...meets.flatMap((p) => [...p.atoms]), ...atoms]), arrows: [...meets.flatMap((p) => p.arrows), i] });
  }
  const gets = new Map(round), out = new Array<number>(open.length);
  for (const { atoms, arrows } of places) for (let from = 0; from < arrows.length; from += TOGETHER) { // bounded: TOGETHER more each time
    const now = arrows.slice(from, from + TOGETHER).sort((a, b) => less(name(open[a]), name(open[b]))), octets = [...atoms].filter((id) => !isMetalAtom(doc.atoms.get(id)!));
    let best: number[] | null = null, ends: number[] = [];
    for (let way = 0; way < 2 ** now.length; way++) { // bounded: 2^TOGETHER ways
      const at = now.map((i, n) => (way >> n & 1 ? Math.max : Math.min)(...open[i].ends)), pairs = at.filter((_, n) => open[now[n]].k === 2), more = new Map<number, number>();
      now.forEach((i, n) => bump(more, at[n], open[i].k));
      const stays = now.filter((i, n) => {
        const { ends: [p, q], to, k } = open[i], end = at[n], other = end === p ? q : p;
        return k === 2 && doc.bondBetween(p, q)?.order === 1 && !!doc.bondBetween(end, to) && !doc.bondBetween(other, to);
      });
      const cost = [now.filter((i, n) => taken.includes(key(at[n], open[i].to))).length, octets.reduce((t, id) => t + ((gets.get(id) ?? 0) + (more.get(id) ?? 0)) ** 2, 0), pairs.length - new Set(pairs).size,
        stays.length, now.reduce((t, i, n) => t + dist(doc.atoms.get(at[n])!, doc.atoms.get(open[i].to)!), 0), ...at];
      if (!best || less(cost, best) < 0) { best = cost; ends = at; }
    }
    now.forEach((i, n) => { out[i] = ends[n]; bump(gets, ends[n], open[i].k); });
  }
  return out;
}

/**
 * Read arrows as electrons moving, and check them: every arrow starts at electrons that are
 * there and ends where they can go, and no atom ends past its octet.
 */
export function readPushes(doc: Doc, m: Measure, arrows: Arrow[]): PushReading {
  const issues: PushIssue[] = [];
  const say = (level: PushIssue['level'], text: string, about: { arrows?: number[]; atoms?: number[]; bonds?: number[] }) =>
    issues.push({ level, text, arrows: about.arrows ?? [], atoms: about.atoms ?? [], bonds: about.bonds ?? [] });
  const steps: PushStep[] = [];
  /** Where each step's electrons go. */
  const goals = new Map<PushStep, { atom: number } | { bond: [number, number] }>();
  const dn = new Map<number, number>(), de = new Map<string, number>(), slipped = new Set<string>(), unheld: PushReading['unheld'] = new Map();
  // where each atom's electrons went, to tell a backwards arrow
  const gaveTo = new Map<number, number[]>();
  // Which end of a bond to a hydrogen goes with its electrons, wherever along it the arrow starts: the hydrogen (a hydride, of BH4−
  // or AlH4− or in a 1,2-shift; with a fishhook a hydrogen atom), or the other where a second arrow takes the hydrogen as a proton.
  // (a contracted group with no metal in it is no metal hydride, whatever its name)
  const contracted = (id: number) => { const a = doc.atoms.get(id)!; return !!a.group && !atomLabelGraph(a, 0)?.atoms.some((x) => isMetal(x.z)); };
  const heads = new Map(arrows.map((r) => [r, arrowEnd(doc, m, r, 'head')])), ends = new Map(arrows.map((r) => [r, endAtoms(doc, heads.get(r)!)])), tails = new Map(arrows.map((r) => [r, arrowEnd(doc, m, r, 'tail')]));
  const goes = (r: Arrow, k: number, src: number[]): number | null => {
    const hs = src.filter((id) => { const a = doc.atoms.get(id)!; return a.z === 1 && (!a.label || /^[HDT]$/.test(a.label)); });
    if (hs.length !== 1 || src.length !== 2) return null;
    return k === 2 && arrows.some((o) => o !== r && ends.get(o)!.includes(hs[0])) ? src.find((id) => id !== hs[0])! : hs[0];
  };
  /** Every arrow that can be read, and where its electrons go: none yet for a bond's pair that reaches for an atom beyond it, from whichever end has room for it (`open`: the two ends). */
  const read: { r: Arrow; step: PushStep; src: number[]; dest: { atom: number } | { bond: [number, number] } | null; open?: [number, number] }[] = [];
  for (const r of arrows) {
    const k = r.headStyle === 'full' ? 2 : 1;
    if (r.tailStyle !== 'none') { say('warning', 'A double-headed curved arrow doesn\'t show electron direction, so it was skipped.', { arrows: [r.id] }); continue; }
    const from = tails.get(r)!, to = heads.get(r)!;
    if (from.kind === 'point') { say('error', 'This arrow doesn\'t start from a lone pair, bond or an atom.', { arrows: [r.id] }); continue; }
    if (from.kind === 'gap') { say('error', 'This arrow starts in the gap between two atoms that aren\'t bonded, where there are no electrons. Start it at a lone pair, a bond or an atom.', { arrows: [r.id], atoms: [from.a1, from.a2] }); continue; }
    if (to.kind === 'point') { say('error', 'This arrow doesn\'t point at an atom, a bond or the gap where a new bond forms.', { arrows: [r.id] }); continue; }
    const src = from.kind === 'atom' ? [from.id] : pairOf(doc, from);
    const hydride = from.kind === 'atom' ? hydrideInLabel(doc, from.id) : null;
    if (hydride) { say('error', `The electrons ${doc.atoms.get(src[0])!.label} gives are in ${hydride.bond} bond. ${hydride.expands ? 'Use Expand Label on it' : 'Draw the reagent with that bond'}, then start the arrow at that bond.`, { arrows: [r.id], atoms: src }); continue; }
    if (from.kind === 'atom' && !doc.degree(from.id) && !contracted(from.id) && METAL_HYDRIDE.test(doc.atoms.get(from.id)!.label?.trim() ?? '')) {
      say('error', `“${doc.atoms.get(from.id)!.label}” gives the pair of its hydride. Draw the hydride as H⁻, then start the arrow at it.`, { arrows: [r.id], atoms: src });
      continue;
    }
    const radicalIon = from.kind === 'atom' && !doc.degree(from.id) ? SUPEROXIDE.exec(doc.atoms.get(from.id)!.label?.trim() ?? '') : null;
    if (radicalIon) {
      say('error', `“${radicalIon[0]}” is read as ${/[2₂]/.test(radicalIon[0]) ? 'superoxide' : 'ozonide'}, and its label can't show the unpaired electron it keeps. Use Expand Label on it, then start the arrow at its O⁻.`, { arrows: [r.id], atoms: src });
      continue;
    }
    // (an ion of several atoms whose charge is on another than the label's first, or on none alone: the label can't show what is left)
    const other = [from, to].find((e): e is { kind: 'atom'; id: number } => {
      const ion = e.kind === 'atom' && !doc.degree(e.id) ? typedIon(doc, e.id) : null;
      return !!ion && !ion.own && ion.typed < 0 && (POLYHALIDE.test(ion.bare) || OXOANION.test(ion.bare) || ion.spaced);
    });
    if (other) {
      say('error', `“${doc.atoms.get(other.id)!.label}” can't show which of its atoms this arrow is at. ${expands(doc, other.id) ? 'Use Expand Label on it' : 'Draw it out'}, then draw the arrow at that atom.`, { arrows: [r.id], atoms: [other.id] });
      continue;
    }
    if (from.kind === 'atom' && typedPlusOnly(doc, from.id, k)) {
      say('error', `“${doc.atoms.get(from.id)!.label}” has no lone pair to give. Arrows start at electrons: a lone pair or a bond.`, { arrows: [r.id], atoms: src });
      continue;
    }
    if (from.kind === 'atom' && pairInBond(doc, from.id) && !arrows.some((o) => { const e = arrowEnd(doc, m, o, 'tail'); const to = arrowEnd(doc, m, o, 'head'); return e.kind === 'bond' && pairOf(doc, e).includes(from.id) && to.kind === 'atom' && to.id === from.id; })) {
      say('error', `“${doc.atoms.get(from.id)!.label}” has no lone pair to give: its nitrogen's pair is in the bond drawn on it.`, { arrows: [r.id], atoms: src });
      continue;
    }
    // where the electrons go: onto an atom (as a lone pair), or into a bond (old or new)
    let dest: { atom: number } | { bond: [number, number] } | null = null;
    if (to.kind === 'atom') {
      if (from.kind === 'atom' && from.id === to.id) { say('error', 'This arrow starts and ends on the same atom.', { arrows: [r.id], atoms: [to.id] }); continue; }
      if (from.kind !== 'atom' && src.includes(to.id)) dest = { atom: to.id };
      else if (from.kind === 'atom') dest = { bond: [from.id, to.id] };
      else {
        // a bond's electrons reaching for another atom: the new bond is from its hydrogen, or from one of its ends (found below)
        const h = goes(r, k, src);
        if (h !== null) dest = { bond: [h, to.id] };
      }
    } else {
      const pq = pairOf(doc, to);
      if (from.kind !== 'atom' && key(src[0], src[1]) === key(pq[0], pq[1])) { say('error', 'This arrow starts and ends on the same bond.', { arrows: [r.id], atoms: pq }); continue; }
      if (!src.some((id) => pq.includes(id))) {
        say('error', to.kind === 'gap'
          ? 'This arrow forms a bond between two atoms its electrons don\'t come from. A new bond\'s electrons must come from a lone pair on one of its atoms or from a bond to one of them.'
          : 'This arrow moves electrons into a bond they aren\'t next to. Point it at the atom they go to, or start it on that bond\'s atom or an adjacent bond.', { arrows: [r.id], atoms: pq });
        continue;
      }
      // (the gap from the boron of a B–H bond to a carbon: the hydrogen goes there all the same)
      const h = to.kind === 'gap' ? goes(r, k, src) : null, far = pq.find((id) => !src.includes(id));
      dest = { bond: h !== null && far !== undefined ? [h, far] : pq };
    }
    const step: PushStep = { arrow: r.id, k, from, to };
    steps.push(step);
    read.push({ r, step, src, dest, ...(dest ? {} : { open: [src[0], src[1]] as [number, number] }) });
  }
  // How many electrons more or fewer round each atom, its bonds' both counted: an attack brings two, a leaving group takes two, and a bond that
  // goes onto its own atom, or an atom's pair that goes into its bond, changes nothing there.
  const round = new Map<number, number>();
  const add2 = (dest: { atom: number } | { bond: [number, number] }, k: number) => { for (const id of 'atom' in dest ? [dest.atom] : dest.bond) bump(round, id, k); };
  for (const { step, src, dest } of read) { for (const id of src) bump(round, id, -step.k); if (dest) add2(dest, step.k); }
  // What the other arrows bring to an end: without what the open ones take from it, and with what they bring to the atom they go to.
  const open = read.filter((x) => x.open), goal = (x: (typeof read)[number]): number => (x.step.to as { id: number }).id;
  const brought = new Map(round);
  for (const x of open) { for (const id of x.src) bump(brought, id, x.step.k); bump(brought, goal(x), x.step.k); bump(round, goal(x), x.step.k); }
  for (const x of open) if (x.step.k === 2 && isMetalAtom(doc.atoms.get(goal(x))!) && x.src.every((id) => (brought.get(id) ?? 0) > 0)) say('error', BOTH_ENDS, { arrows: [x.r.id], atoms: [...x.src, goal(x)] });
  chooseEnds(doc, open.map((x) => ({ ends: x.open!, to: goal(x), k: x.step.k })), round, read.filter((x) => x.step.from.kind === 'bond').map((x) => key(x.src[0], x.src[1])))
    .forEach((end, n) => { open[n].dest = { bond: [end, goal(open[n])] }; });
  for (const { step, src, dest } of read) {
    const { k, from } = step;
    if (!dest) continue;
    goals.set(step, dest);
    if (from.kind === 'atom') bump(dn, from.id, -k); else bump(de, key(src[0], src[1]), -k);
    if ('atom' in dest) bump(dn, dest.atom, k);
    else {
      bump(de, key(dest.bond[0], dest.bond[1]), k);
      if (from.kind === 'atom') gaveTo.set(from.id, [...(gaveTo.get(from.id) ?? []), dest.bond[1] === from.id ? dest.bond[0] : dest.bond[1]]);
    }
  }
  // A double bond that gives a metal its pair as a bond from one end: what held the two to a metal before goes, a line to each or one to their middle.
  const lineTo = (id: number, t: number) => { const b = doc.bondBetween(id, t); return !!b && b.order === 1 && !outsideValence(b); };
  for (const { r, step, src, dest, open: chosen } of read) {
    if (step.from.kind !== 'bond' || !dest || 'atom' in dest || (doc.bondBetween(src[0], src[1])?.order ?? 0) < 2) continue;
    const t = dest.bond.find((id) => !src.includes(id)), end = dest.bond.find((id) => src.includes(id));
    if (t === undefined || end === undefined || !isMetalAtom(doc.atoms.get(t)!) || (de.get(key(end, t)) ?? 0) < 2) continue;
    const other = src.find((id) => id !== end)!;
    // (a carbene's or a metal–metal double bond is no alkene that another metal holds: its bonds to that metal are bonds of their own)
    if (src.some((id) => isMetalAtom(doc.atoms.get(id)!))) continue;
    // (but where that end is attacked too, the arrow is wrong and its error says so)
    const more = brought.get(end) ?? 0;
    if (!chosen && step.k === 2 && more > 0 && (brought.get(other) ?? 0) + step.k > 0) say('error', BOTH_ENDS, { arrows: [r.id], atoms: [end, other, t] });
    if (!chosen && more > 0 && more > (brought.get(other) ?? 0) + step.k) continue;
    // (another metal keeps a triple bond that has a pair left for it)
    const left = (doc.bondBetween(end, other)!.order + (de.get(key(end, other)) ?? 0) / 2) >= 2;
    const lost = new Set<number>();
    for (const c of doc.neighbors(t).concat(doc.neighbors(end)).map((x) => x.id)) {
      if (left && c !== t) continue;
      // (the metal it goes to, or another that held it: the pair is that one's no more)
      if (isMetalAtom(doc.atoms.get(c)!) && lineTo(end, c) && lineTo(other, c)) {
        lost.add(c);
        // (a line that an arrow of its own takes goes by that arrow)
        for (const id of [end, other]) if ((de.get(key(id, c)) ?? 0) >= 0) slipped.add(key(id, c));
      }
    }
    if (lost.size) {
      // (drawn so, each carbon's four bonds count both the double bond and the line, as in a metallacyclopropene: an alkene's carbon has one hydrogen more, and the product shows it)
      const off = (a: Atom) => valenceOfBonds((doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !lost.has(b.a1) && !lost.has(b.a2) && !outsideValence(b)).map((b) => b.order), 6);
      const two = [end, other].map((id) => doc.atoms.get(id)!), plain = two.every((a) => a.z === 6) && doc.bondBetween(end, other)!.order === 2;
      const short = plain ? two.filter((a) => !a.label && !a.charge && !a.radical && implicitHydrogens(6, doc.valenceSum(a.id), 0) < implicitHydrogens(6, off(a), 0)) : [];
      const text = 'The single bonds from this alkene to the metal leave its carbons too few H, which the product adds. Delete those two bonds, then bond the metal to the middle of the double bond with Add Hapto Bond.';
      if (short.length && !issues.some((x) => x.text === text && x.atoms.includes(short[0].id))) say('warning', text, { arrows: [r.id], atoms: short.map((a) => a.id) });
    }
    for (const c of doc.atoms.values()) {
      if (!c.multi || c.variable || !c.multi.includes(end) || !c.multi.includes(other)) continue;
      const on = doc.neighbors(c.id).filter(isMetalAtom).map((x) => x.id);
      if (!on.length) continue;
      const lets = unheld.get(c.id) ?? { gone: new Set<number>(), metals: new Set<number>() };
      unheld.set(c.id, lets);
      // (with a pair left for another metal, only the one that has the bond now lets go of the middle)
      if (left && on.some((id) => id !== t)) lets.metals.add(t); else { lets.gone.add(end); lets.gone.add(other); }
    }
  }

  // bonds: whole numbers of pairs, none below nothing, none past a triple bond
  const arrowsAt = (ids: number[]) => steps.filter((s) => [s.from, s.to].some((e) => endAtoms(doc, e).some((id) => ids.includes(id)))).map((s) => s.arrow);
  // (the bonds that can't be read first, and what an arrow out of one brings elsewhere is not counted; what one into it takes from an atom is, which may have none to give)
  const unread = new Set<string>();
  for (const [kk, d] of de) {
    // (one that an arrow comes to and another leaves too: 0 in all)
    const [a1, a2] = unkey(kk), b = doc.bondBetween(a1, a2);
    if (!b || (b.order !== 1.5 && !outsideValence(b) && b.display !== 'dative')) continue;
    unread.add(kk);
    if (!d) continue;
    say('error', b.order === 1.5 ? 'Arrows can\'t be read around an aromatic ring drawn with a circle or dashed bonds. Draw it with alternating single and double bonds.'
      : 'Arrows into or out of a partial, dative, hydrogen or ionic bond can\'t be read.', { arrows: arrowsAt([a1, a2]), atoms: [a1, a2], bonds: [b.id] });
  }
  if (unread.size) {
    for (const s of steps) {
      const goal = goals.get(s)!;
      if (s.from.kind === 'atom' || !unread.has(key(...pairOf(doc, s.from)))) continue;
      if ('atom' in goal) bump(dn, goal.atom, -s.k); else bump(de, key(goal.bond[0], goal.bond[1]), -s.k);
    }
    for (const [id, n] of dn) if (!n) dn.delete(id);
    for (const kk of unread) de.delete(kk);
  }
  for (const [kk, d] of de) {
    if (!d) continue;
    const [a1, a2] = unkey(kk);
    const b = doc.bondBetween(a1, a2);
    const about = { arrows: arrowsAt([a1, a2]), atoms: [a1, a2], bonds: b ? [b.id] : [] };
    const after = (b?.order ?? 0) + d / 2;
    if (!Number.isInteger(after)) say('error', 'A bond would be left with one electron. Each fishhook arrow moves one electron, so a bond formed or broken this way needs two fishhooks, one from each side.', about);
    else if (after < 0) say('error', `This bond doesn't have enough electrons: ${(b?.order ?? 0) === 1 ? 'a single bond holds one pair' : `it has ${b?.order ?? 0} pairs`}, and the arrows take ${-d / 2}.`, about);
    else if (after > 3) say('error', 'This would make a bond of more than three pairs.', about);
  }

  // atoms: electrons to give, and no more than an octet after
  const touched = new Set<number>(dn.keys());
  for (const kk of de.keys()) for (const id of unkey(kk)) touched.add(id);
  const after = new Map<number, { charge: number; radical: Atom['radical']; h: number | null }>();
  // too many electrons on an atom only because an arrow started where there were none: that arrow is the problem
  const crowded: PushIssue[] = [];
  for (const id of touched) {
    const a = doc.atoms.get(id)!;
    const dnA = dn.get(id) ?? 0;
    let share = 0;
    for (const [kk, d] of de) if (unkey(kk).includes(id)) share += d / 2;
    const charge = a.charge - dnA - share;
    // an odd change makes or pairs an unpaired electron; a carbene (singlet or triplet) that gains
    // or loses a bond or a pair is no longer one (:CCl2 + Cl⁻ gives the carbanion CCl3⁻)
    const carbene = a.radical === 'singlet' || a.radical === 'triplet';
    const radical: Atom['radical'] = dnA % 2 !== 0 ? (a.radical === 'doublet' || typedRadical(doc, a) !== null ? undefined : 'doublet') : carbene && (dnA || share) ? undefined : a.radical;
    const e = electronsOf(doc, id, true);
    after.set(id, { charge: Number.isInteger(charge) ? charge : a.charge, radical, h: e ? e.h : null });
    const about = { arrows: arrowsAt([id]), atoms: [id] };
    const who = atomWord(a), Who = who[0].toUpperCase() + who.slice(1);
    // (a carbon on a metal, whose electrons aren't counted: its drawn bonds still are)
    const [five, itsH] = !e && (share > 0 || dnA > 0) && Number.isInteger(share) ? bondsOnMetalCarbon(doc, id, de, slipped) : [0, 0];
    // (a carbanion's lone pairs too, with those that arrows bring or take, where they bring more than they take; not the pair of an ylide that its bond to the metal is drawn with: four bonds and a −)
    const pairs = five && !a.radical ? Math.max(0, Math.min(-a.charge, 4 - (five - share))) + Math.trunc(dnA / 2) : 0;
    if (five <= 4 && pairs > 0 && five + pairs > 4 && share + dnA / 2 > 0) crowded.push({ level: 'error', arrows: about.arrows, atoms: about.atoms, bonds: [], text: `${Who} would end up with ${five} bonds${itsH ? ` (counting its ${itsH} H)` : ''} and ${pairs === 1 ? 'a lone pair' : `${pairs} lone pairs`}: more than an octet. An arrow should take a pair, or one of its bonds, away.` });
    if (five > 4) crowded.push({ level: 'error', arrows: about.arrows, atoms: about.atoms, bonds: [], text: `${Who} would end up with ${five} bonds${itsH ? ` (counting its ${itsH} H)` : ''}: more than an octet. Another arrow should take a pair away from it, such as from its bond to the metal.` });
    if (!e) {
      // (a label's own atom, the N of NMe3: more arrows than it has pairs. One whose pairs can't be counted is let be)
      const own = a.label ? labelElectrons(doc, { ...a, label: typedRadical(doc, a) ?? a.label }) : null;
      // (nor one whose electron makes a pair with that of a −, typed in the label or the atom's: C2H5O−, CHCl2−)
      if (own && own.nb > 0 && own.nb + dnA < 0 && !(own.nb === 1 && dnA === -2 && (typedIon(doc, id)?.typed ?? a.charge) === -1)) say('error', own.nb === 1 ? `${Who} has one unpaired electron, not a pair: a fishhook arrow moves one electron.` : `More arrows start at ${who} than its ${SYMBOLS[own.z]} has lone pairs for.`, about);
      continue;
    }
    if (!Number.isInteger(charge)) continue;
    const nb = e.nb + dnA, bonds = e.bonds + share;
    if (nb < 0) {
      let text: string;
      if (e.nb === 0) text = `${Who} has no lone pair to give. Arrows start at electrons: a lone pair${arrowRules.fromMinus ? ', a negative charge' : ''} or a bond.`;
      else if (e.nb === 1 && dnA < -1) text = `${Who} has one unpaired electron, not a pair: a fishhook arrow moves one electron.`;
      else text = `More arrows start at ${who} than it has lone pairs for.`;
      // a backwards arrow: from where electrons are wanted to where they are
      const back = (gaveTo.get(id) ?? []).some((o) => { const eo = electronsOf(doc, o, true); return !!eo && eo.nb >= 2; });
      if (back) text += ' Is the arrow drawn the wrong way around? It should run from the electrons to where they go.';
      say('error', text, about);
      continue;
    }
    if ((a.z === 2 || a.z === 10 || a.z === 18) && nb + 2 * bonds > (a.z === 2 ? 2 : 8)) { say('error', `${Who} has a full shell and can't take a bond.`, about); continue; }
    if (a.z === 1 && nb + 2 * (bonds + e.h) > 2) { say('error', 'This hydrogen would have two bonds. An arrow should take the electrons of its old bond away (from its bond to an atom).', about); continue; }
    const shell = nb + 2 * (bonds + e.h) + e.dative;
    if (OCTET.has(a.z) && shell > 8) {
      const n = bonds + e.h;
      const pi = (doc.adj.get(id) ?? []).some((bid) => (doc.bonds.get(bid)?.order ?? 0) >= 2);
      crowded.push({ level: 'error', arrows: about.arrows, atoms: about.atoms, bonds: [], text: `${Who} would end up with ${n > 4 ? `${n} bonds` : `${shell} electrons`}${e.h && n > 4 ? ` (counting its ${e.h} H)` : ''}: more than an octet. Another arrow should take a pair away from it${pi ? ', such as from its double bond onto the other atom' : ', from one of its bonds'}.` });
      continue;
    }
    if (OCTET.has(a.z) && Math.abs(charge) >= 2) say('warning', `${Who} ends up with a ${Math.abs(charge)}${charge > 0 ? '+' : '−'} charge. Check that is meant.`, about);
  }
  const empty = new Set(issues.filter((i) => /no lone pair to give|has lone pairs for|not a pair/.test(i.text)).flatMap((i) => i.arrows));
  issues.push(...crowded.filter((i) => !i.arrows.some((r) => empty.has(r))));
  return { steps, dn, de, after, slipped, unheld, issues };
}

/**
 * The bonds a plain carbon on a metal has after these arrows: those by their order (a line of a η ligand is
 * none of them, but for its carbanion's) and its hydrogens; and its hydrogens. Zeros where they can't
 * be counted (a label, or a partial, dative or other bond outside its valence that is no line of a η ligand).
 */
function bondsOnMetalCarbon(doc: Doc, id: number, de: ReadonlyMap<string, number>, slipped: ReadonlySet<string>): [number, number] {
  const a = doc.atoms.get(id)!;
  if (a.z !== 6 || a.label || a.multi || a.attach) return [0, 0];
  const hapto = doc.haptoWritten(id), lines = hapto?.spokes;
  const order = new Map<number, number>();
  let held = false;
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (outsideValence(b) && !lines?.has(bid)) return [0, 0];
    if (lines?.has(bid)) {
      // (the end of an allyl with no double bond has a pair in the ligand, which counts as one bond to the metal)
      if (hapto!.anions.has(id) && !held) { order.set(b.a1 === id ? b.a2 : b.a1, 1); held = true; }
      continue;
    }
    // (a ligand's bonds as its Kekulé form has them, as its hydrogens are counted)
    order.set(b.a1 === id ? b.a2 : b.a1, hapto?.kekule.get(bid) ?? b.order);
  }
  for (const kk of slipped) { const [p, q] = unkey(kk), to = p === id ? q : q === id ? p : null; if (to !== null && order.has(to)) order.set(to, order.get(to)! - 1); }
  for (const [kk, d] of de) { const [p, q] = unkey(kk), to = p === id ? q : q === id ? p : null; if (to !== null) order.set(to, (order.get(to) ?? 0) + d / 2); }
  let bonds = 0;
  for (const n of order.values()) if (n > 0) bonds += n;
  const h = implicitHydrogens(6, doc.valenceSum(id), a.charge);
  return [bonds + h, h];
}

/** The two atoms of a bond or gap end; an atom end's one atom. */
function endAtoms(doc: Doc, e: PushEnd): number[] {
  if (e.kind === 'atom') return [e.id];
  if (e.kind === 'bond' || e.kind === 'gap') return pairOf(doc, e);
  if (e.kind === 'pair') { const s = doc.shapes.get(e.id); const o = s ? pairOwner(doc, s) : null; return o === null ? [] : [o]; }
  return [];
}

function pairOf(doc: Doc, e: PushEnd): [number, number] {
  if (e.kind === 'gap') return [e.a1, e.a2];
  if (e.kind === 'bond') { const b = doc.bonds.get(e.id)!; return [b.a1, b.a2]; }
  return [-1, -1];
}

/** Whether an atom has a double or triple bond. */
const inDouble = (doc: Doc, id: number): boolean => (doc.adj.get(id) ?? []).some((x) => doc.bonds.get(x)!.order >= 2);

/** The hydrogens of a plain atom as a drawing has them; none for a label, which writes its own. */
const plainH = (d: Doc, id: number): number => { const a = d.atoms.get(id); return a && !a.label && hasImplicitH(a.z) ? implicitHydrogens(a.z, d.valenceSum(id), a.charge) : 0; };

/**
 * The lines from a metal to these atoms, all that is left of an allyl, a diene or a ring drawn so, where they are no longer to three
 * atoms or more in a row. Two in a double bond are an alkene on the metal, held by partial bonds, which take the place of no hydrogen. Any other keeps its single bond (the ends of an allyl
 * attacked in the middle, a metallacyclobutane), unless it would then not have the hydrogens it had in the drawing `was`. None to the far end of an allene, in the double bond that is left.
 */
function besideLeft(was: Doc, out: Doc, metal: number, atoms: readonly number[]): void {
  const still = new Set(lineLigands(out, [metal], out.atoms).flatMap((l) => l.atoms));
  if (atoms.length === 1 && inDouble(out, atoms[0])) { const b = out.bondBetween(atoms[0], metal); if (b?.order === 1) out.removeBond(b.id); }
  if (atoms.length > 1) for (const x of atoms) { const b = out.bondBetween(x, metal); if (b?.order === 1 && !still.has(x) && (atoms.some((y) => y !== x && (out.bondBetween(x, y)?.order ?? 0) > 1) || plainH(out, x) !== plainH(was, x))) out.updateBond(b.id, { order: PARTIAL }); }
}

/** What is said where an atom of a metal's ligand would have more or fewer hydrogens than it had: nothing is drawn then. */
export const LIGAND_UNDRAWN = 'These arrows would leave an atom of the metal\'s ligand with more or fewer hydrogens than it has, and no arrow moves one. Another arrow may be missing, or one may have to start at a double bond.';
/** What is said where a metal has only some atoms of a chain drawn with 1½ bonds. */
export const LIGAND_UNCLEAR = 'How the metal holds this ligand can be read more than one way. Draw a line from the metal to each atom that it holds.';

/**
 * What is left of an allyl or a longer chain drawn with 1½ bonds when a metal that had the atoms `held` no longer has those `gone`: the
 * bonds to these are single, and an even number of atoms left beside one another are an alkene, a diene and so on. A ring of such bonds is left
 * to its Kekulé form. Returns the carbons of a chain that the metal has only some of, which could be read more than one way: it stays as drawn, and so does a carboxylate.
 */
function chainLeft(out: Doc, held: ReadonlySet<number>, gone: ReadonlySet<number>): number[] {
  const unread: number[] = [];
  const half = (id: number) => (out.adj.get(id) ?? []).map((x) => out.bonds.get(x)!).filter((b) => b.order === 1.5);
  const over = (id: number, b: Bond) => (b.a1 === id ? b.a2 : b.a1);
  const done = new Set<number>();
  for (const start of gone) {
    if (done.has(start) || !half(start).length) continue;
    const chain = [start], bonds = new Set<Bond>();
    done.add(start);
    for (const x of chain) for (const b of half(x)) { bonds.add(b); const o = over(x, b); if (!done.has(o)) { done.add(o); chain.push(o); } }
    if (bonds.size !== chain.length - 1) continue;
    if (!chain.every((x) => held.has(x))) { if (chain.every((x) => out.atoms.get(x)!.z === 6)) pushAll(unread, chain); continue; }
    for (const b of bonds) if (gone.has(b.a1) || gone.has(b.a2)) out.updateBond(b.id, { order: 1, display: 'solid' });
    // each piece that is left, from an end of it
    const seen = new Set(gone);
    for (const end of chain) {
      if (seen.has(end) || half(end).length !== 1) continue;
      const row = [end], between: Bond[] = [];
      seen.add(end);
      for (const x of row) for (const b of half(x)) { const o = over(x, b); if (!seen.has(o)) { seen.add(o); row.push(o); between.push(b); } }
      if (row.length % 2 || row.some((x) => half(x).length > 2)) continue;
      between.forEach((b, k) => out.updateBond(b.id, { order: k % 2 ? 1 : 2, display: 'solid' }));
    }
  }
  return unread;
}

/**
 * Take atoms from those a metal is bonded to the middle of. An alkene has none left, and the bond goes. A diene has its other
 * double bond, which is on the metal with the carbon that is now bonded to it, an allyl drawn with a line to each carbon. An allyl has its other end, which is on the metal by a single bond of its own, with the charge or the
 * unpaired electron it was drawn with in that bond.
 */
function leaveMiddle(was: Doc, out: Doc, id: number, gone: ReadonlySet<number>): void {
  const c = out.atoms.get(id)!, rest = c.multi!.filter((x) => !gone.has(x) && out.atoms.has(x));
  const metals = out.neighbors(id).filter(isMetalAtom);
  if (rest.length > 1) {
    const held = metals.length === 1 ? out.bondBetween(id, metals[0].id) : undefined;
    if (!held) { out.updateAtom(id, { multi: rest }); return; }
    out.removeAtom(id);
    for (const x of rest) if (!out.bondBetween(x, metals[0].id)) out.addBond(x, metals[0].id, 1, held.display === 'dative' ? 'solid' : held.display);
    besideLeft(was, out, metals[0].id, rest);
    return;
  }
  out.removeAtom(id);
  const last = rest.length ? out.atoms.get(rest[0])! : null;
  // (the end of an allene is in the double bond that is left, which the metal didn't hold: it has nothing to bond it with)
  if (!last || inDouble(out, last.id)) return;
  // (between two metals, the one that has none of the other atoms has this one; any more that had it are left with a partial bond, which takes the place of no hydrogen)
  const without = metals.filter((m) => !out.neighbors(m.id).some((n) => gone.has(n.id)));
  const [metal, ...more] = (without.length ? without : metals).filter((m) => !out.bondBetween(last.id, m.id));
  if (!metal) return;
  out.addBond(last.id, metal.id, 1);
  for (const m of more) out.addBond(last.id, m.id, PARTIAL);
  if (last.charge === -1) { out.updateAtom(last.id, { charge: 0 }); out.updateAtom(metal.id, { charge: metal.charge - 1 }); }
  if (last.radical === 'doublet') out.updateAtom(last.id, { radical: undefined });
}

/** The atoms the arrows change. */
export function pushedAtoms(reading: PushReading): Set<number> {
  const out = new Set<number>(reading.dn.keys());
  for (const kk of reading.de.keys()) for (const id of unkey(kk)) out.add(id);
  return out;
}

/** Signs that show an atom's charge when they are drawn beside it: its sign moved off its label, or a radical ion's dot and sign. */
const PLAIN_SIGNS = new Set(['Plus', 'Minus', 'RadicalCation', 'RadicalAnion']);
const CIRCLED = new Set(['CirclePlus', 'CircleMinus']);
const showsCharge = (s: Shape): boolean => PLAIN_SIGNS.has(s.symbol ?? '') || CIRCLED.has(s.symbol ?? '');

/** The charge a plain or circled sign shows, else 0. */
const signOf = (s: Shape): number => (s.symbol === 'Plus' || s.symbol === 'CirclePlus' ? 1 : s.symbol === 'Minus' || s.symbol === 'CircleMinus' ? -1 : 0);

/** The drawn lone pairs, radical dots and charge signs on each atom. */
function symbolsByAtom(doc: Doc, atoms: Set<number>): Map<number, Shape[]> {
  const out = new Map<number, Shape[]>();
  for (const s of doc.shapes.values()) {
    const sign = s.kind === 'symbol' && PLAIN_SIGNS.has(s.symbol ?? '');
    if ((!isAtomSymbol(s) && !sign) || s.hidden || s.ole?.hidden) continue;
    // (the atom it sits on, its pin first, even one of a locked figure, which is drawn and keeps its own symbols in the
    // next drawing; a symbol on a locked atom is still no visible neighbour's, as the nearest drawn atom is the locked one)
    const o = symbolAtom(doc, s).id;
    if (o === null || !atoms.has(o)) continue;
    // (a plain + near an atom may be a scheme's: it is the atom's when it stands in for the sign of its label)
    if (sign && !doc.atoms.get(o)!.hideCharge) continue;
    out.set(o, [...(out.get(o) ?? []), s]);
  }
  // (a charge shown by no sign on or near its atom: a loose one farther off, moved out there by hand or by another program;
  // not a scheme's big +, and not for an atom whose own sign is hidden)
  const loose = [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && signOf(s) && !s.pin && !s.hidden && !s.ole?.hidden && Math.max(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)) < 0.75 * doc.style.bondLength && symbolAtom(doc, s).id === null && !symbolAtom(doc, s).unseen);
  if (!loose.length) return out;
  // (the nearest first, each sign for one atom)
  const signed = new Set([...doc.shapes.values()].filter((s) => s.kind === 'symbol' && showsCharge(s)).map((s) => symbolAtom(doc, s).id));
  const bare = [...doc.atoms.values()].filter((a) => a.hideCharge && Math.abs(a.charge) === 1 && atomDrawn(doc, a.id) && !signed.has(a.id));
  // (looked up by where they are, not each sign with each atom)
  const reach = 1.5 * doc.style.bondLength, square = (p: Vec, dx = 0, dy = 0) => `${Math.floor(p.x / reach) + dx} ${Math.floor(p.y / reach) + dy}`, at = new Map<string, Shape[]>();
  for (const s of loose) { const k = square(centre(s)), had = at.get(k); if (had) had.push(s); else at.set(k, [s]); }
  const beside = (a: Atom): Shape[] => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => at.get(square(a, dx, dy)) ?? []));
  const near = bare.flatMap((a) => beside(a).filter((s) => signOf(s) === a.charge).map((s) => ({ a, s, d: dist(centre(s), a) })).filter((x) => x.d < reach)).sort((x, y) => x.d - y.d);
  const used = new Set<object>();
  for (const { a, s } of near) {
    if (used.has(a) || used.has(s)) continue;
    used.add(a); used.add(s);
    if (atoms.has(a.id)) out.set(a.id, [...(out.get(a.id) ?? []), s]);
  }
  return out;
}

/** Is there room for a sign reaching `r` from its middle at this place, for atom `id`: off every label, bond and symbol, and nearest that atom? */
function clearFor(doc: Doc, m: Measure, id: number, at: Vec, r: number): boolean {
  // (as signSpot lets its own signs: tucked a little into the corner of a letter)
  const L = doc.style.bondLength, tuck = 0.09 * L, own = dist(doc.atoms.get(id)!, at), reach = Math.max(own, 2 * L);
  if (own < r) return false;
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'symbol' || s.hidden || s.ole?.hidden) continue;
    // (a pair's box is as thin as a line: with room for its dots)
    const pad = 0.08 * L;
    if (pad + Math.min(at.x + r - Math.min(s.x1, s.x2), Math.max(s.x1, s.x2) - at.x + r, at.y + r - Math.min(s.y1, s.y2), Math.max(s.y1, s.y2) - at.y + r) > 0) return false;
  }
  for (const a of doc.atomsNear(at, reach)) {
    if (a.id !== id && dist(a, at) < own) return false;
    if ((a.id === id ? withoutCharge(m) : m).atomBoxes(a).some((b) => Math.min(at.x + r - b.x1, b.x2 - at.x + r, at.y + r - b.y1, b.y2 - at.y + r) > (a.id === id ? tuck : 0))) return false;
    // (a double bond's second line may be on either side)
    for (const n of doc.neighbors(a.id)) if (distToSegment(at, a, n) < r + 0.05 * L + ((doc.bondBetween(a.id, n.id)?.order ?? 1) > 1 ? doubleBondGap(doc.style) : 0)) return false;
  }
  return true;
}

const centre = (s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const turn = (p: Vec, ang: number): Vec => ({ x: p.x * Math.cos(ang) - p.y * Math.sin(ang), y: p.x * Math.sin(ang) + p.y * Math.cos(ang) });
/** A turn, or a turn and a flip (a structure brought alongside mirrored), as a 2×2 matrix by rows. */
type Lin = [number, number, number, number];
const turnLin = (ang: number): Lin => [Math.cos(ang), -Math.sin(ang), Math.sin(ang), Math.cos(ang)];
const apply = (m: Lin, p: Vec): Vec => ({ x: m[0] * p.x + m[1] * p.y, y: m[2] * p.x + m[3] * p.y });
/** `m` after `n`. */
const compose = (m: Lin, n: Lin): Lin => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3]];

/**
 * The next intermediate, as a drawing of its own: the structures the arrows are drawn on, copied
 * with the arrows' changes made and everything else left where it was drawn: a new bond to
 * another structure brings that structure alongside (moved and turned whole, so its other bonds
 * point away), and a structure that comes away is moved off a little. Lone pairs,
 * radical dots and circled charges are drawn as the starting drawing had them. The atoms keep
 * their ids (new bonds and symbols get new ones). Null when there is nothing to draw or a ring needs explicit bond orders.
 */
export function productDrawing(doc: Doc, reading: PushReading): Drawing | null {
  const touched = pushedAtoms(reading);
  if (!touched.size) return null;
  const atoms = new Set<number>();
  for (const id of touched) if (!atoms.has(id)) for (const x of doc.fragmentOf(id)) atoms.add(x);
  // (and what shares their repeat brackets, a polymer's counter-ions, or the brackets would no longer say the same)
  for (const id of heldWith(doc, atoms)) atoms.add(id);
  const out = new Drawing();
  out.style = { ...doc.style };
  const L = doc.style.bondLength;
  const symbols = symbolsByAtom(doc, atoms);
  // For an atom with no drawn pairs of its own, use bars when every pair in the step is a bar.
  // Otherwise use dots.
  const drawnPairs = [...symbols.values()].flatMap((l) => l.filter(isLonePair));
  const showsPairs = drawnPairs.length > 0;
  // A structure drawn with every one of its lone pairs, one or more that no arrow starts from among them, has them all
  // drawn in the product too; any other shows only what is left of the pairs drawn on it.
  const starting = new Map<number, number>(), full = new Map<number, boolean>();
  for (const st of reading.steps) if (st.from.kind === 'atom') starting.set(st.from.id, (starting.get(st.from.id) ?? 0) + 1);
  const showsAll = (id: number): boolean => {
    if (!full.has(id)) {
      const own = [...doc.fragmentOf(id)].filter((x) => pairCount(doc, x) > 0), at = (x: number) => (symbols.get(x) ?? []).filter(isLonePair).length;
      const all = own.length > 0 && own.every((x) => at(x) >= pairCount(doc, x)) && own.some((x) => at(x) > (starting.get(x) ?? 0));
      for (const x of doc.fragmentOf(id)) full.set(x, all);
    }
    return full.get(id)!;
  };
  const pairLook: 'LonePair' | 'LonePairBar' = showsPairs && drawnPairs.every((s) => s.symbol === 'LonePairBar') ? 'LonePairBar' : 'LonePair';
  let maxId = 0;
  for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of doc[k].keys()) maxId = Math.max(maxId, id);
  out.reserveIds(maxId);
  // how each atom's structure was turned (or turned and flipped), to take its symbols with it
  const turned = new Map<number, Lin>();
  const unclearLabels: number[] = [];
  const formed: [number, number][] = [];
  const broken: [number, number][] = [];
  // (the repeat brackets come too, ids kept: without them a polymer's product would be one short molecule)
  const bracketed = bracketedCopy(doc, atoms);
  out.bulk(() => {
    for (const id of atoms) {
      const a = doc.atoms.get(id)!;
      const copy = structuredClone(a);
      delete copy.grp; delete copy.grpName; delete copy.xyz; delete copy.alt; delete copy.hybrid;
      // (a charge whose sign isn't drawn again, as one hidden in the Layers panel, is shown in the label)
      if (copy.hideCharge && !symbols.get(id)?.some(showsCharge)) delete copy.hideCharge;
      if (copy.multi) copy.multi = copy.multi.filter((x) => atoms.has(x));
      out.addAtom(a.x, a.y, a.z, copy);
    }
    for (const b of doc.bonds.values()) {
      if (!atoms.has(b.a1) || !atoms.has(b.a2)) continue;
      const copy = structuredClone(b);
      delete copy.z;
      // (a resonance hybrid's product is drawn as the structure its bonds are of)
      if (copy.hybrid) { delete copy.hybrid; copy.dpos = 'auto'; }
      out.addBond(b.a1, b.a2, b.order, b.display, copy);
    }
    const used = (id: number, a: Atom, bare: string, before = Math.round(doc.valenceSum(id)), order = bondsAfter(id)): { label: string; z?: number } => {
      const now = joined(a, bare, order, before);
      if (joinUnclear(a, bare, now.label, order, before)) unclearLabels.push(id);
      return now;
    };
    const bondsAfter = (id: number): number => Math.max(0, Math.round(doc.valenceSum(id) + [...reading.de].reduce((n, [kk, d]) => n + (unkey(kk).includes(id) ? d / 2 : 0), 0)));
    const rebonded = new Set([...reading.de].flatMap(([kk, d]) => (d ? unkey(kk) : [])));
    for (const [id, x] of reading.after) {
      const a = out.atoms.get(id)!;
      const patch: Partial<Atom> = { charge: x.charge, radical: x.radical };
      // (the dot typed in a radical's label goes with its electron)
      const was = (reading.dn.get(id) ?? 0) % 2 ? typedRadical(doc, doc.atoms.get(id)!) : null;
      if (was !== null) { const now = used(id, a, was); if (now.label !== a.label!.trim()) Object.assign(patch, now, { fileLabel: false }); }
      // a circled charge stays circled only while there is still a charge of one to circle; one shown by
      // a plain sign or a radical ion's goes back into the label
      if (a.hideCharge && (Math.abs(x.charge) !== 1 || !symbols.get(id)?.some((s) => CIRCLED.has(s.symbol ?? '')))) patch.hideCharge = undefined;
      // (an R or S typed or read from a file says nothing of an atom whose bonds or charge have changed)
      if (x.charge !== a.charge || rebonded.has(id)) delete a.stereoLabel;
      // (a charge typed in the label, OH2+, is the atom's once an arrow changes it: OH2 has none)
      const ion = x.charge === a.charge ? null : typedIon(doc, id);
      // (acetylide keeps its triple bond and the minus of its other carbon)
      if (ion?.bare === 'C2' && ion.typed === -2) { patch.label = 'C≡C−'; patch.charge = x.charge + (a.charge ? 1 : ion.typed + 1); patch.fileLabel = false; }
      else if (ion?.own && ion.bare !== a.label!.trim()) Object.assign(patch, used(id, a, ion.bare), { charge: x.charge + (a.charge ? 0 : ion.typed), fileLabel: false });
      // (the other charge on the atom beside it, the + on phosphorus as OPPh3+ leaves with a pair, or the − of CO2− as it gives its bond's pair: none is left)
      else if (ion && !a.charge && ion.typed + x.charge === 0 && besideTyped(a.label!, { ...ion, bare: dioxide(ion.bare) }, bondsAfter(id), Math.round(doc.valenceSum(id)))) Object.assign(patch, used(id, a, dioxide(ion.bare)), { charge: 0, fileLabel: false });
      // (with its charge or dot on the atom: joined by the same atom as with it typed where the first has no room, CH3O by its O. The dot is no bond)
      else if (!ion && was === null && (a.charge || a.radical) && a.label && !a.group && !doc.degree(id)) {
        const text = a.label.trim(), order = Math.max(0, Math.round(bondsAfter(id) - doc.valenceSum(id)));
        if (order && labelOverValent(text, order, 0).length) { const now = used(id, a, text, 0, order); if (now.label !== text) Object.assign(patch, now, { fileLabel: false }); }
      }
      out.updateAtom(id, patch);
    }
    for (const [kk, d] of reading.de) {
      if (!d) continue;
      const [a1, a2] = unkey(kk);
      const b = out.bondBetween(a1, a2);
      const order = (b?.order ?? 0) - (b && reading.slipped.has(kk) ? 1 : 0) + d / 2;
      if (!Number.isInteger(order) || order < 0) continue;
      if (b && order === 0) { out.removeBond(b.id); broken.push([a1, a2]); }
      else if (b) out.updateBond(b.id, { order, ...(order !== b.order && b.display !== 'solid' && b.display !== 'bold' ? { display: 'solid' } : {}), dpos: 'auto', ...(order === 1 ? { circle: undefined } : {}), showStereo: undefined, stereoLabel: undefined });
      else if (order > 0) formed.push([a1, a2]);
    }
    for (const kk of reading.slipped) { const b = reading.de.get(kk) ? undefined : out.bondBetween(...unkey(kk)); if (b) out.removeBond(b.id); }
    // a new bond to another structure brings it alongside
    for (const [p, q] of formed) {
      if (out.bondBetween(p, q)) continue;
      const order = (reading.de.get(key(p, q)) ?? 0) / 2;
      const sideP = out.fragmentOf(p);
      if (!sideP.has(q)) {
        const sideQ = out.fragmentOf(q);
        // the smaller structure moves to the larger one
        const [anchor, mover, moving] = sideQ.size <= sideP.size ? [p, q, sideQ] : [q, p, sideP];
        // (several new bonds between the same two structures, as a cycloaddition's: it moves to
        // keep them all short, not turned away from the first)
        const links = formed.filter(([x, y]) => (moving.has(x) && !moving.has(y) && (sideP.has(y) || sideQ.has(y))) || (moving.has(y) && !moving.has(x) && (sideP.has(x) || sideQ.has(x))))
          .map(([x, y]): [number, number] => (moving.has(x) ? [y, x] : [x, y]));
        // (fitted where the new bonds end on two or more of its atoms, which tell how it turns; a
        // carbene adding to an alkene, or SO2 to a diene, has them all on one atom, which goes
        // between the other structure's atoms with its own bonds turned away)
        const movers = new Set(links.map(([, b]) => b)), anchors = new Set(links.map(([a]) => a));
        // (a structure that comes away in this step, or goes to another one by a bond of its own, is no
        // obstacle: it is not where it is drawn when the step is done)
        const leaving = new Set<number>();
        for (const [x, y] of broken) { const sx = out.fragmentOf(x); if (!sx.has(y)) { const sy = out.fragmentOf(y); for (const id of sy.size <= sx.size ? sy : sx) leaving.add(id); } }
        for (const [x, y] of formed) {
          if (out.bondBetween(x, y) || links.some(([a, b]) => (a === x && b === y) || (a === y && b === x))) continue;
          const sx = out.fragmentOf(x);
          if (!sx.has(y)) { const sy = out.fragmentOf(y); for (const id of sy.size <= sx.size ? sy : sx) leaving.add(id); }
        }
        const lin = (links.length > 1 && movers.size > 1 ? fitAlongside(out, links, moving, leaving) : null)
          ?? (links.length > 1 && movers.size === 1 && anchors.size > 1 ? capAlongside(out, [...anchors], [...movers][0], moving, leaving) : null)
          ?? turnLin(bringAlongside(out, anchor, mover, moving, doc.atoms.get(mover)!));
        for (const id of moving) turned.set(id, compose(lin, turned.get(id) ?? turnLin(0)));
      }
      out.addBond(p, q, order);
    }
    // (a bond to the middle of an alkene, an allyl or a diene once the one in its place is there: until then it is all that holds the two together)
    for (const [c, { gone, metals }] of reading.unheld) {
      if (!out.atoms.has(c)) continue;
      for (const m of metals) { const b = out.bondBetween(c, m); if (b) out.removeBond(b.id); }
      if (!out.degree(c)) out.removeAtom(c); else if (gone.size) leaveMiddle(doc, out, c, gone);
    }
    // (and what is left of one drawn with a line to each atom, whether a line went with the bond that slipped or an arrow took it)
    const off = (id: number, m: number) => reading.slipped.has(key(id, m)) || !out.bondBetween(id, m);
    const metals = new Set([...[...reading.slipped].map(unkey), ...broken].flat().filter((id) => isMetalAtom(doc.atoms.get(id)!)));
    const unclear: number[] = [];
    for (const m of metals) {
      const held = new Set(doc.neighbors(m).map((a) => a.id));
      pushAll(unclear, chainLeft(out, held, new Set([...held].filter((id) => out.atoms.has(id) && off(id, m)))));
    }
    for (const l of lineLigands(doc, metals, doc.atoms)) {
      const rest = l.atoms.filter((id) => !off(id, l.metal));
      if (rest.length === l.atoms.length) continue;
      besideLeft(doc, out, l.metal, rest);
    }
    // a structure that came away moves off a little, so it looks apart
    const away: { moving: Set<number>; d: Vec }[] = [];
    const shift = ({ moving, d }: (typeof away)[number]) => { for (const id of moving) { const a = out.atoms.get(id)!; out.updateAtom(id, { x: a.x + d.x, y: a.y + d.y }); } };
    for (const [p, q] of broken) {
      const sideP = out.fragmentOf(p);
      if (sideP.has(q)) continue;
      const sideQ = out.fragmentOf(q);
      const [from, off, moving] = sideQ.size <= sideP.size ? [p, q, sideQ] : [q, p, sideP];
      const d = mul(norm(sub(out.atoms.get(off)!, out.atoms.get(from)!)), 0.6 * L);
      away.push({ moving, d });
      shift({ moving, d });
    }
    // (a structure turned to meet another: its CO2 or CONH still has each bond at the end it was drawn at)
    keepLabelEnds(out, new Map<string, unknown>([...[...out.atoms.keys()].map((id) => [`a${id}`, doc.atoms.get(id) ?? null] as const), ...[...atoms].flatMap((id) => doc.adj.get(id) ?? []).map((id) => [`b${id}`, doc.bonds.get(id)!] as const), ...[...out.bonds.keys()].filter((id) => !doc.bonds.has(id)).map((id) => [`b${id}`, null] as const)]));

    for (const s of bracketed?.shapes.values() ?? []) {
      const copy = structuredClone(s);
      for (const f of ['grp', 'grpPath', 'grpName', 'piece', 'ole', 'stack', 'pin'] as const) delete copy[f];
      out.addShape(copy);
    }
    // (what came away from a repeat unit goes on until the brackets fit between them)
    for (let k = 0; followBrackets(out, bracketed) && k < 4 && away.length; k++) {
      away.forEach(shift);
      bracketsUnsettled(out);
    }
    if (bracketsUnsettled(out)) reading.issues.push({ level: 'warning', text: BRACKETS_UNSETTLED, arrows: [], atoms: [...touched], bonds: [] });

    // arrows move no hydrogens: where the arrows change how an atom of a ligand that a metal holds by three atoms or more is bonded in the ligand or to the metal, and it would
    // have others than it had, there is no product (the two carbons of an alkene drawn with a line to each are read as a metallacycle's, so theirs say nothing)
    const metalAtoms = [...doc.atoms.values()].filter(isMetalAtom).map((a) => a.id), ligand = new Set(lineLigands(doc, metalAtoms, doc.atoms).flatMap((l) => l.atoms));
    for (const a of doc.atoms.values()) if ((a.multi?.length ?? 0) > 2 && doc.neighbors(a.id).some(isMetalAtom)) for (const id of a.multi!) ligand.add(id);
    const inLigand = new Set([...ligand, ...metalAtoms]);
    const bonding = (d: Doc, id: number) => d.neighbors(id).filter((n) => inLigand.has(n.id)).map((n) => `${n.id}:${d.bondBetween(id, n.id)!.order}`).sort().join(' ');
    // hydrogens are kept as they were: where the usual valences would now give another number (a
    // carbene, an odd ion, an atom of a ligand whose charge is now drawn on another), the atom is written out with them
    const hydrogens = new Map([...reading.after].flatMap(([id, x]) => (x.h === null ? [] : [[id, x.h] as const])));
    const undrawn: number[] = [];
    for (const id of ligand) {
      if (hydrogens.has(id) || !out.atoms.has(id) || out.atoms.get(id)!.label) continue;
      if (bonding(out, id) === bonding(doc, id)) hydrogens.set(id, plainH(doc, id)); else if (plainH(out, id) !== plainH(doc, id)) undrawn.push(id);
    }
    if (unclear.length) reading.issues.push({ level: 'error', text: LIGAND_UNCLEAR, arrows: [], atoms: [...new Set(unclear)], bonds: [] });
    else if (undrawn.length) reading.issues.push({ level: 'error', text: LIGAND_UNDRAWN, arrows: [], atoms: undrawn, bonds: [] });
    // (one written out can change how the rest of its ligand is read, so again until none is)
    for (let more = true; more;) { // bounded: each round writes out an atom that was not yet
      more = false;
      for (const [id, had] of hydrogens) {
        if (reading.issues.some((i) => i.level === 'error' && i.atoms.includes(id))) { hydrogens.delete(id); continue; }
        const a = out.atoms.get(id)!;
        // (a charge on a ligand's carbon that has a double bond, ends a chain on a 1½ one, or is put by the arrows on one between two may be the ligand's own or one more: its hydrogens say which)
        const orders = out.neighbors(id).map((n) => out.bondBetween(id, n.id)!.order);
        const unsaid = !a.label && !!a.charge && ligand.has(id) && (orders.includes(2) || orders.filter((o) => o === 1.5).length === 1 || (orders.includes(1.5) && a.charge !== doc.atoms.get(id)!.charge));
        if (!hasImplicitH(a.z) || (!unsaid && implicitHydrogens(a.z, out.valenceSum(id), a.charge) === had)) continue;
        out.updateAtom(id, { label: (SYMBOLS[a.z] ?? '') + (had ? 'H' + (had > 1 ? had : '') : ''), fileLabel: false });
        hydrogens.delete(id);
        more = true;
      }
    }

    // lone pairs, radical dots and circled charges, as the starting drawing showed them
    // measured on the product itself, not the starting drawing: an atom's label can have moved (a
    // measure that remembers labels by atom gives the old place, and a dot would land on the label)
    // or changed (a charge sign, an H more or fewer), and a symbol goes just clear of the label it now has
    const pm = plainMeasure(out), before = plainMeasure(doc);
    // (the atoms the arrows leave as they are first, so what is put on the others keeps clear of their symbols)
    for (const id of [...atoms].sort((p, q) => Number(reading.after.has(p)) - Number(reading.after.has(q)))) {
      const list = symbols.get(id) ?? [];
      const was = doc.atoms.get(id)!, now = out.atoms.get(id)!;
      const x = reading.after.get(id);
      if (!x) {
        // unchanged: the same symbols, where they were round it (turned with its structure)
        const lin = turned.get(id) ?? turnLin(0);
        for (const s of list) {
          const c = centre(s), off = apply(lin, sub(c, was));
          // Lone pairs turn with the structure. Circled charges and single dots stay upright
          // and keep their size.
          const spin = isLonePair(s) ? lin : turnLin(0);
          const h1 = apply(spin, sub({ x: s.x1, y: s.y1 }, c)), h2 = apply(spin, sub({ x: s.x2, y: s.y2 }, c));
          const at = add(now, off);
          const { id: _id, pin: was0, ...rest } = structuredClone(s);
          const sh = out.addShape({ ...rest, x1: at.x + h1.x, y1: at.y + h1.y, x2: at.x + h2.x, y2: at.y + h2.y });
          // still stuck where it was (to its atom, or to a bond's or gap's two atoms: the atoms keep
          // their ids), made again where it now is; stuck to its atom if those are no longer there
          if (was0) {
            const pin = makePin(out, was0.on, was0.on === 'atom' ? [was0.ref[0]] : was0.ref.slice(0, 2), centre(sh), shapeAxis(sh)) ?? symbolPin(out, sh);
            if (pin) out.updateShape(sh.id, { pin });
          }
        }
        continue;
      }
      // the pairs left are those the arrows didn't start at, so they keep their own look (a bar or two
      // dots): the pair nearest where an arrow from this atom starts is counted last, and goes first
      const ownPairs = list.filter(isLonePair);
      const used = new Set<number>();
      // (the electron of a dot typed in the label, Br•, is counted as a drawn one is)
      const typed = (reading.dn.get(id) ?? 0) % 2 !== 0 && typedRadical(doc, doc.atoms.get(id)!) !== null;
      let unpaired = unpairedOn(doc, id) || (typed ? 1 : 0);
      for (const st of reading.steps) {
        const tail = st.from.kind === 'atom' && st.from.id === id ? doc.arrows.get(st.arrow)?.tail : undefined;
        if (!tail) continue;
        // (the pair of this atom nearest the tail: the tail starts the gap it was drawn with beyond the pair's
        // dots, which today's Settings may not give, so any gap Settings allows is allowed on top of the half bond)
        let best: Shape | undefined, bestD = 0.5 * L + ARROW_GAP_MAX;
        // (a radical's fishhook takes its unpaired electron, not a pair, unless it starts nearer one of its pairs than its dot)
        if (st.k === 1 && unpaired > 0) {
          const dots = list.filter((s) => s.symbol === 'Electron').map((s) => dist(centre(s), tail)), pair = Math.min(...ownPairs.map((s) => dist(centre(s), tail)));
          if (!dots.length || Math.min(...dots) <= pair) { unpaired--; continue; }
        }
        for (const s of ownPairs) { const d = dist(centre(s), tail); if (!used.has(s.id) && d < bestD) { bestD = d; best = s; } }
        if (best) used.add(best.id);
      }
      const pairLooks: ('LonePair' | 'LonePairBar')[] = [...ownPairs.filter((s) => !used.has(s.id)), ...ownPairs.filter((s) => used.has(s.id))]
        .map((s) => s.symbol === 'LonePairBar' ? 'LonePairBar' : 'LonePair');
      const dnA = reading.dn.get(id) ?? 0;
      // count electrons, not pairs: the drawn pairs and dot, plus what the arrows brought or took,
      // less the dot it has after. A fishhook from a lone pair leaves one pair fewer and a dot;
      // one electron onto a radical makes its dot a pair.
      const nDots = x.radical === 'doublet' ? 1 : 0;
      const drawn = 2 * pairLooks.length + (was.radical === 'doublet' || typed ? 1 : 0) + dnA - nDots;
      // (a pair an arrow brings is shown only where the whole structure's are: a leaving group gets its charge alone)
      const nPairs = Math.max(0, Math.min(Math.floor(drawn / 2), showsAll(id) ? Infinity : pairLooks.length - used.size));
      const taken: Vec[] = [];
      // (a sign moved by hand stays where it is round the atom, showing the new charge, where nothing of the product is there)
      const sign = Math.abs(now.charge) === 1 && was.hideCharge ? list.find((s) => signOf(s) === was.charge && placedSign(doc, before, s) === null) : undefined;
      if (sign) {
        const at = add(now, apply(turned.get(id) ?? turnLin(0), sub(centre(sign), was))), hw = Math.abs(sign.x2 - sign.x1) / 2, hh = Math.abs(sign.y2 - sign.y1) / 2;
        const { id: _id, pin: _pin, ...rest } = structuredClone(sign);
        if (clearFor(out, pm, id, at, Math.max(hw, hh))) {
          out.updateAtom(id, { hideCharge: true });
          const circled = CIRCLED.has(sign.symbol!), sh = out.addShape({ ...rest, symbol: now.charge > 0 ? (circled ? 'CirclePlus' : 'Plus') : circled ? 'CircleMinus' : 'Minus', x1: at.x - hw, y1: at.y - hh, x2: at.x + hw, y2: at.y + hh });
          const pin = makePin(out, 'atom', [id], at, shapeAxis(sh));
          if (pin) out.updateShape(sh.id, { pin });
          taken.push(at);
        }
      }
      const kept = taken.length > 0;
      // (a plain sign moved off its label stays plain: the label's own, put by its atom below)
      const plain = !kept && now.hideCharge && list.some((s) => s.symbol === 'Plus' || s.symbol === 'Minus');
      if (plain) out.updateAtom(id, { hideCharge: false });
      const circle = !kept && !plain && now.hideCharge && Math.abs(now.charge) === 1 ? (now.charge > 0 ? 'CirclePlus' : 'CircleMinus') : null;
      const circled = (k: string) => k === 'CirclePlus' || k === 'CircleMinus';
      const put = (kind: 'LonePair' | 'LonePairBar' | 'Electron' | 'CirclePlus' | 'CircleMinus', size: number, way?: Vec) => {
        const spot = way ? { dir: way, at: symbolAt(out, pm, id, way, size) } : circled(kind) ? { dir: { x: 0, y: -1 }, at: chargeSpot(out, pm, id, size) } : symbolSpot(out, pm, id, taken, size), { dir, at } = spot;
        taken.push(at);
        const n = perp(dir);
        const two = kind === 'LonePair' || kind === 'LonePairBar';
        const half = two ? 1.12 : kind === 'Electron' ? 0 : size / 2;
        const box = two
          ? { x1: at.x - n.x * half, y1: at.y - n.y * half, x2: at.x + n.x * half, y2: at.y + n.y * half }
          : { x1: at.x - half, y1: at.y - half, x2: at.x + half, y2: at.y + half };
        // stuck to its atom, so it can be picked and moves with it
        const sh = out.addShape({ kind: 'symbol', symbol: kind, ...box });
        // (to this atom, however far out a large label puts it)
        const pin = makePin(out, 'atom', [id], at, shapeAxis(sh));
        if (pin) out.updateShape(sh.id, { pin });
      };
      // (a radical's dot is spaced with its pairs)
      const ways = nPairs ? pairDirs(out, pm, id, nPairs + nDots) : [];
      for (let i = 0; i < nPairs; i++) put(pairLooks[i] ?? pairLooks[0] ?? pairLook, 2.6, ways[i]);
      for (let i = 0; i < nDots; i++) put('Electron', 1.4, ways[nPairs + i]);
      // (then its charge, as the + and − keys place one, in a corner they leave)
      if (circle) put(circle, 4.5);
    }
    // each charge by its own atom, not after its hydrogens
    chargesByAtoms(out, pm, atoms);
  });

  // Four sigma bonds fill the valence shell of an octet-limited atom, leaving no orbital for the ring.
  // Silicon and germanium are held to this too: silabenzene's Si and germabenzene's Ge have three σ
  // bonds, and a nucleophile adding to one gives a four-coordinate atom outside the aromatic ring
  // (Tokitoh, Acc. Chem. Res. 2004, 37, 86–94, on stable sila- and germaaromatics). Tin is not
  // listed: it counts as a metal here, so 1½ bonds to it make no ring aromaticBondInRing finds.
  // Phosphorus and sulfur are not held to it: a λ⁵-phosphinine's P has four σ bonds in a ring
  // still drawn as aromatic (Mathey, ed., Phosphorus–Carbon Heterocyclic Chemistry, 2001, on
  // phosphinines), as a thiabenzene's S has three; they may expand their octet.
  const aromaticError = 'An atom in this aromatic ring would be bonded to four or more atoms, counting its hydrogens. Draw the starting ring with single and double bonds.';
  let blockedRing = false;
  for (const id of new Set(formed.flat())) {
    const a = doc.atoms.get(id)!;
    if (!OCTET.has(a.z) && !HEAVY_GROUP_14.has(a.z)) continue;
    const bonds = (doc.adj.get(id) ?? []).filter((bid) => aromaticBondInRing(doc, bid));
    if (!bonds.length) continue;
    // (a σ bond to a metal counts; a dative, ionic or hydrogen bond doesn't)
    // (nor one drawn to a later atom of its label, the CH2 of CCH2: that atom's bond, not the ring atom's)
    const own = doc.bondOrderSum(id);
    const later = (drawing: Doc, b: Bond) => !!a.label && !a.group && joinsLater(drawing, id, a.label, own, b);
    const attached = (drawing: Doc) => (drawing.adj.get(id) ?? []).filter((bid) => { const b = drawing.bonds.get(bid)!; return !outsideValence(b) && !later(drawing, b); }).length;
    const graph = a.label ? atomLabelGraph(a, own - (a.group ? 0 : laterJoinValence(doc, id, a.label, own))) : null;
    const fromLabel = (graph?.atoms[0]?.hCount ?? 0)
      + (graph?.bonds.filter((b) => b.a === 0 || b.b === 0).length ?? 0);
    // (the hydrogens drawn on the starting atom; a dative or ionic bond or a metal neighbor doesn't hide them)
    const fixed = a.label ? fromLabel : hasImplicitH(a.z) ? implicitHydrogens(a.z, doc.valenceSum(id), a.charge) : 0;
    if (attached(doc) + fixed >= 4 || attached(out) + fixed < 4) continue;
    blockedRing = true;
    // (an atom already said to go past its octet has its one message: the ring is part of that
    // problem; another error about the atom, such as an arrow starting where it has no pair, is not)
    if (reading.issues.some((i) => i.level === 'error' && i.atoms.includes(id) && PAST_OCTET.test(i.text))) continue;
    const arrows = reading.steps.filter((s) => endAtoms(doc, s.from).includes(id) || endAtoms(doc, s.to).includes(id)).map((s) => s.arrow);
    reading.issues.push({ level: 'error', text: aromaticError, arrows, atoms: [id], bonds });
  }
  if (blockedRing) return null;
  // (a label whose joining atom can't be told is left to be drawn out)
  for (const id of unclearLabels) {
    const arrows = reading.steps.filter((s) => endAtoms(doc, s.from).includes(id) || endAtoms(doc, s.to).includes(id)).map((s) => s.arrow);
    reading.issues.push({ level: 'error', text: `It can't be told which atom of “${doc.atoms.get(id)!.label!.trim()}” has the new bond. Draw that group out with its atoms and bonds.`, arrows, atoms: [id], bonds: [] });
  }
  if (unclearLabels.length) return null;

  // what the usual chemistry warnings say about the changed atoms that have labels
  for (const id of touched) {
    const a = out.atoms.get(id);
    // (its own plus taken off it by the arrow, NH4+ now NH4, it is the same group. BH4− that an arrow starts at gives a hydride, which no bond of its shows)
    const was = doc.atoms.get(id)!;
    if (!a || !a.label || (was.label !== a.label && !(typedIon(doc, id)?.bare === a.label && labelCharge(was.label ?? '') > 0))) continue;
    const w = atomWarnings(out, a).find(isTooMany);
    if (w && !reading.issues.some((i) => i.atoms.includes(id))) reading.issues.push({ level: 'error', text: w, arrows: reading.steps.filter((s) => endAtoms(doc, s.from).includes(id) || endAtoms(doc, s.to).includes(id)).map((s) => s.arrow), atoms: [id], bonds: [] });
  }

  // The label of a reagent drawn as a label of its own that has just been bonded is written from the atom
  // that made the bond, as a label meets its bond at its first atom: a methoxide typed MeO gives OMe, drawn
  // MeO– with its oxygen at the bond, never the methyl there. (After the warnings above, which are about
  // the label the person typed; not for a label whose letters carry marks of their own, which are kept by
  // their place in the text, nor for one with a mass number, which is drawn on the atom the letters put it on.)
  out.bulk(() => {
    for (const id of new Set(formed.flat())) {
      const a = out.atoms.get(id);
      if (!a?.label || a.group || a.labelMarks || a.isotope || doc.degree(id) > 0) continue;
      const spelled = labelFromJoiningAtom(a.label);
      if (spelled) out.updateAtom(id, { label: spelled });
    }
  });
  return out;
}

/**
 * Bring a structure alongside another for a new bond from `anchor` to `mover`: `mover` goes a
 * bond length off `anchor` in the most open direction (leaning towards where it was drawn), and
 * its structure turns so its other bonds point away. Gives the angle it was turned by.
 */
function bringAlongside(doc: Drawing, anchor: number, mover: number, moving: Set<number>, drawnAt: Vec): number {
  const a = doc.atoms.get(anchor)!, v = doc.atoms.get(mover)!;
  const L = doc.style.bondLength;
  const base = angleOf(sproutDir(doc, anchor));
  const toward = angleOf(sub(drawnAt, a));
  const nbrs = doc.neighbors(mover).filter((n) => moving.has(n.id));
  const back = nbrs.length ? angleOf(sub(nbrs.reduce((s, n) => add(s, n), { x: 0, y: 0 }), mul(v, nbrs.length))) : null;
  const others = [...doc.atoms.values()].filter((x) => !moving.has(x.id));
  const pts = [...moving].map((id) => doc.atoms.get(id)!);
  let best = { score: Infinity, ang: 0, at: { x: 0, y: 0 } };
  const off = (x: number, y: number) => Math.min(Math.abs(normAngle(x - y)), 2 * Math.PI - Math.abs(normAngle(x - y)));
  for (let k = -12; k < 12; k++) {
    const dir = base + k * 15 * DEG;
    const at = add(a, fromAngle(dir, L));
    // its own bonds point on away from the new one
    const ang = back === null ? 0 : dir - back;
    let clash = 0;
    for (const p of pts) {
      const q = add(at, turn(sub(p, v), ang));
      for (const o of others) {
        if (o.id === anchor && p.id === mover) continue;
        const d = dist(q, o);
        if (d < 0.9 * L) clash += (0.9 * L - d) / L;
      }
    }
    const score = 10 * clash + off(dir, base) + 0.5 * off(dir, toward);
    if (score < best.score) best = { score, ang, at };
  }
  for (const p of pts) {
    const q = add(best.at, turn(sub(p, v), best.ang));
    doc.updateAtom(p.id, { x: q.x, y: q.y });
  }
  return best.ang;
}

/**
 * Move and turn a structure whole so that each of several new bonds to another one (`links`:
 * the other structure's atom, then this one's) is about a bond long, from where it is drawn (a
 * diene and a dienophile drawn facing each other). The bonds come out as near a bond long as
 * the two shapes allow: where the ends on one side are further apart than on the other (an
 * s-trans diene's ends and ethene's two carbons) they are longer (about 1.3 bond lengths there).
 * Where the structure would then run into the other one, it is flipped over the line through its
 * linked atoms (its other bonds to the other side), its wedges and H-Dots turned over so its
 * stereocentres stay as they were; not when it has plain bold, hashed or dashed bonds. Gives how it was turned (and flipped), or null, with nothing moved, when it
 * runs into the other structure either way. Running into another structure of the drawing (`leaving` aside: those
 * that come away or go elsewhere in this step) is only a reason to take the side that runs into it less, never to
 * refuse a place: that would leave the new bonds as long as the drawing had them. (Exported for the tests.)
 */
export function fitAlongside(doc: Drawing, links: [number, number][], moving: Set<number>, leaving: Set<number>): Lin | null {
  const L = doc.style.bondLength;
  const anchors = links.map(([a]) => doc.atoms.get(a)!);
  // the moving atoms' places, turned by `ang` about the origin and then shifted by `t`
  const start = new Map([...moving].map((id) => { const a = doc.atoms.get(id)!; return [id, { x: a.x, y: a.y }] as const; }));
  let ang = 0, t = { x: 0, y: 0 };
  const placed = (id: number) => add(turn(start.get(id)!, ang), t);
  for (let it = 0; it < 40; it++) {
    // where each moving end should be: a bond length from its partner, the way it lies now
    const from = links.map(([, b]) => placed(b));
    const to = from.map((f, i) => { const d = sub(f, anchors[i]), l = Math.hypot(d.x, d.y); return l < 1e-9 ? f : add(anchors[i], mul(d, L / l)); });
    // the turn and shift that bring the ends there best (least squares)
    const cf = mul(from.reduce((s, v) => add(s, v), { x: 0, y: 0 }), 1 / from.length);
    const ct = mul(to.reduce((s, v) => add(s, v), { x: 0, y: 0 }), 1 / to.length);
    let sin = 0, cos = 0;
    from.forEach((f, i) => { const u = sub(f, cf), w = sub(to[i], ct); cos += u.x * w.x + u.y * w.y; sin += u.x * w.y - u.y * w.x; });
    const da = Math.atan2(sin, cos);
    // the step: turned by da about cf, then cf moved to ct
    ang += da;
    t = add(sub(ct, turn(cf, da)), turn(t, da));
    if (Math.abs(da) < 1e-6 && Math.hypot(ct.x - cf.x, ct.y - cf.y) < 1e-4 * L) break;
  }
  // a moved atom too near an atom of the other structure runs into it (but for the atom it makes
  // its new bond to): a clash that rules the place out. One near an atom of a third structure only
  // counts against it, so the side with less of that is taken
  const own = new Set<number>();
  for (const [a] of links) for (const id of doc.fragmentOf(a)) if (!moving.has(id)) own.add(id);
  const hard = [...own].map((id) => doc.atoms.get(id)!);
  const soft = [...doc.atoms.values()].filter((x) => !moving.has(x.id) && !own.has(x.id) && !leaving.has(x.id));
  const linked = new Set(links.map(([a, b]) => `${a} ${b}`));
  const overlap = (at: (id: number) => Vec, among: Atom[]) => {
    let sum = 0;
    for (const id of moving) { const q = at(id); for (const o of among) if (!linked.has(`${o.id} ${id}`)) { const d = dist(q, o); if (d < 0.9 * L) sum += (0.9 * L - d) / L; } }
    return sum;
  };
  const plain = overlap(placed, hard) === 0 ? overlap(placed, soft) : null;
  if (plain === 0) {
    for (const id of moving) { const q = placed(id); doc.updateAtom(id, { x: q.x, y: q.y }); }
    return turnLin(ang);
  }
  // flipped over the line through its first two linked atoms, which stay where they are
  const ends = [...new Set(links.map(([, b]) => b))].map(placed);
  // (any mark a stereocentre is read from: a wedge, a hash, a bold or dashed bond, an H-Dot; a mirror image would
  // invert it. A wedge turned over (turnedOverWedge) and an H-Dot's dot and dash swapped keep it as it was, so
  // those are flipped with their marks turned over; a plain bold, hashed or dashed bond, drawn for perspective,
  // isn't flipped at all)
  const marked = [...doc.bonds.values()].filter((b) => (moving.has(b.a1) || moving.has(b.a2)) && (isWedge(b.display) || (stereoSense(b) !== null && stereoSense(b) !== 'either')));
  const flat = marked.some((b) => !isWedge(b.display));
  if (!flat && ends.length > 1) {
    const u = norm(sub(ends[1], ends[0]));
    const flip: Lin = [u.x * u.x - u.y * u.y, 2 * u.x * u.y, 2 * u.x * u.y, u.y * u.y - u.x * u.x];
    const mirrored = (id: number) => add(ends[0], apply(flip, sub(placed(id), ends[0])));
    const turned = overlap(mirrored, hard) === 0 ? overlap(mirrored, soft) : null;
    // (a flip over the line through the first two linked atoms moves the others: when the unflipped place is free of a hard
    // clash, a flip must not leave any new bond longer than that place gives it; when it clashes hard, the flip is all there is)
    const lengthens = plain !== null && links.some(([a, b]) => dist(doc.atoms.get(a)!, mirrored(b)) > dist(doc.atoms.get(a)!, placed(b)) + 1e-6);
    if (turned !== null && (plain === null || turned < plain) && !lengthens) {
      // (an atom drawn in perspective, a chair's or a 3-D template's, has its depth turned over too, as
      // Flip does (turnDepthsOver): mirrored on the page with its depth kept, its stereocentre would invert)
      const deep: number[] = [];
      for (const id of moving) {
        const a = doc.atoms.get(id)!, q = mirrored(id), h = a.hDot;
        const depth = a.depth === undefined ? undefined : -a.depth;
        if (depth !== undefined) deep.push(id);
        // (no 3-D place, xyz, to turn over: productDrawing leaves it off every atom it copies)
        doc.updateAtom(id, { x: q.x, y: q.y, ...nudgeOver(a, (p) => apply(flip, turn(p, ang))), ...(h ? { hDot: h === 'dot' ? 'dash' : 'dot' } : {}), ...(depth !== undefined ? { depth } : {}) });
      }
      for (const b of marked) doc.updateBond(b.id, { display: turnedOverWedge(b.display) });
      if (deep.length) layerByDepth(doc, deep);
      return compose(flip, turnLin(ang));
    }
  }
  if (plain !== null) {
    for (const id of moving) { const q = placed(id); doc.updateAtom(id, { x: q.x, y: q.y, ...nudgeOver(doc.atoms.get(id)!, (p) => turn(p, ang)) }); }
    return turnLin(ang);
  }
  return null;
}

/**
 * Bring a structure alongside another where its one atom `mover` makes new bonds to several of
 * the other's atoms (`anchors`), as a carbene adds to an alkene or SO2 to a diene: `mover` goes
 * as near a bond length from each as they allow, on the side away from the rest of their
 * structure, and its structure turns so its own bonds point on away. Gives how it was turned.
 */
function capAlongside(doc: Drawing, anchors: number[], mover: number, moving: Set<number>, leaving: Set<number>): Lin {
  const L = doc.style.bondLength;
  const v = doc.atoms.get(mover)!;
  const as = anchors.map((id) => doc.atoms.get(id)!);
  const c = mul(as.reduce((s, a) => add(s, a), { x: 0, y: 0 }), 1 / as.length);
  // away from the rest of the anchors' structure; else (nothing else there) the side it is drawn on
  const rest = [...doc.fragmentOf(anchors[0])].filter((id) => !moving.has(id) && !anchors.includes(id)).map((id) => doc.atoms.get(id)!);
  const g = rest.length ? mul(rest.reduce((s, a) => add(s, a), { x: 0, y: 0 }), 1 / rest.length) : null;
  let n = g && dist(c, g) > 1e-6 * L ? norm(sub(c, g)) : perp(norm(sub(as[1], as[0])));
  if (!g || dist(c, g) <= 1e-6 * L) { if ((v.x - c.x) * n.x + (v.y - c.y) * n.y < 0) n = mul(n, -1); }
  // (two anchors: along the line square to theirs, on the side found, so both new bonds are a bond long;
  // only that line is the same distance from both)
  if (as.length === 2 && dist(as[0], as[1]) > 1e-6 * L) {
    const p = perp(norm(sub(as[1], as[0])));
    const along = n.x * p.x + n.y * p.y;
    n = Math.abs(along) > 1e-6 ? mul(p, Math.sign(along)) : ((v.x - c.x) * p.x + (v.y - c.y) * p.y < 0 ? mul(p, -1) : p);
  }
  const r = Math.max(...as.map((a) => dist(a, c)));
  const nbrs = doc.neighbors(mover).filter((x) => moving.has(x.id));
  const back = nbrs.length ? angleOf(sub(nbrs.reduce((s, x) => add(s, x), { x: 0, y: 0 }), mul(v, nbrs.length))) : null;
  const place = (side: Vec) => {
    const at = add(c, mul(side, Math.sqrt(Math.max(L * L - r * r, 0))));
    const ang = back === null ? 0 : angleOf(side) - back;
    return { ang, pts: [...moving].map((id) => { const a = doc.atoms.get(id)!; return { id, q: add(at, turn(sub(a, v), ang)) }; }) };
  };
  // a moved atom too near an atom of the other structure runs into it (but for the mover by the
  // anchors it bonds to), as fitAlongside has it: then the other side, when that is clear. One near
  // a third structure's atom only counts against a side (less of it is better), as there
  const own = new Set(doc.fragmentOf(anchors[0]));
  const hard = [...own].filter((id) => !moving.has(id)).map((id) => doc.atoms.get(id)!);
  const soft = [...doc.atoms.values()].filter((x) => !moving.has(x.id) && !own.has(x.id) && !leaving.has(x.id));
  const overlap = (pts: { id: number; q: Vec }[], among: Atom[], reach = 0.9) => {
    let sum = 0;
    for (const { id, q } of pts) for (const o of among) {
      if (id === mover && anchors.includes(o.id)) continue;
      const d = dist(q, o), r = (id === mover ? reach : 0.9) * L;
      if (d < r) sum += (r - d) / L;
    }
    return sum;
  };
  let put = place(n);
  const hardHere = overlap(put.pts, hard), softHere = overlap(put.pts, soft);
  if (hardHere > 0 || softHere > 0) {
    // (the other side is the side of the anchors' own structure: taken only where the mover is
    // well clear of it, so not in the middle of a ring, whose atoms are all about a bond away)
    const other = place(mul(n, -1));
    if (overlap(other.pts, hard, 1.15) === 0 && (hardHere > 0 || overlap(other.pts, soft) < softHere)) put = other;
  }
  for (const { id, q } of put.pts) doc.updateAtom(id, { x: q.x, y: q.y, ...nudgeOver(doc.atoms.get(id)!, (p) => turn(p, put.ang)) });
  return turnLin(put.ang);
}

/** The box round some atoms and arrows (for placing what comes after them). */
export function boxOf(doc: Doc, atoms: Iterable<number>, arrows: Iterable<number>): Rect | null {
  let b: Rect | null = null;
  const grow = (p: Vec) => { b = b ? { x1: Math.min(b.x1, p.x), y1: Math.min(b.y1, p.y), x2: Math.max(b.x2, p.x), y2: Math.max(b.y2, p.y) } : { x1: p.x, y1: p.y, x2: p.x, y2: p.y }; };
  for (const id of atoms) { const a = doc.atoms.get(id); if (a) grow(a); }
  for (const id of arrows) { const r = doc.arrows.get(id); if (r) for (const p of arrowPoints(r, 12, turnsIn(doc.shapes))) grow(p); }
  return b;
}
