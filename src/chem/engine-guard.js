// Keeps structures the chemistry engine can't handle away from the calls that would break it.
//
// RDKit's WebAssembly build has a small fixed stack. Writing or reading SMILES walks the molecule
// depth first, one stack frame per atom along the walk, so a long unbranched run of atoms (a
// polymer or PEG drawn in full, a long macrocycle, a big fused ring sheet) runs out of stack:
// measured with the RDKit_minimal.wasm Chemweave ships, a chain or ring of about 620 atoms, or a
// 640-atom ladder of fused rings, kills the module ("memory access out of bounds", or a hang), and
// every later request then fails (the facts the SI tab works out fail from about 590). The 2-D
// layout (set_new_coords) breaks the same way on a 900-atom chain. Reading a molfile, formulas,
// masses and R/S were fine up to 3,000 atoms; InChI and splitting into pieces hang on big fused
// ring systems.
//
// Separately, CoordGen's layout (set_new_coords(true)) takes minutes or never ends on a ring of
// about 40 atoms or more (a 34-atom ring 3.4 s, 40 atoms over 60 s; cyclosporin's 33-atom ring,
// β-cyclodextrin and C60 well under a second), so it is skipped when a structure has one
// (`hasMacrocycle`).
//
// So before a SMILES call the worker asks `tooDeep`: an upper bound on the longest walk is worked
// out from the structure's graph, and anything over DEEP_LIMIT skips the SMILES-based work (with
// TOO_DEEP said where the answer would show). The client's watchdog (client.ts) catches anything
// this misses.
/** The longest run of atoms (an upper bound) allowed into a SMILES call; failures start at about 620. */
export const DEEP_LIMIT = 500;
/** What is said instead of an answer the guard held back. */
export const TOO_DEEP = `This structure has more than ${DEEP_LIMIT} atoms in a row (through chains and rings), which is more than the chemistry engine can handle, so this can’t be calculated for it. Draw a long chain as its repeat unit in polymer brackets instead.`;
/** The largest ring CoordGen lays out in good time (see above). */
export const COORDGEN_RING_LIMIT = 36;
/**
 * Whether some bond's smallest ring has more than `limit` atoms (a macrocycle that isn't made of
 * small fused rings): for each ring bond, the shortest way round from one end to the other without it.
 */
export function hasMacrocycle(g, limit = COORDGEN_RING_LIMIT) {
    const { n } = g;
    if (n <= limit)
        return false;
    const { adj, edges } = simpleGraph(g);
    const bridge = bridgesOf(adj);
    // where each breadth-first search has been: a stamp per search, so nothing is cleared between
    // bonds (clearing an atom-sized array for every bond is quadratic in a file of many fragments)
    const stamp = new Int32Array(n);
    const dist = new Int32Array(n);
    let search = 0;
    for (const [a, b] of edges) {
        // a bond in no ring (a chain bond, or one joining two ring systems) has no way round at all
        if (bridge.has(pairKey(a, b, n)))
            continue;
        // breadth first from a to b, not using the bond a–b, no further than `limit` − 1 steps (a way
        // round of limit − 1 bonds and the bond a–b make a ring of `limit` atoms, the largest allowed)
        search++;
        stamp[a] = search;
        dist[a] = 0;
        let frontier = [a], found = false;
        while (frontier.length && !found) {
            const next = [];
            for (const v of frontier) {
                if (dist[v] >= limit - 1)
                    continue;
                for (const w of adj[v]) {
                    if ((v === a && w === b) || stamp[w] === search)
                        continue;
                    if (w === b) {
                        found = true;
                        break;
                    }
                    stamp[w] = search;
                    dist[w] = dist[v] + 1;
                    next.push(w);
                }
                if (found)
                    break;
            }
            frontier = next;
        }
        // a ring bond with no way round within the limit: its smallest ring is bigger than it
        if (!found)
            return true;
    }
    return false;
}
/** The pair a–b as one number, the same whichever way round. */
const pairKey = (a, b, n) => (a < b ? a * n + b : b * n + a);
/**
 * A graph's neighbor lists and its bonds, each bond once: bonds to atoms that aren't there and
 * bonds from an atom to itself are left out, and a bond written twice (a double bond as two lines)
 * is one bond, not a ring.
 */
