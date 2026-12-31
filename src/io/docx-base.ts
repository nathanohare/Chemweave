// Word files (.docx): what saving and opening share. A Word file is a zip of XML parts
// (Office Open XML, ECMA-376 part 1, the WordprocessingML chapters). Text, styles, lists,
// tables, captions and cross-references are written as Word's own, so Word can edit them;
// structures go in as pictures (sharp: SVG with a PNG for older Word), and our own part
// (customXml) keeps each structure's drawing, so it can be edited here again even after the
// file has been changed in Word.

import type { Contents, ParaStyle, TableData } from '../model';
import type { DocStyle } from '../style';
import type { CiteStyle, Reference } from '../document/references';
import type { CiteFormat } from '../document/cite-styles';
import type { ChartBox } from '../sheet/chart-box';
import type { CiteManager } from '../document/live-cites';
import type { DocObject, DocText, FigureFrame, FromPicture } from '../document/document';

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
export const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
/** Word 2010's shapes (text boxes), and the markup that lets older programs skip them. */
export const WPS_NS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
/** Word 2010's groups of shapes. */
export const WPG_NS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
export const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
/** Office Math: Word's equations. */
export const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
export const MODEL_NS = 'urn:chem-illustrator:document';

export const DOCX_CT = {
  document: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
  numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  settings: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  header: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
  footer: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
  custom: 'application/vnd.openxmlformats-officedocument.custom-properties+xml',
  itemProps: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
  fontTable: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml',
  font: 'application/vnd.openxmlformats-officedocument.obfuscatedFont',
  comments: 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
  commentsExtended: 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
  commentsIds: 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsIds+xml',
  commentsExtensible: 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtensible+xml',
  footnotes: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
  endnotes: 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml',
};

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const DOCX_REL = {
  styles: R + 'styles',
  numbering: R + 'numbering',
  settings: R + 'settings',
  header: R + 'header',
  footer: R + 'footer',
  image: R + 'image',
  theme: R + 'theme',
  oleObject: R + 'oleObject',
  customXml: R + 'customXml',
  customXmlProps: R + 'customXmlProps',
  fontTable: R + 'fontTable',
  font: R + 'font',
  comments: R + 'comments',
  footnotes: R + 'footnotes',
  endnotes: R + 'endnotes',
  /** Word 2013's part saying which comments are replies, and which are resolved. */
  commentsExtended: 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
  /** Word 365's parts giving each comment a lasting id, and that id its time in UTC. */
  commentsIds: 'http://schemas.microsoft.com/office/2016/09/relationships/commentsIds',
  commentsExtensible: 'http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible',
};

/** Word 2010's and 2013's additions (paragraph ids, and the comments' replies and Resolved marks). */
export const W14_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';
export const W15_NS = 'http://schemas.microsoft.com/office/word/2012/wordml';
export const W16CID_NS = 'http://schemas.microsoft.com/office/word/2016/wordml/cid';
export const W16CEX_NS = 'http://schemas.microsoft.com/office/word/2018/wordml/cex';

/**
 * Word 2010's text effects on a run (w14 elements, last in its properties), in the order Word
 * writes them ([MS-DOCX] 2.6): glow, shadow, reflection, outline, fill, 3-D, and OpenType features.
 */
export const W14_FX = ['glow', 'shadow', 'reflection', 'textOutline', 'textFill', 'scene3d', 'props3d', 'ligatures', 'numForm', 'numSpacing', 'stylisticSets', 'cntxtAlts'] as const;

/** The least and most the numbers of Word 2010's text effects can be, whole numbers all, by name ([MS-DOCX] 2.6.3, with DrawingML's types: ECMA-376 part 1, 20.1.10). */
const COORD: [number, number] = [0, 27273042316900], ANGLE: [number, number] = [0, 21599999], SKEW: [number, number] = [-5399999, 5399999], PERCENT: [number, number] = [-2147483648, 2147483647], SHARE: [number, number] = [0, 100000];
const W14_NUMBERS = new Map<string, [number, number]>([
  ...['blurRad', 'dist', 'rad', 'extrusionH', 'contourW', 'h', 'w'].map((k) => [k, COORD] as const), ...['dir', 'fadeDir', 'ang', 'lat', 'lon', 'rev'].map((k) => [k, ANGLE] as const),
  ...['kx', 'ky'].map((k) => [k, SKEW] as const), ...['sx', 'sy'].map((k) => [k, PERCENT] as const), ...['stA', 'stPos', 'endA', 'endPos', 'pos'].map((k) => [k, SHARE] as const), ['lim', COORD] as const,
].map(([k, v]) => [k, v] as [string, [number, number]]));

