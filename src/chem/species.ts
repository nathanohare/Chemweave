// Text boxes read as chemistry. A text box whose whole text is a formula (CH2Cl2, Cs2CO3,
// NaBF4), an ion (BF4−, Na+, NBu4+) or a reagent, solvent or ligand abbreviation (DMAP, THF,
// PPh3) is that species: it counts in the formula, mass and SMILES of what is selected with it,
// and can be expanded into a structure. Ordinary text ("Step 2", "rt, 12 h", "1a") is left as
// text; text above and below reaction arrows (the conditions) stays text too. Each text box can
// be set to Chemical or Plain text by hand (Caption.chem), which wins over the reading here.
// A box set to Chemical also reads a group or atom written on its own (OH, CH3, NO2, CO2H, Cl)
// as the radical or atom it stands for, which a box left to read itself keeps as text.

import type { Caption, Doc, StepRoles } from '../model';
import { plainText } from '../richtext';
import { elementNumber, hasImplicitH, implicitHydrogens, isMetal } from './elements';
import { graphSmiles } from './group-smiles';
import { groupFormula } from './label-tip';
import { givenPairs } from './given-pairs';
import { givesLonePair, ligandBonding } from './expand';
import { ligandByAbbr } from './ligands';
import { L_LIGAND_NAMES, NICKNAMES, kekulize, labelGraph, labelOverValent, parseSmiles, tokenize, type MiniBond, type MiniGraph } from './labels';
import { SPECIES_BY_NAME, type SpeciesEntry, type SpeciesKind } from './species-list';
import { arrowTexts } from './arrow-text';
import { isStepArrow, itemFinder, plainMeasure, ROLE_LIMITS, schemeItems, type Item } from './reaction';
import type { Measure } from '../editor/arrange';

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
  /**
   * A metal formula's atoms and bonds as drawn (Expand Text): each neutral ligand's lone pair given
   * to its metal kept as a coordination bond (order 9) from its donor atom, where `graph`, which
   * counts the formula and mass, leaves those bonds out.
   */
  drawn?: MiniGraph;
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
  let t = raw.trim().replace(/[−–]/g, '-').replace(/[₀-₉]/g, (c) => SUB[c]);
  // superscript digits and signs at the end are the charge (SO₄²⁻)
  const sup = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+$/.exec(t);
  if (sup) {
    const q = chargeOf([...sup[0]].map((c) => SUP[c]).join(''));
    if (Number.isNaN(q)) return null;
    t = t.slice(0, sup.index).trim();
    return { body: unbracket(t), charge: q };
  }
  t = t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (c) => SUP[c]);
  // [BF4]−, [PPh4]+
  let m = /^\[([^\[\]]+)\]\s*(\d*[+-]+\d*)$/.exec(t);
  if (m) { const q = chargeOf(m[2]); return Number.isNaN(q) ? null : { body: m[1], charge: q }; }
  // SO4 2−, BF4 ^−, PF6(−)
  // (a bracket round the charge only with its closing one; brackets in the formula itself are its own: B(C6F5)4 −)
  m = /^(.*?\S)(\s+\^?|\^|\()(\d*[+-]+\d*)(\)?)$/.exec(t);
  if (m && (m[2] === '(') === (m[4] === ')')) { const q = chargeOf(m[3]); if (!Number.isNaN(q)) return { body: unbracket(m[1]), charge: q }; }
  // Fe3+, Cu2+: one element with its charge
  m = /^([A-Z][a-z]?)(\d+)([+-])$/.exec(t);
  if (m && elementNumber(m[1]) !== undefined && !SPECIES_BY_NAME.has(m[1] + m[2])) return { body: m[1], charge: (m[3] === '+' ? 1 : -1) * Number(m[2]) };
  // BF4−, NBu4+, N+ (a sign only; digits before it count atoms)
  m = /^(.*?)([+-]+)$/.exec(t);
  if (m && m[1]) { const q = chargeOf(m[2]); return Number.isNaN(q) ? null : { body: unbracket(m[1]), charge: q }; }
  return { body: unbracket(t), charge: 0 };
}

const unbracket = (s: string) => (/^\[[^\[\]]+\]$/.test(s) ? s.slice(1, -1) : s);

