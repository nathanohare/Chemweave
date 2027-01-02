// A slide deck: slides of one size, each with a layout and a drawing of its own, and a slide
// master that sets the look of every slide (fonts, colours, background, logo, slide numbers,
// and the drawing style of structures).
//
// The slide being edited lives in the app's one document (see Doc.swap), so every drawing
// tool, check and chemistry feature works on slides exactly as on a drawing. The other slides
// wait in documents of their own. The deck keeps one undo history across all slides: an edit
// on a slide is undone on that slide (the deck goes back to it), and adding, deleting or
// moving slides, or changing the master, are undone too.

import type { NotesLook } from './notes-look';
import type { KeptParts } from '../io/kept-parts';
import type { KeptOle, KeptPicture } from '../io/ole-kept';
import type { SlideView } from './guides';
import type { HandoutSetup, NotesPageSetup } from './notes-pages';
import type { DeckPrint } from './print-settings';
import { copyPinned, type PinnedComment } from '../document/comments';
import { scaleFigure } from '../design/figure-scale';
import { scaleTableGeometry } from '../table';
import { Doc, enhancedCenters, enhancedGroupsFor, sameData, type Atom, Arrow, Caption, Placeholder, TextBase, TextRun, ParaStyle, Contents, Shape, CellMargins, TableCell, TableData, applyBase, isWedge, inBoxDy, putInBox, type BoxText } from '../model';
import { normDegrees, turnAbout } from '../geom';
import { ANSWERS_STEP, DocStyle, keepAnswers, type PasteAnswers, ACS_1996, scaleOwnLabels, scaleOwnWidths } from '../style';
import type { FileChoices } from '../warnings/control';
import { applyStyle, type RestyleHow } from '../drawing-styles';
import { freshGroups } from '../editor/groups';
import { shapeOrder } from '../objects';
import type { Selection } from '../editor/arrange';
import { restack, stackItems, usesStacking } from '../editor/stacking';
import { mapArrowPins, mapPin } from '../chem/pins';
import { remapFrames, remapField, REF_FIELDS, type IdOf, type RefKind } from '../io/remap-refs';
import type { Rect, Vec } from '../geom';
import { ASCENT } from '../text/layout';
import { slideIdLinks, slideOfLink, mapLinks } from '../links';
import { structureBeside } from './split-slide';
import { followAtoms, followParas, stretchPath, type Transition, type Anim } from './animation';
import { normalizeRuns, plainText } from '../richtext';
import { clampZoom, copyCanvas, keyRect, newCanvas, syncCamera, type CanvasData, type Keyframe } from './canvas';
import { backgroundColour, copyBackground, isPlain, sameBackground, solid, type Background } from './background';
import { turnMorphFor } from '../morph/turn-pairing';
import type { ShowSetup, CustomShow } from './show-setup';
import { deckFormat, refLook, fitEntries, lineGap, mergeReferences, refArea, slideCiteNumbers, slideRefBlock, type DeckRefs, type LaidLine, type Measure, type RefBlock, type RefListSpec, type RefLook, type SlideRefs, type SlideZotero } from './slide-refs';
import { citeSuper, citeText, findDuplicate, type Reference } from '../document/references';
import { MASTER_PAGE, masterPageDoc, layoutPageDoc, masterBase, masterBoxes, readMasterPage, readLayoutPage, withLayout, captionLook, pagePlaceholders } from './master-view';
import { apart } from '../sheet/chart-box';
import { nudgeOver } from '../chem/atom-place';

/**
 * Settings of the deck as a whole that aren't part of its look: how the slide show runs (Set Up
 * Show) and its custom shows.
 */
export interface DeckSettings {
  show?: ShowSetup;
  customShows?: CustomShow[];
  /** File > Print's settings, as PowerPoint keeps them (print-settings.ts). */
  print?: DeckPrint;
  /** The drawing guides and grid (View > Guides, Grid and Guides). */
  view?: SlideView;
  /** The number the first slide has, when it isn't 1 (PowerPoint's Slide Size ▸ Number slides from; p:presentation firstSlideNum). */
  firstNumber?: number;
  /** The presentation's references, their citation style and how the slide lines look (see slide-refs.ts). */
  refs?: DeckRefs;
}

/** The number the first slide has: DeckSettings.firstNumber, 1 for none or one PowerPoint doesn't take (it takes 0 to 9999). */
export const firstSlideNumber = (s: DeckSettings | undefined): number => {
  const n = s?.firstNumber;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 9999 ? n : 1;
};

export const copySettings = (s: DeckSettings): DeckSettings => structuredClone(s);

export interface SlideSize {
  w: number;
  h: number;
  /** PowerPoint's name for the size (p:sldSz's type: Letter, A4, 16:9...), kept from the file read while the size stays. */
  type?: string;
  /** The size exactly as the file had it (EMU; A4 isn't a whole number of points), written back while `w` and `h` are it to the nearest point. */
  emu?: { cx: number; cy: number };
}
/** PowerPoint's names for slide sizes (ECMA-376 Part 1 §19.7.18). */
export const SLIDE_SIZE_TYPES = ['35mm', 'A3', 'A4', 'B4ISO', 'B4JIS', 'B5ISO', 'B5JIS', 'banner', 'custom', 'hagakiCard', 'ledger', 'letter', 'overhead', 'screen16x10', 'screen16x9', 'screen4x3'];
/** PowerPoint's two standard sizes, in points: widescreen 13.33 × 7.5 in, and 10 × 7.5 in. */
export const WIDE: SlideSize = { w: 960, h: 540 };
export const STANDARD: SlideSize = { w: 720, h: 540 };

/** A slide size by name, or its width and height in the unit lengths are shown in. */
export function sizeName(s: SlideSize, unit: 'in' | 'cm' = 'in'): string {
  if (s.w === WIDE.w && s.h === WIDE.h) return 'Widescreen (16:9)';
  if (s.w === STANDARD.w && s.h === STANDARD.h) return 'Standard (4:3)';
  const side = (points: number) => +((points / 72) * (unit === 'cm' ? 2.54 : 1)).toFixed(2);
  return `${side(s.w)} × ${side(s.h)} ${unit}`;
}

/** Design mode's page sizes, in points (1 in = 72 pt). */
export const DESIGN_SIZES: { id: string; name: string; group: string; size: SlideSize }[] = [
  { id: 'toc-acs', name: 'TOC graphic, ACS', group: 'Journal graphics', size: { w: 234, h: 126 } },
  { id: 'ga-elsevier', name: 'Graphical abstract, Elsevier', group: 'Journal graphics', size: { w: 368.5, h: 141.7 } },
  { id: 'toc-wiley', name: 'TOC graphic, Wiley', group: 'Journal graphics', size: { w: 155.9, h: 141.7 } },
  { id: 'toc-rsc', name: 'Graphical abstract, RSC', group: 'Journal graphics', size: { w: 226.8, h: 113.4 } },
  { id: 'figure-1', name: 'Journal figure, one column', group: 'Journal graphics', size: { w: 240, h: 216 } },
  { id: 'figure-2', name: 'Journal figure, two columns', group: 'Journal graphics', size: { w: 504, h: 288 } },
  { id: 'poster-36x48', name: 'Poster 36 × 48 in, portrait', group: 'Posters', size: { w: 2592, h: 3456 } },
  { id: 'poster-48x36', name: 'Poster 48 × 36 in, landscape', group: 'Posters', size: { w: 3456, h: 2592 } },
  { id: 'poster-a0', name: 'Poster A0', group: 'Posters', size: { w: 2384, h: 3370 } },
  { id: 'slide-wide', name: 'Slide 16:9', group: 'Screens', size: { w: 960, h: 540 } },
  { id: 'letter', name: 'Letter', group: 'Paper', size: { w: 612, h: 792 } },
  { id: 'letter-wide', name: 'Letter, landscape', group: 'Paper', size: { w: 792, h: 612 } },
  { id: 'a4', name: 'A4', group: 'Paper', size: { w: 595.3, h: 841.9 } },
];

/** How much larger than ACS 1996 structures are drawn on a design page: 1× on journal graphics and paper, 2× on slides, 4× on posters. */
export function designScale(size: SlideSize): number {
  const big = Math.max(size.w, size.h);
  return big <= 900 ? 1 : big <= 1300 ? 2 : 4;
}

/** The five layouts every deck has (PowerPoint's own, by the same names). */
export type BuiltinLayout = 'title' | 'title-content' | 'two-content' | 'title-only' | 'blank';
/** A slide's layout: one of the five built in, or one made in the slide master ('u1', 'u2'…). */
export type LayoutId = string;

export const LAYOUTS: { id: BuiltinLayout; name: string }[] = [
  { id: 'title', name: 'Title Slide' },
  { id: 'title-content', name: 'Title and Content' },
  { id: 'two-content', name: 'Two Content' },
  { id: 'title-only', name: 'Title Only' },
  { id: 'blank', name: 'Blank' },
];

export const isBuiltinLayout = (id: string): id is BuiltinLayout => LAYOUTS.some((l) => l.id === id);

/**
 * A placeholder's box on a layout, as fractions of the slide (so it suits any slide size). From a
 * PowerPoint layout, also its kind there when it is a text placeholder rather than a content one
 * (`pptType` 'body': a caption) and its text styles as the layout had them (`lst`: its lstStyle's
 * levels as XML), so its text, and its prompt while empty, look as they did in PowerPoint, and
 * the box's margins and which way its text is lined up in it (`text`).
 */
export interface PlaceholderBox {
  ph: Placeholder; x: number; y: number; w: number; h: number; justify: Caption['justify']; pptType?: 'body'; lst?: string; text?: BoxText;
  /** From a PowerPoint layout (Vertical Title and Text): the direction its text runs in, written back (20.1.10.82 ST_TextVerticalType). */
  vert?: string;
}
/** The directions a PowerPoint box's text can run in, but for the usual one. */
export const TEXT_VERTS: readonly string[] = ['vert', 'vert270', 'wordArtVert', 'eaVert', 'mongolianVert', 'wordArtVertRtl'];
/** The direction text in a box with this one runs here: down, up, or (undefined) across, also for the stacked ones, which aren't drawn so here. */
export const dirOf = (vert: string | null | undefined): Caption['dir'] => (vert === 'vert' || vert === 'eaVert' || vert === 'mongolianVert' ? 'vert' : vert === 'vert270' ? 'vert270' : undefined);
/** How far text running this way is turned, in degrees. */
export const quarterOf = (dir: Caption['dir']): number => (dir === 'vert' ? 90 : dir === 'vert270' ? -90 : 0);

/**
 * How a kind of placeholder's text looks (Slide Master view): its font, size, color, bold and
 * italic, line spacing (a multiple of single), space before and after its paragraphs in points,
 * and its bullets. On the master these are every layout's; a layout's own (LayoutDef.fmt) take
 * their place on slides with that layout. Left out, a value comes from the master.
 */
export interface PlaceholderFmt {
  font?: string; size?: number; color?: string; bold?: boolean; italic?: boolean;
  lineSpacing?: number; spaceBefore?: number; spaceAfter?: number; bullet?: 'bullet' | 'number' | 'none';
}

/** The text settings of a PlaceholderFmt (the rest are its paragraphs'). */
export const FMT_TEXT = ['font', 'size', 'color', 'bold', 'italic'] as const;
export const FMT_PARA = ['lineSpacing', 'spaceBefore', 'spaceAfter', 'bullet'] as const;

/** A picture placeholder on a layout (Picture with Caption's picture), as fractions of the slide, with its text styles as the layout had them. */
export interface PicturePlaceholder { x: number; y: number; w: number; h: number; lst?: string }

/**
 * A layout as the slide master has it: its name and placeholders. The built-in layouts can be
 * renamed and their placeholders moved; layouts made here can be anything. `titleLook` gives
 * slides with it the title slide's own colours and background (always so on Title Slide).
 */
export interface LayoutDef {
  id: LayoutId; name: string; boxes: PlaceholderBox[]; titleLook?: boolean;
  /** From a PowerPoint layout of a kind of its own (picTx: Picture with Caption): that kind, saved again. */
  pptType?: string;
  /** Its picture placeholders (see Shape.phPic). */
  pics?: PicturePlaceholder[];
  /** Its own text look for each kind of placeholder, over the master's (Slide Master view). */
  fmt?: Partial<Record<Placeholder, PlaceholderFmt>>;
  /** From a PowerPoint layout: `fmt` as its text styles gave it (see PlaceholderBox.lst), which are saved again while it is unchanged. */
  fmtRead?: Partial<Record<Placeholder, PlaceholderFmt>>;
  /**
   * What is drawn on the layout itself (Slide Master view): pictures, shapes, text and structures
   * on every slide with it, behind the slide's own things and not picked or moved there.
   */
  items?: Contents;
  /**
   * Its References placeholder (as fractions of the slide): where slides with it show their
   * reference lines, in place of the corner the lines' look picks (review round 2, finding 17).
   */
  refsBox?: { x: number; y: number; w: number; h: number };
}

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** A picture used by the master (the logo). */
export interface Image { src: string; px: { w: number; h: number } }

export interface Master {
  /** Colour of every slide (the main colour of `fill` when there is one). */
  background: string;
  /** Every slide's background when it is more than a colour: a gradient, picture, pattern or see-through colour (Format Background > Apply to All). */
  fill?: Background;
  titleFont: string;
  bodyFont: string;
  titleSize: number;
  subtitleSize: number;
  bodySize: number;
  titleColor: string;
  textColor: string;
  titleBold: boolean;
  logo: Image | null;
  logoCorner: Corner;
  /** Width of the logo on the slide, in points. */
  logoWidth: number;
  slideNumbers: boolean;
  /** Numbers on Title Slide layouts too (PowerPoint leaves them off there). */
  numberTitleSlides: boolean;
  footer: string;
  /** The date and time on every slide (Insert > Slides > Header & Footer): shown, and in which form; fixed text in place of today's date when set. */
  dateOn?: boolean;
  dateFormat?: DateFormat;
  dateFixed?: string;
  /** The footer and date are left off Title Slide layouts too (Don't show on title slide). */
  footerOffTitle?: boolean;
  /** The footer is kept but not shown (Header & Footer with Footer unticked). */
  footerOff?: boolean;
  /** Notes pages and handouts: their header, footer, date and page numbers (Header & Footer > Notes and Handouts). */
  notesHF?: NotesHF;
  /** Notes Master: notes pages' way up, slide picture and type; Handout Master: slides to a page and more. */
  notesPage?: NotesPageSetup;
  handout?: HandoutSetup;
  /** What else a PowerPoint file's Notes Master and Handout Master hold (a logo, a line), kept as it is and saved back. */
  notesMasterShapes?: KeptXmlPart[];
  handoutMasterShapes?: KeptXmlPart[];
  /** Their own themes, which the colors of those are from. */
  notesTheme?: KeptXmlPart;
  handoutTheme?: KeptXmlPart;
  /** Size and colour of the slide numbers and footer. */
  footerSize: number;
  footerColor: string;
  /** How structures are drawn on every slide: bond length, line widths, label size. */
  drawing: DocStyle;
  /** Structures pasted onto a slide are resized to the drawing style's bond length. */
  fitPasted: boolean;
  /** The design template's accent colours (its bars and lines) and the shapes it draws behind every slide. */
  accent: string;
  accent2: string;
  decor: Decor;
  /** Title slides' own background and text colours (a dark title slide); as other slides when not set. */
  titleSlide?: { background: string; titleColor: string; textColor: string; footerColor?: string; fill?: Background };
  /** The template's name, when one was used (Design > Templates). */
  template?: string;
  /** Whether the template came from Custom Themes. Older files carry only its name. */
  templateCustom?: boolean;
  /** A deck saved before the file said whether its theme is the person's own, with a built-in theme's former name (Oxford): that name, since a theme of theirs may have it. */
  formerTemplate?: string;
  /** Layouts changed or made in the slide master: built-in ones (by their own ids) as edited, then new ones in the order shown. */
  layouts?: LayoutDef[];
  /** A PowerPoint template's own artwork and theme, kept from the file the deck was opened from (see TemplateArt). */
  art?: TemplateArt;
  /** The master's and layouts' items are on every slide as its own, to change there (Slide Master ▸ Lock Layout Items unticked); new slides get them too. */
  itemsUnlocked?: boolean;
  /** The rest of each kind of placeholder's look on the master (italic, paragraph spacing, bullets; see masterFmt). */
  phFmt?: Partial<Record<Placeholder, Pick<PlaceholderFmt, 'bold' | 'italic' | 'lineSpacing' | 'spaceBefore' | 'spaceAfter' | 'bullet'>>>;
  /** How large PowerPoint's levels 2 to 9 of the body text are beside the first (0.8: 80%), as an opened file's master has them, for lines typed there later. */
  bodyScale?: number[];
  /** Where the master's own title and text boxes are (Slide Master view); layouts whose boxes are there follow them. Title and Content's when not set. */
  phBoxes?: PlaceholderBox[];
  /** What is drawn on the master itself (Slide Master view): on every slide, behind its layout's things. */
  items?: Contents;
}

/**
 * A PowerPoint template's artwork: the pictures, shapes and text its slide master and layouts
 * draw behind every slide (a title bar, rules, a university's seal), which aren't placeholders.
 * PowerPoint shows them on every slide of a layout unless the layout or slide hides them
 * (showMasterSp="0"). They are kept as the file had them, drawn behind the slides here and
 * written back into the master and layouts when saved, with the file's own theme, which their
 * colors and styles refer to.
 */
export interface TemplateArt {
  /** The slide size the artwork was made for (it is scaled to the deck's size when that differs). */
  size: SlideSize;
  /** The master's artwork: on every slide unless its layout or the slide hides it. */
  master?: ArtLayer;
  /** Each layout's own artwork, by layout id. */
  layouts?: Record<LayoutId, ArtLayer>;
  /** The file's theme (its colors, fonts and fill styles), with the pictures it uses. */
  theme?: KeptXmlPart;
  /** The master's color map (a dark template maps the background to dk1), where it isn't PowerPoint's usual one. */
  clrMap?: Record<string, string>;
  /**
   * The theme colors the file's master, layouts and slides use (schemeClr, with the changes made
   * to them: lighter, darker, less saturated...), by the color each comes to ("#rrggbb"). A color
   * that still is one of them is saved as that theme color again, so it follows a change of theme
   * in PowerPoint as it did before.
   */
  colors?: Record<string, ThemeColor>;
}

/** A theme color as PowerPoint wrote it: its name in the color map (accent1, tx1...) and its changes in order (lumMod 75000...). */
export interface ThemeColor { scheme: string; mods?: [string, string][] }

/** One master's or layout's artwork. */
export interface ArtLayer {
  /** What it draws, as this program's objects (drawn behind the slide; never edited here). */
  contents: Contents;
  /** Each shape's XML as the file had it, back to front; its links to pictures name `rels` (see KeptXmlPart). */
  xml: string[];
  rels: KeptRel[];
  /** The layout hides the master's artwork (showMasterSp="0"). */
  hideMaster?: boolean;
  /** The layout's own color map (clrMapOvr), which its artwork's theme colors go through. */
  clrMap?: Record<string, string>;
}

/**
 * A part kept as XML. Where it points at another part (a picture), the relationship id in the XML
 * is `__REL_n__`, naming `rels[n]`; the ids are made again when it is saved.
 */
export interface KeptXmlPart { xml: string; rels: KeptRel[] }

/** A kept part's relationship: a picture (its bytes as a data URL) or a link outside the file. */
export interface KeptRel { type: string; data?: string; ext?: string; target?: string; external?: boolean }

/**
 * Shapes a design template draws behind every slide, in its accent colours: a bar along the top,
 * a band behind the title, a strip down the left side, a rule under the title, triangles in a
 * corner, a band along the bottom, or a frame round the slide.
 */
export type Decor = 'none' | 'top-bar' | 'title-band' | 'left-strip' | 'title-rule' | 'corner' | 'footer-band' | 'frame'
  | 'right-strip' | 'side-bars' | 'double-rule' | 'hairlines' | 'title-tab' | 'header-block' | 'two-tone-footer' | 'crop-marks' | 'stripes' | 'hexagons';

export const DECORS: { id: Decor; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'top-bar', name: 'Bar along the top' },
  { id: 'title-band', name: 'Band behind the title' },
  { id: 'left-strip', name: 'Strip down the left side' },
  { id: 'title-rule', name: 'Rule under the title' },
  { id: 'corner', name: 'Triangles in the corner' },
  { id: 'footer-band', name: 'Band along the bottom' },
  { id: 'frame', name: 'Frame around the slide' },
  { id: 'right-strip', name: 'Strip down the right side' },
  { id: 'side-bars', name: 'Bars down both sides' },
  { id: 'double-rule', name: 'Double rule under the title' },
  { id: 'hairlines', name: 'Thin rules at the top and bottom' },
  { id: 'title-tab', name: 'Tab beside the title' },
  { id: 'header-block', name: 'Block at the top left' },
  { id: 'two-tone-footer', name: 'Two-color band along the bottom' },
  { id: 'crop-marks', name: 'Corner marks' },
  { id: 'stripes', name: 'Stripes along the top' },
  { id: 'hexagons', name: 'Hexagons in the corner' },
];

/** The colours a slide with this layout uses: title slides can have their own. */
export function slideColours(m: Master, layout: LayoutId): { background: string; titleColor: string; textColor: string; footerColor: string } {
  const t = titleLook(m, layout) ? m.titleSlide : undefined;
  return {
    background: t?.background ?? m.background,
    titleColor: t?.titleColor ?? m.titleColor,
    textColor: t?.textColor ?? m.textColor,
    footerColor: t?.footerColor ?? (t ? t.textColor : m.footerColor),
  };
}

/**
 * The background of a slide with this layout: its own (Format Background) when it has one, else
 * the title slides' own, else the master's.
 */
export function slideBackground(m: Master, layout: LayoutId, own?: Background): Background {
  if (own) return own;
  const t = titleLook(m, layout) ? m.titleSlide : undefined;
  if (t) return t.fill ?? solid(t.background);
  return m.fill ?? solid(m.background);
}

