// The check of a drawing in our own whole-drawing clipboard format before it is pasted (review
// F1b-R05, F1c-R05, F1d-R03, F1e-R01). One walk over every value, each compared with a specimen
// of its kind: the fields an atom, bond, caption, arrow or shape can have (the lists below must
// name every field of the model's types, or the type check fails), and for settings kept on a
// frame (an energy diagram's, a plate's, a table's…) an object made the way the program makes a
// new one. A value must have its specimen's type (a number a finite number within a million, a
// list a list of what the specimen's list holds, an object an object whose known fields fit);
// a few lengths must also be more than 0.01 (a dash spacing of 1e-12 would never finish drawing).
// Fields the specimen doesn't know are kept, their numbers finite. References between objects are
// lists of numbers; those that point at nothing in the copy are let go when it is pasted
// (insertDrawing), and a bond to an atom that isn't there is left out here. Whatever the check
// lets through and still fails to paste is undone and the CDXML pasted instead (pasteFallback).

import { hybridsOnPage, withoutHybrid } from '../chem/hybrid';
import type { BorderLine, BorderSide, CellMargins, Atom, Bond, Caption, Arrow, Shape, Contents, TextRun, Pin, Frame, ParaStyle, StepRoles, StereoLabel, HighlightStyle, Attachment, TableCell, TableData, EnhancedStereo, MorphStep, PictureFx, BackgroundRemoval, Media, PictureLook, OrbitalTag, ShapeGlow, ShapeBevel, ShapeReflection, PicFill, ShapeMath, ArrowTextLook } from '../model';
import { fileOrderShown, soundKept } from '../model';
import { cleanStyle, STYLE_LIMITS, type StyleNumKey } from '../drawing-styles';
import { ACS_1996, MAP_LOOKS, mapBoxStyle, type DocStyle } from '../style';
import { cleanIgnored, cleanIgnoredText, cleanTypesOff } from '../warnings/control';
import { emptyTable } from '../table';
import { MAX_PLACE } from './far-places';
import { MAX_OBJECT_ID } from './xml';
import { soundOrbitalTag } from './orbital-tag';
import { ENERGY_DEFAULTS, ENERGY_PRESETS, soundEnergyValue, soundEnergyZeros } from '../design/energy';
import { newPlate } from '../design/plates';
import type { CrystalSpec, XAtom, XView } from '../design/xray';
import { soundPlateDSplit } from '../design/dsplit';
import { cleanSmart } from '../chem/smart-scheme';
import { sanitizeEcount } from '../chem/ecount-settings';
import { newDiagram } from '../design/diagrams';
import { MAX_TILE_ROWS } from '../sheet/tile-sizes';
import type { ChartBox } from '../sheet/chart-box';
import type { ChartTile, Dashboard, GalleryTile, KpiTile, SlicerTile, Source, TableTile, TextTile, TileKind } from '../sheet/dashboard';
import type { Bins, BoxOptions, CategoryPick, Chart, ChartAxis, ErrorBars, Series, SeriesFit, TitleRun } from '../sheet/chart';


type Obj = Record<string, unknown>;
type Check = (v: unknown) => boolean;
/** What a value is compared with: a sample value of the right type, a list of one sample, an object of samples, or a check of its own. null: anything, its numbers finite. */
type Spec = number | string | boolean | null | Check | Spec[] | { [k: string]: Spec };

const obj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_PLACE;
/** A length that must be more than nothing: a dash spacing, a text size, a bond length. */
const length: Check = (v) => num(v) && (v as number) >= 0.01;
const str: Check = (v) => typeof v === 'string';
const oneOf = (...vals: string[]): Check => (v) => typeof v === 'string' && vals.includes(v);
const orNull = (c: Check): Check => (v) => v === null || c(v);
/** Times in milliseconds (a video's trim) may run past a million. */
const LONG = new Set(['trimStart', 'trimEnd', 'length']);
/**
 * Object ids and the lists that name objects by id: read from a ChemDraw file they are the file's
 * own ids, which may be any 32-bit number (CDX format: each object's ID is a UINT32), so a whole
 * number up to 2^32 - 1 (MAX_OBJECT_ID, as reading a CDXML file takes them) rather than a place within a million.
 */
// (a reaction step's atom pairs, 1,2-shifts and slides (MorphStep), and a text's object (TextRun.obj), too)
const ID_KEYS = new Set(['id', 'a1', 'a2', 'reagentFor', 'shape', 'grp', 'grpPath', 'atoms', 'captions', 'arrows', 'shapes', 'ref', 'crossing', 'multi', 'ringOf', 'ring', 'bracketPair', 'pairs', 'shifts', 'slides', 'obj']);
const MAX_ID = MAX_OBJECT_ID;
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Any value whose numbers are finite (JSON's 1e400 reads as Infinity), nested no more than 40 deep. */
function finite(v: unknown, depth: number): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (!v || typeof v !== 'object') return true;
  if (depth > 40) return false;
  if (Array.isArray(v)) { for (const x of v) if (!finite(x, depth + 1)) return false; return true; }
  for (const k in v as Obj) if (k === '__proto__' || !finite((v as Obj)[k], depth + 1)) return false;
  return true;
}

/** Any value of a stored object whose numbers are finite (finite). */
export const finiteNumbers = (v: unknown): boolean => finite(v, 0);

/** Does `v` fit specimen `s` (field `key`)? Undefined fits anything: a field left out. */
function fits(v: unknown, s: Spec, key: string, depth: number): boolean {
  if (v === undefined) return true;
  if (depth > 40) return false;
  if (typeof s === 'function') return s(v) && finite(v, depth);
  if (s === null) return finite(v, depth);
  if (typeof s === 'number') {
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (ID_KEYS.has(key) && Number.isInteger(v) && Math.abs(v) <= MAX_ID) return true;
    return Math.abs(v) <= (LONG.has(key) ? 1e9 : MAX_PLACE);
  }
  if (typeof s !== 'object') return typeof v === typeof s;
  if (Array.isArray(s)) {
    if (!Array.isArray(v)) return false;
    for (const x of v) if (!(s.length ? fits(x, s[0], key, depth + 1) : finite(x, depth + 1))) return false;
    return true;
  }
  if (!obj(v)) return false;
  for (const k in v) {
    if (k === '__proto__') return false;
    if (!(own(s, k) ? fits(v[k], s[k], k, depth + 1) : finite(v[k], depth + 1))) return false;
  }
  return true;
}

