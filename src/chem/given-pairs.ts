// Neutral ligands written in a formula or a label (PPh3, dppe, en, cod) give their metal a lone
// pair: the atom that gives it keeps the hydrogens it has as a free molecule. Used for text boxes
// read as chemistry (species.ts) and for drawn labels (the molfile, the label's tooltip, files).

import { numberFirst } from './typed-charge';
import { isMetalAtom, otherIsMetal, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { carboxylateBeside, oneCharge } from '../label-charge';
import { GROUP_13, groupNumber, hasImplicitH, implicitHydrogens, isMetal, leadingMetal, lowestValence, maxValence, chargedMetalFormula, nickelBeside, oniumSite, valenceOfBonds } from './elements';
import { labelBridge } from './diatomic-bridge';
import { groupFormula } from './group-formula';
import { acidAtFarEnd, bracketsUnbalanced, L_LIGAND_NAMES, NICKNAMES, atomLabelGraph, diatomicOrder, isCarbonylLabel, kekulize, labelDonates, labelJoinAt, noPairWithBond, parseSmiles, formulaGroups, tokenize, type MiniGraph, halfOfDimer } from './labels';
import { stereoSense, notCovalent } from './stereo';
import { ALKENE_LIGANDS, givesLonePair, ligandBonding, moreDonors } from './ligand-bonding';

/** The main-group metals whose adducts files can't hold with coordination bonds: beryllium, aluminum, gallium, indium, tin and lead (as ADDUCT_MOST in molfile.ts). */
const ADDUCT_METALS = [4, 13, 31, 49, 50, 82];

/** Superoxide, peroxide, disulfide and diselenide (IUPAC Red Book 2005, table IX), with their charge raised, typed on the line or after brackets, or beside the label: O2⁻, S2²⁻, [O2]2−, O22−. */
const ATOMS_ION = /^(\[?)(O|S|Se)2(\]?)([\^ ]?)([2²]?[−⁻]|−−|⁻⁻)?$/;

/**
 * A label on one single line to a metal that is an ion of two atoms of one element, spelled one way however it is typed: with
 * one −, its atoms with the − beside them (O2 with −1, joined by its first atom: M–O–O⁻), and with two, as typed on the line (O22−, which
 * gives the metal a pair). Null for any other label, for O2− or S2− on the line, an oxide or a sulfide, for Se2⁻, a selenide as everywhere, and for O2(−), which says neither.
 */
export function ionOnMetal(doc: Doc, drawn: Atom): Atom | null {
  if (!drawn.label || drawn.group || drawn.isotope || drawn.radical || drawn.charge > 0) return null;
  // (only the count of the atoms may be lowered: the second 2 of S₂₂⁻ is no charge)
  const own = drawn.label.trim(), low = /^\[?(?:O|S|Se)₂/.test(own), a = oneCharge({ ...drawn, label: low ? own.replace('₂', '2') : own });
  const text = a.label!, m = ATOMS_ION.exec(numberFirst(text).replace(/[-–]/g, '−'));
  // (a longer chain with its charge raised or after brackets, S4²⁻, S4^2−, Te2²⁻ or [S4]2−, as typed on the line, S42−; and the
  // trisulfide's S3⁻ with the − beside it, the one known with one charge. Te2⁻ is a telluride, as Se2⁻ a selenide)
  const plain = own.replace(/[₀-₉]/g, (d) => d.normalize('NFKC')), named = drawn.charge || NICKNAMES[own] ? null : /^(?:(S3)⁻|\[(S3)\][-−⁻]|((?:S|Se|Te)[3-9]|Te2)(?:²|\^2|\s2)[-−⁻]|\[((?:S|Se|Te)[3-9]|Te2)\][2²][-−⁻])$/.exec(plain);
  const one = named?.[1] ?? named?.[2], two = named?.[3] ?? named?.[4];
  if ((one ?? two) && !NICKNAMES[(one ?? two)!] && onOneMetal(doc, drawn)) return two ? { ...drawn, label: `${two}2−` } : { ...drawn, label: one!, charge: -1 };
  if (!m || !m[1] !== !m[3] || !m[5] === !a.charge || (!m[5] && m[4]) || !onOneMetal(doc, a)) return null;
  const [, box, el, , apart, sign] = m, body = `${el}2`;
  // (nor where a name of the person's own is one of its spellings; and with the 2 lowered or the sign set apart, O₂− or O2 −, the 2 counts the atoms)
  if (NICKNAMES[own] || NICKNAMES[text] || NICKNAMES[body] || (sign === '−' && !box && !low && !apart) || (text === 'Se2⁻' && !low)) return null;
  const q = a.charge || (sign.length === 2 ? -2 : -1);
  if (q === -2 && NICKNAMES[`${body}2−`]) return null;
  return q === -1 ? { ...a, label: body, charge: -1 } : q === -2 ? { ...a, label: `${body}2−`, charge: 0 } : null;
}

/** Whether an atom has two bonds or more, each a single line or an arrow from it, and one of them at least to a metal. */
function bridgesMetal(doc: Doc, a: Atom): boolean {
  const own = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b) || b.display === 'dative');
  return own.length > 1 && own.every((b) => b.order === 1 && (b.display !== 'dative' || b.a1 === a.id)) && own.some((b) => otherIsMetal(doc, b, a.id));
}

/** Whether an atom's only bond is a single line, or a dative one, to a metal (a hydrogen bond or an ionic contact beside it is no bond of its own, as in carboxylateOnMetal). */
function onOneMetal(doc: Doc, a: Atom): boolean {
  const own = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b) || b.display === 'dative'), b = own[0];
  return own.length === 1 && b.order === 1 && otherIsMetal(doc, b, a.id);
}

/** Oxyanions written from their middle atom, as text with their digits on the line: each from the oxygen a metal holds, and its charge. */
const OXYANIONS: ReadonlyMap<string, [string, number]> = new Map([
  ['SO4', ['OSO3', 2]], ['SeO4', ['OSeO3', 2]], ['PO4', ['OPO3', 3]], ['AsO4', ['OAsO3', 3]], ['CO3', ['OCO2', 2]], ['NO3', ['ONO2', 1]], ['HSO4', ['OSO3H', 1]], ['HCO3', ['OCO2H', 1]], ['HPO4', ['OPO3H', 2]], ['H2PO4', ['OPO3H2', 1]], ['ClO4', ['OClO3', 1]],
]);

/** Whether a label is one of them, with its charge or without. */
export const isOxyanion = (label: string): boolean => label.length < 15 && OXYANIONS.has(/^((?:H2(?=P))?[A-Z][A-Za-z]{0,2}O[34])(?:[23]?[-–−]|[-–−]{2,3})?$/.exec(label.normalize('NFKC').replace(/[[\]()^\s]/g, ''))?.[1] ?? '');

