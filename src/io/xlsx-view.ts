// Excel's parts for the sheet finishing touches: turned text, how each sheet is viewed (Page
// Layout, Page Break Preview, gridlines, headings, zoom), the outline (summary rows' places),
// sparklines (the x14 extension Excel 2010 added to worksheets), custom views, the workbook's
// theme (colours and fonts), and what only Excel uses (protection, tab colours, right-to-left
// sheets, where each sheet was scrolled to and what was selected, sort and calculation settings),
// kept from the file read to write back. All follow ECMA-376 part 1 and Microsoft's published [MS-XLSX] extensions.

import { xml, xmlAttr, hex6, kids, kid, bareFormula } from './ooxml';
import type { Sheet, Workbook } from '../sheet/workbook';
import type { SheetViewOpts, CustomView, CustomSheetView } from '../sheet/views';
import { SparklineGroup, SparkKind, SparkAxisLimit, SPARK_DEFAULTS, newSparkId } from '../sheet/sparklines';
import { WorkbookTheme, SCHEME_ELEMENTS, readThemeParts, DEFAULT_THEME, sameTheme } from '../sheet/themes';
import { cellName, quoteSheet, parseRange } from '../sheet/refs';
import type { RichValues } from './xlsx-rich';
import { systemColorHex } from './dml-color';

const DML = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const X14_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';
export const XM_NS = 'http://schemas.microsoft.com/office/excel/2006/main';
/** The extension that holds a worksheet's sparklines. */
const SPARK_EXT = '{05C60535-1F16-4fd2-B633-F4F36F0B64E0}';

// ---------------------------------------------------------------- turned text

/** Our angle (anticlockwise, −90 to 90, or 255 stacked) as Excel's textRotation (91 to 180 are clockwise). */
export const textRotation = (r: number): number => (r === 255 ? 255 : r >= 0 ? Math.min(90, Math.round(r)) : 90 + Math.min(90, Math.round(-r)));
export function readTextRotation(v: string | null): number | undefined {
  const n = Number(v ?? 0);
  if (!n || !Number.isFinite(n)) return undefined;
  if (n === 255) return 255;
  return n <= 90 ? n : 90 - n;
}

// ---------------------------------------------------------------- sheet views

/** The attributes of a sheet's sheetView for its view settings. */
export function sheetViewAttrs(o: SheetViewOpts | null): string {
  if (!o) return '';
  return `${o.gridlines === false ? ' showGridLines="0"' : ''}${o.headings === false ? ' showRowColHeaders="0"' : ''}` +
    `${o.zeros === false ? ' showZeros="0"' : ''}${o.outlineSymbols === false ? ' showOutlineSymbols="0"' : ''}` +
    `${o.layout ? ` view="${o.layout}"` : ''}${o.zoom && o.zoom !== 100 ? ` zoomScale="${Math.round(o.zoom)}"${o.layout === 'pageLayout' ? ` zoomScalePageLayoutView="${Math.round(o.zoom)}"` : o.layout === 'pageBreakPreview' ? ` zoomScaleSheetLayoutView="${Math.round(o.zoom)}"` : ' zoomScaleNormal="' + Math.round(o.zoom) + '"'}` : ''}`;
}

export function readSheetViewOpts(v: Element | null): SheetViewOpts | null {
  if (!v) return null;
  const off = (name: string) => v.getAttribute(name) === '0' || v.getAttribute(name) === 'false';
  const view = v.getAttribute('view');
  const zoom = Number(v.getAttribute('zoomScale') ?? 100);
  const o: SheetViewOpts = {
    ...(view === 'pageLayout' || view === 'pageBreakPreview' ? { layout: view } : {}),
    ...(off('showGridLines') ? { gridlines: false as const } : {}),
    ...(off('showRowColHeaders') ? { headings: false as const } : {}),
    ...(off('showZeros') ? { zeros: false as const } : {}),
    ...(off('showOutlineSymbols') ? { outlineSymbols: false as const } : {}),
    ...(Number.isFinite(zoom) && zoom >= 10 && zoom <= 400 && zoom !== 100 ? { zoom } : {}),
  };
  return Object.keys(o).length ? o : null;
}

// ---------------------------------------------------------------- the outline

