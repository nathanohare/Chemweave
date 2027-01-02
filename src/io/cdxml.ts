// Reading ChemDraw CDXML files: structures (atoms, bonds, abbreviations), captions with
// their formatting, arrows, and the common graphics (lines, boxes, circles, brackets,
// charge symbols). Anything not understood yet is counted and skipped, never fatal.

import { lineStartsIn } from './line-starts';
import { inflateCapped, unpackBudget, type UnpackBudget } from './inflate-capped';
import { hLabel, labelHydrogens, labelWithoutCharge, radicalElectrons, statedHLabel } from '../chem/hydrogen-count';
import { plainAnionEnds } from '../chem/hapto';
import { rNumberDigits } from '../chem/r-numbers';
import { tint } from '../colours';
import { pathId, freeformId } from '../design/geo';
import { parseGuides } from '../editor/guides';
import { fillFrameMembers, frameFromTag } from '../editor/frames';
import { newBracketPair } from '../editor/groups';
import { keptName } from '../group-numbers';
import { hybridsOnPage, readHybridAtom, readHybridBond } from '../chem/hybrid';
import { sanitizeEcount } from '../chem/ecount-settings';
import { soundPlateDSplit } from '../design/dsplit';
import { soundEnergyZeros } from '../design/energy';
import { soundChart, soundCrystalLook, soundShapeField } from './clip-check';
import { pinAxes, soundOrbitalTag } from './orbital-tag';
import { sigmaBonds } from '../chem/orbital-follow';
import { farPlacesRead, MAX_PLACE, placesOf } from './far-places';
import { broughtNear } from './cdxml-near';
import { ATTACH_TAG, CHEM_TAG, IGNORE_TAG, RESULTS_TAG, attachFromTag, attachedBy, attachedNode, fillAttachments } from '../editor/attached';
import { chemText, ionOfOneMass, readSpecies } from '../chem/species';
import { highlightStyleFromTag } from '../render/highlight';
import { attachRingFills, FILL_MAX_RING, ringGeometry } from '../chem/ring-fill';
import { paperOf } from './cdxml-print';
import { lipDirection } from '../chem/polymer';
import { fragRef } from './kept-refs';
import { renameOldTorsionCharts, Doc, Atom, Bond, BondDisplay, TextRun, Arrow, Shape, Entity, Kind, StereoLabel, Caption, StepRoles, MorphStep, CHIRAL_FLAGS, keptKey, keptElementId, PARTIAL, PAPER, fileOrderShown, type Pin, type ArrowTextLook, type ArrowKind, type OrbitalTag, type PictureFx, type ShapeMath, type Media, type HighlightStyle } from '../model';
import { TEXT_TAG, parseTextTag, runsFromChemDraw } from '../text/chemdraw-text';
import { readPageTag } from '../page-grid';
import { cleanIgnoredText, cleanTypesOff, readIgnored } from '../warnings/control';
import { cleanAnswers, DocStyle, MAP_LOOKS, mapBoxStyle, type MapLook } from '../style';
import { elementNumber, hasImplicitH, holdsMetal, implicitHydrogens, isMetalLabel, SYMBOLS } from '../chem/elements';
import { sayLabelEnds } from '../chem/label-ends';
import { insideOther, insideSays, sayFileEnds, pointNodes, turnedLate, turnedRound } from './label-turn';
import { metalLigandAtoms, saysOwnCharge } from '../chem/hapto-kekule';
import { addFileNicknames, atomLabelGraph, fileLabelZ, labelGraph, smilesHasStereo, hydronium, labelBonds, labelDir, labelLook, labelSpec, loneHydrogenFirst } from '../chem/labels';
import { signIsTheTexts } from '../chem/label-own-marks';
import { signedTextValences } from '../chem/given-pairs';
import { writeMark, type MarkPos } from '../chem/label-marks';
import { ringBonds, ringsAmong, ringsThroughBond } from '../chem/aromatic';
import { cleanSmart } from '../chem/smart-scheme';
import { type Vec, DEG, boundArcDegrees } from '../geom';
import { arrowEllipse, chordLocal, ellipseArcPoints, headBend, swapHalf } from '../objects';
import { pinSymbols } from '../chem/pins';
import { flagOwners, stickFlag } from '../chem/chiral-flag';
import { PartCutOff, kids, descendants, withoutDoctype, nestingDepth, nestedDeeperThan, MAX_NESTING, MAX_OBJECT_ID, partNestingLimit } from './xml';
import { styleFromFace, isSymbolFont, fromSymbolFont, symbolOnlyByChoice, plainByChoice } from '../richtext';
import { dataUrl, fromDataUrl, imageSize } from '../render/images';
import { rasterSize } from '../render/image-header';
import { emfToSvg } from '../render/emf-read';
import { bmpOfDib, dibInWmf, emfInWmf } from '../render/wmf-read';
import { tidyFx } from '../render/picture-fx';
import { TABLE_TAG, cellLabelText, tableGroupOf, isTableGroup, type TableParts, applyTableTag, cellPageBox, gridOf, linesFromBorders, parseTableTag, sharedBorders, tableBorders, tableShapeKey, withTableMarks, type ReadCell } from './cdxml-table';
import { layoutTable, NOTE_SCALE } from '../table';
import { arialWidth } from '../text-metrics';
import { STYLE_ARROW_LIMITS, cleanScheme, withinRange } from '../drawing-styles';
import { cleanTiedLook } from '../editor/tied-look';
import { freshBox, withoutBook, type ChartBox } from '../sheet/chart-box';
import { relinkNewman } from '../design/newman';
import { withLevel, type MoLevel } from '../design/mo';
import { crystalSrc, type PlateData } from '../design/plates';
import { wholeSize } from '../render/crop';
import { cdObjectPicture } from './chemdraw-objects';
import { depthsFromWedges, drawnDepthWedges, drawnHand, keepShapeWedges, shapedRingIn, unreadShapedRing } from '../chem/ring-views';
import { onContactsOnly, wedgeEnd } from '../chem/stereo';

/** Said on opening a file with a chair whose wedge disagrees with its shape (#321 on #1148). */
export const CHAIR_WEDGE_NOTE = 'A ring drawn as a chair had a wedge or hash that disagreed with its shape (changed in another program?). It is drawn plain, as Chemweave reads the configuration from the chair\'s shape: check it.';
/** Said on opening a chair saved here with a wedge drawn by hand that disagrees with its shape: neither is changed. */
export const CHAIR_WEDGE_KEPT_NOTE = 'A wedge or hash on a ring drawn as a chair disagrees with the ring\'s shape. Both are kept as drawn: check it, as the configuration is not clear.';
/** Said when a chart's or an equation's own data in the file is damaged. */
const DAMAGED_DATA_NOTE = 'The data of a chart or equation in this file is damaged, so it came in as a picture.';
/** Said of a file with a mass number on one of several like atoms inside a group label (an O of CO2H), which the label can't show. */
export const INNER_ISOTOPE_NOTE = 'A label has a mass number on one of its inner atoms that can\'t be shown there, so formulas and exports leave it out. To keep it, use Expand Label and set the isotope on that atom.';
/** What is said of a label whose mass number is on an atom of an abbreviation in it, ¹⁸O in OAc. */
export const HIDDEN_ISOTOPE_NOTE = 'A label has a mass number on an atom of an abbreviation, where it can\'t be shown. Formulas and exports have it. To see it, use Expand Label.';
/** Said of a file whose fused or bridged rings are drawn in perspective with nothing to tell their stereochemistry (unreadShapedRing). */
export const UNREAD_SHAPE_NOTE = 'Fused or bridged rings are drawn in perspective with nothing in the file to tell front from back, so their stereochemistry can\'t be read. Add wedges, or draw them again from a template, if you need it.';
import { MORE_TAG, atomMoreIn, bondMoreIn, captionMoreIn, labelSeen, captionAt, textSeen, fragMoreIn, drawnPrint, zPrint, arrowMoreIn, shapeMoreIn, type RefKind, type RefIn } from './cdxml-more';
import { maxOf, minOf, pushAll } from './min-max';
import { addCount, CDX_OBJECT, cdxObjectName, skippedText } from './chemdraw-names';
import { cutTo } from '../text/space-runs';
import { plainMeasure } from '../chem/reaction';
import { factNotes, type ReadFacts } from './chemdraw-notes';
import { labelIsotopeAtom } from '../chem/label-own-marks';

export interface ReadStats {
  atoms: number;
  bonds: number;
  captions: number;
  arrows: number;
  shapes: number;
  skipped: Record<string, number>;
  /** Things to tell the user on opening (a frame's drawing kept as plain objects, G1-13). */
  notes?: string[];
  /** What the counted notes were made from, and the notes that aren't counted: for a file of several drawings (an Office file's ChemDraw objects), which adds them up (chemdraw-object.ts). */
  told?: ReadFacts;
  otherNotes?: string[];
  /** The file was damaged (cut off, say) and only what could be read is here: set when it was opened anyway (`readCdxml`'s `damaged: 'open'`). */
  damaged?: boolean;
  /** ChemDraw element lists read as a label or plain atom (a drawing has no list of elements for an atom): Find Structure in Files says so too. */
  elementLists?: number;
  /** The abbreviations whose group has stereochemistry (stereoAbbreviationNote): a paste says so too. */
  stereoAbbreviations?: string[];
  /** The abbreviations whose stereochemistry in an inner fragment is lost (lostStereoAbbreviationNote): a paste says so too. */
  lostStereoAbbreviations?: string[];
  /** The file's abbreviations kept for a group other than the person's own of that name (keptAbbreviationNote): a paste says so too. */
  keptAbbreviations?: string[];
  parseMs: number;
  buildMs: number;
}

export { addCount, skippedText };

/** What the reader of a ChemDraw file could not keep or show, a sentence each, as opening the file says it. */
export function chemDrawNotes(stats: Pick<ReadStats, 'skipped' | 'notes'>): string[] {
  const left = skippedText(stats.skipped);
  return [...(left ? [`Not shown yet: ${left}.`] : []), ...(stats.notes ?? [])];
}

const num = (el: Element, name: string, def = 0): number => {
  const v = el.getAttribute(name);
  if (v === null) return def;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : def;
};

const pts = placesOf;

/** What reading a CDXML file throws when it is cut off or otherwise damaged (so a caller can offer to open what can be read). */
export class DamagedCdxml extends Error {
  constructor() {
    super("This CDXML file is damaged and can't be read.");
    this.name = 'DamagedCdxml';
  }
}

/** The most an object's id in a CDXML file may be: ids are 32-bit whole numbers (CDX gives each object a UINT32), as MAX_OBJECT_ID. */
const MAX_FILE_ID = MAX_OBJECT_ID;
/** Whether a file's id is one that can be kept as it is: a whole number from 1 to MAX_FILE_ID. A larger or non-finite one would stall the numbers new objects take (nextId past 2^53 stops counting). */
export const isFileId = (v: number): boolean => Number.isInteger(v) && v > 0 && v <= MAX_FILE_ID;

/**
 * A damaged file's start that can be read: the text up to a whole tag (the first thing that is not
 * XML, or a closing tag that doesn't match, ends it), with the elements still open closed. It is
 * what a file cut off by a failed copy comes to; the part lost is gone. With `reads`, the longest
 * start that `reads` accepts (a bad entity or stray "<" further on is left off too). Null when no
 * CDXML element was begun, or nothing reads.
 */
export function readableStart(text: string, reads?: (candidate: string) => boolean): string | null {
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^<>[]*(?:\[[^\]]*\][^<>[]*)*>|<(\/?)([A-Za-z_][\w:.-]*)((?:(?:"[^"]*"|'[^']*'|[^>"'\w:.-])(?:"[^"]*"|'[^']*'|[^>"'])*)?)>/iy;
  // what XML can't hold (a stretch of NULs from a bad copy), or a "<" that begins no tag
  const bad = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;
  /** The innermost element open, linked to the one it is in (a list of them copied at each tag filled the memory for a file nested deep). */
  interface Open { name: string; in: Open | null }
  let open: Open | null = null;
  /** Where each whole tag ends, and what is open there. */
  const steps: { end: number; open: Open | null }[] = [];
  let from = 0;
  // (each token looked for only at the next "<", which must begin one: looked for further on, every
  // unfinished tag went over the rest of the text, and a damaged file froze the app; a name is taken
  // whole, for the same reason)
  // bounded: each pass reads on past a whole tag
  for (let lt = text.indexOf('<'); lt >= 0; lt = text.indexOf('<', from)) {
    tokens.lastIndex = lt;
    const m = tokens.exec(text);
    if (!m || bad.test(text.slice(from, lt)) || bad.test(m[0])) break;
    from = tokens.lastIndex;
    const [, closing, name, rest] = m;
    if (name) {
      if (closing) { if (open?.name !== name) break; open = open.in; } else if (!rest.endsWith('/')) open = { name, in: open };
    }
    steps.push({ end: from, open });
    // (the drawing's own end: nothing after it is read)
    if (name === 'CDXML' && closing && !open) break;
  }
  const at = (i: number): string => {
    const close: string[] = [];
    for (let o = steps[i].open; o; o = o.in) close.push(`</${o.name}>`);
    return text.slice(0, steps[i].end) + close.join('');
  };
  // the first CDXML tag
  const first = text.indexOf('<CDXML');
  const lo0 = first < 0 ? -1 : steps.findIndex((x) => x.end >= first + 6);
  if (lo0 < 0) return null;
  if (!reads) return at(steps.length - 1);
  // what reads is a start of what reads (a shorter start of a start that reads still reads): look for the longest by halving
  let lo = lo0, hi = steps.length - 1;
  if (reads(at(hi))) return at(hi);
  if (!reads(at(lo))) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (reads(at(mid))) lo = mid; else hi = mid;
  }
  return at(lo);
}

/** Bond displays that say a bond points toward or away from the viewer (CDXML Bond_Display). */
const STEREO_DISPLAYS = new Set(['WedgeBegin', 'WedgeEnd', 'WedgedHashBegin', 'WedgedHashEnd', 'HollowWedgeBegin', 'HollowWedgeEnd']);

/**
 * Whether a label's inner fragment (a ChemDraw Nickname or Fragment node's group) has
 * stereochemistry: a wedged or hashed bond (Display), or an atom or bond with an R/S or E/Z
 * descriptor (AS, BS: CDX SDK, Atom_CIPStereochemistry and Bond_CIPStereochemistry).
 */
function innerHasStereo(inner: Element): boolean {
  for (const k of Array.from(inner.getElementsByTagName('*'))) {
    if (k.nodeName === 'b' && (STEREO_DISPLAYS.has(k.getAttribute('Display') ?? '') || ['E', 'Z'].includes(k.getAttribute('BS') ?? ''))) return true;
    if (k.nodeName === 'n' && ['R', 'S', 'r', 's'].includes(k.getAttribute('AS') ?? '')) return true;
  }
  return false;
}

/** The error for a ChemDraw file nested more than `levels` deep, naming the limit. */
const tooDeep = (levels: number) => new Error(`This ChemDraw file cannot be read: it has objects nested too deeply (more than ${levels.toLocaleString('en-US')} levels).`);


/**
 * What pasting a copy says (opening a file: factNotes) of an abbreviation whose group has stereochemistry
 * (a SMILES with @, / or \\): Expand Label draws it out, but only CDXML keeps it while it is a label.
 */
export function stereoAbbreviationNote(name: string): string {
  return `The abbreviation “${name}” in this copy has stereochemistry in its group. CDXML files keep it, as do other saved and exported files, copied SMILES and the chemistry checks where they can show it (not a trans double bond in a ring, nor some bridged-ring stereocenters), and Expand Label draws it out with its R/S and E/Z.`;
}

/** What pasting a copy says of an abbreviation held as an inner fragment whose stereochemistry is lost. */
export function lostStereoAbbreviationNote(name: string): string {
  return `The abbreviation “${name}” in this copy has stereochemistry in its group, which isn't kept: it is read without its R/S or E/Z. Draw the group out to show its stereochemistry.`;
}

/** What pasting a copy says of an abbreviation whose group differs from the person's own of that name. */
export function keptAbbreviationNote(name: string): string {
  return `This copy uses “${name}” for a different group from your abbreviation “${name}”. The copy's labels keep the copy's group; “${name}” typed as a label is still yours.`;
}

/**
 * Reads a CDXML file. `fileIds` says what each element id in the file became (so things a file
 * names by those ids, such as a slide's own references kept beside its drawings, find them again).
 * A damaged file throws DamagedCdxml, unless `damaged` is 'open': then what could be read is
 * returned, with `stats.damaged` set. With `pictures` false, pictures are not unpacked: each is
 * read as one that can't be shown.
 */
export function readCdxml(text: string, opts: { damaged?: 'open'; pictures?: false; /** The drawings brought closer to the page before this reading (broughtNear), for the note. */ brought?: number } = {}): { doc: Doc; stats: ReadStats; fileIds: Map<string, { kind: RefKind; id: number }> } {
  const t0 = performance.now(), farBefore = farPlacesRead() - (opts.brought ?? 0);
  let damaged = false;
  /** Bonds drawn plain that a file from an earlier version wedges for other programs (a chair's configuration): the file's wedge, and whether its narrow end is the bond's first atom. */
  const chairWedges = new Map<number, { display: BondDisplay; narrowFirst: boolean }>();
  // ChemDraw writes a DOCTYPE pointing at a web address; drop it so nothing is fetched.
  // (nested deeper than is read, MAX_NESTING below, or than the command line's --max-nesting: refused
  // before it is parsed, which took the command line minutes. The root element is a level of the text
  // but not of nestingDepth, hence the one more. Counted in the text as it is parsed, its DOCTYPEs cut
  // out: one written where no declaration goes would hide what follows it from the count)
  const most = Math.min(partNestingLimit(), MAX_NESTING + 1);
  const parse = (t: string) => {
    let cut: string;
    // (cut off inside a comment, or with one after the drawing that is never closed: a damaged file, below)
    try { cut = withoutDoctype(t); } catch (e) { if (!(e instanceof PartCutOff)) throw e; cut = '<parsererror/>'; }
    if (nestedDeeperThan(cut, most)) throw tooDeep(most - (most > MAX_NESTING ? 1 : 0));
    return new DOMParser().parseFromString(cut, 'application/xml');
  };
  const failed = (x: Document) => x.getElementsByTagName('parsererror').length > 0;
  let xml = parse(text);
  /** The text that was read: the source a save starts from (not the bytes after the drawing, nor a damaged file's unreadable end). */
  let readText = text;
  // (a file that isn't well-formed XML, one cut off by a failed copy: Chromium keeps the part read
  // before the error with a <parsererror> in it, which would open as part of the drawing; review
  // F106. Bytes after the drawing's end (an embedded object's stream padded with NULs) are left off.)
  if (failed(xml)) {
    const end = text.lastIndexOf('</CDXML>');
    const whole = end >= 0 && end + 8 < text.length ? parse(text.slice(0, end + 8)) : null;
    if (whole && !failed(whole)) { xml = whole; readText = text.slice(0, end + 8); }
    else if (!text.includes('<CDXML')) throw new Error('This does not look like a CDXML file.');
    else {
      // (opened anyway: what could be read, as far as the file goes)
      const start = opts.damaged === 'open' ? readableStart(text, (c) => !failed(parse(c))) : null;
      if (start === null) throw new DamagedCdxml();
      xml = parse(start);
      readText = start;
      damaged = true;
    }
  }
  const t1 = performance.now();
  const root = xml.documentElement;
  if (!root || root.nodeName !== 'CDXML') throw new Error('This does not look like a CDXML file.');
  // (the drawing is read by walks that call themselves once per level: a file nested thousands deep is refused, not read until the stack overflows)
  if (nestingDepth(root) > MAX_NESTING) throw tooDeep(MAX_NESTING);
  decodeTags(root);
  hoistOwnTags(root);
  const doc = new Doc();
  // Remember where each object came from, so saving can rewrite only what changed.
  const all = descendants(root);
  const ordOf = new Map<Element, number>();
  let maxId = 0;
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    ordOf.set(el, i);
    const v = Number(el.getAttribute('id'));
    if (isFileId(v) && v > maxId) maxId = v;
    // (an attachment point can name an atom the file hasn't got: a new one must not take that id)
    if (el.nodeName === 'n') for (const x of (el.getAttribute('Attachments') ?? '').split(/\s+/)) if (x && isFileId(Number(x)) && Number(x) > maxId) maxId = Number(x);
  }
  const ord = new Map<string, number>();
  /** A structure in a table cell is read from a copy: each copied element's original, and what each read from one became. */
  const cellOrig = new Map<Element, Element>();
  const cellAt = new Map<string, Element>();
  /** Which entity each element became (kind + id), for the references in reaction steps (worked out when first needed, once the file is read). */
  let refMap: Map<Element, string> | null = null;
  // (a structure in a table cell too, by its element in the file)
  const refOf = () => (refMap ??= new Map([...[...cellAt].map(([key, el]): [Element, string] => [el, key]), ...[...ord].map(([key, o]): [Element, string] => [all[o], key])]));
  const morphTags: [number, string][] = [];
  /** Turn steps' pairings, from their atoms' tags (set once every atom is read). */
  const turnMorphTags: [number, string][] = [];
  const pinTags: [number, string][] = [];
  /** Connectors' glue and bends, from their tags (set once the shapes are read). */
  const glueTags: [number, string][] = [];
  /** Auto-Animate Steps' pieces, from each thing's hidden tag (set on the things once the file is read). */
  const pieces: [Kind, number, number][] = [];
  /** Bracket pairs' shared numbers, by shape id. */
  const bracketPairs: [number, number][] = [];
  /** The two brackets each polymer or repeat group in the file names as its own. */
  const groupBrackets: [Shape, Shape][] = [];
  /** Atoms by their ids in the file, and what the file says about each tied caption (fillAttachments). */
  const atomOfNode = new Map<string, number>();
  const attachNodes = new Map<number, { node?: string; by?: Vec; box?: { x1: number; y1: number; x2: number; y2: number } }>();
  /** What each element id in the file became, and the objects with this program's settings tag (cdxml-more.ts). */
  const byFileId = new Map<string, { kind: RefKind; id: number }>();
  const moreTags: [RefKind, number, Element, string][] = [];
  const from = (kind: Kind, id: number, el: Element) => {
    if (kind === 'a') { const k = el.getAttribute('id'); if (k) atomOfNode.set(k, id); }
    if (kind !== 'y') {
      const k = el.getAttribute('id');
      if (k && !byFileId.has(k)) byFileId.set(k, { kind, id });
      const more = kids(el).find((t) => t.nodeName === 'objecttag' && t.getAttribute('Name') === MORE_TAG)?.getAttribute('Value');
      if (more) moreTags.push([kind, id, el, more]);
    }
    const o = ordOf.get(el);
    if (o !== undefined) ord.set(kind + id, o);
    else { const c = cellOrig.get(el); if (c) cellAt.set(kind + id, c); }
    const piece = Number(kids(el).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PIECE_TAG)?.getAttribute('Value'));
    if (Number.isInteger(piece) && piece > 0) pieces.push([kind, id, piece]);
    if (kind === 's') {
      const pair = Number(kids(el).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === BRACKET_PAIR_TAG)?.getAttribute('Value'));
      if (Number.isInteger(pair) && pair > 0) bracketPairs.push([id, pair]);
    }
  };
  const stats: ReadStats = { atoms: 0, bonds: 0, captions: 0, arrows: 0, shapes: 0, skipped: {}, parseMs: t1 - t0, buildMs: 0, ...(damaged ? { damaged: true } : {}) };
  // (bonds of an order this program has none for, 2.5 to 6: shown as the nearest, said once)
  let highOrders = 0;
  // (element lists, which a drawing holds as plain text labels: said once on opening)
  let elementLists = 0, unlabelledLists = 0, otherJoins = 0;
  // (counted as own keys: an element named like an object's own key, constructor, starts at 0 too)
  const skip = (what: string) => addCount(stats.skipped, what, 1);
  const other = (note: string) => { (stats.notes ??= []).push(note); (stats.otherNotes ??= []).push(note); };
  /** Variable attachments the file has somewhere else than the middle of their atoms: shown, at the middle (said in the notes, not as not shown). */
  let movedVariable = 0;
  /** What the file's compressed pictures may unpack to in all. */
  const pictureBudget = unpackBudget();
  /** Frames' drawings with the texts they drew as written (see takeFrameTexts). */
  const frameTexts = new Map<number, string[]>();
  /** Torsional energy charts whose name is as saved (TORSION_NAMED): not renamed from the old name. */
  const namedCharts = new Set<number>();
  /** Chiral flags kept inside a structure's fragment, as ChemDraw keeps them: the flag and the fragment. */
  const flagHomes: [number, Element][] = [];

  // Document style.
  const st: DocStyle = { ...doc.style, name: 'From file' };
  // sizes must be above zero (a hash spacing of 0 would draw hashes for ever)
  const size = (name: string, dflt: number) => { const v = num(root, name, dflt); return v > 0 ? v : dflt; };
  st.bondLength = size('BondLength', 30);
  st.lineWidth = size('LineWidth', 1);
  st.boldWidth = size('BoldWidth', 4);
  st.marginWidth = num(root, 'MarginWidth', 2);
  st.hashSpacing = size('HashSpacing', 2.7);
  st.bondSpacing = num(root, 'BondSpacing', 12);
  st.chainAngle = num(root, 'ChainAngle', 120);
  st.labelSize = size('LabelSize', 10);
  st.captionSize = size('CaptionSize', 12);
  st.captionFace = num(root, 'CaptionFace', 0);
  if (root.hasAttribute('LabelFace')) st.labelFace = num(root, 'LabelFace', 0); else delete st.labelFace;
  doc.style = st;
  // ChemDraw's highlight disc (measured from its own pictures): 0.27 bond lengths plus half a line width across
  const chemdrawHighlight: HighlightStyle = { shape: 'round', size: (0.27 * st.bondLength + st.lineWidth / 2) / (0.27 * st.bondLength) };

  // Colours: index 0 is black and 1 white; the colour table starts at index 2.
  const colors: string[] = ['#000000', '#ffffff'];
  const ct = all.find((e) => e.nodeName === 'colortable');
  if (ct) {
    for (const c of kids(ct)) {
      if (c.nodeName !== 'color') continue;
      const h = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
      colors.push('#' + h(num(c, 'r')) + h(num(c, 'g')) + h(num(c, 'b')));
    }
  }
  const color = (el: Element): string | undefined => {
    const v = el.getAttribute('color');
    if (v === null) return undefined;
    const c = colors[Number(v)];
    return c && c !== '#000000' ? c : undefined;
  };
  const bg = root.getAttribute('bgcolor');
  if (bg !== null && colors[Number(bg)]) doc.background = colors[Number(bg)];
  // the page: one sheet's drawing area (the page's box over how many sheets it spans)
  const pg = all.find((e) => e.nodeName === 'page');
  if (pg) doc.guides = parseGuides(kids(pg).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GUIDES_TAG)?.getAttribute('Value'));
  const arrowText = pg && kids(pg).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ARROW_TEXT_TAG)?.getAttribute('Value');
  if (arrowText) {
    try {
      const v = JSON.parse(arrowText) as { size?: unknown; arrowRatio?: unknown; captionRatio?: unknown; font?: unknown; resultsSize?: unknown; resultsFont?: unknown; width?: unknown; head?: unknown; headWidth?: unknown; scheme?: unknown };
      if (typeof v.size === 'number' && v.size > 0 && v.size < 400) doc.style.arrowTextSize = v.size;
      if (typeof v.arrowRatio === 'number' && Number.isFinite(v.arrowRatio) && v.arrowRatio >= 0.2 && v.arrowRatio <= 3) doc.style.arrowTextSizeRatio = v.arrowRatio;
      if (typeof v.captionRatio === 'number' && Number.isFinite(v.captionRatio) && v.captionRatio >= 0.2 && v.captionRatio <= 3) doc.style.captionSizeRatio = v.captionRatio;
      if (typeof v.font === 'string' && v.font.trim()) doc.style.arrowTextFont = v.font.trim().slice(0, 80);
      if (typeof v.resultsSize === 'number' && v.resultsSize > 0 && v.resultsSize < 400) doc.style.resultsTextSize = v.resultsSize;
      if (typeof v.resultsFont === 'string' && v.resultsFont.trim()) doc.style.resultsTextFont = v.resultsFont.trim().slice(0, 80);
      const pt = (x: unknown, k: keyof typeof STYLE_ARROW_LIMITS) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? withinRange(STYLE_ARROW_LIMITS[k], x) : undefined);
      if (pt(v.width, 'arrowWidth')) doc.style.arrowWidth = pt(v.width, 'arrowWidth');
      if (pt(v.head, 'arrowHeadLength')) doc.style.arrowHeadLength = pt(v.head, 'arrowHeadLength');
      if (pt(v.headWidth, 'arrowHeadWidth')) doc.style.arrowHeadWidth = pt(v.headWidth, 'arrowHeadWidth');
      const scheme = cleanScheme(v.scheme);
      if (scheme) doc.style.scheme = scheme;
      const id = cleanTiedLook((v as { id?: unknown }).id), tied = cleanTiedLook((v as { tied?: unknown }).tied);
      if (id) doc.style.idLook = id;
      if (tied) doc.style.tiedLook = tied;
    } catch { /* not ours to read */ }
  }
  const mapLook = pg && kids(pg).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === MAP_LOOK_TAG)?.getAttribute('Value');
  if (mapLook) {
    try {
      const v = JSON.parse(mapLook) as { look?: unknown; box?: unknown };
      if (MAP_LOOKS.some((l) => l.value === v.look)) doc.style.mapLook = v.look as MapLook;
      if (v.box !== undefined) doc.style.mapBox = mapBoxStyle(v.box);
    } catch { /* not ours to read */ }
  }
  const answers = pg && kids(pg).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ANSWERS_TAG)?.getAttribute('Value');
  if (answers) {
    try {
      const own = cleanAnswers(JSON.parse(answers));
      if (own) doc.style.pasteAnswers = own;
    } catch { /* not ours to read */ }
  }
  const off = pg && ownTagOf(pg, WARNINGS_OFF_TAG)?.getAttribute('Value');
  if (off) {
    try {
      const types = cleanTypesOff(JSON.parse(off));
      if (types) doc.style.warningsOff = types;
    } catch { /* not ours to read */ }
  }
  const slips = pg && ownTagOf(pg, TEXT_IGNORED_TAG)?.getAttribute('Value');
  if (slips) {
    try {
      const list = cleanIgnoredText(JSON.parse(slips));
      if (list) doc.style.textIgnored = list;
    } catch { /* not ours to read */ }
  }
  const pb = pts(pg?.getAttribute('BoundingBox') ?? null);
  const poster = pg?.getAttribute('DrawingSpace') === 'poster';
  // (only a poster's: another page's isn't used, so one extremely large moves nothing)
  const [posterW, posterH] = ['Width', 'Height'].map((k) => (poster ? pts(pg!.getAttribute(k))[0] : 0));
  if (poster && pb.length === 4 && pb.every(isFinite)) {
    // a poster is one sheet of its own size (Width and Height); WidthPages and HeightPages only say
    // how many sheets of paper it prints on
    const w = posterW > 10 ? posterW : pb[2] - pb[0], h = posterH > 10 ? posterH : pb[3] - pb[1];
    if (w > 10 && h > 10) doc.page = { w, h, grow: false, poster: true };
  } else if (pb.length === 4 && pb.every(isFinite)) {
    const wp = Math.max(1, Number(pg!.getAttribute('WidthPages')) || 1), hp = Math.max(1, Number(pg!.getAttribute('HeightPages')) || 1);
    const w = (pb[2] - pb[0]) / wp, h = (pb[3] - pb[1]) / hp;
    if (w > 10 && h > 10) {
      // the paper's name from ChemDraw's print record (its margins are its own), else from the page
      const sheet = paperOf(root.getAttribute('MacPrintInfo'));
      const pw = sheet ? sheet.w - 72 : w, ph = sheet ? sheet.h - 72 : h;
      const paper = PAPER.find((p) => (Math.abs(p.w - pw) < 2 && Math.abs(p.h - ph) < 2) || (Math.abs(p.w - ph) < 2 && Math.abs(p.h - pw) < 2));
      doc.page = { w, h, grow: true, ...(paper ? { name: paper.name } : {}), ...(wp > 1 ? { across: wp } : {}), ...(hp > 1 ? { down: hp } : {}) };
      // this program's page grid: which edges are fixed, and whether it is kept to its pages
      const grid = readPageTag(kids(pg!).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PAGE_TAG)?.getAttribute('Value'));
      if (grid) Object.assign(doc.page, grid);
    }
  }

  const fonts = new Map<string, string>();
  const ft = all.find((e) => e.nodeName === 'fonttable');
  // (a font's name is cut to 80 characters, as the style's fonts are: a damaged file can make it any length)
  if (ft) for (const f of kids(ft)) if (f.nodeName === 'font') fonts.set(f.getAttribute('id') ?? '', cutTo(f.getAttribute('name') ?? 'Arial', 80));
  // the drawing's label and caption fonts (a Symbol font is only for single characters)
  for (const [attr, key] of [['LabelFont', 'labelFont'], ['CaptionFont', 'captionFont']] as const) {
    const name = fonts.get(root.getAttribute(attr) ?? '');
    if (name?.trim() && !isSymbolFont(name)) doc.style[key] = name.trim();
  }

  // Charges drawn by a separate circled-charge graphic are not drawn again on the atom.
  const chargeShown = new Set<string>();
  for (const r of all) {
    if (r.nodeName === 'represent' && r.getAttribute('attribute') === 'Charge') chargeShown.add(r.getAttribute('object') ?? '');
  }

  /** The text pieces of a <t>. Symbol-font text becomes the characters it shows, unless `raw`. */
  const runsOf = (t: Element, raw = false): TextRun[] => {
    const out: TextRun[] = [];
    for (const s of kids(t)) {
      if (s.nodeName !== 's') continue;
      const face = num(s, 'face', 0);
      const fontName = fonts.get(s.getAttribute('font') ?? '');
      const run: TextRun = { text: s.textContent ?? '', ...styleFromFace(face) };
      const size = s.getAttribute('size');
      if (size !== null) run.size = Number(size);
      // Greek letters and signs written in the Symbol font become the characters they show
      if (isSymbolFont(fontName) && !raw) run.text = fromSymbolFont(run.text);
      // a run in another font than the captions' keeps it, Arial included (ChemDraw's own default)
      else if (fontName?.trim() && fontName.trim().toLowerCase() !== (doc.style.captionFont || 'Arial').toLowerCase()) run.font = fontName.trim();
      const c = color(s);
      if (c) run.color = c;
      out.push(run);
    }
    return out;
  };

  const usedIds = new Set<number>();
  const idFor = (el: Element): number => {
    const v = Number(el.getAttribute('id'));
    if (isFileId(v) && !usedIds.has(v)) { usedIds.add(v); return v; }
    const n = doc.newId();
    usedIds.add(n);
    return n;
  };

  /** A stereo label (ChemDraw's objecttag named "stereo"), placed relative to (ox, oy). */
  const stereoTag = (tag: Element, ox: number, oy: number): StereoLabel | undefined => {
    const st = kids(tag).find((k) => k.nodeName === 't');
    const runs = st ? runsOf(st) : [];
    const [sx, sy] = pts(st?.getAttribute('p') ?? null);
    const text = runs.map((r) => r.text).join('');
    if (!text || !Number.isFinite(sx) || !Number.isFinite(sy) || st!.getAttribute('Visible') === 'no') return undefined;
    const l: StereoLabel = { text, dx: sx - ox, dy: sy - oy, size: runs[0].size ?? 4.5, fromFile: true, ...(tag.getAttribute('PositioningType') === 'offset' ? { offset: true } : {}) };
    if (runs[0].italic) l.italic = true;
    return l;
  };

