// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// A step's settings (the pairs the person chose, 1,2-shifts, lines that slide) turned into the
// full pairing the animation runs on, with every request checked against the two structures.
import { matchNodes, matchConnectivity, matchFragments, matchEquivalent, matchBonds, motion } from './match';
import { turnPairs, mirroredRings } from './turn';
export class MappingError extends Error {
}
/**
 * The pairing that carries the most bonds; of those that carry as many, the one that moves the
 * atoms least (a symmetric structure paired either way round). The one that pairs more atoms wins
 * when its atoms are about as close to their places as the other's (a lone ion carries no bond,
 * and a pairing that leaves it out would move less for having less to move), not when it gets
 * there by putting atoms far from where they were drawn.
 */
export function bestPairing(A, B, cands) {
    let pick = new Map();
    let best = -1, bestMove = Infinity, bestRms = 0;
    // how far off an atom may be, on average, for a pairing of more atoms to count as no worse: half a bond
    const lens = [...A.bonds.values()].map((b) => { const p = A.nodes.get(b.b)?.p, q = A.nodes.get(b.e)?.p; return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0; }).filter((l) => l > 0);
    const comparable = 0.5 * (lens.length ? lens.reduce((s, l) => s + l, 0) / lens.length : 30);
    for (const c of cands) {
        if (!c.size)
            continue;
        const n = matchBonds(A, B, c).size;
        if (n < best)
            continue;
        const move = motion(A, B, c);
        const rms = Math.sqrt(move / c.size);
        const take = n > best || (c.size === pick.size ? move < bestMove - 1e-6 : c.size > pick.size ? rms <= bestRms + comparable : bestRms > rms + comparable);
        if (take) {
            best = n;
            pick = c;
            bestMove = move;
            bestRms = rms;
        }
    }
    return pick;
}
/**
 * The full pairing for one step. `equiv` says the two drawings are one molecule redrawn (an
 * equivalency sign), so they pair by connectivity first.
 */
