// Chemistry ▸ Reactions and Schemes ▸ Map Atoms: which atom goes where across each reaction step,
// as atom-atom map numbers. Each starting material is laid onto the products along its bonds,
// element to element, keeping as many of its bonds as it can (the fewest bonds made and broken).
// Where that leaves a choice, the pairing Animate Reaction uses breaks the tie (on steps of up to
// about 50 atoms a side), and pairs chosen by hand in its pairing editor are kept, so fixing a pair
// there fixes the map too.
import { kindIn, rootedKey, samePairing } from './kind';
import { reactionSteps, schemeItems, plainMeasure } from '../chem/reaction';
import { planOf, configOf, savedMorph } from './clip';
import { sceneOf } from './scene';
import { atomNumbers } from './numbers';
import { resolve } from './mapping';
import { matchBonds, matchEquivalent } from './match';
import { mapColour } from '../render/atom-marks';
/**
 * Turn step i of a plan (across an equivalency sign) as Animate Reaction pairs it, when its two
 * structures are one molecule drawn twice: every atom paired along the bonds, from structure i to
 * structure i + 1, with the pairs chosen by hand for it kept. Null when they are not (or the
 * pairing can't be found).
 */
function sameMolecule(doc, plan, i, r, nums) {
    try {
        const F = sceneOf(doc, plan.groups[i], r, nums), T = sceneOf(doc, plan.groups[i + 1], r, nums);
        if (F.nodes.size !== T.nodes.size || !matchEquivalent(F, T).size)
            return null;
        // (the matcher pairs by bonds and labels only: the same bond orders and charges too, so
        // cyclohexene is not taken as cyclohexane redrawn; a Kekulé structure drawn the other way still is)
        const tally = (S) => [...[...S.bonds.values()].map((b) => 'b' + b.order), ...[...S.nodes.values()].map((n) => 'q' + (n.charge?.value ?? 0))].sort().join();
        if (tally(F) !== tally(T))
            return null;
        const got = resolve(configOf(savedMorph(doc, plan, i), F, T), F, T, true).nmap;
        return got.size ? got : null;
    }
    catch {
        return null;
    }
}
/**
 * Map numbers for one reaction step (`arrow`) or every step of the drawing. Steps are taken in the
 * order the scheme runs, so a product that starts the next step keeps its numbers there, and new
 * starting materials get the next free numbers.
 */
