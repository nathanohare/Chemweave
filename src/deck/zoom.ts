// Slide Zoom and Summary Zoom (Insert > Zoom), as in PowerPoint: a picture of another slide that,
// clicked in the slide show, zooms into that slide; with Return to Zoom the show comes back to the
// zoom's slide afterwards. A Summary Zoom is a new slide of zooms, one for each part of the
// deck (a part runs from its first slide to the slide before the next part), each coming back.
// A zoom is a picture with `link` (the slide) and `zoom` (see Shape.zoom).

import type { Doc, Shape } from '../model';
import type { Rect } from '../geom';
import { imageLoading, picturesDecoded } from '../render/images';
import { layoutDef, slideBackground, type Deck, type SlideSize } from './deck';
import { paintSlide } from './slide-view';
import { slideOfLink } from '../links';
import { canvasPngUrl } from '../render/canvas-url';

/** Where `n` zoom pictures go in an area: a grid of slide-shaped boxes, a gap between them, centred. */
export function zoomGrid(n: number, size: SlideSize, area: Rect, gap = 16): Rect[] {
  if (n <= 0) return [];
  const aw = area.x2 - area.x1, ah = area.y2 - area.y1, ratio = size.h / size.w;
  let best = { cols: 1, w: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((aw - gap * (cols - 1)) / cols, (ah - gap * (rows - 1)) / rows / ratio);
    if (w > best.w) best = { cols, w };
  }
  // not bigger than a third of the slide, as PowerPoint puts them
  const w = Math.min(best.w, size.w / 3), h = w * ratio, cols = best.cols, rows = Math.ceil(n / cols);
  const totalH = rows * h + (rows - 1) * gap;
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - r * cols);
    const rowW = inRow * w + (inRow - 1) * gap;
    const x0 = area.x1 + (aw - rowW) / 2, y = area.y1 + (ah - totalH) / 2 + r * (h + gap);
    for (let c = 0; c < inRow; c++) out.push({ x1: x0 + c * (w + gap), y1: y, x2: x0 + c * (w + gap) + w, y2: y + h });
  }
  return out;
}

/** The parts of a Summary Zoom: each starts at one of the slides picked and runs to the slide before the next (by place in the deck). */
export function summaryParts(starts: number[], count: number): { first: number; last: number }[] {
  const s = [...new Set(starts)].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  return s.map((first, k) => ({ first, last: (k + 1 < s.length ? s[k + 1] : count) - 1 }));
}

/** A picture of slide i for a zoom (a PNG, `w` pixels wide). */
export function zoomPicture(deck: Deck, i: number, w = 480): { src: string; px: { w: number; h: number } } | null {
  const h = Math.round((w * deck.size.h) / deck.size.w);
  const c = document.createElement('canvas');
  try {
    paintSlide(c, w, h, 1, deck.page(i), deck.docOf(i));
    const src = canvasPngUrl(c);
    return src ? { src, px: { w, h } } : null;
  } catch {
    return null;
  }
}

/** A zoom picture for slide i, in a box. */
export function zoomShape(deck: Deck, i: number, box: Rect, zoom: Shape['zoom']): Omit<Shape, 'id'> | null {
  const pic = zoomPicture(deck, i);
  if (!pic) return null;
  return { kind: 'picture', ...box, src: pic.src, px: pic.px, link: `#slide=${deck.slides[i].id}`, zoom: { ...zoom }, look: { line: 0.5, lineColor: '#bfbfbf' } };
}

/** The zooms on a drawing (pictures that zoom to a slide). */
export function zoomsOn(doc: Doc): Shape[] {
  return [...doc.shapes.values()].filter((s) => s.kind === 'picture' && s.zoom && s.link && slideOfLink(s.link) !== null);
}

/** The slides that the zooms on these slides show (`from`; all of them where left out), and the zooms on those, as deep as zoomsReady goes. */
export const zoomedSlides = (deck: Deck, from?: readonly number[]): number[] => deck.asSaved(() => {
  const at = new Map(deck.slides.map((s, i) => [s.id, i])), out = new Set<number>();
  let now = from ?? deck.slides.map((_s, i) => i);
  // bounded: a zoom in a zoom in a zoom at most
  for (let k = 0; k < 3 && now.length; k++) {
    const next = new Set(now.flatMap((i) => (deck.slides[i] ? zoomsOn(deck.docOf(i)).flatMap((z) => at.get(slideOfLink(z.link!)!) ?? []) : [])));
    now = [...next].filter((i) => !out.has(i));
    for (const i of now) out.add(i);
  }
  return [...out].sort((p, q) => p - q);
});

/** The pictures a slide is drawn with: its own, its background's, its master's and layout's. */
function slidePictures(deck: Deck, i: number): string[] {
  const m = deck.master, s = deck.slides[i];
  const shapes = [deck.docOf(i).shapes.values(), m.items?.shapes, layoutDef(m, s.layout).items?.shapes, m.art?.master?.contents.shapes, m.art?.layouts?.[s.layout]?.contents.shapes];
  const bg = slideBackground(m, s.layout, s.background);
  const srcs = [m.logo?.src, bg.kind === 'picture' ? bg.src : undefined];
  for (const list of shapes) for (const x of list ?? []) srcs.push(x.kind === 'picture' ? x.src : x.picFill?.src);
  return srcs.filter((x): x is string => !!x);
}

