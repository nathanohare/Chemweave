// Drawing styles: the journals' published settings for structures (bond length, line widths,
// label font), your own saved styles, and changing a drawing from one style to another.
//
// The built-in values are copied from each publisher's own author guidelines (linked below),
// converted to points (1 cm = 28.35 pt). Where a guideline leaves a value out, it is scaled
// from ACS 1996 in proportion to the bond length, and the note says so.

import { nudgeOver } from './chem/atom-place';
import { Doc, type Arrow, type Atom, type Bond, type Contents, type Shape } from './model';
import { ACS_1996, bondWidths, clampSchemeDistance, DocStyle, keepAnswers, scaleOwnLabels, SCHEME_LIMITS, type SchemeDistance, type StyleScheme, type TiedLook } from './style';
import { cleanTiedLook, restyleTied } from './editor/tied-look';
import { labelSpec } from './chem/labels';
import { lobeLine } from './chem/orbitals';
import { ORBITAL_LOBE } from './design/geo';
import { joinedByBrackets } from './chem/move-structure';
import { bracketedCopy, readRepeats, refitBrackets, repeatReadings } from './chem/bracket-refit';
import { ARROW_SIDES, arrowTexts, textFont, textSize, type ArrowSide } from './chem/arrow-text';
import { isStepArrow, itemFinder, plainMeasure, schemeItems } from './chem/reaction';
import { ringShadowSize } from './render/fills';
import { tableSize } from './table';
import { TINY_BOND, typicalLength } from './geom';

export interface StylePreset {
  style: DocStyle;
  /** Where the numbers come from. */
  source: string;
  /** Anything worked out rather than read from the guideline. */
  note?: string;
}

const cm = (v: number) => Math.round(v * 28.3465 * 100) / 100;

/** ACS 1996 made bigger or smaller as a whole (for guidelines that give only the text size). */
const scaled = (k: number) => {
  const r = (v: number) => Math.round(v * k * 100) / 100;
  return {
    ...ACS_1996, bondLength: r(ACS_1996.bondLength), lineWidth: r(ACS_1996.lineWidth), boldWidth: r(ACS_1996.boldWidth), marginWidth: r(ACS_1996.marginWidth),
    hashSpacing: r(ACS_1996.hashSpacing), labelSize: r(ACS_1996.labelSize), captionSize: r(ACS_1996.captionSize),
  };
};

export const STYLE_PRESETS: StylePreset[] = [
  {
    style: { ...ACS_1996 },
    source: 'ACS author guidelines, "ACS Stylesheet" (researcher-resources.acs.org); used by every ACS journal',
  },
  {
    style: {
      name: 'RSC', bondLength: cm(0.43), lineWidth: cm(0.016), boldWidth: cm(0.056), hashSpacing: cm(0.062),
      marginWidth: 1.36, bondSpacing: 20, chainAngle: 120, labelFont: 'Arial', labelSize: 7, captionFont: 'Arial', captionSize: 7, captionFace: 96,
    },
    source: 'Royal Society of Chemistry author guidelines (rsc.org, journal author guidelines, "Chemical structures")',
    note: 'The guideline gives no margin width; 1.36 pt keeps ACS 1996\'s proportion to the bond length.',
  },
  {
    style: {
      name: 'Nature journals', bondLength: cm(0.381), lineWidth: cm(0.021), boldWidth: cm(0.055), hashSpacing: cm(0.06),
      marginWidth: cm(0.042), bondSpacing: 18, chainAngle: 120, labelFont: 'Arial', labelSize: 6, captionFont: 'Arial', captionSize: 6.5, captionFace: 96,
    },
    source: 'Nature Portfolio "Style guide for chemical structures" (nature.com); Nature, Nature Chemistry, Nature Communications and the Nature Reviews journals',
  },
  {
    style: {
      name: 'Thieme (Synthesis, Synlett)', bondLength: cm(0.357), lineWidth: cm(0.02), boldWidth: cm(0.049), hashSpacing: cm(0.062),
      marginWidth: cm(0.032), bondSpacing: 18, chainAngle: 120, labelFont: 'Arial', labelSize: 6, captionFont: 'Arial', captionSize: 6, captionFace: 96,
    },
    source: 'Thieme "Instructions for Authors" for Synthesis, Synlett and SynOpen (thieme.de), "Graphic files": the settings shown, with font size 6',
    note: 'The instructions show the numbers but name no font; Arial is used, as for the other journals.',
  },
  {
    style: { ...scaled(7 / 10), name: 'Wiley (Angewandte, Chemistry Europe)' },
    source: 'Wiley-VCH checklists for accepted manuscripts (Angewandte family, Chemistry Europe): Arial or Helvetica only, about 1.8 mm final text (7 pt), lines at least 0.2 pt',
    note: 'Wiley publishes its bond settings only inside its ChemDraw template, so bond length and widths are ACS 1996 scaled to the 7 pt text.',
  },
  {
    style: { ...scaled(7 / 10), name: 'Elsevier (Tetrahedron and others)' },
    source: 'Elsevier "Artwork and media instructions" (elsevier.com): Arial, Courier, Symbol or Times; lettering 7 pt at final size, no smaller than 6 pt',
    note: 'Elsevier gives no bond settings, so bond length and widths are ACS 1996 scaled to the 7 pt text.',
  },
  {
    style: {
      ...ACS_1996, name: 'Slides (ACS 1996 × 2)', bondLength: 28.8, lineWidth: 1.2, boldWidth: 4, marginWidth: 3.2, hashSpacing: 5,
      labelSize: 20, captionSize: 20,
    },
    source: 'ACS 1996 at twice the size, so structures read well on a projector',
  },
];

