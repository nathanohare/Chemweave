// What the slide master and a layout draw behind the slides, their artwork and their items, each as a drawing made
// once and kept: painted by slide-view.ts, and their R/S and E/Z labels sent to the audience's window (show-link.ts).

import { Doc, type Contents } from '../model';
import { layoutDef, textStyles, type ArtLayer, type Deck, type LayoutId, type Master } from './deck';

/** Each artwork layer as a drawing, made once. */
const artDocs = new WeakMap<ArtLayer, Doc>();

/** An artwork layer's drawing. */
export function artDoc(l: ArtLayer): Doc {
  let doc = artDocs.get(l);
  if (!doc) {
    doc = new Doc();
    doc.restoreContents(l.contents);
    artDocs.set(l, doc);
  }
  return doc;
}

/** The drawing of each set of items for each layout it is drawn under (the master's items are every layout's), and the master whose styles it is set to. */
const itemDocs = new WeakMap<Contents, Map<string, { doc: Doc; master: unknown }>>();

/** The drawing of a master's or a layout's items, as slides of `layout` show it. */
export function itemsDoc(c: Contents, master: Master, layout: LayoutId): Doc {
  let byLayout = itemDocs.get(c);
  if (!byLayout) itemDocs.set(c, (byLayout = new Map()));
  let held = byLayout.get(layout);
  if (!held) {
    held = { doc: new Doc(), master: null };
    held.doc.restoreContents(c);
    byLayout.set(layout, held);
  }
  // in the master's style and its layout's text styles as they are now (a change of the master keeps the items themselves; one drawing for each layout, so slides of different layouts do not set each other's text out again)
  if (held.master !== master) {
    held.doc.style = { ...master.drawing };
    held.doc.textStyles = textStyles(master, layout);
    held.doc.allDirty = true;
    held.doc.version++;
    held.master = master;
  }
  return held.doc;
}

/** The drawings behind the slides of a layout, each by a name of its own: the master's and the layout's artwork and items. */
export function docsBehind(master: Master, layout: LayoutId): [string, Doc][] {
  const art = master.art, own = art?.layouts?.[layout], items = layoutDef(master, layout).items;
  return [
    ...(art?.master?.xml.length ? [['art', artDoc(art.master)] as [string, Doc]] : []),
    ...(own?.xml.length ? [['art of layout', artDoc(own)] as [string, Doc]] : []),
    ...(master.items ? [['items', itemsDoc(master.items, master, layout)] as [string, Doc]] : []),
    ...(items ? [['items of layout', itemsDoc(items, master, layout)] as [string, Doc]] : []),
  ];
}

/** Which R/S and E/Z labels a slide's picture is made with, as text: those of its own drawing, and of what the master and its layout draw behind it (null: no such slide). */
export function slideLabels(deck: Deck, i: number): string | null {
  const s = deck.slides[i];
  return s ? [deck.docOf(i), ...docsBehind(deck.master, s.layout).map(([, d]) => d)].map((d) => d.stereo?.version ?? 0).join() : null;
}