/** Whether an atom's lines go to an aluminum or a gallium. */
const onAluminum = (doc: Doc, a: Atom): boolean => (doc.adj.get(a.id) ?? []).some((id) => { const b = doc.bonds.get(id)!; return [13, 31].includes(doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)?.z ?? 0); });

/** A diazo compound's anion on one single line to a metal, EtO2CCN2− on Pd: its carbon's − is that line, EtO2CC(N2)–Pd. Null for any other label. */
function diazoOnMetal(doc: Doc, drawn: Atom): Atom | null {
  const m = drawn.charge ? null : /^(.*C[HD]?)(?:N2|\(=?N2\))[-–−⁻]$/.exec(drawn.label!.normalize('NFKC'));
  return m && !/O2C$/.test(m[1]) && onOneMetal(doc, drawn) && !(doc.adj.get(drawn.id) ?? []).some((id) => doc.bonds.get(id)!.display === 'dative') ? { ...drawn, label: `${m[1]}(N2)` } : null;
}

/**
 * A sulfate, phosphate, carbonate, nitrate or the like on one single line to a metal, SO42−, PO4³⁻ or NO3, spelled from the oxygen
 * the metal holds, OSO32− (kappa-O; IUPAC Red Book 2005, table IX): its middle atom has no pair or bond to give; or a diazo compound's anion (diazoOnMetal). Null for any other label.
 */
export function oxyanionOnMetal(doc: Doc, drawn: Atom): Atom | null {
  if (!drawn.label || drawn.group || drawn.isotope || drawn.radical || drawn.charge > 0 || drawn.label.length > 40 || NICKNAMES[drawn.label.trim()]) return null;
  const text = drawn.label.normalize('NFKC').replace(/[[\]()^\s]/g, '').replace(/[-–]/g, '−'), m = /^((?:H2(?=P))?[A-Z][A-Za-z]{0,2}O[34])(.*)$/.exec(text), ion = m && OXYANIONS.get(m[1]);
  if (!ion && /N2/.test(text)) return diazoOnMetal(doc, drawn);
  if (bracketsUnbalanced(drawn.label)) return null;
  // (a hydrogen sulfite with its − beside it, HSO3 or TeO3H, as with it typed, SO3H−: an oxygen's, and its hydrogen kept)
  const sulfite = drawn.charge === -1 ? /^(?:H(S|Se|Te)O3|(S|Se|Te)O3H)$/.exec(text) : null;
  if (sulfite && onOneMetal(doc, drawn) && !onAluminum(doc, drawn)) return { ...drawn, label: `${sulfite[1] ?? sulfite[2]}O3H−`, charge: 0 };
  if (!m || !ion) return null;
  // (between two metals or more, or a metal and a carbon, with its charge beside it: as with its charge typed, SO42−, whose oxygens the lines meet, oxoanionOxygens)
  if (!m[2] && drawn.charge === -ion[1] && m[1] !== 'ClO4' && bridgesMetal(doc, drawn)) return { ...drawn, label: `${m[1]}${ion[1] > 1 ? ion[1] : ''}−`, charge: 0 };
  if (!onOneMetal(doc, drawn)) return null;
  // (aluminum and gallium with one line would take hydrogens for the bond: as typed, it is said to be unread. Not a nitrate or hydrogen carbonate, held by its O as OAc− is, in an aluminate)
  const [spelled, q] = ion;
  if ((m[2] || drawn.charge) && onAluminum(doc, drawn) && !(q === 1 && /^H?[NC]O3$/.test(m[1]))) return null;
  const typed = m[2] === `${q > 1 ? q : ''}−` || m[2] === '−'.repeat(q);
  if ((m[2] && !typed) || (drawn.charge && drawn.charge !== -q)) return null;
  // (with no charge a nitrate shares its electron; a sulfate has a bond left over, which is said. PO4 has too many bonds however it is read)
  if (!typed && !drawn.charge) return q === 3 ? null : { ...drawn, label: spelled };
  // (a perchlorate's − beside it, so it goes on the oxygen the metal holds)
  // (and a hydrogen phosphate's on the oxygens that hold no hydrogen)
  if (m[1] === 'HPO4' || m[1] === 'H2PO4') return { ...drawn, label: `${q === 2 ? spelled : 'OP(OH)2O'}${'−'.repeat(q)}`, charge: 0 };
  return m[1] === 'ClO4' ? { ...drawn, label: spelled, charge: -1 } : { ...drawn, label: `${spelled}${q > 1 ? q : ''}−`, charge: 0 };
}

/** An atom as its label is read: an ion on a metal in its one spelling (ionOnMetal, oxyanionOnMetal), and a charge its label says too said once (oneCharge). */
export const labelOnMetal = (doc: Doc, drawn: Atom): Atom => ionOnMetal(doc, drawn) ?? oxyanionOnMetal(doc, drawn) ?? oneCharge(drawn);

