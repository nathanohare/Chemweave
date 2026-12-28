// Charts in Excel files, as the Office Open XML standard writes them (ECMA-376 part 1, 21.2:
// DrawingML charts): the chart part with its series, fitted lines (trendlines), error bars,
// axes and legend, and reading charts made in Excel back in. Each series keeps its cell
// references and a copy of its numbers (for programs that don't work them out).

import { parseNoDoctype } from './xml';
import { MAX_ROWS, MAX_COLS } from '../sheet/refs';
import { applyColorMods, customDash, dmlFraction, themeColorHex } from './dml-color';
import { drawingColour } from './xlsx-print';
import { xml, xmlAttr, hex6, kid, kids, onOff, emuOf, type Package, bareFormula } from './ooxml';
import type { Chart, ChartAxis, ChartKind, Series, SeriesData, SeriesFit, ErrorBars, MarkerShape, Bins, BoxOptions } from '../sheet/chart';
import { chartInk, MAX_LEVEL_CHARS, MAX_LEVEL_LABELS, nameIsRef, catTexts, pieShareFormat, seenChartId, isChartEx, hasLevels, doughnutHole, holeSize, comboAs, onSecondAxis, titleMarkup, titleRunsOf, type TitleRun } from '../sheet/chart';
import type { FitKind } from '../sheet/fit';
import { percentAxis, percentStacked, textRuns } from '../render/chart-draw';

export const C_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
export const CT_CHART = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
export const REL_CHART = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';
/** Excel 2016's newer charts (histogram, box and whisker…): their own part, and the namespace a program must know to show them. */
export const CX_NS = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
export const CX1_NS = 'http://schemas.microsoft.com/office/drawing/2015/9/8/chartex';
export const CT_CHARTEX = 'application/vnd.ms-office.chartex+xml';
export const REL_CHARTEX = 'http://schemas.microsoft.com/office/2014/relationships/chartEx';
const CS_NS = 'http://schemas.microsoft.com/office/drawing/2012/chartStyle';
const CT_CHART_STYLE = 'application/vnd.ms-office.chartstyle+xml';
const CT_CHART_COLORS = 'application/vnd.ms-office.chartcolorstyle+xml';
const REL_CHART_STYLE = 'http://schemas.microsoft.com/office/2011/relationships/chartStyle';
const REL_CHART_COLORS = 'http://schemas.microsoft.com/office/2011/relationships/chartColorStyle';

/** The parts of a chart's look ([MS-ODRAWXML] 2.3.4.2), each with every entry the schema asks for, in its order. */
const STYLE_ENTRIES = ['axisTitle', 'categoryAxis', 'chartArea', 'dataLabel', 'dataPoint', 'dataPoint3D', 'dataPointLine', 'dataPointMarker',
  'dataPointWireframe', 'dataTable', 'downBar', 'dropLine', 'errorBar', 'floor', 'gridlineMajor', 'gridlineMinor', 'hiLoLine', 'leaderLine',
  'legend', 'plotArea', 'plotArea3D', 'seriesAxis', 'seriesLine', 'title', 'trendline', 'trendlineLabel', 'upBar', 'valueAxis', 'wall'];

/** A plain chart style part: the chart's own formatting says how it looks, so every entry only points at the theme. */
function chartStyleXml(): string {
  const entry = (tag: string) => `<cs:${tag}><cs:lnRef idx="0"/><cs:fillRef idx="0"/><cs:effectRef idx="0"/><cs:fontRef idx="minor"><a:schemeClr val="tx1"/></cs:fontRef></cs:${tag}>`;
  return `<cs:chartStyle xmlns:cs="${CS_NS}" xmlns:a="${A_NS}" id="201">${STYLE_ENTRIES.map(entry).join('')}</cs:chartStyle>`;
}

/** A chart colour part: the theme's six accents in turn, then lighter and darker turns of them. */
/** How Office changes the six accents each time it has given all of them: how much of the brightness is kept, and what is added, in thousandths of a percent. */
const COLOR_TURNS: readonly (readonly number[])[] = [[], [60000], [80000, 20000], [80000], [60000, 40000], [50000]];
function chartColorsXml(): string {
  const accents = [1, 2, 3, 4, 5, 6].map((i) => `<a:schemeClr val="accent${i}"/>`).join('');
  const turns = COLOR_TURNS
    .map(([mod, off]) => `<cs:variation>${mod ? `<a:lumMod val="${mod}"/>` : ''}${off ? `<a:lumOff val="${off}"/>` : ''}</cs:variation>`).join('');
  return `<cs:colorStyle xmlns:cs="${CS_NS}" xmlns:a="${A_NS}" meth="cycle" id="10">${accents}${turns}</cs:colorStyle>`;
}

/**
 * Give a newer chart part (chartEx) its style and colour parts, beside it as style`n`.xml and
 * colors`n`.xml. Office writes them with every chartEx and asks to repair a file whose chartEx
 * has none (Word won't open it at all).
 */
export function addChartExStyle(pkg: Package, chartPath: string, n: number): void {
  const dir = chartPath.split('/').slice(0, -1).join('/');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  pkg.add(`${dir}/style${n}.xml`, head + chartStyleXml(), CT_CHART_STYLE);
  pkg.add(`${dir}/colors${n}.xml`, head + chartColorsXml(), CT_CHART_COLORS);
  pkg.relate(chartPath, REL_CHART_STYLE, `style${n}.xml`);
  pkg.relate(chartPath, REL_CHART_COLORS, `colors${n}.xml`);
}

// ---------------------------------------------------------------- writing

const v = (tag: string, val: string | number | boolean) => `<c:${tag} val="${typeof val === 'boolean' ? (val ? 1 : 0) : xml(String(val))}"/>`;
const ref = (t: string | undefined) => (t ?? '').replace(/^=/, '');
const fill = (c: string) => `<a:solidFill><a:srgbClr val="${hex6(c)}"/></a:solidFill>`;
const DASH: Record<string, string> = { dash: 'dash', dot: 'sysDot' };

/**
 * A title's paragraphs of runs (a:r), each with its look: k_{obs} and s^{-1} set lower and higher
 * (as Excel's own sub- and superscripts), and the bold, italic and underlined text and the
 * paragraphs of the title's own runs while it is still what they say (titleRunsOf).
 */
function titleParas(text: string, own: readonly TitleRun[] | undefined, sizePt: number, bold: boolean): string[] {
  const rich = titleRunsOf(text, own);
  const runs: TitleRun[] = rich ? [...rich] : textRuns(text).map((r) => ({ text: r.t, ...(r.pos === 'sub' ? { sub: true } : r.pos === 'sup' ? { sup: true } : {}) }));
  const paras: string[] = [''];
  for (const r of runs) {
    if (r.text === '\n') { paras.push(''); continue; }
    const base = r.sub ? ' baseline="-25000"' : r.sup ? ' baseline="30000"' : '';
    paras[paras.length - 1] += `<a:r><a:rPr lang="en-US" sz="${Math.round(sizePt * 100)}" b="${(r.bold ?? bold) ? 1 : 0}"${r.italic ? ' i="1"' : ''}${r.underline ? ' u="sng"' : ''}${base}/><a:t>${xml(r.text)}</a:t></a:r>`;
  }
  return paras;
}

/** Text with k_{obs} and s^{-1} as runs set lower and higher, and a file's own looks kept (titleParas). */
function richText(text: string, sizePt: number, bold = false, own?: readonly TitleRun[]): string {
  const def = `<a:pPr><a:defRPr sz="${Math.round(sizePt * 100)}" b="${bold ? 1 : 0}"/></a:pPr>`;
  return `<c:tx><c:rich><a:bodyPr/><a:lstStyle/>${titleParas(text, own, sizePt, bold).map((p) => `<a:p>${def}${p}</a:p>`).join('')}</c:rich></c:tx>`;
}

const titleXml = (text: string | undefined, sizePt: number, bold = false, own?: readonly TitleRun[]) => (text ? `<c:title>${richText(text, sizePt, bold, own)}<c:overlay val="0"/></c:title>` : '');

function numRef(f: string | undefined, values: number[], /** The cells' number formats, where the data has them (one for all of them, or one each). */ fmts?: string | (string | undefined)[]): string {
  // (one format for the cache and the cells' own beside the points that differ: c:pt's formatCode, ECMA-376 Part 1, 21.2.2)
  const each = typeof fmts === 'string' ? undefined : fmts;
  const code = typeof fmts === 'string' ? fmts : fmts?.find((x) => x) ?? 'General';
  const pts = values.map((x, i) => (Number.isFinite(x) ? `<c:pt idx="${i}"${each && (each[i] ?? 'General') !== code ? ` formatCode="${xml(each[i] ?? 'General')}"` : ''}><c:v>${x}</c:v></c:pt>` : '')).join('');
  const cache = `<c:numCache><c:formatCode>${xml(code)}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache>`;
  return f ? `<c:numRef><c:f>${xml(ref(f))}</c:f>${cache}</c:numRef>` : `<c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numLit>`;
}

function strRef(f: string, values: string[]): string {
  const pts = values.map((x, i) => `<c:pt idx="${i}"><c:v>${xml(x)}</c:v></c:pt>`).join('');
  return `<c:strRef><c:f>${xml(ref(f))}</c:f><c:strCache><c:ptCount val="${values.length}"/>${pts}</c:strCache></c:strRef>`;
}

/**
 * Category labels in several levels (c:multiLvlStrRef, ECMA-376 part 1, 21.2.2.115), with their
 * cache (21.2.2.116): the innermost level first, an outer level's label only where its group starts.
 */
function multiLvlStrRef(f: string, inner: string[], outer: string[][]): string {
  const lvl = (vals: string[], all: boolean) => `<c:lvl>${vals.map((x, i) => (all || x !== '' ? `<c:pt idx="${i}"><c:v>${xml(x)}</c:v></c:pt>` : '')).join('')}</c:lvl>`;
  return `<c:multiLvlStrRef><c:f>${xml(ref(f))}</c:f><c:multiLvlStrCache><c:ptCount val="${inner.length}"/>${lvl(inner, true)}${outer.map((o) => lvl(o, false)).join('')}</c:multiLvlStrCache></c:multiLvlStrRef>`;
}

// Excel's trendline for each fit: a first-order decay is its exponential and a Hammett line its
// straight line; the other chemistry fits have none (our own copy of the chart keeps them).
const FIT_TYPE: Record<FitKind, [string, number?] | null> = {
  linear: ['linear'], poly2: ['poly', 2], poly3: ['poly', 3], poly4: ['poly', 4], poly5: ['poly', 5], poly6: ['poly', 6], exp: ['exp'], log: ['log'], power: ['power'],
  order1: ['exp'], hammett: ['linear'], order2: null, arrhenius: null, eyring: null,
};

/**
 * The fit Excel is given for a series' fit, as it reads back from Excel's trendline ('' for none): a
 * first-order decay comes back as an exponential, and a second-order, Arrhenius or Eyring fit not at all
 * (so a trendline Excel can't hold, such as a moving average, can't be told from none).
 */
export function excelFitKind(f: SeriesFit | undefined): string {
  if (!f) return '';
  // (only the fits there are: a kind from a file's kept chart could be anything, 'constructor' too, and
  // never stands in for Excel's)
  if (typeof f.kind !== 'string' || !Object.prototype.hasOwnProperty.call(FIT_TYPE, f.kind)) return '?';
  const t = FIT_TYPE[f.kind];
  // (with what Excel is given of it, so a trendline changed in Excel counts as changed)
  return t ? [t.join(''), f.intercept ?? '', f.forward || '', f.backward || '', !!f.showEq, !!f.showR2].join('|') : '';
}

/** A trendline; `paint`: its series' fill, which it takes where it has no color of its own. */
function trendlineXml(f: SeriesFit, paint: string): string {
  const t = Object.prototype.hasOwnProperty.call(FIT_TYPE, f.kind) ? FIT_TYPE[f.kind] : null;
  if (!t) return '';
  const [type, order] = t;
  return `<c:trendline><c:spPr><a:ln w="19050" cap="rnd">${f.color ? fill(f.color) : f.scheme ? `<a:solidFill>${f.scheme}</a:solidFill>` : paint}<a:prstDash val="sysDash"/></a:ln></c:spPr>` +
    `${v('trendlineType', type)}${order ? v('order', order) : ''}` +
    `${f.forward ? v('forward', f.forward) : ''}${f.backward ? v('backward', f.backward) : ''}${f.intercept !== undefined ? v('intercept', f.intercept) : ''}` +
    `${v('dispRSqr', !!f.showR2)}${v('dispEq', !!f.showEq)}` +
    (f.showEq || f.showR2 ? `<c:trendlineLbl><c:numFmt formatCode="General" sourceLinked="0"/></c:trendlineLbl>` : '') +
    `</c:trendline>`;
}

