// The rows of a reaction step's Stoichiometry Table (Insert ▸ Schemes ▸ Stoichiometry Table),
// from the step's members: each species on a row of its own. Reagents written together over or
// under the arrow ("NaBH4 (1.5 equiv), MeOH, 0 °C") are a row each, with the equivalents or
// molarity written beside them; the temperature, time and atmosphere, and the yield or ee of the
// arrow's Results line, are gathered as Conditions
// (one line under the table, not a row of it).
// Separate molecules drawn as one starting material or product are a row each (a salt's ions
// stay together). Text set to Plain is listed but not read as a compound. The formulas and
// weights come from the chemistry engine (`analyze`), asked once for every row.

import type { Atom, Doc } from '../model';
import { drawnOutMolfile, toMolfile } from './molfile';
import { chargedWithRepeats, chargeWithRepeats, chemText, ionCharge, ionWithCount, NO_REAGENT, readReagent, typedIonCharge, withoutPhase, type StepMember } from './species';
import { afterStrength, hasOddNumber, saysBareStrength, isConcentrationAlone, isCondition, isNumberAlone, isPlainNote, isStepResult, isStrengthAlone, reagentPieces, saysPercent, saysStrength, strength, type ReagentPiece, type StoichRow } from './stoichiometry';
import { isSolventName } from './nmr/solvents';
import { genericNamesOf } from './markush';
import { isPolymer } from './polymer-smiles';
import { REPEAT_COUNT_MAX, visibleRepeatGroups, withoutIons } from './polymer';
import { hasWildcard } from './formula';

/** A reagent's strength as its row keeps it: read, or one beside it or in its name ("H2O2 (30%)", "conc. HCl") that the table asks about. */
function strengthOf(p: ReagentPiece): Partial<StoichRow> {
  const inside = /\(([^()]*)\)$/.exec(p.name)?.[1];
  const percent = p.percent ?? (p.conc === undefined && (saysStrength(p.name) || (!!inside && hasOddNumber(inside))) ? p.name : undefined);
  return p.purity !== undefined ? { purity: p.purity } : percent ? { percent } : {};
}

/** A starting material's strength as its text says it, beside its name or after a comma ("NaOH (1 equiv), 50 wt%"). */
function beside(pieces: readonly ReagentPiece[], role: string): Partial<StoichRow> {
  // (a percentage in its name may be its yield, "1 (92%)")
  const own = strengthOf({ ...pieces[0], name: saysPercent(pieces[0].name) ? '' : pieces[0].name }), after = pieces.slice(1).find((p) => isStrengthAlone(p.name, p.equiv !== undefined, [pieces[0].name]) || (isStepResult(p.name) && hasOddNumber(p.name)));
  const unknown = after || own.percent ? undefined : unknownBeside(pieces[0], role);
  return unknown ? { percent: unknown } : after && own.purity === undefined && pieces[0].conc === undefined ? { percent: after.name, ...own } : own;
}

/** Words that say how much of a reagent there is, or in what form: one in brackets after them is what they are about. */
const OF_A_REAGENT = /^(?:cat|excess|aq|aqueous|sat|saturated|conc|dilute|dry|anhydrous|neat|buffer(?:ed)?)\b/i;

/** Whether a text over an arrow names no reagent: "MW (150 W)" and "excess" don't, "excess (MeOH)" and "neat (MeOH, 0 °C)" do. */
function namesNoReagent(name: string): boolean {
  const [, word, inside] = /^(.*?)(?: ?\(([^()]*)\))?$/s.exec(name)!;
  if (!NO_REAGENT.test(word)) return false;
  // ("HCl, 0 °C" names one; "reflux, 2 h", "pH 7" and "argon" don't)
  const none = (x: string): boolean => !x.trim() || isCondition(x.trim()) || NO_REAGENT.test(x.trim());
  return (inside ?? '').split(/[,;]/).every(none) || !(OF_A_REAGENT.test(word) || readReagent(inside));
}