/** A built-in style by name. */
export function presetNamed(name: string): StylePreset | undefined {
  return STYLE_PRESETS.find((p) => p.style.name === name);
}

/**
 * The built-in style a style is (it draws the same). When several draw the same (Wiley and Elsevier
 * are both ACS 1996 scaled to 7 pt text), the one with its name wins, so a drawing in Elsevier's
 * style isn't shown as Wiley's.
 */
export function presetLike(st: DocStyle): StylePreset | undefined {
  const same = STYLE_PRESETS.filter((p) => sameLook(p.style, st));
  return same.find((p) => p.style.name === st.name) ?? same[0];
}

const NUMBERS = ['bondLength', 'lineWidth', 'boldWidth', 'marginWidth', 'hashSpacing', 'bondSpacing', 'chainAngle', 'labelSize', 'captionSize'] as const;

/** Do two styles draw the same? (Names aside.) */
export function sameLook(a: DocStyle, b: DocStyle): boolean {
  return NUMBERS.every((k) => Math.abs(a[k] - b[k]) < 1e-6) && a.labelFont === b.labelFont && a.captionFont === b.captionFont
    // (bold atom labels, and new text's bold, italic and underline; the formula bits don't change how a style draws)
    && ((a.labelFace ?? 0) & 1) === ((b.labelFace ?? 0) & 1) && ((a.captionFace ?? 0) & 7) === ((b.captionFace ?? 0) & 7)
    && (a.captionSizeRatio ?? null) === (b.captionSizeRatio ?? null)
    && (a.arrowTextSizeRatio ?? null) === (b.arrowTextSizeRatio ?? null)
    && Math.abs(arrowTextSizeOf(a) - arrowTextSizeOf(b)) < 1e-6 && arrowTextFontOf(a) === arrowTextFontOf(b)
    && Math.abs(resultsTextSizeOf(a) - resultsTextSizeOf(b)) < 1e-6 && resultsTextFontOf(a) === resultsTextFontOf(b)
    && ARROW_SIZES.every((k) => (a[k] ?? null) === (b[k] ?? null))
    && JSON.stringify(cleanScheme(a.scheme) ?? null) === JSON.stringify(cleanScheme(b.scheme) ?? null)
    && JSON.stringify(cleanTiedLook(a.idLook) ?? null) === JSON.stringify(cleanTiedLook(b.idLook) ?? null)
    && JSON.stringify(cleanTiedLook(a.tiedLook) ?? null) === JSON.stringify(cleanTiedLook(b.tiedLook) ?? null);
}

const SCHEME_DISTANCES = Object.keys(SCHEME_LIMITS) as SchemeDistance[];

/** A style's own scheme settings, keeping only what makes sense (in a fixed order), or undefined when it has none. */
export function cleanScheme(raw: unknown): StyleScheme | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: StyleScheme = {};
  for (const k of SCHEME_DISTANCES) { const raw = r[k]; const v = typeof raw === 'number' && raw >= 0 ? clampSchemeDistance(k, raw) : undefined; if (v !== undefined) out[k] = v; }
  for (const k of ['textAlign', 'textAlignBelow', 'textAlignResults'] as const) { const v = r[k]; if (v === 'left' || v === 'center' || v === 'right') out[k] = v; }
  // ("Same as above" or "Same as below" chosen over an alignment Settings sets)
  for (const k of ['textAlignBelow', 'textAlignResults'] as const) if (r[k] === null) out[k] = null;
  if (typeof r.listLeft === 'boolean') out.listLeft = r.listLeft;
  if (typeof r.fit === 'boolean') out.fit = r.fit;
  return Object.keys(out).length ? out : undefined;
}

/** A style's own arrow sizes (absent: the usual for its line width). */
export const ARROW_SIZES = ['arrowWidth', 'arrowHeadLength', 'arrowHeadWidth'] as const;

/** The size of text above and below arrows in a style (the captions' unless set). */
export const arrowTextSizeOf = (s: DocStyle): number => s.arrowTextSize ?? s.captionSize;
/** Its font (the captions' unless set). */
export const arrowTextFontOf = (s: DocStyle): string => s.arrowTextFont ?? s.captionFont;
/** The Results line's size and font under reaction arrows (the arrow text's unless set). */
export const resultsTextSizeOf = (s: DocStyle): number => s.resultsTextSize ?? arrowTextSizeOf(s);
export const resultsTextFontOf = (s: DocStyle): string => s.resultsTextFont ?? arrowTextFontOf(s);

