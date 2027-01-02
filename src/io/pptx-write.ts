// Saving slides as a PowerPoint file (.pptx), from the published Office Open XML standard
// (ECMA-376, PresentationML).
//
// What PowerPoint can edit stays editable there: titles, text boxes and lists become
// PowerPoint text, pictures become PowerPoint pictures (with their cropping), and boxes,
// ovals and lines away from structures become PowerPoint shapes. Structures and schemes
// become sharp pictures (SVG, with a PNG for older programs), each carrying its drawing as
// CDXML in a hidden tag, so opening the file here again gives back editable structures. Text
// boxes carry their exact settings the same way, used when PowerPoint has not changed the text.
// The slide master's fonts, colours, background, logo, slide numbers and footer become the
// file's slide master and theme, so PowerPoint's own placeholders follow them too.

import { parseNoDoctype } from './xml';
import { chartPictureNow } from '../render/chart-box-paint';
import type { PinnedComment } from '../document/comments';
import { COMMENT_CT, COMMENT_REL, writeSlideComments } from './pptx-comments';
import { Doc, Caption, Shape, flipsFreely, sameData, type BoxText, TextRun, type Contents, type OleMark, ParaStyle, Arrow, applyBase, PICTURE_SHADOWS, type Pattern, type PictureFx, type PictureLook, type Media, type TableData, type Glue } from '../model';
import { bakedPart, isAdjustGd, tidyFx } from '../render/picture-fx';
import { blipEffectsXml, pictureGeomXml } from './picture-xml';
import { turnAbout, turnedCorners, type Rect, type Vec } from '../geom';
import { layoutText, ASCENT, FONT_STACK, PPT_ASCENT, PPT_SINGLE, type Measure } from '../text/layout';
import { fitParas, lineGroups, listInfo, autoNumLabel, paragraphMarks, splitParagraphs } from '../text/paragraphs';
import { formulaParts, formulaPartsOf, plainText } from '../richtext';
import { officeTarget, slideOfLink } from '../links';
import { arrowPoints, arrowBox, shapeBox, paintedBox, boxOf, shapeOrder, elbowRoute, isElbow, padRect, unionRect, turnsIn, type TurnOf } from '../objects';
import { geoDef, textArea, type GeoStep } from '../design/geo';
import { inkLine, isPenInk, plainInk } from '../design/ink';
import { inkGeomXml, inkLnXml } from './ink-xml';
import { addInkPart, inkAlt, inkXfrmXml, keptInksInOrder, type KeptInk } from './inkml';
import { layoutTable, cellAlign, spanOf, rowSpanOf, coveringCell, tableText, NOTE_SCALE } from '../table';
import { PPT_STYLE_IDS, lookOf, slideCellLook, styledRuns, type CellLine, type Side } from '../deck/table-styles';
import { savedBorders } from './cdxml-table';
import { grayBoxes, grayBoxNote, writeCdxml } from './cdxml-write';
import { embedDrawingOf } from './picture-embed';
import { REF_FIELDS, remapField, type RefKind } from './remap-refs';
import { cdxmlToCdx } from './cdx';
import { chemdrawProg, chemdrawInObject, chemdrawObject, chemdrawObjectName, OLE_REL, OLE_TYPE, WrittenObjects } from './ole-object';
import { drawingBeside } from './extract-drawing';
import { contentsAlt, titleOverlaps, roughCaptionBox } from '../accessibility';
import type { Selection } from '../editor/editor';
import { isFigureFrame } from '../editor/frames';
import { Package, NS, REL, emu, fromEmu, xml, xmlAttr, hex6, szOf, MediaFiles, structureAltText, isMadeAlt, bytesHash, sameBytes, runTextXml, MAX_COORD, marginEmu, indentEmu, alphaPct } from './ooxml';
import { SLIDE_SIZE_TYPES, TEXT_VERTS, hasItems, boxFrame, type Frame } from '../deck/deck';
import { templateName } from '../deck/templates';
import { masterBoxes } from '../deck/master-view';
import { notesParagraphs, notesLookKey, type NotesLook } from '../deck/notes-look';
import { appPropsXml, corePropsXml, relativeTarget, writeKeptParts, type KeptParts } from './kept-parts';
import { showsStereo } from '../chem/off-screen-stereo';
import { oleIds, olePrint, picturePrint, svgWithDrawing, type KeptOle, type KeptPicture } from './ole-kept';
import { facesToEmbed, toEot, type FontSource } from './font-embed';
import { dataUrl, fromDataUrl } from '../render/images';
import { srcTurn, uprightPicture } from '../render/upright';
import { asPictureFile, brokenBitmap, canonicalPicture, picturePart, PICTURE_EXT } from './picture-parts';
import { fillShade, patternClear, patternInk, radialSpan, shadeStops, shadowLook, lineClear } from '../render/fills';
import { FADE, SHADE, tint } from '../colours';
import { transitionXml, readTransition, timingXml, highlightParts, partHolds, expandParas, targetKey, mainAnims, triggerSeqs, type Transition, type Anim, type AnimTarget, type LinesOf, type MediaTiming } from '../deck/animation';
import { MEDIA_EXT } from '../deck/media';
import { effectsXml } from './pptx-effects';
import { applyColorMods, themeSlotHex } from './dml-color';
import { viewPropsXml, slideGuidesExt } from '../deck/guides';
import { handoutMasterXml, notesMasterXml } from '../deck/notes-pages';
import { showPrXml, custShowsXml } from '../deck/show-setup';
import { printPrXml } from '../deck/print-settings';
import {
  Master, SlideSize, LayoutId, firstSlideNumber, dirOf, type KeptRel, type KeptXmlPart, type NotesKept, layoutFrames, deckLayouts, layoutDef, titleLook, isBuiltinLayout, type LayoutDef, type SectionCount, decorFrames, showsNumber, showsFooter, footerText, showsDate, dateText, slideDate, safeDateFormat, type SlideHF, type DeckSettings, textStyles, isEmptyText, masterFmt, type PlaceholderFmt, slideColours, slideBackground, decorShapes, type DecorShape, placeRefs, type PlacedRefs,
} from '../deck/deck';
import { lineGap, slideRefBlock, slideRefsTag, type RefListSpec, type RefLook, type SlideZotero } from '../deck/slide-refs';
import { sameBackground, type Background } from '../deck/background';
import type { ArtIds, MasterPrint } from './pptx-read';
import { bgXml, shapeIdsInXml, slideSettingsPrint, type BlipIds } from './pptx-background';
import { addChart, keptCopy, C_NS } from './office-chart';
import { CX_NS, CX1_NS } from './xlsx-chart';
import { isChartEx } from '../sheet/chart';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
import type { ChartBox } from '../sheet/chart-box';
import { toOmml, mathText } from '../document/math';
import { shapeMathPicture, shapeMathScale } from '../deck/equation';
import { wholeSize } from '../render/crop';
import { canvasTag, type CanvasData } from '../deck/canvas';
import { picturePrintsXml, splitCanvas, slidePrintXml, type CanvasPart } from '../deck/canvas-export';
import { fragment, textPrint, spPrPrint, slideTablePrint } from './native-print';
import { minOf, maxOf, pushAll } from './min-max';

/** The most characters of our own copies of charts shown in several places, all their tags together. */
const CHART_COPIES = 100_000_000;

/** Tag names (PowerPoint keeps tags when it saves). */
export const TAG = {
  cdxml: 'CHEMILLUSTRATOR_CDXML',
  box: 'CHEMILLUSTRATOR_BOX',
  /**
   * On a ChemDraw object saved here: a fingerprint of the ChemDraw data written in it, so the
   * drawing kept in CHEMILLUSTRATOR_CDXML is used only while the object is as it was saved (not
   * after it was changed in ChemDraw).
   */
  oleCdx: 'CHEMILLUSTRATOR_OLE_CDX',
  /**
   * On a ChemDraw object saved here only because structures are saved as ChemDraw objects (not one
   * from ChemDraw): read back as a plain structure, which the setting saves either way next time.
   */
  oleOwn: 'CHEMILLUSTRATOR_OLE_OWN',
  /**
   * On a ChemDraw object from PowerPoint kept as the file had it: the ids its things had here
   * (ole-kept.ts oleIds), with CHEMILLUSTRATOR_OLE_CDX, so they read back with the same ids
   * while the object is as it was saved.
   */
  oleIds: 'CHEMILLUSTRATOR_OLE_IDS',
  text: 'CHEMILLUSTRATOR_TEXT',
  master: 'CHEMILLUSTRATOR_MASTER',
  layout: 'CHEMILLUSTRATOR_LAYOUT',
  table: 'CHEMILLUSTRATOR_TABLE',
  tablePart: 'CHEMILLUSTRATOR_TABLE_PART',
  /** The groups a structure's or scheme's picture's things are in on the slide (drawingGroups): its CDXML numbers its own from 1. */
  drawingGroups: 'CHEMILLUSTRATOR_DRAWING_GROUPS',
  /** The group a table is in (or anything else, where something else is stacked among its group's things), as a shape's tag has a shape's. */
  tableGroup: 'CHEMILLUSTRATOR_TABLE_GROUP',
  /** The numbers of the slide's groups that are one group in PowerPoint too, so what is in none of them there when it is opened again was ungrouped in PowerPoint. */
  wholeGroups: 'CHEMILLUSTRATOR_WHOLE_GROUPS',
  /** The slide's groups with something else stacked among their things of which PowerPoint has a part as a group, each with how many pieces it has in all. */
  partGroups: 'CHEMILLUSTRATOR_PART_GROUPS',
  /** The file is a design (Design mode), not slides: it opens in Design mode again. */
  design: 'CHEMILLUSTRATOR_DESIGN',
  /** A design shape (Design mode): which shape and how it looks, used when it comes back. */
  geo: 'CHEMILLUSTRATOR_GEO',
  /** A box, oval or line drawn here (not a design shape): the shape as it was, see plainShape. */
  shape: 'CHEMILLUSTRATOR_SHAPE',
  /** A connector (an arrow stuck to design shapes, or bent square): the arrow as it was. */
  connector: 'CHEMILLUSTRATOR_CONNECTOR',
  /**
   * A highlight animated on its own, as a picture under its structure: where one of its atoms (or
   * bond middles) was, and the structure picture's box tag, so it finds its highlight again.
   */
  highlight: 'CHEMILLUSTRATOR_HIGHLIGHT',
  /** A Slide Zoom or a Summary Zoom's part: whether the show comes back, and where the part ends. */
  zoom: 'CHEMILLUSTRATOR_ZOOM',
  /** The id a picture, table, chart, equation, video or zoom had here, when something else on the slide names it (a connector stuck to it). */
  thing: 'CHEMILLUSTRATOR_THING_ID',
  /** Beside `thing`: its element's own number on the slide, so a copy PowerPoint makes of it, which keeps the tags, can be told from it. */
  thingEl: 'CHEMILLUSTRATOR_THING_ELEMENT',
  /** A picture that is a lab figure (a crystal structure): its data, so it opens in its window again. */
  plate: 'CHEMILLUSTRATOR_PLATE',
  /** A video's or sound's settings PowerPoint has no place for (its length, Rewind after Playing, a narration), and a video's sound settings. */
  media: 'CHEMILLUSTRATOR_MEDIA',
  /** The slide's id here, so links kept in our own tags find their slide again. */
  slideId: 'CHEMILLUSTRATOR_SLIDE_ID',
  /** A SmartArt-style diagram (a group of shapes): its text and look, kept on the group. */
  diagram: 'CHEMILLUSTRATOR_DIAGRAM',
  /** A chart: the chart and its data as made here. */
  chart: 'CHEMILLUSTRATOR_CHART',
  /** A picture's Picture Format settings PowerPoint has no place for (how near a colour Remove Background takes). */
  picture: 'CHEMILLUSTRATOR_PICTURE',
  /**
   * The original of a picture saved with sharpening or Remove Background worked in, as a data
   * URL. A tag, as PowerPoint keeps tags but drops a picture the slide's XML doesn't show.
   */
  pictureOrig: 'CHEMILLUSTRATOR_PICTURE_ORIG',
  /** An equation: its LaTeX, size, colour and font as made here, used when PowerPoint has not changed it. */
  math: 'CHEMILLUSTRATOR_MATH',
  /** A canvas slide's keyframes (its drawing is saved at its own places, the first keyframe's over the slide). */
  canvas: 'CHEMILLUSTRATOR_CANVAS',
  /** Turn in 3-D: each one's key view, in the order of the slide's animations (PowerPoint is given a Spin of next to nothing in its place). */
  turn3d: 'CHEMILLUSTRATOR_TURN3D',
  /** Reaction steps whose roles name things in another picture (a scheme built step by step): see step-tag.ts. */
  steps: 'CHEMILLUSTRATOR_STEPS',
  /**
   * What the slide's things name by id (a caption tied to a structure, a ring fill's atoms, a
   * pin, a connector's ends, a frame's members…; remap-refs.ts REF_FIELDS), by the ids they had
   * when saved, so they are joined up again across the slide's pictures, shapes and text.
   */
  links: 'CHEMILLUSTRATOR_LINKS',
  /** The structures, texts and arrows of the slide's hidden figures that are hidden by themselves too: in PowerPoint everything of a hidden figure is (ownHiddenTag). */
  ownHidden: 'CHEMILLUSTRATOR_OWN_HIDDEN',
  /**
   * A slide made from a canvas slide's keyframe: which canvas, which of its slides, and a print of
   * what it held (to tell whether PowerPoint changed it). The first also has canvasKeep, the canvas itself.
   */
  canvasPart: 'CHEMILLUSTRATOR_CANVAS_PART',
  canvasKeep: 'CHEMILLUSTRATOR_CANVAS_KEEP',
  /** The presentation's references, their style and the slide lines' look (on the presentation). */
  refs: 'CHEMILLUSTRATOR_REFERENCES',
  /** A slide's references: which it shows, its own look, whether it is the References slide. */
  slideRefs: 'CHEMILLUSTRATOR_SLIDE_REFS',
  /** The text box of a slide's reference lines, made from the references (read back from them, not from the box). */
  refLines: 'CHEMILLUSTRATOR_REF_LINES',
  /** On a slide: its layout items are its own (Unlock Layout Items), on the slide; its layout is a copy without them. */
  ownItems: 'CHEMILLUSTRATOR_OWN_ITEMS',
  /**
   * On a structure's picture: prints of the picture written (its SVG and its PNG, which PowerPoint
   * keeps as they are), so the drawing in CHEMILLUSTRATOR_CDXML is used only while PowerPoint still
   * shows that picture (not after Change Picture there).
   */
  picPrint: 'CHEMILLUSTRATOR_PIC_PRINT',
  /** On a slide: its own Footer switch (Header & Footer > Apply) while the master has no footer text, so no footer placeholder can say it. */
  slideFooter: 'CHEMILLUSTRATOR_SLIDE_FOOTER',
  /** A slide's own footer text when it isn't showing (its footer turned off on that slide), to come back when turned on. */
  slideFooterText: 'CHEMILLUSTRATOR_SLIDE_FOOTER_TEXT',
  /** A slide's own date (its form and fixed text, Header & Footer > Apply) when it isn't showing, to come back when turned on: JSON. */
  slideDate: 'CHEMILLUSTRATOR_SLIDE_DATE',
};

/** The names PowerPoint (and this program) give shapes on their own: "Picture 3", "TextBox 12" (not read as names given by hand). */
export const PPT_NAME = /^(Picture|Rectangle|Oval|Line|TextBox|Text Box|Title|Text Placeholder|Content Placeholder|Subtitle|Table|Chart|Equation|Animation|Straight Connector|Straight Arrow Connector|Elbow Connector|Curved Arrow|Connector|Freeform|Group|Diagram|Structure|Highlight|Graphic|Object|Shape|Google Shape|Footer|Slide Number|Date|Rounded Rectangle|Ellipse|Isosceles Triangle|Right Arrow|Arrow)( Placeholder)? \d+$/i;


/**
 * PowerPoint (365 for Windows) cuts a tag's value at this many characters when it saves, without
 * a word: an 8 MB value comes back as its first 5 MB.
 */
export const TAG_CUT = 5_242_879;
/** The most characters written in one tag: a longer value is written in pieces (see tagPieces). */
export const TAG_PIECE = 4_000_000;

/**
 * A tag as written: a value up to TAG_PIECE characters under its own name; a longer one in pieces
 * of up to that many, the first under the tag's name, the next ones under the name with __2, __3…
 * after it, and the number of pieces under the name with __PARTS, all in the same tag list (so
 * PowerPoint keeps them together on the same shape or slide).
 */
export function tagPieces(name: string, value: string): [string, string][] {
  if (value.length <= TAG_PIECE) return [[name, value]];
  const out: [string, string][] = [];
  for (let at = 0; at < value.length;) {
    let end = Math.min(value.length, at + TAG_PIECE);
    // (never between the two halves of a character written as a surrogate pair)
    if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
    out.push([out.length ? `${name}__${out.length + 1}` : name, value.slice(at, end)]);
    at = end;
  }
  out.push([`${name}__PARTS`, String(out.length)]);
  return out;
}

/**
 * A tag list's tags with values written in pieces joined again (see tagPieces). `missing` hears of
 * each tag with a piece missing (left with the pieces that are there).
 */
export function joinTagPieces(raw: Record<string, string>, missing: (name: string) => void = () => {}): Record<string, string> {
  const out = { ...raw };
  // each tag's numbered pieces (NAME__2, NAME__3…), found in one pass over the tags
  const pieces = new Map<string, string[]>();
  for (const k of Object.keys(raw)) {
    const m = /^(.+)__(\d+)$/.exec(k);
    if (!m) continue;
    const list = pieces.get(m[1]);
    if (list) list.push(k); else pieces.set(m[1], [k]);
  }
  for (const key of Object.keys(raw)) {
    const name = key.endsWith('__PARTS') ? key.slice(0, -7) : null;
    if (!name || raw[name] === undefined) continue;
    const n = Number(raw[key]);
    delete out[key];
    if (!Number.isInteger(n) || n < 2) continue;
    let value = raw[name];
    // (the count is the file's word, so never the loop's only bound: a count of a billion would
    // hang the open. Stop at the first piece missing; the pieces after it cannot join on anyway.)
    for (let i = 2; i <= n; i++) {
      const piece = raw[`${name}__${i}`];
      if (piece === undefined) { missing(name); break; }
      value += piece;
      delete out[`${name}__${i}`];
    }
    // (and no piece after a gap left behind as a tag of its own)
    for (const k of pieces.get(name) ?? []) delete out[k];
    out[name] = value;
  }
  return out;
}

/**
 * Whether a tag's value looks cut short by PowerPoint: exactly TAG_CUT characters long and, for
 * JSON or XML (CDXML), not a whole one.
 */
export function tagLooksCut(value: string): boolean {
  if (value.length !== TAG_CUT) return false;
  const v = value.trimStart();
  if (v.startsWith('{') || v.startsWith('[')) {
    try { JSON.parse(v); return false; } catch { return true; }
  }
  if (v.startsWith('<')) return !/>\s*$/.test(v);
  return true;
}

/** The group a structure or scheme picture's things are all in, if they are all in one. */
/**
 * A box PowerPoint can be given a length for: each side and each length is a number, and still a number once it
 * is in EMU (a width of 1e305 pt is a number, but 12,700 times it is not), no longer than the largest one it reads (MAX_COORD).
 */
/**
 * A box whose sides are all numbers: one of something that paints nothing, such as a hidden thing or one
 * with no size, has none (its sides are ±Infinity), and nothing asks PowerPoint for a length for it.
 */
const knownBox = (box: { x1: number; y1: number; x2: number; y2: number }): boolean =>
  [box.x1, box.y1, box.x2, box.y2].every(Number.isFinite);

const fitsEmu = (box: { x1: number; y1: number; x2: number; y2: number }): boolean =>
  [box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1].every((v) => Number.isFinite(v) && Math.abs(emu(v)) <= MAX_COORD);

function selGroup(doc: Doc, sel: Selection): number | undefined {
  const gs = new Set<number | undefined>();
  for (const id of sel.atoms) gs.add(doc.atoms.get(id)?.grp);
  for (const id of sel.captions) gs.add(doc.captions.get(id)?.grp);
  for (const id of sel.arrows) gs.add(doc.arrows.get(id)?.grp);
  for (const id of sel.shapes) gs.add(doc.shapes.get(id)?.grp);
  return gs.size === 1 ? [...gs][0] : undefined;
}

/** The group a diagram is in: its frame's (Group gives it to the frame alone), where none of its shapes and connectors is in another; undefined for none. */
function diagramGroup(g: SlideParts['diagrams'][number]): number | undefined {
  const grp = g.frame.grp;
  return [...g.shapes, ...g.connectors].every((x) => x.grp === grp || x.grp === undefined) ? grp : undefined;
}

/** The alt text of the one shape of a drawing without structures, also beside texts and arrows: it is read back onto that shape (altNew, pptx-read.ts). */
const loneShapeAlt = (part: Doc): string | undefined => (!part.atoms.size && part.shapes.size === 1 ? [...part.shapes.values()][0].alt?.trim() || undefined : undefined);

/** One group the things of a structure's or scheme's picture are in (drawingGroups). */
interface DrawingGroup { k: string; id: number; p: number[]; name?: string; apart?: 1; on?: number; e?: number; all?: 1; lone?: 1; more?: 1 }
/** What a thing says of the group it is in. */
type InGroup = { id: number; grp?: number; grpPath?: number[]; grpName?: string };

/**
 * The groups the things of a structure's or scheme's picture are in on the slide: for each, one of its things
 * (`k` its kind, `id` its id here), the group's number, or the numbers of the groups round it, outermost
 * first (`p`), its name, and whether PowerPoint has the group in more than one piece (`split`), with the slide it is on (`on`). With `members`, for a ChemDraw
 * object written as the file had it, whose own data knows nothing of a group on the slide, also whether the whole object is
 * in the group: `all` where all of it is, with `lone` where it is all there is of the group. (The groups that are all in one element, `lone`, are noted as those in more
 * than one piece are, so a copy PowerPoint makes of it is not put in the same group.) `more`: the group has things in other elements too (`parted`), so a
 * molecule left alone when those are deleted is a group no longer. (One with only a part of it in a group is drawn afresh, its groups with it.)
 */
function drawingGroups(doc: Doc, sel: Selection, split: ReadonlySet<number>, on: number, members: boolean, lone: ReadonlySet<number>, parted?: ReadonlySet<number>): DrawingGroup[] {
  const out = new Map<string, DrawingGroup>(), held = new Map<string, number>();
  let things = 0;
  const lists: [string, Iterable<number>, Map<number, { grp?: number; grpPath?: number[]; grpName?: string }>][] = [['a', sel.atoms, doc.atoms], ['c', sel.captions, doc.captions], ['r', sel.arrows, doc.arrows], ['s', sel.shapes, doc.shapes]];
  for (const [k, ids, m] of lists) {
    for (const id of ids) {
      const x = m.get(id);
      if (x) things++;
      if (x?.grp === undefined) continue;
      const p = x.grpPath && x.grpPath.length > 1 && x.grpPath[0] === x.grp ? x.grpPath : [x.grp];
      const key = p.join(' ');
      if (!out.has(key)) out.set(key, { k, id, p, ...(x.grpName ? { name: x.grpName } : {}), ...(split.has(x.grp) || lone.has(x.grp) ? { apart: 1, on } : {}) });
      held.set(key, (held.get(key) ?? 0) + 1);
    }
  }
  // (one thing that is a group by itself has no pieces to tell of)
  if (things === 1) for (const e of out.values()) if (!split.has(e.p[0])) { delete e.apart; delete e.on; }
  if (members) for (const [key, e] of out) if (held.get(key) === things) {
    e.all = 1;
    if (lone.has(e.p[0])) e.lone = 1;
  }
  if (parted) for (const e of out.values()) if (e.apart && parted.has(e.p[0])) e.more = 1;
  return [...out.values()];
}

/** The group an animation's target is in, if any. */
function targetGroup(doc: Doc, t: AnimTarget): number | undefined {
  switch (t.kind) {
    case 'atom': return doc.atoms.get(t.id)?.grp;
    case 'caption': return doc.captions.get(t.id)?.grp;
    case 'arrow': return doc.arrows.get(t.id)?.grp;
    case 'shape': return doc.shapes.get(t.id)?.grp;
    case 'highlight': return t.bond ? doc.atoms.get(doc.bonds.get(t.id)?.a1 ?? -1)?.grp : doc.atoms.get(t.id)?.grp;
    default: return undefined;
  }
}

/** The box round everything in each group, roughly (PowerPoint works it out again when it is moved). */
function groupBoxes(doc: Doc, left: ReadonlySet<number>, leftText: ReadonlySet<number> = new Set()): Map<number, Rect> {
  const out = new Map<number, Rect>();
  for (const it of stackItems(doc)) {
    const id = it.ids[0];
    const g = it.kind === 'structure' ? doc.atoms.get(id)?.grp : it.kind === 'caption' ? doc.captions.get(id)?.grp : it.kind === 'arrow' ? doc.arrows.get(id)?.grp : doc.shapes.get(id)?.grp;
    // (a picture that could not be written, and a shape or text left out as too large, are no part of what the group is round)
    if (g === undefined || it.kind === 'shape' && left.has(id) || it.kind === 'caption' && leftText.has(id)) continue;
    const b = roughBox(doc, it), box = out.get(g);
    if (b) out.set(g, unionRect(box ?? null, b));
  }
  return out;
}

/** How far text's own effects (a shadow, a glow) may reach past it, in points: every distance and blur those kept from the file name together, or the Font box's shadow. */
function textEffects(runs: readonly TextRun[]): number {
  let past = 0;
  for (const r of runs) {
    const fx = runKept(r)?.fx;
    if (r.shadow) past = Math.max(past, 6);
    if (fx) past = Math.max(past, fromEmu([...fx.matchAll(/\s(?:blurRad|dist|rad)="(\d{1,14})"/g)].reduce((n, m) => n + Number(m[1]), 0)));
  }
  return past;
}

/**
 * Everything one thing on the slide may paint, rather too much than too little: with its line's width, its heads, effects,
 * turn, and text that runs past its shape. For telling whether two things can trade places in the stacking order
 * (roughBox, which says about where a thing is, is smaller). Null for one with no size.
 */
function paintedRect(doc: Doc, it: StackItem): Rect | null {
  switch (it.kind) {
    case 'shape': {
      const x = doc.shapes.get(it.ids[0]);
      if (!x) return null;
      const line = x.lineWidth ?? doc.style.lineWidth;
      let past = 0;
      if (x.text?.runs.length) {
        const lay = layoutText({ runs: x.text.runs, wrap: Math.max(1, Math.abs(x.x2 - x.x1) * 0.7), justify: 'left' }, doc.style.captionSize, arialMeasure);
        past = Math.max(0, lay.box.y2 - lay.box.y1 - Math.abs(x.y2 - x.y1) * 0.7, lay.box.x2 - lay.box.x1 - Math.abs(x.x2 - x.x1) * 0.7);
      }
      // (a line's heads are up to five of its widths across; a symbol is drawn at the text's size)
      return padRect(paintedBox(x, doc.style.lineWidth), 1 + line * (x.kind === 'line' ? 5 : 1) + (x.look?.line ?? 0) + (x.reflection?.blur ?? 0) + (x.kind === 'symbol' ? doc.style.labelSize : 0) + past + textEffects(x.text?.runs ?? []));
    }
    case 'arrow': {
      const x = doc.arrows.get(it.ids[0]);
      return x ? padRect(arrowBox(x, turnsIn(doc.shapes), doc.style.lineWidth), 1 + 5 * (x.lineWidth ?? doc.style.lineWidth)) : null;
    }
    case 'caption': {
      const x = doc.captions.get(it.ids[0]), box = roughBox(doc, it);
      if (!x || !box) return null;
      const r = padRect({ ...box, y2: Math.max(box.y2, box.y1 + (x.boxH ?? 0)) }, 4 + 0.05 * (box.x2 - box.x1) + textEffects(x.runs));
      return x.rot ? boxOf(turnedCorners(r, { x: x.x, y: x.y }, x.rot)) : r;
    }
    case 'structure': {
      // (its labels run out from its atoms, and stereo labels and highlights go round it)
      const r = roughBox(doc, it), label = it.ids.reduce((n, id) => Math.max(n, doc.atoms.get(id)?.label?.length ?? 0), 2);
      return r && padRect(r, doc.style.labelSize * label);
    }
  }
}

/** One thing to write on a slide, at its place in the stacking order. */
interface SlideJob {
  rank: number; run: () => Promise<void>;
  /** All it may paint (paintedRect); null when that is not known, or it must stay where it is. */
  box: () => Rect | null;
  /** The group it is in. */
  grp?: number;
  shape?: Shape;
  /** The shapes it writes that a line can be stuck to, and those it is stuck to (written before it, for their ids). */
  holds?: number[]; needs?: number[];
}

/** The groups that are in more than one piece in a slide's list of things. */
function brokenGroups(jobs: readonly SlideJob[]): Set<number> {
  const out = new Set<number>(), closed = new Set<number>();
  jobs.forEach((j, k) => {
    const was = k ? jobs[k - 1].grp : undefined;
    if (was !== undefined && was !== j.grp) closed.add(was);
    if (j.grp !== undefined && closed.has(j.grp)) out.add(j.grp);
  });
  return out;
}

/** The most pairs of things looked at to put a slide's groups together (a group left in pieces keeps its tags). */
const MAX_GATHER = 2e6;

/**
 * Puts the things of each group next to each other in a slide's list, so it is one group in PowerPoint too, where that
 * changes nothing on the slide: what is listed among them goes before the group, or after it where it covers one of them.
 * A group with something that is over one of its things and under another stays as it is, and so do those not written as one (`but`).
 */
function gatherGroups(jobs: SlideJob[], but: ReadonlySet<number>): void {
  const broken = brokenGroups(jobs);
  if (!broken.size) return;
  const boxes = new Map<SlideJob, Rect | null>();
  const boxOfJob = (j: SlideJob) => { if (!boxes.has(j)) boxes.set(j, j.box()); return boxes.get(j)!; };
  let looked = 0;
  // whether two things must stay in the order they are in
  const bound = (a: SlideJob, b: SlideJob) => {
    looked++;
    const p = boxOfJob(a), q = boxOfJob(b);
    if (!p || !q || p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2) return true;
    return !!b.needs?.some((x) => a.holds?.includes(x)) || !!a.needs?.some((x) => b.holds?.includes(x));
  };
  // (where each group begins and ends in the list, and how many pieces it is in: kept up as things move, not counted again for each group)
  const ends = new Map<number, [number, number]>(), pieces = new Map<number, number>();
  /** How many pieces each group has from `from` on in the list, `list` standing there; one that goes on from what is before or after it counts once more. */
  const piecesIn = (list: readonly SlideJob[], from: number): Map<number, number> => {
    const out = new Map<number, number>();
    let was = jobs[from - 1]?.grp;
    for (const j of [...list, ...jobs.slice(from + list.length, from + list.length + 1)]) {
      if (j.grp !== undefined && j.grp !== was) out.set(j.grp, (out.get(j.grp) ?? 0) + 1);
      was = j.grp;
    }
    return out;
  };
  jobs.forEach((j, k) => { if (j.grp !== undefined) ends.set(j.grp, [ends.get(j.grp)?.[0] ?? k, k]); });
  for (const [g, n] of piecesIn(jobs, 0)) pieces.set(g, n);
  for (const g of [...broken]) {
    if (!broken.has(g) || but.has(g)) continue;
    const from = ends.get(g)![0], to = ends.get(g)![1] + 1, part = jobs.slice(from, to);
    const below: SlideJob[] = [], mine: SlideJob[] = [], above: SlideJob[] = [];
    let whole = true;
    for (const j of part) {
      if (looked > MAX_GATHER) return;
      if (j.grp === g) {
        // (it goes under what was put after the group: not where that is under it now)
        if (above.some((x) => bound(x, j))) { whole = false; break; }
        mine.push(j);
      } else if (mine.some((x) => bound(x, j)) || above.some((x) => bound(x, j))) above.push(j);
      else below.push(j);
    }
    if (!whole) continue;
    const next = [...below, ...mine, ...above], had = piecesIn(part, from), has = piecesIn(next, from);
    const now = new Map([...had.keys(), ...has.keys()].map((h) => [h, pieces.get(h)! - (had.get(h) ?? 0) + (has.get(h) ?? 0)]));
    // (not where that takes another group apart)
    if ([...now].reduce((n, [h, k]) => n + (k > 1 ? 1 : 0) - (broken.has(h) ? 1 : 0), 0) >= 0) continue;
    for (const [h, k] of now) { pieces.set(h, k); if (k > 1) broken.add(h); else broken.delete(h); }
    const first = new Map<number, number>(), last = new Map<number, number>();
    next.forEach((j, k) => { jobs[from + k] = j; if (j.grp !== undefined) { if (!first.has(j.grp)) first.set(j.grp, from + k); last.set(j.grp, from + k); } });
    for (const [h, k] of first) { const e = ends.get(h)!; ends.set(h, [e[0] >= from ? k : e[0], e[1] < to ? last.get(h)! : e[1]]); }
  }
}

/** All that the things of a structure's or scheme's picture may paint; null for one that has no size, or holds a thing that has none. */
function selBox(doc: Doc, sel: Selection): Rect | null {
  const items: StackItem[] = [
    ...(sel.atoms.size ? [{ kind: 'structure' as const, ids: [...sel.atoms] }] : []),
    ...[...sel.captions].map((id) => ({ kind: 'caption' as const, ids: [id] })),
    ...[...sel.arrows].map((id) => ({ kind: 'arrow' as const, ids: [id] })),
    ...[...sel.shapes].map((id) => ({ kind: 'shape' as const, ids: [id] })),
  ];
  let box: Rect | null = null;
  for (const it of items) {
    const b = paintedRect(doc, it);
    if (!b) return null;
    box = unionRect(box, b);
  }
  return box;
}

/** Where a highlight is, for finding it again: one of its atoms, else the middle of one of its bonds. */
function highlightSpot(doc: Doc, h: Selection): { x: number; y: number; bond?: true } | null {
  for (const id of h.atoms) { const a = doc.atoms.get(id); if (a) return { x: +a.x.toFixed(3), y: +a.y.toFixed(3) }; }
  for (const id of h.bonds) {
    const b = doc.bonds.get(id), p = b && doc.atoms.get(b.a1), q = b && doc.atoms.get(b.a2);
    if (p && q) return { x: +((p.x + q.x) / 2).toFixed(3), y: +((p.y + q.y) / 2).toFixed(3), bond: true };
  }
  return null;
}

/** A picture of part of a slide (structures, schemes): SVG and PNG, and the area it shows, in points. */
/** `emf`: the same picture as an EMF, for a ChemDraw object to show until it is opened. */
/** `note`: what the saved file should say about the picture (each note once), such as a cropped picture kept whole in the drawing for editing. */
export interface DrawingPicture { svg: string; png: Uint8Array; box: Rect; emf?: Uint8Array; note?: string }

