// Ready-made structures (ring systems, heterocycles, amino acids, sugars) and how they are put
// into a drawing: on their own, fused onto a bond, or joined to an atom. The shapes are made by
// scripts/make-templates.mjs, with a bond length of 1 and the middle at (0, 0).
import { layerByDepth } from './crossing';
import data from './templates.json';
import conformerData from './conformers.json';
import metalData from './metal-templates.json';
import ligandData from './ligand-library.json';
import { enhancedGroupsFor, outsideValence, radicalElectrons } from '../model';
import { mirrorRule, possibleStereocentres, turnedHDot } from './stereo';
import { atomDrawn, atomPickable } from '../editor/frames';
import { add, sub, mul, dist, angleOf, DEG } from '../geom';
import { elementNumber, implicitHydrogens, SYMBOLS } from './elements';
import { atomAt, MERGE_FRACTION } from './chemgeom';
import { circleRing, takesBonds } from './aromatic';
import { bondHapto } from './hapto';
const RADICALS = ['singlet', 'doublet', 'triplet'];
/** A template atom's extras as atom fields, leaving out anything that isn't one (a settings file edited by hand). */
function moreOf(m) {
    if (!m || typeof m !== 'object')
        return {};
    const { iso, rad, hd, es, grp } = m;
    const esOk = !!es && typeof es === 'object' && (es.type === 'abs' || ((es.type === 'and' || es.type === 'or') && (es.group === undefined || (Number.isInteger(es.group) && es.group > 0))));
    return {
        ...(Number.isInteger(iso) && iso > 0 ? { isotope: iso } : {}), ...(RADICALS.includes(rad) ? { radical: rad } : {}),
        ...(hd === 'dot' || hd === 'dash' ? { hDot: hd } : {}),
        ...(esOk ? { enhStereo: es.type === 'abs' ? { type: 'abs' } : { type: es.type, ...(es.group !== undefined ? { group: es.group } : {}) } } : {}),
        ...(typeof grp === 'string' && grp.trim() ? { group: grp } : {}),
    };
}
/** A template atom's enhanced stereo, when it is one Chemweave reads (a hand-edited settings file's other values are not). */
export function templateEnhStereo(more) {
    return moreOf(more).enhStereo;
}
/** A template atom's H-Dot or H-Dash as placed: turned over (dot for dash) when the template is placed as its mirror image, so it is the same molecule. */
export function placedHDot(more, mirror) {
    const hd = moreOf(more).hDot;
    return hd && mirror ? turnedHDot(hd) : hd;
}
export const TEMPLATES = [...data, ...conformerData, ...metalData, ...ligandData.templates];
const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));
export const templateById = (id) => BY_ID.get(id);
/** The person's own templates, in the order they were saved. */
let OWN = [];
export const ownTemplates = () => OWN;
/** Use these as the person's own templates (replacing any before). */
export function setOwnTemplates(list) {
    for (const t of OWN)
        BY_ID.delete(t.id);
    OWN = list.filter((t) => !TEMPLATES.some((b) => b.id === t.id));
    for (const t of OWN)
        BY_ID.set(t.id, t);
}
/** Every way a bond is drawn (model.ts BondDisplay), for checking a template read from the settings file. */
const BOND_DISPLAYS = new Set(['solid', 'wedge', 'hashWedge', 'hash', 'bold', 'dash', 'wavy', 'dative', 'hollowWedge', 'wavyWedge', 'hydrogen', 'ionic']);
/** The bond orders the drawing has (model.ts Bond.order, and PARTIAL), for a variable attachment's order read from the settings file. */
const BOND_ORDERS = new Set([0.5, 1, 1.5, 2, 3, 4]);
/** Own templates read from the settings file, keeping only ones that make sense. */
export function parseOwnTemplates(raw) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const t of raw) {
        if (!t || typeof t.id !== 'string' || typeof t.name !== 'string' || !Array.isArray(t.atoms) || !Array.isArray(t.bonds))
            continue;
        const n = t.atoms.length;
        // (a bond's order one the drawing has, and its look one it knows, as for a variable attachment's
        // bond below: a template with any other is left out; coordinators #1158)
        const atomsOk = n > 0 && t.atoms.every((a) => Array.isArray(a) && Number.isFinite(a[0]) && Number.isFinite(a[1]) && typeof a[2] === 'string');
        const bondsOk = t.bonds.every((b) => Array.isArray(b) && Number.isInteger(b[0]) && Number.isInteger(b[1]) && b[0] >= 0 && b[1] >= 0 && b[0] < n && b[1] < n && BOND_ORDERS.has(b[2]) && (b[3] === undefined || BOND_DISPLAYS.has(b[3])));
        if (!atomsOk || !bondsOk)
            continue;
        const attach = Number.isInteger(t.attach) && t.attach >= 0 && t.attach < n ? t.attach : 0;
        const fuse = Array.isArray(t.fuse) && t.fuse.length === 2 && t.fuse.every((i) => Number.isInteger(i) && i >= 0 && i < n) ? t.fuse : undefined;
        const idx = (i) => Number.isInteger(i) && i >= 0 && i < n;
        const hapto = Array.isArray(t.hapto) ? t.hapto.filter((h) => Array.isArray(h) && idx(h[0]) && Array.isArray(h[1]) && h[1].length >= 2 && h[1].every(idx)) : [];
        // (a variable attachment: its group's atom, outside the ring; the atoms it may be on, each once and
        // all in the ring; the ring, each atom once; and a bond display the drawing knows, or none)
        const distinct = (l) => new Set(l).size === l.length;
        const variable = Array.isArray(t.variable) ? t.variable.filter((v) => Array.isArray(v) && idx(v[0]) && Array.isArray(v[1]) && Array.isArray(v[2])
            && v[2].length >= 2 && v[2].every(idx) && distinct(v[2]) && v[1].length >= 2 && v[1].every((i) => v[2].includes(i)) && distinct(v[1])
            && !v[2].includes(v[0]) && (v[3] === undefined || BOND_DISPLAYS.has(v[3])) && (v[4] === undefined || v[4] === null || (Number.isInteger(v[4]) && v[4] >= 0)) && (v[5] === undefined || BOND_ORDERS.has(v[5]))) : [];
        // (groups that share a point, by its number, share its atoms and ring too: a later one that
        // doesn't keeps a point of its own)
        const firstOf = new Map();
        const same = (x, y) => x.length === y.length && x.every((i) => y.includes(i));
        for (let k = 0; k < variable.length; k++) {
            const v = variable[k], n = v[4];
            if (n === undefined || n === null)
                continue;
            const f = firstOf.get(n);
            if (!f)
                firstOf.set(n, v);
            else if (!same(f[1], v[1]) || !same(f[2], v[2]))
                variable[k] = v[5] === undefined ? [v[0], v[1], v[2], v[3] ?? 'solid'] : [v[0], v[1], v[2], v[3] ?? 'solid', null, v[5]];
        }
        out.push({ id: t.id, name: t.name, group: 'own', atoms: t.atoms, bonds: t.bonds, attach, ...(fuse ? { fuse } : {}), ...(t.join === 'bond' ? { join: 'bond' } : {}), ...(hapto.length ? { hapto } : {}), ...(variable.length ? { variable } : {}) });
    }
    return out;
}
/**
 * A template made from drawn atoms (and the bonds between them): one bond long, centred on
 * (0, 0). It joins things at an end atom (the leftmost with fewest bonds) and fuses along a ring
 * bond when it has one.
 */