/** Whether a label is such an anion (carboxylateBeside) whose one bond is a single one to a metal, which it shares. One between a carbon and a metal, or on a double bond, is read as any other label there. */
export function carboxylateOnMetal(doc: Doc, a: Atom): boolean {
  // (a counter-ion or a hydrogen bond beside it is no bond of its own)
  const own = carboxylateBeside(a) ? (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((x) => !outsideValence(x) || x.display === 'dative') : [], b = own.length === 1 ? own[0] : undefined;
  return !!b && b.order === 1 && !outsideValence(b) && otherIsMetal(doc, b, a.id);
}

/** Whether the + beside a label is a later atom's than its first, the ammonium's of H2NCH2CH2NH3, so that the first still has its pair to give. */
function plusAway(a: Atom): boolean {
  const g = a.charge === 1 && !a.group ? atomLabelGraph(a, 0) : null;
  if (!g || g.atoms.some((x) => x.charge || x.dummy || isMetal(x.z))) return false;
  const used = g.atoms.map((_, k) => valenceOfBonds(g.bonds.filter((b) => b.a === k || b.b === k).map((b) => b.order)));
  return oniumSite(g.atoms, used, 0) > 0;
}

/**
 * Does the label on `a` give the metal at the other end of its ordinary line `b` a lone pair (PPh3 or
 * NH3 on Pt)? One rule for the molfile writer, CDXML files, the label's tooltip and Contract, so they
 * agree. Its other bonds count by bond order (the NH of C=NH on a metal is an imine's N giving its
 * pair). Not a label with a + charge of its own, NH3 with a + on Al−: its pair already makes the
 * bond, the charge-separated form of the adduct, an ordinary bond (outside review of PR #1232). Nor
 * an N2 or O2 label with a − charge and no group, a superoxo M–O–O⁻: the O–O chain the charge goes
 * on, joined by an ordinary bond, not dinitrogen or dioxygen giving a pair (outside review of PR #1318). In a
 * file (`files`), not a line drawn with a wedge, hash or wavy line either, which is written as drawn
 * (a coordination bond goes from its donor and has no stereo of its own), except a CO's: M–C≡O as an
 * ordinary bond is a file no reader takes. `look`: the bond as the file writes it (a chair drawn flat).
 * `kekule`: the orders the 1½ bonds are written with, by which a pyrrole's N typed N has none to give and a pyridine's has.
 */
export function labelGivesPair(doc: Doc, drawn: Atom, b: Bond, opts: { files?: boolean; look?: Bond; kekule?: ReadonlyMap<number, number> } = {}): boolean {
  // (OH− with a charge of −1 too has one charge, and O2− with it is superoxide: oneCharge)
  if (!drawn.label || outsideValence(b) || !otherIsMetal(doc, b, drawn.id)) return false;
  const ion = ionOnMetal(doc, drawn), a = ion ?? labelOnMetal(doc, drawn);
  if (!a.label || (a.charge > 0 && !plusAway(a)) || isMetalAtom(a)) return false;
  // (a peroxide or disulfide gives its pair along a wedge too, as CO does: with an ordinary bond it would be another ion)
  if (ion?.charge === 0) return true;
  if (a.charge < 0 && !a.group && diatomicOrder(a.label)) return false;
  // (nor one with its other atom bonded on, a diazenido M–N=N–R or an alkylperoxo M–O–O–R, nor a chain with a bond at each end, M–CH2CH2–R: labelBridge)
  const bridge = labelBridge(doc, a);
  if (bridge) return bridge.gives === b.id;
  if ((!a.group && noPairWithBond(a.label, b.order)) || carboxylateOnMetal(doc, a)) return false;
  if (opts.files && !isCarbonylLabel(a.label) && stereoSense(opts.look ?? b)) return false;
  const others = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!)
    .filter((o) => !outsideValence(o) && !otherIsMetal(doc, o, a.id)).reduce((s, o) => s + (opts.kekule?.get(o.id) ?? o.order), 0);
  return labelDonates(a.label, others, a.group ? atomLabelGraph(a, 0) : undefined);
}

/** Phosphorus, sulfur, arsenic, selenium and tellurium, which have a higher valence the engine would fill with hydrogens. */
const HIGHER_VALENCE: ReadonlySet<number> = new Set([15, 16, 33, 34, 52]);

/**
 * An atom's element, a labelled metal's by the metal its label starts with (LnTi, AlMe2) or, for a
 * label written with the metal last (Me2Al), by the metal it is bonded by, as isMetalAtom reads it.
 */
export const metalZ = (a: { z: number; label?: string | null; group?: string; charge?: number }): number => {
  if (!a.label) return a.z;
  if (nickelBeside(a) && !NICKNAMES[a.label!.trim()]) return 28;
  const bondedBy = () => { const head = atomLabelGraph(a, 1)?.atoms[0]; return head && !head.dummy && isMetal(head.z) ? head.z : null; };
  // (a contracted group's or an abbreviation's by the atom it is bonded by first, whatever its name)
  const named = !!a.group || !!NICKNAMES[a.label];
  return (named ? bondedBy() : null) ?? leadingMetal(a.label) ?? (named ? null : bondedBy()) ?? a.z;
};

/** The halogens past fluorine, whose second bond the engine reads as a pair given. */
const HALOGENS: ReadonlySet<number> = new Set([17, 35, 53]);

/**
 * The bonds a metal has: those drawn to it, and those in its label (the two methyls of AlMe2, the
 * hydrogens of AlH2). A contact or a partial bond (notCovalent) is no bond of its own, so drawing
 * one on an aluminum does not make an ate complex of it.
 */
export function bondsAt(doc: Doc, m: Atom): number {
  const drawn = (doc.adj.get(m.id) ?? []).filter((bid) => { const b = doc.bonds.get(bid); return !!b && !notCovalent(b); }).length;
  return drawn + labelBondsAt(m);
}

/** The bonds a metal's label holds at its first atom: the two methyls of AlMe2, the hydrogens of AlH2. */
export function labelBondsAt(m: Atom): number {
  const g = atomLabelGraph(m, 1);
  return g ? g.bonds.filter((x) => x.a === 0 || x.b === 0).length + (g.atoms[0]?.hCount ?? 0) : 0;
}

/**
 * How many lone pairs an aluminum, gallium, indium or thallium with four bonds or more still has to be given, one for
 * each bond past its three that neither its drawn charge (AlMe2−) nor a pair in `took` stands for. Null for any other
 * atom and for one with fewer bonds.
 */
export function pairsWanted(doc: Doc, m: Atom, took?: ReadonlyMap<number, number>): number | null {
  if (!GROUP_13.has(metalZ(m))) return null;
  const bonds = bondsAt(doc, m);
  return bonds < 4 ? null : Math.max(0, bonds - 3 + Math.min(0, m.charge) - (took?.get(m.id) ?? 0));
}

/**
 * Of the single lines `lines` from a label's first atom, or a drawn P, S, As, Se or Te, to metals, those along which it gives a lone pair because its
 * lowest valence is already full: the second of an SPh, OH or PPh2 bridging two metals (Crabtree, The Organometallic
 * Chemistry of the Transition Metals, 6th ed., section 2.1: a bridging halide, thiolate or phosphido is an X ligand to
 * one metal and an L ligand to the other). OMe, NMe2 and Cl are left as drawn: the engine gives the pair itself, as O and N
 * have no higher valence, except beside an aluminum or the like with four bonds, where `engine` counts them too. F and H are given
 * in a file as well, as no reader takes them with two bonds. A line drawn with a wedge keeps its bond (a dative one has no
 * stereo) while there is a plain one to give along. An aluminum or the like with a fourth bond is given its pair first
 * (pairsWanted); with fewer bonds, or once it has its pair, it keeps an ordinary bond. `took` counts the pairs each metal has been
 * given, to spread them. `own`: the line settled as the ordinary bond, with the carboxylates that bridge the same metals (ordinaryBridge).
 */
