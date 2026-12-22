// What a slide show ends with (the slide to carry on editing, ink and timings to keep) goes to the
// presentation it played, by the slides it had: another presentation may be showing by then, and
// slides may have been added, deleted or moved while the show asked whether to keep them.
/** The presentation a show is playing, its slides as they are now. */
export function shownDeck(deck) {
    return deck ? { deck, slides: deck.slides.slice() } : null;
}
/**
 * Something a show keeps by slide number (times, recordings, ink), by the slides' numbers now: slides
 * added, deleted or moved while it asked whether to keep it don't put it on the wrong slides.
 */
export function bySlideNow(shown, m) {
    const out = new Map();
    for (const [i, v] of m) {
        const k = shown.slides[i] ? shown.deck.slides.indexOf(shown.slides[i]) : -1;
        if (k >= 0)
            out.set(k, v);
    }
    return out;
}