/** A style read back from the settings file: every number present and sensible, else null. */
export function cleanStyle(raw: unknown): DocStyle | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const out: DocStyle = { ...ACS_1996, name: r.name.trim() };
  for (const k of NUMBERS) {
    const v = r[k];
    // (zero only where the Drawing Style window takes it: a margin width of 0)
    const zero = k !== 'chainAngle' && STYLE_LIMITS[k][0] === 0;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (v === 0 && !zero)) return null;
    out[k] = v;
  }
  if (typeof r.labelFont === 'string' && r.labelFont.trim()) out.labelFont = r.labelFont.trim();
  if (typeof r.captionFont === 'string' && r.captionFont.trim()) out.captionFont = r.captionFont.trim();
  if (typeof r.captionFace === 'number') out.captionFace = r.captionFace;
  // the atom labels' face bits (1 bold, 96 formula), as read from a ChemDraw file's LabelFace
  if (typeof r.labelFace === 'number' && Number.isFinite(r.labelFace)) out.labelFace = r.labelFace;
  if (typeof r.captionSizeRatio === 'number' && Number.isFinite(r.captionSizeRatio) && r.captionSizeRatio >= 0.2 && r.captionSizeRatio <= 3) out.captionSizeRatio = Math.round(r.captionSizeRatio * 1000) / 1000;
  if (typeof r.arrowTextSize === 'number' && Number.isFinite(r.arrowTextSize) && r.arrowTextSize > 0) out.arrowTextSize = r.arrowTextSize;
  if (typeof r.arrowTextSizeRatio === 'number' && Number.isFinite(r.arrowTextSizeRatio) && r.arrowTextSizeRatio >= 0.2 && r.arrowTextSizeRatio <= 3) out.arrowTextSizeRatio = Math.round(r.arrowTextSizeRatio * 1000) / 1000;
  if (typeof r.arrowTextFont === 'string' && r.arrowTextFont.trim()) out.arrowTextFont = r.arrowTextFont.trim();
  if (typeof r.resultsTextSize === 'number' && Number.isFinite(r.resultsTextSize) && r.resultsTextSize > 0) out.resultsTextSize = r.resultsTextSize;
  if (typeof r.resultsTextFont === 'string' && r.resultsTextFont.trim()) out.resultsTextFont = r.resultsTextFont.trim();
  for (const k of ARROW_SIZES) { const v = r[k]; if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = withinRange(STYLE_ARROW_LIMITS[k], v); }
  const scheme = cleanScheme(r.scheme);
  if (scheme) out.scheme = scheme;
  const idLook = cleanTiedLook(r.idLook), tiedLook = cleanTiedLook(r.tiedLook);
  if (idLook) out.idLook = idLook;
  if (tiedLook) out.tiedLook = tiedLook;
  return out;
}

/**
 * How a drawing that already has structures takes a new style:
 * - 'restyle': every structure is redrawn in it. Each is resized about its middle to the new
 *   bond length, and sizes set by hand (Scale) go back to the style's own.
 * - 'new-only': what is there keeps its look (its bonds, labels, captions, arrows and shapes are given their
 *   present sizes as their own), and only what is drawn from now on takes the new style.
 */
export type RestyleHow = 'restyle' | 'new-only';

/** Whether an atom is drawn with a text label (as the renderer decides: not a plain carbon, an attachment point or a stray ChemDraw carbon). */
function showsLabel(doc: Doc, a: Atom): boolean {
  if (a.attach || a.multi || (a.bare && !a.label && doc.degree(a.id) === 0)) return false;
  return labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon) !== null;
}

const differs = (x: number, y: number) => Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x));
/** The same size, to the hundredth of a point a file keeps. */
const same = (x: number | undefined, y: number | undefined) => x !== undefined && y !== undefined && Math.abs(x - y) < 0.0051;

/** What an arrow or shape is given of its own to keep the look it had from `old` once the drawing is in `next`. */
function keptArrowLook(r: Arrow, old: DocStyle, next: DocStyle): Partial<Arrow> {
  if (r.lineWidth !== undefined || !differs(old.lineWidth, next.lineWidth)) return {};
  // (a bold shaft's width too, which a file otherwise takes from the drawing's style when opened)
  return { lineWidth: old.lineWidth, ...(r.line === 'bold' && r.boldWidth === undefined ? { boldWidth: 2.5 * old.lineWidth } : {}) };
}

/** The drawing styles whose sizes Keep Their Formatting may have given an arrow or shape (keptArrowLook, keptShapeLook). */
const keptStyles = (old: DocStyle, more: readonly DocStyle[]) => [old, ...STYLE_PRESETS.map((p) => p.style), ...more];

/**
 * What an arrow or shape kept from an earlier style, taken off again so it follows the drawing's style: a line width that is
 * a style's, and the bold shaft, dashes, corners and shadow that go with it; a table's text size, a repeat group's label
 * size and a ring's shadow. A width typed by hand that is no style's stays.
 */