export function mapAtoms(doc, r, opts = {}) {
    const m = opts.measure ?? plainMeasure(doc);
    const out = { numbers: new Map(), made: [], broken: [], steps: 0, unmatched: 0, errors: [] };
    const arrows = opts.arrow !== undefined ? [opts.arrow] : schemeOrder(doc, m);
    let next = 1;
    let shown;
    /** Map numbers already in use, when mapping one step (its starting materials keep theirs). */
    let inUse = null;
    /** That step's products. */
    let products = [];
    for (const arrow of arrows) {
        const plan = planOf(doc, { arrow, measure: m });
        const k = plan.kinds.indexOf('morph');
        if (k < 0)
            continue;
        if (!plan.groups[k]?.length || !plan.groups[k + 1]?.length)
            continue;
        // (with the atom numbers shown, so a message about a saved pairing names atoms by them)
        const nums = shown ??= atomNumbers(doc);
        // The structures across an equivalency sign from the starting materials or the products are
        // the same molecules redrawn, not more of them: they take the numbers of the ones they redraw,
        // paired atom for atom as Animate Reaction turns them (with a pairing chosen there kept). A
        // structure on that side that is not the same molecule as the one next to it (a second
        // starting material beside a redrawn one) is one more starting material or product.
        const turns = [];
        const sideOf = (from, back) => {
            const own = [...plan.groups[from]];
            for (let j = 0; j < plan.kinds.length; j++) {
                const i = back ? from - 1 - j : from + j;
                if (i < 0 || i >= plan.kinds.length || plan.kinds[i] !== 'turn')
                    break;
                // (only two structures an equivalency sign joins can be one redrawn: in A + A = A′ the first
                // A is a second equivalent, split off only because a sign is on its side)
                const nmap = plan.signs?.[i] ? sameMolecule(doc, plan, i, r, nums) : null;
                if (nmap)
                    turns.push({ i, back, nmap });
                else
                    own.push(...plan.groups[back ? i : i + 1]);
            }
            return own;
        };
        const start = sideOf(k, true), end = sideOf(k + 1, false);
        const A = sceneOf(doc, start, r, nums), B = sceneOf(doc, end, r, nums);
        let cfg = configOf(doc.arrows.get(arrow)?.morph, A, B);
        let hint;
        try {
            // (the animation's own pairing only breaks ties, and takes seconds on a big step: there, only
            // the pairs chosen by hand are used, however many there are (review F645); with 'Use only
            // my pairs' the pairing is just those pairs, checked as on a small step)
            hint = A.nodes.size * B.nodes.size > HINT_LIMIT && !(cfg.exact && cfg.pairs) ? handPairs(A, B, cfg.pairs) : resolve(cfg, A, B).nmap;
        }
        catch (e) {
            out.errors.push(e.message);
            // pairs saved in Animate Reaction that no longer fit: the ones that still fit are kept (with
            // 'Use only my pairs' still on), and the rest is the matcher's to find; on a big step the
            // animation's pairing is not worked out either, bounded as for any big step
            const fit = handPairs(A, B, cfg.pairs);
            const exact = !!cfg.exact && fit.size > 0;
            const { pairs: _p, exact: _e, ...rest } = cfg;
            cfg = { ...rest, ...(fit.size ? { pairs: [...fit] } : {}), ...(exact ? { exact } : {}) };
            if (A.nodes.size * B.nodes.size > HINT_LIMIT && !exact)
                hint = fit;
            else {
                try {
                    hint = resolve(cfg, A, B).nmap;
                }
                catch {
                    // (still refused: only the pairs that fit, with 'Use only my pairs' as it was)
                    cfg = { ...(fit.size ? { pairs: [...fit] } : {}), ...(exact ? { exact } : {}) };
                    hint = exact ? fit : resolve(cfg, A, B).nmap;
                }
            }
        }
        out.steps++;
        const nmap = cfg.exact && cfg.pairs ? sameElement(doc, hint) : chemMap(doc, A, B, hint, new Map(cfg.pairs ?? []));
        const bmap = matchBonds(A, B, nmap);
        if (opts.arrow !== undefined && !inUse) {
            // one step mapped again: its starting materials keep the numbers they have (from the step
            // before, so the two still agree), and new ones go on from the highest number in the
            // drawing, so none is given twice (a product the map leaves alone keeps its number, and the
            // step after still has it)
            inUse = new Set();
            for (const a of doc.atoms.values())
                if (a.mapNo)
                    next = Math.max(next, a.mapNo + 1);
            products = end;
        }
        for (const id of readingOrder(doc, start)) {
            if (out.numbers.has(id))
                continue;
            const had = inUse ? doc.atoms.get(id)?.mapNo : undefined;
            if (had && !inUse.has(had)) {
                out.numbers.set(id, had);
                inUse.add(had);
            }
            else
                out.numbers.set(id, next++);
        }
        for (const [a, b] of nmap) {
            const n = out.numbers.get(Number(a));
            if (n !== undefined && !out.numbers.has(Number(b)))
                out.numbers.set(Number(b), n);
        }
        out.unmatched += end.filter((id) => !out.numbers.has(id)).length;
        // each redrawn copy, out from the step along its equivalency signs, takes its partner's numbers
        for (const { back, nmap: pairs } of turns) {
            for (const [a, b] of pairs) {
                const [from, to] = back ? [Number(b), Number(a)] : [Number(a), Number(b)];
                const n = out.numbers.get(from);
                if (n !== undefined && !out.numbers.has(to))
                    out.numbers.set(to, n);
            }
        }
        const kept = new Set(bmap.values());
        for (const key of A.bonds.keys())
            if (!bmap.has(key))
                out.broken.push(Number(key));
        for (const key of B.bonds.keys())
            if (!kept.has(key))
                out.made.push(Number(key));
    }
    // a product atom the step's map leaves without a partner keeps the number it had (the step after
    // pairs it by that number), unless the map gives that number to another atom now
    const given = new Set(out.numbers.values());
    for (const id of products) {
        if (out.numbers.has(id))
            continue;
        const had = doc.atoms.get(id)?.mapNo;
        if (had && !given.has(had)) {
            out.numbers.set(id, had);
            given.add(had);
        }
    }
    return out;
}
/** The pairs chosen by hand whose atoms are still there, each atom in one pair at most. */
function handPairs(A, B, pairs) {
    const out = new Map();
    const taken = new Set();
    for (const [a, b] of pairs ?? []) {
        if (!A.nodes.has(a) || !B.nodes.has(b) || out.has(a) || taken.has(b))
            continue;
        out.set(a, b);
        taken.add(b);
    }
    return out;
}
/** Atoms on one side times the other above which the animation's pairing is not worked out for a step. */
const HINT_LIMIT = 50 * 50;
const kindsOf = (doc) => {
    const seen = new Map();
    return (k) => {
        if (seen.has(k))
            return seen.get(k);
        const a = doc.atoms.get(Number(k));
        const kind = a ? kindIn(doc, a) : undefined;
        seen.set(k, kind);
        return kind;
    };
};
/** Only pairs of atoms of the same element: those chosen by hand (a hydrogen with a deuterium, R with Ar) are the person's to make, so only the element is held to. */
function sameElement(doc, m) {
    const z = (k) => doc.atoms.get(Number(k))?.z;
    return new Map([...m].filter(([a, b]) => z(a) === z(b)));
}
/**
 * Starting-material atoms (A) to product atoms (B), element to element, keeping as many bonds as
 * possible. Pairs in `forced` (chosen by hand) come first; `hint` (the animation's pairing) breaks ties.
 */
