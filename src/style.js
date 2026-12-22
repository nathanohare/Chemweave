// Document drawing style: the handful of numbers that set the look of every drawing
// (ChemDraw User Guide pp. 40–42, 59). Values are in points.
/** The scheme distances a person can set, in points, and the most each may be (none less than 0). */
export const SCHEME_LIMITS = { structGap: 50, plusGap: 30, textGap: 30, textGapBelow: 30, resultsGap: 30, resultsMin: 50, lead: 50, headGap: 50 };
/** A scheme distance kept in its range (from 0 to its limit), or undefined when it isn't a number. */
export function clampSchemeDistance(k, v) {
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(SCHEME_LIMITS[k], Math.max(0, v)) : undefined;
}
export const ACS_1996 = {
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
export function doubleBondGap(s) {
    return (s.bondSpacing / 100) * s.bondLength;
}
/** Whether an atom's label is drawn in bold: its own face where it has one, else the drawing's. */
export function labelBold(s, a) {
    return !!((a.face ?? s.labelFace ?? 0) & 1);
}
/** A bond's own widths, in points: its structure's settings where it has them, else the document's scaled by its `s`. */
export function bondWidths(ds, b) {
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
/** A bond's own widths (bondWidths) made f times as big, as an update, when it has any (scaling a structure). */
export function scaleOwnWidths(b, f) {
    const out = {};
    for (const k of ['boldWidth', 'hashSpacing', 'marginWidth', 'bondLength'])
        if (b[k] !== undefined)
            out[k] = b[k] * f;
    return out;
}
/** The gap bonds keep from an atom's label, in points. */
export function atomMargin(ds, a) {
    return a.marginWidth ?? ds.marginWidth * (a.s ?? 1);
}
/** Width of a wedge's wide end: 1.5 × bold width (User Guide p. 41). */
export function wedgeWidth(s) {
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
export const bondEndPrefs = { round: DEFAULT_BOND_ENDS };
export const MAP_LOOKS = [
    { value: 'grey', label: 'Gray outline (ChemDraw-style)' },
    { value: 'tint', label: 'Each number in its own light color' },
    { value: 'custom', label: 'Custom (Map Number Format…)' },
];
/** The custom format to start from: light peach with a dark outline, as in the maintainer's picture. */
export const DEFAULT_MAP_BOX = { fill: '#fbdcc2', pattern: 'none', patternColor: '#c96a2b', border: '#000000', borderWidth: 0.6, text: '#000000', bold: false, shadow: false, rounded: true };
export const MAP_PATTERNS = [
    { value: 'none', label: 'None' }, { value: 'lines', label: 'Diagonal lines' }, { value: 'cross', label: 'Cross-hatch' }, { value: 'dots', label: 'Dots' },
];
/** A stored map-box format, checked, with anything missing or wrong from the default. */
export function mapBoxStyle(raw) {
    const r = (raw && typeof raw === 'object' ? raw : {});
    const color = (v, d, empty = true) => typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || (empty && v === '')) ? v : d;
    const d = DEFAULT_MAP_BOX;
    return {
        fill: color(r.fill, d.fill),
        pattern: MAP_PATTERNS.some((p) => p.value === r.pattern) ? r.pattern : d.pattern,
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
export const mapLookPrefs = { look: 'grey', custom: { ...DEFAULT_MAP_BOX } };
/** The map-number look a drawing uses: its own, else the program's default. */
export function docMapLook(st) {
    return { look: st.mapLook ?? mapLookPrefs.look, custom: st.mapBox ?? mapLookPrefs.custom };
}
/** The choices offered for it (Settings > Drawing), from round to square. */
export const BOND_END_CHOICES = [
    { value: 1, label: 'Round' },
    { value: 0.5, label: 'Half round' },
    { value: 0.25, label: 'Slightly round' },
    { value: 0, label: 'Square' },
];