function withoutKeptArrowLook(r: Arrow, styles: readonly DocStyle[]): Partial<Arrow> {
  const lw = r.lineWidth;
  if (lw === undefined || !styles.some((x) => same(x.lineWidth, lw))) return {};
  return { lineWidth: undefined, ...(same(r.boldWidth, 2.5 * lw) ? { boldWidth: undefined } : {}) };
}
function withoutKeptShapeLook(s: Shape, styles: readonly DocStyle[]): Partial<Shape> {
  if (s.kind === 'table' && s.table) {
    const t = s.table, plain = { ...t, size: undefined };
    const lineW = styles.some((x) => same(x.lineWidth, t.lineW)), size = styles.some((x) => same(tableSize(plain, x.captionSize), t.size));
    return lineW || size ? { table: { ...t, ...(lineW ? { lineW: undefined } : {}), ...(size ? { size: undefined } : {}) } } : {};
  }
  if (s.kind === 'ring') return styles.some((x) => same(ringShadowSize({ ...s, shadowSize: undefined }, x.bondLength), s.shadowSize)) ? { shadowSize: undefined } : {};
  if (s.kind === 'picture') return {};
  const label = s.kind === 'bracket' && styles.some((x) => same(0.75 * x.labelSize, s.repeatLook?.size));
  const { size: _, ...look } = s.repeatLook ?? {};
  const patch: Partial<Shape> = label ? { repeatLook: Object.keys(look).length ? look : undefined } : {};
  const lw = s.lineWidth === undefined ? undefined : styles.map((x) => x.lineWidth).find((w) => same(s.lineWidth, s.bold ? 2.5 * w : w));
  if (lw === undefined) return patch;
  return { ...patch, lineWidth: undefined, ...(same(s.hashSpacing, 3 * lw) ? { hashSpacing: undefined } : {}), ...(s.kind === 'rect' && same(s.radius, 6 * lw) ? { radius: undefined } : {}), ...(same(s.shadowSize, 4 * lw) ? { shadowSize: undefined } : {}) };
}

function keptShapeLook(doc: Doc, s: Shape, old: DocStyle, next: DocStyle): Partial<Shape> {
  const patch: Partial<Shape> = {};
  const lw = old.lineWidth, thicker = differs(lw, next.lineWidth);
  if (s.kind === 'table' && s.table) {
    const t = s.table, size = tableSize(t, old.captionSize);
    const own = { ...(t.lineW === undefined && thicker ? { lineW: lw } : {}), ...(t.size === undefined && differs(size, tableSize(t, next.captionSize)) ? { size } : {}) };
    return Object.keys(own).length ? { table: { ...t, ...own } } : {};
  }
  if (s.kind === 'ring') {
    if (s.shadow && s.shadowSize === undefined && differs(old.bondLength, next.bondLength)) patch.shadowSize = ringShadowSize(s, old.bondLength);
    return patch;
  }
  if (s.kind === 'picture') return patch;
  if (thicker) {
    if (s.lineWidth === undefined) patch.lineWidth = s.bold ? lw * 2.5 : lw;
    // what goes by the line width: dashes (a design shape's go by its own width, which it keeps), a box's round corners, a box's or oval's shadow
    if (s.dashed && !s.dotted && s.hashSpacing === undefined && s.kind !== 'geo' && s.lineWidth === undefined) patch.hashSpacing = 3 * lw;
    if (s.kind === 'rect' && s.rounded && s.radius === undefined) patch.radius = 6 * lw;
    if ((s.kind === 'rect' || s.kind === 'oval') && s.shadow && s.shadowSize === undefined) patch.shadowSize = 4 * lw;
  }
  // a repeat group's label (n) goes by the atom labels' size
  if (s.kind === 'bracket' && s.repeat && !s.repeatLook?.size && differs(old.labelSize, next.labelSize)) patch.repeatLook = { ...s.repeatLook, size: 0.75 * old.labelSize };
  // text in a shape goes by the captions' size (on slides, by the master's)
  if (s.text && !doc.textStyles?.body?.size && differs(old.captionSize, next.captionSize) && s.text.runs.some((r) => r.size === undefined)) {
    patch.text = { ...s.text, runs: s.text.runs.map((r) => ({ ...r, size: r.size ?? old.captionSize })) };
  }
  return patch;
}

/** Which side of a reaction arrow each caption is on, for the text above and below arrows. */
function arrowSides(doc: Doc, next: DocStyle): Map<number, ArrowSide> {
  const out = new Map<number, ArrowSide>();
  if (!doc.arrows.size || !doc.captions.size) return out;
  // (where both styles write it as other text, which side a caption is on changes nothing)
  const asText = (st: DocStyle) => ARROW_SIDES.every((side) => !differs(textSize({ style: st }, side), st.captionSize) && (textFont({ style: st }, side) ?? st.captionFont) === st.captionFont);
  if (asText(doc.style) && asText(next)) return out;
  const m = plainMeasure(doc);
  const items = schemeItems(doc, m), find = itemFinder(items);
  // (only what is near each arrow is looked at, and what its step names: every item for each arrow would take minutes with thousands)
  const room = 12 * doc.style.bondLength;
  for (const r of doc.arrows.values()) {
    if (!isStepArrow(doc, r)) continue;
    const pad = room + Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y);
    const x1 = Math.min(r.tail.x, r.head.x) - pad, x2 = Math.max(r.tail.x, r.head.x) + pad, y1 = Math.min(r.tail.y, r.head.y) - pad, y2 = Math.max(r.tail.y, r.head.y) + pad;
    const named = r.step ? [...r.step.reactants, ...r.step.products, ...r.step.above, ...r.step.below, ...(r.step.plusses ?? [])].flatMap((ref) => find(ref) ?? []) : [];
    const near = new Set([...named, ...items.filter(({ box: b }) => b.x2 >= x1 && b.x1 <= x2 && b.y2 >= y1 && b.y1 <= y2)]);
    const t = arrowTexts(doc, m, r, [...near]);
    for (const side of ARROW_SIDES) for (const c of t[side]) if (!out.has(c.id)) out.set(c.id, side);
  }
  return out;
}

