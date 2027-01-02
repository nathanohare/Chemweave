// Writing ChemDraw CDXML files.
//
// A drawing opened from a CDXML file is saved by editing that file: objects that did not
// change are left exactly as ChemDraw wrote them (including things this program cannot draw
// yet, such as pictures, reaction schemes and atom-number tags), changed objects are rewritten,
// deleted ones are removed and new ones are added. A new drawing is written from scratch in
// the same form ChemDraw uses, so ChemDraw opens both.

import { ruleHydrogens } from '../chem/hydrogen-count';
import { chartPictureNow } from '../render/chart-box-paint';
import { cdxmlRootAt } from './cdxml-sniff';
import { guidesText } from '../editor/guides';
import { CdxmlSource, PARTIAL, keptKey, Doc, Atom, Bond, Caption, Arrow, Shape, TextRun, Entity, Kind, StepRoles, enhancedText, CHIRAL_FLAGS, fileOrderShown, flagTextSize, isChartFrame, isOxideBond, joinValence, labelChargeOnRing, otherIsMetal, outsideValence, type HighlightStyle, type MorphStep, type TableData } from '../model';
import { arrowRoles, interpretArrow, isStepArrow, isStepArrowAmong, isStep, itemsFor, plainMeasure, rolesOf, schemeItems, type Item } from '../chem/reaction';
import { hasImplicitH, implicitHydrogens, SYMBOLS, valenceOfBonds } from '../chem/elements';
import { labelBridge } from '../chem/diatomic-bridge';
import { givenPairs, headDonations, ionOnMetal, oxyanionOnMetal, signedTextValences } from '../chem/given-pairs';
import { endForFile, insideFits, joinInner, pointNodes, turnedLate, turnedRound, type MarkedLabel } from './label-turn';
import { labelBonds, atomLabelGraph, groupBeyondText, chargedDiatomic, unreadIon, isOwnName, readingBonds, labelSpec, layoutLabel, labelDir, hydronium, labelGraph, readAsWritten, sameMolecule, labelJoinAt, laterAtom, tokenize, isGenericLabel, fileLabelZ, Measure, MiniAtom, MiniGraph, kekulize, labelLook, labelPieces, isCarbonylLabel, CARBONYL_LIGAND } from '../chem/labels';
import { Vec, DEG, arcCenter, norm, sub, Rect, turnedCorners, turnAbout } from '../geom';
import { arrowEllipse, bezPoints, boxOf, elbowRoute, isElbow, shapeTurn, shapeMid, turnsIn, type TurnOf } from '../objects';
import { kids, descendants, wellFormed, withoutDoctype, MAX_OBJECT_ID } from './xml';
import { CD_OBJECTS, type CdObject } from './chemdraw-objects';
import { fitObjectIds, hexText, renameObjectRefs, withoutCdxOnly } from './cdx';
import { CDX_OBJECT } from './chemdraw-names';
import { arialWidth } from '../text-metrics';
import { chemDrawSafeText, toSymbolPieces, isSymbolFont, faceFromStyle } from '../richtext';
import { readMark } from '../chem/label-marks';
import { signIsTheTexts, labelIsotopeAtom, labelMarksGoTo, withLabelCharge } from '../chem/label-own-marks';
import { laterJoinValence, metalEnds } from '../chem/later-joins';
import { arrowStart } from '../chem/label-sides';
import { layoutText, SINGLE } from '../text/layout';
import { asHybrid, hybridAtomTag, hybridBondTag, hybridFileCharge } from '../chem/hybrid';
import { runsForChemDraw, TEXT_TAG } from '../text/chemdraw-text';
import { ATTACH_TAG, CHEM_TAG, IGNORE_TAG, RESULTS_TAG, attachTag } from '../editor/attached';
import { chargeBeside, oneCharge } from '../label-charge';
import { chargeAsUsual, severalAtoms } from '../chem/typed-charge';
import { aloneGraph, captionSpecies, ionOfOneMass, isListedCation, isLoneCompound, loneIonAsFiled, readSpecies, contactAtom, takesContact } from '../chem/species';
import { mayHaveShapedRing } from '../chem/ring-views';
import { onContactsOnly, atomStereoText, bareLabel, bondStereoText, fileStereoText, StereoPlacer, PlacedLabel, wedgeEnd } from '../chem/stereo';
import { flagOwners } from '../chem/chiral-flag';
import { dataUrl, fromDataUrl, rasterPng } from '../render/images';
import { itemsToEmf } from '../render/emf';
import { crystalItems } from '../design/xray';
import { TORSION_NAMED, BOND_LOOK_TAG, RING_TAG, PAGE_TAG, GUIDES_TAG, ARROW_TEXT_TAG, MAP_LOOK_TAG, ANSWERS_TAG, TEXT_IGNORED_TAG, WARNINGS_OFF_TAG, IGNORED_TAG, KEKULE_TAG, HYBRID_TAG, ALT_TAG, FOCAL_TAG, TURNED_TAG, ENDS_TAG, ECOUNT_TAG, CHART_TAG, MATH_TAG, PLATE_TAG, PICTURE_FX_TAG, PICTURE_TAG, PICTURE_TAG_FIELDS, pictureSeen, KEPT_PICTURE_TAG, PICTURE_DATA, OWN_PICTURE, OWN_CROP, CIRCLE_TAG, FILL_TAG, FRAME_TAG, ORBITAL_TAG, INSIDE_TAG, STEP_TAG, MAX_STEP_ARROWS, GROUP_TAG, GEO_TAG, MORPH_TAG, TURN_MORPH_TAG, MAP_TAG, OWN_NUMBER_TAG, PIECE_TAG, FRAME_DATA, frameTexts, BRACKET_PAIR_TAG, PIN_TAG, GLUE_TAG, CURVE_ARROW_TAG, ARROW_LOOK_TAG, DASH_TAG, TURN_TAG, FROM_P_TAG, OLD_ARROW_SIZES, GEO_BOX_ATTR, DOTTED_ATTR, DOTTED_TAG, HIGHLIGHT_TAG, HIGHLIGHT_LOOK_TAG, isOwnFile, SPOKES_TAG, FACE_GUESSED_TAG, SHAPE_WAVY_TAG, STACK_TAG, decodeTags, encodeTags, hoistOwnTags, lowerOwnTags, labelLookOfText, withoutCharge, chargelessSpan, POSITION_ATTRS } from './cdxml';
import { stackItems, usesStacking } from '../editor/stacking';
import { atomDrawn, frameTag } from '../editor/frames';
import { structuresOver, tableContents } from '../editor/table-figs';
import { macPrintInfo, paperOf, SHEETS } from './cdxml-print';
import { pageExtent, pageCount, pageTag } from '../page-grid';
import { isInk } from '../design/ink';
import { geoDef, isCompoundPathId, isPathId, shapeOutline, isPenId, moveSteps, outlineParts, shapeTextArea, turnSteps, type GeoStep } from '../design/geo';
import { FADE, tint } from '../colours';
import { SHEET_EDGES } from '../chem/pi-surface';
import { fillInk, fillShade, mix, shadeAt, ringShadowGroups, ringShadowSize, shadowLook } from '../render/fills';
import { shapeShadow } from '../render/highlight-fx';
import { parseColor } from '../render/vector';
import { layoutTable, cellAlign, isCovered, spanOf, partAt, NOTE_SCALE } from '../table';
import { MORE_TAG, atomMore, bondMore, captionMore, arrowMore, shapeMore, labelSeen, captionAt, textSeen, fragMore, fragPrint, fragParts, type BondZ, type FragDepth, zPrint, type RefKind, type RefOut, type StereoSeen } from './cdxml-more';
import { TABLE_TAG, TABLE_PART_TAG, cellLabelText, cellPageBox, gridOf, isTableGroup, savedBorders, tableMarks, type ReadCell, type TableTag } from './cdxml-table';
import { bondLayer, crossingBondsCached, listedNearMisses } from '../chem/crossing';
import { chargeShown } from '../chem/pins';
import { repeatGroups, repeatCount, repeatLabelPlace, withoutStrays } from '../chem/polymer';
import { circleIn, circledRingsThroughBond, ellipseAxes, ringBonds, ringCircle } from '../chem/aromatic';
import { newmanForFile } from '../design/newman';
import { cleanIgnoredText, cleanTypesOff, ignoredTag, type Ignores } from '../warnings/control';
import { slipsIn } from '../warnings/drawing-texts';
import { bondWidths, cleanAnswers, docMapLook, labelBold, type DocStyle } from '../style';
import { isMapNumber } from '../render/atom-marks';
import { minOf, maxOf, pushAll } from './min-max';
import { MAX_PLACE, nearPlace, placesOf } from './far-places';
import { withoutBook } from '../sheet/chart-box';
import { ROLE_LISTS } from '../chem/gone-atoms';
import { fragSpans, fragAtomsIn } from './kept-refs';
import { staleStereoLabels } from './stale-stereo';
import { deepEqual, sameExcept } from './same-except';

/**
 * The drawing's map-number look as the page tag's JSON: saved when the drawing has a look of its
 * own or shows map numbers, so it opens the same on another computer; null otherwise.
 */
function mapLookText(doc: Doc): string | null {
  if (!doc.style.mapLook && !doc.style.mapBox && ![...doc.atoms.values()].some(isMapNumber)) return null;
  const { look, custom } = docMapLook(doc.style);
  return JSON.stringify(look === 'custom' ? { look, box: custom } : { look });
}

/** Numbers in an attribute such as "12.5 30 0". */
const pts = (v: string | null): number[] => (v ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);


export interface WriteOptions {
  /** Text width in points; by default Arial's own widths, as ChemDraw uses. */
  measure?: Measure;
  /** File name stored in the document. */
  name?: string;
  /**
   * Width of text in any font, for wrapping text boxes (the app measures with the fonts on the
   * computer). By default Arial's widths, whatever the font.
   */
  textMeasure?: (text: string, size: number, family: string, style: string) => number;
  /**
   * For this program's own clipboard: also keep what only it reads (pictures in any format,
   * and how they are cropped). Files keep to what ChemDraw reads.
   */
  own?: boolean;
  /**
   * A picture of a type ChemDraw can't hold (SVG, WebP) as a PNG data URL of about w by h pixels,
   * or null. By default the browser's copy of it (render/images.ts rasterPng).
   */
  raster?: (src: string, w: number, h: number) => string | null;
  /** Given a sentence on the objects from a CDX file that this CDXML leaves out, where there are any. */
  notes?: string[];
  /** The CDXML goes on to CDX: CDX properties kept from a CDX file stay in it (see cdx.ts CDX_KEEP). */
  cdx?: boolean;
  /**
   * The R/S and E/Z labels could not all be worked out in time (off-screen-stereo.ts stereoReady):
   * each label of a part edited since it was last worked out is left out of the file, rather than
   * written as it was before the edit, which may now say the wrong thing. A label typed by hand
   * stays, and so does one from the file on a structure nothing has changed in. The labels to leave out
   * (staleStereoLabels), or true to work them out here. Not given, a copy of a drawing leaves them out where the
   * engine failed on it (StereoInfo.gaveUp), as in a PowerPoint slide, a Word figure, the clipboard or a picture;
   * one whose labels are only still being worked out keeps them.
   */
  staleStereoOut?: boolean | ReadonlySet<string>;
}

const NEW_PROLOG = '<?xml version="1.0" encoding="UTF-8" ?>\n<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >\n';
/** The wedge words earlier versions wrote on a chair's plain bond for other programs (shapeWedgeOff). */
const WEDGE_WORDS = new Set<unknown>(['WedgeBegin', 'WedgeEnd', 'WedgedHashBegin', 'WedgedHashEnd']);
const CAP = 0.716; // Arial cap height / font size

/** ChemDraw writes coordinates with two decimals. */
/** A number to two decimals, or to four where two aren't it. */
const fine = (n: number): string => (Math.abs(Number(f2(n)) - n) < 5e-5 ? f2(n) : n.toFixed(4));
const f2 = (n: number): string => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2);
const pt = (p: Vec): string => `${f2(p.x)} ${f2(p.y)}`;
const pt3 = (p: Vec): string => `${f2(p.x)} ${f2(p.y)} 0`;
const box = (r: Rect): string => `${f2(r.x1)} ${f2(r.y1)} ${f2(r.x2)} ${f2(r.y2)}`;

/**
 * An outline as ChemDraw curves: each point with the Bézier handles either side of it (handle in,
 * point, handle out), so straight edges have their handles on the points.
 */
export function chemDrawCurves(steps: GeoStep[]): { points: Vec[]; closed: boolean }[] {
  type Knot = { cin: Vec; p: Vec; cout: Vec };
  const out: { points: Vec[]; closed: boolean }[] = [];
  let knots: Knot[] = [];
  const finish = (closed: boolean) => {
    if (knots.length > 1) {
      const first = knots[0], last = knots[knots.length - 1];
      // a closed outline ending where it began: one point there, with both handles
      if (closed && Math.hypot(first.p.x - last.p.x, first.p.y - last.p.y) < 1e-6) {
        first.cin = last.cin;
        knots.pop();
      }
      out.push({ points: knots.flatMap((k) => [k.cin, k.p, k.cout]), closed });
    }
    knots = [];
  };
  for (const st of steps) {
    if (st[0] === 'M') {
      finish(false);
      const p = { x: st[1], y: st[2] };
      knots.push({ cin: p, p, cout: p });
    } else if (st[0] === 'L' && knots.length) {
      const p = { x: st[1], y: st[2] };
      knots.push({ cin: p, p, cout: p });
    } else if (st[0] === 'C' && knots.length) {
      knots[knots.length - 1].cout = { x: st[1], y: st[2] };
      knots.push({ cin: { x: st[3], y: st[4] }, p: { x: st[5], y: st[6] }, cout: { x: st[5], y: st[6] } });
    } else if (st[0] === 'Z') finish(true);
  }
  finish(false);
  return out;
}

/**
 * Which step each arrow has its roles from, as the reader (readSteps, cdxml.ts) gives them out: a
 * step's are its first arrow's that has none yet; the other arrows it names have them only when no
 * step in the file is theirs that way. `arrowAt`: the arrow an id is of.
 */
function stepOwners(steps: Element[], arrowAt: (id: string) => Element | null): Map<Element, Element> {
  const own = new Map<Element, Element>(), shared: [Element[], Element][] = [];
  for (const st of steps) {
    const named = new Set((st.getAttribute('ReactionStepArrows') ?? '').split(/\s+/).filter(Boolean).map(arrowAt).filter((e): e is Element => !!e));
    const free = [...named].filter((e) => !own.has(e)).slice(0, MAX_STEP_ARROWS);
    if (!free.length) continue;
    own.set(free[0], st);
    if (free.length > 1) shared.push([free.slice(1), st]);
  }
  for (const [arrows, st] of shared) for (const e of arrows) if (!own.has(e)) own.set(e, st);
  return own;
}


/** Said of a CDXML or CDX file's pictures that ChemDraw shows as gray boxes (fillPicture). */
export const grayBoxNote = (n: number): string => `ChemDraw shows ${n} picture${n === 1 ? ' as a gray box' : 's as gray boxes'}, since it can't hold ${n === 1 ? 'its' : 'their'} kind of picture; Chemweave keeps the original${n === 1 ? '' : 's'}`;

/** How many pictures a CDXML text has as gray boxes, their own data beside them. */
export const grayBoxes = (cdxml: string): number => cdxml.split(`"${KEPT_PICTURE_TAG}"`).length - 1;

export function writeCdxml(doc: Doc, opts: WriteOptions = {}): string {
  const w = new CdxmlWriter(doc, opts);
  const text = w.write();
  // (the CDX properties kept from a CDX file go on to CDX and our own clipboard only)
  const out = opts.cdx || opts.own ? text : withoutCdxOnly(text, opts.notes);
  const boxes = opts.notes ? grayBoxes(out) : 0;
  if (boxes) opts.notes!.push(grayBoxNote(boxes));
  if (w.picturesLost) opts.notes?.push(`${w.picturesLost} picture${w.picturesLost === 1 ? ' is' : 's are'} a gray box in the file, since ${w.picturesLost === 1 ? 'its' : 'their'} data couldn't be read`);
  // (a file saved, not a copy: only that is adopted. A kept element the clean-up took out after it
  // was written, its atoms gone, is not in the file)
  if (!opts.own && !opts.cdx) lastKept.set(doc, { text: out, els: writtenEls(out, w.keptEls), kept: doc.kept });
  return out;
}

/**
 * The ids of the kept elements as written, undefined for one the CDXML text has no longer. The ids
 * are found in the text as XML lets a file write them (an unchanged save in place gives back the
 * file's own text): in either quotes, with or without white space round the = sign.
 */
function writtenEls(text: string, els: (string | null | undefined)[]): (string | null | undefined)[] {
  if (!els.some(Boolean)) return els;
  const ids = new Set<string>();
  for (const m of text.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) ids.add(m[1] ?? m[2]);
  return els.map((id) => (id && !ids.has(id) ? undefined : id));
}

/**
 * For each of Doc.kept, where the last file written for the drawing holds it: its element's id
 * (null when it has none), or undefined when it was left out (its atoms gone). Undefined when
 * `text` is not that file, or Doc.kept has changed since.
 */
export function keptWritten(doc: Doc, text: string): (string | null | undefined)[] | undefined {
  const l = lastKept.get(doc);
  return l && l.text === text && l.kept === doc.kept ? l.els : undefined;
}
const lastKept = new WeakMap<Doc, { text: string; els: (string | null | undefined)[]; kept: Doc['kept'] }>();

/** The tag with a picture's own data, on an element that holds a gray box for it (fillPicture). */
const keptPicture = (e: Element): Element | undefined => kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === KEPT_PICTURE_TAG);

/** Whether `e` is where the CDXML reader keeps a ChemDraw object it doesn't show (Doc.kept): on a page (any of the file's), or in a group on one. */
function keptPlace(e: Element, root: Element): boolean {
  for (let p = e.parentElement; p; p = p.parentElement) {
    if (p.nodeName === 'page' && p.parentElement === root) return true;
    if (p.nodeName !== 'group' && p.nodeName !== 'altgroup') return false;
  }
  return false;
}

/** The attributes of an embedded object that hold a picture Chemweave can show, and all that can hold one. */
const SHOWN_FORMATS = ['PNG', 'JPEG', 'GIF', 'BMP', 'EnhancedMetafile', 'WindowsMetafile', 'CompressedEnhancedMetafile', 'CompressedWindowsMetafile'];
/** A gray box, 16 pixels square, for a picture no PNG can be made of (fillPicture). */
const GRAY_BOX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAAAAAA6mKC9AAAAFUlEQVR42mOYhQYYZj1FAcNdAA0AAFkA020bspkhAAAAAElFTkSuQmCC';
const PICTURE_FORMATS = [...SHOWN_FORMATS, 'TIFF', 'OLEObject', 'MacPICT', 'CompressedOLEObject'];

class CdxmlWriter {
  /** Pictures whose data is of no kind a file can keep (an address, not data): a gray box alone. */
  picturesLost = 0;
  private x!: XMLDocument;
  private root!: Element;
  private page!: Element;
  private all: Element[] = [];
  private prolog = NEW_PROLOG;
  private nextId = 1;
  private colors: string[] = ['#000000', '#ffffff'];
  private colortable!: Element;
  private fonttable!: Element;
  private fontIds = new Map<string, string>();
  /** Each font's name (lower case) by its id: a file can list one name under several. */
  private fontNames = new Map<string, string>();
  private measure: Measure;
  /** Spots for stereo labels and atom numbers (made when first needed). */
  private placerMade: StereoPlacer | null = null;
  /** Fragment element each atom ends up in. */
  private fragOfAtom = new Map<number, Element>();
  /** The fragment each chiral flag goes in, by the flag's id (flagFragment). */
  private flagFrags: Map<number, Element> | null = null;
  /** Each table as written this time (its table, or the group holding its parts). */
  private tableEls = new Map<number, Element>();
  /** The ids a table's cell pages gave their structures before it was written again. */
  private cellFrags = new Map<Element, Element[]>();
  /** The ids of every structure the file had in a table now written again, whatever cell each is in now. */
  private cellFragIds = new Set<string>();
  /** The element written for each bond. */
  private bondEls = new Map<number, Element>();
  /** Neighbours of each atom as read from the file. */
  private origNeighbors = new Map<number, Set<number>>();
  /** Atoms found unchanged since the file was read (see untouched). */
  private untouchedAtoms = new Map<number, boolean>();
  private changed = false;
  /** Fused ring fills that cast one shadow (worked out when the first ring fill is saved). */
  private ringShadows?: Map<number, Shape[]>;
  /** Older copies of arrows that ChemDraw keeps for old versions, by the arrow they belong to. */
  private legacy: Map<string, Element[]> | null = null;

  /** The document style as read, when it was changed here since (null otherwise). */
  private oldStyle: Partial<DocStyle> | null = null;
  /** The file's fragment each atom and bond read from it was in ('a' or 'b' and its id), before anything moved. */
  private fileFrag = new Map<string, Element>();

  constructor(private doc: Doc, private opts: WriteOptions) {
    this.measure = opts.measure ?? ((t, s, l) => arialWidth(t, s, !!l?.bold));
  }

  write(): string {
    const doc = this.doc;
    const src = doc.source, stale = this.opts.staleStereoOut ?? doc.stereo?.gaveUp;
    if (stale) this.staleLabels = stale === true ? staleStereoLabels(doc) : stale;
    // (worked out first: opening the file may take an id, for a page the file hasn't got; review F540)
    let maxId = src?.maxId ?? 0;
    for (const m of [doc.atoms, doc.bonds, doc.captions, doc.arrows, doc.shapes] as Map<number, Entity>[]) for (const id of m.keys()) if (id > maxId) maxId = id;
    this.nextId = maxId + 1;
    if (src) this.openSource();
    else this.newDocument();

    if (src) {
      this.oldStyle = this.styleBefore();
      for (const [key, o] of src.ord) {
        const f = key[0] === 'a' || key[0] === 'b' ? this.all[o]?.parentElement : null;
        if (f?.nodeName === 'fragment') this.fileFrag.set(key, f);
      }
      this.keepLineSizes();
      for (const b of src.orig.values()) {
        if (!('a1' in b)) continue;
        const bond = b as Bond;
        for (const [p, q] of [[bond.a1, bond.a2], [bond.a2, bond.a1]]) {
          let s = this.origNeighbors.get(p);
          if (!s) this.origNeighbors.set(p, (s = new Set()));
          s.add(q);
        }
      }
      this.removeDeleted();
    }
    this.writeStructures();
    this.writeCrossings();
    for (const c of doc.captions.values()) this.writeCaption(c);
    for (const r of doc.arrows.values()) this.writeArrow(r);
    for (const s of doc.shapes.values()) this.writeShape(s);
    this.writeRingCircles();
    this.raiseSymbols();
    this.writeRepeatGroups();
    // (saved in place, the file's own are where they were: only those added since, a paste's, are written)
    this.writeKept(src ? src.kept ?? doc.kept.map(keptKey) : [], src?.keptEls);
    this.writeSteps();
    this.writeGroups();
    this.writePieces();
    // (structures go into their table cells first, so the page's order is worked out without them)
    this.raiseTableFigures();
    if (this.writeStack()) this.changed = true;
    // (after the drawing order, so a bond's place among crossing bonds is checked against the Z it is saved with)
    this.writeMore();
    if (src && this.writeDocStyle()) this.changed = true;
    if (src) this.cleanUp();

    // the file name stored inside; an untouched file is not rewritten just for a rename
    if (this.opts.name !== undefined && (this.changed || !src) && this.root.getAttribute('Name') !== this.opts.name) {
      this.root.setAttribute('Name', this.opts.name);
      this.changed = true;
    }
    const b = doc.bounds();
    // a page set here (File > Page Setup), or grown to hold the drawing, is written to the file's page
    if (src && doc.page && !(this.unchangedSinceRead() && this.samePageAsRead(src)) && this.pageNeeds(b)) this.changed = true;
    // the guides and the arrow-text style, kept for this program in tags ChemDraw passes over (guides are never drawn, exported or printed)
    if (this.writeGuides()) this.changed = true;
    if (src && !this.changed) return src.text;
    if (b) this.root.setAttribute('BoundingBox', box(b));
    if (!src || doc.page) this.sizePage(b);
    // (a drawing whose file had the largest id there can be: the objects added since get free ones in the file)
    if (this.nextId > MAX_OBJECT_ID) {
      const renamed = fitObjectIds(this.root);
      if (renamed.size) {
        this.renameRefs(renamed);
        this.keptEls = this.keptEls.map((id) => (id ? renamed.get(id) ?? id : id));
      }
    }
    // characters XML 1.0 can't hold (from text pasted out of Word or a PDF) would make the file
    // unreadable: Word's line break (U+000B) becomes a line break, half an emoji U+FFFD, and the rest are dropped
    // (our page and step tags on objects ChemDraw keeps them on)
    lowerOwnTags(this.root);
    encodeTags(this.root);
    const out = wellFormed(new XMLSerializer().serializeToString(this.root).replace(/\u000B/g, '\n').replace(/[\u0000-\u0008\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''));
    return this.prolog + out + '\n';
  }

  // ------------------------------------------------------------------ document set-up

  private openSource(): void {
    const src = this.doc.source!, text = src.text;
    const start = cdxmlRootAt(text);
    this.prolog = start > 0 ? text.slice(0, start) : NEW_PROLOG;
    // (the reader's copy holds our tags' values as they are; one parsed here gets the same)
    if (!src.xml) { src.xml = new DOMParser().parseFromString(withoutDoctype(text), 'application/xml'); decodeTags(src.xml.documentElement); hoistOwnTags(src.xml.documentElement); }
    this.x = src.xml.cloneNode(true) as XMLDocument;
    this.root = this.x.documentElement;
    this.all = descendants(this.root);
    this.page = this.child(this.root, 'page') ?? this.root.appendChild(this.el('page', { id: this.id() }));
    this.colortable = this.child(this.root, 'colortable') ?? this.root.insertBefore(this.x.createElement('colortable'), this.root.firstChild);
    for (const c of kids(this.colortable)) this.colors.push(rgbHex(c));
    this.fonttable = this.child(this.root, 'fonttable') ?? this.root.insertBefore(this.x.createElement('fonttable'), this.colortable.nextSibling);
    for (const f of kids(this.fonttable)) {
      const name = (f.getAttribute('name') ?? '').toLowerCase();
      if (!this.fontIds.has(name)) this.fontIds.set(name, f.getAttribute('id') ?? '');
      this.fontNames.set(f.getAttribute('id') ?? '', name);
    }
  }

  /** The document style as it was read, or null when it is still that. */
  private styleBefore(): Partial<DocStyle> | null {
    const read = this.doc.source?.style;
    if (read === undefined || read === JSON.stringify([this.doc.style, this.doc.background])) return null;
    try { return (JSON.parse(read) as [Partial<DocStyle>, string])[0]; } catch { return null; }
  }

  /**
   * Arrowheads, box corners and shadows are saved in hundredths of the line width, the document's where the arrow or
   * box has none of its own. With another document line width, those numbers are written again so they keep their sizes
   * in points, on every arrow, curve and graphic (one changed here is written afresh later).
   */
  private keepLineSizes(): void {
    const was = this.oldStyle, now = this.doc.style;
    if (!was) return;
    const lw = was.lineWidth;
    const k = lw && now.lineWidth > 0 ? lw / now.lineWidth : 1;
    for (const e of this.all) {
      if (e.nodeName !== 'arrow' && e.nodeName !== 'curve' && e.nodeName !== 'graphic') continue;
      const type = e.getAttribute('LineType') ?? '';
      // (an older arrow, kept as a line or arc graphic)
      const old = e.nodeName === 'graphic' && !e.hasAttribute('SupersededBy') && /[A-Z]/.test((e.getAttribute('ArrowType') ?? '').replace('NoHead', ''));
      // (a bold arrow's width and a dashed arrow's or shape's spacing are the document's where it has none, and are kept too)
      if ((e.nodeName === 'arrow' || old) && type.includes('Bold') && !e.hasAttribute('BoldWidth') && was.boldWidth && was.boldWidth !== now.boldWidth) { e.setAttribute('BoldWidth', f2(was.boldWidth)); this.changed = true; }
      // (not one drawn with this program's own dashes, which no document setting changes: ownDashes in cdxml.ts)
      const ownDash = isOwnFile(this.root) || kids(e).some((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === DASH_TAG);
      if (e.nodeName !== 'curve' && type.includes('Dashed') && !ownDash && !e.hasAttribute('HashSpacing') && was.hashSpacing && was.hashSpacing !== now.hashSpacing) { e.setAttribute('HashSpacing', f2(was.hashSpacing)); this.changed = true; }
      if (k === 1) continue;
      const own = e.getAttribute('LineWidth');
      // (one with the width the document had is read as following the document)
      if (own !== null && Number(own) !== lw) continue;
      if (own !== null) { e.removeAttribute('LineWidth'); this.changed = true; }
      const head = (v: string | null) => v !== null && v !== '' && v !== 'None';
      const heads = head(e.getAttribute('ArrowheadHead')) || head(e.getAttribute('ArrowheadTail'));
      const before = this.headSeen(e);
      if (e.nodeName === 'arrow' ? heads : e.nodeName === 'curve' && (Number(e.getAttribute('CurveType')) & 120) !== 0) {
        // (sizes left out are ChemDraw's defaults, of the line width too)
        if (!e.hasAttribute('HeadSize')) e.setAttribute('HeadSize', '1000');
        if (!e.hasAttribute('ArrowheadWidth')) e.setAttribute('ArrowheadWidth', '250');
      }
      if (old) {
        // (its reader's sizes for the kind it is: a retrosynthetic or hollow one's center and shaft are ten line widths)
        const wide = /RetroSynthetic|Hollow/.test(e.getAttribute('ArrowType')!);
        for (const [name, v] of Object.entries({ ...OLD_ARROW_SIZES, ...(wide ? { ArrowheadCenterSize: '1000', ArrowShaftSpacing: '1000' } : {}) })) if (!e.hasAttribute(name)) e.setAttribute(name, v);
      }
      const half = (v: string | null) => !!v?.startsWith('Half');
      const equilibrium = half(e.getAttribute('ArrowheadHead')) && half(e.getAttribute('ArrowheadTail'));
      for (const name of ['HeadSize', 'ArrowheadCenterSize', 'ArrowheadWidth', 'ArrowShaftSpacing', 'CornerRadius', 'ShadowSize']) {
        const v = Number(e.getAttribute(name) ?? NaN);
        // (an equilibrium arrow's two shafts stay three line widths apart)
        if (!Number.isFinite(v) || (name === 'ArrowShaftSpacing' && equilibrium)) continue;
        e.setAttribute(name, String(Math.min(32767, Math.round(v * k)))); // (a CDX file holds them in 16 bits)
        this.changed = true;
      }
      // our tag on a curve says which head was written beside it: still that head
      const tag = kids(e).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === CURVE_ARROW_TAG);
      if (tag) {
        try {
          const look = JSON.parse(tag.getAttribute('Value') ?? '') as { seen?: { head?: unknown } };
          if (look.seen && look.seen.head === before) { look.seen.head = this.headSeen(e); tag.setAttribute('Value', JSON.stringify(look)); }
        } catch { /* a damaged tag is left as it is */ }
      }
    }
  }

  /** A curve's head as its arrow tag notes it (writeCurveArrow). */
  private headSeen(e: Element): string {
    const size = (name: string, def: number) => { const v = Number(e.getAttribute(name) ?? def); return Number.isFinite(v) ? v : def; };
    return `${size('HeadSize', 1000)} ${size('ArrowheadWidth', 250)} ${e.getAttribute('ArrowheadType') ?? 'Solid'}`;
  }

  /** The drawing's line width as its file will have it: a file's own to every decimal, until the style is changed (writeDocStyle). */
  private docLineWidth(): number {
    const st = this.doc.style.lineWidth;
    return parseFloat(this.root.getAttribute('LineWidth') ?? '') === st ? st : Number(f2(st));
  }

  /**
   * A file's own document style (bond length, line widths, label and caption fonts and sizes) and
   * background, where they were changed here since it was read: only the settings that changed are
   * written, so ChemDraw's others stay as they were. True when the file changed.
   */
  private writeDocStyle(): boolean {
    const src = this.doc.source!, st = this.doc.style, bg = this.doc.background;
    if (src.style === undefined || src.style === JSON.stringify([st, bg])) return false;
    let was: [Partial<DocStyle>, string];
    try { was = JSON.parse(src.style) as [Partial<DocStyle>, string]; } catch { return false; }
    const r = this.root;
    let changed = false;
    const put = (k: string, v: string) => { if (r.getAttribute(k) !== v) { r.setAttribute(k, v); changed = true; } };
    const num: [keyof DocStyle, string, (v: number) => string][] = [
      ['bondLength', 'BondLength', f2], ['lineWidth', 'LineWidth', f2], ['boldWidth', 'BoldWidth', f2], ['hashSpacing', 'HashSpacing', f2],
      ['marginWidth', 'MarginWidth', f2], ['bondSpacing', 'BondSpacing', String], ['chainAngle', 'ChainAngle', String],
      ['labelSize', 'LabelSize', String], ['captionSize', 'CaptionSize', String], ['captionFace', 'CaptionFace', String],
    ];
    for (const [k, attr, fmt] of num) if (st[k] !== was[0][k] && typeof st[k] === 'number') put(attr, fmt(st[k] as number));
    if (st.labelFace !== was[0].labelFace) put('LabelFace', String((st.labelFace ?? 0) | 96));
    if (st.labelFont !== was[0].labelFont) put('LabelFont', this.fontId(st.labelFont || 'Arial'));
    if (st.captionFont !== was[0].captionFont) put('CaptionFont', this.fontId(st.captionFont || 'Arial'));
    if (bg !== was[1]) put('bgcolor', String(this.colorIndex(bg, true)));
    return changed;
  }

  private newDocument(): void {
    this.x = new DOMParser().parseFromString('<CDXML/>', 'application/xml');
    this.root = this.x.documentElement;
    const st = this.doc.style;
    const attrs: Record<string, string> = {
      // new files name Chemweave; older versions wrote Chem Illustrator, which the reader still
      // looks for because those files stored charge signs differently
      CreationProgram: 'Chemweave',
      Name: this.opts.name ?? '',
      LabelFont: '3', LabelSize: String(st.labelSize), LabelFace: String((st.labelFace ?? 0) | 96),
      CaptionFont: '3', CaptionSize: String(st.captionSize), CaptionFace: String(st.captionFace),
      HashSpacing: f2(st.hashSpacing), MarginWidth: f2(st.marginWidth), LineWidth: f2(st.lineWidth),
      BoldWidth: f2(st.boldWidth), BondLength: f2(st.bondLength), BondSpacing: String(st.bondSpacing),
      ChainAngle: String(st.chainAngle), LabelJustification: 'Auto', CaptionJustification: 'Left',
      color: '0', bgcolor: '1',
    };
    for (const [k, v] of Object.entries(attrs)) this.root.setAttribute(k, v);
    this.colortable = this.root.appendChild(this.x.createElement('colortable'));
    this.colorIndex('#ffffff', true);
    this.colorIndex('#000000', true);
    this.fonttable = this.root.appendChild(this.x.createElement('fonttable'));
    this.fonttable.appendChild(this.el('font', { id: '3', charset: 'iso-8859-1', name: 'Arial' }));
    this.fontIds.set('arial', '3');
    this.fontNames.set('3', 'arial');
    this.root.setAttribute('LabelFont', this.fontId(st.labelFont || 'Arial'));
    this.root.setAttribute('CaptionFont', this.fontId(st.captionFont || 'Arial'));
    this.page = this.root.appendChild(this.el('page', { id: '' }));
    if (this.doc.background !== '#ffffff') this.root.setAttribute('bgcolor', String(this.colorIndex(this.doc.background, true)));
    this.changed = true;
  }

  /**
   * The page's attributes for the drawing's page (ChemDraw's US Letter page is 540 × 720 pt): its
   * page grid, which grows to hold the drawing (page-grid.ts).
   */
  private pageAttrs(b: Rect | null): Record<string, string> {
    const p = this.doc.page;
    const W = p?.w ?? 540, H = p?.h ?? 720;
    if (p?.poster) {
      // ChemDraw's poster: one sheet of its own size (Width, Height); WidthPages and HeightPages only
      // say how many sheets of paper it prints on (the file's own while the poster is the size it was, else as many of the paper it names as it takes, with half-inch margins; US Letter when it names none)
      const attr = (k: string) => Number(this.page.getAttribute(k)) || 0;
      const box = nums(this.page.getAttribute('BoundingBox'));
      const same = (k: string, i: number, v: number) => Math.abs((attr(k) > 10 ? attr(k) : (box[i + 2] ?? 0) - (box[i] ?? 0)) - v) <= 0.5;
      const kept = same('Width', 0, W) && same('Height', 1, H);
      const own = (k: string) => (kept ? attr(k) : 0);
      const paper = paperOf(this.root.getAttribute('MacPrintInfo')), sheet = paper && paper.w > 144 && paper.h > 144 ? { w: paper.w - 72, h: paper.h - 72 } : { w: 540, h: 720 };
      return {
        BoundingBox: `0 0 ${f2(W)} ${f2(H)}`, Width: f2(W), Height: f2(H), DrawingSpace: 'poster', HeaderPosition: '36', FooterPosition: '36',
        WidthPages: String(own('WidthPages') || Math.max(1, Math.ceil((W - 0.5) / sheet.w))), HeightPages: String(own('HeightPages') || Math.max(1, Math.ceil((H - 0.5) / sheet.h))),
      };
    }
    let wp: number, hp: number;
    if (p) ({ across: wp, down: hp } = pageCount(pageExtent(p, b)));
    else { wp = Math.ceil(((b?.x2 ?? 0) + 36) / W); hp = Math.ceil(((b?.y2 ?? 0) + 36) / H); }
    wp = Math.max(1, wp); hp = Math.max(1, hp);
    return { BoundingBox: `0 0 ${f2(W * wp)} ${f2(H * hp)}`, HeaderPosition: '36', FooterPosition: '36', PrintTrimMarks: 'yes', HeightPages: String(hp), WidthPages: String(wp) };
  }

  /** The guides' tag on the page, matching the drawing's guides; true when it had to change. */
  private writeGuides(): boolean {
    const st = this.doc.style;
    // the drawing style's text over arrows and arrow sizes (ChemDraw's style has no place for them)
    // (and how ID labels and linked text look)
    const own = { size: st.arrowTextSize, arrowRatio: st.arrowTextSizeRatio, captionRatio: st.captionSizeRatio, font: st.arrowTextFont, resultsSize: st.resultsTextSize, resultsFont: st.resultsTextFont, width: st.arrowWidth, head: st.arrowHeadLength, headWidth: st.arrowHeadWidth, scheme: st.scheme, id: st.idLook, tied: st.tiedLook };
    const arrow = Object.values(own).some((v) => v !== undefined && v !== '') ? JSON.stringify(own) : null;
    const a = this.pageTag(GUIDES_TAG, guidesText(this.doc.guides));
    const b = this.pageTag(ARROW_TEXT_TAG, arrow);
    const c = this.pageTag(MAP_LOOK_TAG, mapLookText(this.doc));
    const answers = cleanAnswers(st.pasteAnswers);
    const d = this.pageTag(ANSWERS_TAG, answers ? JSON.stringify(answers) : null);
    const off = cleanTypesOff(st.warningsOff);
    const e = this.pageTag(WARNINGS_OFF_TAG, off ? JSON.stringify(off) : null);
    const slips = slipsIn(this.doc, cleanIgnoredText(st.textIgnored));
    const f = this.pageTag(TEXT_IGNORED_TAG, slips ? JSON.stringify(slips) : null);
    return a || b || c || d || e || f;
  }

  /** Which of an atom's, bond's or text box's warnings are ignored (its element made anew, or changed). */
  private ignoredTag(e: Element, x: Ignores): void {
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === IGNORED_TAG) e.removeChild(c);
    const tag = ignoredTag(x);
    if (tag) e.appendChild(this.el('objecttag', { TagType: 'String', Name: IGNORED_TAG, Value: tag, Visible: 'no' }));
  }

  /** One of this program's tags on the page, set to `want` (or taken away); true when it changed. */
  private pageTag(name: string, want: string | null): boolean {
    const old = kids(this.page).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === name) ?? null;
    if ((old?.getAttribute('Value') ?? null) === want) return false;
    if (old) this.page.removeChild(old);
    if (want) this.page.appendChild(this.el('objecttag', { TagType: 'String', Name: name, Value: want, Visible: 'no' }));
    return true;
  }

  /** The page grid's fixed edges and whether it grows, kept for this program (ChemDraw takes no notice). */
  private pageGridTag(): Element | null {
    return kids(this.page).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === PAGE_TAG) ?? null;
  }

  /** Whether the file's page differs from the drawing's: another paper size, or the drawing has gone past it. */
  private pageNeeds(b: Rect | null): boolean {
    const p = this.doc.page;
    if (!p) return false;
    const bb = nums(this.page.getAttribute('BoundingBox'));
    if (bb.length !== 4 || !bb.every(isFinite)) return true;
    // a poster (or a page that was one): its own size, three ways
    const poster = this.page.getAttribute('DrawingSpace') === 'poster';
    if (!!p.poster !== poster) return true;
    if (p.poster) {
      const near = (k: string, v: number) => Math.abs(Number(this.page.getAttribute(k)) - v) <= 0.5;
      // (a poster never grows: the page grid's tag is not needed to say so)
      return !(near('Width', p.w) && near('Height', p.h) && Math.abs(bb[2] - bb[0] - p.w) <= 0.5 && Math.abs(bb[3] - bb[1] - p.h) <= 0.5);
    }
    const wp = Math.max(1, Number(this.page.getAttribute('WidthPages')) || 1), hp = Math.max(1, Number(this.page.getAttribute('HeightPages')) || 1);
    if (Math.abs((bb[2] - bb[0]) / wp - p.w) > 0.5 || Math.abs((bb[3] - bb[1]) / hp - p.h) > 0.5) return true;
    const want = this.pageAttrs(b);
    if (want.WidthPages !== String(wp) || want.HeightPages !== String(hp)) return true;
    return (this.pageGridTag()?.getAttribute('Value') ?? null) !== pageTag(p);
  }

  /** The page is as the file had it (ChemDraw lets a drawing run past its pages; that alone is no change). */
  private samePageAsRead(src: CdxmlSource): boolean {
    return JSON.stringify(this.doc.page ?? null) === src.page;
  }

  /** Size the page to the drawing's page, grown to hold the drawing. */
  private sizePage(b: Rect | null): void {
    // (the page as the file had it, before it is sized here)
    const bb = nums(this.page.getAttribute('BoundingBox'));
    const wp = Math.max(1, Number(this.page.getAttribute('WidthPages')) || 1), hp = Math.max(1, Number(this.page.getAttribute('HeightPages')) || 1);
    const was = this.doc.source && bb.length === 4 && bb.every(isFinite) ? { w: (bb[2] - bb[0]) / wp, h: (bb[3] - bb[1]) / hp } : null;
    if (!this.page.getAttribute('id')) this.page.setAttribute('id', this.id());
    for (const [k, v] of Object.entries(this.pageAttrs(b))) this.page.setAttribute(k, v);
    // (no longer a poster: paper pages)
    if (!this.doc.page?.poster) for (const k of ['DrawingSpace', 'Width', 'Height']) this.page.removeAttribute(k);
    const old = this.pageGridTag(), tag = this.doc.page && pageTag(this.doc.page);
    if (old && old.getAttribute('Value') !== tag) this.page.removeChild(old);
    if (tag && old?.getAttribute('Value') !== tag) this.page.insertBefore(this.el('objecttag', { TagType: 'String', Name: PAGE_TAG, Value: tag, Visible: 'no' }), this.page.firstChild);
    this.writePaper(was);
  }

  /**
   * The paper as ChemDraw takes it (its print record), with half-inch margins round the page, unless
   * the file's own record already gives this page.
   */
  private writePaper(was: { w: number; h: number } | null): void {
    const p = this.doc.page;
    if (!p) return;
    // a poster prints on sheets of paper: the file's own print record, else US Letter's
    if (p.poster) {
      if (!this.root.hasAttribute('MacPrintInfo')) { this.root.setAttribute('MacPrintInfo', macPrintInfo(612, 792, false)); this.root.setAttribute('PrintMargins', '36 36 36 36'); }
      return;
    }
    const paper = paperOf(this.root.getAttribute('MacPrintInfo'));
    // the file's own print settings stay while its page is the size it was (a scaled page setup
    // has margins and a print record that don't add up to the page, and they are the user's)
    if (was && Math.abs(was.w - p.w) < 0.5 && Math.abs(was.h - p.h) < 0.5 && this.root.hasAttribute('MacPrintInfo')) return;
    const m = nums(this.root.getAttribute('PrintMargins'));
    if (paper && m.length === 4 && m.every(isFinite) && Math.abs(paper.w - m[0] - m[2] - p.w) < 1 && Math.abs(paper.h - m[1] - m[3] - p.h) < 1) return;
    // a named paper at its true size (A4 is not a whole number of points), turned to the page
    const sheet = p.name ? SHEETS[p.name] : undefined;
    const [w, h] = sheet ? (p.w > p.h ? [sheet.h, sheet.w] : [sheet.w, sheet.h]) : [p.w + 72, p.h + 72];
    this.root.setAttribute('MacPrintInfo', macPrintInfo(w, h, p.name === 'a4'));
    this.root.setAttribute('PrintMargins', '36 36 36 36');
  }

  // ------------------------------------------------------------------ small helpers

  private id(): string {
    return String(this.nextId++);
  }

  private el(name: string, attrs: Record<string, string | number | null | undefined> = {}): Element {
    const e = this.x.createElement(name);
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== '') e.setAttribute(k, String(v));
    return e;
  }

  private child(e: Element, name: string): Element | null {
    for (const c of kids(e)) if (c.nodeName === name) return c;
    return null;
  }

  private set(e: Element, name: string, v: string | number | null | undefined): void {
    if (v === null || v === undefined || v === '') e.removeAttribute(name);
    else e.setAttribute(name, String(v));
  }

  /** Whether a setting is "yes" for a node from what holds it (its fragment, page, document; `holder`, the fragment it goes in, for a node not yet placed). */
  private onAbove(n: Element, name: string, holder?: Element): boolean {
    let p = n.parentElement ?? holder ?? null;
    for (; p; p = p.parentElement) {
      const v = p.getAttribute(name);
      if (v === 'yes' || v === 'no') return v === 'yes';
      if (p === this.root) return false;
    }
    for (const e of [this.page, this.root]) {
      const v = e?.getAttribute(name);
      if (v === 'yes' || v === 'no') return v === 'yes';
    }
    return false;
  }

  /** Index in the file's colour list (0 black, 1 white, then the colour table). */
  private colorIndex(hex: string, forceTable = false): number {
    const h = hex.toLowerCase();
    if (!forceTable) {
      if (h === '#000000') return 0;
      if (h === '#ffffff') return 1;
    }
    const i = this.colors.indexOf(h, 2);
    if (i >= 2) return i;
    // six decimals, rounded up, as cdx.ts reads a CDX colour table: ChemDraw's code reads a channel
    // as value x 255 rounded down (CDXMLParser.cpp in Revvity's ChemDraw library), so 0.4980 for 127
    // would come back as 126
    const [r, g, b] = [1, 3, 5].map((k) => String(Math.ceil((parseInt(h.slice(k, k + 2), 16) / 255) * 1e6) / 1e6));
    this.colortable.appendChild(this.el('color', { r, g, b }));
    this.colors.push(h);
    return this.colors.length - 1;
  }

  private colorAttr(hex: string | undefined): string | null {
    return hex && hex.toLowerCase() !== '#000000' ? String(this.colorIndex(hex)) : null;
  }

  private fontId(name = 'Arial'): string {
    const key = name.toLowerCase();
    let id = this.fontIds.get(key);
    if (id) return id;
    let max = 2;
    for (const v of this.fontNames.keys()) max = Math.max(max, Number(v) || 0);
    id = String(max + 1);
    this.fonttable.appendChild(this.el('font', { id, charset: isSymbolFont(name) ? 'Unknown' : 'iso-8859-1', name }));
    this.fontIds.set(key, id);
    this.fontNames.set(id, key);
    return id;
  }

  /** The element an entity was read from, if it is still in the file. */
  private source(kind: Kind, id: number, names: string[]): Element | null {
    const o = this.doc.source?.ord.get(kind + id);
    if (o === undefined) return null;
    const e = this.all[o];
    return e && names.includes(e.nodeName) ? e : null;
  }

  /** Puts `to` in the place of the element an entity was read from, and finds it as that entity's from now on. */
  private replaceSource(kind: Kind, id: number, from: Element, to: Element): void {
    // (what a CDX file had inside it that this program doesn't know goes with it)
    for (const c of kids(from)) if (c.nodeName === CDX_OBJECT) to.appendChild(c);
    from.parentNode?.replaceChild(to, from);
    const o = this.doc.source?.ord.get(kind + id);
    if (o !== undefined && this.all[o] === from) this.all[o] = to;
  }

  /**
   * The element a shape was read from when it was another kind than `name` (a design shape's
   * <group> now written as a curve or ring fill), taken out of the file, so that `to` is found as
   * the shape from now on (review F104). `to` takes its place unless `inPlace` is false.
   */
  private dropOtherSource(kind: Kind, id: number, name: string, to: Element, inPlace = true): void {
    const prev = this.source(kind, id, SHAPE_ELEMENTS);
    if (!prev || prev.nodeName === name) return;
    if (inPlace && prev.parentNode) this.replaceSource(kind, id, prev, to);
    else {
      prev.parentNode?.removeChild(prev);
      const o = this.doc.source?.ord.get(kind + id);
      if (o !== undefined && this.all[o] === prev) this.all[o] = to;
    }
    this.changed = true;
  }

  /**
   * Nothing drawn has changed since the file was read: every entity is still the one read, and
   * none has gone. What ChemDraw said then (its layers, its crossing lists, its page) still holds,
   * even where this program would work out something else.
   */
  private unchangedSinceRead(): boolean {
    const src = this.doc.source;
    if (!src?.loaded) return false;
    let n = 0;
    for (const m of [this.doc.atoms, this.doc.bonds, this.doc.captions, this.doc.arrows, this.doc.shapes] as Map<number, Entity>[]) {
      for (const e of m.values()) { if (!src.loaded.has(e)) return false; n++; }
    }
    return n === src.orig.size;
  }

  private orig<T extends Entity>(kind: Kind, id: number): T | null {
    return (this.doc.source?.orig.get(kind + id) as T) ?? null;
  }

  private nodeId(atomId: number): string {
    const e = this.source('a', atomId, ['n']);
    if (!e) return String(atomId);
    // (an atom the file gives no id gets one, which a bond or group naming it can be read by)
    if (!e.getAttribute('id')) e.setAttribute('id', String(this.id()));
    return e.getAttribute('id')!;
  }

  // ------------------------------------------------------------------ deletions

  private removeDeleted(): void {
    const doc = this.doc;
    const maps: Record<Kind, Map<number, Entity>> = { a: doc.atoms, b: doc.bonds, c: doc.captions, r: doc.arrows, s: doc.shapes, y: new Map() };
    for (const [key, o] of doc.source!.ord) {
      const kind = key[0] as Kind;
      if (maps[kind].has(Number(key.slice(1)))) continue;
      const e = this.all[o];
      if (!e?.parentNode) continue;
      if (kind === 'r') this.removeLegacyArrow(e);
      // a text read from a lone label (cdxml.ts readFragment's asText) goes with its node: a bare node
      // left behind would read back as methane (its fragment goes in cleanUp, unless it still holds
      // something drawn, such as the text's circled charge)
      const host = kind === 'c' && e.parentNode.nodeName === 'n' ? e.parentNode as Element : null;
      (host ?? e).parentNode!.removeChild(host ?? e);
      this.changed = true;
    }
  }

  /**
   * ChemDraw keeps an older copy of each arrow (a line or arc graphic) for old versions, and
   * reaction schemes refer to that copy, so it is kept in step with the arrow.
   */
  private legacyOf(arrow: Element): Element[] {
    const id = arrow.getAttribute('id');
    if (!id) return [];
    if (!this.legacy) {
      this.legacy = new Map();
      for (const g of this.all) {
        const by = g.nodeName === 'graphic' ? g.getAttribute('SupersededBy') : null;
        if (by) this.legacy.set(by, [...(this.legacy.get(by) ?? []), g]);
      }
    }
    return this.legacy.get(id) ?? [];
  }

  private removeLegacyArrow(arrow: Element): void {
    for (const g of this.legacyOf(arrow)) g.parentNode?.removeChild(g);
  }

  /** Lines are stored head then tail; arcs head then centre. */
  private updateLegacyArrow(arrow: Element, r: Arrow): void {
    for (const g of this.legacyOf(arrow)) {
      if (g.getAttribute('GraphicType') === 'Arc' && r.sweep) g.setAttribute('BoundingBox', `${pt(r.head)} ${pt(arcCenter(r.tail, r.head, r.sweep).center)}`);
      else {
        // an arc made straight: its older copy becomes a line too (CDX spec, Graphic: a Line's
        // box is its two ends; AngularSize is only an Arc's; review F541)
        if (g.getAttribute('GraphicType') === 'Arc') { g.setAttribute('GraphicType', 'Line'); g.removeAttribute('AngularSize'); }
        g.setAttribute('BoundingBox', `${pt(r.head)} ${pt(r.tail)}`);
      }
    }
  }

  // ------------------------------------------------------------------ structures

  private writeStructures(): void {
    const doc = this.doc;
    const comps = doc.fragments().sort((a, b) => b.size - a.size);
    const claimed = new Set<Element>();
    for (const comp of comps) {
      // Reuse the file's fragment that holds most of this structure; split-off parts get new ones.
      const counts = new Map<Element, number>();
      for (const id of comp) {
        const f = this.source('a', id, ['n'])?.parentElement;
        if (f && f.nodeName === 'fragment') counts.set(f, (counts.get(f) ?? 0) + 1);
      }
      let target: Element | null = null, best = 0, near: Element | null = null;
      // a piece that was already apart from the rest of its fragment in the file (ChemDraw keeps
      // separate pieces, even a lone atom, in one fragment) stays in that fragment, leaving it free
      // for a piece split off here
      const apart = counts.size === 1 && this.wasApart(comp);
      for (const [f, n] of counts) {
        near = near ?? f;
        if (apart) target = f;
        else if (!claimed.has(f) && n > best) { target = f; best = n; }
      }
      if (!target) {
        target = this.el('fragment', { id: this.id() });
        if (near?.parentNode) near.parentNode.insertBefore(target, near.nextSibling);
        else this.page.appendChild(target);
        this.changed = true;
      }
      if (!apart) claimed.add(target);
      for (const id of comp) this.fragOfAtom.set(id, target);
    }
    const touched = new Set<Element>();
    for (const a of doc.atoms.values()) if (this.writeAtom(a)) touched.add(this.fragOfAtom.get(a.id)!);
    for (const b of doc.bonds.values()) if (this.writeBond(b)) touched.add(this.fragOfAtom.get(b.a1)!);
    this.settleWidths();
    this.settleCarbons();
    for (const f of touched) this.fitFragment(f);
  }

  /**
   * Whether an unlabeled carbon shows its C can come from the fragment, page or document, for a carbon that ends a
   * chain or one that doesn't: on one whose fragment or neighbors changed, it is written on the atom as it is here.
   */
  private settleCarbons(): void {
    if (!this.doc.source) return;
    for (const a of this.doc.atoms.values()) {
      if (a.z !== 6 || a.label !== null) continue;
      const n = this.source('a', a.id, ['n']), was = this.fileFrag.get(`a${a.id}`), now = this.fragOfAtom.get(a.id);
      if (!n || !was || (was === now && this.doc.degree(a.id) === (this.origNeighbors.get(a.id)?.size ?? 0))) continue;
      if (!a.showCarbon && !CARBON_ATTRS.some((k) => n.hasAttribute(k) || this.onAbove(n, k))) continue;
      for (const k of CARBON_ATTRS) this.set(n, k, a.showCarbon ? 'yes' : this.onAbove(n, k) ? 'no' : null);
      this.changed = true;
    }
  }

  /**
   * The widths and spacings a file keeps on a structure's fragment, for the bonds and atoms that have none of their
   * own: where one of them no longer has the fragment's (restyled, moved to or from another structure, new), or the
   * document's changed, they are written on each bond and atom as it has them, and taken off the fragment.
   */
  private settleWidths(): void {
    const { doc, oldStyle: was } = this;
    if (!doc.source) return;
    const restyled = !!was && (['lineWidth', 'boldWidth', 'hashSpacing', 'marginWidth', 'bondLength', 'bondSpacing'] as const).some((k) => was[k] !== doc.style[k]);
    const has = (f: Element | undefined) => !!f && WIDTH_ATTRS.some((k) => f.hasAttribute(k));
    const frags = new Set<Element>([...this.fileFrag.values(), ...this.fragOfAtom.values()].filter(has));
    if (!frags.size && !restyled) return;
    const settle = new Set<Element>(restyled ? frags : []);
    const check = (key: string, now: Element | undefined, same: boolean) => {
      const from = this.fileFrag.get(key);
      if (from === now && same) return;
      for (const f of [from, now]) if (f && frags.has(f)) settle.add(f);
    };
    if (!restyled) {
      for (const a of doc.atoms.values()) check(`a${a.id}`, this.fragOfAtom.get(a.id), a.marginWidth === this.orig<Atom>('a', a.id)?.marginWidth);
      for (const b of doc.bonds.values()) {
        const o = this.orig<Bond>('b', b.id);
        check(`b${b.id}`, this.fragOfAtom.get(b.a1), !!o && OWN_WIDTHS.every((k) => b[k] === o[k]));
      }
      if (!settle.size) return;
    }
    const inOne = (key: string, now: Element | undefined) => { const from = this.fileFrag.get(key); return (!!from && settle.has(from)) || (!!now && settle.has(now)); };
    for (const a of doc.atoms.values()) {
      const n = this.source('a', a.id, ['n']);
      if (!n || !(inOne(`a${a.id}`, this.fragOfAtom.get(a.id)) || (restyled && n.hasAttribute('MarginWidth')))) continue;
      this.set(n, 'MarginWidth', a.marginWidth !== undefined ? f2(a.marginWidth) : null);
    }
    for (const b of doc.bonds.values()) {
      const e = this.bondEls.get(b.id);
      if (e && (inOne(`b${b.id}`, this.fragOfAtom.get(b.a1)) || (restyled && has(e)))) this.bondWidthAttrs(e, b);
    }
    for (const f of settle) for (const k of WIDTH_ATTRS) f.removeAttribute(k);
    this.changed = true;
  }

  /** True when every atom of a structure was read from the file with the same neighbours it has, none outside it. */
  private wasApart(comp: Set<number>): boolean {
    for (const id of comp) {
      if (!this.orig<Atom>('a', id)) return false;
      const was = this.origNeighbors.get(id) ?? new Set<number>();
      const now = this.doc.neighbors(id).map((n) => n.id);
      if (now.length !== was.size || now.some((n) => !was.has(n))) return false;
    }
    return true;
  }

  private neighborsMovedApart(a: Atom): boolean {
    const o = this.orig<Atom>('a', a.id)!;
    const dx = a.x - o.x, dy = a.y - o.y;
    for (const n of this.doc.neighbors(a.id)) {
      const on = this.orig<Atom>('a', n.id);
      if (!on || Math.abs(n.x - on.x - dx) > 1e-6 || Math.abs(n.y - on.y - dy) > 1e-6) return true;
    }
    return false;
  }

  /**
   * An atom that is as it was read, with the same bonds to the same atoms, none of them changed
   * either: its element needs nothing (most of a big drawing, when saved after a small edit).
   */
  private untouched(a: Atom): boolean {
    let u = this.untouchedAtoms.get(a.id);
    if (u !== undefined) return u;
    u = this.ownUntouched(a) && !this.centresChanged(a);
    this.untouchedAtoms.set(a.id, u);
    return u;
  }

  /** untouched without the η-bonded centres: the atom, its bonds and their atoms as read. */
  private ownUntouched(a: Atom): boolean {
    const loaded = this.doc.source?.loaded;
    const adj = this.doc.adj.get(a.id) ?? [];
    let u = !!loaded?.has(a) && adj.length === (this.origNeighbors.get(a.id)?.size ?? 0);
    for (let i = 0; u && i < adj.length; i++) {
      const b = this.doc.bonds.get(adj[i])!;
      u = loaded!.has(b) && loaded!.has(this.doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!);
    }
    return u;
  }

  /** The η-bonded centres (Atom.multi, and the ring of a variable attachment, Atom.ringOf) each atom was one of, as read from the file. */
  private origCentres: Map<number, Set<number>> | null = null;

  /**
   * Is the atom one of other η-bonded centres than when read, or is one of them, or another atom
   * of their chains and rings, changed (a hapto bond added to or taken off a chain or ring, a bond
   * or charge on the chain's other end)? Its hydrogens can change with them, as an η³
   * carboxylate's O shows O, not OH (Doc.valenceSum), though its own bonds are the same.
   * (The centres as Doc.linkCentre lists them, multi and ringOf; each checked by its own atom and
   * bonds only, so a centre that lists itself in a file can't loop.)
   */
  private centresChanged(a: Atom): boolean {
    if (!this.origCentres) {
      this.origCentres = new Map();
      for (const [k, e] of this.doc.source?.orig ?? []) {
        const c = e as Atom;
        if (k[0] !== 'a' || !c.multi) continue;
        for (const m of new Set([...c.multi, ...(c.ringOf ?? [])])) { let s = this.origCentres.get(m); if (!s) this.origCentres.set(m, (s = new Set())); s.add(c.id); }
      }
    }
    const was = this.origCentres.get(a.id), now = this.doc.centresOf.get(a.id) ?? [];
    if ((was?.size ?? 0) !== now.length) return true;
    return now.some((c) => {
      const ca = this.doc.atoms.get(c);
      if (!was!.has(c) || !ca || !this.ownUntouched(ca)) return true;
      return (ca.multi ?? []).some((m) => { const ma = this.doc.atoms.get(m); return m !== a.id && m !== c && (!ma || !this.ownUntouched(ma)); });
    });
  }

  private connectivityChanged(a: Atom): boolean {
    if (this.centresChanged(a)) return true;
    const was = this.origNeighbors.get(a.id) ?? new Set<number>();
    const now = this.doc.neighbors(a.id);
    if (now.length !== was.size) return true;
    for (const n of now) if (!was.has(n.id)) return true;
    for (const bid of this.doc.adj.get(a.id) ?? []) {
      const ob = this.orig<Bond>('b', bid);
      // a bond that is new, or of another order, changes the hydrogens the label shows; so does one
      // made dative, hydrogen, ionic or partial, or back (it takes none of the atom's valence)
      const b = this.doc.bonds.get(bid);
      if (!ob || !b || ob.order !== b.order || outsideValence(ob) !== outsideValence(b)) return true;
    }
    return false;
  }

  /**
   * Each structure's first bond and first graphic, which its atoms are written before: looked up once.
   * (All the atoms are written before any bond, and writing them adds or moves only atoms.)
   */
  private firstAfterAtoms = new Map<Element, { b?: Element; graphic?: Element }>();
  private afterAtoms(target: Element): { b?: Element; graphic?: Element } {
    let at = this.firstAfterAtoms.get(target);
    if (!at) {
      const all = kids(target);
      this.firstAfterAtoms.set(target, at = { b: all.find((e) => e.nodeName === 'b'), graphic: all.find((e) => e.nodeName === 'graphic') });
    }
    return at;
  }

  /** Returns true when the atom's element was written or changed. */
  private writeAtom(a: Atom): boolean {
    const target = this.fragOfAtom.get(a.id)!;
    const e = this.source('a', a.id, ['n']);
    const o = this.orig<Atom>('a', a.id);
    if (!e || !o) {
      const n = this.buildNode(a, target);
      const at = this.afterAtoms(target);
      target.insertBefore(n, at.b ?? at.graphic ?? null);
      this.changed = true;
      return true;
    }
    let wrote = false;
    if (e.parentElement !== target) {
      target.insertBefore(e, this.afterAtoms(target).b ?? null);
      wrote = true;
    }
    if (this.untouched(a) && !a.showStereo && !a.stereoLabel && !this.staleLabels.has('a' + a.id)) {
      if (this.restyleLabel(e, a)) wrote = true;
      if (wrote) this.changed = true;
      return wrote;
    }
    const conn = this.connectivityChanged(a);
    const others = !sameExcept(a, o, ['x', 'y']);
    if (!others && !conn && !this.neighborsMovedApart(a)) {
      if (a.x !== o.x || a.y !== o.y) { shift(e, a.x - o.x, a.y - o.y); wrote = true; }
      // the label of an atom that didn't change can still change with its neighbours
      if (!a.attach && !a.multi && this.atomStereo(e, a, false)) wrote = true;
    } else {
      this.patchNode(e, a, o);
      wrote = true;
    }
    // (a label with nothing moved or changed at it stays as the file has it)
    if (!this.untouched(a)) { if (this.joinLabel(e, a) || this.joinAfresh(e, a)) wrote = true; if (this.directionTag(e, a)) wrote = true; }
    if (this.restyleLabel(e, a)) wrote = true;
    if (wrote) this.changed = true;
    return wrote;
  }

  /**
   * A label the file has, in the document's label size, font and bold where those were changed here and the
   * label has none of its own: its runs are changed where they are, as the file keeps a size and font on each.
   */
  private restyleLabel(n: Element, a: Atom): boolean {
    const was = this.oldStyle, now = this.doc.style;
    const t = this.child(n, 't');
    if (!was || !t || a.multi || a.attach) return false;
    const oldFont = (was.labelFont || 'Arial').toLowerCase(), newFont = now.labelFont || 'Arial';
    const sized = was.labelSize !== now.labelSize, fonted = oldFont !== newFont.toLowerCase(), bolded = ((was.labelFace ?? 0) & 1) !== ((now.labelFace ?? 0) & 1);
    if (!sized && !fonted && !bolded) return false;
    const runs = kids(t).filter((c) => c.nodeName === 's');
    let done = false;
    const put = (e: Element, k: string, v: string) => { if (e.getAttribute(k) !== v) { e.setAttribute(k, v); done = true; } };
    const first = Number(runs[0]?.getAttribute('size') ?? NaN), size = now.labelSize * (a.s ?? 1);
    if (sized && first > 0 && Math.abs(first - size) > 0.005) {
      for (const r of runs) { const v = Number(r.getAttribute('size') ?? NaN); if (v > 0) put(r, 'size', String(+((v * size) / first).toFixed(2))); }
      if (n.hasAttribute('LabelSize')) put(n, 'LabelSize', f2(size));
    }
    if (fonted && !a.font?.trim()) {
      const old = (id: string | null) => id !== null && this.fontNames.get(id) === oldFont;
      for (const r of runs) if (old(r.getAttribute('font'))) put(r, 'font', this.fontId(newFont));
      if (old(n.getAttribute('LabelFont'))) put(n, 'LabelFont', this.fontId(newFont));
    }
    if (bolded && a.face === undefined) {
      const bold = labelBold(now, a), all = runs.every((r) => Number(r.getAttribute('face') ?? 0) & 1);
      // (with only some of it bold, that is the label's own look and stays)
      if (bold || all) for (const e of n.hasAttribute('LabelFace') ? [n, ...runs] : runs) {
        const k = e === n ? 'LabelFace' : 'face', f = Number(e.getAttribute(k) ?? 0) || 0;
        put(e, k, String(bold ? f | 1 : f & ~1));
      }
    }
    if (done) {
      if (!this.turnLabel(n, t, a)) this.placeLabel(t, a);
      // (its group's tag names the text it goes with)
      else if (a.group) this.atomGroup(n, a);
      // (and its text can now be written turned, which the file is to say, with the atoms inside joined as it reads)
      this.joinLabel(n, a);
      this.directionTag(n, a);
    }
    return done;
  }

  /** A wedge an earlier version wrote for a chair's shape was taken off (shapeWedgeOff). */
  private shapeWedgesOff = false;
  /** A stereo label was written anew. */
  private labelsAnew = false;

  private writeBond(b: Bond): boolean {
    const target = this.fragOfAtom.get(b.a1)!;
    const e = this.source('b', b.id, ['b']);
    const o = this.orig<Bond>('b', b.id);
    if (!e || !o) {
      const n = this.buildBond(b);
      this.endsTag(n, b);
      this.bondEls.set(b.id, n);
      target.appendChild(n);
      this.changed = true;
      return true;
    }
    this.bondEls.set(b.id, e);
    let wrote = false;
    if (e.parentElement !== target) { target.appendChild(e); wrote = true; }
    if (this.doc.source?.loaded?.has(b) && !b.showStereo && !b.stereoLabel && !this.staleLabels.has('b' + b.id) && this.untouched(this.doc.atoms.get(b.a1)!) && this.untouched(this.doc.atoms.get(b.a2)!)) {
      // (a chair saved by a version that gave it wedges)
      if (this.shapeWedgeOff(e, b)) wrote = true;
      if (wrote) this.changed = true;
      return wrote;
    }
    if (!sameExcept(b, o, ['beginEnd', 'endEnd'])) {
      this.patchBond(e, b, o);
      this.shapeWedgeOff(e, b);
      wrote = true;
    } else if (this.shapeWedgeOff(e, b)) wrote = true;
    if (sameExcept(b, o, ['beginEnd', 'endEnd'])) {
      const p = this.doc.atoms.get(b.a1)!, q = this.doc.atoms.get(b.a2)!;
      if ((this.connectivityChanged(p) || this.connectivityChanged(q)) && e.hasAttribute('BondCircularOrdering')) {
        e.removeAttribute('BondCircularOrdering');
        wrote = true;
      }
      if (this.bondStereo(e, b, false)) wrote = true;
      // (a label retyped: the character the bond met may be gone)
      if (this.bondAttach(e, b, e.getAttribute('B'))) wrote = true;
    }
    if (this.endsTag(e, b)) wrote = true;
    if (wrote) this.changed = true;
    return wrote;
  }

  /** Keep a fragment's box around its atoms after edits. */
  private fitFragment(f: Element): void {
    if (!f.parentNode) return;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const n of kids(f)) {
      if (n.nodeName !== 'n') continue;
      const [x, y] = nums(n.getAttribute('p'));
      const t = this.child(n, 't');
      const bb = t ? nums(t.getAttribute('BoundingBox')) : [];
      const pts = bb.length === 4 ? [[x, y], [bb[0], bb[1]], [bb[2], bb[3]]] : [[x, y]];
      for (const [px, py] of pts) { x1 = Math.min(x1, px); y1 = Math.min(y1, py); x2 = Math.max(x2, px); y2 = Math.max(y2, py); }
    }
    if (x1 === Infinity) return; // no atoms left; cleanUp drops it unless it still holds a symbol
    f.setAttribute('BoundingBox', box({ x1, y1, x2, y2 }));
  }

  private buildNode(a: Atom, holder?: Element): Element {
    if (a.multi) {
      const n = this.el('n', { id: a.id, p: pt(a), NodeType: a.variable ? 'VariableAttachment' : 'MultiAttachment', Attachments: this.attachments(a) });
      this.kekuleTag(n, a);
      this.ringTag(n, a);
      return n;
    }
    if (a.attach) return this.el('n', { id: a.id, p: pt(a), NodeType: 'ExternalConnectionPoint', ExternalConnectionType: a.attach === 'Unspecified' ? null : a.attach, ExternalConnectionNum: a.attachNum ?? null, color: this.colorAttr(a.color) });
    const n = this.el('n', { id: a.id, p: pt(a) });
    this.nodeCore(n, a, holder);
    this.nodeLabel(n, a, true);
    this.keepCharge(n, a);
    this.atomStereo(n, a, true);
    this.atomNumber(n, a);
    this.atomGroup(n, a);
    this.atomEnhanced(n, a);
    return n;
  }

  /** Enhanced stereo: ChemDraw's EnhancedStereoType and group number, and a tag with the label as shown (abs, &1, or1). */
  private atomEnhanced(n: Element, a: Atom): void {
    const e = a.enhStereo;
    this.set(n, 'EnhancedStereoType', e ? (e.type === 'abs' ? 'Absolute' : e.type === 'and' ? 'And' : 'Or') : null);
    this.set(n, 'EnhancedStereoGroupNum', e && e.type !== 'abs' ? e.group ?? 1 : null);
    const old = kids(n).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === 'enhancedstereo');
    if (old) n.removeChild(old);
    if (!e) return;
    const text = enhancedText(e);
    const p = this.placer.enhanced(a, text);
    const tag = this.el('objecttag', { TagType: 'Unknown', Name: 'enhancedstereo' });
    const t = this.el('t', { p: pt(p), BoundingBox: box({ x1: p.x, y1: p.y - CAP * p.size, x2: p.x + this.measure(text, p.size), y2: p.y }), CaptionLineHeight: 'variable' });
    const sp = this.el('s', { font: this.fontId(), size: f2(p.size).replace(/\.00$/, ''), color: '0' });
    sp.textContent = text;
    t.appendChild(sp);
    tag.appendChild(t);
    n.appendChild(tag);
  }

  private get placer(): StereoPlacer {
    return (this.placerMade ??= new StereoPlacer(this.doc, this.measure));
  }

  /** The atom number (the ' key): ChemDraw's AtomNumber, ShowAtomNumber and a tag with the text. */
  private atomNumber(n: Element, a: Atom): void {
    this.set(n, 'ShowAtomNumber', a.showNumber ? 'yes' : null);
    this.set(n, 'AtomNumber', a.atomNumber ?? null);
    const old = kids(n).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === 'number');
    if (old) n.removeChild(old);
    if (!a.showNumber || !a.atomNumber) return;
    const p = this.placer.number(a);
    const tag = this.el('objecttag', { TagType: 'Unknown', Name: 'number' });
    const t = this.el('t', { p: pt(p), BoundingBox: box({ x1: p.x, y1: p.y - CAP * p.size, x2: p.x + this.measure(a.atomNumber, p.size), y2: p.y }), CaptionLineHeight: 'variable' });
    // in the atom's colour, or the number's own, bold or italic as it was
    const nl = a.numberLabel;
    const s = this.el('s', { font: this.fontId(), size: f2(p.size).replace(/\.00$/, ''), color: this.colorAttr(nl?.color ?? a.color) ?? '0', face: nl?.face || null });
    s.textContent = a.atomNumber;
    t.appendChild(s);
    tag.appendChild(t);
    n.appendChild(tag);
  }

  /** A multicentre point's atoms, as the ids their nodes have in the file. */
  /** A multicentre point's π-system shown in Kekulé form, kept for this program (ChemDraw draws the bonds as they are anyway). */
  private kekuleTag(n: Element, a: Atom): void {
    const old = kids(n).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === KEKULE_TAG);
    if (old && !a.kekule) n.removeChild(old);
    if (!old && a.kekule) n.appendChild(this.el('objecttag', { TagType: 'String', Name: KEKULE_TAG, Value: 'yes', Visible: 'no' }));
  }

  /**
   * A variable attachment's ring, whose middle it sits at (ChemDraw has no place for it): the ring's
   * nodes, with the Attachments written beside it, so a list changed in ChemDraw wins over the tag.
   */
  private ringTag(n: Element, a: Atom): void {
    for (const c of kids(n)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === RING_TAG) n.removeChild(c);
    const ring = a.variable ? (a.ringOf ?? []).filter((id) => this.doc.atoms.has(id)) : [];
    if (!ring.length) return;
    const v = { ring: ring.map((id) => this.nodeId(id)), seen: { attachments: this.attachments(a) } };
    n.appendChild(this.el('objecttag', { TagType: 'String', Name: RING_TAG, Value: JSON.stringify(v), Visible: 'no' }));
  }

  private attachments(a: Atom): string {
    return (a.multi ?? []).filter((id) => this.doc.atoms.has(id)).map((id) => this.nodeId(id)).join(' ');
  }

  private patchNode(n: Element, a: Atom, o: Atom): void {
    const dx = a.x - o.x, dy = a.y - o.y;
    n.setAttribute('p', pt(a));
    if (a.multi) {
      this.set(n, 'NodeType', a.variable ? 'VariableAttachment' : 'MultiAttachment');
      this.set(n, 'Attachments', this.attachments(a));
      this.kekuleTag(n, a);
      this.ringTag(n, a);
      return;
    }
    if (a.attach) {
      this.set(n, 'NodeType', 'ExternalConnectionPoint');
      this.set(n, 'ExternalConnectionType', a.attach === 'Unspecified' ? null : a.attach);
      this.set(n, 'ExternalConnectionNum', a.attachNum ?? null);
      this.set(n, 'color', this.colorAttr(a.color));
      // an atom turned into a point of attachment loses its label and element
      for (const c of kids(n)) if (c.nodeName === 't' || c.nodeName === 'fragment' || c.nodeName === 'objecttag') n.removeChild(c);
      for (const k of ['Element', 'NumHydrogens', 'NeedsClean', 'GenericNickname', 'Charge', 'Isotope', 'ShowAtomNumber', 'AtomNumber']) n.removeAttribute(k);
      return;
    }
    if (o.attach) for (const k of ['NodeType', 'ExternalConnectionType', 'ExternalConnectionNum']) n.removeAttribute(k);
    this.patchNodeBody(n, a, o, dx, dy);
    this.keepCharge(n, a);
    this.atomNumber(n, a);
    this.atomGroup(n, a);
    this.atomEnhanced(n, a);
  }

  /** A contracted label keeps the SMILES of its group in a hidden tag (ChemDraw sees the inner fragment). */
  private atomGroup(n: Element, a: Atom): void {
    for (const c of kids(n)) if (c.nodeName === 'objecttag' && [GROUP_TAG, ALT_TAG, MAP_TAG, OWN_NUMBER_TAG, FOCAL_TAG, ECOUNT_TAG, TURN_MORPH_TAG, HYBRID_TAG, TURNED_TAG].includes(c.getAttribute('Name') ?? '')) n.removeChild(c);
    // (with the label it belongs to: a label retyped in ChemDraw no longer takes this group)
    // (and the text the label is written as, which can differ: OMe running left is MeO, CO2 with a charge CO2−)
    // (read from the label's text as written here, the way the reader matches it: a label kept as
    // the file had it, with ChemDraw's minus sign, is not always the text this program would write)
    if (a.group && a.label) {
      const shown = kids(n).find((k) => k.nodeName === 't')?.textContent ?? this.autoText(a).text;
      n.appendChild(this.el('objecttag', { TagType: 'String', Name: GROUP_TAG, Value: JSON.stringify(shown === a.label ? { label: a.label, smiles: a.group } : { label: a.label, shown, smiles: a.group }), Visible: 'no' }));
    }
    this.directionTag(n, a);
    this.ignoredTag(n, a);
    if (a.alt) n.appendChild(this.el('objecttag', { TagType: 'String', Name: ALT_TAG, Value: a.alt, Visible: 'no' }));
    if (a.mapNo) n.appendChild(this.el('objecttag', { TagType: 'String', Name: MAP_TAG, Value: String(a.mapNo), Visible: 'no' }));
    if (a.mapNo && a.ownNumber) n.appendChild(this.el('objecttag', { TagType: 'String', Name: OWN_NUMBER_TAG, Value: a.ownNumber === true ? 'shown' : `hidden ${a.ownNumber}`, Visible: 'no' }));
    if (a.focal) n.appendChild(this.el('objecttag', { TagType: 'String', Name: FOCAL_TAG, Value: 'yes', Visible: 'no' }));
    if (a.ecount && Object.keys(a.ecount).length) n.appendChild(this.el('objecttag', { TagType: 'String', Name: ECOUNT_TAG, Value: JSON.stringify(a.ecount), Visible: 'no' }));
    if (a.hybrid) n.appendChild(this.el('objecttag', { TagType: 'String', Name: HYBRID_TAG, Value: hybridAtomTag(a), Visible: 'no' }));
    if (a.turnMorph) { const v = this.morphValue(a.turnMorph); if (v) n.appendChild(this.el('objecttag', { TagType: 'String', Name: TURN_MORPH_TAG, Value: v, Visible: 'no' })); }
    this.highlightTag(n, a.highlight, a.hl);
  }

  /**
   * A highlight: ChemDraw's own highlightColor, which it draws as a disc behind the atom or bond,
   * and the colour and look in hidden tags, which say how it is drawn here (CDX has no tag for
   * highlightColor that we know of, so through CDX only the hidden tags carry it).
   */
  private highlightTag(e: Element, colour: string | undefined, look: HighlightStyle | undefined): void {
    this.set(e, 'highlightColor', colour && /^#[0-9a-f]{6}$/i.test(colour) ? String(this.colorIndex(colour)) : null);
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && (c.getAttribute('Name') === HIGHLIGHT_TAG || c.getAttribute('Name') === HIGHLIGHT_LOOK_TAG)) e.removeChild(c);
    if (colour) e.appendChild(this.el('objecttag', { TagType: 'String', Name: HIGHLIGHT_TAG, Value: colour, Visible: 'no' }));
    if (colour && look && Object.keys(look).length) e.appendChild(this.el('objecttag', { TagType: 'String', Name: HIGHLIGHT_LOOK_TAG, Value: JSON.stringify(look), Visible: 'no' }));
  }

  private patchNodeBody(n: Element, a: Atom, o: Atom, dx: number, dy: number): void {
    for (const c of kids(n)) if (c.nodeName !== 't' && c.nodeName !== 'fragment') shift(c, dx, dy);
    this.nodeCore(n, a);
    this.atomStereo(n, a, true);
    const sameLabel = a.label === o.label && a.z === o.z && a.charge === o.charge && a.isotope === o.isotope && (a.label === null || a.radical === o.radical) && !!a.hideCharge === !!o.hideCharge;
    // (a label given another font, size or bold here is written again in it)
    const sameLook = (a.font || '') === (o.font || '') && (a.s ?? 1) === (o.s ?? 1) && (a.face ?? -1) === (o.face ?? -1);
    const t = this.child(n, 't');
    // the label's color, and the characters raised, lowered or styled by hand, change the runs they sit in:
    // the file's own runs are changed where they are (their fonts, sizes, colours and the text's id stay)
    // and the label is written afresh only when that can't be done (the maintainer, issue 213)
    const markChange = a.label !== null && (marksKey(a.labelMarks, a.label) !== marksKey(o.labelMarks, o.label) || !!a.supDigits !== !!o.supDigits);
    const colorChange = (a.color ?? '') !== (o.color ?? '');
    if (t && sameLabel && sameLook && (markChange || colorChange)) {
      const done = this.patchRuns(t, a, o, markChange);
      if (!done) {
        const inner = this.child(n, 'fragment');
        if (inner) shift(inner, dx, dy);
        this.nodeLabel(n, a, a.label === null);
        return;
      }
    } else if (!t && sameLabel && sameLook && markChange) {
      // a labelled node with no text of its own gets one that shows the marks
      this.nodeLabel(n, a, false);
      return;
    }
    if (!sameLook && sameLabel && t) {
      const inner = a.label !== null ? this.child(n, 'fragment') : null;
      if (inner) shift(inner, dx, dy);
      this.nodeLabel(n, a, a.label === null);
      return;
    }
    if (sameLabel && a.label !== null) {
      // A text label (abbreviation, R group…) keeps its text, styling and structure; only its placement changes.
      const inner = this.child(n, 'fragment');
      if (inner) shift(inner, dx, dy);
      // (the way it runs turns a formula's text, as ChemDraw shows it: OMe made to run left, by a
      // direction set here or by its bonds, is written MeO, which reads back as OMe. The text is
      // written again only when it is the same characters the other way round and has no marks)
      if (t && !this.turnLabel(n, t, a)) this.placeLabel(t, a);
      // (its bonds may have changed: one left on its own must not read back as text)
      if (this.doc.degree(a.id) === 0) n.removeAttribute('NeedsClean');
      return;
    }
    if (sameLabel && t && this.saysSame(t, this.autoText(a).text, a)) {
      // An element label whose hydrogens did not change keeps ChemDraw's text and styling.
      this.placeLabel(t, a);
      return;
    }
    this.nodeLabel(n, a, !sameLabel || a.label === null);
  }

  /** Writes a label's text the way it runs, where the file has the same characters the other way round; false when there is nothing to turn. */
  private turnLabel(n: Element, t: Element, a: Atom): boolean {
    const want = this.autoText(a).text;
    const sorted = (x: string) => [...x].sort().join('');
    if (a.label === null || this.saysSame(t, want, a) || sorted(t.textContent ?? '') !== sorted(want)) return false;
    // (each character keeps the color, font and size it had: the runs are turned, not rebuilt in one look; review of PR #1074)
    const looks = runLooks(t);
    this.nodeLabel(n, a, false);
    const nt = this.child(n, 't');
    if (nt) restyleRuns(nt, looks, (name, attrs) => this.el(name, attrs));
    return true;
  }

  /** Whether a label's text in the file says `want`, its charge maybe written another way (+H3N, Fe+2): kept as the file has it. */
  private saysSame(t: Element, want: string, a: Atom): boolean {
    const have = t.textContent ?? '';
    if (have === want) return true;
    if (!a.charge || a.hideCharge) return false;
    const bare = withoutCharge(have, a.charge);
    return bare !== have && bare === withoutCharge(want, a.charge);
  }

  /** An atom's (R)/(S) label and descriptor. Returns true when the node changed. */
  private atomStereo(n: Element, a: Atom, patched: boolean): boolean {
    const info = this.doc.stereo;
    // (the flag that says the atom shows a label stays: only the label itself and its descriptor are left out)
    if (this.staleLabels.has('a' + a.id)) return this.dropStereo(n, 'ShowAtomStereo', 'AS', !!a.showStereo || !!a.stereoLabel, patched);
    const text = atomStereoText(a, info);
    const place = text ? this.placer.atom(a, text) : null;
    // (a file's label that stands says its own descriptor)
    const desc = a.stereoLabel?.fromFile && fileStereoText(a.stereoLabel) === text ? undefined : info?.atom(a.id);
    return this.syncStereo(n, 'ShowAtomStereo', 'AS', !!a.showStereo, text, place, desc, patched, a.stereoLabel?.offset ? a : null);
  }

  private bondStereo(e: Element, b: Bond, patched: boolean): boolean {
    const info = this.doc.stereo;
    if (this.staleLabels.has('b' + b.id)) return this.dropStereo(e, 'ShowBondStereo', 'BS', !!b.showStereo || !!b.stereoLabel, patched);
    const text = bondStereoText(b, info);
    const place = text ? this.placer.bond(b, text) : null;
    const desc = b.stereoLabel?.fromFile && fileStereoText(b.stereoLabel) === text ? undefined : info?.bond(b.id);
    const ends = this.doc.atoms.get(b.a1), ende = this.doc.atoms.get(b.a2);
    const from = b.stereoLabel?.offset && ends && ende ? { x: (ends.x + ende.x) / 2, y: (ends.y + ende.y) / 2 } : null;
    return this.syncStereo(e, 'ShowBondStereo', 'BS', !!b.showStereo, text, place, desc, patched, from);
  }

  /** The labels left out of the file (staleStereoOut), as 'a' or 'b' and the id. */
  private staleLabels: ReadonlySet<string> = new Set();
  /** The elements whose label was left out: nothing puts their descriptor back. */
  private noStereo = new Set<Element>();

  /**
   * Leave a label out of the file: its text and its descriptor both go, but the atom or bond still
   * shows one (as one whose file had only the text does), so it is worked out again once opened.
   */
  private dropStereo(e: Element, showAttr: string, descAttr: string, show: boolean, patched: boolean): boolean {
    this.noStereo.add(e);
    const old = kids(e).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === 'stereo');
    if (old) { this.labelsAnew = true; e.removeChild(old); }
    const wrote = patched || !!old || e.hasAttribute(descAttr) || (e.getAttribute(showAttr) === 'yes') !== show;
    this.set(e, showAttr, show ? 'yes' : null);
    this.set(e, descAttr, null);
    return wrote;
  }

  /**
   * Make a stereo label in the file say what the drawing shows: ChemDraw's tag holding the text
   * (at an absolute position), the "show" flag, and the descriptor (AS or BS). An untouched
   * element is left exactly as it was unless its label's text or place changed.
   */
  private syncStereo(e: Element, showAttr: string, descAttr: string, show: boolean, text: string | null, place: PlacedLabel | null, desc: string | null | undefined, patched: boolean, from: { x: number; y: number } | null = null): boolean {
    const old = kids(e).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === 'stereo') ?? null;
    let same = !old && !text;
    if (old && text && place) {
      const t = this.child(old, 't');
      const [x, y] = nums(t?.getAttribute('p') ?? null);
      // (its size too: one given another size about its middle can keep its place to the hundredth)
      const size = Number(t ? this.child(t, 's')?.getAttribute('size') ?? NaN : NaN);
      same = (t?.textContent ?? '') === text && Math.abs(x - place.x) < 0.01 && Math.abs(y - place.y) < 0.01 && !(Math.abs(size - place.size) >= 0.01);
    }
    // ChemDraw shows a label only on atoms and bonds marked to show one
    show = show || !!text;
    const showNow = e.getAttribute(showAttr) === 'yes';
    if (same && !patched && showNow === show) return false;
    // (the format has no value for a chiral axis or plane, Ra, M or Rp: AS is R, S, r or s, BS is E or Z; CDX SDK, Atom_CIPStereochemistry
    // and Bond_CIPStereochemistry. The label says it, and what the file
    // itself has there stays while the label says the same: it is not Chemweave's to judge)
    const has = descAttr === 'AS' ? ['R', 'S', 'r', 's'] : ['E', 'Z'];
    if (desc && !has.includes(desc)) desc = undefined;
    // not worked out (no chemistry engine): the descriptor the label states, or the file's own while its label says the same
    if (desc === undefined && text) {
      const was = old ? this.child(old, 't')?.textContent ?? '' : '';
      const said = bareLabel(text).trim();
      desc = has.includes(said) ? said : (bareLabel(was) === bareLabel(text) ? e.getAttribute(descAttr) : undefined);
    }
    if (!same) {
      this.labelsAnew = true;
      if (old) e.removeChild(old);
      if (text && place) {
        // (ChemDraw moves a label it had as an offset unless this says so)
        const tag = this.el('objecttag', { TagType: 'Unknown', ...(from ? { PositioningType: 'offset', PositioningOffset: `${f2(place.x - from.x)} ${f2(place.y - from.y)}` } : {}), Name: 'stereo' });
        const t = this.el('t', { p: pt(place), BoundingBox: box({ x1: place.x, y1: place.y - CAP * place.size, x2: place.x + this.measure(text, place.size), y2: place.y + 0.2 * place.size }), CaptionLineHeight: 'variable' });
        const s = this.el('s', { font: this.fontId(), size: f2(place.size).replace(/\.00$/, ''), color: '0', face: place.italic ? 2 : 0 });
        s.textContent = text;
        t.appendChild(s);
        tag.appendChild(t);
        e.appendChild(tag);
      }
    }
    this.set(e, showAttr, show ? 'yes' : null);
    // the descriptor ChemDraw keeps; when we don't know it, ChemDraw works it out again
    if (patched || !same) this.set(e, descAttr, desc ?? null);
    return true;
  }

  /** The label an atom shows: none for a stray carbon from ChemDraw (Atom.bare), which ChemDraw draws as nothing. */
  private shownSpec(a: Atom): ReturnType<typeof labelSpec> {
    const doc = this.doc;
    if (a.bare && !a.label && doc.degree(a.id) === 0) return null;
    const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
    // (laid out without a mass number: ChemDraw draws it itself, from the node's Isotope, beside
    // the text placed as before)
    if (spec) delete spec.isotope;
    return spec;
  }

  /** A label told to run left as it is drawn so, where it turns round; null for any other. */
  private turnedText(a: Atom): MarkedLabel | null {
    return this.forcedDir(a) === 'left' ? turnedRound(a.z, { text: a.label!, ...(a.labelMarks ? { marks: a.labelMarks } : {}) }, labelBonds(this.doc, a)) : null;
  }

  /** Text of an atom's label as ChemDraw stores it ("OH", "NH3+", "OMe"), and its hydrogen count. */
  private autoText(a: Atom): { text: string; hCount: number; body: string; marks?: string } {
    const spec = this.shownSpec(a);
    if (!spec) return { text: '', hCount: 0, body: '' };
    const chargeText = !a.hideCharge && a.charge ? (Math.abs(a.charge) > 1 ? String(Math.abs(a.charge)) : '') + (a.charge > 0 ? '+' : '-') : '';
    if (a.label !== null) {
      // told to run left, ChemDraw draws the text as written: MeO, not OMe
      let label = a.label;
      let marks: string | undefined;
      // (only a formula turns, H2C(HO)HC for CH(OH)CH2: a name like (3,4)-MDP reads the same both ways round)
      const turned = this.turnedText(a);
      if (turned) { label = turned.text; marks = turned.marks; }
      const body = label;
      return { text: label + (chargeText && !/[+\-−⁺⁻]$/.test(a.label) && chargeBeside(a) && oneCharge(a).label === a.label ? chargeText : ''), hCount: 0, body, ...(marks !== undefined ? { marks } : {}) };
    }
    const sym = a.isotope === 2 && a.z === 1 ? 'D' : SYMBOLS[a.z] ?? '?';
    const h = spec.hCount ? 'H' + (spec.hCount > 1 ? spec.hCount : '') : '';
    // ChemDraw turns a label it lays out itself (OH reads HO where it runs left). One set to run a
    // way has LabelDisplay, and ChemDraw then draws the text as written.
    // One with no bonds is written as it is drawn too (HCl), as ChemDraw has no bond to turn it by.
    const left = !!h && (this.forcedDir(a) === 'left' || (this.doc.degree(a.id) === 0 && labelDir({ ...spec, ...labelLook(a) }, [], a.just) === 'left'));
    return { text: (left ? h + sym : sym + h) + chargeText, hCount: spec.hCount, body: left ? h + sym : sym + h };
  }

  /**
   * Which way a label runs when ChemDraw has to be told: its file said so (ChemDraw's own choice
   * isn't always ours), or it runs against the way it would go by itself. Else null.
   */
  private forcedDir(a: Atom): 'left' | 'right' | null {
    const spec = this.shownSpec(a);
    if (!spec || a.stacked) return null;
    const look = { ...spec, ...labelLook(a) }, dirs = labelBonds(this.doc, a);
    // (H3O⁺ is this program's own choice: told, or it may open as OH3⁺)
    if (!a.just || a.just === 'auto') return hydronium(look, dirs.length) ? 'left' : null;
    const dir = labelDir(look, dirs, a.just);
    if (dir !== 'left' && dir !== 'right') return null;
    return a.fixedDir || dir !== labelDir(look, dirs, 'auto') ? dir : null;
  }

  /** Element, charge, isotope, colour and size of a node. */
  private nodeCore(n: Element, a: Atom, holder?: Element): void {
    const labelled = a.label !== null;
    this.set(n, 'Element', !labelled && a.z !== 6 ? a.z : labelled ? n.getAttribute('Element') : null);
    this.set(n, 'Charge', (a.hybrid ? hybridFileCharge(a) : this.isTexts(a) ? 0 : a.charge) || null);
    this.set(n, 'Isotope', a.isotope || null);
    this.set(n, 'color', this.colorAttr(a.color));
    this.set(n, 'LabelSize', a.s && a.s !== 1 ? f2(a.s * this.doc.style.labelSize) : null);
    // the gap round its label, where the structure has its own (ChemDraw's MarginWidth on the atom)
    this.set(n, 'MarginWidth', a.marginWidth !== undefined ? f2(a.marginWidth) : null);
    this.set(n, 'IgnoreWarnings', a.ignoreWarnings ? 'yes' : null);
    // Show Carbon as both of ChemDraw's carbon-label settings, so the label shows whether the carbon
    // ends a chain or not (each counts only for its kind of carbon, in ChemDraw and when read here);
    // off, both go, or are "no" where the fragment, page or document turns them on
    const show = !!a.showCarbon && !labelled;
    for (const k of CARBON_ATTRS) this.set(n, k, show ? 'yes' : !labelled && a.z === 6 && this.onAbove(n, k, holder) ? 'no' : null);
    this.set(n, 'Radical', a.radical && a.hybrid !== true ? a.radical[0].toUpperCase() + a.radical.slice(1) : null);
    // a ring-fusion H drawn as a filled (toward the viewer) or hashed (away) dot
    this.set(n, 'HDot', a.hDot === 'dot' ? 'yes' : null);
    this.set(n, 'HDash', a.hDot === 'dash' ? 'yes' : null);
    this.set(n, 'xyz', a.xyz ? a.xyz.map(f2).join(' ') : null);
  }

  /** A label's charge left to the atoms inside its node (isTexts) goes on the node after all where those written don't add up to it: a label ChemDraw couldn't read has none, and a kept fragment can have its own. */
  private keepCharge(n: Element, a: Atom): void {
    if (!a.charge || !a.label || a.hybrid || n.hasAttribute('Charge')) return;
    const inner = this.child(n, 'fragment'), atoms = inner ? descendants(inner).filter((e) => e.nodeName === 'n') : [];
    if (atoms.reduce((t, e) => t + (Number(e.getAttribute('Charge')) || 0), 0) !== a.charge) this.set(n, 'Charge', a.charge);
  }

  /** Whether an atom's charge is the one its label's text has on a later atom, the N of CH2NH3+: on the node it would be read as the CH2's. */
  private isTexts(a: Atom): boolean {
    if (!a.label || a.group || chargeBeside(a) === a.charge) return false;
    // (nor one whose atoms in the file have no charge, kept as they are)
    const k = a.cdxInner;
    if (k?.xml && k.label === a.label && (k.charge ?? a.charge) === a.charge && !/\sCharge=["']-?[1-9]/.test(k.xml)) return false;
    const bare = a.label.trim().replace(/(?:\^?[+\-−–]|\([+\-−–]\)|[⁺⁻])$/, '');
    // (nor a listed ion alone, NO2−, written with every atom; nor one with no structure, whose node keeps its charge: MnO4− on a bond)
    if (Math.abs(a.charge) > 1 || (onContactsOnly(this.doc, a.id) && aloneGraph({ ...a, charge: 0 }, 0))) return false;
    return signedTextValences(this.doc, a, a.label).some((ext) => {
      const g = labelGraph(a.label!, ext);
      return !!g && !unreadIon(a.label!, ext, 0) && signIsTheTexts(a.label!, bare, a.charge, ext, g.atoms.map((m, k) => [m.z, m.charge, !k] as const), this.doc.degree(a.id) > 0);
    });
  }

  /**
   * NeedsClean on a labeled node: not on a label ChemDraw can't interpret, such as (3,4)-MDP
   * (cleaning it turns it round), nor on a text label with no bonds, since a lone node that needs
   * cleaning is how ChemDraw saves text it interpreted chemically, which reads back as text (a lone
   * OMe stays an atom).
   */
  private needsClean(n: Element, a: Atom): void {
    this.set(n, 'NeedsClean', n.getAttribute('NodeType') === 'Unspecified' || (a.label !== null && this.doc.degree(a.id) === 0) ? null : 'yes');
  }

  /** The node's label text and what it stands for (element + H count, abbreviation, R group). */
  private nodeLabel(n: Element, a: Atom, rebuildInner: boolean): void {
    // keep the old label's font and bold/italic style
    const oldS = this.child(this.child(n, 't') ?? n, 's');
    const keepFont = oldS?.getAttribute('font') ?? null;
    // (the bits every run had, so an italic alkyl prefix doesn't spread to the whole label; none where they were read as the characters' own marks, which may be off now)
    const oldRuns = [...(this.child(n, 't')?.childNodes ?? [])].filter((c): c is Element => c.nodeName === 's');
    const keepBits = this.orig<Atom>('a', a.id)?.labelMarks ? 0 : oldRuns.length ? oldRuns.reduce((m, e) => m & Number(e.getAttribute('face') ?? 0), 7) : Number(oldS?.getAttribute('face') ?? 0) & 7;
    for (const c of kids(n)) if (c.nodeName === 't' || (rebuildInner && c.nodeName === 'fragment')) n.removeChild(c);
    if (rebuildInner) for (const k of ['NodeType', 'GenericNickname', 'Warning', 'NumHydrogens', 'NeedsClean']) n.removeAttribute(k);
    if (!this.shownSpec(a)) return;
    const { text, hCount, marks: turnedMarks } = this.autoText(a);
    if (a.label === null) n.setAttribute('NumHydrogens', String(hCount));
    else if (rebuildInner) this.labelChemistry(n, a);
    this.needsClean(n, a);
    const size = this.doc.style.labelSize * (a.s ?? 1);
    const t = this.el('t', {});
    const color = this.colorAttr(a.color);
    const runs = labelRuns(text, a.label !== null ? { ...labelLook(a), ...(turnedMarks !== undefined ? { marks: turnedMarks } : {}) } : { supDigits: false });
    // bold as the label is drawn (its own face, else the drawing's); italic and underline as the
    // label or the file had them
    const bold = labelBold(this.doc.style, a);
    const italicUnder = (keepBits | (a.face ?? this.doc.style.labelFace ?? 0)) & 6;
    // the label's own font, else the drawing's (the file's font is kept while it is one of those)
    const want = a.font?.trim() || this.doc.style.labelFont || 'Arial';
    const keptName = keepFont ? this.fontNames.get(keepFont) : undefined;
    const font = keepFont && (keptName === undefined || keptName === want.toLowerCase() || (!a.font && isSymbolFont(keptName))) ? keepFont : this.fontId(want);
    for (const r of runs) {
      const s = this.el('s', { font, size: f2(size).replace(/\.00$/, ''), color: color ?? '0', face: (faceOf(r) ?? 0) | italicUnder | (bold ? 1 : 0) });
      s.textContent = chemDrawSafeText(r.text);
      t.appendChild(s);
    }
    n.appendChild(t);
    this.placeLabel(t, a);
  }

  /** What a text label means chemically, in ChemDraw's terms. */
  private labelChemistry(n: Element, a: Atom): void {
    // (O2(-) with a − beside it is superoxide with one charge, O2 with that −: oneCharge)
    // (superoxide, a disulfide and the like on a metal, however typed, in its one spelling)
    const ion2 = ionOnMetal(this.doc, a) ?? oxyanionOnMetal(this.doc, a), label = chargeAsUsual((ion2 ?? oneCharge(a)).label!);
    // one ChemDraw couldn't interpret, as the file had it, while it is unchanged
    if (a.cdxInner?.type === 'Unspecified' && a.cdxInner.label === a.label) { n.setAttribute('NodeType', 'Unspecified'); n.removeAttribute('Element'); return; }
    if (this.keptInner(n, a)) return;
    // (and with that one charge from here on, where the text and the charge beside it say the same)
    const drawn = a;
    a = ion2 ?? oneCharge(a);
    // (a contracted label that is its text read as written, on a metal: as the same label typed, CH2CH2NH2 giving its N's lone pair)
    if (a.group && !groupBeyondText(a) && (this.doc.adj.get(a.id) ?? []).some((bid) => otherIsMetal(this.doc, this.doc.bonds.get(bid)!, a.id))) a = { ...a, group: undefined };
    const toks = tokenize(label);
    // (a contracted label is written as its own group, whatever its name means elsewhere)
    if (!a.group && (isGenericLabel(label) || (toks.length === 1 && toks[0].kind === 'generic'))) {
      n.setAttribute('NodeType', 'GenericNickname');
      n.setAttribute('GenericNickname', drawn.label!);
      return;
    }
    const donations = headDonations(this.doc, a);
    // (a bond meeting a later atom of the label, by its BeginAttach or EndAttach, joins that atom, as
    // the molfile writer joins it: F–CH2CH2–Cl's Cl on the second carbon; and a metal's line to a
    // later atom full with the label's own bonds, the N of CH2CH2NH2 or the Cl of CH2Cl on Pt, is
    // that atom's lone pair, a dative bond (labelJoinAt), which takes none of the label's valence;
    // coordinators #1346)
    const joins = new Map<number, { k: number; dative: boolean }>(), ends = metalEnds(this.doc, a.id);
    // (a contracted label too, where its group is its text read as written: the N of a contracted CH2CH2NH2)
    const own = (this.doc.adj.get(a.id) ?? []).map((bid) => this.doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
    const all = valenceOfBonds(own.map((b) => b.order)), group = a.group ? atomLabelGraph(a, all, this.doc.degree(a.id)) : null;
    const kept = group && group.atoms.length > 1 && readAsWritten(labelGraph(label, all, this.doc.degree(a.id)), group) ? group : null;
    if (!a.group || kept || ends.size) {
      for (const b of own) {
        const at = b.a1 === a.id ? b.beginAttach : b.endAttach;
        if (!at || donations.has(b.id)) continue;
        const metal = otherIsMetal(this.doc, b, a.id);
        // (a contracted label's line to a metal is an ordinary bond where its group is more than its text says, as in a molfile)
        const j = kept && metal ? { k: laterAtom(label, all, all, at, joinValence(b), metal, kept), gives: false } : labelJoinAt(label, all, at, joinValence(b), metal, kept);
        if (j.k) joins.set(b.id, { k: j.k, dative: j.gives });
      }
      // (a line whose atom one line at a time can't tell, the O of PhCH2OH or acetone or the S of PhCH2SMe
      // on Pt: a dative bond from that atom, as the molfile writer has it, not from the label's first)
      for (const [bid, { k, gives }] of ends) {
        donations.delete(bid);
        if (k || gives) joins.set(bid, { k, dative: gives }); else joins.delete(bid);
      }
    }
    const ext = valenceOfBonds((this.doc.adj.get(a.id) ?? []).map((bid) => this.doc.bonds.get(bid)!)
      .filter((b) => !outsideValence(b) && !donations.has(b.id) && !joins.get(b.id)?.dative).map((b) => b.order));
    // (a hand-drawn dative, hydrogen or ionic bond meeting a later atom of the label joins that atom
    // too, taking none of its valence, as the molfile writer's endOf joins it)
    if (!a.group || kept) {
      for (const bid of this.doc.adj.get(a.id) ?? []) {
        const b = this.doc.bonds.get(bid)!;
        const at = b.a1 === a.id ? b.beginAttach : b.endAttach;
        // (a dative bond attached to no letter with a pair, from the N of Me2NCH2 or the O of CHOH: arrowStart)
        const start = !ends.has(b.id) && b.a1 === a.id ? arrowStart(this.doc, b) : 0;
        if (start) { donations.delete(b.id); joins.set(b.id, { k: start, dative: !isOxideBond(this.doc, b) && otherIsMetal(this.doc, b, a.id) }); continue; }
        // (nor one whose donor was found above, the O of PhCH2OH for an arrow at its first character)
        if (!at || !outsideValence(b) || donations.has(b.id) || ends.has(b.id)) continue;
        const metal = otherIsMetal(this.doc, b, a.id);
        const { k } = labelJoinAt(label, ext, at, 0, metal, kept);
        // (a dative one to a metal is that atom's lone pair, as one at the label's first atom is, headDonations)
        const dative = b.display === 'dative' && metal;
        if (k || dative) joins.set(b.id, { k: k ?? 0, dative });
      }
    }
    // (a bond drawn to a later atom of the label, the =O at the P of C(O)P(CH3)2, is that atom's: the
    // label is read with only the rest on its first atom, as the molfile writer reads it, or its
    // carbonyl C has no room left for its own =O)
    const laterAt = new Map<number, number>();
    const later = a.group ? 0 : laterJoinValence(this.doc, a.id, label, ext, (b) => !donations.has(b.id) && !joins.get(b.id)?.dative, laterAt);
    // (N2, O2 or a group such as CH2CH2 between two atoms: a bond at each end, as the molfile writer joins it)
    const bridge = labelBridge(this.doc, a);
    if (bridge) { for (const bid of joins.keys()) if (this.doc.bonds.get(bid)!.display !== 'dative') joins.delete(bid); joins.set(bridge.second, { k: bridge.at, dative: false }); if (bridge.gives !== undefined) joins.set(bridge.gives, { k: 0, dative: true }); }
    // (a charged N2 or O2 ligand with its charge, as the molfile writer has it)
    const ion = !a.group && onContactsOnly(this.doc, a.id) ? loneIonAsFiled(label, a.charge) : null;
    if (ion) {
      n.removeAttribute('Element');
      n.setAttribute('NodeType', 'Fragment');
      n.insertBefore(this.innerFragment(a, ion, donations, this.contactJoins(a, label, ion)), n.firstChild);
      return;
    }
    const bonds = readingBonds(label, ext - later, a.charge);
    const diatomic = chargedDiatomic(label, ext - later, a.charge);
    // (read with the charge beside it, as the molfile writer reads it: an SO2 − is S(=O)O−, an N2 + on a bond N≡N)
    const g = a.group ? atomLabelGraph(a, ext, this.doc.degree(a.id)) : unreadIon(label, ext - later, a.charge) ? undefined : bridge?.graph ?? diatomic ?? (bonds !== ext - later ? labelGraph(label, bonds, this.doc.degree(a.id)) : atomLabelGraph(a, bonds, this.doc.degree(a.id)));
    // (O₂⁻ or O₃⁻ with its count lowered as a character of its own, which no label reading takes: the ion too)
    // (and O2⁻ and [O2]−, whose label reading alone has one atom or a hydrogen on the ion)
    if ((!g || severalAtoms(label)) && this.typedChain(n, a, label, donations)) return;
    // (a listed compound or an abbreviated cation whose text reads atom by atom as another thing, DBUH or HAuCl4: as the molfile writer has it)
    const lone = !a.charge && onContactsOnly(this.doc, a.id) && isLoneCompound(a) ? aloneGraph(a, 0) : null;
    // (nor one that is the same molecule in another order, MeOH: what is drawn to one of its letters, a hydrogen bond, keeps its atom)
    // (nor one of the same elements with such a bond drawn to a letter, the Cl of AgCl, which only the text's own reading has)
    const elements = (x: MiniGraph) => x.atoms.map((m) => m.z).filter((z) => z !== 1).sort((p, q) => p - q).join();
    const toLetter = () => !isListedCation(label) && (this.doc.adj.get(a.id) ?? []).some((bid) => { const b = this.doc.bonds.get(bid)!; return !!(b.a1 === a.id ? b.beginAttach : b.endAttach); });
    if (lone && !(g && (readAsWritten(lone, g) || sameMolecule(lone, g) || (elements(lone) === elements(g) && toLetter()))) && this.typedChain(n, a, label, donations, lone)) return;
    // (a hydrogen or ionic bond drawn to no letter of a solvent or reagent, CH3OH or AcCl, is to the atom that takes it: contactAtom)
    if (g && (lone || (!a.charge && onContactsOnly(this.doc, a.id) && takesContact(a)))) for (const [bid, j] of this.contactJoins(a, label, g)) joins.set(bid, j);
    // (one typed with a raised charge that the label reader reads too, NH4⁺ and Pr³⁺: one atom, not a fragment or a propyl's nickname)
    if ((!g || (g.atoms.length === 1 && /[⁺⁻]/.test(label))) && !severalAtoms(label) && !unreadIon(label, 0, 0) && this.raisedIon(n, a, label)) return;
    // (a complex in square brackets with its counterions, K2[PtCl4] or [Co(NH3)6]Cl3, which reads only as a whole compound: with every atom, not as text)
    if (!g && label.includes('[') && this.typedChain(n, a, label, donations, true)) return;
    if (!g) { if (!this.keptInner(n, drawn, true)) n.setAttribute('NodeType', 'Unspecified'); return; }
    // (an element with its hydrogens that gives a metal its lone pair, NH3, OH2 or PH3 on Pt, is
    // written as a fragment like a longer ligand label, its line to the metal a dative bond inside it:
    // as one atom, the line would be an ordinary bond, an NH3 with four bonds)
    // (a stored group that is what the name reads as, NH for NH, is that element too)
    const heavy = (!a.group || readAsWritten(diatomic ?? labelGraph(label, bonds), g)) && g.atoms.length === 1 && !g.atoms[0].dummy && toks.every((t) => t.kind === 'el') && !donations.size && ![...joins.values()].some((j) => j.dative);
    // (O2, O3 or N2 typed with its − on it, with no bonds: every atom of the ion, as with the charge beside it)
    if (heavy && this.typedChain(n, a, label, donations)) return;
    // (H2+, H2− and H3+ are more than one atom: not one hydrogen with that charge, as H1+ is)
    if (heavy && /^[HDT][02-9][+\-−]$/.test(label.trim())) { n.removeAttribute('Element'); n.setAttribute('NodeType', 'Unspecified'); return; }
    if (heavy) {
      // e.g. "NH" typed as a label: an element with its hydrogens
      n.setAttribute('Element', String(g.atoms[0].z));
      // (the hydrogens the label shows, so ChemDraw reads "N" as N with none, as this program does;
      // left out for a ChemDraw label that gave none, whose hydrogens are the valence rule's)
      if (a.fileLabel && a.hByRule) n.removeAttribute('NumHydrogens');
      else {
        // (H+ and H on its own are the hydrogen itself: none on it; HD has one on its D)
        const shown = toks.filter((t) => t.text === 'H').reduce((s, t) => s + Math.max(1, t.count), toks.every((t) => t.text === 'H') ? -1 : 0), { z, charge } = g.atoms[0], q = a.charge || charge;
        // (an NH2, OH, SH or PH2 joined to the rest with a −: one hydrogen fewer, as the molfile writer has it, shownValence)
        n.setAttribute('NumHydrogens', String(q === -1 && ext > later && [7, 8, 15, 16, 33, 34].includes(z) ? Math.min(shown, ruleHydrogens(z, ext - later, q)) : shown));
      }
      // (a charge typed in the label, Cl−, Na+ or OH−, is the node's too, as ChemDraw writes it: it reads the charge there, not in the text)
      // (not an O−, C− or N+ on its own with no hydrogens written: with its charge beside it, it is read as hydroxide, methanide or ammonium)
      const bare = !(this.doc.adj.get(a.id) ?? []).length && gainsHydrogens(g.atoms[0]);
      if (!a.charge && g.atoms[0].charge && !bare) n.setAttribute('Charge', String(g.atoms[0].charge));
      // (D and T by their mass, for a program that goes by the element and not the text; not an atom of either all alone, which with a mass beside it reads as HD)
      if (g.atoms[0].iso && !a.isotope && (g.atoms[0].charge || a.charge || (this.doc.adj.get(a.id) ?? []).length)) n.setAttribute('Isotope', String(g.atoms[0].iso));
      return;
    }
    // (a CO on a metal is carbon monoxide giving its lone pair, C⁻≡O⁺ with no hydrogen, as the molfile
    // writer has it: as C=O with a dative bond out, a reader's valence rule makes it formaldehyde)
    if (!a.group && !ext && donations.size && isCarbonylLabel(label)) {
      n.removeAttribute('Element');
      n.setAttribute('NodeType', 'Fragment');
      n.insertBefore(this.innerFragment(a, CARBONYL_LIGAND, donations), n.firstChild);
      return;
    }
    n.removeAttribute('Element');
    n.setAttribute('NodeType', toks.length === 1 && toks[0].kind === 'nick' && toks[0].count <= 1 ? 'Nickname' : 'Fragment');
    const read = a.group ? g : givenPairs(g, label, { files: true, ext: ext - later, later: laterAt, charge: a.charge }) ?? g;
    // (the charge beside the label is on one of the group's atoms, as in a molfile: another program reads the inner atoms)
    const inner = a.group || bridge || diatomic ? read : withLabelCharge(read, label, a.charge, ext - later, labelChargeOnRing(this.doc, a) ? 0 : undefined);
    n.insertBefore(this.innerFragment(a, inner, donations, joins, !!bridge), n.firstChild);
  }

  /** A lone label that is an ion of several atoms with its charge typed on it (O3-, N2-, O₂⁻), written with every atom of the ion, or with `neutral` a whole compound (this one, when its atoms are given); false for any other. */
  private typedChain(n: Element, a: Atom, label: string, donations: Parameters<CdxmlWriter['innerFragment']>[2], neutral: boolean | MiniGraph = false): boolean {
    if (a.group || a.charge || isOwnName(label) || !onContactsOnly(this.doc, a.id)) return false;
    const chain = readSpecies(label, { fragments: true });
    if (!chain || (typeof neutral === 'boolean' && (!!chain.charge === neutral || chain.expected !== undefined)) || chain.graph.atoms.length < 2) return false;
    n.removeAttribute('Element');
    n.setAttribute('NodeType', 'Fragment');
    const g = typeof neutral === 'boolean' ? chain.drawn ?? chain.graph : neutral;
    n.insertBefore(this.innerFragment(a, g, donations, this.contactJoins(a, label, g)), n.firstChild);
    return true;
  }

  /** The atom of a lone cation or compound that each hydrogen or ionic bond to it drawn to no letter meets, DBUH's N with the + or THF's O (contactAtom); none where it is the first. */
  private contactJoins(a: Atom, label: string, g: MiniGraph): Map<number, { k: number; dative: boolean }> {
    const joins = new Map<number, { k: number; dative: boolean }>();
    const k = contactAtom(label, g);
    if (k) for (const bid of this.doc.adj.get(a.id) ?? []) {
      const b = this.doc.bonds.get(bid)!;
      // (not one drawn to a letter of a compound's label, which meets that letter's atom)
      if (isListedCation(label) || !(b.a1 === a.id ? b.beginAttach : b.endAttach)) joins.set(bid, { k, dative: false });
    }
    return joins;
  }

  /**
   * An ion of one element alone whose charge or count is typed in raised or lowered characters of their own (Cl⁻, Ca²⁺,
   * NH₄⁺, ¹⁸O²⁻, D⁺), which no label reading takes, written as that element with its hydrogens, charge and mass.
   */
  private raisedIon(n: Element, a: Atom, label: string): boolean {
    if (a.group || a.charge || !onContactsOnly(this.doc, a.id)) return false;
    const only = ionOfOneMass(label, 0);
    if (!only) return false;
    n.setAttribute('Element', String(only.z));
    n.setAttribute('NumHydrogens', String(only.hCount ?? 0));
    if (only.iso) n.setAttribute('Isotope', String(only.iso));
    if (!gainsHydrogens(only)) n.setAttribute('Charge', String(only.charge));
    return true;
  }

  /**
   * The runs of a label changed where they are: faces for characters raised, lowered, italic, bold or
   * underlined by hand (a run is split where they change, keeping its font, size and colour), and the
   * label's colour in every run. False when the runs don't hold the label's text, so it is written again.
   */
  private patchRuns(t: Element, a: Atom, o: Atom, marks: boolean): boolean {
    const runs = kids(t).filter((c) => c.nodeName === 's');
    if (!runs.length) return false;
    const colour = this.colorAttr(a.color) ?? '0';
    if ((a.color ?? '') !== (o.color ?? '')) for (const r of runs) r.setAttribute('color', colour);
    if (!marks) return true;
    const { body, marks: turned } = this.autoText(a);
    const chars = [...body];
    const have = runs.flatMap((r) => [...(r.textContent ?? '')]);
    if (have.length < chars.length || chars.some((c, i) => c !== have[i])) return false;
    const want = labelRuns(body, { ...labelLook(a), ...(turned !== undefined ? { marks: turned } : {}) });
    const pos: number[] = [];
    for (const r of want) for (const _ of r.text) pos.push((faceOf(r) ?? 0) & 96);
    const now = readMarks(turned ?? a.labelMarks, chars.length), was = readMarks(a.label === o.label ? o.labelMarks : undefined, chars.length);
    let at = 0;
    for (const r of runs) {
      const text = [...(r.textContent ?? '')];
      const old = Number(r.getAttribute('face') ?? 0) || 0;
      const faces = text.map((_, k) => {
        const i = at + k;
        if (i >= chars.length) return old;
        let f = old & ~96 | pos[i];
        for (const [bit, key] of [[2, 'italic'], [1, 'bold'], [4, 'underline']] as const) {
          if (now[i]?.[key]) f |= bit;
          else if (was[i]?.[key]) f &= ~bit;
        }
        return f;
      });
      at += text.length;
      // split where the face changes: the first piece stays the file's element
      let from = 0;
      let prev: Element = r;
      for (let k = 1; k <= text.length; k++) {
        if (k < text.length && faces[k] === faces[from]) continue;
        if (from === 0) {
          r.setAttribute('face', String(faces[0]));
          r.textContent = text.slice(0, k).join('');
        } else {
          const piece = r.cloneNode(false) as Element;
          piece.setAttribute('face', String(faces[from]));
          piece.textContent = text.slice(from, k).join('');
          prev.parentNode!.insertBefore(piece, prev.nextSibling);
          prev = piece;
        }
        from = k;
      }
    }
    return true;
  }

  /**
   * A ChemDraw label's own inner fragment, as the file had it (its ids made new), while the label
   * is unchanged and it still has a connection point for each bond. False when there is none.
   */
  private keptInner(n: Element, a: Atom, anyCharge = false): boolean {
    const k = a.cdxInner;
    // (nor one saved with another charge, whose bonds and charges are that species', where the label can be read; `anyCharge`: a
    // name only the file explains, kept as the file has it)
    if (!k || k.label !== a.label || (!anyCharge && k.charge !== undefined && k.charge !== a.charge)) return false;
    let f: Element;
    try {
      // (its DOCTYPE cut out, and one declaring entities refused, as for a whole file: these strings come
      // from pasted drawings too)
      const d = new DOMParser().parseFromString(withoutDoctype(k.xml), 'application/xml');
      if (d.getElementsByTagName('parsererror').length || d.documentElement.nodeName !== 'fragment') return false;
      f = this.x.importNode(d.documentElement, true) as Element;
    } catch {
      return false;
    }
    const all = [f, ...descendants(f)];
    const points = all.filter((e) => e.nodeName === 'n' && e.getAttribute('NodeType') === 'ExternalConnectionPoint').length;
    if (points !== Math.max(1, this.doc.neighbors(a.id).length) && points !== this.doc.neighbors(a.id).length) return false;
    const fresh = new Map<string, string>();
    for (const e of all) { const id = e.getAttribute('id'); if (id) { const v = this.id(); fresh.set(id, v); e.setAttribute('id', v); } }
    for (const e of all) renameObjectRefs(e, fresh);
    this.innerMarks(f, a, k);
    // (the fragment moves with its atom)
    if (k.x !== undefined && k.y !== undefined && (Math.abs(a.x - k.x) > 0.005 || Math.abs(a.y - k.y) > 0.005)) shift(f, a.x - k.x, a.y - k.y);
    n.removeAttribute('Element');
    n.setAttribute('NodeType', k.type);
    this.set(n, 'GenericNickname', k.nick ?? null);
    n.insertBefore(f, n.firstChild);
    this.joinLabel(n, a);
    if (insideFits(this.doc, a, f, this.pointBonds(n, a))) return true;
    n.removeChild(f);
    this.set(n, 'GenericNickname', null);
    return false;
  }

  /** Each bond's place among those written: a file read keeps its own, and the others come after in the drawing's order. */
  private bondPlaces: Map<number, number> | null = null;

  /** An atom's bonds in the order the file has them, which a label's connection points follow. */
  private inFileOrder(a: Atom): number[] {
    const at = (this.bondPlaces ??= new Map([...this.doc.bonds.keys()].map((id, k) => [id, this.source('b', id, ['b']) ? (this.doc.source!.ord.get('b' + id) ?? 0) : this.all.length + k])));
    return [...(this.doc.adj.get(a.id) ?? [])].sort((p, q) => (at.get(p) ?? 0) - (at.get(q) ?? 0));
  }

  /** A label's bonds in the order of its connection points: the order the node's own list gives its bonds in, else the drawing's. */
  private pointBonds(n: Element, a: Atom): number[] {
    const own = this.inFileOrder(a), said = (n.getAttribute('BondOrdering') ?? '').split(/\s+/), place = new Map(own.map((bid) => [bid, said.indexOf(this.source('b', bid, ['b'])?.getAttribute('id') ?? '?')]));
    return own.every((bid) => place.get(bid)! >= 0) ? [...own].sort((p, q) => place.get(p)! - place.get(q)!) : own;
  }

  /** The atoms inside a label written anew where those the file had don't fit its bonds as they are now: a metal drawn to it since has no connection point. */
  private joinAfresh(n: Element, a: Atom): boolean {
    const inner = a.label ? this.child(n, 'fragment') : null;
    if (!inner || insideFits(this.doc, a, inner, this.pointBonds(n, a))) return false;
    n.removeChild(inner);
    this.labelChemistry(n, a);
    return true;
  }

  /** On a bond, the ends of the labels at it that it is at, where the page doesn't tell (endForFile). Returns whether that changed. */
  private endsTag(e: Element, b: Bond): boolean {
    const value = ([['B', b.a1], ['E', b.a2]] as const).flatMap(([side, id]) => { const end = endForFile(this.doc, id, b.id), at = e.getAttribute('B') === this.nodeId(id) ? 'B' : e.getAttribute('E') === this.nodeId(id) ? 'E' : side; return end ? [`${at} ${end}`] : []; }).join('\n') || null;
    const had = kids(e).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === ENDS_TAG);
    if ((had?.getAttribute('Value') ?? null) === value) return false;
    if (had) e.removeChild(had);
    if (value) e.appendChild(this.el('objecttag', { TagType: 'String', Name: ENDS_TAG, Value: value, Visible: 'no' }));
    return true;
  }

  /** The atoms inside a label joined to its bonds as it is read now (joinInner): kept as they were written, they said the molecule it was before Label Alignment turned it. */
  private joinLabel(n: Element, a: Atom): boolean {
    const inner = a.label ? this.child(n, 'fragment') : null;
    if (!inner || this.doc.degree(a.id) < 2) return false;
    const order = this.pointBonds(n, a), joined = joinInner(this.doc, a, inner, order);
    // (kept as they were written, the points of a label rotated since can be where each other's neighbors are now, and the reader goes by that)
    const at = order.map((bid) => { const b = this.doc.bonds.get(bid)!; return pt(this.doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!); }), points = pointNodes(inner);
    const crossed = points.length === at.length && points.some((p, k) => p.getAttribute('p') !== at[k] && at.includes(p.getAttribute('p') ?? ''));
    if (crossed) points.forEach((p, k) => p.setAttribute('p', at[k]));
    return joined || crossed;
  }

  /**
   * A kept inner fragment given the drawn atom's isotope and radical where they were changed since
   * the file was read (`k` has them as they were): on the atom of its element the structure is joined
   * to, else the first of its element, where innerFragment puts them; not over one the file gave that
   * atom apart from the label's own.
   */
  private innerMarks(f: Element, a: Atom, k: NonNullable<Atom['cdxInner']>): void {
    const word = (r: Atom['radical']) => (r ? r[0].toUpperCase() + r.slice(1) : '');
    const changes: [string, string, string][] = [
      ['Isotope', k.isotope ? String(k.isotope) : '', a.isotope ? String(a.isotope) : ''],
      ['Radical', word(k.radical), word(a.radical)],
    ];
    if (changes.every(([, was, now]) => was === now)) return;
    const points = new Set(kids(f).filter((e) => e.nodeName === 'n' && e.getAttribute('NodeType') === 'ExternalConnectionPoint').map((e) => e.getAttribute('id')));
    const own = kids(f).filter((e) => e.nodeName === 'n' && !points.has(e.getAttribute('id')) && (!e.getAttribute('NodeType') || e.getAttribute('NodeType') === 'Element') && labelMarksGoTo(a.z, Number(e.getAttribute('Element') ?? 6), a.group ? null : a.label, a.isotope ?? 'radical'));
    const joined = new Set(kids(f).filter((e) => e.nodeName === 'b').flatMap((b) => [[b.getAttribute('B'), b.getAttribute('E')], [b.getAttribute('E'), b.getAttribute('B')]]).filter(([p]) => points.has(p)).map(([, q]) => q));
    const at = own.find((e) => joined.has(e.getAttribute('id'))) ?? own[0];
    if (!at) return;
    for (const [name, was, now] of changes) {
      const has = at.getAttribute(name) ?? '';
      if (was !== now && (has === was || !has || has === 'None')) this.set(at, name, now || null);
    }
  }

  /** Which way a label runs, where that doesn't show in what the file has otherwise. Returns whether that changed. */
  private directionTag(n: Element, a: Atom): boolean {
    const way = a.label === null ? null : this.forcedDir(a), t = this.child(n, 't'), had = kids(n).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === TURNED_TAG);
    // (a centered label's justification says Center, so which way it runs is here)
    const runs = way && t && (a.centred || (this.turnedText(a) && turnedLate({ text: a.label!, marks: a.labelMarks }))) && this.saysSame(t, this.autoText(a).text, a);
    const value = runs ? `${way} ${t!.textContent}` : null;
    if ((had?.getAttribute('Value') ?? null) === value) return false;
    if (had) n.removeChild(had);
    if (value) n.appendChild(this.el('objecttag', { TagType: 'String', Name: TURNED_TAG, Value: value, Visible: 'no' }));
    return true;
  }

  /** The atoms an abbreviation stands for, joined to the outside through connection points. */
  private innerFragment(a: Atom, g: MiniGraph, donations: ReadonlySet<number>, joins: ReadonlyMap<number, { k: number; dative: boolean }> = new Map(), orders = false): Element {
    const doc = this.doc;
    // (an atom giving a metal its lone pair, inside the label or by a line to it (joins), states its
    // hydrogens, as ChemDraw would otherwise count the dative bond against them: the NH2 of a
    // H2NCH2CH2NH2 chelate)
    const donors = new Set([...g.bonds.filter((b) => b.order === 9).map((b) => b.a), ...[...joins.values()].filter((j) => j.dative).map((j) => j.k)]);
    const f = this.el('fragment', { id: this.id() });
    const own = this.inFileOrder(a).map((bid) => doc.bonds.get(bid)!).filter((b) => doc.atoms.has(b.a1 === a.id ? b.a2 : b.a1)), neighbors = own.map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!);
    let away = { x: 0, y: 0 };
    for (const nb of neighbors) { const d = norm(sub(a, nb)); away = { x: away.x + d.x, y: away.y + d.y }; }
    away = Math.hypot(away.x, away.y) < 1e-6 ? { x: 1, y: 0 } : norm(away);
    const L = doc.style.bondLength * (a.s ?? 1);
    const across = { x: -away.y, y: away.x };
    const ids: string[] = [];
    // (and one on the O of HOCH2, whose first atom is the C, on that O: labelIsotopeAtom)
    const isoAt = a.isotope && g.atoms.length ? a.group || !a.label ? (labelMarksGoTo(a.z, g.atoms[0].z, null, a.isotope) ? 0 : -1) : labelIsotopeAtom(a.label, a.z, g.atoms.map((m) => m.z), a.isotope) : -1;
    g.atoms.forEach((m, i) => {
      // a simple zig-zag away from the structure; ChemDraw lays it out properly if the label is expanded
      const p = { x: a.x + away.x * L * 0.87 * i + across.x * (i % 2) * L * 0.5, y: a.y + away.y * L * 0.87 * i + across.y * (i % 2) * L * 0.5 };
      const id = this.id();
      ids.push(id);
      f.appendChild(this.el('n', {
        id, p: pt(p),
        Element: m.dummy || m.z === 6 ? null : m.z,
        Charge: m.charge || null,
        // (a mass number the label gives, the D of CD3 or ¹³C: ChemDraw's Isotope on the inner atom;
        // and the drawn atom's own, a ¹³C labelled CH2OH, on the label's first atom when that is the
        // atom's element, as the molfile writer puts it; coordinators #1346)
        Isotope: !m.dummy && m.iso ? m.iso : i === isoAt && !m.dummy ? a.isotope : null,
        Radical: m.rad === 2 ? 'Doublet' : i === 0 && !m.dummy && a.radical && labelMarksGoTo(a.z, m.z, a.group ? null : a.label, 'radical') ? a.radical[0].toUpperCase() + a.radical.slice(1) : null,
        NumHydrogens: m.hCount === 0 || donors.has(i) || (i === 0 && donations.size) ? m.hCount ?? null : null,
        NodeType: m.dummy ? 'GenericNickname' : null,
        GenericNickname: m.dummy ? 'R' : null,
      }));
    });
    const ext: string[] = [];
    const count = Math.max(1, neighbors.length);
    for (let k = 0; k < count; k++) {
      const id = this.id();
      ext.push(id);
      f.appendChild(this.el('n', { id, p: pt(neighbors[k] ?? a), NodeType: 'ExternalConnectionPoint', ExternalConnectionNum: count > 1 ? k + 1 : null }));
    }
    for (const b of kekulize(g)) f.appendChild(this.el('b', { id: this.id(), B: ids[b.a], E: ids[b.b], Order: b.order === 9 ? 'dative' : orderAttr(b.order) }));
    // (each point's own bond, in the order the points follow: two lines to one metal, a chelate's,
    // are two bonds)
    ext.forEach((x, i) => {
      const bond = own[i];
      const j = bond ? joins.get(bond.id) : undefined;
      const to = j && j.k < ids.length ? ids[j.k] : ids[0];
      if (bond && donations.has(bond.id)) f.appendChild(this.el('b', { id: this.id(), B: ids[0], E: x, Order: 'dative' }));
      else if (j?.dative && j.k < ids.length) f.appendChild(this.el('b', { id: this.id(), B: to, E: x, Order: 'dative' }));
      // (`orders`: an N2 or O2 between two atoms, whose bonds may be double)
      else f.appendChild(this.el('b', { id: this.id(), B: x, E: to, ...(orders && bond ? { Order: orderAttr(bond.order) } : {}) }));
    });
    return f;
  }

  /** Position, box and justification of an atom label, from the same layout used on screen. */
  private placeLabel(t: Element, a: Atom): void {
    const doc = this.doc;
    const spec = this.shownSpec(a);
    if (!spec) return;
    Object.assign(spec, labelLook(a));
    const dirs = labelBonds(doc, a);
    const size = doc.style.labelSize * (a.s ?? 1);
    // (without the bonds' lengths the charge stays at its place after the label, as ChemDraw puts it: one moved
    // off a bond or out of a ring on screen mustn't shift where the text starts)
    const layout = layoutLabel(spec, dirs.map(({ x, y }) => ({ x, y })), size, this.measure, a.just);
    const dir = labelDir(spec, dirs, a.just);
    // ChemDraw puts the baseline 0.39 × size below the atom (the screen layout uses half the
    // cap height), the box top 0.835 × size above the baseline, and the bottom on the baseline
    // unless there are subscripts or descenders.
    const baseline = 0.39 * size;
    const dy = baseline - (CAP * size) / 2;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    let below = /[gjpqy,]/.test(layout.runs.map((r) => r.text).join(''));
    layout.boxes.forEach((b, i) => {
      const run = layout.runs[i];
      x1 = Math.min(x1, b.x1); x2 = Math.max(x2, b.x2);
      if (run.size >= size) { y1 = Math.min(y1, b.y1 + dy - (0.835 - CAP) * size); y2 = Math.max(y2, b.y2 + dy); return; }
      // a smaller run: a subscript count, a superscript number (R¹) or a charge
      const rowBase = layout.runs.find((r) => r.size >= size && Math.abs(r.dy - run.dy) < size)?.dy ?? (CAP * size) / 2;
      if (run.dy > rowBase) below = true;
      else if (/^\d+$/.test(run.text)) y1 = Math.min(y1, rowBase + dy - 1.15 * size);
    });
    // (a label with no full-size run, every character raised or lowered: the font's own box)
    if (!Number.isFinite(y1)) y1 = baseline - 0.835 * size;
    if (!Number.isFinite(y2)) y2 = baseline;
    if (!Number.isFinite(x1) || !Number.isFinite(x2)) { x1 = 0; x2 = 0; }
    if (below) y2 = Math.max(y2, baseline + 0.23 * size);
    // a label centred on its atom (Ru, Si): ChemDraw puts the text's point at the middle and writes Center three ways
    // (a label stacked above or below is written as that, even when it is also centred)
    const centred = !!a.centred && !a.stacked && Math.abs(x1 + x2) < 1;
    const right = !centred && dir === 'left' && [...layout.runs.map((r) => r.text).join('')].length > 1;
    t.setAttribute('p', pt({ x: a.x + (centred ? (x1 + x2) / 2 : right ? x2 : x1), y: a.y + baseline }));
    t.setAttribute('BoundingBox', box({ x1: a.x + x1, y1: a.y + y1, x2: a.x + x2, y2: a.y + y2 }));
    t.setAttribute('LabelJustification', centred ? 'Center' : right ? 'Right' : 'Left');
    t.setAttribute('LabelAlignment', centred ? 'Center' : dir === 'up' ? 'Above' : dir === 'down' ? 'Below' : right ? 'Right' : 'Left');
    // ChemDraw 25 writes a label that runs to the left (Cy3P on PCy3) right-justified both ways
    if (right || centred) t.setAttribute('Justification', centred ? 'Center' : 'Right');
    else t.removeAttribute('Justification');
    if (a.stackedLoose && a.stacked) t.setAttribute('LineHeight', 'auto');
    // the node's LabelDisplay (a ChemDraw file's) says the same, as it comes first when read
    const n = t.parentElement;
    // (one that runs by its bonds again isn't told a way: read back as told, its text would be turned)
    if (n?.nodeName === 'n' && !centred && dir !== 'up' && dir !== 'down' && !this.forcedDir(a)) n.removeAttribute('LabelDisplay');
    else if (n?.nodeName === 'n' && n.hasAttribute('LabelDisplay')) {
      n.setAttribute('LabelDisplay', centred ? 'Center' : dir === 'up' ? 'Above' : dir === 'down' ? 'Below' : right ? 'Right' : 'Left');
    } else if (n?.nodeName === 'n' && centred) {
      if (a.fixedDir) n.setAttribute('LabelDisplay', 'Center');
    } else if (n?.nodeName === 'n') {
      // ChemDraw takes a label's way from this, not from its justification
      const forced = this.forcedDir(a);
      if (forced) n.setAttribute('LabelDisplay', forced === 'left' ? 'Right' : 'Left');
    }
  }

  /**
   * Bonds that cross: ChemDraw lists each one's partners (CrossingBonds) and draws the one with
   * the higher Z in front, with a gap in the one behind. A file whose crossings still agree with
   * the drawing is left alone; otherwise the crossing bonds get fresh, distinct Z values in front
   * of everything (ChemDraw muddles equal ones) in the order they are layered here.
   */
  private writeCrossings(): void {
    if (this.unchangedSinceRead()) return;
    // the bonds that cross, and the near misses a ChemDraw file listed that still pass close
    const partners = new Map<number, Bond[]>();
    // (ChemDraw lists some a little further off than it leaves gaps for, so they are kept to half a bond)
    const st = this.doc.style, reach = Math.max(1.5 * (st.marginWidth + st.lineWidth), st.bondLength / 2);
    const add = (b: Bond, o: Bond) => {
      const l = partners.get(b.id) ?? [];
      if (!l.includes(o)) partners.set(b.id, [...l, o]);
    };
    for (const b of this.doc.bonds.values()) {
      for (const o of crossingBondsCached(this.doc, b)) add(b, o);
      for (const o of listedNearMisses(this.doc, b, reach)) { add(b, o); add(o, b); }
    }
    const want = (b: Bond) => (partners.get(b.id) ?? []).map((o) => this.bondEls.get(o.id)?.getAttribute('id') ?? '').filter(Boolean).sort().join(' ');
    let ok = true;
    // A drawing written afresh (a copy for ChemDraw): every bond gets its Z, in the order they are
    // layered here. ChemDraw also counts near misses as crossings, which this program doesn't,
    // so the bonds round a crossing need their order too, not just the ones that cross.
    if (!this.doc.source && (partners.size || [...this.doc.bonds.values()].some((b) => b.z !== undefined))) {
      let top = 0;
      for (const e of this.page.querySelectorAll('[Z]')) top = Math.max(top, Number(e.getAttribute('Z')) || 0);
      const order = [...this.doc.bonds.values()].sort((a, b) => bondLayer(a) - bondLayer(b) || a.id - b.id);
      order.forEach((b, i) => {
        const e = this.bondEls.get(b.id);
        if (!e) return;
        e.setAttribute('Z', String(top + 1 + i));
        if (partners.has(b.id)) e.setAttribute('CrossingBonds', want(b));
      });
      return;
    }
    // bonds that no longer cross anything lose their list
    for (const [id, e] of this.bondEls) {
      if (partners.has(id) || !e.hasAttribute('CrossingBonds')) continue;
      e.removeAttribute('CrossingBonds');
      this.changed = true;
    }
    for (const [id, cs] of partners) {
      const b = this.doc.bonds.get(id)!, e = this.bondEls.get(id);
      if (!e) continue;
      const have = (e.getAttribute('CrossingBonds') ?? '').split(/\s+/).filter(Boolean).sort().join(' ');
      if (have !== want(b) || !e.hasAttribute('Z')) { ok = false; break; }
      const z = Number(e.getAttribute('Z'));
      for (const o of cs) {
        const oz = Number(this.bondEls.get(o.id)?.getAttribute('Z') ?? NaN);
        if (!(bondLayer(o) > bondLayer(b) ? oz > z : oz < z)) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (ok) return;
    let top = 0;
    for (const e of this.page.querySelectorAll('[Z]')) top = Math.max(top, Number(e.getAttribute('Z')) || 0);
    const order = [...partners.keys()].map((id) => this.doc.bonds.get(id)!).sort((a, b) => bondLayer(a) - bondLayer(b) || a.id - b.id);
    order.forEach((b, i) => {
      const e = this.bondEls.get(b.id);
      if (!e) return;
      e.setAttribute('Z', String(top + 1 + i));
      e.setAttribute('CrossingBonds', want(b));
    });
    this.changed = true;
  }

  /**
   * Aromatic rings drawn with a circle. ChemDraw keeps the circle as a circle graphic inside the
   * structure, in the middle of a ring of aromatic bonds, so that is how they are written; circles
   * already in the file are kept (moved if the ring moved) and ones whose ring lost its circle go.
   */
  /**
   * Polymer and repeat groups: ChemDraw's bracketedgroup on the page, naming the atoms inside
   * and, for each bracket, the bonds crossing it. Groups of other kinds (copolymers, mixtures…)
   * read from a file are left as they were.
   */
  private writeRepeatGroups(): void {
    // (one none of whose brackets was read as one is kept as the file has it, writeKept: readRepeats)
    const read = new Set<string | null>();
    for (const [key, o] of this.doc.source?.ord ?? []) if (key[0] === 's' && this.orig<Shape>('s', Number(key.slice(1)))?.kind === 'bracket') read.add(this.all[o]?.getAttribute('id') ?? null);
    const repeats = (g: Element) => ['SRU', 'MultipleGroup'].includes(g.getAttribute('BracketUsage') ?? '');
    const ours = (g: Element) => repeats(g) && [...g.getElementsByTagName('bracketattachment')].some((x) => { const id = x.getAttribute('GraphicID'); return id !== null && read.has(id); });
    const elId = (kind: Kind, id: number, names: string[]) => this.source(kind, id, names)?.getAttribute('id') ?? String(id);
    const groups = repeatGroups(this.doc).filter((g) => g.inner.length);
    const made = withoutStrays(this.doc, groups).map((g) => {
      // (a count of 0, which no Multiple Group has, is kept as the label it is)
      const count = g.count || null;
      const e = this.el('bracketedgroup', {
        id: '', BracketedObjectIDs: g.inner.map((id) => this.nodeId(id)).join(' '),
        BracketUsage: count === null ? 'SRU' : 'MultipleGroup', SRULabel: count === null ? g.text : null, RepeatCount: count,
      });
      const shapes = g.other.id === g.label.id ? [g.label] : [g.label, g.other];
      shapes.forEach((sh) => {
        const att = this.el('bracketattachment', { id: '', GraphicID: elId('s', sh.id, ['graphic']) });
        // (a hydrogen bond only touches another structure: not listed, also where nothing else crosses the brackets)
        for (const c of g.crossing.filter((x) => this.doc.bonds.get(x.bond)?.display !== 'hydrogen').filter((x) => x.spine === (sh.id === g.label.id ? 0 : 1) || shapes.length === 1)) {
          att.appendChild(this.el('crossingbond', { id: '', BondID: elId('b', c.bond, ['b']), InnerAtomID: this.nodeId(c.inner) }));
        }
        e.appendChild(att);
      });
      return e;
    });
    const objects = (e: Element) => (e.getAttribute('BracketedObjectIDs') ?? '').trim().split(/\s+/).sort().join(' ');
    // (and one kept that a group drawn here takes the place of: brackets beside it that it doesn't name, or drawn round the same atoms since)
    const drawn = new Set(made.map(objects));
    const old = [...this.page.getElementsByTagName('bracketedgroup')].filter((g) => ours(g) || (repeats(g) && drawn.has(objects(g))));
    // the same groups as before: leave the file as it was. Compared in any order (ChemDraw often
    // lists the closing bracket first), with the bonds crossing the brackets taken together, and a
    // file's group that lists only some of the crossing bonds counted as the same
    // (with a hydrogen that is bonded to nothing or a hydrogen bond listed too, which is no part of the group: that says the same)
    const extra = made.map((e, i) => ({ e, ids: new Set(groups[i].inner.map((id) => this.nodeId(id))), bonds: groups[i].crossing.map((c) => `${elId('b', c.bond, ['b'])}:${this.nodeId(c.inner)}`) }));
    const attrs = (e: Element, m?: Element) => {
      const all = m && extra.find((x) => x.e === m)!.ids, own = new Set(m ? objects(m).split(' ') : []);
      return [e.getAttribute('BracketUsage'), e.getAttribute('SRULabel'), e.getAttribute('RepeatCount'), objects(e).split(' ').filter((id) => own.has(id) || !all?.has(id)).join(' ')].join('|');
    };
    const graphics = (e: Element) => [...e.getElementsByTagName('bracketattachment')].map((x) => x.getAttribute('GraphicID')).sort().join(' ');
    const crossings = (e: Element) => new Set([...e.getElementsByTagName('crossingbond')].map((x) => `${x.getAttribute('BondID')}:${x.getAttribute('InnerAtomID')}`));
    const same = (o: Element, m: Element) => attrs(o, m) === attrs(m) && graphics(o) === graphics(m) && [...crossings(o)].every((c) => crossings(m).has(c) || extra.find((x) => x.e === m)!.bonds.includes(c));
    const left = [...made];
    if (old.length === made.length && old.every((o) => { const i = left.findIndex((m) => same(o, m)); if (i < 0) return false; left.splice(i, 1); return true; })) return;
    // (what ChemDraw keeps on a group that isn't edited here, its head-to-tail or head-to-head pattern
    // and flip type, carried over from the file's group with the same brackets or the same atoms)
    const sharesGraphic = (o: Element, m: Element) => { const g = new Set(graphics(o).split(' ').filter(Boolean)); return graphics(m).split(' ').some((x) => g.has(x)); };
    // (a file's group with the same atoms first; one sharing a bracket only while it also shares an
    // atom, so a bracket moved onto another chain doesn't take its old group's pattern there; each
    // file group gives its pattern once; coordinators #1346)
    const overlaps = (o: Element, m: Element) => { const g = new Set(objects(o).split(' ').filter(Boolean)); return objects(m).split(' ').some((x) => g.has(x)); };
    const taken = new Set<Element>(), match = new Map<Element, Element>();
    for (const m of made) { const o = old.find((x) => !taken.has(x) && objects(x) === objects(m)); if (o) { taken.add(o); match.set(m, o); } }
    for (const m of made) {
      if (match.has(m)) continue;
      const o = old.find((x) => !taken.has(x) && sharesGraphic(x, m) && overlaps(x, m));
      if (o) { taken.add(o); match.set(m, o); }
    }
    for (const m of made) {
      const o = match.get(m);
      if (!o || m.getAttribute('BracketUsage') !== 'SRU') continue;
      for (const k of ['PolymerRepeatPattern', 'PolymerFlipType']) { const v = o.getAttribute(k); if (v !== null) m.setAttribute(k, v); }
    }
    for (const e of old) e.parentNode?.removeChild(e);
    for (const e of made) {
      e.setAttribute('id', this.id());
      for (const c of e.getElementsByTagName('*')) c.setAttribute('id', this.id());
      this.page.appendChild(e);
    }
    this.changed = true;
  }

  private writeRingCircles(): void {
    const doc = this.doc;
    const L = doc.style.bondLength || 14.4;
    const shapeEls = new Set<Element>();
    for (const [key, o] of doc.source?.ord ?? []) if (key[0] === 's' && this.all[o]) shapeEls.add(this.all[o]);
    const isRingCircle = (g: Element) => g.nodeName === 'graphic' && !shapeEls.has(g) && !g.hasAttribute('SupersededBy')
      && ['Oval', 'Orbital'].includes(g.getAttribute('GraphicType') ?? '')
      && /Circle/.test(g.getAttribute('OvalType') ?? '') && !/Filled|Shaded/.test(g.getAttribute('OvalType') ?? '');
    const have = new Set<Element>();
    // (the file's fragments too: one that lost all its atoms can still hold its ring's circle)
    for (const f of new Set([...this.fragOfAtom.values(), ...this.fileFrag.values()])) for (const g of kids(f)) if (isRingCircle(g)) have.add(g);
    const seen = new Set<string>();
    for (const b of doc.bonds.values()) {
      if (!b.circle || b.order !== 1.5) continue;
      for (const ring of circledRingsThroughBond(doc, b.id)) {
        const key = [...ring].sort((p, q) => p - q).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const { center: c, radius: r, ellipse } = ringCircle(doc, ring);
        // a ring seen at an angle: its circle is an ellipse, written with its two axes
        const ax = ellipse ? ellipseAxes(ellipse) : { major: { x: r, y: 0 }, minor: { x: 0, y: r } };
        const frag = this.fragOfAtom.get(ring[0]);
        if (!frag) continue;
        // the ring as it was read, where it was (to find its circle where it was, and to tell what changed)
        const wasAtoms = ring.map((id) => this.orig<Atom>('a', id));
        const was = wasAtoms.every(Boolean) ? circleIn(wasAtoms as Atom[]) : null;
        const at = was?.center ?? c;
        const old = [...have].find((g) => g.parentNode === frag && (([x, y]) => Math.hypot(x - at.x, y - at.y) < 0.3 * L)(pts(g.getAttribute('Center3D'))));
        if (old) {
          have.delete(old);
          const [x, y] = pts(old.getAttribute('Center3D'));
          const [mx, my] = pts(old.getAttribute('MajorAxisEnd3D')), [nx, ny] = pts(old.getAttribute('MinorAxisEnd3D'));
          // the ring's size or shape changed (scaled, or flattened into perspective): the circle is
          // drawn again at the size it has now (moved only, it keeps the size ChemDraw gave it). Told
          // from the ring as read where it was read, else from the circle's own axes (review F103)
          const wasAx = was && (was.ellipse ? ellipseAxes(was.ellipse) : { major: { x: was.radius, y: 0 }, minor: { x: 0, y: was.radius } });
          const len = (v: Vec) => Math.hypot(v.x, v.y);
          // (the axes' lengths, and their direction for a real ellipse: a circle's axes may point anywhere)
          const turned = (p: Vec, q: Vec) => Math.abs(p.x * q.y - p.y * q.x) > 0.01 * len(p) * len(q);
          const resized = wasAx ? Math.abs(len(wasAx.major) - len(ax.major)) > 0.01 || Math.abs(len(wasAx.minor) - len(ax.minor)) > 0.01
              || (len(ax.major) - len(ax.minor) > 0.01 && turned(wasAx.major, ax.major))
            : !Number.isFinite(mx) || !Number.isFinite(nx) || Math.abs(Math.hypot(mx - x, my - y) - len(ax.major)) > 0.01 || Math.abs(Math.hypot(nx - x, ny - y) - len(ax.minor)) > 0.01;
          if (resized) {
            old.setAttribute('Center3D', `${f2(c.x)} ${f2(c.y)} 0`);
            old.setAttribute('MajorAxisEnd3D', `${f2(c.x + ax.major.x)} ${f2(c.y + ax.major.y)} 0`);
            old.setAttribute('MinorAxisEnd3D', `${f2(c.x + ax.minor.x)} ${f2(c.y + ax.minor.y)} 0`);
            old.setAttribute('BoundingBox', `${f2(c.x + ax.major.x)} ${f2(c.y + ax.major.y)} ${f2(c.x)} ${f2(c.y)}`);
            this.changed = true;
            continue;
          }
          // moved with its ring by as much as the ring moved since it was read (a ring not moved
          // keeps its circle where ChemDraw put it, even a little off the ring's middle; review
          // of batch 03, F542); without the ring as read, to the ring's middle
          const d = was ? { x: c.x - was.center.x, y: c.y - was.center.y } : { x: c.x - x, y: c.y - y };
          if (Math.abs(d.x) < 0.01 && Math.abs(d.y) < 0.01) continue;
          const dx = d.x, dy = d.y, nc = { x: x + dx, y: y + dy };
          old.setAttribute('Center3D', `${f2(nc.x)} ${f2(nc.y)} 0`);
          if (Number.isFinite(mx)) old.setAttribute('MajorAxisEnd3D', `${f2(mx + dx)} ${f2(my + dy)} 0`);
          if (Number.isFinite(nx)) old.setAttribute('MinorAxisEnd3D', `${f2(nx + dx)} ${f2(ny + dy)} 0`);
          old.setAttribute('BoundingBox', `${f2((Number.isFinite(mx) ? mx : x + r) + dx)} ${f2(nc.y)} ${f2(nc.x)} ${f2(nc.y)}`);
        } else {
          // as ChemDraw writes it: an s orbital drawn as a plain circle, its box from the rim to the centre
          frag.appendChild(this.el('graphic', {
            id: this.id(), BoundingBox: `${f2(c.x + r)} ${f2(c.y)} ${f2(c.x)} ${f2(c.y)}`, color: this.colorAttr(b.color),
            GraphicType: 'Orbital', OvalType: 'Circle', OrbitalType: 's',
            Center3D: `${f2(c.x)} ${f2(c.y)} 0`, MajorAxisEnd3D: `${f2(c.x + ax.major.x)} ${f2(c.y + ax.major.y)} 0`, MinorAxisEnd3D: `${f2(c.x + ax.minor.x)} ${f2(c.y + ax.minor.y)} 0`,
          }));
        }
        this.changed = true;
      }
    }
    for (const g of have) { g.parentNode?.removeChild(g); this.changed = true; }
  }

  /** ChemDraw paints a fragment's graphics in file order, so a charge sign set inside a ring goes after the ring's circle. */
  private raiseSymbols(): void {
    // (a file not changed here keeps ChemDraw's own order, and is saved as it was; review F542)
    if (this.unchangedSinceRead()) return;
    for (const f of new Set(this.fragOfAtom.values())) {
      const gs = kids(f).filter((g) => g.nodeName === 'graphic');
      const last = gs.map((g) => ['Oval', 'Orbital'].includes(g.getAttribute('GraphicType') ?? '')).lastIndexOf(true);
      if (last < 0) continue;
      const low = gs.slice(0, last).filter((g) => g.getAttribute('GraphicType') === 'Symbol');
      if (!low.length) continue;
      const after = gs[last].nextSibling;
      for (const g of low) f.insertBefore(g, after);
      this.changed = true;
    }
  }

  /**
   * A structure in a table cell goes inside ChemDraw's cell, placed from the cell's top left corner
   * as the cell's text is: ChemDraw paints a table's cells over any structure outside them,
   * whatever the file order or Z.
   */
  private raiseTableFigures(): void {
    const measure = this.opts.textMeasure ?? ((text: string, size: number, _f: string, style: string) => arialWidth(text, size, /bold/.test(style)));
    // (the ids in the file, found once when a structure first needs its old id back, and kept up to date; and the ids given back, whose references are changed once at the end)
    let taken: Set<string> | null = null;
    const renamed = new Map<string, string>();
    // (where tables lie over each other a structure goes in one of them, once: the one that holds it, or else the front one)
    const tables = [...this.doc.shapes.values()].filter((s) => s.kind === 'table' && s.table && this.tableEls.has(s.id));
    const home = new Map<Element, number>();
    if (tables.length > 1) {
      const lays = new Map(tables.map((s) => [s.table!, layoutTable(s.table!, this.doc.style.captionSize, measure)]));
      // (a table left as the file has it, not written again, too: a structure may sit in one of its cells)
      const layoutOf = (t: TableData) => { let lay = lays.get(t); if (!lay) lays.set(t, (lay = layoutTable(t, this.doc.style.captionSize, measure))); return lay; };
      const settle = (s: Shape, ids: number[]) => { for (const id of ids) { const f = this.fragOfAtom.get(id); if (f) home.set(f, s.id); } };
      for (const s of [...tables].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))) settle(s, structuresOver(this.doc, s, layoutOf));
      for (const s of tables) settle(s, tableContents(this.doc, s, layoutOf));
    }
    for (const s of tables) {
      const t = s.table!;
      const el = this.tableEls.get(s.id);
      const table = el?.nodeName === 'table' ? el : el ? descendants(el).find((e) => e.nodeName === 'table') : undefined;
      if (!table) continue;
      const lay = layoutTable(t, this.doc.style.captionSize, measure);
      const cells = kids(table).filter((k) => k.nodeName === 'page');
      const byFrag = new Map<Element, number[]>();
      for (const id of structuresOver(this.doc, s, () => lay)) {
        const f = this.fragOfAtom.get(id);
        if (f && (home.get(f) ?? s.id) === s.id) byFrag.set(f, [...(byFrag.get(f) ?? []), id]);
      }
      for (const [f, ids] of byFrag) {
        const xs = ids.map((id) => this.doc.atoms.get(id)!.x), ys = ids.map((id) => this.doc.atoms.get(id)!.y);
        const part = partAt(t, lay, { x: (minOf(xs) + maxOf(xs)) / 2 - s.x1, y: (minOf(ys) + maxOf(ys)) / 2 - s.y1 });
        if (!part || typeof part === 'string') continue;
        const cell = cells[part.r * t.cols.length + part.c];
        if (!cell) continue;
        shift(f, -(s.x1 + lay.xs[part.c]), -(s.y1 + lay.ys[part.r]));
        cell.insertBefore(f, kids(cell).find((k) => k.nodeName === 'border') ?? null);
        // (with the id it had there before, while no one else has taken it, so a second save is the same)
        const old = this.cellFrags.get(cell)?.shift(), was = old?.getAttribute('id');
        const now = f.getAttribute('id');
        if (!taken) taken = new Set(descendants(this.root).map((e) => e.getAttribute('id') ?? ''));
        if (was && now && was !== now && !taken.has(was)) { f.setAttribute('id', was); taken.delete(now); taken.add(was); renamed.set(now, was); }
        // ChemDraw's own stereo marks (AS, BS) on the structure's atoms and bonds, while it is the same structure
        if (old && fragPrint(old) === fragPrint(f)) {
          const { ns, bs } = fragParts(old), now = fragParts(f);
          const keep = (to: Element[], from: Element[], name: string) => to.forEach((e, i) => { const v = from[i]?.getAttribute(name); if (v !== null && v !== undefined && !e.hasAttribute(name) && !this.noStereo.has(e)) e.setAttribute(name, v); });
          keep(now.ns, ns, 'AS');
          keep(now.bs, bs, 'BS');
        }
        this.changed = true;
      }
    }
    if (renamed.size) this.renameRefs(renamed);
  }

  /**
   * What names an element by id (a reaction step's lists, a represent, a calculated property, a
   * bracketed group, any object's SupersededBy) follows elements whose ids were changed (old id →
   * new), including this program's own objecttags that hold ids.
   */
  private renameRefs(renamed: Map<string, string>): void {
    const swap = (e: Element, name: string) => {
      const v = e.getAttribute(name);
      if (v === null) return;
      const list = v.trim().split(/\s+/).filter(Boolean);
      if (list.some((x) => renamed.has(x))) e.setAttribute(name, list.map((x) => renamed.get(x) ?? x).join(' '));
    };
    for (const e of descendants(this.root)) {
      swap(e, 'SupersededBy');
      if (e.nodeName === 'step') for (const at of Array.from(e.attributes)) { if (at.name.startsWith('ReactionStep')) swap(e, at.name); }
      else if (e.nodeName === 'represent') swap(e, 'object');
      else if (e.nodeName === 'chemicalproperty') { swap(e, 'BasisObjects'); swap(e, 'ChemicalPropertyDisplayID'); }
      else if (e.nodeName === 'bracketedgroup') swap(e, 'BracketedObjectIDs');
      else if (e.nodeName === 'objecttag') {
        const tagName = e.getAttribute('Name'), tagVal = e.getAttribute('Value');
        if (tagName && tagVal !== null) {
          const next = renameOwnTagValue(tagName, tagVal, renamed);
          if (next !== null) e.setAttribute('Value', next);
        }
      }
    }
  }

  private buildBond(b: Bond): Element {
    const e = this.el('b', { id: b.id });
    this.patchBond(e, b);
    return e;
  }

  /**
   * The label characters a bond meets (BeginAttach, EndAttach), with B and E: only while that
   * atom's label still has the character. `fileB` is the element's B as the file had it (before B
   * and E were written again here), which says whose index each attribute held. True when the
   * element changed.
   */
  private bondAttach(e: Element, b: Bond, fileB: string | null): boolean {
    // the file's own index for each atom it named (they go with their atoms, whichever end)
    const was = this.orig<Bond>('b', b.id);
    const fileIdx = new Map<number, string | null>();
    if (was) {
      const [first, second] = fileB !== null && fileB === this.nodeId(was.a2) ? [was.a2, was.a1] : [was.a1, was.a2];
      fileIdx.set(first, e.getAttribute('BeginAttach'));
      fileIdx.set(second, e.getAttribute('EndAttach'));
    }
    const attach = (atom: number, i: number | undefined): string | null => {
      const a = this.doc.atoms.get(atom), label = a?.label, oa = this.orig<Atom>('a', atom);
      // (an automatic label, such as HO, unchanged since it was read and still on this bond keeps
      // the file's own index)
      if (!label && a && oa && oa.label === label && oa.z === a.z && fileIdx.has(atom)) return fileIdx.get(atom) ?? null;
      if (!label) return null;
      // (counted in the text as the file has it, a charge in front too: +H3N)
      const n = a && this.source('a', atom, ['n']), t = n && this.child(n, 't');
      const lead = t ? chargelessSpan(t.textContent ?? '', a.charge).from : 0;
      if (i && i > 0 && i < [...label].length) return String(i + lead);
      return lead && fileIdx.get(atom) ? String(lead) : null;
    };
    let changed = false;
    // (an element left as the file had it from a wedge's wide end has B at our a2)
    const flipped = e.getAttribute('B') === this.nodeId(b.a2) && e.getAttribute('B') !== this.nodeId(b.a1);
    const begin = attach(b.a1, b.beginAttach), end = attach(b.a2, b.endAttach);
    for (const [k, v] of [['BeginAttach', flipped ? end : begin], ['EndAttach', flipped ? begin : end]] as const) {
      if (e.getAttribute(k) === v) continue;
      this.set(e, k, v);
      changed = true;
    }
    return changed;
  }

  /**
   * A ring drawn in perspective (a chair) is saved as it is drawn: its plain bonds get no wedges, so
   * it looks the same in every program (the maintainer's choice, which replaces the wedges written
   * for other programs before; coordinators #1629). A wedge an earlier version wrote on such a bond,
   * with our tag saying it is drawn plain here, is taken off when the file is saved again, also one
   * another program changed since, as the bond is drawn plain here. True when the element changed.
   */
  private shapeWedgeOff(e: Element, b: Bond): boolean {
    const tag = kids(e).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === BOND_LOOK_TAG);
    let ours = false;
    try { const v = JSON.parse(tag?.getAttribute('Value') ?? 'null'); ours = v?.display === 'solid' && WEDGE_WORDS.has(v.as); } catch { /* not ours */ }
    if (!tag || !ours) return false;
    e.removeChild(tag);
    if (b.display === 'solid') e.removeAttribute('Display');
    this.shapeWedgesOff = true;
    return true;
  }

  /** A bond's line width, and the spacings of a structure at its own settings. */
  private bondWidthAttrs(e: Element, b: Bond): void {
    // (its scale is read back from it and the drawing's line width as the file has that: to four decimals where two
    // would change it, or a label placed for that scale is no longer known as its own, ownStereoLabel)
    this.set(e, 'LineWidth', b.s && b.s !== 1 ? fine(b.s * this.docLineWidth()) : null);
    // a structure at its own settings: ChemDraw keeps all of them on each bond, so new bonds and
    // its Drawing Settings match the structure
    const own = (b.s !== undefined && b.s !== 1) || b.boldWidth !== undefined || b.hashSpacing !== undefined || b.marginWidth !== undefined || b.bondLength !== undefined || b.bondSpacing !== undefined;
    const w = bondWidths(this.doc.style, b);
    if (own && !e.hasAttribute('LineWidth')) e.setAttribute('LineWidth', fine(w.lineWidth === this.doc.style.lineWidth ? this.docLineWidth() : w.lineWidth));
    this.set(e, 'BoldWidth', own ? f2(w.boldWidth) : null);
    this.set(e, 'HashSpacing', own ? f2(w.hashSpacing) : null);
    this.set(e, 'MarginWidth', own ? f2(w.marginWidth) : null);
    this.set(e, 'BondLength', own ? f2(w.bondLength) : null);
    this.set(e, 'BondSpacing', own ? String(+w.bondSpacing.toFixed(2)) : null);
  }

  private patchBond(e: Element, kept: Bond, was?: Bond | null): void {
    // (a hybrid's bond goes out as it is drawn, its own order in our tag)
    const b = asHybrid(kept), o = was && asHybrid(was);
    const fileB = e.getAttribute('B');
    e.setAttribute('B', this.nodeId(b.a1));
    e.setAttribute('E', this.nodeId(b.a2));
    this.bondAttach(e, b, fileB);
    // a bond read from a file whose order and look haven't changed keeps ChemDraw's own words for
    // them (orders such as 2.5), which we don't draw
    // (and one whose ChemDraw order was let go, though changed back to the order it was drawn as: 2.5 made
    // triple, then double again, is a double bond now)
    if (!o || o.order !== b.order || o.display !== b.display || !o.plain !== !b.plain || !o.circle !== !b.circle || o.line2 !== b.line2 || o.fileOrder !== b.fileOrder) {
      // ChemDraw draws Order="1.5" alone as one line, and with a dashed second line (Display2 Dash)
      // as its dashed aromatic bond, as it saves one; one-line and ring-circle aromatic bonds are 1.5 alone
      const dashed = b.order === 1.5 && !b.circle && !b.plain && b.display !== 'dative';
      // what ChemDraw 25 keeps but draws its own way goes to it as its nearest look, and is ours
      // again from our tag: hydrogen and ionic bonds dashed, a wavy wedge wavy (it drops their own
      // Order and Display), a bold or hashed second line plain (it drops those Display2s), and a
      // dashed second line as its Display2 Dash (it saves that back as aromatic)
      const look: { display?: string; line2?: string; order?: number } = {};
      let display = DISPLAY[b.display] ?? null;
      if (b.display === 'hydrogen' || b.display === 'ionic') { display = 'Dash'; look.display = b.display; }
      else if (b.display === 'wavyWedge') { display = 'Wavy'; look.display = b.display; }
      // (a triple bond's dashed third line only in our tag: ChemDraw has none, and draws a plain triple bond)
      const line2 = (b.order === 2 || b.order === 3) && b.display !== 'dative' && !look.display ? b.line2 : undefined;
      if (line2) look.line2 = line2;
      // (a dative, hydrogen or ionic look takes the place of a partial bond's order)
      if (b.order === PARTIAL && (b.display === 'dative' || b.display === 'hydrogen' || b.display === 'ionic')) look.order = PARTIAL;
      this.set(e, 'Order', b.display === 'dative' ? 'dative' : b.display === 'hydrogen' || b.display === 'ionic' ? null : (b.fileOrder && fileOrderShown(b.fileOrder) === b.order ? b.fileOrder : orderAttr(b.order)));
      this.set(e, 'Display', display);
      this.set(e, 'Display2', dashed || (b.order === 2 && line2 === 'dash') ? 'Dash' : null);
      for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === BOND_LOOK_TAG) e.removeChild(c);
      if (look.display || look.line2 || look.order) e.appendChild(this.el('objecttag', { TagType: 'String', Name: BOND_LOOK_TAG, Value: JSON.stringify(look), Visible: 'no' }));
    }
    // a wedge the file had from its wide end (WedgeEnd and the like) was read with its ends
    // swapped, and B and E are written above in our order (narrow end first): its file words
    // say so too, or the stereocentre would be at the other end
    const fileDisplay = e.getAttribute('Display');
    if (fileDisplay && /^(Wedge|WedgedHash|HollowWedge|WavyWedge)End$/.test(fileDisplay)) e.setAttribute('Display', fileDisplay.replace(/End$/, 'Begin'));
    // (ChemDraw's Right is on the left of B to E as drawn, y running down)
    const dp = b.order === 2 || b.order === 1.5 || (b.order === 3 && b.line2) ? { left: 'Right', right: 'Left', center: 'Center', auto: null }[b.dpos] : null;
    this.set(e, 'DoublePosition', dp);
    this.set(e, 'color', this.colorAttr(b.color));
    this.bondWidthAttrs(e, b);
    this.set(e, 'IgnoreWarnings', b.ignoreWarnings ? 'yes' : null);
    this.ignoredTag(e, b);
    e.removeAttribute('BondCircularOrdering');
    // a hapto bond drawn to each atom (ChemDraw draws it to the middle)
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === SPOKES_TAG) e.removeChild(c);
    if (b.spokes) e.appendChild(this.el('objecttag', { TagType: 'String', Name: SPOKES_TAG, Value: 'yes', Visible: 'no' }));
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === FACE_GUESSED_TAG) e.removeChild(c);
    if (b.faceGuessed) e.appendChild(this.el('objecttag', { TagType: 'String', Name: FACE_GUESSED_TAG, Value: 'yes', Visible: 'no' }));
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === HYBRID_TAG) e.removeChild(c);
    if (kept.hybrid) e.appendChild(this.el('objecttag', { TagType: 'String', Name: HYBRID_TAG, Value: hybridBondTag(kept), Visible: 'no' }));
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === SHAPE_WAVY_TAG) e.removeChild(c);
    if (b.shapeWavy && b.display === 'wavy') e.appendChild(this.el('objecttag', { TagType: 'String', Name: SHAPE_WAVY_TAG, Value: 'yes', Visible: 'no' }));
    this.bondStereo(e, b, true);
    // an older mark for ring circles (the circle is now written as ChemDraw draws it, see writeRingCircles)
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === CIRCLE_TAG) e.removeChild(c);
    this.highlightTag(e, b.highlight, b.hl);
  }

  // ------------------------------------------------------------------ captions, arrows, shapes

  private writeCaption(c: Caption): void {
    const e = this.source('c', c.id, ['t']);
    const o = this.orig<Caption>('c', c.id);
    // (turned text from an older file of ours, with only our tag, gets ChemDraw's turn too)
    const unturned = !!c.rot && !e?.hasAttribute('RotationAngle');
    if (e && o) {
      if (unturned) this.fillCaption(e, c);
      else if (sameExcept(c, o, [])) return;
      else if (sameExcept(c, o, ['x', 'y'])) shift(e, c.x - o.x, c.y - o.y);
      else this.fillCaption(e, c);
    } else {
      const t = this.el('t', { id: c.id });
      this.fillCaption(t, c);
      this.page.appendChild(t);
    }
    this.changed = true;
  }

  private fillCaption(t: Element, c: Caption): void {
    for (const ch of kids(t)) {
      if (ch.nodeName === 's' || (ch.nodeName === 'objecttag' && [TEXT_TAG, ATTACH_TAG, IGNORE_TAG, TURN_TAG, FROM_P_TAG, CHEM_TAG, RESULTS_TAG].includes(ch.getAttribute('Name') ?? ''))) t.removeChild(ch);
    }
    const def = this.doc.style.captionSize;
    // lists and paragraph formatting are written as ChemDraw can show them, with a tag to read them back
    const { runs, tag } = runsForChemDraw(c);
    let maxSize = 0;
    let stored = '';
    for (const r of runs) {
      const size = r.size ?? def;
      maxSize = Math.max(maxSize, size);
      // Greek letters and signs that an ordinary font can't hold go in the Symbol font, as ChemDraw does
      for (const piece of toSymbolPieces(r.text, r.symbolFont)) {
        const s = this.el('s', { font: this.fontId(piece.symbol ? 'Symbol' : r.font ?? (this.doc.style.captionFont || 'Arial')), size: f2(size).replace(/\.00$/, ''), color: this.colorAttr(r.color) ?? '0', face: faceOf(r) });
        s.textContent = piece.text;
        t.appendChild(s);
        stored += piece.text;
      }
    }
    if (tag) t.appendChild(this.el('objecttag', { TagType: 'String', Name: TEXT_TAG, Value: JSON.stringify(tag), Visible: 'no' }));
    if (c.attach) {
      const on = c.attach.atoms.find((id) => this.doc.atoms.has(id));
      const a = on === undefined ? undefined : this.doc.atoms.get(on);
      t.appendChild(this.el('objecttag', { TagType: 'String', Name: ATTACH_TAG, Value: attachTag(c.attach, a && this.nodeId(a.id), a && sub(c, a)), Visible: 'no' }));
    }
    if (c.ignoreWarnings) t.appendChild(this.el('objecttag', { TagType: 'String', Name: IGNORE_TAG, Value: 'yes', Visible: 'no' }));
    this.ignoredTag(t, c);
    if (c.results) t.appendChild(this.el('objecttag', { TagType: 'String', Name: RESULTS_TAG, Value: 'yes', Visible: 'no' }));
    // text read as chemistry is marked for ChemDraw (Interpret Chemically); a choice made by hand is kept for us
    if (c.chem !== undefined) t.appendChild(this.el('objecttag', { TagType: 'String', Name: CHEM_TAG, Value: c.chem ? 'yes' : 'no', Visible: 'no' }));
    this.set(t, 'InterpretChemically', captionSpecies(this.doc, c) ? 'yes' : null);
    // (the turn is RotationAngle alone: a turn tag would outlive a turn changed in ChemDraw)
    const fixed = c.lineHeight ?? (c.lineSpacing && c.lineSpacing !== 1 ? SINGLE * c.lineSpacing * maxSize : undefined);
    // the text as it is drawn: wrapped to the box with the app's text widths (Arial's by default)
    const lay = layoutText({ runs, justify: c.justify, wrap: c.wrap, width: c.width, lineHeight: fixed, inkLines: c.inkLines }, def, this.opts.textMeasure ?? ((text, size, _f, style) => arialWidth(text, size, /bold/.test(style))));
    const width = lay.boxWidth;
    // p is the middle or the right end of centered or right-aligned text, along it as it is turned
    const along = c.justify === 'center' ? width / 2 : c.justify === 'right' ? width : 0, turn = ((c.rot ?? 0) * Math.PI) / 180;
    t.setAttribute('p', pt({ x: c.x + along * Math.cos(turn), y: c.y + along * Math.sin(turn) }));
    if (c.rot && along) t.appendChild(this.el('objecttag', { TagType: 'String', Name: FROM_P_TAG, Value: 'yes', Visible: 'no' }));
    // the box ChemDraw reads lined-up text from; a text box's lines are placed from p and its width
    let x1 = 0, x2 = width;
    if (c.wrap !== undefined) {
      x1 = Infinity; x2 = -Infinity;
      for (const l of lay.lines) for (const g of l.pieces) { x1 = Math.min(x1, g.x); x2 = Math.max(x2, g.x + g.w); }
      if (x1 > x2) x1 = x2 = 0;
    }
    const last = lay.lines[lay.lines.length - 1];
    const flat = { x1: c.x + x1, y1: c.y - maxSize * CAP, x2: c.x + x2, y2: c.y + last.y + maxSize * 0.2 };
    t.setAttribute('BoundingBox', box(c.rot ? turnedBox(flat, c, c.rot) : flat));
    // turned text: ChemDraw's angle, clockwise on the page about the text's origin, in 1/65536 degree
    // (text reading up the page is 270°, 17694720, in a ChemDraw 25 save)
    this.set(t, 'RotationAngle', c.rot ? String(Math.round((((c.rot % 360) + 360) % 360) * 65536)) : null);
    this.set(t, 'Justification', c.justify === 'left' ? null : c.justify === 'center' ? 'Center' : c.justify === 'right' ? 'Right' : 'Full');
    this.set(t, 'CaptionJustification', null);
    this.set(t, 'WordWrapWidth', c.wrap !== undefined ? f2(c.wrap) : null);
    // ChemDraw lists where each line starts after the first, then the length (in bytes of the text
    // as stored); without the list it drops blank lines.
    const starts = lay.lines.slice(1).map((l) => utf8Length(stored.slice(0, l.start)));
    starts.push(utf8Length(stored));
    // ChemDraw's variable spacing (lines as close as their ink lets them) is CaptionLineHeight
    // "variable" with no LineHeight; LineHeight "auto" is its looser single spacing
    const ink = !!c.inkLines && fixed === undefined;
    // (on one line too: with no line height ChemDraw's text is read as variable, and a line added later would close up)
    this.set(t, 'LineHeight', fixed ? f2(fixed) : !ink ? 'auto' : null);
    // ChemDraw 25 writes a set line height here too, and its CDX reader spaces lines by this one
    if (fixed) this.set(t, 'CaptionLineHeight', f2(fixed));
    else if (ink) this.set(t, 'CaptionLineHeight', 'variable');
    else if (Number.isFinite(Number(t.getAttribute('CaptionLineHeight')))) this.set(t, 'CaptionLineHeight', null);
    this.set(t, 'LineStarts', starts.length > 1 ? starts.join(' ') : null);
  }

  private writeArrow(r: Arrow): void {
    const o = this.orig<Arrow>('r', r.id);
    // an arrow an older ChemDraw kept only as a line or arc graphic: left as it is while unchanged,
    // otherwise made a ChemDraw arrow in its place (with its id, so schemes still find it), as
    // ChemDraw does
    const legacy = this.source('r', r.id, ['graphic']);
    if (legacy) {
      if (o && sameExcept(r, o, ['step', 'reagentFor', 'pin', 'textLook', 'kind']) && this.ownValue(r) === this.ownValue(o)) return;
      if (r.bez?.length || isElbow(r)) { this.writeCurveArrow(r, legacy, null); return; }
      const a = this.el('arrow', { id: legacy.getAttribute('id') ?? r.id });
      this.fillArrow(a, r);
      this.writeMorph(a, r);
      this.writePin(a, r);
      this.replaceSource('r', r.id, legacy, a);
      this.changed = true;
      return;
    }
    const e = this.source('r', r.id, ['arrow', 'curve']);
    // ChemDraw's arc along an ellipse stays its arc arrow while its shape is the one read
    if (e?.nodeName === 'arrow' && o?.bez?.length && e.hasAttribute('AngularSize') && deepEqual(r.bez, o.bez) && this.writeEllipseArrow(e, r, o)) return;
    // an S-shaped arrow is a ChemDraw curve (and one made back into an arc, an arrow again)
    // (and an elbow connector, which ChemDraw gets as a curve along its bends)
    if (r.bez?.length || isElbow(r) || e?.nodeName === 'curve') { this.writeCurveArrow(r, e, o); return; }
    if (e && o) {
      if (!deepEqual(r.morph, o.morph)) { this.writeMorph(e, r); this.changed = true; }
      if (this.ownValue(r) !== this.ownValue(o)) { this.writePin(e, r); this.changed = true; }
      if (sameExcept(r, o, ['step', 'reagentFor', 'morph', 'pin', 'textLook', 'kind'])) return;
      const d = { x: r.tail.x - o.tail.x, y: r.tail.y - o.tail.y };
      const moved = { ...o, tail: r.tail, head: { x: o.head.x + d.x, y: o.head.y + d.y } };
      if (sameExcept(r, moved, ['step', 'reagentFor', 'morph', 'pin', 'textLook', 'kind'])) {
        shift(e, d.x, d.y);
        for (const g of this.legacyOf(e)) shift(g, d.x, d.y);
      } else {
        this.fillArrow(e, r);
        this.updateLegacyArrow(e, r);
      }
    } else {
      const a = this.el('arrow', { id: r.id });
      this.fillArrow(a, r);
      this.writeMorph(a, r);
      this.writePin(a, r);
      this.page.appendChild(a);
    }
    this.changed = true;
  }

  /**
   * A ChemDraw arc arrow along an ellipse (read as Bézier pieces along it), written back as that
   * arc: its ellipse moved, turned and scaled with its ends, its other settings as they are here.
   * False when it can't be (its ends have met): it is then written as a curve.
   */
  private writeEllipseArrow(e: Element, r: Arrow, o: Arrow): boolean {
    const ox = o.head.x - o.tail.x, oy = o.head.y - o.tail.y, d2 = ox * ox + oy * oy;
    if (d2 < 1e-9) return false;
    if (!deepEqual(r.morph, o.morph)) { this.writeMorph(e, r); this.changed = true; }
    if (this.ownValue(r) !== this.ownValue(o)) { this.writePin(e, r); this.changed = true; }
    if (sameExcept(r, o, ['step', 'reagentFor', 'morph', 'pin', 'textLook', 'kind'])) return true;
    // the move taking the old ends to the new (complex numbers: z -> tail + (z - oldTail) k)
    const rx = r.head.x - r.tail.x, ry = r.head.y - r.tail.y;
    const kx = (rx * ox + ry * oy) / d2, ky = (ry * ox - rx * oy) / d2;
    const T = (p: number[]): Vec => {
      const dx = p[0] - o.tail.x, dy = p[1] - o.tail.y;
      return { x: r.tail.x + dx * kx - dy * ky, y: r.tail.y + dx * ky + dy * kx };
    };
    const xyz = (k: string) => nums(e.getAttribute(k));
    const [c, ma, mi] = ['Center3D', 'MajorAxisEnd3D', 'MinorAxisEnd3D'].map(xyz);
    if ([c, ma, mi].some((p) => p.length < 2 || p.some((v) => !Number.isFinite(v)))) return false;
    // (half an ellipse an earlier version of this program saved gets the sign of its side: savedHalfWay)
    const was = e.getAttribute('AngularSize'), now = isOwnFile(this.root) && Math.abs(Math.abs(Number(was)) - 180) <= 0.5 ? arrowEllipse(r)?.angularSize : undefined;
    const angular = now !== undefined && now * Number(was) < 0 ? String(-Number(was)) : was;
    this.fillArrow(e, { ...r, sweep: 0, bez: undefined });
    const center = T(c);
    this.set(e, 'Center3D', pt3(center));
    this.set(e, 'MajorAxisEnd3D', pt3(T(ma)));
    this.set(e, 'MinorAxisEnd3D', pt3(T(mi)));
    this.set(e, 'AngularSize', angular);
    const pts = bezPoints(r);
    if (pts) {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), pad = r.headWidth;
      this.set(e, 'BoundingBox', box({ x1: minOf(xs) - pad, y1: minOf(ys) - pad, x2: maxOf(xs) + pad, y2: maxOf(ys) + pad }));
    }
    for (const g of this.legacyOf(e)) {
      g.setAttribute('BoundingBox', g.getAttribute('GraphicType') === 'Arc' ? `${pt(r.head)} ${pt(center)}` : `${pt(r.head)} ${pt(r.tail)}`);
    }
    this.changed = true;
    return true;
  }

  /**
   * An S-shaped arrow as a ChemDraw curve with arrowheads (each point with its handles either
   * side), its heads kept as they are here in a tag. An arrow saved as a curve and now a plain
   * arc becomes an arrow again, in the curve's place.
   */
  private writeCurveArrow(r: Arrow, e: Element | null, o: Arrow | null): void {
    if (e && o && sameExcept(r, o, ['step', 'reagentFor', 'morph', 'pin', 'textLook', 'kind']) && this.ownValue(r) === this.ownValue(o)) {
      if (!deepEqual(r.morph, o.morph)) { this.writeMorph(e, r); this.changed = true; }
      return;
    }
    // still the arc of an ellipse ChemDraw drew (moved, turned or scaled whole): its arc arrow again,
    // whose head and line ChemDraw draws its own way, not a curve
    const ell = isElbow(r) ? null : arrowEllipse(r);
    const pts = ell ? null : isElbow(r) ? elbowBez(r, turnsIn(this.doc.shapes)) : bezPoints(r);
    const el = this.el(pts ? 'curve' : 'arrow', { id: (e?.nodeName === 'graphic' && e.getAttribute('id')) || r.id });
    if (ell) {
      this.fillArrow(el, { ...r, sweep: 0, bez: undefined });
      this.set(el, 'Center3D', pt3(ell.center));
      this.set(el, 'MajorAxisEnd3D', pt3(ell.major));
      this.set(el, 'MinorAxisEnd3D', pt3(ell.minor));
      this.set(el, 'AngularSize', f2(ell.angularSize).replace(/\.?0+$/, ''));
      const all = bezPoints(r) ?? [r.tail, r.head];
      const xs = all.map((p) => p.x), ys = all.map((p) => p.y), pad = r.headWidth;
      this.set(el, 'BoundingBox', box({ x1: minOf(xs) - pad, y1: minOf(ys) - pad, x2: maxOf(xs) + pad, y2: maxOf(ys) + pad }));
      this.writeMorph(el, r);
    } else if (pts) {
      const n = (pts.length - 1) / 3;
      const knots: Vec[] = [];
      for (let i = 0; i <= n; i++) knots.push(i ? pts[3 * i - 1] : pts[0], pts[3 * i], i < n ? pts[3 * i + 1] : pts[3 * i]);
      const head = r.headStyle === 'full' ? 8 : r.headStyle !== 'none' ? 32 : 0;
      const tail = r.tailStyle === 'full' ? 16 : r.tailStyle !== 'none' ? 64 : 0;
      const kinds = head | tail | (r.line === 'dashed' ? 2 : r.line === 'bold' ? 4 : 0);
      const xs = knots.map((p) => p.x), ys = knots.map((p) => p.y);
      // the head's size and shape as ChemDraw keeps them on a curve (left out where they are its defaults)
      const lw = r.lineWidth ?? this.doc.style.lineWidth;
      const hs = Math.round((r.headLength / lw) * 100), aw = Math.round((r.headWidth / lw) * 100);
      const ht = r.headType === 'hollow' ? 'Hollow' : r.headType === 'angle' ? 'Angle' : 'Solid';
      for (const [k, v] of Object.entries({
        BoundingBox: box({ x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) }),
        color: this.colorAttr(r.color), LineWidth: r.lineWidth !== undefined ? f2(r.lineWidth) : null,
        CurvePoints: knots.map((p) => `${f2(p.x)} ${f2(p.y)}`).join(' '), CurveType: String(kinds),
        HeadSize: hs !== 1000 ? String(hs) : null, ArrowheadWidth: aw !== 250 ? String(aw) : null, ArrowheadType: ht !== 'Solid' ? ht : null,
        ArrowheadCenterSize: r.headCenter !== undefined && r.headType === 'solid' ? String(Math.round(hs * r.headCenter)) : null,
      })) this.set(el, k, v);
      // (with the CurveType and head written beside it: heads, dashes or head sizes changed in
      // ChemDraw win over the tag)
      // (and its no-go cross or hash and dipole stroke, which a ChemDraw curve has no attribute for)
      const look = { headStyle: r.headStyle, tailStyle: r.tailStyle, headType: r.headType, line: r.line, headLength: r.headLength, headWidth: r.headWidth,
        ...(r.noGo ? { noGo: true, ...(r.noGoKind === 'hash' ? { noGoKind: 'hash' } : {}) } : {}), ...(r.dipole ? { dipole: true } : {}),
        // (an equilibrium arrow's two half-headed shafts, or a double shaft's spacing)
        ...(r.equilibrium ? { equilibrium: true } : r.shaftSpacing ? { shaftSpacing: r.shaftSpacing } : {}),
        ...(r.headCenter !== undefined ? { headCenter: r.headCenter } : {}), ...(r.line === 'bold' && r.boldWidth !== undefined ? { boldWidth: r.boldWidth } : {}), ...(r.line === 'dashed' && r.hashSpacing !== undefined ? { hashSpacing: r.hashSpacing } : {}),
        seen: { curveType: kinds, head: `${hs} ${aw} ${ht}`, ...(r.headCenter !== undefined && r.headType === 'solid' ? { center: true } : {}) } };
      el.appendChild(this.el('objecttag', { TagType: 'String', Name: CURVE_ARROW_TAG, Value: JSON.stringify(look), Visible: 'no' }));
      this.writeMorph(el, r);
    } else {
      this.fillArrow(el, r);
      this.writeMorph(el, r);
    }
    this.writePin(el, r);
    if (e?.parentNode) {
      if (e.nodeName === 'arrow') this.removeLegacyArrow(e);
      this.replaceSource('r', r.id, e, el);
    } else this.page.appendChild(el);
    this.changed = true;
  }

  /** An arrow's pins as saved (atoms by node id), or '' when it has none: to see whether they changed. */
  private pinValue(r: Arrow): string {
    if (!r.pin) return '';
    const v: Record<string, unknown> = {};
    for (const end of ['tail', 'head'] as const) {
      const p = r.pin[end];
      if (p) v[end] = { on: p.on, ref: p.ref.map((id) => this.nodeId(id)), at: [Math.round(p.at.x * 1e4) / 1e4, Math.round(p.at.y * 1e4) / 1e4], hand: p.hand, ...(p.len ? { len: Math.round(p.len * 1e4) / 1e4 } : {}), ...(p.dir ? { dir: [Math.round(p.dir.x * 1e4) / 1e4, Math.round(p.dir.y * 1e4) / 1e4] } : {}), ...(p.turn ? { turn: [Math.round(p.turn.x * 1e6) / 1e6, Math.round(p.turn.y * 1e6) / 1e6] } : {}), ...(p.dir3 ? { dir3: p.dir3 } : {}), ...(p.right3 ? { right3: p.right3 } : {}) };
    }
    return JSON.stringify(v);
  }

  /** What an arrow's ends are stuck to, so they still follow their structure when the file is opened here again (and its own text settings). */
  private writePin(e: Element, r: Arrow): void {
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && (c.getAttribute('Name') === PIN_TAG || c.getAttribute('Name') === ARROW_LOOK_TAG)) e.removeChild(c);
    const v = this.pinValue(r);
    if (v) e.appendChild(this.el('objecttag', { TagType: 'String', Name: PIN_TAG, Value: v, Visible: 'no' }));
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === GLUE_TAG) e.removeChild(c);
    const glue = this.glueValue(r);
    if (glue) e.appendChild(this.el('objecttag', { TagType: 'String', Name: GLUE_TAG, Value: glue, Visible: 'no' }));
    const look = this.lookValue(r);
    if (look) e.appendChild(this.el('objecttag', { TagType: 'String', Name: ARROW_LOOK_TAG, Value: look, Visible: 'no' }));
  }

  /**
   * A connector's glue and bends as saved (audit G1-09): the shapes its ends are stuck to (by
   * their ids in this file) and connection points, whether it bends at right angles, and its ends
   * as written (moved in ChemDraw, the connector is read as ChemDraw has it). '' for none.
   */
  private glueValue(r: Arrow): string {
    const end = (g: Arrow['from']) => {
      const id = g && this.stepRef(`s${g.shape}`);
      return id && g ? { shape: id, port: g.port } : undefined;
    };
    const from = end(r.from), to = end(r.to);
    if (!from && !to && !isElbow(r)) return '';
    const p = (v: Vec) => [+v.x.toFixed(2), +v.y.toFixed(2)];
    return JSON.stringify({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(isElbow(r) ? { elbow: true } : {}), seen: { tail: p(r.tail), head: p(r.head) } });
  }

  /** An arrow's own text settings and its kind chosen by hand, as its tag saves them ('' for none). */
  private lookValue(r: Arrow): string {
    return r.textLook || r.kind ? JSON.stringify({ ...r.textLook, ...(r.kind ? { kind: r.kind } : {}) }) : '';
  }

  /** An arrow's pins and own text settings as saved: to see whether either changed. */
  private ownValue(r: Arrow): string {
    return this.pinValue(r) + '|' + this.lookValue(r) + '|' + this.glueValue(r);
  }

  /** The step's animation settings, with atoms named by their nodes' ids in this file. */
  private writeMorph(e: Element, r: Arrow): void {
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === MORPH_TAG) e.removeChild(c);
    const m = r.morph;
    if (!m) return;
    e.appendChild(this.el('objecttag', { TagType: 'String', Name: MORPH_TAG, Value: this.morphValue(m, true)!, Visible: 'no' }));
  }

  /**
   * A step's pairing as a tag's value, atoms by their nodes' ids: pairs, shifts and slides naming
   * an atom that is gone are left out (null when nothing is left, unless `always`).
   */
  private morphValue(m: MorphStep, always = false): string | null {
    const n = (id: number) => this.nodeId(id);
    const live = (ids: number[]) => ids.every((id) => this.doc.atoms.has(id));
    const v: Record<string, unknown> = {};
    const pairs = (m.pairs ?? []).filter(live), shifts = (m.shifts ?? []).filter(live), slides = (m.slides ?? []).filter((s) => s.every(live));
    if (pairs.length) v.pairs = pairs.map(([a, b]) => [n(a), n(b)]);
    if (m.exact) v.exact = true;
    if (shifts.length) v.shifts = shifts.map(([a, b, c]) => [n(a), n(b), n(c)]);
    if (slides.length) v.slides = slides.map(([[a, b], [c, d]]) => [[n(a), n(b)], [n(c), n(d)]]);
    return always || v.pairs || v.shifts || v.slides ? JSON.stringify(v) : null;
  }

  /** Marks a dashed line that has this program's own dashes (no HashSpacing) where the file, being another program's, doesn't say so. */
  private ownDash(e: Element, own: boolean): void {
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === DASH_TAG) e.removeChild(c);
    if (own && !isOwnFile(this.root)) e.appendChild(this.el('objecttag', { TagType: 'String', Name: DASH_TAG, Value: 'yes', Visible: 'no' }));
  }

  private fillArrow(e: Element, r: Arrow): void {
    this.ownDash(e, r.line === 'dashed' && r.hashSpacing === undefined);
    const lw = r.lineWidth ?? this.doc.style.lineWidth;
    const headName = (h: Arrow['headStyle']) => (h === 'full' ? 'Full' : h === 'halfLeft' ? 'HalfLeft' : h === 'halfRight' ? 'HalfRight' : null);
    const headSize = Math.round((r.headLength / lw) * 100);
    const attrs: Record<string, string | number | null> = {
      FillType: 'None',
      ArrowheadHead: headName(r.headStyle),
      ArrowheadTail: headName(r.tailStyle),
      ArrowheadType: r.headType === 'hollow' ? 'Hollow' : r.headType === 'angle' ? 'Angle' : 'Solid',
      HeadSize: headSize,
      // the notch as read, or ours (3/4 of the head; ChemDraw takes a missing one as 7/8)
      ArrowheadCenterSize: Math.round(headSize * (r.headCenter ?? 0.75)),
      ArrowheadWidth: Math.round((r.headWidth / lw) * 100),
      LineType: r.line === 'dashed' ? 'Dashed' : r.line === 'bold' ? 'Bold' : r.line === 'wavy' ? 'Wavy' : null,
      BoldWidth: r.line === 'bold' && r.boldWidth !== undefined ? f2(r.boldWidth) : null,
      HashSpacing: r.line === 'dashed' && r.hashSpacing !== undefined ? f2(r.hashSpacing) : null,
      NoGo: r.noGo ? (r.noGoKind === 'hash' ? 'Hash' : 'Cross') : null,
      Dipole: r.dipole ? 'yes' : null,
      ArrowShaftSpacing: r.equilibrium ? 300 : r.shaftSpacing ? Math.round((r.shaftSpacing / lw) * 100) : null,
      LineWidth: r.lineWidth !== undefined ? f2(r.lineWidth) : null,
      color: this.colorAttr(r.color),
      Head3D: pt3(r.head),
      Tail3D: pt3(r.tail),
    };
    let x1 = Math.min(r.head.x, r.tail.x), y1 = Math.min(r.head.y, r.tail.y), x2 = Math.max(r.head.x, r.tail.x), y2 = Math.max(r.head.y, r.tail.y);
    if (r.sweep) {
      const { center, radius } = arcCenter(r.tail, r.head, r.sweep);
      attrs.Center3D = pt3(center);
      attrs.MajorAxisEnd3D = pt3({ x: center.x + radius, y: center.y });
      attrs.MinorAxisEnd3D = pt3({ x: center.x, y: center.y + radius });
      attrs.AngularSize = f2(-r.sweep / DEG);
      x1 = center.x - radius; y1 = center.y - radius; x2 = center.x + radius; y2 = center.y + radius;
    } else {
      // ChemDraw also stores these for straight arrows
      const c = { x: (r.head.x + r.tail.x) / 2, y: (r.head.y + r.tail.y) / 2 };
      const L = Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y);
      attrs.Center3D = pt3(c);
      attrs.MajorAxisEnd3D = pt3({ x: c.x + L, y: c.y });
      attrs.MinorAxisEnd3D = pt3({ x: c.x, y: c.y + L });
      attrs.AngularSize = null;
    }
    const pad = r.headWidth;
    attrs.BoundingBox = box({ x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad });
    for (const [k, v] of Object.entries(attrs)) this.set(e, k, v);
  }

  /** An oval's damaged box (not four numbers, or one no page reaches), which was read by its center and axes instead, written as it was read. */
  private mendBox(e: Element, o: Shape): void {
    const was = placesOf(e.getAttribute('BoundingBox'));
    if (!e.hasAttribute('BoundingBox') || !e.hasAttribute('Center3D') || (was.length === 4 && was.every((v) => Math.abs(v) < MAX_PLACE))) return;
    e.setAttribute('BoundingBox', box(o));
    this.changed = true;
  }

  private writeShape(s: Shape): void {
    if (s.cdObject && s.kind === 'picture') { this.writeCdObject(s, s.cdObject); return; }
    if (s.kind === 'table') { this.writeTable(s); return; }
    if (s.kind === 'ring' && this.writeRingArea(s)) return;
    if (s.kind === 'geo' && (isPathId(s.geo) || isPenId(s.geo)) && !isCompoundPathId(s.geo) && this.writePathCurve(s)) return;
    if (s.kind === 'geo' || s.kind === 'ring') { this.writeGeo(s); return; }
    const pic = s.picture || s.kind === 'picture';
    const names = pic ? ['embeddedobject'] : ['graphic'];
    const e = this.source('s', s.id, names);
    const o = this.orig<Shape>('s', s.id);
    if (e && o) {
      // (a lone pair's pin is worked out again when the file is opened)
      // (a picture the file holds only in this program's own form: a CDX file, which can't, gets a PNG of it)
      if (this.opts.cdx && s.kind === 'picture' && s.src && !PICTURE_FORMATS.some((k) => e.hasAttribute(k))) { this.fillPicture(e, s, true); this.changed = true; return; }
      if (s.kind === 'oval') this.mendBox(e, o);
      // (the data of a picture that another program has put its own in the place of goes: left, it would say a gray box is
      // there, and the old picture would come back once this one is moved)
      let data = s.kind === 'picture' && o.src ? keptPicture(e) : undefined;
      if (data && data.getAttribute('Value') !== o.src) { e.removeChild(data); data = undefined; this.changed = true; }
      // (a picture saved as a gray box while it was still loading: its PNG goes in once there is one)
      if (s.kind === 'picture' && s.src && s.src === o.src && data && this.pngOf(s)) { this.fillPicture(e, s, true); this.changed = true; return; }
      if (sameExcept(s, o, ['pin'])) return;
      const dx = s.x1 - o.x1, dy = s.y1 - o.y1;
      if (sameExcept(s, { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy }, ['pin'])) shift(e, dx, dy);
      else if (s.kind === 'picture') this.fillPicture(e, s, o.src !== s.src);
      else if (!s.picture) this.fillShape(e, s);
    } else if (pic) {
      // a copied stand-in for a picture this program can't show has no picture to write
      if (s.picture || !s.src) return;
      const g = this.el('embeddedobject', { id: s.id });
      this.fillPicture(g, s, true);
      this.page.appendChild(g);
    } else {
      const g = this.el('graphic', { id: s.id });
      this.fillShape(g, s);
      // circled charges and lone pairs belong with their structure; a circled charge also
      // names the atom whose charge it shows, so ChemDraw leaves the charge off that label
      const owner = s.kind === 'symbol' ? this.chargeOwner(s) : null;
      if (owner) g.appendChild(this.el('represent', { attribute: 'Charge', object: this.nodeId(owner.id) }));
      // a radical's dot names its radical atom, as ChemDraw's does
      const radical = !owner && s.kind === 'symbol' && s.symbol === 'Electron' ? this.radicalOwner(s) : null;
      if (radical) g.appendChild(this.el('represent', { attribute: 'Radical', object: this.nodeId(radical.id) }));
      // (a chiral flag goes in the fragment of the structure it is the flag of, as ChemDraw keeps it: stuck to its
      // structure, else the one the molfile gives it (flagOwners), never merely the nearest; one that is no structure's
      // stays on the page)
      const flag = s.kind === 'symbol' && !!CHIRAL_FLAGS[s.symbol ?? ''];
      // (a hidden flag is no structure's, as flagOwners has it, so it stays on the page: ChemDraw would show it)
      const flagHome = flag ? s.hidden || s.ole?.hidden ? null : (s.pin?.on === 'atom' ? this.fragOfAtom.get(s.pin.ref[0]) : undefined) ?? this.flagFragment(s) : null;
      const host = owner || radical ? this.fragOfAtom.get((owner ?? radical)!.id) ?? null : flag ? flagHome : s.kind === 'symbol' ? this.nearestFragment(s) : null;
      (host ?? this.page).appendChild(g);
    }
    this.changed = true;
  }

  /**
   * A ChemDraw TLC plate or spectrum (chemdraw-objects.ts): the ChemDraw object itself, never its
   * picture, so ChemDraw can still edit it. One read from this file stays where it is, moved or
   * sized with its picture; a copy is the object as read, with new ids, put where its picture is.
   * (Nothing else about the picture is written: its crop, look or turn are only shown here.)
   */
  private writeCdObject(s: Shape, cd: CdObject): void {
    const e = this.source('s', s.id, CD_OBJECTS);
    const o = this.orig<Shape>('s', s.id);
    if (!(e && o) && !(Array.isArray(cd.box) && cd.box.length === 4 && typeof cd.xml === 'string')) return;
    const [ox1, oy1, ox2, oy2] = e && o ? [o.x1, o.y1, o.x2, o.y2] : cd.box;
    // a plate turned here is turned in the file too (its corners say how it lies); a spectrum can't be
    const turn = cd.kind === 'tlcplate' ? (s.rot ?? 0) - (e && o ? o.rot ?? 0 : 0) : 0;
    const stretch = boxMap({ x1: ox1, y1: oy1, x2: ox2, y2: oy2 }, s);
    const mid = shapeMid(s);
    const map = stretch && ((x: number, y: number): [number, number] => {
      const [a, b] = stretch(x, y);
      const q = turnAbout({ x: a, y: b }, mid, turn);
      return [q.x, q.y];
    });
    if (e && o) {
      if (o.x1 === s.x1 && o.y1 === s.y1 && o.x2 === s.x2 && o.y2 === s.y2 && !turn) return;
      if (map) moveCdObject(e, map);
      this.changed = true;
      return;
    }
    let el: Element;
    try {
      // (as above: withoutDoctype)
      const parsed = new DOMParser().parseFromString(withoutDoctype(cd.xml), 'application/xml').documentElement;
      if (!CD_OBJECTS.includes(parsed.nodeName) || parsed.getElementsByTagName('parsererror').length) return;
      el = this.x.importNode(parsed, true) as Element;
    } catch {
      return;
    }
    for (const k of [el, ...descendants(el)]) if (k.hasAttribute('id')) k.setAttribute('id', this.id());
    el.setAttribute('id', String(s.id));
    if (map) moveCdObject(el, map);
    this.page.appendChild(el);
    this.changed = true;
  }

  /**
   * A plain ring fill (one solid colour, nothing more) as ChemDraw's own ring fill: a
   * ColoredMolecularArea in the ring's structure, naming the bonds round the ring (BasisObjects)
   * and the colour (bgcolor). ChemDraw then keeps it on the ring as the ring is edited. Fills
   * ChemDraw can't show that way (shadows, patterns, shading, see-through) are written as a
   * filled outline instead (writeGeo). False when this fill isn't written this way.
   */
  private writeRingArea(s: Shape): boolean {
    const e = this.source('s', s.id, ['ColoredMolecularArea']);
    const o = this.orig<Shape>('s', s.id);
    const ring = s.ring?.every((id) => this.doc.atoms.has(id)) ? s.ring : null;
    const bonds = ring ? ringBonds(this.doc, ring) : [];
    const frag = ring ? this.fragOfAtom.get(ring[0]) : undefined;
    const ids = bonds.map((id) => this.bondEls.get(id)?.getAttribute('id'));
    const plain = s.filled && !s.fill && !s.pattern && !s.shadow && !s.transparency && !s.glow && !s.softEdge && !s.bevel && !s.reflection && !s.picFill
      && !(s.lineWidth && s.color) && ring && bonds.length === ring.length && frag && ring.every((id) => this.fragOfAtom.get(id) === frag) && ids.every(Boolean);
    if (!plain) {
      if (e) { e.parentNode?.removeChild(e); this.changed = true; }
      return false;
    }
    if (e && o && sameExcept(s, o, ['poly', 'x1', 'y1', 'x2', 'y2']) && e.parentElement === frag) return true;
    const g = e ?? this.el('ColoredMolecularArea', { id: s.id });
    if (!e) this.dropOtherSource('s', s.id, 'ColoredMolecularArea', g, false);
    this.set(g, 'bgcolor', this.colorIndex(fillInk(s), true));
    this.set(g, 'BasisObjects', ids.join(' '));
    if (g.parentElement !== frag) frag!.appendChild(g);
    this.changed = true;
    return true;
  }

  /**
   * A closed curve read from ChemDraw (a perspective ring's ellipse) written back as ChemDraw's
   * own closed curve, where it was (in its structure, when it was there). Each point is written
   * with its handle in before it and its handle out after it. False when the shape has more than
   * a curve can hold (text, effects): it is then written as a design shape. An open curve (the
   * Freeform pen's) is written the same way without Closed, its two ends with handles on themselves.
   */
  private writePathCurve(s: Shape): boolean {
    const e = this.source('s', s.id, ['curve']);
    const open = isPenId(s.geo);
    if (Object.entries(s).some(([k, v]) => v !== undefined && v !== false && !PATH_CURVE_KEYS.has(k)) || (open && s.filled) || (s.fill && (s.fill !== 'shaded' || !s.filled))) {
      // (the design shape replaces the curve, in its place: writeGeo)
      return false;
    }
    const o = this.orig<Shape>('s', s.id);
    if (e && o) {
      if (sameExcept(s, o, [])) return true;
      const dx = s.x1 - o.x1, dy = s.y1 - o.y1;
      if (sameExcept(s, { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy }, [])) { shift(e, dx, dy); this.changed = true; return true; }
    }
    const n = s.geo!.slice(open ? 4 : 5).split(',').map(Number);
    const x1 = Math.min(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
    const path: Vec[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) path.push({ x: x1 + (n[i] / 10000) * w, y: y1 + (n[i + 1] / 10000) * h });
    // the start, then two handles and a point for each segment (closed: the last back at the start)
    const m = Math.floor((path.length - 1) / 3);
    if (m < 1 || path.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
    // (ChemDraw drops a curve whose points aren't three to a knot, so an open one must be all cubic)
    if (open && path.length !== 3 * m + 1) return false;
    const knots: Vec[] = [];
    if (open) {
      // each point with its handles in and out; the two ends' outer handles are the ends themselves
      knots.push(path[0], path[0], path[1]);
      for (let i = 1; i < m; i++) knots.push(path[3 * i - 1], path[3 * i], path[3 * i + 1]);
      knots.push(path[3 * m - 1], path[3 * m], path[3 * m]);
    } else for (let i = 0; i < m; i++) knots.push(path[3 * ((i + m - 1) % m) + 2], path[3 * i], path[3 * i + 1]);
    const lw = this.doc.style.lineWidth;
    const kinds = (open ? 0 : 1) | (s.dashed ? 2 : 0) | (s.bold ? 4 : 0);
    const c = e ?? this.el('curve', { id: s.id });
    if (!e) this.dropOtherSource('s', s.id, 'curve', c);
    this.set(c, 'BoundingBox', box({ x1, y1, x2: x1 + w, y2: y1 + h }));
    this.set(c, 'color', this.colorAttr(s.color));
    this.set(c, 'CurvePoints', knots.map((p) => `${f2(p.x)} ${f2(p.y)}`).join(' '));
    this.set(c, 'CurveType', String(kinds));
    this.set(c, 'Closed', open ? null : 'yes');
    // ChemDraw 25 fills a curve by its FillType; the CurveType bit alone leaves it empty
    this.set(c, 'FillType', s.filled ? (s.fill === 'shaded' ? 'Shaded' : 'Solid') : null);
    this.set(c, 'LineWidth', s.lineWidth !== undefined && s.lineWidth !== lw ? f2(s.lineWidth) : null);
    if (!c.parentNode) this.page.appendChild(c);
    this.changed = true;
    return true;
  }

  /** Whether a projection's own shape is unchanged while what the file says of its structure is not: the structure was changed, and it is not drawn again yet, or its bond has moved. */
  private newmanBehind(s: Shape): boolean {
    const link = s.newman?.link;
    if (!link) return false;
    return !!newmanForFile(this.doc, s.newman!).link?.stale || [link.front, link.back].some((id) => {
      const now = this.doc.atoms.get(id), was = this.orig<Atom>('a', id);
      return now?.x !== was?.x || now?.y !== was?.y;
    });
  }

  /**
   * A design shape: in ChemDraw a group of curves (the fill, the outline and any detail lines)
   * and its text, tagged with the shape so this program reads it back as the shape.
   */
  private writeGeo(s: Shape): void {
    const e = this.source('s', s.id, ['group']);
    const o = this.orig<Shape>('s', s.id);
    if (e && o && sameExcept(s, o, []) && !this.newmanBehind(s)) return;
    let g = e;
    if (!g) {
      g = this.el('group', { id: s.id });
      // a curve this shape was read from gives its place (its group and its place in the drawing order) to the group of curves
      const was = this.source('s', s.id, ['curve']);
      const up = was?.parentElement;
      // (in place only on the page or in a group of the drawing's: a curve in a structure, such as a perspective ring's
      // ellipse, is taken out of it and the shape goes on the page, as a fragment holds no group)
      const inPlace = !!up && (up === this.page || (up.nodeName === 'group' && !isTableGroup(up) && !kids(up).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GEO_TAG)));
      if (was?.parentNode && !inPlace) {
        was.parentNode.removeChild(was);
        const o = this.doc.source?.ord.get('s' + s.id);
        if (o !== undefined) this.all[o] = g;
        this.changed = true;
        this.page.appendChild(g);
      } else if (was?.parentNode) { const z = was.getAttribute('Z'); if (z !== null) g.setAttribute('Z', z); this.replaceSource('s', s.id, was, g); this.changed = true; } else this.page.appendChild(g);
      // a ring fill this shape was read from (taken out of its structure by writeRingArea, as this fill is no longer plain) gives its place as the shape's element to the group, so its piece and name tags go on the group
      const area = this.source('s', s.id, ['ColoredMolecularArea']);
      const ord = this.doc.source?.ord.get('s' + s.id);
      if (area && !area.parentNode && ord !== undefined && this.all[ord] === area) this.all[ord] = g;
    }
    // (its settings tag stays: its name, Hide and what a frame holds are written again only where they changed, writeMore)
    for (const c of kids(g)) if (c.nodeName !== 'objecttag' || c.getAttribute('Name') !== MORE_TAG) g.removeChild(c);
    const b = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
    const def = geoDef(s.geo);
    // a ring's fill: the ring's corners, filled, with no outline (in ChemDraw a plain fill)
    const ringPts = s.kind === 'ring' ? (s.ring?.every((id) => this.doc.atoms.has(id)) ? s.ring.map((id) => this.doc.atoms.get(id)!) : s.poly ?? []) : null;
    const out: { body: GeoStep[]; lines?: GeoStep[] } = ringPts
      ? { body: [...ringPts.map((p, i): GeoStep => [i ? 'L' : 'M', p.x - b.x1, p.y - b.y1]), ['Z']] }
      : shapeOutline(s, b.x2 - b.x1, b.y2 - b.y1);
    const lw = this.doc.style.lineWidth;
    const width = ringPts ? 0 : s.lineWidth ?? (s.bold ? lw * 2.5 : lw);
    // a turned shape (an orbital's lobe, a shape turned on a slide) is turned in ChemDraw too
    const turn = s.kind === 'geo' ? shapeTurn(s) : 0;
    const mid = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    // where the fill and the outline are among the curves, with their look as written (changed in ChemDraw, its look is read)
    const looks: { curves?: number; fill?: [number, string]; line?: [number, string, number, string | null] } = {};
    // (its own line weight, as a curve drawn by hand has it)
    const own = s.lineWidth !== undefined && s.lineWidth > 0 && s.lineWidth !== lw && !ringPts ? f2(s.lineWidth) : null;
    let count = 0;
    const curves = (steps: GeoStep[], type: string, color: string | undefined, main = false) => {
      const all = chemDrawCurves(turnSteps(moveSteps(steps, b.x1, b.y1), mid, turn));
      // (the outline that stands for all of them is the outer one, not a hole's)
      const area = (c: (typeof all)[number]) => { const xs = c.points.map((p) => p.x), ys = c.points.map((p) => p.y); return (maxOf(xs) - minOf(xs)) * (maxOf(ys) - minOf(ys)); };
      let outer = all[0], most = all.length > 1 && main ? area(outer) : 0;
      if (main) for (const c of all.slice(1)) { const a = area(c); if (a > most) { outer = c; most = a; } }
      for (const c of all) {
        const closed = c.closed && type !== 'open';
        // CurveType's bits (to be checked in ChemDraw): closed 1, dashed 2, bold 4, filled 128
        const kinds = (closed ? 1 : 0) | (type !== 'fill' && s.dashed ? 2 : 0) | (type !== 'fill' && width > 1.75 * lw ? 4 : 0) | (type === 'fill' ? 128 : 0);
        const xs = c.points.map((p) => p.x), ys = c.points.map((p) => p.y);
        g!.appendChild(this.el('curve', {
          id: this.id(), BoundingBox: box({ x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) }),
          color: this.colorAttr(color), CurvePoints: c.points.map((p) => `${f2(p.x)} ${f2(p.y)}`).join(' '), CurveType: String(kinds),
          // ChemDraw 25 fills a curve by its FillType; the CurveType bit alone leaves it empty
          FillType: type === 'fill' ? 'Solid' : null,
          LineWidth: type === 'fill' ? null : own,
        }));
        const seen = (color ?? '#000000').toLowerCase();
        if (main && type === 'fill') looks.fill ??= [count, seen];
        else if (main && c === outer) looks.line ??= [count, seen, kinds, own];
        count++;
      }
    };
    // fused rings cast one shadow round their outer edge, saved with the first of them
    this.ringShadows ??= ringShadowGroups(this.doc.shapes.values(), this.doc.style.bondLength);
    const group = s.kind === 'ring' ? this.ringShadows.get(s.id) : undefined;
    if (ringPts && s.shadow && (!group || group[0] === s)) {
      // ChemDraw has no see-through colours: the shadow is the grey it looks on white
      const look = shadowLook(s, ringShadowSize(s, this.doc.style.bondLength));
      const polys = group ? group.map((r) => r.ring!.map((id) => this.doc.atoms.get(id)).filter((a): a is NonNullable<typeof a> => !!a)) : [ringPts];
      for (const p of shapeShadow(polys, look, true, true)) {
        const { a } = parseColor(p.colour);
        for (const r of p.region) curves([...r.map((v, i): GeoStep => [i ? 'L' : 'M', v.x - b.x1, v.y - b.y1]), ['Z']], 'fill', mix('#ffffff', look.colour, a));
      }
    }
    if (s.filled) {
      const fc = fillInk(s);
      // (ChemDraw has no see-through colors: highlighter ink is as it looks on white)
      // (nor any that shade as a lobe's: it is the color it has about halfway; the light on a π surface is paler and paler tints)
      const shade = fillShade(s), lobe = !!shade?.light, light = s.orb?.pi?.sheet === undefined ? 0 : s.orb.pi.sheet % SHEET_EDGES;
      const ink = s.fill === 'faded' ? tint(fc, FADE) : isInk(s) && s.transparency ? mix(fc, '#ffffff', Math.min(1, s.transparency)) : light && s.color ? tint(s.color, 0.07 * light) : lobe ? (shade!.steps ? shadeAt(shade!, 0.5) : mix(s.fill2 ?? fc, fc, 0.45)) : fc;
      // an icon's holes, and a shape's of several curves (each part is filled on its own in ChemDraw) are painted over in white
      if ((def.icon || isCompoundPathId(s.geo)) && s.kind === 'geo') for (const p of outlineParts(out.body)) curves(p.steps, 'fill', p.depth % 2 ? '#ffffff' : ink, p.depth % 2 === 0);
      else curves(out.body, 'fill', ink, true);
    }
    if (width > 0) {
      curves(out.body, 'line', s.color ?? '#000000', true);
      if (out.lines?.length) curves(out.lines, 'open', s.color ?? '#000000');
    }
    if (looks.fill || looks.line) looks.curves = count;
    if (s.kind === 'geo' && s.text?.runs.some((r) => r.text)) {
      const area = shapeTextArea(s, b.x1, b.y1, b.x2, b.y2);
      const w = Math.max(4, area.x2 - area.x1);
      const size = this.doc.style.captionSize;
      const justify = s.textAlign ?? 'center';
      const lay = layoutText({ runs: s.text.runs, paras: s.text.paras, justify, wrap: w }, size, this.opts.textMeasure ?? ((text, sz, _f, style) => arialWidth(text, sz, /bold/.test(style))));
      const th = lay.box.y2 - lay.box.y1;
      const v = s.textValign ?? 'middle';
      const top = v === 'top' ? area.y1 : v === 'bottom' ? area.y2 - th : (area.y1 + area.y2) / 2 - th / 2;
      const t = this.el('t', { id: this.id() });
      this.fillCaption(t, { id: 0, x: area.x1, y: top - lay.box.y1, runs: s.text.runs, paras: s.text.paras, justify, wrap: w });
      g.appendChild(t);
    }
    // (not its group's name: that goes with its other settings, cdxml-more, so a group changed here isn't named from this tag)
    const { id: _, grpName: _gn, ...look } = s;
    // a frame takes what lies inside it again on opening (ids change between files)
    if (look.frame) look.frame = { ...look.frame, atoms: [], speciesAtoms: undefined, captions: [], arrows: [], shapes: [] };
    if (look.newman) look.newman = newmanForFile(this.doc, look.newman, s.frame);
    if (ringPts) look.poly = ringPts.map((p) => ({ x: p.x, y: p.y }));
    // with the group's box as saved (ChemDraw rewrites BoundingBox when the group is moved), in the
    // tag: ChemDraw and CDX drop attributes of our own
    // (with the first curve's points as written: ChemDraw keeps them as they are unless the shape is
    // moved or changed there, when the curves are read instead)
    const first = kids(g).find((k) => k.nodeName === 'curve')?.getAttribute('CurvePoints');
    // (and the text written inside it, as plain text: changed in ChemDraw, ChemDraw's text is read; audit G1-12)
    const written = kids(g).find((k) => k.nodeName === 't')?.textContent ?? '';
    // a frame's drawing (a TLC plate, an energy diagram…): the texts it drew, to see on opening
    // which one was changed in ChemDraw (G1-13)
    const texts = s.frame && FRAME_DATA.some((k) => s[k]) ? frameTexts(this.doc, s) : null;
    // (a turned shape's group goes round its turned corners)
    const gb = turn ? boxOf(turnedCorners(b, mid, turn)) : b;
    g.appendChild(this.el('objecttag', { TagType: 'String', Name: GEO_TAG, Value: JSON.stringify({ ...look, savedBox: box(gb), ...(s.torsion ? { [TORSION_NAMED]: true } : {}), ...(first || written || texts ? { seen: { ...(first ? { curve: first } : {}), ...looks, ...(written ? { text: written } : {}), ...(texts ? { texts } : {}) } } : {}) }), Visible: 'no' }));
    this.set(g, 'BoundingBox', box(gb));
    g.removeAttribute(GEO_BOX_ATTR);
    this.changed = true;
  }

  /**
   * A table as ChemDraw keeps one: a page for each cell (row by row), holding the cell's text
   * and its four borders, so the rules show in ChemDraw as drawn here. Its title and footnotes
   * are captions grouped with it. What ChemDraw has no place for (heading rows, column
   * alignment, joined cells) goes in a tag so this program reads the table back as it was.
   */
  private writeTable(s: Shape): void {
    const t = s.table;
    if (!t) return;
    const e = this.source('s', s.id, ['table', 'group']);
    const o = this.orig<Shape>('s', s.id);
    const measure = this.opts.textMeasure ?? ((text: string, size: number, _f: string, style: string) => arialWidth(text, size, /bold/.test(style)));
    // (a table holding structures is written again, so its cells hold them as they are now)
    // (and one whose cells held structures, now deleted, so they don't come back from the file)
    if (e && o && sameExcept(s, o, []) && !structuresOver(this.doc, s, (x) => layoutTable(x, this.doc.style.captionSize, measure)).length && !cellStructures(e)) return;
    const el = this.tableElement(s, t, e?.getAttribute('id') ?? String(s.id));
    if (e) this.keepTableParts(e, el, !!o && sameExcept(s, o, []), !!o && s.color !== o.color);
    // (a table the file gave its own place in the drawing order keeps it, whether it was a table or a group of table and title, and is now the same or the other)
    if (e && !el.hasAttribute('Z') && e.hasAttribute('Z')) el.setAttribute('Z', e.getAttribute('Z')!);
    this.tableEls.set(s.id, el);
    // (the new table is the one found for this shape from now on: its piece and name tags go on it, not on the element that was read)
    if (e?.parentNode) this.replaceSource('s', s.id, e, el);
    else this.page.appendChild(el);
    this.changed = true;
  }

  /**
   * A table written again keeps what it had where its cells are the same: each cell's page, text
   * and border ids (so a second save is the same file), each border's line type and color, which
   * this program has no place for (its color unless the table's line color was changed here), and,
   * while the table itself is unchanged, each border's width.
   */
  private keepTableParts(was: Element, now: Element, same: boolean, recolored = false): void {
    const tableIn = (e: Element) => (e.nodeName === 'table' ? e : descendants(e).find((k) => k.nodeName === 'table'));
    const a = tableIn(was), b = tableIn(now);
    if (!a || !b) return;
    for (const f of descendants(a)) { const id = f.nodeName === 'fragment' && f.getAttribute('id'); if (id) this.cellFragIds.add(id); }
    // (each matched by its place in the grid, as the table was read: a file may list its cells in
    // any order)
    // (both in grid order; where either can't be, both as listed, as before: never one of each)
    const la = kids(a).filter((k) => k.nodeName === 'page'), lb = kids(b).filter((k) => k.nodeName === 'page');
    // (by place only while the grid has the same rows and columns: after a row or column is put in or
    // taken out, a place holds another cell, so nothing is matched, as when the cell count changed)
    const ga = pagesByGridPlace(la), gb = ga && pagesByGridPlace(lb);
    const pairs: [Element, Element][] = ga && gb
      ? ga.rows === gb.rows && ga.cols === gb.cols ? [...gb.places].flatMap(([place, page]) => { const old = ga.places.get(place); return old ? [[old, page] as [Element, Element]] : []; }) : []
      : la.length === lb.length ? la.map((old, i) => [old, lb[i]]) : [];
    for (const [old, page] of pairs) {
      const keepId = (to: Element, from: Element | undefined) => { const id = from?.getAttribute('id'); if (id) to.setAttribute('id', id); };
      keepId(page, old);
      // what ChemDraw copies onto each cell from the document (page size, header, footer) is kept
      const fill = (to: Element, from: Element) => { for (const at of [...from.attributes]) if (!to.hasAttribute(at.name)) to.setAttribute(at.name, at.value); };
      fill(page, old);
      const frags = kids(old).filter((k) => k.nodeName === 'fragment');
      if (frags.length) this.cellFrags.set(page, frags);
      // what else the cell held that this program doesn't read (a picture, a graphic) stays in it,
      // as such things stay where they are elsewhere in a file saved in place
      const made = new Set(kids(page).map((k) => k.nodeName));
      // (moved with its cell, where the table or its rows and columns have moved)
      const [ox, oy] = cellPageBox(old) ?? [NaN, NaN], [nx, ny] = cellPageBox(page) ?? [NaN, NaN];
      const dx = Number.isFinite(nx - ox) ? nx - ox : 0, dy = Number.isFinite(ny - oy) ? ny - oy : 0;
      for (const k of kids(old)) {
        if (CELL_OWN.has(k.nodeName) || made.has(k.nodeName)) continue;
        const copy = k.cloneNode(true) as Element;
        if (dx || dy) moveCdObject(copy, (x, y) => [x + dx, y + dy]);
        page.appendChild(copy);
      }
      const ta = kids(old).filter((k) => k.nodeName === 't'), tb = kids(page).filter((k) => k.nodeName === 't');
      tb.forEach((t, j) => { keepId(t, ta[j]); if (same && ta[j]) fill(t, ta[j]); });
      for (const bd of kids(page).filter((k) => k.nodeName === 'border')) {
        const from = kids(old).find((k) => k.nodeName === 'border' && k.getAttribute('Side') === bd.getAttribute('Side'));
        if (!from) continue;
        keepId(bd, from);
        for (const k of same ? ['LineType', 'color', 'LineWidth'] : recolored ? ['LineType'] : ['LineType', 'color']) {
          const v = from.getAttribute(k);
          if (v !== null) bd.setAttribute(k, v);
          else if (k === 'LineWidth') bd.removeAttribute(k);
        }
      }
    }
  }

  private tableElement(s: Shape, t: NonNullable<Shape['table']>, outerId: string): Element {
    const def = this.doc.style.captionSize;
    const measure = this.opts.textMeasure ?? ((text: string, size: number, _f: string, style: string) => arialWidth(text, size, /bold/.test(style)));
    const lay = layoutTable(t, def, measure);
    const lw = this.doc.style.lineWidth;
    const sized = (runs: TextRun[], size: number) => runs.map((r) => (r.size === undefined ? { ...r, size } : r));
    // ChemDraw keeps a cell's text inside the cell, so the text of a cell joined over several
    // columns goes beside the table as a caption of its own, tagged with its cell
    const spanText: { r: number; c: number }[] = [];
    t.rows.forEach((row, r) => row.forEach((cell, c) => {
      if (spanOf(t, r, c) > 1 && !isCovered(t, r, c) && lay.cells[r][c] && cell.runs.some((x) => x.text)) spanText.push({ r, c });
    }));
    const hasParts = !!(lay.title || lay.notes || spanText.length);
    // ChemDraw draws a table over the captions grouped with it unless each has its own place in
    // the drawing order, above everything else
    let z = s.z;
    if (spanText.length) {
      let top = 0;
      for (const e of this.page.querySelectorAll('[Z]')) top = Math.max(top, Number(e.getAttribute('Z')) || 0);
      z = top + 1;
    }
    let zNext = z ?? 0;
    const table = this.el('table', { id: hasParts ? this.id() : outerId, BoundingBox: box({ x1: s.x1, y1: s.y1 + lay.ys[0], x2: s.x1 + lay.width, y2: s.y1 + lay.ys[lay.ys.length - 1] }), Z: z });
    const borders = savedBorders(t, lw);
    const color = this.colorAttr(s.color) ?? '0';
    t.rows.forEach((row, r) => {
      for (let c = 0; c < t.cols.length; c++) {
        const x1 = s.x1 + lay.xs[c], y1 = s.y1 + lay.ys[r];
        const bounds = box({ x1, y1, x2: s.x1 + lay.xs[c + 1], y2: s.y1 + lay.ys[r + 1] });
        const page = this.el('page', { id: this.id(), BoundingBox: bounds, BoundsInParent: bounds });
        const placed = lay.cells[r][c];
        const cell = row[c];
        if (placed && cell?.runs.some((x) => x.text) && !isCovered(t, r, c) && spanOf(t, r, c) < 2) {
          const wrap = lay.xs[c + spanOf(t, r, c)] - lay.xs[c] - 2 * lay.padX;
          const text = this.el('t', { id: this.id() });
          // the text's place is measured from the cell's top left corner, as ChemDraw keeps it
          this.fillCaption(text, { id: 0, x: placed.x - lay.xs[c], y: placed.y - lay.ys[r], runs: sized(cell.runs, lay.size), paras: cell.paras, justify: cellAlign(t, r, c), wrap });
          page.appendChild(text);
        }
        // ChemDraw's order: left, top, bottom, right
        const b = borders[r][c];
        for (const side of ['left', 'top', 'bottom', 'right'] as const) page.appendChild(this.el('border', { id: this.id(), LineWidth: f2(b[side]).replace(/\.00$/, ''), color, Side: side }));
        table.appendChild(page);
      }
    });
    const tag: TableTag = { v: 1, head: t.head, lines: t.lines, ...(t.lineW ? { lineW: t.lineW } : {}) };
    if (t.align) tag.align = t.align;
    if (t.size !== undefined) tag.size = t.size;
    const spans: [number, number, number][] = [];
    const aligns: [number, number, string][] = [];
    const figs: [number, number, number, number][] = [];
    const rowSpans: [number, number, number][] = [];
    const fills: [number, number, string][] = [];
    const noFills: [number, number][] = [];
    t.rows.forEach((row, r) => row.forEach((cell, c) => {
      if ((cell.span ?? 1) > 1) spans.push([r, c, cell.span!]);
      if (cell.align) aligns.push([r, c, cell.align]);
      if (cell.fig) figs.push([r, c, cell.fig.w, cell.fig.h]);
      if ((cell.rowSpan ?? 1) > 1) rowSpans.push([r, c, cell.rowSpan!]);
      if (cell.fill) fills.push([r, c, cell.fill]);
      else if (cell.noFill) noFills.push([r, c]);
    }));
    if (spans.length) tag.spans = spans;
    if (aligns.length) tag.cellAlign = aligns;
    if (figs.length) tag.figs = figs;
    if (rowSpans.length) tag.rowSpans = rowSpans;
    if (fills.length) tag.fills = fills;
    if (noFills.length) tag.noFills = noFills;
    if (t.style) tag.style = t.style;
    if (s.color) tag.color = s.color;
    if (s.alt) tag.alt = s.alt;
    if (t.styleColor) tag.styleColor = t.styleColor;
    if (t.look) tag.look = t.look;
    const marks = tableMarks(t);
    if (marks) tag.marks = marks;
    table.appendChild(this.el('objecttag', { TagType: 'String', Name: TABLE_TAG, Value: JSON.stringify(tag), Visible: 'no' }));
    if (!hasParts) return table;
    // the title and footnotes go with the table in a group, so they move together in ChemDraw too
    const group = this.el('group', { id: outerId });
    const part = (which: string, p: { x: number; y: number }, runs: TextRun[], size: number, more: Partial<Caption> = {}) => {
      const text = this.el('t', { id: this.id(), Z: z === undefined ? undefined : ++zNext });
      this.fillCaption(text, { id: 0, x: s.x1 + p.x, y: s.y1 + p.y, runs: sized(runs, size), justify: 'left', wrap: lay.width, ...more });
      text.appendChild(this.el('objecttag', { TagType: 'String', Name: TABLE_PART_TAG, Value: which, Visible: 'no' }));
      group.appendChild(text);
    };
    if (lay.title) part('title', lay.title, t.title!, lay.size);
    group.appendChild(table);
    for (const { r, c } of spanText) {
      const cell = t.rows[r][c];
      const wrap = lay.xs[c + spanOf(t, r, c)] - lay.xs[c] - 2 * lay.padX;
      part(`cell ${r} ${c}`, lay.cells[r][c]!, cell.runs, lay.size, { paras: cell.paras, justify: cellAlign(t, r, c), wrap });
    }
    if (lay.notes) part('notes', lay.notes, t.notes!, lay.size * NOTE_SCALE);
    return group;
  }

  /** The radical atom a radical's dot sits beside, if any. */
  private radicalOwner(s: Shape): Atom | null {
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    let best: Atom | null = null, bestD = Infinity;
    for (const a of this.doc.atomsNear(c, this.doc.style.bondLength)) {
      const d = Math.hypot(a.x - c.x, a.y - c.y);
      if (a.radical && d < bestD) { best = a; bestD = d; }
    }
    return best;
  }

  /** The atom whose charge a circled ⊕/⊖ or a + or − moved off a label shows: the one it is stuck to, else the nearest with a hidden charge of that sign that no signs of its own show. */
  private chargeOwner(s: Shape): Atom | null {
    const sign = s.symbol === 'CirclePlus' || s.symbol === 'Plus' ? 1 : s.symbol === 'CircleMinus' || s.symbol === 'Minus' ? -1 : 0;
    if (!sign) return null;
    // (one stuck to its atom is that atom's, however far it was moved)
    const own = s.pin?.on === 'atom' ? this.doc.atoms.get(s.pin.ref[0]) : undefined;
    if (own && Math.sign(own.charge) === sign) return own.hideCharge ? own : null;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    let best: Atom | null = null, bestD = Infinity;
    for (const a of this.doc.atomsNear(c, this.doc.style.bondLength * 1.5)) {
      if (!a.hideCharge || Math.sign(a.charge) !== sign || chargeShown(this.doc, a, s)) continue;
      const d = Math.hypot(a.x - c.x, a.y - c.y);
      if (d < bestD) { best = a; bestD = d; }
    }
    return best;
  }

  /** The fragment of the structure a chiral flag is the flag of (flagOwners, worked out once), else null. */
  private flagFragment(s: Shape): Element | null {
    if (!this.flagFrags) {
      this.flagFrags = new Map();
      for (const [k, f] of flagOwners(this.doc)) { const e = this.fragOfAtom.get(k); if (e) this.flagFrags.set(f.id, e); }
    }
    return this.flagFrags.get(s.id) ?? null;
  }

  private nearestFragment(s: Shape): Element | null {
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    // (the nearest atom that is drawn: a hidden figure's is not there, a locked figure's is, and locking changes nothing in what is saved)
    let near: Atom | null = null, nearD = Infinity;
    for (const a of this.doc.atomsNear(c, this.doc.style.bondLength)) {
      if (!atomDrawn(this.doc, a.id)) continue;
      const d = Math.hypot(a.x - c.x, a.y - c.y);
      if (d < nearD) { nearD = d; near = a; }
    }
    return near ? this.fragOfAtom.get(near.id) ?? null : null;
  }

  /**
   * An SVG or WebP picture as a PNG at about 300 dpi, or null: one of a kind the browser can't show
   * (a TIFF), a damaged one, or one still loading.
   */
  private pngOf(s: Shape): string | null {
    if (!s.src || !/^data:image\//i.test(s.src)) return null;
    const w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1), k = Math.min(300 / 72, 4000 / Math.max(w, h, 1));
    // (on white: ChemDraw shows a PNG's see-through parts as black)
    return (this.opts.raster ?? ((src, pw, ph) => rasterPng(src, pw, ph, '#ffffff')))(s.src, Math.max(1, w * k), Math.max(1, h * k));
  }

  /**
   * A picture as ChemDraw keeps it: its place, and the picture itself (PNG, JPEG, GIF, BMP or a
   * Windows metafile; when the picture changed, the copies ChemDraw kept beside the old one go).
   * ChemDraw has no cropping, so files show the whole picture. One no PNG can be made of (a TIFF, or
   * an SVG still loading) is never left out: ChemDraw gets a gray box in its place, and the picture's own
   * data goes in a tag beside it, so it opens here as it was.
   */
  private fillPicture(e: Element, s: Shape, replace: boolean): void {
    // the unturned frame, and the turn as ChemDraw keeps it (degrees × 65536)
    this.set(e, 'BoundingBox', box({ x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) }));
    const turn = (((s.rot ?? 0) % 360) + 360) % 360;
    this.set(e, 'RotationAngle', turn > 1e-6 && turn < 360 - 1e-6 ? String(Math.round(turn * 65536)) : null);
    let png = false, exact = false, emf = false;
    if (replace && s.src) {
      for (const k of [...PICTURE_FORMATS, 'UncompressedWindowsMetafileSize', 'UncompressedEnhancedMetafileSize', 'UncompressedOLEObjectSize', OWN_PICTURE]) e.removeAttribute(k);
      const types: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/bmp': 'BMP', 'image/x-emf': 'EnhancedMetafile' };
      const put = (src: string): boolean => {
        try {
          const { mime, bytes } = fromDataUrl(src);
          const attr = types[mime];
          if (!attr) return false;
          this.set(e, attr, hexText(bytes));
          return true;
        } catch {
          // not a picture this program made; nothing to write
          return false;
        }
      };
      // (a chart's picture is drawn from its data now: the one kept with it is old once the chart was changed another way)
      const shownSrc = s.chart ? chartPictureNow(s.chart, Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1), s.src) : s.src;
      exact = png = put(shownSrc);
      // a crystal structure: a vector picture too (ChemDraw and Office keep it sharp at any size)
      // beside its PNG, which ChemDraw shows where it doesn't read metafiles
      if (s.plate?.crystal) {
        const w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
        try { if (put(dataUrl(itemsToEmf(crystalItems(s.plate.crystal, w, h), { x1: 0, y1: 0, x2: w, y2: h }), 'image/x-emf'))) emf = true; } catch { /* the PNG alone */ }
      }
      // an equation or SVG or WebP picture: ChemDraw gets a PNG of it, at about 300 dpi (the
      // equation itself rides along in its tag, and our own clipboard keeps the original)
      if (!png) {
        const made = this.pngOf(s);
        png = !!made && put(made);
      }
      png ||= emf;
      const old = keptPicture(e);
      if (old) e.removeChild(old);
      // (our own clipboard has the picture itself, below)
      if (!png && !this.opts.own) {
        put(GRAY_BOX);
        if (!PICTURE_DATA.test(s.src)) this.picturesLost++;
        else e.appendChild(this.el('objecttag', { TagType: 'String', Name: KEPT_PICTURE_TAG, Value: s.src, Visible: 'no' }));
      }
    } else png = exact = SHOWN_FORMATS.some((k) => e.hasAttribute(k));
    for (const c of kids(e)) if (c.nodeName === 'objecttag' && [CHART_TAG, MATH_TAG, PICTURE_FX_TAG, ALT_TAG, PLATE_TAG, PICTURE_TAG].includes(c.getAttribute('Name') ?? '')) e.removeChild(c);
    // its frame look, see-through amount, name, hidden, locked and link, and what picture was
    // written (G1-10, G1-14)
    const settings: Record<string, unknown> = {};
    for (const k of PICTURE_TAG_FIELDS) if (s[k] !== undefined && s[k] !== false) settings[k] = s[k];
    // (and the size in pixels of one kept as its own data, which a gray box doesn't say)
    const boxed = !!keptPicture(e);
    if (boxed && s.px) settings.px = { w: s.px.w, h: s.px.h };
    if (Object.keys(settings).length || s.chart || s.math || s.plate || boxed) {
      const seen = pictureSeen(e);
      e.appendChild(this.el('objecttag', { TagType: 'String', Name: PICTURE_TAG, Value: JSON.stringify(seen ? { ...settings, seen } : settings), Visible: 'no' }));
    }
    if (s.plate) e.appendChild(this.el('objecttag', { TagType: 'String', Name: PLATE_TAG, Value: JSON.stringify(s.plate), Visible: 'no' }));
    if (s.alt) e.appendChild(this.el('objecttag', { TagType: 'String', Name: ALT_TAG, Value: s.alt, Visible: 'no' }));
    if (s.fx) e.appendChild(this.el('objecttag', { TagType: 'String', Name: PICTURE_FX_TAG, Value: JSON.stringify(s.fx), Visible: 'no' }));
    if (s.chart) e.appendChild(this.el('objecttag', { TagType: 'String', Name: CHART_TAG, Value: JSON.stringify(withoutBook(s.chart)), Visible: 'no' }));
    if (s.math) e.appendChild(this.el('objecttag', { TagType: 'String', Name: MATH_TAG, Value: JSON.stringify(s.math), Visible: 'no' }));
    if (this.opts.own) {
      if (s.src && !exact) this.set(e, OWN_PICTURE, s.src);
      const c = s.crop;
      this.set(e, OWN_CROP, c && (c.l || c.t || c.r || c.b) ? [c.l, c.t, c.r, c.b].map((v) => +v.toFixed(5)).join(' ') : null);
    }
  }

  /** ChemDraw's FadePercent for a box or oval filled with a white tint of its own colour, or null. */
  private fadeOf(s: Shape): number | null {
    if (!s.filled || (s.kind !== 'rect' && s.kind !== 'oval') || s.fill || !s.fillColor || s.pattern || s.fill2) return null;
    const hex = (c: string) => /^#([0-9a-f]{6})$/i.exec(c)?.[1];
    const ink = hex(s.color ?? '#000000'), fill = hex(s.fillColor);
    if (!ink || !fill) return null;
    const ch = (h: string) => [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
    const c = ch(ink), f = ch(fill);
    // how much white is mixed in, from the channel with the most room
    const k = c.indexOf(minOf(c));
    if (c[k] > 250) return null;
    const a = (f[k] - c[k]) / (255 - c[k]);
    if (a <= 0.001 || a >= 0.999) return null;
    // ChemDraw's own value, read with the fill, while the fill is still that tint of this colour
    if (s.fade !== undefined && s.fade > 0 && s.fade < 1000 && tint('#' + ink, 1 - s.fade / 1000).toLowerCase() === '#' + fill.toLowerCase()) return Math.round(s.fade);
    const fade = Math.round((1 - a) * 1000);
    // (it has to be that tint in every channel, as ChemDraw will draw it; rounding in the colours
    // leaves it a little off, so a round number that gives this very tint is the one it was)
    const isTint = (v: number, near: number) => ch(hex(tint('#' + ink, 1 - v / 1000))!).every((x, i) => Math.abs(x - f[i]) <= near);
    const round = Math.round(fade / 10) * 10;
    if (isTint(round, 0)) return round;
    return isTint(fade, 2) ? fade : null;
  }

  /** Marks a line, box or oval drawn dotted, in a tag of our own: ChemDraw has dashes only, and it and CDX drop attributes they don't know. */
  private dotted(g: Element, s: Shape): void {
    g.removeAttribute(DOTTED_ATTR);
    for (const c of kids(g)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === DOTTED_TAG) g.removeChild(c);
    if (s.dotted) g.appendChild(this.el('objecttag', { TagType: 'String', Name: DOTTED_TAG, Value: 'yes', Visible: 'no' }));
  }

  private fillShape(g: Element, s: Shape): void {
    for (const k of ['GraphicType', 'LineType', 'RectangleType', 'OvalType', 'SymbolType', 'BracketType', 'Center3D', 'MajorAxisEnd3D', 'MinorAxisEnd3D', 'ArrowType', 'CornerRadius', 'ShadowSize']) g.removeAttribute(k);
    const style = [s.dashed && 'Dashed', s.bold && 'Bold'].filter(Boolean).join(' ') || null;
    const set = (k: string, v: string | null) => this.set(g, k, v);
    // ChemDraw fills with the shape's one colour, so a filled shape is saved in its fill colour
    // (a faded fill as its light tint); the outline colour and fill style ride along in a tag
    // A fill that is the shape's own colour faded towards white is ChemDraw's faded shape: an
    // outline in the full colour with FadePercent (in tenths of a percent of the colour)
    const fade = this.fadeOf(s);
    // (other graphics, such as orbitals, keep ChemDraw's own FadePercent)
    if (fade !== null || s.kind === 'rect' || s.kind === 'oval') set('FadePercent', fade === null ? null : String(fade));
    const fillTo = s.filled && fade === null ? (s.kind === 'ring' ? fillInk(s) : s.fillColor ?? s.color) : undefined;
    const ink = fillTo && s.fill === 'faded' ? tint(fillTo, FADE) : fillTo ?? s.color;
    set('color', this.colorAttr(ink));
    for (const c of kids(g)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === FILL_TAG) g.removeChild(c);
    if ((s.filled && (s.fill || s.fillColor || s.transparency)) || s.pattern) {
      // (with the colour written beside it: a recolour in ChemDraw wins over the tag)
      const seen = { color: (ink ?? '#000000').toLowerCase() };
      const v = { fill: s.fill, fillColor: s.fillColor, color: s.color, fill2: s.fill2, gradAngle: s.gradAngle, gradRadial: s.gradRadial, shadeSteps: s.shadeSteps, pattern: s.pattern, patternColor: s.patternColor, patternSize: s.patternSize, patternTransparency: s.patternTransparency, patternClear: s.patternClear, transparency: s.transparency || undefined, ...(s.filled ? {} : { filled: false }), seen };
      g.appendChild(this.el('objecttag', { TagType: 'String', Name: FILL_TAG, Value: JSON.stringify(v), Visible: 'no' }));
    }
    for (const c of kids(g)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === FRAME_TAG) g.removeChild(c);
    if (s.frame) g.appendChild(this.el('objecttag', { TagType: 'String', Name: FRAME_TAG, Value: frameTag(s.frame), Visible: 'no' }));
    for (const c of kids(g)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === ALT_TAG) g.removeChild(c);
    if (s.alt) g.appendChild(this.el('objecttag', { TagType: 'String', Name: ALT_TAG, Value: s.alt, Visible: 'no' }));
    // a part of an orbital drawn here (an s orbital, a dz²'s ring): how it was asked for, to change it again
    for (const c of kids(g)) if (c.nodeName === 'objecttag' && c.getAttribute('Name') === ORBITAL_TAG) g.removeChild(c);
    if (s.orb) g.appendChild(this.el('objecttag', { TagType: 'String', Name: ORBITAL_TAG, Value: JSON.stringify(s.orb), Visible: 'no' }));
    const filled = !s.filled || fade !== null ? null : s.fill === 'shaded' ? 'Shaded' : 'Filled';
    // an outline of its own width (a frame pasted from ChemDraw keeps its drawing's width): ChemDraw
    // draws a graphic's lines at its own LineWidth, and bold ones at its BoldWidth
    if (s.lineWidth && s.kind !== 'picture') {
      set(s.bold ? 'BoldWidth' : 'LineWidth', f2(s.lineWidth));
      g.removeAttribute(s.bold ? 'LineWidth' : 'BoldWidth');
    } else for (const k of ['LineWidth', 'BoldWidth']) g.removeAttribute(k);
    this.ownDash(g, !!(s.dashed || s.dotted) && s.hashSpacing === undefined);
    set('HashSpacing', s.dashed && s.hashSpacing !== undefined ? f2(s.hashSpacing) : null);
    // corner radius and shadow size are in hundredths of the graphic's line width
    const lwRef = Number(g.getAttribute('LineWidth')) || this.doc.style.lineWidth;
    switch (s.kind) {
      case 'line':
        set('GraphicType', 'Line');
        set('BoundingBox', box(s));
        // ChemDraw has no dotted line: it shows dashes, and the dots come back on opening here
        set('LineType', s.dotted ? [s.bold && 'Bold', 'Dashed'].filter(Boolean).join(' ') : style);
        this.dotted(g, s);
        break;
      case 'rect':
        set('GraphicType', 'Rectangle');
        // ChemDraw puts a box's shadow toward the first corner it stores, and stores the
        // bottom-right corner first
        set('BoundingBox', s.shadow ? box({ x1: Math.max(s.x1, s.x2), y1: Math.max(s.y1, s.y2), x2: Math.min(s.x1, s.x2), y2: Math.min(s.y1, s.y2) }) : box(s));
        set('RectangleType', [s.rounded && 'RoundEdge', s.shadow && 'Shadow', filled, (s.dashed || s.dotted) && 'Dashed', s.bold && 'Bold'].filter(Boolean).join(' ') || 'Plain');
        this.dotted(g, s);
        // in hundredths of the line width, as ChemDraw stores them
        set('CornerRadius', s.rounded ? String(Math.round(((s.radius ?? 6 * this.doc.style.lineWidth) / lwRef) * 100)) : null);
        set('ShadowSize', s.shadow ? String(Math.round(((s.shadowSize ?? 4 * this.doc.style.lineWidth) / lwRef) * 100)) : null);
        // a turned box (ChemDraw's diamond is a square turned 45°): its middle and the ends of its
        // two half-axes, turned, as ChemDraw stores them, and the box round its turned corners
        if (s.rot && ((s.rot % 360) + 360) % 360 > 1e-6) {
          const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
          const hw = Math.abs(s.x2 - s.x1) / 2, hh = Math.abs(s.y2 - s.y1) / 2;
          const t = (s.rot * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
          const ex = Math.abs(hw * cos) + Math.abs(hh * sin), ey = Math.abs(hw * sin) + Math.abs(hh * cos);
          set('BoundingBox', s.shadow ? box({ x1: c.x + ex, y1: c.y + ey, x2: c.x - ex, y2: c.y - ey }) : box({ x1: c.x - ex, y1: c.y - ey, x2: c.x + ex, y2: c.y + ey }));
          set('Center3D', pt3(c));
          set('MajorAxisEnd3D', pt3({ x: c.x + hw * cos, y: c.y + hw * sin }));
          set('MinorAxisEnd3D', pt3({ x: c.x - hh * sin, y: c.y + hh * cos }));
        }
        break;
      case 'oval': {
        const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
        const rx = Math.abs(s.x2 - s.x1) / 2, ry = Math.abs(s.y2 - s.y1) / 2;
        // ChemDraw's orbital (an s orbital, a lobe) stays one
        set('GraphicType', s.orbital ? 'Orbital' : 'Oval');
        set('OrbitalType', s.orbital ?? null);
        set('BoundingBox', box(s));
        set('Center3D', pt3(c));
        // a turned oval (an ellipsoid of a crystal structure) has its axes turned: ChemDraw draws
        // an oval along whatever axes it is given
        const t = ((s.rot ?? 0) * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
        set('MajorAxisEnd3D', pt3({ x: c.x + rx * cos, y: c.y + rx * sin }));
        set('MinorAxisEnd3D', pt3({ x: c.x - ry * sin, y: c.y + ry * cos }));
        set('OvalType', [Math.abs(rx - ry) < 0.01 && 'Circle', filled, (s.dashed || s.dotted) && 'Dashed', s.bold && 'Bold', s.shadow && 'Shadowed'].filter(Boolean).join(' ') || null);
        this.dotted(g, s);
        // in hundredths of the line width, as for a box (and, as there, ours by default when not set)
        set('ShadowSize', s.shadow ? String(Math.round(((s.shadowSize ?? 4 * this.doc.style.lineWidth) / lwRef) * 100)) : null);
        break;
      }
      case 'symbol': {
        set('GraphicType', 'Symbol');
        set('SymbolType', s.symbol ?? 'CirclePlus');
        // a lone pair is its two dots; a radical's dot is the dot and a point 4.5 pt further out from
        // its atom (ChemDraw sizes the dot from that distance)
        if (s.symbol === 'Electron') {
          const near = this.radicalOwner(s) ?? this.doc.atomsNear({ x: s.x1, y: s.y1 }, this.doc.style.bondLength)[0];
          const d = near ? Math.hypot(s.x1 - near.x, s.y1 - near.y) : 0;
          const u = near && d > 0.01 ? { x: (s.x1 - near.x) / d, y: (s.y1 - near.y) / d } : { x: -1, y: 0 };
          set('BoundingBox', `${f2(s.x1)} ${f2(s.y1)} ${f2(s.x1 + 4.5 * u.x)} ${f2(s.y1 + 4.5 * u.y)}`);
        } else if (s.symbol && CHIRAL_FLAGS[s.symbol]) {
          // a chiral flag: its word as text, which ChemDraw draws the box round
          for (const c of kids(g)) if (c.nodeName === 't') g.removeChild(c);
          const word = CHIRAL_FLAGS[s.symbol];
          const size = flagTextSize(s);
          const w = this.measure(word, size);
          // the text box as ChemDraw makes it: 0.895 of the size above the baseline, 0.255 below
          const cx = (s.x1 + s.x2) / 2, base = (s.y1 + s.y2) / 2 + size * 0.32;
          set('BoundingBox', `${f2(cx - w / 2)} ${f2(base)} ${f2(cx + w / 2)} ${f2(base)}`);
          const t = this.el('t', { p: `${f2(cx - w / 2)} ${f2(base)}`, BoundingBox: box({ x1: cx - w / 2, y1: base - 0.895 * size, x2: cx + w / 2, y2: base + 0.255 * size }), LineHeight: 'auto' });
          const sp = this.el('s', { font: this.fontId(), size: f2(size).replace(/\.00$/, ''), color: '0', face: 96 });
          sp.textContent = word;
          t.appendChild(sp);
          g.appendChild(t);
        } else if (s.symbol === 'LonePair' || s.symbol === 'LonePairBar') set('BoundingBox', box(s));
        // a radical ion: the dot, then the middle of the charge's sign (the shape's two points, as read)
        else if (s.symbol === 'RadicalCation' || s.symbol === 'RadicalAnion') set('BoundingBox', `${f2(s.x1)} ${f2(s.y1)} ${f2(s.x2)} ${f2(s.y2)}`);
        else {
          // a charge sign (or a dagger) as ChemDraw stores it: the sign's centre, then a point its width below
          const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
          set('BoundingBox', `${f2(c.x)} ${f2(c.y)} ${f2(c.x)} ${f2(c.y + Math.abs(s.x2 - s.x1))}`);
        }
        break;
      }
      case 'bracket': {
        const t = s.bracket === 'round' ? 'Round' : s.bracket === 'curly' ? 'Curly' : 'Square';
        set('GraphicType', 'Bracket');
        set('BracketType', s.pair ? t + 'Pair' : t);
        set('BoundingBox', box(s));
        // a repeat group's label: the usage, and the label text as ChemDraw shows it by the bracket
        set('BracketUsage', s.repeat ? (!repeatCount(s.repeat) ? 'SRU' : 'MultipleGroup') : null);
        for (const c of kids(g)) if (c.nodeName === 'objecttag' && (c.getAttribute('Name') === 'bracketusage' || c.getAttribute('Name') === 'parameterizedBracketLabel')) g.removeChild(c);
        if (s.repeat) {
          const look = s.repeatLook;
          const size = look?.size || 0.75 * this.doc.style.labelSize;
          const w = this.measure(s.repeat, size);
          const p = repeatLabelPlace(s, size, w);
          const tag = this.el('objecttag', { TagType: 'Unknown', Name: 'bracketusage' });
          const tt = this.el('t', { p: pt(p), BoundingBox: box({ x1: p.x, y1: p.y - CAP * size, x2: p.x + w, y2: p.y }), CaptionLineHeight: 'variable' });
          const run = () => {
            const sp = this.el('s', { font: this.fontId(), size: f2(size).replace(/\.00$/, ''), color: this.colorAttr(look?.color ?? s.color) ?? '0', face: look?.face ?? (!repeatCount(s.repeat!) ? 2 : 0) });
            sp.textContent = s.repeat!;
            return sp;
          };
          tt.appendChild(run());
          tag.appendChild(tt);
          g.appendChild(tag);
          // ChemDraw 25 keeps the label a second time, hidden, where it is drawn
          const hidden = this.el('objecttag', { TagType: 'Unknown', Name: 'parameterizedBracketLabel', Visible: 'no' });
          const ht = this.el('t', { p: pt(p), Visible: 'no' });
          ht.appendChild(run());
          hidden.appendChild(ht);
          g.appendChild(hidden);
        }
        break;
      }
    }
  }

  // ------------------------------------------------------------------ reaction steps

  /**
   * ChemDraw's reaction steps (scheme > step), which say what each arrow's starting materials,
   * products and conditions are. Steps kept from the file stay as they were unless their roles
   * changed; every other reaction arrow gets a step with the roles worked out from where things
   * sit, as ChemDraw does (only when the file is being written anyway).
   */
  private writeSteps(): void {
    const doc = this.doc, src = doc.source;
    const stepOf = new Map<Element, Element>();
    const byId = new Map<string, Element>();
    if (src && this.all.some((e) => e.nodeName === 'step')) {
      // (fonts are numbered on their own: a font's id can be the same as an arrow's, as in readSteps)
      for (const e of this.all) { const id = e.getAttribute('id'); if (id && e.nodeName !== 'font' && !byId.has(id)) byId.set(id, e); }
      const stepArrow = (id: string): Element | null => {
        let e = byId.get(id);
        const newer = e?.nodeName === 'graphic' ? e.getAttribute('SupersededBy') : null;
        if (newer) e = byId.get(newer);
        // (or an older ChemDraw's arrow kept as a line graphic while unchanged, legacyArrow)
        return e && (e.nodeName === 'arrow' || e.nodeName === 'curve' || e.nodeName === 'graphic') ? e : null;
      };
      for (const [e, st] of stepOwners(this.all.filter((x) => x.nodeName === 'step'), stepArrow)) stepOf.set(e, st);
    }
    /** The step each arrow is to be read back with (null: none), where the file's steps overlap on an arrow. */
    const want = new Map<Element, Element | null>(stepOf);
    const rewriting = !src || this.changed;
    let items: Item[] | null = null;
    /** Every reaction arrow's roles as worked out, a row's first arrow going on from the row above. */
    let linked: Map<number, StepRoles> | null = null;
    const worked = (r: Arrow): StepRoles => {
      if (!linked) {
        items ??= schemeItems(doc, plainMeasure(doc), { keepHidden: true });
        linked = new Map(arrowRoles(doc, items, { keepHidden: true }).map((x) => [x.arrow.id, x.roles]));
      }
      return linked.get(r.id) ?? interpretArrow(r, items!, doc.style.bondLength);
    };
    const steps: { arrow: Element; roles: StepRoles }[] = [];
    /** Each arrow's element (an older ChemDraw's line graphic too, kept while unchanged), made once for leaveStep. */
    let arrowOf: Map<Element, Arrow> | null = null;
    const arrowEls = () => {
      if (!arrowOf) {
        arrowOf = new Map();
        for (const a of doc.arrows.values()) { const el = this.source('r', a.id, ['arrow', 'curve', 'graphic']) ?? this.findArrow(a.id); if (el) arrowOf.set(el, a); }
      }
      return arrowOf;
    };
    /** The file's steps whose roles are kept with one of their arrows: another arrow a step names, read without roles, has none of its own to give. */
    const led = new Set<Element | undefined>();
    for (const [el, a] of stepOf.size ? arrowEls() : []) if (a.step) led.add(stepOf.get(el));
    for (const r of doc.arrows.values()) {
      // (a line graphic only for leaving its step: a step arrow kept as one is left as the file has it)
      const e = this.source('r', r.id, ['arrow', 'curve']) ?? this.findArrow(r.id) ?? (isStepArrow(doc, r) ? null : this.source('r', r.id, ['graphic']));
      if (!e) continue;
      const old = stepOf.get(e);
      const o = this.orig<Arrow>('r', r.id);
      if (!isStepArrow(doc, r)) {
        // (a reaction arrow made a plain or mechanism one here (Arrow Type), or put in a chart: it
        // leaves its step, so it doesn't read back as a reaction step; a file's step on an arrow that
        // was no step arrow when the file was opened, plain or in a chart already, is left)
        if (old && o && this.wasStepArrow(o)) { this.leaveStep(old, e, stepOf, byId, arrowEls()); want.set(e, null); }
        continue;
      }
      if (old && !r.step && !o?.step && led.has(old)) continue;
      // a step from the file whose roles weren't changed stays exactly as ChemDraw wrote it
      // (and that reads no more now: a starting material or product drawn in line since is saved too)
      // (only for one added to what the file's step names, so a file's step is never rewritten otherwise)
      const grew = (st: StepRoles) => {
        items ??= schemeItems(doc, plainMeasure(doc), { keepHidden: true });
        const now = rolesOf(r, itemsFor(doc, r, items), doc.style.bondLength, doc);
        const had = new Set([...st.reactants, ...st.products]), has = new Set([...now.reactants, ...now.products]);
        return [...had].every((x) => has.has(x)) && [...has].some((x) => !had.has(x));
      };
      if (old && o && r.step && deepEqual(r.step, withoutGoneParts(o.step, doc)) && !grew(r.step)) {
        // (a structure of a table cell written again is a new fragment, and the id it had goes to the one now in that
        // cell: the step names it anew, and raiseTableFigures gives the ids back)
        if (this.namesCellStructure(old)) { this.fillStep(old, r.step, e); continue; }
        this.fixStepArrow(old, e); this.fillAtomMap(old, r.step); continue; }
      if (!r.step && !rewriting && !old) continue;
      const roles = worked(r);
      if (!isStep(roles) && !r.step) {
        if (old) want.set(e, null);
        if (old && this.stepMates(old, e, stepOf, byId, arrowEls()).length) this.leaveStep(old, e, stepOf, byId, arrowEls());
        else if (old) { old.parentNode?.removeChild(old); this.changed = true; }
        continue;
      }
      if (old) {
        // (a step that names more than one arrow stays theirs together while their roles are the
        // same; an arrow given roles of its own takes a step of its own, and the others keep theirs)
        const mates = this.stepMates(old, e, stepOf, byId, arrowEls());
        if (mates.every((a) => deepEqual(worked(a), roles))) { this.fillStep(old, roles, e); continue; }
        this.leaveStep(old, e, stepOf, byId, arrowEls());
      }
      steps.push({ arrow: e, roles });
    }
    if (!steps.length) { this.partSteps(want, arrowEls); return; }
    // steps that share a structure (one's product is the next one's starting material) make one scheme
    const parent = steps.map((_, i) => i);
    const top = (i: number): number => (parent[i] === i ? i : (parent[i] = top(parent[i])));
    const owner = new Map<string, number>();
    steps.forEach(({ roles }, i) => {
      for (const ref of [...roles.reactants, ...roles.products]) {
        const k = this.stepRef(ref);
        if (!k) continue;
        const j = owner.get(k);
        if (j === undefined) owner.set(k, i);
        else parent[top(i)] = top(j);
      }
    });
    const schemes = new Map<number, Element>();
    steps.forEach(({ arrow, roles }, i) => {
      let sc = schemes.get(top(i));
      if (!sc) { sc = this.el('scheme', { id: this.id() }); this.page.appendChild(sc); schemes.set(top(i), sc); }
      const st = this.el('step', { id: this.id() });
      sc.appendChild(st);
      this.fillStep(st, roles, arrow);
      want.set(arrow, st);
    });
    this.changed = true;
    this.partSteps(want, arrowEls);
  }

  /**
   * Steps of a file can overlap: two that name the same arrow, whose roles are then those of one of
   * them (stepOwners). Where an arrow would now be read with another step than its own (`want`), as
   * after one of its neighbors left a step or it was given roles of its own, it is taken off that
   * step's arrows, and a step left with none goes.
   */
  private partSteps(want: Map<Element, Element | null>, arrowEls: () => Map<Element, Arrow>): void {
    if (!want.size) return;
    const idsOf = (st: Element) => (st.getAttribute('ReactionStepArrows') ?? '').split(/\s+/).filter(Boolean);
    const steps = descendants(this.root).filter((e) => e.nodeName === 'step');
    const named = steps.flatMap((st) => [...new Set(idsOf(st))]);
    // (an arrow that left its step can be named by another it overlapped with, which it leaves too)
    const none = [...want.values()].includes(null);
    if (!none && new Set(named).size === named.length) return;
    const at = new Map<string, Element>();
    for (const e of arrowEls().keys()) for (const x of [e, ...this.legacyOf(e)]) { const id = x.getAttribute('id'); if (id) at.set(id, e); }
    for (let left = named.length; left > 0; left--) { // bounded: each pass but the last takes a name off a step
      const wrong = [...stepOwners(steps.filter((st) => st.parentNode), (id) => at.get(id) ?? null)].find(([e, st]) => { const own = want.get(e); return own !== undefined && own !== st && (own === null || !!own.parentNode); });
      if (!wrong) return;
      const [e, st] = wrong, rest = idsOf(st).filter((id) => at.get(id) !== e);
      this.changed = true;
      if (rest.length) { this.set(st, 'ReactionStepArrows', rest.join(' ')); continue; }
      const sc = st.parentElement;
      st.parentNode?.removeChild(st);
      if (sc?.nodeName === 'scheme' && !kids(sc).length) sc.parentNode?.removeChild(sc);
    }
  }

  /** Was the arrow, as read from the file, a step arrow (isStepArrow): a reaction arrow in no chart's frame as read? */
  private wasStepArrow(o: Arrow): boolean {
    if (!this.origChartArrows) {
      this.origChartArrows = new Set<number>();
      for (const [k, e] of this.doc.source?.orig ?? []) if (k[0] === 's' && isChartFrame(e as Shape)) for (const a of (e as Shape).frame!.arrows) this.origChartArrows.add(a);
    }
    return isStepArrowAmong(o, this.origChartArrows);
  }

  /** The arrows in a chart's frame as read from the file (wasStepArrow), made once. */
  private origChartArrows: Set<number> | null = null;

  /** The other arrows a file's step names that are still step arrows (ChemDraw's step can name more than one) and have their roles from it, not from a step of their own. */
  private stepMates(st: Element, arrow: Element, stepOf: Map<Element, Element>, byId: Map<string, Element>, arrowOf: Map<Element, Arrow>): Arrow[] {
    const mine = new Set([arrow.getAttribute('id'), ...this.legacyOf(arrow).map((g) => g.getAttribute('id'))]);
    const mates = new Set<Arrow>();
    for (const x of (st.getAttribute('ReactionStepArrows') ?? '').trim().split(/\s+/, MAX_STEP_ARROWS)) {
      if (!x || mine.has(x)) continue;
      let el = byId.get(x);
      const newer = el?.getAttribute('SupersededBy');
      if (el && !arrowOf.has(el) && newer) el = byId.get(newer);
      const a = el && el !== arrow ? arrowOf.get(el) : undefined;
      if (a && stepOf.get(el!) === st && isStepArrow(this.doc, a)) mates.add(a);
    }
    return [...mates];
  }

  /**
   * An arrow that is a step arrow no more leaves its file step: its id is taken off the step's
   * arrows, and the step (with its scheme, when that was its only step) goes only when none of the
   * arrows it names is still a step arrow (ChemDraw's step can name more than one arrow).
   */
  private leaveStep(st: Element, arrow: Element, stepOf: Map<Element, Element>, byId: Map<string, Element>, arrowOf: Map<Element, Arrow>): void {
    const mine = new Set([arrow.getAttribute('id'), ...this.legacyOf(arrow).map((g) => g.getAttribute('id'))]);
    const ids = (st.getAttribute('ReactionStepArrows') ?? '').split(/\s+/).filter(Boolean);
    const rest = ids.filter((x) => !mine.has(x));
    const stillStep = this.stepMates(st, arrow, stepOf, byId, arrowOf).length > 0;
    this.changed = true;
    if (stillStep) {
      if (rest.length !== ids.length) this.set(st, 'ReactionStepArrows', rest.join(' '));
      stepOf.delete(arrow);
      return;
    }
    const sc = st.parentElement;
    st.parentNode?.removeChild(st);
    // (an arrow still to come that the step named finds no step of the file's)
    for (const [k, v] of [...stepOf]) if (v === st) stepOf.delete(k);
    if (sc?.nodeName === 'scheme' && !kids(sc).length) sc.parentNode?.removeChild(sc);
  }

  /** A new arrow's element (written with the arrow's own id; a curved one is a curve). */
  private findArrow(id: number): Element | null {
    for (const e of kids(this.page)) if ((e.nodeName === 'arrow' || e.nodeName === 'curve') && e.getAttribute('id') === String(id)) return e;
    return null;
  }

  /** An element's id, given it now where the file has none for it. */
  private idOf(e: Element): string {
    let id = e.getAttribute('id');
    if (!id) { e.setAttribute('id', (id = this.id())); this.changed = true; }
    return id;
  }

  /**
   * The element id a role's reference becomes in the file. Text read from a lone label (ChemDraw's Interpret
   * Chemically) goes by its structure, or its own node beside others there, as ChemDraw names it, or by whichever of
   * them `named` (the ids the step has now) holds.
   */
  private stepRef(ref: string, named?: ReadonlySet<string>): string | null {
    const id = Number(ref.slice(1));
    switch (ref[0]) {
      case 'a': { const f = this.fragOfAtom.get(id); return f ? this.idOf(f) : null; }
      case 'c': {
        if (!this.doc.captions.has(id)) return null;
        const t = this.source('c', id, ['t']);
        if (!t) return String(id);
        const n = t.parentElement?.nodeName === 'n' ? t.parentElement : null, f = n?.parentElement?.nodeName === 'fragment' ? n.parentElement : null;
        if (!n) return this.idOf(t);
        const had = [f, n, t].find((e) => e && named?.has(e.getAttribute('id') ?? ''));
        return this.idOf(had ?? (f && kids(f).filter((k) => k.nodeName === 'n').length === 1 ? f : n));
      }
      case 's': {
        if (!this.doc.shapes.has(id)) return null;
        const e = this.source('s', id, TAGGED_SHAPE_ELEMENTS);
        return e ? this.idOf(e) : String(id);
      }
    }
    return null;
  }

  /** Does a step from the file name a structure that was in a table cell now written again (cellFragIds)? */
  private namesCellStructure(st: Element): boolean {
    const was = this.cellFragIds;
    if (!was.size) return false;
    return STEP_LISTS
      .some((k) => (st.getAttribute(k) ?? '').split(/\s+/).some((x) => x && was.has(x)));
  }

  private fillStep(st: Element, roles: StepRoles, arrow: Element): void {
    const named = new Set(STEP_LISTS.flatMap((k) => (st.getAttribute(k) ?? '').split(/\s+/)).filter(Boolean));
    const ids = (refs: string[] | undefined) => [...new Set((refs ?? []).map((r) => this.stepRef(r, named)).filter((x): x is string => !!x))].join(' ');
    // (a step can name more arrows than this one: they stay)
    this.fixStepArrow(st, arrow);
    const want: [string, string][] = [
      ['ReactionStepReactants', ids(roles.reactants)],
      ['ReactionStepProducts', ids(roles.products)],
      ['ReactionStepPlusses', ids(roles.plusses)],
      ['ReactionStepObjectsAboveArrow', ids(roles.above)],
      // a cycle's step names count as below the arrow in ChemDraw; a tag says which they are
      ['ReactionStepObjectsBelowArrow', ids([...(roles.inside ?? []), ...roles.below])],
    ];
    for (const [k, v] of want) {
      if ((st.getAttribute(k) ?? '') === v) continue;
      this.set(st, k, v);
      this.changed = true;
    }
    this.fillAtomMap(st, roles);
    // a cycle's step names, roles chosen by hand (audit G1-15: Clean Up Reaction keeps them), and per-step reagent-arrow override
    const stepMeta: Record<string, unknown> = {};
    if (roles.manual) stepMeta.manual = true;
    if (roles.reagentArrows !== undefined) stepMeta.reagentArrows = roles.reagentArrows;
    const own: [string, string][] = [[INSIDE_TAG, ids(roles.inside)], [STEP_TAG, Object.keys(stepMeta).length ? JSON.stringify(stepMeta) : '']];
    for (const [name, value] of own) {
      const tag = kids(st).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === name);
      if ((tag?.getAttribute('Value') ?? '') === value) continue;
      if (tag) st.removeChild(tag);
      if (value) st.appendChild(this.el('objecttag', { TagType: 'String', Name: name, Value: value, Visible: 'no' }));
      this.changed = true;
    }
  }

  /**
   * Atom-atom map numbers (Atom.mapNo) as ChemDraw keeps them on the step: pairs of a reactant's
   * atom and the product atom with the same number (set by hand, so also as the manual map).
   * Left as the file has them while the pairs are the same.
   */
  /** Each structure's atoms, by its fragment element (worked out once a save, for every step's atom map). */
  private atomsByFrag: Map<Element, Atom[]> | null = null;
  private atomsInFrag(): Map<Element, Atom[]> {
    if (this.atomsByFrag) return this.atomsByFrag;
    const m = new Map<Element, Atom[]>();
    for (const a of this.doc.atoms.values()) { const f = this.fragOfAtom.get(a.id); if (!f) continue; const l = m.get(f); if (l) l.push(a); else m.set(f, [a]); }
    return (this.atomsByFrag = m);
  }

  private fillAtomMap(st: Element, roles: StepRoles): void {
    const atomsOf = (refs: string[]): Atom[] => {
      const frags = new Set(refs.filter((r) => r[0] === 'a').map((r) => this.fragOfAtom.get(Number(r.slice(1)))).filter(Boolean));
      return [...frags].flatMap((f) => this.atomsInFrag().get(f!) ?? []);
    };
    const products = new Map<number, Atom>();
    for (const a of atomsOf(roles.products)) if (a.mapNo && !products.has(a.mapNo)) products.set(a.mapNo, a);
    const pairs: string[] = [];
    for (const a of atomsOf(roles.reactants)) {
      const p = a.mapNo ? products.get(a.mapNo) : undefined;
      if (p) pairs.push(`${this.nodeId(a.id)} ${this.nodeId(p.id)}`);
    }
    const asSet = (v: string | null) => { const x = (v ?? '').trim().split(/\s+/).filter(Boolean), out: string[] = []; for (let i = 0; i + 1 < x.length; i += 2) out.push(`${x[i]} ${x[i + 1]}`); return out.sort().join('|'); };
    const had = st.getAttribute('ReactionStepAtomMap') ?? [st.getAttribute('ReactionStepAtomMapManual'), st.getAttribute('ReactionStepAtomMapAuto')].filter(Boolean).join(' ');
    if (asSet(had) === [...pairs].sort().join('|')) return;
    this.set(st, 'ReactionStepAtomMap', pairs.join(' ') || null);
    this.set(st, 'ReactionStepAtomMapManual', pairs.join(' ') || null);
    st.removeAttribute('ReactionStepAtomMapAuto');
    this.changed = true;
  }

  /** How a step names its arrow: ChemDraw names the older copy it keeps for old versions, when there is one. */
  private arrowRef(arrow: Element): string {
    const legacy = this.legacyOf(arrow).find((g) => g.parentNode);
    return (legacy ?? arrow).getAttribute('id') ?? '';
  }

  /** A kept step still names its arrow after the arrow was redrawn. */
  private fixStepArrow(st: Element, arrow: Element): void {
    const ids = (st.getAttribute('ReactionStepArrows') ?? '').split(/\s+/).filter(Boolean);
    const here = new Set([arrow.getAttribute('id'), ...this.legacyOf(arrow).filter((g) => g.parentNode).map((g) => g.getAttribute('id'))]);
    if (ids.some((x) => here.has(x))) return;
    // (only in place of the arrow's own older copy, when the step names one: its other arrows stay)
    const old = new Set(this.legacyOf(arrow).map((g) => g.getAttribute('id')));
    this.set(st, 'ReactionStepArrows', ids.some((x) => old.has(x)) ? [...new Set(ids.map((x) => (old.has(x) ? this.arrowRef(arrow) : x)))].join(' ') : this.arrowRef(arrow));
    this.changed = true;
  }

  // ------------------------------------------------------------------ tidy references

  /** Drop references to objects that no longer exist (reaction steps, charge symbols, empty groups). */
  /**
   * Groups (Format > Group) as ChemDraw's group elements on the page: each group's structures,
   * captions, arrows and shapes inside one group element. A file's own group is kept while it
   * holds just its members; things taken out of a group go back onto the page.
   */
  /** The element written for a thing: a structure's fragment for an atom. */
  private elementOf(kind: Kind, id: number, ided: (id: number, names: string[]) => Element | null): Element | null {
    if (kind === 'a') return this.fragOfAtom.get(id) ?? null;
    // (a table written again is the new element, not the one read)
    if (kind === 's' && this.tableEls.has(id)) return this.tableEls.get(id)!;
    // (not a ring fill's ColoredMolecularArea: it sits in its structure's fragment, so grouping or
    // stacking it would take the whole structure along)
    const names = kind === 'c' ? ['t'] : kind === 'r' ? ['arrow', 'graphic', 'curve'] : SHAPE_ELEMENTS;
    return this.source(kind, id, names) ?? (kind === 'r' ? this.findArrow(id) : null) ?? ided(id, names);
  }

  /**
   * Looks up page elements by name and id, built the first time it is asked (only when something
   * isn't found where it was read). By name too, since ids repeat across kinds of element and the
   * font table numbers its fonts from the same small numbers.
   */
  private idedFinder(): (id: number, names: string[]) => Element | null {
    let byId: Map<string, Element> | null = null;
    return (id, names) => {
      if (!byId) {
        byId = new Map();
        // (on every page: the reader reads them all, so a kept object can be on the second)
      for (const e of descendants(this.root)) { const k = e.getAttribute('id'); if (k && !byId.has(`${e.nodeName}:${k}`)) byId.set(`${e.nodeName}:${k}`, e); }
      }
      for (const n of names) { const e = byId.get(`${n}:${id}`); if (e) return e; }
      return null;
    };
  }

  /**
   * The drawing order set with Format > Order (issue #406): each object's place as ChemDraw's Z,
   * and a tag on the page so this program reads the order back. True when anything changed.
   */
  private writeStack(): boolean {
    const doc = this.doc;
    // (the order was read from the file's own Z, so it says so already)
    // (unless a file written before #461 left a structure's atoms and bonds without a Z, which
    // ChemDraw takes as the very back whatever the fragment's says)
    if (this.unchangedSinceRead() && !this.bareFragments()) return false;
    const on = usesStacking(doc);
    let changed = this.pageTag(STACK_TAG, on ? '1' : null);
    if (!on) return changed;
    const ided = this.idedFinder();
    const done = new Set<Element>();
    const kindOf = { shape: 's', structure: 'a', arrow: 'r', caption: 'c' } as const;
    // ChemDraw paints in file order and takes no notice of Z, so what is on the page goes in this
    // order too (a group by its backmost member)
    const place = new Map<Element, number>();
    let next = 0;
    const setZ = (e: Element) => { const z = String(++next); if (e.getAttribute('Z') !== z) { e.setAttribute('Z', z); changed = true; } };
    stackItems(doc).forEach((it, i) => {
      for (const id of it.ids) {
        const e = this.elementOf(kindOf[it.kind], id, ided);
        if (!e || done.has(e)) continue;
        done.add(e);
        setZ(e);
        if (it.kind === 'structure' && e.nodeName === 'fragment') {
          // ChemDraw layers a structure's bonds and atoms by their own Z (none counts as the very
          // back), so they follow the fragment's: bonds in their crossing order, then atoms and marks
          const ks = kids(e);
          const bonds = ks.filter((k) => k.nodeName === 'b').map((k, j) => ({ k, j, z: Number(k.getAttribute('Z')) }));
          bonds.sort((x, y) => (isFinite(x.z) && isFinite(y.z) ? x.z - y.z : 0) || x.j - y.j);
          for (const { k } of bonds) setZ(k);
          // (a mark that has a place of its own, such as an orbital drawn on it, keeps that)
          for (const k of ks) if ((k.nodeName === 'n' || k.nodeName === 'graphic') && !done.has(k)) setZ(k);
        }
        let top: Element | null = e;
        while (top && top.parentNode !== this.page) top = top.parentElement;
        if (top && !place.has(top)) place.set(top, i);
      }
    });
    const onPage = kids(this.page).filter((k) => place.has(k));
    const wanted = [...onPage].sort((a, b) => place.get(a)! - place.get(b)!);
    if (wanted.some((e, i) => e !== onPage[i])) {
      // (in the places they took, so anything else on the page keeps its own)
      const marks = onPage.map((e) => { const m = this.x.createComment(''); this.page.replaceChild(m, e); return m; });
      marks.forEach((m, i) => this.page.replaceChild(wanted[i], m));
      changed = true;
    }
    return changed;
  }

  /** True when a fragment on the page has a Z of its own but an atom or bond in it has none. */
  private bareFragments(): boolean {
    if (!usesStacking(this.doc)) return false;
    // (walked, not a live getElementsByTagName list, which costs as much again for every fragment in a big file)
    for (const f of descendants(this.page)) {
      if (f.nodeName !== 'fragment' || !f.hasAttribute('Z')) continue;
      if (kids(f).some((k) => (k.nodeName === 'n' || k.nodeName === 'b') && !k.hasAttribute('Z'))) return true;
    }
    return false;
  }

  /** For each of Doc.kept, its element's id in the file written (null: none), or undefined when left out. */
  keptEls: (string | null | undefined)[] = [];

  /**
   * ChemDraw objects this program keeps but doesn't show (plain bracketed groups, chemical
   * properties), for a drawing written afresh (a copy): each one with its ids pointed at the
   * things written now. A name whose thing is gone is dropped, and the object too when nothing
   * it names is left. (A file saved in place still holds them where they were.)
   */
  private writeKept(held: readonly string[], heldEls?: readonly (string | null)[]): void {
    // (the ones the file holds already, each copy once: the rest are written)
    const inFile = new Map<string, number[]>();
    held.forEach((k, j) => { const l = inFile.get(k); if (l) l.push(j); else inFile.set(k, [j]); });
    const els = this.keptEls = this.doc.kept.map((): string | null | undefined => undefined);
    const added: { k: Doc['kept'][number]; i: number }[] = [];
    this.doc.kept.forEach((k, i) => {
      const j = inFile.get(keptKey(k))?.shift();
      if (j === undefined) added.push({ k, i });
      else els[i] = heldEls?.[j] ?? null;
    });
    // One the file holds that the drawing no longer has (a paste saved, then undone; one left out of a picture's drawing
    // with a hidden thing it names, withoutHidden) is taken out: found by its id, or, an element with no id of its own,
    // by its XML as it was read (CDXML's chemical properties and bracketed groups need no id), and only where the
    // reader keeps one, on the page or in its groups: a like element inside a structure or text is not one
    const left = [...inFile.values()].flat();
    const gone = new Set(left.map((j) => heldEls?.[j]).filter((id): id is string => !!id));
    const bare = new Map<string, number>();
    for (const j of left) if (!heldEls?.[j]) { const xml = held[j].split('\u0000')[0]; bare.set(xml, (bare.get(xml) ?? 0) + 1); }
    const tags = new Set([...bare.keys()].map((x) => /^<([^\s/>]+)/.exec(x)?.[1]));
    if (gone.size || bare.size) {
      const ser = bare.size ? new XMLSerializer() : null;
      // (on every page: the reader reads them all, so a kept object can be on the second)
      for (const e of descendants(this.root)) {
        if (!e.parentNode) continue;
        const id = e.getAttribute('id');
        if (id && gone.has(id)) {
          gone.delete(id);
        } else if (ser && !id && tags.has(e.nodeName) && keptPlace(e, this.root)) {
          const xml = ser.serializeToString(e);
          const n = bare.get(xml);
          if (!n) continue;
          if (n > 1) bare.set(xml, n - 1); else bare.delete(xml);
        } else continue;
        e.parentNode.removeChild(e);
        this.changed = true;
      }
    }
    if (!added.length) return;
    const ided = this.idedFinder();
    // (each structure reference worked out once, however many objects name it)
    const fragIds = new Map<string, string[]>();
    const idOf = (key: string): string[] => {
      // (a structure: every fragment written for its atoms still here, one for each ion, as the writer splits them)
      const spans = fragSpans(key);
      if (spans) {
        let got = fragIds.get(key);
        if (!got) {
          const fs = new Set(fragAtomsIn(spans, this.fragOfAtom).map((a) => this.fragOfAtom.get(a)!));
          fragIds.set(key, got = [...fs].map((f) => f.getAttribute('id')).filter((id): id is string => !!id));
        }
        return got;
      }
      const one = idOfThing(key);
      return one ? [one] : [];
    };
    const idOfThing = (key: string): string | null => {
      const k = key;
      const kind = k[0] as Kind, id = Number(k.slice(1));
      if (!Number.isInteger(id)) return null;
      if (kind === 'a') return this.doc.atoms.has(id) ? this.nodeId(id) : null;
      if (kind === 'b') return this.bondEls.get(id)?.getAttribute('id') ?? null;
      if (kind !== 'c' && kind !== 'r' && kind !== 's') return null;
      if (!(kind === 'c' ? this.doc.captions : kind === 'r' ? this.doc.arrows : this.doc.shapes).has(id)) return null;
      const e = this.elementOf(kind, id, ided);
      return e && this.page.contains(e) ? e.getAttribute('id') : null;
    };
    for (const { k, i } of added) {
      let el: Element;
      try {
        // (as above: withoutDoctype)
        const x = new DOMParser().parseFromString(withoutDoctype(k.xml), 'application/xml');
        if (x.getElementsByTagName('parsererror').length) continue;
        el = this.x.importNode(x.documentElement, true) as Element;
      } catch {
        continue;
      }
      // its names, pointed at what is written now; true when something it names is left
      const repoint = (e: Element): boolean => {
        let named = false, any = false;
        for (const at of Array.from(e.attributes)) {
          if (!REF_ATTR.test(at.name)) continue;
          any = true;
          const ids = at.value.trim().split(/\s+/).filter(Boolean).flatMap((t) => (k.refs[t] ? idOf(k.refs[t]) : []));
          if (ids.length) { e.setAttribute(at.name, [...new Set(ids)].join(' ')); named = true; } else e.removeAttribute(at.name);
        }
        return named || !any;
      };
      if (!repoint(el)) continue;
      // a calculated property shows its value in a caption: without the caption it is dropped
      if (el.nodeName === 'chemicalproperty' && !el.hasAttribute('ChemicalPropertyDisplayID')) continue;
      for (const c of descendants(el)) if (c !== el && c.parentNode && !repoint(c)) c.parentNode.removeChild(c);
      for (const c of [el, ...descendants(el)]) if (c.hasAttribute('id')) c.setAttribute('id', String(this.id()));
      // (its own element always has an id, so a save in place can find it again)
      if (!el.hasAttribute('id')) el.setAttribute('id', String(this.id()));
      this.page.appendChild(el);
      els[i] = el.getAttribute('id');
      this.changed = true;
    }
  }

  private writeGroups(): void {
    const doc = this.doc;
    const ided = this.idedFinder();
    const elementOf = (kind: Kind, id: number): Element | null => this.elementOf(kind, id, ided);
    // (which groups are a table's own is settled before anything moves: a group left holding just a table once the others are
    // taken out of it is still the drawing's group)
    const tableOwn = new Set<Element>();
    for (const g of descendants(this.page)) if (g.nodeName === 'group' && isTableGroup(g)) tableOwn.add(g);
    const plain = (g: Element | null): g is Element => !!g && g.nodeName === 'group'
      && !tableOwn.has(g) && !kids(g).some((k) => (k.nodeName === 'objecttag' && k.getAttribute('Name') === GEO_TAG));
    // the element that sits on the page (or in a group) for a thing: a structure's fragment, a symbol's too
    const topOf = (e: Element): Element => {
      let t = e;
      while (t.parentElement && t.parentElement !== this.page && !plain(t.parentElement)) t = t.parentElement;
      return t;
    };
    const wanted = new Map<Element, number | undefined>();
    // the groups inside the group, as ChemDraw nested them (only while the outer group is still the one read)
    const nesting = new Map<Element, number[]>();
    const note = (kind: Kind, id: number, grp: number | undefined, path: number[] | undefined) => {
      const e = elementOf(kind, id);
      // (only things on the page can be grouped)
      if (!e || e === this.page || !this.page.contains(e)) return;
      const t = topOf(e);
      if (!wanted.has(t) || grp !== undefined) wanted.set(t, grp);
      if (grp !== undefined && path && path.length > 1 && path[0] === grp && !nesting.has(t)) nesting.set(t, path.slice(1));
    };
    for (const a of doc.atoms.values()) note('a', a.id, a.grp, a.grpPath);
    for (const c of doc.captions.values()) note('c', c.id, c.grp, c.grpPath);
    for (const r of doc.arrows.values()) note('r', r.id, r.grp, r.grpPath);
    for (const s of doc.shapes.values()) note('s', s.id, s.grp, s.grpPath);
    const members = new Map<number, Element[]>();
    for (const [e, g] of wanted) {
      if (g === undefined) {
        // out of any group it was in
        if (plain(e.parentElement)) { this.page.appendChild(e); this.changed = true; }
        continue;
      }
      let list = members.get(g);
      if (!list) members.set(g, (list = []));
      list.push(e);
    }
    // a file's group is kept while it holds just the group's members, at any depth: ChemDraw nests
    // groups (a group of groups), which this program keeps as one group, so the groups inside are
    // left as they are
    const outerOf = (e: Element): Element | null => {
      let o: Element | null = null;
      for (let p = e.parentElement; p && p !== this.page; p = p.parentElement) if (plain(p)) o = p;
      return o;
    };
    // (what nothing was read from, a biological shape or a stoichiometry grid, is told from the members by not being in `wanted`)
    const leaves = (g: Element, out: Element[] = []): Element[] => {
      for (const k of kids(g)) {
        // (the old graphic ChemDraw keeps beside an arrow is no member of its own)
        if (k.nodeName === 'objecttag' || k.hasAttribute('SupersededBy')) continue;
        if (plain(k)) leaves(k, out); else out.push(k);
      }
      return out;
    };
    for (const list of members.values()) {
      const outer = outerOf(list[0]);
      const outers = new Set(list.map(outerOf));
      const kept = !!outer && outers.size === 1 && (() => {
        const ls = leaves(outer).filter((k) => wanted.has(k));
        return ls.length === new Set(list).size && ls.every((k) => list.includes(k));
      })();
      if (kept) continue;
      const g = this.el('group', { id: this.id() });
      // where the first member's old group was (not inside it: that is emptied and dropped)
      const at = outer ?? list[0];
      at.parentNode!.insertBefore(g, at);
      // groups inside it, rebuilt as they were read (a member's place is its path inside the group)
      const inner = new Map<string, Element>();
      const holder = (path: number[]): Element => {
        let at = g;
        for (let i = 1; i <= path.length; i++) {
          const key = path.slice(0, i).join(' ');
          let sub = inner.get(key);
          if (!sub) { sub = this.el('group', { id: this.id() }); at.appendChild(sub); inner.set(key, sub); }
          at = sub;
        }
        return at;
      };
      for (const e of list) {
        const into = holder(nesting.get(e) ?? []);
        into.appendChild(e);
        // an arrow's old graphic goes with it: left behind, ChemDraw draws the arrow twice
        if (e.nodeName === 'arrow') for (const old of this.legacyOf(e)) into.appendChild(old);
      }
      // what the old group held that isn't shown here goes with its members, once none of them is left in it
      for (const old of outers) if (old) { const rest = leaves(old); if (!rest.some((k) => wanted.has(k))) for (const k of rest) g.appendChild(k); }
      this.changed = true;
    }
  }

  /**
   * Auto-Animate Steps' pieces (things marked to move together in the slide show) in a hidden tag
   * on each thing's element, so a scheme built up step by step keeps its steps through CDXML and
   * PowerPoint (whose drawings are CDXML) and back.
   */
  private writePieces(): void {
    const doc = this.doc;
    const ided = this.idedFinder();
    const grouped = new Set([...this.page.getElementsByTagName('bracketedgroup')].map((g) => [...g.getElementsByTagName('bracketattachment')])
      .filter((halves) => halves.length === 2).flat().map((h) => h.getAttribute('GraphicID')));
    const put = (kind: Kind, id: number, names: string[], piece: number | undefined, tag = PIECE_TAG, key: 'piece' | 'bracketPair' = 'piece') => {
      const was = this.orig<{ piece?: number; bracketPair?: number } & Entity>(kind, id)?.[key];
      if (piece === undefined && was === undefined) return;
      const e = this.source(kind, id, names) ?? (kind === 'r' ? this.findArrow(id) : null) ?? ided(id, names);
      if (!e || !names.includes(e.nodeName)) return;
      const old = kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === tag);
      const want = piece !== undefined ? String(piece) : null;
      // (brackets that are a pair because the file's repeat group names the two: it still says so)
      if (key === 'bracketPair' && !old && piece === was && grouped.has(e.getAttribute('id') ?? '')) return;
      if ((old?.getAttribute('Value') ?? null) === want) return;
      if (old) e.removeChild(old);
      if (want !== null) e.appendChild(this.el('objecttag', { TagType: 'String', Name: tag, Value: want, Visible: 'no' }));
      this.changed = true;
    };
    for (const a of doc.atoms.values()) put('a', a.id, ['n'], a.piece);
    for (const c of doc.captions.values()) put('c', c.id, ['t'], c.piece);
    // (curved and elbow arrows are written as curves; review F105)
    for (const r of doc.arrows.values()) put('r', r.id, ['arrow', 'graphic', 'curve'], r.piece);
    for (const s of doc.shapes.values()) put('s', s.id, TAGGED_SHAPE_ELEMENTS, s.piece);
    // the two halves of a bracket pair drawn with the bracket tool (a click on one selects both)
    for (const s of doc.shapes.values()) if (s.kind === 'bracket') put('s', s.id, ['graphic'], s.bracketPair, BRACKET_PAIR_TAG, 'bracketPair');
  }

  /**
   * Each object's settings that ChemDraw has no place for, in one hidden tag on its element
   * (cdxml-more.ts): an atom's hand-set label marks, a text box's columns, highlight and language,
   * a bent arrow, a shape's name, frame members and pin; a structure's 3-D depths and places among
   * crossing bonds in one tag on its fragment (fragMore). A tag that
   * says what the element's tag says already is left as it is.
   */
  private writeMore(): void {
    // (nothing drawn changed since the file was read: the tags in it are the ones it was read with)
    // (but for a chair whose wedges came off, shapeWedgeOff: its depths, which another program may have
    // dropped and the reader worked out from those wedges, now say which way round it is)
    // (and but for a label drawn anew because Settings changed: its tag says the size it has now)
    if (this.unchangedSinceRead() && !this.shapeWedgesOff && !this.labelsAnew) return;
    const doc = this.doc;
    const ided = this.idedFinder();
    const SHAPE_NAMES = TAGGED_SHAPE_ELEMENTS;
    const ARROW_NAMES = ['arrow', 'graphic', 'curve'];
    const elOf = (kind: RefKind, id: number): Element | null => {
      const names = kind === 'a' ? ['n'] : kind === 'b' ? ['b'] : kind === 'c' ? ['t'] : kind === 'r' ? ARROW_NAMES : SHAPE_NAMES;
      const e = this.source(kind, id, names) ?? (kind === 'r' ? this.findArrow(id) : null) ?? ided(id, names);
      return e && names.includes(e.nodeName) ? e : null;
    };
    const maps: Record<RefKind, Map<number, unknown>> = { a: doc.atoms, b: doc.bonds, c: doc.captions, r: doc.arrows, s: doc.shapes };
    const ref: RefOut = (kind, id) => (maps[kind].has(id) ? elOf(kind, id)?.getAttribute('id') ?? null : null);
    // an element's stereo label text and its settings tag, found in one look through its children
    const tagsOf = (e: Element, from: Vec): { stereo: StereoSeen | null; old: Element | null } => {
      let stereo: StereoSeen | null = null, old: Element | null = null;
      for (let k = e.firstElementChild; k; k = k.nextElementSibling) {
        if (k.nodeName !== 'objecttag') continue;
        const name = k.getAttribute('Name');
        if (name === MORE_TAG) old = k;
        else if (name === 'stereo') { const t = this.child(k, 't'); const [x, y] = nums(t?.getAttribute('p') ?? null); stereo = t && { text: t.textContent ?? '', size: Number(this.child(t, 's')?.getAttribute('size') ?? NaN), dx: x - from.x, dy: y - from.y }; }
      }
      return { stereo, old };
    };
    // what the reader takes from the element itself (cdxml.ts): a crossing bond's Z, and a justified text's width from its box
    // (whether a fragment has crossing bonds is worked out once per fragment, and only for a bond with a place of its own)
    const layered = new Map<Element, boolean>();
    const fileZ = (e: Element): number | undefined => {
      const frag = e.parentNode as Element | null;
      if (!frag || !e.hasAttribute('Z')) return undefined;
      let on = layered.get(frag);
      if (on === undefined) layered.set(frag, (on = kids(frag).some((k) => k.nodeName === 'b' && k.hasAttribute('CrossingBonds'))));
      return on ? Number(e.getAttribute('Z')) : undefined;
    };
    const fileWidth = (e: Element): number | undefined => {
      if (Number(e.getAttribute('WordWrapWidth')) > 0) return undefined;
      const j = e.getAttribute('Justification') ?? e.getAttribute('CaptionJustification');
      if (j !== 'Center' && j !== 'Right' && j !== 'Full') return undefined;
      const bb = nums(e.getAttribute('BoundingBox'));
      return bb.length === 4 && bb.every(Number.isFinite) ? Math.abs(bb[2] - bb[0]) : undefined;
    };
    // a bond's order among the bonds it crosses as written (zPrint)
    const zAt = (e: Element) => zPrint(e, (fid) => ided(Number(fid), ['b']));
    const put = (e: Element | null, v: Record<string, unknown> | null, old = e ? tagsOf(e, { x: 0, y: 0 }).old : null) => {
      if (!e) return;
      const want = v ? JSON.stringify(v) : null;
      if ((old?.getAttribute('Value') ?? null) === want) return;
      if (old) e.removeChild(old);
      if (want !== null) e.appendChild(this.el('objecttag', { TagType: 'String', Name: MORE_TAG, Value: want, Visible: 'no' }));
      this.changed = true;
    };
    // (with its group's name, where it has one)
    const named = (v: Record<string, unknown> | null, x: { grp?: number; grpName?: string }) => (x.grp !== undefined && typeof x.grpName === 'string' && x.grpName ? { ...(v ?? {}), gn: x.grpName } : v);
    // a structure's depths and bond places go in one tag on its <fragment> (fragMore), each atom's and bond's other settings on its own element
    const frags = new Set<Element>();
    const atomAt = new Map<Element, Atom>();
    const bondAt = new Map<Element, BondZ>();
    const fragOf = (e: Element): Element | null => { const f = e.parentNode as Element | null; return f && f.nodeName === 'fragment' ? f : null; };
    for (const a of doc.atoms.values()) {
      const e = elOf('a', a.id);
      if (!e) continue;
      const t = this.child(e, 't'), own = tagsOf(e, a), f = fragOf(e);
      if (f) { frags.add(f); atomAt.set(e, a); }
      // (a direction set by hand that is the way the label runs by itself: ChemDraw is not told, so the tag says it)
      const just = t && (a.just === 'left' || a.just === 'right') && !a.stacked && !a.centred && !this.forcedDir(a) ? a.just : undefined;
      // (a group's node has no element, and one labeled HN has the N's: the atom's is said when its mass number or radical goes by it, and the reader would take another)
      const element = a.label && (a.isotope || a.radical) && a.z !== (Number(e.getAttribute('Element')) || fileLabelZ(a)) ? a.z : undefined;
      put(e, named(atomMore(a, t ? labelSeen(t) : null, t ? labelLookOfText(t, Number(e.getAttribute('Charge')) || undefined) : {}, own.stereo, !!f, just, element), a), own.old);
    }
    for (const b of doc.bonds.values()) {
      const e = elOf('b', b.id);
      if (!e) continue;
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!, own = tagsOf(e, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), place = b.z !== undefined, f = fragOf(e);
      if (f) {
        frags.add(f);
        const z = place && Number.isFinite(b.z) && b.z !== fileZ(e) ? b.z : undefined;
        bondAt.set(e, z !== undefined ? { z, at: zAt(e) } : null);
      }
      put(e, bondMore(b, own.stereo, place ? fileZ(e) : undefined, place ? zAt(e) : null, !!f), own.old);
    }
    // (the reader takes the wedges on a ring drawn in perspective for what another program says of the
    // whole ring, and turns the ring to suit: not one drawn here by hand on it)
    const wedgedShape = new Set<Element>(), shaped = new Map<number, boolean>();
    for (const b of doc.bonds.values()) {
      if (shaped.get(b.a1) === false || !wedgeEnd(doc, b)) continue;
      const e = elOf('b', b.id), f = e && fragOf(e);
      if (!f || wedgedShape.has(f)) continue;
      if (!shaped.has(b.a1)) {
        const atoms = doc.fragmentOf(b.a1), is = mayHaveShapedRing(doc, atoms);
        for (const id of atoms) shaped.set(id, is);
      }
      if (shaped.get(b.a1)) { wedgedShape.add(f); frags.add(f); }
    }
    for (const f of frags) {
      const depths: (FragDepth | null)[] = [], zs: BondZ[] = [];
      for (let k = f.firstElementChild; k; k = k.nextElementSibling) {
        if (k.nodeName === 'n') { const a = atomAt.get(k), d = a?.depth; depths.push(d !== undefined && Number.isFinite(d) ? { depth: d, nudge: a!.nudge } : null); }
        else if (k.nodeName === 'b') zs.push(bondAt.get(k) ?? null);
      }
      put(f, fragMore(f, depths, zs, wedgedShape.has(f)));
    }
    for (const c of doc.captions.values()) {
      const e = elOf('c', c.id);
      if (e) put(e, named(captionMore(c, c.width !== undefined ? fileWidth(e) : undefined, captionAt(e), textSeen(e)), c));
    }
    for (const r of doc.arrows.values()) put(elOf('r', r.id), named(arrowMore(r, ref), r));
    for (const s of doc.shapes.values()) put(elOf('s', s.id), named(shapeMore(s, ref), s));
  }

  /**
   * An attachment point kept as the file had it (its atoms weren't all found on reading) names no atom deleted since,
   * and goes, with its bonds, once the last it named is deleted; so does its bond to an atom deleted since.
   */
  private dropGoneAttachments(): void {
    const had = new Set(this.all.filter((e) => e.nodeName === 'n').map((e) => e.getAttribute('id')));
    const nodes = descendants(this.root).filter((e) => e.nodeName === 'n');
    const here = new Set(nodes.map((e) => e.getAttribute('id')));
    for (const n of nodes) {
      const ids = (n.getAttribute('Attachments') ?? '').split(/\s+/).filter(Boolean);
      const left = ids.filter((x) => here.has(x) || !had.has(x));
      if (left.length === ids.length) continue;
      if (left.some((x) => here.has(x))) n.setAttribute('Attachments', left.join(' '));
      else { here.delete(n.getAttribute('id')); n.parentNode?.removeChild(n); }
    }
    for (const b of descendants(this.root)) if (b.nodeName === 'b' && ['B', 'E'].some((k) => { const x = b.getAttribute(k); return x !== null && had.has(x) && !here.has(x); })) b.parentNode?.removeChild(b);
  }

  private cleanUp(): void {
    if (!this.changed) return;
    this.dropGoneAttachments();
    const all = descendants(this.root);
    const named = (name: string) => all.filter((e) => e.nodeName === name);
    const refs = named('step').length + named('represent').length + named('crossingbond').length + named('chemicalproperty').length + named('bracketedgroup').length;
    const ids = new Set<string>();
    if (refs) for (const e of all) { const id = e.getAttribute('id'); if (id) ids.add(id); }
    // (a step ChemDraw wrote with no arrows at all is its own and stays)
    const hadArrows = new Set(named('step').filter((st) => (st.getAttribute('ReactionStepArrows') ?? '').trim()));
    for (const st of named('step')) {
      for (const at of Array.from(st.attributes)) {
        if (!at.name.startsWith('ReactionStep')) continue;
        const list = at.value.trim().split(/\s+/).filter(Boolean);
        if (at.name === 'ReactionStepAtomMap') { if (list.some((x) => !ids.has(x))) st.removeAttribute(at.name); continue; }
        // (a map is pairs of atoms: a pair with a deleted atom goes as a whole, so the rest stay paired)
        if (at.name === 'ReactionStepAtomMapManual' || at.name === 'ReactionStepAtomMapAuto') {
          const pairs: string[] = [];
          for (let i = 0; i + 1 < list.length; i += 2) if (ids.has(list[i]) && ids.has(list[i + 1])) pairs.push(list[i], list[i + 1]);
          if (pairs.length !== list.length) this.set(st, at.name, pairs.join(' '));
          continue;
        }
        const kept = list.filter((x) => ids.has(x));
        if (kept.length !== list.length) this.set(st, at.name, kept.join(' '));
      }
    }
    // (a cycle's step names are kept in a tag of the step's own: trimmed the same way, and the tag goes with the last)
    for (const st of named('step')) {
      const tag = kids(st).find((c) => c.nodeName === 'objecttag' && c.getAttribute('Name') === INSIDE_TAG);
      if (!tag) continue;
      const list = (tag.getAttribute('Value') ?? '').trim().split(/\s+/).filter(Boolean), kept = list.filter((x) => ids.has(x));
      if (kept.length === list.length) continue;
      if (kept.length) tag.setAttribute('Value', kept.join(' ')); else st.removeChild(tag);
    }
    // a step whose arrow is gone, and a scheme with no steps left
    for (const st of named('step')) if (hadArrows.has(st) && !(st.getAttribute('ReactionStepArrows') ?? '').trim()) st.parentNode?.removeChild(st);
    for (const sc of named('scheme')) if (!sc.firstElementChild) sc.parentNode?.removeChild(sc);
    for (const r of named('represent')) if (!ids.has(r.getAttribute('object') ?? '')) r.parentNode?.removeChild(r);
    for (const c of named('crossingbond')) if (!ids.has(c.getAttribute('BondID') ?? '')) c.parentNode?.removeChild(c);
    // a calculated property (ChemDraw's formula or mass under a structure): gone with its text, its
    // list trimmed to what is left, and gone with the last of it
    const trim = (e: Element, name: string): number => {
      const list = (e.getAttribute(name) ?? '').trim().split(/\s+/).filter(Boolean);
      const kept = list.filter((x) => ids.has(x));
      if (kept.length !== list.length) this.set(e, name, kept.join(' '));
      return kept.length;
    };
    for (const p of named('chemicalproperty')) {
      const shown = p.getAttribute('ChemicalPropertyDisplayID');
      if ((shown && !ids.has(shown)) || (p.hasAttribute('BasisObjects') && !trim(p, 'BasisObjects'))) p.parentNode?.removeChild(p);
    }
    // a bracketed group (ChemDraw's own, as well as the repeat groups written here): its brackets
    // that are gone, and the group when nothing it holds is left
    for (const bg of named('bracketedgroup')) {
      for (const a of kids(bg)) if (a.nodeName === 'bracketattachment' && !ids.has(a.getAttribute('GraphicID') ?? '')) bg.removeChild(a);
      if (bg.hasAttribute('BracketedObjectIDs') && !trim(bg, 'BracketedObjectIDs')) bg.parentNode?.removeChild(bg);
    }
    // (inner ones first, so a group left holding only empty groups goes too)
    for (const g of named('group').reverse()) if (!g.firstElementChild) g.parentNode?.removeChild(g);
    for (const f of named('fragment')) {
      if (f.parentElement?.nodeName === 'n') continue;
      // a structure with nothing left in it (ChemDraw also keeps lone charge symbols in fragments)
      // (and curves, text and arrows, and a CDX file's objects of a kind not known here)
      if (!kids(f).some((c) => ['n', 'graphic', 'curve', 't', 'arrow', CDX_OBJECT].includes(c.nodeName))) f.parentNode?.removeChild(f);
    }
  }
}

// ------------------------------------------------------------------ helpers

const DISPLAY: Partial<Record<Bond['display'], string>> = {
  wedge: 'WedgeBegin', hashWedge: 'WedgedHashBegin', hash: 'Hash', bold: 'Bold', dash: 'Dash', wavy: 'Wavy',
  hollowWedge: 'HollowWedgeBegin',
};

/** UTF-8 byte offset of the end of each line (after its line break), as CDXML LineStarts. */
/** Length of a text in UTF-8 bytes (how CDXML counts line starts). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export function lineEnds(text: string): number[] {
  const out: number[] = [];
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (ch === '\n') out.push(bytes);
  }
  if (!out.length || out[out.length - 1] !== bytes) out.push(bytes);
  return out;
}

function orderAttr(order: number): string | null {
  return order === 1 ? null : String(order);
}

/**
 * A label's text as runs: formula style (ChemDraw lowers the counts itself), with R numbers
 * raised when the label shows them so and characters raised, lowered or kept on the line by hand.
 */
export function labelRuns(text: string, look: { supDigits?: boolean; marks?: string }): TextRun[] {
  // the digits the label shows raised: R numbers (R¹, OR¹ by the setting) and, from a file, the rest
  const raised = new Set<number>();
  for (const p of labelPieces(text, look.supDigits)) if (p.sup && p.at !== undefined && /^\d+$/.test(p.text)) for (let i = 0; i < p.text.length; i++) raised.add(p.at + i);
  const out: TextRun[] = [];
  [...text].forEach((ch, i) => {
    const m = readMark(look.marks?.[i]);
    const base: TextRun = m.pos === 'up' ? { text: ch, sup: true } : m.pos === 'down' ? { text: ch, sub: true } : m.pos === 'line' ? { text: ch } : raised.has(i) ? { text: ch, sup: true } : { text: ch, formula: true };
    // italics (the t of tBu, by the alkyl look), bold and underline set by hand
    const r: TextRun = { ...base, ...(m.italic ? { italic: true } : {}), ...(m.bold ? { bold: true } : {}), ...(m.underline ? { underline: true } : {}) };
    const last = out[out.length - 1];
    if (last && !!last.sup === !!r.sup && !!last.sub === !!r.sub && !!last.formula === !!r.formula && !!last.italic === !!r.italic && !!last.bold === !!r.bold && !!last.underline === !!r.underline) last.text += ch;
    else out.push(r);
  });
  return out.length ? out : [{ text, formula: true }];
}

/** A label's marks as compared: cut to the label's length with the plain ones at the end left off (an equal re-commit is no change). */
function marksKey(marks: string | undefined, label: string | null): string {
  const m = [...(marks ?? '')].slice(0, [...(label ?? '')].length);
  while (m.length && m[m.length - 1] === '.') m.pop();
  return m.join('');
}

/** What each character's mark says (see label-marks.ts), for `n` characters. */
function readMarks(marks: string | undefined, n: number): ReturnType<typeof readMark>[] {
  return Array.from({ length: n }, (_, i) => readMark(marks?.[i]));
}

function faceOf(r: TextRun): number | null {
  return faceFromStyle(r);
}

/**
 * Remaps element ids inside this program's own objecttags (JSON or space-separated id lists) when
 * element ids are reused (renameRefs). Returns the updated tag Value, or null when nothing changed.
 */
export function renameOwnTagValue(name: string, value: string, renamed: ReadonlyMap<string, string>): string | null {
  if (!renamed.size) return null;
  const mapId = (x: unknown): [unknown, boolean] => {
    const key = typeof x === 'string' || typeof x === 'number' ? String(x) : null;
    if (key === null || !renamed.has(key)) return [x, false];
    return [renamed.get(key)!, true];
  };
  const mapList = (arr: unknown): boolean => {
    if (!Array.isArray(arr)) return false;
    let hit = false;
    for (let i = 0; i < arr.length; i++) { const [v, ok] = mapId(arr[i]); if (ok) { arr[i] = v; hit = true; } }
    return hit;
  };
  if (name === INSIDE_TAG) {
    const list = value.trim().split(/\s+/).filter(Boolean);
    return list.some((x) => renamed.has(x)) ? list.map((x) => renamed.get(x) ?? x).join(' ') : null;
  }
  if (![ATTACH_TAG, RING_TAG, GLUE_TAG, PIN_TAG, MORPH_TAG, TURN_MORPH_TAG, MORE_TAG].includes(name)) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return null; }
  let hit = false;
  if (name === RING_TAG) {
    if (Array.isArray(parsed)) {
      hit = mapList(parsed);
    } else if (parsed && typeof parsed === 'object') {
      const v = parsed as Record<string, unknown>;
      if (mapList(v.ring)) hit = true;
      const seen = v.seen as Record<string, unknown> | undefined;
      if (seen && typeof seen === 'object' && typeof seen.attachments === 'string') {
        const list = seen.attachments.trim().split(/\s+/).filter(Boolean);
        if (list.some((x) => renamed.has(x))) { seen.attachments = list.map((x) => renamed.get(x) ?? x).join(' '); hit = true; }
      }
    }
  } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const v = parsed as Record<string, unknown>;
    if (name === ATTACH_TAG) {
      if (v.on !== undefined) { const [n, ok] = mapId(v.on); if (ok) { v.on = n; hit = true; } }
    } else if (name === GLUE_TAG) {
      for (const k of ['from', 'to']) {
        const g = v[k] as Record<string, unknown> | undefined;
        if (g && typeof g === 'object' && g.shape !== undefined) { const [n, ok] = mapId(g.shape); if (ok) { g.shape = n; hit = true; } }
      }
    } else if (name === PIN_TAG) {
      for (const k of ['tail', 'head']) {
        const p = v[k] as Record<string, unknown> | undefined;
        if (p && typeof p === 'object' && mapList(p.ref)) hit = true;
      }
    } else if (name === MORPH_TAG || name === TURN_MORPH_TAG) {
      for (const k of ['pairs', 'shifts']) if (Array.isArray(v[k])) for (const e of v[k] as unknown[]) if (mapList(e)) hit = true;
      if (Array.isArray(v.slides)) for (const e of v.slides as unknown[]) if (Array.isArray(e)) for (const side of e) if (mapList(side)) hit = true;
    } else if (name === MORE_TAG) {
      if (v.reagentFor !== undefined) { const [n, ok] = mapId(v.reagentFor); if (ok) { v.reagentFor = n; hit = true; } }
      const p = v.pin as Record<string, unknown> | undefined;
      if (p && typeof p === 'object' && mapList(p.ref)) hit = true;
      const fm = v.frame as Record<string, unknown> | undefined;
      if (fm && typeof fm === 'object') for (const k of ['atoms', 'captions', 'arrows', 'shapes']) if (mapList(fm[k])) hit = true;
      if (Array.isArray(v.depth)) {
        for (const e of v.depth as unknown[]) {
          if (!Array.isArray(e)) continue;
          const [n, ok] = mapId(e[1]);
          if (ok) { e[1] = n; hit = true; }
          if (typeof e[2] === 'string') {
            const at = e[2].indexOf(':');
            if (at >= 0) {
              const ids = e[2].slice(at + 1).split(',').filter(Boolean);
              if (ids.some((x) => renamed.has(x))) { e[2] = `${e[2].slice(0, at + 1)}${ids.map((x) => renamed.get(x) ?? x).sort().join(',')}`; hit = true; }
            }
          }
        }
      }
      if (Array.isArray(v.z)) {
        for (const e of v.z as unknown[]) {
          if (!Array.isArray(e)) continue;
          const [n, ok] = mapId(e[1]);
          if (ok) { e[1] = n; hit = true; }
        }
      }
    }
  }
  return hit ? JSON.stringify(parsed) : null;
}

/**
 * A ChemDraw table's cell pages by their places ("row,column"), as gridOf puts them when the table
 * is read (each cell's box read as the reader reads it, cellPageBox), with the grid's row and column
 * counts; null when a cell has no box, two share a place or they don't make a grid.
 */
function pagesByGridPlace(pages: Element[]): { places: Map<string, Element>; rows: number; cols: number } | null {
  const of = new Map<ReadCell, Element>();
  for (const p of pages) {
    const bb = cellPageBox(p);
    if (!bb) return null;
    const [x1, y1, x2, y2] = bb;
    of.set({ x1, y1, x2, y2, cell: { runs: [] }, borders: { left: 0, top: 0, bottom: 0, right: 0 } }, p);
  }
  const grid = gridOf([...of.keys()]);
  if (!grid) return null;
  const out = new Map<string, Element>();
  grid.rows.forEach((row, r) => row.forEach((c, k) => {
    const p = of.get(c);
    if (p) out.set(`${r},${k}`, p);
  }));
  return out.size === pages.length ? { places: out, rows: grid.rows.length, cols: grid.cols.length } : null;
}

/** The numbers of a place or box as the file has them, split as placesOf splits them ("100 200" or "100,200"). */
function nums(v: string | null): number[] {
  return v?.trim() ? v.trim().split(/[\s,]+/).map(Number) : [];
}

function rgbHex(c: Element): string {
  const h = (k: string) => Math.round(Math.max(0, Math.min(1, Number(c.getAttribute(k) ?? 0))) * 255).toString(16).padStart(2, '0');
  return '#' + h('r') + h('g') + h('b');
}

/** Move an element and everything inside it (a curve's CurvePoints too: ChemDraw places a curve by them alone). */
function shift(e: Element, dx: number, dy: number): void {
  if (!dx && !dy) return;
  for (const name of [...POSITION_ATTRS, 'CurvePoints']) {
    const v = e.getAttribute(name);
    if (v === null) continue;
    // (from where it was read: one too far from the page was brought closer)
    const n = nums(v).map((x) => nearPlace(x));
    const is3D = name.endsWith('3D');
    const out = n.map((x, i) => (is3D ? (i % 3 === 0 ? x + dx : i % 3 === 1 ? x + dy : x) : i % 2 === 0 ? x + dx : x + dy));
    e.setAttribute(name, out.map((x, i) => (is3D && i % 3 === 2 ? String(x) : f2(x))).join(' '));
  }
  for (const c of kids(e)) shift(c, dx, dy);
}

/** The elements a shape may have been read from (for its group, place in the stacking order, tags and steps). */
/** What a reaction step lists its structures and text in. */
const STEP_LISTS = ['ReactionStepReactants', 'ReactionStepProducts', 'ReactionStepPlusses', 'ReactionStepObjectsAboveArrow', 'ReactionStepObjectsBelowArrow'];
const SHAPE_ELEMENTS = ['graphic', 'embeddedobject', 'table', 'group', 'curve', ...CD_OBJECTS];
/** The elements a shape's own tags (name, hidden, animation piece) can be put on: a ring fill is written as a ColoredMolecularArea in its structure. */
const TAGGED_SHAPE_ELEMENTS = [...SHAPE_ELEMENTS, 'ColoredMolecularArea'];

/** The points of a ChemDraw TLC plate or spectrum, and of what it holds (an Rf label's place). */
const CD_POSITION_ATTRS = [...POSITION_ATTRS, 'TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];

/** Where a point in one box goes in another (a move, or a move and a stretch); null if either box is empty. */
function boxMap(from: { x1: number; y1: number; x2: number; y2: number }, to: { x1: number; y1: number; x2: number; y2: number }): ((x: number, y: number) => [number, number]) | null {
  const fw = from.x2 - from.x1, fh = from.y2 - from.y1;
  if (!(Math.abs(fw) > 1e-9 && Math.abs(fh) > 1e-9) || ![to.x1, to.y1, to.x2, to.y2].every(Number.isFinite)) return null;
  const sx = (to.x2 - to.x1) / fw, sy = (to.y2 - to.y1) / fh;
  return (x, y) => [to.x1 + (x - from.x1) * sx, to.y1 + (y - from.y1) * sy];
}

/** Moves (and stretches) every point of a ChemDraw object and of what it holds; a box stays written smallest corner first. */
function moveCdObject(e: Element, map: (x: number, y: number) => [number, number]): void {
  for (const name of CD_POSITION_ATTRS) {
    const v = e.getAttribute(name);
    if (v === null) continue;
    // (from where it was read, as in shift)
    const n = nums(v).map((x) => nearPlace(x));
    if (name.endsWith('3D')) {
      const out = n.map((x) => x);
      for (let i = 0; i + 1 < n.length; i += 3) [out[i], out[i + 1]] = map(n[i], n[i + 1]);
      e.setAttribute(name, out.map((x, i) => (i % 3 === 2 ? String(x) : f2(x))).join(' '));
      continue;
    }
    const out: number[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) pushAll(out, map(n[i], n[i + 1]));
    if (name === 'BoundingBox' && n.length === 4) {
      // all four corners, so a turned plate's box still holds it
      const cs = [map(n[0], n[1]), map(n[2], n[1]), map(n[2], n[3]), map(n[0], n[3])];
      const [p, q, r, t] = cs;
      out.splice(0, 4, Math.min(p[0], q[0], r[0], t[0]), Math.min(p[1], q[1], r[1], t[1]), Math.max(p[0], q[0], r[0], t[0]), Math.max(p[1], q[1], r[1], t[1]));
    }
    e.setAttribute(name, out.map(f2).join(' '));
  }
  for (const c of kids(e)) moveCdObject(c, map);
}

/** Are two entities equal, ignoring the listed fields? */
/** Attributes that name other objects by id (in kept ChemDraw objects: BracketedObjectIDs, BasisObjects, GraphicID…). */
export const REF_ATTR = /(ID|IDs|Objects)$/;
/** Whether an ion of one element typed with no hydrogens (O−, C−, N+) would gain some with its charge beside it. */
const gainsHydrogens = (a: MiniAtom): boolean => !a.hCount && hasImplicitH(a.z) && implicitHydrogens(a.z, 0, a.charge) > 0;

/** What a table cell's page holds that this program writes itself (keepTableParts). */
const CELL_OWN = new Set(['t', 'border', 'fragment']);

/** What a closed curve can hold: a path shape with any other setting is written as a design shape. */
const PATH_CURVE_KEYS = new Set(['id', 'grp', 'grpPath', 'grpName', 'stack', 'piece', 'kind', 'geo', 'x1', 'y1', 'x2', 'y2', 'color', 'z', 'filled', 'fill', 'dashed', 'bold', 'lineWidth']);

/** The widths and spacings a bond can have of its own, here and in ChemDraw's file (where a structure's fragment can hold them too). */
const OWN_WIDTHS = ['s', 'boldWidth', 'hashSpacing', 'marginWidth', 'bondLength', 'bondSpacing'] as const;
/** ChemDraw's two settings for showing an unlabeled carbon's C: one that ends a chain, and one that doesn't. */
const CARBON_ATTRS = ['ShowTerminalCarbonLabels', 'ShowNonTerminalCarbonLabels'] as const;
const WIDTH_ATTRS = ['LineWidth', 'BoldWidth', 'HashSpacing', 'MarginWidth', 'BondLength', 'BondSpacing'] as const;

/**
 * A step as the file had it, less the texts and shapes ('c' and 's' roles) taken out of the drawing
 * since: deleting one lets go of its role (chem/gone-atoms.ts), which is no change to the rest of the
 * step, so a step otherwise as the file had it stays as the file wrote it.
 */
function withoutGoneParts(st: StepRoles | undefined, doc: Doc): StepRoles | undefined {
  if (!st) return st;
  const gone = (x: unknown) => { const m = typeof x === 'string' ? /^([cs])(\d+)$/.exec(x) : null; return !!m && !(m[1] === 'c' ? doc.captions : doc.shapes).has(Number(m[2])); };
  const out = { ...st } as unknown as Record<string, unknown>;
  for (const k of ROLE_LISTS) {
    const l = out[k];
    if (Array.isArray(l) && l.some(gone)) out[k] = l.filter((x) => !gone(x));
  }
  return out as unknown as StepRoles;
}

/** The box round `r` turned `deg` degrees (clockwise on the page) about `at`. */
function turnedBox(r: Rect, at: Vec, deg: number): Rect {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const ps = [[r.x1, r.y1], [r.x2, r.y1], [r.x2, r.y2], [r.x1, r.y2]].map(([x, y]) => ({
    x: at.x + (x - at.x) * cos - (y - at.y) * sin, y: at.y + (x - at.x) * sin + (y - at.y) * cos,
  }));
  return { x1: minOf(ps.map((p) => p.x)), y1: minOf(ps.map((p) => p.y)), x2: maxOf(ps.map((p) => p.x)), y2: maxOf(ps.map((p) => p.y)) };
}

/** An elbow connector's bends as a Bézier path of straight pieces (each handle on its own point), for ChemDraw. */
function elbowBez(r: Arrow, turnOf?: TurnOf): Vec[] | null {
  const route = elbowRoute(r, turnOf);
  if (route.length < 2) return null;
  const out: Vec[] = [route[0]];
  for (let i = 1; i < route.length; i++) out.push(route[i - 1], route[i], route[i]);
  return out;
}

/** Whether a table element (or the group round it) holds a structure in a cell, as cdxml.ts readTable reads one (not a lone label it reads as the cell's text). */
function cellStructures(e: Element): boolean {
  const table = e.nodeName === 'table' ? e : descendants(e).find((k) => k.nodeName === 'table');
  if (!table) return false;
  return kids(table).some((pg) => pg.nodeName === 'page' && kids(pg).some((f) => {
    // (as the reader tells them apart: a lone Na+ or BF4- is a structure; coordinators #932)
    return f.nodeName === 'fragment' && !cellLabelText(f);
  }));
}

/** The color, font and size of each character of a label's text, by character, in order. */
type RunLook = Record<'font' | 'size' | 'color', string | null>;
function runLooks(t: Element): Map<string, RunLook[]> {
  const out = new Map<string, RunLook[]>();
  for (const c of [...t.childNodes]) {
    if (c.nodeName !== 's') continue;
    const e = c as Element;
    const look: RunLook = { font: e.getAttribute('font'), size: e.getAttribute('size'), color: e.getAttribute('color') };
    for (const ch of e.textContent ?? '') { const l = out.get(ch) ?? []; l.push(look); out.set(ch, l); }
  }
  return out;
}

/**
 * A label's runs, written again for its text turned round (OMe as MeO), given back the color, font
 * and size each character had before (the k-th O the k-th O's): a run whose characters had
 * different looks is split where they change.
 */
function restyleRuns(t: Element, looks: Map<string, RunLook[]>, el: (name: string, attrs: Record<string, string | number>) => Element): void {
  const used = new Map<string, number>();
  for (const c of [...t.childNodes]) {
    if (c.nodeName !== 's') continue;
    const s = c as Element;
    const pieces: { text: string; look: RunLook | undefined }[] = [];
    for (const ch of s.textContent ?? '') {
      const k = used.get(ch) ?? 0;
      used.set(ch, k + 1);
      const look = looks.get(ch)?.[k];
      const last = pieces[pieces.length - 1];
      if (last && last.look?.font === look?.font && last.look?.size === look?.size && last.look?.color === look?.color) last.text += ch;
      else pieces.push({ text: ch, look });
    }
    for (const p of pieces) {
      const n = el('s', {});
      for (const at of [...s.attributes]) n.setAttribute(at.name, at.value);
      if (p.look) for (const k of ['font', 'size', 'color'] as const) { const v = p.look[k]; if (v !== null) n.setAttribute(k, v); }
      n.textContent = p.text;
      t.insertBefore(n, s);
    }
    t.removeChild(s);
  }
}