/** The atoms of a label's own fragment: element, charge, and whether its connection point is on it. */
function innerCharges(frag: Element): [number, number, boolean][] {
  const all = kids(frag), points = new Set(all.filter((k) => k.getAttribute('NodeType') === 'ExternalConnectionPoint').map((k) => k.getAttribute('id')));
  const joins = new Set(all.filter((k) => k.nodeName === 'b').flatMap((k) => { const b = k.getAttribute('B'), e = k.getAttribute('E'); return points.has(b) ? [e] : points.has(e) ? [b] : []; }));
  return all.filter((k) => k.nodeName === 'n').map((k) => [num(k, 'Element', 6), num(k, 'Charge', 0), joins.has(k.getAttribute('id'))]);
}

  interface PendingLabel { atom: Atom; text: string; hShown: number | null; groupName?: string; innerStereo?: boolean; inner?: { el: Element; own: boolean; tagged: boolean; order: string[] }; /** The text with its charge, and the charges of the inner atoms, where the file gives the charge only there. */ signed?: { text: string; look: { supDigits?: boolean; marks?: string }; inner: [number, number, boolean][] } }
  const pendingLabels: PendingLabel[] = [];
  // bare atoms (no text) whose node states its hydrogens: shown with a label where the valence rule gives another count
  const pendingStatedH: { atom: Atom; nh: number }[] = [];
  // carbons with ShowTerminalCarbonLabels or ShowNonTerminalCarbonLabels, their own or from their
  // fragment, page or document: shown by their bonds once all are read (terminal: one bond; non-terminal: two or more)
  /** Carbons shown by Show Carbon on the atom itself: their label says nothing of their charge, in any file. */
  const shownByNode = new Set<number>();
  const pendingCarbonShow: { atom: Atom; terminal: boolean; nonTerminal: boolean }[] = [];
  const ownFile = isOwnFile(root);
  /** Which end of its label each bond is at, as the file says (ENDS_TAG), by the label's atom. */
  const fileEnds = new Map<number, [bid: number, way: number, end: string][]>();
  /** Is this dashed line drawn with this program's own dashes: in its own file, or marked so (DASH_TAG) in another program's, and given no HashSpacing? */
  const ownDashes = (el: Element): boolean => el.getAttribute('HashSpacing') === null
    && (ownFile || kids(el).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === DASH_TAG));
  const inheritedYes = (el: Element, attr: string): boolean => {
    for (let p: Element | null = cellOrig.get(el) ?? el; p; p = p.parentElement) {
      const v = p.getAttribute(attr);
      if (v === 'yes') return true;
      if (v === 'no') return false;
    }
    return false;
  };
  /** Circles drawn inside structures: ring circles when they sit in the middle of an aromatic ring. */
  const pendingCircles: { x: number; y: number; oval: () => void }[] = [];

  /** Every bond read, by its id in the file, and the bonds the file says each one crosses. */
  const allBondIds = new Map<string, number>();
  const fileCrossings: [number, string[]][] = [];
  /** What lies in a structure's fragment besides its atoms, bonds and ring fills: drawn as it would be beside it, or said to be left out. */
  const readLoose = (e: Element) => {
    switch (e.nodeName) {
      case 'graphic': readGraphic(e); break; // circled charges and lone pairs sit with their structure
      case 'curve': readCurve(e); break; // (a metal complex's perspective ring ellipse, a wave)
      case 't': readCaption(e); break;
      case 'arrow': readArrow(e); break;
      case 'embeddedobject': case 'table': case 'group': case 'fragment': case 'spectrum': case 'tlcplate': case 'gepplate': case 'plasmidmap': skip(e.nodeName); break;
      default: break;
    }
  };
  const readFragment = (frag: Element) => {
    // text ChemDraw turned into a lone label on saving (Interpret Chemically): a text box again, as
    // it was written; ChemDraw's guess at what an unknown name is made of (DMAP as D, M, A, P) is not kept
    // (also such a label sharing a fragment with structures it has no bond to, as older ChemDraw
    // versions save them: the same text box, so it reads back the same once saved here)
    const bonded = new Set<string>();
    for (const k of kids(frag)) {
      if (k.nodeName === 'b') { bonded.add(k.getAttribute('B') ?? ''); bonded.add(k.getAttribute('E') ?? ''); }
      if (k.nodeName === 'n') for (const a of (k.getAttribute('Attachments') ?? '').trim().split(/\s+/)) bonded.add(a);
    }
    const asText = new Set<Element>();
    for (const n of kids(frag)) {
      if (n.nodeName !== 'n' || bonded.has(n.getAttribute('id') ?? '')) continue;
      const type = n.getAttribute('NodeType');
      const t = kids(n).find((k) => k.nodeName === 't');
      // (ChemDraw 25 keeps reagent text such as "MsCl, Et3N" as an AnonymousAlternativeGroup it couldn't interpret)
      // (one written here with its charge in a symbol beside it, Cl2 with a Radical Anion: as text it would be neutral Cl2)
      if (ownFile && type === 'Unspecified' && t && Number(n.getAttribute('Charge') ?? 0) && !/[+\-\u2212\u2013]\d*\s*$/.test(t.textContent ?? '')) continue;
      if (t && (type === 'Unspecified' || ((type === 'Fragment' || type === 'Nickname' || type === 'AnonymousAlternativeGroup') && n.getAttribute('NeedsClean') === 'yes'))) {
        const c = captionOf(t);
        if (c) {
          const cap = doc.addCaption({ id: idFor(t), ...c });
          from('c', cap.id, t);
          stats.captions++;
          asText.add(n);
        }
      }
    }
    if (asText.size && kids(frag).every((k) => k.nodeName !== 'n' || asText.has(k))) {
      // the text's own marks stay: a counter-ion's circled charge (BF4⊖, TfO⊖) sits in its fragment
      for (const g of kids(frag)) readLoose(g);
      return;
    }
    const nodeIds = new Map<string, number>();
    const labelLeads = new Map<number, number>();
    const pendingMulti: { id: number; key: string; ids: string[]; x: number; y: number; el: Element }[] = [];
    const variables: { id: number; x: number; y: number; ring: number[] | null }[] = [];
    for (const n of kids(frag)) {
      if (n.nodeName !== 'n' || asText.has(n)) continue;
      const type = n.getAttribute('NodeType');
      const [x, y] = pts(n.getAttribute('p'));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const id = idFor(n);
      if (type === 'MultiAttachment' || type === 'VariableAttachment') {
        // the middle of a ring or π-bond a metal is bonded to: its atoms are read once they all are
        const a = doc.addAtom(x, y, 0, { id, multi: [], ...(type === 'VariableAttachment' ? { variable: true } : {}) });
        if (kids(n).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === KEKULE_TAG)) a.kekule = true;
        pendingMulti.push({ id: a.id, key: n.getAttribute('id') ?? '', ids: (n.getAttribute('Attachments') ?? '').trim().split(/\s+/).filter(Boolean), x, y, el: n });
        nodeIds.set(n.getAttribute('id') ?? '', id);
        continue;
      }
      // read as plain atoms, which they aren't quite: said so in the read's warnings
      if (type === 'LinkNode') skip(`${type} node`);
      // (one with no label text, the list in its attribute only, is read as a plain atom, carbon unless it gives an element)
      if (type === 'ElementList' || type === 'ElementListNickname' || n.hasAttribute('ElementList')) {
        if (kids(n).some((k) => k.nodeName === 't')) elementLists++;
        else unlabelledLists++;
      }
      if (type === 'ExternalConnectionPoint') {
        // a point of attachment drawn on its own (the wavy line ending a substituent)
        const attachColor = color(n);
        const a = doc.addAtom(x, y, 0, { id, attach: n.getAttribute('ExternalConnectionType') ?? 'Unspecified', ...(attachColor ? { color: attachColor } : {}) });
        const num = Number(n.getAttribute('ExternalConnectionNum'));
        if (Number.isInteger(num) && num > 0) a.attachNum = num;
        from('a', a.id, n);
        nodeIds.set(n.getAttribute('id') ?? '', id);
        continue;
      }
      const inner = type === 'Fragment' || type === 'Nickname' ? kids(n).find((k) => k.nodeName === 'fragment') : undefined;
      // (a label's node has no element: with a mass number, it is that of the inner atom with the same one, the ¹⁸O of OMe)
      const mass = inner && !n.hasAttribute('Element') ? n.getAttribute('Isotope') : null;
      const marked = mass ? kids(inner!).filter((k) => k.nodeName === 'n' && k.getAttribute('Isotope') === mass) : [];
      const z = marked.length === 1 ? num(marked[0], 'Element', 6) : num(n, 'Element', 6);
      // (its element where the inner atoms with that mass number are of one, other than hydrogen, which is a D of the label's: the O of CH2OH, not the C the label joins by)
      const markedZ = new Set(marked.map((k) => num(k, 'Element', 6)));
      const isotopeZ = markedZ.size === 1 && !markedZ.has(1) ? [...markedZ][0] : undefined;
      // (none of them the atom the label is joined through, as the file has it: the second C of CH2CH3)
      const points = new Set(marked.length ? kids(inner!).filter((k) => k.getAttribute('NodeType') === 'ExternalConnectionPoint').map((k) => k.getAttribute('id')) : []);
      const joined = new Set(points.size ? kids(inner!).filter((k) => k.nodeName === 'b').flatMap((b) => { const p = b.getAttribute('B'), q = b.getAttribute('E'); return [...(points.has(p) ? [q] : []), ...(points.has(q) ? [p] : [])]; }) : []);
      const isotopeInside = joined.size > 0 && !marked.some((k) => joined.has(k.getAttribute('id')));
      // a label's charge may be kept only on an atom of its inner fragment (BF4− as ChemDraw saves it)
      const charge = n.hasAttribute('Charge') || !inner ? num(n, 'Charge', 0)
        : kids(inner).reduce((q, k) => q + (k.nodeName === 'n' ? num(k, 'Charge', 0) : 0), 0);
      const extra: Partial<Atom> = { id, charge, isotope: num(n, 'Isotope', 0) };
      Object.assign(extra, ignoredOf(n));
      const xyz = pts(n.getAttribute('xyz'));
      if (xyz.length === 3 && xyz.every(Number.isFinite)) extra.xyz = xyz as [number, number, number];
      const rad = n.getAttribute('Radical');
      if (rad === 'Singlet' || rad === 'Doublet' || rad === 'Triplet') extra.radical = rad.toLowerCase() as Atom['radical'];
      // a ring-fusion H: a filled dot (toward the viewer) or a hashed one (away)
      if (n.getAttribute('HDot') === 'yes') extra.hDot = 'dot';
      else if (n.getAttribute('HDash') === 'yes') extra.hDot = 'dash';
      const c = color(n);
      if (c) extra.color = c;
      if (chargeShown.has(n.getAttribute('id') ?? '')) extra.hideCharge = true;
      if (hybridsOnPage.allowed) Object.assign(extra, readHybridAtom(kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HYBRID_TAG)?.getAttribute('Value'), z, charge));
      const ls = n.getAttribute('LabelSize');
      const mw = Number(n.getAttribute('MarginWidth') ?? frag.getAttribute('MarginWidth'));
      if (mw > 0 && Math.abs(mw - st.marginWidth) > 1e-3) extra.marginWidth = mw;
      // (a size that is no size, 0, negative or not a number, is the document's: an atom drawn at it
      // would vanish or turn inside out)
      if (ls !== null && Number(ls) > 0 && isFinite(Number(ls))) extra.s = Number(ls) / st.labelSize;
      let t: Element | null = null;
      for (const ch of kids(n)) {
        if (ch.nodeName === 't') t = ch;
        else if (ch.nodeName === 'objecttag' && ch.getAttribute('Name') === 'stereo') {
          // ChemDraw's (R)/(S) label beside the atom
          const l = stereoTag(ch, x, y);
          if (l) extra.stereoLabel = l;
        } else if (ch.nodeName === 'objecttag' && ch.getAttribute('Name') === 'number') {
          // where the atom number sits (the ' key)
          const l = stereoTag(ch, x, y);
          if (l) {
            extra.numberLabel = { dx: l.dx, dy: l.dy, size: l.size };
            // its own colour and weight, as ChemDraw keeps them on the number's text
            const s = kids(kids(ch).find((k) => k.nodeName === 't') ?? ch).find((k) => k.nodeName === 's');
            const nc = s ? color(s) : undefined;
            const nf = s ? num(s, 'face', 0) & 7 : 0;
            if (nc && nc !== (color(n) ?? '#000000')) extra.numberLabel.color = nc;
            if (nf) extra.numberLabel.face = nf;
          }
        }
      }
      if (n.getAttribute('ShowAtomStereo') === 'yes') extra.showStereo = true;
      const enh = n.getAttribute('EnhancedStereoType');
      if (enh === 'Absolute') extra.enhStereo = { type: 'abs' };
      else if (enh === 'And' || enh === 'Or') {
        // (a group number is a whole number from 1: one such as 2.5 or -1 would make a molfile's
        // STERAC2.5 collection, which no reader takes; read as group 1; outside review of #1285)
        const g = num(n, 'EnhancedStereoGroupNum', 1);
        extra.enhStereo = { type: enh === 'And' ? 'and' : 'or', group: Number.isInteger(g) && g >= 1 ? g : 1 };
      }
      const groupTag = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GROUP_TAG)?.getAttribute('Value');
      // (a group saved with its label text counts only while ChemDraw shows that text: a label
      // retyped there, OMe to OEt, means a different group)
      // (the name a group was typed as, when its tag gives one: the label may be written differently)
      let groupName: string | undefined;
      if (groupTag) {
        let g: { label?: unknown; shown?: unknown; smiles?: unknown } | null = null;
        try { g = groupTag.trim().startsWith('{') ? JSON.parse(groupTag) : null; } catch { g = null; }
        const shown = kids(n).find((k) => k.nodeName === 't')?.textContent ?? '';
        if (!g) extra.group = groupTag;
        else if (typeof g.smiles === 'string' && (typeof g.label !== 'string' || g.label === shown || g.shown === shown)) {
          extra.group = g.smiles;
          if (typeof g.label === 'string') groupName = g.label;
        }
        // (the group holds its own atoms' charges, BF4− as [B-](F)(F)(F)F, as Contract Label keeps them: a charge
        // read for the node from its inner fragment, added up, that is just theirs is not the label's own as well;
        // one the node gives itself, Charge, is)
        if (extra.group && extra.charge && !n.hasAttribute('Charge')) {
          const gg = atomLabelGraph({ group: extra.group });
          if (gg && gg.atoms.reduce((q, m) => q + (m.charge ?? 0), 0) === extra.charge) extra.charge = 0;
        }
      }
      const altTag = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ALT_TAG)?.getAttribute('Value');
      if (altTag) extra.alt = altTag;
      const mapTag = Number(kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === MAP_TAG)?.getAttribute('Value'));
      if (Number.isInteger(mapTag) && mapTag > 0) {
        extra.mapNo = mapTag;
        const own = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === OWN_NUMBER_TAG)?.getAttribute('Value') ?? '';
        if (own === 'shown') extra.ownNumber = true;
        else if (own.startsWith('hidden ') && own.length > 7) extra.ownNumber = own.slice(7);
      }
      if (kids(n).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === FOCAL_TAG)) extra.focal = true;
      const ecount = readEcount(kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ECOUNT_TAG)?.getAttribute('Value'));
      if (ecount) extra.ecount = ecount;
      const hlA = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HIGHLIGHT_TAG)?.getAttribute('Value');
      if (hlA && /^#[0-9a-f]{6}$/i.test(hlA)) extra.highlight = hlA.toLowerCase();
      // ChemDraw's own atom highlight
      else if (n.hasAttribute('highlightColor') && colors[num(n, 'highlightColor', -1)]) {
        extra.highlight = colors[num(n, 'highlightColor', -1)];
        extra.hl = chemdrawHighlight;
      }
      const lookA = highlightStyleFromTag(kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HIGHLIGHT_LOOK_TAG)?.getAttribute('Value'));
      if (lookA && extra.highlight) extra.hl = lookA;
      const atomNumber = n.getAttribute('AtomNumber');
      if (atomNumber) extra.atomNumber = atomNumber;
      if (n.getAttribute('ShowAtomNumber') === 'yes') extra.showNumber = true;
      const atom = doc.addAtom(x, y, z, extra);
      // (a file this program wrote before it wrote both settings gave Show Carbon as the node's own
      // ShowTerminalCarbonLabels, whatever its bonds: still read so)
      if (z === 6 && ownFile && (n.getAttribute('ShowTerminalCarbonLabels') === 'yes' || n.getAttribute('ShowNonTerminalCarbonLabels') === 'yes')) atom.showCarbon = true;
      else if (z === 6) {
        const terminal = inheritedYes(n, 'ShowTerminalCarbonLabels');
        const nonTerminal = inheritedYes(n, 'ShowNonTerminalCarbonLabels');
        if (n.getAttribute('ShowTerminalCarbonLabels') === 'yes' || n.getAttribute('ShowNonTerminalCarbonLabels') === 'yes') shownByNode.add(atom.id);
        if (terminal || nonTerminal) pendingCarbonShow.push({ atom, terminal, nonTerminal });
      }
      from('a', id, n);
      const turnTag = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === TURN_MORPH_TAG)?.getAttribute('Value');
      if (turnTag) turnMorphTags.push([id, turnTag]);
      nodeIds.set(n.getAttribute('id') ?? '', id);
      stats.atoms++;
      if (t) {
        const runs = runsOf(t);
        // a label set in a face of its own (bold labels in a drawing whose labels are plain, or the other way)
        // (only what every run has: the italic t of tBu is the label's marks, not its face)
        const faces = kids(t).filter((k) => k.nodeName === 's').map((k) => num(k, 'face', 0));
        const face = faces.length ? faces.reduce((m, v) => m & v) : undefined;
        if (face !== undefined && (face & 1) !== ((st.labelFace ?? 0) & 1)) atom.face = face;
        // a label set in another font than the drawing's labels keeps it (not a Symbol font, which is for single characters)
        const s0 = kids(t).find((k) => k.nodeName === 's');
        const fontName = fonts.get(s0?.getAttribute('font') ?? '')?.trim();
        if (fontName && !isSymbolFont(fontName) && fontName.toLowerCase() !== (st.labelFont || 'Arial').toLowerCase()) atom.font = fontName;
        let shown = runs.map((r) => r.text).join('');
        // (superoxide and the like with only the 2 lowered, O₂−: kept as a character of its own, since O2− typed on the line is oxide's 2−)
        const low = !atom.charge && (!type || type === 'Element' || type === 'Unspecified' || type === 'Fragment' || type === 'Nickname') && /^[OS]2[-−]$/.test(shown) ? shown.length - 2 : -1;
        if (low > 0) {
          let from = 0;
          const cut = runs.findIndex((r) => (from += r.text.length) > low);
          const rest = runs.slice(cut + 1).filter((r) => r.text);
          // (its sign lowered with it, in one piece, too)
          if (runs[cut].sub && (rest.length ? runs[cut].text === '2' && !rest[0].sub : /^2[-−]$/.test(runs[cut].text))) runs[cut] = { ...runs[cut], text: runs[cut].text.replace('2', '₂'), sub: false };
        }
        shown = runs.map((r) => r.text).join('');
        let txt = shown;
        // the charge is part of the label text ("N+", "O2−", "Fe+2", "+H3N"); it is drawn from the charge
        // instead, and one the label doesn't show (no sign, and no circled charge beside it) isn't shown,
        // nor is one written where it can't be taken out (N+H3, or a + for each of two charges): the text
        // keeps its signs, and a charge drawn beside them would be there twice
        // (spaces round it are no part of the ion)
        const spaced = !!atom.charge && txt !== txt.trim() && (!type || type === 'Element') && withoutCharge(txt.trim(), atom.charge) !== txt.trim();
        if (spaced) txt = txt.trim();
        let bare = withoutCharge(txt, atom.charge);
        if (atom.charge && bare === txt) atom.hideCharge = true;
        // (its own mass typed raised before an ion's symbol, ²³Na⁺: drawn from the isotope instead, as its charge is)
        const mass = bare !== txt && (!type || type === 'Element') ? /^[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?=[A-Z])/.exec(bare)?.[0] ?? '' : '';
        const ownMass = mass && Number(mass.normalize('NFKC')) === atom.isotope ? mass.length : 0;
        bare = bare.slice(ownMass);
        // (O₂⁻, NH₄⁺ or H₃O⁺ with its count lowered as a character of its own: O2, NH4 or H3O with its charge beside it, which is drawn the same and read as the ion)
        txt = bare !== txt && /^(?:[A-Z][a-z]?H?[₀-₉]{1,2}|H[₀-₉]{1,2}[A-Z][a-z]?)$/.test(bare) ? bare.normalize('NFKC') : bare;
        // (an ion this program saved without its charge, as O⁻, which would be hydroxide with it: its mass typed before it, ¹⁸O⁻, is this one)
        if (ownFile && atom.isotope && !atom.charge && (!type || type === 'Element')) {
          const ion = ionOfOneMass(shown, 0);
          if (ion?.iso === atom.isotope && ion.z === atom.z) atom.isotope = 0;
        }
        // a group's node gives no element: its mass number is that of the atom the label joins by
        if (atom.isotope && !n.hasAttribute('Element') && type && type !== 'Element') {
          atom.z = isotopeZ ?? fileLabelZ({ label: txt, group: atom.group, isotope: atom.isotope });
          // (on one of a label's like atoms, an O of CO2H: which one can't be shown, so it is said)
          const g = isotopeZ !== undefined && !atom.group ? labelGraph(txt) : null;
          const at = g ? labelIsotopeAtom(txt, atom.z, g.atoms.map((x) => x.z), atom.isotope) : -1;
          // (nor on the label's first atom, where it is another of that element's)
          const elsewhere = at === 0 && isotopeInside;
          if (g && !g.atoms.some((x) => x.z === atom.z && x.iso === atom.isotope) && (at < 0 || elsewhere) && !(stats.otherNotes ?? []).includes(INNER_ISOTOPE_NOTE)) other(INNER_ISOTOPE_NOTE);
          // (in an abbreviation, the S of OTs, there is no symbol to write it before: it stays in formulas and files, and is said)
          else if (at > 0 && !labelSpec(atom.z, txt, 0, atom.isotope, 1, 1)?.isotope && !(stats.otherNotes ?? []).includes(HIDDEN_ISOTOPE_NOTE)) other(HIDDEN_ISOTOPE_NOTE);
          if (elsewhere) atom.isotope = 0;
        } else if (inner && !atom.isotope && !atom.group && !(stats.otherNotes ?? []).includes(INNER_ISOTOPE_NOTE)) {
          // (or only inside, where the label's text says none)
          const g = labelGraph(txt), heavy = kids(inner).filter((k) => k.nodeName === 'n' && num(k, 'Isotope', 0) && num(k, 'Element', 6) !== 1);
          if (g && heavy.some((k) => !g.atoms.some((x) => x.z === num(k, 'Element', 6) && x.iso))) other(INNER_ISOTOPE_NOTE);
        }
        // the label's inner fragment as ChemDraw has it (written back while the label is unchanged)
        const innerEl = kids(n).find((k) => k.nodeName === 'fragment');
        if (innerEl && type && typeof XMLSerializer !== 'undefined') {
          const nick = n.getAttribute('GenericNickname');
          atom.cdxInner = { label: txt, type, ...(nick ? { nick } : {}), xml: new XMLSerializer().serializeToString(innerEl), charge: atom.charge, x, y, ...(atom.isotope ? { isotope: atom.isotope } : {}), ...(atom.radical ? { radical: atom.radical } : {}) };
        } else if (type === 'Unspecified') {
          // a label ChemDraw couldn't interpret ((3,4)-MDP) stays one while unchanged: read as a group
          // and cleaned, ChemDraw turns it round
          atom.cdxInner = { label: txt, type, xml: '' };
        }
        // (the characters bonds meet are counted in the text as written, its charge in front too)
        const lead = chargelessSpan(spaced ? shown.trim() : shown, atom.charge).from + ownMass + (spaced ? shown.length - shown.trimStart().length : 0);
        if (lead) labelLeads.set(id, lead);
        const look = labelLookOf(runs, txt, lead);
        if (look.supDigits !== undefined) atom.supDigits = look.supDigits;
        if (look.marks) atom.labelMarks = look.marks;
        // (ChemDraw draws the text's size, whatever the node's LabelSize says)
        const size = runs[0]?.size;
        if (size && size > 0 && isFinite(size)) atom.s = size / st.labelSize;
        const lj = t.getAttribute('LabelJustification');
        const la = t.getAttribute('LabelAlignment');
        const ld = n.getAttribute('LabelDisplay');
        // stacked above or below, as ChemDraw draws it: not when the node says the label runs left or right
        const below = ld === 'Below' || (ld !== 'Left' && ld !== 'Right' && la === 'Below'), above = ld === 'Above' || (ld !== 'Left' && ld !== 'Right' && la === 'Above');
        // (stacked wins over centred)
        if (!above && !below && (la === 'Center' || t.getAttribute('Justification') === 'Center')) atom.centred = true;
        // which way the label runs: the node's LabelDisplay, else the text's LabelJustification;
        // LabelAlignment counts only for labels stacked above or below (the spec: multi-attached labels)
        if (above || below) { atom.just = 'auto'; atom.stacked = above ? 'up' : 'down'; if (t.getAttribute('LineHeight') === 'auto') atom.stackedLoose = true; }
        else if (ld === 'Left' || ld === 'Right') { atom.just = ld === 'Left' ? 'right' : 'left'; atom.fixedDir = true; }
        else if (ld === 'Center') atom.fixedDir = true;
        else if (lj === 'Right' || lj === 'Left') atom.just = lj === 'Right' ? 'left' : 'right';
        else if (la === 'Right') atom.just = 'left';
        else if (la === 'Left') atom.just = 'right';
        const tagged = /^(left|right) ([\s\S]*)$/.exec(ownTagOf(n, TURNED_TAG)?.getAttribute('Value') ?? '');
        const way = tagged && tagged[2] === t.textContent ? tagged[1] as 'left' | 'right' : undefined;
        if (way && atom.centred) { atom.just = way; atom.fixedDir = true; }
        const nh = n.getAttribute('NumHydrogens');
        const isPlain = !type || type === 'Element';
        const signed = innerEl && !lead && txt !== shown && !atom.group && !n.hasAttribute('Charge')
          ? { text: shown, look: labelLookOf(runs, shown), inner: innerCharges(innerEl) } : undefined;
        pendingLabels.push({ atom, text: txt, ...(signed ? { signed } : {}), hShown: isPlain && nh !== null ? Number(nh) : isPlain ? null : -1, ...(groupName !== undefined ? { groupName } : {}), ...(innerEl ? { inner: { el: innerEl, own: ownFile, tagged: !!way, order: (n.getAttribute('BondOrdering') ?? '').split(/\s+/) } } : {}), ...(innerEl && innerHasStereo(innerEl) ? { innerStereo: true } : {}) });
      } else if ((!type || type === 'Element') && n.hasAttribute('NumHydrogens')) {
        // CDX SDK, Atom_NumHydrogens: the number of implicit hydrogens on the atom; it is read on
        // every node, with or without a text (a carbene carbon is a bare node with NumHydrogens="2")
        const nh = Number(n.getAttribute('NumHydrogens'));
        if (Number.isInteger(nh) && nh >= 0) pendingStatedH.push({ atom, nh });
      }
    }
    for (const m of pendingMulti.splice(0)) {
      // (each once, and never another such point, which only a damaged file names: see Doc.updateAtom)
      const atoms = [...new Set(m.ids.map((x) => nodeIds.get(x)).filter((x): x is number => x !== undefined && !doc.atoms.get(x)?.multi))];
      // (one that can't be shown is no atom of the drawing: it stays in the file as it is)
      if (atoms.length >= 2) { from('a', m.id, m.el); doc.updateAtom(m.id, { multi: atoms }); if (doc.atoms.get(m.id)!.variable) variables.push({ ...m, ring: ringFromTag(m.el, nodeIds) }); }
      else { doc.removeAtom(m.id); nodeIds.delete(m.key); skip('multicenter attachment without its atoms'); }
    }
    const bondIds = new Map<string, number>();
    // ChemDraw lists near misses among a fragment's crossing bonds too, so every bond keeps its layer there
    const layered = kids(frag).some((k) => k.nodeName === 'b' && k.hasAttribute('CrossingBonds'));
    for (const b of kids(frag)) {
      if (b.nodeName !== 'b') { readLoose(b); continue; }
      let a1 = nodeIds.get(b.getAttribute('B') ?? '');
      let a2 = nodeIds.get(b.getAttribute('E') ?? '');
      if (a1 === undefined || a2 === undefined || a1 === a2) continue;
      const ord = b.getAttribute('Order') ?? '1';
      let order = ord === '2' ? 2 : ord === '3' ? 3 : ord === '4' ? 4 : ord === '1.5' ? 1.5 : ord === '0.5' ? PARTIAL : 1;
      // (ChemDraw's 2.5 to 6, which this program has no bond for: drawn as the nearest it has, not as
      // single, said once on opening, and written back as the file had it)
      const shownAs = fileOrderShown(ord);
      if (shownAs !== null) { order = shownAs; highOrders++; }
      let display: BondDisplay = 'solid';
      const disp = b.getAttribute('Display');
      let swap = false;
      let chairWedge: { display: BondDisplay; narrowFirst: boolean } | null = null;
      switch (disp) {
        case 'WedgeBegin': display = 'wedge'; break;
        case 'WedgeEnd': display = 'wedge'; swap = true; break;
        case 'HollowWedgeBegin': display = 'hollowWedge'; break;
        case 'HollowWedgeEnd': display = 'hollowWedge'; swap = true; break;
        case 'WavyWedgeBegin': display = 'wavyWedge'; break;
        case 'WavyWedgeEnd': display = 'wavyWedge'; swap = true; break;
        case 'WedgedHashBegin': display = 'hashWedge'; break;
        case 'WedgedHashEnd': display = 'hashWedge'; swap = true; break;
        case 'Hash': display = 'hash'; break;
        case 'Bold': display = 'bold'; break;
        case 'Dash': display = 'dash'; break;
        case 'Wavy': display = 'wavy'; break;
      }
      if (order === PARTIAL && display === 'solid') display = 'dash';
      if (ord === 'dative') display = 'dative';
      if (ord === 'hydrogen') display = 'hydrogen';
      if (ord === 'ionic') display = 'ionic';
      const d2 = b.getAttribute('Display2');
      // looks of ours that ChemDraw 25 can't keep (it draws the nearest it has): our tag holds them,
      // while ChemDraw's words are still the ones written beside it
      const look = bondLookOf(kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === BOND_LOOK_TAG)?.getAttribute('Value'));
      // (a partial bond in one of the looks whose word takes the place of the order)
      // (only while the word written for the look stands: made another kind of bond in ChemDraw, it is that kind)
      if (look.partial && (look.display ? ord === '1' && disp === 'Dash' : ord === 'dative')) order = PARTIAL;
      if (look.display && look.display !== 'solid' && ord === '1' && disp === (look.display === 'wavyWedge' ? 'Wavy' : 'Dash')) display = look.display;
      // (a wedge written only for other programs, for a chair's configuration: plain here, coordinators #388)
      // (only while the file still has the word written: a wedge another program put there is its own)
      // (kept as the file's wedge after all, below, if the drawing as read doesn't show that configuration itself: #321 on #1148)
      else if (look.display === 'solid' && look.as && ord === '1' && disp === look.as) { chairWedge = { display, narrowFirst: !swap }; display = 'solid'; swap = false; }
      let line2: Bond['line2'];
      // (ChemDraw saves a double bond with a dashed second line as its dashed aromatic bond, Order 1.5)
      if (d2 === 'Dash' && (ord === '2' || (ord === '1.5' && look.line2 === 'dash'))) { order = 2; line2 = 'dash'; }
      else if (order === 2 && (d2 === 'Bold' || d2 === 'Hash')) line2 = d2 === 'Bold' ? 'bold' : 'hash';
      else if (order === 2 && !d2 && (look.line2 === 'bold' || look.line2 === 'hash')) line2 = look.line2;
      else if (order === 3 && ord === '3' && !d2 && look.line2 === 'dash') line2 = 'dash';
      let dpos: Bond['dpos'] = 'auto';
      const dp = b.getAttribute('DoublePosition');
      // (ChemDraw's Right is on the left of B to E as drawn, y running down, whichever way the bond runs: measured from its pictures)
      if (dp === 'Center') dpos = 'center';
      else if (dp === 'Right') dpos = 'left';
      else if (dp === 'Left') dpos = 'right';
      if (swap) {
        [a1, a2] = [a2, a1];
        if (dpos === 'left') dpos = 'right'; else if (dpos === 'right') dpos = 'left';
      }
      const extra: Partial<Bond> = { id: idFor(b), dpos, ...(shownAs !== null ? { fileOrder: ord } : {}) };
      // ChemDraw's aromatic bond (Order="1.5") on its own is drawn as one line; with Display2 Dash it is its
      // dashed aromatic bond (as ChemDraw saves one, though it reads Order 2 with Display2 Dash the same way)
      if (ord === '1.5' && d2 !== 'Dash') extra.plain = true;
      if (line2) extra.line2 = line2;
      Object.assign(extra, ignoredOf(b));
      if (b.getAttribute('ShowBondStereo') === 'yes') extra.showStereo = true;
      // the label characters the bond meets (counted from 0; 0 is the default), with their atoms
      const ba = num(b, 'BeginAttach', 0), ea = num(b, 'EndAttach', 0);
      const at1 = (swap ? ea : ba) - (labelLeads.get(a1) ?? 0), at2 = (swap ? ba : ea) - (labelLeads.get(a2) ?? 0);
      if (at1 > 0) extra.beginAttach = at1;
      if (at2 > 0) extra.endAttach = at2;
      // a bond crossing others: the higher Z is in front
      if (layered && b.hasAttribute('Z')) extra.z = num(b, 'Z');
      const tag = kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === 'stereo');
      if (tag) {
        // ChemDraw's (E)/(Z) label by the double bond, kept relative to the bond's middle
        const p = doc.atoms.get(a1)!, q = doc.atoms.get(a2)!;
        const l = stereoTag(tag, (p.x + q.x) / 2, (p.y + q.y) / 2);
        if (l) extra.stereoLabel = l;
      }
      // the bond's own widths, else its structure's (ChemDraw keeps them on either)
      const own = (name: string) => b.getAttribute(name) ?? frag.getAttribute(name);
      const lw = own('LineWidth');
      if (lw !== null && Number(lw) > 0 && isFinite(Number(lw))) extra.s = Number(lw) / st.lineWidth;
      const widths = { BoldWidth: 'boldWidth', HashSpacing: 'hashSpacing', MarginWidth: 'marginWidth', BondLength: 'bondLength' } as const;
      for (const [attr, key] of Object.entries(widths)) {
        const v = Number(own(attr));
        if (own(attr) !== null && v > 0 && Math.abs(v - st[key]) > 1e-3) extra[key] = v;
        // a bond with a line width of its own keeps the drawing's other widths (they would scale with it)
        else if (extra.s !== undefined && Math.abs(extra.s - 1) > 1e-3) extra[key] = own(attr) !== null && v > 0 ? v : st[key];
      }
      // the double bond's spacing (a percentage of the bond length), where the bond's own isn't the drawing's
      const spacing = Number(own('BondSpacing'));
      if (own('BondSpacing') !== null && spacing > 0 && Math.abs(spacing - st.bondSpacing) > 1e-3) extra.bondSpacing = spacing;
      const c = color(b);
      if (c) extra.color = c;
      const hlB = kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HIGHLIGHT_TAG)?.getAttribute('Value');
      if (hlB && /^#[0-9a-f]{6}$/i.test(hlB)) extra.highlight = hlB.toLowerCase();
      else if (b.hasAttribute('highlightColor') && colors[num(b, 'highlightColor', -1)]) {
        extra.highlight = colors[num(b, 'highlightColor', -1)];
        extra.hl = chemdrawHighlight;
      }
      const lookB = highlightStyleFromTag(kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HIGHLIGHT_LOOK_TAG)?.getAttribute('Value'));
      if (lookB && extra.highlight) extra.hl = lookB;
      if (kids(b).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === SPOKES_TAG)) extra.spokes = true;
      if (kids(b).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === FACE_GUESSED_TAG)) extra.faceGuessed = true;
      if (display === 'wavy' && kids(b).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === SHAPE_WAVY_TAG)) extra.shapeWavy = true;
      const hybrid = hybridsOnPage.allowed && readHybridBond(kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === HYBRID_TAG)?.getAttribute('Value'), order);
      if (hybrid) { order = hybrid.order; extra.hybrid = hybrid.hybrid; delete extra.line2; delete extra.plain; }
      const bond = doc.addBond(a1, a2, order, hybrid && hybrid.either ? 'wavy' : display, extra);
      if (chairWedge) chairWedges.set(bond.id, chairWedge);
      for (const line of (kids(b).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ENDS_TAG)?.getAttribute('Value') ?? '').split('\n')) {
        const said = /^([BE]) (-?\d{1,3}) ([LR]:.+)$/.exec(line), id = said && nodeIds.get(b.getAttribute(said[1]) ?? '');
        if (said && typeof id === 'number') fileEnds.set(id, [...(fileEnds.get(id) ?? []), [bond.id, Number(said[2]), said[3]]]);
      }
      from('b', bond.id, b);
      bondIds.set(b.getAttribute('id') ?? '', bond.id);
      allBondIds.set(b.getAttribute('id') ?? '', bond.id);
      const crosses = (b.getAttribute('CrossingBonds') ?? '').trim();
      if (crosses) fileCrossings.push([bond.id, crosses.split(/\s+/)]);
      stats.bonds++;
    }
    // a variable attachment goes where the file has it: the middle of its atoms, or of the smallest
    // ring they are all in (this program keeps it at one or the other, so anywhere else is said so)
    for (const v of variables) {
      const a = doc.atoms.get(v.id)!;
      if (v.ring) { doc.updateAtom(v.id, { ringOf: v.ring }); continue; }
      const near = (c: { x: number; y: number } | null) => !!c && Math.hypot(c.x - v.x, c.y - v.y) < 0.5;
      if (near(doc.centreOf({ multi: a.multi }))) { const whole = smallestRing(a.multi!); if (whole && whole.length === a.multi!.length) doc.updateAtom(v.id, { ringOf: whole }); continue; }
      const ring = smallestRing(a.multi!);
      if (ring) doc.updateAtom(v.id, { ringOf: ring });
      if (!near(doc.centreOf(doc.atoms.get(v.id)!))) movedVariable++;
    }
    // a carbon left on its own with no label (a stray atom): ChemDraw draws nothing there
    for (const n of kids(frag)) {
      if (n.nodeName !== 'n' || n.getAttribute('NodeType') || kids(n).some((k) => k.nodeName === 't') || num(n, 'Element', 6) !== 6) continue;
      const id = nodeIds.get(n.getAttribute('id') ?? '');
      if (id !== undefined && doc.degree(id) === 0) doc.updateAtom(id, { bare: true });
    }
    // ChemDraw's ring fills: an area coloured in behind the bonds that go round it
    for (const area of kids(frag)) {
      if (area.nodeName !== 'ColoredMolecularArea') continue;
      const ring = cycleOf(doc, (area.getAttribute('BasisObjects') ?? '').trim().split(/\s+/).map((x) => bondIds.get(x)).filter((x): x is number => x !== undefined));
      const fill = colors[num(area, 'bgcolor', -1)];
      if (!ring || !fill) { skip('ring fill'); continue; }
      const sh = doc.addShape({ id: idFor(area), kind: 'ring', ring, ...ringGeometry(doc, ring), filled: true, fillColor: fill, z: -1000 });
      from('s', sh.id, area);
      stats.shapes++;
    }
  };

  const readCaption = (t: Element) => {
    const c = captionOf(t);
    if (!c) return;
    const cap = doc.addCaption({ id: idFor(t), ...c });
    from('c', cap.id, t);
    if (c.attach) {
      const bb = pts(t.getAttribute('BoundingBox'));
      const box = bb.length === 4 && bb.every(Number.isFinite) ? { x1: Math.min(bb[0], bb[2]), y1: Math.min(bb[1], bb[3]), x2: Math.max(bb[0], bb[2]), y2: Math.max(bb[1], bb[3]) } : undefined;
      const tie = kids(t).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ATTACH_TAG)?.getAttribute('Value') ?? null;
      attachNodes.set(cap.id, { node: attachedNode(tie), by: attachedBy(tie), box });
    }
    stats.captions++;
  };

  /** A caption's text and layout as read from its element (null for an empty or hidden one). */
  const captionOf = (t: Element): Omit<Caption, 'id'> | null => {
    const runs = runsOf(t, true);
    if (!runs.length || t.getAttribute('Visible') === 'no') return null;
    let [px, py] = pts(t.getAttribute('p'));
    const bb = pts(t.getAttribute('BoundingBox'));
    // (a place that isn't a number, in a damaged file: where its box is, or the page's corner)
    px ??= bb[0] ?? 0;
    py ??= bb[3] ?? 0;
    // (ChemDraw 25 leaves a text without its own justification on the left, whatever the document's CaptionJustification)
    const j = t.getAttribute('Justification') ?? t.getAttribute('CaptionJustification');
    const justify = j === 'Center' ? 'center' : j === 'Right' ? 'right' : j === 'Full' ? 'justify' : 'left';
    // (one wider than anything can be, in a damaged file, wraps nothing: none)
    const ww = Number(t.getAttribute('WordWrapWidth'));
    const wrap = ww > 0 && ww < MAX_PLACE ? ww : undefined;
    let x = px, y = py, width: number | undefined, measureTurned = false;
    const turned = ((Number(t.getAttribute('RotationAngle') ?? 0) / 65536) % 360) || 0;
    /**
     * Where the text starts, for a box `w` wide: p is its middle or right end, back along the text as it
     * is turned. (Older Chemweave files have p along the page from the start instead,
     * and their BoundingBox where the text was drawn: read so when the box says it, unless FROM_P_TAG says p is right.)
     */
    const startFrom = (w: number) => {
      const k = justify === 'center' ? w / 2 : justify === 'right' ? w : 0;
      const a = (turned * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      x = px - k * cos; y = py - k * sin;
      if (!turned || !k || bb.length !== 4 || !bb.every(Number.isFinite) || kids(t).some((e) => e.nodeName === 'objecttag' && e.getAttribute('Name') === FROM_P_TAG)) return;
      // (how wide the lines are, from the box: a text box's can be narrower than it)
      const c = Math.abs(cos), s = Math.abs(sin), det = c * c - s * s;
      const bw = Math.abs(bb[2] - bb[0]), bh = Math.abs(bb[3] - bb[1]);
      const size = runs[0].size ?? st.captionSize, sure = Math.abs(det) > 0.2;
      const ink = Math.min(w, Math.max(0, sure ? (c * bw - s * bh) / det : (bw + bh) / (c + s) - size));
      const mid = justify === 'center' ? w / 2 : w - ink / 2;
      // how far the box's middle is from p along the text and down from its first line, and what that is for each way of
      // writing p (down only where the box gives the text's height; a letter's top is 0.72 of its size over the line)
      const vx = (bb[0] + bb[2]) / 2 - px, vy = (bb[1] + bb[3]) / 2 - py;
      const along = vx * cos + vy * sin, down = sure ? vy * cos - vx * sin - ((c * bh - s * bw) / det / 2 - 0.72 * size) : 0;
      if (Math.hypot(along - (mid - k * cos), sure ? down - k * sin : 0) < Math.hypot(along - (mid - k), down) - 0.5) { x = px - k; y = py; }
    };
    if (wrap !== undefined) {
      // a text box: its lines wrap to its width, and p is on the side the lines are lined up on
      startFrom(wrap);
    } else if (justify !== 'left' && bb.length === 4) {
      if (!turned) {
        x = Math.min(bb[0], bb[2]);
        width = Math.abs(bb[2] - bb[0]);
      } else {
        // A turned text's box is the turned text's bounds: its width W and height H, turned by θ,
        // span W|cos θ| + H|sin θ| across and W|sin θ| + H|cos θ| down, which give W back (not
        // near 45°, where the two say the same: there the lines are measured, below); the text then
        // runs from p as its justification says.
        const a = (turned * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
        const bw = Math.abs(bb[2] - bb[0]), bh = Math.abs(bb[3] - bb[1]), det = c * c - s * s;
        const w = Math.abs(det) > 0.2 ? (c * bw - s * bh) / det : NaN;
        if (Number.isFinite(w) && w > 0) {
          width = w;
          startFrom(w);
        } else measureTurned = true;
      }
    } else if ((justify === 'center' || justify === 'right') && bb.length !== 4) {
      // (centered or right-aligned text with no box saved, as in a hand-made file: p is its middle or
      // right end, so it is laid out from there by its lines measured below, not from p; outside review)
      measureTurned = true;
    }
    for (const r of runs) if (r.size === undefined) r.size = st.captionSize;
    // ChemDraw stores where each line starts (as UTF-8 byte offsets). Without a wrap width those
    // are all line breaks; in a text box the lines wrap by themselves.
    const ls = t.getAttribute('LineStarts');
    // (the whole list, its last entry the text's length, which tells bytes from characters; review F544)
    if (ls && wrap === undefined) applyLineEnds(runs, ls.trim().split(/\s+/).map(Number));
    // (the line ends count the text as stored, so Symbol-font text is turned into Greek letters afterwards)
    for (const r of runs) {
      if (isSymbolFont(r.font)) { r.text = fromSymbolFont(r.text); delete r.font; if (symbolOnlyByChoice(r.text)) r.symbolFont = true; }
      else if (plainByChoice(r.text)) r.symbolFont = false;
    }
    // (a turned text near 45°, or one with no box saved: its width is its longest line's, measured in Arial)
    if (measureTurned) {
      const lines = [0];
      for (const r of runs) r.text.split('\n').forEach((part, i) => { if (i) lines.push(0); lines[lines.length - 1] += arialWidth(part, r.size ?? st.captionSize, !!r.bold); });
      const w = maxOf(lines);
      if (w > 0) { width = w; startFrom(w); }
    }
    const lh = t.getAttribute('LineHeight') ?? t.getAttribute('CaptionLineHeight');
    let lineHeight = lh && /^[\d.]+$/.test(lh) ? Number(lh) : undefined;
    // lists and paragraph formatting saved by this program, if the text still matches them
    const tagEl = kids(t).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === TEXT_TAG);
    const back = runsFromChemDraw(runs, parseTextTag(tagEl?.getAttribute('Value') ?? null));
    const extra: Partial<Caption> = {};
    if (wrap !== undefined) extra.wrap = wrap;
    if (back.paras) extra.paras = back.paras;
    if (back.lineSpacing) { extra.lineSpacing = back.lineSpacing; lineHeight = undefined; }
    // ChemDraw's usual spacing, variable (which it takes a text with no line height of its own to have):
    // lines as close as their ink lets them
    else if (lineHeight === undefined && (lh === null || lh === 'variable')) extra.inkLines = true;
    const attach = attachFromTag(kids(t).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ATTACH_TAG)?.getAttribute('Value') ?? null);
    if (attach) extra.attach = attach;
    Object.assign(extra, readIgnored(ownTagOf(t, IGNORED_TAG)?.getAttribute('Value'), !!ownTagOf(t, IGNORE_TAG)));
    if (kids(t).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === RESULTS_TAG)) extra.results = true;
    // read as chemistry or as text: as set here by hand, else ChemDraw's Interpret Chemically
    // (text it interprets that this program wouldn't read by itself is kept as Chemical)
    const chemTag = kids(t).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === CHEM_TAG)?.getAttribute('Value');
    if (chemTag === 'yes' || chemTag === 'no') extra.chem = chemTag === 'yes';
    else if (t.getAttribute('InterpretChemically') === 'yes' && !readSpecies(chemText(back.runs))) extra.chem = true;
    const turn = Number(kids(t).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === TURN_TAG)?.getAttribute('Value'));
    // ChemDraw's own turn (1/65536 degree, clockwise about the text's origin) when this program left no tag
    const angle = (Number(t.getAttribute('RotationAngle') ?? NaN) / 65536) % 360;
    // ChemDraw's own angle wins when it has one (turned again or set level there); our tag only
    // for files that have none
    if (t.hasAttribute('RotationAngle') && Number.isFinite(angle)) { if (angle) extra.rot = angle > 180 ? angle - 360 : angle; }
    else if (Number.isFinite(turn) && turn) extra.rot = turn;
    return { x, y, runs: back.runs, justify, width, lineHeight, ...extra };
  };

  /**
   * A ChemDraw table: its cells' text, column widths and rules, with what this program tagged
   * on it (heading rows, alignment, joined cells), and its title and footnotes when they are
   * grouped with it. `outer` is the group holding them, which stands for the table when saving.
   */
  const readTable = (tbl: Element, outer: Element | null, parts: TableParts) => {
    const read: ReadCell[] = [];
    const figs: Element[] = [];
    /** The colors of the borders that show ('' for black), for the table's line color. */
    const lineColors = new Set<string>();
    /** Add a text's runs to a cell (after any it has, on a new line). */
    const addText = (cell: ReadCell['cell'], t: Element) => {
      const c = captionOf(t);
      if (!c) return;
      if (cell.runs.length) cell.runs.push({ text: '\n' });
      pushAll(cell.runs, c.runs);
      if (c.paras) cell.paras = c.paras;
      // text lined up on purpose keeps it; ChemDraw's own text sits where it was clicked, so
      // it takes its column's alignment here
      if (t.getAttribute('Justification')) cell.align = c.justify;
    };
    for (const pg of kids(tbl)) {
      if (pg.nodeName !== 'page') continue;
      // (a damaged cell box, with a number that isn't one, gives way to the cell's other box, and a
      // cell with neither is skipped rather than failing the file)
      const bb = cellPageBox(pg);
      if (!bb) { skip('table cell'); continue; }
      const [x1, y1, x2, y2] = bb;
      // ChemDraw leaves out a border as wide as the drawing's lines (and keeps the ones it hides, at 0)
      const borders = { left: st.lineWidth, top: st.lineWidth, bottom: st.lineWidth, right: st.lineWidth };
      const cell: ReadCell['cell'] = { runs: [] }, listed = new Set<string>();
      for (const ch of kids(pg)) {
        if (ch.nodeName === 'border') {
          const side = ch.getAttribute('Side') as keyof typeof borders | null;
          if (side && side in borders) {
            borders[side] = num(ch, 'LineWidth', st.lineWidth);
            listed.add(side);
            if (borders[side] > 0) lineColors.add((ch.hasAttribute('color') ? color(ch) : color(tbl)) ?? '');
          }
        } else if (ch.nodeName === 't') addText(cell, ch);
        else if (ch.nodeName === 'fragment') {
          // ChemDraw turns text it can read as chemistry (Pd(OAc)2, THF) into a label; its text stays
          const label = labelText(ch);
          if (label) addText(cell, label);
          else {
            // a structure in the cell, placed from the cell's top left corner (read as a copy moved
            // onto the page; the table is written again with it when saved)
            const copy = ch.cloneNode(true) as Element;
            // (ChemDraw writes it from the cell's corner; one written from the page's lies in the cell as it is)
            const at = [ch, ...descendants(ch)].filter((e) => e.nodeName === 'n').map((e) => pts(e.getAttribute('p')));
            const inCell = (dx: number, dy: number) => at.length > 0 && at.every((q) => q.length >= 2 && q[0] + dx >= x1 - 1 && q[0] + dx <= x2 + 1 && q[1] + dy >= y1 - 1 && q[1] + dy <= y2 + 1);
            const fromPage = !inCell(x1, y1) && inCell(0, 0);
            if (!fromPage) for (const e of [copy, ...descendants(copy)]) movePoints(e, x1, y1);
            // (its place in the drawing order is the cell's copy's)
            const was = [ch, ...descendants(ch)];
            [copy, ...descendants(copy)].forEach((e, i) => cellOrig.set(e, was[i]));
            figs.push(copy);
          }
        } else if (ch.nodeName !== 'objecttag' && ch.nodeName !== CDX_OBJECT) skip(`${ch.nodeName} in a table cell`);
      }
      // (one left out is the drawing's plain line)
      if (listed.size < 4) lineColors.add(color(tbl) ?? '');
      read.push({ x1, y1, x2, y2, cell, borders });
    }
    const grid = gridOf(read);
    if (!grid) { skip('empty table'); return; }
    // the text of joined cells, kept beside the table
    for (const [key, t] of parts.cells ?? []) {
      const [r, c] = key.split(' ').map(Number);
      const at = grid.rows[r]?.[c];
      if (at) addText(at.cell, t);
    }
    const tagEl = kids(tbl).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === TABLE_TAG);
    const tag = parseTableTag(tagEl?.getAttribute('Value') ?? null);
    // the size most of the text is set in becomes the table's own; runs keep any other size
    // (the tag of a table saved here says the table's own, which most of the text may be set apart from)
    const sizes = new Map<number, number>();
    for (const row of grid.rows) for (const c of row) for (const r of c.cell.runs) if (r.size !== undefined && r.text.trim()) sizes.set(r.size, (sizes.get(r.size) ?? 0) + r.text.length);
    const common = tag ? tag.size ?? st.captionSize : [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? st.captionSize;
    const plain = (runs: TextRun[], size: number) => runs.map((r) => { if (r.size !== size) return r; const { size: _, ...rest } = r; return rest; });
    let table: NonNullable<Shape['table']> = {
      cols: grid.cols,
      rows: grid.rows.map((row) => row.map((c) => {
        const cell = { ...c.cell, runs: plain(c.cell.runs, common) };
        if (!cell.paras) delete cell.paras;
        return cell;
      })),
      head: 0,
      lines: 'acs',
    };
    if (common !== st.captionSize) table.size = common;
    const cellBorders = grid.rows.map((row) => row.map((c) => c.borders));
    table = applyTableTag(table, tag, linesFromBorders(cellBorders), cellBorders);
    // with the tag, cells line up as their columns do unless they were set on their own
    const setApart = new Set(tag?.cellAlign?.map(([r, c]) => `${r} ${c}`));
    if (tag) table.rows = table.rows.map((row, r) => row.map((cell, c) => {
      const own = setApart.has(`${r} ${c}`);
      if (own || !cell.align) return cell;
      const { align: _, ...rest } = cell;
      return rest;
    }));
    // a row ChemDraw made taller than its text needs keeps its height
    {
      const auto = layoutTable(table, st.captionSize, (t, size, _f, style) => arialWidth(t, size, /bold/.test(style)));
      const rowH = grid.rows.map((row, r) => {
        const h = minOf(row.map((c) => c.y2 - c.y1));
        return Number.isFinite(h) && h > auto.ys[r + 1] - auto.ys[r] + 0.5 ? { h: Math.round(h * 100) / 100 } : null;
      });
      if (rowH.some((h) => h)) table.rowH = rowH;
    }
    const partRuns = (el: Element | undefined, size: number) => {
      const c = el ? captionOf(el) : null;
      return c ? plain(c.runs, size) : undefined;
    };
    const title = partRuns(parts.title, table.size ?? st.captionSize);
    const notes = partRuns(parts.notes, (table.size ?? st.captionSize) * NOTE_SCALE);
    if (title?.length) table.title = title;
    if (notes?.length) table.notes = notes;
    if (tag?.marks) table = withTableMarks(table, tag.marks);
    // each cell's borders as read (a rule set wider in ChemDraw), kept while the table's rows,
    // columns, joins and lines stay as they are, so editing a cell's text doesn't reset them; only
    // where they aren't the table's lines at its width (a line two cells share counted once, at the
    // heavier), so a plain table's lines still follow the drawing's line width when it changes
    const plainB = sharedBorders(tableBorders(table, table.lineW ?? st.lineWidth));
    const ownB = sharedBorders(cellBorders);
    if (ownB.some((row, r) => row.some((b, c) => (['left', 'top', 'bottom', 'right'] as const).some((k) => Math.abs(b[k] - (plainB[r]?.[c]?.[k] ?? 0)) > 0.01)))) {
      table.edges = cellBorders.map((row) => row.map((b) => ({ ...b })));
      table.edgesKey = tableShapeKey(table);
    }
    // the table's corner: its first cell, less the room its title takes
    const lay = layoutTable(table, st.captionSize, (t, size, _f, style) => arialWidth(t, size, /bold/.test(style)));
    const x1 = grid.rows[0][0].x1, y1 = grid.rows[0][0].y1 - lay.ys[0];
    // (its lines are one color here: the one its tag says, or the one all its borders are in)
    const lineColor = tag?.color ?? (lineColors.size > 1 ? undefined : lineColors.size ? [...lineColors][0] : color(tbl));
    const sh = doc.addShape({ id: idFor(outer ?? tbl), kind: 'table', x1, y1, x2: x1 + lay.width, y2: y1 + lay.height, table, ...(lineColor ? { color: lineColor } : {}), ...(tag?.alt ? { alt: tag.alt } : {}), z: tbl.hasAttribute('Z') ? num(tbl, 'Z') : undefined });
    from('s', sh.id, outer ?? tbl);
    stats.shapes++;
    for (const f of figs) readFragment(f);
  };

  /** The text of a label ChemDraw made from a cell's text, or null for a structure (cellLabelText). */
  const labelText = cellLabelText;

  const headOf = (v: string | null): Arrow['headStyle'] => (v === 'Full' ? 'full' : v === 'HalfLeft' ? 'halfLeft' : v === 'HalfRight' ? 'halfRight' : 'none');

  /**
   * The smallest ring holding all of these atoms, of up to as many atoms as Fill Rings finds (a
   * macrocycle too). Only rings through the first atom's bonds are looked at.
   */
  const smallestRing = (atoms: number[]): number[] | null => {
    let best: number[] | null = null;
    if (!atoms.length) return null;
    for (const r of ringsAmong(doc, doc.adj.get(atoms[0]) ?? [], FILL_MAX_RING)) if ((!best || r.length < best.length) && atoms.every((id) => r.includes(id))) best = r;
    return best;
  };

  const readArrow = (a: Element) => {
    let head = pts(a.getAttribute('Head3D')), tail = pts(a.getAttribute('Tail3D'));
    if (head.length < 2 || tail.length < 2) {
      // (an end in a damaged file with a number that isn't one: that one is the other end's)
      const [h, t] = ['Head3D', 'Tail3D'].map((name) => (a.getAttribute(name) ?? '').trim().split(/\s+/).map((s) => pts(s)[0] as number | undefined));
      const ends = (p: typeof h, q: typeof h) => [p[0] ?? q[0], p[1] ?? q[1]].filter((v) => v !== undefined);
      // (with an end not there at all, there is no arrow to draw)
      if ([h, t].every((p) => p.slice(0, 2).some((v) => v !== undefined))) { head = ends(h, t); tail = ends(t, h); }
    }
    if (head.length < 2 || tail.length < 2) { skip('arrow without ends'); return; }
    const lw = num(a, 'LineWidth', st.lineWidth);
    const headStyle = headOf(a.getAttribute('ArrowheadHead'));
    const tailStyle = headOf(a.getAttribute('ArrowheadTail'));
    const lt = a.getAttribute('LineType') ?? '';
    const type = a.getAttribute('ArrowheadType');
    let sweep = 0;
    const ang = a.getAttribute('AngularSize');
    if (ang !== null && Number(ang) !== 0) {
      // CDXML angles run anticlockwise (y up); ours run with y down.
      // (less than a whole turn, as an arc through two points is: a huge or endless angle in a damaged or hostile file is read as boundArcDegrees has it)
      sweep = -boundArcDegrees(Number(ang)) * DEG;
      const c = pts(a.getAttribute('Center3D'));
      if (c.length >= 2) {
        const a0 = Math.atan2(tail[1] - c[1], tail[0] - c[0]);
        const r = Math.hypot(tail[0] - c[0], tail[1] - c[1]);
        const hx = c[0] + r * Math.cos(a0 + sweep), hy = c[1] + r * Math.sin(a0 + sweep);
        if (Math.hypot(hx - head[0], hy - head[1]) > r * 0.2) sweep = -sweep;
      }
    }
    const arrow: Omit<Arrow, 'id'> & { id: number } = {
      id: idFor(a),
      tail: { x: tail[0], y: tail[1] },
      head: { x: head[0], y: head[1] },
      headStyle,
      tailStyle,
      headType: type === 'Hollow' ? 'hollow' : type === 'Angle' ? 'angle' : 'solid',
      line: lt.includes('Dashed') ? 'dashed' : lt.includes('Bold') ? 'bold' : lt.includes('Wavy') ? 'wavy' : 'solid',
      noGo: a.getAttribute('NoGo') === 'Cross' || a.getAttribute('NoGo') === 'Hash',
      ...(a.getAttribute('NoGo') === 'Hash' ? { noGoKind: 'hash' as const } : {}),
      ...(a.getAttribute('Dipole') === 'yes' ? { dipole: true } : {}),
      equilibrium: a.getAttribute('ArrowShaftSpacing') !== null && headStyle.startsWith('half') && tailStyle.startsWith('half'),
      sweep,
      headLength: (num(a, 'HeadSize', 1000) / 100) * lw,
      headWidth: (num(a, 'ArrowheadWidth', 250) / 100) * lw,
      color: color(a),
    };
    // the head's notch (ChemDraw takes a missing or zero ArrowheadCenterSize as 7/8 of the head)
    const cs = num(a, 'ArrowheadCenterSize', 0), hs = num(a, 'HeadSize', 1000);
    // (3/4, the notch our own arrows are drawn with and written as, reads back as ours: straight sides)
    if (!(cs > 0 && hs > 0 && cs === Math.round(hs * 0.75))) arrow.headCenter = cs > 0 && hs > 0 ? Math.min(1, cs / hs) : 0.875;
    // an arc of an ellipse (its axes differ): drawn along the ellipse, as Bézier pieces, instead of
    // the circle through the tail
    // (less than a whole turn, as a circle's arc above: what is kept and written back too)
    const angular = boundArcDegrees(Number(ang ?? 0));
    const way = ownFile ? savedHalfWay(a, tail, head, angular) : undefined, ell = ellipseArcBez(a, tail, head, angular, way);
    if (ell) {
      arrow.sweep = 0;
      arrow.bez = ell.map((p) => chordLocal(arrow.tail, arrow.head, p));
      // the ellipse itself, so the arrow can go back to ChemDraw as its arc arrow
      const P = (n: string) => { const v = pts(a.getAttribute(n)); return chordLocal(arrow.tail, arrow.head, { x: v[0], y: v[1] }); };
      arrow.ellipse = { center: P('Center3D'), major: P('MajorAxisEnd3D'), minor: P('MinorAxisEnd3D'), angular };
      // (its angle with the sign of the side it is on, so it is written with it)
      if (way) arrow.ellipse.angular = arrowEllipse(arrow)?.angularSize ?? angular;
    }
    if (lw !== st.lineWidth) arrow.lineWidth = lw;
    // ChemDraw draws a bold shaft at the BoldWidth and dashes it at the HashSpacing, the arrow's or the drawing's
    if (arrow.line === 'bold') arrow.boldWidth = num(a, 'BoldWidth', st.boldWidth);
    // (no finer than 0.1 pt, as the drawing's own: a damaged 1e-13 would dash a line into 1e13 pieces)
    // (a dashed one of this program's own with no HashSpacing has this program's dashes, by its line width)
    if (arrow.line === 'dashed' && !ownDashes(a)) arrow.hashSpacing = Math.max(0.1, num(a, 'HashSpacing', st.hashSpacing));
    // two shafts with a full head: a retrosynthetic arrow (spacing in hundredths of the line width)
    const spacing = a.getAttribute('ArrowShaftSpacing');
    if (spacing !== null && !arrow.equilibrium && Number(spacing) > 0) arrow.shaftSpacing = (Number(spacing) / 100) * lw;
    const textLook = arrowLookFrom(a), kind = arrowKindFrom(a);
    if (textLook) arrow.textLook = textLook;
    if (kind) arrow.kind = kind;
    doc.addArrow(arrow);
    from('r', arrow.id, a);
    const mt = kids(a).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === MORPH_TAG);
    if (mt) morphTags.push([arrow.id, mt.getAttribute('Value') ?? '']);
    const pt = kids(a).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PIN_TAG);
    if (pt) pinTags.push([arrow.id, pt.getAttribute('Value') ?? '']);
    const gt = kids(a).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GLUE_TAG);
    if (gt) glueTags.push([arrow.id, gt.getAttribute('Value') ?? '']);
    stats.arrows++;
  };

  /**
   * A ChemDraw curve with an arrowhead (a freehand arrow, or an S-shaped arrow saved here): an
   * arrow along its Bézier curves. Curves without heads are skipped.
   */
  const readCurve = (c: Element) => {
    const type = num(c, 'CurveType', 0);
    const own = kids(c).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === CURVE_ARROW_TAG)?.getAttribute('Value');
    // CurveType bits: closed 1, dashed 2, bold 4, arrow at end 8, at start 16, half-arrow at end 32, at start 64
    const n = pts(c.getAttribute('CurvePoints'));
    const knots: { x: number; y: number }[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) knots.push({ x: n[i], y: n[i + 1] });
    if (knots.length < 6 || knots.length % 3) { skip('curve'); return; }
    // (a filled or shaded curve with no heads is closed whether or not it says so: CDX SDK,
    // Curve_Type, filled 0x0080 and shaded 0x0100; ChemDraw fills the area its curve closes)
    const fills = !!(type & (128 | 256)) || c.getAttribute('FillType') === 'Solid' || c.getAttribute('FillType') === 'Shaded';
    // (a curve marked Closed="yes" is closed too, even with the CurveType bit left off)
    const closedSays = ['yes', 'true', '1'].includes((c.getAttribute('Closed') ?? '').toLowerCase());
    if (type & 1 || (closedSays && !(type & (8 | 16 | 32 | 64))) || (fills && !(type & (8 | 16 | 32 | 64)))) {
      // a closed curve (a perspective ring's ellipse): a shape of its own, outlined as ChemDraw draws it
      const m = knots.length / 3, P = (i: number) => knots[3 * (i % m) + 1];
      const path = [P(0)];
      for (let i = 0; i < m; i++) path.push(knots[3 * i + 2], knots[3 * ((i + 1) % m)], P(i + 1));
      const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
      const box = { x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) };
      if (box.x2 - box.x1 < 1e-3 && box.y2 - box.y1 < 1e-3) { skip('closed curve'); return; }
      const lw = num(c, 'LineWidth', st.lineWidth);
      const shaded = c.getAttribute('FillType') === 'Shaded' || (c.getAttribute('FillType') !== 'Solid' && !!(type & 256)), filled = fills;
      const sh = doc.addShape({ id: idFor(c), kind: 'geo', geo: pathId(path, box), ...box, color: color(c), z: num(c, 'Z', 0), filled, ...(shaded ? { fill: 'shaded' as const } : {}), ...(type & 2 ? { dashed: true } : {}), ...(type & 4 ? { bold: true } : {}), ...(lw !== st.lineWidth ? { lineWidth: lw } : {}) });
      from('s', sh.id, c);
      stats.shapes++;
      return;
    }
    // each point comes with its handle in before it and its handle out after it
    const path = [knots[1]];
    for (let k = 1; 3 * k + 1 < knots.length; k++) path.push(knots[3 * k - 1], knots[3 * k], knots[3 * k + 1]);
    const tail = path[0], head = path[path.length - 1];
    if (Math.hypot(head.x - tail.x, head.y - tail.y) < 1e-6) { skip('curve'); return; }
    // an open curve with no heads (and not a curved arrow of ours with its heads off): a Freeform curve
    if (!own && !(type & (8 | 16 | 32 | 64))) {
      const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
      const box = { x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) };
      const lw = num(c, 'LineWidth', st.lineWidth);
      const sh = doc.addShape({ id: idFor(c), kind: 'geo', geo: freeformId(path, box, false), ...box, color: color(c), z: num(c, 'Z', 0), filled: false, ...(type & 2 ? { dashed: true } : {}), ...(type & 4 ? { bold: true } : {}), ...(lw !== st.lineWidth ? { lineWidth: lw } : {}) });
      from('s', sh.id, c);
      stats.shapes++;
      return;
    }
    const lw = num(c, 'LineWidth', st.lineWidth);
    let look: Partial<Arrow> = {};
    try { const got: unknown = own ? JSON.parse(own) : null; if (got && typeof got === 'object' && !Array.isArray(got)) look = got; } catch { /* a damaged tag: the curve's own look */ }
    // heads, dashes or weight changed in ChemDraw since we wrote it: its own bits win, and only what
    // they can't say (head shape and size) comes from our tag
    // (the no-go mark and dipole stroke only the tag holds: kept whatever ChemDraw changed)
    const marks = look as { noGo?: unknown; noGoKind?: unknown; dipole?: unknown };
    const noGo = marks.noGo === true, noGoHash = marks.noGoKind === 'hash', dipole = marks.dipole === true;
    const seen = (look as { seen?: { curveType?: unknown } }).seen;
    if (seen && typeof seen.curveType === 'number' && seen.curveType !== type) look = { headType: look.headType, headLength: look.headLength, headWidth: look.headWidth };
    // the head's size or shape changed there: the curve's own (read below) win over the tag's
    const headNow = `${num(c, 'HeadSize', 1000)} ${num(c, 'ArrowheadWidth', 250)} ${c.getAttribute('ArrowheadType') ?? 'Solid'}`;
    if (seen && typeof (seen as { head?: unknown }).head === 'string' && (seen as { head: string }).head !== headNow) { delete look.headType; delete look.headLength; delete look.headWidth; }
    const arrow: Omit<Arrow, 'id'> & { id: number } = {
      id: idFor(c), tail, head,
      headStyle: type & 8 ? 'full' : type & 32 ? 'halfLeft' : 'none',
      tailStyle: type & 16 ? 'full' : type & 64 ? 'halfLeft' : 'none',
      headType: 'solid', line: type & 2 ? 'dashed' : type & 4 ? 'bold' : 'solid', noGo, ...(noGo && noGoHash ? { noGoKind: 'hash' as const } : {}), ...(dipole ? { dipole: true } : {}), equilibrium: false, sweep: 0,
      headLength: lw * 10, headWidth: lw * 2.5, color: color(c),
      bez: path.slice(1, -1).map((p) => chordLocal(tail, head, p)),
    };
    // a half head's barb goes on the outside of the last bend (ChemDraw's own side isn't stored)
    if (!own && headBend(arrow) < 0) { arrow.headStyle = swapHalf(arrow.headStyle); arrow.tailStyle = swapHalf(arrow.tailStyle); }
    // the head's shape and size, when the curve has them as an arrow has
    if (c.hasAttribute('HeadSize')) arrow.headLength = (num(c, 'HeadSize', 1000) / 100) * lw;
    if (c.hasAttribute('ArrowheadWidth')) arrow.headWidth = (num(c, 'ArrowheadWidth', 250) / 100) * lw;
    const ht = c.getAttribute('ArrowheadType');
    if (ht === 'Hollow' || ht === 'Angle') arrow.headType = ht === 'Hollow' ? 'hollow' : 'angle';
    for (const k of ['headStyle', 'tailStyle', 'headType', 'line', 'headLength', 'headWidth', 'shaftSpacing'] as const) if (lookOk(k, look[k])) (arrow as Record<string, unknown>)[k] = look[k];
    if ((look as { equilibrium?: unknown }).equilibrium === true) arrow.equilibrium = true;
    // (what a ChemDraw curve has no attribute for: the head's notch, a bold line's width and a dashed one's spacing)
    const more = look as { headCenter?: unknown; boldWidth?: unknown; hashSpacing?: unknown };
    if (typeof more.headCenter === 'number' && more.headCenter >= 0 && more.headCenter <= 1 && arrow.headType === 'solid') arrow.headCenter = more.headCenter;
    // the notch the curve itself gives, as an arrow does: ChemDraw's own curve's, or one changed there since this
    // program wrote it (ChemDraw's own 7/8 beside a tag that gives none says nothing changed; and a tag whose notch
    // was not written on the curve too, as files saved before it was have it, is the one to go by)
    const cs = num(c, 'ArrowheadCenterSize', 0), hs = num(c, 'HeadSize', 1000);
    const beside = arrow.headCenter === undefined || (seen as { center?: unknown } | undefined)?.center === true;
    if (cs > 0 && hs > 0 && arrow.headType === 'solid' && beside) {
      const told = arrow.headCenter ?? (own ? 0.875 : undefined);
      if (told === undefined || (Math.abs(cs - hs * told) > 1 && !(arrow.headCenter === undefined && own && cs === 875))) { if (cs === Math.round(hs * 0.75)) delete arrow.headCenter; else arrow.headCenter = Math.min(1, cs / hs); }
    }
    // (a curve ChemDraw drew with no notch given has its 7/8, as an arrow does)
    else if (!own && !(cs > 0 && hs > 0) && arrow.headType === 'solid') arrow.headCenter = 0.875;
    if (arrow.line === 'bold' && lookOk('headLength', more.boldWidth)) arrow.boldWidth = more.boldWidth as number;
    if (arrow.line === 'dashed' && lookOk('headLength', more.hashSpacing)) arrow.hashSpacing = Math.max(0.1, more.hashSpacing as number);
    if (lw !== st.lineWidth) arrow.lineWidth = lw;
    const textLook = arrowLookFrom(c), kind = arrowKindFrom(c);
    if (textLook) arrow.textLook = textLook;
    if (kind) arrow.kind = kind;
    doc.addArrow(arrow);
    from('r', arrow.id, c);
    const mt = kids(c).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === MORPH_TAG);
    if (mt) morphTags.push([arrow.id, mt.getAttribute('Value') ?? '']);
    const pt = kids(c).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PIN_TAG);
    if (pt) pinTags.push([arrow.id, pt.getAttribute('Value') ?? '']);
    const gt = kids(c).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GLUE_TAG);
    if (gt) glueTags.push([arrow.id, gt.getAttribute('Value') ?? '']);
    stats.arrows++;
  };

  /**
   * An arrow as older files keep it, a Line or Arc graphic with an ArrowType and no arrow of its
   * own: read as ChemDraw 25 reads it (it makes the same arrow, measured by opening such a file
   * and saving it). A Line is stored head then tail, an Arc head then centre, sweeping round from
   * its head by AngularSize; a Line with no head stays a line. Saved, it is written back in its
   * place as an arrow (the writer replaces the graphic, as ChemDraw does).
   */
  const legacyArrow = (g: Element, bb: number[]): boolean => {
    // (more than one word when it has a no-go cross or a dipole's stroke as well: FullHead NoGo. With
    // no head named beside them it has a full one, as either mark is drawn on an arrow)
    const words = (g.getAttribute('ArrowType') ?? 'NoHead').trim().split(/\s+/);
    const noGo = words.includes('NoGo'), dipole = words.includes('Dipole');
    const heads: Record<string, Record<string, string>> = {
      FullHead: { ArrowheadHead: 'Full' },
      HalfHead: { ArrowheadHead: 'HalfLeft' },
      Equilibrium: { ArrowheadHead: 'HalfLeft', ArrowheadTail: 'HalfLeft', ArrowShaftSpacing: '300' },
      Resonance: { ArrowheadHead: 'Full', ArrowheadTail: 'Full' },
      RetroSynthetic: { ArrowheadHead: 'Full', ArrowheadType: 'Angle', ArrowheadCenterSize: '1000', ArrowShaftSpacing: '1000' },
      Hollow: { ArrowheadHead: 'Full', ArrowheadType: 'Hollow', ArrowheadCenterSize: '1000', ArrowShaftSpacing: '1000' },
    };
    const kind = words.find((w) => Object.hasOwn(heads, w)) ?? (noGo || dipole ? 'FullHead' : 'NoHead');
    const arc = g.getAttribute('GraphicType') === 'Arc';
    if (!arc && kind === 'NoHead') return false;
    const head = { x: bb[0], y: bb[1] };
    let tail = { x: bb[2], y: bb[3] };
    const a = g.ownerDocument.createElement('arrow');
    if (arc) {
      const c = { x: bb[2], y: bb[3] }, r = Math.hypot(head.x - c.x, head.y - c.y);
      const sweep = Math.abs(num(g, 'AngularSize', 0));
      if (!(r > 0) || !(sweep > 0)) return false;
      const a0 = Math.atan2(head.y - c.y, head.x - c.x), a1 = a0 + sweep * DEG;
      tail = { x: c.x + r * Math.cos(a1), y: c.y + r * Math.sin(a1) };
      const minor = { x: c.x + r * Math.cos(a0 + Math.PI / 2), y: c.y + r * Math.sin(a0 + Math.PI / 2) };
      a.setAttribute('AngularSize', String(sweep));
      a.setAttribute('Center3D', `${c.x} ${c.y} 0`);
      a.setAttribute('MajorAxisEnd3D', `${head.x} ${head.y} 0`);
      a.setAttribute('MinorAxisEnd3D', `${minor.x} ${minor.y} 0`);
    }
    // (HeadSize is the graphic's own; the other sizes are its own only where they were kept through a change of line width)
    for (const [k, v] of Object.entries({ ArrowheadType: 'Solid', ...OLD_ARROW_SIZES, ...heads[kind] })) a.setAttribute(k, Object.hasOwn(OLD_ARROW_SIZES, k) || k === 'ArrowShaftSpacing' ? g.getAttribute(k) ?? v : v);
    if (noGo) a.setAttribute('NoGo', 'Cross');
    if (dipole) a.setAttribute('Dipole', 'yes');
    for (const k of ['id', 'Z', 'color', 'LineWidth', 'BoldWidth', 'HashSpacing', 'LineType']) { const v = g.getAttribute(k); if (v !== null) a.setAttribute(k, v); }
    a.setAttribute('Head3D', `${head.x} ${head.y} 0`);
    a.setAttribute('Tail3D', `${tail.x} ${tail.y} 0`);
    const before = doc.arrows.size;
    readArrow(a);
    if (doc.arrows.size === before) return false;
    // (the graphic is where it came from, for saving it back in place)
    from('r', [...doc.arrows.keys()].pop()!, g);
    return true;
  };

  const readGraphic = (g: Element) => {
    if (g.getAttribute('SupersededBy') !== null) return;
    const type = g.getAttribute('GraphicType');
    const bb = pts(g.getAttribute('BoundingBox'));
    // (a box with something in it that isn't a number, or fewer than its four, is none; an oval is placed by its center and axes)
    const byCenter = (type === 'Oval' || type === 'Orbital') && g.hasAttribute('Center3D');
    if (bb.length < 4 && !byCenter && g.getAttribute('BoundingBox')?.trim()) { skip('graphic'); return; }
    if ((type === 'Line' || type === 'Arc') && bb.length >= 4 && legacyArrow(g, bb)) return;
    const c = color(g);
    const z = num(g, 'Z', 0);
    const base = { id: idFor(g), color: c, z };
    const add = (s: Omit<Shape, 'id'> & { id: number }) => {
      // ChemDraw's faded shape: filled with its colour faded towards white (FadePercent, in tenths of a percent)
      const fade = num(g, 'FadePercent', -1);
      if (fade >= 0 && !s.filled) {
        const ink = c ?? '#000000';
        s.filled = true;
        // (its outline stays in the full colour, so the fill is a colour of its own)
        s.fillColor = tint(ink, 1 - Math.min(1, fade / 1000));
        if (fade <= 1000) s.fade = fade;
      }
      // our fill style and outline colour, which ChemDraw has no words for
      const tag = kids(g).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === FILL_TAG);
      if (tag) {
        try {
          const v = JSON.parse(tag.getAttribute('Value') ?? '{}') as Partial<Shape> & { seen?: { color?: unknown } };
          // recoloured in ChemDraw since we wrote it: ChemDraw's colour wins, our style stays
          // (a tag from before we noted what we wrote says only its own colour: far from the file's, it is out of date)
          const now = c ?? '#000000';
          const recoloured = typeof v.seen?.color === 'string' ? v.seen.color.toLowerCase() !== now.toLowerCase() : typeof v.color === 'string' && !v.fill && colorsFar(v.color, now);
          delete v.seen;
          s.fill = v.fill === 'faded' || v.fill === 'shaded' || v.fill === 'gradient' ? v.fill : undefined;
          if (!recoloured) {
            s.fillColor = typeof v.fillColor === 'string' ? v.fillColor : undefined;
            s.color = typeof v.color === 'string' ? v.color : undefined;
          } else if (s.filled) s.fillColor = c;
          Object.assign(s, fillExtras(v));
          // a pattern with no fill under it
          if (v.filled === false) s.filled = false;
        } catch { /* a damaged tag: keep what ChemDraw shows */ }
      }
      const ft = kids(g).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === FRAME_TAG);
      if (ft) s.frame = frameFromTag(ft.getAttribute('Value'));
      const alt = kids(g).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ALT_TAG)?.getAttribute('Value');
      if (alt) s.alt = alt;
      // a part of an orbital drawn here, so it can be changed again
      const orb = orbitalTag(kids(g).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ORBITAL_TAG)?.getAttribute('Value'));
      if (orb) s.orb = orb;
      // an outline of its own width: ChemDraw draws a graphic's lines at its LineWidth, and bold
      // ones at its BoldWidth, when the graphic has one that isn't the drawing's
      const ownW = g.getAttribute(s.bold ? 'BoldWidth' : 'LineWidth');
      if (s.kind !== 'picture' && ownW !== null && Number(ownW) > 0 && Math.abs(Number(ownW) - (s.bold ? st.boldWidth : st.lineWidth)) > 0.005) s.lineWidth = Number(ownW);
      // ChemDraw dashes an outline at the HashSpacing, the graphic's or the drawing's
      if (s.dashed && !ownDashes(g)) s.hashSpacing = Math.max(0.1, num(g, 'HashSpacing', st.hashSpacing));
      doc.addShape(s); from('s', s.id, g); stats.shapes++;
    };
    switch (type) {
      case 'Line': {
        if (bb.length < 4) { skip('graphic'); return; }
        const lt = g.getAttribute('LineType') ?? '';
        add({ ...base, kind: 'line', x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3], dashed: lt.includes('Dashed'), bold: lt.includes('Bold'), ...(lt.includes('Dashed') && (g.getAttribute(DOTTED_ATTR) === 'yes' || taggedDotted(g)) ? { dotted: true } : {}) });
        return;
      }
      case 'Rectangle': {
        if (bb.length < 4) { skip('graphic'); return; }
        const rt = g.getAttribute('RectangleType') ?? '';
        // a turned box (a diamond, say) is kept by its middle and two half-axes; its BoundingBox doesn't show it
        let [x1, y1, x2, y2] = bb, rot = 0;
        const cen = pts(g.getAttribute('Center3D')), maj = pts(g.getAttribute('MajorAxisEnd3D')), min = pts(g.getAttribute('MinorAxisEnd3D'));
        if (cen.length >= 2 && maj.length >= 2 && min.length >= 2) {
          let hw = Math.hypot(maj[0] - cen[0], maj[1] - cen[1]), hh = Math.hypot(min[0] - cen[0], min[1] - cen[1]);
          let deg = (Math.atan2(maj[1] - cen[1], maj[0] - cen[0]) * 180) / Math.PI;
          deg = ((deg % 180) + 180) % 180;
          if (Math.abs(deg - 90) < 0.05) { [hw, hh] = [hh, hw]; deg = 0; }
          if (deg > 0.05 && deg < 179.95) {
            rot = +deg.toFixed(3);
            [x1, y1, x2, y2] = [cen[0] - hw, cen[1] - hh, cen[0] + hw, cen[1] + hh];
          }
        }
        const rect: Omit<Shape, 'id'> & { id: number } = {
          ...base, kind: 'rect', x1, y1, x2, y2, ...(rot ? { rot } : {}), rounded: rt.includes('RoundEdge'), shadow: rt.includes('Shadow'),
          filled: rt.includes('Filled') || rt.includes('Shaded'), dashed: rt.includes('Dashed'), bold: rt.includes('Bold'), ...(rt.includes('Dashed') && taggedDotted(g) ? { dotted: true } : {}),
          ...(rt.includes('Shaded') ? { fill: 'shaded' as const } : {}),
        };
        // corner radius and shadow size are stored in hundredths of the line width
        const lw = num(g, 'LineWidth', st.lineWidth);
        const cr = g.getAttribute('CornerRadius'), ss = g.getAttribute('ShadowSize');
        // (a negative size in a file is none: a canvas throws on a negative corner radius)
        if (rect.rounded && cr !== null && Number.isFinite(Number(cr))) rect.radius = Math.max(0, (Number(cr) / 100) * lw);
        if (rect.shadow && ss !== null && Number.isFinite(Number(ss))) rect.shadowSize = Math.max(0, (Number(ss) / 100) * lw);
        add(rect);
        return;
      }
      case 'Oval':
      case 'Orbital': {
        const cen = pts(g.getAttribute('Center3D')), maj = pts(g.getAttribute('MajorAxisEnd3D')), min = pts(g.getAttribute('MinorAxisEnd3D'));
        if (cen.length < 2 || maj.length < 2) { skip('graphic'); return; }
        let rx = Math.hypot(maj[0] - cen[0], maj[1] - cen[1]);
        let ry = min.length >= 2 ? Math.hypot(min[0] - cen[0], min[1] - cen[1]) : rx;
        // an oval whose axes are turned: upright when they lie along the page, else turned
        let rot = 0;
        if (Math.abs(rx - ry) > 0.01) {
          let deg = (Math.atan2(maj[1] - cen[1], maj[0] - cen[0]) * 180) / Math.PI;
          deg = ((deg % 180) + 180) % 180;
          if (Math.abs(deg - 90) < 0.05) [rx, ry] = [ry, rx];
          else if (deg > 0.05 && deg < 179.95) rot = +deg.toFixed(3);
        }
        const ot = g.getAttribute('OvalType') ?? '';
        const filled = ot.includes('Filled') || ot.includes('Shaded');
        const orb = type === 'Orbital' ? g.getAttribute('OrbitalType') : null;
        // shadow size, as a box's, in hundredths of the oval's line width
        const shadowSize = () => { const ss = g.getAttribute('ShadowSize'); return ot.includes('Shadow') && ss !== null && Number.isFinite(Number(ss)) ? { shadowSize: Math.max(0, (Number(ss) / 100) * num(g, 'LineWidth', st.lineWidth)) } : {}; };
        const oval = () => add({ ...base, ...(orb ? { orbital: orb } : {}), kind: 'oval', x1: cen[0] - rx, y1: cen[1] - ry, x2: cen[0] + rx, y2: cen[1] + ry, ...(rot ? { rot } : {}), filled, ...(ot.includes('Shaded') ? { fill: 'shaded' as const } : {}), dashed: ot.includes('Dashed'), ...(ot.includes('Dashed') && taggedDotted(g) ? { dotted: true } : {}), bold: ot.includes('Bold'), shadow: ot.includes('Shadow'), ...shadowSize() });
        // a plain circle kept with a structure may be an aromatic ring's circle (checked once the bonds are in)
        if (g.parentElement?.nodeName === 'fragment' && ot.includes('Circle') && !filled) pendingCircles.push({ x: cen[0], y: cen[1], oval });
        else oval();
        return;
      }
      case 'Symbol': {
        if (bb.length < 4) { skip('graphic'); return; }
        // (with no SymbolType, ChemDraw takes it for a lone pair)
        const sym = g.getAttribute('SymbolType') ?? 'LonePair';
        if (CHIRAL_FLAGS[sym]) {
          // a chiral flag: ChemDraw keeps the word as text inside it, and draws the box round that
          const t = kids(g).find((k) => k.nodeName === 't');
          const tb = pts(t?.getAttribute('BoundingBox') ?? null);
          const r = tb.length >= 4 ? { x1: tb[0], y1: tb[1], x2: tb[2], y2: tb[3] } : { x1: Math.min(bb[0], bb[2]), y1: bb[1] - 11, x2: Math.max(bb[0], bb[2]), y2: bb[1] };
          const pad = 2;
          add({ ...base, kind: 'symbol', symbol: sym, x1: r.x1 - pad, y1: r.y1 - pad, x2: r.x2 + pad, y2: r.y2 + pad });
          // inside a structure's fragment: that structure's flag (stuck to it once its atoms are in)
          if (g.parentElement?.nodeName === 'fragment') flagHomes.push([base.id, g.parentElement]);
        } else if (sym === 'LonePair' || sym === 'LonePairBar' || sym === 'RadicalCation' || sym === 'RadicalAnion') {
          // two points: a lone pair's ends, or a radical ion's dot and then the middle of its sign
          add({ ...base, kind: 'symbol', symbol: sym, x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3] });
        } else if (sym === 'Electron') {
          // the dot, then a point further out that only sets its size
          add({ ...base, kind: 'symbol', symbol: sym, x1: bb[0], y1: bb[1], x2: bb[0], y2: bb[1] });
        } else {
          // charge signs: ChemDraw stores the sign's centre, then a point its width away; this program's
          // older files (written as "Chem Illustrator", its first name) stored its width along the bottom
          // edge instead
          const ours = bb[1] === bb[3] && bb[0] > bb[2] && root.getAttribute('CreationProgram') === 'Chem Illustrator';
          const d = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) || 6;
          const cx = ours ? (bb[0] + bb[2]) / 2 : bb[0], cy = ours ? bb[1] - d / 2 : bb[1];
          add({ ...base, kind: 'symbol', symbol: sym, x1: cx - d / 2, y1: cy - d / 2, x2: cx + d / 2, y2: cy + d / 2 });
        }
        return;
      }
      case 'Bracket': {
        if (bb.length < 4) { skip('graphic'); return; }
        const bt = g.getAttribute('BracketType') ?? 'Square';
        const kind = bt.startsWith('Round') ? 'round' : bt.startsWith('Curly') ? 'curly' : 'square';
        add({ ...base, kind: 'bracket', bracket: kind, pair: bt.endsWith('Pair'), x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3] });
        return;
      }
      default:
        // (a graphic with no GraphicType is just a graphic, never "graphic null")
        skip(type ? `graphic ${type}` : 'graphic');
    }
  };

  /** ChemDraw objects not shown here, kept with the things their ids name (see Doc.kept). */
  const keepLater: Element[] = [];
  // each element by its id (the last of an id), made once when first needed, not once per object
  // kept (review F545)
  let byXmlIdMap: Map<string, Element> | null = null;
  const xmlById = (): Map<string, Element> => {
    if (!byXmlIdMap) { byXmlIdMap = new Map(); for (const e of all) { const id = e.getAttribute('id'); if (id) byXmlIdMap.set(id, e); } }
    return byXmlIdMap;
  };
  // (each fragment's key made once, not once for each kept object naming it)
  const fragKeys = new Map<Element, string | null>();
  const fragKey = (f: Element): string | null => {
    let got = fragKeys.get(f);
    if (got === undefined) {
      const ns = kids(f).filter((c) => c.nodeName === 'n' && refOf().has(c)).map((c) => refOf().get(c)!).filter((k) => k[0] === 'a');
      // (as spans of atom ids, "frag:a10-a40": a large structure named by many objects is not its atom list in each)
      got = ns.length ? fragRef(ns.map((k) => Number(k.slice(1)))) : null;
      fragKeys.set(f, got);
    }
    return got;
  };
  const keepXml = (el: Element) => {
    const byId = xmlById();
    const refs: Record<string, string> = {};
    const scan = (e: Element) => {
      for (const at of Array.from(e.attributes)) {
        // (only attributes that name objects: a RepeatCount of 2 is not object 2)
        if (at.name === 'id' || !/(ID|IDs|Objects)$/.test(at.name)) continue;
        for (const tok of at.value.trim().split(/\s+/)) {
          if (!/^\d+$/.test(tok) || refs[tok]) continue;
          const target = byId.get(tok);
          let key = target ? refOf().get(target) : undefined;
          // a structure is named by its atoms ("frag:a10-a12"): it is there while any of them is (holdsRef)
          if (!key && target?.nodeName === 'fragment') key = fragKey(target) ?? undefined;
          if (key) refs[tok] = key;
        }
      }
      for (const k of kids(e)) scan(k);
    };
    scan(el);
    doc.kept.push({ xml: new XMLSerializer().serializeToString(el), refs });
  };

  /** Polymer and repeat groups (ChemDraw's bracketedgroup), read once the brackets are in. */
  const pendingRepeats: Element[] = [];
  const usageTag = (e: Element) => kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === 'bracketusage');
  /** A repeat label on a bracket, with its own colour, weight and size as ChemDraw keeps them on its text. */
  const labelBracket = (labelled: Shape, text: string, tagged: Element | undefined) => {
    labelled.repeat = text;
    const tag = tagged && usageTag(tagged);
    const s0 = tag ? kids(kids(tag).find((k) => k.nodeName === 't') ?? tag).find((k) => k.nodeName === 's') : undefined;
    if (s0) {
      const look: NonNullable<Shape['repeatLook']> = {};
      const lc = color(s0);
      if (lc && lc !== (labelled.color ?? '#000000')) look.color = lc;
      // (only what differs from how a label is drawn here: plain numbers, italic letters, 3/4 of the label size)
      const face = num(s0, 'face', 0), size = num(s0, 'size', 0);
      if ((face & 3) !== (/^\d+$/.test(text) ? 0 : 2)) look.face = face;
      if (size > 0 && Math.abs(size - 0.75 * st.labelSize) > 0.01) look.size = size;
      if (Object.keys(look).length) labelled.repeatLook = look;
    }
  };
  const readRepeats = () => {
    if (pendingRepeats.length) {
      const byXmlId = xmlById();
      for (const g of pendingRepeats) {
        const usage = g.getAttribute('BracketUsage');
        if (usage !== 'SRU' && usage !== 'MultipleGroup') { keepXml(g); continue; }
        const text = usage === 'SRU' ? g.getAttribute('SRULabel') || 'n' : String(Math.round(num(g, 'RepeatCount', 2)));
        const brackets: { e: Element; sh: Shape }[] = [];
        for (const k of kids(g)) {
          if (k.nodeName !== 'bracketattachment') continue;
          const e = byXmlId.get(k.getAttribute('GraphicID') ?? '');
          const ref = e ? refOf().get(e) : undefined;
          const sh = ref && ref[0] === 's' ? doc.shapes.get(Number(ref.slice(1))) : undefined;
          if (e && sh?.kind === 'bracket') brackets.push({ e, sh });
        }
        // (one whose brackets aren't in the file, or can't be read, has nothing to show it by here: kept as it is, for the saved file)
        if (!brackets.length) { keepXml(g); continue; }
        // the label goes where ChemDraw shows it: on the bracket holding the label text, else the closing one
        const withText = brackets.find((b) => usageTag(b.e));
        const labelled = (withText ?? brackets.find((b) => lipDirection(b.sh).x < -0.5) ?? brackets[brackets.length - 1]).sh;
        labelBracket(labelled, text, withText?.e);
        // (as the MOL and Ketcher readers say it: HH and EU)
        if (usage === 'SRU' && /^(HeadToHead|EitherUnknown)$/.test(g.getAttribute('PolymerRepeatPattern') ?? '')) otherJoins++;
        if (brackets.length === 2) groupBrackets.push([brackets[0].sh, brackets[1].sh]);
      }
    }
    // a bracket labelled on its own, round nothing (its repeat group has no atoms to name): the label
    // as the bracket's own text says it
    for (const [e, ref] of refOf()) {
      if (ref[0] !== 's' || e.getAttribute('GraphicType') !== 'Bracket') continue;
      const sh = doc.shapes.get(Number(ref.slice(1)));
      const usage = e.getAttribute('BracketUsage');
      if (!sh || sh.kind !== 'bracket' || sh.repeat !== undefined || (usage !== 'SRU' && usage !== 'MultipleGroup')) continue;
      const text = (usageTag(e)?.textContent ?? '').trim();
      if (text && (usage === 'SRU' || /^\d+$/.test(text))) labelBracket(sh, text, e);
    }
  };

  /**
   * Plain group elements (not a design shape's or a table's) become groups here: everything
   * inside the outermost one gets its number.
   */
  const readGroups = () => {
    // (a group holding a table among other things is a group of the drawing's own; only a table with its parts is the table's)
    // (asked once for each group: every object inside it asks, and the answer looks through them all)
    const known = new Map<Element, boolean>();
    const plain = (g: Element) => { let is = known.get(g); if (is === undefined) known.set(g, (is = plainGroup(g))); return is; };
    const plainGroup = (g: Element) => g.nodeName === 'group'
      && !isTableGroup(g) && !kids(g).some((k) => k.nodeName === 'objecttag' && (k.getAttribute('Name') === GEO_TAG));
    const numbers = new Map<Element, number>();
    const numberOf = (g: Element) => { let n = numbers.get(g); if (n === undefined) numbers.set(g, (n = numbers.size + 1)); return n; };
    const maps: Partial<Record<Kind, Map<number, { grp?: number; grpPath?: number[] }>>> = { a: doc.atoms, c: doc.captions, r: doc.arrows, s: doc.shapes };
    for (const [key, o] of ord) {
      const m = maps[key[0] as Kind];
      if (!m) continue;
      // every plain group round it, outermost first
      const chain: Element[] = [];
      for (let p = all[o].parentElement; p && p !== root; p = p.parentElement) if (p !== all[o] && plain(p)) chain.unshift(p);
      if (!chain.length) continue;
      const path = chain.map(numberOf);
      const e = m.get(Number(key.slice(1)));
      if (!e) continue;
      e.grp = path[0];
      if (path.length > 1) e.grpPath = path;
    }
  };

  /**
   * A design shape's fill, colors, dashes and line weight, where ChemDraw's curves have others than were
   * written (`seen`: how many curves there were, and the place of the fill and the outline among them with
   * their look). False for a shape that is only a fill (a ring's) and has lost it, and for one that lost its outline but not the lines
   * inside it: its curves are read instead.
   */
  const curvesRestyled = (s: Partial<Shape>, seen: { curves?: unknown; fill?: unknown; line?: unknown } | undefined, g: Element): boolean => {
    const was = (v: unknown) => (Array.isArray(v) && Number.isInteger(v[0]) && typeof v[1] === 'string' ? { at: v[0] as number, hex: v[1].toLowerCase(), bits: typeof v[2] === 'number' && v[2] > 0 ? v[2] : 0, width: typeof v[3] === 'string' ? Number(v[3]) : NaN } : null);
    const fill = was(seen?.fill), line = was(seen?.line);
    if (!fill && !line) return true;
    const curves = Array.from(g.getElementsByTagName('curve'));
    const type = (c: Element) => num(c, 'CurveType', 0);
    // (ChemDraw goes by FillType, whatever the CurveType bits still say)
    const fills = (c: Element) => { const f = c.getAttribute('FillType'); return f ? f !== 'None' && f !== 'Unspecified' : !!(type(c) & (128 | 256)); };
    const hexOf = (c: Element) => (color(c) ?? '#000000').toLowerCase();
    const alike = (c: Element, d: Element) => {
      const p = pts(c.getAttribute('CurvePoints')), q = pts(d.getAttribute('CurvePoints'));
      return p.length === q.length && p.every((v, i) => Math.abs(v - q[i]) < 0.05);
    };
    // each found where it was written; with curves added, deleted or put in another order there, by what
    // it is: the outline is the first curve that is no fill, the fill the one along the outline
    const whole = curves.length === seen?.curves;
    const at = (w: { at: number }) => curves[w.at] as Element | undefined;
    // (never one of the open lines inside a shape, a hot plate's or a funnel's, where the outline written was closed)
    // (and where its fill is still there, the one along it: not a small circle of a thought bubble, closed too)
    const filled = !whole && fill && at(fill) && fills(at(fill)!) ? at(fill) : undefined;
    const mayBe = (c: Element | undefined): c is Element => !!c && !fills(c) && (whole || !line || ((!(line.bits & 1) || !!(type(c) & 1)) && (!filled || alike(c, filled))));
    const outline = !line ? undefined : mayBe(at(line)) ? at(line) : curves.find(mayBe) ?? (whole ? at(line) : undefined);
    // (the outline deleted there and lines inside it left: the curves are read as they are, as a shape has both or neither)
    if (line && !outline && curves.some((c) => !fills(c))) return false;
    const along = outline && curves.find((c) => c !== outline && fills(c) && alike(c, outline));
    const filling = !fill ? undefined : whole && at(fill) && fills(at(fill)!) ? at(fill) : along
      // (the outline deleted there: the fill, still where it was)
      ?? (!outline && at(fill) && fills(at(fill)!) ? at(fill) : undefined);
    const cleared = !!fill && !filling && (whole || !curves[fill.at] || !fills(curves[fill.at]));
    if (cleared && !line) return false;
    const drop = (...keys: (keyof Shape)[]) => { for (const k of keys) delete (s as Record<string, unknown>)[k]; };
    const FILL = ['fill', 'fill2', 'gradAngle', 'gradRadial', 'shadeSteps', 'fade'] as const;
    const base = s.fillColor ?? s.color;
    if (line && outline && hexOf(outline) !== line.hex) {
      // (a fill in the outline's color stays the color it is)
      if (s.filled && s.fillColor === undefined) s.fillColor = base ?? '#000000';
      s.color = hexOf(outline);
    }
    if (cleared) { s.filled = false; drop('fillColor', ...FILL); }
    else if (fill && filling && hexOf(filling) !== fill.hex) { s.fillColor = hexOf(filling); drop(...FILL); }
    // (the outline deleted there, its fill left: no outline)
    if (line && !outline && filling) { s.lineWidth = 0; drop('dashed', 'dotted', 'hashSpacing', 'bold'); }
    if (line && outline) {
      const now = type(outline);
      if ((now & 2) !== (line.bits & 2)) { drop('dotted', 'hashSpacing'); if (now & 2) s.dashed = true; else drop('dashed'); }
      // (a weight that is only the document's, said out loud on saving, is none of its own)
      const w = Number(outline.getAttribute('LineWidth') ?? NaN), given = w > 0 && Number.isFinite(w), near = (v: number) => Math.abs(w - v) < 1e-3;
      const own = given && (Number.isFinite(line.width) ? !near(line.width) : !near(st.lineWidth) && !(now & 4 && near(st.boldWidth)));
      // (and its own weight taken off there, the document's again)
      const reset = !given && Number.isFinite(line.width);
      if ((now & 4) !== (line.bits & 4) || own || reset) { drop('bold', 'lineWidth'); if (own) { if (!near(st.lineWidth)) s.lineWidth = w; } else if (now & 4) s.bold = true; }
    }
    return true;
  };

  const walk = (el: Element) => {
    for (const ch of kids(el)) {
      switch (ch.nodeName) {
        case 'group': {
          // a design shape saved here: drawn in ChemDraw as curves and text, read back as the shape
          const geoTag = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === GEO_TAG)?.getAttribute('Value');
          if (geoTag) {
            let saved: (Partial<Shape> & { savedBox?: unknown }) | null = null;
            try { saved = JSON.parse(geoTag); } catch { saved = null; }
            // the group's box as saved: in the tag, or (older files) an attribute of ours
            const savedBox = typeof saved?.savedBox === 'string' ? saved.savedBox : null;
            if (saved) delete saved.savedBox;
            // (a torsional energy chart saved since charts had that name: its name is as it was saved)
            const named = (saved as Record<string, unknown> | null)?.[TORSION_NAMED] === true;
            if (saved) delete (saved as Record<string, unknown>)[TORSION_NAMED];
            if (saved) saved = geoFromTag(saved);
            const bb = pts(ch.getAttribute('BoundingBox'));
            // what we wrote natively beside it: moved in ChemDraw (every point by the same offset) moves
            // the shape; reshaped there, ChemDraw's own curves are read instead
            const seen = (saved as { seen?: { curve?: unknown; text?: unknown; texts?: unknown; curves?: unknown; fill?: unknown; line?: unknown } } | null)?.seen;
            let shift: { dx: number; dy: number } | null = null;
            if (saved) delete (saved as { seen?: unknown }).seen;
            if (saved && typeof seen?.curve === 'string') {
              delete (saved as { seen?: unknown }).seen;
              const firstCurve = Array.from(ch.getElementsByTagName('curve'))[0];
              const was = pts(seen.curve), now = pts(firstCurve?.getAttribute('CurvePoints') ?? null);
              if (was.length && was.length === now.length) {
                const dx = now[0] - was[0], dy = now[1] - was[1];
                const moved = was.every((v, i) => Math.abs(now[i] - v - (i % 2 ? dy : dx)) < 0.05);
                if (moved) shift = { dx, dy };
                else saved = null;
              } else saved = null;
            }
            // its fill or outline given another color, dashes or weight there: ChemDraw's
            if (saved && !curvesRestyled(saved, seen, ch)) saved = null;
            // the text inside it changed in ChemDraw: ChemDraw's text, with its formatting (G1-12)
            if (saved && saved.kind === 'geo' && typeof seen?.text === 'string') {
              const t = kids(ch).find((k) => k.nodeName === 't');
              if ((t?.textContent ?? '') !== seen.text) {
                const runs = t ? captionOf(t)?.runs : undefined;
                if (runs?.length) saved.text = { runs };
                else delete saved.text;
              }
            }
            if (saved && (saved.kind === 'geo' || (saved.kind === 'ring' && Array.isArray(saved.poly))) && [saved.x1, saved.y1, saved.x2, saved.y2].every((v) => typeof v === 'number')) {
              // a ring fill finds its ring again by where the atoms are (atom ids change between files)
              const sh = doc.addShape({ ...(saved as Omit<Shape, 'id'>), ...(saved.kind === 'ring' ? { ring: undefined } : {}), id: idFor(ch) });
              if (Array.isArray(seen?.texts) && seen.texts.every((t) => typeof t === 'string')) frameTexts.set(sh.id, seen.texts as string[]);
              // moved in ChemDraw: the group's box says where it is now
              const was = ch.getAttribute(GEO_BOX_ATTR) ?? savedBox;
              const wb = pts(was);
              const move = shift ?? (bb.length === 4 && wb.length === 4 ? { dx: bb[0] - wb[0], dy: bb[1] - wb[1] } : null);
              if (move && (Math.abs(move.dx) > 0.01 || Math.abs(move.dy) > 0.01)) {
                const { dx, dy } = move;
                doc.updateShape(sh.id, { x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy, ...(sh.poly ? { poly: sh.poly.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}) });
              }
              if (named) namedCharts.add(sh.id);
              from('s', sh.id, ch);
              stats.shapes++;
              break;
            }
          }
          const tg = tableGroupOf(ch);
          if (tg) readTable(tg.table, ch, tg);
          else walk(ch);
          break;
        }
        case 'table': readTable(ch, null, {}); break;
        case 'page': case 'altgroup': walk(ch); break;
        case 'fragment': readFragment(ch); break;
        case 't': readCaption(ch); break;
        case 'arrow': readArrow(ch); break;
        case 'curve': readCurve(ch); break;
        case 'graphic': readGraphic(ch); break;
        case 'embeddedobject': {
          // pictures: ChemDraw keeps a PNG copy of each (with Windows metafiles beside it)
          const bb = pts(ch.getAttribute('BoundingBox'));
          if (bb.length === 4) {
            // the picture's other settings, and whether ChemDraw still holds the picture written
            // for its chart, equation or crystal structure (else the picture ChemDraw has wins)
            let extra: Partial<Shape> = {};
            let trusted = true, px: Shape['px'];
            try {
              const tag = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PICTURE_TAG)?.getAttribute('Value');
              const got = tag ? JSON.parse(tag) as Record<string, unknown> : null;
              if (got) {
                trusted = sameSeen(got.seen, pictureSeen(ch));
                extra = pictureSettings(got);
                const size = got.px as { w?: unknown; h?: unknown } | undefined, long = (v: unknown): v is number => typeof v === 'number' && v > 0 && v < 1e6;
                if (long(size?.w) && long(size?.h)) px = { w: size.w, h: size.h };
              }
            } catch { extra = {}; }
            // (its own data where the file could only hold a gray box for it, unless another picture has taken the box's place since)
            const data = trusted ? kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === KEPT_PICTURE_TAG)?.getAttribute('Value') : null;
            const pic = opts.pictures === false ? null : pictureOf(ch, pictureBudget, data);
            if (px && data && pic?.src === data) pic.px = px;
            // (the data of a chart or equation saved here, each part of it sound; else it is the picture alone, and that is said)
            const kept = <T>(name: string, sound: (got: T) => boolean): T | undefined => {
              const tag = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === name)?.getAttribute('Value') ?? null;
              // (nor is anything said of a picture not asked for, or changed in ChemDraw, whose data no longer counts)
              if (tag === null || !trusted || !pic) return undefined;
              try { const got = JSON.parse(tag) as T; if (sound(got)) return got; } catch { /* cut off */ }
              if (!(stats.otherNotes ?? []).includes(DAMAGED_DATA_NOTE)) other(DAMAGED_DATA_NOTE);
              return undefined;
            };
            const box = kept<ChartBox>(CHART_TAG, soundChart);
            let chart = box && freshBox(withoutBook(box));
            // (its color may be any a command line figure is given, black or #f00)
            let math = kept<ShapeMath>(MATH_TAG, (got) => !!got && got.size > 0 && soundShapeField('math', { ...got, color: undefined }) && (got.color === undefined || typeof got.color === 'string'));
            let fx: PictureFx | undefined;
            try {
              const tag = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PICTURE_FX_TAG)?.getAttribute('Value');
              fx = tag ? tidyFx(JSON.parse(tag) as PictureFx) : undefined;
            } catch { fx = undefined; }
            const alt = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ALT_TAG)?.getAttribute('Value') || undefined;
            let plate: PlateData | undefined;
            try {
              const tag = kids(ch).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === PLATE_TAG)?.getAttribute('Value');
              const got = tag ? JSON.parse(tag) as PlateData : undefined;
              if (got?.kind === 'crystal' && got.crystal && soundShapeField('plate', got)) plate = soundCrystalLook(got);
            } catch { plate = undefined; }
            // (a crop cuts the picture written; one ChemDraw replaced is shown whole)
            if (!trusted) { chart = undefined; math = undefined; plate = undefined; delete extra.crop; }
            // a crystal structure is drawn again from its data (sharper than ChemDraw's copy of the picture),
            // the whole of it at its own size where the box shows a cropped part
            if (plate?.crystal && pic) {
              const { w, h } = wholeSize({ x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3], crop: extra.crop ?? pic.crop ?? undefined });
              plate = { ...plate, w, h };
              pic.src = crystalSrc(plate.crystal!, w, h); pic.px = { w: Math.round(w), h: Math.round(h) };
            }
            // where ChemDraw draws it among the other objects, and turned as ChemDraw turns it (BoundingBox is the unturned frame)
            const z = num(ch, 'Z', 0);
            const ang = (Number(ch.getAttribute('RotationAngle') ?? NaN) / 65536) % 360;
            const rot = Number.isFinite(ang) && Math.abs(ang) > 1e-3 ? +(ang > 180 ? ang - 360 : ang < -180 ? ang + 360 : ang).toFixed(3) : 0;
            const sh = pic
              ? doc.addShape({ id: idFor(ch), kind: 'picture', z, ...(rot ? { rot } : {}), x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3], src: pic.src, px: pic.px, ...(pic.crop ? { crop: pic.crop } : {}), ...(chart ? { chart } : {}), ...(math ? { math } : {}), ...(fx ? { fx } : {}), ...(alt ? { alt } : {}), ...(plate ? { plate } : {}), ...extra })
              // only pictures this program can't show: mark where they sit, and keep them as they are
              : doc.addShape({ id: idFor(ch), kind: 'rect', x1: bb[0], y1: bb[1], x2: bb[2], y2: bb[3], dashed: true, color: '#9aa4b2', picture: true });
            from('s', sh.id, ch);
            stats.shapes++;
            if (!pic) skip('picture');
          } else if (ch.hasAttribute('BoundingBox')) skip('picture');
          break;
        }
        case 'tlcplate': case 'spectrum': {
          // shown as ChemDraw draws it, and written back as the ChemDraw object itself (chemdraw-objects.ts)
          const made = cdObjectPicture(ch, { color, lineWidth: st.lineWidth });
          if (!made) { skip(ch.nodeName); break; }
          const z = num(ch, 'Z', 0);
          const sh = doc.addShape({
            id: idFor(ch), kind: 'picture', z, x1: made.x1, y1: made.y1, x2: made.x2, y2: made.y2,
            src: dataUrl(new TextEncoder().encode(made.svg), 'image/svg+xml'), px: { w: Math.max(1, Math.round(made.x2 - made.x1)), h: Math.max(1, Math.round(made.y2 - made.y1)) },
            cdObject: { kind: ch.nodeName, xml: new XMLSerializer().serializeToString(ch), box: [made.x1, made.y1, made.x2, made.y2] },
          });
          from('s', sh.id, ch);
          stats.shapes++;
          break;
        }
        case 'bracketedgroup': pendingRepeats.push(ch); break;
        case 'chemicalproperty': keepLater.push(ch); break;
        // (an annotation is a note about the document, such as clip art's keywords: nothing is drawn)
        case 'scheme': case 'step': case 'colortable': case 'fonttable': case 'objecttag': case 'annotation': break;
        // (an object from a CDX file of a kind not known here: kept for saving as CDX, and what it holds is shown)
        case CDX_OBJECT: walk(ch); break;
        default: skip(ch.nodeName);
      }
    }
  };

  /** Each object's place in the drawing order, from ChemDraw's Z (a structure's from its fragment's). */
  const zOf = (el: Element | undefined, top: boolean): number | undefined => {
      let e: Element | null = el ?? null, found: number | undefined;
      while (e && e !== pg) {
        const v = e.getAttribute('Z');
        if (v !== null && isFinite(Number(v))) { found = Number(v); if (!top) return found; }
        const p = e.parentElement;
        // a structure's place is its outermost fragment's, not one inside a label (atoms carry Z of their own in ChemDraw's files)
        if (top && e.nodeName === 'fragment' && (!p || p.nodeName !== 'n')) return v !== null && isFinite(Number(v)) ? Number(v) : found;
        e = p;
      }
      return top ? undefined : found;
  };
  const at = (kind: Kind, id: number) => { const o = ord.get(kind + id); return o === undefined ? cellAt.get(kind + id) : all[o]; };
  /** ChemDraw draws everything in its Z order: a filled shape over a structure behind it hides that part of it. */
  const shapeOverStructure = (): boolean => {
    for (const sh of doc.shapes.values()) {
      if (!sh.filled || sh.kind === 'ring') continue;
      const z = zOf(at('s', sh.id), false);
      if (z === undefined) continue;
      const box = { x1: Math.min(sh.x1, sh.x2), y1: Math.min(sh.y1, sh.y2), x2: Math.max(sh.x1, sh.x2), y2: Math.max(sh.y1, sh.y2) };
      for (const a of doc.atomsIn(box)) { const za = zOf(at('a', a.id), true); if (za !== undefined && za < z) return true; }
    }
    return false;
  };
  const readStack = () => {
    for (const a of doc.atoms.values()) { const z = zOf(at('a', a.id), true); if (z !== undefined) a.stack = z; }
    for (const c of doc.captions.values()) { const z = zOf(at('c', c.id), false); if (z !== undefined) c.stack = z; }
    for (const r of doc.arrows.values()) { const z = zOf(at('r', r.id), false); if (z !== undefined) r.stack = z; }
    for (const s of doc.shapes.values()) { const z = zOf(at('s', s.id), false); if (z !== undefined) { s.stack = z; s.z = z; } }
  };

  doc.bulk(() => {
    walk(root);
    // the bonds ChemDraw says cross, near misses included, both ways round
    for (const [id, others] of fileCrossings) {
      for (const o of others.map((x) => allBondIds.get(x)).filter((x): x is number => x !== undefined && x !== id)) {
        for (const [p, q] of [[id, o], [o, id]]) {
          const b = doc.bonds.get(p)!;
          if (!b.crossing?.includes(q)) doc.updateBond(p, { crossing: [...(b.crossing ?? []), q] });
        }
      }
    }
    readSteps(all, refOf, doc);
    if (morphTags.length) readMorphTags(morphTags, refOf(), doc);
    if (turnMorphTags.length) readMorphTags(turnMorphTags, refOf(), doc, 'atom');
    if (pinTags.length) readPinTags(pinTags, refOf(), doc);
    if (glueTags.length) readGlueTags(glueTags, refOf(), doc);
    readRepeats();
    for (const el of keepLater) keepXml(el);
    for (const c of pendingCircles) if (!ringOfCircle(doc, c)) c.oval();
    // Element labels like "OH", "H2N" or "N" become automatic labels (so they re-justify
    // when the structure changes); anything else is kept exactly as written.
    /** Abbreviations of the person's own that the file's groups of the same name differ from. */
    const keptNicknames = new Set<string>();
    const stereoNicknames = new Set<string>();
    const lostStereoNicknames = new Set<string>();
    // (labels an earlier version opened with their ends the other way round, and those the file has other atoms inside)
    const turnedNow = new Set<string>(), unsureLabels = new Set<string>();
    const anionEnds = plainAnionEnds(doc);
    // (carbons whose charge may be their own beside a metal ligand's: told once every label is on, as a metal may come after its ligand)
    const maybeOwn: { atom: Atom; hydrogens: number }[] = [];
    const stated = new Map(anionEnds.size ? pendingLabels.map((p) => [p.atom.id, p.hShown]) : []);
    // (those with a sign in their text last, a metal's PtCl3− before a ligand's: how one is read depends on the metal it is bonded to)
    const turn = (p: PendingLabel) => (!p.signed ? 0 : holdsMetal(p.signed.text) || isMetalLabel(p.signed.text) ? 1 : 2);
    // (the file's nodes by what they became, gathered the first time they are asked for)
    let places: Map<number, string> | undefined;
    const placeOf = (id: number): string => (places ??= new Map(all.flatMap((e) => { const x = e.nodeName === 'n' ? byFileId.get(e.getAttribute('id') ?? '') : undefined; return x?.kind === 'a' ? [[x.id, e.getAttribute('p') ?? ''] as const] : []; }))).get(id) ?? '';
    /** A label's bonds in the order of its connection points: as the node's own list has them, else as the file does. */
    const pointOrder = (atom: Atom, { el, own: ownFile, order }: NonNullable<PendingLabel['inner']>): number[] => {
      const own = doc.adj.get(atom.id) ?? [];
      // (this program writes each point where its neighbor is, which earlier versions didn't always have in the order of the bonds: a wedge reversed there)
      if (ownFile && own.length === 2) {
        const points = pointNodes(el).map((n) => n.getAttribute('p') ?? ''), at = own.map((bid) => { const b = doc.bonds.get(bid)!; return placeOf(b.a1 === atom.id ? b.a2 : b.a1); });
        if (points.length === 2 && points[0] !== points[1] && points.every((p) => at.includes(p))) return points.map((p) => own[at.indexOf(p)]);
      }
      const at = new Map(order.map((x, k) => [byFileId.get(x)?.kind === 'b' ? byFileId.get(x)!.id : -1, k]));
      return own.every((bid) => at.has(bid)) ? [...own].sort((p, q) => at.get(p)! - at.get(q)!) : own;
    };
    for (const { atom, text: bare, hShown, groupName, innerStereo, inner, signed } of [0, 1, 2].flatMap((k) => pendingLabels.filter((p) => turn(p) === k))) {
      let text = bare;
      // (a sign that belongs to a later atom of the label, the N of CH2NH3+, stays in its text, as typed: beside the label it
      // would go on the CH2)
      if (signed && signedTextValences(doc, atom, signed.text).some((ext) => signIsTheTexts(signed.text, bare, atom.charge, ext, signed.inner, !onContactsOnly(doc, atom.id)))) {
        text = signed.text;
        atom.charge = 0;
        delete atom.hideCharge;
        delete atom.supDigits;
        delete atom.labelMarks;
        if (signed.look.supDigits !== undefined) atom.supDigits = signed.look.supDigits;
        if (signed.look.marks) atom.labelMarks = signed.look.marks;
        if (atom.cdxInner) atom.cdxInner = { ...atom.cdxInner, label: text, charge: 0 };
      }
      const auto = hShown !== null && hShown >= 0 && isAutoLabel(atom.z, text, hShown);
      const bos = doc.valenceSum(atom.id);
      // (an OH at one end of an η³ O–C(=O)–O chain is a hydrogencarbonate's: drawn plain, that O would be a
      // carbonate's, which has no hydrogen on a metal (Doc.valenceSum). With OH at both ends it is a carbonate as
      // files written here before had it, both ends with the hydrogen their one bond would give alone)
      const writtenBefore = hShown && anionEnds.has(atom.id) && stated.get(anionEnds.get(atom.id)!) === hShown ? 1 : 0;
      // (an element with no valence rule here, aluminum, gallium, lead or a transition metal, has no hydrogens by itself: AlH3 is a label)
      const implicitOk = auto && (!hasImplicitH(atom.z) ? !hShown : [hShown, hShown - writtenBefore].includes(implicitHydrogens(atom.z, bos, atom.charge)));
      // (not one with an isotope, whose symbol is written out whatever its label)
      if (implicitOk && atom.z === 6 && atom.charge && !atom.showCarbon && !atom.isotope && !shownByNode.has(atom.id)) maybeOwn.push({ atom, hydrogens: hShown! });
      // a carbon written out (=CH2, CH3 at a chain end) stays shown, as ChemDraw shows it
      if (implicitOk && atom.z === 6) atom.showCarbon = true;
      if (!implicitOk) {
        atom.label = text;
        atom.fileLabel = true;
        // (no NumHydrogens: the hydrogens are the valence's, so a bare "N" on a carbon is an amine.
        // CDX SDK, Atom_NumHydrogens: "The number of (explicit) hydrogens in a labeled atom
        // consisting of one heavy atom and (optionally) the symbol H (e.g., CH3)", and when it is
        // missing, "The number of hydrogens is assumed to be the minimum value necessary to satisfy
        // the valence requirements for the atom." Carbon too, as the SDK makes no exception: a "CH"
        // from a writer that leaves NumHydrogens out is CH3 on one bond, as ChemDraw reads it;
        // ChemDraw itself always writes NumHydrogens on such labels.)
        // (a charge written in the label, N+ or NH2+, is read off first: the label is still the element
        // with its hydrogens, NH2 with a plus)
        if (hShown === null && labelHydrogens(labelWithoutCharge(text, atom.z), atom.z) !== null) atom.hByRule = true;
        // told to run left, ChemDraw draws the text as written (MeO, the O on the atom); this program
        // keeps a label from the atom out (OMe) and turns it to draw it
        const turned = atom.fixedDir && atom.just === 'left' ? turnedRound(atom.z, { text, ...(atom.labelMarks ? { marks: atom.labelMarks } : {}) }, labelBonds(doc, atom)) : null;
        if (turned) {
          // (an earlier version turned every label without styled characters, and no other)
          const before = atom.labelMarks ? 'written' : 'turned', late = !!inner && !inner.tagged && turnedLate({ text, marks: atom.labelMarks });
          const said = late ? insideSays(doc, atom, inner!.el, turned, pointOrder(atom, inner!)) : undefined;
          // (another program's file has the label as drawn, unless an earlier version saved it since with its styled characters as typed, as the atoms inside say)
          const way = !late ? 'turned' : said!.way ?? (inner!.own ? before : 'turned');
          if (said?.differ && way !== (inner!.own ? before : 'turned')) turnedNow.add(way === 'turned' ? turned.text : text);
          if (said?.differ && said.neither && inner?.own) unsureLabels.add(way === 'turned' ? turned.text : text);
          if (way === 'turned') { atom.label = turned.text; if (turned.marks) atom.labelMarks = turned.marks; }
        }
        // a contracted label brings its group with it, as a nickname for this session, under the name
        // it was typed as (OMe, not MeO as written running left, which could be another group): the
        // tag's own name, or for an older tag with none, the label as turned back above
        // (never in place of an abbreviation the person defined: then the file's group stays on its
        // own atoms only, with a note when the two differ)
        if (atom.group) for (const k of addFileNicknames({ [groupName ?? atom.label ?? text]: atom.group }).kept) keptNicknames.add(k);
        // (a group's stereo marks are kept with the label: Expand Label draws them, from the group's
        // SMILES or the label read with it (coordinators #795), and the molfile writer writes them for a
        // label, so saved and exported files and the engine's checks have them: label-stereo.ts)
        // (a ChemDraw abbreviation, a Nickname or Fragment node, holds its group as an inner fragment
        // with no group kept: its wedges and R/S are lost, as the label is read by its name)
        if (atom.group && smilesHasStereo(atom.group)) stereoNicknames.add(groupName ?? atom.label ?? text);
        else if (!atom.group && innerStereo) lostStereoNicknames.add(groupName ?? atom.label ?? text);
        // (D and T say the isotope too, where the file gives none)
        const heavyH = text === 'D' ? 2 : text === 'T' ? 3 : undefined;
        if (hShown === null && (atom.z === 6 || (atom.z === 1 && heavyH)) && /^[A-Z][a-z]?$/.test(text) && elementNumber(text) !== undefined) {
          atom.z = elementNumber(text)!;
          if (heavyH && !atom.isotope) atom.isotope = heavyH;
          atom.label = null;
        }
      }
      // a label the file lets run its own way (the node has no LabelDisplay) that runs the way this
      // program would run it by itself is automatic, so it turns again when the structure changes:
      // the justification is then only where the text sat when it was saved
      // (H3O⁺ is always written with its direction, which is this program's own too)
      if (atom.fixedDir && atom.just === 'left' && !doc.degree(atom.id)) {
        const spec = labelSpec(atom.z, atom.label, atom.charge, atom.isotope, 0, 0, !atom.hideCharge, !!atom.showCarbon);
        if (spec && hydronium(spec, 0)) { atom.just = 'auto'; atom.fixedDir = undefined; }
      }
      if (!atom.fixedDir && !atom.stacked && !atom.centred && (atom.just === 'left' || atom.just === 'right')) {
        // (one letter is written the same whichever way it runs: the file can't say which)
        if ([...text].length <= 1) atom.just = 'auto';
        const spec = labelSpec(atom.z, atom.label, atom.charge, atom.isotope, doc.valenceSum(atom.id), doc.degree(atom.id), !atom.hideCharge, !!atom.showCarbon);
        // (an earlier version of this program wrote a lone HCl as ClH; one set by hand has LabelDisplay)
        if (spec && ownFile && loneHydrogenFirst(spec, doc.degree(atom.id))) atom.just = 'auto';
        if (spec) {
          const look = { ...spec, ...labelLook(atom) }, dirs = labelBonds(doc, atom);
          if (atom.just !== 'auto' && labelDir(look, dirs, atom.just) === labelDir(look, dirs, 'auto')) atom.just = 'auto';
        }
      }
    }
    for (const [id, ends] of fileEnds) sayFileEnds(doc, id, ends);
    // (and every other label between two bonds as it is read here, so that no copy, erase or move reads it again)
    for (const a of doc.atoms.values()) if (a.label) sayLabelEnds(doc, a.id);
    for (const { atom, inner } of pendingLabels) if (inner && atom.label && doc.atoms.has(atom.id) && insideOther(doc, atom, inner.el, pointOrder(atom, inner))) unsureLabels.add(atom.label);
    // (an object from a CDX file of a kind not known here, wherever it is: once, with what it holds of its own kind)
    // (one walk over the file with what each element is in, not a climb from each of them: a crafted file nests thousands)
    if (root.getElementsByTagName(CDX_OBJECT).length) {
      const todo: [Element, 'object' | 'table' | null][] = [[root, null]];
      while (todo.length) { // bounded: each element of the file is taken once
        const [e, within] = todo.pop()!;
        const name = e.nodeName === CDX_OBJECT ? cdxObjectName(e) : '';
        if (name && within !== 'object') skip(within ? `${name} in a table cell` : name);
        const now = name ? 'object' : e.nodeName === 'table' ? 'table' : within;
        for (let c = e.lastElementChild; c; c = c.previousElementSibling) todo.push([c, now]);
      }
    }
    const told: ReadFacts = {
      movedVariable, farPlaces: farPlacesRead() - farBefore, overPictures: pictureBudget.over, highOrders, elementLists, unlabelledLists, otherJoins,
      stereoNicknames: [...stereoNicknames], lostStereoNicknames: [...lostStereoNicknames], keptNicknames: [...keptNicknames], turnedNow: [...turnedNow], unsureLabels: [...unsureLabels],
    };
    const factTexts = factNotes(told);
    if (factTexts.length) { stats.told = told; pushAll(stats.notes ??= [], factTexts); }
    if (elementLists + unlabelledLists) stats.elementLists = elementLists + unlabelledLists;
    if (stereoNicknames.size) stats.stereoAbbreviations = [...stereoNicknames];
    if (lostStereoNicknames.size) stats.lostStereoAbbreviations = [...lostStereoNicknames];
    if (keptNicknames.size) stats.keptAbbreviations = [...keptNicknames];
    for (const { atom, nh } of pendingStatedH) {
      // (the bonds' sum without the radical's electrons, which the rule takes off by itself)
      const label = statedHLabel(atom.z, nh, doc.valenceSum(atom.id) - radicalElectrons(atom.radical), atom.charge, atom.radical);
      if (label) atom.label = label;
    }
    // (the C− a proton left on a metal's allyl, with the hydrogens the rule gives: written out, they say that the charge is not the ligand's own)
    let ligandAtoms: Set<number> | undefined;
    for (const { atom, hydrogens } of maybeOwn) {
      if (!saysOwnCharge(doc, atom, hydrogens, () => (ligandAtoms ??= metalLigandAtoms(doc)))) continue;
      delete atom.showCarbon;
      atom.label = hLabel(atom.z, hydrogens);
      atom.fileLabel = true;
    }
    for (const { atom, terminal, nonTerminal } of pendingCarbonShow) {
      if (atom.z !== 6 || atom.label !== null || atom.showCarbon) continue;
      const deg = doc.degree(atom.id);
      if ((terminal && (deg === 1 || (!atom.bare && deg === 0))) || (nonTerminal && deg >= 2)) atom.showCarbon = true;
    }
    // this program's settings that ChemDraw has no place for, with what they name found again by id
    const refIn: RefIn = (fileId) => byFileId.get(fileId);
    // (the file's bonds by id, gathered the first time a kept place needs the ones it crosses)
    let bondEls: Map<string, Element> | null = null;
    const bondEl = (fid: string) => (bondEls ??= new Map(all.filter((e) => e.nodeName === 'b').map((e) => [e.getAttribute('id') ?? '', e]))).get(fid) ?? null;
    const zNow = (b: Element) => zPrint(b, bondEl);
    for (const [kind, id, el, json] of moreTags) {
      let v: Record<string, unknown>;
      try { v = JSON.parse(json) as Record<string, unknown>; } catch { continue; }
      if (!v || typeof v !== 'object') continue;
      if (kind === 'a') { const a = doc.atoms.get(id); const t = kids(el).find((k) => k.nodeName === 't'); if (a) atomMoreIn(a, v, t ? labelSeen(t) : null, doc.degree(id) > 0); }
      else if (kind === 'b') { const b = doc.bonds.get(id); if (b) bondMoreIn(b, v, zNow(el)); }
      else if (kind === 'c') { const c = doc.captions.get(id); if (c) captionMoreIn(c, v, captionAt(el), textSeen(el)); }
      else if (kind === 'r') { const r = doc.arrows.get(id); if (r) arrowMoreIn(r, v, refIn); }
      else if (kind === 's') { const sh = doc.shapes.get(id); if (sh) shapeMoreIn(sh, v, refIn); }
      // its group's name
      if (typeof v.gn === 'string' && v.gn) { const x = (kind === 'a' ? doc.atoms : kind === 'c' ? doc.captions : kind === 'r' ? doc.arrows : kind === 's' ? doc.shapes : null)?.get(id) as { grpName?: string } | undefined; if (x) x.grpName = keptName(v.gn); }
    }
    // a structure's depths and bond places, in one tag on its <fragment> (cdxml-more.ts fragMore)
    // (and the atoms of each with a wedge drawn by hand on a ring in perspective, drawn as it was saved here)
    const asDrawn = new Set<number>();
    for (const f of all) {
      if (f.nodeName !== 'fragment') continue;
      const json = kids(f).find((t) => t.nodeName === 'objecttag' && t.getAttribute('Name') === MORE_TAG)?.getAttribute('Value');
      if (!json) continue;
      let v: Record<string, unknown>;
      try { v = JSON.parse(json) as Record<string, unknown>; } catch { continue; }
      if (!v || typeof v !== 'object') continue;
      const atomOf = (n: Element) => { const id = atomOfNode.get(n.getAttribute('id') ?? ''); return id === undefined ? undefined : doc.atoms.get(id); };
      const bondOf = (el: Element) => { const r = byFileId.get(el.getAttribute('id') ?? ''); return r?.kind === 'b' ? doc.bonds.get(r.id) : undefined; };
      fragMoreIn(v, f, atomOf, bondOf, zNow);
      if (typeof v.asDrawn === 'string' && v.asDrawn === drawnPrint(f)) {
        // (every atom: one fragment may hold pieces that aren't joined, a salt's ion beside the ring)
        for (const n of kids(f)) { const a = n.nodeName === 'n' ? atomOf(n) : undefined; if (a) asDrawn.add(a.id); }
      }
    }
    // a wedge written for other programs is drawn plain only where the drawing, as read (its
    // depths back, or its chair's shape), still shows that configuration: a structure changed in
    // another program, its depths dropped, keeps the file's wedge, so its stereo is not lost
    // (#321 on #1148)
    if (chairWedges.size) {
      keepShapeWedges(doc, new Map([...chairWedges].flatMap(([id, w]) => { const bd = doc.bonds.get(id); return bd ? [[id, { display: w.display, a1: w.narrowFirst ? bd.a1 : bd.a2 }] as const] : []; })));
    }
    // a chair whose file carries plain wedges with none of our tags (saved by another program
    // throughout) and that reads as its mirror image on the page (turned half round): given the
    // depths its wedges show, the wedges kept as drawn, so the engine reads what the file shows; a
    // wedge that still disagrees with the shape (changed in another program, the chair's depths
    // kept) is drawn plain and noted, as the engine reads the shape (#321 on #1148)
    {
      const done = new Set<number>();
      let disagrees = false, disagreesKept = false;
      for (const b of doc.bonds.values()) {
        if (done.has(b.a1) || !wedgeEnd(doc, b)) continue;
        const f = doc.fragmentOf(b.a1);
        for (const x of f) done.add(x);
        if (f.size < 6 || !shapedRingIn(doc, f)) continue;
        // (saved here with its wedge drawn by hand, and not changed since: both are kept, so it reads
        // as it did before it was saved; the maintainer's choice, coordinators #1629)
        const kept = [...f].some((id) => asDrawn.has(id));
        const wedges = new Map<number, { display: BondDisplay; up: boolean; at: number }>();
        for (const id of f) for (const bid of doc.adj.get(id) ?? []) {
          const x = doc.bonds.get(bid)!, st = wedges.has(bid) ? null : wedgeEnd(doc, x);
          if (st) wedges.set(bid, { display: x.display, ...st });
        }
        const want = new Map([...wedges].map(([id, w]) => [id, { display: (w.up ? 'wedge' : 'hashWedge') as BondDisplay, a1: w.at }]));
        // (read with the wedges plain, as the chair's shape alone shows it; then drawn again)
        for (const id of wedges.keys()) doc.updateBond(id, { display: 'solid' });
        // (a wedge still at odds with the shape is left plain, so the drawing, the file saved
        // again and the engine all show the shape's configuration; the maintainer's choice)
        const plain = new Set<number>();
        try {
          if (!kept) depthsFromWedges(doc, f, want);
          const got = drawnDepthWedges(doc, f);
          const byCentre = new Map([...got].map(([id, g]) => [g.a1, { id, up: g.display === 'wedge' }]));
          for (const [id, w] of want) {
            const h = byCentre.get(w.a1);
            if (h && drawnHand(doc, w.a1, h.id, h.up) !== drawnHand(doc, w.a1, id, w.display === 'wedge')) plain.add(id);
          }
        } catch { /* read as drawn */ }
        if (plain.size) { if (kept) disagreesKept = true; else disagrees = true; }
        for (const [id, w] of wedges) if (kept || !plain.has(id)) doc.updateBond(id, { display: w.display });
      }
      if (disagrees) other(CHAIR_WEDGE_NOTE);
      if (disagreesKept) other(CHAIR_WEDGE_KEPT_NOTE);
    }
    // (said rather than guessed: the depths are gone, as when another program left out our settings)
    {
      const seen = new Set<number>();
      for (const id of doc.atoms.keys()) {
        if (seen.has(id)) continue;
        const f = doc.fragmentOf(id);
        for (const x of f) seen.add(x);
        if (f.size >= 7 && unreadShapedRing(doc, f)) { other(UNREAD_SHAPE_NOTE); break; }
      }
    }
    attachRingFills(doc);
    // a chiral flag goes with the structure whose fragment it was in (review F1b-R01)
    for (const [id, frag] of flagHomes) {
      const s = doc.shapes.get(id);
      const atoms = kids(frag).filter((k) => k.nodeName === 'n').map((k) => atomOfNode.get(k.getAttribute('id') ?? '')).filter((x): x is number => x !== undefined);
      if (s && atoms.length) stickFlag(doc, s, atoms);
    }
    // a flag outside any fragment (a file saved before flags were kept in theirs) is the nearest
    // structure's without one, and is stuck to it so it goes where that structure goes (review F1c-R07)
    for (const [first, s] of flagOwners(doc)) if (!s.pin) stickFlag(doc, s, doc.fragmentOf(first));
    // lone pairs, radical dots and circled charges go with their atoms
    pinSymbols(doc);
    // (text measured as laid out: a caption is inside a frame only if all its text is, not just its start)
    fillFrameMembers(doc, plainMeasure(doc));
    // a frame's drawing whose texts were changed in ChemDraw: its data takes the new texts (G1-13);
    // where they can't be matched to it, both are kept and the frame is marked, with a note
    for (const [id, was] of frameTexts) {
      const s = doc.shapes.get(id);
      if (!s || takeFrameTexts(doc, s, was)) continue;
      other(markEditedOutside(doc, s));
    }
    // Newman projections find their bonds and viewing marks again by where they are drawn
    relinkNewman(doc);
    // (a caption without a saved box measured as laid out, its whole box nearest its structure: #573)
    fillAttachments(doc, plainMeasure(doc), new Map([...attachNodes].map(([id, h]) => [id, { atom: h.node === undefined ? undefined : atomOfNode.get(h.node), by: h.by, box: h.box }])));
    readGroups();
    if ((pg && kids(pg).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === STACK_TAG)) || shapeOverStructure()) readStack();
  });
  doc.reserveIds(maxId);
  const things: Partial<Record<Kind, Map<number, { piece?: number }>>> = { a: doc.atoms, c: doc.captions, r: doc.arrows, s: doc.shapes };
  for (const [kind, id, piece] of pieces) { const e = things[kind]?.get(id); if (e) e.piece = piece; }
  for (const [id, pair] of bracketPairs) { const s = doc.shapes.get(id); if (s?.kind === 'bracket') s.bracketPair = pair; }
  // (two brackets a repeat group in the file names are a pair too, as in a file ChemDraw made)
  let pairNo = newBracketPair(doc);
  for (const [a, b] of groupBrackets) if (a !== b && (a.bracketPair === undefined || b.bracketPair === undefined)) a.bracketPair = b.bracketPair = pairNo++;
  // (a torsional energy chart from a file saved before charts had that name gets it, once, as the file is read)
  renameOldTorsionCharts([...doc.shapes.values()].filter((s) => !namedCharts.has(s.id)));
  // (which bonds an orbital has drawn as single is worked out from the orbitals that are there)
  doc.bulk(() => sigmaBonds(doc));
  const orig = new Map<string, Entity>();
  // (an entity holding something that can't be copied whole is kept as a shallow copy, rather than the file not opening)
  const copyOf = (e: Entity): Entity => { try { return structuredClone(e); } catch { return { ...e }; } };
  // (a deep copy, as document-file.ts keeps: an edit that changes an entity's nested parts in place still shows)
  const loaded = new WeakSet<Entity>();
  const keep = (kind: Kind, m: Map<number, Entity>) => { for (const e of m.values()) { const key = kind + e.id; if (ord.has(key)) { orig.set(key, copyOf(e)); loaded.add(e); } } };
  keep('a', doc.atoms); keep('b', doc.bonds); keep('c', doc.captions); keep('r', doc.arrows); keep('s', doc.shapes);
  doc.source = { text: readText, ord, orig, maxId, xml, loaded, page: JSON.stringify(doc.page ?? null), style: JSON.stringify([doc.style, doc.background]), kept: doc.kept.map(keptKey), keptEls: doc.kept.map((k) => keptElementId(k.xml)) };
  doc.allDirty = true;
  stats.buildMs = performance.now() - t1;
  // (something was extremely far from the page: read again with each such object moved near it whole, so a structure
  // keeps its shape rather than having all its atoms brought to one spot)
  if (stats.told?.farPlaces && opts.brought === undefined) {
    const near = broughtNear(readText);
    if (near) {
      const again = readCdxml(near.text, { ...opts, brought: near.moved });
      if (damaged) again.stats.damaged = true;
      return again;
    }
  }
  return { doc, stats, fileIds: byFileId };
}