/** Change `doc` to style `next` (`own`: your own saved styles, which it may have been in). Call inside an edit; one undo takes it all back. */
export function applyStyle(doc: Doc, next: DocStyle, how: RestyleHow, own: readonly DocStyle[] = []): void {
  const old = doc.style;
  let refit = () => {};
  if (how === 'restyle') {
    // (found before anything moves)
    const sides = arrowSides(doc, next);
    // (each structure's repeat brackets are resized with it, so they go on enclosing the same atoms)
    const read = readRepeats(doc), bracketsOf = read.brackets, readings = repeatReadings(doc), held: Doc[] = [];
    // (structures in one pair, a salt's two ions, are resized as one)
    const frags = doc.fragments(), to = joinedByBrackets(doc, frags);
    to.forEach((k, i) => { if (k !== i) for (const id of frags[i]) frags[k].add(id); });
    const groups = frags.filter((_, i) => to[i] === i).map((frag) => {
      const brackets = bracketsOf(frag), copy = brackets.length ? bracketedCopy(doc, frag, read) : null;
      if (copy) held.push(copy);
      return { ids: [...frag], brackets };
    });
    // (each copy is taken before anything is resized, or one resized first could reach under another's brackets in it)
    for (const { ids, brackets } of groups) {
      const lengths: number[] = [];
      for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (b.a1 !== id) continue;
        const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
        lengths.push(Math.hypot(p.x - q.x, p.y - q.y));
      }
      // (a bond between atoms drawn on top of each other, or all but, has no length to go by)
      const typical = typicalLength(lengths, TINY_BOND * old.bondLength);
      if (typical) {
        const f = next.bondLength / typical;
        if (Number.isFinite(f) && f > 0 && Math.abs(f - 1) > 1e-3) {
          let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
          for (const id of ids) { const a = doc.atoms.get(id)!; x1 = Math.min(x1, a.x); y1 = Math.min(y1, a.y); x2 = Math.max(x2, a.x); y2 = Math.max(y2, a.y); }
          const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
          for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: cx + (a.x - cx) * f, y: cy + (a.y - cy) * f, ...scaleOwnLabels(a, f), ...(a.depth !== undefined ? { depth: a.depth * f } : {}), ...(a.xyz ? { xyz: [cx + (a.xyz[0] - cx) * f, cy + (a.xyz[1] - cy) * f, a.xyz[2] * f] as [number, number, number] } : {}), ...nudgeOver(a, (p) => ({ x: p.x * f, y: p.y * f })) }); }
          // (an E/Z label placed by hand too, and the R/S labels and numbers above, keep their place beside the structure)
          for (const id of ids) for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; if (b.a1 === id && b.stereoLabel) doc.updateBond(bid, scaleOwnLabels(b, f)); }
          for (const id of brackets) { const s = doc.shapes.get(id)!; doc.updateShape(id, { x1: cx + (s.x1 - cx) * f, y1: cy + (s.y1 - cy) * f, x2: cx + (s.x2 - cx) * f, y2: cy + (s.y2 - cy) * f }); }
        }
      }
      // (the widths, spacings and lengths a bond or atom keeps of its own, and an atom label's font and bold, as "new work
      // only" leaves them, go too: everything follows the new style)
      for (const id of ids) {
        const a = doc.atoms.get(id)!;
        const own: Partial<Atom> = {};
        for (const k of ['s', 'marginWidth', 'font', 'face'] as const) if (a[k] !== undefined) (own as Record<string, unknown>)[k] = undefined;
        if (Object.keys(own).length) doc.updateAtom(id, own);
      }
      for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (b.a1 !== id) continue;
        const own: Partial<Bond> = {};
        if (b.s !== undefined) own.s = undefined;
        for (const k of ['boldWidth', 'hashSpacing', 'marginWidth', 'bondLength', 'bondSpacing'] as const) if (b[k] !== undefined) own[k] = undefined;
        if (Object.keys(own).length) doc.updateBond(bid, own);
      }
    }
    // (resized with their structure, brackets can come to reach round an atom of one beside it)
    refit = () => refitBrackets(doc, held, readings);
    // ID labels and linked text that still look as the old style made them take the new look
    const restyled = restyleTied(doc, old, next);
    // caption text written in the old style's font and size takes the new one
    for (const c of [...doc.captions.values()]) {
      if (c.ph || restyled.has(c.id)) continue;
      let changed = false;
      const side = sides.get(c.id);
      const runs = c.runs.map((r) => {
        const n = { ...r };
        // text above and below an arrow has its own size and font in a style; what isn't in those goes as other text does
        const sideSize = side && Math.abs((r.size ?? old.captionSize) - textSize({ style: old }, side)) < 1e-6;
        const sideFont = side && (r.font ?? old.captionFont) === (textFont({ style: old }, side) ?? old.captionFont);
        const size = sideSize ? textSize({ style: next }, side) : r.size !== undefined && Math.abs(r.size - old.captionSize) < 1e-6 ? next.captionSize : r.size;
        const font = sideFont ? textFont({ style: next }, side) ?? next.captionFont : r.font === old.captionFont ? next.captionFont : r.font;
        if (size !== undefined && size !== (r.size ?? next.captionSize)) { n.size = size; changed = true; }
        if (font !== undefined && font !== (r.font ?? next.captionFont)) { n.font = font; changed = true; }
        return n;
      });
      if (changed) doc.updateCaption(c.id, { runs });
    }
    // and arrows and shapes that "new work only" left at an earlier style's line width follow the new one, as bonds do
    const styles = keptStyles(old, own);
    for (const r of [...doc.arrows.values()]) { const patch = withoutKeptArrowLook(r, styles); if (Object.keys(patch).length) doc.updateArrow(r.id, patch); }
    // (an orbital's lobes have a line that goes by the style's too, and so have those of an MO diagram's pictures)
    const lobes = [old, ...styles].flatMap((style) => [lobeLine({ style }), style.lineWidth]), lobe = lobeLine({ style: next }), mo = new Set([...doc.shapes.values()].flatMap((s) => (s.plate?.kind === 'mo' && s.plate.mo?.pictures ? s.frame?.shapes ?? [] : [])));
    const inMo = (s: Shape) => (s.kind === 'oval' || (s.kind === 'geo' && s.geo === ORBITAL_LOBE)) && mo.has(s.id);
    for (const s of [...doc.shapes.values()]) if ((s.orb || inMo(s)) && s.lineWidth && lobes.some((w) => same(w, s.lineWidth))) doc.updateShape(s.id, { lineWidth: lobe });
    for (const s of [...doc.shapes.values()]) { if (s.orb || inMo(s)) continue; const patch = withoutKeptShapeLook(s, styles); if (Object.keys(patch).length) doc.updateShape(s.id, patch); }
  } else {
    // keep today's look: sizes that came from the old style become each item's own
    const kLabel = old.labelSize / next.labelSize, kLine = old.lineWidth / next.lineWidth;
    const oldFont = old.labelFont || 'Arial', newFont = next.labelFont || 'Arial';
    const fontDiffers = oldFont.trim().toLowerCase() !== newFont.trim().toLowerCase();
    const boldDiffers = ((old.labelFace ?? 0) & 1) !== ((next.labelFace ?? 0) & 1);
    for (const a of [...doc.atoms.values()]) {
      const s = Math.abs(kLabel - 1) > 1e-6 ? (a.s ?? 1) * kLabel : a.s;
      const patch: Partial<Atom> = s !== a.s ? { s } : {};
      // the label's font, bold or not, and its gap to the bonds, where they came from the old style
      // and the new one's differ (font and face only on atoms that show a label: a plain carbon has none)
      const labelled = (fontDiffers || boldDiffers) && showsLabel(doc, a);
      if (labelled && fontDiffers && !a.font?.trim()) patch.font = oldFont;
      if (labelled && boldDiffers && a.face === undefined) patch.face = old.labelFace ?? 0;
      if (a.marginWidth === undefined && differs(old.marginWidth * (a.s ?? 1), next.marginWidth * (s ?? 1))) patch.marginWidth = old.marginWidth * (a.s ?? 1);
      if (Object.keys(patch).length) doc.updateAtom(a.id, patch);
    }
    for (const b of [...doc.bonds.values()]) {
      const s = Math.abs(kLine - 1) > 1e-6 ? (b.s ?? 1) * kLine : b.s;
      const patch: Partial<Bond> = s !== b.s ? { s } : {};
      // a wedge's width, the hashes' spacing, the gap at a label and the length the double bond's spacing goes by,
      // where they came from the old style and the line width's scale doesn't keep them
      const was = bondWidths(old, b), now = bondWidths(next, { ...b, s });
      for (const k of ['boldWidth', 'hashSpacing', 'marginWidth', 'bondLength'] as const) if (b[k] === undefined && differs(was[k], now[k])) patch[k] = was[k];
      // and the gap between a double bond's lines, a percentage of that length
      if (b.bondSpacing === undefined && differs(was.bondSpacing, now.bondSpacing)) patch.bondSpacing = was.bondSpacing;
      if (Object.keys(patch).length) doc.updateBond(b.id, patch);
    }
    for (const c of [...doc.captions.values()]) {
      if (c.ph) continue;
      if (!c.runs.some((r) => r.size === undefined || r.font === undefined)) continue;
      doc.updateCaption(c.id, { runs: c.runs.map((r) => ({ ...r, size: r.size ?? old.captionSize, font: r.font ?? old.captionFont })) });
    }
    for (const r of [...doc.arrows.values()]) { const patch = keptArrowLook(r, old, next); if (Object.keys(patch).length) doc.updateArrow(r.id, patch); }
    for (const s of [...doc.shapes.values()]) { const patch = keptShapeLook(doc, s, old, next); if (Object.keys(patch).length) doc.updateShape(s.id, patch); }
  }
  // the drawing's map-number look is its own, not part of a drawing style
  doc.setStyle({ ...keepAnswers(next, old), mapLook: old.mapLook, mapBox: old.mapBox });
  // (by the new style's bond length)
  refit();
}

