// Describing a drawing object by object, and comparing a drawing with a copy another program
// saved (ChemDraw, PowerPoint, Word), for automated round-trip checks: each object of the
// original is reported as the same, changed (moved, resized, its text or settings), changed kind
// (a TLC plate that came back as loose ovals and lines, a crystal structure as a plain picture),
// or lost, and each object only the copy has as added. Objects are the ones the app picks: a
// figure (its frame and everything drawn in it) is one object, a structure is one, and each other
// text, arrow and shape is one.

import { createHash } from 'node:crypto';
import type { Doc, Shape, Arrow, TextRun, TableData } from '../model';
import { arrowPoints, shapeBox, turnsIn, type TurnOf } from '../objects';
import { CHIRAL_FLAGS, enhancedText } from '../model';
import { flagsByAtom } from '../chem/chiral-flag';
import { TWO_POINT } from '../chem/pins';
import { shownFx } from '../render/picture-fx';
import { chartTitles } from '../render/chart-draw';
import { titleRunsOf, type ChartAxis, comboAs, onSecondAxis } from '../sheet/chart';
import { cellAlign, isCovered, tableSize } from '../table';
import { savedBorders, sharedBorders, tableBorders } from '../io/cdxml-table';
import { withHeadlessMeasure } from './figures';
import { figureAtoms, figureKind, structureSets } from './figure-kind';
import { asWordShows, factIndexOfSets, structures, type Drawing, type StructureInfo } from './ops';
import { installDom } from './engine';
import { pushAll } from '../io/min-max';
import { ours, said } from '../error-text';

type Box = { x1: number; y1: number; x2: number; y2: number };