/** One of a template's shapes: a box, a line (x1,y1 to x2,y2, `width` points wide), or a filled triangle. */
export type DecorShape =
  | { kind: 'rect'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { kind: 'frame'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { kind: 'tri'; pts: [number, number][]; color: string }
  /** A closed outline (the hexagons), `width` points wide, not filled. */
  | { kind: 'poly'; pts: [number, number][]; color: string; width: number };

/** A ring's hexagon with a point at the top (as structures are drawn), centered on (cx, cy), `r` from center to corner. */
function hexagon(cx: number, cy: number, r: number): [number, number][] {
  return [0, 1, 2, 3, 4, 5].map((i) => {
    const t = (Math.PI / 3) * i - Math.PI / 2;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as [number, number];
  });
}

/**
 * Where a template's shapes go on a slide of this size and layout, in points.
 *
 * The title slide's own (bigger) shapes go only on layouts shaped like a title slide: ones with
 * the title slide's colors, no text box, and the title (if any) lower than the top of the slide.
 * Giving Title and Content or Title Only the title slide's colors changes their colors and
 * background, not their shapes. Shapes that belong to the title (the band behind it, the rule or
 * tab by it) follow the layout's title placeholder, wherever it has been moved; a layout without
 * a title puts them where the built-in layout has its title.
 */
export function decorShapes(size: SlideSize, m: Master, layout: LayoutId): DecorShape[] {
  const { w, h } = size;
  const def = layoutDef(m, layout);
  const own = def.boxes.find((x) => x.ph === 'title');
  const title = titleLook(m, layout) && !def.boxes.some((x) => x.ph === 'body') && (!own || own.y + own.h / 2 > 0.25);
  const tb = own ?? builtinLayout(title ? 'title' : 'title-content').boxes[0];
  // (fractions of the slide) the title's bottom edge; on a title slide the rule sits a little
  // below it, halfway to the subtitle; elsewhere right under it
  const under = tb.y + tb.h, mid = under + 0.02;
  // a short rule under the title, `half` of the slide's width each side of its middle when the
  // title is centered, else from the side the title's text starts at (at most the title's width)
  const across = (half: number): [number, number] => {
    const span = Math.min(2 * half, tb.w);
    const x1 = tb.justify === 'right' ? tb.x + tb.w - span : tb.justify === 'center' ? tb.x + (tb.w - span) / 2 : tb.x;
    return [x1 * w, (x1 + span) * w];
  };
  const a = m.accent, b = m.accent2;
  switch (m.decor) {
    case 'top-bar':
      return title
        ? [{ kind: 'rect', x1: 0, y1: 0, x2: w, y2: 0.035 * h, color: a }, { kind: 'rect', x1: 0, y1: h - 0.035 * h, x2: w, y2: h, color: a }]
        : [{ kind: 'rect', x1: 0, y1: 0, x2: w, y2: 0.022 * h, color: a }];
    case 'title-band': {
      // behind the title, running to the top edge when the title is near it
      const top = tb.y - 0.042;
      return [{ kind: 'rect', x1: 0, y1: top < 0.03 ? 0 : top * h, x2: w, y2: (under + 0.01) * h, color: a }];
    }
    case 'left-strip':
      return [{ kind: 'rect', x1: 0, y1: 0, x2: (title ? 0.02 : 0.014) * w, y2: h, color: a }];
    case 'title-rule': {
      if (title) { const [x1, x2] = across(0.2); return [{ kind: 'line', x1, y1: mid * h, x2, y2: mid * h, color: a, width: 2 }]; }
      return [{ kind: 'line', x1: tb.x * w, y1: under * h, x2: (tb.x + tb.w) * w, y2: under * h, color: a, width: 2 }];
    }
    case 'corner': {
      const k = (title ? 0.34 : 0.2) * h;
      return [
        { kind: 'tri', pts: [[w, h - 1.6 * k], [w, h], [w - 1.6 * k, h]], color: b },
        { kind: 'tri', pts: [[w, h - k], [w, h], [w - k, h]], color: a },
      ];
    }
    case 'footer-band':
      return [{ kind: 'rect', x1: 0, y1: (title ? 0.86 : 0.905) * h, x2: w, y2: h, color: a }];
    case 'frame': {
      const d = 0.02 * Math.min(w, h) + 0.012 * w;
      return [{ kind: 'frame', x1: d, y1: d, x2: w - d, y2: h - d, color: a, width: 1.5 }];
    }
    case 'right-strip':
      return [{ kind: 'rect', x1: w - (title ? 0.02 : 0.014) * w, y1: 0, x2: w, y2: h, color: a }];
    case 'side-bars': {
      const k = (title ? 0.02 : 0.01) * w;
      return [{ kind: 'rect', x1: 0, y1: 0, x2: k, y2: h, color: a }, { kind: 'rect', x1: w - k, y1: 0, x2: w, y2: h, color: b }];
    }
    case 'double-rule': {
      if (title) {
        const [l1, r1] = across(0.2), [l2, r2] = across(0.12);
        return [{ kind: 'line', x1: l1, y1: (mid - 0.006) * h, x2: r1, y2: (mid - 0.006) * h, color: a, width: 2 },
          { kind: 'line', x1: l2, y1: (mid + 0.006) * h, x2: r2, y2: (mid + 0.006) * h, color: b, width: 1 }];
      }
      const x1 = tb.x * w, x2 = (tb.x + tb.w) * w;
      return [{ kind: 'line', x1, y1: under * h, x2, y2: under * h, color: a, width: 2 },
        { kind: 'line', x1, y1: (under + 0.012) * h, x2, y2: (under + 0.012) * h, color: b, width: 1 }];
    }
    case 'hairlines':
      return title
        ? [{ kind: 'line', x1: 0.2 * w, y1: 0.25 * h, x2: 0.8 * w, y2: 0.25 * h, color: a, width: 1.5 },
          { kind: 'line', x1: 0.2 * w, y1: 0.75 * h, x2: 0.8 * w, y2: 0.75 * h, color: a, width: 1.5 }]
        : [{ kind: 'line', x1: 0.05 * w, y1: 0.035 * h, x2: 0.95 * w, y2: 0.035 * h, color: a, width: 0.75 },
          { kind: 'line', x1: 0.05 * w, y1: 0.915 * h, x2: 0.95 * w, y2: 0.915 * h, color: b, width: 0.75 }];
    case 'title-tab': {
      if (title) { const [x1, x2] = across(0.04); return [{ kind: 'rect', x1, y1: (mid - 0.005) * h, x2, y2: (mid + 0.005) * h, color: a }]; }
      // a short upright tab just left of the title
      const x1 = Math.max(0, tb.x - 0.025);
      return [{ kind: 'rect', x1: x1 * w, y1: (tb.y + 0.005) * h, x2: (x1 + 0.008) * w, y2: Math.max(tb.y + 0.01, under - 0.022) * h, color: a }];
    }
    case 'header-block':
      return title
        // (on the title slide a block at the top left over a rule along the top, so the title stays centered)
        ? [{ kind: 'rect', x1: 0, y1: 0, x2: 0.2 * w, y2: 0.1 * h, color: a }, { kind: 'rect', x1: 0.2 * w, y1: 0, x2: w, y2: 0.012 * h, color: b }]
        : [{ kind: 'rect', x1: 0, y1: 0, x2: 0.03 * w, y2: under * h, color: a }, { kind: 'line', x1: 0.03 * w, y1: under * h, x2: w, y2: under * h, color: b, width: 1 }];
    case 'two-tone-footer': {
      const y = (title ? 0.95 : 0.975) * h;
      return [{ kind: 'rect', x1: 0, y1: y, x2: 0.7 * w, y2: h, color: a }, { kind: 'rect', x1: 0.7 * w, y1: y, x2: w, y2: h, color: b }];
    }
    case 'crop-marks': {
      const d = 0.035 * h, k = 0.06 * h;
      const L = (x1: number, y1: number, x2: number, y2: number): DecorShape => ({ kind: 'line', x1, y1, x2, y2, color: a, width: 1.5 });
      return [
        L(d, d, d + k, d), L(d, d, d, d + k), L(w - d - k, d, w - d, d), L(w - d, d, w - d, d + k),
        L(d, h - d, d + k, h - d), L(d, h - d - k, d, h - d), L(w - d - k, h - d, w - d, h - d), L(w - d, h - d - k, w - d, h - d),
      ];
    }
    case 'stripes': {
      const u = (title ? 0.02 : 0.01) * h;
      const band = (y: number): DecorShape[] => [
        { kind: 'rect', x1: 0, y1: y, x2: w, y2: y + u, color: a },
        { kind: 'rect', x1: 0, y1: y + u, x2: w, y2: y + 1.6 * u, color: b },
        { kind: 'rect', x1: 0, y1: y + 1.6 * u, x2: w, y2: y + 2 * u, color: a },
      ];
      return title ? [...band(0), ...band(h - 2 * u)] : band(0);
    }
    case 'hexagons': {
      // fused rings, as in a drawn structure: one in the corner and its neighbors, partly off the slide
      const r = (title ? 0.2 : 0.11) * h, step = r * Math.sqrt(3);
      const cx = w - 0.25 * r, cy = title ? h - 0.35 * r : 0.3 * r;
      const ring = (x: number, color: string): DecorShape => ({ kind: 'poly', pts: hexagon(x, cy, r), color, width: title ? 3 : 2 });
      return title ? [ring(cx, b), ring(cx - step, a), ring(cx - 2 * step, b)] : [ring(cx, b), ring(cx - step, a)];
    }
    default:
      return [];
  }
}

/**
 * A template's shapes (and logo) as shapes on a slide, locked at the back: what Keep Source
 * Formatting puts on a slide from a deck with another template, in place of this deck's.
 */
export function masterGraphics(size: SlideSize, m: Master, layout: LayoutId, z: number): Omit<Shape, 'id'>[] {
  const lock = { locked: true, z } as const;
  const out: Omit<Shape, 'id'>[] = decorShapes(size, m, layout).map((sh): Omit<Shape, 'id'> => {
    if (sh.kind === 'rect') return { kind: 'rect', x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, filled: true, color: sh.color, fillColor: sh.color, lineWidth: 0, name: 'Template band', ...lock };
    if (sh.kind === 'frame') return { kind: 'rect', x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, color: sh.color, lineWidth: sh.width, name: 'Template frame', ...lock };
    if (sh.kind === 'line') return { kind: 'line', x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, color: sh.color, lineWidth: sh.width, name: 'Template rule', ...lock };
    if (sh.kind === 'poly') {
      const xs = sh.pts.map((q) => q[0]), ys = sh.pts.map((q) => q[1]);
      // a ring's hexagon: PowerPoint's hexagon turned a quarter, so a point is at the top
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const hw = (Math.max(...ys) - Math.min(...ys)) / 2, hh = (Math.max(...xs) - Math.min(...xs)) / 2;
      return { kind: 'geo', geo: 'hexagon', x1: cx - hw, y1: cy - hh, x2: cx + hw, y2: cy + hh, rot: 90, color: sh.color, lineWidth: sh.width, name: 'Template ring', ...lock };
    }
    // the corner's right triangles (right angle bottom right): a right triangle turned three quarters
    const xs = sh.pts.map((q) => q[0]), ys = sh.pts.map((q) => q[1]);
    return { kind: 'geo', geo: 'rtTriangle', x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys), rot: 270, filled: true, color: sh.color, fillColor: sh.color, lineWidth: 0, name: 'Template corner', ...lock };
  });
  const logo = decorFrames(size, m).logo;
  if (m.logo && logo) out.push({ kind: 'picture', ...logo, src: m.logo.src, px: { ...m.logo.px }, name: 'Logo', ...lock });
  return out;
}

/**
 * The filled shapes a slide's template draws behind the slide's own things, back to front as
 * deck/slide-view.ts drawScreen draws them: its artwork from PowerPoint, the things put on the
 * master and the layout in Slide Master view, and its bands and corners. For the accessibility
 * check, which needs to know what is behind text. None on a canvas slide, where they stay on the
 * screen while the canvas moves (screenFills).
 */
export function pageFills(p: { size: SlideSize; master: Master; layout: LayoutId; hideGraphics?: boolean; ownItems?: boolean; view?: Rect }): Shape[] {
  if (p.hideGraphics || p.view) return [];
  const out: Shape[] = [];
  const inOrder = (c: Contents) => shapeOrder(c.shapes);
  const art = p.master.art;
  if (art) {
    const kx = p.size.w / (art.size?.w || p.size.w), ky = p.size.h / (art.size?.h || p.size.h);
    const own = art.layouts?.[p.layout];
    for (const l of [own?.hideMaster ? undefined : art.master, own]) {
      if (l?.xml.length) out.push(...inOrder(l.contents).map((s) => ({ ...s, x1: s.x1 * kx, y1: s.y1 * ky, x2: s.x2 * kx, y2: s.y2 * ky, ...(s.poly ? { poly: s.poly.map((q) => ({ x: q.x * kx, y: q.y * ky })) } : {}) })));
    }
  }
  if (!p.ownItems) for (const c of [p.master.items, layoutDef(p.master, p.layout).items]) if (c) out.push(...inOrder(c));
  out.push(...masterGraphics(p.size, p.master, p.layout, 0).map((s) => ({ ...s, id: 0 }) as Shape));
  // (a picture's colors aren't known: its shape's own color, under it, never shows)
  return out.filter((s) => s.filled && !s.hidden && !s.picFill);
}

/** The filled shapes a canvas slide's template keeps on the screen at a keyframe, in slide points: `view` is the part of the canvas shown there, `k` canvas points to a slide point. */
export interface ScreenFills { view: Rect; k: number; fills: Shape[] }

/** What a canvas slide's template shows behind its things at one of its keyframes (its page there, Deck.page); null where nothing is. */
export function screenFills(p: Parameters<typeof pageFills>[0]): ScreenFills | null {
  if (!p.view) return null;
  const fills = pageFills({ ...p, view: undefined });
  return fills.length ? { view: p.view, k: (p.view.x2 - p.view.x1) / p.size.w, fills } : null;
}

/** ACS Document 1996 at twice the size: structures that read well on a projector. */
export function slideDrawingStyle(k = 2): DocStyle {
  const a = ACS_1996;
  return {
    ...a, name: `ACS Document 1996 × ${k}`,
    bondLength: a.bondLength * k, lineWidth: a.lineWidth * k, boldWidth: a.boldWidth * k, marginWidth: a.marginWidth * k,
    hashSpacing: a.hashSpacing * k, labelSize: a.labelSize * k, captionSize: a.captionSize * k,
  };
}

export function defaultMaster(): Master {
  return {
    background: '#ffffff',
    titleFont: 'Arial', bodyFont: 'Arial',
    titleSize: 36, subtitleSize: 24, bodySize: 24,
    titleColor: '#000000', textColor: '#000000', titleBold: true,
    logo: null, logoCorner: 'bottom-right', logoWidth: 72,
    slideNumbers: true, numberTitleSlides: false, footer: '', footerSize: 12, footerColor: '#7f7f7f',
    drawing: slideDrawingStyle(),
    fitPasted: true,
    accent: '#2f6fdf', accent2: '#9aa5b1', decor: 'none',
  };
}

/** A master from a saved file, with the settings newer than the file filled in. */
export function completeMaster(m: Partial<Master>): Master {
  return { ...defaultMaster(), ...m };
}

/** The usual bullets of a kind of placeholder: text boxes have them, titles and subtitles don't. */
const usualBullet = (ph: Placeholder): 'bullet' | 'none' => (ph === 'body' ? 'bullet' : 'none');

/** The master's look for a kind of placeholder (in a layout's colors when given: a title slide's own). */
export function masterFmt(m: Master, ph: Placeholder, layout?: LayoutId): PlaceholderFmt {
  const c = layout ? slideColours(m, layout) : m;
  const own = m.phFmt?.[ph] ?? {};
  const text: PlaceholderFmt = ph === 'title'
    ? { font: m.titleFont, size: m.titleSize, color: c.titleColor, bold: m.titleBold }
    : { font: m.bodyFont, size: ph === 'subtitle' ? m.subtitleSize : m.bodySize, color: c.textColor, bold: !!own.bold };
  return { ...text, italic: !!own.italic, lineSpacing: own.lineSpacing ?? 1, spaceBefore: own.spaceBefore ?? 0, spaceAfter: own.spaceAfter ?? 0, bullet: own.bullet ?? usualBullet(ph) };
}

/** How a kind of placeholder looks on slides with this layout: the master's, with the layout's own over it. */
export function phFmt(m: Master, layout: LayoutId, ph: Placeholder): PlaceholderFmt {
  const own = layoutDef(m, layout).fmt?.[ph] ?? {};
  const out = masterFmt(m, ph, layout);
  for (const k of [...FMT_TEXT, ...FMT_PARA]) if (own[k] !== undefined) (out as Record<string, unknown>)[k] = own[k];
  return out;
}

/**
 * The look of each kind of placeholder text, from the master (on a title slide, in its own
 * colours) and the layout's own looks; without `own`, the master's alone.
 */
export function textStyles(m: Master, layout?: LayoutId, own = true): Record<Placeholder, TextBase> {
  const out = {} as Record<Placeholder, TextBase>;
  for (const ph of ['title', 'subtitle', 'body'] as const) {
    const f = layout && own ? phFmt(m, layout, ph) : masterFmt(m, ph, layout);
    out[ph] = { font: f.font, size: f.size, color: f.color, ...(f.bold ? { bold: true } : {}), ...(f.italic ? { italic: true } : {}) };
  }
  return out;
}

/** Paragraph formatting for a placeholder's paragraph in this look (its bullet and spacing). */
export function paraOf(f: PlaceholderFmt): ParaStyle {
  return {
    ...(f.bullet && f.bullet !== 'none' ? { list: f.bullet } : {}),
    ...(f.spaceBefore ? { spaceBefore: f.spaceBefore } : {}),
    ...(f.spaceAfter ? { spaceAfter: f.spaceAfter } : {}),
  };
}

/**
 * A placeholder's paragraphs moved from one look to another: line spacing, spacing and bullets
 * that were the old look's take the new one's; ones set on the slide itself stay as they are.
 */
export function refitParas(c: Pick<Caption, 'runs' | 'paras' | 'lineSpacing'>, from: PlaceholderFmt, to: PlaceholderFmt): Pick<Caption, 'paras' | 'lineSpacing'> {
  const n = 1 + c.runs.reduce((k, r) => k + (r.text.match(/\n/g)?.length ?? 0), 0);
  const paras: ParaStyle[] = [];
  for (let i = 0; i < Math.max(n, c.paras?.length ?? 0); i++) {
    const p: ParaStyle = { ...(c.paras?.[i] ?? {}) };
    if ((p.list ?? 'none') === (from.bullet ?? 'none') && from.bullet !== to.bullet) { if (to.bullet && to.bullet !== 'none') p.list = to.bullet; else delete p.list; }
    for (const k of ['spaceBefore', 'spaceAfter'] as const) {
      if ((p[k] ?? 0) === (from[k] ?? 0) && from[k] !== to[k]) { if (to[k]) p[k] = to[k]; else delete p[k]; }
    }
    paras.push(p);
  }
  while (paras.length && !Object.keys(paras[paras.length - 1]).length) paras.pop();
  const ls = (c.lineSpacing ?? 1) === (from.lineSpacing ?? 1) && from.lineSpacing !== to.lineSpacing ? to.lineSpacing : c.lineSpacing;
  return { paras: paras.length ? paras : undefined, lineSpacing: ls === 1 ? undefined : ls };
}

/** Where the slide number, footer and logo go on every slide (in points), as on screen and in saved files. */
export function decorFrames(size: SlideSize, m: Master): { number: Rect; footer: Rect; date: Rect; logo: Rect | null } {
  const mx = 0.05 * size.w, h = Math.max(m.footerSize * 1.6, 0.05 * size.h);
  const y1 = size.h - 0.035 * size.h - h;
  const number = { x1: size.w - mx - 0.18 * size.w, y1, x2: size.w - mx, y2: y1 + h };
  const footer = { x1: 0.3 * size.w, y1, x2: 0.7 * size.w, y2: y1 + h };
  const date = { x1: mx, y1, x2: mx + 0.22 * size.w, y2: y1 + h };
  let logo: Rect | null = null;
  if (m.logo) {
    const w = m.logoWidth, lh = (w * m.logo.px.h) / Math.max(1, m.logo.px.w);
    const pad = 0.025 * size.w;
    const x1 = m.logoCorner.endsWith('left') ? pad : size.w - pad - w;
    const top = m.logoCorner.startsWith('top') ? pad : size.h - pad - lh;
    logo = { x1, y1: top, x2: x1 + w, y2: top + lh };
  }
  return { number, footer, date, logo };
}

/** A slide's reference lines (or a References slide's list) laid out: where the block's top left is, its lines and their size. */
export interface PlacedRefs { x: number; w: number; top: number; align: 'left' | 'center' | 'right'; lines: LaidLine[]; size: number; color?: string; /** The References slide's list. */ list?: true }

/**
 * Where a slide's reference lines go, and their lines, measured with `measure`: above the row of
 * slide number, footer and date when the slide shows any of them, in the place the look picks,
 * made smaller to fit. A References slide lists them under its title, filling the slide.
 */
export function placeRefs(p: { size: SlideSize; master: Master; layout: LayoutId; hf?: SlideHF; refs?: RefBlock }, measure: Measure): PlacedRefs | null {
  const b = p.refs;
  if (!b?.entries.length) return null;
  const { size, master: m } = p;
  const d = decorFrames(size, m);
  const row = showsNumber(m, p.layout, p.hf) || showsFooter(m, p.layout, p.hf) || showsDate(m, p.layout, p.hf);
  const rowTop = row ? (d.footer.y1 + d.footer.y2) / 2 - 0.6 * m.footerSize - 2 : null;
  const color = b.look.color;
  if (b.list) {
    const t = layoutFrames('title-only', size, m).find((f) => f.ph === 'title');
    const x = t?.x ?? 0.05 * size.w, w = t?.w ?? 0.9 * size.w;
    const top = (t ? t.y + t.h : 0.2 * size.h) + 0.02 * size.h;
    const bottom = rowTop ?? size.h - 0.04 * size.h;
    const fit = fitEntries(b.entries, w, bottom - top, b.look.size, measure, 8);
    return { x, w, top, align: 'left', ...fit, ...(color ? { color } : {}), list: true };
  }
  // the layout's References placeholder, when it has one: the lines fill it from the top
  const box = refsBoxRect(m, p.layout, size);
  if (box) {
    const fit = fitEntries(b.entries, box.x2 - box.x1, box.y2 - box.y1, b.look.size, measure);
    return { x: box.x1, w: box.x2 - box.x1, top: box.y1, align: 'left', ...fit, ...(color ? { color } : {}) };
  }
  const a = refArea(b.look.place, size.w, size.h, rowTop);
  const fit = fitEntries(b.entries, a.w, a.bottom - a.top, b.look.size, measure);
  const top = a.fromTop ? a.top : a.bottom - fit.lines.length * lineGap(fit.size);
  return { x: a.x, w: a.w, top, align: a.align, ...fit, ...(color ? { color } : {}) };
}

/** Does this slide show its number? (`hf`: the slide's own say, from Header & Footer > Apply.) */
export function showsNumber(m: Master, layout: LayoutId, hf?: SlideHF): boolean {
  return hf?.number ?? (m.slideNumbers && (!titleLook(m, layout) || m.numberTitleSlides));
}

/** Does this slide show the footer? */
export function showsFooter(m: Master, layout: LayoutId, hf?: SlideHF): boolean {
  return !!footerText(m, hf).trim() && (hf?.footer ?? (!m.footerOff && !(m.footerOffTitle && titleLook(m, layout))));
}

/** The footer text a slide shows when it shows one: its own (typed for it alone), else the master's. */
export const footerText = (m: Master, hf?: SlideHF): string => hf?.footerText ?? m.footer;

/** Does this slide show the date? */
export function showsDate(m: Master, layout: LayoutId, hf?: SlideHF): boolean {
  return hf?.date ?? (!!m.dateOn && !(m.footerOffTitle && titleLook(m, layout)));
}

/**
 * Header & Footer > Apply (not Apply to All): which of the slide number, footer and date this
 * slide shows, in place of what the master says (each left out: as the master says).
 */
export interface SlideHF {
  number?: boolean; footer?: boolean; date?: boolean;
  /** Footer text typed for this slide alone (Apply, or a slide's own footer in PowerPoint), in place of the master's. */
  footerText?: string;
  /** The form of today's date picked for this slide alone (Apply, or a slide's own date field in PowerPoint), in place of the master's. */
  dateFormat?: DateFormat;
  /** Fixed date text typed for this slide alone, in place of the master's ('': today's date, though the master's is fixed). */
  dateFixed?: string;
}

/** The date a slide shows when it shows one: its own form or fixed text (Apply), else the master's (for dateText). */
export function slideDate(m: Pick<Master, 'dateFixed' | 'dateFormat'>, hf?: SlideHF): Pick<Master, 'dateFixed' | 'dateFormat'> {
  const fixed = hf?.dateFixed ?? m.dateFixed, format = hf?.dateFormat ?? m.dateFormat;
  return { ...(fixed !== undefined ? { dateFixed: fixed } : {}), ...(format !== undefined ? { dateFormat: format } : {}) };
}

/**
 * Notes pages' and handouts' header, footer, date (today's, or fixed text) and page numbers.
 * `headerOff` and `footerOff` hide a header or footer that has text, keeping the text for when it
 * is turned on again (PowerPoint's hdr="0" and ftr="0").
 */
export interface NotesHF { header: string; footer: string; date: boolean; dateFormat?: DateFormat; dateFixed?: string; pageNumbers: boolean; headerOff?: boolean; footerOff?: boolean }

/** The header and footer text notes pages and handouts show: empty when off. */
export const notesHeaderShown = (hf: NotesHF): string => (hf.headerOff ? '' : hf.header);
export const notesFooterShown = (hf: NotesHF): string => (hf.footerOff ? '' : hf.footer);

export const defaultNotesHF = (): NotesHF => ({ header: '', footer: '', date: false, pageNumbers: true });

/** The ways of writing the date and time that PowerPoint's date fields have (datetime1 to datetime13). */
export type DateFormat = 'datetime1' | 'datetime2' | 'datetime3' | 'datetime4' | 'datetime5' | 'datetime6' | 'datetime7' | 'datetime8' | 'datetime9' | 'datetime10' | 'datetime11' | 'datetime12' | 'datetime13';

export const DATE_FORMATS: { id: DateFormat; name: string }[] = [
  { id: 'datetime1', name: '10/22/2026' },
  { id: 'datetime2', name: 'Thursday, October 22, 2026' },
  { id: 'datetime3', name: '22 October 2026' },
  { id: 'datetime4', name: 'October 22, 2026' },
  { id: 'datetime5', name: '22-Oct-26' },
  { id: 'datetime6', name: 'October 26' },
  { id: 'datetime7', name: 'Oct-26' },
  { id: 'datetime8', name: '10/22/2026 3:45 PM' },
  { id: 'datetime9', name: '10/22/2026 3:45:12 PM' },
  { id: 'datetime10', name: '15:45' },
  { id: 'datetime11', name: '15:45:12' },
  { id: 'datetime12', name: '3:45 PM' },
  { id: 'datetime13', name: '3:45:12 PM' },
];

/** A valid PowerPoint date format id (`datetime1` to `datetime13`), falling back to `datetime1`. */
export const safeDateFormat = (f: string | undefined): DateFormat => (f && /^datetime([1-9]|1[0-3])$/.test(f) ? f as DateFormat : 'datetime1');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A date and time written in one of PowerPoint's forms (as its date fields show it, in English). */
export function formatDate(d: Date, f: DateFormat = 'datetime1'): string {
  const M = d.getMonth(), D = d.getDate(), Y = d.getFullYear(), yy = String(Y % 100).padStart(2, '0');
  const H = d.getHours(), mm = String(d.getMinutes()).padStart(2, '0'), ss = String(d.getSeconds()).padStart(2, '0');
  const h12 = `${H % 12 || 12}`, ap = H < 12 ? 'AM' : 'PM';
  const mdy = `${M + 1}/${D}/${Y}`;
  switch (f) {
    case 'datetime2': return `${DAYS[d.getDay()]}, ${MONTHS[M]} ${D}, ${Y}`;
    case 'datetime3': return `${D} ${MONTHS[M]} ${Y}`;
    case 'datetime4': return `${MONTHS[M]} ${D}, ${Y}`;
    case 'datetime5': return `${D}-${MONTHS[M].slice(0, 3)}-${yy}`;
    case 'datetime6': return `${MONTHS[M]} ${yy}`;
    case 'datetime7': return `${MONTHS[M].slice(0, 3)}-${yy}`;
    case 'datetime8': return `${mdy} ${h12}:${mm} ${ap}`;
    case 'datetime9': return `${mdy} ${h12}:${mm}:${ss} ${ap}`;
    case 'datetime10': return `${H}:${mm}`;
    case 'datetime11': return `${H}:${mm}:${ss}`;
    case 'datetime12': return `${h12}:${mm} ${ap}`;
    case 'datetime13': return `${h12}:${mm}:${ss} ${ap}`;
    default: return mdy;
  }
}

/** The date a slide shows: the fixed text, else today's in the master's form. */
export function dateText(m: Pick<Master, 'dateFixed' | 'dateFormat'>, now = new Date()): string {
  return m.dateFixed?.trim() ? m.dateFixed : formatDate(now, m.dateFormat);
}

/** A box on a slide that a layout fills with a placeholder. */
export interface Frame { ph: Placeholder; x: number; y: number; w: number; h: number; justify: Caption['justify']; /** Its margins and up-and-down alignment, from a PowerPoint file. */ text?: BoxText; /** Long text is made smaller to fit it. */ shrink?: boolean; /** The direction its text runs in (PlaceholderBox.vert). */ vert?: string }

/**
 * Where each built-in layout puts its title and text, as fractions of the slide so they suit both
 * sizes. Two Content has two text boxes side by side (left first).
 */
const FRAMES: Record<BuiltinLayout, [Placeholder, number, number, number, number, Caption['justify']][]> = {
  // the title slide: a one-line title just above the middle of the slide, the subtitle as far below
  // it, so a rule or tab just under the title (see decorShapes) sits halfway between them
  title: [['title', 0.08, 0.387, 0.84, 0.093, 'center'], ['subtitle', 0.08, 0.556, 0.84, 0.16, 'center']],
  // other slides: the text starts a short way under the title, below a rule along the title's bottom
  'title-content': [['title', 0.05, 0.05, 0.9, 0.09, 'left'], ['body', 0.05, 0.17, 0.9, 0.73, 'left']],
  'two-content': [['title', 0.05, 0.05, 0.9, 0.09, 'left'], ['body', 0.05, 0.17, 0.44, 0.73, 'left'], ['body', 0.51, 0.17, 0.44, 0.73, 'left']],
  'title-only': [['title', 0.05, 0.05, 0.9, 0.09, 'left']],
  blank: [],
};

/** A built-in layout as it comes, before any change in the slide master. */
export function builtinLayout(id: BuiltinLayout): LayoutDef {
  return {
    id, name: LAYOUTS.find((l) => l.id === id)!.name,
    boxes: FRAMES[id].map(([ph, x, y, w, h, justify]) => ({ ph, x, y, w, h, justify })),
    ...(id === 'title' ? { titleLook: true } : {}),
  };
}

export const copyLayout = (l: LayoutDef): LayoutDef => ({
  ...l, boxes: l.boxes.map((b) => ({ ...b, ...(b.text ? { text: { ...b.text } } : {}) })),
  ...(l.fmt ? { fmt: structuredClone(l.fmt) } : {}), ...(l.fmtRead ? { fmtRead: structuredClone(l.fmtRead) } : {}), ...(l.items ? { items: structuredClone(l.items) } : {}), ...(l.refsBox ? { refsBox: { ...l.refsBox } } : {}),
});

/** A layout's References placeholder in slide points, or null when it has none. */
export function refsBoxRect(m: Master, layout: LayoutId, size: SlideSize): Rect | null {
  const b = layoutDef(m, layout).refsBox;
  return b ? { x1: b.x * size.w, y1: b.y * size.h, x2: (b.x + b.w) * size.w, y2: (b.y + b.h) * size.h } : null;
}

/** Every layout of a deck with this master, in the order the slide master shows them: the five built in (as edited), then the ones made here. */
export function deckLayouts(m: Master | undefined): LayoutDef[] {
  const own = m?.layouts ?? [];
  return [
    ...LAYOUTS.map((l) => own.find((x) => x.id === l.id) ?? builtinLayout(l.id)),
    ...own.filter((x) => !isBuiltinLayout(x.id)),
  ];
}

/** Two layouts alike in all but their ids (whatever order their fields were stored in). */
const sameLayout = (a: LayoutDef, b: LayoutDef): boolean => sameData({ ...a, id: '' }, { ...b, id: '' });

/** A layout of the deck (Title and Content in place of one the deck doesn't have). */
export function layoutDef(m: Master | undefined, id: LayoutId): LayoutDef {
  const own = m?.layouts?.find((x) => x.id === id);
  if (own) return own;
  return builtinLayout(isBuiltinLayout(id) ? id : 'title-content');
}

/** Is this one of the deck's layouts? */
export const hasLayout = (m: Master | undefined, id: LayoutId): boolean => isBuiltinLayout(id) || !!m?.layouts?.some((x) => x.id === id);

/** Does a slide with this layout have the title slide's own colours and background? */
export function titleLook(m: Master | undefined, id: LayoutId): boolean {
  const own = m?.layouts?.find((x) => x.id === id);
  return own ? (own.titleLook ?? id === 'title') : id === 'title';
}

/** A name for a new layout: its id ('u1', 'u2'…) not yet used in the deck. */
export function newLayoutId(layouts: LayoutDef[]): LayoutId {
  let n = 1;
  while (layouts.some((l) => l.id === `u${n}`)) n++;
  return `u${n}`;
}

/**
 * Where pasted and inserted things go on a slide of this layout: its text boxes' area (below the
 * title on slides with a title and no text box), the middle of a title slide, and inside the
 * margins of a slide without placeholders.
 */
export function contentArea(layout: LayoutId, size: SlideSize, m?: Master): Rect {
  const box = (x: number, y: number, w: number, h: number): Rect => ({ x1: x * size.w, y1: y * size.h, x2: (x + w) * size.w, y2: (y + h) * size.h });
  const def = layoutDef(m, layout);
  if (!def.boxes.length) return box(0.05, 0.05, 0.9, 0.9);
  if (titleLook(m, layout)) return box(0.08, 0.08, 0.84, 0.84);
  const bodies = def.boxes.filter((b) => b.ph !== 'title');
  if (!bodies.length) return box(0.05, 0.22, 0.9, 0.68);
  const x1 = Math.min(...bodies.map((b) => b.x)), y1 = Math.min(...bodies.map((b) => b.y));
  const x2 = Math.max(...bodies.map((b) => b.x + b.w)), y2 = Math.max(...bodies.map((b) => b.y + b.h));
  return box(x1, y1, x2 - x1, y2 - y1);
}

/** A box whose text starts at its very top and sides: a title made smaller to stay on its band is put there again as its size changes. */
const NO_MARGINS: BoxText = { l: 0, t: 0, r: 0, b: 0 };

/** Where a layout's placeholders go on a slide of this size, in points (the master's own layouts when given). */
export function layoutFrames(layout: LayoutId, size: SlideSize, m?: Master): Frame[] {
  return layoutDef(m, layout).boxes.map((b) => ({ ...boxFrame(b, size), ...(b.ph === 'title' && m && titleOnBand(m) ? { shrink: true, text: b.text ?? NO_MARGINS } : {}) }));
}

/** A layout's or the master's box in slide points. */
export const boxFrame = (b: PlaceholderBox, size: SlideSize): Frame =>
  ({ ph: b.ph, x: b.x * size.w, y: b.y * size.h, w: b.w * size.w, h: b.h * size.h, justify: b.justify, ...(b.text ? { text: b.text } : {}), ...(b.vert ? { vert: b.vert } : {}) });

/** Does the design template put titles on a band of color (in a title color that can't be read off it)? Long titles are then made smaller to stay on it. */
export const titleOnBand = (m: Pick<Master, 'decor'>): boolean => m.decor === 'title-band';

/** Text a placeholder starts with, in its layout's look: a body's is a bulleted list (unless the look says otherwise). */
function emptyParas(ph: Placeholder, f?: PlaceholderFmt): ParaStyle[] | undefined {
  const p = paraOf(f ?? { bullet: usualBullet(ph) });
  return Object.keys(p).length ? [p] : undefined;
}

/** A new empty placeholder's paragraphs and line spacing on slides with this layout. */
function startFields(m: Master, layout: LayoutId, ph: Placeholder): Pick<Caption, 'paras' | 'lineSpacing'> {
  const f = phFmt(m, layout, ph);
  return { paras: emptyParas(ph, f), lineSpacing: f.lineSpacing && f.lineSpacing !== 1 ? f.lineSpacing : undefined };
}

/**
 * Caption fields that put a placeholder in a frame (its first baseline sits one ascent below the
 * top, or, in a box of a PowerPoint file's, where PowerPoint puts an empty one's: text given with
 * these fields to Doc.updateCaption is put in its place in the box). In a box whose text runs down or up, turned with it.
 */
export function frameFields(f: Frame, styles: Record<Placeholder, TextBase>): Pick<Caption, 'x' | 'y' | 'wrap' | 'boxH' | 'justify' | 'ph' | 'inBox' | 'fit' | 'rot' | 'dir'> {
  const dir = dirOf(f.vert);
  if (dir) {
    const { vert: _v, ...across } = f, mid = { x: f.x + f.w / 2, y: f.y + f.h / 2 }, rot = quarterOf(dir);
    const c = frameFields({ ...across, x: mid.x - f.h / 2, y: mid.y - f.w / 2, w: f.h, h: f.w }, styles);
    return { ...c, ...turnAbout(c, mid, rot), rot, dir };
  }
  const size = styles[f.ph].size ?? 18;
  const at = { ph: f.ph, boxH: f.h, justify: f.justify, fit: f.shrink ? 'shrink' as const : undefined };
  if (!f.text) return { ...at, x: f.x, y: f.y + ASCENT * size, wrap: f.w, inBox: undefined };
  const { l, r } = f.text, wrap = Math.max(1, f.w - l - r);
  const dy = inBoxDy({ x: 0, y: 0, runs: [], justify: f.justify, wrap, boxH: f.h }, f.text, styles[f.ph], 18);
  return { ...at, x: f.x + l, y: f.y + dy, wrap, inBox: { ...f.text, dy } };
}

/** A text box's own margins and alignment in its box, without where its text is. */
const boxTextOf = (c: Caption): BoxText | undefined => c.inBox && (({ dy: _d, ...rest }) => rest)(c.inBox);

/** Which way a placeholder's text runs in its new box: its own where its slide gave it one (ownDir), else as its layout has it now (its box is then rotated with it). */
const wayIn = (c: Caption, now: string | undefined): string | undefined => (c.ownDir ? c.dir : now);

/**
 * The same in Slide Master view, where the boxes are a layout's own and have no `ownDir`: a layout's
 * box follows the master's only where it ran the way the master's box did.
 */
const wayInMaster = (c: Caption, was: string | undefined, now: string | undefined): string | undefined => (c.dir === dirOf(was) ? now : c.dir);

/** The frame a placeholder standing in `from` goes to, with what it was given on its slide: text lined up otherwise, and its own margins and alignment in the box. */
function frameFor(c: Caption, from: Frame, to: Frame): Frame {
  const own = boxTextOf(c);
  return { ...to, justify: c.justify === from.justify ? to.justify : c.justify, text: own && !sameData(own, from.text) ? own : to.text, vert: wayIn(c, to.vert) };
}

/** The fields that take a placeholder out of the direction its old layout gave it, where the new one has text run across and its slide gave it none of its own. */
const straight = (c: Caption, now: string | undefined): Partial<Caption> => (c.dir && !c.ownDir && !dirOf(now) ? { rot: undefined, dir: undefined } : {});

/** The same for a layout's box following the master's, which has no `ownDir` to go by. */
const straightMaster = (c: Caption, was: string | undefined, now: string | undefined): Partial<Caption> => (c.dir && dirOf(was) === c.dir && !dirOf(now) ? { rot: undefined, dir: undefined } : {});

/** A placeholder put in a frame, as Doc.updateCaption takes it: only what isn't so already. */
const newFields = (c: Caption, patch: Partial<Caption>): Partial<Caption> =>
  Object.fromEntries(Object.entries(patch).filter(([key, v]) => !sameData(c[key as keyof Caption], v)));

/** Is a placeholder where a layout's box puts it (within a point, as its place is read from a file)? */
function inFrame(c: Caption, f: Frame, base: TextBase): boolean {
  // (whichever way its text runs there: a slide may give it another direction than its layout's)
  if ((c.rot ?? 0) !== quarterOf(c.dir)) return false;
  const r = turnedRect(c, base), near = (a: number, b: number) => Math.abs(a - b) <= 1;
  return near(r.x1, f.x) && near(r.y1, f.y) && near(r.x2, f.x + f.w) && near(r.y2, f.y + f.h);
}

/** The box of a placeholder (its top-left corner and size), from its caption. */
export function placeholderRect(c: Caption, base: TextBase | undefined): Rect {
  if (c.inBox) return { x1: c.x - c.inBox.l, y1: c.y - c.inBox.dy, x2: c.x + (c.wrap ?? 0) + c.inBox.r, y2: c.y - c.inBox.dy + (c.boxH ?? 0) };
  const size = base?.size ?? 18;
  const top = c.y - ASCENT * size;
  return { x1: c.x, y1: top, x2: c.x + (c.wrap ?? 0), y2: top + (c.boxH ?? 0) };
}

/** A placeholder's box as it stands on the slide: that of text running down or up is the other way round (turned a quarter about where the text starts). */
export function turnedRect(c: Caption, base: TextBase | undefined): Rect {
  const r = placeholderRect(c, base);
  if (!c.dir || (c.rot ?? 0) !== quarterOf(c.dir)) return r;
  const mid = turnAbout({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 }, c, c.rot ?? 0), hw = (r.y2 - r.y1) / 2, hh = (r.x2 - r.x1) / 2;
  return { x1: mid.x - hw, y1: mid.y - hh, x2: mid.x + hw, y2: mid.y + hh };
}

/** A placeholder's box without its tilt: where it would stand turned back about its middle. */
function uprightRect(c: Caption, base: TextBase | undefined): { rect: Rect; mid: Vec; tilt: number } {
  const at = placeholderRect(c, base), tilt = normDegrees((c.rot ?? 0) - quarterOf(c.dir));
  const mid = turnAbout({ x: (at.x1 + at.x2) / 2, y: (at.y1 + at.y2) / 2 }, c, c.rot ?? 0);
  return { rect: turnedRect({ ...c, ...turnAbout(c, mid, -tilt), rot: quarterOf(c.dir) }, base), mid, tilt };
}

/** How far apart two boxes' left edges may be and still be one column. */
const COLUMN = 0.5;

/**
 * Left to right, then top to bottom. Boxes whose left edges are within half a point of one another
 * are one column, read top to bottom; the columns are read left to right. The columns are worked out
 * for the whole set at once, because comparing two boxes at a time is not an order: with boxes a
 * quarter of a point apart, a and b and b and c can each be one column while a and c are two, and
 * then which of them came first decided where they all ended up. A column goes on while each box is
 * within half a point of the one to its left, so a staircase of boxes is one column however far it
 * goes; slides put their placeholders far enough apart for that not to matter.
 */
function inReadingOrder<T>(items: T[], at: (x: T) => { x: number; y: number }): T[] {
  const byLeft = [...items].sort((a, b) => at(a).x - at(b).x);
  const column = new Map<T, number>();
  let n = -1, last = -Infinity;
  for (const it of byLeft) {
    // (one column goes on while each box is within half a point of the one to its left)
    if (at(it).x - last > COLUMN) n++;
    last = at(it).x;
    column.set(it, n);
  }
  return [...items].sort((a, b) => column.get(a)! - column.get(b)! || at(a).y - at(b).y || at(a).x - at(b).x);
}

/** Placeholders in reading order by the corners of their boxes: rotated text doesn't start at the top left of its box. */
export function byBox(cs: Caption[], styles: Doc['textStyles']): Caption[] {
  return inReadingOrder(cs.map((c) => { const r = uprightRect(c, styles?.[c.ph!]).rect; return { c, x: r.x1, y: r.y1 }; }), (i) => i).map(({ c }) => c);
}

/** Where a placeholder's text starts when it goes `dy` farther down in its box, which may be turned. */
const lowered = (c: Caption, dy: number): Vec => turnAbout({ x: c.x, y: c.y + dy }, c, c.rot ?? 0);

/** Text Direction for a placeholder: its text runs the other way in the box where it stands (tilted as it is), as in PowerPoint. Null for one with no fixed box. */
export function runTextIn(c: Caption, dir: Caption['dir'], styles: Doc['textStyles']): Partial<Caption> | null {
  if (!c.ph || c.boxH === undefined || !c.wrap) return null;
  const base = styles?.[c.ph] ?? {}, { rect: r, mid, tilt } = uprightRect(c, base);
  const f: Frame = { ph: c.ph, x: r.x1, y: r.y1, w: r.x2 - r.x1, h: r.y2 - r.y1, justify: c.justify, text: boxTextOf(c), vert: dir };
  const to = frameFields(f, { [c.ph]: base } as Record<Placeholder, TextBase>), p = turnAbout(to, mid, tilt);
  // (there and back is where it was, to the last digit)
  const even = (v: number) => Math.round(v * 1e9) / 1e9;
  return { ...to, x: even(p.x), y: even(p.y), wrap: even(to.wrap!), boxH: even(to.boxH!), rot: normDegrees(quarterOf(dir) + tilt) || undefined, dir, fit: c.fit };
}

export const isEmptyText = (c: Caption): boolean => !c.runs.some((r) => r.text.trim());

export interface Slide {
  /** Unique within the deck (for the slide list and the undo history). */
  id: number;
  layout: LayoutId;
  /** The slide's drawing while another slide is being edited. */
  doc: Doc;
  /** Speaker notes. */
  notes: string;
  /** How the slide comes in during the slide show. */
  transition?: Transition;
  /** Its objects' animations, in the order they play. */
  anims?: Anim[];
  /** Comments pinned to points on it (Review > New Comment). */
  comments?: PinnedComment[];
  /** Its own background (Design > Format Background); the master's when not set. */
  background?: Background;
  /** The master's shapes and logo are left off this slide (Format Background > Hide background graphics). */
  hideGraphics?: boolean;
  /** Hide Slide: skipped in the slide show, but kept (and saved) with the rest. */
  hidden?: boolean;
  /**
   * The master's and layout's items (Slide Master view) are this slide's own, to move, change or
   * delete (Unlock Layout Items): copies of them are in its drawing, and the layout's aren't drawn.
   */
  ownItems?: boolean;
  /** The section it is in (Deck.sections), when the deck has sections. */
  section?: number;
  /** Its own say on the slide number, footer and date (Header & Footer > Apply). */
  hf?: SlideHF;
  /** A canvas slide: its drawing has no edge, and the show goes through these keyframes on it. */
  canvas?: CanvasData;
  /** The references (their ids in the deck's list) whose lines it shows, in order. */
  refs?: string[];
  /** Its own look for those lines (References on Slide > Apply). */
  refLook?: Partial<RefLook>;
  /** It is a References slide: it lists the deck's references and keeps the list up to date. */
  refList?: RefListSpec;
  /** What Zotero last set on its references (citing with Zotero). */
  zotero?: SlideZotero;
  /** Its notes as PowerPoint had them, saved back while they are unchanged. */
  notesKept?: NotesKept;
  /** The notes' bold, italic and underlined words (deck/notes-look.ts), while they are still these notes. */
  notesLook?: NotesLook;
}

/**
 * A section of the deck (Add Section, as in PowerPoint): a named run of slides, folded and moved
 * as one in the slide list. Once a deck has sections every slide is in one; a section can be
 * empty.
 */
export interface Section { id: number; name: string }

/** A deck's sections as saved: each one's name and how many slides it has, in order. */
export interface SectionCount { name: string; count: number }

/** How things on the slides fit a new slide size: kept as they are (centred), made as big as will fit (Ensure Fit), or as big as the slide allows (Maximize). */
export type SizeFit = 'centre' | 'fit' | 'max';

/** The slides a deck's PDF has, by their place: not the hidden ones (as PowerPoint's Save as PDF leaves them out). */
export function shownSlides(slides: readonly { hidden?: boolean }[]): number[] {
  return slides.flatMap((s, i) => (s.hidden ? [] : [i]));
}

/** A slide's transition, animations, comments, own background and whether it is hidden, copied (for duplicates and the undo history). */
export interface Motion { ownItems?: boolean; transition?: Transition; anims?: Anim[]; comments?: PinnedComment[]; background?: Background; hideGraphics?: boolean; hidden?: boolean; hf?: SlideHF; canvas?: CanvasData; refs?: string[]; refLook?: Partial<RefLook>; refList?: RefListSpec; zotero?: SlideZotero; notesKept?: NotesKept; notesLook?: NotesLook }

/**
 * Speaker notes as PowerPoint had them, formatting and all (its notes text body, links as kept
 * relationships): saved back as they were while the notes still read `text`. Empty (no text
 * and no XML): the slide had a notes page with nothing on it, saved again as an empty one.
 */
/**
 * A notes page's text body as PowerPoint had it, saved again while the notes' text (and their
 * bold, italic and underlined words, `look`: notesLookKey's of them when read) are unchanged.
 */
export interface NotesKept {
  text: string; xml: string; rels: KeptRel[]; look?: string;
  /** The notes page's other things (pictures, text boxes, shapes added in PowerPoint's Notes Page view), saved back whatever the notes say (coordinators #712). */
  shapes?: { xml: string; rels: KeptRel[] }[];
}
const copyMotion = (m: Motion): Motion => ({
  ...(m.ownItems ? { ownItems: true } : {}),
  ...(m.transition ? { transition: { ...m.transition } } : {}),
  ...(m.anims?.length ? { anims: m.anims.map((a) => ({ ...a, target: { ...a.target }, ...(a.trigger ? { trigger: { ...a.trigger } } : {}) })) } : {}),
  ...(m.comments?.length ? { comments: copyPinned(m.comments) } : {}),
  ...(m.background ? { background: copyBackground(m.background) } : {}),
  ...(m.hideGraphics ? { hideGraphics: true } : {}),
  ...(m.hidden ? { hidden: true } : {}),
  ...(m.hf && Object.keys(m.hf).length ? { hf: { ...m.hf } } : {}),
  ...(m.canvas?.keys.length ? { canvas: copyCanvas(m.canvas) } : {}),
  ...(m.refs?.length ? { refs: [...m.refs] } : {}),
  ...(m.refLook && Object.keys(m.refLook).length ? { refLook: { ...m.refLook } } : {}),
  ...(m.refList ? { refList: structuredClone(m.refList) } : {}),
  ...(m.zotero ? { zotero: structuredClone(m.zotero) } : {}),
  ...(m.notesKept ? { notesKept: m.notesKept } : {}),
  ...(m.notesLook ? { notesLook: structuredClone(m.notesLook) } : {}),
});

/** A slide copied out of a deck (Copy, or Reuse Slides): its layout, drawing, notes and the rest. */
export interface SlideCopy { layout: LayoutId; contents: Contents; notes: string; motion: Motion; /** The slide's number in the deck it was copied from (links to slides, #slide=id, name slides by it). */ id?: number; /** What was first read of its file's stereo labels (Doc.firstRead). */ first?: [string, string | null][] }

/** Slides copied out of a deck, with the size and master they were made for (and the references their lines show). */
export interface SlideSource {
  size: SlideSize; master: Master; slides: SlideCopy[]; refs?: Reference[]; /** Every reference of the version they come from, when `refs` is only these slides' (Compare). */ theirRefs?: Reference[]; /** The deck they were copied from (see Deck.uid). */ origin?: number; /** They come from another version of this presentation (Compare): its slide numbers are this deck's. */ version?: boolean;
  /**
   * Numbers set aside here (Deck.reserveSlideIds) for slides of the deck they come from that go in
   * along with them, one paste at a time (Compare's Accept All): a slide among them takes its number,
   * and a link to one of them points at it, whichever goes in first.
   */
  ids?: Map<number, number>;
  /**
   * Compare: where links to the other version's slides go here (the slides of this deck matched
   * with them), and every number the other version gives its slides. Its numbers are this deck's
   * only by chance when it was read from a file (they are its places there), so a link to one of
   * its slides that `links` doesn't place is let go rather than left naming another slide here.
   */
  links?: Map<number, number>;
  theirs?: readonly number[];
}

/** Give a slide's drawing a master's drawing style and text styles (a title slide's in its own colours), and its background's colour. */
function styleWith(d: Doc, m: Master, layout: LayoutId, own?: Background): void {
  d.style = { ...m.drawing };
  d.background = backgroundColour(slideBackground(m, layout, own));
  const was = d.textStyles;
  d.textStyles = textStyles(m, layout);
  if (was && !sameData(was, d.textStyles)) d.settleText();
  d.allDirty = true;
  d.version++;
}

/**
 * Move what is on a slide (but its placeholders) for a new slide size: about the middle, scaled
 * by k (structures with their bond lengths and labels, arrows with their heads, shapes and the
 * places of text; text keeps its size).
 */
function scaleContents(d: Doc, from: SlideSize, to: SlideSize, k: number, placeholders = false): void {
  const at = (x: number, y: number) => ({ x: to.w / 2 + (x - from.w / 2) * k, y: to.h / 2 + (y - from.h / 2) * k });
  if (k === 1) {
    const dx = (to.w - from.w) / 2, dy = (to.h - from.h) / 2;
    d.moveAtoms([...d.atoms.keys()], dx, dy);
  } else {
    for (const a of [...d.atoms.values()]) {
      // (a 3-D place kept with it, and its depth, go with it as Scale takes them)
      const q = a.xyz && at(a.xyz[0], a.xyz[1]);
      d.updateAtom(a.id, { ...at(a.x, a.y), s: (a.s ?? 1) * k, ...(a.marginWidth !== undefined ? { marginWidth: a.marginWidth * k } : {}), ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2] * k] as [number, number, number] } : {}), ...(a.depth !== undefined ? { depth: a.depth * k } : {}), ...nudgeOver(a, (p) => at(p.x, p.y)), ...scaleOwnLabels(a, k) });
    }
    for (const b of [...d.bonds.values()]) d.updateBond(b.id, { s: (b.s ?? 1) * k, ...scaleOwnWidths(b, k), ...scaleOwnLabels(b, k) });
  }
  for (const c of [...d.captions.values()]) if (!c.ph || placeholders) d.updateCaption(c.id, at(c.x, c.y));
  for (const r of [...d.arrows.values()]) {
    d.updateArrow(r.id, {
      tail: at(r.tail.x, r.tail.y), head: at(r.head.x, r.head.y),
      // (an end stuck to a structure, which goes with it, stays stuck where it was put)
      ...(r.pin ? { pin: mapArrowPins(r.pin, (p) => at(p.x, p.y)) } : {}),
      ...(k !== 1 ? {
        headLength: r.headLength * k, headWidth: r.headWidth * k,
        // (its own line width, a bold shaft, the gap between shafts and a dashed one's dashes go with it)
        ...(r.lineWidth !== undefined ? { lineWidth: r.lineWidth * k } : {}), ...(r.boldWidth !== undefined ? { boldWidth: r.boldWidth * k } : {}),
        ...(r.shaftSpacing !== undefined ? { shaftSpacing: r.shaftSpacing * k } : {}), ...(r.hashSpacing !== undefined ? { hashSpacing: r.hashSpacing * k } : {}),
      } : {}),
    });
  }
  for (const s of [...d.shapes.values()]) {
    const p1 = at(s.x1, s.y1), p2 = at(s.x2, s.y2);
    d.updateShape(s.id, {
      x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
      ...(s.pin ? { pin: mapPin(s.pin, (p) => at(p.x, p.y)) } : {}),
      // a freeform's corners and a table's columns, rows and drawn structures go with the box (text keeps its size)
      ...(s.poly ? { poly: s.poly.map((q) => at(q.x, q.y)) } : {}),
      ...(k !== 1 && s.lineWidth !== undefined ? { lineWidth: s.lineWidth * k } : {}),
      // (a rounded corner and a shadow as big as the shape now is)
      ...(k !== 1 && s.radius !== undefined ? { radius: s.radius * k } : {}),
      ...(k !== 1 && s.shadowSize !== undefined ? { shadowSize: s.shadowSize * k } : {}),
      ...(k !== 1 && s.shadowBlur !== undefined ? { shadowBlur: s.shadowBlur * k } : {}),
      ...(k !== 1 ? scaleShapeData(s, k) : {}),
    });
  }
}