export function resolve(cfg, A, B, equiv = false) {
    const name = (sc, k) => sc.nameOf(k);
    const forced = new Map();
    const claimed = new Map();
    for (const [a, b] of cfg.pairs ?? []) {
        if (!A.nodes.has(a))
            throw new MappingError(`The starting structure has no atom ${name(A, a)}.`);
        if (!B.nodes.has(b))
            throw new MappingError(`The product has no atom ${name(B, b)}.`);
        if (claimed.has(b))
            throw new MappingError(`Product atom ${name(B, b)} is paired with both ${name(A, claimed.get(b))} and ${name(A, a)}; each atom can have one partner.`);
        claimed.set(b, a);
        forced.set(a, b);
    }
    let nmap;
    if (cfg.exact && cfg.pairs)
        nmap = forced;
    else if (equiv) {
        // the pairs chosen by hand pin the search, so the rest of a symmetric molecule's pairing
        // follows them; where no pairing of the bonds honours them, they are imposed on the best one,
        // each product atom keeping one partner (review F140)
        let iso = forced.size ? matchEquivalent(A, B, undefined, forced) : new Map();
        if (!iso.size) {
            iso = matchEquivalent(A, B);
            if (forced.size) {
                const taken = new Set(forced.values());
                const keep = new Map([...iso].filter(([k, v]) => !forced.has(k) && !taken.has(v)));
                for (const [k, v] of forced)
                    keep.set(k, v);
                iso = keep;
            }
        }
        nmap = iso.size ? iso : matchNodes(A, B, forced);
    }
    else {
        // Four ways to pair, kept as candidates: position over the whole structure, position per
        // drawn fragment, connectivity grown along the bonds, and connectivity per fragment.
        // Whichever carries the most bonds wins.
        let cands = [
            matchNodes(A, B, forced),
            matchConnectivity(A, B, forced),
            matchFragments(A, B, forced),
            matchFragments(A, B, forced, matchConnectivity),
        ];
        if (forced.size) {
            // a pair the person asked for is not a hint: keep candidates that honour every one, or
            // impose them on the others
            const keep = cands.filter((c) => c.size && [...forced].every(([k, v]) => c.get(k) === v));
            if (keep.length)
                cands = keep;
            else {
                cands = cands.filter((c) => c.size).map((c) => {
                    const taken = new Set(forced.values());
                    const m = new Map([...c].filter(([k, v]) => !forced.has(k) && !taken.has(v)));
                    for (const [k, v] of forced)
                        m.set(k, v);
                    return m;
                });
            }
        }
        nmap = bestPairing(A, B, cands);
    }
    if (!(cfg.exact && cfg.pairs)) {
        // an atom that swapped sides while its group turned about a bond is only found once the turn is known
        const taken = new Set(nmap.values());
        for (const [k, v] of turnPairs(A, B, nmap)) {
            if (!nmap.has(k) && !taken.has(v)) {
                nmap.set(k, v);
                taken.add(v);
            }
        }
    }
    const bmap = matchBonds(A, B, nmap);
    const shifts = new Map();
    for (const [u, v, dest] of cfg.shifts ?? []) {
        for (const k of [u, v, dest])
            if (!A.nodes.has(k))
                throw new MappingError(`Shift ${name(A, u)}–${name(A, v)} → ${name(A, dest)}: the starting structure has no atom ${name(A, k)}.`);
        const ab = A.bondBetween(u, v);
        const label = `Shift ${name(A, u)}–${name(A, v)} → ${name(A, dest)}`;
        if (ab === undefined)
            throw new MappingError(`${label}: ${name(A, u)}–${name(A, v)} is not a bond.`);
        if (bmap.has(ab))
            throw new MappingError(`${label}: the pairing keeps that bond in the product, so it has nowhere to shift to. Drop the shift, or pair its atoms differently so the bond breaks.`);
        const movers = [u, v].filter((x) => A.nbr.get(x).includes(dest));
        if (movers.length !== 1)
            throw new MappingError(`${label}: exactly one end of the bond must be bonded to ${name(A, dest)}.`);
        const mover = movers[0];
        const anchor = mover === u ? v : u;
        for (const [k, role] of [[anchor, 'staying'], [mover, 'moving'], [dest, 'destination']]) {
            if (!nmap.has(k))
                throw new MappingError(`${label}: the ${role} atom ${name(A, k)} has no partner.`);
        }
        const tgt = B.bondBetween(nmap.get(anchor), nmap.get(dest));
        if (tgt === undefined)
            throw new MappingError(`${label}: the product has no bond ${name(B, nmap.get(anchor))}–${name(B, nmap.get(dest))} for it to become.`);
        shifts.set(ab, { tgt, mover, dest });
    }
    const slides = [];
    for (const [[s1, s2], [t1, t2]] of cfg.slides ?? []) {
        const label = `Slide ${name(A, s1)}–${name(A, s2)} → ${name(A, t1)}–${name(A, t2)}`;
        for (const k of [s1, s2, t1, t2])
            if (!A.nodes.has(k))
                throw new MappingError(`${label}: the starting structure has no atom ${name(A, k)}.`);
        const src = A.bondBetween(s1, s2);
        if (src === undefined)
            throw new MappingError(`${label}: that is not a bond.`);
        if (A.bonds.get(src).order !== 2)
            throw new MappingError(`${label}: only a double bond has a second line to move.`);
        for (const k of [t1, t2])
            if (!nmap.has(k))
                throw new MappingError(`${label}: atom ${name(A, k)} has no partner.`);
        const tgtB = B.bondBetween(nmap.get(t1), nmap.get(t2));
        if (tgtB === undefined)
            throw new MappingError(`${label}: the product has no bond there to move onto.`);
        const tgtA = A.bondBetween(t1, t2) ?? null;
        if (tgtA !== null && A.bonds.get(tgtA).order === 2 && B.bonds.get(tgtB).order === 2)
            throw new MappingError(`${label}: that bond is already double in both structures.`);
        slides.push({ src, tu: t1, tv: t2, tgtA, tgtB });
    }
    return { nmap, bmap, shifts, slides };
}
/** What a pairing does: what carries over, what breaks and what forms. */
export function summary(A, B, m, kekule) {
    const inv = new Set(m.nmap.values());
    const carriedB = new Set([...m.bmap.values(), ...[...m.shifts.values()].map((s) => s.tgt)]);
    const piLost = [], piGained = [];
    const carried = [...m.bmap, ...[...m.shifts].map(([k, s]) => [k, s.tgt])];
    for (const [ka, kb] of carried) {
        if (kekule?.has(ka))
            continue;
        const a = A.bonds.get(ka), b = B.bonds.get(kb);
        if (!a || !b || !Number.isInteger(a.order) || !Number.isInteger(b.order))
            continue;
        // (an aromatic bond, dashed or in a circle ring, is no whole count of pairs: a Kekulé ring
        // drawn again as aromatic makes and breaks no π bond)
        if (a.aromatic || b.aromatic || a.delocal || b.delocal)
            continue;
        for (let i = b.order; i < a.order; i++)
            piLost.push([a.b, a.e]);
        for (let i = a.order; i < b.order; i++)
            piGained.push([b.b, b.e]);
    }
    return {
        piLost, piGained,
        paired: m.nmap.size, startAtoms: A.nodes.size, productAtoms: B.nodes.size,
        carried: m.bmap.size, startBonds: A.bonds.size, productBonds: B.bonds.size,
        breaking: [...A.bonds].filter(([k]) => !m.bmap.has(k) && !m.shifts.has(k)).map(([, b]) => [b.b, b.e]),
        forming: [...B.bonds].filter(([k]) => !carriedB.has(k)).map(([, b]) => [b.b, b.e]),
        unpairedStart: [...A.nodes.keys()].filter((k) => !m.nmap.has(k)),
        unpairedProduct: [...B.nodes.keys()].filter((k) => !inv.has(k)),
        mirroredRings: mirroredRings(A, B, m.nmap),
    };
}