export function templateFromAtoms(doc, ids, name, id) {
    const list = [...ids].filter((i) => { const a = doc.atoms.get(i); return !!a && !a.attach && !a.multi; });
    if (!list.length)
        return null;
    const index = new Map(list.map((i, k) => [i, k]));
    const bonds = [...doc.bonds.values()].filter((b) => index.has(b.a1) && index.has(b.a2));
    const L = bonds.length ? bonds.reduce((s, b) => s + dist(doc.atoms.get(b.a1), doc.atoms.get(b.a2)), 0) / bonds.length : doc.style.bondLength;
    let cx = 0, cy = 0;
    for (const i of list) {
        const a = doc.atoms.get(i);
        cx += a.x;
        cy += a.y;
    }
    cx /= list.length;
    cy /= list.length;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const atoms = list.map((i) => {
        const a = doc.atoms.get(i);
        const t = [r3((a.x - cx) / L), r3((a.y - cy) / L), SYMBOLS[a.z] || 'C'];
        // (an H-Dot or H-Dash and enhanced stereo too: ring-fusion and &1 / or1 stereo stays with the template)
        const more = {
            ...(a.isotope ? { iso: a.isotope } : {}), ...(a.radical ? { rad: a.radical } : {}),
            ...(a.hDot ? { hd: a.hDot } : {}), ...(a.enhStereo ? { es: { ...a.enhStereo } } : {}),
            // (and a contracted label's group, so the label placed again still stands for it, not for
            // whatever its text reads as)
            ...(a.label && a.group ? { grp: a.group } : {}),
        };
        const has = Object.keys(more).length > 0;
        if (a.charge || a.label || has)
            t.push(a.charge);
        if (a.label || has)
            t.push(a.label ?? '');
        if (has)
            t.push(more);
        return t;
    });
    const tb = bonds.map((b) => {
        const t = [index.get(b.a1), index.get(b.a2), b.order];
        if (b.display !== 'solid')
            t.push(b.display);
        return t;
    });
    // hapto bonds: a metal bonded to the middle of drawn atoms, all of them in the template
    // (a variable attachment, a group on any atom of a ring, is a multicenter point too, but it is not
    // a metal's hapto bond: it is kept as its own kind, so a saved template puts it back as one)
    const hapto = [], variable = [];
    // (each point with two or more groups on it, numbered, so placing the template makes it one
    // point again and not one each, which would let two of them on one ring atom; #1132, from #1090)
    const shared = new Map();
    for (const b of doc.bonds.values()) {
        const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
        const [c, m] = p?.multi ? [p, q] : q?.multi ? [q, p] : [];
        if (!c?.multi || !m || !index.has(m.id) || !c.multi.every((i) => index.has(i)))
            continue;
        if (c.variable) {
            const ring = c.ringOf ?? c.multi;
            if (!ring.every((i) => index.has(i)))
                continue;
            const v = [index.get(m.id), c.multi.map((i) => index.get(i)), ring.map((i) => index.get(i))];
            const groups = (doc.adj.get(c.id) ?? []).filter((x) => { const e = doc.bonds.get(x); return index.has(e.a1 === c.id ? e.a2 : e.a1); }).length;
            if (groups > 1) {
                if (!shared.has(c.id))
                    shared.set(c.id, shared.size);
                v.push(b.display, shared.get(c.id));
            }
            else if (b.display !== 'solid' || b.order !== 1)
                v.push(b.display);
            // (a double bond, an =O on any ring atom, stays double: #321 on #1145)
            if (b.order !== 1) {
                if (v.length < 5)
                    v.push(null);
                v.push(b.order);
            }
            variable.push(v);
            continue;
        }
        const h = [index.get(m.id), c.multi.map((i) => index.get(i))];
        if (b.display !== 'solid')
            h.push(b.display);
        hapto.push(h);
    }
    const degree = (k) => tb.filter((b) => b[0] === k || b[1] === k).length;
    let attach = 0;
    for (let k = 1; k < atoms.length; k++) {
        if (degree(k) < degree(attach) || (degree(k) === degree(attach) && atoms[k][0] < atoms[attach][0]))
            attach = k;
    }
    const ringBond = bonds.find((b) => doc.ringThroughBond(b.id) !== null);
    const out = { id, name, group: 'own', atoms, bonds: tb, attach };
    if (hapto.length)
        out.hapto = hapto;
    if (variable.length)
        out.variable = variable;
    if (ringBond)
        out.fuse = [index.get(ringBond.a1), index.get(ringBond.a2)];
    else
        out.join = 'bond';
    return out;
}
export function placePoint(pl, x, y) {
    const yy = pl.mirror ? -y : y;
    const c = Math.cos(pl.angle), s = Math.sin(pl.angle);
    return { x: pl.origin.x + pl.scale * (x * c - yy * s), y: pl.origin.y + pl.scale * (x * s + yy * c) };
}
export const templatePoints = (t, pl) => pl.pts ?? t.atoms.map(([x, y]) => placePoint(pl, x, y));
/** The template with its middle at a point, turned by an angle (radians, clockwise on screen). */
export function freePlacement(at, L, angle = 0) {
    return { origin: at, scale: L, angle, mirror: false };
}
/** The ways of laying the template's fuse bond along the bond p–q: either way round, either side. */
export function fusePlacements(t, p, q) {
    if (!t.fuse)
        return [];
    const out = [];
    for (const mirror of [false, true]) {
        for (const [a, b] of [[p, q], [q, p]]) {
            const f1 = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, t.atoms[t.fuse[0]][0], t.atoms[t.fuse[0]][1]);
            const f2 = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, t.atoms[t.fuse[1]][0], t.atoms[t.fuse[1]][1]);
            const scale = dist(a, b) / Math.max(1e-9, dist(f1, f2));
            const angle = angleOf(sub(b, a)) - angleOf(sub(f2, f1));
            const rotF1 = { x: f1.x * Math.cos(angle) - f1.y * Math.sin(angle), y: f1.x * Math.sin(angle) + f1.y * Math.cos(angle) };
            out.push({ origin: sub(a, mul(rotF1, scale)), scale, angle, mirror });
        }
    }
    return out;
}
/**
 * The ways of putting the template's attach atom on an atom at `a` (or a bond away from it,
 * for templates joined by a bond), with the rest of the template lying towards `dir`. The turn
 * is rounded to 30° so rings stay square to the page.
 */
