// Guides on a drawing (View > Toolboxes > Guides): crosshairs, lines across or up and down, or a
// grid, each marked like a ruler with major and minor ticks (1 inch and a quarter inch to start
// with). The atom or bond grabbed in a move snaps onto a guide and to its ticks: the major ones,
// the minor ones, both, or neither. Guides are kept with the file (CDXML keeps them in a tag
// ChemDraw passes over), and are never exported or printed.
export const GUIDE_SNAPS = ['major', 'minor', 'both'];
/** The colours offered for guides: the usual blue first. */
export const GUIDE_COLOURS = [
    { value: undefined, name: 'Blue (the usual)' },
    { value: '#00a8b5', name: 'Teal' },
    { value: '#d81b8c', name: 'Magenta' },
    { value: '#e53935', name: 'Red' },
    { value: '#2e9b46', name: 'Green' },
    { value: '#ef8a00', name: 'Orange' },
    { value: '#8a8f98', name: 'Gray' },
];
/**
 * A tick spacing typed with its unit, in points: 1" or 1 in, 2.5 cm, 30 mm, 12 pt. A bare number
 * is in the rulers' unit. Null when it isn't a length above 0.
 */
export function parseGuideLength(text, unit) {
    const m = /^\s*(\d*[.,]?\d+)\s*(in|inch|inches|"|”|″|''|cm|mm|pt|points?)?\s*$/i.exec(text);
    if (!m)
        return null;
    const v = Number(m[1].replace(',', '.'));
    if (!(v > 0))
        return null;
    const u = (m[2] ?? unit).toLowerCase();
    if (u === 'cm')
        return (v / 2.54) * 72;
    if (u === 'mm')
        return (v / 25.4) * 72;
    if (u.startsWith('p'))
        return v;
    return v * 72;
}
/** A tick spacing written with its unit, in the rulers' unit: 1", 0.25", 2.5 cm. */
export function showGuideLength(pt, unit) {
    const v = Math.round((unit === 'in' ? pt / 72 : (pt / 72) * 2.54) * 1000) / 1000;
    return unit === 'in' ? `${v}"` : `${v} cm`;
}
/** The most guides a drawing keeps (the Guides toolbox adds no more, and a file is read up to as many). */
export const MAX_GUIDES = 1000;
export const DEFAULT_GUIDES = { list: [], grid: false, major: 72, minor: 18, snap: 'both', shown: true };
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
/** Guides as a file keeps them (JSON), read back with only what makes sense; null when there are none. */
export function parseGuides(raw) {
    let v = raw;
    if (typeof v === 'string') {
        try {
            v = JSON.parse(v);
        }
        catch {
            return null;
        }
    }
    if (!v || typeof v !== 'object')
        return null;
    const o = v;
    const list = [];
    if (Array.isArray(o.list)) {
        for (const g of o.list.slice(0, MAX_GUIDES)) {
            if (!g || typeof g !== 'object')
                continue;
            const r = g;
            const kind = r.kind === 'h' || r.kind === 'v' || r.kind === 'cross' ? r.kind : null;
            const x = num(r.x, -1e6, 1e6) ?? 0, y = num(r.y, -1e6, 1e6) ?? 0;
            if (kind)
                list.push({ kind, x, y });
        }
    }
    const major = num(o.major, 1, 2000) ?? DEFAULT_GUIDES.major;
    const minor = Math.min(major, num(o.minor, 0.5, 2000) ?? Math.min(major, DEFAULT_GUIDES.minor));
    // (files from before the snapping checkbox kept "none" as a snap choice)
    const snap = GUIDE_SNAPS.includes(o.snap) ? o.snap : DEFAULT_GUIDES.snap;
    const snapOff = o.snapOff === true || o.snap === 'none';
    const g = { list, grid: o.grid === true, major, minor, snap, shown: o.shown !== false };
    if (snapOff)
        g.snapOff = true;
    if (typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color))
        g.color = o.color.toLowerCase();
    const clear = num(o.clear, 0, 0.9);
    if (clear)
        g.clear = clear;
    return g.list.length || g.grid ? g : null;
}
/** The text a file keeps (null: nothing worth keeping). */
export function guidesText(g) {
    if (!g || (!g.list.length && !g.grid))
        return null;
    const r = (v) => Math.round(v * 100) / 100;
    return JSON.stringify({ list: g.list.map((x) => ({ kind: x.kind, x: r(x.x), y: r(x.y) })), grid: g.grid || undefined, major: r(g.major), minor: r(g.minor), snap: g.snap, snapOff: g.snapOff || undefined, shown: g.shown ? undefined : false, color: g.color, clear: g.clear ? r(g.clear) : undefined });
}
/**
 * The lines of the guides, near `area` (the grid's lines only there): up-and-down lines (axis 'x')
 * and lines across (axis 'y'). `guide` is the index of the guide a line belongs to (null: the grid).
 */