/** sheetPr's outlinePr, when the summary rows or columns aren't in Excel's default places. */
export function outlinePrXml(s: Sheet): string {
  const o = s.outline;
  if (!o?.summaryAbove && !o?.summaryLeft) return '';
  return `<outlinePr${o.summaryAbove ? ' summaryBelow="0"' : ''}${o.summaryLeft ? ' summaryRight="0"' : ''}/>`;
}

/** sheetFormatPr's attributes for the deepest outline levels. */
export function outlineLevelAttrs(s: Sheet): string {
  let rows = 0, cols = 0;
  for (const v of s.rowLevels.values()) rows = Math.max(rows, v);
  for (const v of s.colLevels.values()) cols = Math.max(cols, v);
  return `${rows ? ` outlineLevelRow="${rows}"` : ''}${cols ? ` outlineLevelCol="${cols}"` : ''}`;
}

/** A row's (or column's) outline attributes: its level, and collapsed on the summary row of a folded group. */
export function outlineAttrs(levels: Map<number, number>, hidden: Map<number, true>, folded: Map<number, number>, i: number, summaryBefore: boolean): string {
  const lv = levels.get(i) ?? 0;
  return `${lv ? ` outlineLevel="${lv}"` : ''}${collapsedSummary(levels, hidden, folded, i, summaryBefore) ? ' collapsed="1"' : ''}`;
}

/**
 * Row or column `i` is the summary of a collapsed group: the details next to it are deeper and
 * hidden, and the group was folded (Hide Detail), or its summary shows. An inner group that was
 * open when an outer one was folded over it isn't collapsed, though its rows are hidden.
 */
export function collapsedSummary(levels: Map<number, number>, hidden: Map<number, true>, folded: Map<number, number>, i: number, summaryBefore: boolean): boolean {
  // the details are next to the summary: below it when summaries are above, else above it
  const d = summaryBefore ? i + 1 : i - 1;
  return (levels.get(d) ?? 0) > (levels.get(i) ?? 0) && hidden.has(d) && (!!folded.get(i) || !hidden.has(i));
}

// ---------------------------------------------------------------- sparklines

const sparkType = (k: SparkKind) => (k === 'column' ? ' type="column"' : k === 'winloss' ? ' type="stacked"' : '');
const qualified = (data: string, sheet: string) => (data.includes('!') ? data : `${quoteSheet(sheet)}!${data}`);

function axisAttrs(which: 'min' | 'max', a: SparkAxisLimit | undefined): string {
  if (a === undefined || a === 'each') return '';
  if (a === 'group') return ` ${which}AxisType="group"`;
  return ` ${which}AxisType="custom" manual${which === 'min' ? 'Min' : 'Max'}="${a}"`;
}

/** The worksheet's extension list holding its sparklines (empty when it has none). */
export function sparklinesExt(groups: SparklineGroup[], sheet: string): string {
  if (!groups.length) return '';
  const colour = (name: string, c: string | undefined) => (c ? `<x14:${name} rgb="FF${hex6(c)}"/>` : '');
  const body = groups.map((g) => {
    // (dates whose cells were deleted are none)
    const dates = g.dates && !g.dates.includes('#REF!') ? g.dates : '';
    const flags = (['markers', 'high', 'low', 'first', 'last', 'negative'] as const).map((k) => (g[k] ? ` ${k}="1"` : '')).join('');
    return `<x14:sparklineGroup${g.weight && g.weight !== 0.75 ? ` lineWeight="${g.weight}"` : ''}${sparkType(g.kind)} displayEmptyCellsAs="${g.empty === 'zero' ? 'zero' : g.empty === 'span' ? 'span' : 'gap'}"${flags}` +
      `${g.axis ? ' displayXAxis="1"' : ''}${g.hidden ? ' displayHidden="1"' : ''}${axisAttrs('min', g.minAxis)}${axisAttrs('max', g.maxAxis)}${g.rtl ? ' rightToLeft="1"' : ''}${dates ? ' dateAxis="1"' : ''}>` +
      colour('colorSeries', g.color) + colour('colorNegative', g.negColor) + colour('colorAxis', g.axisColor ?? '#000000') + colour('colorMarkers', g.markerColor) +
      colour('colorFirst', g.firstColor) + colour('colorLast', g.lastColor) + colour('colorHigh', g.highColor) + colour('colorLow', g.lowColor) +
      (dates ? `<xm:f>${xml(qualified(dates, sheet))}</xm:f>` : '') +
      `<x14:sparklines>${g.items.map((it) => `<x14:sparkline><xm:f>${xml(qualified(it.data, sheet))}</xm:f><xm:sqref>${cellName(it.row, it.col)}</xm:sqref></x14:sparkline>`).join('')}</x14:sparklines></x14:sparklineGroup>`;
  }).join('');
  return `<ext uri="${SPARK_EXT}" xmlns:x14="${X14_NS}"><x14:sparklineGroups xmlns:xm="${XM_NS}">${body}</x14:sparklineGroups></ext>`;
}

