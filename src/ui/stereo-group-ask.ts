// Before a structure is pasted or inserted: when its AND or OR group number is already used in the
// drawing, ask whether to renumber it or keep the number; and when its compound label is already
// used there by a different compound, say so (the maintainer's choices, 2026-12-01 and 2026-12-02).

import type { Atom, Doc } from '../model';
import { sharedStereoGroups } from '../io/ole-kept';
import { askChoice } from './ask';

/** "x", "x and y", "x, y and z" (a long list cut short: the window stays a window). */
function listed(items: string[]): string {
  const shown = items.length > 6 ? [...items.slice(0, 5), `${items.length - 5} more`] : items;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/**
 * Ask about the stereo groups of `src` (a drawing, or the atoms of a structure about to be put in)
 * that `doc` already uses, if any: 'renumber' (also when nothing is shared: renumbering is what
 * insertDrawing and addMolfile do anyway), 'keep' (the caller passes them `keepGroups`), or
 * 'cancel' (the window closed with Esc: nothing is pasted).
 */
export async function askStereoGroups(doc: Doc, src: Doc | Iterable<Atom>, what = 'pasted'): Promise<'renumber' | 'keep' | 'cancel'> {
  const shared = sharedStereoGroups(doc, src);
  if (!shared.length) return 'renumber';
  const one = shared.length === 1;
  return askChoice<'renumber' | 'keep' | 'cancel'>(
    'Stereo Group Already Used',
    `A structure in this drawing already uses stereo ${one ? 'group' : 'groups'} ${listed(shared)}. Renumber the ${what} structure’s ${one ? 'group' : 'groups'}, or keep the same ${one ? 'number' : 'numbers'}?`,
    [{ value: 'renumber', label: 'Renumber', primary: true }, { value: 'keep', label: 'Keep Same Number' }, { value: 'cancel', label: 'Cancel' }],
    'cancel',
    'AND (&) and OR groups with the same number are one group, whatever structure they are in: Renumber keeps the two structures’ groups apart (each its own mixture); Keep Same Number makes them one group. Either can be changed afterward with Chemistry ▸ Stereo ▸ Stereo Group (abs, &, or)….',
  );
}

/**
 * Say that the compound labels `texts` (pastedLabelClashes) are already used in this drawing by
 * different compounds: true to paste anyway, false to cancel (also Esc). Nothing asked for none.
 */
export async function askLabelClash(texts: string[], what = 'pasted'): Promise<boolean> {
  if (!texts.length) return true;
  const one = texts.length === 1;
  const pick = await askChoice<'paste' | 'cancel'>(
    'Compound Label Already Used',
    `${one ? 'A different compound in this drawing is already labeled' : 'Different compounds in this drawing already have the labels'} ${listed(texts.map((t) => `“${t}”`))}. ${what === 'pasted' ? 'Paste' : 'Insert'} anyway?`,
    [{ value: 'paste', label: what === 'pasted' ? 'Paste Anyway' : 'Insert Anyway', primary: true }, { value: 'cancel', label: 'Cancel' }],
    'cancel',
    `The same compound may share a label; different compounds shouldn’t. ${one ? 'The label' : 'Each label'} can be changed afterward by double-clicking it, or the structures numbered again with Number Compounds.`,
  );
  return pick === 'paste';
}
