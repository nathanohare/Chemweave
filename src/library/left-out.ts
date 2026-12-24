// What to say of the structures left out when others of a drawing or a file are added to the Compound Library.

import { REPEAT_LEFT_SMILES } from '../chem/polymer';

/** Structures left out, by why: the chemistry engine stopped on them (`missed`, in its words `stopped`), it couldn't read them, or they have a numbered repeat group that can't be drawn out. */
export interface LeftOut { stopped: string; missed?: number; unread?: number; repeats?: number }

/** A sentence for each reason structures were left out; none when all were read. */
export function leftOutNotes(x: LeftOut): string[] {
  const n = (k: number) => (k === 1 ? '1 structure wasn\'t added' : `${k} structures weren't added`);
  return [
    ...(x.missed ? [`${n(x.missed)}: ${x.missed === 1 ? x.stopped : 'the chemistry engine stopped or took too long on them. It was restarted and works for everything else.'}`] : []),
    ...(x.unread ? [`${n(x.unread)}: ${x.unread === 1 ? 'it' : 'they'} couldn't be read (check the valences).`] : []),
    ...(x.repeats ? [x.repeats === 1 ? `${n(1)}. ${REPEAT_LEFT_SMILES}` : `${n(x.repeats)}: each has a numbered repeat group that can't be drawn out, so it has no one SMILES.`] : []),
  ];
}
