// The front matter's layout choices that Chemweave gives more control over than SI Assistant's
// one-value settings (the maintainer's SI report 2026-11-23, item 3):
//
// - the cover page's spacing: SI Assistant keeps one factor (cover.spacing: 1, 2 or 3 times
//   the standard gaps); Chemweave also keeps each gap in points (cover.gaps), and writes the
//   nearest factor too, so SI Assistant still spaces the cover about the same way;
// - what the table of contents lists: SI Assistant keeps one depth (toc.depth: sections,
//   subsections, procedures or compounds, each level listing the ones before it too);
//   Chemweave also keeps a switch for each kind of heading (toc.lists), and writes the nearest
//   depth too.
//
// Keys SI Assistant doesn't know are kept by it as they are (project.json is read and written
// whole), as with heading_format and drawing_style. Each set of values also keeps the factor or
// depth written with it ("for"): when SI Assistant has changed that since, its choice wins and
// the values are not used.
const dict = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
export const COVER_GAP_KEYS = ['above', 'heading', 'title', 'authors', 'affiliations', 'emails'];
export const COVER_GAP_LABELS = { above: 'Above heading', heading: 'After heading', title: 'After title', authors: 'After authors', affiliations: 'After author notes', emails: 'After emails' };
/** The standard gaps (spacing Normal, 1×): SI Assistant's. Nothing is added above the heading. */
export const STANDARD_COVER_GAPS = { above: 0, heading: 14, title: 14, authors: 8, affiliations: 6, emails: 18 };
const MAX_GAP = 400;
/** The cover's spacing factor: 1 (Normal), 2 (More), 3 (Much more), or any number typed into project.json (0.5–6). */
export function coverSpacing(settings) {
    const v = Number(dict(settings.cover).spacing);
    return Number.isFinite(v) && v > 0 ? Math.min(6, Math.max(0.5, v)) : 1;
}
const round1 = (v) => Math.round(v * 10) / 10;
/** Each gap of the cover page in points: the ones set (cover.gaps), else the standard ones times the spacing factor. */
export function coverGaps(settings) {
    const k = coverSpacing(settings);
    let set = dict(dict(settings.cover).gaps);
    // (the spacing changed in SI Assistant since the gaps were set: its spacing is used)
    if (set.for !== undefined && Number(set.for) !== k)
        set = {};
    const out = {};
    for (const g of COVER_GAP_KEYS) {
        const v = Number(set[g]);
        out[g] = set[g] !== undefined && set[g] !== null && set[g] !== '' && Number.isFinite(v) ? Math.min(MAX_GAP, Math.max(0, round1(v))) : round1(STANDARD_COVER_GAPS[g] * k);
    }
    return out;
}
/**
 * Keep the cover's gaps: as only a spacing factor when they are the standard ones times one
 * factor (and nothing above the heading), else each in cover.gaps with the nearest factor in
 * cover.spacing for SI Assistant (rounded to a quarter; left out at 1).
 */
export function storeCoverGaps(settings, gaps) {
    const c = { ...dict(settings.cover) };
    const ratios = COVER_GAP_KEYS.filter((g) => STANDARD_COVER_GAPS[g] > 0).map((g) => gaps[g] / STANDARD_COVER_GAPS[g]);
    const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const k = Math.min(6, Math.max(0.5, Math.round(mean * 4) / 4));
    const one = gaps.above === 0 && COVER_GAP_KEYS.every((g) => Math.abs(gaps[g] - round1(STANDARD_COVER_GAPS[g] * k)) < 0.05);
    if (one)
        delete c.gaps;
    else
        c.gaps = { ...Object.fromEntries(COVER_GAP_KEYS.map((g) => [g, Math.min(MAX_GAP, Math.max(0, round1(gaps[g])))])), for: k };
    if (k === 1)
        delete c.spacing;
    else
        c.spacing = k;
    if (Object.keys(c).length)
        settings.cover = c;
    else
        delete settings.cover;
}
// ---------------------------------------------------------------- the text block's name
/** The text block's name where it is spoken of (warnings, Go To, notes): its heading, General Information unless changed, or "Text block" when it has none. */
export function textBlockName(settings) {
    const h = dict(settings.general_information).heading;
    if (h === undefined)
        return 'General Information';
    return (typeof h === 'string' ? h.trim() : '') || 'Text block';
}
export const TOC_LIST_KEYS = ['sections', 'subsections', 'headings', 'general', 'generalHeadings', 'procedures', 'compounds', 'spectra', 'hrms', 'references'];
export const TOC_LIST_LABELS = {
    sections: 'Sections', subsections: 'Sub-sections', headings: 'Headings in text', general: 'General Information', generalHeadings: 'Headings in text',
    procedures: 'General procedures', compounds: 'Compounds', spectra: 'Spectra', hrms: 'HRMS reports', references: 'References',
};
/**
 * The contents' kinds as a tree: each parent's children are listed only when it is (tocListed),
 * as Word's outline levels: a sub-section without its section has nowhere to go.
 */
