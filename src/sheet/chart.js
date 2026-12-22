// Charts of sheet data, as Excel makes them: scatter (x–y), line, column, bar, area, pie, combo
// (columns and lines, with a second value axis), histogram, box and whisker, bubble and radar.
// Three more chart levels of categories as PowerBI does: a Sankey chart, a treemap (drilled into a
// box at a time) and a decomposition tree (expanded a node at a time). In those, each series is a
// level whose labels are a column of categories, and every level shares one column of numbers,
// the weight of each row (levels.ts).
// Each series reads its numbers from cells, so the chart follows the sheet as it changes. A
// scatter series can carry a fitted line (with its equation and R²) and error bars, for kinetics,
// calibration curves and the like. Data in rows hidden by a filter is left out, as Excel does by
// default, so a filtered table charts only what shows.
import { formulaRefs, adjustFormula, renameSheetInFormula } from './formula';
import { colName, colOf, quoteSheet, keyOf, parseCellRef, MAX_ROWS } from './refs';
import { readsAsFormula, anyElement } from './isotopes';
import { isError } from './values';
/** New error bars that keep the Direction of the bars they take the place of. */
export function withDir(e, was) {
    return was?.dir ? { ...e, dir: was.dir } : e;
}
/** A title's runs as the one-line markup the title is edited as (k_{obs}; paragraphs joined by a space). */
export function titleMarkup(runs) {
    return runs.map((r) => (r.text === '\n' ? ' ' : r.sub ? `_{${r.text}}` : r.sup ? `^{${r.text}}` : r.text.replace(/([\\_^])/g, '\\$1'))).join('');
}
/**
 * The runs a title is drawn and saved with: its own (`runs`, read from a file) while the title is
 * still what they say; null once the title was changed here (it is then plain text with k_{obs}
 * markup, as typed).
 */