export interface PptxOptions {
  /** A picture of a drawing (made by the app, which can draw). Null when there is nothing to show. */
  picture(doc: Doc, want?: { emf?: boolean }): Promise<DrawingPicture | null>;
  /** A PNG of an SVG picture, for programs that can't show SVG (w × h pixels). */
  svgToPng(svg: string, w: number, h: number): Promise<Uint8Array>;
  /**
   * A picture with its sharpening and Remove Background worked in, as PNG (PowerPoint keeps
   * those worked in, with the original beside it). Without it they are left off.
   */
  bakePicture?(p: Pick<Shape, 'src' | 'fx' | 'crop' | 'px'>): Promise<Uint8Array | null>;
  /** A drawing's structures as SMILES, for the picture's alt text (null when there are none, or no chemistry engine). */
  smiles?(doc: Doc): Promise<string | null>;
  /** Text widths, for laying out text boxes (Arial's widths by default). */
  measure?: Measure;
  title?: string;
  /** The free fonts that come with the app, to put inside the file when the slides use them. */
  fonts?: FontSource;
  /**
   * Structures and schemes saved as ChemDraw objects (a double-click in PowerPoint opens them in
   * ChemDraw), each with its picture as made here for PowerPoint to show; otherwise as pictures.
   * A ChemDraw object from the file read goes back as one either way.
   */
  chemdrawObjects?: boolean;
  /** Told what the saved file can't keep as it is here (CDX coordinate clamping), each note once. */
  notes?: string[];
}

export interface DeckData {
  size: SlideSize;
  master: Master;
  /** `id` is the slide's id in the deck, for links to it (#slide=id). */
  slides: { id?: number; layout: LayoutId; doc: Doc; notes: string; notesKept?: NotesKept; notesLook?: NotesLook; transition?: Transition; anims?: Anim[]; comments?: PinnedComment[]; background?: Background; hideGraphics?: boolean; hidden?: boolean; hf?: SlideHF; canvas?: CanvasData; part?: CanvasPart; refs?: string[]; refLook?: Partial<RefLook>; refList?: RefListSpec; zotero?: SlideZotero; ownItems?: boolean }[];
  /** A design (Design mode): marked so it opens in Design mode again. */
  design?: boolean;
  /** The deck's sections, in order (none when left out). */
  sections?: SectionCount[];
  /** Set Up Show and custom shows. */
  settings?: DeckSettings;
  /** Other programs' data kept from the file read (custom XML, custom properties, add-ins' settings). */
  kept?: KeptParts;
  /** ChemDraw objects as the file read has them (by OleMark id), saved back while they stay unchanged. */
  oleKept?: Map<number, KeptOle>;
  /** Structure pictures as the file read has them (by picturePrint), saved back while their structures stay unchanged. */
  picKept?: Map<string, KeptPicture>;
}

/**
 * Where PowerPoint puts the first baseline below the top of a text box (text/layout.ts). Our
 * layout keeps 0.8 of the size above the baseline, so text boxes are moved up by the difference
 * to keep the text where it was.
 */
export { PPT_ASCENT };

const SVG_EXT = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}';
const NS_SVG = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main';
const REL_MEDIA = 'http://schemas.microsoft.com/office/2007/relationships/media';
const REL_VIDEO = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/video';
const REL_AUDIO = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio';
const NS_P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
/** Markup compatibility (a newer form with a fallback), Office 2010's drawing additions (equations in text), and Office Math. */
export const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
export const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
export const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';

/**
 * A slide's videos starting by themselves when the slide comes in (PowerPoint's "Start:
 * Automatically"), and repeating unless they play once (a slide without animations).
 */
export function videoTimingXml(videos: { spid: number; once: boolean }[]): string {
  return timingXml([], () => [], videos.map((v) => ({ spid: v.spid, media: { src: '', ...(v.once ? { once: true } : {}) } })));
}

/** PowerPoint's zooms. */
export const NS_SLIDEZOOM = 'http://schemas.microsoft.com/office/powerpoint/2016/slidezoom';
export const NS_SUMMARYZOOM = 'http://schemas.microsoft.com/office/powerpoint/2016/summaryzoom';

/** A slide's creation number in the file (PowerPoint's p14:creationId), by its place. */
export const creationId = (i: number): number => 1000000000 + i * 7919;

const XMLNS = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const CT = {
  presentation: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
  layout: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
  master: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
  notesMaster: 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml',
  handoutMaster: 'application/vnd.openxmlformats-officedocument.presentationml.handoutMaster+xml',
  notes: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  tags: 'application/vnd.openxmlformats-officedocument.presentationml.tags+xml',
  presProps: 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml',
  viewProps: 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml',
  tableStyles: 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
};

/** Picture types a PowerPoint file can hold (EMF and WMF come from Windows programs; kept as they are). */
// (no prototype: a picture's type comes from the file, and "constructor" or "__proto__" must find nothing)
export const MIME_EXT: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  ...PICTURE_EXT, 'video/mp4': 'mp4',
});

/**
 * The extension a picture (a data URL's type and bytes, and the extension it came with) is saved
 * with: PowerPoint's usual one, else (a picture of another kind the file came with, such as HEIC or
 * an icon) its own, so it is saved back as it was rather than left out (coordinators #701; the one
 * table: picture-parts.ts). Undefined for what isn't a picture.
 */
export function mediaExt(pic: { mime: string; bytes?: Uint8Array; ext?: string }): string | undefined {
  return picturePart(pic.mime, pic.ext, pic.bytes)?.ext;
}

// ---------------------------------------------------------------- what goes where

import { splitSlide, arialMeasure, roughBox, type SlideParts } from '../deck/split-slide';
import { runKept, keptNow, paraKept, frameNow, pptUnderline } from './pptx-keep';
import { stackItems, usesStacking, type StackItem } from '../editor/stacking';
import { stepsTag } from './step-tag';
import { ITEM_TOO_LARGE_NOTE, OBJECT_LOST_NOTE, PICTURE_EFFECTS_NOTE, PICTURE_LOST_NOTE, PICTURE_STANDIN_FLAT_NOTE, PICTURE_STANDIN_NOTE, PICTURE_STANDIN_OBJECT_NOTE } from './picture-note';
import { isPlaceholderPng, placeholderBox, placeholderPng, placeholderSvg } from './picture-placeholder';
import { RepeatCache, textKey } from './repeat-cache';
export { splitSlide, slideDiagrams, arialMeasure, type SlideParts, type SlideDiagram } from '../deck/split-slide';

// ---------------------------------------------------------------- text

const lang = 'lang="en-US"';

/** A link as PowerPoint's own (a:hlinkClick), or '' when it can't be kept. */
export type LinkXml = (link: string) => string;

/**
 * The fields numbered so far in the file being written: each save's own (Writer.paras puts it in
 * place for the paragraphs it writes, which are written without a pause), so a file saved again has
 * the same ids, whatever other save is under way.
 */
let fields = { n: 0 };
/** A new field id (a GUID, as PowerPoint gives each field). */
function fieldId(): string {
  const n = (++fields.n).toString(16).padStart(12, '0');
  return `{5C0E1D2A-7F3B-4C59-9A61-${n.toUpperCase()}}`;
}

/**
 * A color element for a color ("#rrggbb"), with `inner` (its alpha) inside: srgbClr, or on slides
 * the theme color the file had for it (see Writer.themeColours).
 */
export type ColourXml = (color: string | undefined, inner?: string) => string;
export const srgbXml: ColourXml = (color, inner = '') => `<a:srgbClr val="${hex6(color)}"${inner ? `>${inner}</a:srgbClr>` : '/>'}`;

/** The size and font written on every run of text without its own (a table's, a text box's); black too, unless `color` is null: the color is then left to the table's style. */
type ExplicitLook = { size: number; font: string; color?: null };

/** One run as PowerPoint runs (formula style turns into subscripts and superscripts). */
function runXml(r: TextRun, explicit: ExplicitLook | null, hlink?: LinkXml, clr: ColourXml = srgbXml, partsOf: (r: TextRun) => ReturnType<typeof formulaParts> = (r) => formulaParts(r.text)): string {
  const click = r.link && hlink ? hlink(r.link) : '';
  const parts = r.formula && !r.sub && !r.sup ? partsOf(r) : [{ text: r.text, pos: r.sub ? 'sub' : r.sup ? 'sup' : 'base' }];
  // what the file had that isn't read here, while the looks it goes with are unchanged (pptx-keep.ts)
  const kept = runKept(r);
  const now = keptNow(r, kept);
  return parts.map((p) => {
    const size = r.size ?? explicit?.size;
    const font = r.font ?? explicit?.font;
    const attrs = [r.lang && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(r.lang) ? `lang="${r.lang}"` : lang];
    if (size) attrs.push(`sz="${szOf(size)}"`);
    if (r.bold !== undefined) attrs.push(`b="${r.bold ? 1 : 0}"`);
    if (r.italic !== undefined) attrs.push(`i="${r.italic ? 1 : 0}"`);
    // (a link that follows the theme has no underline of its own; the underline's and the line's kinds: 21.1.10.82, 21.1.10.79)
    if (r.underline && !(click && now.plainLink)) attrs.push(`u="${pptUnderline(r.ukind)}"`);
    if (r.strike) attrs.push(`strike="${r.dstrike ? 'dblStrike' : 'sngStrike'}"`);
    if (r.allCaps) attrs.push('cap="all"');
    else if (r.smallCaps) attrs.push('cap="small"');
    if (r.spacing) attrs.push(`spc="${Math.round(Math.max(-4000, Math.min(4000, r.spacing)) * 100)}"`);
    if (r.noKern) attrs.push('kern="0"');
    // (a kern size is a whole number of hundredths of a point from 0 to 400000, ST_TextNonNegativePoint, ECMA-376 Part 1, 20.1.10.75: anything else in a damaged tag is left out)
    else if (now.kern && /^\d{1,6}$/.test(now.kern) && Number(now.kern) <= 400000) attrs.push(`kern="${now.kern}"`);
    const bl = p.pos === 'base' ? undefined : now.baseline(p.pos === 'sub', p.pos === 'sup');
    if (bl !== undefined && !r.formula) attrs.push(`baseline="${bl}"`);
    else if (p.pos === 'sub') attrs.push('baseline="-25000"');
    else if (p.pos === 'sup') attrs.push('baseline="30000"');
    attrs.push('dirty="0"');
    const color = r.color ?? ((explicit && explicit.color !== null) || r.transparency ? '#000000' : undefined);
    const alpha = r.transparency ? `<a:alpha val="${alphaPct(1 - r.transparency)}"/>` : '';
    const fill = click && now.plainLink ? '' : now.fill ?? (r.noFill ? '<a:noFill/>' : color ? `<a:solidFill>${clr(color, alpha)}</a:solidFill>` : '');
    // the Font box's text effects: an outline round the letters (a:ln comes first) and a shadow
    const ln = r.outline ? `<a:ln w="${Math.round((r.outlineW ?? 0.75) * 12700)}"><a:solidFill>${clr(r.outline)}</a:solidFill></a:ln>` : '';
    const shadow = now.fx ?? (r.shadow ? '<a:effectLst><a:outerShdw blurRad="38100" dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:prstClr val="black"><a:alpha val="40000"/></a:prstClr></a:outerShdw></a:effectLst>' : '');
    // fonts in their order (21.1.2.3.9): Latin (a theme font as the file named it), East Asian, complex script (the file's own, or none), symbol
    const cs = kept?.cs !== undefined ? kept.cs : font ? `<a:cs typeface="${xml(font)}"/>` : '';
    const latin = `${now.latin ?? (font ? `<a:latin typeface="${xml(font)}"/>` : '')}${kept?.ea ?? ''}${cs}${kept?.sym ?? ''}`;
    const highlight = r.highlight ? `<a:highlight><a:srgbClr val="${hex6(r.highlight)}"/></a:highlight>` : '';
    const rPr = `<a:rPr ${attrs.join(' ')}${kept?.a ? ` ${kept.a.trim()}` : ''}>${ln}${fill}${shadow}${highlight}${now.ul}${latin}${click && now.plainLink ? click : ownColour(click, color)}${kept?.end ?? ''}</a:rPr>`;
    // a slide number or date: PowerPoint's field, which it fills in
    if (r.field && /^(slidenum|datetime\d*)$/.test(r.field)) return `<a:fld id="${fieldId()}" type="${r.field}">${rPr}<a:t>${runTextXml(p.text)}</a:t></a:fld>`;
    return `<a:r>${rPr}<a:t>${runTextXml(p.text)}</a:t></a:r>`;
  }).join('');
}

/** The theme's link colour (the theme written here has PowerPoint's). */
export const HLINK_COLOUR = '#0563C1';

/**
 * A link that keeps its text's colour in PowerPoint (2019 and later; earlier ones show the theme's
 * link colour): any colour but the theme's.
 */
function ownColour(click: string, color: string | undefined): string {
  if (!click || (color && hex6(color) === hex6(HLINK_COLOUR))) return click;
  return click.replace(/\/>$/, '><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>');
}

const NUMBER_TYPES = ['arabicPeriod', 'alphaLcPeriod', 'romanLcPeriod'];

/** A kept text body's properties with its text running as it does now: its own direction where it is still that, else `vert` (an attribute, or none). */
function withVert(bodyPr: string, dir: Caption['dir'], vert: string): string {
  const own = /^(<a:bodyPr\b[^>]*?)\svert="([^"]*)"/.exec(bodyPr);
  if (own) return dirOf(own[2]) === dir ? bodyPr : own[1] + vert + bodyPr.slice(own[0].length);
  return bodyPr.replace('<a:bodyPr', () => `<a:bodyPr${vert}`);
}

/** A box turned a quarter about its middle: as wide as it was high. */
export function swapBox(b: Rect): Rect {
  const mx = (b.x1 + b.x2) / 2, my = (b.y1 + b.y2) / 2, hw = (b.y2 - b.y1) / 2, hh = (b.x2 - b.x1) / 2;
  return { x1: mx - hw, y1: my - hh, x2: mx + hw, y2: my + hh };
}

/**
 * Bullets Arial doesn't have, in Wingdings as PowerPoint writes them (read back as the characters
 * they show: pptx-read's bulletChar), so PowerPoint shows the same arrow or tick (laptop bench pp-538).
 */
const WINGDINGS_BULLETS: Record<string, string> = { '➢': 'Ø', '✓': 'ü', '☑': 'þ', '➔': 'è', '❑': 'q', '❒': 'r', '❖': 'v', '◆': 'u' };

/** A Summary Zoom part's still picture as it goes in the zoom frame (null when it can't: unreadable or damaged; an SVG, which has to be drawn first, is told by its `ext`: stillOf). */
function summaryStill(src: string): { mime: string; bytes: Uint8Array; ext: string } | null {
  let still: { mime: string; bytes: Uint8Array; ext?: string };
  try { still = fromDataUrl(src); } catch { return null; }
  const ext = mediaExt(still);
  return ext && !brokenBitmap(still.mime, still.bytes) ? { ...still, ext } : null;
}

/** A bullet's PowerPoint markup: in Arial, or in Wingdings for those Arial lacks. */
export function bulletXml(ch: string): string {
  const w = WINGDINGS_BULLETS[ch];
  return w ? `<a:buFont typeface="Wingdings" pitchFamily="2" charset="2"/><a:buChar char="${xml(w)}"/>` : `<a:buFont typeface="Arial"/><a:buChar char="${xml(ch)}"/>`;
}
/**
 * A caption's paragraphs grouped as PowerPoint's: a line after a line break that looks like the paragraph
 * above goes in that one's group (each group is one a:p); every group is its paragraphs' indexes.
 */
export function paraGroupsOf(c: Caption): number[][] {
  return lineGroups(fitParas(c.paras, splitParagraphs(c.runs).length));
}

/** A text box's paragraphs as the file has them (a:p), for its animations. */
export function paraLines(doc: Doc, id: number): ReturnType<LinesOf> {
  const c = doc.captions.get(id);
  if (!c) return null;
  const text = splitParagraphs(c.runs).map((p) => p.some((r) => r.text.trim()));
  return paraGroupsOf(c).map((g) => {
    const at = g.filter((k) => text[k]);
    return { at: at.length ? at : g.slice(0, 1), text: at.length > 0 };
  });
}

/** A caption's paragraphs as PowerPoint paragraphs. */
export function paragraphsXml(c: Caption, explicit: ExplicitLook | null, defaultSize: number, measure: Measure, hlink?: LinkXml, clr: ColourXml = srgbXml): string {
  const paras = splitParagraphs(c.runs);
  // a blank line's size: that of the '\n' that starts it (the first line's: of the text's first character), as it is laid out
  const starts = [c.runs[0]?.size, ...paragraphMarks(c.runs).map((r) => r?.size)];
  const blankSize = (j: number) => (paras[j].some((r) => r.text) ? undefined : starts[j]);
  const styles = fitParas(c.paras, paras.length);
  const lists = listInfo(styles);
  const markers = lists.map((x) => x.marker);
  // (PowerPoint numbers each item from the startAt of the run of items it is in, counting on itself:
  // the run's first number is written on each item, so numbering in PowerPoint after an item is put
  // in or taken out counts on rather than showing the numbers written here)
  // (a new run, with its own start, wherever the count here doesn't go on from the item before:
  // a list restarted at another number)
  // (a run for each level: items nested under one, deeper in the list, don't end it, as PowerPoint
  // counts on at a level past the items below it; anything else between them does)
  const runs = new Map<number, { type: string; at: number; i: number; next: number }>();
  /** Whether the paragraphs after `from` up to `to` (not counting it) are all list items deeper than `level`. */
  const nestedBetween = (from: number, to: number, level: number): boolean => {
    for (let k = from + 1; k < to; k++) { const ps = styles[k]; if (!ps?.list || (ps.level ?? 0) <= level) return false; }
    return true;
  };
  // (`i` is the item's first paragraph and `last` its last: an item with a line break is several paragraphs here, one a:p)
  const autoNum = (i: number, last: number, type: string, level: number, n: number): string => {
    // (an item ends the runs nested deeper than it: the next item there starts afresh)
    for (const l of [...runs.keys()]) if (l > level) runs.delete(l);
    let run = runs.get(level);
    if (!run || run.type !== type || !nestedBetween(run.i, i, level) || run.next !== n) runs.set(level, (run = { type, at: n, i: last, next: n + 1 }));
    else { run.i = last; run.next = n + 1; }
    // (startAt is a whole number from 1 to 32767, ST_TextBulletStartAtNum, ECMA-376 Part 1, 21.1.2.4.1)
    const at = Number.isFinite(run.at) ? Math.min(32767, Math.max(1, Math.trunc(run.at))) : 1;
    return `<a:buAutoNum type="${type}"${at > 1 ? ` startAt="${at}"` : ''}/>`;
  };
  // (a line after a line break (Shift+Enter) that looks like the paragraph above is a line of that
  // paragraph, a:br inside its a:p, ECMA-376 Part 1, 21.1.2.2.1; the paragraph's spacing is then
  // written once, not between its lines)
  return lineGroups(styles).map((group) => {
    const i = group[0];
    const runs = paras[i];
    const ps: ParaStyle = styles[i];
    const em = blankSize(i) ?? runs[0]?.size ?? explicit?.size ?? defaultSize;
    const attrs: string[] = [];
    const align = ps.align ?? c.justify;
    // what the file had that isn't read here (pptx-keep.ts); its margins and level while the paragraph is unchanged
    const { k: kept, same } = paraKept(ps, c.justify);
    attrs.push(`algn="${align === 'center' ? 'ctr' : align === 'right' ? 'r' : align === 'justify' ? (kept?.dist ? 'dist' : 'just') : 'l'}"`);
    let inner = '';
    // line spacing: the paragraph's own, else the box's (21.1.2.2.5)
    if (ps.linePt) inner += `<a:lnSpc><a:spcPts val="${spacingPts(ps.linePt)}"/></a:lnSpc>`;
    else if (ps.line) inner += `<a:lnSpc><a:spcPct val="${spacingPct(ps.line)}"/></a:lnSpc>`;
    else if (c.lineHeight) inner += `<a:lnSpc><a:spcPts val="${spacingPts(c.lineHeight)}"/></a:lnSpc>`;
    else if (c.lineSpacing && c.lineSpacing !== 1) inner += `<a:lnSpc><a:spcPct val="${spacingPct(c.lineSpacing)}"/></a:lnSpc>`;
    if (ps.spaceBefore) inner += `<a:spcBef><a:spcPts val="${spacingPts(ps.spaceBefore)}"/></a:spcBef>`;
    if (ps.spaceAfter) inner += `<a:spcAft><a:spcPts val="${spacingPts(ps.spaceAfter)}"/></a:spcAft>`;
    const indent = ps.indent ?? 0;
    // (words not painted at all, a paragraph that has left its text box, have no bullet or number either, as on screen: layout.ts)
    const said = group.flatMap((k) => paras[k].filter((r) => r.text)), unseen = said.length > 0 && said.every((r) => r.noFill && !r.outline);
    // (the bullet's colour and size come before its font and character; tab stops after: 21.1.2.2.7)
    if (ps.list && !ps.cont && !unseen && kept?.bu && same) inner += kept.bu;
    if (ps.list) {
      // the same places as on screen: the marker one step in per level, the text after it
      const level = Math.max(0, Math.min(8, ps.level ?? 0));
      const markLeft = indent + level * 1.6 * em;
      const m = markers[i];
      const markW = m ? measure(m, em, FONT_STACK, '') : 0;
      const textLeft = Math.max(markLeft + (ps.list === 'number' ? 1.6 : 1.1) * em, markLeft + markW + 0.3 * em);
      attrs.push(`marL="${marginEmu(textLeft)}"`, `indent="${ps.cont ? 0 : indentEmu(markLeft - textLeft)}"`);
      if (level) attrs.push(`lvl="${level}"`);
      if (ps.cont || unseen) inner += '<a:buNone/>';
      else if (ps.list === 'bullet') inner += bulletXml(m ?? '•');
      else if (ps.numType && autoNumLabel(ps.numType, 1)) {
        // PowerPoint's own numbering, kept
        inner += `<a:buFont typeface="+mj-lt"/>${autoNum(i, group[group.length - 1], ps.numType, level, lists[i].n ?? 1)}`;
      } else {
        // (the item's number at its level as counted for the screen, not read back from its marker:
        // "i." is a roman one, not the letter i, and "2.1." is the first at its level)
        inner += `<a:buFont typeface="+mj-lt"/>${autoNum(i, group[group.length - 1], NUMBER_TYPES[level % 3], level, lists[i].n ?? 1)}`;
      }
    } else {
      attrs.push(`marL="${marginEmu(indent)}"`, 'indent="0"');
      if (same && kept?.lvl) attrs.push(`lvl="${kept.lvl}"`);
      inner += '<a:buNone/>';
    }
    if (ps.tabs?.length) inner += `<a:tabLst>${ps.tabs.map((t) => `<a:tab pos="${emu(t.pos)}" algn="${t.kind === 'center' ? 'ctr' : t.kind === 'right' ? 'r' : t.kind === 'decimal' ? 'dec' : 'l'}"/>`).join('')}</a:tabLst>`;
    // the margins PowerPoint had, while the paragraph's list, level and indent are as read
    if (same && (kept?.marL !== undefined || kept?.indent !== undefined)) {
      const at = (name: string, v: string | undefined) => { const j = attrs.findIndex((a) => a.startsWith(`${name}=`)); if (v !== undefined && j >= 0) attrs[j] = `${name}="${v}"`; };
      at('marL', kept.marL);
      at('indent', kept.indent);
    }
    if (kept?.a) attrs.push(kept.a.trim());
    // (a line with no text is as tall in PowerPoint as what ends it says: the line break, or the paragraph's end mark)
    const sizeAttr = (j: number) => {
      const blank = !paras[j].some((r) => r.text);
      const size = blank ? starts[j] ?? explicit?.size : explicit ? em : undefined;
      return size ? ` sz="${szOf(size)}"` : '';
    };
    const last = group[group.length - 1];
    const body = group.map((j) => { const partsOf = formulaPartsOf(); return paras[j].map((r) => runXml(r, explicit, hlink, clr, (x) => partsOf(paras[j], x))).join('') + (j === last ? '' : `<a:br><a:rPr ${lang}${sizeAttr(j)} dirty="0"/></a:br>`); }).join('');
    const end = `<a:endParaRPr ${lang}${sizeAttr(last)} dirty="0"/>`;
    return `<a:p><a:pPr ${attrs.join(' ')}>${inner}</a:pPr>${body}${end}</a:p>`;
  }).join('');
}

// ---------------------------------------------------------------- the file

/**
 * How a layout's placeholders are named in PowerPoint: its title (a centred title on Title
 * Slide), then its other boxes by number (subtitles as subtitles; halves on Two Content).
 */
function layoutPh(def: LayoutDef): { title: string | null; bodies: string[]; pics: string[] } {
  const others = def.boxes.filter((b) => b.ph !== 'title');
  const half = def.id === 'two-content' && others.length === 2;
  // picture placeholders after the text ones (10 to 12 are the date's, footer's and slide number's)
  const picIdx = (j: number) => { const n = others.length + j + 1; return n >= 10 ? n + 3 : n; };
  return {
    title: def.boxes.some((b) => b.ph === 'title') ? (def.id === 'title' ? '<p:ph type="ctrTitle"/>' : '<p:ph type="title"/>') : null,
    // (a text placeholder from a PowerPoint layout, a caption, as its kind there)
    bodies: others.map((b, i) => (b.ph === 'subtitle' ? `<p:ph type="subTitle" idx="${i + 1}"/>` : `<p:ph${b.pptType === 'body' ? ' type="body"' : ''}${half ? ' sz="half"' : ''} idx="${i + 1}"/>`)),
    pics: (def.pics ?? []).map((_, j) => `<p:ph type="pic" idx="${picIdx(j)}"/>`),
  };
}

/** PowerPoint's kind of layout for each built-in one; layouts made here are its custom ones (a PowerPoint layout read in keeps its kind). */
const LAYOUT_TYPE: Record<string, string> = { title: 'title', 'title-content': 'obj', 'two-content': 'twoObj', 'title-only': 'titleOnly', blank: 'blank' };
const layoutType = (def: LayoutDef) => (isBuiltinLayout(def.id) ? LAYOUT_TYPE[def.id] : def.pptType && /^[A-Za-z]+$/.test(def.pptType) ? def.pptType : 'cust');

/** The id PowerPoint 2010 gives its sections' list in presentation.xml. */
const SECTIONS_EXT = '{521415D9-36F7-43E2-AB2F-B90AF26B5E84}';

/** A section's id as PowerPoint writes one: a GUID (made from its place, so the same deck saves the same). */
const sectionGuid = (i: number) => `{${(0x5ec70000 + i).toString(16).toUpperCase().padStart(8, '0')}-0000-4000-8000-${(i + 1).toString(16).toUpperCase().padStart(12, '0')}}`;

/** The deck's sections as PowerPoint's own (p14:sectionLst), naming the slides by their ids in sldIdLst. */
export function sectionsXml(sections: SectionCount[] | undefined, n: number, more = ''): string {
  if (!sections?.length) return more ? `<p:extLst>${more}</p:extLst>` : '';
  let at = 0;
  const list = sections.map((sec, k) => {
    const ids = Array.from({ length: Math.max(0, Math.min(sec.count, n - at)) }, (_, j) => `<p14:sldId id="${256 + at + j}"/>`).join('');
    at += Math.max(0, sec.count);
    return `<p14:section name="${xmlAttr(sec.name)}" id="${sectionGuid(k)}"><p14:sldIdLst>${ids}</p14:sldIdLst></p14:section>`;
  }).join('');
  return `<p:extLst><p:ext uri="${SECTIONS_EXT}"><p14:sectionLst xmlns:p14="${NS_P14}">${list}</p14:sectionLst></p:ext>${more}</p:extLst>`;
}

/** A part in ppt/ as seen from another part in ppt/ or a folder in it. */
const fromPpt = (from: string, path: string) => (from.split('/').length > 2 ? '../' : '') + path.slice(4);

/**
 * Kept XML with its relationships given again: each `__REL_n__` (pptx-read.ts) is a whole value of an
 * attribute, inside a tag, so only those are replaced, never the same letters typed in a text box.
 */
const fillRels = (xml: string, rid: (n: number) => string) => xml.replace(/<[^<>]*>/g, (tag) => tag.replace(/="__REL_(\d+)__"/g, (_m, n: string) => `="${rid(Number(n))}"`));

/** A turn as PowerPoint's xfrm keeps it (60000ths of a degree, clockwise), or nothing. */
export const rotAttr = (deg: number | undefined): string => (deg ? ` rot="${Math.round((((deg % 360) + 360) % 360) * 60000)}"` : '');
/** A design shape's or picture's flips, as a:xfrm's flipH and flipV. */
export const flipAttrs = (s: { flipH?: boolean; flipV?: boolean } | undefined): string => `${s?.flipH ? ' flipH="1"' : ''}${s?.flipV ? ' flipV="1"' : ''}`;
/** A shape's name and whether it is hidden, as PowerPoint's Selection Pane shows them, and its alt text (cNvPr attributes after the id). */
const nameAttrs = (name: string, hidden?: boolean, alt?: string): string => ` name="${xmlAttr(name)}"${alt?.trim() ? ` descr="${xmlAttr(alt.trim())}"` : ''}${hidden ? ' hidden="1"' : ''}`;
export const xfrm = (r: Rect, extra = '') => `<a:xfrm${extra}><a:off x="${emu(r.x1)}" y="${emu(r.y1)}"/><a:ext cx="${Math.max(0, emu(r.x2 - r.x1))}" cy="${Math.max(0, emu(r.y2 - r.y1))}"/></a:xfrm>`;
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

/** A slide size in EMU as PowerPoint has them (ECMA-376 Part 1 §19.2.1.39 ST_SlideSizeCoordinate: 1 to 56 in). */
export const slideEmuOk = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 914400 && v <= 51206400;

/**
 * The slide size in EMU: exactly as the file had it while it is still that size to the nearest point.
 * (What is on the slides is laid out on the size in points: for A4 the right edge is 0.1 pt off.)
 */
function keptEmu(s: SlideSize, w: number, h: number): { cx: number; cy: number } | null {
  const e = s.emu;
  return e && slideEmuOk(e.cx) && slideEmuOk(e.cy) && Math.round(e.cx / 12700) === w && Math.round(e.cy / 12700) === h ? e : null;
}
function sizeEmu(s: SlideSize, w: number, h: number): string {
  const e = keptEmu(s, w, h);
  return e ? `cx="${e.cx}" cy="${e.cy}"` : `cx="${emu(w)}" cy="${emu(h)}"`;
}

/** The slide size's type attribute (ECMA-376 Part 1 §19.7.18): the file's own (Letter, A4...), else 4:3's for exactly 10 × 7.5 in. */
function sizeType(s: SlideSize): string {
  const type = s.type && SLIDE_SIZE_TYPES.includes(s.type) ? s.type : s.w === 720 && s.h === 540 && !keptEmu(s, s.w, s.h) ? 'screen4x3' : '';
  return type ? ` type="${type}"` : '';
}

/** The longest side, in pixels, of a poster drawn from an SVG. */
const POSTER_PX = 4096;

/** Said once when a list starts at 0, which PowerPoint can't number from. */
const LIST_ZERO_NOTE = 'A numbered list that starts at 0 is numbered from 1 in PowerPoint, which has no list start below 1; it keeps its 0 here until its text is changed in PowerPoint.';

class Writer {
  /** This save's fields, numbered from the first (see fieldId). */
  private fieldCount = { n: 0 };
  /** paragraphsXml with this save's field numbers. */
  private paras(...args: Parameters<typeof paragraphsXml>): string {
    // (a list's first number is at least 1 in PowerPoint: buAutoNum's startAt is ST_TextBulletStartAtNum, 1 to 32767, ECMA-376 Part 1,
    // 21.1.2.4.1; a list starting at 0 is written from 1, the nearest it can say, and keeps its 0 in the text's own tag for this
    // program; the note says so, once)
    if (args[0].paras?.some((p) => p.list === 'number' && p.startAt !== undefined && p.startAt < 1) && this.opts.notes && !this.opts.notes.includes(LIST_ZERO_NOTE)) this.opts.notes.push(LIST_ZERO_NOTE);
    fields = this.fieldCount;
    return paragraphsXml(...args);
  }
  pkg = new Package();
  private media = 0;
  private mediaFiles = new MediaFiles();
  private tags = 0;
  private tableKeys = 0;
  private measure: Measure;
  /** The slide being written (links are related from it). */
  private curPath = '';
  /** The picture placeholders of the slide being written's layout (their p:ph), and which have a picture in them. */
  private curPics: string[] = [];
  private picsUsed = new Set<number>();

  /** The picture placeholder a slide's picture is in (Shape.phPic), when its layout has it and no other picture is in it; not in a group. */
  private picPlaceholder(pic: Shape | undefined): string | undefined {
    const k = pic?.phPic;
    if (k === undefined || pic?.grp !== undefined || this.picsUsed.has(k) || !this.curPics[k]) return undefined;
    this.picsUsed.add(k);
    return this.curPics[k];
  }

  /** How the slide being written writes its colors (see themeColours). */
  private clr: ColourXml = srgbXml;
  /** themeColours' answers, by color map. */
  private clrMaps = new Map<string, ColourXml>();
  /** The kept theme's colors (dk1, accent1...), as "RRGGBB". */
  private themeSlots: Record<string, string> | null = null;

  /**
   * How a slide with this layout writes its colors: a color the file had as a theme color
   * (TemplateArt.colors) as that theme color again, with its changes, while the theme written is
   * the file's and the theme color still comes to that color through the slide's color map;
   * every other color as srgbClr.
   */
  private themeColours(layout: LayoutId): ColourXml {
    const art = this.deck.master.art;
    if (!art?.theme || !art.colors) return srgbXml;
    const map = { ...USUAL_CLRMAP, ...(art.clrMap ?? {}), ...(art.layouts?.[layout]?.clrMap ?? {}) };
    const key = JSON.stringify(map);
    const had = this.clrMaps.get(key);
    if (had) return had;
    if (!this.themeSlots) {
      this.themeSlots = {};
      const doc = parseNoDoctype(art.theme.xml);
      const scheme = doc.getElementsByTagName('parsererror').length ? null : doc.getElementsByTagNameNS(NS.a, 'clrScheme')[0];
      for (const slot of Array.from(scheme?.children ?? [])) {
        const v = slot.firstElementChild;
        if (v) this.themeSlots[slot.localName] = themeSlotHex(v) ?? '';
      }
    }
    const slots = this.themeSlots;
    const kept = new Map<string, { scheme: string; mods: string }>();
    for (const [hex, c] of Object.entries(art.colors)) {
      const base = slots[map[c.scheme] ?? c.scheme];
      if (!base || !/^[0-9a-f]{6}$/i.test(base)) continue;
      const mods = c.mods ?? [];
      // (only while it still comes to the color it stands for)
      if (applyColorMods(base, mods.map(([n, v]) => ({ localName: n, getAttribute: () => v || null }))) !== hex.toLowerCase()) continue;
      kept.set(hex6(hex), { scheme: xmlAttr(c.scheme), mods: mods.map(([n, v]) => `<a:${n}${v ? ` val="${xmlAttr(v)}"` : ''}/>`).join('') });
    }
    const out: ColourXml = kept.size ? (color, inner = '') => {
      const k = kept.get(hex6(color));
      if (!k) return srgbXml(color, inner);
      return k.mods || inner ? `<a:schemeClr val="${k.scheme}">${k.mods}${inner}</a:schemeClr>` : `<a:schemeClr val="${k.scheme}"/>`;
    } : srgbXml;
    this.clrMaps.set(key, out);
    return out;
  }