export function atomPlacements(t, a, dir, L, byBond) {
    const [px, py] = t.atoms[t.attach];
    const at = byBond ? add(a, mul(dir, L)) : a;
    const out = [];
    if (t.upright) {
        // as drawn, or mirrored left to right (mirrored top to bottom, turned round), whichever
        // has the template lying towards `dir` first
        const flips = [[false, 0], [true, Math.PI]];
        if ((-px >= 0) !== (dir.x >= 0))
            flips.reverse();
        for (const [mirror, angle] of flips) {
            const P = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle, mirror }, px, py);
            out.push({ origin: sub(at, mul(P, L)), scale: L, angle, mirror });
        }
        return out;
    }
    for (const mirror of [false, true]) {
        const P = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, px, py);
        // from the attach atom towards the middle of the template
        const v = { x: -P.x, y: -P.y };
        let angle = angleOf(dir) - angleOf(v);
        angle = Math.round(angle / (30 * DEG)) * 30 * DEG;
        const rp = { x: P.x * Math.cos(angle) - P.y * Math.sin(angle), y: P.x * Math.sin(angle) + P.y * Math.cos(angle) };
        out.push({ origin: sub(at, mul(rp, L)), scale: L, angle, mirror });
    }
    return out;
}
/** How crowded a placement would be: atoms of the drawing close to the new atoms. */
export function crowdingOf(doc, t, pl, ignore, ok) {
    const L = pl.scale;
    let c = 0;
    for (const p of templatePoints(t, pl)) {
        for (const a of doc.atomsNear(p, L * 1.2)) {
            // (an atom that isn't drawn, a hidden figure's, takes no room)
            if (ignore.has(a.id) || !atomDrawn(doc, a.id))
                continue;
            const d = dist(a, p);
            // lands on an atom: shared, not crowded (but not on a locked figure's, which a template does not join: atomAt)
            if (d < L * 0.3 && atomPickable(doc, a.id) && (!ok || ok(a.id)))
                continue;
            c += (L * 1.2 - d) / L;
        }
    }
    return c;
}
/** The templates whose one-bond carbons are bond ends (axial and equatorial, up and down, a sawhorse's), not methyls. */
const BOND_END_TEMPLATE = /-(ae|subs)(-\d+)?$|^sawhorse-/;
/** Which drawn atom each template atom lands on (shared), worked out before any is made; adds each to `used`. */
function landingAtoms(doc, t, pts, tol, used, opts) {
    return t.atoms.map((_, i) => {
        let id = opts.existing?.get(i);
        if (id === undefined && !opts.noMerge) {
            const hit = atomAt(doc, pts[i], tol, used, opts.ok);
            if (hit)
                id = hit.id;
        }
        if (id !== undefined)
            used.add(id);
        return id;
    });
}
/**
 * The template's bond ends (a chair's axial or equatorial bond) that placing it leaves out, on a shared atom
 * with no room for them: what placeTemplate draws, so the hover preview draws the same.
 */