/**
 * One specimen from several objects made the way the program makes them (a TLC plate, a gel, an
 * MO diagram…): every field any of them has, a list's items merged into one.
 */
function specimenOf(...samples: unknown[]): Spec {
  const real = samples.filter((x) => x !== undefined && x !== null);
  if (!real.length) return null;
  const first = real[0];
  if (typeof first === 'number' || typeof first === 'string' || typeof first === 'boolean') return first;
  if (Array.isArray(first)) {
    const items = real.flatMap((x) => (Array.isArray(x) ? x : []));
    return items.length ? [specimenOf(...items)] : [];
  }
  if (!obj(first)) return null;
  const out: { [k: string]: Spec } = {};
  for (const x of real) if (obj(x)) for (const k of Object.keys(x)) if (!own(out, k)) out[k] = specimenOf(...real.map((y) => (obj(y) ? y[k] : undefined)));
  return out;
}

const ids: Spec = [0];
const pt: Spec = { x: 0, y: 0 };
const run = { text: str, bold: true, italic: true, underline: true, sub: true, sup: true, formula: true, size: length, font: '', color: '',
  highlight: '', obj: 0, strike: true, rev: '', fmt: '', hide: true, cmt: '', link: '', spacing: 0, field: '', cite: '', lang: '', smallCaps: true,
  allCaps: true, cstyle: '', cc: '', noKern: true, kernAt: 0, noFill: true, transparency: 0, outline: '', outlineW: 0, shadow: true, wfx: '', noProof: true,
  raise: 0, symbolFont: true, ukind: '', wrx: '', ucolor: '', dstrike: true, pfx: '' } satisfies Record<keyof TextRun, Spec>;
const para = { list: oneOf('bullet', 'number'), level: 0, cont: true, soft: true, wpx: '', align: oneOf('left', 'center', 'right', 'justify'),
  spaceBefore: 0, spaceAfter: 0, indent: 0, style: '', ppx: '', pageBreak: true, colBreak: true, firstLine: 0, line: 0, keepNext: true,
  keepLines: true, clear: true, frame: { w: 0, align: oneOf('left', 'center', 'right'), wrap: oneOf('square', 'topBottom'), gap: 0 }, noWidow: true, rtl: true, indentRight: 0, linePt: 0, lineRule: oneOf('exact', 'atLeast'), section: null, noLineNumbers: true,
  noHyphen: true, numLook: { bold: true, italic: true }, marks: [''], tabs: [null], scheme: '', bullet: '', numType: '', startAt: 0, restart: true,
  border: null, shade: '', xe: [null], ta: [null], cc: '', leftOut: () => false } satisfies Record<keyof ParaStyle, Spec>;
// (a direction in space: three finite numbers)
const axis3: Spec = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const pin = { on: oneOf('atom', 'bond', 'gap'), ref: ids, at: pt, hand: 0, was: pt, len: 0, dir: pt, turn: pt, dir3: axis3, right3: axis3 } satisfies Record<keyof Pin, Spec>;
const frame = { atoms: ids, speciesAtoms: [ids], captions: ids, arrows: ids, shapes: ids, padX: 0, padY: 0, fit: true, empty: true } satisfies Record<keyof Frame, Spec>;
const stereoLabel = { text: '', dx: 0, dy: 0, size: length, italic: true, manual: true, offset: true, fromFile: true, auto: true, typedOver: { text: '', fromFile: true } } satisfies Record<keyof StereoLabel, Spec>;
const numberLabel = { dx: 0, dy: 0, size: length, color: '', face: 0 } satisfies Record<keyof NonNullable<Atom['numberLabel']>, Spec>;
const highlight = { shape: '', ends: '', size: 0, fit: true, shadow: true, soft: true, smooth: true, centre: true, softAmount: 0, softSide: '',
  transparency: 0, fill: '', colour2: '', gradAngle: 0, pattern: '', patternColour: '', patternSize: 0, line: '', lineColour: '', lineWidth: 0,
  shadowColour: '', shadowOpacity: 0, shadowAngle: 0, shadowDistance: 0, shadowBlur: 0, glow: true, glowColour: '', glowSize: 0,
  glowTransparency: 0 } satisfies Record<keyof HighlightStyle, Spec>;
const enh = { type: oneOf('abs', 'and', 'or'), group: 0 } satisfies Record<keyof EnhancedStereo, Spec>;
const attachment = { atoms: ids, side: oneOf('below', 'above', 'left', 'right'), gap: 0, shift: 0, align: oneOf('left', 'right'),
  role: oneOf('label', 'caption', 'descriptors'), outer: true, show: [''], adduct: '', sig: '', keepText: true, formulaFallback: true, problem: true } satisfies Record<keyof Attachment, Spec>;
const step = { reactants: [''], products: [''], above: [''], below: [''], plusses: [''], inside: [''], manual: true, reagentArrows: true } satisfies Record<keyof StepRoles, Spec>;
const morph = { pairs: [[0]], exact: true, shifts: [[0]], slides: [[[0]]] } satisfies Record<keyof MorphStep, Spec>;
const textLook = { align: { above: '', below: '', results: '' }, guides: true } satisfies Record<keyof ArrowTextLook, Spec>;
const borderLine = { style: oneOf('none', 'single', 'double', 'dotted', 'dashed'), w: 0, color: '', word: '' } satisfies Record<keyof BorderLine, Spec>;
const cell = { runs: [run], paras: [para], align: '', span: 0, rowSpan: 0, fill: '', noFill: true, valign: '', textDir: '', fig: { w: 0, h: 0 }, borders: { top: borderLine, bottom: borderLine, left: borderLine, right: borderLine } satisfies Record<BorderSide, Spec>, pad: { top: 0, bottom: 0, left: 0, right: 0 } satisfies Record<keyof CellMargins, Spec> } satisfies Record<keyof TableCell, Spec>;
const table = { ...(specimenOf(emptyTable(2, 2, 10)) as { [k: string]: Spec }), rows: [[cell]], title: [run], notes: [run], size: length, lineW: length, styleColor: '', edges: [[{ left: 0, top: 0, bottom: 0, right: 0 }]], edgesKey: '',
  align: [orNull(str)], style: '', look: { header: true, total: true, bandRows: true, firstCol: true, lastCol: true, bandCols: true }, pad: { top: 0, bottom: 0, left: 0, right: 0 }, rowH: [orNull((v) => obj(v) && num(v.h))],
  noRepeat: true, width: (v) => v === 'auto' || (obj(v) && num(v.pct)), indent: 0, autofit: true, float: { hFrom: '', vFrom: '', x: 0, y: 0, xAlign: '', yAlign: '', left: 0, right: 0, top: 0, bottom: 0, noOverlap: true } } satisfies Partial<Record<keyof TableData, Spec>>;
