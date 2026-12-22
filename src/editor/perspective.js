// The Perspective tools: press on a structure and drag to turn it in 3-D. Perspective turns the
// drawing as a flat sheet, as ChemDraw does; 3-D Perspective turns the structure's real shape
// (built once, then kept: a structure turned that way stays "live" and turns on from where it
// is, until an atom or bond of it changes and the shape is built again from the drawing).
// Turn in 3-D… does the same by angles typed in. See src/chem/perspective.ts for the geometry.
import { toMolfile } from '../chem/molfile';
import { layerByDepth } from '../chem/crossing';
import { axesDiffer, drawnAxes } from '../chem/axis-keep';
import { onlyAxesShown, redrawWedges, wedgeCentres } from '../chem/place3d';
import { mirrorRule, stereoAnchor, turnedHDot } from '../chem/stereo';
import { depthCentres } from '../chem/ring-views';
import { IDENT, apply, centroid, cisTrans3d, drawingFrame, facingNormal, fitToDrawing, fitTurn, keepsStereo, mirrored, modelScale, neighbours, offPlane, turnAbout, } from '../chem/perspective';
/** What the drawing says about its own depth (wedges, bold and hashed bonds), for the molfile it makes. */
export function depthCues(doc, ex) {
    const index = new Map();
    ex.map.forEach((id, i) => { if (id >= 0 && !index.has(id))
        index.set(id, i); });
    const xy = ex.map.map((id, i) => {
        const a = id >= 0 && index.get(id) === i ? doc.atoms.get(id) : undefined;
        return a ? [a.x, a.y] : null;
    });
    const cues = { xy, wedges: [], near: [], far: [] };
    for (const b of doc.bonds.values()) {
        const i = index.get(b.a1), j = index.get(b.a2);
        if (i === undefined || j === undefined)
            continue;
        // (a hollow wedge is read as a wedge: toward the reader)
        if (b.display === 'wedge' || b.display === 'hollowWedge' || b.display === 'hashWedge')
            cues.wedges.push({ a: i, b: j, toward: b.display !== 'hashWedge' });
        else if (b.display === 'bold')
            cues.near.push([i, j]);
        else if (b.display === 'hash')
            cues.far.push([i, j]);
    }
    return cues;
}
const SHOWN = { wedge: 'w', hollowWedge: 'w', hashWedge: 'h', bold: 'b', hash: 'x' };
/** A structure as the 3-D builder sees it: its atoms and bonds and the depth its bonds show (not where anything is). */
export function structureKey(doc, ids) {
    const set = new Set(ids);
    const parts = [];
    for (const id of [...set].sort((p, q) => p - q)) {
        const a = doc.atoms.get(id);
        if (a)
            parts.push(`${id}:${a.z}:${a.label ?? ''}:${a.charge}:${a.isotope}${a.hDot ? `:${a.hDot}` : ''}`);
    }
    const bonds = [...doc.bonds.values()].filter((b) => set.has(b.a1) && set.has(b.a2)).sort((p, q) => p.id - q.id);
    for (const b of bonds)
        parts.push(`${b.a1}-${b.a2}:${b.order}${b.order === 2 ? cisTrans(doc, set, b.a1, b.a2) : ''}:${SHOWN[b.display] ?? ''}`);
    return parts.join('|');
}
/**
 * Which side of a double bond its first neighbours are on, from where its atoms are in 3-D (x, y
 * and depth: a turn doesn't change it, dragging an end across does): 'c' together, 't' across,
 * '' when it can't be told (an end with no other neighbour, or one in line with the bond).
 */