/**
 * ChemDraw draws an aromatic ring's circle as a circle kept with the structure, in the middle of
 * a ring of aromatic bonds. When one is found there, the ring's bonds are marked to draw with a
 * circle (and the circle is not kept as a separate shape). True when it was a ring circle.
 */
export function ringOfCircle(doc: Doc, c: { x: number; y: number }): boolean {
  const L = doc.style.bondLength || 14.4;
  // (any ring of 1½ bonds takes the circle, a metallabenzene's too, as isCircleRing reads it back)
  const aromatic = (b: Pick<Bond, 'order'>) => b.order === 1.5;
  for (const a of doc.atomsNear(c, 1.6 * L)) {
    for (const bid of doc.adj.get(a.id) ?? []) {
      for (const ring of ringsThroughBond(doc, bid, 8, aromatic)) {
        let x = 0, y = 0;
        for (const id of ring) { const r = doc.atoms.get(id)!; x += r.x; y += r.y; }
        if (Math.hypot(x / ring.length - c.x, y / ring.length - c.y) > 0.3 * L) continue;
        const bonds = ringBonds(doc, ring);
        if (bonds.length !== ring.length || bonds.some((id) => !aromatic(doc.bonds.get(id)!))) continue;
        for (const id of bonds) doc.bonds.get(id)!.circle = true;
        return true;
      }
    }
  }
  return false;
}