/** A worksheet's sparklines, from its extension list. References to its own sheet lose the sheet name. */
export function readSparklines(ws: Element, sheet: string, theme: (el: Element | null) => string | undefined): SparklineGroup[] {
  const out: SparklineGroup[] = [];
  /** A block as a sparkline names it here: with no $ signs, and without the sparkline's own sheet. */
  const refHere = (f: string): string => {
    const bang = f.lastIndexOf('!');
    const own = bang > 0 && f.slice(0, bang).replace(/^'(.*)'$/, '$1').replace(/''/g, "'").toLowerCase() === sheet.toLowerCase();
    // (the $ signs off the cells, not out of another sheet's name: 'Costs ($)'!B2:F2)
    const cells = f.slice(bang + 1).replace(/\$/g, '');
    return own || bang <= 0 ? cells : f.slice(0, bang + 1) + cells;
  };
  for (const el of Array.from(ws.getElementsByTagNameNS(X14_NS, 'sparklineGroup'))) {
    const at = (n: string) => el.getAttribute(n);
    const on = (n: string) => at(n) === '1' || at(n) === 'true';
    const t = at('type');
    const kind: SparkKind = t === 'column' ? 'column' : t === 'stacked' ? 'winloss' : 'line';
    const col = (n: string, d: string) => theme(kidNS(el, n)) ?? d;
    const limit = (which: 'min' | 'max'): SparkAxisLimit | undefined => {
      const type = at(`${which}AxisType`);
      if (type === 'group') return 'group';
      if (type === 'custom') { const v = Number(at(which === 'min' ? 'manualMin' : 'manualMax')); return Number.isFinite(v) ? v : undefined; }
      return undefined;
    };
    const items = Array.from(el.getElementsByTagNameNS(X14_NS, 'sparkline')).flatMap((sp) => {
      const f = bareFormula(sp.getElementsByTagNameNS(XM_NS, 'f')[0]?.textContent).trim();
      const ref = sp.getElementsByTagNameNS(XM_NS, 'sqref')[0]?.textContent?.trim() ?? '';
      const m = /^([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ''));
      if (!f || !m) return [];
      let c = 0;
      for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
      return [{ row: Number(m[2]) - 1, col: c - 1, data: refHere(f) }];
    });
    if (!items.length) continue;
    // the group's own xm:f, beside its sparklines: the dates its points stand at (MS-XLSX CT_SparklineGroup, dateAxis)
    const dates = on('dateAxis') ? bareFormula(kids(el, 'f').find((x) => x.namespaceURI === XM_NS)?.textContent).trim() : '';
    // (absent, it is zero: the schema's default, [MS-XLSX] 2.6.47 CT_SparklineGroup)
    const empty = at('displayEmptyCellsAs') ?? 'zero';
    const weight = Number(at('lineWeight') ?? 0.75);
    out.push({
      id: newSparkId(), kind, items,
      color: col('colorSeries', SPARK_DEFAULTS.color), negColor: col('colorNegative', SPARK_DEFAULTS.negColor),
      markerColor: col('colorMarkers', SPARK_DEFAULTS.markerColor), highColor: col('colorHigh', SPARK_DEFAULTS.highColor),
      lowColor: col('colorLow', SPARK_DEFAULTS.lowColor), firstColor: col('colorFirst', SPARK_DEFAULTS.firstColor), lastColor: col('colorLast', SPARK_DEFAULTS.lastColor),
      ...(theme(kidNS(el, 'colorAxis')) && theme(kidNS(el, 'colorAxis')) !== '#000000' ? { axisColor: theme(kidNS(el, 'colorAxis')) } : {}),
      ...(on('markers') ? { markers: true } : {}), ...(on('high') ? { high: true } : {}), ...(on('low') ? { low: true } : {}),
      ...(on('first') ? { first: true } : {}), ...(on('last') ? { last: true } : {}), ...(on('negative') ? { negative: true } : {}),
      ...(on('displayXAxis') ? { axis: true } : {}), ...(on('displayHidden') ? { hidden: true } : {}), ...(on('rightToLeft') ? { rtl: true } : {}),
      ...(dates ? { dates: refHere(dates) } : {}),
      ...(empty === 'zero' || empty === 'span' ? { empty } : {}),
      ...(Number.isFinite(weight) && weight !== 0.75 ? { weight } : {}),
      ...(limit('min') !== undefined ? { minAxis: limit('min') } : {}), ...(limit('max') !== undefined ? { maxAxis: limit('max') } : {}),
    });
  }
  return out;
}