const look = { line: 0, lineColor: '', round: 0, shadow: '' } satisfies Record<keyof PictureLook, Spec>;
// (recolor and bg are objects whose colors are text: a number there would stop the picture being drawn)
const recolor = { kind: oneOf('grey', 'sepia', 'washout', 'bw', 'tint'), level: 0, dark: '', light: '' } satisfies Record<string, Spec>;
const background = { tol: 0, keep: [[0]], drop: [[0]] } satisfies Record<keyof BackgroundRemoval, Spec>;
const fx = { bright: 0, contrast: 0, sharpen: 0, recolor, alpha: 0, clear: '', bg: background, shape: '', shapeAdj: { prst: '', gd: '' } } satisfies Record<keyof PictureFx, Spec>;
const media = { src: '', once: true, audio: true, trimStart: 0, trimEnd: 0, fadeIn: 0, fadeOut: 0, start: '', vol: 0, mute: true, rewind: true,
  hide: true, across: true, narration: true, full: true, length: 0 } satisfies Record<keyof Media, Spec>;
const orb = { kind: '', look: '', style: '', flip: true, colours: [''], part: 0, id: (v: unknown) => typeof v === 'number' && Number.isFinite(v), up: () => true, right: () => true, fixed: true, front: true, veil: true, behind: true, face: true, gap: 0, pi: () => true } satisfies Record<keyof OrbitalTag, Spec>;
// (an orbital number that is no id a file keeps is left off the tag, as reading a file does: soundOrbitalIds)
const glow = { color: '', size: 0, transparency: 0 } satisfies Record<keyof ShapeGlow, Spec>;
const bevel = { kind: '', w: 0, h: 0 } satisfies Record<keyof ShapeBevel, Spec>;
const reflection = { size: 0, opacity: 0, dist: 0, blur: 0 } satisfies Record<keyof ShapeReflection, Spec>;
const picFill = { src: '', px: { w: 0, h: 0 }, transparency: 0 } satisfies Record<keyof PicFill, Spec>;
const math = { tex: '', size: length, color: '', font: '' } satisfies Record<keyof ShapeMath, Spec>;
const common = { piece: 0, ole: { id: 0, prog: '' }, id: 0, grp: 0, grpPath: ids, grpName: '', stack: 0 };

/** The warnings ignored on something, each with its code. */
const ignoredOnes = (v: unknown): boolean => obj(v) && Object.keys(cleanIgnored(v) ?? {}).length === Object.keys(v).length && Object.keys(v).length > 0;

const atom = {
  ...common, x: 0, y: 0, z: (v: unknown) => num(v) && (v as number) >= 0 && (v as number) < 200, label: orNull(str), charge: 0, isotope: 0,
  just: oneOf('auto', 'left', 'right'), fileLabel: true, hByRule: true, ringH: oneOf('circle', 'explicit'), color: '', s: 0, face: 0, font: '', marginWidth: 0, xyz: [0], depth: 0, nudge: { dx: 0, dy: 0 }, group: '',
  cdxInner: { label: '', type: '', nick: '', xml: '', charge: 0, x: 0, y: 0, isotope: 0, radical: oneOf('singlet', 'doublet', 'triplet') }, alt: '', showCarbon: true, asTyped: true, bare: true, hideCharge: true,
  supDigits: true, labelMarks: '', centred: true, stacked: oneOf('up', 'down'), hDot: oneOf('dot', 'dash'), stackedLoose: true, loose: oneOf('table', 'diagram', 'both'), fixedDir: true,
  showStereo: true, stereoLabel, ignoreWarnings: true, ignored: ignoredOnes, highlight: '', hl: highlight, radical: oneOf('singlet', 'doublet', 'triplet'), attach: '',
  attachNum: 0, atomNumber: '', showNumber: true, numberLabel, mapNo: 0, ownNumber: (v) => v === true || str(v), focal: true, enhStereo: enh, multi: ids, kekule: true, variable: true, ringOf: ids,
  // (made sound, or dropped, by sanitizeEcount when pasted: soundContents)
  ecount: null, hybrid: (v) => hybridsOnPage.allowed && (v === true || v === 'charge'), turnMorph: morph,
} satisfies Record<keyof Atom, Spec>;
const bond = {
  id: 0, a1: 0, a2: 0, order: 0, fileOrder: (v: unknown) => typeof v === 'string' && fileOrderShown(v) !== null,
  display: oneOf('solid', 'wedge', 'hashWedge', 'hash', 'bold', 'dash', 'wavy', 'dative', 'hollowWedge', 'wavyWedge', 'hydrogen', 'ionic'),
  dpos: oneOf('auto', 'left', 'right', 'center'), color: '', s: 0, boldWidth: 0, hashSpacing: length, marginWidth: 0, bondLength: length, bondSpacing: 0,
  circle: true, plain: true, z: 0, crossing: ids, line2: oneOf('dash', 'bold', 'hash'), beginAttach: 0, endAttach: 0, beginEnd: '', endEnd: '', ignoreWarnings: true, ignored: ignoredOnes, hybrid: (v) => hybridsOnPage.allowed && (v === 1.5 || v === 2 || v === 3),
  sigma: true, spokes: true, faceGuessed: true, shapeWavy: true, showStereo: true, stereoLabel, highlight: '', hl: highlight,
} satisfies Record<keyof Bond, Spec>;
const caption = {
  ...common, x: 0, y: 0, runs: [run], justify: oneOf('left', 'center', 'right', 'justify'), width: 0, lineHeight: 0, lineSpacing: 0, inkLines: true,
  wrap: 0, paras: [para], ph: oneOf('title', 'subtitle', 'body'), boxH: 0, refsBox: true, attach: attachment, ignoreWarnings: true, ignored: ignoredOnes, results: true,
  chem: true, rot: 0, name: '', hidden: true, cols: 0, colGap: 0, fit: oneOf('shrink', 'fixed'), dir: oneOf('vert', 'vert270'), ownDir: true, pbox: '',
  inBox: { l: 0, t: 0, r: 0, b: 0, dy: 0, anchor: oneOf('ctr', 'b') },
} satisfies Record<keyof Caption, Spec>;
const arrowHead = oneOf('none', 'full', 'halfLeft', 'halfRight');
const arrow = {
  ...common, ppt: true, tail: pt, head: pt, headStyle: arrowHead, tailStyle: arrowHead, headType: oneOf('solid', 'hollow', 'angle'),
  line: oneOf('solid', 'dashed', 'bold', 'wavy'), noGo: true, noGoKind: oneOf('hash'), dipole: true, equilibrium: true, boldWidth: 0,
  hashSpacing: length, shaftSpacing: length, sweep: 0, headLength: 0, headWidth: 0, headCenter: 0, color: '', lineWidth: 0, step, reagentFor: 0,
  from: { shape: 0, port: 0 }, to: { shape: 0, port: 0 }, elbow: true, morph, bez: [pt], ellipse: { center: pt, major: pt, minor: pt, angular: 0 },
  pin: { tail: pin, head: pin }, bent: true, hidden: true, textLook, kind: oneOf('reaction', 'mechanism', 'plain'), name: '',
} satisfies Record<keyof Arrow, Spec>;
const L = 14.4;
/**
 * An energy diagram's settings as the presets have them, with a species' energy also null (a
 * pathway with nothing in that column: EnergyPoint.g), which no preset happens to hold.
 */
