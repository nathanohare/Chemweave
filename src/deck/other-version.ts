// Review > Compare for slides: the other version of the deck, in a deck of its own to compare with
// and copy from. It keeps its sections and the references its slides cite, so a slide accepted
// from it brings its references along (copySlides takes them from the deck's settings).

import { Doc } from '../model';
import { Deck, type DeckSettings, type Master, type SectionCount, type SlideSize } from './deck';
import type { PptxSlide } from '../io/pptx-read';

/** What a PowerPoint file read gives (readPptx): its slides, size, master, sections and settings. */
export interface DeckRead { slides: PptxSlide[]; size: SlideSize; master: Master; sections?: SectionCount[]; settings?: DeckSettings }

/** The other version read from a file. */
export function otherVersionOfFile(got: DeckRead): Deck {
  const theirs = new Deck(new Doc());
  theirs.load(got.slides.map((s) => theirs.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
  return theirs;
}

/** The other version from another open deck: a copy of its slides, with its sections and references (its own slides, as saved, when it is in Slide Master view). */
export function otherVersionOfDeck(d: Deck): Deck {
  const { src, sections } = d.asSaved(() => ({ src: d.copySlides(d.slides.map((_, i) => i)), sections: d.sectionCounts() }));
  const theirs = new Deck(new Doc());
  // (only the references and the first number: its custom shows name its slides by their ids, which load would read as places)
  const settings: DeckSettings = { ...(d.settings.refs ? { refs: structuredClone(d.settings.refs) } : {}), ...(d.settings.firstNumber !== undefined ? { firstNumber: d.settings.firstNumber } : {}) };
  // (each slide keeps its number: links to slides (#slide=id) in them name the slides by it, and Accept All sets
  // numbers aside here by it; numbered from 1 again, a link would name another slide)
  const slides = src.slides.map((s) => {
    const made = theirs.makeSlide(s.layout, s.contents, s.notes, s.motion, src.master);
    if (s.id !== undefined) made.id = s.id;
    if (s.first) made.doc.firstLabels = new Map(s.first);
    return made;
  });
  theirs.load(slides, src.size, src.master, sections, settings);
  return theirs;
}