/**
 * A structure kept with a figure (an energy diagram's species) scaled by k, as what is on the slide is: its atoms,
 * bonds and their own widths, and its text, arrows, shapes and what is pinned to it, about its own origin.
 */
export function scaleDrawn(c: Contents, k: number): Contents {
  const t = new Doc();
  t.restoreContents(c);
  const o = { w: 0, h: 0 };
  t.bulk(() => scaleContents(t, o, o, k, true));
  return t.contents();
}

/**
 * What a shape keeps of its drawing in points, scaled by k with its box, on a slide of a new size and by Scale alike:
 * a table's columns, rows and drawn structures; an equation's letters; and the sizes a figure is drawn again from (scaleFigure).
 * `drawing`: how a structure an energy diagram keeps is scaled, where not as a slide's are. `text`: a figure's text goes with it too.
 */
export function scaleShapeData(s: Shape, k: number, drawing: (c: Contents) => Contents = (c) => scaleDrawn(c, k), text = false): Partial<Shape> {
  return {
    ...(s.table ? { table: scaleTableGeometry(s.table, k) } : {}),
    ...(s.math ? { math: { ...s.math, size: s.math.size * k } } : {}),
    ...scaleFigure(s, k, drawing, text),
  };
}

/** `runs` with the links `was` has where they have none, as `f` gives them (undefined: none); the same runs when the text isn't the same or no link comes back. */
function linkedAs(runs: TextRun[], was: TextRun[], f: (link: string | undefined) => string | undefined): TextRun[] {
  if (!was.some((r) => f(r.link)) || plainText(runs) !== plainText(was)) return runs;
  // (cut where either is, so each piece is in one run of both)
  const out: TextRun[] = [];
  let changed = false, j = 0, left = was[0].text.length;
  for (const r of runs) {
    // bounded: each turn takes a run of `was` or the rest of this one's text
    for (let at = 0; at < r.text.length;) {
      while (!left && j < was.length - 1) left = was[++j].text.length;
      const n = left ? Math.min(left, r.text.length - at) : r.text.length - at, old = was[j], link = r.link ? undefined : f(old.link);
      if (link) changed = true;
      // (with the look of a link it had, which plainLook took off it, where nothing has been set in its place)
      const look = !link ? {} : { link, ...(old.color !== undefined && r.color === undefined ? { color: old.color } : {}), ...(old.underline !== undefined && r.underline === undefined ? { underline: old.underline } : {}), ...(old.cstyle !== undefined && r.cstyle === undefined ? { cstyle: old.cstyle } : {}) };
      out.push({ ...r, text: r.text.slice(at, at + n), ...look });
      at += n;
      left -= n;
    }
    if (!r.text) out.push(r);
  }
  return changed ? normalizeRuns(out) : runs;
}

/** The links `was` (the same slide's contents elsewhere) has, put on what has none in `d`, as `f` gives them (undefined: none). Call inside a change. */
function linksFrom(d: Doc, was: Contents, f: (link: string | undefined) => string | undefined): void {
  for (const c of was.captions) {
    const now = d.captions.get(c.id), runs = now && linkedAs(now.runs, c.runs, f);
    if (runs && runs !== now.runs) d.updateCaption(c.id, { runs });
  }
  for (const s of was.shapes) {
    const now = d.shapes.get(s.id);
    if (!now || now.kind !== s.kind) continue;
    const patch: Partial<Shape> = {};
    const link = now.link ? undefined : f(s.link), to = now.zoom && !now.zoom.to ? f(s.zoom?.to) : undefined;
    if (link) patch.link = link;
    if (to) patch.zoom = { ...now.zoom!, to };
    if (now.text && s.text) {
      const runs = linkedAs(now.text.runs, s.text.runs, f);
      if (runs !== now.text.runs) patch.text = { ...now.text, runs };
    }
    if (now.table && s.table) {
      const old = s.table.rows;
      const rows = now.table.rows.map((row, y) => row.map((cell, x) => { const runs = linkedAs(cell.runs, old[y]?.[x]?.runs ?? [], f); return runs === cell.runs ? cell : { ...cell, runs }; }));
      if (rows.some((row, y) => row.some((cell, x) => cell !== now.table!.rows[y][x]))) patch.table = { ...now.table, rows };
    }
    if (Object.keys(patch).length) d.updateShape(s.id, patch);
  }
}

/** The links in a slide's text and shapes pointed somewhere else by `f` (null: no link). Call inside a change. */
function relinkSlides(d: Doc, f: (link: string) => string | null): void {
  for (const c of [...d.captions.values()]) {
    if (!c.runs.some((r) => r.link)) continue;
    const runs = mapLinks(c.runs, f);
    if (runs !== c.runs) d.updateCaption(c.id, { runs });
  }
  for (const sh of [...d.shapes.values()]) {
    const patch: Partial<Shape> = {};
    if (sh.link) {
      const to = f(sh.link);
      if (to !== sh.link) patch.link = to ?? undefined;
    }
    // (a Summary Zoom's last slide too)
    if (sh.zoom?.to) {
      const to = f(sh.zoom.to);
      if (to !== sh.zoom.to) { const { to: _, ...rest } = sh.zoom; patch.zoom = to ? { ...rest, to } : rest; }
    }
    // (text in a shape, and in a table's cells)
    if (sh.text) {
      const runs = mapLinks(sh.text.runs, f);
      if (runs !== sh.text.runs) patch.text = { ...sh.text, runs };
    }
    if (sh.table) {
      let changed = false;
      const rows = sh.table.rows.map((row) => row.map((cell) => {
        const runs = mapLinks(cell.runs, f);
        if (runs === cell.runs) return cell;
        changed = true;
        return { ...cell, runs };
      }));
      if (changed) patch.table = { ...sh.table, rows };
    }
    if (Object.keys(patch).length) d.updateShape(sh.id, patch);
  }
}

/** A keyframe after scaleContents: its middle where the drawing under it went, as many slide widths wide as the drawing under it now takes. */
function scaleKeyframe(key: Keyframe, from: SlideSize, to: SlideSize, k: number): Keyframe {
  const r = keyRect(key, from);
  const mapX = (x: number) => to.w / 2 + (x - from.w / 2) * k;
  const mapY = (y: number) => to.h / 2 + (y - from.h / 2) * k;
  const mx = mapX((r.x1 + r.x2) / 2), my = mapY((r.y1 + r.y2) / 2);
  const zoom = clampZoom(((r.x2 - r.x1) * k) / to.w);
  const spot = key.spot ? { x1: mapX(key.spot.x1), y1: mapY(key.spot.y1), x2: mapX(key.spot.x2), y2: mapY(key.spot.y2) } : undefined;
  return { ...key, x: mx - (to.w * zoom) / 2, y: my - (to.h * zoom) / 2, zoom, ...(spot ? { spot } : {}) };
}


/** Does a slide with this layout have items from the master or layout (Slide Master view)? */
export const hasItems = (m: Master, layout: LayoutId): boolean => !!(m.items || layoutDef(m, layout).items);

/** The lowest place in the order among some shapes, and no higher than 0 (where shapes go that were never put in front or behind). */
const lowestZ = (shapes: Iterable<Shape>): number => { let z = 0; for (const x of shapes) z = Math.min(z, x.z ?? 0); return z; };

/**
 * The master's and layout's items copied onto a slide's drawing, with ids of their own (Unlock
 * Layout Items), behind everything of the slide's own, as they are drawn on slides that follow the
 * layout. The layout's alone (`masterToo` false: the slide gets another layout) go in front of the
 * copies of the master's that are on the slide already.
 */
function copyItems(d: Doc, m: Master, layout: LayoutId, masterToo = true): void {
  const lists = [masterToo ? m.items : undefined, layoutDef(m, layout).items].filter((c): c is Contents => !!c);
  // (the master's copies that are behind everything of the slide's own, by their places in the stack: they go back there)
  const atBack = !masterToo && m.items && lists.length ? backCopies(d, m.items) : null;
  if (!masterToo && m.items && lists.some((c) => c.shapes.length)) {
    const own = new Map(d.shapes);
    const copies: Shape[] = [];
    for (const x of m.items.shapes) { const y = copyOf(own.values(), x); if (y) { own.delete(y.id); copies.push(y); } }
    const n = lists.reduce((k, c) => k + c.shapes.length, 0);
    // (one brought in front of something of the slide's own stays there)
    const floor = lowestZ(own.values()), under = Math.min(...[...own.values()].map((x) => x.z ?? 0)), behind = copies.filter((x) => (x.z ?? 0) < under);
    const down = behind.reduce((z, x) => Math.max(z, x.z ?? 0), -Infinity) - (floor - n - 1);
    if (down > 0) for (const x of behind) d.updateShape(x.id, { z: (x.z ?? 0) - down });
    copyContents(d, lists, lowestZ(own.values()));
    // (with places in the stack: the master's copies stay at the very back, the layout's in front of them)
    if (usesStacking(d)) sendToBack(d, atBack ?? { shapes: new Set(behind.map((x) => x.id)) });
    return;
  }
  copyContents(d, lists, lowestZ(d.shapes.values()));
  if (atBack && usesStacking(d)) sendToBack(d, atBack);
}

/** The copies of the master's items on a slide's drawing that are behind everything else there, null when none is. */
function backCopies(d: Doc, items: Contents): Partial<Selection> | null {
  const copies = itemCopies(d, items), out: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  let any = false;
  for (const { kind, ids } of stackItems(d)) {
    const which = kind === 'structure' ? 'atoms' : `${kind}s` as const;
    if (!ids.every((id) => copies[which].has(id))) break;
    for (const id of ids) out[which].add(id);
    any = true;
  }
  return any ? out : null;
}

/** These things of a drawing sent behind the rest, in the order they are in (as Send to Back). */
const sendToBack = (d: Doc, what: Partial<Selection>): void => { restack(d, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...what }, 'back'); };

/** Drawings copied onto a slide's, each in front of the one before and all behind place `front` in the order (and behind everything else on the slide), with ids of their own. */
function copyContents(d: Doc, lists: Contents[], front: number): void {
  const added = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
  let z = front - lists.reduce((k, c) => k + c.shapes.length, 0);
  /** Each drawing's copies, and whether any needs a place in the stack to be behind the slide's: one with a place of its own, a structure, an arrow or text. */
  const back: Partial<Selection>[] = [];
  let stacked = false;
  for (const c of lists) {
    const place = new Map(shapeOrder(c.shapes).map((x) => [x.id, z++]));
    const atoms = new Map<number, number>();
    // (its AND and OR groups are its own, as a paste's are: they don't join the slide's of the same number)
    const groups = enhancedGroupsFor(d, c.atoms.map((a) => a.enhStereo));
    const copied = (a: Atom): Partial<Atom> => {
      const { id: _i, ...rest } = structuredClone(a), e = rest.enhStereo;
      return e?.type === 'and' || e?.type === 'or' ? { ...rest, enhStereo: { ...e, group: groups(e.type, e.group ?? 1) } } : rest;
    };
    for (const a of c.atoms.filter((x) => !x.multi)) atoms.set(a.id, d.addAtom(a.x, a.y, a.z, copied(a)).id);
    for (const a of c.atoms.filter((x) => x.multi)) {
      const multi = a.multi!.map((x) => atoms.get(x)).filter((x): x is number => x !== undefined);
      if (multi.length >= 2) atoms.set(a.id, d.addAtom(a.x, a.y, a.z, { ...copied(a), multi }).id);
    }
    for (const id of atoms.values()) added.atoms.add(id);
    // a turn step's hand pairing names the copies of its atoms (or is let go)
    for (const a of c.atoms) {
      const to = atoms.get(a.id);
      if (to === undefined || !a.turnMorph) continue;
      d.updateAtom(to, { turnMorph: turnMorphFor(a.turnMorph, (x) => atoms.get(x)) });
    }
    const bonds = new Map<number, number>();
    for (const b of c.bonds) {
      const a1 = atoms.get(b.a1), a2 = atoms.get(b.a2);
      if (a1 === undefined || a2 === undefined) continue;
      const id = d.addBond(a1, a2, b.order, b.display, { ...(({ id: _i, ...rest }) => rest)(structuredClone(b)), a1, a2 }).id;
      bonds.set(b.id, id);
      added.bonds.add(id);
    }
    // (text tied to a structure, and arrows stuck to shapes, are kept where they are, untied)
    const captions = new Map<number, number>(), arrows = new Map<number, number>(), shapes = new Map<number, number>();
    for (const x of c.captions) { const { id: _i, attach: _a, ...rest } = structuredClone(x); const id = d.addCaption(rest).id; captions.set(x.id, id); added.captions.add(id); }
    for (const x of c.arrows) { const { id: _i, from: _f, to: _t, ...rest } = structuredClone(x); const id = d.addArrow(rest).id; arrows.set(x.id, id); added.arrows.add(id); }
    // (shapes in id order: an orbital's parts are told apart by their order)
    for (const x of [...c.shapes].sort((a, b) => a.id - b.id)) { const { id: _i, ...rest } = structuredClone(x); const id = d.addShape({ ...rest, z: place.get(x.id) }).id; shapes.set(x.id, id); added.shapes.add(id); }
    // a diagram's frame (Smart Scheme, energy diagram) names the copies of its members, not the master's
    remapFrames(d, { atoms, captions, arrows, shapes });
    // and so does every other reference: a scheme arrow's roles, pins, a ring fill's atoms, crossings
    const by: Record<RefKind, Map<number, number>> = { a: atoms, b: bonds, c: captions, r: arrows, s: shapes };
    const idOf: IdOf = (kind, id) => by[kind].get(id);
    // (fields already handled above: a turn step's pairing, untied text and arrow ends, frames)
    const skip = new Set(['turnMorph', 'attach', 'from', 'to', 'frame']);
    const follow = (kind: RefKind, x: object, to: number | undefined, put: (id: number, patch: Record<string, unknown>) => void) => {
      if (to === undefined) return;
      const o = x as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const f of REF_FIELDS[kind]) if (!skip.has(f) && o[f] !== undefined) patch[f] = remapField(kind, f, structuredClone(o[f]), idOf, false);
      if (Object.keys(patch).length) put(to, patch);
    };
    for (const x of c.atoms) follow('a', x, atoms.get(x.id), (id, p) => d.updateAtom(id, p));
    for (const x of c.bonds) follow('b', x, bonds.get(x.id), (id, p) => d.updateBond(id, p));
    for (const x of c.arrows) follow('r', x, arrows.get(x.id), (id, p) => d.updateArrow(id, p));
    for (const x of c.shapes) follow('s', x, shapes.get(x.id), (id, p) => d.updateShape(id, p));
    back.push({ atoms: new Set(atoms.values()), captions: new Set(captions.values()), arrows: new Set(arrows.values()), shapes: new Set(shapes.values()) });
    if (c.atoms.length || c.arrows.length || c.captions.length || c.shapes.some((x) => x.stack !== undefined)) stacked = true;
  }
  // (the last first, so the first is at the very back; all of them or none, or the text of one goes behind the panel of another it is drawn over)
  if (stacked) for (const x of back.reverse()) sendToBack(d, x);
  freshGroups(d, added);
}

