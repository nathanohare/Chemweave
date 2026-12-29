// What to say of the structures left out when others of a drawing or a file are added to the Compound Library.

import { DEEP_LIMIT } from '../chem/engine-guard';
import { REPEAT_LEFT_SMILES } from '../chem/polymer';

/** Structures left out, by why: the chemistry engine stopped on them (`missed`, in its words `stopped`), it couldn't read them, they have too many atoms in a row for it to write a SMILES (`long`), or they have a numbered repeat group that can't be drawn out. */
export interface LeftOut { stopped: string; missed?: number; unread?: number; long?: number; repeats?: number }

/** Why a structure with too many atoms in a row has no SMILES. */
export const TOO_LONG_LEFT = `This structure has more than ${DEEP_LIMIT} atoms in a row, too many for the chemistry engine to write its SMILES, so it can't be used here.`;
/** The same, of a structure to search for. */
export const TOO_LONG_SEARCH = `A structure with more than ${DEEP_LIMIT} atoms in a row can't be searched for.`;

/** Whether the chemistry engine never loaded or is stopped for good, by its words (they all say to restart Chemweave): then it wasn't restarted, and works for nothing else. */
export const engineIsDown = (stopped: string): boolean => /restart Chemweave/i.test(stopped);

/** The engine's words to keep of two: the first, but for its going down for good, which says more than a stop before it. */
export const stoppedBy = (was: string, now: string): string => (!was || (engineIsDown(now) && !engineIsDown(was)) ? now : was);

/** Why the engine gave no answer for several, from its words for one. */
export const missedThem = (stopped: string): string => (!engineIsDown(stopped) ? 'the chemistry engine stopped or took too long on them. It was restarted and works for everything else.' : stopped);

/** A sentence for each reason structures were left out; none when all were read. */
export function leftOutNotes(x: LeftOut): string[] {
  const n = (k: number) => (k === 1 ? '1 structure wasn\'t added' : `${k} structures weren't added`);
  return [
    ...(x.missed ? [`${n(x.missed)}: ${x.missed === 1 ? x.stopped : missedThem(x.stopped)}`] : []),
    ...(x.unread ? [`${n(x.unread)}: ${x.unread === 1 ? 'it' : 'they'} couldn't be read (check the valences).`] : []),
    ...(x.long ? [`${n(x.long)}: ${x.long === 1 ? 'it has' : 'each has'} more than ${DEEP_LIMIT} atoms in a row, too many for the chemistry engine to write a SMILES.`] : []),
    ...(x.repeats ? [x.repeats === 1 ? `${n(1)}. ${REPEAT_LEFT_SMILES}` : `${n(x.repeats)}: each has a numbered repeat group that can't be drawn out, so it has no one SMILES.`] : []),
  ];
}