  /** The colors the theme colors in a slide's XML come to, by the name each is used by, or none: choosing other ones in PowerPoint changes only the theme's part. */
  private themeUsed(xml: string, layout: LayoutId): Record<string, string> | undefined {
    const art = this.deck.master.art, slots = this.themeSlots, out: Record<string, string> = {};
    if (!art?.theme || !slots) return undefined;
    const map: Record<string, string> = { ...USUAL_CLRMAP, ...(art.clrMap ?? {}), ...(art.layouts?.[layout]?.clrMap ?? {}) };
    for (const [, name] of xml.matchAll(/<a:schemeClr val="(\w+)"/g)) { const hex = slots[map[name] ?? name]; if (hex) out[name] = hex.toLowerCase(); }
    return Object.keys(out).length ? out : undefined;
  }

  /** The slide's placeholders' places among the layout's (1 is the first), whatever order they are written in. */
  private phAt = new Map<Caption, number>();

  constructor(private deck: DeckData, private opts: PptxOptions) {
    this.measure = opts.measure ?? arialMeasure;
    for (const [mime, ext] of Object.entries(MIME_EXT)) this.pkg.defaultType(ext, mime);
  }

  /** The pictures of the backgrounds written, by their relationship ids (for a keyframe slide's settings print). */
  private bgPictures = new Map<string, Uint8Array>();
  /** The file each picture's relationship (its part and id) names, and each file's print, for the prints of a canvas slide's pictures. */
  private mediaOf = new Map<string, string>();
  private mediaPrints = new Map<string, string>();

  /**
   * A picture file in ppt/media (`ext` the extension it came with, `mime` its type when known);
   * returns its relationship id from `from`, by `type` (an image's, unless given).
   */
  private addMedia(from: string, bytes: Uint8Array, ext: string, mime?: string, type: string = REL.image): string {
    // (placed by the one table, picture-parts.ts: a kind PowerPoint's usual list lacks (#701) keeps its
    // own extension, typed by an override of its own, so it can't retype the file's other parts)
    const place = picturePart(mime, ext, bytes) ?? { ext: 'img', type: 'application/octet-stream', byDefault: false };
    bytes = asPictureFile(place.type, bytes);
    // (the same bytes typed differently are two parts, each with its own type)
    const key = `${place.ext}|${place.type}`;
    let path = this.mediaFiles.find(bytes, key);
    if (!path) {
      path = `ppt/media/image${++this.media}.${place.ext}`;
      this.pkg.addPicture(path, bytes, place);
      this.mediaFiles.note(bytes, key, path);
      this.mediaPrints.set(path, bytesHash(bytes));
    }
    const id = this.pkg.relate(from, type, fromPpt(from, path));
    this.mediaOf.set(`${from} ${id}`, path);
    return id;
  }

  /** The CDX made so far in this save, by a fingerprint of the CDXML it came from (drawingJob), with the notes it gave. */
  private cdxOfCdxml = new RepeatCache<{ cdx: Uint8Array; notes: string[] }>((m) => m.cdx.length);
  /** The pictures drawn so far in this save, by a fingerprint of the CDXML of the drawing and what was asked for (drawingJob). */
  private pictureOfCdxml = new RepeatCache<DrawingPicture>((p) => p.png.length + p.svg.length + (p.emf?.length ?? 0));

  /** Said once (in `notes`) when a picture can't be made for the file and is left out; the rest of the deck is saved. */
  private pictureLost(note = PICTURE_LOST_NOTE): void {
    if (this.opts.notes && !this.opts.notes.includes(note)) this.opts.notes.push(note);
  }

  /** A picture from the writer's own `picture` option; null when the option has nothing to show, and undefined when it throws (never an aborted save); the caller says so. */
  private async drawn(...args: Parameters<PptxOptions['picture']>): Promise<Awaited<ReturnType<PptxOptions['picture']>> | undefined> {
    try {
      return this.noted(await this.opts.picture(...args));
    } catch {
      return undefined;
    }
  }

  /** A drawn picture, its note (if any) said once in `notes`, each time it is used (a picture kept from before says it again, once). */
  private noted<T extends DrawingPicture | null | undefined>(pic: T): T {
    if (pic?.note) this.pictureLost(pic.note);
    return pic;
  }

  /** `drawn`, kept for `key` while it gives a picture (null: not kept, drawn each time). */
  private async drawnOnce(key: string | null, ...args: Parameters<PptxOptions['picture']>): Promise<Awaited<ReturnType<PptxOptions['picture']>> | undefined> {
    try {
      return this.noted(await this.pictureOfCdxml.get(key, () => this.opts.picture(...args)));
    } catch {
      return undefined;
    }
  }

  /** A background as PowerPoint's own (p:bg), its picture (if any) in the package. */
  private async background(from: string, bg: Background): Promise<string> {
    let blip: BlipIds | null = null;
    if (bg.kind === 'picture') {
      try {
        const pic = await uprightPicture(fromDataUrl(bg.src), this.opts.svgToPng);
        const { mime } = pic, bytes = asPictureFile(mime, pic.bytes);
        const ext = brokenBitmap(mime, bytes) ? null : mediaExt(pic);
        if (ext === 'svg') {
          // PowerPoint shows the SVG; older programs the PNG beside it
          const k = Math.min(4, 3000 / Math.max(1, bg.px.w, bg.px.h));
          const png = await this.opts.svgToPng(new TextDecoder().decode(bytes), Math.max(1, Math.round(bg.px.w * k)), Math.max(1, Math.round(bg.px.h * k)));
          blip = { id: this.addMedia(from, png, 'png'), svg: this.addMedia(from, bytes, 'svg') };
          this.bgPictures.set(blip.id, png);
        } else if (ext) {
          blip = { id: this.addMedia(from, bytes, ext, mime), svg: null };
          this.bgPictures.set(blip.id, bytes);
        } else this.pictureLost();
      } catch { this.pictureLost(); /* a picture that can't be read or drawn: a white background, said so */ }
    }
    return bgXml(bg, this.deck.size.w, this.deck.size.h, blip);
  }

  /** A set of tags in ppt/tags; returns its relationship id from `from`. */
  private addTags(from: string, tags: Record<string, string>): string {
    const path = `ppt/tags/tag${++this.tags}.xml`;
    // (long values in pieces PowerPoint keeps whole)
    const list = Object.entries(tags).flatMap(([k, v]) => tagPieces(k, v)).map(([k, v]) => `<p:tag name="${xml(k)}" val="${xmlAttr(v)}"/>`).join('');
    this.pkg.add(path, `${HEAD}<p:tagLst ${XMLNS}>${list}</p:tagLst>`, CT.tags);
    return this.pkg.relate(from, REL.tags, fromPpt(from, path));
  }

  /**
   * A link as PowerPoint's: web pages, e-mail and files through a relationship, a slide as a
   * jump to that slide's part, and first/last/next/previous as PowerPoint's show jumps.
   */
  private hlink: LinkXml = (link) => {
    const from = this.curPath;
    if (!from) return '';
    const jumps: Record<string, string> = { '#first': 'firstslide', '#last': 'lastslide', '#next': 'nextslide', '#prev': 'previousslide', '#return': 'lastslideviewed', '#end': 'endshow' }, jump = Object.hasOwn(jumps, link) ? jumps[link] : undefined;
    if (jump) return `<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=${jump}"/>`;
    const id = slideOfLink(link);
    if (id !== null) {
      const i = this.deck.slides.findIndex((s) => s.id === id);
      // (from the part it is in: a slide, or a layout or master)
      return i < 0 ? '' : `<a:hlinkClick r:id="${this.pkg.relate(from, REL.slide, relativeTarget(from, `ppt/slides/slide${i + 1}.xml`))}" action="ppaction://hlinksldjump"/>`;
    }
    if (link.startsWith('#')) return '';
    return `<a:hlinkClick r:id="${this.pkg.relate(from, REL.hyperlink, officeTarget(link), true)}"/>`;
  };

