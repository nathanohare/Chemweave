// Drawing a document's structure in place on its page (the reverse of Presentation's click-through
// structures): the drawing tools work in a clear layer over the pages, the page under it shows
// the structure as it is drawn, and everything else on the page stays as it is until Done.
// The pages and the drawing tools keep the same zoom and scrolling, whichever of them moves.
/** How far round a structure clicks still draw (when it isn't in a figure), in drawing points. */
export const PLACE_MARGIN = 36;
/** Two views the same to within a pixel's rounding. */
export function sameView(a, b) {
    return Math.abs(a.scale - b.scale) <= 1e-4 * b.scale && Math.abs(a.ox - b.ox) < 0.75 && Math.abs(a.oy - b.oy) < 0.75;
}
/**
 * What Esc does in the structure editor (a cell's, a document's in place, or the pop-out one):
 * first it lets go of whatever the drawing tools hold (a selection, the highlight on the atom last
 * drawn, text being typed, a drag); then it cancels, asking first when something was drawn, so a
 * second Esc pressed out of habit never throws the drawing away.
 */
export function escapeAction(o) {
    if (o.toolsBusy)
        return 'tools';
    return o.changed ? 'ask' : 'cancel';
}
