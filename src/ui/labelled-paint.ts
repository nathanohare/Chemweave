// Pictures of drawings painted before their R/S and E/Z labels were known, painted again when they
// are: each only when its own labels have changed, so a long list costs one more paint of each at
// most, however many answers the chemistry engine gives them in.

import type { Doc } from '../model';
import { onStereoWorkedOut } from '../chem/off-screen-stereo';
import { paintFewAtATime } from '../render/images';

export interface LabelledPaint {
  (): void;
  /** Painted, and its labels have changed since. */
  stale(): boolean;
}

/** A paint of `doc`'s picture that remembers which labels it was painted with. */
export function labelledPaint(doc: () => Doc | undefined, paint: () => void): LabelledPaint {
  const now = () => doc()?.stereo?.version ?? 0;
  let at: number | null = null;
  return Object.assign(() => { at = now(); paint(); }, { stale: () => at !== null && at !== now() });
}

/** Paint the stale ones of `paints` again a moment after labels come, while `alive`. Returns what stops it. */
export function repaintWhenLabels(alive: () => boolean, paints: () => LabelledPaint[]): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = onStereoWorkedOut(() => {
    timer ??= setTimeout(() => {
      timer = undefined;
      if (alive()) paintFewAtATime(paints().filter((p) => p.stale()), alive); else stop();
    }, 60);
  });
  const stop = () => { clearTimeout(timer); off(); };
  return stop;
}
