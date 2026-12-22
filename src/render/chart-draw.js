// Drawing a chart: on the sheet's canvas, or into a recording (VectorContext) that becomes an SVG
// or EMF picture for documents and slides. Everything is laid out in the chart's own pixels at
// 100%; the caller scales the canvas. Titles take simple sub- and superscripts: k_{obs}, s^{−1}.
import { niceTicks, logTicks, chartPalette, isXY, hasLevels, comboAs, onSecondAxis, titleRunsOf, titleMarkup } from '../sheet/chart';
import { histogram, boxGroups } from '../sheet/chart-stats';
import { bandAt, drawDecomp, drawSankey, drawTreemap } from './level-charts';
import { fitPoints, fitAt, fitEquation, fitResults, r2Text } from '../sheet/fit';
import { cssFamily } from '../text/layout';
import { formatValue, generalNumber } from '../sheet/numfmt';
import { VectorContext } from './vector';
import { itemsToSvg } from './svg';
// smallest and largest of a series (Math.min(...xs) overflows the stack for very long ones)
const least = (xs) => xs.reduce((a, b) => (b < a ? b : a), Infinity);
const most = (xs) => xs.reduce((a, b) => (b > a ? b : a), -Infinity);
/** The most entries a pie chart's legend lists (one for each slice, up to this). */
export const PIE_LEGEND_MAX = 1000;
/** Is (x, y), in the chart's own pixels, on this part? */
function isOn(p, x, y) {
    switch (p.shape) {
        case 'rect': return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
        case 'wedge': {
            if ((x - p.cx) ** 2 + (y - p.cy) ** 2 > p.r * p.r)
                return false;
            const turn = 2 * Math.PI;
            const a = (((Math.atan2(y - p.cy, x - p.cx) - p.from) % turn) + turn) % turn;
            return a <= p.to - p.from;
        }
        case 'band': {
            const edges = bandAt(p, x);
            return !!edges && y >= edges[0] && y <= edges[1];
        }
    }
}
/** The part of a chart a click at (x, y) lands on: the one drawn last, so nodes and bars win over bands. */
export function hitPart(hits, x, y) {
    const parts = hits.parts ?? [];
    for (let i = parts.length - 1; i >= 0; i--)
        if (isOn(parts[i], x, y))
            return parts[i];
    return null;
}
/** Do two picks name the same categories at the same levels? */
export function picksEqual(a, b) {
    if (!a || !b || a.length !== b.length)
        return false;
    return a.every((p, i) => p.level === b[i].level && p.value === b[i].value);
}
const TEXT = '#404040', AXIS = '#bfbfbf', GRID = '#e3e3e3';
export const CHART_FONT = 'Arial';
/** Split "k_{obs} (s^{-1})" into runs; a single character may follow _ or ^ without braces; \_, \^ and \\ are a plain _, ^ and \. */
export function textRuns(text) {
    const out = [];
    let buf = '';
    const flush = () => { if (buf) {
        out.push({ t: buf, pos: 'base' });
        buf = '';
    } };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '\\' && (text[i + 1] === '_' || text[i + 1] === '^' || text[i + 1] === '\\')) {
            buf += text[++i];
            continue;
        }
        if ((ch === '_' || ch === '^') && i + 1 < text.length) {
            let t;
            if (text[i + 1] === '{') {
                const end = text.indexOf('}', i + 2);
                if (end < 0) {
                    buf += ch;
                    continue;
                }
                t = text.slice(i + 2, end);
                i = end;
            }
            else {
                t = text[i + 1];
                i++;
            }
            flush();
            if (t)
                out.push({ t, pos: ch === '_' ? 'sub' : 'sup' });
            continue;
        }
        buf += ch;
    }
    flush();
    return out;
}
/**
 * A fit's equation (y = 2e^0.5x, k = A·e^(−Ea/RT)) as markup: each power raised whole (e^{0.5x},
 * e^{−Ea/RT}), not only its first character, and any other _, ^ or \\ kept as it is.
 */