const netCharge = (g: MiniGraph) => g.atoms.reduce((s, a) => s + a.charge, 0);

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
  return sp;
}

/** Metals whose cation always has one charge, for salts written as one formula (NaBF4, Cs2CO3, Mg(OTf)2). */
const FIXED_CATIONS: Record<string, number> = { Li: 1, Na: 1, K: 1, Rb: 1, Cs: 1, Ag: 1, Tl: 1, Be: 2, Mg: 2, Ca: 2, Sr: 2, Ba: 2, Zn: 2 };
const HALIDES = new Set(['F', 'Cl', 'Br', 'I']);
const CATION_ENTRIES = ['NH4', 'NBu4', 'Bu4N', 'NEt4', 'Et4N', 'NMe4', 'Me4N', 'PPh4', 'Ph4P', 'HNEt3', 'Et3NH', 'pyH', 'PyH', 'BMIM', 'EMIM', 'PPN'];

/** The most of one ion a salt written as one formula is read with. */
const MAX_SALT_COUNT = 24;

/** A salt written as one formula: a cation (with a count) and an anion from the list (NaBF4, K2CO3, Ca(OTf)2, NBu4PF6). */
function readSalt(body: string): Species | null {
  const cations = [...Object.keys(FIXED_CATIONS), ...CATION_ENTRIES].sort((a, b) => b.length - a.length);
  for (const c of cations) {
    if (!body.startsWith(c)) continue;
    let rest = body.slice(c.length);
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
    const parts = [...Array(n).fill(gc), ...Array(m).fill(ga)];
    return { body, written: 0, charge: 0, graph: joined(parts), name: cat ? `${cat.name} ${anion.name}` : `${elementName(c)} ${anion.name}`, kind: 'reagent' };
  }
  return null;
}

const ELEMENT_NAMES: Record<string, string> = {
  He: 'helium', Ne: 'neon', Ar: 'argon', Kr: 'krypton', Xe: 'xenon', H: 'hydrogen', B: 'boron', C: 'carbon', N: 'nitrogen', O: 'oxygen', F: 'fluorine', Si: 'silicon', P: 'phosphorus', S: 'sulfur', Cl: 'chlorine', Br: 'bromine', I: 'iodine',
  Li: 'lithium', Na: 'sodium', K: 'potassium', Rb: 'rubidium', Cs: 'cesium', Ag: 'silver', Tl: 'thallium', Be: 'beryllium', Mg: 'magnesium', Ca: 'calcium', Sr: 'strontium', Ba: 'barium', Zn: 'zinc' };
const elementName = (s: string) => ELEMENT_NAMES[s] ?? s;
const NOBLE_GASES = new Set(['He', 'Ne', 'Ar', 'Kr', 'Xe']);

// Words written like formulas that are not ones: mechanisms, transition states, assay and cell names.
const NOT_FORMULAS = /^(?:S[NE][12]'?|E[12]|TS\d*|IC\d+|EC\d+|LD\d+|ED\d+|CC\d+|PS[12]|OD\d+|SI\d*|NMR|HPLC|HRMS|ESI|MS|IR|UV|CD|NOE|COSY|HSQC|HMBC|NOESY|DFT|TLC|GC|LC|LCMS|EE|ER|DR|RT)$/i;

/** An atom with its hydrogens written that still has a bond free (the N of NHBoc on its own). */
function openValence(g: MiniGraph): boolean {
  const bonds = kekulize(g);
  return g.atoms.some((a, i) => {
    if (a.dummy || a.hCount === undefined || !hasImplicitH(a.z)) return false;
    const used = bonds.reduce((s, b) => s + (b.a === i || b.b === i ? b.order : 0), 0);
    return implicitHydrogens(a.z, used, a.charge) > a.hCount;
  });
}

/** How many H a Hill formula has. */
const hydrogens = (f: string) => { const m = /H(?![a-z])(\d*)/.exec(f); return m ? Number(m[1] || 1) : 0; };

/**
 * H in a written formula, counting each abbreviation's own (so MeOH has 4, OMe 3). `freeL`: a
 * neutral ligand (PPh3, dppe, en) keeps every H it has as a free molecule, as its bond to a metal
 * is a lone pair given, not a shared electron.
 */
function writtenH(body: string, freeL = false): number | null {
  const toks = tokenize(body);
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
      h = hydrogens(groupFormula(parseSmiles(NICKNAMES[t.text]), freeL && L_LIGAND_NAMES.has(t.text) ? 0 : 1));
    }
    stack[stack.length - 1] += h * Math.max(1, t.count);
  }
  return stack.length === 1 ? stack[0] : null;
}