/**
 * What tells a copy of a layout item from a slide's own thing in the same place: what it is and
 * what it shows (its picture or picture fill, design shape, symbol, text, media). A shape's look is left out (a
 * file saved and opened again gives it fields in another order). A table's cell fills and borders
 * and an arrow's style, color and sizes are in: a drawing style (applyStyle) never changes them, so
 * a copy whose look differs from the layout's was changed by hand on the slide and is the slide's own.
 * Missing and default values are written the same way, so a copy read back from a file still matches.
 * A table's black fill or text is a color of its own (it is kept as black in the file), not none.
 */
const num = (v: number | undefined, d = 0): number => +(v ?? d).toFixed(3);
const colorKey = (c: string | undefined): string => (c ?? '').trim().toLowerCase();
const borderKey = (b: TableCell['borders']) => (['top', 'bottom', 'left', 'right'] as const).map((k) => {
  const l = b?.[k];
  return l ? [l.style, num(l.w), colorKey(l.color)] : null;
});
const blackKey = (c: string | undefined): string => { const k = colorKey(c); return k === '#000000' || k === 'black' ? '' : k; };
/** A cell's text with how it looks, runs that look alike joined (a file may split or join them). */
const runsKey = (runs: TextRun[] | undefined) => {
  const out: [string, string][] = [];
  for (const r of runs ?? []) {
    const look = JSON.stringify([!!r.bold, !!r.italic, !!r.underline, !!r.sub, !!r.sup, !!r.formula, !!r.strike, r.size === undefined ? '' : num(r.size, 0), r.font ?? '', colorKey(r.color), r.link ?? '']);
    const last = out[out.length - 1];
    if (last && last[1] === look) last[0] += r.text;
    else if (r.text) out.push([r.text, look]);
  }
  return out;
};
const marginsKey = (m: Partial<CellMargins> | undefined) => m ? [m.top, m.bottom, m.left, m.right].map((v) => (v === undefined ? null : num(v))) : null;
const tableKey = (t: TableData | undefined) => t ? [
  // (column widths and row heights to a tenth of a point: a file keeps them in EMUs)
  t.cols.map((w) => +w.toFixed(1)),
  t.rowH?.map((h) => (h ? [+h.h.toFixed(1), !!h.exact] : null)) ?? [],
  t.cols.map((_, i) => t.align?.[i] ?? (i === 0 ? 'left' : 'center')),
  t.head, t.size === undefined ? '' : num(t.size),
  t.rows.map((row) => row.map((c) => [runsKey(c.runs), c.span ?? 1, c.rowSpan ?? 1, c.noFill ? 'none' : colorKey(c.fill), borderKey(c.borders), c.align ?? '', c.valign ?? '', marginsKey(c.pad)])),
  runsKey(t.title), runsKey(t.notes),
  t.lines, num(t.lineW), t.style ?? '', colorKey(t.styleColor),
  [t.look?.header ?? true, !!t.look?.total, t.look?.bandRows ?? true, !!t.look?.firstCol, !!t.look?.lastCol, !!t.look?.bandCols],
  t.edges?.map((row) => row.map((e) => [num(e.left), num(e.top), num(e.bottom), num(e.right)])) ?? null,
  marginsKey(t.pad), t.width ? JSON.stringify(t.width) : '',
] : null;
const itemKey = (s: Shape): string => JSON.stringify([s.kind, s.src ?? '', s.video?.src ?? '', s.geo ?? '', s.symbol ?? '', s.bracket ?? '', s.picFill?.src ?? '', s.text?.runs.map((r) => r.text).join('') ?? '', tableKey(s.table)]);
const nearly = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
/** The copy of a layout's shape among a slide's: the same thing in the same place. */
function copyOf(shapes: Iterable<Shape>, x: Shape): Shape | undefined {
  const key = itemKey(x);
  for (const s of shapes) if (nearly(s.x1, x.x1) && nearly(s.y1, x.y1) && nearly(s.x2, x.x2) && nearly(s.y2, x.y2) && itemKey(s) === key) return s;
  return undefined;
}
/**
 * Whether two arrows look the same, as a layout arrow and its copy on a slide. Values are compared
 * as a saved file keeps them (a slide's drawing goes into its file as CDXML, the layout's items as
 * they are): a missing width is the drawing style's, a bold or dashed shaft's width or spacing
 * counts only on such a shaft, black is no color, a head's sizes are kept to 1% of the line width,
 * a notch of 3/4 of the head is written as the plain head (the two read back the same), one of
 * none reads back as 7/8, and lengths to 0.01 pt.
 */
function sameArrowLook(a: Arrow, b: Arrow, st: DocStyle): boolean {
  const close = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol + 1e-9;
  const lw = a.lineWidth ?? st.lineWidth, lwB = b.lineWidth ?? st.lineWidth;
  // (1% of the line width, as HeadSize and ArrowheadWidth are written, with room for the rounding)
  const head = Math.max(lw, lwB) * 0.006;
  if (a.headStyle !== b.headStyle || a.tailStyle !== b.tailStyle || a.headType !== b.headType || a.line !== b.line) return false;
  if (!!a.noGo !== !!b.noGo || (a.noGo && (a.noGoKind ?? '') !== (b.noGoKind ?? ''))) return false;
  if (!!a.dipole !== !!b.dipole || !!a.equilibrium !== !!b.equilibrium || !!a.elbow !== !!b.elbow) return false;
  if (blackKey(a.color) !== blackKey(b.color) || !close(lw, lwB, 0.01)) return false;
  if (a.line === 'bold' && !close(a.boldWidth ?? st.boldWidth, b.boldWidth ?? st.boldWidth, 0.01)) return false;
  if (a.line === 'dashed' && !close(a.hashSpacing ?? st.hashSpacing, b.hashSpacing ?? st.hashSpacing, 0.01)) return false;
  if (!close(a.headLength, b.headLength, head) || !close(a.headWidth, b.headWidth, head)) return false;
  // (ArrowheadCenterSize is a whole number of hundredths of the line width, as HeadSize is; one
  // written as 0, a notch of none, reads back as ChemDraw takes it, 7/8 of the head)
  const centre = (x: Arrow, w: number) => { const hs = Math.round((x.headLength / w) * 100), c = x.headCenter ?? 0.75; return hs > 0 && Math.round(hs * c) <= 0 ? 0.875 : c; };
  if (!close(centre(a, lw), centre(b, lwB), 0.6 / Math.max(1, Math.round((a.headLength / lw) * 100)))) return false;
  if (!a.equilibrium && !close(a.shaftSpacing ?? 0, b.shaftSpacing ?? 0, head)) return false;
  // (the sweep is written in hundredths of a degree)
  if (!close(a.sweep ?? 0, b.sweep ?? 0, 0.006 * (Math.PI / 180))) return false;
  const pa = a.bez ?? [], pb = b.bez ?? [];
  if (pa.length !== pb.length) return false;
  // (the curve's points are fractions of the chord, written in hundredths of a point)
  const chord = Math.max(1, Math.hypot(a.head.x - a.tail.x, a.head.y - a.tail.y));
  return pa.every((p, i) => close(p.x, pb[i].x, 0.02 / chord) && close(p.y, pb[i].y, 0.02 / chord));
}

/**
 * Takes from `matched` the slide's atoms whose AND or OR group was changed by hand since a layout's structures (`items`,
 * each atom's copy in `copies`) were put on the slide: a copy's groups may have other numbers (copyContents), but
 * the centers of one are still in one, and those of two in two.
 */
function dropRegrouped(d: Doc, items: readonly Atom[], copies: ReadonlyMap<number, number>, matched: Set<number>): void {
  const groups = enhancedCenters(items).filter((g) => g.type !== 'abs').map(({ atoms }) => {
    const ids = atoms.flatMap((x) => copies.get(x.id) ?? []);
    return { ids, now: new Set(ids.map((id) => { const e = d.atoms.get(id)!.enhStereo!; return `${e.type} ${e.group ?? 1}`; })) };
  });
  for (const g of groups) {
    if (g.now.size > 1 || groups.some((o) => o !== g && [...o.now].some((n) => g.now.has(n)))) for (const id of g.ids) matched.delete(id);
  }
}

/**
 * The copies of the master's and layout's items on a slide's drawing taken off (Lock Layout
 * Items): those still where the layout has them and showing the same thing (picture, shape, text);
 * ones moved, or given other content, on the slide stay as its own.
 */
function dropItems(d: Doc, m: Master, layout: LayoutId, masterToo = true): void {
  for (const c of [masterToo ? m.items : undefined, layoutDef(m, layout).items]) {
    if (!c) continue;
    const copies = itemCopies(d, c);
    for (const id of copies.shapes) d.removeShape(id);
    for (const id of copies.captions) d.removeCaption(id);
    for (const id of copies.arrows) d.removeArrow(id);
    for (const id of copies.atoms) d.removeAtom(id);
  }
}

/** The copies of the items `c` that are on a slide's drawing, unchanged and where the items are (a structure as a whole: its atoms). */
function itemCopies(d: Doc, c: Contents): Selection {
  const near = nearly;
  const out: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  // a copy is the same thing in the same place: a slide's own picture that happens to have the
  // same bounds (a full-slide picture over a full-slide background) is not one
  const shapes = new Map(d.shapes);
  for (const x of c.shapes) { const y = copyOf(shapes.values(), x); if (y) { shapes.delete(y.id); out.shapes.add(y.id); } }
  for (const x of c.captions) { const y = [...d.captions.values()].find((s) => !s.ph && !out.captions.has(s.id) && near(s.x, x.x) && near(s.y, x.y) && s.runs.map((r) => r.text).join('') === x.runs.map((r) => r.text).join('')); if (y) out.captions.add(y.id); }
  for (const x of c.arrows) { const y = [...d.arrows.values()].find((s) => !out.arrows.has(s.id) && near(s.tail.x, x.tail.x) && near(s.tail.y, x.tail.y) && near(s.head.x, x.head.x) && near(s.head.y, x.head.y) && sameArrowLook(s, x, d.style)); if (y) out.arrows.add(y.id); }
  // Match atoms and bonds before removing anything. A structure is removed as a whole.
  const slideAtoms = [...d.atoms.values()];
  const copies = new Map<number, number>();
  const matchedAtoms = new Set<number>();
  for (const x of c.atoms) {
    const like = slideAtoms.filter((s) => !matchedAtoms.has(s.id) && s.z === x.z
      && (s.label ?? '') === (x.label ?? '') && (s.isotope || 0) === (x.isotope || 0)
      && (s.charge || 0) === (x.charge || 0) && (s.radical ?? '') === (x.radical ?? '')
      && (s.attach ?? '') === (x.attach ?? '') && (s.attachNum ?? 0) === (x.attachNum ?? 0)
      && (s.hDot ?? '') === (x.hDot ?? '') && !!s.variable === !!x.variable
      && (s.group ?? '') === (x.group ?? '') && (s.mapNo ?? 0) === (x.mapNo ?? 0)
      && s.enhStereo?.type === x.enhStereo?.type
      && near(s.x, x.x) && near(s.y, x.y));
    // (a structure of the slide's own can be right under it, in a group of another number: the copy is the one put there last)
    const y = like[like.length - 1];
    if (y) { copies.set(x.id, y.id); matchedAtoms.add(y.id); }
  }
  dropRegrouped(d, c.atoms, copies, matchedAtoms);
  const matchedBonds = new Set<number>();
  for (const b of c.bonds) {
    const a1 = copies.get(b.a1), a2 = copies.get(b.a2);
    const y = a1 !== undefined && a2 !== undefined ? d.bondBetween(a1, a2) : undefined;
    if (y && y.order === b.order && y.display === b.display && y.line2 === b.line2 && y.hybrid === b.hybrid
      && (y.a1 === a1 ? (y.beginAttach ?? 0) === (b.beginAttach ?? 0) && (y.endAttach ?? 0) === (b.endAttach ?? 0) : (y.beginAttach ?? 0) === (b.endAttach ?? 0) && (y.endAttach ?? 0) === (b.beginAttach ?? 0))
      && (y.a1 === a1 || (!isWedge(b.display) && b.display !== 'dative'))) {
      matchedBonds.add(y.id);
    } else {
      if (a1 !== undefined) matchedAtoms.delete(a1);
      if (a2 !== undefined) matchedAtoms.delete(a2);
    }
  }
  // A layout atom taken off the slide (or a multicenter point dropped with its last bond) leaves
  // its structure edited: the atoms it was bonded to, and a point's ring, are the slide's own.
  for (const b of c.bonds) {
    const a1 = copies.get(b.a1), a2 = copies.get(b.a2);
    if (a1 === undefined && a2 !== undefined) matchedAtoms.delete(a2);
    if (a2 === undefined && a1 !== undefined) matchedAtoms.delete(a1);
  }
  // Multicenter bonds link atoms through a separate point as well as through regular ends.
  for (const x of c.atoms) {
    const id = copies.get(x.id);
    if (id === undefined) {
      for (const member of x.multi ?? []) { const m = copies.get(member); if (m !== undefined) matchedAtoms.delete(m); }
      continue;
    }
    const members = x.multi?.map((member) => copies.get(member));
    if (sameData(members, d.atoms.get(id)?.multi)) continue;
    matchedAtoms.delete(id);
    for (const member of members ?? []) if (member !== undefined) matchedAtoms.delete(member);
  }
  for (const id of copies.values()) {
    if (!matchedAtoms.has(id)) continue;
    const frag = [...d.fragmentOf(id)];
    const unchanged = frag.every((a) => matchedAtoms.has(a)
      && [...(d.adj.get(a) ?? [])].every((b) => matchedBonds.has(b)));
    for (const a of frag) matchedAtoms.delete(a);
    if (unchanged) for (const a of frag) out.atoms.add(a);
  }
  return out;
}

/** A drawing style picked, and how the drawings already there take it. */
interface StyleStep { style: DocStyle; how: RestyleHow }

/** The master with the structures and text drawn on it and on its layouts restyled as those on the slides are (applyStyle): from the style `was` to its own. */
function restyleItems(m: Master, was: DocStyle, how: RestyleHow): Master {
  return editItems(m, was, (t) => applyStyle(t, m.drawing, how));
}

/** The master with what is drawn on it and on its layouts, in the style `st`, changed by `fn`. */
function editItems(m: Master, st: DocStyle, fn: (d: Doc) => void): Master {
  if (!m.items && !m.layouts?.some((l) => l.items)) return m;
  return {
    ...m,
    ...(m.items ? { items: editContents(m.items, st, fn) } : {}),
    ...(m.layouts ? { layouts: m.layouts.map((l) => (l.items ? { ...l, items: editContents(l.items, st, fn) } : l)) } : {}),
  };
}

/** A drawing changed by `fn`, in the style `st`. */
function editContents(c: Contents, st: DocStyle, fn: (d: Doc) => void): Contents {
  const t = new Doc();
  t.style = { ...st };
  t.restoreContents(c);
  t.bulk(() => fn(t));
  return t.contents();
}

/** Comments pinned to points on a slide, where the drawing under them went (scaleContents). */
const scaleComments = (cs: PinnedComment[], from: SlideSize, to: SlideSize, k: number): PinnedComment[] =>
  copyPinned(cs).map((c) => ({ ...c, x: to.w / 2 + (c.x - from.w / 2) * k, y: to.h / 2 + (c.y - from.h / 2) * k }));

/** Animations with their motion paths (kept as fractions of the slide) going as far, on the drawing after scaleContents, as they did before. */
const scaleAnims = (anims: Anim[], from: SlideSize, to: SlideSize, k: number): Anim[] =>
  anims.map((a) => (a.path ? { ...a, path: stretchPath(a.path, (k * from.w) / to.w, (k * from.h) / to.h) } : a));

/** What is drawn behind a slide by its template's artwork and by the things put on its master and layout, back to front, at the slide's size. */
function behindSlide(size: SlideSize, m: Master, layout: LayoutId, ownItems: boolean): Contents[] {
  const out: Contents[] = [];
  const art = m.art, own = art?.layouts?.[layout];
  if (art) {
    const kx = size.w / (art.size?.w || size.w), ky = size.h / (art.size?.h || size.h);
    for (const l of [own?.hideMaster ? undefined : art.master, own]) if (l?.xml.length) out.push(artAt(l.contents, kx, ky));
  }
  if (!ownItems) for (const c of [m.items, layoutDef(m, layout).items]) if (c) out.push(c);
  return out;
}

/** Artwork as it is drawn on a slide `kx` × `ky` times the size it was made for, its text with the font and size it is drawn in. */
function artAt(c: Contents, kx: number, ky: number): Contents {
  const st = new Doc().style;
  const same = Math.abs(kx - 1) < 1e-6 && Math.abs(ky - 1) < 1e-6, k = same ? 1 : Math.sqrt(kx * ky);
  const p = (q: { x: number; y: number }) => ({ x: q.x * kx, y: q.y * ky });
  return {
    ...c,
    captions: c.captions.map((x) => ({
      ...x, ...p(x), ...(x.wrap !== undefined ? { wrap: x.wrap * kx } : {}), ...(x.boxH !== undefined ? { boxH: x.boxH * ky } : {}),
      ...(x.inBox ? { inBox: { ...x.inBox, l: x.inBox.l * kx, r: x.inBox.r * kx, t: x.inBox.t * ky, b: x.inBox.b * ky, dy: x.inBox.dy * ky } } : {}),
      runs: x.runs.map((r) => ({ ...r, size: (r.size ?? st.captionSize) * k, font: r.font ?? st.captionFont })),
    })),
    arrows: same ? c.arrows : c.arrows.map((x) => ({ ...x, tail: p(x.tail), head: p(x.head), headLength: x.headLength * k, headWidth: x.headWidth * k, ...(x.lineWidth !== undefined ? { lineWidth: x.lineWidth * k } : {}) })),
    shapes: same ? c.shapes : c.shapes.map((x) => ({
      ...x, x1: x.x1 * kx, y1: x.y1 * ky, x2: x.x2 * kx, y2: x.y2 * ky,
      ...(x.poly ? { poly: x.poly.map(p) } : {}), ...(x.lineWidth !== undefined ? { lineWidth: x.lineWidth * k } : {}), ...(x.radius !== undefined ? { radius: x.radius * k } : {}),
      ...(x.text ? { text: { ...x.text, runs: x.text.runs.map((r) => ({ ...r, size: (r.size ?? st.captionSize) * k })) } } : {}),
      ...(x.table ? { table: scaleTableGeometry(x.table, k) } : {}),
    })),
  };
}

/**
 * A slide's placeholders taken from one deck's look to another's of the same size: those still where
 * the old layout has them go where the new one has them, and their bullets and spacing follow the new
 * look where they had the old one's. Ones moved by hand stay.
 */
function followLayout(d: Doc, size: SlideSize, was: { master: Master; layout: LayoutId }, now: { master: Master; layout: LayoutId }): void {
  const at = (f: Frame) => ({ x: f.x, y: f.y });
  const from = inReadingOrder(layoutFrames(was.layout, size, was.master), at), to = inReadingOrder(layoutFrames(now.layout, size, now.master), at);
  const wasStyles = textStyles(was.master, was.layout), nowStyles = textStyles(now.master, now.layout);
  const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
  const used = new Set<Frame>();
  for (const c of byBox([...d.captions.values()].filter((x) => x.ph), wasStyles)) {
    const ph = c.ph!;
    const old = phFmt(was.master, was.layout, ph), next = phFmt(now.master, now.layout, ph);
    const patch: Partial<Caption> = FMT_PARA.some((k) => old[k] !== next[k]) ? refitParas(c, old, next) : {};
    const r = turnedRect(c, wasStyles[ph]);
    const sized = (f: Frame) => f.ph === ph && !used.has(f) && c.boxH !== undefined && close(r.y2 - r.y1, f.h, 0.5) && (c.rot ?? 0) === quarterOf(c.dir);
    const exact = from.find((f) => sized(f) && close(r.x1, f.x, 0.5) && close(r.x2, f.x + f.w, 0.5) && close(r.y1, f.y, 0.5));
    // (text read from a PowerPoint file starts inside its box's margins, and as far down it as it is anchored)
    // (one whose box is known, or that has the box's very sides, is where it was put)
    const loose = (q: Frame) => !c.inBox && !(close(r.x1, q.x, 0.5) && close(r.x2, q.x + q.w, 0.5));
    const f = exact ?? from.find((q) => sized(q) && loose(q) && close(r.x1, q.x, 15) && close(r.x2, q.x + q.w, 15) && r.x1 >= q.x - 0.5 && r.x2 <= q.x + q.w + 0.5 && r.y1 >= q.y - 2 && r.y1 < q.y + q.h);
    if (f) {
      used.add(f);
      const g = to.filter((q) => q.ph === ph)[from.filter((q) => q.ph === ph).indexOf(f)];
      const same = !!g && close(g.x, f.x, 0.01) && close(g.y, f.y, 0.01) && close(g.w, f.w, 0.01) && close(g.h, f.h, 0.01);
      // (the same box and text: exactly where it was)
      const alike = same && g.justify === f.justify && g.vert === f.vert && sameData(g.text, f.text) && wasStyles[ph].size === nowStyles[ph].size;
      if (g && !alike && (exact || !same)) Object.assign(patch, straight(c, g.vert), frameFields(frameFor(c, f, g), nowStyles));
    }
    const news = newFields(c, patch);
    if (Object.keys(news).length) d.updateCaption(c.id, news);
  }
}

// (the file's paste answers and the warnings off in it are no look: a change of them redraws nothing)
const NO_LOOK = { pasteAnswers: undefined, warningsOff: undefined, textIgnored: undefined };
const sameStyle = (a: DocStyle, b: DocStyle) => JSON.stringify({ ...a, name: '', ...NO_LOOK }) === JSON.stringify({ ...b, name: '', ...NO_LOOK });

/**
 * Slide Master view while it is open: the deck's own slides, place and history put aside, and
 * for each page the layout as it was (its id, name, title slide colors and own looks) and the
 * paragraph settings its page was given (see master-view.ts). `base` is the master page's text
 * base (the master as the view opened), `shown` the master pages are drawn with (without the
 * items on the page being edited).
 */
interface MasterView {
  real: { slides: Slide[]; index: number; undo: HistoryEntry[]; redo: HistoryEntry[]; sections: Section[]; master: Master };
  defs: Map<Slide, LayoutDef>;
  wrote: Map<Slide, Partial<Record<Placeholder, PlaceholderFmt>>>;
  /** Which of its layout's boxes each placeholder of a page is, by the placeholder's id. */
  boxOfId: Map<Slide, Map<number, number>>;
  base: Record<Placeholder, TextBase>;
  shown: { master: Master; layout: Master };
  /** Ids given to layouts in this view (so one deleted isn't given again). */
  ids: Set<LayoutId>;
  /** Paragraph settings each layout was given on its page here, to tell one from the master's when the two are alike for a while. */
  own: Map<Slide, Partial<Record<Placeholder, PlaceholderFmt>>>;
  /** The deck's settings (guides and grid) as the view opened. */
  settings: DeckSettings;
  /** The drawing styles picked in the view, in turn, each with how the drawings already there take it: the slides get them once it closes. */
  styles?: StyleStep[];
}

type HistoryEntry =
  /** (`anims`: the slide's animations before and after, where an edit of its text moved those of single paragraphs) */
  | { kind: 'slide'; slide: Slide; anims?: { was: Anim[]; now: Anim[] } }
  /** `own`: how many steps of the slide's own drawing it holds (joinSlideSteps). */
  | { kind: 'deck'; label: string; undo: () => void; redo: () => void; slide?: Slide; own?: number; /** The slides it changed, when several. */ slides?: Slide[] };

/** A text box's paragraphs before and after an edit, for followParas; null when its text is the same, or it is new or gone. */
function textChange(was: TextRun[] | undefined, now: TextRun[] | undefined): { was: string[]; now: string[] } | null {
  if (!was || !now) return null;
  const a = plainText(was), b = plainText(now);
  return a === b ? null : { was: a.split('\n'), now: b.split('\n') };
}

const copyAnims = (anims: Anim[]): Anim[] => copyMotion({ anims }).anims ?? [];

let deckUids = 0;

/** Of the slides a command was used on, those it `changed`, as a step of the history names them (one, or several): Undo goes to one of them. */
function changedOf(slides: Slide[], changed: (k: number) => boolean): [Slide | undefined, Slide[] | undefined] {
  const list = slides.filter((_, k) => changed(k));
  return list.length > 1 ? [undefined, list] : [list[0], undefined];
}

export class Deck {
  /** A number of its own, so slides copied out of it tell which deck they came from. */
  readonly uid = ++deckUids;
  size: SlideSize = { ...WIDE };
  master: Master = defaultMaster();
  slides: Slide[] = [];
  /** The deck's sections, in order (none until Add Section). Their slides are together, in this order. */
  sections: Section[] = [];
  /** Sections folded in the slide list and Slide Sorter (on screen only). */
  folded = new Set<number>();
  /** Set Up Show, custom shows and the rest of the deck's own settings. */
  settings: DeckSettings = {};
  /** Other programs' data in the file read (custom XML, custom properties, add-ins' settings), saved back with it. */
  kept: KeptParts | undefined = undefined;
  /** ChemDraw objects as the file read has them, saved back while they stay unchanged. */
  oleKept: Map<number, KeptOle> | undefined = undefined;
  /** Structure pictures as the file read has them, saved back while their structures stay unchanged. */
  picKept: Map<string, KeptPicture> | undefined = undefined;
  /** The slide being edited; its drawing is in `host`. */
  index = -1;
  /** Called whenever the deck changes in a way the slide list or title bar should show. */
  onChange: () => void = () => {};
  /** Called after the slide being edited changes (the editor clears its selection and redraws). */
  onSwitch: () => void = () => {};
  /** Called just before the slide's drawing is put away (the editor reads any pen letters still waiting). */
  onLeave: () => void = () => {};
  /** Called when a slide's transition or animations change (also on undo and redo). */
  onMotion: () => void = () => {};
  /** Called when a slide's comments change (also on undo and redo). */
  onComments: () => void = () => {};
  /** Counts changes (edits, undos and redos), so the file knows when it has unsaved changes. */
  edits = 0;
  /** Counts changes to slides' own backgrounds (the slide list draws them again). */
  looks = 0;
  private nextSlideId = 1;
  private nextSectionId = 1;
  private undoList: HistoryEntry[] = [];
  private redoList: HistoryEntry[] = [];
  /** True while this deck's slide is in `host` (its tab is the one showing). */
  private attached = false;
  /** Slide Master view, while it is open (see openMasterView). */
  private view: MasterView | null = null;

  constructor(public host: Doc) {}

  get current(): Slide | null { return this.slides[this.index] ?? null; }

  /**
   * What slide i's page needs to be drawn: its size, master, layout, number and background. On a
   * canvas slide, `view` is the part of the canvas keyframe `key` shows (the first by default),
   * with the canvas (for its background) and the keyframe's title.
   */
  page(i = this.index, key = 0): { size: SlideSize; master: Master; layout: LayoutId; index: number; firstNumber?: number; own?: Background; hideGraphics?: boolean; hf?: SlideHF; view?: Rect; canvas?: CanvasData; title?: string; refs?: RefBlock; ownItems?: boolean } {
    const s = this.slides[i];
    // Slide Master view: the master's or a layout's page, without its own items (they are on the page to edit)
    if (this.view) return { size: this.size, master: s?.layout === MASTER_PAGE ? this.view.shown.master : this.view.shown.layout, layout: s?.layout ?? MASTER_PAGE, index: i };
    const k = s?.canvas?.keys[Math.max(0, Math.min(s.canvas.keys.length - 1, key))];
    const refs = slideRefBlock(this.settings.refs, this.slides, i);
    const first = firstSlideNumber(this.settings);
    return {
      size: this.size, master: this.master, layout: s?.layout ?? 'blank', index: i, ...(first !== 1 ? { firstNumber: first } : {}), own: s?.background, hideGraphics: s?.hideGraphics, hf: s?.hf, ...(refs ? { refs } : {}), ...(s?.ownItems ? { ownItems: true } : {}),
      ...(k ? { view: keyRect(k, this.size), canvas: s.canvas, ...(k.title ? { title: k.title } : {}) } : {}),
    };
  }

  /** Restyle every slide's drawing after the master or backgrounds change. */
  private restyleAll(): void {
    if (this.view) { this.syncView(); return; }
    for (let i = 0; i < this.slides.length; i++) this.styleDoc(this.docOf(i), this.slides[i].layout, this.slides[i].background);
  }

  /** The drawing of slide i, wherever it is. */
  docOf(i: number): Doc {
    return i === this.index && this.attached ? this.host : this.slides[i].doc;
  }

  /**
   * The deck's own slides, whether or not Slide Master view is open: while it is open, `slides`
   * holds its pages (the master and one page a layout) and the deck's own wait in the view.
   * A command that reads what a presentation holds, such as Add Numbered from File, reads these.
   */
  get ownSlides(): readonly Slide[] {
    return this.view ? this.view.real.slides : this.slides;
  }

  /** The drawing of one of the deck's own slides (ownSlides), the one being edited included. */
  ownDocOf(i: number): Doc {
    if (this.view) return this.view.real.slides[i].doc;
    return this.docOf(i);
  }

  /** Put the current slide into the app's document (its tab is shown). */
  attach(): void {
    if (this.attached || !this.current) return;
    this.host.swap(this.current.doc);
    this.attached = true;
    this.host.onCommit = () => this.noteSlideEdit();
    this.host.onAmend = (keptRedo) => { if (!keptRedo) this.redoList.length = 0; this.edits++; this.followText(); if (this.view) this.syncView(); this.onChange(); };
    // a step taken back as if never made goes from the deck's history too
    this.host.onDrop = () => {
      const last = this.undoList[this.undoList.length - 1];
      if (last?.kind === 'slide' && last.slide === this.current) {
        this.undoList.pop();
        if (last.anims) this.putAnims(last.slide, last.anims.was);
      }
      this.edits++;
      if (this.view) this.syncView();
      this.onChange();
    };
  }