function errBarsXml(e: ErrorBars, scatter: boolean, d: SeriesData | undefined, ink: string): string {
  const type = e.kind === 'fixed' ? 'fixedVal' : e.kind === 'percent' ? 'percentage' : e.kind === 'stdev' ? 'stdDev' : 'cust';
  // (the amounts beside each reference, for programs that draw the bars before the cells are opened; of bars one way only, the
  // other side's are not worked out, chartData, and that reference goes without)
  const amounts = (f: string, which: 'plus' | 'minus') => {
    const on = f === e.plus && (!e.minus || e.minus === e.plus) && e.dir ? e.dir : which, xs = !e.dir || e.dir === on ? d?.[on] : undefined;
    return xs ? numRef(f, xs) : `<c:numRef><c:f>${xml(ref(f))}</c:f></c:numRef>`;
  };
  const custom = e.kind === 'cells' && e.plus ? `<c:plus>${amounts(e.plus, 'plus')}</c:plus><c:minus>${amounts(e.minus ?? e.plus, 'minus')}</c:minus>` : '';
  // the bars' direction: errBarType (c:errBarType: both, plus or minus)
  return `<c:errBars>${scatter ? v('errDir', 'y') : ''}${v('errBarType', e.dir ?? 'both')}${v('errValType', type)}${v('noEndCap', false)}${custom}` +
    `${e.kind !== 'cells' ? v('val', e.value ?? (e.kind === 'percent' ? 5 : 1)) : ''}<c:spPr><a:ln w="9525">${fill(ink)}</a:ln></c:spPr></c:errBars>`;
}

/**
 * A mass spectrum's sticks, as Excel draws them: error bars from each point to zero (minus 100 %
 * of the value, which Excel takes with its sign, so peaks below zero run up to it), with no caps,
 * in the series' colour.
 */
function sticksXml(paint: string, width: number): string {
  return `<c:errBars>${v('errDir', 'y')}${v('errBarType', 'minus')}${v('errValType', 'percentage')}${v('noEndCap', true)}${v('val', 100)}` +
    `<c:spPr><a:ln w="${Math.round(width * 9525)}" cap="flat">${paint}</a:ln></c:spPr></c:errBars>`;
}

const MARKER_NAME: Record<MarkerShape, string> = { circle: 'circle', square: 'square', diamond: 'diamond', triangle: 'triangle', cross: 'x', none: 'none' };

function axisXml(kind: 'cat' | 'val', id: number, cross: number, pos: string, a: ChartAxis, deleteIt: boolean, grid: boolean, crossBetween?: string, labels: 'nextTo' | 'low' | 'high' = 'nextTo', crosses = 'autoZero', oneLevel = false): string {
  const scaling = `<c:scaling>${a.log ? v('logBase', 10) : ''}${v('orientation', a.reverse ? 'maxMin' : 'minMax')}${kind === 'val' && a.max !== undefined ? v('max', a.max) : ''}${kind === 'val' && a.min !== undefined ? v('min', a.min) : ''}</c:scaling>`;
  const gridXml = grid ? `<c:majorGridlines><c:spPr><a:ln w="9525">${fill('#d9d9d9')}</a:ln></c:spPr></c:majorGridlines>` : '';
  const fmt = `<c:numFmt formatCode="${xml(a.numFmt ?? 'General')}" sourceLinked="${a.numFmt ? 0 : 1}"/>`;
  const common = `${v('axId', id)}${scaling}${v('delete', deleteIt)}${v('axPos', pos)}${gridXml}${titleXml(a.title, 10, false, a.titleRuns)}${fmt}` +
    `${v('majorTickMark', 'out')}${v('minorTickMark', 'none')}${v('tickLblPos', labels)}<c:spPr><a:ln w="9525">${fill('#bfbfbf')}</a:ln></c:spPr>${v('crossAx', cross)}${v('crosses', crosses)}`;
  if (kind === 'cat') return `<c:catAx>${common}${v('auto', true)}${v('lblAlgn', 'ctr')}${v('lblOffset', 100)}${v('noMultiLvlLbl', oneLevel)}</c:catAx>`;
  return `<c:valAx>${common}${crossBetween ? v('crossBetween', crossBetween) : ''}${a.step ? v('majorUnit', a.step) : ''}</c:valAx>`;
}

/** How a series is written: the kind of chart group it goes in. */
type SerKind = 'scatter' | 'line' | 'column' | 'bar' | 'area' | 'pie' | 'bubble' | 'radar';

/** One series, as the chart group of its kind takes it (ECMA-376 21.2.2: each group's series has its own order of parts). */
function serXml(c: Chart, s: Series, i: number, d: SeriesData | undefined, kind: SerKind): string {
  const scatter = kind === 'scatter', pie = kind === 'pie', bubble = kind === 'bubble', radar = kind === 'radar';
  const color = d?.color ?? '#4472c4';
  // (a colour of the workbook's theme, as the file had it, while the series has none of its own)
  const paint = (c: string) => (!s.color && s.scheme ? `<a:solidFill>${s.scheme}</a:solidFill>` : fill(c));
  const name = nameIsRef(s) ? `<c:tx>${strRef(s.name!, [d?.name ?? ''])}</c:tx>` : s.name ? `<c:tx><c:v>${xml(s.name)}</c:v></c:tx>` : '';
  const lineOn = kind === 'line' || (radar && !c.filled) ? s.line !== false : !!s.line;
  const lineLike = scatter || kind === 'line' || (radar && !c.filled);
  const sp = pie ? '' : lineLike
    ? `<c:spPr>${lineOn ? `<a:ln w="${Math.round((s.lineWidth ?? 2) * 9525)}" cap="rnd">${paint(color)}${s.dash && s.dash !== 'solid' ? `<a:prstDash val="${DASH[s.dash]}"/>` : ''}<a:round/></a:ln>` : '<a:ln w="19050"><a:noFill/></a:ln>'}</c:spPr>`
    : bubble ? `<c:spPr><a:solidFill><a:srgbClr val="${hex6(color)}"><a:alpha val="75000"/></a:srgbClr></a:solidFill><a:ln w="9525">${fill(color)}</a:ln></c:spPr>`
      : `<c:spPr>${paint(color)}</c:spPr>`;
  const sticks = scatter && !!s.sticks;
  // (a size of 0 draws no marker; Excel's sizes run from 2 to 72, so it is written as symbol none,
  // ECMA-376 Part 1, 21.2.3.27 ST_MarkerStyle)
  const markerShape = s.markerSize !== undefined && !(s.markerSize > 0) ? 'none' : s.marker ?? (scatter && !sticks ? 'circle' : 'none');
  const marker = lineLike ? `<c:marker>${v('symbol', MARKER_NAME[markerShape])}${markerShape !== 'none' ? `${v('size', Math.max(2, Math.min(72, Math.round((s.markerSize ?? 7) * 0.75))))}<c:spPr>${paint(color)}<a:ln w="9525">${paint(color)}</a:ln></c:spPr>` : ''}</c:marker>` : '';
  const showX = scatter && !!s.labelX;
  // (a pie's percentages alone: with the percent sign they are drawn with, and none where they aren't drawn in that format, 0.0" mg")
  const labelFmt = pie && !s.pieLabels ? pieShareFormat(s.labelFmt) : s.labelFmt;
  const lblFmt = labelFmt ? `<c:numFmt formatCode="${xml(labelFmt)}" sourceLinked="0"/>` : '';
  // labels of peaks drawn downwards go under them
  const below = sticks && (d?.ys ?? []).some((y) => y < 0) && !(d?.ys ?? []).some((y) => y > 0);
  const dLbls = s.labels ? `<c:dLbls>${lblFmt}${showX || sticks ? v('dLblPos', below ? 'b' : 't') : ''}${v('showLegendKey', false)}${v('showVal', pie ? !!s.pieLabels : !showX)}${v('showCatName', showX)}${v('showSerName', false)}${v('showPercent', pie && s.pieLabels !== 'value')}${v('showBubbleSize', false)}${pie && s.pieLabels === 'both' ? '<c:separator>; </c:separator>' : ''}</c:dLbls>` : '';
  const trend = s.fit && !pie && !radar ? trendlineXml(s.fit, paint(color)) : '';
  const errs = sticks ? sticksXml(paint(color), s.lineWidth ?? 1.5) : s.errors && !pie && !radar ? errBarsXml(s.errors, scatter || bubble, d, chartInk(c)) : '';
  const xs = d?.xs ?? [], ys = d?.ys ?? [], yFmts = scatter && s.labelX ? undefined : d?.fmts;
  // (numbers only where the cells hold numbers: a label typed as text, 001, has no number to cache;
  // and only where the label is that number: rows of the same label combined (groupSeries) are
  // plotted at 1, 2, ... under labels such as Pd and Ni; outside review of PR #1300)
  // (labels give a number to 10 figures, cellLabel)
  const isNumber = (t: string, x: number) => Number.isFinite(x) && t.trim() !== '' && Math.abs(Number(t) - x) <= 1e-9 * Math.max(1, Math.abs(x));
  const catNumbers = s.x && d ? d.cats.every((t, j) => t === '' || isNumber(t, xs[j])) : false;
  // (labels in several levels go back as such, while the categories are still the block's innermost level: chartData)
  const cat = s.x ? (!scatter && !bubble && s.xLevels && d?.levels?.length ? multiLvlStrRef(s.xLevels, catTexts(d), d.levels) : scatter || bubble || catNumbers ? numRef(s.x, xs, scatter && s.labelX ? d?.fmts : d?.catFmt) : strRef(s.x, d ? catTexts(d) : [])) : '';
  const head = `${v('idx', i)}${v('order', i)}${name}${sp}`;
  if (bubble) {
    const sizes = `<c:bubbleSize>${numRef(s.size, d?.sizes ?? ys.map(() => 1))}</c:bubbleSize>`;
    return `<c:ser>${head}${v('invertIfNegative', false)}${dLbls}${trend}${errs}${cat ? `<c:xVal>${cat}</c:xVal>` : ''}<c:yVal>${numRef(s.y, ys, yFmts)}</c:yVal>${sizes}${v('bubble3D', false)}</c:ser>`;
  }
  const xy = scatter
    ? `${cat ? `<c:xVal>${cat}</c:xVal>` : ''}<c:yVal>${numRef(s.y, ys, yFmts)}</c:yVal>${v('smooth', !!s.smooth)}`
    : `${cat ? `<c:cat>${cat}</c:cat>` : ''}<c:val>${numRef(s.y, ys, yFmts)}</c:val>${kind === 'line' ? v('smooth', !!s.smooth) : ''}`;
  if (kind === 'column' || kind === 'bar') return `<c:ser>${head}${v('invertIfNegative', false)}${dLbls}${trend}${errs}${xy}</c:ser>`;
  if (kind === 'area') return `<c:ser>${head}${dLbls}${trend}${errs}${xy}</c:ser>`;
  if (pie) return `<c:ser>${head}${dLbls}${xy}</c:ser>`;
  if (radar) return `<c:ser>${head}${marker}${dLbls}${xy}</c:ser>`;
  return `<c:ser>${head}${marker}${dLbls}${trend}${errs}${xy}</c:ser>`;
}

/**
 * The series' category labels, outer levels and names as saved: no more than MAX_LEVEL_CHARS characters of them in
 * all (chartData keeps the outer levels to it alone): a label past it is saved empty (the chart keeps its
 * categories, only their text is left out). The same data, untouched, where it is within.
 */