function energySpec(): Spec {
  const s = specimenOf({ ...ENERGY_DEFAULTS, ...ENERGY_PRESETS[0].data }, ...ENERGY_PRESETS.map((p) => p.data)) as { [k: string]: Spec };
  const path = (s.paths as Spec[])[0] as { [k: string]: Spec };
  const point = (path.points as Spec[])[0] as { [k: string]: Spec };
  // (a species' energy is a value, not a place: absolute energies in kJ/mol run past a million)
  const value: Check = soundEnergyValue, energies: Spec = { G: value, H: value, E: value };
  return { ...s, barrierX: 0, overallX: 0, yLabel: true, xLabel: true, paths: [{ ...path, zero: energies, points: [{ ...point, g: orNull(value), eh: value, ehs: energies }] }] };
}
// a chart's settings (its axes' ends and steps, bins and fits are values of its data, of any size)
const titleRuns = [{ text: str, bold: true, italic: true, underline: true, sub: true, sup: true } satisfies Record<keyof TitleRun, Spec>];
const amount: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const axis = { title: '', titleRuns, min: amount, max: amount, step: amount, log: true, grid: true, numFmt: '', reverse: true } satisfies Record<keyof ChartAxis, Spec>;
/** A color of the workbook's theme, as the element an .xlsx file gives it in (written back as it is), with what is done to it. */
const themeColour: Check = (v) => typeof v === 'string' && /^<a:schemeClr val="\w{1,20}"(?:\/>|>(?:<a:\w{1,20}(?: val="-?[\d.]{1,12}%?")?\/>){1,20}<\/a:schemeClr>)$/.test(v);
const fit = { kind: str, showEq: true, showR2: true, intercept: amount, celsius: true, forward: amount, backward: amount, color: '', legend: true, energy: '', labelAt: { x: amount, y: amount }, scheme: themeColour, themeColor: '' } satisfies Record<keyof SeriesFit, Spec>;
const errors = { kind: str, value: amount, plus: '', minus: '', dir: '' } satisfies Record<keyof ErrorBars, Spec>;
const series = { name: '', nameText: true, x: '', xLevels: '', y: '', color: '', marker: oneOf('circle', 'square', 'diamond', 'triangle', 'cross', 'none'), markerSize: 0, line: true, smooth: true, dash: oneOf('solid', 'dash', 'dot'), lineWidth: 0, fit, errors, labels: true, labelX: true,
  labelFmt: '', sourceFmt: '', sourceY: '', sourceX: '', pieLabels: '', sticks: true, as: '', secondary: true, size: '', scheme: themeColour, themeColor: '' } satisfies Record<keyof Series, Spec>;
