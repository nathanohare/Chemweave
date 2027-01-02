// Raise Charge Digits (F8a; the maintainer's answer to F2 Needs Owner "formula charges"): formula style lowers
// every number, as ChemDraw does, so Fe3+ shows as Fe₃⁺ and SO42- as SO₄₂⁻; text alone can't always
// tell a count from a charge. This command, run on selected text, raises the charge's digits before
// a final + or − sign the way chemists write the ion (Fe³⁺, SO₄²⁻), and the sign with them.
//
// How the digits right before a final sign are read (IUPAC Red Book 2005, IR-3.4 and IR-4.4.2.2:
// the charge goes after the formula as a right superscript, its number before its sign, and a
// count of 1 or a charge of 1 is not written; a charge's digit is never 0):
// - after a closing square bracket: all of them are the charge, the bracket closing the formula
//   ([Fe(CN)6]4- → [Fe(CN)₆]⁴⁻, [Co(NH3)6]3+, [M+10H]10+);
// - two or more digits after an element or a ")": the last one is the charge and the rest the
//   count before it (SO42- → SO₄²⁻, PO43-, Cr2O72-, S2O82-, Hg22+, B12H122-, Fe(CN)63-);
//   if that last digit is 0 it is all count and nothing is raised (C60-); two digits starting with 1
//   are all count too, a count of 1 never being written (C22H28NaO12+ has 12 O and a charge of 1,
//   B12H12-); if the last digit is 1 it is left
//   and said why, a charge of 1 having no digit (C12H22O11+ is a count of 11) though NO31- may be
//   typed for nitrate, NO₃⁻, with a charge digit of 1; carbon alone with two
//   digits can't be told either (C78+ is the fullerene cation C₇₈⁺; C22- is acetylide C₂²⁻, which
//   is raised), so all but C22- are left and said why;
// - one digit after a formula of two or more elements, or after a ")": it is the count of what
//   comes before it and the charge is 1, so nothing is raised (NH4+, BF4-, PF6-, NO3-, ClO4-,
//   HSO4-, H2PO4-, MnO4-, CH3+, NBu4+);
// - one digit after a lone metal: the charge, a metal atom having no count in a simple ion
//   (Fe3+ → Fe³⁺, Ca2+, Al3+, Cu2+);
// - one digit after a lone non-metal: it can't tell (N3- is nitride N³⁻ or azide N₃⁻, I3-
//   triiodide I₃⁻), so it leaves it and says why (chargeNote); but O2- is oxide, O²⁻, as it is read
//   everywhere, unless its 2 is lowered by hand: O₂⁻ is superoxide (the maintainer's decision,
//   2026-12-23, coordinators #1753);
// - one digit and a + after a metal and one O: it can't tell either (VO2+ is vanadyl VO²⁺ or
//   dioxovanadium VO₂⁺, TiO2+), so the same (an anion such as MnO4- keeps its count).
// - one digit after one group in brackets on its own: the same ((SO4)2-: two of it, or its charge).
// Nothing else in the text changes. A sign counts as final when no letter or digit follows it
// (Red-Al and the ranges of C8-12 are left alone).

import type { FixEdit } from './chemtext';
import { SYMBOLS, elementNumber, groupNumber, isMetal } from '../chem/elements';
import { FORMULA_GROUP_NAMES, formulaSymbols } from '../chem/r-numbers';