function cisTrans(doc, set, a1, a2) {
    const at = (id) => { const a = doc.atoms.get(id); return a ? [a.x, a.y, a.depth ?? 0] : null; };
    const other = (end, partner) => {
        let best;
        for (const bid of doc.adj.get(end) ?? []) {
            const b = doc.bonds.get(bid);
            const o = b && (b.a1 === end ? b.a2 : b.a1);
            if (o !== undefined && o !== partner && set.has(o) && (best === undefined || o < best))
                best = o;
        }
        return best;
    };
    const n1 = other(a1, a2), n2 = other(a2, a1);
    const p = at(a1), q = at(a2), r = n1 !== undefined ? at(n1) : null, t = n2 !== undefined ? at(n2) : null;
    if (!p || !q || !r || !t)
        return '';
    // (by the sign alone, so two shapes with their neighbours a little either way round a twisted
    // bond don't share a key, and one's pose is never used for the other; review of #795)
    return cisTrans3d(p, q, r, t, 0);
}
/** Shapes built (or being built), by document and structure: built once, used for every turn after. */
const built = new WeakMap();
/** How many structures' shapes a drawing keeps (the ones used last), so a long session doesn't hold every shape ever built. */
export const POSES_KEPT = 40;
/** How many shapes a drawing keeps now (for tests). */
export function posesKept(doc) { return built.get(doc)?.size ?? 0; }
/** Keep a shape, as the one used last, dropping the shape used longest ago when there are too many. */
function keep(byKey, key, v) {
    byKey.delete(key);
    byKey.set(key, v);
    while (byKey.size > POSES_KEPT)
        byKey.delete(byKey.keys().next().value);
}
function poseFor(doc, ids, host) {
    const ex = toMolfile(doc, ids);
    let byKey = built.get(doc);
    if (!byKey)
        built.set(doc, (byKey = new Map()));
    const key = structureKey(doc, ids);
    const had = byKey.get(key);
    const L = doc.style.bondLength || 14.4;
    const build = () => (ex.generic.length
        ? Promise.resolve({ problem: 'build', message: 'A structure with R groups, or labels that can\'t be read, has no 3-D shape.' })
        : host.pose(ex.molblock, depthCues(doc, ex), L).catch((e) => ({ problem: 'build', message: String(e?.message ?? e) })));
    // (a shape whose depth gives its configuration, a camphor template, is built afresh each time:
    // a plain Flip makes the other enantiomer without changing anything the key sees; #1136 outside review)
    if (had && had.map.length === ex.map.length && had.map.every((v, i) => v === ex.map[i]) && !depthCentres(doc, new Set(ids)).size) {
        // the same atoms and bonds, but its wedges may now mean the other hand (a flip): a shape that
        // no longer keeps them is built again
        const cues = depthCues(doc, ex);
        const result = cues.wedges.length ? had.result.then((r) => ('pose' in r && !keepsWedges(r.pose, cues, ex, L) ? build() : r)) : had.result;
        const v = result === had.result ? had : { map: had.map, result };
        keep(byKey, key, v);
        return { ex, result };
    }
    const result = build();
    keep(byKey, key, { map: ex.map, result });
    // a failure is tried again next time (the worker may have been busy starting)
    void result.then((r) => { if ('problem' in r && r.problem === 'build' && byKey.get(key)?.result === result)
        byKey.delete(key); });
    return { ex, result };
}
/** After a turn the wedges may sit on other bonds: the same shape serves the structure as it now is. */
function rememberAs(doc, oldKey, ids) {
    const byKey = built.get(doc);
    const had = byKey?.get(oldKey);
    if (had)
        keep(byKey, structureKey(doc, ids), had);
}
/** The structures (atom ids, η-centres left out) these atoms belong to. */
export function structuresOf(doc, atomIds) {
    const seen = new Set();
    const out = [];
    for (const id of atomIds) {
        if (seen.has(id) || !doc.atoms.has(id))
            continue;
        const frag = doc.fragmentOf(id);
        for (const f of frag)
            seen.add(f);
        const ids = [...frag].filter((f) => !doc.atoms.get(f).multi).sort((p, q) => p - q);
        if (ids.length)
            out.push(ids);
    }
    return out;
}
/** Whether a shape built before still has each wedged stereocentre the way the drawing shows it now. */
function keepsWedges(pose, cues, ex, L) {
    const M = drawingFrame(pose.pts, modelScale(pose.pts, pose.bonds, L, (i) => i < ex.map.length && !!cues.xy[i]));
    return keepsStereo(M, cues, neighbours(pose.pts.length, pose.bonds), L);
}
const posOf = (doc, id) => { const a = doc.atoms.get(id); return [a.x, a.y, a.depth ?? 0]; };
const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
/**
 * Where each H-Dot's or H-Dash's hydrogen points at the start: from the 3-D shape's hydrogen (`hs`)
 * when there is one, else straight out of the plane of the atom's neighbours, on the reader's side
 * for a dot (depth grows toward the reader) and the far side for a dash.
 */