/** The same for the `val` of a change to a color (20.1.2.3): a share of it. */
const W14_VALUES = new Map<string, [number, number]>([['alpha', SHARE], ['tint', SHARE], ['shade', SHARE], ['lum', PERCENT], ['lumMod', PERCENT], ['lumOff', PERCENT], ['sat', PERCENT], ['satMod', PERCENT], ['satOff', PERCENT], ['hueMod', [0, PERCENT[1]]]]);

/** The words the settings of Word 2010's text effects can be, by element and attribute, or by attribute alone where every element has the same ([MS-DOCX] 2.6.3 and 2.6.4, its simple types). */
const W14_WORDS = new Map<string, ReadonlySet<string>>(([
  ['ligatures val', 'none standard contextual historical discretional standardContextual standardHistorical contextualHistorical standardDiscretional contextualDiscretional historicalDiscretional standardContextualHistorical standardContextualDiscretional standardHistoricalDiscretional contextualHistoricalDiscretional all'],
  ['numForm val', 'default lining oldStyle'], ['numSpacing val', 'default proportional tabular'],
  ['cntxtAlts val', 'true false 0 1'], ['styleSet val', 'true false 0 1'], ['lin scaled', 'true false 0 1'],
  ['props3d prstMaterial', 'legacyMatte legacyPlastic legacyMetal legacyWireframe matte plastic metal warmMatte translucentPowder powder dkEdge softEdge clear flat softmetal none'],
  ['bevelT prst', 'relaxedInset circle slope cross angle softRound convex coolSlant divot riblet hardEdge artDeco'],
  ['bevelB prst', 'relaxedInset circle slope cross angle softRound convex coolSlant divot riblet hardEdge artDeco'],
  ['lightRig rig', 'legacyFlat1 legacyFlat2 legacyFlat3 legacyFlat4 legacyNormal1 legacyNormal2 legacyNormal3 legacyNormal4 legacyHarsh1 legacyHarsh2 legacyHarsh3 legacyHarsh4 threePt balanced soft harsh flood contrasting morning sunrise sunset chilly freezing flat twoPt glow brightRoom'],
  ['lightRig dir', 'tl t tr l r bl b br'],
  ['camera prst', 'legacyObliqueTopLeft legacyObliqueTop legacyObliqueTopRight legacyObliqueLeft legacyObliqueFront legacyObliqueRight legacyObliqueBottomLeft legacyObliqueBottom legacyObliqueBottomRight legacyPerspectiveTopLeft legacyPerspectiveTop legacyPerspectiveTopRight legacyPerspectiveLeft legacyPerspectiveFront legacyPerspectiveRight legacyPerspectiveBottomLeft legacyPerspectiveBottom legacyPerspectiveBottomRight orthographicFront isometricTopUp isometricTopDown isometricBottomUp isometricBottomDown isometricLeftUp isometricLeftDown isometricRightUp isometricRightDown isometricOffAxis1Left isometricOffAxis1Right isometricOffAxis1Top isometricOffAxis2Left isometricOffAxis2Right isometricOffAxis2Top isometricOffAxis3Left isometricOffAxis3Right isometricOffAxis3Bottom isometricOffAxis4Left isometricOffAxis4Right isometricOffAxis4Bottom obliqueTopLeft obliqueTop obliqueTopRight obliqueLeft obliqueRight obliqueBottomLeft obliqueBottom obliqueBottomRight perspectiveFront perspectiveLeft perspectiveRight perspectiveAbove perspectiveBelow perspectiveAboveLeftFacing perspectiveAboveRightFacing perspectiveContrastingLeftFacing perspectiveContrastingRightFacing perspectiveHeroicLeftFacing perspectiveHeroicRightFacing perspectiveHeroicExtremeLeftFacing perspectiveHeroicExtremeRightFacing perspectiveRelaxed perspectiveRelaxedModerately'],
  ['textOutline cap', 'rnd sq flat'], ['textOutline cmpd', 'sng dbl thickThin thinThick tri'], ['textOutline algn', 'ctr in'],
  ['prstDash val', 'solid dot sysDot dash sysDash lgDash dashDot sysDashDot lgDashDot lgDashDotDot sysDashDotDot'],
  ['algn', 'none tl t tr l ctr r bl b br'], ['path', 'shape circle rect'],
  ['schemeClr val', 'bg1 tx1 bg2 tx2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink dk1 lt1 dk2 lt2 phClr'],
] as [string, string][]).map(([k, words]) => [k, new Set(words.split(' '))]));