/** The non-metals (and metalloids that form anions), whose lone-digit ions are ambiguous. */
export const NON_METALS: ReadonlySet<string> = new Set(['H', 'D', 'T', 'He', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Si', 'P', 'S', 'Cl', 'Ar', 'As', 'Se', 'Br', 'Kr', 'Te', 'I', 'Xe', 'At', 'Rn']);

/** The most ions left as typed that the message names. */
const MOST_NAMED = 5;

/** Why the last run left an ion as it was ('' when it left none): for the status bar. */
export const chargeNote = { text: '' };

/** The note for ions left as typed: each once, and only the first few by name (a paper's formulas can be hundreds). */
export function leftNote(ions: readonly string[]): string {
  const kinds = [...new Set(ions)];
  const named = kinds.length > MOST_NAMED ? `${kinds.slice(0, MOST_NAMED).join(', ')} and ${kinds.length - MOST_NAMED} more` : kinds.join(', ');
  return kinds.length ? `Left ${named} as typed: the digit could be a count or the charge. Raise it with Superscript if it is the charge.` : '';
}

/** Atoms of which a formula has many, as an organic one does: the 25 of C12F25- counts them all. */
const MANY: ReadonlySet<string> = new Set(['H', 'D', 'F', 'Cl', 'Br', 'I']);

/** A ligand of anionic complexes with one charge, in brackets: cyanide, thiocyanate, cyanate, azide, nitrite, nitrate, a thiolate, or with two: oxalate,
 *  sulfate, sulfite, carbonate, thiosulfate, malonate, catecholate, a dithiolene ([1]); [2] how many. Never a nitrile or isocyanide, "(NCMe)", "(CNtBu)". */
const ION_LIGAND = /\((?:CN|NC|NCS|SCN|NCSe|SeCN|NCO|OCN|N3|NO2|ONO|NO3|S(?:H|Me|Et|Ph|tBu)|(C2O4|ox|SO4|SO3|CO3|S2O3|mal|cat|mnt))\)(\d*)/g;
/** A halide, OH, alkoxide or carboxylate, a group that bridges two metals: [1] its name, [2] how many; not the carbenes IPr, IMes, ICy and IAd. */
const BRIDGING = /(Cl|Br|I(?!Pr|Mes|Cy|Ad|[a-z])|O(?:H|Me|Et|iPr|tBu|Ac|Piv|Tf|Bz)(?![a-z]))\)?(\d*)/g;
/** One phenoxide or thiolate, the OPh of [Rh(cod)(OPh)]2: with two or more a complex is as often an ion, [Fe(SEt)2(SPh)2]2-. Not SMe2, a sulfide. */
const ONE_THIOLATE = /\((?:OPh|SMe|SEt|SPh|StBu)\)(?!\d)/g;
/** A hydride written last, after a ligand's brackets: the H of [Rh(cod)H], not of water, [Ni(cat)2H2O]. */
const HYDRIDE_LAST = /\)\d*H\]/;
/** The metals of an odd number of electrons whose neutral carbonyls are dimers by a metal–metal bond, Mn2(CO)10 and Co2(CO)8, where Fe(CO)4 and Cr(CO)5 with 2− are ions (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 24 to 26). */
const CARBONYL_DIMER = /^\[(?:(?:Mn|Tc|Re)\(CO\)5|(?:Co|Rh|Ir)\(CO\)4)\]2?$/;

/** `f` with each ligand in round brackets of its own, however deep (P(O)Ph3), S(O)Me2 in another pair), as one ·; an alkyl or aryl alone in them, (Me), stays. */
function ligandsAsDots(f: string): string {
  let out = '', depth = 0, from = 0;
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '(' && depth++ === 0) from = i;
    else if (f[i] === ')' && depth > 0) {
      if (--depth === 0) { const ligand = f.slice(from, i + 1); out += /^\((?:Me|Et|Ph|CH3)\)$/.test(ligand) ? ligand : '·'; }
    } else if (depth === 0) out += f[i];
  }
  return depth ? out + f.slice(from) : out;
}

