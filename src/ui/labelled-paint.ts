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

/** A paint of a picture that remembers which labels it was painted with: its drawing's, or what tells them, as text (slideLabels for a slide, which has the slide master's too). */
export function labelledPaint(of: () => Doc | string | null | undefined, paint: () => void): LabelledPaint {
  const now = () => { const x = of(); return typeof x === 'string' ? x : x?.stereo?.version ?? 0; };
  let at: number | string | null = null;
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