const kidNS = (el: Element, name: string): Element | null => {
  for (const c of Array.from(el.children)) if (c.namespaceURI === X14_NS && c.localName === name) return c;
  return null;
};

// ---------------------------------------------------------------- custom views

const sheetIdOf = (wb: Workbook, name: string) => Math.max(1, wb.sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()) + 1);

/** The workbook's list of custom views (goes after calcPr). */
export function customWorkbookViewsXml(wb: Workbook): string {
  if (!wb.customViews.length) return '';
  return `<customWorkbookViews>${wb.customViews.map((v) => `<customWorkbookView name="${xmlAttr(v.name)}" guid="${xmlAttr(v.guid)}"${v.printSettings ? '' : ' includePrintSettings="0"'}${v.hiddenAndFilters ? '' : ' includeHiddenRowCol="0"'} windowWidth="1280" windowHeight="800" activeSheetId="${sheetIdOf(wb, v.activeSheet)}"/>`).join('')}</customWorkbookViews>`;
}

/** A sheet's part of each custom view (goes before mergeCells). Print settings and hidden rows are kept in our own part. */
export function customSheetViewsXml(wb: Workbook, s: Sheet): string {
  const mine = wb.customViews.flatMap((v) => v.sheets.filter((x) => x.sheet.toLowerCase() === s.name.toLowerCase()).map((x) => ({ v, x })));
  if (!mine.length) return '';
  return `<customSheetViews>${mine.map(({ v, x }) => {
    const o = x.view;
    const a = x.active ?? [0, 0];
    return `<customSheetView guid="${xmlAttr(v.guid)}"${o?.zoom && o.zoom !== 100 ? ` scale="${Math.round(o.zoom)}"` : ''}${o?.gridlines === false ? ' showGridLines="0"' : ''}${o?.headings === false ? ' showRowCol="0"' : ''}` +
      `${o?.outlineSymbols === false ? ' outlineSymbols="0"' : ''}${o?.zeros === false ? ' zeroValues="0"' : ''}${o?.layout ? ` view="${o.layout}"` : ''}` +
      `${x.hiddenRows.length ? ' hiddenRows="1"' : ''}${x.hiddenCols.length ? ' hiddenColumns="1"' : ''}${x.filter ? ' filter="1"' : ''}>` +
      `<selection activeCell="${cellName(a[0], a[1])}" sqref="${cellName(a[0], a[1])}"/></customSheetView>`;
  }).join('')}</customSheetViews>`;
}

/** Custom views as Excel saved them: the workbook's list, and each sheet's part. */
export function readCustomViews(root: Element, sheets: { name: string; ws: Element | null; sheetId?: number }[]): CustomView[] {
  const out: CustomView[] = [];
  for (const el of kids(kid(root, 'customWorkbookViews'), 'customWorkbookView')) {
    const guid = el.getAttribute('guid') ?? '';
    const name = el.getAttribute('name') ?? '';
    if (!guid || !name) continue;
    const activeId = Number(el.getAttribute('activeSheetId') ?? 1);
    const parts: CustomSheetView[] = [];
    for (const { name: sheet, ws } of sheets) {
      const sv = kids(kid(ws, 'customSheetViews'), 'customSheetView').find((x) => (x.getAttribute('guid') ?? '').toUpperCase() === guid.toUpperCase());
      if (!sv) continue;
      const off = (n: string) => sv.getAttribute(n) === '0' || sv.getAttribute(n) === 'false';
      const view = sv.getAttribute('view');
      const zoom = Number(sv.getAttribute('scale') ?? 100);
      const o: SheetViewOpts = {
        ...(view === 'pageLayout' || view === 'pageBreakPreview' ? { layout: view } : {}),
        ...(off('showGridLines') ? { gridlines: false as const } : {}),
        ...(off('showRowCol') ? { headings: false as const } : {}),
        ...(off('outlineSymbols') ? { outlineSymbols: false as const } : {}),
        ...(off('zeroValues') ? { zeros: false as const } : {}),
        ...(zoom !== 100 && zoom >= 10 && zoom <= 400 ? { zoom } : {}),
      };
      const cell = kid(sv, 'selection')?.getAttribute('activeCell') ?? 'A1';
      const m = /^([A-Z]+)(\d+)$/.exec(cell);
      let c = 0;
      for (const ch of m?.[1] ?? 'A') c = c * 26 + ch.charCodeAt(0) - 64;
      parts.push({ sheet, hiddenRows: [], hiddenCols: [], view: Object.keys(o).length ? o : null, active: [Number(m?.[2] ?? 1) - 1, c - 1] });
    }
    // (activeSheetId is the sheet's sheetId, 18.2.4, which needn't be its place once sheets were taken out or moved)
    const active = sheets.find((x) => x.sheetId === activeId) ?? (sheets.some((x) => x.sheetId !== undefined) ? undefined : sheets[activeId - 1]);
    out.push({ name, guid, activeSheet: active?.name ?? sheets[0]?.name ?? '', printSettings: false, hiddenAndFilters: false, sheets: parts });
  }
  return out;
}