export function bridgingPairs(doc: Doc, a: Atom, lines: readonly Bond[], look: (b: Bond) => Bond = (b) => b, took?: ReadonlyMap<number, number>, engine = false, own?: Bond): Bond[] {
  // (an atom drawn without a label too, the S of a CH3–S line bridging two Pd, or a bare S on three)
  if ((!a.label && (!HIGHER_VALENCE.has(a.z) || a.radical || a.multi)) || a.charge || lines.length < 2 || lines.some((b) => b.order !== 1)) return [];
  // (a group with a bond at each end, SCH2CH2S or NHCH2: each metal has its own end)
  if (labelBridge(doc, a)) return [];
  const others = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b) && !lines.includes(b));
  // (one that already gives a metal a pair, or meets a metal at a later atom, is left to those rules)
  if (others.some((b) => otherIsMetal(doc, b, a.id))) return [];
  const drawn = others.reduce((s, b) => s + b.order, 0);
  const g: MiniGraph | null = a.label ? atomLabelGraph(a, drawn + 1) : { atoms: [{ z: a.z, charge: 0, aromatic: false, dummy: false }], bonds: [] }, head = g?.atoms[0];
  if (!g || !head || head.dummy || head.charge || head.aromatic) return [];
  const metal = (b: Bond) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!;
  const wanted = new Map(lines.map((b) => [b, pairsWanted(doc, metal(b), took)]));
  // (the ones the engine would fill with hydrogens; F and H, which it refuses; and beside such an aluminum, the rest)
  // (and the first O of a hydroxy acid's anion, OCH2CO2−, which the engine leaves with three bonds)
  const filled = HIGHER_VALENCE.has(head.z) || ((head.z === 7 || head.z === 8) && !!head.hCount) || (!a.group && acidAtFarEnd(a.label ?? ''));
  const beside = engine && (head.z === 7 || head.z === 8 || HALOGENS.has(head.z)) && lines.some((b) => wanted.get(b) !== null);
  if (!filled && head.z !== 9 && head.z !== 1 && !beside && !own) return [];
  // (N, O, Cl and Br, whose pair the engine gives itself to an aluminum with a − drawn, AlMe2−; an I it would fill with hydrogens)
  const engineGives = beside && !filled && head.z !== 53 && !own;
  const used = g.bonds.reduce((s, b) => s + (b.a === 0 || b.b === 0 ? b.order : 0), drawn + (head.hCount ?? 0));
  const room = (lowestValence(head.z) ?? 0) - used;
  // (a drawn Me2S or PMe3 bridging two gives a pair to each, as the engine has it)
  if (room < 1) return !a.label && room === 0 ? [...lines] : [];
  const ordinary = (b: Bond) => {
    const m = metal(b), want = wanted.get(b)!, wedged = stereoSense(look(b)) ? 4 : 0;
    if (want === null) return wedged + (GROUP_13.has(metalZ(m)) ? 1 : 0);
    return wedged + (want ? -1 : 2);
  };
  const given = (b: Bond) => took?.get(metal(b).id) ?? 0;
  // (then the lighter metal keeps the bond, whichever line was drawn first)
  return [...lines].sort((x, y) => Number(y === own) - Number(x === own) || ordinary(y) - ordinary(x) || given(y) - given(x) || metalZ(metal(x)) - metalZ(metal(y))).slice(room)
    .filter((b) => !engineGives || wanted.get(b) !== 0);
}

/** The most lines to one label looked at for the pairs it gives. */
const MOST_LINES = 64;

/**
 * Lines from a label's first atom to a metal that take none of the donor's valence: a drawn dative
 * bond, or a line along which the label gives its lone pair (labelGivesPair, as in a file, and bridgingPairs).
 */
export function headDonations(doc: Doc, a: Atom): Set<number> {
  const out = new Set<number>(), plain: Bond[] = [];
  // (a label a file gives very many bonds is no ligand, and each of its lines looks at all of them)
  if (!a.label || (doc.adj.get(a.id)?.length ?? 0) > MOST_LINES) return out;
  for (const id of doc.adj.get(a.id) ?? []) {
    const b = doc.bonds.get(id)!;
    const i = b.a1 === a.id ? b.beginAttach : b.endAttach;
    // (a character past the first is the first atom's too after its hydrogens or groups, the N of H2NCH2CH2NH3+ or Me2NCH2CH2NMe3+; any later one is another atom's)
    const at = i && (labelJoinAt(a.label, Math.max(0, doc.valenceSum(a.id) - (b.display === 'dative' ? 0 : b.order)), i, 0, true).k === 0) ? 0 : i;
    if (!at && otherIsMetal(doc, b, a.id) && (b.display === 'dative' || labelGivesPair(doc, a, b, { files: true }))) out.add(b.id);
    else if (!at && otherIsMetal(doc, b, a.id) && !outsideValence(b)) plain.push(b);
  }
  for (const b of bridgingPairs(doc, a, plain)) out.add(b.id);
  return out;
}

/** The valences a label can be read with when its charge is in its text (`text`, on a later atom: H2NCH2CH2NH3+): the first atom's line to a metal can be its lone pair then, which a charge beside the label rules out. */
export function signedTextValences(doc: Doc, a: Atom, text: string): number[] {
  const given = headDonations(doc, { ...a, label: text, charge: 0 }), drawn = doc.valenceSum(a.id);
  if (!given.size) return [drawn];
  return [drawn, valenceOfBonds((doc.adj.get(a.id) ?? []).filter((id) => !given.has(id)).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b)).map((b) => b.order))];
}

/** Is a label's atom a carbene's C, written with no hydrogens and its two bonds off the metal `own` (IMes, a CAAC)? */
const isCarbene = (a: MiniGraph['atoms'][number], own: number): boolean => a.z === 6 && !a.charge && own === 2 && a.hCount === 0;

/** The atom half of a dimer shares with the other: its first halide, else the oxygen or sulfur of an alkoxide or thiolate; -1 for none (a carboxylate's two oxygens may each hold a metal). */
function sharedAtom(half: MiniGraph, metal: number): number {
  const next = (i: number) => half.bonds.flatMap((b) => (b.a === i ? [{ to: b.b, order: b.order }] : b.b === i ? [{ to: b.a, order: b.order }] : []));
  const on = next(metal).filter((x) => x.order === 1 && !half.atoms[x.to].charge && !half.atoms[x.to].dummy).map((x) => x.to);
  const halide = on.find((i) => [17, 35, 53].includes(half.atoms[i].z)) ?? on.find((i) => half.atoms[i].z === 9);
  return halide ?? on.find((i) => [8, 16].includes(half.atoms[i].z) && next(i).every((x) => x.to === metal || !next(x.to).some((y) => y.order === 2 && [8, 16].includes(half.atoms[y.to].z)))) ?? -1;
}

/**
 * The one O2 of a cobalt(II) complex, read as a peroxide on both oxygens, made the cobalt(III) superoxide it is, Co–O–O•, held by one
 * oxygen: Co(salen)(O2) and Co(TPP)(O2) (R. D. Jones, D. A. Summerville and F. Basolo, Chem. Rev. 1979, 79, 139), as Electron Count has it
 * (sideOnOxygen in electrons.ts). `given`: the atoms giving a metal their pair, which leave its oxidation state alone;
 * `more`: the X of the bonds outside the label, and its charge. False when it is no such complex.
 */