/**
 * A condensed formula read on its own (CH2Cl2, MeOH, Pd(OAc)2, NaH, HNEt3+): every part an
 * element or an abbreviation, nothing left open (OMe and NHBoc are groups, not molecules), at
 * least two parts or a count, and no atom with too many bonds.
 */
function readFormula(body: string, written: number): Species | null {
  if (NOT_FORMULAS.test(body) || !/^[A-Z(\[]/.test(body)) return null;
  // (a count of 0, or one written starting with 0, is no count: Na0Cl0 is not sodium chloride)
  if (/[A-Za-z)\]]0/.test(body)) return null;
  const toks = tokenize(body);
  const parts = toks.filter((t) => t.kind !== 'other');
  if (!parts.length || toks.some((t) => t.kind === 'generic' || (t.kind === 'other' && !/^[()]$/.test(t.text)))) return null;
  // D and T read as isotopes would make words of formulas (PhD, TS): only the listed solvents have them
  if (parts.some((t) => t.kind === 'el' && (t.text === 'D' || t.text === 'T'))) return null;
  // one abbreviation or one element on its own is a group or an atom label, not a molecule
  if (parts.length === 1 && parts[0].count <= 1) return null;
  // a group's own abbreviation (CO2H, CF3, NO2) is part of a molecule, not one: read on its own
  // it would take hydrogens that aren't written, which the count of H below finds; one that is a
  // whole molecule (C2H4, OEt2, PBu3) is read
  if (Math.abs(written) > 1) return null;
  const label = body + (written > 0 ? '+' : written < 0 ? '-' : '');
  let g = labelGraph(label, 0);
  if (!g || g.atoms.some((a) => a.dummy)) return null;
  const over = labelOverValent(label, 0);
  let dative: MiniGraph | null = null;
  let drawn: MiniGraph | undefined;
  if (over.length) {
    // a neutral ligand's lone pair given to a metal (the N of MeCN or py, the O of THF or DME, the S
    // or O of DMSO) is no bond that over-fills it: the atoms are over-valent only until the pairs
    // are given, as the metal's bonds to them are
    // (only for a ligand written in brackets after the metal salt, PdCl2(MeCN)2: PdMeCN may as well be
    // methylpalladium cyanide, so it is left unread)
    const given = bareDonor(body) ? null : givenPairs(g, body);
    if (given && !stillOverValent(g, given, over)) { drawn = drawnComplex(g, body); g = given; dative = given; }
    else {
      // a nitro group inside a formula (CH3NO2, PhNO2) is N⁺(=O)O⁻
      g = chargedNitro(g);
      if (!g) return null;
    }
  } else if (openValence(g)) {
    // hydrogens written atom by atom leave the multiple bonds to be worked out (CH2CH2, HCCH)
    g = unsaturated(g);
    if (!g) return null;
  }
  // a neutral ligand on a metal (PdCl2(dppe), PtCl2(en)) gives it a lone pair: the bond takes
  // no H off the atom that gives it, which keeps the H it has as a free molecule
  if (!dative) {
    dative = givenPairs(g, body);
    if (dative) { drawn = drawnComplex(g, body); g = dative; }
  }
  const h = writtenH(body, !!dative);
  if (h === null || h !== hydrogens(groupFormula(g, 0))) return null;
  return { body, written, charge: netCharge(g), graph: g, kind: 'formula', ...(drawn ? { drawn } : {}) };
}

/** Elements whose atom gives a metal a lone pair (groups 15 to 17), as given-pairs.ts counts them. */
const LONE_PAIR_Z = new Set([7, 8, 9, 15, 16, 17, 33, 34, 35, 51, 52, 53]);