  async build(): Promise<Uint8Array> {
    const { pkg, deck } = this;
    const n = deck.slides.length;
    // (a notes master too when notes pages have a look of their own, and a handout master for handouts')
    const hasNotes = deck.slides.some(hasNotesPage) || !!deck.master.notesHF || !!deck.master.notesPage || !!deck.master.notesMasterShapes?.length;
    const hasHandout = !!deck.master.handout || !!deck.master.notesHF || !!deck.master.handoutMasterShapes?.length;
    pkg.add('ppt/presentation.xml', '', CT.presentation); // filled in below, once the ids are known
    pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
    pkg.relate('', REL.coreProps, 'docProps/core.xml');
    pkg.relate('', REL.extendedProps, 'docProps/app.xml');
    // the deck's properties (File > Info) as the file had them, brought up to date; a new deck is titled by its name
    pkg.add('docProps/core.xml', corePropsXml(deck.kept?.docProps, { fresh: { title: this.opts.title ?? 'Slides', revision: '1' } }), CT.core);
    const format = deck.size.w === 960 && deck.size.h === 540 ? 'Widescreen' : deck.size.w === 720 && deck.size.h === 540 ? 'On-screen Show (4:3)' : 'Custom';
    pkg.add('docProps/app.xml', appPropsXml(deck.kept?.docProps, `<PresentationFormat>${format}</PresentationFormat><Slides>${n}</Slides><Notes>${deck.slides.filter(hasNotesPage).length}</Notes><HiddenSlides>${deck.slides.filter((s) => s.hidden).length}</HiddenSlides>`), CT.app);

    const P = 'ppt/presentation.xml';
    const masterRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
    // a PowerPoint template's own theme (its artwork's colors and styles refer to it), else ours
    const keptTheme = deck.master.art?.theme ? this.keptTheme(deck.master) : null;
    // (a deck whose theme may be the person's own with a former built-in name, Oxford, keeps that name in the file: the name saved stays the name it was)
    const themeName = (deck.master.templateCustom === undefined && deck.master.formerTemplate) || templateName(deck.master.template, deck.master.templateCustom) || 'Chemweave';
    pkg.add('ppt/theme/theme1.xml', keptTheme ?? theme(deck.master, themeName), CT.theme);
    if (keptTheme) this.artIds.theme = true;
    pkg.relate('ppt/slideMasters/slideMaster1.xml', REL.theme, '../theme/theme1.xml');
    // layouts first, so the master can list them
    const layoutRels: string[] = [];
    const layouts = deckLayouts(deck.master);
    // slides with their own copies of the layout items (Unlock Layout Items) use a copy of their
    // layout without them, after the others (read back by the slides' layout tags, not as layouts)
    const unlocked = layouts.filter((l) => deck.slides.some((s) => s.ownItems && s.layout === l.id && hasItems(deck.master, l.id)));
    const variant = new Map<LayoutId, number>();
    for (const [i, l] of [...layouts, ...unlocked].entries()) {
      const path = `ppt/slideLayouts/slideLayout${i + 1}.xml`;
      if (i >= layouts.length) variant.set(l.id, i);
      pkg.add(path, await this.layout(path, l, i >= layouts.length), CT.layout);
      pkg.relate(path, REL.slideMaster, '../slideMasters/slideMaster1.xml');
      layoutRels.push(pkg.relate('ppt/slideMasters/slideMaster1.xml', REL.slideLayout, `../slideLayouts/slideLayout${i + 1}.xml`));
    }
    pkg.add('ppt/slideMasters/slideMaster1.xml', await this.master(layoutRels), CT.master);

    let notesMasterRel = '';
    if (hasNotes) {
      notesMasterRel = pkg.relate(P, REL.notesMaster, 'notesMasters/notesMaster1.xml');
      pkg.add('ppt/theme/theme2.xml', this.notesTheme(deck.master.notesTheme, 'ppt/theme/theme2.xml') ?? theme(deck.master, 'Notes'), CT.theme);
      pkg.relate('ppt/notesMasters/notesMaster1.xml', REL.theme, '../theme/theme2.xml');
      const path = 'ppt/notesMasters/notesMaster1.xml';
      const art = this.notesShapesXml(path, deck.master.notesMasterShapes, 8);
      pkg.add(path, notesMasterXml(deck.master, deck.size, HEAD, XMLNS, GROUP, lang).replace('</p:spTree>', () => art + '</p:spTree>'), CT.notesMaster);
    }
    let handoutRel = '';
    if (hasHandout) {
      handoutRel = pkg.relate(P, REL.handoutMaster, 'handoutMasters/handoutMaster1.xml');
      pkg.add('ppt/theme/theme3.xml', this.notesTheme(deck.master.handoutTheme, 'ppt/theme/theme3.xml') ?? theme(deck.master, 'Handout'), CT.theme);
      pkg.relate('ppt/handoutMasters/handoutMaster1.xml', REL.theme, '../theme/theme3.xml');
      const path = 'ppt/handoutMasters/handoutMaster1.xml';
      const art = this.notesShapesXml(path, deck.master.handoutMasterShapes, 6);
      pkg.add(path, handoutMasterXml(deck.master, deck.size, HEAD, XMLNS, GROUP, lang).replace('</p:spTree>', () => art + '</p:spTree>'), CT.handoutMaster);
    }
    const slideRels: string[] = [];
    const cmts = writeSlideComments(deck.slides.map((s) => s.comments));
    if (cmts.authors) {
      pkg.add('ppt/commentAuthors.xml', cmts.authors, COMMENT_CT.authors);
      pkg.relate(P, COMMENT_REL.authors, 'commentAuthors.xml');
    }
    for (let i = 0; i < n; i++) {
      const path = `ppt/slides/slide${i + 1}.xml`;
      slideRels.push(pkg.relate(P, REL.slide, `slides/slide${i + 1}.xml`));
      const s = deck.slides[i];
      const lay = (s.ownItems ? variant.get(s.layout) : undefined) ?? Math.max(0, layouts.findIndex((l) => l.id === s.layout));
      pkg.relate(path, REL.slideLayout, `../slideLayouts/slideLayout${lay + 1}.xml`);
      pkg.add(path, await this.slide(path, i), CT.slide);
      const cm = cmts.slides[i];
      if (cm) {
        pkg.add(`ppt/comments/comment${i + 1}.xml`, cm, COMMENT_CT.comments);
        pkg.relate(path, COMMENT_REL.comments, `../comments/comment${i + 1}.xml`);
      }
      if (hasNotesPage(s)) {
        const np = `ppt/notesSlides/notesSlide${i + 1}.xml`;
        pkg.add(np, this.notesSlide(s.notes, np, s.notesKept, s.notesLook), CT.notes);
        pkg.relate(np, REL.notesMaster, '../notesMasters/notesMaster1.xml');
        pkg.relate(np, REL.slide, `../slides/slide${i + 1}.xml`);
        pkg.relate(path, REL.notesSlide, `../notesSlides/notesSlide${i + 1}.xml`);
      }
    }
    pkg.add('ppt/presProps.xml', `${HEAD}<p:presentationPr ${XMLNS}>${printPrXml(deck.settings?.print)}${showPrXml(deck.settings?.show, deck.settings?.customShows ?? [])}</p:presentationPr>`, CT.presProps);
    pkg.relate(P, REL.presProps, 'presProps.xml');
    // the guides and grid, where PowerPoint keeps them
    pkg.add('ppt/viewProps.xml', `${HEAD}${viewPropsXml(deck.settings?.view, XMLNS)}`, CT.viewProps);
    pkg.relate(P, REL.viewProps, 'viewProps.xml');
    pkg.add('ppt/tableStyles.xml', `${HEAD}<a:tblStyleLst xmlns:a="${NS.a}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`, CT.tableStyles);
    pkg.relate(P, REL.tableStyles, 'tableStyles.xml');
    pkg.relate(P, REL.theme, 'theme/theme1.xml');
    const masterTags = this.addTags(P, { [TAG.master]: JSON.stringify(masterSettings(deck.master, this.artIds)), ...(deck.design ? { [TAG.design]: '1' } : {}), ...(deck.settings?.refs?.list.length ? { [TAG.refs]: JSON.stringify(deck.settings.refs) } : {}) });
    const { w, h } = deck.size;
    // the free fonts the slides use go inside the file, so they look the same where they aren't installed
    const embed = await facesToEmbed(pkg.xmlTexts(), this.opts.fonts);
    let fontList = '';
    if (embed.length) {
      pkg.defaultType('fntdata', 'application/x-fontdata');
      let n = 0;
      fontList = '<p:embeddedFontLst>' + embed.map(({ family, faces }) => {
        const ids = new Map<string, string>();
        for (const f of faces) {
          const name = `fonts/font${++n}.fntdata`;
          pkg.add(`ppt/${name}`, toEot(f.data));
          ids.set(f.bold ? (f.italic ? 'boldItalic' : 'bold') : f.italic ? 'italic' : 'regular', pkg.relate(P, REL.font, name));
        }
        const kinds = ['regular', 'bold', 'italic', 'boldItalic'].filter((k) => ids.has(k));
        return `<p:embeddedFont><p:font typeface="${xml(family)}" charset="0"/>${kinds.map((k) => `<p:${k} r:id="${ids.get(k)}"/>`).join('')}</p:embeddedFont>`;
      }).join('') + '</p:embeddedFontLst>';
    }
    const first = firstSlideNumber(deck.settings);
    pkg.add(P, `${HEAD}<p:presentation ${XMLNS} ${first !== 1 ? `firstSlideNum="${first}" ` : ''}saveSubsetFonts="1"${embed.length ? ' embedTrueTypeFonts="1"' : ''}>` +
      `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterRel}"/></p:sldMasterIdLst>` +
      (hasNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="${notesMasterRel}"/></p:notesMasterIdLst>` : '') +
      (hasHandout ? `<p:handoutMasterIdLst><p:handoutMasterId r:id="${handoutRel}"/></p:handoutMasterIdLst>` : '') +
      `<p:sldIdLst>${slideRels.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst>` +
      `<p:sldSz ${sizeEmu(deck.size, w, h)}${sizeType(deck.size)}/>` +
      (deck.master.notesPage?.landscape ? `<p:notesSz cx="9144000" cy="6858000"/>` : `<p:notesSz cx="6858000" cy="9144000"/>`) + fontList +
      custShowsXml(deck.settings?.customShows ?? [], (sid) => slideRels[deck.slides.findIndex((x) => x.id === sid)], xml) +
      `<p:custDataLst><p:tags r:id="${masterTags}"/></p:custDataLst>` +
      `<p:defaultTextStyle>${defaultLevels(this.deck.master)}</p:defaultTextStyle>` +
      // (the guides, also where PowerPoint 2013 and later look for them)
      sectionsXml(deck.sections, n, slideGuidesExt(deck.settings?.view)) +
      `</p:presentation>`, CT.presentation);
    writeKeptParts(pkg, deck.kept, { main: P, firstItem: 1 });
    return pkg.build();
  }

  // ---------------------------------------------------------------- master and layouts

  private async master(layoutRels: string[]): Promise<string> {
    const m = this.deck.master;
    const size = this.deck.size;
    // the master's own title and text boxes (Slide Master view), Title and Content's as they come
    const boxes = masterBoxes(m), frames = boxes.map((b) => boxFrame(b, size));
    const d = decorFrames(size, m);
    const P = 'ppt/slideMasters/slideMaster1.xml';
    const logo = m.logo && d.logo ? await this.picture(P, m.logo.src, d.logo, 'Logo', 90, null) : '';
    const tree = [
      await this.items(P, m.items, 'title-content'),
      phShape(2, 'Title Placeholder 1', '<p:ph type="title"/>', frames[0], 'Click to edit Master title style', boxes[0].lst, boxes[0].vert),
      phShape(3, 'Text Placeholder 2', '<p:ph type="body" idx="1"/>', frames[1], 'Click to edit Master text styles', boxes[1].lst, boxes[1].vert),
      footerShape(4, 'Footer Placeholder 3', '<p:ph type="ftr" sz="quarter" idx="3"/>', d.footer, m, ''),
      footerShape(5, 'Slide Number Placeholder 4', '<p:ph type="sldNum" sz="quarter" idx="4"/>', d.number, m, '‹#›'),
      footerShape(6, 'Date Placeholder 5', '<p:ph type="dt" sz="half" idx="2"/>', d.date, m, dateText(m)),
      logo,
    ].join('');
    const bg = await this.background(P, m.fill ?? { kind: 'solid', color: m.background });
    // a PowerPoint template's artwork behind everything, as its master had it
    const art = m.art?.master ? this.artXml(P, m.art.master, (this.artIds.master = [])) : '';
    const map = { ...USUAL_CLRMAP, ...(m.art?.clrMap ?? {}) };
    return `${HEAD}<p:sldMaster ${XMLNS}><p:cSld>${bg}` +
      `<p:spTree>${GROUP}${art}${tree}</p:spTree></p:cSld>` +
      `<p:clrMap ${Object.entries(map).map(([k, v]) => `${k}="${xmlAttr(v)}"`).join(' ')}/>` +
      `<p:sldLayoutIdLst>${layoutRels.map((r, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${r}"/>`).join('')}</p:sldLayoutIdLst>` +
      `<p:txStyles><p:titleStyle>${titleLevel(m)}</p:titleStyle><p:bodyStyle>${bodyLevels(m)}</p:bodyStyle><p:otherStyle>${defaultLevels(m)}</p:otherStyle></p:txStyles>` +
      `</p:sldMaster>`;
  }

  /** A layout's part; `unlocked`: the copy for slides with their own layout items (none on it, nor the master's). */
  private async layout(path: string, def: LayoutDef, unlocked = false): Promise<string> {
    const { id } = def;
    const name = unlocked ? `${def.name} (Unlocked Items)` : def.name;
    const size = this.deck.size;
    const m = this.deck.master;
    const frames = layoutFrames(id, size, m);
    const phs = layoutPh(def);
    let other = 0;
    const d = decorFrames(size, m);
    const c = slideColours(m, id);
    // a title slide with its own colours: they go in its layout's text styles and background
    const own = titleLook(m, id) && !!m.titleSlide;
    const fill = (col: string) => own ? `<a:solidFill><a:srgbClr val="${hex6(col)}"/></a:solidFill>` : '';
    // the template's shapes first, behind the placeholders
    const decor = decorShapes(size, m, id);
    const first = frames.length + 4;
    const shapes = decor.map((sh, k) => decorXml(sh, first + k));
    pushAll(shapes, frames.map((f, i) => {
      const prompt = f.ph === 'title' ? 'Click to edit Master title style' : f.ph === 'subtitle' ? 'Click to edit Master subtitle style' : 'Click to edit Master text styles';
      const algn = algnOf(f.justify), usual = algnOf(masterBoxes(m)[f.ph === 'title' ? 0 : 1].justify);
      // (its own look from Slide Master view, over the master's)
      const look = def.fmt?.[f.ph];
      const asRead = !own && def.boxes[i]?.lst !== undefined && sameData(look, def.fmtRead?.[f.ph]);
      // (a PowerPoint layout's own text styles for the placeholder, as it had them while its look is as read)
      const lst = asRead ? withAlgn(def.boxes[i].lst!, algn, usual) : look ? lvl1Xml({
        ...(f.ph === 'subtitle' ? { algn, bullet: 'none' as const, size: m.subtitleSize } : f.ph === 'title' || algn !== usual ? { algn } : {}),
        ...(own ? { color: f.ph === 'title' ? c.titleColor : c.textColor } : {}),
        ...look,
      }) : f.ph === 'subtitle'
        ? `<a:lvl1pPr marL="0" indent="0" algn="${algn}"><a:buNone/><a:defRPr sz="${szOf(m.subtitleSize)}">${fill(c.textColor)}</a:defRPr></a:lvl1pPr>`
        : f.ph === 'title' ? `<a:lvl1pPr algn="${algn}"><a:defRPr>${fill(c.titleColor)}</a:defRPr></a:lvl1pPr>` : withAlgn('', algn, usual);
      return phShape(i + 2, `${f.ph === 'title' ? 'Title' : f.ph === 'subtitle' ? 'Subtitle' : def.boxes[i]?.pptType === 'body' ? 'Text Placeholder' : 'Content Placeholder'} ${i + 1}`, f.ph === 'title' ? phs.title! : phs.bodies[other++],
        f, prompt, lst, def.boxes[i]?.vert);
    }));
    const fm = { ...m, footerColor: c.footerColor };
    shapes.push(footerShape(frames.length + 2, `Footer Placeholder ${frames.length + 1}`, '<p:ph type="ftr" sz="quarter" idx="11"/>', d.footer, fm, ''));
    shapes.push(footerShape(frames.length + 3, `Slide Number Placeholder ${frames.length + 2}`, '<p:ph type="sldNum" sz="quarter" idx="12"/>', d.number, fm, '‹#›'));
    shapes.push(footerShape(first + decor.length, `Date Placeholder ${frames.length + 3}`, '<p:ph type="dt" sz="half" idx="10"/>', d.date, fm, dateText(m)));
    // its picture placeholders (Picture with Caption's picture)
    (def.pics ?? []).forEach((p, j) => shapes.push(picPhShape(first + decor.length + 1 + j, `Picture Placeholder ${frames.length + 4 + j}`, phs.pics[j],
      { x1: p.x * size.w, y1: p.y * size.h, x2: (p.x + p.w) * size.w, y2: (p.y + p.h) * size.h }, p.lst ?? '')));
    // a title slide's own background goes on its layout
    const ownBg = slideBackground(m, id), base: Background = m.fill ?? { kind: 'solid', color: m.background };
    const bg = own && !sameBackground(ownBg, base) ? await this.background(path, ownBg) : '';
    // a PowerPoint template's artwork for this layout behind everything, and whether it hides the master's
    const layer = m.art?.layouts?.[id];
    // (only the main copy's art ids are recorded: the unlocked copy's would replace them, and the
    // reader finds the artwork by the main layout's ids: #703)
    const art = layer?.xml.length ? this.artXml(path, layer, unlocked ? [] : ((this.artIds.layouts ??= {})[id] = [])) : '';
    const map = layer?.clrMap ? `<a:overrideClrMapping ${Object.entries({ ...USUAL_CLRMAP, ...(m.art?.clrMap ?? {}), ...layer.clrMap }).map(([k, v]) => `${k}="${xmlAttr(v)}"`).join(' ')}/>` : '<a:masterClrMapping/>';
    // what is drawn on the layout itself, behind its placeholders (after the template's shapes)
    const items = unlocked ? '' : await this.items(path, def.items, id);
    shapes.splice(decor.length, 0, items);
    // the unlocked copy hides the master's shapes (its items are on the slides), so it has the master's artwork and logo itself
    let masterArt = '';
    const hideMaster = !!layer?.hideMaster || (unlocked && !!m.items);
    if (unlocked && m.items && !layer?.hideMaster) {
      masterArt = m.art?.master ? this.artXml(path, m.art.master, []) : '';
      if (m.logo && d.logo) shapes.push(await this.picture(path, m.logo.src, d.logo, 'Logo', 90, null));
    }
    return `${HEAD}<p:sldLayout ${XMLNS} type="${layoutType(def)}" preserve="1"${hideMaster ? ' showMasterSp="0"' : ''}><p:cSld name="${xml(name)}">${bg}<p:spTree>${GROUP}${masterArt}${art}${shapes.join('')}</p:spTree></p:cSld>` +
      `<p:clrMapOvr>${map}</p:clrMapOvr></p:sldLayout>`;
  }

  /**
   * What is drawn on the master or a layout itself (Slide Master view) as PowerPoint shapes in its
   * part, behind its placeholders: shapes, text and pictures as on a slide, structures as pictures.
   * (Read back from the master's settings, so they are not taken for a template's artwork.)
   */
  private async items(path: string, items: Contents | undefined, layout: LayoutId): Promise<string> {
    if (!items) return '';
    const d = new Doc();
    d.style = { ...this.deck.master.drawing };
    d.textStyles = textStyles(this.deck.master, layout);
    d.restoreContents(items);
    return this.slide(path, -1, { doc: d, layout, firstId: 500 });
  }

  /** Which shapes on the master and layouts are the template's artwork (by the ids written), for reading the file back. */
  private artIds: ArtIds = {};
  /** Shape ids for the template's artwork: clear of the master's and layouts' own. */
  private artId = 1000;

  /**
   * A master's or layout's artwork as the template had it: its pictures and links related from
   * `path` again, its shapes given ids of their own (connectors still naming the shapes they join),
   * scaled in a group when the deck's slide size has changed since. The ids written go in `ids`.
   */
  private artXml(path: string, layer: { xml: string[]; rels: KeptRel[] }, ids: number[]): string {
    const art = this.deck.master.art!;
    const rid = layer.rels.map((r) => this.keptRel(path, r));
    const renumber = new Map<string, number>();
    const pieces = layer.xml.map((x) => {
      let first = -1;
      const out = fillRels(x, (n) => rid[n] ?? '')
        .replace(/(<(?:[\w-]+:)?cNvPr\b[^>]*?\sid=")(\d+)(")/g, (_all, a: string, old: string, b: string) => {
          const id = this.artId++;
          renumber.set(old, id);
          if (first < 0) first = id;
          return `${a}${id}${b}`;
        });
      return { out, first };
    }).map(({ out, first }) => {
      if (first >= 0) ids.push(first);
      // connectors glued to the template's own shapes still name them
      return out.replace(/(<(?:[\w-]+:)?(?:stCxn|endCxn)\b[^>]*?\sid=")(\d+)(")/g, (all, a: string, old: string, b: string) => (renumber.has(old) ? `${a}${renumber.get(old)}${b}` : all));
    });
    const body = pieces.join('');
    const { w, h } = this.deck.size;
    if (Math.abs(art.size.w - w) < 0.01 && Math.abs(art.size.h - h) < 0.01) return body;
    // made for another slide size: scaled to this one, as PowerPoint scales a master
    const gid = this.artId++;
    ids.splice(0, ids.length, gid);
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${gid}" name="Template Artwork"/><p:cNvGrpSpPr/><p:nvPr userDrawn="1"/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/><a:chOff x="0" y="0"/><a:chExt cx="${emu(art.size.w)}" cy="${emu(art.size.h)}"/></a:xfrm></p:grpSpPr>${body}</p:grpSp>`;
  }

  /** The template's theme, with the master's fonts (changed here, perhaps) as its title and body fonts. */
  private keptTheme(m: Master): string | null {
    const t = m.art!.theme!;
    const doc = parseNoDoctype(t.xml);
    if (doc.getElementsByTagName('parsererror').length) return null;
    const fonts = Array.from(doc.getElementsByTagNameNS(NS.a, 'fontScheme'))[0];
    for (const [which, face] of [['majorFont', m.titleFont], ['minorFont', m.bodyFont]] as const) {
      const latin = Array.from(fonts?.getElementsByTagNameNS(NS.a, which) ?? [])[0]?.getElementsByTagNameNS(NS.a, 'latin')[0];
      if (!latin || latin.getAttribute('typeface') === face) continue;
      latin.setAttribute('typeface', face);
      latin.removeAttribute('panose');
    }
    const from = 'ppt/theme/theme1.xml';
    const rid = t.rels.map((r) => this.keptRel(from, r));
    return HEAD + fillRels(new XMLSerializer().serializeToString(doc.documentElement), (n) => rid[n] ?? '');
  }

  /** The Notes or Handout Master's own theme as the file had it, which the colors of what is drawn on it are from; null for none, or one that can't be read. */
  private notesTheme(t: KeptXmlPart | undefined, path: string): string | null {
    if (!t) return null;
    const doc = parseNoDoctype(t.xml);
    if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'theme') return null;
    const rid = t.rels.map((r) => this.keptRel(path, r));
    return HEAD + fillRels(new XMLSerializer().serializeToString(doc.documentElement), (n) => rid[n] ?? '');
  }

  /** A kept part's relationship made again from `from`: its picture in ppt/media, or its link. */
  private keptRel(from: string, rel: KeptRel): string {
    if (rel.external) return this.pkg.relate(from, rel.type, rel.target ?? '', true);
    try {
      const { mime, bytes, ext } = fromDataUrl(rel.data ?? '');
      return this.addMedia(from, bytes, rel.ext || ext || '', mime, rel.type);
    } catch {
      return '';
    }
  }

  // ---------------------------------------------------------------- slides

  private async slide(path: string, index: number, layer?: { doc: Doc; layout: LayoutId; firstId: number }): Promise<string> {
    // (a master's or layout's items: its shapes alone, ids from firstId)
    const s: DeckData['slides'][number] = layer ? { layout: layer.layout, doc: layer.doc, notes: '' } : this.deck.slides[index];
    const doc = s.doc;
    this.curPath = path;
    this.clr = this.themeColours(s.layout);
    this.curPics = layer ? [] : layoutPh(layoutDef(this.deck.master, s.layout)).pics;
    this.picsUsed = new Set();
    const parts = splitSlide(doc, this.measure);
    // (an SVG picture fill goes with a PNG of it for PowerPoint, made here before the shapes are written)
    for (const sh of doc.shapes.values()) {
      const src = sh.picFill?.src;
      if (src && !this.uprightFills.has(src) && srcTurn(src) > 1) {
        // (one that can't be read is left with its look's own fill, said so; one that can't be drawn upright goes in as it is)
        let pic: ReturnType<typeof fromDataUrl> | null = null;
        try { pic = fromDataUrl(src); } catch { this.pictureLost(); }
        if (pic) try { this.uprightFills.set(src, await uprightPicture(pic, this.opts.svgToPng)); } catch { /* as it is */ }
      }
      if (!src || this.svgFills.has(src) || !/^data:image\/svg\+xml[;,]/.test(src)) continue;
      try {
        const px = sh.picFill!.px ?? { w: Math.abs(sh.x2 - sh.x1), h: Math.abs(sh.y2 - sh.y1) };
        this.svgFills.set(src, await this.opts.svgToPng(new TextDecoder().decode(fromDataUrl(src).bytes), Math.max(1, Math.round(px.w)), Math.max(1, Math.round(px.h))));
      } catch {
        // (left with its look's own fill, said so: the picture is not in the file)
        this.pictureLost();
      }
    }
    const out: string[] = [];
    let id = layer?.firstId ?? 2;
    // which PowerPoint shapes each object went into, for the animations
    const spids = new Map<string, number[]>();
    // pictures that could not be written (their shapes are no part of a group)
    const lostPics = new Set<number>();
    // (shapes, lines and text so large or so far out that no length PowerPoint reads can be written
    // for them, as only a damaged file has: left out, and no part of a group either, so the group
    // round them is not written that large instead. Found before anything is written, because a
    // group's box is worked out while the things in it are still being written.)
    const tooLarge = new Set<number>(), tooLargeText = new Set<number>();
    for (const p of [...parts.pictures, ...parts.shapes]) {
      if (p.kind === 'picture') continue;
      const b = { x1: Math.min(p.x1, p.x2), y1: Math.min(p.y1, p.y2), x2: Math.max(p.x1, p.x2), y2: Math.max(p.y1, p.y2) };
      if (knownBox(b) && !fitsEmu(b)) tooLarge.add(p.id);
    }
    for (const c of parts.texts) {
      const at = paintedRect(doc, { kind: 'caption', ids: [c.id] });
      if (at && knownBox(at) && !fitsEmu(at)) tooLargeText.add(c.id);
    }
    for (const id of tooLarge) lostPics.add(id);
    if (tooLarge.size || tooLargeText.size) this.pictureLost(ITEM_TOO_LARGE_NOTE);
    const mark = (sel: Partial<Selection>, ...ids: number[]) => {
      const add = (k: string) => spids.set(k, [...(spids.get(k) ?? []), ...ids]);
      for (const a of sel.atoms ?? []) add(`atom ${a}`);
      for (const c of sel.captions ?? []) add(`caption ${c}`);
      for (const r of sel.arrows ?? []) add(`arrow ${r}`);
      for (const x of sel.shapes ?? []) add(`shape ${x}`);
    };
    const styles = textStyles(this.deck.master, s.layout);
    const phCount: Record<string, number> = {};
    // (a group with a placeholder in it: PowerPoint can't have that in a group)
    this.splitGroups = new Set(parts.texts.flatMap((c) => (c.ph && c.grp !== undefined ? [c.grp] : [])));
    this.onSlide = s.id ?? 0;
    this.pieces.clear();
    // the title first, so screen readers read it first (things are read in the order they are
    // stacked), unless it overlaps something it must stay in front of
    const title = parts.texts.find((c) => c.ph === 'title' && c.runs.some((r) => r.text.trim()));
    if (title && !titleOverlaps(doc, title, roughCaptionBox(title, styles.title?.size ?? 32))) {
      parts.texts.splice(parts.texts.indexOf(title), 1);
      if (!tooLargeText.has(title.id)) {
        mark({ captions: new Set([title.id]) }, id);
        out.push(this.text(path, title, id++, s.layout, styles, phCount, doc));
      }
    }
    // the other placeholders next, at the back: things put on the slide go in front of them, so in
    // PowerPoint a click on a picture over an empty one picks the picture (laptop bench
    // pp-compare-decks), and they are read straight after the title (office-alt-text: PowerPoint's
    // Check reading order). One with text over something stays in front of it, as on screen.
    // (each keeps the layout's placeholder it has in the order they are listed)
    this.phAt.clear();
    const seen = { ...phCount };
    for (const c of parts.texts) if (c.ph) { const k = c.ph === 'title' ? 'title' : 'body'; this.phAt.set(c, seen[k] = (seen[k] ?? 0) + 1); }
    // (an empty one with a filled box of its own size behind it, a PowerPoint placeholder with a fill, stays in front of
    // that box, so what is typed into it in PowerPoint shows)
    const empty = (c: Caption) => !c.runs.some((r) => r.text.trim()) && !boxedBehind(doc, c);
    const back = (c: Caption) => empty(c) || !titleOverlaps(doc, c, roughCaptionBox(c, (c.ph === 'title' ? styles.title?.size : c.ph === 'subtitle' ? styles.subtitle?.size : styles.body?.size) ?? 24));
    for (const c of parts.texts.filter((x) => x.ph && back(x))) {
      parts.texts.splice(parts.texts.indexOf(c), 1);
      if (tooLargeText.has(c.id)) continue;
      mark({ captions: new Set([c.id]) }, id);
      out.push(this.text(path, c, id++, s.layout, styles, phCount, doc));
    }
    // The rest in the order things are stacked on the slide, back to front. Until something has been
    // put in order (Format > Order, or a file from PowerPoint, whose shapes come in stacked as
    // PowerPoint had them) the usual layers hold: pictures and shapes at the back, as on screen,
    // then connectors, diagrams, tables, structures and text on top.
    const rank = stackRanks(doc);
    // (each with the group what it writes is in, if any)
    const jobs: SlideJob[] = [];
    const job = (r: number, run: () => Promise<void>, box: () => Rect | null, more: Pick<SlideJob, 'grp' | 'shape' | 'holds' | 'needs'> = {}) => jobs.push({ rank: r, run, box, ...more });
    const boxed = (kind: StackItem['kind'], itsId: number) => () => paintedRect(doc, { kind, ids: [itsId] });
    const videos: MediaTiming[] = [];
    // what names what on the slide, and the things so named that need a tag saying which they were (thingTag)
    const linksTag = slideLinks(doc);
    this.named = namedShapes(doc);
    // the PowerPoint id each shape went into, for the connectors stuck to them
    const spOf = new Map<number, number>();
    const site = (g: Glue | undefined) => { const sp = g ? spOf.get(g.shape) : undefined; const sh = g ? doc.shapes.get(g.shape) : undefined; return sp && sh ? connectionSite(sh, g!.port, sp) : null; };
    // a Summary Zoom's parts go in one frame, PowerPoint's, where the first of them is
    // (each part as a Slide Zoom of its own when one of their pictures can't go in the frame, so none is lost)
    this.stills.clear();
    const found = this.summaryParts(parts.pictures), parts0 = found?.every((z) => this.stillOf(z.p.src!, true)) ? found : null;
    const zoomed = parts0 ? await Promise.all(parts0.map((z) => this.drawnStill(z.p))) : [];
    let summary = parts0 && zoomed.every((s) => this.stillOf(s.poster)) ? parts0 : null;
    // pictures and shapes in their order front to back (the Selection Pane's), back first
    shapeOrder([...parts.pictures, ...parts.shapes]).forEach((p, k) => job(rank ? rank.of('shape', p.id) : 1e6 + k, async () => {
      if (summary?.some((x) => x.p === p)) {
        if (p !== summary[0].p) return;
        const z = await this.summaryZoomXml(path, summary, zoomed, id);
        if (z) { mark({ shapes: new Set(summary.map((x) => x.p.id)) }, id); out.push(z); id++; return; }
        // (it couldn't be written: each part is written by itself, the others in their turn)
        summary = null;
      }
      const sid0 = id;
      mark({ shapes: new Set([p.id]) }, id);
      const box = { x1: Math.min(p.x1, p.x2), y1: Math.min(p.y1, p.y2), x2: Math.max(p.x1, p.x2), y2: Math.max(p.y1, p.y2) };
      // (a shape or line as large as a damaged file can make one, said above: left out, as a picture
      // that large is, so that the file is not one PowerPoint can't open)
      if (tooLarge.has(p.id)) {
        id = sid0;
        const key = `shape ${p.id}`;
        const left = (spids.get(key) ?? []).filter((x) => x !== sid0);
        if (left.length) spids.set(key, left); else spids.delete(key);
        return;
      }
      if (p.kind !== 'picture') {
        spOf.set(p.id, id);
        out.push(p.kind === 'geo' ? this.geo(path, p, id++, doc, styles.body?.size ?? doc.style.captionSize) : this.plainShape(path, p, id++, doc.style.lineWidth));
        return;
      }
      // (a box whose width or height is no number, from a damaged file: no length PowerPoint reads can be written
      // for it, so the picture, video or object is left out and said so, as one whose bytes can't be read is)
      if (!p.chart && !p.math && (p.src || p.video || p.embed) && !fitsEmu(box)) {
        this.pictureLost();
        // (as for one whose bytes can't be read: no shape is there, so its group is drawn round what is left of
        // it, no animation aims at it, and its number is free for the next shape)
        id = sid0;
        lostPics.add(p.id);
        const key = `shape ${p.id}`;
        const left = (spids.get(key) ?? []).filter((x) => x !== sid0);
        if (left.length) spids.set(key, left); else spids.delete(key);
        return;
      }
      if (p.chart) { out.push(await this.chart(path, p.chart, box, id++, p.src, p.alt, p.name, p.hidden, p)); return; }
      // (PowerPoint can't crop an equation: a cropped one goes in as its picture, cropped, as it is drawn here)
      if (p.math && !p.crop) { out.push(await this.equation(path, p, box, id++)); return; }
      if (p.zoom && p.link) { const z = await this.zoomXml(path, p, await this.drawnStill(p), box, id); if (z) { out.push(z); id++; return; } }
      const still = p.video ? await this.rasterPoster(p.src!, box) : null;
      const v = p.video && still ? this.video(path, p.video, still.poster, box, id, p, still.svg) : '';
      if (v) { if (still!.flat) this.pictureLost(PICTURE_STANDIN_FLAT_NOTE); videos.push({ spid: id, media: p.video! }); out.push(v); id++; return; }
      // (an object whose own data can't be read goes in as the picture it shows, said so once that is written;
      // one whose picture can't be written either is left out, said so)
      let objectLost = false;
      if (p.embed) { const o = await this.embeddedObject(path, p, box, id); if (o === null) objectLost = true; else if (o) { out.push(o); id++; return; } }
      const sid = id;
      // (a cropped equation: drawn in the middle of its whole box, as on screen, not stretched to it)
      const made = await this.picture(path, p.math && p.crop ? shapeMathPicture(p.math, this.measure, wholeSize(p)) : p.src!, box, p.name?.trim() || `Picture ${id - 1}`, id++, p.crop ?? null, p.look, p, p.math && p.crop ? p.alt?.trim() || mathText(p.math.tex) : p.alt);
      // (its sides hold connectors, as a rectangle's do)
      if (made) { spOf.set(p.id, sid); if (objectLost) this.pictureLost(OBJECT_LOST_NOTE); out.push(made); return; }
      if (objectLost) this.pictureLost();
      // (a picture that could not be written: no shape is there, so no animation aims at it, no empty slot is left in its
      // group, and its number is free for the next shape)
      id = sid;
      lostPics.add(p.id);
      const key = `shape ${p.id}`;
      const left = (spids.get(key) ?? []).filter((x) => x !== sid);
      if (left.length) spids.set(key, left); else spids.delete(key);
    // (a Summary Zoom's part is written with the others, where the first of them is: it stays where it is)
    }, summary?.some((x) => x.p === p) ? () => null : boxed('shape', p.id), { grp: p.grp, shape: p, holds: [p.id] }));
    // (a connector goes after the shapes it is stuck to, which give it their ids)
    parts.connectors.forEach((r, k) => job(rank ? Math.max(rank.of('arrow', r.id), maxOf([r.from, r.to].map((g) => (g ? rank.of('shape', g.shape) + 0.5 : -Infinity)))) : 2e6 + k, async () => {
      mark({ arrows: new Set([r.id]) }, id);
      out.push(this.connector(path, r, id++, doc.style.lineWidth, site, turnsIn(doc.shapes)));
    }, boxed('arrow', r.id), { grp: r.grp, needs: [r.from, r.to].flatMap((g) => (g ? [g.shape] : [])) }));
    // diagrams: a group each, which animates as one
    parts.diagrams.forEach((g, k) => job(rank ? Math.min(rank.of('shape', g.frame.id), minOf(g.shapes.map((x) => rank.of('shape', x.id)))) : 3e6 + k, async () => {
      const gid = id++;
      mark({ shapes: new Set([g.frame.id, ...g.shapes.map((x) => x.id)]), arrows: new Set(g.connectors.map((x) => x.id)) }, gid);
      const kids = [
        ...g.shapes.map((sh) => { spOf.set(sh.id, id); return this.geo(path, sh, id++, doc, styles.body?.size ?? doc.style.captionSize); }),
        ...g.connectors.map((r) => this.connector(path, r, id++, doc.style.lineWidth, site, turnsIn(doc.shapes))),
      ];
      const { id: _, x1: _a, y1: _b, x2: _c, y2: _d, frame: _f, ...look } = g.frame;
      const tag = this.addTags(path, { [TAG.diagram]: JSON.stringify({ v: 1, s: look }), ...this.apartTag(g.frame, gid) });
      out.push(groupXml(gid, `Diagram ${gid - 1}`, shapeBox(g.frame), kids.join(''), `<p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst>`));
    }, () => [...g.shapes.map((x) => paintedRect(doc, { kind: 'shape', ids: [x.id] })), ...g.connectors.map((x) => paintedRect(doc, { kind: 'arrow', ids: [x.id] }))].reduce<Rect>((box, x) => (x ? unionRect(box, x) : box), shapeBox(g.frame)), { grp: diagramGroup(g), holds: g.shapes.map((x) => x.id) }));
    parts.tables.forEach((tb, k) => job(rank ? rank.of('shape', tb.id) : 4e6 + k, async () => {
      const used: number[] = [];
      out.push(this.table(path, tb, () => { used.push(id); return id++; }, s.layout, styles, phCount, doc));
      mark({ shapes: new Set([tb.id]) }, ...used);
    }, boxed('shape', tb.id), { grp: tb.grp }));
    // structures and schemes: one picture each, split where something stacked between their
    // parts covers them (a box over one structure of a scheme and under the next)
    const drawings = rank ? splitStacked(doc, parts, rank) : parts.drawings.map((sel, k) => ({ sel, rank: 5e6 + k }));
    for (const d of drawings) job(d.rank, () => this.drawingJob(path, doc, d.sel, parts, s.anims, mark, out, () => id++, spids), () => selBox(doc, d.sel), { grp: selGroup(doc, d.sel) });
    // text on top
    parts.texts.forEach((c, k) => job(rank ? rank.of('caption', c.id) : 6e6 + k, async () => {
      // (text as large or as far out as a damaged file can make it: left out, as a shape is)
      if (tooLargeText.has(c.id)) return;
      mark({ captions: new Set([c.id]) }, id);
      out.push(this.text(path, c, id++, s.layout, styles, phCount, doc));
    }, boxed('caption', c.id), { grp: c.ph ? undefined : c.grp }));
    jobs.sort((a, b) => a.rank - b.rank);
    // (an animation plays a line of ink here, and an ink object there as a whole)
    const moves = new Set((s.anims ?? []).flatMap((a) => [a.target, a.trigger]).flatMap((x) => (x?.kind === 'shape' ? [x.id] : [])));
    const inks = s.part ? null : keptInksInOrder(jobs.map(({ shape: p }) => (p && !moves.has(p.id) && inkOnly(p) ? { geo: p.geo!, x: p.x1, y: p.y1, w: p.x2 - p.x1, h: p.y2 - p.y1, color: p.fillColor ?? p.color ?? '#000000', transparency: p.transparency ?? 0 } : null)));
    const list: SlideJob[] = [];
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i], ink = inks?.get(i);
      if (!ink || !ink.lines.every((k) => jobs[k].grp === j.grp)) { list.push(j); continue; }
      // an ink object of PowerPoint's, still as it was read: one thing, whatever its lines are among
      const lines = jobs.slice(i, i + ink.lines.length).map((x) => x.shape!);
      list.push({
        rank: j.rank, grp: j.grp, holds: lines.map((p) => p.id), box: () => selBox(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(lines.map((p) => p.id)) }),
        run: async () => {
          const own = id++;
          mark({ shapes: new Set(lines.map((p) => p.id)) }, own);
          out.push(inkPartXml(own, addInkPart(this.pkg, 'ppt', path, ink.ink), ink, this.inkTags(path, lines[0], own), lines.map((p) => this.geo(path, p, id++, doc, doc.style.captionSize)).join('')));
        },
      });
      i += ink.lines.length - 1;
    }
    // (groups with something animated in them are not written as one: PowerPoint animates a group only as a whole)
    const played = new Set((s.anims ?? []).map((a) => targetGroup(doc, a.target)).filter((g) => g !== undefined));
    gatherGroups(list, played);
    const first = out.length, grpOf: (number | undefined)[] = [];
    // (the groups PowerPoint has in more than one piece: with something else stacked among their things, with a
    // placeholder, which PowerPoint can't have in a group, or not written as one)
    // (and those with a thing in a picture or diagram that also holds something outside the group: PowerPoint can't have it in the group)
    const mixed = [
      ...drawings.filter((d) => selGroup(doc, d.sel) === undefined).flatMap((d) => drawingGroups(doc, d.sel, new Set(), 0, false, new Set()).map((x) => x.p[0])),
      ...parts.diagrams.filter((d) => diagramGroup(d) === undefined).flatMap((d) => [d.frame, ...d.shapes, ...d.connectors].flatMap((x) => (x.grp === undefined ? [] : [x.grp]))),
    ];
    const pieces = new Map<number, number>();
    for (const j of list) if (j.grp !== undefined) pieces.set(j.grp, (pieces.get(j.grp) ?? 0) + 1);
    this.splitGroups = new Set([...this.splitGroups, ...brokenGroups(list), ...[...played].filter((g) => (pieces.get(g) ?? 0) > 1), ...mixed]);
    this.loneGroups = new Set([...pieces].filter(([g, n]) => n === 1 && !this.splitGroups.has(g)).map(([g]) => g));
    const elements = new Map(pieces);
    for (const g of mixed) elements.set(g, (elements.get(g) ?? 0) + 1);
    this.partedGroups = new Set([...elements].filter(([, n]) => n > 1).map(([g]) => g));
    for (const j of list) {
      const n = out.length;
      await j.run();
      for (let k = n; k < out.length; k++) grpOf[k - first] = j.grp;
    }
    // groups as PowerPoint's: what is in one group and stacked together goes in a group (not
    // one with animated things in it: PowerPoint animates a group only as a whole)
    // (an animation that is not written, its object or its trigger a picture that could not be saved, aims at nothing: it keeps no group from being one)
    // the animations that are written: their object and trigger were saved
    const saved = (a: Anim) => !!spids.get(targetKey(a.target))?.length && (!a.trigger || spids.get(targetKey(a.trigger))?.[0] !== undefined);
    const animated = new Set((s.anims ?? []).filter(saved).map((a) => targetGroup(doc, a.target)).filter((g) => g !== undefined));
    const wrapped: string[] = [], whole = new Set<number>(), partly = new Set<number>();
    let boxes: Map<number, Rect> | undefined;
    for (let k = 0; k < out.length - first;) {
      const g = grpOf[k];
      let e = k + 1;
      while (g !== undefined && e < out.length - first && grpOf[e] === g) e++;
      const box = g !== undefined && e - k > 1 && !animated.has(g) ? (boxes ??= groupBoxes(doc, lostPics, tooLargeText)).get(g) : undefined;
      if (box) { (this.splitGroups.has(g!) ? partly : whole).add(g!); wrapped.push(groupXml(id++, groupName(doc, g!) ?? `Group ${id - 2}`, box, out.slice(first + k, first + e).join(''))); } else pushAll(wrapped, out.slice(first + k, first + e));
      k = e;
    }
    out.splice(first, out.length - first, ...wrapped);
    if (layer) return out.join('');
    // the layout's picture placeholders no picture is in, empty, as on PowerPoint's slides of that layout
    this.curPics.forEach((ph, k) => {
      if (this.picsUsed.has(k)) return;
      out.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Picture Placeholder ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/></p:sp>`);
      id++;
    });
    this.curPics = [];
    // slide number and footer, when the master shows them
    const m = this.deck.master;
    const d = decorFrames(this.deck.size, m);
    if (showsNumber(m, s.layout, s.hf)) out.push(footerShape(id++, 'Slide Number', '<p:ph type="sldNum" sz="quarter" idx="12"/>', d.number, m, String(index + firstSlideNumber(this.deck.settings)), true));
    if (showsFooter(m, s.layout, s.hf)) out.push(footerShape(id++, 'Footer', '<p:ph type="ftr" sz="quarter" idx="11"/>', d.footer, m, footerText(m, s.hf), true));
    // (the slide's own form of date or fixed text, from Header & Footer > Apply, else the master's;
    // its own form is also kept in a tag, for a fixed date showing: Update Automatically gets it back)
    if (showsDate(m, s.layout, s.hf)) out.push(footerShape(id++, 'Date', '<p:ph type="dt" sz="half" idx="10"/>', d.date, { ...m, ...slideDate(m, s.hf) }, dateText(slideDate(m, s.hf)), true));
    // its reference lines (or the References slide's list), as a text box made from the references
    const refs = slideRefBlock(this.deck.settings?.refs, this.deck.slides, index);
    const placed = refs && placeRefs({ size: this.deck.size, master: m, layout: s.layout, hf: s.hf, refs }, (t, size, italic, bold) => this.measure(t, size, m.bodyFont, `${italic ? 'italic ' : ''}${bold ? 'bold' : ''}`.trim()));
    if (placed) out.push(refLinesShape(id++, refs!.list ? 'References' : 'Reference Lines', placed, refs!.list ? slideColours(m, s.layout).textColor : slideColours(m, s.layout).footerColor, this.addTags(path, { [TAG.refLines]: '1' })));
    const bg = s.background ? await this.background(path, s.background) : '';
    const showAttrs = `${s.hideGraphics ? ' showMasterSp="0"' : ''}${s.hidden ? ' show="0"' : ''}`;
    // the slide's animations (once all its things have their ids)
    let timingMade: string | undefined;
    // (each text box's paragraphs looked up once, however many effects it has)
    const placeOf = new Map<number, Map<number, number>>();
    const placesIn = (cid: number) => {
      let at = placeOf.get(cid);
      if (!at) {
        const c = doc.captions.get(cid);
        placeOf.set(cid, at = new Map(c ? paraGroupsOf(c).flatMap((l, g) => l.map((k) => [k, g] as const)) : []));
      }
      return at;
    };
    const timing = () => (timingMade ??= timingXml(expandParas(s.anims ?? [], (cid) => { const c = doc.captions.get(cid); return c ? plainText(c.runs).split('\n') : null; }, (cid, k) => placesIn(cid).get(k) ?? k), (a) => spids.get(targetKey(a.target)) ?? [], videos, (t) => spids.get(targetKey(t))?.[0], (cid) => paraLines(doc, cid)));
    // a keyframe's slide: things named the same on each of the canvas's slides, so Morph glides
    // them from one to the next, and a print of what it holds
    let part: Record<string, string> = {};
    if (s.part) {
      const keyOf = new Map<number, string>();
      for (const [k, ids] of spids) for (const sp of ids) if (!keyOf.has(sp)) keyOf.set(sp, k);
      for (let i = 0; i < out.length; i++) out[i] = out[i].replace(/<p:cNvPr id="(\d+)" name="([^"]*)"/g, (all, sp: string, name: string) => {
        const k = keyOf.get(Number(sp));
        // (the slide number, footer and date are PowerPoint's own, and the title is one per slide)
        return k && !/^(Title|Slide Number|Footer|Date)\b/.test(name) ? `<p:cNvPr id="${sp}" name="!!${xmlAttr(k)}"` : all;
      });
      // (`view` and `moved` are worked out for the figure check each time, and are not written to the file)
      const { keep, view: _view, moved: _moved, ...where } = s.part;
      // (and a print of its background, transition and Hide Slide, as written: a change to those in
      // PowerPoint is a change to the slide too, coordinators #710)
      const look = slideSettingsPrint(new DOMParser().parseFromString(`<p:sld ${XMLNS}${showAttrs}><p:cSld>${bg}</p:cSld>${transitionXml(s.transition)}${timing()}</p:sld>`, 'application/xml').documentElement, (x) => readTransition(x, () => undefined), (rid) => { const b = this.bgPictures.get(rid); return b ? bytesHash(b) : ''; }, shapeIdsInXml(`${GROUP}${out.join('')}`));
      part = { [TAG.canvasPart]: JSON.stringify({ ...where, print: slidePrintXml(`<p:spTree ${XMLNS}>${GROUP}${out.join('')}</p:spTree>`), look, theme: this.themeUsed(`${bg}${out.join('')}`, s.layout), pics: picturePrintsXml(out.join(''), (id) => this.mediaPrints.get(this.mediaOf.get(`${path} ${id}`) ?? '')) }), ...(keep ? { [TAG.canvasKeep]: JSON.stringify(keep) } : {}) };
    }
    const refTag = slideRefsTag(s);
    const stepTag = stepsTag(doc, drawings.map((d) => d.sel));
    const tags = this.addTags(path, { ...ownHiddenTag(doc), [TAG.layout]: s.layout, ...(s.ownItems ? { [TAG.ownItems]: '1' } : {}), ...(s.id !== undefined ? { [TAG.slideId]: String(s.id) } : {}), ...(refTag ? { [TAG.slideRefs]: refTag } : {}), ...(s.canvas ? { [TAG.canvas]: canvasTag(s.canvas, s.anims, saved) } : {}), ...turnTag(s.anims, saved), ...(stepTag ? { [TAG.steps]: stepTag } : {}), ...(linksTag ? { [TAG.links]: linksTag } : {}), ...(whole.size ? { [TAG.wholeGroups]: JSON.stringify([...whole]) } : {}), ...(partly.size ? { [TAG.partGroups]: JSON.stringify([...partly].map((g) => [g, this.pieces.get(g)?.size ?? 0])) } : {}), ...(s.hf?.footer !== undefined && !m.footer.trim() ? { [TAG.slideFooter]: s.hf.footer ? '1' : '0' } : {}), ...(s.hf?.footerText !== undefined && !showsFooter(m, s.layout, s.hf) ? { [TAG.slideFooterText]: s.hf.footerText } : {}), ...(s.hf && (s.hf.dateFormat !== undefined || (s.hf.dateFixed !== undefined && !showsDate(m, s.layout, s.hf))) ? { [TAG.slideDate]: JSON.stringify({ ...(s.hf.dateFormat !== undefined ? { dateFormat: s.hf.dateFormat } : {}), ...(s.hf.dateFixed !== undefined ? { dateFixed: s.hf.dateFixed } : {}) }) } : {}), ...part });
    return `${HEAD}<p:sld ${XMLNS}${showAttrs}><p:cSld>${bg}<p:spTree>${GROUP}${out.join('')}</p:spTree><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:cSld>` +
      `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transitionXml(s.transition)}${timing()}` +
      // the slide's creation number, which zooms name it by
      `<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}"><p14:creationId xmlns:p14="${NS_P14}" val="${creationId(index)}"/></p:ext></p:extLst></p:sld>`;
  }

  /**
   * A structure or scheme as a picture (SVG, with a PNG for older programs) carrying its drawing
   * as CDXML, or a ChemDraw object from PowerPoint back as one; highlights animated on their own
   * as pictures of their own under it. `next` gives each its PowerPoint id.
   */
  private async drawingJob(path: string, d: Doc, sel: Selection, parts: SlideParts, anims: Anim[] | undefined, mark: (sel: Partial<Selection>, ...ids: number[]) => void, out: string[], next: () => number, spids: Map<string, number[]>): Promise<void> {
    // (the Chemweave tag and the ChemDraw object keep the whole selection, the editable drawing; only the SVG's own copy of it
    // holds just what the picture shows, picture-embed.ts. A hidden text or shape is never in a structure's selection:
    // split-slide saves it as a hidden shape of its own, as PowerPoint keeps one, so the two are the same here in practice)
    // (a ChemDraw object hidden in PowerPoint's Selection Pane is saved whole, its picture drawn with all its parts: its frame's hidden="1" hides it)
    // (what a frame holds that is an object of its own on the slide, a box with an action or a hidden arrow, is not in the
    // frame's picture as well: it would be there twice when the file is opened)
    const framed = [...sel.shapes].some((x) => d.shapes.get(x)?.frame);
    const but = (k: 'captions' | 'arrows' | 'shapes') => new Set(framed ? [...parts.apart[k]].filter((x) => !sel[k].has(x)) : []);
    const without = { captions: but('captions'), arrows: but('arrows'), shapes: but('shapes') };
    const part = shownOle(drawingBeside(d, sel, without));
    // (a hidden arrow in a picture of its own, split-slide's hiddenArrow: the picture is what is hidden)
    if (sel.arrows.size && !sel.atoms.size && !sel.captions.size && !sel.shapes.size) for (const r of part.arrows.values()) delete r.hidden;
    // a ChemDraw object not changed here goes back as the file had it, picture and all
    // (one made a plain structure keeps only its Selection Pane name and Hide: OleMark.plain)
    const was = parts.chemdraw.get(sel);
    const obj = was && !was.plain ? was : undefined;
    const keptOle = obj && this.deck.oleKept?.get(obj.id);
    // (a preview that is the gray box of an earlier save is never kept: the object is drawn again)
    // (nothing of what is hidden is said in alt text: hidden in the Selection Pane as a whole, or every shape of it)
    const secret = !!was?.hidden || [...sel.atoms].some((a) => !!d.atoms.get(a)?.ole?.hidden) ||
      (!sel.atoms.size && !!sel.shapes.size && [...sel.shapes].every((x) => d.shapes.get(x)?.hidden || d.shapes.get(x)?.ole?.hidden));
    if (obj && keptOle && !isPlaceholderPng(keptOle.picture) && !highlightParts(d, sel).some((h) => (anims ?? []).some((a) => partHolds(h, a.target)))) {
      const now = olePrint(d, sel);
      // (nor one drawn before its double bonds were set to single ones under an orbital)
      if (now.print === keptOle.print && ![...part.bonds.values()].some((b) => b.sigma)) {
        const id = next();
        mark(sel, id);
        // (a hidden object keeps only the words a person wrote for it)
        const said = secret ? contentsAlt(part.contents()) ?? loneShapeAlt(part) ?? (isMadeAlt(keptOle.descr) ? '' : undefined) : contentsAlt(part.contents()) ?? loneShapeAlt(part) ?? ((part.atoms.size || part.shapes.size === 1) && !isMadeAlt(keptOle.descr) ? '' : undefined);
        out.push(this.keptChemdraw(path, keptOle, obj.prog, id, now.x - keptOle.x, now.y - keptOle.y, said, oleIds(d, sel), obj.hidden, this.drawingGroupsTag(d, sel, id, true)));
        return;
      }
    }
    // highlights animated on their own go in pictures of their own, under the structure
    const moving = highlightParts(d, sel).filter((h) => (anims ?? []).some((a) => partHolds(h, a.target)));
    const bare = moving.length ? shownOle(drawingBeside(d, sel, without)) : part;
    for (const h of moving) {
      for (const a of h.sel.atoms) { const x = bare.atoms.get(a); if (x) { delete x.highlight; delete x.hl; } }
      for (const b of h.sel.bonds) { const x = bare.bonds.get(b); if (x) { delete x.highlight; delete x.hl; } }
    }
    // a ChemDraw object from PowerPoint goes back as one, which opens in ChemDraw (with the drawing as made here kept beside it),
    // and so does every structure when structures are saved as ChemDraw objects
    const prog = obj?.prog ?? (this.opts.chemdrawObjects && part.atoms.size ? chemdrawProg() : undefined);
    // (the bonds drawn single under an orbital beside the picture, which the CDXML doesn't tell)
    const sigma = [...part.bonds.values()].flatMap((b, i) => (b.sigma ? [i] : []));
    // a structure as the file read had it: its picture as the file had it, not drawn again (not for
    // a ChemDraw object, whose preview needs the EMF only drawing it gives: coordinators #706; nor one with
    // R/S or E/Z labels or bonds single under an orbital, which the file's picture may have been made without)
    const kept = moving.length || sigma.length || prog || framed && without.captions.size + without.arrows.size + without.shapes.size || showsStereo(part.atoms.values(), part.bonds.values()) ? undefined : this.keptPicture(d, sel);
    // (with an EMF for a ChemDraw object's preview, whatever the setting: one from the file stays one)
    // (a structure used again, its CDXML the same and no highlight of its own moving, is drawn once for this save, each use
    // still given its own picture part; one that couldn't be drawn is not kept, and is asked for again)
    // (from a copy that keeps each part's own Hide: `part` shows every part of an object hidden part by part, for its picture)
    const hideTaken = [...part.captions.values()].some((c) => !c.hidden && d.captions.get(c.id)?.hidden) || [...part.shapes.values()].some((x) => !x.hidden && d.shapes.get(x.id)?.hidden);
    const cdxml = writeCdxml(hideTaken ? withOwnHides(part, d) : part, { name: 'Slide drawing.cdxml', textMeasure: this.measure });
    // (keyed on what the picture is drawn from: an object hidden as a whole is drawn with its parts shown, and its twin
    // shown with a part hidden on its own must not take that picture)
    const drawnCdxml = hideTaken ? writeCdxml(part, { name: 'Slide drawing.cdxml', textMeasure: this.measure }) : cdxml;
    const key = moving.length || drawnCdxml.length > 2_000_000 ? null : textKey(`${prog ? 'emf' : 'png'}|${sigma.join()}|${drawnCdxml}`);
    let pic = kept ?? await this.drawnOnce(key, bare, prog ? { emf: true } : undefined);
    if (!pic) {
      // (a structure's picture that can't be made, or that the option gives nothing for though the structure has parts: the drawing is still saved, with its CDXML, under a light gray stand-in, so it stays on its slide and opens again here)
      const at = placeholderBox(part.contents());
      this.pictureLost(at ? PICTURE_STANDIN_NOTE : PICTURE_LOST_NOTE);
      if (!at) return;
      pic = { svg: placeholderSvg(at.x2 - at.x1, at.y2 - at.y1), png: placeholderPng(), box: at };
    }
    const box = [pic.box.x1, pic.box.y1, pic.box.x2, pic.box.y2].map((v) => +v.toFixed(3)).join(' ');
    for (const h of moving) {
      const only = shownOle(drawingBeside(d, sel, without));
      only.onlyHighlights = true;
      for (const a of only.atoms.values()) if (!h.sel.atoms.has(a.id)) { delete a.highlight; delete a.hl; }
      for (const b of only.bonds.values()) if (!h.sel.bonds.has(b.id)) { delete b.highlight; delete b.hl; }
      const hp = await this.drawn(only);
      if (hp === undefined) this.pictureLost();
      if (!hp) continue;
      const at = highlightSpot(d, h.sel);
      if (!at) continue;
      const htags = this.addTags(path, { [TAG.highlight]: JSON.stringify({ ...at, box }) });
      const hpng = this.addMedia(path, hp.png, 'png');
      const hsvg = this.addMedia(path, new TextEncoder().encode(hp.svg), 'svg');
      const id = next();
      for (const a of h.sel.atoms) spids.set(`highlight ${a}`, [...(spids.get(`highlight ${a}`) ?? []), id]);
      for (const b of h.sel.bonds) spids.set(`highlight b${b}`, [...(spids.get(`highlight b${b}`) ?? []), id]);
      // (hidden with a hidden object, as the object is)
      out.push(picXml(id, `Highlight ${id - 1}`, hpng, hsvg, hp.box, null, htags, undefined, undefined, undefined, { hidden: was?.hidden }));
    }
    // (the CDX of a drawing's CDXML is made once for this save: a structure used again, its CDXML the same, has the same CDX,
    // and the notes it gave are said again for each use; each use still gets its own object part)
    let cdx: Uint8Array | null = null;
    if (prog) {
      const own: string[] = [];
      const made = await this.cdxOfCdxml.get(cdxml.length > 2_000_000 ? null : textKey(cdxml), () => {
        const data = chemdrawCdxOf(cdxml, own);
        return data ? { cdx: data, notes: [...own] } : null;
      });
      if (made) { cdx = made.cdx; for (const n of made.notes) if (this.opts.notes && !this.opts.notes.includes(n)) this.opts.notes.push(n); }
      else for (const n of own) if (this.opts.notes && !this.opts.notes.includes(n)) this.opts.notes.push(n);
    }
    // (the drawing rides inside the SVG too, for programs that drop PowerPoint's tags; `part` holds a hidden object's
    // parts shown, so a hidden object's picture holds the whole object it shows)
    const shownCdxml = [...part.shapes.values()].some((s) => s.hidden) || [...part.captions.values()].some((c) => c.hidden) ? writeCdxml(embedDrawingOf(part), { name: 'Slide drawing.cdxml', textMeasure: this.measure }) : cdxml;
    const svgBytes = new TextEncoder().encode(svgWithDrawing(pic.svg, shownCdxml, box));
    // (a picture's print, its SVG's and its PNG's: the drawing kept with it is used only while PowerPoint shows this picture)
    const id = next();
    const tags = this.addTags(path, { [TAG.cdxml]: cdxml, [TAG.box]: box, ...(cdx ? { [TAG.oleCdx]: bytesHash(cdx), ...(obj ? {} : { [TAG.oleOwn]: '1' }) } : { [TAG.picPrint]: `${bytesHash(svgBytes)} ${bytesHash(pic.png)}` }), ...this.drawingGroupsTag(d, sel, id) });
    const png = this.addMedia(path, pic.png, 'png');
    const svg = this.addMedia(path, svgBytes, 'svg');
    mark(sel, id);
    // (the alternative text's SMILES: none when the converter fails, thrown at once or rejected)
    let smiles: string | null = null;
    // (nothing of a structure hidden in the Selection Pane: `part` is drawn whole, so it is asked of `d`)
    try { if (!secret) smiles = await this.opts.smiles?.(part) ?? null; } catch { smiles = null; }
    // (a bracket, symbol or orbital by itself has its own)
    const alt = contentsAlt(part.contents()) ?? loneShapeAlt(part) ?? (secret ? undefined : structureAltText(smiles));
    if (cdx) out.push(this.chemdrawObject(path, cdx, prog!, id, png, svg, pic.box, tags, alt, (pic as DrawingPicture).emf, was?.name, was?.hidden));
    else out.push(picXml(id, was?.name || `Structure ${id - 1}`, png, svg, pic.box, null, tags, undefined, alt, undefined, { hidden: was?.hidden }));
  }

  /** The picture the file read had for a structure still as it was read (wherever it now stands), if any. */
  private keptPicture(d: Doc, sel: Selection): { svg: string; png: Uint8Array; box: Rect } | undefined {
    if (!this.deck.picKept?.size) return undefined;
    const now = picturePrint(d, sel);
    const k = this.deck.picKept.get(now.print);
    if (!k) return undefined;
    const dx = now.x - k.x, dy = now.y - k.y;
    return { svg: new TextDecoder().decode(k.svg), png: k.png, box: { x1: k.frame.x1 + dx, y1: k.frame.y1 + dy, x2: k.frame.x2 + dx, y2: k.frame.y2 + dy } };
  }

  private oleObjects = 0;
  /** The objects' parts written so far, with what each holds. */
  private oleParts = new Map<string, Uint8Array>();
  /** The parts ChemDraw objects from the file had (kept for them, so a new object takes another name). */
  private oleOwn: Set<string> | null = null;

  /**
   * The part an object goes in: a ChemDraw object from the file in the part it had there (one
   * part for slides that showed the same object), a new one in the next part no object from
   * the file had. Null when the part is written already, for an object it holds.
   */
  private olePart(bin: Uint8Array, k?: KeptOle): string | null {
    // (part names in either case are the same part)
    const key = (p: string) => p.toLowerCase();
    this.oleOwn ??= new Set([...(this.deck.oleKept?.values() ?? [])].flatMap((o) => (o.part ? [key(o.part)] : [])));
    const own = k?.part;
    if (own && /^ppt\/embeddings\/[^/]+\.bin$/i.test(own)) {
      const had = this.oleParts.get(key(own));
      if (!had) { this.oleParts.set(key(own), bin); return own; }
      if (sameBytes(had, bin)) return null;
    }
    let part: string;
    do part = `ppt/embeddings/oleObject${++this.oleObjects}.bin`; while (this.oleOwn.has(key(part)) || this.oleParts.has(key(part)));
    this.oleParts.set(key(part), bin);
    return part;
  }

  /**
   * A ChemDraw object (an OLE object holding the drawing's CDX), as PowerPoint writes one: a
   * double-click in PowerPoint opens it in ChemDraw; until then PowerPoint shows its picture.
   */
  private chemdrawObject(path: string, cdx: Uint8Array, prog: string, id: number, png: string, svg: string, box: Rect, tags: string, alt?: string, emf?: Uint8Array, name?: string, hidden?: boolean): string {
    const bin = chemdrawObject(cdx, prog, emf ? { emf, w: box.x2 - box.x1, h: box.y2 - box.y1 } : null);
    const part = this.olePart(bin)!;
    this.pkg.defaultType('bin', OLE_TYPE);
    this.pkg.add(part, bin);
    const rid = this.pkg.relate(path, OLE_REL, fromPpt(path, part));
    const w = emu(box.x2 - box.x1), h = emu(box.y2 - box.y1);
    return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${nameAttrs(name || `Object ${id - 1}`, hidden)}${alt ? ` descr="${xmlAttr(alt)}"` : ''}/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr>` +
      `<p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
      `<p:oleObj name="${xmlAttr(chemdrawObjectName(prog))}" r:id="${rid}" imgW="${w}" imgH="${h}" progId="${xmlAttr(prog)}"><p:embed/>${picXml(0, '', png, svg, box, null, null)}</p:oleObj>` +
      `</a:graphicData></a:graphic></p:graphicFrame>`;
  }

  /** The parts of other programs' objects written so far. */
  private embedParts = 0;
  private objects = new WrittenObjects();

  /**
   * Another program's object from the file read (Shape.embed: an Excel worksheet, a Word document,
   * a PDF…), as PowerPoint writes one: its part, and the picture PowerPoint shows until it is
   * opened (ECMA-376 Part 1, 19.3.2, oleObj); an SVG picture is drawn as a PNG (300 dots per inch),
   * and one that can't be made is a light gray stand-in, the object still kept. Null when the
   * object's own data can't be read (it goes in as its picture, said so by the caller).
   */
  private async embeddedObject(path: string, p: Shape, box: Rect, id: number): Promise<string | null> {
    if (!p.embed) return '';
    let it: ReturnType<WrittenObjects['of']>;
    try { it = this.objects.of(p.embed); } catch { return null; }
    const e = it.part;
    let pic: { mime: string; bytes: Uint8Array; ext?: string } | null = null;
    let ext: string | undefined;
    try { pic = fromDataUrl(p.src ?? ''); ext = mediaExt(pic); } catch { pic = null; }
    // (an object's picture is a plain one, which every program shows: an SVG one is drawn as a PNG)
    if (pic && (ext === 'svg' || (!ext && /svg/i.test(pic.mime)))) {
      const k = 300 / 72;
      let png: Uint8Array | null = null;
      try { png = await this.opts.svgToPng(new TextDecoder().decode(pic.bytes), Math.max(1, Math.round((box.x2 - box.x1) * k)), Math.max(1, Math.round((box.y2 - box.y1) * k))); } catch { png = null; }
      if (png?.length) { pic = { mime: 'image/png', bytes: png }; ext = 'png'; } else pic = null;
    }
    // (a photo turned by its Exif orientation: upright)
    if (pic && ext) { const up = await uprightPicture(pic, this.opts.svgToPng); if (up !== pic) { pic = up; ext = mediaExt(up); } }
    if (!pic || !ext) { this.pictureLost(PICTURE_STANDIN_OBJECT_NOTE); pic = { mime: 'image/png', bytes: placeholderPng() }; ext = 'png'; }
    let part = it.share ?? '';
    if (!part) {
      do part = `ppt/embeddings/${e.base}${++this.embedParts}.${e.ext}`; while (this.pkg.has(part) || this.oleParts.has(part.toLowerCase()) || [...(this.deck.oleKept?.values() ?? [])].some((k) => k.part?.toLowerCase() === part.toLowerCase()));
      // (noted with the ChemDraw objects' parts, so a ChemDraw object written after it takes another name)
      this.oleParts.set(part.toLowerCase(), e.bytes);
      this.pkg.add(part, e.bytes, e.type);
      it.wrote(part);
    }
    const rid = this.pkg.relate(path, e.rel, fromPpt(path, part));
    const blip = this.addMedia(path, pic.bytes, ext, pic.mime);
    const w = emu(box.x2 - box.x1), h = emu(box.y2 - box.y1);
    const descr = p.alt?.trim();
    const name = p.name?.trim() || `Object ${id - 1}`;
    // (turned, flipped and linked as a picture is: picture)
    const click = p.link ? this.hlink(p.link) : '';
    const cNv = `<p:cNvPr id="${id}"${nameAttrs(name, p.hidden)}${descr ? ` descr="${xmlAttr(descr)}"` : ''}`;
    const thing = this.thingTag(p, id);
    const own = Object.keys(thing).length ? `<p:nvPr><p:custDataLst><p:tags r:id="${this.addTags(path, thing)}"/></p:custDataLst></p:nvPr>` : '<p:nvPr/>';
    const turns = rotAttr(p.rot) + (flipsFreely(p) ? flipAttrs(p) : '');
    return `<p:graphicFrame><p:nvGraphicFramePr>${click ? `${cNv}>${click}</p:cNvPr>` : `${cNv}/>`}<p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr>${own}</p:nvGraphicFramePr>` +
      `<p:xfrm${turns}><a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
      `<p:oleObj${p.embed.icon ? ' showAsIcon="1"' : ''} r:id="${rid}" imgW="${w}" imgH="${h}" progId="${xmlAttr(p.embed.prog)}"><p:embed/>${picXml(0, '', blip, null, box, p.crop ?? null, null)}</p:oleObj>` +
      `</a:graphicData></a:graphic></p:graphicFrame>`;
  }

  /**
   * A ChemDraw object as the file read had it (its object and picture), moved by (dx, dy), with
   * the ids its things have here (`ids`, ole-kept.ts oleIds) when no drawing of ours is kept with it.
   */
  private keptChemdraw(path: string, k: KeptOle, prog: string, id: number, dx: number, dy: number, alt?: string, ids?: string, hidden?: boolean, groups: Record<string, string> = {}): string {
    const kept = this.olePart(k.bin, k);
    const part = kept ?? k.part!;
    if (kept) {
      this.pkg.defaultType('bin', OLE_TYPE);
      this.pkg.add(part, k.bin);
    }
    const rid = this.pkg.relate(path, OLE_REL, fromPpt(path, part));
    const box = { x1: k.frame.x1 + dx, y1: k.frame.y1 + dy, x2: k.frame.x2 + dx, y2: k.frame.y2 + dy };
    const png = this.addMedia(path, k.picture, k.pictureExt);
    const svg = k.svg ? this.addMedia(path, k.svg, 'svg') : null;
    // (a drawing of ours kept with it carries its ids; else the ids are written for it)
    const tags = k.cdxmlTag ? this.addTags(path, { [TAG.cdxml]: k.cdxmlTag, [TAG.box]: k.boxTag ?? '', [TAG.oleCdx]: oleCdxHash(k.bin, prog), ...groups })
      : ids ? this.addTags(path, { [TAG.oleIds]: ids, [TAG.oleCdx]: oleCdxHash(k.bin, prog), ...groups }) : null;
    // (its structures' own alt text, which the object's was read as; with that taken off here, none)
    const descr = alt ?? k.descr;
    return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${nameAttrs(k.name || `Object ${id - 1}`, hidden)}${descr ? ` descr="${xmlAttr(descr)}"` : ''}/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr>` +
      (tags ? `<p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr>` : '<p:nvPr/>') + '</p:nvGraphicFramePr>' +
      `<p:xfrm><a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:ext cx="${emu(box.x2 - box.x1)}" cy="${emu(box.y2 - box.y1)}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
      `<p:oleObj name="${xmlAttr(k.objectName || chemdrawObjectName(prog))}" r:id="${rid}" imgW="${emuText(k.imgW) ?? emu(box.x2 - box.x1)}" imgH="${emuText(k.imgH) ?? emu(box.y2 - box.y1)}" progId="${xmlAttr(prog)}"><p:embed/>${picXml(0, '', png, svg, box, k.crop ?? null, null)}</p:oleObj>` +
      `</a:graphicData></a:graphic></p:graphicFrame>`;
  }

  /**
   * A chart: PowerPoint's own chart, with its data as a workbook inside (for Edit Data); a tag
   * keeps it as made here, used when PowerPoint's copy charts the same numbers.
   */
  private charts = 0;
  /** The characters of our own copies written for charts shown in several places. */
  private chartCopies = 0;
  private async chart(path: string, box0: ChartBox, box: Rect, id: number, src?: string, alt?: string, own?: string, hidden?: boolean, s?: Shape): Promise<string> {
    const w = box.x2 - box.x1, h = box.y2 - box.y1;
    const { rid, print, keptBook, copy } = await addChart(this.pkg, path, 'ppt', ++this.charts, box0, w, h, (part) => this.oleParts.has(part.toLowerCase()) || [...(this.deck.oleKept?.values() ?? [])].some((k) => k.part?.toLowerCase() === part.toLowerCase()));
    // with the chart's print, to tell whether it was changed in PowerPoint (native-print.ts)
    // (not the chart's id: a chart read back gets a new one, freshBox, so a second save would write another)
    // (and without its workbook's bytes, which are embedded beside it: only whether they were the chart's original, coordinators #736)
    const kept = () => JSON.stringify({ ...keptCopy(box0, keptBook), chart: { ...box0.chart, id: undefined }, ...(print ? { pr: print } : {}) });
    const thing = this.thingTag(s, id), alone = !Object.keys(thing).length;
    let tags: string;
    // (a chart its file showed in several places has one tag part for all of them without tags of their own)
    if (copy?.at && alone) tags = this.pkg.relate(path, REL.tags, fromPpt(path, copy.at));
    else {
      const text = copy ? (copy.text ??= kept()) : kept();
      // (and a copy in each one with some, but in a file made to use up memory with them: those are read back from the chart part)
      if (copy) this.chartCopies += text.length;
      tags = this.addTags(path, { ...(copy && !alone && this.chartCopies > CHART_COPIES ? {} : { [TAG.chart]: text }), ...thing });
      if (copy && alone) copy.at = `ppt/tags/tag${this.tags}.xml`;
    }
    const ex = isChartEx(box0.chart.kind);
    const uri = ex ? CX_NS : C_NS, tag = ex ? 'cx' : 'c';
    // its own name and Selection Pane visibility, as for other shapes (#711)
    const name = own?.trim() || `Chart ${id - 1}`;
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${nameAttrs(name, hidden)}${alt?.trim() ? ` descr="${xmlAttr(alt.trim())}"` : ''}/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>` +
      `<p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="${uri}"><${tag}:chart xmlns:${tag}="${uri}" r:id="${rid}"/></a:graphicData></a:graphic></p:graphicFrame>`;
    if (!ex) return frame;
    // PowerPoint 2016's newer chart, with a picture of it for older programs
    // (drawn only here: PowerPoint 2016's chart is the one that needs it; the stored picture is old once the chart was changed another way)
    const pic = src ? await this.picture(path, chartPictureNow(box0, w, h, src, true), box, name, id, null, undefined, hidden ? ({ hidden } as Shape) : undefined, alt) : '';
    return `<mc:AlternateContent xmlns:mc="${MC_NS}"><mc:Choice xmlns:cx1="${CX1_NS}" Requires="cx1">${frame}</mc:Choice><mc:Fallback>${pic}</mc:Fallback></mc:AlternateContent>`;
  }

  /**
   * An equation: PowerPoint's own (Office Math in a text box, the way PowerPoint saves one), at
   * the size it shows here, with a picture of it for programs that don't know equations. A tag
   * keeps the LaTeX as typed here.
   */
  private async equation(path: string, s: Shape, box: Rect, id: number): Promise<string> {
    const m = s.math!;
    const w = box.x2 - box.x1, h = box.y2 - box.y1;
    const size = m.size * shapeMathScale(m, w, h, this.measure);
    const sz = szOf(size);
    const look = `<a:rPr ${lang} sz="${sz}" dirty="0"><a:solidFill><a:srgbClr val="${hex6(m.color)}"/></a:solidFill><a:latin typeface="Cambria Math" panose="02040503050406030204" pitchFamily="18" charset="0"/></a:rPr>`;
    const tags = this.addTags(path, { [TAG.math]: JSON.stringify(m), ...this.thingTag(s, id) });
    const name = s.name?.trim() || `Equation ${id - 1}`;
    const alt = s.alt?.trim();
    const choice = `<p:sp><p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(name, s.hidden)}${alt ? ` descr="${xmlAttr(alt)}"` : ''}/><p:cNvSpPr txBox="1"/><p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvSpPr>` +
      `<p:spPr>${xfrm(box, rotAttr(s.rot))}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
      `<a:p><a:pPr algn="ctr"/><a14:m><m:oMathPara xmlns:m="${NS_M}"><m:oMathParaPr><m:jc m:val="centerGroup"/></m:oMathParaPr><m:oMath>${toOmml(m.tex, look)}</m:oMath></m:oMathPara></a14:m>` +
      `<a:endParaRPr ${lang} sz="${sz}" dirty="0"/></a:p></p:txBody></p:sp>`;
    // programs without equations show its picture (300 dots per inch)
    let fallback = '';
    try {
      const svg = new TextDecoder().decode(fromDataUrl(shapeMathPicture(m, this.measure, { w, h })).bytes);
      const k = 300 / 72;
      const png = await this.opts.svgToPng(svg, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      fallback = picXml(id, name, this.addMedia(path, png, 'png'), null, box, null, null, undefined, alt || mathText(m.tex), undefined, { rot: s.rot, hidden: s.hidden });
    } catch {
      // (the picture is only for programs that can't show the equation; PowerPoint shows the equation itself, so nothing is lost for it and nothing is said)
    }
    return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:a14="${NS_A14}" Requires="a14">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
  }

  /** The still pictures of the slide being written, each read once: a zoom's is asked for several times. */
  private stills = new Map<string, ReturnType<typeof summaryStill>>();
  private stillOf(src: string, svgToo = false): ReturnType<typeof summaryStill> {
    let still = this.stills.get(src);
    if (still === undefined) this.stills.set(src, (still = summaryStill(src)));
    return still && (svgToo || still.ext !== 'svg') ? still : null;
  }

  /** A zoom's still picture as one that can go in its frame: an SVG one drawn as a PNG, its SVG beside it (see rasterPoster). */
  private async drawnStill(p: Shape): Promise<{ poster: string; svg?: Uint8Array }> {
    const still = await this.rasterPoster(p.src!, { x1: Math.min(p.x1, p.x2), y1: Math.min(p.y1, p.y2), x2: Math.max(p.x1, p.x2), y2: Math.max(p.y1, p.y2) });
    if (still.flat && still.svg) this.pictureLost(PICTURE_STANDIN_FLAT_NOTE);
    return still;
  }

  /**
   * A zoom's picture with its Picture Format settings, in the forms its markup needs: what fills its frame (`fill`,
   * its color changes and crop) and what is round it (`around`), and the picture older programs show (`old`), which
   * has everything the picture had, its SVG and its turn too, and is what comes back here. Null when it can't be written.
   */
  private async zoomPicture(from: string, p: Shape, shown: { poster: string; svg?: Uint8Array }, box: Rect): Promise<ZoomPicture | null> {
    const still = this.stillOf(shown.poster);
    // (a damaged one is written as any picture is, which says that it is left out)
    if (!still || !p.src || !this.stillOf(p.src, true)) return null;
    const got = await this.pictureParts(from, p.src, box, p.crop ?? null, p.look, { ...p, link: undefined }, p.alt, { tag: JSON.stringify({ v: 1, zoom: p.zoom, link: p.link }), ...(shown.svg ? { drawn: still.bytes } : {}) });
    if (!got) return null;
    const descr = got.descr ? ` descr="${xmlAttr(got.descr)}"` : '';
    const blip = (ext: string) => `<a:blip r:embed="${got.blip}">${blipEffectsXml(got.fx)}${ext}</a:blip>${srcRectXml(got.crop)}<a:stretch><a:fillRect/></a:stretch>`;
    const around = zoomLook(got.look, got.fx);
    const svg = got.svg ? `<a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="${NS_SVG}" r:embed="${got.svg}"/></a:ext></a:extLst>` : '';
    const tags = got.tags!;
    return {
      fill: blip(''), around, descr, tags,
      old: (id, name, rel) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}"${nameAttrs(name, p.hidden)}${descr}><a:hlinkClick r:id="${rel}" action="ppaction://hlinksldjump"/></p:cNvPr><p:cNvPicPr><a:picLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvPicPr>` +
        `<p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvPicPr>` +
        `<p:blipFill>${blip(svg)}</p:blipFill><p:spPr>${xfrm(box, rotAttr(p.rot))}${around}</p:spPr></p:pic>`,
    };
  }

  /**
   * A Slide Zoom: PowerPoint 2019 and 365's own zoom, with a picture that goes to the slide when
   * clicked for older ones (and other programs). A tag keeps how it comes back and where a
   * Summary Zoom's part ends.
   */
  private async zoomXml(from: string, p: Shape, shown: { poster: string; svg?: Uint8Array }, box: Rect, id: number): Promise<string> {
    const target = slideOfLink(p.link ?? '');
    const i = target === null ? -1 : this.deck.slides.findIndex((s) => s.id === target);
    const pic = i < 0 ? null : await this.zoomPicture(from, p, shown, box);
    if (!pic) return '';
    const rel = this.pkg.relate(from, REL.slide, relativeTarget(from, `ppt/slides/slide${i + 1}.xml`));
    const w = box.x2 - box.x1, h = box.y2 - box.y1;
    const name = p.name?.trim() || `Slide Zoom ${id - 1}`;
    const guid = `{${(0x5a00 + id).toString(16).padStart(8, '0').toUpperCase()}-0000-4000-8000-${(1000000 + i).toString(16).padStart(12, '0').toUpperCase()}}`;
    const P166 = 'http://schemas.microsoft.com/office/powerpoint/2016/6/main';
    const choice = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${nameAttrs(name, p.hidden)}${pic.descr}/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr>` +
      `<p:nvPr><p:custDataLst><p:tags r:id="${pic.tags}"/></p:custDataLst></p:nvPr></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="${NS_SLIDEZOOM}"><pslz:sldZm><pslz:sldZmObj sldId="${256 + i}" cId="${creationId(i)}">` +
      `<pslz:zmPr id="${guid}" returnToParent="${p.zoom?.back ? 1 : 0}" transitionDur="1000">` +
      `<p166:blipFill xmlns:p166="${P166}">${pic.fill}</p166:blipFill>` +
      `<p166:spPr xmlns:p166="${P166}"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>${pic.around}</p166:spPr>` +
      `</pslz:zmPr></pslz:sldZmObj></pslz:sldZm></a:graphicData></a:graphic></p:graphicFrame>`;
    return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:pslz="${NS_SLIDEZOOM}" Requires="pslz">${choice}</mc:Choice><mc:Fallback>${pic.old(id, name, rel)}</mc:Fallback></mc:AlternateContent>`;
  }

  /**
   * The parts of a Summary Zoom on a slide, each with its section's place in the deck's sections,
   * when every one goes to the first slide of a section of its own (as PowerPoint's must); else
   * null, and they are saved as slide zooms.
   */
  private summaryParts(pics: Shape[]): { p: Shape; section: number; i: number }[] | null {
    const zs = shapeOrder(pics.filter((p) => p.zoom?.summary && p.link && p.src));
    if (!zs.length || !this.deck.sections?.length) return null;
    const starts = new Map<number, number>();
    let at = 0;
    this.deck.sections.forEach((sec, k) => { if (sec.count > 0) starts.set(at, k); at += Math.max(0, sec.count); });
    const out: { p: Shape; section: number; i: number }[] = [];
    for (const p of zs) {
      const target = slideOfLink(p.link!);
      const i = target === null ? -1 : this.deck.slides.findIndex((s) => s.id === target);
      const section = starts.get(i);
      if (section === undefined || out.some((x) => x.section === section)) return null;
      out.push({ p, section, i });
    }
    return out;
  }

  /**
   * A Summary Zoom as PowerPoint 2019 and 365 make one: one frame round its parts, each zooming
   * to its section (by the section's id in presentation.xml), with the pictures as a group that
   * go to the slides when clicked for older programs. Each picture keeps its own tag.
   */
  private async summaryZoomXml(from: string, zs: { p: Shape; section: number; i: number }[], shown: { poster: string; svg?: Uint8Array }[], id: number): Promise<string> {
    const P166 = 'http://schemas.microsoft.com/office/powerpoint/2016/6/main';
    const boxOf = (p: Shape) => ({ x1: Math.min(p.x1, p.x2), y1: Math.min(p.y1, p.y2), x2: Math.max(p.x1, p.x2), y2: Math.max(p.y1, p.y2) });
    const items: { box: Rect; pic: ZoomPicture; rel: string; back: boolean; section: number; k: number }[] = [];
    for (const [k, z] of zs.entries()) {
      const pic = await this.zoomPicture(from, z.p, shown[k], boxOf(z.p));
      if (!pic) return '';
      items.push({
        box: boxOf(z.p), pic, rel: this.pkg.relate(from, REL.slide, relativeTarget(from, `ppt/slides/slide${z.i + 1}.xml`)),
        back: !!z.p.zoom?.back, section: z.section, k,
      });
    }
    const all = { x1: minOf(items.map((x) => x.box.x1)), y1: minOf(items.map((x) => x.box.y1)), x2: maxOf(items.map((x) => x.box.x2)), y2: maxOf(items.map((x) => x.box.y2)) };
    // (its name and hidden as the Selection Pane has them: the first picture's name, hidden when all are)
    const name = zs[0]?.p.grpName?.trim() || `Summary Zoom ${id - 1}`;
    const named = nameAttrs(name, zs.every((z) => z.p.hidden));
    const zmId = (k: number) => `{${(0x5b00 + id).toString(16).padStart(8, '0').toUpperCase()}-0000-4000-8000-${(2000000 + k).toString(16).padStart(12, '0').toUpperCase()}}`;
    const objs = items.map((x) =>
      `<psuz:summaryZmObj sectionId="${sectionGuid(x.section)}"><psuz:zmPr id="${zmId(x.k)}" returnToParent="${x.back ? 1 : 0}" transitionDur="1000">` +
      `<p166:blipFill xmlns:p166="${P166}">${x.pic.fill}</p166:blipFill>` +
      `<p166:spPr xmlns:p166="${P166}"><a:xfrm><a:off x="${emu(x.box.x1 - all.x1)}" y="${emu(x.box.y1 - all.y1)}"/><a:ext cx="${emu(x.box.x2 - x.box.x1)}" cy="${emu(x.box.y2 - x.box.y1)}"/></a:xfrm>${x.pic.around}</p166:spPr>` +
      `</psuz:zmPr></psuz:summaryZmObj>`).join('');
    const choice = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${named}/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(all.x1)}" y="${emu(all.y1)}"/><a:ext cx="${emu(all.x2 - all.x1)}" cy="${emu(all.y2 - all.y1)}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="${NS_SUMMARYZOOM}"><psuz:summaryZm>${objs}<psuz:fixedLayout/></psuz:summaryZm></a:graphicData></a:graphic></p:graphicFrame>`;
    // ids for the pictures in the fallback: after every id this slide could use (they are a different branch)
    const pics = items.map((x, k) => x.pic.old(10000 + id * 100 + k, `Zoom ${k + 1}`, x.rel)).join('');
    const fallback = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}"${named}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr>${xfrm(all).replace('</a:xfrm>', `<a:chOff x="${emu(all.x1)}" y="${emu(all.y1)}"/><a:chExt cx="${emu(all.x2 - all.x1)}" cy="${emu(all.y2 - all.y1)}"/></a:xfrm>`)}</p:grpSpPr>${pics}</p:grpSp>`;
    return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:psuz="${NS_SUMMARYZOOM}" Requires="psuz">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
  }

