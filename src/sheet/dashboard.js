// Dashboards: a sheet of tiles (charts, headline numbers, tables, slicers, galleries of
// structures, notes) laid out on a grid and fed by the workbook's tables. Clicking values in a
// slicer filters every tile fed by the same table, as PowerBI's slicers do. Clicking a chart's
// bar, slice, Sankey node or band, treemap box or decomposition tree node filters them the same
// way, and the chart clicked shows what it picked. The cells themselves never change.
import { inRange } from './refs';
import { isError } from './values';
import { readRef, refText, mapChartRefs, levelChart, cellLabel, unionParts, isXY, chartData } from './chart';
import { adjustFormula, renameSheetInFormula } from './formula';
export const AGGREGATE_NAMES = {
    count: 'Number of rows', countValues: 'Number of values', sum: 'Sum', average: 'Average', median: 'Median', min: 'Smallest', max: 'Largest', stdev: 'Standard deviation', distinct: 'Number of different values',
};
/** At most this many cards in a Structure Gallery unless its settings say otherwise (a card and a picture each). */
export const GALLERY_CARDS = 200;
export const TILE_NAMES = {
    chart: 'Chart', kpi: 'Headline number', table: 'Table', slicer: 'Slicer (filter buttons)', gallery: 'Structure gallery', text: 'Text',
};
export const newDashboard = () => ({ tiles: [], cols: 12, rowH: 60, gap: 10 });
let nextTileId = 1;
export function seenTileId(id) { if (id >= nextTileId)
    nextTileId = id + 1; }
export const newTileId = () => nextTileId++;
/** The cells a source names; null when its table or sheet has gone. */
export function resolveSource(wb, src) {
    if (!src)
        return null;
    let sheet, range, totals = false;
    // a table without a header row: its names are its own (from its file, or Column1, Column2…)
    let own = null;
    if (src.table) {
        for (const s of wb.sheets) {
            const t = s.tables.find((x) => x.name.toLowerCase() === src.table.toLowerCase());
            if (t) {
                sheet = s;
                range = t.range;
                totals = !!t.totals;
                if (!t.header)
                    own = (t.columns ?? []).map((x) => x.name);
                break;
            }
        }
    }
    if (!sheet && src.range) {
        const got = readRef(wb, src.range, wb.sheet);
        if (got) {
            sheet = got.sheet;
            // a whole-column or overlong block stops at the last row in use
            range = { ...got.range, r2: Math.min(got.range.r2, Math.max(got.range.r1, got.sheet.lastRow, got.sheet.lastDataRow)) };
        }
    }
    if (!sheet || !range)
        return null;
    const seen = new Map();
    const names = [];
    for (let c = range.c1; c <= range.c2; c++) {
        let n = (own ? own[c - range.c1]?.trim() : sheet.shownText(range.r1, c).trim()) || `Column${c - range.c1 + 1}`;
        const k = n.toLowerCase();
        const count = seen.get(k) ?? 0;
        seen.set(k, count + 1);
        if (count)
            n = `${n}${count + 1}`;
        names.push(n);
    }
    const rows = [];
    const first = own ? range.r1 : range.r1 + 1;
    for (let r = first; r <= range.r2 - (totals ? 1 : 0); r++)
        rows.push(r);
    return { sheet, range, names, rows, header: own ? null : range.r1, first };
}
/** A range's text with no = and no $ in its cells (a sheet's name keeps its own $: 'Costs ($)'!A1:B2). */
const plainRange = (range) => {
    const text = range.replace(/^=/, '');
    const bang = text.lastIndexOf('!');
    return text.slice(0, bang + 1) + text.slice(bang + 1).replace(/\$/g, '');
};
export const sourceKey = (src) => (src?.table ? `t:${src.table.toLowerCase()}` : `r:${plainRange(src?.range ?? '').toUpperCase()}`);
export const sourceName = (src) => src?.table ?? plainRange(src?.range ?? '');
/** A column of a source by name (any case), else by its letter position (1-based number). */
export function columnOf(res, name) {
    if (!name)
        return null;
    const i = res.names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
    return i >= 0 ? res.range.c1 + i : null;
}
/** How a value shows on a slicer button (empty cells as "(blank)"). */
export function slicerText(v) {
    if (v === null || v === '')
        return '(blank)';
    if (isError(v))
        return String(v.code ?? v);
    if (typeof v === 'number')
        return String(Number(v.toPrecision(12)));
    return String(v);
}
/** The different values in a column of a source, in sheet order (numbers sorted when all are numbers). */
export function distinctValues(wb, src, column) {
    const res = resolveSource(wb, src);
    const col = res ? columnOf(res, column) : null;
    if (!res || col === null)
        return [];
    const seen = new Map();
    for (const r of res.rows) {
        const v = res.sheet.value(r, col);
        const t = slicerText(v);
        if (!seen.has(t))
            seen.set(t, v);
    }
    const list = [...seen];
    if (list.every(([, v]) => typeof v === 'number'))
        list.sort((a, b) => a[1] - b[1]);
    return list.map(([t]) => t);
}
/**
 * The rows each slicer leaves out: by sheet, then row. Slicers on one source combine (a row must
 * pass them all), and the rows they leave out are left out of every tile reading those cells.
 */
