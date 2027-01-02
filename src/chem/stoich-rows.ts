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
import { hasOddNumber, startsWithStrength, isConcentrationAlone, isCondition, isNumberAlone, isStepResult, isStrengthAlone, reagentPieces, saysPercent, saysStrength, strength, type ReagentPiece, type StoichRow } from './stoichiometry';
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
function beside(pieces: readonly ReagentPiece[]): Partial<StoichRow> {
  // (a percentage in its name may be its yield, "1 (92%)")
  const own = strengthOf({ ...pieces[0], name: saysPercent(pieces[0].name) ? '' : pieces[0].name }), after = pieces.slice(1).find((p) => isStrengthAlone(p.name, p.equiv !== undefined, [pieces[0].name]) || (isStepResult(p.name) && hasOddNumber(p.name)));
  return after && own.purity === undefined && pieces[0].conc === undefined ? { percent: after.name, ...own } : own;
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
  // (the boxes over and under an arrow as they are read, from top to bottom: "(30% aq., 5 equiv)" below "H2O2" is about it)
  const boxes = members.filter((w) => (w.role === 'Conditions' || w.role === 'Reagent') && w.cap), down = boxes.every((w) => Number.isFinite(w.cap!.y)) ? [...boxes].sort((a, b) => a.cap!.y - b.cap!.y) : boxes;
  const inOrder = members.map((w) => (boxes.includes(w) ? down[boxes.indexOf(w)] : w));
  for (const w of inOrder) {
    // (as chemistry reads text boxes: a 4 set as subscript and 2− raised make SO₄²⁻, not SO42−)
    const name = w.cap ? chemText(w.cap.runs).trim() : '';
    if (w.role === 'Conditions') {
      // (the arrow's Results line, "85%, 96% ee", names no reagent: kept as text with the conditions,
      // as stepMembers says)
      if (w.cap?.results) { const text = name.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean).join(', '); if (text) conditions.push(text); continue; }
      // (a strength after the reagent it is of, "H2O2, 30% (aq.)", is no second one)
      let named = false, isYieldSaid = false;
      const first = rows.length;
      // (a number that no row took and that is no ordinary one of a step, hasOddNumber, is asked about at the reagent before it, never dropped)
      const toConditions = (piece: ReagentPiece): void => {
        conditions.push(piece.name);
        const row = rows.filter((x) => x.role === 'Reagent').pop(), isAsked = hasOddNumber(piece.name) || startsWithStrength(piece.name) || !!piece.percent || (piece.conc !== undefined && saysPercent(piece.name));
        if (!row || !isAsked || row.conc !== undefined || row.purity !== undefined) return;
        row.percent ??= [piece.name, piece.percent, piece.conc && `${piece.conc} M`].filter(Boolean).join(', ');
        row.equiv ??= piece.equiv;
      };
      // (a box that starts with brackets, "(30% aq., 5 equiv)" below "H2O2", goes on about the reagent before it)
      const before = /^\([^()]*\)/.test(name) ? rows.filter((x) => x.role === 'Reagent').pop() : undefined;
      let pieces = reagentPieces(name);
      const joined = before ? reagentPieces(`${before.name} ${name}`) : [], on = joined.shift();
      if (before && on?.name === before.name && (on.equiv !== undefined || on.conc !== undefined || on.percent || on.purity !== undefined)) {
        pieces = joined;
        before.equiv ??= on.equiv;
        // ("(4 M in dioxane)" with no equivalents may be the whole mixture's: asked about)
        if (on.equiv !== undefined) before.conc ??= on.conc;
        else if (on.conc !== undefined) on.percent = /^\(([^()]*)\)/.exec(name)![1].trim();
        if (before.purity === undefined && !before.percent && before.conc === undefined) Object.assign(before, strengthOf({ ...on, name: '' }));
      }
      for (const piece of pieces) {
        // (what follows a phase is about that species: "H2 (g) at 1 atm" is hydrogen, not a pressure)
        const bare = withoutPhase(piece.name);
        // ("2 Cl−" is two equivalents of chloride, and "2 K+" two of potassium, no temperature)
        const counted = w.cap?.chem === false ? null : ionWithCount(bare);
        // ("NaH (1.2 equiv), 60% in mineral oil", "H2O2, 30% (aq., 5 equiv)": the strength of a reagent before it, and no row of its own.
        // Which of several is not said, so each is asked about)
        // (a purity after a yield is the product's, "85% yield, 98% purity")
        if (isYieldSaid && /\b(?:purity|pure|assay)\b/i.test(piece.name) && saysPercent(piece.name) && piece.equiv === undefined) { conditions.push(piece.name); continue; }
        isYieldSaid ||= isStepResult(piece.name) && !hasOddNumber(piece.name);
        const asked = named ? rows.slice(first) : rows.filter((x) => x.role === 'Reagent');
        if (asked.length && !counted && (isStrengthAlone(piece.name, piece.equiv !== undefined, asked.map((x) => x.name)) || strength(piece.name) === 'bare')) {
          for (const row of asked) if (row.purity === undefined && row.conc === undefined) row.percent ??= [piece.name, piece.percent].filter(Boolean).join(' ');
          asked[asked.length - 1].equiv ??= piece.equiv;
          conditions.push(piece.name);
          continue;
        }
        // ("HCl (2 equiv), 500 mM": of the reagent or the solvent just before it)
        if (!counted && (isConcentrationAlone(piece.name) || startsWithStrength(piece.name) || (isNumberAlone(piece.name) && !isCondition(bare) && !isStepResult(piece.name) && !strength(piece.name)))) {
          const row = rows.filter((x) => x.role === 'Reagent').pop();
          if (row && row.conc === undefined && row.purity === undefined) { row.percent ??= piece.name; row.equiv ??= piece.equiv; }
          conditions.push(piece.name);
          continue;
        }
        if ((!counted && isCondition(bare)) || isStepResult(piece.name)) { toConditions(piece); continue; }
        const sp = w.cap?.chem === false ? null : readReagent(piece.name) ?? counted?.ion;
        // (nor is "MW", "sealed tube" or "quant." a reagent; N2, which may be one, is)
        if (!sp && piece.equiv === undefined && piece.conc === undefined && namesNoReagent(piece.name)) { toConditions(piece); continue; }
        named = true;
        isYieldSaid = false;
        const row: StoichRow = { role: 'Reagent', name: piece.name, ...(piece.equiv !== undefined ? { equiv: piece.equiv } : {}), ...(piece.conc ? { conc: piece.conc } : {}), ...strengthOf(piece) };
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
    const pieces = reagentPieces(name), one = pieces.length === 1 ? pieces[0].name : name;
    const equivNote = w.cap && w.cap.chem !== false ? readReagent(one)?.equivNote : undefined;
    read({ role: w.role, name, ...(equivNote ? { equivNote } : {}), ...(w.role !== 'Product' && pieces.length ? beside(pieces) : {}) }, drawnOutMolfile(doc, w.atoms, { species: w.species }), w.atoms);
  }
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