/** Alkene ligands, bonded side-on, that have no drawing of their own to say so (ligandBonding). */
const ALKENE_LIGANDS = new Set(['cod', 'COD', 'nbd', 'NBD', 'dba', 'coe', 'COE', 'C2H4']);

/**
 * A metal formula as drawn (Species.drawn): each neutral ligand's lone pair given to its metal kept
 * as a coordination bond, from the atoms its name's drawing bonds to a metal (ligandBonding): one
 * for DMAP, DABCO or dioxane, however many N or O they have; both P and the N of a PNP pincer; the
 * P and N of PHOX. A ligand's other donor atoms are bonded only where the ligand has exactly as many
 * atoms of each such element that can give a pair (givesLonePair), so bipyrimidine, whose four N
 * can't be told apart, keeps the one. A π ligand (cod, dba, nbd: a bond from one atom would misstate
 * it; only carbon monoxide's C is a lone-pair donor) is left free beside the metal, as before.
 * Undefined, so the formula is drawn as its salt and free ligands, when nothing is left bonded or a
 * ligand holds a metal of its own written apart (dppf's iron, which would be left as a lone ion).
 */
function drawnComplex(g: MiniGraph, body: string): MiniGraph | undefined {
  const d = givenPairs(g, body, { files: true, chelates: false });
  if (!d) return undefined;
  const metal = (i: number) => isMetal(d.atoms[i].z) && !d.atoms[i].dummy;
  // each ligand's atoms: joined without passing a metal
  const part = d.atoms.map((_, i) => i);
  const find = (i: number): number => (part[i] === i ? i : (part[i] = find(part[i])));
  for (const b of d.bonds) if (b.order !== 9 && !metal(b.a) && !metal(b.b)) part[find(b.a)] = find(b.b);
  const names = new Map<string, string>();
  for (const t of tokenize(body)) if (t.kind === 'nick' && L_LIGAND_NAMES.has(t.text) && NICKNAMES[t.text]) names.set(groupFormula(parseSmiles(NICKNAMES[t.text]), 0), t.text);
  const given = new Map<number, number[]>();
  d.bonds.forEach((b, k) => { if (b.order === 9) { const r = find(b.a); const l = given.get(r); if (l) l.push(k); else given.set(r, [k]); } });
  const drop = new Set<number>();
  const more: MiniBond[] = [];
  for (const [r, ks] of given) {
    const atoms = d.atoms.map((_, i) => i).filter((i) => !metal(i) && find(i) === r);
    const at = new Map(atoms.map((x, k) => [x, k]));
    const inside = d.bonds.filter((b) => b.order !== 9 && at.has(b.a) && at.has(b.b));
    const name = names.get(groupFormula({ atoms: atoms.map((x) => d.atoms[x]), bonds: inside.map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) }, 0));
    const how = name ? ligandBonding(name) : null;
    const carbonOnly = ks.some((k) => { const a = d.atoms[d.bonds[k].a]; return !LONE_PAIR_Z.has(a.z) && !(a.z === 6 && a.charge === -1); });
    if ((name && (ALKENE_LIGANDS.has(name) || how?.pi)) || carbonOnly) { for (const k of ks) drop.add(k); continue; }
    if (!how || how.donors.length <= ks.length) continue;
    // (the donors the drawing has besides the ones given, each element's atoms taken only when exactly as many can give a pair)
    const want = [...how.donors];
    let ok = true;
    for (const k of ks) { const j = want.indexOf(d.atoms[d.bonds[k].a].z); if (j < 0) ok = false; else want.splice(j, 1); }
    const lib = name ? ligandByAbbr(name) : undefined;
    const sum = (i: number) => inside.reduce((t, b) => t + (b.a === i || b.b === i ? b.order : 0), 0) + (d.atoms[i].hCount ?? 0);
    const taken = new Set(ks.map((k) => d.bonds[k].a));
    const extra: number[] = [];
    for (const z of new Set(want)) {
      const c = atoms.filter((i) => !taken.has(i) && d.atoms[i].z === z && givesLonePair(z, d.atoms[i].charge, sum(i), lib?.x ?? 0));
      if (c.length !== want.filter((x) => x === z).length) ok = false;
      extra.push(...c);
    }
    if (ok) for (const j of extra) more.push({ a: j, b: d.bonds[ks[0]].b, order: 9 });
  }
  d.bonds = [...d.bonds.filter((_, k) => !drop.has(k)), ...more];
  if (!d.bonds.some((b) => b.order === 9)) return undefined;
  const bonded = new Set(d.bonds.flatMap((b) => [b.a, b.b]));
  if (d.atoms.some((_, i) => metal(i) && !bonded.has(i)) && d.atoms.filter((_, i) => metal(i)).length > 1) return undefined;
  return d;
}