export function templateBondEndsLeftOut(doc, t, pl, opts = {}) {
    const at = landingAtoms(doc, t, templatePoints(t, pl), pl.scale * MERGE_FRACTION, new Set(opts.existing?.values() ?? []), opts);
    return bondEndsLeftOut(doc, t, at, opts);
}
function bondEndsLeftOut(doc, t, at, opts) {
    // A template's plain bond end (an axial or equatorial bond of a chair) on a shared atom with no
    // room for it is left out: fused at a ring N, a chair's bond end there would give a neutral N
    // four bonds. Each shared atom's own bonds, and the template's ring bonds to it, are counted
    // first (aromatic.ts takesBonds, as noRoom below).
    const skip = new Set();
    const bondEnds = !!t.z && BOND_END_TEMPLATE.test(t.id);
    const tDegree = t.atoms.map(() => 0);
    for (const [p, q] of t.bonds) {
        tDegree[p]++;
        tDegree[q]++;
    }
    // (only a ring drawn in perspective with its bonds, axial and equatorial or up and down, or a
    // sawhorse has such bond ends: elsewhere, a steroid's or camphor's too, a carbon on one bond is a
    // methyl of the structure, kept, and the valence check shows an atom it overfills)
    // (not the atom a join bonds to, opts.bondFrom's: left out, its join would go to the full atom)
    const stubOf = (k, from) => bondEnds && at[k] === undefined && !(opts.bondFrom !== undefined && k === t.attach) && tDegree[k] === 1 && t.atoms[k][2] === 'C' && !t.atoms[k][3] && !t.atoms[k][4] && !t.atoms[k][5]
        && t.bonds.some(([p, q, o, d]) => ((p === k && q === from) || (q === k && p === from)) && o === 1 && (!d || d === 'solid'));
    t.atoms.forEach((_, i) => {
        const sid = at[i];
        const a = sid === undefined ? undefined : doc.atoms.get(sid);
        if (!a)
            return;
        const stubs = [];
        let count = radicalElectrons(a);
        for (const bid of doc.adj.get(a.id) ?? []) {
            const bb = doc.bonds.get(bid);
            if (!outsideValence(bb))
                count += bb.order;
        }
        for (const [p, q, o, d] of t.bonds) {
            if (p !== i && q !== i)
                continue;
            const k = p === i ? q : p;
            if (stubOf(k, i)) {
                stubs.push(k);
                continue;
            }
            const other = at[k];
            if (other !== undefined && (other === a.id || doc.bondBetween(a.id, other)))
                continue;
            if (!outsideValence({ display: d ?? 'solid', order: o }))
                count += o;
        }
        for (const k of stubs) {
            if (takesBonds(a, Math.ceil(count - 1e-6) + 1))
                count++;
            else
                skip.add(k);
        }
    });
    return skip;
}
/**
 * Add a template to the drawing. Atoms that land on atoms already there are shared. Returns
 * the drawing's atom for each template atom (for a bond end left out, the atom it hangs from, so
 * the list stays one per template atom). Call inside an edit.
 */
