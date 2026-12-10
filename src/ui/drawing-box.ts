// A structure drawn in a box over the page (a Canvas, a slide or a design: Edit Structure in a box,
// the Knowledge Base's Draw window): what is drawn there is no change to the tab under it.

/**
 * Whether the tab under the box is set aside while the structure is drawn: its unsaved state kept
 * and the drawing's change hooks taken off, so canceling the box leaves the tab as it was, unsaved
 * or not. In place over a document's page, or in a cell, the tab is never the drawing.
 */
export function boxLendsTab(o: { area: boolean; deck: boolean; boxed: boolean }): boolean {
  return o.area || o.deck || o.boxed;
}