export function slicerMask(wb, d) {
    const out = new Map();
    for (const t of d.tiles) {
        if (t.kind !== 'slicer' || !t.selected?.length)
            continue;
        const res = resolveSource(wb, t.source);
        const col = res ? columnOf(res, t.column) : null;
        if (!res || col === null)
            continue;
        const keep = new Set(t.selected);
        let set = out.get(res.sheet);
        if (!set)
            out.set(res.sheet, (set = new Set()));
        for (const r of res.rows)
            if (!keep.has(slicerText(res.sheet.value(r, col))))
                set.add(r);
    }
    return out;
}
/**
 * The rows the charts' picks leave out: a row is out when its category at a picked level isn't
 * the one picked (a level's categories are the cells its series takes its labels from). Chart
 * `except` is skipped (it draws its own pick as a highlight instead); `only`, when given, is the
 * one chart whose pick counts.
 */
export function chartPickMask(wb, d, except, only) {
    const out = new Map();
    const counts = (t) => t.kind === 'chart' && !!t.pick?.length && t.id !== except && (only === undefined || t.id === only);
    for (const t of d.tiles.filter(counts)) {
        for (const { level, value } of t.pick) {
            const labels = pickLabels(t, level);
            // (a union of blocks, a PivotChart's labels over a Tabular report, block by block)
            for (const part of labels ? unionParts(labels) ?? [labels] : []) {
                const at = readRef(wb, part, wb.sheet);
                if (!at)
                    continue;
                const rows = out.get(at.sheet) ?? new Set();
                out.set(at.sheet, rows);
                const end = Math.min(at.range.r2, Math.max(at.range.r1, at.sheet.lastRow));
                for (let r = at.range.r1; r <= end; r++)
                    if (cellLabel(at.sheet.value(r, at.range.c1)) !== value)
                        rows.add(r);
            }
        }
    }
    return out;
}
/**
 * The cells a chart's categories at a level come from: that level's series' labels, else those of
 * the first series with labels; undefined for a chart over 1, 2, 3… (no label column).
 */
function pickLabels(t, level) {
    return t.chart.series[level]?.x ?? t.chart.series.find((s) => s.x)?.x;
}
/**
 * Can a pick on a chart filter the other tiles: has each level picked a column of labels to match
 * rows by? A chart over 1, 2, 3… has none, so a bar of it stands for no row.
 */
export function pickCanFilter(t, pick) {
    return pick.every(({ level }) => !!pickLabels(t, level));
}
/**
 * The name of the column a chart's labels come from: the header cell over them, or, in a table
 * without a header row, the table's own name for the column (its first row is a record).
 */