function simpleGraph(g) {
    const { n } = g;
    const adj = Array.from({ length: n }, () => []);
    const edges = [];
    const seen = new Set();
    for (const [a, b] of g.edges) {
        if (a === b || !(a >= 0 && b >= 0 && a < n && b < n))
            continue;
        const k = pairKey(a, b, n);
        if (seen.has(k))
            continue;
        seen.add(k);
        adj[a].push(b);
        adj[b].push(a);
        edges.push([a, b]);
    }
    return { adj, edges };
}
/** The bonds in no ring (bridges, as `pairKey`s), by an iterative Tarjan walk. */
function bridgesOf(adj) {
    const n = adj.length;
    const tin = new Int32Array(n).fill(-1), low = new Int32Array(n);
    const bridge = new Set();
    let timer = 0;
    for (let r = 0; r < n; r++) {
        if (tin[r] >= 0)
            continue;
        const stack = [[r, -1, 0]];
        tin[r] = low[r] = timer++;
        while (stack.length) {
            const top = stack[stack.length - 1];
            const [v, parent] = top;
            if (top[2] < adj[v].length) {
                const w = adj[v][top[2]++];
                // (the bond back to the parent is skipped; the neighbor lists have each bond once)
                if (w === parent)
                    continue;
                if (tin[w] >= 0)
                    low[v] = Math.min(low[v], tin[w]);
                else {
                    tin[w] = low[w] = timer++;
                    stack.push([w, v, 0]);
                }
            }
            else {
                stack.pop();
                if (parent >= 0) {
                    low[parent] = Math.min(low[parent], low[v]);
                    if (low[v] > tin[parent])
                        bridge.add(pairKey(parent, v, n));
                }
            }
        }
    }
    return bridge;
}
/** Whether each bond (atoms counted from 0) is in a ring, of any size: not a bridge of the graph. Linear in the bonds. */
export function inRing(n, edges) {
    const { adj } = simpleGraph({ n, edges: edges });
    const bridge = bridgesOf(adj);
    return edges.map(([a, b]) => a !== b && a >= 0 && b >= 0 && a < n && b < n && !bridge.has(pairKey(a, b, n)));
}
/** A molfile or SMILES string's graph (null when it can't be read). */
export function graphOf(input) {
    const molfile = /[\r\n]/.test(input) && /M {2}END|V[23]000/.test(input);
    return molfile ? molfileGraph(input) : smilesGraph(input);
}
/**
 * A V3000 molfile's lines with each continued line joined to the next: a line ending in "-" goes on
 * in the next "M  V30" line (BIOVIA CTfile Formats, V3000 general syntax).
 */
export function joinV3000(lines) {
    const joined = [];
    const pieces = [];
    for (const l of lines) {
        const body = pieces.length ? l.replace(/^M {2}V30 ?/, '') : l;
        if (/^M {2}V30 .*-[ \t]*$/.test(l)) {
            pieces.push(body.replace(/-[ \t]*$/, ''));
        }
        else if (pieces.length) {
            pieces.push(body);
            joined.push(pieces.join(''));
            pieces.length = 0;
        }
        else {
            joined.push(body);
        }
    }
    if (pieces.length)
        joined.push(pieces.join(''));
    return joined;
}
/** A whole number in a fixed-width field: digits only, with spaces before or after them. */
const FIELD_INT = /^ *\d+ *$/;
/**
 * A V2000 bond line's two atom numbers (columns 1–3 and 4–6, BIOVIA CTfile Formats), or null when
 * either field isn't a whole number from 1 up, with spaces before or after it. An atom line (a
 * decimal point in its first six columns), a date or a property line isn't one.
 */
export function v2000BondEnds(line) {
    const a = line.slice(0, 3), b = line.slice(3, 6);
    if (!FIELD_INT.test(a) || !FIELD_INT.test(b))
        return null;
    const ends = [parseInt(a, 10), parseInt(b, 10)];
    return ends[0] >= 1 && ends[1] >= 1 ? ends : null;
}
/**
 * The atom and bond lines of a V2000 molfile (split into lines; `start`, its name line's index in
 * them, for one record of an SD file), or null for V3000 or an unreadable atom count. A blank
 * count reads as zero. The atom scan stops at "M  END", an SD file's "$$$$", 999 atoms (the most
 * three columns can state) or the end of the file, even if the counts line claims 1e8 atoms. Every line in that range
 * counts as an atom because the engine accepts some unusually written coordinates.
 * The bonds start after those atoms. With a whole bond count they are that many lines (fewer when
 * the file ends or a line isn't shaped like a bond); a bond line naming an atom the file hasn't got
 * is left out and counted in `skipped` and reading goes on, and `short` says the file gave fewer
 * bond lines than stated.
 * A damaged count (such as "1x" or "???") reads bond lines until the first line that isn't a bond
 * between two of the atoms, and no more than 999, the most three columns can state.
 */
