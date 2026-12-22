// The rings a bond is in. A file of its own that loads nothing else, so that label layout (labels.ts),
// which most of the chemistry loads, can ask for them without a circle of imports.

import type { Bond, Doc } from '../model';

export const ringKey = (ring: number[]) => [...ring].sort((a, b) => a - b).join(',');

/** The smallest rings through a bond, one on each side, using only accepted bonds if specified. */
export function ringsThroughBond(doc: Doc, bondId: number, maxSize = 8, accept?: (b: Bond) => boolean): number[][] {
  const first = doc.ringThroughBond(bondId, maxSize, accept);
  if (!first) return [];
  const b = doc.bonds.get(bondId)!;
  const inner = new Set(first.filter((a) => a !== b.a1 && a !== b.a2));
  const second = doc.ringThroughBond(bondId, maxSize, (edge) =>
    !inner.has(edge.a1) && !inner.has(edge.a2) && (!accept || accept(edge)));
  return second && ringKey(second) !== ringKey(first) ? [first, second] : [first];
}