/**
 * Animation settings on arrows (or, `on` 'atom', turn steps' on atoms), with the file's node ids
 * turned back into atoms: a pair, shift or slide naming an atom that is not there is left out,
 * the rest kept.
 */
function readMorphTags(tags: [number, string][], refOf: Map<Element, string>, doc: Doc, on: 'arrow' | 'atom' = 'arrow'): void {
  if (!tags.length) return;
  const atomOf = new Map<string, number>();
  for (const [el, ref] of refOf) if (ref[0] === 'a') atomOf.set(el.getAttribute('id') ?? '', Number(ref.slice(1)));
  for (const [id, json] of tags) {
    const r: { morph?: MorphStep } | undefined = on === 'arrow' ? doc.arrows.get(id) : undefined;
    const atom = on === 'atom' ? doc.atoms.get(id) : undefined;
    if (!r && !atom) continue;
    try {
      const v = JSON.parse(json) as { pairs?: unknown; exact?: boolean; shifts?: unknown; slides?: unknown };
      /** The atoms an entry names, or null when it isn't a list of n atoms that are all there. */
      const atoms = (e: unknown, n: number): number[] | null => {
        if (!Array.isArray(e) || e.length !== n) return null;
        const ids = e.map((k) => atomOf.get(String(k)));
        return ids.every((x) => x !== undefined) ? ids as number[] : null;
      };
      const list = <T>(l: unknown, read: (e: unknown) => T | null): T[] => (Array.isArray(l) ? l.map(read).filter((x): x is T => x !== null) : []);
      const m: MorphStep = {};
      const pairs = list(v.pairs, (e) => atoms(e, 2) as [number, number] | null);
      const shifts = list(v.shifts, (e) => atoms(e, 3) as [number, number, number] | null);
      const slides = list(v.slides, (e) => {
        if (!Array.isArray(e) || e.length !== 2) return null;
        const p = atoms(e[0], 2), q = atoms(e[1], 2);
        return p && q ? [p, q] as [[number, number], [number, number]] : null;
      });
      if (pairs.length) m.pairs = pairs;
      if (v.exact) m.exact = true;
      if (shifts.length) m.shifts = shifts;
      if (slides.length) m.slides = slides;
      const any = !!(m.pairs || m.shifts || m.slides);
      // (an arrow's tag that named atoms, none of them left, is no pairing; one that named none is kept as it was)
      const named = [v.pairs, v.shifts, v.slides].some((l) => Array.isArray(l) && l.length);
      if (atom) { if (any) atom.turnMorph = m; } else if (any || !named) r!.morph = m;
    } catch { /* a tag that isn't JSON is no pairing */ }
  }
}

