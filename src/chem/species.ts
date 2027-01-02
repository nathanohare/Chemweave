// Text boxes read as chemistry. A text box whose whole text is a formula (CH2Cl2, Cs2CO3,
// NaBF4), an ion (BF4−, Na+, NBu4+) or a reagent, solvent or ligand abbreviation (DMAP, THF,
// PPh3) is that species: it counts in the formula, mass and SMILES of what is selected with it,
// and can be expanded into a structure. Ordinary text ("Step 2", "rt, 12 h", "1a") is left as
// text; text above and below reaction arrows (the conditions) stays text too. Each text box can
// be set to Chemical or Plain text by hand (Caption.chem), which wins over the reading here.
// A box set to Chemical also reads a group or atom written on its own (OH, CH3, NO2, CO2H, Cl)
// as the radical or atom it stands for, which a box left to read itself keeps as text.

import type { Finding } from '../warnings/control';
import { aquaIon, raisedCount, twoCompounds } from './loose-ligands';
import { chargeDigitAt, oneAtomsCharge, plainSigns, severalAtoms, signLast } from './typed-charge';
import { figureHeld, atomDrawn } from '../editor/frames';
import { isHidden } from '../live/visible';
import { atomCharge, MAX_CHARGE } from '../label-charge';
import type { Atom, Caption, Doc, StepRoles } from '../model';
import { plainText } from '../richtext';
import { hasSixPlaces, outerSphere } from './outer-sphere';
import { amineInIon, GROUP_LIKE, SYMBOLS, boxedLabel, bracketedSalt, elementNumber, groupNumber, hasImplicitH, holdsMetal, implicitHydrogens, isMetal, leadingMetal, maxValence, metalFormula, valenceOfBonds } from './elements';
import { chargeText } from './formula';
import { onContactsOnly } from './stereo';
import { takesTriiodide } from './electrons';
import { graphSmilesOf } from './group-smiles';
import { groupFormula } from './label-tip';
import { drawnComplex, givenPairs } from './given-pairs';
import { cationYlidene, openGroup, atomLabelGraph, isChelated, isDiol, chargeOnTheLine, chargedDiatomic, sideOnOxygen, countedInBrackets, digitsCountAtoms, isGenericLabel, isOwnName, isocyanideLabel, L_LIGAND_NAMES, MAX_LABEL_ATOMS, NICKNAMES, PRASEODYMIUM, kekulize, labelGraph, labelOverValent, oxoMetalate, parseSmiles, tokenize, twoAcidH, unreadIon, withoutRingPlace, withoutTypedCharge, writesOxidation, type MiniAtom, type MiniGraph, oxideIon } from './labels';
import { labelCharge, netCharge } from '../label-charge';
import { FIXED_CATIONS, SALT_CHARGES, metalSaltCharges, metalSaltParts } from './metal-charges';
import { HIGHEST_STATE, metalCompound } from './metal-oxides';
import { isOniumSalt, leadingOnium, unboxed } from './onium';
import { SPECIES_BY_NAME, type SpeciesEntry, type SpeciesKind } from './species-list';
import { arrowTexts } from './arrow-text';
import { isCondition, isStepResult, reagentPieces, type ReagentPiece } from './stoichiometry';
import { isShownStep, itemFinder, plainMeasure, ROLE_LIMITS, schemeItems, type Item } from './reaction';
import type { Measure } from '../editor/arrange';
import { REPEAT_COUNT_MAX, visibleRepeatGroups, withoutIons, type RepeatGroup } from './polymer';
import { arylPlaces, besideSpelled, wholeByText } from './label-respell';
import { trimEndChars } from '../text/space-runs';

export interface Species {
  /** The text read, without its charge ("BF4", "Cs2CO3", "DMAP"). */
  body: string;
  /** The charge written after it (0 when none is). */
  written: number;
  /** The charge it is counted with: the written one, or a counterion's own when none is written. */
  charge: number;
  /** Its atoms and bonds as counted (several molecules for a salt). */
  graph: MiniGraph;
  /** What it is, for the panel and tooltips ("tetrafluoroborate"). */
  name?: string;
  kind: SpeciesKind | 'formula' | 'ion' | 'radical' | 'atom';
  /** An ion written without its charge (or with the wrong one): the charge it should carry. */
  expected?: number;
  /** Why the ion read is worth a second look (an antiaromatic ring ion), shown as a warning after its name. */
  caution?: string;
  /** A note on its equivalents (SpeciesEntry.equivNote). */
  equivNote?: string;
  /**
   * A metal formula's atoms and bonds as drawn (Expand Text): each neutral ligand's lone pair given
   * to its metal kept as a coordination bond (order 9) from its donor atom, where `graph`, which
   * counts the formula and mass, leaves those bonds out.
   */
  drawn?: MiniGraph;
  /** Whether a sulfate or carbonate is on its metal by one oxygen, which the label's own atoms don't show (looseOxygen). */
  loose?: true;
}

const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };
const SUB: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

/** "+", "2−", "3+", "−2", "--": a charge written out, as a number (NaN when it isn't one). */
function chargeOf(text: string): number {
  const m = /^(\d*)([+-]+)(\d*)$/.exec(text);
  if (!m || (m[1] && m[3]) || (m[2].length > 1 && (m[1] || m[3])) || new Set(m[2]).size > 1) return NaN;
  const n = Number(m[1] || m[3] || m[2].length);
  return m[2][0] === '+' ? n : -n;
}

/** The text split into what is written and the charge after it. */
export function splitCharge(raw: string): { body: string; charge: number } | null {
  const written = raw.trim().replace(/[−–]/g, '-');
  const plain = (s: string) => s.replace(/[₀-₉]/g, (c) => SUB[c]);
  // H₃+, O₂−, Hg₂2+: digits set as subscripts count atoms, so only what follows them is the charge
  const counted = /[₀-₉](\d*[+-]+|\d[⁺⁻])$/.exec(written);
  if (counted) {
    const q = chargeOf(counted[1].replace(/[⁺⁻]/, (c) => SUP[c]));
    if (!Number.isNaN(q)) return { body: unbracket(plain(written.slice(0, -counted[1].length))), charge: q };
  }
  let t = plain(written);
  // superscript digits and signs at the end are the charge (SO₄²⁻), its sign typed on the line too (SO₄²−)
  if (/[⁰¹²³⁴⁵⁶⁷⁸⁹][+-]$/.test(t)) t = t.slice(0, -1) + (t.endsWith('+') ? '⁺' : '⁻');
  // (SO42⁻ and [Fe(CN)6]3⁻, only the sign raised: the digit is the charge's where it is with the sign on the line too. After one
  // element alone it counts its atoms, O2⁻ and Al13⁻)
  // (nor a digit set as a subscript before it, (PPh3)2Pd₂⁺)
  // (and set apart it is always the charge's, Fe(CN)6 3⁻)
  if (/\d[⁺⁻]$/.test(t) && !/[₀-₉][⁺⁻]$/.test(written) && (/\s\d.$/.test(t) || /[A-Z].*[A-Z]/.test(t))) {
    const level = t.slice(0, -1) + SUP[t[t.length - 1]];
    if (/\s\d.$/.test(t) || /\]\d[+-]$/.test(level) || (!SPECIES_BY_NAME.has(t.slice(0, -1)) && chargeDigitAt(level) !== undefined)) t = level;
  }
  // (a metal alone, Fe3⁺ or Pr3⁺: its charge, as in Fe3+; no ion of two or three metal atoms has one charge)
  const lone = /[₀-₉]/.test(written) ? null : oneAtomsCharge(t);
  if (lone) return { body: lone.el, charge: lone.charge };
  const before = trimEndChars(t, '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻');
  if (before !== t) {
    const q = chargeOf([...t.slice(before.length)].map((c) => SUP[c]).join(''));
    if (Number.isNaN(q)) return null;
    t = before.trim();
    return { body: unbracket(t), charge: q };
  }
  t = t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (c) => SUP[c]);
  // [BF4]−, [PPh4]+
  let m = /^\[([^\[\]]+)\]\s*(\d*[+-]+\d*)$/.exec(t);
  if (m) { const q = chargeOf(m[2]); return Number.isNaN(q) ? null : { body: m[1], charge: q }; }
  // SO4 2−, BF4 ^−, PF6(−)
  // (a bracket round the charge only with its closing one; brackets in the formula itself are its own: B(C6F5)4 −)
  // (a run of thousands of signs is read again from each, and is no species)
  m = t.length > 1000 ? null : /^(.*?\S)(\s+\^?|\^|\()(\d*[+-]+\d*)(\)?)$/.exec(t);
  if (m && (m[2] === '(') === (m[4] === ')')) { const q = chargeOf(m[3]); if (!Number.isNaN(q)) return { body: unbracket(m[1]), charge: q }; }
  // SO42−, Hg22+, Fe(CN)63−: typed on the line, the last digit the charge
  // (not in a species' own name, BArF24−)
  const at = SPECIES_BY_NAME.has(t.slice(0, -1)) ? undefined : chargeDigitAt(t);
  if (at !== undefined) return { body: unbracket(t.slice(0, at)), charge: chargeOf(t.slice(at)) };
  // Fe3+, Cu2+: one element with its charge (not Br3−, tribromide, whose digit counts atoms)
  // (O2− too, oxide as S2− is sulfide, though O2 is a species: superoxide has its 2 lowered; maintainer, 2026-12-23, #1753)
  m = /^([A-Z][a-z]?)(\d+)([+-])$/.exec(t);
  if (m && elementNumber(m[1]) !== undefined && (m[0] === 'O2-' || !SPECIES_BY_NAME.has(m[1] + m[2])) && !digitsCountAtoms(m[1], m[2] + m[3])) return { body: m[1], charge: (m[3] === '+' ? 1 : -1) * Number(m[2]) };
  // Ca+2, Fe+3: a metal alone with its sign first (Ac is acetyl)
  m = /^([A-Z][a-z]?)\+([1-7])$/.exec(t);
  if (m && m[1] !== 'Ac' && isMetal(elementNumber(m[1]) ?? 0)) return { body: m[1], charge: Number(m[2]) };
  // BF4−, NBu4+, N+ (a sign only; digits before it count atoms)
  const body = trimEndChars(t, '+-');
  if (body && body !== t) { const q = chargeOf(t.slice(body.length)); return Number.isNaN(q) ? null : { body: unbracket(body), charge: q }; }
  return { body: unbracket(t), charge: 0 };
}

const unbracket = (s: string) => (/^\[[^\[\]]+\]$/.test(s) ? s.slice(1, -1) : s);

export { netCharge };

/** Entries for an ion or a reagent, with their graphs parsed once. */
const graphs = new Map<string, MiniGraph>();
function entryGraph(e: SpeciesEntry): MiniGraph {
  let g = graphs.get(e.smiles);
  if (!g) { g = parseSmiles(e.smiles); graphs.set(e.smiles, g); }
  return g;
}

/** Graphs side by side as one (the molecules of a salt). */
function joined(parts: MiniGraph[]): MiniGraph {
  const out: MiniGraph = { atoms: [], bonds: [] };
  for (const p of parts) {
    const off = out.atoms.length;
    out.atoms.push(...p.atoms.map((a) => ({ ...a })));
    out.bonds.push(...p.bonds.map((b) => ({ ...b, a: b.a + off, b: b.b + off })));
  }
  return out;
}

/** The one curated entry this text names, with that charge written. */
function lookUp(body: string, written: number): SpeciesEntry | null {
  const list = SPECIES_BY_NAME.get(body);
  if (!list) return null;
  // with a charge written, the reading that has it (TFA− is trifluoroacetate, TFA the acid), or
  // one with a charge of the same sign (SO4− is sulfate, which should be 2−); never one of the
  // other sign (NO2+ is nitronium, not nitrite), which is left to the formula reader
  if (written) return list.find((e) => netCharge(entryGraph(e)) === written) ?? list.find((e) => netCharge(entryGraph(e)) * written > 0) ?? null;
  return list.find((e) => !e.needsSign) ?? null;
}

/** A curated entry read as a species. */
function fromEntry(e: SpeciesEntry, body: string, written: number): Species {
  const g = entryGraph(e);
  const natural = netCharge(g);
  const sp: Species = { body, written, charge: natural, graph: g, name: e.name, kind: e.kind };
  if (natural && written !== natural) sp.expected = natural;
  if (e.caution) sp.caution = e.caution;
  if (e.equivNote) sp.equivNote = e.equivNote;
  return sp;
}

const HALIDES = new Set(['F', 'Cl', 'Br', 'I']);
const CATION_ENTRIES = ['TBA', 'Ph2I', '(C6H5)2I', '(Ph)2I', 'Mes2I', '(Mes)2I', 'NH4', 'NBu4', 'Bu4N', 'NEt4', 'Et4N', 'NMe4', 'Me4N', 'PPh4', 'Ph4P', 'HNEt3', 'Et3NH', 'pyH', 'PyH', 'BMIM', 'EMIM', 'PPN', 'HPtBu3', 'tBu3PH', 'PtBu3H', 'P(tBu)3H', 'HP(tBu)3', 'DBUH', 'HDBU', 'DMAPH', 'HDMAP'];

/** The most of one ion a salt written as one formula is read with. */
export const MAX_SALT_COUNT = 24;