/** Whether a name is a solvent reactions are run in. */
const isReactionSolvent = (name: string): boolean => isSolventName(name.trim()) || /^(?:1,[24]-)?(?:dioxane|DCE|DME|DMA|NMP|MTBE|TBME|CPME|PhMe|PhH|PhF|PhCl|PhCF3|MeCN|[in]-?PrOH|t-?BuOH|HFIP|TFE|xylenes?|2-?MeTHF|DMPU|HMPA|(?:di)?glyme|MeNO2|EtOAc|AcOH)$/i.test(name.trim());

/** A text without its amounts, "2 mmol" or "1.2 equiv.", and the brackets and commas they leave at its ends. */
const withoutAmounts = (text: string): string => {
  const t = text.slice(0, 300).replace(/(?:\d+(?:[.,]\d+)?|[.,]\d+) ?(?:(?:equiv(?:alents?|s)?|eq)\b\.?|mol ?%|(?:[mµμ]?mol|[mµμ]?g|[mµμ]?L)\b(?! ?\/))/gi, '');
  return t === text ? text : t.replace(/[()[\],;]/g, ' ').replace(/ {1,300}/g, ' ').trim();
};
/** Whether a text is only amounts, "1 equiv" on the line below its reagent: no reagent of its own. */
const isAmountAlone = (text: string): boolean => /\d/.test(text) && !/[^\s.]/.test(withoutAmounts(text));
/** Whether a text that names no compound says a strength, in words or by a number that is no ordinary one of a step. */
const isStrengthSaid = (text: string): boolean => saysStrength(text) || hasOddNumber(text);