  /**
   * A video's or sound's still picture as one PowerPoint can show before it plays: an SVG one
   * (a sound's loudspeaker drawn here, a poster that came in from an SVG) is drawn as a PNG (at 300
   * dots per inch, as a picture's is, its longer side held to POSTER_PX), since a video's picture is a
   * bitmap in PowerPoint's own files, and its SVG goes beside it in the picture's extension list as a
   * picture's does (svgBlip), so it comes back as the SVG; any other is as it is (an SVG that
   * can't be drawn has a plain gray one, `flat`).
   */
  private async rasterPoster(poster: string, box: Rect): Promise<{ poster: string; svg?: Uint8Array; flat?: boolean }> {
    let still: { mime: string; bytes: Uint8Array; ext?: string };
    // (an address that is no data URL at all: a plain gray in its place too, so the video is still saved)
    try { still = fromDataUrl(poster); } catch { return { poster: dataUrl(placeholderPng(), 'image/png'), flat: true }; }
    // (a damaged one: a plain gray in its place (`flat`, said once the video is written), so the video stays, and PowerPoint has no picture it can't open)
    // (and one whose address holds no picture at all, data:text/plain: a plain gray in its place too, not a file
    // PowerPoint would refuse)
    if (brokenBitmap(still.mime, still.bytes) || !mediaExt(still)) return { poster: dataUrl(placeholderPng(), 'image/png'), flat: true };
    if (mediaExt(still) !== 'svg') {
      // (a photo turned by its Exif orientation goes in upright, as a picture's does)
      const up = await uprightPicture(still, this.opts.svgToPng);
      return { poster: up === still ? poster : dataUrl(up.bytes, up.mime) };
    }
    // (a box with no width or height of its own is drawn at one pixel, as a picture's is: a Summary Zoom whose
    // part has none would otherwise keep its drawing, which PowerPoint can't show, and come apart)
    const w = Math.max(box.x2 - box.x1, 1), h = Math.max(box.y2 - box.y1, 1);
    // (one that can't be drawn: a plain gray beside the SVG, so the video is still saved, and comes back with its own)
    const gray = { poster: dataUrl(placeholderPng(), 'image/png'), svg: still.bytes, flat: true };
    if (!Number.isFinite(w) || !Number.isFinite(h)) return gray;
    const k = Math.min(300 / 72, POSTER_PX / Math.max(w, h));
    try {
      const png = await this.opts.svgToPng(new TextDecoder().decode(still.bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      return { poster: dataUrl(png, 'image/png'), svg: still.bytes };
    } catch {
      return gray;
    }
  }

  /**
   * A video or sound with the picture PowerPoint shows until it plays (a video's first frame, a
   * sound's loudspeaker): the file is linked both ways PowerPoint looks for it (PowerPoint 2010's
   * media link, with its trim and fades, and the older video or audio link).
   */
  private video(from: string, m: Media, poster: string, box: Rect, id: number, s?: Shape, posterSvg?: Uint8Array): string {
    let file: { mime: string; bytes: Uint8Array }, still: { mime: string; bytes: Uint8Array; ext?: string };
    try {
      file = fromDataUrl(m.src);
      still = fromDataUrl(poster);
    } catch {
      return '';
    }
    const ext = mediaExt(still);
    const mext = Object.hasOwn(MEDIA_EXT, file.mime) ? MEDIA_EXT[file.mime] : undefined;
    if (!ext || ext === 'svg' || !mext) return '';
    // (the same file on several slides is stored once, as a picture is: addMedia)
    const key = `${mext}|${file.mime}`;
    let path = this.mediaFiles.find(file.bytes, key);
    if (!path) {
      path = `ppt/media/media${++this.media}.${mext}`;
      this.pkg.add(path, file.bytes);
      this.pkg.defaultType(mext, file.mime);
      this.mediaFiles.note(file.bytes, key, path);
    }
    const media = this.pkg.relate(from, REL_MEDIA, fromPpt(from, path));
    const link = this.pkg.relate(from, m.audio ? REL_AUDIO : REL_VIDEO, fromPpt(from, path));
    const blip = this.addMedia(from, still.bytes, ext, still.mime);
    const svgExt = posterSvg ? `<a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="${NS_SVG}" r:embed="${this.addMedia(from, posterSvg, 'svg')}"/></a:ext></a:extLst>` : '';
    const ms = (v: number | undefined) => String(Math.round(Math.max(0, v ?? 0) * 1000 * 10) / 10);
    const trim = m.trimStart || m.trimEnd ? `<p14:trim${m.trimStart ? ` st="${ms(m.trimStart)}"` : ''}${m.trimEnd ? ` end="${ms(m.trimEnd)}"` : ''}/>` : '';
    // (MS-PPTX CT_MediaFade: in and out, milliseconds when no unit is given)
    const fade = m.fadeIn || m.fadeOut ? `<p14:fade${m.fadeIn ? ` in="${ms(m.fadeIn)}"` : ''}${m.fadeOut ? ` out="${ms(m.fadeOut)}"` : ''}/>` : '';
    const p14 = trim || fade ? `<p14:media xmlns:p14="${NS_P14}" r:embed="${media}">${trim}${fade}</p14:media>` : `<p14:media xmlns:p14="${NS_P14}" r:embed="${media}"/>`;
    const name = m.audio ? `Audio ${id - 1}` : `Video ${id - 1}`;
    // what PowerPoint has no place for: its length, Rewind after Playing, a narration, and the
    // sound's settings (Play Across Slides, Hide During Show) on a video
    const own: Partial<Media> = {
      ...(m.length !== undefined ? { length: m.length } : {}), ...(m.rewind ? { rewind: true } : {}), ...(m.narration ? { narration: true } : {}),
      ...(!m.audio && m.across ? { across: true } : {}), ...(!m.audio && m.hide ? { hide: true } : {}),
    };
    const ownTags = { ...(Object.keys(own).length ? { [TAG.media]: JSON.stringify({ v: 1, ...own }) } : {}), ...this.thingTag(s, id) };
    const tags = Object.keys(ownTags).length ? `<p:custDataLst><p:tags r:id="${this.addTags(from, ownTags)}"/></p:custDataLst>` : '';
    // (its crop, outline, Picture Format settings and alt text as a picture's: picXml; a video is not flipped, flipsFreely, and
    // the shape's one click is the media's, so a link has no place on it)
    const fx = tidyFx(s?.fx);
    const crop = s?.crop && (s.crop.l || s.crop.t || s.crop.r || s.crop.b)
      ? `<a:srcRect l="${Math.round(s.crop.l * 100000)}" t="${Math.round(s.crop.t * 100000)}" r="${Math.round(s.crop.r * 100000)}" b="${Math.round(s.crop.b * 100000)}"/>` : '';
    const descr = s?.alt?.trim();
    return `<p:pic><p:nvPicPr><p:cNvPr id="${id}"${nameAttrs(s?.name?.trim() || name, s?.hidden)}${descr ? ` descr="${xmlAttr(descr)}"` : ''}><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>` +
      `<p:nvPr>${m.audio ? `<a:audioFile r:link="${link}"/>` : `<a:videoFile r:link="${link}"/>`}${tags}<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}">${p14}</p:ext></p:extLst></p:nvPr></p:nvPicPr>` +
      `<p:blipFill><a:blip r:embed="${blip}">${blipEffectsXml(fx)}${svgExt}</a:blip>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      `<p:spPr>${xfrm(box, rotAttr(s?.rot))}${pictureLookXml(s?.look, fx)}</p:spPr></p:pic>`;
  }

  /**
   * A design shape: PowerPoint's own shape where it has one (so PowerPoint can change it), else
   * the outline itself; its text inside, wrapped. A tag keeps the shape as it was.
   */
  private geo(path: string, s: Shape, id: number, doc: Doc, textSize: number): string {
    const def = geoDef(s.geo);
    const { box, geom, fill: plainFill, ln, shadow } = geoSpPr(s, doc.style.lineWidth, this.clr);
    // a picture fill: the picture stretched to the shape (the tag keeps the rest of the look, not the picture again)
    const fill = s.picFill ? this.picFillXml(path, s.picFill) ?? plainFill : plainFill;
    const justify = s.textAlign ?? 'center';
    const algn = justify === 'center' ? 'ctr' : justify === 'right' ? 'r' : justify === 'justify' ? 'just' : 'l';
    const hasText = !!s.text?.runs.some((r) => r.text);
    const body = hasText
      ? this.paras({ id: 0, x: 0, y: 0, runs: s.text!.runs, paras: s.text!.paras, justify }, { size: textSize, font: doc.style.captionFont || 'Arial' }, textSize, this.measure, this.hlink, this.clr)
      : `<a:p><a:pPr algn="${algn}"/><a:endParaRPr ${lang} sz="${szOf(textSize)}" dirty="0"/></a:p>`;
    const anchor = s.textValign === 'top' ? 't' : s.textValign === 'bottom' ? 'b' : 'ctr';
    // (a coefficient of a π orbital is one short line in a box that just fits it: never wrapped)
    const line = !!s.orb?.pi?.mark, ins = def.prst && !line ? 3.6 : 0;
    // (the direction its text ran in the file it came from, written back: this program shows it across)
    const dir = s.textDir && TEXT_VERTS.includes(s.textDir) ? ` vert="${s.textDir}"` : '';
    const bodyPr = `<a:bodyPr${dir} wrap="${line ? 'none' : 'square'}" lIns="${emu(ins)}" tIns="${emu(ins)}" rIns="${emu(ins)}" bIns="${emu(ins)}" rtlCol="0" anchor="${anchor}"><a:noAutofit/></a:bodyPr>`;
    const { id: _, x1: _a, y1: _b, x2: _c, y2: _d, ...look } = s;
    if (look.picFill) look.picFill = { ...look.picFill, src: '' };
    const plain = s.text?.runs.map((r) => r.text).join('') ?? '';
    const spPr = `<p:spPr>${xfrm(box, rotAttr(s.rot) + flipAttrs(s))}${geom}${fill}${ln}${shadow}</p:spPr>`;
    const txBody = `<p:txBody>${bodyPr}<a:lstStyle/>${body}</p:txBody>`;
    // prints of its outline, look and text as written, to tell what PowerPoint changed (native-print.ts)
    const sp = fragment(spPr);
    const pr = sp ? { g: spPrPrint(sp, 'geom'), l: spPrPrint(sp, 'look'), t: textPrint(fragment(txBody)) } : undefined;
    const tag = this.addTags(path, { [TAG.geo]: JSON.stringify({ v: 1, s: ordered(look), plain, sid: s.id, el: id, ...(pr ? { pr } : {}) }), ...this.apartTag(s, id) });
    const click = s.link ? this.hlink(s.link) : '';
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(s.name?.trim() || `${def.name} ${id - 1}`, s.hidden, s.alt)}${click ? `>${click}</p:cNvPr>` : '/>'}<p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr></p:nvSpPr>` +
      `${spPr}${txBody}</p:sp>`;
  }

  /**
   * A box, oval or line as PowerPoint's shape, with a tag keeping what PowerPoint's shape has no
   * place for (its group, drawing order, pattern fill, ChemDraw-style line widths and dashes, an
   * orbital's look…) and a print of its look as written, to tell what PowerPoint changed.
   */
  private plainShape(path: string, s: Shape, id: number, lw: number): string {
    const xmlText = shapeXml(s, id, lw, this.clr, s.link ? this.hlink(s.link) : '');
    const { id: _, x1: _a, y1: _b, x2: _c, y2: _d, ...look } = s;
    const spPr = fragment(/<p:spPr>[\s\S]*<\/p:spPr>/.exec(xmlText)?.[0] ?? '');
    // (with prints of its look and outline as written, to tell what PowerPoint changed: native-print.ts;
    // not its name and hidden, which PowerPoint's cNvPr has, unless the name is one like PowerPoint's own)
    const { name, hidden: _h, ...rest } = look;
    const keep = name !== undefined && PPT_NAME.test(name.trim()) ? { ...rest, name } : rest;
    const tag = this.addTags(path, { [TAG.shape]: JSON.stringify({ v: 1, s: ordered(keep), sid: s.id, el: id, ...(spPr ? { pr: spPrPrint(spPr, 'look'), g: spPrPrint(spPr, 'geom') } : {}) }), ...this.apartTag(s, id) });
    return xmlText.replace('<p:nvPr/>', `<p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr>`);
  }

  /** PNGs of the SVG picture fills on the slide being written, by the fill's data URL (made in slide). */
  private svgFills = new Map<string, Uint8Array>();
  /** The picture fills turned by their Exif orientation, upright (made in slide). */
  private uprightFills = new Map<string, { mime: string; bytes: Uint8Array; ext?: string }>();

  /** A shape's picture fill as PowerPoint's blipFill, the picture added to the file (null when it can't be read). */
  private picFillXml(path: string, f: NonNullable<Shape['picFill']>): string | null {
    let pic: { mime: string; bytes: Uint8Array; ext?: string };
    try {
      pic = this.uprightFills.get(f.src) ?? fromDataUrl(f.src);
    } catch {
      this.pictureLost();
      return null;
    }
    // (any picture PowerPoint shows as a fill: a BMP, TIFF, EMF or WMF too; an SVG as PowerPoint
    // writes one: a PNG of it, with the SVG in the blip's extension list)
    const ext = brokenBitmap(pic.mime, pic.bytes) ? null : mediaExt(pic);
    if (!ext) { this.pictureLost(); return null; }
    let id: string, svg = '';
    if (ext === 'svg') {
      const png = this.svgFills.get(f.src);
      if (!png) return null;
      id = this.addMedia(path, png, 'png');
      svg = `<a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="${NS_SVG}" r:embed="${this.addMedia(path, pic.bytes, 'svg')}"/></a:ext></a:extLst>`;
    } else id = this.addMedia(path, pic.bytes, ext, pic.mime);
    const clear = Math.max(0, Math.min(1, f.transparency ?? 0));
    const alpha = clear ? `<a:alphaModFix amt="${alphaPct(1 - clear)}"/>` : '';
    return `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${id}">${alpha}${svg}</a:blip><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`;
  }

  /**
   * A connector: PowerPoint's straight or elbow connector, with its heads, its ends stuck to the
   * shapes it joins (stCxn and endCxn, so it stays joined when they move there). A tag keeps the
   * arrow (and which shapes it is stuck to).
   */
  private connector(path: string, r: Arrow, id: number, lw: number, site: (g: Glue | undefined) => { id: number; idx: number } | null = () => null, turnOf?: TurnOf): string {
    const sp = connectorSpPr(r, lw, this.clr, turnOf);
    const { ln } = sp;
    let { frame, geom, curved } = sp;
    let name = curved ? `${isElbow(r) ? 'Elbow Connector' : 'Curved Arrow'} ${id - 1}` : `Straight Arrow Connector ${id - 1}`;
    // an elbow as PowerPoint's bent connector (bentConnector2 to 5) when its route is one
    const bent = isElbow(r) ? bentConnector(elbowRoute(r, turnOf)) : null;
    if (bent) { frame = bent.frame; geom = bent.geom; curved = false; name = `Elbow Connector ${id - 1}`; }
    // (its own name, where it was given one)
    if (typeof r.name === 'string' && r.name.trim()) name = r.name.trim();
    // (its name in the tag only where it is one like PowerPoint's own, which isn't read from cNvPr;
    // else cNvPr has it, so a name changed in PowerPoint isn't put back from the tag)
    const { id: _, name: own, ...rest } = r;
    const keep = typeof own === 'string' && own.trim() && PPT_NAME.test(own.trim()) ? { ...rest, name: own.trim() } : rest;
    // with a print of its line as written, to tell whether PowerPoint changed it (native-print.ts)
    const lineXml = fragment(`<p:spPr>${geom}${ln}</p:spPr>`);
    const pr = lineXml ? spPrPrint(lineXml, 'look') : '';
    // (and how far the shapes an elbow is stuck to were turned as it was routed, for reading its frame back)
    const turns = r.elbow ? [r.from, r.to].map((g) => (g && turnOf ? turnOf(g.shape) : 0)) : [];
    const st = site(r.from), end = site(r.to);
    // (and which ends PowerPoint is told are joined, to tell one it took off from one it has no connection site for)
    const joined = r.from || r.to ? { joined: [!!st, !!end] } : {};
    const tag = this.addTags(path, { [TAG.connector]: JSON.stringify({ v: 1, a: ordered(keep), sid: r.id, el: id, ...(pr ? { pr } : {}), ...(turns.some((x) => x) ? { turns } : {}), ...joined }), ...this.apartTag(r, id) });
    const nvPr = `<p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr>`;
    // a curved arrow is a shape drawn along the curve (programs route a connector afresh, square),
    // and so is an elbow PowerPoint has no bent connector for: PowerPoint repairs a connector
    // drawn as a path by deleting the slide's contents
    if (curved) return `<p:sp><p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(name, r.hidden)}/><p:cNvSpPr/>${nvPr}</p:nvSpPr><p:spPr>${frame}${geom}${ln}</p:spPr></p:sp>`;
    const ends = `${st ? `<a:stCxn id="${st.id}" idx="${st.idx}"/>` : ''}${end ? `<a:endCxn id="${end.id}" idx="${end.idx}"/>` : ''}`;
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}"${nameAttrs(name, r.hidden)}/>${ends ? `<p:cNvCxnSpPr>${ends}</p:cNvCxnSpPr>` : '<p:cNvCxnSpPr/>'}${nvPr}</p:nvCxnSpPr>` +
      `<p:spPr>${frame}${geom}${ln}</p:spPr></p:cxnSp>`;
  }

  /** The groups of the slide being written that are not one group in PowerPoint: something else is stacked among their things. */
  private splitGroups = new Set<number>();
  /** The groups of the slide being written that all go in one element of it, such as a ChemDraw object of two molecules: PowerPoint has no group of one. */
  private loneGroups = new Set<number>();
  /** Those with things in more than one element (a picture that also holds what is outside the group counts). */
  private partedGroups = new Set<number>();
  /** The slide being written, as the tags of a group in more than one piece name it (its own id; 0 for none). */
  private onSlide = 0;
  /** The shapes of the slide being written that something names, or that name something (namedShapes). */
  private named = new Set<number>();
  /** The tags that say which shape this was, for one that something else on the slide names, and its group, for one PowerPoint can't have in it; none for the others. */
  private thingTag(s: Shape | undefined, el?: number): Record<string, string> {
    if (!s) return {};
    return {
      ...(this.named.has(s.id) ? { [TAG.thing]: String(s.id), ...(el !== undefined ? { [TAG.thingEl]: String(el) } : {}) } : {}),
      ...(s.kind !== 'table' ? this.apartTag(s, el) : {}),
    };
  }
  /** The tag that says which group a shape, line or text is in, where PowerPoint has that group in more than one piece; none for the others. */
  private apartTag(x: InGroup, el?: number): Record<string, string> {
    return x.grp !== undefined && this.splitGroups.has(x.grp) ? { [TAG.tableGroup]: this.groupTag(x, x.grp, el) } : {};
  }
  /** The tags of an ink object in such a group, by the first of its lines, as they go in its properties; '' for none. */
  private inkTags(from: string, line: Shape, el: number): string {
    const tags = this.apartTag(line, el);
    return Object.keys(tags).length ? `<p:custDataLst><p:tags r:id="${this.addTags(from, tags)}"/></p:custDataLst>` : '';
  }
  /**
   * The tag's value that says which group a thing is in, and whether PowerPoint has that group in more than one piece: with
   * the slide, the thing's own number and its element's (`el`, `e`) then, so a copy PowerPoint made of it is not taken for a piece of
   * the group; and the groups round it, outermost first (`p`), where it is in one inside another.
   */
  private groupTag(s: InGroup, g: number, el?: number): string {
    const split = this.splitGroups.has(g), p = s.grpPath && s.grpPath.length > 1 && s.grpPath[0] === g ? { p: s.grpPath } : {};
    if (split) this.pieceOf(g, s.id);
    return JSON.stringify({ g, ...(s.grpName ? { name: s.grpName } : {}), ...p, ...(split ? { apart: 1, on: this.onSlide, n: s.id, ...(el !== undefined ? { e: el } : {}) } : {}) });
  }
  /** The things of the slide being written whose tags say they are pieces of a group PowerPoint has in more than one, by the group. */
  private pieces = new Map<number, Set<number>>();
  private pieceOf(g: number, id: number): void {
    const had = this.pieces.get(g);
    if (had) had.add(id); else this.pieces.set(g, new Set([id]));
  }
  /** The tag that says which of the slide's groups the things of a structure's or scheme's picture are in; none when they are in no group. */
  private drawingGroupsTag(d: Doc, sel: Selection, el: number, members = false): Record<string, string> {
    const groups = drawingGroups(d, sel, this.splitGroups, this.onSlide, members, this.loneGroups, this.partedGroups);
    for (const x of groups) if (x.apart) { x.e = el; if (this.splitGroups.has(x.p[0])) this.pieceOf(x.p[0], x.id); }
    return groups.length ? { [TAG.drawingGroups]: JSON.stringify(groups) } : {};
  }

  /** A picture from image data, cropped as given, with its Picture Format settings (`pic`) as PowerPoint's, and its alt text. */
  private async picture(from: string, src: string, box: Rect, name: string, id: number, crop: Shape['crop'] | null, look?: PictureLook, pic?: Shape, alt = pic?.alt): Promise<string> {
    const p = await this.pictureParts(from, src, box, crop, look, pic, alt, undefined, id);
    return p ? picXml(id, name, p.blip, p.svg, box, p.crop, p.tags, p.look, p.descr, p.fx, p.more) : '';
  }

  /**
   * What `picture` puts in the file for a picture (its media, its tags) and says of it; null for one that can't be
   * written (said so). For a zoom (`zoom`) with the zoom's tag beside the picture's own, and its SVG drawn already. `el`: its element's number.
   */
  private async pictureParts(from: string, src: string, box: Rect, crop: Shape['crop'] | null, look?: PictureLook, pic?: Shape, alt = pic?.alt, zoom?: { tag: string; drawn?: Uint8Array }, el?: number): Promise<PicParts | null> {
    let mime: string, bytes: Uint8Array, came: string | undefined;
    try {
      ({ mime, bytes, ext: came } = fromDataUrl(src));
    } catch {
      this.pictureLost();
      return null;
    }
    if (brokenBitmap(mime, bytes)) { this.pictureLost(); return null; }
    // (a box whose width or height is no number, from a damaged file: the picture is left out and said so, rather
    // than written at a size PowerPoint takes for no length, as a video's poster with such a box is)
    if (!fitsEmu(box)) { this.pictureLost(); return null; }
    // (a photo turned by its Exif orientation goes in upright)
    ({ mime, bytes } = await uprightPicture({ mime, bytes }, this.opts.svgToPng));
    // (as it is written, so its print in the tags is of the file's own bytes)
    bytes = asPictureFile(mime, bytes);
    const ext = mediaExt({ mime, bytes, ext: came });
    // (a data address that holds no picture PowerPoint can open, data:text/plain: said with the others it loses)
    if (!ext) { this.pictureLost(); return null; }
    const fx = tidyFx(pic?.fx);
    // (and its link, as a shape's: a web page, a file, a slide or a show jump; worked out once the picture is known to be written, so one
    // that can't be leaves no relationship behind and its layout placeholder is still written, empty)
    // (a zoom whose own picture couldn't be written keeps its click to its slide)
    const more = (): PicMore => {
      const click = pic?.link ? this.hlink(pic.link) : '';
      return { rot: pic?.rot, ...(pic && flipsFreely(pic) ? { flipH: pic.flipH, flipV: pic.flipV } : {}), hidden: pic?.hidden, ...(zoom ? {} : { ph: this.picPlaceholder(pic) }), ...(click ? { click } : {}) };
    };
    const descr = alt?.trim() || undefined;
    // what Office can't show live goes in worked in. PowerPoint keeps the original as the blip's
    // layer only as an HD Photo (.wdp) and refuses a PNG there, so the original goes in a tag with
    // the settings (a picture beside it that nothing on the slide shows is dropped when PowerPoint
    // saves the file): PowerPoint shows the worked-in picture and this program gets the original back
    let baked: Uint8Array | null = null;
    if (pic && bakedPart(fx) && this.opts.bakePicture) { try { baked = await this.opts.bakePicture(pic); } catch { baked = null; } if (!baked) this.pictureLost(PICTURE_EFFECTS_NOTE); }
    const tagFor = (orig?: { bytes: Uint8Array; mime: string }, shown?: Uint8Array, svg?: Uint8Array) => {
      const t: Record<string, unknown> = {};
      if (fx?.bg?.tol !== undefined) t.tol = fx.bg.tol;
      if (orig) {
        t.orig = 'tag';
        // the picture the original belongs to (after Change Picture in PowerPoint it belongs to none)
        if (baked) t.print = bytesHash(baked);
        t.fx = { ...(fx?.bg ? { bg: fx.bg } : {}), ...(fx?.sharpen ? { sharpen: fx.sharpen } : {}) };
      } else if (fx?.bg || fx?.sharpen) {
        // not worked in (nothing here could draw it): the picture is the original, and the settings ride with it
        // (beside a print of that picture: after Change Picture in PowerPoint they belong to none)
        t.fx = { ...(fx.bg ? { bg: fx.bg } : {}), ...(fx.sharpen ? { sharpen: fx.sharpen } : {}) };
        if (shown) t.print = bytesHash(shown);
      }
      // a crystal structure keeps its data, so it opens in its window again
      const plate = pic?.plate ? { [TAG.plate]: JSON.stringify(pic.plate) } : {};
      const seen = shown ?? baked;
      // (and a cropped equation its LaTeX; each with a print of the picture it goes with)
      const math = pic?.math && seen ? { [TAG.math]: JSON.stringify(pic.math) } : {};
      const print = (pic?.math || pic?.plate) && seen ? { [TAG.picPrint]: `${svg ? `${bytesHash(svg)} ` : ''}${bytesHash(seen)}` } : {};
      const thing = this.thingTag(pic, el);
      return Object.keys(t).length || pic?.plate || Object.keys(math).length || zoom || Object.keys(thing).length ? this.addTags(from, { ...(Object.keys(t).length ? { [TAG.picture]: JSON.stringify({ v: 1, ...t }) } : {}), ...(orig ? { [TAG.pictureOrig]: dataUrl(orig.bytes, canonicalPicture(orig.mime)) } : {}), ...plate, ...math, ...print, ...thing, ...(zoom ? { [TAG.zoom]: zoom.tag } : {}) }) : null;
    };
    if (baked) {
      // (the original kept is the file's own, an SVG as the SVG itself, not a drawing of it at one size: it comes back as
      // sharp as it went, and no PNG of it is needed)
      const blip = this.addMedia(from, baked, 'png');
      return { blip, svg: null, crop, tags: tagFor({ bytes, mime }), look, descr, fx, more: more() };
    }
    if (ext === 'svg') {
      // PowerPoint shows the SVG; older programs the PNG beside it (300 dots per inch)
      // (a cropped one whole, as the SVG is: the crop is the same for both)
      const { w, h } = crop ? wholeSize({ ...box, crop }) : { w: box.x2 - box.x1, h: box.y2 - box.y1 };
      const k = Math.min(300 / 72, crop ? Math.max(1, MOST_PIXELS / Math.max(w, h, 1)) : Infinity);
      let png: Uint8Array;
      try {
        png = zoom?.drawn ?? await this.opts.svgToPng(new TextDecoder().decode(bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      } catch {
        // (a picture that can't be drawn is left out, said so once, and the rest of the deck is saved)
        this.pictureLost();
        return null;
      }
      return { blip: this.addMedia(from, png, 'png'), svg: this.addMedia(from, bytes, 'svg'), crop, tags: tagFor(undefined, png, bytes), look, descr, fx, more: more() };
    }
    const own = this.addMedia(from, bytes, ext, mime);
    return { blip: own, svg: null, crop, tags: tagFor(undefined, bytes), look, descr, fx, more: more() };
  }

  /** A title, text placeholder or text box. */
  private text(path: string, c: Caption, id: number, layout: LayoutId, styles: ReturnType<typeof textStyles>, phCount: Record<string, number>, doc: Doc, more: Record<string, string> = {}): string {
    const base = c.ph ? styles[c.ph] : undefined;
    const size0 = c.runs[0]?.size ?? base?.size ?? doc.style.captionSize;
    // (lines spaced as PowerPoint spaces them)
    const lay = layoutText({ ...(c.ph ? { ...c, runs: applyBase(c.runs, base) } : c), single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, this.measure);
    const firstSize = lay.lines[0] ? lay.lines[0].ascent / ASCENT : size0;
    // the box: the placeholder's own, or around the text, moved so PowerPoint's first baseline is ours
    const top = c.y - PPT_ASCENT * firstSize;
    const width = c.wrap ?? lay.boxWidth;
    const grown = (lay.box.y2 - (lay.lines[0]?.y ?? 0)) + PPT_ASCENT * firstSize + 0.1 * firstSize;
    const height = c.ph && c.boxH ? Math.max(c.boxH, lay.box.y2 - lay.box.y1) : c.fit && c.boxH ? Math.max(c.boxH, c.fit === 'shrink' ? 0 : grown) : grown;
    let box = { x1: c.x, y1: top, x2: c.x + Math.max(width, 1), y2: top + height };
    // (one lined up in its box as PowerPoint does it: that box, with its margins)
    const b = c.boxH !== undefined ? c.inBox : undefined;
    if (b) box = { x1: c.x - b.l, y1: c.y - b.dy, x2: c.x + Math.max(width, 1) + b.r, y2: c.y - b.dy + c.boxH! };
    // a PowerPoint text box: its own frame (size, anchor, margins), moved with its text and resized as it was here
    let ph = '', layoutVert: string | undefined;
    if (c.ph) {
      const k = c.ph === 'title' ? 'title' : 'body';
      const i = (this.phAt.get(c) ?? (phCount[k] = (phCount[k] ?? 0) + 1)) - 1;
      const def = layoutDef(this.deck.master, layout), forms = layoutPh(def);
      ph = k === 'title' ? (i === 0 && forms.title) || '<p:ph type="title"/>' : forms.bodies[i] ?? ''; // more text boxes than the layout has: plain text boxes
      if (ph) layoutVert = def.boxes.filter((x) => (x.ph === 'title') === (k === 'title'))[k === 'title' ? 0 : i]?.vert;
    }
    // (a placeholder written as a plain text box, with no layout placeholder to take what its frame
    // leaves to it, is placed afresh)
    const frame = c.ph && !ph ? null : frameNow(c, emu, {
      h: grown, w: lay.boxWidth, top,
      // (for a box the file says doesn't wrap, the text on one line per paragraph, as PowerPoint lays it out)
      free: () => {
        const one = layoutText({ ...c, ...(c.ph ? { runs: applyBase(c.runs, base) } : {}), wrap: undefined, single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, this.measure);
        return { h: (one.box.y2 - (one.lines[0]?.y ?? 0)) + PPT_ASCENT * firstSize + 0.1 * firstSize, w: one.boxWidth };
      },
    });
    if (frame) {
      const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(frame.xfrm);
      if (off) {
        const [x, y, w, h] = off.slice(1).map((v) => fromEmu(v));
        box = { x1: x, y1: y, x2: x + w, y2: y + h };
        // (text running down or up: the file's box is the other way round, so the text's is it turned back,
        // as the reader takes it)
        if (c.dir === 'vert' || c.dir === 'vert270') box = swapBox(box);
      }
    }
    // where the text starts in its box; turned text: the box moved so that PowerPoint, turning it
    // about its middle, puts the text where it is here (turned about where it starts)
    // (a kept frame stays where it is, turned: the text's start in it is where it is here turned back about
    // the frame's middle, as the reader turns it again)
    const mid0 = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const start = frame && c.rot ? turnAbout(c, mid0, -c.rot) : c;
    const o = [+(start.x - box.x1).toFixed(3), +(start.y - box.y1).toFixed(3)];
    if (c.rot && !frame) {
      const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
      const to = turnAbout(mid, c, c.rot);
      box = { x1: box.x1 + to.x - mid.x, y1: box.y1 + to.y - mid.y, x2: box.x2 + to.x - mid.x, y2: box.y2 + to.y - mid.y };
    }
    const explicit = c.ph ? null : { size: doc.style.captionSize, font: doc.style.captionFont || 'Arial' };
    const body = isEmptyText(c) && c.ph ? `<a:p><a:endParaRPr ${lang} dirty="0"/></a:p>` : this.paras(c.ph && c.ph !== 'title' && base?.size ? sizedLevels(c, this.deck.master, base.size) : c, explicit, base?.size ?? doc.style.captionSize, this.measure, this.hlink, this.clr);
    const wrap = c.wrap !== undefined || c.ph ? 'square' : 'none';
    // AutoFit: shrink text on overflow (at the size it is shrunk to here), a box that keeps its
    // size, or one that grows with its text
    const fit = c.fit === 'fixed' || (c.ph && c.fit !== 'shrink') ? '<a:noAutofit/>'
      : c.fit === 'shrink' ? `<a:normAutofit${lay.fontScale && lay.fontScale < 1 ? ` fontScale="${Math.round(lay.fontScale * 100000)}"` : ''}/>`
      : '<a:spAutoFit/>';
    const cols = c.cols && c.cols > 1 && c.wrap !== undefined ? ` numCol="${Math.round(c.cols)}"${c.colGap !== undefined ? ` spcCol="${emu(c.colGap)}"` : ''}` : '';
    // (a placeholder takes its layout's direction, and says which way its text runs only where its slide gave it one
    // of its own, ownDir: 19.3.1.36 ph. A file this program wrote then says so again when it is opened here.)
    const vert = !c.ownDir && c.dir === dirOf(layoutVert) ? '' : ` vert="${c.dir ?? 'horz'}"`;
    const kept = c.ph && frame ? noShrink(frame.bodyPr) : frame?.bodyPr;
    // (in the frame it came with, whose direction may have been that of the layout it came with)
    const bodyPr = kept === undefined ? `<a:bodyPr wrap="${wrap}"${vert} ${boxAttrs(b, cols)}>${fit}</a:bodyPr>` : withVert(kept, c.dir, vert);
    // the caption's exact settings, used when it comes back unchanged from PowerPoint
    const plain = c.runs.map((r) => r.text).join('');
    const at = [box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1].map((v) => +v.toFixed(2));
    const txBody = `<p:txBody>${bodyPr}<a:lstStyle/>${body}</p:txBody>`;
    // and a print of the text as written (how each piece looks), to tell whether PowerPoint changed it (native-print.ts)
    const pr = textPrint(fragment(txBody));
    // text running down or up: PowerPoint's box is the other way round, turned a quarter less,
    // with the text turned in it
    const quarter = c.dir === 'vert' ? 90 : c.dir === 'vert270' ? -90 : 0;
    const shape = quarter ? swapBox(box) : box;
    const rot = rotAttr((c.rot ?? 0) - quarter);
    const xfrmXml = frame?.xfrm ?? xfrm(shape, rot);
    // where the reader puts the text (ourText): the frame as written, in whole EMU, the start in it
    // turned about its middle; the tag says that, so a second save writes the same (F-P-001)
    const placed = ((): { x: number; y: number } => {
      const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xfrmXml);
      if (!m) return c;
      const [x, y, w, h] = m.slice(1).map((v) => fromEmu(v));
      const turn = Number(/<a:xfrm[^>]*\brot="(-?\d+)"/.exec(xfrmXml)?.[1] ?? 0) / 60000 + quarter;
      const read = { x1: x, y1: y, x2: x + w, y2: y + h };
      const b = quarter ? { ...read, ...swapBox(read) } : read;
      return turnAbout({ x: b.x1 + o[0], y: b.y1 + o[1] }, { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }, turn);
    })();
    const tag = this.addTags(path, { [TAG.text]: JSON.stringify({ c: ordered({ ...c, id: undefined, x: tagPt(placed.x), y: tagPt(placed.y) }), sid: c.id, plain, at, o, ...(pr ? { pr } : {}) }), ...this.apartTag(c, id), ...more });
    const name = c.name?.trim() || (c.ph === 'title' ? `Title ${id - 1}` : c.ph ? `Text Placeholder ${id - 1}` : `TextBox ${id - 1}`);
    const nvSp = ph
      ? `<p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(name, c.hidden)}/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}<p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr></p:nvSpPr>`
      : `<p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(name, c.hidden)}/><p:cNvSpPr txBox="1"/><p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr></p:nvSpPr>`;
    const geom = ph ? '' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>';
    return `<p:sp>${nvSp}<p:spPr>${xfrmXml}${geom}</p:spPr>${txBody}</p:sp>`;
  }

  /**
   * A table as a PowerPoint table: its cells, joined cells and rules (the same per-cell borders
   * as a ChemDraw table), with its title and footnotes as text boxes above and below it. A tag
   * keeps the table as it was, used when PowerPoint has not changed its text.
   */
  private table(path: string, s: Shape, next: () => number, layout: LayoutId, styles: ReturnType<typeof textStyles>, phCount: Record<string, number>, doc: Doc): string {
    const t = s.table!;
    const lay = layoutTable(t, doc.style.captionSize, this.measure);
    const size = lay.size;
    const key = String(++this.tableKeys);
    const font = doc.style.captionFont || 'Arial';
    const sized = (runs: TextRun[], sz: number) => runs.map((r) => (r.size === undefined ? { ...r, size: sz } : r));
    const out: string[] = [];
    const part = (which: 'title' | 'notes', at: { x: number; y: number }, runs: TextRun[], sz: number) => {
      // (hidden with the table: a hidden ChemDraw object's table, Selection Pane)
      const c: Caption = { id: 0, x: s.x1 + at.x, y: s.y1 + at.y, runs: sized(runs, sz), justify: 'left', wrap: lay.width, ...(s.hidden ? { hidden: true } : {}) };
      out.push(this.text(path, c, next(), layout, styles, phCount, doc, { [TAG.tablePart]: JSON.stringify({ key, part: which }) }));
    };
    if (lay.title) part('title', lay.title, t.title!, size);

    const n = t.rows.length, m = t.cols.length;
    const lw = doc.style.lineWidth;
    const b = savedBorders(t, lw);
    const color = s.color ?? '#000000';
    // PowerPoint puts the first baseline its font's ascent below the cell's top margin
    const marT = Math.max(0, lay.padY - (PPT_ASCENT - ASCENT) * size), marB = Math.max(0, lay.padY - 0.05 * size);
    // (a theme color written back as one, as a shape's is)
    // (its style's colors are written as they are here, all of them: some are tints no theme color has, and half a style would follow other theme colors)
    const solid = (c: string, own: boolean) => `<a:solidFill>${(own ? this.clr : srgbXml)(c)}</a:solidFill>`;
    const ln = (side: string, l: CellLine | undefined) => l && l.w > 0
      ? `<a:${side} w="${emu(l.w)}" cap="flat" cmpd="sng" algn="ctr">${solid(l.color, !styled || !!s.color)}<a:prstDash val="solid"/><a:round/></a:${side}>`
      : `<a:${side} w="${emu(lw)}" cmpd="sng"><a:noFill/></a:${side}>`;
    const empty = (algn: string) => `<a:p><a:pPr algn="${algn}"/><a:endParaRPr ${lang} sz="${szOf(size)}" dirty="0"/></a:p>`;
    const algnOf = (j: string) => (j === 'center' ? 'ctr' : j === 'right' ? 'r' : j === 'justify' ? 'just' : 'l');
    // each cell's lines: the table style's (with their colours), or the rules in the drawing's colour
    const styled = !!slideCellLook(t, 0, 0);
    const known = styled && Object.values(PPT_STYLE_IDS).includes(t.style ?? '');
    const linesAt = (r: number, c: number): Partial<Record<Side, CellLine>> => {
      const o = coveringCell(t, r, c);
      // (the table's own line color, Style panel ▸ Line color, over the style's)
      if (styled) {
        const of = slideCellLook(t, o.r, o.c)!.lines;
        return s.color ? Object.fromEntries((Object.entries(of) as [Side, CellLine][]).map(([k, l]) => [k, { ...l, color }])) : of;
      }
      const x = b[r][c];
      const out: Partial<Record<Side, CellLine>> = {};
      for (const k of ['left', 'right', 'top', 'bottom'] as Side[]) if (x[k] > 0) out[k] = { w: x[k], color };
      return out;
    };
    const lines = t.rows.map((_, r) => t.cols.map((__, c) => linesAt(r, c)));
    const heavier = (a?: CellLine, z?: CellLine) => (!a ? z : !z ? a : z.w > a.w ? z : a);
    const rows: string[] = [];
    for (let r = 0; r < n; r++) {
      const tcs: string[] = [];
      for (let c = 0; c < m; c++) {
        const x = lines[r][c];
        // a line between two cells shows when either cell has it, so both say so
        const left = heavier(x.left, c > 0 ? lines[r][c - 1].right : undefined), right = heavier(x.right, c < m - 1 ? lines[r][c + 1].left : undefined);
        const top = heavier(x.top, r > 0 ? lines[r - 1][c].bottom : undefined), bottom = heavier(x.bottom, r < n - 1 ? lines[r + 1][c].top : undefined);
        const o = coveringCell(t, r, c);
        const look = styled ? slideCellLook(t, o.r, o.c) : null;
        const fill = cellFill(t, r, c);
        const tcPr = `<a:tcPr marL="${emu(lay.padX)}" marR="${emu(lay.padX)}" marT="${emu(marT)}" marB="${emu(marB)}" anchor="t">${ln('lnL', left)}${ln('lnR', right)}${ln('lnT', top)}${ln('lnB', bottom)}${fill ? solid(fill, !!t.rows[o.r]?.[o.c]?.fill) : '<a:noFill/>'}</a:tcPr>`;
        const align = cellAlign(t, r, c);
        if (o.r !== r || o.c !== c) {
          // a place covered by a joined cell: across (hMerge), down (vMerge) or both
          tcs.push(`<a:tc${o.c !== c ? ' hMerge="1"' : ''}${o.r !== r ? ' vMerge="1"' : ''}><a:txBody><a:bodyPr/><a:lstStyle/>${empty(algnOf(align))}</a:txBody>${tcPr}</a:tc>`);
          continue;
        }
        const cell = t.rows[r][c] ?? { runs: [] };
        const span = spanOf(t, r, c), down = rowSpanOf(t, r, c);
        // the style's text colour and bold: left to a style PowerPoint knows by its id, so the text
        // follows a style picked there as PowerPoint's own tables do (audit G2-04); written on the
        // runs only under "No Style, No Grid"
        const runs = known ? cell.runs.map((x) => (x.transparency && look?.color && x.color === undefined ? { ...x, color: look.color } : x)) : styledRuns(cell.runs, look);
        // (a heading's white is the style's too: black written for it would stay black on the style's dark fill;
        // where the style has no color of its own, black is left out only when the theme's text is black)
        const byStyle = known && (!!look?.color || (!this.deck.master.art?.theme && hex6(this.deck.master.textColor) === '000000'));
        const body = runs.some((x) => x.text)
          ? this.paras({ id: 0, x: 0, y: 0, runs, paras: cell.paras, justify: align }, { size, font, ...(byStyle ? { color: null } : {}) }, size, this.measure, this.hlink, this.clr)
          : empty(algnOf(align));
        tcs.push(`<a:tc${down > 1 ? ` rowSpan="${down}"` : ''}${span > 1 ? ` gridSpan="${span}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/>${body}</a:txBody>${tcPr}</a:tc>`);
      }
      rows.push(`<a:tr h="${emu(lay.ys[r + 1] - lay.ys[r])}">${tcs.join('')}</a:tr>`);
    }
    const grid = t.cols.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('');
    const id = next();
    // the cells carry every fill and line themselves, so PowerPoint shows the same whatever the
    // style id; a style PowerPoint knows by id is named so its gallery and options show it,
    // otherwise "No Style, No Grid"
    const { styleId, flags } = tableStyleOf(t);
    const tbl = `<a:tbl><a:tblPr${flags}><a:tableStyleId>${styleId}</a:tableStyleId></a:tblPr><a:tblGrid>${grid}</a:tblGrid>${rows.join('')}</a:tbl>`;
    // with prints of its text and its cells as written, to tell what PowerPoint changed (native-print.ts)
    // (the text's print leaves its links out: a link changed in PowerPoint is put on the cell's runs
    // as saved (relink, pptx-read.ts), which keeps what PowerPoint has no place for)
    const tblEl = fragment(tbl);
    const pr = tblEl ? slideTablePrint(tblEl) : null;
    const tag = this.addTags(path, { [TAG.table]: JSON.stringify({ v: 1, key, tc: 1, table: t, ...(styled && s.color ? { lc: s.color } : {}), plain: tableText(t), rh: t.rows.map((_, r) => emu(lay.ys[r + 1] - lay.ys[r])), ...(s.name?.trim() && PPT_NAME.test(s.name.trim()) ? { nm: s.name.trim() } : {}), ...(pr ? { pt: pr.text, pf: pr.frame } : {}) }), ...this.thingTag(s, id), ...(s.grp !== undefined ? { [TAG.tableGroup]: this.groupTag(s, s.grp, id) } : {}) });
    const frame = { x1: s.x1, y1: s.y1 + lay.ys[0], x2: s.x1 + lay.width, y2: s.y1 + lay.ys[n] };
    out.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}"${nameAttrs(s.name?.trim() || `Table ${id - 1}`, s.hidden, s.alt)}/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>` +
      `<p:nvPr><p:custDataLst><p:tags r:id="${tag}"/></p:custDataLst></p:nvPr></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${emu(frame.x1)}" y="${emu(frame.y1)}"/><a:ext cx="${emu(frame.x2 - frame.x1)}" cy="${emu(frame.y2 - frame.y1)}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">${tbl}</a:graphicData></a:graphic></p:graphicFrame>`);
    if (lay.notes) part('notes', lay.notes, t.notes!, size * NOTE_SCALE);
    return out.join('');
  }

  // ---------------------------------------------------------------- notes

  /**
   * What a notes page, Notes Master or Handout Master held besides its placeholders (Reader.notesArtwork),
   * as PowerPoint had it, with ids from `nextId` on, after the placeholders' (coordinators #712).
   */
  private notesShapesXml(path: string, kept: KeptXmlPart[] | undefined, nextId: number): string {
    // (each old id to its new one, so a connector between two of them still joins them: its stCxn
    // and endCxn name them by id; one to anything else, such as a placeholder, comes off)
    const ids = new Map<string, number>();
    const renumbered = (kept ?? []).map((k) => {
      // (a shape given in two forms, a Choice and its Fallback, has the one id in both, as PowerPoint writes it;
      // two shapes a file gave the same id get one each)
      // (one in a group too: from the outermost AlternateContent's start to its end)
      let depth = 0, forms: Map<string, number> | null = null;
      return fillRels(k.xml, (n) => (k.rels[n] ? this.keptRel(path, k.rels[n]) : ''))
        .replace(/<(\/?)(?:[\w.-]+:)?AlternateContent\b[^>]*>|(<(?:[\w.-]+:)?cNvPr\b[^>]*?\sid=")(\d+)"/g, (m: string, end: string | undefined, head: string | undefined, was: string) => {
          if (head === undefined) {
            if (end) { if (--depth <= 0) { depth = 0; forms = null; } } else if (depth++ === 0) forms = new Map();
            return m;
          }
          const now = forms?.get(was) ?? nextId++;
          forms?.set(was, now);
          if (!ids.has(was)) ids.set(was, now);
          return `${head}${now}"`;
        });
    });
    return renumbered.map((x) => x.replace(/<((?:[\w.-]+:)?(?:stCxn|endCxn))\b([^>]*?)\sid="(\d+)"([^>]*?)\/>/g, (_m, tag: string, a: string, was: string, b: string) => {
      const now = ids.get(was);
      return now === undefined ? '' : `<${tag}${a} id="${now}"${b}/>`;
    })).join('');
  }

  /** A slide's notes page: its notes as PowerPoint had them while they are unchanged, else as plain paragraphs. */
  private notesSlide(text: string, path: string, kept?: NotesKept, look?: NotesLook): string {
    // (PowerPoint's own, with its formatting, while neither the text nor its bold, italic and
    // underlined words were changed here: coordinators #231)
    const body = kept && kept.text === text && kept.xml && (kept.look === undefined || kept.look === notesLookKey(text, look)) ? fillRels(kept.xml, (n) => (kept.rels[n] ? this.keptRel(path, kept.rels[n]) : '')) : null;
    const paras = notesParagraphs(text, look).map((p) => {
      const pPr = p.bullet ? '<a:pPr marL="171450" indent="-171450"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>' : '';
      const runs = p.runs.map((r) => {
        const look = `${r.bold ? ' b="1"' : ''}${r.italic ? ' i="1"' : ''}${r.underline ? ' u="sng"' : ''}${r.strike ? ' strike="sngStrike"' : ''}`;
        return `<a:r><a:rPr ${lang}${look} dirty="0"/><a:t>${runTextXml(r.text)}</a:t></a:r>`;
      }).join('');
      return `<a:p>${pPr}${runs || `<a:endParaRPr ${lang} dirty="0"/>`}</a:p>`;
    }).join('');
    const shapes = this.notesShapesXml(path, kept?.shapes, 4);
    return `${HEAD}<p:notes ${XMLNS}><p:cSld><p:spTree>${GROUP}` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>` +
      `${body ?? `<p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody>`}</p:sp>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
  }
}

/**
 * Whether a slide gets a notes page: it has notes, or it had a notes page with no notes on it in
 * the file read (as PowerPoint makes when its notes pane is clicked) and still has none.
 */
function hasNotesPage(s: { notes: string; notesKept?: NotesKept }): boolean {
  // (or things of its own besides the notes: pictures, text boxes, shapes; coordinators #712)
  return !!s.notes.trim() || (!!s.notesKept && !s.notesKept.text && !s.notes) || !!s.notesKept?.shapes?.length;
}

/** One of a design template's shapes, as a plain PowerPoint shape in a slide layout. */
/** Whether a placeholder has a filled box about its own size stacked behind it. */
function boxedBehind(doc: Doc, c: Caption): boolean {
  if (!c.wrap || !c.boxH) return false;
  const b = roughCaptionBox(c, c.runs[0]?.size ?? 24);
  const w = b.x2 - b.x1, h = b.y2 - b.y1, near = 24;
  const boxes = [...doc.shapes.values()].filter((s) => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && s.filled && !s.hidden &&
    Math.abs(Math.abs(s.x2 - s.x1) - w) <= near && Math.abs(Math.abs(s.y2 - s.y1) - h) <= near &&
    Math.abs((s.x1 + s.x2) / 2 - (b.x1 + b.x2) / 2) <= near && Math.abs((s.y1 + s.y2) / 2 - (b.y1 + b.y2) / 2) <= near);
  if (!boxes.length) return false;
  const order = stackItems(doc);
  const at = (kind: string, id: number) => order.findIndex((it) => it.kind === kind && it.ids.includes(id));
  const mine = at('caption', c.id);
  return boxes.some((s) => { const k = at('shape', s.id); return k >= 0 && k < mine; });
}

/** The PowerPoint table style a table is saved with (by id), and its options (firstRow="1"…). */
function tableStyleOf(t: TableData): { styleId: string; flags: string } {
  const look = lookOf(t);
  const styleId = Object.keys(PPT_STYLE_IDS).find((g) => PPT_STYLE_IDS[g] === t.style) ?? '{2D5ABB26-0587-4C30-8999-92F81FD0307C}';
  const flags = slideCellLook(t, 0, 0)
    ? `${look.header ? ' firstRow="1"' : ''}${look.firstCol ? ' firstCol="1"' : ''}${look.lastCol ? ' lastCol="1"' : ''}${look.total ? ' lastRow="1"' : ''}${look.bandRows ? ' bandRow="1"' : ''}${look.bandCols ? ' bandCol="1"' : ''}`
    : t.head > 0 ? ' firstRow="1"' : '';
  return { styleId, flags };
}

/** The fill a table cell is saved with (its own, else its style's), for each place in the grid. */
function cellFill(t: TableData, r: number, c: number): string | undefined {
  const o = coveringCell(t, r, c);
  const own = t.rows[o.r][o.c];
  return own?.fill ?? (own?.noFill ? undefined : slideCellLook(t, o.r, o.c)?.fill);
}

/**
 * A table's look as PowerPoint's copy says it: style id, options and each cell's fill. What we
 * saved is told from what PowerPoint has after a change there (a new style, a fill cleared).
 */
export function tableLookKey(styleId: string, flags: string[], fills: (string | undefined)[][]): string {
  // (a style by which of ours it is: Medium Style 2 - Accent 2 has two ids, PowerPoint's and the one once written here)
  const id = styleId.toUpperCase();
  return [Object.hasOwn(PPT_STYLE_IDS, id) ? PPT_STYLE_IDS[id] : id, [...flags].sort().join(','), fills.map((row) => row.map((f) => (f ? hex6(f) : '-')).join(' ')).join('/')].join('|');
}

/**
 * PowerPoint's shapes whose connection sites are the middles of their sides in the order top,
 * left, bottom, right (their cxnLst), as our ports are (top, right, bottom, left).
 */
const SIDE_SITES = new Set(['rect', 'roundRect', 'diamond', 'flowChartProcess', 'flowChartAlternateProcess', 'flowChartDecision', 'flowChartTerminator',
  'flowChartPredefinedProcess', 'flowChartPreparation', 'flowChartInputOutput', 'flowChartDocument', 'flowChartManualOperation']);
const PORT_SITE = [0, 3, 2, 1];

/** The connection site of a shape (saved as PowerPoint id `sp`) a connector's end is stuck to, when PowerPoint has it in the same place. */
export function connectionSite(sh: Shape, port: number, sp: number): { id: number; idx: number } | null {
  if (sh.rot && sh.rot % 360) return null;
  const prst = sh.kind === 'geo' ? geoDef(sh.geo).prst : sh.kind === 'rect' ? (sh.rounded ? 'roundRect' : 'rect') : sh.kind === 'picture' && !sh.fx?.shape ? 'rect' : null;
  if (!prst || !SIDE_SITES.has(prst) || PORT_SITE[port] === undefined) return null;
  // (PowerPoint's sites are flipped with the shape, our connection points are not: the site shown on that side)
  const side = (port % 2 ? sh.flipH : sh.flipV) ? (port + 2) % 4 : port;
  return { id: sp, idx: PORT_SITE[side] };
}

/**
 * An elbow's route as PowerPoint's bent connector: the box from its start to its end, turned a
 * quarter when it sets off up or down, flipped so it runs from top left to bottom right, and
 * bentConnector2 to 5 (as many bends as it has) with where its middle legs run. Null when the
 * route isn't one of those (a straight line, too many bends, or no width to measure them by).
 */
export function bentConnector(route: Vec[]): { prst: string; adj: number[]; frame: string; geom: string } | null {
  const n = route.length - 1;
  if (n < 2 || n > 5) return null;
  const a = route[0], b = route[n];
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const turned = Math.abs(route[1].x - a.x) < 1e-6;
  // into the connector's own frame: centred, and turned back a quarter (screen x, y = -v, u)
  const local = route.map((p) => (turned ? { u: p.y - c.y, v: -(p.x - c.x) } : { u: p.x - c.x, v: p.y - c.y }));
  const s0 = local[0], s1 = local[n];
  const flipH = s1.u < s0.u, flipV = s1.v < s0.v;
  const q = local.map((p) => ({ u: flipH ? -p.u : p.u, v: flipV ? -p.v : p.v }));
  const W = q[n].u - q[0].u, H = q[n].v - q[0].v;
  // legs alternate across and down, starting across
  for (let k = 0; k < n; k++) {
    const du = Math.abs(q[k + 1].u - q[k].u), dv = Math.abs(q[k + 1].v - q[k].v);
    if (k % 2 === 0 ? dv > 1e-6 : du > 1e-6) return null;
  }
  const adj: number[] = [];
  const frac = (x: number, of: number) => Math.round((x / of) * 100000);
  if (n >= 3) { if (W < 0.5) return null; adj.push(frac(q[1].u - q[0].u, W)); }
  if (n >= 4) { if (H < 0.5) return null; adj.push(frac(q[2].v - q[0].v, H)); }
  if (n === 5) adj.push(frac(q[3].u - q[0].u, W));
  const prst = `bentConnector${n}`;
  const box = { x1: c.x - W / 2, y1: c.y - H / 2, x2: c.x + W / 2, y2: c.y + H / 2 };
  const attrs = `${turned ? ' rot="5400000"' : ''}${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}`;
  const geom = `<a:prstGeom prst="${prst}"><a:avLst>${adj.map((v, k) => `<a:gd name="adj${k + 1}" fmla="val ${v}"/>`).join('')}</a:avLst></a:prstGeom>`;
  return { prst, adj, frame: xfrm(box, attrs), geom };
}

/** tableLookKey of a table as saved here. */
export function savedTableLook(t: TableData): string {
  const { styleId, flags } = tableStyleOf(t);
  return tableLookKey(styleId, [...flags.matchAll(/(\w+)="1"/g)].map((m) => m[1]), t.rows.map((_, r) => t.cols.map((__, c) => cellFill(t, r, c))));
}

/**
 * A connector's place, path and line with its heads, as PowerPoint and Word (in groups) both write
 * them; `curved` when it is drawn along its path (a curve or an elbow) as a shape, not a connector.
 */
export function connectorSpPr(r: Arrow, lw: number, clr: ColourXml = srgbXml, turnOf?: TurnOf): { frame: string; geom: string; ln: string; curved: boolean } {
  const curved = !isElbow(r) && !!r.sweep;
  const pts = isElbow(r) ? elbowRoute(r, turnOf) : curved ? arrowPoints(r, 32, turnOf) : [r.tail, r.head];
  const b = boxOf(pts);
  const w = Math.max(b.x2 - b.x1, 0), h = Math.max(b.y2 - b.y1, 0);
  let geom: string, frame: string;
  if (isElbow(r) || curved) {
    const steps = pts.map((p, i) => [i ? 'L' : 'M', p.x - b.x1, p.y - b.y1] as GeoStep);
    geom = `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${geoPath(steps, Math.max(w, 0.01), Math.max(h, 0.01), ' fill="none"')}</a:pathLst></a:custGeom>`;
    frame = xfrm(b);
  } else {
    geom = '<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>';
    frame = xfrm(b, `${r.head.x < r.tail.x ? ' flipH="1"' : ''}${r.head.y < r.tail.y ? ' flipV="1"' : ''}`);
  }
  const width = r.lineWidth ?? lw;
  const end = (style: Arrow['headStyle']) => (style === 'none' ? '' : r.headType === 'angle' ? 'arrow' : 'triangle');
  // PowerPoint's "head end" is where the line starts, its "tail end" where it finishes
  const headEnd = end(r.tailStyle), tailEnd = end(r.headStyle);
  const ln = `<a:ln w="${emu(r.line === 'bold' ? width * 2.5 : width)}"><a:solidFill>${clr(r.color ?? '#000000')}</a:solidFill>${r.line === 'dashed' ? '<a:prstDash val="dash"/>' : ''}<a:miter lim="800000"/>` +
    `${headEnd ? `<a:headEnd type="${headEnd}"/>` : ''}${tailEnd ? `<a:tailEnd type="${tailEnd}"/>` : ''}</a:ln>`;
  return { frame, geom, ln, curved: curved || isElbow(r) };
}

/** A library shape's outline `w` × `h` points big: PowerPoint's preset when it has one, else a custom shape with these outlines (as PowerPoint and Word both write them). */
export function geoGeomXml(geo: string | undefined, w: number, h: number, adjust?: Shape['adjust']): string {
  const def = geoDef(geo);
  // (with the adjust values the file gave this preset, while it is still that preset)
  if (def.prst) return `<a:prstGeom prst="${def.prst}"><a:avLst>${adjust && adjust.prst === def.prst && isAdjustGd(adjust.gd) ? adjust.gd : ''}</a:avLst></a:prstGeom>`;
  const o = def.draw(w, h);
  const ta = textArea(def, 0, 0, w, h);
  // the text's box through guides (LibreOffice ignores a text box given as plain numbers)
  const f = (v: number, of: number) => Math.round((of > 0 ? v / of : 0) * 100000);
  return `<a:custGeom><a:avLst/><a:gdLst><a:gd name="txL" fmla="*/ w ${f(ta.x1, w)} 100000"/><a:gd name="txT" fmla="*/ h ${f(ta.y1, h)} 100000"/><a:gd name="txR" fmla="*/ w ${f(ta.x2, w)} 100000"/><a:gd name="txB" fmla="*/ h ${f(ta.y2, h)} 100000"/></a:gdLst><a:ahLst/><a:cxnLst/>` +
    '<a:rect l="txL" t="txT" r="txR" b="txB"/>' +
    `<a:pathLst>${geoPath(o.body, w, h, '')}${o.lines?.length ? geoPath(o.lines, w, h, ' fill="none"') : ''}</a:pathLst></a:custGeom>`;
}

/** How see-through an outline is, as its color's alpha ('' when solid; ECMA-376 Part 1, 20.1.2.3.1). */
const lineAlpha = (s: Shape): string => (lineClear(s) ? `<a:alpha val="${alphaPct(1 - lineClear(s))}"/>` : '');

/** An orbital's lobe shaded from its light to its rim, as a gradient out from the light: PowerPoint's runs on to the box's farthest corner, ours stops before it. */
function lobeGradient(s: Shape, w: number, h: number, srgb: (hex: string) => string): string | null {
  const shade = fillShade(s);
  if (!shade?.light) return null;
  // (tones this close together are an even change to the eye, and PowerPoint offers no more than 10 stops to edit)
  const even = (shade.steps ?? 0) > 5 ? { ...shade, steps: undefined } : shade;
  const { fx, fy, r } = radialSpan({ x: 0, y: 0, w, h }, true, shade.light), far = Math.hypot(Math.max(fx, w - fx), Math.max(fy, h - fy)) || 1, end = Math.min(1, r / far);
  const at = (v: number, of: number) => Math.round(Math.max(0, Math.min(1, v / (of || 1))) * 100000), stop = (t: number, c: string) => `<a:gs pos="${Math.round(t * 100000)}">${srgb(hex6(c))}</a:gs>`;
  const x = at(fx, w), y = at(fy, h);
  return `<a:gradFill rotWithShape="1"><a:gsLst>${shadeStops(even).map((g) => stop(g.at * end, g.color)).join('')}${end < 1 ? stop(1, shade.to) : ''}</a:gsLst><a:path path="circle"><a:fillToRect l="${x}" t="${y}" r="${100000 - x}" b="${100000 - y}"/></a:path></a:gradFill>`;
}

/** A design shape's place, outline, fill, line and effects (shadow, glow, reflection, soft edges, bevel), as PowerPoint and Word (in groups) both write them. */
export function geoSpPr(s: Shape, lw: number, clr: ColourXml = srgbXml): { box: Rect; geom: string; fill: string; ln: string; shadow: string } {
  const box = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
  const w = box.x2 - box.x1, h = box.y2 - box.y1;
  if (plainInk(s)) {
    // ink as an open line with round ends, as wide as the pen: PowerPoint fills a path by the
    // even-odd rule, which would leave holes where ink crosses itself
    const line = inkLine({ kind: 'geo', geo: s.geo, x1: 0, y1: 0, x2: w, y2: h })!;
    return {
      box, fill: '<a:noFill/>', shadow: '', geom: inkGeomXml(line.pts, w, h),
      ln: inkLnXml(line.width, s.transparency ?? 0, (inside) => clr(hex6(s.fillColor ?? s.color ?? '#000000'), inside)),
    };
  }
  const width = s.lineWidth ?? (s.bold ? lw * 2.5 : lw);
  const geom = geoGeomXml(s.geo, w, h, s.adjust);
  const fc = hex6(s.fillColor ?? s.color ?? '#000000');
  const clear = Math.max(0, Math.min(1, s.transparency ?? 0));
  const alpha = clear ? `<a:alpha val="${alphaPct(1 - clear)}"/>` : '';
  const fill = patternOrGradient(s, fc, alpha, clr) ?? lobeGradient(s, w, h, (c) => srgbXml(c, alpha)) ?? (!s.filled ? '<a:noFill/>'
    : s.fill === 'faded' ? `<a:solidFill><a:srgbClr val="${hex6(tint('#' + fc, FADE))}">${alpha}</a:srgbClr></a:solidFill>`
    : s.fill === 'shaded' ? `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="${hex6(tint('#' + fc, SHADE))}">${alpha}</a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="${fc}">${alpha}</a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>`
    : `<a:solidFill>${clr(fc, alpha)}</a:solidFill>`);
  const dash = s.dotted ? '<a:prstDash val="sysDot"/>' : s.dashed ? '<a:prstDash val="dash"/>' : '';
  const ln = width > 0 ? `<a:ln w="${emu(width)}"><a:solidFill>${clr(s.color ?? '#000000', lineAlpha(s))}</a:solidFill>${dash}<a:round/></a:ln>` : '<a:ln><a:noFill/></a:ln>';
  const sl = shadowLook(s, s.shadowSize ?? Math.max(2, 0.04 * Math.min(w, h)));
  const outer = s.shadow ? `<a:outerShdw${sl.blur ? ` blurRad="${emu(sl.blur)}"` : ''} dist="${emu(sl.distance)}" dir="${Math.round((((sl.angle % 360) + 360) % 360) * 60000)}" algn="tl" rotWithShape="0"><a:srgbClr val="${hex6(sl.colour)}"><a:alpha val="${alphaPct(sl.opacity)}"/></a:srgbClr></a:outerShdw>` : '';
  // (the shadow with the glow, reflection and soft edges, and the bevel)
  const shadow = effectsXml(s, outer);
  return { box, geom, fill, ln, shadow };
}

/** A group of shapes, its box the same inside as out (so the shapes keep their places). */
/** A group's name, where every member has the same one. */
function groupName(doc: Doc, g: number): string | undefined {
  let name: string | undefined, seen = false;
  for (const m of [doc.atoms, doc.captions, doc.arrows, doc.shapes] as Map<number, { grp?: number; grpName?: string }>[]) {
    for (const x of m.values()) {
      if (x.grp !== g) continue;
      const n = typeof x.grpName === 'string' ? x.grpName.trim() : '';
      if (!seen) { name = n; seen = true; } else if (n !== name) return undefined;
    }
  }
  return name || undefined;
}

export function groupXml(id: number, name: string, box: Rect, kids: string, nvPr = ''): string {
  const off = `<a:off x="${emu(box.x1)}" y="${emu(box.y1)}"/>`, ext = `<a:ext cx="${Math.max(0, emu(box.x2 - box.x1))}" cy="${Math.max(0, emu(box.y2 - box.y1))}"/>`;
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${xml(name)}"/><p:cNvGrpSpPr/><p:nvPr>${nvPr}</p:nvPr></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm>${off}${ext}<a:chOff x="${emu(box.x1)}" y="${emu(box.y1)}"/><a:chExt cx="${Math.max(0, emu(box.x2 - box.x1))}" cy="${Math.max(0, emu(box.y2 - box.y1))}"/></a:xfrm></p:grpSpPr>${kids}</p:grpSp>`;
}

/** Whether a line of ink has nothing PowerPoint's own ink has no place for (a name given to it is one). */
const inkOnly = (s: Shape): boolean => isPenInk(s) && !s.pen && plainInk(s) && s.x1 <= s.x2 && s.y1 <= s.y2 && !(['rot', 'flipH', 'flipV', 'link', 'alt', 'hidden', 'locked', 'text'] as const).some((k) => s[k]);

/** An ink object as its file had it (p:contentPart, ECMA-376 Part 1, 19.3.1.14, with [MS-PPTX]'s p14 properties), with its `lines` as shapes for programs that don't know ink (LibreOffice takes a choice that asks only for p14, and shows nothing of it: aink, Office 2016's ink, it leaves alone). */
function inkPartXml(id: number, rid: string, { ink, x, y }: KeptInk, tags: string, lines: string): string {
  return `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:p14="${NS_P14}" xmlns:aink="http://schemas.microsoft.com/office/drawing/2016/ink" Requires="p14 aink"><p:contentPart p14:bwMode="auto" r:id="${rid}"><p14:nvContentPartPr><p14:cNvPr id="${id}" name="${xmlAttr(ink.box.name ?? `Ink ${id - 1}`)}"${inkAlt(ink.box)}/><p14:cNvContentPartPr/><p14:nvPr>${tags}</p14:nvPr></p14:nvContentPartPr>` +
    `${inkXfrmXml('p14:xfrm', ink.box, x, y)}</p:contentPart></mc:Choice><mc:Fallback>${lines}</mc:Fallback></mc:AlternateContent>`;
}

function decorXml(sh: DecorShape, id: number): string {
  const nv = (name: string) => `<p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr>`;
  const solid = (c: string) => `<a:solidFill><a:srgbClr val="${hex6(c)}"/></a:solidFill>`;
  if (sh.kind === 'tri' || sh.kind === 'poly') {
    const xs = sh.pts.map((q) => q[0]), ys = sh.pts.map((q) => q[1]);
    const box = { x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) };
    const W = box.x2 - box.x1, H = box.y2 - box.y1;
    const pt = ([x, y]: [number, number]) => `<a:pt x="${emu(x - box.x1)}" y="${emu(y - box.y1)}"/>`;
    const path = `<a:moveTo>${pt(sh.pts[0])}</a:moveTo>${sh.pts.slice(1).map((q) => `<a:lnTo>${pt(q)}</a:lnTo>`).join('')}<a:close/>`;
    return `<p:sp>${nv(sh.kind === 'poly' ? 'Hexagon' : 'Triangle')}<p:spPr>${xfrm(box)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/>` +
      `<a:pathLst><a:path w="${emu(W)}" h="${emu(H)}">${path}</a:path></a:pathLst></a:custGeom>` +
      (sh.kind === 'poly' ? `<a:noFill/><a:ln w="${emu(sh.width)}">${solid(sh.color)}</a:ln>` : `${solid(sh.color)}<a:ln><a:noFill/></a:ln>`) + '</p:spPr></p:sp>';
  }
  if (sh.kind === 'line') {
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvCxnSpPr/><p:nvPr userDrawn="1"/></p:nvCxnSpPr>` +
      `<p:spPr>${xfrm({ x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2 })}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${emu(sh.width)}">${solid(sh.color)}</a:ln></p:spPr></p:cxnSp>`;
  }
  const fill = sh.kind === 'rect' ? solid(sh.color) : '<a:noFill/>';
  const ln = sh.kind === 'rect' ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${emu(sh.width)}">${solid(sh.color)}</a:ln>`;
  return `<p:sp>${nv('Rectangle')}<p:spPr>${xfrm(sh)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}${ln}</p:spPr></p:sp>`;
}

/** A picture as `picXml` writes it: its media's relationships, its tags' and its settings. */
interface PicParts { blip: string; svg: string | null; crop: Shape['crop'] | null; tags: string | null; look?: PictureLook; descr?: string; fx?: PictureFx; more: PicMore }

/** A zoom's picture (zoomPicture). */
interface ZoomPicture { fill: string; around: string; descr: string; tags: string; old: (id: number, name: string, rel: string) => string }

/** A picture's turn and whether it is hidden (Selection Pane). */
interface PicMore { rot?: number; flipH?: boolean; flipV?: boolean; hidden?: boolean; /** The picture placeholder it is in (its p:ph). */ ph?: string; /** What a click on it does (its a:hlinkClick). */ click?: string }

/** A picture's crop (a:srcRect), none when it isn't cropped. */
const srcRectXml = (crop: Shape['crop'] | null | undefined): string => (crop && (crop.l || crop.t || crop.r || crop.b)
  ? `<a:srcRect l="${Math.round(crop.l * 100000)}" t="${Math.round(crop.t * 100000)}" r="${Math.round(crop.r * 100000)}" b="${Math.round(crop.b * 100000)}"/>` : '');

/** A zoom's picture with PowerPoint's thin light gray line round it, unless it has a border of its own. */
const zoomLook = (look: PictureLook | undefined, fx: PictureFx | undefined): string => {
  const own = pictureLookXml(look, fx);
  if (look?.line) return own;
  const at = own.indexOf('<a:effectLst>');
  const line = '<a:ln w="3175"><a:solidFill><a:prstClr val="ltGray"/></a:solidFill></a:ln>';
  return at < 0 ? own + line : own.slice(0, at) + line + own.slice(at);
};

/**
 * A picture element: PNG (or another bitmap), optionally with an SVG PowerPoint shows instead,
 * and its Picture Format settings (sharpening and Remove Background are worked into the picture).
 */
function picXml(id: number, name: string, blipId: string, svgId: string | null, box: Rect, crop: Shape['crop'] | null, tagsId: string | null, look?: PictureLook, descr?: string, fx?: PictureFx, more: PicMore = {}): string {
  const exts = svgId ? `<a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="${NS_SVG}" r:embed="${svgId}"/></a:ext>` : '';
  const ext = exts ? `<a:extLst>${exts}</a:extLst>` : '';
  const src = srcRectXml(crop);
  const ph = more.ph ?? '';
  const nvPr = tagsId ? `<p:nvPr>${ph}<p:custDataLst><p:tags r:id="${tagsId}"/></p:custDataLst></p:nvPr>` : ph ? `<p:nvPr>${ph}</p:nvPr>` : '<p:nvPr/>';
  const cNv = `<p:cNvPr id="${id}"${nameAttrs(name, more.hidden)}${descr ? ` descr="${xmlAttr(descr)}"` : ''}`;
  return `<p:pic><p:nvPicPr>${more.click ? `${cNv}>${more.click}</p:cNvPr>` : `${cNv}/>`}<p:cNvPicPr><a:picLocks${ph ? ' noGrp="1"' : ''} noChangeAspect="1"/></p:cNvPicPr>${nvPr}</p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${blipId}">${blipEffectsXml(fx)}${ext}</a:blip>${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrm(box, rotAttr(more.rot) + flipAttrs(more))}${pictureLookXml(look, fx)}</p:spPr></p:pic>`;
}

/** A copy of shownOle's drawing with each text's and shape's own Hide as it is in `src` (the slide), for the CDXML tag and ChemDraw object. */
function withOwnHides(part: Doc, src: Doc): Doc {
  const out = new Doc();
  out.style = { ...part.style };
  out.background = part.background;
  out.restoreContents(part.contents());
  // (what the CDXML writer also reads from the copy: ChemDraw's kept objects and the stereo labels, ids being the same)
  out.kept = structuredClone(part.kept);
  out.stereo = part.stereo;
  for (const c of out.captions.values()) if (src.captions.get(c.id)?.hidden) c.hidden = true;
  for (const x of out.shapes.values()) if (src.shapes.get(x.id)?.hidden) x.hidden = true;
  return out;
}

/**
 * A drawing's own copy (extractDrawing's) with its ChemDraw objects' hidden marks taken off, so the
 * picture of an object hidden in PowerPoint's Selection Pane is drawn whole (the slide view leaves it
 * out); the object's frame is what is hidden. An object every part of which has a Hide of its own as
 * well (a text-only object hidden part by part before it was hidden as a whole) is drawn with them
 * shown, so it still has a picture and is saved; in one with anything else, a part's own Hide stays.
 * (withOwnHides gives the copy the CDXML tag and ChemDraw object are made from, each part's own Hide put back.)
 */
function shownOle(d: Doc): Doc {
  type Part = { ole?: OleMark; hidden?: boolean };
  const parts: Part[] = [...d.atoms.values(), ...d.captions.values(), ...d.arrows.values(), ...d.shapes.values()];
  // (the hidden objects with something not hidden on its own: atoms have no Hide of their own)
  const drawn = new Set<number>();
  for (const x of parts) if (x.ole?.hidden && !x.hidden) drawn.add(x.ole.id);
  for (const x of parts) {
    if (!x.ole?.hidden) continue;
    if (!drawn.has(x.ole.id)) delete x.hidden;
    const { hidden: _h, ...rest } = x.ole;
    x.ole = rest;
  }
  return d;
}

/**
 * A size kept from the file as it was written there, when it is a whole number of EMU from 0 to
 * 2147483647 (oleObj's imgW and imgH are ST_PositiveCoordinate32, ECMA-376 Part 1, 19.3.2.4); else null.
 */
const emuText = (v: string | undefined): string | null => (v && /^\d{1,10}$/.test(v) && Number(v) <= 2147483647 ? v : null);

/** The hash the CDX tag holds, of the drawing in an object's part (`prog`: the object's program, for a part that doesn't name it). */
function oleCdxHash(bin: Uint8Array, prog = ''): string {
  const cdx = chemdrawInObject(bin, prog);
  return cdx ? bytesHash(cdx) : '';
}

/** A drawing's CDXML as CDX, ChemDraw's own format, for a ChemDraw object; null when it can't be written. */
function chemdrawCdxOf(cdxml: string, notes?: string[]): Uint8Array | null {
  const told: string[] = [], boxes = grayBoxes(cdxml);
  if (boxes) told.push(grayBoxNote(boxes));
  try {
    const out = cdxmlToCdx(cdxml, told);
    if (notes) for (const n of told) if (!notes.includes(n)) notes.push(n);
    return out;
  } catch {
    return null;
  }
}

/** A picture's outline (rounded, or the shape it is cut to), border line and shadow, as PowerPoint's picture formatting. */
export function pictureLookXml(look: PictureLook | undefined, fx?: PictureFx): string {
  const round = Math.max(0, Math.min(0.5, look?.round ?? 0));
  // PowerPoint's roundRect corner: its adjustment is the radius over the shorter side, in 1/100000ths
  const geom = pictureGeomXml(fx, round ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(round * 100000)}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>');
  const ln = look?.line ? `<a:ln w="${emu(look.line)}"><a:solidFill><a:srgbClr val="${hex6(look.lineColor ?? '#000000')}"/></a:solidFill></a:ln>` : '';
  const sh = look?.shadow ? PICTURE_SHADOWS[look.shadow] : null;
  // down and to the right: the distance along 45 degrees
  const fxl = sh ? `<a:effectLst><a:outerShdw blurRad="${emu(sh.blur)}" dist="${emu(sh.off * Math.SQRT2)}" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="${alphaPct(sh.alpha)}"/></a:srgbClr></a:outerShdw></a:effectLst>` : '';
  return geom + ln + fxl;
}

/** A design shape's outline as a PowerPoint path, in its own box (w × h points). */
function geoPath(steps: GeoStep[], w: number, h: number, attrs: string): string {
  const pt = (x: number, y: number) => `<a:pt x="${emu(x)}" y="${emu(y)}"/>`;
  const out = steps.map((st) => {
    switch (st[0]) {
      case 'M': return `<a:moveTo>${pt(st[1], st[2])}</a:moveTo>`;
      case 'L': return `<a:lnTo>${pt(st[1], st[2])}</a:lnTo>`;
      case 'C': return `<a:cubicBezTo>${pt(st[1], st[2])}${pt(st[3], st[4])}${pt(st[5], st[6])}</a:cubicBezTo>`;
      default: return '<a:close/>';
    }
  });
  return `<a:path w="${emu(w)}" h="${emu(h)}"${attrs}>${out.join('')}</a:path>`;
}

/** PowerPoint's own patterns for ours (its pattern spacing is fixed). */
const PPT_PATTERN: Record<Pattern, string> = {
  hatch: 'wdUpDiag', backhatch: 'wdDnDiag', crosshatch: 'diagCross', horizontal: 'horz', vertical: 'vert', grid: 'cross', dots: 'pct20', 'dense-dots': 'pct50',
};

/**
 * A pattern (PowerPoint's nearest, over the fill colour, or over nothing) or a two-colour
 * gradient as PowerPoint fill XML; null for the other fills. PowerPoint can't put a pattern
 * over a gradient, so a pattern goes over the gradient's first colour.
 */
function patternOrGradient(s: Shape, fc: string, alpha: string, clr: ColourXml = srgbXml): string | null {
  // (ours by PowerPoint's nearest; any other word, a PowerPoint preset's name too, is shown here as no pattern (patternAngles),
  // so it is saved as the plain fill, never as prst="undefined")
  const prst = s.pattern && Object.hasOwn(PPT_PATTERN, s.pattern) ? PPT_PATTERN[s.pattern] : null;
  if (prst) {
    const fg = hex6(patternInk(s));
    const pc = patternClear(s);
    const fgAlpha = pc ? `<a:alpha val="${alphaPct(1 - pc)}"/>` : '';
    const bg = s.filled ? (s.fill === 'faded' ? srgbXml(tint('#' + fc, FADE), alpha) : clr(fc, alpha)) : '<a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr>';
    return `<a:pattFill prst="${prst}"><a:fgClr>${clr(fg, fgAlpha)}</a:fgClr><a:bgClr>${bg}</a:bgClr></a:pattFill>`;
  }
  if (s.filled && s.fill === 'gradient') {
    const to = hex6(s.fill2 ?? '#ffffff');
    const ang = ((((s.gradAngle ?? 90) % 360) + 360) % 360);
    const dir = s.gradRadial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round(ang * 60000)}" scaled="0"/>`;
    return `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0">${clr(fc, alpha)}</a:gs><a:gs pos="100000">${clr(to, alpha)}</a:gs></a:gsLst>${dir}</a:gradFill>`;
  }
  return null;
}

/** A box, oval or line as a PowerPoint shape. */
function shapeXml(s: Shape, id: number, lw: number, clr: ColourXml = srgbXml, click = ''): string {
  // (what a click on a box or an oval does; a line has no action here)
  const cNvPrEnd = click ? `>${click}</p:cNvPr>` : '/>';
  // (a box's, an oval's or a line's own width, as drawn here)
  const width = s.lineWidth ?? (s.bold ? lw * 2.5 : lw);
  const color = hex6(s.color ?? '#000000');
  const dash = s.dotted ? '<a:prstDash val="sysDot"/>' : s.dashed ? '<a:prstDash val="dash"/>' : '';
  if (s.kind === 'line') {
    const flips = `${s.x2 < s.x1 ? ' flipH="1"' : ''}${s.y2 < s.y1 ? ' flipV="1"' : ''}`;
    const box = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}"${nameAttrs(s.name?.trim() || `Line ${id - 1}`, s.hidden, s.alt)}/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
      `<p:spPr>${xfrm(box, flips)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${emu(width)}"><a:solidFill>${clr(color, lineAlpha(s))}</a:solidFill>${dash}</a:ln></p:spPr></p:cxnSp>`;
  }
  const box = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
  let geom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  if (s.kind === 'oval') geom = '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>';
  else if (s.rounded) {
    const r = Math.min(s.radius ?? 6 * lw, (box.x2 - box.x1) / 2, (box.y2 - box.y1) / 2);
    const adj = Math.round((r / Math.max(1e-6, Math.min(box.x2 - box.x1, box.y2 - box.y1))) * 100000);
    geom = `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>`;
  }
  // a fill of its own colour, faded (a light tint) or shaded (light to full colour)
  // (in full and checked, as every other color is written: a short #abc or a damaged tag's text is never written as it is)
  const fc = hex6(s.fillColor ?? s.color ?? '#000000');
  // (see-through: its colours' alpha, as Format Shape's Transparency writes it, ECMA-376 Part 1, 20.1.2.3.1)
  const clear = Math.max(0, Math.min(1, s.transparency ?? 0));
  const alpha = clear ? `<a:alpha val="${alphaPct(1 - clear)}"/>` : '';
  const srgb = (v: string) => (alpha ? `<a:srgbClr val="${v}">${alpha}</a:srgbClr>` : `<a:srgbClr val="${v}"/>`);
  const fill = patternOrGradient(s, fc, alpha, clr) ?? lobeGradient(s, box.x2 - box.x1, box.y2 - box.y1, (c) => srgbXml(c, alpha)) ?? (!s.filled ? '<a:noFill/>'
    : s.fill === 'faded' ? `<a:solidFill>${srgb(tint('#' + fc, FADE).slice(1).toUpperCase())}</a:solidFill>`
    : s.fill === 'shaded' ? `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0">${srgb(tint('#' + fc, SHADE).slice(1).toUpperCase())}</a:gs><a:gs pos="100000">${srgb(fc)}</a:gs></a:gsLst>${s.kind === 'oval' ? '<a:path path="circle"><a:fillToRect l="35000" t="30000" r="65000" b="70000"/></a:path>' : '<a:lin ang="2700000" scaled="0"/>'}</a:gradFill>`
    : `<a:solidFill>${clr(fc, alpha)}</a:solidFill>`);
  const outlined = !s.filled || (!!s.fillColor && s.fillColor.toLowerCase() !== (s.color ?? '#000000').toLowerCase());
  const ln = !outlined ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${emu(width)}"><a:solidFill>${clr(color, lineAlpha(s))}</a:solidFill>${dash}</a:ln>`;
  const shadow = s.shadow ? `<a:effectLst><a:outerShdw dist="${emu(s.shadowSize ?? 4 * lw)}" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="C0C0C0"/></a:outerShdw></a:effectLst>` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}"${nameAttrs(s.name?.trim() || `${s.kind === 'oval' ? 'Oval' : 'Rectangle'} ${id - 1}`, s.hidden, s.alt)}${cNvPrEnd}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(box, rotAttr(s.rot))}${geom}${fill}${ln}${shadow}</p:spPr></p:sp>`;
}