export function cappedLabels(data: SeriesData[]): SeriesData[] {
  let total = 0;
  for (const d of data) {
    total += d.name.length;
    for (const x of d.cats) total += x.length;
    for (const x of d.texts ?? []) total += x.length;
    for (const l of d.levels ?? []) for (const x of l) total += x.length;
  }
  if (total <= MAX_LEVEL_CHARS) return data;
  let used = 0;
  const fit = (t: string): string => { if (used + t.length > MAX_LEVEL_CHARS) return ''; used += t.length; return t; };
  return data.map((d) => ({ ...d, name: fit(d.name), cats: d.cats.map(fit), ...(d.texts ? { texts: d.texts.map(fit) } : {}), ...(d.levels ? { levels: d.levels.map((l) => l.map(fit)) } : {}) }));
}

/** The chart part of a chart, with a copy of its numbers. */
export function chartXml(c: Chart, data: SeriesData[]): string {
  data = cappedLabels(data);
  if (isChartEx(c.kind)) return chartExXml(c, data);
  // a chart of levels is written as bars of the same cells (a bar for each level of each row), since
  // Excel draws no Sankey chart or decomposition tree and can't drill into a treemap; our own copy
  // brings it back when the file is opened here (sameChartData)
  if (hasLevels(c.kind)) {
    const { path: _drilled, ...asBars } = c;
    return chartXml({ ...asBars, kind: 'bar', legend: c.series.length > 1 ? 'right' : 'none' }, data);
  }
  const sizePt = (c.fontSize ?? 12) * 0.75;
  const all = (k: SerKind) => c.series.map((s, i) => serXml(c, s, i, data[i], k)).join('');
  const grouping = c.stacked ? (c.percent ? 'percentStacked' : 'stacked') : c.kind === 'column' || c.kind === 'bar' ? 'clustered' : 'standard';
  // (a 100% stacked chart's value axis as drawn here, percentAxis: in percent unless it has a format
  // of its own, as with the source's format Excel would show the shares as 0 to 1; and bounds only
  // where they are shares, as a maximum of 100 would run Excel's axis to 10000%)
  const pctAxis = (a: ChartAxis): ChartAxis => (percentStacked(c) ? percentAxis(a) : a);
  const ax = `${v('axId', 101)}${v('axId', 102)}`;
  // (an axis crosses the other one at its start, which Reverse puts at the far side. A value axis crosses at the other end then, c:crosses
  // max, so it is at the left or below, where it is drawn here. For categories only the labels go there: columns are drawn from where
  // their axis crosses. ECMA-376 Part 1, 21.2.3.47 ST_TickLblPos and 21.2.3.13 ST_Crosses)
  const beside = (other: ChartAxis) => (other.reverse ? 'high' : 'nextTo');
  const across = (other: ChartAxis) => (other.reverse ? 'max' : 'autoZero');
  let plot = '';
  switch (c.kind) {
    case 'scatter': case 'bubble': {
      const group = c.kind === 'scatter'
        ? `<c:scatterChart>${v('scatterStyle', 'lineMarker')}${v('varyColors', false)}${all('scatter')}${ax}</c:scatterChart>`
        : `<c:bubbleChart>${v('varyColors', false)}${all('bubble')}${v('bubbleScale', 100)}${v('showNegBubbles', false)}${ax}</c:bubbleChart>`;
      plot = group + axisXml('val', 101, 102, 'b', c.x, false, !!c.x.grid, 'midCat', c.y.reverse ? 'high' : 'low', across(c.y)) + axisXml('val', 102, 101, 'l', c.y, false, c.y.grid !== false, 'midCat', 'nextTo', across(c.x));
      break;
    }
    case 'line': case 'area':
      plot = `<c:${c.kind}Chart>${v('grouping', grouping)}${v('varyColors', false)}${all(c.kind)}${c.kind === 'line' ? v('marker', true) : ''}${ax}</c:${c.kind}Chart>` +
        axisXml('cat', 101, 102, 'b', c.x, false, !!c.x.grid, undefined, beside(c.y), 'autoZero', !!c.oneLevel) + axisXml('val', 102, 101, 'l', c.kind === 'area' || c.kind === 'line' ? pctAxis(c.y) : c.y, false, c.y.grid !== false, c.kind === 'area' ? 'midCat' : 'between', 'nextTo', across(c.x));
      break;
    case 'radar':
      plot = `<c:radarChart>${v('radarStyle', c.filled ? 'filled' : 'marker')}${v('varyColors', false)}${all('radar')}${ax}</c:radarChart>` +
        axisXml('cat', 101, 102, 'b', c.x, false, true, undefined, 'nextTo', 'autoZero', !!c.oneLevel) + axisXml('val', 102, 101, 'l', c.y, false, c.y.grid !== false, 'between');
      break;
    case 'column': case 'bar': {
      const bar = c.kind === 'bar';
      // a bar chart's categories run down its left side: they are its "y" axis here
      plot = `<c:barChart>${v('barDir', bar ? 'bar' : 'col')}${v('grouping', grouping)}${v('varyColors', false)}${all(c.kind)}${v('gapWidth', 80)}${c.stacked ? v('overlap', 100) : ''}${ax}</c:barChart>` +
        axisXml('cat', 101, 102, bar ? 'l' : 'b', bar ? c.y : c.x, false, bar ? !!c.y.grid : !!c.x.grid, undefined, beside(bar ? c.x : c.y), 'autoZero', !!c.oneLevel) +
        axisXml('val', 102, 101, bar ? 'b' : 'l', pctAxis(bar ? c.x : c.y), false, bar ? c.x.grid !== false : c.y.grid !== false, 'between', 'nextTo', across(bar ? c.y : c.x));
      break;
    }
    case 'combo': {
      // a group of columns and a group of lines on each axis used; the second axis's categories are hidden
      const groups: string[] = [];
      for (const right of [false, true]) {
        const ids = right ? `${v('axId', 103)}${v('axId', 104)}` : ax;
        const pick = (as: 'column' | 'line') => c.series.map((s, i) => (comboAs(s, i) === as && onSecondAxis(s, i) === right ? serXml(c, s, i, data[i], as) : '')).join('');
        const cols = pick('column'), lines = pick('line');
        if (cols) groups.push(`<c:barChart>${v('barDir', 'col')}${v('grouping', 'clustered')}${v('varyColors', false)}${cols}${v('gapWidth', 80)}${ids}</c:barChart>`);
        if (lines) groups.push(`<c:lineChart>${v('grouping', 'standard')}${v('varyColors', false)}${lines}${v('marker', true)}${ids}</c:lineChart>`);
      }
      const second = c.series.some((s, i) => onSecondAxis(s, i));
      // (with everything on the second axis there is no first one, and the categories shown are the second's)
      const first = !second || c.series.some((s, i) => !onSecondAxis(s, i));
      plot = groups.join('') + (first ? axisXml('cat', 101, 102, 'b', c.x, false, !!c.x.grid, undefined, beside(c.y), 'autoZero', !!c.oneLevel) + axisXml('val', 102, 101, 'l', c.y, false, c.y.grid !== false, 'between', 'nextTo', across(c.x)) : '') +
        // (the second axis's hidden categories run the way the first's do, and its values stay at the right: the start of reversed categories)
        (second ? (first ? axisXml('cat', 103, 104, 'b', c.x.reverse ? { reverse: true } : {}, true, false) : axisXml('cat', 103, 104, 'b', c.x, false, !!c.x.grid, undefined, beside(c.y2 ?? {}), 'autoZero', !!c.oneLevel)) + axisXml('val', 104, 103, 'r', c.y2 ?? {}, false, !!c.y2?.grid, 'between', 'nextTo', c.x.reverse ? 'autoZero' : 'max') : '');
      break;
    }
    case 'pie':
      plot = doughnutHole(c) === undefined
        ? `<c:pieChart>${v('varyColors', true)}${all('pie')}${v('firstSliceAng', 0)}</c:pieChart>`
        : `<c:doughnutChart>${v('varyColors', true)}${all('pie')}${v('firstSliceAng', 0)}${v('holeSize', doughnutHole(c)!)}</c:doughnutChart>`;
      break;
  }
  // Excel's automatic title, as the file had it
  const autoTitle = c.title ? undefined : c.autoTitle;
  const legend = c.legend === 'none' ? '' : `<c:legend>${v('legendPos', c.legend === 'right' ? 'r' : c.legend === 'top' ? 't' : 'b')}${v('overlay', false)}</c:legend>`;
  const bg = c.background === 'none' ? '<a:noFill/>' : fill(c.background ?? '#ffffff');
  const border = c.border === false ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="9525">${fill('#d9d9d9')}</a:ln>`;
  return `<c:chartSpace xmlns:c="${C_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}">${v('roundedCorners', false)}` +
    `<c:chart>${titleXml(c.title, c.titleSize ? c.titleSize * 0.75 : sizePt * 1.4, false, c.titleRuns)}${autoTitle === 'title' ? '<c:title><c:overlay val="0"/></c:title>' : ''}${v('autoTitleDeleted', !c.title && !autoTitle)}<c:plotArea><c:layout/>${plot}</c:plotArea>${legend}` +
    `${v('plotVisOnly', !c.showHidden)}${v('dispBlanksAs', 'gap')}</c:chart>` +
    `<c:spPr>${bg}${border}</c:spPr>` +
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(sizePt * 100)}">${fill(chartInk(c))}${c.font ? `<a:latin typeface="${xml(c.font)}"/>` : ''}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>` +
    `</c:chartSpace>`;
}

// ---------------------------------------------------------------- Excel 2016's newer charts

/** Text with sub- and superscripts, in a newer chart's own form. */
function richEx(text: string, sizePt: number, own?: readonly TitleRun[]): string {
  const def = `<a:pPr algn="ctr"><a:defRPr sz="${Math.round(sizePt * 100)}" b="0"/></a:pPr>`;
  return `<cx:tx><cx:rich><a:bodyPr rot="0" spcFirstLastPara="1" vertOverflow="ellipsis" vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr" anchorCtr="1"/><a:lstStyle/>${titleParas(text, own, sizePt, false).map((p) => `<a:p>${def}${p}</a:p>`).join('')}</cx:rich></cx:tx>`;
}

const exNum = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? undefined : String(x));
const exAttrs = (o: Record<string, string | undefined>) => Object.entries(o).filter(([, x]) => x !== undefined).map(([k, x]) => ` ${k}="${xml(x!)}"`).join('');

/**
 * A histogram or box and whisker chart, as Excel 2016 and later keep them (the chartEx part): the
 * numbers of each series as a block of data with its reference, the series with how they are
 * binned or what of the boxes is shown, and the axes.
 */