function hDotRefs(doc, ids, start, hs) {
    const out = new Map();
    const at = new Map(ids.map((id, i) => [id, start[i]]));
    for (const id of ids) {
        const h = doc.atoms.get(id)?.hDot;
        const p = at.get(id);
        if (!h || !p)
            continue;
        const toward = h === 'dot' ? 1 : -1;
        const hp = hs?.get(id);
        if (hp) {
            const v = [hp[0] - p[0], hp[1] - p[1], hp[2] - p[2]];
            if (Math.abs(v[2]) > 0.2 * Math.hypot(...v)) {
                out.set(id, { h, ref: v });
                continue;
            }
        }
        const nb = doc.neighbors(id).map((n) => at.get(n.id)).filter((q) => !!q);
        if (nb.length < 2)
            continue;
        const u = [nb[0][0] - p[0], nb[0][1] - p[1], nb[0][2] - p[2]], w = [nb[1][0] - p[0], nb[1][1] - p[1], nb[1][2] - p[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(...n);
        if (l < 1e-9 || Math.abs(n[2]) < 0.2 * l)
            continue;
        const k = Math.sign(n[2]) * toward;
        out.set(id, { h, ref: [n[0] * k, n[1] * k, n[2] * k] });
    }
    return out;
}
/** A drawing turned as a flat sheet, keeping any depth its atoms have (a chair, a structure turned before). */
function flatPiece(doc, ids) {
    const start = ids.map((id) => posOf(doc, id));
    const L = doc.style.bondLength || 14.4;
    const normal = facingNormal(start) ?? [0, 0, 1];
    const set = new Set(ids);
    // (every bond that says which way a stereocentre points: wedges, and plain bold, hashed or dashed
    // bonds read for one, a ring's edge too where it is read for one: turnedOver)
    const wedges = new Map();
    const rule = mirrorRule(doc);
    for (const id of set)
        for (const bid of doc.adj.get(id) ?? []) {
            const b = doc.bonds.get(bid);
            if (b.a1 !== id || !set.has(b.a2))
                continue;
            const to = rule(b);
            if (to !== b.display)
                wedges.set(b.id, [b.display, to]);
        }
    const centres = wedgeCentres(doc, ids);
    // a drawing with depth (a chair, a 3-D template) shows its other centres by their depth: each
    // is given its wedge as it turns, as a wedged one is (one whose own stereo bond is not a wedge
    // keeps that bond), and the drawing is turned as a solid even when it lies nearly flat (a chair
    // seen from above)
    let byDepth = false;
    if (ids.some((id) => doc.atoms.get(id)?.depth !== undefined)) {
        // (the centres the drawing shows at rest, as the engine reads it: depthCentres)
        for (const c of depthCentres(doc, set)) {
            if (doc.atoms.get(c)?.depth === undefined)
                continue;
            const bonds = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid));
            if (bonds.some((b) => stereoAnchor(doc, b) === c))
                continue;
            if (bonds.every((b) => doc.atoms.get(b.a1 === c ? b.a2 : b.a1)?.depth !== undefined)) {
                centres.add(c);
                byDepth = true;
            }
        }
    }
    const solid = byDepth || offPlane(start, normal) > 0.25 * L;
    const hDots = hDotRefs(doc, ids, start);
    return { ids, start, solid, centres, normal, wedges, ...(hDots.size ? { hDots } : {}) };
}
/**
 * A structure's real shape, placed where the drawing is: a structure turned before (its atoms'
 * depths are the shape's) goes on from where it is; otherwise the shape is turned to lie over
 * the drawing as best it can, which shows its true form at the first move. The 3-D builder reads no
 * wedge that shows a biaryl's axis, so the shape may be the other atropisomer: its mirror image is used
 * where the axis is all the configuration drawn (as Place on Page does), and it is 'axis', not used, elsewhere.
 */