const chart = {
  id: 0, kind: oneOf('scatter', 'line', 'column', 'bar', 'area', 'pie', 'combo', 'histogram', 'box', 'bubble', 'radar', 'sankey', 'treemap', 'decomp'), title: '', titleRuns, titleSize: length, autoTitle: '', alt: '', series: [series],
  x: axis, y: axis, y2: axis, legend: '', stacked: true, percent: true, palette: '', themePalette: [''], font: '', fontSize: length, background: '', backgroundScheme: themeColour, themeGround: { scheme: themeColour, color: '' }, border: true, showHidden: true, oneLevel: true,
  bins: { width: amount, count: amount, overflow: amount, underflow: amount } satisfies Record<keyof Bins, Spec>,
  boxes: { mean: true, meanLine: true, outliers: true, points: true, quartiles: oneOf('exclusive', 'inclusive') } satisfies Record<keyof BoxOptions, Spec>,
  hole: orNull(num), firstSlice: amount, filled: true, path: [''], pivot: amount, at: { row: amount, col: amount, dx: amount, dy: amount }, placement: oneOf('oneCell', 'absolute'), w: length, h: length, file: null,
} satisfies Record<keyof Chart, Spec>;
const pick = [{ level: 0, value: '' }] satisfies Record<keyof CategoryPick[number], Spec>[];
const source = { table: '', range: '' } satisfies Record<keyof Source, Spec>;
// (a tile's place and size are in grid squares: across, no more than a grid has; down, far more than anyone scrolls)
const GRID_COLS = 100, GRID_ROWS = MAX_TILE_ROWS;
const upTo = (most: number): Check => (v) => amount(v) && (v as number) >= 0 && (v as number) <= most;
const tileBase = { id: 0, x: upTo(GRID_COLS), y: upTo(GRID_ROWS), w: upTo(GRID_COLS), h: upTo(GRID_ROWS), title: '', fill: '' };
const tiles = {
  chart: { ...tileBase, kind: str, chart, group: '', pick } satisfies Record<keyof ChartTile, Spec>,
  kpi: { ...tileBase, kind: str, source, column: '', agg: str, formula: '', numFmt: '', target: amount, higherIsBetter: true, suffix: '' } satisfies Record<keyof KpiTile, Spec>,
  table: { ...tileBase, kind: str, source, columns: [''], sortBy: '', descending: true, maxRows: amount } satisfies Record<keyof TableTile, Spec>,
  slicer: { ...tileBase, kind: str, source, column: str, selected: [''] } satisfies Record<keyof SlicerTile, Spec>,
  gallery: { ...tileBase, kind: str, source, structure: str, labels: [''], size: amount, maxCards: amount } satisfies Record<keyof GalleryTile, Spec>,
  text: { ...tileBase, kind: str, text: str, size: length, bold: true, align: oneOf('left', 'center', 'right'), color: '' } satisfies Record<keyof TextTile, Spec>,
} satisfies Record<TileKind, Spec>;
/** What a tile of each kind can't be shown without. */
const TILE_NEEDS: Record<TileKind, string[]> = { chart: ['chart'], kpi: ['agg'], table: ['source'], slicer: ['source', 'column'], gallery: ['source', 'structure'], text: ['text'] };
const chartBox = { chart, cells: [['']], sheet: '', autoChem: true, book: { xlsx: '', key: '', part: '' }, cut: true } satisfies Record<keyof ChartBox, Spec>;
// (a kind of fill or a pattern this program has none of, a PowerPoint preset carried in a Format Favorite, is filled evenly, and is kept)
/** A list of exactly `n` numbers: a place in the crystal or its displacement. */
const numbers = (n: number): Check => (v) => Array.isArray(v) && v.length === n && v.every(num);
const matrix: Check = (v) => Array.isArray(v) && v.length === 3 && v.every(numbers(3));
/** An object whose own values each pass a check (a crystal's settings by atom label). */
const each = (c: Check): Check => (v) => obj(v) && Object.values(v).every(c);
const labelPlace = oneOf('auto', 'open', 'right', 'left', 'above', 'below', 'center');
const crystalAtom = { label: str, el: str, xyz: numbers(3), u: numbers(6), aniso: true, part: '', occ: 0, mol: 0, own: true } satisfies Record<keyof XAtom, Spec>;
const crystalView = {
  rotation: matrix, zoom: length, style: oneOf('ortep', 'ball', 'stick', 'fill', 'wire'), probability: 0, hydrogens: true, colour: true, principal: true, labels: true, labelSize: 0,
  labelOffsets: each(numbers(2)), labelPlace, labelGap: 0, leaders: true, labelStyle: oneOf('plain', 'paren'), labelSides: each(labelPlace), labelAtoms: each((v) => typeof v === 'boolean'),
  hiddenMolecules: [0], hiddenParts: [''], hiddenAtoms: [0], fadedAtoms: [0], fade: 0,
} satisfies Record<keyof XView, Spec>;
const crystalSpec = {
  name: '', atoms: [crystalAtom], bonds: [numbers(2)], view: crystalView, table: [[str]], axes: matrix, partial: true, unitAtoms: 0, noSymmetry: '', unreadOps: 0,
  sharedSites: [{ label: str, shares: [{ element: str, occupancy: 0 }] }],
} satisfies Record<keyof CrystalSpec, Spec>;
/** A crystal structure's data with all that drawing it needs: each atom whole, each bond between two of its atoms, and the view. */
const crystal: Check = (v) => {
  if (!fits(v, crystalSpec, 'crystal', 1) || !obj(v) || !Array.isArray(v.atoms) || !Array.isArray(v.bonds) || !obj(v.view)) return false;
  const atoms = v.atoms as Obj[];
  return atoms.every((a) => needs(a, ['label', 'el', 'xyz', 'u', 'mol'])) && (v.bonds as number[][]).every((b) => b.every((i) => atoms[i] !== undefined))
    && needs(v.view, ['rotation', 'zoom', 'style', 'labelOffsets', 'hiddenMolecules', 'hiddenParts']);
};
const shape = {
  ...common, ppt: true, pen: oneOf('pen', 'highlighter'), kind: oneOf('line', 'rect', 'oval', 'symbol', 'bracket', 'picture', 'table', 'geo', 'ring'), ring: ids, poly: [pt], pin,
  geo: '', adjust: { prst: '', gd: '' }, orbital: '', orb, text: orNull((v) => fits(v, { runs: [run], paras: [para] }, 'text', 1) && obj(v) && Array.isArray(v.runs)),
  textAlign: oneOf('left', 'center', 'right', 'justify'), textValign: oneOf('top', 'middle', 'bottom'),
  textDir: oneOf('vert', 'vert270', 'wordArtVert', 'eaVert', 'mongolianVert', 'wordArtVertRtl'), lineWidth: 0, transparency: 0,
  x1: 0, y1: 0, x2: 0, y2: 0, rot: 0, flipH: true, flipV: true, dashed: true, hashSpacing: length, dotted: true, filled: true, fill: str,
  fill2: '', gradAngle: 0, gradRadial: true, shadeSteps: 0, pattern: str,
  patternColor: '', patternSize: 0, patternTransparency: 0, patternClear: true, lineTransparency: 0, fillColor: '', fade: 0, rounded: true, radius: 0, shadow: true,
  shadowBetween: true, shadowSize: 0, shadowColor: '', shadowOpacity: 0, shadowAngle: 0, shadowBlur: 0, glow, softEdge: 0, bevel, reflection,
  picFill, bold: true, symbol: '', bracket: oneOf('square', 'round', 'curly'), pair: true, bracketPair: 0, repeat: '', ignoreWarnings: true, ignored: ignoredOnes,
  repeatLook: { color: '', face: 0, size: 0 }, picture: true, src: '', px: { w: 0, h: 0 }, video: media, link: '',
  zoom: { back: true, to: '', summary: true }, crop: { l: 0, t: 0, r: 0, b: 0 }, phPic: 0, look, fx, color: '', z: 0, alt: '', name: '',
  hidden: true, locked: true, table, chart: chartBox, math, frame,
  editedOutside: true, madeLabels: null, cdObject: { kind: '', xml: '', box: [0] },
  embed: { prog: '', part: oneOf('ole', 'package'), ext: (v) => typeof v === 'string' && /^[A-Za-z0-9]{0,10}$/.test(v), data: '', name: '', icon: true },
  energy: energySpec(),
  newman: null, torsion: null, smart: null,
  plate: { ...(specimenOf(newPlate('tlc', L), newPlate('gel', L), newPlate('mo', L), newPlate('crystal', L)) as { [k: string]: Spec }), crystal },
  diagram: specimenOf(newDiagram('org', 'a\n\tb')), holder: { runs: [run] },
} satisfies Record<keyof Shape, Spec>;