/**
 * Wait (a few seconds at most) for the pictures on the slides that zooms show, so refreshZooms can draw them again. Where
 * those are zooms too, they are drawn first, and waited for: a zoom of a zoom shows its slide as it is now. `only`: just
 * the zooms on these slides are drawn, as the labels of the others' slides were not waited for.
 */
export async function zoomsReady(deck: Deck, ms = 3000, only?: readonly number[]): Promise<void> {
  const until = performance.now() + ms, left = () => Math.max(0, until - performance.now());
  const drawn: (() => void)[] = [];
  viewZooms.set(deck, drawn);
  await picturesShown(deck, left());
  let changed = new Set(deck.asSaved(() => deck.slides.map((s) => s.id)));
  // bounded: a zoom in a zoom in a zoom at most (slides that zoom to each other would never end)
  for (let k = 0; k < 2 && changed.size; k++) {
    // (in Slide Master view the slides are put back as they were: the new pictures are kept for the save or PDF after this)
    changed = deck.asSaved(() => { putViewZooms(deck); return refreshInner(deck, changed, drawn, only); });
    if (changed.size) await picturesShown(deck, left());
  }
}

/** What puts each picture that zoomsReady drew on its zoom again, for a deck saved from Slide Master view: the slides themselves don't keep them there. */
const viewZooms = new WeakMap<Deck, (() => void)[]>();
const putViewZooms = (deck: Deck): void => { if (deck.viewSaved) for (const put of viewZooms.get(deck) ?? []) put(); };

/** Wait (a few seconds at most) for the pictures on the slides that zooms show. */
function picturesShown(deck: Deck, ms: number): Promise<void> {
  const srcs = deck.asSaved(() => {
    putViewZooms(deck);
    const shown = new Set(deck.slides.flatMap((_s, i) => zoomsOn(deck.docOf(i)).map((z) => slideOfLink(z.link!))));
    return deck.slides.flatMap((s, i) => (shown.has(s.id) ? slidePictures(deck, i) : []));
  });
  return srcs.length ? picturesDecoded(srcs, ms) : Promise.resolve();
}

/**
 * The zooms on the slides that zooms show, brought up to date where the slide they show is one of
 * `changed`; those whose slide zooms back are left, as they would never be done. The slides that got new pictures.
 * `drawn` is given what puts each new picture on its zoom again.
 */
function refreshInner(deck: Deck, changed: Set<number>, drawn: (() => void)[], only?: readonly number[]): Set<number> {
  const zooms = deck.slides.map((_s, i) => new Set(zoomsOn(deck.docOf(i)).map((z) => slideOfLink(z.link!)!)));
  return redrawZooms(deck, (i, j) => (!only || only.includes(i)) && changed.has(deck.slides[j].id) && !zooms[j].has(deck.slides[i].id) && zooms.some((z, k) => k !== i && z.has(deck.slides[i].id)), drawn);
}

/**
 * Bring every zoom's picture up to date with the slide it shows (before a show, a save, a PDF, a
 * picture or a printout, and on going to a slide with zooms). Not a change to undo: the zoom is the
 * same, only its picture is fresh. One of a slide whose own pictures are still loading stays as it
 * is, rather than losing them; Slide Master view's pages have none.
 */
export function refreshZooms(deck: Deck, only?: number): void {
  putViewZooms(deck);
  redrawZooms(deck, (i) => only === undefined || i === only);
}

/** Draw the zooms on slide i that show slide j again, where `wanted(i, j)`. The slides that got new pictures, by id; `drawn` gets what puts each picture on again. */
function redrawZooms(deck: Deck, wanted: (i: number, j: number) => boolean, drawn: (() => void)[] = []): Set<number> {
  const changed = new Set<number>();
  if (deck.inMasterView) return changed;
  const pics = new Map<number, ReturnType<typeof zoomPicture>>();
  const at = new Map(deck.slides.map((s, i) => [s.id, i]));
  for (let i = 0; i < deck.slides.length; i++) {
    const doc = deck.docOf(i);
    const zs = zoomsOn(doc).map((z) => ({ z, j: at.get(slideOfLink(z.link!)!) ?? -1 })).filter(({ j }) => j >= 0 && j !== i && wanted(i, j));
    if (!zs.length) continue;
    doc.bulk(() => {
      for (const { z, j } of zs) {
        if (!pics.has(j)) pics.set(j, slidePictures(deck, j).map(imageLoading).some(Boolean) ? null : zoomPicture(deck, j));
        const p = pics.get(j);
        if (!p || p.src === z.src) continue;
        doc.updateShape(z.id, { src: p.src, px: p.px });
        changed.add(deck.slides[i].id);
        const slide = deck.slides[i].id;
        drawn.push(() => {
          const now = deck.slides.findIndex((s) => s.id === slide), own = now < 0 ? null : deck.docOf(now);
          own?.bulk(() => { if (own.shapes.has(z.id)) own.updateShape(z.id, { src: p.src, px: p.px }); });
        });
      }
    });
  }
  return changed;
}