/** How many alkyls and aryls are on the metal of a complex's formula, one after another too: 2 in [PtMe2Cl2], [PtMePhCl2] and [Pt(Me)(Ph)Cl2]. */
function metalAlkyls(formula: string): number {
  const f = ligandsAsDots(formula).replace(/C\d{1,2}(?:H\d{0,2})?Me\d?|C(?:[5-9]|1\d)(?:H\d{0,2})?Et\d?|C(?:[5-9]|1\d)(?:H\d{0,2})?\((?:Me|Et|Ph|CH3)\)\d?/g, '·');
  const before = /^\[?[A-Z][a-z]?(?=\(?(?:Me|Et|Ph|CH3))|[\d)·]|Cl|Br/g, alkyl = /\(?(?:Me|Et|Ph|CH3)(?![a-z])\)?(\d?)/y;
  let count = 0;
  while (before.exec(f)) {
    let run = 0;
    alkyl.lastIndex = before.lastIndex;
    for (let m = alkyl.exec(f); m; m = alkyl.exec(f)) { before.lastIndex = alkyl.lastIndex; run += Number(m[1] || 1); }
    // (not the Me2 of an Me2NH, an Me2S, an Me2PhP or an Me2AsMe)
    if (!/^(?:[NOPS\d]|As)/.test(f.slice(before.lastIndex, before.lastIndex + 2))) count += run;
  }
  return count;
}

/** A carboxylate or sulfonate written in another way than those of BRIDGING: [1] how many. */
const ACID = /(?:O(?:Ts|Ms)|(?:O2C|OCO)(?:CH3|CF3|Me|Ph|tBu)|TFA|O2CH(?=[)\]])|(?:Ac|Piv|Bz|Tf|Ts|Ms)O(?=[)\]\d])|(?:CH3|CF3|Me|Ph|tBu|\(H)C(?:O2|OO)(?=\)))(?![a-z])\)?(\d*)/g;
/** An acid or its ester given to a metal whole, which has no charge: the (HOAc)2 of [PdCl2(HOAc)2]. */
const WHOLE_ACID = /\((?:(?:H|D|Me|CD3|Et|[in]Pr|[nt]Bu|Ph|Bn)(?:O(?:Ac|Piv|Tf|Bz|Ts|Ms)|O2CH|TFA)|H(?:TsO|MsO|TfO)|H\(TFA\)|(?:H|Me|CH3|CF3|Et|Ph|tBu)(?:COOH|CO2H)|(?:H|Me|Et)O2C(?:Me|CH3|CF3|Et|Ph|tBu|H)|(?:Ac|Piv|Bz)O(?:H|Me|Et))\)\d*/g;
/**
 * Whether ammines, waters, pyridines and ethylenediamines (two places each) take four or more places of a complex: with a plus after its
 * brackets it is one metal's ion, [Co(NH3)4Cl]2+, [Cr(H2O)5Cl]2+ and [Co(en)2Cl]2+ (Housecroft and Sharpe, Inorganic Chemistry, 5th ed.,
 * 2018, chapter 21), not two units.
 */
export const manyAmmines = (formula: string): boolean =>
  [...formula.matchAll(/\((NH3|H2O|OH2|ND3|D2O|py|en)\)(\d?)/g)].reduce((t, m) => t + Number(m[2] || 1) * (m[1] === 'en' ? 2 : 1), 0) >= 4;

/**
 * Whether a bracket's formula is half of a metal dimer rather than a dianion: one or two of the groups that
 * bridge two metals (a halide, OH, an alkoxide, a carboxylate) beside other ligands, as in [Rh(cod)Cl]2 and
 * [Ir(cod)(OMe)]2, or a ring ligand such as Cp. [PtCl4]2- and [Si(cat)3]2- are dianions, and so is a complex whose
 * halides, OH, carboxylates and ligands such as cyanide or oxalate have four charges or more ([Fe(CN)5Cl]3-, [PtCl2(C2O4)]2-,
 * [PtCl2Br2]2-, [PtMe2Cl2]2-), one with Cp and two of the latter ([CpFe(CN)2]2-), with Cp2 and two of any ([Cp2TiCl2]2-) or with Cp on a metal of group 8 or later and three halides, one with nothing but three halides
 * ([CuCl2Br]2-), one of a metal of groups 11 and 12 but gold with three, acac counted ([Cu(acac)Cl2]2-), one with a count on its metal, a dimer already ([Rh2(OAc)4Cl2]2-),
 * a ring with no metal ([C5H5]2-) and a boron cluster ([B12H11OH]2-).
 */
