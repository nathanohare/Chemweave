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

/** Why structures of a drawing to search for couldn't be: each reason there is, for they can be different ones. */
const searchReasons = (x: LeftOut, stopped: string): string[] => [...(x.missed ? [stopped] : []), ...(x.unread ? ['Check the valences.'] : []), ...(x.long ? [TOO_LONG_SEARCH] : [])];

/** What is said when nothing of a drawing to search for could be read. */
export function noneToSearch(x: LeftOut): string {
  const why = [...(x.stopped ? [x.stopped] : []), ...(x.long ? [TOO_LONG_SEARCH] : [])];
  if (!why.length) return 'The structure couldn\'t be read (check its valences).';
  return [...why, ...(x.unread ? ['The rest couldn\'t be read (check the valences).'] : [])].join(' ');
}

/** What is said when some of a drawing's structures are searched for and others couldn't be read; undefined when all were. */
export function leftOfSearch(x: LeftOut): string | undefined {
  const out = (x.missed ?? 0) + (x.unread ?? 0) + (x.long ?? 0);
  if (!out) return undefined;
  const reasons = searchReasons(x, x.stopped && engineIsDown(x.stopped) ? x.stopped : `The chemistry engine stopped or took too long on ${out === 1 ? 'it' : x.missed === 1 ? 'one' : x.missed}. It was restarted and works for everything else.`);
  return [`${out === 1 ? 'One structure in the drawing' : `${out} structures in the drawing`} couldn't be read, so the search is of the rest.`, ...reasons].join(' ');
}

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