  /** Take the current slide out of the app's document (another tab is shown). */
  detach(): void {
    if (!this.attached || !this.current) return;
    this.onLeave();
    // (a step still open ends while it is still counted; in the middle of Undo or Redo it is taken back,
    // as a new step there would come between it and what Redo can do again)
    if (this.inHistory) this.host.abandon(); else this.host.commit();
    this.host.onCommit = null;
    this.host.onAmend = null;
    this.host.onDrop = null;
    this.host.swap(this.current.doc);
    this.attached = false;
  }

  get isAttached(): boolean { return this.attached; }

  /** A new slide's drawing, set up from the master, with the layout's empty placeholders. */
  private newSlideDoc(layout: LayoutId): Doc {
    const d = new Doc();
    this.styleDoc(d, layout);
    const styles = textStyles(this.master, layout);
    d.bulk(() => {
      for (const f of layoutFrames(layout, this.size, this.master)) d.addCaption({ ...frameFields(f, styles), runs: [], ...startFields(this.master, layout, f.ph) });
      if (this.master.itemsUnlocked) copyItems(d, this.master, layout);
    });
    return d;
  }

  /** `ownItems` for a new slide of this layout: its master's and layout's items were copied onto its drawing (newSlideDoc), so they are not drawn behind it as well. */
  private ownItemsFor(layout: LayoutId): { ownItems?: true } {
    return this.master.itemsUnlocked && hasItems(this.master, layout) ? { ownItems: true } : {};
  }

  /** Give a slide's drawing the master's drawing style and text styles (a title slide's in its own colours), and its background's colour. */
  private styleDoc(d: Doc, layout: LayoutId, own?: Background): void {
    styleWith(d, this.master, layout, own);
  }

  /** Make a slide from contents (opening a file, pasting slides). Not undoable on its own. */
  makeSlide(layout: LayoutId, contents?: Contents, notes = '', motion: Motion = {}, master = this.master): Slide {
    const doc = new Doc();
    styleWith(doc, master, layout, motion.background);
    if (contents) doc.restoreContents(contents);
    const s: Slide = { id: this.nextSlideId++, layout, doc, notes, ...copyMotion(motion) };
    // a canvas slide has a move to each keyframe after the first
    if (s.canvas) {
      const anims = syncCamera(s.anims ?? [], s.canvas.keys);
      if (anims.length) s.anims = anims; else delete s.anims;
    }
    return s;
  }

  /** Start with these slides (a new deck or one read from a file), editing the first. Clears the history. */
  load(slides: Slide[], size: SlideSize, master: Master, sections?: SectionCount[], settings: DeckSettings = {}): void {
    this.detach();
    this.size = { ...size };
    this.master = master;
    // custom shows read from a file name their slides by their places: now by their ids
    this.settings = copySettings(settings);
    if (this.settings.customShows) for (const c of this.settings.customShows) c.slides = c.slides.map((k) => slides[k]?.id).filter((x): x is number => x !== undefined);
    this.slides = slides;
    this.sections = [];
    this.folded.clear();
    for (const s of slides) {
      delete s.section;
      if (!hasLayout(master, s.layout)) s.layout = 'title-content';
    }
    if (sections?.length) {
      let at = 0;
      for (const sc of sections) {
        const sec = { id: this.nextSectionId++, name: sc.name };
        this.sections.push(sec);
        for (const s of slides.slice(at, at + Math.max(0, sc.count))) s.section = sec.id;
        at += Math.max(0, sc.count);
      }
      // slides the file left out of its sections go in the last one
      for (const s of slides.slice(at)) s.section = this.sections[this.sections.length - 1].id;
    }
    const ids = slides.map((s) => s.id);
    for (const s of slides) {
      this.styleDoc(s.doc, s.layout, s.background);
      if (s.id >= this.nextSlideId) this.nextSlideId = s.id + 1;
      // links read from a file name slides by their place: now by their ids
      const c = s.doc.contents(), c2 = slideIdLinks(c, ids);
      if (c2 !== c) s.doc.restoreContents(c2);
    }
    if (!slides.length) this.slides.push(this.makeSlide('title', this.newSlideDoc('title').contents()));
    if (this.sections.length) for (const s of this.slides) s.section ??= this.sections[0].id;
    this.index = 0;
    this.undoList.length = 0;
    this.redoList.length = 0;
  }

  /**
   * A new design (Design mode): one blank page of the size chosen, white, without slide numbers,
   * structures drawn at a size that suits the page (ACS 1996 on a TOC graphic, larger on a poster).
   */
  static design(host: Doc, size: SlideSize, fill?: (doc: Doc) => void): Deck {
    const d = new Deck(host);
    const m = defaultMaster();
    m.slideNumbers = false;
    m.titleSize = 28; m.subtitleSize = 18; m.bodySize = 14;
    m.drawing = slideDrawingStyle(designScale(size));
    d.load([d.makeSlide('blank')], size, m);
    if (fill) {
      // a template's shapes are where the page starts, not a step to undo
      const tmp = new Doc();
      d.styleDoc(tmp, 'blank');
      tmp.edit('Template', () => fill(tmp));
      d.slides[0].doc.restoreContents(tmp.contents());
    }
    return d;
  }

  /** A new deck: one Title Slide. */
  static blank(host: Doc): Deck {
    const d = new Deck(host);
    d.load([], WIDE, defaultMaster());
    return d;
  }

  // ---------------------------------------------------------------- moving between slides

  /** Edit slide i. */
  go(i: number): void {
    i = Math.max(0, Math.min(this.slides.length - 1, i));
    if (i === this.index) return;
    const was = this.attached;
    this.detach();
    this.index = i;
    if (was) this.attach();
    this.onSwitch();
    this.onChange();
  }

  // ---------------------------------------------------------------- undo across slides

  /** The app's document recorded an edit on the current slide. */
  private noteSlideEdit(): void {
    const s = this.current;
    if (!s) return;
    this.undoList.push({ kind: 'slide', slide: s });
    if (this.undoList.length > 2000) this.undoList.shift();
    this.redoList.length = 0;
    this.edits++;
    this.followText();
    if (this.view) this.syncView();
    this.onChange();
  }

  /**
   * After an edit of the current slide's text (its newest step, amended perhaps): the slide's animations of single
   * paragraphs stay on their paragraphs, as part of that step, and those of a structure on the structure when the atom
   * it was known by was erased.
   */
  private followText(): void {
    const e = this.undoList[this.undoList.length - 1];
    if (e?.kind !== 'slide' || e.slide !== this.current) return;
    const was = e.anims?.was ?? e.slide.anims;
    if (!was?.length) return;
    let now = followAtoms(was, this.host.lastAtomsGone(), (box) => structureBeside(this.host, box));
    if (was.some((a) => a.target.para !== undefined)) {
      const texts = this.host.lastTexts();
      now = followParas(now, (id) => textChange(texts.get(id)?.was, texts.get(id)?.now));
    }
    if (now === was && !e.anims) return;
    e.anims = { was: copyAnims(was), now: copyAnims(now) };
    this.putAnims(e.slide, now);
  }

  /** Give a slide these animations (undo, redo and steps that carry their own). */
  private putAnims(s: Slide, anims: Anim[]): void {
    if (anims.length) s.anims = copyAnims(anims); else delete s.anims;
    this.onMotion();
  }

  /**
   * Record a change to the deck; `slide` is the one slide it changed, gone to on undo and redo so the change is seen
   * (`slides`: the several it changed, the first of them gone to unless one of them shows).
   */
  private record(label: string, undo: () => void, redo: () => void, slide?: Slide, slides?: Slide[]): void {
    this.undoList.push({ kind: 'deck', label, undo, redo, slide, ...(slides ? { slides } : {}) });
    this.redoList.length = 0;
    this.edits++;
    this.onChange();
  }

  /**
   * Make changes to the deck as one step of the history (Accept All in Compare): Undo takes them all
   * back, Redo does them all again. Steps of a slide's own drawing are left as they are.
   */
  group(label: string, fn: () => void): void {
    const start = this.undoList.length;
    fn();
    const made = this.undoList.slice(start);
    if (made.length < 2 || made.some((e) => e.kind !== 'deck')) return;
    const steps = made as Extract<HistoryEntry, { kind: 'deck' }>[];
    // (every slide the steps changed, when each says which: Undo goes to one of them)
    const several = steps.every((e) => e.slide || e.slides) ? [...new Set(steps.flatMap((e) => e.slides ?? [e.slide!]))] : undefined;
    this.undoList.splice(start, made.length, {
      kind: 'deck', label,
      undo: () => { for (let k = steps.length - 1; k >= 0; k--) steps[k].undo(); },
      redo: () => { for (const e of steps) e.redo(); },
      slide: several?.length === 1 ? several[0] : undefined,
      slides: several && several.length > 1 ? several : undefined,
    });
    this.edits -= made.length - 1;
  }

  /** How many steps Undo can take back now (to join the steps a command made after this, with joinSince). */
  get historyLength(): number { return this.undoList.length; }

  /**
   * The deck's own steps made since the history was `length` long become one step, named `label`
   * (a command that made them one after another: narration recorded with its timings). Steps on a
   * slide's own drawing are left as they are.
   */
  joinSince(length: number, label: string): void {
    const parts = this.undoList.slice(length);
    if (parts.length < 2 || length < 0) return;
    const deck = parts.filter((e): e is Extract<HistoryEntry, { kind: 'deck' }> => e.kind === 'deck');
    if (deck.length !== parts.length) return;
    this.undoList.length = length;
    const slides = new Set(deck.map((e) => e.slide));
    // (the slides they changed, when each says which: Undo goes to one of them)
    const several = deck.every((e) => e.slide || e.slides) ? [...new Set(deck.flatMap((e) => e.slides ?? [e.slide!]))] : undefined;
    this.undoList.push({
      kind: 'deck', label,
      undo: () => { for (const e of [...deck].reverse()) e.undo(); },
      redo: () => { for (const e of deck) e.redo(); },
      slide: slides.size === 1 ? deck[0].slide : undefined,
      slides: slides.size === 1 && deck[0].slide ? undefined : several,
    });
  }

  /**
   * The steps made since `token` (topStep then) become one, named `label`, when they are all on one
   * slide: a change to its drawing and one to its animations that goes with it (3-D Rotation gives a
   * structure its real shape, then turns it). The drawing's step stays in the drawing's own history.
   */
  joinSlideSteps(token: object | undefined, label: string): void {
    const n = this.stepsSince(token);
    if (n < 2) return;
    const parts = this.undoList.slice(-n);
    const slide = parts[0].slide;
    if (!slide || parts.some((e) => e.slide !== slide)) return;
    const own = parts.reduce((c, e) => c + (e.kind === 'slide' ? 1 : e.own ?? 0), 0);
    const doc = () => this.docOf(this.slides.indexOf(slide));
    this.undoList.length -= n;
    this.undoList.push({
      kind: 'deck', label, slide, own,
      // (a step of the drawing takes the animations its text moved with it, as undone by itself)
      undo: () => { for (const e of [...parts].reverse()) if (e.kind === 'deck') e.undo(); else { doc().undo(); if (e.anims) this.putAnims(slide, e.anims.was); } },
      redo: () => { for (const e of parts) if (e.kind === 'deck') e.redo(); else { doc().redo(); if (e.anims) this.putAnims(slide, e.anims.now); } },
    });
  }

  /**
   * Take back `step`, the newest step and one of the deck's own, as if it had never been made, with
   * nothing to redo (Cancel in the Add Section window). False, with nothing changed, when it is not
   * the newest.
   */
  dropStep(step: object | undefined): boolean {
    const e = this.undoList[this.undoList.length - 1];
    if (!step || e !== step || e.kind !== 'deck') return false;
    this.undoList.pop();
    this.showSlide(e);
    e.undo();
    this.edits--;
    if (this.view) this.syncView();
    this.onChange();
    return true;
  }

  canUndo(): boolean { return this.undoList.length > 0; }
  canRedo(): boolean { return this.redoList.length > 0; }
  /** Doc.keepRedo for the deck and the drawing it shows. */
  keepRedo(): () => void {
    const kept = [...this.redoList], top = this.undoList[this.undoList.length - 1], host = this.host.keepRedo();
    return () => { if (this.undoList[this.undoList.length - 1] === top) { this.redoList = kept; host(); } };
  }
  /** Developer ▸ Command Log: the newest undo step, to count the steps a command makes (stepsSince). */
  get topStep(): object | undefined { return this.undoList[this.undoList.length - 1]; }
  /** How many undo steps were made since `token` (topStep then) was the newest; -1 when it has gone (undone). */
  stepsSince(token: object | undefined): number {
    for (let i = this.undoList.length - 1; i >= 0; i--) if (this.undoList[i] === token) return this.undoList.length - 1 - i;
    return token === undefined ? this.undoList.length : -1;
  }
  /** The names of the undo steps, newest first (Command Log's Undo History), and of the redo steps. */
  undoLabels(): string[] { return this.labelsOf(this.undoList, false); }
  redoLabels(): string[] { return this.labelsOf(this.redoList, true); }
  private labelsOf(list: HistoryEntry[], redo: boolean): string[] {
    // a slide's own steps are in its drawing's history, newest first: the n-th of that slide's
    // entries here, from the newest, is the n-th there
    const seen = new Map<Slide, number>();
    const out: string[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      // (one that joins steps of the slide's drawing takes as many of that history's: joinSlideSteps)
      if (e.kind === 'deck') { out.push(e.label); if (e.own && e.slide) seen.set(e.slide, (seen.get(e.slide) ?? 0) + e.own); continue; }
      const n = seen.get(e.slide) ?? 0;
      seen.set(e.slide, n + 1);
      const d = e.slide === this.current && this.attached ? this.host : e.slide.doc;
      const name = (redo ? d.redoLabels() : d.undoLabels())[n] ?? '';
      const at = this.slides.indexOf(e.slide);
      out.push(at >= 0 ? `${name || '(no name)'} (slide ${at + firstSlideNumber(this.settings)})` : name);
    }
    return out;
  }
  /** The name of the step Undo (or Redo) would take back: a slide's own step, or the deck change. */
  get undoLabel(): string { return this.labelOf(this.undoList[this.undoList.length - 1], false); }
  get redoLabel(): string { return this.labelOf(this.redoList[this.redoList.length - 1], true); }
  private labelOf(e: HistoryEntry | undefined, redo: boolean): string {
    if (!e) return '';
    if (e.kind === 'deck') return e.label;
    // the slide being edited has its history in `host` (its own doc is swapped out)
    const d = e.slide === this.current && this.attached ? this.host : e.slide.doc;
    return redo ? d.redoLabel : d.undoLabel;
  }

  /**
   * Undo or Redo is under way (it may go to another slide): what is half drawn on the slide left
   * is dropped rather than finished, since finishing it would be a new step in the middle of
   * Undo or Redo (and would end what Redo can do again).
   */
  get inHistory(): boolean { return this.historyDepth > 0; }
  private historyDepth = 0;

  /** Undo the last change, going to the slide it was on. */
  undo(): boolean {
    this.historyDepth++;
    try { return this.undoStep(); } finally { this.historyDepth--; }
  }

  redo(): boolean {
    this.historyDepth++;
    try { return this.redoStep(); } finally { this.historyDepth--; }
  }

  private undoStep(): boolean {
    const e = this.undoList.pop();
    if (!e) return false;
    if (e.kind === 'slide') {
      const i = this.slides.indexOf(e.slide);
      if (i < 0) return this.undoStep(); // the slide has gone (should not happen: its removal is undone first)
      this.go(i);
      // the drawing turns it down while a step is still being made (a drag): the step stays
      if (!this.host.undo()) {
        // a slide keeps fewer steps of its own than the deck lists (500 against 2000): one the slide has let go is dropped, so Undo goes on to the older steps (F853)
        if (!this.host.inStep && !this.host.canUndo()) return this.undoStep();
        this.undoList.push(e);
        return false;
      }
      if (e.anims) this.putAnims(e.slide, e.anims.was);
    } else {
      this.showSlide(e);
      // (a step of the drawing in it waits while another is still being made, as the slide's own do)
      if (e.own && this.host.inStep) { this.undoList.push(e); return false; }
      e.undo();
    }
    this.redoList.push(e);
    this.edits++;
    if (this.view) this.syncView();
    this.onChange();
    return true;
  }

  private redoStep(): boolean {
    const e = this.redoList.pop();
    if (!e) return false;
    if (e.kind === 'slide') {
      const i = this.slides.indexOf(e.slide);
      if (i < 0) return this.redoStep();
      this.go(i);
      if (!this.host.redo()) { this.redoList.push(e); return false; }
      if (e.anims) this.putAnims(e.slide, e.anims.now);
    } else {
      this.showSlide(e);
      if (e.own && this.host.inStep) { this.redoList.push(e); return false; }
      e.redo();
    }
    this.undoList.push(e);
    this.edits++;
    if (this.view) this.syncView();
    this.onChange();
    return true;
  }

  /** Go to a slide (if it is still in the deck) before its change is undone or redone. */
  private showSlide({ slide, slides }: { slide?: Slide; slides?: Slide[] }): void {
    const s = slide ?? (slides && !slides.includes(this.slides[this.index]) ? slides[0] : undefined);
    const i = s ? this.slides.indexOf(s) : -1;
    if (i >= 0 && i !== this.index) this.go(i);
  }

  // ---------------------------------------------------------------- slide operations

  /** Put slides in, at position `at`, and edit the first of them. */
  private insert(at: number, slides: Slide[], label: string, master?: Master, refs?: DeckRefs, also?: { redo: () => void; undo: () => void }): void {
    const beforeIndex = this.index;
    const beforeMaster = this.master;
    const beforeRefs = this.settings.refs;
    const useRefs = (r: DeckRefs | undefined) => { if (refs) { if (r) this.settings.refs = r; else delete this.settings.refs; } };
    // new slides go in the section of the slide before them (the first section at the start)
    const sec = this.sections.length ? (this.slides[at - 1]?.section ?? this.slides[at]?.section ?? this.sections[0].id) : undefined;
    for (const s of slides) { if (sec === undefined) delete s.section; else s.section = sec; }
    const useMaster = (m: Master) => { if (this.master !== m) { this.master = m; this.restyleAll(); } };
    const doIt = () => {
      if (master) useMaster(master);
      useRefs(refs);
      this.detachKeep(() => this.slides.splice(at, 0, ...slides));
      also?.redo();
      this.refreshCites();
      this.goFresh(at);
    };
    const undoIt = () => {
      this.detachKeep(() => this.slides.splice(at, slides.length));
      also?.undo();
      if (master) useMaster(beforeMaster);
      useRefs(beforeRefs);
      this.refreshCites();
      this.goFresh(beforeIndex);
    };
    doIt();
    this.record(label, undoIt, doIt);
  }

  /**
   * Change the list of slides with the current one taken out of the app's document, so its
   * drawing is safe in its own document whatever happens to the list.
   */
  private detachKeep(fn: () => void): void {
    const was = this.attached;
    this.detach();
    fn();
    this.index = Math.max(0, Math.min(this.index, this.slides.length - 1));
    if (was) this.attach();
  }

  /** Edit slide i after the list changed (even when its number is the same). */
  private goFresh(i: number): void {
    const was = this.attached;
    this.detach();
    this.index = Math.max(0, Math.min(i, this.slides.length - 1));
    if (was) this.attach();
    this.onSwitch();
    this.onChange();
  }

  /** A new slide after the current one. */
  addSlide(layout?: LayoutId): void {
    // as in PowerPoint, a new slide after the title slide gets Title and Content, otherwise the current layout
    const cur = this.current?.layout;
    const lay = layout ?? (!cur || cur === 'title' ? 'title-content' : cur);
    const s: Slide = { id: this.nextSlideId++, layout: lay, doc: this.newSlideDoc(lay), notes: '', ...this.ownItemsFor(lay) };
    this.insert(this.index + 1, [s], 'New Slide');
  }

  /** A new canvas slide after the current one: a blank slide with no edge and one keyframe where the slide would be. */
  addCanvasSlide(): void {
    const s: Slide = { id: this.nextSlideId++, layout: 'blank', doc: this.newSlideDoc('blank'), notes: '', canvas: newCanvas(), ...this.ownItemsFor('blank') };
    this.insert(this.index + 1, [s], 'New Canvas Slide');
  }

  /**
   * Change a canvas slide's keyframes (the current slide by default), and its keyframe moves with
   * them (one for each keyframe after the first, see syncCamera). One undo step.
   */
  setCanvas(c: CanvasData, label = 'Keyframes', i = this.index): void {
    const s = this.slides[i];
    if (!s?.canvas || !c.keys.length) return;
    // (keyframes given without a look keep the canvas's look)
    const before = copyCanvas(s.canvas), after = copyCanvas({ ...s.canvas, ...c });
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const animsBefore = copyMotion(s).anims ?? [];
    const animsAfter = syncCamera(animsBefore, after.keys);
    const put = (v: CanvasData, anims: Anim[]) => {
      s.canvas = copyCanvas(v);
      if (anims.length) s.anims = copyMotion({ anims }).anims; else delete s.anims;
      this.looks++;
      this.onMotion();
    };
    put(after, animsAfter);
    this.record(label, () => put(before, animsBefore), () => put(after, animsAfter), s);
  }

  /**
   * Change a slide's drawing and then its animations (and a canvas slide's keyframes) from it, as
   * one step of the history: Auto-Animate Steps splits a scheme into pieces and animates them.
   * `fn` changes the drawing and gives back the animations (and keyframes) that go with it.
   */
  rebuildSlide(i: number, label: string, fn: (doc: Doc) => { anims: Anim[]; canvas?: CanvasData }): void {
    const s = this.slides[i];
    if (!s) return;
    const was = { anims: copyMotion(s).anims ?? [], canvas: s.canvas ? copyCanvas(s.canvas) : undefined };
    let now = was;
    const put = (v: typeof was) => {
      if (v.canvas) s.canvas = copyCanvas(v.canvas);
      if (v.anims.length) s.anims = copyMotion({ anims: v.anims }).anims; else delete s.anims;
      this.looks++;
      this.onMotion();
    };
    this.contentEdit(label, [i], () => {
      const d = this.docOf(i);
      let got: { anims: Anim[]; canvas?: CanvasData } = { anims: was.anims };
      d.bulk(() => { got = fn(d); });
      // (keyframes given without a look keep the canvas's look; a canvas slide keeps one move to each keyframe after the first)
      const canvas = got.canvas && s.canvas && got.canvas.keys.length ? copyCanvas({ ...s.canvas, ...got.canvas }) : was.canvas;
      now = { anims: copyMotion({ anims: canvas ? syncCamera(got.anims, canvas.keys) : got.anims }).anims ?? [], canvas };
      put(now);
    }, () => put(was), () => put(now));
  }

  /**
   * A new slide of a layout at place `at` (0 is first), filled in by `fill` (Insert > Summary
   * Zoom), as one step of the history.
   */
  insertSlide(at: number, layout: LayoutId, fill: (doc: Doc) => void, label = 'New Slide'): Slide {
    const doc = this.newSlideDoc(layout);
    doc.bulk(() => fill(doc));
    const s: Slide = { id: this.nextSlideId++, layout, doc, notes: '', ...this.ownItemsFor(layout) };
    this.insert(Math.max(0, Math.min(this.slides.length, at)), [s], label);
    return s;
  }

  /**
   * Insert > Summary Zoom: the summary slide at `at`, made by `fill`, and the sections PowerPoint
   * gives a Summary Zoom (each part a section of its own, the summary slide in a Summary
   * Section before them; slides before it keep theirs), as one step of the history. `parts` are
   * the ids of each part's first slide; `names` names their sections.
   */
  insertSummary(at: number, fill: (doc: Doc) => void, parts: number[], names: string[]): Slide {
    const s = this.insertSlide(at, 'title-only', fill, 'Insert Summary Zoom');
    const made = this.undoList[this.undoList.length - 1];
    this.sectionEdit('Insert Summary Zoom', (secs, of) => {
      const i0 = this.slides.indexOf(s);
      const before = this.slides.slice(0, i0);
      const keep = new Set(before.map((x) => of.get(x)));
      const kept = secs.filter((x) => keep.has(x.id));
      if (!kept.length && before.length) {
        const first = { id: this.nextSectionId++, name: 'Default Section' };
        kept.push(first);
        for (const x of before) of.set(x, first.id);
      }
      const summary = { id: this.nextSectionId++, name: 'Summary Section' };
      kept.push(summary);
      let cur = summary.id;
      for (const x of this.slides.slice(i0)) {
        const k = parts.indexOf(x.id);
        if (k >= 0) {
          const sec = { id: this.nextSectionId++, name: names[k] || `Section ${k + 1}` };
          kept.push(sec);
          cur = sec.id;
        }
        of.set(x, cur);
      }
      secs.splice(0, secs.length, ...kept);
    });
    // the slide and its sections, undone as one
    const secs = this.undoList[this.undoList.length - 1];
    if (secs !== made && secs?.kind === 'deck' && made?.kind === 'deck') {
      this.undoList.splice(-2, 2, { kind: 'deck', label: 'Insert Summary Zoom', undo: () => { secs.undo(); made.undo(); }, redo: () => { made.redo(); secs.redo(); }, slide: made.slide });
      this.edits--;
    }
    return s;
  }

  /**
   * Change the drawings of slides (other than through their own undo), as one step of the deck's
   * history: ink kept from the slide show, say.
   */
  editSlides(label: string, indices: number[], fn: (doc: Doc, i: number) => void): void {
    this.contentEdit(label, indices, () => { for (const i of indices) { const d = this.docOf(i); d.bulk(() => fn(d, i)); } }, () => {}, () => {});
  }

  /** Copies of slides (the current one by default), after the last of them. */
  duplicate(indices: number[] = [this.index]): void {
    const sorted = [...new Set(indices)].filter((i) => i >= 0 && i < this.slides.length).sort((a, b) => a - b);
    if (!sorted.length) return;
    const copies = sorted.map((i) => {
      const c = this.docOf(i).contents();
      const made = this.makeSlide(this.slides[i].layout, { ...c, shapes: c.shapes.map((s) => (s.chart ? { ...s, chart: apart(s.chart) } : s)) }, this.slides[i].notes, this.slides[i]);
      made.doc.firstLabels = this.docOf(i).firstRead();
      return made;
    });
    this.insert(sorted[sorted.length - 1] + 1, copies, sorted.length > 1 ? 'Duplicate Slides' : 'Duplicate Slide');
  }

  /**
   * A copy of slide i after it, with its own drawing and animations (and keyframes), slide i
   * hidden from the show: Auto-Animate Steps on a copy, so a canvas slide's own route is kept.
   * One undo step, which shows slide i again.
   */
  copyHidingOriginal(i: number, contents: Contents, motion: Pick<Motion, 'anims' | 'canvas'>, label: string): void {
    const s = this.slides[i];
    if (!s) return;
    const copy = this.makeSlide(s.layout, contents, s.notes, { ...copyMotion(s), hidden: false, ...motion });
    copy.doc.firstLabels = this.docOf(i).firstRead();
    const wasHidden = !!s.hidden;
    const put = (v: boolean) => { if (v) s.hidden = true; else delete s.hidden; this.looks++; };
    this.insert(i + 1, [copy], label, undefined, undefined, { redo: () => put(true), undo: () => put(wasHidden) });
  }

  /** Delete slides (the current one by default). The last slide can't be deleted. */
  remove(indices: number[] = [this.index]): boolean {
    const sorted = [...new Set(indices)].filter((i) => i >= 0 && i < this.slides.length).sort((a, b) => a - b);
    if (!sorted.length || sorted.length >= this.slides.length) return false;
    const before = this.slides.slice();
    const beforeIndex = this.index;
    const gone = new Set(sorted.map((i) => this.slides[i]));
    const after = before.filter((s) => !gone.has(s));
    const afterIndex = Math.min(sorted[0], after.length - 1);
    // (with the references numbered through the presentation, the slides after the gap have new numbers)
    const doIt = () => { this.detachKeep(() => { this.slides = after.slice(); }); this.refreshCites(); this.goFresh(afterIndex); };
    const undoIt = () => { this.detachKeep(() => { this.slides = before.slice(); }); this.refreshCites(); this.goFresh(beforeIndex); };
    doIt();
    this.record(sorted.length > 1 ? 'Delete Slides' : 'Delete Slide', undoIt, doIt);
    return true;
  }

  /**
   * Move slides so the first of them ends up at position `to` (counted in the list without them).
   * In a deck with sections they join the section of the slide before them, or `section` when
   * given (dropped on a section's heading: `to` is then where that section starts).
   */
  move(indices: number[], to: number, section?: number): void {
    const sorted = [...new Set(indices)].filter((i) => i >= 0 && i < this.slides.length).sort((a, b) => a - b);
    if (!sorted.length) return;
    const before = this.slides.slice();
    const moving = sorted.map((i) => before[i]);
    const rest = before.filter((s) => !moving.includes(s));
    to = Math.max(0, Math.min(rest.length, to));
    const secsBefore = moving.map((s) => s.section);
    let target: number | undefined;
    if (this.sections.length) target = section ?? rest[to - 1]?.section ?? rest[to]?.section ?? this.sections[0].id;
    const secsAfter = moving.map(() => target);
    const after = this.inSectionOrder([...rest.slice(0, to), ...moving, ...rest.slice(to)], new Map(moving.map((s) => [s, target])));
    if (after.every((s, i) => s === before[i]) && secsBefore.every((x, k) => x === secsAfter[k])) return;
    const cur = this.current!;
    const put = (list: Slide[], secs: (number | undefined)[]) => {
      this.detachKeep(() => {
        this.slides = list.slice();
        moving.forEach((s, k) => { if (secs[k] === undefined) delete s.section; else s.section = secs[k]; });
      });
      this.goFresh(list.indexOf(cur));
      this.refreshCites();
    };
    put(after, secsAfter);
    this.record(moving.length > 1 ? 'Move Slides' : 'Move Slide', () => put(before, secsBefore), () => put(after, secsAfter));
  }

  /** The slides with those in `secs` given new sections, ordered by section (keeping their order within each). */
  private inSectionOrder(list: Slide[], secs = new Map<Slide, number | undefined>()): Slide[] {
    if (!this.sections.length) return list;
    const rank = new Map(this.sections.map((x, i) => [x.id, i]));
    const of = (s: Slide) => rank.get((secs.has(s) ? secs.get(s) : s.section) ?? -1) ?? 0;
    return list.map((s, i) => ({ s, i })).sort((a, b) => of(a.s) - of(b.s) || a.i - b.i).map((x) => x.s);
  }

  // ---------------------------------------------------------------- sections