export function guideLines(g, area) {
    const out = [];
    g.list.forEach((x, i) => {
        if (x.kind !== 'h')
            out.push({ axis: 'x', at: x.x, origin: x.kind === 'cross' ? x.y : 0, guide: i });
        if (x.kind !== 'v')
            out.push({ axis: 'y', at: x.y, origin: x.kind === 'cross' ? x.x : 0, guide: i });
    });
    if (g.grid && g.major > 0) {
        const n = Math.ceil(Math.max(area.x2 - area.x1, area.y2 - area.y1) / g.major);
        // (a far zoomed-out view shows no grid rather than thousands of lines)
        if (n < 400) {
            for (let k = Math.floor(area.x1 / g.major); k * g.major <= area.x2; k++)
                out.push({ axis: 'x', at: k * g.major, origin: 0, guide: null });
            for (let k = Math.floor(area.y1 / g.major); k * g.major <= area.y2; k++)
                out.push({ axis: 'y', at: k * g.major, origin: 0, guide: null });
        }
    }
    return out;
}
const near = (v, step, origin) => origin + Math.round((v - origin) / step) * step;
/** The tick nearest `v` along a line whose ticks count from `origin`, of the kind snapped to (null: none). */
export function tickNear(v, origin, g) {
    if (g.snapOff)
        return null;
    if (g.snap === 'major')
        return near(v, g.major, origin);
    const m = near(v, g.minor, origin);
    if (g.snap === 'both') {
        // (majors are drawn off the minor grid when the spacings don't divide: the nearer of the two wins)
        const big = near(v, g.major, origin);
        return Math.abs(big - v) < Math.abs(m - v) ? big : m;
    }
    // minor only: the minor ticks between the major ones
    const isMajor = (t) => Math.abs(near(t, g.major, origin) - t) < 1e-6;
    if (!isMajor(m))
        return m;
    const a = m - g.minor, b = m + g.minor;
    const ok = [a, b].filter((t) => !isMajor(t));
    return ok.length ? ok.reduce((best, t) => (Math.abs(t - v) < Math.abs(best - v) ? t : best)) : null;
}
/**
 * Where a grabbed point `p` snaps to: onto a guide line within `tol`, and to a tick along it.
 * Each coordinate snaps on its own; `lines` are the lines it snapped onto (to show them).
 */
export function snapToGuides(p, g, lines, tol) {
    if (!g.shown || g.snapOff)
        return { at: p, on: [] };
    const best = (axis) => {
        let pick = null, d = tol;
        for (const l of lines)
            if (l.axis === axis) {
                const e = Math.abs((axis === 'x' ? p.x : p.y) - l.at);
                if (e <= d) {
                    d = e;
                    pick = l;
                }
            }
        return pick;
    };
    const vx = best('x'), hy = best('y');
    let x = p.x, y = p.y;
    if (vx)
        x = vx.at;
    if (hy)
        y = hy.at;
    // on one line only: the point slides along it to the nearest tick
    if (vx && !hy) {
        const t = tickNear(p.y, vx.origin, g);
        if (t !== null && Math.abs(t - p.y) <= tol)
            y = t;
    }
    if (hy && !vx) {
        const t = tickNear(p.x, hy.origin, g);
        if (t !== null && Math.abs(t - p.x) <= tol)
            x = t;
    }
    return { at: { x, y }, on: [vx, hy].filter((l) => !!l) };
}
/** The guide (its index, and whether its middle) under a point, within `tol`: a crosshair's middle first, then any line. */
export function guideAt(p, g, tol) {
    if (!g.shown)
        return null;
    for (let i = g.list.length - 1; i >= 0; i--) {
        const x = g.list[i];
        if (x.kind === 'cross' && Math.hypot(p.x - x.x, p.y - x.y) <= tol * 1.6)
            return { index: i, part: 'middle' };
    }
    for (let i = g.list.length - 1; i >= 0; i--) {
        const x = g.list[i];
        if (x.kind !== 'h' && Math.abs(p.x - x.x) <= tol)
            return { index: i, part: 'x' };
        if (x.kind !== 'v' && Math.abs(p.y - x.y) <= tol)
            return { index: i, part: 'y' };
    }
    return null;
}
/** A guide moved by a drag of its middle (both ways) or of one of its lines (that way only). */
export function movedGuide(x, part, to) {
    if (part === 'middle')
        return { ...x, x: to.x, y: to.y };
    return part === 'x' ? { ...x, x: to.x } : { ...x, y: to.y };
}
/** The ticks to draw along a line between a and b (in its own direction): positions and whether major. */
export function ticksBetween(a, b, origin, g, minGap) {
    const out = [];
    const step = g.minor >= minGap ? g.minor : g.major >= minGap ? g.major : 0;
    if (!step)
        return out;
    const n = Math.ceil((b - a) / step);
    if (n > 4000)
        return out;
    for (let t = origin + Math.ceil((a - origin) / step) * step; t <= b; t += step) {
        const major = Math.abs(near(t, g.major, origin) - t) < 1e-6;
        out.push({ at: t, major });
    }
    // a major tick off the minor ones (the spacings need not divide) is drawn too, since a snap to major goes there
    // (nothing to add when major is a whole number of minor steps: every major tick is one of them already)
    const ratio = g.major / step;
    if (step === g.minor && g.major >= minGap && g.major > 0 && Math.abs(ratio - Math.round(ratio)) > 1e-9) {
        const key = (t) => Math.round(t * 1e6);
        const have = new Set(out.map((o) => key(o.at)));
        for (let t = origin + Math.ceil((a - origin) / g.major) * g.major; t <= b; t += g.major) {
            if (!have.has(key(t)))
                out.push({ at: t, major: true });
        }
        out.sort((p, q) => p.at - q.at);
    }
    return out;
}