function cobaltSuperoxide(g: MiniGraph, given: ReadonlySet<number>, more: number): boolean {
  const metals = g.atoms.flatMap((a, i) => (isMetal(a.z) && !a.dummy ? [i] : [])), m = metals[0];
  if (metals.length !== 1 || g.atoms[m].z !== 27) return false;
  const on = (i: number) => g.bonds.filter((b) => b.a === i || b.b === i), far = (b: { a: number; b: number }, i: number) => (b.a === i ? b.b : b.a);
  const held = on(m), onO = held.filter((b) => { const i = far(b, m), o = g.atoms[i]; return o.z === 8 && !o.charge && !o.hCount && on(i).length === 2 && on(i).every((x) => x.order === 1 && [8, 27].includes(g.atoms[far(x, i)].z)); });
  // (the two oxygens of one O2, not a peroxide held by one, the OOMe of CoCl(O2)(OOMe))
  const ends = onO.filter((b) => { const i = far(b, m); return on(i).some((x) => onO.some((y) => y !== b && far(y, m) === far(x, i))); });
  if (ends.length !== 2) return false;
  const x = held.reduce((t, b) => t + (ends.includes(b) || given.has(far(b, m)) || b.order > 3 ? 0 : b.order), g.atoms[m].charge + (g.atoms[m].hCount ?? 0) + more);
  if (x !== 2) return false;
  const far2 = far(ends[1], m);
  g.bonds.splice(g.bonds.indexOf(ends[1]), 1);
  g.atoms[far2] = { ...g.atoms[far2], hCount: 0, rad: 2 };
  return true;
}

/**
 * A formula's graph with each neutral ligand written in it (dppe, en, cod, PPh3) given to its
 * metal as a lone pair, not a shared bond, so the atom giving it has the H it has as a free
 * molecule; null when there is none. A ligand is told by its atoms off the metal making up the
 * molecule its name stands for, or by an atom whose bonds off the metal already leave it no H,
 * which the bond to the metal would give one by taking it to a higher valence (the P of PPh3,
 * P(OMe)3 or dppf, the S of SMe2).
 * `chelates: 'element'`: in a file, each other atom of the giving atom's element in a listed ligand
 * gets one (as files were written before PR #1146: every N of pyrazine, both P but not the N of a PNP).
 * `chelates: false`: in a file, a chelating ligand's other donor atoms get no coordination bond (as
 * files written before they did).
 * `ext`: the bond orders the label makes to the structure, all at its first atom (a C(O)Fe
 * acyl's carbon has one, so it is not carbon monoxide). `later`: those it makes at its later atoms, by
 * atom (one at the P of Ph3PPdCl leaves that P no lone pair to give). `charge`: the label's, set beside it.
 */
/** Elements whose atom at its lowest valence keeps a lone pair (groups 15 to 17). */
export const LONE_PAIR: ReadonlySet<number> = new Set([7, 8, 9, 15, 16, 17, 33, 34, 35, 51, 52, 53]);

