// A figure of a document as its structures are shown on the page.

import type { Contents, Doc } from '../model';
import type { DocStyle } from '../style';
import type { DocObject } from './document';
import { drawnAxes } from '../chem/axis-keep';
import { contentsSig } from '../io/cml';
import { depthShowsStereo } from '../chem/ring-views';
import { mirrorFileLabels, mirrorRule } from '../chem/stereo';
import { plainMeasure } from '../chem/reaction';
import { snapshot, transform } from '../editor/arrange';
import { pictureMeasure } from '../render/renderer';
import { structureDoc } from '../sheet/structure-doc';

/**
 * A document's figure as a drawing whose structures are the ones shown on the page: a figure flipped
 * one way (Arrange > Rotate) shows the mirror image of the drawing it keeps, so the drawing is
 * turned over, its wedges as they are seen. Both flips together are a half turn, which mirrors nothing. A figure
 * flipped up and down is turned over left for right too: the same structure turned half way round,
 * with its compound number still under it (one with no structure, an arrow or a shape, the way it is flipped). Ids are the figure's own.
 */
export function shownFigure(o: Extract<DocObject, { kind: 'drawing' }>, style: DocStyle): Doc {
  return !!o.flipH === !!o.flipV ? structureDoc(o.contents, style) : flipped(o, style, !!o.flipV && !o.contents.atoms.length);
}

/** The drawing a figure keeps turned over: up and down (`down`), or left for right. */
function flipped(o: Extract<DocObject, { kind: 'drawing' }>, style: DocStyle, down: boolean): Doc {
  const d = structureDoc(o.contents, style);
  const all = { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set(d.captions.keys()), arrows: new Set(d.arrows.keys()), shapes: new Set(d.shapes.keys()) };
  // (text in its own font's widths, as it is drawn: its box is what is turned over)
  const snap = snapshot(d, all, plainMeasure(d, undefined, pictureMeasure));
  d.bulk(() => transform(d, snap, (p) => (down ? { x: p.x, y: -p.y } : { x: -p.x, y: p.y }), true));
  // (an R or S from the drawing's file stands until its structure changes: the mirror image has the other, of a structure that shows a configuration, as on the canvas)
  const ids = [...d.atoms.keys()], rule = mirrorRule(d);
  const shows = new Set([...[...d.bonds.values()].filter((b) => rule(b) !== b.display).map((b) => b.a1), ...drawnAxes(d, d.atoms.keys()).flatMap((x) => (x.ranked ? x.ends : [])), ...ids.filter((id) => d.atoms.get(id)!.hDot)]);
  d.bulk(() => mirrorFileLabels(d, new Set(ids), ids, (structure) => [...structure].some((id) => shows.has(id)) || depthShowsStereo(d, [...structure].filter((id) => d.atoms.get(id)!.depth))));
  return d;
}

/** What tells whether a figure still shows the structure it did (Chem4Word's, DocObject c4w): its drawing's fingerprint, and whether it is shown mirrored. */
export const shownSig = (o: Extract<DocObject, { kind: 'drawing' }>): string => contentsSig(o.contents) + (!!o.flipH === !!o.flipV ? '' : ' mirrored');

type Area = { x: number; y: number; w: number; h: number };
/** The drawing of each figure flipped one way, turned over once for each figure and style. */
const drawn = new WeakMap<object, { style: DocStyle; contents: Contents }>();

/**
 * A figure flipped one way as its page draws it: the drawing turned over just where the flip puts it, so its
 * atom labels and words are written the right way round, NH2 never as 2HN. `frame`: the part of it that fills the
 * figure's place, `area` (its own frame, or the box of its picture) turned over. Null for a figure not flipped one way,
 * and for one without a label or words, which is only mirrored.
 */
export function flippedAsDrawn(o: Extract<DocObject, { kind: 'drawing' }>, style: DocStyle, area: () => Area | null): { contents: Contents; frame: Area } | null {
  const contents = flippedContents(o, style), a = contents && (o.frame ?? area());
  // (its area each time: its picture grows when its R/S labels or its icons come in)
  return a ? { contents, frame: { x: o.flipV ? a.x : -a.x - a.w, y: o.flipV ? -a.y - a.h : a.y, w: a.w, h: a.h } } : null;
}

/** The drawing flippedAsDrawn draws (also what its R/S and E/Z labels are waited for with), or null where it draws the figure's own. */
export function flippedContents(o: Extract<DocObject, { kind: 'drawing' }>, style: DocStyle): Contents | null {
  const { atoms, captions, shapes } = o.contents;
  if (!!o.flipH === !!o.flipV || !(atoms.length || captions.length || shapes.some((s) => s.text))) return null;
  let had = drawn.get(o);
  if (had?.style !== style) drawn.set(o, (had = { style, contents: flipped(o, style, !!o.flipV).contents() }));
  return had.contents;
}