/** A picture placeholder in a layout, as PowerPoint writes one (its prompt is PowerPoint's own). */
function picPhShape(id: number, name: string, ph: string, box: Rect, lst: string): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrm(box)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle>${lst}</a:lstStyle><a:p><a:endParaRPr ${lang} dirty="0"/></a:p></p:txBody></p:sp>`;
}

/** A text's margins in its box and which way it is lined up in it, up and down (none, and at the top, for a box made here). */
const boxAttrs = (t: BoxText | undefined, cols = ''): string =>
  `lIns="${emu(t?.l ?? 0)}" tIns="${emu(t?.t ?? 0)}" rIns="${emu(t?.r ?? 0)}" bIns="${emu(t?.b ?? 0)}"${cols} rtlCol="0" anchor="${t?.anchor ?? 't'}"`;

const algnOf = (j: Caption['justify']): string => (j === 'center' ? 'ctr' : j === 'right' ? 'r' : j === 'justify' ? 'just' : 'l');

/** A placeholder's kept text styles with its first level lined up as its box is here (`usual`: how the master has it). */
function withAlgn(lst: string, algn: string, usual: string): string {
  const m = /<a:lvl1pPr\b([^>]*?)(\/?)>/.exec(lst);
  if (!m) return algn === usual ? lst : `<a:lvl1pPr algn="${algn}"/>${lst}`;
  const had = /\salgn="([^"]*)"/.exec(m[1])?.[1];
  if ((had ?? usual) === algn || (had === 'dist' && algn === 'just')) return lst;
  return lst.replace(m[0], () => `<a:lvl1pPr${m[1].replace(/\salgn="[^"]*"/, '')} algn="${algn}"${m[2]}>`);
}

