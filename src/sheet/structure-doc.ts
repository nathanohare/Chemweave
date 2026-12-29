// A structure in a cell as a drawing of its own: for drawing its picture, editing it, and
// writing it as a molfile for the chemistry engine.

import { Doc, isMetalAtom, Contents } from '../model';
import type { DocStyle } from '../style';
import { drawnOutMolfile } from '../chem/molfile';
import { visibleRepeatGroups } from '../chem/polymer';
import { isPolymer } from '../chem/polymer-smiles';
import { drawingSpecies } from '../io/chem-formats';
import { isHidden, withoutHidden } from '../live/visible';
import type { Structure } from './workbook';
import { leftOutStereo } from '../chem/left-out-stereo';

export { structurePrint } from './structure-print';

/** A document holding a cell's drawing (new things drawn in it get ids of their own). */
export function structureDoc(contents: Contents, style: DocStyle): Doc {
  const d = new Doc();
  d.style = { ...style };
  d.restoreContents(contents);
  let max = 0;
  for (const list of [contents.atoms, contents.bonds, contents.captions, contents.arrows, contents.shapes]) {
    for (const x of list) if (x.id > max) max = x.id;
  }
  d.reserveIds(max);
  return d;
}

/** Nothing drawn at all. */
export function isBlankDrawing(c: Contents): boolean {
  return !c.atoms.length && !c.captions.length && !c.arrows.length && !c.shapes.length;
}

/** A cell's drawing as one molfile (all its molecules together, and its typed counterions), or why it can't be. */
export function structureMolfile(contents: Contents, style: DocStyle, opts: { attachKinds?: boolean; /** Only for one molecule: a polymer is refused, as one unit with its ends is another compound. */ molecule?: boolean } = {}): { molblock: string | null; problem?: string; unknown?: boolean; repeatLeft?: boolean; empty?: boolean; isomer?: string } {
  if (!contents.atoms.length) return { molblock: null, problem: 'There is no structure in this cell', empty: true };
  const d = structureDoc(contents, style);
  // (with the counterions typed as text that balance its charge and what is grouped with it or set
  // to Chemical, as every whole-drawing path counts them (drawingSpecies), and its drawn and/or stereo groups and Rac or Rel flag: DUPLICATE, INCHIKEY, the formula
  // and the weight are the salt's, and a racemate is not its enantiomer)
  // (numbered repeat groups drawn out, as the Analysis panel weighs them: CH3–[CH2]4–CH3 is hexane,
  // never the propane its drawn atoms alone are; one too large to draw out gives no answer, not one unit's)
  const species = drawingSpecies(d);
  const m = drawnOutMolfile(d, d.atoms.keys(), { enhanced: true, ...(species.length ? { species } : {}), ...(opts.attachKinds ? { attachKinds: true } : {}) });
  // (each once, however many units of a repeat group have it)
  const unread = [...new Set(m.unknownLabels)];
  if (unread.length) return { molblock: null, problem: `Can't read the label${unread.length > 1 ? 's' : ''} ${unread.join(', ')}`, unknown: true };
  if (opts.molecule && isPolymer(d.atoms.keys(), visibleRepeatGroups(d))) return { molblock: null, problem: 'The structure is a polymer (a repeat group labeled n), so it has no one formula, weight, SMILES or InChI' };
  if (m.repeatLeft) return { molblock: null, problem: 'The structure has a numbered repeat group that can\'t be drawn out (too large to draw out, or with no one way to repeat it)', repeatLeft: true };
  // (the engine's molfile leaves out a bond drawn dative to a metal and an η-bonded ring, so which of a metal's ligands are opposite each
  // other is read from the molfile written for files, as the Compound Library keeps it; '' where it doesn't show it)
  if (!contents.atoms.some((a) => { const x = d.atoms.get(a.id); return !!x && isMetalAtom(x); })) return { molblock: m.molblock };
  return { molblock: m.molblock, isomer: leftOutStereo(drawnOutMolfile(d, d.atoms.keys(), { files: true, ...(species.length ? { species } : {}) }).molblock) };
}

/** Each structure's shown part (a structure is never changed in place), with an id of its own, kept apart from the structures' own ids. */
const shownParts = new WeakMap<Structure, Structure>();
let nextShownId = -1;

/**
 * A cell's structure as it is shown, for copying it (Copy As SMILES, as Copy As Molfile and CDXML
 * copy only what is shown): the structure itself when nothing in it is hidden, else one without its
 * hidden text boxes, shapes and ChemDraw objects (withoutHidden), always the same one for the same
 * structure, with a negative id so the chemistry kept for it is not the whole structure's.
 */
export function shownStructure(st: Structure, style: DocStyle): Structure {
  const c = st.contents;
  if (!c.captions.some(isHidden) && !c.shapes.some(isHidden) && !c.atoms.some(isHidden) && !c.arrows.some(isHidden)) return st;
  let got = shownParts.get(st);
  if (!got) {
    got = { id: nextShownId--, contents: withoutHidden(structureDoc(c, style)).contents() };
    shownParts.set(st, got);
  }
  return got;
}