const KINDS: Record<string, [Spec, string[]]> = {
  atoms: [atom, ['id', 'x', 'y', 'z']],
  bonds: [bond, ['id', 'a1', 'a2', 'order']],
  captions: [caption, ['id', 'x', 'y', 'runs']],
  arrows: [arrow, ['id', 'tail', 'head']],
  shapes: [shape, ['id', 'kind', 'x1', 'y1', 'x2', 'y2']],
};
const needs = (o: Obj, keys: string[]) => keys.every((k) => o[k] !== undefined);

/**
 * Whether a table's rows and columns make a table that can be drawn and saved: at least one row and
 * one column, every row a list of one cell for each column, each cell with its runs, the heading
 * rows from none to all of them, and each cell joined across or down no further than the table goes.
 */
function soundTableShape(t: Obj): boolean {
  const { rows, cols } = t;
  if (!Array.isArray(rows) || !Array.isArray(cols) || !rows.length || !cols.length) return false;
  if (!rows.every((row) => Array.isArray(row) && row.length === cols.length && row.every((c) => obj(c) && runsSound(c.runs)))) return false;
  if (!(typeof t.head === 'number' && Number.isInteger(t.head) && t.head >= 0 && t.head <= rows.length)) return false;
  const within = (v: unknown, room: number) => v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= room);
  return (rows as Obj[][]).every((row, r) => row.every((c, k) => within(c.span, cols.length - k) && within(c.rowSpan, rows.length - r)));
}

/** Every run of a text an object with its text. */
function runsSound(runs: unknown): boolean {
  return Array.isArray(runs) && runs.every((r) => obj(r) && typeof r.text === 'string');
}

/** A pin that holds nothing (null, or {}: an arrow whose ends were both let go is left with one): no pin. */
const noPin = (p: unknown): boolean => p === undefined || p === null || (obj(p) && !Object.keys(p).length);

/** A structure stored in an energy diagram has its lists, and each object in them is sound as a drawing's own is (else the diagram could not be drawn again). */
function soundDrawn(drawn: unknown): boolean {
  if (drawn === undefined || drawn === null) return true;
  return obj(drawn) && Object.entries(KINDS).every(([k, [spec, need]]) => {
    const list = drawn[k];
    // (a hybrid's look, where hybrids aren't on the page, is no reason to refuse it: storedContents)
    return Array.isArray(list) && list.every((o) => obj(o) && needs(o, need) && fits(hybridsOnPage.allowed ? o : withoutHybrid(o), spec, k, 0) && inner(o, k));
  });
}

/** The fields the parts inside an object must have: a run its text, a pin its atoms and place, a frame its lists, a table its rows. */
function inner(o: Obj, kind: string): boolean {
  if (!runsSound(o.runs ?? [])) return false;
  // an arrow's pins are on its ends (each a whole pin, and at least one of them); anything else's is one pin
  const pins = noPin(o.pin) ? [] : kind === 'arrows' ? (obj(o.pin) ? [o.pin.tail, o.pin.head].filter((p) => p !== undefined) : [null]) : [o.pin];
  if (!noPin(o.pin) && !pins.length) return false;
  for (const p of pins) if (!obj(p) || !needs(p, ['on', 'ref', 'at', 'hand', 'was'])) return false;
  // an arrow's ends, and the points of its curve, each a place
  if (kind === 'arrows') {
    const place = (p: unknown) => obj(p) && num(p.x) && num(p.y);
    if (!place(o.tail) || !place(o.head)) return false;
    if (o.bez !== undefined && !(Array.isArray(o.bez) && o.bez.every(place))) return false;
  }
  if (o.frame !== undefined && !(obj(o.frame) && needs(o.frame, ['atoms', 'captions', 'arrows', 'shapes']))) return false;
  if (obj(o.text) && !(Array.isArray(o.text.runs) && runsSound(o.text.runs))) return false;
  if (obj(o.stereoLabel) && !needs(o.stereoLabel, ['text', 'dx', 'dy', 'size'])) return false;
  if (obj(o.numberLabel) && !needs(o.numberLabel, ['dx', 'dy', 'size'])) return false;
  if (obj(o.table) && !needs(o.table, ['cols', 'rows', 'head', 'lines'])) return false;
  if (obj(o.table) && !soundTableShape(o.table)) return false;
  if (obj(o.step) && !needs(o.step, ['reactants', 'products', 'above', 'below'])) return false;
  if (obj(o.attach) && !needs(o.attach, ['atoms'])) return false;
  if (obj(o.enhStereo) && !needs(o.enhStereo, ['type'])) return false;
  if (obj(o.video) && !needs(o.video, ['src'])) return false;
  // (an energy diagram's pathways each their species: one without them can't be drawn)
  if (o.energy !== undefined && !(obj(o.energy) && Array.isArray(o.energy.paths) && o.energy.paths.every((p) => obj(p) && Array.isArray(p.points) && p.points.every((q) => obj(q) && typeof q.label === 'string' && soundDrawn(q.drawn))))) return false;
  return true;
}