/** A placeholder in a master or layout, with the prompt PowerPoint shows. */
function phShape(id: number, name: string, ph: string, f: Pick<Frame, 'x' | 'y' | 'w' | 'h' | 'text'>, prompt: string, lst = '', vert = 'horz'): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrm({ x1: f.x, y1: f.y, x2: f.x + f.w, y2: f.y + f.h })}${ph.includes('type="title"') || ph.includes('type="body"') ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ''}</p:spPr>` +
    `<p:txBody><a:bodyPr vert="${vert}" ${boxAttrs(f.text)}><a:noAutofit/></a:bodyPr><a:lstStyle>${lst}</a:lstStyle>` +
    `<a:p><a:r><a:rPr ${lang}/><a:t>${runTextXml(prompt)}</a:t></a:r><a:endParaRPr ${lang}/></a:p></p:txBody></p:sp>`;
}

/**
 * A slide's reference lines, or a References slide's list: a text box with a paragraph for each
 * reference, in the body font with the style's italics and bold, where the slide shows them
 * (anchored at the bottom, so lines PowerPoint wraps otherwise grow upwards).
 */
function refLinesShape(id: number, name: string, p: PlacedRefs, ink: string, tags: string): string {
  const h = Math.max(1, p.lines.length) * lineGap(p.size);
  const box = { x1: p.x, y1: p.top, x2: p.x + p.w, y2: p.top + h };
  const algn = p.align === 'right' ? 'r' : p.align === 'center' ? 'ctr' : 'l';
  const colour = `<a:solidFill><a:srgbClr val="${hex6(p.color ?? ink)}"/></a:solidFill>`;
  const run = (text: string, italic?: boolean, bold?: boolean) =>
    `<a:r><a:rPr ${lang} sz="${szOf(p.size)}"${italic ? ' i="1"' : ''}${bold ? ' b="1"' : ''} dirty="0">${colour}<a:latin typeface="+mn-lt"/></a:rPr><a:t>${runTextXml(text)}</a:t></a:r>`;
  // a paragraph for each reference: its lines as laid out here, joined again for PowerPoint to wrap
  const paras: string[] = [];
  let cur: string[] = [];
  let started = false;
  for (const l of p.lines) {
    const first = !!l.first;
    if (first && started) { paras.push(cur.join('')); cur = []; }
    started = true;
    if (!first && cur.length) cur.push(run(' '));
    for (const piece of l.pieces) if (piece.text) cur.push(run(piece.text, piece.italic, piece.bold));
  }
  if (cur.length) paras.push(cur.join(''));
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${p.list ? 't' : 'b'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
    paras.map((r) => `<a:p><a:pPr algn="${algn}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:pPr>${r}</a:p>`).join('') + '</p:txBody></p:sp>';
}