/** Change a stored drawing (a document's figure, a slide) to a new style, as `applyStyle` does. */
export function restyleContents(c: Contents, old: DocStyle, next: DocStyle, how: RestyleHow): Contents {
  const d = new Doc();
  d.style = { ...old };
  d.restoreContents(c);
  d.edit('Drawing Style', () => applyStyle(d, next, how));
  return d.contents();
}

// ---------------------------------------------------------------- your own styles and defaults

/** The kinds of tab a style can be the default for. */
export type StyleMode = 'drawing' | 'slides' | 'design' | 'document' | 'sheet';
export const STYLE_MODES: StyleMode[] = ['drawing', 'slides', 'design', 'document', 'sheet'];

/** Your own styles read back from the settings file (bad ones and repeated names dropped). */
export function parseOwnStyles(raw: unknown): DocStyle[] {
  if (!Array.isArray(raw)) return [];
  const out: DocStyle[] = [];
  for (const r of raw) {
    const st = cleanStyle(r);
    if (st && !out.some((o) => o.name === st.name)) out.push(st);
  }
  return out;
}

/** Which style each kind of new tab starts with, by name (kinds left out use their usual style). */
export function parseModeStyles(raw: unknown): Partial<Record<StyleMode, string>> {
  const out: Partial<Record<StyleMode, string>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  for (const m of STYLE_MODES) if (typeof r[m] === 'string' && (r[m] as string).trim()) out[m] = (r[m] as string).trim();
  return out;
}