export function v2000Lines(lines, start = 0) {
    const counts = lines[start + 3] ?? '';
    if (/V3000/.test(counts))
        return null;
    const c = v2000Counts(counts);
    if (!c)
        return null;
    // (no more than the 999 atoms three columns can state; review of PR #1085)
    const stated = Math.min(c.atoms, 999);
    const whole = c.bonds !== null;
    const m = c.bonds ?? 999;
    const first = start + 4;
    let n = 0;
    // (and never past the record's end: an SD file's next record isn't this one's atoms, so a damaged
    // record doesn't rescan the rest of the file; review of PR #1085)
    while (n < stated && first + n < lines.length && !lines[first + n].startsWith('M  END') && !lines[first + n].startsWith('$$$$'))
        n++;
    const bonds = [];
    let skipped = 0, k = 0;
    for (; k < m && first + n + k < lines.length; k++) {
        const l = lines[first + n + k];
        const ends = v2000BondEnds(l);
        if (!ends)
            break;
        // (a bond to an atom past the count is skipped, and reading goes on to the first line that isn't
        // a bond, whether the count is whole or damaged; review of PR #1085)
        if (ends[0] > n || ends[1] > n) {
            skipped++;
            continue;
        }
        bonds.push(l);
    }
    return { atoms: lines.slice(first, first + n), bonds, skipped, short: whole && k < m };
}
/**
 * A V2000 counts line's atom and bond counts (columns 1–3 and 4–6), or null when the atom count
 * isn't a number (blank is 0; the atoms read stop at "M  END" whatever it says). A bond count
 * that isn't a whole number (a damaged "1x" or "???") is null: the bonds are then read as long as
 * lines look like bonds (v2000Lines), the same in every reader.
 */
export function v2000Counts(counts) {
    const atomField = counts.slice(0, 3), bondField = counts.slice(3, 6);
    const atoms = Number(atomField);
    if (!Number.isFinite(atoms))
        return null;
    const whole = FIELD_INT.test(bondField) || /^ *$/.test(bondField);
    return { atoms, bonds: whole ? parseInt(bondField, 10) || 0 : null };
}
/**
 * The atoms and bonds of a V2000 or V3000 molfile; null when it can't be read this way. A V2000
 * file's atoms are as many as its counts line says, but no more than it has lines before "M  END"
 * (a small file may claim millions), and V3000 bonds name their atoms by the atoms' own IDs, which
 * needn't run 1, 2, 3… without gaps.
 */
