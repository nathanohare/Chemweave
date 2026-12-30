// A dashboard sheet as Excel sees it. Excel has no tiles or slicers like ours, so the sheet is
// saved as a stand-in that still reads well there: each chart tile becomes an Excel chart in the
// same place, and headline numbers, tables, slicers, galleries and text become cells (the values
// as they show now, with the slicers applied). The dashboard itself is kept in our own part of the
// file and comes back whole when the file is opened here.

import { Workbook, Sheet, CellStyle } from '../sheet/workbook';
import type { Range } from '../sheet/refs';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../sheet/layout';
import { formatValue, holdsDate, DAYS_1900_TO_1904 } from '../sheet/numfmt';
import { isError, type Value } from '../sheet/values';
import { textInput } from './xlsx';
import { Chart, Series, SeriesData, chartData, refText, isXY } from '../sheet/chart';
import {
  Dashboard, Tile, groupSeries, tileMask, kpiValue, kpiName, resolveSource, shownRows, columnOf, sourceName, slicerWords,
} from '../sheet/dashboard';
import { textSize, tileGrid } from '../sheet/tile-sizes';
import { maxOf } from './min-max';

/** How wide the dashboard is laid out for Excel, in pixels (about a laptop screen). */
export const EXCEL_DASH_WIDTH = 1200;

/** A tile's box in pixels on a page EXCEL_DASH_WIDTH wide. */
export function tileBox(d: Dashboard, t: Tile, width = EXCEL_DASH_WIDTH): { x: number; y: number; w: number; h: number } {
  const { colW, rowH, gap } = tileGrid(d, width);
  return {
    x: gap + t.x * (colW + gap),
    y: gap + t.y * (rowH + gap),
    w: t.w * colW + (t.w - 1) * gap,
    h: t.h * rowH + (t.h - 1) * gap,
  };
}

/** Text written so it is never read as a formula, a number, a date or an error (as typed with an apostrophe first: coordinators #767). */
const asText = (s: string) => textInput(s);

/** How a chart's copy of a cell's number has it in the file: a date counted from 1904 in a workbook counting from there, as its cell has it (they are held here counting from 1900). */
export const datesAsFiled = (book: Workbook) => (book.date1904 ? (v: Value, s: Sheet, r: number, c: number): Value => (typeof v === 'number' && holdsDate(s.styleAt(r, c)?.numFmt, v) ? v - DAYS_1900_TO_1904 : v) : undefined);

