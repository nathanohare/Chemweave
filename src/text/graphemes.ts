// Characters as people see them: one can be several code points, such as a letter with its accents
// or a family emoji joined with zero-width joiners.

let segmenter: Intl.Segmenter | null | undefined;

/** What cuts text into the characters people see, or null where the browser can't (Firefox before version 125). */
export function graphemes(): Intl.Segmenter | null {
  if (segmenter === undefined) segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  return segmenter;
}

/** The characters of a text, each whole where the browser can tell, else by code point (never half of a surrogate pair). */
export function charactersOf(s: string): string[] {
  const g = graphemes();
  return g ? Array.from(g.segment(s), (x) => x.segment) : [...s];
}

/** Characters that show nothing inside a word and don't end it: an optional hyphen, the joiners, marks of direction, the unseen operators of formulas and a zero width no-break space (a zero width space does end it: a line may break there). */
export const UNSEEN = /^[\u00ad\u061c\u200c-\u200f\u2060-\u2064\ufeff]/;