  /** Each section with where its slides start and how many it has, in order. */
  sectionSpans(): { section: Section; start: number; count: number }[] {
    let at = 0;
    return this.sections.map((section) => {
      const start = at;
      while (at < this.slides.length && this.slides[at].section === section.id) at++;
      return { section, start, count: at - start };
    });
  }

  /** The section slide i is in (null in a deck without sections). */
  sectionOf(i: number): Section | null {
    const id = this.slides[i]?.section;
    return this.sections.find((x) => x.id === id) ?? null;
  }

  /** The sections as saved in a file (undefined when there are none). */
  sectionCounts(): SectionCount[] | undefined {
    return this.sections.length ? this.sectionSpans().map((x) => ({ name: x.section.name, count: x.count })) : undefined;
  }

  /** Change the slides' sections (and order) as one step of the history; `fn` works on copies it is given. */
  private sectionEdit(label: string, fn: (secs: Section[], of: Map<Slide, number | undefined>) => Slide[] | void): void {
    type State = { sections: Section[]; slides: Slide[]; of: (number | undefined)[]; folded: number[] };
    const snap = (): State => ({ sections: this.sections.map((x) => ({ ...x })), slides: this.slides.slice(), of: this.slides.map((s) => s.section), folded: [...this.folded] });
    const before = snap();
    const secs = this.sections.map((x) => ({ ...x }));
    const of = new Map(this.slides.map((s) => [s, s.section]));
    const list = fn(secs, of) ?? this.slides.slice();
    const rank = new Map(secs.map((x, i) => [x.id, i]));
    const ordered = secs.length ? list.map((s, i) => ({ s, i })).sort((a, b) => (rank.get(of.get(a.s) ?? -1) ?? 0) - (rank.get(of.get(b.s) ?? -1) ?? 0) || a.i - b.i).map((x) => x.s) : list;
    const after: State = { sections: secs, slides: ordered, of: ordered.map((s) => (secs.length ? of.get(s) : undefined)), folded: [...this.folded].filter((id) => secs.some((x) => x.id === id)) };
    const same = JSON.stringify(before.sections) === JSON.stringify(after.sections) && before.slides.every((s, i) => s === after.slides[i]) && before.slides.length === after.slides.length && before.of.every((x, i) => x === after.of[i]);
    if (same) return;
    const cur = this.current!;
    const put = (st: State) => {
      this.detachKeep(() => {
        this.sections = st.sections.map((x) => ({ ...x }));
        this.slides = st.slides.slice();
        this.slides.forEach((s, k) => { if (st.of[k] === undefined) delete s.section; else s.section = st.of[k]; });
        this.folded = new Set(st.folded);
      });
      this.refreshCites();
      // (the slide being edited went with its section: the slide now where the first one deleted was)
      const at = this.slides.indexOf(cur);
      this.goFresh(at >= 0 ? at : before.slides.findIndex((s) => !st.slides.includes(s)));
    };
    put(after);
    this.record(label, () => put(before), () => put(after));
  }

  /**
   * Add Section: a new section from slide `at` (the one being edited by default) to the end of
   * the section it is in. In a deck without sections, the slides before it go in a Default
   * Section, as in PowerPoint. Returns the new section's id.
   */
  addSection(at = this.index, name = 'Untitled Section'): number {
    at = Math.max(0, Math.min(this.slides.length - 1, at));
    const id = this.nextSectionId++;
    this.sectionEdit('Add Section', (secs, of) => {
      const sec = { id, name };
      if (!secs.length) {
        if (at > 0) {
          const first = { id: this.nextSectionId++, name: 'Default Section' };
          secs.push(first);
          for (const s of this.slides.slice(0, at)) of.set(s, first.id);
        }
        secs.push(sec);
        for (const s of this.slides.slice(at)) of.set(s, id);
        return;
      }
      const old = of.get(this.slides[at]);
      const k = secs.findIndex((x) => x.id === old);
      secs.splice(k + 1, 0, sec);
      for (let i = at; i < this.slides.length && of.get(this.slides[i]) === old; i++) of.set(this.slides[i], id);
      // a Default Section left with no slides goes (it was only there to hold the slides before the first section)
      if (secs[k]?.name === 'Default Section' && !this.slides.some((s) => of.get(s) === old)) secs.splice(k, 1);
    });
    return id;
  }

  renameSection(id: number, name: string): void {
    name = name.trim() || 'Untitled Section';
    this.sectionEdit('Rename Section', (secs) => { const x = secs.find((y) => y.id === id); if (x) x.name = name; });
  }

  /**
   * Remove Section: its slides join the section before it (the one after, for the first), or,
   * with `slides`, are deleted too. Removing the last section leaves a deck without sections.
   * False when that would delete every slide.
   */
  removeSection(id: number, slides = false): boolean {
    const span = this.sectionSpans().find((x) => x.section.id === id);
    if (!span) return false;
    if (slides && span.count >= this.slides.length) return false;
    this.sectionEdit(slides ? 'Remove Section and Slides' : 'Remove Section', (secs, of) => {
      const k = secs.findIndex((x) => x.id === id);
      secs.splice(k, 1);
      const into = secs[k - 1] ?? secs[k];
      const mine = this.slides.filter((s) => of.get(s) === id);
      if (slides) return this.slides.filter((s) => !mine.includes(s));
      for (const s of mine) of.set(s, into?.id);
      return undefined;
    });
    return true;
  }

  removeAllSections(): void {
    this.sectionEdit('Remove All Sections', (secs, of) => { secs.length = 0; for (const s of this.slides) of.set(s, undefined); });
  }

  /** Move a section, with all its slides, up or down past its neighbours (or to place `to` among the sections). */
  moveSection(id: number, to: number): void {
    this.sectionEdit('Move Section', (secs) => {
      const k = secs.findIndex((x) => x.id === id);
      if (k < 0) return;
      const [x] = secs.splice(k, 1);
      secs.splice(Math.max(0, Math.min(secs.length, to)), 0, x);
    });
  }

  /** Fold a section in the slide list and Slide Sorter (or open it again). Not part of the history. */
  fold(id: number, on: boolean): void {
    if (on === this.folded.has(id)) return;
    if (on) this.folded.add(id); else this.folded.delete(id);
    this.looks++;
    this.onChange();
  }

  /** Collapse All or Expand All. */
  foldAll(on: boolean): void {
    this.folded = new Set(on ? this.sections.map((x) => x.id) : []);
    this.looks++;
    this.onChange();
  }

  /** Change the layout of slides (the current one by default): their placeholders move to the new layout's places. One undo step. */
  setLayout(layout: LayoutId, at: number | number[] = this.index): void {
    const indices = [...new Set(typeof at === 'number' ? [at] : at)].filter((i) => this.slides[i] && this.slides[i].layout !== layout).sort((a, b) => a - b);
    if (!indices.length) return;
    const slides = indices.map((i) => this.slides[i]);
    const old = slides.map((s) => s.layout);
    const put = (lays: LayoutId[]) => slides.forEach((s, k) => { s.layout = lays[k]; this.styleDoc(this.docOf(this.slides.indexOf(s)), lays[k], s.background); });
    this.contentEdit('Change Layout', indices, () => {
      put(old.map(() => layout));
      slides.forEach((s, k) => {
        const d = this.docOf(indices[k]);
        d.bulk(() => {
          this.fitPlaceholders(d, layout, this.master, { master: this.master, layout: old[k] });
          // a slide with its own copies of the layout items gets the new layout's instead
          if (s.ownItems) { dropItems(d, this.master, old[k], false); copyItems(d, this.master, layout, false); }
        });
      });
    }, () => put(old), () => put(old.map(() => layout)));
  }

  /**
   * Put a slide's placeholders in its layout's places: placeholders the layout has keep their
   * text and move there; missing ones are added empty; ones it doesn't have are removed when
   * empty and otherwise kept where they are (so no text is lost).
   */
  private fitPlaceholders(d: Doc, layout: LayoutId, master = this.master, was?: { master: Master; layout: LayoutId }): void {
    const styles = textStyles(master, layout);
    const frames = layoutFrames(layout, this.size, master);
    const oldStyles = was ? textStyles(was.master, was.layout) : styles;
    const have = byBox([...d.captions.values()].filter((c) => c.ph), oldStyles);
    const used = new Set<Caption>();
    // Another layout's boxes are filled in its own order, as PowerPoint fills them. The same layout's
    // (a new slide size, a box moved on it) are matched with the slide's by where they stood: a file's
    // order needn't be the reading order (Content with Caption lists its content, on the right, first).
    const stood = was?.layout === layout ? layoutFrames(layout, this.size, was.master) : frames;
    const places = stood.length === frames.length && stood.every((f, k) => f.ph === frames[k].ph) ? stood : frames;
    let order = frames.map((_, k) => k);
    if (!was || was.layout === layout) order = inReadingOrder(order, (k) => places[k]);
    const filled = new Map<number, Caption>();
    for (const k of order) {
      const ph = frames[k].ph;
      // the same kind of placeholder, in reading order (two text boxes: left, then right)
      const c = have.find((x) => x.ph === ph && !used.has(x))
        ?? (ph === 'subtitle' || ph === 'body' ? have.find((x) => (x.ph === 'subtitle' || x.ph === 'body') && !used.has(x)) : undefined);
      if (c) { filled.set(k, c); used.add(c); }
    }
    // (its own margins and alignment in its box stay, where the slide gave it any)
    const texts = was ? layoutFrames(was.layout, this.size, was.master) : [];
    for (const [k, f] of frames.entries()) {
      const c = filled.get(k);
      const own = c && was ? boxTextOf(c) : undefined;
      // (its text runs as the new layout has it, or, where the slide gave it a direction of its own, as it did)
      const vert = c ? wayIn(c, f.vert) : f.vert;
      const fields = { ...(c?.dir ? { rot: undefined, dir: undefined } : {}), ...frameFields({ ...f, vert, ...(own && !texts.some((x) => x.ph === c!.ph && sameData(x.text, own)) ? { text: own } : {}) }, styles) };
      if (c) {
        if (c.ph !== f.ph && isEmptyText(c)) { d.updateCaption(c.id, { ...fields, ...startFields(master, layout, f.ph) }); continue; }
        // its paragraphs follow the layout's look where they had the old one's
        const look = was ? refitParas(c, phFmt(was.master, was.layout, c.ph!), phFmt(master, layout, f.ph)) : {};
        d.updateCaption(c.id, { ...fields, ...look });
      } else d.addCaption({ ...fields, runs: [], ...startFields(master, layout, f.ph) });
    }
    for (const c of have) if (!used.has(c) && isEmptyText(c)) d.removeCaption(c.id);
    // (a filled title the layout has no place for goes on the template's band, in whose color it can be read)
    if (titleOnBand(master) && !frames.some((f) => f.ph === 'title')) this.titlesOnBand(d, layout, master);
  }

  /**
   * A slide's placeholders after its master or layout changed: those standing where their layout
   * had them go where it has them now, the rest (moved or resized on the slide) stay where they
   * are; bullets and spacing that were the old look's take the new one's. A layout with other
   * placeholders than it had is filled afresh.
   */
  private followMaster(d: Doc, layout: LayoutId, master: Master, was: Master): void {
    const from = layoutFrames(layout, this.size, was), to = layoutFrames(layout, this.size, master);
    if (from.length !== to.length || from.some((f, i) => f.ph !== to[i].ph)) { this.fitPlaceholders(d, layout, master, { master: was, layout }); return; }
    const old = textStyles(was, layout), now = textStyles(master, layout);
    const used = new Set<number>();
    for (const c of [...d.captions.values()]) {
      if (!c.ph) continue;
      const k = from.findIndex((f, i) => !used.has(i) && f.ph === c.ph && inFrame(c, f, old[c.ph!]));
      const patch: Partial<Caption> = refitParas(c, phFmt(was, layout, c.ph), phFmt(master, layout, c.ph));
      if (k >= 0) {
        used.add(k);
        const f = to[k];
        Object.assign(patch, straight(c, f.vert), frameFields(frameFor(c, from[k], f), now));
        // (a box that hasn't moved: the text exactly where it was)
        if (sameData({ ...f, justify: '' }, { ...from[k], justify: '' }) && old[c.ph].size === now[c.ph].size) { delete patch.x; delete patch.y; delete patch.wrap; delete patch.boxH; delete patch.inBox; }
      } else if (!c.inBox) Object.assign(patch, lowered(c, ASCENT * ((now[c.ph].size ?? 18) - (old[c.ph].size ?? 18))));
      const next = newFields(c, patch);
      if (Object.keys(next).length) d.updateCaption(c.id, next);
    }
    if (titleOnBand(was) !== titleOnBand(master)) this.titlesOnBand(d, layout, master);
  }

  /**
   * A slide's title after a design template with a band behind titles came or went: on the band
   * (moved there when it stood anywhere else, as its color can't be read off the band) and made
   * smaller when it is too long for it; back at its own size without one. A title that runs down or
   * up stays so: the band is behind the layout's title box, whichever way its text runs.
   */
  private titlesOnBand(d: Doc, layout: LayoutId, m: Master): void {
    const on = titleOnBand(m);
    // (on a layout with no title, Blank, the band is where Title and Content has its own title: decorShapes)
    const f = layoutFrames(layout, this.size, m).find((x) => x.ph === 'title') ?? { ...boxFrame(builtinLayout('title-content').boxes[0], this.size), shrink: on, ...(on ? { text: NO_MARGINS } : {}) };
    const band = decorShapes(this.size, m, layout)[0];
    const styles = textStyles(m, layout);
    let first = true;
    for (const c of [...d.captions.values()]) {
      if (c.ph !== 'title') continue;
      if (!on) {
        const r = placeholderRect(c, styles.title), own = !sameData(boxTextOf(c), NO_MARGINS);
        if (c.fit) d.updateCaption(c.id, { fit: undefined, ...(own ? {} : { inBox: undefined, ...lowered(c, r.y1 + ASCENT * (styles.title.size ?? 18) - c.y) }) });
        continue;
      }
      if (!first || band?.kind !== 'rect') continue;
      first = false;
      const r = turnedRect(c, styles.title);
      const there = (c.rot ?? 0) === quarterOf(c.dir) && c.boxH !== undefined && r.y1 >= band.y1 - 1 && r.y2 <= band.y2 + 1;
      d.updateCaption(c.id, there ? { fit: 'shrink', inBox: c.inBox ?? { ...NO_MARGINS, dy: c.y - placeholderRect(c, styles.title).y1 } } : { rot: undefined, dir: undefined, ...frameFields({ ...f, justify: c.justify, vert: c.dir === dirOf(f.vert) ? f.vert : c.dir }, styles) });
    }
  }

  /**
   * The slide master's layouts changed (renamed, placeholders moved, added or deleted): slides
   * with a changed layout have their placeholders moved to its places, and slides whose layout
   * was deleted get Title and Content. One undo step.
   */
  setLayouts(layouts: LayoutDef[], label = 'Edit Slide Layouts'): void {
    this.applyMaster({ ...this.master, layouts }, label);
  }

  /**
   * A new master with its layouts (Close Master View): slides whose layout changed (its boxes,
   * its look, its title slide colors) or was deleted have their placeholders put in its places
   * and given its look where they had the old one; slides whose layout was deleted get Title and
   * Content. A new drawing style redraws the structures on every slide, or goes to them as `styles` says
   * (the styles picked in the view, in turn). One undo step.
   */
  applyMaster(next: Master, label = 'Edit Slide Master', styles: readonly StyleStep[] = []): void {
    const before = this.master;
    // built-in layouts left as they come are not kept as edits (however their fields were set in
    // order: one read back from Slide Master view's page is the same layout)
    const own = (next.layouts ?? []).filter((l) => !isBuiltinLayout(l.id) || !sameData(l, builtinLayout(l.id))).map(copyLayout);
    const after: Master = { ...next, layouts: own };
    if (!own.length) delete after.layouts;
    // (nor is the order a file's layouts were read in)
    if (!styles.length && sameData({ ...before, layouts: deckLayouts(before) }, { ...after, layouts: deckLayouts(after) })) return;
    const slides = this.slides.slice();
    const laysBefore = slides.map((s) => s.layout);
    const laysAfter = slides.map((s) => (hasLayout(after, s.layout) ? s.layout : 'title-content'));
    const look = (m: Master, l: LayoutId) => JSON.stringify([layoutDef(m, l).boxes, titleLook(m, l), titleOnBand(m), (['title', 'subtitle', 'body'] as const).map((ph) => phFmt(m, l, ph))]);
    const steps = styles.slice();
    if (!sameStyle(steps[steps.length - 1]?.style ?? before.drawing, after.drawing)) steps.push({ style: after.drawing, how: 'restyle' });
    const restyle = steps.length > 0;
    // layout items: unlocked deck-wide, every slide has its own copies (locked again, the copies go)
    const ownBefore = slides.map((s) => !!s.ownItems);
    const ownAfter = slides.map((_, i) => (after.itemsUnlocked ? ownBefore[i] || hasItems(after, laysAfter[i]) : before.itemsUnlocked ? false : ownBefore[i]));
    const itemsBefore = steps.reduce((m, st) => restyleItems({ ...m, drawing: { ...st.style } }, m.drawing, st.how), before);
    const refit = slides.map((_, i) => laysBefore[i] !== laysAfter[i] || look(before, laysBefore[i]) !== look(after, laysAfter[i]));
    const changed = slides.map((_, i) => i).filter((i) => restyle || refit[i] || ownBefore[i] !== ownAfter[i]);
    const use = (m: Master, lays: LayoutId[], own: boolean[]) => {
      this.master = m;
      slides.forEach((s, k) => { s.layout = lays[k]; if (own[k]) s.ownItems = true; else delete s.ownItems; });
      this.restyleAll();
    };
    this.contentEdit(label, changed, () => {
      use(after, laysAfter, ownAfter);
      for (const i of changed) {
        const d = this.docOf(i);
        d.bulk(() => {
          // (from the style the slide was drawn in, which `use` has already put the new one in place of)
          if (restyle) d.style = { ...before.drawing };
          for (const st of steps) applyStyle(d, st.style, st.how);
          if (refit[i] && laysBefore[i] === laysAfter[i]) this.followMaster(d, slides[i].layout, after, before);
          else if (refit[i]) this.fitPlaceholders(d, slides[i].layout, after, { master: before, layout: laysBefore[i] });
          if (ownAfter[i] && !ownBefore[i]) copyItems(d, after, laysAfter[i]);
          // (the slide's copies are in the new drawing style by now: so are the items they are matched with)
          else if (ownBefore[i] && !ownAfter[i]) dropItems(d, itemsBefore, laysBefore[i]);
        });
      }
    }, () => use(before, laysBefore, ownBefore), () => use(after, laysAfter, ownAfter));
  }

  /**
   * Change the drawings of some slides outside their own undo histories, as one step of the
   * deck's history (for changes that go with deck settings, such as a slide's layout).
   */
  private contentEdit(label: string, indices: number[], fn: () => void, undoDeck: () => void, redoDeck: () => void): void {
    const slides = indices.map((i) => this.slides[i]);
    const before = indices.map((i) => this.docOf(i).contents());
    const animsBefore = slides.map((s) => s?.anims);
    fn();
    const after = indices.map((i) => this.docOf(i).contents());
    // (animations of single paragraphs stay on their paragraphs, where `fn` changed the text and not the animations: Replace All)
    const moved = slides.map((s, k) => {
      const was = animsBefore[k];
      if (!was || s.anims !== was || !was.some((a) => a.target.para !== undefined)) return null;
      const runsOf = (c: Contents) => new Map(c.captions.map((x) => [x.id, x.runs]));
      const a = runsOf(before[k]), b = runsOf(after[k]);
      const now = followParas(was, (id) => textChange(a.get(id), b.get(id)));
      return now === was ? null : { was: copyAnims(was), now: copyAnims(now) };
    });
    const putMoved = (which: 'was' | 'now') => slides.forEach((s, k) => { const m = moved[k]; if (m) this.putAnims(s, m[which]); });
    putMoved('now');
    const put = (states: Contents[]) => {
      slides.forEach((s, k) => {
        const i = this.slides.indexOf(s);
        if (i >= 0) this.docOf(i).restoreContents(states[k]);
      });
      putMoved(states === before ? 'was' : 'now');
      this.onSwitch();
    };
    this.onSwitch();
    this.record(label, () => { undoDeck(); put(before); }, () => { redoDeck(); put(after); }, slides.length === 1 ? slides[0] : undefined, slides.length > 1 ? slides : undefined);
  }

  /** Change the master (fonts, colours, background, logo, numbers, drawing style). */
  setMaster(master: Master): void {
    const before = this.master, m = { ...master, drawing: keepAnswers(master.drawing, before.drawing) };
    const restyle = !sameStyle(before.drawing, m.drawing);
    if (this.view && !restyle) {
      // Slide Master view: the master's settings beside its pages (fonts and the rest of the text's look are on its page)
      const put = (x: Master) => { this.master = x; this.syncView(); this.onSwitch(); };
      put(m);
      this.record('Change Slide Master', () => put(before), () => put(m));
      return;
    }
    if (titleOnBand(before) !== titleOnBand(m) && sameStyle(before.drawing, m.drawing)) {
      // a template with a band behind its titles came or went: the titles go with it, in the same step
      const put = (x: Master) => { this.master = x; this.restyleAll(); };
      const on = this.slides.map((_, i) => i).filter((i) => !this.slides[i].canvas);
      this.contentEdit('Change Slide Master', on, () => {
        put(m);
        for (const i of on) { const d = this.docOf(i); d.bulk(() => this.titlesOnBand(d, this.slides[i].layout, m)); }
      }, () => put(before), () => put(m));
      return;
    }
    const apply = (x: Master) => {
      this.master = x;
      this.restyleAll();
      this.onSwitch();
    };
    if (!restyle) {
      apply(m);
      this.record('Change Slide Master', () => apply(before), () => apply(m));
      return;
    }
    // a new drawing style (Structures: bond length, fonts) redraws the structures already on the
    // slides in it, as File > Drawing Style does, in the same step (with those on the master and its
    // layouts; in Slide Master view those are on the pages)
    const after = this.view ? m : restyleItems(m, before.drawing, 'restyle');
    const use = (x: Master) => {
      this.master = x;
      this.restyleAll();
    };
    const all = this.slides.map((_, i) => i);
    const styles = this.styleHold({ style: m.drawing, how: 'restyle' });
    this.contentEdit('Change Slide Master', all, () => {
      for (const i of all) {
        const d = this.docOf(i);
        d.bulk(() => applyStyle(d, m.drawing, 'restyle'));
      }
      use(after);
      styles.put();
    }, () => { use(before); styles.back(); }, () => { use(after); styles.put(); });
  }

  /** In Slide Master view, a drawing style picked there put with those the deck's own slides get once it closes, and taken back (undo). */
  private styleHold(step: StyleStep): { put: () => void; back: () => void } {
    const v = this.view, before = v?.styles, after = [...(before ?? []), { style: { ...step.style }, how: step.how }];
    return { put: () => { if (v) v.styles = after; }, back: () => { if (v) v.styles = before; } };
  }

  /** Whether any slide has a structure on it (in Slide Master view, a slide of the deck's own or a page of the view). */
  hasStructures(): boolean {
    return this.slides.some((_, i) => this.docOf(i).atoms.size > 0) || !!this.view?.real.slides.some((s) => s.doc.atoms.size > 0);
  }

  /**
   * Draw structures on every slide in another style (File > Drawing Style). 'restyle' redraws
   * what is there in it; 'new-only' keeps what is there looking as it does. One undo step.
   */
  setDrawingStyle(picked: DocStyle, how: RestyleHow): void {
    const before = this.master, next = keepAnswers(picked, before.drawing);
    // (the structures on the master and its layouts too; in Slide Master view those are on the pages)
    const after = this.view ? { ...before, drawing: { ...next } } : restyleItems({ ...before, drawing: { ...next } }, before.drawing, how);
    const use = (m: Master) => {
      this.master = m;
      this.restyleAll();
    };
    // (in Slide Master view the slides here are its pages: the deck's own get the style when it closes)
    // (the style they are in already, picked first: nothing to give them)
    const styles = this.view && !this.view.styles && sameStyle(next, before.drawing) ? { put: () => {}, back: () => {} } : this.styleHold({ style: next, how });
    const all = this.slides.map((_, i) => i);
    this.contentEdit('Change Drawing Style', all, () => {
      for (const i of all) {
        const d = this.docOf(i);
        d.bulk(() => applyStyle(d, next, how));
      }
      use(after);
      styles.put();
    }, () => { use(before); styles.back(); }, () => { use(after); styles.put(); });
  }

  /** The deck's own answers when a structure is pasted (Settings, or "don't ask again" in the window that asks), as one step. */
  setPasteAnswers(own: PasteAnswers | undefined): void {
    this.setOwn(ANSWERS_STEP, { pasteAnswers: own });
  }

  /** What is kept of the person's choices about the deck's warnings, as one step. */
  setWarningChoices(own: FileChoices, label: string): void {
    this.setOwn(label, own);
  }

  private setOwn(label: string, own: Pick<DocStyle, 'pasteAnswers' | keyof FileChoices>): void {
    const put = (drawing: DocStyle) => { this.master = { ...this.master, drawing }; };
    const before = this.master.drawing, after = keepAnswers(before, { ...before, ...own });
    put(after);
    this.record(label, () => put(before), () => put(after));
  }

  /** Start a new deck with this master (your template for new decks). Not undoable. */
  useMaster(m: Master): void {
    const band = titleOnBand(this.master) !== titleOnBand(m);
    // (the template's own paste answers are that file's, not this one's)
    this.master = { ...m, drawing: keepAnswers(m.drawing, this.master.drawing) };
    this.restyleAll();
    if (band) this.slides.forEach((s, i) => { if (!s.canvas) this.titlesOnBand(this.docOf(i), s.layout, m); });
  }

  /**
   * Start a new deck as these slides (a starter deck picked in New's template window), their
   * placeholders filled in frame order; a body's lines are bullets. Not undoable: the deck starts here.
   */
  startWith(pages: { layout: LayoutId; text: string[]; notes?: string }[]): void {
    if (!pages.length) return;
    const slides: Slide[] = pages.map((p) => {
      const d = new Doc();
      this.styleDoc(d, p.layout);
      const styles = textStyles(this.master, p.layout);
      d.bulk(() => {
        layoutFrames(p.layout, this.size, this.master).forEach((f, i) => {
          const t = p.text[i] ?? '';
          const start = startFields(this.master, p.layout, f.ph);
          const paras = t && start.paras ? t.split('\n').map(() => ({ ...start.paras![0] })) : start.paras;
          d.addCaption(putInBox({ ...frameFields(f, styles), runs: t ? [{ text: t }] : [], ...start, paras }, styles[f.ph], this.master.drawing.captionSize));
        });
      });
      return { id: this.nextSlideId++, layout: p.layout, doc: d, notes: p.notes ?? '' };
    });
    const was = this.attached;
    this.load(slides, this.size, this.master, undefined, this.settings);
    if (was) this.attach();
    this.onSwitch();
    this.onChange();
  }

  /** Start a new deck in a style (your default for new slides or designs). Not undoable. */
  useDrawingStyle(st: DocStyle): void {
    this.master = { ...this.master, drawing: { ...st } };
    this.restyleAll();
  }

  /**
   * Change the slide size. What is on the slides stays centred, as it is ('centre'), or grows or
   * shrinks with the slide: as big as fits ('fit', PowerPoint's Ensure Fit) or as big as the
   * slide allows ('max', Maximize). Placeholders move to their layout's places.
   */
  setSize(size: SlideSize, how: SizeFit = 'centre'): void {
    if (size.w === this.size.w && size.h === this.size.h) return;
    if (this.view) {
      // Slide Master view closes first (its changes go to the slides as a step of their own), then
      // the slides are resized; the two are one step, as one command
      const from = this.view.real.undo.length;
      this.closeMasterView();
      this.setSize(size, how);
      this.joinSince(from, 'Change Slide Size');
      return;
    }
    const old = { ...this.size };
    const k = how === 'centre' ? 1 : how === 'fit' ? Math.min(size.w / old.w, size.h / old.h) : Math.max(size.w / old.w, size.h / old.h);
    const all = this.slides.map((_, i) => i);
    // canvas slides' keyframes go where the drawing under them goes
    const canvases = this.slides.filter((s) => s.canvas);
    const keysBefore = canvases.map((s) => copyCanvas(s.canvas!));
    const keysAfter = keysBefore.map((c) => ({ ...c, keys: c.keys.map((x) => scaleKeyframe(x, old, size, k)) }));
    const putKeys = (cs: CanvasData[]) => canvases.forEach((s, j) => { s.canvas = copyCanvas(cs[j]); });
    // comments stay beside what they are about, and motion paths end where they did among the slides' things
    const slides = this.slides.slice();
    type Marks = { comments?: PinnedComment[]; anims?: Anim[] }[];
    const marksBefore: Marks = slides.map((s) => ({ comments: s.comments, anims: s.anims }));
    const marksAfter: Marks = slides.map((s) => ({ comments: s.comments && scaleComments(s.comments, old, size, k), anims: s.anims && scaleAnims(s.anims, old, size, k) }));
    const putMarks = (ms: Marks) => slides.forEach((s, j) => {
      const { comments, anims } = copyMotion(ms[j]);
      if (comments) s.comments = comments; else delete s.comments;
      if (anims) s.anims = anims; else delete s.anims;
    });
    // what the master and its layouts draw (their items) and the guides go where the slides' own things go (F193)
    const masterBefore = this.master;
    const masterAfter = editItems(masterBefore, masterBefore.drawing, (t) => scaleContents(t, old, size, k));
    const viewBefore = this.settings.view;
    const mapX = (x: number) => size.w / 2 + (x - old.w / 2) * k, mapY = (y: number) => size.h / 2 + (y - old.h / 2) * k;
    const viewAfter = viewBefore ? { ...viewBefore, guides: { x: viewBefore.guides.x.map(mapX), y: viewBefore.guides.y.map(mapY) } } : undefined;
    const putView = (v: typeof viewBefore) => { if (v) this.settings.view = v; else delete this.settings.view; };
    this.contentEdit('Change Slide Size', all, () => {
      putKeys(keysAfter);
      putMarks(marksAfter);
      this.master = masterAfter;
      putView(viewAfter);
      this.size = { ...size };
      for (const i of all) {
        const d = this.docOf(i);
        d.bulk(() => {
          scaleContents(d, old, size, k);
          this.fitPlaceholders(d, this.slides[i].layout, this.master, { master: masterBefore, layout: this.slides[i].layout });
        });
      }
    }, () => { this.size = old; this.master = masterBefore; putView(viewBefore); putKeys(keysBefore); putMarks(marksBefore); }, () => { this.size = { ...size }; this.master = masterAfter; putView(viewAfter); putKeys(keysAfter); putMarks(marksAfter); });
  }