export function chartExXml(c: Chart, data: SeriesData[]): string {
  const sizePt = (c.fontSize ?? 12) * 0.75;
  const hist = c.kind === 'histogram';
  const series = hist ? c.series.slice(0, 1) : c.series;
  const blocks = series.map((s, i) => {
    const d = data[i];
    const ys = d?.ys ?? [];
    const pts = ys.map((y, j) => (Number.isFinite(y) ? `<cx:pt idx="${j}">${y}</cx:pt>` : '')).join('');
    // (labels in several levels: the block of them all, and a cx:lvl for each, the innermost first, an outer label where its group starts)
    const levels = s.xLevels && d?.levels?.length ? d.levels : null;
    const lvl = (labels: string[], every: boolean) => `<cx:lvl ptCount="${d?.cats.length ?? 0}">${labels.map((t, j) => (every || t !== '' ? `<cx:pt idx="${j}">${xml(t)}</cx:pt>` : '')).join('')}</cx:lvl>`;
    const cats = s.x && !hist ? `<cx:strDim type="cat"><cx:f>${xml(ref(levels ? s.xLevels : s.x))}</cx:f>${lvl(d ? catTexts(d) : [], true)}${(levels ?? []).map((l) => lvl(l, false)).join('')}</cx:strDim>` : '';
    return `<cx:data id="${i}">${cats}<cx:numDim type="val"><cx:f>${xml(ref(s.y))}</cx:f><cx:lvl ptCount="${ys.length}" formatCode="General">${pts}</cx:lvl></cx:numDim></cx:data>`;
  }).join('');
  const o = c.boxes ?? {}, b = c.bins ?? {};
  const sers = series.map((s, i) => {
    const d = data[i];
    const name = nameIsRef(s) ? `<cx:tx><cx:txData><cx:f>${xml(ref(s.name!))}</cx:f><cx:v>${xml(d?.name ?? '')}</cx:v></cx:txData></cx:tx>`
      : s.name ? `<cx:tx><cx:txData><cx:v>${xml(s.name)}</cx:v></cx:txData></cx:tx>` : '';
    const sp = `<cx:spPr>${hist ? fill(d?.color ?? '#4472c4') : `<a:solidFill><a:srgbClr val="${hex6(d?.color ?? '#4472c4')}"><a:alpha val="30000"/></a:srgbClr></a:solidFill>`}<a:ln w="${hist ? 9525 : 15875}">${fill(hist ? '#ffffff' : d?.color ?? '#4472c4')}</a:ln></cx:spPr>`;
    const labels = s.labels ? `<cx:dataLabels pos="outEnd"><cx:visibility seriesName="0" categoryName="0" value="1"/></cx:dataLabels>` : '';
    const layout = hist
      ? `<cx:binning intervalClosed="r"${exAttrs({ underflow: exNum(b.underflow), overflow: exNum(b.overflow) })}>${b.width ? `<cx:binSize val="${b.width}"/>` : b.count ? `<cx:binCount val="${Math.round(b.count)}"/>` : ''}</cx:binning>`
      : `<cx:visibility meanLine="${o.meanLine ? 1 : 0}" meanMarker="${o.mean === false ? 0 : 1}" nonoutliers="${o.points ? 1 : 0}" outliers="${o.outliers === false ? 0 : 1}"/><cx:statistics quartileMethod="${o.quartiles ?? 'exclusive'}"/>`;
    const uid = `{${(c.id >>> 0).toString(16).padStart(8, '0')}-0000-4000-8000-${i.toString(16).padStart(12, '0')}}`;
    return `<cx:series layoutId="${hist ? 'clusteredColumn' : 'boxWhisker'}" uniqueId="${uid}" formatIdx="${i}">${name}${sp}${labels}<cx:dataId val="${i}"/><cx:layoutPr>${layout}</cx:layoutPr></cx:series>`;
  }).join('');
  // the chart's title has a place; an axis title has none ([MS-ODRAWXML] CT_AxisTitle), and Office won't open one that does
  const title = (t: string | undefined, size: number, own?: TitleRun[]) => (t ? `<cx:title pos="t" align="ctr" overlay="0">${richEx(t, size, own)}</cx:title>` : '');
  const axisTitle = (a: ChartAxis) => (a.title ? `<cx:title>${richEx(a.title, 10, a.titleRuns)}</cx:title>` : '');
  const gridEx = (on: boolean) => (on ? `<cx:majorGridlines><cx:spPr><a:ln w="9525">${fill('#d9d9d9')}</a:ln></cx:spPr></cx:majorGridlines>` : '');
  const numFmt = (a: ChartAxis) => (a.numFmt ? `<cx:numFmt formatCode="${xml(a.numFmt)}" sourceLinked="0"/>` : '');
  const axes = `<cx:axis id="0"><cx:catScaling${hist ? ' gapWidth="0"' : ' gapWidth="1"'}/>${axisTitle(c.x)}${gridEx(!!c.x.grid)}<cx:tickLabels/></cx:axis>` +
    `<cx:axis id="1"><cx:valScaling${exAttrs({ max: exNum(c.y.max), min: exNum(c.y.min), majorUnit: exNum(c.y.step) })}/>${axisTitle(c.y)}${gridEx(c.y.grid !== false)}<cx:tickLabels/>${numFmt(c.y)}</cx:axis>`;
  const legend = c.legend === 'none' ? '' : `<cx:legend pos="${c.legend === 'right' ? 'r' : c.legend === 'top' ? 't' : 'b'}" align="ctr" overlay="0"/>`;
  const bg = c.background === 'none' ? '<a:noFill/>' : fill(c.background ?? '#ffffff');
  const border = c.border === false ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="9525">${fill('#d9d9d9')}</a:ln>`;
  return `<cx:chartSpace xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:cx="${CX_NS}">` +
    `<cx:chartData>${blocks}</cx:chartData>` +
    `<cx:chart>${title(c.title, c.titleSize ? c.titleSize * 0.75 : sizePt * 1.4, c.titleRuns)}<cx:plotArea><cx:plotAreaRegion>${sers}</cx:plotAreaRegion>${axes}</cx:plotArea>${legend}</cx:chart>` +
    `<cx:spPr>${bg}${border}</cx:spPr>` +
    `<cx:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(sizePt * 100)}">${fill(chartInk(c))}${c.font ? `<a:latin typeface="${xml(c.font)}"/>` : ''}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></cx:txPr>` +
    `</cx:chartSpace>`;
}

/**
 * The levels of a newer chart's categories (cx:strDim with a cx:lvl for each, the innermost first: [MS-ODRAWXML]
 * CT_StringDimension), each one column or row of the reference; null for labels in one level.
 */
export function exLevels(dim: Element): ReturnType<typeof levelBlock> {
  const lvls = kids(dim, 'lvl');
  if (lvls.length < 2) return null;
  // (which way they run: as the numbers beside them in the same block of data)
  const y = kids(dim.parentElement, 'numDim').find((e) => e.getAttribute('type') === 'val');
  return levelBlock(kid(dim, 'f')?.textContent ?? '', lvls.length, Number(lvls[0].getAttribute('ptCount') ?? 0) || 0, refAcross(kid(y ?? null, 'f')?.textContent));
}

/** Read a histogram or box and whisker chart from Excel 2016's newer chart part; null for the kinds this can't show (treemaps, maps…). */
export function readChartExXml(doc: Document, at: Chart['at'], w: number, h: number, id: number): { chart: Chart; partial: boolean } | null {
  const root = doc.documentElement;
  const blocks = new Map<string, { y?: string; x?: string; xLevels?: string }>();
  for (const d of kids(kid(root, 'chartData'), 'data')) {
    const f = (dim: string, type: string) => kids(d, dim).find((e) => e.getAttribute('type') === type);
    const cat = f('strDim', 'cat') ?? f('numDim', 'cat') ?? null;
    const lb = cat ? exLevels(cat) : null;
    blocks.set(d.getAttribute('id') ?? '', {
      y: kid(f('numDim', 'val') ?? null, 'f')?.textContent ?? undefined, x: lb ? lb.ref(0) : kid(cat, 'f')?.textContent ?? undefined,
      ...(lb ? { xLevels: lb.block } : {}),
    });
  }
  const ch = kid(root, 'chart');
  const plot = kid(ch, 'plotArea');
  const sers = kids(kid(plot, 'plotAreaRegion'), 'series');
  const layout = (e: Element) => e.getAttribute('layoutId') ?? '';
  let kind: ChartKind | null = null;
  if (sers.some((e) => layout(e) === 'boxWhisker')) kind = 'box';
  else if (sers.some((e) => layout(e) === 'clusteredColumn' && kid(e, 'layoutPr', 'binning'))) kind = 'histogram';
  if (!kind) return null;
  const mine = sers.filter((e) => layout(e) === (kind === 'box' ? 'boxWhisker' : 'clusteredColumn'));
  const series: Series[] = [];
  const chart: Chart = { id, kind, series, x: {}, y: {}, legend: 'none', at, w: Math.max(80, Math.round(w)), h: Math.max(80, Math.round(h)) };
  for (const e of mine) {
    const blk = blocks.get(kid(e, 'dataId')?.getAttribute('val') ?? '');
    if (!blk?.y) continue;
    const s: Series = { y: withEq(blk.y)! };
    // (labels in several levels: the innermost as the labels, and the block of them all, as in the older charts, readSeries)
    if (blk.x && kind === 'box') { s.x = withEq(blk.x); if (blk.xLevels) s.xLevels = withEq(blk.xLevels); }
    const txd = kid(e, 'tx', 'txData');
    const nf = kid(txd, 'f')?.textContent;
    if (nf) s.name = withEq(nf);
    else if (kid(txd, 'v')?.textContent) {
      s.name = kid(txd, 'v')!.textContent!;
      if (s.name.startsWith('=')) s.nameText = true;
    }
    const sp = kid(e, 'spPr');
    // (the fill's own colour, not a line's beside it)
    const paint = paintIn(sp);
    if (paint?.color) s.color = paint.color; else if (paint?.scheme) s.scheme = paint.scheme;
    if (onOff(kid(e, 'dataLabels', 'visibility')?.getAttribute('value'))) s.labels = true;
    const lp = kid(e, 'layoutPr');
    if (kind === 'histogram') {
      const bn = kid(lp, 'binning');
      const bins: Bins = {};
      const size = Number(kid(bn, 'binSize')?.getAttribute('val')), count = Number(kid(bn, 'binCount')?.getAttribute('val'));
      if (size > 0) bins.width = size; else if (count > 0) bins.count = count;
      const under = Number(bn?.getAttribute('underflow') ?? NaN), over = Number(bn?.getAttribute('overflow') ?? NaN);
      if (Number.isFinite(under)) bins.underflow = under;
      if (Number.isFinite(over)) bins.overflow = over;
      if (Object.keys(bins).length) chart.bins = bins;
    } else if (!chart.boxes) {
      const vis = kid(lp, 'visibility'), st = kid(lp, 'statistics');
      const on = (a: string, dflt: boolean) => { const t = vis?.getAttribute(a); return t === null || t === undefined ? dflt : t === '1' || t === 'true'; };
      const o: BoxOptions = {};
      if (!on('meanMarker', true)) o.mean = false;
      if (on('meanLine', false)) o.meanLine = true;
      if (!on('outliers', true)) o.outliers = false;
      if (on('nonoutliers', false)) o.points = true;
      if (st?.getAttribute('quartileMethod') === 'inclusive') o.quartiles = 'inclusive';
      if (Object.keys(o).length) chart.boxes = o;
    }
    series.push(s);
  }
  if (!series.length) return null;
  for (const ax of kids(plot, 'axis')) {
    const a: ChartAxis = {};
    putTitle(a, readTitle(kid(ax, 'title')));
    a.grid = !!kid(ax, 'majorGridlines');
    const vs = kid(ax, 'valScaling');
    if (vs) {
      for (const [attr, key] of [['min', 'min'], ['max', 'max'], ['majorUnit', 'step']] as const) {
        const x = Number(vs.getAttribute(attr) ?? NaN);
        if (Number.isFinite(x)) a[key] = x;
      }
      const code = kid(ax, 'numFmt')?.getAttribute('formatCode');
      if (code && code !== 'General') a.numFmt = code;
      chart.y = a;
    } else if (kid(ax, 'catScaling')) chart.x = a;
  }
  const legendEl = kid(ch, 'legend');
  const pos = legendEl?.getAttribute('pos');
  chart.legend = !legendEl ? 'none' : pos === 'b' ? 'bottom' : pos === 't' ? 'top' : 'right';
  const chartTitle = readTitle(kid(ch, 'title'));
  putTitle(chart, chartTitle);
  const chartSp = kid(root, 'spPr');
  setGround(chart, chartSp);
  // the chart's own text size and the title's, as for the older chart part (readChartXml), so a
  // title's size kept here is not taken for one changed in Excel
  const sz = Number(kid(root, 'txPr', 'p', 'pPr', 'defRPr')?.getAttribute('sz') ?? 0);
  if (sz && Math.abs(sz / 100 / 0.75 - 12) > 0.5) chart.fontSize = Math.round((sz / 100 / 0.75) * 10) / 10;
  if (chart.title && chartTitle.size) {
    const own = Math.round((chartTitle.size / 0.75) * 100) / 100;
    if (Math.abs(own - (chart.fontSize ?? 12) * 1.4) > 0.5) chart.titleSize = own;
  }
  seenChartId(id);
  return { chart, partial: mine.length < sers.length };
}

