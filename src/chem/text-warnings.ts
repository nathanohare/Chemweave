// What is found in a drawing's text boxes without the chemistry engine: ions and salts typed as text, text set to
// Chemical that can't be read, and the counts under d-orbital splitting diagrams. The same for the drawing on the
// Canvas and for every slide, document drawing and cell (mode-problems.ts).

import type { Caption, Doc } from '../model';
import type { Measure } from '../editor/arrange';
import { dSplitFinding } from '../design/dsplit';
import { plainText } from '../richtext';
import type { Finding } from '../warnings/control';
import type { Found } from '../warnings/drawing';
import { unbalancedIons, unbalancedText } from './counterion';
import { captionChemFinding, captionSpecies } from './species';

/** The salts whose typed ions leave a charge (unbalancedIons), and everything found, once for each change of a drawing. */
const kept = new WeakMap<Doc, { stamp: string; salts?: Map<number, number>; all?: Found[] }>();
function keptOf(doc: Doc): { salts?: Map<number, number>; all?: Found[] } {
  let k = kept.get(doc);
  if (k?.stamp !== doc.stamp) kept.set(doc, (k = { stamp: doc.stamp }));
  return k!;
}

/** What is found in a text box read as chemistry: its own warning (captionChemFinding), or that it leaves its salt with a charge. */
export function captionFinding(doc: Doc, c: Caption, m: Measure): Finding | null {
  const own = captionChemFinding(doc, c, m);
  if (own) return own;
  const k = keptOf(doc);
  k.salts ??= unbalancedIons(doc, (n) => m.captionBox(doc.captions.get(n)!), (n) => captionSpecies(doc, doc.captions.get(n)!, m)?.charge ?? null);
  const q = k.salts.get(c.id);
  return q ? { type: 'structure.salt-charge', text: unbalancedText(q), facts: `${plainText(c.runs).trim()}|${q}` } : null;
}

/** Everything found in the drawing's text boxes, those hidden too. */
export function textFindings(doc: Doc, m: () => Measure): Found[] {
  const k = keptOf(doc);
  if (k.all) return k.all;
  const out: Found[] = [];
  for (const c of doc.captions.values()) {
    const f = captionFinding(doc, c, m());
    if (f) out.push({ kind: 'caption', id: c.id, f });
  }
  for (const s of doc.shapes.values()) {
    if (s.plate?.kind !== 'mo' || !s.plate.mo?.dsplit) continue;
    const id = s.frame?.captions[0], f = id !== undefined && doc.captions.has(id) ? dSplitFinding(s.plate.mo) : null;
    if (f) out.push({ kind: 'caption', id: id!, f });
  }
  return (k.all = out);
}
