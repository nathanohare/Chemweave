// Before a structure is pasted or inserted: when its AND or OR group number is already used in the
// drawing, ask whether to renumber it or keep the number (the maintainer's choice, 2026-12-01: the
// person decides, since two structures' groups of one number are one group).

import type { Doc } from '../model';
import { renumberStereoGroups, sharedStereoGroups } from '../io/ole-kept';
import { askChoice } from './ask';

/**
 * Ask about `src`'s stereo groups that `doc` already uses, if any, and renumber them in `src` when
 * the person picks Renumber (also when the window is closed: the groups then stay apart). Resolves
 * once settled; nothing is asked when no number is shared.
 */
export async function settleStereoGroups(doc: Doc, src: Doc, what = 'pasted'): Promise<void> {
  const shared = sharedStereoGroups(doc, src);
  if (!shared.length) return;
  const names = shared.length === 1 ? `group ${shared[0]}` : `groups ${shared.slice(0, -1).join(', ')} and ${shared[shared.length - 1]}`;
  const pick = await askChoice<'renumber' | 'keep'>(
    'Stereo Group Already Used',
    `A structure here already uses stereo ${names}. Renumber the ${what} structure's ${shared.length === 1 ? 'group' : 'groups'}, or keep the same ${shared.length === 1 ? 'number' : 'numbers'}?`,
    [{ value: 'renumber', label: 'Renumber', primary: true }, { value: 'keep', label: 'Keep Same Number' }],
    'renumber',
    'AND (&) and OR groups with the same number are one group, whatever structure they are in: Renumber keeps the two structures’ groups apart (each its own mixture); Keep Same Number makes them one group. Either can be changed afterward with Chemistry ▸ Stereo ▸ Stereo Group.',
  );
  if (pick === 'renumber') renumberStereoGroups(doc, src);
}
