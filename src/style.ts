// Document drawing style: the handful of numbers that set the look of every drawing
// (ChemDraw User Guide pp. 40–42, 59). Values are in points.

import { cleanIgnoredText, cleanTypesOff } from './warnings/control';

export interface DocStyle {
  name: string;
  bondLength: number;
  lineWidth: number;
  boldWidth: number;
  /** Clearance around atom labels and at bond crossings. */
  marginWidth: number;
  hashSpacing: number;
  /** Distance between the lines of a double bond, as a percentage of bond length. */
  bondSpacing: number;
  chainAngle: number;
  labelFont: string;
  labelSize: number;
  captionFont: string;
  captionSize: number;
  /** Optional ratio (0.2–3) keeping `captionSize` proportional to `labelSize`. */
  captionSizeRatio?: number;
  /** How new captions look, as ChemDraw's face bits (1 bold, 2 italic, 4 underline, 96 formula). */
  captionFace: number;
  /** How atom labels look, as the same face bits (absent: plain); bold is drawn, the rest is kept for saving. */
  labelFace?: number;
  /** Text above and below reaction arrows (reagents, conditions): its size and font, where not the captions'. */
  arrowTextSize?: number;
  /** Optional ratio (0.2–3) keeping `arrowTextSize` proportional to `labelSize`. */
  arrowTextSizeRatio?: number;
  arrowTextFont?: string;
  /** The Results line under the text below reaction arrows (yield, ee, dr): its size and font, where not the text's. */
  resultsTextSize?: number;
  resultsTextFont?: string;
  /** Reaction arrows' line width and head length and width (each side), in points, where not the usual (the line width; a head 10 and 2.5 line widths). */
  arrowWidth?: number;
  arrowHeadLength?: number;
  arrowHeadWidth?: number;
  /**
   * How reaction arrows sit in a scheme, where not the usual (each distance in points; absent:
   * it scales with the bond length): the gap to the structures, either side of a +, between the
   * arrow and its text, how the lines of text line up, whether the arrow fits its text, and the
   * arrow beyond the text before it starts and before the head.
   */
  scheme?: StyleScheme;
  /**
   * How this drawing's atom-map number boxes look, and its own box format, saved with the file so
   * a figure looks the same on any computer (maintainer, 2026-11-03). Absent: the program's default
   * (mapLookPrefs), as in files from before.
   */
  mapLook?: MapLook;
  mapBox?: MapBoxStyle;
  /**
   * How new ID labels look and sit beside their structures (absent fields: the usual, which is
   * bold, in the captions' font and size, centered 30% of a bond length below), and how other
   * text linked to a structure does (captions, names, descriptors; absent: plain). Linking text
   * to a structure gives it this look too (editor/tied-look.ts).
   */
  idLook?: TiedLook;
  tiedLook?: TiedLook;
  /**
   * What this file answers when a structure is pasted or inserted, chosen in the windows that ask
   * ("don't ask again") or in Settings; saved with the file. Not part of how a drawing looks: a
   * change of drawing style keeps it (keepAnswers).
   */
  pasteAnswers?: PasteAnswers;
  /** The types of warnings turned off for this file (warnings/types.ts), kept as the paste answers are. */
  warningsOff?: string[];
  /** The slips in this file's text that are ignored (warnings/control.ts, slipKey), kept the same way. */
  textIgnored?: string[];
}

/** What to do when a pasted and/or stereo group has a number the drawing already uses: ask, or one answer always. */
export type GroupAnswer = 'ask' | 'renumber' | 'keep';
export const GROUP_ANSWERS: readonly GroupAnswer[] = ['ask', 'renumber', 'keep'];
/** A file's own answers (absent: as Settings has it). `labels: false`: a compound label already used is not warned about here. */
export interface PasteAnswers { groups?: GroupAnswer; labels?: false }

/** The Undo step of changing a file's answers. */
export const ANSWERS_STEP = 'Paste Choices';