/** Whether a text effect of Word 2010's (a w14 element) holds a number, color or word it can't have (a length below none, one with a unit), which Word calls damaged. */
export function badW14(el: Element): boolean {
  return [el, ...Array.from(el.getElementsByTagName('*'))].some((e) => Array.from(e.attributes).some((a) => {
    if (e.namespaceURI !== W14_NS || a.namespaceURI !== W14_NS) return false;
    if (a.localName === 'val' && e.localName === 'srgbClr') return !/^[0-9a-f]{6}$/i.test(a.value);
    const words = W14_WORDS.get(`${e.localName} ${a.localName}`) ?? W14_WORDS.get(a.localName);
    if (words) return !words.has(a.value);
    const lim = a.localName === 'val' ? W14_VALUES.get(e.localName) : e.localName === 'fillToRect' ? PERCENT : W14_NUMBERS.get(a.localName);
    if (!lim) return false;
    const v = /^\s*[+-]?\d{1,15}\s*$/.test(a.value) ? Number(a.value) : NaN;
    // (an outline's width has a limit of its own)
    return !(v >= lim[0] && v <= (e.localName === 'textOutline' ? 20116800 : lim[1]));
  }));
}

/** A run's text effects as Word wrote them (its w14 elements one after another), each by its name. */
export function w14Parts(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  // redos-ok: the \b lets the name end only where its letters do, so there is one way to split it from what follows
  for (const m of xml.matchAll(/<w14:(\w+)\b[^>]*?(?:\/>|>[^]*?<\/w14:\1>)/g)) out.set(m[1], m[0]);
  return out;
}

/**
 * What of a run's Word 2010 text effects is drawn here: a shadow, an outline's colour and width
 * (in points; 0.75 left out), no fill or a see-through one (0 to 1).
 */
export function w14Look(xml: string): { shadow?: boolean; outline?: string; outlineW?: number; noFill?: boolean; transparency?: number } {
  const parts = w14Parts(xml);
  const out: ReturnType<typeof w14Look> = {};
  if (parts.has('shadow')) out.shadow = true;
  const line = parts.get('textOutline');
  const clr = line ? /<w14:srgbClr\b[^>]*?\bw14:val="([0-9a-fA-F]{6})"/.exec(line)?.[1] : undefined;
  if (line && clr && !/<w14:noFill\b/.test(line)) {
    out.outline = `#${clr.toLowerCase()}`;
    const w = Number(/^<w14:textOutline\b[^>]*?\bw14:w="(\d+)"/.exec(line)?.[1] ?? 0);
    if (w && Math.abs(w / 12700 - 0.75) > 0.01) out.outlineW = Math.round((w / 12700) * 100) / 100;
  }
  const fill = parts.get('textFill');
  if (fill && /<w14:noFill\b/.test(fill)) out.noFill = true;
  else if (fill) {
    const a = Number(/<w14:alpha\b[^>]*?\bw14:val="(\d+)"/.exec(fill)?.[1] ?? 0);
    if (a > 0 && a <= 100000) out.transparency = Math.round((a / 100000) * 100) / 100;
  }
  return out;
}

/**
 * Word's w:date is the writer's local clock time, though it ends in Z (the real UTC time, when
 * there is one, is in commentsExtensible.xml). These convert between that and an ISO date.
 */