// ---------------------------------------------------------------- the theme

/** A theme part (xl/theme/theme1.xml): the colours, the two fonts, and the plain format scheme Office needs. */
export function themeXml(t: WorkbookTheme): string {
  const fmt = (inner: string) => `<a:solidFill><a:schemeClr val="phClr">${inner}</a:schemeClr></a:solidFill>`;
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const clr = (el: string, c: string) => (el === 'dk1' || el === 'lt1')
    ? `<a:${el}><a:sysClr val="${el === 'dk1' ? 'windowText' : 'window'}" lastClr="${hex6(c)}"/></a:${el}>`
    : `<a:${el}><a:srgbClr val="${hex6(c)}"/></a:${el}>`;
  // Office wants the system colours only when they are black and white
  const scheme = SCHEME_ELEMENTS.map((el, i) => ((el === 'dk1' && t.colors[i] !== '#000000') || (el === 'lt1' && t.colors[i] !== '#ffffff')
    ? `<a:${el}><a:srgbClr val="${hex6(t.colors[i])}"/></a:${el}>` : clr(el, t.colors[i]))).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="${DML}" name="${xmlAttr(t.name)}"><a:themeElements>` +
    `<a:clrScheme name="${xmlAttr(t.name)}">${scheme}</a:clrScheme>` +
    `<a:fontScheme name="${xmlAttr(t.name)}"><a:majorFont><a:latin typeface="${xmlAttr(t.major)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
    `<a:minorFont><a:latin typeface="${xmlAttr(t.minor)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="${xmlAttr(t.name)}"><a:fillStyleLst>${fmt('')}${fmt('<a:tint val="50000"/>')}${fmt('<a:shade val="80000"/>')}</a:fillStyleLst>` +
    `<a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst>${fmt('')}${fmt('<a:tint val="95000"/>')}${fmt('<a:shade val="90000"/>')}</a:bgFillStyleLst></a:fmtScheme>` +
    `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

/**
 * A theme color's rrggbb from its color element: an RGB color's value, a system color's last color, or
 * without one the window's white and black for the rest (as PowerPoint's reader has them), not its name.
 */
export function themeSlotHex(c: Element): string | undefined {
  if (c.localName === 'sysClr') return systemColorHex(c);
  return c.getAttribute('val') ?? undefined;
}

/** A workbook's theme from its theme part (null when it is Excel's default, or there is none). */
export function readWorkbookTheme(doc: Document | null): WorkbookTheme | null {
  if (!doc) return null;
  const scheme = doc.getElementsByTagNameNS(DML, 'clrScheme')[0];
  const colours = SCHEME_ELEMENTS.map((n) => {
    const c = scheme ? kid(scheme, n)?.firstElementChild : null;
    return c ? themeSlotHex(c) : undefined;
  });
  const font = (which: string) => doc.getElementsByTagNameNS(DML, which)[0]?.getElementsByTagNameNS(DML, 'latin')[0]?.getAttribute('typeface') ?? undefined;
  const t = readThemeParts(colours, font('majorFont'), font('minorFont'), doc.documentElement.getAttribute('name') ?? undefined);
  // Office's own default goes by other names in some versions: the same colours and fonts are the default
  if (sameTheme({ ...t, name: DEFAULT_THEME.name }, DEFAULT_THEME)) return null;
  return t;
}

// ---------------------------------------------------------------- what only Excel uses

/**
 * What a worksheet says that only Excel uses, kept as the file had it and written back in its
 * place. Review > Protect Sheet (18.3.1.85, with its password's hash and salt) and Allow Edit
 * Ranges (18.3.1.72) are kept for Excel; nothing here enforces them.
 */
export interface ExcelSheetKept {
  protection?: string;
  protectedRanges?: string;
  /** sheetPr's tabColor (18.3.1.93), as the element. */
  tabColor?: string;
  /** The sheet view's attributes this program doesn't set itself: right to left, formulas shown, where it was scrolled to… (18.3.1.87). */
  viewAttrs?: string;
  /**
   * The panes the view had (see paneKey), the scroll position of its frozen or split pane, and
   * its selections (18.3.1.78): written back while the panes are the same.
   */
  panes?: { key: string; topLeft?: string; /** The sheet view's own topLeftCell: with frozen panes, the top-left pane's first cell. */ viewTopLeft?: string; selection: string };
  /** The sort Excel remembers for the sheet (18.3.1.92), and the error checks turned off for cells (18.3.1.51), as the elements. */
  sortState?: string;
  /** The differential formats (18.8.17) a sort by color in sortState names, as elements, by the dxfId it gives them (see keptWithDxfs). */
  sortDxfs?: string[];
  ignoredErrors?: string;
  /**
   * Row heights in points as the file gave them, by their size in pixels here, written back as
   * they were (40 pt shows as 53 px, which is 39.75 pt; Excel on a 120 dpi screen writes 14.4).
   */
  rowPts?: Map<number, number>;
}

/** What a workbook says that only Excel uses: Protect Workbook (18.2.29) and a password to modify or read-only recommended (18.2.12). */
export interface ExcelBookKept {
  protection?: string;
  fileSharing?: string;
  /** calcPr's settings (18.2.2): manual calculation, iteration, precision as displayed, R1C1 references. */
  calcAttrs?: string;
  /** Pictures placed in cells and other rich values: their parts and value metadata (see xlsx-rich.ts). */
  richValues?: RichValues;
  /** The people of threaded comments as the file listed them (xl/persons/person.xml), written back with the same ids. */
  persons?: { name: string; id: string; userId?: string; providerId?: string }[];
  /**
   * Every formula has the value Excel saved for it (worked out here, or kept): while nothing is
   * changed, Excel is not asked to work them all out again on opening (fullCalcOnLoad, after
   * which Excel can fit again the rows it fitted to what they held).
   */
  calculated?: true;
}

/**
 * An element of the main namespace as XML text, without other programs' attributes and
 * elements (a revision id, an extension), which would need declarations this file doesn't make.
 */
export function mainXml(el: Element): string {
  const attrs = Array.from(el.attributes).filter((a) => !a.namespaceURI).map((a) => ` ${a.name}="${xmlAttr(a.value)}"`).join('');
  let body = '';
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).namespaceURI === el.namespaceURI) body += mainXml(n as Element);
    else if (n.nodeType === 3 || n.nodeType === 4) body += xml(n.textContent ?? '');
  }
  return body ? `<${el.localName}${attrs}>${body}</${el.localName}>` : `<${el.localName}${attrs}/>`;
}

/**
 * An element kept as XML whose dxfId attributes (a sort by cell or font color, 18.3.1.91) name
 * differential formats of the file's styles part (`fileDxfs`, its dxf elements): the element with
 * those numbered from 0 in order of first use, and the formats they name, as elements. The writer
 * makes its own list of formats, so a number kept as the file had it would name another format or
 * none (and Excel then refuses the whole workbook). Undefined when it names a format the file
 * doesn't have.
 */
export function keptWithDxfs(el: Element, fileDxfs: Element[]): { xml: string; dxfs?: string[] } | undefined {
  const dxfs: string[] = [];
  const byFile = new Map<string, number>();
  let missing = false;
  const out = mainXml(el).replace(/ dxfId="([^"]*)"/g, (_, id: string) => {
    let i = byFile.get(id);
    if (i === undefined) {
      const d = /^\d+$/.test(id) ? fileDxfs[Number(id)] : undefined;
      if (!d) { missing = true; return ''; }
      dxfs.push(mainXml(d));
      i = dxfs.length - 1;
      byFile.set(id, i);
    }
    return ` dxfId="${i}"`;
  });
  if (missing) return undefined;
  return dxfs.length ? { xml: out, dxfs } : { xml: out };
}

/**
 * A kept element (see keptWithDxfs) with its dxfIds numbered as the styles part being written has
 * them: `add` puts a format in that part and gives its number. Empty when it names a format it
 * doesn't carry.
 */
export function withDxfs(kept: string | undefined, dxfs: string[] | undefined, add: (dxf: string) => number): string {
  if (!kept) return '';
  let missing = false;
  const out = kept.replace(/ dxfId="([^"]*)"/g, (_, id: string) => {
    const d = /^\d+$/.test(id) ? dxfs?.[Number(id)] : undefined;
    if (d === undefined) { missing = true; return ''; }
    return ` dxfId="${add(d)}"`;
  });
  return missing ? '' : out;
}

/** A worksheet's settings that only Excel uses (undefined when it has none). `dxfs` are the styles part's dxf elements. */
export function readSheetKept(ws: Element, dxfs: Element[] = []): ExcelSheetKept | undefined {
  const out: ExcelSheetKept = {};
  const prot = kid(ws, 'sheetProtection');
  if (prot) {
    // (a chart sheet's protection says content for what a worksheet's calls sheet)
    const rename = ws.localName === 'chartsheet' ? (n: string) => (n === 'content' ? 'sheet' : n) : (n: string) => n;
    const attrs = Array.from(prot.attributes).filter((a) => !a.namespaceURI && SHEET_PROTECTION.has(rename(a.name)))
      .map((a) => ` ${rename(a.name)}="${xmlAttr(a.value)}"`).join('');
    if (attrs) out.protection = `<sheetProtection${attrs}/>`;
  }
  const ranges = kid(ws, 'protectedRanges');
  if (ranges && kids(ranges, 'protectedRange').length) out.protectedRanges = mainXml(ranges);
  const tab = kid(ws, 'sheetPr', 'tabColor');
  if (tab) out.tabColor = mainXml(tab);
  const sv = kid(ws, 'sheetViews', 'sheetView');
  if (sv) {
    const attrs = keptAttrs(sv, (n) => VIEW_KEPT.has(n));
    if (attrs) out.viewAttrs = attrs;
    const pane = kid(sv, 'pane');
    const selection = kids(sv, 'selection').map(mainXml).join('');
    const split = (n: string) => Number(pane?.getAttribute(n) ?? 0) || 0;
    // (frozen rows and columns are counted from the view's topLeftCell: the key has them from row 1 and column A)
    const from = parseRange(sv.getAttribute('topLeftCell') ?? '');
    const ys = split('ySplit'), xs = split('xSplit');
    const key = !pane ? paneKey(0, 0) : /frozen/i.test(pane.getAttribute('state') ?? '') ? paneKey(ys ? ys + (from?.r1 ?? 0) : 0, xs ? xs + (from?.c1 ?? 0) : 0, true) : paneKey(ys, xs);
    const topLeft = pane?.getAttribute('topLeftCell');
    // (the view's own scroll position goes with its panes too: with panes frozen here it would be the
    // frozen pane's first cell, 18.3.1.87)
    const viewTopLeft = sv.getAttribute('topLeftCell');
    if (selection || topLeft || viewTopLeft) out.panes = { key, ...(topLeft ? { topLeft } : {}), ...(viewTopLeft ? { viewTopLeft } : {}), selection };
  }
  const sort = kid(ws, 'sortState');
  const sortKept = sort ? keptWithDxfs(sort, dxfs) : undefined;
  if (sortKept) {
    out.sortState = sortKept.xml;
    if (sortKept.dxfs) out.sortDxfs = sortKept.dxfs;
  }
  const ignored = kid(ws, 'ignoredErrors');
  if (ignored && kids(ignored, 'ignoredError').length) out.ignoredErrors = mainXml(ignored);
  return Object.keys(out).length ? out : undefined;
}

/**
 * A worksheet's sheetView attributes kept from the file: those this program doesn't write itself
 * (a chart sheet's view has others, which a worksheet's can't take).
 */
const VIEW_KEPT = new Set(['windowProtection', 'showFormulas', 'rightToLeft', 'showRuler', 'defaultGridColor', 'showWhiteSpace', 'colorId']);
/** sheetProtection's attributes on a worksheet (18.3.1.85). */
const SHEET_PROTECTION = new Set(['password', 'algorithmName', 'hashValue', 'saltValue', 'spinCount', 'sheet', 'objects', 'scenarios',
  'formatCells', 'formatColumns', 'formatRows', 'insertColumns', 'insertRows', 'insertHyperlinks', 'deleteColumns', 'deleteRows',
  'selectLockedCells', 'sort', 'autoFilter', 'pivotTables', 'selectUnlockedCells']);
/** calcPr's attributes kept from the file (this program writes calcId and fullCalcOnLoad). */
const CALC_KEPT = new Set(['calcMode', 'fullPrecision', 'calcOnSave', 'concurrentCalc', 'concurrentManualCount', 'forceFullCalc', 'iterate', 'iterateCount', 'iterateDelta', 'refMode']);

/** An element's attributes (of no namespace) that pass `keep`, as XML text. */
const keptAttrs = (el: Element, keep: (name: string) => boolean): string =>
  Array.from(el.attributes).filter((a) => !a.namespaceURI && keep(a.name)).map((a) => ` ${a.name}="${xmlAttr(a.value)}"`).join('');

/** Which panes a sheet view has: frozen rows and columns by their number, a split window by its bars. */
export const paneKey = (rows: number, cols: number, frozen = false): string =>
  !rows && !cols ? 'none' : frozen ? `frozen:${rows}:${cols}` : `split:${rows > 0}:${cols > 0}`;

/**
 * A sheet view's panes and selection as written here (`pane`), with the file's scroll position
 * and selections in their place while the panes are the same (`key`).
 */
export function keptPanes(k: ExcelSheetKept | undefined, key: string, pane: string): string {
  const p = k?.panes;
  if (!p || p.key !== key) return pane;
  const out = p.topLeft ? pane.replace(/(<pane [^>]*topLeftCell=")[^"]*"/, `$1${xmlAttr(p.topLeft)}"`) : pane;
  return p.selection ? out.replace(/<selection [^>]*\/>/g, '') + p.selection : out;
}

