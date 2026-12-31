// The SMILES of structures given to an assistant (the Assistant pane, and Live Link's selected
// structures), each with the ions typed as text and grouped with it, so a salt isn't sent as its
// cation or anion alone; and which text boxes those are, so a structure drawn in place of one takes
// its typed ions' place too.

import { Doc, carryStereo, type Caption } from '../model';
import type { Measure } from '../editor/arrange';
import { isHidden } from '../live/visible';
import { withSharedStereo } from './copy-smiles';
import { drawnOutMolfile } from './molfile';
import { polymerForm, polymerNote, polymerSmiles, type PolymerForm, type PolymerSmiles } from './polymer-smiles';
import { plainMeasure } from './reaction';
import { groupsRound, visibleRepeatGroups, withoutIons } from './polymer';
import { captionSpecies, chargeWithRepeats, placeSpecies } from './species';

/**
 * The ions typed as text sent with each of these structures: those grouped with it (Format > Group),
 * each ion once. One grouped with several of them goes to a charged one, as the other SMILES exports
 * give it (structures() in src/cli/ops.ts): the first whose charge it still balances, else the first
 * of opposite charge, else the first charged (each unit of its repeat groups counted, chargeWithRepeats). A neutral structure takes none, nor is an ion hidden in
 * the Selection Pane sent: the person hid it.
 */
export function assistantIonsEach(doc: Doc, frags: readonly Iterable<number>[], m: Measure = plainMeasure(doc)): Caption[][] {
  const out = frags.map((): Caption[] => []);
  const charge: number[] = [], repeats = withoutIons(visibleRepeatGroups(doc));
  // (the charged structures in each group)
  const inGroup = new Map<number, number[]>();
  frags.forEach((f, i) => {
    const groups = new Set<number>();
    for (const id of f) {
      const a = doc.atoms.get(id);
      if (!a) continue;
      if (a.grp !== undefined) groups.add(a.grp);
    }
    const q = groups.size ? chargeWithRepeats(doc, f, repeats) : 0;
    charge.push(q);
    if (q) for (const g of groups) { const l = inGroup.get(g); if (l) l.push(i); else inGroup.set(g, [i]); }
  });
  if (!inGroup.size) return out;
  const left = [...charge];
  // (one typed inside a numbered repeat group of its structure is sent once for each unit)
  const units = (c: Caption, frag: ReadonlySet<number>): number => {
    const b = m.captionBox(c);
    return groupsRound(repeats, { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }).reduce((n, g) => (g.count !== null && g.inner.some((id) => frag.has(id)) ? n * g.count : n), 1);
  };
  for (const c of doc.captions.values()) {
    const at = c.grp === undefined || isHidden(c) ? undefined : inGroup.get(c.grp);
    const q = at && captionSpecies(doc, c, m)?.charge;
    if (!at || !q) continue;
    const to = at.find((i) => left[i] * q < 0) ?? at.find((i) => charge[i] * q < 0) ?? at[0];
    out[to].push(c);
    left[to] += q * (repeats.length ? units(c, new Set(frags[to])) : 1);
  }
  return out;
}

/** The drawing as it is now, kept while the engine reads (the one in the window may change meanwhile). */
function asItIs(doc: Doc): Doc {
  const out = new Doc();
  out.loadFrom(doc);
  out.textStyles = doc.textStyles;
  out.restoreContents(doc.contents());
  carryStereo(out, doc.stereo);
  return out;
}

/**
 * The SMILES sent for each structure, null for one that can't be sent: numbered repeat groups drawn
 * out (one too large to draw out has none, as Copy as SMILES gives none), with its and/or stereo
 * groups and Rac or Rel flag, so a racemate isn't sent as one enantiomer, and its typed ions
 * (assistantIonsEach). The ions are shared out among the structures that can be sent: one given to a
 * structure that then can't be written or read goes to another in its group. Everything is taken from
 * the drawing before the first wait. `parts`: the structures each set holds, when several are written
 * as one: the ions are shared out among those, as their charges may cancel in the set (an ammonium
 * beside a carboxylate, each with its own ion). `polymers` gets each polymer sent, by its SMILES.
 */