/** The drawing's anchor holding a chart (moves with its corner cell, keeps its size). */
export function chartAnchorXml(c: Chart, to: { col: number; colOff: number; row: number; rowOff: number }, n: number, rid: string): string {
  const PX = 9525;
  const ex = isChartEx(c.kind);
  const descr = c.alt?.trim() ? ` descr="${xmlAttr(c.alt.trim())}"` : '';
  const frame = `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n}" name="Chart ${c.id}"${descr}/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
    `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
    (ex ? `<a:graphic><a:graphicData uri="${CX_NS}"><cx:chart xmlns:cx="${CX_NS}" r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`
      : `<a:graphic><a:graphicData uri="${C_NS}"><c:chart xmlns:c="${C_NS}" r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`);
  // a newer chart, with a note in its place for programs that can't show it (as Excel writes one)
  const body = ex
    ? `<mc:AlternateContent xmlns:mc="${MC_NS}"><mc:Choice xmlns:cx1="${CX1_NS}" Requires="cx1">${frame}</mc:Choice><mc:Fallback>` +
      `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${n}" name="Chart ${c.id}"/><xdr:cNvSpPr><a:spLocks noTextEdit="1"/></xdr:cNvSpPr></xdr:nvSpPr>` +
      `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:prstClr val="white"/></a:solidFill><a:ln w="1"><a:solidFill><a:prstClr val="green"/></a:solidFill></a:ln></xdr:spPr>` +
      `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1100"/><a:t>This chart needs Excel 2016 or later.</a:t></a:r></a:p></xdr:txBody></xdr:sp></mc:Fallback></mc:AlternateContent>`
    : frame;
  // (moving and sizing with its cells, twoCell, is the anchor's default: Excel writes no editAs for it)
  return `<xdr:twoCellAnchor${c.placement ? ` editAs="${c.placement}"` : ''}>` +
    `<xdr:from><xdr:col>${c.at.col}</xdr:col><xdr:colOff>${Math.round(c.at.dx * PX)}</xdr:colOff><xdr:row>${c.at.row}</xdr:row><xdr:rowOff>${Math.round(c.at.dy * PX)}</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${to.col}</xdr:col><xdr:colOff>${Math.round(to.colOff * PX)}</xdr:colOff><xdr:row>${to.row}</xdr:row><xdr:rowOff>${Math.round(to.rowOff * PX)}</xdr:rowOff></xdr:to>` +
    `${body}<xdr:clientData/></xdr:twoCellAnchor>`;
}

// ---------------------------------------------------------------- reading

const val = (el: Element | null, name: string): string | null => kid(el, name)?.getAttribute('val') ?? null;
const bool = (el: Element | null, name: string, dflt = false): boolean => {
  const x = kid(el, name);
  if (!x) return dflt;
  const a = x.getAttribute('val');
  return a === null || a === '1' || a === 'true';
};
const numVal = (el: Element | null, name: string): number | undefined => {
  const t = val(el, name);
  return t !== null && Number.isFinite(Number(t)) ? Number(t) : undefined;
};
// (a leading = some writers put in the file is not part of the reference: ECMA-376 part 1, 21.2.2.65 f)
const withEq = (f: string | null | undefined) => (f ? `=${f.trim().replace(/^=/, '')}` : undefined);

/**
 * A title: its words, with lowered and raised runs written as _{…} and ^{…} (paragraphs and line
 * breaks joined by a space), and its runs with their looks when it has more than that markup
 * holds (bold, italic or underlined text, more than one line), so they are drawn and saved again.
 */
function readTitle(t: Element | null): { title?: string; runs?: TitleRun[]; size?: number } {
  const rich = kid(t, 'tx', 'rich');
  // (its text size in points: its first run's, or its paragraph's, or the title's own text settings')
  const szOf = (el: Element | null) => { const v = Number(el?.getAttribute('sz') ?? NaN); return v > 0 ? v / 100 : undefined; };
  let size = szOf(kid(t, 'txPr', 'p', 'pPr', 'defRPr'));
  if (rich) {
    const runs: TitleRun[] = [];
    let more = false;
    const firstP = kid(rich, 'p');
    size = szOf(kid(kid(firstP, 'r'), 'rPr')) ?? szOf(kid(firstP, 'pPr', 'defRPr')) ?? size;
    kids(rich, 'p').forEach((p, i) => {
      if (i) { runs.push({ text: '\n' }); more = true; }
      // a run's look is its own, or its paragraph's (a:pPr/a:defRPr)
      const def = kid(p, 'pPr', 'defRPr');
      for (const r of Array.from(p.children)) {
        if (r.localName === 'br') { runs.push({ text: '\n' }); more = true; continue; }
        if (r.localName !== 'r') continue;
        const pr = kid(r, 'rPr');
        const look = (a: string) => pr?.getAttribute(a) ?? def?.getAttribute(a) ?? null;
        const on = (a: string) => look(a) === '1' || look(a) === 'true';
        const u = look('u');
        const base = dmlFraction(pr?.getAttribute('baseline'), 0);
        const run: TitleRun = { text: kid(r, 't')?.textContent ?? '', ...(on('b') ? { bold: true } : {}), ...(on('i') ? { italic: true } : {}), ...(u && u !== 'none' ? { underline: true } : {}), ...(base < 0 ? { sub: true } : base > 0 ? { sup: true } : {}) };
        if (run.bold || run.italic || run.underline) more = true;
        if (run.text) runs.push(run);
      }
    });
    const title = titleMarkup(runs);
    return title.trim() ? { title, ...(more ? { runs } : {}), ...(size ? { size } : {}) } : {};
  }
  // (one linked to a cell: the words it had, kept in the file; those of several cells with a space between, as Excel shows them)
  const linked = kid(t, 'tx', 'strRef', 'strCache');
  const plain = kid(t, 'tx', 'txData', 'v')?.textContent ?? (linked ? kids(linked, 'pt').map((p, i) => ({ p, at: Number(p.getAttribute('idx') ?? i) || 0 })).sort((a, b) => a.at - b.at).map(({ p }) => kid(p, 'v')?.textContent ?? '').join(' ').trim() : undefined);
  return plain ? { title: plain.replace(/([\\_^])/g, '\\$1'), ...(size ? { size } : {}) } : {};
}

/** Put a title read from a file on a chart or axis. */
function putTitle(on: { title?: string; titleRuns?: TitleRun[] }, t: { title?: string; runs?: TitleRun[] }): void {
  if (t.title) on.title = t.title;
  if (t.title && t.runs) on.titleRuns = t.runs;
}

/** The color given in a solid fill, a gradient's stop or a pattern's foreground, but for one of the theme's (schemeOf). */
const colourIn = (of: Element): string | undefined => {
  // (as RGB, or by its hue, its parts or its name, with its changes: ECMA-376 Part 1, 20.1.2.3.32 srgbClr, .13 hslClr, .30 scrgbClr, .22 prstClr, .33 sysClr)
  const own = kids(of)[0];
  return own && own.localName !== 'schemeClr' ? drawingColour(own, [])?.toLowerCase() : undefined;
};

/** A fill's colour of the theme (its schemeClr, with what is done to it: lumMod and the like), as DrawingML text. */
const schemeOf = (sc: Element | null): string | undefined => {
  const name = sc?.getAttribute('val');
  if (!sc || !name) return undefined;
  const mods = kids(sc).map((m) => `<a:${m.localName}${m.hasAttribute('val') ? ` val="${xmlAttr(m.getAttribute('val')!)}"` : ''}/>`).join('');
  return `<a:schemeClr val="${xmlAttr(name)}"${mods ? `>${mods}</a:schemeClr>` : '/>'}`;
};

/**
 * The one color that stands for what a line or a shape is filled with, as RGB or as one of the theme's: a gradient's is that of its first
 * stop, a pattern's its foreground's (20.1.8.33 gradFill, 20.1.8.36 gs, 20.1.8.47 pattFill); neither for a picture. Null where it has no fill of its own.
 */
const paintIn = (el: Element | null): { color?: string; scheme?: string } | null => {
  const f = kids(el).find((k) => ['solidFill', 'gradFill', 'pattFill', 'blipFill', 'grpFill'].includes(k.localName));
  if (!f) return null;
  let of: Element | null = f;
  if (f.localName === 'gradFill') {
    // (the first along it, whatever order the file has them in)
    let least = Infinity;
    of = null;
    for (const g of kids(kid(f, 'gsLst'), 'gs')) { const at = dmlFraction(g.getAttribute('pos'), 0); if (at < least) { least = at; of = g; } }
  } else if (f.localName === 'pattFill') of = kid(f, 'fgClr');
  else if (f.localName !== 'solidFill') of = null;
  if (!of) return {};
  const color = colourIn(of);
  return color ? { color } : { scheme: schemeOf(kid(of, 'schemeClr')) };
};

/** The one color that stands for a chart's background, which its text has to show on: a gradient's or a pattern's colors mixed (a pattern's foreground by its share, pct20: 20.1.10.33 ST_PresetPatternVal). */
const groundIn = (sp: Element | null): string | undefined => {
  const gradient = kid(sp, 'gradFill'), pattern = kid(sp, 'pattFill');
  if (!gradient && !pattern) return paintIn(sp)?.color;
  // (no share is past the whole, whatever a file says)
  const share = Math.min(100, Number(/^pct(\d+)$/.exec(pattern?.getAttribute('prst') ?? '')?.[1] ?? 30)) / 100;
  const parts = gradient ? kids(kid(gradient, 'gsLst'), 'gs').map((of) => ({ of, much: 1 })) : [{ of: kid(pattern, 'fgClr'), much: share }, { of: kid(pattern, 'bgClr'), much: 1 - share }];
  const sum = [0, 0, 0];
  let all = 0;
  for (const { of, much } of parts) {
    const hex = of && colourIn(of);
    if (!hex) return undefined;
    sum.forEach((_, i) => { sum[i] += much * parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16); });
    all += much;
  }
  return all ? `#${sum.map((x) => Math.round(x / all).toString(16).padStart(2, '0')).join('')}` : undefined;
};

/** A chart's background: none (also a color with nothing of it showing), a color (white is what one without has), or one of the theme, kept as that (Chart.backgroundScheme). */
const setGround = (chart: Chart, sp: Element | null): void => {
  const solid = kid(sp, 'solidFill'), alpha = kid(kids(solid)[0] ?? null, 'alpha')?.getAttribute('val');
  if (kid(sp, 'noFill') || (alpha && dmlFraction(alpha, 1) <= 0)) { chart.background = 'none'; return; }
  const color = groundIn(sp), scheme = color || !solid ? undefined : paintIn(sp)?.scheme;
  if (color && color !== '#ffffff') chart.background = color;
  else if (scheme) chart.backgroundScheme = scheme;
};

/** A theme colour's name as a chart uses it (text and background) to the theme's own (dark 1, light 1…). */
const CHART_CLR_MAP: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };

/** The colors a file gives a chart from its theme (`theme`: hex without #), as they look there: the series' and trendlines', and the background's. */
export function shownColors(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>): void {
  /** What a color of the theme looks like, its changes as written: <a:lumMod val="75000"/>…. */
  const shown = (scheme: string): string | undefined => {
    const name = /^<a:schemeClr val="([^"]+)"/.exec(scheme)?.[1];
    const hex = name ? themeColorHex(theme, name, clrMap, CHART_CLR_MAP) : undefined;
    if (!hex) return undefined;
    const mods = [...scheme.slice(scheme.indexOf('>') + 1).matchAll(/<a:(\w+)(?: val="([^"]*)")?\/>/g)]
      .map((m) => ({ localName: m[1], getAttribute: (a: string) => (a === 'val' ? m[2] ?? null : null) }));
    return applyColorMods(hex, mods).toLowerCase();
  };
  for (const s of chart.series) for (const x of [s, s.fit]) {
    const color = x && !x.color && x.scheme ? shown(x.scheme) : undefined;
    if (color) x!.themeColor = color;
  }
  // (the background, and the ink that shows on it, as the color it is here: a chart moved to a file with another theme stays readable; white is what one without a color is)
  const back = !chart.background && chart.backgroundScheme ? shown(chart.backgroundScheme) : undefined;
  if (back && back !== '#ffffff') chart.background = back;
  delete chart.backgroundScheme;
}

/** One change to a color, as its element in a file says it. */
const change = (localName: string, val: number): Pick<Element, 'localName' | 'getAttribute'> => ({ localName, getAttribute: () => String(val) });
/**
 * A chart from an Office file shown in that file's theme (`theme`: its colours, hex
 * without #; text and background as tx1 and bg1 on dark 1 and light 1, not a master's own
 * mapping, unless `clrMap` is the slide's own: a dark variant's): series without a colour of their own take its accents, as Office gives them, and a
 * series in a theme colour (accent2 made darker) shows that colour (office sampler F-V-05). Those
 * are saved as the theme's colours (schemeClr), so the file still follows its theme.
 */
