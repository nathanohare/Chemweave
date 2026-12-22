// Join (Ctrl+J): two selected atoms, or two selected bonds, are put on top of each other and
// become one. The smaller structure moves onto the larger, as in ChemDraw.
import { add, sub, mul, dot, perp, angleOf, len } from '../geom';
import { CHARGE_SIGNS, RADICAL_IONS, makePin, pinPoint, shapeAxis } from './pins';
/**
 * Make `drop` part of `keep`: its bonds move over to `keep` (a bond that would double up an
 * existing one, or join `keep` to itself, is dropped) and `drop` is removed. Call inside an edit.
 */
export function mergeAtom(doc, keep, drop) {
    if (keep === drop)
        return;
    for (const bid of [...(doc.adj.get(drop) ?? [])]) {
        const b = doc.bonds.get(bid);
        const other = b.a1 === drop ? b.a2 : b.a1;
        doc.removeBond(bid);
        if (other === keep || doc.bondBetween(keep, other))
            continue;
        // keep the bond's direction, so a wedge still starts where it did
        const { id: _id, a1: _a1, a2: _a2, ...rest } = structuredClone(b);
        if (b.a1 === drop)
            doc.addBond(keep, other, b.order, b.display, rest);
        else
            doc.addBond(other, keep, b.order, b.display, rest);
    }
    // a multicentre point (a hapto ligand's, a delocalized bond's) that held `drop` holds `keep` in
    // its place, rather than losing it (and going, once fewer than two are left); not where `keep`
    // is bonded to that point (a ring's carbon joined onto the metal on the ring's middle), which
    // would hold its own atom, and only loses `drop`
    const swap = (ids) => [...new Set(ids.map((m) => (m === drop ? keep : m)))];
    for (const c of [...(doc.centresOf.get(drop) ?? [])]) {
        const ca = doc.atoms.get(c);
        if (!ca?.multi || c === keep || doc.bondBetween(c, keep))
            continue;
        const multi = swap(ca.multi);
        if (multi.length < 2)
            continue;
        doc.updateAtom(c, { multi, ...(ca.ringOf ? { ringOf: swap(ca.ringOf) } : {}) });
    }
    // a charge or radical `drop`'s own signs or dots show (a ⊕, a •+, a radical's dot), stuck to it
    // and going over to `keep` below, goes with them, so the file says what the drawing shows
    // (coordinators #1133, from #1094). (A charge `drop`'s label shows goes with the label, as before.)
    const d = doc.atoms.get(drop), k = doc.atoms.get(keep);
    // (its own: pinned with `drop` first, even when `keep`, its neighbour, frames it: #321 on #1145)
    const stuck = (id, kinds) => [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && kinds.includes(s.symbol ?? '') && s.pin?.on === 'atom' && s.pin.ref[0] === id);
    // how far a shape stuck to `drop` is to move to sit by `keep` as it sat by `drop`: to where its pin
    // holds it now (`drop`'s structure moved onto `keep` by the join, the shape not yet), and on by
    // what still parts `drop` from `keep` (none then; all of it when they are in one structure)
    const lag = (s) => {
        // (one stuck to `keep` already sits by it: #321 on #1145)
        if (s.pin?.ref[0] === keep)
            return { x: 0, y: 0 };
        const at = s.pin && pinPoint(doc, s.pin), dd = doc.atoms.get(drop), kk = doc.atoms.get(keep);
        if (!at || !dd || !kk)
            return { x: 0, y: 0 };
        return { x: at.x - (s.x1 + s.x2) / 2 + kk.x - dd.x, y: at.y - (s.y1 + s.y2) / 2 + kk.y - dd.y };
    };
    // (a •+ or •− gives way to a plain radical dot where it shows, stuck to `keep`, as the charge command does)
    // (one radical shows one dot: a second •+ or •−, or one where `keep` shows its dot already,
    // just goes, #321 on #1145; the dot keeps the sign's color, group and hiding)
    const hasDot = () => stuck(keep, ['Electron', ...RADICAL_IONS]).length > 0;
    const toDot = (sg) => {
        const off = lag(sg), at = { x: (sg.x1 + sg.x2) / 2 + off.x, y: (sg.y1 + sg.y2) / 2 + off.y };
        doc.removeShape(sg.id);
        if (hasDot())
            return;
        const p = sg.pin ? makePin(doc, 'atom', [keep], at) ?? undefined : undefined;
        doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: at.x, y1: at.y, x2: at.x, y2: at.y, ...(sg.color ? { color: sg.color } : {}), ...(sg.grp !== undefined ? { grp: sg.grp } : {}), ...(sg.grpName ? { grpName: sg.grpName } : {}), ...(sg.hidden ? { hidden: true } : {}), ...(p ? { pin: p } : {}) });
    };
    if (d && k) {
        // (a + or − moved off a label shows the charge as a circled one does: #321 on #1145)
        const signs = d.charge && d.hideCharge ? stuck(drop, [...CHARGE_SIGNS, ...RADICAL_IONS]) : [];
        const dots = d.radical && !k.radical ? stuck(drop, ['Electron', ...RADICAL_IONS]) : [];
        const patch = {};
        if (signs.length) {
            const charge = k.charge + d.charge;
            patch.charge = charge;
            if (!k.charge || k.hideCharge) {
                // shown by the signs when `keep`'s charge was too (or it had none), as the charge command
                // leaves them: one sign for a charge of one (a •+ or •− taking it where there is one), none
                // for no charge or a larger one (the label shows that), so no stale or doubled sign is left
                // (#321 on #1145)
                const all = [...(k.charge ? stuck(keep, [...CHARGE_SIGNS, ...RADICAL_IONS]) : []), ...signs];
                const plain = all.filter((sg) => CHARGE_SIGNS.includes(sg.symbol ?? ''));
                const ions = all.filter((sg) => RADICAL_IONS.includes(sg.symbol ?? ''));
                const pos = charge > 0;
                if (Math.abs(charge) === 1 && ions.length) {
                    // (one sign, `keep`'s own first: #321 on #1145)
                    const [ion, ...more] = ions;
                    if (ion.symbol !== (pos ? 'RadicalCation' : 'RadicalAnion'))
                        doc.updateShape(ion.id, { symbol: pos ? 'RadicalCation' : 'RadicalAnion' });
                    for (const sg of more)
                        doc.removeShape(sg.id);
                    for (const sg of plain)
                        doc.removeShape(sg.id);
                    patch.hideCharge = true;
                }
                else if (Math.abs(charge) === 1) {
                    const [one, ...rest] = plain;
                    const kind = one.symbol === 'Plus' || one.symbol === 'Minus' ? (pos ? 'Plus' : 'Minus') : pos ? 'CirclePlus' : 'CircleMinus';
                    if (one.symbol !== kind)
                        doc.updateShape(one.id, { symbol: kind });
                    for (const sg of rest)
                        doc.removeShape(sg.id);
                    patch.hideCharge = true;
                }
                else {
                    for (const sg of plain)
                        doc.removeShape(sg.id);
                    for (const sg of ions)
                        toDot(sg);
                    patch.hideCharge = undefined;
                }
            }
            else {
                // (otherwise `keep`'s label shows its charge: it shows the sum, and the signs that came
                // with `drop` go, a •+ or •− leaving its radical's dot)
                for (const sg of signs)
                    if (RADICAL_IONS.includes(sg.symbol ?? ''))
                        toDot(sg);
                    else
                        doc.removeShape(sg.id);
            }
        }
        if (dots.length)
            patch.radical = d.radical;
        // (one radical shows one mark: where `keep` and `drop` both show one, the •+ or •− that shows
        // the charge stays, else `keep`'s own, and the rest go, #321 on #1145; a triplet's two dots stay)
        if ((d.radical || k.radical) && (patch.radical ?? k.radical) !== 'triplet') {
            const marks = [...stuck(keep, ['Electron', ...RADICAL_IONS]), ...stuck(drop, ['Electron', ...RADICAL_IONS])];
            const one = marks.find((sg) => RADICAL_IONS.includes(sg.symbol ?? '')) ?? marks[0];
            for (const sg of marks)
                if (sg !== one)
                    doc.removeShape(sg.id);
        }
        if (Object.keys(patch).length)
            doc.updateAtom(keep, patch);
    }
    // what is stuck to `drop` (a lone pair, an electron-pushing arrow's end) is stuck to `keep`
    // (unless it then names `keep` twice, as on the bond between them: then it is put back afresh, or let go, as before)
    const pin = (p) => {
        if (!p || !p.ref.includes(drop) || p.ref.includes(keep))
            return p;
        return { ...p, ref: p.ref.map((m) => (m === drop ? keep : m)) };
    };
    for (const s of [...doc.shapes.values()]) {
        if (!s.pin)
            continue;
        // what sits on `drop` but is framed by `keep` (a sign on a C=O's O, joined onto its C's
        // neighbour) is stuck afresh to `keep`, where it is, rather than let go (#321 on #1145)
        if (s.pin.on === 'atom' && s.pin.ref[0] === drop && s.pin.ref.includes(keep)) {
            // (where its pin holds it now, beside `keep`, not where it was beside `drop`)
            const off = lag(s), at = { x: (s.x1 + s.x2) / 2 + off.x, y: (s.y1 + s.y2) / 2 + off.y };
            const fresh = makePin(doc, 'atom', [keep], at, shapeAxis(s));
            if (fresh)
                doc.updateShape(s.id, { x1: s.x1 + off.x, y1: s.y1 + off.y, x2: s.x2 + off.x, y2: s.y2 + off.y, pin: fresh });
            continue;
        }
        if (pin(s.pin) !== s.pin)
            doc.updateShape(s.id, { pin: pin(s.pin) });
    }
    for (const r of [...doc.arrows.values()]) {
        if (!r.pin || (pin(r.pin.tail) === r.pin.tail && pin(r.pin.head) === r.pin.head))
            continue;
        doc.updateArrow(r.id, { pin: { ...(r.pin.tail ? { tail: pin(r.pin.tail) } : {}), ...(r.pin.head ? { head: pin(r.pin.head) } : {}) } });
    }
    // the other things that name `drop` by its id name `keep` instead (a ring fill's corner, a frame's
    // atom, an attached caption's structure, an animation's hand-chosen pairs, a reaction step's 'a<id>'
    // role for a structure), so they are not left naming an atom that is gone
    const one = (m) => (m === drop ? keep : m);
    for (const s of [...doc.shapes.values()]) {
        // (a ring fill with both on its ring loses the corner that goes: it is not named twice)
        if (s.ring?.includes(drop))
            doc.updateShape(s.id, { ring: s.ring.includes(keep) ? s.ring.filter((m) => m !== drop) : s.ring.map(one) });
        if (s.frame?.atoms.includes(drop))
            doc.updateShape(s.id, { frame: { ...s.frame, atoms: swap(s.frame.atoms) } });
    }
    for (const c of [...doc.captions.values()])
        if (c.attach?.atoms.includes(drop))
            doc.updateCaption(c.id, { attach: { ...c.attach, atoms: swap(c.attach.atoms) } });
    const morph = (m) => {
        if (!m)
            return m;
        const next = {
            ...m,
            ...(m.pairs ? { pairs: m.pairs.map(([a, b]) => [one(a), one(b)]) } : {}),
            ...(m.shifts ? { shifts: m.shifts.map(([u, v, w]) => [one(u), one(v), one(w)]) } : {}),
            ...(m.slides ? { slides: m.slides.map(([[a, b], [c, d]]) => [[one(a), one(b)], [one(c), one(d)]]) } : {}),
        };
        // (a pairing the join didn't touch is left as it was)
        if (![...(m.pairs ?? []), ...(m.shifts ?? []), ...(m.slides ?? []).flat()].flat().includes(drop))
            return m;
        // (two pairs now naming one atom would make the whole pairing fail: the first is kept; so would a pair of an atom
        // with itself, a shift or slide naming one atom twice or moving a bond onto itself, or one given twice: they go)
        const once = (xs) => { const seen = new Set(); return xs.filter((x) => { const k = JSON.stringify(x); if (seen.has(k))
            return false; seen.add(k); return true; }); };
        if (next.pairs) {
            const starts = new Set(), ends = new Set();
            next.pairs = next.pairs.filter(([a, b]) => {
                if (a === b || starts.has(a) || ends.has(b))
                    return false;
                starts.add(a);
                ends.add(b);
                return true;
            });
        }
        if (next.shifts)
            next.shifts = once(next.shifts.filter(([u, v, w]) => u !== v && w !== u && w !== v));
        if (next.slides)
            next.slides = once(next.slides.filter(([[a, b], [c, d]]) => a !== b && c !== d && !(a === c && b === d) && !(a === d && b === c)));
        for (const k of ['pairs', 'shifts', 'slides'])
            if (next[k] && !next[k].length)
                delete next[k];
        if (!next.pairs && !next.shifts && !next.slides)
            return undefined;
        return JSON.stringify(next) === JSON.stringify(m) ? m : next;
    };
    for (const a of [...doc.atoms.values()])
        if (a.id !== drop && a.turnMorph && morph(a.turnMorph) !== a.turnMorph)
            doc.updateAtom(a.id, { turnMorph: morph(a.turnMorph) });
    // (the pairing kept on the atom that goes is kept on the one it joins, unless that has its own)
    const dropMorph = doc.atoms.get(drop)?.turnMorph;
    if (dropMorph && !doc.atoms.get(keep)?.turnMorph)
        doc.updateAtom(keep, { turnMorph: morph(dropMorph) });
    for (const r of [...doc.arrows.values()])
        if (r.morph && morph(r.morph) !== r.morph)
            doc.updateArrow(r.id, { morph: morph(r.morph) });
    // a step's role names a structure by any one of its atoms: `drop`'s now names `keep`'s, and a role
    // list that named both structures (now one) names it once
    const roleDrop = 'a' + drop, roleKeep = 'a' + keep;
    let joined;
    const inJoined = (id) => (joined ??= doc.fragmentOf(keep)).has(id);
    const role = (l) => {
        if (!l)
            return l;
        let named = false;
        return l.map((x) => (x === roleDrop ? roleKeep : x)).filter((x) => {
            if (!/^a\d+$/.test(x) || !inJoined(Number(x.slice(1))))
                return true;
            if (named)
                return false;
            named = true;
            return true;
        });
    };
    for (const r of [...doc.arrows.values()]) {
        const st = r.step;
        if (!st)
            continue;
        const next = { ...st, reactants: role(st.reactants), products: role(st.products), above: role(st.above), below: role(st.below), ...(st.plusses ? { plusses: role(st.plusses) } : {}), ...(st.inside ? { inside: role(st.inside) } : {}) };
        if (JSON.stringify(next) !== JSON.stringify(st))
            doc.updateArrow(r.id, { step: next });
    }
    doc.removeAtom(drop);
}
/** Move a set of atoms by a turn about `pivot` and then a shift. */
function moveRigid(doc, ids, pivot, turn, shift) {
    const c = Math.cos(turn), s = Math.sin(turn);
    for (const id of ids) {
        const a = doc.atoms.get(id);
        const to = (p) => { const d = sub(p, pivot); return { x: pivot.x + d.x * c - d.y * s + shift.x, y: pivot.y + d.x * s + d.y * c + shift.y }; };
        // (a 3-D place kept with it goes with it, its depth kept)
        const q = a.xyz && to({ x: a.xyz[0], y: a.xyz[1] });
        doc.updateAtom(id, { ...to(a), ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2]] } : {}) });
    }
}
function centroid(doc, ids) {
    let x = 0, y = 0;
    for (const id of ids) {
        const a = doc.atoms.get(id);
        x += a.x;
        y += a.y;
    }
    return { x: x / ids.size, y: y / ids.size };
}
/**
 * Join two atoms: the smaller structure slides over so the atoms meet, then they become one.
 * Two atoms of the same structure close a ring where the first one is. Returns the atom kept.
 * Call inside an edit.
 */
