// Small 2D vector helpers. Coordinates are in points (1/72 inch), y pointing down,
// the same convention as ChemDraw's CDXML files.
export const v = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a) => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
export const perp = (a) => ({ x: -a.y, y: a.x });
export const angleOf = (a) => Math.atan2(a.y, a.x);
export const fromAngle = (ang, l = 1) => ({ x: Math.cos(ang) * l, y: Math.sin(ang) * l });
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const DEG = Math.PI / 180;
/** Angle normalised to [0, 2π). */
export function normAngle(a) {
    const t = a % (2 * Math.PI);
    return t < 0 ? t + 2 * Math.PI : t;
}
/** Snap an angle to the nearest multiple of `step` radians. */
export function snapAngle(a, step = 15 * DEG) {
    return Math.round(a / step) * step;
}
/** A move kept straight across or straight up and down, whichever it is closer to. */
export function lockAxis(v) {
    return Math.abs(v.x) >= Math.abs(v.y) ? { x: v.x, y: 0 } : { x: 0, y: v.y };
}
/** A point turned `deg` degrees clockwise (on the page, y down) about `c`. */
export function turnAbout(p, c, deg) {
    if (!deg)
        return p;
    const a = deg * DEG, cos = Math.cos(a), sin = Math.sin(a);
    const x = p.x - c.x, y = p.y - c.y;
    return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
}
/** The corners of a box turned `deg` degrees clockwise about `c` (top left, top right, bottom right, bottom left). */
export function turnedCorners(r, c, deg) {
    return [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }].map((p) => turnAbout(p, c, deg));
}
/** An angle in degrees brought into (-180, 180]; 0 stays 0. */
export function normDegrees(d) {
    const r = ((d % 360) + 360) % 360;
    return r > 180 ? r - 360 : r;
}
/** Distance from point p to segment ab. */
export function distToSegment(p, a, b) {
    const ab = sub(b, a);
    const l2 = dot(ab, ab);
    if (l2 === 0)
        return dist(p, a);
    const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
    return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}
/**
 * A bond shorter than this part of the bond length a drawing is drawn at has its atoms (all but)
 * on top of each other: it says nothing of the size the drawing is drawn at.
 */
export const TINY_BOND = 1e-3;
/**
 * The usual length among these bond lengths (the median), leaving out those of `floor` or less
 * (bonds whose atoms are drawn on top of each other); null when none is left.
 */
export function typicalLength(ls, floor) {
    const kept = ls.filter((l) => l > floor).sort((a, b) => a - b);
    return kept.length ? kept[kept.length >> 1] : null;
}
export function rectContains(r, p) {
    return p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2;
}
export function rectsOverlap(a, b) {
    return a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
}
/**
 * Parameter t in [0,1] at which the segment a→b leaves rectangle r, when a is inside r.
 * Used to stop a bond at the edge of an atom label. Returns 0 if a is outside r.
 */
export function exitParam(a, b, r) {
    if (!rectContains(r, a))
        return 0;
    const d = sub(b, a);
    let t = 1;
    if (d.x > 0)
        t = Math.min(t, (r.x2 - a.x) / d.x);
    else if (d.x < 0)
        t = Math.min(t, (r.x1 - a.x) / d.x);
    if (d.y > 0)
        t = Math.min(t, (r.y2 - a.y) / d.y);
    else if (d.y < 0)
        t = Math.min(t, (r.y1 - a.y) / d.y);
    return Math.max(0, t);
}
/**
 * Parameter t in [0,1] at which the segment a→b has passed right through rectangle r, whether
 * or not a is inside it (a charge sitting beside a label, over the bond). 0 when it misses r.
 */
export function passParam(a, b, r) {
    const d = sub(b, a);
    let t0 = 0, t1 = 1;
    const edge = (p, q) => {
        // p·t ≤ q must hold for points inside
        if (Math.abs(p) < 1e-12)
            return q >= 0;
        const t = q / p;
        if (p < 0)
            t0 = Math.max(t0, t);
        else
            t1 = Math.min(t1, t);
        return t0 <= t1;
    };
    if (!edge(-d.x, a.x - r.x1) || !edge(d.x, r.x2 - a.x) || !edge(-d.y, a.y - r.y1) || !edge(d.y, r.y2 - a.y))
        return 0;
    return t1;
}
/** Centre and radius of the circular arc from `tail` to `head` that turns through `sweep` radians. */
/**
 * An arc's angle, in degrees, as one between two points can be: less than a whole turn either way.
 * A file's or a pasted drawing's angle of more than a turn is what is left past its whole turns (a
 * turn or a hair more, nothing left: just under a turn); one that is no number is none (straight).
 */
export function boundArcDegrees(deg) {
    if (!Number.isFinite(deg))
        return 0;
    const a = Math.abs(deg);
    if (a <= 359.9)
        return deg;
    const left = a % 360;
    return Math.sign(deg) * (left < 1 ? 359.9 : Math.min(left, 359.9));
}
/** boundArcDegrees for a sweep in radians (an arrow's `sweep`). */
export function boundSweep(sweep) {
    // (one in bounds comes back as it was, not through degrees and back, which could change its last digit)
    if (Number.isFinite(sweep) && Math.abs(sweep) <= (359.9 * Math.PI) / 180)
        return sweep;
    return (boundArcDegrees((sweep * 180) / Math.PI) * Math.PI) / 180;
}
export function arcCenter(tail, head, sweep) {
    const chord = sub(head, tail);
    const c = len(chord);
    const radius = c / (2 * Math.sin(Math.abs(sweep) / 2));
    const mid = mul(add(tail, head), 0.5);
    const h = Math.sqrt(Math.max(0, radius * radius - (c / 2) * (c / 2)));
    const n = norm(perp(chord));
    const center = add(mid, mul(n, (sweep > 0 ? 1 : -1) * (Math.abs(sweep) > Math.PI ? -h : h)));
    return { center, radius };
}
