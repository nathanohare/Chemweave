// A presentation's or design's own slides for the checks that go over all of them (Check
// Accessibility and the Problems box), whichever slide shows and whether Slide Master view is open.

import type { Caption, Doc } from '../model';
import type { Rect } from '../geom';
import { checkDrawing, repeatedTitles, type Issue } from '../accessibility';
import type { PlacedDrawing } from '../ui/mode-problems';
import { captionBoxesOn } from './slide-view';
import { pushAll } from '../io/min-max';
import { firstSlideNumber, pageFills, screenFills, type Deck } from './deck';

/** Each slide's drawing, and where it is: in Slide Master view the deck's own slides, not the pages of its layouts. */
export function deckDrawings(deck: Deck, design: boolean): PlacedDrawing[] {
  const first = firstSlideNumber(deck.settings);
  return deck.outOfView(() => deck.slides.map((_, i) => ({ where: design ? 'Design' : `Slide ${i + first}`, doc: deck.docOf(i), slide: i })));
}

/**
 * What Check Accessibility finds on the deck's slides, every one's text measured as it is drawn. `open`: the drawing
 * on the screen, with where its texts are there.
 */
export function deckIssues(deck: Deck, open?: { doc: Doc; captionBox(c: Caption): Rect }): Issue[] {
  // (in Slide Master view the deck's slides are the layout pages: its own slides are checked, with the master and layouts as the view has them now)
  if (deck.inMasterView) return deck.asSaved(() => deckIssues(deck, open));
  const out: Issue[] = [];
  const titles: (string | null)[] = [], first = firstSlideNumber(deck.settings);
  deck.slides.forEach((s, i) => {
    const d = deck.docOf(i);
    let boxes: ((c: Caption) => Rect) | undefined;
    const captionBox = d === open?.doc ? open.captionBox : (c: Caption) => (boxes ??= captionBoxesOn(d))(c);
    pushAll(out, checkDrawing(d, { slide: i, slideNumber: i + first, slideTitle: true, behind: pageFills(deck.page(i)), screens: (s.canvas?.keys ?? []).flatMap((_k, key) => screenFills(deck.page(i, key)) ?? []), captionBox }));
    const t = [...d.captions.values()].find((c) => c.ph === 'title');
    titles.push(t ? t.runs.map((r) => r.text).join('') : null);
  });
  return [...out, ...repeatedTitles(titles, first)];
}