export function joinAtoms(doc, a, b) {
    if (a === b || !doc.atoms.has(a) || !doc.atoms.has(b))
        return null;
    const fa = doc.fragmentOf(a), fb = doc.fragmentOf(b);
    let keep = a, drop = b;
    if (!fa.has(b)) {
        if (fb.size > fa.size) {
            keep = b;
            drop = a;
        }
        const k = doc.atoms.get(keep), d = doc.atoms.get(drop);
        moveRigid(doc, keep === a ? fb : fa, d, 0, sub(k, d));
    }
    mergeAtom(doc, keep, drop);
    return keep;
}
/**
 * Join two bonds: the smaller structure turns and slides so its bond lies on the other one,
 * on the far side from the larger structure (fusing the rings), then the atoms become one.
 * Bonds of the same structure, or sharing an atom, can't be joined. Call inside an edit.
 */
export function joinBonds(doc, b1, b2) {
    const p = doc.bonds.get(b1), q = doc.bonds.get(b2);
    if (!p || !q || b1 === b2)
        return false;
    const f1 = doc.fragmentOf(p.a1), f2 = doc.fragmentOf(q.a1);
    if (f1.has(q.a1))
        return false;
    // the larger structure stays
    let [keepB, moveB, keepF, moveF] = [p, q, f1, f2];
    if (f2.size > f1.size)
        [keepB, moveB, keepF, moveF] = [q, p, f2, f1];
    const k1 = doc.atoms.get(keepB.a1), k2 = doc.atoms.get(keepB.a2);
    const m1 = doc.atoms.get(moveB.a1), m2 = doc.atoms.get(moveB.a2);
    const kMid = mul(add(k1, k2), 0.5), mMid = mul(add(m1, m2), 0.5);
    // which side of the kept bond its own structure lies on
    const kNormal = perp(sub(k2, k1));
    const keepSide = Math.sign(dot(sub(centroid(doc, keepF), kMid), kNormal)) || 1;
    const mCentre = centroid(doc, moveF);
    // try both ways round; pick the one that puts the moved structure on the other side
    let best = null;
    let bestScore = Infinity;
    for (const flip of [false, true]) {
        const [from1, from2] = flip ? [m2, m1] : [m1, m2];
        const turn = angleOf(sub(k2, k1)) - angleOf(sub(from2, from1));
        const c = Math.cos(turn), s = Math.sin(turn);
        const d = sub(mCentre, mMid);
        const moved = add(kMid, { x: d.x * c - d.y * s, y: d.x * s + d.y * c });
        const side = dot(sub(moved, kMid), kNormal) / (len(kNormal) || 1);
        const score = side * keepSide; // negative is the far side
        if (score < bestScore) {
            bestScore = score;
            best = { turn, pairs: flip ? [[keepB.a1, moveB.a2], [keepB.a2, moveB.a1]] : [[keepB.a1, moveB.a1], [keepB.a2, moveB.a2]] };
        }
    }
    const { turn, pairs } = best;
    moveRigid(doc, moveF, mMid, turn, sub(kMid, mMid));
    for (const [keep, drop] of pairs)
        mergeAtom(doc, keep, drop);
    return true;
}