export function dimerUnit(formula: string): boolean {
  if (CARBONYL_DIMER.test(formula)) return true;
  formula = formula.replace(WHOLE_ACID, '');
  const metals = [...formula.matchAll(/([A-Z][a-z]?)(\d*)/g)].filter((m) => isMetal(SYMBOLS.indexOf(m[1])) && !/^(?:Ac|Pr|Np|Am|Cm|Pm|Es|No)$/.test(m[1]));
  if (metals.length === 1 && Number(metals[0][2]) > 1) return false;
  // (water is no OH, and a fluorine of C6F5, CF3 or PF3 is no fluoride, but on a P or B that is the ion's own: PF4Cl2, BF2Cl2)
  const f = formula.replace(/\(OH2\)/g, '').replace(metals.length ? /[CPB]\d{0,2}F\d{0,2}/g : /C\d{0,2}F\d{0,2}/g, '');
  const groups = [...f.matchAll(BRIDGING)].map((m) => ({ name: m[1], n: Number(m[2] || 1) }));
  const ions = [...f.matchAll(ION_LIGAND)].reduce((t, m) => t + Number(m[2] || 1) * (m[1] ? 2 : 1), 0);
  const halides = groups.filter((g) => !/^O(?:Me|Et|iPr|tBu)/.test(g.name)).reduce((t, g) => t + g.n, 0) + [...f.matchAll(/F(?![a-z])\)?(\d*)/g)].reduce((t, m) => t + Number(m[1] || 1), 0);
  const charges = halides + ions;
  // (the F of a TFA is among the halides above, one for each place it is written: what its number adds to that)
  const tfas = [...f.matchAll(/TFA(?![a-z])\)?(\d*)/g)], more = tfas.reduce((t, m) => t + Number(m[1] || 1) - 1, 0);
  // (an alkyl or aryl on the metal has a charge as a halide has, [PtMe2Cl2]2-; not the methyls of a PMe2Ph, a C6Me6 or an Me2NH, nor the three of the tetramer [PtMe3I]4)
  const alkyls = metalAlkyls(f);
  // (a pyridine written as a formula, NC5H5 or C5H5N, is no ring ligand of this kind: [Ru(NC5H5)6]2+ is one metal's)
  const ring = f.replace(/NC5H5|C5H5N(?![a-z])/g, '');
  if (/Cp|cymene|allyl|C5H5|C5Me5|C3H5/.test(ring)) return !!metals.length && ions < 2 && !(charges + more > 2 && (groupNumber(SYMBOLS.indexOf(metals[0][1])) ?? 0) > 7) && !(charges + more > 1 && /Cp\*?2|\((?:C5H5|C5Me5|Cp\*?)\)2/.test(f));
  if (/B\d+H\d/.test(f)) return false;
  if (charges > 2 && metals.length && /^\[?[A-Z][a-z]?(?:\(?(?:F|Cl|Br|I)\)?\d*)+\]?$/.test(f.replace(/\]\d*$/, ']'))) return false;
  if (charges + more + (/acac/.test(f) ? 1 : 0) > 2 && /^(?:Cu|Ag|Zn|Cd|Hg)$/.test(metals[0]?.[1] ?? '')) return false;
  // (those beside a halide have charges too, [PdCl2(O2CMe)2]2-; alone they bridge, [Pd(O2CMe)2]2)
  const acids = halides ? [...formula.matchAll(ACID)].reduce((t, m) => t + Number(m[1] || 1), 0) : 0;
  // (nor are they counted twice, and an alkoxide or a hydride on the metal beside them has a charge too: [Pd(OMe)(TFA)3]2-, [PtHCl2(TFA)]2-; a thiolate is among the ions)
  const beside = tfas.length ? groups.filter((g) => /^O(?:Me|Et|iPr|tBu)/.test(g.name)).reduce((t, g) => t + g.n, 0) + [...f.matchAll(/\(O(?:Ph|Bn)\)(\d*)/g)].reduce((t, m) => t + Number(m[1] || 1), 0) + (/^\[?[A-Z][a-z]?H(?![a-z\d])/.test(f) ? 1 : 0) - tfas.length : 0;
  return charges + acids + beside + (alkyls === 3 && charges === 1 ? 0 : alkyls) < 4 && (groups.some((g) => g.n <= 2) || [...f.matchAll(ONE_THIOLATE)].length === 1 || (!charges && HYDRIDE_LAST.test(f)));
}

