// Before a structure is pasted or inserted: when its AND or OR group number is already used in the
// drawing, ask whether to renumber it or keep the number (the maintainer's choice, 2026-12-01: the
// person decides, since two structures' groups of one number are one group).

import type { Atom, Doc } from '../model';
import { sharedStereoGroups } from '../io/ole-kept';
import { askChoice } from './ask';

/**
 * Ask about the stereo groups of `src` (a drawing, or the atoms of a structure about to be put in)
 * that `doc` already uses, if any. True when they are to be renumbered (Renumber, and also a window
 * closed without a choice: the groups then stay apart); false when nothing is shared or the person
 * keeps the numbers. Renumbering is what insertDrawing and addMolfile do anyway; on false the
 * caller passes them `keepGroups`.
 */
export async function askStereoGroups(doc: Doc, src: Doc | Iterable<Atom>, what = 'pasted'): Promise<boolean> {
  const shared = sharedStereoGroups(doc, src);
  if (!shared.length) return false;
  // (a long list is cut short: the window stays a window)
  const shown = shared.length > 6 ? [...shared.slice(0, 5), `${shared.length - 5} more`] : shared;
  const one = shared.length === 1;
  const names = one ? `group ${shown[0]}` : `groups ${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
  const pick = await askChoice<'renumber' | 'keep'>(
    'Stereo Group Already Used',
    `A structure in this drawing already uses stereo ${names}. Renumber the ${what} structure’s ${one ? 'group' : 'groups'}, or keep the same ${one ? 'number' : 'numbers'}?`,
    [{ value: 'renumber', label: 'Renumber', primary: true }, { value: 'keep', label: 'Keep Same Number' }],
    'renumber',
    'AND (&) and OR groups with the same number are one group, whatever structure they are in: Renumber keeps the two structures’ groups apart (each its own mixture); Keep Same Number makes them one group. Either can be changed afterward with Chemistry ▸ Stereo ▸ Stereo Group (abs, &, or)….',
  );
  return pick === 'renumber';
}