  /**
   * Give some slides (the current one by default) their own background, or none (the master's
   * again), and show or hide the master's shapes and logo on them. One undo step.
   */
  setBackground(bg: Background | undefined, indices: number[] = [this.index], hideGraphics?: boolean): void {
    const slides = [...new Set(indices)].map((i) => this.slides[i]).filter(Boolean);
    if (!slides.length) return;
    type Look = { background?: Background; hideGraphics?: boolean };
    const before: Look[] = slides.map((s) => ({ background: s.background, hideGraphics: s.hideGraphics }));
    const after: Look[] = slides.map((s) => ({ background: bg ? copyBackground(bg) : undefined, hideGraphics: hideGraphics ?? s.hideGraphics }));
    if (before.every((b, k) => sameBackground(b.background, after[k].background) && !!b.hideGraphics === !!after[k].hideGraphics)) return;
    const put = (looks: Look[]) => {
      slides.forEach((s, k) => {
        if (looks[k].background) s.background = looks[k].background; else delete s.background;
        if (looks[k].hideGraphics) s.hideGraphics = true; else delete s.hideGraphics;
      });
      this.looks++;
      this.restyleAll();
      this.onSwitch();
    };
    put(after);
    this.record(bg ? 'Format Background' : 'Reset Background', () => put(before), () => put(after), ...changedOf(slides, (k) => !(sameBackground(before[k].background, after[k].background) && !!before[k].hideGraphics === !!after[k].hideGraphics)));
  }

  /**
   * Format Background > Apply to All: every slide (title slides too) has this background, from
   * the master; no slide keeps one of its own. One undo step.
   */
  setAllBackgrounds(bg: Background, hideGraphics?: boolean): void {
    const plain = isPlain(bg);
    const colour = backgroundColour(bg);
    const m = this.master;
    const master: Master = { ...m, background: plain ? bg.color : colour, fill: plain ? undefined : copyBackground(bg) };
    if (!master.fill) delete master.fill;
    if (m.titleSlide) {
      master.titleSlide = { ...m.titleSlide, background: plain ? bg.color : colour, fill: plain ? undefined : copyBackground(bg) };
      if (!master.titleSlide.fill) delete master.titleSlide.fill;
    }
    type Look = { background?: Background; hideGraphics?: boolean };
    const beforeMaster = m;
    const before: Look[] = this.slides.map((s) => ({ background: s.background, hideGraphics: s.hideGraphics }));
    const after: Look[] = this.slides.map((s) => ({ hideGraphics: hideGraphics ?? s.hideGraphics }));
    const slides = this.slides.slice();
    const put = (mm: Master, looks: Look[]) => {
      this.master = mm;
      slides.forEach((s, k) => {
        if (looks[k].background) s.background = looks[k].background; else delete s.background;
        if (looks[k].hideGraphics) s.hideGraphics = true; else delete s.hideGraphics;
      });
      this.looks++;
      this.restyleAll();
      this.onSwitch();
    };
    put(master, after);
    this.record('Apply Background to All', () => put(beforeMaster, before), () => put(master, after));
  }

  /**
   * Hide Slide: hide some slides (the current one by default) from the slide show, or show them
   * again. They stay in the deck and in saved files. One undo step.
   */
  setHidden(hidden: boolean, indices: number[] = [this.index]): void {
    const slides = [...new Set(indices)].map((i) => this.slides[i]).filter((s) => s && !!s.hidden !== hidden);
    if (!slides.length) return;
    const put = (v: boolean) => {
      for (const s of slides) { if (v) s.hidden = true; else delete s.hidden; }
      this.looks++;
      this.onChange();
    };
    put(hidden);
    this.record(hidden ? 'Hide Slide' : 'Show Slide', () => put(!hidden), () => put(hidden), slides.length === 1 ? slides[0] : undefined, slides.length > 1 ? slides : undefined);
  }

  /** The next slide the show plays after slide i (hidden slides are skipped), or -1 at the end. */
  shownAfter(i: number): number {
    for (let j = i + 1; j < this.slides.length; j++) if (!this.slides[j].hidden) return j;
    return -1;
  }

  /** The slide the show went through before slide i, or -1 at the start. */
  shownBefore(i: number): number {
    for (let j = Math.min(i, this.slides.length) - 1; j >= 0; j--) if (!this.slides[j].hidden) return j;
    return -1;
  }

  /** Where the show starts: the first slide that isn't hidden (the first slide when all are). */
  firstShown(): number {
    return Math.max(0, this.shownAfter(-1));
  }

  /** `n` slide numbers no slide has had or will be given otherwise (see SlideSource.ids). */
  reserveSlideIds(n: number): number[] {
    return Array.from({ length: Math.max(0, n) }, () => this.nextSlideId++);
  }

  /** Copies of some slides (the current one by default), with this deck's size and master, for pasting into a deck. */
  copySlides(indices: number[] = [this.index]): SlideSource {
    const sorted = [...new Set(indices)].filter((i) => i >= 0 && i < this.slides.length).sort((a, b) => a - b);
    // the references their lines show (a References slide's list: all of them) go with them
    const used = new Set(sorted.flatMap((i) => (this.slides[i].refList ? (this.settings.refs?.list ?? []).map((r) => r.id) : this.slides[i].refs ?? [])));
    const refs = (this.settings.refs?.list ?? []).filter((r) => used.has(r.id));
    return {
      size: { ...this.size },
      master: structuredClone(this.master),
      origin: this.uid,
      ...(refs.length ? { refs: structuredClone(refs) } : {}),
      slides: sorted.map((i) => {
        const s = this.slides[i];
        const first = this.docOf(i).firstRead();
        return { layout: s.layout, contents: structuredClone(this.docOf(i).contents()), notes: s.notes, motion: copyMotion(s), id: s.id, ...(first ? { first: [...first] } : {}) };
      }),
    };
  }

  /**
   * Put copies of slides from a deck (this one or another) after slide `after` (the current
   * one by default), and edit the first of them. They take this deck's master, as PowerPoint's
   * Use Destination Theme, unless `keep` (Keep Source Formatting): then each keeps its background
   * and the fonts, sizes and colours of its titles and text. Structures drawn in another style
   * are redrawn in this deck's, or keep their look with `keep`. Slides made for another size stay
   * centred on the slide. One undo step.
   */
  pasteSlides(from: SlideSource, keep = false, after = this.index): number {
    if (!from.slides.length) return 0;
    const { slides, master } = this.adopt(from, keep);
    const at = Math.max(0, Math.min(this.slides.length, after + 1));
    this.insert(at, slides, slides.length > 1 ? 'Paste Slides' : 'Paste Slide', master, slides.length === 1 ? this.wholeList(from, slides[0], undefined, this.adoptRefs(from, slides)) : this.adoptRefs(from, slides).refs);
    return slides.length;
  }

  /**
   * Put a copy of a slide from another deck in place of slide i (Compare's Accept on a changed
   * slide), as pasteSlides would make it, keeping slide i's section. One undo step.
   */
  replaceSlide(i: number, from: SlideSource, label = 'Accept Change'): boolean {
    const old = this.slides[i];
    if (!old || from.slides.length !== 1) return false;
    const { slides: [made], master } = this.adopt(from, false);
    // it keeps the old slide's number: custom shows and links to the slide name it by that (F855)
    // (and a link in it to itself follows)
    const was = made.id;
    made.id = old.id;
    made.doc.bulk(() => relinkSlides(made.doc, (link) => (slideOfLink(link) === was ? `#slide=${old.id}` : link)));
    if (old.section !== undefined) made.section = old.section;
    const beforeMaster = this.master;
    const beforeIndex = this.index;
    // the references the slide shows come with it (as when it is pasted), and its lines point at this deck's
    const refs = this.wholeList(from, made, old, this.adoptRefs(from, [made]));
    const beforeRefs = this.settings.refs;
    const useRefs = (r: DeckRefs | undefined) => { if (refs) { if (r) this.settings.refs = r; else delete this.settings.refs; } };
    const useMaster = (m: Master) => { if (this.master !== m) { this.master = m; this.restyleAll(); } };
    const put = (s: Slide, m: Master, go: number, r: DeckRefs | undefined) => {
      this.detachKeep(() => { const k = this.slides.indexOf(s === made ? old : made); if (k >= 0) this.slides[k] = s; });
      useMaster(m);
      useRefs(r);
      this.refreshCites();
      // (the slide keeps its number, so nothing else tells the slide list that its picture is of another drawing now)
      this.looks++;
      this.goFresh(go);
    };
    const doIt = () => put(made, master ?? beforeMaster, i, refs);
    const undoIt = () => put(old, beforeMaster, beforeIndex, beforeRefs);
    doIt();
    this.record(label, undoIt, doIt, made);
    return true;
  }

  /**
   * Links in these slides to slides numbered as `to`'s keys go to those of its values instead (a slide accepted
   * in Compare before the one its link means). One undo step of the deck's; false when no link changes.
   */
  relinkTo(slides: Slide[], to: ReadonlyMap<number, number>, label = 'Accept Change'): boolean {
    return this.changeLinks(slides, (s) => relinkSlides(s.doc, (link) => { const n = slideOfLink(link), k = n === null ? undefined : to.get(n); return k === undefined ? link : `#slide=${k}`; }), label);
  }

  /**
   * Links that slides accepted in Compare had in the other version (`from`: each slide's contents there) to slides that had
   * nothing here to go to, so that they were let go, put back now that there is one (`to`: the other version's number to this
   * deck's). Text typed over since is left as it is. One undo step of the deck's; false when no link comes back.
   */
  linksBack(from: ReadonlyMap<Slide, Contents>, to: ReadonlyMap<number, number>, label = 'Accept Change'): boolean {
    const here = (link: string | undefined): string | undefined => { const n = link === undefined ? null : slideOfLink(link), k = n === null ? undefined : to.get(n); return k === undefined ? undefined : `#slide=${k}`; };
    return this.changeLinks([...from.keys()], (s) => linksFrom(s.doc, from.get(s)!, here), label);
  }

  /** Change links in these slides (`change`, called inside a change of each slide's drawing), as one undo step of the deck's; false when none changes. */
  private changeLinks(slides: Slide[], change: (s: Slide) => void, label: string): boolean {
    type Links = Pick<Shape, 'link' | 'zoom' | 'text' | 'table'>;
    const linksOf = (s: Shape): Links => ({ link: s.link, zoom: s.zoom, text: s.text, table: s.table });
    // (the slide being edited put back in its own document first)
    const steps: { s: Slide; texts: { id: number; was: Caption['runs']; now: Caption['runs'] }[]; boxes: { id: number; was: Links; now: Links }[] }[] = [];
    this.detachKeep(() => { for (const s of slides) {
      const d = s.doc, captions = [...d.captions.values()].map((c) => ({ id: c.id, was: c.runs })), shapes = [...d.shapes.values()].map((x) => ({ id: x.id, was: linksOf(x) }));
      d.bulk(() => change(s));
      const texts = captions.flatMap((c) => { const now = d.captions.get(c.id)!.runs; return now === c.was ? [] : [{ ...c, now }]; });
      const boxes = shapes.flatMap((x) => { const now = linksOf(d.shapes.get(x.id)!); return (Object.keys(now) as (keyof Links)[]).every((k) => now[k] === x.was[k]) ? [] : [{ ...x, now }]; });
      if (texts.length || boxes.length) steps.push({ s, texts, boxes });
    } });
    if (!steps.length) return false;
    const put = (k: 'was' | 'now') => {
      this.detachKeep(() => { for (const { s, texts, boxes } of steps) s.doc.bulk(() => {
        for (const t of texts) if (s.doc.captions.has(t.id)) s.doc.updateCaption(t.id, { runs: t[k] });
        for (const b of boxes) if (s.doc.shapes.has(b.id)) s.doc.updateShape(b.id, b[k]);
      }); });
      this.looks++;
      this.goFresh(this.index);
    };
    this.looks++;
    this.record(label, () => put('was'), () => put('now'), steps[0].s);
    return true;
  }

  /** Slides made from copies out of a deck, for this one (and this deck's master with any layouts they bring). */
  private adopt(from: SlideSource, keep: boolean): { slides: Slide[]; master: Master | undefined } {
    const dx = (this.size.w - from.size.w) / 2, dy = (this.size.h - from.size.h) / 2;
    const resized = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6;
    const restyle = !sameStyle(from.master.drawing, this.master.drawing);
    // layouts made in the other deck's master come with its slides, as in PowerPoint
    // (what is drawn on them restyled and moved as the slides' own things are)
    const source = keep || !(restyle || resized) ? from.master : editItems(restyle ? restyleItems({ ...from.master, drawing: this.master.drawing }, from.master.drawing, 'restyle') : from.master, this.master.drawing, (t) => scaleContents(t, from.size, this.size, 1));
    const used = [...new Set(from.slides.map((c) => c.layout))].filter((id) => hasLayout(from.master, id));
    const missing = used.filter((id) => !hasLayout(this.master, id));
    const added = missing.map((id) => copyLayout(layoutDef(source, id)));
    // (a layout of its own with the id of another one here: each deck numbers its own u1, u2…, so the
    // same id can be another layout; it comes in under a new id, its slides with it)
    // (not from this deck itself: its slides follow its own layouts as they are now, edited in
    // Slide Master since the copy or not; and one pasted before, from the same deck or another, is
    // used again rather than added once more)
    const renamed = new Map<LayoutId, LayoutId>();
    const all = [...deckLayouts(this.master), ...added];
    const sameDeck = from.origin !== undefined && from.origin === this.uid;
    for (const id of used) {
      if (sameDeck || isBuiltinLayout(id) || missing.includes(id)) continue;
      const theirs = layoutDef(source, id);
      if (sameLayout(layoutDef(this.master, id), theirs)) continue;
      const twin = all.find((l) => !isBuiltinLayout(l.id) && sameLayout(l, theirs));
      if (twin) { renamed.set(id, twin.id); continue; }
      const def = { ...copyLayout(theirs), id: newLayoutId(all) };
      added.push(def);
      all.push(def);
      renamed.set(id, def.id);
    }
    const master: Master | undefined = added.length ? { ...this.master, layouts: [...(this.master.layouts ?? []).map(copyLayout), ...added] } : undefined;
    // (a PowerPoint template's artwork of an added layout comes with it, under its id here, when
    // this deck has the same template's art: the same size, theme and color map its colors go through)
    // (artwork left here under an added layout's id belongs to a layout deleted since, never to it)
    const ours = this.master.art, theirs = from.master.art;
    if (master && ours) {
      const same = !!theirs?.layouts && sameData(ours.size, theirs.size) && sameData(ours.theme ?? null, theirs.theme ?? null) && sameData(ours.clrMap ?? null, theirs.clrMap ?? null);
      const layers = { ...(ours.layouts ?? {}) };
      let copied = false;
      for (const def of added) {
        const src = [...renamed].find(([, to]) => to === def.id)?.[0] ?? def.id;
        const layer = same ? theirs!.layouts![src] : undefined;
        if (layer) { layers[def.id] = structuredClone(layer); copied = true; }
        else if (layers[def.id]) { delete layers[def.id]; copied = true; }
      }
      if (copied) master.art = { ...ours, layouts: layers };
    }
    const target = master ?? this.master;
    /** A pasted slide's layout here. */
    const here = (id: LayoutId): LayoutId => { const to = renamed.get(id) ?? id; return hasLayout(target, to) ? to : 'title-content'; };
    const slides = from.slides.map((c) => {
      const motion = copyMotion(c.motion);
      const d = new Doc();
      styleWith(d, from.master, c.layout, motion.background);
      d.restoreContents(c.contents);
      d.bulk(() => {
        if (keep) {
          // the look it had: its background, and its placeholders' text in the fonts and colours of its master
          if (!motion.background) {
            const bg = slideBackground(from.master, c.layout);
            if (!sameBackground(bg, slideBackground(target, here(c.layout)))) motion.background = copyBackground(bg);
          }
          const styles = textStyles(from.master, c.layout);
          // (its own look: a placeholder that runs down or up keeps its direction, as one whose own
          // slide gave it one does, rather than being straightened when this deck's master changes later)
          for (const cap of [...d.captions.values()]) if (cap.ph) d.updateCaption(cap.id, { runs: applyBase(cap.runs, styles[cap.ph]), ...(cap.dir && !cap.ownDir ? { ownDir: true } : {}) });
          // and its template's shapes (a band behind a white title, say) in place of this deck's
          // (with a PowerPoint template's artwork, and what is drawn on its master and layout, behind those)
          const theirs = masterGraphics(from.size, from.master, c.layout, 0), behind = behindSlide(from.size, from.master, c.layout, !!motion.ownItems);
          const ours = masterGraphics(this.size, target, here(c.layout), 0);
          if (!motion.hideGraphics && (JSON.stringify(theirs) !== JSON.stringify(ours) || (resized && behind.length) || !sameData(behind, behindSlide(this.size, target, here(c.layout), !!motion.ownItems)))) {
            motion.hideGraphics = true;
            const z = lowestZ(d.shapes.values()) - 1;
            for (const g of masterGraphics(from.size, from.master, c.layout, z)) d.addShape(g);
            copyContents(d, behind.map((b) => ({ ...b, shapes: b.shapes.map((x) => ({ ...x, locked: true })) })), z);
          }
        }
        if (restyle) applyStyle(d, this.master.drawing, keep ? 'new-only' : 'restyle');
        if (resized) scaleContents(d, from.size, this.size, 1, keep);
      });
      // (so do its comments and motion paths, as Slide Size moves them)
      if (resized && motion.comments) motion.comments = scaleComments(motion.comments, from.size, this.size, 1);
      if (resized && motion.anims) motion.anims = scaleAnims(motion.anims, from.size, this.size, 1);
      // (a canvas slide's camera goes where the drawing under it went, as Slide Size moves it)
      if (resized && motion.canvas) motion.canvas = { ...motion.canvas, keys: motion.canvas.keys.map((x) => scaleKeyframe(x, from.size, this.size, 1)) };
      const lay = here(c.layout);
      const made = this.makeSlide(lay, d.contents(), c.notes, motion, target);
      if (c.first) made.doc.firstLabels = new Map(c.first);
      const kept = c.id !== undefined ? from.ids?.get(c.id) : undefined;
      if (kept !== undefined && !this.slides.some((x) => x.id === kept)) made.id = kept;
      // (kept formatting: the placeholders stay where they were among the source's own shapes, a
      // white title on its band, say, rather than moving to this size's places off the band)
      if (!keep) {
        const was = { master: from.master, layout: c.layout };
        made.doc.bulk(() => {
          if (resized) this.fitPlaceholders(made.doc, lay, target, was);
          else followLayout(made.doc, this.size, was, { master: target, layout: lay });
          // (a title that comes onto a design template's band, or off one, as when the template is changed)
          if (titleOnBand(from.master) !== titleOnBand(target)) this.titlesOnBand(made.doc, lay, target);
        });
      }
      if (from.version && from.origin !== undefined) this.takenFrom.set(made, from.origin);
      return made;
    });
    // links to slides (#slide=id) name a slide by its number in the deck they came from: those go to the pasted copies, or stay as they were
    // when they still name the same slide in this deck, and are let go when they would name another slide here
    const copyOf = new Map<number, number>();
    from.slides.forEach((c, k) => { if (c.id !== undefined) copyOf.set(c.id, slides[k].id); });
    for (const made of slides) {
      made.doc.bulk(() => relinkSlides(made.doc, (link) => {
        const n = slideOfLink(link);
        if (n === null) return link;
        const here = this.slides.some((x) => x.id === n);
        if (sameDeck && here) return link;
        const copy = copyOf.get(n) ?? from.ids?.get(n) ?? from.links?.get(n);
        if (copy !== undefined) return `#slide=${copy}`;
        // (from another version of this presentation, a number none of its own slides has stays when a slide here has it;
        // one of its slides with no slide here to stand for it is let go)
        return sameDeck || (from.version && here && !from.theirs?.includes(n)) ? link : null;
      }));
    }
    return { slides, master };
  }

  /**
   * Header & Footer: the master's slide number, footer and date settings (Apply to All: no slide
   * keeps its own say), or (`indices`, Apply) the master's text and form of date with only those
   * slides showing what is ticked. One undo step.
   */
  setHeaderFooter(m: Master, show: { number: boolean; footer: boolean; date: boolean }, indices?: number[]): void {
    const beforeMaster = this.master;
    const slides = this.slides.slice();
    const before = slides.map((s) => (s.hf ? { ...s.hf } : undefined));
    const picked = indices ? new Set(indices.map((i) => this.slides[i]).filter(Boolean)) : null;
    // Apply: the footer text typed goes on the picked slides alone, as PowerPoint does; the master's
    // stays as it was for the rest (coordinators #234). Apply to All: the master's for every slide.
    // (so do the date's form and fixed text: #965)
    const master: Master = picked ? { ...m, footer: beforeMaster.footer, dateFormat: beforeMaster.dateFormat, dateFixed: beforeMaster.dateFixed } : { ...m, slideNumbers: show.number, dateOn: show.date, footerOff: show.footer ? undefined : true };
    if (!master.footerOff) delete master.footerOff;
    if (master.dateFormat === undefined) delete master.dateFormat;
    if (master.dateFixed === undefined) delete master.dateFixed;
    // Apply: the other slides go on showing what they showed, though the master's settings changed
    const shown = (mm: Master, s: Slide, hf?: SlideHF) => ({ number: showsNumber(mm, s.layout, hf), footer: showsFooter(mm, s.layout, hf), date: showsDate(mm, s.layout, hf) });
    const kept = (s: Slide, k: number): SlideHF | undefined => {
      const was = shown(beforeMaster, s, before[k]), now = shown(master, s, before[k]);
      // (only what would change is pinned; the rest still follows the master)
      let hf = before[k];
      for (const key of ['number', 'footer', 'date'] as const) if (was[key] !== now[key]) hf = { ...hf, [key]: was[key] };
      return hf;
    };
    // the picked slides show what is ticked, but a title slide still hides what Don't show on title
    // slide hides (left to the master's rule, as PowerPoint does)
    const own = (s: Slide): SlideHF => {
      const hf: SlideHF = { ...show };
      if (m.footer !== master.footer) hf.footerText = m.footer;
      if ((m.dateFixed?.trim() ?? '') !== (master.dateFixed?.trim() ?? '')) hf.dateFixed = m.dateFixed?.trim() ?? '';
      if (m.dateFormat && m.dateFormat !== (master.dateFormat ?? 'datetime1')) hf.dateFormat = m.dateFormat;
      if (titleLook(m, s.layout)) {
        if (show.number && !m.numberTitleSlides) delete hf.number;
        if (show.footer && m.footerOffTitle) delete hf.footer;
        if (show.date && m.footerOffTitle) delete hf.date;
      }
      return hf;
    };
    const after = slides.map((s, k) => (picked ? (picked.has(s) ? own(s) : kept(s, k)) : undefined));
    const put = (mm: Master, hfs: (SlideHF | undefined)[]) => {
      this.master = mm;
      slides.forEach((s, k) => { if (hfs[k]) s.hf = { ...hfs[k] }; else delete s.hf; });
      this.looks++;
      this.restyleAll();
      this.onSwitch();
    };
    put(master, after);
    this.record(picked ? 'Header and Footer' : 'Header and Footer on Every Slide', () => put(beforeMaster, before), () => put(master, after), undefined, picked?.size ? [...picked] : undefined);
  }

  /** Change the deck's own settings (Set Up Show, custom shows). One undo step. */
  setSettings(next: DeckSettings, label = 'Set Up Show'): void {
    const before = copySettings(this.settings), after = copySettings(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const put = (v: DeckSettings) => { this.settings = copySettings(v); this.onChange(); };
    put(after);
    this.record(label, () => put(before), () => put(after));
  }

  /** Change a slide's speaker notes (and, from the Notes pane, their bold, italic and underlined words). */
  setNotes(text: string, i = this.index, look?: NotesLook): void {
    const s = this.slides[i];
    if (!s) return;
    const was = s.notesLook?.text === s.notes ? s.notesLook : undefined;
    const now = look?.text === text ? look : undefined;
    if (s.notes === text && JSON.stringify(was) === JSON.stringify(now)) return;
    const before = s.notes, keptBefore = s.notesKept;
    // (the notes as PowerPoint had them are written back while their text is the same: not once their
    // formatting is changed here, which they would undo)
    // (the notes page's other things stay, whatever the notes now say: coordinators #712)
    const kept = JSON.stringify(was) === JSON.stringify(now) ? keptBefore : keptBefore?.shapes?.length ? { text: '', xml: '', rels: [], shapes: keptBefore.shapes } : undefined;
    const put = (t: string, l: NotesLook | undefined, k: NotesKept | undefined) => {
      s.notes = t;
      if (l) s.notesLook = structuredClone(l); else delete s.notesLook;
      if (k) s.notesKept = k; else delete s.notesKept;
    };
    put(text, now, kept);
    this.record('Edit Notes', () => { put(before, was, keptBefore); this.onSwitch(); }, () => { put(text, now, kept); this.onSwitch(); }, s);
  }

  /** Change the transition of some slides (the current one by default). One undo step. */
  setTransition(t: Transition | undefined, indices: number[] = [this.index], label = 'Transition'): void {
    const slides = [...new Set(indices)].map((i) => this.slides[i]).filter(Boolean);
    if (!slides.length) return;
    const before = slides.map((s) => (s.transition ? { ...s.transition } : undefined));
    const put = (vals: (Transition | undefined)[]) => {
      slides.forEach((s, k) => { if (vals[k]) s.transition = { ...vals[k]! }; else delete s.transition; });
      this.onMotion();
    };
    const after = slides.map(() => (t && (t.kind !== 'none' || t.advanceAfter !== undefined) ? { ...t } : undefined));
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    put(after);
    this.record(label, () => put(before), () => put(after), ...changedOf(slides, (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])));
  }