export function givenPairs(g: MiniGraph, body: string, opts: { files?: boolean; ext?: number; later?: ReadonlyMap<number, number>; chelates?: boolean | 'element'; sideOn?: boolean; charge?: number } = {}): MiniGraph | null {
  // (most labels have no metal: nothing to give, and no Kekulé pass to pay for)
  if (!g.atoms.some((a) => isMetal(a.z) && !a.dummy)) return null;
  // (a dimer in brackets, [Rh(CO)2Cl]2: the ligands of each half on its own metal)
  const whole = NICKNAMES[body] ? body : chargedMetalFormula(body, opts.charge);
  const half = whole === '(RhCl(COD))2' || g.atoms.length % 2 ? null : halfOfDimer(body) ?? halfOfDimer(whole), n = g.atoms.length / 2;
  if (half && g.bonds.every((b) => b.a < n === b.b < n)) {
    const [a, b] = [0, n].map((from) => { const own = { atoms: g.atoms.slice(from, from + n), bonds: g.bonds.filter((x) => x.a < n === !from).map((x) => ({ ...x, a: x.a - from, b: x.b - from })) }; return givenPairs(own, half, opts) ?? own; });
    const metal = g.atoms.findIndex((x) => isMetal(x.z) && !x.dummy), shared = opts.files && !g.bonds.some((x) => x.a < n !== x.b < n) ? sharedAtom(a, metal) : -1;
    // (in a file, the halide, alkoxide or thiolate each half shares has a coordination bond to the other metal too, as (RhCl(COD))2 below)
    const bridges = shared < 0 ? [] : [{ a: shared, b: metal + n, order: 9 as const }, { a: shared + n, b: metal, order: 9 as const }];
    return { atoms: [...a.atoms, ...b.atoms], bonds: [...a.bonds, ...b.bonds.map((x) => ({ ...x, a: x.a + n, b: x.b + n })), ...bridges] };
  }
  body = whole;
  const names = ligandTokens(body).filter((t) => t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) && NICKNAMES[t.text]).map((t) => t.text);
  const free = new Set([...new Set(names)].map((n) => groupFormula(parseSmiles(NICKNAMES[n]), 0)));
  const starts = tokenStarts(g, body);
  const bonds = kekulize(g);
  // (each atom's own bonds, in their order: looked for through all of them at each atom, a label of many big ligands took seconds)
  const onAtom: (typeof bonds)[] = g.atoms.map(() => []);
  for (const b of bonds) { onAtom[b.a].push(b); if (b.b !== b.a) onAtom[b.b].push(b); }
  const metal = (i: number) => isMetal(g.atoms[i].z);
  const other = (b: { a: number; b: number }, i: number) => (b.a === i ? b.b : b.a);
  // (the label's own bonds to the structure, on its first atom and its later ones: off the metal)
  const outward = (i: number) => (i === 0 ? Math.max(0, opts.ext ?? 0) : 0) + (opts.later?.get(i) ?? 0);
  const d: MiniGraph = { atoms: g.atoms.map((a) => ({ ...a })), bonds: g.bonds.map((b) => ({ ...b })) };
  let changed = false;
  const given = new Set<number>();
  // (a contracted group's own SMILES, given with no text, says its hydrogens: the carbon of [Pd]C=O, a formyl, and of [Pd]C=NC has one. So does that of a
  // custom abbreviation of one, typed alone or inside a longer label, whichever order its atoms are read in: ownH)
  const ownHydrogen = (i: number): boolean => (!body || !!g.atoms[i].ownH) && g.atoms[i].hCount === undefined && onAtom[i].reduce((t, b) => t + b.order, outward(i)) < 4;
  // carbon monoxide, Fe(CO)5: M←C⁻≡O⁺, as a lone CO label on a metal is to the engine (a file gets
  // the same, with a coordination bond, which any reader takes: M–C≡O with a neutral O is refused)
  const carbonyl = new Set<number>();
  g.atoms.forEach((a, i) => {
    if (a.z !== 6 || a.dummy || a.charge || a.hCount !== undefined || ownHydrogen(i)) return;
    const mine = onAtom[i];
    const off = mine.filter((b) => !metal(other(b, i)));
    if (outward(i) || off.length !== 1 || off[0].order !== 2 || off.length === mine.length) return;
    const o = other(off[0], i);
    if (g.atoms[o].z !== 8 || g.atoms[o].charge || onAtom[o].some((b) => b !== off[0])) return;
    carbonyl.add(i);
    d.atoms[i].hCount = 0;
    d.atoms[i].charge = -1;
    d.atoms[o].charge = 1;
    for (const b of d.bonds) if ((b.a === i && b.b === o) || (b.a === o && b.b === i)) b.order = 3;
    given.add(i);
    changed = true;
  });
  // an isocyanide ligand on a transition metal, Ni(CNtBu)4 or (CNiPr)4Ni: M←C⁻≡N⁺–R, as a carbonyl's carbon
  // gives its pair. (On a main-group metal, AlCl3(CNtBu), the adduct is written as an ate complex instead,
  // with the charge on the metal and none on the carbon: that is metalAdduct's, not a pair given here)
  const transition = (i: number) => { const n = groupNumber(g.atoms[i].z); return n !== null && n >= 3 && n <= 12; };
  g.atoms.forEach((a, i) => {
    if (a.z !== 6 || a.dummy || a.charge || a.hCount || carbonyl.has(i) || ownHydrogen(i)) return;
    if (!onAtom[i].some((b) => transition(other(b, i)))) return;
    const mine = onAtom[i];
    const off = mine.filter((b) => !metal(other(b, i)));
    if (outward(i) || off.length !== 1 || off[0].order !== 2 || off.length === mine.length) return;
    const k = other(off[0], i), near = g.atoms[k], onN = onAtom[k];
    // (its nitrogen with the group it carries and nothing else: not a cyanide, CN⁻, whose nitrogen carries none)
    if (near.z !== 7 || near.charge || near.hCount || onN.length !== 2) return;
    const far = onN.find((b) => b !== off[0])!;
    if (far.order !== 1 || metal(other(far, k)) || g.atoms[other(far, k)].z !== 6) return;
    carbonyl.add(i);
    d.atoms[i].hCount = 0;
    d.atoms[i].charge = -1;
    d.atoms[k].charge = 1;
    for (const b of d.bonds) if ((b.a === i && b.b === k) || (b.a === k && b.b === i)) b.order = 3;
    given.add(i);
    changed = true;
  });
  g.atoms.forEach((a, i) => {
    if (carbonyl.has(i) || a.dummy || metal(i)) return;
    const mine = onAtom[i];
    // (dihydrogen, W(H2)(CO)3(PCy3)2, gives the pair of its H–H bond)
    if (a.z === 1 && mine.length === 2 && mine.some((b) => metal(other(b, i))) && mine.some((b) => g.atoms[other(b, i)].z === 1)) { given.add(i); changed = true; }
    if (!hasImplicitH(a.z)) return;
    if (!mine.some((b) => metal(other(b, i)))) return;
    const own = mine.reduce((s, b) => s + (metal(other(b, i)) ? 0 : b.order), outward(i));
    const all = mine.reduce((s, b) => s + b.order, outward(i));
    // (NH3, H2O, PH3, H2S written with their hydrogens: whole molecules already, at the element's
    // lowest valence, so the bond to the metal is their lone pair; an NH2 amide's is not)
    if (a.hCount !== undefined) {
      // (only an atom with a lone pair to give: not the C of CH3Pt, CH4 or SiH4, nor B of BH3)
      // (and a carbene's C, IMes or a CAAC, whose pair it is)
      // (and an isocyanide's C, written C⁻≡N⁺, but on a main-group metal, whose files have it as a plain bond with the charge of an ate complex: labelAdductsAsAte)
      if ((a.hCount === 0 && (isCarbene(a, own) || (a.z === 6 && a.charge === -1 && own === 3 && !mine.some((b) => ADDUCT_METALS.includes(g.atoms[other(b, i)].z))))) || (a.hCount > 0 && LONE_PAIR.has(a.z) && own + a.hCount === lowestValence(a.z, a.charge))) { given.add(i); changed = true; }
      return;
    }
    // (or which the bond would take past the most it can have: the N of NMe3, whose fourth bond it would be)
    const past = LONE_PAIR.has(a.z) && own === lowestValence(a.z, a.charge) && all > (maxValence(a.z, a.charge) ?? Infinity);
    if (implicitHydrogens(a.z, own, a.charge) === 0 && (implicitHydrogens(a.z, all, a.charge) > 0 || past)) {
      d.atoms[i].hCount = 0;
      given.add(i);
      changed = true;
      return;
    }
    // (its atoms off the metal, as a molecule of their own, with this one's bonds to the metal left out)
    const part = ligandPart(i);
    const at = new Map(part.map((x, k) => [x, k]));
    const sub: MiniGraph = {
      atoms: part.map((x) => (x === i ? { ...g.atoms[x], hCount: implicitHydrogens(a.z, own, a.charge) } : { ...g.atoms[x] })),
      bonds: g.bonds.filter((b) => at.has(b.a) && at.has(b.b)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })),
    };
    if (!free.has(groupFormula(sub, 0))) return;
    // (an abbreviation that is not an L ligand but reads as the same molecule once it gets an H is bonded
    // to the metal by a bond of its own: the mesityl of RuCl(Mes)(mes) is not the mesitylene beside it)
    const here = starts?.get(i);
    if (here && here.kind === 'nick' && !L_LIGAND_NAMES.has(here.text)) return;
    d.atoms[i].hCount = sub.atoms[0].hCount;
    given.add(i);
    changed = true;
  });
  if (cobaltSuperoxide(d, given, (opts.ext ?? 0) + [...opts.later?.values() ?? []].reduce((t, n) => t + n, 0) + (opts.charge ?? 0))) changed = true;
  // the lone pair's bond to the metal is dative, which has no valence of its own: the engine gets
  // none (as for a drawn dative bond; kept, it would give the en's N four bonds and the COD's
  // carbon five, which the engine refuses), and a file a coordination bond from the atom giving it
  // (BIOVIA CTfile Formats, V3000 bond type 9), as a drawn dative bond is written
  const dative = (b: { a: number; b: number }) => (given.has(b.a) && metal(b.b)) || (given.has(b.b) && metal(b.a));
  if (opts.files) {
    d.bonds = d.bonds.map((b) => (dative(b) ? { a: given.has(b.a) ? b.a : b.b, b: given.has(b.a) ? b.b : b.a, order: 9 } : b));
    if (body === '(RhCl(COD))2' && !NICKNAMES[body]) {
      const rh = d.atoms.flatMap((a, i) => a.z === 45 ? [i] : []);
      const cl = d.atoms.flatMap((a, i) => a.z === 17 ? [i] : []);
      if (rh.length === 2 && cl.length === 2) {
        for (const i of cl) for (const m of rh) {
          if (!d.bonds.some((b) => (b.a === i && b.b === m) || (b.a === m && b.b === i))) d.bonds.push({ a: i, b: m, order: 9 });
        }
      }
    }
    // a chelating ligand (en, dppe, bpy, dme) gives its metal a lone pair from each end, where the
    // label joins it once: the file gets a coordination bond from its other donor atoms too (no
    // hydrogens change: a lone pair given takes none); review of PR #1083. Which atoms, as the
    // ligand's own drawing on a metal bonds it (ligand-bonding.ts: both P of dppe, the P and N of
    // PHOX, one N of pyrazine), so a text box, a label's file and Expand Label agree; for a listed
    // name with no drawing, as before, the other atoms of the giving atom's element (review of #1146)
    const byFormula = new Map(names.map((n) => [groupFormula(parseSmiles(NICKNAMES[n]), 0), n]));
    // (an alkene ligand with no drawing of its own, dba, is bonded side-on by its C=C, not by the
    // atom the label joins, its carbonyl O: the file gets no coordination bond from it, as a text box
    // draws it free beside the metal (species.ts); `sideOn: false`, as files were written before. A
    // cod or nbd keeps the bond from one carbon a file has always had: review of PR #1083)
    const isSideOn = (n: string) => ALKENE_LIGANDS.has(n);
    if (opts.sideOn !== false && names.some(isSideOn)) {
      const sideOn = new Set([...given].filter((i) => { const n = byFormula.get(groupFormula(ligandGraph(i), 0)); return !!n && isSideOn(n); }));
      if (sideOn.size) d.bonds = d.bonds.filter((b) => b.order !== 9 || !sideOn.has(b.a));
      for (const i of sideOn) given.delete(i);
    }
    // (nor has any alkene or arene on a main-group metal, the cod of AlCl3(cod), whatever its charge or bonds: one carbon has no bond of its own to it)
    if (opts.sideOn !== false) {
      const beside = [...given].filter((i) => g.atoms[i].z === 6 && !d.atoms[i].charge && !isCarbene(g.atoms[i], bonds.reduce((t, b) => t + ((b.a === i || b.b === i) && !metal(other(b, i)) ? b.order : 0), 0)) && onAtom[i].some((b) => ADDUCT_METALS.includes(g.atoms[other(b, i)].z)));
      if (beside.length) d.bonds = d.bonds.filter((b) => b.order !== 9 || !beside.includes(b.a));
      for (const i of beside) given.delete(i);
    }
    if (byFormula.size && opts.chelates !== false) {
      const sum = (j: number) => bonds.reduce((t, b) => t + (b.a === j || b.b === j ? (metal(other(b, j)) ? 0 : b.order) : 0), d.atoms[j].hCount ?? 0);
      for (const i of [...given]) {
        const m = bonds.map((b) => (b.a === i || b.b === i ? other(b, i) : -1)).find((n) => n >= 0 && metal(n));
        if (m === undefined) continue;
        const part = ligandPart(i);
        const at = new Map(part.map((x, k) => [x, k]));
        const name = byFormula.get(groupFormula(ligandGraph(i), 0));
        if (!name) continue;
        const how = ligandBonding(name);
        const free = (j: number) => !given.has(j) && !onAtom[j].some((b) => metal(other(b, j)));
        let more: number[];
        if (how && opts.chelates !== 'element') {
          const adj = part.map((): number[] => []);
          for (const b of bonds) if (at.has(b.a) && at.has(b.b)) { adj[at.get(b.a)!].push(at.get(b.b)!); adj[at.get(b.b)!].push(at.get(b.a)!); }
          const got = moreDonors(how, adj, at.get(i)!, (k) => g.atoms[part[k]].z, (k) => free(part[k]) && givesLonePair(g.atoms[part[k]].z, g.atoms[part[k]].charge, sum(part[k]), how.x));
          more = (got ?? []).map((k) => part[k]);
        } else {
          const z = new Map<number, number>();
          for (const a of parseSmiles(NICKNAMES[name]).atoms) if (LONE_PAIR.has(a.z)) z.set(a.z, (z.get(a.z) ?? 0) + 1);
          // (the other atoms of its element that keep a lone pair: the en's second N, the dme's second O)
          more = (z.get(g.atoms[i].z) ?? 0) > 1 ? part.filter((j) => j !== i && g.atoms[j].z === g.atoms[i].z && free(j)) : [];
        }
        for (const j of more) { d.bonds.push({ a: j, b: m, order: 9 }); given.add(j); }
      }
    }
  } else d.bonds = d.bonds.filter((b) => !dative(b));
  return changed ? d : null;

  /** A ligand off the metal, from atom `i`, as its own molecule (the lone pair given). */
  function ligandGraph(i: number): MiniGraph {
    const part = ligandPart(i);
    const at = new Map(part.map((x, k) => [x, k]));
    return { atoms: part.map((x) => ({ ...d.atoms[x] })), bonds: g.bonds.filter((b) => at.has(b.a) && at.has(b.b)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) };
  }

  /**
   * A ligand's atoms off the metal, from atom `i`; for a ligand whose name stands for molecules
   * written apart (dppf: [Fe+2] and its two Cp⁻ rings), all of them, so both of its P are found.
   */
  function ligandPart(i: number): number[] {
    const part = [i], seen = new Set(part);
    for (let k = 0; k < part.length; k++) {
      for (const b of onAtom[part[k]]) {
        const n = other(b, part[k]);
        if (!metal(n) && !seen.has(n)) { seen.add(n); part.push(n); }
      }
    }
    const whole = dottedLigand(i);
    if (whole) for (const x of whole) if (!part.includes(x)) part.push(x);
    return part;
  }

  /** The atoms of the written L ligand with molecules apart (dppf) that atom `i` is in, or null. */
  function dottedLigand(i: number): number[] | null {
    if (!starts) return null;
    const firsts = [...starts.keys()].sort((p, q) => p - q);
    let from = -1;
    for (const f of firsts) if (f <= i) from = f;
    if (from < 0) return null;
    const t = starts.get(from)!;
    const smiles = t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) ? NICKNAMES[t.text] : undefined;
    if (!smiles?.includes('.')) return null;
    const n = parseSmiles(smiles).atoms.length;
    if (from + n > g.atoms.length) return null;
    return Array.from({ length: n }, (_, k) => from + k);
  }
}


