// Matchings of a graph, for writing a circled aromatic ring's bonds as alternating single and double ones.

/** A largest matching of a graph (any graph, odd rings too): each vertex's partner, or −1. Edmonds' blossom method. */
export function maximumMatching(adj: number[][]): number[] {
  const n = adj.length;
  const match = new Array<number>(n).fill(-1), p = new Array<number>(n).fill(-1), base = new Array<number>(n).fill(0);
  const used = new Array<boolean>(n).fill(false), blossom = new Array<boolean>(n).fill(false);
  const lca = (a: number, b: number) => {
    const seen = new Array<boolean>(n).fill(false);
    for (;;) { a = base[a]; seen[a] = true; if (match[a] < 0) break; a = p[match[a]]; } // bounded: each turn goes a step up the search tree, to its unmatched root
    for (;;) { b = base[b]; if (seen[b]) return b; b = p[match[b]]; } // bounded: up the same tree, whose root is in `seen`
  };
  const markPath = (v: number, b: number, child: number) => {
    while (base[v] !== b) { // bounded: up the search tree from v, to its ancestor b
      blossom[base[v]] = blossom[base[match[v]]] = true;
      p[v] = child; child = match[v]; v = p[match[v]];
    }
  };
  const findPath = (root: number): number => {
    used.fill(false); p.fill(-1);
    for (let i = 0; i < n; i++) base[i] = i;
    used[root] = true;
    const q = [root];
    for (let h = 0; h < q.length; h++) {
      const v = q[h];
      for (const to of adj[v]) {
        if (base[v] === base[to] || match[v] === to) continue;
        if (to === root || (match[to] >= 0 && p[match[to]] >= 0)) {
          const cur = lca(v, to);
          blossom.fill(false);
          markPath(v, cur, to); markPath(to, cur, v);
          for (let i = 0; i < n; i++) if (blossom[base[i]]) { base[i] = cur; if (!used[i]) { used[i] = true; q.push(i); } }
        } else if (p[to] < 0) {
          p[to] = v;
          if (match[to] < 0) return to;
          used[match[to]] = true; q.push(match[to]);
        }
      }
    }
    return -1;
  };
  // a quick start: each vertex with a free neighbour paired with it
  for (let v = 0; v < n; v++) if (match[v] < 0) for (const to of adj[v]) if (match[to] < 0) { match[v] = to; match[to] = v; break; }
  for (let v = 0; v < n; v++) {
    if (match[v] >= 0) continue;
    let u = findPath(v);
    while (u >= 0) { const pv = p[u], ppv = match[pv]; match[u] = pv; match[pv] = u; u = ppv; } // bounded: along the augmenting path, to the root
  }
  return match;
}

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