/** A salt written as one formula: a cation (with a count) and an anion from the list (NaBF4, K2CO3, Ca(OTf)2, NBu4PF6). */
function readSalt(body: string): Species | null {
  // (its ions in brackets, (HPtBu3)Cl, [HNEt3]Cl or [NBu4][PF6])
  const apart = /^(?:\(([A-Za-z0-9]+)\)|\[([A-Za-z0-9]+)\])(?:([A-Z][A-Za-z0-9]*)|\(([A-Za-z][A-Za-z0-9]*)\)|\[([A-Za-z][A-Za-z0-9]*)\])$/.exec(body), first = apart?.[1] ?? apart?.[2];
  if (apart && first && CATION_ENTRIES.includes(first)) {
    const salt = readSalt(first + (apart[3] ?? apart[4] ?? apart[5]));
    return salt && { ...salt, body };
  }
  const cations = [...Object.keys(FIXED_CATIONS), ...CATION_ENTRIES].sort((a, b) => b.length - a.length);
  // (an ion of several atoms with its count is in brackets: (NH4)2SO4)
  const counted = /^\(([A-Za-z0-9]+)\)(?=\d)/.exec(body);
  if (counted && !CATION_ENTRIES.includes(counted[1])) return null;
  for (const c of counted ? [counted[1]] : cations) {
    if (!counted && !body.startsWith(c)) continue;
    let rest = body.slice(counted ? counted[0].length : c.length);
    let n = 1;
    const cm = /^(\d+)/.exec(rest);
    if (cm) { n = Number(cm[1]); rest = rest.slice(cm[1].length); }
    let m = 1;
    const bm = /^\(([^()]+)\)(\d+)$/.exec(rest);
    if (bm) { rest = bm[1]; m = Number(bm[2]); }
    // a halide's count needs no brackets (MgCl2, ZnCl2, CaBr2)
    const hm = !bm && /^(F|Cl|Br|I)(\d+)$/.exec(rest);
    if (hm) { rest = hm[1]; m = Number(hm[2]); }
    if (!rest) continue;
    // (a salt has a few of each ion: Na4294967296(Cl)4294967296 is not one, and would not fit in memory)
    // (and at least one of each: Na0Cl0 is nothing)
    if (n > MAX_SALT_COUNT || m > MAX_SALT_COUNT || n < 1 || m < 1) continue;
    const halide = HALIDES.has(rest) ? { names: [rest], smiles: `[${rest}-]`, name: `${rest === 'F' ? 'fluor' : rest === 'Cl' ? 'chlor' : rest === 'Br' ? 'brom' : 'iod'}ide`, kind: 'anion' as const } : null;
    // (a name read two ways is the anion here: NaTFA is sodium trifluoroacetate, not TFA the acid)
    const plain = lookUp(rest, 0);
    const anion = halide ?? (plain?.kind === 'anion' ? plain : null) ?? lookUp(rest, -1);
    const cat = FIXED_CATIONS[c] ? null : lookUp(c, 1);
    if (!anion || anion.kind !== 'anion' || (!FIXED_CATIONS[c] && !cat)) continue;
    const ga = entryGraph(anion);
    const qa = netCharge(ga);
    const gc: MiniGraph = cat ? entryGraph(cat) : { atoms: [{ z: elementNumber(c)!, charge: FIXED_CATIONS[c], aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
    const qc = netCharge(gc);
    if (n * qc + m * qa !== 0) continue;
    if (n * gc.atoms.length + m * ga.atoms.length > MAX_LABEL_ATOMS) return null;
    const parts = [...Array(n).fill(gc), ...Array(m).fill(ga)];
    return { body, written: 0, charge: 0, graph: joined(parts), name: cat ? `${cat.name} ${anion.name}` : `${elementName(c)} ${anion.name}`, kind: 'reagent' };
  }
  // (any other ammonium or phosphonium with four groups or hydrogens written out: MePPh3Br, HPCy3BF4)
  const onium = isOniumSalt(body) ? leadingOnium(body) : null;
  if (!onium) return null;
  const rest = unboxed(onium.rest);
  const anion = HALIDES.has(rest) ? parseSmiles(`[${rest}-]`) : [lookUp(rest, 0), lookUp(rest, -1)].filter((e) => e?.kind === 'anion').map((e) => entryGraph(e!))[0];
  return anion && netCharge(anion) === -1 ? { body, written: 0, charge: 0, graph: joined([parseSmiles(onium.smiles), anion]), kind: 'reagent' } : null;
}

/**
 * A sulfate, sulfite, carbonate or phosphate of a metal that has more than one cation (NiCO3, FePO4, Fe2(SO4)3,
 * Al2(CO3)3), as its ions: the metal's charge is the one that balances the anions, where it is one of the
 * metal's usual ones (SALT_CHARGES). Without brackets it is the oxyanion, never carbonyls, Ni(CO)3 (IUPAC Red Book 2005, IR-4.2.3 and
 * IR-9.2.3.2, puts those in parentheses). Null for any other formula, and for one sulfate on one metal (PdSO4),
 * which is read with the sulfate on the metal.
 */
function readOxyanionSalt(body: string): Species | null {
  const m = /^([A-Z][a-z]?)([23]?)(?:(CO3|SO[34]|PO4)|\((CO3|SO[34]|PO4)\)([2-4]))$/.exec(body);
  const states = m && Object.prototype.hasOwnProperty.call(SALT_CHARGES, m[1]) ? SALT_CHARGES[m[1]] : null;
  if (!m || !states || (m[3] === 'SO4' && !m[2])) return null;
  const metals = Number(m[2] || 1), anions = Number(m[5] || 1), anion = lookUp(m[3] ?? m[4], -1);
  const ga = anion?.kind === 'anion' ? entryGraph(anion) : null;
  const charge = ga ? (-netCharge(ga) * anions) / metals : 0;
  if (!ga || !states.includes(charge)) return null;
  const metal: MiniGraph = { atoms: [{ z: elementNumber(m[1])!, charge, aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
  return { body, written: 0, charge: 0, graph: joined([...Array<MiniGraph>(metals).fill(metal), ...Array<MiniGraph>(anions).fill(ga)]), kind: 'formula' };
}

/** Several of a metal's ions with several of an anion in brackets, Al2(SO4)3 or Co3(PO4)2, or Fe2(C2O4)3 with its 2− `written` (metalSaltCharges). */
function readMetalSalt(body: string, written = 0): Species | null {
  const parts = metalSaltParts(body), z = parts ? elementNumber(parts.metal) : undefined;
  const anion = parts ? lookUp(parts.anion, -1) : null;
  if (!parts || z === undefined || anion?.kind !== 'anion') return null;
  const ga = entryGraph(anion), salt = metalSaltCharges(body, -netCharge(ga), written);
  if (!salt?.usual) return null;
  const metals = salt.charges.map((charge): MiniGraph => ({ atoms: [{ z, charge, aromatic: false, dummy: false, hCount: 0 }], bonds: [] }));
  return { body, written, charge: written, graph: joined([...metals, ...Array(salt.anions).fill(ga)]), kind: 'reagent' };
}

/** An ion after a complex in square brackets, or after a cation in them: BF4, (PF6)2, Cl3, [BArF24]; with how many and its charge. */
function counterAnion(text: string): { graph: MiniGraph; count: number; charge: number } | null {
  const m = /^(?:\(([A-Za-z\d]+)\)([2-4]?)|\[([A-Za-z\d]+)\]([2-4]?)|(F|Cl|Br|I)([2-4]?)|([A-Za-z\d]+))$/.exec(text);
  if (!m) return null;
  const name = m[1] ?? m[3] ?? m[5] ?? m[7], count = Number(m[2] || m[4] || m[6] || 1);
  const entry = HALIDES.has(name) ? null : lookUp(name, -1);
  const graph = HALIDES.has(name) ? parseSmiles(`[${name}-]`) : entry?.kind === 'anion' ? entryGraph(entry) : null;
  return graph && { graph, count, charge: netCharge(graph) };
}

/**
 * A complex in square brackets with the ions beside it, [Cu(MeCN)4]BF4, [Co(NH3)6]Cl3 or K2[PtCl4]: the complex has the charge
 * that balances them (IUPAC Red Book 2005, IR-9.2.3: the brackets enclose the ion). Also an organic cation and its anion each in
 * brackets, [NBu4][PF6]. Null for any other formula.
 */
function readComplexSalt(body: string): Species | null {
  // (a phosphonium with brackets of its own first, [P(tBu)3H][BF4], [PH(tBu)3][BF4] or [HP(i-Pr)3]Cl, as [PtBu3H][BF4]; not a phosphine on a metal, [Pd(P(tBu)3H)2])
  const own3 = /^([[(])(?:(HP|PH)\(([A-Za-z]{1,6}|[nit]-(?:Pr|Bu))\)3|P\(([A-Za-z]{1,6}|[nit]-(?:Pr|Bu))\)3H)(?=[\])][2-4]?[A-Z[(])/.exec(body);
  const flat = own3 && `${own3[1]}${own3[2] ? 'H' : ''}P${(own3[3] ?? own3[4]).replace('-', '')}3${own3[2] ? '' : 'H'}${body.slice(own3[0].length)}`, salt3 = flat && (readComplexSalt(flat) ?? readSalt(flat));
  if (salt3) return { ...salt3, body };
  // (a cation in square brackets of its own, [NBu4][PF6] or [NBu4]2[PtCl4], as in round ones)
  const own = /^\[([^[\]]+)\]([2-4]?)(?=\[)/.exec(body), as = body;
  // (and with its count before an anion with no brackets, [DBUH]2SO4)
  const counted = own ? null : /^\[([^[\]]+)\]([2-4])(?=[A-Z(])/.exec(body);
  if (counted && CATION_ENTRIES.includes(counted[1])) {
    const salt = readSalt(`(${counted[1]})${counted[2]}${body.slice(counted[0].length)}`);
    if (salt) return { ...salt, body: as };
  }
  if (own && CATION_ENTRIES.includes(own[1])) body = `(${own[1]})${own[2]}${body.slice(own[0].length)}`;
  const m = /^([A-Za-z\d()]*)\[([^[\]]+)\]([2-4]?)([A-Za-z\d()[\]]*)$/.exec(body);
  if (!m || !m[1] === !m[4]) return null;
  // (no metal's: [NH4]Cl, Na[BH4], K[PF6])
  if (!m[3] && (m[4] ? CATION_ENTRIES.includes(m[2]) : lookUp(m[2], -1)?.kind === 'anion')) {
    const salt = readSalt(m[1].replace(/^\(([^()]+)\)/, '$1') + m[2] + m[4]);
    // (K2[MnO4], manganate beside the permanganate its name is found as: read on)
    if (salt || (!/^[A-Z][a-z]?\d?O\d$/.test(m[2]) && !leadingMetal(m[2]))) return salt && { ...salt, body: as };
  }
  const n = Number(m[3] || 1);
  let beside: MiniGraph[] = [], q = 0;
  if (m[4]) {
    // (I3 with no brackets is a triiodide on what isn't an ammine or the like, [Cu(bpy)2]I3: as Electron Count has it)
    const anion = counterAnion(m[4] === 'I3' && takesTriiodide(body) ? '(I3)' : m[4]);
    if (!anion) return null;
    beside = Array<MiniGraph>(anion.count).fill(anion.graph);
    q = -anion.count * anion.charge;
  } else {
    const c = /^(?:\(([A-Za-z\d]+)\)([2-4]?)|(Li|Na|K|Rb|Cs|Ag|Mg|Ca|Ba)([2-4]?)|([A-Za-z\d]+))$/.exec(m[1]), name = c?.[1] ?? c?.[3] ?? c?.[5] ?? '';
    const listed = CATION_ENTRIES.includes(name) ? lookUp(name, 1) : null, plus = FIXED_CATIONS[name] as number | undefined;
    if (!c || (!listed && !plus)) return null;
    const cation: MiniGraph = listed ? entryGraph(listed) : { atoms: [{ z: elementNumber(name)!, charge: plus!, aromatic: false, dummy: false, hCount: 0 }], bonds: [] };
    beside = Array<MiniGraph>(Number(c[2] || c[4] || 1)).fill(cation);
    q = -beside.length * netCharge(cation);
  }
  if (!q || q % n || Math.abs(q / n) > MAX_CHARGE) return null;
  const oxo = oxoMetalate(m[2], q / n), complex: { graph: MiniGraph; drawn?: MiniGraph; charge: number } | null = oxo ? { graph: oxo, charge: q / n } : readFormula(m[2], q / n, true);
  if (!complex || complex.charge !== q / n) return null;
  if (n * complex.graph.atoms.length + beside.length * beside[0].atoms.length > MAX_LABEL_ATOMS) return null;
  const all = (g: MiniGraph) => joined(m[4] ? [...Array<MiniGraph>(n).fill(g), ...beside] : [...beside, ...Array<MiniGraph>(n).fill(g)]);
  return { body: as, written: 0, charge: 0, graph: all(complex.graph), kind: 'reagent', ...(complex.drawn ? { drawn: all(complex.drawn) } : {}) };
}

/** An ammine, aqua or polypyridyl complex typed with no brackets and more halides than places, Co(NH3)6Cl3: its cation and the halides beside it (outerSphere). */
function readSpheres(body: string): Species | null {
  const s = outerSphere(body);
  if (!s || s === 'ambiguous') return null;
  const complex = readFormula(s.inner, s.charge, true), beside = s.ions.map((ion) => counterAnion(HALIDES.has(ion) ? ion : `(${ion})`)?.graph);
  if (complex?.charge !== s.charge || !beside.every((g) => !!g)) return null;
  const all = (g: MiniGraph) => joined([g, ...beside]);
  return { body, written: 0, charge: 0, graph: all(complex.graph), kind: 'reagent', ...(complex.drawn ? { drawn: all(complex.drawn) } : {}) };
}

const ELEMENT_NAMES: Record<string, string> = {
  He: 'helium', Ne: 'neon', Ar: 'argon', Kr: 'krypton', Xe: 'xenon', H: 'hydrogen', B: 'boron', C: 'carbon', N: 'nitrogen', O: 'oxygen', F: 'fluorine', Si: 'silicon', P: 'phosphorus', S: 'sulfur', Cl: 'chlorine', Br: 'bromine', I: 'iodine',
  Li: 'lithium', Na: 'sodium', K: 'potassium', Rb: 'rubidium', Cs: 'cesium', Ag: 'silver', Tl: 'thallium', Be: 'beryllium', Mg: 'magnesium', Ca: 'calcium', Sr: 'strontium', Ba: 'barium', Zn: 'zinc' };
const elementName = (s: string) => ELEMENT_NAMES[s] ?? s;
const NOBLE_GASES = new Set(['He', 'Ne', 'Ar', 'Kr', 'Xe']);

// Words written like formulas that are not ones: mechanisms, transition states, assay and cell names, an alkylmagnesium with no halide, and every
// name with Box in it, in brackets or not (tBu(Box), (iPr)2Box, Pybox), which is a ligand's and no boron compound's.
const NOT_FORMULAS = /^(?:S[NE][12]'?|E[12]|TS\d*|IC\d+|EC\d+|LD\d+|ED\d+|CC\d+|PS[12]|OD\d+|SI\d*|NMR|HPLC|HRMS|ESI|MS|IR|UV|CD|NOE|COSY|HSQC|HMBC|NOESY|DFT|TLC|GC|LC|LCMS|EE|ER|DR|RT|(?:[nist]-?)?(?:Me|Et|Pr|Bu|Ph|Bn|Cy)Mg)$|box(?![a-z])/i;

/** Whether a carbon with no hydrogens has two single bonds off any metal, one of them or both to nitrogen: an N-heterocyclic carbene's or a CAAC's. */
function isCarbeneAt(g: MiniGraph, on: readonly { a: number; b: number; order: number }[], i: number): boolean {
  const others = on.map((b) => ({ z: g.atoms[b.a === i ? b.b : b.a].z, order: b.order })).filter((o) => !isMetal(o.z));
  return others.length === 2 && others.every((o) => o.order === 1) && others.some((o) => o.z === 7);
}

/** An atom with its hydrogens written that still has a bond free (the N of NHBoc on its own). */
function openValence(g: MiniGraph): boolean {
  const bonds = kekulize(g);
  return g.atoms.some((a, i) => {
    if (a.dummy || a.hCount === undefined || !hasImplicitH(a.z)) return false;
    const on = bonds.filter((b) => b.a === i || b.b === i);
    // (a carbene's carbon, IMes or a CAAC, keeps its pair or gives it to a metal)
    if (a.z === 6 && !a.charge && a.hCount === 0 && isCarbeneAt(g, on, i)) return false;
    const free = implicitHydrogens(a.z, on.reduce((s, b) => s + b.order, 0), a.charge) - a.hCount;
    // (nor a metal's, HSnOH is tin(II), but for one bonded to another, H2SnSnH2, and one with hydrides alone and an odd number free, SnH3)
    if (isMetal(a.z) && (on.length ? !on.some((b) => isMetal(g.atoms[b.a === i ? b.b : b.a].z)) : !a.hCount || free % 2 === 0)) return false;
    return free > 0;
  });
}

/** How many H a Hill formula has. */
const hydrogens = (f: string) => { const m = /H(?![a-z])(\d*)/.exec(f); return m ? Number(m[1] || 1) : 0; };

/**
 * H in a written formula, counting each abbreviation's own (so MeOH has 4, OMe 3). `freeL`: a
 * neutral ligand (PPh3, dppe, en) keeps every H it has as a free molecule, as its bond to a metal
 * is a lone pair given, not a shared electron. A ligand that gives a metal two hydrogens (cat, salen, a
 * porphyrin) has both taken off.
 */
function writtenH(body: string, freeL = false): number | null {
  const toks = tokenize(body);
  // (wherever the metal is written, ClFe(salen) too)
  const onMetal = toks.some((t) => t.kind === 'el' && isMetal(elementNumber(t.text) ?? 0));
  const stack: number[] = [0];
  for (const t of toks) {
    if (t.kind === 'other' && t.text === '(') { stack.push(0); continue; }
    if (t.kind === 'other' && t.text === ')') {
      if (stack.length < 2) return null;
      const inner = stack.pop()!;
      stack[stack.length - 1] += inner * (t.explicit ? t.count : 1);
      continue;
    }
    if (t.kind === 'other' || t.kind === 'generic') return null;
    let h = 0;
    if (t.kind === 'el') h = t.text === 'H' ? 1 : 0;
    else {
      h = hydrogens(groupFormula(parseSmiles(NICKNAMES[t.text]), freeL && L_LIGAND_NAMES.has(t.text) ? 0 : 1)) - (onMetal && twoAcidH(t.text) ? 1 : 0);
    }
    stack[stack.length - 1] += h * Math.max(1, t.count);
  }
  return stack.length === 1 ? stack[0] : null;
}

/** How many diols by their abbreviations (pin, cat, BINOL) a formula with a boron, silicon, phosphorus or arsenic writes. */
function chelatedDiols(body: string): number {
  const stack = [0];
  let on = false;
  for (const t of tokenize(body)) {
    if (t.text === '(') stack.push(0);
    else if (t.text === ')' && stack.length > 1) { const inner = stack.pop()!; stack[stack.length - 1] += inner * (t.explicit ? t.count : 1); }
    else if (t.kind === 'el') on ||= isChelated(elementNumber(t.text) ?? 0);
    else if (isDiol(t.text)) stack[stack.length - 1] += Math.max(1, t.count);
  }
  return on ? stack[0] : 0;
}

/** The highest oxidation state a metal is known in (HIGHEST_STATE), one of group 1 or 2 its group's; no limit where that isn't listed. */
function knownState(z: number): number {
  const n = groupNumber(z);
  return HIGHEST_STATE[SYMBOLS[z]] ?? (n === 1 || n === 2 ? n : Infinity);
}

/**
 * A condensed formula read on its own (CH2Cl2, MeOH, Pd(OAc)2, NaH, HNEt3+): every part an
 * element or an abbreviation, nothing left open (OMe and NHBoc are groups, not molecules), at
 * least two parts or a count, and no atom with too many bonds. `complex`: the ion in a complex salt's square
 * brackets, whose charge is on its metal whatever it is and wherever the metal is written.
 */
function readFormula(body: string, written: number, complex = false): Species | null {
  const original = body;
  // (i-PrNC and n-BuNC as iPrNC and nBuNC)
  if (/^(?:i-Pr|[nt]-Bu)NC$/.test(body)) body = body.replace('-', '');
  // (a free ligand with its two acid hydrogens written, H2salen, and an isocyanide, tBuNC: whole molecules)
  if (!written && NICKNAMES[body] && L_LIGAND_NAMES.has(body) && (/^H2/.test(body) || isocyanideLabel(body))) return { body, written: 0, charge: 0, graph: parseSmiles(NICKNAMES[body]), kind: 'formula' };
  // (Pd(I) in (PPh3)2Pd(I)Cl is palladium(I), before its parts are put in another order)
  if (!NICKNAMES[body] && writesOxidation(body, 0)) return null;
  if (!NICKNAMES[body]) body = metalFormula(body);
  if (written && !NICKNAMES[body] && leadingMetal(body) !== null) body = countedInBrackets(body, 0, written);
  // (4-MeC6H4SO3H, its parts counted without the ring position written in it)
  const plain = withoutRingPlace(body);
  // (an alkyl group's small letter starts one too, iPrMgCl, t-BuNH2, nBu3SnH)
  if (NOT_FORMULAS.test(body) || !/^(?:[A-Z(\[]|(?:[nist]-?Bu|[ni]-?Pr)(?![a-z]))/.test(plain)) return null;
  // (a count of 0, or one written starting with 0, is no count: Na0Cl0 is not sodium chloride)
  if (/[A-Za-z)\]]0/.test(body)) return null;
  const toks = tokenize(plain);
  const parts = toks.filter((t) => t.kind !== 'other');
  if (!parts.length || toks.some((t) => t.kind === 'generic' || (t.kind === 'other' && !/^[()]$/.test(t.text)))) return null;
  // D and T read as isotopes would make words of formulas (PhD, TS): only the listed solvents have them
  if (parts.some((t) => t.kind === 'el' && (t.text === 'D' || t.text === 'T'))) return null;
  // one abbreviation or one element on its own is a group or an atom label, not a molecule
  if (parts.length === 1 && parts[0].count <= 1) return null;
  // a group's own abbreviation (CO2H, CF3, NO2) is part of a molecule, not one: read on its own
  // it would take hydrogens that aren't written, which the count of H below finds; one that is a
  // whole molecule (C2H4, OEt2, PBu3) is read
  const alone = parts.length === 1 && parts[0].kind === 'el';
  if (alone && written) {
    // (superoxide, O2 with its 2 a subscript: put together with its sign it would be oxide, O2−. The atoms
    // counted are the ion's, their charge the one written; one this can't draw, Cl2−, is not read)
    const ion = chargedDiatomic(original, 0, written);
    if (ion) return { body: original, written, charge: netCharge(ion), graph: ion, kind: 'formula' };
    if (!digitsCountAtoms(parts[0].text, `${parts[0].count}${written > 0 ? '+' : '-'}`)) return null;
  }
  // (more than one charge only on a metal with its ligands in brackets, Fe(CN)6 3−: on the metal, as a label's is; not on a
  // salt that has none, Ca(OTf)2)
  const ion = complex || Math.abs(written) > 1 ? written : 0;
  if (ion && !complex && (leadingMetal(body) === null || !body.includes('(') || Math.abs(ion) > MAX_CHARGE || readSalt(body) || readMetalSalt(body))) return null;
  const label = body + (ion ? '' : written > 0 ? '+' : written < 0 ? '-' : '');
  // (three or four oxides with ligands after them, [MoO3(Cl)2]2−: with its charge, which leaves the metal room for those)
  const oxides = ion ? oxideIon(label, ion) : null;
  // (the alkylidene of a cation, [CpFe(CO)2(CHOMe)]PF6, on its metal by a double bond)
  const read = ion > 0 ? cationYlidene(label) : label;
  let g = oxides ?? labelGraph(read, 0);
  if (g && ion) g = sideOnOxygen(g);
  if (!g || g.atoms.some((a) => a.dummy)) return null;
  // (a complex ion's metal has the bonds its charge gives it, Zn(OH)4 2−)
  // (not the iron of a dppf, which has its own charge; and one metal only: which of two has the charge isn't said)
  // (but the metal beside a tris(pyrazolyl)borate, TpMo(CO)3, has the + of its boron's −)
  const scorpionate = g.atoms.some((a) => a.z === 5 && a.charge === -1) && !netCharge(g);
  const metals = complex ? g.atoms.flatMap((a, i) => (isMetal(a.z) && (!a.charge || (scorpionate && a.charge === 1)) ? [i] : [])) : [0];
  if (metals.length !== 1) return null;
  const center = metals[0];
  const over = oxides ? [] : labelOverValent(read, 0).filter((o) => !ion || o.atom !== center);
  let dative: MiniGraph | null = null;
  let drawn: MiniGraph | undefined;
  if (over.length) {
    // a neutral ligand's lone pair given to a metal (the N of MeCN or py, the O of THF or DME, the S
    // or O of DMSO) is no bond that over-fills it: the atoms are over-valent only until the pairs
    // are given, as the metal's bonds to them are
    // (only for a ligand written in brackets after the metal salt, PdCl2(MeCN)2: PdMeCN may as well be
    // methylpalladium cyanide, so it is left unread)
    const given = bareDonor(body) ? null : givenPairs(g, body, { charge: ion });
    if (given && !stillOverValent(g, given, over)) { drawn = drawnComplex(g, body, 0, undefined, ion); g = given; dative = given; }
    else {
      // a nitro group inside a formula (CH3NO2, PhNO2) is N⁺(=O)O⁻
      g = chargedNitro(g);
      if (!g) return null;
    }
  } else if (openValence(g) || metalPair(g)) {
    // hydrogens written atom by atom leave the multiple bonds to be worked out (CH2CH2, HCCH)
    g = unsaturated(g);
    if (!g) return null;
  }
  // a neutral ligand on a metal (PdCl2(dppe), PtCl2(en)) gives it a lone pair: the bond takes
  // no H off the atom that gives it, which keeps the H it has as a free molecule
  if (!dative) {
    dative = givenPairs(g, body, { charge: ion });
    if (dative) { drawn = drawnComplex(g, body, 0, undefined, ion); g = dative; }
  }
  const h = writtenH(plain, !!dative), has = hydrogens(groupFormula(g, 0));
  // (a diol on a boron, silicon or phosphorus by both its O, HB(cat), MeB(pin) or PCl(cat), has no hydrogen on the second)
  if (h === null || (h !== has && h - chelatedDiols(plain) !== has)) return null;
  if (ion) {
    const charged = (m: MiniGraph) => ({ ...m, atoms: m.atoms.map((a, i) => (i !== center ? a : { ...a, charge: a.charge + ion })) });
    if (!isMetal(g.atoms[center].z) || netCharge(g)) return null;
    // (a state the metal isn't known in, the Al(IV) of Al(OH)6 2−, is a charge typed wrong: said, not read)
    if (ion + valenceOfBonds(g.bonds.filter((b) => b.order !== 9 && (b.a === center || b.b === center)).map((b) => b.order)) > knownState(g.atoms[center].z)) return null;
    g = charged(g);
    // (aluminum's six waters as coordination bonds are refused by the engine: beside it instead)
    drawn = drawn && g.atoms[center].z !== 13 ? charged(drawn) : undefined;
  }
  const loose = drawn && looseOxygen(drawn);
  if (loose) { drawn = loose(drawn!); g = loose(g); }
  return { body: original, written, charge: netCharge(g), graph: g, kind: 'formula', ...(drawn ? { drawn } : {}), ...(loose ? { loose: true } : {}) };
}

/**
 * A sulfate or carbonate that a metal with room for six has one place left for is bonded by one oxygen, not two: [Co(NH3)5(SO4)]Cl and [Co(NH3)5(CO3)]NO3,
 * beside [Co(NH3)4(CO3)]NO3, whose carbonate has both (Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, chs. 7 and 21). Gives what takes
 * the second off, its charge then its own, from the complex as drawn and from its parts; null where all have their place.
 */
function looseOxygen(drawn: MiniGraph): ((g: MiniGraph) => MiniGraph) | null {
  const metals = drawn.atoms.flatMap((a, i) => (isMetal(a.z) && !a.dummy ? [i] : [])), center = metals[0];
  if (metals.length !== 1 || !hasSixPlaces(drawn.atoms[center].z)) return null;
  const near = (i: number): number[] => drawn.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
  const bound = near(center);
  // (a ring or an alkene on its side takes fewer places than it has atoms there)
  if (bound.length !== 7 || bound.filter((i) => drawn.atoms[i].z === 6).length > 1) return null;
  const isO = (i: number): boolean => drawn.atoms[i].z === 8 && !drawn.atoms[i].charge;
  const second = bound.find((o, k) => isO(o) && near(o).some((x) => x !== center && [6, 16].includes(drawn.atoms[x].z) && near(x).every((y) => drawn.atoms[y].z === 8) && bound.slice(0, k).some((p) => isO(p) && near(p).includes(x))));
  if (second === undefined) return null;
  return (g) => ({
    atoms: g.atoms.map((a, i) => (i === second ? { ...a, charge: a.charge - 1 } : i === center ? { ...a, charge: a.charge + 1 } : a)),
    bonds: g.bonds.filter((b) => !((b.a === center && b.b === second) || (b.b === center && b.a === second))),
  });
}

/** Whether a neutral ligand's name is written in the formula outside any brackets (PdCl2MeCN, not PdCl2(MeCN)2, nor one in small letters after another ligand, Pd(OMe)2py; the Copy of a word is no cobalt). */
function bareDonor(body: string): boolean {
  let depth = 0, before = false;
  for (const t of tokenize(body)) {
    if (t.kind === 'other' && t.text === '(') depth++;
    else if (t.kind === 'other' && t.text === ')') { depth = Math.max(0, depth - 1); before = true; }
    else if (depth === 0 && t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) && !(before && /^[a-z]/.test(t.text))) return true;
    else if (depth === 0 && !(t.kind === 'el' && isMetal(elementNumber(t.text) ?? 0))) before = true;
  }
  return false;
}

/** Whether any of the over-valent atoms (as read from the label) still has too many bonds once the bonds to the metals given lone pairs are left out. */
function stillOverValent(g: MiniGraph, given: MiniGraph, over: readonly { atom: number; used: number; max: number }[]): boolean {
  const kept = new Set(given.bonds.map((b) => `${b.a}-${b.b}`));
  const gone = g.bonds.filter((b) => !kept.has(`${b.a}-${b.b}`));
  return over.some((o) => o.used - gone.reduce((n, b) => n + (b.a === o.atom || b.b === o.atom ? b.order : 0), 0) > o.max);
}

/** A copy of a graph to change (the label reader keeps the ones it makes). */
const copyGraph = (g: MiniGraph): MiniGraph => ({ atoms: g.atoms.map((a) => ({ ...a })), bonds: g.bonds.map((b) => ({ ...b })) });

/**
 * 1 for an aluminum or lead atom with its hydrogens written and a neighbor that is one bond short,
 * though the valence rule gives neither any hydrogens: it can pair with another (H2PbPbH2, diplumbene),
 * as tin and silicon do. 0 with two short: a lead(II) atom, whose pair stays its own (HPbPbH has a
 * single bond, as in ArPbPbAr: Pu, Twamley and Power, J. Am. Chem. Soc. 2000, 122, 3524).
 */
function metalFree(g: MiniGraph, i: number): number {
  const a = g.atoms[i];
  if (a.dummy || a.hCount === undefined || (a.z !== 13 && a.z !== 82)) return 0;
  const used = g.bonds.reduce((s, b) => s + (b.a === i || b.b === i ? b.order : 0), 0);
  return used && (maxValence(a.z, a.charge) ?? 0) - used - a.hCount === 1 ? 1 : 0;
}

/** Whether two bonded aluminum or lead atoms both have a bond free (metalFree). */
const metalPair = (g: MiniGraph): boolean => g.bonds.some((b) => b.order === 1 && metalFree(g, b.a) > 0 && metalFree(g, b.b) > 0);

/**
 * How many bonds each atom has free, counting the hydrogens written on it (0 for ones without). Two bonded tin
 * atoms each two short are tin(II), whose pairs stay their own, as lead's do (metalFree): HSnSnH has a single bond, as
 * ArSnSnAr is drawn with its lone pairs, not a triple one (P. P. Power, Chem. Rev. 1999, 99, 3463).
 */
function freeValence(g: MiniGraph): number[] {
  const bonds = kekulize(g);
  const free = g.atoms.map((a, i) => {
    if (a.dummy || a.hCount === undefined || !hasImplicitH(a.z)) return 0;
    const used = bonds.reduce((s, b) => s + (b.a === i || b.b === i ? b.order : 0), 0);
    return Math.max(0, implicitHydrogens(a.z, used, a.charge) - a.hCount);
  });
  const tin2 = (i: number) => g.atoms[i].z === 50 && free[i] === 2;
  const paired = new Set(g.bonds.filter((b) => b.order === 1 && tin2(b.a) && tin2(b.b)).flatMap((b) => [b.a, b.b]));
  return free.map((n, i) => (paired.has(i) ? 0 : n));
}

/**
 * The formula with its free bonds paired up as double and triple bonds between neighbors
 * (CH2CH2 is ethylene, HCCH acetylene, CH2CHCH3 propene), or null when one is left over.
 */
function unsaturated(g0: MiniGraph): MiniGraph | null {
  const g = copyGraph(g0);
  const free = freeValence(g);
  const metal = g.atoms.map((_, i) => metalFree(g, i));
  for (let pass = 0; pass < 3; pass++) {
    // (lead and aluminum last, with what the others leave: the C=C of H2PbCH=CH2 is the vinyl's)
    if (pass === 2) metal.forEach((n, i) => { free[i] += n; });
    for (const b of g.bonds) {
      if (b.order === 1.5 || b.order >= 3) continue;
      const n = Math.min(free[b.a], free[b.b], 3 - b.order);
      if (n <= 0) continue;
      b.order += n;
      free[b.a] -= n;
      free[b.b] -= n;
    }
  }
  // (lead or aluminum with one left over is left as written, PbH2: neither has a valence it must fill)
  return free.some((f, i) => f > metal[i]) ? null : g;
}

/** A neutral N with one O double-bonded and one O on its own (N(=O)O, too many bonds) as the nitro group N⁺(=O)O⁻. */
function chargedNitro(g0: MiniGraph): MiniGraph | null {
  const g = copyGraph(g0);
  let fixed = false;
  g.atoms.forEach((a, i) => {
    if (a.z !== 7 || a.charge) return;
    const mine = g.bonds.filter((b) => b.a === i || b.b === i);
    const o = (b: typeof mine[number]) => g.atoms[b.a === i ? b.b : b.a];
    const lone = (b: typeof mine[number]) => { const j = b.a === i ? b.b : b.a; return g.bonds.filter((x) => x.a === j || x.b === j).length === 1; };
    const dbl = mine.find((b) => b.order === 2 && o(b).z === 8 && lone(b));
    const sgl = mine.find((b) => b.order === 1 && o(b).z === 8 && !o(b).charge && lone(b) && !o(b).hCount);
    if (!dbl || !sgl || mine.reduce((s, b) => s + b.order, 0) !== 4) return;
    a.charge = 1;
    const j = sgl.a === i ? sgl.b : sgl.a;
    g.atoms[j].charge = -1;
    g.atoms[j].hCount = 0;
    fixed = true;
  });
  if (!fixed) return null;
  const bonds = kekulize(g);
  const over = g.atoms.some((a, i) => {
    if (a.dummy || !hasImplicitH(a.z)) return false;
    const used = bonds.reduce((s, b) => s + (b.a === i || b.b === i ? b.order : 0), 0);
    return implicitHydrogens(a.z, used, a.charge) < (a.hCount ?? 0) || (a.z === 7 && used > (a.charge > 0 ? 4 : 3));
  });
  return over ? null : g;
}

/** Radicals a group or atom written on its own is usually called, set to Chemical. */
const RADICAL_NAMES: Record<string, string> = {
  OH: 'hydroxyl radical', HO: 'hydroxyl radical', CH3: 'methyl radical', Me: 'methyl radical', NO2: 'nitrogen dioxide', NO: 'nitric oxide',
  CN: 'cyano radical', NC: 'cyano radical', CO2H: 'carboxyl radical', COOH: 'carboxyl radical', NH2: 'aminyl radical', H2N: 'aminyl radical',
  Ph: 'phenyl radical', CF3: 'trifluoromethyl radical', OMe: 'methoxyl radical', MeO: 'methoxyl radical', SH: 'sulfanyl radical', HS: 'sulfanyl radical',
  Et: 'ethyl radical', C2H5: 'ethyl radical', tBu: 'tert-butyl radical', 't-Bu': 'tert-butyl radical', Bn: 'benzyl radical', CHO: 'formyl radical',
  CH2: 'methylene (carbene)', OOH: 'hydroperoxyl radical', HOO: 'hydroperoxyl radical', SO3H: 'sulfo radical',
};

/**
 * A group written on its own, in a text box set to Chemical (OH, CH3, NO2, CO2H, Ph): the
 * radical it stands for, the bond it would make to a molecule left as an unpaired electron.
 */
function readFragment(body: string): Species | null {
  // (tBu and t-Bu start with their lower-case prefix)
  const plain = withoutRingPlace(body);
  if (NOT_FORMULAS.test(body) || !(/^[A-Z(\[]/.test(plain) || Object.prototype.hasOwnProperty.call(RADICAL_NAMES, body))) return null;
  // (a ligand that is a whole molecule by its name, H2salen or TADDOL, is no radical)
  if (NICKNAMES[body] && (L_LIGAND_NAMES.has(body) || twoAcidH(body))) return null;
  const toks = tokenize(plain);
  if (!toks.some((t) => t.kind !== 'other') || toks.some((t) => t.kind === 'generic' || (t.kind === 'other' && !/^[()]$/.test(t.text)))) return null;
  const g0 = labelGraph(body, 1);
  if (!g0 || !g0.atoms.length || g0.atoms.some((a) => a.dummy) || labelOverValent(body, 1).length) return null;
  const g = copyGraph(g0);
  const a = g.atoms[0];
  if (a.hCount === undefined) {
    if (!hasImplicitH(a.z)) return null;
    const used = kekulize(g).reduce((s, b) => s + (b.a === 0 || b.b === 0 ? b.order : 0), 0);
    a.hCount = implicitHydrogens(a.z, used + 1, a.charge);
  }
  const h = writtenH(plain);
  if (h === null || h !== hydrogens(groupFormula(g, 0))) return null;
  return { body, written: 0, charge: netCharge(g), graph: g, name: (Object.prototype.hasOwnProperty.call(RADICAL_NAMES, body) ? RADICAL_NAMES[body] : undefined) ?? `${body} radical`, kind: 'radical' };
}

/** What a text box can hold besides what reads by itself. */
export interface ReadOptions {
  /** The box is set to Chemical: a group or atom on its own (OH, CH3, NO2, Cl) is read as the radical or atom it stands for. */
  fragments?: boolean;
  /** The text came out of square brackets, which say that all of it is on the metal. */
  boxed?: boolean;
}

/**
 * The one atom that a label with its charge typed in it stands for (Cl⁻, NH4+, Ca²⁺ alone, or NH3+ and O− with `bonds` to the
 * rest), or null for any other label: more atoms, an abbreviation (Me−, and Ar⁺ or Ts⁻, which are no argon or tennessine), one
 * with a mass (D+), and what no one atom is (Cl2−, H2+).
 */
export function ionOfOne(label: string, bonds: number): MiniAtom | null {
  if (severalAtoms(label)) return null;
  const ion = bonds ? null : readSpecies(label, { fragments: true });
  // (an NH3+ alone is no ion there is, but its label says what it is as well)
  const at = [ion?.expected === undefined ? ion?.graph : null, labelGraph(label, bonds ? 1 : 0)].find((g) => g?.atoms.length === 1 && g.atoms[0].charge && !g.atoms[0].dummy)?.atoms[0];
  if (!at || at.iso) return null;
  const word = /^[A-Za-z]+/.exec(label.trim())?.[0] ?? '';
  // (Pr³⁺ and Ac³⁺ are the metals')
  if (NICKNAMES[word] && (Math.abs(at.charge) === 1 || at.z === 6)) return null;
  return Math.abs(at.charge) > 1 && [1, 9, 17, 35, 53].includes(at.z) ? null : at;
}

/** The states metals whose complex acids are written so are met in, carbonylmetalates aside (N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapters 25 to 28). */
const ACID_STATES: Record<string, readonly number[] | undefined> = { Au: [1, 3], Pt: [2, 4], Pd: [2, 4], Ir: [1, 3, 4], Rh: [1, 3], Fe: [2, 3], Cu: [1, 2], Ag: [1] };
/** Whether each metal of a complex anion is in one of those states: not the platinum(V) of H[PtCl6]. Any metal not listed, or with ligands that only give pairs, is. */
const knownStates = (g: MiniGraph): boolean => g.atoms.every((a, i) => {
  const states = isMetal(a.z) ? ACID_STATES[SYMBOLS[a.z]] : undefined, held = states ? valenceOfBonds(g.bonds.filter((b) => b.order !== 9 && (b.a === i || b.b === i)).map((b) => b.order)) : 0;
  return !states || !held || states.includes(held + a.charge);
});

/**
 * An acid written as its H and the complex anion in square brackets, H[AuCl4], H2[PtCl6] or H[BF4], or as the H of a hexafluoride, H2SiF6 or HSbF6:
 * the potassium salt of that anion with H⁺ for each K⁺, as HAuCl4 and HBF4 are listed. Null for any other text.
 */
function acidOfAnion(body: string): Species | null {
  const m = /^H([2-6]?)(?:(\[[^[\]]{2,60}\])|((?:Si|Ge|Sn|Ti|Zr|Hf|P|As|Sb|Nb|Ta)F6))$/.exec(body);
  // (a hexafluoride with its own number of H: H2SiF6, HSbF6)
  if (!m || NICKNAMES[body] || (m[3] && (/^(?:Si|Ge|Sn|Ti|Zr|Hf)/.test(m[3]) ? '2' : '') !== m[1])) return null;
  const salt = readSpecies(`K${m[1]}${m[2] ?? m[3]}`), n = Number(m[1] || 1);
  const lone = (g: MiniGraph) => g.atoms.flatMap((a, i) => (a.z === 19 && a.charge === 1 && !g.bonds.some((b) => b.a === i || b.b === i) ? [i] : []));
  const protons = (g: MiniGraph): MiniGraph => { const at = new Set(lone(g)); return { ...g, atoms: g.atoms.map((a, i) => (at.has(i) ? { ...a, z: 1, hCount: 0 } : a)) }; };
  // (the anion of a metal, boron or the like, not acetate or sulfate, whose hydrogen is on an oxygen)
  if (!salt || salt.expected || !knownStates(salt.graph) || !salt.graph.atoms.some((a) => a.charge < 0 && (isMetal(a.z) || a.z === 5 || a.z === 14 || a.z === 15 || a.z > 30)) || lone(salt.graph).length !== n || (salt.drawn && lone(salt.drawn).length !== n)) return null;
  return { body, written: 0, charge: 0, graph: protons(salt.graph), kind: 'reagent', ...(salt.drawn ? { drawn: protons(salt.drawn) } : {}) };
}

/** As ionOfOne, and one whose mass is typed raised before it or that is hydrogen's D or T, with its charge raised (¹⁸O²⁻, ²³Na⁺, D⁺), which no label reading takes. */
export function ionOfOneMass(label: string, bonds: number): MiniAtom | null {
  const heavy = bonds ? null : /^\s*([DT])([⁺⁻])\s*$/.exec(label);
  if (heavy) return { z: 1, charge: heavy[2] === '⁺' ? 1 : -1, aromatic: false, dummy: false, hCount: 0, iso: heavy[1] === 'D' ? 2 : 3 };
  const mass = /^\s*([¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2})(?=[A-Z])/.exec(label);
  if (!mass) return ionOfOne(label, bonds);
  const at = ionOfOne(label.slice(mass[0].length), bonds), iso = Number(mass[1].normalize('NFKC'));
  // (a nucleus has at least as many nucleons as protons, and four times as many at most in all but a few seen for an instant: ⁸He)
  if (!at || iso < at.z || iso > 4 * at.z) return null;
  // (the mass is of the element it is written before: ¹⁸H₃O⁺ says nothing of its oxygen)
  return elementNumber(/^[A-Z][a-z]?/.exec(label.slice(mass[0].length))![0]) === at.z ? { ...at, iso } : null;
}

/** A cation's typed alkylidene without its =, [CpFe(CO)2(=CHPh)]BF4, where reading gives it back (cationYlidene); any other keeps it, [PdCl(PPh3)2(=CHPh)]+. */
function plainYlidene(text: string): string {
  const typed = /^\[([^=[\]]{1,40}\()=(CH[A-Z][^=[\]]{0,40})\]/.exec(text);
  if (!typed) return text;
  const plain = typed[1] + typed[2];
  return cationYlidene(plain) === plain ? text : `[${plain}]${text.slice(typed[0].length)}`;
}

/**
 * What a text box's whole text is, as chemistry, or null when it is ordinary text. One line,
 * one species; BF4 without its charge is still tetrafluoroborate (with `expected` set).
 */
export function readSpecies(text: string, opts: ReadOptions = {}): Species | null {
  // (a trade name's ® or ™ says nothing about the compound: Oxone®)
  // (a ketone or a phosphine oxide with its double bond typed, Me2C=O or Ph3P=O: as Me2CO and Ph3PO)
  const own = plainYlidene(text.trim().replace(/[®™]$/, '')).replace(/^((?:H|D|Me|Et|Ph|[in]?Pr|[int]?Bu|Cy|Bn|Ar|\(C[HDF][3₃]\)|\(C6H5\))[2₂]C)=O$/, '$1O').replace(/^((?:Ph|Me|Et|Cy|nBu|n-Bu|Bu)[3₃]P)=O$/, '$1O');
  // (its charge typed first, ⁻NO3)
  const read = signLast(own) ?? own;
  // (only its sign raised after the bracket's digit or one set apart, [S2]2⁻ and Fe(CN)6 3⁻: the same as [S2]2− and Fe(CN)6 3−)
  const raw = /[\]\s][1-8][⁺⁻]$/.test(read) ? plainSigns(read) : read;
  // (a longer one only where its ions are told apart, as Electron Count tells them)
  if (!raw || /[\n\r\t]/.test(raw) || (raw.length > 40 && typeof (outerSphere(raw) ?? '') !== 'object')) return null;
  const split = splitCharge(raw);
  if (!split) return null;
  const { body, charge: written } = split;
  // (the amine of a complex ion that ends with it, K[PtCl3PhNH2] or [Pd(PPh3)2PhNH2]2+, by the ion's charge, as the label reader has it)
  const ionic = NICKNAMES[raw] ? null : amineInIon(raw);
  if (ionic) { const own = readSpecies(ionic, opts); return own && { ...own, body }; }
  if (!body || /\s/.test(body) || !/^[A-Za-z0-9()[\]·•.*'′,\-]+$/.test(body) || /^\d/.test(body.replace(/^\d,\d-|^\d-/, 'x'))) return null;
  // (read again from `body` itself, with its charge written as splitCharge reads it back: `body` is not always
  // part of `raw` (subscripts typed, brackets round it), so patching `raw` could leave it as it was and read on
  // and on. A reading that doesn't change the text is no reading)
  // (CuSO4.5H2O and [Cu(MeCN)4][B(C6F5)4], as CuSO4·5H2O and [Cu(MeCN)4]BArF20)
  const beside = written ? body : besideSpelled(body);
  // (a group with an open bond before the full stop, NMe2.HCl or tBu.HCl, would be a radical)
  const before = beside !== body && beside.includes('·') ? body.slice(0, beside.indexOf('·')) : '';
  if (before && openGroup(before) && !readSpecies(before)) return null;
  if (beside !== body) { const read = readSpecies(beside, opts); return read && { ...read, body }; }
  // (what comes out of square brackets, a geometry in them too, [cis-Co(NH3)4Cl3], is all on the metal: outerSphere)
  const boxedText = !!opts.boxed || raw.includes('['), how = boxedText ? { ...opts, boxed: true } : opts;
  const reread = (now: string, as = how): Species | null => {
    const text = now + (written ? chargeText(written) : '');
    return text === raw || text === body ? null : readSpecies(text, as);
  };
  // (praseodymium's, Pr(NO3)3·6H2O, as neodymium's are read)
  const praseodymium = NICKNAMES[body] || written ? null : PRASEODYMIUM.exec(body);
  if (praseodymium) {
    const own = reread(`Nd${praseodymium[1]}`), swapped = (g: MiniGraph): MiniGraph => ({ ...g, atoms: g.atoms.map((a) => (a.z === 60 ? { ...a, z: 59 } : a)) });
    if (own) return { ...own, body, ...(own.name ? { name: own.name.replace(/Nd/g, 'Pr') } : {}), graph: swapped(own.graph), ...(own.drawn ? { drawn: swapped(own.drawn) } : {}) };
  }
  // (an aryl group with its position after it, P(C6H4Me-4)3, and a porphyrin in brackets, H2(TPP), as the label reader has them)
  const placed = NICKNAMES[body] ? body : body === 'H2(TPP)' ? 'H2TPP' : arylPlaces(body, holdsMetal(body));
  if (placed !== body) { const own = reread(placed); if (own) return { ...own, body }; }
  // (a metal with one water, CrOH23+: Cr(OH2)³⁺, not two hydroxides)
  // (CuNH32⁺ and CuOH2²⁺, by their charge as it is raised; and not one that could be two ions, CuNH32+)
  const counted = NICKNAMES[body] ? raw : raisedCount(raw);
  if (counted !== raw) return readSpecies(counted, opts);
  if (written && !NICKNAMES[body] && twoCompounds(plainSigns(raw))) return null;
  const aqua = NICKNAMES[body] ? null : aquaIon(plainSigns(raw));
  if (aqua && aqua !== raw) return readSpecies(aqua, opts);
  // (a geometry written before a complex, cis-(PPh3)2Pt2+ or trans-PdCl2(PPh3)2: the complex it names)
  // (only before a complex, as readLabel reads it: cis-CH=CH names a double bond's sides)
  const geo = holdsMetal(body) ? /^(?:cis|trans|fac|mer)-(?=[A-Z[(])/.exec(body) : null;
  if (geo) {
    // (one whose text doesn't say which are bound, cis-Pt(NH3)4Cl2, has them all on the metal, as Check Structure warns)
    const own = outerSphere(body) === 'ambiguous' ? reread(body.slice(geo[0].length), { ...how, boxed: true }) : reread(body.slice(geo[0].length));
    return own ? { ...own, body } : null;
  }
  // (an ion in square brackets with its charge after them, [Fe(CN)6]3−: as readLabel reads it, without them)
  const box = /^\[([^[\]]{1,80})\]([2-8]?[+\-−])$/.exec(plainSigns(body));
  const boxed = box ? box[1] + box[2] : boxedLabel(body) ?? body;
  if (boxed !== body) {
    const own = reread(boxed);
    return own ? { ...own, body } : null;
  }
  // (Ac3+ is actinium's ion: the acetyl cation has one charge)
  // (a listed cation in brackets, (HPtBu3)+)
  const inside = written > 0 ? /^\(([A-Za-z0-9]+)\)$/.exec(body)?.[1] : undefined;
  const entry = GROUP_LIKE.has(body) && Math.abs(written) > 1 ? null : lookUp(inside && CATION_ENTRIES.includes(inside) ? inside : body, written), known = entry && fromEntry(entry, body, written);
  if (known && !known.expected) return known;
  // (an oxoacid's alkali salt with its metal written last, H2PO4Na or HPO3Na2: as with it first)
  const turned = written || body !== plainSubs(raw) ? null : metalLastSalt(body);
  if (turned) return turned;
  // (chromate, dichromate, manganate, uranyl: the metal's oxo ion with the charge written)
  const metal = oxoMetalate(body, written);
  if (metal) return { body, written, charge: written, graph: metal, kind: 'formula' };
  const complex = written && !known ? readMetalSalt(body, written) : null;
  if (complex) return complex;
  // (ReH92−, Bi53+: neither 92 hydrogens nor nine, as a label)
  if (written && !known && unreadIon(raw, 0, 0)) return null;
  // (PO4 2−: phosphate with another charge than its own)
  if (known || metal === null) return known;
  // Na+, Fe3+, Cl−: one element with its charge
  // (Ac+ and Ts+ are an acyl's and a sulfonyl's cation, not actinium's and tennessine's, whose own ions have a larger charge, Ac3+)
  const z = GROUP_LIKE.has(body) && Math.abs(written) === 1 && NICKNAMES[body] ? undefined : elementNumber(body);
  if (z !== undefined && body !== 'D' && body !== 'T') {
    if (!written) {
      if (!opts.fragments) return null;
      // set to Chemical, an element on its own is an atom of it (Cl, H)
      return { body, written: 0, charge: 0, graph: { atoms: [{ z, charge: 0, aromatic: false, dummy: false, hCount: 0 }], bonds: [] }, name: NOBLE_GASES.has(body) ? elementName(body) : `${elementName(body)} atom`, kind: 'atom' };
    }
    return { body, written, charge: written, graph: { atoms: [{ z, charge: written, aromatic: false, dummy: false, hCount: 0 }], bonds: [] }, kind: 'ion' };
  }
  // adducts: BF3·OEt2, CuBr·SMe2, Pd2(dba)3·CHCl3
  const pieces = body.split(/[·•]/);
  if (pieces.length > 1) {
    // (a hydrate's count is of the molecule after it: CuSO4·5H2O, bounded as a salt's ions are. Not a name's own number, 2,6-lutidine)
    const read = pieces.map((p, i) => {
      const n = i ? /^\d+(?=[A-Z([]|[nist]-?(?:Bu|Pr))/.exec(p)?.[0] : undefined, one = readSpecies(n ? p.slice(n.length) : p, how);
      if (!n || !one) return one;
      const times = Number(n);
      if (n[0] === '0' || times > MAX_SALT_COUNT || one.charge || times * one.graph.atoms.length > MAX_LABEL_ATOMS) return null;
      const copies = (g: MiniGraph) => joined(Array<MiniGraph>(times).fill(g));
      return { ...one, name: `${times} ${one.name ?? one.body}`, graph: copies(one.graph), ...(one.drawn ? { drawn: copies(one.drawn) } : {}) };
    });
    if (read.some((r) => !r || r.expected) || written) return null;
    const parts = read as Species[];
    // (no more atoms than any other label has)
    if (parts.reduce((t, p) => t + p.graph.atoms.length, 0) > MAX_LABEL_ATOMS) return null;
    // (a complex in it, PdCl2(MeCN)2·CH2Cl2, is drawn with its ligands bonded too)
    const drawn = parts.some((p) => p.drawn) ? { drawn: joined(parts.map((p) => p.drawn ?? p.graph)) } : {};
    return { body, written: 0, charge: parts.reduce((s, p) => s + p.charge, 0), graph: joined(parts.map((p) => p.graph)), kind: 'reagent', name: parts.map((p) => p.name ?? p.body).join(' · '), ...drawn };
  }
  if (!written) {
    // (KO2 is potassium superoxide and KO3 its ozonide, IUPAC Red Book 2005, table IX, not a K–O–O radical)
    const m = /^(Li|Na|K|Rb|Cs)(O2|O3)$/.exec(body), ion = m && chargedDiatomic(m[2], 0, -1);
    if (m && ion) {
      const z = elementNumber(m[1])!;
      return { body, written: 0, charge: 0, graph: joined([{ atoms: [{ z, charge: 1, aromatic: false, dummy: false, hCount: 0 }], bonds: [] }, ion]), name: `${elementName(m[1])} ${m[2] === 'O2' ? 'superoxide' : 'ozonide'}`, kind: 'reagent' };
    }
    const acid = acidOfAnion(body);
    if (acid) return acid;
    const spheres = boxedText ? null : readSpheres(body);
    if (spheres) return spheres;
    const salt = readSalt(body) ?? readOxyanionSalt(body);
    if (salt) return salt;
    // (with no brackets, CpRu(MeCN)3PF6: as [CpRu(MeCN)3]PF6)
    // (a perchlorate typed without brackets is put in them by metalFormula, where it would be on the metal: AuPPh3ClO4 is as Au(PPh3)ClO4)
    const salted = bracketedSalt(body) ?? (NICKNAMES[body] ? null : bracketedSalt(/ClO4$/.test(body) ? metalFormula(body).replace(/\(ClO4\)$/, 'ClO4') : metalFormula(body))), ofSalt = salted ? readComplexSalt(salted) : null;
    const metals = readMetalSalt(body) ?? (ofSalt ? { ...ofSalt, body } : readComplexSalt(body));
    if (metals) return metals;
    // (Mn2O7, Fe3O4, CrO2Cl2; not an abbreviation someone defined under that name)
    const oxide = NICKNAMES[body] ? undefined : metalCompound(body);
    if (oxide !== undefined) return oxide && { body, written: 0, charge: 0, graph: oxide, kind: 'formula' };
  }
  return readFormula(body, written) ?? (opts.fragments && !written ? readFragment(body) : null);
}

/**
 * A species' SMILES, molecules joined by dots, to draw it (Expand Text): a metal's ligands joined to
 * it by their lone pairs as dative bonds (Cl[Pd](Cl)(<-N#CC)<-N#CC for PdCl2(MeCN)2), not as free molecules.
 */
export function speciesSmiles(sp: Species): string {
  // (a complex with more rings than SMILES ring numbers reach, %99, is drawn as its parts instead)
  return sp.drawn && ringClosures(sp.drawn) <= 99 ? graphSmilesOf(sp.drawn) : graphSmilesOf(sp.graph);
}

/** How many ring-closure numbers a graph's SMILES needs, at most, in one molecule (each is written on its own): its rings. */
function ringClosures(g: MiniGraph): number {
  const part = g.atoms.map((_, i) => i);
  const find = (i: number): number => (part[i] === i ? i : (part[i] = find(part[i])));
  const closing: number[] = [];
  for (const b of g.bonds) { const p = find(b.a), q = find(b.b); if (p !== q) part[p] = q; else closing.push(b.a); }
  const rings = new Map<number, number>();
  for (const a of closing) rings.set(find(a), (rings.get(find(a)) ?? 0) + 1);
  return Math.max(0, ...rings.values());
}

/** "BF₄⁻ (tetrafluoroborate)": what the box is read as, for the panel. */
export function speciesSummary(sp: Species): string {
  const f = speciesFormula(sp);
  return sp.name ? `${sp.name}, ${f}` : f;
}

/** The species' formula, in Hill order with its charge (BF4−, C7H10N2). */
export function speciesFormula(sp: Species): string {
  return groupFormula(sp.graph, 0);
}

/** A charge as a number with its sign: +1, −2. */
export const signedCharge = (q: number): string => `${q > 0 ? '+' : '\u2212'}${Math.abs(q)}`;

/** The ion's charge as it would be written after it: "−", "2−", "+". */
export function chargeSign(q: number): string {
  return (Math.abs(q) > 1 ? String(Math.abs(q)) : '') + (q > 0 ? '+' : '−');
}

// ------------------------------------------------------------------ text boxes in a drawing

/** Why a text box is or isn't read as chemistry. */
export type CaptionReading =
  | { species: Species; forced: boolean }
  | { species: null; why: 'plain' | 'arrow' | 'unread' | 'tied'; forced: boolean };

/** Whether a text box is one that may hold a species: one line, not a placeholder, not tied to a structure. */
function mayHold(c: Caption): boolean {
  return !c.ph && !c.attach && !isHidden(c) && c.runs.length > 0 && !(c.paras && c.paras.length > 1);
}

interface Memo {
  version: string;
  /** Kept through structures moving in a step still being made: worked out again once it is done. */
  moved: boolean;
  /** What the arrows' text was worked out from, besides where the structures are. */
  atoms: number; bonds: number; style: Doc['style']; things: readonly object[];
  /** The role reach (Settings ▸ Schemes) the arrows' text was worked out with: which text an arrow owns depends on it. */
  limits: string;
  arrowText: Set<number>;
  read: Map<number, CaptionReading>;
}
const memo = new WeakMap<Doc, Memo>();

/** The captions, arrows and shapes (each replaced, never changed in place, when edited). */
const thingsOf = (doc: Doc): object[] => [...doc.captions.values(), ...doc.arrows.values(), ...doc.shapes.values()];

/**
 * Whether the drawing has changed only in where its structures are, during a step still being
 * made (a drag): what is text over an arrow is then worked out again when the step is done, not
 * on every move.
 */
function onlyMoved(doc: Doc, s: Memo): boolean {
  if (!doc.editing || doc.atoms.size !== s.atoms || doc.bonds.size !== s.bonds || doc.style !== s.style) return false;
  let i = 0;
  for (const map of [doc.captions, doc.arrows, doc.shapes] as Map<number, object>[]) for (const x of map.values()) if (s.things[i++] !== x) return false;
  return i === s.things.length;
}

/** The text above and below the reaction arrows (conditions, and the Results line: yield, ee), which stays text. */
function arrowCaptions(doc: Doc, m: Measure): Set<number> {
  const out = new Set<number>();
  if (!doc.arrows.size) return out;
  let items: Item[] | null = null;
  for (const r of doc.arrows.values()) {
    if (!isShownStep(doc, r)) continue;
    // one pass over the drawing for all the arrows
    const t = arrowTexts(doc, m, r, items ??= schemeItems(doc, m));
    for (const c of [...t.above, ...t.below, ...t.results]) out.add(c.id);
  }
  return out;
}

/**
 * An ion with how many there are of it written first, 2 Cl− beside an Fe2+: that many of the ion, their charges
 * together. From 2 to 9 of an ion with its charge written; a molecule's number (2 H2O) is a scheme's, and left as text.
 */
function countedIon(text: string): Species | null {
  const read = ionWithCount(text);
  if (!read) return null;
  const { n, ion } = read;
  return { ...ion, charge: n * ion.charge, graph: joined(Array(n).fill(ion.graph)), ...(ion.drawn ? { drawn: joined(Array(n).fill(ion.drawn)) } : {}) };
}

/** An ion with how many there are of it written first (countedIon): the number and one of the ion, or null. */
export function ionWithCount(text: string): { n: number; ion: Species } | null {
  // (on one line, with no tab: as readSpecies takes any other)
  const m = /^\s*([2-9])[^\S\n\r\t\v\f\u2028\u2029]*(?=[A-Z([])/.exec(text), ion = m && readSpecies(text.slice(m[0].length));
  // (2B−, 3C+: a compound's number as soon as a boron's or carbon's ion, unless a space sets it apart)
  if (!m || !ion || !ion.written || ion.expected !== undefined || (/^[A-Z]$/.test(ion.body) && !/\s$/.test(m[0]) && !/^[HFIK]$/.test(ion.body))) return null;
  return { n: Number(m[1]), ion };
}

/** How a text box in this drawing is read. */
export function captionReading(doc: Doc, c: Caption, m?: Measure): CaptionReading {
  let s = memo.get(doc);
  const limits = `${ROLE_LIMITS.reach} ${ROLE_LIMITS.lane}`;
  if (s && s.limits !== limits) s = undefined;
  if (s && s.version !== doc.stamp && onlyMoved(doc, s)) { s.version = doc.stamp; s.moved = true; }
  if (!s || s.version !== doc.stamp || (s.moved && !doc.editing)) {
    s = {
      version: doc.stamp, moved: false, atoms: doc.atoms.size, bonds: doc.bonds.size, style: doc.style, things: thingsOf(doc), limits,
      arrowText: arrowCaptions(doc, m ?? plainMeasure(doc)), read: new Map(),
    };
    memo.set(doc, s);
  }
  const known = s.read.get(c.id);
  if (known) return known;
  let r: CaptionReading;
  const forced = c.chem !== undefined;
  if (c.chem === false) r = { species: null, why: 'plain', forced };
  // (the text of a hidden figure, an energy diagram's or a Newman projection's, isn't drawn: not read either, figureHeld)
  // (nor one hidden in the Selection Pane, or with its ChemDraw object, set to Chemical or not)
  else if (isHidden(c) || figureHeld(doc).hidden.captions.has(c.id)) r = { species: null, why: 'tied', forced };
  else if (!forced && !mayHold(c)) r = { species: null, why: 'tied', forced };
  else if (!forced && s.arrowText.has(c.id)) r = { species: null, why: 'arrow', forced };
  else {
    const text = chemText(c.runs), sp = readSpecies(text, { fragments: c.chem === true }) ?? countedIon(text);
    r = sp ? { species: sp, forced } : { species: null, why: 'unread', forced };
  }
  s.read.set(c.id, r);
  return r;
}

/**
 * A text box's text as chemistry reads it: digits set as subscript written as subscript digits
 * and digits and signs set as superscript as superscript ones (SO₄²⁻), so a charge typed raised
 * isn't read as part of the formula (SO42-).
 */
export function chemText(runs: Caption['runs']): string {
  const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  return runs.map((r) => (r.sup ? r.text.replace(/[0-9]/g, (d) => SUPS[+d]).replace(/\+/g, '⁺').replace(/[-−–]/g, '⁻')
    : r.sub ? r.text.replace(/[0-9]/g, (d) => SUBS[+d]) : r.text)).join('');
}

/** The species a text box stands for in this drawing, or null when it is text. */
export function captionSpecies(doc: Doc, c: Caption, m?: Measure): Species | null {
  return captionReading(doc, c, m).species;
}

/** Every text box read as chemistry, by id. */
export function chemicalCaptions(doc: Doc, m?: Measure): Map<number, Species> {
  const out = new Map<number, Species>();
  for (const c of doc.captions.values()) {
    const sp = captionSpecies(doc, c, m);
    if (sp) out.set(c.id, sp);
  }
  return out;
}

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUP_CHARGE: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '−': '⁻' };

/** Text as written in a box, shown with real subscripts and its charge raised (C₇H₇⁻, SO₄²⁻). */
export function speciesText(body: string, charge = 0): string {
  const sub = body.replace(/([A-Za-z)\]])(\d+)/g, (_, a: string, d: string) => a + [...d].map((c) => SUB_DIGITS[Number(c)]).join(''));
  return sub + (charge ? [...chargeSign(charge)].map((c) => SUP_CHARGE[c] ?? c).join('') : '');
}

/**
 * A listed ion written with a charge of the other sign and nothing else to read it as (BF4+,
 * NH4−): the list's entry, for a warning. It is never read as that ion.
 */
export function wrongSignEntry(text: string): SpeciesEntry | null {
  const split = splitCharge(text.trim());
  if (!split || !split.charge) return null;
  const list = SPECIES_BY_NAME.get(unbracket(split.body));
  if (!list || list.some((e) => netCharge(entryGraph(e)) * split.charge > 0)) return null;
  return list.find((e) => netCharge(entryGraph(e)) * split.charge < 0) ?? null;
}

/**
 * The warning a text box gets: an ion without its charge or with one of the other sign, an
 * antiaromatic ring ion, or text set to Chemical that can't be read.
 */
export const captionChemWarning = (doc: Doc, c: Caption, m?: Measure): string | null => captionChemFinding(doc, c, m)?.text ?? null;

/** captionChemWarning's warning with its type. An ion with no charge written has one certain fix: its charge. */
export function captionChemFinding(doc: Doc, c: Caption, m?: Measure): Finding | null {
  const r = captionReading(doc, c, m);
  const sp = r.species;
  if (sp?.expected !== undefined) {
    const what = sp.name ? sp.name[0].toUpperCase() + sp.name.slice(1) : sp.body;
    const has = sp.written ? `is written ${chargeSign(sp.written)}` : 'has no charge written';
    const text = `Invalid valence: “${speciesText(sp.body)}” ${has}. ${what} carries a ${chargeSign(sp.expected)} charge: add it, or turn on Edit ▸ Settings ▸ Structure Drawing ▸ Add charges to counterions typed as text.`;
    return { type: 'structure.ion-charge', text, ...(sp.written ? {} : { fix: 'ion-charge' as const }) };
  }
  if (sp?.caution) return { type: 'structure.ion-charge', text: `“${speciesText(sp.body, sp.written)}” is read as the ${sp.name ?? 'ion'}${sp.caution}.` };
  if (!r.species && r.why === 'unread') {
    const e = wrongSignEntry(chemText(c.runs));
    if (e) {
      const q = netCharge(entryGraph(e));
      return { type: 'structure.ion-charge', text: `“${speciesText(splitCharge(chemText(c.runs).trim())!.body)}” is listed as ${q < 0 ? 'an anion' : 'a cation'} (${e.name}): check the charge.` };
    }
  }
  if (!r.species && r.forced && c.chem && r.why === 'unread') return { type: 'structure.text-unread', text: `“${plainText(c.runs).trim()}” is set to Chemical but can't be read as chemistry, so it's excluded from the formula and mass.` };
  return null;
}

/** The species' atoms placed around a point, for counting with the rest of a drawing. */
export interface PlacedSpecies {
  graph: MiniGraph; x: number; y: number;
  /** The text read, as written (no charge). */
  text?: string;
  /** Its atoms and bonds as Expand Label draws it (Species.drawn, else its graph), for a file: a metal formula's neutral ligands joined to it. */
  drawn?: MiniGraph;
}

/** One reagent's name (a piece of reagentPieces, not a whole text box) without its phase and what comes after: HCl (g), HCl (g) in dioxane, NH3 (l) at reflux. */
export function withoutPhase(name: string): string {
  return name.replace(/ ?\((?:g|l|s|aq)\)(?: (?:in|at) .*)?$/, '');
}

/** One thing a bracket after a reagent says of how it is used, not of what it is: a pressure, a balloon, an excess, how dry or fine it is. */
const USE = /^(?:\d+(?:\.\d+)? ?(?:atm|bar|mbar|psig?|[kM]Pa|Torr|mm ?Hg)\.?(?: balloon)?|balloon|bubbled|gas(?:eous)?|excess|xs\.?|dry|anhydrous|(?:oven|flame)[- ]dried|(?:finely |freshly )?(?:ground|powdered|distilled|sublimed|recrystallized)|powder|granules?|pellets?|beads|turnings|shavings|dust|foil|wire|solid|neat|slow addition|dropwise|cat\.?|catalytic|activated|degassed)$/i;
/**
 * One reagent of a step, its phase or a note in brackets after it left off: H2 of "H2 (1 atm)", K2CO3 of
 * "K2CO3 (powdered)". Only a note known to say nothing of the compound: "CuSO4 (pentahydrate)", "PdCl2 (dppf)" and
 * "Et3N (hydrochloride)" are other compounds, and "NaH (60%)" is not all NaH.
 */
export function readReagent(name: string): Species | null {
  const bare = withoutPhase(name), whole = readSpecies(bare);
  if (whole) return whole;
  const m = / ?\(([^()]{1,60})\)$/.exec(bare);
  return m && m[1].split(/[,;]/).every((x) => USE.test(x.trim())) ? readSpecies(withoutPhase(bare.slice(0, m.index))) : null;
}

/** Words after a reagent that name no other one: how much there is of it, what it is kept under, and how the step is run. */
export const NO_REAGENT = /^(?:air|open flask|sealed tube|Ar|argon|N2|nitrogen|neat|dry|anhydrous|stir(?:ring|red)?|[µμ]w|MW|ice bath|buffer(?:ed)?|pH ?[=~≈<>]? ?\d+(?:\.\d+)?(?: buffer)?|quant\.?(?: yield)?|cat\.?|excess|aq\.?|aqueous|sat\.?|saturated|conc\.?|dilute|\d+ (?:steps?|cycles?|times))$/i;

/**
 * The species a text box over or under a reaction arrow names when the step's reagents are read
 * (Copy Reaction as SMILES, Stoichiometry Table): such text stays text in the drawing's own formula
 * and mass, but Me2SO over the arrow is DMSO to the step. Text set to Plain, or that isn't a
 * compound (THF, −78 °C), is null.
 */
export function reagentSpecies(doc: Doc, c: Caption, m?: Measure): Species | null {
  const r = captionReading(doc, c, m);
  if (r.species || r.why !== 'arrow') return r.species;
  const text = chemText(c.runs).trim(), whole = readSpecies(text);
  // ("2 Cl−": as many of the ion)
  const counted = whole ?? countedIon(text);
  if (counted) return counted;
  // (a phase and what follows it are left off one reagent alone: "NH3 (l) at reflux, NaBH4" names two, and
  // an amount, "HCl (g) in dioxane (2 equiv)", is one the Stoichiometry Table reads with its reagent)
  // (a counted ion's conditions after it are left off, "2 Cl− (aq) at 25 °C, 2 h", but not another reagent)
  // (one with an amount or more in brackets, "PdCl2 (dppf)", or another counted ion, is a reagent too)
  const [piece, ...rest] = reagentPieces(text), next = rest[0], amount = (p: ReagentPiece) => p.equiv !== undefined || p.conc !== undefined;
  // (so is one that can't be read, "XPhos" or "2 M NaOH": only a condition or a yield is left off)
  // (nor is another counted ion a condition: 2 K+ is no temperature)
  const left = (p: ReagentPiece) => !amount(p) && !ionWithCount(withoutPhase(p.name)) && (isCondition(p.name) || isStepResult(p.name) || NO_REAGENT.test(p.name));
  const ion = (piece && amount(piece)) || !rest.every(left) ? null : countedIon(withoutPhase(text));
  if (ion) return ion;
  return !piece || next || piece.equiv !== undefined || piece.conc !== undefined ? null : readReagent(piece.name);
}

/**
 * These text boxes' species, each at the middle of its box (text boxes that aren't chemistry are
 * left out); with `reagents`, text over and under arrows is read too (reagentSpecies).
 */
export function placeSpecies(doc: Doc, caps: Iterable<Caption>, m: Measure = plainMeasure(doc), reagents = false): PlacedSpecies[] {
  const out: PlacedSpecies[] = [];
  for (const c of caps) {
    const sp = reagents ? reagentSpecies(doc, c, m) : captionSpecies(doc, c, m);
    if (!sp) continue;
    const b = m.captionBox(c);
    out.push({ graph: sp.graph, x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2, text: sp.body, drawn: sp.drawn ?? sp.graph });
  }
  return out;
}

/** Every text box in a drawing read as chemistry, placed (for a whole drawing's SMILES or molfile). */
export function allSpecies(doc: Doc, m: Measure = plainMeasure(doc)): PlacedSpecies[] {
  return placeSpecies(doc, doc.captions.values(), m);
}

/**
 * An atom's charge as the molfile writes it: its own, or the one its label writes (NMe3+); for a
 * contracted label, the charges its group holds (BF4− as [B-](F)(F)(F)F, as Contract Label keeps
 * them) with any charge of the atom's own on top; for an abbreviation whose structure has a charge
 * its text doesn't show (one of the person's own, Tp⁻), that structure's. With its drawing, a label bonded to the rest is no
 * ion of its own (DBUH).
 */
export function ionCharge(a: Atom, doc?: Doc): number {
  if (!a.label) return atomCharge(a);
  if (!a.group) {
    const alone = !a.isotope && !a.radical && (!doc || onContactsOnly(doc, a.id));
    // (a salt with both its charges typed, CH3CO2−Na+, whose last + is not the whole label's)
    const salt = alone && !a.charge && /[+⁺]$/.test(a.label.trim()) && /[-−⁻]/.test(a.label) && wholeByText(a.label.trim()) ? labelGraph(a.label.trim(), 0) : null;
    if (salt) return netCharge(salt);
    const g = atomCharge(a) ? null : labelGraph(a.label);
    // (DBUH and HDMAP with no + typed, the protonated bases)
    const read = alone && !atomCharge(a) && ABBREVIATED_CATIONS.has(a.label.trim()) ? readSpecies(a.label, { fragments: true }) : null;
    if (read && abbreviatedCation(a.label, read)) return netCharge(read.graph);
    const q = g ? netCharge(g) : atomCharge(a);
    // (a number typed too large to be a charge, O100−, is none, as labelCharge says)
    return Math.abs(q) > MAX_CHARGE ? 0 : q;
  }
  return (a.charge ?? 0) + (atomLabelGraph({ group: a.group })?.atoms.reduce((q, m) => q + (m.charge ?? 0), 0) ?? 0);
}

/** Whether any of these atoms is drawn (atomDrawn: not in a hidden figure or hidden ChemDraw object). */
const anyDrawn = (doc: Doc, atoms: Iterable<number>): boolean => { for (const id of atoms) if (atomDrawn(doc, id)) return true; return false; };

/** Whether a text box is drawn: not hidden itself, nor a hidden ChemDraw object's or hidden figure's. */
const captionDrawn = (doc: Doc, c: Caption): boolean => !c.hidden && !c.ole?.hidden && !figureHeld(doc).hidden.captions.has(c.id);

/**
 * Charged structures grouped (Format > Group) with this charged structure: drawn counterions,
 * such as a Br⁻ atom grouped with a pyridinium, counted with it as one salt (as groupedIons does
 * for ions typed as text), charged as drawn or with each unit of its repeat groups counted (chargedWithRepeats). A neutral structure is never merged, so a molecule grouped with its
 * label or with other compounds keeps its own numbers. An ion that isn't drawn (atomDrawn) isn't
 * counted with a structure that is, nor the other way round, so the salt is the same whichever ion is asked about.
 */
export function groupedIonFragments(doc: Doc, frag: Set<number>): Set<number>[] {
  const groups = new Set<number>();
  for (const id of frag) { const g = doc.atoms.get(id)?.grp; if (g !== undefined) groups.add(g); }
  if (!groups.size) return [];
  let repeats: RepeatGroup[] | undefined;
  const charged = (f: Iterable<number>) => chargedWithRepeats(doc, f, () => (repeats ??= withoutIons(visibleRepeatGroups(doc))));
  if (!charged(frag)) return [];
  const shown = anyDrawn(doc, frag);
  const seen = new Set(frag);
  const out: Set<number>[] = [];
  for (const a of doc.atoms.values()) {
    if (seen.has(a.id) || a.grp === undefined || !groups.has(a.grp)) continue;
    const f = doc.fragmentOf(a.id);
    for (const id of f) seen.add(id);
    if (charged(f) && anyDrawn(doc, f) === shown) out.push(f);
  }
  return out;
}

/**
 * The structure an atom is in, with the drawn counterions grouped with it (groupedIonFragments), as
 * one set in atom-id order: whichever atom of a grouped salt is picked, the set is the same, so what
 * is built from it in this order (a molfile, the NMR panel's key for a pasted report) does not
 * change with the pick.
 */
export function saltFragment(doc: Doc, atomId: number): Set<number> {
  const f = doc.fragmentOf(atomId);
  for (const g of groupedIonFragments(doc, f)) for (const x of g) f.add(x);
  return new Set([...f].sort((x, y) => x - y));
}

/**
 * Whether a structure (`atoms`) is charged, as drawn or with each unit of its repeat groups counted: the ends of
 * a chain can balance the one unit drawn, a CO₂⁻ and a [CH2CH2NH2⁺]3, and not the molecule, or the molecule and not
 * the one unit, an end of 2− and a [CH2CH2NH2⁺]2. A polymer's charged unit, repeated n times, is balanced by no end.
 */
export function chargedWithRepeats(doc: Doc, atoms: Iterable<number>, groups: readonly RepeatGroup[] | (() => readonly RepeatGroup[]), charge?: (a: Atom) => number): boolean {
  return chargeWithRepeats(doc, atoms, groups, charge) !== 0;
}

/** The charge of each of these atoms that has one, as the molfile writes it (ionCharge). */
function drawnCharges(doc: Doc, atoms: Iterable<number>, charge: (a: Atom) => number): Map<number, number> {
  const q = new Map<number, number>();
  for (const id of atoms) { const a = doc.atoms.get(id), c = a ? charge(a) : 0; if (c) q.set(id, c); }
  return q;
}

/** A structure's charge with each unit of its numbered repeat groups counted (the one drawn, where it has none), else a polymer unit's; 0 where they cancel. */
export function chargeWithRepeats(doc: Doc, atoms: Iterable<number>, given: readonly RepeatGroup[] | (() => readonly RepeatGroup[]), /** The charge of one atom, where more than the molfile's counts. */ charge: (a: Atom) => number = (a) => ionCharge(a, doc)): number {
  const q = drawnCharges(doc, atoms, charge);
  if (!q.size) return 0;
  // (found only where something is charged. A count past any molecule's, twenty digits, is no number of units to count)
  const groups = typeof given === 'function' ? given() : given;
  let open = 0;
  for (const g of groups) {
    let unit = 0;
    for (const id of g.inner) unit += q.get(id) ?? 0;
    const units = g.count !== null && g.count <= REPEAT_COUNT_MAX ? g.count : null;
    if (units === null) open ||= unit;
    else for (const id of g.inner) { const c = q.get(id); if (c) q.set(id, c * units); }
  }
  let all = 0;
  for (const c of q.values()) all += c;
  return all || open;
}

/**
 * Text boxes read as ions, grouped (Format > Group) with these atoms: their counterions,
 * counted with the structure as one salt. A hidden one isn't counted with a structure that is drawn, nor
 * one that is drawn with a hidden structure (as groupedIonFragments).
 */
export function groupedIons(doc: Doc, atoms: Iterable<number>, m?: Measure): Caption[] {
  const groups = new Set<number>();
  atoms = [...atoms];
  for (const id of atoms) { const g = doc.atoms.get(id)?.grp; if (g !== undefined) groups.add(g); }
  if (!groups.size) return [];
  const shown = anyDrawn(doc, atoms);
  const out: Caption[] = [];
  for (const c of doc.captions.values()) {
    if (c.grp === undefined || !groups.has(c.grp)) continue;
    if (captionDrawn(doc, c) !== shown) continue;
    const sp = captionSpecies(doc, c, m);
    if (sp && sp.charge) out.push(c);
  }
  return out;
}

/** What a reaction step is made of, by role: a structure or a named compound (with its caption), or conditions text. */
export interface StepMember { role: 'Starting material' | 'Reagent' | 'Product' | 'Conditions'; atoms: number[]; cap?: Caption; species: PlacedSpecies[] }

/**
 * A reaction step's members in order (starting materials, reagents over and under the arrow,
 * products), each as its atoms and the compounds its caption names (a reagent's text over or under
 * the arrow is read as the compound it names: Me2SO is DMSO); text that names none is Conditions.
 * Shared by Copy Reaction as SMILES and the clipboard's reaction SMILES, so the two agree.
 */
export function stepMembers(doc: Doc, roles: StepRoles, items: Item[], m: Measure = plainMeasure(doc)): StepMember[] {
  const find = itemFinder(items);
  const wanted: { role: StepMember['role']; ref: string }[] = [
    ...roles.reactants.map((ref) => ({ role: 'Starting material' as const, ref })),
    ...[...roles.above, ...roles.below].map((ref) => ({ role: 'Reagent' as const, ref })),
    ...roles.products.map((ref) => ({ role: 'Product' as const, ref })),
  ];
  const out: StepMember[] = [];
  for (const w of wanted) {
    const it = find(w.ref);
    if (!it || it.plus) continue;
    const cap = it.caption !== undefined ? doc.captions.get(it.caption) : undefined;
    // (a Results line under the arrow, a yield or ee, is never read as a compound: it comes back
    // as text with the conditions, as the Reaction Table and Copy As show it)
    if (it.results) { if (cap) out.push({ role: 'Conditions', atoms: [], cap, species: [] }); continue; }
    const species = cap ? placeSpecies(doc, [cap], m, w.role === 'Reagent') : [];
    if (!it.atoms.length && !species.length) { if (cap) out.push({ role: 'Conditions', atoms: [], cap, species }); continue; }
    out.push({ role: w.role, atoms: it.atoms, ...(cap ? { cap } : {}), species });
  }
  return out;
}

/**
 * A label with no bonds that is an ion of several atoms, SO4 with its 2− typed (SO4--) or beside it (`charge`): its atoms
 * with a charge on each of two oxygens, as the same text in a text box reads. One of a single charge only when it is a
 * named inorganic ion (ClO4 −, NO3 −, PF6 −): the rest are read from their text. Null for any other label.
 */
export const loneIon = (label: string, charge: number): MiniGraph | null => loneIonSpecies(label, charge)?.graph ?? null;

/** loneIon's ion as a file has it: a complex's neutral ligands, the NH3 of [Co(NH3)6] with a 3+, joined to its metal by coordination bonds. */
export function loneIonAsFiled(label: string, charge: number): MiniGraph | null {
  const ion = loneIonSpecies(label, charge);
  return ion && (ion.drawn && !ion.drawn.atoms.some((x) => x.dummy) ? ion.drawn : ion.graph);
}

/** The ion loneIon reads, with a complex's `drawn` atoms and bonds too, its neutral ligands joined to the metal. */
function loneIonSpecies(label: string, charge: number): Pick<Species, 'graph' | 'drawn'> | null {
  // (a name the person has defined is that group, DBUH too)
  if (isOwnName(label)) return null;
  // (a charge typed raised, NO3⁻ or SO4²⁻, written as the label is read; and an en dash for the sign, SO42– or SO4––)
  if (!charge) label = chargeOnTheLine(label).trim().replace(/–/g, '-');
  const q = charge || labelCharge(label);
  if (!q || Math.abs(q) > 6 || (charge && labelCharge(label))) return null;
  // (the amine of [Pd(PPh3)2PhNH2] with a 2+ beside it, by that charge)
  if (charge) label = amineInIon(`${label.trim()}${Math.abs(q) > 1 ? Math.abs(q) : ''}${q > 0 ? '+' : '-'}`)?.replace(/\d?[+-]$/, '') ?? label;
  const ion = readSpecies(charge ? label.trim() + (q > 0 ? '+' : '-').repeat(Math.abs(q)) : label, { fragments: true });
  // (a salt's ions, Fe2(C2O4)3 −, are read as they are)
  if (ion && readMetalSalt(ion.body, q)) return ion;
  // (its ligands counted without brackets too, AlOH2 with 2+)
  // (a metal's complex with no name listed is read from its text, with its ligands' bonds; one whose text without the charge has no reading, [Fe(CN)6] 3− or Fe(CN)₆ 4−, as typed with it)
  const complex = !!ion && leadingMetal(ion.body) !== null && countedInBrackets(ion.body, 0, q).includes('(');
  // (nor one in square brackets, [Co(NH3)6] 3+, whose bonds from its neutral ligands are in the ion's own)
  if (complex && !ion.name && !/^\[[^[\]]*\]$/.test(label.trim()) && labelGraph(label.trim(), 0)) return null;
  // (a halogen's oxo ion with no name listed, ClO3 −, and a metal's too)
  // (nor one with carbon whose text has no structure of its own, HC2O4 −, or that is a listed cation, HPtBu3 with a +)
  if (Math.abs(q) === 1 && !complex && ((ion?.graph.atoms.some((m) => m.z === 6) && !(ion.name && (ion.kind === 'cation' || labelOverValent(ion.body, 0).length))) || !(ion?.name || /^(?:Cl|Br|I)O[2-4]$/.test(ion?.body ?? '') || ion && oxoMetalate(ion.body, q)))) return null;
  return ion && !ion.expected && ion.charge === q && ion.graph.atoms.length > 1 && !ion.graph.atoms.some((m) => m.dummy) ? ion : null;
}

/** The charge of an ion as ionAsLabel reads it, its sign typed raised or with an en dash too (ionCharge reads the plain ones). */
export const typedIonCharge = (a: Pick<Atom, 'label' | 'charge'>): number => (a.label && !a.charge && ionAsLabel(a) ? readSpecies(a.label, { fragments: true })?.charge ?? 0 : a.charge);

/** Whether a label is an ion with its charge typed or beside it, SO4 with a 2−, O2− or Fe2(C2O4)3 2−, read the same on an ionic or hydrogen bond as on its own. */
export function ionAsLabel(a: Pick<Atom, 'label' | 'charge'>): boolean {
  if (!a.label) return false;
  if (loneIon(a.label, a.charge)) return true;
  const sp = a.charge ? null : readSpecies(a.label, { fragments: true });
  return !!sp?.written && sp.expected === undefined;
}

/** The listed cations whose letters taken as elements say nothing: D for deuterium, B, U, a metal M. */
const ABBREVIATED_CATIONS = new Set(['DBUH', 'HDBU', 'DMAPH', 'HDMAP', 'BMIM', 'EMIM']);
/** Whether a label is one of them with no charge typed, DBUH or HDMAP: on its own it is that cation. */
export const abbreviatedCation = (label: string, read: Species | null): boolean =>
  ABBREVIATED_CATIONS.has(label.trim()) && read?.kind === 'cation' && !read.written && !isOwnName(label);

/** Whether a label names a listed cation, with its charge typed or not, DBUH+ or PtBu3H, and not a group of the person's own. */
export const isListedCation = (label: string): boolean => CATION_ENTRIES.includes(withoutTypedCharge(label)) && !isOwnName(label);

/**
 * The atom of a lone compound's or ion's graph that a hydrogen or ionic bond to its label meets, whichever letter it is drawn to: the N or P
 * with the +, for DBUH+ or PtBu3H+ (coordinators #2338); the O or N that takes the hydrogen bond, for a solvent or reagent whose label
 * is read from a carbon, THF, MeCN or DMF (acceptorOf). 0, the first, for any other. `at`: the letter of a compound's label the bond
 * is drawn to, if any, whose atom it meets instead, where that is one atom only (letterAtom).
 */
export function contactAtom(label: string, g: MiniGraph, at?: number): number {
  if (isListedCation(label)) return Math.max(0, g.atoms.findIndex((x) => x.charge > 0));
  return (at ? letterAtom(label, g, at) : null) ?? acceptorOf(g);
}

/** The atom of a compound's graph that a letter of its label is, a hydrogen's its atom: the methyl of CH3CN, the OH of AcOH. Null where it can't be told, as for a label that is one name (THF). */
function letterAtom(label: string, g: MiniGraph, at: number): number | null {
  const toks = tokenize(label).filter((t) => t.kind !== 'other');
  let i = toks.filter((t) => (t.at ?? 0) <= at).length - 1;
  if (toks.length < 2 || i < 0) return null;
  const isH = (k: number) => toks[k]?.kind === 'el' && toks[k].text === 'H';
  // (a hydrogen's letter is the atom's before it, or after it for a leading one)
  if (isH(i)) i = i ? i - 1 : 1;
  if (toks[i].kind !== 'el' || isH(i)) return i ? null : 0;
  const heavy = toks.filter((_, k) => !isH(k)), z = elementNumber(toks[i].text);
  if (heavy.length === g.atoms.length && heavy.every((t, k) => t.kind === 'el' && t.count === 1 && elementNumber(t.text) === g.atoms[k].z)) return heavy.indexOf(toks[i]);
  let same = g.atoms.flatMap((x, k) => (x.z === z ? [k] : []));
  // (of several, the one with the hydrogen written after it has single bonds only: the OH of AcOH, not its C=O)
  if (same.length > 1 && isH(i + 1)) same = same.filter((k) => !g.bonds.some((b) => b.order !== 1 && (b.a === k || b.b === k)));
  return same.length === 1 ? same[0] : null;
}

/**
 * The best hydrogen-bond acceptor of one neutral molecule whose label is read from a carbon, an ester's or ether's oxygen, or an oxide's S or P: a nitroxide's,
 * C=O's, S=O's or P=O's oxygen, else a nitrogen with its lone pair free (pyridine's before the NMe2 of DMAP), else another oxygen, the first of
 * them. By hydrogen-bond basicity: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521 (amides and sulfoxides above amines, amines
 * and pyridine above ethers and alcohols). 0 for an ion, a salt or a metal's compound, for carbon monoxide or a carbene, whose carbon has
 * the lone pair, and where there is none (CHCl3).
 */
function acceptorOf(g: MiniGraph): number {
  const { atoms, bonds } = g;
  if (atoms.length < 2 || atoms.some((x) => x.dummy || isMetal(x.z)) || atoms.reduce((t, x) => t + x.charge, 0)) return 0;
  const next = atoms.map((): { to: number; order: number }[] => []);
  for (const b of bonds) { next[b.a].push({ to: b.b, order: b.order }); next[b.b].push({ to: b.a, order: b.order }); }
  // (a deuterated one, CD3CN, by its carbon, not the first deuterium)
  const lead = Math.max(0, atoms.findIndex((x) => x.z !== 1)), head = atoms[lead];
  const seen = new Set([0]);
  for (const k of seen) for (const n of next[k]) seen.add(n.to);
  if (seen.size < atoms.length) return 0;
  const first = (is: (x: MiniAtom, k: number) => boolean) => Math.max(0, atoms.findIndex((x, k) => k > 0 && is(x, k)));
  // (an oxide's O drawn O− beside the + of its S, N or P is its double-bonded O)
  const oxo = (k: number) => atoms[k].z === 8 && next[k].length === 1 && (next[k][0].order === 2 || (atoms[k].charge === -1 && atoms[next[k][0].to].charge === 1));
  // (a sulfoxide's, a sulfone's or a phosphine oxide's S or P read first, Me2SO: by its oxygen; an acid's too, MeSO3H, as AcOH by its C=O)
  const oxide = (head.z === 15 || head.z === 16 || head.z === 34) && next[lead].some((n) => oxo(n.to));
  if (!oxide && (head.z !== 6 ? head.z !== 8 || next[lead].length !== 2 : head.charge || head.rad || (head.hCount === 0 && next[lead].reduce((t, n) => t + n.order, 0) <= 3))) return 0;
  const nitro = (k: number) => atoms[k].z === 7 && next[k].filter((n) => oxo(n.to)).length > 1;
  const amine = (x: MiniAtom, k: number) => x.z === 7 && !x.charge && !next[k].some((n) => next[n.to].some((m) => oxo(m.to)));
  // (an N with only single bonds beside a double or aromatic bond, or a pyrrole's: its pair is part of the π system)
  const shared = (x: MiniAtom, k: number) => (next[k].some((n) => n.order > 1) ? next[k].length > 2 || !!x.hCount : next[k].some((n) => atoms[n.to].z === 6 && next[n.to].some((m) => m.order > 1)));
  // (nor a carbodiimide's: EDC by its NMe2)
  const cumulated = (k: number) => next[k].some((n) => next[n.to].filter((m) => m.order === 2).length > 1);
  return first((x, k) => x.z === 8 && !x.charge && (!!x.rad || x.hCount === 0) && next[k].length === 1 && next[k][0].order === 1) || first((_, k) => oxo(k) && !nitro(next[k][0].to))
    || first((x, k) => amine(x, k) && !shared(x, k) && !cumulated(k)) || first(amine) || first((x, k) => x.z === 8 && !oxo(k)) || first((_, k) => oxo(k));
}

/** A text with its lowered digits as plain ones, HPO₄Na₂ as HPO4Na2: as arrow text and text boxes write a formula. */
const plainSubs = (t: string): string => t.replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050));

/**
 * An oxoacid's alkali salt written with its metal last, H2PO4Na or CO3Na2, read as with it first, NaH2PO4 or Na2CO3. Null for any
 * other text, and where the metals' charges are not the anion's (NO3Na2): that is no salt, and its label is checked as it is written.
 */
function metalLastSalt(text: string): Species | null {
  const m = /^((?:H2?)?(?:P|As|S|Se|C|N|Cl)O[2-4])(Li|Na|K|Rb|Cs)([23]?)$/.exec(plainSubs(text));
  const salt = m && readSpecies(m[2] + m[3] + m[1], { fragments: true });
  if (!m || !salt || salt.expected || salt.charge || salt.kind === 'radical' || !salt.graph) return null;
  const { atoms, bonds } = salt.graph, z = elementNumber(m[2]), metals = atoms.flatMap((x, i) => (x.z === z ? [i] : []));
  // (each metal an ion of its own, with nothing on it; what is left has the opposite charge, in one piece)
  if (metals.length !== Number(m[3] || 1) || metals.some((i) => atoms[i].charge !== 1 || atoms[i].hCount || bonds.some((b) => b.a === i || b.b === i))) return null;
  if (atoms.reduce((t, x) => t + x.charge, 0) || bonds.length < atoms.length - metals.length - 1) return null;
  return { ...salt, body: text };
}

/** Whether a label with no bond is a listed compound, NH4Cl, NaHCO3 or HNO3, or a metal's salt, Pr2(SO4)3: drawn and checked as that (aloneGraph), not atom by atom from its text. */
export const isLoneCompound = (a: Pick<Atom, 'label' | 'charge' | 'group' | 'isotope' | 'radical'>): boolean => {
  if (a.charge || !a.label || !aloneGraph(a, 0)) return false;
  const read = readSpecies(a.label, { fragments: true });
  return read?.kind === 'reagent' || abbreviatedCation(a.label, read) || !!readMetalSalt(a.label.trim()) || !!metalLastSalt(a.label.trim());
};

/**
 * Whether a hydrogen or ionic bond to a label meets the atom that takes it (contactAtom), not the label's first: a listed compound, THF, or a whole
 * neutral molecule known by its formula alone that has such an atom, the O of Me2SO, Me3PO or EtCOMe.
 */
export const takesContact = (a: Pick<Atom, 'label' | 'charge' | 'group' | 'isotope' | 'radical'>): boolean => {
  if (isLoneCompound(a)) return true;
  if (!a.label || a.charge || a.group || a.isotope || a.radical || isGenericLabel(a.label) || isOwnName(a.label)) return false;
  const read = readSpecies(a.label, { fragments: true });
  return read?.kind === 'formula' && !read.expected && !read.drawn && !read.charge && contactAtom(a.label, read.graph) > 0;
};

/**
 * A label's atoms with their charges, hydrogens and unpaired electrons where it stands on its own (no bond that counts
 * in its valence) and is read as an inorganic molecule or ion: O2 with a −, KO2, Na2O2, ozone, SO4 with a 2−. Expand
 * Label draws these, as the molfile writer writes them. A complex with its charge has its ligands
 * joined to the metal. Null for any other label, and for one with carbon or a metal's neutral ligands and no charge, drawn
 * out from its text.
 */
export function aloneGraph(a: Pick<Atom, 'label' | 'charge' | 'group' | 'isotope' | 'radical'>, bonds: number): MiniGraph | null {
  if (!a.label || a.group || isGenericLabel(a.label) || isOwnName(a.label)) return null;
  // (superoxide with its electron drawn too, or an O-18 one, is that ion still)
  const ion = chargedDiatomic(a.label, 0, a.charge);
  if (ion || bonds || a.isotope || a.radical) return ion ?? null;
  const read = a.charge ? null : readSpecies(a.label, { fragments: true });
  const typed = a.charge ? loneIonSpecies(a.label, a.charge) : null;
  // (a complex with neutral ligands, [Co(NH3)6] with a 3+ beside it, has them joined to the metal by their lone pairs, as Co(NH3)6 has)
  if (typed?.drawn) return typed.drawn.atoms.some((x) => x.dummy) ? null : typed.drawn;
  // (an ammine's halides that it has no place for are ions beside it, Co(NH3)6Cl3, with a hydrate's water too)
  // (and a sulfate on it by one oxygen: looseOxygen)
  if (read?.drawn && (read.loose || a.label.split(/[·•]/).map(outerSphere).some((s) => s && s !== 'ambiguous'))) return read.drawn;
  const abbreviated = abbreviatedCation(a.label, read);
  const g = typed ? typed.graph : read && (!read.expected || abbreviated) && !read.drawn && read.kind !== 'radical' ? read.graph : null;
  // (the ions of Fe2(C2O4)3, with a charge or none)
  const salt = splitCharge(a.label);
  if (g && salt && readMetalSalt(salt.body, a.charge || salt.charge)) return g;
  // (aluminum's waters can't be joined to it, as readFormula says, and drawn loose they would be another thing: left as the label)
  if (typed && g?.atoms[0].z === 13 && /\(.*\)\d/.test(a.label) && g.atoms.length > 1 && !g.bonds.some((b) => b.a === 0 || b.b === 0)) return null;
  // (a listed compound with carbon in it, NaHCO3, DMF or NBS, is that compound, not the group its text reads as)
  // (nor has the acetyl or tosyl cation, Ac+ or Ts+, on its own an open bond, nor a whole cation, NMe4+ or HPtBu3+)
  // (its charge typed, or beside it)
  const compound = abbreviated || read?.kind === 'reagent' || (read?.kind === 'cation' && !!read.written) || (!!g && a.charge > 0);
  // (carbon in a listed ion that its text reads as something else or not at all, C2O42− or C6H5O73−, is drawn as that ion)
  const listed = typed ? typed.graph : read?.kind === 'anion' ? read.graph : null;
  const carbon = !compound && !(listed && (netCharge(listed) < -1 || labelOverValent(a.label, 0, a.charge).length));
  return g && g.atoms.length > 1 && !g.atoms.some((x) => x.dummy || (x.z === 6 && carbon)) && !g.bonds.some((b) => b.order === 9) ? g : null;
}