function solidPiece(doc, ids, pose, ex) {
    const as = placedShape(doc, ids, pose, ex, false);
    if (as !== 'axis')
        return as;
    return onlyAxesShown(doc, ids, drawnAxes(doc, ids)) ? placedShape(doc, ids, pose, ex, true) : 'axis';
}
/** solidPiece for the shape, or (`mirror`) its mirror image: 'axis' when it has a chiral axis the other way round than the drawing. */
function placedShape(doc, ids, pose, ex, mirror) {
    const drawnAt = [];
    const pids = [];
    ex.map.forEach((id, i) => { if (id >= 0 && doc.atoms.has(id) && !pids.includes(id)) {
        pids.push(id);
        drawnAt.push(i);
    } });
    if (pids.length < 2)
        return null;
    const isDrawn = new Set(drawnAt);
    const index = new Map(pids.map((id, k) => [id, drawnAt[k]]));
    const lens = [];
    for (const b of doc.bonds.values()) {
        if (!index.has(b.a1) || !index.has(b.a2))
            continue;
        const p = posOf(doc, b.a1), q = posOf(doc, b.a2);
        lens.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }
    const L = median(lens) || doc.style.bondLength || 14.4;
    const built = drawingFrame(pose.pts, modelScale(pose.pts, pose.bonds, L, (i) => isDrawn.has(i)));
    const M = mirror ? mirrored(built) : built;
    // (a shape that doesn't have every atom drawn can't be laid over the drawing)
    if (drawnAt.some((i) => !M[i]))
        return null;
    const now = pids.map((id) => posOf(doc, id));
    let place;
    let start;
    const live = pids.every((id) => doc.atoms.get(id).depth !== undefined) ? fitTurn(drawnAt.map((i) => M[i]), now) : null;
    if (live && live.rms < 0.2 * L) {
        place = (p) => { const q = apply(live.R, [p[0] - live.pc[0], p[1] - live.pc[1], p[2] - live.pc[2]]); return [q[0] + live.qc[0], q[1] + live.qc[1], q[2] + live.qc[2]]; };
        start = now;
    }
    else {
        const xy = ex.map.map((id, i) => (isDrawn.has(i) ? [doc.atoms.get(id).x, doc.atoms.get(id).y] : null));
        const fit = fitToDrawing(M, xy);
        if (!fit)
            return null;
        place = (p) => { const q = apply(fit.R, [p[0] - fit.pc[0], p[1] - fit.pc[1], p[2] - fit.pc[2]]); return [q[0] + fit.qc[0], q[1] + fit.qc[1], q[2] + fit.qc[2]]; };
        start = drawnAt.map((i) => place(M[i]));
    }
    const place3 = new Map(pids.map((id, k) => [id, { x: start[k][0], y: start[k][1], depth: start[k][2] }]));
    const axes = drawnAxes(doc, pids);
    if (axes.length && axesDiffer(axes, drawnAxes(doc, pids, (id) => place3.get(id), undefined, true)))
        return 'axis';
    const hs = new Map();
    for (const [a, b] of pose.bonds) {
        for (const [heavy, h] of [[a, b], [b, a]]) {
            if (pose.z[h] !== 1 || !isDrawn.has(heavy) || h < ex.map.length)
                continue;
            const id = ex.map[heavy];
            if (!hs.has(id) && M[h])
                hs.set(id, place(M[h]));
        }
    }
    const hDots = hDotRefs(doc, pids, start, hs);
    // (and the centres a drawing with depth shows by it, a chair's or a 3-D template's, as for a sheet
    // turn: each is wedged as it turns, so a camphor template keeps the configuration its cage shows)
    const centres = wedgeCentres(doc, pids);
    if (pids.some((id) => doc.atoms.get(id)?.depth !== undefined)) {
        for (const c of depthCentres(doc, new Set(pids))) {
            if (!(doc.adj.get(c) ?? []).some((bid) => stereoAnchor(doc, doc.bonds.get(bid)) === c))
                centres.add(c);
        }
    }
    return { ids: pids, start, solid: true, centres, hs, key: structureKey(doc, ids), ...(hDots.size ? { hDots } : {}) };
}
/** Structures being turned together about their common middle. */
export class PerspectiveTurn {
    pieces;
    centre;
    /** The last turn at which every stereocentre could be drawn so it reads right. */
    lastGood = IDENT;
    /** What the drawing meant before (a SMILES per structure), to check it still does after. */
    before = null;
    constructor(pieces) {
        this.pieces = pieces;
        this.centre = centroid(pieces.flatMap((p) => p.start));
    }
    get atomIds() { return this.pieces.flatMap((p) => p.ids); }
    /**
     * Put every atom where the turn R takes it, wedges and crossings following. `final` (at the
     * end of a turn) also draws a crowded centre's hydrogen when no bond can carry its wedge.
     * Call inside an edit. Returns how many stereocentres can't be drawn so they read right.
     */
    apply(doc, R, final = false) {
        let unshown = 0;
        for (const piece of this.pieces) {
            const pts = turnAbout(R, this.centre, piece.start);
            piece.ids.forEach((id, i) => {
                if (!doc.atoms.has(id))
                    return;
                const [x, y, depth] = pts[i];
                // (ChemDraw's xyz has the reader at −z)
                doc.updateAtom(id, { x, y, depth, xyz: [x, y, -depth] });
            });
            if (piece.solid) {
                const hs = piece.hs;
                const hydrogen = final && hs ? (c) => { const h = hs.get(c); return h ? turnAbout(R, this.centre, [h])[0] : null; } : undefined;
                unshown += redrawWedges(doc, piece.centres, new Set(piece.ids), hydrogen);
            }
            else if (piece.wedges?.size) {
                // a flat sheet seen from behind: what pointed towards the reader now points away
                const behind = apply(R, piece.normal)[2] < 0;
                for (const [bid, [d, turned]] of piece.wedges)
                    if (doc.bonds.has(bid))
                        doc.updateBond(bid, { display: behind ? turned : d });
            }
            // an H-Dot's hydrogen turned to point away from the reader is an H-Dash, and back
            for (const [id, { h, ref }] of piece.hDots ?? []) {
                const z = apply(R, ref)[2];
                if (doc.atoms.has(id) && Math.abs(z) > 1e-9) {
                    const want = Math.sign(z) === Math.sign(ref[2]) ? h : turnedHDot(h);
                    if (doc.atoms.get(id).hDot !== want)
                        doc.updateAtom(id, { hDot: want });
                }
            }
        }
        layerByDepth(doc, this.atomIds);
        return unshown;
    }
    /** After a turn: the shapes built serve the structures as they now are. */
    remember(doc) {
        for (const p of this.pieces)
            if (p.key)
                rememberAs(doc, p.key, p.ids);
    }
}
/**
 * Get structures ready to turn: flat sheets, or (`real`) their 3-D shapes, built if need be.
 * A structure with no 3-D shape that fits its drawing is turned flat, with a note saying why.
 */
