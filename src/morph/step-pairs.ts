// The atoms of one reaction step as Animate Reaction pairs them by itself, for what has to name the
// product's atom for one of the starting material's: Reverse Direction, where a shift or a double
// bond's move was typed with no pairs chosen.

import type { Doc } from '../model';
import type { Renderer } from '../render/renderer';
import { configOf, planOf } from './clip';
import { atomNumbers } from './numbers';
import { resolve } from './mapping';
import { sceneOf } from './scene';

/** Each paired atom of an arrow's step, starting material to product, the pairs saved on it kept; empty when the step can't be paired. */
export function stepPairs(doc: Doc, arrow: number, r: Renderer): Map<number, number> {
  const out = new Map<number, number>();
  try {
    const plan = planOf(doc, { arrow }), i = plan.arrows.indexOf(arrow);
    if (i < 0) return out;
    const nums = atomNumbers(doc), A = sceneOf(doc, plan.groups[i], r, nums), B = sceneOf(doc, plan.groups[i + 1], r, nums);
    const { pairs, exact } = configOf(doc.arrows.get(arrow)?.morph, A, B);
    for (const [a, b] of resolve({ ...(pairs ? { pairs } : {}), ...(exact ? { exact } : {}) }, A, B, false, doc).nmap) out.set(Number(a), Number(b));
  } catch { /* (a step that can't be paired has no pairs) */ }
  return out;
}