/** Pins on arrows' ends, with the file's node ids turned back into atoms (a pin naming an atom that is gone is dropped). */
/**
 * Connectors' glue and bends (G1-09): each end stuck to its shape's connection point again, and an
 * elbow connector drawn with its right-angled bends (worked out from its ends, as when drawn),
 * while its ends are where they were written. A connector moved or reshaped in ChemDraw stays as
 * ChemDraw has it.
 */
function readGlueTags(tags: [number, string][], refOf: Map<Element, string>, doc: Doc): void {
  const shapeOf = new Map<string, number>();
  for (const [el, ref] of refOf) if (ref[0] === 's') shapeOf.set(el.getAttribute('id') ?? '', Number(ref.slice(1)));
  for (const [id, json] of tags) {
    const r = doc.arrows.get(id);
    if (!r) continue;
    try {
      const v = JSON.parse(json) as { from?: { shape: unknown; port: unknown }; to?: { shape: unknown; port: unknown }; elbow?: unknown; seen?: { tail?: unknown; head?: unknown } };
      const near = (p: unknown, q: { x: number; y: number }) => Array.isArray(p) && Math.abs(p[0] - q.x) < 0.05 && Math.abs(p[1] - q.y) < 0.05;
      if (!near(v.seen?.tail, r.tail) || !near(v.seen?.head, r.head)) continue;
      const glue = (g: typeof v.from) => {
        const shape = g ? shapeOf.get(String(g.shape)) : undefined;
        return shape !== undefined && Number.isInteger(g?.port) && doc.shapes.has(shape) ? { shape, port: g!.port as number } : undefined;
      };
      const from = glue(v.from), to = glue(v.to);
      if (from) r.from = from;
      if (to) r.to = to;
      if (v.elbow === true) { if (!r.equilibrium && !r.shaftSpacing) r.elbow = true; delete r.bez; }
    } catch { /* not a connector's */ }
  }
}