export function labelsName(wb, ref) {
    const at = ref ? readRef(wb, unionParts(ref)?.[0] ?? ref, wb.sheet) : null;
    if (!at)
        return '';
    const t = at.sheet.tables.find((x) => !x.header && x.range.r1 === at.range.r1 && at.range.c1 >= x.range.c1 && at.range.c1 <= x.range.c2);
    if (t)
        return t.columns?.[at.range.c1 - t.range.c1]?.name ?? `Column${at.range.c1 - t.range.c1 + 1}`;
    return at.range.r1 > 0 ? at.sheet.shownText(at.range.r1 - 1, at.range.c1) : '';
}
/** Every row left out by any of several masks. */
export function unionMasks(...masks) {
    const out = new Map();
    for (const mask of masks) {
        for (const [sheet, rows] of mask)
            out.set(sheet, new Set([...(out.get(sheet) ?? []), ...rows]));
    }
    return out;
}
/** The rows a tile leaves out (or, with no tile, the whole dashboard): the slicers', and every other chart's pick. */
export function tileMask(wb, d, tile) {
    return unionMasks(slicerMask(wb, d), chartPickMask(wb, d, tile));
}
/** Is anything filtering the dashboard: a slicer with buttons on, or a chart with a pick? */
export function hasFilters(d) {
    return d.tiles.some((t) => (t.kind === 'slicer' ? !!t.selected?.length : t.kind === 'chart' && !!t.pick?.length));
}
/** The dashboard with no slicer buttons on and no chart picks. */
export function withoutFilters(d) {
    const clear = (t) => {
        if (t.kind === 'slicer' && t.selected)
            return { ...t, selected: undefined };
        if (t.kind === 'chart' && t.pick)
            return { ...t, pick: undefined };
        return t;
    };
    return { ...d, tiles: d.tiles.map(clear) };
}
/** A chart's pick in words, given the names of its levels: "Ring: Aromatic → Size: 6-membered". */
export function describePick(t, levelNames) {
    const say = ({ level, value }) => (levelNames[level] ? `${levelNames[level]}: ${value}` : value);
    return (t.pick ?? []).map(say).join(' → ');
}
/** The rows of a source a tile shows, with the slicers applied. */
export function shownRows(res, mask) {
    const m = mask.get(res.sheet);
    return m ? res.rows.filter((r) => !m.has(r)) : res.rows;
}
/** A headline number: an aggregate of a column over the rows the slicers leave, or a formula. */
/** A headline number's automatic name: its statistic and column ("Average of Score"); a count of rows names no column, as it counts the rows whatever the column. */
export const kpiName = (t) => `${AGGREGATE_NAMES[t.agg]}${t.column && t.agg !== 'count' ? ` of ${t.column}` : ''}`;
export function kpiValue(wb, t, mask) {
    if (t.formula?.trim())
        return wb.formulaAt(wb.sheet, t.formula, { row: 0, col: 0 }, 0, 0);
    const res = resolveSource(wb, t.source);
    if (!res)
        return null;
    const rows = shownRows(res, mask);
    if (t.agg === 'count')
        return rows.length;
    const col = columnOf(res, t.column);
    if (col === null)
        return null;
    const vals = rows.map((r) => res.sheet.value(r, col));
    return aggregate(t.agg, vals);
}
export function aggregate(agg, vals) {
    const nums = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
    switch (agg) {
        case 'count': return vals.length;
        case 'countValues': return vals.filter((v) => v !== null && v !== '').length;
        case 'distinct': return new Set(vals.filter((v) => v !== null && v !== '').map(slicerText)).size;
        case 'sum': return nums.reduce((a, b) => a + b, 0);
        case 'average': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
        case 'min': return nums.length ? nums.reduce((a, b) => (b < a ? b : a)) : null;
        case 'max': return nums.length ? nums.reduce((a, b) => (b > a ? b : a)) : null;
        case 'median': {
            if (!nums.length)
                return null;
            const s = [...nums].sort((a, b) => a - b), m = s.length >> 1;
            return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
        }
        case 'stdev': {
            if (nums.length < 2)
                return null;
            const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
            return Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1));
        }
    }
}
/**
 * What a chart tile shows: its chart's data with the rows `rowsOut` leaves out taken away (the
 * slicers' and the other charts' picks, tileMask) and rows of the same label combined as the tile
 * groups them. The tile on the dashboard, its pictures (Copy, Save as Picture) and its settings
 * panel all read it from here.
 */
export function tileChartData(wb, chart, group, rowsOut) {
    return groupSeries(chartData(wb, wb.sheet, chart, rowsOut), chart.kind, group);
}
/**
 * Series with rows of the same label combined (bars per catalyst, not per run). Labels keep the
 * order they first appear in; with an average or median, the error bars become the standard
 * deviation of each group when the chart has error bars. Scatter charts are left as they are.
 */
