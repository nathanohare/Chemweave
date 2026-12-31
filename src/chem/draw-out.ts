// Drawing labels out as atoms and bonds: how each can be (Expand Label), and doing it to several
// at once. Also what Resonance Structures does to the groups that take part.

import type { Atom, Doc } from '../model';
import { expandBetween, expandsBetween } from './expand-bridge';
import { unsaidWedges } from './label-sides';
import { expandInPlace, expandLigand, expandWithMolblock, freeLigandFor, inPlaceSmiles, labelSmiles, ligandTemplateFor, oneBondSmiles } from './expand';
import { nameStandsForGroup } from './labels';
import { wedgeEnd } from './stereo';
import { othersBrackets } from './bracket-refit';
import { signsOf } from './pins';

/** A label that can be drawn out: a ligand on a metal or a label with a bond at each end without the engine (`template`), another from its SMILES (null: it can't be read). */
export interface DrawnOut { id: number; template: boolean; smiles: string | null }

/** How a label can be drawn out, or null where it can't be. */
export function drawsOut(doc: Doc, a: Atom | undefined): DrawnOut | null {
  if (!a?.label) return null;
  const id = a.id, deg = doc.degree(id);
  if (ligandTemplateFor(doc, a) || (!deg && nameStandsForGroup(a) && freeLigandFor(a.label))) return { id, template: true, smiles: null };
  if (deg <= 1) {
    // (a label left as it is, joined at a later atom it can't be drawn out from, isn't offered;
    // one that can't be read is, so Expand Label says why)
    const smiles = oneBondSmiles(doc, a);
    return smiles || !labelSmiles(a, deg) ? { id, template: false, smiles } : null;
  }
  if (expandsBetween(doc, a)) return { id, template: true, smiles: null };
  const smiles = inPlaceSmiles(doc, a);
  return smiles ? { id, template: false, smiles } : null;
}

/**
 * Draw labels out, given the molfiles the chemistry engine laid out for those without a template (by atom id). Call inside
 * an edit. `made`: the new atoms by label, for each that was drawn out; `plain`: how many wedges were made plain bonds, from
 * labels that don't say which side their groups are on (unsaidWedges).
 */
export function drawOut(doc: Doc, list: readonly { id: number; template: boolean }[], molblocks: ReadonlyMap<number, string>, /** Ligands drawn in full. */ full = false): { made: Map<number, number[]>; plain: number } {
  const made = new Map<number, number[]>();
  let plain = 0;
  const settled = othersBrackets(doc, new Set(list.map((l) => l.id)));
  for (const { id, template } of list) {
    if (!doc.atoms.has(id)) continue;
    const signs = signsOf(doc, new Set([id])), charge = Math.sign(doc.atoms.get(id)!.charge);
    const mb = molblocks.get(id), between = template && expandsBetween(doc, doc.atoms.get(id));
    // (a ligand's drawing keeps its bond as it was)
    const wedges = template && !between ? 0 : unsaidWedges(doc, doc.atoms.get(id)).length;
    // (nor two bonds in a straight line, or wedges that say the same or contradict each other: those made plain are counted when it is done)
    const drawn = [...(doc.adj.get(id) ?? [])].filter((b) => wedgeEnd(doc, doc.bonds.get(b)!)?.at === id);
    const ids = template ? (between ? expandBetween(doc, id) : expandLigand(doc, id, full)) : mb ? (doc.degree(id) >= 2 ? expandInPlace(doc, id, mb) : expandWithMolblock(doc, id, mb)) : null;
    // (none added: not expanded, a molfile the reader couldn't read)
    // (a sign that showed the label's charge goes: the new atom that has the charge shows it)
    if (signs.length && ids?.some((x) => { const a = doc.atoms.get(x); return !!a && Math.sign(a.charge) === charge && !a.hideCharge; })) for (const s of signs) doc.removeShape(s);
    if (ids?.length) { made.set(id, ids); plain += template ? wedges : Math.max(wedges, drawn.filter((b) => doc.bonds.get(b)?.display === 'solid').length); }
  }
  settled();
  return { made, plain };
}