/** The bracket that closes just before `end` in `text`, whole: the [Cp*Fe] of [Cp*Fe]2- (looked for 200 characters back at most). */
function bracketBefore(text: string, end: number): string {
  let i = end - 1, depth = 0;
  do { if (text[i] === ']') depth++; else if (text[i] === '[') depth--; } while (depth > 0 && --i > end - 200 && i >= 0);
  return text.slice(Math.max(0, i), end);
}

/** Where the formula that ends at `at` starts: back to a space or the start of the text. A bracket that opens before the ion and closes after it is no part of it: (NO31-), [Fe3+], [Au25-], ((SO4)2-). */
function formulaStart(text: string, at: number): number {
  let s = at;
  for (let depth = 0; s > 0 && /[A-Za-z0-9()[\]]/.test(text[s - 1]); s--) {
    if (/[)\]]/.test(text[s - 1])) depth++;
    else if (/[([]/.test(text[s - 1]) && --depth < 0) break;
  }
  return s;
}

/**
 * How many digits before the sign at `sign` (typed just now) are the charge of an ion in square brackets, the 2 of [SO4]2-:
 * all of them, less those of a metal dimer, [Rh(cod)Cl]2-, or of a group that repeats, the 4 of CH3[CH2]4-CH3, whose
 * hyphen is a bond. 0 where it is no such sign.
 */
export function bracketCharge(text: string, sign: number): number {
  if (!/[+\-−–]/.test(text[sign] ?? '')) return 0;
  let at = sign;
  while (at > 0 && /\d/.test(text[at - 1])) at--;
  if (at === sign || text[at - 1] !== ']') return 0;
  // (a 1 counts no units: [Mn(CO)5]1-)
  if (text.slice(at, sign) === '1') return 1;
  const formula = bracketBefore(text, at);
  // (a carbonyl counts as a dimer only with a 2: [Mn(CO)5]3-)
  if (CARBONYL_DIMER.test(formula) && text.slice(at, sign) !== '2') return sign - at;
  // (nor is it a unit of a chain, bonded to what is before it or after its count)
  if (text[sign] !== '+' && organicUnit(formula) && organicAnion(formula, Number(text.slice(at, sign))) && !/[A-Za-z\d)\]\-−–]/.test(text[at - formula.length - 1] ?? '') && !/[A-Za-z([]/.test(text[sign + 1] ?? '')) return sign - at;
  return (dimerUnit(formula) && !(text[sign] === '+' && (CARBONYL_DIMER.test(formula) || (sign - at === 1 && manyAmmines(formula))))) || (text[sign] !== '+' && organicUnit(formula)) ? 0 : sign - at;
}

/**
 * Whether an organic bracket's formula is an ion of this charge, not a unit that repeats: as many carboxylates or sulfonates as charges,
 * [C6H4(CO2)2]2-, [CH2(COO)2]2- and [O2CC6H4CO2]2-, or cyclooctatetraene's dianion (Wayda, Cheng and Mukerji, J. Organomet. Chem. 1987, 330, C17).
 */
function organicAnion(formula: string, charge: number): boolean {
  if (charge < 2) return false;
  if (charge === 2 && /^\[?C8H8\]?$/.test(formula)) return true;
  // (none with its hydrogen or an ester's group after it, CO2H and CO2Me)
  return [...formula.matchAll(/\((?:CO2|COO|O2C|OOC|SO3|O3S)\)(\d*)|^\[?(?:O2C|OOC|O3S)|(?:CO2|COO|SO3)\]?$/g)].reduce((t, m) => t + Number(m[1] || 1), 0) === charge && !/(?:CO2|COO|SO3)(?:H|Me|Et|R|[a-z])/.test(formula);
}

/** Whether a bracket's formula is an organic group, which repeats, not an ion: a carbon with hydrogens or a group such as Me, and no metal ([CH2], [CH2CH2O], [SiMe2O]; not [SO4], [Fe(CN)6] or [PtMe4]). */
function organicUnit(formula: string): boolean {
  if (!/C\d{0,3}H|CD2|CF2|Me|Et|Pr|Bu|Ph|Bn/.test(formula)) return false;
  return ![...formula.matchAll(/[A-Z][a-z]?/g)].some((m) => isMetal(SYMBOLS.indexOf(m[0])));
}