/** A file's answers as read from a file (anything else left out), or undefined when it has none. */
export function cleanAnswers(raw: unknown): PasteAnswers | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const groups = GROUP_ANSWERS.find((g) => g === r.groups);
  const out: PasteAnswers = { ...(groups ? { groups } : {}), ...(r.labels === false ? { labels: false as const } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** `next` with the file's own answers and the warnings turned off in it as `old` has them, whatever `next` came with (a style of one's own, another file's). */
export function keepAnswers(next: DocStyle, old: DocStyle): DocStyle {
  const { pasteAnswers: _other, warningsOff: _others, textIgnored: _more, ...style } = next;
  const own = cleanAnswers(old.pasteAnswers), off = cleanTypesOff(old.warningsOff), text = cleanIgnoredText(old.textIgnored);
  return { ...style, ...(own ? { pasteAnswers: own } : {}), ...(off ? { warningsOff: off } : {}), ...(text ? { textIgnored: text } : {}) };
}

/** Where linked text sits and how it looks; every field is optional (absent: the usual). */
export interface TiedLook {
  font?: string;
  size?: number;
  /** Optional ratio (0.2–3) keeping `size` proportional to the style's `labelSize`. */
  sizeRatio?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  /** Above or below: lined up with the structure's left edge, middle or right edge. */
  align?: 'left' | 'center' | 'right';
  side?: 'below' | 'above' | 'left' | 'right';
  /** Space from the structure, in points (absent: 30% of a bond length, so it scales). */
  gap?: number;
}

export interface StyleScheme {
  structGap?: number;
  plusGap?: number;
  textGap?: number;
  /** Between the arrow and the text below it (absent: as above). */
  textGapBelow?: number;
  textAlign?: 'left' | 'center' | 'right';
  /** How the lines of text below the arrow line up (absent: as Settings has it; null: as above, whatever Settings has). */
  textAlignBelow?: 'left' | 'center' | 'right' | null;
  /** How the Results line under the text below lines up (absent: as Settings has it; null: as below, whatever Settings has), and its gap to that text. */
  textAlignResults?: 'left' | 'center' | 'right' | null;
  resultsGap?: number;
  /** The least distance between the arrow and the Results line (absent: one line of the text below). */
  resultsMin?: number;
  /** Text that is a numbered list of steps (1. n-BuLi; 2. PhCHO) lines up on the left (absent: yes). */
  listLeft?: boolean;
  fit?: boolean;
  lead?: number;
  headGap?: number;
}

/** The scheme distances a person can set, in points, and the most each may be (none less than 0). */
export const SCHEME_LIMITS = { structGap: 50, plusGap: 30, textGap: 30, textGapBelow: 30, resultsGap: 30, resultsMin: 50, lead: 50, headGap: 50 } as const;
export type SchemeDistance = keyof typeof SCHEME_LIMITS;

/** A scheme distance kept in its range (from 0 to its limit), or undefined when it isn't a number. */
export function clampSchemeDistance(k: SchemeDistance, v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(SCHEME_LIMITS[k], Math.max(0, v)) : undefined;
}

export const ACS_1996: DocStyle = {
  name: 'ACS Document 1996',
  bondLength: 14.4,
  lineWidth: 0.6,
  boldWidth: 2,
  marginWidth: 1.6,
  hashSpacing: 2.5,
  bondSpacing: 18,
  chainAngle: 120,
  labelFont: 'Arial',
  labelSize: 10,
  captionFont: 'Arial',
  captionSize: 10,
  captionFace: 96,
};

export function doubleBondGap(s: DocStyle): number {
  return (s.bondSpacing / 100) * s.bondLength;
}

/** Whether an atom's label is drawn in bold: its own face where it has one, else the drawing's. */
export function labelBold(s: DocStyle, a: { face?: number }): boolean {
  return !!((a.face ?? s.labelFace ?? 0) & 1);
}

/** A bond's own widths, in points: its structure's settings where it has them, else the document's scaled by its `s`. */
export function bondWidths(ds: DocStyle, b: { s?: number; boldWidth?: number; hashSpacing?: number; marginWidth?: number; bondLength?: number; bondSpacing?: number }): { lineWidth: number; boldWidth: number; hashSpacing: number; marginWidth: number; bondLength: number; bondSpacing: number } {
  const k = b.s ?? 1;
  return {
    lineWidth: ds.lineWidth * k,
    boldWidth: b.boldWidth ?? ds.boldWidth * k,
    hashSpacing: b.hashSpacing ?? ds.hashSpacing * k,
    marginWidth: b.marginWidth ?? ds.marginWidth * k,
    bondLength: b.bondLength ?? ds.bondLength * k,
    // (a percentage of the bond length, so not scaled with it)
    bondSpacing: b.bondSpacing ?? ds.bondSpacing,
  };
}

/** Half of how wide a bond is drawn at the end by this atom: a bold or hashed bond's, or a wedge's wide end (at its second atom); a plain line's otherwise. */
export function bondEndHalf(ds: DocStyle, b: { a2: number; display?: string } & Parameters<typeof bondWidths>[1], atom: number): number {
  const w = bondWidths(ds, b), line = w.lineWidth / 2;
  switch (b.display) {
    case 'bold': case 'hash': return Math.max(line, w.boldWidth / 2);
    case 'wedge': case 'hashWedge': case 'hollowWedge': case 'wavyWedge': return atom === b.a2 ? Math.max(line, 0.75 * w.boldWidth) : line;
    default: return line;
  }
}

/** A bond's own widths (bondWidths) made f times as big, as an update, when it has any (scaling a structure). */
export function scaleOwnWidths(b: { boldWidth?: number; hashSpacing?: number; marginWidth?: number; bondLength?: number }, f: number): { boldWidth?: number; hashSpacing?: number; marginWidth?: number; bondLength?: number } {
  const out: { boldWidth?: number; hashSpacing?: number; marginWidth?: number; bondLength?: number } = {};
  for (const k of ['boldWidth', 'hashSpacing', 'marginWidth', 'bondLength'] as const) if (b[k] !== undefined) out[k] = b[k]! * f;
  return out;
}

/** A stereo label's or atom number's own place and size (Atom.stereoLabel, Bond.stereoLabel, Atom.numberLabel). */
type OwnPlace = { dx: number; dy: number; size: number };

/**
 * An atom's or bond's R/S or E/Z label and an atom's number placed by hand or by a file, made f
 * times as big, their distance from the atom too, as an update when it has any (scaling a
 * structure). One the program places goes by the structure's size already.
 */
export function scaleOwnLabels<S extends OwnPlace, N extends OwnPlace = OwnPlace>(x: { stereoLabel?: S; numberLabel?: N }, f: number): { stereoLabel?: S; numberLabel?: N } {
  const big = <T extends OwnPlace>(l: T): T => ({ ...l, dx: l.dx * f, dy: l.dy * f, size: l.size * f });
  return { ...(x.stereoLabel ? { stereoLabel: big(x.stereoLabel) } : {}), ...(x.numberLabel ? { numberLabel: big(x.numberLabel) } : {}) };
}

/** The gap bonds keep from an atom's label, in points. */
export function atomMargin(ds: DocStyle, a: { s?: number; marginWidth?: number }): number {
  return a.marginWidth ?? ds.marginWidth * (a.s ?? 1);
}

/** Width of a wedge's wide end: 1.5 × bold width (User Guide p. 41). */
export function wedgeWidth(s: DocStyle): number {
  return 1.5 * s.boldWidth;
}

/**
 * How round the free ends of bond lines are, an app setting (not saved with drawings): 1 is a
 * half circle (a round cap), 0 a square end cut off at the atom (a butt cap); in between, the end
 * reaches past by that fraction of the line's half width with its corners rounded to match.
 * Below 1, lines that meet at an atom are mitred rather than overlapping round ends.
 */
/** Slightly round: square-cut ends with softened corners (the maintainer's pick, 2026-10-30). */
export const DEFAULT_BOND_ENDS = 0.25;
export const bondEndPrefs: { round: number } = { round: DEFAULT_BOND_ENDS };

/**
 * How atom-map numbers look (Chemistry ▸ Map Atoms), saved with each drawing (DocStyle.mapLook),
 * with the last one chosen as the default for drawings that have none of their own: a small rounded box beside
 * the atom with ChemDraw's gray outline (the maintainer's pick, 2026-11-02), a light tint of the number's own
 * color (so an atom and where it goes match at a glance), or a format of the user's own
 * (Map Number Format…) used for every box.
 */
export type MapLook = 'grey' | 'tint' | 'custom';
export const MAP_LOOKS: { value: MapLook; label: string }[] = [
  { value: 'grey', label: 'Gray outline (ChemDraw-style)' },
  { value: 'tint', label: 'Each number in its own light color' },
  { value: 'custom', label: 'Custom (Map Number Format…)' },
];

/** A format of the user's own for every map-number box. Colors are #rrggbb; '' is none. */
export interface MapBoxStyle {
  fill: string;
  pattern: 'none' | 'lines' | 'cross' | 'dots';
  patternColor: string;
  border: string;
  /** Outline width in points (0 for none). */
  borderWidth: number;
  text: string;
  bold: boolean;
  shadow: boolean;
  /** Rounded corners (else square). */
  rounded: boolean;
}
/** The custom format to start from: light peach with a dark outline, as in the maintainer's picture. */
export const DEFAULT_MAP_BOX: MapBoxStyle = { fill: '#fbdcc2', pattern: 'none', patternColor: '#c96a2b', border: '#000000', borderWidth: 0.6, text: '#000000', bold: false, shadow: false, rounded: true };
export const MAP_PATTERNS: { value: MapBoxStyle['pattern']; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'lines', label: 'Diagonal lines' }, { value: 'cross', label: 'Cross-hatch' }, { value: 'dots', label: 'Dots' },
];

/** A stored map-box format, checked, with anything missing or wrong from the default. */
export function mapBoxStyle(raw: unknown): MapBoxStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const color = (v: unknown, d: string, empty = true) => typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || (empty && v === '')) ? v : d;
  const d = DEFAULT_MAP_BOX;
  return {
    fill: color(r.fill, d.fill),
    pattern: MAP_PATTERNS.some((p) => p.value === r.pattern) ? r.pattern as MapBoxStyle['pattern'] : d.pattern,
    patternColor: color(r.patternColor, d.patternColor, false),
    border: color(r.border, d.border),
    borderWidth: typeof r.borderWidth === 'number' && isFinite(r.borderWidth) ? Math.max(0, Math.min(5, r.borderWidth)) : d.borderWidth,
    text: color(r.text, d.text, false),
    bold: typeof r.bold === 'boolean' ? r.bold : d.bold,
    shadow: typeof r.shadow === 'boolean' ? r.shadow : d.shadow,
    rounded: typeof r.rounded === 'boolean' ? r.rounded : d.rounded,
  };
}
/** The default for drawings with no map-number look of their own (a program setting). */
export const mapLookPrefs: { look: MapLook; custom: MapBoxStyle } = { look: 'grey', custom: { ...DEFAULT_MAP_BOX } };

/** The map-number look a drawing uses: its own, else the program's default. */
export function docMapLook(st: DocStyle): { look: MapLook; custom: MapBoxStyle } {
  return { look: st.mapLook ?? mapLookPrefs.look, custom: st.mapBox ?? mapLookPrefs.custom };
}

/** The choices offered for it (Settings > Drawing), from round to square. */
export const BOND_END_CHOICES: { value: number; label: string }[] = [
  { value: 1, label: 'Round' },
  { value: 0.5, label: 'Half round' },
  { value: 0.25, label: 'Slightly round' },
  { value: 0, label: 'Square' },
];

/** The line width and head of a new arrow in a drawing with this style: its own where the style gives them, or a head 10 and 2.5 line widths long and wide. */
export function newArrowSizes(style: Pick<DocStyle, 'lineWidth' | 'arrowWidth' | 'arrowHeadLength' | 'arrowHeadWidth'>): { headLength: number; headWidth: number; lineWidth?: number } {
  const w = style.arrowWidth ?? style.lineWidth;
  return { headLength: style.arrowHeadLength ?? w * 10, headWidth: style.arrowHeadWidth ?? w * 2.5, ...(style.arrowWidth !== undefined ? { lineWidth: style.arrowWidth } : {}) };
}