export function chemMap(doc, A, B, hint, forced = new Map()) {
    const info = kindsOf(doc);
    /** The key atoms are grouped by (a plain atom with the labels written with it). */
    const z = (k) => { const i = info(k); return i?.main ?? i?.key; };
    /**
     * 2 for two group labels written with the same atom their bonds meet, one with more than carbon
     * and hydrogen, that are an acid or alcohol and its ester or ether (CO2H and CO2Me, CH2OH and
     * CH2OAc): the same up to their first atoms other than carbon, and one of them no more than that
     * (see AtomKind.core). They pair as that atom would, rather than each with a plain carbon on the
     * other side (the chain turned end to end). Two esters (CO2Me and CO2Et), or OMe and OAc, are
     * other groups, as before.
     */
    // (only for a label with more of its kind on its own side than on the other, and a partner with
    // more on its: an unchanged HO2C–CH2–CO2Me keeps each label with its own, never acid with ester)
    const tally = (sc) => {
        const n = new Map();
        for (const k of sc.nodes.keys()) {
            const key = info(k)?.key;
            if (key)
                n.set(key, (n.get(key) ?? 0) + 1);
        }
        return n;
    };
    const countA = tally(A), countB = tally(B);
    const spare = (key, own, other) => (own.get(key) ?? 0) > (other.get(key) ?? 0);
    const twin = (x, y) => {
        const p = info(x), q = info(y);
        if (!p?.attach || !q?.attach || p.key === q.key || !p.key.startsWith('group:') || !q.key.startsWith('group:'))
            return 0;
        if (!spare(p.key, countA, countB) || !spare(q.key, countB, countA))
            return 0;
        return p.attach === q.attach && !!p.written && !!q.written && (!!p.main || !!q.main) && p.core === q.core && !!p.bare !== !!q.bare ? 2 : 0;
    };
    const same = (x, y) => samePairing(info(x), info(y)) || twin(x, y) > 0;
    // Exact group matches and matches through a plain atom use separate buckets.
    // For a non-group kind, the exact key also determines its main ?? key value.
    const bucket = (atoms, includeSkeleton = false) => {
        const by = new Map();
        const add = (key, atom) => {
            const list = by.get(key);
            if (list)
                list.push(atom);
            else
                by.set(key, [atom]);
        };
        for (const atom of atoms) {
            const i = info(atom);
            if (!i)
                continue;
            if (i.key.startsWith('group:')) {
                add(`k:${i.key}`, atom);
                if (i.main)
                    add(`g:${i.main}`, atom);
            }
            else {
                add(`p:${i.main ?? i.key}`, atom);
            }
            if (includeSkeleton && i.skeleton)
                add(`s:${i.skeleton}`, atom);
        }
        return by;
    };
    /** The buckets that satisfy samePairing, plus equal skeletons for the leftover pass. */
    const bucketsFor = (by, x, includeSkeleton = false) => {
        const i = info(x);
        if (!i)
            return [];
        const main = i.main ?? i.key;
        const keys = i.key.startsWith('group:') ? [`k:${i.key}`, `p:${main}`] : [`p:${main}`, `g:${main}`];
        if (includeSkeleton && i.skeleton)
            keys.push(`s:${i.skeleton}`);
        const lists = [];
        for (const key of keys) {
            const list = by.get(key);
            if (list)
                lists.push(list);
        }
        // (an acid's ester or an alcohol's ether, see twin: kept under the atom its bonds meet; from either side)
        if (i.key.startsWith('group:') && i.attach) {
            const other = by.get(`g:${i.attach}`)?.filter((y) => (A.nodes.has(x) ? twin(x, y) : twin(y, x)) > 0);
            if (other?.length)
                lists.push(other);
        }
        return lists;
    };
    const byKindB = bucket(B.nodes.keys());
    const orderB = new Map([...B.nodes.keys()].map((y, i) => [y, i]));
    /**
     * For a group label and a plain atom: how many of the atoms the label's own atom is bonded to in
     * the group are bonded to the plain atom too (2 for MeO2C's carbon and an acid's, none for a
     * methyl's), twice over.
     */
    const near = (x, y) => {
        const [g, p, sc] = info(x)?.around ? [x, y, B] : info(y)?.around ? [y, x, A] : [null, null, null];
        if (!g || !p || !sc || info(p)?.attach)
            return 0;
        const left = [...info(g).around];
        let n = 0;
        for (const v of sc.nbr.get(p) ?? []) {
            const i = left.indexOf(info(v)?.key ?? '');
            if (i >= 0) {
                left.splice(i, 1);
                n++;
            }
        }
        return 2 * n;
    };
    /** 1 for two atoms that are exactly alike, a CD3 label with a CD3 label rather than with a CH3 (they may pair, as a CD3 with a drawn carbon) */
    const exact = (x, y) => (info(x)?.key === info(y)?.key ? 1 : 0);
    const order = (sc, u, v) => { const k = sc.bondBetween(u, v); return k === undefined ? 0 : sc.bonds.get(k).order; };
    const deg = (sc, u) => (sc.nbr.get(u) ?? []).length;
    const ringA = ringAtoms(A), ringB = ringAtoms(B);
    // (a group label as the atom its bonds meet would be drawn out: Ph as a ring carbon with three neighbours)
    const inRing = (ring, u) => ring.has(u) || !!info(u)?.ring;
    const degOf = (sc, u) => deg(sc, u) + (info(u)?.inner ?? 0);
    /** How alike two atoms are: in a ring or not, and the same number of neighbours. */
    const alike = (x, y) => (ringA.has(x) === ringB.has(y) ? 3 : 0) + (deg(A, x) === deg(B, y) ? 2 : 0);
    /** The same, with a group label taken as drawn out: 5 when both match. */
    const shape = (x, y) => (inRing(ringA, x) === inRing(ringB, y) ? 3 : 0) + (degOf(A, x) === degOf(B, y) ? 2 : 0);
    /**
     * A group label and an atom of the element its bonds meet, drawn out on the other side (Ph with
     * the ring carbon it is bonded through, Boc with the carbamate carbon), or two groups written
     * with that atom (CO2Me with CO2H): paired only beside a pair already made, keeping the bond
     * between them, and never one abbreviation with another (Ph with Boc).
     */
    const through = (x, y) => {
        if (!x || !y || x.key === y.key)
            return false;
        // (two labels for one skeleton, Ph and Cy as a ring is hydrogenated, Ph3P and PPh3; or two written with that atom when one has
        // more than carbon and hydrogen, CO2Me and CO2H, C6H5 and C6H4NO2, CH2CH3 and CH2CH2Br; never two hydrocarbons, C6H5 and C2H5)
        if (x.attach && y.attach) {
            if (x.skeleton && x.skeleton === y.skeleton)
                return true;
            return x.attach === y.attach && !!x.written && !!y.written && (!!x.main || !!y.main);
        }
        return x.attach ? x.attach === y.key : !!y.attach && y.attach === x.key;
    };
    /** Pair along the bonds out from the pairs already made, as far as it goes. */
    const grow = (m, used, from = [...m], added) => {
        const queue = from.slice();
        for (let q = 0; q < queue.length; q++) {
            const [a, b] = queue[q];
            for (const y of B.nbr.get(b) ?? []) {
                if (used.has(y))
                    continue;
                let best = null, bestScore = -1;
                // (an acid or ester twin only where no label exactly like y is left beside a: an unchanged
                // ester stays with its ester even when the step as a whole has an acid to spare)
                const exactLeft = (A.nbr.get(a) ?? []).some((x) => !m.has(x) && exact(x, y) > 0 && !!info(x)?.key.startsWith('group:'));
                for (const x of A.nbr.get(a) ?? []) {
                    if (m.has(x) || !same(x, y))
                        continue;
                    const tw = twin(x, y);
                    if (tw && exactLeft)
                        continue;
                    const score = (order(A, a, x) === order(B, b, y) ? 4 : 0) + alike(x, y) + (hint.get(x) === y ? 1 : 0) + exact(x, y) + near(x, y) + tw;
                    if (score > bestScore) {
                        best = x;
                        bestScore = score;
                    }
                }
                if (best === null)
                    continue;
                m.set(best, y);
                used.add(y);
                queue.push([best, y]);
                added?.push([best, y]);
            }
        }
    };
    /** Bonds of these starting-material atoms that the pairing keeps (×10), and those kept with the same order. */
    const keeps = (m, atoms) => {
        let n = 0;
        for (const u of atoms) {
            for (const v of A.nbr.get(u) ?? []) {
                if (u >= v || !m.has(u) || !m.has(v))
                    continue;
                const o = order(B, m.get(u), m.get(v));
                if (o)
                    n += 10 + (o === order(A, u, v) ? 1 : 0);
            }
        }
        return n;
    };
    const m = sameElement(doc, forced);
    const used = new Set(m.values());
    grow(m, used);
    /** The most bonds a starting material's pairing can keep: every one, with its order. */
    const allKept = (atoms) => {
        let n = 0;
        for (const u of atoms)
            for (const v of A.nbr.get(u) ?? [])
                if (u < v)
                    n += 11;
        return n;
    };
    // Each starting material in turn, biggest first, from the seed pair that keeps most of its
    // bonds; then again for what is left of each, so one that falls apart into several products
    // (a Boc group off as CO2 and isobutylene, an acetate as acetic acid, a retro-Diels–Alder) is
    // paired with all of them. A later round only takes a pairing that keeps another bond.
    for (let round = 0, more = true; more && round < 8; round++) {
        more = false;
        // (in the first round, a structure that would keep none of its bonds waits until the others
        // are laid on, so a benzene that is acylated doesn't take the acyl chloride's carbonyl carbon)
        const queue = components(A).sort((p, q) => q.length - p.length).map((frag) => ({ frag, late: false }));
        for (let qi = 0; qi < queue.length; qi++) {
            const { frag, late } = queue[qi];
            if (frag.every((x) => m.has(x)))
                continue;
            const free = frag.filter((x) => !m.has(x));
            // every atom as a seed for a small structure; for a big one, the rarest element's atoms (a lone
            // N or O rather than every carbon) and those the animation paired, to keep this quick. Rarest
            // among the kinds the products still have, so a lone Cl that leaves doesn't leave no seed
            const count = new Map();
            // (a kind with a partner on the other side: a Ph label with none there seeds nothing; kept by
            // the atom's exact kind (what decides its buckets and its twins), so a CO2Me label with no partner doesn't
            // stand for a plain carbon that has one)
            // (made afresh for each structure, before any pair is taken, so `used` is the same for every lookup in it)
            const partner = new Map();
            const has = (x) => {
                // (the key alone is not enough: Boc and CO2tBu are one group key but fall in other buckets, by main)
                const i = info(x);
                const k = i ? JSON.stringify([i.key, i.main, i.attach, i.written, i.core, i.bare]) : '';
                if (!partner.has(k))
                    partner.set(k, bucketsFor(byKindB, x).some((list) => list.some((y) => !used.has(y))));
                return partner.get(k);
            };
            for (const x of free)
                if (has(x))
                    count.set(z(x), (count.get(z(x)) ?? 0) + 1);
            if (!count.size)
                continue;
            const rare = Math.min(...count.values());
            const big = free.length * B.nodes.size > 20000;
            const seeds = big ? free.filter((x) => count.get(z(x)) === rare || hint.has(x)).slice(0, 60) : free;
            // seed pairs to try: all of them, in drawing order, when there are few; for a big structure the
            // likeliest first (the animation's pair, then atoms most alike), as many as time allows
            let tries = [];
            for (const x of seeds) {
                // Merge the disjoint buckets (each in drawing order) to keep the original drawing order.
                const lists = bucketsFor(byKindB, x);
                const at = lists.map(() => 0);
                for (;;) {
                    let k = -1;
                    for (let l = 0; l < lists.length; l++)
                        if (at[l] < lists[l].length && (k < 0 || orderB.get(lists[l][at[l]]) < orderB.get(lists[k][at[k]])))
                            k = l;
                    if (k < 0)
                        break;
                    const y = lists[k][at[k]++];
                    if (!used.has(y))
                        tries.push([x, y]);
                }
            }
            const budget = Math.max(400, Math.floor(TRIAL_BUDGET / (A.nodes.size + B.nodes.size)));
            const pruned = tries.length > budget;
            if (pruned) {
                const rank = ([x, y]) => (hint.get(x) === y ? 100 : 0) + alike(x, y);
                tries = tries.map((t, i) => ({ t, r: rank(t), i })).sort((p, q) => q.r - p.r || p.i - q.i).slice(0, budget).map((o) => o.t);
            }
            const before = keeps(m, frag), most = allKept(frag);
            let best = null;
            // Each try is laid on the pairing so far and taken off again, keeping only the pairs it adds:
            // the pairing so far has already grown as far as it goes, so only the new seed's pairs can grow
            // (copying the whole pairing for every try made a step of many small structures slow).
            const tm = m;
            for (const [x, y] of tries) {
                const added = [[x, y]];
                tm.set(x, y);
                used.add(y);
                grow(tm, used, [[x, y]], added);
                let agree = 0, like = 0;
                for (const k of frag) {
                    if (!tm.has(k))
                        continue;
                    if (hint.get(k) === tm.get(k))
                        agree++;
                    like += alike(k, tm.get(k)) + exact(k, tm.get(k)) + near(k, tm.get(k)) + twin(k, tm.get(k));
                }
                // most bonds kept, then atoms most like their partners (a methyl to a methyl, not to a ring carbon)
                const kept = keeps(tm, frag);
                const score = kept * 1000 + like * 10 + frag.filter((k) => tm.has(k)).length * 5 + agree;
                if (!best || score > best.score)
                    best = { pairs: added, score, kept };
                for (const [a, b] of added) {
                    tm.delete(a);
                    used.delete(b);
                }
                // (cut short, a structure laid on with every bond kept: nothing better to find)
                if (pruned && kept === most)
                    break;
            }
            if (best && round === 0 && !late && best.kept === 0 && frag.length > 1) {
                queue.push({ frag, late: true });
                continue;
            }
            if (best && (round === 0 || best.kept > before)) {
                for (const [a, b] of best.pairs) {
                    m.set(a, b);
                    used.add(b);
                }
                more = true;
            }
        }
    }
    // Then a group label beside a pair already made, with the atom it is bonded through drawn out
    // on the other side (on either side: the label can be the starting material's or the product's).
    // It may take that atom from a plain atom on the same anchor when it is clearly more like it
    // (anisole's Ph label, not its methyl, is the ring carbon of the drawn phenol); the plain atom is
    // then left unpaired. A pair chosen by hand is never taken.
    const owner = new Map([...m].map(([a, b]) => [b, a]));
    /** The atoms drawn out from `x` away from `anchor`, as a group's skeleton (see rootedKey), or null when they run back to it or past `most` atoms. */
    const drawnKey = (sc, x, anchor, most) => {
        const ids = [x], at = new Map([[x, 0]]);
        for (let i = 0; i < ids.length; i++) {
            for (const v of sc.nbr.get(ids[i]) ?? []) {
                if (v === anchor) {
                    if (i > 0)
                        return null;
                    continue;
                }
                if (at.has(v))
                    continue;
                if (info(v)?.attach || ids.length > most)
                    return null;
                at.set(v, ids.length);
                ids.push(v);
            }
        }
        const nodes = ids.map((k) => info(k)?.key ?? '');
        const keep = nodes.map((k, i) => i === 0 || !/^1(?:$|\+)/.test(k));
        const edges = [];
        for (const u of ids)
            for (const v of sc.nbr.get(u) ?? [])
                if (at.has(v) && at.get(u) < at.get(v))
                    edges.push([at.get(u), at.get(v), order(sc, u, v)]);
        return rootedKey(nodes.map((k) => k.replace(/\+.*$/, '')), edges, keep, false);
    };
    /** Whether the atoms drawn out from plain atom `p` (beside `anchor`) are those of group label `g`: Ph a ring of six carbons, never Boc an isopropyl. */
    const drawnAs = (sc, p, anchor, g) => {
        const sk = info(g)?.skeleton;
        return !sk || drawnKey(sc, p, anchor, sk.split('|')[0].split('.').length + 1) === sk;
    };
    const besides = () => {
        for (let added = true; added;) {
            added = false;
            // (from each side: P the side of the unpaired atom, Q the other; `to`/`from` the pairs read P to Q and back)
            for (const fromA of [true, false]) {
                const P = fromA ? A : B, Q = fromA ? B : A;
                const to = fromA ? m : owner, from = fromA ? owner : m;
                const sh = (p, q) => (fromA ? shape(p, q) : shape(q, p));
                const ok = (p, q) => (fromA ? through(info(p), info(q)) : through(info(q), info(p)));
                for (const x of P.nodes.keys()) {
                    if (to.has(x))
                        continue;
                    // (from the product's side, only its group labels: the rest was laid on from the starting materials)
                    if (!fromA && !info(x)?.attach)
                        continue;
                    let best = null, bestScore = -1;
                    for (const a of P.nbr.get(x) ?? []) {
                        const b = to.get(a);
                        if (b === undefined)
                            continue;
                        for (const y of Q.nbr.get(b) ?? []) {
                            if (!ok(x, y))
                                continue;
                            // (a group label and a drawn atom only when the atom is shaped as the group's would be,
                            // Ph with a ring carbon of three neighbours, never with a CH2 or a methyl, and the atoms
                            // drawn out from it are the group's)
                            const plainPair = !info(x)?.attach || !info(y)?.attach;
                            if (plainPair && sh(x, y) < 5)
                                continue;
                            if (plainPair && (info(x)?.attach ? !drawnAs(Q, y, b, x) : !drawnAs(P, x, a, y)))
                                continue;
                            const score = (order(P, a, x) === order(Q, b, y) ? 4 : 0) + sh(x, y) + (hint.get(fromA ? x : y) === (fromA ? y : x) ? 1 : 0);
                            if (from.has(y)) {
                                // (held by a plain atom on the same anchor, not chosen by hand, that fits it worse by a ring)
                                const h = from.get(y);
                                if (!info(x)?.attach || info(h)?.attach || !(P.nbr.get(a) ?? []).includes(h) || (fromA ? forced.has(h) : forced.has(y)))
                                    continue;
                                const held = (order(P, a, h) === order(Q, b, y) ? 4 : 0) + sh(h, y);
                                if (score < held + 3)
                                    continue;
                            }
                            if (score > bestScore) {
                                best = y;
                                bestScore = score;
                            }
                        }
                    }
                    if (best === null)
                        continue;
                    const h = from.get(best);
                    if (h !== undefined) {
                        to.delete(h);
                        if (!fromA)
                            used.delete(h);
                    }
                    to.set(x, best);
                    from.set(best, x);
                    if (fromA)
                        used.add(best);
                    else
                        used.add(x);
                    added = true;
                }
            }
        }
    };
    besides();
    // Pair an atom left over on each side when each is the other's only partner.
    const fa = [...A.nodes.keys()].filter((k) => !m.has(k)), fb = [...B.nodes.keys()].filter((k) => !used.has(k));
    const byA = bucket(fa, true), byB = bucket(fb, true);
    /** The one compatible atom still free, or null for none or several. */
    const onlyOne = (by, x, ok) => {
        let hit = null;
        for (const list of bucketsFor(by, x, true)) {
            for (const k of list) {
                if (k === hit || !ok(k))
                    continue;
                if (hit !== null)
                    return null;
                hit = k;
            }
        }
        return hit;
    };
    for (const x of fa) {
        const y = onlyOne(byB, x, (k) => !used.has(k));
        if (y === null || onlyOne(byA, y, (k) => !m.has(k)) !== x)
            continue;
        m.set(x, y);
        used.add(y);
        owner.set(y, x);
    }
    // a structure left whole on one side that is a group label left over on the other (benzene,
    // acylated, as the second Ph of benzophenone): its atom that the label's bonds would meet
    for (const fromA of [true, false]) {
        const P = fromA ? A : B, Q = fromA ? B : A;
        const to = fromA ? m : owner, from = fromA ? owner : m;
        const whole = components(Q).filter((c) => c.every((k) => !from.has(k)));
        for (const x of P.nodes.keys()) {
            const sk = info(x)?.skeleton;
            if (to.has(x) || !sk)
                continue;
            const size = sk.split('|')[0].split('.').length;
            let hit = null;
            for (const c of whole) {
                if (c.length !== size || c.some((k) => from.has(k)))
                    continue;
                hit = c.find((k) => info(k)?.key === info(x)?.attach && drawnKey(Q, k, '', size) === sk) ?? null;
                if (hit)
                    break;
            }
            if (!hit)
                continue;
            to.set(x, hit);
            from.set(hit, x);
            used.add(fromA ? hit : x);
        }
    }
    // and again beside the pairs that made
    besides();
    return m;
}
/** Seed pairs tried for one structure, times the atoms on both sides: keeps a big step to a fraction of a second. */
const TRIAL_BUDGET = 250000;
/** Atoms in a ring: an end of a bond whose ends are still joined without it. */
function ringAtoms(sc) {
    const out = new Set();
    for (const b of sc.bonds.values()) {
        if (out.has(b.b) && out.has(b.e))
            continue;
        const seen = new Set([b.b]);
        const stack = [b.b];
        let joined = false;
        while (stack.length && !joined) {
            const u = stack.pop();
            for (const v of sc.nbr.get(u) ?? []) {
                if ((u === b.b && v === b.e) || seen.has(v))
                    continue;
                if (v === b.e) {
                    joined = true;
                    break;
                }
                seen.add(v);
                stack.push(v);
            }
        }
        if (joined) {
            out.add(b.b);
            out.add(b.e);
        }
    }
    return out;
}
/** The separate structures of a scene, as lists of atom keys. */
function components(sc) {
    const seen = new Set();
    const out = [];
    for (const k of sc.nodes.keys()) {
        if (seen.has(k))
            continue;
        const part = [];
        const stack = [k];
        seen.add(k);
        while (stack.length) {
            const u = stack.pop();
            part.push(u);
            for (const v of sc.nbr.get(u) ?? [])
                if (!seen.has(v)) {
                    seen.add(v);
                    stack.push(v);
                }
        }
        out.push(part);
    }
    return out;
}
/** The reaction arrows in the order the scheme runs: a step whose starting material another step makes comes after it. */
function schemeOrder(doc, m) {
    const items = schemeItems(doc, m);
    const atomsOf = new Map(items.map((it) => [it.ref, it.atoms]));
    const steps = reactionSteps(doc, items).map(({ arrow, roles }) => ({
        arrow: arrow.id,
        from: new Set(roles.reactants.flatMap((r) => atomsOf.get(r) ?? [])),
        to: new Set(roles.products.flatMap((r) => atomsOf.get(r) ?? [])),
    }));
    const order = [];
    const left = [...steps];
    while (left.length) {
        // a step none of whose starting atoms is made by another step still to come
        let i = left.findIndex((s) => !left.some((o) => o !== s && [...s.from].some((a) => o.to.has(a))));
        if (i < 0)
            i = 0;
        order.push(left[i].arrow);
        left.splice(i, 1);
    }
    return order;
}
/** Atoms numbered structure by structure from the left, each walked along its bonds from its leftmost atom. */
function readingOrder(doc, ids) {
    const want = new Set(ids);
    const out = [];
    const seen = new Set();
    const byX = [...want].sort((a, b) => doc.atoms.get(a).x - doc.atoms.get(b).x || doc.atoms.get(a).y - doc.atoms.get(b).y);
    for (const s of byX) {
        if (seen.has(s))
            continue;
        const q = [s];
        seen.add(s);
        while (q.length) {
            const id = q.shift();
            out.push(id);
            const nb = (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid); return b.a1 === id ? b.a2 : b.a1; })
                .filter((x) => want.has(x) && !seen.has(x))
                .sort((a, b) => doc.atoms.get(a).x - doc.atoms.get(b).x || doc.atoms.get(a).y - doc.atoms.get(b).y);
            for (const x of nb) {
                seen.add(x);
                q.push(x);
            }
        }
    }
    return out;
}
/** Soft colours for mapped atoms, one per map number (repeating after twelve). */
export { MAP_COLOURS, mapColour } from '../render/atom-marks';
/** Bonds made and broken, when marked. */
export const MADE_COLOUR = '#5cc26b';
export const BROKEN_COLOUR = '#ff7b7b';
/**
 * Take the map off these atoms (all of them when not given): their map numbers, and the numbers,
 * colours and bond marks Map Atoms put on. Numbers and highlights put on by hand stay.
 */