function readPinTags(tags: [number, string][], refOf: Map<Element, string>, doc: Doc): void {
  if (!tags.length) return;
  const atomOf = new Map<string, number>();
  for (const [el, ref] of refOf) if (ref[0] === 'a') atomOf.set(el.getAttribute('id') ?? '', Number(ref.slice(1)));
  for (const [id, json] of tags) {
    const r = doc.arrows.get(id);
    if (!r) continue;
    try {
      const v = JSON.parse(json) as Record<'tail' | 'head', { on: Pin['on']; ref: string[]; at: [number, number]; hand: number; len?: number; dir?: [number, number]; turn?: [number, number]; dir3?: unknown; right3?: unknown } | undefined>;
      const pin: Arrow['pin'] = {};
      for (const end of ['tail', 'head'] as const) {
        const p = v[end];
        if (!p || !Array.isArray(p.ref) || !Array.isArray(p.at) || !p.at.slice(0, 2).every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
        const ref = p.ref.map((k) => atomOf.get(String(k)));
        if (ref.some((x) => x === undefined) || !['atom', 'bond', 'gap'].includes(p.on) || ref.length < (p.on === 'atom' ? 1 : 2)) continue;
        pin[end] = { on: p.on, ref: ref as number[], at: { x: p.at[0], y: p.at[1] }, hand: p.hand < 0 ? -1 : 1, was: { ...r[end] }, ...(p.on === 'atom' && typeof p.len === 'number' && p.len > 0 ? { len: p.len } : {}), ...(Array.isArray(p.dir) && p.dir.length === 2 && p.dir.every((n) => typeof n === 'number' && Number.isFinite(n)) ? { dir: { x: p.dir[0], y: p.dir[1] } } : {}), ...(Array.isArray(p.turn) && p.turn.length === 2 && p.turn.every((n) => typeof n === 'number' && Number.isFinite(n)) ? { turn: { x: p.turn[0], y: p.turn[1] } } : {}), ...pinAxes(p) };
      }
      if (pin.tail || pin.head) r.pin = pin;
    } catch { /* not a pin */ }
  }
}

const STEP_ROLES: [string, keyof StepRoles][] = [
  ['ReactionStepReactants', 'reactants'], ['ReactionStepProducts', 'products'],
  ['ReactionStepObjectsAboveArrow', 'above'], ['ReactionStepObjectsBelowArrow', 'below'], ['ReactionStepPlusses', 'plusses'],
];

/**
 * ChemDraw's reaction steps: the roles are kept with each step's arrow. A step names whole
 * structures (fragments), captions, groups of them, and the arrow (or the older copy of it that
 * ChemDraw keeps for old versions).
 */
function readSteps(all: Element[], refs: () => Map<Element, string>, doc: Doc): void {
  if (!all.some((el) => el.nodeName === 'step')) return;
  const refOf = refs();
  const byId = new Map<string, Element>();
  // (fonts are numbered on their own: a font's id can be the same as a drawn object's)
  for (const el of all) { const id = el.getAttribute('id'); if (id && el.nodeName !== 'font' && !byId.has(id)) byId.set(id, el); }
  /** What the elements with these ids are, or hold where they are groups, each once: an id given again, or an element inside two of them, is not walked again (a file of 65 KB took 19 s). */
  const refsOf = (els: Iterable<Element | undefined>): string[] => {
    const out = new Set<string>(), seen = new Set<Element>();
    const add = (el: Element | undefined): void => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      const own = refOf.get(el);
      if (own) { out.add(own); return; }
      // (a lone label read as text, readFragment's asText: the step may name its node)
      if (el.nodeName === 'n') { for (const t of kids(el)) if (t.nodeName === 't' && refOf.has(t)) add(t); return; }
      if (el.nodeName === 'fragment') {
        const n = kids(el).find((k) => k.nodeName === 'n' && refOf.has(k));
        if (n) add(n);
        for (const k of kids(el)) if (k.nodeName === 'n' && !refOf.has(k)) add(k);
        return;
      }
      if (el.nodeName === 'group') for (const k of kids(el)) add(k);
    };
    for (const el of els) add(el);
    return [...out];
  };
  const idsIn = (text: string | null | undefined): string[] => [...new Set((text ?? '').split(/\s+/).filter(Boolean))];
  /** The roles of steps that name more than one arrow, for the arrows after the first (below). */
  const shared: { arrows: Arrow[]; roles: StepRoles }[] = [];
  for (const st of all) {
    if (st.nodeName !== 'step') continue;
    const named = idsIn(st.getAttribute('ReactionStepArrows'));
    const arrows = refsOf(named.map((id) => {
      const el = byId.get(id), newer = el?.getAttribute('SupersededBy');
      return el && !refOf.has(el) && newer ? byId.get(newer) : el;
    }));
    // (a step can name more than one arrow: each has its roles, up to the most writeSteps looks at)
    const own = arrows.map((a) => (a[0] === 'r' ? doc.arrows.get(Number(a.slice(1))) : undefined)).filter((r): r is Arrow => !!r && !r.step).slice(0, MAX_STEP_ARROWS);
    if (!own.length) continue;
    const roles: StepRoles = { reactants: [], products: [], above: [], below: [] };
    // (a group that holds the step's own arrow is the scheme round it, not one of its roles: ChemDraw
    // keeps steps that later grouping and edits have left behind; and an arrow is never a role)
    const round = new Set<Element>();
    for (const id of named) {
      const e = byId.get(id), n = e?.getAttribute('SupersededBy');
      for (const x of [e, n ? byId.get(n) : undefined]) for (let up = x?.parentElement; up && up.nodeName === 'group' && !round.has(up); up = up.parentElement) round.add(up);
    }
    for (const [attr, key] of STEP_ROLES) {
      const list = refsOf(idsIn(st.getAttribute(attr)).map((id) => byId.get(id)).filter((el) => !el || !round.has(el))).filter((x) => x[0] !== 'r');
      if (list.length || key !== 'plusses') (roles[key] as string[]) = list;
    }
    // a cycle's step names, written inside it (ChemDraw counts them as below the arrow)
    const tag = kids(st).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === INSIDE_TAG)?.getAttribute('Value');
    const inside = refsOf(idsIn(tag).map((id) => byId.get(id)));
    if (inside.length) {
      const held = new Set(inside);
      roles.inside = inside;
      roles.below = roles.below.filter((x) => !held.has(x));
    }
    // roles chosen by hand (G1-15) and per-step cycle reagent-arrow override
    const chosen = kids(st).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === STEP_TAG)?.getAttribute('Value');
    try {
      if (chosen) {
        const parsed = JSON.parse(chosen);
        if (parsed && typeof parsed === 'object') {
          if (parsed.manual === true) roles.manual = true;
          if (typeof parsed.reagentArrows === 'boolean') roles.reagentArrows = parsed.reagentArrows;
        }
      }
    } catch { /* not ours to read */ }
    own[0].step = roles;
    if (own.length > 1) shared.push({ arrows: own.slice(1), roles });
  }
  // (not an arrow with a step of its own, later in the file)
  for (const { arrows, roles } of shared) for (const r of arrows) if (!r.step) r.step = structuredClone(roles);
  // ChemDraw's atom-atom map (pairs of a reactant atom and its product atom): the atoms of each
  // pair get one number, kept along a chain of steps in whatever order the steps come. A chain with
  // a map number of ours takes it, the reactant side's where its atoms have different ones (the
  // file pairs them, so they are one atom); atoms in no pair keep theirs.
  const parent = new Map<number, number>();
  const asProduct = new Set<number>();
  const top = (a: number): number => { let p = parent.get(a) ?? a; while (p !== (parent.get(p) ?? p)) p = parent.get(p)!; parent.set(a, p); return p; };
  const atomOf = (id: string) => { const e = byId.get(id), ref = e && refOf.get(e); return ref?.[0] === 'a' ? Number(ref.slice(1)) : null; };
  for (const st of all) {
    if (st.nodeName !== 'step') continue;
    // (the whole map, else the manual and automatic maps each in pairs of their own)
    const whole = st.getAttribute('ReactionStepAtomMap');
    const lists = whole !== null ? [whole] : [st.getAttribute('ReactionStepAtomMapManual') ?? '', st.getAttribute('ReactionStepAtomMapAuto') ?? ''];
    for (const list of lists) {
      const x = list.trim().split(/\s+/).filter(Boolean);
      for (let i = 0; i + 1 < x.length; i += 2) {
        const ra = atomOf(x[i]), pa = atomOf(x[i + 1]);
        if (ra === null || pa === null || !doc.atoms.has(ra) || !doc.atoms.has(pa)) continue;
        parent.set(top(ra), top(pa));
        asProduct.add(pa);
      }
    }
  }
  if (!parent.size) return;
  const groups = new Map<number, number[]>();
  for (const a of parent.keys()) { const t = top(a); const g = groups.get(t); if (g) g.push(a); else groups.set(t, [a]); }
  const taken = new Set([...doc.atoms.values()].map((a) => a.mapNo).filter((n): n is number => !!n));
  let next = 1;
  for (const g of groups.values()) {
    const atoms = g.map((id) => doc.atoms.get(id)!);
    const n = (atoms.find((a) => a.mapNo && !asProduct.has(a.id)) ?? atoms.find((a) => a.mapNo))?.mapNo
      ?? (() => { while (taken.has(next)) next++; taken.add(next); return next; })();
    for (const a of atoms) {
      // (a number the file gives the atom is its own, also when it equals the one its map gets here)
      if (!a.mapNo && a.atomNumber === String(n)) a.ownNumber = true;
      a.mapNo = n;
    }
  }
}

