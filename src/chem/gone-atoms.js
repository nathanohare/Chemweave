// What names atoms by id (a ring fill's corners, a frame's atoms, an attached caption's structure, a
// reaction step's 'a<id>' roles, an arrow's animation pairing) after a change has taken some of those
// atoms away: Delete, the Eraser, a structure replaced by the Assistant or
// the live link, Contract Label. Run as each change finishes (Doc.commit, Doc.amend), after the
// editor's own tidying, so it only lets go of the ids nothing else has seen to (Join names the atom
// kept itself: chem/join.ts).
//
// Not run for Doc.bulk: a bulk change keeps no record of what it changed (so a big file opens fast),
// and its callers build or copy drawings (reading a file, previews, putting back a slide's contents)
// rather than take atoms out of a person's drawing; the one that does (the command line's chemistry
// file writer, cli/ops.ts) takes a figure's atoms out of a throwaway copy whose figures are not
// written. A Smart Scheme's species frames name one atom of each structure in them (chem/smart-scheme.ts),
// so a gone one is swapped for what is left of its structure, as attached labels are.
import { turnMorphFor } from '../morph/turn-pairing';
import { moCaptionRoles } from '../design/mo';
/** The lists of a reaction step's roles. */
export const ROLE_LISTS = ['reactants', 'products', 'above', 'below', 'plusses', 'inside'];
/**
 * At the end of a change (`before` holds how the changed things were): ids of atoms the change
 * took away are let go (returns the shapes whose frame lists that changed). A reaction step's role or an attached label naming a structure by one of
 * them names it by an atom of what is left of it (the largest piece, by its lowest id, as reaction
 * steps name structures); a label whose structure is gone altogether goes with it, as it does in
 * the editor (editor/attached.ts, refitAttached). A frame only lets go of the atoms that are gone:
 * it never takes in atoms it didn't hold (a frame round part of a structure, or one drawn again
 * from its data, which deletes the atoms it holds). A ring fill that lost a corner goes, as its
 * ring is broken. Call inside the edit, so it is undone with it.
 */
