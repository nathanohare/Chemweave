// Small pictures of the templates for the tool palettes, drawn as SVG from the template data.
// Labels are laid out the way the drawing lays them out (H2N on the left, HO pointing away from
// the bonds), at the drawing's own label size for the bond length, so a picture looks like the
// structure you get.
import { placedHDot, templateEnhStereo } from '../chem/templates';
import { Doc, enhancedText, outsideValence } from '../model';
import { chargeInk, labelSpec, layoutLabel } from '../chem/labels';
import { elementNumber, isMetal, metalBondRoom, givesPairToMetal, saturatedOnium } from '../chem/elements';
import { arialWidth } from '../text-metrics';
import { inkCut, ownInk, placeInk } from '../chem/label-ink';
import { ACS_1996 } from '../style';
import { passParam } from '../geom';
import { circleIn, ellipseAxes } from '../chem/aromatic';
import { chainArc, chainOrder } from '../chem/hapto';
const SHORT = {};
/** Three-letter code for an amino acid, from its name "L-Alanine (Ala, A)"; a nucleic acid's code, from "Thymidine (dT)". */
const codeOf = (t) => (SHORT[t.id] ??= (t.group === 'nucleic' ? /\(([^()]+)\)$/ : /\((\w{3}),/).exec(t.name)?.[1] ?? '');
/** Templates shown with their code: on its own on a tool bar button, and under the picture in a palette. */
const CODED = new Set(['amino', 'nucleic']);
/** Label size and clearance as fractions of the bond length (ACS Document 1996: 10 pt labels on 14.4 pt bonds). */
const FONT = ACS_1996.labelSize / ACS_1996.bondLength;
const MARGIN = ACS_1996.marginWidth / ACS_1996.bondLength;
/** Height of the three-letter code under an amino acid. */
const CODE_H = 12;
const f = (v) => v.toFixed(1);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function svg(size, body) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" font-family="Arial, Helvetica, sans-serif" aria-hidden="true">${body}</svg>`;
}
/** `maxBond`: the longest a bond is drawn, in pixels (a big picture of a small ligand stays in scale). */
export function templateIcon(t, size = 44, maxBond = 12) {
    const small = size < 40;
    // A tool bar button is too small for a whole amino acid: it shows the three-letter code.
    if (small && CODED.has(t.group)) {
        return svg(size, `<text x="${size / 2}" y="${size / 2 + 4}" font-size="12" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">${esc(codeOf(t))}</text>`);
    }
    const showCode = CODED.has(t.group);
    // ...and a sugar shows its ring, with only the ring oxygen labelled.
    const ringOnly = small && t.group === 'sugars';
    const n = t.atoms.length;
    const order = new Array(n).fill(0);
    const nbrs = t.atoms.map(() => []);
    // bonds to a metal count only as far as the atom's usual valence allows (PPh3 on M is no PH)
    const metal = t.atoms.map(([, , el, , text]) => text === 'M' || (!text && isMetal(elementNumber(el) ?? 0)));
    const toMetal = new Array(n).fill(0), aromatic = new Array(n).fill(0);
    for (const [a, b, o, disp] of t.bonds) {
        nbrs[a].push(b);
        nbrs[b].push(a);
        // a dative, hydrogen or ionic bond leaves both atoms' hydrogens as they were (H3N→BF3), as Doc.valenceSum
        if (outsideValence({ display: disp ?? 'solid', order: o }))
            continue;
        if (metal[b])
            toMetal[a] += o;
        else
            order[a] += o;
        if (metal[a])
            toMetal[b] += o;
        else
            order[b] += o;
        if (o === 1.5) {
            aromatic[a]++;
            aromatic[b]++;
        }
    }
    // (a ring atom between aromatic bonds follows Doc.valenceSum: no H on an uncharged ring O, S, Se or Te, one on
    // a pyrrole-type N or P, none on a Cp anion's carbon; asked of a drawing made from the template)
    const counted = new Set();
    if (aromatic.some((c) => c > 0)) {
        const d = new Doc();
        let ids = [];
        d.bulk(() => {
            // (with its radical, whose electron takes the place of an H)
            ids = t.atoms.map(([x, y, el, charge, text, more]) => d.addAtom(x, y, elementNumber(el) ?? 6, { charge: charge ?? 0, label: text ?? null, radical: more?.rad }).id);
            for (const [a, b, o, disp] of t.bonds)
                d.addBond(ids[a], ids[b], o, disp);
        });
        aromatic.forEach((c, i) => { if (c > 0) {
            order[i] = d.valenceSum(ids[i]);
            counted.add(i);
        } });
    }
    const bondsOf = (i) => t.bonds.flatMap(([a, b, o, disp]) => (outsideValence({ display: disp ?? 'solid', order: o }) ? [] : a === i ? [[b, o]] : b === i ? [[a, o]] : []));
    const onium = (j) => { const [, , el, charge, text] = t.atoms[j]; const bs = bondsOf(j); return !text && !metal[j] && saturatedOnium(elementNumber(el) ?? 6, charge ?? 0, bs.map(([, o]) => o), bs.some(([k]) => metal[k])); };
    // (a template atom's own radical, kept with it: its electrons take valence, as Doc.valenceSum counts them)
    const radOf = (i) => { const r = t.atoms[i][5]?.rad; return r === 'doublet' ? 1 : r === 'singlet' || r === 'triplet' ? 2 : 0; };
    t.atoms.forEach(([, , el, charge, text], i) => {
        if (!toMetal[i] || counted.has(i))
            return;
        const z = elementNumber(el) ?? 6;
        let room = text || metal[i] ? undefined : metalBondRoom(z, order[i], charge ?? 0, radOf(i));
        // (an ylide's carbanion next to its onium gives its lone pair, so keeps its hydrogens, as Doc.valenceSum: an onium
        // across a dative, hydrogen or ionic bond is no ylide's)
        if (room !== undefined && givesPairToMetal(z, charge ?? 0, bondsOf(i).filter(([j]) => metal[j]).map(([, o]) => o), bondsOf(i).some(([j]) => onium(j))))
            room = 0;
        order[i] += room === undefined ? toMetal[i] : Math.min(toMetal[i], room);
    });
    // a variable attachment's group is bonded to the middle of its ring (where the drawing puts the
    // attachment point): one bond more for its label, toward that middle
    const middle = (ring) => ({ x: ring.reduce((s, i) => s + t.atoms[i][0], 0) / ring.length, y: ring.reduce((s, i) => s + t.atoms[i][1], 0) / ring.length });
    const toMiddle = t.atoms.map(() => []);
    for (const [from, , ring, , , bo] of t.variable ?? []) {
        toMiddle[from].push(middle(ring));
        order[from] += bo ?? 1;
    }
    // Labels in bond-length units, relative to their atom.
    const stub = new Set(t.stubs ?? []);
    // (an atom the picture shows no label or mark on: a sugar's substituent end in a small picture, an attachment point)
    const unmarked = (i) => (ringOnly && nbrs[i].length < 2) || stub.has(i);
    const layouts = t.atoms.map(([x, y, el, charge, text, more], i) => {
        if (unmarked(i))
            return null;
        const z = elementNumber(el) ?? 6;
        // (its own mass number and radical, as placing the template gives the atom: a ¹³C, a CH radical; an aromatic atom's
        // valence, asked of the drawing, holds its radical already)
        const iso = typeof more?.iso === 'number' && more.iso > 0 ? more.iso : 0;
        const spec = labelSpec(z, text ?? null, charge ?? 0, iso, order[i] + (counted.has(i) ? 0 : radOf(i)), nbrs[i].length + toMiddle[i].length);
        if (!spec)
            return null;
        const dirs = [...nbrs[i].map((j) => ({ x: t.atoms[j][0], y: t.atoms[j][1] })), ...toMiddle[i]].map((o) => {
            const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1;
            return { x: dx / d, y: dy / d };
        });
        return layoutLabel(spec, dirs, FONT, (s, sz) => arialWidth(s, sz));
    });
    // An atom's enhanced stereo (abs, &1, or1), as the drawing shows it beside the atom: on the side away from its
    // bonds, a little smaller than a label (bond-length units, relative to the atom), so a saved template that
    // keeps one shows it
    const ES_SIZE = FONT * 0.8;
    const esMarks = t.atoms.map(([x, y, , , , more], i) => {
        // (only one Chemweave reads, as placing the template gives the atom: not an "&0" or "&x" from a settings file edited by hand)
        const es = templateEnhStereo(more);
        if (!es || unmarked(i))
            return null;
        // (the middle of the widest gap between its bonds, so it is never put on a bond, even where the bonds' directions
        // cancel, three at 120° or four in a cross; on equal gaps, within rounding, the one nearest above the atom)
        const angs = nbrs[i].map((j) => Math.atan2(t.atoms[j][1] - y, t.atoms[j][0] - x)).sort((a, b) => a - b);
        let dir = -Math.PI / 2, gap = -Infinity;
        angs.forEach((a, n) => {
            const g = n + 1 < angs.length ? angs[n + 1] - a : angs[0] + 2 * Math.PI - a;
            const c = a + g / 2;
            if (g - 1e-3 * Math.sin(c) > gap - 1e-3 * Math.sin(dir) + 1e-9) {
                gap = g;
                dir = c;
            }
        });
        const ux = Math.cos(dir), uy = Math.sin(dir);
        const text = enhancedText(es), w = arialWidth(text, ES_SIZE);
        // (the text's middle, so far out that its box clears the atom by half a label height)
        // (and clear of the atom's own label, when it has one)
        const own = Math.max(0, ...(layouts[i]?.boxes ?? []).map((b) => Math.max(-b.x1, b.x2, -b.y1, b.y2)));
        const reach = own + 0.5 * ES_SIZE + Math.abs(ux) * w / 2 + Math.abs(uy) * ES_SIZE / 2;
        return { text, w, cx: ux * reach, cy: uy * reach };
    });
    // Fit bonds, labels and drawn lines together, keeping their proportions.
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const [, ax, ay, bx, by] of t.shapes ?? []) {
        x1 = Math.min(x1, ax, bx);
        x2 = Math.max(x2, ax, bx);
        y1 = Math.min(y1, ay, by);
        y2 = Math.max(y2, ay, by);
    }
    t.atoms.forEach(([x, y], i) => {
        x1 = Math.min(x1, x);
        x2 = Math.max(x2, x);
        y1 = Math.min(y1, y);
        y2 = Math.max(y2, y);
        for (const b of layouts[i]?.boxes ?? []) {
            x1 = Math.min(x1, x + b.x1);
            x2 = Math.max(x2, x + b.x2);
            y1 = Math.min(y1, y + b.y1);
            y2 = Math.max(y2, y + b.y2);
        }
        const e = esMarks[i];
        if (e) {
            x1 = Math.min(x1, x + e.cx - e.w / 2);
            x2 = Math.max(x2, x + e.cx + e.w / 2);
            y1 = Math.min(y1, y + e.cy - ES_SIZE / 2);
            y2 = Math.max(y2, y + e.cy + ES_SIZE / 2);
        }
    });
    const pad = small ? 2 : 3;
    const h = showCode ? size - CODE_H : size;
    const kOf = (b) => Math.min((size - 2 * pad) / Math.max(1, b[2] - b[0]), (h - 2 * pad) / Math.max(1, b[3] - b[1]), t.z && !small ? size / 3.4 : small ? 13 : maxBond);
    // (with an H-Dash's two bars, drawn in pixels below or above its atom, inside too: they reach further, in bond
    // lengths, the smaller the picture is drawn, so the fit is worked out again with them, twice to settle)
    const lwPer = ACS_1996.lineWidth / ACS_1996.bondLength;
    const dashed = t.atoms.map(([, , , , , more], i) => placedHDot(more, false) === 'dash' && !layouts[i] && !unmarked(i));
    const downOf = (i) => nbrs[i].some((j) => { const dy = t.atoms[j][1] - t.atoms[i][1]; return dy > 0 && Math.abs(t.atoms[j][0] - t.atoms[i][0]) < 0.02 * dy; });
    const withDashes = (k) => {
        const b = [x1, y1, x2, y2];
        const u = Math.max(0.5, lwPer * k) / k, w = Math.max(2, 2.5 * lwPer * k) / k;
        t.atoms.forEach(([x, y], i) => {
            if (!dashed[i])
                return;
            const far = downOf(i) ? y - 6.5 * u : y + 6.5 * u;
            b[0] = Math.min(b[0], x - u / 2 - w / 2);
            b[2] = Math.max(b[2], x - u / 2 + w / 2);
            b[1] = Math.min(b[1], far);
            b[3] = Math.max(b[3], far);
        });
        return b;
    };
    let bounds = [x1, y1, x2, y2];
    if (dashed.some(Boolean))
        for (let pass = 0; pass < 2; pass++)
            bounds = withDashes(kOf(bounds));
    const k = kOf(bounds);
    const ox = size / 2 - ((bounds[0] + bounds[2]) / 2) * k, oy = h / 2 - ((bounds[1] + bounds[3]) / 2) * k;
    const P = (i) => ({ x: t.atoms[i][0] * k + ox, y: t.atoms[i][1] * k + oy });
    // Bonds stop short of labels, with the drawing's clearance.
    const clear = t.atoms.map((_, i) => {
        const lay = layouts[i], p = P(i);
        return lay ? ownInk(lay, MARGIN).map((r) => placeInk(r, p, k)) : [];
    });
    // (past the charge too where it would touch the sign, as the drawing's bonds are)
    const signs = t.atoms.map((_, i) => {
        const lay = layouts[i], run = lay?.charge !== undefined ? lay.runs[lay.charge] : undefined, p = P(i);
        if (!run)
            return null;
        const boxes = chargeInk(run.text, run.dx, run.dy, run.size, (s, sz) => arialWidth(s, sz));
        const grow = (m) => boxes.map((b) => ({ x1: p.x + (b.x1 - m) * k, y1: p.y + (b.y1 - m) * k, x2: p.x + (b.x2 + m) * k, y2: p.y + (b.y2 + m) * k }));
        return { hit: grow(0.05 * FONT), cut: grow(0.75 * MARGIN) };
    });
    const cutOf = (i, p, to) => {
        const s = signs[i], t = inkCut(p, to, clear[i], MARGIN * k);
        return s?.hit.some((r) => passParam(p, to, r) > 0) ? Math.max(t, ...s.cut.map((r) => passParam(p, to, r))) : t;
    };
    const ends = (a, b) => {
        const p = P(a), q = P(b);
        let t1 = cutOf(a, p, q), t2 = cutOf(b, q, p);
        if (t1 + t2 >= 0.95) {
            t1 = Math.min(t1, 0.45);
            t2 = Math.min(t2, 0.45);
        }
        return [{ x: p.x + (q.x - p.x) * t1, y: p.y + (q.y - p.y) * t1 }, { x: q.x + (p.x - q.x) * t2, y: q.y + (p.y - q.y) * t2 }];
    };
    const parts = [];
    const line = (p, q, w = 1, dash = false) => parts.push(`<line x1="${f(p.x)}" y1="${f(p.y)}" x2="${f(q.x)}" y2="${f(q.y)}" stroke-width="${w}"${dash ? ' stroke-dasharray="2 1.6"' : ''}/>`);
    const off = Math.max(1.8, (ACS_1996.bondSpacing / 100) * k);
    // π chains on a metal (an allyl, an η⁴-butadiene): plain bonds and one arc along them
    const arcs = [];
    const onArc = new Set();
    const arcEnd = new Map();
    const key = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);
    for (const [, members] of t.hapto ?? []) {
        const set = new Set(members);
        const chain = chainOrder(members, (i) => nbrs[i].filter((j) => set.has(j)));
        if (!chain)
            continue;
        const pieces = chainArc(chain.map(P), off);
        if (!pieces)
            continue;
        chain.slice(1).forEach((b, i) => onArc.add(key(chain[i], b)));
        // the hapto bond stops at the arc, where its middle is
        const flat = pieces.flat();
        const mid = flat[Math.floor(flat.length / 2)];
        arcEnd.set(members.join(' '), flat.length % 2 ? { x: (mid.from.x + 2 * mid.ctrl.x + mid.to.x) / 4, y: (mid.from.y + 2 * mid.ctrl.y + mid.to.y) / 4 } : mid.from);
        for (const q of flat)
            arcs.push(`<path d="M${f(q.from.x)} ${f(q.from.y)}Q${f(q.ctrl.x)} ${f(q.ctrl.y)} ${f(q.to.x)} ${f(q.to.y)}" stroke-width="1"/>`);
    }
    parts.push(...arcs);
    /** The smallest ring (up to 8 atoms) through a bond, for which side its second line goes. */
    const ringThrough = (a, b) => {
        const prev = new Map([[b, -1]]);
        let front = [b];
        for (let depth = 1; depth < 8 && front.length; depth++) {
            const next = [];
            for (const i of front)
                for (const o of nbrs[i]) {
                    if ((i === b && o === a) || prev.has(o) || metal[o])
                        continue;
                    prev.set(o, i);
                    if (o === a) {
                        const path = [a];
                        let c = i;
                        while (c !== -1) {
                            path.push(c);
                            c = prev.get(c);
                        }
                        return path;
                    }
                    next.push(o);
                }
            front = next;
        }
        return null;
    };
    const wedge = Math.max(1.6, 0.12 * k);
    // a highlighted bond's lines go in a group of their own color (its fill is for the solid wedge: a
    // shape left open says fill="none" itself)
    const hl = t.highlight;
    const hlBonds = new Set(hl?.bonds ?? []);
    t.bonds.forEach((bd, bi) => {
        const start = parts.length;
        drawBond(bd);
        if (hl && hlBonds.has(bi))
            parts.splice(start, parts.length - start, `<g stroke="${esc(hl.color)}" fill="${esc(hl.color)}">${parts.slice(start).join('').replace(/ fill="currentColor"/g, '')}</g>`);
    });
    function drawBond([a, b, o, disp]) {
        const [p, q] = ends(a, b);
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
        const nx = -dy / d, ny = dx / d;
        if (disp === 'wedge' || disp === 'hashWedge') {
            if (disp === 'wedge')
                parts.push(`<polygon points="${f(p.x)},${f(p.y)} ${f(q.x + nx * wedge)},${f(q.y + ny * wedge)} ${f(q.x - nx * wedge)},${f(q.y - ny * wedge)}" fill="currentColor" stroke="none"/>`);
            else
                for (let s = 1; s <= 4; s++) {
                    const u = s / 4, c = { x: p.x + dx * u, y: p.y + dy * u };
                    line({ x: c.x + nx * wedge * u, y: c.y + ny * wedge * u }, { x: c.x - nx * wedge * u, y: c.y - ny * wedge * u }, 0.8);
                }
            return;
        }
        if (disp === 'hollowWedge') {
            parts.push(`<polygon points="${f(p.x)},${f(p.y)} ${f(q.x + nx * wedge)},${f(q.y + ny * wedge)} ${f(q.x - nx * wedge)},${f(q.y - ny * wedge)}" fill="none" stroke-width="1"/>`);
            return;
        }
        if (disp === 'wavy' || disp === 'wavyWedge') {
            // a wavy bond: even waves, or waves that widen towards the far end (a wavy wedge)
            const waves = Math.max(3, Math.round(d / 3.2)), steps = waves * 4;
            let path = '';
            for (let s = 0; s <= steps; s++) {
                const u = s / steps, w = (disp === 'wavyWedge' ? wedge * u : wedge * 0.5) * Math.sin(u * waves * 2 * Math.PI);
                path += `${s ? 'L' : 'M'}${f(p.x + dx * u + nx * w)} ${f(p.y + dy * u + ny * w)}`;
            }
            parts.push(`<path d="${path}" fill="none" stroke-width="1"/>`);
            return;
        }
        if (disp === 'bold') {
            line(p, q, Math.max(2.4, 0.14 * k));
            return;
        }
        if (disp === 'dash' || disp === 'hash' || disp === 'ionic') {
            line(p, q, 1, true);
            return;
        }
        if (disp === 'hydrogen') {
            // round dots spread evenly end to end, as the drawing shows a hydrogen bond
            const len = Math.hypot(dx, dy), n = Math.max(2, Math.floor(len / 3) + 1);
            for (let i = 0; i < n; i++)
                parts.push(`<circle cx="${f(p.x + (dx * i) / (n - 1))}" cy="${f(p.y + (dy * i) / (n - 1))}" r="0.7" fill="currentColor" stroke="none"/>`);
            return;
        }
        if (disp === 'dative') {
            // a coordinate bond: an arrow from the donor (the first atom) to the acceptor (its head no
            // longer than the bond, which may have no length at all)
            const head = Math.min(Math.hypot(dx, dy), Math.max(2.4, 0.22 * k)), back = { x: q.x - (dx / d) * head, y: q.y - (dy / d) * head };
            line(p, back);
            parts.push(`<polygon points="${f(q.x)},${f(q.y)} ${f(back.x + nx * head * 0.45)},${f(back.y + ny * head * 0.45)} ${f(back.x - nx * head * 0.45)},${f(back.y - ny * head * 0.45)}" fill="currentColor" stroke="none"/>`);
            return;
        }
        if (o === 4) {
            // a metal–metal quadruple bond: four lines
            for (const u of [-1.5, -0.5, 0.5, 1.5])
                line({ x: p.x + nx * off * u, y: p.y + ny * off * u }, { x: q.x + nx * off * u, y: q.y + ny * off * u });
            return;
        }
        if (onArc.has(key(a, b))) {
            line(p, q);
            return;
        }
        if (o === 2 && !nbrs[a].some((i) => i !== b) !== !nbrs[b].some((i) => i !== a)) {
            // C=O and the like: two lines either side of the bond line, as in a drawing
            line({ x: p.x + (nx * off) / 2, y: p.y + (ny * off) / 2 }, { x: q.x + (nx * off) / 2, y: q.y + (ny * off) / 2 });
            line({ x: p.x - (nx * off) / 2, y: p.y - (ny * off) / 2 }, { x: q.x - (nx * off) / 2, y: q.y - (ny * off) / 2 });
            return;
        }
        line(p, q);
        if (o < 2)
            return;
        // the second line goes inside its ring, else on the side where the neighbours are
        const others = [...nbrs[a], ...nbrs[b]].filter((i) => i !== a && i !== b);
        const ring = ringThrough(a, b);
        let side = 0;
        for (const i of ring ?? others) {
            const r = P(i);
            side += (r.x - p.x) * nx + (r.y - p.y) * ny;
        }
        const sgn = side >= 0 ? 1 : -1;
        if (o === 3 || !others.length) {
            line({ x: p.x + nx * off, y: p.y + ny * off }, { x: q.x + nx * off, y: q.y + ny * off });
            if (o === 3)
                line({ x: p.x - nx * off, y: p.y - ny * off }, { x: q.x - nx * off, y: q.y - ny * off });
        }
        else {
            // inner line shortened at ring atoms (not at a labelled end, which is already cut back)
            const sa = clear[a].length ? 0 : 0.16, sb = clear[b].length ? 0 : 0.16;
            line({ x: p.x + dx * sa + nx * off * sgn, y: p.y + dy * sa + ny * off * sgn }, { x: q.x - dx * sb + nx * off * sgn, y: q.y - dy * sb + ny * off * sgn });
        }
    }
    // attachment points: a wavy line across the bond, where the group joins the molecule
    for (const i of stub) {
        const j = nbrs[i][0];
        if (j === undefined)
            continue;
        const p = P(i), q = P(j), d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const ux = (q.x - p.x) / d, uy = (q.y - p.y) / d, half = 0.42 * k, amp = 0.09 * k;
        let path = '';
        for (let s = 0; s <= 16; s++) {
            const u = -half + (2 * half * s) / 16, w = amp * Math.sin((s / 16) * 4 * Math.PI);
            path += `${s ? 'L' : 'M'}${f(p.x - uy * u + ux * w)} ${f(p.y + ux * u + uy * w)}`;
        }
        parts.push(`<path d="${path}" fill="none" stroke-width="1"/>`);
    }
    // hapto bonds: from the metal (clear of its label) to the middle of the ring or π-bond
    for (const [m, members, disp] of t.hapto ?? []) {
        const c = arcEnd.get(members.join(' ')) ?? members.reduce((acc, i) => ({ x: acc.x + P(i).x / members.length, y: acc.y + P(i).y / members.length }), { x: 0, y: 0 });
        const p = P(m);
        let u = 0;
        u = Math.max(u, cutOf(m, p, c));
        line({ x: p.x + (c.x - p.x) * u, y: p.y + (c.y - p.y) * u }, c, 1, disp === 'dash');
    }
    // variable attachments: from the group (clear of its label) to the middle of its ring
    for (const [from, , ring, disp, , bo] of t.variable ?? []) {
        const m = middle(ring), c = { x: m.x * k + ox, y: m.y * k + oy }, p = P(from);
        let u = 0;
        u = Math.max(u, cutOf(from, p, c));
        const s = { x: p.x + (c.x - p.x) * u, y: p.y + (c.y - p.y) * u }, dash = disp === 'dash' || disp === 'hash';
        // (a double or triple one, an =O on any ring atom, as lines side by side; an aromatic one as
        // two, a quadruple one as four: #321 on #1145)
        const n = bo === 1.5 || bo === 2 ? 2 : bo === 3 ? 3 : bo === 4 ? 4 : 1, d = { x: c.x - s.x, y: c.y - s.y }, l = Math.hypot(d.x, d.y) || 1, nx = -d.y / l, ny = d.x / l;
        for (let j = 0; j < n; j++) {
            const o = (j - (n - 1) / 2) * off;
            line({ x: s.x + nx * o, y: s.y + ny * o }, { x: c.x + nx * o, y: c.y + ny * o }, 1, dash || (bo === 1.5 && j === 1));
        }
    }
    // a Newman projection's circle and back bonds
    for (const [kind, ax, ay, bx, by] of t.shapes ?? []) {
        const p = { x: ax * k + ox, y: ay * k + oy }, q = { x: bx * k + ox, y: by * k + oy };
        if (kind === 'oval')
            parts.push(`<circle cx="${f((p.x + q.x) / 2)}" cy="${f((p.y + q.y) / 2)}" r="${f(Math.abs(q.x - p.x) / 2)}" stroke-width="1"/>`);
        else
            line(p, q);
    }
    // aromatic rings drawn with a circle (an ellipse when the ring is seen at an angle)
    for (const ring of t.circle ?? []) {
        const c = circleIn(ring.map(P));
        if (c.ellipse) {
            const ax = ellipseAxes(c.ellipse);
            const rx = Math.hypot(ax.major.x, ax.major.y), ry = Math.hypot(ax.minor.x, ax.minor.y);
            parts.push(`<ellipse cx="${f(c.center.x)}" cy="${f(c.center.y)}" rx="${f(rx)}" ry="${f(ry)}" transform="rotate(${f((Math.atan2(ax.major.y, ax.major.x) * 180) / Math.PI)} ${f(c.center.x)} ${f(c.center.y)})" stroke-width="1"/>`);
        }
        else {
            parts.push(`<circle cx="${f(c.center.x)}" cy="${f(c.center.y)}" r="${f(c.radius)}" stroke-width="1"/>`);
        }
    }
    // a ring-fusion H's H-Dot or H-Dash, as the drawing draws it on its carbon (Renderer.drawHDot): a filled dot on the
    // atom, or two short bars under it (over it when a bond runs straight down), so cis- and trans-decalin tell apart
    const lw = (ACS_1996.lineWidth / ACS_1996.bondLength) * k;
    t.atoms.forEach(([, , , , , more], i) => {
        const hd = placedHDot(more, false);
        if (!hd || layouts[i] || unmarked(i))
            return;
        const p = P(i);
        if (hd === 'dot') {
            parts.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(Math.max(1, 2.5 * lw))}" fill="currentColor" stroke="none"/>`);
            return;
        }
        const down = downOf(i);
        const u = Math.max(0.5, lw), w = Math.max(2, 2.5 * lw);
        for (const s of [3.5, 6])
            parts.push(`<rect x="${f(p.x - u / 2 - w / 2)}" y="${f(p.y + (down ? -s : s) * u - u / 2)}" width="${f(w)}" height="${f(u)}" fill="currentColor" stroke="none"/>`);
    });
    esMarks.forEach((e, i) => {
        if (!e)
            return;
        const p = P(i);
        parts.push(`<text x="${f(p.x + e.cx * k)}" y="${f(p.y + e.cy * k)}" dominant-baseline="central" text-anchor="middle" font-size="${f(ES_SIZE * k)}" fill="currentColor" stroke="none">${esc(e.text)}</text>`);
    });
    layouts.forEach((lay, i) => {
        if (!lay)
            return;
        const p = P(i);
        const lit = hl?.atoms.includes(i);
        for (const r of lay.runs) {
            parts.push(`<text x="${f(p.x + r.dx * k)}" y="${f(p.y + r.dy * k)}" font-size="${f(r.size * k)}"${r.italic ? ' font-style="italic"' : ''} fill="${lit ? esc(hl.color) : 'currentColor'}" stroke="none">${esc(r.text)}</text>`);
        }
    });
    if (showCode)
        parts.push(`<text x="${size / 2}" y="${size - 2}" font-size="10" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">${esc(codeOf(t))}</text>`);
    // a large ring shows its size in the middle, so 13 and 14 tell apart at a glance
    const ringSize = t.group === 'cycloalkanes' ? /\((\d+)\)/.exec(t.name)?.[1] : undefined;
    if (ringSize && n > 0) {
        let cx = 0, cy = 0;
        for (let i = 0; i < n; i++) {
            const p = P(i);
            cx += p.x;
            cy += p.y;
        }
        parts.push(`<text x="${f(cx / n)}" y="${f(cy / n)}" dominant-baseline="central" font-size="${f(Math.max(8, size * 0.2))}" font-weight="600" text-anchor="middle" fill="currentColor" stroke="var(--panel, #fff)" stroke-width="3" paint-order="stroke" font-family="system-ui, sans-serif">${ringSize}</text>`);
    }
    return svg(size, parts.join(''));
}
