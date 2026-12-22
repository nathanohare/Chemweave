// Opening Word files (.docx) as documents, from the published Office Open XML standard
// (ECMA-376 part 1, WordprocessingML).
//
// Files saved here come back as they were: each structure from the drawing kept with its
// picture, each table as made here (unless its text was changed in Word). Files from Word come
// in with their text and its formatting (worked out through the named styles, as Word does),
// lists, tables, pictures, captions and cross-references, page setup, header, footer and page
// numbers; ChemDraw objects in them keep their look and become structures when opened. What has no
// place here yet is noted in warnings (shown to the person, never refused). Citations and the
// bibliography saved here come back live (the references are in our own part), and so do
// Zotero's, Mendeley's and EndNote's (their items read into the references: live-cites.ts).
// Footnotes and endnotes come in as notes
// typed into here, and a table of figures (a TOC field for captions) as one worked out here.
import { readInkXml } from './ink-xml';
import { contentPartInk, inkChoice } from './inkml';
import { COVER_END_MARK, COVER_FIRST_OFF_MARK, COVER_MARK } from '../document/quick-parts';
import { readDefaultTab, readKeptSettings } from './docx-settings';
import { Doc } from '../model';
import { chiralShown } from '../chem/shown-configuration';
import { groupNumberSource } from '../group-numbers';
import { parseIndex, parseTa, parseToa, parseXe } from '../document/index-toa';
import { ALG_SIDS } from '../document/protect';
import { tidyFx } from '../render/picture-fx';
import { readPictureFx } from './picture-xml';
import { DEFAULT_MARGINS, builtInStyle, resolveTable } from '../document/table-styles';
import { keepDirectBorders, readBorder, readBorders, readLook as readTableLook, readMargins, readRowHeight, readTableFloat, readTableStyle, readTableWidth, sameStyle, styleIsRich } from './docx-table-styles';
import { cleanBorders } from '../document/para-borders';
import { gradFirst, gradientOk } from './docx-write';
import { ACS_1996 } from '../style';
import * as rt from '../richtext';
import { NS, PackageReader, REL, bytesHash, kid, kids, rAttr, fromEmu, fromEmuOr, emuOf, EMU } from './ooxml';
import { hashDistance, pngAverageHash, pngLookHash } from './png-hash';
import { embeddable, obfuscate } from './font-embed';
import { dataUrl, imageSize, pictureMime } from '../render/images';
import { drawingInEmf } from '../render/emf';
import { BULLET_LIBRARY, defaultBullet, LIST_SCHEMES, ListCounter, cleanPara, ownSchemeId } from '../text/paragraphs';
import { SINGLE } from '../text/layout';
import { arialWidth } from '../text-metrics';
import { documentMeasure } from '../text/font-measure';
import { fontClass, hintFontClass, wordFontClass } from '../text/font-standins';
import { OBJECT_CHAR, COMPOUND, compoundSeqs, defaultCharStyles, defaultHeaderFooter, defaultPage, defaultStyles, COL_GAP, FLOAT_GAP, columnsOf, contentsPrint, lookExtent, usedObjects, samePageBorder, MIN_PAPER, withFloat, } from '../document/document';
import { asLinked, linkedHf, linkedInFile, withKeptFirst } from '../document/sections';
import { onlyWithoutNumber } from '../document/hf-bodies';
import { parseFieldInstr, seqShowsOther } from '../document/fields';
import { shownSize } from '../document/doc-layout';
import { NOTE_SCALE, coveringCell, layoutTable, tableColumnLimit, wideTableNote, rowsWithin, LONG_TABLE_NOTE, WORD_MAX_COLS } from '../table';
import { chemdrawCdx, isChemDraw, readEmbedded } from './ole-object';
import { ObjectNotes } from './chemdraw-object';
import { cleanNoteRuns, cmtIds, cmtString } from '../document/comments';
import { BIB_MARK, CHART_NAME, CITE_FIELD, SI_FIELD, OWN_MARK, WORD_HIGHLIGHTS, DOCX_REL, W14_FX, W14_NS, W15_NS, W16CID_NS, W16CEX_NS, fromWordDate, w14Look, DRAWING_NAME, FORMULA_STYLE, MODEL_NS, TABLE_MARK, TABLE_NAME, W_NS } from './docx-base';
import { wordTablePrintMatches, wordChangedCells, chartPrintMatches } from './native-print';
import { citationNumbers, citationTexts, cleanRef } from '../document/references';
import { bibFieldApp, placeRef, readCiteField, readMendeleyTag, styleFromCsl, zoteroStyleOf, MANAGERS } from '../document/live-cites';
import { retypedDiagram } from '../design/diagrams';
import { fmtText, parseRev, revText } from '../document/revisions';
import { parseDesign } from '../document/themes';
import { linkFromTarget, officeTarget } from '../links';
import { hyperlinkParts } from './field-link';
import { MATH_STRUCTURES, mathText, ommlToTex, toOmml } from '../document/math';
import { cleanOptions, knownStyle } from '../document/cite-styles';
import { diagramShapePrints, groupHasOtherShapes, listIndent, sameShapeLook, wspPrint, ownStyleXml, tableText, usedControlIds } from './docx-write';
import { readChart, rethemed, themeColorsOf, withFileBook } from './office-chart';
import { applyColorMods, dmlFraction, themeColorHex } from './dml-color';
import { freshBox, sameBoxData, sizedBox } from '../sheet/chart-box';
import { chartBoxPng } from '../render/chart-box-paint';
import { contentsAlt } from '../accessibility';
import { elementXml, readKeptParts } from './kept-parts';
import { cmlGuid, contentsSig } from './cml';
import { GEOS, GEO_BY_ID, freeformId } from '../design/geo';
import { wordShapePaths } from './word-shape-path';
import { chordLocal } from '../objects';
import { maxOf, minOf } from './min-max';
import { presetColorHex } from '../css-colors';
import { cropFraction, cropKeeps } from '../render/crop';
import { linePoints } from '../text/line-spacing';
/**
 * A lookup table with no prototype: its keys come from names in the file (a style name, a w:jc or
 * w:val value, a picture's extension), and one such as "constructor" or "__proto__" must find
 * nothing rather than an Object property.
 */
const lookup = (o) => Object.assign(Object.create(null), o);
/** Word's text font and size when a file gives none. */
const WORD_FONT = 'Times New Roman';
const WORD_SIZE = 10;
/** The standard styles, by the names Word gives them (in every language). */
const BUILT_IN = lookup({ normal: 'Normal', title: 'Title', caption: 'Caption', ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`heading ${n}`, `Heading${n}`])) });
const OUTLINE = lookup(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Heading${n}`, n])));
/** Word's character styles that are part of how something works (not a look to keep as a style here; our formula style neither). */
const WORD_INNER_CHAR = new Set(['DefaultParagraphFont', 'FootnoteReference', 'EndnoteReference', 'CommentReference', 'PageNumber', 'LineNumber', 'PlaceholderText']);
const TAB_KINDS = lookup({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', decimal: 'decimal' });
const TAB_LEADERS = lookup({ dot: 'dot', middleDot: 'dot', hyphen: 'hyphen', underscore: 'underscore', heavy: 'underscore' });
/** Word's bullets written in symbol fonts (Symbol, Wingdings, Courier New's o), as the characters they show. */
const SYMBOL_BULLETS = lookup({ '\uf0b7': '•', '\uf0a7': '■', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '◆', '\uf0a8': '◆', '\uf06f': '○', o: '○', '\uf0ab': '★', '\uf02d': '–' });
/** VML's named colours a watermark may use. */
const VML_COLOURS = lookup({ silver: '#c0c0c0', gray: '#808080', grey: '#808080', black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00', navy: '#000080', maroon: '#800000', teal: '#008080', purple: '#800080', olive: '#808000', lime: '#00ff00', aqua: '#00ffff', fuchsia: '#ff00ff' });
const JUSTIFY = lookup({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' });
/** VML (Word 2003's drawings, and the fallback Word writes for its newer shapes): the elements that draw something. */
const VML_NS = 'urn:schemas-microsoft-com:vml';
const VML_SHAPES = new Set(['shape', 'rect', 'roundrect', 'oval', 'line', 'polyline', 'arc', 'curve', 'image']);
/** Word's building blocks kept in the file (Quick Parts: its glossary document), and the people who wrote its comments. */
const GLOSSARY_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/glossaryDocument';
const PEOPLE_REL = 'http://schemas.microsoft.com/office/2011/relationships/people';
const EXT_MIME = lookup({ wmf: 'image/x-wmf', emf: 'image/x-emf', tif: 'image/tiff', tiff: 'image/tiff' });
/**
 * The most levels of tables inside table cells read as tables (a real file has a few). A table
 * deeper is read as its paragraphs, one after another: reading a table in a cell goes through the
 * levels by calling itself, so a hostile file of hundreds of them overflowed the stack.
 */
const MAX_TABLE_NESTING = 64;
/**
 * The most levels of blocks and text read inside one another (content controls, custom XML, tracked
 * changes, links, smart tags, text boxes: each calls the reading of what is in it; a real file has a
 * few dozen). Deeper, the paragraphs are read one after another and their text as plain text, found
 * without calling itself, so a hostile file nested thousands deep never overflows the stack.
 */
const MAX_READ_NESTING = 200;
const WARN = {
    links: 'Links were kept as plain text.',
    damagedSettings: 'The settings of this file were damaged and were left out, with any editing restriction (Restrict Editing) the document had; the text was read.',
    damagedPart: 'A part of this file that holds its properties or settings was damaged and was left out; the text was read.',
    damagedStyles: 'The styles of this file were damaged and were left out; the text was read.',
    damagedNumbering: 'The list numbering of this file was damaged and was left out; the text was read.',
    damagedTheme: 'The theme of this file (its theme fonts and colors) was damaged and was left out; the text was read.',
    damagedNotes: 'The footnotes or endnotes of this file were damaged and were left out; the text was read.',
    damagedComments: 'The comments of this file (or their replies and Resolved marks) were damaged and were left out; the text was read.',
    damagedCommentTimes: 'The exact (UTC) times and lasting IDs of this file\'s comments were damaged and were left out; the comments, their replies and Resolved marks were read.',
    damagedHeaders: 'A header or footer of this file was damaged and was left out; the text was read.',
    damagedFonts: 'The font list of this file was damaged and was left out (the fonts it names are used as the system has them); the text was read.',
    cellMarks: 'Index entries and marked citations inside tables drawn as figures were left out (those in tables in the text are kept).',
    notes: 'Footnotes and endnotes inside table cells were left out.',
    cmtWhole: 'Comments on text in a table or a footnote were kept on the whole table or on the note\'s number.',
    cmtMoved: 'Comments on an empty paragraph were kept on the text next to it.',
    cmtLost: 'Comments on empty paragraphs in a file with no text were left out.',
    equations: 'Equations in table cells were kept as plain text.',
    shapes: 'SmartArt and drawn shapes were left out.',
    fills: 'Some fills on Word text boxes and shapes are not supported, so they came in unfilled.',
    boxes: 'Some Word shapes came in as boxes.',
    upright: 'Rotated or flipped text boxes and shapes in this file were automatically aligned upright.',
    nestedTurn: 'A group inside a Word group has its own turn or flip, which was left out: what is in it came in where and as it was before that turn.',
    pathsCut: 'Some Word shapes have more detail than can be kept here, so part of their outline was left out.',
    pathsThinned: 'Some Word shapes have more detail than can be kept here, so their outlines were kept with less detail.',
    chartParts: 'Some charts mix chart types (a line over columns, a second axis): they show as one type.',
    chartCut: 'Some charts have more data than can be kept here, so some of their numbers were left out.',
    chartBook: 'Some charts have a data workbook over 32 MB, which is not kept, so saving writes a new one made from the chart\'s numbers.',
    vmerge: 'Table cells merged down a column were split (merging across a row is kept).',
    nested: 'A table inside a table cell was kept as text.',
    deepTables: `Tables nested more than ${MAX_TABLE_NESTING} levels deep were read as paragraphs: their text is kept, their cells are not.`,
    deepText: `Text nested more than ${MAX_READ_NESTING} levels deep (in content controls, links, tracked changes or text boxes) was read as plain text.`,
    cellObjects: 'Pictures and structures inside table cells were left out.',
    siLinks: 'Compound numbers were added or removed since this file was saved, so their links to the SI were dropped. References ▸ Linked SI links them again.',
    cellBoxes: 'Text boxes inside table cells were left out.',
    wmf: 'Some pictures are in the older Windows Metafile (WMF) format, which can\'t be shown here yet. They are kept, and saved back to Word unchanged.',
    pictureFx: 'Some picture effects (artistic effects, saturation, color temperature) were left off.',
    pictureShape: 'Some pictures are cut to a shape (Crop to Shape) that Chemweave doesn\'t draw, so they show as rectangles.',
    numbering: 'Some numbered lists use numbering that shows here as 1., a., i.',
    citations: 'Citations from a reference manager were kept as plain text.',
    pageText: 'Text after the page number in the header or footer was left out.',
    ole: 'Linked objects (and embedded ones that could not be read) came in as pictures.',
    hfPictures: 'Pictures and tables in the header and footer were left out.',
    pictureWatermark: 'A picture watermark was left out (text watermarks are kept).',
    drawingChanged: 'Some structures were changed in Word (Change Picture) or copied in from another file, so they came in as pictures.',
    diagramChanged: 'Some diagrams were changed in Word (a shape\'s fill, outline or geometry, or a shape added or taken out), so they came in as text boxes and shapes, as Word has them.',
    mirrored: 'Some structures are flipped in Word, so they are shown mirrored, as Word shows them: where one is chiral, the picture shows the other enantiomer of the structure it holds.',
    drawingCrop: 'Cropping and color changes made in Word to some structures aren\'t shown here (the structures stay editable). They are saved back to Word while those structures are unchanged.',
    macros: 'This document has macros (VBA). They are never run here, and they are left out when it is saved.',
    fields: 'Some fields were kept as the text they showed.',
    hidden: 'Hidden text is kept and saved back to Word, but isn\'t shown here.',
    hiddenCells: 'Hidden text in table cells and notes was left out.',
    noteObjects: 'Some pictures, structures, equations, fields (such as page numbers and caption numbers) and other objects inside footnotes and endnotes were left out.',
    manyColumns: 'Sections with more than four columns are shown as one column.',
    pictureKinds: 'Some pictures are in a format that can\'t be shown here, or their file is missing, and were left out.',
    moves: 'Text moved while changes were tracked, without a name for the move, shows as a deletion and an insertion.',
    propChanges: 'Tracked changes to paragraph, section and table formatting were accepted (changes to text and its formatting are kept).',
    rowControls: 'Content controls around whole table rows or cells were left out. The rows and cells in them were kept.',
};
/**
 * `els` pushed onto a stack last first, so the first is taken off first; one at a time, as a list
 * spread into push (`stack.push(...els)`) overflows the stack past about 100,000 (a hostile file's
 * content control can hold more).
 */
function pushReversed(stack, els) {
    for (let i = els.length - 1; i >= 0; i--)
        stack.push(els[i]);
}
/** The choice of contents (mc:AlternateContent) that is all a branch of one holds, or null. */
function soleChoice(branch) {
    const only = branch?.firstElementChild;
    return only && only === branch.lastElementChild && only.localName === 'AlternateContent' ? only : null;
}
/** Text formatting as a file gives it (only what it gives). `color` null is "automatic". */
/**
 * Run properties not read here, by their place in w:rPr (CT_RPr, ECMA-376 part 1, 17.3.2.28): a
 * after strike (17.3.2.23 outline, 17.3.2.31 shadow, emboss, imprint), b after noProof
 * (snapToGrid), c after vanish (webHidden), d after spacing (17.3.2.43 w, character scale),
 * e after u (effect, 17.3.2.4 bdr), f after shd (fitText), g after vertAlign (rtl, cs, 17.3.2.12
 * em), h after lang (eastAsianLayout, specVanish). The legacy shadow is also shown as a shadow.
 */
const KEPT_RPR = lookup({
    outline: 'a', shadow: 'a', emboss: 'a', imprint: 'a', snapToGrid: 'b', webHidden: 'c', w: 'd', effect: 'e', bdr: 'e',
    fitText: 'f', rtl: 'g', cs: 'g', em: 'g', eastAsianLayout: 'h', specVanish: 'h',
});
/**
 * Paragraph properties not read here, by their place in w:pPr (CT_PPrBase, ECMA-376 part 1,
 * 17.3.1.26): a after pageBreakBefore (17.3.1.11 framePr: a text frame or a drop cap), c before
 * spacing (East Asian line breaking, 17.3.1.6 bidi, adjustRightInd, snapToGrid), d after ind
 * (mirrorIndents, suppressOverlap), e after jc (textDirection, textAlignment, textboxTightWrap,
 * 17.3.1.20 outlineLvl). The paragraph's own, written back with it (ParaStyle.wpx).
 */
const KEPT_PPR = lookup({
    framePr: 'a', kinsoku: 'c', wordWrap: 'c', overflowPunct: 'c', topLinePunct: 'c', autoSpaceDE: 'c', autoSpaceDN: 'c', bidi: 'c', adjustRightInd: 'c', snapToGrid: 'c',
    mirrorIndents: 'd', suppressOverlap: 'd', textDirection: 'e', textAlignment: 'e', textboxTightWrap: 'e', outlineLvl: 'e',
});
/** The link on each character of runs (UTF-16 unit), undefined where there is none. */
function linkChars(runs) {
    const out = [];
    for (const r of runs)
        for (let i = 0; i < r.text.length; i++)
            out.push(r.link);
    return out;
}
/** True when two runs lists have no link that differs, or are not of one length of text (nothing to relink); compared run against run, not character by character. */
function sameLinks(a, b) {
    let i = 0, j = 0, ao = 0, bo = 0, differ = false;
    // bounded: each pass takes at least one character off one of the lists, or returns
    for (;;) {
        while (i < a.length && ao >= a[i].text.length) {
            i++;
            ao = 0;
        }
        while (j < b.length && bo >= b[j].text.length) {
            j++;
            bo = 0;
        }
        if (i >= a.length || j >= b.length)
            return !(i >= a.length && j >= b.length && differ);
        if (a[i].link !== b[j].link)
            differ = true;
        const n = Math.min(a[i].text.length - ao, b[j].text.length - bo);
        ao += n;
        bo += n;
    }
}
/**
 * `model`'s runs with the links `theirs` has (the same text, read from Word, where a link address may have been changed);
 * null when the links are the same.
 */
function relinked(model, theirs) {
    // (the saved links as the file gives them back: a character a relationship target can't hold is not an edit)
    // (each run's link once, not once per character; a link that is not text, from a damaged model, is no link)
    const done = new Map();
    const back = (l) => {
        if (typeof l !== 'string')
            return undefined;
        if (l.startsWith('#'))
            return l;
        let t = done.get(l);
        if (t === undefined)
            done.set(l, t = linkFromTarget(officeTarget(l)));
        return t;
    };
    const want = linkChars(theirs);
    if (sameLinks(model.map((r) => ({ ...r, link: back(r.link) })), theirs))
        return null;
    const out = [];
    let at = 0;
    for (const r of model) {
        let from = 0;
        for (let k = 1; k <= r.text.length; k++) {
            if (k < r.text.length && want[at + k] === want[at + from])
                continue;
            const piece = { ...r, text: r.text.slice(from, k) };
            const l = want[at + from];
            if (l === undefined)
                delete piece.link;
            else
                piece.link = l;
            out.push(piece);
            from = k;
        }
        if (!r.text)
            out.push(r);
        at += r.text.length;
    }
    return out;
}
/** The bookmarks of paragraphs folded into one (a drawn table's title lines), each name once, in order; none: undefined. */
function foldedMarks(paras) {
    const names = new Set();
    for (const q of paras)
        for (const n of q.ps.marks ?? [])
            names.add(n);
    return names.size ? [...names] : undefined;
}
/** A paragraph's kept properties (ParaStyle.wpx) with more added. */
function withKept(wpx, more) {
    let k = {};
    try {
        k = wpx ? JSON.parse(wpx) : {};
    }
    catch {
        k = {};
    }
    return JSON.stringify({ ...k, ...more });
}
/** Theme attributes of an element as written (` w:themeColor="accent1" w:themeShade="BF"`). */
function themeAttrs(el, ns, names) {
    return names.map((n) => { const v = el.getAttributeNS(ns, n); return v === null ? '' : ` w:${n}="${v.replace(/[&"<]/g, (ch) => (ch === '&' ? '&amp;' : ch === '"' ? '&quot;' : '&lt;'))}"`; }).join('');
}
/** Paragraph settings one over another (later ones win), their tab stops added up. */
function mergeP(...ps) {
    const out = merge(...ps);
    const tabs = ps.flatMap((p) => p?.tabs ?? []);
    if (tabs.length)
        out.tabs = tabs;
    else
        delete out.tabs;
    // (borders side by side, as Word takes them: a style's or paragraph's own side over the one it is
    // based on, the others its; a side turned off is "none" until the end, where cleanBorders drops it)
    const borders = ps.flatMap((p) => (p?.border ? [p.border] : []));
    if (borders.length)
        out.border = Object.assign({}, ...borders);
    return out;
}
/** The tab stops a paragraph ends up with: each set in turn, a cleared one taken away. */
function finalTabs(p) {
    const out = [];
    for (const t of p.tabs ?? []) {
        const at = out.findIndex((x) => Math.abs(x.pos - t.pos) < 0.5);
        if (at >= 0)
            out.splice(at, 1);
        if (t.kind)
            out.push(t.leader ? { pos: t.pos, kind: t.kind, leader: t.leader } : { pos: t.pos, kind: t.kind });
    }
    out.sort((a, b) => a.pos - b.pos);
    return out.length ? out : undefined;
}
/** Open a Word file. Throws only when the file is not a Word file at all. */
export async function readDocx(bytes, deps = {}) {
    const reader = new DocxReader(bytes, deps);
    const app = deps.keepBibliography ? reader.bibliographyApp() : null;
    if (app)
        reader.keepBib = await deps.keepBibliography(app);
    return reader.read();
}
/**
 * Word kerns letters only where kerning is set (w:kern) and the text is at least that size, so
 * text without it is not kerned (TextRun.noKern).
 */
function noKernOf(r) {
    return !r.kern || (r.size ?? WORD_SIZE) < r.kern ? true : undefined;
}
/** An on/off attribute that is there and on. */
const yes = (v) => v !== null && /^(1|true|on)$/i.test(v);
/**
 * How many of a picture's look bits may change while it is the same picture compressed again
 * (png-hash): of the 256 written now, and of the 64 of a file saved before. (Measured on line
 * drawings: benzene and cyclohexane drawn the same size differ in 5 of 64 bits but 21 of 256, and
 * one picture made smaller and compressed again in 2 of 256.)
 */
const LOOK_BITS_CHANGED = 12, OLD_LOOK_BITS_CHANGED = 6;
const merge = (...xs) => Object.assign({}, ...xs.filter(Boolean));
/**
 * Run properties over the ones they are based on (a style's, the paragraph's…), the later winning.
 * A double strikethrough turned off (dstrike false, with no strikethrough of its own) takes off the
 * double one it is over, and leaves a single one (ECMA-376 Part 1, 17.3.2.9 and 17.3.2.37).
 */
function mergeR(...xs) {
    const out = {};
    for (const x of xs) {
        if (!x)
            continue;
        const had = out.dstrike;
        Object.assign(out, x);
        if (x.dstrike === false && x.strike === undefined && had) {
            out.strike = false;
            out.dstrike = undefined;
        }
    }
    return out;
}
const round = (v, k = 100) => Math.round(v * k) / k;
/** A table's gridSpan or gridBefore: Word allows 63 columns (`most`: a table made here, as wide as it was made), so a damaged count is held to that. */
const gridCount = (v, least, most = WORD_MAX_COLS) => Math.min(most, Math.max(least, Math.trunc(Number(v ?? least)) || least));
class DocxReader {
    deps;
    pkg;
    W = W_NS;
    main = 'word/document.xml';
    warnings = new Set();
    /** What the document's ChemDraw objects had to say when they were read, added up and said once. */
    oleNotes = new ObjectNotes();
    theme = { major: '', minor: '' };
    /** The theme's colours, for showing charts in them (read when the first chart is; null without a theme). */
    chartTheme;
    /** Whether the theme has been looked for (a file with none is looked through once, not for each cell or chart). */
    themeTried = false;
    colorMap;
    /** The document's theme colors (null without a theme part), found once. */
    themeColors() {
        if (!this.themeTried) {
            this.themeTried = true;
            this.chartTheme = themeColorsOf(this.pkg, this.main);
        }
        return this.chartTheme ?? null;
    }
    /** The document's color map (settings.xml's w:clrSchemeMapping: bg1, t1, bg2, t2, the accents and the links, each on one of the theme's colors), read once. */
    schemeMap() {
        if (this.colorMap === undefined) {
            this.colorMap = null;
            const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
            const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'clrSchemeMapping')[0] : null;
            if (el) {
                const map = {};
                for (const k of ['bg1', 't1', 'bg2', 't2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hyperlink', 'followedHyperlink']) {
                    const v = this.a(el, k);
                    if (v)
                        map[k] = v;
                }
                this.colorMap = Object.keys(map).length ? map : null;
            }
        }
        return this.colorMap ?? {};
    }
    dmlMap;
    /**
     * The document's color map as DrawingML's scheme color names (tx1, bg1, accent1, hlink…) on the theme's own (dk1, lt1, accent1, hlink…), for themeColorHex:
     * Word's text and background colors are the theme's dark 1, light 1, dark 2 and light 2 unless the map says other, and a map's value may be any theme color.
     */
    schemeNames() {
        if (!this.dmlMap) {
            const word = this.schemeMap();
            const theme = new Map([['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'], ['hyperlink', 'hlink'], ['followedHyperlink', 'folHlink']]);
            const out = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
            for (const [dml, key] of [['bg1', 'bg1'], ['tx1', 't1'], ['bg2', 'bg2'], ['tx2', 't2'], ['accent1', 'accent1'], ['accent2', 'accent2'], ['accent3', 'accent3'], ['accent4', 'accent4'], ['accent5', 'accent5'], ['accent6', 'accent6'], ['hlink', 'hyperlink'], ['folHlink', 'followedHyperlink']]) {
                const v = Object.hasOwn(word, key) ? word[key] : undefined;
                if (v)
                    out[dml] = theme.get(v) ?? v;
            }
            this.dmlMap = out;
        }
        return this.dmlMap;
    }
    wstyles = new Map();
    defaultPara = 'Normal';
    /** Word's default table style (the one a table that names none is in), if the file has one. */
    defaultTable = null;
    docDefaults = { p: {}, r: {} };
    /** Word's style ids to ours (Word's default paragraph style is our Normal, and so on). */
    idMap = new Map();
    used = new Set();
    abstracts = new Map();
    nums = new Map();
    /** Each list's own changes to its levels (w:lvlOverride): numbers it starts again from, and levels it defines afresh. */
    numOverrides = new Map();
    /** The file's own list definitions (abstractNum, num), kept to write back for lists not changed here (audit G2-13). */
    keptNumbering = { abs: [], nums: [] };
    model = null;
    objects = {};
    nextId = 1;
    out = [];
    drawingStyle = { ...ACS_1996 };
    page = defaultPage();
    /** The first section's page, the document's own (this.page follows the section being read). */
    docPage = defaultPage();
    textW = 468;
    fields = [];
    /** The tracked change the text being read is in (w:ins or w:del), as stored on runs. */
    rev;
    /** The moves whose ranges are open (moved from, moved to): their names, and the range ids that end them. */
    moving = {};
    /** The formatting change (w:rPrChange) on the run being read, as stored on runs. */
    fmt;
    /** Word's comments whose range the text being read is in, and those met so far. */
    cmtOpen = new Set();
    cmtMet = new Set();
    /** Word's comments given to some text here so far (a range with no text in it gives none). */
    cmtCarried = new Set();
    /** The paragraph being read holds a display equation (Word's equation paragraph): centred here. */
    displayMath = false;
    openMarks = new Map();
    /** Every bookmark's name (lower case), for fields that refer to them. */
    allMarks = new Set();
    markSeq = new Map();
    /** Where each open bookmark began (the next object's number then, by its id), and the caption number that ends the text read so far (none once other text follows it): a bookmark ending right after a number it was open for is that number's. */
    markFrom = new Map();
    /** The open bookmarks (by id) that no caption number has come into yet: the next one is theirs. */
    markWait = new Set();
    endSeq = null;
    refs = [];
    /** The section the next paragraph starts (after a section break). */
    breakNext = null;
    /** The file's section properties in order (the last is the body's own, for the last section). */
    sects = [];
    /** The header and footer of the section read last (a section without its own links to it). */
    lastHf = defaultHeaderFooter();
    /** The last linked section with only a first page header and footer of its own, as it looks (none since the last section with its own header and footer). */
    lastFirst;
    /** Whether a section linked to that one has shown a first page of its own (for one kept by the section it is linked to). */
    shownFirst = false;
    /** The first section's header and footer (the document's own). */
    firstHf = null;
    /** The bibliography bookmark open, and the one met in the paragraph being read. */
    bibOpen = null;
    bibMet = null;
    /** A table's notes, written after it as a paragraph, to leave out when the table comes from our own part. */
    pendingNotes = null;
    /** The drawn table (object `id`) whose notes are being read from the lines after it, and the runs of those lines so far. */
    notesLinks = null;
    measure = documentMeasure((t, size, _f, style) => arialWidth(t, size, /bold/.test(style)));
    /** How the footnotes and endnotes are numbered, where not Word's own way. */
    noteFormats = {};
    /** The link the text being read is in (a w:hyperlink or a HYPERLINK field). */
    link;
    /** The part whose relationships links are looked up in (the document, or the notes being read). */
    part = '';
    /** Bookmarks met since the last paragraph was read: they go on the next one. */
    pendingMarks = new Set();
    /** The references: those in our part, then those read from Zotero's, Mendeley's and EndNote's citations. */
    liveRefs = [];
    /** The reference manager whose citations or bibliography the file has (the first met). */
    manager;
    /** Other programs' data in the file (custom XML, custom properties, add-in settings), kept to save back. */
    kept;
    /** Chem4Word's CML parts, by the structure's id (c4w:customXmlPartGuid). */
    cml = new Map();
    /** Other programs' content controls met so far, by the id given them here. */
    controls = {};
    /** The content control round the text being read, and the one round the paragraphs being read. */
    ccRun;
    ccBlock;
    /** A Chem4Word content control being read: its structure goes in place of the first picture in it. */
    c4w = null;
    /** The notes in footnotes.xml and endnotes.xml, by Word's id (read when first needed). */
    noteEls = {};
    /** Keep reference managers' citations and bibliographies as Word showed them (asked on open). */
    keepBib = false;
    /** A manager's bibliography being kept: the runs of each of its paragraphs, as read. */
    capture = null;
    /** Citations and bibliographies kept as Word showed them, by object id. */
    keptCites = [];
    keptBibs = [];
    constructor(bytes, deps) {
        this.deps = deps;
        this.pkg = new PackageReader(bytes);
    }
    /** The reference manager whose bibliography the document has (EndNote, Mendeley, Zotero), or null. */
    bibliographyApp() {
        const main = this.pkg.relOfType('', REL.officeDocument) ?? 'word/document.xml';
        const root = this.pkg.xml(main)?.documentElement;
        if (!root)
            return null;
        // a field's instruction can be split over runs: all of them joined, each field's apart
        const instr = Array.from(root.getElementsByTagNameNS('*', 'instrText')).map((e) => e.textContent ?? '').join('')
            + Array.from(root.getElementsByTagNameNS('*', 'fldSimple')).map((e) => ` ${e.getAttributeNS(this.W, 'instr') ?? e.getAttribute('w:instr') ?? ''} `).join('');
        for (const m of instr.matchAll(/ADDIN\s+(?:EN\.REFLIST|ZOTERO_BIBL|Mendeley\s+Bibliography)\b/gi)) {
            const app = bibFieldApp(m[0]);
            if (app)
                return app;
        }
        const tagged = Array.from(root.getElementsByTagNameNS('*', 'tag')).some((t) => (t.getAttributeNS(this.W, 'val') ?? t.getAttribute('w:val')) === 'MENDELEY_BIBLIOGRAPHY');
        return tagged ? 'mendeley-cite' : null;
    }
    read() {
        const pkg = this.pkg;
        this.main = pkg.relOfType('', REL.officeDocument) ?? 'word/document.xml';
        this.part = this.main;
        const doc = pkg.xml(this.main);
        const root = doc?.documentElement;
        const body = root && kid(root, 'body');
        if (!root || !body)
            throw new Error('This is not a Word document');
        this.W = root.namespaceURI ?? W_NS;
        // (the properties and the settings are optional: a damaged one, an unclosed comment or an entity, costs them, not the document)
        const settingsPath = pkg.relOfType(this.main, DOCX_REL.settings);
        for (const path of [pkg.relOfType('', REL.coreProps), pkg.relOfType('', REL.extendedProps), pkg.relOfType('', REL.customProps), settingsPath]) {
            if (!path)
                continue;
            // (the settings hold Restrict Editing: its loss is said when the damaged part had one, as it is not only a property)
            try {
                pkg.xml(path);
            }
            catch {
                const restricted = path === settingsPath && (pkg.text(path) ?? '').indexOf('documentProtection') >= 0;
                pkg.drop(path);
                this.warn(restricted ? 'damagedSettings' : 'damagedPart');
            }
        }
        this.readTheme();
        this.readStyles();
        this.readNumbering();
        this.readModel();
        this.readKept();
        // a .docm's (or macro-enabled template's) macros, which a .docx can't hold
        if ([...pkg.rels(this.main).values()].some((r) => r.type === REL.vbaProject))
            this.warn('macros');
        // the sections: each paragraph's section properties end a section, the body's the last
        // (not those kept in a tracked change's record of what they were)
        const sects = Array.from(root.getElementsByTagNameNS(this.W, 'sectPr')).filter((e) => e.parentElement?.localName !== 'sectPrChange');
        const last = kids(body, 'sectPr')[0] ?? null;
        this.sects = [...sects.filter((e) => e !== last), ...(last ? [last] : [])];
        const first = this.sects[0] ?? null;
        this.readPage(first);
        this.docPage = this.page;
        this.docBorder = this.pageBorderOf(first);
        const hf = this.readHeaderFooter(first).hf;
        this.lastHf = hf;
        this.firstHf = hf;
        this.blocks(kids(body));
        // (comments on a point in empty paragraphs, with no text anywhere to put them on)
        // (in a document of empty paragraphs only: on the first paragraph's mark, its break, as a comment on just that break)
        if (this.cmtNext.length && this.out.length > 1 && this.out.every((p) => !p.runs.length && !p.table)) {
            const first = this.out[0];
            first.mark = { ...first.mark, cmt: cmtString([...new Set([...cmtIds(first.mark.cmt), ...this.cmtNext])]) };
            for (const id of this.cmtNext)
                this.cmtCarried.add(id);
            this.cmtNext = [];
        }
        if (this.cmtNext.length) {
            this.warn('cmtLost');
            this.cmtNext = [];
        }
        this.trackedOthers(root);
        this.resolveRefs();
        this.joinBibliographies();
        const out = this.assemble(hf, first);
        this.keptValidFor(out);
        this.readPageLook(out, root, first);
        keepUsedMarks(out);
        const props = this.readProps();
        if (props)
            out.props = props;
        for (const n of this.oleNotes.texts())
            this.warnings.add(n);
        return { doc: out, warnings: [...this.warnings] };
    }
    /** The document's properties: title, subject, author and keywords (docProps/core.xml), and company (docProps/app.xml). */
    readProps() {
        const out = {};
        const text = (root, name) => {
            const el = root ? Array.from(root.getElementsByTagNameNS('*', name))[0] : undefined;
            const v = el?.textContent?.trim();
            return v || undefined;
        };
        const corePath = this.pkg.relOfType('', REL.coreProps);
        const core = corePath ? this.pkg.xml(corePath)?.documentElement : null;
        const appPath = this.pkg.relOfType('', REL.extendedProps);
        const app = appPath ? this.pkg.xml(appPath)?.documentElement : null;
        const got = [
            ['title', text(core, 'title')], ['subject', text(core, 'subject')], ['author', text(core, 'creator')],
            ['keywords', text(core, 'keywords')], ['created', text(core, 'created')], ['saved', text(core, 'modified')], ['company', text(app, 'Company')],
        ];
        for (const [k, v] of got)
            if (v)
                out[k] = v;
        return Object.keys(out).length ? out : null;
    }
    /** Word was set to track changes in this document (settings.xml's w:trackRevisions). */
    trackOn() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const st = path ? this.pkg.xml(path) : null;
        const el = st?.getElementsByTagNameNS('*', 'trackRevisions')[0];
        return !!el && this.on(el);
    }
    /** Word's hyphenation settings (settings.xml), or null when it has none. */
    hyphenRead() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const st = path ? this.pkg.xml(path) : null;
        if (!st)
            return null;
        const el = (n) => st.getElementsByTagNameNS('*', n)[0];
        const val = (n) => { const v = Number(el(n)?.getAttributeNS(this.W, 'val') ?? el(n)?.getAttribute('w:val') ?? undefined); return Number.isFinite(v) ? v : undefined; };
        const auto = !!el('autoHyphenation') && this.on(el('autoHyphenation'));
        const limit = val('consecutiveHyphenLimit');
        const zone = val('hyphenationZone');
        const caps = el('doNotHyphenateCaps') ? !this.on(el('doNotHyphenateCaps')) : undefined;
        if (!auto && !limit && zone === undefined && caps === undefined)
            return null;
        return { auto, ...(limit ? { limit } : {}), ...(zone !== undefined ? { zone: zone / 20 } : {}), ...(caps === false ? { caps } : {}) };
    }
    /** Restrict Editing (settings.xml's w:documentProtection, when enforced), with the password's hash as Word keeps it. */
    protection() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'documentProtection')[0] : null;
        if (!el)
            return null;
        const edit = this.a(el, 'edit');
        const enforced = this.a(el, 'enforcement');
        if (!enforced || !['1', 'true', 'on'].includes(enforced) || !edit || !['readOnly', 'comments', 'trackedChanges', 'forms'].includes(edit))
            return null;
        const p = { edit: edit };
        // Word 2010's attribute names, or those of the standard's second edition
        const hash = this.a(el, 'hash') ?? this.a(el, 'hashValue');
        const salt = this.a(el, 'salt') ?? this.a(el, 'saltValue');
        if (hash && salt) {
            const sid = Number(this.a(el, 'cryptAlgorithmSid'));
            const named = this.a(el, 'algorithmName');
            const alg = named ?? Object.keys(ALG_SIDS).find((k) => ALG_SIDS[k] === sid) ?? 'SHA-1';
            // (a spin count of 0 is one: only one not given, or not a count, is Word's 100000)
            const spinText = this.a(el, 'cryptSpinCount') ?? this.a(el, 'spinCount');
            const spin = spinText === null || spinText.trim() === '' ? NaN : Number(spinText);
            Object.assign(p, { hash, salt, alg, spin: Number.isInteger(spin) && spin >= 0 ? spin : 100000 });
        }
        return p;
    }
    /** Tracked changes kept only in part: moves (as a deletion and an insertion), and formatting changes other than to text (accepted). */
    trackedOthers(root) {
        const has = (name) => root.getElementsByTagNameNS(this.W, name).length > 0;
        // (a move's two ends are paired by the name on their ranges)
        if ((has('moveFrom') && !has('moveFromRangeStart')) || (has('moveTo') && !has('moveToRangeStart')))
            this.warn('moves');
        if (['pPrChange', 'sectPrChange', 'tblPrChange', 'trPrChange', 'tcPrChange', 'tblGridChange', 'numberingChange', 'tblPrExChange'].some(has))
            this.warn('propChanges');
    }
    warn(k) {
        this.warnings.add(WARN[k]);
    }
    // ---------------------------------------------------------------- attributes
    a(el, name = 'val') {
        if (!el)
            return null;
        return el.getAttributeNS(this.W, name) ?? el.getAttribute('w:' + name);
    }
    /**
     * The color a shading element (w:shd) fills with, as six hex digits, or null: w:fill when it is
     * a color (Word writes the color it worked out there, beside the theme's), else its theme color
     * (w:themeFill, with w:themeFillTint or w:themeFillShade: ECMA-376 Part 1, 17.3.4; text and background
     * colors through the document's w:clrSchemeMapping) from the document's theme. The tint and shade are worked as
     * DrawingML's, which Word's own colors agree with closely; Word writes w:fill beside them as well.
     */
    shadeFill(shd) {
        if (!shd)
            return null;
        const ok = (v) => (v && /^[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
        const tf = this.a(shd, 'themeFill');
        // (Word writes the color it worked out in w:fill beside the theme's, tint and shade done, and the document's color map: it is what Word shows)
        const explicit = ok(this.a(shd, 'fill'));
        if (tf && !explicit) {
            const theme = this.themeColors();
            // (text and background colors, the accents and the links go through the document's color map: w:clrSchemeMapping; dark and light colors are the theme's own)
            const named = new Map([['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'], ['text1', 'tx1'], ['background1', 'bg1'], ['text2', 'tx2'], ['background2', 'bg2'], ['hyperlink', 'hlink'], ['followedHyperlink', 'folHlink']]);
            const base = theme ? ok(themeColorHex(theme, named.get(tf) ?? tf, this.schemeNames())) : null;
            if (base) {
                const mods = [];
                for (const [attr, op] of [['themeFillTint', 'tint'], ['themeFillShade', 'shade']]) {
                    const v = this.a(shd, attr);
                    if (v && /^[0-9a-f]{1,2}$/i.test(v))
                        mods.push({ localName: op, getAttribute: () => String(Math.round((parseInt(v, 16) / 255) * 100000)) });
                }
                return applyColorMods(base, mods).toLowerCase().replace(/^#/, '');
            }
        }
        return explicit;
    }
    /** A switch (bold, keep with next): on unless it says 0, false or off. */
    on(el) {
        const v = this.a(el);
        return v === null || !/^(0|false|off|none)$/i.test(v);
    }
    /**
     * A cell's width (w:tcW) in points: twentieths of a point (dxa, or no type), or a share of the
     * text's width (pct: fiftieths of a percent, or "50%"; ECMA-376 part 1, 17.18.107 ST_TblWidth).
     * Undefined for auto and nil.
     */
    cellWidth(el) {
        const type = this.a(el, 'type');
        if (type === null || type === 'dxa')
            return this.tw(el, 'w');
        if (type !== 'pct')
            return undefined;
        const v = this.a(el, 'w') ?? '';
        const n = parseFloat(v);
        if (!Number.isFinite(n) || n <= 0)
            return undefined;
        return (this.cellRoom ?? this.textW) * (v.trim().endsWith('%') ? n / 100 : n / 5000);
    }
    /** The width of the table cell being read (a table inside it is measured by it), or null outside a table. */
    cellRoom = null;
    /** A measure in twentieths of a point, in points. */
    tw(el, name) {
        const v = this.a(el, name);
        if (v === null)
            return undefined;
        const n = parseFloat(v);
        return Number.isFinite(n) ? n / 20 : undefined;
    }
    // ---------------------------------------------------------------- theme, styles, lists, our part
    /**
     * An optional part as XML: a damaged one (an unclosed comment, an entity, nested too deep) costs what it holds, said with
     * `note`, not the document, as the properties and settings are read; null when there is none.
     */
    optionalXml(path, note) {
        if (!path)
            return null;
        try {
            return this.pkg.xml(path);
        }
        catch {
            this.pkg.drop(path);
            this.warn(note);
            return null;
        }
    }
    readTheme() {
        const th = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.theme), 'damagedTheme');
        if (!th)
            return;
        const fs = th.getElementsByTagNameNS('*', 'fontScheme')[0];
        this.theme.major = kid(kid(fs, 'majorFont'), 'latin')?.getAttribute('typeface') ?? '';
        this.theme.minor = kid(kid(fs, 'minorFont'), 'latin')?.getAttribute('typeface') ?? '';
    }
    readRPr(el, direct = true) {
        const out = {};
        const fx = [];
        const raw = {};
        for (const c of kids(el)) {
            // Word's run properties not read here (emboss, a text border, character scale...), kept as
            // written by their place among the others (TextRun.wrx)
            const slot = c.namespaceURI === this.W ? KEPT_RPR[c.localName] : undefined;
            if (direct && slot) {
                raw[slot] = (raw[slot] ?? '') + elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
                if (c.localName !== 'shadow')
                    continue;
            }
            // Word 2010's text effects (glow, reflection, 3-D...) set on the text itself, kept as Word
            // wrote them, with what is drawn here read from them (a style's, such as ligatures for
            // the whole document, aren't put on every run)
            if (direct && c.namespaceURI === W14_NS && c.prefix === 'w14' && W14_FX.includes(c.localName)) {
                fx.push(elementXml(c).replaceAll(` xmlns:w14="${W14_NS}"`, ''));
                continue;
            }
            switch (c.localName) {
                case 'rFonts': {
                    const th = this.a(c, 'asciiTheme') ?? this.a(c, 'hAnsiTheme');
                    const f = th ? (/^major/.test(th) ? this.theme.major : this.theme.minor) : null;
                    const font = f || this.a(c, 'ascii') || this.a(c, 'hAnsi');
                    if (font)
                        out.font = font;
                    // the theme's font named (17.3.2.26, 17.18.96), kept beside the font it gives
                    out.thf = th ? themeAttrs(c, this.W, ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme']) : undefined;
                    out.thfv = th ? font || undefined : undefined;
                    break;
                }
                case 'b':
                    out.bold = this.on(c);
                    break;
                case 'i':
                    out.italic = this.on(c);
                    break;
                case 'u': {
                    // the underline's kind and colour (17.3.2.40; single and none are the model's own)
                    const v = this.a(c) ?? 'single';
                    out.underline = v !== 'none';
                    out.ukind = v !== 'none' && v !== 'single' ? v : undefined;
                    const uc = this.a(c, 'color');
                    out.ucolor = uc && /^[0-9a-f]{6}$/i.test(uc) ? `#${uc.toLowerCase()}` : undefined;
                    break;
                }
                case 'sz': {
                    const v = parseFloat(this.a(c) ?? '');
                    if (v > 0)
                        out.size = v / 2;
                    break;
                }
                case 'color': {
                    const v = this.a(c) ?? 'auto';
                    out.color = /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
                    // a theme colour (17.3.2.6), kept beside the colour Word wrote with it
                    const tc = this.a(c, 'themeColor');
                    out.thc = tc ? themeAttrs(c, this.W, ['themeColor', 'themeTint', 'themeShade']) : undefined;
                    out.thcv = tc ? out.color ?? undefined : undefined;
                    break;
                }
                case 'vertAlign': {
                    const v = this.a(c);
                    out.pos = v === 'subscript' ? 'sub' : v === 'superscript' ? 'sup' : 'base';
                    break;
                }
                case 'vanish':
                    out.hidden = this.on(c);
                    break;
                // the proofing language (its Latin text's), and text marked not to be checked
                case 'lang': {
                    const v = this.a(c);
                    if (v)
                        out.lang = v;
                    break;
                }
                case 'noProof':
                    out.noProof = this.on(c);
                    break;
                // raised or lowered from the line (half-points)
                case 'position': {
                    const v = parseFloat(this.a(c) ?? '');
                    if (Number.isFinite(v))
                        out.raise = v / 2;
                    break;
                }
                case 'rStyle': {
                    const id = this.a(c) ?? '';
                    Object.assign(out, this.charStyle(id));
                    // a character style of the person's (or Word's Emphasis, Strong…) is kept as one
                    if (direct && this.keptCharStyle(id)) {
                        out.cstyle = id;
                        this.usedChar.add(id);
                    }
                    break;
                }
                case 'highlight': {
                    const v = this.a(c) ?? 'none';
                    out.highlight = WORD_HIGHLIGHTS[v] ?? null;
                    break;
                }
                case 'shd': {
                    // shading behind the text: kept as a highlight unless a real highlight is set too
                    const f = this.a(c) === 'nil' ? null : this.shadeFill(c);
                    if (out.highlight === undefined || out.highlight === null)
                        out.highlight = f ? `#${f}` : null;
                    // a patterned or theme shading (17.3.2.32, 17.18.78): shown as its fill, written back as
                    // it was while that is the run's colour behind the text (TextRun.wrx 'shd')
                    const pattern = this.a(c) ?? 'clear';
                    if (direct && (!['clear', 'nil', 'solid'].includes(pattern) || c.getAttributeNS(this.W, 'themeFill') !== null || c.getAttributeNS(this.W, 'themeColor') !== null) && out.highlight) {
                        raw.shd = elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
                        raw.shdFill = out.highlight;
                    }
                    break;
                }
                // (one of the two is on at a time, 17.3.2.9: the later one read wins)
                case 'strike':
                    out.strike = this.on(c);
                    out.dstrike = undefined;
                    break;
                // (turned off, it takes off only a double strikethrough: a single one beside it stays; one
                // it is over, from a style, is taken off when the two are put together: mergeR)
                case 'dstrike':
                    if (this.on(c)) {
                        out.strike = true;
                        out.dstrike = true;
                    }
                    else if (out.dstrike) {
                        out.strike = false;
                        out.dstrike = undefined;
                    }
                    else if (out.strike === undefined)
                        out.dstrike = false;
                    break;
                case 'smallCaps':
                    out.smallCaps = this.on(c);
                    break;
                case 'caps':
                    out.allCaps = this.on(c);
                    break;
                // character spacing (twentieths of a point) and kerning taken off
                case 'spacing': {
                    const v = parseFloat(this.a(c) ?? '');
                    out.spacing = Number.isFinite(v) && v ? Math.round((v / 20) * 100) / 100 : undefined;
                    break;
                }
                case 'kern': {
                    const v = Number(this.a(c) ?? 0);
                    out.kern = Number.isFinite(v) && v > 0 ? v / 2 : 0;
                    break;
                }
                // Word 2010's text effects (w14)
                case 'shadow':
                    out.shadow = c.namespaceURI?.includes('2010') ? true : this.on(c) || undefined;
                    break;
                case 'textOutline': {
                    const clr = c.getElementsByTagNameNS('*', 'srgbClr')[0];
                    const v = clr ? (clr.getAttributeNS(clr.namespaceURI, 'val') || clr.getAttribute('w14:val')) : null;
                    const none = c.getElementsByTagNameNS('*', 'noFill').length > 0;
                    if (v && !none && /^[0-9a-f]{6}$/i.test(v)) {
                        out.outline = `#${v.toLowerCase()}`;
                        const w = Number(c.getAttributeNS(c.namespaceURI, 'w') || c.getAttribute('w14:w') || 0);
                        if (w && Math.abs(w / 12700 - 0.75) > 0.01)
                            out.outlineW = Math.round((w / 12700) * 100) / 100;
                    }
                    break;
                }
                case 'textFill': {
                    if (c.getElementsByTagNameNS('*', 'noFill').length) {
                        out.noFill = true;
                        break;
                    }
                    const al = c.getElementsByTagNameNS('*', 'alpha')[0];
                    const v = al ? Number(al.getAttributeNS(al.namespaceURI, 'val') || al.getAttribute('w14:val') || 0) : 0;
                    if (v > 0)
                        out.transparency = Math.round((v / 100000) * 100) / 100;
                    break;
                }
            }
        }
        if (fx.length) {
            out.wfx = fx.join('');
            Object.assign(out, w14Look(out.wfx));
        }
        // (the run's own theme colour and font, with what they give)
        if (direct && out.thc) {
            raw.thc = out.thc;
            raw.thcv = out.thcv ?? '';
        }
        if (direct && out.thf) {
            raw.thf = out.thf;
            raw.thfv = out.thfv ?? '';
        }
        if (Object.keys(raw).length)
            out.wrx = JSON.stringify(raw);
        return out;
    }
    readPPr(el) {
        const out = {};
        for (const c of kids(el)) {
            switch (c.localName) {
                case 'jc': {
                    const j = JUSTIFY[this.a(c) ?? ''];
                    if (j)
                        out.align = j;
                    break;
                }
                case 'framePr': {
                    // a text frame set at the right or in the middle of the margins (a page number in a footer, as older Words made it): its paragraph is aligned there
                    // (a drop cap: w:dropCap "drop" or "margin"; "none" is none, ECMA-376 part 1, 17.18.20)
                    if (isDropCap(c.getAttributeNS(this.W, 'dropCap') ?? c.getAttribute('w:dropCap')))
                        break;
                    const x = c.getAttributeNS(this.W, 'xAlign') ?? c.getAttribute('w:xAlign');
                    const shown = x === 'right' || x === 'outside' ? 'right' : x === 'center' ? 'center' : null;
                    if (shown && !kid(el, 'jc'))
                        out.align = shown;
                    break;
                }
                case 'spacing': {
                    const b = this.tw(c, 'before'), af = this.tw(c, 'after'), line = this.a(c, 'line');
                    // "automatic" spacing (from web pages) is 14 pt
                    if (yes(this.a(c, 'beforeAutospacing')))
                        out.before = 14;
                    else if (b !== undefined)
                        out.before = b;
                    if (yes(this.a(c, 'afterAutospacing')))
                        out.after = 14;
                    else if (af !== undefined)
                        out.after = af;
                    if (line !== null && Number.isFinite(parseFloat(line)))
                        out.line = { v: parseFloat(line), rule: this.a(c, 'lineRule') ?? 'auto' };
                    break;
                }
                case 'ind': {
                    const left = this.tw(c, 'left') ?? this.tw(c, 'start');
                    if (left !== undefined)
                        out.left = left;
                    const right = this.tw(c, 'right') ?? this.tw(c, 'end');
                    if (right !== undefined)
                        out.right = right;
                    const hang = this.tw(c, 'hanging'), first = this.tw(c, 'firstLine');
                    if (hang !== undefined)
                        out.first = -hang;
                    else if (first !== undefined)
                        out.first = first;
                    break;
                }
                case 'keepNext':
                    out.keepNext = this.on(c);
                    break;
                case 'keepLines':
                    out.keepLines = this.on(c);
                    break;
                case 'widowControl':
                    out.widow = this.on(c);
                    break;
                case 'pageBreakBefore':
                    out.pageBreak = this.on(c);
                    break;
                case 'suppressLineNumbers':
                    out.noLineNumbers = this.on(c);
                    break;
                case 'suppressAutoHyphens':
                    out.noHyphen = this.on(c);
                    break;
                case 'outlineLvl': {
                    const v = Number(this.a(c));
                    if (v >= 0 && v <= 9)
                        out.outline = v + 1;
                    break;
                } // (9: body text, which a style can set over a heading's level: 10 here)
                case 'contextualSpacing':
                    out.contextual = this.on(c);
                    break;
                case 'bidi':
                    out.bidi = this.on(c);
                    break;
                case 'pBdr': {
                    const b = {};
                    for (const side of kids(c)) {
                        const name = side.localName === 'start' ? 'left' : side.localName === 'end' ? 'right' : side.localName;
                        if (!['top', 'bottom', 'left', 'right', 'between'].includes(name))
                            continue;
                        const line = readBorder(side, (e, n) => this.a(e, n));
                        // (one turned off, nil or none, is kept as such: it takes away the side of the style it is based on)
                        b[name] = line ?? { style: 'none', w: 0, color: '#000000' };
                    }
                    out.border = b;
                    break;
                }
                case 'shd': {
                    // (w:val nil or none: no shading at all, whatever its fill says)
                    const val = this.a(c);
                    const fill = val === 'nil' || val === 'none' ? null : this.shadeFill(c);
                    out.shade = fill ? `#${fill}` : null;
                    break;
                }
                case 'tabs': {
                    const tabs = [];
                    for (const t of kids(c, 'tab')) {
                        const pos = this.tw(t, 'pos');
                        const v = this.a(t) ?? 'left';
                        if (pos === undefined)
                            continue;
                        if (v === 'clear') {
                            tabs.push({ pos, kind: null });
                            continue;
                        }
                        const kind = TAB_KINDS[v];
                        if (!kind || pos <= 0)
                            continue;
                        const leader = TAB_LEADERS[this.a(t, 'leader') ?? ''];
                        tabs.push(leader ? { pos: round(pos), kind, leader } : { pos: round(pos), kind });
                    }
                    if (tabs.length)
                        out.tabs = tabs;
                    break;
                }
                case 'numPr': {
                    const id = this.a(kid(c, 'numId'));
                    if (id !== null)
                        out.numId = id;
                    const lvl = this.a(kid(c, 'ilvl'));
                    if (lvl !== null)
                        out.ilvl = Number(lvl) || 0;
                    break;
                }
            }
        }
        return out;
    }
    readStyles() {
        const st = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.styles), 'damagedStyles');
        const root = st?.documentElement;
        if (!root)
            return;
        const latent = kid(root, 'latentStyles');
        if (latent)
            this.latentXml = elementXml(latent).replaceAll(` xmlns:w="${W_NS}"`, '');
        const dd = kid(root, 'docDefaults');
        this.docDefaults = { r: this.readRPrPlain(kid(dd, 'rPrDefault', 'rPr')), p: this.readPPr(kid(dd, 'pPrDefault', 'pPr')) };
        for (const s of kids(root, 'style')) {
            const id = this.a(s, 'styleId') ?? '';
            const type = this.a(s, 'type') ?? 'paragraph';
            const name = this.a(kid(s, 'name')) ?? id;
            const ws = {
                id, type, name, basedOn: this.a(kid(s, 'basedOn')) ?? undefined, next: this.a(kid(s, 'next')) ?? undefined,
                isDefault: yes(this.a(s, 'default')), p: {}, r: {}, el: s,
            };
            this.wstyles.set(`${type}:${id}`, ws);
            if (type === 'paragraph' && ws.isDefault)
                this.defaultPara = id;
            if (type === 'table' && ws.isDefault)
                this.defaultTable = id;
        }
        // what each style gives, its own settings over those of the style it is based on
        for (const ws of this.wstyles.values()) {
            ws.p = this.readPPr(kid(ws.el, 'pPr'));
            ws.r = this.readRPrPlain(kid(ws.el, 'rPr'));
        }
        // Word's style ids to ours
        const taken = new Set();
        for (const ws of this.wstyles.values()) {
            if (ws.type !== 'paragraph')
                continue;
            const ours = ws.id === this.defaultPara ? 'Normal' : BUILT_IN[ws.name.toLowerCase()];
            if (ours && ours !== 'Normal' && taken.has(ours))
                continue;
            if (ours) {
                this.idMap.set(ws.id, ours);
                taken.add(ours);
            }
        }
        for (const ws of this.wstyles.values()) {
            if (ws.type !== 'paragraph' || this.idMap.has(ws.id))
                continue;
            let id = ws.id || 'Style';
            while (taken.has(id) || Object.prototype.hasOwnProperty.call(BUILT_IN_IDS, id))
                id += '_';
            this.idMap.set(ws.id, id);
            taken.add(id);
        }
    }
    /** The file's w:latentStyles, kept to write back. */
    latentXml;
    /**
     * The file's styles that aren't styles here, as Word had them, to write back: every one but the
     * defaults (written afresh) and the paragraph styles read as styles here (`styles`, by our ids).
     */
    keptStyles(styles) {
        const out = [];
        for (const ws of this.wstyles.values()) {
            if (ws.isDefault || !ws.id)
                continue;
            if (ws.type === 'paragraph' && (ws.id === this.defaultPara || styles[this.idMap.get(ws.id) ?? '']))
                continue;
            let xml = elementXml(ws.el).replaceAll(` xmlns:w="${W_NS}"`, '');
            // (a character style linked to a paragraph style read here under another id: linked to that id)
            const lk = ws.type === 'character' ? this.a(kid(ws.el, 'link')) : null;
            const ours = lk ? this.idMap.get(lk) : undefined;
            if (lk && ours && ours !== lk && styles[ours])
                xml = xml.replace(/(<w:link w:val=")[^"]*(")/, (_m, a, b) => `${a}${ours.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}${b}`);
            if (ws.type === 'paragraph') {
                xml = xml.replace(/(<w:(?:basedOn|next) w:val=")([^"]*)(")/g, (m, a, v, b) => {
                    const ours = this.idMap.get(v);
                    return ours && ours !== v && styles[ours] ? `${a}${ours.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}${b}` : m;
                });
            }
            out.push({ type: ws.type, id: ws.id, xml });
        }
        return out.length ? out : undefined;
    }
    /** Text formatting without character styles (for the styles themselves). */
    readRPrPlain(el) {
        if (!el)
            return {};
        const clone = el.cloneNode(true);
        for (const c of kids(clone, 'rStyle'))
            clone.removeChild(c);
        return this.readRPr(clone, false);
    }
    /** A style's settings with those of the styles it is based on. */
    chain(type, id) {
        const list = [];
        const seen = new Set();
        for (let s = id ? this.wstyles.get(`${type}:${id}`) : undefined; s && !seen.has(s.id); s = s.basedOn ? this.wstyles.get(`${type}:${s.basedOn}`) : undefined) {
            seen.add(s.id);
            list.unshift(s);
        }
        return { p: mergeP(...list.map((s) => s.p)), r: mergeR(...list.map((s) => s.r)) };
    }
    /** Whether a paragraph style's chain (or lower/upper layers, up to any explicit `fill="auto"` reset) gives a non-white paragraph shading. */
    styleHasShade(id, lower, upper) {
        if (upper?.shade === null)
            return false;
        if (upper?.shade && upper.shade !== '#ffffff')
            return true;
        const seen = new Set();
        for (let s = id ? this.wstyles.get(`paragraph:${id}`) : undefined; s && !seen.has(s.id); s = s.basedOn ? this.wstyles.get(`paragraph:${s.basedOn}`) : undefined) {
            seen.add(s.id);
            if (s.p.shade === null)
                return false;
            if (s.p.shade && s.p.shade !== '#ffffff')
                return true;
        }
        if (lower?.shade === null)
            return false;
        if (lower?.shade && lower.shade !== '#ffffff')
            return true;
        return !!this.docDefaults.p.shade && this.docDefaults.p.shade !== '#ffffff';
    }
    /** Character styles kept as styles here, met in the text. */
    usedChar = new Set();
    /** A character style to keep as one (not Word's working ones, nor those linked to a paragraph style). */
    keptCharStyle(id) {
        const ws = this.wstyles.get(`character:${id}`);
        return !!ws && !WORD_INNER_CHAR.has(id) && id !== FORMULA_STYLE && ws.name !== 'Chemical Formula' && !kid(ws.el, 'link');
    }
    /** The character styles met, as styles here: what each sets. */
    charStylesRead(kept) {
        if (!this.usedChar.size)
            return undefined;
        const own = defaultCharStyles();
        const out = {};
        // (with the styles they are based on, all the way up, where those are kept as styles: a chain is of styles written here)
        const ids = new Set();
        for (const id of this.usedChar) {
            // (Word's link styles only where some text kept is in them: not a contents list's, made again here)
            if (rt.LINK_STYLES.has(id) && !kept(id))
                continue;
            for (let w = id; w && !ids.has(w) && this.keptCharStyle(w); w = this.wstyles.get(`character:${w}`)?.basedOn)
                ids.add(w);
        }
        for (const id of ids) {
            const ws = this.wstyles.get(`character:${id}`);
            const r = this.chain('character', id).r;
            const cs = { id, name: own[id]?.name ?? ws?.name ?? id };
            if (!own[id] && !rt.LINK_STYLES.has(id))
                cs.custom = true;
            if (r.font)
                cs.font = r.font;
            if (r.size)
                cs.size = r.size;
            if (r.bold !== undefined)
                cs.bold = r.bold;
            if (r.italic !== undefined)
                cs.italic = r.italic;
            if (r.underline)
                cs.underline = true;
            if (r.underline && r.ukind)
                cs.ukind = r.ukind;
            if (r.color)
                cs.color = r.color;
            if (r.smallCaps)
                cs.smallCaps = true;
            if (r.allCaps)
                cs.allCaps = true;
            if (r.strike)
                cs.strike = true;
            if (r.thc || r.thf)
                cs.wth = JSON.stringify({ ...(r.thc ? { c: r.thc, cv: r.thcv ?? '' } : {}), ...(r.thf ? { f: r.thf, fv: r.thfv ?? '' } : {}) });
            if (ws?.basedOn && ws.basedOn !== id && ids.has(ws.basedOn))
                cs.basedOn = ws.basedOn;
            out[id] = cs;
        }
        return Object.keys(out).length ? out : undefined;
    }
    charCache = new Map();
    /** What a character style gives; a formula style marks chemical formulas. */
    charStyle(id) {
        let r = this.charCache.get(id);
        if (r)
            return r;
        this.charCache.set(id, {});
        const ws = this.wstyles.get(`character:${id}`);
        r = { ...this.chain('character', id).r };
        if (id === FORMULA_STYLE || ws?.name === 'Chemical Formula')
            r.formula = true;
        this.charCache.set(id, r);
        return r;
    }
    readNumbering() {
        const nb = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.numbering), 'damagedNumbering');
        const root = nb?.documentElement;
        if (!root)
            return;
        const links = new Map();
        for (const an of kids(root, 'abstractNum')) {
            const id = this.a(an, 'abstractNumId') ?? '';
            const levels = [];
            for (const l of kids(an, 'lvl')) {
                const i = Number(this.a(l, 'ilvl') ?? levels.length);
                if (!Number.isInteger(i) || i < 0 || i > 8)
                    continue;
                levels[i] = this.readLevel(l);
            }
            this.abstracts.set(id, levels);
            const link = this.a(kid(an, 'numStyleLink'));
            if (link)
                links.set(id, link);
            // kept as the file has it (17.9.1 abstractNum), unless it names a numbering style or a picture bullet, which aren't kept with it;
            // only one a word processor gave its id (w:nsid, 17.9.13): those written here have none, and are made again on saving
            if (kid(an, 'nsid') && !kid(an, 'numStyleLink') && !kid(an, 'styleLink') && !an.getElementsByTagNameNS(W_NS, 'lvlPicBulletId').length)
                this.keptNumbering.abs.push({ id, xml: elementXml(an).replaceAll(` xmlns:w="${W_NS}"`, '') });
        }
        for (const n of kids(root, 'num')) {
            const numId = this.a(n, 'numId') ?? '';
            this.nums.set(numId, this.a(kid(n, 'abstractNumId')) ?? '');
            const abs = this.a(kid(n, 'abstractNumId')) ?? '';
            if (this.keptNumbering.abs.some((a) => a.id === abs))
                this.keptNumbering.nums.push({ id: numId, abs, xml: elementXml(n).replaceAll(` xmlns:w="${W_NS}"`, '') });
            // a list's own start values (Restart Numbering, Set Numbering Value) and levels
            const starts = new Map(), own = new Map();
            for (const o of kids(n, 'lvlOverride')) {
                const i = Number(this.a(o, 'ilvl'));
                if (!Number.isInteger(i) || i < 0 || i > 8)
                    continue;
                const so = Number(this.a(kid(o, 'startOverride')));
                if (kid(o, 'startOverride') && Number.isFinite(so))
                    starts.set(i, Math.round(so));
                const l = kid(o, 'lvl');
                if (l)
                    own.set(i, this.readLevel(l));
            }
            if (starts.size || own.size)
                this.numOverrides.set(numId, { starts, levels: own });
        }
        // a list that takes its levels from a numbering style
        for (const [id, link] of links) {
            const numId = this.chain('numbering', link).p.numId;
            const target = numId ? this.abstracts.get(this.nums.get(numId) ?? '') : undefined;
            if (target?.length)
                this.abstracts.set(id, target);
        }
    }
    /** A list level (w:lvl). Its start value is 0 when the file gives none, as the standard says. */
    readLevel(l) {
        const start = Number(this.a(kid(l, 'start')) ?? 0);
        const restart = kid(l, 'lvlRestart') ? Number(this.a(kid(l, 'lvlRestart'))) : NaN;
        const rp = this.readRPr(kid(l, 'rPr'));
        const r = { ...(rp.bold !== undefined ? { bold: rp.bold } : {}), ...(rp.italic !== undefined ? { italic: rp.italic } : {}) };
        return {
            ...(Object.keys(r).length ? { r } : {}),
            fmt: this.a(kid(l, 'numFmt')) ?? 'decimal', text: this.a(kid(l, 'lvlText')) ?? '', p: this.readPPr(kid(l, 'pPr')),
            start: Number.isFinite(start) ? Math.round(start) : 0, ...(Number.isFinite(restart) ? { restart: Math.round(restart) } : {}),
        };
    }
    /** The levels a list (numId) uses: those of its abstractNum, with any it defines afresh. */
    levelsOf(numId) {
        const levels = this.abstracts.get(this.nums.get(numId) ?? '');
        const own = this.numOverrides.get(numId)?.levels;
        if (!levels || !own?.size)
            return levels;
        const out = [...levels];
        for (const [i, l] of own)
            out[i] = l;
        return out;
    }
    /**
     * Each numbered item's number as Word counts it (ECMA-376 §17.9): lists that share their levels
     * (an abstractNum) count on together, a list's start override applies where it is first used,
     * a level begins at its start value and starts again after a level above it is used (unless
     * its lvlRestart says otherwise). An item whose number here would differ keeps Word's as its own.
     */
    /**
     * A list item's paragraph, marked when it uses a list kept from the file: which list, its kind and
     * number's look as read, and its indents as read with the paragraph's own w:ind, to tell on saving
     * what was changed (G2-13). Others as they are.
     */
    keptListMark(p) {
        if (!p.num || !p.ps.list || p.ps.cont || !this.keptNumbering.nums.some((n) => n.id === p.num.id))
            return p.ps;
        const key = p.ps.list === 'bullet' ? `b${p.ps.bullet ?? ''}` : `n${p.ps.scheme ?? ''}`;
        return { ...p.ps, wpx: withKept(p.ps.wpx, { num: p.num.id, nk: key, nl: JSON.stringify(p.ps.numLook ?? null), ni: String(p.ps.indent ?? 0), nv: String(p.ps.level ?? 0), nr: String(p.ps.indentRight ?? 0), nd: p.ind ?? '' }) };
    }
    listNumbers(out) {
        if (!out.some((p) => p.num || p.cellNums?.length))
            return;
        const counters = new Map(), pending = new Map();
        const used = new Set();
        // (the last item counted began a count: at a start override, Word's Restart Numbering, or at its
        // level's start, a list of other levels or a level begun again; kept as restart beside its start number)
        let began = false;
        const count = (nm) => {
            began = false;
            const levels = this.levelsOf(nm.id) ?? [];
            const c = counters.get(nm.abs) ?? [], pend = pending.get(nm.abs) ?? [];
            counters.set(nm.abs, c);
            pending.set(nm.abs, pend);
            if (!used.has(nm.id)) {
                used.add(nm.id);
                for (const [l, v] of this.numOverrides.get(nm.id)?.starts ?? [])
                    pend[l] = v;
            }
            const L = nm.ilvl;
            // (a level whose count begins here, at a start override or at its own start, begins afresh in
            // Word even where the item before it here shows the same number: kept as restart too)
            if (pend[L] !== undefined) {
                c[L] = pend[L];
                pend[L] = undefined;
                began = true;
            }
            else if (c[L] === undefined) {
                c[L] = levels[L]?.start ?? 0;
                began = true;
            }
            else
                c[L] = c[L] + 1;
            for (let m = L + 1; m < 9; m++) {
                const r = levels[m]?.restart;
                const after = r === undefined || r > m ? m : r;
                if (after > 0 && L < after)
                    c[m] = undefined;
            }
            return c[L];
        };
        // (in document order: a table's cells' items before what comes after the table)
        const inCells = new Map();
        const cellBegan = new Map(), bodyBegan = new Set();
        const word = out.map((p, at) => {
            for (const e of p.cellNums ?? []) {
                const n = count(e.num);
                if (!e.at.cell)
                    continue;
                const w = inCells.get(e.at.cell) ?? [];
                w[e.idx] = n;
                inCells.set(e.at.cell, w);
                if (began)
                    cellBegan.set(e.at.cell, (cellBegan.get(e.at.cell) ?? new Set()).add(e.idx));
            }
            if (!p.num)
                return undefined;
            const n = count(p.num);
            if (began)
                bodyBegan.add(at);
            return n;
        });
        // each cell's items numbered as Word numbers them (a list carries on from cell to cell)
        for (const [cell, w] of inCells) {
            const ps = cell.paras;
            if (!ps)
                continue;
            // (counted once through: each item is tried on a copy of the count before it, and a change carries on to the items after it)
            const counter = new ListCounter();
            ps.forEach((q, i) => {
                const now = counter.clone().step(q).n;
                if (q.list === 'number' && !q.cont && w[i] !== undefined && w[i] >= 0 && now !== w[i])
                    ps[i] = cleanPara({ ...q, startAt: w[i], restart: cellBegan.get(cell)?.has(i) });
                counter.step(ps[i]);
            });
        }
        // (each change carries on to the items after it, which the one count through them does; the count
        // starts again after a paragraph not in a list)
        const counter = new ListCounter();
        out.forEach((p, i) => {
            const now = counter.clone().step(p.ps).n;
            if (p.ps.list === 'number' && !p.ps.cont && word[i] !== undefined && word[i] >= 0 && now !== word[i])
                p.ps = cleanPara({ ...p.ps, startAt: word[i], restart: bodyBegan.has(i) });
            counter.step(p.ps);
        });
    }
    /**
     * Word's font table: what kind each font is (roman, swiss, modern), so a font this computer
     * doesn't have is drawn with a stand-in of the same kind, serif for serif, as Word does. The
     * table itself (with any fonts embedded in the file) is kept and saved back.
     */
    readFontTable() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.fontTable);
        let root = null;
        root = this.optionalXml(path, 'damagedFonts')?.documentElement;
        if (!root)
            return;
        for (const f of Array.from(root.getElementsByTagNameNS(W_NS, 'font'))) {
            const name = f.getAttributeNS(W_NS, 'name');
            if (!name)
                continue;
            const val = (tag) => f.getElementsByTagNameNS(W_NS, tag)[0]?.getAttributeNS(W_NS, 'val');
            const alt = val('altName');
            const cls = wordFontClass(val('family')) ?? (alt ? fontClass(alt) : null);
            if (cls)
                hintFontClass(name, cls);
            // fonts embedded in the file (obfuscated with their key, ECMA-376 part 1, 17.8.1)
            if (!this.deps.embeddedFont || !path)
                continue;
            const faces = [];
            for (const [tag, bold, italic] of [['embedRegular', false, false], ['embedBold', true, false], ['embedItalic', false, true], ['embedBoldItalic', true, true]]) {
                const el = f.getElementsByTagNameNS(W_NS, tag)[0];
                const id = el ? rAttr(el, 'id') : null;
                const key = el?.getAttributeNS(W_NS, 'fontKey');
                const part = id ? this.pkg.rels(path).get(id) : undefined;
                const bytes = part && !part.external ? this.pkg.bytes(part.target) : null;
                if (!bytes || !key || !/^\{?[0-9A-F]{8}(-?[0-9A-F]{4}){3}-?[0-9A-F]{12}\}?$/i.test(key))
                    continue;
                try {
                    const ttf = obfuscate(bytes, key);
                    // (a font whose maker restricts embedding is left to the computer's own)
                    if (embeddable(ttf))
                        faces.push({ bold, italic, data: ttf });
                }
                catch { /* a damaged font is skipped */ }
            }
            if (faces.length)
                this.deps.embeddedFont(name, faces);
        }
    }
    /** Other programs' data, kept as it is; Chem4Word's structures by their id. */
    readKept() {
        // (first, so a damaged font table, dropped as it is read, is not kept and written back)
        this.readFontTable();
        // (with Word's building blocks stored in the file, and its list of the people who commented)
        this.kept = readKeptParts(this.pkg, { main: this.main, ours: (root) => root.namespaceURI === MODEL_NS, ownProp: (name) => /^ZOTERO_PREF_\d+$/.test(name), theme: true, trees: [GLOSSARY_REL, PEOPLE_REL, DOCX_REL.fontTable] });
        for (const x of this.kept?.xml ?? []) {
            const guid = cmlGuid(x.xml);
            if (guid)
                this.cml.set(guid, x.xml);
        }
        // Word's document variables (settings.xml), which templates and add-ins keep values in
        const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const vars = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'docVars')[0] : undefined;
        if (vars && vars.children.length)
            this.kept = { ...this.kept, vars: elementXml(vars).replaceAll(` xmlns:w="${W_NS}"`, '') };
        // and its ids for the document (Word 2010's and 2013's), which it keeps from save to save
        const settings = path ? this.pkg.xml(path)?.documentElement : undefined;
        const idOf = (ns, re) => { const v = settings?.getElementsByTagNameNS(ns, 'docId')[0]?.getAttributeNS(ns, 'val') ?? ''; return re.test(v) ? v.toUpperCase() : undefined; };
        const w14 = idOf(W14_NS, /^[0-9A-F]{8}$/i), w15 = idOf(W15_NS, /^\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/i);
        if (w14 || w15)
            this.kept = { ...this.kept, docIds: { ...(w14 ? { w14 } : {}), ...(w15 ? { w15 } : {}) } };
        // and the settings this program doesn't set, to write back
        const keptSettings = readKeptSettings(settings);
        if (keptSettings)
            this.kept = { ...this.kept, settings: keptSettings };
        this.defaultTab = readDefaultTab(settings);
    }
    /** The file's default tab stops apart (points), when not Word's 0.5 in. */
    defaultTab = null;
    /**
     * Another program's content control (not a citation manager's): kept with its properties, and
     * given an id here that the runs or paragraphs inside carry. Its id (w:id) is left to be given
     * afresh on saving.
     */
    control(el) {
        const pr = kid(el, 'sdtPr'), end = kid(el, 'sdtEndPr');
        const id = String(Object.keys(this.controls).length + 1);
        // (each element as text declares Word's namespace again: left off, the document declares it)
        const text = (c) => elementXml(c).replaceAll(` xmlns:w="${W_NS}"`, '');
        const all = kids(pr).filter((c) => c.localName !== 'id');
        const isHead = (c) => ['rPr', 'alias', 'tag'].includes(c.localName);
        this.controls[id] = {
            head: all.filter(isHead).map(text).join(''), rest: all.filter((c) => !isHead(c)).map(text).join(''),
            ...(end && end.children.length ? { end: kids(end).map(text).join('') } : {}),
        };
        return id;
    }
    /** The Chem4Word structure a content control shows (its tag is the structure's id, with no prefix), or ''. */
    c4wGuid(el) {
        const tag = this.sdtTag(el);
        return tag && !tag.includes(':') && this.cml.has(tag) ? tag : '';
    }
    /**
     * In a Chem4Word content control, its structure in place of the picture Chem4Word drew for it
     * (Word's shapes, which aren't read here), at that picture's size. False when there is no
     * structure to put there, or the picture is one of our own drawings (saved here before: read
     * from our part, and linked to the structure as it is emitted), or the CML can't be read.
     */
    c4wInstead(el, r, ctx) {
        const c4w = this.c4w;
        if (!c4w || c4w.done || ctx.cell)
            return false;
        const ours = Array.from(el.getElementsByTagNameNS('*', 'docPr')).some((d) => {
            const m = new RegExp(`^${DRAWING_NAME} (\\d+)$`).exec(this.model?.floats?.[Number(d.getAttribute('id'))]?.was ?? d.getAttribute('name') ?? '');
            return !!m && !!this.model?.drawings?.[Number(m[1])]?.contents;
        });
        if (ours)
            return false;
        const text = this.cml.get(c4w.guid);
        const contents = text ? this.deps.cml?.(text, this.drawingStyle) ?? null : null;
        if (!contents)
            return false;
        const ext = Array.from(el.getElementsByTagNameNS('*', 'extent'))[0];
        const vml = Array.from(el.getElementsByTagNameNS('*', 'group')).concat(Array.from(el.getElementsByTagNameNS('*', 'shape')))[0];
        const shown = ext ? { w: fromEmuOr(ext.getAttribute('cx')), h: fromEmuOr(ext.getAttribute('cy')) } : vml ? vmlSize(vml.getAttribute('style') ?? '') : { w: 0, h: 0 };
        const own = this.deps.drawingSize?.(contents, this.drawingStyle);
        const scale = own && own.w > 0 && shown.w > 0 && Math.abs(shownSize(own, 1, this.textW).w - shown.w) > 0.01 * shown.w ? round(shown.w / own.w, 1e4) : undefined;
        this.emitObject(ctx, { kind: 'drawing', contents, scale }, r);
        return true;
    }
    readModel() {
        for (const name of this.pkg.names()) {
            if (!/^customXml\/item\d+\.xml$/i.test(name))
                continue;
            try {
                const d = this.pkg.xml(name)?.documentElement;
                if (!d || d.namespaceURI !== MODEL_NS)
                    continue;
                const m = JSON.parse(d.textContent ?? '');
                if (m?.app !== 'Chem Illustrator')
                    continue;
                this.model = m;
                if (Array.isArray(m.references))
                    this.liveRefs = m.references.map((r) => cleanRef(r));
                if (m.drawingStyle)
                    this.drawingStyle = { ...ACS_1996, ...m.drawingStyle };
                return;
            }
            catch {
                // someone else's part, or ours damaged: the file is read as Word shows it
            }
        }
    }
    // ---------------------------------------------------------------- page
    /** A section's paper, margins and columns. */
    pageOf(sect) {
        const sz = kid(sect, 'pgSz'), mar = kid(sect, 'pgMar');
        const d = defaultPage();
        const get = (el, n, dflt) => Math.abs(this.tw(el, n) ?? dflt);
        let page = {
            w: get(sz, 'w', d.w), h: get(sz, 'h', d.h),
            top: get(mar, 'top', d.top), bottom: get(mar, 'bottom', d.bottom), left: get(mar, 'left', d.left), right: get(mar, 'right', d.right),
            header: get(mar, 'header', d.header), footer: get(mar, 'footer', d.footer),
        };
        // (a page smaller than Word's least paper can't be laid out)
        if (page.w < MIN_PAPER || page.h < MIN_PAPER)
            page = d;
        // columns (Word's equal columns; columns of their own widths are read as equal ones)
        const cols = kid(sect, 'cols');
        const n = Number(this.a(cols, 'num') ?? 1);
        if (n > 1 && n <= 4) {
            page.cols = Math.round(n);
            const gap = this.tw(cols, 'space');
            if (gap !== undefined && Math.abs(gap - COL_GAP) > 0.5)
                page.colGap = gap;
        }
        else if (n > 4)
            this.warn('manyColumns');
        return page;
    }
    /** How a section starts: Word's section type (Next Page when not said). */
    kindOf(sect) {
        const v = this.a(kid(sect, 'type')) ?? 'nextPage';
        return v === 'continuous' ? 'continuous' : v === 'evenPage' ? 'evenPage' : v === 'oddPage' ? 'oddPage' : 'nextPage';
    }
    /** A section's page number format (1, 2, 3 for those not kept here, such as 1-1 or Chinese numbers). */
    numFormatOf(sect) {
        const v = this.a(kid(sect, 'pgNumType'), 'fmt');
        return v === 'lowerRoman' || v === 'upperRoman' || v === 'lowerLetter' || v === 'upperLetter' ? v : 'decimal';
    }
    /** A section's line numbers: Word counts its start from 0 (start="4" is numbered from 5). */
    lineNumbersOf(sect) {
        const el = kid(sect, 'lnNumType');
        const by = Number(this.a(el, 'countBy') ?? 0);
        if (!el || !(by >= 1))
            return undefined;
        const start = Number(this.a(el, 'start') ?? 0);
        const r = this.a(el, 'restart');
        const out = { start: Number.isFinite(start) ? Math.max(0, Math.round(start)) + 1 : 1, countBy: Math.round(by), restart: r === 'continuous' ? 'continuous' : r === 'newSection' ? 'section' : 'page' };
        const d = this.tw(el, 'distance');
        if (d !== undefined && d > 0)
            out.distance = round(d);
        return out;
    }
    /** The section after a paragraph's section properties: how it starts and its own settings. */
    sectionAfter(sect) {
        const at = this.sects.indexOf(sect);
        const next = at >= 0 ? this.sects[at + 1] : undefined;
        if (!next)
            return null;
        const page = this.pageOf(next);
        const out = { kind: this.kindOf(next), page };
        // the page the text after it is on: tables' widths in percent and pictures fitted to the text
        // are measured against this section's text width, not the first section's (coordinators #224)
        this.page = page;
        this.textW = columnsOf(page, Math.max(36, page.w - page.left - page.right)).w;
        const prevHf = this.lastHf;
        const { hf, linked: none, titlePg } = this.readHeaderFooter(next, prevHf);
        // (one with only a first page header and footer of its own, which a linked section's own Different First
        // Page or Number the First Page can say, is linked, so later changes to the section before still show in it)
        const firstOnly = !none && !['header', 'footer'].some((k) => kids(next, `${k}Reference`).some((e) => this.a(e, 'type') !== 'first'));
        let as = firstOnly ? asLinked(prevHf, hf, titlePg, undefined, this.objects) : none ? linkedInFile(prevHf, this.lastFirst ?? prevHf, !!titlePg, this.objects) : null;
        // (or the first page header and footer the section it is linked to kept, where none between has shown another)
        const kept = !as && firstOnly && !this.shownFirst ? withKeptFirst(prevHf, hf) : null;
        if (kept && (as = asLinked(kept, hf, titlePg, undefined, this.objects)))
            Object.assign(prevHf, kept);
        this.shownFirst = !!as && (this.shownFirst || !!linkedHf(prevHf, as.titlePg, as.firstNumber).firstPage);
        const linked = none || !!as;
        if (!linked)
            out.hf = hf;
        else
            Object.assign(out, as);
        // each section has its own page border: kept where it isn't the document's (the first section's)
        const border = this.pageBorderOf(next);
        if (!samePageBorder(border, this.docBorder))
            out.pageBorder = border;
        // (a linked section's header and footer are those of the last section with its own)
        if (!linked) {
            this.lastHf = hf;
            this.lastFirst = undefined;
        }
        else if (!none)
            this.lastFirst = hf;
        const start = Number(this.a(kid(next, 'pgNumType'), 'start'));
        if (this.a(kid(next, 'pgNumType'), 'start') !== null && Number.isFinite(start))
            out.restart = Math.round(start);
        const fmt = this.numFormatOf(next);
        if (fmt !== 'decimal')
            out.format = fmt;
        const lines = this.lineNumbersOf(next);
        if (lines)
            out.lines = lines;
        return out;
    }
    readPage(sect) {
        this.page = this.pageOf(sect);
        this.textW = columnsOf(this.page, Math.max(36, this.page.w - this.page.left - this.page.right)).w;
        // the notes' numbering: the section's, else the document's (settings.xml)
        const sp = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const settings = sp ? this.pkg.xml(sp)?.documentElement ?? null : null;
        const FORMATS = ['decimal', 'lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'chicago'];
        for (const [tag, key, def] of [['footnotePr', 'foot', 'decimal'], ['endnotePr', 'end', 'lowerRoman']]) {
            const v = this.a(kid(kid(sect, tag), 'numFmt')) ?? this.a(kid(kid(settings, tag), 'numFmt'));
            if (v && v !== def && FORMATS.includes(v))
                this.noteFormats[key] = v;
        }
    }
    /** A footnote (or endnote) of the file by Word's id. */
    noteEl(end, id) {
        const k = end ? 'end' : 'foot';
        let m = this.noteEls[k];
        if (!m) {
            m = new Map();
            const path = this.pkg.relOfType(this.main, end ? DOCX_REL.endnotes : DOCX_REL.footnotes);
            const root = this.optionalXml(path, 'damagedNotes')?.documentElement ?? null;
            for (const n of root ? kids(root, end ? 'endnote' : 'footnote') : []) {
                const t = this.a(n, 'type');
                if (!t || t === 'normal')
                    m.set(this.a(n, 'id') ?? '', n);
            }
            this.noteEls[k] = m;
        }
        return id === null ? null : m.get(id) ?? null;
    }
    /**
     * A footnote's or endnote's number in the text: a note here, with the note's text (read as a
     * text box's is, its paragraphs in their own look), less Word's number mark and the space after it.
     */
    noteRef(el, r, ctx, end) {
        if (this.swallowing())
            return;
        if (ctx.cell) {
            this.warn('notes');
            return;
        }
        // (a note's number inside a note, which Word does not make: left out, as a note inside a note's
        // text is; read, a note referring to itself twice, or each to the next twice, took time doubling
        // with each level a hostile file nested)
        if (this.inNote) {
            this.warn('noteObjects');
            return;
        }
        const note = this.noteEl(end, this.a(el, 'id'));
        if (!note)
            return;
        // the note is read apart from the paragraph it is in (its own fields and comments)
        // (bookmarks round the note's number stay with the paragraph it is in: a NOTEREF field points at them)
        const fields = this.fields, cmt = this.cmtOpen, math = this.displayMath, part = this.part, link = this.link, marks = this.pendingMarks;
        this.fields = [];
        this.cmtOpen = new Set();
        this.part = this.pkg.relOfType(this.main, end ? DOCX_REL.endnotes : DOCX_REL.footnotes) ?? part;
        this.link = undefined;
        this.pendingMarks = new Set();
        const met = new Set(this.cmtMet);
        this.inNote = true;
        let got;
        try {
            got = this.boxText(note);
        }
        finally {
            this.inNote = false;
        }
        this.fields = fields;
        this.cmtOpen = cmt;
        this.displayMath = math;
        this.part = part;
        this.link = link;
        this.pendingMarks = marks;
        // text and citations (note styles put them in footnotes); captions and pictures in notes keep no
        // place here, fields kept from Word keep the text they showed, and hidden text is left out
        const runs = got.runs.map((x) => {
            const o = x.obj !== undefined ? this.objects[x.obj] : undefined;
            // a cross-reference: the text Word showed (a note holds no reference of its own here)
            const ref = o?.kind === 'ref' ? this.refs.findIndex((f) => f.id === x.obj) : -1;
            if (ref >= 0) {
                const { obj: _o, ...style } = x;
                const text = this.refs[ref].text;
                this.refs.splice(ref, 1);
                delete this.objects[x.obj];
                return { ...style, text };
            }
            if (o?.kind !== 'field' || (o.code !== 'word' && o.code !== 'hidden'))
                return x;
            const { obj: _o, ...style } = x;
            if (o.code === 'word')
                this.warn('fields');
            else
                this.warn('hiddenCells');
            return { ...style, text: o.code === 'word' ? o.text ?? '' : '' };
        }).filter((x) => {
            if (x.obj === undefined || this.objects[x.obj]?.kind === 'cite')
                return true;
            this.warn('noteObjects');
            return false;
        }).map(({ cmt: _c, ...x }) => x);
        // (what comes between the number and the text: kept when it isn't Word's one space)
        const lead = /^[ \t]*/.exec(runs.map((x) => x.text).join(''))[0];
        while (runs.length && /^[ \t]/.test(runs[0].text)) {
            const text = runs[0].text.replace(/^[ \t]+/, '');
            if (text) {
                runs[0] = { ...runs[0], text };
                break;
            }
            if (runs.length === 1) {
                runs[0] = { ...runs[0], text: '' };
                break;
            }
            runs.shift();
        }
        this.emitObject(ctx, { kind: 'note', ...(end ? { end: true } : {}), runs: rt.normalizeRuns(ownFormulaPos(runs)), paras: got.paras, ...(lead !== ' ' ? { lead } : {}) }, { ...r, pos: 'sup' }, true);
        // comments on the note's text go on its number
        this.cmtOnObject(met, this.piece(ctx).runs);
    }
    /** Whether a footnote's or endnote's text is being read (noteRef). */
    inNote = false;
    // ---------------------------------------------------------------- the text
    /** How many levels of blocks and text are being read inside one another (MAX_READ_NESTING). */
    readDepth = 0;
    /**
     * The paragraphs inside `els` (a table nested too deep, or blocks), in document order, those of
     * their tables and controls among them; found without calling itself. Of a choice of contents
     * (mc:AlternateContent) only the branch read anyway (alternate) is gone into, and a table row
     * deleted with tracked changes on is left out, as when the change is accepted.
     */
    flatParas(els) {
        const out = [];
        const stack = [];
        pushReversed(stack, els);
        while (stack.length) {
            const e = stack.pop();
            if (e.localName === 'p') {
                out.push(e);
                continue;
            }
            if (e.localName === 'AlternateContent') {
                pushReversed(stack, kids(this.alternate(e)));
                continue;
            }
            if (e.localName === 'tr' && kid(kid(e, 'trPr'), 'del'))
                continue;
            // (text deleted or moved away while Word tracked changes: left out, as blocksAt leaves it)
            if (e.localName === 'del' || e.localName === 'moveFrom')
                continue;
            for (let c = e.lastElementChild; c; c = c.previousElementSibling)
                stack.push(c);
        }
        return out;
    }
    /** Block content: paragraphs, tables and the containers round them. */
    blocks(els) {
        // (nested too deep: the paragraphs, one after another, their text plain: inline)
        if (this.readDepth >= MAX_READ_NESTING) {
            this.warn('deepText');
            for (const p of this.flatParas(els))
                this.paragraph(p);
            return;
        }
        this.readDepth++;
        try {
            this.blocksAt(els);
        }
        finally {
            this.readDepth--;
        }
    }
    blocksAt(els) {
        for (const el of els) {
            switch (el.localName) {
                // (a bookmark ending between paragraphs does not end the caption number of the one before)
                case 'p':
                    this.paragraph(el);
                    this.endSeq = null;
                    break;
                case 'tbl': {
                    // comments on text in its cells (which keep no comment marks here) go on the whole table
                    const met = new Set(this.cmtMet), n = this.out.length;
                    // (points from an empty paragraph before it, waiting for text: the table is that text)
                    const waiting = this.inCell ? [] : this.cmtNext;
                    if (!this.inCell)
                        this.cmtNext = [];
                    this.table(el);
                    if (!this.inCell && this.out.length > n)
                        this.cmtOnObject(met, this.out[this.out.length - 1].runs, waiting);
                    else if (!this.inCell)
                        this.cmtNext.unshift(...waiting);
                    break;
                }
                case 'sdt': {
                    if (this.sdtTag(el) === 'MENDELEY_BIBLIOGRAPHY') {
                        const id = this.managedBibliography();
                        // kept as Word had it: its paragraphs become the bibliography's entries
                        if (this.keepBib && !this.capture) {
                            this.capture = { id, paras: [] };
                            this.blocks(kids(kid(el, 'sdtContent')));
                            this.keepEntries();
                        }
                        break;
                    }
                    // another program's content control round paragraphs (Chem4Word's structure, a template's field): kept round them
                    const before = this.ccBlock, c4w = this.c4w;
                    this.ccBlock = this.control(el);
                    const guid = this.c4wGuid(el);
                    if (guid)
                        this.c4w = { guid, done: false };
                    this.blocks(kids(kid(el, 'sdtContent')));
                    this.ccBlock = before;
                    this.c4w = c4w;
                    break;
                }
                case 'customXml':
                case 'ins':
                case 'moveTo':
                case 'smartTag':
                    this.blocks(kids(el));
                    break;
                case 'moveFromRangeStart':
                case 'moveToRangeStart':
                case 'moveFromRangeEnd':
                case 'moveToRangeEnd':
                    this.moveRange(el);
                    break;
                case 'AlternateContent':
                    this.blocks(kids(this.alternate(el)));
                    break;
                case 'bookmarkStart':
                    this.markStart(el);
                    break;
                case 'bookmarkEnd':
                    this.markEnd(el);
                    break;
            }
        }
    }
    /** Mendeley Cite's bibliography (a content control of paragraphs): ours, worked out here, in a paragraph of its own. */
    managedBibliography() {
        this.manager ??= 'mendeley-cite';
        const id = this.nextId++;
        this.objects[id] = { kind: 'bib' };
        const base = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
        const ps = cleanPara({ section: this.takeBreak() });
        this.out.push({ ps, runs: [{ ...this.runStyle(base), obj: id, text: OBJECT_CHAR }], mark: this.runStyle(base), style: 'Normal', contextual: false });
        return id;
    }
    /**
     * A manager's bibliography kept as Word had it: each paragraph read is an entry, its number (the
     * text before the first tab, when short) apart from its text, which keeps its italics, bold,
     * underlining, small capitals, raised and lowered text and links.
     */
    keepEntries() {
        const cap = this.capture;
        this.capture = null;
        if (!cap)
            return;
        const o = this.objects[cap.id];
        if (o?.kind !== 'bib')
            return;
        const entries = [];
        for (const runs of cap.paras) {
            const text = runs.map((r) => r.text).join('');
            if (!text.trim())
                continue;
            // the number before a tab ("1.", "(1)", "[1]"), or a number such as "(1)" before a space
            const tab = text.indexOf('\t');
            const spaced = /^\s*(\(\d+[a-z]?\)|\[\d+[a-z]?\]|\d+[a-z]?\.)[ \u00a0\t]+/.exec(text);
            const label = tab >= 0 && tab <= 12 ? text.slice(0, tab).trim() : spaced?.[1] ?? '';
            let skip = tab >= 0 && tab <= 12 ? tab + 1 : spaced?.[0].length ?? 0;
            const pieces = [];
            for (const r of runs) {
                let t = r.text;
                if (skip > 0) {
                    const n = Math.min(skip, t.length);
                    t = t.slice(n);
                    skip -= n;
                }
                if (!t)
                    continue;
                const pc = { text: t, ...(r.italic ? { italic: true } : {}), ...(r.bold ? { bold: true } : {}), ...(r.underline ? { underline: true } : {}), ...(r.smallCaps ? { smallCaps: true } : {}), ...(r.sup ? { sup: true } : {}), ...(r.sub ? { sub: true } : {}), ...(r.link ? { link: r.link } : {}) };
                const last = pieces[pieces.length - 1];
                if (last && !!last.italic === !!pc.italic && !!last.bold === !!pc.bold && !!last.underline === !!pc.underline && !!last.smallCaps === !!pc.smallCaps && !!last.sup === !!pc.sup && !!last.sub === !!pc.sub && last.link === pc.link)
                    last.text += pc.text;
                else
                    pieces.push(pc);
            }
            if (pieces.length) {
                pieces[0].text = pieces[0].text.replace(/^[ \t]+/, '');
                pieces[pieces.length - 1].text = pieces[pieces.length - 1].text.replace(/[ \t]+$/, '');
            }
            entries.push({ label, pieces: pieces.filter((pc) => pc.text) });
        }
        this.objects[cap.id] = { ...o, live: { ...o.live, entries, for: '' } };
        this.keptBibs.push(cap.id);
    }
    /** Kept citations and bibliographies stand while the document cites what it does now (every reference cited, in order). */
    keptValidFor(t) {
        if (!this.keptCites.length && !this.keptBibs.length)
            return;
        let all = [...citationNumbers(t).keys()].join(' ');
        // (a file saved in No Markup has the numbers its text has without what was deleted: they stand for those citations only)
        const gone = (r) => parseRev(r.rev)?.kind === 'del';
        const fresh = { ...t, objects: Object.fromEntries(Object.entries(t.objects).map(([k, o]) => [k, o.kind === 'cite' ? { ...o, live: undefined } : o])) };
        const accepted = [...citationNumbers(fresh, gone).keys()].join(' ');
        if (accepted !== all) {
            const nums = (s) => (s ?? '').match(/\d+/g)?.join(' ') ?? '';
            const whole = citationTexts(fresh), left = citationTexts(fresh, gone);
            const kept = this.keptCites.filter((id) => left.has(id));
            const fits = (texts) => kept.every((id) => { const o = t.objects[id]; return o?.kind === 'cite' && nums(o.live?.text) === nums(texts.get(id)); });
            // (or, where the citations' numbers fit both, its bibliography has an entry for each reference cited without what was deleted, and not for each cited with it)
            const count = (s) => s.split(' ').filter(Boolean).length;
            const listsLeft = this.keptBibs.length > 0 && this.keptBibs.every((id) => { const o = t.objects[id]; return o?.kind === 'bib' && o.live?.entries?.length === count(accepted); }) && count(accepted) !== count(all);
            if (fits(left) && (listsLeft || (kept.length && !fits(whole))))
                all = accepted;
        }
        for (const id of this.keptCites) {
            const o = t.objects[id];
            if (o?.kind === 'cite' && o.live)
                t.objects[id] = { ...o, live: { ...o.live, all } };
        }
        for (const id of this.keptBibs) {
            const o = t.objects[id];
            if (o?.kind === 'bib' && o.live)
                t.objects[id] = { ...o, live: { ...o.live, for: all } };
        }
    }
    /** The part of a choice of contents (mc:AlternateContent) to read: the plain one meant for older programs. */
    alternate(el) {
        // ink drawn in Word: its lines (their fallback is a picture of them)
        const ink = inkChoice(el);
        // (in a table's cell, which holds no ink here, the picture is what shows)
        if (ink && !el.closest('tc') && this.wordInk(ink))
            return ink.closest('Choice');
        // Word 2010's text boxes (wps) are read from the choice itself; their fallback is an older shape
        const choice = kid(el, 'Choice');
        // (so are its shapes without text: their fallback is a VML rect, line or oval, never read)
        if (choice && /(^|\s)wps(\s|$)/.test(choice.getAttribute('Requires') ?? '') && choice.getElementsByTagNameNS('*', 'wsp').length)
            return choice;
        // one of our diagrams as a group of shapes (Word puts an older shape in place of our picture when it saves)
        if (choice && /(^|\s)wpg(\s|$)/.test(choice.getAttribute('Requires') ?? '') && Array.from(choice.getElementsByTagNameNS('*', 'docPr')).some((d) => new RegExp(`^${DRAWING_NAME} \\d+$`).test(this.model?.floats?.[Number(d.getAttribute('id'))]?.was ?? d.getAttribute('name') ?? '')))
            return choice;
        // Word's own group of pictures, shapes and text boxes: read from the group, where each is (the older shape keeps only the first well,
        // and the shape reader never sees a VML fallback)
        if (choice && /(^|\s)wpg(\s|$)/.test(choice.getAttribute('Requires') ?? '') && pictureGroup(choice))
            return choice;
        // Word 2016's newer charts (histograms, box charts): their fallback is only a picture
        if (choice && /(^|\s)cx\d*(\s|$)/.test(choice.getAttribute('Requires') ?? '') && Array.from(choice.getElementsByTagNameNS('*', 'graphicData')).some((g) => /chartex/.test(g.getAttribute('uri') ?? '')))
            return choice;
        return kid(el, 'Fallback') ?? choice;
    }
    /** The ink object a w14:contentPart shows; null for one that isn't ink floating over the page (one in line with the text is its picture). */
    wordInk(part) {
        const box = part.closest('anchor'), xfrm = kid(part, 'xfrm'), ext = kid(xfrm, 'ext') ?? kid(box, 'extent'), pr = kid(box, 'docPr');
        const said = { ...(pr?.getAttribute('descr') ? { descr: pr.getAttribute('descr') } : {}), ...(pr?.getAttribute('title') ? { title: pr.getAttribute('title') } : {}) };
        return box ? contentPartInk(this.pkg, this.part, part, { w: fromEmuOr(ext?.getAttribute('cx')), h: fromEmuOr(ext?.getAttribute('cy')), ...xfrmTurn(xfrm), ...said }) : null;
    }
    /**
     * Where a floating drawing (wp:anchor) is: its place from the margin, page or paragraph, and
     * how text wraps round it. Null for places that can't be kept (then it goes in the line).
     * `look` is its frame and shadow, which our place includes and Word's leaves out.
     */
    floatOf(anchor, look, w) {
        const [l, t] = lookExtent(look ?? undefined);
        const H = kid(anchor, 'positionH'), V = kid(anchor, 'positionV');
        const hFrom = H?.getAttribute('relativeFrom') ?? 'column';
        const vFrom = V?.getAttribute('relativeFrom') ?? 'paragraph';
        // (an offset that is no length, text or past ST_Coordinate's range, is none: the figure is aligned as one with no offset is)
        const off = (el) => { const o = kid(el, 'posOffset'); const n = o ? fromEmu(o.textContent ?? '0') : NaN; return Number.isFinite(n) ? n : null; };
        const pg = this.page;
        let x = off(H);
        let align;
        if (x === null) {
            // aligned rather than placed: left, centre or right of the margins (or the page)
            const a = kid(H, 'align')?.textContent ?? 'left';
            if ((a === 'left' || a === 'center' || a === 'right') && (hFrom === 'margin' || hFrom === 'page' || hFrom === 'column'))
                align = a;
            const room = hFrom === 'page' ? pg.w : this.textW;
            x = a === 'center' ? (room - w) / 2 : a === 'right' || a === 'outside' ? room - w : 0;
        }
        let y = off(V) ?? 0;
        const xFrom = hFrom === 'page' ? 'page' : undefined;
        // from the left of the margin (columns and characters are near enough to it)
        if (hFrom === 'leftMargin' || hFrom === 'insideMargin')
            x -= pg.left;
        if (hFrom === 'rightMargin' || hFrom === 'outsideMargin')
            x += pg.w - pg.right - pg.left;
        // (the top margin's area starts at the page's top edge, so an offset from it is from the page: 20.4.3.5 ST_RelFromV)
        let yFrom = vFrom === 'page' || vFrom === 'topMargin' ? 'page' : vFrom === 'margin' ? 'margin' : undefined;
        if (vFrom === 'bottomMargin') {
            yFrom = 'page';
            y += pg.h - pg.bottom;
        }
        const kind = kids(anchor).map((k) => k.localName).find((n) => n.startsWith('wrap')) ?? 'wrapNone';
        const wrap = kind === 'wrapTopAndBottom' ? 'topBottom'
            : kind === 'wrapNone' ? (yes(anchor.getAttribute('behindDoc')) ? 'behind' : 'front')
                : 'square';
        const fl = { wrap, x: round(x - l), y: round(y - t) };
        // the side the text goes (Word's wrapText): left out for the wider side, "largest", as laid out here
        const side = wrap === 'square' ? kids(anchor).find((k) => k.localName === kind)?.getAttribute('wrapText') : null;
        if (side === 'bothSides' || side === 'left' || side === 'right')
            fl.side = side;
        if (align)
            fl.align = align;
        const fx = effectBeyond(anchor, look ?? undefined);
        if (fx)
            fl.effect = fx;
        if (xFrom)
            fl.xFrom = xFrom;
        if (yFrom)
            fl.yFrom = yFrom;
        // the room kept from the text on each side (Word's own figures: 0.13 in at the sides, none above and below)
        const dist = (k) => Math.max(0, fromEmuOr(anchor.getAttribute(k) ?? '0'));
        const L = dist('distL');
        if (Math.abs(L - FLOAT_GAP) > 0.5)
            fl.gap = round(L);
        const g = fl.gap ?? FLOAT_GAP;
        const T = dist('distT'), B = dist('distB'), R = dist('distR');
        if (Math.abs(T - g) > 0.05)
            fl.gapTop = round(T);
        if (Math.abs(B - g) > 0.05)
            fl.gapBottom = round(B);
        if (Math.abs(R - g) > 0.05)
            fl.gapRight = round(R);
        // hidden in the Selection Pane; its group and name, kept with our data
        const pr = kid(anchor, 'docPr');
        Object.assign(fl, this.paneOf(pr, anchor));
        const kept = this.model?.floats?.[Number(pr?.getAttribute('id'))];
        if (kept?.group !== undefined)
            fl.group = kept.group;
        // which is drawn over which: worked out once every figure is read
        const rh = Number(anchor.getAttribute('relativeHeight'));
        if (Number.isFinite(rh))
            this.stack.push({ fl, rh, seq: this.stackSeq++, sub: 0 });
        return fl;
    }
    /**
     * A figure's name and hidden mark in Word's Selection Pane: its name as Word has it (renamed there
     * too), else as kept with our data; in a file not saved here, Word's own name, whatever it is.
     */
    paneOf(pr, box) {
        const out = {};
        if (yes(pr?.getAttribute('hidden') ?? null))
            out.hidden = true;
        const kept = this.model?.floats?.[Number(pr?.getAttribute('id'))];
        const shown = pr?.getAttribute('name');
        if (kept?.was !== undefined && shown && shown !== kept.was)
            out.name = shown;
        else if (kept?.name)
            out.name = kept.name;
        // (in a file saved here, a name that isn't one this program gives: given or changed in Word)
        else if ((!kept || kept.was === undefined) && shown && (ownName(pr, box) || !this.model || !givenName(shown)))
            out.name = shown;
        return out;
    }
    /** The floating figures read, with their place in Word's stack (wp:anchor's relativeHeight). */
    stack = [];
    /** The anchors read so far (a tie in relativeHeight is the order of the text; a group's members stay together, in the group's own order). */
    stackSeq = 0;
    /** The floating figures' order in the stack, kept only where it isn't the order of the text. */
    restack() {
        const s = this.stack;
        // (by place in the stack, then anchor, then member: members of one group are never split by another anchor with the same relativeHeight)
        const by = (a, b) => a.rh - b.rh || a.seq - b.seq || a.sub - b.sub;
        if (s.every((x, i) => i === 0 || by(s[i - 1], x) <= 0))
            return;
        [...s].sort(by).forEach((x, z) => { x.fl.z = z; });
    }
    /**
     * A text box's paragraphs, read as the document's are. `styled` keeps each paragraph's style
     * (a table cell's or text box's); `look` is what the table's style gives a cell's paragraphs.
     */
    boxText(content, styled = false, look = null, cell = false) {
        // (a stray section break inside doesn't change the page the body after it is measured on)
        // (and comments on a point waiting for text stay where they are: in the body, or in here)
        // (a text box or a note in a table cell is not measured by the cell: only the cell's own text is)
        // (nor is a content control round the paragraph, text or table holding it the box's, note's or
        // cell's own: its own controls are read in it, as a cell's are)
        const out = this.out, brk = this.breakNext, was = this.cellLook, page = this.page, textW = this.textW, next = this.cmtNext, room = this.cellRoom;
        const cc = { block: this.ccBlock, run: this.ccRun, c4w: this.c4w };
        // (bookmarks and a clearing paragraph waiting for the next paragraph are the text's, not the box's or cell's)
        const wait = { marks: this.pendingMarks, clear: this.clearNext };
        // (and so are a drawn table's notes waiting to be told from the paragraphs after it: a text box's own lines are not them)
        const notesWait = this.pendingNotes, linksWait = this.notesLinks;
        this.pendingNotes = null;
        this.notesLinks = null;
        this.pendingMarks = new Set();
        this.clearNext = false;
        this.out = [];
        this.cmtNext = [];
        this.cellLook = look;
        this.ccBlock = undefined;
        this.ccRun = undefined;
        this.c4w = null;
        if (!cell)
            this.cellRoom = null;
        let cmtLeft = [];
        // (bookmarks still waiting for a paragraph at the end of the box: put on its last one, not dropped)
        let unplaced = new Set();
        try {
            this.blocks(kids(content));
        }
        finally {
            this.pendingNotes = notesWait;
            this.notesLinks = linksWait;
            this.cellLook = was;
            cmtLeft = this.cmtNext;
            this.cmtNext = next;
            this.cellRoom = room;
            this.ccBlock = cc.block;
            this.ccRun = cc.run;
            this.c4w = cc.c4w;
            unplaced = this.pendingMarks;
            this.pendingMarks = wait.marks;
            this.clearNext = wait.clear;
        }
        const got = this.out;
        if (unplaced.size) {
            const last = got[got.length - 1];
            // (each list as a set: very many names in one paragraph are not scanned for each)
            if (last) {
                const have = new Set(last.ps.marks);
                last.ps = cleanPara({ ...last.ps, marks: [...(last.ps.marks ?? []), ...[...unplaced].filter((n) => !have.has(n))] });
            }
            else {
                this.pendingMarks = new Set([...wait.marks, ...unplaced]);
            }
        }
        this.out = out;
        this.breakNext = brk;
        this.page = page;
        this.textW = textW;
        const runs = [];
        got.forEach((p, i) => {
            if (i > 0)
                runs.push({ ...got[i - 1].mark, text: '\n' });
            for (const q of p.runs)
                runs.push(q);
        });
        if (!runs.length)
            runs.push({ ...(got[0]?.mark ?? {}), text: '' });
        // a table cell's list items, in order with those of tables in it, which Word counts with the
        // lists round the table (F2b-R05); and each item of a list kept from the file marked as in the text
        const at = {}, nums = [];
        if (cell)
            got.forEach((p, i) => {
                for (const n of p.cellNums ?? [])
                    nums.push(n);
                if (p.num && p.ps.list && !p.ps.cont) {
                    nums.push({ num: p.num, at, idx: i });
                    p.ps = this.keptListMark(p);
                }
            });
        return { cmtLeft, runs: rt.normalizeRuns(ownFormulaPos(runs)), nums, paras: got.map((p) => { const q = cleanPara(p.ps); if (!styled)
                delete q.style; delete q.pageBreak; delete q.section; return q; }) };
    }
    /** What the style of the table whose cell is being read gives its paragraphs (null outside a cell). */
    cellLook = null;
    /** Reading a table cell with a color under its paragraphs (its own fill, or its table style's). */
    cellShaded = false;
    /** A paragraph's own properties not read here, as written, by their place (KEPT_PPR; undefined: none). */
    keptPPr(pPr, framed = false) {
        const raw = {};
        for (const c of kids(pPr)) {
            if (c.namespaceURI !== this.W)
                continue;
            const slot = KEPT_PPR[c.localName];
            // (a frame read as ParaStyle.frame is written from it)
            if (framed && c.localName === 'framePr')
                continue;
            if (slot)
                raw[slot] = (raw[slot] ?? '') + elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
            // what is shown here another way, kept to write back as Word had it:
            switch (c.localName) {
                // automatic spacing (17.3.1.33), shown as 14 pt
                case 'spacing':
                    if (yes(this.a(c, 'beforeAutospacing')))
                        raw.asb = '1';
                    if (yes(this.a(c, 'afterAutospacing')))
                        raw.asa = '1';
                    break;
                // an alignment shown as another (distribute as justified, 17.18.44)
                case 'jc': {
                    const v = this.a(c) ?? '';
                    if (v && !['left', 'start', 'center', 'right', 'end', 'both'].includes(v))
                        raw.jc = v;
                    break;
                }
                // bar tabs (17.3.1.37), which draw a line and aren't tab stops here
                case 'tabs': {
                    const bars = kids(c, 'tab').filter((t) => this.a(t) === 'bar').map((t) => elementXml(t).replace(/ xmlns:w="[^"]*"/g, '')).join('');
                    if (bars)
                        raw.bar = bars;
                    break;
                }
                // each border's own distance from the text (17.3.1.24, in points)
                case 'pBdr': {
                    const sp = {};
                    for (const side of kids(c)) {
                        const v = this.a(side, 'space');
                        const n = side.localName === 'start' ? 'left' : side.localName === 'end' ? 'right' : side.localName;
                        if (v !== null)
                            sp[n] = v;
                    }
                    if (Object.keys(sp).length)
                        raw.bsp = JSON.stringify(sp);
                    break;
                }
                case 'contextualSpacing':
                    if (this.on(c))
                        raw.ctx = '1';
                    break;
            }
        }
        return Object.keys(raw).length ? JSON.stringify(raw) : undefined;
    }
    /** A paragraph's own and its style's formatting. */
    paraProps(pPr) {
        const sid = this.a(kid(pPr, 'pStyle')) ?? this.defaultPara;
        const style = this.wstyles.has(`paragraph:${sid}`) ? sid : this.defaultPara;
        const ch = this.chain('paragraph', style);
        const direct = this.readPPr(pPr);
        // a table cell's: its table style's settings come after the document's defaults, before the paragraph style (ECMA-376 part 1, 17.7.2)
        const tbl = this.cellLook;
        const p = mergeP(this.docDefaults.p, tbl?.p, ch.p, direct);
        const base = mergeR(this.docDefaults.r, tbl?.r, ch.r);
        const mark = mergeR(base, this.readRPr(kid(pPr, 'rPr')));
        return { style, p, direct, base, mark };
    }
    /** The style of the paragraph being read. */
    paraStyleNow = '';
    /**
     * A line of a table of contents as Word last wrote it: the first text of each level gives how
     * that level looks (Word writes its entries with their own formatting, which shows until the
     * table is updated there).
     */
    tocLook(text, r, para) {
        const f = [...this.fields].reverse().find((x) => x.tocId !== undefined);
        // (Word's built-in "toc 1" to "toc 9", by its name, whatever the id in another language)
        const name = this.wstyles.get(`paragraph:${this.paraStyleNow}`)?.name ?? this.paraStyleNow;
        const level = Number(/^toc\s*([1-9])$/i.exec(name)?.[1] ?? /^toc\s*([1-9])$/i.exec(this.paraStyleNow)?.[1] ?? 0);
        const o = f ? this.objects[f.tocId] : undefined;
        const seen = `${f?.tocId}:${level}`;
        if (!level || o?.kind !== 'toc' || !text.trim() || r.hidden || this.tocSeen.has(seen))
            return;
        this.tocSeen.add(seen);
        // only what the entry's own formatting changes from its style (none in contents saved here)
        const own = {};
        if (r.font && r.font !== para.font)
            own.font = r.font;
        if (r.size && r.size !== para.size)
            own.size = r.size;
        if (!!r.bold !== !!para.bold)
            own.bold = !!r.bold;
        if (!!r.italic !== !!para.italic)
            own.italic = !!r.italic;
        if (!Object.keys(own).length)
            return;
        const look = [...(o.look ?? [])];
        while (look.length < level - 1)
            look.push(null);
        look[level - 1] = own;
        this.objects[f.tocId] = { ...o, look };
    }
    /** The levels of each table of contents whose look has been read. */
    tocSeen = new Set();
    /** A paragraph that only clears the figures floating beside it was met: the next paragraph starts below them (ParaStyle.clear). */
    clearNext = false;
    paragraph(el) {
        // (a bookmark ending in this paragraph's text does not end a caption number of the one before)
        this.endSeq = null;
        // a paragraph holding only Word's clearing break (as this program writes ParaStyle.clear, docx-write.ts CLEAR_PARA): the next one's `clear`
        if (!this.capture && !this.cellLook && isClearPara(el)) {
            this.clearNext = true;
            return;
        }
        // (a page break the paragraph before ended with)
        const carried = this.pageNext;
        const pPr = kid(el, 'pPr');
        const { style, p: own, direct, base, mark } = this.paraProps(pPr);
        this.paraStyleNow = style;
        // a section ends with this paragraph: the next one starts a new page unless the section break says otherwise
        const sect = kid(pPr, 'sectPr');
        const ctx = { base, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
        const bibBefore = this.bibOpen;
        this.bibMet = null;
        // a kept bibliography's paragraph: its text goes to the bibliography's entries
        if (this.capture)
            this.capture.paras.push([]);
        const inToc = this.fields.some((f) => f.toc) || !!this.capture;
        this.displayMath = false;
        if (this.cmtNext.length) {
            ctx.pend = this.cmtNext.map((id) => ({ id, piece: ctx.pieces[0], at: 0, moved: true }));
            this.cmtNext = [];
        }
        this.inline(kids(el), ctx);
        this.cmtSettle(ctx);
        // the contents' own lines (and the paragraph its field ends in): left out
        const sectionBreak = () => { if (sect)
            this.breakNext = this.sectionAfter(sect); };
        // a page break that ends the paragraph, with only its mark after it: Word (2013 on) keeps the
        // mark on the break's page, so the next page starts with the next paragraph, not an empty line
        const last = ctx.pieces[ctx.pieces.length - 1];
        let popped = false;
        if (ctx.pieces.length > 1 && last.pageBreak && !last.runs.length && !last.colBreak && !last.xe && !last.ta && !sect
            && el.nextElementSibling?.localName === 'p' && this.compatMode() >= 15) {
            ctx.pieces.pop();
            popped = true;
        }
        // (and a paragraph that holds only a page break: its empty line stays on the page before)
        else if (ctx.pieces.length === 1 && last.pageBreak && !last.runs.length && !last.soft && !last.colBreak && !last.xe && !last.ta && !sect
            && el.nextElementSibling?.localName === 'p' && this.compatMode() >= 15) {
            last.pageBreak = false;
            popped = true;
        }
        if (inToc && ctx.pieces.every((pc) => !pc.runs.length)) {
            sectionBreak();
            return;
        }
        const bib = bibBefore ?? this.bibMet ?? undefined;
        const text = ctx.pieces.map((pc) => rt.plainText(pc.runs)).join('\n');
        // (a text box or other object in a line of a table's notes isn't one of the notes' words)
        const noteText = ctx.pieces.map((pc) => rt.plainText(pc.runs.filter((q) => q.obj === undefined))).join('\n');
        // the empty paragraph Word needs after a table to hold a section break: the break is kept, the paragraph isn't
        if (sect && !text && this.out[this.out.length - 1]?.table && ctx.pieces.length === 1) {
            this.breakNext = null;
            sectionBreak();
            return;
        }
        // a table's notes written after it (by this program): the table has them already
        if (this.pendingNotes !== null) {
            const notes = this.pendingNotes;
            this.pendingNotes = null;
            if (text === notes[0] || noteText === notes[0]) {
                // (each line of its notes is a paragraph: the rest are still to come)
                if (notes.length > 1)
                    this.pendingNotes = notes.slice(1);
                const nl = this.notesLinks;
                if (nl) {
                    if (nl.lines++)
                        nl.got.push({ text: '\n' });
                    for (const pc of ctx.pieces)
                        for (const q of pc.runs)
                            if (q.obj === undefined)
                                nl.got.push(q);
                    if (notes.length === 1) {
                        this.notesLinks = null;
                        const relink = nl.table.notes ? relinked(nl.table.notes, nl.got) : null;
                        if (relink) {
                            const contents = this.deps.tableDrawing?.({ ...nl.table, notes: relink }, this.drawingStyle) ?? this.tableDrawing({ ...nl.table, notes: relink });
                            this.objects[nl.id] = { kind: 'drawing', contents };
                        }
                    }
                }
                // (a text box or other object in the line is not the notes' words, and not lost: it is a paragraph of its own after the table)
                if (text === notes[0]) {
                    sectionBreak();
                    return;
                }
                ctx.pieces = ctx.pieces.map((pc) => ({ ...pc, runs: pc.runs.filter((q) => q.obj !== undefined) })).filter((pc) => pc.runs.length);
                if (!ctx.pieces.length) {
                    sectionBreak();
                    return;
                }
            }
        }
        this.used.add(style);
        const ours = this.idMap.get(style) ?? 'Normal';
        const size = mark.size ?? WORD_SIZE;
        // the numbering's indents come between the style's and the paragraph's own
        const numId = own.numId;
        const levels = numId && numId !== '0' ? this.levelsOf(numId) : undefined;
        const ilvl = Math.max(0, Math.min(8, own.ilvl ?? 0));
        const level = levels?.[ilvl];
        const p = level ? mergeP(this.docDefaults.p, this.cellLook?.p, this.chain('paragraph', style).p, level.p, direct) : own;
        let list;
        let scheme, bullet;
        if (level && levels && level.fmt !== 'none') {
            list = level.fmt === 'bullet' ? 'bullet' : 'number';
            if (list === 'number') {
                const sc = schemeFor(levels, ilvl);
                if (sc === null)
                    this.warn('numbering');
                else if (sc)
                    scheme = sc;
            }
            else {
                const b = SYMBOL_BULLETS[level.text] ?? level.text;
                if (b !== defaultBullet(ilvl) && BULLET_LIBRARY.includes(b))
                    bullet = b;
            }
        }
        // a paragraph that carries on the list item above (Shift+Enter), as written here: our hidden
        // bookmark (CONT_MARK) beside Word's "no numbering" (list 0, which is all it means for any
        // other paragraph: ECMA-376 Part 1, 17.9.18) and the indent it was written with, straight
        // after a list item. Its indent or numbering changed in Word since: a paragraph as Word has it.
        let cont = false;
        const dn = kid(pPr, 'numPr'), prev = this.out[this.out.length - 1], ind = kid(pPr, 'ind');
        const contAt = ownMark(this.a.bind(this), kids(el, 'bookmarkStart'), 'Cont');
        if (!list && contAt !== null && dn && this.a(kid(dn, 'numId')) === '0' && kid(dn, 'ilvl') && (this.a(ind, 'left') ?? this.a(ind, 'start')) === contAt
            && (this.a(ind, 'firstLine') ?? '0') === '0' && !this.a(ind, 'hanging') && prev && !prev.table && prev.ps.list) {
            list = prev.ps.list;
            scheme = prev.ps.scheme;
            bullet = prev.ps.bullet;
            cont = true;
        }
        const firstSize = ctx.pieces[0].runs.find((r) => r.obj === undefined)?.size ?? size;
        // (a negative indent, into the margin, as Word has it: Layout ▸ Indent Left below 0)
        let indent = p.left ?? 0;
        if (list)
            indent = Math.max(0, indent - listIndent({ list, level: ilvl }, firstSize).left);
        const brk = this.takeBreak();
        // a frame of paragraphs as this program writes them (ParaStyle.frame), in the body; others are kept as Word had them
        const fr = kid(pPr, 'framePr');
        const frame = !this.capture && !this.cellLook && inBody(el) ? frameOf(fr, (n) => this.a(fr, n)) : undefined;
        // (white shading kept only over a color it covers: a shaded cell's, or its style's; worked out only for white)
        const underShade = p.shade === '#ffffff' && (this.cellShaded || this.styleHasShade(style, this.cellLook?.p, level?.p));
        const ps = {
            style: ours === 'Normal' ? undefined : ours,
            align: p.align && p.align !== 'left' ? p.align : this.displayMath && !p.align ? 'center' : undefined,
            spaceBefore: round(p.before ?? 0), spaceAfter: round(p.after ?? 0),
            // spacing in points stays in points for the paragraph (its style takes the nearest multiple)
            ...(p.line && p.line.rule !== 'auto' ? { linePt: linePoints(round(p.line.v / 20)), lineRule: p.line.rule === 'exact' ? 'exact' : 'atLeast' } : { line: this.lineOf(p, size) }),
            indent: round(indent), indentRight: p.right ? round(p.right) : undefined, firstLine: list ? undefined : round(p.first ?? 0), keepNext: p.keepNext,
            keepLines: p.keepLines || undefined, noWidow: p.widow === false || undefined, rtl: p.bidi || undefined,
            pageBreak: p.pageBreak, section: brk, list, level: list ? ilvl : undefined, noLineNumbers: p.noLineNumbers, noHyphen: p.noHyphen || undefined,
            tabs: finalTabs(p), scheme, bullet,
            border: cleanBorders(p.border), shade: p.shade && (p.shade !== '#ffffff' || underShade) ? p.shade : undefined,
            wpx: this.keptPPr(pPr, !!frame),
            clear: this.clearNext || undefined,
            frame,
        };
        this.clearNext = false;
        // the number as Word draws it: in the paragraph mark's bold and italic (its style's, unless the
        // mark sets its own), then the list level's; kept where that isn't the style's
        if (list === 'number' && level) {
            const bold = level.r?.bold ?? !!mark.bold, italic = level.r?.italic ?? !!mark.italic;
            const look = { ...(bold !== !!base.bold ? { bold } : {}), ...(italic !== !!base.italic ? { italic } : {}) };
            if (Object.keys(look).length)
                ps.numLook = look;
        }
        const markStyle = this.runStyle({ ...mark, cstyle: undefined });
        const mrEl = kid(kid(pPr, 'rPr'), 'ins') ?? kid(kid(pPr, 'rPr'), 'del');
        const markRevOf = mrEl ? revText({ kind: mrEl.localName === 'ins' ? 'ins' : 'del', author: this.a(mrEl, 'author') ?? '', date: this.a(mrEl, 'date') ?? '' }) : undefined;
        ctx.pieces.forEach((pc, i) => {
            let q = { ...ps };
            if (i > 0) {
                q.pageBreak = pc.pageBreak || undefined;
                q.colBreak = pc.colBreak || undefined;
                // (the section break and the clearing break belong to the paragraph's start, not each of its lines)
                delete q.section;
                delete q.clear;
                if (pc.soft) {
                    // a line break inside a paragraph: the next line as a paragraph of its own that carries on
                    // this one (no space between them, and saved back in the same Word paragraph)
                    q.soft = true;
                    if (list)
                        q.cont = true;
                }
            }
            else {
                if (pc.pageBreak || carried)
                    q.pageBreak = true;
                if (pc.colBreak)
                    q.colBreak = true;
                if (cont)
                    q.cont = true;
                if (this.pendingMarks.size) {
                    q.marks = [...this.pendingMarks];
                    this.pendingMarks = new Set();
                }
            }
            if (pc.xe)
                q.xe = pc.xe;
            if (pc.ta)
                q.ta = pc.ta;
            if (this.ccBlock)
                q.cc = this.ccBlock;
            q = cleanPara(q);
            // the paragraph mark inserted or deleted while Word tracked changes (on the last piece: the real mark)
            const mr = i === ctx.pieces.length - 1 ? markRevOf : undefined;
            const num = i === 0 && list && !cont && numId ? { id: numId, abs: this.nums.get(numId) ?? '', ilvl } : undefined;
            const indEl = num ? kid(pPr, 'ind') : null;
            this.out.push({ ps: q, runs: ownFormulaPos(pc.runs), mark: markStyle, style: ours, contextual: !!p.contextual, bib, ...(mr ? { markRev: mr } : {}), ...(num ? { num, ind: indEl ? elementXml(indEl).replaceAll(` xmlns:w="${W_NS}"`, '') : '' } : {}) });
        });
        this.pageNext = popped;
        sectionBreak();
    }
    /** A page break the paragraph before ended with, which starts this one's page. */
    pageNext = false;
    /** Word's compatibility mode (settings.xml): 15 for Word 2013 and later, 12 for files that don't say. */
    compatMode() {
        if (this.compat === null) {
            const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
            const set = path ? Array.from(this.pkg.xml(path)?.getElementsByTagNameNS('*', 'compatSetting') ?? []) : [];
            const mode = set.find((c) => c.getAttributeNS(this.W, 'name') === 'compatibilityMode' || c.getAttribute('w:name') === 'compatibilityMode');
            this.compat = Number(mode?.getAttributeNS(this.W, 'val') ?? mode?.getAttribute('w:val')) || 12;
        }
        return this.compat;
    }
    compat = null;
    takeBreak() {
        const b = this.breakNext;
        this.breakNext = null;
        return b ?? undefined;
    }
    /** Line spacing as a multiple of single (Word's "exactly" and "at least" turned into the nearest multiple). */
    lineOf(p, size) {
        if (!p.line)
            return undefined;
        let m;
        if (p.line.rule === 'auto')
            m = p.line.v / 240;
        else {
            m = p.line.v / 20 / (SINGLE * size);
            if (p.line.rule === 'atLeast')
                m = Math.max(1, m);
        }
        m = round(Math.max(0.5, Math.min(5, m)));
        return m === 1 ? undefined : m;
    }
    /** The formatting of a run of text as this program keeps it (always with its font and size). */
    runStyle(r) {
        const formula = !!r.formula;
        return rt.cleanStyle({
            font: r.font ?? WORD_FONT, size: r.size ?? WORD_SIZE, bold: r.bold, italic: r.italic, underline: r.underline,
            ukind: r.underline ? r.ukind : undefined, ucolor: r.underline ? r.ucolor : undefined,
            strike: r.strike, dstrike: r.strike && r.dstrike ? true : undefined, smallCaps: r.smallCaps, allCaps: r.allCaps, cstyle: r.cstyle,
            spacing: r.spacing, noKern: noKernOf(r), kernAt: r.kern && r.kern > 1 ? r.kern : undefined, noFill: r.noFill, transparency: r.transparency, outline: r.outline, outlineW: r.outlineW, shadow: r.shadow, wfx: r.wfx, wrx: r.wrx,
            lang: r.lang && r.lang.toLowerCase() !== (this.docDefaults.r.lang ?? 'en-US').toLowerCase() ? r.lang : undefined, noProof: r.noProof, raise: r.raise || undefined,
            color: r.color ?? undefined, highlight: r.highlight ?? undefined, formula: formula || undefined,
            // (in formula style too: a run's own subscript or superscript is kept where formula style
            // wouldn't put the text there, an isotope's mass or a charge's number raised by hand; see
            // ownFormulaPos, which takes it off again where formula style does the same; coordinators #224)
            sub: r.pos === 'sub' || undefined, sup: r.pos === 'sup' || undefined,
        });
    }
    piece(ctx) {
        return ctx.pieces[ctx.pieces.length - 1];
    }
    /** Inside a field's instruction, or the result of a caption number or reference (which are worked out here). */
    swallowing(skipTop = false) {
        const n = this.fields.length - (skipTop ? 1 : 0);
        for (let i = 0; i < n; i++)
            if (this.fields[i].phase === 'instr' || this.fields[i].swallow)
                return true;
        return false;
    }
    /** Whether text read now is deleted text (Word's w:del or w:moveFrom while it tracked changes). */
    revDeleted() {
        return this.rev !== undefined && parseRev(this.rev)?.kind === 'del';
    }
    emitText(ctx, text, r) {
        if (!text)
            return;
        const top = this.fields[this.fields.length - 1];
        // (text deleted while Word tracked changes is no longer part of a field's result: it keeps its
        // mark in the text, but the result kept for the field is what Word shows once changes are accepted)
        // (a field deleted whole keeps its result, so rejecting the deletion brings it back as it was)
        const shown = !r.hidden && (!!top?.gone || !this.revDeleted());
        if (shown && top?.cite !== undefined && top.phase === 'result')
            top.text += text;
        let props = r;
        if (r.font && /^symbol$/i.test(r.font)) {
            // text in the Symbol font: the Greek letters and signs it shows
            const plain = text.replace(/[\uF000-\uF0FF]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000));
            text = rt.fromSymbolFont(plain);
            props = { ...r, font: ctx.base.font };
        }
        if (shown && (top?.ref || top?.form !== undefined || top?.kept !== undefined) && top.phase === 'result')
            top.text += text;
        // (a caption number kept as Word had it, its result in hidden text: the number it cached is kept, and it stays hidden)
        // (hidden text is gathered apart, and is the number's only if no shown text comes with it: Word shows the shown text alone; text deleted while Word
        // tracked changes is not in it, and a result of nothing but such text is an empty one; spaces shown beside hidden text do not unhide it)
        if (top?.kept !== undefined && top.phase === 'result' && this.objects[top.kept]?.kind === 'seq') {
            if (r.hidden) {
                if (top.gone || !this.revDeleted()) {
                    top.hidSeen = true;
                    top.hidText = (top.hidText ?? '') + text;
                }
            }
            else if (shown && /\S/.test(text))
                top.visSeen = true;
        }
        if (this.swallowing()) {
            this.tocLook(text, r, ctx.base);
            return;
        }
        this.endSeq = null;
        // (hidden text in a manager's bibliography being gathered is left out, as before)
        if (r.hidden) {
            if (!this.capture)
                this.hiddenText(ctx, text, props);
            return;
        }
        const run = { ...this.runStyle(props), ...(this.rev ? { rev: this.rev } : {}), ...(this.fmt ? { fmt: this.fmt } : {}), ...this.cmtMark(ctx), ...(this.link ? { link: this.link } : {}), ...this.ccMark(ctx), text };
        if (this.capture) {
            this.capture.paras[this.capture.paras.length - 1]?.push(run);
            return;
        }
        this.piece(ctx).runs.push(run);
    }
    /** The hidden text met last (its object and look), which hidden text right after it joins. */
    lastHidden = null;
    /**
     * Hidden text (Word's Hidden font setting, w:vanish): not shown here, but kept in the text as
     * a field of its own that shows nothing, so saving writes it back as hidden text.
     */
    hiddenText(ctx, text, r) {
        if (ctx.cell) {
            this.warn('hiddenCells');
            return;
        }
        const key = JSON.stringify([this.runStyle(r), this.rev, this.fmt, this.link, this.ccRun, [...this.cmtOpen]]);
        const runs = this.piece(ctx).runs;
        const last = runs[runs.length - 1];
        const prev = this.lastHidden && last?.obj === this.lastHidden.id && this.lastHidden.key === key ? this.objects[last.obj] : undefined;
        if (prev?.kind === 'field' && prev.code === 'hidden') {
            prev.text = (prev.text ?? '') + text;
            return;
        }
        const id = this.emitObject(ctx, { kind: 'field', code: 'hidden', text }, r, true);
        this.lastHidden = id === null ? null : { id, key };
        this.warn('hidden');
    }
    /** Where a Word link goes: a web page or file (through the part's relationships), or a bookmark here. */
    hyperlinkOf(el) {
        const anchor = this.a(el, 'anchor');
        const id = rAttr(el, 'id');
        const rel = id ? this.pkg.rels(this.part).get(id) : undefined;
        if (rel)
            return linkFromTarget(rel.target) + (anchor ? `#${anchor}` : '');
        return anchor ? `#${anchor}` : undefined;
    }
    // ---------------------------------------------------------------- comments
    cmtMark(ctx) {
        if (ctx.cell || !this.cmtOpen.size)
            return {};
        for (const id of this.cmtOpen)
            this.cmtCarried.add(id);
        return { cmt: cmtString(this.cmtOpen) };
    }
    cmtRange(el) {
        const id = Number(this.a(el, 'id'));
        if (!Number.isInteger(id) || id < 0)
            return;
        if (el.localName === 'commentRangeStart') {
            this.cmtOpen.add(id);
            this.cmtMet.add(id);
        }
        else
            this.cmtOpen.delete(id);
    }
    /**
     * Comments met while reading a table's cells or a note's text, which keep no marks of their own
     * here: put on the table's or the note's character in the text (`runs`, its last object run).
     */
    cmtOnObject(before, runs, carried = []) {
        const met = [...this.cmtMet].filter((id) => !before.has(id));
        const inside = [...met, ...carried];
        if (!inside.length)
            return;
        let i = runs.length - 1;
        while (i >= 0 && runs[i].obj === undefined)
            i--;
        if (i < 0)
            return;
        runs[i] = { ...runs[i], cmt: cmtString([...new Set([...cmtIds(runs[i].cmt), ...inside])]) };
        // (a point inside is an ordinary comment on the whole object now, not a point beside it)
        for (const id of inside) {
            this.cmtCarried.add(id);
            this.cmtSide.delete(id);
        }
        if (met.length)
            this.warn('cmtWhole');
        if (carried.length)
            this.warn('cmtMoved');
    }
    /**
     * A comment's mark in the text (Word's commentReference). One whose range held no text, Word's
     * comment on a point, goes on the character before the point; with none before it in the
     * paragraph's line (at its start, after a line or page break, in an empty paragraph), it waits
     * for the paragraph's end and goes on the character after it there (cmtSettle).
     */
    cmtPoint(el, ctx) {
        const id = Number(this.a(el, 'id'));
        if (!Number.isInteger(id) || id < 0 || this.cmtCarried.has(id))
            return;
        this.cmtMet.add(id);
        // (in a table cell: the comment goes on the whole table)
        if (ctx.cell) {
            this.cmtCarried.add(id);
            return;
        }
        const runs = this.piece(ctx).runs;
        const last = runs[runs.length - 1];
        // (a reference inside its own range, before the range's text: that text, still to come, takes
        // it, so nothing before the reference is marked; cmtSettle checks at the paragraph's end)
        if (!this.cmtOpen.has(id) && last?.text) {
            this.cmtOn(runs, runs.length - 1, [id], false, ctx);
            return;
        }
        (ctx.pend ??= []).push({ id, piece: this.piece(ctx), at: runs.length });
    }
    /**
     * Mark run `i`'s last character (or its first) with comments `ids`, as points after (before) it.
     * Points still waiting in `ctx` (cmtSettle) after the run split here move along with it.
     */
    cmtOn(runs, i, ids, first, ctx) {
        const r = runs[i];
        // (the character whole: an emoji or other character past U+FFFF is two code units)
        const t = r.text;
        const n = first
            ? (/^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(t) ? 2 : 1)
            : (/[\uDC00-\uDFFF]$/.test(t) && /[\uD800-\uDBFF]/.test(t.charAt(t.length - 2)) ? 2 : 1);
        const one = { ...r, text: first ? t.slice(0, n) : t.slice(-n), cmt: cmtString([...cmtIds(r.cmt), ...ids]) };
        const rest = first ? t.slice(n) : t.slice(0, -n);
        const parts = !rest ? [one] : first ? [one, { ...r, text: rest }] : [{ ...r, text: rest }, one];
        runs.splice(i, 1, ...parts);
        if (parts.length > 1)
            for (const e of ctx?.pend ?? [])
                if (e.piece.runs === runs && e.at > i)
                    e.at += parts.length - 1;
        for (const id of ids) {
            this.cmtCarried.add(id);
            this.cmtSide.set(id, first ? 'before' : 'after');
        }
        // (hidden text after it is not joined to this run's: the point stays where it is)
        this.lastHidden = null;
    }
    /** Word's comments on a point, kept as a point (on which side of their one marked character it is). */
    cmtSide = new Map();
    /** Comments on a point in an empty paragraph with no text before it in the file: for the next paragraph's first character. */
    cmtNext = [];
    /**
     * At a paragraph's end: the comments on a point that had no character before them in their line
     * go on the first character after the point in the paragraph, else the last one before it (in an
     * earlier line of it), else the last character of the text before (cmtBefore), else the next
     * paragraph's first. Never dropped while there is text to put them on. Done in one sweep from the
     * paragraph's end, so many points cost no more than the paragraph's length.
     */
    cmtSettle(ctx) {
        const pend = ctx.pend ?? [];
        ctx.pend = undefined;
        // (marked by its own range's text after all, or a range that goes on into the next paragraph)
        const live = pend.filter((e) => !this.cmtCarried.has(e.id) && !this.cmtOpen.has(e.id));
        if (!live.length)
            return;
        const where = new Map(ctx.pieces.map((pc, k) => [pc, k]));
        const todo = live.map((e) => ({ ...e, p: where.get(e.piece) ?? 0 })).sort((a, b) => b.p - a.p || b.at - a.at);
        // the sweep, from the end: (p, i) is the next run to look at, below it; `next` the nearest text
        // at or after it. Nothing is marked until the sweep is done, each run once with all its comments.
        let p = ctx.pieces.length - 1, i = p >= 0 ? ctx.pieces[p].runs.length : 0;
        let next = null;
        const ahead = [], back = [];
        let moved = false;
        for (const e of todo) {
            const at = Math.min(e.at, ctx.pieces[e.p]?.runs.length ?? 0);
            while (p > e.p || (p === e.p && i > at)) {
                if (i > 0) {
                    i--;
                    if (ctx.pieces[p].runs[i].text)
                        ahead.push(next = { p, i, ids: [] });
                }
                else {
                    p--;
                    i = p >= 0 ? ctx.pieces[p].runs.length : 0;
                }
            }
            if (next)
                next.ids.push(e.id);
            else
                back.push(e.id);
            if (e.moved)
                moved = true;
        }
        // no text after these: on the paragraph's last text, else the text before it (an empty paragraph)
        if (back.length) {
            let runs, j = -1;
            for (let q = ctx.pieces.length - 1; q >= 0 && j < 0; q--) {
                runs = ctx.pieces[q].runs;
                for (j = runs.length - 1; j >= 0 && !runs[j].text; j--)
                    ;
            }
            if (j < 0) {
                moved = true;
                runs = this.cmtBefore();
                j = runs ? runs.map((r) => !!r.text).lastIndexOf(true) : -1;
            }
            if (runs && j >= 0)
                this.cmtOn(runs, j, back, false);
            // (no text anywhere before either: for the next paragraph's first character, warned there)
            else {
                for (const b of back)
                    this.cmtNext.push(b);
                moved = false;
            }
        }
        // (from the end, so marking one never moves another; the first character stays where it was)
        for (const t of ahead)
            if (t.ids.length)
                this.cmtOn(ctx.pieces[t.p].runs, t.i, t.ids, true);
        if (moved)
            this.warn('cmtMoved');
    }
    /** Where the last text before this point was, among the paragraphs read (`this.out`), found once. */
    cmtLast = null;
    /** The runs of the last paragraph read that has text (an object's character counts), if any. */
    cmtBefore() {
        const out = this.out, c = this.cmtLast;
        const stop = c && c.out === out && c.len <= out.length && (c.at < 0 || out[c.at]?.runs.some((r) => r.text)) ? c.len : 0;
        let at = -1;
        for (let k = out.length - 1; k >= stop && at < 0; k--)
            if (out[k].runs.some((r) => r.text))
                at = k;
        if (at < 0 && stop > 0)
            at = c.at;
        this.cmtLast = { out, len: out.length, at };
        return at >= 0 ? out[at].runs : undefined;
    }
    /**
     * Word's comments (comments.xml), with Word 2013's replies and Resolved marks
     * (commentsExtended.xml). Replies become their comment's replies here.
     */
    readComments() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.comments);
        const root = this.optionalXml(path, 'damagedComments')?.documentElement ?? null;
        if (!root)
            return null;
        const notes = new Map();
        for (const c of kids(root, 'comment')) {
            const id = Number(this.a(c, 'id'));
            if (!Number.isInteger(id) || id < 0)
                continue;
            const paras = [...c.getElementsByTagNameNS(this.W, 'p')];
            const texts = paras.map((p) => [...p.getElementsByTagNameNS(this.W, '*')]
                .map(runChar).join(''));
            const text = texts.join('\n');
            const last = paras[paras.length - 1];
            const kept = this.commentParas(c, path);
            const runs = this.commentRuns(paras, text);
            // (the initials Word shows on it, as written: Word makes them only when the comment is made)
            const ini = this.a(c, 'initials');
            // (each paragraph's own text too, so the paragraphs left as they were keep their looks when another is changed)
            const word = { ...(kept ? { paras: kept.paras, text, ...(texts.length === kept.paras.length ? { texts } : {}), ...(runs ? { runs } : {}), ...(kept.links.length ? { links: kept.links } : {}) } : {}), ...(ini ? { initials: ini } : {}) };
            notes.set(id, { author: this.a(c, 'author') ?? '', date: fromWordDate(this.a(c, 'date') ?? ''), text, para: last?.getAttributeNS(W14_NS, 'paraId') ?? '', ...(runs ? { runs } : {}), ...(Object.keys(word).length ? { word } : {}) });
        }
        // Word 365 keeps each comment's time in UTC too, by a lasting id found from its paragraph id
        const part = (rel) => this.optionalXml(this.pkg.relOfType(this.main, rel), 'damagedCommentTimes')?.documentElement ?? null;
        const durable = new Map(), utc = new Map();
        for (const e of [...(part(DOCX_REL.commentsIds)?.getElementsByTagNameNS(W16CID_NS, 'commentId') ?? [])])
            durable.set(e.getAttributeNS(W16CID_NS, 'paraId') ?? '', e.getAttributeNS(W16CID_NS, 'durableId') ?? '');
        for (const e of [...(part(DOCX_REL.commentsExtensible)?.getElementsByTagNameNS(W16CEX_NS, 'commentExtensible') ?? [])])
            utc.set(e.getAttributeNS(W16CEX_NS, 'durableId') ?? '', e.getAttributeNS(W16CEX_NS, 'dateUtc') ?? '');
        for (const n of notes.values()) {
            const at = new Date(utc.get(durable.get(n.para) ?? '') ?? '');
            if (!isNaN(at.getTime()))
                n.date = at.toISOString();
            // (its lasting id, which Word keeps from save to save)
            const did = durable.get(n.para);
            if (did && /^[0-9A-F]{8}$/i.test(did))
                n.word = { ...n.word, id: did };
        }
        // which comment each reply answers, and which are resolved
        const parent = new Map(), done = new Set();
        const exPath = this.pkg.relOfType(this.main, DOCX_REL.commentsExtended);
        const ex = this.optionalXml(exPath, 'damagedComments')?.documentElement ?? null;
        for (const e of ex ? [...ex.getElementsByTagNameNS(W15_NS, 'commentEx')] : []) {
            const pid = e.getAttributeNS(W15_NS, 'paraId') ?? '';
            const up = e.getAttributeNS(W15_NS, 'paraIdParent');
            if (up)
                parent.set(pid, up);
            if (/^(1|true)$/i.test(e.getAttributeNS(W15_NS, 'done') ?? ''))
                done.add(pid);
        }
        const byPara = new Map();
        for (const [id, n] of notes)
            if (n.para)
                byPara.set(n.para, id);
        const comments = {};
        const replies = new Set();
        for (const [id, n] of notes) {
            if (n.para && parent.has(n.para) && byPara.has(parent.get(n.para))) {
                replies.add(id);
                continue;
            }
            comments[id] = { author: n.author, date: n.date, text: n.text, ...(n.runs ? { runs: n.runs } : {}), ...(n.word ? { word: n.word } : {}), ...(done.has(n.para) ? { done: true } : {}) };
        }
        for (const id of [...notes.keys()].sort((a, b) => a - b)) {
            if (!replies.has(id))
                continue;
            const n = notes.get(id);
            // (a reply to a reply belongs to the comment at the top)
            let top = byPara.get(parent.get(n.para));
            for (let k = 0; replies.has(top) && k < 50; k++)
                top = byPara.get(parent.get(notes.get(top).para));
            const c = comments[top];
            if (c)
                (c.replies ??= []).push({ author: n.author, date: n.date, text: n.text, ...(n.runs ? { runs: n.runs } : {}), ...(n.word ? { word: n.word } : {}) });
        }
        return { comments, replies };
    }
    /**
     * A comment's words with their looks (bold, italic, underline, strikethrough, sub- and
     * superscript), its paragraphs on lines of their own; null when none has a look (or the pieces
     * don't say what its text says).
     */
    commentRuns(paras, text) {
        const W = this.W;
        const on = (e) => !!e && !/^(0|false|off|none)$/.test(e.getAttributeNS(W, 'val') ?? '');
        const out = [];
        paras.forEach((p, i) => {
            if (i)
                out.push({ text: '\n' });
            for (const r of Array.from(p.getElementsByTagNameNS(W, 'r'))) {
                const pr = kid(r, 'rPr');
                const pos = kid(pr, 'vertAlign')?.getAttributeNS(W, 'val');
                const look = { bold: on(kid(pr, 'b')), italic: on(kid(pr, 'i')), underline: on(kid(pr, 'u')), strike: on(kid(pr, 'strike')), sub: pos === 'subscript', sup: pos === 'superscript' };
                const t = kids(r).map(runChar).join('');
                if (t)
                    out.push({ ...look, text: t });
            }
        });
        return out.map((r) => r.text).join('') === text ? cleanNoteRuns(out) : null;
    }
    /**
     * A comment's paragraphs as Word wrote them (bold, italics, subscripts, links in it), less their
     * paragraph ids (given afresh on saving), with the address of each link to a web page or file
     * (its r:id written "link:0", "link:1"... for the comments part's relationship made on saving).
     * Null when its text has no formatting or links, or it holds more than paragraphs, or anything
     * else that goes through the comments part's relationships (a picture).
     */
    commentParas(c, part) {
        const blocks = kids(c);
        if (!blocks.length || blocks.some((b) => b.localName !== 'p' || b.namespaceURI !== W_NS || b.prefix !== 'w'))
            return null;
        // (only when its text has formatting or links: plain text is written as it is)
        const looks = Array.from(c.getElementsByTagNameNS(W_NS, 'r')).some((r) => kid(r, 't') && kids(kid(r, 'rPr')).some((k) => k.localName !== 'rStyle'));
        if (!looks && !c.getElementsByTagNameNS(W_NS, 'hyperlink').length)
            return null;
        const out = [], links = [];
        const rels = this.pkg.rels(part);
        for (const b of blocks) {
            const q = b.cloneNode(true);
            q.removeAttributeNS(W14_NS, 'paraId');
            q.removeAttributeNS(W14_NS, 'textId');
            // (a run style put straight in the paragraph's properties, as some programs write it against the standard, left out)
            for (const st of kids(kid(q, 'pPr'), 'rStyle'))
                st.parentNode?.removeChild(st);
            // (the relationships' prefix declared here, so links are written with it: the part declares it again)
            q.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:r', NS.r);
            for (const el of [q, ...Array.from(q.getElementsByTagName('*'))]) {
                for (const at of Array.from(el.attributes)) {
                    if (at.namespaceURI !== NS.r)
                        continue;
                    const rel = el.localName === 'hyperlink' && el.namespaceURI === W_NS && at.localName === 'id' ? rels.get(at.value) : undefined;
                    if (!rel?.external || rel.type !== REL.hyperlink)
                        return null;
                    el.setAttributeNS(NS.r, at.name, `link:${links.length}`);
                    links.push(rel.target);
                }
            }
            const x = elementXml(q).replaceAll(` xmlns:w="${W_NS}"`, '').replaceAll(` xmlns:r="${NS.r}"`, '');
            if (x.includes(NS.r) || !x.startsWith('<w:p'))
                return null;
            out.push(x);
        }
        return { paras: out, links };
    }
    emitObject(ctx, o, r, keepPos = false) {
        if (ctx.cell) {
            if (o.kind !== 'seq' && o.kind !== 'ref')
                this.warn('cellObjects');
            return null;
        }
        this.endSeq = null;
        const id = this.nextId++;
        // the first drawing in a Chem4Word content control is its structure: linked to the CML, to write afresh if changed here
        if (o.kind === 'drawing' && this.c4w && !this.c4w.done) {
            o = { ...o, c4w: { guid: this.c4w.guid, sig: contentsSig(o.contents) } };
            this.c4w.done = true;
        }
        this.objects[id] = o;
        // a structure flipped in Word (on its own, or with a group) is shown mirrored: said where it shows a configuration, as the PowerPoint reader says it
        if (o.kind === 'drawing' && !!o.flipH !== !!o.flipV && !this.warnings.has(WARN.mirrored)) {
            const d = new Doc();
            d.restoreContents(o.contents);
            if (chiralShown(d))
                this.warn('mirrored');
        }
        const { formula: _f, sub, sup, ...style } = this.runStyle(r);
        // a citation keeps its superscript; caption numbers and references take the text's position
        this.piece(ctx).runs.push({ ...style, ...(keepPos ? rt.cleanStyle({ sub, sup }) : {}), ...(this.rev ? { rev: this.rev } : {}), ...this.cmtMark(ctx), ...(this.link ? { link: this.link } : {}), ...this.ccMark(ctx), obj: id, text: OBJECT_CHAR });
        return id;
    }
    /** The content control round the text being read, for its runs (drawn tables' cells too, #758). */
    ccMark(_ctx) {
        return this.ccRun ? { cc: this.ccRun } : {};
    }
    pageBreak(ctx, column = false) {
        this.endSeq = null;
        if (ctx.cell)
            return;
        const pc = this.piece(ctx);
        if (!pc.runs.length && !pc.soft) {
            if (column)
                pc.colBreak = true;
            else
                pc.pageBreak = true;
        }
        // (after text: the rest of the paragraph carries on after the break, on the next page, as
        // after a line break, and is saved back in the same Word paragraph)
        else
            ctx.pieces.push({ runs: [], pageBreak: !column, soft: pc.runs.length > 0, colBreak: column || undefined });
    }
    lineBreak(ctx) {
        this.endSeq = null;
        if (ctx.cell) {
            this.piece(ctx).runs.push({ ...this.runStyle(ctx.base), text: '\n' });
            return;
        }
        ctx.pieces.push({ runs: [], pageBreak: false, soft: true });
    }
    /** What sits in a paragraph: runs and the things round them. */
    inline(els, ctx) {
        if (this.readDepth >= MAX_READ_NESTING) {
            this.warn('deepText');
            this.plainRuns(els, ctx);
            return;
        }
        this.readDepth++;
        try {
            this.inlineAt(els, ctx);
        }
        finally {
            this.readDepth--;
        }
    }
    /**
     * Text nested past MAX_READ_NESTING, found without calling itself: the text, tabs and line breaks
     * of each run in it, in the run's own look (`look` for run content outside a run, a run's choice
     * of contents). Deleted text (w:del, w:moveFrom, w:delText) is left out; of a choice of contents
     * only the branch read anyway (alternate) is read. Pictures, text boxes, symbols and footnote marks
     * are not read; a field's begin, code, separator and end are, as runKids reads them, so a field
     * begun outside ends here (what it shows is read as plain text, and line breaks in what it
     * swallows are left out, as runKids leaves them).
     */
    plainRuns(els, ctx, look) {
        const stack = [];
        const push = (list, r) => { for (let i = list.length - 1; i >= 0; i--)
            stack.push([list[i], r]); };
        push(els, look);
        while (stack.length) {
            const [e, r] = stack.pop();
            switch (e.localName) {
                case 'del':
                case 'moveFrom': break;
                case 'AlternateContent':
                    push(kids(this.alternate(e)), r);
                    break;
                case 'r':
                    push(kids(e), mergeR(ctx.base, this.readRPr(kid(e, 'rPr'))));
                    break;
                case 't':
                    if (r)
                        this.emitText(ctx, e.textContent ?? '', r);
                    break;
                case 'tab':
                    if (r)
                        this.emitText(ctx, '\t', r);
                    break;
                case 'br':
                case 'cr':
                    if (r && !this.swallowing())
                        this.lineBreak(ctx);
                    break;
                case 'fldChar':
                    if (r)
                        this.fieldChar(e, r, ctx);
                    break;
                case 'instrText':
                case 'delInstrText':
                    if (r) {
                        const top = this.fields[this.fields.length - 1];
                        if (top?.phase === 'instr')
                            top.instr += e.textContent ?? '';
                    }
                    break;
                // (inside a run only its text is read; outside one, whatever holds runs is gone into)
                default: if (!r)
                    push(kids(e), r);
            }
        }
    }
    inlineAt(els, ctx) {
        for (const el of els) {
            switch (el.localName) {
                case 'r':
                    this.run(el, ctx);
                    break;
                case 'hyperlink': {
                    const before = this.link;
                    this.link = this.hyperlinkOf(el) ?? before;
                    this.inline(kids(el), ctx);
                    this.link = before;
                    break;
                }
                case 'fldSimple':
                    this.simpleField(el, ctx);
                    break;
                case 'smartTag':
                case 'customXml':
                case 'dir':
                case 'bdo':
                    this.inline(kids(el), ctx);
                    break;
                case 'sdt': {
                    // a Mendeley Cite citation: its content control's tag holds the citation
                    const m = !ctx.cell && !this.swallowing() ? readMendeleyTag(this.sdtTag(el)) : null;
                    const mid = m ? this.managedCite(m, ctx, mergeR(ctx.base, this.readRPr(kid(kid(el, 'sdtContent'), 'r', 'rPr')))) : null;
                    if (mid !== null) {
                        if (this.keepBib)
                            this.keepCite(mid, runsText(kid(el, 'sdtContent')));
                        break;
                    }
                    // another program's content control round text (Chem4Word's structure, a form field): kept round it
                    const before = this.ccRun, c4w = this.c4w;
                    this.ccRun = this.control(el);
                    const guid = this.c4wGuid(el);
                    if (guid)
                        this.c4w = { guid, done: false };
                    this.inline(kids(kid(el, 'sdtContent')), ctx);
                    this.ccRun = before;
                    this.c4w = c4w;
                    break;
                }
                // tracked changes: the text keeps its mark, to be accepted or rejected here or in Word
                case 'ins':
                case 'moveTo':
                case 'del':
                case 'moveFrom': {
                    const before = this.rev;
                    const kind = el.localName === 'ins' || el.localName === 'moveTo' ? 'ins' : 'del';
                    // moved text keeps its move's name, so its two ends stay one move
                    const move = el.localName === 'moveFrom' ? this.moving.from : el.localName === 'moveTo' ? this.moving.to : undefined;
                    this.rev = revText({ kind, author: this.a(el, 'author') ?? '', date: this.a(el, 'date') ?? '', ...(move ? { move } : {}) });
                    this.inline(kids(el), ctx);
                    this.rev = before;
                    break;
                }
                case 'bookmarkStart':
                    this.markStart(el);
                    break;
                case 'bookmarkEnd':
                    this.markEnd(el);
                    break;
                case 'moveFromRangeStart':
                case 'moveToRangeStart':
                case 'moveFromRangeEnd':
                case 'moveToRangeEnd':
                    this.moveRange(el);
                    break;
                case 'commentRangeStart':
                case 'commentRangeEnd':
                    this.cmtRange(el);
                    break;
                case 'oMath':
                case 'oMathPara':
                    this.math(el, ctx);
                    break;
                case 'AlternateContent':
                    this.inline(kids(this.alternate(el)), ctx);
                    break;
            }
        }
    }
    /** A Word equation: kept as an equation (its LaTeX), or as its text in a table cell. */
    math(el, ctx) {
        if (this.swallowing())
            return;
        // tracked changes inside the equation (Word marks each changed math run, m:r, with w:ins or
        // w:del in its w:rPr, and a structure, a fraction or a root, in its m:ctrlPr): kept as the
        // equation before them, deleted, and after them, inserted, so accepting or rejecting gives the
        // one or the other (coordinators #224)
        // (a structure marked so is there, or not, with all it holds; one Word marks inserted and
        // then deleted, w:del inside the w:ins, is in neither, as a run marked both is)
        const ins = [], del = [];
        const gone = { ins: new Set(), del: new Set() };
        for (const kind of ['ins', 'del']) {
            for (const m of Array.from(el.getElementsByTagNameNS(this.W, kind))) {
                const pr = m.parentNode, r = pr?.parentNode;
                const what = mathStructureOf(m) ?? (pr?.localName === 'rPr' && r?.localName === 'r' ? r : null);
                if (!what)
                    continue;
                gone[kind].add(what);
                (kind === 'ins' ? ins : del).push(m);
            }
        }
        const without = (drop) => {
            if (!drop.size)
                return el;
            const copy = el.cloneNode(true);
            // (each run and structure to go found in its copy in one walk of both, in the same order)
            const all = elementsIn(el), copies = elementsIn(copy);
            const going = copies.filter((_, k) => drop.has(all[k]));
            for (const c of going)
                c.parentNode?.removeChild(c);
            // a fraction, script, root or other structure left with no text of its own goes too, so an
            // equation inserted whole has no empty "before" (innermost first: reverse document order)
            for (const s of elementsIn(copy).reverse()) {
                if (STRUCTURES.has(s.localName) && !Array.from(s.getElementsByTagNameNS('*', 't')).some((t) => t.textContent))
                    s.parentNode?.removeChild(s);
            }
            return copy;
        };
        const after = without(gone.del), afterTex = ommlToTex(after);
        const before = ins.length || del.length ? without(gone.ins) : after;
        const tex = afterTex, was = before === after ? afterTex : ommlToTex(before);
        if (!tex && !was)
            return;
        const revOf = (kind, m) => revText({ kind, author: (m && this.a(m, 'author')) ?? '', date: (m && this.a(m, 'date')) ?? '' });
        const emit = (t, from, kind) => {
            if (ctx.cell) {
                this.emitText(ctx, mathText(t), ctx.base);
                return;
            }
            // (each changed run's own author and time, where changes by several people are in it)
            const revs = from && kind ? this.mathRunRevs(from, t, kind) : undefined;
            this.emitObject(ctx, { kind: 'math', tex: t, ...(revs ? { revs } : {}) }, ctx.base);
        };
        if (ctx.cell)
            this.warn('equations');
        else if (el.localName === 'oMathPara')
            this.displayMath = true;
        // inside an outer insertion, the equation after the changes in it (what was deleted in what
        // was inserted is in neither view, as in Word); inside an outer deletion, the one before them
        const outer = parseRev(this.rev);
        if (outer) {
            const shown = outer.kind === 'del' ? was : tex;
            if (shown)
                emit(shown);
            return;
        }
        if (was === tex) {
            emit(tex);
            return;
        }
        // else the equation before the changes, deleted, then after them, inserted
        const saved = this.rev;
        try {
            if (was) {
                this.rev = revOf('del', del[0] ?? ins[0]);
                emit(was, before, 'del');
            }
            if (tex) {
                this.rev = revOf('ins', ins[0] ?? del[0]);
                emit(tex, after, 'ins');
            }
        }
        finally {
            this.rev = saved;
        }
    }
    /**
     * The tracked change of each math run of an equation (`tex`, read from `from`), in the order
     * the equation's runs are written ('' for one with none of its own), when the runs carry
     * changes by different people or at different times; else undefined (the equation's own does).
     */
    mathRunRevs(from, tex, kind) {
        // each character's change, as read
        const chars = [];
        for (const r of Array.from(from.getElementsByTagNameNS('*', 'r'))) {
            const m = Array.from(r.getElementsByTagNameNS(this.W, kind)).find((x) => x.parentNode?.localName === 'rPr');
            const rev = m ? revText({ kind, author: this.a(m, 'author') ?? '', date: this.a(m, 'date') ?? '' }) : '';
            const text = Array.from(r.childNodes).filter((k) => k.nodeType === 1 && k.localName === 't').map((t) => t.textContent ?? '').join('');
            for (const _ of text)
                chars.push(rev);
        }
        if (new Set(chars.filter(Boolean)).size < 2)
            return undefined;
        // each run as written, by the characters it takes
        const out = [];
        let i = 0;
        for (const m of toOmml(tex).matchAll(/<m:r>[\s\S]*?<\/m:r>/g)) {
            const text = (/<m:t[^>]*>([\s\S]*?)<\/m:t>/.exec(m[0])?.[1] ?? '').replace(/&(lt|gt|quot|apos|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[k]);
            out.push(chars[i] ?? '');
            i += [...text].length;
        }
        return i === chars.length ? out : undefined;
    }
    run(el, ctx) {
        const r = mergeR(ctx.base, this.readRPr(kid(el, 'rPr')));
        // a tracked formatting change: how the run looked before
        const change = kid(kid(el, 'rPr'), 'rPrChange');
        this.fmt = change ? fmtText({ author: this.a(change, 'author') ?? '', date: this.a(change, 'date') ?? '', old: this.runStyle(mergeR(ctx.base, this.readRPr(kid(change, 'rPr')))) }) : undefined;
        try {
            this.runKids(el, ctx, r);
        }
        finally {
            this.fmt = undefined;
        }
    }
    runKids(el, ctx, r) {
        for (const c of kids(el)) {
            switch (c.localName) {
                case 't':
                case 'delText':
                    this.emitText(ctx, c.textContent ?? '', r);
                    break;
                case 'tab':
                case 'ptab':
                    this.emitText(ctx, '\t', r);
                    break;
                case 'noBreakHyphen':
                    this.emitText(ctx, '‑', r);
                    break;
                // an optional hyphen: shown only where a line breaks at it
                case 'softHyphen':
                    this.emitText(ctx, '\u00ad', r);
                    break;
                case 'br': {
                    if (this.swallowing())
                        break;
                    const type = this.a(c, 'type');
                    if (this.capture && type !== 'page' && type !== 'column') {
                        this.emitText(ctx, ' ', r);
                        break;
                    }
                    if (type === 'page')
                        this.pageBreak(ctx);
                    else if (type === 'column')
                        this.pageBreak(ctx, true);
                    else
                        this.lineBreak(ctx);
                    break;
                }
                case 'cr':
                    if (!this.swallowing())
                        this.lineBreak(ctx);
                    break;
                case 'sym': {
                    const code = parseInt(this.a(c, 'char') ?? '', 16);
                    if (!Number.isFinite(code))
                        break;
                    const font = this.a(c, 'font') ?? '';
                    // a character of another symbol font (Wingdings' check mark): kept in that font, at the
                    // code it has there (U+F020 to U+F0FF, as Word keeps such characters)
                    if (font && !/^symbol$/i.test(font)) {
                        this.emitText(ctx, String.fromCharCode(code >= 0x20 && code <= 0xff ? code + 0xf000 : code), { ...r, font });
                        break;
                    }
                    const ch = String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code);
                    this.emitText(ctx, font ? rt.fromSymbolFont(ch) : ch, { ...r, font: ctx.base.font });
                    break;
                }
                case 'fldChar':
                    this.fieldChar(c, r, ctx);
                    break;
                case 'instrText':
                case 'delInstrText': {
                    const top = this.fields[this.fields.length - 1];
                    if (top?.phase === 'instr')
                        top.instr += c.textContent ?? '';
                    break;
                }
                case 'drawing':
                    if (!this.swallowing() && !this.c4wInstead(c, r, ctx))
                        this.drawing(c, r, ctx);
                    break;
                case 'pict':
                    if (!this.swallowing() && !this.c4wInstead(c, r, ctx))
                        this.vml(c, r, ctx, null);
                    break;
                case 'object':
                    if (!this.swallowing() && !this.c4wInstead(c, r, ctx))
                        this.vml(c, r, ctx, c);
                    break;
                case 'footnoteReference':
                case 'endnoteReference':
                    this.noteRef(c, r, ctx, c.localName === 'endnoteReference');
                    break;
                case 'commentReference':
                    this.cmtPoint(c, ctx);
                    break;
                case 'AlternateContent': {
                    if (!this.swallowing() && this.c4wInstead(c, r, ctx))
                        break;
                    let alt = this.alternate(c);
                    // (a choice holding nothing but another choice, as a hostile file nests thousands: gone
                    // through in a loop, not by calling itself or copying each level)
                    for (let only = soleChoice(alt); only; only = soleChoice(alt))
                        alt = this.alternate(only);
                    // (nested past MAX_READ_NESTING otherwise: its text, plain)
                    if (this.readDepth >= MAX_READ_NESTING) {
                        this.warn('deepText');
                        this.plainRuns(kids(alt), ctx, r);
                        break;
                    }
                    // a run's choice holds run content (a picture, a shape), read as the run's own, in its look
                    // (read where it is, not from a copy: copying each level of a hostile file nested thousands
                    // deep took time growing with the square of the depth)
                    if (alt) {
                        this.readDepth++;
                        try {
                            this.runKids(alt, ctx, r);
                        }
                        finally {
                            this.readDepth--;
                        }
                    }
                    break;
                }
            }
        }
    }
    // ---------------------------------------------------------------- fields and bookmarks
    fieldChar(c, r, ctx) {
        const type = this.a(c, 'fldCharType');
        if (type === 'begin') {
            const data = kid(c, 'fldData')?.textContent?.trim();
            const ff = kid(c, 'ffData');
            const outer = this.fields[this.fields.length - 1];
            if (outer?.phase === 'instr')
                outer.inner = true;
            this.fields.push({ instr: '', phase: 'instr', swallow: false, text: '', props: r, done: false, ...(this.revDeleted() ? { gone: true } : {}), ...(data ? { data } : {}), ...(ff ? { ff } : {}) });
        }
        else if (type === 'separate') {
            const f = this.fields[this.fields.length - 1];
            if (!f)
                return;
            f.phase = 'result';
            f.shown = this.resultLook(c, ctx);
            f.sep = c;
            this.startField(f, ctx);
        }
        else if (type === 'end') {
            const f = this.fields.pop();
            if (!f)
                return;
            if (f.phase === 'instr') {
                f.phase = 'result';
                this.startField(f, ctx);
            }
            // a field inside another's instruction (EndNote's EN.CITE.DATA): its data is the outer field's
            const outer = this.fields[this.fields.length - 1];
            if (f.data && outer?.phase === 'instr' && !outer.data)
                outer.data = f.data;
            this.fieldEnded(f);
        }
    }
    /**
     * A field's end, a long one's (fldChar end) or a simple one's (the end of w:fldSimple): what it
     * showed goes to what it became (a reference, a form field, a kept citation or field), a link
     * it opened is closed, and a bibliography kept as Word had it stops taking paragraphs (#760).
     */
    fieldEnded(f) {
        if (f.ref)
            f.ref.text = f.text;
        if (f.form !== undefined)
            this.formEnded(f);
        if (f.before)
            this.link = f.before.link;
        if (f.cite !== undefined)
            this.keepCite(f.cite, f.text);
        if (f.bib !== undefined && this.capture?.id === f.bib)
            this.keepEntries();
        this.keptEnded(f);
    }
    /** A manager's citation kept as Word showed it: its text stands while it, and the document, cite what they do now. */
    keepCite(id, text) {
        const o = this.objects[id];
        if (o?.kind !== 'cite' || !o.live || !text.trim())
            return;
        this.objects[id] = { ...o, live: { ...o.live, text, for: (o.refs ?? []).join(' ') } };
        this.keptCites.push(id);
    }
    /** A field kept as Word had it: what it showed is its result. */
    keptEnded(f) {
        const o = f.kept !== undefined ? this.objects[f.kept] : undefined;
        if ((o?.kind === 'field' && o.code === 'word') || o?.kind === 'si' || (o?.kind === 'seq' && o.switches !== undefined))
            o.text = o.kind === 'seq' ? f.text.trim() : f.text;
        // (a hidden result: it counts and shows nothing; the number Word cached for it is its text, which a plain one has not otherwise)
        // (its field hidden in Word, with no cached result or an empty one, is hidden as well; one with any shown text is not)
        if (o?.kind === 'seq' && (f.hid || (!f.visSeen && (f.hidSeen || f.props.hidden)))) {
            o.hidden = true;
            o.text = (f.hidText ?? f.text).trim();
        }
    }
    /**
     * A field's result is text only, in the paragraph the field starts in (so it can be kept as a
     * field showing that text): no pictures, line breaks, fields or tracked changes in it. A field
     * with no result counts as plain.
     */
    plainResult(f, simple) {
        const RUN = new Set(['rPr', 't', 'tab', 'ptab', 'noBreakHyphen', 'softHyphen', 'sym', 'lastRenderedPageBreak']);
        const BESIDE = new Set(['bookmarkStart', 'bookmarkEnd', 'proofErr', 'permStart', 'permEnd', 'commentRangeStart', 'commentRangeEnd']);
        const runOk = (r) => kids(r).every((k) => RUN.has(k.localName));
        if (simple)
            return kids(simple).every((k) => (k.localName === 'r' ? runOk(k) : BESIDE.has(k.localName)));
        const sep = f.sep;
        const own = sep?.parentElement;
        if (!sep || !own)
            return true;
        for (let el = own; el; el = el.nextElementSibling) {
            if (el.localName !== 'r') {
                if (BESIDE.has(el.localName))
                    continue;
                return false;
            }
            const ks = kids(el);
            for (let i = el === own ? ks.indexOf(sep) + 1 : 0; i < ks.length; i++) {
                const k = ks[i];
                if (k.localName === 'fldChar')
                    return this.a(k, 'fldCharType') === 'end';
                if (!RUN.has(k.localName))
                    return false;
            }
        }
        return false;
    }
    /** Whether a run's text is hidden (w:vanish, which a val of 0 or false turns off). */
    vanished(r) {
        const v = kid(kid(r, 'rPr'), 'vanish');
        return !!v && this.on(v);
    }
    /**
     * Whether a field shows some text of its own (its result, after the separator, up to its end in
     * the same paragraph): a field with no result, or an empty one, has none (review).
     */
    hasResultText(f, simple) {
        const shown = (r) => !this.vanished(r);
        if (simple)
            return kids(simple, 'r').some((r) => shown(r) && kids(r, 't').some((t) => t.textContent?.trim()));
        const sep = f.sep, own = sep?.parentElement;
        if (!sep || !own)
            return false;
        for (let el = own; el; el = el.nextElementSibling) {
            const ks = kids(el);
            for (let i = el === own ? ks.indexOf(sep) + 1 : 0; i < ks.length; i++) {
                if (ks[i].localName === 'fldChar' && this.a(ks[i], 'fldCharType') === 'end')
                    return false;
                // (hidden text isn't what the field shows: it isn't kept as its result)
                if (ks[i].localName === 't' && ks[i].textContent?.trim() && shown(el))
                    return true;
            }
        }
        return false;
    }
    /**
     * Whether a field has text on its line beside it: before it (read so far: not before a line or
     * page break, and not an object such as another field) or after its end, up to a break (shown
     * text of the paragraph's own runs, not another field's, hidden text, an equation's or a text box's).
     */
    amidText(f, ctx, simple) {
        if (ctx.pieces[ctx.pieces.length - 1]?.runs.some((r) => r.obj === undefined && r.text.trim()))
            return true;
        // the runs after a place, in order, through the wrappers text sits in (a link, an insertion, a content control)
        const WRAP = new Set(['hyperlink', 'ins', 'moveTo', 'smartTag', 'sdt', 'sdtContent', 'customXml']);
        let depth = 0;
        /** true: text found; false: a break first; null: neither in these. */
        const scan = (els) => {
            for (const el of els) {
                if (WRAP.has(el.localName)) {
                    const got = scan(kids(el));
                    if (got !== null)
                        return got;
                    continue;
                }
                if (el.localName !== 'r')
                    continue;
                const shown = !this.vanished(el);
                const got = scanRun(kids(el), shown);
                if (got !== null)
                    return got;
            }
            return null;
        };
        const scanRun = (ks, shown) => {
            for (const k of ks) {
                if (k.localName === 'fldChar') {
                    const ty = this.a(k, 'fldCharType');
                    if (ty === 'begin')
                        depth++;
                    else if (ty === 'end')
                        depth = Math.max(0, depth - 1);
                    continue;
                }
                if (depth > 0)
                    continue;
                if (k.localName === 'br' || k.localName === 'cr')
                    return false;
                if (k.localName === 't' && shown && k.textContent?.trim())
                    return true;
            }
            return null;
        };
        const after = (start) => { const out = []; for (let el = start.nextElementSibling; el; el = el.nextElementSibling)
            out.push(el); return out; };
        if (simple)
            return scan(after(simple)) === true;
        // (after the field's end, in the same paragraph: plainResult has checked the end is there)
        const sep = f.sep, own = sep?.parentElement;
        if (!sep || !own)
            return false;
        let el = own, i = kids(own).indexOf(sep) + 1;
        for (; el; el = el.nextElementSibling, i = 0) {
            const ks = kids(el);
            const end = ks.findIndex((k, n) => n >= i && k.localName === 'fldChar' && this.a(k, 'fldCharType') === 'end');
            if (end < 0)
                continue;
            const shown = !this.vanished(el);
            const got = scanRun(ks.slice(end + 1), shown);
            if (got !== null)
                return got;
            return scan(after(el)) === true;
        }
        return false;
    }
    /** How a field's result looks: its first run of text after the separator, in the same paragraph. */
    resultLook(sep, ctx) {
        const own = sep.parentElement;
        for (let el = own; el; el = el.nextElementSibling) {
            if (el.localName !== 'r')
                continue;
            const ks = kids(el);
            if (el !== own && ks.some((k) => k.localName === 'fldChar'))
                return undefined;
            if (ks.some((k) => k.localName === 't'))
                return mergeR(ctx.base, this.readRPr(kid(el, 'rPr')));
        }
        return undefined;
    }
    simpleField(el, ctx) {
        const firstRun = kid(el, 'r');
        const props = mergeR(ctx.base, this.readRPr(kid(firstRun, 'rPr')));
        const f = { instr: this.a(el, 'instr') ?? '', phase: 'result', swallow: false, text: '', props, done: false, ...(this.revDeleted() ? { gone: true } : {}) };
        this.fields.push(f);
        this.startField(f, ctx, el);
        this.inline(kids(el), ctx);
        this.fields.pop();
        this.fieldEnded(f);
    }
    /** A field's instruction is known: caption numbers and references become ours; other fields keep the text Word showed. */
    startField(f, ctx, simple) {
        if (f.done)
            return;
        f.done = true;
        if (this.swallowing(true))
            return;
        const ins = f.instr.trim();
        const seq = /^SEQ\s+(?:"([^"]+)"|(\S+))(.*)$/i.exec(ins);
        // (one starting again (\r, \s), repeating the last number (\c), not in arabic numbers or with a numeric picture is kept
        // as Word had it, showing that text and still counting, as rtf.ts does; one hidden (\h, or whose result is hidden text) is
        // counted and shown as nothing, keeping the number Word cached for it)
        const hid = seq ? /\\h\b/i.test(seq[3]) : false;
        if (seq && !(hid && ctx.cell)) {
            const other = /\\[rs](?![a-z])/i.test(seq[3]) || seqShowsOther(seq[3]);
            if (ctx.cell)
                return;
            const id = this.emitObject(ctx, { kind: 'seq', name: seq[1] ?? seq[2], ...(other || hid ? { switches: seq[3].trim(), text: '' } : {}) }, f.props);
            if (id === null)
                return;
            // (each open bookmark takes the first caption number inside it, once: the set is emptied, so the work is not a bookmark for each caption)
            for (const open of this.markWait) {
                const name = this.openMarks.get(open);
                if (name !== undefined && !this.markSeq.has(name))
                    this.markSeq.set(name, id);
            }
            this.markWait.clear();
            this.endSeq = id;
            f.swallow = true;
            // (every caption number gathers its result, to tell whether it is hidden text)
            f.kept = id;
            if (hid)
                f.hid = true;
            return;
        }
        // an index entry or a citation marked for a table of authorities: kept on its paragraph
        const xe = /^XE\b/i.test(ins) ? parseXe(ins) : null;
        if (xe || /^TA\b/i.test(ins)) {
            const ta = xe ? null : parseTa(ins);
            // (a table drawn as a figure keeps no marks: its cells are written back without them, and no index lists them)
            if (ctx.cell) {
                if (xe || ta)
                    this.warn('cellMarks');
                return;
            }
            const pc = this.piece(ctx);
            if (xe)
                (pc.xe ??= []).push(xe);
            if (ta)
                (pc.ta ??= []).push(ta);
            return;
        }
        // a list field (contents, figures, an index, authorities) in the middle of a paragraph's text, its
        // result in that paragraph: kept in its place as Word had it, showing that result, not made a list
        // of paragraphs of its own (office sampler F-W-016)
        if (/^(TOC|INDEX|TOA)\b/i.test(ins) && !ctx.cell && !f.inner && this.plainResult(f, simple) && this.hasResultText(f, simple) && this.amidText(f, ctx, simple)) {
            const id = this.emitObject(ctx, { kind: 'field', code: 'word', instr: f.instr, text: '' }, f.shown ?? f.props);
            if (id !== null) {
                f.kept = id;
                f.swallow = true;
            }
            return;
        }
        // an index or a table of authorities: ours again, its lines (Word's last update) left out, as they are worked out here
        const index = parseIndex(ins), toa = index ? null : parseToa(ins);
        if ((index || toa) && !ctx.cell) {
            const id = this.emitObject(ctx, index ? { kind: 'index', ...index } : { kind: 'toa', ...toa }, f.props);
            if (id !== null) {
                f.swallow = true;
                f.toc = true;
            }
            return;
        }
        // a form field (a text box, check box or drop-down): its entry is its result
        const form = /^FORM(TEXT|CHECKBOX|DROPDOWN)\b/i.exec(ins);
        if (form && !ctx.cell) {
            const ff = f.ff;
            const type = form[1].toUpperCase() === 'TEXT' ? 'text' : form[1].toUpperCase() === 'CHECKBOX' ? 'check' : 'drop';
            const name = this.a(kid(ff, 'name')) ?? undefined;
            const help = this.a(kid(ff, 'helpText')) ?? this.a(kid(ff, 'statusText')) ?? undefined;
            const o = { kind: 'form', type, ...(name ? { name } : {}), ...(help ? { help } : {}) };
            if (type === 'check') {
                const cb = kid(ff, 'checkBox');
                const checked = kid(cb, 'checked') ?? kid(cb, 'default');
                if (checked && this.on(checked))
                    o.checked = true;
            }
            else if (type === 'drop') {
                const dd = kid(ff, 'ddList');
                // (w:result is the index into the list as written, ECMA-376 Part 1, ddList: its result element counted before any empty entry is left out of the items kept)
                const entries = kids(dd, 'listEntry').map((x) => this.a(x) ?? '');
                const at = Number(this.a(kid(dd, 'result')) ?? this.a(kid(dd, 'default')) ?? 0) || 0;
                // (an empty entry stays in the list, as Word's has it, so a blank one chosen is shown and saved as chosen)
                o.items = entries;
                if (entries[at] !== undefined)
                    o.value = entries[at];
            }
            const id = this.emitObject(ctx, o, f.props);
            if (id !== null) {
                f.swallow = true;
                if (type === 'text')
                    f.form = id;
            }
            return;
        }
        const ref = /^(PAGE)?REF\s+(\S+)/i.exec(ins);
        if (ref && !ctx.cell) {
            const id = this.emitObject(ctx, { kind: 'ref', target: -1 }, f.props);
            if (id === null)
                return;
            f.ref = { id, mark: ref[2], text: '', ...(ref[1] ? { page: true } : /\\p\b/i.test(ins) && !/\\[nrw]\b/i.test(ins) ? { above: true } : {}) };
            this.refs.push(f.ref);
            f.swallow = true;
            return;
        }
        // the date, a document property, the file's name, a page number, a bookmark's page: fields of ours
        const fo = /^(PAGE)?REF\b/i.test(ins) ? null : parseFieldInstr(ins);
        if (fo && !ctx.cell) {
            if (this.emitObject(ctx, fo, f.props) !== null)
                f.swallow = true;
            return;
        }
        // a citation from Zotero, Mendeley or EndNote: its items become the document's references
        const managed = /^ADDIN\s/i.test(ins) ? readCiteField(ins, f.data) : null;
        if (managed && !ctx.cell) {
            const id = this.managedCite(managed, ctx, f.shown ?? f.props);
            if (id !== null) {
                f.swallow = true;
                if (this.keepBib)
                    f.cite = id;
            }
            return;
        }
        // a reference manager's bibliography: ours, worked out here, in its place
        const bibApp = bibFieldApp(ins);
        if (bibApp && !ctx.cell) {
            this.manager ??= bibApp;
            // Zotero's bibliography code (items added or left out of it by hand), kept for it
            const code = bibApp === 'zotero' ? ins.replace(/^ADDIN\s+ZOTERO_/i, '').trim() : '';
            const id = this.emitObject(ctx, { kind: 'bib', ...(/^BIBL\b/.test(code) ? { live: { code } } : {}) }, f.props);
            if (id === null)
                return;
            f.toc = true;
            // kept as Word had it: the field's paragraphs become the bibliography's entries
            if (this.keepBib && !this.capture) {
                f.bib = id;
                this.capture = { id, paras: [[]] };
            }
            else
                f.swallow = true;
            return;
        }
        // something of the linked SI, saved here: its last text is its result
        const si = new RegExp(`^${SI_FIELD}\\s+(id|label|page)\\s+(\\S+)`).exec(ins);
        if (si && !ctx.cell) {
            const id = this.emitObject(ctx, { kind: 'si', what: si[1], key: si[2], text: '' }, f.shown ?? f.props);
            if (id !== null) {
                f.kept = id;
                f.swallow = true;
            }
            return;
        }
        // a citation saved here: live again, citing the references in our part
        const cite = new RegExp(`^${CITE_FIELD}\\b(.*)$`).exec(ins);
        if (cite && this.model?.references && !ctx.cell) {
            const refs = cite[1].trim().split(/\s+/).filter(Boolean);
            const id = this.emitObject(ctx, { kind: 'cite', refs }, f.props, true);
            if (id !== null)
                f.swallow = true;
            return;
        }
        // a table of contents: ours again, its lines (Word's last update) left out, as they are worked out here
        const toc = /^TOC\b(.*)$/i.exec(ins);
        // a table of figures: the captions of one label (\c "Figure"), or those in the Caption style
        const fig = toc ? /\\c\s+"?([^"\\]+?)"?\s*(\\|$)/i.exec(toc[1]) ?? (/\\t\s+"?caption\b/i.test(toc[1]) ? ['', ''] : null) : null;
        if (toc && fig && !ctx.cell) {
            const id = this.emitObject(ctx, { kind: 'tof', name: fig[1].trim() }, f.props);
            if (id !== null) {
                f.swallow = true;
                f.toc = true;
            }
            return;
        }
        if (toc && !ctx.cell) {
            const depth = /\\o\s*"?\s*\d+\s*-\s*(\d+)/i.exec(toc[1]);
            const id = this.emitObject(ctx, { kind: 'toc', levels: Math.max(1, Math.min(3, depth ? Number(depth[1]) : 3)), ...(/\\h\b/i.test(toc[1]) ? {} : { noLinks: true }) }, f.props);
            if (id !== null) {
                f.swallow = true;
                f.toc = true;
                f.tocId = id;
            }
            return;
        }
        // an older Word's link: HYPERLINK "address" (or \l "bookmark"); the text it shows is the link's
        const hl = hyperlinkParts(ins);
        if (/^HYPERLINK\b/i.test(ins)) {
            const link = hl ? (hl.file ? linkFromTarget(hl.file) : '') + (hl.mark ? `#${hl.mark}` : '') : undefined;
            if (link) {
                f.before = { link: this.link };
                this.link = link;
            }
            return;
        }
        if (/^ADDIN\s+(EN\.CITE|ZOTERO|CSL|Mendeley|RW)/i.test(ins) && !/^ADDIN\s+EN\.CITE\.DATA/i.test(ins))
            this.warn('citations');
        if (!ins || /^ADDIN\b/i.test(ins))
            return;
        // any other field (a note's number, a heading's text, a calculation): kept as Word had it,
        // showing its last result, when that result is plain text; else its text is kept
        if (!ctx.cell && !f.inner && this.plainResult(f, simple)) {
            const note = /^NOTEREF\s+(\S+)/i.exec(ins)?.[1];
            const id = this.emitObject(ctx, { kind: 'field', code: 'word', instr: f.instr, text: '', ...(note ? { target: note } : {}) }, f.shown ?? f.props);
            if (id !== null) {
                f.kept = id;
                f.swallow = true;
                return;
            }
        }
        this.warn('fields');
    }
    /** A text form field's end: what it showed is its entry (Word's five spaces for none). */
    formEnded(f) {
        const o = this.objects[f.form];
        if (o?.kind !== 'form')
            return;
        const v = f.text.replace(/^[\u2002\u00a0 ]+$/, '');
        if (v)
            o.value = v;
    }
    /** A reference manager's citation as ours, its items put in the document's references. Its object's id when it was put in, else null. */
    managedCite(c, ctx, props) {
        if (!c.items.length)
            return null;
        this.manager ??= c.app;
        const refs = [];
        const items = {};
        for (const it of c.items) {
            const id = placeRef(this.liveRefs, it.ref);
            refs.push(id);
            if (Object.keys(it.extra).length)
                items[id] = it.extra;
        }
        const live = { app: c.app, ...(c.id ? { id: c.id } : {}), ...(Object.keys(items).length ? { items } : {}) };
        // Zotero's code as it was, and what it showed when that is more than numbers (a note style's
        // or an author-date style's text; numbers are worked out here, so they follow edits)
        if (c.code) {
            live.code = c.code;
            live.for = refs.join(' ');
            if (c.shown !== undefined && /[^\d\s,;.\u2013\-[\]()]/.test(c.shown))
                live.text = c.shown;
        }
        return this.emitObject(ctx, { kind: 'cite', refs, live }, props, true);
    }
    /** Zotero's document preferences: the ZOTERO_PREF_1, _2… custom document properties joined, or null. */
    zoteroPrefs() {
        const path = this.pkg.relOfType('', REL.customProps);
        const root = path ? this.pkg.xml(path)?.documentElement : null;
        if (!root)
            return null;
        const parts = [];
        for (const p of Array.from(root.children)) {
            const n = /^ZOTERO_PREF_(\d+)$/.exec(p.getAttribute('name') ?? '');
            if (n)
                parts.push([Number(n[1]), p.textContent ?? '']);
        }
        return parts.length ? parts.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('') : null;
    }
    /** A content control's tag (w:sdtPr/w:tag), or ''. */
    sdtTag(el) {
        return this.a(kid(kid(el, 'sdtPr'), 'tag'), 'val') ?? '';
    }
    /** A move's range starting or ending (Word's moveFromRangeStart and the like): the name its moved text is paired by. */
    moveRange(el) {
        const from = el.localName.startsWith('moveFrom');
        const id = this.a(el, 'id') ?? '';
        if (el.localName.endsWith('Start')) {
            const name = this.a(el, 'name') || undefined;
            if (from)
                this.moving = { ...this.moving, from: name, fromId: id };
            else
                this.moving = { ...this.moving, to: name, toId: id };
        }
        else if (from ? this.moving.fromId === id : this.moving.toId === id) {
            this.moving = from ? { ...this.moving, from: undefined, fromId: undefined } : { ...this.moving, to: undefined, toId: undefined };
        }
    }
    /** The bookmarks waiting for a paragraph, with the table's own title's (`carried`), for the table's paragraph: the table is the next thing they begin before. */
    tableMarks(carried = []) {
        const have = new Set(carried);
        const marks = [...carried, ...[...this.pendingMarks].filter((n) => !have.has(n))];
        this.pendingMarks = new Set();
        return marks.length ? marks : undefined;
    }
    markStart(el) {
        const name = this.a(el, 'name');
        // (this program's own marks, read where they are: paragraph, table)
        if (name && OWN_MARK.test(name))
            return;
        if (name && name !== '_GoBack') {
            this.openMarks.set(this.a(el, 'id') ?? name, name);
            this.markFrom.set(this.a(el, 'id') ?? name, this.nextId);
            if (!this.markSeq.has(name))
                this.markWait.add(this.a(el, 'id') ?? name);
        }
        if (name)
            this.allMarks.add(name.toLowerCase());
        // a bookmark links can go to: kept on its paragraph (hidden ones only if a link uses them: see keepUsedMarks)
        if (name && name !== '_GoBack' && !name.startsWith(BIB_MARK))
            this.pendingMarks.add(name);
        if (name?.startsWith(BIB_MARK))
            this.bibOpen = this.bibMet = name;
    }
    markEnd(el) {
        const id = this.a(el, 'id') ?? '';
        if (this.openMarks.get(id)?.startsWith(BIB_MARK))
            this.bibOpen = null;
        // (a bookmark that ends right after a caption number, which others began with it, is that number's: the label and number a reference shows)
        const name = this.openMarks.get(id);
        if (name !== undefined && this.endSeq !== null && this.endSeq >= (this.markFrom.get(id) ?? Infinity))
            this.markSeq.set(name, this.endSeq);
        this.openMarks.delete(id);
        this.markFrom.delete(id);
        this.markWait.delete(id);
    }
    /**
     * A bibliography saved here comes back as one: its paragraphs (inside its bookmark) become
     * the bibliography again, unless their text was changed in Word (then they stay as typed).
     */
    joinBibliographies() {
        const saved = this.model?.bibliographies;
        if (!saved)
            return;
        const out = [];
        for (let i = 0; i < this.out.length;) {
            const p = this.out[i];
            if (!p.bib) {
                out.push(p);
                i++;
                continue;
            }
            let j = i;
            while (j < this.out.length && this.out[j].bib === p.bib)
                j++;
            const group = this.out.slice(i, j);
            const mine = saved[Number(p.bib.slice(BIB_MARK.length))];
            const text = group.map((g) => rt.plainText(g.runs)).join('\n');
            if (mine && text === mine.text) {
                const id = this.nextId++;
                this.objects[id] = { kind: 'bib' };
                out.push({ ...p, ps: cleanPara(mine.ps ?? {}), runs: [{ ...p.mark, obj: id, text: OBJECT_CHAR }], style: mine.ps?.style ?? 'Normal', bib: undefined });
            }
            else
                for (const g of group)
                    out.push(g);
            i = j;
        }
        this.out = out;
    }
    /** References point to the caption number inside their bookmark; one pointing elsewhere keeps the text Word showed. */
    resolveRefs() {
        const plain = new Map();
        // the text of the paragraph each bookmark is on (a REF field here shows a whole paragraph's)
        const markText = new Map();
        for (const p of this.out)
            for (const m of p.ps.marks ?? [])
                if (!markText.has(m.toLowerCase()))
                    markText.set(m.toLowerCase(), p.runs.filter((r) => r.obj === undefined).map((r) => r.text).join('').trim());
        for (const ref of this.refs) {
            const target = this.markSeq.get(ref.mark);
            const marked = this.allMarks.has(ref.mark.toLowerCase());
            if (target !== undefined && !ref.above && !ref.page)
                this.objects[ref.id] = { kind: 'ref', target };
            // a bookmark's page, or "above" or "below" it: a field showing it
            else if (marked && (ref.page || ref.above))
                this.objects[ref.id] = { kind: 'field', code: ref.page ? 'pageref' : 'abovebelow', target: ref.mark };
            // a bookmark's text, when it is its whole paragraph (else Word's text, as a bookmark here is a paragraph)
            else if (marked && markText.get(ref.mark.toLowerCase()) === ref.text.trim() && ref.text.trim())
                this.objects[ref.id] = { kind: 'field', code: 'ref', target: ref.mark };
            else {
                plain.set(ref.id, ref.text);
                delete this.objects[ref.id];
            }
        }
        if (!plain.size)
            return;
        const shown = (r) => {
            const { obj: _o, ...style } = r;
            return { ...style, text: plain.get(r.obj) ?? '' };
        };
        for (const p of this.out)
            p.runs = p.runs.map((r) => (r.obj === undefined || !plain.has(r.obj) ? r : shown(r)));
        // and in text held inside objects (table cells, text boxes) and headers and footers
        const seen = new WeakSet();
        const walk = (v) => {
            if (!v || typeof v !== 'object' || seen.has(v))
                return;
            seen.add(v);
            if (Array.isArray(v)) {
                for (let i = 0; i < v.length; i++) {
                    const r = v[i];
                    if (r && typeof r === 'object' && r.text === OBJECT_CHAR && typeof r.obj === 'number' && plain.has(r.obj))
                        v[i] = shown(r);
                    else
                        walk(r);
                }
            }
            else
                for (const x of Object.values(v))
                    walk(x);
        };
        walk(this.objects);
        walk(this.out.map((p) => p.ps.section));
        walk(this.firstHf);
        walk(this.lastHf);
    }
    // ---------------------------------------------------------------- pictures and structures
    /**
     * A Word shape's outline as one of the library's: ours by its name ("Shape 3"), else Word's
     * preset of the same look (none for a plain rectangle, which is a text box).
     */
    shapeGeo(spPr, name) {
        const mine = /^Shape (\d+)$/.exec(name);
        const kept = mine ? this.model?.geos?.[Number(mine[1])] : undefined;
        if (kept && GEO_BY_ID.has(kept))
            return kept;
        const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
        if (!prst || prst === 'rect')
            return undefined;
        return GEOS.find((g) => g.prst === prst)?.id;
    }
    /**
     * A shape's solid fill as "#rrggbb": an RGB colour as given, a theme colour (a:schemeClr, Shape
     * Fill ▸ Theme Colors) from the document's theme with its lighter and darker changes (lumMod,
     * lumOff...: ECMA-376 part 1, 20.1.2.3), a system colour as last shown. Null when there is none to read.
     */
    solidFillOf(spPr) {
        return this.colourOf(kids(kid(spPr, 'solidFill'))[0]);
    }
    /** A DrawingML colour element (a:srgbClr, a:schemeClr, a:sysClr) as "#rrggbb", as solidFillOf reads it. */
    colourOf(c) {
        if (!c)
            return null;
        const ok = (v) => (v && /^[0-9a-f]{6}$/i.test(v) ? v : null);
        if (c.localName === 'srgbClr') {
            const v = ok(c.getAttribute('val'));
            return v ? `#${v.toLowerCase()}` : null;
        }
        let hex = null;
        // (a system color without the color it last was: the window's is white, the rest black; a preset color by its name,
        // ST_PresetColorVal, ECMA-376 Part 1, 20.1.10.48)
        if (c.localName === 'sysClr')
            hex = c.hasAttribute('lastClr') ? ok(c.getAttribute('lastClr')) : c.getAttribute('val') === 'window' ? 'ffffff' : '000000';
        else if (c.localName === 'prstClr')
            hex = presetColorHex(c.getAttribute('val') ?? '');
        else if (c.localName === 'schemeClr') {
            const theme = this.themeColors();
            const v = c.getAttribute('val') ?? '';
            // (the text and background names stand for the theme's dark and light colors as the document's color map has them, Word's own by default)
            hex = theme ? ok(themeColorHex(theme, v, this.schemeNames())) : null;
        }
        return hex ? applyColorMods(hex, kids(c)).toLowerCase() : null;
    }
    drawing(el, r, ctx) {
        const box = kid(el, 'inline') ?? kid(el, 'anchor');
        if (!box)
            return;
        const ext = kid(box, 'extent');
        const shown = { w: fromEmuOr(ext?.getAttribute('cx')), h: fromEmuOr(ext?.getAttribute('cy')) };
        // a figure named in the Selection Pane: which of ours it is goes by the name it would have had
        const pr = kid(box, 'docPr');
        const name = this.model?.floats?.[Number(pr?.getAttribute('id'))]?.was ?? ownName(pr, box) ?? pr?.getAttribute('name') ?? '';
        // alt text: a structure's own, not the description by SMILES written when it has none
        const descr = kid(box, 'docPr')?.getAttribute('descr')?.trim() ?? '';
        const alt = descr && !/^Chemical structure( \(SMILES\): | or scheme$)/.test(descr) ? { alt: descr } : {};
        // in the line: its own name and hidden mark (a floating figure keeps them on its float)
        const pane = box.localName === 'inline' ? this.paneOf(pr, box) : {};
        const wordPr = Object.keys(pane).length ? { wordPr: pane } : {};
        const data = kid(box, 'graphic', 'graphicData');
        const pic = kid(data, 'pic');
        const wsp = kid(data, 'wsp');
        // ink drawn in Word: each of its lines, where it is
        const part = kid(data, 'contentPart'), ink = part && this.wordInk(part);
        if (ink) {
            const base = this.floatOf(box, null, shown.w), { align: _, ...float } = base ?? { wrap: 'front', x: 0, y: 0 };
            // (each line takes the ink's place in the stack, in their order, not the ink itself)
            const own = base && this.stack[this.stack.length - 1]?.fl === base ? this.stack.pop() : null;
            // (Word's own name for it is not one given in the Selection Pane)
            if (/^Ink \d+$/.test(float.name ?? ''))
                delete float.name;
            ink.pieces.forEach((p, k) => {
                const fl = { ...float, x: round(float.x + p.x), y: round(float.y + p.y) };
                if (own)
                    this.stack.push({ ...own, fl, sub: k });
                this.emitObject(ctx, { kind: 'textbox', geo: p.geo, runs: [], w: round(p.w), h: round(p.h), float: fl, fill: p.color, ...(p.transparency ? { clear: p.transparency } : {}) }, r);
            });
            return;
        }
        // a text box, or a shape with no text in it (Word's Insert > Shapes)
        if (wsp && this.wordShape(wsp, name, shown, (look) => (box.localName === 'anchor' ? this.floatOf(box, look, shown.w) : null) ?? { wrap: 'topBottom', x: 0, y: 0, ...(box.localName === 'inline' ? { inline: true } : {}) }, r, ctx))
            return;
        const chartEl = kid(data, 'chart');
        if (!pic && chartEl) {
            // a chart: Word's own (its numbers come from what Word cached), or ours when it charts the same numbers
            const path = this.relTarget(rAttr(chartEl, 'id'));
            const got = path ? readChart(this.pkg, path, shown.w, shown.h, this.themeColors()) : null;
            if (!got) {
                this.warn('shapes');
                return;
            }
            const mine = new RegExp(`^${CHART_NAME} (\\d+)$`).exec(name);
            const kept = mine ? this.model?.charts?.[Number(mine[1])] : undefined;
            // (and, in files with its print, still the same type with the same look: not changed in Word)
            const print = mine ? this.model?.chartPrints?.[Number(mine[1])] : undefined;
            // (a chart with points past the most read was edited in Word, which our own save never writes: the points past the cut
            // were not compared, so a value there changed with the rest the same would read as unchanged and say nothing about the cut)
            const ours = !!kept && !got.cut && sameBoxData(kept, got.box) && (typeof print !== 'string' || chartPrintMatches(print, got));
            // (ours: with the workbook embedded beside it when that was the chart's original, coordinators #736)
            const chosen = sizedBox(ours ? withFileBook(freshBox(kept), kept, got) : got.box, shown.w, shown.h);
            if (ours)
                rethemed(chosen.chart, this.themeColors());
            // (Word's own chart, at whatever size it is shown: what of it can't be kept is said)
            if (!ours && got.partial)
                this.warn('chartParts');
            if (!ours && got.cut)
                this.warn('chartCut');
            if (got.bookTooBig)
                this.warn('chartBook');
            const float = box.localName === 'anchor' ? this.floatOf(box, null, shown.w) : null;
            this.emitObject(ctx, { kind: 'picture', src: chartBoxPng(chosen, shown.w, shown.h), w: round(shown.w), h: round(shown.h), px: { w: chosen.chart.w, h: chosen.chart.h }, chart: chosen, ...(float ? { float } : {}), ...wordPr, ...alt }, r);
            return;
        }
        const group = kid(data, 'wgp');
        if (!pic && !group) {
            this.warn('shapes');
            return;
        }
        const float = box.localName === 'anchor' ? this.floatOf(box, pic ? readLook(kid(pic, 'spPr')) : null, shown.w) : null;
        // one of our structures (or diagrams): its drawing from our part
        const ours = new RegExp(`^${DRAWING_NAME} (\\d+)$`).exec(name);
        const m = ours ? this.model?.drawings?.[Number(ours[1])] : undefined;
        const look = pic ? readLook(kid(pic, 'spPr')) : null;
        const mineNow = !!m?.contents && this.isOurDrawing(m, pic, descr, group);
        // one of ours by its name whose picture is no longer the one written: Word's picture
        if (m?.contents && !mineNow)
            this.warn(!pic && group ? 'diagramChanged' : 'drawingChanged');
        if (m?.contents && mineNow) {
            // cropped or recoloured in Word: the structure (whole, and in its colors), with them kept to save back to Word
            const wordLook = this.wordLookOf(pic, m);
            if (wordLook)
                this.warn('drawingCrop');
            // (the size it is shown at, uncropped)
            const c = wordLook?.crop;
            const fullW = c ? shown.w / cropFraction(c.l, c.r) : shown.w;
            const natural = shownSize({ w: m.w, h: m.h }, 1, this.textW);
            const scale = Math.abs(natural.w - fullW) < 0.75 || m.w <= 0 ? undefined : round(fullW / m.w, 1e4);
            // a diagram's shapes may have been typed into in Word: their words go back into its text
            const contents = group ? retypedDiagram(structuredClone(m.contents), groupTexts(group)) : structuredClone(m.contents);
            // turned and flipped as a whole (Arrange > Rotate), on the picture or on the group of shapes
            const turn = xfrmTurn(kid(pic ? kid(pic, 'spPr') : kid(group, 'grpSpPr'), 'xfrm'));
            this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(m.frame ? { frame: structuredClone(m.frame) } : {}), ...(look ? { look } : {}), ...(float ? { float } : {}), ...wordPr, ...(contentsAlt(contents) ? {} : alt), ...turn, ...(m.ole ? { ole: m.ole } : {}), ...(m.fromPicture ? { fromPicture: structuredClone(m.fromPicture) } : {}), ...(wordLook ? { wordLook: { ...wordLook, print: contentsPrint(contents) } } : {}) }, r);
            return;
        }
        // Word's own group of pictures (pictures kept together, such as a trace over its table): each picture where the group puts it
        if (!pic && group) {
            this.wordGroup(group, box, shown, r, ctx, float);
            return;
        }
        if (!pic) {
            this.warn('shapes');
            return;
        }
        this.wordPicture(pic, name, { ...alt, ...wordPr }, shown, r, ctx, look, float);
    }
    /**
     * A shape of Word's (wps:wsp) as one of ours: a text box with its text, fill, line and place, or
     * a shape with no text in it, empty; a line or connector as an arrow, a shape of its own geometry
     * as a freeform (wordPaths), one the library has no shape for as a box. False (nothing added) for
     * one not read here. `place` is where it goes, given its frame and shadow; `inGroup`: one of a
     * Word group's shapes, whose boxes keep their height. A line, connector or outline of its own is
     * turned and flipped with its group (`groupTurn`); a box or text box is placed where the group
     * puts it but stays upright, as one turned on its own does.
     */
    wordShape(wsp, name, shown, place, r, ctx, inGroup = false, /** The Word group's turn and flips, when it has any. */ groupTurn) {
        const spPr = kid(wsp, 'spPr');
        const content = kid(wsp, 'txbx', 'txbxContent');
        const ext = kid(spPr, 'xfrm', 'ext');
        const emu = { w: emuOf(ext?.getAttribute('cx')) || 0, h: emuOf(ext?.getAttribute('cy')) || 0 };
        // ink drawn here: ink again, as Word has it now (one turned in Word, or with text put in it, is read as Word's own shape)
        const ink = content || groupTurn || Number(kid(spPr, 'xfrm')?.getAttribute('rot')) ? null : readInkXml(name, spPr, shown.w, shown.h, (f) => this.colourOf(kids(f)[0]), xfrmTurn(kid(spPr, 'xfrm')));
        if (ink) {
            this.emitObject(ctx, { kind: 'textbox', geo: ink.geo, runs: [], w: round(shown.w), h: round(shown.h), float: place(null), fill: ink.look.color, ...(ink.look.transparency ? { clear: ink.look.transparency } : {}) }, r);
            return true;
        }
        if (content) {
            // a text box: its text, fill, line and place (what it has none of its own of, from the shape style)
            const st = this.shapeStyle(wsp, spPr);
            const look = styledLook(readLook(spPr), spPr, st);
            const fillClr = this.solidFillOf(spPr);
            const grad = gradOf(kid(spPr, 'gradFill'));
            // (its own solid fill with no color that can be read: none, as a freeform's has it, rather than white over what is behind it; said, fillUnread)
            const fill = fillClr ?? (kid(spPr, 'noFill') || kid(spPr, 'solidFill') ? undefined : grad?.fill) ?? st.fill ?? undefined;
            // (a fill it asks for that can't be read here, its own or its style's: the box comes in unfilled, and that is said)
            if (this.fillUnread(spPr, st, fill, fillClr))
                this.warn('fills');
            const float = place(look);
            const { runs, paras, cmtLeft } = this.boxText(content, true);
            let geo = this.shapeGeo(spPr, name);
            // (a preset the library has no shape for: a plain box, as a shape with no text is, and said so)
            const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
            if (!geo && prst && prst !== 'rect')
                this.warn('boxes');
            // a shape of its own geometry (one outline, not turned): that outline, flipped with its group, and
            // turned with it when the group's turn leaves the box as it is (half turns); a box can't be turned
            // by a quarter or less, so the outline then stays upright in it, and that is said
            const sideways = upright(groupTurn);
            // (a preset shape that points a way, an arrow or a triangle, in a turned or flipped group: it can't turn here)
            // (and any box in a group turned other than by half turns: it stays upright)
            // (and its text in a group where the shape and the group turn it upside down: Word turns the text with the shape, 180 degrees more under
            // a vertical flip, and not when the text is kept upright, bodyPr upright; ECMA-376 Part 1, 20.1.7.6 xfrm, 21.1.2.1.1 bodyPr; here it stays upright)
            // (also for a box of an outline of its own: the outline turns with the group, but its text can't, and the maintainer wants that said, tests/postmerge-1163)
            const keepsUpright = ['1', 'true'].includes(kid(wsp, 'bodyPr')?.getAttribute('upright') ?? '');
            const text = inGroup && runs.some((q) => q.text.trim()) && !keepsUpright;
            if (sideways || (geo && looksTurned(groupTurn, geo)) || (text && textUpsideDown(xfrmTurn(kid(spPr, 'xfrm')), groupTurn)))
                this.warn('upright');
            if (!geo && kid(spPr, 'custGeom')) {
                // (one turned on its own is read unturned, upright in its box, and said; as is one in a quarter-turned group)
                const own = !!Number(kid(spPr, 'xfrm')?.getAttribute('rot'));
                const paths = own ? null : wordShapePaths(spPr, shown.w, shown.h, emu, sideways ? { ...groupTurn, rot: 0 } : groupTurn);
                if (paths?.cut)
                    this.warn(paths.thinnedOnly ? 'pathsThinned' : 'pathsCut');
                if (paths?.length === 1 && paths[0].closed)
                    geo = freeformId(paths[0].pts, { x1: 0, y1: 0, x2: shown.w, y2: shown.h }, true);
                else if (!(paths?.cut && !paths.length))
                    this.warn('boxes');
            }
            // a box in a group (a diagram's, opened as Word has it): its height kept, and its text in
            // the middle when Word has it there, rather than the box shrinking to its text
            if (!geo && inGroup && kid(wsp, 'bodyPr')?.getAttribute('anchor') === 'ctr')
                geo = 'rect';
            const o = { kind: 'textbox', runs, w: round(shown.w), float, ...(geo ? { geo, h: round(shown.h) } : inGroup ? { h: round(shown.h) } : {}), ...(paras.some((q) => Object.keys(q).length) ? { paras } : {}), ...(grad ? { wfill: grad.xml } : {}), ...(fill ? { fill } : {}), ...(look ? { look } : {}) };
            this.emitObject(ctx, o, r);
            // (a comment on a point in a text box with no text: on the text box)
            if (cmtLeft.length && !ctx.cell)
                this.cmtOnObject(new Set(this.cmtMet), this.piece(ctx).runs, cmtLeft);
            return true;
        }
        // a shape with no text in it (Word's Insert > Shapes): one of ours, empty
        let bareGeo = spPr && (kid(spPr, 'prstGeom') || kid(spPr, 'custGeom')) ? this.shapeGeo(spPr, name) ?? (kid(spPr, 'prstGeom')?.getAttribute('prst') === 'rect' ? 'rect' : null) : null;
        // a line, connector or shape of its own geometry: as arrows and freeforms
        if (!bareGeo && this.wordPaths(wsp, spPr, shown, emu, place, r, ctx, groupTurn))
            return true;
        // a shape of Word's the library has no shape for: a box, with its fill and outline (said so)
        if (!bareGeo && kid(spPr, 'prstGeom')) {
            bareGeo = 'rect';
            this.warn('boxes');
        }
        if (!bareGeo)
            return false;
        const st = this.shapeStyle(wsp, spPr);
        const look = styledLook(readLook(spPr), spPr, st);
        const fillClr = this.solidFillOf(spPr);
        const grad = gradOf(kid(spPr, 'gradFill'));
        // (its own solid fill with no color that can be read: none, as in a text box)
        const fill = fillClr ?? (kid(spPr, 'noFill') || kid(spPr, 'solidFill') ? undefined : grad?.fill) ?? st.fill ?? undefined;
        if (this.fillUnread(spPr, st, fill, fillClr))
            this.warn('fills');
        const float = place(look);
        // (a box in a group turned other than by half turns stays upright, and one that points a way stays as it was: said)
        if (upright(groupTurn) || looksTurned(groupTurn, bareGeo))
            this.warn('upright');
        this.emitObject(ctx, { kind: 'textbox', geo: bareGeo, runs: [], w: round(shown.w), h: round(shown.h), float, ...(grad ? { wfill: grad.xml } : {}), ...(fill ? { fill } : {}), ...(look ? { look } : {}) }, r);
        return true;
    }
    /**
     * What a Word shape's style (wps:style) gives it where it has no fill or line of its own: the fill's colour (a:fillRef; none for
     * index 0, ECMA-376 Part 1, 20.1.4.2.10), `fillLost` when it asks for one this reader can't give (an index of 1001 or more is the
     * theme's background fill list, bgFillStyleLst, which isn't read here, or a colour that isn't one), and the line's colour (a:lnRef;
     * null for index 0, no line, undefined when the style says nothing: no reference, or one with no index, which is no reference).
     */
    shapeStyle(wsp, spPr) {
        const fillRef = kid(wsp, 'style', 'fillRef'), lnRef = kid(wsp, 'style', 'lnRef');
        const fi = styleIdx(fillRef), li = styleIdx(lnRef);
        const ownFill = ['solidFill', 'gradFill', 'pattFill', 'blipFill', 'noFill', 'grpFill'].some((n) => kid(spPr, n));
        let fill = null;
        if (!ownFill && fi !== null && fi > 0 && fi < 1001)
            fill = this.colourOf(kids(fillRef)[0]);
        const fillLost = !ownFill && fi !== null && fi > 0 && !fill;
        const line = li === null ? undefined : li === 0 ? null : this.colourOf(kids(lnRef)[0]) ?? '#000000';
        return { fill, fillLost, line };
    }
    /**
     * Whether a shape asks for a fill this reader can't give: the style's unreadable one (shapeStyle's fillLost), or its own (a pattern or picture, one it
     * couldn't read, or the group's, which isn't read: a:grpFill).
     */
    asksFill(spPr, st) {
        return st.fillLost || ['solidFill', 'gradFill', 'pattFill', 'blipFill', 'grpFill'].some((n) => kid(spPr, n));
    }
    /** Whether a shape that is kept came in without the fill it asks for (asksFill): its own solid fill whose color could not be read included. */
    fillUnread(spPr, st, fill, fillClr) {
        return (!fill && this.asksFill(spPr, st)) || (!fillClr && !kid(spPr, 'noFill') && !!kid(spPr, 'solidFill'));
    }
    /**
     * A line, connector or shape of its own geometry of Word's (wordShapePaths): each open path an
     * arrow (with Word's line ends, color, width and dashes) in a figure of its own, each closed one a
     * freeform shape with its fill and outline. False (nothing added) when it is none of these.
     */
    wordPaths(wsp, spPr, shown, emu, place, r, ctx, groupTurn) {
        const paths = wordShapePaths(spPr, shown.w, shown.h, emu, groupTurn);
        if (!paths)
            return false;
        if (paths.cut)
            this.warn(paths.thinnedOnly ? 'pathsThinned' : 'pathsCut');
        const ln = kid(spPr, 'ln');
        // the line: its own, or the shape style's (wps:style's a:lnRef) when it gives none; a style line of index 0 is no line (20.1.4.2.19 lnRef idx)
        const st = this.shapeStyle(wsp, spPr);
        const ownLine = hasOwnLine(ln);
        const lineClr = ln && kid(ln, 'noFill') ? null : this.solidFillOf(ln) ?? (!ownLine && st.line === null ? null : st.line ?? (ln ? '#000000' : null));
        // the fill, when the shape gives none of its own: the shape style's (a:fillRef)
        const styleFill = st.fill;
        // (a fill it asks for, its own or the style's, that can't be read here: said where a shape is left unfilled or gone for it)
        const asksFill = this.asksFill(spPr, st);
        const width = ln?.getAttribute('w') ? fromEmuOr(ln.getAttribute('w'), 0.75) : 0.75;
        const dash = kid(ln, 'prstDash')?.getAttribute('val');
        const dashed = !!dash && dash !== 'solid';
        const shadow = readLook(spPr)?.shadow;
        for (const p of paths) {
            const xs = p.pts.map((q) => q.x), ys = p.pts.map((q) => q.y);
            const box = { x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) };
            const tail = p.pts[0], head = p.pts[p.pts.length - 1];
            const loop = Math.hypot(head.x - tail.x, head.y - tail.y) < 0.5;
            if (p.closed || loop) {
                // a freeform shape (an open one that ends where it starts: its outline only)
                if (box.x2 - box.x1 < 0.01 || box.y2 - box.y1 < 0.01)
                    continue;
                const closed = p.closed;
                const fill = closed && p.filled ? this.solidFillOf(spPr) ?? (kid(spPr, 'gradFill') ? gradOf(kid(spPr, 'gradFill'))?.fill : undefined) ?? styleFill ?? undefined : undefined;
                // (one kept for its outline is unfilled, and said so; one left out for having nothing else to show is said to be left out)
                if (closed && p.filled && !fill && asksFill)
                    this.warn(lineClr ? 'fills' : 'shapes');
                if (!fill && !lineClr)
                    continue;
                const look = { ...(lineClr ? { frame: round(width) } : {}), ...(lineClr && lineClr !== '#000000' ? { frameColor: lineClr } : {}), ...(shadow ? { shadow } : {}) };
                const fl = place(look);
                if (!fl.inline) {
                    fl.x = round(fl.x + box.x1);
                    fl.y = round(fl.y + box.y1);
                }
                this.emitObject(ctx, { kind: 'textbox', geo: freeformId(p.pts, box, closed), runs: [], w: round(box.x2 - box.x1), h: round(box.y2 - box.y1), float: fl, ...(fill ? { fill } : {}), ...(look.frame || look.shadow ? { look } : {}) }, r);
                continue;
            }
            if (!lineClr)
                continue;
            // Word's "head end" is where the line starts, its "tail end" where it finishes
            const end = (n) => { const e = kid(ln, n); const t = e?.getAttribute('type'); return t && t !== 'none' ? e : null; };
            const atStart = end('headEnd'), atEnd = end('tailEnd');
            const pts = atStart && !atEnd ? [...p.pts].reverse() : p.pts;
            const one = atEnd ?? atStart;
            const size = (k) => (k === 'sm' ? 0.6 : k === 'lg' ? 1.5 : 1);
            const lw = Math.max(width, 0.5);
            const a = pts[0], b = pts[pts.length - 1];
            // (one straight segment is a straight arrow; anything else follows its path, as curves)
            const straight = pts.length === 4 && [pts[1], pts[2]].every((q) => Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) < 1e-6 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) ** 2));
            const pad = 2 + lw * 4 * size(one?.getAttribute('w'));
            const frame = { x: round(box.x1 - pad), y: round(box.y1 - pad), w: round(box.x2 - box.x1 + 2 * pad), h: round(box.y2 - box.y1 + 2 * pad) };
            const arrow = {
                id: 1, tail: { x: a.x, y: a.y }, head: { x: b.x, y: b.y }, headStyle: one ? 'full' : 'none', tailStyle: atStart && atEnd ? 'full' : 'none',
                headType: one?.getAttribute('type') === 'arrow' ? 'angle' : 'solid', line: dashed ? 'dashed' : 'solid', noGo: false, equilibrium: false, sweep: 0,
                headLength: lw * 10 * size(one?.getAttribute('len')), headWidth: lw * 2.5 * size(one?.getAttribute('w')), lineWidth: round(width),
                ...(lineClr !== '#000000' ? { color: lineClr } : {}),
                ...(straight ? {} : { bez: pts.slice(1, -1).map((q) => chordLocal(a, b, q)) }),
            };
            // (floating where the line is; one in line with the text stays in the line)
            const fl = place(null);
            if (!fl.inline) {
                fl.x = round(fl.x + frame.x);
                fl.y = round(fl.y + frame.y);
            }
            this.emitObject(ctx, { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [arrow], shapes: [] }, frame, ...(fl.inline ? {} : { float: fl }) }, r);
        }
        return true;
    }
    /**
     * A group of pictures Word made (Group, or pasted as one), not one of ours: each picture is a
     * figure of its own, placed where the group has it and grouped with the rest (as Arrange >
     * Group does), so they move together. A group in the line becomes figures above and below the
     * text at the paragraph. Its shapes and text boxes are read as text boxes and shapes of ours,
     * placed and grouped the same way (so one of our diagrams changed in Word opens as Word has it),
     * its lines and connectors as arrows; anything else in it is left out (and said so).
     */
    wordGroup(group, box, shown, r, ctx, float) {
        // (the group's place as the caller read it, once: reading it again would leave the first in the stack with no figure)
        const base = float ?? { wrap: 'topBottom', x: 0, y: 0, gapTop: 0, gapBottom: 0 };
        // (each picture takes the group's place in the stack, not the group itself)
        const at = this.stack.findIndex((e) => e.fl === base);
        const base0 = at >= 0 ? this.stack.splice(at, 1)[0] : null;
        const rh = base0 ? base0.rh : null;
        const g = this.newGroup();
        const pics = groupPictures(group);
        if (pics.skipped)
            this.warn('shapes');
        // (a group inside it turned or flipped on its own: only the outermost group's turn is applied, so what is in it came in as it was before that turn)
        if (pics.nestedTurn)
            this.warn('nestedTurn');
        // (written back as one group while its pictures stay together in this paragraph: audit G2-14)
        const root = groupSpace(kid(group, 'grpSpPr', 'xfrm'));
        // the group's own space to points on the page, at the size it is shown
        // (a group shown with no width or height where its children have one keeps their size on that side: points per EMU)
        const kx = root.ext.w > 0 ? (shown.w > 0 ? shown.w / root.ext.w : 1 / EMU) : 0, ky = root.ext.h > 0 ? (shown.h > 0 ? shown.h / root.ext.h : 1 / EMU) : 0;
        // the group turned or flipped as a whole (its own a:xfrm): each picture's middle flipped and
        // turned round the group's middle, and the picture turned and flipped with it
        const gt = xfrmTurn(kid(group, 'grpSpPr', 'xfrm'));
        const turned = !!(gt.rot || gt.flipH || gt.flipV);
        const a = ((gt.rot ?? 0) * Math.PI) / 180;
        // (the middle it turns about: of the size the group is drawn at, which is its children's where it has none of its own on a side, not the size it is shown at)
        const midW = (root.ext.w * kx) / 2, midH = (root.ext.h * ky) / 2;
        const onePicture = (found) => {
            const { pic, w, h } = found;
            let { x, y } = found;
            const size = { w: round(w * kx), h: round(h * ky) };
            if (size.w <= 0 || size.h <= 0)
                return;
            if (turned) {
                let dx = (x + w / 2) * kx - midW, dy = (y + h / 2) * ky - midH;
                if (gt.flipH)
                    dx = -dx;
                if (gt.flipV)
                    dy = -dy;
                const cx = midW + dx * Math.cos(a) - dy * Math.sin(a), cy = midH + dx * Math.sin(a) + dy * Math.cos(a);
                x = kx > 0 ? (cx - (w * kx) / 2) / kx : x;
                y = ky > 0 ? (cy - (h * ky) / 2) / ky : y;
            }
            // (each picture where the group puts it, its own border drawn round it; the group's effects,
            // what of them its border doesn't take, kept clear of by the text)
            const look = readLook(kid(pic, 'spPr'));
            const [pl, pt] = lookExtent(look ?? undefined);
            const fl = { ...base, x: round(base.x + x * kx - pl), y: round(base.y + y * ky - pt), group: g };
            delete fl.name;
            delete fl.effect;
            // (a group aligned on the page, centered or on the right: each picture at its own place in
            // it, from the group's left as worked out, not aligned itself)
            delete fl.align;
            const fx = box.localName === 'anchor' ? effectBeyond(box, look ?? undefined) : null;
            if (fx)
                fl.effect = fx;
            // (each member just above the one before it in the group's drawing order, between the group's place in the stack and the next figure's: a picture in front of a shape stays in front)
            if (rh !== null)
                this.stack.push({ fl, rh, seq: base0.seq, sub: found.order });
            const pr = kid(pic, 'nvPicPr', 'cNvPr');
            const pane = this.paneOf(pr, box);
            if (pane.name)
                fl.name = pane.name;
            // (hidden in the Selection Pane on its own cNvPr, besides the group's: ECMA-376 Part 1, DrawingML cNvPr hidden)
            if (pane.hidden)
                fl.hidden = true;
            const descr = pr?.getAttribute('descr')?.trim() ?? '';
            const name = this.model?.floats?.[Number(pr?.getAttribute('id'))]?.was ?? pr?.getAttribute('name') ?? '';
            this.wordPicture(pic, name, descr ? { alt: descr } : {}, size, r, ctx, look, fl, turned ? gt : undefined);
        };
        let left = false;
        const oneShape = (found) => {
            const { sp, x, y, w, h } = found;
            const size = { w: round(w * kx), h: round(h * ky) };
            // where it goes in the group, in points (worked out in points, so a group with no height or width, all its
            // connectors in a line, still puts each where its turn has it)
            let at = { x: x * kx, y: y * ky };
            // (its middle moved where the group's turn and flips put it, as a picture's above; its outline turned with it in wordShape)
            if (turned) {
                let dx = (x + w / 2) * kx - midW, dy = (y + h / 2) * ky - midH;
                if (gt.flipH)
                    dx = -dx;
                if (gt.flipV)
                    dy = -dy;
                const cx = midW + dx * Math.cos(a) - dy * Math.sin(a), cy = midH + dx * Math.sin(a) + dy * Math.cos(a);
                at = { x: cx - (w * kx) / 2, y: cy - (h * ky) / 2 };
            }
            // (a straight line or connector may have no width or no height: read as a line still)
            if (size.w < 0 || size.h < 0 || (size.w <= 0 && size.h <= 0)) {
                left = true;
                return;
            }
            const place = (look) => {
                const [pl, pt] = lookExtent(look ?? undefined);
                const fl = { ...base, x: round(base.x + at.x - pl), y: round(base.y + at.y - pt), group: g };
                delete fl.name;
                delete fl.effect;
                delete fl.align;
                const fx = box.localName === 'anchor' ? effectBeyond(box, look ?? undefined) : null;
                if (fx)
                    fl.effect = fx;
                // (hidden in the Selection Pane on the shape's own wps:cNvPr, besides the group's: as a picture's above)
                if (yes(kid(sp, 'cNvPr')?.getAttribute('hidden') ?? null))
                    fl.hidden = true;
                if (rh !== null)
                    this.stack.push({ fl, rh, seq: base0.seq, sub: found.order });
                return fl;
            };
            // (the name '' so a shape named Shape 3 in the group isn't taken for this file's own Shape 3)
            if (!this.wordShape(sp, '', size, place, r, ctx, true, turned ? gt : undefined))
                left = true;
        };
        // (pictures and shapes in the order the group draws them: in an inline group, which has no place in the stack, the order they are put in the text is what puts one in front of another)
        if (rh === null) {
            const inOrder = [...pics.found.map((f) => ({ at: f.order, run: () => onePicture(f) })), ...pics.shapes.map((f) => ({ at: f.order, run: () => oneShape(f) }))].sort((x, y) => x.at - y.at);
            for (const m of inOrder)
                m.run();
        }
        else {
            for (const f of pics.found)
                onePicture(f);
            for (const f of pics.shapes)
                oneShape(f);
        }
        if (left && !pics.skipped)
            this.warn('shapes');
    }
    /**
     * A number for a new group of floating figures, not used by any group kept in the file: the next above the highest,
     * and below GROUP_LIMIT, as every new group number is (a kept one near the limit does not push a Word group's past it).
     */
    newGroup() {
        this.groups ??= groupNumberSource(Object.values(this.model?.floats ?? {}).flatMap((f) => (typeof f?.group === 'number' ? [f.group] : [])));
        return this.groups();
    }
    groups = null;
    /** A picture (pic:pic) of Word's: its file, cropping, effects and turn. */
    wordPicture(pic, name, alt, shown, r, ctx, look, float, outer) {
        const blip = kid(pic, 'blipFill', 'blip');
        const svg = blip ? Array.from(blip.getElementsByTagNameNS('*', 'svgBlip'))[0] : undefined;
        let target = this.relTarget(rAttr(svg, 'embed')) ?? this.relTarget(rAttr(blip, 'embed'));
        // Picture Format: Word's effects, and the original when sharpening or Remove Background is worked into the blip
        const got = readPictureFx(blip, kid(pic, 'spPr'));
        if (got.dropped)
            this.warn('pictureFx');
        if (got.reshaped)
            this.warn('pictureShape');
        const fx = got.fx;
        const layer = got.layer && !svg ? this.relTarget(got.layer) : null;
        if (fx && layer && this.pkg.bytes(layer))
            target = layer;
        else if (fx) {
            delete fx.sharpen;
            delete fx.bg;
        }
        const mine = /^Picture (\d+)$/.exec(name);
        const tol = mine ? this.model?.pictureTol?.[Number(mine[1])] : undefined;
        if (fx?.bg && typeof tol === 'number' && tol > 0 && tol <= 1)
            fx.bg.tol = tol;
        const sr = kid(kid(pic, 'blipFill'), 'srcRect');
        // a negative side (an inset, which srcRect allows) is read as 0 here: Document pictures and
        // their writers (Word, OpenDocument, Rich Text, PDF) only cut, so an inset would need all of
        // them changed; spreadsheet pictures draw insets (sheet-objects.ts, pictureCrop)
        const f = (k) => Math.max(0, dmlFraction(sr?.getAttribute(k), 0));
        const crop = sr ? { l: f('l'), t: f('t'), r: f('r'), b: f('b') } : null;
        // turned and flipped (a:xfrm's rot in 60000ths of a degree)
        // (and, in a group turned or flipped as a whole, the group's turn with it)
        const own = xfrmTurn(kid(kid(pic, 'spPr'), 'xfrm'));
        const turn = outer ? turnInGroup(own, outer) : own;
        const more = { ...(crop && (crop.l || crop.t || crop.r || crop.b) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b) ? { crop } : {}), ...(tidyFx(fx) ? { fx: tidyFx(fx) } : {}), ...alt, ...turn };
        this.picture(target, shown, r, ctx, look, float, more);
    }
    /**
     * Whether a picture named as one of our drawings is that drawing, and not one Word copied in
     * from another of our files (Word keeps the name, so the copy's number can be one this file
     * uses for something else). The picture's bytes match what was written; or, when Word has
     * stored the picture afresh, its alt text (the structure's SMILES, unless typed) still does.
     * Files from before the fingerprints were kept are taken by the name.
     */
    /** The cropping and color changes Word made to one of our structure's pictures, if any (those it shows live; not effects worked in). */
    wordLookOf(pic, m) {
        if (!pic)
            return null;
        const sr = kid(pic, 'blipFill', 'srcRect');
        const f = (k) => Math.max(0, dmlFraction(sr?.getAttribute(k), 0));
        const crop = { l: f('l'), t: f('t'), r: f('r'), b: f('b') };
        const cropped = cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b) && (crop.l || crop.t || crop.r || crop.b);
        const got = readPictureFx(kid(pic, 'blipFill', 'blip'), null).fx;
        const fx = got ? tidyFx({ ...(got.bright ? { bright: got.bright } : {}), ...(got.contrast ? { contrast: got.contrast } : {}), ...(got.recolor ? { recolor: got.recolor } : {}), ...(got.alpha ? { alpha: got.alpha } : {}), ...(got.clear ? { clear: got.clear } : {}) }) : undefined;
        if (!cropped && !fx)
            return null;
        return { ...(cropped ? { crop } : {}), ...(fx ? { fx } : {}), w: m.w, h: m.h };
    }
    isOurDrawing(m, pic, descr, group = null) {
        if (m.png === undefined && m.alt === undefined && m.svg === undefined)
            return true;
        // a diagram written as a group of its shapes (Word reads that, not the picture): ours while the
        // group holds the shapes as they would be written now, in their order, by their names, places,
        // sizes and text, whatever its alt text (the person's to change, #757). Names alone are
        // generic (Rectangle 1): a shape moved or retyped in Word, or another document's diagram
        // pasted in, leaves the alt text to tell. A shape's geometry, fill or outline
        // changed in Word, a shape added or taken out there, or a picture or other shape put in the
        // group, makes it Word's whatever the alt text says: the diagram here would draw it as it was
        if (!pic && group && m.contents) {
            const want = diagramShapePrints(m.contents, this.drawingStyle);
            const have = kids(group).filter((k) => k.localName === 'wsp').map(wspPrint);
            if (want && want.length) {
                if (groupHasOtherShapes(group) || want.length !== have.length)
                    return false;
                if (want.some((n, i) => !sameShapeLook(n, have[i])))
                    return false;
                if (want.every((n, i) => n === have[i]))
                    return true;
            }
        }
        const blip = kid(pic, 'blipFill', 'blip');
        const path = this.relTarget(rAttr(blip, 'embed'));
        const bytes = path ? this.pkg.bytes(path) : null;
        if (m.png !== undefined && bytes && bytesHash(bytes) === m.png)
            return true;
        // the SVG, which Word keeps as written: the picture is ours exactly while it is the same (the
        // alt text is the person's to change, and stays with a picture changed by Change Picture).
        // With no SVG (a file saved again by a program that leaves it out), the PNG's look tells, when
        // the file kept it (#757); without it, the alt text Change Picture keeps can't
        if (m.svg !== undefined && pic) {
            const svg = Array.from(blip?.getElementsByTagNameNS('*', 'svgBlip') ?? [])[0];
            const svgPath = this.relTarget(rAttr(svg, 'embed'));
            const svgBytes = svgPath ? this.pkg.bytes(svgPath) : null;
            if (svgBytes || !m.ahash)
                return !!svgBytes && bytesHash(svgBytes) === m.svg;
        }
        // a PNG alone, with other bytes: Word compressed it, or another picture was put in its place
        // (Change Picture keeps the name and alt text). Its look tells them apart: compressed, nearly
        // every bit of its average hash stays; another picture's, even of the same shape, doesn't
        if (m.png !== undefined && bytes && m.ahash) {
            const old = m.ahash.length === 16;
            const now = old ? pngAverageHash(bytes) : pngLookHash(bytes);
            if (now)
                return hashDistance(now, m.ahash) <= (old ? OLD_LOOK_BITS_CHANGED : LOOK_BITS_CHANGED);
            // a picture whose look can't be worked out here (a JPEG, or one too big): another picture of
            // the same shape keeps the name and alt text, so neither can tell; it is Word's picture
            return false;
        }
        // (a file saved before the look was kept: Word compressing the picture keeps its shape, to a
        // pixel each way, which another picture seldom has)
        const px = m.png !== undefined && bytes && path ? imageSize(bytes, pictureMime(path, bytes) ?? '') : null;
        if (px && px.w > 1 && px.h > 1 && m.w > 0 && m.h > 0) {
            const k = m.w / m.h;
            if (k < (px.w - 1) / (px.h + 1) || k > (px.w + 1) / (px.h - 1))
                return false;
        }
        return m.alt !== undefined && m.alt.trim() === descr;
    }
    relTarget(id) {
        if (!id)
            return null;
        // (relative to the part being read: the document, a header or footer, the notes)
        const rel = this.pkg.rels(this.part).get(id);
        return rel && !rel.external ? rel.target : null;
    }
    picture(path, shown, r, ctx, look, float, more = {}) {
        const bytes = path ? this.pkg.bytes(path) : null;
        if (shown.w <= 0 || shown.h <= 0)
            return;
        // (one whose file is missing, or in a format this program can't show (.emz, .wdp, HEIC): said so)
        if (!bytes) {
            this.warn('pictureKinds');
            return;
        }
        const ext = (path ?? '').split('.').pop()?.toLowerCase() ?? '';
        const mime = EXT_MIME[ext] ?? pictureMime(path ?? '', bytes);
        if (!mime) {
            this.warn('pictureKinds');
            return;
        }
        if (mime === 'image/x-wmf')
            this.warn('wmf');
        // a picture pasted into Word from Chemweave: the drawing rides inside it
        const inside = mime === 'image/x-emf' && !more.embed ? drawingInEmf(bytes) : null;
        // (turned and flipped as Word shows the picture, as a picture pasted into PowerPoint is)
        // (with its alt text, Word's pane settings and its cropping, as one of ours keeps them)
        const turn = { ...(more.rot ? { rot: more.rot } : {}), ...(more.flipH ? { flipH: true } : {}), ...(more.flipV ? { flipV: true } : {}) };
        const keep = { ...(more.alt ? { alt: more.alt } : {}), ...(more.wordPr ? { wordPr: more.wordPr } : {}), ...(more.crop ? { crop: more.crop } : {}) };
        if (inside && this.drawingAt(this.drawingInside(inside), shown, r, ctx, look, float, undefined, turn, keep))
            return;
        const px = imageSize(bytes, mime) ?? undefined;
        this.emitObject(ctx, { kind: 'picture', src: dataUrl(bytes, mime), w: round(shown.w), h: round(shown.h), px, ...more, ...(look ? { look } : {}), ...(float ? { float } : {}) }, r);
    }
    /** The drawing a picture from Chemweave carries, or null when it is damaged (the picture is then kept as a picture). */
    drawingInside(cdxml) {
        try {
            return this.deps.cdxml?.(cdxml, this.drawingStyle) ?? null;
        }
        catch {
            return null;
        }
    }
    /** Older (VML) pictures, and embedded objects with their picture (ChemDraw's too, until opened to be changed). */
    vml(el, r, ctx, object) {
        const shape = Array.from(el.getElementsByTagNameNS('*', 'shape'))[0];
        const img = shape ? Array.from(shape.getElementsByTagNameNS('*', 'imagedata'))[0] : undefined;
        const shown = vmlSize(shape?.getAttribute('style') ?? '');
        // (turned and flipped as Word shows it, the same on every path below)
        const turn = vmlTurn(shape?.getAttribute('style') ?? '');
        let embed = null;
        if (object) {
            const ole = Array.from(object.getElementsByTagNameNS('*', 'OLEObject'))[0];
            const prog = ole?.getAttribute('ProgID') ?? '';
            // one of our structures saved as a ChemDraw object, not changed in ChemDraw since: our drawing
            if (isChemDraw(prog) && ole && this.ourChemdraw(ole, shape, shown, r, ctx, turn))
                return;
            // a ChemDraw object is kept with Word's picture of it unless asked to redraw it here (or it has no picture)
            if (isChemDraw(prog) && (this.deps.convertChemDraw || !img) && this.chemdraw(ole, shown, r, ctx, turn))
                return;
            // anything else is kept whole with its picture, and goes back into the Word file as it came
            embed = ole && img ? this.embedded(ole, prog) : null;
            if (ole && !embed)
                this.warn('ole');
        }
        // (VML's other shapes, and a group's pictures after the first, aren't read: say so)
        const drawn = Array.from(el.getElementsByTagNameNS(VML_NS, '*')).filter((k) => VML_SHAPES.has(k.localName));
        if (!img) {
            if (drawn.length || Array.from(el.getElementsByTagNameNS('*', 'textbox')).length)
                this.warn('shapes');
            return;
        }
        if (drawn.some((k) => k.localName !== 'shape') || el.getElementsByTagNameNS(VML_NS, 'imagedata').length > 1)
            this.warn('shapes');
        this.picture(this.relTarget(rAttr(img, 'id')), shown, r, ctx, null, null, { ...(embed ? { embed } : {}), ...turn });
    }
    /** An embedded (not linked) object's part, kept as it is. */
    embedded(ole, prog) {
        if ((ole.getAttribute('Type') ?? 'Embed') !== 'Embed')
            return null;
        const id = rAttr(ole, 'id');
        const rel = id ? this.pkg.rels(this.part).get(id) : undefined;
        if (!rel || rel.external)
            return null;
        const bytes = this.pkg.bytes(rel.target);
        if (!bytes?.length)
            return null;
        return readEmbedded(prog, bytes, rel.target, rel.type, ole.getAttribute('DrawAspect') === 'Icon');
    }
    /**
     * One of our structures saved as a ChemDraw object: the drawing from our part, while the object
     * still holds the CDX written (one changed in ChemDraw since is ChemDraw's). It is saved as the
     * setting says next time, unless it came from ChemDraw (`ole` in our part).
     */
    ourChemdraw(ole, shape, shown, r, ctx, turn = {}) {
        const drawings = this.model?.drawings;
        if (!drawings)
            return false;
        const path = this.relTarget(rAttr(ole, 'id'));
        const bin = path ? this.pkg.bytes(path) : null;
        const cdx = bin ? chemdrawCdx(bin) : null;
        if (!cdx)
            return false;
        const print = bytesHash(cdx);
        const m = Object.values(drawings).find((d) => d.cdx === print && d.contents);
        if (!m)
            return false;
        const natural = shownSize({ w: m.w, h: m.h }, 1, this.textW);
        const scale = Math.abs(natural.w - shown.w) < 0.75 || m.w <= 0 ? undefined : round(shown.w / m.w, 1e4);
        const contents = structuredClone(m.contents);
        // alt text: a structure's own, not the description by SMILES written when it has none
        const descr = shape?.getAttribute('alt')?.trim() ?? '';
        const alt = descr && !/^Chemical structure( \(SMILES\): | or scheme$)/.test(descr) && !contentsAlt(contents) ? { alt: descr } : {};
        return this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(m.ole ? { ole: m.ole } : {}), ...(m.fromPicture ? { fromPicture: structuredClone(m.fromPicture) } : {}), ...alt, ...turn }, r) !== null || ctx.cell;
    }
    chemdraw(ole, shown, r, ctx, turn = {}) {
        if (!this.deps.chemdraw)
            return false;
        const path = this.relTarget(rAttr(ole, 'id'));
        const bin = path ? this.pkg.bytes(path) : null;
        if (!bin)
            return false;
        const cdx = chemdrawCdx(bin);
        if (!cdx)
            return false;
        let contents = null;
        const notes = new ObjectNotes();
        try {
            contents = this.deps.chemdraw(cdx, this.drawingStyle, notes);
        }
        catch {
            contents = null;
        }
        const placed = this.drawingAt(contents, shown, r, ctx, null, null, ole.getAttribute('ProgID') || undefined, turn);
        // (in a table cell the drawing is left out, which is said: nothing of it to tell of)
        if (placed && !ctx.cell)
            this.oleNotes.join(notes);
        return placed;
    }
    /** A drawing in place of a picture, kept at the size the picture had (saved as a ChemDraw object with `ole`, its program name). False when there is none. */
    drawingAt(contents, shown, r, ctx, look, float, ole, turn = {}, keep = {}) {
        if (!contents)
            return false;
        const own = this.deps.drawingSize?.(contents, this.drawingStyle);
        // (cropped in Word: the size it is shown at uncropped, as one of ours is read)
        const c = keep.crop;
        const fullW = c ? shown.w / cropFraction(c.l, c.r) : shown.w;
        let scale;
        if (own && own.w > 0 && fullW > 0) {
            const natural = shownSize(own, 1, this.textW);
            if (Math.abs(natural.w - fullW) > 0.01 * fullW)
                scale = round(fullW / own.w, 1e4);
        }
        const alt = keep.alt && !contentsAlt(contents) ? { alt: keep.alt } : {};
        const wordLook = c && own && own.w > 0 && own.h > 0 ? { wordLook: { crop: c, print: contentsPrint(contents), w: own.w, h: own.h } } : {};
        return this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(look ? { look } : {}), ...(float ? { float } : {}), ...(ole ? { ole } : {}), ...turn, ...(keep.wordPr ? { wordPr: keep.wordPr } : {}), ...alt, ...wordLook }, r) !== null || ctx.cell;
    }
    // ---------------------------------------------------------------- tables
    /**
     * Which of our tables a Word table is (its id in our part), or null: by the hidden bookmark at
     * the start of its first cell, or (files from before it) by its alt-text title.
     */
    ourTableId(tbl) {
        const first = this.rowsOf(tbl)[0];
        // (its first paragraph may be inside a content control added in Word, round the cell or the paragraph)
        // (found without calling itself: a hostile file nests hundreds)
        const firstParas = [];
        const stack = kids(first ? this.cellsOf(first)[0] ?? null : null).reverse();
        while (stack.length) {
            const k = stack.pop();
            if (k.localName === 'p')
                firstParas.push(k);
            else if (k.localName === 'sdt')
                pushReversed(stack, kids(kid(k, 'sdtContent')));
        }
        for (const p of firstParas) {
            for (const b of kids(p, 'bookmarkStart')) {
                const m = new RegExp(`^${TABLE_MARK}(\\d+)$`).exec(b.getAttributeNS(W_NS, 'name') ?? '');
                if (m)
                    return Number(m[1]);
            }
        }
        const cap = new RegExp(`^${TABLE_NAME} (\\d+)$`).exec(this.a(kid(kid(tbl, 'tblPr'), 'tblCaption')) ?? '');
        return cap ? Number(cap[1]) : null;
    }
    /** How many tables are being read inside one another (MAX_TABLE_NESTING). */
    tableDepth = 0;
    table(tbl) {
        if (this.tableDepth >= MAX_TABLE_NESTING) {
            this.warn('deepTables');
            this.blocks(this.flatParas(kids(tbl)));
            return;
        }
        this.tableDepth++;
        try {
            this.tableAt(tbl);
        }
        finally {
            this.tableDepth--;
        }
    }
    tableAt(tbl) {
        this.pendingNotes = null;
        this.notesLinks = null;
        const tblPr = kid(tbl, 'tblPr');
        // a table from Word (or one typed into here) is a table in the text; an ACS table drawn here
        // comes back as its drawing, and a table inside a cell as a drawn table
        const ourId = this.ourTableId(tbl);
        if (!(ourId !== null && this.model?.tables?.[ourId])) {
            this.textTable(tbl);
            return;
        }
        const rows = this.rowsOf(tbl);
        let cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => this.tw(g, 'w') ?? 0);
        // (made here: as wide as it was made, past Word's 63 columns too, but no wider than the grid
        // the file sets out, nor than OWN_MAX_COLS whatever the part says)
        const made = this.model.tables[ourId].table?.cols;
        const most = tableColumnLimit(true, Array.isArray(made) ? Math.min(made.length, cols.length) : 0);
        const grid = [];
        let head = 0, counting = true;
        for (const tr of rows) {
            const trPr = kid(tr, 'trPr');
            if (counting && kid(trPr, 'tblHeader') && this.on(kid(trPr, 'tblHeader')))
                head++;
            else
                counting = false;
            const row = [];
            const before = gridCount(this.a(kid(trPr, 'gridBefore')), 0, most);
            for (let i = 0; i < before; i++)
                row.push({ cell: { runs: [] }, span: 1, vmerge: false, borders: null });
            for (const tc of this.cellsOf(tr)) {
                const tcPr = kid(tc, 'tcPr');
                const span = gridCount(this.a(kid(tcPr, 'gridSpan')), 1, most);
                const vm = kid(tcPr, 'vMerge');
                const vmerge = !!vm && this.a(vm) !== 'restart';
                const shd = this.shadeFill(kid(tcPr, 'shd'));
                row.push({ cell: vmerge ? { runs: [] } : this.cellText(tc), span, vmerge, restart: !!vm && !vmerge, borders: kid(tcPr, 'tcBorders'), ...(shd ? { fill: `#${shd}` } : {}) });
            }
            grid.push(row);
        }
        // (no wider than it was made, whatever a damaged or sparse file says: every row is filled out to it)
        const widest = Math.max(1, maxOf(grid.map((row) => row.reduce((n, c) => n + c.span, 0))));
        const width = Math.min(most, widest);
        if (widest > most)
            this.warnings.add(wideTableNote(most));
        // (a wide table: no more than a million cells, every row filled out to the width)
        if (width > WORD_MAX_COLS && grid.length > rowsWithin(width)) {
            grid.length = rowsWithin(width);
            this.warnings.add(LONG_TABLE_NOTE);
        }
        if (cols.length > most)
            cols = cols.slice(0, most);
        if (cols.length < width) {
            // no grid given: the first row's cell widths
            const first = rows[0] ? this.cellsOf(rows[0]).map((tc) => this.cellWidth(kid(kid(tc, 'tcPr'), 'tcW')) ?? 72) : [];
            cols = Array.from({ length: width }, (_, i) => cols[i] ?? first[i] ?? 72);
        }
        cols = cols.map((w) => round(Math.max(6, w)));
        const table = { cols, rows: [], head: 0, lines: 'none' };
        // each cell's shading, by its place (used only for our own tables shaded in Word)
        const shades = [];
        // cells merged down a column (w:vMerge, as the writer puts them, #755): the cell each grid
        // column's merge started at, while it carries on, as textTable reads them
        // (a merge carries on only in a cell starting in its column and as wide as its first cell:
        // another is no part of it, and the merge ends there)
        const open = new Map();
        for (const row of grid) {
            const out = [];
            const shade = [];
            shades.push(shade);
            for (const c of row) {
                if (out.length >= cols.length)
                    break;
                const at = out.length;
                shade[at] = c.fill;
                const was = c.vmerge ? open.get(at) : undefined;
                const top = was && was.span === c.span ? was.cell : undefined;
                if (top)
                    top.rowSpan = (top.rowSpan ?? 1) + 1;
                else {
                    if (c.vmerge)
                        this.warn('vmerge');
                    for (const [k, o] of [...open])
                        if (k < at + c.span && k + o.span > at)
                            open.delete(k);
                }
                const cell = top ? { runs: [] } : c.span > 1 ? { ...c.cell, span: Math.min(c.span, cols.length - at) } : c.cell;
                out.push(cell);
                if (c.restart)
                    open.set(at, { cell, span: c.span });
                for (let k = 1; k < c.span && out.length < cols.length; k++)
                    out.push({ runs: [] });
            }
            for (const k of [...open.keys()])
                if (k >= out.length)
                    open.delete(k);
            while (out.length < cols.length)
                out.push({ runs: [] });
            table.rows.push(out);
        }
        // lines: the table's borders (its style's, then its own), and the cells'
        const style = this.a(kid(tblPr, 'tblStyle'));
        const styleBorders = style ? this.styleTableBorders(style) : new Map();
        const own = this.borders(kid(tblPr, 'tblBorders'));
        const b = new Map([...styleBorders, ...own]);
        const cellSides = { v: false, h: false };
        let underRow = -1;
        grid.forEach((row, ri) => row.forEach((c) => {
            const cb = this.borders(c.borders);
            if (cb.get('left') || cb.get('right') || cb.get('start') || cb.get('end'))
                cellSides.v = true;
            if (cb.get('top') || cb.get('bottom'))
                cellSides.h = true;
            if (cb.get('bottom') && ri < grid.length - 1 && underRow < 0)
                underRow = ri;
        }));
        table.lines = b.get('insideV') || cellSides.v ? 'grid' : b.get('top') || b.get('bottom') || b.get('insideH') || cellSides.h ? 'acs' : 'none';
        table.head = head || (underRow >= 0 && underRow < 3 ? underRow + 1 : grid.length > 1 ? 1 : 0);
        // text size: the size most of the text has
        const sizes = new Map();
        for (const row of table.rows)
            for (const c of row)
                for (const r of c.runs)
                    sizes.set(r.size ?? WORD_SIZE, (sizes.get(r.size ?? WORD_SIZE) ?? 0) + r.text.length);
        const size = [...sizes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? this.drawingStyle.captionSize;
        table.size = size;
        const font = this.drawingStyle.captionFont;
        for (const row of table.rows) {
            for (const c of row) {
                c.runs = c.runs.map((r) => {
                    const out = { ...r };
                    if (out.size === size)
                        delete out.size;
                    if (font && out.font === font)
                        delete out.font;
                    return out;
                });
            }
        }
        // each column lines up the way most of its cells do (columnAlign)
        table.align = cols.map((_, ci) => columnAlign(table.rows, ci));
        table.rows.forEach((row) => row.forEach((c, ci) => { if (c.align === table.align[ci])
            delete c.align; }));
        // our own table: as it was made here, while its text is the same
        const mine = this.model?.tables?.[ourId];
        let final = table;
        // what the title's paragraph started with (a section or page break, bookmarks), for the table's own paragraph
        let carry = {};
        if (mine?.table && mine.text === tableText(table)) {
            final = structuredClone(mine.table);
            // (a title or notes of a damaged model: a run that is not text with text is left out, and a link that is not text is none)
            const sound = (rs) => (Array.isArray(rs)
                ? rs.filter((r) => !!r && typeof r === 'object' && typeof r.text === 'string').map((r) => { if (r.link !== undefined && typeof r.link !== 'string') {
                    const { link: _l, ...rest } = r;
                    return rest;
                } return r; })
                : undefined);
            if (final.title !== undefined)
                final.title = sound(final.title);
            if (final.notes !== undefined)
                final.notes = sound(final.notes);
            // its text bolded, coloured, resized or shaded in Word (its words the same; files with a
            // print only): Word's text and lines in our table
            // (and content controls put round its text in Word, which the table as made here hasn't, #758)
            const controlled = table.rows.some((row) => row.some((c) => c.runs.some((r) => r.cc) || c.paras?.some((p) => p.cc)));
            const linkOf = (rid) => this.pkg.rels(this.part).get(rid)?.target;
            const printed = typeof mine.pr === 'string' && !wordTablePrintMatches(mine.pr, tbl, linkOf);
            // (with a print for each cell: only the cells Word changed are Word's, the others stay as made here, with what Word's text lacks)
            // (content controls Word put round text are in the cells they are in: the other cells are Word's only where its print of them changed)
            const changed = (printed || controlled) && typeof mine.pr === 'string' ? wordChangedCells(mine.pr, mine.cp, tbl, linkOf) : null;
            const ccIn = (c) => c.runs.some((r) => r.cc) || !!c.paras?.some((p) => p.cc);
            if ((controlled || printed) && final.rows.length === table.rows.length && final.cols.length === table.cols.length) {
                // (the size a cell kept as made here had: its runs with no size of their own had the table's, which is Word's now)
                const wasSize = final.size ?? this.drawingStyle.captionSize ?? WORD_SIZE;
                // (its title and notes, laid out at the table's size, keep the size they had: the notes at their share of it)
                const pin = (runs, k) => runs?.map((r) => (r.size === undefined ? { ...r, size: wasSize * k } : r));
                if (table.size !== wasSize) {
                    if (final.title)
                        final.title = pin(final.title, 1);
                    if (final.notes)
                        final.notes = pin(final.notes, NOTE_SCALE);
                }
                final.rows = final.rows.map((row, ri) => row.map((c, ci) => {
                    if (changed && changed[ri]?.[ci] === false && !ccIn(table.rows[ri][ci])) {
                        if (table.size !== wasSize)
                            c.runs = c.runs.map((r) => (r.size === undefined ? { ...r, size: wasSize } : r));
                        return c;
                    }
                    const theirs = table.rows[ri][ci];
                    const out = { ...c, runs: theirs.runs };
                    if (theirs.paras)
                        out.paras = theirs.paras;
                    else
                        delete out.paras;
                    const align = theirs.align ?? table.align?.[ci];
                    if (align && align !== (final.align?.[ci] ?? 'left'))
                        out.align = align;
                    else
                        delete out.align;
                    // (shading taken off in Word is taken off here too, for a table whose shading was written as
                    // Word's: a file saved before that kept it only here)
                    const fill = shades[ri]?.[ci];
                    if (fill)
                        out.fill = fill;
                    else if (mine.shd)
                        delete out.fill;
                    return out;
                }));
                final.size = table.size;
                if (printed)
                    final.lines = table.lines;
            }
            // its title was written just before it as a paragraph for each of its lines, and its notes just after
            const lines = final.title?.length ? rt.plainText(final.title).split('\n') : null;
            const above = lines ? this.out.slice(Math.max(0, this.out.length - lines.length)) : [];
            const words = (q) => rt.plainText(q.runs.filter((r) => r.obj === undefined));
            if (lines && above.length === lines.length && above.every((q, i) => !q.table && words(q) === lines[i])) {
                this.out.length -= lines.length;
                carry = { section: above.find((q) => q.ps.section)?.ps.section, pageBreak: above[0].ps.pageBreak, colBreak: above[0].ps.colBreak, marks: foldedMarks(above) };
                // (a link address changed in Word in a title line is Word's)
                const relink = relinked(final.title, above.flatMap((q, i) => { const rs = q.runs.filter((r) => r.obj === undefined); return i ? [{ text: '\n' }, ...rs] : rs; }));
                if (relink)
                    final.title = relink;
                // (a text box or other object in a title line is not the title's words, and is kept: a paragraph of its own before the table)
                for (const q of above) {
                    const objs = q.runs.filter((r) => r.obj !== undefined);
                    if (objs.length)
                        this.out.push({ ...q, runs: objs, ps: { ...q.ps, section: undefined, pageBreak: undefined, colBreak: undefined } });
                }
            }
            this.pendingNotes = final.notes?.length ? rt.plainText(final.notes).split('\n') : null;
        }
        const jc = JUSTIFY[this.a(kid(tblPr, 'jc')) ?? 'left'] ?? 'left';
        const contents = this.deps.tableDrawing?.(final, this.drawingStyle) ?? this.tableDrawing(final);
        const normal = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
        const ctx = { base: normal, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
        const drawn = this.emitObject(ctx, { kind: 'drawing', contents }, normal);
        // (its notes, written after it, are read from the lines after it: a link address changed in Word in one is Word's)
        if (mine?.table && this.pendingNotes && drawn !== null)
            this.notesLinks = { id: drawn, table: final, got: [], lines: 0 };
        const np = mergeP(this.docDefaults.p, this.chain('paragraph', this.defaultPara).p);
        this.used.add(this.defaultPara);
        this.out.push({
            ps: cleanPara({ align: jc === 'left' ? undefined : jc, spaceBefore: np.before, spaceAfter: np.after, ...carry, marks: this.tableMarks(carry.marks), section: carry.section ?? this.takeBreak(), ...(this.ccBlock ? { cc: this.ccBlock } : {}) }),
            runs: ctx.pieces[0].runs, mark: this.runStyle(normal), style: 'Normal', contextual: false, table: true, ...this.takeCellNums(),
        });
    }
    /** Inside a table cell being read (a table in it becomes a drawn table). */
    inCell = false;
    /** The list items in the cells of the table being read, in order (each table read starts its own). */
    cellNums = [];
    takeCellNums() { return this.cellNums.length ? { cellNums: this.cellNums.splice(0) } : {}; }
    /** Word table styles the tables use that aren't built in here (or that Word changed), by id. */
    tableStyles = {};
    /**
     * A Word table style the text's tables can be drawn in: one of ours by its id (unless the
     * file's differs), the file's own kept with the document, or null for a style that draws
     * nothing (the table's lines then stand for it, as before). A style that only draws lines
     * round cells (Word's Table Grid) is kept too, so the table still names it when saved, with
     * its lines the style's rather than its own.
     */
    tableStyleOf(id) {
        const chain = [];
        const seen = new Set();
        let name = id;
        for (let st = this.wstyles.get(`table:${id}`); st && !seen.has(st.id); st = st.basedOn ? this.wstyles.get(`table:${st.basedOn}`) : undefined) {
            seen.add(st.id);
            if (st.id === id)
                name = st.name || id;
            chain.unshift(st.el);
        }
        const ours = builtInStyle(id);
        if (!chain.length)
            return ours && styleIsRich(ours) ? id : null;
        const def = readTableStyle(id, name, chain, this.a.bind(this), this.on.bind(this), (shd) => this.shadeFill(shd));
        if (!styleIsRich(def) && !Object.values(def.parts.whole?.borders ?? {}).some((b) => b && b.style !== 'none'))
            return null;
        if (!(ours && sameStyle(ours, def)))
            this.tableStyles[id] = def;
        return id;
    }
    /**
     * What a table's style (or Word's default table style, for a table that names none) gives the
     * paragraphs and text in its cells. A style drawn here (`drawn`) gives its bold, italic and
     * colour as the table is laid out, so those are left to it.
     */
    cellLookOf(id, drawn) {
        const sid = id ?? this.defaultTable;
        if (!sid)
            return null;
        const ch = this.chain('table', sid);
        const r = { ...ch.r };
        if (drawn) {
            delete r.bold;
            delete r.italic;
            delete r.color;
        }
        return Object.keys(ch.p).length || Object.keys(r).length ? { p: ch.p, r } : null;
    }
    /** Word lays the table out to fit its contents (AutoFit): no fixed layout of its own, nor from its style. */
    autofitOf(tblPr, id) {
        let el = kid(tblPr, 'tblLayout');
        const seen = new Set();
        for (let st = this.wstyles.get(`table:${id ?? this.defaultTable}`); !el && st && !seen.has(st.id); st = st.basedOn ? this.wstyles.get(`table:${st.basedOn}`) : undefined) {
            seen.add(st.id);
            el = kid(kid(st.el, 'tblPr'), 'tblLayout');
        }
        return this.a(el, 'type') !== 'fixed';
    }
    /** A Word table as a table in the text: its cells read as text is (structures and pictures kept). */
    textTable(tbl) {
        // (the list items in its cells, apart from those of a table round it)
        const outerNums = this.cellNums;
        this.cellNums = [];
        const tblPr = kid(tbl, 'tblPr');
        const rows = this.rowsOf(tbl);
        let cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => this.tw(g, 'w') ?? 0);
        // (Word's tables have at most 63 columns; one saved here, whose file has this program's own part,
        // as wide as its grid, which sets out each of its columns)
        const most = tableColumnLimit(!!this.model, cols.length);
        const grid = [];
        // heading rows: Repeat Header Rows on, or off as this program writes heading rows that don't repeat
        let head = 0, counting = true;
        // a Word table style that shades or picks out parts: drawn in it here too
        const style = this.a(kid(tblPr, 'tblStyle'));
        const styleId = style ? this.tableStyleOf(style) : null;
        // (a style that only draws lines, such as Table Grid, picks out no parts)
        const styleDef = styleId ? (this.tableStyles[styleId] ?? builtInStyle(styleId)) : undefined;
        const linesOnly = !!styleDef && !styleIsRich(styleDef);
        const styleShades = !!styleDef && Object.values(styleDef.parts).some((p) => !!p?.fill && p.fill.toLowerCase() !== '#ffffff');
        // what the table's style (or Word's default one) gives its cells' paragraphs
        const paraLook = this.cellLookOf(style, !!styleId);
        // each row's height, as Word sets it
        const heights = [];
        const was = this.inCell;
        this.inCell = true;
        try {
            for (const tr of rows) {
                const trPr = kid(tr, 'trPr');
                heights.push(readRowHeight(trPr, this.a.bind(this)));
                // (Repeat Header Rows: a row with it off is not a heading row, ECMA-376 Part 1, 17.4.49)
                const th = kid(trPr, 'tblHeader');
                if (counting && th && this.on(th))
                    head++;
                else
                    counting = false;
                const row = [];
                const before = gridCount(this.a(kid(trPr, 'gridBefore')), 0, most);
                for (let i = 0; i < before; i++)
                    row.push({ cell: { runs: [] }, span: 1, borders: null, vm: null });
                // (the column the next cell starts in, counted as they come: summed again for each cell, a
                // hostile row of 100,000 cells took time growing with the square of their number)
                let at = before;
                for (const tc of this.cellsOf(tr)) {
                    // (a cell past the most columns kept is not read: the table is cut there, and said so)
                    if (at >= most) {
                        this.warnings.add(wideTableNote(most));
                        break;
                    }
                    const tcPr = kid(tc, 'tcPr');
                    const span = gridCount(this.a(kid(tcPr, 'gridSpan')), 1, most);
                    // merged down a column: the first cell starts it, the ones under it carry it on
                    const vmEl = kid(tcPr, 'vMerge');
                    const vm = !vmEl ? null : this.a(vmEl) === 'restart' ? 'restart' : 'continue';
                    // (a table inside it takes a share of the cell's width, not the page's: its grid
                    // columns, else its own width, else what the table it is in had)
                    const grid = cols.length >= at + span ? cols.slice(at, at + span).reduce((x, y) => x + y, 0) : 0;
                    const room = grid > 0 ? grid : this.cellWidth(kid(tcPr, 'tcW'));
                    const outerRoom = this.cellRoom;
                    if (room && room > 0)
                        this.cellRoom = room;
                    let cell;
                    // (the cell's own shading, else its row's exception (w:tblPrEx/w:shd), which are drawn over the table's style; the table's own
                    // (w:tblPr/w:shd) is drawn under the cells (ECMA-376 Part 1, Table Shading and Table Style Conditional Formatting: the table is drawn first, the style over it, the cell last), so it only fills a cell the style gives no fill: tfill, below)
                    const own = this.shadeFill(kid(tcPr, 'shd')) ?? this.shadeFill(kid(kid(tr, 'tblPrEx'), 'shd'));
                    const tableFill = own ? null : this.shadeFill(kid(tblPr, 'shd'));
                    const fill = own ?? tableFill;
                    // (a cell with a color under its paragraphs, its own or its table style's: white paragraph shading in it shows)
                    const outerShaded = this.cellShaded;
                    this.cellShaded = outerShaded || styleShades || (!!fill && fill !== 'ffffff');
                    try {
                        cell = vm === 'continue' ? { runs: [] } : this.textCell(tc, paraLook);
                    }
                    finally {
                        this.cellRoom = outerRoom;
                        this.cellShaded = outerShaded;
                    }
                    if (own && (own !== 'ffffff' || styleShades || outerShaded))
                        cell.fill = `#${own}`;
                    const va = this.a(kid(tcPr, 'vAlign'));
                    if (va === 'center' || va === 'bottom')
                        cell.valign = va;
                    const mar = readMargins(kid(tcPr, 'tcMar'), this.a.bind(this));
                    if (vm !== 'continue' && Object.keys(mar).length)
                        cell.pad = mar;
                    at += span;
                    row.push({ cell, span, borders: kid(tcPr, 'tcBorders'), vm, ...(tableFill && vm !== 'continue' && (tableFill !== 'ffffff' || styleShades || outerShaded) ? { tfill: tableFill } : {}) });
                }
                grid.push(row);
            }
        }
        finally {
            this.inCell = was;
        }
        // (no wider than that, whatever a damaged or sparse file says: every row is filled out to it)
        const widest = Math.max(1, maxOf(grid.map((row) => row.reduce((n, c) => n + c.span, 0))));
        const width = Math.min(most, widest);
        if (widest > most)
            this.warnings.add(wideTableNote(most));
        // (a wide table: no more than a million cells, every row filled out to the width)
        if (width > WORD_MAX_COLS && grid.length > rowsWithin(width)) {
            grid.length = rowsWithin(width);
            heights.length = Math.min(heights.length, grid.length);
            this.warnings.add(LONG_TABLE_NOTE);
        }
        if (cols.length > most)
            cols = cols.slice(0, most);
        if (cols.length < width) {
            const first = rows[0] ? this.cellsOf(rows[0]).map((tc) => this.cellWidth(kid(kid(tc, 'tcPr'), 'tcW')) ?? 72) : [];
            cols = Array.from({ length: width }, (_, i) => cols[i] ?? first[i] ?? 72);
        }
        cols = cols.map((w) => round(Math.max(6, w)));
        const table = { cols, rows: [], head: 0, lines: 'none' };
        // the cell each grid column's merge down started at (while it carries on)
        // (a merge carries on only in a cell starting in its column and as wide as its first cell, as
        // the drawn-table reader reads them: another is no part of it, and the merge ends there)
        const open = new Map();
        // the cells the table's own shading (w:tblPr/w:shd) is for if its style gives them none
        const tableShade = [];
        // each cell's own lines, where it sits in the table (a merged cell's from each of its rows)
        const own = [];
        for (const row of grid) {
            const out = [];
            const lines = [];
            own.push(lines);
            for (const c of row) {
                if (out.length >= cols.length)
                    break;
                const at = out.length;
                if (c.borders) {
                    const bs = readBorders(c.borders, this.a.bind(this));
                    const cb = { ...(bs.top ? { top: bs.top } : {}), ...(bs.bottom ? { bottom: bs.bottom } : {}), ...(bs.left ? { left: bs.left } : {}), ...(bs.right ? { right: bs.right } : {}) };
                    if (Object.keys(cb).length)
                        lines[at] = cb;
                }
                const was = c.vm === 'continue' ? open.get(at) : undefined;
                const top = was && was.span === c.span ? was.cell : undefined;
                if (top)
                    top.rowSpan = (top.rowSpan ?? 1) + 1;
                else
                    for (const [k, o] of [...open])
                        if (k < at + c.span && k + o.span > at)
                            open.delete(k);
                const cell = top ? { runs: [] } : c.span > 1 ? { ...c.cell, span: Math.min(c.span, cols.length - at) } : c.cell;
                if (c.tfill && !top)
                    tableShade.push({ r: table.rows.length, c: at, fill: c.tfill });
                out.push(cell);
                if (c.vm === 'restart')
                    open.set(at, { cell, span: c.span });
                for (let k = 1; k < c.span && out.length < cols.length; k++)
                    out.push({ runs: [] });
            }
            // a column the row has no cell in ends any merge in it
            for (const k of [...open.keys()])
                if (k >= out.length)
                    open.delete(k);
            while (out.length < cols.length)
                out.push({ runs: [] });
            table.rows.push(out);
        }
        const b = new Map([...(style ? this.styleTableBorders(style) : new Map()), ...this.borders(kid(tblPr, 'tblBorders'))]);
        let cellV = false, cellH = false, underRow = -1;
        grid.forEach((row, ri) => row.forEach((c) => {
            const cb = this.borders(c.borders);
            if (cb.get('left') || cb.get('right') || cb.get('start') || cb.get('end'))
                cellV = true;
            if (cb.get('top') || cb.get('bottom'))
                cellH = true;
            if (cb.get('bottom') && ri < grid.length - 1 && underRow < 0)
                underRow = ri;
        }));
        // the table's own lines say which (the cells' lines only when it has none; they are kept as the cells' own below)
        if (b.size)
            cellV = cellH = false;
        table.lines = b.get('insideV') || cellV ? 'grid' : b.get('top') || b.get('bottom') || b.get('insideH') || cellH ? 'acs' : 'none';
        table.head = head || (table.lines === 'acs' && underRow >= 0 && underRow < 3 ? underRow + 1 : 0);
        // heading rows that don't repeat, saved here in a table with no style and no rule under them
        // (HEAD_MARK in each one's first cell): the leading rows that still have theirs (a row inserted
        // in Word has none, a deleted one took its own), while Word shows no heading rows of its own
        // and nothing else says which (Repeat Header Rows set in Word, a style, a rule: those win)
        if (!head && !styleId && table.lines !== 'acs') {
            let marked = 0;
            for (const tr of rows) {
                const tc = this.cellsOf(tr)[0];
                if (!tc || ownMark(this.a.bind(this), [...kids(tc, 'bookmarkStart'), ...kids(kid(tc, 'p'), 'bookmarkStart')], 'Head') === null)
                    break;
                marked++;
            }
            if (marked)
                table.head = Math.min(marked, table.rows.length);
        }
        // each column lines up the way most of its cells do (columnAlign)
        // (a Word cell lined up on the left has no alignment of its own here: it counts as on the left, and keeps that in a column that isn't)
        table.align = cols.map((_, ci) => columnAlign(table.rows, ci, 'left'));
        table.rows.forEach((row) => row.forEach((c, ci) => {
            if (c.runs.length && !c.align && table.align[ci] !== 'left')
                c.align = 'left';
            if (c.align === table.align[ci] || (!c.runs.length && c.align))
                delete c.align;
        }));
        const look = readTableLook(kid(tblPr, 'tblLook'), this.a.bind(this));
        if (styleId) {
            table.style = styleId;
            if (look)
                table.look = look;
            if ((look?.header ?? true) && !table.head && !linesOnly)
                table.head = 1;
        }
        else if (look && Object.values(look).some(Boolean)) {
            // a table with no style keeps its Table Style Options for when it gets one (all off: none of its own)
            table.look = look;
        }
        // the table's own shading (w:tblPr/w:shd) is under the cells: a cell with no fill of its own gets it only where its style (the header row's, a band's) gives none
        if (tableShade.length) {
            const drawn = resolveTable(table, this.tableStyles).fill;
            for (const t of tableShade) {
                const cell = table.rows[t.r]?.[t.c];
                if (cell && !cell.fill && !drawn[t.r]?.[t.c])
                    cell.fill = `#${t.fill}`;
            }
        }
        // heading rows that only look like headings (no Repeat Header Rows in Word): not repeated when saved either
        if (!head && table.head)
            table.noRepeat = true;
        if (heights.some(Boolean))
            table.rowH = heights;
        // where Word places it and how wide, kept for saving: floating, its width, its indent and AutoFit
        const float = readTableFloat(tblPr, this.a.bind(this));
        if (float)
            table.float = float;
        const wide = readTableWidth(tblPr, this.a.bind(this));
        if (wide)
            table.width = wide;
        const ind = kid(tblPr, 'tblInd');
        const indent = (this.a(ind, 'type') ?? 'dxa') === 'dxa' ? this.tw(ind, 'w') : undefined;
        if (indent && Math.abs(indent) >= 0.05)
            table.indent = round(indent);
        if (this.autofitOf(tblPr, style))
            table.autofit = true;
        // the cell margins, when not the standard ones: the table's own, else its style's (or Word's default table style's, Normal Table: none above and below)
        const mar = { ...this.styleCellMargins(style), ...readMargins(kid(tblPr, 'tblCellMar'), this.a.bind(this)) };
        if (Object.keys(mar).length) {
            const pad = { ...DEFAULT_MARGINS, ...mar };
            if (Object.entries(pad).some(([k, v]) => Math.abs(v - DEFAULT_MARGINS[k]) > 0.01))
                table.pad = pad;
        }
        // a cell merged down: its bottom line is the last row's
        for (let r = 0; r < table.rows.length; r++) {
            for (let c = 0; c < cols.length; c++) {
                const o = coveringCell(table, r, c);
                if (o.r === r || o.c !== c)
                    continue;
                // (only the last row's counts: an earlier row's line, or the first's own, is inside the merged cell)
                const last = o.r + (table.rows[o.r][c].rowSpan ?? 1) - 1;
                if (r === last) {
                    const b = own[r]?.[c]?.bottom;
                    const { bottom: _b, ...rest } = own[o.r][c] ?? {};
                    const next = b ? { ...rest, bottom: b } : rest;
                    own[o.r][c] = Object.keys(next).length ? next : undefined;
                }
                if (own[r])
                    own[r][c] = undefined;
            }
        }
        // lines Word draws that the style (or the lines chosen) here doesn't: kept as the cells' own
        // (the table's own lines too, over a style that only draws lines)
        const direct = styleId && !linesOnly ? {} : readBorders(kid(tblPr, 'tblBorders'), this.a.bind(this));
        Object.assign(table, keepDirectBorders(table, direct, own, this.tableStyles));
        const jc = JUSTIFY[this.a(kid(tblPr, 'jc')) ?? 'left'] ?? 'left';
        const normal = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
        const ctx = { base: normal, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
        this.emitObject(ctx, { kind: 'table', table }, normal);
        this.used.add(this.defaultPara);
        this.out.push({
            ps: cleanPara({ align: jc === 'left' ? undefined : jc, spaceBefore: 0, spaceAfter: 0, marks: this.tableMarks(), section: this.takeBreak(), ...(this.ccBlock ? { cc: this.ccBlock } : {}) }),
            runs: ctx.pieces[0].runs, mark: this.runStyle(normal), style: 'Normal', contextual: false, table: true, ...this.takeCellNums(),
        });
        this.cellNums = outerNums;
    }
    /**
     * A cell of a table in the text: its paragraphs read as the text's are. Structures and
     * pictures stay (in their line); text boxes and the like inside a cell are left out.
     */
    textCell(tc, look = null) {
        const { runs: read, paras, nums } = this.boxText(tc, true, look, true);
        // comments on the cell's text go on the whole table (Ctx.cell is off here to keep the cell's
        // other content), so its runs keep no marks of their own: with both, Word was given the
        // comment's range twice and called the saved file unreadable (laptop bench wd-551)
        const runs = read.map((r) => { if (!r.cmt)
            return r; const { cmt: _, ...rest } = r; return rest; });
        const kept = runs.filter((r) => {
            const o = r.obj !== undefined ? this.objects[r.obj] : undefined;
            if (!o)
                return true;
            if (o.kind === 'textbox' || o.kind === 'bib') {
                this.warn('cellBoxes');
                return false;
            }
            if ((o.kind === 'drawing' || o.kind === 'picture') && o.float)
                this.objects[r.obj] = withFloat(o, undefined);
            return true;
        });
        let clean = rt.normalizeRuns(ownFormulaPos(kept.length ? kept : runs.filter((r) => r.obj === undefined))).filter((r) => r.text);
        // the empty paragraph Word ends a cell with after a table in it (written again on saving)
        const end = clean[clean.length - 1], before = clean[clean.length - 2];
        if (end && before && end.text === '\n' && before.obj !== undefined && this.objects[before.obj]?.kind === 'table') {
            clean = clean.slice(0, -1);
            paras.pop();
        }
        const cell = { runs: clean };
        // the first paragraph's alignment is the cell's; others keep their own when it differs
        const align = paras[0]?.align ?? 'left';
        const ps = paras.map((p) => { const q = { ...p }; if ((q.align ?? 'left') === align)
            delete q.align;
        else
            q.align ??= 'left'; return q; });
        if (ps.some((p) => Object.keys(p).length))
            cell.paras = ps;
        if (align !== 'left')
            cell.align = align;
        for (const n of nums)
            n.at.cell ??= cell;
        // (one by one: spread into one call, a cell of 100,000 list items overflowed the stack)
        for (const n of nums)
            this.cellNums.push(n);
        return cell;
    }
    tableDrawing(t) {
        const lay = layoutTable(t, this.drawingStyle.captionSize, this.measure);
        return { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }] };
    }
    /** A table's rows (some sit inside content controls or custom XML, ECMA-376 17.5.2.30 and 17.5.1.5). */
    rowsOf(tbl) {
        const out = [];
        // (found without calling itself: a hostile file nests thousands of controls)
        const stack = kids(tbl).reverse();
        while (stack.length) {
            const c = stack.pop();
            if (c.localName === 'tr')
                out.push(c);
            // (a content control round rows: its rows are read, the control itself isn't kept)
            else if (c.localName === 'sdt') {
                this.warn('rowControls');
                pushReversed(stack, kids(kid(c, 'sdtContent')));
            }
            else if (c.localName === 'customXml')
                pushReversed(stack, kids(c));
        }
        return out;
    }
    /** A row's cells (some sit inside content controls or custom XML, at any depth, as rowsOf reads rows). */
    cellsOf(tr) {
        const out = [];
        // (found without calling itself: a hostile file nests thousands of controls)
        const stack = kids(tr).reverse();
        while (stack.length) {
            const c = stack.pop();
            if (c.localName === 'tc')
                out.push(c);
            // (a content control round cells: its cells are read, the control itself isn't kept)
            else if (c.localName === 'sdt') {
                this.warn('rowControls');
                pushReversed(stack, kids(kid(c, 'sdtContent')));
            }
            else if (c.localName === 'customXml')
                pushReversed(stack, kids(c));
        }
        return out;
    }
    /**
     * A cell's text: its paragraphs one after another (text only), with other programs' content
     * controls round paragraphs or text in it (#758).
     */
    cellText(tc) {
        const runs = [];
        const paras = [];
        let align;
        // (a control round the whole table isn't the cells' own)
        const outer = { block: this.ccBlock, run: this.ccRun };
        this.ccBlock = undefined;
        this.ccRun = undefined;
        const walk = (els, tables = 0, depth = 0) => {
            for (const el of els) {
                if (el.localName === 'p') {
                    const { p, base } = this.paraProps(kid(el, 'pPr'));
                    const ctx = { base, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: true };
                    this.inline(kids(el), ctx);
                    if (paras.length)
                        runs.push({ ...this.runStyle(base), text: '\n' });
                    for (const q of ctx.pieces[0].runs)
                        runs.push(q);
                    const a = p.align ?? 'left';
                    if (!paras.length)
                        align = a;
                    const ps = cleanPara({ align: a === align ? undefined : a, ...(this.ccBlock ? { cc: this.ccBlock } : {}) });
                    // (each line after a line break in it is a paragraph here, with the same look)
                    const lines = ctx.pieces[0].runs.reduce((n, r) => n + (r.obj === undefined ? r.text.split('\n').length - 1 : 0), 1);
                    for (let i = 0; i < lines; i++)
                        paras.push(ps);
                }
                else if (el.localName === 'tbl') {
                    this.warn('nested');
                    // (tables nested past MAX_TABLE_NESTING: their paragraphs, one after another)
                    if (tables >= MAX_TABLE_NESTING) {
                        this.warn('deepTables');
                        walk(this.flatParas(kids(el)), tables, depth);
                    }
                    else
                        for (const tr of this.rowsOf(el))
                            walk(this.cellsOf(tr).flatMap((c) => kids(c)), tables + 1, depth + 1);
                }
                else if (el.localName === 'sdt') {
                    const before = this.ccBlock;
                    this.ccBlock = this.control(el);
                    // (controls nested past MAX_READ_NESTING: their paragraphs, one after another)
                    if (depth >= MAX_READ_NESTING) {
                        this.warn('deepText');
                        walk(this.flatParas(kids(el)), tables, depth);
                    }
                    else
                        walk(kids(kid(el, 'sdtContent')), tables, depth + 1);
                    this.ccBlock = before;
                }
            }
        };
        try {
            walk(kids(tc));
        }
        finally {
            this.ccBlock = outer.block;
            this.ccRun = outer.run;
        }
        const norm = rt.normalizeRuns(ownFormulaPos(runs));
        const cell = { runs: norm };
        if (paras.some((p) => p.align || p.cc))
            cell.paras = paras;
        if (align)
            cell.align = align;
        return cell;
    }
    /** Which sides of a table or cell have a line. */
    borders(el) {
        const out = new Map();
        for (const c of kids(el)) {
            const v = this.a(c) ?? 'nil';
            out.set(c.localName, !/^(nil|none)$/i.test(v));
        }
        return out;
    }
    /** The cell margins a table style gives (with those of the styles it is based on), or Word's default table style's. */
    styleCellMargins(id) {
        const list = [];
        const seen = new Set();
        for (let s = this.wstyles.get(`table:${id ?? this.defaultTable}`) ?? this.wstyles.get(`table:${this.defaultTable}`); s && !seen.has(s.id); s = s.basedOn ? this.wstyles.get(`table:${s.basedOn}`) : undefined) {
            seen.add(s.id);
            list.unshift(s);
        }
        return Object.assign({}, ...list.map((s) => readMargins(kid(kid(s.el, 'tblPr'), 'tblCellMar'), this.a.bind(this))));
    }
    styleTableBorders(id) {
        const list = [];
        const seen = new Set();
        for (let s = this.wstyles.get(`table:${id}`); s && !seen.has(s.id); s = s.basedOn ? this.wstyles.get(`table:${s.basedOn}`) : undefined) {
            seen.add(s.id);
            list.unshift(s);
        }
        const out = new Map();
        for (const s of list)
            for (const [k, v] of this.borders(kid(kid(s.el, 'tblPr'), 'tblBorders')))
                out.set(k, v);
        return out;
    }
    // ---------------------------------------------------------------- header and footer
    /**
     * A section's header and footer. A later section (`prev` the one before's) with no header or
     * footer of its own takes the one before's (Word's Link to Previous: `linked`); one with only
     * a header of its own takes the footer before, and the other way round.
     */
    readHeaderFooter(sect, prev) {
        const hf = defaultHeaderFooter();
        hf.numbers = 'none';
        const start = Number(this.a(kid(sect, 'pgNumType'), 'start'));
        if (Number.isFinite(start) && start > 0)
            hf.start = Math.round(start);
        const titlePg = kid(sect, 'titlePg') !== null && this.on(kid(sect, 'titlePg'));
        const refEl = (kind, type) => kids(sect, `${kind}Reference`).find((e) => (this.a(e, 'type') ?? 'default') === type);
        const refOf = (kind, type) => this.relTarget(rAttr(refEl(kind, type), 'id'));
        const own = (kind) => !!refEl(kind, 'default');
        // (linked only with no reference of any type: a first-page or even-page one of its own is read, the rest taken from before)
        const anyOwn = (kind) => kids(sect, `${kind}Reference`).length > 0;
        if (prev && !anyOwn('header') && !anyOwn('footer'))
            return { hf: linkedHf(prev, titlePg), linked: true, titlePg };
        let numberedFirst = false;
        const oddEven = this.evenAndOdd();
        const bodies = {};
        const first = { header: ['', '', ''], footer: ['', '', ''] }, even = { header: ['', '', ''], footer: ['', '', ''] };
        let firstUsed = false, evenUsed = false;
        /** Even page headers or footers the same as the other pages', kept only where the other of the two has even pages of its own. */
        const sameEven = [];
        /** A first page header or footer of the file's own, under Different First Page, with the other pages' text. */
        let sameText = false;
        const unnumbered = [];
        for (const kind of ['header', 'footer']) {
            const Kind = kind === 'header' ? 'Header' : 'Footer';
            let part;
            if (prev && !own(kind)) {
                hf[kind] = prev[kind];
                if (prev.numbers.startsWith(kind)) {
                    hf.numbers = prev.numbers;
                    hf.prefix = prev.prefix;
                }
                part = { page: prev.numbers.startsWith(kind) ? { zone: ['left', 'center', 'right'].indexOf(prev.numbers.split('-')[1]), prefix: prev.prefix ?? '' } : null };
                if (prev.bodies?.[kind])
                    bodies[kind] = prev.bodies[kind];
                // the first and even pages' from before, unless this section has its own
                if (!refEl(kind, 'first')) {
                    // (the last ones written: a section between, linked but for its first page, may have its own)
                    const from = this.lastFirst ?? prev;
                    if (from.bodies?.[`first${Kind}`])
                        bodies[`first${Kind}`] = from.bodies[`first${Kind}`];
                    if (from.first)
                        first[kind] = from.first[kind];
                    firstUsed ||= !!from.firstPage;
                }
                if (!refEl(kind, 'even')) {
                    if (prev.bodies?.[`even${Kind}`])
                        bodies[`even${Kind}`] = prev.bodies[`even${Kind}`];
                    if (prev.even)
                        even[kind] = prev.even[kind];
                    evenUsed ||= !!prev.oddEven;
                }
                if (!refEl(kind, 'first') && !refEl(kind, 'even'))
                    continue;
            }
            else {
                const path = refOf(kind, 'default');
                const got = this.hfPart(path);
                part = got;
                hf[kind] = got.zones;
                if (got.page) {
                    hf.numbers = `${kind}-${['left', 'center', 'right'][got.page.zone]}`;
                    hf.prefix = got.page.prefix;
                }
                // a logo, a table or formatted text: kept as Word's paragraphs
                if (got.rich)
                    bodies[kind] = this.hfBody(path);
            }
            // a first page header and footer: Word keeps them without Different First Page too (a later section linked to this one may show them)
            const fp = refOf(kind, 'first');
            if (fp || (titlePg && own(kind))) {
                const f = this.hfPart(fp);
                if (f.page)
                    numberedFirst = true;
                // (a formatted one the same as the other pages' but for its number: known below whether they have one)
                const alike = titlePg && fp && bodies[kind] && !f.page ? this.hfBody(fp) : null;
                if (alike && onlyWithoutNumber(alike, bodies[kind], this.objects))
                    unnumbered.push([`first${Kind}`, alike]);
                else if (f.rich) {
                    bodies[`first${Kind}`] = this.hfBody(fp);
                    firstUsed = true;
                }
                // (the other pages' text without its number, as written here for a first page only without
                // its number: that, not a first page of its own)
                else if (f.zones.some((z) => z)) {
                    first[kind] = f.zones;
                    if (!titlePg || f.page || bodies[kind] || f.zones.join('\u0000') !== (hf[kind] ?? []).join('\u0000'))
                        firstUsed = true;
                    else
                        sameText = true;
                }
                // (an empty one, or none, under Different First Page where the other pages' has text: Word
                // shows a blank first page there, not their text without its number)
                else if (titlePg && (hf[kind].some((z) => z) || !!bodies[kind]))
                    firstUsed = true;
            }
            if (oddEven) {
                const ep = refOf(kind, 'even');
                if (ep) {
                    const e = this.hfPart(ep);
                    // the same as odd pages' (a section without Different Odd & Even Pages, in a document
                    // where another section has it): nothing of its own (coordinators #224)
                    const same = !e.rich && !('rich' in part && part.rich) && e.zones.join('\u0000') === (hf[kind] ?? []).join('\u0000') && e.page?.zone === part.page?.zone && e.page?.prefix === part.page?.prefix;
                    // plain text, with the page number (if any) on the other side from odd pages', as here
                    const mirrored = (!e.page && !part.page) || (!!e.page && !!part.page && e.page.zone === 2 - part.page.zone && e.page.prefix === part.page.prefix);
                    const keep = () => { if (e.rich || !mirrored)
                        bodies[`even${Kind}`] = this.hfBody(ep);
                    else
                        even[kind] = e.zones; };
                    // (kept for later all the same: if the other of header and footer has even pages of its own, these
                    // are shown on even pages too, not left blank there)
                    if (same) {
                        sameEven.push(keep);
                        continue;
                    }
                    evenUsed = true;
                    keep();
                }
            }
        }
        // (the other pages' text is a first page only without its number only where those pages have a
        // number: with none, the file's own first page header is a first page of its own)
        if ((sameText || unnumbered.length) && titlePg && hf.numbers === 'none')
            firstUsed = true;
        if (firstUsed)
            for (const [key, b] of unnumbered)
                bodies[key] = b;
        if (titlePg && hf.numbers !== 'none' && !numberedFirst)
            hf.onFirst = false;
        // a first page with a header or footer of its own (not just an empty one, which is a page without its number)
        if (titlePg && firstUsed) {
            hf.firstPage = true;
            hf.first = first;
            hf.onFirst = numberedFirst;
        }
        else if (firstUsed)
            hf.first = first;
        if (evenUsed) {
            for (const keep of sameEven)
                keep();
            hf.oddEven = true;
            hf.even = even;
        }
        if (Object.keys(bodies).length)
            hf.bodies = bodies;
        return { hf, linked: false, titlePg };
    }
    /** Word's Different Odd & Even Pages (settings.xml's w:evenAndOddHeaders, for the whole document). */
    evenAndOdd() {
        const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
        const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'evenAndOddHeaders')[0] : null;
        return !!el && this.on(el);
    }
    /** A header or footer read as paragraphs, with its pictures, tables and fields (its pictures from its own part). */
    hfBody(path) {
        const root = this.optionalXml(path, 'damagedHeaders')?.documentElement;
        if (!root)
            return { runs: [{ text: '' }] };
        // Word's watermark shapes are the page's look, not the header's
        for (const pict of Array.from(root.getElementsByTagNameNS(this.W, 'pict'))) {
            const id = Array.from(pict.getElementsByTagNameNS('*', 'shape')).map((e) => e.getAttribute('id') ?? '').join(' ');
            if (/PowerPlusWaterMarkObject|WordPictureWatermark/.test(id))
                pict.parentNode?.removeChild(pict);
        }
        // a framed paragraph (a page number in a frame, w:framePr) floats over the paragraph after it,
        // taking no line of its own: it takes the place of that paragraph when that one is empty
        for (const p of Array.from(root.getElementsByTagNameNS(this.W, 'p'))) {
            const fr = kid(kid(p, 'pPr'), 'framePr');
            const next = p.nextElementSibling;
            if (!fr || isDropCap(this.a(fr, 'dropCap')) || this.a(fr, 'vAnchor') === 'page' || next?.localName !== 'p' || next.namespaceURI !== this.W)
                continue;
            if (next.getElementsByTagNameNS(this.W, 't').length || next.getElementsByTagNameNS(this.W, 'drawing').length || next.getElementsByTagNameNS(this.W, 'fldChar').length)
                continue;
            next.parentNode?.removeChild(next);
        }
        const fields = this.fields, cmt = this.cmtOpen, math = this.displayMath, part = this.part, link = this.link, marks = this.pendingMarks;
        this.fields = [];
        this.cmtOpen = new Set();
        this.part = path;
        this.link = undefined;
        this.pendingMarks = new Set();
        const got = this.boxText(root);
        this.fields = fields;
        this.cmtOpen = cmt;
        this.displayMath = math;
        this.part = part;
        this.link = link;
        this.pendingMarks = marks;
        const paras = got.paras.map((q) => { const { marks: _m, ...rest } = q; return rest; });
        return { runs: got.runs, ...(paras.some((q) => Object.keys(q).length) ? { paras } : {}) };
    }
    /** A header or footer: its text at the left, centre and right, and where its page number is. */
    hfPart(path) {
        const zones = ['', '', ''];
        const root = this.optionalXml(path, 'damagedHeaders')?.documentElement ?? null;
        if (!root)
            return { zones, page: null, rich: false };
        let rich = false;
        let page = null;
        let after = '';
        let lines = 0;
        // blank paragraphs above the first text (they move it down the page)
        let blankAbove = 0, texted = false;
        // and, in a footer, below the last (they lift it up from the bottom of the page)
        let blankBelow = 0;
        // how the three places' text is shown: in Normal's font, at 10 pt at most (as saved here), or at Normal's size (as Word's header style has it)
        const normal = this.paraProps(null).base;
        const zoneLook = { font: normal.font ?? WORD_FONT, size: Math.min(10, normal.size ?? WORD_SIZE), normal: normal.size ?? WORD_SIZE };
        for (const p of Array.from(root.getElementsByTagNameNS(this.W, 'p'))) {
            const pPr = kid(p, 'pPr');
            const { p: props } = this.paraProps(pPr);
            let zone = props.align === 'center' ? 1 : props.align === 'right' ? 2 : 0;
            // a list item keeps its marker, which only its paragraph says
            if (props.numId && props.numId !== '0')
                rich = true;
            // tab stops other than the centre and right ones the three places use, or text that looks other than they show it
            // (Normal's font and size, plain; or hidden, w:vanish, which the three places can't hide): kept as Word's paragraphs, where they show
            if (kids(kid(pPr, 'tabs'), 'tab').some((t) => !['center', 'right'].includes(t.getAttributeNS(this.W, 'val') ?? t.getAttribute('w:val') ?? '')))
                rich = true;
            const { base } = this.paraProps(pPr);
            if (!rich) {
                for (const r of Array.from(p.getElementsByTagNameNS(this.W, 'r'))) {
                    const own = mergeR(base, this.readRPr(kid(r, 'rPr')));
                    // (a hidden run with no text, a tab or a page number field's mark, would still move the
                    // text or put a page number in the three places: kept as Word's paragraphs, where it stays hidden)
                    if (own.hidden) {
                        rich = true;
                        break;
                    }
                    if (!kid(r, 't'))
                        continue;
                    const size = own.size ?? WORD_SIZE;
                    if ((own.font ?? WORD_FONT) !== zoneLook.font || (Math.abs(size - zoneLook.size) > 0.25 && Math.abs(size - zoneLook.normal) > 0.25) || own.bold || own.italic || own.underline || (own.color && own.color !== '#000000') || own.highlight || (own.pos && own.pos !== 'base') || own.hidden) {
                        rich = true;
                        break;
                    }
                }
            }
            const texts = ['', '', ''];
            const fields = [];
            // (a hidden run's text isn't the three places' text: the header is kept as Word's paragraphs, where it stays hidden)
            let hiddenRun = false;
            const add = (s) => {
                if (hiddenRun || fields.some((f) => !f.result || /^PAGE\b/i.test(f.instr.trim())))
                    return;
                if (page && page.zone === zone)
                    after += s;
                else
                    texts[zone] += s;
            };
            const pageHere = () => {
                if (page)
                    return;
                const m = /(\S*)$/.exec(texts[zone]);
                page = { zone, prefix: m ? m[1] : '' };
                texts[zone] = texts[zone].slice(0, texts[zone].length - page.prefix.length);
            };
            const visit = (el) => {
                for (const c of kids(el)) {
                    switch (c.localName) {
                        case 'pPr':
                        case 'rPr': break;
                        case 'r': {
                            const was = hiddenRun;
                            hiddenRun = !!mergeR(base, this.readRPr(kid(c, 'rPr'))).hidden;
                            visit(c);
                            hiddenRun = was;
                            break;
                        }
                        case 't':
                            add(c.textContent ?? '');
                            break;
                        case 'noBreakHyphen':
                            add('\u2011');
                            break;
                        case 'softHyphen':
                            add('\u00ad');
                            break;
                        // (a hidden tab moves nothing, and a hidden page number puts none in, as Word shows them)
                        case 'tab':
                            if (!hiddenRun)
                                zone = Math.min(2, zone + 1);
                            break;
                        case 'ptab': {
                            if (hiddenRun)
                                break;
                            const al = c.getAttributeNS(this.W, 'alignment') ?? c.getAttribute('w:alignment');
                            zone = al === 'center' ? 1 : al === 'right' ? 2 : 0;
                            break;
                        }
                        case 'fldSimple': {
                            const instr = this.a(c, 'instr') ?? '';
                            if (/^\s*PAGE\b/i.test(instr)) {
                                if (!hiddenRun)
                                    pageHere();
                            }
                            else {
                                // (written the short way, as other programs do: the same as below)
                                if (hfField(instr))
                                    rich = true;
                                visit(c);
                            }
                            break;
                        }
                        case 'fldChar': {
                            const t = this.a(c, 'fldCharType');
                            if (t === 'begin')
                                fields.push({ instr: '', result: false, hidden: hiddenRun });
                            else if (t === 'separate' && fields.length) {
                                const f = fields[fields.length - 1];
                                f.result = true;
                                if (/^PAGE\b/i.test(f.instr.trim()) && !f.hidden)
                                    pageHere();
                                // (any other field, such as a heading's text or the date, needs the header as it is, to stay a field)
                                if (hfField(f.instr))
                                    rich = true;
                            }
                            else if (t === 'end') {
                                const f = fields.pop();
                                if (f && !f.result && /^PAGE\b/i.test(f.instr.trim()) && !f.hidden)
                                    pageHere();
                                if (f && !f.result && hfField(f.instr))
                                    rich = true;
                            }
                            break;
                        }
                        case 'instrText': {
                            const f = fields[fields.length - 1];
                            if (f && !f.result)
                                f.instr += c.textContent ?? '';
                            break;
                        }
                        case 'pict': {
                            // Word's watermarks: a text one is read with the page's look, a picture one is lost
                            const id = Array.from(c.getElementsByTagNameNS('*', 'shape')).map((e) => e.getAttribute('id') ?? '').join(' ');
                            if (/PowerPlusWaterMarkObject/.test(id))
                                break;
                            if (/WordPictureWatermark/.test(id))
                                this.warn('pictureWatermark');
                            else
                                rich = true;
                            break;
                        }
                        case 'drawing':
                        case 'object':
                            rich = true;
                            break;
                        // a tracked insertion or deletion (ECMA-376 Part 1, 17.13.5.18 ins, 17.13.5.14 del): the three places hold plain text only, so the header is kept as Word's paragraphs, where the change shows
                        case 'ins':
                        case 'del':
                        case 'moveFrom':
                        case 'moveTo':
                            rich = true;
                            visit(c);
                            break;
                        default: visit(c);
                    }
                }
            };
            visit(p);
            const field = p.getElementsByTagNameNS(this.W, 'fldChar').length > 0 || p.getElementsByTagNameNS(this.W, 'fldSimple').length > 0;
            if (texts.some((t) => t.trim())) {
                lines++;
                texted = true;
                blankBelow = 0;
            }
            else if (!field) {
                if (texted)
                    blankBelow++;
                else
                    blankAbove++;
            }
            else {
                texted = true;
                blankBelow = 0;
            }
            texts.forEach((t, i) => { const s = t.trim(); if (s)
                zones[i] = zones[i] ? `${zones[i]} ${s}` : s; });
        }
        // (text on more than one line is kept as it is, not run together on one)
        if (lines > 1 || root.getElementsByTagNameNS(this.W, 'tbl').length || (texted && blankAbove > 0) || (texted && blankBelow > 0 && root.localName === 'ftr'))
            rich = true;
        if (after.trim() && !rich)
            this.warn('pageText');
        return { zones, page, rich };
    }
    // ---------------------------------------------------------------- the document
    /**
     * Whether a style is one of this program's own for the lines of the contents, figures, index or
     * authorities exactly as it writes them for a document with none (docx-write's ownStyleXml): left
     * out of the document's styles, so they look as they did here and a file saved again writes each once, the same.
     */
    ownStyle(wordId, ours, normal) {
        const el = this.wstyles.get(`paragraph:${wordId}`)?.el;
        const own = normal === undefined ? null : ownStyleXml(ours, normal);
        return !!own && !!el && elementXml(el).replace(/ xmlns(?::\w+)?="[^"]*"/g, '') === own;
    }
    named(wordId, ours) {
        const ws = this.wstyles.get(`paragraph:${wordId}`);
        const lk = ws ? this.a(kid(ws.el, 'link')) : null;
        const linked = lk && this.wstyles.has(`character:${lk}`) ? lk : undefined;
        const ch = this.chain('paragraph', wordId);
        const p = mergeP(this.docDefaults.p, ch.p);
        const r = mergeR(this.docDefaults.r, ch.r);
        const size = r.size ?? WORD_SIZE;
        const dflt = defaultStyles()[ours];
        const next = ws?.next ? this.idMap.get(ws.next) : undefined;
        // the style it is based on (read as a style too: see where the styles are made)
        const parent = ws?.basedOn && this.wstyles.has(`paragraph:${ws.basedOn}`) ? this.idMap.get(ws.basedOn) : undefined;
        // its numbering (its own, or from the styles it is based on)
        const numId = ch.p.numId;
        const ilvl = ch.p.ilvl ?? NaN;
        return {
            id: ours,
            name: dflt?.name ?? ws?.name ?? ours,
            font: r.font ?? WORD_FONT, size, bold: !!r.bold, italic: !!r.italic, color: r.color ?? undefined,
            align: p.align ?? 'left', spaceBefore: round(p.before ?? 0), spaceAfter: round(p.after ?? 0), line: this.lineOf(p, size) ?? 1,
            indent: round(p.left ?? 0), firstLine: round(p.first ?? 0), keepNext: !!p.keepNext,
            ...(p.keepLines ? { keepLines: true } : {}), ...(p.widow === false ? { noWidow: true } : {}), ...(p.bidi ? { rtl: true } : {}),
            // its lines and shading
            ...(cleanBorders(p.border) ? { border: cleanBorders(p.border) } : {}), ...(p.shade && (p.shade !== '#ffffff' || this.styleHasShade(wordId)) ? { shade: p.shade } : {}),
            next: next && next !== ours ? next : ours === 'Normal' ? undefined : dflt?.next,
            ...(parent && parent !== 'Normal' && parent !== ours && ours !== 'Normal' ? { basedOn: parent } : {}),
            ...(numId && /^\d+$/.test(numId) && numId !== '0' && ours !== 'Normal' ? { wnum: { num: numId, ...(ilvl >= 0 && ilvl <= 8 ? { ilvl } : {}) } } : {}),
            outline: OUTLINE[ours] ?? (p.outline && p.outline <= 9 && ours !== 'Normal' ? p.outline : undefined),
            // its theme colour and font, written back while it has the colour and font they gave
            ...(r.thc || r.thf ? { wth: JSON.stringify({ ...(r.thc ? { c: r.thc, cv: r.thcv ?? '' } : {}), ...(r.thf ? { f: r.thf, fv: r.thfv ?? '' } : {}) }) } : {}),
            // the character style linked to it, where the file has it
            ...(linked ? { link: linked } : {}),
        };
    }
    /** The document's page border: the first section's (each later section's own is kept where it differs). */
    docBorder = null;
    /** A section's page border (Design ▸ Page Borders), or null for none. */
    pageBorderOf(sect) {
        const pb = kid(sect, 'pgBorders');
        const side = pb && (kid(pb, 'top') ?? kid(pb, 'left') ?? kid(pb, 'bottom') ?? kid(pb, 'right'));
        const val = this.a(side);
        if (!side || !val || val === 'none' || val === 'nil')
            return null;
        const style = /^thi(ck|n)Thi/.test(val) || val === 'thick' ? 'thick' : val === 'double' || val === 'triple' ? 'double' : /dot/i.test(val) && !/dash/i.test(val) ? 'dotted' : /dash/i.test(val) ? 'dashed' : 'single';
        return {
            style,
            width: Math.max(0.25, Number(this.a(side, 'sz') ?? 4) / 8),
            color: colourOf(this.a(side, 'color')) ?? '#000000',
            from: this.a(pb, 'offsetFrom') === 'page' ? 'page' : 'text',
            space: Math.max(0, Number(this.a(side, 'space') ?? 0) || 0),
        };
    }
    /** Design > Page Background: the page colour, the first section's page border and its header's text watermark. */
    readPageLook(t, root, sect) {
        const bg = colourOf(this.a(kid(root, 'background'), 'color'));
        if (bg && bg !== '#ffffff')
            t.pageColor = bg;
        const border = this.pageBorderOf(sect);
        if (border)
            t.pageBorder = border;
        const head = this.relTarget(rAttr(kids(sect, 'headerReference').find((e) => (this.a(e, 'type') ?? 'default') === 'default'), 'id'));
        const hroot = this.optionalXml(head, 'damagedHeaders')?.documentElement ?? null;
        const shape = hroot ? Array.from(hroot.getElementsByTagNameNS('*', 'shape')).find((e) => /^PowerPlusWaterMarkObject/.test(e.getAttribute('id') ?? '')) : undefined;
        const tp = shape && Array.from(shape.getElementsByTagNameNS('*', 'textpath'))[0];
        const text = tp?.getAttribute('string');
        if (shape && tp && text) {
            const style = shape.getAttribute('style') ?? '';
            const font = /font-family:\s*"?([^";]+)"?/.exec(tp.getAttribute('style') ?? '')?.[1]?.trim();
            const fill = (shape.getAttribute('fillcolor') ?? 'silver').trim().toLowerCase();
            const color = colourOf(fill.replace(/^#/, '')) ?? VML_COLOURS[fill.split(/\s/)[0]] ?? '#c0c0c0';
            const op = Array.from(shape.getElementsByTagNameNS('*', 'fill'))[0]?.getAttribute('opacity');
            const wm = { text, font: font || 'Calibri', color, layout: /rotation:\s*[+-]?\d/.test(style) && !/rotation:\s*[+-]?0(?:\.0*)?(?:fd)?\s*(?:;|$)/.test(style) ? 'diagonal' : 'horizontal', faded: !!op && parseFloat(op.replace(/f$/, '')) < (op.endsWith('f') ? 65536 : 1) };
            t.watermark = wm;
        }
    }
    assemble(hf, sect) {
        // the empty paragraphs Word needs between tables and after a table at the end (after a
        // floating table, which Word keeps apart from the next without one, the paragraph is the text's own)
        const floats = (p) => { const o = this.objects[p.runs.find((r) => r.obj !== undefined)?.obj ?? -1]; return o?.kind === 'table' && !!o.table.float; };
        const out = this.out.filter((p, i, all) => {
            if (p.runs.length || p.table)
                return true;
            // (one that holds a page, column or section break, a bookmark or an index entry is the text's own)
            const q = p.ps;
            if (q.pageBreak || q.colBreak || q.section || q.marks?.length || q.xe || q.ta)
                return true;
            const prev = all[i - 1], next = all[i + 1];
            return !(prev?.table && !floats(prev) && (!next || next.table));
        });
        // Word's "don't add space between paragraphs of the same style"
        for (let i = 0; i + 1 < out.length; i++) {
            const a = out[i], b = out[i + 1];
            if (a.style !== b.style)
                continue;
            // (shown so; the spacing as Word had it, and the setting, are written back: G2-11)
            if (a.contextual)
                a.ps = cleanPara({ ...a.ps, spaceAfter: 0, wpx: withKept(a.ps.wpx, { ctx: '1', ctxA: String(a.ps.spaceAfter ?? 0) }) });
            if (b.contextual)
                b.ps = cleanPara({ ...b.ps, spaceBefore: 0, wpx: withKept(b.ps.wpx, { ctx: '1', ctxB: String(b.ps.spaceBefore ?? 0) }) });
        }
        this.listNumbers(out);
        // each list item that uses a list kept from the file: which list, its kind and number's look as
        // read, and its indents as read with the paragraph's own w:ind, to tell on saving what was changed (G2-13)
        for (const p of out)
            p.ps = this.keptListMark(p);
        if (this.keptNumbering.nums.length)
            this.kept = { ...this.kept, numbering: this.keptNumbering };
        // the standard styles (the file's, or ours where it has none) and the others the text uses
        const styles = defaultStyles();
        // (with the styles those are based on, all the way up: a chain is of styles written here, each with all its settings)
        const read = new Set();
        for (const [wordId, ours] of this.idMap) {
            if (!BUILT_IN_IDS[ours] && !this.used.has(wordId))
                continue;
            for (let w = wordId; w && !read.has(w) && this.wstyles.has(`paragraph:${w}`); w = this.wstyles.get(`paragraph:${w}`)?.basedOn)
                read.add(w);
        }
        for (const [wordId, ours] of this.idMap)
            if (read.has(wordId))
                styles[ours] = this.named(wordId, ours);
        // (not this program's own styles for the contents', figures', index's and authorities' lines, as it
        // wrote them: written again on saving; kept when a paragraph of the text has one, as Word keeps the
        // lines of contents turned into plain text)
        // (not the paragraph a contents, figures, index or authorities list stands in: it has its first line's style)
        const lists = (p) => p.runs.some((r) => { const k = r.obj !== undefined ? this.objects[r.obj]?.kind : undefined; return k === 'toc' || k === 'tof' || k === 'index' || k === 'toa'; });
        const inText = new Set(out.filter((p) => !lists(p)).map((p) => p.style));
        // (and the paragraphs of tables' cells, text boxes, notes and comments: any paragraph list held in the objects)
        const seen = new Set();
        const collect = (v, depth) => {
            if (!v || typeof v !== 'object' || depth > 12 || seen.has(v))
                return;
            seen.add(v);
            if (Array.isArray(v)) {
                for (const x of v)
                    collect(x, depth + 1);
                return;
            }
            for (const [k, x] of Object.entries(v)) {
                if (k === 'paras' && Array.isArray(x))
                    for (const p of x)
                        if (p && typeof p.style === 'string')
                            inText.add(p.style);
                collect(x, depth + 1);
            }
        };
        collect(this.objects, 0);
        collect(hf, 0);
        for (const [wordId, ours] of this.idMap)
            if (styles[ours] && !BUILT_IN_IDS[ours] && !inText.has(ours) && this.ownStyle(wordId, ours, styles.Normal))
                delete styles[ours];
        if (!out.length)
            out.push({ ps: {}, runs: [], mark: this.runStyle(mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r)), style: 'Normal', contextual: false });
        const runs = [];
        out.forEach((p, i) => {
            if (i > 0)
                runs.push({ ...out[i - 1].mark, ...(out[i - 1].markRev ? { rev: out[i - 1].markRev } : {}), text: '\n' });
            for (const q of p.runs)
                runs.push(q);
        });
        // (with the structures in tables' cells)
        this.restack();
        const used = usedObjects({ runs, objects: this.objects, hf, paras: out.map((p) => p.ps) });
        const objects = {};
        for (const [k, v] of Object.entries(this.objects))
            if (used.has(Number(k)))
                objects[Number(k)] = v;
        const m = this.model;
        // Zotero's document preferences (its style), kept to save back
        const zoteroPrefs = this.zoteroPrefs();
        const zoteroStyle = zoteroPrefs ? styleFromCsl(zoteroStyleOf(zoteroPrefs) ?? '') : null;
        const manager = this.manager ?? (m?.citeManager && m.citeManager in MANAGERS ? m.citeManager : undefined) ?? (zoteroPrefs ? 'zotero' : undefined);
        // comments: the replies' ranges are their comment's; comments with no text go
        const cm = this.readComments();
        let comments;
        if (cm) {
            for (let i = 0; i < runs.length; i++) {
                if (!runs[i].cmt)
                    continue;
                const { cmt: _, ...rest } = runs[i];
                const ids = cmtIds(runs[i].cmt).filter((id) => cm.comments[id]);
                runs[i] = ids.length ? { ...rest, cmt: cmtString(ids) } : rest;
            }
            const on = new Set(runs.flatMap((r) => cmtIds(r.cmt)));
            comments = {};
            for (const [id, c] of Object.entries(cm.comments))
                if (on.has(Number(id)))
                    comments[Number(id)] = c;
            // (Word's comments on a point: kept as points, to be saved back as points)
            for (const [id, side] of this.cmtSide)
                if (comments[id])
                    comments[id] = { ...comments[id], point: side };
            if (!Object.keys(comments).length)
                comments = undefined;
        }
        else
            for (let i = 0; i < runs.length; i++)
                if (runs[i].cmt) {
                    const { cmt: _, ...rest } = runs[i];
                    runs[i] = rest;
                }
        // compound numbers linked to SI compounds: each by the bookmark round its own field
        const linkSeq = (id, si) => {
            const o = id === undefined ? undefined : objects[id];
            if (o?.kind !== 'seq' || o.name !== COMPOUND || !si || typeof si !== 'object' || Array.isArray(si))
                return;
            const links = Object.fromEntries(Object.entries(si).filter(([, v]) => typeof v === 'string'));
            if (Object.keys(links).length)
                objects[id] = { ...o, si: links };
        };
        if (m?.siLinks && typeof m.siLinks === 'object' && !Array.isArray(m.siLinks)) {
            // (a bookmark Word gave to two numbers, or to none, links nothing)
            const seen = new Set();
            for (const [name, si] of Object.entries(m.siLinks)) {
                const id = this.markSeq.get(name);
                if (id === undefined || seen.has(id))
                    continue;
                seen.add(id);
                linkSeq(id, si);
            }
        }
        else if (Array.isArray(m?.siNumbers)) {
            // a file from before: by the order of the numbers, and only when none was added or taken
            // out since (else the links would land on other compounds: they are dropped, to link again)
            const seqs = compoundSeqs({ runs, objects });
            if (seqs.length === m.siNumbers.length)
                seqs.forEach((id, i) => linkSeq(id, m.siNumbers[i]));
            else
                this.warn('siLinks');
        }
        // Word's styles that aren't styles here (a journal template's unused ones...), kept as they were
        const wordStyles = this.keptStyles(styles);
        if (wordStyles || this.latentXml)
            this.kept = { ...this.kept, ...(wordStyles ? { styles: wordStyles } : {}), ...(this.latentXml ? { latentStyles: this.latentXml } : {}) };
        // (looked for run by run: not the whole document, pictures and all, made into one string)
        const charStyles = this.charStylesRead((id) => hasCharStyle([runs, comments, hf, objects], id));
        return {
            runs: rt.normalizeRuns(runs),
            ...(comments ? { comments } : {}),
            paras: out.map((p) => cleanPara(p.ps)),
            justify: 'left',
            styles,
            page: this.docPage,
            hf,
            objects,
            drawingStyle: this.drawingStyle,
            ...(this.docDefaults.r.lang && !/^en-US$/i.test(this.docDefaults.r.lang) ? { lang: this.docDefaults.r.lang } : {}),
            ...(this.trackOn() ? { track: true } : {}),
            ...(this.hyphenRead() ? { hyphen: this.hyphenRead() } : {}),
            ...(this.defaultTab !== null ? { defaultTab: this.defaultTab } : {}),
            ...(this.protection() ? { protect: this.protection() } : {}),
            ...(charStyles ? { charStyles } : {}),
            ...(this.numFormatOf(sect) !== 'decimal' ? { numFormat: this.numFormatOf(sect) } : {}),
            ...(this.lineNumbersOf(sect) ? { lineNumbers: this.lineNumbersOf(sect) } : {}),
            ...(Object.keys(this.noteFormats).length ? { notes: this.noteFormats } : {}),
            ...(Object.keys(this.tableStyles).length ? { tableStyles: this.tableStyles } : {}),
            ...(this.liveRefs.length || Array.isArray(m?.references) ? { references: this.liveRefs } : {}),
            ...(parseDesign(m?.design) ? { design: parseDesign(m?.design) } : {}),
            ...(m?.noFigureOffer === true ? { noFigureOffer: true } : {}),
            ...(m?.siLink && typeof m.siLink.path === 'string' && m.siLink.path ? { siLink: { path: m.siLink.path, title: typeof m.siLink.title === 'string' ? m.siLink.title : '' } } : {}),
            ...(typeof m?.citeStyle === 'string' && knownStyle(m.citeStyle) ? { citeStyle: m.citeStyle } : zoteroStyle ? { citeStyle: zoteroStyle } : {}),
            ...(manager ? { citeManager: manager } : {}),
            ...(zoteroPrefs ? { zoteroPrefs } : {}),
            // (a theme made here from a Design choice is written from that choice, not kept)
            ...(this.kept ? { kept: parseDesign(m?.design) && this.kept.theme ? { ...this.kept, theme: undefined } : this.kept } : {}),
            ...(usedControls(runs, out.map((p) => p.ps), this.controls, objects, [hf, ...out.map((p) => p.ps.section?.hf)]) ?? {}),
            ...(m?.citeOptions && Object.keys(cleanOptions(m.citeOptions)).length ? { citeOptions: cleanOptions(m.citeOptions) } : {}),
        };
    }
}
const BUILT_IN_IDS = lookup({ Normal: true, Title: true, Caption: true, ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Heading${n}`, true])) });
/** A VML shape's size from its style ("width:120pt;height:36.5pt"), in points. */
function vmlSize(style) {
    const get = (k) => {
        const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*\\+?([\\d.]+)\\s*(pt|in|cm|mm|px|pc)?`, 'i').exec(style);
        if (!m)
            return 0;
        const v = parseFloat(m[1]);
        const unit = (m[2] ?? 'px').toLowerCase();
        return v * { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, px: 0.75, pc: 12 }[unit];
    };
    return { w: get('width'), h: get('height') };
}
/** Preset shapes that look the same flipped left to right. */
const SAME_FLIPPED_H = new Set(['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'star5', 'plus', 'can', 'heart',
    'upArrow', 'downArrow', 'leftRightArrow', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcPredefined', 'fcPreparation', 'fcDatabase', 'fcConnector', 'fcMerge',
    'labRbf', 'labRbf3', 'labErlenmeyer', 'labVial', 'labTestTube', 'labStirPlate', 'labBath']);
/** Preset shapes that look the same flipped top to bottom. */
const SAME_FLIPPED_V = new Set(['rect', 'roundRect', 'ellipse', 'diamond', 'hexagon', 'octagon', 'plus', 'leftArrow', 'rightArrow', 'leftRightArrow', 'chevron', 'homePlate', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcPredefined', 'fcPreparation', 'fcConnector']);
/** Preset shapes that look the same turned half way round. */
const SAME_HALF_TURNED = new Set(['rect', 'roundRect', 'ellipse', 'diamond', 'parallelogram', 'hexagon', 'octagon', 'plus', 'leftRightArrow', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcData', 'fcPredefined', 'fcPreparation', 'fcConnector']);
/**
 * Whether a preset shape `geo` in a group with turn and flips `t` would look different turned and flipped with it, which it
 * can't be here: the turn and flips taken together (a half turn is both flips), so two that undo each other change nothing.
 */
function looksTurned(t, geo) {
    if (!t)
        return false;
    const half = !!t.rot && Math.abs((((t.rot % 360) + 360) % 360) - 180) < 0.01;
    const h = !!t.flipH !== half, v = !!t.flipV !== half;
    if (h && v)
        return !SAME_HALF_TURNED.has(geo);
    return (h && !SAME_FLIPPED_H.has(geo)) || (v && !SAME_FLIPPED_V.has(geo));
}
/** A Word group's turn that a box in it can't take (anything but whole half turns): the box stays upright. */
function upright(t) {
    return !!t?.rot && Math.abs(((t.rot % 180) + 180) % 180) > 0.01 && Math.abs((((t.rot % 180) + 180) % 180) - 180) > 0.01;
}
/** A style reference's (a:fillRef, a:lnRef) index: null when it has none, or none that is a whole number. */
function styleIdx(ref) {
    const v = ref?.getAttribute('idx')?.trim();
    return v && /^\+?\d{1,9}$/.test(v) ? Number(v) : null;
}
/** Whether a:ln says something about the line's look of its own (a fill, or none). */
function hasOwnLine(ln) {
    return !!ln && ['solidFill', 'gradFill', 'pattFill', 'noFill'].some((n) => kid(ln, n));
}
/** A shape's look with the shape style's line added where it has no line of its own (its width, a:ln w, else 0.75 pt). */
function styledLook(look, spPr, st) {
    const ln = kid(spPr, 'ln');
    if (hasOwnLine(ln) || !st.line)
        return look;
    const w = ln?.getAttribute('w') ? fromEmuOr(ln.getAttribute('w'), 0.75) : 0.75;
    if (!(w > 0))
        return look;
    return { ...look, frame: Math.round(w * 100) / 100, ...(st.line !== '#000000' ? { frameColor: st.line } : {}) };
}
/**
 * Whether Word shows the text of a shape upside down for the shape's own turn and its group's: the turns add up to a half turn, or
 * (not both) one of the two flips it vertically, which turns the text half way round too.
 */
function textUpsideDown(own, group) {
    const rot = ((((own.rot ?? 0) + (group?.rot ?? 0)) % 360) + 360) % 360;
    return (Math.abs(rot - 180) < 0.01) !== (!!own.flipV !== !!group?.flipV);
}
function turnOf(deg, flipH, flipV) {
    const rot = round(((deg % 360) + 360) % 360);
    return { ...(rot && rot !== 360 ? { rot } : {}), ...(flipH ? { flipH: true } : {}), ...(flipV ? { flipV: true } : {}) };
}
/** A DrawingML a:xfrm's turn (rot, in 60000ths of a degree) and flips (ECMA-376 Part 1, 20.1.7.6). */
export function xfrmTurn(xf) {
    return turnOf(Number(xf?.getAttribute('rot') ?? 0) / 60000 || 0, yes(xf?.getAttribute('flipH') ?? null), yes(xf?.getAttribute('flipV') ?? null));
}
/**
 * A VML shape's turn and flips, from its style (ECMA-376 Part 4, 19.1.2.19 style: rotation in
 * degrees, or in 65536ths of one with "fd"; flip "x", "y" or both).
 */
export function vmlTurn(style) {
    const rm = /(?:^|;)\s*rotation\s*:\s*([+-]?[\d.]+)\s*(fd)?/i.exec(style);
    const deg = rm ? parseFloat(rm[1]) / (rm[2] ? 65536 : 1) : 0;
    const fm = /(?:^|;)\s*flip\s*:\s*([^;]*)/i.exec(style);
    const flips = (fm?.[1] ?? '').toLowerCase().split(/\s+/);
    return turnOf(Number.isFinite(deg) ? deg : 0, flips.includes('x'), flips.includes('y'));
}
/**
 * A picture's turn inside a group that is itself turned and flipped (`outer`): flipped first, then
 * turned, as DrawingML draws a shape (ECMA-376 Part 1, 20.1.7.6). A flip across one axis turns the
 * picture's own turn the other way; flips across both axes are a half turn.
 */
export function turnInGroup(inner, outer) {
    let deg = outer.rot ?? 0, h = !!outer.flipH, v = !!outer.flipV;
    if (h && v) {
        deg += 180;
        h = v = false;
    }
    const own = inner.rot ?? 0;
    return turnOf(deg + (h !== v ? -own : own), !!inner.flipH !== h, !!inner.flipV !== v);
}
/** A picture's line and shadow (Word's Picture Format) as a frame and one of our two shadows. */
export function readLook(spPr) {
    if (!spPr)
        return null;
    const look = {};
    const ln = kid(spPr, 'ln');
    if (ln && !kid(ln, 'noFill')) {
        const w = fromEmu(ln.getAttribute('w') ?? '9525');
        const clr = kid(ln, 'solidFill', 'srgbClr')?.getAttribute('val');
        if (kid(ln, 'solidFill') && w > 0) {
            look.frame = Math.round(w * 100) / 100;
            if (clr && /^[0-9a-f]{6}$/i.test(clr) && clr.toLowerCase() !== '000000')
                look.frameColor = `#${clr.toLowerCase()}`;
        }
    }
    const sh = kid(spPr, 'effectLst', 'outerShdw');
    if (sh)
        look.shadow = fromEmu(sh.getAttribute('blurRad') ?? '0') >= 1.5 ? 'soft' : 'hard';
    return look.frame || look.shadow ? look : null;
}
/** The words in each named shape of a Word group (its paragraphs joined by line breaks), by name. */
function groupTexts(group) {
    const out = new Map();
    for (const sp of Array.from(group.getElementsByTagNameNS('*', 'wsp'))) {
        const name = kid(sp, 'cNvPr')?.getAttribute('name');
        const content = kid(sp, 'txbx', 'txbxContent');
        if (!name || !content)
            continue;
        // (a line break typed in a shape, Shift+Enter, is a line of its own as a paragraph is)
        const paras = kids(content, 'p').map((p) => runsText(p, true).replace(/^•\s*/, ''));
        out.set(name, paras.join('\n'));
    }
    return out;
}
/**
 * Bookmarks kept on paragraphs: those named by people, and Word's hidden ones (_Toc…, _Ref…)
 * only where a link here goes to them, so a document's every heading doesn't carry Word's own.
 */
/** One of this program's own bookmarks (OWN_MARK) of a kind among `marks`: a continuation's indent, '' for a heading row's; null when there is none. */
function ownMark(a, marks, kind) {
    for (const b of marks) {
        const m = OWN_MARK.exec(a(b, 'name') ?? '');
        if (m && kind === 'Cont' && m[1])
            return m[2];
        if (m && kind === 'Head' && m[3])
            return '';
    }
    return null;
}
function keepUsedMarks(t) {
    if (!t.paras.some((p) => p?.marks))
        return;
    const used = new Set();
    const note = (runs) => { for (const r of runs)
        if (r.link?.startsWith('#'))
            used.add(r.link.slice(1).toLowerCase()); };
    note(t.runs);
    for (const o of Object.values(t.objects)) {
        if (o.kind === 'field' && o.target)
            used.add(o.target.toLowerCase());
        if (o.kind === 'note' || o.kind === 'textbox')
            note(o.runs);
        if (o.kind === 'table')
            for (const row of o.table.rows)
                for (const c of row)
                    note(c.runs);
    }
    t.paras = t.paras.map((p) => {
        if (!p?.marks)
            return p;
        // (a cover page's own mark stays: it says the page is one, which Remove Current Cover Page and a new cover need)
        const marks = p.marks.filter((m) => !m.startsWith('_') || m === COVER_MARK || m === COVER_FIRST_OFF_MARK || m === COVER_END_MARK || used.has(m.toLowerCase()));
        const { marks: _m, ...rest } = p;
        return marks.length ? { ...rest, marks } : rest;
    });
}
/**
 * A field in a header or footer other than its page number (a heading's text, the date, the
 * number of pages, a field none of ours stands for): the header is then read as Word's
 * paragraphs, so the field stays a field (with its last result) rather than becoming text.
 */
function hfField(instr) {
    const s = instr.trim();
    return !!s && !/^PAGE\b/i.test(s);
}
/** A Word colour ("FF0000", "auto") as ours (null for automatic or none). */
function colourOf(v) {
    return v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
}
/**
 * The multilevel scheme a numbered list's levels are (its id), '' for the usual 1. a. i., or
 * null when none here writes its numbers the way the file does. Levels the file leaves out
 * don't count; the level the paragraph is at must match.
 */
function schemeFor(levels, ilvl) {
    const same = (l, i, s) => !!l && l.fmt === s.levels[i].fmt && l.text === s.levels[i].text;
    const fits = LIST_SCHEMES.filter((s) => same(levels[ilvl], ilvl, s));
    const whole = fits.find((s) => levels.every((l, i) => !l || l.fmt === 'bullet' || l.fmt === 'none' || i > 8 || same(l, i, s)));
    if (whole)
        return whole.id;
    // the list's own numbering (A. at the top, say): kept as Word has it, where each numbered level's format is one shown here
    const formats = new Set(LIST_SCHEMES[0].levels.map((l) => l.fmt).concat(['upperLetter', 'upperRoman']));
    const lib = LIST_SCHEMES[0].levels;
    if (levels[ilvl] && formats.has(levels[ilvl].fmt)) {
        const own = ownSchemeId(lib.map((d, i) => { const l = levels[i]; return l && formats.has(l.fmt) ? { fmt: l.fmt, text: l.text } : d; }));
        if (own)
            return own;
    }
    return fits[0]?.id ?? null;
}
/**
 * The content controls the text still has (those round runs or paragraphs), for DocText.controls:
 * in the text, and in its tables' cells, text boxes, notes and headers and footers (#758).
 */
function usedControls(runs, paras, all, objects = {}, hfs = []) {
    const used = usedControlIds(runs, paras, objects, hfs);
    if (!used.size)
        return null;
    const controls = {};
    for (const id of used)
        if (all[id])
            controls[id] = all[id];
    return { controls };
}
/**
 * One of our drawings named in the Selection Pane, whose wp:docPr id no longer names it in our
 * part (Word gave it a new id: copied, or numbered afresh): its picture's own name inside
 * (pic:cNvPr, which Word keeps as written while wp:docPr carries the name shown) says which of
 * ours it is. Null when wp:docPr's name says so itself, or the picture isn't named as ours.
 */
function ownName(pr, box) {
    const ours = new RegExp(`^${DRAWING_NAME} \\d+$`);
    if (ours.test(pr?.getAttribute('name') ?? ''))
        return null;
    const inner = kid(box, 'graphic', 'graphicData', 'pic', 'nvPicPr', 'cNvPr')?.getAttribute('name') ?? '';
    return ours.test(inner) ? inner : null;
}
/** A group's space (a:xfrm): where it is and how big in its parent's units, and its children's units. */
function groupSpace(xf) {
    const n = (el, k) => emuOf(el?.getAttribute(k)) || 0;
    const off = kid(xf, 'off'), ext = kid(xf, 'ext'), chOff = kid(xf, 'chOff'), chExt = kid(xf, 'chExt');
    const e0 = { w: n(ext, 'cx'), h: n(ext, 'cy') };
    const ch = chExt ? { w: n(chExt, 'cx'), h: n(chExt, 'cy') } : e0;
    // (a group's size missing on one side, or none, where its children have one: they keep their own size on that side, as a group
    // with no a:ext at all does, rather than all collapsing to nothing; one with no children's size either has none to give)
    const e = { w: e0.w > 0 ? e0.w : Math.max(0, ch.w), h: e0.h > 0 ? e0.h : Math.max(0, ch.h) };
    // (a place missing, on a side, is taken from the other one, as pptx-read's groups have it: a group with no children's place
    // has its children where it is, one with no place of its own sits where its children's place says; with neither, at 0)
    const at = (el, k) => { const v = el?.getAttribute(k); if (v == null)
        return null; const e = emuOf(v); return Number.isFinite(e) ? e : null; };
    const ox = at(off, 'x') ?? at(chOff, 'x') ?? 0, oy = at(off, 'y') ?? at(chOff, 'y') ?? 0;
    const cx = at(chOff, 'x') ?? at(off, 'x') ?? 0, cy = at(chOff, 'y') ?? at(off, 'y') ?? 0;
    return { off: { x: ox, y: oy }, ext: e, chOff: { x: cx, y: cy }, chExt: chExt ? ch : e };
}
/**
 * The pictures in a Word group (wpg:wgp), with groups inside it, each placed in the outer group's
 * own units (EMU, from its top left), and its shapes and text boxes (wps:wsp) placed the same way.
 * `skipped`: anything else was in it (a chart, ink, a graphic frame).
 */
export function groupPictures(group) {
    const found = [];
    const shapes = [];
    let skipped = false;
    // a group inside the group that is turned or flipped on its own (its a:xfrm rot, flipH, flipV): not applied to what is in it, only the outermost group's is
    let nestedTurn = false;
    // each picture's and shape's place in the group's drawing order (the order of its children: a later one is in front of an earlier one)
    let order = 0;
    const walk = (g, sp, outer, depth) => {
        const kx = sp.chExt.w ? sp.ext.w / sp.chExt.w : 1, ky = sp.chExt.h ? sp.ext.h / sp.chExt.h : 1;
        // children's units to this group's parent's, then on out
        const m = {
            kx: kx * outer.kx, dx: (sp.off.x - sp.chOff.x * kx) * outer.kx + outer.dx,
            ky: ky * outer.ky, dy: (sp.off.y - sp.chOff.y * ky) * outer.ky + outer.dy,
        };
        for (const c of kids(g)) {
            const n = c.localName;
            if (n === 'cNvPr' || n === 'cNvGrpSpPr' || n === 'grpSpPr' || n === 'nvGrpSpPr' || n === 'extLst')
                continue;
            if (n === 'pic' || n === 'wsp') {
                const xf = kid(c, 'spPr', 'xfrm');
                const off = kid(xf, 'off'), ext = kid(xf, 'ext');
                const x = emuOf(off?.getAttribute('x')) || 0, y = emuOf(off?.getAttribute('y')) || 0;
                const w = emuOf(ext?.getAttribute('cx')) || 0, h = emuOf(ext?.getAttribute('cy')) || 0;
                const at = { x: x * m.kx + m.dx, y: y * m.ky + m.dy, w: w * m.kx, h: h * m.ky };
                if (n === 'pic')
                    found.push({ pic: c, ...at, order: order++ });
                else
                    shapes.push({ sp: c, ...at, order: order++ });
            }
            else if (n === 'grpSp' && depth < 20) {
                const t = xfrmTurn(kid(c, 'grpSpPr', 'xfrm'));
                if (t.rot || t.flipH || t.flipV)
                    nestedTurn = true;
                walk(c, groupSpace(kid(c, 'grpSpPr', 'xfrm')), m, depth + 1);
            }
            else
                skipped = true;
        }
    };
    // (the outer group itself sits at 0,0 of the figure: its own off is where Word puts the figure)
    const root = groupSpace(kid(group, 'grpSpPr', 'xfrm'));
    walk(group, { ...root, off: { x: 0, y: 0 } }, { kx: 1, dx: 0, ky: 1, dy: 0 }, 0);
    return { found, shapes, skipped, nestedTurn };
}
/** Whether a choice of contents is a Word group of nothing but pictures, shapes and text boxes (read from the group itself). */
function pictureGroup(choice) {
    const groups = Array.from(choice.getElementsByTagNameNS('*', 'wgp'));
    return groups.length > 0 && groups.every((g) => { const got = groupPictures(g); return got.found.length + got.shapes.length > 0 && !got.skipped; });
}
/** The room Word's effects take round a figure (wp:effectExtent) beyond what its look here takes, in points; null when none. */
function effectBeyond(anchor, look) {
    const e = kid(anchor, 'effectExtent');
    if (!e)
        return null;
    const own = lookExtent(look);
    const side = (k, i) => round(Math.max(0, fromEmuOr(e.getAttribute(k) ?? '0') - own[i]));
    const fx = { l: side('l', 0), t: side('t', 1), r: side('r', 2), b: side('b', 3) };
    return fx.l > 0.05 || fx.t > 0.05 || fx.r > 0.05 || fx.b > 0.05 ? fx : null;
}
/**
 * The way most of a column's cells with text are lined up; on the left, as a new column is, when
 * that ties. `unset`: how a cell with no alignment of its own is lined up, when it counts.
 */
function columnAlign(rows, ci, unset) {
    const count = new Map();
    for (const row of rows) {
        const a = row[ci]?.align ?? unset;
        if (a && row[ci].runs.length)
            count.set(a, (count.get(a) ?? 0) + 1);
    }
    const most = Math.max(0, maxOf(count.values()));
    if (!most || (count.get('left') ?? 0) === most)
        return 'left';
    return [...count.entries()].find(([, n]) => n === most)[0];
}
/**
 * Whether a paragraph holds nothing but one text wrapping break that clears the floating figures
 * (w:br w:type="textWrapping" w:clear="all", "left" or "right"): how a following paragraph is
 * made to start below them (ParaStyle.clear).
 */
/** The attributes of a frame as docx-write.ts framePrXml writes it. */
const FRAME_ATTRS = new Set(['w', 'hSpace', 'wrap', 'vAnchor', 'hAnchor', 'xAlign']);
/** A paragraph in the document's body (or a content control there), not in a table, text box, note or header. */
function inBody(p) {
    const home = p.parentElement?.localName;
    return home === 'body' || (home === 'sdtContent' && p.parentElement?.parentElement?.parentElement?.localName === 'body');
}
export function isClearPara(p) {
    // (only the paragraph written for it, in the body, before a paragraph: any other is the file's own and stays)
    const next = p.nextElementSibling;
    if (!inBody(p) || next?.localName !== 'p')
        return false;
    const at = (e, n) => Array.from(e.attributes).find((x) => x.localName === n)?.value ?? null;
    const kids = Array.from(p.children);
    if (kids.length !== 2 || kids[0].localName !== 'pPr' || kids[1].localName !== 'r')
        return false;
    for (const c of Array.from(kids[0].children)) {
        if (!['keepNext', 'spacing', 'ind', 'jc', 'rPr'].includes(c.localName))
            return false;
        if (c.localName === 'spacing' && (at(c, 'line') !== '20' || at(c, 'lineRule') !== 'exact'))
            return false;
    }
    const rk = Array.from(kids[1].children).filter((k) => k.localName !== 'rPr');
    return rk.length === 1 && rk[0].localName === 'br' && at(rk[0], 'type') === 'textWrapping' && at(rk[0], 'clear') === 'all';
}
/** Is a framePr's w:dropCap a drop cap (ST_DropCap: none, drop, margin)? */
const isDropCap = (v) => v === 'drop' || v === 'margin';
/**
 * A text frame (w:framePr) read as a frame of paragraphs (ParaStyle.frame): one of a set width at
 * the left, center or right of the margins, its top at its paragraph, with the text round it or
 * above and below it. Others (drop caps, frames placed on the page or at a set place, of a set
 * height) are kept as Word had them (undefined).
 */
export function frameOf(fr, a) {
    if (!fr)
        return undefined;
    // (only the properties written for one: any other is the file's own frame)
    // (and w:dropCap="none", which is no drop cap: ST_DropCap, 17.18.20)
    if (!Array.from(fr.attributes).every((x) => x.name.startsWith('xmlns') || FRAME_ATTRS.has(x.localName) || (x.localName === 'dropCap' && x.value === 'none')))
        return undefined;
    const w = parseFloat(a('w') ?? ''), wrap = a('wrap'), align = a('xAlign'), y = a('y');
    if (!(w > 0) || isDropCap(a('dropCap')) || a('h') || a('yAlign') || (y && parseFloat(y) !== 0) || a('x'))
        return undefined;
    if (a('vAnchor') !== 'text' || a('hAnchor') !== 'margin')
        return undefined;
    if (wrap !== 'around' && wrap !== 'notBeside')
        return undefined;
    if (align !== 'left' && align !== 'center' && align !== 'right')
        return undefined;
    const gap = parseFloat(a('hSpace') ?? '0');
    return { w: w / 20, align, wrap: wrap === 'around' ? 'square' : 'topBottom', gap: Number.isFinite(gap) ? gap / 20 : 0 };
}
/** A shape's gradient fill as written (kept to write back) and its first colour (shown here), where it is one a shape here can keep. */
function gradOf(el) {
    if (!el)
        return null;
    const xml = elementXml(el).replace(/ xmlns:a="[^"]*"/g, '');
    if (!gradientOk(xml))
        return null;
    const fill = gradFirst(xml);
    return { xml, ...(fill ? { fill } : {}) };
}
/** The names this program gives drawings in Word (wp:docPr name): its structures', charts', pictures', shapes', text boxes' and groups'. */
const GIVEN_KINDS = [DRAWING_NAME, CHART_NAME, 'Picture', 'Shape', 'Text Box', 'TextBox', 'Group'];
/** A name Word or Chemweave gives a drawing by itself: one of GIVEN_KINDS, a space and a number. */
const givenName = (s) => { const sp = s.lastIndexOf(' '); return sp > 0 && /^\d+$/.test(s.slice(sp + 1)) && GIVEN_KINDS.includes(s.slice(0, sp)); };
/**
 * A run's piece of text as a character: its text, a tab, a line break, and the hyphens Word writes
 * as elements of their own (w:noBreakHyphen, w:softHyphen), as this program writes them.
 */
function runChar(e) {
    switch (e.localName) {
        case 't': return e.textContent ?? '';
        case 'tab': return '\t';
        case 'br': return '\n';
        case 'noBreakHyphen': return '\u2011';
        case 'softHyphen': return '\u00ad';
        default: return '';
    }
}
/** Is a character style (a run's cstyle) used anywhere in this (runs, comments, headers, objects' text)? */
function hasCharStyle(v, id, seen = new WeakSet()) {
    if (!v || typeof v !== 'object' || seen.has(v))
        return false;
    seen.add(v);
    if (Array.isArray(v))
        return v.some((x) => hasCharStyle(x, id, seen));
    if (v.cstyle === id)
        return true;
    for (const x of Object.values(v))
        if (hasCharStyle(x, id, seen))
            return true;
    return false;
}
/** The text of the runs in an element (w:t, and the hyphens Word writes as elements of their own); with `breaks` its tabs and line breaks too (a citation's shown text has none). */
function runsText(el, breaks = false) {
    if (!el)
        return '';
    return Array.from(el.getElementsByTagNameNS('*', '*')).filter((e) => breaks || (e.localName !== 'tab' && e.localName !== 'br')).map(runChar).join('');
}
/** OMML's structures (ECMA-376 Part 1, 22.1.2), as the writer marks them. */
const STRUCTURES = new Set(MATH_STRUCTURES);
/** The elements inside one, in document order (a walk: jsdom's lists of every element are slow to read whole). */
function elementsIn(root) {
    const out = [];
    // (without calling itself: an equation may nest thousands deep)
    for (let e = root.firstElementChild; e;) {
        out.push(e);
        if (e.firstElementChild) {
            e = e.firstElementChild;
            continue;
        }
        while (e && e !== root && !e.nextElementSibling)
            e = e.parentElement;
        e = e && e !== root ? e.nextElementSibling : null;
    }
    return out;
}
/**
 * The structure (a fraction, a root) a tracked change in its properties' m:ctrlPr marks, or null
 * (the change may sit inside the other kind there: inserted, then deleted).
 */
function mathStructureOf(mark) {
    let ctrl = mark.parentNode;
    if (ctrl && (ctrl.localName === 'ins' || ctrl.localName === 'del'))
        ctrl = ctrl.parentNode;
    const pr = ctrl?.localName === 'ctrlPr' ? ctrl.parentNode : null;
    const s = pr?.parentNode;
    return pr && s && STRUCTURES.has(s.localName) && pr.localName === `${s.localName}Pr` ? s : null;
}
/**
 * A paragraph's runs (or several, joined by line breaks) with the subscript or superscript of a
 * formula-style run taken off where formula style puts that text there anyway (Word's runs that a
 * Chemical Formula run was written as, CH₃ as "CH" and a subscript "3"), and kept where it doesn't
 * (an isotope's mass or a charge's number raised by hand): formula style reads across the runs
 * around it (richtext.ts formulaRunParts).
 */
export function ownFormulaPos(runs) {
    if (!runs.some((r) => r.formula && (r.sub || r.sup)))
        return runs;
    // read within the run's own paragraph (from the last run with a line break before it to the next),
    // so many paragraphs of formulas in one cell or text box cost no more than each on its own
    let from = 0;
    return runs.map((r, k) => {
        if (k > 0 && runs[k - 1].text.includes('\n'))
            from = k - 1;
        if (!r.formula || !(r.sub || r.sup))
            return r;
        const want = r.sub ? 'sub' : 'sup';
        let to = k + 1;
        while (to < runs.length && !runs[to].text.includes('\n'))
            to++;
        if (!rt.formulaRunParts(runs.slice(from, to + 1), k - from).every((p) => p.pos === want || !p.text.trim()))
            return r;
        const { sub: _s, sup: _p, ...rest } = r;
        return rest;
    });
}