export function forgetGoneAtoms(doc, before) {
    const changed = new Set();
    forgetAtoms(doc, before, changed);
    // then the texts, arrows and shapes the change took away, those this took away with the atoms (a
    // label whose structure is gone, a ring fill) included: `before` is the change's own record, which
    // the removals above add to (frames and reaction steps let go of them too)
    const goneOther = { c: new Set(), r: new Set(), s: new Set() };
    for (const [key, was] of before) {
        if (!was)
            continue;
        const id = Number(key.slice(1));
        if (key[0] === 'c') {
            if (!doc.captions.has(id))
                goneOther.c.add(id);
        }
        else if (key[0] === 'r') {
            if (!doc.arrows.has(id))
                goneOther.r.add(id);
        }
        else if (key[0] === 's') {
            if (!doc.shapes.has(id))
                goneOther.s.add(id);
        }
    }
    if (goneOther.c.size || goneOther.r.size || goneOther.s.size)
        forgetGoneParts(doc, goneOther, changed, before);
    return changed;
}
function forgetAtoms(doc, before, changed) {
    const gone = new Set();
    for (const [key, was] of before) {
        if (key[0] !== 'a' || !was)
            continue;
        const id = Number(key.slice(1));
        if (!doc.atoms.has(id))
            gone.add(id);
    }
    // bonds taken out between atoms that stay (Delete or the Eraser on a bond alone, or on a bond and
    // an atom nearby together): the structure may be in two pieces now, as it is when an atom goes
    const cut = [];
    for (const [key, e] of before) {
        if (key[0] !== 'b' || !e || doc.bonds.has(Number(key.slice(1))))
            continue;
        const { a1, a2 } = e;
        if (doc.atoms.has(a1) && doc.atoms.has(a2))
            cut.push(e);
    }
    if (!gone.size && !cut.length)
        return;
    // what joined a gone atom to the rest of its structure (taken away with it): its bonds, and a
    // multicentre point's atoms (η-bonded rings), as fragmentOf follows them. (A bond taken out between
    // atoms that stay is not one of them: a piece beyond it is found by cutLinks, which a Smart Scheme
    // frame walks only past pieces no other frame holds)
    const was = new Map();
    const link = (a, b) => { const l = was.get(a); if (l)
        l.push(b);
    else
        was.set(a, [b]); };
    for (const [key, e] of before) {
        if (!e)
            continue;
        if (key[0] === 'b') {
            const { a1, a2 } = e;
            if (gone.has(a1) || gone.has(a2)) {
                link(a1, a2);
                link(a2, a1);
            }
        }
        else if (key[0] === 'a') {
            const id = Number(key.slice(1)), multi = e.multi;
            if (multi)
                for (const m of multi)
                    if (gone.has(id) || gone.has(m)) {
                        link(id, m);
                        link(m, id);
                    }
        }
    }
    // (bonds made and taken away again in the same change were never in `before`: nothing names them)
    // bonds this change made: a structure is what was left of it, so one drawn in the same change between
    // two structures (delete two atoms and bond the pieces in one step) does not join another molecule's
    // atoms to it
    const fresh = new Set();
    for (const [key, e] of before)
        if (key[0] === 'b' && !e)
            fresh.add(Number(key.slice(1)));
    /** The structure atom `a` is in, through the bonds there were before the change (fragmentOf's walk). */
    const fragmentBefore = (a) => {
        if (!fresh.size)
            return doc.fragmentOf(a);
        const seen = new Set([a]), stack = [a];
        while (stack.length) {
            const id = stack.pop();
            for (const bid of doc.adj.get(id) ?? []) {
                if (fresh.has(bid))
                    continue;
                const b = doc.bonds.get(bid);
                if (!b)
                    continue;
                const n = b.a1 === id ? b.a2 : b.a1;
                if (!seen.has(n) && doc.atoms.has(n)) {
                    seen.add(n);
                    stack.push(n);
                }
            }
            for (const m of [...(doc.atoms.get(id)?.multi ?? []), ...(doc.centresOf.get(id) ?? [])]) {
                if (!seen.has(m) && doc.atoms.has(m)) {
                    seen.add(m);
                    stack.push(m);
                }
            }
        }
        return seen;
    };
    /** Each atom left in a structure a gone atom was in: the piece it is in (worked out once a piece). */
    const pieceOf = new Map();
    const piece = (a) => {
        const known = pieceOf.get(a);
        if (known)
            return known;
        const f = fragmentBefore(a);
        let lowest = Infinity;
        for (const x of f)
            if (x < lowest)
                lowest = x;
        const p = { size: f.size, lowest, atoms: f };
        for (const x of f)
            pieceOf.set(x, p);
        return p;
    };
    /** Which Smart Scheme frames name an atom of each piece (as the drawing is now: the pieces a frame holds). */
    let held;
    const heldBy = () => {
        if (held)
            return held;
        held = new Map();
        for (const sh of doc.shapes.values()) {
            if (!sh.smart || !sh.frame)
                continue;
            for (const id of sh.frame.atoms) {
                if (!doc.atoms.has(id))
                    continue;
                const p = piece(id), l = held.get(p);
                if (l)
                    l.add(sh.id);
                else
                    held.set(p, new Set([sh.id]));
            }
        }
        return held;
    };
    /** The Smart Scheme frames, each with the atoms it names (made once). */
    let smartList;
    const smarts = () => (smartList ??= [...doc.shapes.values()].filter((o) => o.smart && o.frame).map((o) => ({ id: o.id, names: new Set(o.frame.atoms) })));
    /**
     * The frames that took in a piece no frame held, with the frames that held the piece it came from (one
     * structure held by several frames is theirs together): a later frame takes it only if it is one of them.
     * A piece between two frames that each hold a different piece goes to the first of them and no other.
     */
    const claimed = new Map();
    const holdersOf = (p) => new Set([...(heldBy().get(p) ?? []), ...(claimed.get(p) ?? [])]);
    /** For each piece, the pieces on the other side of a bond taken out between atoms that stay (made once). */
    let links;
    const cutLinks = () => {
        if (links)
            return links;
        links = new Map();
        // (a structure as the drawing is now, found once a structure: a bond taken out and another made, in the same change, still joins the two)
        const now = new Map();
        const joined = (u, v) => {
            let f = now.get(u);
            if (!f) {
                f = doc.fragmentOf(u);
                for (const x of f)
                    now.set(x, f);
            }
            return f.has(v);
        };
        const add = (p, q) => { const l = links.get(p); if (l)
            l.push(q);
        else
            links.set(p, [q]); };
        for (const b of cut) {
            if (joined(b.a1, b.a2))
                continue;
            const p = piece(b.a1), q = piece(b.a2);
            if (p === q)
                continue;
            add(p, q);
            add(q, p);
        }
        return links;
    };
    const memo = new Map();
    /**
     * The pieces left of the structure atom `id` was in: each by its lowest atom id, the largest first.
     * Walked through what is left too, so a piece beyond another gone atom is found (deleting B and D
     * from A-B-C-D-E-F-G: from B, past C and the gone D, to E-F-G).
     */
    const heirs = (id) => {
        const known = memo.get(id);
        if (known)
            return known;
        const seen = new Set([id]), pieces = new Set(), todo = [id];
        while (todo.length) {
            const x = todo.pop();
            for (const y of was.get(x) ?? []) {
                if (seen.has(y))
                    continue;
                seen.add(y);
                if (doc.atoms.has(y)) {
                    const p = piece(y);
                    if (pieces.has(p))
                        continue;
                    pieces.add(p);
                    // (on from each atom of that piece that was joined to another gone atom)
                    for (const z of p.atoms)
                        if (z !== y && !seen.has(z) && was.has(z)) {
                            seen.add(z);
                            todo.push(z);
                        }
                    // (y itself too: its own links to gone atoms)
                    todo.push(y);
                }
                else if (gone.has(y))
                    todo.push(y);
            }
        }
        const out = [...pieces].sort((p, q) => q.size - p.size || p.lowest - q.lowest).map((p) => p.lowest);
        // (every gone atom of the same structure has the same heirs)
        for (const x of seen)
            if (gone.has(x))
                memo.set(x, out);
        return out;
    };
    /** The atoms of a piece that were joined to a gone atom (made once a piece). */
    const goneAdjacent = new Map();
    const goneNextTo = (p) => {
        let l = goneAdjacent.get(p);
        if (!l) {
            l = [];
            for (const z of p.atoms)
                for (const y of was.get(z) ?? [])
                    if (gone.has(y))
                        l.push(y);
            goneAdjacent.set(p, l);
        }
        return l;
    };
    /**
     * The pieces a gone atom's structure can be named by, largest first (lowest atom id on a tie): worked out once
     * for each set of heirs, which every gone atom of one structure shares. Each heirs list is walked once, however
     * many pieces reach it, so a long chain with every second atom erased past a cut is not quadratic.
     */
    const reach = new Map();
    const reachable = (hs) => {
        const known = reach.get(hs);
        if (known)
            return known;
        const joined = hs.map((x) => piece(x));
        const own = new Set(joined), seen = new Set(joined);
        if (cut.length) {
            const next = cutLinks();
            // (the frames that hold what the gone atom was joined to: a piece they hold is not another frame's)
            const owners = new Set();
            for (const p of joined)
                for (const f of heldBy().get(p) ?? [])
                    owners.add(f);
            const blocked = (q) => {
                for (const f of heldBy().get(q) ?? [])
                    if (!owners.has(f))
                        return true;
                return false;
            };
            const queue = [...joined], expanded = new Set();
            const take = (q) => {
                if (seen.has(q) || blocked(q))
                    return;
                seen.add(q);
                queue.push(q);
            };
            for (let i = 0; i < queue.length; i++) {
                for (const q of next.get(queue[i]) ?? [])
                    take(q);
                // (past a gone atom beyond a cut: A-B-C-D-E-F-G-H with C-D cut and G gone, from the piece D-F to H; each
                // list of heirs is gone through once)
                if (i >= joined.length) {
                    for (const y of goneNextTo(queue[i])) {
                        const l = heirs(y);
                        if (expanded.has(l))
                            continue;
                        expanded.add(l);
                        for (const x of l)
                            take(piece(x));
                    }
                }
            }
        }
        const all = [...seen].sort((p, q) => q.size - p.size || p.lowest - q.lowest);
        const made = { all, own };
        reach.set(hs, made);
        return made;
    };
    /**
     * The atom of what is left of a gone atom's structure that names it now: the largest piece, counting a
     * piece beyond a bond taken out between atoms that stay as well (and on past another gone atom there, as
     * heirs does), not one a Smart Scheme frame holds unless the pieces joined to the gone atom are held by
     * that frame too, and not one `avoid` has (the pieces the same list names already; but a piece in `named`, which
     * the list names by an atom that stays, may be the gone atom's own piece again, so it is named once), else
     * the largest piece joined to the gone atom.
     */
    const heir = (id, avoid, named) => {
        const hs = heirs(id);
        if (!hs.length)
            return undefined;
        const { all, own } = reachable(hs);
        // (a piece the list names by an atom that stays is the structure's piece it is joined to: named once; one only an
        // earlier erased atom of the list took is not taken again while another piece is left)
        for (const p of all)
            if (!avoid?.has(p) || (named?.has(p) && own.has(p)))
                return p.lowest;
        return piece(hs[0]).lowest;
    };
    const groupOf = new Map();
    /** For each piece left, the groups of gone atoms whose structure it was part of (worked out once). */
    let joinedTo;
    const goneJoinedTo = () => {
        if (joinedTo)
            return joinedTo;
        joinedTo = new Map();
        // (one entry for each group, not for each gone atom: erasing every other atom of a long chain is quick)
        const byHeirs = new Map();
        for (const g of gone) {
            const hs = heirs(g);
            let grp = byHeirs.get(hs);
            if (!grp) {
                grp = { gone: [], heirs: hs };
                byHeirs.set(hs, grp);
                for (const x of hs) {
                    const p = piece(x), l = joinedTo.get(p);
                    if (!l)
                        joinedTo.set(p, [grp]);
                    else if (l[l.length - 1] !== grp)
                        l.push(grp);
                }
            }
            grp.gone.push(g);
            groupOf.set(g, grp);
        }
        return joinedTo;
    };
    /** A list of atom ids with each gone one swapped for an atom of what is left of its structure. */
    const swap = (ids) => {
        const out = [], has = new Set();
        const named = new Set(ids.filter((id) => !gone.has(id) && doc.atoms.has(id)).map((id) => piece(id)));
        const stays = new Set(named);
        for (const id of ids) {
            const x = gone.has(id) ? heir(id, named, stays) : id;
            if (x !== undefined && !has.has(x)) {
                has.add(x);
                out.push(x);
                if (gone.has(id))
                    named.add(piece(x));
            }
        }
        return out;
    };
    const names = (ids) => ids.some((id) => gone.has(id));
    /** Whether two step references name the same thing (two atoms of one structure do). */
    const sameStructure = (x, y) => {
        if (x === y)
            return true;
        if (!/^a\d+$/.test(x) || !/^a\d+$/.test(y))
            return false;
        const a = Number(x.slice(1)), b = Number(y.slice(1));
        // (as the drawing is now: a bond made in the change joins the two, so a role doesn't name one molecule twice)
        return doc.atoms.has(a) && doc.atoms.has(b) && (piece(a) === piece(b) || doc.fragmentOf(a).has(b));
    };
    // (worked out before any frame is changed, so what one frame takes in doesn't count against another)
    if (cut.length || gone.size)
        heldBy();
    /** Labels that went with their structures, let go of by the frames round them too. */
    const goneLabels = new Set();
    for (const c of [...doc.captions.values()]) {
        const a = c.attach;
        if (!a || !names(a.atoms))
            continue;
        const atoms = swap(a.atoms);
        // (a label whose structure is gone altogether goes too, in the same undo step)
        if (atoms.length)
            doc.updateCaption(c.id, { attach: { ...a, atoms } });
        else {
            doc.removeCaption(c.id);
            goneLabels.add(c.id);
        }
    }
    for (const s of [...doc.shapes.values()]) {
        // (a ring fill goes when one of its corners does: Fill Rings, chem/ring-fill.ts)
        if (s.kind === 'ring' && s.ring && names(s.ring)) {
            doc.removeShape(s.id);
            continue;
        }
        const f = s.frame;
        // (a Smart Scheme's frame: an atom gone anywhere in one of its structures may leave a piece outside it)
        if (f && (names(f.atoms) || f.captions.some((id) => goneLabels.has(id)) || (s.smart && (gone.size || cut.length)))) {
            // (a frame that lists atoms of the structure still there keeps them; a hand-drawn frame lets go of a
            // structure when every atom it named is gone)
            const kept = f.atoms.filter((id) => !gone.has(id));
            const atoms = [...kept], has = new Set(kept);
            // a Smart Scheme's frame holds whole structures (each named by one or more of its atoms): every piece
            // left of a structure it held stays in it, so the rest of that species is not dropped from the scheme
            if (s.smart) {
                const inFrame = new Set(kept.map((id) => piece(id)));
                const named = new Set(f.atoms);
                // (a worklist: a piece taken into the frame queues the gone atoms that were joined to it and the pieces
                // a cut bond joins to it, so each is looked at once, whichever the order: A-B-C-D-E with A-B cut and C
                // gone, frame on A: B by the cut, then D-E by the gone C that B was joined to)
                const work = [...inFrame], tried = new Set();
                const takeFrom = (grp) => {
                    const hs = grp.heirs;
                    // (the frames that held this gone atom's structure as this one did: the atom named by them too, or the
                    // piece still in the frame held by them; not a frame holding another piece of it)
                    let owners;
                    const ownersOf = () => {
                        if (owners)
                            return owners;
                        owners = new Set([s.id]);
                        for (const o of smarts())
                            if (grp.gone.some((g) => o.names.has(g)))
                                owners.add(o.id);
                        for (const x of hs) {
                            const q = piece(x);
                            if (inFrame.has(q))
                                for (const id of holdersOf(q))
                                    owners.add(id);
                        }
                        return owners;
                    };
                    for (const x of hs) {
                        const p = piece(x);
                        if (inFrame.has(p))
                            continue;
                        // (not a piece another Smart Scheme frame holds: a species of its own)
                        const by = heldBy().get(p), cl = claimed.get(p);
                        if ((by && (by.size > 1 || !by.has(s.id))) || (cl && !cl.has(s.id)))
                            continue;
                        inFrame.add(p);
                        if (!by)
                            claimed.set(p, ownersOf());
                        if (!has.has(x)) {
                            has.add(x);
                            atoms.push(x);
                        }
                        work.push(p);
                    }
                };
                // (a gone atom the frame named itself)
                goneJoinedTo();
                for (const g of gone)
                    if (named.has(g)) {
                        const grp = groupOf.get(g);
                        tried.add(grp);
                        takeFrom(grp);
                    }
                for (let i = 0; i < work.length; i++) {
                    const p = work[i];
                    // (a gone atom of a structure the frame held: joined before to this piece, now in the frame)
                    for (const grp of goneJoinedTo().get(p) ?? [])
                        if (!tried.has(grp)) {
                            tried.add(grp);
                            takeFrom(grp);
                        }
                    // a bond taken out between two atoms that stay: the piece it cut off stays in the scheme with the
                    // piece in the frame, unless it is one another Smart Scheme frame holds (two species each held by a
                    // frame, joined by the bond)
                    if (cut.length) {
                        for (const q of cutLinks().get(p) ?? []) {
                            if (inFrame.has(q))
                                continue;
                            const by = heldBy().get(q), cl = claimed.get(q);
                            if ((by && (by.size > 1 || !by.has(s.id))) || (cl && !cl.has(s.id)))
                                continue;
                            inFrame.add(q);
                            if (!by)
                                claimed.set(q, holdersOf(p));
                            work.push(q);
                            if (!has.has(q.lowest)) {
                                has.add(q.lowest);
                                atoms.push(q.lowest);
                            }
                        }
                    }
                }
            }
            if (atoms.length !== f.atoms.length || atoms.some((id, i) => id !== f.atoms[i]) || f.captions.some((id) => goneLabels.has(id))) {
                const frame = { ...f, atoms, captions: s.plate?.mo ? f.captions : f.captions.filter((id) => !goneLabels.has(id)) };
                doc.updateShape(s.id, { frame });
                changed.add(s.id);
            }
        }
    }
    const left = (id) => (gone.has(id) ? undefined : id);
    const morphNames = (m) => m.pairs?.some((p) => names(p)) || m.shifts?.some((p) => names(p)) || m.slides?.some(([p, q]) => names(p) || names(q));
    for (const r of [...doc.arrows.values()]) {
        // (an animation's pairs, shifts and slides that lose an atom go: Animate Reaction)
        if (r.morph && morphNames(r.morph))
            doc.updateArrow(r.id, { morph: turnMorphFor(r.morph, left) });
        const st = r.step;
        if (!st || !ROLE_LISTS.some((k) => st[k]?.some((x) => /^a\d+$/.test(x) && gone.has(Number(x.slice(1))))))
            continue;
        const next = { ...st };
        for (const k of ROLE_LISTS) {
            const l = st[k];
            if (!l)
                continue;
            const out = [];
            // (the pieces this list names by an atom that stays: a gone atom is named by another piece if it can be)
            const named = new Set();
            for (const x of l) {
                const n = /^a\d+$/.test(x) ? Number(x.slice(1)) : NaN;
                if (doc.atoms.has(n))
                    named.add(piece(n));
            }
            const stays = new Set(named);
            for (const x of l) {
                const id = /^a\d+$/.test(x) ? Number(x.slice(1)) : NaN;
                const h = gone.has(id) ? heir(id, named, stays) : undefined;
                if (h !== undefined)
                    named.add(piece(h));
                const ref = gone.has(id) ? (h !== undefined ? 'a' + h : null) : x;
                // (a structure named twice once a piece of it is gone, by its old and its new name, is named once)
                if (ref !== null && !out.some((y) => sameStructure(y, ref)))
                    out.push(ref);
            }
            next[k] = out;
        }
        doc.updateArrow(r.id, { step: next });
    }
}
/**
 * Texts, arrows and shapes a change took away let go of by what lists them: a frame's captions,
 * arrows and shapes, and a reaction step's 'c<id>' and 's<id>' roles (chem/reaction.ts), so a file
 * saved after Delete doesn't keep ids of things that are gone (coordinators #1065, from #1058).
 */