export function themeLook(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>): void {
  const accents = [1, 2, 3, 4, 5, 6].map((i) => theme[`accent${i}`]).filter((c): c is string => !!c && /^[0-9a-f]{6}$/i.test(c));
  if (accents.length === 6) chart.themePalette = COLOR_TURNS.flatMap(([mod, off]) => accents.map((c) => applyColorMods(c, [...(mod ? [change('lumMod', mod)] : []), ...(off ? [change('lumOff', off)] : [])])));
  // (an automatic series of the first six: the accent Office gives it, saved as that accent; not a pie's, whose slices take them)
  if (chart.themePalette && chart.kind !== 'pie') chart.series.forEach((s, i) => { if (!s.color && !s.scheme && i < 6) s.scheme = `<a:schemeClr val="accent${i + 1}"/>`; });
  shownColors(chart, theme, clrMap);
}

function readAxis(ax: Element | null): ChartAxis {
  if (!ax) return {};
  const sc = kid(ax, 'scaling');
  const fmt = kid(ax, 'numFmt');
  const code = fmt?.getAttribute('formatCode');
  const t = readTitle(kid(ax, 'title'));
  const a: ChartAxis = {
    title: t.title,
    titleRuns: t.title ? t.runs : undefined,
    min: numVal(sc, 'min'), max: numVal(sc, 'max'), step: numVal(ax, 'majorUnit'),
    log: kid(sc, 'logBase') ? true : undefined,
    reverse: val(sc, 'orientation') === 'maxMin' || undefined,
    grid: !!kid(ax, 'majorGridlines'),
    numFmt: code && code !== 'General' && !onOff(fmt?.getAttribute('sourceLinked')) ? code : undefined,
  };
  for (const k of Object.keys(a) as (keyof ChartAxis)[]) if (a[k] === undefined) delete a[k];
  return a;
}

const FIT_FROM: Record<string, FitKind> = { linear: 'linear', exp: 'exp', log: 'log', power: 'power' };
const MARKER_FROM: Record<string, MarkerShape> = { circle: 'circle', square: 'square', diamond: 'diamond', triangle: 'triangle', x: 'cross', star: 'cross', plus: 'cross', dash: 'square', dot: 'circle', none: 'none' };

/**
 * One series of a chart. `lost` gathers what of it can't be shown here (standard error bars);
 * `groupStyle` is its scatter or radar chart's (c:scatterStyle, c:radarStyle).
 */
function readSeries(ser: Element, kind: ChartKind, lost: Set<string>, /** Its chart group's own labels, for a series with none. */ labels: Element | null, groupStyle?: string | null): Series {
  const s: Series = { y: '' };
  const tx = kid(ser, 'tx');
  const nameRef = kid(tx, 'strRef', 'f')?.textContent;
  if (nameRef) s.name = withEq(nameRef);
  else if (kid(tx, 'v')) {
    s.name = kid(tx, 'v')!.textContent ?? undefined;
    // (a name written out in the file is text, even if it starts with =)
    if (s.name?.startsWith('=')) s.nameText = true;
  }
  const xy = kind === 'scatter' || kind === 'bubble';
  const xEl = kid(ser, xy ? 'xVal' : 'cat');
  const yEl = kid(ser, xy ? 'yVal' : 'val');
  // (labels in several levels: the innermost level's column or row, the labels the chart shows next to its axis)
  const multi = kid(xEl, 'multiLvlStrRef');
  const multiCache = kid(multi, 'multiLvlStrCache');
  // (a reference with no cache still covers every level it has columns or rows for: ECMA-376 part 1,
  // 21.2.2.115 has the levels in the reference's own block, so none is counted from a cache that isn't there)
  const lb = multi ? levelBlock(kid(multi, 'f')?.textContent ?? '', kids(multiCache, 'lvl').length || Number.MAX_SAFE_INTEGER, Number(kid(multiCache, 'ptCount')?.getAttribute('val') ?? 0) || 0, seriesAcross(multi)) : null;
  const inner = lb?.ref(0);
  s.x = withEq(kid(xEl, 'numRef', 'f')?.textContent ?? kid(xEl, 'strRef', 'f')?.textContent ?? inner);
  // (and the block of its levels, so the outer levels are saved back too: as many as the cache has,
  // not every column of a reference as wide as the sheet; an axis set to show no levels,
  // c:noMultiLvlLbl, ECMA-376 part 1, 21.2.2.118, keeps them and draws none: Chart.oneLevel)
  if (inner && s.x === withEq(inner)) s.xLevels = withEq(lb!.block);
  s.y = withEq(kid(yEl, 'numRef', 'f')?.textContent) ?? '';
  if (kind === 'bubble') s.size = withEq(kid(ser, 'bubbleSize', 'numRef', 'f')?.textContent);
  const sp = kid(ser, 'spPr');
  const ln = kid(sp, 'ln');
  const line = paintIn(ln);
  // (a filled radar chart's series is a shape where its fill has a color)
  const inside = kind === 'radar' && groupStyle === 'filled' ? paintIn(sp) : null, shape = !!(inside?.color || inside?.scheme);
  if (kind === 'scatter' || kind === 'line' || (kind === 'radar' && !shape)) {
    const noLine = !!kid(ln, 'noFill');
    // a scatter series with no line of its own has the chart's: lines between the markers but in
    // a markers-only chart (scatterStyle, ECMA-376 Part 1, 21.2.3.40)
    if (kind === 'scatter') { if (ln ? !noLine : groupStyle !== 'marker') s.line = true; }
    else if (noLine) s.line = false;
    if (line?.color) s.color = line.color;
    const w = emuOf(ln?.getAttribute('w'));
    if (w && !noLine && Math.abs(w / 9525 - 2) > 0.3) s.lineWidth = Math.round((w / 9525) * 10) / 10;
    const dash = kid(ln, 'prstDash')?.getAttribute('val') ?? customDash(ln);
    if (dash && dash !== 'solid') s.dash = /dot/i.test(dash) && !/dash/i.test(dash) ? 'dot' : 'dash';
    const m = kid(ser, 'marker');
    const sym = val(m, 'symbol');
    if (sym) s.marker = Object.hasOwn(MARKER_FROM, sym) ? MARKER_FROM[sym] : 'circle';
    const size = numVal(m, 'size');
    if (size && size !== 5) s.markerSize = Math.round(size / 0.75);
    // (the marker's fill colour where it has a fill, as for the series: a theme fill with a border of
    // a set colour is not that border's colour; review of PR #1300)
    const mSp = kid(m, 'spPr');
    // (the line's own first, also one of the theme's: a marker of another color doesn't recolor its line; a marker with no fill, a hollow one, has its border's)
    if (!s.color) {
      const p = line?.scheme ? line : paintIn(mSp) ?? paintIn(kid(mSp, 'ln'));
      if (p?.color) s.color = p.color; else s.scheme = p?.scheme;
    }
    if (bool(ser, 'smooth')) s.smooth = true;
  } else if (kind !== 'pie') {
    const p = paintIn(sp);
    if (p?.color) s.color = p.color; else s.scheme = p?.scheme;
  }
  // (labels set for the whole chart group hold for a series with none of its own, 21.2.2.49)
  const dl = kid(ser, 'dLbls') ?? labels;
  if (dl && (bool(dl, 'showVal') || bool(dl, 'showPercent'))) s.labels = true;
  else if (dl && kind === 'scatter' && bool(dl, 'showCatName')) { s.labels = true; s.labelX = true; }
  const lf = kid(dl, 'numFmt');
  // (a format linked to the source is the cells', chartData; General not linked is a format of the labels' own, kept)
  if (s.labels && !/^(1|true)$/.test(lf?.getAttribute('sourceLinked') ?? '') && lf?.getAttribute('formatCode')) s.labelFmt = lf.getAttribute('formatCode')!;
  if (s.labels && kind === 'pie' && bool(dl, 'showVal')) s.pieLabels = bool(dl, 'showPercent') ? 'both' : 'value';
  const tls = kids(ser, 'trendline'), tl = tls[0];
  if (tls.length > 1 && kind !== 'pie') lost.add('trendlines after the first one of a series');
  if (tl && kind !== 'pie') {
    const t = val(tl, 'trendlineType') ?? 'linear';
    // (Excel's order is 2 to 6, ECMA-376 part 1, 21.2.2.119 order; anything else read as 2)
    const order = numVal(tl, 'order');
    const fk: FitKind | undefined = t === 'poly' ? (typeof order === 'number' && Number.isInteger(order) && order >= 2 && order <= 6 ? `poly${order}` as FitKind : 'poly2') : Object.hasOwn(FIT_FROM, t) ? FIT_FROM[t] : undefined;
    if (fk) {
      const f: SeriesFit = { kind: fk, showEq: bool(tl, 'dispEq'), showR2: bool(tl, 'dispRSqr') };
      const icpt = numVal(tl, 'intercept'), fw = numVal(tl, 'forward'), bw = numVal(tl, 'backward');
      if (icpt !== undefined) f.intercept = icpt;
      if (fw) f.forward = fw;
      if (bw) f.backward = bw;
      s.fit = f;
    } else lost.add(t === 'movingAvg' ? 'moving average trendlines' : 'trendlines of an unknown kind');
  }
  const eb = kids(ser, 'errBars').find((e) => val(e, 'errDir') !== 'x');
  if (eb && kind !== 'pie') {
    const t = val(eb, 'errValType');
    const dir = val(eb, 'errBarType');
    if (kind === 'scatter' && t === 'percentage' && numVal(eb, 'val') === 100 && dir === 'minus' && bool(eb, 'noEndCap')) {
      // sticks to zero: a mass spectrum (a plus bar runs away from zero, to twice the value: an error bar)
      s.sticks = true;
      const ebc = paintIn(kid(eb, 'spPr', 'ln')) ?? paintIn(kid(eb, 'spPr'));
      if (ebc?.color) s.color = ebc.color;
      else if (ebc?.scheme) { s.color = undefined; s.scheme = ebc.scheme; }
      const w = emuOf(kid(kid(eb, 'spPr'), 'ln')?.getAttribute('w'));
      if (w && Math.abs(w / 9525 - 1.5) > 0.2) s.lineWidth = Math.round((w / 9525) * 10) / 10;
      if (s.marker === 'none') delete s.marker;
    } else if (t === 'cust') {
      // (a bar one way may hold only the side it runs to: a minus-only bar's amounts stand for both)
      const minus = withEq(kid(eb, 'minus', 'numRef', 'f')?.textContent);
      const plus = withEq(kid(eb, 'plus', 'numRef', 'f')?.textContent) ?? (dir === 'minus' ? minus : undefined);
      if (plus) s.errors = { kind: 'cells', plus, ...(minus && minus !== plus ? { minus } : {}) };
    } else if (t === 'percentage' || t === 'stdDev' || t === 'fixedVal') {
      s.errors = { kind: t === 'percentage' ? 'percent' : t === 'stdDev' ? 'stdev' : 'fixed', value: numVal(eb, 'val') ?? 1 };
    } else if (t) lost.add('standard error bars on charts');
    // bars up or down only (c:errBarType; unset: both)
    if (s.errors && (dir === 'plus' || dir === 'minus')) s.errors.dir = dir;
  }
  // (a trendline's own color, where it isn't its series': the sticks' of a spectrum, above)
  if (s.fit) {
    const tc = paintIn(kid(tl, 'spPr', 'ln')) ?? paintIn(kid(tl, 'spPr'));
    if (tc?.color && tc.color !== s.color) s.fit.color = tc.color;
    else if (tc?.scheme && (s.color || tc.scheme !== s.scheme)) s.fit.scheme = tc.scheme;
  }
  for (const k of Object.keys(s) as (keyof Series)[]) if (s[k] === undefined) delete s[k];
  return s;
}

/**
 * Whether the values of the series that holds `el` (one of its elements, such as its categories'
 * c:multiLvlStrRef) run across a row (true) or down a column (false); undefined when they are not
 * one row or column of cells (a single cell, a block, a list written out, or no values).
 */
export function seriesAcross(el: Element): boolean | undefined {
  let ser: Element | null = el;
  while (ser && ser.localName !== 'ser') ser = ser.parentElement;
  return refAcross((kid(ser, 'val', 'numRef', 'f') ?? kid(ser, 'yVal', 'numRef', 'f'))?.textContent);
}

