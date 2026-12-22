// A Smart Scheme's own look, set from the gear on its species list: the font and sizes of its
// text (the species typed as text, and the conditions on its arrows), its arrows (line width,
// head and shortest length) and its spacing (arrow to species, arrow to text). Kept on the
// scheme's frame, so species and conditions added later take the same look, and the scheme is
// laid out with its own spacing each time. Anything not set follows the drawing style.
import { prefsOf, SPACING } from './scheme-layout';
const NUMS = ['speciesSize', 'textSize', 'arrowWidth', 'headLength', 'arrowLength', 'structGap', 'textGap', 'textGapBelow', 'plusGap', 'resultsGap', 'lead', 'headGap'];
/** The spacing a resized scheme writes out (scaled), so the next layout doesn't snap it back. */
export const SPACING_FORMAT = ['arrowLength', 'structGap', 'textGap', 'textGapBelow', 'plusGap', 'resultsGap', 'lead', 'headGap'];
/** Sizes that can't be nothing (text of size 0, a line no width, an arrow or its head no length), unlike a gap. */
export const NONZERO_FORMAT = new Set(['speciesSize', 'textSize', 'arrowWidth', 'headLength', 'arrowLength']);
const HEADS = new Set(['solid', 'hollow', 'angle']);
/** A scheme format from a file: only what makes sense, or undefined when nothing is set. */
export function cleanFormat(raw) {
    if (!raw || typeof raw !== 'object')
        return undefined;
    const r = raw;
    const out = {};
    if (typeof r.font === 'string' && r.font.trim() && r.font.length < 120)
        out.font = r.font.trim();
    for (const k of NUMS) {
        const v = r[k];
        if (typeof v === 'number' && isFinite(v) && (NONZERO_FORMAT.has(k) ? v > 0 : v >= 0) && v <= 500)
            out[k] = v;
    }
    if (typeof r.headType === 'string' && HEADS.has(r.headType))
        out.headType = r.headType;
    return Object.keys(out).length ? out : undefined;
}
/** The scheme settings this format changes (its spacing), over the drawing's own. */
export function formatPrefs(doc, f) {
    if (!f || SPACING_FORMAT.every((k) => f[k] === undefined))
        return null;
    return {
        ...prefsOf(doc),
        ...(f.structGap !== undefined ? { structGap: f.structGap } : {}),
        // (the format's one arrow-to-text gap is for the text above and below: a drawing style's own
        // gap below would otherwise stay under the arrows; a resize keeps that own gap, scaled)
        ...(f.textGap !== undefined ? { textGap: f.textGap, textGapBelow: f.textGap } : {}),
        ...(f.textGapBelow !== undefined ? { textGapBelow: f.textGapBelow } : {}),
        ...(f.arrowLength !== undefined ? { arrowLength: f.arrowLength } : {}),
        ...(f.plusGap !== undefined ? { plusGap: f.plusGap } : {}),
        ...(f.resultsGap !== undefined ? { resultsGap: f.resultsGap } : {}),
        ...(f.lead !== undefined ? { lead: f.lead } : {}),
        ...(f.headGap !== undefined ? { headGap: f.headGap } : {}),
    };
}
/** Runs in this font and size (sub- and superscripts keep their own scaling, made from the size). */
export function styledRuns(runs, font, size) {
    if (font === undefined && size === undefined)
        return runs;
    return runs.map((r) => ({ ...r, ...(font !== undefined ? { font } : {}), ...(size !== undefined ? { size } : {}) }));
}
const same = (a, b) => a.length === b.length && a.every((r, i) => r.font === b[i].font && r.size === b[i].size);
/** The scheme's text and arrows as its format asks: species text, conditions, and every arrow in its frame. Call inside an edit. */
export function restyleSmart(doc, frameId, f, parts, resultsSize = f?.textSize) {
    if (!f)
        return;
    const fr = doc.shapes.get(frameId)?.frame;
    if (!fr)
        return;
    const text = (ids, size, sizeForResults = size) => {
        for (const id of ids) {
            const c = doc.captions.get(id);
            if (!c)
                continue;
            const runs = styledRuns(c.runs, f.font, c.results ? sizeForResults : size);
            if (!same(runs, c.runs))
                doc.updateCaption(id, { runs });
        }
    };
    text(parts.species, f.speciesSize);
    text(parts.conditions, f.textSize, resultsSize);
    for (const id of fr.arrows) {
        const r = doc.arrows.get(id);
        if (!r)
            continue;
        const patch = {};
        if (f.arrowWidth !== undefined && r.lineWidth !== f.arrowWidth)
            patch.lineWidth = f.arrowWidth;
        if (f.headType && r.headType !== f.headType)
            patch.headType = f.headType;
        if (f.headLength !== undefined && r.headLength !== f.headLength) {
            // the head keeps its shape: its width goes with its length
            patch.headLength = f.headLength;
            patch.headWidth = r.headLength > 0 ? r.headWidth * (f.headLength / r.headLength) : f.headLength / 4;
        }
        if (Object.keys(patch).length)
            doc.updateArrow(id, patch);
    }
}
/** What the format window shows when nothing is set: the drawing's own values. */
export function formatDefaults(doc) {
    const st = doc.style;
    const p = prefsOf(doc);
    const L = st.bondLength;
    return {
        font: st.captionFont,
        speciesSize: st.captionSize,
        textSize: st.arrowTextSize ?? p.textSize ?? st.captionSize,
        arrowWidth: st.arrowWidth ?? st.lineWidth,
        headType: 'solid',
        headLength: Math.round((st.arrowHeadLength ?? st.lineWidth * 10) * 10) / 10,
        arrowLength: Math.round((p.arrowLength ?? SPACING.minArrow * L) * 10) / 10,
        structGap: Math.round((p.structGap ?? SPACING.gap * L) * 10) / 10,
        textGap: Math.round((p.textGap ?? SPACING.conditions * L) * 10) / 10,
        textGapBelow: Math.round((p.textGapBelow ?? p.textGap ?? SPACING.conditions * L) * 10) / 10,
        plusGap: Math.round((p.plusGap ?? SPACING.plus * L) * 10) / 10,
        resultsGap: Math.round((p.resultsGap ?? SPACING.results * L) * 10) / 10,
        lead: Math.round((p.lead ?? SPACING.overhang * L) * 10) / 10,
        headGap: Math.round((p.headGap ?? SPACING.overhang * L) * 10) / 10,
    };
}