/** Whether a neutral ligand's name is written in the formula outside any brackets (PdCl2MeCN, not PdCl2(MeCN)2). */
function bareDonor(body: string): boolean {
  let depth = 0;
  for (const t of tokenize(body)) {
    if (t.kind === 'other' && t.text === '(') depth++;
    else if (t.kind === 'other' && t.text === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && t.kind === 'nick' && L_LIGAND_NAMES.has(t.text)) return true;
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

/** How many bonds each atom has free, counting the hydrogens written on it (0 for ones without). */
function freeValence(g: MiniGraph): number[] {
  const bonds = kekulize(g);
  return g.atoms.map((a, i) => {
    if (a.dummy || a.hCount === undefined || !hasImplicitH(a.z)) return 0;
    const used = bonds.reduce((s, b) => s + (b.a === i || b.b === i ? b.order : 0), 0);
    return Math.max(0, implicitHydrogens(a.z, used, a.charge) - a.hCount);
  });
}

/**
 * The formula with its free bonds paired up as double and triple bonds between neighbors
 * (CH2CH2 is ethylene, HCCH acetylene, CH2CHCH3 propene), or null when one is left over.
 */
function unsaturated(g0: MiniGraph): MiniGraph | null {
  const g = copyGraph(g0);
  const free = freeValence(g);
  for (let pass = 0; pass < 2; pass++) {
    for (const b of g.bonds) {
      if (b.order === 1.5 || b.order >= 3) continue;
      const n = Math.min(free[b.a], free[b.b], 3 - b.order);
      if (n <= 0) continue;
      b.order += n;
      free[b.a] -= n;
      free[b.b] -= n;
    }
  }
  return free.some((f) => f > 0) ? null : g;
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
  if (NOT_FORMULAS.test(body) || !(/^[A-Z(\[]/.test(body) || Object.prototype.hasOwnProperty.call(RADICAL_NAMES, body))) return null;
  const toks = tokenize(body);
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
  const h = writtenH(body);
  if (h === null || h !== hydrogens(groupFormula(g, 0))) return null;
  return { body, written: 0, charge: netCharge(g), graph: g, name: (Object.prototype.hasOwnProperty.call(RADICAL_NAMES, body) ? RADICAL_NAMES[body] : undefined) ?? `${body} radical`, kind: 'radical' };
}

/** What a text box can hold besides what reads by itself. */
export interface ReadOptions {
  /** The box is set to Chemical: a group or atom on its own (OH, CH3, NO2, Cl) is read as the radical or atom it stands for. */
  fragments?: boolean;
}

/**
 * What a text box's whole text is, as chemistry, or null when it is ordinary text. One line,
 * one species; BF4 without its charge is still tetrafluoroborate (with `expected` set).
 */
export function readSpecies(text: string, opts: ReadOptions = {}): Species | null {
  const raw = text.trim();
  if (!raw || raw.length > 40 || /[\n\r\t]/.test(raw)) return null;
  const split = splitCharge(raw);
  if (!split) return null;
  const { body, charge: written } = split;
  if (!body || /\s/.test(body) || !/^[A-Za-z0-9()[\]·•.*'′,\-]+$/.test(body) || /^\d/.test(body.replace(/^\d,\d-|^\d-/, 'x'))) return null;
  const entry = lookUp(body, written);
  if (entry) return fromEntry(entry, body, written);
  // Na+, Fe3+, Cl−: one element with its charge
  const z = elementNumber(body);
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
    const read = pieces.map((p) => readSpecies(p, opts));
    if (read.some((r) => !r || r.expected) || written) return null;
    const parts = read as Species[];
    // (a complex in it, PdCl2(MeCN)2·CH2Cl2, is drawn with its ligands bonded too)
    const drawn = parts.some((p) => p.drawn) ? { drawn: joined(parts.map((p) => p.drawn ?? p.graph)) } : {};
    return { body, written: 0, charge: parts.reduce((s, p) => s + p.charge, 0), graph: joined(parts.map((p) => p.graph)), kind: 'reagent', name: parts.map((p) => p.name ?? p.body).join(' · '), ...drawn };
  }
  if (!written) {
    const salt = readSalt(body);
    if (salt) return salt;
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

/** How many ring-closure numbers a graph's SMILES needs: its bonds less those of a tree through each molecule. */
function ringClosures(g: MiniGraph): number {
  const part = g.atoms.map((_, i) => i);
  const find = (i: number): number => (part[i] === i ? i : (part[i] = find(part[i])));
  let joins = 0;
  for (const b of g.bonds) { const p = find(b.a), q = find(b.b); if (p !== q) { part[p] = q; joins++; } }
  return g.bonds.length - joins;
}

/** A graph's SMILES, molecules joined by dots. */
function graphSmilesOf(g: MiniGraph): string {
  const comp = g.atoms.map(() => -1);
  let n = 0;
  for (let i = 0; i < g.atoms.length; i++) {
    if (comp[i] >= 0) continue;
    const stack = [i];
    comp[i] = n;
    while (stack.length) {
      const x = stack.pop()!;
      for (const b of g.bonds) {
        const y = b.a === x ? b.b : b.b === x ? b.a : -1;
        if (y >= 0 && comp[y] < 0) { comp[y] = n; stack.push(y); }
      }
    }
    n++;
  }
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const ids = comp.map((c, i) => (c === k ? i : -1)).filter((i) => i >= 0);
    const at = new Map(ids.map((old, i) => [old, i]));
    out.push(graphSmiles({ atoms: ids.map((i) => g.atoms[i]), bonds: g.bonds.filter((b) => at.has(b.a)).map((b) => ({ ...b, a: at.get(b.a)!, b: at.get(b.b)! })) }));
  }
  return out.join('.');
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
  return !c.ph && !c.attach && !c.hidden && c.runs.length > 0 && !(c.paras && c.paras.length > 1);
}

interface Memo {
  version: number;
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
    if (!isStepArrow(doc, r)) continue;
    // one pass over the drawing for all the arrows
    const t = arrowTexts(doc, m, r, items ??= schemeItems(doc, m));
    for (const c of [...t.above, ...t.below, ...t.results]) out.add(c.id);
  }
  return out;
}

/** How a text box in this drawing is read. */
export function captionReading(doc: Doc, c: Caption, m?: Measure): CaptionReading {
  let s = memo.get(doc);
  const limits = `${ROLE_LIMITS.reach} ${ROLE_LIMITS.lane}`;
  if (s && s.limits !== limits) s = undefined;
  if (s && s.version !== doc.version && onlyMoved(doc, s)) { s.version = doc.version; s.moved = true; }
  if (!s || s.version !== doc.version || (s.moved && !doc.editing)) {
    s = {
      version: doc.version, moved: false, atoms: doc.atoms.size, bonds: doc.bonds.size, style: doc.style, things: thingsOf(doc), limits,
      arrowText: arrowCaptions(doc, m ?? plainMeasure(doc)), read: new Map(),
    };
    memo.set(doc, s);
  }
  const known = s.read.get(c.id);
  if (known) return known;
  let r: CaptionReading;
  const forced = c.chem !== undefined;
  if (c.chem === false) r = { species: null, why: 'plain', forced };
  else if (!forced && !mayHold(c)) r = { species: null, why: 'tied', forced };
  else if (!forced && s.arrowText.has(c.id)) r = { species: null, why: 'arrow', forced };
  else {
    const sp = readSpecies(chemText(c.runs), { fragments: c.chem === true });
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
export function captionChemWarning(doc: Doc, c: Caption, m?: Measure): string | null {
  const r = captionReading(doc, c, m);
  const sp = r.species;
  if (sp?.expected !== undefined) {
    const what = sp.name ? sp.name[0].toUpperCase() + sp.name.slice(1) : sp.body;
    const has = sp.written ? `is written ${chargeSign(sp.written)}` : 'has no charge written';
    return `Invalid valence: “${speciesText(sp.body)}” ${has}. ${what} carries a ${chargeSign(sp.expected)} charge: add it, or turn on Edit ▸ Settings ▸ Structure Drawing ▸ Add charges to counterions typed as text.`;
  }
  if (sp?.caution) return `“${speciesText(sp.body, sp.written)}” is read as the ${sp.name ?? 'ion'}${sp.caution}.`;
  if (!r.species && r.why === 'unread') {
    const e = wrongSignEntry(chemText(c.runs));
    if (e) {
      const q = netCharge(entryGraph(e));
      return `“${speciesText(splitCharge(chemText(c.runs).trim())!.body)}” is listed as ${q < 0 ? 'an anion' : 'a cation'} (${e.name}): check the charge.`;
    }
  }
  if (!r.species && r.forced && c.chem && r.why === 'unread') return `“${plainText(c.runs).trim()}” is set to Chemical but can't be read as chemistry, so it's excluded from the formula and mass.`;
  return null;
}

/** The species' atoms placed around a point, for counting with the rest of a drawing. */
export interface PlacedSpecies { graph: MiniGraph; x: number; y: number; /** The text read, as written (no charge). */ text?: string }

/**
 * The species a text box over or under a reaction arrow names when the step's reagents are read
 * (Copy Reaction as SMILES, Stoichiometry Table): such text stays text in the drawing's own formula
 * and mass, but Me2SO over the arrow is DMSO to the step. Text set to Plain, or that isn't a
 * compound (THF, −78 °C), is null.
 */
export function reagentSpecies(doc: Doc, c: Caption, m?: Measure): Species | null {
  const r = captionReading(doc, c, m);
  if (r.species || r.why !== 'arrow') return r.species;
  return readSpecies(chemText(c.runs));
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
    out.push({ graph: sp.graph, x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2, text: sp.body });
  }
  return out;
}

/** Every text box in a drawing read as chemistry, placed (for a whole drawing's SMILES or molfile). */
export function allSpecies(doc: Doc, m: Measure = plainMeasure(doc)): PlacedSpecies[] {
  return placeSpecies(doc, doc.captions.values(), m);
}

/**
 * Charged structures grouped (Format > Group) with this charged structure: drawn counterions,
 * such as a Br⁻ atom grouped with a pyridinium, counted with it as one salt (as groupedIons does
 * for ions typed as text). A neutral structure is never merged, so a molecule grouped with its
 * label or with other compounds keeps its own numbers.
 */
export function groupedIonFragments(doc: Doc, frag: Set<number>): Set<number>[] {
  const charge = (f: Iterable<number>) => { let q = 0; for (const id of f) q += doc.atoms.get(id)?.charge ?? 0; return q; };
  if (!charge(frag)) return [];
  const groups = new Set<number>();
  for (const id of frag) { const g = doc.atoms.get(id)?.grp; if (g !== undefined) groups.add(g); }
  if (!groups.size) return [];
  const seen = new Set(frag);
  const out: Set<number>[] = [];
  for (const a of doc.atoms.values()) {
    if (seen.has(a.id) || a.grp === undefined || !groups.has(a.grp)) continue;
    const f = doc.fragmentOf(a.id);
    for (const id of f) seen.add(id);
    if (charge(f)) out.push(f);
  }
  return out;
}

/**
 * Text boxes read as ions, grouped (Format > Group) with these atoms: their counterions,
 * counted with the structure as one salt.
 */
export function groupedIons(doc: Doc, atoms: Iterable<number>, m?: Measure): Caption[] {
  const groups = new Set<number>();
  for (const id of atoms) { const g = doc.atoms.get(id)?.grp; if (g !== undefined) groups.add(g); }
  if (!groups.size) return [];
  const out: Caption[] = [];
  for (const c of doc.captions.values()) {
    if (c.grp === undefined || !groups.has(c.grp)) continue;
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