/** Whether a reference is part of one row (true) or one column (false); undefined for anything else. */
function refAcross(ref: string | null | undefined): boolean | undefined {
  const f = ref?.trim().replace(/^=/, '') ?? '';
  const m = /!\$?([A-Z]{1,3})\$?(\d{1,7}):\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(f);
  if (!m) return undefined;
  const sameCol = m[1].toUpperCase() === m[3].toUpperCase(), sameRow = m[2] === m[4];
  return sameRow && !sameCol ? true : sameCol && !sameRow ? false : undefined;
}

/**
 * The block a several-level label reference (c:multiLvlStrRef, ECMA-376 part 1, 21.2.2.115) covers,
 * with the reference of each level's own column or row: the first level is the innermost, the last
 * column (points down the rows) or the last row (points across the columns). Null for a reference
 * that isn't one block on one sheet within the sheet's size.
 */
export function levelBlock(f: string, levels: number, points: number, /** The series' values run across a row (true) or down a column (false), when known: which way a square block runs. */ across?: boolean): { levels: number; ref: (level: number) => string; block: string; /** The cells in each level's column or row. */ cells: number } | null {
  const m = /^((?:'(?:[^']|'')+'|[^!]+)!)\$?([A-Z]{1,3})\$?(\d{1,7}):\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(f.trim().replace(/^=/, ''));
  if (!m) return null;
  const colOf = (t: string) => [...t.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const c1 = Math.min(colOf(m[2]), colOf(m[4])), c2 = Math.max(colOf(m[2]), colOf(m[4]));
  const r1 = Math.min(Number(m[3]), Number(m[5])), r2 = Math.max(Number(m[3]), Number(m[5]));
  if (r1 < 1 || r2 > MAX_ROWS || c2 >= MAX_COLS) return null;
  const rows = r2 - r1 + 1, cols = c2 - c1 + 1;
  // (the points run down the rows when the rows hold them and the columns the levels, or the block
  // can't tell; across the columns when only that way fits)
  // (a square block can be either: it runs the way the series' values do, as Excel lays out the
  // categories of a chart plotted by rows across the columns, when that is known)
  // (and so does a block whose counts can't tell, its point count missing)
  // (with neither the point count nor the series' way known: the way the cache's level count fits, the rows or the
  // columns being the levels, or else the only side with room for them all; else the points along the longer side, as
  // Excel lays out a chart's series)
  const down = (rows === cols || !points) && across !== undefined ? !across
    : !points ? (rows === levels && cols !== levels ? false : cols === levels && rows !== levels ? true
      : cols >= levels && rows < levels ? true : rows >= levels && cols < levels ? false : rows >= cols)
    : !(cols === points && rows === levels && rows !== cols) && !(rows < points && cols >= points);
  const name = (c: number) => { let t = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) t = String.fromCharCode(65 + ((n - 1) % 26)) + t; return t; };
  const n = Math.max(1, Math.min(levels, down ? cols : rows));
  return {
    levels: n,
    cells: down ? rows : cols,
    ref: (li) => (down ? `${m[1]}$${name(c2 - li)}$${r1}:$${name(c2 - li)}$${r2}` : `${m[1]}$${name(c1)}$${r2 - li}:$${name(c2)}$${r2 - li}`),
    // (the block of those levels only: no more columns or rows than the cache has levels)
    block: n === (down ? cols : rows) ? f.trim().replace(/^=/, '') : down ? `${m[1]}$${name(c2 - n + 1)}$${r1}:$${name(c2)}$${r2}` : `${m[1]}$${name(c1)}$${r2 - n + 1}:$${name(c2)}$${r2}`,
  };
}

/** A chart made in Excel (or saved here), as this program's chart; null when it has nothing it can show. */
export function readChartXml(doc: Document, at: Chart['at'], w: number, h: number, id: number): { chart: Chart; partial: boolean; lost?: string[] } | null {
  const root = doc.documentElement;
  const ch = kid(root, 'chart');
  const plot = kid(ch, 'plotArea');
  if (!plot) return null;
  if (root.namespaceURI === CX_NS) return readChartExXml(doc, at, w, h, id);
  const types: [string, ChartKind][] = [['scatterChart', 'scatter'], ['lineChart', 'line'], ['barChart', 'column'], ['areaChart', 'area'], ['pieChart', 'pie'], ['doughnutChart', 'pie'], ['bubbleChart', 'bubble'], ['radarChart', 'radar'], ['line3DChart', 'line'], ['bar3DChart', 'column'], ['pie3DChart', 'pie'], ['area3DChart', 'area']];
  const found = kids(plot).filter((e) => types.some(([t]) => t === e.localName));
  const known = kids(plot).filter((e) => /Chart$/.test(e.localName));
  if (!found.length) return null;
  const main = found[0];
  let kind = types.find(([t]) => t === main.localName)![1];
  if (kind === 'column' && val(main, 'barDir') === 'bar') kind = 'bar';
  const valAxes = kids(plot, 'valAx'), catAxes = kids(plot, 'catAx').concat(kids(plot, 'dateAx'));
  const axPos = (a: Element) => val(a, 'axPos');
  // columns and lines together, or on two value axes: a combo chart
  // (each axis and each group's list is read once: a file can hold thousands of both)
  const axisAt = new Map<string | null, number>();
  valAxes.forEach((a, i) => { const id = val(a, 'axId'); if (!axisAt.has(id)) axisAt.set(id, i); });
  const axes = new Map<Element, Element | null>();
  const groupAxis = (g: Element) => {
    let a = axes.get(g);
    if (a === undefined) {
      let first = valAxes.length;
      for (const x of kids(g, 'axId')) first = Math.min(first, axisAt.get(x.getAttribute('val')) ?? first);
      axes.set(g, (a = valAxes[first] ?? null));
    }
    return a;
  };
  // (an axis crosses the other one at that one's start, or its far end with c:crosses max: with reversed categories the start is at the right)
  const reversed = new Set(catAxes.filter((a) => val(kid(a, 'scaling'), 'orientation') === 'maxMin').map((a) => val(a, 'axId')));
  const turned = (g: Element) => kids(g, 'axId').some((x) => reversed.has(x.getAttribute('val')));
  const atRight = new Map<Element, boolean>();
  for (const g of found) {
    const a = groupAxis(g);
    if (!a || atRight.has(a)) continue;
    // (files saved here before had the second axis, 104, cross at the far end of reversed categories too; one that crosses at a value has
    // only its c:axPos to say where that is)
    const placed = !turned(g) || (val(a, 'axId') === '104' && axPos(a) === 'r') || !!kid(a, 'crossesAt');
    atRight.set(a, placed ? axPos(a) === 'r' || val(a, 'crosses') === 'max' : val(a, 'crosses') !== 'max');
  }
  // (the second axis is the one at the right; of two there, not the one at the start of its categories. An only one is the first, wherever
  // it is, but for a combo chart saved here with all its series on the second)
  const used = [...atRight.keys()], firstAxis = used.length === 1 ? (val(used[0], 'axId') === '104' ? null : used[0])
    : used.every((a) => atRight.get(a)) ? used.find((a) => val(a, 'crosses') !== 'max') ?? used[0] ?? null : null;
  const isRight = (g: Element) => { const a = groupAxis(g); return !!a && a !== firstAxis && !!atRight.get(a); };
  const comboable = (g: Element) => g.localName === 'lineChart' || (g.localName === 'barChart' && val(g, 'barDir') !== 'bar');
  if (found.length > 1 && found.every(comboable) && (new Set(found.map((g) => g.localName)).size > 1 || found.some(isRight))) kind = 'combo';
  // (one group on the second pair of axes, as a combo chart saved here has it when all its series are on that one)
  if (found.length === 1 && comboable(main) && val(groupAxis(main), 'axId') === '104' && isRight(main)) kind = 'combo';
  const lost = new Set<string>();
  // (a combo chart's columns and lines are drawn side by side and saved unstacked: a stacked group of Excel's
  // is said on opening, not lost without a word)
  if (kind === 'combo' && found.some((g) => /^(stacked|percentStacked)$/.test(val(g, 'grouping') ?? ''))) lost.add('stacking of columns or lines in combo charts (drawn side by side)');
  // (a category axis set to show its labels in one level only: no outer levels, c:noMultiLvlLbl)
  const noLevels = catAxes.some((a) => bool(a, 'noMultiLvlLbl'));
  const series = kind === 'combo'
    ? found.flatMap((g) => { const labels = kid(g, 'dLbls'), right = isRight(g); return kids(g, 'ser').map((e) => {
      const as = g.localName === 'barChart' ? 'column' : 'line';
      const s = readSeries(e, as === 'column' ? 'column' : 'line', lost, labels);
      return { s, order: numVal(e, 'order') ?? 0, as, right } as const;
    }); }).sort((a, b) => a.order - b.order).map(({ s, as, right }, i): Series => {
      const out: Series = { ...s };
      if (as !== (i === 0 ? 'column' : 'line')) out.as = as;
      if (right !== i > 0) out.secondary = right;
      return out;
    }).filter((s) => s.y)
    : found.flatMap((g) => { const style = val(g, 'scatterStyle') ?? val(g, 'radarStyle'), labels = kid(g, 'dLbls'); return kids(g, 'ser').map((s) => readSeries(s, kind, lost, labels, style)); }).filter((s) => s.y);
  if (!series.length) return null;
  const grouping = val(main, 'grouping');
  let xAx: Element | null, yAx: Element | null, y2Ax: Element | null = null;
  if (kind === 'scatter' || kind === 'bubble') { xAx = valAxes.find((a) => axPos(a) === 'b' || axPos(a) === 't') ?? valAxes[0] ?? null; yAx = valAxes.find((a) => a !== xAx) ?? null; }
  else if (kind === 'bar') { xAx = valAxes[0] ?? null; yAx = catAxes[0] ?? null; }
  else if (kind === 'combo') {
    const rights = new Set(found.filter(isRight).map(groupAxis)), lefts = found.filter((g) => !isRight(g)).map(groupAxis);
    xAx = catAxes.find((a) => !bool(a, 'delete')) ?? catAxes[0] ?? null;
    yAx = lefts[0] ?? valAxes.find((a) => !rights.has(a)) ?? null;
    y2Ax = [...rights][0] ?? null;
  } else { xAx = catAxes[0] ?? null; yAx = valAxes[0] ?? null; }
  const legendEl = kid(ch, 'legend');
  const pos = val(legendEl, 'legendPos');
  const chartSp = kid(root, 'spPr');
  // the chart's own text size (chartSpace/txPr), not an axis title's or the legend's
  const sz = Number(kid(root, 'txPr', 'p', 'pPr', 'defRPr')?.getAttribute('sz') ?? 0);
  const chart: Chart = {
    id,
    kind,
    series,
    x: readAxis(xAx),
    y: readAxis(yAx),
    legend: !legendEl ? 'none' : pos === 'b' ? 'bottom' : pos === 't' ? 'top' : 'right',
    at, w: Math.max(80, Math.round(w)), h: Math.max(80, Math.round(h)),
  };
  if (kind === 'scatter' || kind === 'line') chart.y.grid = chart.y.grid ?? false;
  if (y2Ax) chart.y2 = readAxis(y2Ax);
  if (kind === 'radar' && val(main, 'radarStyle') === 'filled') chart.filled = true;
  if (main.localName === 'doughnutChart') {
    // (a size with no value, or one that is no number, is the schema's 10; with no size at all, the usual half)
    const el = kid(main, 'holeSize'), n = parseFloat(el?.getAttribute('val') ?? '');
    chart.hole = !el ? 50 : holeSize(Number.isFinite(n) ? n : 10);
  }
  const chartTitle = readTitle(kid(ch, 'title'));
  putTitle(chart, chartTitle);
  const title = chart.title;
  // Excel's automatic title: a title element with no text of its own, or none but not deleted (autoTitleDeleted 0)
  const deleted = kid(ch, 'autoTitleDeleted') ? bool(ch, 'autoTitleDeleted') : null;
  if (!title && deleted !== true && kid(ch, 'title')) chart.autoTitle = 'title';
  else if (!title && deleted === false) chart.autoTitle = 'on';
  // (not for a combo chart, whose groups are drawn unstacked: its first group's is not the chart's)
  if (kind !== 'combo' && (grouping === 'stacked' || grouping === 'percentStacked')) chart.stacked = true;
  // (100% stacked: shown and saved as that, not as plain stacked, coordinators #774)
  if (kind !== 'combo' && grouping === 'percentStacked') chart.percent = true;
  setGround(chart, chartSp);
  if (kid(chartSp, 'ln') && kid(kid(chartSp, 'ln'), 'noFill')) chart.border = false;
  if (sz && Math.abs(sz / 100 / 0.75 - 12) > 0.5) chart.fontSize = Math.round((sz / 100 / 0.75) * 10) / 10;
  // the title's own text size, where it is not the usual (1.4 times the chart's): a 14 pt title on 14 pt text stays 14 pt (F-V-05)
  if (chart.title && chartTitle.size) {
    const own = Math.round((chartTitle.size / 0.75) * 100) / 100;
    if (Math.abs(own - (chart.fontSize ?? 12) * 1.4) > 0.5) chart.titleSize = own;
  }
  if (!bool(ch, 'plotVisOnly', true)) chart.showHidden = true;
  // (a category axis set to show its labels in one level only, c:noMultiLvlLbl: the outer levels are kept, not drawn)
  if (noLevels && chart.series.some((x) => x.xLevels && x.xLevels !== x.x)) chart.oneLevel = true;
  seenChartId(id);
  return { chart, partial: (found.length > 1 && kind !== 'combo') || known.length > found.length, ...(lost.size ? { lost: [...lost] } : {}) };
}

