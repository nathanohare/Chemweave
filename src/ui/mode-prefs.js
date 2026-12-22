// Settings for the document and sheet views, kept apart from their code so start-up needn't load it.
export const DOC_BOXES = ['para', 'style', 'page', 'hf'];
/** The boxes pinned open in the side panel (kept with the settings). */
export const docBoxPrefs = { pinned: [] };
export function parseDocPins(raw) {
    return Array.isArray(raw) ? DOC_BOXES.filter((k) => raw.includes(k)) : [];
}
/** View > Ruler in documents. */
export const docRulerPrefs = { shown: false };
/** View > Formula Bar in sheets. */
export const formulaBarPrefs = { shown: true };
/** Document pages (Settings ▸ Preferences): crop marks at the text's corners, and the white space between pages (a double-click between pages hides or shows it). */
export const docPagePrefs = { cropMarks: false, whiteSpace: true };
export const DEFAULT_SI_PREVIEW = { dim: true, link: 'tint', custom: 'underline', whiteSpace: true, ruler: false };
export function parseSiPreviewLook(v) {
    const r = v && typeof v === 'object' ? v : {};
    return { dim: r.dim !== false, link: r.link === 'bracket' ? 'bracket' : 'tint', custom: r.custom === 'fill' ? 'fill' : 'underline', whiteSpace: r.whiteSpace !== false, ruler: r.ruler === true };
}
/** `changed`: the preview drawn again in the look chosen; `save`: the settings stored (white space hidden or shown by a double-click). */
export const siPreviewPrefs = { ...DEFAULT_SI_PREVIEW };