/**
 * Insert line breaks into styled runs at the given UTF-8 byte offsets: ChemDraw's LineStarts, whose
 * last entry is the length of the whole text (CDXML spec, LineStarts), which is what tells offsets
 * counted in characters (older ChemDraw) from bytes.
 */
export function applyLineEnds(runs: TextRun[], ends: number[]): void {
  const chars: { ch: string; run: number }[] = [];
  runs.forEach((r, k) => { for (const ch of r.text) chars.push({ ch, run: k }); });
  const starts = lineStartsIn(chars.map((c) => c.ch), ends);
  if (!starts) return;
  const hasNewlines = chars.some((c) => c.ch === '\n');
  const word = /[\p{L}\p{N}]/u;
  // (never split a word or number where the text already breaks its own lines)
  const breaks = starts.filter((i) => !(hasNewlines && word.test(chars[i - 1].ch) && word.test(chars[i].ch)));
  for (let k = breaks.length - 1; k >= 0; k--) {
    const i = breaks[k];
    const prev = chars[i - 1];
    if (prev.ch === '\n') continue;
    if (prev.ch === ' ') prev.ch = '\n';
    else chars.splice(i, 0, { ch: '\n', run: prev.run });
  }
  runs.forEach((r) => (r.text = ''));
  for (const c of chars) runs[c.run].text += c.ch;
}

/** Is `text` just the element symbol with its hydrogens, in either order (N, NH, HN, H3C)? */
export function isAutoLabel(z: number, text: string, h: number): boolean {
  const sym = SYMBOLS[z];
  if (!sym) return false;
  const hs = h === 0 ? '' : h === 1 ? 'H' : `H${h}`;
  return text === sym + hs || text === hs + sym || (h === 0 && text === sym);
}

/** Our own clipboard attributes for pictures (any format, and cropping), which ChemDraw doesn't have. */
/** The tag that marks a bond as part of an aromatic ring drawn with a circle (ours; ChemDraw has none). */
/** An older way this program marked ring circles; removed from bonds when saving (the circle itself is what counts). */
export const CIRCLE_TAG = 'ci-aromatic-circle';
/** The tag that keeps a filled shape's fill style and outline colour (ChemDraw has one colour). */
export const FILL_TAG = 'Chem Illustrator fill';
/** A frame's gap and whether it follows what it surrounds (editor/frames.ts). */
export const FRAME_TAG = 'Chem Illustrator frame';
/** The data a frame keeps for the drawing round which it sits, drawn again by the matching Edit command. */
export const FRAME_DATA = ['plate', 'energy', 'newman', 'torsion', 'diagram', 'smart'] as const;

/**
 * The keys of a frame's data that hold a text it draws (see takeFrameTexts): a lane's or a
 * level's label, a path's or a species' name, a plate's note, a diagram's outline, a level of
 * theory, an MO diagram's titles, an energy diagram's axis titles. Every other field is a setting
 * ("solid", "tlc", an MO level's column "left"), which is never changed for a text that happens
 * to equal it (review F1-R11, F1b-R14).
 */
const FRAME_TEXT_KEYS = new Set(['label', 'name', 'note', 'text', 'theory', 'titles', 'xTitle', 'yTitle']);

/**
 * The texts a frame's drawing shows, in a fixed order: its captions, then the texts inside its
 * shapes (a diagram's boxes; review F1b-R08), each by id. Written into the file, and compared
 * with the file's texts on opening.
 */
export function frameTexts(doc: Doc, s: Shape): string[] {
  const f = s.frame;
  if (!f) return [];
  const caps = [...f.captions].sort((a, b) => a - b).map((id) => doc.captions.get(id)?.runs.map((r) => r.text).join('')).filter((t): t is string => t !== undefined);
  const inShapes = [...f.shapes].sort((a, b) => a - b).map((id) => doc.shapes.get(id)?.text?.runs.map((r) => r.text).join('')).filter((t): t is string => t !== undefined);
  return [...caps, ...inShapes];
}

/** A text without this program's sub- and superscript marks (σ_{1s} is shown as σ1s). */
const shown = (t: string) => t.replace(/[_^]\{([^}]*)\}/g, '$1');
/**
 * A marked-up text (σ_{2s}) whose shown form `from` (σ2s) became `to` in ChemDraw (σ2p): just the
 * changed letters are replaced, inside the marks they were in (σ_{2p}), so the sub- and
 * superscripts stay.
 */
export function remark(v: string, from: string, to: string): string {
  // where each shown letter is in the marked-up text
  const at: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (/[_^]/.test(v[i]) && v[i + 1] === '{') { i++; continue; }
    if (v[i] === '}') continue;
    at.push(i);
  }
  if (at.length !== from.length) return to;
  let p = 0;
  while (p < from.length && p < to.length && from[p] === to[p]) p++;
  let q = 0;
  while (q < from.length - p && q < to.length - p && from[from.length - 1 - q] === to[to.length - 1 - q]) q++;
  const mid = to.slice(p, to.length - q);
  // the changed letters, or (when letters were only added) the place after the letter before them
  let start = p < from.length - q ? at[p] : p > 0 ? at[p - 1] + 1 : 0;
  // (letters added after a sub- or superscript go after it: Li₂ → Li₂+ is Li_{2}+)
  if (p >= from.length - q) while (v[start] === '}') start++;
  let end = p < from.length - q ? at[from.length - q - 1] + 1 : start;
  // a change that runs into or out of a mark takes the whole mark, so no brace is left behind
  // (σ_{2s} edited to π2p is π2p, not π2p}; H_{2}O edited to CO is CO, not C}O)
  // (the letters taken in by widening are kept, unmarked, around the change: H_{23} edited to C3 is C3)
  // (a mark closed in the change is widened first, then one left open: a change from one mark into
  // the next, H_{2}SO_{4} edited to HNO3, closes one and opens another, and takes both)
  let before = '', after = '';
  for (let d = depthIn(v, start, end); d.closed || d.open; d = depthIn(v, start, end)) {
    if (d.closed) { const opener = Math.max(v.lastIndexOf('_{', start), v.lastIndexOf('^{', start)); if (opener < 0) break; before = shownOf(v.slice(opener, start)) + before; start = opener; }
    else { const close = v.indexOf('}', end); if (close < 0) break; after += shownOf(v.slice(end, close + 1)); end = close + 1; }
  }
  return v.slice(0, start) + before + mid + after + v.slice(end);
}

/** The letters a stretch of marked-up text shows (without _{, ^{ and }). */
function shownOf(t: string): string {
  return t.replace(/[_^]\{/g, '').replace(/\}/g, '');
}

/** In v from `a` to `b`: whether a mark opened before `a` is closed there, and whether one opened there is left open. */
function depthIn(v: string, a: number, b: number): { closed: boolean; open: boolean } {
  let d = 0, least = 0;
  for (let i = a; i < b; i++) { if (v[i] === '{' && /[_^]/.test(v[i - 1] ?? '')) d++; else if (v[i] === '}') least = Math.min(least, --d); }
  return { closed: least < 0, open: d > least };
}
/** A number as a caption shows it (minus signs as hyphens), for matching an energy typed over in ChemDraw. */
// (digits with a sign and decimal point only: not 0x10 or 1e3, which Number() would read; review F1c-R09)
const asNumber = (t: string): number | null => { const u = t.trim().replace(/[−–]/g, '-'); return /^[+-]?\d+(?:\.\d+)?$/.test(u) ? Number(u) : null; };

/**
 * A frame's drawing whose texts were changed in ChemDraw (G1-13): `was` the texts as written,
 * frameTexts as they are now. Each changed text is taken into the frame's data wherever the data
 * held the old one, so the next Edit command draws it as ChemDraw shows it: a text field (a lane
 * label, a species name, a line of a diagram's outline, an MO label with its sub- and
 * superscripts), or an energy typed over as a number. Several texts can change at once, paired by
 * their places. Returns true when the data now matches ChemDraw's texts (or nothing changed),
 * false when the changes can't be matched one to one (a text added or removed, an old text
 * written twice, texts that turn into each other, or a text the data doesn't hold): the data is
 * then left untouched (see markEditedOutside).
 */
export function takeFrameTexts(doc: Doc, s: Shape, was: string[]): boolean {
  const now = frameTexts(doc, s);
  const left = [...now];
  const removed: string[] = [];
  for (const t of was) { const i = left.indexOf(t); if (i >= 0) left.splice(i, 1); else removed.push(t); }
  // the same texts in other places (Left and Right swapped round): not something the settings can
  // follow, so the frame is marked rather than drawn the old way round (review F1c-R09)
  // (a text added in ChemDraw, with every old one still there, doesn't match either; review F546)
  if (!removed.length) return was.length === now.length && was.every((t, i) => t === now[i]);
  const sorted = (v: string[]) => JSON.stringify([...v].sort());
  let pairs: [string, string][];
  if (removed.length === 1 && left.length === 1) pairs = [[removed[0], left[0]]];
  else if (was.length === now.length) {
    pairs = was.flatMap((t, i): [string, string][] => (t === now[i] ? [] : [[t, now[i]]]));
    // the changed places must be just the texts that went and the ones that came
    if (sorted(pairs.map((p) => p[0])) !== sorted(removed) || sorted(pairs.map((p) => p[1])) !== sorted(left)) return false;
  } else return false;
  const olds = new Set(pairs.map((p) => p[0]));
  if (olds.size !== pairs.length || pairs.some(([from]) => was.filter((t) => t === from).length !== 1) || pairs.some(([, to]) => olds.has(to))) return false;
  const to = new Map(pairs);
  const hits = new Set<string>();
  // energies shown with the diagram's decimal places
  const digits = s.energy?.digits ?? 1;
  // only in the fields that hold texts (FRAME_TEXT_KEYS): a setting that happens to equal the old
  // text (a lane look "solid", a kind "tlc") is left alone; a diagram's outline takes it line by line
  const swap = (v: unknown, key = ''): unknown => {
    if (typeof v === 'number' && key === 'g' && s.energy) {
      for (const [from, t] of to) {
        const a = asNumber(from), b = asNumber(t);
        if (a !== null && b !== null && Math.abs(v - a) < 0.5 * 10 ** -digits && v.toFixed(digits) === a.toFixed(digits)) { hits.add(from); return b; }
      }
      return v;
    }
    if (typeof v === 'string' && !FRAME_TEXT_KEYS.has(key)) return v;
    if (typeof v === 'string' && to.has(v)) { hits.add(v); return to.get(v); }
    if (typeof v === 'string' && v !== shown(v) && to.has(shown(v))) { hits.add(shown(v)); return remark(v, shown(v), to.get(shown(v))!); }
    if (typeof v === 'string' && v.includes('\n')) {
      const lines = v.split('\n').map((l) => { const m = /^(\s*)([^]*)/.exec(l)!; const k = to.has(m[2]) ? m[2] : to.has(shown(m[2])) ? shown(m[2]) : null; if (k === null) return l; hits.add(k); return m[1] + (k === m[2] ? to.get(k) : remark(m[2], k, to.get(k)!)); });
      return lines.join('\n');
    }
    // (a list's items are what its key says: an MO diagram's titles are texts, its levels hold them)
    if (Array.isArray(v)) return v.map((x) => swap(x, key));
    // (nor is the level of theory of one species' own file, which is not drawn: only the diagram's is)
    // (an MO level whose text was erased draws nothing in the file: its name is not one of the texts)
    if (v && typeof v === 'object' && (v as { noText?: unknown }).noText === true) return v;
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'theory' && v !== s.energy ? x : swap(x, k)]));
    return v;
  };
  const patch: Partial<Shape> = {};
  for (const k of FRAME_DATA) if (s[k]) (patch as Record<string, unknown>)[k] = swap(s[k]);
  // (a level of theory typed over is no longer the one an import filled in: the next import leaves it)
  if (patch.energy && patch.energy.theory !== s.energy?.theory) delete patch.energy.theoryAuto;
  // an MO diagram's molecular orbitals name the atomic orbitals they come from (`from`): renamed with them
  const mo = patch.plate?.mo;
  if (mo && s.plate?.mo) {
    // (each renamed level goes through withLevel, which keeps a hidden level of the old name, and what the
    // molecular orbitals made from it name, as they were)
    let via = s.plate.mo;
    mo.levels.forEach((l, i) => { if (via.levels[i] && l.label !== via.levels[i].label) via = withLevel(via, i, { label: l.label }); });
    // (what an orbital is made from is via's, its side too: an orbital of one of each side whose two sides now share one
    // name is made from that name alone, with no side, so its fromSide 'each' goes as well)
    const made = (l: MoLevel, i: number): MoLevel => {
      const v = via.levels[i];
      if (l.from === undefined || v?.from === undefined) return l;
      const { fromSide: _side, ...rest } = l;
      return { ...rest, from: v.from, ...(v.fromSide ? { fromSide: v.fromSide } : {}) };
    };
    if (via !== s.plate.mo) patch.plate = { ...patch.plate!, mo: { ...mo, levels: mo.levels.map(made) } };
  }
  // every changed text must be one the data holds, or none is taken
  if (hits.size !== pairs.length) return false;
  doc.updateShape(s.id, patch);
  return true;
}

/** What each kind of frame data draws, with its article, for the note. */
const FRAME_NAMES: Record<(typeof FRAME_DATA)[number], string> = { plate: 'a plate', energy: 'an energy diagram', newman: 'a Newman projection', torsion: 'a torsion chart', diagram: 'a diagram', smart: 'a diagram' };
const PLATE_NAMES: Record<string, string> = { tlc: 'a TLC plate', gel: 'a gel', mo: 'an MO diagram', crystal: 'a crystal structure' };

/** A frame drawing's name with its article ("an energy diagram", "a TLC plate"). */
export function frameName(s: Shape): string {
  const k = FRAME_DATA.find((key) => s[key]);
  return k === 'plate' ? PLATE_NAMES[s.plate?.kind ?? ''] ?? 'a plate' : k ? FRAME_NAMES[k] : 'a drawing';
}

/**
 * A frame's drawing whose texts were changed in ChemDraw in a way its data can't follow (G1-13,
 * review F1b-R07): both are kept. ChemDraw's drawing stays as it is until an edit draws it again
 * from the data, in that edit's undo step (review F1d-R01; see design/frame-redrawn.ts). Returns
 * the note for the user.
 */
export function markEditedOutside(doc: Doc, s: Shape): string {
  doc.updateShape(s.id, { editedOutside: true });
  const name = frameName(s);
  return `The texts of ${name} were changed in another program in a way its settings can't follow. It is shown as that program left it. An edit that redraws it from its settings replaces those changes; Undo brings them back.`;
}
/** A part of an orbital drawn here that ChemDraw keeps as an oval (an s orbital, a dz²'s ring): how the orbital was asked for (Shape.orb as JSON). */
export const ORBITAL_TAG = 'Chem Illustrator orbital';

/** An orbital part's tag read back, or undefined when it isn't one. */
export function orbitalTag(json: string | null | undefined): OrbitalTag | undefined {
  try { return soundOrbitalTag(JSON.parse(json ?? '')); } catch { return undefined; }
}

export { soundOrbitalTag };
/** The most arrows of one step its roles are given to when read, and looked at when written (ChemDraw's steps name one, or two). */
export const MAX_STEP_ARROWS = 64;
/** The tag on a reaction step listing the captions written inside a catalytic cycle (its step names). */
export const INSIDE_TAG = 'Chem Illustrator inside';
/** A reaction step's own settings, as JSON: {"manual":true} when its roles were chosen by hand. */
export const STEP_TAG = 'Chem Illustrator step';
/** This program's tags on a reaction step, which files keep on the step's arrow (see lowerOwnTags). */
const STEP_TAGS = [INSIDE_TAG, STEP_TAG];
/** The gradient, pattern and see-through settings kept in a fill tag, checked. */
export function fillExtras(v: Partial<Shape>): Partial<Shape> {
  const out: Partial<Shape> = {};
  const hex = (c: unknown) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : undefined);
  if (hex(v.fill2)) out.fill2 = hex(v.fill2);
  if (typeof v.gradAngle === 'number' && isFinite(v.gradAngle)) out.gradAngle = v.gradAngle;
  if (v.gradRadial === true) out.gradRadial = true;
  if (typeof v.shadeSteps === 'number' && Number.isInteger(v.shadeSteps) && v.shadeSteps >= 2 && v.shadeSteps <= 32) out.shadeSteps = v.shadeSteps;
  const patterns = ['hatch', 'backhatch', 'crosshatch', 'horizontal', 'vertical', 'grid', 'dots', 'dense-dots'];
  if (typeof v.pattern === 'string' && patterns.includes(v.pattern)) out.pattern = v.pattern;
  if (hex(v.patternColor)) out.patternColor = hex(v.patternColor);
  if (typeof v.patternSize === 'number' && v.patternSize >= 0.1 && v.patternSize < 100) out.patternSize = v.patternSize;
  if (v.patternClear === true) out.patternClear = true;
  if (typeof v.transparency === 'number' && v.transparency > 0 && v.transparency <= 1) out.transparency = v.transparency;
  if (typeof v.patternTransparency === 'number' && v.patternTransparency > 0 && v.patternTransparency <= 1) out.patternTransparency = v.patternTransparency;
  return out;
}

/** A highlight behind an atom or bond: its colour (ChemDraw has no highlights, so it shows nothing). */
export const HIGHLIGHT_TAG = 'Chem Illustrator highlight';
/** A hapto bond drawn as a line to each of its atoms rather than to their middle. */
export const SPOKES_TAG = 'Chem Illustrator spokes';
/** A bond to a group that a chair or boat placed with no face given: a ring S=O's =O, or a vinyl, acyl or carboxyl group's single bond (Bond.faceGuessed). */
export const FACE_GUESSED_TAG = 'Chem Illustrator face guessed';
/** A wavy bond a chair or boat drew for a group of no given face (Bond.shapeWavy). */
export const SHAPE_WAVY_TAG = 'Chem Illustrator shape wavy';
/** How a highlight is drawn (its shape, size, shadow…), when not the usual look. */
export const HIGHLIGHT_LOOK_TAG = 'Chem Illustrator highlight look';
/** The tag that keeps a contracted label's group (SMILES), so its chemistry comes back with the file. */
export const GROUP_TAG = 'Chem Illustrator group';
/**
 * The way a label runs and its text as written here, "left H2C(HO)HC" for CH(OH)CH2: on one with brackets or styled characters, which an earlier version
 * wrote as typed (insideSays), and on a centered one, whose justification doesn't say. No longer true of one whose text is another.
 */
export const TURNED_TAG = 'Chem Illustrator label direction';
/** On a bond: the end of its label's text it is at (Bond.beginEnd), "B 90 L:CONH" for the one at its B that goes 90 degrees from it, a line for each, where the page doesn't tell for sure (endForFile). */
export const ENDS_TAG = 'Chem Illustrator label ends';
/** On the page: its page grid's fixed edges, and whether it grows (page-grid.ts). */
export const PAGE_TAG = 'Chem Illustrator page grid';
/** The drawing's guides (crosshairs, lines, grid, ticks), as JSON on the page: only this program reads it. */
export const GUIDES_TAG = 'Chem Illustrator guides';
/** On the page when objects have an order of their own (Format > Order): their places are then read from ChemDraw's Z. */
export const STACK_TAG = 'Chem Illustrator order';
/** The drawing style's text above and below arrows (size, font), as JSON on the page: ChemDraw has no setting for it. */
export const ARROW_TEXT_TAG = 'Chem Illustrator arrows';
/** The drawing's map-number box look and its own box format, as JSON on the page (ChemDraw draws its own gray boxes). */
export const MAP_LOOK_TAG = 'Chem Illustrator map numbers';
/** The file's own answers when a structure is pasted (PasteAnswers), as JSON on the page: only this program reads it. */
export const ANSWERS_TAG = 'Chem Illustrator paste answers';
/** The types of warnings turned off for the file (DocStyle.warningsOff), as JSON on the page: only this program reads it. */
export const WARNINGS_OFF_TAG = 'Chem Illustrator warnings off';
/** The slips in the file's text that are ignored (DocStyle.textIgnored), as JSON on the page: only this program reads it. */
export const TEXT_IGNORED_TAG = 'Chem Illustrator ignored text';
/** On an atom, bond or text box: which of its warnings are ignored (warnings/control.ts, ignoredTag). */
export const IGNORED_TAG = 'ci-ignored';
/** On a MultiAttachment node: its π-system drawn in Kekulé form rather than delocalized (only this program reads it). */
export const KEKULE_TAG = 'Chem Illustrator Kekule';
/** A variable attachment's ring, whose middle it sits at: {ring: node ids, seen: {attachments: the Attachments written beside it}}. */
export const RING_TAG = 'Chem Illustrator ring';
/** A bond's look that ChemDraw 25 drops (hydrogen, ionic and wavy wedge bonds, second-line styles): {display?, line2?}. */
export const BOND_LOOK_TAG = 'Chem Illustrator bond look';
/** The tag on turned text: degrees clockwise about the start of its first line (ChemDraw shows it level). */
export const TURN_TAG = 'Chem Illustrator turn';
/** On turned centered or right-aligned text: p is its middle or right end along the text, as ChemDraw has it (older files of ours have it along the page). */
export const FROM_P_TAG = 'Chem Illustrator turned from p';
/** The tag on the group that draws a design shape in ChemDraw: the shape as it is here. */
export const GEO_TAG = 'Chem Illustrator shape';
/**
 * Written in a torsional energy chart's GEO_TAG by versions that call it a chart: such a file's name
 * is the one chosen (an older file's "Torsional energy diagram" is renamed as it is read).
 */
export const TORSION_NAMED = 'torsionNamed';

/** Two colours further apart than ChemDraw's rounding of a colour table can make them. */
function colorsFar(a: string, b: string): boolean {
  const ch = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const x = ch(a), y = ch(b);
  return x.some((v, i) => !(Math.abs(v - y[i]) <= 8));
}

/** A curve arrow's look from our tag, only where it is one the arrow can have. */
function lookOk(k: 'headStyle' | 'tailStyle' | 'headType' | 'line' | 'headLength' | 'headWidth' | 'shaftSpacing' | 'hashSpacing' | 'boldWidth', v: unknown): boolean {
  if (k === 'headStyle' || k === 'tailStyle') return v === 'none' || v === 'full' || v === 'halfLeft' || v === 'halfRight';
  if (k === 'headType') return v === 'solid' || v === 'hollow' || v === 'angle';
  if (k === 'line') return v === 'solid' || v === 'dashed' || v === 'bold' || v === 'wavy';
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

const GEO_KINDS: Record<string, 'string' | 'number' | 'boolean'> = {
  kind: 'string', geo: 'string', color: 'string', fillColor: 'string', fill: 'string',
  x1: 'number', y1: 'number', x2: 'number', y2: 'number', z: 'number', rot: 'number', lineWidth: 'number', stack: 'number',
  filled: 'boolean', dashed: 'boolean', bold: 'boolean', dotted: 'boolean', flipH: 'boolean', flipV: 'boolean',
};

/** A design shape from our tag, without what a shape can't hold (one bad value would stop the drawing saving). */
function geoFromTag(saved: Partial<Shape> & Record<string, unknown>): (Partial<Shape> & Record<string, unknown>) | null {
  if (typeof saved !== 'object' || Array.isArray(saved)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, read] of Object.entries(saved)) {
    // (nor its group: the group elements round it say that, and one ungrouped in ChemDraw has none)
    if (k === 'id' || k === 'grp' || k === 'grpPath') continue;
    // (what an energy diagram's pathways are measured from is left out when it isn't sound, and the diagram kept)
    const v = k === 'energy' ? soundEnergyZeros(read) : read;
    if (k === 'smart') {
      const smart = cleanSmart(v);
      if (smart) out.smart = smart;
      continue;
    }
    // (an orbital's lobe: its tag as an orbital part's is read, its number held to a file's ids)
    if (k === 'orb') {
      const orb = soundOrbitalTag(v);
      if (orb) out.orb = orb;
      continue;
    }
    const want = GEO_KINDS[k];
    if (want && (typeof v !== want || (want === 'number' && !Number.isFinite(v as number)))) continue;
    if (!soundShapeField(k, v)) continue;
    if (k === 'poly' && !(Array.isArray(v) && v.every((p) => p && typeof p.x === 'number' && typeof p.y === 'number'))) continue;
    out[k] = v;
  }
  // a d-orbital splitting diagram's choices made sound (a label that isn't text would stop it drawing)
  if (out.plate) out.plate = soundPlateDSplit(out.plate);
  return out as Partial<Shape> & Record<string, unknown>;
}
/** A reaction arrow's animation settings (MorphStep as JSON, atoms by the file's node ids). */
export const MORPH_TAG = 'Chem Illustrator animation';
/** The same for a step across an equivalency sign, on one atom of the structure after it (Atom.turnMorph). */
export const TURN_MORPH_TAG = 'Chem Illustrator turn animation';
/** An atom that is part of its structure's focal point (Atom.focal), value "yes". */
export const FOCAL_TAG = 'Chem Illustrator focal point';
/** On an atom or bond of a drawn resonance hybrid: its charge, or its order, in the best resonance structure (chem/hybrid.ts). */
export const HYBRID_TAG = 'Chem Illustrator hybrid';
/** A metal's electron count as set by hand (Atom.ecount, as JSON). */
export const ECOUNT_TAG = 'Chem Illustrator electron count';

/** Atom.ecount read back from its tag: only what is sound (sanitizeEcount: whole numbers in range, type codes that read); null when nothing is. */
export function readEcount(text: string | null | undefined): import('../model').ElectronCountSettings | null {
  if (!text) return null;
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  return sanitizeEcount(v);
}
/** An atom's atom-atom map number across a reaction (Atom.mapNo). */
export const MAP_TAG = 'Chem Illustrator map';
/** The atom's own number beside its map number (Atom.ownNumber): `shown`, or `hidden ` and the number the map's was written over. */
export const OWN_NUMBER_TAG = 'Chem Illustrator own number';
/** Auto-Animate Steps: the piece a thing moves with in the slide show (Atom.piece, Caption.piece and so on). */
export const PIECE_TAG = 'Chem Illustrator piece';
/** Brackets drawn as a pair with the bracket tool: the number both halves share (Shape.bracketPair). */
export const BRACKET_PAIR_TAG = 'Chem Illustrator bracket pair';
/** An electron-pushing arrow's pins (what its ends are stuck to: Pin as JSON without `was`, atoms by node id). */
export const PIN_TAG = 'Chem Illustrator pin';
/** A connector's glue and bends, as JSON: {from, to: {shape: element id, port}, elbow, seen: {tail, head}}. */
export const GLUE_TAG = 'Chem Illustrator connector';
/** An S-shaped arrow saved as a ChemDraw curve: its heads as they are here (JSON). */
export const CURVE_ARROW_TAG = 'Chem Illustrator arrow';
/** Was this file made by this program (under its name now, or its earlier one)? */
export const isOwnFile = (root: Element): boolean => ['Chemweave', 'Chem Illustrator'].includes(root.getAttribute('CreationProgram') ?? '');
/** Marks a dashed arrow or outline drawn here in a file from another program: this program's dashes, not the drawing's HashSpacing. */
export const DASH_TAG = 'Chem Illustrator dash';
/** An arrow's own settings for its text (Arrow.textLook): how each side lines up, and its text guides. */
export const ARROW_LOOK_TAG = 'Chem Illustrator arrow text';