/** A number format with a unit after the number, in each of its sections for numbers (positive; negative; zero), not the one for text. */
export function withUnit(code: string, unit: string): string {
  const parts: string[] = [];
  let from = 0;
  for (let i = 0; i <= code.length; i++) {
    const ch = code[i];
    // (a ; in quotes, in brackets or after a backslash, _ or * is a character of the format)
    if (ch === '"' || ch === '[') { const end = code.indexOf(ch === '"' ? '"' : ']', i + 1); i = end < 0 ? code.length - 1 : end; }
    else if (ch === '\\' || ch === '_' || ch === '*') i++;
    else if (ch === ';' || i === code.length) { parts.push(code.slice(from, i)); from = i + 1; }
  }
  if (from <= code.length && parts.join(';').length < code.length) parts.push(code.slice(from));
  const tail = `"${unit.replace(/"/g, '')}"`;
  // (a section left empty shows nothing for its numbers, and stays so)
  return parts.map((p, i) => (i < 3 && (p || parts.length === 1) && !/@/.test(p.replace(/"[^"]*"|\\./g, '')) ? p + tail : p)).join(';');
}

/** The sheet Excel is given for a dashboard (not part of the workbook: only written out). */
export function dashboardStandIn(book: Workbook, s: Sheet): { sheet: Sheet; data: Map<number, SeriesData[]> } {
  const d = s.dashboard!;
  const tmp = new Workbook([s.name]);
  const out = tmp.sheet;
  // the rows showing now, with the slicers and every chart's pick applied
  const mask = tileMask(book, d, undefined, s);
  const charts: Chart[] = [];
  /** What each chart shows, as worked out here (the stand-in's cells aren't in the workbook). */
  const data = new Map<number, SeriesData[]>();
  /** Chart numbers go in last, so cells of other tiles win where they meet. */
  const later: (() => void)[] = [];
  const merges: Range[] = [];
  const cellAt = (px: number, size: number) => Math.max(0, Math.floor(px / size));
  // the first column right of every tile: a chart's numbers that don't fit under it go there, each
  // chart's in columns of its own, so they never run into another tile's cells
  let spare = 0;
  /** The columns a table's or a gallery's tile shows, by name. */
  const tileColumns = (t: Extract<Tile, { kind: 'table' | 'gallery' }>): string[] => (t.kind === 'gallery' ? [t.structure, ...(t.labels ?? [])] : t.columns?.length ? t.columns : resolveSource(book, t.source, s)?.names ?? []);
  /** How many columns a tile's cells have: up to the next tile to its right beside it, else as many as it needs. */
  const wide = (t: Tile): number => {
    const b = tileBox(d, t), c0 = cellAt(b.x, DEFAULT_COL_W), r1 = cellAt(b.y, DEFAULT_ROW_H), r2 = cellAt(b.y + b.h, DEFAULT_ROW_H);
    let end = Infinity;
    for (const u of d.tiles) {
      const o = tileBox(d, u), c = cellAt(o.x, DEFAULT_COL_W);
      if (u !== t && c > c0 && cellAt(o.y, DEFAULT_ROW_H) < r2 && cellAt(o.y + o.h, DEFAULT_ROW_H) > r1) end = Math.min(end, c);
    }
    return Math.max(1, end - c0);
  };
  for (const t of d.tiles) {
    const b = tileBox(d, t);
    spare = Math.max(spare, cellAt(b.x + b.w, DEFAULT_COL_W) + 2);
    // (past every column of a table with nothing beside it)
    if (t.kind === 'table' || t.kind === 'gallery') spare = Math.max(spare, cellAt(b.x, DEFAULT_COL_W) + Math.min(wide(t), tileColumns(t).length) + 1);
  }
  tmp.build(() => {
    const put = (r: number, c: number, text: string | number, style?: CellStyle) => {
      if (out.cell(r, c)?.input) return; // tiles that overlap in cells: the first one wins
      out.setCell(r, c, { input: typeof text === 'number' ? String(text) : asText(text), style });
    };
    for (const t of d.tiles) {
      const b = tileBox(d, t);
      const r0 = cellAt(b.y, DEFAULT_ROW_H), c0 = cellAt(b.x, DEFAULT_COL_W);
      const rows = Math.max(1, Math.floor(b.h / DEFAULT_ROW_H));
      const title = (text: string) => { if (text) put(r0, c0, text, { bold: true, color: '#4a5263' }); };
      switch (t.kind) {
        case 'chart': {
          // the numbers as the tile shows them (slicers applied, same labels combined) go in the
          // cells under the chart, and the Excel chart reads those (plain numbers there, dates too, so as the file counts them)
          // (the labels as the tile draws them, a date and not its number: the cells under the chart hold them as text)
          const shown = groupSeries(chartData(book, s, t.chart, mask, datesAsFiled(book)), t.chart.kind, t.group).map(({ texts, catFmt: _fmt, ...d }) => ({ ...d, cats: texts ?? d.cats }));
          // (bubble charts are x-y too: numbers for x, and a column of sizes after each series)
          const scatter = isXY(t.chart.kind);
          const bubble = t.chart.kind === 'bubble';
          // (boxes with no categories are one box a series, not one for each number)
          const bare = t.chart.kind === 'box' && t.chart.series.every((x) => !x.x);
          const n = Math.max(0, maxOf(shown.map((d) => d.ys.length)));
          const ref = (c: number, r1: number, r2: number) => refText(s.name, { r1, c1: c, r2, c2: c });
          const series: Series[] = [];
          // under the chart while they fit in its tile (its rows, and its columns), else right of all the tiles
          // (bars both ways of different sizes: a column for each way)
          const uneven = (d: SeriesData) => !d.dir && !!d.plus && !!d.minus && d.minus.some((m, j) => !Object.is(m, d.plus![j]));
          // series whose x values differ each get an x column of their own (the first series' stays the shared one)
          const ownX = scatter && shown.some((d) => !!d.words !== !!shown[0].words || Array.from({ length: n }, (_, j) => (d.words ? d.cats[j] !== shown[0].cats[j] : !Object.is(d.xs[j], shown[0].xs[j]))).some(Boolean));
          const need = 1 + (ownX ? shown.length - 1 : 0) + shown.length + shown.filter((d) => d.plus).length + shown.filter(uneven).length + (bubble ? shown.length : 0);
          const fits = n + 1 <= rows && need <= Math.max(1, Math.floor(b.w / DEFAULT_COL_W));
          const dc = fits ? c0 : spare;
          if (!fits) spare += need + 1;
          later.push(() => {
            for (let j = 0; j < n; j++) {
              const first = shown[0];
              if (scatter) { if (Number.isFinite(first?.xs[j])) put(r0 + 1 + j, dc, first.words ? first.cats[j] : first.xs[j]); }
              else if (!bare && first?.cats[j]) put(r0 + 1 + j, dc, first.cats[j]);
            }
          });
          let col = dc + 1;
          shown.forEach((d, i) => {
            const xc = ownX && i > 0 ? col++ : dc;
            const yc = col++;
            const ec = d.plus ? col++ : null;
            const mc = uneven(d) ? col++ : null;
            const sc = bubble ? col++ : null;
            later.push(() => {
              if (xc !== dc) { put(r0, xc, `${d.name} X`); d.xs.forEach((x, j) => { if (j < n && Number.isFinite(x)) put(r0 + 1 + j, xc, d.words ? d.cats[j] : x); }); }
              if (sc !== null) { put(r0, sc, `${d.name} size`); (d.sizes ?? []).forEach((v, j) => { if (Number.isFinite(v)) put(r0 + 1 + j, sc, v); }); }
              put(r0, yc, d.name);
              d.ys.forEach((y, j) => { if (Number.isFinite(y)) put(r0 + 1 + j, yc, y); });
              // the amounts of the side the bars run to (both: the plus side, the same both ways)
              if (ec !== null) { put(r0, ec, `${d.name} ${d.dir === 'minus' || mc !== null ? (d.dir === 'minus' ? '−' : '+') : d.dir === 'plus' ? '+' : '±'}`); (d.dir === 'minus' ? d.minus! : d.plus!).forEach((e, j) => { if (Number.isFinite(e)) put(r0 + 1 + j, ec, e); }); }
              if (mc !== null) { put(r0, mc, `${d.name} −`); d.minus!.forEach((e, j) => { if (Number.isFinite(e)) put(r0 + 1 + j, mc, e); }); }
            });
            // (the series' own size reference reads the whole source, slicers or not: the stand-in's column replaces it;
            // and so do its outer category levels, a block of the whole source that the stand-in's categories are not part of;
            // its x, its error bars and a name typed as text are the stand-in's own too)
            const { size: _size, xLevels: _levels, x: _x, errors, nameText: _text, ...own } = t.chart.series[i] ?? { y: '' };
            series.push({
              ...own,
              ...(sc !== null && n ? { size: ref(sc, r0 + 1, r0 + n) } : {}),
              name: ref(yc, r0, r0),
              ...(n ? { ...(bare ? {} : { x: ref(xc, r0 + 1, r0 + n) }), y: ref(yc, r0 + 1, r0 + n) } : { y: ref(yc, r0 + 1, r0 + 1) }),
              ...(errors && ec !== null && n ? { errors: { kind: 'cells' as const, plus: ref(ec, r0 + 1, r0 + n), ...(mc !== null ? { minus: ref(mc, r0 + 1, r0 + n) } : {}), ...(d.dir ? { dir: d.dir } : {}) } } : {}),
            });
          });
          const chart: Chart = {
            ...t.chart,
            series,
            ...(t.title ? { title: t.title } : {}),
            at: { row: r0, col: c0, dx: Math.round(b.x - c0 * DEFAULT_COL_W), dy: Math.round(b.y - r0 * DEFAULT_ROW_H) },
            w: Math.round(b.w), h: Math.round(b.h),
          };
          charts.push(chart);
          // (the labels go in the cells as text, 5 and 10 too, so the chart says they are labels: with no numbers for
          // them it is written with a reference to text, xlsx-chart.ts serXml)
          data.set(chart.id, scatter ? shown : shown.map((d) => ({ ...d, xs: d.xs.map(() => NaN) })));
          break;
        }
        case 'kpi': {
          title(t.title ?? (t.formula ? 'Formula' : kpiName(t)));
          const v = kpiValue(book, t, mask, s);
          // a number stays a number in Excel: the text after it goes in its format
          const fmt = t.numFmt ?? (typeof v === 'number' && !Number.isInteger(v) ? '0.0' : undefined);
          const withSuffix = t.suffix ? withUnit(fmt ?? 'General', t.suffix) : fmt;
          const style: CellStyle = { bold: true, size: 20, ...(withSuffix ? { numFmt: withSuffix } : {}) };
          if (typeof v === 'number' && t.target !== undefined) style.color = (t.higherIsBetter === false ? v <= t.target : v >= t.target) ? '#18794e' : '#b4232a';
          // the big number spans the tile's width, so Excel has room for it (no ####)
          const span = Math.max(1, Math.floor(b.w / DEFAULT_COL_W));
          if (span > 1) merges.push({ r1: r0 + 1, c1: c0, r2: r0 + 1, c2: c0 + span - 1 });
          style.align = 'center';
          if (typeof v === 'number') put(r0 + 1, c0, v, style);
          else if (v !== null) put(r0 + 1, c0, isError(v) ? formatValue(v).text : String(v), { bold: true, size: 20, align: 'center' });
          break;
        }
        case 'text':
          put(r0, c0, t.text, { bold: t.bold || undefined, size: t.size === undefined ? undefined : Math.round(textSize(t.size) * 0.75), ...(t.color ? { color: t.color } : {}) });
          break;
        case 'slicer': {
          title(t.title ?? t.column);
          put(r0 + 1, c0, t.selected?.length ? `Showing ${t.column}: ${slicerWords(book, t, s).join(', ')}` : `Showing every ${t.column}`);
          break;
        }
        case 'table': case 'gallery': {
          title(t.title ?? sourceName(t.source));
          const res = resolveSource(book, t.source, s);
          if (!res) break;
          const cols = tileColumns(t).map((n) => ({ n, c: columnOf(res, n) })).filter((x): x is { n: string; c: number } => x.c !== null).slice(0, wide(t));
          cols.forEach(({ n }, i) => put(r0 + 1, c0 + i, n, { bold: true, borders: { bottom: { style: 'thin', color: '#9aa3b5' } } }));
          let list = shownRows(res, mask);
          if (t.kind === 'table') {
            const sc = columnOf(res, t.sortBy);
            if (sc !== null) {
              list = [...list].sort((a, b) => {
                const va = res.sheet.value(a, sc), vb = res.sheet.value(b, sc);
                const k = typeof va === 'number' && typeof vb === 'number' ? va - vb : res.sheet.shownText(a, sc).localeCompare(res.sheet.shownText(b, sc), undefined, { numeric: true });
                return t.descending ? -k : k;
              });
            }
          }
          // (the rows under its title and header, none when the tile has no more)
          list.slice(0, Math.max(0, rows - 2)).forEach((r, j) => cols.forEach(({ c }, i) => {
            const v = res.sheet.value(r, c);
            const st = res.sheet.cell(r, c)?.structure;
            if (st) put(r0 + 2 + j, c0 + i, typeof v === 'string' && v ? v : '(structure)');
            else if (typeof v === 'number') put(r0 + 2 + j, c0 + i, v, res.sheet.styleAt(r, c)?.numFmt ? { numFmt: res.sheet.styleAt(r, c)!.numFmt } : undefined);
            else { const text = res.sheet.shownText(r, c); if (text) put(r0 + 2 + j, c0 + i, text); }
          }));
          break;
        }
      }
    }
    for (const f of later) f();
    if (!d.tiles.length) put(0, 0, 'An empty dashboard (made in Chemweave).');
    out.setCharts(charts);
    // merged blocks that would overlap an earlier one are left out
    const kept: Range[] = [];
    for (const m of merges) if (!kept.some((k) => k.r1 <= m.r2 && m.r1 <= k.r2 && k.c1 <= m.c2 && m.c1 <= k.c2)) kept.push(m);
    if (kept.length) out.setMerges(kept);
  });
  return { sheet: out, data };
}