export function placeTemplate(doc, t, pl, opts = {}) {
    const pts = templatePoints(t, pl);
    const tol = pl.scale * MERGE_FRACTION;
    const extra = opts.scale && opts.scale !== 1 ? { s: opts.scale } : {};
    const ids = [];
    const used = new Set(opts.existing?.values() ?? []);
    const shared = new Set();
    // a template drawn in perspective: each atom's depth, so crossing bonds overlap the right way
    // (a template placed as its mirror image has its depths turned over too, so it is the same
    // molecule: its wedges are turned over below)
    const depth = opts.depth ?? (t.z && t.z.length === t.atoms.length && !pl.pts ? t.z.map((z) => z * pl.scale * (pl.mirror ? -1 : 1)) : undefined);
    for (const [id, d] of opts.atomDepth ?? [])
        if (doc.atoms.get(id)?.depth === undefined)
            doc.updateAtom(id, { depth: d });
    // (a saved template's AND and OR groups get numbers of their own, so its &1 doesn't join a drawn &1)
    // (read only when the template has some: it is a pass over the whole drawing, on every hover preview)
    const tEs = t.atoms.map((a) => moreOf(a[5]).enhStereo);
    const groupFor = tEs.some((e) => e && e.type !== 'abs') ? enhancedGroupsFor(doc, tEs) : (_t, g) => g;
    // which drawn atom each template atom lands on (shared), worked out before any is made
    const at = landingAtoms(doc, t, pts, tol, used, opts);
    const skip = bondEndsLeftOut(doc, t, at, opts);
    const sharedMarks = [];
    t.atoms.forEach(([, , el, charge, label, more], i) => {
        let id = at[i];
        // (a bond end left out is the atom it hangs from, in the list of atoms placed)
        if (skip.has(i)) {
            const [p, q] = t.bonds.find(([p, q]) => p === i || q === i);
            ids.push(at[p === i ? q : p]);
            return;
        }
        const { group, ...m } = moreOf(more), hDot = placedHDot(more, pl.mirror);
        const es = m.enhStereo && m.enhStereo.type !== 'abs' ? { type: m.enhStereo.type, group: groupFor(m.enhStereo.type, m.enhStereo.group ?? 1) } : m.enhStereo;
        if (id !== undefined) {
            shared.add(id);
            if (opts.move?.has(i))
                doc.updateAtom(id, { x: pts[i].x, y: pts[i].y, ...(depth ? { depth: depth[i] } : {}) });
            else if (depth && doc.atoms.get(id).depth === undefined)
                doc.updateAtom(id, { depth: depth[i] });
            // (a shared atom keeps its own H mark and enhanced stereo; one with none takes the
            // template's, as placed: a saved trans-decalin fused onto a drawn ring keeps its fusion H's;
            // given below, once every bond is made, only where the atom can still carry it)
            const own = doc.atoms.get(id);
            if ((hDot && !own.hDot) || (es && !own.enhStereo))
                sharedMarks.push([id, hDot && !own.hDot ? hDot : undefined, es && !own.enhStereo ? es : undefined]);
        }
        else {
            const z = elementNumber(el) ?? 6;
            id = doc.addAtom(pts[i].x, pts[i].y, z, { ...extra, ...(charge ? { charge } : {}), ...(label ? { label, ...(group ? { group } : {}) } : {}), ...m, ...(hDot ? { hDot } : {}), ...(es ? { enhStereo: es } : {}), ...(depth ? { depth: depth[i] } : {}) }).id;
        }
        used.add(id);
        ids.push(id);
    });
    // A shared atom that already has a double bond keeps it, and the template's double bonds are
    // moved round so none lands next to it (benzene + pyridine gives quinoline, not a dihydro one).
    // So too a shared atom with no room for a double bond, with the template's bonds to it counted as
    // single: a typed NMe or NH, or an N with three bonds (aromatic.ts takesBonds, as ringDoubles has it).
    const hasDouble = (id) => (doc.adj.get(id) ?? []).some((bid) => (doc.bonds.get(bid)?.order ?? 0) >= 2);
    const noRoom = (i) => {
        const a = doc.atoms.get(ids[i]);
        if (!a)
            return false;
        let used = radicalElectrons(a);
        for (const bid of doc.adj.get(ids[i]) ?? []) {
            const bb = doc.bonds.get(bid);
            if (!outsideValence(bb))
                used += bb.order;
        }
        for (const [p, q] of t.bonds)
            if ((p === i || q === i) && !skip.has(p) && !skip.has(q) && ids[p] !== ids[q] && !doc.bondBetween(ids[p], ids[q]))
                used++;
        return !takesBonds(a, Math.ceil(used - 1e-6) + 1);
    };
    // (worked out before the template's bonds are made)
    const full = new Set(t.atoms.flatMap((_, i) => (shared.has(ids[i]) && noRoom(i) ? [i] : [])));
    const satisfied = (i) => shared.has(ids[i]) && (hasDouble(ids[i]) || full.has(i));
    const doubles = t.atoms.some((_, i) => satisfied(i)) ? rematch(t, satisfied) : null;
    const added = [];
    t.bonds.forEach(([i, j, order, display], k) => {
        const a = ids[i], b = ids[j];
        if (skip.has(i) || skip.has(j) || a === b || doc.bondBetween(a, b))
            return;
        let o = order;
        if (doubles && (o === 1 || o === 2) && !display)
            o = doubles.has(k) ? 2 : 1;
        else if (o === 2 && (satisfied(i) || satisfied(j)))
            o = 1;
        // (a mirror image needs its stereo bonds turned over to keep the same molecule: below, once
        // every bond is there, as which atom a plain bold bond is read for depends on them all)
        added.push(doc.addBond(a, b, o, display ?? 'solid', extra).id);
    });
    if (pl.mirror) {
        const rule = mirrorRule(doc);
        const turned = added.map((id) => [id, rule(doc.bonds.get(id))]);
        for (const [id, d] of turned)
            if (d !== doc.bonds.get(id).display)
                doc.updateBond(id, { display: d });
    }
    for (const [m, members, display] of t.hapto ?? [])
        bondHapto(doc, ids[m], members.map((i) => ids[i]), display ?? 'solid');
    // (a point numbered in the template is made once, for all its groups)
    const points = new Map();
    for (const [from, members, ring, display, point, order] of t.variable ?? []) {
        const multi = members.map((i) => ids[i]);
        // (a "ring" of two atoms is just the atoms it may be on: a point with no ring of its own, as
        // from a file)
        const ringOf = ring.length < 3 ? undefined : ring.map((i) => ids[i]);
        let pt = point === undefined || point === null ? undefined : points.get(point);
        if (pt === undefined) {
            const at = doc.centreOf({ multi, ringOf });
            if (!at)
                continue;
            pt = doc.addAtom(at.x, at.y, 0, { multi, ...(ringOf ? { ringOf } : {}), variable: true, ...extra }).id;
            if (point !== undefined && point !== null)
                points.set(point, pt);
        }
        // (an =O placed on an atom already there with no room for a double bond, an O already
        // bonded, is bonded singly rather than overbonded: #321 on #1145)
        let bo = order ?? 1;
        const fa = doc.atoms.get(ids[from]);
        if (bo > 1 && fa && shared.has(ids[from])) {
            let used = radicalElectrons(fa);
            for (const bid of doc.adj.get(ids[from]) ?? []) {
                const bb = doc.bonds.get(bid);
                if (!outsideValence(bb))
                    used += bb.order;
            }
            if (!takesBonds(fa, Math.ceil(used - 1e-6) + bo))
                bo = 1;
        }
        if (!doc.bondBetween(ids[from], pt))
            doc.addBond(ids[from], pt, bo, display ?? 'solid', extra);
    }
    if (opts.bondFrom !== undefined && !doc.bondBetween(opts.bondFrom, ids[t.attach]))
        doc.addBond(opts.bondFrom, ids[t.attach], 1, 'solid', extra);
    // A shared atom takes the template's H mark only when it is still a carbon with one hydrogen
    // (three bonds, as a ring-fusion CH: IUPAC 2006 ST-1.11, H-Dot/H-Dash mark that hydrogen), and its
    // enhanced stereo only when it can still be a stereocentre: fused by its central bond onto a ring
    // bond whose atoms have a group of their own, a decalin's fusion carbon has four carbons, no H.
    if (sharedMarks.length) {
        const centres = possibleStereocentres(doc, sharedMarks.flatMap(([id]) => [...doc.fragmentOf(id)]));
        for (const [id, hDot, es] of sharedMarks) {
            const a = doc.atoms.get(id);
            const cov = (doc.adj.get(id) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)));
            const oneH = a.z === 6 && !a.label && !a.charge && !a.radical && cov.length === 3 && implicitHydrogens(6, doc.valenceSum(id), 0) === 1;
            if (hDot && oneH)
                doc.updateAtom(id, { hDot });
            if (es && centres.has(id))
                doc.updateAtom(id, { enhStereo: es });
        }
    }
    if (depth)
        layerByDepth(doc, ids);
    for (const ring of t.circle ?? [])
        circleRing(doc, ring.map((i) => ids[i]));
    for (const [kind, x1, y1, x2, y2] of t.shapes ?? []) {
        const a = placePoint(pl, x1, y1), b = placePoint(pl, x2, y2);
        if (kind === 'oval') {
            // a circle stays a circle when turned: keep it square on its middle
            const r = Math.hypot(b.x - a.x, b.y - a.y) / 2 / Math.SQRT2;
            const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            doc.addShape({ kind: 'oval', x1: c.x - r, y1: c.y - r, x2: c.x + r, y2: c.y + r });
        }
        else {
            doc.addShape({ kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
    }
    return ids;
}
/**
 * Places for the template's double bonds when some of its atoms already have one in the
 * drawing: every other atom that had a double bond gets exactly one again. Returns the indexes
 * of the bonds to make double, or null when no arrangement works.
 */
export function rematch(t, satisfied) {
    const conj = new Set();
    for (const [a, b, o] of t.bonds)
        if (o === 2) {
            conj.add(a);
            conj.add(b);
        }
    const need = [...conj].filter((i) => !satisfied(i));
    const needs = new Set(need);
    const cand = t.bonds.map(([a, b, o, d], k) => ({ a, b, o, d, k })).filter((c) => (c.o === 1 || c.o === 2) && !c.d && needs.has(c.a) && needs.has(c.b));
    const mate = new Map();
    const solve = () => {
        // the atom with fewest choices first
        let pick = -1;
        let opts = [];
        for (const i of need) {
            if (mate.has(i))
                continue;
            const o = cand.filter((c) => (c.a === i && !mate.has(c.b)) || (c.b === i && !mate.has(c.a)));
            if (pick < 0 || o.length < opts.length) {
                pick = i;
                opts = o;
            }
        }
        if (pick < 0)
            return true;
        for (const c of opts) {
            mate.set(c.a, c.k);
            mate.set(c.b, c.k);
            if (solve())
                return true;
            mate.delete(c.a);
            mate.delete(c.b);
        }
        return false;
    };
    return solve() ? new Set(mate.values()) : null;
}
/** Turn an angle to the nearest 15° (for dragging a template round). */
export const snap15 = (a) => Math.round(a / (15 * DEG)) * 15 * DEG;
