// Opening PowerPoint files (.pptx) as slides, from the published Office Open XML standard
// (ECMA-376, PresentationML).
//
// Files saved here come back exactly: structures from the drawing each picture carries, text
// from the settings each text box carries (unless it was changed in PowerPoint, when the
// PowerPoint text is used), and the slide master from its settings. Files from PowerPoint
// come in as editable text (with its formatting, worked out the way PowerPoint does, through
// the slide's layout, master and theme), pictures (with their cropping), and boxes, ovals,
// lines, arrows and tables. What has no place here yet (charts, rotated things) is noted in
// warnings, never refused.

import { MOST_UNPACKED } from './inflate-capped';
import { drawingInSvg, svgWithoutDrawing, mergeDrawing, oleIdsBack, olePrint, picturePrint, readOleIds, type KeptOle, type KeptPicture, type MergedIds } from './ole-kept';
import type { Measure, Selection } from '../editor/arrange';
import { fillFrameMembers, frameMembers, isFigureFrame } from '../editor/frames';
import { followIds, READING_IDS, remapField, remapKept, REF_FIELDS, wellFormedField, type RefKind } from './remap-refs';
import { restoreSteps } from './step-tag';
import { fromDataUrl } from '../render/images';
import { patternInk } from '../render/fills';
import type { PinnedComment } from '../document/comments';
import { COMMENT_REL, readCommentAuthors, readLegacyComments, readModernComments } from './pptx-comments';
import { Doc, Caption, Shape, TextRun, ParaStyle, Arrow, Contents, Placeholder, Justify, enhancedGroupsFrom, usedStereoGroups, stripBase, takesAction, type TableCell, type TableData, type Pin, type PictureFx, type BackgroundRemoval, type PictureLook, type Frame, type ShapeMath, type Media, type OleMark, type OrbitalTag, type Atom } from '../model';
import { layoutTable, NOTE_SCALE, OWN_MAX_COLS, OWN_WIDE_TABLE_NOTE } from '../table';
import { PPT_STYLE_IDS, slideCellLook, themeStyleColor, unstyledRuns } from '../deck/table-styles';
import { linesFromBorders, commonBorderWidth, tableBorders, tableShapeKey, sharedBorders, type Borders } from './cdxml-table';
import { turnAbout, normDegrees, DEG, type Vec, type Rect } from '../geom';
import { POINTS, rotation, selectionBox, snapshot, transform, mirrorX, mirrorY } from '../editor/arrange';
import { BULLETS, autoNumLabel, ListCounter, WINGDINGS_SIGNS } from '../text/paragraphs';
import { partKey, PackageError, PackageReader, NS, REL, kids, kid, rAttr, fromEmu, fromEmuOr, emuOf, bytesHash, sameBytes, runTextOf, isMadeAlt } from './ooxml';
import { contentsAlt } from '../accessibility';
import { PartRefused } from './xml';
import { sameData, inBoxDy, putInBox, type BoxText } from '../model';
import { SLIDE_SIZE_TYPES, TEXT_VERTS, FMT_TEXT, FMT_PARA, masterFmt, builtinLayout, isBuiltinLayout, layoutDef, type BuiltinLayout, type PlaceholderFmt } from '../deck/deck';
import { DEEP_KEPT, NO_TYPES_NOTE, readKeptParts, elementXml, relativeTarget, type KeptParts } from './kept-parts';
import { linkFromTarget, linkOnceSaved, officeTarget, slideOfLink, relinkValues } from '../links';
import { readCdxml, soundOrbitalTag, type ReadStats } from './cdxml';
import { soundChart, soundStyle, soundTable, storedContents, storedFields } from './clip-check';
import { FAR_NOTE, MAX_PLACE, nearPlace } from './far-places';
import { ObjectNotes, readChemdrawObject } from './chemdraw-object';
import { orbitalIdSource } from '../chem/orbitals';
import { chemdrawInObject, isChemDraw, readEmbedded, CHEMDRAW_PROG } from './ole-object';
import { RepeatRoom, xmlCost } from './repeat-room';
import type { Embedded } from '../document/document';
import { scalePasted } from './fit-drawing';
import { recordPicture } from '../render/picture';
import { iconPicture } from '../render/object-picture';
import { mapPin, mapArrowPins } from '../chem/pins';
import type { DocStyle } from '../style';
import { drawingInEmf } from '../render/emf';
import { imageSize, pictureMime, pictureDataUrl } from '../render/images';
import { placedSrc } from '../render/upright';
import { PICTURE_EXT, EXT_PICTURE, canonicalPicture, cleanExt, sniffPicture, brokenBitmap } from './picture-parts';
import { cropKeeps, wholeSize } from '../render/crop';
import { tidyFx } from '../render/picture-fx';
import { applyColorMods, customDash, dmlDegrees, dmlFraction, opacityOf, partsColorHex, systemColorHex, themeColorHex, themeSlotHex } from './dml-color';
import { readAdjustGd, readPictureFx, withLayerFx } from './picture-xml';
import { layoutText, caretPos, ASCENT, PPT_SINGLE } from '../text/layout';
import { Master, SlideSize, LayoutId, firstSlideNumber, type TemplateArt, type ArtLayer, type KeptRel, type KeptXmlPart, type NotesKept, defaultMaster, textStyles, slideDrawingStyle, slideBackground, slideColours, hasLayout, newLayoutId, deckLayouts, type LayoutDef, type PlaceholderBox, type PicturePlaceholder, type ThemeColor, type SectionCount, type DeckSettings, type SlideHF, type DateFormat, safeDateFormat, showsNumber, showsFooter, showsDate } from '../deck/deck';
import { templateName } from '../deck/templates';
import { backgroundColour, isPlain, sameBackground, type Background } from '../deck/background';
import { holderOf, readFill, readOneFill, slideSettingsPrint, type FillContext } from './pptx-background';
import { TAG, paraLines, PPT_NAME, PPT_ASCENT, slideEmuOk, arialMeasure, NS_A14, NS_M, swapBox, tableLookKey, savedTableLook, joinTagPieces, tagLooksCut, bentConnector, connectionSite } from './pptx-write';
import { mathText, ommlToTex, toOmml } from '../document/math';
import { shapeMathPicture, shapeMathSize } from '../deck/equation';
import { GEOS } from '../design/geo';
import { inkWidthPatch, isInk } from '../design/ink';
import { contentPartInk, inkChoice, type OfficeInk } from './inkml';
import { cleanDiagram, regroupedDiagram, typedInto } from '../design/diagrams';
import { crystalSrc, type PlateData } from '../design/plates';
import { soundPlateDSplit } from '../design/dsplit';
import { soundEnergyZeros } from '../design/energy';
import { cleanSmart } from '../chem/smart-scheme';
import { gluePoint, arrowPoints, elbowRoute, boxOf as pointsBox } from '../objects';
import { stackAsRead, type StackItem } from '../editor/stacking';
import { roughBox } from '../deck/split-slide';
import { effectPt, effectsIn, readEffects } from './pptx-effects';
import { isPlaceholderPng } from './picture-placeholder';
import { soundLevels, withoutBadNumbers, readRunKept, finishRunKept, readParaKept, finishParaKept, keptFrame, keptBox, wordUnderline, runKept, keptNow } from './pptx-keep';
import { readViewProps, readSlideGuides } from '../deck/guides';
import { handoutSetup, notesPageSetup, readMasterHF } from '../deck/notes-pages';
import { readShowPr, readCustShows } from '../deck/show-setup';
import { readPrintPr } from '../deck/print-settings';
import { NARRATION_NAME } from '../deck/narration';
import { readTransition, readTiming, readMediaTiming, type Transition, type Anim, type AnimTarget } from '../deck/animation';
import { mediaMime } from '../deck/media';
import { chartLostWarning, MAX_POINTS, ownChart, readChart, sameAsPart, withFileBook } from './office-chart';
import { freshBox, sizedBox, type ChartBox } from '../sheet/chart-box';
import { cleanLook, type RunLook } from '../sheet/rich-text';
import { NOTE_BULLET, notesCharLooks, notesLookOf, notesLookKey, type NotesLook } from '../deck/notes-look';
import { chartBoxPng } from '../render/chart-box-paint';
import { canvasTag, readCanvasTag, withCameraMoves, type CanvasData } from '../deck/canvas';
import { pictureReplaced, slidePrint, type CanvasKeep } from '../deck/canvas-export';
import { fragment, textPrint, spPrPrint, slideTablePrint, chartPrintMatches } from './native-print';
import { applyStyle, fromSymbolFont, hasSymbolSign, isSymbolFont, sliceRuns } from '../richtext';
import { cleanDeckRefs, cleanSlideRefs, type DeckRefs, type SlideRefs } from '../deck/slide-refs';
import { minOf, pushAll } from './min-max';
import { GROUP_LIMIT, groupNumberSource, groupsInUse, keptName } from '../group-numbers';
import { chiralShown } from '../chem/shown-configuration';
import { plainMeasure } from '../chem/reaction';
import { presetColorHex } from '../css-colors';

/** PowerPoint's shapes that are shapes in the library, by PowerPoint's name. */
const GEO_BY_PRST = new Map(GEOS.filter((g) => g.prst).map((g) => [g.prst!, g.id]));
/** PowerPoint shapes that come into slides as plain boxes and ovals (with their text beside them as text boxes). */
const PLAIN_PRST = new Set(['rect', 'roundRect', 'ellipse', 'snip1Rect', 'flowChartProcess', 'flowChartAlternateProcess']);

export interface PptxSlide extends SlideRefs { layout: LayoutId; contents: Contents; notes: string; notesKept?: NotesKept; notesLook?: NotesLook; transition?: Transition; anims?: Anim[]; comments?: PinnedComment[]; background?: Background; hideGraphics?: boolean; hidden?: boolean; hf?: SlideHF; canvas?: CanvasData; ownItems?: boolean }

/** How a slide made from a canvas slide's keyframe was marked when saved, and the print of what it holds now. */
interface PartRead {
  uid: string; index: number; count: number; print: string; now: string; keep?: CanvasKeep;
  /** The print of its background, transition and Hide Slide as saved (files saved since coordinators #710), and now. */
  look?: string; lookNow?: string;
  /** A picture was put in another's place since (pictureReplaced). */
  repictured?: boolean;
  /** Other theme colors were chosen since, and the slide uses one of them. */
  recolored?: boolean;
}

/**
 * Reading a file: a canvas slide saved as a slide for each keyframe comes back as the canvas
 * (`canvas`), or, for canvases whose slides PowerPoint changed, as those slides (`slides`).
 */
export interface PptxReadOptions { edited?: 'canvas' | 'slides' }
export interface PptxRead {
  size: SlideSize;
  master: Master;
  slides: PptxSlide[];
  /** Things that came in differently or not at all (shown to the person, never blocking). */
  warnings: string[];
  /** Saved from Design mode (opens there again). */
  design: boolean;
  /** The deck's sections, in order (none when the file has none). */
  sections?: SectionCount[];
  /** Set Up Show, and custom shows (naming their slides by their places in the deck). */
  settings?: DeckSettings;
  /** Canvas slides whose keyframes' slides were changed outside (in PowerPoint) since they were saved here. */
  canvasEdited?: number;
  /** Other programs' data in the file (custom XML, custom properties, add-ins' settings), to save back. */
  kept?: KeptParts;
  /** ChemDraw objects as the file has them (by OleMark id), to save back while they stay unchanged. */
  oleKept?: Map<number, KeptOle>;
  /** Structure pictures saved here, as the file has them (by picturePrint), to save back while their structures stay unchanged. */
  picKept?: Map<string, KeptPicture>;
}

/** A plain box or oval that needs a design shape to keep its look: a picture or gradient fill, or effects past a shadow. */
function fancyFill(spPr: Element | null): boolean {
  return !!(kid(spPr, 'blipFill') || kid(spPr, 'gradFill') || kid(spPr, 'sp3d', 'bevelT') || kids(effectsIn(spPr)).some((k) => k.localName !== 'outerShdw')) || fillClear(spPr) > 0;
}

/** The color element of a fill, a gradient stop or an effect (srgbClr, schemeClr...). */
const clrOf = (el: Element | null): Element | null => kids(el).find((k) => /Clr$/.test(k.localName)) ?? null;

/** How see-through a color element makes its color, 0 when solid. */
const clearOf = (clr: Element | null): number => +(1 - opacityOf(clr)).toFixed(3);

/** How see-through a shape's plain fill is (its color's alpha, as Format Shape's Transparency sets it): 0 when solid. */
const fillClear = (spPr: Element | null): number => clearOf(clrOf(kid(spPr, 'solidFill')));

/** How see-through a shape's gradient fill is, by its least see-through stop (a fill here has one amount: by another stop, a gradient that fades out would go whole): 0 when solid. */
const gradClear = (spPr: Element | null): number => {
  const stops = kids(kid(spPr, 'gradFill', 'gsLst'), 'gs');
  return stops.length ? stops.reduce((least, g) => Math.min(least, clearOf(clrOf(g))), 1) : 0;
};
/** Whether a gradient fill fades (its stops are not all as see-through as one another), which a fill here can't. */
const gradFades = (spPr: Element | null): boolean => {
  const least = gradClear(spPr);
  return kids(kid(spPr, 'gradFill', 'gsLst'), 'gs').some((g) => clearOf(clrOf(g)) - least > 0.005);
};

/** A part's extension, in lower case: what follows the last dot of its file name, "" for a name with none (not the whole path, "media/image1"). */
const partExt = (path: string): string => /\.([^./\\]+)$/.exec(path)?.[1].toLowerCase() ?? '';

/** Picture types a web page can show. */
export { imageSize };

/** Picture types a web page can show. */
export const SHOWABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml', 'image/bmp', 'image/webp', 'image/x-emf']);

/** Whether a picture's original kept in the file is damaged: a bitmap no program could show, or one of the usual kinds with no size to be read from its start. */
const unreadable = (mime: string, b: Uint8Array): boolean => brokenBitmap(mime, b) || (SHOWABLE.has(mime) && !/svg|emf/.test(mime) && !imageSize(b, mime));

// ---------------------------------------------------------------- positions

/** A picture's image (as a data URL), its size in pixels, its cropping, and how far in from each side of its box it sits (fractions of the box). */
interface BlipImage { src: string; px: { w: number; h: number }; crop: Shape['crop'] | null; mime: string; inset?: { l: number; t: number; r: number; b: number } }

/** A picture's box with its insets taken off. */
function inBox<B extends Rect>(box: B, inset: BlipImage['inset']): B {
  if (!inset) return box;
  const w = box.x2 - box.x1, h = box.y2 - box.y1;
  return { ...box, x1: box.x1 + inset.l * w, x2: box.x2 - inset.r * w, y1: box.y1 + inset.t * h, y2: box.y2 - inset.b * h };
}

/** Where a shape's own coordinates land on the slide (groups scale and move what they hold). */
/** A place's change of scale and position; in a group, `cx0` and `cy0` are where the group's own corner is in its children's space (a:chOff). */
interface Xf { sx: number; sy: number; tx: number; ty: number; cx0?: number; cy0?: number }
const IDENTITY: Xf = { sx: 1, sy: 1, tx: 0, ty: 0 };
const apply = (t: Xf, x: number, y: number): Vec => ({ x: t.tx + t.sx * x, y: t.ty + t.sy * y });

/** An xsd:boolean attribute's value: on for "1" and "true". */
const isOn = (v: string | null): boolean => v === '1' || v === 'true';
/** Points of spacing from hundredths of a point (a:spcPts, 0 to 1584 points, ECMA-376 part 1, 20.1.10.77); 0 for a damaged value. */
const spacingPt = (v: string): number => { const n = Number(v) / 100; return Number.isFinite(n) ? Math.min(1584, Math.max(0, n)) : 0; };

/** No flip of its own: a ChemDraw object's frame flip is not applied to its drawing (chemdrawObject). */
/** The width in points a line of no width (PowerPoint's thinnest) is drawn with here. */
const HAIRLINE = 0.25;
const UNFLIPPED = { flipH: false, flipV: false };
/** A shape's flips (PowerPoint's flipH and flipV on its a:xfrm), as Shape.flipH and flipV. */
const flips = (box: { flipH: boolean; flipV: boolean }): Pick<Shape, 'flipH' | 'flipV'> => ({ ...(box.flipH ? { flipH: true } : {}), ...(box.flipV ? { flipV: true } : {}) });

/** Shapes that look the same flipped either way (a flip of one changes nothing to warn of). */
const FLIP_SAME = new Set(['rect', 'roundRect', 'ellipse', 'flowChartProcess', 'flowChartAlternateProcess', 'octagon', 'plus', 'diamond', 'flowChartDecision', 'frame', 'donut', 'flowChartConnector']);
const FLIP_WARNING = 'Some flipped shapes and pictures came in unflipped.';
const STACKED_WARNING = 'Text stacked letter under letter (PowerPoint\'s Stacked text direction) is shown here running across. The direction is saved back with its shape or box, unless a text box is resized here.';
/**
 * The two text directions that stack one letter on top of another, which are shown here running
 * across (ECMA-376 Part 1, 20.1.10.82 ST_TextVerticalType: wordArtVert, and wordArtVertRtl, whose
 * columns go right to left). The rest of that list rotates the text, which this program can show.
 */
const STACKED_VERTS = new Set(['wordArtVert', 'wordArtVertRtl']);
/** A shape's text turned a quarter, which a shape (unlike a text box) shows running across here, and which is written back as the file had it. */
const TURNED_SHAPE_WARNING = 'Text turned a quarter in a shape (PowerPoint\'s Rotate All Text 90° and 270°) is shown here running across. The direction is saved back with the shape, so PowerPoint still rotates it.';
/**
 * The text directions that rotate a quarter turn clockwise: `vert`, `eaVert`, which stands East Asian
 * letters upright, and `mongolianVert`, which is `eaVert` with its lines going left to right
 * (ECMA-376 Part 1, 20.1.10.82). PowerPoint itself, LibreOffice and Apache POI all rotate these three.
 */
const ROTATED_VERTS = new Set(['vert', 'eaVert', 'mongolianVert']);
const BOX_WARNING = 'Some slide items had a position or size that could not be read, so a default was used.';
/** A structure, crystal structure or equation whose picture another program put something else in the place of. */
const PICTURE_CHANGED_NOTE = 'Structures whose picture was changed in PowerPoint came in as that picture.';

/**
 * The most levels of groups inside groups read with their own place and size (a real slide has a
 * few). What is in a group deeper is read into the group round it, placed as that group places it:
 * reading a group goes through the levels by calling itself, so a hostile file of hundreds of them
 * overflowed the stack.
 */
const MAX_GROUP_NESTING = 32;
/** The longest tag of a slide's or a drawing's groups read (thousands of groups; a file can say any number). */
const MAX_GROUPS_TAG = 1_000_000;
const DEEP_GROUPS_WARNING = `Groups nested more than ${MAX_GROUP_NESTING} levels deep were read as one group: what is in them is kept, the deeper groups' own place, size, turn and flip are not.`;
const DEEP_FLIP_CHIRAL_WARNING = `A structure in groups nested more than ${MAX_GROUP_NESTING} levels deep came in unflipped, though a group round it there is flipped: if it is chiral, the slide shows the other enantiomer.`;

/** A shape inside a group nested too deep (deepGroupShapes): whether the deeper groups round it mirror it, hide it, and the choice of contents (mc:AlternateContent) nearest round it there. */
interface DeepShape { el: Element; mirror: boolean; hidden: boolean; alt: Element | null }

/** Whether a group's cNvPr hides it (xsd:boolean). */
function hiddenGroup(g: Element): boolean {
  return isOn(kid(g, 'nvGrpSpPr', 'cNvPr')?.getAttribute('hidden') ?? null);
}

/**
 * The shapes inside a group nested too deep, its groups' shapes among them, in order, each
 * AlternateContent as the shape it chooses (shapeBranch, as a group not nested too deep chooses),
 * with what the deeper groups round each do to it (a flip one way, hidden); found without calling itself.
 */
function deepGroupShapes(group: Element): DeepShape[] {
  const out: DeepShape[] = [];
  const stack: DeepShape[] = [];
  const push = (e: Element, at: Omit<DeepShape, 'el'>) => { for (let c = e.lastElementChild; c; c = c.previousElementSibling) stack.push({ ...at, el: c }); };
  push(group, { mirror: false, hidden: false, alt: null });
  while (stack.length) {
    const d = stack.pop()!;
    const e = d.el;
    if (e.localName === 'grpSp') {
      const x = kid(e, 'grpSpPr', 'xfrm');
      const flip = isOn(x?.getAttribute('flipH') ?? null) !== isOn(x?.getAttribute('flipV') ?? null);
      push(e, { mirror: d.mirror !== flip, hidden: d.hidden || hiddenGroup(e), alt: d.alt });
    } else if (e.localName === 'AlternateContent') { const b = shapeBranch(e); if (b) push(b, { mirror: d.mirror, hidden: d.hidden, alt: e }); }
    else if (e.localName !== 'nvGrpSpPr' && e.localName !== 'grpSpPr' && e.localName !== 'extLst') out.push(d);
  }
  return out;
}
const FADE_WARNING = 'Some shapes\' gradients that fade out came in without the fade.';
const ACTION_WARNING = 'Some items\' actions on a click or on mouse over (Action Settings in PowerPoint) were left out.';
const PROGRAM_WARNING = 'Links that run programs or macros were left out.';
/** Whether an error is one of the reader's own refusals: the file is refused, never read in part. */
const refusal = (e: unknown): boolean => !(e instanceof Error) || e instanceof PartRefused || e instanceof PackageError;
/** The same for a part beside the slides (comments, a notes master, a SmartArt drawing): one that is only damaged XML costs just itself. */
const sideRefusal = (e: unknown): boolean => refusal(e) && !(e instanceof PartRefused && e.message.endsWith(' is not readable XML'));
/** What is said of parts beside the slides that are damaged, or not in the file at all. */
const TAGS_WARNING = 'Some of the data Chemweave and other programs keep beside the slides was damaged or missing and was left out; what it belongs to came in as PowerPoint shows it.';
const NOTES_WARNING = 'The speaker notes of some slides were damaged in this file or missing from it. The slides were read without them.';
const NOTES_ART_WARNING = 'Some notes pages were damaged in this file: their text was read, but the pictures and links on them were left out.';
const SHOW_WARNING = 'The Set Up Show and print settings of this file were damaged or missing, so the usual ones are used.';
const VIEW_WARNING = 'The view settings of this file (its guides and grid) were damaged or missing, so the usual ones are used.';
const AUTHORS_WARNING = 'The list of people who wrote this file\'s comments was damaged or missing and was left out; the comments were read without their authors\' names.';
const COMMENTS_WARNING = 'Some comments could not be read and were left out.';
const LAYOUT_WARNING = 'A slide layout could not be read and was left out; its slides use the nearest usual layout.';
const MASTER_WARNING = 'Some of the slide master could not be read, so the usual title and text settings were used for the rest of it.';
const THEME_WARNING = 'Some of the presentation\'s theme could not be read, so the usual colors and fonts were used for it.';
const ART_WARNING = 'Some of the template\'s artwork could not be read, so it isn\'t shown here.';
const ART_LOST_WARNING = 'Some of the template\'s artwork could not be read and was left out.';
const LINE_GRADIENT_WARNING = 'Gradient outlines came in as one color.';
const STYLE_FILL_WARNING = 'Gradient, pattern and picture fills from table styles came in as plain colors or were left out.';
const THEME_FILL_WARNING = 'Gradient, pattern and picture fills that shapes take from the theme came in as plain colors.';
const GROUP_FILL_WARNING = 'Fills that shapes take from their group came in as plain colors or were left out.';
const PIC_FILL_WARNING = 'Picture fills in shapes were left out.';
const PH_PIC_FILL_WARNING = 'Picture fills in placeholders were left out.';
const CELL_PIC_FILL_WARNING = 'Picture fills in table cells were left out.';
const CELL_FILL_WARNING = 'Gradient and pattern fills in table cells were left out.';
/** The most cells a presentation's tables are given that its file doesn't hold (rows shorter than their table's columns, filled out). PowerPoint writes every cell. */
const MAX_FILLED_CELLS = 100_000;
const FILLED_CELLS_WARNING = 'Some tables have rows with most of their cells missing. They were cut to their first rows.';

/** DrawingML's fills (ECMA-376 Part 1, 20.1.8: EG_FillProperties). */
const FILL_KINDS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']);
/** Those that aren't one color. */
const FANCY_FILLS = new Set(['gradFill', 'blipFill', 'pattFill']);
/** Whether a group a shape takes its fill from (a:grpFill) has one: its own, or that of the group round it. */
function groupFilled(sp: Element): boolean {
  for (let g = sp.parentElement; g; g = g.parentElement) {
    const f = kids(kid(g, 'grpSpPr')).find((k) => FILL_KINDS.has(k.localName));
    if (g.localName === 'grpSp' && f?.localName !== 'grpFill') return !!f && f.localName !== 'noFill';
  }
  return false;
}
/**
 * The fill a placeholder shows: its own, else the one of the nearest placeholder it takes after (its layout's, then
 * its master's, whose properties it takes where it has none of its own), else none.
 */
function shownFill(spPr: Element | null, from: Element[]): Element | null {
  for (const holder of [spPr, ...from.map((e) => kid(e, 'spPr'))]) {
    const f = kids(holder).find((k) => FILL_KINDS.has(k.localName));
    if (f) return f;
  }
  return null;
}
/**
 * A placeholder's own properties with those it takes from the ones it takes after (its layout's, then its master's):
 * its fill, outline, effects and shape, each its own where it has one (an outline is put together part by part), as
 * PowerPoint shows them. One with a style of its own (p:style) takes nothing from further up, since the style says it.
 * A picture fill is left out (PH_PIC_FILL_WARNING says so).
 */
function wholeBox(sp: Element, from: Element[]): { spPr: Element; style: Element | null } | null {
  const own = kid(sp, 'spPr');
  if (!own) return null;
  const all = [sp, ...from];
  const styled = all.findIndex((e) => kid(e, 'style'));
  const levels = (styled < 0 ? all : all.slice(0, styled + 1)).map((e) => kid(e, 'spPr'));
  const spPr = own.cloneNode(false) as Element;
  const add = (e: Element | null | undefined) => { if (e) spPr.appendChild(e.cloneNode(true)); };
  // (its place, and its shape, whatever the style)
  add(placeFrom(all));
  add(all.flatMap((e) => kids(kid(e, 'spPr'))).find((k) => k.localName === 'prstGeom' || k.localName === 'custGeom'));
  const fill = shownFill(levels[0], from.slice(0, levels.length - 1));
  if (fill && fill.localName !== 'blipFill') add(fill);
  else if (fill) spPr.appendChild(own.ownerDocument.createElementNS(NS.a, 'a:noFill'));
  const lines = levels.map((e) => kid(e, 'ln')).filter((e) => e !== null);
  if (lines.length) {
    const ln = lines[0].cloneNode(true) as Element;
    const part = (e: Element) => (FILL_KINDS.has(e.localName) ? 'fill' : e.localName);
    for (const above of lines.slice(1)) {
      for (const { name, value } of [...above.attributes]) if (!ln.hasAttribute(name)) ln.setAttribute(name, value);
      const has = new Set(kids(ln).map(part));
      for (const k of kids(above)) if (!has.has(part(k))) ln.appendChild(k.cloneNode(true));
    }
    spPr.appendChild(ln);
  }
  add(levels.map((e) => kid(e, 'effectLst') ?? kid(e, 'effectDag')).find((e) => e));
  add(levels.map((e) => kid(e, 'sp3d')).find((e) => e));
  return { spPr, style: styled < 0 ? null : kid(all[styled], 'style') };
}
const FLIP_CHIRAL_WARNING = 'A flipped structure came in mirrored, as the slide shows it: if it is chiral, that is the other enantiomer.';

/** The box of a shape (its a:xfrm or p:xfrm), in points on the slide. */
function boxOf(xfrmEl: Element | null, t: Xf, onBad?: () => void): (Rect & { rot: number; flipH: boolean; flipV: boolean }) | null {
  // (no a:xfrm at all is a missing place and size: kept in a default one, with a note, where `onBad` is given)
  if (!xfrmEl && !onBad) return null;
  const off = kid(xfrmEl, 'off'), ext = kid(xfrmEl, 'ext');
  // (a place or size that is missing, is no length, text or past ST_Coordinate's range: with `onBad` (a shape or picture, which is kept) that value is
  // the corner of the slide, or an inch, and `onBad` says so; without, no box: the shape is read as one with no a:xfrm)
  const at = [off?.getAttribute('x') ?? null, off?.getAttribute('y') ?? null, ext?.getAttribute('cx') ?? null, ext?.getAttribute('cy') ?? null].map((v) => (v === null ? NaN : fromEmu(v)));
  if (!at.every((n) => Number.isFinite(n))) {
    if (!onBad) return null;
    onBad();
    // (the corner is the slide's, or the group's: where its children's space starts)
    for (let i = 0; i < 4; i++) if (!Number.isFinite(at[i])) at[i] = i === 0 ? t.cx0 ?? 0 : i === 1 ? t.cy0 ?? 0 : 72;
  }
  const a = apply(t, at[0], at[1]);
  const w = at[2] * t.sx, h = at[3] * t.sy;
  return {
    x1: a.x, y1: a.y, x2: a.x + w, y2: a.y + h,
    rot: dmlDegrees(xfrmEl?.getAttribute('rot')),
    // (xsd:boolean: "1" or "true")
    flipH: isOn(xfrmEl?.getAttribute('flipH') ?? null), flipV: isOn(xfrmEl?.getAttribute('flipV') ?? null),
  };
}

// ---------------------------------------------------------------- colours

interface Theme { colors: Record<string, string>; major: string; minor: string }

/** A line end's length or width (a:headEnd/a:tailEnd len and w), as a share of a medium one; no prototype, as the name comes from the file. */
const END_SIZE: Record<string, number> = Object.assign(Object.create(null) as Record<string, number>, { sm: 0.6, med: 1, lg: 1.5 });
function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.padStart(6, '0').slice(-6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** How many mc:AlternateContent inside one another, round a paragraph or round a run in it, unwrapAlt reads into (deeper ones are not read, and inChosen says so). */
const ALT_LEVELS = 9;

/**
 * Elements as the program that reads them shows them, with each mc:AlternateContent (markup
 * compatibility, ECMA-376 part 3) replaced by what it chooses: the choice that holds an equation
 * (a14:m), else the fallback, else the first choice. PowerPoint wraps a paragraph with an equation
 * in one (and so can a run's place in a paragraph).
 */
export function unwrapAlt(list: Element[], depth = 0): Element[] {
  const out: Element[] = [];
  for (const k of list) {
    if (k.localName !== 'AlternateContent' || depth >= ALT_LEVELS) { out.push(k); continue; }
    pushAll(out, unwrapAlt(kids(altBranch(k)), depth + 1));
  }
  return out;
}

/**
 * A run's text (its a:t) as PowerPoint shows it (runTextOf), with the signs of the Symbol font as the characters they are: all
 * its characters where it is set in Symbol (a:latin), those of the private use area where Symbol is its font for signs (a:sym,
 * ECMA-376 Part 1, 21.1.2.3.10: Insert ▸ Symbol). `symbol`: Symbol is the font it has from its list style, layout or master.
 */
function runText(r: Element | null, symbol = false): string {
  const text = runTextOf(kid(r, 't')?.textContent ?? '');
  const rPr = kid(r, 'rPr'), all = symbol || inSymbolFont(rPr);
  if (!all && !isSymbolFont(kid(rPr, 'sym')?.getAttribute('typeface') ?? undefined)) return text;
  // (a code the font has no sign for stays as it is, and so does one that another font for signs, Wingdings, draws)
  const sym = kid(rPr, 'sym')?.getAttribute('typeface'), others = !!sym && !isSymbolFont(sym);
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0), coded = code >= 0xf020 && code <= 0xf0ff;
    const letter = coded ? String.fromCharCode(code - 0xf000) : ch, sign = fromSymbolFont(letter);
    if (coded) out += !others && (hasSymbolSign(letter) || code < 0xf07f) ? sign : ch;
    else out += all ? sign : ch;
  }
  return out;
}
/** Whether a run is set in the Symbol font itself (its text is then read as the characters it shows, in the font around it). */
const inSymbolFont = (rPr: Element | null): boolean => isSymbolFont(kid(rPr, 'latin')?.getAttribute('typeface') ?? undefined);

/**
 * A run's size in points from its sz (hundredths of a point): 1 to 4000 points (ECMA-376 Part 1, 21.1.2.3.9 sz);
 * 18 for one that is 0, negative or not a number.
 */
function runSizePt(sz: string | null | undefined): number {
  const n = Number(sz) / 100;
  return Number.isFinite(n) && n > 0 ? Math.min(4000, Math.max(1, n)) : 18;
}

/**
 * The branch of an mc:AlternateContent of shapes that is read: the version for programs that don't
 * know the newer form, else the newer one; but an equation (a14:m) and PowerPoint 2016's newer charts
 * (histograms, box charts) are read from their choice: their fallback is only a picture.
 */
function shapeBranch(k: Element): Element | undefined {
  const fb = kids(k, 'Fallback')[0];
  const choices = kids(k, 'Choice');
  const choice = choices.find((c) => c.getElementsByTagNameNS(NS_A14, 'm').length || Array.from(c.getElementsByTagNameNS('*', 'graphicData')).some((g) => /chartex/.test(g.getAttribute('uri') ?? '')));
  return choice ?? (fb && kids(fb).length ? fb : choices[0]);
}

/** The branch of an mc:AlternateContent that is read: the choice that holds an equation (a14:m), else the fallback, else the first choice. */
function altBranch(k: Element): Element {
  const choices = kids(k, 'Choice');
  const fb = kids(k, 'Fallback')[0];
  return choices.find((c) => c.getElementsByTagNameNS(NS_A14, 'm').length) ?? (fb && kids(fb).length ? fb : choices[0]);
}

/**
 * Whether an element is in the branch of each mc:AlternateContent around it that unwrapAlt reads (the same
 * choice, down to the same depth): text in the other branch is the picture's or a copy of the chosen
 * one's, not text there is. The mc:Choice of an equation's paragraph, an empty one, and a Fallback beside
 * a Choice with no equation (the only text there is) are all as unwrapAlt takes them.
 */
export function inChosen(el: Element): boolean {
  // (the choices between it and its paragraph, then between the paragraph and its text body: unwrapAlt reads each
  // stretch on its own, ALT_LEVELS deep, so one deeper than that in either is not read, whichever branch it is in)
  let stretch: Array<[Element, Element]> = [];
  const stretches = [stretch];
  let child: Element = el;
  for (let p = el.parentElement, n = 0; p && n < 10000; child = p, p = p.parentElement, n++) {
    if (p.localName === 'txBody') break;
    if (p.localName === 'p' && p.namespaceURI === NS.a) { stretches.push(stretch = []); continue; }
    if (p.localName === 'AlternateContent' && (child.localName === 'Choice' || child.localName === 'Fallback')) stretch.push([p, child]);
  }
  return stretches.every((st) => st.length <= ALT_LEVELS && st.every(([ac, branch]) => altBranch(ac) === branch));
}

/**
 * Whether an equation (a14:m) is in a paragraph of a text body, looking through the
 * mc:AlternateContent that may hold the paragraph (its mc:Choice) as well as the run's place.
 */
function inTxBody(m: Element): boolean {
  let p = m.parentElement;
  while (p && p.localName !== 'p') p = p.parentElement;
  p = p?.parentElement ?? null;
  // (up out of the choices: Choice, AlternateContent, and so on, bounded by the markup's own depth)
  for (let n = 0; p && (p.localName === 'Choice' || p.localName === 'Fallback' || p.localName === 'AlternateContent') && n < 32; n++) p = p.parentElement;
  return p?.localName === 'txBody';
}

/** A text body's paragraphs, those inside an mc:AlternateContent too. */
const paragraphsOf = (body: Element | null): Element[] => unwrapAlt(kids(body)).filter((k) => k.localName === 'p');

/** The colour in a fill or colour element (srgbClr, schemeClr…, with its changes: lighter, darker, more saturated…). */
function colorIn(el: Element | null, theme: Theme, clrMap: Record<string, string>, ph: string | null = null): string | null {
  if (!el) return null;
  const c = kids(el).find((k) => /Clr$/.test(k.localName));
  if (!c) return null;
  const v = c.getAttribute('val') ?? '';
  let hex: string | null = null;
  switch (c.localName) {
    case 'srgbClr': hex = v; break;
    // (phClr: the colour a theme's fill style is used with)
    case 'schemeClr': hex = v === 'phClr' ? ph : themeColorHex(theme.colors, v, clrMap); break;
    // (every preset ECMA-376 names, ltGray as much as black: ST_PresetColorVal, 20.1.10.48)
    case 'prstClr': hex = presetColorHex(v) ?? '000000'; break;
    case 'sysClr': hex = systemColorHex(c); break;
    case 'scrgbClr': case 'hslClr': hex = partsColorHex(c); break;
    default: return null;
  }
  if (!hex) return null;
  return applyColorMods(hex, kids(c));
}

/** A styled table read back: cell fills and text colours that only repeat its style are dropped. */
/**
 * Each column's alignment, from its cells' (the one most of its cells with text have), with each
 * cell's own only where it differs; null when the columns are as a table here has them by default
 * (the first left, the others centred). Changes the cells.
 */
function columnAligns(rows: TableCell[][], m: number): Justify[] | null {
  const out: Justify[] = [];
  for (let c = 0; c < m; c++) {
    const n = new Map<Justify, number>();
    for (const row of rows) { const x = row[c]; if (x?.align && x.runs.some((r) => r.text.trim())) n.set(x.align, (n.get(x.align) ?? 0) + 1); }
    out.push([...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (c === 0 ? 'left' : 'center'));
  }
  for (const row of rows) row.forEach((x, c) => { if (x.align === out[c]) delete x.align; });
  return out.every((j, c) => j === (c === 0 ? 'left' : 'center')) ? null : out;
}

/** The color of a background, for see-through colors over it (white where it is none that can be told). */
function paperColor(b: Background): string {
  const c = backgroundColour(b).toLowerCase();
  return /^#[0-9a-f]{6}$/.test(c) ? c : '#ffffff';
}

/**
 * A table read from PowerPoint with only what its style doesn't give: fills, colors and bold that repeat it are left to
 * it. Text with no color of its own (see Reader.text, inCell) has the style's, else `plain`, the color plain text has in
 * the style or the deck; black text, and Bold turned off, are kept where the style gives another (`oldBlack`: not black, which files
 * saved here once had on every run with no color of its own).
 */
function unstyle(t: TableData, plain: string, oldBlack = false): TableData {
  const rows = t.rows.map((row, r) => row.map((cell, c) => {
    const look = slideCellLook(t, r, c);
    const runs = unstyledRuns(cell.runs, look).map((x) => {
      const y = { ...x };
      if (!look?.color && y.color === undefined && y.text.trim()) y.color = plain;
      if (y.color === '#000000' && (!look?.color || oldBlack)) delete y.color;
      if (y.bold === false && !look?.bold) delete y.bold;
      // (what it kept goes with its color as it is now)
      return y.color === x.color ? y : finishRunKept(y);
    });
    const out: TableCell = { ...cell, runs: merge(runs, true) };
    if (out.fill && look?.fill && out.fill.toLowerCase() === look.fill.toLowerCase()) delete out.fill;
    // (a cell with no fill in a style that gives it none, or in no style, says nothing more by it)
    if (out.noFill && !look?.fill) delete out.noFill;
    return out;
  }));
  return { ...t, rows };
}

// ---------------------------------------------------------------- text formatting, as PowerPoint inherits it

/** List styles to look through, most specific first (the shape's own, its layout's, its master's, the defaults). */
type Chain = (Element | null)[];

/**
 * Which of a saved table's rows (or columns: `sets`, each its words in any order) each one now is, in the order they were
 * (undefined for a new one): one with the same words, or, some of them changed, with at least half of them. The most words matched.
 * As many as there were: ones between the same two others, as many as were there, are those (their words all changed).
 */
function sameLines(was: readonly string[][], now: readonly string[][], sets = false): (number | undefined)[] {
  const out = likeLines(was, now, sets);
  if (was.length !== now.length) return out;
  for (let j = 0, i = 0; j <= out.length;) {
    let end = j;
    while (end < out.length && out[end] === undefined) end++;
    const next = end < out.length ? out[end]! : was.length;
    if (next - i === end - j) for (; j < end; j++, i++) out[j] = i;
    j = end + 1;
    i = next + 1;
  }
  return out;
}
function likeLines(was: readonly string[][], now: readonly string[][], sets: boolean): (number | undefined)[] {
  const n = was.length, m = now.length, out = Array<number | undefined>(m).fill(undefined);
  const keys = was.map((x) => JSON.stringify(x)), nowKeys = now.map((x) => JSON.stringify(x));
  // (a huge table: only the rows with the same words, one after another)
  if (n * m > 250_000) {
    let next = 0;
    nowKeys.forEach((key, j) => { const k = keys.indexOf(key, next); if (k >= 0) { out[j] = k; next = k + 1; } });
    return out;
  }
  const words = (x: readonly string[]) => x.reduce((k, w) => k + (w.trim() ? 1 : 0), 0);
  const wasWords = was.map(words), nowWords = now.map(words);
  const like = (i: number, j: number): number => {
    const most = Math.max(wasWords[i], nowWords[j]);
    if (keys[i] === nowKeys[j]) return 2 * most + 1;
    let same = 0;
    if (sets) for (let a = 0, b = 0; a < was[i].length && b < now[j].length;) { if (was[i][a] === now[j][b]) { same++; a++; b++; } else if (was[i][a] < now[j][b]) a++; else b++; }
    else for (let k = 0; k < now[j].length; k++) if (now[j][k].trim() && now[j][k] === was[i][k]) same++;
    return same * 2 >= most ? same : 0;
  };
  // (best[i][j]: the most that the rows from i and from j on can match; of two ways that match as much, as with a yield changed to the
  // next row's, the one that leaves the rows nearer where they were)
  const whole = n * m + 1;
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), at = Array.from({ length: n }, () => new Float64Array(m));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const k = like(i, j) * whole;
    at[i][j] = k && k - Math.abs(i - j);
    best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], k ? at[i][j] + best[i + 1][j + 1] : 0);
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (at[i][j] && best[i][j] === at[i][j] + best[i + 1][j + 1]) { out[j] = i; i++; j++; } else if (best[i][j] === best[i + 1][j]) i++; else j++;
  }
  return out;
}
const lvlOf = (lst: Element | null, lvl: number) => (lst?.localName === 'pPr' ? lst : kid(lst, `lvl${lvl + 1}pPr`));

/** The first value an attribute has along the chain (the run or paragraph first, then each level). */
function inherit(own: Element | null, chain: Chain, lvl: number, get: (el: Element) => string | null, deep = false): string | null {
  const v = own ? get(own) : null;
  if (v !== null) return v;
  for (const lst of chain) {
    const l = lvlOf(lst, lvl);
    if (!l) continue;
    const x = get(deep ? kid(l, 'defRPr') ?? l : l);
    if (x !== null) return x;
  }
  return null;
}

/** The first element of a kind along the chain (bullet, spacing). */
function inheritEl(own: Element | null, chain: Chain, lvl: number, names: string[], deep = false): Element | null {
  const find = (el: Element | null) => kids(el).find((k) => names.includes(k.localName)) ?? null;
  const v = find(own);
  if (v) return v;
  for (const lst of chain) {
    const l = lvlOf(lst, lvl);
    if (!l) continue;
    const x = find(deep ? kid(l, 'defRPr') : l);
    if (x) return x;
  }
  return null;
}

// ---------------------------------------------------------------- the reader

/** The slides and notes pages kept as they are in the file while it is read (each is asked for a few times): 2,000 at once took over 700 MB. */
const SLIDES_KEPT = 100;
/** What makes things of a part's tags: a shape, or a slide or a chart part by its path (each kind apart: a file names its parts as it likes, so a path can't say which it is). */
type TagHolder = Element | { slide: string } | { chart: string } | null;
/** What has a tags part. */
interface TagHolders { slides: Set<string>; charts: Set<string>; shapes: WeakSet<Element>; none: boolean }
/** What the part of a slide with a footer, a number or a date has in it. */
const FOOTER_TEXT = /type\s*=\s*["'](?:sldNum|ftr|dt|[A-Za-z]{0,9}&)/;
/** The most characters of the tags parts given to more than one shape, all those after the first together (each tag counts as TAG_COST more). */
const SHARED_TAG_CHARS = 20_000_000, TAG_COST = 100;
/** The most things (atoms, bonds, shapes...) made from parts used in more than one place, all those after each part's first together. */
const MOST_AGAIN = 100_000;
/** Said when there is no more room for a drawing or an object used again. */
const AGAIN_WARNING = 'Some large structures or objects are shown many times in this file. Past a limit, they came in as pictures, or were left out where they had none.';
/** Said when slides, notes or comments a file lists again and again are left out. */
const PARTS_AGAIN_WARNING = 'This file uses the same slides, notes or comments in many places. Past a limit, the repeats were left out.';
/** Said when there is no more room for them. */
const SHARED_TAG_WARNING = 'Many shapes in this file use one large piece of Chemweave data. Past a limit, they came in as PowerPoint shows them.';
/** Said when some of Chemweave's data kept in the file's tags was cut short by PowerPoint, or a piece of it is missing. */
const CUT_TAG_WARNING = 'Some Chemweave data kept in this file (structures, text or picture settings saved with the slides) was cut short when PowerPoint saved it, as PowerPoint keeps at most about 5 million characters in each tag. What it belonged to came in as PowerPoint shows it.';

/** How much of what a text that doesn't wrap has more than its box's width goes out at the left, by its alignment. */
const OUT_LEFT: Record<Justify, number> = { left: 0, center: 0.5, right: 1, justify: 0 };

/** What a layout's own shapes say of it. */
type LayoutParts = Pick<LayoutDef, 'boxes' | 'pics' | 'fmt' | 'fmtRead'>;
/** PowerPoint's kinds of layout for the five built in here. */
const FIVE_TYPES = new Map<string, BuiltinLayout>([['title', 'title'], ['obj', 'title-content'], ['twoObj', 'two-content'], ['titleOnly', 'title-only'], ['blank', 'blank']]);

const SKIP_PH = new Set(['dt', 'ftr', 'sldNum', 'hdr', 'sldImg']);

interface PhInfo { type: string; idx: string | null }
const phOf = (sp: Element): PhInfo | null => {
  const ph = kid(sp, sp.localName === 'pic' ? 'nvPicPr' : 'nvSpPr', 'nvPr', 'ph');
  return ph ? { type: ph.getAttribute('type') ?? 'obj', idx: ph.getAttribute('idx') } : null;
};
const isTitle = (t: string) => t === 'title' || t === 'ctrTitle';
const isBody = (t: string) => !isTitle(t) && !SKIP_PH.has(t);

/** A gradient's stops in the order of their places. */
const gradStops = (grad: Element | null): Element[] => kids(kid(grad, 'gsLst'), 'gs').sort((a, b) => dmlFraction(a.getAttribute('pos'), 0) - dmlFraction(b.getAttribute('pos'), 0));
/** The stop of a gradient whose color stands for it where there can be only one: its last that shows, not one that is all but clear beside another (a gradient that fades out). */
function mainStop(grad: Element | null): Element | null {
  const stops = gradStops(grad).filter((g) => clrOf(g)).map((g) => ({ g, clear: clearOf(clrOf(g)) })), least = minOf(stops.map((x) => x.clear));
  return stops.filter((x) => x.clear <= least + 0.5).at(-1)?.g ?? null;
}

/** Whether a box's fill, outline or effects were changed in PowerPoint since it was saved here with this tag (false for a tag that has no print of them). */
function lookChanged(tag: string, spPr: Element | null): boolean {
  try {
    const pr = (JSON.parse(tag) as { pr?: unknown } | null)?.pr;
    return typeof pr === 'string' && pr !== spPrPrint(spPr, 'look');
  } catch { return false; }
}

/** A placeholder's text styles (its lstStyle's levels) as XML to keep, without numbers out of their range; none when it has none, or they point at other parts. */
function lstXml(sp: Element): string | undefined {
  const levels = kids(kid(sp, 'txBody', 'lstStyle')).filter((k) => /^lvl\dpPr$/.test(k.localName)).map(withoutBadNumbers).filter((k) => k !== null);
  if (!levels.length) return undefined;
  const ser = new XMLSerializer();
  // (without the a: namespace each level is given on its own, as the part it goes in has it)
  const xml = levels.map((k) => ser.serializeToString(k).replace(` xmlns:a="${NS.a}"`, '')).join('');
  return /\sr:(embed|id|link)=/.test(xml) ? undefined : xml;
}

/** Whether an a:xfrm says where its thing is and how large (one with neither, or half of it, is no place of its own). */
const placed = (xfrm: Element | null): xfrm is Element => !!kid(xfrm, 'off') && !!kid(xfrm, 'ext');

/**
 * The place a placeholder takes from these (its own box, its layout's, then its master's): the first whole one, turned and
 * flipped as the nearest before it that says so (an a:xfrm can have a turn alone), or else the first there is.
 */
const placeFrom = (from: Element[]): Element | null => {
  const all = from.map((e) => kid(e, 'spPr', 'xfrm')), at = all.findIndex(placed);
  if (at < 0) return all.find((x) => x) ?? null;
  const above = all.slice(0, at).filter((x) => x !== null);
  if (!above.some((x) => TURNS.some((k) => x.hasAttribute(k)))) return all[at];
  const out = all[at]!.cloneNode(true) as Element;
  for (const k of TURNS) { const v = above.find((x) => x.hasAttribute(k))?.getAttribute(k); if (v != null) out.setAttribute(k, v); }
  return out;
};
const TURNS = ['rot', 'flipH', 'flipV'];
/** Where a slide's box is: its own place, or for a placeholder with none, or half of one, its layout's or master's (`from`). `own`: in the space of the group it is in, not the slide's. */
function placeOn(sp: Element, from: Element[]): { xfrm: Element | null; own: boolean } {
  const mine = kid(sp, 'spPr', 'xfrm'), xfrm = placeFrom([sp, ...from]);
  return { xfrm, own: !xfrm || xfrm === mine };
}

/** Our placeholder kind for PowerPoint's. */
const phKind = (t: string): Placeholder => (isTitle(t) ? 'title' : t === 'subTitle' ? 'subtitle' : 'body');

interface Part { path: string; doc: Document; tree: Element | null }

class Reader {
  private r: PackageReader;
  warnings = new Set<string>();
  /**
   * What the deck's ChemDraw objects have that isn't shown yet (ReadStats.skipped), by the slide
   * read (its place in the file; -1 off the slides), added up once the slides are known: a canvas's
   * keyframe slides each have its objects, and are one slide here.
   */
  private oleNotes = new Map<number, ObjectNotes>();
  /** The place in the file of the slide being read (-1: none). */
  private slideAt = -1;
  private theme: Theme = { colors: {}, major: 'Arial', minor: 'Arial' };
  /** The theme's fill styles (backgrounds can use them) and where the theme is (for its pictures). */
  private themeFills: Element | null = null;
  private themePath: string | null = null;
  private clrMap: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
  /** The master's color map (a layout or slide can override it while it is read: clrMapOvr). */
  private masterClrMap: Record<string, string> = {};
  /** Files saved here: which shapes on the master and layouts are the template's artwork, and what the master was saved as (to see PowerPoint's changes). */
  private artIds: ArtIds | null = null;
  private masterPrint: MasterPrint | null = null;
  private master!: Part;
  private defaultText: Element | null = null;
  private ourMaster: Partial<Master> | null = null;
  /** The layout of the slide being read, when the file says (files saved here). */
  private curLayout: LayoutId | undefined;
  private design = false;
  /** The presentation's references, when this program saved the file. */
  private refs: DeckRefs | undefined;
  /** The slides' parts, the one being read, and the ids slides had here (files saved here), for links. */
  private slidePaths: string[] = [];
  private curPath = '';
  private slideIds = new Map<number, number>();
  private masterOut!: Master;
  private size: SlideSize = { w: 960, h: 540 };
  /** The slide's tables, placed once their titles and footnotes (separate text boxes) are known (`seq`: where the table is in the slide's order). */
  private tables: QueuedTable[] = [];
  /** The number the first slide has, when it isn't 1 (p:presentation firstSlideNum). */
  private firstNumber?: number;
  /**
   * Where the objects read from each shape on the slide came from (ids `from` to `to`), in the
   * order the slide lists its shapes, back to front; and the tables' places, which come in last.
   */
  private placed: { from: number; to: number; seq: number }[] = [];
  private tableSeq = new Map<number, number>();
  private tableParts = new Map<string, { title: Omit<Caption, 'id'>[]; notes: Omit<Caption, 'id'>[] }>();
  /** For a slide with animations: the object made from each PowerPoint shape (by its id). */
  private spidTargets: Map<number, AnimTarget> | null = null;
  /** The ids an animation on the slide being read plays. */
  private played = new Set<number>();
  /** …and the PowerPoint shape each of the slide's tables came from (by the table's place in `tables`). */
  private tableSpids = new Map<number, number>();
  /** The slide's structures (their box tags, where they went and the ids they got)… */
  private drawn: { box: string; map: (p: Vec) => Vec; from: number; to: number }[] = [];
  /** …and its highlight pictures, matched to their highlights once the structures are in. */
  private highlightPics: { spid: number; x: number; y: number; bond: boolean; box: string }[] = [];

  constructor(bytes: Uint8Array, private options: PptxReadOptions = {}) {
    this.r = new PackageReader(bytes);
  }

  /** Each slide's mark as a keyframe's slide of a canvas slide (null for other slides), by its place. */
  private partsRead: (PartRead | null)[] = [];

  /** Slide, layout and master parts read so far (each is read once, not again for every slide that uses it; of slides and notes pages the last SLIDES_KEPT). */
  private parts = new Map<string, Part | null>();
  /** The slides and notes pages among them, the one asked for last at the end. */
  private slideParts = new Set<string>();

  /** `passing`: the slide is asked for in going through them all, so none is let go for it. */
  private part(path: string | null, passing = false): Part | null {
    if (!path) return null;
    const had = this.parts.get(path);
    if (had !== undefined) {
      if (this.slideParts.delete(path)) this.slideParts.add(path);
      return had;
    }
    const doc = this.r.xml(path);
    const cSld = doc ? kids(doc.documentElement).find((k) => k.localName === 'cSld') ?? null : null;
    const got = doc ? { path, doc, tree: kid(cSld, 'spTree') } : null;
    if (got && /\/slide(Master|Layout)s\//.test(path)) choosePlaceholders(got.tree);
    const slide = !!got && /\/(?:slides|notesSlides)\//i.test(path);
    if (slide && passing && this.slideParts.size >= SLIDES_KEPT) return got;
    this.parts.set(path, got);
    if (slide) {
      this.slideParts.add(path);
      if (this.slideParts.size > SLIDES_KEPT) {
        const [first] = this.slideParts;
        this.slideParts.delete(first);
        this.parts.delete(first);
      }
    }
    return got;
  }

  /** Each tags part's tags, read once (a shape's are asked for several times). */
  private tagParts = new Map<string, Record<string, string> | null>();
  /** What has each tags part (for our copy of a chart, the chart parts it is a copy of), and the characters that may still be given to more than the first of them. */
  private tagHolders = { tags: new Map<string, TagHolders>(), charts: new Map<string, TagHolders>() };
  private tagRoom = SHARED_TAG_CHARS;
  /** What one more holder of each takes of that room. */
  private tagSizes = { tags: new Map<string, number>(), charts: new Map<string, number>() };
  /** The tags part that a shape's drawing came from. */
  private drawingPart = new WeakMap<Record<string, string>, string>();
  /** What is made again from parts used in more than one place. */
  private again = new RepeatRoom(MOST_AGAIN);

  /** Whether a slide's, notes page's or comments' part may be read for one more place. */
  private mayReadAgain(path: string): boolean {
    if (this.again.may(path, () => xmlCost(this.r.bytes(path)))) return true;
    this.warnings.add(PARTS_AGAIN_WARNING);
    return false;
  }

  /**
   * Whether `holder` may have a part's tags: the first always, then others while there is room (each makes objects of its own of them).
   * Our copy of a chart is read once for all the places that show the same chart part, so it counts for each chart part (`holder` says
   * which), not for each shape.
   */
  private mayHaveTags(part: string, holder: TagHolder, tags: Record<string, string>): boolean {
    // (kept apart, not under a name made for the chart's: a file can name its parts anything)
    const ofChart = !!holder && 'chart' in holder, holders = this.tagHolders[ofChart ? 'charts' : 'tags'], sizes = this.tagSizes[ofChart ? 'charts' : 'tags'];
    let has = holders.get(part);
    const known = !!has;
    if (!has) holders.set(part, (has = { slides: new Set(), charts: new Set(), shapes: new WeakSet(), none: false }));
    if (!holder ? has.none : 'slide' in holder ? has.slides.has(holder.slide) : 'chart' in holder ? has.charts.has(holder.chart) : has.shapes.has(holder)) return true;
    const add = (): void => { if (!holder) has.none = true; else if ('slide' in holder) has.slides.add(holder.slide); else if ('chart' in holder) has.charts.add(holder.chart); else has.shapes.add(holder); };
    if (!known) { add(); return true; }
    let size = sizes.get(part);
    if (size === undefined) sizes.set(part, (size = Object.entries(tags).reduce((n, [k, v]) => n + TAG_COST + k.length + (k === TAG.chart && !ofChart ? 0 : v.length), 0)));
    if (size > this.tagRoom) { this.warnings.add(SHARED_TAG_WARNING); return false; }
    this.tagRoom -= size;
    add();
    return true;
  }

  /** Is a part with the data other programs and this one keep named on a slide, but not in the file? */
  private tagsMissing = false;
  /** The tags of `holder`; `user`: what makes things of them, where several places share those (a chart part). */
  // (a slide's own by its path: the slide may be read again, SLIDES_KEPT)
  private tagsOf(from: string, holder: Element | null, user: TagHolder = holder?.localName === 'cSld' ? { slide: from } : holder): Record<string, string> {
    const out: Record<string, string> = {}, met = new Set<string>();
    for (const t of kids(kid(holder, 'custDataLst'), 'tags')) {
      const rel = this.r.rels(from).get(rAttr(t, 'id') ?? '');
      // (a link to data outside the file is no part of it that is missing)
      if (!rel || rel.external || met.has(rel.target)) continue;
      met.add(rel.target);
      let got = this.tagParts.get(rel.target);
      if (got === undefined) {
        if (!this.r.has(rel.target)) this.tagsMissing = true;
        const doc = this.orElse(TAGS_WARNING, () => this.r.xml(rel.target), () => null, sideRefusal);
        if (doc) {
          const raw: Record<string, string> = {};
          for (const tag of Array.from(doc.getElementsByTagNameNS(NS.p, 'tag'))) raw[tag.getAttribute('name') ?? ''] = tag.getAttribute('val') ?? '';
          // long values written in pieces, joined again
          got = joinTagPieces(raw, () => this.warnings.add(CUT_TAG_WARNING));
        } else got = null;
        this.tagParts.set(rel.target, got);
      }
      if (!got || !this.mayHaveTags(rel.target, user, got)) continue;
      Object.assign(out, got);
      if (got[TAG.cdxml] !== undefined) this.drawingPart.set(out, rel.target);
    }
    // a value PowerPoint cut short (one written whole by an older version, before long ones were written in pieces)
    if (Object.values(out).some(tagLooksCut)) this.warnings.add(CUT_TAG_WARNING);
    return out;
  }

  read(): PptxRead {
    const main = this.r.relOfType('', REL.officeDocument);
    const pres = main ? this.r.xml(main) : null;
    if (!main || !pres) throw new Error('This is not a PowerPoint file (it has no presentation in it).');
    const root = pres.documentElement;
    // a .pptm's (or macro-enabled template's) macros, which a .pptx can't hold
    if ([...this.r.rels(main).values()].some((r) => r.type === REL.vbaProject)) this.warnings.add('This presentation has macros (VBA). They are never run here, and they are left out when it is saved.');
    const sz = kid(root, 'sldSz');
    if (sz) {
      // (a size that is no length keeps the default one)
      this.size = { w: Math.round(fromEmuOr(sz.getAttribute('cx'), this.size.w)), h: Math.round(fromEmuOr(sz.getAttribute('cy'), this.size.h)) };
      // (and exactly, where that isn't a whole number of points: A4, B5...)
      const whole = (v: string | null) => (v !== null && /^\+?\d+$/.test(v) ? Number(v) : NaN);
      const cx = whole(sz.getAttribute('cx')), cy = whole(sz.getAttribute('cy'));
      if (slideEmuOk(cx) && slideEmuOk(cy) && (cx !== this.size.w * 12700 || cy !== this.size.h * 12700)) this.size.emu = { cx, cy };
      // the size's name in Page Setup (Letter, A4...), unless it is the one 10 × 7.5 in is written with anyway
      const type = sz.getAttribute('type');
      if (type && SLIDE_SIZE_TYPES.includes(type) && !(type === 'screen4x3' && this.size.w === 720 && this.size.h === 540)) this.size.type = type;
    }
    this.defaultText = kid(root, 'defaultTextStyle');
    // (Number slides from: 1 when the file doesn't say, ECMA-376 Part 1, 19.2.1.26)
    const from = root.getAttribute('firstSlideNum')?.trim() ?? '';
    if (/^\+?\d{1,9}$/.test(from) && firstSlideNumber({ firstNumber: Number(from) }) !== 1) this.firstNumber = Number(from);
    const tags = this.tagsOf(main, root);
    const ours = tags[TAG.master];
    this.design = tags[TAG.design] === '1';
    if (tags[TAG.refs]) {
      try { this.refs = cleanDeckRefs(JSON.parse(tags[TAG.refs])); } catch { /* left without references */ }
    }
    if (ours) {
      try {
        const { artIds, print, notesMasterShapes: _notes, handoutMasterShapes: _handout, notesTheme: _notesTheme, handoutTheme: _handoutTheme, ...rest } = JSON.parse(ours) as Partial<Master> & { artIds?: ArtIds; print?: MasterPrint };
        if (cleanMaster(rest)) this.warnings.add('Some drawings on the slide master or a layout saved in this file are damaged, so they were left out.');
        if (rest.handout !== undefined) rest.handout = handoutSetup(rest.handout);
        if (rest.notesPage !== undefined) rest.notesPage = notesPageSetup(rest.notesPage);
        // (a built-in template renamed since the file was saved: its name now; for a deck saved before the file said
        // whether its theme is the person's own, the former name too: a theme of theirs may have it, and the Slide
        // Templates window, which knows their themes, settles it)
        const now = typeof rest.template === 'string' ? templateName(rest.template, rest.templateCustom) : undefined;
        // (a former name kept in the file is taken only when it is a name that is renamed to the template: a text, as
        // a file's own is not ours to trust, and one that this reading would have renamed itself)
        const kept = rest.formerTemplate;
        delete rest.formerTemplate;
        const former = rest.templateCustom === undefined && now !== undefined
          ? (now !== rest.template ? rest.template : typeof kept === 'string' && kept !== now && templateName(kept) === now ? kept : undefined)
          : undefined;
        this.ourMaster = now !== undefined
          ? { ...rest, template: now, ...(former !== undefined ? { formerTemplate: former } : {}) }
          : rest;
        this.artIds = artIds && typeof artIds === 'object' ? artIds : null;
        this.masterPrint = print && typeof print === 'object' ? print : null;
      } catch { /* use PowerPoint's master */ }
    }
    const rels = this.r.rels(main);
    // (each slide read, with its entry in the list: one left out, as a slide listed too many times is, has no place in a section either)
    const listed = kids(kid(root, 'sldIdLst'), 'sldId').flatMap((s, k) => {
      const r = rels.get(rAttr(s, 'id') ?? '');
      return r?.target && !r.external && this.r.has(r.target) && this.mayReadAgain(r.target) ? [{ path: r.target, id: s.getAttribute('id') ?? '', nth: k + 1 }] : [];
    });
    const slidePaths = listed.map((x) => x.path);
    const missing = kids(kid(root, 'sldIdLst'), 'sldId').map((s) => rels.get(rAttr(s, 'id') ?? '')).filter((r) => !r?.external && (!r?.target || !this.r.has(r.target))).length;
    // (one whose entry leads out of the file is not missing from it)
    const away = kids(kid(root, 'sldIdLst'), 'sldId').filter((s) => rels.get(rAttr(s, 'id') ?? '')?.external).length;
    if (away) this.warnings.add(away > 1 ? `${away} slides are kept in other files and were left out.` : 'A slide is kept in another file and was left out.');
    if (missing) this.warnings.add(missing > 1 ? `${missing} slides are missing from this file and were left out.` : 'A slide is missing from this file and was left out.');
    // the master of the first slide (PowerPoint files can have several; the first one sets the look)
    const firstLayout = slidePaths[0] ? this.r.relOfType(slidePaths[0], REL.slideLayout) : null;
    const masterPath = (firstLayout && this.r.relOfType(firstLayout, REL.slideMaster)) ?? kids(kid(root, 'sldMasterIdLst'), 'sldMasterId').map((m) => rels.get(rAttr(m, 'id') ?? '')?.target)[0] ?? null;
    const master = this.part(masterPath);
    if (!master) throw new Error('This PowerPoint file has no slide master.');
    this.master = master;
    this.readTheme();
    this.masterOut = this.orElse(MASTER_WARNING,
      () => this.readMaster(slidePaths), () => ({ ...defaultMaster(), ...this.ourMaster, drawing: { ...(this.ourMaster ? defaultMaster().drawing : slideDrawingStyle()), ...(this.ourMaster?.drawing ?? {}) } }));
    this.readArt();
    if (!this.ourMaster) {
      // notes pages' and handouts' header and footer, as PowerPoint's masters have them
      const nm = this.r.relOfType(main, REL.notesMaster) ?? this.r.relOfType(main, REL.handoutMaster);
      const hf = this.orElse('The notes page\'s header and footer could not be read and were left out.', () => readMasterHF(nm ? this.r.xml(nm)?.documentElement : null), () => null, sideRefusal);
      if (hf && (hf.header || hf.footer || hf.date || !hf.pageNumbers)) this.masterOut.notesHF = hf;
    }
    // (the theme of either, which the colors of what is drawn on it are from)
    const keepTheme = (type: string, key: 'notesTheme' | 'handoutTheme') => {
      const from = this.r.relOfType(main, type);
      if (!from) return;
      // (its list of parts, or the theme, damaged: the theme is lost, not the file)
      const got = this.orElse(THEME_WARNING, () => { const path = this.r.relOfType(from, REL.theme); return { path, own: path ? this.keepPart(path) : null }; }, () => null, sideRefusal);
      if (got?.own) this.masterOut[key] = got.own;
      else if (got?.path) this.warnings.add(THEME_WARNING);
    };
    // (and what else is drawn on them, a logo or a line, kept as it is)
    for (const [type, key, themeKey] of [[REL.notesMaster, 'notesMasterShapes', 'notesTheme'], [REL.handoutMaster, 'handoutMasterShapes', 'handoutTheme']] as const) {
      let shapes: KeptXmlPart[] = [];
      // (one that can't be read costs its artwork, not the whole file)
      try { const part = this.part(this.r.relOfType(main, type)); if (part) shapes = this.notesArtwork(part); } catch (e) { if (sideRefusal(e)) throw e; this.warnings.add('The Notes Master or Handout Master could not be read; it is written afresh when the file is saved.'); }
      if (shapes.length) {
        this.masterOut[key] = shapes;
        keepTheme(type, themeKey);
      }
    }
    this.slidePaths = slidePaths;
    let slides = slidePaths.map((p, i) => { this.slideAt = i; return this.withSlidesTheme(p, () => this.slideOrWhatWasRead(p)); });
    this.slideAt = -1;
    // (things drawn on a slide's notes page have their colors from it too)
    if (!this.masterOut.notesTheme && slides.some((s) => s.notesKept?.shapes?.length)) keepTheme(REL.notesMaster, 'notesTheme');
    this.unusedLayouts();
    this.finishArt();
    this.missingLayouts();
    // canvas slides saved as a slide for each keyframe, together again
    const joined = joinCanvases(slides, this.partsRead, this.options.edited ?? 'canvas');
    slides = joined.slides;
    const place = (k: number) => (k < 0 ? k : joined.place[k] ?? k);
    placeSlideLinks(slides, new Map([...this.slideIds].map(([id, k]) => [id, place(k)])), place);
    // (PowerPoint's sections name the slides by their ids in the file)
    let sections = readSections(root, listed.map((x) => x.id));
    if (sections && joined.edited + joined.joined > 0) {
      // the sections count the canvases' slides as one each
      let at = 0;
      sections = sections.map((sec) => {
        const from = at;
        at += sec.count;
        return { ...sec, count: new Set(Array.from({ length: sec.count }, (_, k) => place(from + k))).size };
      });
    }
    if (sections) summaryEnds(slides, sections);
    // Set Up Show, and custom shows
    const props = this.r.relOfType(main, REL.presProps);
    const propsRoot = this.sidePart(props, SHOW_WARNING)?.documentElement ?? null;
    let show = readShowPr(propsRoot);
    const print = readPrintPr(propsRoot);
    // (From and To count the slides left out too: here they are the first and the last of those read between them, or none with none read)
    const inFile = kids(kid(root, 'sldIdLst'), 'sldId').length;
    if (show && inFile > listed.length && listed.length) {
      const { from, to, ...rest } = show, upTo = (v: number) => (v > inFile ? listed.length + (v - inFile) : listed.filter((x) => x.nth <= v).length);
      const first = from === undefined || from < 1 ? from : upTo(from - 1) + 1, last = to === undefined || to < 1 ? to : upTo(to);
      const none = (last !== undefined && last < (first ?? 1) && to! >= (from ?? 1)) || (last === undefined && first !== undefined && first > listed.length && from! <= inFile);
      show = none ? rest : { ...rest, ...(first !== undefined ? { from: first } : {}), ...(last !== undefined ? { to: last } : {}) };
    }
    // (From/To count the file's slides: a canvas's keyframe slides are one slide here; coordinators #232)
    if (show && joined.joined && (show.from !== undefined || show.to !== undefined)) {
      const last = slidePaths.length, count = slides.length;
      // (past the last slide: as far past the deck's last)
      const at = (v: number) => (!Number.isFinite(v) || v < 1 ? v : v > last ? count + (v - last) : place(v - 1) + 1);
      show = { ...show, ...(show.from !== undefined ? { from: at(show.from) } : {}), ...(show.to !== undefined ? { to: at(show.to) } : {}) };
    }
    // (a canvas's keyframe slides, each straight after the one before, are its one slide; a slide
    // or canvas the show plays twice, even twice running, stays twice)
    const customShows = readCustShows(root, (rid) => { const r = rels.get(rid); return r?.target && !r.external ? slidePaths.indexOf(r.target) : -1; }, (el) => rAttr(el, 'id'))
      .map((c) => ({ ...c, slides: c.slides.filter((x, k, all) => !(k > 0 && x === all[k - 1] + 1 && place(x) === place(all[k - 1]))).map(place) }));
    const vp = this.r.relOfType(main, REL.viewProps);
    let view = readViewProps(this.sidePart(vp, VIEW_WARNING)?.documentElement);
    // PowerPoint 2013 and later keep the guides in presentation.xml (moved there, they are only there)
    const guides = readSlideGuides(root);
    if (guides) view = { ...(view ?? { showGuides: false, snapToGrid: true, grid: 7.2 }), guides };
    // (PowerPoint's co-authoring history, ppt/changesInfos and ppt/revisionInfo.xml, is left out:
    // it is out of date once the deck is changed here, and PowerPoint starts it again)
    const kept = readKeptParts(this.r, { main, damaged: (note) => this.warnings.add(note) });
    if (!this.r.typesSound()) this.warnings.add(this.r.typesDeep ? DEEP_KEPT : NO_TYPES_NOTE);
    if (!ours && !this.warnings.has(TAGS_WARNING) && this.tagsLost()) {
      this.warnings.add(this.recovered
        ? 'This file was saved by a program that leaves out Chemweave\'s own data (LibreOffice, for one): its structures were read from their pictures, and some text and shapes may look a little different.'
        : 'This file was saved by a program that leaves out Chemweave\'s own data (LibreOffice, for one): its structures came in as pictures, and some text and shapes may look a little different.');
    }
    // (said for those that are merely missing only where that is not already said of the program that left them out)
    else if (this.tagsMissing) this.warnings.add(TAGS_WARNING);
    // (a canvas's keyframe slides, joined into one, counted once: the first of them with an entry)
    const counted = new ObjectNotes();
    const placesCounted = new Set<number>();
    for (const [at, notes] of [...this.oleNotes].sort((a, b) => a[0] - b[0])) {
      if (at >= 0) { if (placesCounted.has(place(at))) continue; placesCounted.add(place(at)); }
      counted.join(notes);
    }
    for (const n of counted.texts()) this.warnings.add(n);
    const settings: DeckSettings = { ...(this.firstNumber !== undefined ? { firstNumber: this.firstNumber } : {}), ...(show ? { show } : {}), ...(print ? { print } : {}), ...(customShows.length ? { customShows } : {}), ...(view ? { view } : {}), ...(this.refs?.list.length ? { refs: this.refs } : {}) };
    return {
      size: this.size, master: this.masterOut, slides, warnings: [...this.warnings], design: this.design, ...(sections ? { sections } : {}), ...(Object.keys(settings).length ? { settings } : {}),
      ...(joined.edited ? { canvasEdited: joined.edited } : {}),
      ...(kept ? { kept } : {}),
      ...(this.oleKept.size ? { oleKept: this.oleKept } : {}),
      ...(this.picKept.size ? { picKept: this.picKept } : {}),
    };
  }

  private readTheme(): void {
    const t = this.themeOf(this.master.path);
    this.clrMap = { ...this.clrMap, ...t.clrMap };
    this.masterClrMap = { ...this.clrMap };
    this.theme = t.theme;
    this.themeFills = t.fills;
    this.themePath = t.path;
  }

  /** Each master's theme and color map, read once (a deck can have several masters, each with its own theme). */
  private themes = new Map<string, { theme: Theme; fills: Element | null; path: string | null; clrMap: Record<string, string> }>();

  private themeOf(masterPath: string): { theme: Theme; fills: Element | null; path: string | null; clrMap: Record<string, string> } {
    const had = this.themes.get(masterPath);
    if (had) return had;
    const out = this.readThemeOf(masterPath);
    this.themes.set(masterPath, out);
    return out;
  }

  /**
   * What `read` gives, or, when something in it can't be read (a damaged part no check here foresaw), what `otherwise`
   * gives, with a note: one layout, master or theme never costs the whole deck, as one slide doesn't (slideOrWhatWasRead).
   * A file this reader refuses (too deep, too big, damaged) is still refused.
   */
  private orElse<T>(note: string, read: () => T, otherwise: () => T, refused = refusal): T {
    try { return read(); } catch (e) {
      if (refused(e)) throw e;
      this.warnings.add(note);
      return otherwise();
    }
  }

  /** The notes parts found damaged. */
  private readonly badNotes = new Set<string>();

  /** A part beside the slides as XML: a damaged one, or one the file names but doesn't have, costs what it holds, said with `note`, not the deck; null when there is none. */
  private sidePart(path: string | null, note: string): Document | null {
    if (path && !this.r.has(path)) this.warnings.add(note);
    return this.orElse(note, () => (path ? this.r.xml(path) : null), () => null, sideRefusal);
  }

  /** A master's theme and color map, each part of it (color map, colors, fonts, effects) read on its own: one that can't be is the usual one. */
  private readThemeOf(masterPath: string): { theme: Theme; fills: Element | null; path: string | null; clrMap: Record<string, string> } {
    const some = <T>(read: () => T, usual: T): T => this.orElse(THEME_WARNING, read, () => usual);
    const clrMap = some(() => {
      const map = kid(this.part(masterPath)?.doc.documentElement ?? null, 'clrMap');
      return map ? colorMapOf(map) : {};
    }, {});
    const path = this.r.relOfType(masterPath, REL.theme);
    if (path && !this.r.has(path)) this.warnings.add(THEME_WARNING);
    const el = some(() => kid((path ? this.r.xml(path) : null)?.documentElement, 'themeElements'), null);
    const colors: Record<string, string> = {};
    for (const c of some(() => kids(kid(el, 'clrScheme')), [])) {
      const v = kids(c)[0];
      if (!v) continue;
      const hex = some(() => themeSlotHex(v) ?? '000000', USUAL_COLORS[c.localName] ?? '000000');
      colors[c.localName] = hex;
    }
    // (none at all, a theme whose colors could not be read: Office's own, so what is filled with one is still filled)
    if (!Object.keys(colors).length) Object.assign(colors, USUAL_COLORS);
    const font = (which: string) => some(() => kid(kid(el, 'fontScheme'), which, 'latin')?.getAttribute('typeface') || 'Arial', 'Arial');
    return { theme: { colors, major: font('majorFont'), minor: font('minorFont') }, fills: some(() => kid(el, 'fmtScheme'), null), path, clrMap };
  }

  /**
   * Read a slide with the theme and color map of its layout's master: a slide on a second
   * master's layout shows that master's theme colors and fonts, not the first master's
   * (coordinators #234). The deck's own master and theme are back once it is read.
   */
  private withSlidesTheme<T>(path: string, read: () => T): T {
    const lp = this.r.relOfType(path, REL.slideLayout);
    const mp = lp ? this.r.relOfType(lp, REL.slideMaster) : null;
    if (!mp || mp === this.master.path || !this.part(mp)) return read();
    const was = { theme: this.theme, fills: this.themeFills, path: this.themePath, master: this.masterClrMap, map: this.clrMap };
    const t = this.themeOf(mp);
    this.theme = t.theme;
    this.themeFills = t.fills;
    this.themePath = t.path;
    this.masterClrMap = { ...USUAL_CLRMAP, ...t.clrMap };
    this.clrMap = { ...this.masterClrMap };
    this.otherTheme = true;
    this.slideMaster = this.part(mp);
    try {
      return read();
    } finally {
      this.slideMaster = null;
      this.theme = was.theme;
      this.themeFills = was.fills;
      this.themePath = was.path;
      this.masterClrMap = was.master;
      this.clrMap = was.map;
      this.otherTheme = false;
    }
  }

  /** While a table cell's text is read (an equation in it comes in as text). */
  private inCell = false;
  /** How many more empty cells the tables' short rows may be filled out with (table()). */
  private fillLeft = MAX_FILLED_CELLS;

  /** While a slide on another master's layout is read (its theme colors aren't the deck theme's). */
  private otherTheme = false;

  /** The master of the slide being read when that isn't the deck's (its placeholders and text styles are that master's). */
  private slideMaster: Part | null = null;

  /** The master whose placeholders and text styles the slide being read inherits. */
  private get styleMaster(): Part { return this.slideMaster ?? this.master; }

  private color(el: Element | null, ph: Element | null = null): string | null {
    const p = ph ? colorIn(ph, this.theme, this.clrMap)?.slice(1) ?? null : null;
    const hex = colorIn(el, this.theme, this.clrMap, p);
    if (hex && el) this.noteThemeColor(el, hex);
    return hex;
  }

  /** The theme colors read, by the color each came to (see TemplateArt.colors): the first one for each color. */
  private themeColors = new Map<string, ThemeColor>();

  /** A theme color read (a schemeClr and its changes, but not its alpha, which is read as transparency). */
  private noteThemeColor(holder: Element, hex: string): void {
    const c = kids(holder).find((k) => /Clr$/.test(k.localName));
    const scheme = c?.localName === 'schemeClr' ? c.getAttribute('val') : null;
    if (!c || !scheme || scheme === 'phClr' || this.otherTheme || this.themeColors.has(hex)) return;
    const mods = kids(c).filter((k) => !/^alpha/.test(k.localName)).map((k): [string, string] => [k.localName, k.getAttribute('val') ?? '']);
    this.themeColors.set(hex, { scheme, ...(mods.length ? { mods } : {}) });
  }

  /** A typeface, with the theme's title and body fonts filled in. */
  private font(face: string | null, title: boolean): string {
    if (!face) return title ? this.theme.major : this.theme.minor;
    if (face.startsWith('+mj')) return this.theme.major;
    if (face.startsWith('+mn')) return this.theme.minor;
    return face;
  }

  /** The slide master, from our settings when this program saved the file, else from PowerPoint's. */
  private readMaster(slidePaths: string[]): Master {
    const m = defaultMaster();
    const logo = this.masterLogo();
    if (this.ourMaster) {
      const out: Master = { ...m, ...this.ourMaster, logo, drawing: { ...m.drawing, ...(this.ourMaster.drawing ?? {}) } };
      // fonts and colors changed in PowerPoint since (the theme's fonts, the master's title color) win over the settings saved here
      const print = this.masterPrint;
      if (print) {
        const now: MasterPrint = this.orElse(MASTER_WARNING, () => this.masterLook(), () => ({}));
        for (const k of Object.keys(now) as (keyof MasterPrint)[]) {
          if (print[k] === undefined || now[k] === undefined || now[k] === print[k]) continue;
          if (k === 'bodyLevels') this.levelScales(out);
          else (out as unknown as Record<string, unknown>)[k] = now[k];
        }
        // (a gradient or picture made one plain color: its print has no color, as none was saved)
        const bg = print.background === undefined && now.background ? this.orElse(MASTER_WARNING, () => this.background(this.master), () => null) : null;
        if (bg && isPlain(bg)) out.background = now.background!;
      }
      // gradients and pictures are PowerPoint's own backgrounds, on the master and the title slide's layout
      const fill = this.background(this.master);
      if (fill && !isPlain(fill)) out.fill = fill;
      const title = out.titleSlide && this.layoutPart('title');
      // (a title slide layout with no background of its own has the master's)
      const tfill = title ? this.background(title) ?? out.fill ?? null : null;
      if (out.titleSlide && tfill && !isPlain(tfill)) out.titleSlide = { ...out.titleSlide, fill: tfill };
      // (and its layout's own plain color, which may have been a gradient or another color when it was saved)
      else if (out.titleSlide && tfill) {
        const color = backgroundColour(tfill).toLowerCase();
        const was = out.titleSlide.background.replace('#', '').toLowerCase();
        if (color !== `#${was.length === 3 ? was.replace(/./g, '$&$&') : was}`) out.titleSlide = { ...out.titleSlide, background: color };
      }
      return out;
    }
    // (settings that can't be read are the usual ones; the footer, numbers, date and logo still come in)
    const look = this.orElse(MASTER_WARNING, () => this.masterLook(), () => ({}));
    for (const [k, v] of Object.entries(look)) if (v !== undefined && k !== 'bodyLevels') (m as unknown as Record<string, unknown>)[k] = v;
    const bg = this.orElse(MASTER_WARNING, () => this.background(this.master), () => null);
    if (bg && !isPlain(bg)) m.fill = bg;
    // numbers, footer and date: as the slides show them
    let numbers = false, date: Element | null = null;
    // (the master's footer: the text most slides show, the first of those that tie; each slide
    // with other text keeps its own, and an empty footer is no slide's text to share)
    const texts = new Map<string, number>();
    for (const p of slidePaths) {
      // (a slide without any isn't gone through here: in a long deck each would be read twice)
      if (!FOOTER_TEXT.test(this.r.text(p) ?? '')) continue;
      const s = this.part(p, true);
      for (const sp of kids(s?.tree, 'sp')) {
        const ph = phOf(sp);
        if (ph?.type === 'sldNum') numbers = true;
        if (ph?.type === 'ftr') { const t = this.plain(sp); if (t.trim()) texts.set(t, (texts.get(t) ?? 0) + 1); }
        if (ph?.type === 'dt' && !date) date = sp;
      }
    }
    let footer = '', most = 0;
    for (const [t, n] of texts) if (n > most) { footer = t; most = n; }
    m.slideNumbers = numbers;
    m.footer = footer;
    if (date) {
      // today's date in one of PowerPoint's forms, or fixed text
      m.dateOn = true;
      const fld = date.getElementsByTagNameNS(NS.a, 'fld')[0];
      const type = fld?.getAttribute('type') ?? '';
      if (/^datetime([1-9]|1[0-3])$/.test(type)) m.dateFormat = type as DateFormat;
      else if (fld) m.dateFormat = 'datetime1';
      else m.dateFixed = this.plain(date);
    }
    this.orElse(MASTER_WARNING, () => this.masterPlaces(m), () => undefined);
    m.drawing = slideDrawingStyle();
    m.logo = logo;
    return m;
  }

  /** The size of each level of the master's text (points; 0: none given). */
  private levelSizes(part: Part = this.master): number[] {
    const body = kid(part.doc.documentElement, 'txStyles', 'bodyStyle');
    return Array.from({ length: 9 }, (_, l) => { const sz = kid(lvlOf(body, l), 'defRPr')?.getAttribute('sz'); return sz ? runSizePt(sz) : 0; });
  }

  /** How large the levels under the first are beside it, put on `m` where any is another size. */
  private levelScales(m: Master): void {
    // (a first level that says none has the size text has there)
    const sizes = this.levelSizes(), first = sizes[0] || m.bodySize;
    const scale = sizes.slice(1).map((v) => (v && first ? Math.min(10, Math.round((v / first) * 10000) / 10000) : 1));
    if (scale.some((k) => k !== 1)) m.bodyScale = scale; else delete m.bodyScale;
  }

  /** Where the master's own title and text are, and the rest of their look (their bullets, spacing, bold and italic), put on `m`. */
  private masterPlaces(m: Master): void {
    const tx = kid(this.master.doc.documentElement, 'txStyles');
    const title = this.lookIn([kid(tx, 'titleStyle')], true), body = this.lookIn([kid(tx, 'bodyStyle')], false);
    // (only what isn't as it comes; the title's bold is titleBold)
    const own = (f: PlaceholderFmt, usual: 'bullet' | 'none') => ({
      ...(f.bold && usual === 'bullet' ? { bold: true } : {}), ...(f.italic ? { italic: true } : {}), ...(f.lineSpacing !== 1 ? { lineSpacing: f.lineSpacing } : {}),
      ...(f.spaceBefore ? { spaceBefore: f.spaceBefore } : {}), ...(f.spaceAfter ? { spaceAfter: f.spaceAfter } : {}), ...(f.bullet !== usual ? { bullet: f.bullet } : {}),
    });
    const t = own(title, 'none'), b = own(body, 'bullet');
    // (a subtitle's styles are the text's in PowerPoint, its bullets taken off by its layout)
    const { bullet: _bullet, ...s } = b;
    const phFmt = { ...(Object.keys(t).length ? { title: t } : {}), ...(Object.keys(b).length ? { body: b } : {}), ...(Object.keys(s).length ? { subtitle: s } : {}) };
    if (Object.keys(phFmt).length) m.phFmt = phFmt;
    if (body.size) m.subtitleSize = m.bodySize;
    this.levelScales(m);
    const boxes = (['title', 'body'] as const).map((kind) => {
      const sp = kids(this.master.tree, 'sp').find((x) => { const p = phOf(x); return !!p && (kind === 'title' ? isTitle(p.type) : p.type === 'body'); });
      return (sp && this.phBox(sp, { type: kind, idx: null }, true)) ?? null;
    });
    // (a master without one of them has it where it comes here)
    if (boxes.some((x) => x)) m.phBoxes = boxes.map((x, i) => x ?? builtinLayout('title-content').boxes[i]);
  }

  /**
   * How the first level of text looks along these styles (a layout's placeholder's, the master's),
   * with the usual values where they say nothing; its size is left out where they give none.
   */
  private lookIn(chain: Chain, title: boolean): PlaceholderFmt {
    const get = (a: string) => inherit(null, chain, 0, (e) => e.getAttribute(a), true);
    const sz = get('sz'), size = runSizePt(sz);
    const spc = inheritEl(null, chain, 0, ['lnSpc']), pct = kid(spc, 'spcPct')?.getAttribute('val');
    const space = (name: string) => {
      const el = inheritEl(null, chain, 0, [name]);
      const v = kid(el, 'spcPts')?.getAttribute('val'), p = kid(el, 'spcPct')?.getAttribute('val');
      return v ? spacingPt(v) : p ? Math.round(Math.min(132, Math.max(0, dmlFraction(p, 0))) * size * 1.2 * 100) / 100 : 0;
    };
    const bullet = inheritEl(null, chain, 0, ['buNone', 'buChar', 'buAutoNum', 'buBlip'])?.localName;
    return {
      font: this.font(inheritEl(null, chain, 0, ['latin'], true)?.getAttribute('typeface') ?? null, title),
      ...(sz ? { size } : {}), color: colorIn(inheritEl(null, chain, 0, ['solidFill'], true), this.theme, this.clrMap) ?? '#000000',
      bold: isOn(get('b')), italic: isOn(get('i')),
      lineSpacing: pct ? +Math.min(132, Math.max(0.01, dmlFraction(pct, 1))).toFixed(3) : 1,
      spaceBefore: space('spcBef'), spaceAfter: space('spcAft'),
      bullet: bullet === 'buAutoNum' ? 'number' : bullet === 'buChar' || bullet === 'buBlip' ? 'bullet' : 'none',
    };
  }

  /**
   * A layout's or the master's title or text placeholder as a box of ours: where it is (its own
   * place, or the master's), its margins and which way its text is lined up in it, across and up
   * and down, each its own or the master's.
   */
  private phBox(sp: Element, ph: PhInfo, onMaster = false): PlaceholderBox | null {
    const from = [sp, ...(onMaster ? [] : this.inherited(null, ph))];
    const b = boxOf(placeFrom(from), IDENTITY, () => this.warnings.add(BOX_WARNING));
    if (!b) return null;
    // (as fine as the file's EMU, so it is saved where it was)
    const r = (v: number) => +v.toFixed(8);
    const kind = phKind(ph.type);
    const algn = lvlOf(kid(sp, 'txBody', 'lstStyle'), 0)?.getAttribute('algn') ?? kid(sp, 'txBody', 'p', 'pPr')?.getAttribute('algn') ??
      inherit(null, [...from.slice(1).map((e) => kid(e, 'txBody', 'lstStyle')), this.txStyle(kind)], 0, (e) => e.getAttribute('algn'));
    const bp = (k: string) => from.map((e) => kid(e, 'txBody', 'bodyPr')?.getAttribute(k) ?? null).find((v) => v !== null) ?? null;
    const ins = (k: string, d: number) => { const v = bp(k); return v === null ? d : fromEmuOr(v, d); };
    const anchor = bp('anchor'), vert = bp('vert') ?? '';
    // (a text placeholder's kind, and the layout's text styles for it, kept)
    const lst = lstXml(sp);
    return {
      ph: kind, x: r(b.x1 / this.size.w), y: r(b.y1 / this.size.h), w: r((b.x2 - b.x1) / this.size.w), h: r((b.y2 - b.y1) / this.size.h),
      justify: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : 'left',
      ...(ph.type === 'body' && !onMaster ? { pptType: 'body' as const } : {}), ...(lst ? { lst } : {}), ...(TEXT_VERTS.includes(vert) ? { vert } : {}),
      text: { l: ins('lIns', 7.2), t: ins('tIns', 3.6), r: ins('rIns', 7.2), b: ins('bIns', 3.6), ...(anchor === 'ctr' || anchor === 'b' ? { anchor } : {}) },
    };
  }

  /** The master's text style for a kind of placeholder. */
  private txStyle(kind: Placeholder): Element | null {
    return kid(this.styleMaster.doc.documentElement, 'txStyles', kind === 'title' ? 'titleStyle' : 'bodyStyle');
  }

  /** What each layout was read as (layoutParts), by its part. */
  private partsOf = new Map<string, LayoutParts>();

  /**
   * A layout's title and text boxes and its picture placeholders where it (or the master) has
   * them, and the looks its own text styles give them over the deck's master's.
   */
  private layoutParts(layout: Part): LayoutParts {
    const had = this.partsOf.get(layout.path);
    if (had) return had;
    const boxes: PlaceholderBox[] = [], from: Element[] = [];
    const pics: PicturePlaceholder[] = [];
    const r = (v: number) => +v.toFixed(8);
    for (const sp of kids(layout.tree, 'sp')) {
      const ph = phOf(sp);
      // picture placeholders (Picture with Caption's picture), in order (see picSlot)
      if (ph?.type === 'pic') {
        const b = this.layoutPicBox(sp, ph, () => this.warnings.add(BOX_WARNING));
        const lst = lstXml(sp);
        if (b) pics.push({ x: r(b.x1 / this.size.w), y: r(b.y1 / this.size.h), w: r((b.x2 - b.x1) / this.size.w), h: r((b.y2 - b.y1) / this.size.h), ...(lst ? { lst } : {}) });
        continue;
      }
      if (!ph || SKIP_PH.has(ph.type) || !(isTitle(ph.type) || ph.type === 'subTitle' || ph.type === 'body' || ph.type === 'obj')) continue;
      const b = this.phBox(sp, ph);
      if (!b || (b.ph === 'title' && boxes.some((x) => x.ph === 'title'))) continue;
      boxes.push(b);
      from.push(sp);
    }
    const fmt = this.withMap(this.slideMap(layout, null), () => this.layoutFmt(boxes, from));
    // (another master's layout is saved under the deck's: with its whole look, not its own styles over that master's)
    const out = { boxes, ...(pics.length ? { pics } : {}), ...(fmt ? { fmt, ...(this.slideMaster ? {} : { fmtRead: structuredClone(fmt) }) } : {}) };
    this.partsOf.set(layout.path, out);
    return out;
  }

  /** The looks a layout's text styles set, or that differ from the deck master's: for each kind of placeholder, what all its boxes of that kind share. */
  private layoutFmt(boxes: PlaceholderBox[], from: Element[]): LayoutDef['fmt'] {
    const out: NonNullable<LayoutDef['fmt']> = {};
    for (const kind of ['title', 'subtitle', 'body'] as const) {
      const sps = from.filter((_, i) => boxes[i].ph === kind);
      if (!sps.length) continue;
      const master = masterFmt(this.masterOut, kind);
      const looks = sps.map((sp) => this.lookIn([kid(sp, 'txBody', 'lstStyle'), ...this.inherited(null, phOf(sp)!).map((e) => kid(e, 'txBody', 'lstStyle')), this.txStyle(kind)], kind === 'title'));
      const own = sps.map((sp) => lvlOf(kid(sp, 'txBody', 'lstStyle'), 0));
      const said: Record<string, (l: Element) => boolean> = {
        font: (l) => !!kid(l, 'defRPr', 'latin'), color: (l) => !!kid(l, 'defRPr', 'solidFill'), size: (l) => kid(l, 'defRPr')?.hasAttribute('sz') === true,
        bold: (l) => kid(l, 'defRPr')?.hasAttribute('b') === true, italic: (l) => kid(l, 'defRPr')?.hasAttribute('i') === true,
        lineSpacing: (l) => !!kid(l, 'lnSpc', 'spcPct'), spaceBefore: (l) => !!kid(l, 'spcBef'), spaceAfter: (l) => !!kid(l, 'spcAft'),
        bullet: (l) => kids(l).some((k) => /^bu(None|Char|AutoNum|Blip)$/.test(k.localName)),
      };
      const f: PlaceholderFmt = {};
      for (const k of [...FMT_TEXT, ...FMT_PARA]) {
        const v = looks[0][k];
        if (v === undefined || looks.some((x) => x[k] !== v)) continue;
        if (v !== master[k] || own.some((l) => l && said[k](l))) (f as Record<string, unknown>)[k] = v;
      }
      if (Object.keys(f).length) out[kind] = f;
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** One of the five built-in layouts as the file has it (its name, boxes and looks). */
  private takeLayout(id: LayoutId, layout: Part): void {
    if (this.ourMaster || !isBuiltinLayout(id)) return;
    const parts = this.layoutParts(layout);
    // (a layout of no kind of its own, stood in for by the nearest of the five, has no boxes to take)
    if (!parts.boxes.length && !FIVE_TYPES.has(layout.doc.documentElement.getAttribute('type') ?? '')) return;
    const usual = builtinLayout(id);
    const def: LayoutDef = { ...usual, name: kid(layout.doc.documentElement, 'cSld')?.getAttribute('name') || usual.name, ...parts };
    if (sameData(def, usual)) return;
    this.masterOut.layouts = [...(this.masterOut.layouts ?? []).filter((l) => l.id !== id), def];
  }

  /** Where the file has no layout of one of the five kinds, that one's title and text go in the master's boxes. */
  private missingLayouts(): void {
    const m = this.masterOut;
    if (this.ourMaster || !m.phBoxes) return;
    const has = (id: LayoutId) => m.layouts?.some((l) => l.id === id) || [...this.artFrom.keys()].includes(id);
    const [title, body] = m.phBoxes.map(({ lst: _lst, ...b }) => b);
    const put = (id: BuiltinLayout, boxes: PlaceholderBox[]) => { if (!has(id)) m.layouts = [...(m.layouts ?? []), { ...builtinLayout(id), boxes }]; };
    put('title-content', [title, body]);
    // (side by side, a fiftieth of the width between them, as here)
    const w = (body.w - 0.02) / 2;
    if (w > 0.05) put('two-content', [title, { ...body, w }, { ...body, x: body.x + w + 0.02, w }]);
    put('title-only', [title]);
  }

  /** The master's fonts, title and text sizes and colors, and background color, as PowerPoint has them. */
  private masterLook(part: Part = this.master): MasterPrint {
    const tx = kid(part.doc.documentElement, 'txStyles');
    const title = lvlOf(kid(tx, 'titleStyle'), 0), body = lvlOf(kid(tx, 'bodyStyle'), 0);
    const tR = kid(title, 'defRPr'), bR = kid(body, 'defRPr');
    const size = (r: Element | null) => (r?.getAttribute('sz') ? runSizePt(r.getAttribute('sz')) : undefined);
    const bg = this.background(part);
    return {
      titleFont: this.font(kid(tR, 'latin')?.getAttribute('typeface') ?? null, true),
      bodyFont: this.font(kid(bR, 'latin')?.getAttribute('typeface') ?? null, false),
      titleSize: size(tR), bodySize: size(bR), bodyLevels: this.levelSizes(part).map((v) => Math.round(v * 100)).join(' '),
      titleBold: isOn(tR?.getAttribute('b') ?? null),
      titleColor: this.color(kid(tR, 'solidFill')) ?? undefined,
      textColor: this.color(kid(bR, 'solidFill')) ?? undefined,
      background: bg ? backgroundColour(bg).toLowerCase() : undefined,
    };
  }

  /** A slide, layout or master's own background (null when it uses the one behind it). */
  private background(part: Part): Background | null {
    const bg = kid(part.doc.documentElement, 'cSld', 'bg');
    if (!bg) return null;
    const ctx = (from: string): FillContext => ({
      color: (el, ph) => this.color(el, ph),
      picture: (blipFill) => this.blipImage(from, blipFill),
      warn: (w) => this.warnings.add(w),
    });
    const pr = kid(bg, 'bgPr');
    if (pr) return readFill(pr, this.size, ctx(part.path));
    const ref = kid(bg, 'bgRef');
    if (!ref) return null;
    // one of the theme's fill styles, in the colour given
    const idx = Number(ref.getAttribute('idx') ?? 0);
    if (!idx || idx === 1000) return { kind: 'solid', color: '#ffffff' };
    const list = kid(this.themeFills, idx > 1000 ? 'bgFillStyleLst' : 'fillStyleLst');
    const style = kids(list)[(idx > 1000 ? idx - 1001 : idx - 1)];
    const got = style ? readOneFill(style, this.size, ctx(this.themePath ?? part.path), ref) : null;
    if (got) return got;
    const c = this.color(ref);
    return c ? { kind: 'solid', color: c } : null;
  }

  /** The layout part used by slides of one of our layouts (files saved here have one of each). */
  private layoutPart(id: LayoutId): Part | null {
    for (const rel of this.r.rels(this.master.path).values()) {
      // only layouts: the master's other targets (a logo, a theme) may not be XML at all (#704)
      if (rel.type !== REL.slideLayout) continue;
      const p = this.part(rel.target);
      if (p && p.doc.documentElement.localName === 'sldLayout' && p.doc.documentElement.getAttribute('type') === ({ title: 'title', 'title-content': 'obj', 'two-content': 'twoObj', 'title-only': 'titleOnly', blank: 'blank' } as const)[id]) return p;
    }
    return null;
  }

  /**
   * The logo: the picture named Logo on the master of a file saved here (a PowerPoint
   * template's pictures stay where it has them, with the rest of its artwork).
   */
  private masterLogo(): Master['logo'] {
    const pics = kids(this.master.tree, 'pic');
    const pic = this.ourMaster ? pics.find((p) => kid(p, 'nvPicPr', 'cNvPr')?.getAttribute('name') === 'Logo') : null;
    if (!pic) return null;
    const img = this.image(this.master.path, pic);
    if (!img) return null;
    return { src: img.src, px: img.px };
  }

  /**
   * Whether a structure picture saved here has lost the tags that carry its drawing (a program
   * other than PowerPoint saved the file and dropped every tag, keeping the picture and its name).
   */
  private tagsLost(): boolean {
    return this.slidePaths.some((path) => {
      if (!/name="Structure \d+"/.test(this.r.text(path) ?? '')) return false;
      const doc = this.part(path)?.doc;
      return !!doc && Array.from(doc.getElementsByTagNameNS(NS.p, 'pic')).some((pic) =>
        /^Structure \d+$/.test(kid(pic, 'nvPicPr', 'cNvPr')?.getAttribute('name') ?? '') && !kid(pic, 'nvPicPr', 'nvPr', 'custDataLst'));
    });
  }

  /** The text of a shape as plain text (paragraphs on lines of their own). */
  private plain(sp: Element, raw = false): string {
    return paragraphsOf(kid(sp, 'txBody')).map((p) => unwrapAlt(kids(p)).filter((k) => k.localName === 'r' || k.localName === 'fld' || k.localName === 'br').map((k) => (k.localName === 'br' ? '\n' : raw ? kid(k, 't')?.textContent ?? '' : runText(k))).join('')).join('\n');
  }

  /**
   * A shape's text to match against the text its tag saved: as PowerPoint shows it, or as it is
   * written where that is what was saved (a file from before _x000B_ in a run was read as a line
   * break, whose text typed with one saved it as written).
   */
  private plainAs(sp: Element, saved: unknown): string {
    const now = this.plain(sp);
    if (now === saved || typeof saved !== 'string') return now;
    const raw = this.plain(sp, true);
    return raw === saved ? raw : now;
  }

  // ---------------------------------------------------------------- the template's artwork

  /** The template's artwork and theme (from PowerPoint's master and layouts, or kept by a file saved here). */
  private art: TemplateArt | null = null;
  /** Which layout part each of our layouts took its artwork from, and that artwork (to tell two layouts' artwork apart). */
  private artFrom = new Map<LayoutId, { path: string; key: string }>();
  /** Each layout part's artwork, once read. */
  private layers = new Map<string, ArtLayer | null>();

  /**
   * The template's theme, color map and master artwork: everything on a PowerPoint master that
   * isn't a placeholder, or what a file saved here marked as the template's.
   */
  private readArt(): void {
    const ids = this.artIds;
    if (this.ourMaster && !ids) return; // made here, with no template's artwork
    const art: TemplateArt = { size: { ...this.size } };
    if (this.themePath && (!this.ourMaster || ids?.theme)) {
      const path = this.themePath;
      const t = this.orElse(THEME_WARNING, () => this.keepPart(path), () => null, sideRefusal);
      if (t) art.theme = t;
    }
    if (!sameMap(this.masterClrMap, USUAL_CLRMAP)) art.clrMap = { ...this.masterClrMap };
    const only = (list: number[] | undefined) => { const set = new Set(list ?? []); return (el: Element) => set.has(shapeId(el)); };
    const master = this.artLayer(this.artShapes(this.master, ids ? only(ids.master) : () => true));
    if (master) art.master = master;
    this.art = art;
    if (!ids) return;
    // a file saved here: its layouts are ours, in order, each with the artwork marked as its own
    const rels = this.r.rels(this.master.path);
    const parts = kids(kid(this.master.doc.documentElement, 'sldLayoutIdLst'), 'sldLayoutId').map((x) => rels.get(rAttr(x, 'id') ?? '')?.target);
    deckLayouts(this.masterOut).forEach((def, i) => this.orElse(ART_LOST_WARNING, () => {
      const part = this.part(parts[i] ?? null);
      if (!part) return;
      const hide = /^(0|false)$/.test(part.doc.documentElement.getAttribute('showMasterSp') ?? '');
      const clrMap = this.overrideOf(part);
      const layer = this.artLayer(this.artShapes(part, only(ids.layouts?.[def.id])), clrMap ?? undefined);
      if (!layer && !hide && !clrMap) return;
      art.layouts = { ...art.layouts, [def.id]: { ...(layer ?? { contents: emptyContents(), xml: [], rels: [] }), ...(hide ? { hideMaster: true } : {}), ...(clrMap ? { clrMap } : {}) } };
    }, () => undefined));
  }

  /** Our layout for each PowerPoint layout the slides use (by its part). */
  private layoutOf = new Map<string, LayoutId>();

  /**
   * The master's layouts no slide uses, as layouts of the deck too (Section Header, Comparison,
   * a second Title and Content…), so that a save still has every layout the template had (for
   * New Slide here and in PowerPoint). One of the five's kinds is that one of the five while no
   * slide's layout stands for it, with its artwork.
   */
  private unusedLayouts(): void {
    if (this.ourMaster) return;
    const taken = new Set(this.layoutOf.values());
    const rels = this.r.rels(this.master.path);
    for (const x of kids(kid(this.master.doc.documentElement, 'sldLayoutIdLst'), 'sldLayoutId')) {
      const part = this.part(rels.get(rAttr(x, 'id') ?? '')?.target ?? null);
      if (part && !this.layoutOf.has(part.path)) this.orElse(LAYOUT_WARNING, () => this.unusedLayout(part, taken), () => undefined);
    }
  }

  private unusedLayout(part: Part, taken: Set<LayoutId>): void {
    const builtin = FIVE_TYPES.get(part.doc.documentElement.getAttribute('type') ?? '');
    if (builtin && !taken.has(builtin)) {
      taken.add(builtin);
      this.layoutOf.set(part.path, builtin);
      // (its artwork, rather than another of its kind's that finishArt might find first)
      if (this.art && !this.artFrom.has(builtin)) this.claimArt(builtin, part);
      return;
    }
    // (another layout of one of the five's kinds is a layout of its own, as artLayout makes one,
    // saved as the kind it is)
    let id = this.customLayout(part, !!builtin);
    if (!id || id === 'blank') id = this.customLayout(part, true);
    if (!id) return;
    const t = part.doc.documentElement.getAttribute('type') ?? '';
    const def = this.masterOut.layouts?.find((l) => l.id === id);
    if (def && !def.pptType && t && t !== 'cust' && /^[A-Za-z]+$/.test(t)) def.pptType = t;
    this.layoutOf.set(part.path, id);
    if (this.art && !this.artFrom.has(id)) this.claimArt(id, part);
  }

  /** The deck's master gets the artwork read (and layouts no slide uses keep theirs, for slides added later). */
  private finishArt(): void {
    const art = this.art;
    if (!art) return;
    if (!this.ourMaster) {
      for (const rel of this.r.rels(this.master.path).values()) {
        const part = rel.type === REL.slideLayout ? this.part(rel.target) : null;
        if (!part) continue;
        this.orElse(LAYOUT_WARNING, () => {
          const id = FIVE_TYPES.get(part.doc.documentElement.getAttribute('type') ?? '');
          if (id && !this.artFrom.has(id)) this.claimArt(id, part);
        }, () => undefined);
      }
    }
    // the theme colors the slides use, saved as theme colors again while the theme is the file's
    if (art.theme && this.themeColors.size) art.colors = Object.fromEntries(this.themeColors);
    if (art.master || art.layouts || art.theme || art.clrMap) this.masterOut.art = art;
  }

  /**
   * The layout a slide gets, given the artwork of its PowerPoint layout: the layout found for it,
   * unless another PowerPoint layout of the same kind (a second Title and Content with a picture
   * on it, or another master's with its boxes elsewhere) gave that one other artwork, boxes or
   * looks, when it becomes a layout of its own.
   */
  private artLayout(layout: Part | null, id: LayoutId): LayoutId {
    if (!this.art || this.ourMaster || !layout) return id;
    const had = this.artFrom.get(id);
    if (!had) { this.claimArt(id, layout); return id; }
    if (had.path === layout.path || had.key === this.artKey(layout)) return id;
    const own = this.customLayout(layout, true);
    if (!own || own === id) return id;
    if (!this.artFrom.has(own)) this.claimArt(own, layout);
    return own;
  }

  /** One of our layouts takes a PowerPoint layout's artwork. */
  private claimArt(id: LayoutId, layout: Part): void {
    this.artFrom.set(id, { path: layout.path, key: this.artKey(layout) });
    this.orElse(LAYOUT_WARNING, () => this.takeLayout(id, layout), () => undefined);
    const layer = this.layoutLayer(layout);
    if (layer && this.art) this.art.layouts = { ...this.art.layouts, [id]: layer };
  }

  /** Each layout's key, made once: the slides on it can be hundreds, and its pictures large. */
  private artKeys = new Map<string, string>();
  private artKey(layout: Part): string {
    const had = this.artKeys.get(layout.path);
    if (had !== undefined) return had;
    const l = this.layoutLayer(layout);
    const { boxes, pics, fmt } = this.orElse(LAYOUT_WARNING, () => this.layoutParts(layout), () => ({ boxes: [] } as LayoutParts));
    const key = bytesHash(new TextEncoder().encode(this.printed([boxes.map(({ lst: _lst, ...b }) => b), pics ?? [], fmt ?? {}]) + this.layerKey(l)));
    this.artKeys.set(layout.path, key);
    return key;
  }

  private layerKey(l: ArtLayer | null): string {
    // (its pictures and links too: the XML names them only by their place in `rels`)
    return l ? this.printed([l.xml, !!l.hideMaster, l.clrMap ?? null, l.rels]) : '';
  }

  /** The print of each long text in what is compared (a picture's data URL), made once; by a short sample of it, as a Map tells texts of tens of thousands of characters apart by their length alone (V8), slow with thousands of pictures. */
  private longPrints = new Map<string, [string, string][]>();
  /** Something as text to compare, with each long text in it by its print: a picture used many times would else be written out as often. */
  private printed(x: unknown): string {
    return JSON.stringify(x, (_k, v: unknown) => {
      if (typeof v !== 'string' || v.length < 1000) return v;
      let short = `${v.length} ${v.slice(-60)}`;
      for (let i = 1; i < 32; i++) short += v.slice(Math.floor((v.length * i) / 32), Math.floor((v.length * i) / 32) + 4);
      const like = this.longPrints.get(short) ?? [], had = like.find(([text]) => text === v);
      if (had) return had[1];
      const p = bytesHash(new TextEncoder().encode(v));
      // (few to a sample: texts made to be alike there would each be compared with all the others)
      if (like.length < 8) this.longPrints.set(short, [...like, [v, p]]);
      return p;
    });
  }

  /**
   * A PowerPoint layout's artwork: its own, after its master's when that is another master than
   * the deck's (whose artwork then isn't shown with it); null when it adds nothing.
   */
  private layoutLayer(layout: Part): ArtLayer | null {
    if (this.layers.has(layout.path)) return this.layers.get(layout.path)!;
    const out = this.orElse(ART_LOST_WARNING, () => this.readLayoutLayer(layout), () => null);
    this.layers.set(layout.path, out);
    return out;
  }

  private readLayoutLayer(layout: Part): ArtLayer | null {
    const hide = /^(0|false)$/.test(layout.doc.documentElement.getAttribute('showMasterSp') ?? '');
    const mp = this.r.relOfType(layout.path, REL.slideMaster);
    const other = mp && mp !== this.master.path ? this.part(mp) : null;
    const clrMap = this.overrideOf(layout);
    const shapes = [...(other && !hide ? this.artShapes(other, () => true) : []), ...this.artShapes(layout, () => true)];
    const layer = this.artLayer(shapes, clrMap ?? undefined);
    return layer || hide || other || clrMap
      ? { ...(layer ?? { contents: emptyContents(), xml: [], rels: [] }), ...(hide || other ? { hideMaster: true } : {}), ...(clrMap ? { clrMap } : {}) }
      : null;
  }

  /** The color map a slide shows its theme colors through: its own, else its layout's, else the master's. */
  private slideMap(s: Part, layout: Part | null): Record<string, string> {
    return { ...this.masterClrMap, ...((layout && this.overrideOf(layout)) ?? {}), ...(this.overrideOf(s) ?? {}) };
  }

  /** `read` with theme colors going through `map`, the color map before it back after. */
  private withMap<T>(map: Record<string, string>, read: () => T): T {
    const was = this.clrMap;
    this.clrMap = map;
    try { return read(); } finally { this.clrMap = was; }
  }

  /** A layout's or slide's own color map (clrMapOvr), when it has one. */
  private overrideOf(part: Part): Record<string, string> | null {
    const o = kid(part.doc.documentElement, 'clrMapOvr', 'overrideClrMapping');
    if (!o) return null;
    const map = colorMapOf(o);
    return Object.keys(map).length && !sameMap(map, this.masterClrMap) ? map : null;
  }

  /** The shapes on a master or layout that aren't placeholders (and that `pick` takes), each with its part. */
  private artShapes(part: Part, pick: (el: Element) => boolean): { part: Part; el: Element }[] {
    return kids(part.tree).filter((el) => ART_SHAPES.has(el.localName) && !isPlaceholder(el) && pick(el))
      .flatMap((el) => { const own = el.localName === 'grpSp' || el.localName === 'AlternateContent' ? withoutPlaceholders(el) : el; return own ? [{ part, el: own }] : []; });
  }

  /**
   * Artwork as kept (each shape's XML, its pictures and links beside it) and as drawn here (read
   * as a slide's shapes are, in their order). Shapes pointing at parts that can't be kept
   * (charts, embedded objects) are left out. Null when there are none.
   */
  private artLayer(shapes: { part: Part; el: Element }[], clrMap?: Record<string, string>): ArtLayer | null {
    const xml: string[] = [], rels: KeptRel[] = [];
    const kept: { part: Part; el: Element }[] = [];
    for (const sh of shapes) {
      const had = rels.length;
      const x = this.orElse(ART_LOST_WARNING, () => this.keepXml(sh.part.path, sh.el, rels), () => undefined);
      if (x === undefined) { rels.length = had; continue; }
      if (x === null) { this.warnings.add('Some of the template\'s objects (charts, embedded objects) were left off its slide master or layouts.'); continue; }
      xml.push(x);
      kept.push(sh);
    }
    if (!xml.length) return null;
    return { contents: this.artContents(kept, clrMap), xml, rels };
  }

  /** Artwork read as a slide's shapes are, for drawing here (in its own color map); what it can't show here isn't warned about, as the file keeps it. */
  private artContents(shapes: { part: Part; el: Element }[], clrMap?: Record<string, string>): Contents {
    const doc = new Doc();
    doc.style = { ...this.masterOut.drawing };
    const saved = { warnings: this.warnings, paper: this.paper, clrMap: this.clrMap, curPath: this.curPath, tables: this.tables, placed: this.placed, drawn: this.drawn, highlightPics: this.highlightPics, spidTargets: this.spidTargets, ownGroups: this.ownGroups, picPending: this.picPending, recovered: this.recovered };
    this.warnings = new Set();
    // (the pictures of the structures on it are found by their numbers in it, which are others on the slide)
    this.picPending = [];
    // (through the master's color map and the layout's own, never the slide's being read when the
    // artwork is first met: the layout's artwork is kept once, for every slide on it)
    this.clrMap = { ...this.masterClrMap, ...(clrMap ?? {}) };
    // (see-through colors on it are over its own background: its layout's, else the master's)
    const under = this.orElse(ART_WARNING, () => this.background(shapes[shapes.length - 1].part), () => null) ?? slideBackground(this.masterOut, 'title-content');
    this.paper = paperColor(under);
    this.tables = [];
    this.tableParts.clear();
    this.tableSeq.clear();
    this.geoIds.clear();
    this.geoCopies.clear();
    this.geoOriginals.clear();
    this.readEnds.clear();
    this.flippedGroups = [];
    for (const m of Object.values(this.savedIds)) m.clear();
    this.placed = [];
    this.drawn = [];
    this.highlightPics = [];
    this.spidTargets = null;
    this.ownGroups = [];
    try {
      doc.bulk(() => {
        for (const { part, el } of shapes) {
          this.curPath = part.path;
          const pending = this.picPending.length;
          // (one that can't be drawn here is still kept in the file)
          this.orElse(ART_WARNING, () => this.element(part, null, el, IDENTITY, doc), () => {
            this.picPending.length = pending;
            this.inlineMath = null;
            this.zoomBack = null;
            this.zoomSummary = false;
          });
        }
        for (const finish of [() => this.resolveStereoGroups(doc), () => this.placeTables(doc), () => groupsNumbered(doc), () => this.stackAsPlaced(doc)]) this.orElse(ART_WARNING, finish, () => undefined);
      });
    } finally {
      // (what it can't show isn't said, but what could not be read is)
      if (this.warnings.has(ART_WARNING)) saved.warnings.add(ART_WARNING);
      Object.assign(this, saved);
    }
    return doc.contents();
  }

  /**
   * A shape's XML to keep, with each relationship it uses written as `__REL_n__` (rels[n] kept
   * beside it: a picture's bytes, or a link's target). Links to slides and tags are taken off;
   * null when it uses a part that can't be kept.
   */
  private keepXml(from: string, el: Element, rels: KeptRel[]): string | null {
    const copy = el.cloneNode(true) as Element;
    // the part's namespace declarations, on the copy: its prefixes stay as they were (r:embed, and
    // the ones an mc:AlternateContent's Requires names), declared once
    const XMLNS = 'http://www.w3.org/2000/xmlns/';
    const root = el.ownerDocument.documentElement;
    if (root !== el) for (const a of Array.from(root.attributes)) if (a.namespaceURI === XMLNS && !copy.hasAttribute(a.name)) copy.setAttributeNS(XMLNS, a.name, a.value);
    for (const [k, v] of [['a', NS.a], ['r', NS.r], ['p', NS.p]]) if (!copy.hasAttribute(`xmlns:${k}`)) copy.setAttributeNS(XMLNS, `xmlns:${k}`, v);
    const map = this.r.rels(from);
    const drop: Element[] = [];
    for (const e of [copy, ...Array.from(copy.getElementsByTagName('*'))]) {
      for (const a of Array.from(e.attributes)) {
        if (a.namespaceURI !== NS.r || !a.value) continue;
        const rel = map.get(a.value);
        let kept: KeptRel | null = null;
        if (rel?.external) kept = { type: rel.type, target: rel.target, external: true };
        else if (rel && /\/(image|hdphoto)$/.test(rel.type)) {
          const bytes = this.r.bytes(rel.target);
          const ext = partExt(rel.target);
          // (a part named without an extension keeps none: its type is in its data)
          if (bytes) kept = { type: rel.type, data: this.mediaSrc(rel.target, bytes, this.mediaMime(rel.target, bytes)), ...(ext ? { ext } : {}) };
        }
        if (kept) { rels.push(kept); e.setAttributeNS(NS.r, a.name, `__REL_${rels.length - 1}__`); continue; }
        // a link to a slide, or tags: they come off; anything else can't be kept
        if (e.localName === 'hlinkClick' || e.localName === 'hlinkHover' || e.localName === 'hlinkMouseOver') drop.push(e);
        else if (e.localName === 'tags' && e.parentElement?.localName === 'custDataLst') drop.push(e.parentElement);
        else return null;
      }
    }
    for (const e of drop) e.parentNode?.removeChild(e);
    return elementXml(copy);
  }

  /** A part kept whole (the theme), with its pictures. */
  private keepPart(path: string): KeptXmlPart | null {
    let doc: Document | null = null;
    try { doc = this.r.xml(path); } catch { doc = null; }
    if (!doc) return null;
    const rels: KeptRel[] = [];
    const xml = this.keepXml(path, doc.documentElement, rels);
    return xml === null ? null : { xml, rels };
  }

  // ---------------------------------------------------------------- slides

  /**
   * A slide, or as much of it as was read when something in it could not be (a damaged part no check here foresaw):
   * the pictures, shapes and text read before that, on a blank slide, with a note, so one slide never costs the
   * whole deck. A file this reader refuses (with a reason of its own: too deep, too big, damaged) is still refused.
   */
  private slideOrWhatWasRead(path: string): PptxSlide {
    const doc = new Doc();
    // (the ChemDraw objects kept so far: those the slide adds, only ever after these, are taken back if it fails;
    // the structure pictures it adds are taken back by slide() itself)
    const olesBefore = this.oleKept.size;
    try {
      return this.slide(path, doc);
    } catch (e) {
      if (refusal(e)) throw e;
      const targets = this.spidTargets;
      // (what reading one slide sets for the time being, back as it is between slides)
      this.clrMap = { ...this.masterClrMap };
      this.spidTargets = null;
      this.inlineMath = null;
      this.inCell = false;
      this.mirrored = false;
      this.inHidden = false;
      this.groupDepth = 0;
      this.zoomBack = null;
      this.zoomSummary = false;
      this.picPending.splice(0);
      let n = 0;
      for (const id of [...this.oleKept.keys()]) if (n++ >= olesBefore) this.oleKept.delete(id);
      // (a slide not read whole is not one whose canvas settings can be told to be as saved)
      this.partsRead[this.slideAt] = null;
      // the rest of what slide() reads, each part on its own, so one that can't be read costs only itself (and is named)
      const lost: string[] = [];
      const tryRead = <T>(what: string | null, read: () => T): T | undefined => {
        try { return read(); } catch (x) { if (refusal(x)) throw x; if (what) lost.push(what); return undefined; }
      };
      const s = tryRead(null, () => this.part(path));
      const layout = tryRead(null, () => this.part(this.r.relOfType(path, REL.slideLayout))) ?? null;
      const root = s?.doc.documentElement;
      const tags = tryRead(null, () => (s ? this.tagsOf(path, kid(root!, 'cSld')) : {})) ?? {};
      // (the steps that finish the slide's things, those that had not run: a step that failed part way is not run again)
      if (s) {
        doc.bulk(() => {
          for (const [step, what, run] of this.finishSteps(doc, tags)) {
            if (this.stepsDone.has(step)) continue;
            if (this.stepsBegun.has(step)) { if (what) lost.push(what); continue; }
            tryRead(what, run);
          }
        });
      }
      const blank: LayoutId = hasLayout(this.masterOut, 'blank') ? 'blank' : 'title-content';
      const id = tryRead('layout', () => (tags[TAG.layout] as LayoutId | undefined) ?? this.artLayout(layout, this.layoutId(layout, doc)));
      if (layout && id && !this.layoutOf.has(layout.path)) this.layoutOf.set(layout.path, id);
      const lay: LayoutId = !id ? blank : hasLayout(this.masterOut, id) ? id : 'title-content';
      const shows = s ? tryRead('background', () => this.slideShows(s, layout, lay)) ?? {} : {};
      this.clrMap = { ...this.masterClrMap };
      const flags = root ? this.slideFlags(root) : {};
      const warn = (w: string) => this.warnings.add(w);
      const transition = root ? tryRead('transition', () => readTransition(root, warn)) : undefined;
      if (root && targets) tryRead(null, () => this.boxTiming(root, targets));
      // its animations, of the things that were read
      let anims: Anim[] = [];
      if (root && kids(root, 'timing').length) {
        if (targets) {
          tryRead('highlight animations', () => this.findHighlights(doc, targets));
          tryRead('video and sound settings', () => this.mediaTiming(root, doc, targets));
          anims = tryRead('animations', () => readTiming(root, (spid) => targets.get(spid) ?? null, warn, (id) => paraLines(doc, id))) ?? [];
        } else lost.push('animations');
      }
      // (the canvas, its keyframe moves and its turns in 3-D, as for a slide read whole)
      const saved = tryRead('canvas', () => this.slideCanvas(tags, anims));
      const canvas = saved?.canvas;
      if (saved) anims = saved.anims;
      const comments = tryRead('comments', () => this.comments(path)) ?? [];
      const hf = s ? tryRead('header and footer', () => this.slideHF(s, tags, lay)) : undefined;
      const refs = this.slideRefs(tags);
      // (a slide saved here: its things given back the ids they were saved with, when that can be done)
      const ours = tags[TAG.layout] !== undefined;
      const back = ours ? tryRead(null, () => savedIdsBack(doc, this.savedIds)) ?? null : null;
      const contents = (back && tryRead(null, () => contentsWithIds(doc, back))) || doc.contents();
      const animsOut = back && anims.length ? tryRead(null, () => followIds(anims, back)) ?? [] : anims;
      // (and its notes, when they can be read)
      const notes = tryRead('notes', () => this.notes(path)) ?? { notes: '' };
      const names = [...new Set(lost)];
      this.warnings.add(`Part of slide ${this.slideAt + 1} could not be read; what was read of it came in${names.length ? `, but not its ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]}` : ''}.`);
      return {
        ...refs, layout: lay, contents, ...notes, ...shows, ...flags,
        ...(transition && (transition.kind !== 'none' || transition.advanceAfter !== undefined) ? { transition } : {}),
        ...(animsOut.length ? { anims: animsOut } : {}), ...(comments.length ? { comments } : {}), ...(hf ? { hf } : {}),
        // (its own copies of the layout's items in place of the layout's, unless its things failed to be read
        // before any but placeholders was; the steps after them are begun only once all are)
        ...(canvas ? { canvas } : {}), ...(tags[TAG.ownItems] === '1' && (this.stepsBegun.size || doc.shapes.size || doc.atoms.size || doc.arrows.size || [...doc.captions.values()].some((c) => !c.ph)) ? { ownItems: true } : {}),
      };
    }
  }

  /** The background PowerPoint shows on a slide: its own, else its layout's, else the master's. */
  private behind(s: Part, layout: Part | null, lay: LayoutId): Background {
    // (its theme colors through the slide's color map, as the rest of the slide: clrMapOvr; coordinators #234)
    // (a master's background shown through a slide's or layout's own map is the slide's own: a dark variant)
    // (and a second master's background is the slide's own: the deck's master is the first's)
    const ovr = !!(this.overrideOf(s) || (layout && this.overrideOf(layout)));
    const mp = layout ? this.r.relOfType(layout.path, REL.slideMaster) : null;
    const masterPart = (ovr || (mp && mp !== this.master.path)) ? this.part(mp) : null;
    return this.withMap(this.slideMap(s, layout), () => this.background(s) ?? (layout ? this.background(layout) : null) ?? (masterPart ? this.background(masterPart) : null)) ?? slideBackground(this.masterOut, lay);
  }

  /** What a slide shows behind its things: its background where it differs from its layout's in our master (the slide's own when ours would differ). */
  private slideShows(s: Part, layout: Part | null, lay: LayoutId): { background?: Background } {
    const shown = this.behind(s, layout, lay);
    const background = sameBackground(shown, slideBackground(this.masterOut, lay)) ? undefined : shown;
    return background ? { background } : {};
  }

  /** A slide's Hide Background Graphics and Hide Slide. */
  private slideFlags(root: Element): { hideGraphics?: boolean; hidden?: boolean } {
    const hideGraphics = /^(0|false)$/.test(root.getAttribute('showMasterSp') ?? '');
    // Hide Slide: PowerPoint's show="0"
    const hidden = /^(0|false)$/.test(root.getAttribute('show') ?? '');
    return { ...(hideGraphics ? { hideGraphics } : {}), ...(hidden ? { hidden } : {}) };
  }

  /** The finishing steps begun and done on the slide being read (so one read again after a failure runs each once at most). */
  private stepsBegun = new Set<string>();
  private stepsDone = new Set<string>();

  /**
   * What a slide's things are finished with once its tree is read, in order: each with its name, what
   * a note calls it when it can't be done (null: nothing the note need name), and the step.
   */
  private finishSteps(doc: Doc, tags: Record<string, string>): [string, string | null, () => void][] {
    return [
      // (each structure's enhanced stereo groups numbered apart from those of the others: &1 of one is not &1 of another)
      ['stereo', 'stereo groups', () => this.resolveStereoGroups(doc)],
      // (the tables first: one in a group has the group's number, given with the others')
      ['tables', 'tables', () => this.placeTables(doc)],
      // (before a group new here can be given a number that a saved one had)
      ['ungrouped', null, () => { ungrouped(doc, tags[TAG.wholeGroups], this.ownGroups); partsUngrouped(doc, tags[TAG.partGroups], this.ownGroups); }],
      ['groups', null, () => groupsNumbered(doc)],
      ['ownGroups', null, () => { ownGroupsAlone(doc, this.ownGroups); apartGroupsDone(doc); }],
      // things stacked as PowerPoint stacks them (a white box over part of a scheme stays over it)
      ['stack', null, () => this.stackAsPlaced(doc)],
      // a scheme saved over several pictures (a Smart Scheme built step by step, each step a
      // picture): its steps are joined up again, and its frame finds what it surrounds
      ['steps', null, () => { if (tags[TAG.steps]) restoreSteps(doc, tags[TAG.steps]); }],
      // what things name by id across the slide's pictures, shapes and text (a caption tied to a structure, a pin, a frame's members…)
      ['links', null, () => { if (tags[TAG.links]) restoreLinks(doc, tags[TAG.links], this.savedIds, this.drawn); gluedEnds(doc, this.readEnds, this.geoIds, this.geoCopies, this.flippedGroups, this.geoOriginals); }],
      // (text measured as laid out: a caption is inside a frame only if all its text is; placeholder
      // text at its layout's sizes, as it was read)
      ['frames', null, () => { fillFrameMembers(doc, this.slideMeasure(doc)); figureParts(doc, this.ownHidden(tags[TAG.ownHidden])); }],
    ];
  }

  /**
   * A slide's canvas, as saved here, and its animations with what PowerPoint can't hold put back:
   * the canvas's keyframe moves, and Turn in 3-D (written for PowerPoint as a Spin of next to nothing).
   */
  private slideCanvas(tags: Record<string, string>, anims: Anim[]): { canvas: ReturnType<typeof readCanvasTag>; anims: Anim[] } {
    // a canvas slide saved here
    const canvas = readCanvasTag(tags[TAG.canvas]);
    // its keyframe moves (which PowerPoint can't hold) back among its animations
    if (canvas) anims = withCameraMoves(anims, tags[TAG.canvas]);
    // Turn in 3-D: its views back
    if (tags[TAG.turn3d]) anims = withTurns(anims, tags[TAG.turn3d]);
    return { canvas, anims };
  }

  /** How the slide's videos and sounds play, given to them. */
  private mediaTiming(root: Element, doc: Doc, targets: Map<number, AnimTarget>): void {
    const how = readMediaTiming(root);
    doc.bulk(() => {
      for (const [spid, m] of how) {
        const t = targets.get(spid);
        const sh = t?.kind === 'shape' ? doc.shapes.get(t.id) : undefined;
        if (!sh?.video) continue;
        const next: Media = { ...sh.video, ...m };
        if (next.once === false) delete next.once;
        doc.updateShape(sh.id, { video: next });
      }
    });
  }

  /** The references a slide's lines show (the lines themselves are made again from them). */
  private slideRefs(tags: Record<string, string>): SlideRefs {
    if (!tags[TAG.slideRefs]) return {};
    try { return cleanSlideRefs(JSON.parse(tags[TAG.slideRefs])); } catch { return {}; }
  }

  private slide(path: string, doc: Doc): PptxSlide {
    const s = this.part(path)!;
    const layoutPath = this.r.relOfType(path, REL.slideLayout);
    const layout = this.part(layoutPath);
    if (layoutPath && !this.r.has(layoutPath)) this.warnings.add(LAYOUT_WARNING);
    // theme colors go through the slide's color map: its own, else its layout's, else the master's
    this.clrMap = this.slideMap(s, layout);
    // every theme color on the slide, also where its text and shapes come from our tags (a file saved here)
    for (const c of Array.from(s.doc.getElementsByTagNameNS(NS.a, 'schemeClr'))) if (c.parentElement) this.color(c.parentElement);
    const tags = this.tagsOf(path, kid(s.doc.documentElement, 'cSld'));
    this.curPath = path;
    this.partsRead[this.slidePaths.indexOf(path)] = readPart(tags[TAG.canvasPart], tags[TAG.canvasKeep], s.tree, (legacy) => slideSettingsPrint(s.doc.documentElement, (x) => readTransition(x, () => undefined), (rid) => {
      const t = this.r.rels(path).get(rid)?.target;
      return (t && this.r.hash(t)) || '';
    }, undefined, legacy), () => this.warnings.add(DAMAGED_WARNING), (id) => {
      const t = this.r.rels(path).get(id)?.target;
      return t ? this.r.hash(t) : null;
    }, (name) => themeColorHex(this.theme.colors, name, this.clrMap));
    if (tags[TAG.slideId]) this.slideIds.set(Number(tags[TAG.slideId]), this.slidePaths.indexOf(path));
    doc.style = { ...this.masterOut.drawing };
    // a slide saved here: read with ids of its own, each thing given the id it was saved with
    // once the slide is read (so it saves with the same ids again, and what its tags name by id
    // names the same things); a slide from PowerPoint keeps the ids it is read with
    const ours = tags[TAG.layout] !== undefined;
    if (ours) doc.reserveIds(READING_IDS - 1);
    // files saved here say which layout each slide has; a title slide can have its own colours
    // (a PowerPoint file's, by its layout: its text is read over that layout's look)
    this.curLayout = (tags[TAG.layout] as LayoutId | undefined) ?? this.layoutBefore(layout);
    this.paper = paperColor(this.behind(s, layout, this.curLayout && hasLayout(this.masterOut, this.curLayout) ? this.curLayout : 'title-content'));
    apartThings.set(doc, { ...noneApart(), on: Number(tags[TAG.slideId] ?? 0) });
    this.tables = [];
    this.tableParts.clear();
    this.geoIds.clear();
    this.geoCopies.clear();
    this.geoOriginals.clear();
    this.readEnds.clear();
    this.flippedGroups = [];
    for (const m of Object.values(this.savedIds)) m.clear();
    const root = s.doc.documentElement;
    this.spidTargets = kids(root, 'timing').length ? new Map() : null;
    this.played = new Set(kids(root, 'timing').flatMap((x) => Array.from(x.getElementsByTagNameNS(NS.p, 'spTgt'), (g) => Number(g.getAttribute('spid') ?? NaN))));
    this.tableSpids.clear();
    this.drawn = [];
    this.highlightPics = [];
    this.placed = [];
    this.tableSeq.clear();
    this.ownGroups = [];
    this.stepsBegun.clear();
    this.stepsDone.clear();
    doc.bulk(() => {
      this.tree(s, layout, s.tree, IDENTITY, doc);
      for (const [step, , run] of this.finishSteps(doc, tags)) { this.stepsBegun.add(step); run(); this.stepsDone.add(step); }
    });
    const id = (tags[TAG.layout] as LayoutId | undefined) ?? this.artLayout(layout, this.layoutId(layout, doc));
    if (layout && !this.layoutOf.has(layout.path)) this.layoutOf.set(layout.path, id);
    this.clrMap = { ...this.masterClrMap };
    const warn = (w: string) => this.warnings.add(w);
    const transition = readTransition(root, warn);
    const targets = this.spidTargets;
    if (targets) {
      this.boxTiming(root, targets);
      this.findHighlights(doc, targets);
      this.mediaTiming(root, doc, targets);
    }
    let anims = targets ? readTiming(root, (spid) => targets.get(spid) ?? null, warn, (id) => paraLines(doc, id)) : [];
    const comments = this.comments(path);
    const lay: LayoutId = hasLayout(this.masterOut, id) ? id : 'title-content';
    const { background, hideGraphics, hidden } = { ...this.slideShows(s, layout, lay), ...this.slideFlags(root) };
    const hf = this.slideHF(s, tags, lay);
    const { canvas, anims: withSaved } = this.slideCanvas(tags, anims);
    anims = withSaved;
    const refs = this.slideRefs(tags);
    // what its ChemDraw objects read as, with the slide finished
    for (const [id, k] of this.oleKept) if (!k.print) Object.assign(k, olePrint(doc, oleItems(doc, id)));
    // (with the slide read, its things' ids for good: those saved, then new ones)
    const back = ours ? savedIdsBack(doc, this.savedIds) : null;
    const out: PptxSlide = {
      ...refs,
      layout: lay, contents: back ? contentsWithIds(doc, back) : doc.contents(), ...this.notes(path),
      ...(background ? { background } : {}), ...(hideGraphics ? { hideGraphics } : {}), ...(hidden ? { hidden } : {}), ...(hf ? { hf } : {}),
      ...(transition && (transition.kind !== 'none' || transition.advanceAfter !== undefined) ? { transition } : {}), ...(anims.length ? { anims: back ? followIds(anims, back) : anims } : {}),
      ...(comments.length ? { comments } : {}), ...(canvas ? { canvas } : {}), ...(tags[TAG.ownItems] === '1' ? { ownItems: true } : {}),
    };
    // and its structure pictures, by what they show, last of all (so a slide that fails before
    // this adds none; one that fails in it takes back what it added)
    const undo: (() => void)[] = [];
    try {
      for (const p of this.picPending.splice(0)) {
        const sel = {
          atoms: new Set([...p.sel.atoms].filter((id) => doc.atoms.has(id))), bonds: new Set([...p.sel.bonds].filter((id) => doc.bonds.has(id))),
          captions: new Set([...p.sel.captions].filter((id) => doc.captions.has(id))), arrows: new Set([...p.sel.arrows].filter((id) => doc.arrows.has(id))), shapes: new Set([...p.sel.shapes].filter((id) => doc.shapes.has(id))),
        };
        const got = picturePrint(doc, sel);
        // the same print for pictures that differ (the same structure drawn twice, each with its own
        // picture): which one a structure of that print had can't be told, so none is kept for it
        // and every such structure is drawn afresh, never with another one's picture
        const was = this.picKept.get(got.print);
        if (this.picAmbiguous.has(got.print)) continue;
        // (the SVG holds where the structure stood, so only the PNG and the size tell pictures apart)
        if (was && (!sameBytes(was.png, p.png) || Math.abs((was.frame.x2 - was.frame.x1) - (p.frame.x2 - p.frame.x1)) > 1e-6 || Math.abs((was.frame.y2 - was.frame.y1) - (p.frame.y2 - p.frame.y1)) > 1e-6)) {
          undo.push(() => { this.picKept.set(got.print, was); this.picAmbiguous.delete(got.print); });
          this.picKept.delete(got.print);
          this.picAmbiguous.add(got.print);
          continue;
        }
        undo.push(() => { if (was) this.picKept.set(got.print, was); else this.picKept.delete(got.print); });
        this.picKept.set(got.print, { svg: p.svg, png: p.png, x: got.x, y: got.y, frame: p.frame });
      }
    } catch (e) {
      for (const u of undo.reverse()) u();
      throw e;
    }
    // (kept until here: a slide that fails after its animations were read has them read again, slideOrWhatWasRead)
    this.spidTargets = null;
    return out;
  }

  /** The slide number, footer and date a slide shows, where they differ from what the master says. */
  private slideHF(s: Part, tags: Record<string, string>, lay: LayoutId): SlideHF | undefined {
    // the slide number, footer and date it shows, where they differ from what the master says
    const has = (t: string) => kids(s.tree, 'sp').some((sp) => phOf(sp)?.type === t);
    const m = this.masterOut;
    const own: SlideHF = {};
    if (has('sldNum') !== showsNumber(m, lay)) own.number = has('sldNum');
    if (m.footer.trim() && has('ftr') !== showsFooter(m, lay)) own.footer = has('ftr');
    // (with no footer text, its own switch from its tag, written beside no footer on the slide:
    // a footer put on the slide in PowerPoint since is PowerPoint's)
    else if (!m.footer.trim() && has('ftr')) own.footer = true;
    else if (!m.footer.trim() && /^[01]$/.test(tags[TAG.slideFooter] ?? '')) own.footer = tags[TAG.slideFooter] === '1';
    if (has('dt') !== showsDate(m, lay)) own.date = has('dt');
    // a footer with text of its own (PowerPoint keeps each slide's footer text; coordinators #234)
    const ftr = kids(s.tree, 'sp').find((sp) => phOf(sp)?.type === 'ftr');
    const ftrText = ftr ? this.plain(ftr) : null;
    // (whether it shows is settled above: it is on the slide; one left empty shows nothing, as in
    // PowerPoint. A slide saved here with its own text not showing keeps that text in a tag)
    if (ftrText !== null && ftrText.trim() !== m.footer.trim()) own.footerText = ftrText.trim() ? ftrText : '';
    else if (ftrText === null && typeof tags[TAG.slideFooterText] === 'string') own.footerText = tags[TAG.slideFooterText];
    // a date of its own: another form of today's date, or fixed text other than the master's (Header & Footer > Apply; #965)
    const dt = kids(s.tree, 'sp').find((sp) => phOf(sp)?.type === 'dt');
    const dateTag = ((): { dateFormat?: unknown; dateFixed?: unknown } => {
      try { return typeof tags[TAG.slideDate] === 'string' ? JSON.parse(tags[TAG.slideDate]) ?? {} : {}; } catch { return {}; }
    })();
    if (dt) {
      const fld = dt.getElementsByTagNameNS(NS.a, 'fld')[0];
      if (fld) {
        const f = safeDateFormat(fld.getAttribute('type') ?? undefined);
        if (m.dateFixed?.trim()) own.dateFixed = '';
        if (f !== (m.dateFormat ?? 'datetime1')) own.dateFormat = f;
      } else {
        const t = this.plain(dt).trim();
        if (t && t !== (m.dateFixed?.trim() ?? '')) own.dateFixed = t;
        // (a fixed date showing, saved here with the slide's own form of today's date: kept in the tag)
        if (typeof dateTag.dateFormat === 'string') own.dateFormat = safeDateFormat(dateTag.dateFormat);
      }
    } else {
      // (one not showing, saved here)
      if (typeof dateTag.dateFormat === 'string') own.dateFormat = safeDateFormat(dateTag.dateFormat);
      if (typeof dateTag.dateFixed === 'string') own.dateFixed = dateTag.dateFixed;
    }
    return Object.keys(own).length ? own : undefined;
  }

  /** The people who wrote the comments, of either kind, and which kinds' lists of them can't be read. */
  private authors: Map<string, string> | null = null;
  private readonly authorsLost = new Set<string>();
  /** The slide's comments (PowerPoint's of either kind). */
  private comments(path: string): PinnedComment[] {
    const main = this.r.relOfType('', REL.officeDocument) ?? '';
    if (!this.authors) {
      // (where a list can't be read, its names are left blank)
      this.authors = new Map();
      for (const type of [COMMENT_REL.authors, COMMENT_REL.modernAuthors]) {
        const p = this.r.relOfType(main, type);
        let list: Document | null = null;
        try { list = p ? this.r.xml(p) : null; } catch (e) { if (sideRefusal(e)) throw e; }
        if (p && !list) this.authorsLost.add(type);
        for (const [k, v] of readCommentAuthors(list)) this.authors.set(k, v);
      }
    }
    // (each kind on its own: one that can't be read doesn't take the other's comments with it)
    const read = <T>(type: string, authors: string, comments: (xml: Document) => T[]): T[] => {
      try {
        const p = this.r.relOfType(path, type);
        if (p && !this.r.has(p)) this.warnings.add(COMMENTS_WARNING);
        if (!p || !this.r.has(p) || !this.mayReadAgain(p)) return [];
        const xml = this.r.xml(p), got = xml ? comments(xml) : [];
        // (a list of authors that is lost is said only where there are comments to miss it)
        if (got.length && this.authorsLost.has(authors)) this.warnings.add(AUTHORS_WARNING);
        return got;
      } catch (e) {
        if (sideRefusal(e)) throw e;
        this.warnings.add(COMMENTS_WARNING);
        return [];
      }
    };
    const legacy = read(COMMENT_REL.comments, COMMENT_REL.authors, (x) => readLegacyComments(x, this.authors!));
    return legacy.concat(read(COMMENT_REL.modernComments, COMMENT_REL.modernAuthors, (x) => readModernComments(x, this.authors!, legacy.length)));
  }

  /** PowerPoint's custom layouts read so far (by their part), as layouts of the deck's master. */
  private ownLayouts = new Map<string, LayoutId>();
  /** Those that can't be read (said once, and not tried again for each slide on them). */
  private badLayouts = new Set<string>();

  /**
   * One of PowerPoint's custom layouts as a layout of the master: its name and its title and text
   * placeholders where it puts them (or where the master does). Null when it has none.
   */
  private customLayout(layout: Part, force = false): LayoutId | null {
    const got = this.ownLayouts.get(layout.path);
    if (got !== undefined && (!force || got !== 'blank')) return got;
    if (this.badLayouts.has(layout.path)) return null;
    return this.orElse(LAYOUT_WARNING, () => this.readCustomLayout(layout, force), () => { this.badLayouts.add(layout.path); return null; });
  }

  private readCustomLayout(layout: Part, force: boolean): LayoutId | null {
    const { boxes, ...more } = this.layoutParts(layout);
    const { pics = [] } = more;
    if (!force && !boxes.length && !pics.length && !kids(layout.tree, 'sp').length) { this.ownLayouts.set(layout.path, 'blank'); return 'blank'; }
    if (!force && !boxes.length && !pics.length) return null;
    const m = this.masterOut;
    const list = [...deckLayouts(m), ...(m.layouts ?? [])];
    const t = layout.doc.documentElement.getAttribute('type') ?? '';
    const def: LayoutDef = {
      id: newLayoutId(list), name: kid(layout.doc.documentElement, 'cSld')?.getAttribute('name') || 'Custom Layout', boxes,
      // (its kind, unless it is another layout of one of the five's kinds, made one of its own for its artwork)
      ...(!force && t && t !== 'cust' && /^[A-Za-z]+$/.test(t) ? { pptType: t } : {}), ...more,
    };
    m.layouts = [...(m.layouts ?? []), def];
    this.ownLayouts.set(layout.path, def.id);
    return def.id;
  }

  /** A PowerPoint slide's layout before it is read, when that can be told from the layout alone. */
  private layoutBefore(layout: Part | null): LayoutId | undefined {
    const id = this.ourMaster || !layout ? null : this.knownLayout(layout);
    return id ? this.artLayout(layout, id) : undefined;
  }

  /** Our layout for PowerPoint's, by its type or else by the text boxes on the slide. */
  /**
   * Text measured as laid out on the slide being read: placeholder text at the sizes of its layout
   * (as its text was read), as the slide's drawing has no text styles of its own yet.
   */
  private slideMeasure(doc: Doc): Measure {
    return plainMeasure(doc, textStyles(this.masterOut, this.curLayout));
  }

  private layoutId(layout: Part | null, doc: Doc): LayoutId {
    const known = this.knownLayout(layout);
    if (known) return known;
    const phs = [...doc.captions.values()].map((c) => c.ph);
    const bodies = phs.filter((p) => p === 'body').length;
    const id = phs.includes('subtitle') ? 'title' : bodies >= 2 ? 'two-content' : bodies === 1 ? 'title-content' : phs.includes('title') ? 'title-only' : 'blank';
    // (its text was read with no layout's look: where the nearest of the five has one, a layout of its own)
    return (layout && layoutDef(this.masterOut, id).fmt && this.customLayout(layout, true)) || id;
  }

  /** Our layout for PowerPoint's by its kind, or as a layout of its own; null when only what is on the slide can tell. */
  private knownLayout(layout: Part | null): LayoutId | null {
    const t = layout?.doc.documentElement.getAttribute('type') ?? '';
    const known: Record<string, LayoutId> = {
      title: 'title', secHead: 'title', obj: 'title-content', tx: 'title-content', txAndObj: 'two-content', objAndTx: 'two-content',
      twoObj: 'two-content', twoTxTwoObj: 'two-content', twoColTx: 'two-content', titleOnly: 'title-only', blank: 'blank',
    };
    // PowerPoint's own custom layouts, and its layouts of kinds other than the five here (Picture
    // with Caption, Section Header, Comparison…), become layouts of the master, with their names,
    // kinds and placeholders, so a save keeps them as they were (else the nearest of the five)
    const five = ['title', 'obj', 'twoObj', 'titleOnly', 'blank'];
    if (layout && !five.includes(t) && !this.ourMaster) {
      const own = this.customLayout(layout);
      if (own) return own;
    }
    return Object.hasOwn(known, t) ? known[t] : null;
  }

  /**
   * A slide's speaker notes: their text (a bulleted paragraph starting "• "), their bold, italic
   * and underlined words, and PowerPoint's text body with its formatting, to save back while
   * they are unchanged.
   */
  private notes(path: string): { notes: string; notesKept?: NotesKept; notesLook?: NotesLook } {
    const np = this.r.relOfType(path, REL.notesSlide);
    if (np && !this.r.has(np)) this.warnings.add(NOTES_WARNING);
    // (a damaged one that many slides name is read once)
    const n = np && this.badNotes.has(np) ? null : this.orElse(NOTES_WARNING, () => (np && this.r.has(np) && !this.mayReadAgain(np) ? null : this.part(np)), () => { this.badNotes.add(np!); return null; }, sideRefusal);
    if (!n || !np) return { notes: '' };
    const body = kids(n.tree, 'sp').find((sp) => phOf(sp)?.type === 'body');
    const tx = kid(body, 'txBody');
    const { text, looks } = this.notesText(tx);
    const notes = text.trimEnd();
    // the notes page's other things: pictures, text boxes and shapes added in Notes Page view, kept
    // as they are (not its placeholders: the slide's picture, the notes, and the notes master's
    // header, footer, date and number, which it makes again) (coordinators #712)
    // (a notes page whose relationships are damaged keeps its text)
    const shapes = this.orElse(NOTES_ART_WARNING, () => this.notesArtwork(n), () => [], sideRefusal);
    const more = shapes.length ? { shapes } : {};
    // (a notes page with no notes on it, as PowerPoint makes when its notes pane is clicked, is saved again)
    if (!notes || !tx) return { notes, notesKept: { text: '', xml: '', rels: [], ...more } };
    const look = notesLookOf(notes, looks.slice(0, notes.length));
    const withLook = look ? { notesLook: look } : {};
    // (worth keeping when there is more to it than plain paragraphs)
    const plainOnly = kids(tx, 'p').every((p) => kids(p).every((k) => (k.localName === 'r' && kids(kid(k, 'rPr')).length === 0 && ![...(kid(k, 'rPr')?.attributes ?? [])].some((a) => !['lang', 'dirty', 'altLang', 'smtClean'].includes(a.localName))) || k.localName === 'endParaRPr'));
    const rels: KeptRel[] = [];
    const xml = plainOnly ? null : this.orElse(NOTES_ART_WARNING, () => this.keepXml(np, tx, rels), () => null, sideRefusal);
    if (xml === null) return { notes, ...withLook, ...(shapes.length ? { notesKept: { text: notes, xml: '', rels: [], ...more } } : {}) };
    return { notes, notesKept: { text: notes, xml, rels, look: notesLookKey(notes, look), ...more }, ...withLook };
  }

  /** What a notes page, Notes Master or Handout Master holds besides its placeholders, as the file has it, with its pictures and links. */
  private notesArtwork(part: Part): KeptXmlPart[] {
    const shapes: KeptXmlPart[] = [];
    for (const el of kids(part.tree)) {
      if (el.localName === 'nvGrpSpPr' || el.localName === 'grpSpPr' || el.localName === 'extLst') continue;
      if (el.localName === 'sp' && phOf(el)) continue;
      const rels: KeptRel[] = [];
      const xml = this.keepXml(part.path, el, rels);
      if (xml === null) this.warnings.add('Some things on notes pages or the Notes or Handout Master (embedded objects, charts) can\'t be kept and are left out when the file is saved.');
      else shapes.push({ xml, rels });
    }
    return shapes;
  }

  /** Notes' text and each character's look: a paragraph with a bullet character starts "• ". */
  private notesText(tx: Element | null): { text: string; looks: RunLook[] } {
    let text = '';
    const looks: RunLook[] = [];
    const add = (t: string, l: RunLook) => { text += t; for (let i = 0; i < t.length; i++) looks.push(l); };
    kids(tx, 'p').forEach((p, i) => {
      if (i) add('\n', {});
      const pPr = kid(p, 'pPr');
      const parts = kids(p).filter((k) => k.localName === 'r' || k.localName === 'fld' || k.localName === 'br');
      if (kid(pPr, 'buChar') && !kid(pPr, 'buNone') && parts.length) add(NOTE_BULLET, {});
      for (const k of parts) {
        if (k.localName === 'br') { add('\n', {}); continue; }
        const r = kid(k, 'rPr');
        const on = (a: string) => r?.getAttribute(a) === '1' || r?.getAttribute(a) === 'true';
        const u = r?.getAttribute('u'), st = r?.getAttribute('strike');
        add(runText(k), cleanLook({ bold: on('b') || undefined, italic: on('i') || undefined, underline: (u && u !== 'none') || undefined, strike: (st && st !== 'noStrike') || undefined }));
      }
    });
    return { text, looks };
  }

  /** Everything in a shape tree (a slide, or a group). */
  private tree(s: Part, layout: Part | null, tree: Element | null, t: Xf, doc: Doc): void {
    for (const el of kids(tree)) this.element(s, layout, el, t, doc);
  }

  private element(s: Part, layout: Part | null, el: Element, t: Xf, doc: Doc): void {
    if (el.localName === 'AlternateContent') { this.elementOnly(s, layout, el, t, doc); return; }
    // note what each PowerPoint shape became, for the slide's animations
    const mark = doc.idMark, tables = this.tables.length;
    // and where it is in the slide's stacking order (a group's members after the group)
    const seq = this.placed.length;
    this.placed.push({ from: mark, to: mark, seq });
    this.elementOnly(s, layout, el, t, doc);
    this.placed[seq].to = doc.idMark;
    for (let k = tables; k < this.tables.length; k++) this.tables[k].seq ??= seq;
    this.nameNew(el, doc, mark);
    this.thingBack(s, el, doc, mark, tables);
    if (doc.idMark > mark || this.tables.length > tables) this.noteActions(el, doc, mark);
    if (!this.spidTargets) return;
    // (an ink object's is PowerPoint 2010's own: p14:cNvPr)
    const spid = Number(el.getElementsByTagNameNS(el.localName === 'contentPart' ? '*' : NS.p, 'cNvPr')[0]?.getAttribute('id'));
    if (!Number.isFinite(spid)) return;
    if (this.tables.length > tables) { this.tableSpids.set(tables, spid); return; }
    // (the first thing the element made: the ids from `mark` on, looked up one by one, as nameNew
    // does, not by going through all of the slide's things for each element, which made a slide
    // of many animated shapes slow to open)
    let first: AnimTarget | null = null;
    const end = doc.idMark;
    for (let id = mark; id < end && !first; id++) {
      if (doc.atoms.has(id)) first = { kind: 'atom', id };
      else if (doc.captions.has(id)) first = { kind: 'caption', id };
      else if (doc.arrows.has(id)) first = { kind: 'arrow', id };
      else if (doc.shapes.has(id)) first = { kind: 'shape', id };
    }
    if (first && !this.spidTargets.has(spid)) this.spidTargets.set(spid, first);
  }

  /**
   * An action set on an item itself (Action Settings), said when it is left out: one on a click that
   * nothing the item became carries (a text box, a line, a group, or one there is none of here: a
   * custom show, a macro), any on mouse over, and a sound on either.
   */
  private noteActions(el: Element, doc: Doc, mark: number): void {
    if (this.warnings.has(ACTION_WARNING) && this.warnings.has(PROGRAM_WARNING)) return;
    const c = kid(kids(el).find((k) => /^nv/.test(k.localName)) ?? null, 'cNvPr');
    if (!c) return;
    const kept = () => {
      if (el.localName !== 'grpSp') for (let id = mark; id < doc.idMark; id++) if (doc.shapes.get(id)?.link) return true;
      return false;
    };
    for (const [h, has] of [[kid(c, 'hlinkClick'), kept], [kid(c, 'hlinkHover'), () => false]] as const) {
      if (!h) continue;
      // (None, a video's or sound's own click to play it, and an element that names nothing are no action to lose)
      const action = h.getAttribute('action') ?? '';
      const does = action ? !/^ppaction:\/\/(noaction|media)\b/.test(action) : !!rAttr(h, 'id');
      if (does && !has()) this.warnings.add(/^ppaction:\/\/(program|macro)\b/.test(action) ? PROGRAM_WARNING : ACTION_WARNING);
      if (kid(h, 'snd')) this.warnings.add(ACTION_WARNING);
    }
  }

  /** Whether the groups being read mirror what is in them (an odd number of them flipped one way). */
  private mirrored = false;
  /** Whether what is read is in a group hidden in PowerPoint's Selection Pane. */
  private inHidden = false;
  /** How many groups are being read inside one another (MAX_GROUP_NESTING). */
  private groupDepth = 0;

  /**
   * A structure read from a picture, mirrored on the slide (its own flip and its groups' flips,
   * taken together, one way: both ways is a half turn) and showing a configuration (a wedge, a hash
   * or an H-Dot): it came in as the slide shows it, the mirror image, and is said so (coordinators
   * #393, the maintainer's choice).
   */
  private noteMirror(doc: Doc, mark: number, box: { flipH: boolean; flipV: boolean }): void {
    if (this.mirrored !== (box.flipH !== box.flipV) && !this.warnings.has(FLIP_CHIRAL_WARNING) && chiralShown(doc, mark)) this.warnings.add(FLIP_CHIRAL_WARNING);
  }

  private elementOnly(s: Part, layout: Part | null, el: Element, t: Xf, doc: Doc): void {
    switch (el.localName) {
      case 'sp': if (!this.ourConnector(s, el, t, doc) && !this.equation(s, layout, el, t, doc)) this.shape(s, layout, el, t, doc); break;
      case 'pic': this.pictureEl(s, layout, el, t, doc); break;
      case 'cxnSp': if (!this.ourConnector(s, el, t, doc)) this.line(el, kid(el, 'spPr'), t, doc); break;
      case 'grpSp': {
        const x = kid(el, 'grpSpPr', 'xfrm');
        const off = kid(x, 'off'), ext = kid(x, 'ext'), chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt');
        let inner = t;
        if (x) {
          // (a group with no size on a side, or none that is a length, where it has its children's: they keep their own size on that side, as
          // docx-read's groupSpace has it, rather than all collapsing to nothing; one with no place, or no children's place, puts them where
          // they are, and one with no children's size, or none of its own, keeps them their size: what is missing is taken from the other)
          const k = (a: Element | null, b: Element | null, attr: string) => { const ea = a ? emuOf(a.getAttribute(attr)) : 0, eb = b ? emuOf(b.getAttribute(attr)) : 0; return ea && eb && Number.isFinite(ea) && Number.isFinite(eb) ? ea / eb : 1; };
          const sx = t.sx * k(ext, chExt, 'cx'), sy = t.sy * k(ext, chExt, 'cy');
          // (a value that is not there, or no length, is none: it does not stop the other one being used)
          const pt = (e: Element | null, a: string) => { const n = e?.getAttribute(a) == null ? NaN : fromEmu(e.getAttribute(a)); return Number.isFinite(n) ? n : null; };
          const cx0 = pt(chOff, 'x') ?? pt(off, 'x') ?? 0, cy0 = pt(chOff, 'y') ?? pt(off, 'y') ?? 0;
          // (no place of its own, and no children's place: at its parent's corner, where its children's space starts)
          const o = apply(t, pt(off, 'x') ?? pt(chOff, 'x') ?? t.cx0 ?? 0, pt(off, 'y') ?? pt(chOff, 'y') ?? t.cy0 ?? 0);
          inner = { sx, sy, tx: o.x - sx * cx0, ty: o.y - sy * cy0, cx0, cy0 };
        }
        let gb = boxOf(x, t);
        const before = doc.idMark;
        // (a side of the group's box with no place or no size to be had, from it or from its children's: it is their extent there, once they are placed)
        let fromKids = { x: false, y: false };
        // (a group whose place or size is missing or no length: its place is the corner (the slide's, or its parent's) and its size its children's, so a turn
        // or flip is still about their middle, and said so)
        if (!gb && x) {
          // (an attribute that is not there is none, not zero: each side of the place and size is taken apart from the others)
          const len = (e: Element | null, a: string) => (e?.getAttribute(a) == null ? NaN : fromEmu(e.getAttribute(a)));
          const ox = len(off, 'x'), oy = len(off, 'y'), ew = len(ext, 'cx'), eh = len(ext, 'cy');
          // (no place of its own on a side: where its children's place puts it, which is where they are)
          const dx = Number.isFinite(len(chOff, 'x')) ? len(chOff, 'x') : 0, dy = Number.isFinite(len(chOff, 'y')) ? len(chOff, 'y') : 0;
          const p = apply(t, Number.isFinite(ox) ? ox : dx, Number.isFinite(oy) ? oy : dy);
          const cw = chExt ? fromEmuOr(chExt.getAttribute('cx')) * inner.sx : 0, chh = chExt ? fromEmuOr(chExt.getAttribute('cy')) * inner.sy : 0;
          const known = (e: Element | null, a: string) => Number.isFinite(len(e, a));
          fromKids = {
            x: !((Number.isFinite(ox) || known(chOff, 'x')) && (Number.isFinite(ew) || cw > 0)),
            y: !((Number.isFinite(oy) || known(chOff, 'y')) && (Number.isFinite(eh) || chh > 0)),
          };
          gb = { x1: p.x, y1: p.y, x2: p.x + (Number.isFinite(ew) ? ew * t.sx : cw), y2: p.y + (Number.isFinite(eh) ? eh * t.sy : chh), rot: dmlDegrees(x.getAttribute('rot')), flipH: isOn(x.getAttribute('flipH')), flipV: isOn(x.getAttribute('flipV')) };
          this.warnings.add(BOX_WARNING);
        }
        // (a side whose size was recovered from the children's: the group's box there is their extent, not nothing, so a turn or flip is about their middle)
        if (gb && chExt && inner !== t) {
          const cw = fromEmuOr(chExt.getAttribute('cx')) * inner.sx, chh = fromEmuOr(chExt.getAttribute('cy')) * inner.sy;
          if (!(gb.x2 - gb.x1 > 0) && cw > 0) gb.x2 = gb.x1 + cw;
          if (!(gb.y2 - gb.y1 > 0) && chh > 0) gb.y2 = gb.y1 + chh;
        }
        // one of our diagrams: its shapes come in as they are, then the frame that keeps its text goes round them
        const { [TAG.diagram]: diagramTag, [TAG.tableGroup]: diagramGroup } = this.tagsOf(s.path, kid(el, 'nvGrpSpPr', 'nvPr'));
        const hadShapes = new Set(diagramTag ? doc.shapes.keys() : []), hadArrows = new Set(diagramTag ? doc.arrows.keys() : []);
        const pending = this.picPending.length, oles = this.oleCount, queued = this.tables.length;
        // (a group flipped one way mirrors what is in it; flipped again inside, it is put back: the
        // pictures in it say whether their structure ends up mirrored, noteMirror)
        const wasMirrored = this.mirrored;
        if (gb && gb.flipH !== gb.flipV) this.mirrored = !this.mirrored;
        // (a hidden group hides each thing in it by itself, as each is saved: nameNew)
        const wasHidden = this.inHidden;
        const hides = wasHidden || isOn(kid(el, 'nvGrpSpPr', 'cNvPr')?.getAttribute('hidden') ?? null);
        // a group stays a group (one level deep, as ours are: groups in it join it), with its name
        const joined = () => {
          // (a group inside it is now part of it)
          // (those inside it were read last)
          while (this.ownGroups.length && this.ownGroups[this.ownGroups.length - 1].from >= before) this.ownGroups.pop();
          const inGroup = this.tables.slice(queued);
          const kept = groupNew(doc, before, inGroup, this.tables.slice(0, queued));
          if (kept !== null) this.ownGroups.push({ grp: kept, from: before, to: doc.idMark, tables: inGroup });
          const gName = kid(el, 'nvGrpSpPr', 'cNvPr')?.getAttribute('name')?.trim() ?? '';
          // (one PowerPoint names itself, or none: no name, not one saved here before PowerPoint changed the group)
          const own = gName && !PPT_NAME.test(gName) ? gName : undefined;
          for (const x of inGroup) if (x.grp !== undefined) { if (own) x.grpName = own; else delete x.grpName; }
          for (const m of [doc.atoms, doc.captions, doc.arrows, doc.shapes] as Map<number, { id: number; grp?: number; grpName?: string }>[]) {
            for (const x of newSince(doc, m, before)) if (x.grp !== undefined) { if (own) x.grpName = own; else delete x.grpName; }
          }
        };
        // structures' pictures in a turned or flipped group show them unturned: they are drawn again
        // on save, not kept (coordinators #713)
        // (and ChemDraw objects in it are written afresh, not as the file had them, unturned)
        const drawnAgain = () => {
          if (!gb || !(gb.flipH || gb.flipV || Math.abs(normDegrees(gb.rot)) > 1e-6)) return;
          this.picPending.length = pending;
          for (const id of [...this.oleKept.keys()]) if (id > oles) this.oleKept.delete(id);
        };
        // a flipped or turned group: everything in it flipped, then turned, together about the group's middle
        const posed = () => {
          if (!gb) return;
          if (fromKids.x || fromKids.y) {
            const ids = <T extends { id: number }>(m: Map<number, T>) => new Set(newSince(doc, m, before).map((e) => e.id));
            const kb = selectionBox(doc, { atoms: ids(doc.atoms), bonds: ids(doc.bonds), captions: ids(doc.captions), arrows: ids(doc.arrows), shapes: ids(doc.shapes) }, this.slideMeasure(doc));
            if (kb && fromKids.x) { gb.x1 = kb.x1; gb.x2 = kb.x2; }
            if (kb && fromKids.y) { gb.y1 = kb.y1; gb.y2 = kb.y2; }
          }
          this.poseDrawing(doc, before, gb);
          // (connectors are on the other sides of the shapes of a flipped one now: gluedEnds)
          if (gb.flipH || gb.flipV) this.flippedGroups.push({ from: before, to: doc.idMark, h: gb.flipH, v: gb.flipV });
        };
        this.inHidden = hides;
        this.groupDepth++;
        try {
          if (this.groupDepth > MAX_GROUP_NESTING) this.deepShapes(s, layout, el, inner, doc);
          else this.tree(s, layout, el, inner, doc);
        } catch (e) {
          // (one that could not be read whole: what was read of it is still its group, not one undone in PowerPoint, ungrouped, and turned with it)
          if (!refusal(e)) { drawnAgain(); if (!diagramTag) joined(); posed(); }
          throw e;
        } finally { this.mirrored = wasMirrored; this.inHidden = wasHidden; this.groupDepth--; }
        drawnAgain();
        if (diagramTag && off && ext) this.diagramFrame(diagramTag, off, ext, t, doc, hadShapes, hadArrows, hides, diagramGroup && this.groupsTag(s.path, el, TAG.tableGroup, { [TAG.tableGroup]: diagramGroup }));
        else joined();
        posed();
        break;
      }
      case 'graphicFrame': this.frame(s, ...this.frameInPlace(layout, el, t), doc); break;
      case 'contentPart': {
        const ink = this.inkIn(s, el, t), box = boxOf(kid(el, 'xfrm'), t), mark = doc.idMark;
        // (several lines an animation plays as one are its picture, where the file has one: inkIn)
        if (!ink) this.warnings.add('Some ink could not be read and was left out.');
        for (const p of ink?.pieces ?? []) {
          const x1 = box!.x1 + p.x, y1 = box!.y1 + p.y;
          doc.addShape({ kind: 'geo', geo: p.geo, x1, y1, x2: x1 + p.w, y2: y1 + p.h, filled: true, fillColor: p.color, color: p.color, lineWidth: 0, ...(p.transparency ? { transparency: p.transparency } : {}), name: p.highlighter ? 'Highlighter ink' : 'Ink' });
        }
        // (ink an animation plays is saved as its lines, so what it says is on the first of them)
        if (ink?.box.descr && this.isPlayed(el)) doc.updateShape(mark, { alt: ink.box.descr });
        break;
      }
      case 'AlternateContent': {
        // the version for programs that don't know the newer form, else the newer one (shapeBranch)
        // (ink drawn in PowerPoint: its lines, not the picture of them)
        const ink = inkChoice(el), branch = ink?.parentElement?.localName === 'Choice' && this.inkIn(s, ink, t) ? ink.parentElement : shapeBranch(el);
        this.altFlags(el);
        // (one nested past MAX_GROUP_NESTING in groups and choices: the shapes it chooses, as a group's too deep)
        this.groupDepth++;
        try {
          if (this.groupDepth > MAX_GROUP_NESTING) { if (branch) this.deepShapes(s, layout, branch, t, doc); }
          else if (branch) for (const k of kids(branch)) this.element(s, layout, k, t, doc);
        } finally { this.groupDepth--; }
        this.zoomBack = null;
        this.zoomSummary = false;
        break;
      }
      default: break;
    }
  }

  /** The ink a contentPart shows on a slide; null for one that isn't ink, and for several lines an animation plays as one (a picture then: only one thing here is played). */
  private inkIn(s: Part, part: Element, t: Xf): OfficeInk | null {
    const box = boxOf(kid(part, 'xfrm'), t);
    // (its picture is there only where the file has one)
    const pictured = part.parentElement?.localName === 'Choice' && !!kid(part.parentElement.parentElement, 'Fallback')?.childElementCount;
    return box && contentPartInk(this.r, s.path, part, { w: box.x2 - box.x1, h: box.y2 - box.y1, ...(box.rot ? { rot: box.rot } : {}), ...(box.flipH ? { flipH: true } : {}), ...(box.flipV ? { flipV: true } : {}) }, pictured && this.isPlayed(part) ? 1 : undefined);
  }
  /** Whether an animation of the slide's plays a contentPart. */
  private isPlayed(part: Element): boolean {
    return !!this.spidTargets && this.played.has(Number(kid(part, 'nvContentPartPr', 'cNvPr')?.getAttribute('id') ?? -1));
  }

  /**
   * What a choice of contents (mc:AlternateContent) says of the shapes it chooses: a zoom PowerPoint
   * made has its picture (the fallback) read as a zoom, coming back or not; a Summary Zoom's pictures
   * are its parts (each playing its section); a section zoom is read as a slide zoom.
   */
  private altFlags(el: Element): void {
    const choices = kids(el, 'Choice');
    const zm = choices.map((c) => c.getElementsByTagNameNS('*', 'zmPr')[0]).find((z) => z);
    this.zoomBack = zm ? /^(1|true)$/.test(zm.getAttribute('returnToParent') ?? '') : null;
    this.zoomSummary = choices.some((c) => c.getElementsByTagNameNS('*', 'summaryZm').length);
    if (choices.some((c) => c.getElementsByTagNameNS('*', 'sectionZm').length)) this.warnings.add('Section zooms came in as zooms to their sections\' first slides.');
  }

  /**
   * What is in a group (or a choice of contents) nested past MAX_GROUP_NESTING: read into the group
   * round it (deepGroupShapes), each shape as the choices round it say (altFlags), hidden where a
   * deeper group is, and said so; a chiral structure that a deeper group's flip mirrors on the slide
   * came in unmirrored (that flip is not applied) and is said so too.
   */
  private deepShapes(s: Part, layout: Part | null, group: Element, t: Xf, doc: Doc): void {
    this.warnings.add(DEEP_GROUPS_WARNING);
    const back = this.zoomBack, summary = this.zoomSummary;
    for (const d of deepGroupShapes(group)) {
      if (d.alt) this.altFlags(d.alt);
      else { this.zoomBack = back; this.zoomSummary = summary; }
      const mark = doc.idMark, hidden = this.inHidden;
      if (d.hidden) this.inHidden = true;
      try { this.element(s, layout, d.el, t, doc); } finally { this.inHidden = hidden; }
      if (d.mirror && !this.warnings.has(DEEP_FLIP_CHIRAL_WARNING) && chiralShown(doc, mark)) this.warnings.add(DEEP_FLIP_CHIRAL_WARNING);
    }
    this.zoomBack = back;
    this.zoomSummary = summary;
  }

  /**
   * The id a picture, table, chart, equation, video or zoom had here when it was saved (TAG.thing): noted for
   * what else on the slide names it. (A table is made once the slide is read: placeTables notes its, and it takes its group there.)
   */
  private thingBack(s: Part, el: Element, doc: Doc, mark: number, tables: number): void {
    const nv = kids(el).find((k) => ['nvPicPr', 'nvSpPr', 'nvCxnSpPr', 'nvGraphicFramePr', 'nvContentPartPr'].includes(k.localName));
    if (!nv) return;
    const tags = this.tagsOf(s.path, kid(nv, 'nvPr'));
    const sid = /^\d{1,15}$/.test(tags[TAG.thing] ?? '') ? Number(tags[TAG.thing]) : undefined;
    const own = /^\d{1,15}$/.test(tags[TAG.thingEl] ?? '') ? elNumber(el) === tags[TAG.thingEl] : undefined;
    // (its group: also where what is stacked between its things kept it out of PowerPoint's group; `piece` its number among those pieces,
    // 0 for a copy PowerPoint made of one, which is in no group but one it was put in there)
    const was = groupOfTag(this.groupsTag(s.path, el, TAG.tableGroup, tags)), piece = was?.apart ? apartPiece(doc, was.g, was.name, was.on, was.n) : undefined;
    const copyOf = was && piece === 0 ? was.g : undefined;
    if (this.tables.length > tables) {
      const tb = this.tables[this.tables.length - 1];
      if (sid !== undefined) { tb.sid = sid; tb.isOwn = own; }
      if (was && piece !== 0) { Object.assign(tb, inGroup(was)); if (piece) { tb.apart = piece; tb.apartOf = was.g; } }
      if (copyOf !== undefined) tb.copyOf = copyOf;
      return;
    }
    if (sid === undefined && !was) return;
    // (a shape, line, text or ink of a group PowerPoint has in more than one piece)
    if (was && piece !== undefined && nv.localName !== 'nvPicPr' && nv.localName !== 'nvGraphicFramePr') {
      const set = piece ? inGroup(was) : { grp: undefined, grpPath: undefined, grpName: undefined };
      for (let id = mark; id < doc.idMark; id++) {
        if (doc.shapes.has(id)) doc.updateShape(id, set);
        else if (doc.captions.has(id)) doc.updateCaption(id, set);
        else if (doc.arrows.has(id)) doc.updateArrow(id, set);
        else continue;
        if (piece) noteApart(doc, id, piece, was.g); else if (copyOf !== undefined) apartOf(doc).copies.set(id, copyOf);
      }
    }
    for (let id = doc.idMark - 1; id >= mark; id--) {
      if (doc.shapes.get(id)?.kind !== 'picture') continue;
      if (sid !== undefined) this.thingIs(sid, id, own);
      if (copyOf !== undefined) apartOf(doc).copies.set(id, copyOf);
      if (was && piece !== 0) {
        doc.updateShape(id, inGroup(was));
        if (piece) noteApart(doc, id, piece, was.g);
      }
      return;
    }
  }

  /** The slide's elements by their own number, for the slide last asked of. */
  private numbered: { of: Document; els: Map<string, Element> } | null = null;
  /** The element with this number on the slide `el` is on, if any (the first, where a damaged file has several). */
  private numberedEl(el: Element, n: number): Element | undefined {
    if (this.numbered?.of !== el.ownerDocument) {
      const els = new Map<string, Element>();
      for (const c of Array.from(el.ownerDocument.getElementsByTagNameNS(NS.p, 'cNvPr'))) { const id = c.getAttribute('id'); if (id && !els.has(id)) els.set(id, c); }
      this.numbered = { of: el.ownerDocument, els };
    }
    return this.numbered.els.get(String(n));
  }
  /**
   * An element's tag of the groups it is in. For a copy PowerPoint made of a thing that is still on the slide (it has the thing's
   * tag, but another number than the tag gives, and the element with that number has the same tag), told as one of another slide's: no piece of the group.
   */
  private groupsTag(from: string, el: Element, key: string, tags: Record<string, string>): string | undefined {
    const tag = tags[key];
    if (!tag || tag.length > MAX_GROUPS_TAG) return tag;
    let v: unknown;
    try { v = JSON.parse(tag); } catch { return tag; }
    const all = (Array.isArray(v) ? v : [v]) as ({ e?: unknown; on?: unknown } | null)[];
    const was = all.find((x) => typeof x?.e === 'number')?.e as number | undefined;
    if (was === undefined || elNumber(el) === String(was)) return tag;
    const first = this.numberedEl(el, was)?.parentElement;
    if (!first || this.tagsOf(from, kid(first, 'nvPr'))[key] !== tag) return tag;
    return JSON.stringify(Array.isArray(v) ? all.map((x) => (x?.on === undefined ? x : { ...x, on: -1 })) : { ...all[0], on: -1 });
  }

  /** Notes what the picture, table or other thing saved with this id became, for the connectors stuck to it too. */
  private thingIs(sid: number, id: number, own?: boolean): void {
    this.geoIs(sid, id, own);
    this.saveId('s', sid, id, own);
  }

  /**
   * What one thing of the file's made from `mark` on, hidden (a ChemDraw object's parts, or a structure picture's, hide
   * with their mark, OleMark.hidden, not by a Hide of their own as well: Show on the object would
   * leave them hidden, and an object only of text would draw nothing and be left out of the file when saved).
   */
  private hideNew(doc: Doc, mark: number): void {
    const made = <T extends { id: number }>(m: Map<number, T>): T[] => newSince(doc, m, mark);
    // (a structure has no Hide of its own: one that came in with no mark gets one, with the text and arrows of its picture)
    const atoms = made(doc.atoms), bare = atoms.some((a) => !a.ole) ? { id: ++this.oleCount, prog: CHEMDRAW_PROG, plain: true, hidden: true } satisfies OleMark : null;
    // (one mark for all the parts of an object, as they had)
    const marks = new Map<number, OleMark>();
    const hiddenMark = (was: OleMark | undefined): OleMark | null => {
      if (!was) return bare;
      let now = marks.get(was.id);
      if (!now) marks.set(was.id, (now = was.hidden ? was : { ...was, hidden: true }));
      return now;
    };
    for (const a of atoms) { const ole = hiddenMark(a.ole); if (ole && ole !== a.ole) doc.updateAtom(a.id, { ole }); }
    const hide = (was: OleMark | undefined): { hidden: true } | { ole: OleMark } | null => { const ole = hiddenMark(was); return !ole ? { hidden: true } : ole === was ? null : { ole }; };
    for (const x of made(doc.shapes)) { const h = hide(x.ole); if (h) doc.updateShape(x.id, h); }
    for (const x of made(doc.captions)) { const h = hide(x.ole); if (h) doc.updateCaption(x.id, h); }
    for (const x of made(doc.arrows)) { const h = hide(x.ole); if (h) doc.updateArrow(x.id, h); }
  }

  /**
   * The name PowerPoint's Selection Pane shows for a shape (when it isn't one PowerPoint made up,
   * "Picture 3"), and whether it is hidden, given to what the shape became here.
   */
  private nameNew(el: Element, doc: Doc, mark: number): void {
    const nv = kids(el).find((k) => /^nv/.test(k.localName));
    const c = kid(nv ?? null, 'cNvPr');
    // (or in a hidden group: a group itself hides nothing more, what is in it has been)
    const hidden = el.localName !== 'grpSp' && (this.inHidden || isOn(c?.getAttribute('hidden') ?? null));
    if (!c) { if (hidden) this.hideNew(doc, mark); return; }
    const name = c.getAttribute('name')?.trim() ?? '';
    // (what the element made: the ids from `mark` on, looked up one by one rather than by going
    // through all of the slide's things for each element, which made a big slide slow to open)
    const made = <T extends { id: number }>(m: Map<number, T>): T[] => newSince(doc, m, mark);
    const shapes = made(doc.shapes);
    const caps = made(doc.captions);
    const arrows = made(doc.arrows);
    if (hidden) this.hideNew(doc, mark);
    this.altNew(el, c, doc, shapes, made(doc.atoms));
    // (ink is known here by its own name)
    if (!name || el.localName === 'grpSp' || el.localName === 'contentPart' || PPT_NAME.test(name)) return;
    if (shapes.length === 1) doc.updateShape(shapes[0].id, { name });
    else if (!shapes.length && caps.length === 1) doc.updateCaption(caps[0].id, { name });
    // (a line or connector: an arrow here; not a drawing's arrow, whose picture or object the name is of)
    else if ((el.localName === 'cxnSp' || el.localName === 'sp') && !shapes.length && !caps.length && arrows.length === 1 && !made(doc.atoms).length) doc.updateArrow(arrows[0].id, { name });
  }

  /**
   * The alt text PowerPoint now has for a shape or line, or for a structure (its picture or ChemDraw object), given to what
   * it became here: on the shape, or on the structures' first atom unless they have the same one of their own already.
   * A description made from a structure's SMILES is none. (Pictures, charts, equations and objects take theirs where they are read.)
   */
  private altNew(el: Element, c: Element, doc: Doc, shapes: Shape[], atoms: Atom[]): void {
    const alt = c.getAttribute('descr')?.trim() || undefined;
    // (what is hidden is saved without one: its own stays as the tags brought it back)
    if (!alt && /^(?:1|true)$/.test(c.getAttribute('hidden') ?? '')) return;
    const chemdraw = el.localName === 'graphicFrame' && !!this.tagsOf(this.curPath, kid(el, 'nvGraphicFramePr', 'nvPr'))[TAG.oleCdx];
    // (one another program put there: its drawing has none of its own)
    const others = el.localName === 'graphicFrame' && !chemdraw && !!alt && !shapes[0]?.math && el.getElementsByTagNameNS('*', 'oleObj').length > 0;
    const savedHere = chemdraw || (el.localName === 'pic' && !!this.tagsOf(this.curPath, kid(el, 'nvPicPr', 'nvPr'))[TAG.cdxml]);
    if (el.localName === 'sp' || el.localName === 'cxnSp') {
      // (an equation has its box's, equation())
      const sh = shapes.some((x) => x.math) ? undefined : shapes.find((x) => x.kind !== 'picture' && x.kind !== 'table');
      // (files of before the tags gave an element's number had an alt text in the tag alone for some shapes: not one taken off in PowerPoint)
      const inTag = () => { const tags = this.tagsOf(this.curPath, kid(el, el.localName === 'cxnSp' ? 'nvCxnSpPr' : 'nvSpPr', 'nvPr')), tag = tags[TAG.geo] ?? tags[TAG.shape]; return !!tag && !/"el":\d/.test(tag); };
      if (sh && sh.alt !== alt && (alt || !inTag())) doc.updateShape(sh.id, { alt });
    } else if ((el.localName === 'pic' || chemdraw || others) && !atoms.length && shapes.length === 1 && shapes[0].kind !== 'picture') {
      // (a bracket, symbol or orbital, saved as a picture or a ChemDraw object)
      const own = alt && !isMadeAlt(alt) ? alt : undefined;
      if (shapes[0].alt !== own && (alt || savedHere)) doc.updateShape(shapes[0].id, { alt: own });
    } else if (!alt && savedHere) {
      // (always written with one when its structures have their own, as a ChemDraw object saved here is: it was taken off in PowerPoint;
      // a picture pasted there never had one, only its structures inside it)
      for (const a of atoms) if (a.alt) doc.updateAtom(a.id, { alt: undefined });
    } else if ((el.localName === 'pic' || el.localName === 'graphicFrame') && atoms.length && alt && !isMadeAlt(alt)) {
      const own = contentsAlt({ atoms });
      if (own === alt) return;
      // (those of several structures are joined in the order the structures were in when saved, which can be another now)
      const plain = (t: string) => t.trim().replace(/\s+/g, ' ');
      if (own && altsInOrder(plain(alt), [...new Set(atoms.flatMap((a) => (a.alt?.trim() ? [plain(a.alt)] : [])))])) return;
      for (const a of atoms) if (a.alt) doc.updateAtom(a.id, { alt: undefined });
      doc.updateAtom(minOf(atoms.map((a) => a.id)), { alt });
    }
  }

  /**
   * An equation (PowerPoint's Office Math in a text box): one to change in the equation window,
   * its LaTeX as typed here when PowerPoint has not changed it. Its box is the equation's own size,
   * where PowerPoint shows it in the text box. False when the text box holds no equation.
   */
  private equation(s: Part, layout: Part | null, sp: Element, t: Xf, doc: Doc): boolean {
    // (every equation in the box: PowerPoint puts one in each paragraph that has one; coordinators #234)
    const all = Array.from(sp.getElementsByTagNameNS(NS_A14, 'm'));
    // (a placeholder with no place of its own has its layout's or master's, as shape() gives it)
    const ph = phOf(sp);
    const { xfrm, own } = placeOn(sp, ph ? this.inherited(layout, ph) : []);
    // (a place or size that cannot be read is a default one, with a note, as for a shape: said once the equation is known to be one)
    let badBox = false;
    const frame = boxOf(xfrm, own ? t : IDENTITY, () => { badBox = true; });
    if (!frame) return false;
    const eqs = all.map((m) => ({ m, tex: Array.from(m.getElementsByTagNameNS(NS_M, 'oMath')).map((x) => ommlToTex(x)).join(' \\quad ') })).filter((e) => e.tex.trim());
    if (!eqs.length) return false;
    if (badBox) this.warnings.add(BOX_WARNING);

    let ours: ShapeMath | null = null;
    try {
      const tag = this.tagsOf(s.path, kid(sp, 'nvSpPr', 'nvPr'))[TAG.math];
      ours = tag ? storedFields<Partial<Shape>>('shapes', { math: JSON.parse(tag) as ShapeMath }).math ?? null : null;
    } catch { ours = null; }
    const one = eqs.length === 1;
    const made = eqs.map(({ m, tex: fromFile }) => {
      const rPr = m.getElementsByTagNameNS(NS.a, 'rPr')[0] ?? null;
      const sz = runSizePt(rPr?.getAttribute('sz'));
      const hasSz = Number.isFinite(Number(rPr?.getAttribute('sz'))) && Number(rPr?.getAttribute('sz')) > 0;
      // the LaTeX typed here, unless PowerPoint's copy says something else now (only one equation is saved here in a box)
      const same = one && !!ours?.tex && texOfOmml(ours.tex) === fromFile;
      const math: ShapeMath = {
        tex: same ? ours!.tex : fromFile,
        size: same ? ours!.size : sz,
        // (a slide on another master: that master's text color and font)
        color: this.color(kid(rPr, 'solidFill')) ?? (typeof ours?.color === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(ours.color) ? ours.color : undefined) ?? (this.slideMaster && this.masterLook(this.slideMaster).textColor) ?? slideColours(this.masterOut, this.curLayout ?? 'title-content').textColor,
        font: ours?.font ?? (this.slideMaster && this.masterLook(this.slideMaster).bodyFont) ?? this.masterOut.bodyFont,
      };
      const nat = shapeMathSize(math, arialMeasure);
      const k = hasSz ? sz / math.size : 1;
      return { m, math, nat, w: nat.w * k, h: nat.h * k, same };
    });
    // saved here: the box it had; made or changed in PowerPoint: the equation's own size at its text size, in the middle of its text box
    // (several: one under another, in the middle of the box together)
    const cx = (frame.x1 + frame.x2) / 2, cy = (frame.y1 + frame.y2) / 2;
    const total = made.reduce((n, e) => n + e.h, 0);
    let y = cy - total / 2;
    const boxes: Rect[] = made.map((e) => {
      const b = e.same ? frame : { x1: cx - e.w / 2, y1: y, x2: cx + e.w / 2, y2: y + e.h };
      y += e.h;
      return b;
    });
    // text typed beside an equation in the same box ("+c" after it): the box comes in as text,
    // with room left where each equation is, and the equation goes in that room
    const words = Array.from(sp.getElementsByTagNameNS(NS.a, 't')).filter((x) => !x.closest('oMath, oMathPara') && inChosen(x) && (x.textContent ?? '').trim());
    const beside = words.length > 0 && made.every((e) => inTxBody(e.m));
    // (the turn the text has beside the equations, when that is not the box's: set below)
    let tilt: number | undefined;
    if (beside) {
      this.inlineMath = { list: made.map((e) => ({ w: e.w, h: e.h, m: e.m })), at: made.map(() => null) };
      this.shape(s, layout, sp, t, doc);
      const at = this.inlineMath.at, across = !!this.inlineMath.across;
      this.inlineMath = null;
      // (in a turned box the text is turned about the box's middle, so its places are too: ECMA-376 Part 1, 20.1.7.6 xfrm)
      // (and text running down or up is a quarter turn more: the box it is read in is turned that much, as the caption's is)
      // (a placeholder with no direction of its own runs as its layout or master has it, as its text does: 19.3.1.36 ph)
      const vert = [sp, ...(ph ? this.inherited(layout, ph) : [])].map((e) => kid(e, 'txBody', 'bodyPr')?.getAttribute('vert')).find((v) => v);
      const quarter = across ? 0 : ROTATED_VERTS.has(vert ?? '') ? 90 : vert === 'vert270' ? -90 : 0;
      const boxRot = normDegrees((turn(frame).rot ?? 0) + quarter);
      if (quarter) tilt = boxRot;
      made.forEach((e, i) => {
        const a = at[i];
        if (!a) return;
        const mid = boxRot ? turnAbout({ x: a.x + e.w / 2, y: a.y }, { x: cx, y: cy }, boxRot) : { x: a.x + e.w / 2, y: a.y };
        boxes[i] = { x1: mid.x - e.w / 2, y1: mid.y - e.h / 2, x2: mid.x + e.w / 2, y2: mid.y + e.h / 2 };
      });
    }
    // (several in a turned box: their places turned with it about its middle, each turned as it is)
    const rot = turn(frame).rot;
    if (rot && made.length > 1 && !beside) {
      const a = rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
      boxes.forEach((b, i) => {
        const bx = (b.x1 + b.x2) / 2 - cx, by = (b.y1 + b.y2) / 2 - cy;
        const nx = cx + bx * cos - by * sin, ny = cy + bx * sin + by * cos;
        const hw = (b.x2 - b.x1) / 2, hh = (b.y2 - b.y1) / 2;
        boxes[i] = { x1: nx - hw, y1: ny - hh, x2: nx + hw, y2: ny + hh };
      });
    }
    // (a box with a fill or an outline and no words: the box, behind the equation; with words shape() has made it)
    if (!beside) this.boxBehind(s, layout, sp, t, doc);
    // (several in one box, described together: the first of them has it; words beside them: it describes the whole box)
    const alt = beside ? undefined : kid(sp, 'nvSpPr', 'cNvPr')?.getAttribute('descr')?.trim();
    made.forEach((e, i) => {
      const box = boxes[i];
      const pic = doc.addShape({ kind: 'picture', x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2, src: shapeMathPicture(e.math, arialMeasure), px: { w: Math.round(e.nat.w), h: Math.round(e.nat.h) }, math: e.math, ...(alt && !i ? { alt } : {}), ...(tilt !== undefined ? turn({ rot: tilt }) : turn(frame)) });
      if (!beside && !i) this.animates(sp, { kind: 'shape', id: pic.id });
    });
    return true;
  }

  /**
   * An equation with text beside it in one PowerPoint text box, while that box's text is read:
   * its size, and where its middle-left comes on the slide (set once the text is laid out).
   */
  private inlineMath: { list: { w: number; h: number; m: Element }[]; at: ({ x: number; y: number } | null)[]; /** The text was read as a design shape's (geoShape), whose text is read across whatever way the box says it runs. */ across?: boolean } | null = null;

  /** The invisible frame of a diagram saved here, round the shapes its group brought in, keeping its text (with any words changed in PowerPoint). */
  private diagramFrame(tag: string, off: Element, ext: Element, t: Xf, doc: Doc, hadShapes: Set<number>, hadArrows: Set<number>, hidden: boolean, groupTag: string | undefined): void {
    let saved: { s?: Partial<Shape> } | null;
    try { saved = JSON.parse(tag); } catch { return; }
    const diagram = cleanDiagram(saved?.s?.diagram);
    if (!diagram) return;
    const shapes = [...doc.shapes.keys()].filter((id) => !hadShapes.has(id));
    const arrows = [...doc.arrows.keys()].filter((id) => !hadArrows.has(id));
    const o = apply(t, fromEmuOr(off.getAttribute('x')), fromEmuOr(off.getAttribute('y')));
    const box = { x1: o.x, y1: o.y, x2: o.x + t.sx * fromEmuOr(ext.getAttribute('cx')), y2: o.y + t.sy * fromEmuOr(ext.getAttribute('cy')) };
    const frame: Frame = { atoms: [], captions: [], arrows, shapes, padX: 0, padY: 0, fit: true };
    // (each thing in a hidden diagram is saved hidden: hidden while they all still are, else its shapes would be hidden and its frame not)
    if (saved?.s?.hidden === true && shapes.length && shapes.every((id) => doc.shapes.get(id)?.hidden) && arrows.every((id) => doc.arrows.get(id)?.hidden)) hidden = true;
    const made = doc.addShape({ kind: 'geo', geo: 'rect', ...box, filled: false, lineWidth: 0, color: '#000000', name: 'Diagram', ...(hidden ? { hidden: true } : {}), frame, diagram: regroupedDiagram(diagram, { w: box.x2 - box.x1, h: box.y2 - box.y1 }) });
    const now = typedInto(doc, made);
    if (now !== made.diagram) doc.updateShape(made.id, { diagram: now });
    // (in a group PowerPoint has in more than one piece: the whole diagram is one of them, its shapes' own tags saying the same)
    const was = groupOfTag(groupTag), piece = was?.apart ? apartPiece(doc, was.g, was.name, was.on, was.n) : undefined;
    if (!was || piece === undefined) {
      // (in a group that is one there too, or alone in one: its shapes' own tags say theirs)
      const { grp, grpPath, grpName } = saved?.s ?? {};
      if (savedGroup(grp)) doc.updateShape(made.id, {
        grp, ...(groupPath(grpPath, grp) ? { grpPath } : {}),
        ...(typeof grpName === 'string' && grpName.trim() ? { grpName: grpName.trim() } : {}),
      });
      return;
    }
    const set = piece ? inGroup(was) : { grp: undefined, grpPath: undefined, grpName: undefined };
    // (not one of its shapes that is in a group of its own)
    const own = (x: { grp?: number } | undefined) => x?.grp !== undefined && x.grp !== was.g;
    const note = (id: number) => { if (piece) noteApart(doc, id, piece, was.g); else apartOf(doc).copies.set(id, was.g); };
    for (const id of [made.id, ...shapes]) if (!own(doc.shapes.get(id))) { doc.updateShape(id, set); note(id); }
    for (const id of arrows) if (!own(doc.arrows.get(id))) { doc.updateArrow(id, set); note(id); }
  }

  /**
   * A table, chart or object and the space it is in: one in a placeholder with no whole place of its own (none, or half of one) where
   * its layout's or master's placeholder is, on the slide, as a picture's and a text's.
   */
  private readonly placedFrames = new WeakSet<Element>();
  private frameInPlace(layout: Part | null, el: Element, t: Xf): [Element, Xf] {
    const ph = kid(el, 'nvGraphicFramePr', 'nvPr', 'ph'), own = kid(el, 'xfrm') as Element | null, whole: boolean = placed(own);
    // (put in its place when the slide was read before: that place is the slide's)
    if (own && this.placedFrames.has(own)) return [el, IDENTITY];
    if (!ph || whole) return [el, t];
    const from = placeFrom(this.inherited(layout, { type: ph.getAttribute('type') ?? 'obj', idx: ph.getAttribute('idx') }));
    if (!placed(from)) return [el, t];
    const xfrm = el.ownerDocument.createElementNS(NS.p, 'p:xfrm');
    for (const k of kids(from)) xfrm.appendChild(k.cloneNode(true));
    // (its own turn and flips, where it says them)
    for (const k of TURNS) { const v = own?.getAttribute(k) ?? from.getAttribute(k); if (v != null) xfrm.setAttribute(k, v); }
    if (own) own.replaceWith(xfrm); else el.insertBefore(xfrm, kid(el, 'graphic'));
    this.placedFrames.add(xfrm);
    return [el, IDENTITY];
  }

  /** Tables, charts, and objects from other programs (ChemDraw) in PowerPoint. */
  private frame(s: Part, el: Element, t: Xf, doc: Doc): void {
    const data = kid(el, 'graphic', 'graphicData');
    const uri = data?.getAttribute('uri') ?? '';
    if (/table$/.test(uri)) { this.table(s, el, t); return; }
    if (/chart/.test(uri)) { this.chart(s, el, data!, t, doc); return; }
    if (/drawingml\/2006\/diagram$/.test(uri) && this.smartArt(s, el, data!, t, doc)) return;
    // an object from another program: PowerPoint keeps a picture of it, which comes in as a picture
    const find = (e: Element | null): Element | null => {
      if (!e) return null;
      if (e.localName === 'pic') return e;
      for (const k of kids(e)) {
        const f = find(k);
        if (f) return f;
      }
      return null;
    };
    const ole = data ? Array.from(data.getElementsByTagNameNS(NS.p, 'oleObj'))[0] : undefined;
    // a ChemDraw object: its drawing comes in as structures, kept as a ChemDraw object when saved
    // (also one whose program name here isn't ChemDraw's, when its part is CDX or names ChemDraw's
    // class or program: chemdrawInObject reads the drawing only from ChemDraw's objects, so any
    // other object, a Word document holding a ChemDraw drawing too, goes on to its picture)
    if (ole && this.chemdrawObject(s, el, ole, t, doc)) return;
    const pic = find(data);
    const box = boxOf(kid(el, 'xfrm'), t, () => this.warnings.add(BOX_WARNING));
    // the object itself goes with its picture, so saving writes it back (it opens in its program again); one whose
    // picture is missing or can't be read is kept under an icon
    const embed = ole ? this.embeddedOf(s.path, ole) : null;
    let img = pic ? this.image(s.path, pic) : null;
    if (!img && !embed) { this.warnings.add('Some objects from other programs had no picture and were left out.'); return; }
    if (!box) return;
    if (!img) {
      const icon = iconPicture(embed!.name ?? (embed!.part === 'package' ? `Object.${embed!.ext}` : 'Object'));
      img = { src: icon.src, px: { w: icon.w, h: icon.h }, crop: null, mime: 'image/svg+xml' };
      this.warnings.add('Some objects from other programs had no picture that can be read and are shown as icons.');
    }
    if (/ChemDraw/i.test(ole?.getAttribute('progId') ?? '')) this.warnings.add('Some ChemDraw objects could not be read and came in as pictures.');
    // (its flips and its link on a click, as a picture's)
    const click = this.hlinkOf(kid(el, 'nvGraphicFramePr', 'cNvPr', 'hlinkClick'));
    const alt = kid(el, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('descr')?.trim();
    doc.addShape({ kind: 'picture', x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2, src: img.src, px: img.px, ...(img.crop ? { crop: img.crop } : {}), ...turn(box), ...flips(box), ...(click ? { link: click } : {}), ...(alt ? { alt } : {}), ...(embed ? { embed } : {}) });
  }

  /** An object's part as the file has it (an OLE compound file, or an Office file as a part of its own), or null when there is none. */
  private embeddedOf(from: string, ole: Element): Embedded | null {
    const rel = this.r.rels(from).get(rAttr(ole, 'id') ?? '');
    const bytes = rel?.target ? this.r.bytes(rel.target) : null;
    if (!rel?.target || !bytes) return null;
    return readEmbedded(ole.getAttribute('progId') ?? '', bytes, rel.target, rel.type ?? '', isOn(ole.getAttribute('showAsIcon')), this.embeds);
  }
  /** Each object's part as read. */
  private embeds = new Map<string, Embedded>();

  /**
   * SmartArt: the shapes and text PowerPoint last drew it with (its diagram drawing part), in the
   * frame's place. False when the file has no drawing of it.
   */
  private smartArt(s: Part, el: Element, data: Element, t: Xf, doc: Doc): boolean {
    const off = kid(el, 'xfrm', 'off');
    if (!off) return false;
    const rels = this.r.rels(s.path);
    // the drawing: named from the diagram's data part, else the slide's only one
    const dm = rAttr(kid(data, 'relIds'), 'dm');
    const dataPath = dm ? rels.get(dm)?.target : undefined;
    const dataOf = (p: string): string => {
      let dataDoc: Document | null = null;
      try { dataDoc = this.r.xml(p); } catch (e) { if (sideRefusal(e)) throw e; }
      return dataDoc?.getElementsByTagNameNS('*', 'dataModelExt')[0]?.getAttribute('relId') ?? '';
    };
    let relId = dataPath ? this.diagramData.get(dataPath) : '';
    if (relId === undefined) this.diagramData.set(dataPath!, (relId = dataOf(dataPath!)));
    const drawings = [...rels.values()].filter((r) => /\/diagramDrawing$/.test(r.type ?? ''));
    const path = rels.get(relId)?.target ?? (drawings.length === 1 ? drawings[0].target : undefined);
    // (one that shows itself, which only a damaged file has, is not read inside itself)
    if (!path || this.inDiagram.has(path) || this.again.damaged.has(path)) return false;
    if (!this.again.may(path, () => xmlCost(this.r.bytes(path)))) { this.warnings.add(AGAIN_WARNING); return false; }
    let drawing: Document | null = null;
    try { drawing = this.r.xml(path); } catch (e) { if (sideRefusal(e)) throw e; drawing = null; }
    const tree = drawing?.getElementsByTagNameNS('*', 'spTree')[0];
    if (!drawing || !tree) { this.again.damaged.add(path); return false; }
    // its shapes are placed from the frame's corner
    const o = apply(t, fromEmuOr(off.getAttribute('x')), fromEmuOr(off.getAttribute('y')));
    // (its shapes' and text's links are the drawing part's relationships, not the slide's)
    const was = this.curPath;
    this.curPath = path;
    this.inDiagram.add(path);
    try {
      this.tree({ path, doc: drawing, tree }, null, tree, { sx: t.sx, sy: t.sy, tx: o.x, ty: o.y }, doc);
    } finally {
      this.curPath = was;
      this.inDiagram.delete(path);
    }
    this.warnings.add('SmartArt came in as shapes and text.');
    return true;
  }
  /** Which drawing each diagram's data part names, and the diagrams' drawings being read. */
  private diagramData = new Map<string, string>();
  private inDiagram = new Set<string>();

  /**
   * A ChemDraw object (an OLE object whose CONTENTS stream is ChemDraw's CDX): its drawing, sized
   * and placed as PowerPoint shows the object, each part marked (OleMark) so the slide saves it
   * back as a ChemDraw object. One saved here and not changed in ChemDraw since comes back from
   * the drawing kept with it, with everything ChemDraw has no place for. False when there is
   * no drawing to read (the object's picture then comes in instead).
   */
  private chemdrawObject(s: Part, el: Element, ole: Element, t: Xf, doc: Doc): boolean {
    // (a place or size that cannot be read is a default one, with a note, as for a picture: said once the object is known to be ChemDraw's)
    let badBox = false;
    const box = boxOf(kid(el, 'xfrm'), t, () => { badBox = true; });
    const target = this.r.rels(s.path).get(rAttr(ole, 'id') ?? '')?.target;
    const bin = target ? this.r.bytes(target) : null;
    // (looked for once for each part and kind of program name)
    const key = `${isChemDraw(ole.getAttribute('progId') ?? '')}|${target}`;
    let inside = this.cdxOf.get(key);
    if (inside === undefined) {
      const found = bin ? chemdrawInObject(bin, ole.getAttribute('progId') ?? '') : null;
      this.cdxOf.set(key, (inside = found && { cdx: found, print: bytesHash(found) }));
    }
    if (!box || !inside) return false;
    const { cdx, print } = inside;
    if (badBox) this.warnings.add(BOX_WARNING);
    // (an object whose program name isn't ChemDraw's goes back under ChemDraw's, so it opens in ChemDraw)
    const prog = isChemDraw(ole.getAttribute('progId') ?? '') ? ole.getAttribute('progId')! : CHEMDRAW_PROG;
    const from = doc.idMark;
    const keptFrom = doc.kept.length;
    const tags = this.tagsOf(s.path, kid(el, 'nvGraphicFramePr', 'nvPr'));
    const nv = kid(el, 'nvGraphicFramePr', 'cNvPr');
    // (its name and Show/Hide in the Selection Pane stay with it, so they are kept when the structure is changed here)
    const pane = paneOf(nv);
    if (tags[TAG.cdxml] && tags[TAG.oleCdx] === print) {
      if (!this.drawing(tags[TAG.cdxml], tags[TAG.box], box, doc, 'tag', this.drawingPart.get(tags) ?? '', this.groupsTag(s.path, el, TAG.drawingGroups, tags))) return false;
      // one of ours saved as a ChemDraw object by the setting: a plain structure again (marked only for its name and Hide)
      if (tags[TAG.oleOwn] === '1') {
        if ((pane.name || pane.hidden) && !hideArrows(doc, from, pane)) markOle(doc, from, { id: ++this.oleCount, prog, plain: true, ...pane });
        this.noteMirror(doc, from, UNFLIPPED);
        return true;
      }
    } else {
      if (this.again.damaged.has(target!)) return false;
      if (!this.again.may(target!, () => cdx.length / 64)) { this.warnings.add(AGAIN_WARNING); return false; }
      let text: string, src: Doc, stats: ReadStats;
      try {
        ({ text, doc: src, stats } = readChemdrawObject(cdx));
      } catch {
        this.again.damaged.add(target!);
        return false;
      }
      const placed = placeChemdraw(src, text, box, { w: fromEmu(ole.getAttribute('imgW')), h: fromEmu(ole.getAttribute('imgH')) }, doc.style);
      if (!placed) return false;
      const made = this.mergeIndependentDrawing(doc, src, placed);
      this.again.made(target!, doc.idMark - from + cdx.length / 64);
      // what reading the object's drawing has to say (an abbreviation whose stereochemistry isn't
      // kept, an element list kept as a label, something not shown yet...), added up over the deck's
      // objects and said once on opening, as for a ChemDraw file (coordinators #1332)
      const mine = this.oleNotes.get(this.slideAt) ?? new ObjectNotes();
      mine.add(stats);
      this.oleNotes.set(this.slideAt, mine);
      // (kept as the file had it when saved here: its things get the ids they had)
      const ids = tags[TAG.oleIds] && tags[TAG.oleCdx] === print ? readOleIds(tags[TAG.oleIds], { a: made.a.size, b: made.b.size, c: made.c.size, r: made.r.size, s: made.s.size }) : null;
      const now = new Map<string, number>();
      if (ids) oleIdsBack(made, ids, (k, saved, id) => { this.saveId(k, saved, id); now.set(k + saved, id); });
      drawingGroupsBack(doc, made, ids ? this.groupsTag(s.path, el, TAG.drawingGroups, tags) : undefined, (k, id) => now.get(k + id));
    }
    const mark: OleMark = { id: ++this.oleCount, prog, ...pane };
    markOle(doc, from, mark);
    // (a kept ChemDraw record that names nothing says which object it goes with, as the slide keeps them all in one list)
    for (let i = keptFrom; i < doc.kept.length; i++) {
      if (!Object.keys(doc.kept[i].refs).length) doc.kept[i].ole = mark.id;
    }
    // (a ChemDraw object in a flipped group comes in mirrored too: said so as for a picture, #321 on
    // #1148; a flip on the object's own frame is not applied to its drawing, so it says nothing)
    this.noteMirror(doc, from, UNFLIPPED);
    const preview = this.olePreview(s.path, el);
    // (the gray stand-in a save wrote where a picture could not be made is never kept as the object's preview: the next save draws it again)
    if (preview && bin && !isPlaceholderPng(preview.picture)) {
      this.oleKept.set(mark.id, {
        bin, ...(target ? { part: target } : {}), ...preview, print: '', x: 0, y: 0, frame: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 },
        imgW: ole.getAttribute('imgW') ?? '', imgH: ole.getAttribute('imgH') ?? '', objectName: ole.getAttribute('name') ?? '',
        name: nv?.getAttribute('name') ?? '', descr: nv?.getAttribute('descr') ?? '',
        ...(tags[TAG.cdxml] && tags[TAG.oleCdx] === print ? { cdxmlTag: tags[TAG.cdxml], boxTag: tags[TAG.box] ?? '' } : {}),
      });
    }
    return true;
  }
  /** The ChemDraw drawing in each object's part, with its print (null: none). */
  private cdxOf = new Map<string, { cdx: Uint8Array; print: string } | null>();
  /** The slide's groups read so far that kept the number they were saved with (groupNew), and what each holds (ids from, to). */
  private ownGroups: OwnGroup[] = [];
  /** Relative stereo centers by imported drawing, for each slide or artwork layer being read. */
  private independentStereo = new WeakMap<Doc, number[][]>();
  private oleCount = 0;
  /**
   * A structure's picture named or hidden in PowerPoint's Selection Pane (a structure saved as a picture keeps its
   * ChemDraw object's name and Hide there, pptx-write.ts): its parts from `from` on get a plain mark holding both
   * (OleMark.plain), so they are kept when it is saved again.
   */
  private paneMark(doc: Doc, from: number, nv: Element | null): void {
    const pane = paneOf(nv);
    if ((pane.name || pane.hidden) && !hideArrows(doc, from, pane)) markOle(doc, from, { id: ++this.oleCount, prog: CHEMDRAW_PROG, plain: true, ...pane });
  }
  private oleKept = new Map<number, KeptOle>();
  private picKept = new Map<string, KeptPicture>();
  /** Prints that more than one different picture was saved with (picKept holds none of them). */
  private picAmbiguous = new Set<string>();
  /** This slide's structure pictures to keep, with what came from each (printed once the slide is read). */
  private picPending: { sel: Selection; svg: Uint8Array; png: Uint8Array; frame: Rect }[] = [];
  /** Structures brought back from inside their pictures, the file's tags being gone. */
  private recovered = 0;

  /** The picture PowerPoint shows for an object, as its file has it. */
  private olePreview(from: string, el: Element): Pick<KeptOle, 'picture' | 'pictureExt' | 'svg' | 'crop'> | null {
    const pic = Array.from(el.getElementsByTagNameNS(NS.p, 'pic'))[0];
    const fill = pic ? kid(pic, 'blipFill') : null;
    const blip = fill ? kid(fill, 'blip') : null;
    if (!fill || !blip) return null;
    const rels = this.r.rels(from);
    const target = rels.get(rAttr(blip, 'embed') ?? '')?.target;
    const picture = target ? this.r.bytes(target) : null;
    if (!target || !picture) return null;
    const svgEl = blip.getElementsByTagNameNS('http://schemas.microsoft.com/office/drawing/2016/SVG/main', 'svgBlip')[0];
    const svgTarget = svgEl && rels.get(rAttr(svgEl, 'embed') ?? '')?.target;
    const svg = svgTarget ? this.r.bytes(svgTarget) : null;
    const src = kid(fill, 'srcRect');
    const cut = (k: string) => Math.max(0, Math.min(0.99, dmlFraction(src?.getAttribute(k), 0)));
    return { picture, pictureExt: partExt(target), ...(svg ? { svg } : {}), ...(src ? { crop: { l: cut('l'), t: cut('t'), r: cut('r'), b: cut('b') } } : {}) };
  }

  /**
   * Our own copy of a chart from another place in the slides that shows the same part, for a place that has none (past the most
   * written, pptx-write.ts CHART_COPIES) of a chart with more data than is read of a file's.
   */
  private copyElsewhere(path: string): string | undefined {
    const key = partKey(path);
    if (!this.copiesFound.has(key)) {
      let found: string | undefined;
      // (which slides have a relationship to each part, listed once for all the charts)
      if (!this.slidesWith) {
        this.slidesWith = new Map();
        for (const p of this.slidePaths) for (const k of new Set([...this.r.rels(p).values()].map((r) => partKey(r.target)))) {
          const list = this.slidesWith.get(k);
          if (list) list.push(p); else this.slidesWith.set(k, [p]);
        }
      }
      for (const p of this.slidesWith.get(key) ?? []) {
        if (found !== undefined) break;
        const rels = this.r.rels(p);
        for (const el of Array.from(this.part(p, true)?.doc.getElementsByTagNameNS(NS.p, 'graphicFrame') ?? [])) {
          const ref = kid(el, 'graphic', 'graphicData', 'chart'), at = ref && rels.get(rAttr(ref, 'id') ?? '')?.target;
          if (at && partKey(at) === key) found ??= this.tagsOf(p, kid(el, 'nvGraphicFramePr', 'nvPr'), { chart: key })[TAG.chart];
        }
      }
      this.copiesFound.set(key, found);
    }
    return this.copiesFound.get(key);
  }
  private copiesFound = new Map<string, string | undefined>();
  private slidesWith: Map<string, string[]> | null = null;

  /**
   * A chart: PowerPoint's own (its numbers from what PowerPoint cached), or ours when it charts the
   * same numbers and (in files with its print) is still the same type, with the same look.
   */
  private chart(s: Part, el: Element, data: Element, t: Xf, doc: Doc): void {
    const box = boxOf(kid(el, 'xfrm'), t, () => this.warnings.add(BOX_WARNING));
    const ref = kid(data, 'chart');
    const path = ref ? this.r.rels(s.path).get(rAttr(ref, 'id') ?? '')?.target : undefined;
    if (!box || !path) return;
    const w = box.x2 - box.x1, h = box.y2 - box.y1;
    // (only the color map this slide or its layout overrides the master's with: the master's own is the theme's usual mapping, which a chart's text and background are shown through)
    const lp = this.r.relOfType(s.path, REL.slideLayout);
    const layout = this.part(lp);
    const ovr = { ...((layout && this.overrideOf(layout)) ?? {}), ...(this.overrideOf(s) ?? {}) };
    const got = readChart(this.r, path, w, h, this.theme.colors, Object.keys(ovr).length ? ovr : undefined);
    if (!got) { this.warnings.add('Some charts could not be read and were left out.'); return; }
    // (one with more points than are read of a chart is compared with our copy whole: sameAsPart; a deck with many copies of long ones has none beside the last of them)
    // (our copy is read once for all the places that show the same part with it, so they count as one)
    const tag = this.tagsOf(s.path, kid(el, 'nvGraphicFramePr', 'nvPr'), { chart: partKey(path) })[TAG.chart] ?? (got.cut || got.box.cells.length > MAX_POINTS ? this.copyElsewhere(path) : undefined);
    const mine = tag ? ownChart(this.r, path, tag, () => {
      let kept: (ChartBox & { pr?: unknown }) | null;
      try { kept = JSON.parse(tag) as ChartBox; } catch { return null; }
      if (!kept) return null;
      const { pr, ...box } = kept;
      // (checked as a pasted chart is: with anything in it that isn't sound, the chart is read as PowerPoint has it)
      if (!soundChart(box)) { this.warnings.add(DAMAGED_WARNING); return null; }
      return { ...box, ...(pr !== undefined ? { pr } : {}) } as ChartBox;
    }, this.theme.colors, got.clrMap, w, h, (kept: ChartBox & { pr?: unknown }) => {
      const { pr, ...box } = kept;
      if (!sameAsPart(this.r, path, box, got) || (typeof pr === 'string' && !chartPrintMatches(pr, got))) return null;
      // (ours: with the workbook embedded beside it when that was the chart's original, coordinators #736)
      return withFileBook(freshBox(box), box, got);
    }) : null;
    const ours = !!mine, chosen = mine ?? sizedBox(got.box, w, h);
    // (PowerPoint's own chart, at whatever size it is shown: what of it can't be kept is said)
    if (!ours && got.partial) this.warnings.add('Some charts mix chart types (a line over columns, a second axis): they show as one type.');
    if (chosen.cut) this.warnings.add('Some charts have more data than can be kept here, so some of their numbers were left out.');
    for (const l of got.lost ?? []) this.warnings.add(chartLostWarning(l));
    if (got.bookTooBig) this.warnings.add("Some charts have a data workbook over 32 MB, which is not kept, so saving writes a new one made from the chart's numbers.");
    const alt = kid(el, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('descr')?.trim();
    doc.addShape({ kind: 'picture', x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2, src: chartBoxPng(chosen, w, h), px: { w: chosen.chart.w, h: chosen.chart.h }, chart: chosen, ...(alt ? { alt } : {}) });
  }

  /** A picture's image (as a data URL), its size in pixels and its cropping. */
  private image(from: string, pic: Element): BlipImage | null {
    const fill = kid(pic, 'blipFill');
    return fill ? this.blipImage(from, fill) : null;
  }

  /**
   * A picture part's type: by its extension, else as the file's [Content_Types].xml gives it, else
   * from its first bytes (a picture with an extension PowerPoint's usual list lacks is still a picture,
   * and is saved back: coordinators #701).
   */
  private mediaMime(target: string, bytes: Uint8Array): string {
    const byExt = EXT_PICTURE[partExt(target)];
    if (byExt) return byExt;
    const declared = this.r.contentType(target)?.toLowerCase().trim();
    if (declared && /^image\/[a-z0-9.+-]+$/.test(declared)) return canonicalPicture(declared);
    return pictureMime(target, bytes) ?? sniffPicture(bytes) ?? 'application/octet-stream';
  }

  /**
   * A picture part as a data URL: a kind PowerPoint's usual list lacks carries the extension it had,
   * so it is saved back under it (picture-parts.ts picturePart).
   */
  private mediaSrc(target: string, bytes: Uint8Array, mime: string): string {
    // (once for each file: a picture used on many slides or notes pages is one string, not one each)
    const key = `${mime}|${target}`;
    let src = this.mediaSrcs.get(key);
    if (src === undefined) this.mediaSrcs.set(key, (src = pictureDataUrl(bytes, mime, PICTURE_EXT[mime] ? undefined : cleanExt(partExt(target) || undefined))));
    return src;
  }
  private mediaSrcs = new Map<string, string>();
  /** The same for a video, a sound, or the original of a picture with effects worked in, whatever its extension says. */
  private dataOf(target: string, bytes: Uint8Array, mime: string): string {
    const key = `plain|${mime}|${target}`;
    let src = this.mediaSrcs.get(key);
    if (src === undefined) this.mediaSrcs.set(key, (src = pictureDataUrl(bytes, mime, undefined)));
    return src;
  }

  /** The picture of a blipFill (a picture's, or a background's). */
  private blipImage(from: string, fill: Element): BlipImage | null {
    const blip = kid(fill, 'blip');
    if (!blip) return null;
    const rels = this.r.rels(from);
    // PowerPoint shows the SVG when there is one; so do we
    const svg = blip.getElementsByTagNameNS('http://schemas.microsoft.com/office/drawing/2016/SVG/main', 'svgBlip')[0];
    // (an SVG that isn't in the file leaves the picture beside it)
    const drawn = svg && rels.get(rAttr(svg, 'embed') ?? '')?.target;
    const target = (drawn && this.r.bytes(drawn) ? drawn : undefined) || rels.get(rAttr(blip, 'embed') ?? '')?.target || drawn;
    if (!target) {
      if (rAttr(blip, 'link')) this.warnings.add('Pictures linked to files outside the PowerPoint file were left out.');
      return null;
    }
    const bytes = this.r.bytes(target);
    if (!bytes) return null;
    const mime = this.mediaMime(target, bytes);
    if (!SHOWABLE.has(mime)) this.warnings.add('Some pictures (old Windows WMF metafiles, TIFF and other kinds) can\'t be shown here yet; they are kept and saved back as they were.');
    const src = kid(fill, 'srcRect');
    const v = (k: string) => dmlFraction(src?.getAttribute(k), 0);
    const f = (k: string) => Math.max(0, v(k));
    const crop = src ? { l: f('l'), t: f('t'), r: f('r'), b: f('b') } : null;
    // less than nothing cut off a side: the picture sits in from that side of its box
    const across = 1 - v('l') - v('r'), down = 1 - v('t') - v('b');
    const inset = src && across > 0 && down > 0 && ['l', 't', 'r', 'b'].some((k) => v(k) < 0)
      ? { l: Math.max(0, -v('l')) / across, t: Math.max(0, -v('t')) / down, r: Math.max(0, -v('r')) / across, b: Math.max(0, -v('b')) / down }
      : undefined;
    // (a crop that keeps next to nothing, as only a damaged file has, is read as none, as docx-read.ts and rtf.ts read one)
    const keeps = crop && (crop.l || crop.t || crop.r || crop.b) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b);
    return { src: this.mediaSrc(target, bytes, mime), px: imageSize(bytes, mime) ?? { w: 100, h: 100 }, crop: keeps ? crop : null, mime, ...(inset ? { inset } : {}) };
  }

  /** The drawing in each picture's file looked in (null: none), looked for once however many places show the picture. */
  private drawingsIn = new Map<string, { cdxml: string; box: string } | null>();
  private drawingIn(target: string | undefined, find: (target: string) => { cdxml: string; box: string } | null): { cdxml: string; box: string } | null {
    if (!target) return null;
    let got = this.drawingsIn.get(target);
    if (got === undefined) this.drawingsIn.set(target, (got = find(target)));
    return got;
  }

  /** The drawing inside a picture (a metafile) copied from Chemweave, with the area it covered. */
  private emfDrawing(target: string): { cdxml: string; box: string } | null {
    if (!/\.emf$/i.test(target)) return null;
    const bytes = this.r.bytes(target);
    const cdxml = bytes ? drawingInEmf(bytes) : null;
    if (!cdxml) return null;
    try {
      const d = readCdxml(cdxml).doc;
      // (one with no bonds by what is drawn, with the picture's margin, as its frame is: its labels keep their size)
      const b = d.bonds.size ? d.bounds() : recordPicture(d)?.box;
      return b ? { cdxml, box: [b.x1, b.y1, b.x2, b.y2].join(' ') } : null;
    } catch {
      return null;
    }
  }

  /** A layout's picture placeholder's box (no a:xfrm of its own: the master's place for it, as a text placeholder takes); null when neither has one. */
  private layoutPicBox(sp: Element, ph: PhInfo, warn: () => void): ReturnType<typeof boxOf> {
    const xf = placeFrom([sp, ...this.inherited(null, ph)]);
    // (none at all is no place: not the default one a shape is kept in)
    return placed(xf) ? boxOf(xf, IDENTITY, warn) : null;
  }

  /** Which of its layout's picture placeholders (in order, as LayoutDef.pics lists them: the same ones customLayout makes) a picture placeholder is. */
  private picSlot(layout: Part | null, ph: PhInfo | null): number | undefined {
    if (ph?.type !== 'pic' || !layout) return undefined;
    const all = kids(layout.tree, 'sp').filter((sp) => phOf(sp)?.type === 'pic');
    const pics = all.filter((sp) => this.layoutPicBox(sp, phOf(sp)!, () => undefined));
    const its = (sp: Element) => ph.idx !== null && phOf(sp)?.idx === ph.idx;
    const k = pics.findIndex(its);
    // (one whose own placeholder has no place anywhere, so that it isn't in the list, is in none: not in the only other one)
    return k >= 0 ? k : pics.length === 1 && !all.some(its) ? 0 : undefined;
  }

  private pictureEl(s: Part, layout: Part | null, el: Element, t: Xf, doc: Doc): void {
    // a picture put in a placeholder (the picture button in a content placeholder) can have no
    // place of its own: it fills its layout's (or master's) placeholder, as a placeholder's text does
    const ph = phOf(el);
    const { xfrm, own } = placeOn(el, ph ? this.inherited(layout, ph) : []);
    // a picture in a picture placeholder: which of its layout's it is in
    const phPic = this.picSlot(layout, phOf(el));
    // (a layout's place is on the slide; none at all is a default place in the group it is in, if it is in one)
    const box = boxOf(xfrm, own ? t : IDENTITY, () => this.warnings.add(BOX_WARNING));
    if (!box) return;
    const tags = this.tagsOf(s.path, kid(el, 'nvPicPr', 'nvPr'));
    if (tags[TAG.highlight]) {
      // a highlight's own picture: the structure's drawing has the highlight, so only its animation is wanted
      const spid = Number(kid(el, 'nvPicPr', 'cNvPr')?.getAttribute('id'));
      try {
        const h = JSON.parse(tags[TAG.highlight]);
        if (Number.isFinite(spid) && Number.isFinite(h.x) && Number.isFinite(h.y)) {
          const x = nearPlace(h.x), y = nearPlace(h.y);
          if (x !== h.x || y !== h.y) this.warnings.add(`A highlight on a slide was ${FAR_NOTE}.`);
          this.highlightPics.push({ spid, x, y, bond: !!h.bond, box: String(h.box ?? '') });
        }
        return;
      } catch { /* not ours after all: read it as a picture */ }
    }
    if (tags[TAG.cdxml]) {
      // the drawing kept with the picture, while PowerPoint still shows the picture written with it
      // (after Change Picture there, the new picture comes in); turned and flipped as PowerPoint shows it
      if (this.showsOurPicture(s.path, el, tags[TAG.picPrint])) {
        const mark = doc.idMark;
        if (this.drawing(tags[TAG.cdxml], tags[TAG.box], box, doc, 'tag', this.drawingPart.get(tags) ?? '', this.groupsTag(s.path, el, TAG.drawingGroups, tags))) {
          this.poseDrawing(doc, mark, box);
          this.noteMirror(doc, mark, box);
          this.paneMark(doc, mark, kid(el, 'nvPicPr', 'cNvPr'));
          if (pictureStyled(el)) this.warnings.add('Cropping, recoloring, borders and effects PowerPoint put on structures were left off: they came in as structures.');
          else this.keepPicture(s.path, el, doc, mark, box);
          return;
        }
      } else this.warnings.add(PICTURE_CHANGED_NOTE);
    } else {
      // a structure whose tags another program's save dropped (LibreOffice's): the drawing rides inside its SVG too
      const svg = this.svgPart(s.path, el);
      const inside = this.drawingIn(svg, (t) => { const b = this.r.bytes(t); return b ? drawingInSvg(b) : null; });
      const mark = doc.idMark;
      if (inside && this.drawing(inside.cdxml, inside.box, box, doc, 'svg', svg!)) {
        this.poseDrawing(doc, mark, box);
        this.noteMirror(doc, mark, box);
        this.paneMark(doc, mark, kid(el, 'nvPicPr', 'cNvPr'));
        this.recovered++;
        if (!pictureStyled(el)) this.keepPicture(s.path, el, doc, mark, box);
        return;
      }
    }
    // a picture pasted into PowerPoint from Chemweave: the drawing rides inside it
    // (its enhanced stereo groups are made independent after reading the slide, and it is
    // turned and flipped as PowerPoint shows it)
    const emf = this.r.rels(s.path).get(rAttr(kid(el, 'blipFill', 'blip'), 'embed') ?? '')?.target;
    const inside = this.drawingIn(emf, (t) => this.emfDrawing(t));
    const pasted = doc.idMark;
    if (inside && this.drawing(inside.cdxml, inside.box, box, doc, 'emf', emf!)) { this.poseDrawing(doc, pasted, box); this.noteMirror(doc, pasted, box); return; }
    const img = this.image(s.path, el);
    if (!img) return;
    // A structure, crystal or equation whose picture was changed in PowerPoint comes in as that
    // picture: it is said once, since nothing else shows that the structure is no longer there.
    const ours = !!(tags[TAG.cdxml] || tags[TAG.plate] || tags[TAG.math]);
    const changedOurs = ours && !this.showsOurPicture(s.path, el, tags[TAG.picPrint]);
    if (changedOurs) {
      this.warnings.add(PICTURE_CHANGED_NOTE);
      // (the drawing that rode inside the SVG goes with the old picture: a save from here writes this
      // picture with none of the tags, and opening that file would read the old structure back)
      const part = img.mime === 'image/svg+xml' ? this.svgPart(s.path, el) : undefined;
      const bytes = part ? this.r.bytes(part) : null;
      const plain = bytes ? svgWithoutDrawing(bytes) : null;
      if (plain) img.src = pictureDataUrl(plain, 'image/svg+xml', undefined);
    }
    const placed = placedSrc(img.src, turn(box).rot);
    if (placed) { img.src = placed; img.px = Math.abs((turn(box).rot ?? 0) % 180) > 45 ? { w: img.px.h, h: img.px.w } : img.px; }
    const look = this.pictureLook(kid(el, 'spPr'));
    const video1 = this.videoOf(s.path, kid(el, 'nvPicPr', 'nvPr'));
    const video0 = video1 && tags[TAG.media] ? { ...video1, ...mediaFromTag(tags[TAG.media], !!video1.audio) } : video1;
    // recorded narration (Slide Show > Record), as we name it
    const video = video0?.audio && kid(el, 'nvPicPr', 'cNvPr')?.getAttribute('name') === NARRATION_NAME ? { ...video0, narration: true } : video0;
    const fx = this.pictureFx(s.path, el, img, tags[TAG.picture], tags[TAG.pictureOrig]);
    // a picture cut to a shape has the shape's outline, not rounded corners
    if (fx?.shape && look) delete look.round;
    // a click on it in the show: a zoom (ours, or PowerPoint's, from its fallback picture) or a link
    const click = video ? null : this.hlinkOf(kid(el, 'nvPicPr', 'cNvPr', 'hlinkClick'));
    let zoom: Shape['zoom'] | undefined;
    if (tags[TAG.zoom]) {
      try { const z = JSON.parse(tags[TAG.zoom]); if (z && typeof z === 'object' && z.zoom) zoom = { ...(z.zoom.back ? { back: true } : {}), ...(typeof z.zoom.to === 'string' ? { to: z.zoom.to } : {}), ...(z.zoom.summary ? { summary: true } : {}) }; } catch { /* a plain link */ }
    } else if (this.zoomBack !== null && click) zoom = { ...(this.zoomBack ? { back: true } : {}), ...(this.zoomSummary ? { summary: true } : {}) };
    // (the thin light gray line round every zoom, PowerPoint's own and ours, is not a border of the picture's)
    if (zoom && look?.line === 0.25 && look.lineColor?.toLowerCase() === '#d3d3d3') { delete look.line; delete look.lineColor; }
    const descr = kid(el, 'nvPicPr', 'cNvPr')?.getAttribute('descr')?.trim();
    // (the alt text this program wrote for the structure describes what is no longer there: a
    // person's own words are kept, whatever the picture now shows)
    const alt = changedOurs && descr && isMadeAlt(descr) ? undefined : descr;
    const at = inBox(box, img.inset);
    // a crystal structure: drawn again from its data, at the size it has on the slide (the whole of it, where a part is cropped off)
    let plate: PlateData | undefined;
    try {
      const got = tags[TAG.plate] ? storedFields<Partial<Shape>>('shapes', { plate: JSON.parse(tags[TAG.plate]) as PlateData }).plate : undefined;
      // (while PowerPoint still shows its picture: after Change Picture there it is that picture)
      if (got?.kind === 'crystal' && got.crystal && Array.isArray(got.crystal.atoms) && this.showsOurPicture(s.path, el, tags[TAG.picPrint])) plate = { ...got, ...wholeSize({ ...at, crop: img.crop ?? undefined }) };
    } catch { plate = undefined; }
    if (plate) { img.src = crystalSrc(plate.crystal!, plate.w, plate.h); img.px = { w: Math.round(plate.w), h: Math.round(plate.h) }; }
    // a cropped equation, saved as its picture (while PowerPoint still shows that one)
    let math: ShapeMath | undefined;
    try {
      if (tags[TAG.math] && this.showsOurPicture(s.path, el, tags[TAG.picPrint])) math = storedFields<Partial<Shape>>('shapes', { math: JSON.parse(tags[TAG.math]) as ShapeMath }).math;
    } catch { math = undefined; }
    // (a crystal structure, drawn again from its data, a video and a zoom come in the way up they were saved)
    const mirrored = !plate && !video && !(zoom && click);
    doc.addShape({
      ...(plate ? { plate } : {}), ...(math ? { math } : {}),
      kind: 'picture', x1: at.x1, y1: at.y1, x2: at.x2, y2: at.y2, src: img.src, px: img.px, ...(img.crop ? { crop: img.crop } : {}), ...(look && Object.keys(look).length ? { look } : {}), ...(fx ? { fx } : {}), ...(video ? { video } : {}), ...(alt && !(math && alt === mathText(math.tex)) ? { alt } : {}),
      ...(phPic !== undefined && !video ? { phPic } : {}),
      ...(click ? { link: click } : {}), ...(zoom && click ? { zoom } : {}), ...turn(box), ...(mirrored ? flips(box) : {}),
    });
    if (!mirrored && (box.flipH || box.flipV)) this.warnings.add(FLIP_WARNING);
  }

  /**
   * A picture's Picture Format settings. When PowerPoint worked sharpening or Remove Background
   * into the picture and kept the original as its layer, the original comes in (`img` changed to
   * it) with the settings; without the original they stay worked in, and are not done again.
   */
  private pictureFx(from: string, pic: Element, img: { src: string; px: { w: number; h: number }; mime: string }, tag: string | undefined, origTag?: string): PictureFx | undefined {
    const blip = kid(pic, 'blipFill', 'blip');
    const got = readPictureFx(blip, kid(pic, 'spPr'), (c) => this.color(holderOf(c)));
    if (got.dropped) this.warnings.add('Some picture effects (artistic effects, saturation, color temperature) were left off.');
    if (got.reshaped) this.warnings.add("Some pictures are cut to a shape (Crop to Shape) that Chemweave doesn't draw, so they show as rectangles.");
    // ours: the original kept beside the picture, named by the tag with what was worked in
    let t: { tol?: unknown; orig?: unknown; fx?: { bg?: unknown; sharpen?: unknown }; print?: unknown } = {};
    try { if (tag) t = JSON.parse(tag) ?? {}; } catch { /* not ours */ }
    // the original kept for another picture (changed in PowerPoint since): this one has its own look
    if (typeof t.print === 'string') {
      const target = this.r.rels(from).get(rAttr(blip, 'embed') ?? '')?.target;
      if (!target || this.r.hash(target) !== t.print) t = {};
    }
    // (`whole`: the settings when the original comes in; without it, only the live ones, as the
    // layer's are worked into the picture already)
    let layer = got.layer;
    let fx = got.fx, whole = got.layerFx ? withLayerFx(got) : null;
    if (!layer && typeof t.orig === 'string' && t.fx && typeof t.fx === 'object') {
      const bg = t.fx.bg && typeof t.fx.bg === 'object' ? t.fx.bg as BackgroundRemoval : undefined;
      const sharpen = typeof t.fx.sharpen === 'number' ? Math.max(-1, Math.min(1, t.fx.sharpen)) : undefined;
      if (bg || sharpen) {
        layer = t.orig;
        whole = { ...fx, ...(bg ? { bg: { ...(Array.isArray(bg.keep) ? { keep: bg.keep } : {}), ...(Array.isArray(bg.drop) ? { drop: bg.drop } : {}) } } : {}), ...(sharpen ? { sharpen } : {}) };
      }
    }
    // settings that were not worked into the picture (it is the original itself)
    if (!layer && t.orig === undefined && t.fx && typeof t.fx === 'object') {
      const bg = t.fx.bg && typeof t.fx.bg === 'object' ? t.fx.bg as BackgroundRemoval : undefined;
      const sharpen = typeof t.fx.sharpen === 'number' ? Math.max(-1, Math.min(1, t.fx.sharpen)) : undefined;
      if (bg || sharpen) {
        fx = { ...fx, ...(bg ? { bg: { ...(Array.isArray(bg.keep) ? { keep: bg.keep } : {}), ...(Array.isArray(bg.drop) ? { drop: bg.drop } : {}) } } : {}), ...(sharpen ? { sharpen } : {}) };
      }
    }
    if (!fx && !whole) return undefined;
    // the original: in our tag (files saved since), or a picture beside it (older files; PowerPoint
    // drops it when it saves, and gives its id to some other part)
    let bytes: Uint8Array | null = null, mime: string | undefined, original: string | undefined;
    if (layer === 'tag') {
      // (not one PowerPoint cut short: the picture then stays as PowerPoint shows it)
      try { if (origTag && !tagLooksCut(origTag)) { ({ bytes, mime } = fromDataUrl(origTag)); mime = canonicalPicture(mime); if (unreadable(mime, bytes)) bytes = null; } } catch { /* lost */ }
    } else if (layer) {
      const rel = this.r.rels(from).get(layer);
      const target = rel && /\/image$/.test(rel.type ?? '') ? rel.target : undefined;
      bytes = target ? this.r.bytes(target) : null;
      mime = target && bytes ? this.mediaMime(target, bytes) : undefined;
      if (bytes && mime && unreadable(mime, bytes)) bytes = null;
      original = target;
    }
    if (whole && bytes && mime && SHOWABLE.has(mime) && !img.mime.includes('svg')) {
      fx = whole;
      img.src = original ? this.dataOf(original, bytes, mime) : pictureDataUrl(bytes, mime, undefined);
      img.px = imageSize(bytes, mime) ?? img.px;
      img.mime = mime;
    }
    if (fx?.bg && typeof t.tol === 'number' && t.tol > 0 && t.tol <= 1) fx.bg.tol = t.tol;
    return tidyFx(fx);
  }

  /**
   * The video or sound a picture stands for (PowerPoint's media link, else its video or audio
   * link), with its trim and fades, if the file is inside the PowerPoint file and plays here.
   * Until the slide's timing says otherwise it starts when clicked and plays once, as
   * PowerPoint's own.
   */
  private videoOf(from: string, nvPr: Element | null): Shape['video'] | undefined {
    if (!nvPr) return undefined;
    const media = nvPr.getElementsByTagNameNS('http://schemas.microsoft.com/office/powerpoint/2010/main', 'media')[0];
    const vf = kid(nvPr, 'videoFile'), af = kid(nvPr, 'audioFile');
    if (!media && !vf && !af) return undefined;
    const audio = !!af && !vf;
    const rels = this.r.rels(from);
    const target = (media && rels.get(rAttr(media, 'embed') ?? '')?.target) || (vf && rels.get(rAttr(vf, 'link') ?? '')?.target) || (af && rels.get(rAttr(af, 'link') ?? '')?.target);
    const bytes = target ? this.r.bytes(target) : null;
    const type = target ? mediaMime(target) : null;
    if (!target || !bytes || !type) {
      this.warnings.add(audio ? 'Sounds other than MP3, M4A, WAV, AAC and OGG files inside the PowerPoint file came in as their icons.' : 'Videos other than MP4, MOV and WebM files inside the PowerPoint file came in as their first picture.');
      return undefined;
    }
    // (a sound in a file of a video's type, an MP4 holding only sound, is a sound by PowerPoint's audioFile)
    const m: Media = { src: this.dataOf(target, bytes, type.mime), ...(type.audio || audio ? { audio: true } : {}), start: 'click', once: true };
    const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
    const trim = media?.getElementsByTagNameNS(P14, 'trim')[0], fade = media?.getElementsByTagNameNS(P14, 'fade')[0];
    // times as MS-PPTX writes them (ST_UniversalTimeOffset): a number and a unit, milliseconds when there is none
    const UNIT: Record<string, number> = { h: 3600, min: 60, s: 1, ms: 0.001, 'µs': 1e-6, us: 1e-6, ns: 1e-9 };
    const sec = (el: Element | undefined, ...names: string[]) => {
      const raw = names.map((a) => el?.getAttribute(a)).find((x) => x != null)?.trim() ?? '';
      const m = /^(\d+(?:\.\d+)?)\s*(h|min|s|ms|µs|us|ns)?$/.exec(raw);
      const v = m ? Number(m[1]) * UNIT[m[2] ?? 'ms'] : NaN;
      return Number.isFinite(v) && v > 0 ? +v.toFixed(3) : undefined;
    };
    // (inDur and outDur: what this program wrote before v0.1.136)
    const parts = { trimStart: sec(trim, 'st'), trimEnd: sec(trim, 'end'), fadeIn: sec(fade, 'in', 'inDur'), fadeOut: sec(fade, 'out', 'outDur') };
    for (const [k, v] of Object.entries(parts)) if (v !== undefined) (m as unknown as Record<string, number>)[k] = v;
    return m;
  }

  /**
   * A picture's border, rounded corners and shadow. A shadow is read as soft or hard by its blur;
   * PowerPoint's other picture effects (glow, bevels, reflections) are left off.
   */
  private pictureLook(spPr: Element | null): PictureLook | undefined {
    if (!spPr) return undefined;
    const look: PictureLook = {};
    const geom = kid(spPr, 'prstGeom');
    if (geom?.getAttribute('prst') === 'roundRect') {
      const gd = kids(kid(geom, 'avLst')).find((g) => g.getAttribute('name') === 'adj');
      const v = /val\s+([+-]?\d+)/.exec(gd?.getAttribute('fmla') ?? '');
      look.round = Math.max(0, Math.min(0.5, (v ? Number(v[1]) : 16667) / 100000));
    }
    // (one cut to a shape not drawn here is said by pictureFx)
    const ln = kid(spPr, 'ln');
    // (nor one wholly see-through: a border here has no transparency)
    if (ln && !kid(ln, 'noFill') && !(fillClear(ln) >= 1 || gradClear(ln) >= 1)) {
      const c = this.lineColor(ln);
      if (c) {
        look.line = +fromEmuOr(ln.getAttribute('w')?.trim() || 9525, 0.75).toFixed(2);
        look.lineColor = c;
      }
    }
    const fx = effectsIn(spPr);
    const sh = kid(fx, 'outerShdw');
    if (sh) look.shadow = fromEmuOr(sh.getAttribute('blurRad')) >= 1 ? 'soft' : 'hard';
    if (fx && kids(fx).some((k) => k.localName !== 'outerShdw')) this.warnings.add('Picture effects other than shadows (glow, soft edges, reflections) were left off.');
    return Object.keys(look).length ? look : undefined;
  }

  /**
   * Whether a structure's picture is still the one written with its drawing: its SVG or its PNG
   * has the print kept with it (files from before the prints were kept are taken as they are).
   */
  /** A picture's SVG (PowerPoint 2016's svgBlip), if it has one. */
  private svgBytes(from: string, pic: Element): Uint8Array | null {
    const target = this.svgPart(from, pic);
    return target ? this.r.bytes(target) : null;
  }
  private svgPart(from: string, pic: Element): string | undefined {
    const blip = kid(pic, 'blipFill', 'blip');
    const svg = blip?.getElementsByTagNameNS('http://schemas.microsoft.com/office/drawing/2016/SVG/main', 'svgBlip')[0];
    return svg ? this.r.rels(from).get(rAttr(svg, 'embed') ?? '')?.target : undefined;
  }

  /**
   * A structure picture as the file has it, kept to save back while its structure stays as read
   * (not when PowerPoint turned or flipped it: the structure is turned here, and drawn again).
   */
  private keepPicture(from: string, pic: Element, doc: Doc, mark: number, box: Rect & { rot: number; flipH: boolean; flipV: boolean }): void {
    if (box.flipH || box.flipV || Math.abs(normDegrees(box.rot)) > 1e-6) return;
    const svg = this.svgBytes(from, pic);
    const target = this.r.rels(from).get(rAttr(kid(pic, 'blipFill', 'blip'), 'embed') ?? '')?.target;
    const png = target && /\.png$/i.test(target) ? this.r.bytes(target) : null;
    if (!svg || !png) return;
    // (the gray stand-in a save wrote where a picture could not be made is never kept: the next save draws the structure again)
    if (isPlaceholderPng(png)) return;
    const ids = <T extends { id: number }>(m: Map<number, T>) => new Set(newSince(doc, m, mark).map((x) => x.id));
    this.picPending.push({ sel: { atoms: ids(doc.atoms), bonds: ids(doc.bonds), captions: ids(doc.captions), arrows: ids(doc.arrows), shapes: ids(doc.shapes) }, svg, png, frame: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 } });
  }

  /**
   * Whether the picture the file shows here is still the one saved with the structure (or crystal
   * structure or equation): its print is one of those saved with it. PowerPoint shows the SVG and
   * keeps a picture beside it for older versions and some printers, so the SVG is what is looked
   * at; a fallback picture written again by another program, recompressed or not, is kept as the
   * file has it (keepPicture) and says nothing about what is shown. With no SVG, the picture
   * itself is what is shown.
   */
  private showsOurPicture(from: string, pic: Element, print: string | undefined): boolean {
    if (!print) return true;
    const prints = new Set(print.split(' '));
    const blip = kid(pic, 'blipFill', 'blip');
    if (!blip) return false;
    const svg = blip.getElementsByTagNameNS('http://schemas.microsoft.com/office/drawing/2016/SVG/main', 'svgBlip')[0];
    const shown = (svg ? rAttr(svg, 'embed') : null) ?? rAttr(blip, 'embed');
    if (!shown) return false;
    const target = this.r.rels(from).get(shown)?.target, now = target ? this.r.hash(target) : null;
    return now !== null && prints.has(now);
  }

  private mergeIndependentDrawing(doc: Doc, src: Doc, map: (p: Vec) => Vec): MergedIds {
    const merged = mergeDrawing(doc, src, map);
    const ids = [...merged.a.values()].filter((id) => {
      const stereo = doc.atoms.get(id)?.enhStereo;
      return stereo && stereo.type !== 'abs';
    });
    if (ids.length) {
      const drawings = this.independentStereo.get(doc) ?? [];
      drawings.push(ids);
      this.independentStereo.set(doc, drawings);
    }
    return merged;
  }

  /** Reserve the slide's saved group numbers before assigning numbers to imported drawings. */
  private resolveStereoGroups(doc: Doc): void {
    const drawings = this.independentStereo.get(doc);
    if (!drawings) return;
    this.independentStereo.delete(doc);
    const independent = new Set(drawings.flat());
    // (the numbers in use, kept as each drawing takes its own: not gathered again for every drawing)
    const used = usedStereoGroups([...doc.atoms.values()].filter((a) => !independent.has(a.id)));
    for (const ids of drawings) {
      const atoms = ids.map((id) => doc.atoms.get(id)).filter((a) => a !== undefined);
      const groupFor = enhancedGroupsFrom(used, atoms.map((a) => a.enhStereo));
      for (const a of atoms) {
        const stereo = a.enhStereo;
        if (!stereo || stereo.type === 'abs') continue;
        const group = groupFor(stereo.type, stereo.group ?? 1);
        if (group !== stereo.group) doc.updateAtom(a.id, { enhStereo: { ...stereo, group } });
      }
    }
  }

  /** A structure or scheme carried by a picture or tag, moved and sized as the picture now is. */
  private drawing(cdxml: string, boxTag: string | undefined, now: Rect, doc: Doc, source: 'tag' | 'svg' | 'emf', part: string, groups?: string): boolean {
    // (kept text is held to the cap packed data has)
    if (cdxml.length > MOST_UNPACKED) return false;
    // (`part`, the part it is kept in, may be named by any number of shapes, each of which makes the drawing again)
    if (this.again.damaged.has(part)) return false;
    if (!this.again.may(part, () => cdxml.length / 64)) { this.warnings.add(AGAIN_WARNING); return false; }
    let src: Doc, fileIds: Map<string, { kind: RefKind; id: number }>;
    try {
      ({ doc: src, fileIds } = readCdxml(cdxml));
    } catch {
      // (with no part known, another drawing may be the one asked for next)
      if (part) this.again.damaged.add(part);
      return false;
    }
    const was = (boxTag ?? '').split(' ').map(Number);
    let map = (p: Vec): Vec => p;
    // (where the drawing goes in: as `map` puts it, or, sized here first, only moved)
    let place = map;
    if (was.length === 4 && was.every(Number.isFinite)) {
      const [x1, y1, x2, y2] = was;
      const sx = (now.x2 - now.x1) / Math.max(1e-6, x2 - x1), sy = (now.y2 - now.y1) / Math.max(1e-6, y2 - y1);
      // resized in PowerPoint: keep the proportions, centred where the picture is
      const k = Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01 ? 1 : Math.min(sx, sy);
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, nx = (now.x1 + now.x2) / 2, ny = (now.y1 + now.y2) / 2;
      map = (p) => ({ x: nx + (p.x - cx) * k, y: ny + (p.y - cy) * k });
      place = map;
      // its labels, lines and text grow or shrink with it, as PowerPoint showed the picture, as a
      // ChemDraw object's do (placeChemdraw), with bonds or without (coordinators #230)
      // (a change of under 0.1 percent, which scalePasted leaves as it is, only moves it: coordinators #230 review)
      if (Math.abs(k - 1) >= 1e-3 && Number.isFinite(k) && k > 0) {
        scalePasted(src, src.style, k);
        place = (p) => ({ x: nx + p.x - cx * k, y: ny + p.y - cy * k });
      }
    }
    const from = doc.idMark;
    const merged = source === 'emf' ? this.mergeIndependentDrawing(doc, src, place) : mergeDrawing(doc, src, place);
    this.again.made(part, doc.idMark - from + cdxml.length / 64);
    // (a picture saved here from the slide: its elements have the ids its things had on the slide)
    if (source === 'tag') for (const [fid, { kind, id }] of fileIds) { const now = merged[kind].get(id); if (now !== undefined && /^\d+$/.test(fid)) this.saveId(kind, Number(fid), now); }
    // (a drawing saved here before its groups were kept in a tag keeps the numbers it has)
    if (groups !== undefined || source !== 'tag') drawingGroupsBack(doc, merged, groups, (k, id) => { const f = fileIds.get(String(id)); return f?.kind === k ? merged[k].get(f.id) : undefined; });
    this.drawn.push({ box: boxTag ?? '', map, from, to: doc.idMark });
    return true;
  }

  /** What was made from `mark` on, flipped and turned with its picture or group (poseNew), and where each drawing in it says its points went. */
  private poseDrawing(doc: Doc, mark: number, box: Rect & { rot: number; flipH: boolean; flipV: boolean }): void {
    poseNew(doc, mark, box, this.slideMeasure(doc));
    if (!box.flipH && !box.flipV && Math.abs(normDegrees(box.rot)) <= 1e-6) return;
    const c = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const rot = rotation(c, normDegrees(box.rot) * DEG);
    const posed = (p: Vec): Vec => {
      let q = p;
      if (box.flipH) q = mirrorX(c.x)(q);
      if (box.flipV) q = mirrorY(c.y)(q);
      return rot(q);
    };
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (d.from < mark) break;
      const before = d.map;
      d.map = (p) => posed(before(p));
    }
    for (const [id, e] of this.readEnds) if (id >= mark) { e.tail.at = posed(e.tail.at); e.head.at = posed(e.head.at); }
  }

  /** Each highlight picture's highlight: the highlighted atom (or bond) nearest where it was, in its structure. */
  private findHighlights(doc: Doc, targets: Map<number, AnimTarget>): void {
    for (const h of this.highlightPics) {
      const d = this.drawn.find((x) => x.box === h.box);
      if (!d) continue;
      const at = d.map({ x: h.x, y: h.y });
      let best: AnimTarget | null = null, far = Infinity;
      const near = (x: number, y: number, t: AnimTarget) => { const r = Math.hypot(x - at.x, y - at.y); if (r < far) { far = r; best = t; } };
      if (h.bond) {
        for (const b of doc.bonds.values()) {
          const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
          if (b.highlight && b.id >= d.from && b.id < d.to && p && q) near((p.x + q.x) / 2, (p.y + q.y) / 2, { kind: 'highlight', id: b.id, bond: true });
        }
      } else for (const a of doc.atoms.values()) if (a.highlight && a.id >= d.from && a.id < d.to) near(a.x, a.y, { kind: 'highlight', id: a.id });
      if (best) targets.set(h.spid, best);
    }
  }

  /**
   * The slide's objects stacked in the order PowerPoint stacks them: the order its shapes are
   * listed, back to front (things from one shape keep their own order among themselves). Left
   * to the usual layers when nothing that overlaps would come out the other way round.
   */
  private stackAsPlaced(doc: Doc): void {
    const placed = this.placed;
    // the innermost shape each came from (a group's members are listed after the group, so theirs is set last)
    const innermost = new Map<number, number>();
    for (const p of placed) for (let id = p.from; id < p.to; id++) innermost.set(id, p.seq);
    const seqOf = (id: number): number => this.tableSeq.get(id) ?? innermost.get(id) ?? Infinity;
    const rank = (it: StackItem) => minOf(it.ids.map(seqOf));
    const boxes = new Map<StackItem, Rect | null>();
    const box = (it: StackItem) => {
      if (!boxes.has(it)) boxes.set(it, roughBox(doc, it));
      return boxes.get(it)!;
    };
    stackAsRead(doc, rank, (a, b) => {
      const p = box(a), q = box(b);
      return !!p && !!q && p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2;
    });
  }

  // ---------------------------------------------------------------- shapes and text

  /** The layout's and master's matching placeholders, for a placeholder on a slide. */
  private inherited(layout: Part | null, ph: PhInfo): Element[] {
    const out: Element[] = [];
    const match = (tree: Element | null, byIdx: boolean) => kids(tree, 'sp').find((sp) => {
      const p = phOf(sp);
      if (!p) return false;
      // first by its idx alone (Two Content's two type-less placeholders, idx 1 and 2), then by its type
      if (byIdx) return ph.idx !== null && p.idx === ph.idx;
      return isTitle(ph.type) ? isTitle(p.type) : p.type === ph.type || (ph.type === 'subTitle' && p.type === 'body' && !byIdx) || (isBody(ph.type) && p.type === 'body' && !byIdx);
    });
    const l = match(layout?.tree ?? null, true) ?? match(layout?.tree ?? null, false);
    if (l) out.push(l);
    const lp = l ? phOf(l)! : ph;
    // (a picture placeholder takes after the master's own, by its idx or else the first, where the master has one with a place; else after its body)
    const pics = lp.type === 'pic' ? kids(this.styleMaster.tree, 'sp').filter((sp) => phOf(sp)?.type === 'pic' && placed(kid(sp, 'spPr', 'xfrm'))) : [];
    const m = pics.find((sp) => lp.idx !== null && phOf(sp)?.idx === lp.idx) ?? pics[0] ?? kids(this.styleMaster.tree, 'sp').find((sp) => {
      const p = phOf(sp);
      return !!p && (isTitle(lp.type) ? isTitle(p.type) : SKIP_PH.has(lp.type) ? p.type === lp.type : p.type === 'body');
    });
    if (m) out.push(m);
    return out;
  }

  /**
   * A box or oval with text typed into it (PowerPoint's default shape, filled or outlined, not a
   * text box): a design shape, so its text stays in it when saved again rather than becoming a
   * text box laid over a box (laptop bench pp-538).
   */
  private textInShape(sp: Element, spPr: Element | null): boolean {
    if (isOn(kid(sp, 'nvSpPr', 'cNvSpPr')?.getAttribute('txBox') ?? null) || !this.plain(sp).trim()) return false;
    const look = this.look(sp, spPr);
    return !!(look.fill || look.line);
  }

  /**
   * The box of a shape whose text comes in on its own (a placeholder, or a box holding only an equation): its fill and
   * outline as a shape without text, for the text to go in front of. Nothing where it shows neither.
   */
  private boxBehind(s: Part, layout: Part | null, sp: Element, t: Xf, doc: Doc): void {
    const ph = phOf(sp);
    const own = kid(sp, 'spPr');
    const whole = ph ? wholeBox(sp, this.inherited(layout, ph)) : own && { spPr: own.cloneNode(true) as Element, style: kid(sp, 'style') };
    if (!whole) return;
    const alone = sp.cloneNode(false) as Element;
    const nv = kid(sp, 'nvSpPr')?.cloneNode(true) as Element | undefined;
    // (not a placeholder any more, and with none of what was saved here for its text)
    kid(nv, 'nvPr')?.replaceChildren();
    if (nv) alone.appendChild(nv);
    alone.appendChild(whole.spPr);
    if (whole.style) alone.appendChild(whole.style.cloneNode(true));
    const look = this.look(alone, whole.spPr);
    if (!look.fill && !look.line && !kid(whole.spPr, 'blipFill')) return;
    // (the equations' room is in the text, not in this box)
    const math = this.inlineMath;
    this.inlineMath = null;
    const mark = doc.idMark;
    this.shape(s, null, alone, !ph || placeOn(sp, this.inherited(layout, ph)).own ? t : IDENTITY, doc);
    this.inlineMath = math;
    // (noted beside the text for the shape's animations, which are of both: see boxTiming)
    const spid = Number(kid(sp, 'nvSpPr', 'cNvPr')?.getAttribute('id'));
    if (!this.spidTargets || !Number.isFinite(spid)) return;
    for (let id = mark; id < doc.idMark; id++) if (doc.shapes.has(id)) { this.spidTargets.set(boxSpid(spid), { kind: 'shape', id }); return; }
  }

  /** The slides whose timing has been through boxTiming (once each: a slide read in part is read again). */
  private boxTimed = new WeakSet<Element>();
  /**
   * The effects in a slide's timing on shapes that came in as a box and what is in front of it (boxBehind), written out for
   * both: an effect on the whole shape moves the box With the text, one on the shape's background alone (ECMA-376
   * Part 1, 19.5, p:bg) or its fill or line color moves the box only, and one on its text (p:txEl, or its text's color)
   * leaves the box where it is.
   */
  private boxTiming(root: Element, targets: Map<number, AnimTarget>): void {
    if (this.boxTimed.has(root)) return;
    this.boxTimed.add(root);
    const timing = kid(root, 'timing');
    for (const tn of timing ? Array.from(timing.getElementsByTagNameNS(NS.p, 'cTn')) : []) {
      if (!/^(entr|exit|emph|path)$/.test(tn.getAttribute('presetClass') ?? '')) continue;
      const tgts = Array.from(tn.getElementsByTagNameNS(NS.p, 'spTgt'));
      const spid = Number(tgts[0]?.getAttribute('spid'));
      if (!Number.isFinite(spid) || !targets.has(boxSpid(spid))) continue;
      const toBox = (el: Element) => {
        el.setAttribute('spid', String(boxSpid(spid)));
        el.replaceChildren();
      };
      const mine = (el: Element) => Number(el.getAttribute('spid')) === spid;
      const changes = tn.getAttribute('presetClass') === 'emph' ? Array.from(tn.getElementsByTagNameNS(NS.p, 'attrName')).map((a) => a.textContent ?? '') : [];
      if (kid(tgts[0], 'txEl') || changes.includes('style.color')) continue;
      if (kid(tgts[0], 'bg') || changes.some((a) => /^(fill|stroke)/.test(a))) { tgts.filter(mine).forEach(toBox); continue; }
      const eff = tn.parentElement;
      if (eff?.localName !== 'par' || !eff.parentNode) continue;
      const copy = eff.cloneNode(true) as Element;
      kid(copy, 'cTn')?.setAttribute('nodeType', 'withEffect');
      Array.from(copy.getElementsByTagNameNS(NS.p, 'spTgt')).filter(mine).forEach(toBox);
      eff.parentNode.insertBefore(copy, eff.nextSibling);
    }
  }

  /** Notes what a shape's animations are of, where that isn't the first thing it became (see element). */
  private animates(sp: Element, target: AnimTarget): void {
    const spid = Number(kid(sp, 'nvSpPr', 'cNvPr')?.getAttribute('id'));
    if (this.spidTargets && Number.isFinite(spid) && !this.spidTargets.has(spid)) this.spidTargets.set(spid, target);
  }

  private shape(s: Part, layout: Part | null, sp: Element, t: Xf, doc: Doc): void {
    const ph = phOf(sp);
    if (ph && SKIP_PH.has(ph.type)) return; // slide numbers, footers and dates come from the master
    // an empty picture placeholder isn't text (it is saved again with its layout's picture placeholders)
    // (one with a picture fill has none kept: said, as for another placeholder below)
    if (ph?.type === 'pic' && !this.plain(sp).trim()) {
      if (shownFill(kid(sp, 'spPr'), this.inherited(layout, ph))?.localName === 'blipFill') this.warnings.add(PH_PIC_FILL_WARNING);
      return;
    }
    // reference lines saved here are made again from the references
    if (!ph && this.tagsOf(s.path, kid(sp, 'nvSpPr', 'nvPr'))[TAG.refLines]) return;
    const from = ph ? this.inherited(layout, ph) : [];
    // (a text direction this program cannot show, in a shape as well as a text box: said once,
    // rather than the text running across with no word about it)
    const stacked = [sp, ...from].map((e) => kid(e, 'txBody', 'bodyPr')?.getAttribute('vert')).find((v) => v);
    if (stacked && STACKED_VERTS.has(stacked) && this.plain(sp).trim()) this.warnings.add(STACKED_WARNING);
    const spPr = kid(sp, 'spPr');
    const { xfrm, own: here } = placeOn(sp, from);
    const box = boxOf(xfrm, here ? t : IDENTITY, () => this.warnings.add(BOX_WARNING));
    if (!box) return;
    const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? (kid(spPr, 'custGeom') ? 'cust' : 'rect');
    if (!ph && LINE_PRST.test(prst)) { this.line(sp, spPr, t, doc); return; }
    if (!ph) {
      // a design shape saved here, or a PowerPoint shape that is one (in designs, boxes and ovals too)
      const ownTags = this.tagsOf(s.path, kid(sp, 'nvSpPr', 'nvPr'));
      const geoTag = ownTags[TAG.geo];
      // (a box or oval saved here with a shaded or see-through fill, as written here, is ours, read
      // from its tag below, not a design shape; one given a picture fill or effects in PowerPoint is one)
      // (so is one with a see-through outline of its fill's own color, made in PowerPoint: a filled box draws an outline here only in
      // another color, so in one saved here too it is PowerPoint's; not a text box, which stays one)
      // (with a plain fill: a gradient's last color is not all of it, and its outline is drawn here too)
      // (a gradient's first color is the box's own here, which it draws no outline in, see-through or not: one in it given to a box
      // saved here is PowerPoint's too, where its look is no longer the one saved)
      const ownGrad = ownTags[TAG.shape] && kid(spPr, 'ln', 'solidFill') && kid(spPr, 'gradFill') && lookChanged(ownTags[TAG.shape], spPr) ? this.gradient(spPr) : null;
      const gradLine = !!ownGrad?.fillColor && ownGrad.fillColor.toLowerCase() === this.color(kid(spPr, 'ln', 'solidFill'))?.toLowerCase();
      const seen = !(ownTags[TAG.shape] && !kid(spPr, 'solidFill')) && !ownTags[TAG.text] && !ownTags[TAG.tablePart] && !isOn(kid(sp, 'nvSpPr', 'cNvSpPr')?.getAttribute('txBox') ?? null) && fillClear(kid(spPr, 'ln')) > 0 ? this.look(sp, spPr) : null;
      const seeLine = gradLine || !!seen?.fill && seen.fill.toLowerCase() === seen.line?.toLowerCase();
      const fancy = seeLine || fancyFill(spPr) && !(ownTags[TAG.shape] && !kid(spPr, 'blipFill') && !kid(spPr, 'sp3d', 'bevelT') && kids(effectsIn(spPr)).every((k) => k.localName === 'outerShdw'));
      // (in a design, not a text box, a table's title or footnotes, or a box of ours saved here, which
      // are read as what they are below: #702)
      const designGeo = this.design && !ownTags[TAG.text] && !ownTags[TAG.tablePart] && !(ownTags[TAG.shape] && !fancy);
      // (a box or oval made in PowerPoint with an action on a click, used as a button: a design
      // shape, which keeps its action and has Action Settings here; a plain box's is read with its tag. Not
      // a text box, nor a text box, table title or footnotes saved here: they stay what they are,
      // as for designGeo above)
      const clicked = !ownTags[TAG.shape] && !ownTags[TAG.text] && !ownTags[TAG.tablePart] &&
        !isOn(kid(sp, 'nvSpPr', 'cNvSpPr')?.getAttribute('txBox') ?? null) && !!this.hlinkOf(kid(sp, 'nvSpPr', 'cNvPr', 'hlinkClick'));
      if (geoTag || (GEO_BY_PRST.has(prst) && (designGeo || !PLAIN_PRST.has(prst) || fancy || clicked || this.textInShape(sp, spPr)))) {
        if (this.geoShape(sp, spPr, prst, box, geoTag, doc, s.path)) { if (this.inlineMath) this.inlineMath.across = true; return; }
      }
    }
    // (design shapes are mirrored as PowerPoint flips them; what else comes in here isn't: said so,
    // unless it comes in as a plain box, which looks the same either way: a snipped box's corner isn't drawn)
    if ((box.flipH || box.flipV) && !FLIP_SAME.has(prst) && !PLAIN_PRST.has(prst)) this.warnings.add(FLIP_WARNING);
    const hasText = !!this.plain(sp).trim();
    const before = doc.idMark;
    let boxed = false;
    if (!ph && !hasText && this.ourShape(s.path, sp, spPr, { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2, ...turn(box) }, doc)) return;
    // (a placeholder keeps no picture fill: said, as for a shape, also for one it has from its layout or master)
    if (ph && shownFill(spPr, from)?.localName === 'blipFill') this.warnings.add(PH_PIC_FILL_WARNING);
    if (!ph) {
      const look = this.look(sp, spPr);
      // (a picture fill that is not kept above: the shape comes in without it, as a pattern comes in as a color, and that is said)
      if (kid(spPr, 'blipFill') && !kid(spPr, 'noFill')) this.warnings.add(PIC_FILL_WARNING);
      if (look.fill || look.line) {
        if (!['rect', 'roundRect', 'ellipse', 'snip1Rect', 'flowChartProcess', 'flowChartAlternateProcess'].includes(prst)) this.warnings.add('Some PowerPoint shapes came in as boxes.');
        const sh: Omit<Shape, 'id'> = {
          kind: prst === 'ellipse' ? 'oval' : 'rect', x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2,
          color: look.fill ?? look.line ?? '#000000', ...turn(box), ppt: true,
        };
        if (look.fill) sh.filled = true;
        if (look.fill && look.shaded) { sh.fill = 'shaded'; if (gradFades(spPr)) this.warnings.add(FADE_WARNING); }
        // a filled shape with an outline of another colour keeps both
        if (look.fill && look.line && look.line.toLowerCase() !== look.fill.toLowerCase()) { sh.color = look.line; sh.fillColor = look.fill; }
        // (a dashed outline whenever one is drawn: round no fill, or round a fill of its own color)
        if (look.dashed && (!look.fill || sh.fillColor)) { if (look.dotted) sh.dotted = true; else sh.dashed = true; }
        if (!look.fill && look.width > 1.75 * doc.style.lineWidth) sh.bold = true;
        // (the outline's width as the file has it, where it isn't the drawing's or its bold one)
        if (look.line && (!look.fill || sh.fillColor)) {
          const plain = sh.bold ? 2.5 * doc.style.lineWidth : doc.style.lineWidth;
          if (Math.abs(look.width - plain) > 0.01) sh.lineWidth = +look.width.toFixed(2);
          if (look.lineClear) sh.lineTransparency = look.lineClear;
        }
        if (prst === 'roundRect') {
          sh.rounded = true;
          sh.radius = roundRadius(spPr, box);
        }
        doc.addShape(sh);
        boxed = true;
      }
      if (!hasText) return;
    }
    const tags = this.tagsOf(s.path, kid(sp, 'nvSpPr', 'nvPr'));
    // text running down or up: read as text in the box the other way round, turned a quarter more
    // (a placeholder's own, or its layout's: 19.3.1.36 ph)
    const own = kid(sp, 'txBody', 'bodyPr')?.getAttribute('vert');
    const vert = [sp, ...(ph ? from : [])].map((e) => kid(e, 'txBody', 'bodyPr')?.getAttribute('vert')).find((v) => v);
    const quarter = ROTATED_VERTS.has(vert ?? '') ? 90 : vert === 'vert270' ? -90 : 0;
    const tbox = quarter ? { ...box, ...swapBox(box), rot: box.rot + quarter } : box;
    const ours = this.ourText(tags[TAG.text], sp, tbox, ph, from);
    // (as this program saved it: not one PowerPoint changed, whose text is read as PowerPoint has it)
    const asSaved = !!ours && this.savedCaptions.has(ours);
    let c = ours ?? turned(this.text(sp, tbox, ph, from), tbox);
    if (c && quarter) c = { ...c, dir: quarter > 0 ? 'vert' : 'vert270' };
    // (a direction the slide itself gives a placeholder is its own, not its layout's: it keeps it through a change of layout)
    if (c && ph && own) c = { ...c, ownDir: true };
    // a text box or placeholder of PowerPoint's: its frame as the file had it (size, place, anchor
    // and margins), kept while it isn't resized here (a placeholder placed by its layout has none of
    // its own, and one that comes back as this program saved it keeps the frame in its tag)
    if (c && !c.pbox && (!ph || !asSaved)) c = { ...c, pbox: keptFrame(sp, c, t) ?? undefined };
    if (c && !c.pbox) delete c.pbox;
    // a table's title or footnotes, saved here as a text box beside it
    const part = (() => {
      try { return tags[TAG.tablePart] ? JSON.parse(tags[TAG.tablePart]) as { key: string; part: 'title' | 'notes' } : null; } catch { return null; }
    })();
    if (c && part && (part.part === 'title' || part.part === 'notes')) {
      const got = this.tableParts.get(String(part.key)) ?? { title: [], notes: [] };
      got[part.part].push(c);
      this.tableParts.set(String(part.key), got);
      return;
    }
    if (c) {
      // a placeholder's fill and outline, behind its text (one saved here has none, and its box is a shape of its own:
      // only what PowerPoint has given it since)
      if (ph && (!tags[TAG.text] || kids(spPr).some((k) => FILL_KINDS.has(k.localName) || k.localName === 'ln'))) this.boxBehind(s, layout, sp, t, doc);
      const made = doc.addCaption(c);
      if (ph) this.animates(sp, { kind: 'caption', id: made.id });
      // (a shape that came in as a box and its text: one group, so they move together)
      if (boxed) groupNew(doc, before);
      const sid = (() => { try { return tags[TAG.text] ? (JSON.parse(tags[TAG.text]) as { sid?: unknown }).sid : undefined; } catch { return undefined; } })();
      if (typeof sid === 'number') this.saveId('c', sid, made.id);
    }
  }

  /**
   * A design shape: as saved here (moved and sized as it now is, with PowerPoint's text if that
   * was changed there), or made from a PowerPoint shape of the same kind.
   */
  /** The design shapes read on this slide: their number when saved → their number now (for connectors). */
  private geoIds = new Map<number, number>();
  /** Those a number was saved for that PowerPoint has more than once now (copies made there, with the tags), all of them. */
  private geoCopies = new Map<number, number[]>();
  /** Of the numbers whose tags give the element's own number too: whether the element with it is on the slide still (else only copies of it are). */
  private geoOriginals = new Map<number, boolean>();
  /** Notes what the shape saved with this number became; the first of PowerPoint's copies is it, or the one that is no copy (`own`: undefined where the file doesn't say). */
  private geoIs(sid: number, id: number, own?: boolean): void {
    if (own !== undefined) this.geoOriginals.set(sid, own || !!this.geoOriginals.get(sid));
    const first = this.geoIds.get(sid);
    if (first === undefined) { this.geoIds.set(sid, id); return; }
    const all = this.geoCopies.get(first) ?? [first];
    all.push(id);
    if (own) { this.geoCopies.delete(first); this.geoIds.set(sid, id); }
    this.geoCopies.set(own ? id : first, all);
  }
  /**
   * What each thing saved here became on this slide, by kind: its id when saved (in its tag, or as
   * its element's id in its picture's drawing) → its id now. The slide's references (TAG.links)
   * are joined up again through it.
   */
  private savedIds: Record<RefKind, Map<number, number>> = { a: new Map(), b: new Map(), c: new Map(), r: new Map(), s: new Map() };
  /** What TAG.ownHidden names, by the ids the things have now. */
  private ownHidden(tag: string | undefined): OwnHidden {
    let saved: Record<string, unknown> | null = null;
    try { saved = tag ? JSON.parse(tag) : null; } catch { /* a damaged tag says nothing */ }
    const now = (k: keyof OwnHidden) => new Set((Array.isArray(saved?.[k]) ? saved[k] as unknown[] : []).flatMap((x) => (typeof x === 'number' ? this.savedIds[k].get(x) ?? [] : [])));
    return { a: now('a'), c: now('c'), r: now('r') };
  }

  /**
   * Notes what a thing saved here became. The first one read keeps it: a copy made in PowerPoint
   * (Duplicate) carries the same tag, and is not what the slide's links name. (`own`: this one is known to be no copy.)
   */
  private saveId(kind: RefKind, sid: number, id: number, own?: boolean): void {
    if (own || !this.savedIds[kind].has(sid)) this.savedIds[kind].set(sid, id);
  }
  /** The ends of the connectors saved here, where PowerPoint has them. */
  private readEnds = new Map<number, ReadEnds>();
  /** The groups flipped in PowerPoint, with the ids of what each holds. */
  private flippedGroups: FlippedGroup[] = [];
  /** Reading a zoom PowerPoint made: whether the show comes back from it (null: not a zoom). */
  private zoomBack: boolean | null = null;
  /** Reading a Summary Zoom PowerPoint made. */
  private zoomSummary = false;

  /** A connector saved here: the arrow, stuck to the same shapes, where PowerPoint now has it. */
  private ourConnector(s: Part, el: Element, t: Xf, doc: Doc): boolean {
    const tag = this.tagsOf(s.path, kid(el, el.localName === 'sp' ? 'nvSpPr' : 'nvCxnSpPr', 'nvPr'))[TAG.connector];
    if (!tag) return false;
    let saved: { a?: Omit<Arrow, 'id'>; pr?: unknown; turns?: unknown } | null;
    try { saved = JSON.parse(tag); } catch { return false; }
    const a = saved?.a && typeof saved.a === 'object' ? storedFields('arrows', saved.a) as Omit<Arrow, 'id'> : undefined;
    if (!a || !a.tail || !a.head) return false;
    const arrow: Omit<Arrow, 'id'> = { ...a };
    // (as for a design shape's: an id in the tag is not the arrow's id here)
    delete (arrow as { id?: number }).id;
    // (and its name and Hide as PowerPoint now has them)
    paneNow(arrow, el);
    // its line recoloured, made thicker or dashed in PowerPoint (in files with a print of the line
    // as written: native-print.ts): PowerPoint's colour, width and dashes
    const spPr = kid(el, 'spPr');
    if (typeof saved?.pr === 'string' && saved.pr !== spPrPrint(spPr, 'look')) {
      const look = this.look(el, spPr);
      if (look.line && look.line.toLowerCase() !== '#000000') arrow.color = look.line; else delete arrow.color;
      if (look.dashed || look.dotted) arrow.line = 'dashed';
      else if (arrow.line === 'dashed') arrow.line = 'solid';
      // (a bold one is written 2.5 times its width, pptx-write connectorSpPr: PowerPoint's width is
      // read back as the width that writes it, so a second save doesn't make it 2.5 times wider again)
      const width = arrow.line === 'bold' ? look.width / 2.5 : look.width;
      if (Math.abs(width - doc.style.lineWidth) > 0.05) arrow.lineWidth = +width.toFixed(2); else delete arrow.lineWidth;
      // its arrowheads, where one was put on, taken off or made another kind (a:headEnd is at the line's start); a half head
      // or a hollow one, written as a triangle, stays as saved while it is still one
      const ln = kid(spPr, 'ln');
      const typeAt = (n: string) => kid(ln, n)?.getAttribute('type') || 'none';
      const ends = [['tailStyle', typeAt('headEnd')], ['headStyle', typeAt('tailEnd')]] as const;
      for (const [k, type] of ends) if ((type === 'none') !== (a[k] === 'none')) arrow[k] = type === 'none' ? 'none' : 'full';
      const shown = ends.map(([, type]) => type).filter((type) => type !== 'none');
      if (shown.length && shown.every((type) => (type === 'arrow') !== (a.headType === 'angle'))) arrow.headType = shown[0] === 'arrow' ? 'angle' : 'solid';
    } else {
      const now = this.themeColor(kid(spPr, 'ln', 'solidFill'));
      if (now && now !== (arrow.color ?? '#000000').toLowerCase()) { if (now === '#000000') delete arrow.color; else arrow.color = now; }
    }
    // a straight one moved in PowerPoint goes where it is now
    const box = boxOf(kid(kid(el, 'spPr'), 'xfrm'), t);
    // (turned in PowerPoint: about its box's middle, as ECMA-376 Part 1, 20.1.7.6 xfrm has it; #968)
    const turned = (p: Vec): Vec => (box && box.rot ? turnAbout(p, { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }, box.rot) : p);
    if (box && a.sweep && !a.elbow) {
      // a curved one: its ends go where the curve's box now is (flipped there too)
      const was = pointsBox(arrowPoints(a, 32));
      const at = (p: { x: number; y: number }) => {
        const u = was.x2 > was.x1 ? (p.x - was.x1) / (was.x2 - was.x1) : 0, v = was.y2 > was.y1 ? (p.y - was.y1) / (was.y2 - was.y1) : 0;
        return turned({ x: box.x1 + (box.flipH ? 1 - u : u) * (box.x2 - box.x1), y: box.y1 + (box.flipV ? 1 - v : v) * (box.y2 - box.y1) });
      };
      arrow.tail = at(a.tail);
      arrow.head = at(a.head);
      // (mirrored by one flip, it bends the other way round from its tail to its head; two flips are a half turn)
      if (!!box.flipH !== !!box.flipV) arrow.sweep = -a.sweep;
    } else if (box && !a.elbow) {
      arrow.tail = turned({ x: box.flipH ? box.x2 : box.x1, y: box.flipV ? box.y2 : box.y1 });
      arrow.head = turned({ x: box.flipH ? box.x1 : box.x2, y: box.flipV ? box.y1 : box.y2 });
    } else if (box && a.elbow) {
      // an elbow moved, resized, flipped or turned in PowerPoint: its ends taken through the
      // change of its frame from the frame as written (pptx-write's connector: a bent connector's,
      // turned a quarter when it sets off up or down and flipped to run from top left to bottom
      // right, or the route's box). A point is the frame's middle plus its place in the frame,
      // flipped, then turned about the middle (ECMA-376 Part 1, 20.1.7.6 xfrm); coordinators #231
      // (routed by its shapes' turns as written, not as they are now; a file from before those were kept has it routed as if they were upright)
      const turns = Array.isArray(saved?.turns) ? saved.turns : [];
      const turnWas = (k: number): number => (typeof turns[k] === 'number' ? turns[k] : 0);
      const route = elbowRoute(a, (id) => turnWas(id === a.from?.shape ? 0 : 1));
      const bent = bentConnector(route);
      const rb = pointsBox(route);
      const old = (bent ? boxOf(fragment(bent.frame), IDENTITY) : null) ?? { x1: rb.x1, y1: rb.y1, x2: rb.x2, y2: rb.y2, rot: 0, flipH: false, flipV: false };
      const k = (now: number, then: number) => (then > 0.01 && now > 0.01 ? now / then : 1);
      const su = k(box.x2 - box.x1, old.x2 - old.x1), sv = k(box.y2 - box.y1, old.y2 - old.y1);
      const c0 = { x: (old.x1 + old.x2) / 2, y: (old.y1 + old.y2) / 2 }, c1 = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
      const changed = Math.hypot(c1.x - c0.x, c1.y - c0.y) > 0.01 || Math.abs((box.x2 - box.x1) - (old.x2 - old.x1)) > 0.01 || Math.abs((box.y2 - box.y1) - (old.y2 - old.y1)) > 0.01 ||
        box.flipH !== old.flipH || box.flipV !== old.flipV || Math.abs(normDegrees(box.rot - old.rot)) > 0.01;
      if (changed) {
        const at = (p: Vec): Vec => {
          // into the old frame's own unflipped, unturned place, stretched, then out through the new frame
          const u = turnAbout(p, c0, -old.rot);
          let x = u.x - c0.x, y = u.y - c0.y;
          if (old.flipH) x = -x;
          if (old.flipV) y = -y;
          x *= su; y *= sv;
          if (box.flipH) x = -x;
          if (box.flipV) y = -y;
          return turnAbout({ x: c1.x + x, y: c1.y + y }, c1, box.rot);
        };
        arrow.tail = at(a.tail);
        arrow.head = at(a.head);
      }
    }
    arrow.from = gluedTo(a.from, this.geoIds);
    arrow.to = gluedTo(a.to, this.geoIds);
    if (!arrow.from) delete arrow.from;
    if (!arrow.to) delete arrow.to;
    const r = doc.addArrow(arrow);
    if (typeof (saved as { sid?: unknown }).sid === 'number') this.saveId('r', (saved as { sid: number }).sid, r.id, isOwn(el, saved));
    const far = (p: Vec, q: Vec) => Math.hypot(p.x - q.x, p.y - q.y) > 1;
    // (put on their shapes' connection points once the whole slide is read, with every copy PowerPoint made: gluedEnds)
    // (PowerPoint takes stCxn or endCxn off an end whose shape is deleted, or whose connector is pasted on another slide)
    const cxn = kid(el, 'nvCxnSpPr', 'cNvCxnSpPr');
    const joined = (saved as { joined?: unknown }).joined;
    const loose = (end: number) => el.localName === 'cxnSp' && !kid(cxn, end ? 'endCxn' : 'stCxn') && (Array.isArray(joined) ? joined[end] === true : undefined);
    this.readEnds.set(r.id, {
      // (a curved arrow is no connector there, which PowerPoint would take off a shape that is deleted: told by the shape's number, where PowerPoint kept those)
      drawn: el.localName === 'sp' && !!isOwn(el, saved),
      tail: { at: { x: r.tail.x, y: r.tail.y }, moved: far(r.tail, a.tail), loose: loose(0), glue: a.from },
      head: { at: { x: r.head.x, y: r.head.y }, moved: far(r.head, a.head), loose: loose(1), glue: a.to },
    });
    return true;
  }

  private geoShape(sp: Element, spPr: Element | null, prst: string, box: Rect & { rot: number; flipH: boolean; flipV: boolean }, tag: string | undefined, doc: Doc, from: string): boolean {
    let saved: { s: Partial<Shape>; plain: string; sid?: unknown; pr?: { g?: unknown; l?: unknown; t?: unknown } } | null = null;
    try { saved = tag ? JSON.parse(tag) : null; } catch { saved = null; }
    // (only what is sound of it, each field checked as a pasted shape's)
    if (saved?.s && typeof saved.s === 'object') saved.s = storedFields('shapes', saved.s);
    const where = { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2, rot: turn(box).rot };
    const now = this.plainAs(sp, saved?.plain);
    const theirText = () => {
      if (!now.trim()) return undefined;
      const c = this.text(sp, box, null, []);
      return c ? { runs: c.runs, ...(c.paras ? { paras: c.paras } : {}) } : undefined;
    };
    // where PowerPoint puts the text in the shape: across (centred unless set) and up and down
    const theirAlign = (): Pick<Shape, 'textAlign' | 'textValign' | 'textDir'> => {
      const out: Pick<Shape, 'textAlign' | 'textValign' | 'textDir'> = {};
      // (the direction the file's text runs, kept for writing back: this program shows a shape's text across)
      const vert = kid(sp, 'txBody', 'bodyPr')?.getAttribute('vert');
      if (vert && vert !== 'horz' && TEXT_VERTS.includes(vert)) out.textDir = vert;
      // (a shape shows its text across whichever direction the file gave it: the stacked ones are said above, the turned ones here)
      if (out.textDir && !STACKED_VERTS.has(out.textDir)) this.warnings.add(TURNED_SHAPE_WARNING);
      const c = this.text(sp, box, null, []);
      if (c?.justify && c.justify !== 'center') out.textAlign = c.justify;
      const anchor = kid(sp, 'txBody', 'bodyPr')?.getAttribute('anchor');
      if (!anchor || anchor === 't') out.textValign = 'top';
      else if (anchor === 'b') out.textValign = 'bottom';
      return out;
    };
    // a picture fill's picture is in the file, not the tag
    const blip = kid(spPr, 'blipFill');
    const pic = blip ? this.blipImage(from, blip) : null;
    // (a picture fill whose picture cannot be read: the shape comes in without it, and that is said)
    if (blip && !pic && !kid(spPr, 'noFill')) this.warnings.add(PIC_FILL_WARNING);
    const picFill = (was?: Shape['picFill']): Shape['picFill'] | undefined => {
      if (!pic) return undefined;
      const amt = kid(blip, 'blip', 'alphaModFix')?.getAttribute('amt');
      const transparency = was?.transparency ?? (amt ? +(1 - dmlFraction(amt, 1)).toFixed(3) : 0);
      return { src: pic.src, px: pic.px, ...(transparency ? { transparency } : {}) };
    };
    // PowerPoint's own shape, from its markup (as `outline` when PowerPoint's isn't one of ours)
    const native = (outline?: string): Omit<Shape, 'id'> | null => {
      const geo = GEO_BY_PRST.get(prst) ?? outline;
      if (!geo) return null;
      const look = this.look(sp, spPr);
      const sh: Omit<Shape, 'id'> = { kind: 'geo', geo, ...where, ...flips(box), color: look.line ?? look.fill ?? '#000000' };
      // its adjust values (corner size, head length...), kept to write back while it is the same preset
      // (as many and as long as the writer writes them back: the same reading as a picture's shape, readAdjustGd)
      const gd = readAdjustGd(kid(spPr, 'prstGeom'));
      if (gd) sh.adjust = { prst, gd };
      // an action button, or any shape with an action on a click
      const click = this.hlinkOf(kid(sp, 'nvSpPr', 'cNvPr', 'hlinkClick'));
      if (click) sh.link = click;
      if (look.fill) { sh.filled = true; sh.fillColor = look.fill; }
      const clear = look.fill ? fillClear(spPr) || gradClear(spPr) : 0;
      if (clear) sh.transparency = clear;
      const grad = this.gradient(spPr);
      if (grad) Object.assign(sh, grad, { fillColor: grad.fillColor ?? sh.fillColor });
      else if (look.shaded) sh.fill = 'shaded';
      const pf = picFill();
      if (pf) sh.picFill = pf;
      Object.assign(sh, this.effects(spPr));
      sh.lineWidth = look.line ? +look.width.toFixed(2) : 0;
      if (look.line && look.lineClear) sh.lineTransparency = look.lineClear;
      if (look.dashed) sh.dashed = true;
      if (look.dotted) sh.dotted = true;
      const t = theirText();
      if (t) {
        sh.text = t;
        Object.assign(sh, theirAlign());
      }
      return sh;
    };
    // a shape saved here, as saved, with what PowerPoint has changed (when the file has prints of
    // it as written: see native-print.ts) taken from PowerPoint
    if (saved?.s && saved.s.kind === 'geo') {
      const pr = saved.pr && typeof saved.pr === 'object' ? saved.pr : null;
      const sid = saved.sid;
      // changed to another shape in PowerPoint (Change Shape): PowerPoint's shape (a shape not in
      // the library: read as PowerPoint's shapes are, with a warning)
      const reshaped = typeof pr?.g === 'string' && pr.g !== spPrPrint(spPr, 'geom');
      const theirGeom = reshaped ? native() : null;
      if (reshaped && !theirGeom) return false;
      // (the same shape with a handle dragged there: the saved shape, with PowerPoint's adjust values)
      const dragged = !!theirGeom && theirGeom.geo === saved.s.geo;
      let sh: Omit<Shape, 'id'> | null = dragged ? null : theirGeom;
      if (!sh) {
        sh = { ...saved.s, ...where, kind: 'geo' } as Omit<Shape, 'id'>;
        // (the writer leaves the shape's id out of its tag; one found there is not taken: it would be the shape's id here, which a second shape or a temporary one may have)
        delete (sh as { id?: number }).id;
        // (its name and Hide as PowerPoint now has them: unhidden or renamed there stays so)
        paneNow(sh, sp);
        // (what it names, its ring, pin or frame, only as a list or object of ids: a damaged tag's is left off, never drawn from)
        const named = sh as Record<string, unknown>;
        for (const f of REF_FIELDS.s) {
          if (named[f] === undefined) continue;
          const v = wellFormedField('s', f, named[f]) ? remapField('s', f, named[f], (_k, x) => x, false) : undefined;
          if (v === undefined) delete named[f]; else named[f] = v;
        }
        if (sh.orb) { const orb = soundOrbital(sh.orb); if (orb) sh.orb = orb; else delete sh.orb; }
        // (what an energy diagram's pathways are measured from, only where it is energies)
        if (sh.energy) sh.energy = soundEnergyZeros(sh.energy);
        // (flipped as PowerPoint has it now)
        delete sh.flipH;
        delete sh.flipV;
        Object.assign(sh, flips(box));
        if (dragged) { if (theirGeom!.adjust) sh.adjust = theirGeom!.adjust; else delete sh.adjust; }
        // its fill, outline or effects changed in PowerPoint: PowerPoint's look, the rest as saved
        const theirs = typeof pr?.l === 'string' && pr.l !== spPrPrint(spPr, 'look', kid(sp, 'style')) ? native(saved.s.geo) : null;
        if (theirs && isInk(sh)) {
          // ink is written as a line: its color, thickness and transparency are the line's there (a
          // line with none keeps the ink as it was)
          const l = this.look(sp, spPr), ln = kid(spPr, 'ln');
          if (l.line) {
            sh.color = sh.fillColor = l.line;
            const clear = fillClear(ln);
            if (clear) sh.transparency = clear; else delete sh.transparency;
            if (ln?.getAttribute('w')) Object.assign(sh, inkWidthPatch(sh as Shape, l.width));
          }
        } else if (theirs) {
          const out = sh as Record<string, unknown>, from = theirs as Record<string, unknown>;
          for (const k of GEO_LOOK_KEYS) { delete out[k]; if (from[k] !== undefined) out[k] = from[k]; }
        } else this.themedLook(sh, spPr);
        const pf = picFill(sh.picFill);
        if (pf) sh.picFill = pf; else delete sh.picFill;
        if (now !== saved.plain || (typeof pr?.t === 'string' && pr.t !== textPrint(kid(sp, 'txBody')))) {
          const t = theirText();
          if (t) sh.text = t; else delete sh.text;
          // (and where it sits, which may be all that was changed there: coordinators #231)
          delete sh.textAlign;
          delete sh.textValign;
          delete sh.textDir;
          if (t) Object.assign(sh, theirAlign());
        } else if (sh.text && Array.isArray(sh.text.runs)) {
          // (its words and their look unchanged: links added, changed or taken away in PowerPoint
          // still come from PowerPoint, as a caption's do; a link alone isn't in the text's print)
          sh.text = { ...sh.text, runs: this.relink(sh.text.runs, sp, now) };
          // (and its words' theme colors, where other ones have been chosen there)
          const theme = this.themeColorsNow(kid(sp, 'txBody'), sh.text.runs, '#000000'), moved = theme && this.recoloredRuns(sh.text.runs, theirText()?.runs, '#000000', theme);
          if (moved) sh.text.runs = moved;
        }
        // its link taken away or changed in PowerPoint (or to a slide deleted there), unless PowerPoint has no place for it
        this.ownClick(sh, kid(sp, 'nvSpPr', 'cNvPr'), !!pr);
      }
      const made = doc.addShape(sh);
      if (typeof sid === 'number') this.thingIs(sid, made.id, isOwn(sp, saved));
      return true;
    }
    const sh = native();
    if (!sh) return false;
    // (a box saved here that PowerPoint made one of its own: its place in Format ▸ Order and its number for what points at it stay)
    let box0: { s?: Record<string, unknown>; sid?: unknown } | null = null;
    try { box0 = JSON.parse(this.tagsOf(from, kid(sp, 'nvSpPr', 'nvPr'))[TAG.shape] ?? 'null'); } catch { /* a damaged tag says nothing */ }
    // (and its place in the Selection Pane, its group and its lock)
    if (box0?.s && typeof box0.s === 'object') {
      const { stack, z, grp, grpName, locked } = plainShapeFields(box0.s);
      Object.assign(sh, { ...(stack !== undefined ? { stack } : {}), ...(z !== undefined ? { z } : {}), ...(grp !== undefined ? { grp } : {}), ...(grpName !== undefined ? { grpName } : {}), ...(locked ? { locked } : {}) });
    }
    const made = doc.addShape(sh);
    if (typeof box0?.sid === 'number') this.thingIs(box0.sid, made.id, isOwn(sp, box0));
    return true;
  }

  /**
   * A box, oval or line saved here (pptx-write plainShape): as saved, where PowerPoint now has it,
   * with PowerPoint's colours, fill and outline when its look was changed there. False when it is
   * not one of ours (or is no longer a box, oval or line).
   */
  private ourShape(from: string, el: Element, spPr: Element | null, where: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> & { rot?: number }, doc: Doc): boolean {
    const nv = kid(el, el.localName === 'cxnSp' ? 'nvCxnSpPr' : 'nvSpPr');
    const tag = this.tagsOf(from, kid(nv, 'nvPr'))[TAG.shape];
    if (!tag) return false;
    let saved: { s?: Partial<Shape>; sid?: unknown; pr?: unknown; g?: unknown } | null;
    try { saved = JSON.parse(tag); } catch { return false; }
    const s = saved?.s;
    if (!s || typeof s !== 'object' || (s.kind !== 'rect' && s.kind !== 'oval' && s.kind !== 'line')) return false;
    if ((s.kind === 'line') !== (el.localName === 'cxnSp')) return false;
    // (only fields a box, oval or line has, each of its type: a damaged tag puts nothing odd on it;
    // what it names comes back through the slide's links, its name and hidden from PowerPoint's)
    const sh = { ...plainShapeFields(s), kind: s.kind, x1: where.x1, y1: where.y1, x2: where.x2, y2: where.y2 } as Omit<Shape, 'id'>;
    if (s.kind !== 'line') { if (where.rot) sh.rot = where.rot; else delete sh.rot; }
    // its outline changed in PowerPoint (Change Shape, a rounded corner's handle): PowerPoint's kind and rounding
    if (s.kind !== 'line' && typeof saved?.g === 'string' && saved.g !== spPrPrint(spPr, 'geom')) {
      const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? 'rect';
      sh.kind = prst === 'ellipse' ? 'oval' : 'rect';
      delete sh.rounded; delete sh.radius;
      if (prst === 'roundRect') { sh.rounded = true; sh.radius = roundRadius(spPr, where); }
    }
    // a name kept here (one that looks like PowerPoint's own) while PowerPoint's Selection Pane still shows it
    if (typeof s.name === 'string' && s.name.trim() === (kid(nv, 'cNvPr')?.getAttribute('name') ?? '').trim()) sh.name = s.name;
    // its colour, fill or outline changed in PowerPoint: PowerPoint's, the rest as saved
    if (typeof saved?.pr === 'string' && saved.pr !== spPrPrint(spPr, 'look')) {
      const look = this.look(el, spPr);
      for (const k of PLAIN_LOOK_KEYS) delete (sh as Record<string, unknown>)[k];
      sh.color = look.line ?? look.fill ?? '#000000';
      if (look.fill && sh.kind !== 'line') { sh.filled = true; if (look.line && look.line.toLowerCase() !== look.fill.toLowerCase()) sh.fillColor = look.fill; else sh.color = look.fill; }
      // (its shading or gradient, and how see-through its fill is, as PowerPoint now has them)
      if (look.fill && sh.kind !== 'line') {
        const clear = fillClear(spPr) || gradClear(spPr);
        if (clear) sh.transparency = clear;
        const grad = this.gradient(spPr);
        if (grad && !(s.fill === 'shaded' && look.shaded)) {
          // (its first colour where the fill's colour goes: the colour itself when it has no outline of another)
          const { fillColor: first, ...rest } = grad;
          const outlined = sh.fillColor !== undefined;
          Object.assign(sh, rest);
          if (first) { if (outlined) sh.fillColor = first; else sh.color = first; }
        } else if (look.shaded) sh.fill = 'shaded';
      }
      if (look.dashed) sh.dashed = true;
      if (look.dotted) sh.dotted = true;
      if (look.line && look.lineClear) sh.lineTransparency = look.lineClear;
      if (look.width > 1.75 * doc.style.lineWidth) sh.bold = true;
      if (look.line) {
        const plain = sh.bold ? 2.5 * doc.style.lineWidth : doc.style.lineWidth;
        if (Math.abs(look.width - plain) > 0.01) sh.lineWidth = +look.width.toFixed(2);
      }
    } else this.themedLook(sh, spPr);
    // (a link only where a click can go to it)
    if (sh.link && !takesAction(sh as Shape)) delete sh.link;
    if (sh.kind !== 'line') this.ownClick(sh, kid(nv, 'cNvPr'), typeof saved?.pr === 'string');
    const made = doc.addShape(sh);
    if (typeof saved?.sid === 'number') this.thingIs(saved.sid, made.id, isOwn(el, saved));
    return true;
  }

  /** The color of a fill, an outline or a gradient's stop where it is one of the theme's, as the theme has it now; undefined for any other. */
  private themeColor(fill: Element | null | undefined): string | undefined {
    return (kid(fill ?? null, 'schemeClr') && this.color(fill!)?.toLowerCase()) || undefined;
  }

  /** A shape saved here whose look PowerPoint has not changed, in the theme colors the file has now: other ones may have been chosen there (Design ▸ Variants ▸ Colors). */
  private themedLook(sh: Omit<Shape, 'id'>, spPr: Element | null): void {
    const line = this.themeColor(kid(spPr, 'ln', 'solidFill')), was = (sh.color ?? '#000000').toLowerCase();
    // (ink is written as a line)
    if (isInk(sh)) { if (line && line !== (sh.fillColor ?? was).toLowerCase()) sh.color = sh.fillColor = line; return; }
    const stops = gradStops(kid(spPr, 'gradFill')), patt = sh.pattern ? kid(spPr, 'pattFill') : null, ink = this.themeColor(kid(patt, 'fgClr'));
    const fill = this.themeColor(kid(spPr, 'solidFill') ?? kid(patt, 'bgClr') ?? (sh.fill === 'gradient' ? stops[0] : null));
    const last = sh.fill === 'gradient' && stops.length > 1 ? this.themeColor(stops[stops.length - 1]) : undefined;
    if (last && last !== (sh.fill2 ?? '#ffffff').toLowerCase()) sh.fill2 = last;
    // (a fill with no color of its own has the outline's: each takes its own where they are no longer the same. A box filled in its
    // outline's own color is written with no outline, which then stays the fill's)
    const had = (sh.fillColor ?? was).toLowerCase(), outlined = !!kid(spPr, 'ln', 'solidFill'), fillNow = fill ?? had, lineNow = line ?? (outlined || had !== was ? was : fillNow);
    if (sh.kind !== 'line' && sh.filled && fillNow !== (sh.fillColor === undefined ? lineNow : had)) sh.fillColor = fillNow;
    if (lineNow !== was) sh.color = lineNow;
    // (a pattern with no color of its own has the outline's)
    if (ink && ink !== patternInk(sh).toLowerCase()) sh.patternColor = ink;
  }

  /** A gradient fill of two or more stops: its first and last colours, across at its angle or out from the middle; null for any other fill. */
  private gradient(spPr: Element | null): Pick<Shape, 'fill' | 'fillColor' | 'fill2' | 'gradAngle' | 'gradRadial'> | null {
    const grad = kid(spPr, 'gradFill');
    const stops = gradStops(grad);
    if (!grad || stops.length < 2) return null;
    if (gradFades(spPr)) this.warnings.add(FADE_WARNING);
    const out: Pick<Shape, 'fill' | 'fillColor' | 'fill2' | 'gradAngle' | 'gradRadial'> = { fill: 'gradient', fill2: this.color(stops[stops.length - 1]) ?? '#ffffff' };
    const first = this.color(stops[0]);
    if (first) out.fillColor = first;
    if (kid(grad, 'path')) out.gradRadial = true;
    else out.gradAngle = Math.round(dmlDegrees(kid(grad, 'lin')?.getAttribute('ang'), 90)) % 360;
    return out;
  }

  /** A shape's glow, soft edges, reflection, bevel and shadow, as PowerPoint has them. */
  private effects(spPr: Element | null): Partial<Shape> {
    const out: Partial<Shape> = readEffects(spPr, (el) => this.color(el), opacityOf);
    const sh = kid(effectsIn(spPr), 'outerShdw');
    if (sh) {
      out.shadow = true;
      // (dist is 0 when not given, ECMA-376 part 1, 20.1.8.49: a centred shadow, not one 3 pt off)
      out.shadowSize = +effectPt(sh.getAttribute('dist')).toFixed(2);
      const blur = effectPt(sh.getAttribute('blurRad'));
      if (blur) out.shadowBlur = +blur.toFixed(2);
      out.shadowAngle = Math.round(dmlDegrees(sh.getAttribute('dir'))) % 360;
      const c = this.color(sh);
      if (c && c.toLowerCase() !== '#000000') out.shadowColor = c;
      out.shadowOpacity = +opacityOf(clrOf(sh)).toFixed(3);
    }
    return out;
  }

  /**
   * A PowerPoint table: its cells (with their text, joined cells and rules) and column widths.
   * A table saved here comes back as it was when PowerPoint has not changed its text.
   */
  private table(s: Part, el: Element, t: Xf): void {
    const frame = boxOf(kid(el, 'xfrm'), t, () => this.warnings.add(BOX_WARNING));
    const tbl = kid(el, 'graphic', 'graphicData', 'tbl');
    if (!frame || !tbl) return;
    const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => fromEmu(g.getAttribute('w')) * t.sx);
    // (columns whose width is no length, or less than none, share what the others leave of the table's own)
    const known = (w: number) => Number.isFinite(w) && w >= 0, unknown = cols.filter((w) => !known(w)).length;
    if (unknown) {
      const left = frame.x2 - frame.x1 - cols.reduce((n, w) => n + (known(w) ? w : 0), 0);
      cols.forEach((w, k) => { if (!known(w)) cols[k] = left > 0 ? left / unknown : 72; });
    }
    // (PowerPoint makes tables of 75 columns at most, and one made here opens as wide as in a document)
    if (cols.length > OWN_MAX_COLS) { cols.length = OWN_MAX_COLS; this.warnings.add(OWN_WIDE_TABLE_NOTE); }
    const m = cols.length;
    if (!m) return;
    // (a row with fewer cells than the grid is filled out with empty ones: a small file of bare rows
    // under a wide grid could ask for hundreds of millions, so past MAX_FILLED_CELLS the rows are left out)
    const trs = kids(tbl, 'tr');
    for (const [r, tr] of trs.entries()) {
      const missing = Math.max(0, m - kids(tr, 'tc').length);
      if (missing > this.fillLeft) { trs.length = r; this.warnings.add(FILLED_CELLS_WARNING); break; }
      this.fillLeft -= missing;
    }
    const rows: TableCell[][] = [];
    // each cell's alignment as the file writes it out, where it does
    const said: (Justify | undefined)[][] = [];
    const borders: Borders[][] = [];
    let lines = false;
    let color: string | undefined;
    const width = (tcPr: Element | null, side: string): number => {
      const e = kid(tcPr, side);
      if (!e || kid(e, 'noFill')) return 0;
      const fill = this.lineColor(e);
      if (!fill && !kid(e, 'solidFill')) return 0;
      lines = true;
      color ??= fill ?? undefined;
      // (1 point where the line says no width, as before)
      return fromEmuOr(e.getAttribute('w')?.trim() || 12700, 1);
    };
    // (places covered by a joined cell)
    const covered = new Set<string>();
    // the cells with a fill of their own, of any kind (noFill too): their style's doesn't show
    const filled = new Set<string>();
    for (const tr of trs) {
      const tcs = kids(tr, 'tc');
      const row: TableCell[] = [];
      const bs: Borders[] = [];
      for (let c = 0; c < m; c++) {
        const tc = tcs[c];
        const tcPr = kid(tc ?? null, 'tcPr');
        // (a cell covered by a joined one shows none of its own lines)
        if (!tc || isOn(tc.getAttribute('hMerge')) || isOn(tc.getAttribute('vMerge'))) { bs.push({ left: 0, top: 0, bottom: 0, right: 0 }); row.push({ runs: [] }); covered.add(`${rows.length},${c}`); continue; }
        bs.push({ left: width(tcPr, 'lnL'), top: width(tcPr, 'lnT'), bottom: width(tcPr, 'lnB'), right: width(tcPr, 'lnR') });
        this.inCell = true;
        let cap: ReturnType<Reader['text']>;
        try { cap = this.text(tc, { x1: 0, y1: 0, x2: cols[c], y2: 100 }, null, []); } finally { this.inCell = false; }
        const cell: TableCell = { runs: cap?.runs ?? [] };
        const down = Number(tc.getAttribute('rowSpan') ?? 1);
        if (down > 1) cell.rowSpan = down;
        if (kids(tcPr).some((k) => FILL_KINDS.has(k.localName))) filled.add(`${rows.length},${c}`);
        // (a see-through one as it looks on the slide, as a table style's: a cell has no see-through fill here; one all see-through is No Fill)
        const own = kid(tcPr, 'solidFill'), clear = !!own && opacityOf(clrOf(own)) === 0, fill = own && !clear && this.solidOnSlide(own);
        if (fill) cell.fill = fill;
        // (No Fill of its own, over the table style's: only where the style gives one, unstyle below)
        else if (clear || kid(tcPr, 'noFill')) cell.noFill = true;
        // (a cell's fill of another kind, which a:tcPr can hold, is left out, and said)
        else if (kid(tcPr, 'blipFill')) this.warnings.add(CELL_PIC_FILL_WARNING);
        else if (kid(tcPr, 'gradFill') || kid(tcPr, 'pattFill') || kid(tcPr, 'grpFill')) this.warnings.add(CELL_FILL_WARNING);
        if (cap?.paras) cell.paras = cap.paras;
        // (a cell with no algn is left aligned, PowerPoint's default, ECMA-376 part 1, 21.1.2.2.7;
        // which columns that makes is worked out below)
        if (cap) cell.align = cap.justify;
        else if (kid(tc, 'txBody')) { const al = kid(tc, 'txBody', 'p', 'pPr')?.getAttribute('algn'); cell.align = al === 'ctr' ? 'center' : al === 'r' ? 'right' : al === 'just' || al === 'dist' ? 'justify' : 'left'; }
        const span = Number(tc.getAttribute('gridSpan') ?? 1);
        if (span > 1) cell.span = Math.min(span, m - c);
        row.push(cell);
      }
      rows.push(row);
      said.push(row.map((x, c) => (x.align && !covered.has(`${rows.length - 1},${c}`) && kid(tcs[c] ?? null, 'txBody', 'p', 'pPr')?.hasAttribute('algn') ? x.align : undefined)));
      borders.push(bs);
    }
    if (!rows.length) return;
    // (the color text has with none of its own or its table style's: the presentation's, then the master's, 19.2.1.8
    // defaultTextStyle and 19.3.1.35 otherStyle)
    const plainColor = this.color(inheritEl(null, [this.defaultText, kid(this.styleMaster.doc.documentElement, 'txStyles', 'otherStyle')], 0, ['solidFill'], true)) ?? '#000000';
    // (the columns with words in them, whose alignment the file says)
    const worded = Array.from({ length: m }, (_, c) => rows.some((row) => row[c]?.runs.some((r) => r.text.trim())));
    const colAlign = columnAligns(rows, m);
    rows.forEach((row, r) => row.forEach((c) => { if (c.rowSpan !== undefined) { if (c.rowSpan > rows.length - r) c.rowSpan = rows.length - r; if (c.rowSpan < 2) delete c.rowSpan; } }));
    // the size most of the text is in becomes the table's
    const sizes = new Map<number, number>();
    for (const row of rows) for (const c of row) for (const r of c.runs) if (r.size !== undefined && r.text.trim()) sizes.set(r.size, (sizes.get(r.size) ?? 0) + r.text.length);
    const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
    const plainRows = rows.map((row) => row.map((c) => ({ ...c, runs: c.runs.map((r) => { if (r.size !== size) return r; const { size: _, ...rest } = r; return rest; }) })));
    const style = kid(tbl, 'tblPr', 'tableStyleId')?.textContent?.trim() ?? '';
    const pr = kid(tbl, 'tblPr');
    const flag = (k: string) => pr?.getAttribute(k) === '1' || pr?.getAttribute(k) === 'true';
    const head = flag('firstRow') ? 1 : 0;
    let read: TableData = { cols, rows: plainRows, head, lines: 'none' };
    if (colAlign) read.align = colAlign;
    if (size !== undefined) read.size = size;
    // (what was saved here, for a table of ours)
    const tags = this.tagsOf(s.path, kid(el, 'nvGraphicFramePr', 'nvPr'));
    let saved: { key: string; table: TableData; plain: string[][]; pt?: unknown; pf?: unknown; rh?: unknown; nm?: unknown; lc?: unknown; tc?: unknown } | null = null;
    try { saved = tags[TAG.table] ? JSON.parse(tags[TAG.table]) : null; } catch { saved = null; }
    // (JSON that isn't a table of ours is no table of ours)
    if (saved && (typeof saved !== 'object' || !saved.table || !Array.isArray(saved.table.rows) || !Array.isArray(saved.table.cols) || !saved.table.rows.every(Array.isArray))) saved = null;
    // (nor is a style's color that is none)
    if (saved && !/^#[0-9a-f]{6}$/i.test(String(saved.table.styleColor))) delete saved.table.styleColor;
    const key = saved ? String(saved.key) : null;
    // (a table with anything in it that isn't sound is read as PowerPoint has it, and keeps its title and notes)
    if (saved && !soundTable(saved.table)) { saved = null; this.warnings.add(DAMAGED_WARNING); }
    const ours = Object.hasOwn(PPT_STYLE_IDS, style) ? PPT_STYLE_IDS[style] : undefined;
    // (its color is the deck's theme's, unless it was saved here in that style, whose cells carry the fills it had here)
    const allFilled = () => kids(tbl, 'tr').every((tr) => kids(tr, 'tc').every((tc) => kid(tc, 'tcPr', 'solidFill') ?? kid(tc, 'tcPr', 'noFill')));
    const asSaved = !!ours && saved?.table.style === ours && allFilled();
    const styleColor = asSaved ? saved?.table.styleColor : ours && themeStyleColor(ours, this.theme.colors);
    // (saved here before `tc` in the tag: a run with no color was written black, also where the style gives one)
    const oldBlack = !!saved && saved.tc !== 1;
    // (one of the styles kept here colors its text with the theme's dk1 itself, which the slide's color map leaves alone:
    // it is dark also in a deck whose own text, tx1, is mapped to a light color; 20.1.2.3.29 schemeClr, 19.3.1.6 clrMap)
    const dk1 = themeColorHex(this.theme.colors, 'dk1');
    const textColor = ours ? (dk1 ? `#${dk1.toLowerCase()}` : '#000000') : plainColor;
    if (ours) {
      // one of the styles kept here: the cells' fills and text colours that only repeat it go
      read = unstyle({ ...read, lines: 'acs', style: ours, ...(styleColor ? { styleColor } : {}), look: { total: flag('lastRow'), bandRows: flag('bandRow'), firstCol: flag('firstCol'), lastCol: flag('lastCol'), bandCols: flag('bandCol') } }, textColor, oldBlack);
    } else {
      // (a table with no style has the lines its cells give themselves, read below, and no others: "No Style, No Grid",
      // the id written here for a table with no style, and a table that names none)
      if (style === '{5940675A-B579-460E-94D1-54222C63F5DA}') read.lines = 'grid';
      else if (style && style !== '{2D5ABB26-0587-4C30-8999-92F81FD0307C}') {
        // a PowerPoint style: its fills and text colours, under any lines the cells give themselves
        const baked = this.bakeStyle(read, style, { firstRow: !!head, lastRow: flag('lastRow'), band1H: flag('bandRow'), band1V: flag('bandCol'), firstCol: flag('firstCol'), lastCol: flag('lastCol') }, new Set([...filled, ...covered]));
        read = baked.table;
        if (!lines) color = baked.line;
      }
      read = unstyle(read, plainColor);
      if (lines) {
        read = { ...read, ...linesFromBorders(borders) };
        // (the cells' line width, kept: PowerPoint's 2 pt borders stay 2 pt)
        const w = commonBorderWidth(borders);
        if (w !== undefined && read.lines !== 'none') {
          // (the drawing's width: none of its own, so it follows the drawing's)
          if (Math.abs(w - this.masterOut.drawing.lineWidth) > 0.01) read.lineW = w;
          // and each cell's own, where the lines they draw aren't the kind's at that width (a line
          // two cells share counted once, at the heavier); a joined cell and the places it covers
          // have the kind's (the file gives a covered place none of its own)
          const plain = sharedBorders(tableBorders(read, w));
          const joined = (r: number, c: number) => covered.has(`${r},${c}`) || (read.rows[r]?.[c]?.span ?? 1) > 1 || (read.rows[r]?.[c]?.rowSpan ?? 1) > 1;
          const own = sharedBorders(borders.map((row, r) => row.map((b, c) => (joined(r, c) ? plain[r]?.[c] ?? b : b))));
          if (own.some((row, r) => row.some((b, c) => (['left', 'top', 'bottom', 'right'] as const).some((k) => Math.abs(b[k] - (plain[r]?.[c]?.[k] ?? 0)) > 0.01)))) {
            read.lineW = w;
            read.edges = own;
            read.edgesKey = tableShapeKey(read);
          }
        }
      }
    }
    // a styled table's own line color, while its cells' lines still have it (the lines of one without
    // are its style's, or, changed cell by cell in PowerPoint, no color of the whole table)
    // (its color a theme color, and all its lines that one: with other theme colors it is still the table's own)
    const lineFills = trs.flatMap((tr) => kids(tr, 'tc').flatMap((tc) => kids(kid(tc, 'tcPr')).filter((k) => /^ln[LRTB]$/.test(k.localName)).map((k) => kid(k, 'solidFill')).filter((k) => k !== null)));
    const lineTheme = new Set(lineFills.map((k) => { const s = kid(k, 'schemeClr'); return s ? `${s.getAttribute('val')} ${this.color(k)}` : ''; }));
    const lineOwn = typeof saved?.lc === 'string' && color && (color.toLowerCase() === saved.lc.toLowerCase() || (lineTheme.size === 1 && !lineTheme.has(''))) ? { own: color } : {};
    // what was saved here, when the table still has its rows and columns (and its text, for its formatting):
    // prints of the table as written (files from before them have none): its cells' text and how
    // it looks, and its cells' lines and fills (native-print.ts)
    const printNow = slideTablePrint(tbl);
    // a new style picked in PowerPoint, or a fill changed there: PowerPoint's table, with our key (title and footnotes)
    const lookNow = tableLookKey(style, ['firstRow', 'firstCol', 'lastCol', 'lastRow', 'bandRow', 'bandCol'].filter(flag), trs.map((tr) => {
      const tcs = kids(tr, 'tc');
      return Array.from({ length: m }, (_, c) => { const own = kid(kid(tcs[c] ?? null, 'tcPr'), 'solidFill'); return (own && opacityOf(clrOf(own)) !== 0 && this.solidOnSlide(own)) || undefined; });
    }));
    // its name and Show/Hide in the Selection Pane (the table is made once the slide is read, after
    // nameNew has looked for what the element made: coordinators #231)
    const cNvPr = kid(el, 'nvGraphicFramePr', 'cNvPr');
    const name = cNvPr?.getAttribute('name')?.trim() ?? '';
    // (a name like PowerPoint's own that was given here, "Table 3", is kept in the tag: PowerPoint's own are not names)
    const shown = { ...(name && (!PPT_NAME.test(name) || saved?.nm === name) ? { name } : {}), ...(cNvPr?.getAttribute('descr')?.trim() ? { alt: cNvPr.getAttribute('descr')!.trim() } : {}), ...(this.inHidden || ['1', 'true'].includes(cNvPr?.getAttribute('hidden') ?? '') ? { hidden: true } : {}) };
    // rows made taller or shorter in PowerPoint (a:tr h, a row's least height, 21.1.3.18): that
    // height, where the row was written at another (rh: each row's height as written, in EMU)
    // (a row without a height, or one of none, is as tall as its text; a difference of up to 2 pt
    // is PowerPoint laying out the same text with its own font measures, not a row resized there)
    const trH = trs.map((tr) => { const h = emuOf(tr.getAttribute('h')); return tr.hasAttribute('h') && Number.isFinite(h) && h > 0 ? h : null; });
    const resized = (was: TableData['rowH']): TableData['rowH'] | undefined => {
      const rh = saved?.rh;
      if (!Array.isArray(rh) || rh.length !== trH.length) return was;
      const out = trH.map((h, r) => (h !== null && typeof rh[r] === 'number' && Math.abs(h - rh[r]) > 25400 ? { h: fromEmu(h) * t.sy } : was?.[r] ?? null));
      return out.some(Boolean) ? out : undefined;
    };
    // the room kept in a cell for a structure, which PowerPoint has no place for: as saved, cell by cell, while the
    // table has its columns (`was` and `cols`: the saved row and column each is, where some were added or deleted)
    const withFigs = (tb: TableData, was?: (number | undefined)[], cols?: (number | undefined)[]): TableData => ({ ...tb, rows: tb.rows.map((row, r) => row.map((c, k) => {
      const fig = saved?.table.rows[was ? was[r] ?? -1 : r]?.[cols ? cols[k] ?? -1 : k]?.fig;
      const sound = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 10_000;
      return fig && !c.fig && sound(fig.w) && sound(fig.h) ? { ...c, fig: { w: fig.w, h: fig.h } } : c;
    })) });
    // (`byPlace`: a table of as many rows and columns as saved, with no words saved to tell them by)
    // (and with rows or columns added, deleted or moved up since: each row with the words it was saved with, or half of them, in the
    // order they were, is that row, and so a column)
    const refig = (tb: TableData, byPlace = false): TableData => {
      if (!saved?.plain?.length || !Array.isArray(saved.plain) || !saved.plain.every((x) => Array.isArray(x) && x.every((w) => typeof w === 'string')) || !saved.table.rows.some((row) => row.some((c) => c.fig))) return byPlace ? withFigs(tb) : tb;
      const had = saved.plain, now = rows.map((row) => row.map((c) => c.runs.map((x) => x.text).join('')));
      const n = saved.table.cols.length;
      const turned = (lines: string[][], k: number) => Array.from({ length: k }, (_, c) => lines.map((l) => l[c] ?? '').filter((w) => w.trim()).sort());
      const cols = sameLines(turned(had, n), turned(now, m), true);
      // (compared by the columns both have)
      const both = cols.flatMap((was, c) => (was === undefined ? [] : [{ was, c }]));
      return both.length ? withFigs(tb, sameLines(had.map((l) => both.map((x) => l[x.was] ?? '')), now.map((l) => both.map((x) => l[x.c]))), cols) : byPlace ? withFigs(tb) : tb;
    };
    // a table changed in PowerPoint: a column with no words keeps the alignment saved for it, and a cell in it the one saved for it
    // unless PowerPoint wrote another (the cells read tell a column's alignment by those with words)
    const usual = (c: number): Justify => (c === 0 ? 'left' : 'center');
    const alignSaved = (tb: TableData): TableData => {
      const was = saved!.table, before = (c: number): Justify => (Array.isArray(was.align) ? was.align[c] : undefined) ?? usual(c);
      const align = Array.from({ length: m }, (_, c) => (worded[c] ? tb.align?.[c] ?? usual(c) : before(c)));
      const rows = tb.rows.map((row, r) => row.map((cell, c) => {
        if (worded[c]) return cell;
        const { align: _a, ...x } = cell, had = was.rows[r]?.[c]?.align ?? before(c), now = said[r]?.[c] ?? had;
        return now === before(c) ? x : { ...x, align: now };
      }));
      const { align: _, ...rest } = tb;
      return { ...rest, rows, ...(align.some((a, c) => a !== usual(c)) ? { align } : {}) };
    };
    // one whose text is as saved: only the alignments PowerPoint wrote others for (the text's print leaves out empty cells, and older files have none)
    const alignNow = (tb: TableData): TableData => ({ ...tb, rows: tb.rows.map((row, r) => row.map((cell, c) => {
      const now = said[r]?.[c];
      // (one with more than one paragraph stays as saved: `said` is its first's)
      return now && cell && !cell.runs?.some((x) => x.text?.includes('\n')) && now !== (cell.paras?.[0]?.align ?? cell.align ?? (Array.isArray(tb.align) ? tb.align[c] : undefined) ?? usual(c)) ? { ...cell, align: now, ...(cell.paras?.[0]?.align ? { paras: cell.paras.map((p, k) => { if (k || !p) return p; const { align: _, ...rest } = p; return rest; }) } : {}) } : cell;
    })) });
    const withRows = (tb: TableData): TableData => {
      const rowH = resized(tb.rowH);
      const { rowH: _, ...rest } = tb;
      return rowH ? { ...rest, rowH } : rest;
    };
    // the words of a cell as saved (its citations and formulas), in the colors they have now
    const cellTcs = trs.map((tr) => kids(tr, 'tc'));
    const plainAt = (r: number, c: number): string => slideCellLook(read, r, c)?.color?.toLowerCase() ?? '#000000';
    // (and Bold, where a table style picked in PowerPoint since has it)
    const recolored = (r: number, c: number, theme?: Set<string>): TextRun[] | null => this.recoloredRuns(saved?.table.rows[r]?.[c]?.runs, read.rows[r]?.[c]?.runs, plainAt(r, c), theme);
    const emboldened = (runs: TextRun[], r: number, c: number): TextRun[] => {
      let pos = 0;
      return runs.map((x) => {
        const at = pos + Math.max(0, x.text.search(/\S/));
        pos += x.text.length;
        return x.bold === undefined && x.text.trim() && sliceRuns(read.rows[r][c].runs, at, at + 1)[0]?.bold ? finishRunKept({ ...x, bold: true }) : x;
      });
    };
    const asKept = (tb: TableData): TableData => (saved?.pt !== printNow.text ? tb : { ...tb, rows: tb.rows.map((row, r) => row.map((cell, c) => {
      const tc = cellTcs[r]?.[c], runs = tc && recolored(r, c);
      return runs ? { ...cell, runs: this.relink(emboldened(runs, r, c), tc, this.plain(tc)) } : cell;
    })) });
    if (saved?.table && saved.table.rows.length === rows.length && saved.table.cols.length === m && (lookNow !== savedTableLook(saved.table) || (typeof saved.pf === 'string' && saved.pf !== printNow.frame))) {
      this.tables.push({ key: String(saved.key), table: refig(withRows({ ...alignSaved(asKept(read)), ...(saved.table.rowH ? { rowH: saved.table.rowH } : {}) }), true), frame, color, ...lineOwn, ...shown });
      return;
    }
    if (saved?.table && saved.table.rows.length === rows.length && saved.table.cols.length === m) {
      // (the print over the links' targets, for prints saved with them ('L') by earlier builds: as
      // package paths, or as the relationship has them written, relative to the slide)
      const linkPrint = (raw: boolean) => slideTablePrint(tbl, (rid) => {
        const r = this.r.rels(s.path).get(rid);
        return r && raw && !r.external ? relativeTarget(s.path, r.target) : r?.target;
      }).text;
      // (text bolded, coloured or resized in PowerPoint, its words the same, is PowerPoint's; the
      // print leaves links out, put on the cells below, unless it was saved with them, 'L', by
      // builds that read a table whose link was changed as PowerPoint's)
      // (their words as shown, or as written: letters in the Symbol font are saved here as typed)
      // (its words in other theme colors since: in those, below)
      const words = JSON.stringify(saved.plain);
      const same = (JSON.stringify(rows.map((row) => row.map((c) => c.runs.map((r) => r.text).join('')))) === words ||
        JSON.stringify(kids(tbl, 'tr').map((tr) => kids(tr, 'tc').map((tc) => this.plain(tc, true)))) === words) &&
        (typeof saved.pt !== 'string' || saved.pt === (saved.pt.startsWith('L') ? linkPrint(false) : printNow.text) || (saved.pt.startsWith('L') && saved.pt === linkPrint(true)));
      // columns PowerPoint has resized keep their new widths
      const widths = saved.table.cols.map((w, k) => (Math.abs(w - cols[k]) > 0.5 ? cols[k] : w));
      // (cells whose words and look are unchanged still take links added, changed or taken away in
      // PowerPoint: a link alone isn't in the text's print)
      const own = same ? saved.table.rows.map((row, r) => row.map((c, k) => {
        const tc = cellTcs[r]?.[k];
        if (!tc || !Array.isArray(c?.runs)) return c;
        const theme = this.themeColorsNow(kid(tc, 'txBody'), c.runs, plainAt(r, k)), was = (theme && recolored(r, k, theme)) || c.runs;
        const runs = this.relink(was, tc, this.plain(tc));
        return runs === c.runs ? c : { ...c, runs };
      })) : rows.map((row) => row.map((c) => ({ ...c, runs: c.runs.map((r) => { if (r.size !== (saved!.table.size ?? undefined)) return r; const { size: _, ...rest } = r; return rest; }) })));
      const { title: _t, notes: _n, ...rest } = saved.table;
      let table: TableData = { ...rest, cols: widths, rows: own };
      // (changed in PowerPoint: its columns' alignment, which the cells read say only where they differ from it)
      if (!same) table = alignSaved({ ...table, align: colAlign ?? undefined });
      else table = alignNow(table);
      // text changed in PowerPoint carries the style's colours written out on it
      this.tables.push({ key: String(saved.key), table: withRows(same ? table : refig(unstyle(table, textColor, oldBlack))), frame, color, ...lineOwn, ...shown });
      return;
    }
    // a table made in PowerPoint (or one of ours whose rows were added or taken away there): each
    // row at least as tall as PowerPoint has it, as a row's height is in PowerPoint (a:tr h, its
    // least height, 21.1.3.18; the maintainer, matching Office)
    read = refig(read);
    const least = trH.length === read.rows.length && trH.some((h) => h !== null) ? trH.map((h) => (h !== null ? { h: fromEmu(h) * t.sy } : null)) : null;
    this.tables.push({ key, table: least ? { ...read, rowH: least } : read, frame, color, ...lineOwn, ...shown });
  }

  /** The file's table styles, once asked for: null when it has none, 'refused' when they can't be read. */
  private tableStyles: Element | null | 'refused' | undefined;

  /**
   * A table in a PowerPoint style not kept here: the style's fills and text colours (from the
   * file's table styles) written onto the cells, and its inside lines as a grid. `filled`: the cells
   * ("row,column") that show none of the style's fill.
   */
  private bakeStyle(t: TableData, id: string, on: Record<string, boolean>, filled: ReadonlySet<string>): { table: TableData; line?: string } {
    // (a table styles part that can't be read, damaged or nested too deep, costs the table its style, not the table; it is read once)
    if (this.tableStyles === undefined) {
      try { this.tableStyles = this.r.xml(this.r.relOfType(this.r.relOfType('', REL.officeDocument) ?? '', REL.tableStyles) ?? '')?.documentElement ?? null; } catch (e) { if (!(e instanceof PartRefused)) throw e; this.tableStyles = 'refused'; }
    }
    if (this.tableStyles === 'refused') {
      this.warnings.add('The file\'s table styles could not be read, so the colors they give its tables were left out (choose a style in the Style panel).');
      return { table: t };
    }
    const def = kids(this.tableStyles, 'tblStyle').find((e) => e.getAttribute('styleId') === id);
    if (!def) {
      this.warnings.add('A table\'s PowerPoint style wasn\'t in the file, so its colors were left out (choose a style in the Style panel).');
      return { table: t };
    }
    const n = t.rows.length, m = t.cols.length;
    const head = on.firstRow ? 1 : 0;
    // PowerPoint's order: the whole table, bands, then the marked-out columns and rows on top
    const partsAt = (r: number, c: number): string[] => {
      const out = ['wholeTbl'];
      const body = r >= head && !(on.lastRow && r === n - 1);
      if (on.band1H && body) out.push((r - head) % 2 === 0 ? 'band1H' : 'band2H');
      const k = c - (on.firstCol ? 1 : 0);
      if (on.band1V && body && !(on.firstCol && c === 0) && !(on.lastCol && c === m - 1)) out.push(k % 2 === 0 ? 'band1V' : 'band2V');
      if (on.lastCol && c === m - 1) out.push('lastCol');
      if (on.firstCol && c === 0) out.push('firstCol');
      if (on.lastRow && r === n - 1) out.push('lastRow');
      if (head && r === 0) out.push('firstRow');
      return out;
    };
    const inside = kid(def, 'wholeTbl', 'tcStyle', 'tcBdr');
    const insideLines = ['insideH', 'insideV'].map((k) => this.styleLine(kid(inside, k))).filter((x): x is string => !!x);
    const rows = t.rows.map((row, r) => row.map((cell, c) => {
      let fill: string | undefined, color: string | undefined, bold: boolean | undefined, fancy = false;
      for (const name of partsAt(r, c)) {
        const p = kid(def, name);
        if (!p) continue;
        const f = this.styleFill(kid(p, 'tcStyle'));
        const kind = this.styleFillKind(kid(p, 'tcStyle'));
        if (f !== undefined) fill = f ?? undefined;
        if (f !== undefined || kind) fancy = FANCY_FILLS.has(kind ?? '');
        const tx = kid(p, 'tcTxStyle');
        if (tx) {
          // its colour, or the one its font reference gives
          const tc = this.color(tx) ?? this.color(kid(tx, 'fontRef'));
          if (tc) color = tc;
          if (tx.getAttribute('b') === 'on') bold = true;
          else if (tx.getAttribute('b') === 'off') bold = undefined;
        }
      }
      const out: TableCell = { ...cell };
      if (fancy && !out.noFill && !filled.has(`${r},${c}`)) this.warnings.add(STYLE_FILL_WARNING);
      if (fill && out.fill === undefined && !out.noFill) out.fill = fill;
      if (color || bold) out.runs = cell.runs.map((x) => ({ ...x, ...(color && x.color === undefined ? { color } : {}), ...(bold && x.bold === undefined ? { bold: true } : {}) }));
      return out;
    }));
    return { table: { ...t, rows, lines: insideLines.length ? 'grid' : 'none' }, ...(insideLines.length ? { line: insideLines[0] } : {}) };
  }

  /**
   * A table style part's fill: its own colour, or one of the theme's fill styles in the colour
   * its fillRef gives; null for no fill, undefined when the part doesn't say.
   */
  private styleFill(tcStyle: Element | null): string | null | undefined {
    const f = kid(tcStyle, 'fill');
    if (f) {
      if (kid(f, 'noFill')) return null;
      const solid = kid(f, 'solidFill');
      if (solid) return this.solidOnSlide(solid);
      const stops = [...(kid(f, 'gradFill', 'gsLst')?.children ?? [])];
      if (stops.length) return this.solidOnSlide(stops[Math.floor(stops.length / 2)]);
    }
    const ref = kid(tcStyle, 'fillRef');
    if (!ref) return undefined;
    const idx = Number(ref.getAttribute('idx') ?? 0);
    if (!idx) return null;
    // the theme's fill style, with its placeholder colour (phClr) the one given here
    const style = this.themeFill(idx);
    if (style?.localName === 'noFill') return null;
    if (style?.localName === 'solidFill') return this.solidOnSlide(style, ref);
    const stops = [...(kid(style ?? null, 'gsLst')?.children ?? [])];
    if (stops.length) return this.solidOnSlide(stops[Math.floor(stops.length / 2)], ref);
    return this.solidOnSlide(ref);
  }

  /** The theme's fill style a fillRef names by its number (ECMA-376 Part 1, 20.1.4.2.10): 1 on for the fills, 1001 on for the backgrounds. */
  private themeFill(idx: number): Element | undefined {
    return kids(kid(this.themeFills, idx > 1000 ? 'bgFillStyleLst' : 'fillStyleLst'))[idx > 1000 ? idx - 1001 : idx - 1];
  }

  /** Which kind of fill a table style part has, its own or the theme's it refers to (its element's name). */
  private styleFillKind(tcStyle: Element | null): string | undefined {
    return kids(kid(tcStyle, 'fill')).find((k) => FILL_KINDS.has(k.localName))?.localName ?? this.themeFill(Number(kid(tcStyle, 'fillRef')?.getAttribute('idx') ?? 0))?.localName;
  }

  /** A table style's line (a border side): the colour of its own line or of the theme line it refers to; null for none. */
  private styleLine(side: Element | null): string | null {
    const ln = kid(side, 'ln');
    if (ln) return kid(ln, 'noFill') ? null : this.lineColor(ln);
    const ref = kid(side, 'lnRef');
    if (!ref || !Number(ref.getAttribute('idx') ?? 0)) return null;
    return this.color(ref);
  }

  /** The color of the slide being read, behind what is on it. */
  private paper = '#ffffff';

  /** A colour with its see-through amount (alpha) mixed with the slide's color under it. */
  private solidOnSlide(el: Element, ph: Element | null = null): string | null {
    const hex = this.color(el, ph);
    if (!hex) return null;
    // (how opaque the color is: for a theme fill style's placeholder color (phClr), the color the fillRef
    // gives it, with the style's own alpha changes after: alpha sets how opaque, alphaMod multiplies)
    const usesPh = !!ph && kids(el).some((k) => k.localName === 'schemeClr' && k.getAttribute('val') === 'phClr');
    const f = opacityOf(clrOf(el), usesPh ? opacityOf(clrOf(ph)) : 1);
    if (f >= 1) return hex;
    const [r, g, b] = hexToRgb(hex.slice(1)), [R, G, B] = hexToRgb(this.paper.slice(1));
    return rgbHex(r * f + R * (1 - f), g * f + G * (1 - f), b * f + B * (1 - f));
  }

  /** Put the slide's tables on it, with the titles and footnotes saved beside them. */
  private placeTables(doc: Doc): void {
    const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
    const runsOf = (c: Omit<Caption, 'id'> | undefined, size: number) =>
      c?.runs.filter((r) => r.text).map((r) => { if (r.size === undefined || !near(r.size, size)) return r; const { size: _, ...rest } = r; return rest; });
    // each title and footnote goes to the nearest table saved with it (a table duplicated in PowerPoint
    // has the first one's key, as its title and footnotes do); one with no table left stays as text
    const mine: { title?: Omit<Caption, 'id'>; notes?: Omit<Caption, 'id'> }[] = this.tables.map(() => ({}));
    const byKey = new Map<string, number[]>();
    this.tables.forEach((tb, i) => {
      if (tb.key === null) return;
      const same = byKey.get(tb.key);
      if (same) same.push(i); else byKey.set(tb.key, [i]);
    });
    const left: Omit<Caption, 'id'>[] = [];
    for (const [key, parts] of this.tableParts) {
      for (const kind of ['title', 'notes'] as const) {
        for (const c of parts[kind]) {
          let best = -1, far = Infinity;
          for (const i of byKey.get(key) ?? []) {
            const f = this.tables[i].frame;
            const d = mine[i][kind] ? Infinity : Math.hypot(c.x - f.x1, c.y - (kind === 'title' ? f.y1 : f.y2));
            if (d < far) { far = d; best = i; }
          }
          if (best < 0) left.push(c); else mine[best][kind] = c;
        }
      }
    }
    for (const [index, tb] of this.tables.entries()) {
      const table = { ...tb.table };
      const size = table.size ?? doc.style.captionSize;
      const title = runsOf(mine[index].title, size), notes = runsOf(mine[index].notes, size * NOTE_SCALE);
      if (title?.length) table.title = title;
      if (notes?.length) table.notes = notes;
      const lay = layoutTable(table, doc.style.captionSize, arialMeasure);
      const x1 = tb.frame.x1, y1 = tb.frame.y1 - lay.ys[0];
      const sh: Omit<Shape, 'id'> = { kind: 'table', x1, y1, x2: x1 + lay.width, y2: y1 + lay.height, table };
      if (slideCellLook(table, 0, 0)) { if (tb.own) sh.color = tb.own; }
      else if (tb.color && tb.color.toLowerCase() !== '#000000') sh.color = tb.color;
      if (tb.name) sh.name = tb.name;
      if (tb.alt) sh.alt = tb.alt;
      if (tb.hidden) sh.hidden = true;
      if (tb.grp !== undefined) { sh.grp = tb.grp; if (tb.grpPath?.[0] === tb.grp) sh.grpPath = tb.grpPath; if (tb.grpName) sh.grpName = tb.grpName; }
      const made = doc.addShape(sh);
      tb.made = made.id;
      if (tb.apart) noteApart(doc, made.id, tb.apart, tb.apartOf);
      // (a group whose number is still to be given: this is one of its things, groupsNumbered)
      if (tb.grp !== undefined && !savedGroup(tb.grp)) provisional.get(doc)?.things.add('s' + made.id);
      if (tb.sid !== undefined) this.thingIs(tb.sid, made.id, tb.isOwn);
      if (tb.seq !== undefined) this.tableSeq.set(made.id, tb.seq);
      const spid = this.tableSpids.get(index);
      if (spid !== undefined) this.spidTargets?.set(spid, { kind: 'shape', id: made.id });
    }
    // titles and footnotes whose table was deleted in PowerPoint, or has another already, stay as text
    for (const c of left) doc.addCaption(c);
  }

  /** Text saved here, when PowerPoint has not changed it, moved to where its box now is. */
  /**
   * A PowerPoint link as ours: a web page, e-mail or file; a jump to a slide (as #slide-n=its
   * place, made into the slide's id once the deck has its slides); first/last/next/previous.
   * Links that run programs or macros are left out.
   */
  private hlinkOf(el: Element | null): string | null {
    if (!el) return null;
    const action = el.getAttribute('action') ?? '';
    const jump = /^ppaction:\/\/hlinkshowjump\?jump=(\w+)/.exec(action)?.[1];
    // (looked up as the table's own keys: a jump named like an object's own key, constructor, is none)
    if (jump) return Object.hasOwn(SHOW_JUMP_OF, jump) ? SHOW_JUMP_OF[jump] : null;
    const rel = this.r.rels(this.curPath).get(rAttr(el, 'id') ?? '');
    if (!rel) return null;
    if (action.startsWith('ppaction://hlinksldjump')) {
      const i = this.slidePaths.indexOf(rel.target);
      return i < 0 ? null : `#slide-n=${i}`;
    }
    if (action && !action.startsWith('ppaction://hlinkfile')) {
      this.warnings.add(PROGRAM_WARNING);
      return null;
    }
    return rel.external ? linkFromTarget(rel.target) : null;
  }

  /**
   * How PowerPoint shows linked text: underlined, in the theme's link colour, or in the text's own
   * colour when the link says so (hlinkClr val="tx", which PowerPoint 2019 and later write).
   */
  private linkLook(click: Element | null, own: string | undefined): { underline: true; color?: string } {
    const tx = click ? Array.from(click.getElementsByTagNameNS('*', 'hlinkClr')).some((e) => e.getAttribute('val') === 'tx') : false;
    // (text with no color of its own, a styled table's say, keeps having none: its link follows the style too)
    if (tx) return { underline: true, ...(own ? { color: own } : {}) };
    const hex = themeColorHex(this.theme.colors, 'hlink', this.clrMap);
    return { underline: true, color: hex ? `#${hex}` : HLINK };
  }

  /** The links PowerPoint has on a shape's text, as stretches of its plain text (see plain). */
  private linksIn(sp: Element): { from: number; to: number; link: string; click: Element }[] {
    const out: { from: number; to: number; link: string; click: Element }[] = [];
    let at = 0;
    // (paragraphs and runs as plain() counts them, those inside mc:AlternateContent too)
    paragraphsOf(kid(sp, 'txBody')).forEach((p, pi) => {
      if (pi > 0) at++;
      for (const k of unwrapAlt(kids(p))) {
        if (k.localName === 'br') { at++; continue; }
        if (k.localName !== 'r' && k.localName !== 'fld') continue;
        const n = runText(k).length;
        const click = kid(k, 'rPr', 'hlinkClick');
        const link = this.hlinkOf(click);
        if (link && click && n) {
          const last = out[out.length - 1];
          if (last && last.to === at && last.link === link) last.to += n;
          else out.push({ from: at, to: at + n, link, click });
        }
        at += n;
      }
    });
    return out;
  }

  /** The slides' ids saved with them here → their places in the deck. */
  private placeOfId: Map<number, number> | null = null;

  /** A slide's place in the deck from the id saved with it here (-1: none has it). */
  private slideById(id: number): number {
    if (!this.placeOfId) {
      this.placeOfId = new Map();
      this.slidePaths.forEach((p, i) => {
        const v = this.tagsOf(p, kid(this.part(p, true)?.doc.documentElement ?? null, 'cSld'))[TAG.slideId];
        if (v) this.placeOfId!.set(Number(v), i);
      });
    }
    return this.placeOfId.get(id) ?? -1;
  }

  /**
   * One of our links as it was saved for PowerPoint: a slide by its place now, or the link itself;
   * null when PowerPoint can't hold it (kept only in our tag); GONE when it went to a slide that is
   * no longer in the file (deleted in PowerPoint, which took the link away with it).
   */
  private asSaved(link: string | undefined): string | null | undefined | typeof GONE {
    if (!link) return undefined;
    const id = slideOfLink(link);
    if (id !== null) {
      const i = this.slideById(id);
      return i < 0 ? GONE : `#slide-n=${i}`;
    }
    if (SHOW_JUMPS.has(link)) return link;
    return link.startsWith('#') ? null : linkFromTarget(officeTarget(link));
  }

  /**
   * A shape saved here with the action it has on a click in PowerPoint now, where that was added,
   * changed or taken away there (or went to a slide deleted there), unless PowerPoint has no place
   * for it. `told`: whether the file was saved with the action in PowerPoint's own markup too.
   */
  private ownClick(sh: Omit<Shape, 'id'>, cNvPr: Element | null, told: boolean): void {
    const was = this.asSaved(sh.link), link = this.hlinkOf(kid(cNvPr, 'hlinkClick'));
    // (one PowerPoint has no place for isn't in its markup: an action there was given in PowerPoint since)
    if (was === null && link) sh.link = link;
    if (was !== GONE && (!told || was === null)) return;
    // (or as an earlier version saved a place in another file)
    if (was !== GONE && ((was ?? null) === link || (link && sh.link && linkOnceSaved(sh.link) === link))) return;
    if (link) sh.link = link; else delete sh.link;
  }

  /**
   * Links added, changed or taken away in PowerPoint on text saved here (its words unchanged),
   * put on our copy of the text. Text whose words don't line up with PowerPoint's is left as saved.
   */
  private relink(runs: TextRun[], sp: Element, plain: string): TextRun[] {
    // (saved runs whose text or link isn't text, in a tag edited by hand, are left as saved: never a failed open)
    if (!runs.every((r) => !!r && typeof r === 'object' && typeof r.text === 'string' && (r.link === undefined || typeof r.link === 'string'))) return runs;
    if (runs.map((r) => r.text).join('') !== plain) return runs;
    const theirs = this.linksIn(sp);
    const at = (i: number) => theirs.find((l) => l.from <= i && i < l.to);
    /** Whether PowerPoint left a run's link (from `from` to `to`) as it was saved. */
    const kept = (r: TextRun, from: number, to: number) => {
      const was = this.asSaved(r.link);
      // a link to a slide deleted since: not kept (its slide's id may now be another slide's)
      if (was === GONE) return false;
      // (or as an earlier version saved a place in another file)
      const once = r.link ? linkOnceSaved(r.link) : undefined;
      for (let i = from; i < to; i++) {
        if (r.text[i - from] === '\n') continue;
        const l = at(i)?.link;
        if (was === null ? l !== undefined : l !== was && (l === undefined || l !== once)) return false;
      }
      return true;
    };
    let pos = 0;
    if (runs.every((r) => { const ok = kept(r, pos, pos + r.text.length); pos += r.text.length; return ok; })) return runs;
    // cut our runs where PowerPoint's links start and end, and give each piece PowerPoint's link
    const cuts = new Set(theirs.flatMap((l) => [l.from, l.to]));
    const out: TextRun[] = [];
    pos = 0;
    for (const r of runs) {
      let start = 0;
      for (let i = 1; i <= r.text.length; i++) {
        if (i < r.text.length && !cuts.has(pos + i)) continue;
        const piece: TextRun = { ...r, text: r.text.slice(start, i) };
        // (line breaks alone have no link in PowerPoint: a saved one, maybe the old address, isn't kept on them)
        if (/^\n+$/.test(piece.text)) delete piece.link;
        else if (!kept(piece, pos + start, pos + i)) {
          const l = at(pos + start);
          if (!l) {
            // (a link that had the theme's look, none of its own written, taken away in PowerPoint:
            // the look goes with it, as PowerPoint shows the text)
            if (piece.link && keptNow(piece, runKept(piece)).plainLink) { delete piece.color; delete piece.underline; }
            delete piece.link;
          } else {
            piece.link = l.link;
            if (!r.link) Object.assign(piece, this.linkLook(l.click, r.color));
          }
        }
        out.push(piece);
        start = i;
      }
      pos += r.text.length;
    }
    return merge(out, true);
  }

  /**
   * Links saved here that PowerPoint has no place for (kept only in our tag), put back on
   * PowerPoint's runs of the same text where PowerPoint has no link of its own.
   */
  private ownLinks(runs: TextRun[], saved: TextRun[] | undefined): TextRun[] {
    if (!Array.isArray(saved) || saved.map((r) => r.text).join('') !== runs.map((r) => r.text).join('')) return runs;
    let out = runs, pos = 0;
    for (const r of saved) {
      const end = pos + r.text.length;
      if (r.link && this.asSaved(r.link) === null && !sliceRuns(out, pos, end).some((x) => x.link)) out = applyStyle(out, pos, end, { link: r.link });
      pos = end;
    }
    return out;
  }

  /**
   * Text saved here, as it was made here while PowerPoint has not changed it: its words the same,
   * and (in files with a print) how they look the same. Text whose words are the same but which was
   * formatted in PowerPoint (bold, a colour, a size) is read as PowerPoint has it, keeping what
   * PowerPoint has no place for. Null: read the text as PowerPoint's own.
   */
  /**
   * The theme colors on the words of a text saved here, where they may be other ones than it was saved with: other theme colors were
   * picked in PowerPoint since (Design ▸ Variants ▸ Colors), which leaves its XML as written. Null where the words' colors, one after
   * the other, are those it was saved with. `plain`: the color of words with none of their own (undefined: the placeholder's).
   */
  private themeColorsNow(body: Element | null, runs: TextRun[], plain: string | undefined): Set<string> | null {
    const theme = new Set<string>(), now: string[] = [], had: string[] = [];
    const next = (list: string[], c: string) => { if (list[list.length - 1] !== c) list.push(c); };
    for (const rPr of Array.from(body?.getElementsByTagNameNS(NS.a, 'rPr') ?? [])) {
      if (rPr.parentElement?.localName === 'br' || !kid(rPr.parentElement, 't')?.textContent?.trim() || kid(rPr, 'hlinkClick')) continue;
      // (the letters' own outline too: a:ln)
      const fill = kid(rPr, 'solidFill'), hex = fill && this.color(fill)?.toLowerCase(), round = kid(rPr, 'ln', 'solidFill'), line = round && this.color(round)?.toLowerCase();
      next(now, `${kid(rPr, 'noFill') ? 'none' : hex || plain || ''} ${line || ''}`);
      if (hex && kid(fill, 'schemeClr')) theme.add(hex);
      if (line && kid(round, 'schemeClr')) theme.add(line);
    }
    for (const r of runs) if (!r.link && r.text.trim()) next(had, `${r.noFill ? 'none' : (r.color ?? plain ?? '').toLowerCase()} ${(r.outline ?? '').toLowerCase()}`);
    return theme.size && now.join() !== had.join() ? theme : null;
  }

  /**
   * Text saved here in the colors its words have now (`now`, the same words as read from PowerPoint's): what PowerPoint has no place
   * for, as a citation or a formula, stays. Null where the words differ. `plain`: the color of words with none of their own, where it
   * is known (black in a text box; in a table, its style's). `theme`: only words that have one of these colors take it.
   */
  private recoloredRuns(saved: TextRun[] | undefined, now: TextRun[] | undefined, plain: string | undefined, theme?: Set<string>): TextRun[] | null {
    if (!Array.isArray(saved) || !now || saved.map((r) => r.text).join('') !== now.map((r) => r.text).join('')) return null;
    // (both have the same text: the run of `now` a character is in is found going on from the one before)
    let pos = 0, k = 0, end = now[0]?.text.length ?? 0;
    return saved.map((kept) => {
      const at = pos + kept.text.search(/\S/);
      pos += kept.text.length;
      if (kept.link || !kept.text.trim()) return kept;
      while (at >= end && k < now.length - 1) end += now[++k].text.length; // bounded: k goes up each time, to the last run
      const read = now[k], line = read?.outline?.toLowerCase();
      const r = theme && kept.outline && line && theme.has(line) && line !== kept.outline.toLowerCase() ? { ...kept, outline: line } : kept;
      if (r.noFill) return r;
      const own = read?.color?.toLowerCase(), c = own ?? plain;
      if (c === (r.color?.toLowerCase() ?? plain) || (theme && c !== undefined && !theme.has(c))) return r;
      const { color: _, ...rest } = r;
      // (black is written out where words with no color have another, as in the white heading row of a table)
      return finishRunKept(own === undefined ? rest : { ...rest, color: own });
    });
  }

  /** Captions read back as this program saved them (their text and look unchanged in PowerPoint). */
  private savedCaptions = new WeakSet<object>();

  private ourText(tag: string | undefined, sp: Element, box: Rect & { rot: number }, ph: PhInfo | null, from: Element[]): Omit<Caption, 'id'> | null {
    if (!tag) return null;
    let saved: { c: Caption; plain: string; at?: number[]; o?: number[]; pr?: string };
    try {
      saved = JSON.parse(tag);
    } catch {
      return null;
    }
    // (a tag that is JSON but not one of ours, null or a number, is no text of ours: never a failed open)
    if (!saved || typeof saved !== 'object' || typeof saved.plain !== 'string' || !saved.c || typeof saved.c !== 'object') return null;
    // (only what is sound of it, each field checked as a pasted caption's; without its place or its text it is read as PowerPoint has it)
    saved.c = storedFields('captions', saved.c) as Caption;
    const places = (v: unknown, n: number) => v === undefined || (Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Math.abs(x) <= MAX_PLACE));
    if (saved.c.x === undefined || saved.c.y === undefined || !saved.c.runs || !places(saved.at, 4) || !places(saved.o, 2)) { this.warnings.add(DAMAGED_WARNING); return null; }
    const now = this.plainAs(sp, saved.plain);
    if (now !== saved.plain) return null;
    if (typeof saved.pr === 'string' && saved.pr !== textPrint(kid(sp, 'txBody'))) {
      const theirs = turned(this.text(sp, box, ph, from), box);
      if (!theirs) return null;
      // what PowerPoint has no place for: groups, order, steps, ties to structures, chemistry
      const own: Partial<Caption> = {};
      for (const k of OWN_CAPTION_KEYS) if (saved.c?.[k] !== undefined) (own as Record<string, unknown>)[k] = saved.c[k];
      return { ...theirs, ...own, runs: this.ownLinks(theirs.runs, saved.c?.runs) };
    }
    const c: Omit<Caption, 'id'> & { id?: number } = { ...saved.c };
    delete c.id;
    const high = c.boxH, wide = c.wrap;
    // (its name and Hide as PowerPoint now has them: unhidden or renamed there stays so)
    paneNow(c, sp);
    this.savedCaptions.add(c);
    if (Array.isArray(c.runs)) {
      const plain = c.ph ? undefined : '#000000', theme = this.themeColorsNow(kid(sp, 'txBody'), c.runs, plain);
      const moved = theme && this.recoloredRuns(c.runs, this.text(sp, box, ph, from)?.runs, plain, theme);
      c.runs = this.relink(moved ?? c.runs, sp, now);
    }
    if (saved.at?.length === 4 && saved.o?.length === 2) {
      // where the text starts in its box, turned with the box about the box's middle (as PowerPoint turns it)
      const [, , w, h] = saved.at;
      const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
      const a = turnAbout({ x: box.x1 + saved.o[0], y: box.y1 + saved.o[1] }, mid, box.rot ?? 0);
      c.x = a.x;
      c.y = a.y;
      const rot = normDegrees(box.rot ?? 0);
      if (rot) c.rot = rot; else delete c.rot;
      const nw = box.x2 - box.x1, nh = box.y2 - box.y1;
      // (a kept frame's text is narrower than the frame by its insets: widened by as much as the frame)
      if (c.wrap !== undefined && Math.abs(nw - w) > 0.5) c.wrap = c.pbox || c.inBox ? Math.max(1, c.wrap + nw - w) : nw;
      if ((c.ph || c.fit) && Math.abs(nh - h) > 0.5) c.boxH = (c.pbox || c.inBox) && c.boxH !== undefined ? c.boxH + nh - h : nh;
      // (text in the middle or at the bottom of a box made taller or shorter there, or narrower or wider, whose lines are then others)
      if (c.inBox && (c.boxH !== high || c.wrap !== wide)) return this.reAnchored(c, ph);
    } else if (saved.at?.length === 4) {
      const [x, y, w, h] = saved.at;
      c.x += box.x1 - x;
      c.y += box.y1 - y;
      const nw = box.x2 - box.x1, nh = box.y2 - box.y1;
      if (c.wrap !== undefined && Math.abs(nw - w) > 0.5) c.wrap = nw;
      if ((c.ph || c.fit) && Math.abs(nh - h) > 0.5) c.boxH = nh;
    }
    return c;
  }

  /** Text saved here put in its box again, the box resized in PowerPoint since. */
  private reAnchored(c: Omit<Caption, 'id'>, ph: PhInfo | null): Omit<Caption, 'id'> {
    const next = putInBox(c, ph ? textStyles(this.masterOut, this.curLayout)[phKind(ph.type)] : undefined, this.masterOut.drawing.captionSize);
    if (next !== c && this.savedCaptions.has(c)) this.savedCaptions.add(next);
    return next;
  }

  /** The color of an outline, a picture's border or a table's line: its own, or, as a line here has one color, a gradient's (mainStop; said so); null for another kind. */
  private lineColor(ln: Element | null): string | null {
    const solid = kid(ln, 'solidFill');
    if (solid) return this.color(solid);
    const last = this.color(mainStop(kid(ln, 'gradFill')));
    if (last) this.warnings.add(LINE_GRADIENT_WARNING);
    return last;
  }

  /** How a shape is filled and outlined (its own settings, else its theme style). */
  private look(sp: Element, spPr: Element | null): { fill: string | null; line: string | null; width: number; dashed: boolean; dotted?: boolean; shaded: boolean; lineClear: number } {
    const style = kid(sp, 'style');
    let fill: string | null = null;
    let shaded = false;
    if (kid(spPr, 'solidFill')) fill = this.color(kid(spPr, 'solidFill'));
    else if (kid(spPr, 'gradFill')) {
      // shaded: light to the full colour (the last stop that shows)
      fill = this.color(mainStop(kid(spPr, 'gradFill')));
      shaded = true;
    } else if (kid(spPr, 'pattFill')) {
      fill = this.color(kid(spPr, 'pattFill', 'fgClr'));
      this.warnings.add('Patterned fills came in as plain colors.');
    } else if (!kid(spPr, 'noFill') && !kid(spPr, 'blipFill')) {
      const ref = kid(style, 'fillRef');
      if (ref && ref.getAttribute('idx') !== '0') fill = this.color(ref);
      // (a line or connector shows no fill)
      if (sp.localName !== 'cxnSp') {
        if (kid(spPr, 'grpFill')) { if (groupFilled(sp)) this.warnings.add(GROUP_FILL_WARNING); }
        else if (FANCY_FILLS.has(this.themeFill(Number(ref?.getAttribute('idx') ?? 0))?.localName ?? '')) this.warnings.add(THEME_FILL_WARNING);
      }
    }
    const ln = kid(spPr, 'ln');
    // (what the outline doesn't say itself is the theme line's that its style names, ECMA-376 Part 1, 20.1.4.2.19
    // lnRef, idx counted from 1; and a line's width is 9525 EMU, 0.75 pt, where nothing gives one, 20.1.2.2.24 ln)
    const themed = kids(kid(this.themeFills, 'lnStyleLst'), 'ln')[Number(kid(style, 'lnRef')?.getAttribute('idx') ?? 0) - 1] ?? null;
    let line: string | null = null, lineClear = 0;
    if (kid(ln, 'solidFill')) { line = this.lineColor(ln); lineClear = fillClear(ln); }
    // (no more see-through than its least see-through stop)
    else if (kid(ln, 'gradFill')) { line = this.lineColor(ln); lineClear = gradClear(ln); }
    else if (!kid(ln, 'noFill')) {
      const ref = kid(style, 'lnRef');
      if (ref && ref.getAttribute('idx') !== '0') { line = this.color(ref); lineClear = clearOf(clrOf(ref)) || fillClear(themed); }
    }
    const w = ln?.getAttribute('w') ?? themed?.getAttribute('w');
    // (an empty a:custDash is a solid line, over the theme's)
    const dashOf = (l: Element | null | undefined) => kid(l, 'prstDash')?.getAttribute('val') ?? (kid(l, 'custDash') ? customDash(l) ?? 'solid' : undefined);
    const dash = dashOf(ln) ?? dashOf(themed);
    return { fill, line, width: w ? fromEmuOr(w, 0.75) : 0.75, dashed: !!dash && dash !== 'solid', dotted: dash === 'sysDot' || dash === 'dot', shaded, lineClear };
  }

  /** A line or connector: an arrow when it has a head, else a line. */
  private line(el: Element, spPr: Element | null, t: Xf, doc: Doc): void {
    const box = boxOf(kid(spPr, 'xfrm'), t, () => this.warnings.add(BOX_WARNING));
    if (!box) return;
    const look = this.look(el, spPr);
    if (!look.line) return;
    const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? 'line';
    if (!/^(line|lineInv|straightConnector1)$/.test(prst)) this.warnings.add('Bent and curved connectors came in straight.');
    const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    // (lineInv runs from the bottom left to the top right of its box: a line flipped up and down)
    const flipV = prst === 'lineInv' ? !box.flipV : box.flipV;
    // a turned line: its ends turned about the middle of its box
    const a = turnAbout({ x: box.flipH ? box.x2 : box.x1, y: flipV ? box.y2 : box.y1 }, mid, box.rot);
    const b = turnAbout({ x: box.flipH ? box.x1 : box.x2, y: flipV ? box.y1 : box.y2 }, mid, box.rot);
    const ln = kid(spPr, 'ln');
    const end = (n: string) => {
      const e = kid(ln, n);
      const type = e?.getAttribute('type');
      return type && type !== 'none' ? e : null;
    };
    // PowerPoint's "head end" is the start of the line and its "tail end" the end
    const atStart = end('headEnd'), atEnd = end('tailEnd');
    if (atStart || atEnd) {
      const lw = look.width;
      const head = atEnd ?? atStart!;
      const len = END_SIZE[head.getAttribute('len') ?? 'med'] ?? 1;
      const wid = END_SIZE[head.getAttribute('w') ?? 'med'] ?? 1;
      const [tail, tip] = atEnd ? [a, b] : [b, a];
      const arrow: Omit<Arrow, 'id'> = {
        tail, head: tip, headStyle: 'full', tailStyle: atStart && atEnd ? 'full' : 'none',
        headType: head.getAttribute('type') === 'arrow' ? 'angle' : 'solid',
        line: look.dashed ? 'dashed' : 'solid', noGo: false, equilibrium: false, sweep: 0,
        headLength: Math.max(lw, 0.5) * 10 * len, headWidth: Math.max(lw, 0.5) * 2.5 * wid, ppt: true,
      };
      if (look.line.toLowerCase() !== '#000000') arrow.color = look.line;
      if (Math.abs(lw - doc.style.lineWidth) > 0.05) arrow.lineWidth = lw;
      doc.addArrow(arrow);
      return;
    }
    if (this.ourShape(this.curPath, el, spPr, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, doc)) return;
    const sh: Omit<Shape, 'id'> = { kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, ppt: true };
    if (look.line.toLowerCase() !== '#000000') sh.color = look.line;
    if (look.dashed) sh.dashed = true;
    if (look.dotted) sh.dotted = true;
    if (look.lineClear) sh.lineTransparency = look.lineClear;
    if (look.width > 1.75 * doc.style.lineWidth) sh.bold = true;
    // (its width as the file has it, where it isn't the drawing's or its bold one, as a box's outline; one of no width is a hairline in PowerPoint)
    if (Math.abs(look.width - (sh.bold ? 2.5 : 1) * doc.style.lineWidth) > 0.01) sh.lineWidth = Math.max(HAIRLINE, +look.width.toFixed(2));
    doc.addShape(sh);
  }

  /** PowerPoint text as a caption, with the formatting PowerPoint would show. */
  private text(sp: Element, box: Rect, ph: PhInfo | null, from: Element[]): Omit<Caption, 'id'> | null {
    const body = kid(sp, 'txBody');
    const title = !!ph && isTitle(ph.type);
    const txStyles = kid(this.styleMaster.doc.documentElement, 'txStyles');
    const chain: Chain = [kid(body, 'lstStyle'), ...from.map((e) => kid(e, 'txBody', 'lstStyle'))];
    // (the shape's own part of the chain, and its style's text color and font: not a placeholder's)
    const ownChain = chain.slice();
    const fontRef = ph ? null : kid(sp, 'style', 'fontRef');
    if (ph) chain.push(kid(txStyles, title ? 'titleStyle' : 'bodyStyle'));
    else chain.push(this.defaultText, kid(txStyles, 'otherStyle'));
    const bodyPrs = [kid(body, 'bodyPr'), ...from.map((e) => kid(e, 'txBody', 'bodyPr'))];
    const bp = (k: string) => bodyPrs.map((b) => b?.getAttribute(k) ?? null).find((v) => v !== null) ?? null;
    // a text box that shrinks its text to fit keeps its own sizes (it is shrunk here as there);
    // a placeholder's text comes in at the size PowerPoint shrank it to
    const shrinks = !ph && !!kid(bodyPrs[0], 'normAutofit');
    // (1 % to 100 %, ST_TextFontScalePercent; out of that range is damage, read as the nearest)
    const scale = shrinks ? 1 : Math.max(0.01, Math.min(1, dmlFraction(kid(bodyPrs[0], 'normAutofit')?.getAttribute('fontScale'), 1)));
    const kind = ph ? phKind(ph.type) : null;
    const base = kind ? textStyles(this.masterOut, this.curLayout)[kind] : undefined;

    const runs: TextRun[] = [];
    const paras: ParaStyle[] = [];
    let lineSpacing: number | undefined, lineHeight: number | undefined;
    const ps = paragraphsOf(body);
    const mathAt: { at: number; i: number }[] = [];
    // each line, for the blank ones: the '\n' that starts it (none for the first) and the size and font of what ends it
    const lineAt: { nl: TextRun | null; from: number; size?: number; font?: string }[] = [{ nl: null, from: 0 }];
    const newLine = () => {
      const nl: TextRun = { text: '\n' };
      runs.push(nl);
      lineAt.push({ nl, from: runs.length });
    };
    const listChain = chain, listOwn = ownChain;
    ps.forEach((p, pi) => {
      const pPr = kid(p, 'pPr');
      const lvl = Math.max(0, Math.min(8, Math.trunc(Number(pPr?.getAttribute('lvl') ?? 0)) || 0));
      // (the paragraph's own settings for its text, a:pPr/a:defRPr, as python-pptx's paragraph font writes them: over the list styles', under a run's own)
      const says = !!kid(pPr, 'defRPr');
      const chain = says ? [pPr, ...listChain] : listChain, ownChain = says ? [pPr, ...listOwn] : listOwn;
      const para: ParaStyle = {};
      const algn = inherit(pPr, chain, lvl, (e) => e.getAttribute('algn'));
      const align: Justify = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : 'left';
      para.align = align;
      const bullet = inheritEl(pPr, chain, lvl, ['buNone', 'buChar', 'buAutoNum', 'buBlip']);
      const list = bullet?.localName === 'buChar' || bullet?.localName === 'buBlip' ? 'bullet' : bullet?.localName === 'buAutoNum' ? 'number' : undefined;
      if (list) {
        para.list = list;
        if (lvl) para.level = lvl;
        // its own bullet, or numbering, when not the level's usual
        if (bullet!.localName === 'buChar') {
          const font = inheritEl(pPr, chain, lvl, ['buFont', 'buFontTx']);
          const ch = bulletChar(bullet!.getAttribute('char') ?? '', font?.localName === 'buFont' ? font.getAttribute('typeface') ?? '' : '');
          if (ch && ch !== BULLETS[lvl % BULLETS.length]) para.bullet = ch;
        } else if (list === 'number') {
          const type = bullet!.getAttribute('type') ?? '';
          if (type !== ['arabicPeriod', 'alphaLcPeriod', 'romanLcPeriod'][lvl % 3] && autoNumLabel(type, 1)) para.numType = type;
          const at = Number(bullet!.getAttribute('startAt'));
          // (1 too: a list started again from 1, which the pass below keeps only where it does that)
          if (Number.isInteger(at) && at >= 1) para.startAt = at;
        }
      }
      // line spacing (21.1.2.2.5 lnSpc): the box's from its first paragraph, and a paragraph's own
      // where it differs from that (one paragraph at 150 % in a box at single spacing)
      {
        const ls = inheritEl(pPr, chain, lvl, ['lnSpc']);
        const pct = kid(ls, 'spcPct')?.getAttribute('val'), fixed = kid(ls, 'spcPts')?.getAttribute('val');
        const red = shrinks ? 0 : Math.min(1, Math.max(0, dmlFraction(kid(bodyPrs[0], 'normAutofit')?.getAttribute('lnSpcReduction'), 0)));
        // (within the schema's ranges, ECMA-376 part 1, 20.1.10.74 and 20.1.10.77: a damaged file's negative spacing isn't drawn)
        const own = fixed ? { pt: spacingPt(fixed) } : { pct: Math.min(132, Math.max(0, dmlFraction(pct, 1))) * (1 - red) };
        if (pi === 0) {
          if (own.pt !== undefined) lineHeight = own.pt;
          else if (own.pct !== 1) lineSpacing = own.pct;
        } else if (own.pt !== undefined ? own.pt !== lineHeight : lineHeight !== undefined || Math.abs(own.pct - (lineSpacing ?? 1)) > 1e-6) {
          if (own.pt !== undefined) { para.linePt = own.pt; para.lineRule = 'exact'; } else para.line = +own.pct.toFixed(3);
        }
      }
      // its own tab stops (21.1.2.2.13 tabLst)
      const tabs = kids(kid(pPr, 'tabLst'), 'tab').filter((t) => Number.isFinite(emuOf(t.getAttribute('pos') ?? '0'))).map((t) => {
        const al = t.getAttribute('algn');
        return { pos: +fromEmuOr(t.getAttribute('pos')).toFixed(2), kind: (al === 'ctr' ? 'center' : al === 'r' ? 'right' : al === 'dec' ? 'decimal' : 'left') as NonNullable<ParaStyle['tabs']>[number]['kind'] };
      });
      if (tabs.length) para.tabs = tabs;
      const marL = fromEmuOr(inherit(pPr, chain, lvl, (e) => e.getAttribute('marL')));
      const indent = fromEmuOr(inherit(pPr, chain, lvl, (e) => e.getAttribute('indent')));
      // what PowerPoint has that isn't read here (right to left, a bullet's colour, the margins it sets)
      const kept = readParaKept(pPr, !!list);
      if (kept) para.ppx = JSON.stringify(kept);
      // our lists put the marker one step in per level; anything further in is extra indent
      const pieces = unwrapAlt(kids(p)).filter((k) => k.localName === 'r' || k.localName === 'fld' || k.localName === 'br' || (k.localName === 'm' && k.namespaceURI === NS_A14));
      const firstSize = (() => {
        // (a paragraph with no text has the size of its first line break, or of its end mark)
        const first = pieces.find((k) => k.localName !== 'br') ?? pieces[0];
        if (!first) return runSizePt(inherit(kid(p, 'endParaRPr'), chain, lvl, (e) => e.getAttribute('sz'), true)) * scale;
        // (an equation's size is its own runs')
        const rPr = first?.localName === 'm' ? first.getElementsByTagNameNS(NS.a, 'rPr')[0] ?? null : kid(first, 'rPr');
        const v = inherit(rPr, chain, lvl, (e) => e.getAttribute('sz'), true) ?? kid(p, 'endParaRPr')?.getAttribute('sz') ?? null;
        return runSizePt(v) * scale;
      })();
      // space before and after: in points, or in lines of the paragraph's first size (a line being 1.2 sizes)
      const pts = (names: string[]) => {
        const el = inheritEl(pPr, chain, lvl, names);
        const v = kid(el, 'spcPts')?.getAttribute('val'), pct = kid(el, 'spcPct')?.getAttribute('val');
        return v ? spacingPt(v) : pct ? Math.round(Math.min(132, Math.max(0, dmlFraction(pct, 0))) * firstSize * 1.2 * 100) / 100 : null;
      };
      const before = pts(['spcBef']), after = pts(['spcAft']);
      if (before) para.spaceBefore = before;
      if (after) para.spaceAfter = after;
      const extra = (list ? marL + indent : marL) - (list ? lvl * 1.6 * firstSize : 0);
      if (extra > 1) para.indent = +extra.toFixed(2);
      // (a line with no text is as tall as its end says: the line break's or, for the last, the paragraph's end mark's,
      // ECMA-376 Part 1, 21.1.2.2.1 br and 21.1.2.2.3 endParaRPr)
      const endLine = (rPr: Element | null) => {
        const line = lineAt[lineAt.length - 1];
        if (runs.slice(line.from).some((r) => r.text)) return;
        line.size = Math.round(runSizePt(inherit(rPr, chain, lvl, (e) => e.getAttribute('sz'), true)) * scale * 10) / 10;
        line.font = this.font(inheritEl(rPr, chain, lvl, ['latin'], true)?.getAttribute('typeface') ?? null, title);
      };
      if (pi > 0) newLine();
      paras.push(para);
      for (const k of pieces) {
        if (k.localName === 'br') {
          endLine(kid(k, 'rPr'));
          newLine();
          // (a line of the same paragraph, not a paragraph of its own: no space between the lines, as one set
          // in PowerPoint's a:br, ECMA-376 Part 1, 21.1.2.2.1; `soft` is how a line break is kept here)
          paras.push(list ? { ...para, cont: true, soft: true } : { ...para, soft: true });
          continue;
        }
        // an equation in text that isn't placed as one (a table cell's) comes in as its text, as Word's reader does
        const mathTex = k.localName === 'm' && !this.inlineMath ? Array.from(k.getElementsByTagNameNS(NS_M, 'oMath')).map((x) => ommlToTex(x)).join(' ') : null;
        if (mathTex !== null && !mathTex.trim()) continue;
        if (mathTex !== null) this.warnings.add(this.inCell ? 'Equations in PowerPoint table cells came in as plain text.' : 'Some equations in PowerPoint text came in as plain text.');
        if (k.localName === 'm' && mathTex === null) {
          // the equation's room: en spaces as wide as it (it is drawn over them)
          const size = Math.max(0.1, Math.round(firstSize * 10) / 10);
          const i = this.inlineMath!.list.findIndex((e) => e.m === k);
          if (i < 0) continue;
          mathAt.push({ at: runs.reduce((n, r) => n + r.text.length, 0), i });
          // (at most 10,000 of them: for an equation wider than that many, they are spaced out, so the room is still as wide
          // as it; at the text's size, as larger ones would move the line's other text down)
          const w = this.inlineMath!.list[i].w;
          const n = Math.min(10000, Math.max(1, Math.ceil(w / (size / 2)) || 1));
          const short = Number.isFinite(w) ? w / n - size / 2 : 0;
          runs.push({ text: '\u2002'.repeat(n), size, ...(short > 0 ? { spacing: Math.min(4000, Math.ceil(short * 1e4) / 1e4) } : {}) });
          continue;
        }
        const rPr = mathTex !== null ? k.getElementsByTagNameNS(NS.a, 'rPr')[0] ?? null : kid(k, 'rPr');
        const get = (a: string) => inherit(rPr, chain, lvl, (e) => e.getAttribute(a), true);
        // (its font: its own, or its list style's, its shape style's, its layout's or its master's)
        const styleFont = fontRef?.getAttribute('idx') === 'major' ? '+mj-lt' : fontRef?.getAttribute('idx') === 'minor' ? '+mn-lt' : null;
        const faceOf = (own: Element | null) => inheritEl(own, ownChain, lvl, ['latin'], true)?.getAttribute('typeface') ?? styleFont ?? inheritEl(null, chain.slice(ownChain.length), lvl, ['latin'], true)?.getAttribute('typeface') ?? null;
        const symbol = mathTex === null && isSymbolFont(faceOf(rPr) ?? undefined);
        const r: TextRun = { text: mathTex !== null ? mathText(mathTex) : runText(k, symbol) };
        // a slide number or date field stays one (PowerPoint fills it in again)
        const ftype = k.localName === 'fld' ? k.getAttribute('type') ?? '' : '';
        if (/^(slidenum|datetime\d*)$/.test(ftype)) r.field = ftype;
        const sz = get('sz');
        r.size = runSizePt(sz) * scale;
        r.size = Math.round(r.size * 10) / 10;
        if (get('b') === '1' || get('b') === 'true') r.bold = true;
        // (Bold turned off in a table cell, whose style may turn it on: unstyle keeps it where it does)
        else if (this.inCell && inherit(rPr, ownChain, lvl, (e) => e.getAttribute('b'), true) !== null) r.bold = false;
        if (get('i') === '1' || get('i') === 'true') r.italic = true;
        const u = get('u');
        // the underline's kind by Word's name for it, and a double line through (21.1.2.3.9)
        if (u && u !== 'none') { r.underline = true; const kind = wordUnderline(u); if (kind) r.ukind = kind; }
        const strike = get('strike');
        if (strike && strike !== 'noStrike') r.strike = true;
        if (strike === 'dblStrike') r.dstrike = true;
        const cap = get('cap');
        if (cap === 'all') r.allCaps = true;
        else if (cap === 'small') r.smallCaps = true;
        const hl = this.color(inheritEl(rPr, chain, lvl, ['highlight'], true));
        if (hl) r.highlight = hl;
        const lang = get('lang');
        if (lang && lang !== 'en-US') r.lang = lang;
        // (hundredths of a point, or a length with its unit, as Strict files may have it: 20.1.10.74 ST_TextPoint)
        const spcIs = get('spc') ?? '', spc = /[a-z]$/.test(spcIs.trim()) ? fromEmuOr(spcIs) : /^[+-]?\d+(\.\d+)?$/.test(spcIs.trim()) ? Number(spcIs) / 100 : 0;
        // (its range is 4,000 points each way)
        if (spc && Math.abs(spc) <= 4000) r.spacing = +spc.toFixed(4);
        if (get('kern') === '0') r.noKern = true;
        const bl = dmlFraction(get('baseline'), 0);
        if (bl < 0) r.sub = true;
        else if (bl > 0) r.sup = true;
        // a shape's own text formatting, then its style's (fontRef: the white text on a filled
        // shape), then the deck's
        const fillEl = inheritEl(rPr, ownChain, lvl, ['solidFill'], true) ?? (fontRef?.firstElementChild ? fontRef : null) ?? inheritEl(null, chain.slice(ownChain.length), lvl, ['solidFill'], true);
        const color = this.color(fillEl) ?? '#000000';
        // (a table cell's text with no color of its own has its table style's: unstyle gives it one where there is none)
        if (!this.inCell || inheritEl(rPr, ownChain, lvl, ['solidFill'], true)) r.color = color;
        // the Font box's text effects: no fill, a see-through fill, an outline, a shadow
        if (rPr) {
          if (kid(rPr, 'noFill')) r.noFill = true;
          const clear = Math.round(clearOf(clrOf(kid(rPr, 'solidFill'))) * 100) / 100;
          if (clear) r.transparency = clear;
          const ln = kid(rPr, 'ln');
          const lnCol = ln && !kid(ln, 'noFill') ? this.color(kid(ln, 'solidFill')) : undefined;
          if (lnCol) {
            r.outline = lnCol;
            const w = fromEmuOr(ln!.getAttribute('w'));
            if (w && Math.abs(w - 0.75) > 0.01) r.outlineW = Math.round(w * 100) / 100;
          }
          if (effectsIn(rPr)?.querySelector('outerShdw')) r.shadow = true;
        }
        // (the signs of the Symbol font are read as the characters they are, in the font around them: the theme's where that is Symbol too)
        const face = faceOf(symbol ? null : rPr);
        r.font = this.font(symbol && isSymbolFont(face ?? undefined) ? null : face, title);
        const link = this.hlinkOf(kid(rPr, 'hlinkClick'));
        if (link) {
          r.link = link;
          Object.assign(r, this.linkLook(kid(rPr, 'hlinkClick'), r.color));
        }
        // what PowerPoint has that isn't read here (a gradient, glow, a double underline, a theme font...)
        const keptRun = readRunKept(rPr);
        if (keptRun) r.pfx = JSON.stringify(keptRun);
        // (a line break inside the run's text, _x000B_: a line of the same paragraph, as an a:br is above)
        if (mathTex === null && r.text.includes('\n')) {
          r.text.split('\n').forEach((piece, j) => {
            if (j) { endLine(rPr); newLine(); paras.push(list ? { ...para, cont: true, soft: true } : { ...para, soft: true }); }
            if (piece) runs.push({ ...r, text: piece });
          });
          continue;
        }
        runs.push(r);
      }
      endLine(kid(p, 'endParaRPr'));
    });
    // (a blank line's size is that of the '\n' that starts it; a blank first line's, which none starts, that of the text's
    // first character, the '\n' after it, where that starts a line with text: with two blank lines first, that '\n' has the
    // second's size, and the first has it too)
    lineAt.forEach((l) => {
      if (l.size === undefined) return;
      const nl = l.nl ?? (lineAt[1]?.size === undefined ? lineAt[1]?.nl : undefined);
      if (nl) Object.assign(nl, { size: l.size }, l.font ? { font: l.font } : {});
    });
    // a list's start kept only where it starts again (PowerPoint puts it on every item: an item
    // with the same start as the one before goes on counting). Counted once through with the starts
    // as PowerPoint has them, not again for each paragraph, which took quadratic time, and not with
    // the starts already taken off, which had every other item start again (coordinators #235).
    const counter = new ListCounter();
    const starts = paras.map((p) => {
      if (!p.startAt) { counter.step(p); return true; }
      const { startAt: _, ...bare } = p;
      const n = counter.clone().step(bare).n;
      return counter.step(p).n !== n;
    });
    paras.forEach((p, i) => { if (!starts[i]) delete p.startAt; });
    if (!ph && !runs.some((r) => r.text.trim())) return null;
    // formatting the master gives is left to the master; plain text keeps what it needs
    let out = merge(runs);
    if (base) out = stripBase(out, base);
    else out = out.map((r) => {
      const x = { ...r };
      if (x.color === '#000000' && !this.inCell) delete x.color;
      if (x.font === 'Arial') delete x.font;
      return x;
    });
    // (what each run kept, with its looks as they are now, to tell later whether they were changed)
    out = out.map(finishRunKept);
    // the box: inside its margins
    const ins = (k: string, d: number) => {
      const v = bp(k);
      return v === null ? d : fromEmuOr(v, d);
    };
    const l = ins('lIns', 7.2), tI = ins('tIns', 3.6), rI = ins('rIns', 7.2), bI = ins('bIns', 3.6);
    const w = box.x2 - box.x1 - l - rI;
    const justify: Justify = paras[0]?.align ?? 'left';
    for (const p of paras) if (p.align === justify) delete p.align;
    paras.forEach((p, i) => { paras[i] = finishParaKept(p, justify); });
    const c: Omit<Caption, 'id'> = { x: box.x1 + l, y: 0, runs: out, justify };
    if (paras.some((p) => Object.keys(p).length)) c.paras = paras;
    if (lineHeight) c.lineHeight = lineHeight;
    else if (lineSpacing) c.lineSpacing = +lineSpacing.toFixed(3);
    const wrapNone = bp('wrap') === 'none';
    const sizeFor = base?.size ?? this.masterOut.drawing.captionSize;
    const full = base ? { ...c, runs: out.map((r) => ({ ...base, ...dropUndefined(r) }) as TextRun) } : c;
    if (!wrapNone || ph) c.wrap = Math.max(1, w);
    else {
      const natural = layoutText({ ...full, single: PPT_SINGLE }, sizeFor, arialMeasure).boxWidth;
      if (justify !== 'left' || natural > w) {
        c.wrap = Math.max(w, natural);
        // (wider than its box, it runs out of it as it is aligned: both ways in the middle, to the left from the right)
        c.x -= (c.wrap - w) * OUT_LEFT[justify];
      }
    }
    const numCol = Number(bp('numCol') ?? 1);
    if (numCol > 1 && c.wrap !== undefined) {
      c.cols = Math.min(16, Math.round(numCol));
      const gap = fromEmuOr(bp('spcCol'));
      if (gap > 0) c.colGap = +gap.toFixed(2);
    }
    if (!kind) {
      if (shrinks) c.fit = 'shrink';
      // (a box with no AutoFit of its own keeps its size in PowerPoint, as with noAutofit: 21.1.2.1.1)
      else if (kid(bodyPrs[0], 'noAutofit') || (bodyPrs[0] && !kid(bodyPrs[0], 'spAutoFit'))) c.fit = 'fixed';
      if (c.fit) c.boxH = Math.max(1, box.y2 - box.y1 - tI - bI);
    }
    if (kind) {
      c.ph = kind;
      c.boxH = box.y2 - box.y1;
      if (!c.runs.some((r) => r.text.trim())) {
        c.runs = [];
        // (a bulleted list, unless its layout's first level has no bullet: Picture with Caption's caption)
        c.paras = kind === 'body' && inheritEl(null, chain, 0, ['buNone', 'buChar', 'buAutoNum', 'buBlip'])?.localName !== 'buNone' ? [{ list: 'bullet' }] : undefined;
        if (!c.paras) delete c.paras;
      }
    }
    // (lines spaced as PowerPoint spaces them)
    const vert = bp('vert') ?? '', turned = { ...(kind ? { ph: kind } : {}), ...(ROTATED_VERTS.has(vert) || vert === 'vert270' ? { dir: vert } : {}) };
    const lay = layoutText({ ...full, ...turned, wrap: c.wrap, single: PPT_SINGLE }, sizeFor, arialMeasure);
    const first = lay.lines[0] ? lay.lines[0].ascent / ASCENT : sizeFor;
    const anchor = bp('anchor') ?? 't';
    const room = box.y2 - box.y1 - tI - bI;
    const height = lay.lines.length ? lay.box.y2 - lay.box.y1 : 0;
    const shift = anchor === 'ctr' ? (room - height) / 2 : anchor === 'b' ? room - height : 0;
    c.y = box.y1 + tI + shift + PPT_ASCENT * first;
    // where it is in its box, for the text to be put there again when it changes: a placeholder's
    // margins, and the middle or bottom of a box that keeps its size (its height here is inside them)
    const at: BoxText = { l, t: tI, r: rI, b: bI, ...(anchor === 'ctr' || anchor === 'b' ? { anchor } : {}) };
    if (kind) {
      // (with no text, where its first line will be)
      if (!c.runs.length) c.y = box.y1 + inBoxDy(c, at, base, sizeFor);
      c.inBox = { ...at, dy: c.y - box.y1 };
    } else if (c.boxH !== undefined && at.anchor) c.inBox = { l: 0, t: 0, r: 0, b: 0, anchor: at.anchor, dy: c.y - box.y1 - tI };
    if (this.inlineMath && lay.lines.length) {
      for (const { at: n, i } of mathAt) {
        const at = caretPos(lay, n), line = lay.lines[at.line];
        const size = line.size || sizeFor;
        this.inlineMath.at[i] = { x: c.x + at.x, y: c.y + line.y - lay.lines[0].y - size * 0.3 };
      }
    }
    return c;
  }
}

/** The number the box behind a shape's text has among the slide's animation targets: none a file can give (its ids are from 0 up). */
const boxSpid = (spid: number) => -1 - spid;
/** PowerPoint's own link colour, for a theme without one. */
const HLINK = '#0563C1';
/** Our links PowerPoint keeps as show jumps. */
const SHOW_JUMPS = new Set(['#first', '#last', '#next', '#prev', '#return', '#end']);
/** PowerPoint's show jumps (ppaction://hlinkshowjump?jump=…) as links here. */
const SHOW_JUMP_OF: Record<string, string> = { firstslide: '#first', lastslide: '#last', nextslide: '#next', previousslide: '#prev', lastslideviewed: '#return', endshow: '#end' };
/** A link saved here to a slide that is no longer in the file. */
const GONE = Symbol('gone');
/** A design shape's look: taken from PowerPoint when its fill, outline or effects were changed there. */
// duplicate-ok: what PowerPoint can change; the Format Painter's list also has what only this program has
const GEO_LOOK_KEYS = ['color', 'filled', 'fill', 'fillColor', 'fill2', 'gradAngle', 'gradRadial', 'shadeSteps', 'pattern', 'patternColor', 'patternSize', 'patternTransparency', 'patternClear', 'fade', 'transparency', 'lineWidth', 'lineTransparency', 'bold', 'dashed', 'dotted', 'hashSpacing', 'shadow', 'shadowBetween', 'shadowSize', 'shadowBlur', 'shadowAngle', 'shadowColor', 'shadowOpacity', 'glow', 'softEdge', 'reflection', 'bevel', 'picFill'] as const;
/** A text box's settings PowerPoint has no place for, kept from our tag when PowerPoint's text is read. */
const OWN_CAPTION_KEYS = ['piece', 'ole', 'grp', 'grpPath', 'grpName', 'stack', 'attach', 'ignoreWarnings', 'ignored', 'chem', 'results'] as const;

const dropUndefined = (r: TextRun): Partial<TextRun> => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));

/** Join neighbouring runs formatted alike (a paragraph break joins the run before it). */
/**
 * Links to slides as their places (#slide-n=2): links PowerPoint made are read that way, and links
 * kept in our own tags name the slide's id when it was saved (#slide=7), turned into its place here.
 */
function placeSlideLinks(slides: PptxSlide[], ids: Map<number, number>, place: (k: number) => number = (k) => k): void {
  const fix = (v: string): string | null => {
    // a link PowerPoint made, by its slide's place in the file: its place once canvases' keyframe slides are one
    const n = /^#slide-n=(\d+)$/.exec(v);
    if (n) { const i = place(Number(n[1])); return i < 0 || i === Number(n[1]) ? null : `#slide-n=${i}`; }
    const m = /^#slide=(\d+)$/.exec(v);
    const i = m ? ids.get(Number(m[1])) : undefined;
    return i === undefined || i < 0 ? null : `#slide-n=${i}`;
  };
  // (looked for value by value, not by writing out the slide, pictures and all, as one string)
  for (const s of slides) s.contents = relinkValues(s.contents, fix) as Contents;
}

/**
 * Neighboring runs that look the same as one. A '\n' goes with the run before it, unless it has a size of its own (a blank
 * line's); with `done` (runs merged before, whose '\n' without a size has the usual one) only where it looks the same.
 */
function merge(runs: TextRun[], done = false): TextRun[] {
  const same = (a: TextRun, b: TextRun) => {
    const ka = Object.keys(a).filter((k) => k !== 'text'), kb = Object.keys(b).filter((k) => k !== 'text');
    return ka.length === kb.length && ka.every((k) => (a as unknown as Record<string, unknown>)[k] === (b as unknown as Record<string, unknown>)[k]);
  };
  const out: TextRun[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.text === '\n' && last && !done && (r.size === undefined || r.size === last.size)) last.text += '\n';
    else if (last && same(last, r)) last.text += r.text;
    else out.push({ ...r });
  }
  return out.filter((r) => r.text !== '');
}

/**
 * Size a ChemDraw object's drawing (changes `src`) as PowerPoint shows the object, in `box`, and
 * return the move that puts it there; null when it has nothing in it. ChemDraw makes the object
 * the drawing's BoundingBox plus a small margin, and PowerPoint keeps that size as imgW and imgH,
 * so the scale is the box's size over that one (labels and lines too, as PowerPoint scales the
 * picture); without them, the drawing's own size is used.
 */
export function placeChemdraw(src: Doc, cdxml: string, box: Rect, img: { w: number; h: number }, style: DocStyle): ((p: Vec) => Vec) | null {
  const own = src.bounds();
  if (!own) return null;
  const m = /<CDXML\b[^>]*?\sBoundingBox="([^"]+)"/.exec(cdxml);
  const bb = m ? m[1].trim().split(/\s+/).map(Number) : [];
  const was = bb.length === 4 && bb.every(Number.isFinite) && bb[2] > bb[0] && bb[3] > bb[1] ? { x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3] } : own;
  const w = box.x2 - box.x1, h = box.y2 - box.y1;
  const iw = img.w > 0 ? img.w : was.x2 - was.x1, ih = img.h > 0 ? img.h : was.y2 - was.y1;
  const k = Math.min(w / Math.max(1e-6, iw), h / Math.max(1e-6, ih));
  // labels, lines and text grow or shrink with it, with bonds or without
  // (a change of under 0.1 percent, which scalePasted leaves as it is, only moves it)
  const ks = Number.isFinite(k) && k > 0 && Math.abs(k - 1) >= 1e-3 ? k : 1;
  scalePasted(src, style, ks);
  const cx = ((was.x1 + was.x2) / 2) * ks, cy = ((was.y1 + was.y2) / 2) * ks;
  const nx = (box.x1 + box.x2) / 2, ny = (box.y1 + box.y2) / 2;
  return (p) => ({ x: p.x - cx + nx, y: p.y - cy + ny });
}

/** What belongs to one ChemDraw object on a slide. */
function oleItems(doc: Doc, id: number): Selection {
  const atoms = new Set<number>(), captions = new Set<number>(), arrows = new Set<number>(), shapes = new Set<number>(), bonds = new Set<number>();
  for (const a of doc.atoms.values()) if (a.ole?.id === id) atoms.add(a.id);
  for (const b of doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2)) bonds.add(b.id);
  for (const c of doc.captions.values()) if (c.ole?.id === id) captions.add(c.id);
  for (const r of doc.arrows.values()) if (r.ole?.id === id) arrows.add(r.id);
  for (const sh of doc.shapes.values()) if (sh.ole?.id === id) shapes.add(sh.id);
  return { atoms, bonds, captions, arrows, shapes };
}

/** Mark everything added to `doc` since id `from` as part of one ChemDraw object. */
/**
 * A thing read back from its tag with its name and Hide as PowerPoint's Selection Pane has them
 * now, not as saved: Hide is taken off (nameNew puts it back when the file still hides it), and
 * the saved name is kept only while the file has the same one (nameNew gives a name changed there).
 */
function paneNow<T extends { name?: string; hidden?: boolean }>(x: T, el: Element): T {
  const nv = kids(el).find((k) => /^nv/.test(k.localName));
  const now = kid(nv ?? null, 'cNvPr')?.getAttribute('name')?.trim() ?? '';
  if (x.name !== undefined && (typeof x.name !== 'string' || x.name.trim() !== now)) delete x.name;
  delete x.hidden;
  return x;
}

/** A frame's own name (not one PowerPoint made up, "Picture 3") and Hide in the Selection Pane, from its cNvPr. */
function paneOf(nv: Element | null | undefined): { name?: string; hidden?: true } {
  const given = nv?.getAttribute('name')?.trim() ?? '';
  return { ...(given && !PPT_NAME.test(given) ? { name: given } : {}), ...(isOn(nv?.getAttribute('hidden') ?? null) ? { hidden: true as const } : {}) };
}

function markOle(doc: Doc, from: number, ole: OleMark): void {
  // (every part of it has the name)
  if (ole.name !== undefined) ole.name = keptName(ole.name);
  const to = doc.idMark;
  const mine = (id: number) => id >= from && id < to;
  for (const a of [...doc.atoms.values()]) if (mine(a.id)) doc.updateAtom(a.id, { ole });
  for (const c of [...doc.captions.values()]) if (mine(c.id)) doc.updateCaption(c.id, { ole });
  for (const r of [...doc.arrows.values()]) if (mine(r.id)) doc.updateArrow(r.id, { ole });
  for (const sh of [...doc.shapes.values()]) if (mine(sh.id)) doc.updateShape(sh.id, { ole });
}

/**
 * Arrows made from `from` on with nothing else, from a hidden picture (split-slide's hiddenArrow): hidden
 * themselves, as arrows are here, with the picture's name on a single one. False when there is anything else, or several under one name.
 */
function hideArrows(doc: Doc, from: number, pane: { name?: string; hidden?: boolean }): boolean {
  if (!pane.hidden) return false;
  const arrows: Arrow[] = [];
  for (let id = from; id < doc.idMark; id++) {
    if (doc.atoms.has(id) || doc.captions.has(id) || doc.shapes.has(id)) return false;
    const r = doc.arrows.get(id);
    if (r) arrows.push(r);
  }
  // (a name for several of them stays with what they were together)
  if (pane.name && arrows.length > 1) return false;
  for (const r of arrows) doc.updateArrow(r.id, { hidden: true, ...(pane.name ? { name: pane.name } : {}) });
  return arrows.length > 0;
}

/** Atoms, captions and arrows hidden by themselves, by id (TAG.ownHidden). */
interface OwnHidden { a: Set<number>; c: Set<number>; r: Set<number> }

/**
 * What a hidden figure (an energy diagram, a Newman projection) holds, saved hidden object by object for PowerPoint
 * (split-slide), is hidden by the figure again and not on its own, so showing the figure shows all of it: but for the texts,
 * arrows and structures that were hidden by themselves too (`own`, TAG.ownHidden).
 */
function figureParts(doc: Doc, own: OwnHidden): void {
  for (const s of [...doc.shapes.values()]) {
    if (!s.hidden || !isFigureFrame(s)) continue;
    const held = frameMembers(doc, s.frame!);
    for (const id of held.captions) if (doc.captions.get(id)?.hidden && !own.c.has(id)) doc.updateCaption(id, { hidden: undefined });
    for (const id of held.arrows) if (doc.arrows.get(id)?.hidden && !own.r.has(id)) doc.updateArrow(id, { hidden: undefined });
    for (const id of held.atoms) {
      const ole = doc.atoms.get(id)?.ole;
      if (ole?.plain && ole.hidden && !ole.name && !own.a.has(id)) doc.updateAtom(id, { ole: undefined });
    }
  }
}

/** Read a PowerPoint file. Throws only when the file is not a PowerPoint file at all. */
/** LaTeX as it comes back from the Office Math written for it (to tell whether PowerPoint has changed an equation). */
function texOfOmml(tex: string): string {
  const doc = new DOMParser().parseFromString(`<m:oMath xmlns:m="${NS_M}">${toOmml(tex)}</m:oMath>`, 'application/xml');
  return ommlToTex(doc.documentElement);
}

export function readPptx(bytes: Uint8Array, options: PptxReadOptions = {}): PptxRead {
  return new Reader(bytes, options).read();
}

/** The slide master's settings from a file's tag, without those of a type they can't have (a damaged file): each is then its usual one. True when a drawing of the master or of a layout was left out. */
function cleanMaster(given: Record<string, unknown>): boolean {
  let leftOut = false;
  const thing = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const nums = (v: unknown, keys: string[]) => thing(v) && keys.every((k) => typeof v[k] === 'number');
  const parts: Record<string, (v: Record<string, unknown>) => boolean> = {
    atoms: (v) => nums(v, ['id', 'x', 'y']), bonds: (v) => nums(v, ['id', 'a1', 'a2']),
    captions: (v) => nums(v, ['id', 'x', 'y']) && Array.isArray(v.runs) && v.runs.every((x) => thing(x) && typeof x.text === 'string'),
    arrows: (v) => nums(v, ['id']) && nums(v.tail, ['x', 'y']) && nums(v.head, ['x', 'y']), shapes: (v) => nums(v, ['id', 'x1', 'y1', 'x2', 'y2']),
  };
  const contents = (v: unknown) => thing(v) && Object.entries(parts).every(([k, ok]) => { const list = v[k]; return Array.isArray(list) && list.every((x) => thing(x) && ok(x)); });
  // (a box's text styles and margins go into the saved master or layout as they are, so only sound ones are kept: the box itself stays)
  const styled = (v: unknown) => { if (Array.isArray(v)) for (const b of v) if (thing(b)) {
    if (b.lst !== undefined && !soundLevels(b.lst)) delete b.lst;
    if (b.vert !== undefined && !TEXT_VERTS.includes(b.vert as string)) delete b.vert;
    const t = b.text;
    if (t === undefined) continue;
    if (!thing(t) || !['l', 't', 'r', 'b'].every((k) => typeof t[k] === 'number' && Math.abs(t[k]) < 1e5)) delete b.text;
    else if (t.anchor !== undefined && t.anchor !== 'ctr' && t.anchor !== 'b') delete t.anchor;
  } };
  styled(given.phBoxes);
  // (the template's color maps go into the saved file as they are too: the twelve names, each with one of the theme's colors)
  const mapped = (v: unknown) => {
    if (!thing(v) || v.clrMap === undefined) return;
    const was = v.clrMap;
    if (thing(was)) v.clrMap = Object.fromEntries(COLOR_MAP_NAMES.filter((k) => typeof was[k] === 'string' && Object.hasOwn(USUAL_COLORS, was[k] as string)).map((k) => [k, was[k]]));
    else delete v.clrMap;
  };
  if (thing(given.art)) { mapped(given.art); if (thing(given.art.layouts)) Object.values(given.art.layouts).forEach(mapped); }
  // (the drawing as the check gives it, checked field by field as a pasted one is)
  const items = (v: Record<string, unknown>) => {
    if (v.items === undefined) return;
    const got = contents(v.items) ? storedContents(v.items) : null;
    if (got) v.items = got; else { delete v.items; leftOut = true; }
  };
  items(given);
  if (Array.isArray(given.layouts)) for (const l of given.layouts) if (thing(l)) {
    styled(l.boxes); styled(l.pics);
    // (a layout's own drawing with anything in it that isn't sound is left out: the layout stays)
    items(l);
  }
  if (thing(given.drawing)) given.drawing = soundStyle(given.drawing, { ...slideDrawingStyle() });
  const boxes = (v: unknown) => Array.isArray(v) && v.every((b) => thing(b) && typeof b.ph === 'string' && ['x', 'y', 'w', 'h'].every((k) => typeof b[k] === 'number'));
  const strings = (v: Record<string, unknown>, keys: string[]) => keys.every((k) => typeof v[k] === 'string');
  const sound: Record<string, (v: unknown) => boolean> = {
    bodyScale: (v) => Array.isArray(v) && v.length === 8 && v.every((k) => typeof k === 'number' && k > 0 && k <= 10),
    dateFixed: (v) => typeof v === 'string', template: (v) => typeof v === 'string',
    phBoxes: boxes,
    notesHF: (v) => thing(v) && strings(v, ['header', 'footer']) && (v.dateFixed === undefined || typeof v.dateFixed === 'string'),
    titleSlide: (v) => thing(v) && strings(v, ['background', 'titleColor', 'textColor']) && (v.footerColor === undefined || typeof v.footerColor === 'string'),
    layouts: (v) => Array.isArray(v) && v.every((l) => thing(l) && typeof l.id === 'string' && typeof l.name === 'string' && boxes(l.boxes) && (l.pics === undefined || (Array.isArray(l.pics) && l.pics.every((x) => nums(x, ['x', 'y', 'w', 'h']))))),
  };
  for (const [key, usual] of Object.entries(defaultMaster())) {
    if (['string', 'number', 'boolean'].includes(typeof usual)) sound[key] = (v) => typeof v === typeof usual;
  }
  for (const [key, ok] of Object.entries(sound)) if (given[key] !== undefined && !ok(given[key])) delete given[key];
  return leftOut;
}

const DAMAGED_WARNING = 'Some charts, tables, text or canvas slides saved in this file are damaged, so they came in as PowerPoint shows them.';

/** A slide's mark as a keyframe's slide (its tags), with the print of what it holds now. */
function readPart(tag: string | undefined, keep: string | undefined, tree: Element | null, lookNow: (legacy: boolean) => string, damaged: () => void, picture: (id: string) => string | null, themeColor: (name: string) => string | null): PartRead | null {
  if (!tag) return null;
  try {
    const o = JSON.parse(tag) as Partial<PartRead>;
    if (typeof o.uid !== 'string' || !Number.isInteger(o.index) || !Number.isInteger(o.count) || typeof o.print !== 'string') return null;
    let k: CanvasKeep | undefined;
    if (keep) {
      const c = JSON.parse(keep) as CanvasKeep;
      // the canvas's keyframes as a tag gives them, so only sound ones come back
      const canvas = c?.canvas ? readCanvasTag(canvasTag(c.canvas)) : null;
      // (its drawing checked as a pasted one is: with anything in it that isn't sound, the slides come in as they are)
      const contents = canvas ? storedContents(c.contents) : null;
      if (canvas && !contents) damaged();
      if (canvas && contents) {
        const { notesLook: nl, ...rest } = c;
        const notes = typeof c.notes === 'string' ? c.notes : '';
        // (the notes' formatting only while it is for these notes)
        k = { ...rest, contents, canvas, notes, ...(nl && nl.text === notes && Array.isArray(nl.runs) && nl.runs.every((r) => typeof r?.text === 'string') && nl.runs.reduce((n, r) => n + r.text.length, 0) === notes.length ? { notesLook: nl } : {}) };
      }
    }
    const look = typeof o.look === 'string' ? { look: o.look, lookNow: lookNow(!o.look.startsWith('v2.')) } : {};
    const theme = (o as { theme?: unknown }).theme;
    const recolored = !!theme && typeof theme === 'object' && Object.entries(theme).some(([name, was]) => { const now = themeColor(name); return typeof was === 'string' && now !== null && now.toLowerCase() !== was; });
    return { ...(recolored ? { recolored } : {}), uid: o.uid, index: o.index!, count: o.count!, print: o.print, now: tree ? slidePrint(tree, !o.print.startsWith('v2.')) : '', ...look, ...(tree && pictureReplaced(tree, (o as { pics?: unknown }).pics, picture) ? { repictured: true } : {}), ...(k ? { keep: k } : {}) };
  } catch {
    return null;
  }
}

/**
 * The slides with each canvas slide saved as a slide for each keyframe put back together: a run of
 * slides marked with one canvas, starting with the one that carries the canvas itself. Unless the
 * run was changed outside since (`edited`: a slide gone, added, moved or altered) and those
 * slides are wanted as they are. `place` says where each slide read went.
 */
function joinCanvases(slides: PptxSlide[], parts: (PartRead | null)[], want: 'canvas' | 'slides'): { slides: PptxSlide[]; place: number[]; edited: number; joined: number } {
  if (!parts.some((p) => p?.keep)) return { slides, place: slides.map((_, i) => i), edited: 0, joined: 0 };
  const out: PptxSlide[] = [];
  const place: number[] = [];
  let edited = 0, joined = 0;
  for (let i = 0; i < slides.length;) {
    const first = parts[i];
    if (!first?.keep || first.index !== 0) { place[i] = out.length; out.push(slides[i]); i++; continue; }
    let j = i + 1;
    while (j < slides.length && parts[j]?.uid === first.uid && !parts[j]?.keep) j++;
    const run = parts.slice(i, j) as PartRead[];
    // (its background, transition or Hide Slide changed counts too, in files that print them: coordinators #710)
    const changed = run.length !== first.count || run.some((p, k) => p.index !== k || p.print !== p.now || (p.look !== undefined && p.look !== p.lookNow) || p.repictured || p.recolored)
      // (only the first keyframe's slide is saved with notes: any on a later one were put there in PowerPoint)
      || slides.slice(i + 1, j).some((s) => !!s.notes || !!s.notesKept?.shapes?.length);
    if (changed) edited++;
    if (changed && want === 'slides') {
      for (let k = i; k < j; k++) { place[k] = out.length; out.push(slides[k]); }
      i = j;
      continue;
    }
    joined++;
    const keep = first.keep, s = slides[i];
    for (let k = i; k < j; k++) place[k] = out.length;
    out.push({
      layout: keep.layout, contents: keep.contents, notes: keep.notes, canvas: keep.canvas,
      ...(keep.anims?.length ? { anims: keep.anims } : {}),
      ...(keep.transition ? { transition: keep.transition } : {}), ...(keep.background ? { background: keep.background } : {}),
      ...(keep.hideGraphics ? { hideGraphics: true } : {}), ...(keep.hidden ? { hidden: true } : {}),
      // (the comments on every keyframe slide of the canvas, numbered afresh: each slide's start from 0; coordinators #232)
      ...(slides.slice(i, j).some((x) => x.comments?.length) ? { comments: slides.slice(i, j).flatMap((x) => x.comments ?? []).map((c, k) => ({ ...c, id: k })) } : {}), ...(s.hf ? { hf: s.hf } : {}),
      // (what the first slide carries for the canvas slide as it was: its references, their look and
      // list, its Zotero links and its own layout items)
      ...(s.refs ? { refs: s.refs } : {}), ...(s.refLook ? { refLook: s.refLook } : {}), ...(s.refList ? { refList: s.refList } : {}), ...(s.zotero ? { zotero: s.zotero } : {}),
      ...(s.ownItems ? { ownItems: true } : {}),
    });
    // its notes, as kept, with their formatting; or as PowerPoint has them, when their text or formatting
    // was changed there (a file's notes are read without the spaces they end in, and with \n line breaks)
    const last = out[out.length - 1];
    const trimmed = keep.notes.replace(/\r\n?/g, '\n').trimEnd();
    const keptLook = keep.notesLook ?? (s.notes === keep.notes ? s.notesLook : undefined);
    const looks = (t: string, l: NotesLook | undefined) => JSON.stringify(notesCharLooks(t, l).slice(0, s.notes.length));
    if (s.notes !== trimmed || looks(keep.notes, keep.notesLook) !== looks(s.notes, s.notesLook)) {
      last.notes = s.notes;
      if (s.notesLook) last.notesLook = s.notesLook; else delete last.notesLook;
      if (s.notesKept) last.notesKept = s.notesKept;
    } else {
      if (keptLook) last.notesLook = keptLook;
      if (s.notesKept) last.notesKept = s.notesKept;
    }
    i = j;
  }
  return { slides: out, place, edited, joined };
}

/** Files saved here: the shapes (by id) on the master and each layout that are the template's artwork, and whether the theme is the template's. */
export interface ArtIds { theme?: boolean; master?: number[]; layouts?: Record<string, number[]> }

/** What a file saved here wrote as the master's fonts, sizes and colors (PowerPoint's changes to them win when it is read). */
export interface MasterPrint { titleFont?: string; bodyFont?: string; titleSize?: number; bodySize?: number; bodyLevels?: string; titleBold?: boolean; titleColor?: string; textColor?: string; background?: string }

/** Office's standard theme colors, for one of a theme's that can't be read. */
const USUAL_COLORS: Record<string, string> = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' };
/** PowerPoint's usual color map: light backgrounds, dark text. */
const USUAL_CLRMAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink' };
/** The names a color map gives (ECMA-376 Part 1, 19.3.1.6 clrMap): the only attributes of one that are read, and so written back. */
const COLOR_MAP_NAMES = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
/** A color map's names (clrMap, overrideClrMapping), without anything else a program adds to it: its namespace would not be there when it is written.
 * A name given a color the theme has none of (20.1.10.1 ST_ColorSchemeIndex) has its usual one. */
function colorMapOf(el: Element): Record<string, string> {
  const map: Record<string, string> = {};
  for (const k of COLOR_MAP_NAMES) { const v = el.getAttribute(k); if (v !== null) map[k] = Object.hasOwn(USUAL_COLORS, v) ? v : USUAL_CLRMAP[k]; }
  return map;
}
const sameMap = (a: Record<string, string>, b: Record<string, string>) => Object.keys({ ...a, ...b }).every((k) => (a[k] ?? k) === (b[k] ?? k));

/** The kinds of shape a master or layout draws. */
const ART_SHAPES = new Set(['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame', 'AlternateContent']);

/**
 * A master's or layout's placeholders that PowerPoint wrote in two versions (mc:AlternateContent), put in its shape tree as the
 * shapes it chooses, where placeholders are read from. A choice that holds anything else too stays as it is: artwork.
 */
function choosePlaceholders(tree: Element | null): void {
  for (const el of kids(tree, 'AlternateContent')) {
    const chosen = kids(shapeBranch(el));
    if (chosen.length && chosen.every(isPlaceholder)) el.replaceWith(...chosen);
  }
}

/** Whether a shape is a placeholder (its p:nvPr has a p:ph). */
function isPlaceholder(el: Element): boolean {
  const nv = kids(el).find((k) => /^nv/.test(k.localName)) ?? null;
  return !!kid(nv, 'nvPr', 'ph');
}

/** A group (or a choice of shapes, mc:AlternateContent) without the placeholders another program put in it (PowerPoint has none in a group): what is written in them is a prompt, not artwork. Null when nothing else is in it. */
function withoutPlaceholders(group: Element): Element | null {
  const inside = (g: Element) => Array.from(g.getElementsByTagNameNS(NS.p, 'ph')).flatMap((ph) => (ph.parentElement?.parentElement?.parentElement ?? []));
  if (!inside(group).length) return group;
  const own = group.cloneNode(true) as Element;
  for (const el of inside(own)) el.remove();
  return Array.from(own.getElementsByTagName('*')).some((el) => el.localName !== 'grpSp' && ART_SHAPES.has(el.localName) && el.localName !== 'AlternateContent') ? own : null;
}

/** A shape's id (its cNvPr's, a group's own), or -1. */
function shapeId(el: Element): number {
  const target = el.localName === 'AlternateContent' ? kids(kids(el, 'Choice')[0] ?? null)[0] ?? null : el;
  const nv = kids(target).find((k) => /^nv/.test(k.localName)) ?? null;
  const v = Number(kid(nv, 'cNvPr')?.getAttribute('id'));
  return Number.isFinite(v) ? v : -1;
}

const emptyContents = (): Contents => new Doc().contents();

/**
 * What a map of the drawing holds that was made from `mark` on: the ids looked up one by one where that is less work,
 * so that reading many groups or shapes does not go through all of the slide's things for each.
 */
function newSince<T extends { id: number }>(doc: Doc, m: Map<number, T>, mark: number): T[] {
  const end = doc.idMark;
  if (end - mark > m.size) return [...m.values()].filter((x) => x.id >= mark);
  const out: T[] = [];
  for (let id = mark; id < end; id++) { const x = m.get(id); if (x) out.push(x); }
  return out;
}

/** Everything added to a drawing since `mark` turned `deg` degrees clockwise about `c`, text and shapes included. */
function turnNew(doc: Doc, mark: number, c: Vec, deg: number): void {
  const ids = <T extends { id: number }>(m: Map<number, T>) => new Set(newSince(doc, m, mark).map((x) => x.id));
  const sel = { atoms: ids(doc.atoms), bonds: ids(doc.bonds), captions: ids(doc.captions), arrows: ids(doc.arrows), shapes: ids(doc.shapes) };
  const snap = snapshot(doc, sel, POINTS);
  transform(doc, snap, rotation(c, deg * DEG), false, { deg, which: () => true, shapes: true });
}

/**
 * A structure's drawing (everything added since `mark`) flipped and turned as PowerPoint shows
 * its picture: flipped in the picture's box, then turned about its middle.
 */
function poseNew(doc: Doc, mark: number, box: Rect & { rot: number; flipH: boolean; flipV: boolean }, m: Measure): void {
  const c = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  if (box.flipH || box.flipV) {
    const ids = <T extends { id: number }>(m: Map<number, T>) => new Set(newSince(doc, m, mark).map((x) => x.id));
    const sel = { atoms: ids(doc.atoms), bonds: ids(doc.bonds), captions: ids(doc.captions), arrows: ids(doc.arrows), shapes: ids(doc.shapes) };
    // a PowerPoint text box with its frame kept (not turned): the frame mirrored in the group, the
    // text where it was in it, as PowerPoint shows it (its start isn't mirrored as a point; coordinators #69);
    // text running down or up too, whose quarter turn is its direction, not a turn of its box: it reads
    // the same way in the flipped group (coordinators #70)
    const framed = new Map<number, NonNullable<ReturnType<typeof keptBox>>>();
    const quarterOf = (dir: string | undefined) => (dir === 'vert' ? 90 : dir === 'vert270' ? -90 : 0);
    for (const id of sel.captions) {
      const cap = doc.captions.get(id);
      let f = cap && Math.abs(normDegrees((cap.rot ?? 0) - quarterOf(cap.dir))) < 1e-6 ? keptBox(cap.pbox) : null;
      // (text running down or up made longer or thicker here: its frame grows another way, so it is
      // placed afresh below, reading the same way; review)
      if (f && cap?.dir && ((cap.wrap ?? null) !== f.wrap || (cap.boxH ?? null) !== f.boxH)) f = null;
      if (f) framed.set(id, f);
    }
    for (const id of framed.keys()) sel.captions.delete(id);
    // text running down or up mirrored with the rest: a flip turns its box the other way, not its
    // direction (each flip negates the turn; the quarter its direction gives is put back)
    // (turned about the middle of its text as laid out, where the mirror put it, not about its start;
    // outside review)
    const upright = () => {
      for (const id of sel.captions) {
        const cap = doc.captions.get(id);
        const q = quarterOf(cap?.dir);
        // (transform leaves text exactly straight up or down as it was: nothing to put back)
        if (!cap || !q || Math.abs(Math.abs(cap.rot ?? 0) - 90) < 1e-6) continue;
        const rot = normDegrees((cap.rot ?? 0) + 2 * q);
        const mid = (b: Rect) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
        const was = mid(m.captionBox(cap)), now = mid(m.captionBox({ ...cap, rot }));
        doc.updateCaption(id, { rot, x: cap.x + was.x - now.x, y: cap.y + was.y - now.y });
      }
    };
    // (text without a kept frame is mirrored about the middle of its text as laid out, not about its
    // start point, which would move it by its own width)
    if (box.flipH) { transform(doc, snapshot(doc, sel, m), mirrorX(c.x), true); upright(); }
    if (box.flipV) { transform(doc, snapshot(doc, sel, m), mirrorY(c.y), true); upright(); }
    for (const [id, f] of framed) {
      const cap = doc.captions.get(id)!;
      // (the frame where it is now, moved with the text since it was read: by a group flipped inside this one)
      const fx = f.x + cap.x - f.tx, fy = f.y + cap.y - f.ty;
      // (and its size now: made wider or taller in PowerPoint since, as frameNow writes it)
      const fw = f.w + (cap.wrap !== undefined && f.wrap !== null ? cap.wrap - f.wrap : 0);
      const fh = f.h + (cap.boxH !== undefined && f.boxH !== null ? cap.boxH - f.boxH : 0);
      doc.updateCaption(id, {
        ...(box.flipH ? { x: 2 * c.x - (fx + fw) + (f.tx - f.x) } : {}),
        ...(box.flipV ? { y: 2 * c.y - (fy + fh) + (f.ty - f.y) } : {}),
      });
    }
  }
  const rot = normDegrees(box.rot);
  if (Math.abs(rot) > 1e-6) turnNew(doc, mark, c, rot);
}

/**
 * A bullet as text: the character, or for a symbol font's (Wingdings, Symbol) the character it
 * shows there; empty for one with no such character.
 */
const signOf = (signs: Readonly<Record<string, string>>, ch: string): string => (Object.hasOwn(signs, ch) ? signs[ch] : '');
function bulletChar(ch: string, font: string): string {
  if (!ch) return '';
  // (symbol fonts' characters may be written in the private use area, at F000 on)
  const c = ch.codePointAt(0)! >= 0xf000 && ch.codePointAt(0)! <= 0xf0ff ? String.fromCodePoint(ch.codePointAt(0)! - 0xf000) : ch;
  if (/^wingdings$/i.test(font)) return signOf(WINGDINGS_SIGNS, c);
  if (/^symbol$/i.test(font)) return signOf({ '·': '•', '-': '–', '®': '→', '¨': '♦', 'Þ': '⇒' }, c);
  if (/^(wingdings 2|wingdings 3|webdings|marlett)$/i.test(font)) return '';
  if (/^courier new$/i.test(font) && c === 'o') return '○';
  return c;
}

/**
 * Where the numbers of groups new to the slide start while it is read (2^30: above every number a
 * file's tags may keep, ids being held below 2^31); groupsNumbered gives each its real number.
 * A number a tag keeps is a whole number from 1 up to this one (savedGroup); any other is dropped.
 */
const FRESH_GROUP = GROUP_LIMIT;
/** A slide's table as read, put on the slide once the rest of it is (placeTables): `made`, the shape it became. */
interface QueuedTable {
  key: string | null; table: TableData; frame: Rect; color?: string; own?: string; seq?: number; name?: string; alt?: string; hidden?: boolean;
  /** Its group, and its id when it was saved (TAG.thing). */
  grp?: number; grpPath?: number[]; grpName?: string; sid?: number; made?: number; isOwn?: boolean;
  /** Saved outside PowerPoint's group of its things, as something else is stacked among them: no sign that it was dragged out there. Which of those pieces it is (apartPiece). */
  apart?: number;
  /** The group it was a piece of when it was saved. */
  apartOf?: number;
  /** The group its tag says, for a copy made in PowerPoint of a piece of it. */
  copyOf?: number;
}
/** A group that kept the number it was saved with, and what it holds: the ids from `from` up to `to`, and its tables. */
interface OwnGroup { grp: number; from: number; to: number; tables: QueuedTable[] }

const savedGroup = (g: unknown): g is number => typeof g === 'number' && Number.isInteger(g) && g >= 1 && g < FRESH_GROUP;

/** The provisional numbers handed out so far on each drawing being read, and the next one (a counter: a number from a tag can be too large to add 1 to). */
const provisional = new WeakMap<Doc, { next: number; given: Set<number>; things: Set<string> }>();

/**
 * The groups that came in with no number of their own (made in PowerPoint, or whose tags lost it)
 * numbered after every number saved on the slide, in the order they were read. Done when the
 * whole slide is read, so a group saved here keeps its number whatever was read before it
 * (ECMA-376 says nothing of group numbers: they are Chemweave's own, kept in its tags). A number in
 * a tag that is not a whole number from 1 up to FRESH_GROUP, and is not one handed out here, is dropped,
 * and a group's name is cut to MAX_KEPT_NAME characters.
 */
function groupsNumbered(doc: Doc): void {
  const maps = [doc.atoms, doc.captions, doc.arrows, doc.shapes] as Map<number, { id: number; grp?: number; grpName?: string }>[];
  const given = provisional.get(doc);
  const kinds = ['a', 'c', 'r', 's'];
  const used = new Set<number>();
  const fresh = new Set<number>();
  const drop: [number, number][] = [];
  maps.forEach((m, k) => {
    for (const e of m.values()) {
      // (every member has the group's name, and is saved with it)
      if (typeof e.grpName === 'string') e.grpName = keptName(e.grpName);
      if (e.grp === undefined) continue;
      if (savedGroup(e.grp)) used.add(e.grp); else if (given?.given.has(e.grp) && given.things.has(kinds[k] + e.id)) fresh.add(e.grp); else drop.push([k, e.id]);
    }
  });
  for (const [k, id] of drop) {
    if (k === 0) doc.updateAtom(id, { grp: undefined });
    else if (k === 1) doc.updateCaption(id, { grp: undefined });
    else if (k === 2) doc.updateArrow(id, { grp: undefined });
    else doc.updateShape(id, { grp: undefined });
  }
  provisional.delete(doc);
  if (!fresh.size) return;
  // (after the highest saved number; when that would reach FRESH_GROUP, which the next read drops, in the free numbers from 1 up)
  const next = groupNumberSource(used);
  const to = new Map([...fresh].sort((p, q) => p - q).map((g) => [g, next()] as const));
  // (the groups inside a group are listed after it: Atom.grpPath)
  const mine = (e: { grp?: number; grpPath?: number[] }) => {
    const grp = e.grp === undefined ? undefined : to.get(e.grp);
    return grp === undefined ? null : { grp, ...(e.grpPath?.[0] === e.grp ? { grpPath: [grp, ...e.grpPath!.slice(1)] } : {}) };
  };
  for (const a of [...doc.atoms.values()]) { const g = mine(a); if (g) doc.updateAtom(a.id, g); }
  for (const c of [...doc.captions.values()]) { const g = mine(c); if (g) doc.updateCaption(c.id, g); }
  for (const r of [...doc.arrows.values()]) { const g = mine(r); if (g) doc.updateArrow(r.id, g); }
  for (const sh of [...doc.shapes.values()]) { const g = mine(sh); if (g) doc.updateShape(sh.id, g); }
}

/**
 * A group number for things whose own is not known until the slide is read (groupsNumbered), noted for
 * those named (`a` + id for an atom, `c` caption, `r` arrow, `s` shape); `inside` are things that may hold it already.
 */
function provisionalGroup(doc: Doc, things: string[], inside: ReadonlySet<object> = new Set()): number {
  // (the next number of a counter of this drawing's, passing any a tag happens to hold: those are held by a thing outside the group)
  const mine = provisional.get(doc) ?? { next: FRESH_GROUP, given: new Set<number>(), things: new Set<string>() };
  provisional.set(doc, mine);
  // bounded: each step passes a number some thing of the drawing holds
  while (groupHeld(doc, mine.next, (e) => !inside.has(e))) mine.next++;
  const grp = mine.next++;
  mine.given.add(grp);
  for (const t of things) mine.things.add(t);
  return grp;
}

type Grouped = { id: number; grp?: number };
const groupedMaps = (doc: Doc) => [doc.atoms, doc.captions, doc.arrows, doc.shapes] as Map<number, Grouped>[];
/**
 * The things of a slide being read by the group number they were read with, those made before `upTo`: a slide can have thousands of
 * groups, and each asks who else has a number. One whose number changed since is passed over (groupHeld), and noted again where it joined a group with a saved number (groupNew).
 */
const byGroup = new WeakMap<Doc, { upTo: number; of: Map<number, Set<Grouped['id']>> }>();
function noteGroup(of: Map<number, Set<number>>, grp: number, id: number): void {
  const ids = of.get(grp);
  if (ids) ids.add(id); else of.set(grp, new Set([id]));
}
/** Whether a thing of the slide being read has the group number `g`, of those `counts` says count. */
function groupHeld(doc: Doc, g: number, counts: (e: Grouped) => boolean): boolean {
  const maps = groupedMaps(doc), known = byGroup.get(doc) ?? { upTo: 0, of: new Map<number, Set<number>>() };
  byGroup.set(doc, known);
  for (const m of maps) for (const x of newSince(doc, m, known.upTo)) if (x.grp !== undefined) noteGroup(known.of, x.grp, x.id);
  known.upTo = doc.idMark;
  const ids = known.of.get(g);
  for (const id of ids ?? []) {
    const e = maps.map((m) => m.get(id)).find((x) => x);
    if (e?.grp !== g) ids!.delete(id); else if (counts(e)) return true;
  }
  return false;
}

/**
 * The things of a slide being read whose group PowerPoint has in more than one piece: they are the group's though they are
 * outside its PowerPoint group. Each with the piece it came from (`things`) and the group it was saved in (`of`); the copies PowerPoint made of one, with its group's number (`copies`); the names those groups were saved with, by
 * number (`names`); the pieces read so far (`seen`, by the id each thing was saved with), the slide's own id (`on`), and
 * the groups whose every piece says so (`sure`: files saved before said it only for some kinds of things).
 */
interface ApartThings { things: Map<number, number>; of: Map<number, number>; copies: Map<number, number>; names: Map<number, string | undefined>; counts: Map<number, number>; seen: Set<number>; next: number; on: number; sure: Set<number> }
const apartThings = new WeakMap<Doc, ApartThings>();
const noneApart = (): ApartThings => ({ things: new Map(), of: new Map(), copies: new Map(), names: new Map(), counts: new Map(), seen: new Set(), next: 1, on: 0, sure: new Set() });
function apartOf(doc: Doc): ApartThings {
  const s = apartThings.get(doc) ?? noneApart();
  apartThings.set(doc, s);
  return s;
}
/**
 * A piece of the group `g`, read from a tag that says PowerPoint has it in more than one: its number, or 0 for a copy made in
 * PowerPoint, which keeps the tag: on another slide than it was saved on, or the second one of its thing (`n`) here.
 * (A file saved before the tags said so has neither: it is taken at its word.)
 */
function apartPiece(doc: Doc, g: number, name: string | undefined, on: unknown, n: unknown): number {
  const s = apartOf(doc);
  if (on !== undefined) {
    if (on !== s.on || typeof n !== 'number' || s.seen.has(n)) return 0;
    s.seen.add(n);
    s.sure.add(g);
    s.counts.set(g, (s.counts.get(g) ?? 0) + 1);
  }
  if (!s.names.has(g)) s.names.set(g, name);
  return s.next++;
}
const noteApart = (doc: Doc, id: number, piece: number, g: number | undefined) => { const s = apartOf(doc); s.things.set(id, piece); if (g !== undefined) s.of.set(id, g); };
const allApart = (doc: Doc, g: number | undefined) => g !== undefined && !!apartThings.get(doc)?.sure.has(g);
const isApart = (doc: Doc, id: number) => !!apartThings.get(doc)?.things.has(id);

/**
 * The groups PowerPoint has in more than one piece, once the slide is read: one name for all of a group's things (a name given
 * to one of its pieces in PowerPoint, if any), and no group where only one of its pieces is left.
 */
function apartGroupsDone(doc: Doc): void {
  const s = apartThings.get(doc);
  apartThings.delete(doc);
  if (!s?.names.size) return;
  type Thing = { id: number; grp?: number; grpName?: string };
  const maps: [Map<number, Thing>, (id: number, set: { grp?: number; grpPath?: number[]; grpName?: string }) => void][] = [
    [doc.atoms, (id, x) => doc.updateAtom(id, x)], [doc.captions, (id, x) => doc.updateCaption(id, x)],
    [doc.arrows, (id, x) => doc.updateArrow(id, x)], [doc.shapes, (id, x) => doc.updateShape(id, x)],
  ];
  const held = new Map<number, { x: Thing; put: (typeof maps)[number][1] }[]>();
  for (const [m, put] of maps) for (const x of m.values()) {
    if (x.grp === undefined || !s.names.has(x.grp)) continue;
    const list = held.get(x.grp);
    if (list) list.push({ x, put }); else held.set(x.grp, [{ x, put }]);
  }
  for (const [g, all] of held) {
    // (where every piece says so, a thing with the group's number that is none of them was copied here from another slide's group)
    const list = s.sure.has(g) ? all.filter(({ x }) => s.things.has(x.id)) : all;
    if (list.length < all.length) for (const { x, put } of all) if (!s.things.has(x.id)) put(x.id, { grp: undefined, grpPath: undefined, grpName: undefined });
    if (list.every(({ x }) => s.things.has(x.id)) && new Set(list.map(({ x }) => s.things.get(x.id))).size < 2) {
      for (const { x, put } of list) put(x.id, { grp: undefined, grpPath: undefined, grpName: undefined });
      continue;
    }
    const name = list.find(({ x }) => x.grpName && x.grpName !== s.names.get(g))?.x.grpName ?? s.names.get(g);
    if (name) for (const { x, put } of list) if (x.grpName !== name) put(x.id, { grpName: name });
  }
}

/** The groups round a thing as a tag has them, outermost first, the first of them `grp`; undefined for one group alone or anything else. */
const groupPath = (p: unknown, grp: number): number[] | undefined => (Array.isArray(p) && p.length > 1 && p.length <= MAX_GROUP_NESTING && p[0] === grp && p.every(savedGroup) ? p : undefined);
/** What a thing's tag says of the group it is in, as the thing has it. */
const inGroup = (was: { g: number; name?: string; path?: number[] }) => ({ grp: was.g, ...(was.path ? { grpPath: was.path } : {}), ...(was.name ? { grpName: was.name } : {}) });

/** The group a table's or picture's tag (TAG.tableGroup) says it is in; null for none. */
function groupOfTag(tag: string | undefined): { g: number; name?: string; path?: number[]; apart: boolean; on?: unknown; n?: unknown } | null {
  try {
    const was = JSON.parse(tag ?? 'null') as { g?: unknown; name?: unknown; p?: unknown; apart?: unknown; on?: unknown; n?: unknown } | null;
    if (!savedGroup(was?.g)) return null;
    const name = typeof was.name === 'string' ? was.name.trim() : '';
    const path = groupPath(was.p, was.g);
    return { g: was.g, ...(name ? { name } : {}), ...(path ? { path } : {}), apart: was.apart === 1, on: was.on, n: was.n };
  } catch { return null; }
}

/** An element's own number on its slide (its p:cNvPr's id). */
const elNumber = (el: Element): string | null => { for (const nv of kids(el)) { const c = kid(nv, 'cNvPr'); if (c) return c.getAttribute('id'); } return null; };

/** Whether an element is the one its tag was written for, by the number the tag gives it (`el`), not a copy PowerPoint made of it; undefined where the tag gives none. */
const isOwn = (el: Element, saved: object | null | undefined): boolean | undefined => { const n = (saved as { el?: unknown } | null | undefined)?.el; return typeof n === 'number' ? elNumber(el) === String(n) : undefined; };

/** Whether things of a drawing are one: one molecule's atoms, or a single text, arrow or shape. */
function oneThing(doc: Doc, things: readonly { k: RefKind; x: { id: number } }[]): boolean {
  if (things[0].k !== 'a') return things.length === 1;
  const own = new Set(doc.fragmentOf(things[0].x.id));
  return things.every((t) => t.k === 'a' && own.has(t.x.id));
}

/**
 * The groups of a structure's or scheme's drawing just put on the slide (`made`), which its file numbers from 1 as every
 * drawing's does, given the numbers they had on the slide (`tag`, TAG.drawingGroups; `now` finds the thing a tag's id
 * names). One the tag doesn't tell of gets a number of its own, so two drawings' groups are never taken for one.
 */
function drawingGroupsBack(doc: Doc, made: MergedIds, tag: string | undefined, now: (kind: RefKind, id: number) => number | undefined): void {
  type Thing = { id: number; grp?: number; grpPath?: number[]; grpName?: string };
  const maps: Partial<Record<RefKind, Map<number, Thing>>> = { a: doc.atoms, c: doc.captions, r: doc.arrows, s: doc.shapes };
  const kinds: RefKind[] = ['a', 'c', 'r', 's'];
  const all = kinds.flatMap((k) => [...made[k].values()].map((id) => ({ k, x: maps[k]!.get(id) }))).filter((t): t is { k: RefKind; x: Thing } => !!t.x);
  let things = all.filter((t) => t.x.grp !== undefined);
  if (!things.length && !tag) return;
  const put = (k: RefKind, id: number, set: { grp: number | undefined; grpPath?: number[]; grpName?: string }) => {
    if (k === 'a') doc.updateAtom(id, set);
    else if (k === 'c') doc.updateCaption(id, set);
    else if (k === 'r') doc.updateArrow(id, set);
    else doc.updateShape(id, set);
    // (one asked about before by its old number is known by its new one too)
    const known = byGroup.get(doc);
    if (known && set.grp !== undefined) noteGroup(known.of, set.grp, id);
  };
  const to = new Map<number, number>(), named = new Map<number, string>(), apart = new Set<number>(), more = new Set<number>(), inApart = new Set<number>();
  // (the things of each group, listed once, and whether they are one thing)
  const inGroups = new Map<number, typeof all>();
  for (const t of things) { const list = inGroups.get(t.x.grp!); if (list) list.push(t); else inGroups.set(t.x.grp!, [t]); }
  const single = new Map<number, boolean>();
  let saved: unknown = null;
  try { saved = tag && tag.length <= MAX_GROUPS_TAG ? JSON.parse(tag) : null; } catch { /* not told */ }
  for (const e of Array.isArray(saved) ? saved as ({ k?: unknown; id?: unknown; p?: unknown; name?: unknown; apart?: unknown; on?: unknown; all?: unknown; lone?: unknown; more?: unknown } | null)[] : []) {
    const k = kinds.find((q) => q === e?.k);
    if (!e || !k || typeof e.id !== 'number' || !Array.isArray(e.p) || !e.p.length || e.p.length > MAX_GROUP_NESTING || !e.p.every(savedGroup)) continue;
    const at = now(k, e.id), x = at === undefined ? undefined : maps[k]!.get(at);
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    const piece = x && e.apart === 1 ? apartPiece(doc, e.p[0], name || undefined, e.on, e.id) : undefined;
    // (a copy of it made in PowerPoint: its groups are its own, and it is in none where it is one thing alone)
    if (piece === 0) {
      const g = x?.grp, mine = g === undefined ? [] : inGroups.get(g) ?? [];
      // (one put in the group there joins it, groupNew: with a ChemDraw object kept as its file had it, all that is in it)
      for (const t of e.all === 1 ? all : mine) apartOf(doc).copies.set(t.x.id, e.p[0]);
      if (g !== undefined && mine.length && !single.has(g)) single.set(g, oneThing(doc, mine));
      if (g !== undefined && single.get(g)) for (const t of mine) { put(t.k, t.x.id, { grp: undefined, grpPath: undefined, grpName: undefined }); inApart.add(t.x.id); }
      continue;
    }
    if (piece && e.all === 1) {
      // (a ChemDraw object kept as its file had it, in a group its own data doesn't tell of, which PowerPoint
      // has in more than one piece; one in a whole group is put in it with the rest, groupNew)
      const p: number[] = e.p;
      // (each of its molecules, texts, arrows and shapes a piece, where the object is all there was of the group: it is one still)
      const lone = e.lone === 1, first = new Map<number, number>();
      if (lone) for (const t of all) if (t.k === 'a' && !first.has(t.x.id)) for (const id of doc.fragmentOf(t.x.id)) first.set(id, t.x.id);
      for (const t of all) {
        put(t.k, t.x.id, { grp: p[0], grpPath: p.length > 1 ? p : undefined, ...(name ? { grpName: name } : {}) });
        noteApart(doc, t.x.id, lone ? -(first.get(t.x.id) ?? t.x.id) : piece, p[0]);
        inApart.add(t.x.id);
      }
      break;
    }
    if (x?.grp === undefined) continue;
    const local = x.grpPath ?? [x.grp];
    if (local.length !== e.p.length) continue;
    const p: number[] = e.p;
    local.forEach((g, i) => { if (!to.has(g)) to.set(g, p[i]); });
    if (name) named.set(x.grp, name);
    if (piece) { apart.add(x.grp); if (e.more === 1) more.add(x.grp); }
  }
  things = things.filter((t) => !inApart.has(t.x.id));
  // (those not told of, each with a number of its own: groupsNumbered gives the real one)
  const untold = new Map<number, string[]>();
  for (const { k, x } of things) {
    if (to.has(x.grp!)) continue;
    const list = untold.get(x.grp!);
    if (list) list.push(k + x.id); else untold.set(x.grp!, [k + x.id]);
  }
  for (const [g, list] of untold) to.set(g, provisionalGroup(doc, list));
  // (each molecule's first atom, for its others, in a group that had more than this drawing: a molecule is one thing, left alone in none)
  const firstOf = new Map<number, number>();
  for (const { k, x } of things) if (k === 'a' && more.has(x.grp!) && !firstOf.has(x.id)) for (const id of doc.fragmentOf(x.id)) firstOf.set(id, x.id);
  for (const { k, x } of things) {
    const grp = to.get(x.grp!)!, name = named.get(x.grp!);
    const set = { grp, ...(x.grpPath ? { grpPath: x.grpPath.map((g) => to.get(g) ?? g) } : {}), ...(name ? { grpName: name } : {}) };
    // (each of its things a piece: a group of several in one drawing stays one when the rest of it is gone)
    if (apart.has(x.grp!)) noteApart(doc, x.id, -((k === 'a' ? firstOf.get(x.id) : undefined) ?? x.id), grp);
    put(k, x.id, set);
  }
}

/**
 * Orbitals of the groups put into one group that carry the same orbital number (two tagged orbitals
 * copied and grouped in PowerPoint both keep theirs) are given numbers of their own, as the parts
 * of one group are told apart by orbital number (chem/orbitals.ts orbitalParts). Run before the
 * parts take their new group, which says what group each was in.
 */
function separateOrbitals(doc: Doc, shapes: Shape[]): void {
  // (an orbital of one shape, in no group, is a group of its own)
  // (a π system's lobes are one orbital whatever groups they are in, unless there are two of the same lobe: a copy)
  const parts = new Set<string>(), copied = new Set<number>();
  for (const { orb } of shapes) if (orb?.kind === 'pi' && orb.id !== undefined) { const key = `${orb.id}|${orb.part}`; if (parts.has(key)) copied.add(orb.id); else parts.add(key); }
  // (of copies whose lobes are in no group, the first of each lobe go together, then the second)
  const nth = new Map<string, number>(), turnOf = new Map<number, number>();
  for (const { id, grp, orb } of shapes) if (grp === undefined && orb?.id !== undefined && copied.has(orb.id)) { const key = `${orb.id}|${orb.part}`, n = nth.get(key) ?? 0; nth.set(key, n + 1); turnOf.set(id, n); }
  const where = (sh: Shape) => (sh.orb?.kind === 'pi' && sh.orb.id !== undefined && !copied.has(sh.orb.id) ? 'π' : sh.grp ?? (turnOf.has(sh.id) ? `copy${turnOf.get(sh.id)}` : `shape${sh.id}`));
  const groupsOf = new Map<number, Set<number | string>>();
  for (const sh of shapes) {
    const id = sh.orb?.id;
    if (id === undefined) continue;
    const g = groupsOf.get(id);
    if (g) g.add(where(sh)); else groupsOf.set(id, new Set([where(sh)]));
  }
  if (![...groupsOf.values()].some((g) => g.size > 1)) return;
  const used: number[] = [];
  for (const x of doc.shapes.values()) if (x.orb?.id !== undefined) used.push(x.orb.id);
  const next = orbitalIdSource(used);
  const renumbered = new Map<string, number>();
  for (const sh of shapes) {
    const id = sh.orb?.id;
    if (id === undefined || groupsOf.get(id)!.size < 2) continue;
    // (the first group keeps the number)
    if (where(sh) === groupsOf.get(id)!.values().next().value) continue;
    const key = `${where(sh)}|${id}`;
    let n = renumbered.get(key);
    if (n === undefined) renumbered.set(key, (n = next()));
    doc.updateShape(sh.id, { orb: { ...sh.orb!, id: n } });
  }
}

/**
 * Everything added to a drawing since `mark` put in one group of its own, when it is two things or
 * more, with the tables read since then (`tables`; `others`, those read before), which are put on the slide later. Its number when
 * that is the one it was saved with (else null).
 */
function groupNew(doc: Doc, mark: number, tables: QueuedTable[] = [], others: QueuedTable[] = []): number | null {
  const fresh = <T extends { id: number }>(m: Map<number, T>) => newSince(doc, m, mark);
  const atoms = fresh(doc.atoms), captions = fresh(doc.captions), arrows = fresh(doc.arrows), shapes = fresh(doc.shapes);
  // (a structure counts once)
  const seen = new Set<number>();
  let things = captions.length + arrows.length + shapes.length + tables.length;
  for (const a of atoms) {
    if (seen.has(a.id)) continue;
    things++;
    for (const x of doc.fragmentOf(a.id)) seen.add(x);
  }
  if (things < 2) return null;
  // (a group with no number of its own gets one that can't be a saved number for now, and its real one
  // once the whole slide is read, groupsNumbered: one read before a tagged group would take that
  // group's number and move it, so the second save would differ)
  // (a group saved here keeps its number, which its things' tags have (a structure's drawing may
  // not), while nothing outside it has that number)
  const all = [...atoms, ...captions, ...arrows, ...shapes];
  // (a copy PowerPoint made of a piece says nothing of the group: a drawing of several things copied is a group by itself until it is put in one)
  const marked = [...all, ...tables].filter((x) => x.grp !== undefined && !('id' in x && !isApart(doc, x.id) && apartThings.get(doc)?.copies.has(x.id)));
  const was = marked[0]?.grp;
  const inside = new Set<object>(all);
  // (a number saved is a whole number of the size a file's tags keep: below the provisional ones)
  // (nor one with a thing in it that is not one of the group's, when PowerPoint has the group in more than one piece: it was made there of a piece and that thing)
  const pieces = all.filter((x) => isApart(doc, x.id)).length + tables.filter((tb) => tb.apart).length;
  // (a copy made there of one of the group's things, in it like the thing itself, is one of the group's)
  const s = apartThings.get(doc), split = allApart(doc, was);
  const copies = split ? all.filter((x) => !isApart(doc, x.id) && s!.copies.get(x.id) === was) : [], tableCopies = split ? tables.filter((tb) => !tb.apart && tb.copyOf === was) : [];
  const own = savedGroup(was) && marked.every((x) => x.grp === was) && (!split || (pieces > 0 && pieces + copies.length + tableCopies.length === all.length + tables.length))
    && (allApart(doc, was) || !groupHeld(doc, was, (e) => !inside.has(e) && !isApart(doc, e.id))
    && !others.some((tb) => tb.grp === was && !tb.apart));
  if (own) { for (const x of copies) noteApart(doc, x.id, s!.next++, was); for (const tb of tableCopies) { tb.apart = s!.next++; tb.apartOf = was; } }
  const grp = own ? was! : provisionalGroup(doc, [...atoms.map((a) => 'a' + a.id), ...captions.map((c) => 'c' + c.id), ...arrows.map((r) => 'r' + r.id), ...shapes.map((x) => 's' + x.id)], inside);
  separateOrbitals(doc, shapes);
  for (const a of atoms) doc.updateAtom(a.id, { grp });
  for (const c of captions) doc.updateCaption(c.id, { grp });
  for (const r of arrows) doc.updateArrow(r.id, { grp });
  for (const sh of shapes) doc.updateShape(sh.id, { grp });
  for (const tb of tables) tb.grp = grp;
  // (those of them that had no number have the group's saved one now: groupHeld)
  const known = own ? byGroup.get(doc) : undefined;
  if (known) for (const x of all) noteGroup(known.of, grp, x.id);
  return own ? grp : null;
}

/**
 * Things of the groups that were one group in PowerPoint when the slide was saved (`tag`, TAG.wholeGroups) that are in none there now:
 * ungrouped in PowerPoint, or taken out of the group, though their own tags still say the group. They are in no group here either.
 */
function ungrouped(doc: Doc, tag: string | undefined, groups: OwnGroup[]): void {
  if (!tag || tag.length > MAX_GROUPS_TAG) return;
  let saved: unknown = null;
  try { saved = JSON.parse(tag); } catch { return; }
  const whole = new Set(Array.isArray(saved) ? saved.filter(savedGroup) : []);
  if (!whole.size) return;
  const still = new Map<number, OwnGroup[]>();
  for (const g of groups) if (whole.has(g.grp)) { const list = still.get(g.grp); if (list) list.push(g); else still.set(g.grp, [g]); }
  const out = (x: { id: number; grp?: number }) => x.grp !== undefined && whole.has(x.grp) && !isApart(doc, x.id)
    && !still.get(x.grp)?.some((g) => (x.id >= g.from && x.id < g.to) || g.tables.some((tb) => tb.made === x.id));
  const none = { grp: undefined, grpPath: undefined, grpName: undefined };
  for (const x of [...doc.atoms.values()]) if (out(x)) doc.updateAtom(x.id, none);
  for (const x of [...doc.captions.values()]) if (out(x)) doc.updateCaption(x.id, none);
  for (const x of [...doc.arrows.values()]) if (out(x)) doc.updateArrow(x.id, none);
  for (const x of [...doc.shapes.values()]) if (out(x)) doc.updateShape(x.id, none);
}

/**
 * The groups PowerPoint had in more than one piece when the slide was saved, a part of each as a group there (`tag`, TAG.partGroups: with
 * how many pieces): where every piece is still on the slide and none of them are in a group now, this one or one made there since, it was ungrouped in PowerPoint.
 */
function partsUngrouped(doc: Doc, tag: string | undefined, groups: OwnGroup[]): void {
  const s = apartThings.get(doc);
  if (!s || !tag || tag.length > MAX_GROUPS_TAG) return;
  let saved: unknown = null;
  try { saved = JSON.parse(tag); } catch { return; }
  const still = new Set(groups.map((g) => g.grp));
  // (those a piece of which is in another group now, by the group each thing was saved in: a piece can be several things, a structure's atoms or a diagram's shapes)
  const left = new Set<number>();
  for (const m of [doc.atoms, doc.captions, doc.arrows, doc.shapes] as Map<number, { id: number; grp?: number }>[]) for (const x of m.values()) {
    const g = s.of.get(x.id);
    if (g !== undefined && x.grp !== g) left.add(g);
  }
  const gone = new Set((Array.isArray(saved) ? saved as unknown[] : []).flatMap((x) => (Array.isArray(x) && savedGroup(x[0]) && x[1] === s.counts.get(x[0]) && !left.has(x[0]) && !still.has(x[0]) ? [x[0]] : [])));
  if (!gone.size) return;
  const none = { grp: undefined, grpPath: undefined, grpName: undefined }, out = (x: { id: number; grp?: number }) => x.grp !== undefined && gone.has(x.grp) && s.things.has(x.id);
  for (const x of [...doc.atoms.values()]) if (out(x)) doc.updateAtom(x.id, none);
  for (const x of [...doc.captions.values()]) if (out(x)) doc.updateCaption(x.id, none);
  for (const x of [...doc.arrows.values()]) if (out(x)) doc.updateArrow(x.id, none);
  for (const x of [...doc.shapes.values()]) if (out(x)) doc.updateShape(x.id, none);
}

/**
 * Groups that kept the number they were saved with (groupNew) where something read after them,
 * outside them, has that number too (one dragged out of the group in PowerPoint, its tag saying
 * the group it was in): the group takes a new number, so that thing stays out of it. Things saved `apart` are the group's all the same.
 */
function ownGroupsAlone(doc: Doc, groups: OwnGroup[]): void {
  if (!groups.length) return;
  // (the things of each group's number, gone through once: a slide can have thousands of groups)
  const wanted = new Set(groups.map((g) => g.grp)), held = new Map<number, Grouped[]>();
  for (const m of groupedMaps(doc)) for (const e of m.values()) if (e.grp !== undefined && wanted.has(e.grp)) { const list = held.get(e.grp); if (list) list.push(e); else held.set(e.grp, [e]); }
  let next: (() => number) | undefined;
  for (const g of groups) {
    // (its tables came in after the rest of the slide)
    const inside = (id: number) => (id >= g.from && id < g.to) || g.tables.some((tb) => tb.made === id);
    // (nor a group from another slide, copied to one that has a group of its number in more than one piece)
    const mine = held.get(g.grp) ?? [];
    if (allApart(doc, g.grp) ? mine.every((e) => !inside(e.id) || isApart(doc, e.id)) : !mine.some((e) => !inside(e.id) && !isApart(doc, e.id))) continue;
    const grp = (next ??= groupNumberSource(groupsInUse(doc)))();
    held.set(g.grp, mine.filter((e) => !inside(e.id)));
    for (const { id } of mine) {
      if (!inside(id)) continue;
      if (doc.atoms.has(id)) doc.updateAtom(id, { grp });
      else if (doc.captions.has(id)) doc.updateCaption(id, { grp });
      else if (doc.arrows.has(id)) doc.updateArrow(id, { grp });
      else doc.updateShape(id, { grp });
    }
  }
}

/** Whether PowerPoint has cropped, recolored, outlined or put effects on a picture. */
function pictureStyled(pic: Element): boolean {
  const fill = kid(pic, 'blipFill'), blip = kid(fill, 'blip'), spPr = kid(pic, 'spPr');
  const src = kid(fill, 'srcRect');
  const cropped = !!src && ['l', 't', 'r', 'b'].some((k) => dmlFraction(src.getAttribute(k), 0) !== 0);
  // a blip's own effects (recolor, brightness, artistic effects); its extLst only holds the SVG and such
  const recolored = kids(blip).some((k) => k.localName !== 'extLst');
  const ln = kid(spPr, 'ln');
  const outlined = !!ln && !kid(ln, 'noFill');
  const geom = kid(spPr, 'prstGeom')?.getAttribute('prst');
  return cropped || recolored || outlined || !!effectsIn(spPr)?.firstElementChild || (!!geom && geom !== 'rect');
}

/** A shape's turn as ours keeps it (left out when it isn't turned). */
function turn(box: { rot: number }): { rot?: number } {
  const rot = normDegrees(box.rot);
  return Math.abs(rot) > 1e-6 ? { rot } : {};
}

/** A PowerPoint text box turned in its box: the text starts where the turn takes its first line. */
function turned(c: Omit<Caption, 'id'> | null, box: Rect & { rot: number }): Omit<Caption, 'id'> | null {
  const rot = normDegrees(box.rot);
  if (!c || !rot) return c;
  const a = turnAbout(c, { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }, rot);
  return { ...c, x: a.x, y: a.y, rot };
}

/**
 * A Summary Zoom PowerPoint made plays each part's section: the part runs on to the section's
 * last slide (zoom.to) before coming back.
 */
function summaryEnds(slides: PptxSlide[], sections: SectionCount[]): void {
  const last = new Map<number, number>();
  let at = 0;
  for (const sec of sections) { if (sec.count > 1) last.set(at, at + sec.count - 1); at += sec.count; }
  for (const s of slides) {
    for (const sh of s.contents.shapes ?? []) {
      const i = /^#slide-n=(\d+)$/.exec(sh.link ?? '')?.[1];
      const end = i === undefined ? undefined : last.get(Number(i));
      if (sh.zoom?.summary && !sh.zoom.to && end !== undefined) sh.zoom = { ...sh.zoom, to: `#slide-n=${end}` };
    }
  }
}

/** PowerPoint 2010's sections (p14:sectionLst in presentation.xml), as runs of slides in order. */
function readSections(root: Element, sldIds: string[]): SectionCount[] | undefined {
  const lst = Array.from(root.getElementsByTagNameNS('*', 'sectionLst'))[0];
  if (!lst) return undefined;
  const at = new Map(sldIds.map((id, i) => [id, i]));
  const out: SectionCount[] = [];
  for (const sec of kids(lst, 'section')) {
    const ids = kids(kid(sec, 'sldIdLst'), 'sldId').map((x) => at.get(x.getAttribute('id') ?? '')).filter((i): i is number => i !== undefined);
    out.push({ name: sec.getAttribute('name') ?? 'Untitled Section', count: ids.length });
  }
  return out.length ? out : undefined;
}

/** Turn in 3-D animations back from the Spins of next to nothing PowerPoint was given, with their views from the tag. */
export function withTurns(anims: Anim[], tag: string): Anim[] {
  let views: unknown;
  try { views = JSON.parse(tag); } catch { return anims; }
  if (!Array.isArray(views)) return anims;
  let k = 0;
  return anims.map((a) => {
    if (a.effect !== 'spin' || a.turn !== 0 || k >= views.length) return a;
    const v = views[k++];
    const { turn: _, ...rest } = a;
    return { ...rest, effect: 'turn3d', ...(Array.isArray(v) && v.length === 9 && v.every((x) => typeof x === 'number') ? { view: v as number[] } : {}) };
  });
}

/**
 * A video's or sound's settings from our tag, each checked against the type it has here: its
 * length, Rewind after Playing, a narration, and on a video the sound settings PowerPoint keeps
 * only for sounds (on a sound, PowerPoint's own Play Across Slides and Hide During Show win).
 */
function mediaFromTag(tag: string, audio: boolean): Partial<Media> {
  let v: Record<string, unknown>;
  try { v = JSON.parse(tag) as Record<string, unknown>; } catch { return {}; }
  if (!v || typeof v !== 'object') return {};
  const out: Partial<Media> = {};
  if (typeof v.length === 'number' && Number.isFinite(v.length) && v.length > 0) out.length = v.length;
  if (v.rewind === true) out.rewind = true;
  if (v.narration === true) out.narration = true;
  if (!audio && v.across === true) out.across = true;
  if (!audio && v.hide === true) out.hide = true;
  return out;
}

/** A rounded rectangle's corner radius from PowerPoint's adjust value (a sixth of the short side by default). */
function roundRadius(spPr: Element | null, box: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  const adj = kid(spPr, 'prstGeom', 'avLst', 'gd')?.getAttribute('fmla')?.match(/val\s+([+-]?\d+)/);
  return (Number(adj?.[1] ?? 16667) / 100000) * Math.min(Math.abs(box.x2 - box.x1), Math.abs(box.y2 - box.y1));
}

/**
 * The fields a box, oval or line saved here may bring back from its tag (pptx-write plainShape),
 * with the type each must have. Not its place (where PowerPoint has it), its name and hidden
 * (PowerPoint's Selection Pane: cNvPr), or what it names (REF_FIELDS: the slide's links).
 */
// (every field of Shape but those is listed, so a field added to Shape must be added here too)
const PLAIN_SHAPE_FIELDS: { [K in Exclude<keyof Shape, 'id' | 'kind' | 'x1' | 'y1' | 'x2' | 'y2' | 'name' | 'hidden' | 'ring' | 'pin' | 'frame'>]-?: 'number' | 'string' | 'boolean' | 'object' } = {
  piece: 'number', ppt: 'boolean', pen: 'string', grp: 'number', grpPath: 'object', grpName: 'string', stack: 'number', poly: 'object', geo: 'string', adjust: 'object', orbital: 'string', orb: 'object',
  text: 'object', textAlign: 'string', textValign: 'string', textDir: 'string', lineWidth: 'number', lineTransparency: 'number', transparency: 'number', rot: 'number', flipH: 'boolean', flipV: 'boolean', dashed: 'boolean',
  hashSpacing: 'number', dotted: 'boolean', filled: 'boolean', fill: 'string', fill2: 'string', gradAngle: 'number', gradRadial: 'boolean', shadeSteps: 'number',
  pattern: 'string', patternColor: 'string', patternSize: 'number', patternTransparency: 'number', patternClear: 'boolean', fillColor: 'string',
  fade: 'number', rounded: 'boolean', radius: 'number', shadow: 'boolean', shadowBetween: 'boolean', shadowSize: 'number', shadowColor: 'string',
  shadowOpacity: 'number', shadowAngle: 'number', shadowBlur: 'number', glow: 'object', softEdge: 'number', bevel: 'object', reflection: 'object',
  picFill: 'object', bold: 'boolean', symbol: 'string', bracket: 'string', pair: 'boolean', bracketPair: 'number', repeat: 'string', repeatLook: 'object', ignoreWarnings: 'boolean', ignored: 'object',
  picture: 'boolean', src: 'string', px: 'object', video: 'object', link: 'string', zoom: 'object', crop: 'object', phPic: 'number', look: 'object', fx: 'object',
  color: 'string', z: 'number', alt: 'string', locked: 'boolean', table: 'object', chart: 'object', math: 'object', editedOutside: 'boolean', energy: 'object',
  newman: 'object', torsion: 'object', plate: 'object', diagram: 'object', smart: 'object', holder: 'object', madeLabels: 'object', ole: 'object', cdObject: 'object', embed: 'object',
};

/** An orbital part's tag made sound: its orbital number held to the size a file's ids have (any other is dropped: the part is then read by its order), its part a whole number. Undefined for a tag that is none. */
function soundOrbital(orb: unknown): OrbitalTag | undefined {
  return soundOrbitalTag(orb);
}

/** The tag's fields that a box, oval or line may have, each of the right type (others are left out). */
function plainShapeFields(s: Record<string, unknown>): Partial<Shape> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(storedFields('shapes', s))) {
    const want = (PLAIN_SHAPE_FIELDS as Record<string, string | undefined>)[k];
    if (!want || v === null || typeof v !== want || (want === 'number' && !Number.isFinite(v))) continue;
    out[k] = v;
  }
  if (typeof out.lineTransparency === 'number') { if (out.lineTransparency > 0) out.lineTransparency = Math.min(1, out.lineTransparency); else delete out.lineTransparency; }
  if (out.orb) { const orb = soundOrbital(out.orb); if (orb) out.orb = orb; else delete out.orb; }
  // a d-orbital splitting diagram's choices made sound (a label that isn't text would stop it drawing)
  if (out.plate) out.plate = soundPlateDSplit(out.plate);
  if (out.energy) out.energy = soundEnergyZeros(out.energy);
  // a Smart Scheme's settings made sound (a text size or line width of 0 would draw nothing)
  if (out.smart) {
    const smart = cleanSmart(out.smart);
    if (smart) out.smart = smart; else delete out.smart;
  }
  return out as Partial<Shape>;
}

/** A box's, oval's or line's look, as PowerPoint can change it (see ourShape). */
// duplicate-ok: the part of GEO_LOOK_KEYS a plain box or line has (hashSpacing for its dashes)
const PLAIN_LOOK_KEYS = ['color', 'filled', 'fillColor', 'fill', 'fill2', 'gradAngle', 'gradRadial', 'shadeSteps', 'dashed', 'dotted', 'bold', 'lineWidth', 'hashSpacing', 'shadow', 'shadowSize', 'pattern', 'patternColor', 'patternSize', 'patternTransparency', 'patternClear', 'transparency', 'lineTransparency'] as const;

/**
 * What each thing on a slide saved here (read with ids from READING_IDS up) is numbered once read:
 * the id it was saved with (`saved`: by kind, the id saved to the id read with), and for the rest
 * (added in PowerPoint, or a kind saved without one) new ids after every id saved, in the order
 * they were read. An id saved is given once: a second thing with it (copied in PowerPoint, its
 * tags and all) gets a new one.
 */
function savedIdsBack(doc: Doc, saved: Record<RefKind, Map<number, number>>): Map<number, number> {
  const back = new Map<number, number>(), taken = new Set<number>();
  const savedOf = new Map<number, number>();
  let top = 0;
  for (const k of ['a', 'b', 'c', 'r', 's'] as const) {
    for (const [sid, id] of saved[k]) {
      // (an id saved is a whole number of the size a drawing's ids have, so the new ones after it are too)
      if (!Number.isSafeInteger(sid) || sid < 1 || sid >= 2 ** 31) continue;
      top = Math.max(top, sid);
      if (!savedOf.has(id)) savedOf.set(id, sid);
    }
  }
  // (every thing is read with an id from READING_IDS up)
  const all = [...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.captions.keys(), ...doc.arrows.keys(), ...doc.shapes.keys()].filter((id) => id >= READING_IDS);
  const rest: number[] = [];
  for (const id of all) {
    const sid = savedOf.get(id);
    if (sid !== undefined && !taken.has(sid)) { back.set(id, sid); taken.add(sid); } else rest.push(id);
  }
  let next = top + 1;
  for (const id of rest.sort((p, q) => p - q)) back.set(id, next++);
  return back;
}

/** A slide's contents with its things' ids for good (savedIdsBack), in the names of its kept ChemDraw objects (Doc.kept) too. */
function contentsWithIds(doc: Doc, back: Map<number, number>): Contents {
  const { kept, ...contents } = doc.contents();
  // (a chart names nothing on the slide, and one shown in several places stays one)
  const now = followIds({ ...contents, shapes: contents.shapes.map((s) => (s.chart ? { ...s, chart: undefined } : s)) }, back);
  contents.shapes.forEach(({ chart }, i) => { if (chart) now.shapes[i].chart = chart; });
  // (a kept object's names are the ids of its own file's XML, never the slide's: only what they point at changes)
  return kept ? { ...now, kept: remapKept(kept, { a: back, b: back, c: back, r: back, s: back }) } : now;
}

/**
 * The slide's references saved by id (pptx-write slideLinks), joined up again with what each
 * saved thing became. What is no longer on the slide (deleted in PowerPoint) drops out of the
 * reference; a reference naming only things that are gone is left off.
 */
function restoreLinks(doc: Doc, tag: string, saved: Record<RefKind, Map<number, number>>, drawings: { from: number; to: number; map: (p: Vec) => Vec }[]): void {
  let list: unknown;
  try { list = JSON.parse(tag); } catch { return; }
  if (!Array.isArray(list)) return;
  // (only the kinds of thing there are: a damaged tag naming 'constructor' or another name every
  // object has is skipped, not read as one)
  const idOf = (k: RefKind, id: number) => (Object.hasOwn(saved, k) ? saved[k].get(id) : undefined);
  for (const e of list as { k?: unknown; id?: unknown; f?: unknown }[]) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'number' || typeof e.k !== 'string' || !Object.hasOwn(REF_FIELDS, e.k) || !e.f || typeof e.f !== 'object') continue;
    const k = e.k as RefKind;
    const id = idOf(k, e.id);
    if (id === undefined) continue;
    // (an entry that still can't be read, whatever is damaged in it, is skipped: the rest of the slide is read)
    try {
      const patch: Record<string, unknown> = {};
      for (const [f, v] of Object.entries(e.f as Record<string, unknown>)) {
        // (a field of the wrong type, in a damaged file, names nothing: the thing keeps what it has,
        // such as the reaction step its step tag gave it)
        if (!REF_FIELDS[k].includes(f) || !wellFormedField(k, f, v)) continue;
        // (what is gone, deleted in PowerPoint, drops out: a frame keeps the members still there)
        // (and one naming only what is gone is taken off, not left naming the ids it was saved with,
        // which something new on the slide can have by now)
        patch[f] = remapField(k, f, v, idOf, true) ?? remapField(k, f, v, idOf, false);
        // (a pin was saved where its drawing stood then: moved, resized and turned as the drawing was in PowerPoint)
        const map = f === 'pin' ? drawings.find((d) => id >= d.from && id < d.to)?.map : undefined;
        if (map && k === 'r') patch[f] = mapArrowPins(patch[f] as Arrow['pin'], map);
        else if (map && k === 's') patch[f] = mapPin(patch[f] as Pin | undefined, map);
      }
      if (!Object.keys(patch).length) continue;
      if (k === 'a') doc.updateAtom(id, patch); else if (k === 'b') doc.updateBond(id, patch); else if (k === 'c') doc.updateCaption(id, patch); else if (k === 'r') doc.updateArrow(id, patch); else doc.updateShape(id, patch);
    } catch { /* skipped */ }
  }
}

/** The ends of a connector read back: where PowerPoint has each, whether that is not where it was saved, whether PowerPoint took it off the shape it joined it to (undefined: joined to nothing, in a file that doesn't say whether it was), and what it was saved stuck to. */
interface ReadEnd { at: Vec; moved: boolean; loose: boolean | undefined; glue: Arrow['from'] }
interface ReadEnds { tail: ReadEnd; head: ReadEnd; drawn: boolean }
/** A group flipped in PowerPoint: the ids of what it holds (`from` up to, not including, `to`), and which way it is flipped. */
interface FlippedGroup { from: number; to: number; h: boolean; v: boolean }

/** What an end saved stuck to a shape is stuck to now (`ids`: each shape's number when saved to its number now); a side is 0 to 3, and an end with any other in its tag is stuck to nothing. */
function gluedTo(g: Arrow['from'], ids: ReadonlyMap<number, number>): Arrow['from'] {
  const id = g ? ids.get(g.shape) : undefined;
  return g && id !== undefined && [0, 1, 2, 3].includes(g.port) ? { shape: id, port: g.port } : undefined;
}

/** How many of the flipped groups that hold a shape are flipped left to right (`h`), or top to bottom. */
function flipCounter(flipped: readonly FlippedGroup[]): (shape: number, h: boolean) => number {
  const sorted = (h: boolean, at: 'from' | 'to') => flipped.filter((f) => (h ? f.h : f.v)).map((f) => f[at]).sort((a, b) => a - b);
  const bounds = { h: [sorted(true, 'from'), sorted(true, 'to')], v: [sorted(false, 'from'), sorted(false, 'to')] };
  /** How many of `list` (sorted) are no more than `x`. */
  const upTo = (list: number[], x: number): number => {
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] <= x) lo = mid + 1; else hi = mid; }
    return lo;
  };
  return (shape, h) => { const [from, to] = bounds[h ? 'h' : 'v']; return upTo(from, shape) - upTo(to, shape); };
}

/** Whether a text is these alt texts one after the other, each once, in any order (a space between). */
function altsInOrder(text: string, alts: string[]): boolean {
  if (alts.length < 2 || text.length !== alts.reduce((n, a) => n + a.length + 1, -1)) return false;
  // (the longest that fits first, then the others; a damaged file's many alike are not all tried)
  const left = [...alts].sort((a, b) => b.length - a.length);
  let tries = 0;
  const from = (at: number): boolean => {
    if (!left.length) return true;
    for (let i = 0; i < left.length && tries < 2000; i++) {
      const a = left[i], end = at + a.length;
      if (!text.startsWith(a, at) || (end < text.length && text[end] !== ' ')) continue;
      tries++;
      left.splice(i, 1);
      if (from(end + 1)) return true;
      left.splice(i, 0, a);
    }
    return false;
  };
  return from(0);
}

/**
 * The connectors read back, each end stuck to a thing put on that thing's connection point, where the thing now is. An end
 * moved in PowerPoint and now away from that point, or that PowerPoint no longer joins to it, was taken off the thing: it stays where it was put. An end on the
 * same point of a copy PowerPoint made of the thing (`copies`, by the first of them) is stuck to that one, and one moved to
 * another side of it to that side. A shape in a flipped group has its right side on the left, or its top at the bottom, so
 * an end on it is on the side it shows on.
 */
function gluedEnds(doc: Doc, ends: ReadonlyMap<number, ReadEnds>, ids: ReadonlyMap<number, number>, copies: ReadonlyMap<number, number[]>, flipped: readonly FlippedGroup[], originals: ReadonlyMap<number, boolean>): void {
  // (a hostile file holds thousands of copies of one flipped group: nothing here looks at every
  // group or every copy for each end)
  const flips = flipCounter(flipped);
  const sideNow = (shape: number, port: number) => (port + 2 * flips(shape, port % 2 === 1)) % 4;
  const copyLists = new Map<number, Shape[]>(), grids = new Map<string, (p: Vec) => number>();
  const copiesOf = (key: number): Shape[] => {
    let list = copyLists.get(key);
    if (!list) copyLists.set(key, (list = (copies.get(key) ?? [key]).flatMap((k) => { const x = doc.shapes.get(k); return x ? [x] : []; })));
    return list;
  };
  // the first of the copies of `key` (as an index) with its connection point `side(x)` within 1 of a
  // point, -1 for none: found by the points' places
  const firstAt = (key: number, name: string, side: (x: Shape) => number): ((p: Vec) => number) => {
    let find = grids.get(`${key} ${name}`);
    if (!find) {
      // (each cell's points in their copies' order; one in the same place as another is never first)
      const cells = new Map<string, { i: number; q: Vec }[]>(), seen = new Set<string>();
      copiesOf(key).forEach((x, i) => {
        const q = gluePoint(x, side(x)), at = `${Math.floor(q.x)} ${Math.floor(q.y)}`;
        const place = `${q.x} ${q.y}`;
        if (seen.has(place)) return;
        seen.add(place);
        const cell = cells.get(at);
        if (cell) cell.push({ i, q }); else cells.set(at, [{ i, q }]);
      });
      find = (p) => {
        let best = -1;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const c of cells.get(`${Math.floor(p.x) + dx} ${Math.floor(p.y) + dy}`) ?? []) {
            if (best >= 0 && c.i >= best) break;
            if (Math.hypot(c.q.x - p.x, c.q.y - p.y) <= 1) { best = c.i; break; }
          }
        }
        return best;
      };
      grids.set(`${key} ${name}`, find);
    }
    return find;
  };
  for (const [id, read] of ends) {
    const r = doc.arrows.get(id);
    if (!r || r.pin) continue;
    const at = (now: Arrow['from'], { at: p, moved, loose, glue }: ReadEnd): { g: Arrow['from']; p: Vec } | null => {
      const g = gluedTo(glue, ids) ?? now;
      const sh = g && doc.shapes.get(g.shape);
      if (!sh) return null;
      const on = (x: Shape, port: number) => ({ g: { shape: x.id, port }, p: gluePoint(x, port) });
      const near = (x: Shape, port: number) => { const q = gluePoint(x, port); return Math.hypot(q.x - p.x, q.y - p.y) <= 1; };
      const own = on(sh, sideNow(sh.id, g.port));
      if (near(sh, own.g.port)) return own;
      // (taken off its shape in PowerPoint and put elsewhere: on nothing, whatever it is near now)
      if (moved && loose) return { g: undefined, p };
      const other = copiesOf(g.shape)[firstAt(g.shape, `shown ${g.port}`, (x) => sideNow(x.id, g.port))(p)];
      if (other) return on(other, sideNow(other.id, g.port));
      // (nor one drawn as a shape goes to a copy of the shape it was on, which is gone)
      const gone = read.drawn && !!glue && originals.get(glue.shape) === false;
      if (!moved) return gone || (loose ?? !!connectionSite(sh, g.port, 1)) ? { g: undefined, p } : own;
      let first: { i: number; side: number } | null = null;
      for (const side of [0, 1, 2, 3]) {
        const i = firstAt(g.shape, `at ${side}`, () => side)(p);
        if (i >= 0 && (!first || i < first.i)) first = { i, side };
      }
      if (first) return on(copiesOf(g.shape)[first.i], first.side);
      return { g: undefined, p };
    };
    const tail = at(r.from, read.tail), head = at(r.to, read.head);
    if (tail || head) doc.updateArrow(id, { ...(tail ? { from: tail.g, tail: tail.p } : {}), ...(head ? { to: head.g, head: head.p } : {}) });
  }
}

/**
 * The preset shapes that are lines (ECMA-376 Part 1, §20.1.10.56 ST_ShapeType): a line and the
 * straight, bent and curved connectors. Not the flowchart shapes whose names only sound like
 * lines (flowChartConnector, a circle; flowChartOffpageConnector, flowChartOnlineStorage and
 * flowChartOfflineStorage).
 */
export const LINE_PRST = /^(?:line|lineInv|straightConnector1|bentConnector[2-5]|curvedConnector[2-5])$/;