export function titleRunsOf(title, runs) {
    return title && runs?.length && titleMarkup(runs) === title ? runs : null;
}
/** Combo charts: how a series is drawn, and whether on the second axis. */
export const comboAs = (s, i) => s.as ?? (i === 0 ? 'column' : 'line');
export const onSecondAxis = (s, i) => s.secondary ?? i > 0;
/** Charts Excel keeps in its newer chart part (chartEx, Excel 2016 and later). */
export const isChartEx = (k) => k === 'histogram' || k === 'box';
/** Sankey charts, treemaps and decomposition trees: their series are levels of categories, and they have no axes. */
export const hasLevels = (k) => ['sankey', 'treemap', 'decomp'].includes(k);
/** Charts whose x values are numbers (an axis of values, not of categories). */
export const isXY = (k) => k === 'scatter' || k === 'bubble';
/** Charts that show outer category levels: not x-y charts, nor histograms and box and whisker charts (Excel saves those with none). */
export const showsLevels = (k) => !isXY(k) && !isChartEx(k);
/** Colour sets for series, the first as Excel's Office colours. */
export const CHART_PALETTES = {
    office: { name: 'Office', colors: ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e', '#636363', '#997300'] },
    safe: { name: 'Color-blind safe (Okabe–Ito)', colors: ['#0072b2', '#e69f00', '#009e73', '#d55e00', '#56b4e9', '#cc79a7', '#f0e442', '#000000'] },
    journal: { name: 'Black and grays (for print)', colors: ['#000000', '#555555', '#888888', '#bbbbbb', '#333333', '#777777'] },
    blues: { name: 'Blues', colors: ['#08306b', '#2171b5', '#6baed6', '#9ecae1', '#4292c6', '#c6dbef'] },
    warm: { name: 'Warm', colors: ['#b2182b', '#ef8a62', '#f4a582', '#d6604d', '#fddbc7', '#67001f'] },
    muted: { name: 'Muted', colors: ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'] },
};
export const MARKERS = ['circle', 'square', 'diamond', 'triangle', 'cross'];
export const CHART_NAMES = {
    scatter: 'Scatter (x–y)', line: 'Line', column: 'Column', bar: 'Bar', area: 'Area', pie: 'Pie',
    combo: 'Combo (columns and lines)', histogram: 'Histogram', box: 'Box and whisker', bubble: 'Bubble', radar: 'Radar',
    sankey: 'Sankey (flows)',
    treemap: 'Treemap',
    decomp: 'Decomposition tree',
};
let nextChartId = 1;
export function seenChartId(id) {
    if (id >= nextChartId)
        nextChartId = id + 1;
}
export const newChartId = () => nextChartId++;
/**
 * Do two charts chart the same cells the same way (so our own copy of a chart can stand in for Excel's)?
 * `fitOf` says which fits count as the same: by default only the same kind, but a chart read back from
 * Excel has Excel's trendline in place of a chemistry fit (xlsx-chart.ts excelFitKind).
 */
export function sameChartData(a, b, fitOf = (f) => f?.kind ?? '') {
    // a chart of levels goes to Excel as bars of the same cells (xlsx-chart.ts): Excel draws no
    // Sankey chart or decomposition tree, and can't drill into a treemap; its stand-in bars turned into
    // columns there leave it ours. Bars turned into columns (or columns into bars) in Excel chart the
    // same cells: our copy stays, with its fits, and takes Excel's direction (xlsx.ts withExcelEdits)
    const bars = (k) => k === 'bar' || k === 'column';
    const standsIn = (k, other) => hasLevels(k) && (bars(other) || hasLevels(other));
    const sameKind = a.kind === b.kind || (bars(a.kind) && bars(b.kind)) || standsIn(a.kind, b.kind) || standsIn(b.kind, a.kind);
    if (!sameKind || a.series.length !== b.series.length)
        return false;
    const norm = (t) => (t ?? '').replace(/^=/, '').replace(/'/g, '').toUpperCase();
    // (and the same category levels: an outer level added or taken away in Excel is Excel's edit)
    // (levels only where the kind shows them: an x-y chart, a histogram and a box and whisker chart have none)
    const levels = (c, s) => (showsLevels(c.kind) ? levelsInUse(s) : undefined);
    return a.series.every((s, i) => norm(s.y) === norm(b.series[i].y) && norm(s.x) === norm(b.series[i].x) && norm(s.size) === norm(b.series[i].size) && fitOf(s.fit) === fitOf(b.series[i].fit)
        && norm(levels(a, s)) === norm(levels(b, b.series[i])));
}
/**
 * A series' block of category levels (Series.xLevels) while its categories (`x`) are still the
 * block's last column or row, as outerLevelRefs uses it and the chart is saved with it; else none.
 */
function levelsInUse(s) {
    if (!s.xLevels || !s.x || unionParts(s.xLevels) || unionParts(s.x))
        return undefined;
    const one = (t) => {
        const r = formulaRefs(t.trim().startsWith('=') ? t.trim() : `=${t.trim()}`)[0];
        if (!r || r.broken)
            return null;
        const b = r.b ?? r.a;
        return { sheet: (r.sheet ?? '').toLowerCase(), r1: Math.min(r.a.row, b.row), c1: Math.min(r.a.col, b.col), r2: Math.max(r.a.row, b.row), c2: Math.max(r.a.col, b.col) };
    };
    const k = one(s.xLevels), x = one(s.x);
    if (!k || !x || k.sheet !== x.sheet)
        return undefined;
    const lastCol = k.c1 < k.c2 && x.c1 === k.c2 && x.c2 === k.c2 && x.r1 === k.r1 && x.r2 === k.r2;
    const lastRow = k.r1 < k.r2 && x.r1 === k.r2 && x.r2 === k.r2 && x.c1 === k.c1 && x.c2 === k.c2;
    return lastCol || lastRow ? s.xLevels : undefined;
}
/** A reference to a block of cells on a sheet, as a chart keeps it ("=Sheet1!$B$2:$B$9"). */
export function refText(sheet, r) {
    const a = `$${colName(r.c1)}$${r.r1 + 1}`, b = `$${colName(r.c2)}$${r.r2 + 1}`;
    return `=${quoteSheet(sheet)}!${a === b ? a : `${a}:${b}`}`;
}
/** The sheet and block a reference names (null when it doesn't read or names no sheet there is). */
export function readRef(wb, text, home) {
    if (!text?.trim())
        return null;
    const t = text.trim().startsWith('=') ? text.trim() : '=' + text.trim();
    let refs;
    try {
        refs = formulaRefs(t);
    }
    catch {
        return null;
    }
    const ref = refs[0];
    if (!ref || ref.broken)
        return null;
    const sheet = ref.sheet !== undefined ? wb.sheetNamed(ref.sheet) : home;
    if (!sheet)
        return null;
    const b = ref.b ?? ref.a;
    return { sheet, range: { r1: Math.min(ref.a.row, b.row), c1: Math.min(ref.a.col, b.col), r2: Math.max(ref.a.row, b.row), c2: Math.max(ref.a.col, b.col) } };
}
/**
 * The blocks of a union of references in brackets, =(Sheet1!$A$2:$A$3,Sheet1!$A$5:$A$6), as Excel
 * writes a series over cells that aren't next to each other; null when the text isn't one. Commas
 * and brackets inside a quoted sheet name ('Pivot (2)', 'Runs, 2024') are part of the name.
 */
export function unionParts(text) {
    const t = text?.trim().replace(/^=/, '').trim() ?? '';
    if (!t.startsWith('(') || !t.endsWith(')'))
        return null;
    const parts = [];
    let cur = '', quoted = false, depth = 0;
    for (let i = 1; i < t.length - 1; i++) {
        const ch = t[i];
        if (ch === "'")
            quoted = !quoted;
        else if (!quoted && ch === '(')
            depth++;
        else if (!quoted && ch === ')') {
            if (--depth < 0)
                return null;
        }
        if (ch === ',' && !quoted && depth === 0) {
            parts.push(cur.trim());
            cur = '';
        }
        else
            cur += ch;
    }
    if (quoted || depth)
        return null;
    parts.push(cur.trim());
    if (parts.length < 2 || !parts.every((p) => formulaRefs('=' + p).length === 1))
        return null;
    return parts;
}
/**
 * The most cells one reference of a chart reads: a whole column's (a series over a whole sheet with a far cell in use
 * would read billions).
 */
export const MAX_REF_CELLS = MAX_ROWS;
/**
 * The values of a reference in reading order, leaving out hidden rows and columns unless asked.
 * A union of blocks (see `unionParts`) gives each block's values in turn. At most MAX_REF_CELLS cells are read.
 */
export function refValues(wb, text, home, showHidden = false, leaveOut) {
    const parts = unionParts(text);
    if (parts) {
        const out = [];
        for (const part of parts) {
            const got = refValues(wb, part, home, showHidden, leaveOut);
            if (!got)
                return null;
            for (const v of got) {
                if (out.length >= MAX_REF_CELLS)
                    break;
                out.push(v);
            }
        }
        return out;
    }
    const got = readRef(wb, text, home);
    if (!got)
        return null;
    const { sheet: s, range: r } = got;
    const out = [];
    const r2 = Math.min(r.r2, Math.max(s.lastRow, r.r1)), c2 = Math.min(r.c2, Math.max(s.lastCol, r.c1));
    const out2 = leaveOut?.get(s);
    // (the cells looked at, hidden ones too, so a block of hidden columns is no way round the limit)
    let seen = 0;
    for (let row = r.r1; row <= r2 && seen < MAX_REF_CELLS; row++) {
        if ((!showHidden && s.hiddenRows.has(row)) || out2?.has(row)) {
            seen++;
            continue;
        }
        for (let col = r.c1; col <= c2 && seen < MAX_REF_CELLS; col++, seen++) {
            if (!showHidden && s.hiddenCols.has(col))
                continue;
            out.push(s.values.get(keyOf(row, col)) ?? null);
        }
    }
    return out;
}
/** Whether a series' name is a cell reference (starts with =) rather than text. */
export const nameIsRef = (s) => !!s.name?.startsWith('=') && !s.nameText;
const toNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
/** A cell as the label of a category (a number to 10 significant figures, an error or empty cell as ''). */
export function cellLabel(v) {
    if (v === null || isError(v))
        return '';
    return typeof v === 'number' ? String(Number(v.toPrecision(10))) : String(v);
}
/** The colours a chart gives series (or pie slices) without their own: its palette, or its file's theme's accents while none is picked here. */
export function chartPalette(chart) {
    if (chart.palette === undefined && chart.themePalette?.length)
        return chart.themePalette;
    return (CHART_PALETTES[chart.palette ?? 'office'] ?? CHART_PALETTES.office).colors;
}
/**
 * The references of a series' outer category levels (Series.xLevels), the next one out first: each
 * outer column of the block when `x` is its last column, each outer row when `x` is its last row;
 * null when it has none, or `x` no longer is the block's innermost level.
 */
export function outerLevelRefs(wb, s, home) {
    if (!s.xLevels || !s.x || unionParts(s.xLevels) || unionParts(s.x))
        return null;
    const block = readRef(wb, s.xLevels, home), inner = readRef(wb, s.x, home);
    if (!block || !inner || block.sheet !== inner.sheet)
        return null;
    const b = block.range, x = inner.range;
    const at = (r1, c1, r2, c2) => `=${quoteSheet(block.sheet.name)}!$${colName(c1)}$${r1 + 1}:$${colName(c2)}$${r2 + 1}`;
    const out = [];
    // (no more than MAX_OUTER_LEVELS, the next ones out first: a crafted block a million rows deep would build a reference for each)
    const last = (from, to) => Math.max(to, from - MAX_OUTER_LEVELS + 1);
    if (b.c1 < b.c2 && x.c1 === b.c2 && x.c2 === b.c2 && x.r1 === b.r1 && x.r2 === b.r2)
        for (let c = b.c2 - 1, end = last(c, b.c1); c >= end; c--)
            out.push(at(b.r1, c, b.r2, c));
    else if (b.r1 < b.r2 && x.r1 === b.r2 && x.r2 === b.r2 && x.c1 === b.c1 && x.c2 === b.c2)
        for (let r = b.r2 - 1, end = last(r, b.r1); r >= end; r--)
            out.push(at(r, b.c1, r, b.c2));
    return out.length ? out : null;
}
/** The most outer category levels a series shows (the ones nearest its categories). */
export const MAX_OUTER_LEVELS = 16;
/** The most outer category labels a series keeps, over all its levels. */
export const MAX_LEVEL_LABELS = 1_000_000;
/** The most characters of outer category labels written to a kept chart's cache, over all its levels (labels may share one long text). */
export const MAX_LEVEL_CHARS = 16_000_000;
/**
 * The labels of an outer category level (a reference), each a group's where it starts and '' where
 * the group before goes on (a blank cell), with the groups worked out over every row (or column),
 * before the hidden ones and those left out (`leaveOut`) are taken away: a group whose first row is
 * hidden is still that group, its label on its first row that is shown.
 */
function levelLabels(wb, f, home, showHidden = false, leaveOut) {
    const all = (refValues(wb, f, home, true) ?? []).map(cellLabel);
    const kept = refKept(wb, f, home, showHidden, leaveOut);
    if (!kept || kept.length !== all.length)
        return (refValues(wb, f, home, showHidden, leaveOut) ?? []).map(cellLabel);
    const out = [];
    // (the row each row's group starts on: -1 before any label)
    let group = -1, last = -2;
    all.forEach((t, i) => {
        if (t)
            group = i;
        if (!kept[i])
            return;
        out.push(group !== last && group >= 0 ? all[group] : '');
        last = group;
    });
    return out;
}
/** How many cells reading an outer level takes (levelLabels reads every row, hidden or not): its rows down to the sheet's last, by its columns. */
function levelCells(wb, f, home) {
    const got = readRef(wb, f, home);
    if (!got)
        return 0;
    const { sheet: s, range: r } = got;
    return (Math.min(r.r2, Math.max(s.lastRow, r.r1)) - r.r1 + 1) * (Math.min(r.c2, Math.max(s.lastCol, r.c1)) - r.c1 + 1);
}
/** For each value of a reference, read as refValues reads it with every cell shown, whether refValues keeps it (null: it doesn't read). */
function refKept(wb, text, home, showHidden = false, leaveOut) {
    const parts = unionParts(text);
    if (parts) {
        const out = [];
        for (const part of parts) {
            const got = refKept(wb, part, home, showHidden, leaveOut);
            if (!got)
                return null;
            out.push(...got);
        }
        return out;
    }
    const got = readRef(wb, text, home);
    if (!got)
        return null;
    const { sheet: s, range: r } = got;
    const out = [];
    const r2 = Math.min(r.r2, Math.max(s.lastRow, r.r1)), c2 = Math.min(r.c2, Math.max(s.lastCol, r.c1));
    const out2 = leaveOut?.get(s);
    for (let row = r.r1; row <= r2; row++) {
        const rowKept = (showHidden || !s.hiddenRows.has(row)) && !out2?.has(row);
        for (let col = r.c1; col <= c2; col++)
            out.push(rowKept && (showHidden || !s.hiddenCols.has(col)));
    }
    return out;
}
/** The series of a chart with their numbers read from the sheets. */
export function chartData(wb, home, chart, leaveOut) {
    const palette = chartPalette(chart);
    // (outer labels read for the whole chart, all its series together: MAX_LEVEL_LABELS)
    let budget = MAX_LEVEL_LABELS, chars = 0;
    return chart.series.map((s, i) => {
        const yv = refValues(wb, s.y, home, chart.showHidden, leaveOut) ?? [];
        const xv = s.x ? refValues(wb, s.x, home, chart.showHidden, leaveOut) ?? [] : null;
        const ys = yv.map(toNum);
        const xs = xv ? xv.map(toNum) : ys.map((_, j) => j + 1);
        const cats = xv ? xv.map(cellLabel) : ys.map((_, j) => String(j + 1));
        let name = s.name ?? '';
        if (nameIsRef(s))
            name = (refValues(wb, name, home, true) ?? []).map(cellLabel).join(' ');
        const d = { name: name || `Series ${i + 1}`, xs, cats, ys, color: s.color ?? s.themeColor ?? palette[i % palette.length], index: i };
        // (no more levels than leave MAX_LEVEL_LABELS labels in all: a block as wide as the sheet over
        // many categories would take up all memory; counted by the cells each level reads, every row,
        // hidden and filtered ones too, not only the categories shown)
        const refs = xv && cats.length && showsLevels(chart.kind) ? outerLevelRefs(wb, s, home) : null;
        const per = refs?.length ? Math.max(1, cats.length, levelCells(wb, refs[0], home)) : 1;
        // (levels past the budget are kept without their labels, as those past the characters' below)
        const room = Math.floor(budget / per);
        const outer = refs?.slice(0, MAX_OUTER_LEVELS);
        if (outer?.length)
            budget -= Math.min(room, outer.length) * per;
        // (nor more than MAX_LEVEL_CHARS characters in all: many cells of one long shared text would be
        // written out in full for each when the chart is saved; a level past it kept without its labels, so the
        // chart keeps its levels and saves them, only their text left out; and counted only when kept)
        if (outer?.length) {
            d.levels = outer.map((f, li) => {
                // (kept as an empty level, which draws and saves as a level with no labels: not a blank for each
                // category, which over many levels of a tall block would take the memory the budget keeps)
                if (li >= room)
                    return [];
                const v = levelLabels(wb, f, home, chart.showHidden, leaveOut);
                const row = cats.map((_, j) => v[j] ?? '');
                const n = row.reduce((t, x) => t + x.length, 0);
                if (chars + n > MAX_LEVEL_CHARS)
                    return [];
                chars += n;
                return row;
            });
        }
        if (chart.kind === 'bubble') {
            const sz = s.size ? (refValues(wb, s.size, home, chart.showHidden, leaveOut) ?? []).map(toNum) : [];
            d.sizes = ys.map((_, j) => (s.size ? sz[j] ?? NaN : 1));
        }
        const e = s.errors;
        if (e) {
            if (e.kind === 'cells') {
                const p = (refValues(wb, e.plus, home, chart.showHidden, leaveOut) ?? []).map(toNum);
                const m = e.minus ? (refValues(wb, e.minus, home, chart.showHidden, leaveOut) ?? []).map(toNum) : p;
                d.plus = ys.map((_, j) => p[j] ?? NaN);
                d.minus = ys.map((_, j) => m[j] ?? NaN);
            }
            else if (e.kind === 'stdev') {
                const ok = ys.filter(Number.isFinite);
                const mean = ok.reduce((a, b) => a + b, 0) / (ok.length || 1);
                const sd = ok.length > 1 ? Math.sqrt(ok.reduce((a, b) => a + (b - mean) ** 2, 0) / (ok.length - 1)) : 0;
                d.plus = ys.map(() => sd * (e.value ?? 1));
                d.minus = d.plus;
            }
            else {
                d.plus = ys.map((y) => (e.kind === 'percent' ? Math.abs(y) * (e.value ?? 5) / 100 : e.value ?? 1));
                d.minus = d.plus;
            }
            // bars one way only: none on the other side
            if (e.dir === 'plus')
                d.minus = ys.map(() => 0);
            else if (e.dir === 'minus')
                d.plus = ys.map(() => 0);
            if (e.dir)
                d.dir = e.dir;
        }
        return d;
    });
}
/**
 * A new chart of a block of cells, laid out as Excel lays one out: a header row names the series;
 * for a scatter chart the first column is x and each other column a series; for other charts a
 * first column of text gives the categories.
 */
export function chartFromRange(sheet, r, kind, keep) {
    if (hasLevels(kind))
        return levelChartOfRange(sheet, r, kind);
    const isNum = (row, col) => typeof sheet.value(row, col) === 'number';
    const isText = (row, col) => typeof sheet.value(row, col) === 'string' && sheet.value(row, col) !== '';
    const header = rangeHasHeader(sheet, r);
    const first = header ? r.r1 + 1 : r.r1;
    const textCats = r.c2 > r.c1 && !isNum(first, r.c1) && isText(first, r.c1);
    const firstIsX = r.c2 > r.c1 && (isXY(kind) || textCats) && kind !== 'histogram';
    const ref = (c1, rr1, rr2) => refText(sheet.name, { r1: rr1, c1, r2: rr2, c2: c1 });
    const series = [];
    // (the column of each series' numbers)
    const cols = [];
    // a bubble chart takes its columns in pairs: the heights, then the sizes
    const stride = kind === 'bubble' ? 2 : 1;
    for (let c = firstIsX || (kind === 'histogram' && textCats) ? r.c1 + 1 : r.c1; c <= r.c2; c += stride) {
        if (keep && !keep(c) && !(stride === 2 && c + 1 <= r.c2 && keep(c + 1)))
            continue;
        cols.push(c);
        series.push({
            ...(header ? { name: ref(c, r.r1, r.r1) } : {}),
            ...(firstIsX ? { x: ref(r.c1, first, r.r2) } : {}),
            y: ref(c, first, r.r2),
            ...(stride === 2 && c + 1 <= r.c2 ? { size: ref(c + 1, first, r.r2) } : {}),
        });
    }
    // a pie and a histogram chart one column of numbers
    if (kind === 'pie' || kind === 'histogram')
        series.splice(1);
    const xTitle = isXY(kind) && header && firstIsX ? String(sheet.value(r.r1, r.c1) ?? '') : undefined;
    const yCol = cols[0] ?? (firstIsX || (kind === 'histogram' && textCats) ? r.c1 + 1 : r.c1);
    const yTitle = isXY(kind) && header && series.length === 1 ? String(sheet.value(r.r1, yCol) ?? '') : undefined;
    return {
        id: nextChartId++,
        kind,
        ...(series.length === 1 && header && !isXY(kind) ? { title: String(sheet.value(r.r1, yCol) ?? '') } : {}),
        series,
        x: { ...(xTitle ? { title: xTitle } : {}), grid: false },
        y: { ...(yTitle ? { title: yTitle } : {}), grid: kind !== 'pie' },
        legend: (series.length > 1 && kind !== 'combo') || kind === 'pie' ? 'right' : kind === 'combo' && series.length > 1 ? 'bottom' : 'none',
        at: { row: r.r1, col: r.c2 + 2, dx: 0, dy: 0 },
        w: 480,
        h: 290,
    };
}
/** The most cells a chart made from a selection is drawn from (series times rows); more would take seconds and gigabytes. */
export const INSERT_CHART_CELLS = 1_000_000;
/**
 * A new chart of a block of cells for Insert, as `chartFromRange` makes it, but bounded: a block
 * larger than the cap (A1 and ZZ100000 selected, say) leaves out the series of its columns with
 * nothing in them, and null when what is left is still larger than the cap.
 */
export function boundedChartFromRange(sheet, r, kind, cap = INSERT_CHART_CELLS) {
    const area = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
    if (area <= cap)
        return chartFromRange(sheet, r, kind);
    // (a chart of levels takes every column as a level: nothing to leave out)
    if (hasLevels(kind))
        return null;
    const first = rangeHasHeader(sheet, r) ? r.r1 + 1 : r.r1;
    // the columns with something in their data rows: typed, drawn, spilled or a property column's
    // (formatting alone doesn't count, as Sheet.clipToValues counts it)
    const filled = new Set();
    for (const k of sheet.keysIn({ ...r, r1: first })) {
        const c = sheet.cells.get(k);
        if (c?.input || c?.structure)
            filled.add(colOf(k));
    }
    for (const sp of sheet.spills.values()) {
        if (sp.r1 > r.r2 || sp.r2 < first || sp.c1 > r.c2 || sp.c2 < r.c1)
            continue;
        for (let c = Math.max(sp.c1, r.c1); c <= Math.min(sp.c2, r.c2); c++)
            filled.add(c);
    }
    for (const [c, def] of sheet.colDefs) {
        if (c >= r.c1 && c <= r.c2 && Math.max(first, def.firstRow) <= Math.min(r.r2, sheet.lastDataRow))
            filled.add(c);
    }
    // (built from the filled columns alone, so a pie or histogram takes the first of them, and a
    // chart left with one series is titled as one made with one)
    const chart = chartFromRange(sheet, r, kind, (c) => filled.has(c));
    if (!chart.series.length || chart.series.length * (r.r2 - first + 1) > cap)
        return null;
    return chart;
}
/** Whether a block's first row names its series, as chartFromRange reads it. */
function rangeHasHeader(sheet, r) {
    const isNum = (row, col) => typeof sheet.value(row, col) === 'number';
    const isText = (row, col) => typeof sheet.value(row, col) === 'string' && sheet.value(row, col) !== '';
    if (r.r2 <= r.r1)
        return false;
    for (let c = r.c1; c <= r.c2; c++)
        if (isText(r.r1, c) && (isNum(r.r1 + 1, c) || c > r.c1))
            return true;
    return false;
}
/**
 * A chart of levels (Sankey chart, treemap or decomposition tree) of the rows `first` to `last`
 * of a sheet: a series for each column in `levels`, in that order, each sharing the column
 * `weights` as its numbers (null: every row weighs one). `header`, when set, is the row naming the
 * levels.
 */
export function levelChart(sheetName, header, first, last, levels, weights, kind = 'sankey') {
    const column = (c, from = first, to = last) => refText(sheetName, { r1: from, c1: c, r2: to, c2: c });
    const y = column(weights ?? levels[0]);
    const series = levels.map((c) => (header === null ? { x: column(c), y } : { name: column(c, header, header), x: column(c), y }));
    const rightmost = levels.reduce((m, c) => Math.max(m, c), weights ?? 0);
    return {
        id: nextChartId++, kind, series,
        x: { grid: false }, y: { grid: false }, legend: 'none',
        at: { row: header ?? first, col: rightmost + 2, dx: 0, dy: 0 }, w: 560, h: 340,
    };
}
/**
 * A chart of levels of a block of cells. A top row all of text names the levels. The rightmost
 * column of numbers weighs the rows (with none, or only the one column, every row weighs one), and
 * each other column is a level, left to right (even one of numbers, ring sizes say).
 */
function levelChartOfRange(sheet, r, kind) {
    const cols = Array.from({ length: r.c2 - r.c1 + 1 }, (_, i) => r.c1 + i);
    const isName = (c) => { const v = sheet.value(r.r1, c); return typeof v === 'string' && v !== ''; };
    const header = r.r2 > r.r1 && cols.every(isName) ? r.r1 : null;
    const first = header === null ? r.r1 : r.r1 + 1;
    const numeric = cols.filter((c) => columnIsNumbers(sheet, c, first, r.r2));
    const weights = cols.length > 1 && numeric.length ? numeric[numeric.length - 1] : null;
    const chart = levelChart(sheet.name, header, first, r.r2, cols.filter((c) => c !== weights), weights, kind);
    return { ...chart, at: { row: r.r1, col: r.c2 + 2, dx: 0, dy: 0 } };
}
/** A chart with every formula reference passed through a change (rows inserted, a sheet renamed). */
export function mapChartRefs(c, fn) {
    const m = (t) => (t && t.startsWith('=') ? fn(t) : t);
    return {
        ...c,
        series: c.series.map((s) => ({
            ...s,
            ...(s.name !== undefined ? { name: s.nameText ? s.name : m(s.name) } : {}),
            x: m(s.x),
            ...(s.xLevels ? { xLevels: m(s.xLevels) } : {}),
            y: m(s.y),
            ...(s.size ? { size: m(s.size) } : {}),
            ...(s.errors ? { errors: { ...s.errors, plus: m(s.errors.plus), minus: m(s.errors.minus) } } : {}),
        })),
    };
}
export const adjustChart = (c, home, ch) => mapChartRefs(c, (f) => adjustFormula(f, home, ch));
export const renameInChart = (c, from, to) => mapChartRefs(c, (f) => renameSheetInFormula(f, from, to));
// ---------------------------------------------------------------- axes
/** Ticks for an axis: a "nice" step (1, 2 or 5 × a power of ten) giving about `want` gaps. */
export function niceTicks(lo, hi, want = 5, step) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        lo = 0;
        hi = 1;
    }
    if (lo === hi) {
        const d = lo === 0 ? 1 : Math.abs(lo) * 0.1;
        lo -= d;
        hi += d;
    }
    if (lo > hi)
        [lo, hi] = [hi, lo];
    let s = step;
    if (!s || s <= 0) {
        const raw = (hi - lo) / want;
        const p = Math.pow(10, Math.floor(Math.log10(raw)));
        const f = raw / p;
        s = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    }
    const min = Math.floor(lo / s + 1e-9) * s, max = Math.ceil(hi / s - 1e-9) * s;
    const ticks = [];
    for (let v = min, i = 0; v <= max + s * 1e-9 && i < 1000; v = min + ++i * s)
        ticks.push(Number(v.toPrecision(12)));
    return { min, max, step: s, ticks };
}
/** Ticks for a log axis: the powers of ten covering the range. */
export function logTicks(lo, hi) {
    // (a cell can hold Infinity: the range is that of the numbers there are, so an end that is not a number takes the other's value)
    const ok = (x) => Number.isFinite(x) && x > 0;
    if (!ok(hi))
        hi = ok(lo) ? lo : 10;
    if (!ok(lo))
        lo = hi;
    const a = Math.floor(Math.log10(Math.max(lo, 1e-300))), b = Math.ceil(Math.log10(hi));
    // a very wide range (1e-300 to 1e300) is labeled at every few powers, not at hundreds of them
    const step = Math.max(1, Math.ceil((Math.max(b, a + 1) - a) / 30));
    const ticks = [];
    for (let e = a; e < Math.max(b, a + 1) + step; e += step) {
        ticks.push(Math.pow(10, Math.min(e, 308)));
        if (e >= Math.max(b, a + 1))
            break;
    }
    return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}
/** Is a range of cells all numbers (for picking a scatter chart)? */
export function columnIsNumbers(sheet, col, r1, r2) {
    let any = false;
    for (let r = r1; r <= r2; r++) {
        const v = sheet.value(r, col);
        if (v === null || v === '')
            continue;
        if (typeof v !== 'number')
            return false;
        any = true;
    }
    return any;
}
/** Is every piece of a title bold (or italic)? (A title made here as markup has none.) */
export function titleIs(t, look) {
    const runs = titleRunsOf(t.title, t.titleRuns)?.filter((r) => r.text !== '\n' && r.text.trim());
    return !!runs?.length && runs.every((r) => r[look]);
}
/**
 * A title made bold or italic, or not, all through (the Chart Titles window's Bold and Italic, as
 * Excel's Font for a title): its runs (its own, or read from its markup by `parse`) with the look
 * set on each; the title's markup is then written from those runs, so the two stay in step. A
 * title left as it was comes back unchanged.
 */
export function titleWithLook(t, look, parse) {
    if (!t.title)
        return t;
    if (titleIs(t, 'bold') === look.bold && titleIs(t, 'italic') === look.italic)
        return t;
    const base = titleRunsOf(t.title, t.titleRuns) ?? parse(t.title);
    const runs = base.map((r) => {
        if (r.text === '\n')
            return r;
        const { bold: _b, italic: _i, ...rest } = r;
        return { ...rest, ...(look.bold ? { bold: true } : {}), ...(look.italic ? { italic: true } : {}) };
    });
    // nothing left that the markup can't say: plain markup again
    if (!runs.some((r) => r.text === '\n' || r.bold || r.italic || r.underline))
        return { title: titleMarkup(runs), titleRuns: undefined };
    return { title: titleMarkup(runs), titleRuns: runs };
}
/**
 * A title from the Titles window: as it was (with its looks from the file) when the words are
 * the same, spaces at the ends aside; else the words typed, without the old looks.
 */
export function retitle(was, typed) {
    if (typed.trim() === (was.title ?? '').trim())
        return { title: was.title, titleRuns: was.titleRuns };
    return { title: typed.trim() || undefined, titleRuns: undefined };
}
/**
 * Whether a series name typed in Add Series means a cell (=B2, $C$10, A1, Sheet2!C10) rather than
 * the name itself. C10, CO2 and B2 are both: such text is a cell only when written with = or $ or a
 * sheet's name, when it can't be read as a chemical formula (any element counts, T and Tc too), or
 * when that cell has something in it (`filled`, by 0-based row and column); otherwise it is the
 * name as typed.
 */
export function seriesNameIsCell(text, filled, sheetExists = () => true) {
    const t = text.trim();
    const bare = t.replace(/^=/, '');
    // (on another sheet: Sheet2!C10, 'My Data'!$C$10; "Run 1!B2" with no sheet Run 1 is a name)
    const other = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(bare);
    // (written with =, it is a reference even to a sheet not there: #REF!, as in Excel)
    if (other)
        return !!parseCellRef(other[3]) && (t.startsWith('=') || sheetExists(other[1] !== undefined ? other[1].replace(/''/g, "'") : other[2]));
    const ref = parseCellRef(bare);
    if (!ref)
        return false;
    if (t.startsWith('=') || bare.includes('$') || !readsAsFormula(bare, anyElement))
        return true;
    return filled(ref.row, ref.col);
}
/** Whether a cell has something in it for Add Series: a structure, a value, or a formula (even one that gives "" for now, or a property column's). */
export function seriesCellFilled(sheet, row, col) {
    return !!sheet.cell(row, col)?.structure || !!sheet.effectiveInput(row, col) || (sheet.value(row, col) ?? '') !== '';
}