export function fitMarkup(eq) {
    let out = '';
    for (let i = 0; i < eq.length; i++) {
        const ch = eq[i];
        if (ch === '\\' || ch === '_' || ch === '{' || ch === '}') {
            out += ch === '_' || ch === '\\' ? `\\${ch}` : ch;
            continue;
        }
        if (ch !== '^' || i + 1 >= eq.length) {
            out += ch === '^' ? '\\^' : ch;
            continue;
        }
        let end;
        let power;
        if (eq[i + 1] === '(') {
            // (a bracketed power: up to its closing bracket, the brackets left out once it is raised)
            let depth = 0;
            end = i + 1;
            // bounded: by the equation's length
            for (; end < eq.length; end++) {
                if (eq[end] === '(')
                    depth++;
                else if (eq[end] === ')' && --depth === 0)
                    break;
            }
            power = eq.slice(i + 2, Math.min(end, eq.length));
        }
        else {
            end = i + 1;
            // bounded: by the equation's length
            while (end < eq.length && !/[\s)·]/.test(eq[end]))
                end++;
            power = eq.slice(i + 1, end);
            end--;
        }
        if (!power || power.includes('}')) {
            out += '\\^';
            continue;
        }
        out += `^{${power}}`;
        i = end;
    }
    return out;
}
/** A title typed as markup (k_{obs}) as title runs. */
export function markupRuns(markup) {
    return textRuns(markup).map((r) => ({ text: r.t, ...(r.pos === 'sub' ? { sub: true } : r.pos === 'sup' ? { sup: true } : {}) }));
}
/** A chart's titles in the same markup form used on Office import. */
export function chartTitles(c) {
    const title = (t) => titleMarkup(markupRuns(t ?? ''));
    return { title: title(c.title), xTitle: title(c.x.title), yTitle: title(c.y.title), y2Title: title(c.y2?.title) };
}
/** A title's runs as its paragraphs (null for a title with no runs of its own). */
export function titleLines(runs) {
    if (!runs)
        return null;
    const out = [[]];
    for (const r of runs)
        if (r.text === '\n')
            out.push([]);
        else
            out[out.length - 1].push(r);
    const kept = out.filter((l) => l.some((r) => r.text));
    return kept.length ? kept : null;
}
const fontOf = (size, bold, family, italic) => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${family}`;
/** The pieces text is drawn in: its markup's, or a title's own runs with their looks. */
function pieces(text, o) {
    if (o.plain)
        return [{ t: text, pos: 'base' }];
    if (!o.rich)
        return textRuns(text);
    return o.rich.map((r) => (r.text === '\n' ? { t: ' ', pos: 'base' } : { t: r.text, pos: r.sub ? 'sub' : r.sup ? 'sup' : 'base', b: r.bold, i: r.italic, u: r.underline }));
}
function measure(ctx, text, o) {
    let w = 0;
    for (const r of pieces(text, o)) {
        ctx.font = fontOf(r.pos === 'base' ? o.size : o.size * 0.7, r.b ?? o.bold, o.family, r.i);
        w += ctx.measureText(r.t).width;
    }
    return w;
}
/** Text cut short with an ellipsis to fit `room` pixels ('' when not even one letter fits). */
function fitText(ctx, s, room, o) {
    if (measure(ctx, s, o) <= room)
        return s;
    let fits = 0, over = s.length;
    while (over - fits > 1) {
        const n = (fits + over) >> 1;
        if (measure(ctx, s.slice(0, n) + '…', o) <= room)
            fits = n;
        else
            over = n;
    }
    return fits ? s.slice(0, fits) + '…' : '';
}
/** Draw text with its baseline at y (for upward text, x is the baseline). Returns its width. */
function text(ctx, s, x, y, o) {
    if (!s)
        return 0;
    const w = measure(ctx, s, o);
    const start = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0;
    ctx.fillStyle = o.color ?? TEXT;
    let dx = start;
    for (const r of pieces(s, o)) {
        const size = r.pos === 'base' ? o.size : o.size * 0.7;
        const dy = r.pos === 'sub' ? o.size * 0.25 : r.pos === 'sup' ? -o.size * 0.38 : 0;
        ctx.font = fontOf(size, r.b ?? o.bold, o.family, r.i);
        if (o.angle === 90) {
            // the text frame turned a quarter anticlockwise: along the text is up the page
            if (ctx instanceof VectorContext)
                ctx.fillTextTurned(r.t, x + dy, y - dx, 90);
            else {
                ctx.save();
                ctx.translate(x + dy, y - dx);
                ctx.rotate(-Math.PI / 2);
                ctx.fillText(r.t, 0, 0);
                ctx.restore();
            }
        }
        else
            ctx.fillText(r.t, x + dx, y + dy);
        const rw = ctx.measureText(r.t).width;
        if (r.u && rw > 0) {
            // underlined (as Excel and PowerPoint draw a title's underline): a line under the baseline, in the text's color
            const off = o.size * 0.12, lw = Math.max(0.6, o.size * 0.06);
            ctx.save();
            ctx.setLineDash([]);
            ctx.strokeStyle = o.color ?? TEXT;
            ctx.lineWidth = lw;
            ctx.beginPath();
            if (o.angle === 90) {
                ctx.moveTo(x + off, y - dx);
                ctx.lineTo(x + off, y - dx - rw);
            }
            else {
                ctx.moveTo(x + dx, y + off);
                ctx.lineTo(x + dx + rw, y + off);
            }
            ctx.stroke();
            ctx.restore();
        }
        dx += rw;
    }
    return w;
}
/**
 * A value axis over the data's range. As in Excel, column, bar and area charts start at zero, and
 * other charts do too unless the numbers sit far from it. Set min, max or step win.
 */
export function numAxis(lo, hi, a, zero, want = 5) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        lo = 0;
        hi = 1;
    }
    const log = !!a.log;
    let min, max, ticks, step = 0;
    if (log) {
        const t = logTicks(a.min && a.min > 0 ? a.min : lo > 0 ? lo : 1, a.max && a.max > 0 ? a.max : hi > 0 ? hi : 10);
        min = a.min && a.min > 0 ? a.min : t.min;
        max = a.max && a.max > min ? a.max : t.max > min ? t.max : min * 10;
        ticks = t.ticks.filter((v) => v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9));
    }
    else {
        if (a.min === undefined && a.max === undefined) {
            if (zero === 'always' || (lo > 0 && (hi - lo) / hi > 1 / 6))
                lo = Math.min(lo, 0);
            if (zero === 'always' || (hi < 0 && (hi - lo) / -lo > 1 / 6))
                hi = Math.max(hi, 0);
        }
        if (a.min !== undefined)
            lo = a.min;
        if (a.max !== undefined)
            hi = a.max;
        if (hi <= lo)
            hi = lo + (Math.abs(lo) || 1);
        const t = niceTicks(lo, hi, want, a.step);
        min = a.min ?? t.min;
        // a set maximum at or below the minimum can't make an axis: the range is widened as above
        max = a.max !== undefined && a.max > min ? a.max : t.max > min ? t.max : hi;
        step = t.step;
        ticks = t.ticks.filter((v) => v >= min - step * 1e-9 && v <= max + step * 1e-9);
    }
    const reverse = !!a.reverse;
    const frac = (v) => {
        const f = log ? (Math.log10(v) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)) : (v - min) / (max - min);
        return reverse ? 1 - f : f;
    };
    const decimals = step > 0 && step < 1 ? Math.ceil(-Math.log10(step) - 1e-9) : 0;
    const label = (v) => {
        if (a.numFmt)
            return formatValue(v, a.numFmt).text;
        if (log || step >= 1 || step === 0)
            return generalNumber(v);
        const d = Math.max(decimals, decimalsIn(step));
        if (d <= 10)
            return v.toFixed(d);
        // a step this small is written by its size: ticks near zero in exponent form (1E-12, 2E-12), ticks far from it, where
        // the step is only the last digits (1.00000000001, 1.00000000002), in as many decimals as tell them apart (a double
        // holds about 15 digits)
        return Math.abs(v) < step * 1e3 ? generalNumber(v) : v.toFixed(Math.min(d, 15));
    };
    return { min, max, ticks, log, reverse, step, frac, label };
}
const decimalsIn = (v) => {
    // (a small step is written 1e-12 or 2.5e-7: the decimals are the mantissa's, moved by the exponent)
    const [m, e] = String(Number(v.toPrecision(10))).split('e');
    const i = m.indexOf('.');
    return Math.max(0, (i < 0 ? 0 : m.length - i - 1) - Number(e ?? 0));
};
// ---------------------------------------------------------------- shapes
/** Clip a segment to a box (Liang–Barsky); null when none of it is inside. */
export function clipSegment(x1, y1, x2, y2, b) {
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dy = y2 - y1;
    const p = [-dx, dx, -dy, dy], q = [x1 - b.x, b.x + b.w - x1, y1 - b.y, b.y + b.h - y1];
    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) {
            if (q[i] < 0)
                return null;
            continue;
        }
        const r = q[i] / p[i];
        if (p[i] < 0) {
            if (r > t1)
                return null;
            if (r > t0)
                t0 = r;
        }
        else {
            if (r < t0)
                return null;
            if (r < t1)
                t1 = r;
        }
    }
    return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}
/** A line through points (NaN points leave a gap), cut off at the edge of the box. */
function polyline(ctx, pts, box) {
    ctx.beginPath();
    let penX = NaN, penY = NaN;
    for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        if (![ax, ay, bx, by].every(Number.isFinite))
            continue;
        const c = clipSegment(ax, ay, bx, by, box);
        if (!c)
            continue;
        if (!(Math.abs(c[0] - penX) <= 0.01 && Math.abs(c[1] - penY) <= 0.01))
            ctx.moveTo(c[0], c[1]);
        ctx.lineTo(c[2], c[3]);
        penX = c[2];
        penY = c[3];
    }
    ctx.stroke();
}
/** Points along a smooth curve through points (Catmull–Rom), for smoothed lines. */
function smoothPoints(pts) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        if (![p1, p2].every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) {
            out.push(p1, [NaN, NaN]);
            continue;
        }
        const q0 = Number.isFinite(p0[1]) ? p0 : p1, q3 = Number.isFinite(p3[1]) ? p3 : p2;
        for (let k = 0; k < 12; k++) {
            const t = k / 12, t2 = t * t, t3 = t2 * t;
            const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
            out.push([f(q0[0], p1[0], p2[0], q3[0]), f(q0[1], p1[1], p2[1], q3[1])]);
        }
    }
    if (pts.length)
        out.push(pts[pts.length - 1]);
    return out;
}
export function drawMarker(ctx, shape, x, y, size, color) {
    if (shape === 'none' || !(size > 0))
        return;
    const r = size / 2;
    ctx.beginPath();
    if (shape === 'circle')
        ctx.arc(x, y, r, 0, Math.PI * 2);
    else if (shape === 'square')
        ctx.rect(x - r, y - r, size, size);
    else if (shape === 'diamond') {
        ctx.moveTo(x, y - r * 1.25);
        ctx.lineTo(x + r * 1.25, y);
        ctx.lineTo(x, y + r * 1.25);
        ctx.lineTo(x - r * 1.25, y);
        ctx.closePath();
    }
    else if (shape === 'triangle') {
        ctx.moveTo(x, y - r * 1.2);
        ctx.lineTo(x + r * 1.1, y + r * 0.8);
        ctx.lineTo(x - r * 1.1, y + r * 0.8);
        ctx.closePath();
    }
    if (shape === 'cross') {
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.stroke();
        return;
    }
    ctx.fillStyle = color;
    ctx.fill();
}
const dashOf = (d) => (d === 'dash' ? [6, 4] : d === 'dot' ? [1.5, 3] : []);
// ---------------------------------------------------------------- the chart
const SHORT_FIT = {
    linear: 'Linear', poly2: 'Poly.', poly3: 'Poly.', poly4: 'Poly.', poly5: 'Poly.', poly6: 'Poly.', exp: 'Expon.', log: 'Log.', power: 'Power',
    order1: '1st order', order2: '2nd order', arrhenius: 'Arrhenius', eyring: 'Eyring', hammett: 'Hammett',
};
/** Charts that take fitted lines (as Excel gives trendlines to). */
const FITTED = new Set(['scatter', 'line', 'column', 'bar', 'area', 'bubble']);
/** A histogram's one series as the counts in its bins, to be drawn as columns. */
export function histogramData(chart, data) {
    const d = data[0];
    if (!d)
        return [];
    const h = histogram(d.ys, chart.bins);
    // (the bins are its categories now: the rows' outer category levels are not theirs)
    return [{ ...d, cats: h.labels, ys: h.counts, xs: h.counts.map((_, j) => j + 1), plus: undefined, minus: undefined, levels: undefined }];
}
/** An XY series' x values that have a y to go with them (the points a fitted line is worked out from). */
function pairedXs(d) {
    return d.xs.filter((x, j) => Number.isFinite(x) && Number.isFinite(d.ys[j]));
}
/** The fitted line of each series (worked out once and shared by the drawing and the side panel). */
export function chartFits(chart, data) {
    return chart.series.map((s, i) => {
        const d = data[i];
        if (!s.fit || !d || !FITTED.has(chart.kind))
            return null;
        const xs = isXY(chart.kind) ? d.xs : d.ys.map((_, j) => j + 1);
        return fitPoints(s.fit.kind, xs, d.ys, s.fit.intercept, !!s.fit.celsius);
    });
}
/** Is the chart 100% stacked (columns, bars or areas, each category's stack as shares of its whole)? */
export const percentStacked = (chart) => !!chart.stacked && !!chart.percent && (chart.kind === 'column' || chart.kind === 'bar' || chart.kind === 'area' || chart.kind === 'line');
/**
 * Where each point of a stacked column, bar or area chart ends on the value axis: the top of its piece of the
 * stack (on columns and bars positive and negative values stack apart, as the bars are drawn; an area's run on).
 */
function stackEnds(data, ncat, kind) {
    const pos = new Array(ncat).fill(0), neg = new Array(ncat).fill(0);
    return data.map((d) => d.ys.map((v, j) => {
        if (kind === 'area') {
            pos[j] += Number.isFinite(v) ? v : 0;
            return pos[j];
        }
        if (!Number.isFinite(v))
            return v;
        if (v >= 0) {
            pos[j] += v;
            return pos[j];
        }
        neg[j] += v;
        return neg[j];
    }));
}
/** Is the chart a stacked line chart (Excel's stacked and 100% stacked lines, each line over the ones before it)? */
export const stackedLines = (chart) => !!chart.stacked && chart.kind === 'line';
/** Each series' values added to those of the series before it, category by category (a gap stays a gap): where stacked lines are drawn. */
export function stackLines(data) {
    const run = [];
    return data.map((d) => ({ ...d, ys: d.ys.map((v, j) => (Number.isFinite(v) ? (run[j] = (run[j] ?? 0) + v) : v)) }));
}
/**
 * What each series of a stacked line chart sits on, category by category: the values of the series before it
 * (what its own values are added to when it is drawn).
 */
function stackBases(data) {
    const run = [];
    return data.map((d) => {
        const base = d.ys.map((_, j) => run[j] ?? 0);
        d.ys.forEach((v, j) => { if (Number.isFinite(v))
            run[j] = (run[j] ?? 0) + v; });
        return base;
    });
}
/** What a line's fitted curve sits on at the category x (1 is the first), between the categories as the lines are drawn between them. */
function baseAt(base, x) {
    if (!base?.length)
        return 0;
    const p = Math.min(Math.max(x - 1, 0), base.length - 1), j = Math.floor(p), t = p - j;
    const a = base[j], b = base[Math.min(j + 1, base.length - 1)];
    return a + (b - a) * t;
}
/**
 * Each value as its share of its category's whole, the sum of the category's values without their
 * signs (as Excel draws a 100% stacked chart); error amounts scaled with it.
 */
export function percentData(data) {
    const n = Math.max(0, ...data.map((d) => d.ys.length));
    const whole = Array.from({ length: n }, (_, j) => data.reduce((t, d) => t + (Number.isFinite(d.ys[j]) ? Math.abs(d.ys[j]) : 0), 0));
    const share = (v, j) => (Number.isFinite(v) && whole[j] > 0 ? v / whole[j] : Number.isFinite(v) ? 0 : v);
    const scale = (xs) => xs?.map((v, j) => (whole[j] > 0 ? v / whole[j] : 0));
    return data.map((d) => ({ ...d, ys: d.ys.map(share), ...(d.plus ? { plus: scale(d.plus) } : {}), ...(d.minus ? { minus: scale(d.minus) } : {}) }));
}
/**
 * A 100% stacked chart's value axis: in percent unless given a format of its own, each of its
 * bounds and unit kept only where it is a share (0 to 1, as Excel keeps them): one set for the
 * values before the chart was made 100% would squash it. The same axis is drawn here and saved
 * (xlsx-chart.ts chartXml).
 */
export function percentAxis(a) {
    const share = (v) => v !== undefined && Math.abs(v) <= 1 + 1e-9;
    const { min, max, step, ...rest } = a;
    return { ...rest, numFmt: a.numFmt ?? '0%', ...(share(min) ? { min } : {}), ...(share(max) ? { max } : {}), ...(share(step) ? { step } : {}) };
}
/**
 * Draw a chart, and say where its parts went. On a dashboard, `shown` is the same chart's data
 * with its own pick applied: the bars, slices, nodes and bands the pick leaves out are faded, the
 * rest drawn as usual, so the pick stands out as it does in PowerBI.
 */
export function drawChart(ctx, chart, data0, w, h, shown) {
    // a histogram is drawn as columns of the counts in its bins
    const raw = chart.kind === 'histogram' ? histogramData(chart, data0) : data0;
    // 100% stacked: each category's stack as shares of its whole (labels still say the values)
    const pct = percentStacked(chart);
    const shares = pct ? percentData(raw) : raw;
    const data = stackedLines(chart) ? stackLines(shares) : shares;
    // (a stacked line chart's fitted lines are worked out from each series' own values, or its shares for 100%, as the chart
    // pane does; they are drawn on top of what the series before it add up to)
    const bases = stackedLines(chart) ? stackBases(shares) : null;
    const lift = (i, x, y) => (bases ? y + baseAt(bases[i], x) : y);
    const family = chart.font ? `${cssFamily(chart.font)}, ${CHART_FONT}` : CHART_FONT;
    const fs = chart.fontSize ?? 12;
    const opt = (size, more = {}) => ({ size, family, ...more });
    const kind = chart.kind;
    const fits = chartFits(chart, shares);
    // background and border
    ctx.setLineDash([]);
    if (chart.background !== 'none') {
        ctx.fillStyle = chart.background || '#ffffff';
        ctx.fillRect(0, 0, w, h);
    }
    if (chart.border !== false) {
        ctx.strokeStyle = '#d9d9d9';
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    }
    const pad = 10;
    let top = pad, bottom = h - pad, left = pad, right = w - pad;
    if (chart.title) {
        const ts = chart.titleSize ?? fs * 1.4;
        // each paragraph of the title on a line of its own, as Excel draws it
        const lines = titleLines(titleRunsOf(chart.title, chart.titleRuns));
        if (!lines)
            text(ctx, chart.title, w / 2, top + ts * 0.9, opt(ts, { align: 'center' }));
        else
            lines.forEach((line, k) => text(ctx, titleMarkup(line), w / 2, top + ts * 0.9 + k * ts * 1.2, opt(ts, { align: 'center', rich: line })));
        top += ts * 1.3 + 4 + ((lines?.length ?? 1) - 1) * ts * 1.2;
    }
    // legend
    const legend = [];
    if (kind === 'pie') {
        const pal = chartPalette(chart);
        // (no more entries than could be seen: a pie of a few hundred thousand rows has as many categories)
        (data[0]?.cats ?? []).slice(0, PIE_LEGEND_MAX).forEach((c, i) => legend.push({ name: c || String(i + 1), color: pal[i % pal.length], kind: 'box' }));
    }
    else if (!hasLevels(kind)) {
        data.forEach((d, i) => {
            const s = chart.series[i];
            const lineLike = kind === 'scatter' || kind === 'line' || kind === 'bubble' || (kind === 'radar' && !chart.filled) || (kind === 'combo' && comboAs(s, i) === 'line');
            const sticks = kind === 'scatter' && !!s.sticks;
            const joined = kind === 'line' || kind === 'radar' || kind === 'combo';
            legend.push({ name: d.name, color: d.color, kind: lineLike ? 'line' : 'box', marker: lineLike ? kind === 'bubble' ? 'circle' : s.marker ?? (kind === 'scatter' && !sticks ? 'circle' : 'none') : undefined, dash: dashOf(s.dash), line: kind === 'bubble' ? false : joined ? s.line !== false : !!s.line || sticks });
        });
        chart.series.forEach((s, i) => {
            if (s.fit && fits[i] && s.fit.legend !== false)
                legend.push({ name: `${SHORT_FIT[s.fit.kind]} (${data[i].name})`, color: s.fit.color ?? data[i].color, kind: 'fit' });
        });
    }
    const sw = 22; // legend key width
    if (chart.legend !== 'none' && legend.length) {
        const widths = legend.map((l) => measure(ctx, l.name, opt(fs, { plain: true })) + sw + 6);
        const rowH = fs * 1.5;
        if (chart.legend === 'right') {
            const lw = Math.min(most(widths), w * 0.4);
            const lh = rowH * legend.length;
            const lx = right - lw;
            let ly = Math.max(top, top + (bottom - top - lh) / 2);
            for (const l of legend) {
                legendKey(ctx, l, lx, ly + rowH / 2, sw);
                text(ctx, l.name, lx + sw + 6, ly + rowH / 2 + fs * 0.35, opt(fs, { plain: true }));
                ly += rowH;
            }
            right = lx - 10;
        }
        else {
            // rows of entries, centred
            const rows = [{ items: [], w: 0 }];
            legend.forEach((_, i) => {
                const r = rows[rows.length - 1];
                if (r.items.length && r.w + widths[i] + 12 > right - left)
                    rows.push({ items: [i], w: widths[i] });
                else {
                    r.items.push(i);
                    r.w += widths[i] + (r.items.length > 1 ? 12 : 0);
                }
            });
            const lh = rows.length * rowH;
            let ly = chart.legend === 'top' ? top : bottom - lh;
            for (const r of rows) {
                let lx = (left + right) / 2 - r.w / 2;
                for (const i of r.items) {
                    legendKey(ctx, legend[i], lx, ly + rowH / 2, sw);
                    text(ctx, legend[i].name, lx + sw + 6, ly + rowH / 2 + fs * 0.35, opt(fs, { plain: true }));
                    lx += widths[i] + 12;
                }
                ly += rowH;
            }
            if (chart.legend === 'top')
                top += lh + 4;
            else
                bottom -= lh + 4;
        }
    }
    const space = { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
    if (kind === 'pie')
        return drawPie(ctx, chart, data, space, fs, family, shown);
    if (hasLevels(kind)) {
        const pen = {
            // node and level names come from cells: drawn as typed, with no markup
            write: (s, x, y, size, style = {}) => text(ctx, s, x, y, opt(size, { ...style, plain: true })),
            width: (s, size, style = {}) => measure(ctx, s, opt(size, { ...style, plain: true })),
        };
        const draw = kind === 'sankey' ? drawSankey : kind === 'treemap' ? drawTreemap : drawDecomp;
        return { plot: space, fitLabels: [], fits: [], parts: draw(ctx, pen, chart, data, space, shown) };
    }
    if (kind === 'radar')
        return drawRadar(ctx, chart, data, { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) }, opt);
    // value ranges
    const horizontal = kind === 'bar';
    const xy = isXY(kind);
    const combo = kind === 'combo';
    const boxes = kind === 'box' ? boxGroups(data, chart.series.some((s) => !!s.x), chart.boxes) : null;
    /** Series drawn as columns (or bars), and which of them each is. */
    const isBar = (i) => kind === 'column' || kind === 'bar' || kind === 'histogram' || (combo && comboAs(chart.series[i], i) === 'column');
    const barNo = data.map((_, i) => data.slice(0, i).filter((__, k) => isBar(k)).length);
    const nBars = Math.max(1, data.filter((_, i) => isBar(i)).length);
    /** Series measured on the second value axis (combo charts). */
    const onRight = (i) => combo && onSecondAxis(chart.series[i], i);
    const anyRight = data.some((_, i) => onRight(i));
    const ncat = boxes ? boxes.cats.length : Math.max(0, ...data.map((d) => d.ys.length));
    const lim = { l: [Infinity, -Infinity], r: [Infinity, -Infinity] };
    let xlo = Infinity, xhi = -Infinity;
    // (a log axis has no place for zero or a negative value: they must not pull its range down to the 1 it falls back to)
    const logSide = { l: !!(horizontal ? chart.x : chart.y).log, r: !!chart.y2?.log };
    const grow = (v, side = 'l') => { const L = lim[side]; if (Number.isFinite(v) && (v > 0 || !logSide[side])) {
        if (v < L[0])
            L[0] = v;
        if (v > L[1])
            L[1] = v;
    } };
    const growY = (v) => grow(v);
    const growX = (v) => { if (Number.isFinite(v) && (v > 0 || !chart.x.log)) {
        if (v < xlo)
            xlo = v;
        if (v > xhi)
            xhi = v;
    } };
    // a bar whose end is an exact power of ten would sit on the log axis's lowest tick and have no height: when the axis
    // minimum is automatic (not set by hand) it starts a power of ten lower, as Excel's does, so the bar shows
    const startBelowPower = (side = 'l') => {
        const lowest = lim[side][0], set = side === 'r' ? chart.y2?.min : (horizontal ? chart.x : chart.y).min;
        if (logSide[side] && !(set && set > 0) && Number.isFinite(lowest) && lowest > 0 && Math.abs(Math.log10(lowest) - Math.round(Math.log10(lowest))) < 1e-9)
            grow(lowest / 10, side);
    };
    const stackable = chart.stacked && (kind === 'column' || kind === 'bar' || kind === 'area');
    if (stackable) {
        for (let j = 0; j < ncat; j++) {
            let pos = 0, neg = 0;
            // (on a log axis each piece's end too: the axis can't start at 0, so it must reach down to the first piece's top)
            for (const d of data) {
                const v = d.ys[j];
                if (Number.isFinite(v)) {
                    if (v >= 0)
                        pos += v;
                    else
                        neg += v;
                    if (logSide.l)
                        growY(pos);
                }
            }
            growY(pos);
            growY(neg);
        }
        // (an error bar stands on the end of its piece of the stack, as it is drawn (endOf): the axis reaches its ends too)
        const tops = stackEnds(data, ncat, kind);
        data.forEach((d, i) => d.ys.forEach((v, j) => {
            if (!Number.isFinite(v))
                return;
            const e = tops[i][j];
            // (on a log axis a piece whose end is zero or less has no error bar drawn: its ends don't stretch the axis)
            if (logSide.l && !(e > 0))
                return;
            if (d.plus)
                growY(e + (d.plus[j] || 0));
            if (d.minus)
                growY(e - (d.minus[j] || 0));
        }));
        // (a first piece that is an exact power of ten would sit on the axis's lowest tick and have no height: the axis
        // starts a power of ten lower, as Excel's does for a bar that starts at the minimum, so the piece shows)
        startBelowPower();
    }
    else if (boxes) {
        for (const row of boxes.stats)
            for (const b of row)
                if (b) {
                    growY(b.lo);
                    growY(b.hi);
                    b.outliers.forEach(growY);
                    growY(b.mean);
                }
    }
    else {
        data.forEach((d, i) => {
            const side = onRight(i) ? 'r' : 'l';
            // (an XY point with no x of its own isn't drawn, so it doesn't stretch the value axis either)
            d.ys.forEach((v, j) => { if (xy && !Number.isFinite(d.xs[j]))
                return; grow(v, side); if (d.plus)
                grow(v + (d.plus[j] || 0), side); if (d.minus)
                grow(v - (d.minus[j] || 0), side); });
        });
        // (columns and bars side by side stand on the axis's lowest tick as well: the same rule, and so do a histogram's
        // bins and a combo chart's columns, on whichever value axis they are measured)
        if (kind === 'column' || kind === 'bar' || kind === 'histogram')
            startBelowPower();
        else if (combo)
            for (const side of ['l', 'r'])
                if (data.some((_, i) => isBar(i) && (onRight(i) ? 'r' : 'l') === side))
                    startBelowPower(side);
    }
    if (xy)
        data.forEach((d) => d.xs.forEach((x, j) => { if (Number.isFinite(d.ys[j]))
            growX(x); }));
    // sticks stand on zero, and keep clear of the plot's sides
    // (on a log axis the padding is a share of the decades the data spans, divided off and multiplied on, so the bounds
    // stay above zero: taken off linearly, a lower bound at or below zero sends the axis back to 1 and hides points under 1)
    const padLog = (lo, hi, share) => {
        const f = Math.pow(10, (Math.log10(hi) - Math.log10(lo) || 1) * share);
        return [lo / f, hi * f];
    };
    const anySticks = kind === 'scatter' && chart.series.some((s) => s.sticks);
    if (anySticks) {
        growY(0);
        if (xlo !== Infinity) {
            if (chart.x.log)
                [xlo, xhi] = padLog(xlo, xhi, 0.05);
            else {
                const padX = Math.max(0.5, (xhi - xlo) * 0.05);
                xlo -= padX;
                xhi += padX;
            }
        }
    }
    // bubbles keep clear of the plot's edges
    if (kind === 'bubble') {
        if (xlo !== Infinity) {
            if (chart.x.log)
                [xlo, xhi] = padLog(xlo, xhi, 0.12);
            else {
                const p = (xhi - xlo || Math.abs(xlo) || 1) * 0.12;
                xlo -= p;
                xhi += p;
            }
        }
        if (lim.l[0] !== Infinity) {
            if (logSide.l)
                [lim.l[0], lim.l[1]] = padLog(lim.l[0], lim.l[1], 0.12);
            else {
                const p = (lim.l[1] - lim.l[0] || Math.abs(lim.l[0]) || 1) * 0.12;
                lim.l[0] -= p;
                lim.l[1] += p;
            }
        }
    }
    // fitted lines reach beyond the data when asked
    chart.series.forEach((s, i) => {
        const f = fits[i];
        if (!f || !s.fit)
            return;
        const xs = xy ? pairedXs(data[i]) : data[i].ys.map((_, j) => j + 1);
        const a = least(xs) - (s.fit.backward ?? 0), b = most(xs) + (s.fit.forward ?? 0);
        if (xy) {
            growX(a);
            growX(b);
        }
        growY(lift(i, a, fitAt(f, a)));
        growY(lift(i, b, fitAt(f, b)));
    });
    for (const L of [lim.l, lim.r])
        if (L[0] === Infinity) {
            L[0] = 0;
            L[1] = 1;
        }
    if (xlo === Infinity) {
        xlo = 0;
        xhi = 1;
    }
    // (a 100% stacked chart's value axis in percent, unless given a format of its own)
    const valueAxisDef0 = horizontal ? chart.x : chart.y;
    const valueAxisDef = pct ? percentAxis(valueAxisDef0) : valueAxisDef0;
    const catAxisDef = horizontal ? chart.y : chart.x;
    const barsOn = (side) => data.some((_, i) => isBar(i) && onRight(i) === side);
    const zero = kind === 'column' || kind === 'bar' || kind === 'area' || kind === 'histogram' || (combo && barsOn(false)) ? 'always' : 'auto';
    const vAxis = numAxis(lim.l[0], lim.l[1], valueAxisDef, zero, Math.max(3, Math.round((horizontal ? w / 80 : h / 40))));
    const v2Axis = anyRight ? numAxis(lim.r[0], lim.r[1], chart.y2 ?? {}, barsOn(true) ? 'always' : 'auto', Math.max(3, Math.round(h / 40))) : null;
    const xAxis = xy ? numAxis(xlo, xhi, chart.x, 'auto', Math.max(3, Math.round(w / 80))) : null;
    const axisOf = (i) => (onRight(i) ? v2Axis : vAxis);
    // room for titles and tick labels
    const xTitle = chart.x.title, yTitle = chart.y.title, y2Title = v2Axis ? chart.y2?.title : undefined;
    const y2TitleX = right - fs * 0.3;
    if (xTitle)
        bottom -= fs * 1.5 + 2;
    if (yTitle)
        left += fs * 1.5 + 2;
    if (y2Title)
        right -= fs * 1.5 + 2;
    const tickFs = fs * 0.92;
    // (an axis set to show one level, Chart.oneLevel: each label is its outer groups' labels and its own on one line, "2019 Jan",
    // the outermost first, each group's label over every category it covers; the outer levels draw no groups of their own)
    const cats = boxes ? boxes.cats : chart.oneLevel && !xy ? oneLineCats(data[0]?.cats ?? [], data[0]?.levels) : data[0]?.cats ?? [];
    // (category labels in several levels: the outer levels' groups, beside the categories, the next level out first)
    // (a level with no labels, such as one left out past the budget, takes no room)
    const outer = boxes || xy || chart.oneLevel ? [] : (data[0]?.levels ?? []).map((l) => l.slice(0, ncat)).filter((l) => l.some(Boolean));
    const outerWide = horizontal ? outer.map((l) => Math.min(l.reduce((m, t) => Math.max(m, measure(ctx, t, opt(tickFs, { plain: true }))), 0), w * 0.2)) : [];
    // (all the levels together take no more than a quarter of the width, each label cut to its share: several
    // long levels' widths added up pushed the plot past the chart's right edge)
    const outerRoom = Math.max(0, w * 0.25 - outer.length * 8), outerSum = outerWide.reduce((t, x) => t + x, 0);
    const outerW = outerSum > outerRoom ? outerWide.map((x) => (x * outerRoom) / outerSum) : outerWide;
    const leftLabels = horizontal ? cats.slice(0, ncat) : vAxis.ticks.map(vAxis.label);
    const leftW = leftLabels.reduce((m, l) => Math.max(m, measure(ctx, l, opt(tickFs, { plain: true }))), 0);
    left += Math.min(leftW, w * 0.35) + 6;
    for (const ow of outerW)
        left += ow + 8;
    bottom -= tickFs * 1.4 + 2;
    if (!horizontal)
        bottom -= outer.length * (tickFs * 1.4 + 2);
    const bottomLabels = horizontal ? vAxis.ticks.map(vAxis.label) : xAxis ? xAxis.ticks.map(xAxis.label) : [];
    if (v2Axis)
        right -= Math.min(Math.max(0, ...v2Axis.ticks.map((t) => measure(ctx, v2Axis.label(t), opt(tickFs, { plain: true })))), w * 0.3) + 6;
    else if (bottomLabels.length)
        right -= Math.min(measure(ctx, bottomLabels[bottomLabels.length - 1], opt(tickFs, { plain: true })) / 2, 30);
    const plot = { x: left, y: top + fs * 0.5, w: Math.max(10, right - left), h: Math.max(10, bottom - top - fs * 0.5) };
    // where things go
    const X = (f) => plot.x + f * plot.w;
    const Y = (f) => plot.y + plot.h - f * plot.h;
    const band = (horizontal ? plot.h : plot.w) / Math.max(1, ncat);
    const catAt = (j) => (horizontal ? (catAxisDef.reverse ? plot.y + plot.h - (j + 0.5) * band : plot.y + (j + 0.5) * band) : catAxisDef.reverse ? plot.x + plot.w - (j + 0.5) * band : plot.x + (j + 0.5) * band);
    const valAt = (v, i = -1) => (horizontal ? X(vAxis.frac(v)) : Y((i >= 0 ? axisOf(i) : vAxis).frac(v)));
    const ptX = (d, j) => (xAxis ? X(xAxis.frac(d.xs[j])) : catAt(j));
    // columns side by side in each category (a histogram's touch)
    const groupW = kind === 'histogram' ? Math.max(1, band - 1) : band / 1.8;
    const each = stackable ? groupW : groupW / (boxes ? Math.max(1, data.length) : nBars);
    const barMid = (i, j) => catAt(j) - groupW / 2 + (stackable ? 0 : (boxes ? i : barNo[i]) * each) + each / 2;
    /**
     * Where a point's value ends on its axis: on a stacked chart the top of its piece of the stack
     * (positive and negative values stack apart on columns and bars, as the bars are drawn), so data
     * labels and error bars sit on the end of each piece, as in Excel.
     */
    const ends = stackable ? stackEnds(data, ncat, kind) : null;
    const endOf = (i, j, v) => (ends ? ends[i][j] : v);
    /** Where an error bar's end falls: on a log axis an end at or below zero runs off the axis' lower edge (not to NaN, which drops the bar). */
    const errAt = (v, i = -1) => {
        const ax = horizontal ? vAxis : i >= 0 ? axisOf(i) : vAxis;
        if (ax.log && !(v > 0))
            return horizontal ? X(ax.reverse ? 1 : 0) : Y(ax.reverse ? 1 : 0);
        return valAt(v, i);
    };
    const inside = (x, y) => x >= plot.x - 0.5 && x <= plot.x + plot.w + 0.5 && y >= plot.y - 0.5 && y <= plot.y + plot.h + 0.5;
    // grid lines
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.strokeStyle = GRID;
    if (valueAxisDef.grid !== false) {
        ctx.beginPath();
        for (const t of vAxis.ticks) {
            const p = Math.round(valAt(t)) + 0.5;
            if (horizontal) {
                ctx.moveTo(p, plot.y);
                ctx.lineTo(p, plot.y + plot.h);
            }
            else {
                ctx.moveTo(plot.x, p);
                ctx.lineTo(plot.x + plot.w, p);
            }
        }
        ctx.stroke();
    }
    if (xAxis && chart.x.grid) {
        ctx.beginPath();
        for (const t of xAxis.ticks) {
            const p = Math.round(X(xAxis.frac(t))) + 0.5;
            ctx.moveTo(p, plot.y);
            ctx.lineTo(p, plot.y + plot.h);
        }
        ctx.stroke();
    }
    // columns, bars and areas
    const baseOf = (a) => (horizontal ? X : Y)(a.frac(a.log ? a.min : Math.min(Math.max(0, a.min), a.max)));
    const base = baseOf(vAxis);
    const clickable = [];
    if (data.some((_, i) => isBar(i))) {
        const pos = new Array(ncat).fill(0), neg = new Array(ncat).fill(0);
        data.forEach((d, i) => {
            if (!isBar(i))
                return;
            // on a dashboard, how much of each category the pick leaves (the first bar of a repeated label)
            const left = new Map();
            if (shown && kind !== 'histogram')
                shown[i]?.cats.forEach((c, j) => { if (!left.has(c))
                    left.set(c, shown[i].ys[j]); });
            d.ys.forEach((v, j) => {
                if (!Number.isFinite(v))
                    return;
                let a, b;
                if (stackable) {
                    const from = v >= 0 ? pos[j] : neg[j];
                    // (the first piece starts at the axis: on a log axis 0 is at minus infinity, coordinators #874)
                    a = from === 0 && vAxis.log ? base : valAt(from);
                    b = valAt(from + v);
                    if (v >= 0)
                        pos[j] += v;
                    else
                        neg[j] += v;
                }
                else {
                    a = baseOf(axisOf(i));
                    b = valAt(v, i);
                }
                const c = barMid(i, j) - each / 2;
                const span = (p, q) => {
                    const box = horizontal ? { x: Math.min(p, q), y: c, w: Math.abs(q - p), h: each } : { x: c, y: Math.min(p, q), w: each, h: Math.abs(q - p) };
                    return clipBox(box, plot);
                };
                const r = span(a, b);
                if (!r)
                    return;
                const rest = shown ? left.get(d.cats[j]) : undefined;
                const kept = rest !== undefined && Number.isFinite(rest) && rest !== 0;
                const paint = (box, color) => { ctx.fillStyle = color; ctx.fillRect(box.x, box.y, box.w, box.h); };
                paint(r, shown ? withAlpha(d.color, 0.3) : d.color);
                // over the faded bar, the part the pick leaves (all of a stacked bar, when it leaves any)
                const solid = kept ? (stackable ? r : span(a, valAt(rest, i))) : null;
                if (solid)
                    paint(solid, d.color);
                if (kind !== 'histogram' && d.cats[j])
                    clickable.push({ shape: 'rect', ...r, pick: [{ level: 0, value: d.cats[j] }] });
            });
        });
    }
    else if (kind === 'area') {
        const lower = new Array(ncat).fill(0);
        const fills = data.map((d) => {
            const up = d.ys.map((v, j) => (Number.isFinite(v) ? v : 0) + (stackable ? lower[j] : 0));
            const low = stackable ? lower.slice() : new Array(ncat).fill(0);
            if (stackable)
                up.forEach((v, j) => (lower[j] = v));
            return { d, up, low };
        });
        for (const f of fills) {
            ctx.beginPath();
            f.up.forEach((v, j) => (j ? ctx.lineTo(catAt(j), clampY(valAt(v), plot)) : ctx.moveTo(catAt(j), clampY(valAt(v), plot))));
            // (back along the bottom from the series' own last category: a shorter series ends where its values do)
            for (let j = f.up.length - 1; j >= 0; j--)
                ctx.lineTo(catAt(j), clampY(stackable ? valAt(f.low[j]) : base, plot));
            ctx.closePath();
            ctx.fillStyle = stackable ? f.d.color : withAlpha(f.d.color, 0.75);
            ctx.fill();
        }
    }
    // boxes and whiskers
    if (boxes) {
        const o = chart.boxes ?? {};
        const bw = each * 0.8;
        data.forEach((d, i) => {
            const means = [];
            boxes.stats[i].forEach((b, j) => {
                if (!b) {
                    means.push([NaN, NaN]);
                    return;
                }
                const cx = barMid(i, j);
                const yq1 = valAt(b.q1), yq3 = valAt(b.q3);
                ctx.setLineDash([]);
                ctx.strokeStyle = d.color;
                ctx.lineWidth = 1.25;
                ctx.lineCap = 'butt';
                ctx.beginPath();
                // whiskers with their caps
                for (const [from, to] of [[b.q1, b.lo], [b.q3, b.hi]]) {
                    const seg = clipSegment(cx, valAt(from), cx, valAt(to), plot);
                    if (seg) {
                        ctx.moveTo(seg[0], seg[1]);
                        ctx.lineTo(seg[2], seg[3]);
                    }
                    const yy = valAt(to);
                    if (yy >= plot.y && yy <= plot.y + plot.h) {
                        ctx.moveTo(cx - bw / 4, yy);
                        ctx.lineTo(cx + bw / 4, yy);
                    }
                }
                ctx.stroke();
                const r = clipBox({ x: cx - bw / 2, y: Math.min(yq1, yq3), w: bw, h: Math.max(0.5, Math.abs(yq1 - yq3)) }, plot);
                if (r) {
                    ctx.fillStyle = withAlpha(d.color, 0.3);
                    ctx.fillRect(r.x, r.y, r.w, r.h);
                    ctx.strokeRect(r.x, r.y, r.w, r.h);
                }
                const ym = valAt(b.median);
                if (ym >= plot.y && ym <= plot.y + plot.h) {
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(cx - bw / 2, ym);
                    ctx.lineTo(cx + bw / 2, ym);
                    ctx.stroke();
                }
                const dots = [...(o.points ? b.inside.map((v) => [v, 0]) : []), ...(o.outliers !== false ? b.outliers.map((v) => [v, 1]) : [])];
                for (const [v, out] of dots) {
                    const y = valAt(v);
                    if (!inside(cx, y))
                        continue;
                    ctx.beginPath();
                    ctx.arc(cx, y, 2.5, 0, Math.PI * 2);
                    ctx.fillStyle = out ? '#ffffff' : d.color;
                    ctx.fill();
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
                const ymean = valAt(b.mean);
                means.push([cx, ymean]);
                if (o.mean !== false && inside(cx, ymean))
                    drawMarker(ctx, 'cross', cx, ymean, 6, darker(d.color));
            });
            if (o.meanLine && means.length > 1) {
                ctx.strokeStyle = d.color;
                ctx.lineWidth = 1.25;
                ctx.setLineDash([]);
                polyline(ctx, means, plot);
            }
        });
    }
    // axis lines
    ctx.strokeStyle = AXIS;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    if (horizontal) {
        const x = Math.round(base) + 0.5;
        ctx.moveTo(x, plot.y);
        ctx.lineTo(x, plot.y + plot.h);
    }
    else {
        const y = Math.round(kind === 'scatter' || kind === 'line' || kind === 'bubble' || kind === 'box' ? plot.y + plot.h : base) + 0.5;
        ctx.moveTo(plot.x, y);
        ctx.lineTo(plot.x + plot.w, y);
        if (xy) {
            ctx.moveTo(Math.round(plot.x) + 0.5, plot.y);
            ctx.lineTo(Math.round(plot.x) + 0.5, plot.y + plot.h);
        }
    }
    ctx.stroke();
    // lines, error bars and markers
    const noLine = (i) => isBar(i) || kind === 'area' || kind === 'box' || kind === 'bubble';
    data.forEach((d, i) => {
        const s = chart.series[i];
        if (noLine(i))
            return;
        const a = axisOf(i);
        const pts = d.ys.map((v, j) => [ptX(d, j), Number.isFinite(v) && (!a.log || v > 0) ? Y(a.frac(v)) : NaN]);
        const showLine = kind === 'line' || combo ? s.line !== false : !!s.line;
        if (showLine) {
            ctx.strokeStyle = d.color;
            ctx.lineWidth = s.lineWidth ?? 2;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.setLineDash(dashOf(s.dash));
            let line = pts;
            // joined in the rows' order, as Excel's Scatter with Lines joins them (a loop stays a loop);
            // a point with no x leaves a gap
            if (kind === 'scatter')
                line = pts.map((p) => (Number.isFinite(p[0]) ? p : [NaN, NaN]));
            polyline(ctx, s.smooth ? smoothPoints(line) : line, plot);
            ctx.setLineDash([]);
        }
    });
    // sticks (a mass spectrum's peaks), from zero to each point
    if (anySticks) {
        const zeroY = clampY(Y(vAxis.frac(vAxis.log ? vAxis.min : Math.min(Math.max(0, vAxis.min), vAxis.max))), plot);
        data.forEach((d, i) => {
            const s = chart.series[i];
            if (!s.sticks)
                return;
            ctx.strokeStyle = d.color;
            ctx.lineWidth = s.lineWidth ?? 1.5;
            ctx.lineCap = 'butt';
            ctx.setLineDash(dashOf(s.dash));
            ctx.beginPath();
            d.ys.forEach((v, j) => {
                const x = ptX(d, j);
                if (!Number.isFinite(v) || !Number.isFinite(x) || x < plot.x || x > plot.x + plot.w)
                    return;
                ctx.moveTo(x, zeroY);
                ctx.lineTo(x, clampY(Y(vAxis.frac(v)), plot));
            });
            ctx.stroke();
            ctx.setLineDash([]);
        });
        // the zero line, when it isn't the bottom of the plot (calculated peaks drawn downwards)
        if (zeroY < plot.y + plot.h - 1) {
            ctx.strokeStyle = AXIS;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(plot.x, Math.round(zeroY) + 0.5);
            ctx.lineTo(plot.x + plot.w, Math.round(zeroY) + 0.5);
            ctx.stroke();
        }
    }
    // bubbles: each one's area goes with its size, the largest a quarter of the plot across (as Excel)
    if (kind === 'bubble') {
        // a loop, not Math.max(...sizes), which overflows the stack for a very long series
        let biggest = 0;
        for (const d of data)
            for (const v of d.sizes ?? [])
                if (Number.isFinite(v) && v > biggest)
                    biggest = v;
        const rMax = Math.min(plot.w, plot.h) / 8;
        data.forEach((d) => {
            d.ys.forEach((v, j) => {
                const size = d.sizes?.[j] ?? NaN;
                const x = ptX(d, j), y = Number.isFinite(v) && (!vAxis.log || v > 0) ? Y(vAxis.frac(v)) : NaN;
                if (!Number.isFinite(x) || !Number.isFinite(y) || !inside(x, y) || !(size > 0) || !biggest)
                    return;
                const r = Math.max(1.5, rMax * Math.sqrt(size / biggest));
                ctx.beginPath();
                ctx.arc(x, y, r, 0, Math.PI * 2);
                ctx.fillStyle = withAlpha(d.color, 0.75);
                ctx.fill();
                ctx.strokeStyle = d.color;
                ctx.lineWidth = 1;
                ctx.setLineDash([]);
                ctx.stroke();
            });
        });
    }
    // error bars and markers go over every line
    data.forEach((d, i) => {
        const s = chart.series[i];
        const bars = isBar(i);
        if (d.plus && !boxes) {
            ctx.strokeStyle = '#404040';
            ctx.lineWidth = 1;
            ctx.setLineDash([]);
            // a cap at each end the bars run to (only the top or the bottom for bars one way)
            const dir = s.errors?.dir;
            const ends = dir === 'plus' ? [true] : dir === 'minus' ? [false] : [false, true];
            ctx.beginPath();
            d.ys.forEach((v, j) => {
                if (!Number.isFinite(v))
                    return;
                const c = bars ? barMid(i, j) : ptX(d, j);
                const e = endOf(i, j, v);
                const hi = e + (d.plus[j] || 0), lo = e - (d.minus[j] || 0);
                // on a log axis a point that is not plotted (zero or less) has no bars, and an end cut off at the axis' edge no cap
                const logAx = horizontal ? vAxis.log : axisOf(i).log;
                if (logAx && !(e > 0))
                    return;
                const capped = (t) => !logAx || (t ? hi : lo) > 0;
                if (horizontal) {
                    const seg = clipSegment(errAt(lo), c, errAt(hi), c, plot);
                    if (!seg)
                        return;
                    ctx.moveTo(seg[0], c);
                    ctx.lineTo(seg[2], c);
                    for (const x of ends.filter(capped).map((t) => errAt(t ? hi : lo)))
                        if (x >= plot.x && x <= plot.x + plot.w) {
                            ctx.moveTo(x, c - 3);
                            ctx.lineTo(x, c + 3);
                        }
                }
                else {
                    if (!Number.isFinite(c))
                        return;
                    const seg = clipSegment(c, errAt(hi, i), c, errAt(lo, i), plot);
                    if (!seg)
                        return;
                    ctx.moveTo(c, seg[1]);
                    ctx.lineTo(c, seg[3]);
                    for (const y of ends.filter(capped).map((t) => errAt(t ? hi : lo, i)))
                        if (y >= plot.y && y <= plot.y + plot.h) {
                            ctx.moveTo(c - 3, y);
                            ctx.lineTo(c + 3, y);
                        }
                }
            });
            ctx.stroke();
        }
        if (noLine(i))
            return;
        const a = axisOf(i);
        const marker = s.marker ?? (kind === 'scatter' && !s.sticks ? 'circle' : 'none');
        const size = s.markerSize ?? 7;
        d.ys.forEach((v, j) => {
            const x = ptX(d, j), y = Number.isFinite(v) && (!a.log || v > 0) ? Y(a.frac(v)) : NaN;
            if (Number.isFinite(x) && Number.isFinite(y) && inside(x, y))
                drawMarker(ctx, marker, x, y, size, d.color);
        });
    });
    // fitted lines and their equations
    const fitLabels = [];
    const taken = [];
    // (a horizontal bar chart runs its categories down the page and its values across: x and y swap)
    const at = (c, v, i = -1) => (horizontal ? [valAt(v, i), c] : [c, valAt(v, i)]);
    data.forEach((d, i) => d.ys.forEach((v, j) => { const [x, y] = at(isBar(i) ? barMid(i, j) : ptX(d, j), v, i); if (Number.isFinite(x) && Number.isFinite(y))
        taken.push([x, y]); }));
    chart.series.forEach((s, i) => {
        const f = fits[i], d = data[i];
        if (!f || !s.fit || !d)
            return;
        const xs = xy ? pairedXs(d) : d.ys.map((_, j) => j + 1);
        const a = least(xs), b = most(xs);
        for (let k = 0; k <= 40; k++) {
            const x = a + ((b - a) * k) / 40, y = lift(i, x, fitAt(f, x));
            const [px, py] = at(xAxis ? X(xAxis.frac(x)) : catAt(x - 1), y);
            if (Number.isFinite(px) && Number.isFinite(py))
                taken.push([px, py]);
        }
    });
    chart.series.forEach((s, i) => {
        const f = fits[i], d = data[i];
        if (!f || !s.fit || !d)
            return;
        const xs = xy ? pairedXs(d) : d.ys.map((_, j) => j + 1);
        let a = least(xs) - (s.fit.backward ?? 0), b = most(xs) + (s.fit.forward ?? 0);
        if (f.kind === 'log' || f.kind === 'power')
            a = Math.max(a, least(xs.filter((x) => x > 0)) * 0.01);
        const toX = (x) => (xAxis ? X(xAxis.frac(x)) : catAt(x - 1));
        const pts = [];
        // (a straight fit is two points, unless an axis bends it)
        const n = f.kind === 'linear' && !vAxis.log && !xAxis?.log ? 1 : 80;
        // (on a log x axis the samples are evenly spread along the axis, so the curve is as smooth at the left as at the right)
        const along = !!xAxis?.log && a > 0 && b > 0;
        for (let k = 0; k <= n; k++) {
            const x = along ? a * Math.pow(b / a, k / n) : a + ((b - a) * k) / n, y = lift(i, x, fitAt(f, x));
            pts.push(Number.isFinite(y) && (!vAxis.log || y > 0) ? at(toX(x), y) : [NaN, NaN]);
        }
        const color = s.fit.color ?? d.color;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'butt';
        ctx.setLineDash([5, 3]);
        polyline(ctx, pts, plot);
        ctx.setLineDash([]);
        // a chemistry fit's equation comes with what it works out (k, Ea, ΔH‡…)
        // (the equation's powers are raised whole, e^{0.5x}; what it works out and R² are plain text)
        const lines = [...(s.fit.showEq ? [fitMarkup(fitEquation(f)), ...fitResults(f)] : []), s.fit.showR2 ? r2Text(f) : ''].filter(Boolean);
        if (!lines.length)
            return;
        const lfs = fs * 0.95;
        const lineOpt = (k, more = {}) => opt(lfs, { ...more, plain: !(s.fit.showEq && k === 0) });
        const bw = most(lines.map((l, k) => measure(ctx, l, lineOpt(k)))), bh = lines.length * lfs * 1.3;
        let bx, by;
        if (s.fit.labelAt) {
            bx = plot.x + s.fit.labelAt.x * plot.w;
            by = plot.y + s.fit.labelAt.y * plot.h;
        }
        else {
            // the corner of the plot where it covers the fewest points, lines and other equations
            const busy = (x, y) => {
                let n2 = 0;
                for (const [px, py] of taken)
                    if (px >= x - 4 && px <= x + bw + 4 && py >= y - 4 && py <= y + bh + 4)
                        n2++;
                for (const l of fitLabels)
                    if (x < l.box.x + l.box.w && l.box.x < x + bw && y < l.box.y + l.box.h && l.box.y < y + bh)
                        n2 += 1000;
                return n2;
            };
            const xs2 = [plot.x + plot.w - bw - 6, plot.x + 6], best = { x: xs2[0], y: plot.y + 6, n: Infinity };
            for (let k = 0; k < 4; k++) {
                for (const x of xs2) {
                    for (const y of [plot.y + 6 + k * (bh + 4), plot.y + plot.h - bh - 6 - k * (bh + 4)]) {
                        const n2 = busy(x, y) + k * 0.5;
                        if (n2 < best.n)
                            Object.assign(best, { x, y, n: n2 });
                    }
                }
            }
            bx = best.x;
            by = best.y;
        }
        lines.forEach((l, k) => text(ctx, l, bx, by + lfs * (1 + k * 1.3), lineOpt(k, { color })));
        fitLabels.push({ series: i, box: { x: bx - 2, y: by - 2, w: bw + 4, h: bh + 4 } });
    });
    // value labels
    data.forEach((d, i) => {
        if (!chart.series[i].labels || boxes)
            return;
        const bars = isBar(i);
        const showX = kind === 'scatter' && chart.series[i].labelX;
        d.ys.forEach((v, j) => {
            if (!Number.isFinite(v))
                return;
            if (showX && !Number.isFinite(d.xs[j]))
                return;
            const fmt = chart.series[i].labelFmt;
            const t = showX ? formatValue(d.xs[j], fmt ?? chart.x.numFmt).text : pct ? formatValue(raw[i].ys[j], fmt).text : stackedLines(chart) ? formatValue(raw[i].ys[j], fmt ?? (onRight(i) ? chart.y2?.numFmt : valueAxisDef.numFmt)).text : formatValue(v, fmt ?? (onRight(i) ? chart.y2?.numFmt : valueAxisDef.numFmt)).text;
            const e = endOf(i, j, v);
            if (horizontal) {
                text(ctx, t, valAt(e) + 4, barMid(i, j) + tickFs * 0.35, opt(tickFs, { plain: true }));
            }
            else {
                const x = bars ? barMid(i, j) : ptX(d, j);
                const y = valAt(e, i);
                // under a peak drawn downwards
                const below = chart.series[i].sticks && v < 0;
                if (inside(x, y))
                    text(ctx, t, x, below ? y + tickFs + 4 : y - 6, opt(tickFs, { align: 'center', plain: true }));
            }
        });
    });
    // tick labels
    const tick = opt(tickFs, { plain: true });
    if (horizontal) {
        for (const t of vAxis.ticks)
            text(ctx, vAxis.label(t), valAt(t), plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center' });
        labelCats(ctx, cats.slice(0, ncat), (j) => catAt(j), plot.h / Math.max(1, ncat), tickFs * 1.3, (l, p) => text(ctx, l, plot.x - 6, p + tickFs * 0.35, { ...tick, align: 'right' }));
        let at = plot.x - 6 - Math.min(leftW, w * 0.35);
        // (each in its own column, cut short to its width: a long label would run off the chart's left edge)
        outer.forEach((l, k) => { at -= 8; labelGroups(l, catAt, () => tickFs * 1.3, (t, p) => text(ctx, fitText(ctx, t, outerW[k], tick), at, p + tickFs * 0.35, { ...tick, align: 'right' })); at -= outerW[k]; });
    }
    else {
        for (const t of vAxis.ticks)
            text(ctx, vAxis.label(t), plot.x - 6, valAt(t) + tickFs * 0.35, { ...tick, align: 'right' });
        if (v2Axis)
            for (const t of v2Axis.ticks)
                text(ctx, v2Axis.label(t), plot.x + plot.w + 6, Y(v2Axis.frac(t)) + tickFs * 0.35, tick);
        if (xAxis)
            for (const t of xAxis.ticks)
                text(ctx, xAxis.label(t), X(xAxis.frac(t)), plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center' });
        else {
            const widest = cats.slice(0, ncat).reduce((m, c) => Math.max(m, measure(ctx, c, tick)), 1);
            labelCats(ctx, cats.slice(0, ncat), catAt, band, widest + 8, (l, p) => text(ctx, l, p, plot.y + plot.h + tickFs * 1.2, { ...tick, align: 'center' }));
            // (each cut to the chart's width and kept inside its edges: a long group label centered over a category near the
            // side ran off it; the next label is thinned from the place this one is drawn at, not the one it was centered on)
            const fits = (t) => fitText(ctx, t, Math.max(10, w - 2 * pad), tick);
            const inside = (t, p) => { const half = measure(ctx, fits(t), tick) / 2; return Math.min(Math.max(p, pad + half), w - pad - half); };
            outer.forEach((l, k) => labelGroups(l, catAt, (t) => measure(ctx, fits(t), tick) + 8, (t, p) => text(ctx, fits(t), p, plot.y + plot.h + tickFs * 1.2 + (k + 1) * (tickFs * 1.4 + 2), { ...tick, align: 'center' }), inside));
        }
    }
    // axis titles
    // (under the category labels, and their outer groups, when the legend is below them)
    const outerRows = horizontal ? 0 : outer.length * (tickFs * 1.4 + 2);
    if (xTitle)
        text(ctx, xTitle, plot.x + plot.w / 2, h - pad - (chart.legend === 'bottom' && legend.length ? h - pad - bottom - outerRows - tickFs * 1.4 - fs * 1.5 - 6 : 0) - fs * 0.3, opt(fs, { align: 'center', rich: titleRunsOf(xTitle, chart.x.titleRuns) }));
    if (yTitle)
        text(ctx, yTitle, pad + fs * 1.1, plot.y + plot.h / 2, opt(fs, { align: 'center', angle: 90, rich: titleRunsOf(yTitle, chart.y.titleRuns) }));
    if (y2Title)
        text(ctx, y2Title, y2TitleX, plot.y + plot.h / 2, opt(fs, { align: 'center', angle: 90, rich: titleRunsOf(y2Title, chart.y2?.titleRuns) }));
    return { plot, fitLabels, fits, parts: clickable };
}
/**
 * Category labels with their outer levels' labels in front of them on one line, the outermost first and a space between
 * (the labels of an axis set to show one level, c:noMultiLvlLbl). A group's label, given where the group starts, is
 * carried over the categories it covers; a level with no label there adds nothing.
 */
function oneLineCats(cats, levels) {
    if (!levels?.length)
        return cats;
    const carried = levels.map((l) => { let now = ''; return cats.map((_, j) => (now = l[j] || now)); });
    return cats.map((c, j) => [...carried.map((l) => l[j]).reverse(), c].filter(Boolean).join(' '));
}
/**
 * Label the groups of an outer level of categories: each label in the middle of the categories it
 * covers, from where it is given to the next label given (as Excel's multi-level category axis);
 * one that would overlap the label before (`size`: its room along the axis) is left off, as labelCats does.
 */
function labelGroups(labels, at, size, draw, place) {
    let last = null;
    for (let j = 0; j < labels.length; j++) {
        if (!labels[j])
            continue;
        let end = j;
        while (end + 1 < labels.length && !labels[end + 1])
            end++;
        // (`place`: where the label can be drawn, kept inside the chart: the overlap is judged from that, not from the middle of its group)
        const mid = (at(j) + at(end)) / 2, pos = place ? place(labels[j], mid) : mid, room = size(labels[j]);
        if (!last || Math.abs(pos - last.pos) >= (room + last.size) / 2) {
            draw(labels[j], pos);
            last = { pos, size: room };
        }
        j = end;
    }
}
/** Label categories, skipping some when they would overlap. */
function labelCats(_ctx, cats, at, band, need, draw) {
    const every = Math.max(1, Math.ceil(need / Math.max(1, band)));
    cats.forEach((c, j) => { if (j % every === 0)
        draw(c, at(j)); });
}
function legendKey(ctx, l, x, cy, w) {
    ctx.setLineDash([]);
    if (l.kind === 'box') {
        ctx.fillStyle = l.color;
        ctx.fillRect(x + w / 2 - 5, cy - 5, 10, 10);
        return;
    }
    if (l.kind === 'fit' || l.line) {
        ctx.strokeStyle = l.color;
        ctx.lineWidth = l.kind === 'fit' ? 1.5 : 2;
        ctx.setLineDash(l.kind === 'fit' ? [5, 3] : l.dash ?? []);
        ctx.beginPath();
        ctx.moveTo(x, cy);
        ctx.lineTo(x + w, cy);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (l.marker && l.marker !== 'none')
        drawMarker(ctx, l.marker, x + w / 2, cy, 7, l.color);
}
function clipBox(r, b) {
    const x1 = Math.max(r.x, b.x), y1 = Math.max(r.y, b.y), x2 = Math.min(r.x + r.w, b.x + b.w), y2 = Math.min(r.y + r.h, b.y + b.h);
    return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
}
const clampY = (y, b) => Math.min(b.y + b.h, Math.max(b.y, Number.isFinite(y) ? y : b.y + b.h));
function withAlpha(hex, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m)
        return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
/** A darker shade of a colour (a box's mean marker, against its own fill). */
function darker(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m)
        return hex;
    const n = parseInt(m[1], 16);
    const f = (c) => Math.round(c * 0.6).toString(16).padStart(2, '0');
    return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}
/** A radar chart: a spoke for each category, the values out along them, each series a closed line (or filled shape). */
function drawRadar(ctx, chart, data, area, opt) {
    const fs = chart.fontSize ?? 12, tickFs = fs * 0.92;
    const plot = area;
    const n = Math.max(0, ...data.map((d) => d.ys.length));
    if (!n)
        return { plot, fitLabels: [], fits: [] };
    let lo = Infinity, hi = -Infinity;
    for (const d of data)
        for (const v of d.ys)
            if (Number.isFinite(v)) {
                if (v < lo)
                    lo = v;
                if (v > hi)
                    hi = v;
            }
    if (lo === Infinity) {
        lo = 0;
        hi = 1;
    }
    const a = numAxis(lo, hi, { ...chart.y, log: false }, 'auto', 5);
    const cats = (data[0]?.cats ?? []).slice(0, n);
    const labelW = cats.reduce((m, c) => Math.max(m, measure(ctx, c, opt(tickFs, { plain: true }))), 0);
    const cx = area.x + area.w / 2, cy = area.y + area.h / 2;
    const R = Math.max(10, Math.min(area.w / 2 - Math.min(labelW, area.w * 0.25) - 8, area.h / 2 - tickFs * 1.6));
    const ang = (j) => -Math.PI / 2 + (2 * Math.PI * j) / n;
    const at = (j, v) => {
        const f = Math.max(0, Math.min(1, a.frac(v)));
        return [cx + Math.cos(ang(j)) * R * f, cy + Math.sin(ang(j)) * R * f];
    };
    // the web: a ring at each tick, and the spokes
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    if (chart.y.grid !== false) {
        ctx.strokeStyle = GRID;
        for (const t of a.ticks) {
            ctx.beginPath();
            for (let j = 0; j <= n; j++) {
                const [x, y] = at(j % n, t);
                if (j)
                    ctx.lineTo(x, y);
                else
                    ctx.moveTo(x, y);
            }
            ctx.stroke();
        }
    }
    ctx.strokeStyle = AXIS;
    ctx.beginPath();
    // (to the outer ring whichever way the axis runs: with its order reversed, the maximum is at the middle)
    for (let j = 0; j < n; j++) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang(j)) * R, cy + Math.sin(ang(j)) * R);
    }
    ctx.stroke();
    // the series
    data.forEach((d, i) => {
        const s = chart.series[i];
        const pts = d.ys.map((v, j) => (Number.isFinite(v) ? at(j, v) : at(j, a.min)));
        if (!pts.length)
            return;
        ctx.beginPath();
        pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        if (chart.filled) {
            ctx.fillStyle = withAlpha(d.color, 0.6);
            ctx.fill();
            ctx.strokeStyle = d.color;
            ctx.lineWidth = 1;
            ctx.stroke();
            return;
        }
        if (s.line !== false) {
            ctx.strokeStyle = d.color;
            ctx.lineWidth = s.lineWidth ?? 2;
            ctx.lineJoin = 'round';
            ctx.setLineDash(dashOf(s.dash));
            ctx.stroke();
            ctx.setLineDash([]);
        }
        const marker = s.marker ?? 'none';
        for (const [x, y] of pts)
            drawMarker(ctx, marker, x, y, s.markerSize ?? 7, d.color);
    });
    // values shown
    data.forEach((d, i) => {
        if (!chart.series[i].labels)
            return;
        d.ys.forEach((v, j) => {
            if (!Number.isFinite(v))
                return;
            const [x, y] = at(j, v);
            text(ctx, formatValue(v, chart.series[i].labelFmt ?? chart.y.numFmt).text, x, y - 6, opt(tickFs, { align: 'center', plain: true }));
        });
    });
    // the scale up the first spoke, and the categories round the outside
    for (const t of a.ticks) {
        const [x, y] = at(0, t);
        text(ctx, a.label(t), x + 4, y + tickFs * 0.35, opt(tickFs * 0.9, { plain: true }));
    }
    cats.forEach((c, j) => {
        const cos = Math.cos(ang(j)), sin = Math.sin(ang(j));
        const x = cx + cos * (R + 6), y = cy + sin * (R + 6) + tickFs * 0.35 + sin * tickFs * 0.5;
        text(ctx, c, x, y, opt(tickFs, { plain: true, align: Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right' }));
    });
    return { plot, fitLabels: [], fits: [] };
}
function drawPie(ctx, chart, data, area, fs, family, shown) {
    const d = data[0];
    const plot = area;
    if (!d)
        return { plot, fitLabels: [], fits: [] };
    const pal = chartPalette(chart);
    const vals = d.ys.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0);
    const cx = area.x + area.w / 2, cy = area.y + area.h / 2, r = Math.max(4, Math.min(area.w, area.h) / 2 - 4);
    // on a dashboard, the categories the pick leaves any of (the rest are faded)
    const leftIn = shown && new Set(shown[0]?.cats.filter((_, j) => shown[0].ys[j] > 0));
    const wedges = [];
    let a0 = -Math.PI / 2;
    vals.forEach((v, j) => {
        if (!total || !v)
            return;
        const a1 = a0 + (v / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, a0, a1);
        ctx.closePath();
        const color = pal[j % pal.length], cat = d.cats[j];
        ctx.fillStyle = !leftIn || leftIn.has(cat) ? color : withAlpha(color, 0.3);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.stroke();
        if (cat)
            wedges.push({ shape: 'wedge', cx, cy, r, from: a0, to: a1, pick: [{ level: 0, value: cat }] });
        if (chart.series[0]?.labels) {
            const m = (a0 + a1) / 2;
            const t = `${Math.round((v / total) * 1000) / 10}%`;
            text(ctx, t, cx + Math.cos(m) * r * 0.65, cy + Math.sin(m) * r * 0.65 + fs * 0.35, { size: fs * 0.92, family, align: 'center', color: '#ffffff', bold: true });
        }
        a0 = a1;
    });
    return { plot, fitLabels: [], fits: [], parts: wedges };
}
// ---------------------------------------------------------------- pictures
/** A chart as shapes and text in points (96 pixels to 72 points), for SVG and EMF pictures. */
export function chartItems(chart, data) {
    const v = new VectorContext();
    drawChart(v, chart, data, chart.w, chart.h);
    return scaleItems(v.items, 0.75);
}
/** A chart as an SVG picture (for documents, slides and Save as Picture). */
export function chartSvg(chart, data) {
    return itemsToSvg(chartItems(chart, data), { x1: 0, y1: 0, x2: chart.w * 0.75, y2: chart.h * 0.75 });
}
function scaleItems(items, k) {
    const seg = (s) => (s.k === 'Z' ? s : s.k === 'C' ? { k: 'C', x1: s.x1 * k, y1: s.y1 * k, x2: s.x2 * k, y2: s.y2 * k, x: s.x * k, y: s.y * k } : { k: s.k, x: s.x * k, y: s.y * k });
    return items.map((one) => {
        const c = one.clip;
        const it = c ? { ...one, clip: { x1: c.x1 * k, y1: c.y1 * k, x2: c.x2 * k, y2: c.y2 * k } } : one;
        if (it.kind === 'path')
            return { ...it, segs: it.segs.map(seg), ...(it.stroke ? { stroke: { ...it.stroke, width: it.stroke.width * k } } : {}) };
        if (it.kind === 'text')
            return { ...it, x: it.x * k, y: it.y * k, size: it.size * k, widths: it.widths.map((w) => w * k), ...(it.stroke ? { stroke: it.stroke * k } : {}) };
        return { ...it, x: it.x * k, y: it.y * k, w: it.w * k, h: it.h * k };
    });
}
/** A chart drawn on a new canvas at a scale (PNG pictures). */
export function chartCanvas(chart, data, scale = 2) {
    const c = document.createElement('canvas');
    c.width = Math.round(chart.w * scale);
    c.height = Math.round(chart.h * scale);
    const ctx = c.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawChart(ctx, chart, data, chart.w, chart.h);
    return c;
}