/** An arrow's own text settings from its tag, keeping only what makes sense. */
export function arrowLookFrom(e: Element): ArrowTextLook | undefined {
  const v = kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ARROW_LOOK_TAG)?.getAttribute('Value');
  if (!v) return undefined;
  try {
    const raw = JSON.parse(v) as { align?: Record<string, unknown>; guides?: unknown; kind?: unknown };
    const out: ArrowTextLook = {};
    const align: NonNullable<ArrowTextLook['align']> = {};
    for (const k of ['above', 'below', 'results'] as const) { const a = raw.align?.[k]; if (a === 'left' || a === 'center' || a === 'right') align[k] = a; }
    if (Object.keys(align).length) out.align = align;
    if (typeof raw.guides === 'boolean') out.guides = raw.guides;
    return Object.keys(out).length ? out : undefined;
  } catch { return undefined; }
}

/** An arrow's kind chosen by hand (Arrow.kind), saved in the same tag as its text settings. */
export function arrowKindFrom(e: Element): ArrowKind | undefined {
  const v = kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === ARROW_LOOK_TAG)?.getAttribute('Value');
  if (!v) return undefined;
  try {
    const k = (JSON.parse(v) as { kind?: unknown }).kind;
    return k === 'reaction' || k === 'mechanism' || k === 'plain' ? k : undefined;
  } catch { return undefined; }
}

/** A variable attachment's ring from our tag, while its atoms are still the ones written beside it. */
function ringFromTag(n: Element, nodeIds: Map<string, number>): number[] | null {
  const json = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === RING_TAG)?.getAttribute('Value');
  if (!json) return null;
  try {
    const v = JSON.parse(json) as { ring?: unknown; seen?: { attachments?: unknown } };
    if (!Array.isArray(v.ring) || v.seen?.attachments !== n.getAttribute('Attachments')) return null;
    const ring = v.ring.map((id) => nodeIds.get(String(id)));
    return ring.length > 2 && ring.every((id) => id !== undefined) ? ring as number[] : null;
  } catch { return null; }
}

/**
 * A bond's look from our tag: what ChemDraw 25 has no way to keep (it ignores Order hydrogen and
 * ionic, Display WavyWedge and Display2 Bold and Hash, in CDXML and CDX, and draws a plain bond).
 * Written beside the nearest ChemDraw has (Display Dash for hydrogen and ionic, Wavy for the wavy
 * wedge, Display2 Dash for a dashed second line, a plain double or triple bond for the others), and used
 * only while those words stand.
 */
function bondLookOf(json: string | null | undefined): { display?: 'hydrogen' | 'ionic' | 'wavyWedge' | 'solid'; as?: string; line2?: 'dash' | 'bold' | 'hash'; partial?: boolean } {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as { display?: unknown; line2?: unknown; as?: unknown; order?: unknown };
    return {
      ...(v.display === 'solid' && typeof v.as === 'string' && /^(Wedge|WedgedHash)(Begin|End)$/.test(v.as) ? { as: v.as } : {}),
      ...(v.display === 'hydrogen' || v.display === 'ionic' || v.display === 'wavyWedge' || v.display === 'solid' ? { display: v.display } : {}),
      ...(v.order === PARTIAL ? { partial: true } : {}),
      ...(v.line2 === 'dash' || v.line2 === 'bold' || v.line2 === 'hash' ? { line2: v.line2 } : {}),
    };
  } catch { return {}; }
}
/** An older arrow's (a line or arc graphic's) head sizes where it has none, in hundredths of its line width. */
export const OLD_ARROW_SIZES = { HeadSize: '1000', ArrowheadCenterSize: '875', ArrowheadWidth: '250' };
/** The group's box when saved here (ChemDraw rewrites BoundingBox when the group is moved). */
export const GEO_BOX_ATTR = 'ChemIllustratorBox';
/** A tag of this program's own (ChemDraw's own tags, such as "stereo", are left as they are). */
const ownTag = (e: Element) => e.nodeName === 'objecttag' && /^(Chem Illustrator |ci-)/.test(e.getAttribute('Name') ?? '');

/**
 * A tag value as saved: CDX keeps strings in one code page (Windows-1252 here), so a value with
 * anything outside printable ASCII is saved as a JSON string with \uXXXX escapes, which comes
 * through CDX, ChemDraw and any code page unchanged. (So is a value that starts with a quote, so
 * that reading it back is never in doubt.) Plain ASCII values are saved as they are.
 */
export function encodeTagValue(v: string): string {
  if (!/[^\x20-\x7e]/.test(v) && !v.startsWith('"')) return v;
  return JSON.stringify(v).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** Our tags' values as they were (see encodeTagValue); older files' raw values read as they are. */
export function decodeTags(root: Element): void {
  for (const e of descendants(root)) {
    if (!ownTag(e)) continue;
    const v = e.getAttribute('Value');
    if (!v || v.length < 2 || !v.startsWith('"') || !v.endsWith('"')) continue;
    try { const s: unknown = JSON.parse(v); if (typeof s === 'string') e.setAttribute('Value', s); } catch { /* an older raw value */ }
  }
}

/** Saves our tags' values (in place), see encodeTagValue. */
export function encodeTags(root: Element): void {
  for (const e of descendants(root)) {
    const v = ownTag(e) ? e.getAttribute('Value') : null;
    if (v) { const w = encodeTagValue(v); if (w !== v) e.setAttribute('Value', w); }
  }
}

/** This program's tags for the whole page (ChemDraw drops tags kept on the page itself). */
const PAGE_LEVEL_TAGS = (): string[] => [PAGE_TAG, GUIDES_TAG, STACK_TAG, ARROW_TEXT_TAG, MAP_LOOK_TAG, ANSWERS_TAG, WARNINGS_OFF_TAG, TEXT_IGNORED_TAG];

/** An element's own tag of a name. */
const ownTagOf = (e: Element, name: string) => kids(e).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === name) ?? null;

/** Which of an atom's or bond's warnings are ignored: this program's tag, with ChemDraw's IgnoreWarnings. */
const ignoredOf = (e: Element) => readIgnored(ownTagOf(e, IGNORED_TAG)?.getAttribute('Value'), e.getAttribute('IgnoreWarnings') === 'yes');

/** A step's arrow elements: the ones it names, and the arrows that took their place. */
function stepArrows(st: Element, byId: Map<string, Element>): Element[] {
  // (each once, however often the step names it)
  const out = new Set<Element>();
  for (const id of (st.getAttribute('ReactionStepArrows') ?? '').split(/\s+/).filter(Boolean)) {
    const el = byId.get(id);
    if (!el) continue;
    out.add(el);
    const newer = el.getAttribute('SupersededBy');
    const n = newer ? byId.get(newer) : undefined;
    if (n) out.add(n);
  }
  return [...out];
}

const idMap = (root: Element): Map<string, Element> => {
  const m = new Map<string, Element>();
  for (const e of descendants(root)) { const id = e.getAttribute('id'); if (id && e.nodeName !== 'font' && !m.has(id)) m.set(id, e); }
  return m;
};

/**
 * ChemDraw keeps tags on objects (text, graphics, groups, arrows) but drops the ones on the page
 * and on reaction steps. So files keep this program's page tags on the first object on the page,
 * and a step's tag on its arrow (see lowerOwnTags); on opening they go back where they are read
 * from (the page, the step). Older files have them there already.
 */
export function hoistOwnTags(root: Element): void {
  const page = kids(root).find((k) => k.nodeName === 'page');
  if (!page) return;
  const names = PAGE_LEVEL_TAGS();
  // (at any depth: ChemDraw may have grouped the object they were put on, page > group > t > tag;
  // the tags on top-level objects first, where they were put, before any deeper copy that came in
  // with an object pasted from another file)
  // (not inside a table cell, which is a page of its own: a structure pasted into a cell keeps the
  // page tags it came with there, and they never become the drawing's)
  const tags: Element[] = [];
  const look = (e: Element) => {
    for (const k of kids(e)) {
      if (k.nodeName === 'objecttag') { if (e !== page && names.includes(k.getAttribute('Name') ?? '')) tags.push(k); }
      else if (k.nodeName !== 'page') look(k);
    }
  };
  look(page);
  const top = (k: Element) => k.parentNode?.parentNode === page;
  // (the page's own tag names gathered once: a page with thousands of pasted copies stays quick)
  const have = new Set(kids(page).filter((k) => k.nodeName === 'objecttag').map((k) => k.getAttribute('Name') ?? ''));
  for (const k of [...tags.filter(top), ...tags.filter((k) => !top(k))]) {
    const name = k.getAttribute('Name') ?? '';
    k.parentNode?.removeChild(k);
    if (!have.has(name)) { page.appendChild(k); have.add(name); }
  }
  let byId: Map<string, Element> | null = null;
  for (const st of descendants(page)) {
    if (st.nodeName !== 'step') continue;
    byId ??= idMap(root);
    for (const a of stepArrows(st, byId)) for (const name of STEP_TAGS) {
      const tag = ownTagOf(a, name);
      if (!tag) continue;
      a.removeChild(tag);
      if (!ownTagOf(st, name)) st.appendChild(tag);
    }
  }
}

/** Where a file keeps this program's page and step tags (the other way from hoistOwnTags). */
export function lowerOwnTags(root: Element): void {
  const page = kids(root).find((k) => k.nodeName === 'page');
  if (!page) return;
  const names = PAGE_LEVEL_TAGS();
  const tags = kids(page).filter((k) => k.nodeName === 'objecttag' && names.includes(k.getAttribute('Name') ?? ''));
  const ok = (e: Element) => !e.hasAttribute('SupersededBy');
  const carrier = kids(page).find((e) => ['t', 'graphic', 'group', 'curve', 'table', 'arrow', 'embeddedobject'].includes(e.nodeName) && ok(e))
    ?? kids(page).find((e) => e.nodeName === 'fragment');
  if (carrier) for (const t of tags) carrier.appendChild(t);
  let byId: Map<string, Element> | null = null;
  for (const st of descendants(page)) {
    if (st.nodeName !== 'step') continue;
    const tags = STEP_TAGS.map((name) => ownTagOf(st, name)).filter((t): t is Element => !!t);
    if (!tags.length) continue;
    byId ??= idMap(root);
    const arrow = stepArrows(st, byId).find((a) => a.nodeName === 'arrow' || ((a.nodeName === 'graphic' || a.nodeName === 'curve') && ok(a)));
    if (arrow) for (const tag of tags) arrow.appendChild(tag);
  }
}

/** A line drawn dotted here (ChemDraw is given dashes): the attribute of older files. */
export const DOTTED_ATTR = 'ChemIllustratorDotted';
/** A line, box or oval drawn dotted here (ChemDraw is given dashes), value "yes". */
export const DOTTED_TAG = 'Chem Illustrator dotted';
/** Whether a graphic has that tag. */
const taggedDotted = (g: Element): boolean => kids(g).some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === DOTTED_TAG && k.getAttribute('Value') === 'yes');
/** A chart (Insert > Chart on slides): the chart and its data, on the picture standing for it. */
export const CHART_TAG = 'Chem Illustrator chart';
/** An equation (Insert > Equation on slides): its LaTeX, size, colour and font, on the picture standing for it. */
export const MATH_TAG = 'Chem Illustrator equation';
/** A picture's Picture Format settings (brightness, recolouring, background removed, shape…), which ChemDraw doesn't have. */
export const PICTURE_FX_TAG = 'Chem Illustrator picture format';
/**
 * A picture's other settings, as JSON: its frame look, see-through amount, name, hidden, locked
 * and link (audit G1-10), and `seen`, what the picture held as written (see pictureSeen), so a
 * chart, equation or crystal structure is drawn again from its tag only while ChemDraw still holds
 * the picture written for it (G1-14).
 */
export const PICTURE_TAG = 'Chem Illustrator picture';
/** The settings of a picture kept in PICTURE_TAG. */
export const PICTURE_TAG_FIELDS = ['look', 'transparency', 'name', 'hidden', 'locked', 'link', 'crop', 'video', 'flipH', 'flipV'] as const;

/**
 * What a picture element holds: a hash (32-bit FNV-1a of its hex digits, in capitals) of the first
 * picture in it, and that picture's size in pixels. ChemDraw may write a picture's bytes afresh
 * when it saves (a laptop check), so a picture of the same pixel size counts as the same.
 */
export function pictureSeen(el: Element): { hash: string; px?: { w: number; h: number } } | null {
  for (const [name, mime] of [['PNG', 'image/png'], ['JPEG', 'image/jpeg'], ['GIF', 'image/gif'], ['BMP', 'image/bmp'], ['EnhancedMetafile', ''], ['WindowsMetafile', ''], ['CompressedEnhancedMetafile', ''], ['CompressedWindowsMetafile', '']]) {
    const hex = el.getAttribute(name);
    if (!hex) continue;
    let h = 0x811c9dc5;
    for (let i = 0; i < hex.length; i++) { h ^= hex.charCodeAt(i) & ~0x20; h = Math.imul(h, 0x01000193); }
    const hash = (h >>> 0).toString(16).padStart(8, '0');
    if (!mime) return { hash };
    const bytes = new Uint8Array(hex.length >> 1);
    for (let i = 0, j = 0; i < bytes.length; i++, j += 2) bytes[i] = (HEX[hex.charCodeAt(j)] << 4) | HEX[hex.charCodeAt(j + 1)];
    // (as stored, not turned by a photo's Exif orientation: as earlier versions wrote it, and as another program that drops the tag gives it back)
    const px = rasterSize(bytes, mime);
    return px ? { hash, px } : { hash };
  }
  return null;
}

/** A picture's settings from its tag, each only with the type it has here (a damaged or hand-edited file can't put a wrong one on the shape; review F1-R12). */
export function pictureSettings(v: Record<string, unknown>): Partial<Shape> {
  const out: Partial<Shape> = {};
  const n = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const lk = v.look as Record<string, unknown> | undefined;
  if (lk && typeof lk === 'object' && !Array.isArray(lk)) {
    const look: NonNullable<Shape['look']> = {};
    if (n(lk.line) && (lk.line as number) >= 0) look.line = lk.line as number;
    if (typeof lk.lineColor === 'string') look.lineColor = lk.lineColor;
    if (n(lk.round)) look.round = Math.max(0, Math.min(0.5, lk.round as number));
    if (lk.shadow === 'soft' || lk.shadow === 'hard') look.shadow = lk.shadow;
    if (Object.keys(look).length) out.look = look;
  }
  if (n(v.transparency)) out.transparency = Math.max(0, Math.min(1, v.transparency as number));
  if (typeof v.name === 'string') out.name = v.name;
  if (typeof v.hidden === 'boolean') out.hidden = v.hidden;
  if (typeof v.locked === 'boolean') out.locked = v.locked;
  if (typeof v.link === 'string') out.link = v.link;
  if (v.flipH === true) out.flipH = true;
  if (v.flipV === true) out.flipV = true;
  // the parts cut off (fractions of each side), and a video or sound it stands for (Insert ▸ Video)
  const c = v.crop as Record<string, unknown> | undefined;
  const frac = (x: unknown) => n(x) && (x as number) >= 0 && (x as number) < 1;
  if (c && typeof c === 'object' && frac(c.l) && frac(c.t) && frac(c.r) && frac(c.b)) out.crop = { l: c.l as number, t: c.t as number, r: c.r as number, b: c.b as number };
  const m = v.video as Record<string, unknown> | undefined;
  if (m && typeof m === 'object' && typeof m.src === 'string' && m.src.startsWith('data:')) {
    const media: Media = { src: m.src };
    for (const k of ['once', 'audio', 'mute', 'rewind', 'hide', 'across', 'narration', 'full'] as const) if (m[k] === true) media[k] = true;
    for (const k of ['trimStart', 'trimEnd', 'fadeIn', 'fadeOut', 'length'] as const) if (n(m[k]) && (m[k] as number) >= 0) media[k] = m[k] as number;
    if (n(m.vol)) media.vol = Math.max(0, Math.min(1, m.vol as number));
    if (m.start === 'auto' || m.start === 'click') media.start = m.start;
    out.video = media;
  }
  return out;
}

/** Whether a picture still holds what was written for it (no `seen` in older files: trusted). */
export function sameSeen(was: unknown, now: ReturnType<typeof pictureSeen>): boolean {
  const w = was as { hash?: unknown; px?: { w?: unknown; h?: unknown } } | undefined;
  if (!w || typeof w.hash !== 'string') return true;
  if (!now) return false;
  if (w.hash === now.hash) return true;
  return !!w.px && !!now.px && w.px.w === now.px.w && w.px.h === now.px.h;
}
/** Alt text written for a structure (on one of its atoms) or a picture, which ChemDraw doesn't have. */
export const ALT_TAG = 'Chem Illustrator alt text';
/** A picture that is a lab figure (a crystal structure): its data, so it opens in its window again. */
export const PLATE_TAG = 'Chem Illustrator lab figure';
/** A picture's own data (a data URL), kept where no picture ChemDraw shows could be made of it (a TIFF): a gray box is beside it. */
export const KEPT_PICTURE_TAG = 'Chem Illustrator picture data';
/** A picture's data URL, as that tag keeps it: an image, or bytes of a kind that isn't known. */
export const PICTURE_DATA = /^data:(?:image\/|application\/octet-stream[;,])/i;
export const OWN_PICTURE = 'ChemIllustratorPicture';
export const OWN_CROP = 'ChemIllustratorCrop';

/** Each hex digit's value, by character code (anything else 0, as parseInt's NaN became). */
const HEX = (() => {
  const t = new Uint8Array(128);
  for (let i = 0; i < 16; i++) { t['0123456789abcdef'.charCodeAt(i)] = i; t['0123456789ABCDEF'.charCodeAt(i)] = i; }
  return t;
})();

/** The picture in a ChemDraw embedded object, when there is one this program can show or keeps there itself (`kept`, KEPT_PICTURE_TAG). */
function pictureOf(el: Element, budget: UnpackBudget, kept?: string | null): { src: string; px: { w: number; h: number }; crop: Shape['crop'] | null } | null {
  const own = el.getAttribute(OWN_PICTURE) ?? kept;
  const c = pts(el.getAttribute(OWN_CROP));
  const crop = c.length === 4 && c.every(Number.isFinite) ? { l: c[0], t: c[1], r: c[2], b: c[3] } : null;
  if (own && PICTURE_DATA.test(own)) {
    try {
      const { mime, bytes } = fromDataUrl(own);
      return { src: own, px: imageSize(bytes, mime) ?? { w: 100, h: 100 }, crop };
    } catch {
      // (text a browser shows though it isn't written quite right, an SVG with width="100%": the box beside it is no picture of it)
      if (own === kept && !/^[^,]*;\s*base64\s*,/i.test(own)) return { src: own, px: { w: 100, h: 100 }, crop };
      // fall back to the PNG
    }
  }
  const hexBytes = (name: string, compressed = false): Uint8Array | null => {
    const hex = el.getAttribute(name);
    if (!hex || hex.length < 48 || !/^[0-9a-f]+$/i.test(hex.slice(0, 64))) return null;
    if (compressed && budget.left <= 0) {
      budget.over++;
      return null;
    }
    // (by character codes: a big picture is megabytes of hex)
    const bytes = new Uint8Array(hex.length >> 1);
    for (let i = 0, j = 0; i < bytes.length; i++, j += 2) bytes[i] = (HEX[hex.charCodeAt(j)] << 4) | HEX[hex.charCodeAt(j + 1)];
    return bytes;
  };
  const picture = (bytes: Uint8Array, mime: string) => ({ src: dataUrl(bytes, mime), px: imageSize(bytes, mime) ?? { w: 100, h: 100 }, crop });
  // a Windows metafile with lines and text (a chart or spectrum) is sharper than ChemDraw's PNG copy of it
  const unpack = (name: string): Uint8Array | null => {
    const packed = hexBytes(name, true);
    if (!packed) return null;
    // capped: a small compressed attribute can unpack to gigabytes on the UI thread, and many of
    // them together are kept to the file's budget
    return inflateCapped(packed, { budget });
  };
  // Try the enhanced metafile first. After a picture exceeds the shared budget, only look for
  // uncompressed copies of that picture.
  const over = budget.over;
  let wmf: Uint8Array | null = null;
  let emf = hexBytes('EnhancedMetafile') ?? unpack('CompressedEnhancedMetafile');
  if (!emf) {
    wmf = hexBytes('WindowsMetafile') ?? (budget.over === over ? unpack('CompressedWindowsMetafile') : null);
    emf = wmf ? emfInWmf(wmf) : null;
  }
  const drawn = emf ? emfToSvg(emf) : null;
  if (emf && drawn && drawn.vectors > 0) return picture(emf, 'image/x-emf');
  for (const [name, mime] of [['PNG', 'image/png'], ['JPEG', 'image/jpeg'], ['GIF', 'image/gif'], ['BMP', 'image/bmp']]) {
    const bytes = hexBytes(name);
    if (bytes) return picture(bytes, mime);
  }
  if (emf && drawn) return picture(emf, 'image/x-emf');
  // (a Windows metafile that holds a bitmap alone, as RTF's are read, also beside an enhanced one that can't be read, but
  // not unpacked for that;
  // those worked out from several count as unpacked, whether or not they come to a picture: 6 bytes a pixel read, about what it
  // takes while it is worked out, so many such pictures in a file can't hold the window for long)
  wmf ??= hexBytes('WindowsMetafile');
  const dib = wmf && dibInWmf(wmf, Math.min(50e6, budget.left / 6), (pixels) => { budget.left -= pixels * 6; }, () => { budget.over++; }), bmp = dib && bmpOfDib(dib);
  return bmp && picture(bmp.bytes, bmp.type);
}

/**
 * Where a label's text is without its atom's own charge, written at its end or in front ("N+", "O2−",
 * "Fe+2", "Ca++", "+H3N", or typed raised, "SO4²⁻"): the characters from `from` up to `to`. The whole text when it shows no such charge.
 */
export function chargelessSpan(text: string, charge: number | undefined): { from: number; to: number } {
  const span = writtenCharge(text, charge);
  // (the space or the ^ before a charge at the end goes with it, Fe(CN)6 4-, Fe(CN)6^4-, and the 1 of [Fe(CN)6]1−)
  if (span.to < text.length) {
    if (Math.abs(charge!) === 1 && /(?:\]|\s)1$/.test(text.slice(0, span.to))) span.to--;
    while (span.to > span.from + 1 && /[\s^]/.test(text[span.to - 1])) span.to--;
  }
  return span;
}

/** chargelessSpan without the space or ^ before the charge taken out. */
function writtenCharge(text: string, charge: number | undefined): { from: number; to: number } {
  const all = { from: 0, to: text.length };
  if (!charge || !Number.isInteger(charge)) return all;
  // (its sign first or doubled with any of it raised, SO4⁻², [PtCl4]⁻2, SO4⁻⁻)
  const signed = /[⁺⁻](?:\d{1,2}|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})$|[-−–+][⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}$|⁺{2,9}$|⁻{2,9}$/.exec(text)?.[0];
  if (signed) {
    const number = signed.slice(1).normalize('NFKC'), size = /\d/.test(number) ? Number(number) : signed.length;
    return /[+⁺]/.test(signed[0]) === charge > 0 && size === Math.abs(charge) ? { from: 0, to: text.length - signed.length } : all;
  }
  // (its digits, its sign or both raised, SO4²⁻, SO42⁻ or SO4²-: the digit on the line only where the charge is that one)
  const end = /(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[-−–+⁺⁻]|[⁺⁻])$/.exec(text)?.[0];
  if (end) {
    const digits = end.slice(0, -1).normalize('NFKC'), size = Math.abs(charge), body = text.slice(0, -1);
    if (/[+⁺]$/.test(end) !== charge > 0) return all;
    if (digits) return Number(digits) === size ? { from: 0, to: text.length - end.length } : all;
    return size === 1 ? { from: 0, to: body.length } : body.endsWith(String(size)) ? { from: 0, to: body.length - String(size).length } : all;
  }
  const n = Math.abs(charge), signs = charge > 0 ? '+' : '-−–';
  const signAt = (i: number) => i >= 0 && i < text.length && signs.includes(text[i]);
  const num = String(n);
  // the sign as many times as the charge (++), as far as the text goes
  let run = 0;
  while (run < n && signAt(text.length - 1 - run)) run++;
  if (run === n && n > 1) return { from: 0, to: text.length - n };
  if (run) return n === 1 ? { from: 0, to: text.length - 1 } : text.endsWith(num, text.length - 1) ? { from: 0, to: text.length - 1 - num.length } : all;
  if (text.endsWith(num) && signAt(text.length - num.length - 1)) return { from: 0, to: text.length - num.length - 1 };
  let lead = 0;
  while (lead < n && signAt(lead)) lead++;
  if (lead === n) return { from: n, to: text.length };
  if (lead) return text.startsWith(num, 1) ? { from: 1 + num.length, to: text.length } : all;
  if (n > 1 && text.startsWith(num) && signAt(num.length)) return { from: num.length + 1, to: text.length };
  return all;
}

/** A label's text without its atom's own charge as written in it (chargelessSpan), which is drawn from the charge. */
export function withoutCharge(text: string, charge: number | undefined): string {
  const { from, to } = chargelessSpan(text, charge);
  return text.slice(from, to);
}

/**
 * What the reader works out from a label's text element as written (raised digits, marks), for
 * the writer to keep only what differs from it (cdxml-more.ts atomMore). `charge` is the node's.
 */
export function labelLookOfText(t: Element, charge: number | undefined): { supDigits?: boolean; marks?: string } {
  const runs: TextRun[] = kids(t).filter((k) => k.nodeName === 's').map((k) => ({ text: k.textContent ?? '', ...styleFromFace(num(k, 'face', 0)) }));
  const whole = runs.map((r) => r.text).join('');
  return labelLookOf(runs, withoutCharge(whole, charge), chargelessSpan(whole, charge).from);
}

/**
 * How a label from a file raises its characters: R numbers written raised (or, for R1, R12…,
 * written on the line or lowered) and any other characters raised, lowered by hand. `text` is the
 * label without its charge, starting at character `from` of the runs (a charge written in front is before it).
 */
export function labelLookOf(runs: TextRun[], text: string, from = 0): { supDigits?: boolean; marks?: string } {
  const mixed = runs.some((r) => r.formula) && runs.some((r) => !r.formula && !r.sup && !r.sub);
  const out: { supDigits?: boolean; marks?: string } = {};
  const raisedDigits = runs.length > 1 && runs[runs.length - 1].sup && /^\d+$/.test(runs[runs.length - 1].text);
  if (raisedDigits) out.supDigits = true;
  else {
    // a label with R numbers none of which is raised (R1, OR1, CO2R1 written on the line): flat
    // here too, whatever Preferences ▸ R numbers raised says (review F8a-R07)
    const up: boolean[] = [];
    for (const r of runs) for (const _ of r.text) up.push(!!r.sup);
    const rd = rNumberDigits(text);
    if (rd.length && !rd.some((i) => up[i + from])) out.supDigits = false;
  }
  // bold and underline that only some of the label has (all of it is the label's own face)
  const someBold = runs.some((r) => r.bold) && (mixed || !runs.every((r) => r.bold));
  const someUnder = runs.some((r) => r.underline) && !runs.every((r) => r.underline);
  let marks = '';
  runs.forEach((r, k) => {
    for (const _ of r.text) {
      const raisedR = raisedDigits && k === runs.length - 1;
      // (in a label of mixed styles, a run in bold or out of formula style stays as it is: a 28 in bold is no subscript)
      const pos: MarkPos = r.sup && !raisedR ? 'up' : r.sub ? 'down' : mixed && !r.formula && (r.bold || !r.italic) ? 'line' : 'auto';
      const m = writeMark({ pos, italic: !!r.italic, bold: someBold && !!r.bold, underline: someUnder && !!r.underline });
      marks += m;
    }
  });
  const own = marks.slice(from, from + text.length);
  if (/[^.]/.test(from ? own : marks)) out.marks = own;
  return out;
}

/** The attributes that say where an element is, moved with it (as is a curve's CurvePoints): shared with the writer's shift. */
export const POSITION_ATTRS = ['p', 'BoundingBox', 'Head3D', 'Tail3D', 'Center3D', 'MajorAxisEnd3D', 'MinorAxisEnd3D'];

/** Move an element's own points (not its children's) by (dx, dy). */
function movePoints(e: Element, dx: number, dy: number): void {
  for (const name of [...POSITION_ATTRS, 'CurvePoints']) {
    const v = e.getAttribute(name);
    if (v === null) continue;
    const each = name.endsWith('3D') ? [dx, dy, 0] : [dx, dy];
    e.setAttribute(name, pts(v).map((x, i) => String(+(x + each[i % each.length]).toFixed(3))).join(' '));
  }
}

/**
 * The atoms in order round a closed loop of bonds (a ring fill's bonds), or null when the bonds
 * are not one simple loop.
 */
export function cycleOf(doc: Doc, bonds: number[]): number[] | null {
  if (bonds.length < 3) return null;
  const next = new Map<number, number[]>();
  for (const id of bonds) {
    const b = doc.bonds.get(id);
    if (!b) return null;
    for (const [p, q] of [[b.a1, b.a2], [b.a2, b.a1]]) {
      const l = next.get(p) ?? [];
      l.push(q);
      next.set(p, l);
    }
  }
  if ([...next.values()].some((l) => l.length !== 2)) return null;
  const start = doc.bonds.get(bonds[0])!.a1;
  const ring = [start];
  let prev = -1, at = start;
  for (;;) {
    const [u, v] = next.get(at)!;
    const go = u !== prev ? u : v;
    if (go === start) break;
    ring.push(go);
    prev = at;
    at = go;
    if (ring.length > bonds.length) return null;
  }
  return ring.length === bonds.length ? ring : null;
}

/**
 * The inner Bézier points (two controls and an end per piece, the last end left out) of a ChemDraw
 * arc arrow along an ellipse, from its tail through AngularSize degrees on the side that ends at its
 * head; null for a circular arc (axes within 3%) or one without its axes.
 */
export function ellipseArcBez(el: Element, tail: number[], head: number[], angularSize: number, way?: 1 | -1): { x: number; y: number }[] | null {
  const c = pts(el.getAttribute('Center3D')), ma = pts(el.getAttribute('MajorAxisEnd3D')), mi = pts(el.getAttribute('MinorAxisEnd3D'));
  if (c.length < 2 || ma.length < 2 || mi.length < 2) return null;
  return ellipseArcPoints({ x: c[0], y: c[1] }, { x: ma[0] - c[0], y: ma[1] - c[1] }, { x: mi[0] - c[0], y: mi[1] - c[1] }, { x: tail[0], y: tail[1] }, { x: head[0], y: head[1] }, angularSize, way);
}

/**
 * The way round (ellipseArcPoints) of an arrow this program saved as half an ellipse, or within half a degree of it, whose
 * ends don't say: earlier versions wrote its angle without its sign, but its BoundingBox (its curve's points and the same margin all
 * round) is on the side it was drawn. Undefined for another arc, or a box that doesn't tell.
 */
function savedHalfWay(el: Element, tail: number[], head: number[], angularSize: number): 1 | -1 | undefined {
  const saved = pts(el.getAttribute('BoundingBox'));
  if (saved.length < 4 || saved.some((v) => !Number.isFinite(v)) || Math.abs(Math.abs(angularSize) - 180) > 0.5) return undefined;
  const off = ([1, -1] as const).map((way) => {
    const arc = ellipseArcBez(el, tail, head, angularSize, way);
    if (!arc) return NaN;
    const xs = [tail[0], head[0], ...arc.map((p) => p.x)], ys = [tail[1], head[1], ...arc.map((p) => p.y)];
    return Math.hypot(minOf(xs) + maxOf(xs) - saved[0] - saved[2], minOf(ys) + maxOf(ys) - saved[1] - saved[3]) / 2;
  });
  return Math.abs(off[0] - off[1]) > 0.05 ? (off[0] < off[1] ? 1 : -1) : undefined;
}