/** One object of a drawing, as describe_objects lists it and compare_drawings compares it. */
export interface DrawnObject {
  /** Its place in the list, counting from 1. */
  n: number;
  /** What it is: a figure's kind ("TLC plate", "energy diagram"), "structure", "text", "arrow", or a shape's ("oval", "line", "picture"…). */
  kind: string;
  /** Its extent on the page, in points (y down), before it is turned. */
  box: Box;
  /** Degrees clockwise (the direction for arrows), left out at zero. */
  rot?: number;
  /** Its text: a text box's, a figure's labels, a chiral flag's word. */
  text?: string;
  /** What else tells it apart: a figure's settings, a structure's formula, SMILES, stereo groups and chiral flag, an arrow's heads, a shape's fill and line, a picture's content, a text's formatting. */
  details?: Record<string, unknown>;
  /** For a figure: how many objects are drawn inside it. */
  parts?: number;
  /** For an arrow that isn't straight: how far apart its ends are, in points. */
  span?: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const roundBox = (b: Box): Box => ({ x1: r2(b.x1), y1: r2(b.y1), x2: r2(b.x2), y2: r2(b.y2) });
const join = (bs: Box[]): Box | null => {
  if (!bs.length) return null;
  const o = { ...bs[0] };
  for (const b of bs) { o.x1 = Math.min(o.x1, b.x1); o.y1 = Math.min(o.y1, b.y1); o.x2 = Math.max(o.x2, b.x2); o.y2 = Math.max(o.y2, b.y2); }
  return o;
};
const runsText = (runs: TextRun[] | undefined) => runs?.map((r) => r.text).join('').trim() ?? '';
const capText = (doc: Doc, id: number) => runsText(doc.captions.get(id)?.runs);
const shapeText = (s: Shape) => runsText(s.text?.runs);

/** A cell's text as listed between the bars: in quotes when it has a bar, a quote or a slash of its own that would read as the end of the cell or row. */
const cellText = (runs: TextRun[] | undefined) => { const s = runsText(runs); return /[|"]|(?:^|\s)\/(?:\s|$)/.test(s) ? JSON.stringify(s) : s; };
/** A table's cells as one text: row by row, the cells of a row apart by bars. */
const tableText = (t: TableData) => t.rows.map((r) => r.map((c) => cellText(c.runs)).join(' | ')).join(' / ');

/** Something said of every cell, row by row: said once when it is the same for each row. */
const byRow = (rows: string[]) => (new Set(rows).size === 1 ? rows[0] : rows);

/**
 * The lines round a table's cells: their one width, or, where the cells have borders of their own (as
 * a PowerPoint file gives them), each cell's (left, top, right and bottom, in points), row by row.
 */
function tableLines(t: TableData, lineWidth: number): Record<string, unknown> {
  const own = sharedBorders(savedBorders(t, lineWidth)), plain = sharedBorders(tableBorders(t, t.lineW ?? lineWidth));
  // (a table in a PowerPoint style has the style's lines)
  if (same(own, plain)) return t.lines === 'none' || t.style ? {} : { lineWidth: r2(t.lineW ?? lineWidth) };
  return { borders: byRow(own.map((row) => row.map((b) => [b.left, b.top, b.right, b.bottom].map(r2).join(' ')).join(', '))) };
}

/** A table's size, joined cells, alignment, lines, title and notes (its cells' text is the object's text). */
function tableDetails(t: TableData, style: Doc['style']): Record<string, unknown> {
  const merged = t.rows.flatMap((r, i) => r.flatMap((c, k) => ((c.span ?? 1) > 1 || (c.rowSpan ?? 1) > 1 ? [`row ${i + 1}, column ${k + 1}: ${c.rowSpan ?? 1} × ${c.span ?? 1}`] : [])));
  const title = runsText(t.title), note = runsText(t.notes);
  // (each cell's look that is not plain: a formula's subscripts lost, a fill gone)
  const looks = t.rows.flatMap((r, i) => r.flatMap((c, k) => {
    const look = [...runLook(c.runs), ...(col(c.fill) ? [`fill ${col(c.fill)}`] : [])].join(', ');
    return look ? [`row ${i + 1}, column ${k + 1}: ${look}`] : [];
  }));
  const titleLook = runLook(t.title), noteLook = runLook(t.notes);
  return {
    rows: t.rows.length, columns: t.cols.length, headings: t.head, lines: t.lines, ...tableLines(t, style.lineWidth), textSize: r2(tableSize(t, style.captionSize)),
    // (as each cell lines up, whether the file says so for the cell or for its column)
    align: byRow(t.rows.map((r, i) => r.map((_, k) => (isCovered(t, i, k) ? '-' : cellAlign(t, i, k))).join(', '))),
    ...(t.style ? { style: t.style } : {}), ...(looks.length ? { format: looks } : {}), ...(merged.length ? { merged } : {}), ...(title ? { title } : {}), ...(titleLook.length ? { titleFormat: titleLook } : {}), ...(note ? { notes: note } : {}), ...(noteLook.length ? { notesFormat: noteLook } : {}),
  };
}
const col = (c: string | undefined) => (c ? c.trim().toLowerCase() : undefined);
const turned = (rot: number | undefined) => { const r = ((Math.round((rot ?? 0) * 10) / 10) % 360 + 360) % 360; return r ? { rot: r } : {}; };

/**
 * How text is formatted, run by run ("bold", "sub", "Times New Roman 12", "#ff0000"), the runs
 * that look alike joined: what a copy that keeps the words but not their look changes.
 */
function runLook(runs: readonly TextRun[] | undefined): string[] {
  const out: { look: string; n: number }[] = [];
  for (const r of runs ?? []) {
    if (!r.text) continue;
    const look = [r.bold && 'bold', r.italic && 'italic', r.underline && 'underline', r.sub && 'sub', r.sup && 'sup', r.formula && 'formula', r.strike && 'strike', r.font, r.size !== undefined && `${r2(r.size)} pt`, col(r.color)].filter(Boolean).join(' ') || 'plain';
    const last = out[out.length - 1];
    if (last && last.look === look) last.n += [...r.text].length;
    else out.push({ look, n: [...r.text].length });
  }
  // (one plain run says nothing)
  return out.length === 1 && out[0].look === 'plain' ? [] : out.map((x) => `${x.n}: ${x.look}`);
}

/** A picture's content, as a short hash of its bytes (two pictures with the same hash are the same picture). */
const contentHash = (src: string | undefined) => (src ? createHash('sha256').update(src.replace(/^data:[^,]*,/, '')).digest('hex').slice(0, 16) : undefined);

const flipDetails = (s: Shape) => ({
  ...(s.flipH ? { flipHorizontal: true } : {}),
  ...(s.flipV ? { flipVertical: true } : {}),
});

function axisDetails(a: ChartAxis | undefined, gridDefault = false) {
  return a && {
    min: a.min, max: a.max, step: a.step, log: !!a.log, grid: a.grid ?? gridDefault, reverse: !!a.reverse, numFmt: a.numFmt,
    titleFormat: runLook(titleRunsOf(a.title, a.titleRuns) ?? undefined),
  };
}

/** A figure's settings that say what it shows and how, to tell whether a copy kept them. */
function figureDetails(s: Shape, style: Doc['style']): Record<string, unknown> {
  const p = s.plate;
  if (p?.kind === 'tlc') return { lanes: p.lanes.map((l) => `${l.label}: ${l.marks}`), note: p.note, stain: p.look, showRf: p.rf, lines: p.lines, labels: p.labels };
  if (p?.kind === 'gel') return { lanes: p.lanes.map((l) => `${l.label}${l.ladder ? ' (marker)' : ''}: ${l.marks}`), note: p.note, dye: p.look, unit: p.unit, showSizes: p.sizes, labels: p.labels };
  if (p?.kind === 'mo' && p.mo) return {
    titles: p.mo.titles, levels: p.mo.levels.map((l) => `${l.column} ${l.label} ×${l.n} ${l.electrons}e`),
    energies: p.mo.levels.map((l) => l.e),
    sources: p.mo.levels.map((l) => [l.from ?? '', l.fromSide ?? '']),
    relative: !!p.mo.relative,
  };
  if (p?.kind === 'crystal' && p.crystal) {
    const c = p.crystal;
    // (its geometry as a short hash: atoms' places to 0.001 Å, the bonds, the cell and the data table)
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const geometry = createHash('sha256').update(JSON.stringify([
      c.atoms.map((a) => [a.label, a.el, a.xyz.map(r3)]), c.bonds, c.axes?.map((row) => row.map(r3)) ?? null, c.table ?? null,
    ])).digest('hex').slice(0, 16);
    return { name: c.name, atoms: c.atoms.length, bonds: c.bonds.length, style: c.view.style, geometry };
  }
  if (s.energy) return { quantity: s.energy.quantity, unit: s.energy.unit, paths: s.energy.paths.map((q) => q.points.map((x) => `${x.label} ${x.g ?? '-'}`).join(', ')) };
  if (s.torsion) return { unit: s.torsion.unit, extrema: s.torsion.extrema.map((x) => `${x.kind} ${Math.round(x.phi)}°`) };
  if (s.newman) return { kind: s.newman.kind, front: s.newman.front.map((g) => g.label), back: s.newman.back.map((g) => g.label), turn: s.newman.turn };
  if (s.chart) {
    const c = s.chart.chart;
    return {
      type: c.kind, data: s.chart.cells, ...chartTitles(c),
      titleFormat: runLook(titleRunsOf(c.title, c.titleRuns) ?? undefined), titleSize: c.titleSize,
      xAxis: axisDetails(c.x), yAxis: axisDetails(c.y, true), y2Axis: axisDetails(c.y2),
      legend: c.legend, stacked: !!c.stacked, percent: !!c.percent, palette: c.palette, background: col(c.background), border: c.border !== false,
      font: c.font, fontSize: c.fontSize, alt: c.alt,
      series: c.series.map((x, i) => ({
        // (a combo chart: which way this one is drawn and which axis it is measured against, both
        // editable in Chart Data. Only there: another kind of chart keeps the fields but draws
        // every series its own way, so two charts that look the same would compare as different.)
        name: x.name, x: x.x, y: x.y, ...(c.kind === 'combo' ? { as: comboAs(x, i), secondary: onSecondAxis(x, i) } : {}), color: col(x.color), marker: x.marker, markerSize: x.markerSize, line: x.line,
        smooth: !!x.smooth, dash: x.dash, lineWidth: x.lineWidth, labels: !!x.labels, errors: x.errors,
        ...(x.fit ? { fit: { kind: x.fit.kind, showEq: !!x.fit.showEq, showR2: !!x.fit.showR2, intercept: x.fit.intercept, color: col(x.fit.color) } } : {}),
      })),
    };
  }
  if (s.math) return { tex: s.math.tex };
  if (s.table) return tableDetails(s.table, style);
  return {};
}

/** An arrow that looks the same drawn the other way round: a line with no head, the same head at both ends, or an equilibrium arrow. */
const twoWay = (a: Pick<Arrow, 'headStyle' | 'tailStyle' | 'equilibrium'>) => !!a.equilibrium || a.headStyle === a.tailStyle;
/** Only the arrow's tail end has a head: it points that way. */
const pointsBack = (a: Arrow) => !twoWay(a) && a.headStyle === 'none';

/**
 * The way an arrow points, in degrees: toward its head (toward its tail when only that end has
 * one). An arrow that looks the same either way round has no way it points: its line's angle, 0 to 180.
 */
const arrowDirection = (a: Arrow) => {
  const [from, to] = pointsBack(a) ? [a.head, a.tail] : [a.tail, a.head];
  const deg = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  return twoWay(a) ? ((deg % 180) + 180) % 180 : deg;
};

/** A line along points, cut into this many equal lengths: the places between them say how it bends. */
const CURVE_PARTS = 8;
/**
 * How an S-shaped or elbow arrow runs, from the end it comes from (as arrowDirection has it): points
 * at even distances along its line, from the corner of its box. The same line has the same points
 * whichever program cut it into curves.
 */
function arrowCurve(a: Arrow, box: Box, turnOf?: TurnOf): [number, number][] {
  const pts = arrowPoints(a, 96, turnOf);
  // (an elbow that ends where it starts is one point)
  if (pts.length < 2) return [];
  if (pointsBack(a)) pts.reverse();
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const out: [number, number][] = [];
  for (let k = 1, i = 1; k < CURVE_PARTS; k++) {
    const want = (at[at.length - 1] * k) / CURVE_PARTS;
    while (i < pts.length - 1 && at[i] < want) i++;
    const step = at[i] - at[i - 1], t = step > 0 ? (want - at[i - 1]) / step : 0, p = pts[i - 1], q = pts[i];
    out.push([r2(p.x + (q.x - p.x) * t - box.x1), r2(p.y + (q.y - p.y) * t - box.y1)]);
  }
  return out;
}

/** An arrow's look: its heads (the one it points with as its head), line and kind (curved, equilibrium, no-go…). */
function arrowDetails(a: Arrow, box: Box, turnOf?: TurnOf): Record<string, unknown> {
  const back = pointsBack(a);
  // (an arc's side is told from the end it starts at: one that points back is the same arc the other way
  // round, and one with no way it points is taken along its line's angle, as arrowDirection has it)
  const raw = Math.atan2(a.head.y - a.tail.y, a.head.x - a.tail.x);
  const fromHead = twoWay(a) ? raw < 0 || raw === Math.PI : back;
  return {
    head: back ? a.tailStyle : a.headStyle, tail: back ? a.headStyle : a.tailStyle, headType: a.headType, line: a.line,
    ...(a.equilibrium ? { equilibrium: true } : {}), ...(a.noGo ? { noGo: a.noGoKind ?? 'cross' } : {}), ...(a.dipole ? { dipole: true } : {}),
    ...(a.elbow || a.bez?.length ? { ...(a.elbow ? { elbow: true } : {}), curve: arrowCurve(a, box, turnOf) } : a.sweep ? { curved: r2(((fromHead ? -a.sweep : a.sweep) * 180) / Math.PI) } : {}), ...(a.shaftSpacing ? { shafts: 2 } : {}), ...(a.hidden ? { hidden: true } : {}), ...(col(a.color) ? { color: col(a.color) } : {}),
  };
}

/** The side an arrow's line bends to, going the way it points (a two-way one along its line's angle): '' for a straight one, however it is stored. */
function bendSide(a: Arrow): string {
  const pts = arrowPoints(a, 24), raw = Math.atan2(a.head.y - a.tail.y, a.head.x - a.tail.x);
  if (twoWay(a) ? raw < 0 || raw === Math.PI : pointsBack(a)) pts.reverse();
  const p = pts[0], q = pts[pts.length - 1], long = p && q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
  if (!(long > 0)) return 'curved';
  const off = pts.map((v) => ((q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x)) / (long * long));
  // (down the page is positive, so off to the right of the way it points)
  const right = off.some((v) => v > 0.02), left = off.some((v) => v < -0.02);
  // (an S-shaped one by the side it bends to first, so its mirror image differs)
  if (right && left) return `curved both ways, ${off.find((v) => Math.abs(v) > 0.02)! > 0 ? 'right' : 'left'} first`;
  return right ? 'curved right' : left ? 'curved left' : '';
}

/** An arrow's look in a few words, without where its line runs: what tells a frame's arrows apart besides their directions. */
function arrowLook(a: Arrow): string {
  const { elbow, ...d } = arrowDetails(a, { x1: 0, y1: 0, x2: 0, y2: 0 });
  return [`${d.head}/${d.tail}`, d.headType, d.line, d.equilibrium && 'equilibrium', d.noGo && `no-go ${d.noGo}`, d.dipole && 'dipole', elbow ? 'elbow' : bendSide(a), d.shafts && 'two shafts', d.color].filter(Boolean).join(' ');
}

/** A line, and a lone pair or its bar, look the same taken from either end. */
const eitherEnd = (kind: string, symbol?: unknown) => kind === 'line' || symbol === 'LonePair' || symbol === 'LonePairBar';

/** A shape's look: its outline and fill (and a picture's content). */
/** A picture's crop as text, to four places; '' when it takes nothing off (as having none does). */
function cropOf(s: Shape): string {
  const c = s.crop;
  if (!c) return '';
  const sides = [c.l, c.t, c.r, c.b].map((x) => Math.round((x || 0) * 10000) / 10000);
  return sides.some(Boolean) ? sides.join(' ') : '';
}

/** A picture's settings as text, their names in one order whichever file they were read from. */
function settingsText(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}

/** A Picture Style as text: its line (black where no color is said), its rounded corners and its shadow; '' where there is none. */
function pictureStyle(s: Shape): string {
  const { line, lineColor, round, shadow } = s.look ?? {};
  return [line ? `line ${r2(line)} ${col(lineColor) ?? '#000000'}` : '', round ? `rounded ${Math.round(round * 10000) / 10000}` : '', shadow ? `${shadow} shadow` : ''].filter(Boolean).join(', ');
}

function shapeDetails(s: Shape): Record<string, unknown> {
  // (which way a line slants, a bracket opens, or a lone pair or radical ion's dot and sign lie: its box doesn't say)
  const deg = s.kind === 'line' || s.kind === 'bracket' || (s.kind === 'symbol' && TWO_POINT.has(s.symbol ?? '')) ? (Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI : null;
  const turn = eitherEnd(s.kind, s.symbol) ? 180 : 360;
  return {
    ...flipDetails(s),
    ...(deg !== null ? { angle: r2(((deg % turn) + turn) % turn) } : {}),
    ...(s.kind === 'symbol' && s.symbol && !(s.symbol in CHIRAL_FLAGS) ? { symbol: s.symbol } : {}),
    ...(s.kind === 'bracket' ? { bracket: s.bracket ?? 'square', ...(s.pair ? { pair: true } : {}), ...(s.repeat ? { repeat: s.repeat } : {}) } : {}),
    ...(col(s.color) ? { color: col(s.color) } : {}),
    ...(s.filled ? { fill: s.fill ?? 'solid', ...(s.shadeSteps ? { tones: r2(s.shadeSteps) } : {}), ...(col(s.fillColor) ? { fillColor: col(s.fillColor) } : {}), ...(s.fill === 'gradient' ? { gradient: [col(s.fill2) ?? '#ffffff', s.gradRadial ? 'radial' : s.gradAngle ?? 90] } : {}), ...(s.fade !== undefined ? { fade: s.fade } : {}) } : {}),
    ...(s.shadow ? { shadow: true } : {}),
    ...(s.transparency ? { transparency: r2(s.transparency) } : {}),
    ...(s.pattern ? { pattern: s.pattern, ...(col(s.patternColor) ? { patternColor: col(s.patternColor) } : {}), ...(s.patternSize !== undefined ? { patternSpacing: r2(s.patternSize) } : {}), ...(s.patternTransparency ? { patternTransparency: r2(s.patternTransparency) } : {}) } : {}),
    ...(s.dashed ? { dashed: true } : {}), ...(s.dotted ? { dotted: true } : {}),
    ...(s.lineWidth !== undefined ? { lineWidth: r2(s.lineWidth) } : {}),
    ...(s.lineTransparency ? { lineTransparency: r2(s.lineTransparency) } : {}),
    ...(s.hidden ? { hidden: true } : {}), ...(s.link ? { link: s.link } : {}),
    // (a picture is drawn cropped, so two pictures of one image cropped differently are not the same
    // picture; a crop is a fraction of the picture, so it is compared to four places, and a crop
    // that takes nothing off is the same as none)
    // (and what else changes how it is drawn: the corrections and color of Picture Format, and the Picture Style)
    ...(s.kind === 'picture' ? { content: contentHash(s.src), ...(cropOf(s) ? { crop: cropOf(s) } : {}), ...(shownFx(s.fx) ? { pictureFx: settingsText(shownFx(s.fx)) } : {}), ...(pictureStyle(s) ? { pictureStyle: pictureStyle(s) } : {}) } : {}),
  };
}

/**
 * The objects of a drawing, in the order the file holds them: figures first (each with the parts
 * drawn in it counted, not listed), then structures, text, arrows and other shapes. With
 * `chemistry`, each structure's formula and SMILES (RDKit), as read_drawing gives them; when they
 * can't be worked out, `notes` says so (the structures are still compared by their atoms).
 */
export async function drawnObjects(doc: Doc, chemistry = true, notes: string[] = []): Promise<DrawnObject[]> {
  installDom();
  const out: Omit<DrawnObject, 'n'>[] = [];
  const inFigure = { captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
  // (each structure's formula and SMILES first: the measuring below is done all at once)
  let facts: StructureInfo[] | null = null;
  if (chemistry && doc.atoms.size) {
    facts = await structures(doc).catch((e) => { notes.push(`the structures' formulas and SMILES could not be calculated (${(e as Error).message})`); return null; });
    const failed = facts?.filter((f) => f.error).length ?? 0;
    if (failed) notes.push(`${failed} structure${failed === 1 ? '\'s' : 's\''} formula and SMILES could not be calculated`);
  }
  return withHeadlessMeasure(doc, (m) => {
    const capBox = (id: number) => m.captionBox(doc.captions.get(id)!);
    // figures, and other frames that hold parts (a diagram, a frame round a scheme)
    for (const s of doc.shapes.values()) {
      const kind = figureKind(s);
      if (!kind && !s.frame) continue;
      const f = s.frame;
      if (f) {
        // (a figure's own atoms are part of it; a structure inside a plain frame is still listed as a
        // structure, numbered as info and set_stereo count them: structureSets)
        for (const c of f.captions) inFigure.captions.add(c);
        for (const a of f.arrows) inFigure.arrows.add(a);
        for (const x of f.shapes) inFigure.shapes.add(x);
      }
      inFigure.shapes.add(s.id);
      const texts = f ? f.captions.map((c) => capText(doc, c)).filter(Boolean) : s.table ? [tableText(s.table)] : [];
      const arrows = !kind && f ? f.arrows.map((id) => doc.arrows.get(id))
        .filter((a): a is Arrow => !!a && (a.headStyle !== 'none' || a.tailStyle !== 'none'))
        .map((a) => ({ at: turned(arrowDirection(a)).rot ?? 0, look: arrowLook(a) })).sort((x, y) => x.at - y.at || (x.look < y.look ? -1 : x.look > y.look ? 1 : 0)) : [];
      const details = { ...(kind ? figureDetails(s, doc.style) : {}), ...flipDetails(s), ...(arrows.length ? { arrowDirections: arrows.map((a) => a.at), arrowLooks: arrows.map((a) => a.look) } : {}) };
      out.push({
        kind: kind ?? 'frame', box: roundBox(shapeBox(s)), ...turned(s.rot),
        ...(texts.length ? { text: texts.join(' | ') } : {}),
        ...(kind || Object.keys(details).length ? { details } : {}),
        ...(f ? { parts: f.atoms.length + f.captions.length + f.arrows.length + f.shapes.length } : {}),
      });
    }
    // structures (atoms joined by bonds), outside figures
    const inFigureAtoms = figureAtoms(doc);
    const atomOrder = new Map([...doc.atoms.keys()].map((id, i) => [id, i]));
    const flags = flagsByAtom(doc, doc.atoms.keys());
    const sets = structureSets(doc);
    // (structures() lists a salt's grouped counterions once, with its structure: each set's own entry)
    const factAt = facts ? factIndexOfSets(doc, sets) : [];
    for (const [i, frag] of sets.entries()) {
      const ids = [...frag].filter((id) => !doc.atoms.get(id)!.multi && !inFigureAtoms.has(id));
      ids.sort((a, b) => atomOrder.get(a)! - atomOrder.get(b)!);
      if (!ids.length) continue;
      const atoms = ids.map((id) => doc.atoms.get(id)!);
      const boxes = atoms.flatMap((a) => { const b = m.atomBoxes(a); return b.length ? b : [{ x1: a.x, y1: a.y, x2: a.x, y2: a.y }]; });
      const bonds = new Set(ids.flatMap((id) => doc.adj.get(id) ?? []));
      const fact = factAt[i] >= 0 ? facts?.[factAt[i]] : undefined;
      // stereo groups with their atoms, numbered from 1 in the file's atom order ("&1: 3, 6")
      const groups = new Map<string, number[]>();
      atoms.forEach((a, k) => { if (a.enhStereo) { const g = enhancedText(a.enhStereo); groups.set(g, [...(groups.get(g) ?? []), k + 1]); } });
      const flag = flags.get(ids[0])?.flag;
      out.push({
        kind: 'structure', box: roundBox(join(boxes)!),
        details: {
          atoms: atoms.length, bonds: bonds.size,
          ...(fact?.formula ? { formula: fact.formula } : {}), ...(fact?.smiles ? { smiles: fact.smiles } : {}),
          ...(groups.size ? { stereoGroups: [...groups].map(([g, ns]) => `${g}: ${ns.join(', ')}`).sort() } : {}),
          ...(flag ? { chiralFlag: flag } : {}),
        },
      });
    }
    for (const c of doc.captions.values()) {
      if (inFigure.captions.has(c.id)) continue;
      const look = runLook(c.runs);
      out.push({ kind: 'text', box: roundBox(capBox(c.id)), ...turned(c.rot), text: capText(doc, c.id), ...(look.length ? { details: { format: look } } : {}) });
    }
    // (an elbow stuck to a turned shape runs as it is drawn: out of the side as turned)
    const turnOf = turnsIn(doc.shapes);
    for (const a of doc.arrows.values()) {
      if (inFigure.arrows.has(a.id)) continue;
      const bent = !!(a.elbow || a.bez?.length || a.sweep);
      const box = roundBox(join((bent ? arrowPoints(a, 96, turnOf) : [a.tail, a.head]).map((p) => ({ x1: p.x, y1: p.y, x2: p.x, y2: p.y })))!);
      out.push({ kind: 'arrow', box, ...turned(arrowDirection(a)), details: arrowDetails(a, box, turnOf), ...(bent ? { span: r2(Math.hypot(a.head.x - a.tail.x, a.head.y - a.tail.y)) } : {}) });
    }
    for (const s of doc.shapes.values()) {
      if (inFigure.shapes.has(s.id)) continue;
      const flag = s.kind === 'symbol' && s.symbol && CHIRAL_FLAGS[s.symbol as keyof typeof CHIRAL_FLAGS];
      const kind = flag ? 'chiral flag' : s.kind === 'geo' ? `shape (${s.geo ?? 'geo'})` : s.kind;
      const t = flag ? String(s.symbol) : shapeText(s);
      const d = { ...shapeDetails(s), ...(s.text ? (() => { const l = runLook(s.text.runs); return l.length ? { format: l } : {}; })() : {}) };
      out.push({ kind, box: roundBox(shapeBox(s)), ...turned(s.rot), ...(t ? { text: t } : {}), ...(Object.keys(d).length ? { details: d } : {}) });
    }
    return out.map((o, i) => ({ n: i + 1, ...o }));
  });
}

/** Describe the drawing with the scale and orientation Word applies to the whole figure. */
export async function drawingObjects(d: Drawing, notes: string[] = []): Promise<DrawnObject[]> {
  if (d.unseen) {
    notes.push(`${d.name} is hidden in Word's Selection Pane (itself or the text box it is in), so nothing of it is listed.`);
    return [];
  }
  d = asWordShows(d);
  const objects = await drawnObjects(d.doc, true, notes);
  const f = d.figureTransform;
  if (!f) return objects;
  const details = {
    ...((f.scale ?? 1) !== 1 ? { figureScale: f.scale } : {}),
    ...(f.rot ? { figureRotation: f.rot } : {}),
    ...(f.flipH ? { figureFlipHorizontal: true } : {}),
    ...(f.flipV ? { figureFlipVertical: true } : {}),
  };
  return Object.keys(details).length ? objects.map((o) => ({ ...o, details: { ...o.details, ...details } })) : objects;
}

// ------------------------------------------------------------------ comparing

export type CompareStatus = 'same' | 'changed' | 'changed kind' | 'lost' | 'added';

export interface CompareRow {
  status: CompareStatus;
  kind: string;
  /** The object in the original and in the copy (its number in describe_objects' list, its box). */
  original?: { n: number; box: Box };
  copy?: { n: number; box: Box };
  /** For a changed kind: what the copy has in its place, counted by kind ("6 oval, 4 text"). */
  became?: string;
  reasons?: string[];
}

export interface CompareResult {
  summary: Record<CompareStatus, number>;
  /** How far the copy's drawing as a whole sits from the original's (taken off before comparing places). */
  shift: { dx: number; dy: number };
  rows: CompareRow[];
  /** What the comparison could not look at (structures whose SMILES could not be worked out). */
  notes: string[];
}

const centre = (b: Box) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
const dist = (a: Box, b: Box) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);
const area = (b: Box) => Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
const overlap = (a: Box, b: Box) => area({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) });
const inside = (p: { x: number; y: number }, b: Box, pad: number) => p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad;
const moveBox = (b: Box, dx: number, dy: number): Box => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
const norm = (t: string | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sizeOf = (b: Box) => ({ w: b.x2 - b.x1, h: b.y2 - b.y1 });
const median = (xs: number[]) => { const v = [...xs].sort((p, q) => p - q); const k = v.length >> 1; return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2; };
const turnOf = (o: DrawnObject) => o.rot ?? 0;
/** An arrow listed as looking the same either way round (its direction is a line's angle, 0 to 180). */
const twoWayArrow = (o: DrawnObject) => o.kind === 'arrow' && twoWay({ headStyle: o.details?.head as Arrow['headStyle'], tailStyle: o.details?.tail as Arrow['tailStyle'], equilibrium: o.details?.equilibrium === true });
const turnBy = (a: DrawnObject, b: DrawnObject) => {
  const half = twoWayArrow(a) && twoWayArrow(b);
  const d = half ? ((turnOf(b) - turnOf(a)) % 180 + 270) % 180 - 90 : ((turnOf(b) - turnOf(a)) % 360 + 540) % 360 - 180;
  return r2(d);
};
/**
 * How far an object may turn and still be the same: for an arrow, as far as moving one end by the
 * tolerance turns it (a short arrow turns further for the same move), and never less than half a degree.
 */
const turnLimit = (o: DrawnObject, tolerance: number) => {
  if (o.kind !== 'arrow') return 0.5;
  const { w, h } = sizeOf(o.box), length = o.span ?? Math.hypot(w, h);
  return Math.max(0.5, length > 0 ? Math.atan2(tolerance, length) * 180 / Math.PI : 0);
};

/** Details that say where a line runs, measured from the drawing: near enough is the same (sameDetail). */
const MEASURED = new Set(['curve', 'curved', 'angle']);
/** Whether two arrows' lines run through the same places, near enough. */
const curveNear = (x: unknown, y: unknown, tolerance: number) => {
  if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return x === y;
  return (x as [number, number][]).every((p, i) => { const q = (y as [number, number][])[i]; return Math.hypot(p[0] - q[0], p[1] - q[1]) <= tolerance; });
};

/** The points `arrowCurve` would give an arrow that isn't bent, of the same box and direction. */
const straightCurve = (o: DrawnObject): [number, number][] | undefined => {
  if (o.kind !== 'arrow' || o.details?.curved !== undefined || o.details?.elbow) return undefined;
  const { w, h } = sizeOf(o.box), a = (turnOf(o) * Math.PI) / 180;
  const back = Math.cos(a) < 0, up = Math.sin(a) < 0;
  return Array.from({ length: CURVE_PARTS - 1 }, (_, i) => { const t = (i + 1) / CURVE_PARTS; return [(back ? 1 - t : t) * w, (up ? 1 - t : t) * h]; });
};

/** Whether detail `k` of two objects of one kind says the same. */
function sameDetail(k: string, o: DrawnObject, p: DrawnObject, tolerance: number): boolean {
  let x = o.details?.[k], y = p.details?.[k];
  if (same(x, y) || !MEASURED.has(k)) return same(x, y);
  // (control points that lie along the arrow bend nothing: such an arrow is a straight one)
  if (k === 'curve') { x ??= straightCurve(o); y ??= straightCurve(p); }
  const eitherWay = twoWayArrow(o) && twoWayArrow(p);
  if (k === 'curve') return curveNear(x, y, tolerance) || (eitherWay && Array.isArray(y) && curveNear(x, [...y].reverse(), tolerance));
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  if (k === 'curved') {
    // (an arc with no way it points, its ends taken the other way round: its side is told from the other end,
    // and a level one's angle can come out as 0 in one drawing and 180 in the other)
    const other = eitherWay && Math.abs(turnOf(o) - turnOf(p)) > 90;
    return Math.abs(x - (other ? -y : y)) < 0.05;
  }
  // (a bracket opens to one side)
  const turn = eitherEnd(o.kind, o.details?.symbol) ? 180 : 360, d = Math.abs(((y - x) % turn + 1.5 * turn) % turn - turn / 2);
  const { w, h } = sizeOf(o.box), length = Math.hypot(w, h);
  return d <= Math.max(0.5, length > 0 ? (Math.atan2(tolerance, length) * 180) / Math.PI : 0);
}
/** The details of two objects of one kind that differ. */
const changedDetails = (o: MatchObject, p: MatchObject, tolerance: number): string[] => (o.matchDetails === p.matchDetails ? []
  : [...new Set([...Object.keys(o.details ?? {}), ...Object.keys(p.details ?? {})])].filter((k) => !sameDetail(k, o, p, tolerance)));

interface MatchObject extends DrawnObject {
  matchText: string;
  matchDetails: string;
  /** `matchDetails` without what is measured, and whether anything is: most pairs are told apart by these alone. */
  plainDetails: string;
  measured: boolean;
  lookKey: string;
}

function forMatching(o: DrawnObject): MatchObject {
  const matchText = norm(o.text), matchDetails = JSON.stringify(o.details ?? {});
  // (what is measured is left out: it is never quite the same in a copy)
  const all = Object.entries(o.details ?? {}), look = all.filter(([k]) => !MEASURED.has(k)), measured = look.length < all.length;
  return { ...o, matchText, matchDetails, plainDetails: measured ? JSON.stringify(Object.fromEntries(look)) : matchDetails, measured, lookKey: JSON.stringify([o.kind, matchText, look, o.parts]) };
}

/** Whether any detail of two objects of one kind differs (changedDetails, without listing them). */
const detailsDiffer = (o: MatchObject, p: MatchObject, tolerance: number): boolean => o.matchDetails !== p.matchDetails
  && (o.plainDetails !== p.plainDetails || ((o.measured || p.measured) && [...MEASURED].some((k) => !sameDetail(k, o, p, tolerance))));

/** How many ways two objects of one kind differ apart from where they are. */
function unlike(o: MatchObject, p: MatchObject, tolerance: number): number {
  let n = 0;
  if (o.matchText !== p.matchText) n++;
  if (detailsDiffer(o, p, tolerance)) n++;
  if (o.parts !== p.parts) n++;
  const a = sizeOf(o.box), b = sizeOf(p.box);
  if (Math.abs(a.w - b.w) > tolerance || Math.abs(a.h - b.h) > tolerance) n++;
  if (Math.abs(turnBy(o, p)) > turnLimit(o, tolerance)) n++;
  return n;
}

function getOrAdd<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const value = map.get(key);
  if (value !== undefined) return value;
  const made = make();
  map.set(key, made);
  return made;
}

/** An index of occupied cells for finding items in a rectangular region. */
class PointBuckets<T> {
  private readonly cells = new Map<string, { x: number; y: number; items: T[] }>();

  constructor(private readonly step: number) {}

  add(p: { x: number; y: number }, item: T): void {
    const x = Math.floor(p.x / this.step), y = Math.floor(p.y / this.step);
    getOrAdd(this.cells, `${x},${y}`, () => ({ x, y, items: [] })).items.push(item);
  }

  *within(b: Box, pad: number): IterableIterator<T> {
    const x1 = Math.floor((b.x1 - pad) / this.step), x2 = Math.floor((b.x2 + pad) / this.step);
    const y1 = Math.floor((b.y1 - pad) / this.step), y2 = Math.floor((b.y2 + pad) / this.step);
    const nx = x2 - x1 + 1, ny = y2 - y1 + 1;
    if (nx * ny <= this.cells.size) {
      for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
        const cell = this.cells.get(`${x1 + x},${y1 + y}`);
        if (cell) yield* cell.items;
      }
    } else {
      for (const { x, y, items } of this.cells.values()) {
        if (x >= x1 && x <= x2 && y >= y1 && y <= y2) yield* items;
      }
    }
  }
}

const pointBox = ({ x, y }: { x: number; y: number }): Box => ({ x1: x, y1: y, x2: x, y2: y });

type Pair = { i: number; j: number; d: number; u: number };
const PAIRS_PER_OBJECT = 32;
const pairOrder = (a: Pair, b: Pair) => Number(a.u !== 0) - Number(b.u !== 0) || a.d - b.d || a.u - b.u || a.i - b.i || a.j - b.j;

/** Pairs, the first in pairOrder out first (a binary heap). */
class PairHeap {
  private h: Pair[] = [];
  push(p: Pair): void {
    const h = this.h;
    let k = h.push(p) - 1;
    while (k > 0) { const up = (k - 1) >> 1; if (pairOrder(h[k], h[up]) >= 0) break; [h[k], h[up]] = [h[up], h[k]]; k = up; }
  }
  pop(): Pair | undefined {
    const h = this.h, top = h[0], last = h.pop();
    if (!h.length || !last) return top;
    h[0] = last;
    for (let k = 0; ;) {
      const l = 2 * k + 1, r = l + 1;
      let m = k;
      if (l < h.length && pairOrder(h[l], h[m]) < 0) m = l;
      if (r < h.length && pairOrder(h[r], h[m]) < 0) m = r;
      if (m === k) break;
      [h[k], h[m]] = [h[m], h[k]]; k = m;
    }
    return top;
  }
}

function pairObjects(a: MatchObject[], b: MatchObject[], tolerance: number, used: Set<number>): Map<number, number> {
  const pairOf = new Map<number, number>();
  const take = (i: number, j: number) => { pairOf.set(i, j); used.add(j); };
  // Zero-distance identical pairs come first. Match duplicates in file order without listing their combinations.
  const samePlace = new Map<string, number[]>();
  const key = (o: MatchObject) => JSON.stringify([o.lookKey, o.matchDetails, o.box.x1, o.box.y1, o.box.x2, o.box.y2, turnOf(o)]);
  for (let j = b.length - 1; j >= 0; j--) getOrAdd(samePlace, key(b[j]), () => []).push(j);
  a.forEach((o, i) => {
    const j = samePlace.get(key(o))?.pop();
    if (j !== undefined) take(i, j);
  });

  const byKind = new Map<string, PointBuckets<number>>();
  const cellSize = Math.max(16, tolerance * 4);
  b.forEach((p, j) => {
    if (!used.has(j)) getOrAdd(byKind, p.kind, () => new PointBuckets<number>(cellSize)).add(centre(p.box), j);
  });
  function* candidates(i: number): IterableIterator<Pair> {
    const o = a[i], grid = byKind.get(o.kind);
    if (!grid) return;
    const { w, h } = sizeOf(o.box);
    const reach = Math.max(4 * tolerance, 0.5 * Math.hypot(w, h));
    for (const j of grid.within(pointBox(centre(o.box)), 4 * reach)) {
      if (used.has(j)) continue;
      const p = b[j], d = dist(o.box, p.box);
      if (d > 4 * reach) continue;
      const u = unlike(o, p, tolerance);
      if (d <= reach || u === 0) yield { i, j, d, u };
    }
  }

  const pairs: Pair[] = [], clipped: number[] = [];
  a.forEach((_o, i) => {
    if (pairOf.has(i)) return;
    const nearest: Pair[] = [];
    let full = false;
    for (const p of candidates(i)) {
      if (nearest.length === PAIRS_PER_OBJECT) {
        full = true;
        if (pairOrder(p, nearest[nearest.length - 1]) >= 0) continue;
        nearest.pop();
      }
      nearest.push(p);
      nearest.sort(pairOrder);
    }
    if (full) clipped.push(i);
    pushAll(pairs, nearest);
  });
  pairs.sort(pairOrder);
  for (const p of pairs) if (!pairOf.has(p.i) && !used.has(p.j)) take(p.i, p.j);
  // Recover matches whose retained candidates were all taken: each object's best remaining pair, the
  // best of them first (an exact match before a changed one). An object whose pair went to another
  // looks again and goes back in its place in the order (its pair can only get worse as more are
  // taken, so the best in the queue whose pair is still free is the best there is): each object
  // looks again only when its pair is taken, so many objects alike in one place stay quick.
  const bestOf = (i: number): Pair | undefined => {
    let b: Pair | undefined;
    for (const p of candidates(i)) if (!b || pairOrder(p, b) < 0) b = p;
    return b;
  };
  const queue = new PairHeap();
  for (const i of clipped) if (!pairOf.has(i)) { const b = bestOf(i); if (b) queue.push(b); }
  for (let p = queue.pop(); p; p = queue.pop()) {
    if (pairOf.has(p.i)) continue;
    if (!used.has(p.j)) { take(p.i, p.j); continue; }
    const again = bestOf(p.i);
    if (again) queue.push(again);
  }
  return pairOf;
}

/** Kinds a figure is made of when it comes back in pieces (ovals, lines, text…), not a figure of another kind. */
const FIGURE_KINDS = new Set(['TLC plate', 'gel', 'MO diagram', 'd-orbital splitting diagram', 'crystal structure', 'energy diagram', 'torsion chart', 'Newman projection', 'sawhorse projection', 'chart', 'equation', 'diagram', 'table', 'frame']);

/** The comparison with the copy moved by dx, dy first. */
function compareAt(a: MatchObject[], b: MatchObject[], tolerance: number, dx: number, dy: number): { rows: CompareRow[]; matched: number; alike: number } {
  const bb = b.map((o) => ({ ...o, box: moveBox(o.box, dx, dy) }));
  const used = new Set<number>();
  const rows: CompareRow[] = [];
  const unmatched: DrawnObject[] = [];
  const pairOf = pairObjects(a, bb, tolerance, used);
  let alike = 0;
  a.forEach((o, i) => {
    const j = pairOf.get(i);
    if (j === undefined) { unmatched.push(o); return; }
    const p = bb[j];
    const reasons: string[] = [];
    const d = dist(o.box, p.box);
    if (d > tolerance) reasons.push(`moved ${r2(d)} pt`);
    const dw = (p.box.x2 - p.box.x1) - (o.box.x2 - o.box.x1), dh = (p.box.y2 - p.box.y1) - (o.box.y2 - o.box.y1);
    if (Math.abs(dw) > tolerance || Math.abs(dh) > tolerance) reasons.push(`resized by ${r2(dw)} × ${r2(dh)} pt`);
    const t = turnBy(o, p);
    if (Math.abs(t) > turnLimit(o, tolerance)) reasons.push(o.kind === 'arrow' ? `direction changed by ${t}°` : `rotated by ${t}°`);
    if (o.matchText !== p.matchText) reasons.push(`text "${o.matchText}" became "${p.matchText}"`);
    if (o.parts !== undefined && p.parts !== undefined && o.parts !== p.parts) reasons.push(`${o.parts} parts became ${p.parts}`);
    for (const k of changedDetails(o, p, tolerance)) {
      const x = o.details?.[k], y = p.details?.[k];
      reasons.push(k === 'curve' && x && y ? 'its line bends another way' : k === 'curve' ? (x ? 'its line no longer bends as it did' : 'its line bends now') : `${k}: ${JSON.stringify(x ?? null)} became ${JSON.stringify(y ?? null)}`);
    }
    if (!reasons.length) alike++;
    rows.push({ status: reasons.length ? 'changed' : 'same', kind: o.kind, original: { n: o.n, box: o.box }, copy: { n: p.n, box: b[j].box }, ...(reasons.length ? { reasons } : {}) });
  });
  const matched = pairOf.size;
  // what is left: an object whose place the copy fills with things of other kinds changed kind
  const remaining = new PointBuckets<number>(Math.max(16, tolerance * 4));
  bb.forEach((p, j) => { if (!used.has(j)) remaining.add(centre(p.box), j); });
  for (const o of unmatched) {
    const pad = tolerance;
    const big = area(o.box) > 0;
    const region = big ? o.box : pointBox(centre(o.box));
    const there = [...remaining.within(region, pad)].filter((j) => !used.has(j) && bb[j].kind !== o.kind)
      .sort((i, j) => i - j).map((j) => ({ p: bb[j], j })).filter(({ p }) =>
        big ? inside(centre(p.box), o.box, pad) && (area(p.box) === 0 || overlap(o.box, p.box) >= 0.5 * area(p.box)) : dist(o.box, p.box) <= pad);
    // a figure in pieces: what is left inside it; any other object: one object of another kind in its place
    const fits = FIGURE_KINDS.has(o.kind) ? there : there.filter(({ p }) => dist(o.box, p.box) <= Math.max(pad, 0.25 * Math.hypot(o.box.x2 - o.box.x1, o.box.y2 - o.box.y1))).slice(0, 1);
    if (!fits.length) { rows.push({ status: 'lost', kind: o.kind, original: { n: o.n, box: o.box } }); continue; }
    for (const { j } of fits) used.add(j);
    const counts = new Map<string, number>();
    for (const { p } of fits) counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
    const became = [...counts].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${n} ${k}`).join(', ');
    const only = fits.length === 1 ? fits[0] : null;
    rows.push({ status: 'changed kind', kind: o.kind, original: { n: o.n, box: o.box }, ...(only ? { copy: { n: only.p.n, box: b[only.j].box } } : {}), became });
  }
  bb.forEach((p, j) => { if (!used.has(j)) rows.push({ status: 'added', kind: p.kind, copy: { n: p.n, box: b[j].box } }); });
  return { rows, matched, alike };
}

/**
 * How far the copy as a whole may have moved: none, and the median offset of the objects found in
 * both that are alike in every other way (same kind, text, settings and size). Never from the
 * drawing's extent, which an object lost or added at its edge would move.
 */
function shifts(a: MatchObject[], b: MatchObject[], tolerance: number): { dx: number; dy: number }[] {
  const sizePoint = (o: MatchObject) => ({ x: o.box.x2 - o.box.x1, y: o.box.y2 - o.box.y1 });
  const byLook = (objects: MatchObject[]) => {
    const index = new Map<string, PointBuckets<MatchObject>>();
    for (const o of objects) {
      getOrAdd(index, o.lookKey, () => new PointBuckets<MatchObject>(Math.max(1, tolerance))).add(sizePoint(o), o);
    }
    return index;
  };
  const originals = byLook(a), copies = byLook(b);
  const uniqueLike = (index: ReturnType<typeof byLook>, o: MatchObject) => {
    const grid = index.get(o.lookKey);
    if (!grid) return undefined;
    let found: MatchObject | undefined;
    for (const p of grid.within(pointBox(sizePoint(o)), tolerance)) {
      if (unlike(o, p, tolerance) !== 0) continue;
      if (found) return undefined;
      found = p;
    }
    return found;
  };
  const dxs: number[] = [], dys: number[] = [];
  for (const o of a) {
    const like = uniqueLike(copies, o);
    if (!like || !uniqueLike(originals, o)) continue;
    const c = centre(o.box), d = centre(like.box);
    dxs.push(c.x - d.x); dys.push(c.y - d.y);
  }
  const out = [{ dx: 0, dy: 0 }];
  if (dxs.length) { const m = { dx: r2(median(dxs)), dy: r2(median(dys)) }; if (m.dx || m.dy) out.push(m); }
  return out;
}

/**
 * Compare a drawing with its copy, object by object. `tolerance` is how far (points) an object may
 * move or change size and still be the same (3 when not given). The copy as a whole may sit
 * elsewhere on the page: no move, and the move of the objects it kept unchanged, are both tried,
 * and the one that finds more objects the same is used.
 */
export function compareObjects(a: DrawnObject[], b: DrawnObject[], tolerance = 3, notes: string[] = []): CompareResult {
  let best: { rows: CompareRow[]; matched: number; alike: number; dx: number; dy: number } | null = null;
  const original = a.map(forMatching), copy = b.map(forMatching);
  for (const { dx, dy } of shifts(original, copy, tolerance)) {
    const r = { ...compareAt(original, copy, tolerance, dx, dy), dx, dy };
    if (!best || r.alike > best.alike || (r.alike === best.alike && r.matched > best.matched)) best = r;
  }
  const summary: Record<CompareStatus, number> = { same: 0, changed: 0, 'changed kind': 0, lost: 0, added: 0 };
  for (const r of best!.rows) summary[r.status]++;
  return { summary, shift: { dx: 0 - best!.dx || 0, dy: 0 - best!.dy || 0 }, rows: best!.rows, notes };
}

/** Compare two drawings (as read from their files), object by object. */
export async function compareDrawings(original: Drawing, copy: Drawing, tolerance = 3): Promise<CompareResult> {
  // (nothing of a hidden figure is listed, so two of them would compare as the same whatever they hold)
  for (const [d, which] of [[original, 'the original'], [copy, 'the copy']] as const) if (d.unseen) throw said`The figure in ${ours(which)} is hidden in Word's Selection Pane (itself or the text box it is in), so it cannot be compared.`;
  const na: string[] = [], nb: string[] = [];
  const a = await drawingObjects(original, na), b = await drawingObjects(copy, nb);
  return compareObjects(a, b, tolerance, [...na.map((n) => `the original: ${n}`), ...nb.map((n) => `the copy: ${n}`)]);
}