/**
 * A metal formula as drawn (Species.drawn): each neutral ligand's lone pairs given to its metal kept
 * as coordination bonds, from the atoms its drawing bonds to a metal (givenPairs with files, as a
 * label's file has them: one N of pyrazine, both P and the N of a PNP pincer). A π ligand's bond
 * (cod, nbd, dba: a bond from one atom would misstate it; only carbon monoxide's C is a lone-pair
 * donor) is left out, so it is drawn free beside the metal, as before. Undefined, so the formula is
 * drawn as its salt and free ligands, when nothing is left bonded or a ligand holds a metal of its
 * own written apart (dppf's iron, which would be left as a lone ion). `ext` and `later`: as
 * for givenPairs, a label's bond orders to the structure (Expand Label).
 */
export function drawnComplex(g: MiniGraph, body: string, ext = 0, later?: ReadonlyMap<number, number>, charge = 0): MiniGraph | undefined {
  const d = givenPairs(g, body, { files: true, ext, later, charge });
  if (!d) return undefined;
  const metal = (i: number) => isMetal(d.atoms[i].z) && !d.atoms[i].dummy;
  // each ligand's atoms: joined without passing a metal
  const part = d.atoms.map((_, i) => i);
  const find = (i: number): number => (part[i] === i ? i : (part[i] = find(part[i])));
  for (const b of d.bonds) if (b.order !== 9 && !metal(b.a) && !metal(b.b)) part[find(b.a)] = find(b.b);
  const names = new Map<string, string>();
  for (const t of ligandTokens(body)) if (t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) && NICKNAMES[t.text]) names.set(groupFormula(parseSmiles(NICKNAMES[t.text]), 0), t.text);
  const sideOn = new Set<number>();
  for (const b of d.bonds) {
    if (b.order !== 9 || sideOn.has(find(b.a))) continue;
    const atoms = d.atoms.map((_, i) => i).filter((i) => !metal(i) && find(i) === find(b.a));
    const at = new Map(atoms.map((x, k) => [x, k]));
    const name = names.get(groupFormula({ atoms: atoms.map((x) => d.atoms[x]), bonds: d.bonds.filter((e) => e.order !== 9 && at.has(e.a) && at.has(e.b)).map((e) => ({ ...e, a: at.get(e.a)!, b: at.get(e.b)! })) }, 0));
    if (name && (ALKENE_LIGANDS.has(name) || ligandBonding(name)?.pi)) sideOn.add(find(b.a));
  }
  // (and any other bond from a carbon that isn't carbon monoxide's or a carbene's, IMes)
  const carbene = (i: number) => isCarbene(d.atoms[i], d.bonds.filter((b) => b.order !== 9 && (b.a === i || b.b === i)).reduce((t, b) => t + b.order, 0));
  d.bonds = d.bonds.filter((b) => b.order !== 9 || (!sideOn.has(find(b.a)) && (LONE_PAIR.has(d.atoms[b.a].z) || (d.atoms[b.a].z === 6 && d.atoms[b.a].charge === -1) || carbene(b.a))));
  if (!d.bonds.some((b) => b.order === 9)) return undefined;
  const bonded = new Set(d.bonds.flatMap((b) => [b.a, b.b]));
  // (a metal a ligand's name holds written apart, dppf's Fe²⁺ between its two Cp⁻ rings, as the engine
  // has ferrocene, may stay unbonded: the ligand is bonded by both its P, givenPairs' chelate pass)
  // (counted through the parentheses as tokenStarts reads them, so Pd(dppf)2 holds two Fe)
  const counts: Map<number, number>[] = [new Map()];
  const add = (into: Map<number, number>, z: number, n: number) => into.set(z, (into.get(z) ?? 0) + n);
  for (const t of ligandTokens(body)) {
    if (t.kind === 'other' && t.text === '(') { counts.push(new Map()); continue; }
    if (t.kind === 'other' && t.text === ')' && counts.length > 1) {
      const inner = counts.pop()!;
      for (const [z, n] of inner) add(counts[counts.length - 1], z, n * (t.explicit ? t.count : 1));
      continue;
    }
    const smi = t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) ? NICKNAMES[t.text] : undefined;
    if (!smi?.includes('.')) continue;
    for (const a of parseSmiles(smi).atoms) if (isMetal(a.z)) add(counts[counts.length - 1], a.z, Math.max(1, t.count));
  }
  while (counts.length > 1) { const inner = counts.pop()!; for (const [z, n] of inner) add(counts[counts.length - 1], z, n); }
  const ownMetals = counts[0];
  // (nor is an alkali metal's cation beside the complex, the Na⁺ of NaCo(CO)4)
  const loose = d.atoms.map((_, i) => i).filter((i) => metal(i) && !bonded.has(i) && !(d.atoms[i].charge === 1 && groupNumber(d.atoms[i].z) === 1)).filter((i) => {
    const n = ownMetals.get(d.atoms[i].z) ?? 0;
    if (n > 0) { ownMetals.set(d.atoms[i].z, n - 1); return false; }
    return true;
  });
  if (loose.length && d.atoms.filter((_, i) => metal(i)).length > 1) return undefined;
  return d;
}