/** The lengths of a drawing style that may be nothing: Margin Width (STYLE_LIMITS). */
const ZERO_LENGTHS = new Set((Object.keys(STYLE_LIMITS) as StyleNumKey[]).filter((k) => STYLE_LIMITS[k][0] === 0) as string[]);
/** The settings a style may leave out, each kept as a style read from the settings file has it (cleanStyle) or left out. */
const STYLE_OPTIONS = new Set(['captionSizeRatio', 'labelFace', 'arrowTextSize', 'arrowTextSizeRatio', 'arrowTextFont', 'resultsTextSize', 'resultsTextFont', 'arrowWidth', 'arrowHeadLength', 'arrowHeadWidth', 'scheme', 'idLook', 'tiedLook'] satisfies (keyof DocStyle)[] as string[]);
/** Drawing settings with the type and range a fresh drawing's have (lengths and sizes more than 0.01). */
export function soundStyle(style: Obj, fresh: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(style)) {
    if (k === '__proto__') continue;
    if (!own(fresh, k)) {
      const kept = k === 'warningsOff' ? cleanTypesOff(v) : k === 'textIgnored' ? cleanIgnoredText(v) : k === 'mapLook' ? (MAP_LOOKS.some((l) => l.value === v) ? v : undefined) : k === 'mapBox' ? (obj(v) ? mapBoxStyle(v) : undefined) : STYLE_OPTIONS.has(k) ? (cleanStyle({ ...ACS_1996, [k]: v }) as Obj | null)?.[k] : v;
      if (kept !== undefined && finite(kept, 0) && !(STYLE_OPTIONS.has(k) && /Size$/.test(k) && !length(kept))) out[k] = kept;
      continue;
    }
    const s = fresh[k];
    if (typeof s === 'number') { if (num(v) && (!/Size$|Spacing$|Length$|Width$/.test(k) || s <= 0 || (v as number) >= 0.01 || (v === 0 && ZERO_LENGTHS.has(k)))) out[k] = v; continue; }
    if (fits(v, specimenOf(s), k, 0)) out[k] = v;
  }
  return out;
}

/** A plate whose crystal's fading and label size are kept to what its window takes (a fade of 100 would write colors that are none). */
export function soundCrystalLook<T extends object>(plate: T): T {
  const c = (plate as Obj).crystal;
  if (!obj(c) || !obj(c.view)) return plate;
  const v = c.view, within = (k: string, lo: number, hi: number) => (typeof v[k] === 'number' ? { [k]: Math.min(hi, Math.max(lo, v[k])) } : {});
  return { ...plate, crystal: { ...c, view: { ...v, ...within('fade', 0, 1), ...within('labelSize', 4, 30) } } };
}

/** A shape whose fields fit, with the settings that are put right rather than refused. */
function madeSound(shape: Obj): Obj {
  let s = shape;
  // an orbital's tag as reading a file has it: a number that is no whole number within the size ids have is left off (the parts are told
  // apart by their order), as is anything else in it that isn't sound
  if (obj(s.orb)) {
    const { orb, ...rest } = s, sound = soundOrbitalTag(orb);
    s = sound ? { ...rest, orb: sound } : rest;
  }
  // a d-orbital splitting diagram's choices (a label that isn't text would stop it drawing)
  if (obj(s.plate)) s = { ...s, plate: soundPlateDSplit(s.plate) };
  if (obj(s.plate)) s = { ...s, plate: soundCrystalLook(s.plate) };
  // an energy diagram's barrier and overall spans kept near the diagram (a span a million widths away would draw a curve of millions of points)
  if (obj(s.energy) && (s.energy.barrierX !== undefined || s.energy.overallX !== undefined)) {
    const e = s.energy, clampSpan = (v: unknown) => (typeof v === 'number' ? Math.max(-1, Math.min(2, v)) : v);
    s = { ...s, energy: { ...e, ...(e.barrierX !== undefined ? { barrierX: clampSpan(e.barrierX) } : {}), ...(e.overallX !== undefined ? { overallX: clampSpan(e.overallX) } : {}) } };
  }
  // a Smart Scheme's settings (a text size or line width of 0 would draw nothing)
  if (s.smart !== undefined) {
    const { smart, ...rest } = s, sound = cleanSmart(smart);
    s = sound ? { ...rest, smart: sound } : rest;
  }
  return s;
}

/**
 * The contents of a whole-drawing copy when every object in it is sound (see above), with bonds
 * to atoms that aren't there left out; null when anything isn't, so the CDXML beside it is pasted.
 */
export function soundContents(c: unknown): Contents | null {
  if (!obj(c)) return null;
  const got: Record<string, Obj[]> = {};
  for (const [k, [spec, need]] of Object.entries(KINDS)) {
    const v = c[k];
    if (v === undefined) { got[k] = []; continue; }
    if (!Array.isArray(v)) return null;
    // (what an energy diagram's pathways are measured from is made sound or left out, not a reason to refuse the copy)
    const list = k === 'shapes' ? v.map((o: unknown) => (obj(o) && obj(o.energy) ? { ...o, energy: soundEnergyZeros(o.energy) } : o)) : v;
    const seen = new Set<unknown>();
    for (const o of list) {
      // (each object once: two with one id would be one object pasted twice)
      if (!obj(o) || !needs(o, need) || seen.has(o.id) || !fits(o, spec, k, 0) || !inner(o, k)) return null;
      seen.add(o.id);
    }
    // (a pin that holds nothing is left off, as the app reads it: no pin)
    got[k] = (list as Obj[]).map((o) => {
      if (o.pin === undefined || !noPin(o.pin)) return o;
      const { pin: _, ...rest } = o;
      return rest;
    });
  }
  if (!got.atoms.length && !got.captions.length && !got.arrows.length && !got.shapes.length) return null;
  // a metal's electron count set by hand: only what is sound kept (whole numbers in range, type codes that read)
  got.atoms = got.atoms.map((a) => {
    if (a.ecount === undefined) return a;
    const { ecount, ...rest } = a;
    const sound = sanitizeEcount(ecount);
    return sound ? { ...rest, ecount: sound } : rest;
  });
  got.shapes = got.shapes.map(madeSound);
  const have = new Set(got.atoms.map((a) => a.id));
  // (a bond to an atom that isn't there is left out)
  got.bonds = got.bonds.filter((b) => have.has(b.a1) && have.has(b.a2) && b.a1 !== b.a2);
  const contents = got as unknown as Contents;
  const kept = soundKept(c.kept);
  if (kept.length) contents.kept = kept;
  return contents;
}

/**
 * A drawing stored in a file saved here (the .docx and .xlsx files' own part, a canvas kept in a .pptx file), checked as a
 * pasted one is (soundContents): null when anything in it isn't sound, so what the file itself shows is read instead. Unlike a
 * copy it may be empty, and a hybrid's look, where hybrids aren't on the page, is left off rather than a reason to refuse it.
 */