/** A style by name: your own first (so you can keep a changed copy under a built-in's name), then the built-in ones. */
export function styleNamed(name: string, own: DocStyle[]): DocStyle | undefined {
  const st = own.find((s) => s.name === name) ?? presetNamed(name)?.style;
  return st ? { ...st } : undefined;
}

/** A style's numbers rounded as Drawing Style's boxes show them (sizes of text to 0.1 pt, the rest to 0.001). */
const asShown = (st: DocStyle): DocStyle =>
  JSON.parse(JSON.stringify(st, (k, v: unknown) => (typeof v === 'number' ? Number(v.toFixed(/size$/i.test(k) ? 1 : 3)) : v))) as DocStyle;

/** Do two styles read the same in Drawing Style? (A style read back from its boxes is rounded, which isn't an edit.) */
const sameInBoxes = (a: DocStyle, b: DocStyle): boolean => sameLook(a, b) || sameLook(asShown(a), asShown(b));

/** Your own styles, and the style each kind of new tab starts with, by name. */
export interface StyleDefaults { own: DocStyle[]; modeStyles: Partial<Record<StyleMode, string>> }

/** Whether new tabs start in this very style: the default's name and its numbers, not an edited one still under its name. */
export function isNewTabStyle(st: DocStyle, name: string | undefined, own: DocStyle[]): boolean {
  const usual = name === st.name ? styleNamed(name, own) : undefined;
  return !!usual && sameInBoxes(usual, st);
}

/**
 * The style new tabs are to start in, kept so its name finds these very numbers. An edited style is
 * still under the name of the one it was made from, which finds the unedited one: it is kept as one
 * of your own under a name of its own ("ACS Document 1996 (custom)"), and what had the name stays.
 * Such a copy edited again is changed in place, unless `inUse` says that something else goes by its name.
 */
export function keepForNewTabs(st: DocStyle, own: DocStyle[], inUse: (name: string) => boolean): { style: DocStyle; own: DocStyle[] } {
  const known = styleNamed(st.name, own);
  if (!known) return { style: st, own: [...own, { ...st }] };
  if (sameInBoxes(known, st)) return { style: st, own };
  const base = st.name.replace(/ \(custom(?: \d+)?\)$/, '');
  // (a copy made here has the name of a style there is; "Mine (custom)" with no Mine is a name someone typed)
  const isCopy = base !== st.name && !!styleNamed(base, own) && own.some((s) => s.name === st.name);
  const names = (n: number) => `${base} (custom${n > 1 ? ` ${n}` : ''})`;
  for (let n = 1; ; n++) { // bounded: each turn finds another kept style, so it ends one past the last of them
    const had = styleNamed(names(n), own);
    // (the same edit chosen before: the one kept then)
    if (had && sameInBoxes(had, st)) return { style: { ...st, name: had.name }, own };
    if (!had && isCopy && !inUse(st.name)) return { style: st, own: own.map((s) => (s.name === st.name ? { ...st } : s)) };
    if (!had) { const style = { ...st, name: names(n) }; return { style, own: [...own, { ...style }] }; }
  }
}

/**
 * What Apply in Drawing Style leaves as the styles and defaults, and the style the tab takes (an
 * edited one made the default has a name of its own). `usual` is the mode's style when none is
 * chosen, `was` whether the tab's style was the default when the window opened, and `openStyles` the
 * names of the styles the other open tabs are in.
 */
export function chooseStyle(now: StyleDefaults, mode: StyleMode, usual: string | undefined, got: { style: DocStyle; forNew: boolean }, was: boolean, openStyles: string[] = []): StyleDefaults & { style: DocStyle } {
  const modeStyles = { ...now.modeStyles };
  if (got.forNew) {
    const kept = keepForNewTabs(got.style, now.own, (name) => openStyles.includes(name) || STYLE_MODES.some((m) => m !== mode && modeStyles[m] === name));
    modeStyles[mode] = kept.style.name;
    return { ...kept, modeStyles };
  }
  if (was) {
    // the box was ticked and is now not: no longer the default for new tabs, back to the standard
    // one (or, where that is this style, plain ACS). A box never ticked changes no default, even
    // when the style picked is the default already (review F024).
    delete modeStyles[mode];
    if (usual === got.style.name) modeStyles[mode] = ACS_1996.name;
  }
  // (the default was one of your own, deleted in the window: back to the usual one)
  if (modeStyles[mode] && !styleNamed(modeStyles[mode]!, now.own)) delete modeStyles[mode];
  return { style: got.style, own: now.own, modeStyles };
}