/** The footer or slide number box (in the master and layouts, and on each slide that shows it). */
function footerShape(id: number, name: string, ph: string, r: Rect, m: Master, text: string, onSlide = false): string {
  const isNum = ph.includes('sldNum'), isDate = ph.includes('type="dt"');
  // today's date as a field PowerPoint keeps up to date, in the form picked; a fixed date as text
  const run = isNum
    ? `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr ${lang}/><a:t>${runTextXml(text || '‹#›')}</a:t></a:fld>`
    : isDate && !m.dateFixed?.trim() ? `<a:fld id="{3E1A4C2B-7D9F-4B8E-9C61-2F0A5D7E8B13}" type="${safeDateFormat(m.dateFormat)}"><a:rPr ${lang}/><a:t>${runTextXml(text)}</a:t></a:fld>`
      : text ? `<a:r><a:rPr ${lang}/><a:t>${runTextXml(text)}</a:t></a:r>` : '';
  const algn = isNum ? 'r' : isDate ? 'l' : 'ctr';
  const lst = onSlide ? '' : `<a:lvl1pPr algn="${algn}"><a:defRPr sz="${szOf(m.footerSize)}"><a:solidFill><a:srgbClr val="${hex6(m.footerColor)}"/></a:solidFill></a:defRPr></a:lvl1pPr>`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>` +
    `<p:spPr>${onSlide ? '' : xfrm(r)}</p:spPr>` +
    `<p:txBody><a:bodyPr vert="horz" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/><a:lstStyle>${lst}</a:lstStyle>` +
    `<a:p><a:pPr algn="${algn}"/>${run}<a:endParaRPr ${lang}/></a:p></p:txBody></p:sp>`;
}

/** The master's title style. */
function titleLevel(m: Master): string {
  const f = masterFmt(m, 'title');
  return `<a:lvl1pPr algn="${algnOf(masterBoxes(m)[0].justify)}" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="${spacingPct(f.lineSpacing ?? 1)}"/></a:lnSpc>${spacingXml(f.spaceBefore, f.spaceAfter, true)}${levelBulletXml(f.bullet ?? 'none', 0)}` +
    `<a:defRPr sz="${szOf(m.titleSize)}" b="${m.titleBold ? 1 : 0}"${f.italic ? ' i="1"' : ''} kern="1200"><a:solidFill><a:srgbClr val="${hex6(m.titleColor)}"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr>`;
}

/** The longest side of the PNG beside a cropped SVG, whose whole can be far larger than what shows of it (pixels; never under 72 dots per inch). */
const MOST_PIXELS = 6000;

/** How large a level of the body text is beside the first (Master.bodyScale). */
const levelScale = (m: Master, level: number): number => (level > 0 ? m.bodyScale?.[level - 1] ?? 1 : 1);

/** The size of each level of the master's body text, as written (hundredths of a point). */
const levelSizes = (m: Master): number[] => Array.from({ length: 9 }, (_, l) => szOf(m.bodySize * levelScale(m, l)));

/** A text placeholder with the size it shows at written on its lines of a level PowerPoint has at another size (Master.bodyScale), and not on their own runs. */
function sizedLevels(c: Caption, m: Master, size: number): Caption {
  if (!m.bodyScale || !c.paras?.some((p) => p.level && levelScale(m, p.level) !== 1)) return c;
  let at = 0;
  const runs: TextRun[] = [];
  for (const r of c.runs) {
    for (const piece of r.text.split(/(\n)/)) {
      if (!piece) continue;
      // (a line break has the size of the line after it, which is an empty line's own)
      const level = c.paras[piece === '\n' ? at + 1 : at]?.level ?? 0;
      runs.push({ ...r, text: piece, ...(r.size === undefined && levelScale(m, level) !== 1 ? { size } : {}) });
      if (piece === '\n') at++;
    }
  }
  // (an empty first line has its size from what its text starts with)
  if (runs[0]?.text === '\n' && runs[0].size === undefined && levelScale(m, c.paras[0]?.level ?? 0) !== 1) runs.unshift({ text: '', size });
  return { ...c, runs };
}

/** The master's body text: bullets on every level, placed as on screen. */
function bodyLevels(m: Master): string {
  const em = m.bodySize;
  const f = masterFmt(m, 'body');
  const algn = algnOf(masterBoxes(m)[1].justify);
  const out: string[] = [];
  for (let l = 0; l < 9; l++) {
    const markLeft = l * 1.6 * em, textLeft = markLeft + 1.1 * em;
    // (the master's bullets and spacing, from Slide Master view; bullets on every level as they come)
    out.push(`<a:lvl${l + 1}pPr marL="${marginEmu(textLeft)}" indent="${indentEmu(markLeft - textLeft)}" algn="${algn}" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">` +
      `<a:lnSpc><a:spcPct val="${spacingPct(f.lineSpacing ?? 1)}"/></a:lnSpc>${spacingXml(f.spaceBefore, f.spaceAfter, false)}${levelBulletXml(f.bullet ?? 'bullet', l)}` +
      `<a:defRPr sz="${levelSizes(m)[l]}"${f.bold ? ' b="1"' : ''}${f.italic ? ' i="1"' : ''} kern="1200"><a:solidFill><a:srgbClr val="${hex6(m.textColor)}"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${l + 1}pPr>`);
  }
  return out.join('');
}

/** Points of spacing as PowerPoint takes them, hundredths of a point from 0 to 1584 points, and lines as thousandths of a percent up to 13,200% (ECMA-376 part 1, 20.1.10.77 and 20.1.10.78): a file with more is damaged to it. */
const spacingPts = (pt: number): number => Math.round(Math.max(0, Math.min(1584, pt)) * 100), spacingPct = (lines: number): number => Math.round(Math.max(0, Math.min(132, lines)) * 100000);

/** A paragraph's space before (always written, as PowerPoint's masters do) and after, in points. */
function spacingXml(before = 0, after = 0, pct: boolean): string {
  return `<a:spcBef>${pct && !before ? '<a:spcPct val="0"/>' : `<a:spcPts val="${spacingPts(before)}"/>`}</a:spcBef>${after ? `<a:spcAft><a:spcPts val="${spacingPts(after)}"/></a:spcAft>` : ''}`;
}

/** A level's bullet: none, a numbered list, or the bullet character for that level. */
function levelBulletXml(b: 'bullet' | 'number' | 'none', level: number): string {
  if (b === 'none') return '<a:buNone/>';
  if (b === 'number') return '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>';
  return `<a:buFont typeface="Arial"/><a:buChar char="${['•', '–', '•', '–', '»'][level % 5]}"/>`;
}

/** A layout placeholder's first level as its own look (Slide Master view) sets it. */
function lvl1Xml(f: PlaceholderFmt & { algn?: string; color?: string }): string {
  const marL = f.bullet === 'none' ? ' marL="0" indent="0"' : '';
  const rpr = [
    f.size ? ` sz="${szOf(f.size)}"` : '', f.bold !== undefined ? ` b="${f.bold ? 1 : 0}"` : '', f.italic !== undefined ? ` i="${f.italic ? 1 : 0}"` : '',
  ].join('');
  const kids = (f.color ? `<a:solidFill><a:srgbClr val="${hex6(f.color)}"/></a:solidFill>` : '') + (f.font ? `<a:latin typeface="${xmlAttr(f.font)}"/>` : '');
  return `<a:lvl1pPr${marL}${f.algn ? ` algn="${f.algn}"` : ''}>` +
    (f.lineSpacing !== undefined ? `<a:lnSpc><a:spcPct val="${spacingPct(f.lineSpacing)}"/></a:lnSpc>` : '') +
    (f.spaceBefore !== undefined ? `<a:spcBef><a:spcPts val="${spacingPts(f.spaceBefore)}"/></a:spcBef>` : '') +
    (f.spaceAfter !== undefined ? `<a:spcAft><a:spcPts val="${spacingPts(f.spaceAfter)}"/></a:spcAft>` : '') +
    (f.bullet ? levelBulletXml(f.bullet, 0) : '') +
    `<a:defRPr${rpr}>${kids}</a:defRPr></a:lvl1pPr>`;
}

/** Text that is not a title or placeholder (and the file's default). */
function defaultLevels(m: Master): string {
  const out = ['<a:defPPr><a:defRPr lang="en-US"/></a:defPPr>'];
  for (let l = 0; l < 9; l++) {
    out.push(`<a:lvl${l + 1}pPr marL="${l * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:srgbClr val="${hex6(m.textColor)}"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${l + 1}pPr>`);
  }
  return out.join('');
}

/** Where each object is in the slide's stacking order (`of`: its place, back first), or null while the usual layers hold. */
interface StackRanks { of(kind: StackItem['kind'], id: number): number; items: StackItem[] }

function stackRanks(doc: Doc): StackRanks | null {
  if (!usesStacking(doc)) return null;
  const items = stackItems(doc);
  const at = new Map<string, number>();
  items.forEach((it, i) => { for (const id of it.ids) at.set(`${it.kind} ${id}`, i); });
  return { items, of: (kind, id) => at.get(`${kind} ${id}`) ?? Infinity };
}

/**
 * A slide's structures and schemes, each with its place in the stacking order (its backmost
 * part's), split where something not in it is stacked between its parts and covers it, so each
 * piece goes in its own picture at its own place (a ChemDraw object stays whole).
 */
function splitStacked(doc: Doc, parts: SlideParts, rank: StackRanks): { sel: Selection; rank: number }[] {
  const out: { sel: Selection; rank: number }[] = [];
  const mine = new Map<StackItem, number>();
  parts.drawings.forEach((sel, k) => {
    for (const it of rank.items) {
      const hit = it.kind === 'structure' ? it.ids.some((id) => sel.atoms.has(id)) : it.kind === 'caption' ? sel.captions.has(it.ids[0]) : it.kind === 'arrow' ? sel.arrows.has(it.ids[0]) : sel.shapes.has(it.ids[0]);
      if (hit) mine.set(it, k);
    }
  });
  const boxes = new Map<StackItem, Rect | null>();
  const box = (it: StackItem) => { if (!boxes.has(it)) boxes.set(it, roughBox(doc, it)); return boxes.get(it)!; };
  const meets = (a: Rect | null, b: Rect | null) => !!a && !!b && a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  parts.drawings.forEach((sel, k) => {
    const members = rank.items.map((it, i) => ({ it, i })).filter((x) => mine.get(x.it) === k);
    if (!members.length) { out.push({ sel, rank: Infinity }); return; }
    const mark = parts.chemdraw.get(sel);
    if (mark && !mark.plain) { out.push({ sel, rank: members[0].i }); return; }
    let all: Rect | null = null;
    for (const m of members) { const b = box(m.it); if (b) all = all ? { x1: Math.min(all.x1, b.x1), y1: Math.min(all.y1, b.y1), x2: Math.max(all.x2, b.x2), y2: Math.max(all.y2, b.y2) } : b; }
    // runs of its parts with nothing of anything else's over it stacked in between
    let run: typeof members = [];
    const flush = () => {
      if (!run.length) return;
      const s: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
      for (const { it } of run) {
        if (it.kind === 'structure') for (const id of it.ids) { if (!sel.atoms.has(id)) continue; s.atoms.add(id); for (const b of doc.adj.get(id) ?? []) if (sel.bonds.has(b)) s.bonds.add(b); }
        else if (it.kind === 'caption') s.captions.add(it.ids[0]);
        else if (it.kind === 'arrow') s.arrows.add(it.ids[0]);
        else s.shapes.add(it.ids[0]);
      }
      // (a plain structure split up keeps its name and Hide on each piece: OleMark.plain)
      if (mark && run.length !== members.length) parts.chemdraw.set(s, mark);
      out.push({ sel: run.length === members.length ? sel : s, rank: run[0].i });
      run = [];
    };
    members.forEach((m, j) => {
      if (j > 0) {
        const between = rank.items.slice(members[j - 1].i + 1, m.i).filter((it) => mine.get(it) !== k);
        if (between.some((it) => meets(box(it), all))) flush();
      }
      run.push(m);
    });
    flush();
  });
  return out;
}

/** The theme: colours and the two fonts (titles and body). */
function theme(m: Master, name: string): string {
  // the template's two accent colours first, so PowerPoint's own shapes and charts pick them up
  const accents = [hex6(m.accent), hex6(m.accent2), '4F9A55', '8064A2', 'D9822B', '4BACC6'];
  const fmt = (inner: string) => `<a:solidFill><a:schemeClr val="phClr">${inner}</a:schemeClr></a:solidFill>`;
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  return `${HEAD}<a:theme xmlns:a="${NS.a}" name="${xml(name)}"><a:themeElements>` +
    `<a:clrScheme name="Chemweave"><a:dk1><a:srgbClr val="${hex6(m.textColor)}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>` +
    `<a:dk2><a:srgbClr val="1D2330"/></a:dk2><a:lt2><a:srgbClr val="EEF0F3"/></a:lt2>` +
    accents.map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('') +
    `<a:hlink><a:srgbClr val="${hex6(HLINK_COLOUR)}"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>` +
    `<a:fontScheme name="Chemweave"><a:majorFont><a:latin typeface="${xml(m.titleFont)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
    `<a:minorFont><a:latin typeface="${xml(m.bodyFont)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Chemweave"><a:fillStyleLst>${fmt('')}${fmt('<a:tint val="50000"/>')}${fmt('<a:shade val="80000"/>')}</a:fillStyleLst>` +
    `<a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst>${fmt('')}${fmt('<a:tint val="95000"/>')}${fmt('<a:shade val="90000"/>')}</a:bgFillStyleLst></a:fmtScheme>` +
    `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

/**
 * Master settings PowerPoint has no place for, kept in a tag (the logo is in the master itself,
 * and a template's artwork and theme in the master, layouts and theme: `artIds` says which shapes
 * are the artwork). `print` is what the master's own fonts, sizes and colors were saved as, so
 * that changes made to them in PowerPoint win when the file is read again.
 */
export function masterSettings(m: Master, artIds?: ArtIds): Partial<Master> & { artIds?: ArtIds; print?: MasterPrint } {
  // (backgrounds that are more than a colour are PowerPoint's own, in the master and title layout)
  const { logo: _logo, fill: _fill, art: _art, notesMasterShapes: _notes, handoutMasterShapes: _handout, notesTheme: _notesTheme, handoutTheme: _handoutTheme, ...rest } = m;
  void _logo;
  void _fill;
  void _art;
  void _notes;
  void _handout;
  if (rest.titleSlide?.fill) {
    const { fill: _f, ...ts } = rest.titleSlide;
    void _f;
    rest.titleSlide = ts;
  }
  const colour = (c: string) => `#${hex6(c).toLowerCase()}`;
  const size = (v: number) => Math.round(v * 100) / 100;
  const print: MasterPrint = {
    titleFont: m.titleFont, bodyFont: m.bodyFont, titleSize: size(m.titleSize), bodySize: size(m.bodySize), bodyLevels: levelSizes(m).join(' '), titleBold: m.titleBold,
    titleColor: colour(m.titleColor), textColor: colour(m.textColor), ...(m.fill ? {} : { background: colour(m.background) }),
  };
  return { ...rest, print, ...(artIds && (artIds.theme || artIds.master?.length || Object.keys(artIds.layouts ?? {}).length) ? { artIds } : {}) };
}

/** PowerPoint's usual color map: light backgrounds, dark text. */
const USUAL_CLRMAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink' };

/** The deck as a PowerPoint file. */
export function writePptx(deck: DeckData, opts: PptxOptions): Promise<Uint8Array> {
  return new Writer(withCanvasesSplit(deck), opts).build();
}

/**
 * The deck with each canvas slide as a slide for each keyframe (canvas-export.ts), its sections
 * counting them, and Set Up Show's From/To range and custom shows naming them (coordinators #232):
 * a range or custom show with a canvas slide in it plays every slide it became.
 */
export function withCanvasesSplit(deck: DeckData): DeckData {
  if (!deck.slides.some((s) => s.canvas)) return deck;
  const split = deck.slides.map((s, i) => splitCanvas(s, deck.master, deck.size, i));
  let at = 0;
  const sections = deck.sections?.map((sec) => {
    const count = split.slice(at, at + sec.count).reduce((n, x) => n + x.length, 0);
    at += sec.count;
    return { ...sec, count };
  });
  // where each slide's slides start in the file
  const starts: number[] = [];
  let n = 0;
  for (const x of split) { starts.push(n); n += x.length; }
  const settings = deck.settings;
  let out = settings;
  if (settings?.show && (settings.show.from !== undefined || settings.show.to !== undefined)) {
    const sh = settings.show;
    const last = split.length;
    // (a number past the last slide stays as far past the file's last; one that isn't a slide's stays as it is)
    const at = (v: number, end: boolean) => (!Number.isInteger(v) || v < 1 ? v : v > last ? n + (v - last) : end ? starts[v - 1] + split[v - 1].length : starts[v - 1] + 1);
    const from = sh.from !== undefined ? at(sh.from, false) : undefined;
    const to = sh.to !== undefined ? at(sh.to, true) : undefined;
    out = { ...out, show: { ...sh, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) } };
  }
  if (settings?.customShows?.length) {
    // (each slide a canvas slide became needs an id for a custom show to name it: past every id there is)
    // (and past every id a custom show names, though its slide is gone)
    let next = 0;
    for (const x of split) for (const y of x) next = Math.max(next, y.id ?? 0);
    for (const c of settings.customShows) for (const id of c.slides) if (Number.isFinite(id)) next = Math.max(next, id);
    next++;
    for (const x of split) if (x.length > 1) for (const y of x) if (y.id === undefined) y.id = next++;
    const byId = new Map<number, number>();
    deck.slides.forEach((s, i) => { if (s.id !== undefined) byId.set(s.id, i); });
    out = {
      ...out,
      customShows: settings.customShows.map((c) => ({ ...c, slides: c.slides.flatMap((id) => { const i = byId.get(id); return i === undefined ? [id] : split[i].map((y) => y.id!).filter((v) => v !== undefined); }) })),
    };
  }
  return { ...deck, slides: split.flat(), ...(sections ? { sections } : {}), ...(out ? { settings: out } : {}) };
}

/**
 * The slide's Turn in 3-D views, for a tag (see TAG.turn3d), in the order the Spins standing for
 * them are written and read back: the click sequence first, then each trigger's, leaving out
 * animations that aren't written (`saved`: their object, and any trigger, went into the file).
 */
export function turnTag(anims: Anim[] | undefined, saved: (a: Anim) => boolean = () => true): Record<string, string> {
  const live = (anims ?? []).filter(saved);
  const turns = [...mainAnims(live), ...[...triggerSeqs(live).values()].flatMap((g) => g.anims)].filter((a) => a.effect === 'turn3d');
  return turns.length ? { [TAG.turn3d]: JSON.stringify(turns.map((a) => a.view ?? null)) } : {};
}

/**
 * The structures, texts and arrows hidden by themselves on a slide with a hidden figure (TAG.ownHidden), by the numbers they are saved with.
 * All of them, not only those the figure lists: it may list a part of a structure, and what lies in it is counted as its own on opening.
 */
function ownHiddenTag(doc: Doc): Record<string, string> {
  if (![...doc.shapes.values()].some((s) => s.hidden && isFigureFrame(s))) return {};
  const a = [...doc.atoms.values()].flatMap((x) => (x.ole?.plain && x.ole.hidden ? [x.id] : []));
  const c = [...doc.captions.values()].flatMap((x) => (x.hidden ? [x.id] : [])), r = [...doc.arrows.values()].flatMap((x) => (x.hidden ? [x.id] : []));
  return a.length || c.length || r.length ? { [TAG.ownHidden]: JSON.stringify({ a, c, r }) } : {};
}

/**
 * The slide's references by id (TAG.links): each thing that names others, with what it names, by
 * the ids things have on the slide as saved (a structure picture's drawing keeps them as its
 * elements' ids; text, connectors and shapes in their tags as `sid`). Null when there are none.
 */
function slideLinks(doc: Doc): string | null {
  const out: { k: RefKind; id: number; f: Record<string, unknown> }[] = [];
  const things: [RefKind, Map<number, object>][] = [['a', doc.atoms], ['b', doc.bonds], ['c', doc.captions], ['r', doc.arrows], ['s', doc.shapes]];
  for (const [k, m] of things) {
    for (const o of m.values()) {
      const x = o as Record<string, unknown> & { id: number };
      const f: Record<string, unknown> = {};
      for (const name of REF_FIELDS[k]) if (x[name] !== undefined) f[name] = x[name];
      if (Object.keys(f).length) out.push({ k, id: x.id, f });
    }
  }
  return out.length ? JSON.stringify(out) : null;
}

/** The shapes that a reference of the slide's (REF_FIELDS) names, or that have one. */
function namedShapes(doc: Doc): Set<number> {
  const out = new Set<number>();
  const note = (k: RefKind, id: number) => { if (k === 's') out.add(id); return id; };
  const things: [RefKind, Map<number, object>][] = [['a', doc.atoms], ['b', doc.bonds], ['c', doc.captions], ['r', doc.arrows], ['s', doc.shapes]];
  for (const [k, m] of things) {
    for (const o of m.values()) {
      const x = o as Record<string, unknown> & { id: number };
      for (const name of REF_FIELDS[k]) {
        if (x[name] === undefined) continue;
        note(k, x.id);
        remapField(k, name, x[name], note, false);
      }
    }
  }
  return out;
}

/**
 * A tag's object with its fields in one order (by name), so a thing read back and saved again
 * writes the same tag however its fields were put together (F-P-001).
 */
function ordered<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) as T;
}

/** A place in a tag, to a millionth of a point: no float noise (75.10000000000001) from reading it back (F-P-001). */
const tagPt = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * A placeholder's kept bodyPr with no AutoFit of its own or from its layout (noAutofit, as written
 * for a placeholder made here): its text is written at the size the file's shrinking gave it.
 */
export function noShrink(bodyPr: string): string {
  const fit = /<a:(?:noAutofit|normAutofit|spAutoFit)\b[^>]*?(?:\/>|>.*?<\/a:(?:normAutofit|spAutoFit)>)/;
  // (one that grows with its text, "Resize shape to fit text", shrinks none: it stays so)
  if (/<a:spAutoFit\b/.test(bodyPr)) return bodyPr;
  if (fit.test(bodyPr)) return bodyPr.replace(fit, '<a:noAutofit/>');
  if (/^<a:bodyPr[^>]*\/>$/.test(bodyPr)) return bodyPr.replace(/\/>$/, '><a:noAutofit/></a:bodyPr>');
  // (after a text warp, where the schema puts it)
  const warp = /<\/a:prstTxWarp>|<a:prstTxWarp[^>]*\/>/;
  return warp.test(bodyPr)
    ? bodyPr.replace(warp, (m) => `${m}<a:noAutofit/>`)
    : bodyPr.replace(/^(<a:bodyPr[^>]*>)/, (m) => `${m}<a:noAutofit/>`);
}