/** Whether a name is a solvent that reagents are sold or made up in. */
const isSolutionSolvent = (name: string): boolean => isReactionSolvent(name) || /^(?:Et2O|(?:diethyl )?ether|H2O|water|brine|DCM|CH2Cl2|CHCl3|IPA|(?:n-|[12]-|iso)?propanol|butanol|[a-z-]*(?:pentane|hexane|heptane|octane)s?)$/i.test(name.trim().replace(/₂/g, '2'));
/** Whether a text names only solvents once its numbers and the words a solution is said with are off: "in Et2O (3 M)", "25 wt%/MeOH", "solution in THF". */
function namesSolventsOnly(text: string, isOne = false): boolean {
  const t = text.slice(0, 120).replace(/[–−-]?\d+(?:[.,]\d+)?(?: ?[–-] ?\d+(?:[.,]\d+)?)? ?(?:(?:wt\.? ?)?%|° ?C|[mµμ]?M(?![A-Za-z])|N(?![A-Za-z\d])|mol ?\/ ?L|(?:h|min)(?![A-Za-z]))/g, ' ')
    .replace(/[();]|,(?!\d)/g, ' ');
  const names = t.split('/').map((x) => x.split(/\s+/).filter((w) => w && !/^(?:wt|an?|the|as|at|in|from|of|under|ar|argon|n2|nitrogen|atmosphere|added|over|dropwise|stock|solution|soln\.?|dissolved|aq\.?|w|v)$/i.test(w)).join(' ')).filter(Boolean);
  return names.length > 0 && (!isOne || names.length === 1) && names.every(isSolutionSolvent);
}
/** Whether a text is a strength and the one solvent it is in, of a reagent written elsewhere. "aq. MeOH", "95% EtOH" and "5% MeOH in DCM" are solvents. */
const isSolutionAlone = (text: string): boolean => isStrengthSaid(text) && (/(?:^|[\s(])(?:in|from|solution|soln|dissolved)(?=[\s.,;)]|$)/i.test(text) || /%\s?\//.test(text)) && namesSolventsOnly(text, !/^\(?in\s/i.test(text));
/**
 * What a reagent's brackets say beside its amount that is not known to be no strength: "in hexanes", "technical"; not "cat.", "dropwise" or another name of it.
 * Of a starting material only a solvent or an oil is one: its brackets often hold words of the writer's own.
 */
const unknownBeside = (p: ReagentPiece, role: string): string | undefined => {
  if (p.conc !== undefined || p.purity !== undefined || p.percent) return undefined;
  return p.others?.filter((x) => namesSolventsOnly(x) || /^(?:in )?oil$/i.test(x) || (role !== 'Starting material' && !isPlainNote(x) && !readReagent(x))).join(', ') || undefined;
};

/**
 * Whether a strength in a text over an arrow is of no compound that the text names: 'none' where it names none ("30% aq.", "conc. dropwise at 0 °C"), 'maybe'
 * where a word may be one ("sat. rochelle salt", "added as an aq. solution"), 'named' where there is no strength, or one written with its reagent ("1 M HCl").
 */
function looseStrength(p: ReagentPiece, isUnread: boolean, names: readonly string[]): 'none' | 'maybe' | 'named' {
  // ("5 (1.2 equiv)" is compound 5)
  if (/^\d+[a-z]?$/.test(p.name) || strength(p.name) === 'named') return 'named';
  // ("NaH, 1.2 equiv (60%)", "HCl, 1 equivalent (1 M)", "(50 wt%, 2 mmol)": an amount and a strength, of no compound named there)
  const text = p.text ?? p.name, rest = withoutAmounts(text);
  // (a percentage and a mass are a yield, "85% (1.2 g)")
  const isYield = /^[^A-Za-z]*%$/.test(rest) && !/eq|mol ?%/i.test(text);
  if (rest !== text && !isYield && isStrengthSaid(text) && (isStrengthAlone(rest, true) || isConcentrationAlone(rest) || (isStrengthSaid(rest) && afterStrength(rest) === 'none'))) return 'none';
  if (isUnread && p.equiv === undefined && isSolutionAlone(text)) return 'none';
  if (isStrengthAlone(p.name, p.equiv !== undefined, names) || strength(p.name) === 'bare' || isConcentrationAlone(p.name) || (!isStepResult(p.name) && isNumberAlone(p.name))) return 'none';
  if (!isUnread) return 'named';
  const isNone = isCondition(p.name) || isStepResult(p.name) || namesNoReagent(p.name);
  if (isNone) return hasOddNumber(p.name) || saysBareStrength(p.name) || !!p.percent || (p.conc !== undefined && saysPercent(p.name)) ? 'none' : 'named';
  return saysBareStrength(p.name) || (saysStrength(p.name) && hasOddNumber(p.name)) ? afterStrength(p.name) : 'named';
}

/** What the chemistry engine says of each structure asked about (in order): its formula and weight, or an error. */
export type StoichAnalyze = (mols: { molblock: string; map: number[] }[]) => Promise<{ results: ({ formula: string; mw: number; smiles?: string; props?: { unknownAtoms?: boolean }; error?: string } | undefined)[] } | null>;

/** The charge a label ends with in raised signs, NMe3⁺ or SO3⁻, on a group of a larger structure too (ionCharge reads the signs on the line). */
function raisedCharge(a: Atom): number {
  const m = a.label && !a.group ? /([²³⁴⁵⁶⁷⁸⁹]?)([⁺⁻])$/.exec(a.label.trim()) : null;
  return m ? (m[2] === '⁺' ? 1 : -1) * (m[1] ? '²³⁴⁵⁶⁷⁸⁹'.indexOf(m[1]) + 2 : 1) : 0;
}

export async function stoichRows(doc: Doc, members: readonly StepMember[], analyze: StoichAnalyze): Promise<StoichRow[]> {
  const rows: StoichRow[] = [];
  const mols: { molblock: string; map: number[] }[] = [];
  const at: number[] = [];
  const conditions: string[] = [];
  // rows drawn with an R group or an element list stand for several compounds: the engine weighs
  // only their core, so they get no formula or weight (left for the person to type)
  // (the molfile's own wildcard atoms, an unlabeled * too, or a label the drawing reads as generic)
  // (and one with a numbered repeat group too large to draw out: its molfile is one unit of it)
  const left = new Set<StoichRow>(), noCount = new Set<StoichRow>();
  // (a repeat group with no count, [CH2]n, is as many units as the person wrote: one unit's formula and weight
  // would be another compound's, so such a structure is weighed no more than a numbered group too large to draw out)
  const groups = visibleRepeatGroups(doc), counted = withoutIons(groups), numbered = counted.filter((g) => g.count !== null && g.count <= REPEAT_COUNT_MAX);
  const read = (row: StoichRow, ex: { molblock: string; map: number[]; generic?: unknown[]; repeatLeft?: boolean }, atoms: Iterable<number> = []) => {
    if (ex.generic?.length || genericNamesOf(doc, atoms).length) row.generic = true;
    if (ex.repeatLeft) { row.generic = true; left.add(row); }
    else if (isPolymer(atoms, groups)) { row.generic = true; noCount.add(row); }
    at.push(rows.length); mols.push({ molblock: ex.molblock, map: ex.map }); rows.push(row);
  };
  // (the strengths at the arrow that no reagent is written with: whose each is isn't worked out, so every reagent with none of its own is asked about)
  const loose: string[] = [];
  for (const w of members) {
    // (as chemistry reads text boxes: a 4 set as subscript and 2− raised make SO₄²⁻, not SO42−)
    const name = w.cap ? chemText(w.cap.runs).trim() : '';
    if (w.role === 'Conditions') {
      // (the arrow's Results line, "85%, 96% ee", names no reagent: kept as text with the conditions,
      // as stepMembers says)
      if (w.cap?.results) { const text = name.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean).join(', '); if (text) conditions.push(text); continue; }
      let isYieldSaid = false, isAfterSolvent = false;
      const pieces = reagentPieces(name, true), names = pieces.map((p) => p.name);
      for (const [k, piece] of pieces.entries()) {
        // (brackets alone, "(30% aq., 5 equiv)" below "H2O2")
        if (!piece.name) { const text = piece.text ?? ''; if (isStrengthSaid(text)) loose.push(text); conditions.push(text); continue; }
        // (what follows a phase is about that species: "H2 (g) at 1 atm" is hydrogen, not a pressure)
        const bare = withoutPhase(piece.name);
        // ("2 Cl−" is two equivalents of chloride, and "2 K+" two of potassium, no temperature)
        const counted = w.cap?.chem === false ? null : ionWithCount(bare);
        // ("HCl", then "37%, 2 equiv": no yield stands before an amount)
        if (/^[<>≥≤~≈]?\s?\d+(?:[.,]\d+)?\s?%$/.test(piece.text ?? '') && isAmountAlone(pieces[k + 1]?.text ?? '')) { loose.push(piece.text!); conditions.push(piece.text!); continue; }
        // (a purity after a yield is the product's, "85% yield, 98% purity")
        if (isYieldSaid && /\b(?:purity|pure|assay)\b/i.test(piece.name) && saysPercent(piece.name) && piece.equiv === undefined) { conditions.push(piece.name); continue; }
        isYieldSaid ||= isStepResult(piece.name) && !hasOddNumber(piece.name);
        // ("THF, 0 °C, 0.1 M" and "dioxane/water, 0.1 M" are the mixture's concentration)
        if (isAfterSolvent && /^(?:\d+(?:[.,]\d+)?|[.,]\d+) ?m?M$/.test(piece.text ?? '')) { conditions.push(piece.name); continue; }
        const sp = w.cap?.chem === false ? null : readReagent(piece.name) ?? counted?.ion;
        const isNone = (!counted && isCondition(bare)) || isAmountAlone(piece.text ?? '') || isStepResult(piece.name) || (!sp && piece.equiv === undefined && piece.conc === undefined && namesNoReagent(piece.name));
        const whose = counted ? 'named' : looseStrength(piece, isNone || !sp, names);
        if (whose !== 'named') loose.push(piece.text ?? piece.name);
        if (whose === 'none') { conditions.push(piece.text ?? piece.name); continue; }
        // (nor is "MW", "sealed tube" or "quant." a reagent; N2, which may be one, is)
        if (isNone) { conditions.push(piece.name); continue; }
        isYieldSaid = false;
        isAfterSolvent = piece.name.replace(/\([^()]*\)$/, '').split('/').every(isReactionSolvent);
        const row: StoichRow = { role: 'Reagent', name: piece.name, ...(piece.equiv !== undefined ? { equiv: piece.equiv } : {}), ...(piece.conc ? { conc: piece.conc } : {}), ...strengthOf(piece) };
        const unknown = row.percent ? undefined : unknownBeside(piece, 'Reagent');
        if (unknown) row.percent = unknown;
        if (!sp) { rows.push(row); continue; }
        if (counted && row.equiv === undefined) row.equiv = counted.n;
        if (sp.equivNote) row.equivNote = sp.equivNote;
        read(row, toMolfile(doc, [], piece.name, { species: [{ graph: sp.graph, x: 0, y: 0 }] }));
      }
      continue;
    }
    // separate molecules drawn together are a row each; ions (a salt) stay as one
    const frags: number[][] = [];
    if (!w.species.length) {
      const mine = new Set(w.atoms), seen = new Set<number>();
      for (const id of w.atoms) {
        if (seen.has(id) || !doc.atoms.has(id)) continue;
        const f = [...doc.fragmentOf(id)].filter((a) => mine.has(a));
        for (const a of f) seen.add(a);
        frags.push(f);
      }
    }
    // (a fragment with a net charge, its atoms' or a label's own, NMe3+, is an ion; a nitro group's or an azide's N⁺ and O⁻ or N⁻ add up
    // to none, so a neutral molecule drawn that way is still a molecule of its own)
    // (with each unit of a numbered repeat group counted: a CO₂⁻ and a [CH2CH2NH2⁺]3 are an ion, though they cancel as drawn)
    // (a group with no such number is an ion only beside one of the other sign: [CH2CH(NH3⁺)]n with its Cl⁻, not a polymer's betaine beside a solvent)
    const own = (a: Atom) => ionCharge(a, doc) || typedIonCharge(a) || raisedCharge(a);
    const open = frags.filter((f) => chargedWithRepeats(doc, f, counted, own));
    const signs = new Set(open.map((f) => Math.sign(chargeWithRepeats(doc, f, counted, own))));
    const charged = signs.size > 1 || open.some((f) => chargedWithRepeats(doc, f, numbered, own));
    if (frags.length > 1 && !charged) {
      // (each numbered repeat group drawn out: CH3-[CH2]4-CH3 is hexane, not the propane drawn)
      for (const f of frags) read({ role: w.role, name: '' }, drawnOutMolfile(doc, f), f);
      continue;
    }
    // (read as the step's members are, a list number left off: "1. Oxone")
    // (brackets alone on the line below its name, "NaOH" and "(50 wt%, 1 equiv)", are a strength beside it here too)
    const all = reagentPieces(name, true), pieces = all.filter((p) => p.name), apart = all.find((p) => !p.name && isStrengthSaid(p.text ?? ''))?.text;
    if (apart && w.role !== 'Starting material' && w.role !== 'Product') loose.push(apart);
    const one = pieces.length === 1 ? pieces[0].name : name;
    const equivNote = w.cap && w.cap.chem !== false ? readReagent(one)?.equivNote : undefined;
    read({ role: w.role, name, ...(equivNote ? { equivNote } : {}), ...(w.role !== 'Product' && pieces.length ? { ...(apart ? { percent: apart } : {}), ...beside(pieces, w.role) } : {}) }, drawnOutMolfile(doc, w.atoms, { species: w.species }), w.atoms);
  }
  if (loose.length) for (const row of rows) if (row.role === 'Reagent' && row.conc === undefined && row.purity === undefined) row.percent ??= loose.join(', ');
  // (at an arrow with no reagent, "30% (aq.)" stands for one)
  if (!rows.some((x) => x.role === 'Reagent')) for (const said of loose) if (strength(said) === 'bare') { conditions.splice(conditions.indexOf(said), 1); rows.push({ role: 'Reagent', name: said, percent: said }); }
  if (conditions.length) rows.push({ role: 'Conditions', name: conditions.join(', ') });
  const res = mols.length ? await analyze(mols).catch(() => null) : null;
  at.forEach((r, i) => {
    const row = rows[r];
    const one = res?.results[i];
    // (one the engine finds a wildcard atom in, *, however it was drawn, is generic too)
    if (one && !one.error && hasWildcard(one)) row.generic = true;
    if (row.generic) {
      const core = one && !one.error ? one.formula : '';
      if (!row.name) row.name = left.has(row) ? 'Structure with a repeat group that can\'t be drawn out' : noCount.has(row) ? 'Structure with a repeat group that has no count' : core ? `${core} (core only)` : 'Generic structure';
      return;
    }
    if (!one || one.error) return;
    Object.assign(row, { formula: one.formula, mw: one.mw });
    if (!row.name) row.name = one.formula;
  });
  return rows;
}