export function molfileGraph(text) {
    const lines = text.split(/\r\n?|\n/);
    const counts = lines[3] ?? '';
    if (/V3000/.test(counts)) {
        // atom IDs belong to their own CTAB (a reaction or R-group file has several, each from 1)
        let ids = new Map();
        let n = 0;
        const edges = [];
        let block = '';
        for (const l of joinV3000(lines)) {
            if (!l.startsWith('M  V30'))
                continue;
            const f = l.slice(6).trim().split(/\s+/);
            if (f[0] === 'BEGIN' || f[0] === 'END') {
                block = f[0] === 'BEGIN' ? f[1] ?? '' : '';
                if (block === 'CTAB')
                    ids = new Map();
            }
            else if (block === 'ATOM' && /^\d+$/.test(f[0]) && f.length >= 2) {
                // (IDs are numbers: 01 and 1 are the same atom)
                const id = String(Number(f[0]));
                if (!ids.has(id))
                    ids.set(id, n++);
            }
            else if (block === 'BOND' && f.length >= 4) {
                // (a bond to an atom ID the CTAB doesn't have is left out)
                edges.push([ids.get(String(Number(f[2]))) ?? -1, ids.get(String(Number(f[3]))) ?? -1]);
            }
        }
        return { n, edges };
    }
    const table = v2000Lines(lines);
    if (!table)
        return null;
    const n = table.atoms.length;
    const edges = table.bonds.map((l) => {
        const [a, b] = v2000BondEnds(l);
        return [a - 1, b - 1];
    });
    return { n, edges };
}
/** The atoms and bonds of a SMILES string (reaction arrows and dots split it; text after a space is a name). */
export function smilesGraph(text) {
    const s = text.trim().split(/\s/)[0] ?? '';
    const edges = [];
    const stack = [];
    const rings = new Map();
    let n = 0, prev = -1;
    const atom = () => { if (prev >= 0)
        edges.push([prev, n]); prev = n++; };
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '[') {
            const e = s.indexOf(']', i);
            i = e < 0 ? s.length : e;
            atom();
        }
        else if ((c === 'C' && s[i + 1] === 'l') || (c === 'B' && s[i + 1] === 'r')) {
            i++;
            atom();
        }
        else if ('BCNOPSFIbcnops*'.includes(c))
            atom();
        else if (c === '(')
            stack.push(prev);
        else if (c === ')')
            prev = stack.pop() ?? prev;
        // (a dative bond, N->[Pt] or [Pt]<-N, is a bond: its arrow is not a reaction's)
        else if ((c === '-' && s[i + 1] === '>') || (c === '<' && s[i + 1] === '-'))
            i++;
        else if (c === '.' || c === '>')
            prev = -1;
        else if (c === '%' || (c >= '0' && c <= '9')) {
            const label = c === '%' ? s.slice(i + 1, i + 3) : c;
            if (c === '%')
                i += 2;
            const open = rings.get(label);
            if (open === undefined)
                rings.set(label, prev);
            else {
                rings.delete(label);
                if (open >= 0 && prev >= 0)
                    edges.push([open, prev]);
            }
        }
    }
    return { n, edges };
}
/**
 * An upper bound on the number of atoms along any path that visits no atom twice (and so on any
 * depth-first walk): ring systems (atoms joined without a bridge bond) are counted whole, and the
 * heaviest route through the tree of ring systems and chains is taken. A chain of n atoms gives n,
 * a ring or a fused ladder its whole size, a branched dendrimer its longest branch-to-branch route.
 */
export function longestPathBound(g) {
    const { n } = g;
    if (n <= 1)
        return n;
    const { adj } = simpleGraph(g);
    const bridge = bridgesOf(adj);
    const key = (a, b) => pairKey(a, b, n);
    // ring systems (joined without bridges) and their sizes
    const comp = new Int32Array(n).fill(-1);
    const size = [];
    for (let s = 0; s < n; s++) {
        if (comp[s] >= 0)
            continue;
        const id = size.length;
        let count = 0;
        const todo = [s];
        comp[s] = id;
        while (todo.length) {
            const v = todo.pop();
            count++;
            for (const w of adj[v])
                if (comp[w] < 0 && !bridge.has(key(v, w))) {
                    comp[w] = id;
                    todo.push(w);
                }
        }
        size.push(count);
    }
    // the heaviest route through the tree they make, joined by the bridges
    const tree = size.map(() => []);
    for (const k of bridge) {
        const a = Math.floor(k / n), b = k % n;
        tree[comp[a]].push(comp[b]);
        tree[comp[b]].push(comp[a]);
    }
    const down = new Float64Array(size.length);
    const seen = new Uint8Array(size.length);
    let best = 0;
    for (let r = 0; r < size.length; r++) {
        if (seen[r])
            continue;
        const order = [];
        const parent = new Map([[r, -1]]);
        const todo = [r];
        seen[r] = 1;
        while (todo.length) {
            const v = todo.pop();
            order.push(v);
            for (const w of tree[v])
                if (!seen[w]) {
                    seen[w] = 1;
                    parent.set(w, v);
                    todo.push(w);
                }
        }
        for (let k = order.length - 1; k >= 0; k--) {
            const v = order[k];
            let a = 0, b = 0;
            for (const w of tree[v]) {
                if (w === parent.get(v))
                    continue;
                if (down[w] > a) {
                    b = a;
                    a = down[w];
                }
                else if (down[w] > b)
                    b = down[w];
            }
            down[v] = size[v] + a;
            best = Math.max(best, size[v] + a + b);
        }
    }
    return best;
}
/** Whether a molfile or SMILES string may have a run of atoms too long for the engine's SMILES calls. */
export function tooDeep(input) {
    if (!input)
        return false;
    const molfile = /\n/.test(input) && /M {2}END|V[23]000/.test(input);
    // (quick ways out: a structure with no more atoms than the limit can't have a longer run)
    if (!molfile && input.length <= DEEP_LIMIT)
        return false;
    const g = graphOf(input);
    if (!g || g.n <= DEEP_LIMIT)
        return false;
    return longestPathBound(g) > DEEP_LIMIT;
}