function forgetGoneParts(doc, gone0, changed, before) {
    const gone = { c: gone0.c, r: new Set(gone0.r), s: gone0.s };
    // (a list a damaged file or script left out stays as it is)
    const keep = (l, g) => (g.size && Array.isArray(l) && l.some((id) => g.has(id)) ? l.filter((id) => !g.has(id)) : l);
    for (const sh of [...doc.shapes.values()]) {
        const f = sh.frame;
        if (!f)
            continue;
        let plate = sh.plate;
        const mo = plate?.mo;
        // (an MO diagram's energy arrow: the longest upright arrow with one head, at least half as tall as the diagram, as
        // drawMo makes it however it was moved since; the electrons are short upright arrows too, with the width the file
        // may have dropped, and the splitting arrows have a head at each end; none that long: no arrow is taken for it)
        let axisArrow;
        if (mo?.axis && plate) {
            let longest = plate.h / 2;
            for (const id of f.arrows) {
                const a = doc.arrows.get(id) ?? before.get('r' + id);
                if (!a || a.tail.x !== a.head.x || a.tailStyle !== 'none' || a.headStyle !== 'full')
                    continue;
                const len = Math.abs(a.head.y - a.tail.y);
                if (len >= longest && (axisArrow === undefined || len > longest || id < axisArrow)) {
                    longest = len;
                    axisArrow = id;
                }
            }
        }
        if (mo && (f.captions.some((id) => gone.c.has(id)) || (axisArrow !== undefined && gone.r.has(axisArrow)))) {
            // an MO diagram's texts are named by their place in its list (moCaptionRoles, design/mo.ts), which a
            // file keeps only as the texts there are: so a text taken out leaves its name or title empty in the
            // diagram too (the same texts, in the same places, whatever is saved and opened again)
            const roles = moCaptionRoles(mo);
            const levels = mo.levels.map((l) => ({ ...l })), titles = [...mo.titles];
            let axis = mo.axis;
            // (the arrow itself erased: not drawn again with the next redraw either)
            if (axisArrow !== undefined && gone.r.has(axisArrow))
                axis = false;
            f.captions.forEach((id, i) => {
                const role = roles[i];
                // (the energy arrow itself erased: its text goes with it, in the same step)
                if (role && 'axis' in role && !gone.c.has(id) && axisArrow !== undefined && gone.r.has(axisArrow) && doc.captions.has(id)) {
                    doc.removeCaption(id);
                    gone.c.add(id);
                }
                if (!gone.c.has(id) || !role)
                    return;
                // (a level keeps its name, which the orbitals made from it are found by, and only stops drawing it)
                if ('level' in role)
                    levels[role.level].noText = true;
                else if ('title' in role)
                    titles[role.title] = '';
                else {
                    // (the energy arrow's text erased: its arrow goes in the same step, not with some later redraw)
                    axis = false;
                    if (axisArrow !== undefined && doc.arrows.has(axisArrow)) {
                        doc.removeArrow(axisArrow);
                        gone.r.add(axisArrow);
                    }
                }
            });
            plate = { ...plate, mo: { ...mo, levels, titles, axis } };
        }
        const captions = keep(f.captions, gone.c), arrows = keep(f.arrows, gone.r), shapes = keep(f.shapes, gone.s);
        if (captions !== f.captions || arrows !== f.arrows || shapes !== f.shapes) {
            doc.updateShape(sh.id, { frame: { ...f, captions, arrows, shapes }, ...(plate !== sh.plate ? { plate } : {}) });
            changed.add(sh.id);
        }
    }
    // (a role as reaction steps write one: 'c' or 's' and the id's digits, nothing else)
    const goneRef = (x) => {
        const m = typeof x === 'string' ? /^([cs])(\d+)$/.exec(x) : null;
        return !!m && (m[1] === 'c' ? gone.c : gone.s).has(Number(m[2]));
    };
    const listed = (l) => Array.isArray(l);
    for (const r of [...doc.arrows.values()]) {
        const st = r.step;
        if (!st || !ROLE_LISTS.some((k) => listed(st[k]) && st[k].some(goneRef)))
            continue;
        const next = { ...st };
        for (const k of ROLE_LISTS) {
            const l = st[k];
            if (listed(l))
                next[k] = l.filter((x) => !goneRef(x));
        }
        doc.updateArrow(r.id, { step: next });
    }
}