export function clearAtomMap(doc, atoms) {
    const ids = new Set(atoms ?? doc.atoms.keys());
    let n = 0;
    for (const id of ids) {
        const a = doc.atoms.get(id);
        if (!a?.mapNo)
            continue;
        const ours = String(a.mapNo);
        doc.updateAtom(id, {
            mapNo: undefined,
            ...(a.atomNumber === ours ? { atomNumber: undefined, showNumber: undefined, numberLabel: undefined } : {}),
            ...(a.highlight === mapColour(a.mapNo) ? { highlight: undefined, hl: undefined } : {}),
        });
        n++;
    }
    for (const b of doc.bonds.values()) {
        if ((b.highlight === MADE_COLOUR || b.highlight === BROKEN_COLOUR) && ids.has(b.a1) && ids.has(b.a2))
            doc.updateBond(b.id, { highlight: undefined, hl: undefined });
    }
    return n;
}
/**
 * Put a map on the drawing, as one edit's worth of changes (call inside doc.edit). Returns how
 * many atom numbers and highlights put on by hand were left as they were.
 */
export function applyAtomMap(doc, map, look) {
    const scope = new Set();
    // (each structure walked once, however many of its atoms are mapped)
    for (const id of map.numbers.keys())
        if (!scope.has(id))
            for (const x of doc.fragmentOf(id))
                scope.add(x);
    for (const id of [...map.made, ...map.broken]) {
        const b = doc.bonds.get(id);
        if (b) {
            scope.add(b.a1);
            scope.add(b.a2);
        }
    }
    clearAtomMap(doc, scope);
    let keptNumbers = 0, keptColours = 0;
    for (const [id, n] of map.numbers) {
        const a = doc.atoms.get(id);
        if (!a)
            continue;
        const patch = { mapNo: n };
        if (look.numbers) {
            if (a.atomNumber && a.showNumber)
                keptNumbers++;
            else
                Object.assign(patch, { atomNumber: String(n), showNumber: true, numberLabel: undefined });
        }
        if (look.colours) {
            if (a.highlight)
                keptColours++;
            else
                patch.highlight = mapColour(n);
        }
        doc.updateAtom(id, patch);
    }
    if (look.bonds) {
        for (const [ids, colour] of [[map.made, MADE_COLOUR], [map.broken, BROKEN_COLOUR]]) {
            for (const id of ids) {
                const b = doc.bonds.get(id);
                if (!b)
                    continue;
                if (b.highlight)
                    keptColours++;
                else
                    doc.updateBond(id, { highlight: colour });
            }
        }
    }
    return { keptNumbers, keptColours };
}