export const TOC_TREE = [
    ['general', ['generalHeadings']],
    ['sections', ['subsections', 'procedures', 'compounds', 'headings']],
    ['spectra', ['hrms']],
    ['references', []],
];
/** What the contents really list: a child kind only when its parent is listed too (TOC_TREE). */
export function tocListed(l) {
    const out = { ...l };
    for (const [parent, kids] of TOC_TREE)
        if (!l[parent])
            for (const k of kids)
                out[k] = false;
    return out;
}
/** SI Assistant's depths, each listing the ones before it too. */
export const TOC_DEPTHS = ['sections', 'subsections', 'procedures', 'compounds'];
/** SI Assistant's depth: toc.depth, else (older projects) compounds when list_compounds_in_toc, else procedures. */
export function tocDepth(settings) {
    const d = dict(settings.toc).depth;
    return typeof d === 'string' && TOC_DEPTHS.includes(d) ? d : settings.list_compounds_in_toc ? 'compounds' : 'procedures';
}
/** What the contents list: the switches set (toc.lists), the others as SI Assistant's depth lists them. */
export function tocLists(settings) {
    const rank = TOC_DEPTHS.indexOf(tocDepth(settings)) + 1;
    const byDepth = {
        sections: true, general: true, spectra: true, references: true,
        subsections: rank >= 2, headings: rank >= 2, generalHeadings: rank >= 2, hrms: rank >= 2,
        procedures: rank >= 3, compounds: rank >= 4,
    };
    let set = dict(dict(settings.toc).lists);
    // (the depth changed in SI Assistant since the switches were set: its depth is used)
    if (set.for !== undefined && set.for !== tocDepth(settings))
        set = {};
    const out = { ...byDepth };
    for (const k of TOC_LIST_KEYS)
        if (typeof set[k] === 'boolean')
            out[k] = set[k];
    // (switches set before the Text Block's headings had their own: they follow the section text's)
    if (typeof set.generalHeadings !== 'boolean' && typeof set.headings === 'boolean')
        out.generalHeadings = out.headings;
    return out;
}
/** SI Assistant's depth nearest these switches: the deepest kind listed. */
export function nearestDepth(l) {
    return l.compounds ? 'compounds' : l.procedures ? 'procedures' : l.subsections || l.headings || l.generalHeadings || l.hrms ? 'subsections' : 'sections';
}
/**
 * Keep what the contents list: as only SI Assistant's depth when the switches are exactly what a
 * depth lists, else each switch in toc.lists, with the nearest depth in toc.depth for SI Assistant.
 */
export function storeTocLists(settings, l) {
    const t = { ...dict(settings.toc) };
    // (from what is really listed: a kind greyed under one switched off is not listed, so SI Assistant should not list it either)
    const depth = nearestDepth(tocListed(l));
    t.depth = depth;
    const plain = tocLists({ toc: { depth } });
    if (TOC_LIST_KEYS.every((k) => plain[k] === l[k]))
        delete t.lists;
    else
        t.lists = { ...Object.fromEntries(TOC_LIST_KEYS.map((k) => [k, l[k]])), for: depth };
    settings.toc = t;
}