export function toWordDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}Z`;
}
export function fromWordDate(s: string): string {
  const d = new Date(s.replace(/Z$/i, ''));
  return isNaN(d.getTime()) ? s : d.toISOString();
}

/** Names Word's pictures of our drawings carry (kept by Word), so each can be found again. */
export const DRAWING_NAME = 'Chem Illustrator drawing';
/** Alternative text Word's tables of ours carry. */
export const TABLE_NAME = 'Chem Illustrator table';
/**
 * The hidden bookmark (its name starts with an underscore, so Word doesn't list it) at the start of
 * one of our tables' first cell, `_ChemTable_3` for table 3 in our part: which of ours it is. Older
 * files said so in the table's alt-text title (w:tblCaption "Chemweave table 3"), which Word
 * shows and reads out, and LibreOffice drops.
 */
export const TABLE_MARK = '_ChemTable_';
/**
 * Hidden bookmarks for what Word's own markup has no place for, each with the native value it was
 * written beside, so a change made in Word since wins (read back by docx-read.ts):
 * `_ChemCont242_7` at the start of a paragraph that carries on the list item above (Shift+Enter
 * here), written with Word's "no numbering" and a left indent of 242 twips; `_ChemHead_8` at the
 * start of the first cell of each heading row that does not repeat (in a table with no style and
 * no rule under the headings, where nothing else says so), so a row inserted or deleted in Word
 * takes or leaves its own mark.
 */
export const CONT_MARK = '_ChemCont';
export const HEAD_MARK = '_ChemHead_';
/** One of those bookmarks: its kind, and the indent for a continuation. */
export const OWN_MARK = /^_Chem(?:(Cont)(\d+)|(Head))_\d+$/;
/** The character style that marks chemical formulas (CH₂Cl₂), so they stay formulas here. */
export const FORMULA_STYLE = 'ChemFormula';

/** What our own part holds: what Word can't. */
/** The format of Word's custom document properties (docProps/custom.xml): where Zotero keeps its document preferences. */
export const CUSTOM_PROPS_FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';

export interface DocxModel {
  app: 'Chem Illustrator';
  version: 1;
  drawingStyle: DocStyle;
  /** Each drawing by its id: what it is, and its picture's own size (for its scale). */
  /**
   * Each drawing, by the number in its picture's name. `svg` (the fingerprint of its SVG, which
   * Word keeps byte for byte), or in older files `png` (the PNG's, which Word makes afresh when it
   * saves) and `alt` (its alt text as written), tell it from a picture changed in Word (Change
   * Picture) or copied in from another of our files under the same name.
   */
  drawings: Record<number, { contents: Contents; w: number; h: number; png?: string; /** The PNG's look as written (png-hash: its average hash), to know it again after Word compressed it. */ ahash?: string; svg?: string; alt?: string; /** A figure's area (Insert > Figure): the picture is of all of it. */ frame?: FigureFrame; /** Saved as a ChemDraw object: a fingerprint of the CDX in it, so the drawing here is used only while the object holds that (not after it was changed in ChemDraw). */ cdx?: string; /** From a ChemDraw object (its program name): saved as one whatever structures are saved as. */ ole?: string; /** Made from a picture (Make Editable): the picture, to compare with and go back to. */ fromPicture?: FromPicture }>;
  /** Each shape's library outline (Insert > Shapes in a document), by its id ("Shape 3"): Word keeps those without a preset as custom shapes. */
  geos?: Record<number, string>;
  /**
   * Each table by its id, with its text (used when the text is the same in the file) and the print
   * of the table as written (native-print.ts: in files with one, used only while the text also
   * looks the same).
   */
  /** `shd`: its cells' shading was written as Word's (files saved before that kept it only here). */
  tables: Record<number, { table: TableData; text: string; pr?: string; /** The print of each cell by row and grid column (native-print.ts wordCellPrints), to tell which cells Word changed. */ cp?: string[][]; shd?: boolean; /** Its columns' widths as written, in points, to tell those changed in Word. */ cw?: number[] }>;
  /** The document's references and citation style (citations are ADDIN fields naming them). */
  references?: Reference[];
  /** The SI project the document is linked to (its compounds' IDs and labels are SI_FIELD fields). */
  siLink?: { path: string; title: string };
  /** Each linked compound number's SI compounds (by letter), by the name of the bookmark round its field. */
  siLinks?: Record<string, Record<string, string>>;
  /** (files saved before siLinks: the same by the order of the compound numbers in the text, null for one not linked; used only while the numbers are as many as were saved) */
  siNumbers?: (Record<string, string> | null)[];
  citeStyle?: CiteStyle;
  citeOptions?: Partial<CiteFormat>;
  /** The reference manager citations are saved for (Zotero, Mendeley, EndNote), when chosen. */
  citeManager?: CiteManager;
  /** Each bibliography by its id: the text written (to tell whether Word changed it) and its paragraph's settings. */
  bibliographies?: Record<number, { text: string; ps: ParaStyle; /** The tracked change it is in, where it has no entries to hold it. */ rev?: string; /** The id of Mendeley Cite's content control it is in, which it is known by then. */ sdt?: number }>;
  /** Each chart by its id, as made here (used when Word's copy charts the same numbers). */
  charts?: Record<number, ChartBox>;
  /** Each chart's print as written (native-print.ts): Word's copy is still ours while it has the same type and look. */
  chartPrints?: Record<number, string>;
  /** The settings a style keeps as its own though the style it is based on has the same (NamedStyle.own), by the style's id: Word's file doesn't tell them apart. */
  ownStyles?: Record<string, string[]>;
  /** How near a colour Remove Background takes, for each picture by its id ("Picture 4"), which Word has no place for. */
  pictureTol?: Record<number, number>;
  /**
   * The SVG original of each picture that went in with effects worked into it, by the picture's id ("Picture 4"): Word's
   * layer for the original holds a bitmap. With the prints of that bitmap (`layer`) and of the picture shown (`shown`), so
   * it is used only while the file's picture is the one written; `same` in place of `src`: the id whose SVG it shares.
   */
  svgOriginals?: Record<number, { src?: string; same?: number; layer: string; shown: string }>;
  /** Design's theme, style set and paragraph spacing, by name. */
  design?: import('../document/document').DocDesign;
  /**
   * Floating figures' groups and Selection Pane names, by their wp:docPr id. A named figure's
   * wp:docPr carries its name (Word's Selection Pane shows it); `was` is the name it would have
   * had ("Chemweave drawing 3"), which says which of ours it is. `past`: a picture on a page further on (Float.past).
   */
  floats?: Record<number, { group?: number; name?: string; was?: string; past?: true }>;
  /** Don't Ask for This File on the Convert to Figures offer (see DocText.noFigureOffer). */
  noFigureOffer?: true;
}

/** The name of a chart's frame in Word ("Chart 4", 4 its id in our part). */
export const CHART_NAME = 'Chart';

/** The field instruction of a citation: Word shows the numbers written as its result and leaves them alone. */
export const CITE_FIELD = 'ADDIN CHEMILLUSTRATOR_CITE';
/** The field instruction of something of the linked SI (a compound's ID, a label, a page): ` ADDIN CHEMILLUSTRATOR_SI id c-1a2b3c4d `, showing its last text. */
export const SI_FIELD = 'ADDIN CHEMILLUSTRATOR_SI';
/** The instruction of what stands in the text for a part embedded in the file (w:altChunk) that is not shown here: KeptParts.chunks' key after it. */
export const CHUNK_FIELD = 'ADDIN CHEMILLUSTRATOR_EMBEDDED';
/** What it shows. */
export const CHUNK_TEXT = '[Embedded content not shown]';
/** The key of the embedded part a stand-in is for, or null for any other object. */
export function chunkKey(o: DocObject | undefined): string | null {
  return o?.kind === 'field' && o.code === 'word' && o.instr?.startsWith(` ${CHUNK_FIELD} `) ? o.instr.slice(CHUNK_FIELD.length + 2).trim() : null;
}
/** What saving a Word file says of the line for such a part copied from another document, which this one doesn't have. */
export const CHUNK_GONE_NOTE = `"${CHUNK_TEXT}" was copied from another document without the content it stands for, so only its words were saved.`;
/** What saving in a format that can't hold such a part says. */
export const CHUNK_LOST_NOTE = 'Content embedded in this document that is not shown here was left out of the file: save as .docx to keep it.';
/** Which of the two is said when the words for an embedded part are saved in a file that can't hold it: this document has the part, or its line was copied from another. */
export const chunkLostNote = (t: DocText, o: DocObject): string => (t.kept?.chunks?.[chunkKey(o) ?? ''] ? CHUNK_LOST_NOTE : CHUNK_GONE_NOTE);
/** Turned text in a table cell, read. */
export const TURNED_CELLS_NOTE = 'Vertical text in table cells is shown across the cell here. Its direction is kept in the file when saved.';
/** The relationship to a part embedded in the text (ECMA-376 Part 1, 11.3.1 Alternative Format Import Part). */
export const CHUNK_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk';
/** Bookmarks round a bibliography's paragraphs (hidden in Word: they start with _). */
export const BIB_MARK = '_ChemBib';

/** Points to twentieths of a point (twips), Word's measure for page and paragraph settings. */
export const twips = (pt: number): number => Math.round(pt * 20);


/** Word's highlighter colours (w:highlight) and the colours they show. */
export const WORD_HIGHLIGHTS: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000',
  darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
};

const TEXT_DIRS = { tbRl: 'tbRl', btLr: 'btLr', lrTbV: 'lrTbV', tbRlV: 'tbRlV', tbLrV: 'tbLrV', rl: 'tbRl', lr: 'btLr', tbV: 'lrTbV', rlV: 'tbRlV', lrV: 'tbLrV' } as const;
/** The way a cell's text runs (ST_TextDirection, ECMA-376 Part 1, 17.18.93, and Part 4, 14.11.7 for the names Word writes): Word's name for it, none for across the cell. */
export function textDirection(v: string | null | undefined): (typeof TEXT_DIRS)[keyof typeof TEXT_DIRS] | undefined {
  return v && Object.hasOwn(TEXT_DIRS, v) ? TEXT_DIRS[v as keyof typeof TEXT_DIRS] : undefined;
}