export type StyleNumKey = 'bondLength' | 'lineWidth' | 'boldWidth' | 'marginWidth' | 'hashSpacing' | 'bondSpacing' | 'labelSize' | 'captionSize';
/** The range each number of a drawing style may take (what is typed outside it is brought back to the nearest end). */
export const STYLE_LIMITS: Record<StyleNumKey, [number, number]> = {
  bondLength: [4, 72], lineWidth: [0.1, 5], boldWidth: [0.5, 10], marginWidth: [0, 10], hashSpacing: [0.5, 10],
  bondSpacing: [5, 50], labelSize: [4, 72], captionSize: [4, 72],
};
/** And the reaction arrows' own sizes. */
export const STYLE_ARROW_LIMITS = { arrowWidth: [0.1, 5], arrowHeadLength: [0.5, 30], arrowHeadWidth: [0.25, 15] } as const;
export const withinRange = ([lo, hi]: readonly [number, number], v: number) => Math.min(hi, Math.max(lo, v));

/** A style scaled with its bond length, every number brought into its range (so what the boxes show is what Apply keeps). */
export function withinFields(st: DocStyle): DocStyle {
  const within = withinRange;
  const out: DocStyle = { ...st };
  for (const k of Object.keys(STYLE_LIMITS) as StyleNumKey[]) out[k] = within(STYLE_LIMITS[k], out[k]);
  for (const k of Object.keys(STYLE_ARROW_LIMITS) as (keyof typeof STYLE_ARROW_LIMITS)[]) if (out[k] !== undefined) out[k] = within(STYLE_ARROW_LIMITS[k], out[k]!);
  if (out.arrowTextSize !== undefined) out.arrowTextSize = within(STYLE_LIMITS.captionSize, out.arrowTextSize);
  if (out.resultsTextSize !== undefined) out.resultsTextSize = within(STYLE_LIMITS.captionSize, out.resultsTextSize);
  if (out.scheme) {
    const sc: StyleScheme = { ...out.scheme };
    for (const k of Object.keys(SCHEME_LIMITS) as SchemeDistance[]) if (sc[k] !== undefined) sc[k] = clampSchemeDistance(k, sc[k]);
    out.scheme = sc;
  }
  const look = (l: TiedLook | undefined): TiedLook | undefined => l && {
    ...l, ...(l.size !== undefined ? { size: within(STYLE_LIMITS.captionSize, l.size) } : {}), ...(l.gap !== undefined ? { gap: Math.min(100, Math.max(0, l.gap)) } : {}),
  };
  if (out.idLook) out.idLook = look(out.idLook);
  if (out.tiedLook) out.tiedLook = look(out.tiedLook);
  return out;
}

/** A style scaled so its bond length becomes `to` (brought into the bond-length range first), every number kept in range. */
export function scaleStyleTo(st: DocStyle, to: number): DocStyle {
  const len = withinRange(STYLE_LIMITS.bondLength, to);
  const out = withinFields(scaleStyle(st, len / st.bondLength));
  out.bondLength = len;
  return out;
}

/** A style made bigger or smaller as a whole (bond length, widths and font sizes together). */
export function scaleStyle(st: DocStyle, k: number): DocStyle {
  const r = (v: number) => Math.round(v * k * 1000) / 1000;
  const rf = (v: number) => Math.round(v * k * 10) / 10;
  const labelSize = rf(st.labelSize);
  const captionSize = st.captionSizeRatio !== undefined ? Math.round(labelSize * st.captionSizeRatio * 10) / 10 : rf(st.captionSize);
  const arrowTextSize = st.arrowTextSizeRatio !== undefined
    ? Math.round(labelSize * st.arrowTextSizeRatio * 10) / 10
    : st.arrowTextSize !== undefined ? rf(st.arrowTextSize) : undefined;
  return {
    ...st, bondLength: r(st.bondLength), lineWidth: r(st.lineWidth), boldWidth: r(st.boldWidth), marginWidth: r(st.marginWidth),
    hashSpacing: r(st.hashSpacing), labelSize, captionSize,
    ...(arrowTextSize !== undefined ? { arrowTextSize } : {}),
    ...(st.resultsTextSize !== undefined ? { resultsTextSize: rf(st.resultsTextSize) } : {}),
    ...Object.fromEntries(ARROW_SIZES.filter((x) => st[x] !== undefined).map((x) => [x, r(st[x]!)])),
    ...(st.idLook ? { idLook: scaleLook(st.idLook, r, rf, labelSize) } : {}),
    ...(st.tiedLook ? { tiedLook: scaleLook(st.tiedLook, r, rf, labelSize) } : {}),
    ...(st.scheme ? { scheme: { ...st.scheme, ...Object.fromEntries(SCHEME_DISTANCES.filter((x) => st.scheme![x] !== undefined).map((x) => [x, r(st.scheme![x]!)])) } } : {}),
  };
}

/** A tied text look made bigger or smaller with its style (its size and gap). */
function scaleLook(l: TiedLook, r: (v: number) => number, rf: (v: number) => number, labelSize: number): TiedLook {
  const size = l.sizeRatio !== undefined ? Math.round(labelSize * l.sizeRatio * 10) / 10 : l.size !== undefined ? rf(l.size) : undefined;
  return { ...l, ...(size !== undefined ? { size } : {}), ...(l.gap !== undefined ? { gap: r(l.gap) } : {}) };
}