/**
 * A formula's tokens with the groups written out as formulas in it made one, as the label reader
 * makes them: the (NCMe) or (NCCH3) of PdCl2(NCMe)2 is acetonitrile, which gives its metal a pair.
 */
const ligandTokens = (body: string) => formulaGroups(tokenize(body));

/**
 * The written part (an element or an abbreviation) whose first atom each atom of a formula's graph is, when
 * the graph is the label read from left to right (every part's atoms one after another, a group
 * repeated as often as its count); null when the atoms don't add up to that.
 */
function tokenStarts(g: MiniGraph, body: string): Map<number, { text: string; kind: string }> | null {
  const stack: { text: string; kind: string; atoms: number }[][] = [[]];
  for (const t of ligandTokens(body)) {
    if (t.kind === 'other' && t.text === '(') { stack.push([]); continue; }
    if (t.kind === 'other' && t.text === ')') {
      const inner = stack.pop();
      if (!inner || !stack.length) return null;
      const times = t.explicit ? t.count : 1;
      for (let k = 0; k < times; k++) {
        if (stack[stack.length - 1].length + inner.length > g.atoms.length) return null;
        stack[stack.length - 1].push(...inner);
      }
      continue;
    }
    if (t.kind !== 'el' && t.kind !== 'nick') return null;
    const atoms = t.kind === 'el' ? (t.text === 'H' ? 0 : 1) : NICKNAMES[t.text] ? parseSmiles(NICKNAMES[t.text]).atoms.length : -1;
    if (atoms < 0) return null;
    for (let k = 0; k < Math.max(1, t.count); k++) {
      if (stack[stack.length - 1].length >= g.atoms.length) return null;
      stack[stack.length - 1].push({ text: t.text, kind: t.kind, atoms });
    }
  }
  const leaves = stack[0];
  if (stack.length !== 1 || leaves.reduce((n, x) => n + x.atoms, 0) !== g.atoms.length) return null;
  const out = new Map<number, { text: string; kind: string }>();
  let at = 0;
  for (const x of leaves) { if (x.atoms) out.set(at, { text: x.text, kind: x.kind }); at += x.atoms; }
  return out;
}
