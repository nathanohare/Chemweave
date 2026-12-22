// Matchings of a graph, for writing a circled aromatic ring's bonds as alternating single and double ones.

import { maximumMatching } from './aromatic';

/**
 * The edges to make double so each vertex that must have one does, and as many of the others as can: indices
 * into `edges`, or null when there is no such matching. Each vertex that may go without is joined to its own
 * copy in the graph doubled, where a matching that covers the rest is a perfect one (as aromatic.ts matchedBonds).
 */
export function doubleBonds(role: readonly ('must' | 'may' | 'none')[], edges: readonly (readonly [number, number])[]): number[] | null {
  const n = role.length, must = role.map((r) => r === 'must');
  const find = (): number[] | null => {
    const adj: number[][] = Array.from({ length: 2 * n }, () => []);
    for (let i = 0; i < n; i++) if (!must[i]) { adj[i].push(i + n); adj[i + n].push(i); }
    for (const [a, b] of edges) if (role[a] !== 'none' && role[b] !== 'none') { adj[a].push(b); adj[b].push(a); adj[a + n].push(b + n); adj[b + n].push(a + n); }
    const match = maximumMatching(adj);
    return match.some((m) => m < 0) ? null : match;
  };
  let best = find();
  if (!best) return null;
  for (let i = 0; i < n; i++) {
    if (role[i] !== 'may' || best[i] < n) { if (role[i] === 'may') must[i] = true; continue; }
    must[i] = true;
    const more = find();
    if (more) best = more; else must[i] = false;
  }
  return edges.flatMap(([a, b], k) => (best[a] === b ? [k] : []));
}