/** Molecules of a solvent that end the bracket round an ion: "(H2O)]", "(H2O)2]". */
const SOLVATE = /^\((?:[HD]2O|HOD|NH3|CH3OH|CD3OD|MeOH|EtOH|CH3CN|MeCN)\)\d{0,2}\]/;
/**
 * The places of the digits and signs of the charges in `text` that are raised without being asked for
 * (labels of schemes and diagrams, converted ink): what Raise Charge Digits raises, less what is as
 * likely something else. Those are a bond or an arrow after a count (Fe2-μ-OH, Co2-(CO)8, [Rh(cod)Cl]2-(BINAP), TS23->INT23),
 * and a count of two digits of a cluster or an organic group (Au25-, Au38(SR)24-, C12F25-). What is in
 * brackets after a whole ion, (aq.), (0.1 M) or (H2O), is no bond: only a lone metal's count and a hyphen has one there.
 */
export function sureCharges(text: string): Set<number> {
  const out = new Set<number>();
  // (a number before an ion counts it, 2Fe3+, and the bracket round one ion is no part of it, (Fe3+))
  const t = uncounted(text).replace(/\((?=[A-Za-z0-9]{1,40}[+\-−][),;/])/g, ' ');
  const { edits } = readCharges(t, () => false);
  let run: number[] = [];
  for (const { start: i } of edits) {
    run.push(i);
    if (/\d/.test(t[i])) continue;
    const ion = run;
    run = [];
    let from = i;
    while (from > 0 && /\d/.test(t[from - 1])) from--;
    const word = formulaStart(t, from);
    const formula = t.slice(word, from), symbols = formulaSymbols(formula) ?? [], last = symbols[symbols.length - 1], count = t.slice(from, i);
    // (TS23- and INT23-: the number of a transition state or an intermediate, not tritium's)
    if (symbols.includes('T') && !/TFA/.test(formula)) continue;
    // (a plus is never a bond)
    const next = t.slice(i + 1, i + 3);
    if (t[i] !== '+' && (/^(?:>|\(?[\u0370-\u03ff\u00b5])/.test(next) || (count.length === 1 && !formula.endsWith(']') && /^(?:\[|\([A-Z[])/.test(next)))) continue;
    // (nor inside a bracket that goes on after it, [Rh2-(cod)2], but with its state, [SO42-(aq)], or the solvent that ends a whole ion with no metal, [SO42-(H2O)]; not [CH3O(CH2CH2O)24-(CH2)3NH2])
    if (t[i] !== '+' && t[word - 1] === '[' && /^[([]/.test(next) && !STATE.test(t.slice(i + 1, i + 40)) && (count.length < 2 || formula.endsWith(')') || !SOLVATE.test(t.slice(i + 1, i + 20)) || symbols.length < 2 || symbols.some((x) => isMetal(elementNumber(x) ?? 0)))) continue;
    // (nor is the 2 of a metal dimer with a dash after it, [Rh(cod)Cl]2-(BINAP), as in the text over arrows)
    if (t[i] !== '+' && /^[24]$/.test(count) && t[from - 1] === ']' && dimerUnit(bracketBefore(t, from))) continue;
    if (count.length >= 2 && !formula.endsWith(']')) {
      // (of one element, only what is always written so: Hg22+, and the likes of O22-, S42- and C22-; Au25-, Bi95+ and P25- can't be told)
      if (elementNumber(formula) !== undefined && !(formula === 'Hg' ? count === '22' : NON_METALS.has(formula) && formula !== 'B' && count.length === 2 && count[1] === '2')) continue;
      if (count.length === 2 && symbols.length > 1 && ((symbols.includes('C') && MANY.has(last)) || (formula.endsWith(')') && /[a-z]\d{2}/.test(formula)))) continue;
    }
    for (const k of ion) out.add(k);
  }
  return out;
}

/** `text` with the numbers before formulas, which count them (2Fe3+), blanked. */
const uncounted = (text: string): string => text.replace(/(^|[\s(+,;/])(\d+)(?=[A-Z[(])/g, (_, before: string, n: string) => before + ' '.repeat(n.length));

/**
 * The ions in `text` whose digit could be a count or the charge, and where that digit and the sign are, which converted
 * ink draws as they were written: those Raise Charge Digits leaves, less the ones whose digits are surely the count
 * (C12H25+, C12H22O11+), and the clusters of one element that sureCharges leaves (Au25-, Ag44-; not a name with a hyphen, "P123- templated").
 */
export function ionsAsTyped(text: string): { start: number; end: number; text: string }[] {
  const t = uncounted(text), sure = sureCharges(text), { edits, unsure } = readCharges(t, () => false);
  const out = unsure.filter((u) => !u.organic && !/[A-Za-z)]11.$/.test(u.text)).map(({ start, end, text: ion }) => ({ start, end, text: ion }));
  for (const { start: at } of edits) {
    if (/\d/.test(t[at]) || sure.has(at) || (t[at] !== '+' && /^(?:[>([]| [a-z])/.test(t.slice(at + 1, at + 3)))) continue;
    let from = at;
    while (from > 0 && /\d/.test(t[from - 1])) from--;
    const element = [2, 1].find((n) => from >= n && elementNumber(t.slice(from - n, from)) !== undefined && !/[A-Za-z0-9)\]]/.test(t[from - n - 1] ?? ''));
    if (element && at - from > 1) out.push({ start: from, end: at + 1, text: t.slice(from - element, at + 1) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Where the sign of an ion that Raise Charge Digits leaves as typed is: the sign of C12F25-, NO31-
 * or VO2+, whose digits may be its count or its charge. What draws a label reads it as it was
 * written there, and never raises that sign on its own.
 */
export function leftAsTyped(text: string): Set<number> {
  return new Set(readCharges(text, () => false).unsure.map((u) => u.end - 1));
}

/**
 * The changes Raise Charge Digits makes to `text` between `from` and `to`: each charge's digits and
 * sign raised, where `isUp(i)` says whether character i already sits raised (it is then left as it
 * is), and `isDown(i)` whether someone lowered it by hand (not formula style). Sets chargeNote to the reason when it leaves an ion it can't read.
 */
export function chargeDigitEdits(text: string, isUp: (i: number) => boolean, from = 0, to = text.length, isDown: (i: number) => boolean = () => false): FixEdit[] {
  const { edits, unsure } = readCharges(text, isUp, from, to, isDown);
  chargeNote.text = leftNote(unsure.map((u) => u.text));
  return edits;
}

/** An ion left as typed: its text, where its last digits and sign are, and whether it is of C, H, D and T alone. */
interface Unsure { start: number; end: number; text: string; organic: boolean }

/** The state of an ion written after it: (aq), (s), (solv.), (aq, 1 M); not a ligand, whose number or bond comes after it, (l)2. */
const STATE = /^\((?:aq|s|l|g|am|cr|ads|conc|dil|sln|sol|solv)\.?(?:,[^()]{0,24})?\)(?![\dA-Za-z\-−–])/;
/** Whether the count at `at` is of a metal, the Fe of Fe2, or of a group in brackets, (CpFe)2. */
function metalBefore(text: string, at: number): boolean {
  if (text[at - 1] === ')') return true;
  const symbol = /[A-Z][a-z]?$/.exec(text.slice(Math.max(0, at - 2), at))?.[0];
  return !!symbol && isMetal(elementNumber(symbol) ?? 0);
}

/** Whether a formula is one metal's symbol and nothing else: a digit after it may count it, as in Rh2. */
const loneMetal = (formula: string): boolean => elementNumber(formula) !== undefined && !NON_METALS.has(formula);

/** What chargeDigitEdits changes, and the ions it leaves; nothing is said. */
function readCharges(text: string, isUp: (i: number) => boolean, from = 0, to = text.length, isDown: (i: number) => boolean = () => false): { edits: FixEdit[]; unsure: Unsure[] } {
  const out: FixEdit[] = [], unsure: Unsure[] = [];
  const raise = (i: number) => { if (!isUp(i)) out.push({ start: i, end: i + 1, pos: 'sup' }); };
  for (const m of text.matchAll(/(\d+)([+\-−–])(?![A-Za-z0-9])/g)) {
    const at = m.index!, digits = m[1];
    const sign = at + digits.length;
    if (sign < from || sign >= to) continue;
    // (a hyphen before a Greek letter joins a bridging ligand, or one bonded by several atoms, to the metals counted before it: [Fe2-μ-OH], Fe2-(μ-O))
    if (m[2] !== '+' && /^[([{]*[\u0370-\u03ff\u00b5]/.test(text.slice(sign + 1, sign + 5)) && metalBefore(text, at)) continue;
    const prev = text[at - 1];
    if (prev === undefined) continue;
    let n = 0;
    if (prev === ']') n = digits.length;
    else if (prev === ')' || /[A-Za-z]/.test(prev)) {
      const formula = text.slice(formulaStart(text, at), at);
      const symbols = formulaSymbols(formula);
      const leave = () => unsure.push({ start: at, end: sign + 1, text: formula + digits + m[2], organic: symbols!.length > 1 && symbols!.every((x) => /^[CHDT]$/.test(x)) });
      if (!symbols?.length || symbols.some((x) => elementNumber(x) === undefined && x !== 'Py' && !FORMULA_GROUP_NAMES.includes(x))) continue;
      if (digits.length >= 2) {
        // carbon clusters/fullerenes (C78+, C84+) and C/H/D/T organic ions (C12H25+, C6H13+)
        // commonly have multi-digit counts; only acetylide C22- is raised automatically
        if (symbols.every((x) => x === 'C' || x === 'H' || x === 'D' || x === 'T') && !(formula === 'C' && digits === '22' && m[2] !== '+')) {
          leave();
          continue;
        }
        // (a last digit of 1: by the Red Book part of the count, a charge of 1 not being written, so
        // C12H22O11+ is a count of 11 and a charge of 1; but NO31- may be typed meaning a charge of
        // 1-, so it is left as typed and said, not raised)
        if (digits.endsWith('1')) { leave(); continue; }
        // (12 to 19: the 1 can't be a count on its own, so both digits are the count and the charge is 1)
        n = digits.length === 2 && digits[0] === '1' ? 0 : 1;
      }
      // (a metal and one O with a lone digit and a + sign: an oxo cation, VO²⁺ or VO₂⁺, TiO²⁺ or TiO₂⁺)
      else if (m[2] === '+' && symbols.length === 2 && formula === symbols.join('') && symbols[1] === 'O' && !NON_METALS.has(symbols[0])) { leave(); continue; }
      // (one group in brackets and nothing else, (SO4)2-: two of it, or its charge)
      else if (/^\([^()]*\)$/.test(formula) && symbols.length > 1) { leave(); continue; }
      else if (prev === ')' || symbols.length > 1 || formula !== symbols[0]) n = 0;
      // (nor a group alone, Boc2+ or Ph2+: no ion of one group has a charge of two, so the digit may count them)
      else if (formula === 'O' && digits === '2' && m[2] !== '+') n = isDown(at) ? 0 : 1;
      else if (NON_METALS.has(formula) || elementNumber(formula) === undefined) { leave(); continue; }
      else n = 1;
    } else continue;
    // (with a ligand or a bridge right after it, a count and a bond: [Rh2-(cod)2], Rh2-(cod)2, [Rh2-μ-Cl2], a cluster's
    // Au25-(SR)18, and the 2 of a dimer in brackets, [Rh(cod)Cl]2-(BINAP))
    if (n && m[2] !== '+' && /^[([{\u0370-\u03ff\u00b5]/.test(text.slice(sign + 1, sign + 2)) && !STATE.test(text.slice(sign + 1, sign + 40))
      && (loneMetal(text.slice(formulaStart(text, at), at)) || (/^[24]$/.test(digits) && text[at - 1] === ']' && dimerUnit(bracketBefore(text, at))))) continue;
    if (n === 0 || /^0+$/.test(digits.slice(digits.length - n)) || digits[digits.length - n] === '0') continue;
    for (let i = sign - n; i < sign; i++) if (i >= from) raise(i);
    raise(sign);
  }
  return { edits: out, unsure };
}
