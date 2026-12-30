// Rehearse Timings and Record Slide Show, kept: each slide's time, and its narration as a sound on
// the slide. The recordings are read (converted to WAV) first, which takes a while; the slides they
// go on are found by the slides as they are after that, so a slide added, deleted or moved while
// they were read doesn't get another slide's narration or time.

import type { Deck } from '../deck/deck';
import { bySlideNow, type ShownDeck } from '../deck/shown-deck';
import { recordingToWav, NARRATION_NAME } from '../deck/narration';
import { speakerPng } from '../deck/media';
import { clockText } from '../deck/show-link';
import { dataUrl } from '../render/images';
import type { Rehearsal } from './present';

export interface KeepRehearsalHooks {
  /** Whether the presentation is still open in a tab. */
  isOpen(d: Deck): boolean;
  flash(text: string, ms: number): void;
  /** The presentation changed (its tab is marked unsaved). */
  changed(d: Deck): void;
}

const CLOSED = 'The narration and timings were not kept: the presentation was closed before they were ready.';

/** Keep what a rehearsal or recording made, as one step to undo. */
export async function keepRehearsal(rec: Rehearsal, shown: ShownDeck, hooks: KeepRehearsalHooks): Promise<void> {
  const d = shown.deck;
  // (the presentation was closed while the show played)
  if (!hooks.isOpen(d)) { hooks.flash(CLOSED, 8000); return; }
  // the recordings read, still by the slides the show played (rec.recordings is by those)
  const read = new Map<number, { src: string; seconds: number }>(), unreadable = new Map<number, true>();
  for (const [i, blob] of rec.recordings) {
    try {
      const w = await recordingToWav(blob);
      if (w.seconds > 0.2) read.set(i, { src: dataUrl(w.bytes, 'audio/wav'), seconds: w.seconds });
    } catch { unreadable.set(i, true); /* (a recording this computer can't read is left out, and said) */ }
  }
  // the presentation was closed while the recordings were read: nothing to keep them in (review F325)
  if (rec.recordings.size && !hooks.isOpen(d)) { hooks.flash(CLOSED, 8000); return; }
  // (in the presentation's own slides, also when Slide Master view was opened meanwhile, which shows others)
  d.outOfView(() => keepRead(rec, shown, hooks, read, unreadable));
}

function keepRead(rec: Rehearsal, shown: ShownDeck, hooks: KeepRehearsalHooks, read: Map<number, { src: string; seconds: number }>, unreadable: Map<number, true>): void {
  const d = shown.deck;
  // (by the slides' numbers now: slides may have been added or moved while it asked, or while the recordings were read)
  const times = bySlideNow(shown, rec.times);
  const sounds = bySlideNow(shown, read);
  const history = d.historyLength;
  // (how many slides got narration, which is not how many were recorded: a microphone that gave no sound records nothing)
  let narrated = 0;
  const ix = [...sounds.keys()].filter((i) => i >= 0 && i < d.slides.length);
  if (ix.length) {
    narrated = ix.length;
    const poster = speakerPng(), s = 24;
    d.editSlides('Record Narration', ix, (sd, i) => {
      // a new recording takes the place of the slide's old one
      for (const sh of [...sd.shapes.values()]) if (sh.video?.narration) sd.removeShape(sh.id);
      const n = sounds.get(i)!;
      sd.addShape({
        kind: 'picture', x1: d.size.w - s - 12, y1: d.size.h - s - 12, x2: d.size.w - 12, y2: d.size.h - 12, px: { w: 128, h: 128 }, src: poster, name: NARRATION_NAME,
        video: { src: n.src, audio: true, start: 'auto', once: true, hide: true, narration: true, length: +n.seconds.toFixed(3) },
      });
    });
  }
  d.setTimings(times, rec.recordings.size ? 'Record Slide Show Timings' : 'Rehearse Timings');
  // narration and timings: one step to undo (review F326)
  if (rec.recordings.size) d.joinSince(history, 'Record Slide Show Timings');
  hooks.changed(d);
  // the whole show, with the times of slides not played this time (rehearsing from one slide)
  const whole = d.slides.reduce((n, sl) => n + (sl.hidden ? 0 : sl.transition?.advanceAfter ?? 0), 0);
  // (a recording read but not kept was on a slide deleted while it was read: not the microphone's fault)
  const gone = read.size - narrated;
  const bad = [...bySlideNow(shown, unreadable).keys()].filter((i) => i >= 0 && i < d.slides.length).sort((a, b) => a - b).map((i) => i + 1);
  const unread = unreadable.size ? ` The narration of ${bad.length > 1 ? `slides ${bad.join(', ')}` : bad.length ? `slide ${bad[0]}` : 'a deleted slide'} could not be read, so it was not kept.` : '';
  const silent = unread || (rec.recordings.size > 0 && !read.size ? ' Nothing was recorded (the microphone gave no sound).'
    : gone > 0 ? ` The narration of ${gone === 1 ? 'a slide' : `${gone} slides`} deleted since it was recorded was not kept.` : '');
  hooks.flash(`Kept: the show takes ${clockText(Math.max(whole, rec.total))}${narrated ? ', with narration on the slides' : ''}.${silent} Set Up Show ▸ Advance slides can turn the times off.`, silent ? 10000 : 8000);
}