export function groupSeries(data, kind, agg) {
    // (x-y charts plot each row at its x: nothing to combine, and a bubble's size goes with its row)
    if (!agg || isXY(kind))
        return data;
    return data.map((d) => {
        const order = [];
        const groups = new Map();
        d.cats.forEach((c, j) => {
            let g = groups.get(c);
            if (!g) {
                groups.set(c, (g = []));
                order.push(c);
            }
            g.push(d.ys[j]);
        });
        const ys = order.map((c) => {
            const v = aggregate(agg, groups.get(c).map((y) => (Number.isFinite(y) ? y : null)));
            return typeof v === 'number' ? v : NaN;
        });
        // (the outer category levels were the rows' own: the groups have none)
        const out = { ...d, cats: order, xs: order.map((_, j) => j + 1), ys, plus: undefined, minus: undefined, levels: undefined };
        if (d.plus && (agg === 'average' || agg === 'median')) {
            const sds = order.map((c) => {
                const sd = aggregate('stdev', groups.get(c).map((y) => (Number.isFinite(y) ? y : null)));
                return typeof sd === 'number' ? sd : 0;
            });
            // (bars one way only stay so: none on the other side)
            out.plus = d.dir === 'minus' ? sds.map(() => 0) : sds;
            out.minus = d.dir === 'plus' ? sds.map(() => 0) : sds;
        }
        return out;
    });
}
/** True when a chart's labels repeat (so combining rows would help). */
export const labelsRepeat = (data) => data.some((d) => new Set(d.cats).size < d.cats.length);
/** A chart of columns of a source: x (or labels) and one or more value columns. */
export function chartOfColumns(res, kind, x, ys, id) {
    const ref = (col, r1, r2) => refText(res.sheet.name, { r1, c1: col, r2, c2: col });
    const first = res.first, last = Math.max(first, res.rows[res.rows.length - 1] ?? first);
    const xc = columnOf(res, x);
    const series = ys.map((name) => columnOf(res, name)).filter((c) => c !== null).map((c) => ({
        // (a table without a header row has no cell holding the name: the name itself)
        name: res.header === null ? res.names[c - res.range.c1] : ref(c, res.header, res.header),
        ...(xc !== null ? { x: ref(xc, first, last) } : {}),
        y: ref(c, first, last),
    }));
    return {
        id, kind, series,
        x: { ...(kind === 'scatter' && x ? { title: x } : {}), grid: false },
        y: { ...(series.length === 1 && kind === 'scatter' ? { title: ys[0] } : {}), grid: kind !== 'pie' },
        legend: series.length > 1 || kind === 'pie' ? 'right' : 'none',
        ...(series.length === 1 && kind !== 'scatter' ? { title: ys[0] } : {}),
        at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 480, h: 290,
    };
}
/**
 * A chart of levels (Sankey chart, treemap or decomposition tree) of a source: the columns named
 * in `levels`, in that order, weighed by the column named `weights` (unset: every row weighs one).
 */
export function levelChartOfSource(res, levels, weights, id, kind = 'sankey') {
    const first = res.first;
    const last = Math.max(first, res.rows.at(-1) ?? first);
    const cols = levels.flatMap((name) => { const c = columnOf(res, name); return c === null ? [] : [c]; });
    const chart = levelChart(res.sheet.name, res.header, first, last, cols, columnOf(res, weights), kind);
    return { ...chart, id, w: 480, h: 290 };
}
// ---------------------------------------------------------------- keeping references right
function mapRefs(d, fn) {
    const src = (s) => (s?.range ? { ...s, range: fn(s.range.startsWith('=') ? s.range : '=' + s.range) } : s);
    return {
        ...d,
        tiles: d.tiles.map((t) => {
            switch (t.kind) {
                case 'chart': return { ...t, chart: mapChartRefs(t.chart, fn) };
                case 'kpi': return { ...t, source: src(t.source), ...(t.formula ? { formula: fn(t.formula.startsWith('=') ? t.formula : '=' + t.formula) } : {}) };
                case 'table':
                case 'slicer':
                case 'gallery': return { ...t, source: src(t.source) };
                default: return t;
            }
        }),
    };
}
export const mapDashboardRefs = mapRefs;
/**
 * A table renamed: the tiles that read it follow (a tile's source names its table; left behind, the
 * tile would show nothing and its slicers would stop filtering the other tiles). `names` maps the
 * old name, in lower case, to the new one. The same object comes back when no tile reads one.
 */
export function renameTableInDashboard(d, names) {
    let changed = false;
    const tiles = d.tiles.map((t) => {
        if (t.kind === 'text' || t.kind === 'chart' || !t.source?.table)
            return t;
        const to = names.get(t.source.table.toLowerCase());
        if (to === undefined || to === t.source.table)
            return t;
        changed = true;
        return { ...t, source: { ...t.source, table: to } };
    });
    return changed ? { ...d, tiles } : d;
}
export const adjustDashboard = (d, home, ch) => mapRefs(d, (f) => adjustFormula(f, home, ch));
export const renameInDashboard = (d, from, to) => mapRefs(d, (f) => renameSheetInFormula(f, from, to));
/** Is a cell inside a source (so a click on the sheet could find the tiles it feeds)? */
export const sourceHas = (res, s, r, c) => res.sheet === s && inRange(res.range, r, c);
/** A free place on the grid for a new tile of a size: the first row it fits in, left to right. */
export function freeSpot(d, w, h) {
    const taken = (x, y) => d.tiles.some((t) => x < t.x + t.w && t.x < x + w && y < t.y + t.h && t.y < y + h);
    for (let y = 0; y < 500; y++)
        for (let x = 0; x + w <= d.cols; x++)
            if (!taken(x, y))
                return { x, y };
    return { x: 0, y: Math.max(0, ...d.tiles.map((t) => t.y + t.h)) };
}