export async function assistantSmilesEach(doc: Doc, frags: readonly Iterable<number>[], toSmiles: (molblock: string) => Promise<string | null>, m: Measure = plainMeasure(doc), parts?: readonly (readonly Iterable<number>[])[], polymers?: Map<string, PolymerSmiles>): Promise<(string | null)[]> {
  const sets = frags.map((f) => [...f]);
  const members = parts ? parts.map((p) => p.map((f) => [...f])) : sets.map((f) => [f]);
  const ionsOf = (d: Doc, which: number[]): Caption[][] => {
    const each = assistantIonsEach(d, which.flatMap((i) => members[i]), m);
    let at = 0;
    return which.map((i) => each.slice(at, at += members[i].length).flat());
  };
  // (a polymer goes as one, with its repeat atoms said, never as the molecule one unit with its ends would be)
  const polymerOf = (d: Doc, i: number, ions: Caption[]): PolymerForm | null => polymerForm(d, sets[i], placeSpecies(d, ions, m));
  const write = (d: Doc, i: number, ions: Caption[]): string | null => {
    const ex = drawnOutMolfile(d, sets[i], { species: placeSpecies(d, ions, m), enhanced: true });
    return ex.generic.length || ex.repeatLeft ? null : ex.molblock;
  };
  const out: (string | null)[] = sets.map(() => null);
  let going = sets.map((_, i) => i).filter((i) => write(doc, i, []) !== null);
  let kept: Doc | null = null;
  const done = new Map<number, string>();
  for (;;) { // bounded: every pass but the last takes at least one structure out of `going`
    const d: Doc = kept ?? doc;
    const ions = ionsOf(d, going);
    // (only those not read yet, or whose ions changed)
    const todo = going.map((i, k) => ({ i, key: ions[k].map((c) => c.id).join(), ions: ions[k] })).filter((x) => done.get(x.i) !== x.key);
    const mols = todo.map((x) => write(d, x.i, x.ions));
    const forms = todo.map((x) => polymerOf(d, x.i, x.ions));
    // (kept only when an ion may have to go to another structure)
    if (!kept && ions.some((c) => c.length)) kept = asItIs(doc);
    const got = await Promise.all(mols.map(async (mb, k) => {
      const form = forms[k];
      if (mb === null) return null;
      if (!form) return toSmiles(mb).catch(() => null);
      const p = await polymerSmiles(form, toSmiles).catch(() => null);
      if (p) polymers?.set(p.smiles, p);
      return p?.smiles ?? null;
    }));
    todo.forEach((x, k) => { out[x.i] = got[k] || null; done.set(x.i, x.key); });
    const failed = new Set(todo.filter((x) => !out[x.i]).map((x) => x.i));
    going = going.filter((i) => !failed.has(i));
    // (nothing to share out again unless one that failed had ions)
    if (!todo.some((x) => failed.has(x.i) && x.ions.length)) return out;
  }
}

/**
 * The SMILES of structures for an assistant (assistantSmilesEach), those that share an and/or stereo
 * group as one SMILES, whose &1 covers them all, and how many structures the SMILES hold. Structures
 * that can't be written together are written one by one, so one bad structure doesn't leave out the
 * others; `note` then says which of the SMILES share a group ('' otherwise), to go along with them: read
 * alone, each would be a mixture of its own; and which are polymers, with their repeat units. Everything is taken from the drawing before the first wait.
 */
export async function structuresSmiles(doc: Doc, structures: readonly Set<number>[], toSmiles: (molblock: string) => Promise<string | null>, m: Measure = plainMeasure(doc)): Promise<{ smiles: string[]; count: number; note: string }> {
  let units = withSharedStereo(doc, structures).map((set, group) => ({ set, group }));
  const polymers = new Map<string, PolymerSmiles>();
  const from = units.some((u) => u.set.length > 1) ? asItIs(doc) : doc;
  for (;;) { // bounded: every pass but the last splits a set of several structures into single ones
    const got = await assistantSmilesEach(from, units.map((u) => u.set.flatMap((s) => [...s])), toSmiles, m, units.map((u) => u.set), polymers);
    if (units.some((u, i) => !got[i] && u.set.length > 1)) {
      units = units.flatMap((u, i) => (got[i] ? [u] : u.set.map((s) => ({ set: [s], group: u.group }))));
      continue;
    }
    const smiles: string[] = [], alone = new Map<number, string[]>();
    let count = 0;
    units.forEach((u, i) => {
      const s = got[i];
      if (!s) return;
      smiles.push(s);
      count += u.set.length;
      alone.set(u.group, [...(alone.get(u.group) ?? []), s]);
    });
    const shared = [...alone.values()].filter((g) => g.length > 1).map((g) => `Note: ${g.join(' and ')} share an and/or stereo group in the drawing. They could not be written as one SMILES, so read their &1 or o1 as the same group, not as separate mixtures.`);
    const note = [...shared, ...new Set(smiles.flatMap((s) => (polymers.has(s) ? [polymerNote(polymers.get(s)!)] : [])))].join('\n');
    return { smiles, count, note };
  }
}