  /**
   * Rehearse Timings: each slide in `times` (by its place) goes on by itself after that many
   * seconds, keeping its transition. One undo step.
   */
  setTimings(times: Map<number, number>, label = 'Rehearse Timings'): void {
    // (to a tenth of a second, and never 0: After 0 seconds would skip the slide in the next show,
    // where it was shown when rehearsed, however briefly)
    const rehearsed = (t: number) => Math.max(0.1, +t.toFixed(1));
    const slides = [...times.keys()].map((i) => this.slides[i]).filter(Boolean);
    if (!slides.length) return;
    const before = slides.map((s) => (s.transition ? { ...s.transition } : undefined));
    const after = [...times.entries()].filter(([i]) => this.slides[i]).map(([i, t]): Transition => ({ ...(this.slides[i].transition ?? { kind: 'none', dur: 0.7 }), advanceAfter: rehearsed(t) }));
    const put = (vals: (Transition | undefined)[]) => {
      slides.forEach((s, k) => { if (vals[k]) s.transition = { ...vals[k]! }; else delete s.transition; });
      this.onMotion();
    };
    put(after);
    this.record(label, () => put(before), () => put(after), ...changedOf(slides, (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])));
  }

  /** Take the rehearsed times off these slides (Slide Show > Clear > Timings): they go on with a click again. One undo step. */
  clearTimings(indices: number[], label = 'Clear Timings'): boolean {
    const slides = [...new Set(indices)].map((i) => this.slides[i]).filter((s) => s?.transition?.advanceAfter !== undefined);
    if (!slides.length) return false;
    const before = slides.map((s) => ({ ...s.transition! }));
    const after = before.map((t) => { const n = { ...t }; delete n.advanceAfter; return n; });
    const put = (vals: Transition[]) => {
      slides.forEach((s, k) => { const v = vals[k]; if (v.kind === 'none' && Object.keys(v).every((key) => key === 'kind' || key === 'dur')) delete s.transition; else s.transition = { ...v }; });
      this.onMotion();
    };
    put(after);
    this.record(label, () => put(before), () => put(after), ...changedOf(slides, (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])));
    return true;
  }

  /** Does this slide have recorded narration on it (Slide Show > Record)? */
  narrated(i: number): boolean {
    const d = this.slides[i] ? this.docOf(i) : null;
    if (!d) return false;
    for (const sh of d.shapes.values()) if (sh.video?.narration) return true;
    return false;
  }

  /** Change a slide's comments (the current slide by default). One undo step. */
  setComments(list: PinnedComment[], label = 'Comment', i = this.index): void {
    const s = this.slides[i];
    if (!s) return;
    const before = copyPinned(s.comments);
    const after = copyPinned(list);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const put = (v: PinnedComment[]) => { if (v.length) s.comments = copyPinned(v); else delete s.comments; this.onComments(); };
    put(after);
    this.record(label, () => put(before), () => put(after), s);
  }

  /** Change a slide's animations (the current slide by default). One undo step. */
  setAnims(anims: Anim[], label = 'Animation', i = this.index): void {
    const s = this.slides[i];
    if (!s) return;
    const before = copyMotion(s).anims ?? [];
    // a canvas slide keeps one move to each keyframe after the first
    const after = copyMotion({ anims: s.canvas ? syncCamera(anims, s.canvas.keys) : anims }).anims ?? [];
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const put = (v: Anim[]) => { if (v.length) s.anims = copyMotion({ anims: v }).anims; else delete s.anims; this.onMotion(); };
    put(after);
    this.record(label, () => put(before), () => put(after), s);
  }

  // ---------------------------------------------------------------- references

  /** The deck's reference list (empty until references are added). */
  get references(): Reference[] { return this.settings.refs?.list ?? []; }

  /**
   * Change the deck's references: the list, its style or the slide lines' look. Slides showing a
   * reference taken out of the list stop showing it. One undo step.
   */
  setRefs(next: DeckRefs, label = 'References'): void {
    const before = this.settings.refs ? structuredClone(this.settings.refs) : undefined;
    const after = structuredClone(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const known = new Set(after.list.map((r) => r.id));
    const slides = this.slides.slice();
    const idsBefore = slides.map((s) => s.refs);
    const idsAfter = slides.map((s) => s.refs?.filter((id) => known.has(id)));
    const put = (v: DeckRefs | undefined, ids: (string[] | undefined)[]) => {
      if (v) this.settings.refs = structuredClone(v); else delete this.settings.refs;
      slides.forEach((s, k) => { if (ids[k]?.length) s.refs = [...ids[k]!]; else delete s.refs; });
      this.refreshCites();
      this.looks++;
      this.onSwitch();
    };
    put(after, idsAfter);
    this.record(label, () => put(before, idsBefore), () => put(after, idsAfter));
  }

  /**
   * References on Slide: the references slides `indices` show (by id, in order) and, when
   * `look` is given, their own look for the lines (null: the deck's look again). `deckLook`
   * (Apply to All) is the look every slide takes: no slide keeps its own. One undo step.
   */
  setSlideRefs(indices: number[], ids: string[], look?: Partial<RefLook> | null, deckLook?: Partial<RefLook>, label = 'References on Slide'): void {
    const picked = new Set([...new Set(indices)].map((i) => this.slides[i]).filter(Boolean));
    if (!picked.size) return;
    const slides = this.slides.slice();
    const beforeRefs = this.settings.refs ? structuredClone(this.settings.refs) : undefined;
    const before = slides.map((s) => ({ refs: s.refs, refLook: s.refLook }));
    const after = slides.map((s) => {
      if (!picked.has(s)) return { refs: s.refs, refLook: deckLook ? undefined : s.refLook };
      const own = deckLook ? undefined : look === null ? undefined : look ?? s.refLook;
      return { refs: ids.length ? [...ids] : undefined, refLook: own && Object.keys(own).length ? { ...own } : undefined };
    });
    const afterRefs = deckLook ? { ...(beforeRefs ?? { list: [] }), look: { ...deckLook } } : beforeRefs;
    if (afterRefs?.look && !Object.keys(afterRefs.look).length) delete afterRefs.look;
    const put = (v: typeof before, r: DeckRefs | undefined) => {
      if (r) this.settings.refs = structuredClone(r); else delete this.settings.refs;
      slides.forEach((s, k) => {
        if (v[k].refs?.length) s.refs = [...v[k].refs!]; else delete s.refs;
        if (v[k].refLook) s.refLook = { ...v[k].refLook }; else delete s.refLook;
      });
      this.refreshCites();
      this.looks++;
      this.onSwitch();
    };
    put(after, afterRefs);
    this.record(label, () => put(before, beforeRefs), () => put(after, afterRefs), picked.size === 1 && !deckLook ? [...picked][0] : undefined, picked.size > 1 && !deckLook ? [...picked] : undefined);
  }

  /**
   * Insert a References slide at `at` (Title Only, titled References): it lists the references
   * the slides show, in the order they first appear (or every reference), and keeps the list up
   * to date. One undo step.
   */
  insertRefsSlide(at: number, spec: RefListSpec, title = 'References'): Slide {
    const s = this.insertSlide(at, 'title-only', (doc) => {
      for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: title }] });
    }, 'Insert References Slide');
    s.refList = { ...spec };
    this.looks++;
    this.onSwitch();
    return s;
  }

  /**
   * References changed together, as citing with Zotero changes them: the deck's references and
   * what slides (by id) say of them. With `join`, the change is part of the step before (one
   * Zotero command is one step to undo).
   */
  setRefState(refs: DeckRefs | undefined, slides: Map<number, SlideRefs>, label = 'Zotero', join = false): void {
    const keys = ['refs', 'refLook', 'refList', 'zotero'] as const;
    const snap = (): { refs?: DeckRefs; slides: Map<number, SlideRefs> } => ({
      ...(this.settings.refs ? { refs: structuredClone(this.settings.refs) } : {}),
      slides: new Map(this.slides.map((s) => [s.id, structuredClone(Object.fromEntries(keys.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]))) as SlideRefs])),
    });
    const put = (v: { refs?: DeckRefs; slides: Map<number, SlideRefs> }) => {
      if (v.refs) this.settings.refs = structuredClone(v.refs); else delete this.settings.refs;
      for (const s of this.slides) {
        const got = v.slides.get(s.id);
        if (!got) continue;
        for (const k of keys) { if (got[k] !== undefined && !(k === 'refs' && !got.refs?.length)) (s as unknown as Record<string, unknown>)[k] = structuredClone(got[k]); else delete s[k]; }
      }
      this.refreshCites();
      this.looks++;
      this.onSwitch();
    };
    const last = this.undoList[this.undoList.length - 1];
    const joining = join && this.refJoin && last === this.refJoin.entry;
    const before = joining ? this.refJoin!.before : snap();
    if (joining) this.undoList.pop();
    const after = snap();
    if (refs) after.refs = structuredClone(refs); else delete after.refs;
    for (const [id, v] of slides) after.slides.set(id, structuredClone(v));
    put(after);
    this.record(label, () => put(before), () => put(after));
    this.refJoin = { entry: this.undoList[this.undoList.length - 1], before };
  }
  /** The last step setRefState made, and how things were before it (for the next change to join it). */
  private refJoin: { entry: unknown; before: { refs?: DeckRefs; slides: Map<number, SlideRefs> } } | null = null;

  /**
   * Citations in the slides' text (Insert ▸ Citation) show the numbers their slides' lines give
   * the references, in the citation style's look: after the references, their numbering or the
   * slides' order change. A citation of a reference no longer listed shows [?]. Outside undo:
   * the numbers follow from the references, which undo puts back.
   */
  refreshCites(): void {
    if (this.view) return;
    const f = deckFormat(this.settings.refs);
    const raised = citeSuper(f);
    this.slides.forEach((s, i) => {
      const d = this.docOf(i);
      const cited = [...d.captions.values()].filter((c) => c.runs.some((r) => r.cite));
      if (!cited.length) return;
      const nums = slideCiteNumbers(this.settings.refs, this.slides, i);
      const known = new Set(this.references.map((r) => r.id));
      d.bulk(() => {
        for (const c of cited) {
          const runs = c.runs.map((r) => {
            if (!r.cite) return r;
            const n = nums.get(r.cite);
            const text = n !== undefined ? citeText([n], f) : known.has(r.cite) && s.refs?.includes(r.cite) ? '*' : '[?]';
            return r.text === text && !!r.sup === raised ? r : { ...r, text, ...(raised ? { sup: true } : { sup: undefined }) };
          });
          if (runs.some((r, k) => r !== c.runs[k])) d.updateCaption(c.id, { runs });
        }
      });
    });
  }

  /**
   * The References box's tick list: show (or stop showing) a reference on slide i, adding it to the
   * presentation's list first when it comes from the library or another file (or the same reference
   * already there, found by its DOI or title). `numbered`: for a citation in the text, the slide's
   * lines get numbers if they had none. One undo step. Returns the reference's id in the list.
   */
  tickRef(i: number, ref: Reference, on = true, numbered = false): string {
    const s = this.slides[i];
    if (!s) return ref.id;
    const cur: DeckRefs = this.settings.refs ? structuredClone(this.settings.refs) : { list: [] };
    const have = cur.list.find((r) => r.id === ref.id) ?? findDuplicate(cur.list, ref);
    const id = have?.id ?? ref.id;
    if (!have) cur.list.push(structuredClone(ref));
    const refs = on ? (s.refs?.includes(id) ? [...s.refs] : [...(s.refs ?? []), id]) : (s.refs ?? []).filter((x) => x !== id);
    const look = numbered && refLook(cur, s.refLook).numbering === 'none' ? { ...(s.refLook ?? {}), numbering: 'slide' as const } : s.refLook;
    this.setRefState(cur, new Map([[s.id, { refs, refLook: look, refList: s.refList, zotero: s.zotero }]]), on ? 'Show Reference on Slide' : 'Remove Reference from Slide');
    return id;
  }

  /** The references cited in slide i's text (Insert ▸ Citation), by id. */
  citedOn(i = this.index): Set<string> {
    const out = new Set<string>();
    for (const c of this.docOf(i).captions.values()) for (const r of c.runs) if (r.cite) out.add(r.cite);
    return out;
  }

  /** Change what a References slide lists. One undo step. */
  setRefList(spec: RefListSpec | undefined, i = this.index): void {
    const s = this.slides[i];
    if (!s) return;
    const before = s.refList ? { ...s.refList } : undefined;
    if (JSON.stringify(before) === JSON.stringify(spec)) return;
    const put = (v: RefListSpec | undefined) => { if (v) s.refList = { ...v }; else delete s.refList; this.looks++; this.onSwitch(); };
    put(spec);
    this.record(spec ? 'References Slide' : 'Stop Listing References', () => put(before), () => put(spec), s);
  }

  /**
   * Another citation style, with details of its own changed (`options`). The References slide's list as
   * Zotero wrote it is in the style it had, so it goes, as in a document, but not when nothing in the style
   * changes. One undo step.
   */
  setCiteStyle(style: string, options?: DeckRefs['options']): void {
    const { options: _o, ...cur } = this.settings.refs ?? { list: [] };
    void _o;
    const next: DeckRefs = { ...cur, style, ...(options && Object.keys(options).length ? { options } : {}) };
    const listed = JSON.stringify(deckFormat(next)) === JSON.stringify(deckFormat(this.settings.refs)) ? [] : this.slides.filter((s) => s.refList?.zotero?.entries);
    if (!listed.length) { this.setRefs(next, 'Citation Style'); return; }
    this.setRefState(next, new Map(listed.map((s) => {
      const { entries: _e, for: _f, ...zotero } = s.refList!.zotero!;
      void _e; void _f;
      return [s.id, { refs: s.refs, refLook: s.refLook, refList: { ...s.refList!, zotero }, zotero: s.zotero }];
    })), 'Citation Style');
  }

  /**
   * Unlock Layout Items on these slides (on: copies of the master's and layout's items become the
   * slides' own, to move, change or delete), or lock them again (off: the copies still where the
   * layout has them go, and the layout's show again). One undo step.
   */
  setOwnItems(indices: number[], on: boolean, label = on ? 'Unlock Layout Items' : 'Lock Layout Items'): number {
    const slides = indices.map((i) => this.slides[i]).filter((s) => s && !!s.ownItems !== on && hasItems(this.master, s.layout));
    if (!slides.length) return 0;
    const idx = slides.map((s) => this.slides.indexOf(s));
    const put = (v: boolean) => { for (const s of slides) { if (v) s.ownItems = true; else delete s.ownItems; } this.looks++; };
    this.contentEdit(label, idx, () => {
      for (const i of idx) {
        const d = this.docOf(i);
        d.bulk(() => (on ? copyItems(d, this.master, this.slides[i].layout) : dropItems(d, this.master, this.slides[i].layout)));
      }
      put(on);
    }, () => put(!on), () => put(on));
    return slides.length;
  }

  /**
   * Slide Master ▸ Lock Layout Items on Slides: every slide's layout items locked (drawn from the
   * layout), or unlocked (each slide gets its own copies, new slides too). One undo step; in Slide
   * Master view it is a master setting, applied to the slides when the view closes.
   */
  setItemsLocked(locked: boolean): void {
    if (!!this.master.itemsUnlocked === !locked) return;
    const next: Master = { ...this.master };
    if (locked) delete next.itemsUnlocked; else next.itemsUnlocked = true;
    if (this.view) this.setMaster(next);
    else this.applyMaster(next, locked ? 'Lock Layout Items' : 'Unlock Layout Items');
  }

  // ---------------------------------------------------------------- Slide Master view

  /** Is Slide Master view open? (Its pages are then the deck's slides.) */
  get inMasterView(): boolean { return !!this.view; }

  /** In Slide Master view: page i's layout as it now is (null for the master's page, or outside the view). */
  pageLayout(i = this.index): LayoutDef | null {
    const s = this.slides[i];
    if (!this.view || !s || s.layout === MASTER_PAGE) return null;
    return layoutDef(this.master, s.layout);
  }

  /** How many of the deck's slides have this layout (in Slide Master view too). */
  layoutUses(id: LayoutId): number {
    return (this.view ? this.view.real.slides : this.slides).filter((s) => s.layout === id).length;
  }

  /**
   * Open Slide Master view: the master's page, then a page for each layout, edited like slides
   * (the deck's slides and history wait until it is closed). Opens at the layout `at` (the slide
   * being edited's by default).
   */
  openMasterView(at?: LayoutId): void {
    if (this.view || !this.current) return;
    const was = this.attached;
    this.detach();
    const m = this.master;
    const v: MasterView = {
      real: { slides: this.slides, index: this.index, undo: this.undoList, redo: this.redoList, sections: this.sections, master: m },
      defs: new Map(), wrote: new Map(), boxOfId: new Map(), base: masterBase(m), shown: { master: m, layout: m }, ids: new Set(), own: new Map(), settings: copySettings(this.settings),
    };
    const pages: Slide[] = [{ id: this.nextSlideId++, layout: MASTER_PAGE, doc: masterPageDoc(m, this.size), notes: '' }];
    for (const def of deckLayouts(m)) {
      const meta = copyLayout(def);
      const { doc, wrote, boxOfId } = layoutPageDoc(m, meta, this.size);
      const s: Slide = { id: this.nextSlideId++, layout: def.id, doc, notes: '' };
      v.defs.set(s, meta);
      v.wrote.set(s, wrote);
      v.boxOfId.set(s, boxOfId);
      v.ids.add(def.id);
      pages.push(s);
    }
    const want = at ?? this.current.layout;
    this.view = v;
    this.slides = pages;
    this.sections = [];
    this.undoList = [];
    this.redoList = [];
    this.index = Math.max(0, pages.findIndex((s) => s.layout === want));
    this.master = { ...m, layouts: deckLayouts(m).map(copyLayout) };
    this.syncView();
    if (was) this.attach();
    this.onSwitch();
    this.onChange();
  }

  /**
   * Close Slide Master view: the master and layouts as their pages now have them are the deck's,
   * its slides follow them, and the slides it was on come back. One undo step (Undo puts the
   * master and slides back as they were before the view opened).
   */
  closeMasterView(): void {
    const v = this.view;
    if (!v) return;
    this.syncView();
    const next = this.master;
    const was = this.attached;
    this.detach();
    this.view = null;
    this.slides = v.real.slides;
    this.index = Math.max(0, Math.min(v.real.index, this.slides.length - 1));
    this.undoList = v.real.undo;
    this.redoList = v.real.redo;
    this.sections = v.real.sections;
    this.master = v.real.master;
    if (was) this.attach();
    const from = this.undoList.length;
    this.applyMaster(next, 'Slide Master', v.styles);
    // (guides and grid settings changed in the view stay: their steps went with the view's history, so they are part of this one)
    if (!sameData(v.settings, this.settings)) {
      const before = v.settings, after = copySettings(this.settings);
      const put = (x: DeckSettings) => { this.settings = copySettings(x); this.onChange(); };
      this.record('Slide Master', () => put(before), () => put(after));
      this.joinSince(from, 'Slide Master');
    }
    this.onSwitch();
    this.onChange();
  }

  /**
   * Do `fn` with the deck's own slides in place of Slide Master view's pages (saving while the view is
   * open). A step it makes goes in the slides' own history, there to undo once the view closes; the
   * screen, which goes on showing the view, isn't told of it.
   */
  outOfView<T>(fn: () => T): T {
    const v = this.view;
    if (!v) return fn();
    const now = { slides: this.slides, index: this.index, undo: this.undoList, redo: this.redoList, sections: this.sections, master: this.master, attached: this.attached, onChange: this.onChange, onSwitch: this.onSwitch, onMotion: this.onMotion };
    this.view = null;
    this.slides = v.real.slides; this.index = v.real.index; this.sections = v.real.sections; this.master = v.real.master;
    this.undoList = v.real.undo; this.redoList = v.real.redo;
    this.onChange = this.onSwitch = this.onMotion = () => {};
    // the deck's own slides are all in their own drawings while the view is open
    this.attached = false;
    try {
      return fn();
    } finally {
      this.view = v;
      this.slides = now.slides; this.index = now.index; this.undoList = now.undo; this.redoList = now.redo; this.sections = now.sections; this.master = now.master;
      this.attached = now.attached;
      this.onChange = now.onChange; this.onSwitch = now.onSwitch; this.onMotion = now.onMotion;
    }
  }

  /** Whether `asSaved` is doing its work now with Slide Master view open. */
  viewSaved = false;

  /**
   * Do `fn` with the deck as it is saved: in Slide Master view, the deck's own slides with the
   * master and layouts as the view's pages now have them (as Close Master View would make them),
   * put back as they were afterwards. Nothing is recorded and the view stays open. (Saving the
   * master from before the view opened would lose its changes once the file counts as saved.)
   * So are the pictures of the slide zooms that `fn` draws again (`viewSaved` is true for it): the view's own steps, undone later, must not hold them.
   */
  asSaved<T>(fn: () => T): T {
    if (!this.view) return fn();
    const next = this.master, styles = this.view.styles;
    return this.outOfView(() => {
      const keep = { edits: this.edits, onChange: this.onChange, onSwitch: this.onSwitch };
      // (outOfView puts the view's histories back: fresh ones here, so the view's redo steps are kept)
      this.undoList = [];
      this.redoList = [];
      this.onChange = () => {};
      this.onSwitch = () => {};
      try {
        this.applyMaster(next, undefined, styles);
        const step = this.undoList.pop();
        const zooms = this.slides.map((_, i) => this.docOf(i)).flatMap((doc) => [...doc.shapes.values()].filter((x) => x.kind === 'picture' && x.zoom).map((x) => ({ doc, id: x.id, src: x.src, px: x.px })));
        this.viewSaved = true;
        try {
          return fn();
        } finally {
          this.viewSaved = false;
          for (const { doc, id, src, px } of zooms) if (doc.shapes.has(id) && doc.shapes.get(id)!.src !== src) doc.bulk(() => doc.updateShape(id, { src, px }));
          if (step?.kind === 'deck') step.undo();
        }
      } finally {
        this.edits = keep.edits;
        this.onChange = keep.onChange;
        this.onSwitch = keep.onSwitch;
      }
    });
  }

  /** A new layout after the page being edited (Insert Layout): a title and a text box. */
  insertLayout(): void {
    const v = this.view;
    if (!v) return;
    const id = this.freeLayoutId(v);
    const names = new Set(deckLayouts(this.master).map((l) => l.name));
    let name = 'Custom Layout';
    for (let n = 2; names.has(name); n++) name = `Custom Layout ${n}`;
    // (its title and text where the master's are)
    this.addPage({ id, name, boxes: masterBoxes(this.master).map(({ lst: _lst, ...b }) => b) }, 'Insert Layout');
  }

  /** A copy of the layout being edited, after it (Duplicate Layout). */
  duplicateLayout(): void {
    const v = this.view;
    const def = this.pageLayout();
    if (!v || !def) return;
    const id = this.freeLayoutId(v);
    const { pptType: _p, ...rest } = copyLayout(def);
    void _p;
    this.addPage({ ...rest, id, name: `${def.name} copy` }, 'Duplicate Layout', this.master.art?.layouts?.[def.id]);
  }

  /** An id for a new layout: not one a layout in this view had, nor one a template's artwork is kept under (a layout deleted before leaves its own). */
  private freeLayoutId(v: MasterView): LayoutId {
    return newLayoutId([...v.ids, ...Object.keys(this.master.art?.layouts ?? {})].map((x) => ({ id: x }) as LayoutDef));
  }

  /** A page for a new layout, after the page being edited; `art`: the template's artwork on the layout it is a copy of. */
  private addPage(def: LayoutDef, label: string, art?: ArtLayer): void {
    const v = this.view!;
    v.ids.add(def.id);
    const { doc, wrote, boxOfId } = layoutPageDoc(this.master, def, this.size);
    const s: Slide = { id: this.nextSlideId++, layout: def.id, doc, notes: '' };
    const { items: _i, ...meta } = def;
    void _i;
    v.defs.set(s, meta);
    v.wrote.set(s, wrote);
    v.boxOfId.set(s, boxOfId);
    const putArt = (layer: ArtLayer | undefined) => {
      const all = { ...this.master.art!.layouts };
      if (layer) all[def.id] = structuredClone(layer); else delete all[def.id];
      this.master = { ...this.master, art: { ...this.master.art!, layouts: all } };
    };
    this.insert(this.index + 1, [s], label, undefined, undefined, art && { redo: () => putArt(art), undo: () => putArt(undefined) });
    this.syncView();
  }

  /** Delete the layout being edited (only layouts made in the deck; slides with it get Title and Content). */
  deleteLayout(): boolean {
    const s = this.current;
    if (!this.view || !s || s.layout === MASTER_PAGE || isBuiltinLayout(s.layout)) return false;
    const ok = this.remove([this.index]);
    this.syncView();
    return ok;
  }

  /** Rename the layout being edited, or give it the title slide's colors and background. One undo step. */
  setLayoutMeta(patch: Partial<Pick<LayoutDef, 'name' | 'titleLook'>>, label = 'Layout'): void {
    const v = this.view, s = this.current;
    const meta = s && v?.defs.get(s);
    if (!v || !s || !meta) return;
    const before = meta, after = { ...meta, ...patch };
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const put = (x: LayoutDef) => { v.defs.set(s, x); this.syncView(); this.looks++; this.onSwitch(); };
    put(after);
    this.record(label, () => put(before), () => put(after), s);
  }

  /**
   * Read the master and layouts back from their pages after a change in the view, and show the
   * change on every page: the layouts' text follows the master's looks it doesn't set itself
   * (its boxes staying where they are when its size changes), boxes that were where the
   * master's are follow them, and the pages take the master's colors and background.
   */
  private syncView(): void {
    const v = this.view;
    if (!v) return;
    const before = this.master;
    const mi = this.slides.findIndex((s) => s.layout === MASTER_PAGE);
    const m: Master = mi >= 0 ? readMasterPage(this.docOf(mi), before, v.base, this.size) : { ...before };
    const oldBoxes = masterBoxes(before), newBoxes = masterBoxes(m);
    const boxMoved = JSON.stringify(oldBoxes) !== JSON.stringify(newBoxes);
    const layouts: LayoutDef[] = [];
    this.slides.forEach((s, i) => {
      const meta = v.defs.get(s);
      if (!meta) return;
      const d = this.docOf(i);
      const w = v.wrote.get(s) ?? {};
      const was = withLayout(before, meta), now = withLayout(m, meta);
      const oldBase = d.textStyles ?? textStyles(was, meta.id, false), newBase = textStyles(now, meta.id, false);
      d.bulk(() => {
        const first = new Set<Placeholder>();
        for (const c of pagePlaceholders(d)) {
          const ph = c.ph!;
          // (what the layout was given on its page stays when the master has the same for a while and then not: its undo is the master's alone)
          const kept = first.has(ph) ? undefined : v.own.get(s)?.[ph];
          first.add(ph);
          const patch: Partial<Caption> = {};
          // its box stays put when its text's size changes (a box's top is a line's ascent above its first baseline)
          const dy = c.inBox ? 0 : ASCENT * ((newBase[ph].size ?? 18) - (oldBase[ph]?.size ?? 18));
          if (Math.abs(dy) > 1e-9) Object.assign(patch, lowered(c, dy));
          // where the master's box was, it follows it
          if (boxMoved && ph !== 'subtitle') {
            const r = turnedRect(c, oldBase[ph]);
            const ob = oldBoxes.find((b) => b.ph === ph), nb = newBoxes.find((b) => b.ph === ph);
            const at = (b: PlaceholderBox) => ({ x1: b.x * this.size.w, y1: b.y * this.size.h, x2: (b.x + b.w) * this.size.w, y2: (b.y + b.h) * this.size.h });
            const nf = nb && boxFrame(nb, this.size);
            if (ob && nb) {
              const o = at(ob);
              if ((c.rot ?? 0) === quarterOf(c.dir) && Math.abs(r.x1 - o.x1) + Math.abs(r.y1 - o.y1) + Math.abs(r.x2 - o.x2) + Math.abs(r.y2 - o.y2) < 0.5) {
                Object.assign(patch, straightMaster(c, ob.vert, nb.vert), frameFields({ ...nf!, justify: c.justify, vert: wayInMaster(c, ob.vert, nb.vert) }, newBase));
                delete patch.justify;
              }
            }
          }
          // paragraph settings it takes from the master follow it
          const from = w[ph];
          if (from) {
            const to = { ...from };
            const oldM = masterFmt(was, ph, meta.id), newM = masterFmt(now, ph, meta.id);
            for (const k of FMT_PARA) {
              if (meta.fmt?.[ph]?.[k] !== undefined || oldM[k] === newM[k] || kept?.[k] !== undefined) continue;
              if (captionLook(c).para[k] === from[k]) (to as Record<string, unknown>)[k] = newM[k];
            }
            if (JSON.stringify(to) !== JSON.stringify(from)) Object.assign(patch, refitParas(c, from, to));
          }
          if (Object.keys(patch).length) d.updateCaption(c.id, patch);
        }
        // the paragraph settings now given (after every box of a kind was refitted from the old ones)
        for (const ph of ['title', 'subtitle', 'body'] as const) {
          const from = w[ph];
          if (!from) continue;
          const oldM = masterFmt(was, ph, meta.id), newM = masterFmt(now, ph, meta.id);
          for (const k of FMT_PARA) if (meta.fmt?.[ph]?.[k] === undefined && oldM[k] !== newM[k]) (from as Record<string, unknown>)[k] = newM[k];
        }
      });
      const restyled = !sameData(d.textStyles, newBase);
      d.textStyles = newBase;
      if (restyled) d.settleText();
      const def = readLayoutPage(d, meta, m, w, this.size, v.boxOfId.get(s) ?? new Map());
      layouts.push(def);
      const own: Partial<Record<Placeholder, PlaceholderFmt>> = {};
      for (const c of pagePlaceholders(d)) {
        const ph = c.ph!;
        if (own[ph]) continue;
        const para = captionLook(c).para, had = v.own.get(s)?.[ph];
        own[ph] = Object.fromEntries(FMT_PARA.filter((k) => def.fmt?.[ph]?.[k] !== undefined || (had?.[k] !== undefined && had[k] === para[k])).map((k) => [k, para[k]]));
      }
      v.own.set(s, own);
    });
    m.layouts = layouts;
    this.master = m;
    const bare = (x: Master): Master => ({ ...x, layouts: x.layouts?.map((l) => { const { items: _i, refsBox: _r, ...rest } = l; void _i; void _r; return rest; }) });
    v.shown = { master: { ...bare(m), items: undefined }, layout: bare(m) };
    this.slides.forEach((s, i) => {
      const d = this.docOf(i);
      d.style = { ...m.drawing };
      d.background = backgroundColour(slideBackground(this.page(i).master, s.layout));
      d.allDirty = true;
      d.version++;
    });
  }

  /**
   * The references pasted slides bring (from another deck): those this deck has (the same DOI, or
   * title and year) are used, the rest are added; the slides' lines point at this deck's
   * references (from another version of this file, those it changed take its details). Returns the
   * deck's references to use (`refs`, undefined when nothing changes), and what each of theirs is here (`ids`).
   */
  private adoptRefs(from: SlideSource, slides: Slide[]): { refs?: DeckRefs; ids: ReadonlyMap<string, string> } {
    if (!from.refs?.length) return { ids: new Map() };
    const mine = this.settings.refs?.list ?? [];
    // (another version of this file: a reference it has corrected comes in corrected, as Compare lists it)
    const { list, added, ids, updated } = mergeReferences(mine, from.refs, !!from.version, from.theirRefs);
    for (const s of slides) if (s.refs) s.refs = [...new Set(s.refs.map((id) => ids.get(id) ?? id))];
    // and the citations in their text name the same references (a renamed or matched id)
    const moved = (id: string) => ids.get(id) ?? id;
    for (const s of slides) {
      const d = s.doc;
      const cited = [...d.captions.values()].filter((c) => c.runs.some((r) => r.cite && moved(r.cite) !== r.cite));
      if (cited.length) d.bulk(() => { for (const c of cited) d.updateCaption(c.id, { runs: c.runs.map((r) => (r.cite && moved(r.cite) !== r.cite ? { ...r, cite: moved(r.cite) } : r)) }); });
    }
    return { ids, ...(added.length || updated.length ? { refs: { ...(this.settings.refs ?? {}), list } } : {}) };
  }

  /** The deck (its uid) each slide accepted from another version came from. */
  private takenFrom = new WeakMap<Slide, number>();
  /** The references kept as added here when a References slide that lists them all was accepted, by that slide: no change accepted later takes them for ones the other version took out. */
  private addedHere = new WeakMap<Slide, ReadonlySet<string>>();

  /**
   * After Compare's Accept took slide `old` out of this deck (or put the other version's in its place), when a References slide
   * accepted before lists every reference: those only `old` still showed that the other version (`from`: its deck's uid and its
   * references) took out go from the list, as they would have had the References slide been accepted last. One undo step.
   */
  dropTakenOut(old: Slide, from: { uid: number; refs: readonly Reference[] }, label = 'Accept Change'): void {
    const refs = this.settings.refs, lists = this.slides.filter((s) => s !== old && s.refList?.which === 'all');
    if (!refs?.list.length || !lists.length || lists.some((s) => this.takenFrom.get(s) !== from.uid)) return;
    const cited = [...old.doc.captions.values()].flatMap((c) => c.runs.flatMap((r) => r.cite ?? []));
    const gone = new Set([...(old.refs ?? []), ...cited]);
    this.slides.forEach((s, i) => { for (const id of [...(s.refs ?? []), ...this.citedOn(i)]) gone.delete(id); });
    if (!gone.size) return;
    const shared = new Set(mergeReferences(refs.list, [...from.refs], true).ids.values());
    // (as in wholeList: one after the last they share may have been added here since, and stays)
    let last = -1;
    refs.list.forEach((r, k) => { if (shared.has(r.id)) last = k; });
    const list = refs.list.filter((r, k) => !gone.has(r.id) || shared.has(r.id) || k > last || lists.some((s) => this.addedHere.get(s)?.has(r.id)));
    if (list.length < refs.list.length) this.setRefState({ ...refs, list }, new Map(), label);
  }

  /**
   * Compare's Accept on a References slide that lists every reference: the deck's list as the other
   * version has it, in its order, without those it took out. A reference is one it took out only when
   * the two versions share one listed after it: new references go in at the end of the list, so one
   * after the last they share may as well have been added here since, and stays. So does any that
   * another slide here cites, or lists on a References slide of its own that lists them all.
   * `old`: the slide `made` goes in place of (none for one put in).
   * `refs` and `ids`: what adoptRefs gave (not merged a second time here: a reference with no title or DOI
   * is not found again by either). Any other slide: `refs` as it is.
   */
  private wholeList(from: SlideSource, made: Slide, old: Slide | undefined, { refs, ids }: { refs?: DeckRefs; ids: ReadonlyMap<string, string> }): DeckRefs | undefined {
    if (!from.version || made.refList?.which !== 'all') return refs;
    const had = this.settings.refs?.list ?? [];
    const list = refs?.list ?? had;
    const theirs = [...new Set((from.refs ?? []).map((r) => ids.get(r.id) ?? r.id))];
    // (one accepted from the same version lists what that version does)
    const listed = this.slides.some((s) => s !== old && s.refList?.which === 'all' && this.takenFrom.get(s) !== from.origin);
    const used = new Set(this.slides.flatMap((s, i) => (s === old ? [] : [...(s.refs ?? []), ...this.citedOn(i)])));
    const shared = new Set(theirs);
    let last = -1;
    had.forEach((r, k) => { if (shared.has(r.id)) last = k; });
    this.addedHere.set(made, new Set(had.flatMap((r, k) => (k > last ? [r.id] : []))));
    // (each that stays keeps its place, after the one it followed)
    const after = new Map<string, Reference[]>();
    let prev = '';
    had.forEach((r, k) => {
      if (shared.has(r.id)) prev = r.id;
      else if (listed || used.has(r.id) || k > last) after.set(prev, [...(after.get(prev) ?? []), r]);
    });
    const next = [...(after.get('') ?? []), ...theirs.flatMap((id) => [...list.filter((r) => r.id === id), ...(after.get(id) ?? [])])];
    const same = next.length === list.length && next.every((r, k) => r === list[k]);
    return same ? refs : { ...(this.settings.refs ?? {}), list: next };
  }
}