/** The sheet view's own topLeftCell attribute from the file, while the panes are the same (`key`). */
export function keptViewTopLeft(k: ExcelSheetKept | undefined, key: string): string {
  const p = k?.panes;
  return p && p.key === key && p.viewTopLeft ? ` topLeftCell="${xmlAttr(p.viewTopLeft)}"` : '';
}

/**
 * The sheet view's topLeftCell with panes frozen: the frozen part's first row and column (null
 * for a way not frozen, which keeps the file's place across while the panes are the same).
 */
export function frozenViewTopLeft(k: ExcelSheetKept | undefined, key: string, top: number | null, left: number | null): string {
  const p = k?.panes;
  const kept = p && p.key === key && p.viewTopLeft ? parseRange(p.viewTopLeft) : null;
  const r = top ?? kept?.r1 ?? 0, c = left ?? kept?.c1 ?? 0;
  return r || c ? ` topLeftCell="${cellName(r, c)}"` : '';
}

/** A workbook's settings that only Excel uses (undefined when it has none). */
export function readBookKept(root: Element): ExcelBookKept | undefined {
  const out: ExcelBookKept = {};
  const prot = kid(root, 'workbookProtection');
  if (prot) out.protection = mainXml(prot);
  const sharing = kid(root, 'fileSharing');
  if (sharing) out.fileSharing = mainXml(sharing);
  const calc = kid(root, 'calcPr');
  const calcAttrs = calc ? keptAttrs(calc, (n) => CALC_KEPT.has(n)) : '';
  if (calcAttrs) out.calcAttrs = calcAttrs;
  return Object.keys(out).length ? out : undefined;
}

/** sheetProtection and protectedRanges, which go after sheetData. */
export const sheetProtectionXml = (k: ExcelSheetKept | undefined): string => (k?.protection ?? '') + (k?.protectedRanges ?? '');

/** A cell format's protection element (18.8.33), when it isn't Excel's default (locked, formula shown). */
export const cellProtectionXml = (st: { unlocked?: boolean; formulaHidden?: boolean }): string =>
  st.unlocked || st.formulaHidden ? `<protection${st.unlocked ? ' locked="0"' : ''}${st.formulaHidden ? ' hidden="1"' : ''}/>` : '';