export function storedContents(c: unknown): Contents | null {
  if (!obj(c)) return null;
  if (Object.keys(KINDS).every((k) => Array.isArray(c[k]) && !(c[k] as unknown[]).length)) {
    const kept = soundKept(c.kept);
    return { atoms: [], bonds: [], captions: [], arrows: [], shapes: [], ...(kept.length ? { kept } : {}) };
  }
  const plain = (list: unknown) => (!hybridsOnPage.allowed && Array.isArray(list) ? list.map((o: unknown) => (obj(o) ? withoutHybrid(o) : o)) : list);
  return soundContents({ ...c, atoms: plain(c.atoms), bonds: plain(c.bonds) });
}

/**
 * One object stored in a file saved here (a slide's text, arrow or shape in its PowerPoint tag) without the fields that aren't
 * sound, each checked as a pasted drawing's are. What PowerPoint has of the object (its place, its fill) is read from the file.
 */
export function storedFields<T extends object>(kind: 'captions' | 'arrows' | 'shapes', o: T): Partial<T> {
  const [spec] = KINDS[kind], out: Obj = {};
  // (an arrow's ends are looked for with any of its fields)
  const ends = kind === 'arrows' ? { tail: { x: 0, y: 0 }, head: { x: 0, y: 0 } } : {};
  for (const [k, v] of Object.entries(o)) {
    const one = k === 'energy' && obj(v) ? { energy: soundEnergyZeros(v) } : { [k]: v };
    if (k !== '__proto__' && v !== undefined && fits(one, spec, k, 0) && inner({ ...ends, ...one }, kind)) Object.assign(out, one);
  }
  return (kind === 'shapes' ? madeSound(out) : out) as Partial<T>;
}

/** Whether a table stored in a file saved here is sound: its rows and columns make a table, and every value is of the kind a new table's is. */
export function soundTable(t: unknown): boolean {
  return obj(t) && inner({ table: t }, 'shapes') && fits(t, table, 'table', 0);
}

/** A chart with what it can't be drawn without: its kind, its axes, and its series, each with the cells it charts. */
/** Whether the looks of a title, where it has them, each have their words. */
const wordedTitle = (t: unknown): boolean => !obj(t) || t.titleRuns === undefined || (Array.isArray(t.titleRuns) && t.titleRuns.every((r) => obj(r) && typeof r.text === 'string'));
const wholeChart = (c: unknown): boolean => obj(c) && [c, c.x, c.y, c.y2].every(wordedTitle) && typeof c.kind === 'string' && obj(c.x) && obj(c.y) && Array.isArray(c.series) && c.series.every((s) => obj(s) && typeof s.y === 'string');

/** Whether a dashboard stored in a workbook saved here is sound: its grid, and each tile with what its kind can't be shown without, every value of the kind a new one's is. */
export function soundDashboard(v: unknown): v is Dashboard {
  if (!obj(v) || !['cols', 'rowH', 'gap'].every((k) => amount(v[k])) || (v.cols as number) < 1 || (v.cols as number) > GRID_COLS || (v.rowH as number) <= 0 || (v.background !== undefined && !str(v.background)) || !Array.isArray(v.tiles)) return false;
  return v.tiles.every((t) => {
    if (!obj(t) || typeof t.kind !== 'string' || !own(tiles, t.kind)) return false;
    const kind = t.kind as TileKind;
    return ['id', 'x', 'y', 'w', 'h', ...TILE_NEEDS[kind]].every((k) => t[k] !== undefined) && (kind !== 'chart' || wholeChart(t.chart)) && (t.w as number) > 0 && (t.h as number) > 0 && fits(t, tiles[kind], 'tile', 0);
  });
}

/** Whether a sheet's chart stored in a file saved here is sound: every value of the kind a new chart's is, and what it can't be drawn without there. */
export function soundSheetChart(v: unknown): boolean {
  return wholeChart(v) && fits(v, chart, 'chart', 0);
}

/** The parts of a shape's effect fields that must be there to draw it (a glow without its colour would stop the drawing painting); the others may be left out, as the drawing code takes a missing size or opacity as none. */
const SHAPE_FX_NEEDS: Record<string, string[]> = { glow: ['color'], bevel: [], reflection: [], picFill: ['src'], math: ['tex'] };
/** A shape's colours, and the fields holding a colour of their own (`color` inside them): each drawn from #rrggbb, as a fill tag's are (fillExtras). */
const SHAPE_COLOURS = new Set(['color', 'fill2', 'fillColor', 'patternColor', 'shadowColor']);
const HOLDS_COLOUR = new Set(['glow', 'math', 'repeatLook']);
const hexColour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/**
 * Whether one field of a shape read from a file's tag is sound: of the type and range a new shape's is (the specimen
 * the clipboard check uses), each colour #rrggbb ("red" would be drawn black: the drawing code reads the digits), and
 * an effect's needed parts there (a hand-edited file could leave a glow without its colour). A field the specimen
 * doesn't know is kept, as on a paste. `pattern` is kept whatever its word: one this program has no fill for (a
 * PowerPoint preset carried in a Format Favorite) draws as no pattern, and is saved back as it was read.
 */
export function soundShapeField(key: string, v: unknown): boolean {
  if (!own(shape, key)) return true;
  if (key === 'pattern') return typeof v === 'string';
  if (SHAPE_COLOURS.has(key) && !hexColour(v)) return false;
  if (!fits(v, (shape as Record<string, Spec>)[key], key, 0)) return false;
  if (HOLDS_COLOUR.has(key) && obj(v) && v.color !== undefined && !hexColour(v.color)) return false;
  // (a pin, a frame, a table and an energy diagram each with what they can't be drawn without)
  if (v !== undefined && !inner({ [key]: v }, 'shapes')) return false;
  const need = SHAPE_FX_NEEDS[key];
  return !need || (obj(v) && needs(v, need));
}

/**
 * Whether a chart's box (a document picture's chart, ChartBox) is sound: its chart and its data
 * sheet's cells there, and every value of the kind a new chart's is, as a canvas chart is checked.
 */
export function soundChart(v: unknown): boolean {
  return obj(v) && wholeChart(v.chart) && Array.isArray(v.cells) && v.cells.every((r) => Array.isArray(r) && r.every(str)) && fits(v, chartBox, 'chart', 0);
}
