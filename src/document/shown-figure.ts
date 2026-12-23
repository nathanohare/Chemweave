// A figure of a document as its structures are shown on the page.

import type { Doc } from '../model';
import type { DocStyle } from '../style';
import type { DocObject } from './document';
import { plainMeasure } from '../chem/reaction';
import { snapshot, transform } from '../editor/arrange';
import { structureDoc } from '../sheet/structure-doc';

/**
 * A document's figure as a drawing whose structures are the ones shown on the page: a figure flipped
 * one way (Arrange > Rotate) shows the mirror image of the drawing it keeps, so the drawing is
 * turned over, its wedges as they are seen. Both flips together are a half turn, which mirrors nothing. A figure
 * flipped up and down is turned over left for right too: the same structure turned half way round,
 * with its compound number still under it (one with no structure, an arrow or a shape, the way it is flipped). Ids are the figure's own.
 */
export function shownFigure(o: Extract<DocObject, { kind: 'drawing' }>, style: DocStyle): Doc {
  const d = structureDoc(o.contents, style);
  if (!!o.flipH === !!o.flipV) return d;
  const all = { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set(d.captions.keys()), arrows: new Set(d.arrows.keys()), shapes: new Set(d.shapes.keys()) };
  const over = !!o.flipV && !d.atoms.size;
  const snap = snapshot(d, all, plainMeasure(d));
  d.bulk(() => transform(d, snap, (p) => (over ? { x: p.x, y: -p.y } : { x: -p.x, y: p.y }), true));
  return d;
}