// ---------------------------------------------------------------- Excel's own chart parts, kept

/** Whether a chart's cache holds these values, and none at the errors among them (undefined). */
function holdsAround(cache: Element, now: (number | string | null | undefined)[], numbers: boolean): boolean {
  // (fewer points than cells: rows hidden when Excel wrote it, which can't be told apart; more: a whole column, read as far as the cells in use)
  if (Number(kid(cache, 'ptCount')?.getAttribute('val') ?? 0) < now.length) return true;
  const had = new Map(kids(cache, 'pt').map((pt): [number, string] => [Number(pt.getAttribute('idx')), kid(pt, 'v')?.textContent ?? '']));
  return now.every((x, i) => {
    const was = had.get(i) ?? '';
    // (an error in the cache is written as its code, or left out)
    if (x === undefined) return was === '' || was.startsWith('#');
    if (x === null || x === '' || (numbers && typeof x !== 'number')) return was === '';
    return numbers ? was !== '' && Math.abs(Number(was) - Number(x)) <= 1e-12 * Math.max(Math.abs(Number(was)), Math.abs(Number(x))) : was === String(x);
  });
}

/** What reading a chart's reference went through. */
export interface CacheWork {
  /** The cells read. */
  cells: number;
  /** It holds more cells than a chart here reads. */
  over?: boolean;
  /** Asked for: the values of a reference that holds an error, for `around`. */
  wantAround?: boolean;
  /** The values around its errors (undefined at an error itself), when `wantAround` is set. */
  around?: (number | string | null | undefined)[];
}

/**
 * A chart part kept from an Excel file, with the numbers and labels it caches beside each of its
 * references brought up to date (`valuesOf` gives what a reference holds now, as numbers or as
 * `text`, with null for an empty cell, or null when it can't be read). The part is returned as it
 * was when its caches already hold those.
 */
export function refreshChartCaches(text: string, valuesOf: (ref: string, text: boolean, work?: CacheWork) => (number | string | null)[] | null, stale?: () => void): string {
  let doc: Document;
  try { doc = parseNoDoctype(text); } catch { return text; }
  if (doc.getElementsByTagName('parsererror').length) return text;
  let changed = false;
  // (the characters of labels written to the part, over its single-level label caches and its levels' alike: MAX_LEVEL_CHARS;
  // a cache over it is left as it was, and `stale` says so once)
  let chars = 0, left = false;
  const leave = () => { if (!left) { left = true; stale?.(); } };
  // (the cells read for the part's numbers and labels, all its references together: many references
  // each just within what one may read don't add up to billions; one over it, or over what one may
  // read, is left as it was, and said: outside review of PR #1300)
  let cellsRead = 0;
  const asLabels = (el: Element, cache: Element) => {
    const make = (name: string) => doc.createElementNS(C_NS, el.prefix ? `${el.prefix}:${name}` : name);
    const strRef = make('strRef'), strCache = make('strCache');
    strRef.appendChild(kid(el, 'f')!);
    for (const c of kids(cache)) if (c.localName === 'ptCount' || c.localName === 'pt') strCache.appendChild(c);
    strRef.appendChild(strCache);
    el.replaceWith(strRef);
  };
  for (const tag of ['numRef', 'strRef']) {
    for (const el of Array.from(doc.getElementsByTagNameNS(C_NS, tag))) {
      const f = bareFormula(kid(el, 'f')?.textContent).trim();
      const cache = kid(el, tag === 'numRef' ? 'numCache' : 'strCache');
      if (!f || !cache) continue;
      if (cellsRead >= 2 * MAX_LEVEL_LABELS) { leave(); continue; }
      const work: CacheWork = { cells: -1, wantAround: true };
      const values = valuesOf(f, tag === 'strRef', work);
      cellsRead += values ? values.length : Math.max(0, work.cells);
      if (!values) {
        // (one with an error in it keeps its cache: said when the values around the error aren't those the cache holds)
        if (work.over || (work.around && !holdsAround(cache, work.around, tag === 'numRef'))) leave();
        continue;
      }
      // (categories whose cells hold text now: numbers can't say them, so they become a reference to labels, as Excel
      // writes them; its labels are filled in with the others below. A scatter or bubble chart's x values stay numbers,
      // so one cell with text among them doesn't have the others drawn at 1, 2, 3…, unless none of them is a number)
      const holds = el.parentElement?.localName;
      if (tag === 'numRef' && ((holds === 'cat' && values.some((x) => x === null)) || (holds === 'xVal' && values.every((x) => x === null)))) {
        const words = valuesOf(f, true, work);
        cellsRead += words ? words.length : Math.max(0, work.cells);
        if (words?.some((x, i) => values[i] === null && typeof x === 'string' && x.trim() !== '')) { asLabels(el, cache!); changed = true; continue; }
      }
      const pts = values.map((x) => (tag === 'numRef' ? (typeof x === 'number' && Number.isFinite(x) ? String(x) : null) : x === null || x === '' ? null : String(x)));
      // (Excel writes numbers to 15 figures, and may give an empty label a point of its own)
      const had = new Map(kids(cache, 'pt').map((pt): [number, string] => [Number(pt.getAttribute('idx')), kid(pt, 'v')?.textContent ?? '']).filter(([, t]) => t !== ''));
      const near = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
      const same = Number(kid(cache, 'ptCount')?.getAttribute('val') ?? -1) === pts.length && had.size === pts.filter((x) => x !== null).length &&
        pts.every((x, i) => x === null || (had.has(i) && (tag === 'numRef' ? near(Number(had.get(i)), Number(x)) : had.get(i) === x)));
      if (same) continue;
      // (a cache that already holds these labels is not stale, whatever the budget: only one that would change is counted against it)
      if (tag === 'strRef') {
        let n = 0;
        for (const x of pts) if (x) n += x.length;
        if (chars + n > MAX_LEVEL_CHARS) { leave(); continue; }
        chars += n;
      }
      changed = true;
      const make = (name: string) => doc.createElementNS(C_NS, cache.prefix ? `${cache.prefix}:${name}` : name);
      for (const pt of kids(cache, 'pt')) cache.removeChild(pt);
      let count = kid(cache, 'ptCount');
      if (!count) {
        count = make('ptCount');
        const code = kid(cache, 'formatCode');
        cache.insertBefore(count, code ? code.nextSibling : cache.firstChild);
      }
      count.setAttribute('val', String(pts.length));
      let after: Node = count;
      pts.forEach((x, i) => {
        if (x === null) return;
        const pt = make('pt'), v = make('v');
        pt.setAttribute('idx', String(i));
        v.textContent = x;
        pt.appendChild(v);
        cache.insertBefore(pt, after.nextSibling);
        after = pt;
      });
    }
  }
  // labels in several levels (c:multiLvlStrRef): each level's column or row read again, the
  // innermost first, an outer level's points only where a group starts (a label given)
  // (one budget for the whole chart part, all its series together, as a chart here reads them: a crafted chart
  // of many series sharing long labels doesn't get it again for each)
  let labels = 0, read = 0;
  // (the cells read in all, kept or not: twice the labels kept, so a cache left as it was after reading part of it
  // still leaves room for the others)
  const MAX_LEVEL_READ = 2 * MAX_LEVEL_LABELS;
  for (const el of Array.from(doc.getElementsByTagNameNS(C_NS, 'multiLvlStrRef'))) {
    const f = bareFormula(kid(el, 'f')?.textContent).trim();
    const cache = kid(el, 'multiLvlStrCache');
    if (!f || !cache) continue;
    const lvls = kids(cache, 'lvl');
    const block = levelBlock(f, Math.max(1, lvls.length), Number(kid(cache, 'ptCount')?.getAttribute('val') ?? 0) || 0, seriesAcross(el));
    if (!block) continue;
    const now: (string | null)[][] = [];
    // (read a level at a time, and no more than MAX_LEVEL_LABELS labels in all, as a chart here shows: a crafted cache
    // with thousands of levels over a tall block is left as it was rather than read into memory whole; nor more than
    // MAX_LEVEL_CHARS characters: many cells of one long shared text would be written out in full for each)
    // (counted against the budget only when the whole cache is brought up to date: one over it is left as it was,
    // and doesn't take the budget from the later ones)
    // (and every cell read counts toward a cap of the work for the whole part, a cache left as it was too:
    // many oversized series don't each read up to the whole budget again)
    let bl = 0, bc = 0;
    for (let li = 0; li < block.levels; li++) {
      // (a read that gives up part way, at an error cell, is charged the level's cells: it has still gone
      // through the cells before it)
      if (read >= MAX_LEVEL_READ) { leave(); break; }
      // (the cells it went through when it gave up at an error cell, not the height the reference declares: a
      // whole column holds only the cells in use)
      const work = { cells: -1 };
      const v = valuesOf(block.ref(li), true, work);
      read += v ? v.length : work.cells >= 0 ? work.cells : block.cells;
      // (a level that can't be read, at an error cell or past the sheet, leaves the cache as it was: said too)
      if (!v || labels + bl + v.length > MAX_LEVEL_LABELS) { leave(); break; }
      bl += v.length;
      const pts = v.map((x) => (x === null || x === '' ? null : String(x)));
      for (const x of pts) if (x) bc += x.length;
      if (chars + bc > MAX_LEVEL_CHARS) { leave(); break; }
      now.push(pts);
    }
    if (now.length !== block.levels) { leave(); continue; }
    labels += bl;
    chars += bc;
    const count = now[0].length;
    const had = lvls.map((l) => new Map(kids(l, 'pt').map((pt): [number, string] => [Number(pt.getAttribute('idx')), kid(pt, 'v')?.textContent ?? '']).filter(([, t]) => t !== '')));
    const same = Number(kid(cache, 'ptCount')?.getAttribute('val') ?? -1) === count && lvls.length === now.length &&
      now.every((pts, li) => had[li].size === pts.slice(0, count).filter((x) => x !== null).length && pts.slice(0, count).every((x, i) => x === null || had[li].get(i) === x));
    if (same) continue;
    changed = true;
    const make = (name: string) => doc.createElementNS(C_NS, cache.prefix ? `${cache.prefix}:${name}` : name);
    for (const l of lvls) cache.removeChild(l);
    let ptCount = kid(cache, 'ptCount');
    if (!ptCount) { ptCount = make('ptCount'); cache.insertBefore(ptCount, cache.firstChild); }
    ptCount.setAttribute('val', String(count));
    let after: Node = ptCount;
    for (const pts of now) {
      const lvl = make('lvl');
      pts.slice(0, count).forEach((x, i) => {
        if (x === null) return;
        const pt = make('pt'), v = make('v');
        pt.setAttribute('idx', String(i));
        v.textContent = x;
        pt.appendChild(v);
        lvl.appendChild(pt);
      });
      cache.insertBefore(lvl, after.nextSibling);
      after = lvl;
    }
  }
  if (!changed) return text;
  const decl = /^\s*<\?xml[^>]*\?>\s*/.exec(text)?.[0] ?? '';
  return decl + new XMLSerializer().serializeToString(doc.documentElement);
}