export async function prepareTurn(doc, structures, real, host) {
    const notes = [];
    const pieces = [];
    const jobs = structures.map((ids) => (real && host ? poseFor(doc, ids, host) : null));
    // each structure as it was when its shape was asked for (before any wait), to tell whether it changed meanwhile
    const version = doc.version;
    const keys = structures.map((ids) => structureKey(doc, ids));
    /** Atoms already in a piece (two structures joined meanwhile are turned as one). */
    const taken = new Set();
    /** The structure as it is now: it may have gained or lost atoms, or joined another, during the waits. */
    const now = (k) => structuresOf(doc, structures[k].filter((id) => doc.atoms.has(id) && !taken.has(id))).flat().filter((id) => !taken.has(id));
    const add = (piece) => { pieces.push(piece); for (const id of piece.ids)
        taken.add(id); };
    for (let k = 0; k < structures.length; k++) {
        let job = jobs[k];
        if (!job) {
            const ids = now(k);
            if (ids.length)
                add(flatPiece(doc, ids));
            continue;
        }
        let r = await job.result;
        let ids = now(k);
        if (!ids.length)
            continue;
        if (doc.version !== version && (ids.length !== structures[k].length || structureKey(doc, ids) !== keys[k])) {
            // its shape no longer matches: built again for the structure as it is
            job = poseFor(doc, ids, host);
            r = await job.result;
            ids = ids.filter((id) => doc.atoms.has(id) && !taken.has(id));
            if (!ids.length)
                continue;
        }
        // (the shape's atoms are those of the molfile it was built from)
        const piece = 'pose' in r ? solidPiece(doc, ids, r.pose, job.ex) : null;
        if (piece && piece !== 'axis')
            add(piece);
        else {
            notes.push('problem' in r ? r.message : piece === 'axis' ? 'The 3-D shape has a chiral axis (Ra or Sa) in the opposite configuration from the drawing.' : 'No 3-D shape could be placed over this drawing.');
            add(flatPiece(doc, ids));
        }
    }
    const turn = new PerspectiveTurn(pieces);
    if (host)
        turn.before = Promise.all(pieces.map((p) => host.smiles(toMolfile(doc, p.ids).molblock).catch(() => null)));
    return { turn, notes };
}
/** Whether the structures still mean what they did before the turn (null: can't tell). */
export async function stillMeans(doc, turn, host) {
    const before = await turn.before;
    if (!before)
        return null;
    // (with the atoms the turn added to each structure: a crowded centre's hydrogen, drawn wedged
    // when no bond could carry its wedge, is what says the centre's configuration now)
    const after = await Promise.all(turn.pieces.map((p) => host.smiles(toMolfile(doc, structuresOf(doc, p.ids).flat()).molblock).catch(() => null)));
    const same = await Promise.all(before.map(async (s, i) => {
        const a = after[i];
        if (!s || !a || s === a)
            return true;
        // a hydrogen drawn as an atom (wedged) stays in the engine's SMILES of a drawing ([H][C@@](F)…)
        // but not in its SMILES of a SMILES, so both are read back once more before they count as different
        const [x, y] = await Promise.all([host.smiles(s).catch(() => null), host.smiles(a).catch(() => null)]);
        return !!x && x === y;
    }));
    return same.every(Boolean);
}
/** Make structures ordinary flat drawings again: they keep how they look but forget their depth. Call inside an edit. */
export function flatten(doc, atomIds) {
    let n = 0;
    for (const id of atomIds) {
        const a = doc.atoms.get(id);
        if (!a || (a.depth === undefined && !a.xyz))
            continue;
        doc.updateAtom(id, { depth: undefined, xyz: undefined });
        n++;
    }
    return n;
}
/**
 * Structures turned as they are (no shape built): flat sheets, or the 3-D shape their atoms'
 * depths already give them (a structure turned with 3-D Perspective). For the slide show's Turn
 * in 3-D, which turns copies of the slide's drawing frame by frame.
 */
export function sheetTurn(doc, atomIds) {
    return new PerspectiveTurn(structuresOf(doc, atomIds).map((ids) => flatPiece(doc, ids)));
}
